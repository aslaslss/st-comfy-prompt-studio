/**
 * Homepage "插件 AI 助手（全能管家）" drawer & action executor.
 *
 * Desktop: right slide-out drawer (#cps-ai-assistant-drawer).
 * Mobile (<= 768px): full-screen opaque 3-part drawer (z-index: 99995).
 * All LLM calls route through requestAiCompletion({ featureKey: 'aiAssistant', ... }).
 */
import {
    saveCharacter,
    deleteCharacter,
    saveOutfit,
    deleteOutfit,
    saveOutfitCombo,
    deleteOutfitCombo,
    savePosePreset,
    deletePosePreset,
    saveScenePreset,
    deleteScenePreset,
    saveFullCombo,
    deleteFullCombo,
    saveTags,
    deleteTags,
} from '../db.js';
import {
    getActiveStCardInfo,
    getRecentChatExcerpt,
    requestAiCompletion,
    resolveFeatureAiRoute,
} from '../stIntegration.js';
import {
    collectWorldInfoNames,
    loadWorldInfoEntries,
} from '../loreDatabaseAdapter.js';
import {
    getAiRoutingSettings,
    getApiProfiles,
    getTranslationSettings,
} from '../profileManager.js';
import {
    ASSISTANT_QUICK_PROMPTS,
    buildAssistantContextBlock,
    buildAssistantSystemPrompt,
    parseAssistantResponse,
    retrieveLocalTags,
    buildPresetIndexContext,
} from '../aiAssistantEngine.js';
import {
    makeWardrobeId,
    normalizeCharacter,
    normalizeOutfit,
} from '../wardrobe.js';
import {
    generateShortAlias,
    normalizeOutfitName,
} from '../extractPrompts.js';
import {
    confirmDialog,
    toast,
} from '../uiKit.js';
import { htmlValue } from './helpers.js';

const PRESET_KIND_LABELS = {
    character: '角色',
    outfit: '衣柜服装',
    outfitCombo: '服装搭配',
    pose: '表情动作',
    scene: '完整场景',
    fullCombo: '完整搭配',
};

const ACTION_TYPE_LABELS = {
    create_preset: '新建预设',
    update_preset: '更新预设',
    delete_preset: '删除预设',
    set_workbench: '填入工作台',
    add_tags: '新增标签',
    search_local_tags: '检索本地标签',
    batch_convert_style: '批量转换风格',
};

function makeMsgId(prefix = 'msg') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function escapeMultilineHtml(text) {
    return htmlValue(String(text || '')).replace(/\n/g, '<br>');
}

function actionRequiresConfirm(action) {
    return action?.type === 'delete_preset'
        || action?.type === 'update_preset'
        || action?.type === 'batch_convert_style';
}

function summarizeAction(action) {
    const type = action?.type || '';
    const kindLabel = PRESET_KIND_LABELS[action?.kind] || action?.kind || '';
    if (type === 'create_preset') {
        const name = action.data?.name || '未命名';
        const preview = action.data?.prompt || action.data?.appearance || action.data?.outfit || action.data?.scene || '';
        return {
            title: `新建${kindLabel}：${name}`,
            detail: preview ? String(preview).slice(0, 140) : '',
        };
    }
    if (type === 'update_preset') {
        const target = action.name || action.data?.name || action.id || '未指定';
        const preview = action.data?.prompt || action.data?.appearance || action.data?.outfit || action.data?.scene || '';
        return {
            title: `更新${kindLabel}：${target}`,
            detail: preview ? String(preview).slice(0, 140) : '将覆盖现有预设字段',
        };
    }
    if (type === 'delete_preset') {
        const target = action.name || action.id || '未指定';
        return {
            title: `删除${kindLabel}：${target}`,
            detail: '高风险操作：执行前需二次确认（支持撤销恢复）',
        };
    }
    if (type === 'set_workbench') {
        const slots = [];
        if (action.character) slots.push(`角色: ${String(action.character).slice(0, 48)}`);
        if (action.outfit) slots.push(`服装: ${String(action.outfit).slice(0, 48)}`);
        if (action.scene) slots.push(`剧情/动作: ${String(action.scene).slice(0, 48)}`);
        if (!slots.length && action.text) slots.push(String(action.text).slice(0, 96));
        return {
            title: '填入当前工作台编辑区',
            detail: slots.join(' · ') || '更新当前积木槽位',
        };
    }
    if (type === 'add_tags') {
        const list = Array.isArray(action.tags) ? action.tags : [];
        return {
            title: `向本地标签库新增 ${list.length} 个标签`,
            detail: list.slice(0, 8).map((t) => `${t.en || ''}${t.zh ? `(${t.zh})` : ''}`).join(', '),
        };
    }
    if (type === 'search_local_tags') {
        return {
            title: `检索本地标签库：${action.query || '全部'}`,
            detail: action.category ? `限定分类：${action.category}` : '跨 13 分类检索相关英文 Tag',
        };
    }
    if (type === 'batch_convert_style') {
        const names = Array.isArray(action.names) ? action.names : [];
        return {
            title: `批量转换${kindLabel || '预设'}风格 → ${String(action.targetStyle || 'moss').toUpperCase()}`,
            detail: names.length ? `目标：${names.join('、')}` : '按名称匹配预设并转换风格',
        };
    }
    return { title: ACTION_TYPE_LABELS[type] || type, detail: '' };
}

export const aiAssistantMethods = {
    ensureAiAssistantState() {
        if (!this.aiAssistantState) {
            this.aiAssistantState = {
                open: false,
                busy: false,
                messages: [],
                inputText: '',
                sources: {
                    tags: true,
                    presets: true,
                    stCard: false,
                    recentChat: false,
                    recentCount: 6,
                },
                autoSafeCreate: false,
                drawerEl: null,
            };
        }
        return this.aiAssistantState;
    },

    openAiAssistantDrawer() {
        const state = this.ensureAiAssistantState();
        state.open = true;
        this.mountAiAssistantDrawer();
        this.renderAiAssistantDrawer();
        const input = state.drawerEl?.querySelector('#cps-aa-input');
        if (input) setTimeout(() => input.focus(), 60);
    },

    closeAiAssistantDrawer() {
        const state = this.ensureAiAssistantState();
        state.open = false;
        if (state.drawerEl) {
            state.drawerEl.classList.remove('is-open');
            state.drawerEl.hidden = true;
        }
    },

    destroyAiAssistantDrawer() {
        const state = this.aiAssistantState;
        if (state?.drawerEl) {
            state.drawerEl.remove();
            state.drawerEl = null;
        }
    },

    mountAiAssistantDrawer() {
        const state = this.ensureAiAssistantState();
        if (state.drawerEl && document.body.contains(state.drawerEl)) return state.drawerEl;
        const wrap = document.createElement('div');
        wrap.id = 'cps-ai-assistant-drawer';
        wrap.className = 'cps-aa-overlay';
        wrap.hidden = true;
        wrap.setAttribute('role', 'dialog');
        wrap.setAttribute('aria-modal', 'true');
        wrap.setAttribute('aria-label', '插件 AI 助手');

        wrap.addEventListener('click', (event) => {
            if (event.target === wrap || event.target.closest('[data-aa-action="close"]')) {
                this.closeAiAssistantDrawer();
                return;
            }
            const btn = event.target.closest('[data-aa-action]');
            if (!btn) return;
            const action = btn.dataset.aaAction;
            this.handleAiAssistantClick(action, btn);
        });

        wrap.addEventListener('change', (event) => {
            const target = event.target;
            const srcKey = target.dataset.aaSource;
            if (srcKey) {
                if (srcKey === 'autoSafeCreate') {
                    state.autoSafeCreate = Boolean(target.checked);
                } else if (srcKey === 'recentCount') {
                    state.sources.recentCount = Math.max(1, Math.min(20, Math.round(Number(target.value) || 6)));
                } else if (Object.prototype.hasOwnProperty.call(state.sources, srcKey)) {
                    state.sources[srcKey] = Boolean(target.checked);
                }
                this.renderAiAssistantSources(state);
                return;
            }
            if (target.dataset.aaCheck === 'action') {
                const msg = state.messages.find((m) => m.id === target.dataset.mid);
                const act = msg?.actions?.[Number(target.dataset.ai)];
                if (act) act.checked = Boolean(target.checked);
            }
        });

        wrap.addEventListener('input', (event) => {
            const target = event.target;
            if (target.id === 'cps-aa-input') {
                state.inputText = target.value;
            }
        });

        wrap.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                this.closeAiAssistantDrawer();
                return;
            }
            if (event.target?.id === 'cps-aa-input' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                event.preventDefault();
                this.sendAiAssistantMessage();
            }
        });

        document.body.appendChild(wrap);
        state.drawerEl = wrap;
        return wrap;
    },

    aiAssistantRouteBadgeText() {
        try {
            const route = resolveFeatureAiRoute('aiAssistant', {
                config: getTranslationSettings(),
                routing: getAiRoutingSettings(),
                apiProfiles: getApiProfiles(),
            });
            if (route?.provider === 'st') return '路由：酒馆主 API';
            const profileName = route?.profileName || '默认副 API';
            const model = route?.config?.model ? ` · ${route.config.model}` : '';
            return `路由：${profileName}${model}`;
        } catch {
            return '路由：全局默认';
        }
    },

    renderAiAssistantSources(state) {
        const el = state.drawerEl?.querySelector('#cps-aa-sources');
        if (!el) return;
        const s = state.sources;
        const tagCount = (this.tags || []).length;
        const presetTotal = (this.characters?.length || 0) + (this.outfits?.length || 0)
            + (this.outfitCombos?.length || 0) + (this.posePresets?.length || 0)
            + (this.scenePresets?.length || 0) + (this.fullCombos?.length || 0);
        el.innerHTML = `
            <div class="cps-aa-source-row">
                <span class="cps-aa-source-label">挂载知识源</span>
                <label class="cps-aa-chip-toggle ${s.tags ? 'is-on' : ''}">
                    <input type="checkbox" data-aa-source="tags" ${s.tags ? 'checked' : ''}>
                    <span>本地标签库 (${tagCount})</span>
                </label>
                <label class="cps-aa-chip-toggle ${s.presets ? 'is-on' : ''}">
                    <input type="checkbox" data-aa-source="presets" ${s.presets ? 'checked' : ''}>
                    <span>已保存预设 (${presetTotal})</span>
                </label>
                <label class="cps-aa-chip-toggle ${s.stCard ? 'is-on' : ''}">
                    <input type="checkbox" data-aa-source="stCard" ${s.stCard ? 'checked' : ''}>
                    <span>角色卡与世界书</span>
                </label>
                <label class="cps-aa-chip-toggle ${s.recentChat ? 'is-on' : ''}">
                    <input type="checkbox" data-aa-source="recentChat" ${s.recentChat ? 'checked' : ''}>
                    <span>最近聊天</span>
                </label>
                ${s.recentChat ? `<input type="number" min="1" max="20" step="1" class="cps-input cps-input-xs cps-aa-recent-num" data-aa-source="recentCount" value="${s.recentCount}" aria-label="最近聊天条数">` : ''}
            </div>
            <div class="cps-aa-source-sub">
                <label class="cps-check cps-check-compact">
                    <input type="checkbox" data-aa-source="autoSafeCreate" ${state.autoSafeCreate ? 'checked' : ''}>
                    <span>自动执行安全的新建/填槽操作（删除与覆盖始终需手动确认）</span>
                </label>
            </div>
        `;
    },

    renderAiAssistantActionCard(msg, act, idx) {
        const summary = summarizeAction(act);
        const risky = actionRequiresConfirm(act);
        const status = act.status || 'pending'; // pending | done | undone | error
        const statusBadge = status === 'done'
            ? '<span class="cps-aa-act-badge is-done">已执行</span>'
            : status === 'undone'
                ? '<span class="cps-aa-act-badge is-undone">已撤销</span>'
                : status === 'error'
                    ? '<span class="cps-aa-act-badge is-err">失败</span>'
                    : risky
                        ? '<span class="cps-aa-act-badge is-warn">需确认</span>'
                        : '<span class="cps-aa-act-badge">待执行</span>';
        const btnHtml = status === 'done'
            ? (act.undoPayload ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-aa-action="undo-one" data-mid="${htmlValue(msg.id)}" data-ai="${idx}"><i class="fa-solid fa-rotate-left"></i>撤销</button>` : '')
            : `<button type="button" class="cps-btn ${risky ? 'cps-btn-danger' : 'cps-btn-primary'} cps-btn-xs" data-aa-action="exec-one" data-mid="${htmlValue(msg.id)}" data-ai="${idx}">执行</button>`;
        return `
            <div class="cps-aa-action-card is-${status} ${risky ? 'is-risky' : ''}">
                <div class="cps-aa-action-head">
                    <label class="cps-check cps-check-compact">
                        <input type="checkbox" data-aa-check="action" data-mid="${htmlValue(msg.id)}" data-ai="${idx}" ${act.checked !== false ? 'checked' : ''} ${status === 'done' ? 'disabled' : ''}>
                        <b>${htmlValue(summary.title)}</b>
                    </label>
                    <div class="cps-aa-action-ctrl">${statusBadge}${btnHtml}</div>
                </div>
                ${summary.detail ? `<div class="cps-aa-action-detail">${htmlValue(summary.detail)}</div>` : ''}
                ${act.resultText ? `<div class="cps-aa-action-result">${htmlValue(act.resultText)}</div>` : ''}
            </div>
        `;
    },

    renderAiAssistantMessages(state) {
        const listEl = state.drawerEl?.querySelector('#cps-aa-messages');
        if (!listEl) return;
        if (!state.messages.length) {
            const quickHtml = ASSISTANT_QUICK_PROMPTS.map((q, i) => `
                <button type="button" class="cps-aa-quick-chip" data-aa-action="quick-prompt" data-idx="${i}">
                    <b>${htmlValue(q.label)}</b>
                    <span>${htmlValue(q.prompt.slice(0, 44))}${q.prompt.length > 44 ? '…' : ''}</span>
                </button>
            `).join('');
            listEl.innerHTML = `
                <div class="cps-aa-welcome">
                    <div class="cps-aa-welcome-title"><i class="fa-solid fa-robot" aria-hidden="true"></i> 插件 AI 助手（全能管家）</div>
                    <p class="cps-meta">我可以检索你的本地标签库与 6 大预设库，帮你组合搭配、批量新建/修改预设、填入三段积木工作台或转换提示词风格。所有修改均支持预览确认与撤销。</p>
                    <div class="cps-aa-quick-grid">${quickHtml}</div>
                </div>
            `;
            return;
        }
        listEl.innerHTML = state.messages.map((msg) => {
            const isUser = msg.role === 'user';
            const actions = Array.isArray(msg.actions) ? msg.actions : [];
            const pendingCount = actions.filter((a) => a.status !== 'done').length;
            const actionsHtml = actions.length
                ? `<div class="cps-aa-actions-wrap">
                    <div class="cps-aa-actions-bar">
                        <span><i class="fa-solid fa-bolt" aria-hidden="true"></i> 建议执行 ${actions.length} 项操作</span>
                        ${pendingCount > 0 ? `<button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-aa-action="exec-all" data-mid="${htmlValue(msg.id)}">执行全部已勾选 (${pendingCount})</button>` : ''}
                    </div>
                    ${actions.map((act, idx) => this.renderAiAssistantActionCard(msg, act, idx)).join('')}
                </div>`
                : '';
            return `
                <div class="cps-aa-msg ${isUser ? 'is-user' : 'is-assistant'}">
                    <div class="cps-aa-bubble">
                        <div class="cps-aa-text">${escapeMultilineHtml(msg.text)}</div>
                        ${msg.note ? `<div class="cps-meta cps-aa-note">${htmlValue(msg.note)}</div>` : ''}
                        ${actionsHtml}
                    </div>
                </div>
            `;
        }).join('') + (state.busy
            ? '<div class="cps-aa-msg is-assistant"><div class="cps-aa-bubble is-loading"><i class="fa-solid fa-circle-notch cps-spin" aria-hidden="true"></i> 正在思考并检索知识库…</div></div>'
            : '');
        listEl.scrollTop = listEl.scrollHeight;
    },

    renderAiAssistantDrawer() {
        const state = this.ensureAiAssistantState();
        const wrap = this.mountAiAssistantDrawer();
        wrap.hidden = !state.open;
        wrap.classList.toggle('is-open', Boolean(state.open));
        if (!state.open) return;

        const routeBadge = this.aiAssistantRouteBadgeText();
        if (!wrap.querySelector('.cps-aa-panel')) {
            wrap.innerHTML = `
                <aside class="cps-aa-panel" aria-label="插件 AI 助手对话面板">
                    <header class="cps-aa-header">
                        <div class="cps-aa-title-wrap">
                            <b><i class="fa-solid fa-sparkles" aria-hidden="true"></i> 插件 AI 助手</b>
                            <span class="cps-aa-route-badge" id="cps-aa-route-badge">${htmlValue(routeBadge)}</span>
                        </div>
                        <div class="cps-aa-header-btns">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-aa-action="clear-chat" title="清空当前对话"><i class="fa-solid fa-trash-can"></i><span>清空</span></button>
                            <button type="button" class="cps-icon-btn" data-aa-action="close" title="关闭 AI 助手" aria-label="关闭 AI 助手"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    </header>
                    <div class="cps-aa-sources" id="cps-aa-sources"></div>
                    <div class="cps-aa-messages" id="cps-aa-messages"></div>
                    <footer class="cps-aa-footer">
                        <textarea id="cps-aa-input" class="cps-input cps-aa-input" rows="2" placeholder="输入指令，如：结合本地标签帮我搭配 3 套雨夜赛博服装并存为预设…（Enter 发送，Shift+Enter 换行）"></textarea>
                        <button type="button" class="cps-btn cps-btn-primary cps-aa-send-btn" id="cps-aa-send" data-aa-action="send" ${state.busy ? 'disabled' : ''}>
                            <i class="fa-solid fa-paper-plane" aria-hidden="true"></i><span>发送</span>
                        </button>
                    </footer>
                </aside>
            `;
        } else {
            const badgeEl = wrap.querySelector('#cps-aa-route-badge');
            if (badgeEl) badgeEl.textContent = routeBadge;
            const sendBtn = wrap.querySelector('#cps-aa-send');
            if (sendBtn) sendBtn.disabled = Boolean(state.busy);
        }
        const inputEl = wrap.querySelector('#cps-aa-input');
        if (inputEl && inputEl.value !== state.inputText) inputEl.value = state.inputText || '';
        this.renderAiAssistantSources(state);
        this.renderAiAssistantMessages(state);
    },

    async handleAiAssistantClick(action, btn) {
        const state = this.ensureAiAssistantState();
        if (action === 'close') {
            this.closeAiAssistantDrawer();
            return;
        }
        if (action === 'clear-chat') {
            state.messages = [];
            this.renderAiAssistantMessages(state);
            return;
        }
        if (action === 'quick-prompt') {
            const item = ASSISTANT_QUICK_PROMPTS[Number(btn.dataset.idx)];
            if (!item) return;
            state.inputText = item.prompt;
            const inputEl = state.drawerEl?.querySelector('#cps-aa-input');
            if (inputEl) inputEl.value = item.prompt;
            await this.sendAiAssistantMessage();
            return;
        }
        if (action === 'send') {
            await this.sendAiAssistantMessage();
            return;
        }
        if (action === 'exec-one') {
            const msg = state.messages.find((m) => m.id === btn.dataset.mid);
            const idx = Number(btn.dataset.ai);
            const act = msg?.actions?.[idx];
            if (act) await this.executeAssistantAction(act);
            this.renderAiAssistantMessages(state);
            return;
        }
        if (action === 'exec-all') {
            const msg = state.messages.find((m) => m.id === btn.dataset.mid);
            if (!msg?.actions?.length) return;
            for (const act of msg.actions) {
                if (act.checked !== false && act.status !== 'done') {
                    await this.executeAssistantAction(act);
                }
            }
            this.renderAiAssistantMessages(state);
            return;
        }
        if (action === 'undo-one') {
            const msg = state.messages.find((m) => m.id === btn.dataset.mid);
            const idx = Number(btn.dataset.ai);
            const act = msg?.actions?.[idx];
            if (act) await this.undoAssistantAction(act);
            this.renderAiAssistantMessages(state);
        }
    },

    async buildAssistantDynamicContext(queryText, state) {
        const s = state.sources;
        let tagResult = null;
        if (s.tags) {
            tagResult = retrieveLocalTags(queryText, this.tags || [], this.categories || [], { limit: 80 });
        }
        let presetContext = '';
        if (s.presets) {
            presetContext = buildPresetIndexContext({
                characters: this.characters || [],
                outfits: this.outfits || [],
                outfitCombos: this.outfitCombos || [],
                posePresets: this.posePresets || [],
                scenePresets: this.scenePresets || [],
                fullCombos: this.fullCombos || [],
                query: queryText,
            });
        }
        let stCardSummary = '';
        if (s.stCard) {
            try {
                const card = getActiveStCardInfo();
                const parts = [];
                if (card?.cardName) parts.push(`当前角色卡：${card.cardName}`);
                if (card?.description) parts.push(`角色设定：${String(card.description).slice(0, 600)}`);
                const worldsInfo = collectWorldInfoNames();
                const primaryWorld = card?.worldName || worldsInfo?.recommended || worldsInfo?.names?.[0] || '';
                if (primaryWorld) {
                    const wi = await loadWorldInfoEntries(primaryWorld);
                    const entries = (wi?.entries || []).filter((e) => e.enabled !== false).slice(0, 8);
                    if (entries.length) {
                        parts.push(`绑定世界书「${primaryWorld}」摘要：\n` + entries.map((e) => `- ${e.comment || e.keys?.join('/') || '条目'}: ${String(e.content || '').slice(0, 160)}`).join('\n'));
                    }
                }
                stCardSummary = parts.join('\n');
            } catch {
                stCardSummary = '';
            }
        }
        let recentMessages = [];
        if (s.recentChat) {
            try {
                const excerpt = getRecentChatExcerpt(s.recentCount || 6, { maxChars: 3500 });
                recentMessages = Array.isArray(excerpt?.messages) ? excerpt.messages : [];
            } catch {
                recentMessages = [];
            }
        }
        const slots = {
            character: this.directorSlots?.character || '',
            outfit: this.directorSlots?.outfit || '',
            scene: this.directorSlots?.scene || '',
        };
        return buildAssistantContextBlock({
            tagResult,
            presetContext,
            stCardSummary,
            recentMessages,
            workbenchSlots: slots,
        });
    },

    async sendAiAssistantMessage() {
        const state = this.ensureAiAssistantState();
        if (state.busy) return;
        const text = String(state.inputText || '').trim();
        if (!text) return;

        state.inputText = '';
        state.messages.push({ id: makeMsgId('u'), role: 'user', text });
        state.busy = true;
        this.renderAiAssistantDrawer();

        const currentStyle = this.directorStyle ? this.directorStyle() : 'moss';
        const cfg = getTranslationSettings();
        try {
            const contextBlock = await this.buildAssistantDynamicContext(text, state);
            const historyBlock = state.messages
                .slice(-8, -1)
                .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.text.slice(0, 500)}`)
                .join('\n');

            const buildUserMsg = (extraSearchNote = '') => [
                contextBlock ? `【当前挂载上下文】\n${contextBlock}` : '',
                historyBlock ? `【最近对话上下文】\n${historyBlock}` : '',
                extraSearchNote ? `【本地标签库补充检索结果】\n${extraSearchNote}` : '',
                `【用户最新请求】\n${text}`,
            ].filter(Boolean).join('\n\n');

            let raw = await requestAiCompletion({
                systemPrompt: buildAssistantSystemPrompt({ style: currentStyle, allowSearchRound: true }),
                userPrompt: buildUserMsg(),
                temperature: 0.45,
                maxTokens: Math.max(2048, Number(cfg.maxTokens) || 2048),
                taskName: '插件 AI 助手',
                featureKey: 'aiAssistant',
                responseLength: 1800,
                quietName: 'Comfy Prompt Studio AI Assistant',
                hooks: this.aiHooks(),
            });

            let parsed = parseAssistantResponse(raw);
            let searchNote = '';

            // Auto 1-round local tag search loop when AI emits search_local_tags
            const searchActions = (parsed.actions || []).filter((a) => a.type === 'search_local_tags');
            if (searchActions.length) {
                const lookupChunks = [];
                for (const sa of searchActions.slice(0, 3)) {
                    const res = retrieveLocalTags(sa.query || text, this.tags || [], this.categories || [], {
                        limit: Math.min(100, Number(sa.limit) || 60),
                        categoryFilter: sa.category || '',
                    });
                    const tagList = (res.tags || []).map((t) => `${t.en}${t.zh ? `(${t.zh})` : ''}`).join(', ');
                    lookupChunks.push(`查询「${sa.query || '全部'}」命中 ${res.tags.length} 条：${tagList || '无命中'}`);
                }
                const extraText = lookupChunks.join('\n');
                searchNote = `已自动执行 1 轮本地标签检索（${searchActions.map((a) => a.query || '全部').join(' / ')}）`;
                raw = await requestAiCompletion({
                    systemPrompt: buildAssistantSystemPrompt({ style: currentStyle, allowSearchRound: false }),
                    userPrompt: buildUserMsg(extraText),
                    temperature: 0.45,
                    maxTokens: Math.max(2048, Number(cfg.maxTokens) || 2048),
                    taskName: '插件 AI 助手（检索后生成）',
                    featureKey: 'aiAssistant',
                    responseLength: 1800,
                    quietName: 'Comfy Prompt Studio AI Assistant',
                    hooks: this.aiHooks(),
                });
                parsed = parseAssistantResponse(raw);
            }

            const actions = (parsed.actions || [])
                .filter((a) => a.type !== 'search_local_tags' || !searchNote)
                .map((a) => ({
                    ...a,
                    checked: true,
                    status: 'pending',
                    resultText: '',
                    undoPayload: null,
                }));

            const assistantMsg = {
                id: makeMsgId('a'),
                role: 'assistant',
                text: parsed.replyText || (actions.length ? '已整理好可执行操作，请在下方卡片确认执行：' : '（无回复内容）'),
                note: searchNote,
                actions,
            };
            state.messages.push(assistantMsg);

            // Optional auto-execution of safe non-destructive actions only
            if (state.autoSafeCreate && actions.length) {
                for (const act of actions) {
                    if (!actionRequiresConfirm(act) && (act.type === 'create_preset' || act.type === 'set_workbench' || act.type === 'add_tags')) {
                        await this.executeAssistantAction(act);
                    }
                }
            }
        } catch (error) {
            state.messages.push({
                id: makeMsgId('err'),
                role: 'assistant',
                text: `请求失败：${error?.message || error}`,
                actions: [],
            });
            this.reportError(error, '插件 AI 助手请求失败');
        } finally {
            state.busy = false;
            this.renderAiAssistantDrawer();
        }
    },

    findPresetByKindAndTarget(kind, { id = '', name = '' } = {}) {
        const map = {
            character: this.characters || [],
            outfit: this.outfits || [],
            outfitCombo: this.outfitCombos || [],
            pose: this.posePresets || [],
            scene: this.scenePresets || [],
            fullCombo: this.fullCombos || [],
        };
        const list = map[kind] || [];
        if (id) {
            const byId = list.find((item) => item.id === id);
            if (byId) return byId;
        }
        const key = normalizeOutfitName(name);
        if (key) {
            const byNorm = list.find((item) => normalizeOutfitName(item.name) === key);
            if (byNorm) return byNorm;
        }
        const lower = String(name || '').trim().toLowerCase();
        if (lower) {
            return list.find((item) => String(item.name || '').trim().toLowerCase() === lower) || null;
        }
        return null;
    },

    _cloneRecordPreserveBlobs(record) {
        if (!record || typeof record !== 'object') return record;
        try {
            if (typeof structuredClone === 'function') return structuredClone(record);
        } catch {
            // fallback to shallow + nested array copy keeping Blob references intact
        }
        const copy = { ...record };
        for (const [k, v] of Object.entries(copy)) {
            if (Array.isArray(v)) copy[k] = v.map((item) => (item && typeof item === 'object' && !(item instanceof Blob) ? { ...item } : item));
        }
        return copy;
    },

    async refreshAfterAssistantMutation() {
        if (typeof this.reloadWardrobeData === 'function') await this.reloadWardrobeData();
        if (typeof this.reloadComboPresets === 'function') await this.reloadComboPresets();
        if (typeof this.reloadLibrary === 'function') await this.reloadLibrary({ quiet: true });
        if (typeof this.invalidateAtIndex === 'function') this.invalidateAtIndex();
        if (typeof this.renderAtHitBar === 'function') this.renderAtHitBar();
        if (typeof this.renderWardrobe === 'function') this.renderWardrobe();
        if (typeof this.renderSidebar === 'function') this.renderSidebar();
        if (typeof this.renderLibrary === 'function') this.renderLibrary();
    },

    async executeAssistantAction(act) {
        if (!act || act.status === 'done') return;
        const type = act.type;
        try {
            if (type === 'create_preset') {
                const kind = act.kind;
                const d = act.data || {};
                const aliases = Array.isArray(d.aliases) && d.aliases.length
                    ? d.aliases.map((a) => String(a || '').trim().replace(/^@+/, '')).filter(Boolean)
                    : (generateShortAlias(d.name) ? [generateShortAlias(d.name)] : []);
                let saved = null;
                if (kind === 'character') {
                    saved = await saveCharacter(normalizeCharacter({
                        id: makeWardrobeId('char'),
                        name: d.name || '未命名角色',
                        gender: d.gender || 'female',
                        appearance: d.appearance || d.prompt || '',
                        summary: d.summary || '',
                        aliases,
                    }));
                } else if (kind === 'outfit') {
                    saved = await saveOutfit(normalizeOutfit({
                        id: makeWardrobeId('outfit'),
                        name: d.name || '未命名服装',
                        category: d.category || 'set',
                        prompt: d.prompt || '',
                        aliases,
                    }));
                } else if (kind === 'outfitCombo') {
                    const p = String(d.prompt || '').trim();
                    saved = await saveOutfitCombo({
                        name: d.name || '未命名服装搭配',
                        style: d.style || 'moss',
                        prompt: p,
                        items: p ? [{ kind: 'text', text: p }] : [],
                        aliases,
                    });
                } else if (kind === 'pose') {
                    const p = String(d.prompt || d.pose || '').trim();
                    saved = await savePosePreset({
                        name: d.name || '未命名表情动作',
                        pose: p,
                        prompt: p,
                        aliases,
                    });
                } else if (kind === 'scene') {
                    const p = String(d.prompt || d.scene || '').trim();
                    saved = await saveScenePreset({
                        name: d.name || '未命名场景',
                        type: 'scene',
                        scene: p,
                        prompt: p,
                        aliases,
                    });
                } else if (kind === 'fullCombo') {
                    saved = await saveFullCombo({
                        name: d.name || '未命名完整搭配',
                        style: d.style || 'moss',
                        outfitSlot: { text: String(d.outfit || '').trim() },
                        poseSlot: { text: String(d.pose || '').trim() },
                        sceneSlot: { text: String(d.scene || '').trim() },
                        connectors: {
                            outfit: String(d.connectorOutfit || ', wearing '),
                            scene: String(d.connectorScene || ', '),
                        },
                        aliases,
                    });
                } else {
                    throw new Error(`不支持的预设类型：${kind}`);
                }
                await this.refreshAfterAssistantMutation();
                act.status = 'done';
                act.resultText = `已保存到「${PRESET_KIND_LABELS[kind] || kind}」（${saved?.name || d.name || ''}）`;
                act.undoPayload = { op: 'delete_created', kind, id: saved?.id };
                toast(act.resultText, 'success');
                return;
            }

            if (type === 'update_preset') {
                const kind = act.kind;
                const existing = this.findPresetByKindAndTarget(kind, { id: act.id, name: act.name || act.data?.name });
                if (!existing) throw new Error(`未找到要更新的${PRESET_KIND_LABELS[kind] || kind}：${act.name || act.id}`);
                const ok = await confirmDialog({
                    title: `确认覆盖更新${PRESET_KIND_LABELS[kind] || '预设'}`,
                    message: `确定要用 AI 助手的新内容覆盖「${existing.name}」吗？（执行后仍可点击撤销恢复）`,
                    confirmText: '确认覆盖',
                });
                if (!ok) return;
                const prevSnapshot = this._cloneRecordPreserveBlobs(existing);
                const d = act.data || {};
                const merged = { ...existing, ...d, id: existing.id };
                if (kind === 'character') await saveCharacter(normalizeCharacter(merged));
                else if (kind === 'outfit') await saveOutfit(normalizeOutfit(merged));
                else if (kind === 'outfitCombo') {
                    const p = String(d.prompt ?? existing.prompt ?? '').trim();
                    await saveOutfitCombo({ ...merged, prompt: p, items: p ? [{ kind: 'text', text: p }] : existing.items || [] });
                } else if (kind === 'pose') {
                    const p = String(d.prompt ?? d.pose ?? existing.prompt ?? '').trim();
                    await savePosePreset({ ...merged, pose: p, prompt: p });
                } else if (kind === 'scene') {
                    const p = String(d.prompt ?? d.scene ?? existing.prompt ?? '').trim();
                    await saveScenePreset({ ...merged, scene: p, prompt: p });
                } else if (kind === 'fullCombo') {
                    await saveFullCombo({
                        ...merged,
                        outfitSlot: d.outfit !== undefined ? { text: String(d.outfit) } : existing.outfitSlot,
                        poseSlot: d.pose !== undefined ? { text: String(d.pose) } : existing.poseSlot,
                        sceneSlot: d.scene !== undefined ? { text: String(d.scene) } : existing.sceneSlot,
                    });
                }
                await this.refreshAfterAssistantMutation();
                act.status = 'done';
                act.resultText = `已更新「${existing.name}」`;
                act.undoPayload = { op: 'restore_record', kind, record: prevSnapshot };
                toast(act.resultText, 'success');
                return;
            }

            if (type === 'delete_preset') {
                const kind = act.kind;
                const existing = this.findPresetByKindAndTarget(kind, { id: act.id, name: act.name });
                if (!existing) throw new Error(`未找到要删除的${PRESET_KIND_LABELS[kind] || kind}：${act.name || act.id}`);
                const ok = await confirmDialog({
                    title: `确认删除${PRESET_KIND_LABELS[kind] || '预设'}`,
                    message: `确定要删除「${existing.name}」吗？（删除后仍可点击撤销恢复）`,
                    confirmText: '确认删除',
                    danger: true,
                });
                if (!ok) return;
                const prevSnapshot = this._cloneRecordPreserveBlobs(existing);
                if (kind === 'character') await deleteCharacter(existing.id);
                else if (kind === 'outfit') await deleteOutfit(existing.id);
                else if (kind === 'outfitCombo') await deleteOutfitCombo(existing.id);
                else if (kind === 'pose') await deletePosePreset(existing.id);
                else if (kind === 'scene') await deleteScenePreset(existing.id);
                else if (kind === 'fullCombo') await deleteFullCombo(existing.id);
                await this.refreshAfterAssistantMutation();
                act.status = 'done';
                act.resultText = `已删除「${existing.name}」`;
                act.undoPayload = { op: 'restore_record', kind, record: prevSnapshot };
                toast(act.resultText, 'success');
                return;
            }

            if (type === 'set_workbench') {
                const prevSlots = {
                    character: this.directorSlots?.character || '',
                    outfit: this.directorSlots?.outfit || '',
                    scene: this.directorSlots?.scene || '',
                    editorText: this.editorText || '',
                };
                if (typeof this.pushDirectorUndoSnapshot === 'function') this.pushDirectorUndoSnapshot();
                if (this.directorSlots && (act.character !== undefined || act.outfit !== undefined || act.scene !== undefined)) {
                    if (act.character !== undefined) this.directorSlots.character = String(act.character);
                    if (act.outfit !== undefined) this.directorSlots.outfit = String(act.outfit);
                    if (act.scene !== undefined) this.directorSlots.scene = String(act.scene);
                    if (typeof this.syncEditorFromDirectorSlots === 'function') {
                        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                    } else if (act.text !== undefined && typeof this.setEditorText === 'function') {
                        this.setEditorText(String(act.text), { skipUndo: true });
                    }
                } else if (typeof this.setEditorText === 'function') {
                    const combined = act.text || [act.character, act.outfit, act.scene].filter(Boolean).join(', ');
                    this.setEditorText(combined, { skipUndo: true });
                }
                act.status = 'done';
                act.resultText = '已写入当前工作台编辑区（已记录撤销栈）';
                act.undoPayload = { op: 'restore_workbench', prevSlots };
                toast(act.resultText, 'success');
                return;
            }

            if (type === 'add_tags') {
                const rawTags = Array.isArray(act.tags) ? act.tags : [];
                if (!rawTags.length) throw new Error('没有可添加的标签');
                const validCatIds = new Set((this.categories || []).map((c) => c.id));
                const defaultCat = (this.categories || [])[0]?.id || 'other';
                const now = new Date().toISOString();
                const toSave = rawTags
                    .map((t) => {
                        const cat = t.categoryId || t.category;
                        return {
                            id: makeWardrobeId('tag'),
                            en: String(t.en || '').trim(),
                            zh: String(t.zh || '').trim(),
                            categoryId: validCatIds.has(cat) ? cat : defaultCat,
                            packId: 'ai_assistant',
                            createdAt: now,
                        };
                    })
                    .filter((t) => t.en);
                if (!toSave.length) throw new Error('标签英文内容为空');
                await saveTags(toSave);
                await this.refreshAfterAssistantMutation();
                act.status = 'done';
                act.resultText = `已新增 ${toSave.length} 个标签到本地标签库`;
                act.undoPayload = { op: 'delete_tags', ids: toSave.map((t) => t.id) };
                toast(act.resultText, 'success');
                return;
            }

            if (type === 'search_local_tags') {
                const res = retrieveLocalTags(act.query || '', this.tags || [], this.categories || [], {
                    limit: Math.min(80, Number(act.limit) || 40),
                    categoryFilter: act.category || '',
                });
                act.status = 'done';
                act.resultText = res.tags.length
                    ? `命中 ${res.tags.length} 条：${res.tags.slice(0, 15).map((t) => t.en).join(', ')}${res.tags.length > 15 ? '…' : ''}`
                    : '未检索到匹配标签';
                return;
            }

            if (type === 'batch_convert_style') {
                const kind = act.kind || 'outfitCombo';
                const targetStyle = ['moss', 'tag', 'anima', 'nai'].includes(act.targetStyle) ? act.targetStyle : 'moss';
                const names = Array.isArray(act.names) ? act.names : [];
                const targets = names
                    .map((n) => this.findPresetByKindAndTarget(kind, { name: n }))
                    .filter(Boolean);
                if (!targets.length) throw new Error('未找到匹配的目标预设');
                const ok = await confirmDialog({
                    title: '确认批量转换风格',
                    message: `确定要将 ${targets.length} 个${PRESET_KIND_LABELS[kind] || '预设'}转换为 ${targetStyle.toUpperCase()} 风格并覆盖保存吗？`,
                    confirmText: '开始转换',
                });
                if (!ok) return;
                const prevRecords = targets.map((t) => this._cloneRecordPreserveBlobs(t));
                for (const item of targets) {
                    const sourceText = item.prompt || item.appearance || item.scene || item.pose || '';
                    if (!sourceText) continue;
                    const converted = await requestAiCompletion({
                        systemPrompt: `You convert image generation prompts into ${targetStyle.toUpperCase()} style. Return ONLY the converted English prompt text, no markdown, no explanation.`,
                        userPrompt: sourceText,
                        temperature: 0.2,
                        maxTokens: 800,
                        taskName: `风格转换（${item.name}）`,
                        featureKey: 'stylePolishSplit',
                        responseLength: 600,
                        quietName: 'Comfy Prompt Studio Style Convert',
                        hooks: this.aiHooks(),
                    });
                    const clean = String(converted || '').trim();
                    if (!clean) continue;
                    if (kind === 'character') await saveCharacter(normalizeCharacter({ ...item, style: targetStyle, appearance: clean }));
                    else if (kind === 'outfit') await saveOutfit(normalizeOutfit({ ...item, prompt: clean }));
                    else if (kind === 'outfitCombo') await saveOutfitCombo({ ...item, style: targetStyle, prompt: clean, items: [{ kind: 'text', text: clean }] });
                    else if (kind === 'pose') await savePosePreset({ ...item, pose: clean, prompt: clean });
                    else if (kind === 'scene') await saveScenePreset({ ...item, scene: clean, prompt: clean });
                }
                await this.refreshAfterAssistantMutation();
                act.status = 'done';
                act.resultText = `已将 ${targets.length} 个预设转换为 ${targetStyle.toUpperCase()} 风格`;
                act.undoPayload = { op: 'restore_batch', kind, records: prevRecords };
                toast(act.resultText, 'success');
            }
        } catch (error) {
            act.status = 'error';
            act.resultText = `执行失败：${error?.message || error}`;
            toast(act.resultText, 'error');
        }
    },

    async undoAssistantAction(act) {
        const u = act?.undoPayload;
        if (!u) return;
        try {
            const restoreOne = async (kind, record) => {
                if (kind === 'character') await saveCharacter(record);
                else if (kind === 'outfit') await saveOutfit(record);
                else if (kind === 'outfitCombo') await saveOutfitCombo(record);
                else if (kind === 'pose') await savePosePreset(record);
                else if (kind === 'scene') await saveScenePreset(record);
                else if (kind === 'fullCombo') await saveFullCombo(record);
            };
            if (u.op === 'delete_created' && u.id) {
                if (u.kind === 'character') await deleteCharacter(u.id);
                else if (u.kind === 'outfit') await deleteOutfit(u.id);
                else if (u.kind === 'outfitCombo') await deleteOutfitCombo(u.id);
                else if (u.kind === 'pose') await deletePosePreset(u.id);
                else if (u.kind === 'scene') await deleteScenePreset(u.id);
                else if (u.kind === 'fullCombo') await deleteFullCombo(u.id);
                await this.refreshAfterAssistantMutation();
            } else if (u.op === 'restore_record' && u.record) {
                await restoreOne(u.kind, u.record);
                await this.refreshAfterAssistantMutation();
            } else if (u.op === 'restore_batch' && Array.isArray(u.records)) {
                for (const rec of u.records) await restoreOne(u.kind, rec);
                await this.refreshAfterAssistantMutation();
            } else if (u.op === 'delete_tags' && Array.isArray(u.ids)) {
                await deleteTags(u.ids);
                await this.refreshAfterAssistantMutation();
            } else if (u.op === 'restore_workbench' && u.prevSlots) {
                if (this.directorSlots) {
                    this.directorSlots.character = u.prevSlots.character || '';
                    this.directorSlots.outfit = u.prevSlots.outfit || '';
                    this.directorSlots.scene = u.prevSlots.scene || '';
                    if (typeof this.syncEditorFromDirectorSlots === 'function') {
                        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                    } else if (typeof this.setEditorText === 'function') {
                        this.setEditorText(u.prevSlots.editorText || '', { skipUndo: true });
                    }
                } else if (typeof this.setEditorText === 'function') {
                    this.setEditorText(u.prevSlots.editorText || '', { skipUndo: true });
                }
            }
            act.status = 'undone';
            act.resultText = '已撤销该项操作并恢复原状态';
            act.undoPayload = null;
            toast('已撤销操作。', 'info');
        } catch (error) {
            toast(`撤销失败：${error?.message || error}`, 'error');
        }
    },
};
