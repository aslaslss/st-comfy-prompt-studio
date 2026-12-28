/**
 * SillyTavern Chat Natural Inline Illustrations (v1.5.0).
 *
 * - Completely silent (zero DOM mutations, zero AI/ComfyUI calls) when disabled.
 * - Never mutates `chat[mesId].mes` (zero context pollution). Persists metadata
 *   in `chat[mesId].extra.cpsImages` + `saveChatDebounced()`.
 * - Strictly preserves existing library character `appearance` (AI outputs
 *   `matchedCharacterIds` / `@Name` + outfit + action/scene; local engine
 *   assembles final prompts via `@` expansion + DB appearance + connectors +
 *   Solo lock + fixed prompts + triggers + bound LoRAs).
 * - Supports paragraph-inline insertion (with end-of-message fallback) or
 *   end-of-message gallery, progressive skeleton rendering, collapsible header,
 *   and reuses unified image gestures (`imageActions.js`).
 */
import {
    getChatIllustrationSettings,
    getSettings,
    saveChatIllustrationSettings,
    getCustomKeywords,
    makeId,
} from './profileManager.js';
import {
    DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
    DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
} from './defaultData.js';
import {
    getSTContext,
    requestAiCompletion,
    getRecentChatExcerpt,
} from './stIntegration.js';
import { extractJsonObject } from './extractPrompts.js';
import { composeDirectorPrompt, applySoloShield } from './directorEngine.js';
import { collectAtEntries, expandAtKeywords, enforceBilingualAliases } from './atKeywordEngine.js';
import { normalizeCharacter, outfitPromptText, composeCharacterVisualPrompt, isFaceCloseupPromptText } from './wardrobe.js';
import { saveCharacter, getHistoryById } from './db.js';
import { bindUnifiedImageGestures, openUnifiedLightbox } from './imageActions.js';
import { toast, openModal } from './uiKit.js';
import { htmlValue } from './ui/helpers.js';

export const CHAT_ILLUST_TEMPLATE_VARS = Object.freeze([
    { token: '{{count}}', label: '生图数量' },
    { token: '{{style}}', label: '提示词风格' },
    { token: '{{characters}}', label: '角色索引' },
    { token: '{{outfits}}', label: '服装索引' },
    { token: '{{message}}', label: '目标楼层正文' },
    { token: '{{recent_chat}}', label: '近期聊天上下文' },
]);

/**
 * Pure helper: resolves how many images to storyboard for a message.
 */
export function resolveIllustrationCount(cfg, messageText = '') {
    const mode = String(cfg?.countMode || '1');
    if (mode === '1' || mode === '2' || mode === '3') return Number(mode);
    if (mode === 'custom') return Math.max(1, Math.min(4, Number(cfg?.customCount) || 1));
    // smart: scale with paragraph count up to smartMaxCount
    const paras = String(messageText || '').split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const maxN = Math.max(1, Math.min(4, Number(cfg?.smartMaxCount) || 3));
    if (paras.length >= 6) return Math.min(maxN, 3);
    if (paras.length >= 3) return Math.min(maxN, 2);
    return 1;
}

/**
 * Pure helper: formats message paragraphs with 0-based indices for the storyboard prompt.
 */
export function formatIndexedParagraphs(messageText = '') {
    const paras = String(messageText || '')
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
    return paras.map((p, idx) => `[P${idx}] ${p}`).join('\n');
}

/**
 * Pure helper: interpolates template variables in System/User storyboard prompts.
 */
export function renderStoryboardTemplate(template, vars = {}) {
    return String(template || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key) => {
        const k = String(key || '').toLowerCase();
        return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : '';
    });
}

/**
 * Pure helper: parses AI storyboard JSON (supports array or `{ items: [...] }` or single object).
 */
export function parseStoryboardResponse(raw, maxItems = 4) {
    const text = String(raw || '').trim();
    if (!text) return [];
    let parsed = null;
    try {
        const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        parsed = JSON.parse(cleaned);
    } catch {
        const arrStart = text.indexOf('[');
        const arrEnd = text.lastIndexOf(']');
        if (arrStart >= 0 && arrEnd > arrStart) {
            try {
                parsed = JSON.parse(text.slice(arrStart, arrEnd + 1));
            } catch {
                parsed = null;
            }
        }
        if (!parsed) {
            try {
                parsed = extractJsonObject(text);
            } catch {
                parsed = null;
            }
        }
    }
    const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
            ? parsed.items
            : Array.isArray(parsed?.illustrations)
                ? parsed.illustrations
                : parsed && typeof parsed === 'object'
                    ? [parsed]
                    : [];
    return rawList.slice(0, Math.max(1, maxItems)).map((item, idx) => ({
        anchorParagraph: Number.isFinite(Number(item?.anchorParagraph)) ? Math.max(0, Math.round(Number(item.anchorParagraph))) : idx,
        anchorQuote: String(item?.anchorQuote || '').trim(),
        title: String(item?.title || `分镜 ${idx + 1}`).trim(),
        matchedCharacterIds: Array.isArray(item?.matchedCharacterIds) ? item.matchedCharacterIds.map(String).filter(Boolean) : [],
        characterMentions: Array.isArray(item?.characterMentions) ? item.characterMentions.map(String).filter(Boolean) : [],
        matchedOutfitId: String(item?.matchedOutfitId || '').trim(),
        outfitText: String(item?.outfitText || '').trim(),
        scenePrompt: String(item?.scenePrompt || item?.prompt || '').trim(),
        newCharacters: Array.isArray(item?.newCharacters) ? item.newCharacters : [],
    }));
}

/**
 * Pure helper: locally assembles one storyboard item into a final ComfyUI prompt,
 * strictly grounding existing library characters in their DB `appearance` (never invented).
 */
export function assembleStoryboardItemPrompt(item, {
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
    style = 'moss',
    soloLock = false,
} = {}) {
    const entries = collectAtEntries({ characters, outfits, customKeywords, currentCardKey });
    const charById = new Map((characters || []).map((c) => [String(c.id), c]));
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));

    const matchedCharIds = new Set();
    const appearanceParts = [];
    const includeBody = !isFaceCloseupPromptText(String(item?.scenePrompt || ''));

    // 1. Resolve explicit matchedCharacterIds directly from DB (authoritative appearance).
    for (const cid of item.matchedCharacterIds || []) {
        const char = charById.get(String(cid));
        if (char) {
            matchedCharIds.add(char.id);
            const visual = composeCharacterVisualPrompt(char, { includeBody });
            if (visual) appearanceParts.push(visual);
        }
    }

    // 2. Resolve any @mentions in characterMentions via @keyword engine.
    const mentionStr = (item.characterMentions || []).join(', ');
    if (mentionStr) {
        const exp = expandAtKeywords(mentionStr, entries, { enabled: true });
        for (const cid of exp.matchedCharacterIds) {
            if (!matchedCharIds.has(cid)) {
                matchedCharIds.add(cid);
                const char = charById.get(cid);
                const visual = composeCharacterVisualPrompt(char, { includeBody });
                if (visual) appearanceParts.push(visual);
            }
        }
    }

    // 3. Resolve outfit (matchedOutfitId -> DB prompt, else item.outfitText).
    let outfitStr = '';
    const matchedOutfitIds = [];
    if (item.matchedOutfitId && outfitById.has(item.matchedOutfitId)) {
        const o = outfitById.get(item.matchedOutfitId);
        outfitStr = outfitPromptText(o);
        matchedOutfitIds.push(o.id);
    } else if (item.outfitText) {
        const expOutfit = expandAtKeywords(item.outfitText, entries, { enabled: true });
        outfitStr = expOutfit.text;
        for (const oid of expOutfit.matchedOutfitIds) matchedOutfitIds.push(oid);
    }

    // 4. Expand any @keywords in scenePrompt (non-recursive).
    const expScene = expandAtKeywords(item.scenePrompt || '', entries, { enabled: true });
    for (const cid of expScene.matchedCharacterIds) matchedCharIds.add(cid);
    const sceneStr = expScene.text;

    // 5. Compose via director engine + optional Solo lock.
    let composed = composeDirectorPrompt({
        character: appearanceParts.join('; '),
        outfit: outfitStr,
        scene: sceneStr,
        style,
    });
    composed = applySoloShield(composed, {
        enabled: soloLock,
        style,
        characterCount: matchedCharIds.size,
    });

    return {
        prompt: composed,
        characterIds: [...matchedCharIds],
        outfitIds: matchedOutfitIds,
    };
}

/**
 * Methods mixed onto PromptStudioApp.prototype for Chat Natural Inline Illustrations.
 */
export const chatIllustrationMethods = {
    initChatIllustrationHost() {
        if (this._chatIllustBound) return;
        this._chatIllustBound = true;
        this._chatIllustRunning = new Set();
        this._chatIllustBlobUrls = new Map();

        const ctx = getSTContext();
        const eventTypes = ctx?.eventTypes || ctx?.event_types;
        if (!ctx?.eventSource || !eventTypes) return;

        const onChatChanged = () => {
            if (!getChatIllustrationSettings().enabled) return;
            setTimeout(() => this.remountAllChatIllustrations(), 150);
        };
        const onRendered = (mesId) => {
            if (!getChatIllustrationSettings().enabled) return;
            this.decorateChatMessage(mesId);
            this.renderChatMessageIllustrations(mesId);
        };
        const onReceived = (mesId) => {
            const cfg = getChatIllustrationSettings();
            if (!cfg.enabled) return;
            this.decorateChatMessage(mesId);
            if (cfg.triggerMode === 'auto') {
                this.triggerChatIllustrationForMessage(mesId).catch(() => {});
            }
        };

        this._chatIllustListeners = [
            [eventTypes.CHAT_CHANGED || 'chat_id_changed', onChatChanged],
            [eventTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', onRendered],
            [eventTypes.MESSAGE_RECEIVED || 'message_received', onReceived],
        ];
        for (const [evt, fn] of this._chatIllustListeners) {
            ctx.eventSource.on(evt, fn);
        }

        if (getChatIllustrationSettings().enabled) {
            setTimeout(() => this.remountAllChatIllustrations(), 200);
        }
    },

    destroyChatIllustrationHost() {
        const ctx = getSTContext();
        if (ctx?.eventSource && Array.isArray(this._chatIllustListeners)) {
            for (const [evt, fn] of this._chatIllustListeners) {
                try {
                    ctx.eventSource.removeListener?.(evt, fn);
                    ctx.eventSource.off?.(evt, fn);
                } catch {
                    // ignore
                }
            }
        }
        this._chatIllustListeners = [];
        this._chatIllustBound = false;
        this.clearAllChatIllustrationDom();
    },

    clearAllChatIllustrationDom() {
        document.querySelectorAll('.cps-chat-illust-wrap, .cps-chat-illust-trigger').forEach((el) => el.remove());
        if (this._chatIllustBlobUrls) {
            for (const url of this._chatIllustBlobUrls.values()) {
                try { URL.revokeObjectURL(url); } catch { /* ignore */ }
            }
            this._chatIllustBlobUrls.clear();
        }
    },

    updateChatIllustHeaderToggle() {
        const btn = this.root?.querySelector('#cps-chat-illust-toggle');
        if (!btn) return;
        const enabled = getChatIllustrationSettings().enabled;
        btn.classList.toggle('is-active', enabled);
        btn.classList.toggle('is-on', enabled);
        btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        btn.setAttribute('aria-label', enabled ? '聊天自然插图：已开启' : '聊天自然插图：已关闭');
        btn.title = enabled ? '聊天自然插图：已开启（点击快速关闭）' : '聊天自然插图：已关闭（点击快速开启）';
        const icon = btn.querySelector('.cps-ci-icon');
        if (icon) icon.className = `fa-solid ${enabled ? 'fa-paintbrush' : 'fa-paintbrush'} cps-ci-icon`;
    },

    toggleChatIllustMaster() {
        const current = getChatIllustrationSettings().enabled;
        const next = saveChatIllustrationSettings({ enabled: !current });
        this.updateChatIllustHeaderToggle();
        if (next.enabled) {
            this.remountAllChatIllustrations();
            toast('已开启聊天自然插图。', 'success');
        } else {
            this.clearAllChatIllustrationDom();
            toast('已关闭聊天自然插图（静默模式）。', 'info');
        }
        if (this.uiState?.().activeTab === 'settings') this.renderSettings?.();
    },

    findChatMessageEl(mesId) {
        return document.querySelector(`.mes[mesid="${Number(mesId)}"]`);
    },

    decorateChatMessage(mesId) {
        if (!getChatIllustrationSettings().enabled) return;
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || msg.is_user) return;
        const el = this.findChatMessageEl(mesId);
        if (!el) return;
        const extraBtns = el.querySelector('.extraMesButtons') || el.querySelector('.mes_buttons');
        if (!extraBtns || extraBtns.querySelector('.cps-chat-illust-trigger')) return;
        const btn = document.createElement('div');
        btn.className = 'mes_button fa-solid fa-paintbrush cps-chat-illust-trigger';
        btn.title = '生成本楼自然插图（Comfy Prompt Studio）';
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.triggerChatIllustrationForMessage(Number(mesId));
        });
        extraBtns.prepend(btn);
    },

    remountAllChatIllustrations() {
        if (!getChatIllustrationSettings().enabled) return;
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        for (let i = 0; i < chat.length; i += 1) {
            if (!chat[i] || chat[i].is_user) continue;
            this.decorateChatMessage(i);
            if (Array.isArray(chat[i]?.extra?.cpsImages) && chat[i].extra.cpsImages.length) {
                this.renderChatMessageIllustrations(i);
            }
        }
    },

    shouldDefaultCollapseMessage(mesId, totalMessages) {
        const policy = getChatIllustrationSettings().collapsePolicy;
        if (policy === 'all_open') return false;
        if (policy === 'all_collapsed') return true;
        // latest2: keep the newest 2 AI messages expanded
        return Number(mesId) < Math.max(0, totalMessages - 2);
    },

    async resolveChatImageSrc(entry) {
        if (!entry) return '';
        if (entry.stUrl) return entry.stUrl;
        if (entry.dataUrl) return entry.dataUrl;
        if (entry.historyId) {
            const cached = this._chatIllustBlobUrls?.get(entry.historyId);
            if (cached) return cached;
            const rec = await getHistoryById(entry.historyId).catch(() => null);
            const blob = rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob;
            if (blob) {
                const url = URL.createObjectURL(blob);
                this._chatIllustBlobUrls?.set(entry.historyId, url);
                return url;
            }
        }
        return '';
    },

    async renderChatMessageIllustrations(mesId) {
        const cfg = getChatIllustrationSettings();
        if (!cfg.enabled) return;
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        const el = this.findChatMessageEl(mesId);
        if (!msg || !el) return;
        const mesText = el.querySelector('.mes_text');
        if (!mesText) return;

        el.querySelectorAll('.cps-chat-illust-wrap').forEach((node) => node.remove());
        const images = Array.isArray(msg.extra?.cpsImages) ? msg.extra.cpsImages : [];
        if (!images.length) return;

        const collapsed = msg.extra?.cpsCollapsed !== undefined
            ? Boolean(msg.extra.cpsCollapsed)
            : this.shouldDefaultCollapseMessage(mesId, ctx.chat.length);

        const resolvedItems = [];
        for (const img of images) {
            const url = img.loading ? '' : await this.resolveChatImageSrc(img);
            resolvedItems.push({ ...img, url });
        }

        const buildCardHtml = (img, idx) => {
            if (img.loading) {
                return `
                    <div class="cps-chat-illust-card is-loading" data-illust-id="${htmlValue(img.id)}">
                        <div class="cps-chat-illust-skeleton"><i class="fa-solid fa-spinner fa-spin"></i><span>正在绘制：${htmlValue(img.title || '场景插画')}</span></div>
                        <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" title="取消/移除">×</button>
                    </div>`;
            }
            return `
                <div class="cps-chat-illust-card" data-cps-img-action data-illust-index="${idx}" data-illust-id="${htmlValue(img.id)}" data-history-id="${htmlValue(img.historyId || '')}">
                    ${img.url ? `<img src="${htmlValue(img.url)}" alt="${htmlValue(img.title || '场景插画')}" loading="lazy">` : `<div class="cps-chat-illust-skeleton">图片缓存已清理</div>`}
                    <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" data-history-id="${htmlValue(img.historyId || '')}" title="删除插画">×</button>
                    ${img.title ? `<span class="cps-chat-illust-cap">${htmlValue(img.title)}</span>` : ''}
                </div>`;
        };

        const createContainer = (listHtml, count) => {
            const wrap = document.createElement('div');
            wrap.className = `cps-chat-illust-wrap ${collapsed ? 'is-collapsed' : ''}`;
            wrap.dataset.mesId = String(mesId);
            wrap.innerHTML = `
                <div class="cps-chat-illust-head">
                    <button type="button" class="cps-chat-illust-collapse" data-ci-toggle>
                        <span>🖼️ 场景插画 (${count})</span>
                        <span class="cps-meta">${collapsed ? '展开 ▾' : '收起 ▴'}</span>
                    </button>
                    <button type="button" class="cps-chat-illust-add" data-ci-add title="再补画 1 张插图"><i class="fa-solid fa-plus"></i></button>
                </div>
                <div class="cps-chat-illust-grid" ${collapsed ? 'hidden' : ''}>${listHtml}</div>`;

            wrap.querySelector('[data-ci-toggle]')?.addEventListener('click', () => {
                msg.extra = msg.extra || {};
                msg.extra.cpsCollapsed = !collapsed;
                ctx.saveChatDebounced?.();
                this.renderChatMessageIllustrations(mesId);
            });
            wrap.querySelector('[data-ci-add]')?.addEventListener('click', () => {
                this.triggerChatIllustrationForMessage(Number(mesId), { forceCount: 1, append: true });
            });

            bindUnifiedImageGestures(wrap, {
                onClick: (card) => {
                    const idx = Number(card.dataset.illustIndex) || 0;
                    const lightboxList = resolvedItems.filter((x) => !x.loading && x.url).map((x) => ({
                        ...x,
                        mesId: Number(mesId),
                    }));
                    openUnifiedLightbox(lightboxList, idx, {
                        onOpenDrawer: (item) => this.openQuickImageEditDrawer(item, {
                            onRegenerated: (res, info) => this.onChatIllustrationRegenerated(Number(mesId), item, res, info),
                        }),
                        onSetCover: (item, kind) => this.setImageAsCoverFlow(item, kind),
                    });
                },
                onLongPress: (card) => {
                    const id = card.dataset.illustId;
                    const item = resolvedItems.find((x) => x.id === id);
                    if (!item || item.loading) return;
                    this.openQuickImageEditDrawer({ ...item, mesId: Number(mesId) }, {
                        onRegenerated: (res, info) => this.onChatIllustrationRegenerated(Number(mesId), item, res, info),
                    });
                },
                onDelete: (cardEl, _ev, delBtn) => {
                    const id = delBtn?.dataset?.illustId || cardEl?.dataset?.illustId || '';
                    const historyId = delBtn?.dataset?.historyId || cardEl?.dataset?.historyId || '';
                    this.instantDeleteImageFlow({
                        historyId,
                        chatMesId: Number(mesId),
                        chatImageId: id,
                        onAfterDelete: () => this.renderChatMessageIllustrations(mesId),
                        onAfterUndo: () => this.renderChatMessageIllustrations(mesId),
                    });
                },
            });
            return wrap;
        };

        if (cfg.layoutMode === 'inline') {
            const paragraphs = Array.from(mesText.querySelectorAll('p'));
            if (paragraphs.length > 0 && resolvedItems.length > 0) {
                const grouped = new Map();
                resolvedItems.forEach((item, idx) => {
                    const pIdx = Math.min(paragraphs.length - 1, Math.max(0, Number(item.anchorParagraph) || 0));
                    if (!grouped.has(pIdx)) grouped.set(pIdx, []);
                    grouped.get(pIdx).push({ item, idx });
                });
                for (const [pIdx, group] of grouped.entries()) {
                    const html = group.map(({ item, idx }) => buildCardHtml(item, idx)).join('');
                    const wrap = createContainer(html, group.length);
                    paragraphs[pIdx].insertAdjacentElement('afterend', wrap);
                }
                return;
            }
        }

        const allHtml = resolvedItems.map((img, idx) => buildCardHtml(img, idx)).join('');
        mesText.insertAdjacentElement('afterend', createContainer(allHtml, resolvedItems.length));
    },

    async onChatIllustrationRegenerated(mesId, oldItem, res, { replaceInPlace = true, prompt = '' } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[mesId];
        if (!msg) return;
        msg.extra = msg.extra || {};
        msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
        const newEntry = {
            id: replaceInPlace ? oldItem.id : makeId('ci'),
            historyId: res?.historyId || res?.record?.id || '',
            title: oldItem.title || '场景插画',
            anchorParagraph: oldItem.anchorParagraph ?? 0,
            positive: prompt || res?.positive || oldItem.positive || '',
            seed: res?.seed ?? -1,
            characterIds: res?.characterIds || oldItem.characterIds || [],
            outfitIds: res?.outfitIds || oldItem.outfitIds || [],
            createdAt: Date.now(),
        };
        if (replaceInPlace) {
            const idx = msg.extra.cpsImages.findIndex((x) => x.id === oldItem.id);
            if (idx >= 0) msg.extra.cpsImages[idx] = newEntry;
            else msg.extra.cpsImages.push(newEntry);
        } else {
            msg.extra.cpsImages.push(newEntry);
        }
        ctx.saveChatDebounced?.();
        this.renderChatMessageIllustrations(mesId);
    },

    async runStoryboardForMessage(mesId, { forceCount = 0 } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || !String(msg.mes || '').trim()) {
            throw new Error('目标楼层没有正文内容。');
        }
        const cfg = getChatIllustrationSettings();
        const count = forceCount > 0 ? forceCount : resolveIllustrationCount(cfg, msg.mes);
        const style = this.directorStyle?.() || 'moss';
        const chars = this.characters || [];
        const outfits = this.outfits || [];
        const charIndex = chars.length
            ? chars.map((c) => `${c.id} | ${c.name} | aliases: ${(c.aliases || [c.name]).join(', ')}`).join('\n')
            : '(empty)';
        const outfitIndex = outfits.length
            ? outfits.map((o) => `${o.id} | ${o.name} | ${o.category}`).join('\n')
            : '(empty)';
        const { excerpt } = getRecentChatExcerpt(4);
        const vars = {
            count,
            style: style.toUpperCase(),
            characters: charIndex,
            outfits: outfitIndex,
            message: formatIndexedParagraphs(msg.mes),
            recent_chat: excerpt || '(none)',
        };
        const customPrompts = getSettings?.()?.customPrompts || {};
        const sysBase = String(customPrompts['chatIllustration:system'] || '').trim() || cfg.systemPrompt || DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT;
        const userBase = String(customPrompts['chatIllustration:user'] || '').trim() || cfg.userPrompt || DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT;
        const systemPrompt = renderStoryboardTemplate(sysBase, vars);
        const userPrompt = renderStoryboardTemplate(userBase, vars);

        const raw = await requestAiCompletion({
            systemPrompt,
            userPrompt,
            temperature: 0.4,
            maxTokens: 1600,
            taskName: '正文自然插图分镜',
            featureKey: 'chatIllustration',
            hooks: this.aiHooks?.(),
        });
        const items = parseStoryboardResponse(raw, count);
        if (!items.length) {
            throw new Error('分镜 AI 未返回有效 JSON 数组。');
        }
        const assembled = items.map((item) => {
            const built = assembleStoryboardItemPrompt(item, {
                characters: chars,
                outfits,
                customKeywords: getCustomKeywords(),
                currentCardKey: this.currentStCardKey?.() || '',
                style,
                soloLock: Boolean(this.uiState?.().directorSoloLock),
            });
            return { item, ...built };
        });
        return { raw, items: assembled };
    },

    async triggerChatIllustrationForMessage(mesId, { forceCount = 0, append = false } = {}) {
        const key = String(mesId);
        if (this._chatIllustRunning?.has(key)) return;
        this._chatIllustRunning?.add(key);
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg) {
            this._chatIllustRunning?.delete(key);
            return;
        }
        try {
            if (!this.characters?.length && !this.outfits?.length) {
                await this.reloadWardrobeData?.().catch(() => {});
            }
            const { items } = await this.withBusy('规划正文插图分镜', () => this.runStoryboardForMessage(mesId, { forceCount }));
            const cfg = getChatIllustrationSettings();

            // Optional: auto-add brand-new characters returned by storyboard
            if (cfg.autoAddNewChar) {
                for (const entry of items) {
                    for (const nc of entry.item.newCharacters || []) {
                        if (!nc?.name || (!nc?.appearance && !nc?.body)) continue;
                        const exists = (this.characters || []).some((c) => c.name.toLowerCase() === String(nc.name).trim().toLowerCase());
                        if (!exists) {
                            const activeCard = this.activeStCard || {};
                            await saveCharacter(normalizeCharacter({
                                name: nc.name,
                                aliases: enforceBilingualAliases([], nc.name),
                                gender: nc.gender || 'other',
                                appearance: nc.appearance || '',
                                body: String(nc.body || '').trim(),
                                style: this.directorStyle?.() || 'moss',
                                sourceType: 'story',
                                boundCardKey: this.currentStCardKey?.() || '',
                                boundCardName: activeCard.cardName || activeCard.name || '',
                            })).catch(() => {});
                        }
                    }
                }
                await this.reloadWardrobeData?.().catch(() => {});
            }

            msg.extra = msg.extra || {};
            if (!append || !Array.isArray(msg.extra.cpsImages)) {
                msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
            }

            // Insert progressive skeleton placeholders first
            const placeholders = items.map((entry) => {
                const ph = {
                    id: makeId('ci'),
                    loading: true,
                    title: entry.item.title || '场景插画',
                    anchorParagraph: entry.item.anchorParagraph ?? 0,
                    positive: entry.prompt,
                    characterIds: entry.characterIds,
                    outfitIds: entry.outfitIds,
                    createdAt: Date.now(),
                };
                msg.extra.cpsImages.push(ph);
                return { ph, entry };
            });
            this.renderChatMessageIllustrations(mesId);

            // Generate each image progressively via existing ComfyUI queue
            for (const { ph, entry } of placeholders) {
                if (!msg.extra.cpsImages.some((x) => x.id === ph.id)) continue; // cancelled by user
                try {
                    await this.generate?.({
                        overridePositive: entry.prompt,
                        characterIds: entry.characterIds,
                        outfitIds: entry.outfitIds,
                        silentPreview: true,
                        silentExternal: true,
                        onSuccess: (res) => {
                            const target = msg.extra.cpsImages.find((x) => x.id === ph.id);
                            if (!target) return;
                            target.loading = false;
                            target.historyId = res?.historyId || res?.record?.id || '';
                            target.seed = res?.seed ?? -1;
                            target.width = res?.width || res?.record?.gen?.width || 0;
                            target.height = res?.height || res?.record?.gen?.height || 0;
                            ctx.saveChatDebounced?.();
                            this.renderChatMessageIllustrations(mesId);
                        },
                    });
                } catch (err) {
                    const idx = msg.extra.cpsImages.findIndex((x) => x.id === ph.id);
                    if (idx >= 0) msg.extra.cpsImages.splice(idx, 1);
                    this.renderChatMessageIllustrations(mesId);
                    this.reportError?.(err, '生成正文插图失败');
                }
            }
        } catch (error) {
            this.reportError?.(error, '规划正文插图失败');
        } finally {
            this._chatIllustRunning?.delete(key);
        }
    },

    async dryRunLatestMessageStoryboard() {
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        let targetIdx = -1;
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            if (chat[i] && !chat[i].is_user && String(chat[i].mes || '').trim()) {
                targetIdx = i;
                break;
            }
        }
        if (targetIdx < 0) {
            toast('当前聊天中没有可用的 AI 回复楼层。', 'warning');
            return;
        }
        try {
            const { raw, items } = await this.withBusy('试跑最新楼层分镜', () => this.runStoryboardForMessage(targetIdx));
            const previewHtml = items.map((entry, i) => `
                <div class="cps-dryrun-item">
                    <b>#${i + 1} ${htmlValue(entry.item.title)} · 锚定段落 P${entry.item.anchorParagraph}</b>
                    <div class="cps-meta">命中角色：${entry.characterIds.length ? htmlValue(entry.characterIds.map((id) => this.activeCharacter?.(id)?.name || id).join(', ')) : '无'}</div>
                    <textarea class="cps-code-editor" rows="3" readonly>${htmlValue(entry.prompt)}</textarea>
                </div>`).join('');
            openModal({
                title: `分镜试跑预览（楼层 #${targetIdx}，未提交 ComfyUI）`,
                subtitle: `共规划 ${items.length} 张插图；下方展示本地展开后的最终组装提示词与原始 JSON。`,
                wide: true,
                body: `
                    <div class="cps-dryrun-list">${previewHtml}</div>
                    <div class="cps-field" style="margin-top:10px">
                        <label>AI 原始分镜 JSON</label>
                        <textarea class="cps-code-editor" rows="5" readonly>${htmlValue(raw)}</textarea>
                    </div>`,
            });
        } catch (error) {
            this.reportError?.(error, '试跑分镜失败');
        }
    },

    chatIllustrationSettingsSectionHtml() {
        const cfg = getChatIllustrationSettings();
        const varChips = CHAT_ILLUST_TEMPLATE_VARS.map((v) => `<button type="button" class="cps-token-chip" data-action="ci-insert-var" data-var="${htmlValue(v.token)}" title="点击插入变量">${htmlValue(v.token)} <b>${htmlValue(v.label)}</b></button>`).join('');
        return this.settingsSection('chat-illustration', '聊天自然插图', '在酒馆 AI 回复中自然嵌入插图；关闭时零 DOM 改动、零 AI 请求；绝不污染 chat.mes 上下文。', `
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-ci-enabled" data-ci-bind="enabled" ${cfg.enabled ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>启用聊天自然插图</b>
                    <span class="cps-meta">也可在工作台顶栏点击快捷开关灯随时启停。</span>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-trigger">触发时机</label>
                    <select id="cps-ci-trigger" class="cps-input cps-select" data-ci-bind="triggerMode">
                        <option value="manual" ${cfg.triggerMode === 'manual' ? 'selected' : ''}>手动点击楼层画笔图标</option>
                        <option value="auto" ${cfg.triggerMode === 'auto' ? 'selected' : ''}>AI 回复完成后自动生成</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-layout">排版位置</label>
                    <select id="cps-ci-layout" class="cps-input cps-select" data-ci-bind="layoutMode">
                        <option value="inline" ${cfg.layoutMode === 'inline' ? 'selected' : ''}>段落间自然插入（默认）</option>
                        <option value="gallery" ${cfg.layoutMode === 'gallery' ? 'selected' : ''}>消息末尾画廊</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-collapse">默认折叠策略</label>
                    <select id="cps-ci-collapse" class="cps-input cps-select" data-ci-bind="collapsePolicy">
                        <option value="latest2" ${cfg.collapsePolicy === 'latest2' ? 'selected' : ''}>仅展开最新 1~2 楼（默认）</option>
                        <option value="all_open" ${cfg.collapsePolicy === 'all_open' ? 'selected' : ''}>全部展开</option>
                        <option value="all_collapsed" ${cfg.collapsePolicy === 'all_collapsed' ? 'selected' : ''}>全部默认折叠</option>
                    </select>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-count-mode">单楼生图数量</label>
                    <select id="cps-ci-count-mode" class="cps-input cps-select" data-ci-bind="countMode">
                        <option value="1" ${cfg.countMode === '1' ? 'selected' : ''}>1 张</option>
                        <option value="2" ${cfg.countMode === '2' ? 'selected' : ''}>2 张</option>
                        <option value="3" ${cfg.countMode === '3' ? 'selected' : ''}>3 张</option>
                        <option value="custom" ${cfg.countMode === 'custom' ? 'selected' : ''}>自定义 (1~4)</option>
                        <option value="smart" ${cfg.countMode === 'smart' ? 'selected' : ''}>智能按段数决定 (1~N)</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-custom-count">自定义/智能上限 (1~4)</label>
                    <input id="cps-ci-custom-count" class="cps-input" type="number" min="1" max="4" step="1" data-ci-bind="${cfg.countMode === 'smart' ? 'smartMaxCount' : 'customCount'}" value="${htmlValue(cfg.countMode === 'smart' ? cfg.smartMaxCount : cfg.customCount)}">
                </div>
                <div class="cps-field cps-field-note">
                    <label>新角色自动入库</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoAddNewChar" ${cfg.autoAddNewChar ? 'checked' : ''}><span>识别到库外全新角色时自动入库</span></label>
                </div>
            </div>
            <div class="cps-field">
                <label>可用变量（点击复制到剪贴板）</label>
                <div class="cps-token-bar">${varChips}</div>
            </div>
            <div class="cps-field">
                <label for="cps-ci-sys">分镜 System 提示词</label>
                <textarea id="cps-ci-sys" class="cps-input cps-textarea-sm" rows="4" data-ci-bind="systemPrompt">${htmlValue(cfg.systemPrompt)}</textarea>
            </div>
            <div class="cps-field">
                <label for="cps-ci-user">分镜 User 提示词</label>
                <textarea id="cps-ci-user" class="cps-input cps-textarea-sm" rows="4" data-ci-bind="userPrompt">${htmlValue(cfg.userPrompt)}</textarea>
            </div>
            <div class="cps-form-actions cps-form-actions-left">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="ci-dry-run"><i class="fa-solid fa-flask"></i>拿最新消息试跑分镜</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="ci-reset-prompts"><i class="fa-solid fa-rotate-left"></i>恢复内置默认</button>
            </div>
        `);
    },

    resetChatIllustrationPrompts() {
        saveChatIllustrationSettings({
            systemPrompt: DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
            userPrompt: DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
        });
        this.renderSettings?.();
        toast('已恢复聊天自然插图内置默认分镜提示词。', 'success');
    },
};
