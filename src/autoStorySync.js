/**
 * Automatic story → character / wardrobe sync (v1.12.0).
 *
 * Listens to SillyTavern's MESSAGE_RECEIVED event and, on the configured
 * interval, reads the latest chat excerpt, asks the configured LLM route
 * (featureKey: 'storyPrompt') to extract brand-new characters / outfits, and
 * appends ONLY genuinely new entries into IndexedDB.
 *
 * Guarantees:
 *  - Existing characters are NEVER overwritten (matched by normalized name).
 *  - Existing outfits are skipped via findOutfitDuplicate(candidate, list, { threshold: 0.66 }).
 *  - Never breaks SillyTavern's message flow: every callback is wrapped in try/catch.
 *  - Concurrency lock (`autoStorySyncBusy`) prevents overlapping requests.
 */
import {
    getCharacters,
    getOutfits,
    saveCharacters,
    saveOutfits,
} from './db.js';
import {
    getSTContext,
    getActiveStCardInfo,
    getRecentChatExcerpt,
    requestAiCompletion,
} from './stIntegration.js';
import {
    buildExtractSystemPrompt,
    buildExtractUserPrompt,
    parseExtractionResponse,
    findOutfitDuplicate,
    normalizeOutfitName,
    buildOutfitCatalog,
    generateShortAlias,
} from './extractPrompts.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import {
    makeWardrobeId,
    normalizeCharacter,
    normalizeOutfit,
} from './wardrobe.js';
import {
    getAutoStorySyncSettings,
    saveAutoStorySyncSettings,
    getTranslationSettings,
} from './profileManager.js';
import { toast } from './uiKit.js';
import { htmlValue } from './ui/helpers.js';

const STYLE_OPTIONS = [
    { id: 'auto', label: '跟随当前工作台风格' },
    { id: 'moss', label: 'MOSS 自然语言' },
    { id: 'tag', label: 'Danbooru Tag' },
    { id: 'anima', label: 'Anima' },
    { id: 'nai', label: 'NovelAI (NAI)' },
];

export const autoStorySyncMethods = {
    initAutoStorySync() {
        this.autoStorySyncBusy = false;
        this.autoStorySyncSeenMessage = '';
        this.autoStorySyncCounter = 0;
        this._autoStorySyncListeners = [];
        this.bindAutoStorySyncEvents();
    },

    bindAutoStorySyncEvents() {
        if (Array.isArray(this._autoStorySyncListeners) && this._autoStorySyncListeners.length) return;
        try {
            const ctx = getSTContext();
            const eventSource = ctx?.eventSource;
            if (!eventSource || typeof eventSource.on !== 'function') return;
            const eventTypes = ctx.eventTypes || ctx.event_types || {};
            const evt = eventTypes.MESSAGE_RECEIVED || 'message_received';
            const onReceived = (mesId) => {
                try {
                    this.handleAutoStorySyncMessage(mesId);
                } catch {
                    // never break SillyTavern message flow
                }
            };
            eventSource.on(evt, onReceived);
            this._autoStorySyncListeners = [[evt, onReceived]];
        } catch {
            this._autoStorySyncListeners = [];
        }
    },

    destroyAutoStorySync() {
        try {
            const ctx = getSTContext();
            if (ctx?.eventSource && Array.isArray(this._autoStorySyncListeners)) {
                for (const [evt, fn] of this._autoStorySyncListeners) {
                    try {
                        ctx.eventSource.removeListener?.(evt, fn);
                        ctx.eventSource.off?.(evt, fn);
                    } catch {
                        // ignore
                    }
                }
            }
        } catch {
            // ignore
        }
        this._autoStorySyncListeners = [];
        this.autoStorySyncBusy = false;
    },

    /**
     * Entry point wired to MESSAGE_RECEIVED. Skips user/system messages,
     * duplicate deliveries of the same message, and respects everyNMessages.
     */
    handleAutoStorySyncMessage(mesId) {
        const settings = getAutoStorySyncSettings();
        if (!settings.enabled) return;
        const ctx = getSTContext();
        const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
        if (!chat.length) return;
        let index = Number.isFinite(Number(mesId)) ? Number(mesId) : chat.length - 1;
        if (index < 0 || index >= chat.length) index = chat.length - 1;
        const message = chat[index];
        if (!message) return;
        if (message.is_user || message.is_system) return;
        const text = String(message.mes || '').trim();
        if (!text) return;
        const sig = `${index}:${text.length}:${text.slice(0, 48)}`;
        if (sig === this.autoStorySyncSeenMessage) return;
        this.autoStorySyncSeenMessage = sig;
        if (this.autoStorySyncBusy) return;
        const every = Math.max(1, Number(settings.everyNMessages) || 1);
        this.autoStorySyncCounter = (Number(this.autoStorySyncCounter) || 0) + 1;
        if (every > 1 && (this.autoStorySyncCounter % every) !== 0) return;
        this.runAutoStorySyncScan({ manual: false }).catch(() => {});
    },

    /**
     * Scans recent chat messages and appends brand-new characters / outfits.
     * @param {{ manual?: boolean }} options
     */
    async runAutoStorySyncScan({ manual = false } = {}) {
        const settings = getAutoStorySyncSettings();
        if (!settings.autoAddCharacters && !settings.autoAddOutfits) {
            if (manual) toast('自动剧情同步里「自动新增角色」与「自动新增服装」都已关闭，请至少开启一项。', 'warning');
            return { addedCharacters: 0, addedOutfits: 0, skipped: true };
        }
        if (this.autoStorySyncBusy) {
            if (manual) toast('正在扫描最近剧情，请稍候…', 'info');
            return { addedCharacters: 0, addedOutfits: 0, busy: true };
        }
        const recentCount = Math.max(1, Math.min(10, Number(settings.recentCount) || 3));
        const excerptInfo = getRecentChatExcerpt(recentCount, { maxChars: 7000 });
        const excerpt = String(excerptInfo?.excerpt || '').trim();
        if (!excerpt) {
            if (manual) toast('当前聊天还没有可读取的剧情消息。', 'info');
            return { addedCharacters: 0, addedOutfits: 0, empty: true };
        }

        this.autoStorySyncBusy = true;
        try {
            const characters = (Array.isArray(this.characters) && (this.characters.length > 0 || this.booted || this.dataReady))
                ? this.characters
                : await getCharacters().catch(() => this.characters || []);
            const outfits = (Array.isArray(this.outfits) && (this.outfits.length > 0 || this.booted || this.dataReady))
                ? this.outfits
                : await getOutfits().catch(() => this.outfits || []);
            const types = [];
            if (settings.autoAddCharacters) types.push('character');
            if (settings.autoAddOutfits) types.push('outfit');
            const rawStyle = String(settings.style || 'moss');
            const styleId = rawStyle === 'auto' ? (this.directorStyle?.() || 'moss') : (rawStyle || 'moss');

            const existingCharNames = (characters || [])
                .map((c) => String(c?.name || '').trim())
                .filter(Boolean);
            const existingCharLine = existingCharNames.slice(0, 160).join('、');
            const activeCard = getActiveStCardInfo?.() || null;
            const cardKey = activeCard?.cardKey || this.currentStCardKey?.() || '';
            const cardName = activeCard?.cardName || '';
            const boundNames = (characters || [])
                .filter((c) => c && cardKey && c.boundCardKey === cardKey)
                .map((c) => String(c.name || '').trim())
                .filter(Boolean);
            const boundLine = boundNames.slice(0, 80).join('、');

            const rows = [
                {
                    name: '',
                    fields: {
                        '最近剧情': excerpt,
                    },
                },
            ];
            const catalog = buildOutfitCatalog(outfits || [], { limit: 120 });
            if (existingCharLine || boundLine || catalog.length) {
                const refLines = [];
                if (boundLine) refLines.push(`当前角色卡已绑定角色：${boundLine}`);
                if (existingCharLine) refLines.push(`角色库已有角色（请勿重复输出这些角色）：${existingCharLine}`);
                if (catalog.length) refLines.push(`衣柜已有服装共 ${catalog.length} 件（详见系统提示中的现有衣柜目录）`);
                rows.unshift({
                    name: '',
                    fields: {
                        '已有资料（仅作防重参考）': refLines.join('\n'),
                    },
                });
            }

            const systemPrompt = buildExtractSystemPrompt({
                style: styleId,
                splitSetParts: false,
                mode: 'both',
                types,
                existingOutfits: catalog,
                sourceKind: '',
            });
            const userPrompt = buildExtractUserPrompt({
                rows,
                mode: 'both',
                types,
                sourceKind: '',
            });

            const raw = await requestAiCompletion({
                systemPrompt,
                userPrompt,
                temperature: 0.35,
                maxTokens: Math.max(1800, Number(getTranslationSettings().maxTokens) || 2048),
                taskName: '自动剧情同步',
                featureKey: 'storyPrompt',
                responseLength: 2400,
                quietName: 'Comfy Prompt Studio Auto Story Sync',
                hooks: this.aiHooks(),
            });
            const parsed = parseExtractionResponse(raw, { mode: 'both', types });

            const now = new Date().toISOString();
            const nextCharacters = [...(characters || [])];
            const nextOutfits = [...(outfits || [])];
            const existingCharKeys = new Set(
                nextCharacters.map((c) => normalizeOutfitName(c?.name)).filter(Boolean),
            );
            const seenOutfitNames = new Set(
                nextOutfits.map((o) => normalizeOutfitName(o?.name)).filter(Boolean),
            );
            const addedCharacters = [];
            const addedOutfits = [];
            const updatedExistingCharMap = new Map();

            const autoAliases = (rawAliases, name) => {
                const list = Array.isArray(rawAliases)
                    ? rawAliases.map((item) => String(item || '').trim().replace(/^@+/, '')).filter(Boolean)
                    : [];
                if (list.length) return enforceBilingualAliases(list, name);
                const cleanName = String(name || '').trim();
                if (cleanName.length > 6) {
                    const short = generateShortAlias(cleanName);
                    if (short) return enforceBilingualAliases([short], cleanName);
                }
                return enforceBilingualAliases([], cleanName);
            };

            const persistOutfits = (list, defaultSourceChar = '', defaultSourceCharId = '') => {
                const added = [];
                for (const rawOutfit of Array.isArray(list) ? list : []) {
                    if (!rawOutfit || typeof rawOutfit !== 'object') continue;
                    const prompt = String(rawOutfit.prompt || '').trim();
                    const name = String(rawOutfit.name || '').trim() || prompt.slice(0, 24);
                    if (!prompt || !name) continue;
                    const sourceCharacterName = String(rawOutfit.sourceCharacterName || defaultSourceChar || '').trim();
                    let sourceCharacterId = String(rawOutfit.sourceCharacterId || defaultSourceCharId || '').trim();
                    if (!sourceCharacterId && sourceCharacterName) {
                        const nameKey = normalizeOutfitName(sourceCharacterName);
                        const matchedChar = nameKey
                            ? nextCharacters.find((c) => normalizeOutfitName(c?.name) === nameKey)
                            : null;
                        if (matchedChar?.id) sourceCharacterId = String(matchedChar.id);
                    }
                    const candidate = normalizeOutfit({
                        id: makeWardrobeId('outfit'),
                        name,
                        aliases: autoAliases(rawOutfit.aliases, name),
                        category: rawOutfit.category || 'set',
                        prompt,
                        style: styleId,
                        sourceType: 'story',
                        sourceName: '剧情自动同步',
                        sourceCharacterId,
                        sourceCharacterName,
                        createdAt: now,
                        updatedAt: now,
                    });
                    const nameKey = normalizeOutfitName(candidate.name);
                    if (nameKey && seenOutfitNames.has(nameKey)) continue;
                    const hit = findOutfitDuplicate(candidate, nextOutfits, { threshold: 0.66 });
                    if (hit) continue;
                    nextOutfits.push(candidate);
                    if (nameKey) seenOutfitNames.add(nameKey);
                    addedOutfits.push(candidate);
                    added.push(candidate);
                }
                return added;
            };

            // Existing character met a brand-new outfit: append only the outfit ids to its
            // recommendedOutfitIds. Every other field (appearance / summary / covers / bindings)
            // is carried over verbatim and only this single record is written back.
            const linkOutfitsToExistingChar = (existingChar, newOutfits) => {
                if (!existingChar || !newOutfits.length) return;
                const prevIds = Array.isArray(existingChar.recommendedOutfitIds) ? existingChar.recommendedOutfitIds : [];
                const mergedIds = Array.from(new Set([
                    ...prevIds,
                    ...newOutfits.map((item) => String(item?.id || '').trim()).filter(Boolean),
                ]));
                const updated = { ...existingChar, recommendedOutfitIds: mergedIds, updatedAt: now };
                const idx = nextCharacters.findIndex((c) => c && c.id === existingChar.id);
                if (idx >= 0) nextCharacters[idx] = updated;
                updatedExistingCharMap.set(updated.id, updated);
            };

            for (const parsedChar of parsed.characters || []) {
                const name = String(parsedChar?.name || '').trim();
                if (!name) continue;
                const nameKey = normalizeOutfitName(name);
                const existingChar = nameKey
                    ? nextCharacters.find((c) => normalizeOutfitName(c?.name) === nameKey)
                    : null;
                if (existingChar) {
                    // Existing character: NEVER overwrite. Only genuinely new outfits may be appended.
                    if (settings.autoAddOutfits && Array.isArray(parsedChar.outfits) && parsedChar.outfits.length) {
                        const appended = persistOutfits(parsedChar.outfits, name, existingChar.id || '');
                        linkOutfitsToExistingChar(existingChar, appended);
                    }
                    continue;
                }
                if (nameKey && existingCharKeys.has(nameKey)) continue;
                if (!settings.autoAddCharacters) {
                    if (settings.autoAddOutfits && Array.isArray(parsedChar.outfits) && parsedChar.outfits.length) {
                        persistOutfits(parsedChar.outfits, name);
                    }
                    continue;
                }
                const appearance = String(parsedChar.appearance || '').trim();
                if (!appearance) continue;
                const charId = makeWardrobeId('char');
                const charOutfits = settings.autoAddOutfits && Array.isArray(parsedChar.outfits)
                    ? persistOutfits(parsedChar.outfits, name, charId)
                    : [];
                const record = normalizeCharacter({
                    id: charId,
                    name,
                    aliases: autoAliases(parsedChar.aliases, name),
                    gender: parsedChar.gender || 'other',
                    appearance,
                    summary: parsedChar.summary || '',
                    style: styleId,
                    sourceType: 'story',
                    sourceName: '剧情自动同步',
                    boundCardKey: cardKey,
                    boundCardName: cardKey ? cardName : '',
                    recommendedOutfitIds: charOutfits.map((item) => item.id),
                    createdAt: now,
                    updatedAt: now,
                });
                nextCharacters.push(record);
                if (nameKey) existingCharKeys.add(nameKey);
                addedCharacters.push(record);
            }

            if (settings.autoAddOutfits && Array.isArray(parsed.outfits) && parsed.outfits.length) {
                persistOutfits(parsed.outfits, '');
            }

            if (!addedCharacters.length && !addedOutfits.length) {
                if (manual) {
                    toast(`已扫描最近 ${recentCount} 条剧情，没有发现需要新增的全新角色或服装。`, 'info');
                }
                return { addedCharacters: 0, addedOutfits: 0, characters: [], outfits: [] };
            }

            // Incremental persistence: only write the records created or changed in this run.
            // Never rewrite the whole character / outfit stores (avoids clobbering concurrent edits).
            const updatedExistingChars = Array.from(updatedExistingCharMap.values());
            const charactersToSave = [...addedCharacters, ...updatedExistingChars];
            if (charactersToSave.length) await saveCharacters(charactersToSave);
            if (addedOutfits.length) await saveOutfits(addedOutfits);
            try {
                await this.reloadWardrobeData?.();
            } catch {
                // ignore reload failure
            }
            if (typeof this.invalidateAtIndex === 'function') this.invalidateAtIndex();
            try {
                if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
                if (typeof this.renderSidebar === 'function') this.renderSidebar();
            } catch {
                // UI refresh is non-fatal
            }
            if (settings.notifyToast || manual) {
                const parts = [];
                if (addedCharacters.length) parts.push(`新增 ${addedCharacters.length} 个角色`);
                if (addedOutfits.length) parts.push(`新增 ${addedOutfits.length} 件服装`);
                toast(`自动剧情同步：${parts.join('、')}（已写入角色与衣柜）。`, 'success');
            }
            return {
                addedCharacters: addedCharacters.length,
                addedOutfits: addedOutfits.length,
                updatedCharacters: updatedExistingChars.length,
                characters: addedCharacters,
                outfits: addedOutfits,
            };
        } catch (error) {
            if (manual) {
                if (typeof this.reportError === 'function') this.reportError(error, '自动剧情同步失败');
                else toast(`自动剧情同步失败：${error?.message || error}`, 'error');
            }
            return { addedCharacters: 0, addedOutfits: 0, error: String(error?.message || error) };
        } finally {
            this.autoStorySyncBusy = false;
            try {
                if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
                if (this.uiState?.().activeTab === 'settings') {
                    // keep the "scan" button enabled state fresh without stealing scroll
                }
            } catch {
                // ignore
            }
        }
    },

    toggleAutoStorySync() {
        const cur = getAutoStorySyncSettings();
        const next = saveAutoStorySyncSettings({ enabled: !cur.enabled });
        this._wardrobeDirty = true;
        const tab = this.uiState?.().activeTab;
        if (tab === 'settings') this.renderSettings?.({ preserveScroll: true });
        if (tab === 'wardrobe') this.renderWardrobe?.();
        toast(
            next.enabled
                ? '已开启自动读取剧情同步：新剧情里的全新角色与服装会自动入库（已有条目不会覆盖）。'
                : '已关闭自动读取剧情同步。',
            'info',
        );
        return next;
    },

    saveAutoStorySyncField(key, rawValue) {
        if (!key) return;
        const patch = {};
        if (key === 'enabled' || key === 'autoAddCharacters' || key === 'autoAddOutfits' || key === 'notifyToast') {
            patch[key] = Boolean(rawValue);
        } else if (key === 'everyNMessages' || key === 'recentCount') {
            const n = Number(rawValue);
            if (!Number.isFinite(n)) return;
            patch[key] = Math.round(n);
        } else if (key === 'style') {
            patch[key] = String(rawValue || 'moss');
        } else {
            return;
        }
        saveAutoStorySyncSettings(patch);
        this._wardrobeDirty = true;
        if (key === 'enabled') {
            const tab = this.uiState?.().activeTab;
            if (tab === 'settings') this.renderSettings?.({ preserveScroll: true });
            if (tab === 'wardrobe') this.renderWardrobe?.();
        }
    },

    autoStorySyncWardrobeBarHtml() {
        const cfg = getAutoStorySyncSettings();
        const busy = Boolean(this.autoStorySyncBusy);
        const detailHint = cfg.enabled
            ? `已开启 · 每 ${cfg.everyNMessages} 条 AI 回复扫描最近 ${cfg.recentCount} 条剧情，自动把全新角色 / 服装写入角色与衣柜（已有条目绝不覆盖）`
            : '已关闭 · 开启后会在新剧情里自动识别全新角色与服装并入库';
        return `<div class="cps-story-sync-bar ${cfg.enabled ? 'is-on' : ''}" data-story-sync-bar>
            <div class="cps-story-sync-main">
                <span class="cps-story-sync-dot" aria-hidden="true"></span>
                <div class="cps-story-sync-copy">
                    <b class="cps-story-sync-title-full">自动读取剧情同步</b>
                    <b class="cps-story-sync-title-short">剧情同步: ${cfg.enabled ? '开' : '关'}</b>
                    <span class="cps-story-sync-help" title="${htmlValue(detailHint)}" aria-label="${htmlValue(detailHint)}">?</span>
                    <span class="cps-meta cps-story-sync-desc">${detailHint}</span>
                </div>
            </div>
            <div class="cps-story-sync-actions">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="auto-story-sync-toggle"><i class="fa-solid fa-${cfg.enabled ? 'toggle-on' : 'toggle-off'}" aria-hidden="true"></i><span class="cps-btn-full">${cfg.enabled ? '关闭同步' : '开启同步'}</span><span class="cps-btn-short">${cfg.enabled ? '关闭' : '开启'}</span></button>
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="auto-story-sync-scan" ${busy ? 'disabled' : ''}><i class="fa-solid fa-rotate" aria-hidden="true"></i><span class="cps-btn-full">${busy ? '扫描中…' : '立即扫描最近剧情'}</span><span class="cps-btn-short">${busy ? '扫描中' : '扫描'}</span></button>
            </div>
        </div>`;
    },

    autoStorySyncSettingsSectionHtml() {
        const cfg = getAutoStorySyncSettings();
        const busy = Boolean(this.autoStorySyncBusy);
        const styleOptions = STYLE_OPTIONS.map((item) => `<option value="${htmlValue(item.id)}" ${cfg.style === item.id ? 'selected' : ''}>${htmlValue(item.label)}</option>`).join('');
        return this.settingsSection('auto-story-sync', '自动读取剧情同步', '开启后监听酒馆 AI 回复，按间隔读取最近剧情，自动识别剧情中出现的全新角色与服装并写入角色与衣柜；已存在的角色与服装绝不覆盖、自动跳过。', `
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-ass-enabled" data-ass-bind="enabled" ${cfg.enabled ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>启用自动读取剧情同步</b>
                    <span class="cps-meta">也可在「角色与衣柜」页顶栏随时开关或手动扫描。</span>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ass-every">每 N 条 AI 回复同步一次</label>
                    <input id="cps-ass-every" class="cps-input" type="number" min="1" max="20" step="1" data-ass-bind="everyNMessages" value="${htmlValue(cfg.everyNMessages)}">
                </div>
                <div class="cps-field">
                    <label for="cps-ass-recent">读取最近剧情条数</label>
                    <input id="cps-ass-recent" class="cps-input" type="number" min="1" max="10" step="1" data-ass-bind="recentCount" value="${htmlValue(cfg.recentCount)}">
                </div>
                <div class="cps-field">
                    <label for="cps-ass-style">新增预设写法风格</label>
                    <select id="cps-ass-style" class="cps-input cps-select" data-ass-bind="style">${styleOptions}</select>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field cps-field-note">
                    <label>自动新增角色</label>
                    <label class="cps-check"><input type="checkbox" data-ass-bind="autoAddCharacters" ${cfg.autoAddCharacters ? 'checked' : ''}><span>剧情出现库外全新角色时自动入库</span></label>
                </div>
                <div class="cps-field cps-field-note">
                    <label>自动新增服装</label>
                    <label class="cps-check"><input type="checkbox" data-ass-bind="autoAddOutfits" ${cfg.autoAddOutfits ? 'checked' : ''}><span>剧情出现库外全新服装时自动入库</span></label>
                </div>
                <div class="cps-field cps-field-note">
                    <label>同步提示</label>
                    <label class="cps-check"><input type="checkbox" data-ass-bind="notifyToast" ${cfg.notifyToast ? 'checked' : ''}><span>新增入库后弹出 Toast 提示</span></label>
                </div>
            </div>
            <div class="cps-form-actions cps-form-actions-left">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="auto-story-sync-scan" ${busy ? 'disabled' : ''}><i class="fa-solid fa-rotate" aria-hidden="true"></i>${busy ? '扫描中…' : '立即扫描最近剧情'}</button>
                <span class="cps-meta">同步请求走「分功能 AI 路由」里的「剧情生词」线路。</span>
            </div>
        `);
    },
};
