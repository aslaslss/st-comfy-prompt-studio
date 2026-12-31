/**
 * Chat multi-panel comic + standalone "漫画工坊" workspace UI mixin.
 */
import {
    getChatIllustrationSettings,
    saveChatIllustrationSettings,
    getCustomKeywords,
    getProfiles,
    getSettings,
    resolveProfileIdForTask,
    makeId,
} from '../profileManager.js';
import {
    COMFY_PROMPT_DEFAULTS,
} from '../promptDefaults.js';
import {
    DEFAULT_COMIC_SYSTEM_PROMPT,
    DEFAULT_COMIC_USER_PROMPT,
    DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
    DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
} from '../defaultData.js';
import {
    getSTContext,
    requestAiCompletion,
    getRecentChatExcerpt,
    resolveFeatureAiRoute,
} from '../stIntegration.js';
import {
    collectMergedStoryCharactersAndOutfits,
    parseComicResponse,
    assembleStoryboardItemPrompt,
    assembleComicPanelPrompt,
    buildComicSinglePrompt,
    buildRawPromptFromItem,
    resolveActiveStyleHint,
    renderStoryboardTemplate,
    formatIndexedParagraphs,
    sanitizeStoryMessageForStoryboard,
    isEligibleStoryMessage,
} from '../chatIllustration.js';
import { collectAtEntries, expandAtKeywords } from '../atKeywordEngine.js';
import { addHistory, getHistoryById } from '../db.js';
import { buildSelectedPlayPromptHint } from '../playLibraryBridge.js';
import { toast, openModal } from '../uiKit.js';
import { htmlValue } from './helpers.js';
import {
    COMIC_LAYOUTS,
    COMIC_FILTERS,
    COMIC_RENDER_MODES,
    PANEL_ASPECTS,
    normalizeComicLayout,
    computeComicPanelRects,
    findPanelIndexAtPoint,
    renderComicPage,
    canvasToBlob,
} from '../comicComposer.js';

const FORBID_TEXT = 'no text, no speech bubbles, no watermark';
const LAYOUT_DESC = {
    'grid-2x2': 'grid-2x2 (classic 2x2 four-panel grid)',
    'grid-2x3': 'grid-2x3 (six equal panels in 2 columns x 3 rows)',
    'manga-page': 'manga-page (irregular dynamic manga page with varied panel sizes)',
    'webtoon-strip': 'webtoon-strip (vertical scrolling strip)',
};

function aspectDims(aspect) {
    return PANEL_ASPECTS[String(aspect || '1:1')] || PANEL_ASPECTS['1:1'];
}

function normalizeSeedOption(seed) {
    const n = Number(seed);
    return Number.isInteger(n) && n >= 0 ? n : -1;
}

function comicImageKey(historyId, diskPath) {
    return String(historyId || diskPath || '');
}

export const comicMethods = {
    /* ------------------------------------------------------------------ */
    /* Shared helpers                                                      */
    /* ------------------------------------------------------------------ */

    async loadComicMergedContext() {
        if (!this.characters?.length && !this.outfits?.length) {
            await this.reloadWardrobeData?.().catch(() => {});
        }
        const merged = await collectMergedStoryCharactersAndOutfits({
            characters: this.characters || [],
            outfits: this.outfits || [],
            currentCardKey: this.currentStCardKey?.() || '',
        }).catch(() => ({ characters: this.characters || [], outfits: this.outfits || [] }));
        const style = this.directorStyle?.() || 'moss';
        return {
            characters: merged.characters || [],
            outfits: merged.outfits || [],
            style,
            styleHint: resolveActiveStyleHint(this),
            customKeywords: getCustomKeywords(),
            cardKey: this.currentStCardKey?.() || '',
            soloLock: Boolean(this.uiState?.().directorSoloLock),
        };
    },

    buildComicCharacterIndex(characters = []) {
        if (!characters.length) return '(empty)';
        return characters.map((c) => {
            const arr = [String(c.id || ''), String(c.name || ''), String(c.gender || ''), `aliases: ${(c.aliases || [c.name]).join('/')}`];
            if (c.currentOutfitHint) arr.push(`outfit: ${c.currentOutfitHint}`);
            return arr.join(' | ');
        }).join('\n');
    },

    buildComicOutfitIndex(outfits = []) {
        if (!outfits.length) return '(empty)';
        return outfits.map((o) => `${o.id} | ${o.name} | ${o.category || 'other'}`).join('\n');
    },

    async expandAtTextForComic(rawText, { contextText = '' } = {}) {
        const merged = await this.loadComicMergedContext();
        const playKeywords = typeof this.getPlayLibraryAtKeywords === 'function' ? this.getPlayLibraryAtKeywords() : [];
        const combinedKeywords = [...(merged.customKeywords || []), ...(playKeywords || [])];
        const entries = collectAtEntries({
            characters: merged.characters,
            outfits: merged.outfits,
            customKeywords: combinedKeywords,
            currentCardKey: merged.cardKey,
        });
        // R7.1: 微调重绘同样走 4 层防人脸跑丢逻辑（裸中文名/@名/主角/天气与噪音清洗）。
        const built = assembleStoryboardItemPrompt({ scenePrompt: String(rawText || '') }, {
            characters: merged.characters,
            outfits: merged.outfits,
            customKeywords: combinedKeywords,
            currentCardKey: merged.cardKey,
            style: merged.style,
            soloLock: merged.soloLock,
            contextText,
        });
        const exp = expandAtKeywords(String(rawText || ''), entries, { enabled: true });
        return {
            ...exp,
            text: built.prompt || exp.text,
            matchedCharacterIds: built.characterIds || exp.matchedCharacterIds || [],
            matchedOutfitIds: exp.matchedOutfitIds || built.outfitIds || [],
            merged,
        };
    },

    async resolveComicImageElement(entry) {
        if (!entry) return null;
        if (this._comicImageEls?.has(entry)) return this._comicImageEls.get(entry);
        let srcBlob = entry.blob || null;
        if (!srcBlob && entry.historyId) {
            const rec = await getHistoryById(entry.historyId).catch(() => null);
            srcBlob = rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob || null;
        }
        let url = '';
        if (srcBlob) {
            try {
                url = URL.createObjectURL(srcBlob);
                if (!this._comicBlobUrls) this._comicBlobUrls = new Map();
                this._comicBlobUrls.set(String(entry.historyId || url), url);
            } catch {
                url = '';
            }
        } else if (entry.diskPath) {
            url = entry.diskPath;
        }
        if (!url) return null;
        try {
            const img = await new Promise((resolve) => {
                if (typeof Image === 'undefined') { resolve(null); return; }
                const im = new Image();
                im.onload = () => resolve(im);
                im.onerror = () => resolve(null);
                im.src = url;
            });
            if (typeof window !== 'undefined' && entry.blob && im_ok(img)) {
                // keep url alive for canvas draw
                if (!this._comicLiveUrls) this._comicLiveUrls = [];
                this._comicLiveUrls.push(url);
            }
            if (img && !this._comicImageEls) this._comicImageEls = new Map();
            if (img) this._comicImageEls.set(entry, img);
            return img;
        } catch {
            return null;
        }
    },

    /* ------------------------------------------------------------------ */
    /* Script generation                                                   */
    /* ------------------------------------------------------------------ */

    async generateComicScript({
        text = '',
        panelCount = 4,
        layout = 'grid-2x2',
        renderMode = 'panels',
        filter = 'color',
        showBubbles = true,
        profileId = '',
    } = {}) {
        const cleanText = sanitizeStoryMessageForStoryboard(text);
        if (!cleanText) throw new Error('没有可改编成漫画的剧情正文。');
        const resolvedProfileId = resolveProfileIdForTask('comic', profileId);
        const count = Number(panelCount) >= 6 ? 6 : 4;
        const normLayout = normalizeComicLayout(layout, count);
        const mode = renderMode === 'single' ? 'single' : 'panels';
        const merged = await this.loadComicMergedContext();
        const style = merged.style;
        const cfg = getChatIllustrationSettings();
        const customPrompts = getSettings?.()?.customPrompts || {};
        const sysBase = String(customPrompts['chatIllustration:comicSystem'] || '').trim()
            || COMFY_PROMPT_DEFAULTS['chatIllustration:comicSystem']
            || DEFAULT_COMIC_SYSTEM_PROMPT;
        const userBase = String(customPrompts['chatIllustration:comicUser'] || '').trim()
            || COMFY_PROMPT_DEFAULTS['chatIllustration:comicUser']
            || DEFAULT_COMIC_USER_PROMPT;
        const { excerpt } = getRecentChatExcerpt(4);
        const vars = {
            panel_count: count,
            comic_layout: LAYOUT_DESC[normLayout] || normLayout,
            comic_mode: mode === 'single' ? 'mode B single-image 4-panel comic page' : 'mode A individual high-res panel renders composited by Canvas',
            style: String(style || 'moss').toUpperCase(),
            style_hint: merged.styleHint,
            characters: this.buildComicCharacterIndex(merged.characters),
            outfits: this.buildComicOutfitIndex(merged.outfits),
            recent_chat: excerpt || '(none)',
            message: formatIndexedParagraphs(cleanText),
        };
        const systemPrompt = renderStoryboardTemplate(sysBase, vars);
        let userPrompt = renderStoryboardTemplate(userBase, vars);
        if (cfg.referenceSelectedPlays) {
            const playHint = buildSelectedPlayPromptHint();
            if (playHint) userPrompt = `${userPrompt}\n\n${playHint}`;
        }
        let routeMax = 0;
        try {
            const route = resolveFeatureAiRoute('chatIllustration');
            routeMax = Number(route?.config?.maxTokens) || 0;
        } catch { routeMax = 0; }
        const floor = count >= 6 ? 6144 : 4096;
        const raw = await requestAiCompletion({
            systemPrompt,
            userPrompt,
            temperature: 0.55,
            maxTokens: Math.max(floor, routeMax || floor),
            taskName: count >= 6 ? '六格剧情漫画分镜' : '四格剧情漫画分镜',
            featureKey: 'chatIllustration',
            hooks: this.aiHooks?.(),
        });
        const parsed = parseComicResponse(raw, { panelCount: count });
        if (!parsed.panels.length) {
            const emptyErr = new Error('本楼未检测到可绘制的有效剧情画面（或分镜被上游拦截），已跳过生图。');
            emptyErr.code = 'CPS_EMPTY_STORYBOARD';
            throw emptyErr;
        }
        const panels = parsed.panels.map((p, idx) => {
            const built = assembleComicPanelPrompt(p, {
                characters: merged.characters,
                outfits: merged.outfits,
                customKeywords: merged.customKeywords,
                currentCardKey: merged.cardKey,
                style,
                soloLock: merged.soloLock,
                contextText: cleanText,
            });
            return {
                ...p,
                panelIndex: idx + 1,
                prompt: built.prompt,
                rawSlotPrompt: built.rawSlotPrompt,
                characterIds: built.characterIds,
                outfitIds: built.outfitIds,
                seed: -1,
                seedMode: 'random',
                status: 'pending',
                historyId: '',
                diskPath: '',
            };
        });
        return {
            id: makeId('comic'),
            title: parsed.title || (count >= 6 ? '六格剧情漫画' : '四格剧情漫画'),
            layout: normLayout,
            renderMode: mode,
            filter: COMIC_FILTERS[filter] ? filter : 'color',
            showBubbles: showBubbles !== false,
            profileId: String(resolvedProfileId || ''),
            createdAt: Date.now(),
            sourceText: cleanText,
            rawScript: raw,
            panels,
            single: null,
            status: 'script',
        };
    },

    async generateComicImageForPanel(comic, panelIndex, { overrideRawText = null, profileId = '' } = {}) {
        const panel = comic?.panels?.[panelIndex];
        if (!panel) return;
        let rawText = overrideRawText !== null ? String(overrideRawText || '') : String(panel.rawSlotPrompt || panel.prompt || '');
        let expanded = null;
        try {
            expanded = await this.expandAtTextForComic(rawText, { contextText: comic?.sourceText || '' });
        } catch {
            expanded = null;
        }
        let positive = expanded?.text ? String(expanded.text) : String(panel.prompt || rawText);
        if (positive && !positive.toLowerCase().includes('no text')) positive = `${positive}, ${FORBID_TEXT}`;
        panel.rawSlotPrompt = rawText;
        panel.prompt = positive;
        const dims = aspectDims(panel.aspect);
        const seed = panel.seedMode === 'lock' && Number(panel.seed) >= 0 ? Number(panel.seed) : -1;
        const activeCharIds = (expanded?.matchedCharacterIds?.length ? expanded.matchedCharacterIds : panel.matchedCharacterIds || [])
            .filter((id) => Boolean(this.activeCharacter?.(id)));
        const activeOutfitIds = (expanded?.matchedOutfitIds?.length ? expanded.matchedOutfitIds : panel.outfitIds || [])
            .filter((id) => (this.outfits || []).some((o) => o.id === id));
        panel.status = 'loading';
        const res = await this.generate?.({
            overridePositive: positive,
            overrideSeed: seed,
            overrideWidth: dims.w,
            overrideHeight: dims.h,
            overrideProfileId: resolveProfileIdForTask('comic', profileId || comic.profileId || '') || undefined,
            characterIds: activeCharIds,
            outfitIds: activeOutfitIds,
            silentPreview: true,
            silentExternal: true,
            returnResult: true,
            disableDynamicState: true,
            source: 'comic-panel',
            taskType: 'comic',
        });
        const imgBlob = res?.images?.[0]?.blob || null;
        panel.status = 'ready';
        panel.historyId = res?.historyId || res?.record?.id || '';
        panel.diskPath = res?.record?.images?.[0]?.diskPath || res?.images?.[0]?.diskPath || '';
        panel.seed = Number.isInteger(Number(res?.seed)) && Number(res.seed) >= 0 ? Number(res.seed) : panel.seed;
        if (imgBlob) panel.blob = imgBlob;
        if (this._comicImageEls) {
            for (const key of [...this._comicImageEls.keys()]) {
                if (key && key.historyId === panel.historyId) this._comicImageEls.delete(key);
            }
        }
        return panel;
    },

    async generateComicSingleImage(comic, { profileId = '' } = {}) {
        const merged = await this.loadComicMergedContext();
        const built = buildComicSinglePrompt(comic.panels || [], {
            characters: merged.characters,
            outfits: merged.outfits,
            customKeywords: merged.customKeywords,
            currentCardKey: merged.cardKey,
            style: merged.style,
            soloLock: merged.soloLock,
            contextText: comic.sourceText || '',
        });
        comic.single = { status: 'loading', prompt: built.prompt, historyId: '', diskPath: '', seed: -1 };
        const res = await this.generate?.({
            overridePositive: built.prompt,
            overrideSeed: -1,
            overrideWidth: 1024,
            overrideHeight: 1024,
            overrideProfileId: resolveProfileIdForTask('comic', profileId || comic.profileId || '') || undefined,
            characterIds: (built.characterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))),
            outfitIds: [],
            silentPreview: true,
            silentExternal: true,
            returnResult: true,
            disableDynamicState: true,
            source: 'comic-single',
            taskType: 'comic',
        });
        comic.single = {
            status: 'ready',
            prompt: built.prompt,
            historyId: res?.historyId || res?.record?.id || '',
            diskPath: res?.record?.images?.[0]?.diskPath || '',
            seed: Number.isInteger(Number(res?.seed)) ? Number(res.seed) : -1,
            blob: res?.images?.[0]?.blob || null,
        };
        return comic.single;
    },

    async renderComicImages(comic, { profileId = '', onProgress = null } = {}) {
        if (!comic) return;
        comic.status = 'rendering';
        if (comic.renderMode === 'single') {
            try {
                await this.generateComicSingleImage(comic, { profileId });
                comic.status = 'ready';
                onProgress?.();
            } catch (err) {
                comic.status = 'error';
                comic.error = String(err?.message || err);
                onProgress?.();
                throw err;
            }
            return;
        }
        for (let i = 0; i < (comic.panels || []).length; i += 1) {
            try {
                await this.generateComicImageForPanel(comic, i, { profileId });
                onProgress?.(i);
            } catch (err) {
                comic.panels[i].status = 'error';
                comic.panels[i].error = String(err?.message || err);
                onProgress?.(i);
            }
        }
        comic.status = 'ready';
        onProgress?.();
    },

    /* ------------------------------------------------------------------ */
    /* Chat floor trigger & rendering                                      */
    /* ------------------------------------------------------------------ */

    decorateChatComicTrigger(mesId, extraBtns) {
        if (!extraBtns || extraBtns.querySelector('.cps-chat-comic-trigger')) return;
        const btn = document.createElement('div');
        btn.className = 'mes_button cps-chat-comic-trigger';
        btn.title = '生成本楼多宫格剧情漫画（4格/6格/送入漫画工坊）';
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.innerHTML = '<i class="fa-solid fa-film" aria-hidden="true"></i><span class="cps-comic-trigger-label">漫画格</span>';
        const closeMenu = () => {
            document.querySelectorAll('.cps-comic-quick-menu').forEach((n) => n.remove());
        };
        const openMenu = () => {
            closeMenu();
            const menu = document.createElement('div');
            menu.className = 'cps-comic-quick-menu';
            menu.innerHTML = `
                <button type="button" data-comic-quick="4">🎬 4 格漫画</button>
                <button type="button" data-comic-quick="6">🎬 6 格漫画</button>
                <button type="button" data-comic-quick="workshop">🛠 送入漫画工坊微调</button>`;
            const rect = btn.getBoundingClientRect();
            menu.style.position = 'fixed';
            menu.style.zIndex = '100060';
            menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 210, rect.left - 60))}px`;
            menu.style.top = `${Math.max(8, rect.bottom + 6)}px`;
            menu.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const quick = ev.target.closest('[data-comic-quick]');
                if (!quick) return;
                const val = quick.dataset.comicQuick;
                closeMenu();
                if (val === 'workshop') {
                    this.openMessageInComicWorkshop(Number(mesId));
                } else {
                    this.triggerComicForMessage(Number(mesId), { panelCount: Number(val) || 4 }).catch((e) => this.reportError?.(e, '生成剧情漫画失败'));
                }
            });
            document.body.appendChild(menu);
            setTimeout(() => {
                const off = (ev) => {
                    if (!menu.contains(ev.target)) {
                        closeMenu();
                        document.removeEventListener('pointerdown', off, true);
                    }
                };
                document.addEventListener('pointerdown', off, true);
            }, 0);
        };
        btn.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            openMenu();
        });
        btn.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                openMenu();
            }
        });
        // Insert right next to the paintbrush trigger when present.
        const paint = extraBtns.querySelector('.cps-chat-illust-trigger');
        if (paint) paint.insertAdjacentElement('afterend', btn);
        else extraBtns.prepend(btn);
    },

    async triggerComicForMessage(mesId, { panelCount = 0, layout = '', renderMode = '', filter = '', profileId = '' } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || !String(msg.mes || '').trim()) {
            toast('目标楼层没有可用的正文内容。', 'warning');
            return;
        }
        // R7.1b A1: same story eligibility guard as inline illustrations (blocks user/system/error/empty floors).
        const elig = isEligibleStoryMessage(msg, { manual: true });
        if (!elig.ok) {
            toast('当前楼层不是有效剧情正文，已取消生图。', 'warning');
            return;
        }
        const cfg = getChatIllustrationSettings();
        const count = Number(panelCount) === 6 ? 6 : (Number(panelCount) === 4 ? 4 : (Number(cfg.comicPanelCount) >= 6 ? 6 : 4));
        const useLayout = normalizeComicLayout(layout || cfg.comicLayout || (count >= 6 ? 'grid-2x3' : 'grid-2x2'), count);
        const useMode = (renderMode || cfg.comicRenderMode) === 'single' ? 'single' : 'panels';
        const useFilter = COMIC_FILTERS[filter || cfg.comicFilter] ? (filter || cfg.comicFilter) : 'color';
        const showBubbles = cfg.comicShowBubbles !== false;
        if (!this._comicRunning) this._comicRunning = new Set();
        if (this._comicRunning.has(mesId)) {
            toast('本楼漫画正在生成中，请稍候。', 'info');
            return;
        }
        this._comicRunning.add(mesId);
        msg.extra = msg.extra || {};
        msg.extra.cpsComics = Array.isArray(msg.extra.cpsComics) ? msg.extra.cpsComics : [];
        const resolvedTaskProfileId = resolveProfileIdForTask('comic', profileId);
        const placeholder = {
            id: makeId('comic'),
            profileId: resolvedTaskProfileId,
            title: '正在构思漫画分镜…',
            layout: useLayout,
            renderMode: useMode,
            filter: useFilter,
            showBubbles,
            createdAt: Date.now(),
            panels: Array.from({ length: count }, (_, idx) => ({ panelIndex: idx + 1, status: 'pending', bubbles: [], sfx: { text: '', pos: 'tr' }, aspect: '1:1' })),
            status: 'scripting',
            loading: true,
        };
        msg.extra.cpsComics.push(placeholder);
        ctx.saveChatDebounced?.();
        this.renderChatMessageComics(mesId);
        try {
            const comic = await this.withBusy(count >= 6 ? '构思六格漫画分镜…' : '构思四格漫画分镜…', () => this.generateComicScript({
                text: msg.mes,
                panelCount: count,
                layout: useLayout,
                renderMode: useMode,
                filter: useFilter,
                showBubbles,
                profileId: resolvedTaskProfileId,
            }));
            const idx = msg.extra.cpsComics.findIndex((c) => c.id === placeholder.id);
            if (idx >= 0) msg.extra.cpsComics[idx] = comic;
            ctx.saveChatDebounced?.();
            this.renderChatMessageComics(mesId);
            await this.renderComicImages(comic, {
                profileId: resolvedTaskProfileId,
                onProgress: () => {
                    ctx.saveChatDebounced?.();
                    this.renderChatMessageComics(mesId);
                },
            });
            ctx.saveChatDebounced?.();
            this.renderChatMessageComics(mesId);
            toast(`漫画已生成：${comic.title} · ${comic.panels.length} 格`, 'success');
        } catch (err) {
            const idx = msg.extra.cpsComics.findIndex((c) => c.id === placeholder.id);
            if (err?.code === 'CPS_EMPTY_STORYBOARD') {
                // R7.1b A3: no placeholder card / no ComfyUI call when storyboard yields nothing drawable.
                if (idx >= 0) msg.extra.cpsComics.splice(idx, 1);
                ctx.saveChatDebounced?.();
                this.renderChatMessageComics(mesId);
                toast(err.message || '本楼未检测到可绘制的有效剧情画面，已跳过生图。', 'info');
                return;
            }
            if (idx >= 0) {
                const failed = msg.extra.cpsComics[idx];
                failed.loading = false;
                failed.status = 'error';
                failed.error = String(err?.message || err);
            }
            ctx.saveChatDebounced?.();
            this.renderChatMessageComics(mesId);
            this.reportError?.(err, '生成剧情漫画失败');
        } finally {
            this._comicRunning.delete(mesId);
        }
    },

    renderChatMessageComics(mesId) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        const el = this.findChatMessageEl?.(mesId);
        if (!msg || !el) return;
        const mesText = el.querySelector('.mes_text');
        if (!mesText) return;
        el.querySelectorAll('.cps-chat-comic-wrap').forEach((n) => n.remove());
        const comics = Array.isArray(msg.extra?.cpsComics) ? msg.extra.cpsComics : [];
        if (!comics.length) return;
        const wrap = document.createElement('div');
        wrap.className = 'cps-chat-comic-wrap';
        wrap.dataset.mesId = String(mesId);
        const head = document.createElement('div');
        head.className = 'cps-chat-comic-head';
        head.innerHTML = `<b>🎬 剧情漫画 (${comics.length})</b><span class="cps-meta">点击漫画任意一格可微调提示词重绘</span>`;
        wrap.appendChild(head);
        for (const comic of comics) {
            const card = document.createElement('div');
            card.className = 'cps-chat-comic-card';
            card.dataset.comicId = comic.id || '';
            const bar = document.createElement('div');
            bar.className = 'cps-chat-comic-card-head';
            bar.innerHTML = `
                <div class="cps-chat-comic-title"><b>${htmlValue(comic.title || '剧情漫画')}</b><span class="cps-meta">${htmlValue((COMIC_LAYOUTS[comic.layout]?.label || comic.layout || ''))} · ${htmlValue(comic.renderMode === 'single' ? '极速单图' : '逐格高清')} · ${htmlValue(COMIC_FILTERS[comic.filter]?.label || '彩漫')}</span></div>
                <div class="cps-chat-comic-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-export>导出PNG</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-save-history>存图库</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-open-workshop>🛠 进工坊精修</button>
                </div>`;
            card.appendChild(bar);
            const canvas = document.createElement('canvas');
            canvas.className = 'cps-comic-canvas cps-chat-comic-canvas';
            canvas.setAttribute('aria-label', '剧情漫画预览');
            card.appendChild(canvas);
            if (comic.loading || comic.status === 'scripting') {
                const sk = document.createElement('div');
                sk.className = 'cps-comic-skeleton';
                sk.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${comic.status === 'scripting' ? '正在生成漫画分镜脚本…' : '正在绘制各格高清画面…'}`;
                card.appendChild(sk);
            } else if (comic.status === 'error') {
                const err = document.createElement('div');
                err.className = 'cps-comic-error';
                err.textContent = `生成失败：${comic.error || '未知错误'}`;
                card.appendChild(err);
            } else if (Array.isArray(comic.panels) && comic.panels.length) {
                const row = document.createElement('div');
                row.className = 'cps-chat-comic-panel-row';
                row.innerHTML = comic.panels.map((p, idx) => `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-panel-edit="${idx}" title="微调第 ${idx + 1} 格提示词并重绘">第${idx + 1}格 ✏️ ${p.status === 'loading' ? '绘制中…' : p.status === 'error' ? '失败' : '微调'}</button>`).join('');
                card.appendChild(row);
            }
            wrap.appendChild(card);
            // async canvas composition
            if (!comic.loading && comic.status !== 'scripting' && comic.status !== 'error') {
                this.composeComicToCanvas(canvas, comic, { mesId: Number(mesId) }).then(({ rects } = {}) => {
                    canvas._cpsComicRects = rects || [];
                }).catch(() => {});
                canvas.addEventListener('click', (ev) => {
                    const rects = canvas._cpsComicRects || [];
                    if (!rects.length) return;
                    const r = canvas.getBoundingClientRect();
                    if (!r.width || !r.height) return;
                    const x = (ev.clientX - r.left) * (canvas.width / r.width);
                    const y = (ev.clientY - r.top) * (canvas.height / r.height);
                    const idx = findPanelIndexAtPoint(x, y, rects);
                    if (idx >= 0) this.openComicPanelEditor({ mesId: Number(mesId), comicId: comic.id, panelIndex: idx });
                });
            }
            bar.querySelector('[data-comic-open-workshop]')?.addEventListener('click', (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                this.openComicInWorkshop(comic, { mesId: Number(mesId) });
            });
            bar.querySelector('[data-comic-export]')?.addEventListener('click', async (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                await this.exportComicPng(comic);
            });
            bar.querySelector('[data-comic-save-history]')?.addEventListener('click', async (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                await this.saveComicToHistory(comic);
            });
            card.querySelectorAll('[data-comic-panel-edit]').forEach((btn) => {
                btn.addEventListener('click', (ev) => {
                    ev.preventDefault();
                    ev.stopPropagation();
                    this.openComicPanelEditor({ mesId: Number(mesId), comicId: comic.id, panelIndex: Number(btn.dataset.comicPanelEdit) || 0 });
                });
            });
        }
        mesText.insertAdjacentElement('afterend', wrap);
    },

    async composeComicToCanvas(canvas, comic, { mesId = null } = {}) {
        if (!canvas || !comic) return null;
        const panels = Array.isArray(comic.panels) ? comic.panels : [];
        if (comic.renderMode === 'single') {
            let singleImg = null;
            if (comic.single?.blob) singleImg = await this.resolveComicImageElement({ blob: comic.single.blob, historyId: comic.single.historyId, diskPath: comic.single.diskPath });
            else if (comic.single?.historyId || comic.single?.diskPath) singleImg = await this.resolveComicImageElement({ historyId: comic.single.historyId, diskPath: comic.single.diskPath });
            const res = renderComicPage(canvas, {
                layout: normalizeComicLayout(comic.layout, 4),
                filter: comic.filter,
                showBubbles: comic.showBubbles !== false,
                panels,
                images: [],
                singleImage: singleImg,
                renderMode: 'single',
            });
            return res;
        }
        const images = [];
        for (const p of panels) {
            const img = await this.resolveComicImageElement({
                blob: p.blob || null,
                historyId: p.historyId || '',
                diskPath: p.diskPath || '',
            });
            images.push(img);
        }
        return renderComicPage(canvas, {
            layout: normalizeComicLayout(comic.layout, panels.length),
            filter: comic.filter,
            showBubbles: comic.showBubbles !== false,
            panels,
            images,
            renderMode: 'panels',
        });
    },

    findComicAcrossMessages(comicId, preferredMesId = null) {
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        const tryMsg = (msg) => Array.isArray(msg?.extra?.cpsComics) ? msg.extra.cpsComics.find((c) => c.id === comicId) : null;
        if (preferredMesId !== null && preferredMesId !== undefined) {
            const hit = tryMsg(chat[Number(preferredMesId)]);
            if (hit) return { comic: hit, mesId: Number(preferredMesId), msg: chat[Number(preferredMesId)] };
        }
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            const hit = tryMsg(chat[i]);
            if (hit) return { comic: hit, mesId: i, msg: chat[i] };
        }
        const ws = this.comicWorkshopState?.comic;
        if (ws && ws.id === comicId) return { comic: ws, mesId: this.comicWorkshopState?.linkedMesId ?? null, msg: null };
        return null;
    },

    /* ------------------------------------------------------------------ */
    /* Panel single-panel editor (chat floor + workshop)                   */
    /* ------------------------------------------------------------------ */

    openComicPanelEditor({ mesId = null, comicId = '', panelIndex = 0, workshop = false } = {}) {
        const found = this.findComicAcrossMessages(comicId, mesId);
        const comic = found?.comic;
        if (!comic) {
            toast('未找到对应的漫画数据。', 'warning');
            return;
        }
        const panel = comic.panels?.[panelIndex];
        if (!panel) return;
        const liveMesId = found?.mesId ?? null;
        const initRaw = String(panel.rawSlotPrompt || panel.prompt || '');
        const bubbles = Array.isArray(panel.bubbles) ? panel.bubbles : [];
        const sfx = panel.sfx && typeof panel.sfx === 'object' ? panel.sfx : { text: '', pos: 'tr' };
        const seedVal = Number(panel.seed) >= 0 ? Number(panel.seed) : -1;
        const modal = openModal({
            title: `微调第 ${panelIndex + 1} 格 · ${comic.title || '剧情漫画'}`,
            subtitle: '支持 @角色 / @服装 / @动作 / @场景 自动展开；修改后仅重绘本格并自动重排漫画页。',
            wide: true,
            body: `
                <div class="cps-comic-panel-editor">
                    <div class="cps-field">
                        <label for="cps-comic-panel-prompt">本格提示词（可含 @角色 / @服装，已保留原始写法）</label>
                        <textarea id="cps-comic-panel-prompt" class="cps-input cps-textarea-sm" rows="4" data-cps-at-textarea="1">${htmlValue(initRaw)}</textarea>
                        <span class="cps-help">出图前会自动展开 @ 词条并强制追加 no text, no speech bubbles, no watermark。</span>
                    </div>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <div class="cps-field">
                            <label for="cps-comic-panel-seed-mode">种子模式</label>
                            <select id="cps-comic-panel-seed-mode" class="cps-input cps-select">
                                <option value="random">🎲 新随机种子（-1）</option>
                                ${seedVal >= 0 ? `<option value="lock">🔒 锁种微调 (${seedVal})</option>` : ''}
                            </select>
                        </div>
                        <div class="cps-field">
                            <label>画幅比例</label>
                            <span class="cps-meta">${htmlValue(panel.aspect || '1:1')} · 自动匹配出图尺寸</span>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label>中文对白气泡</label>
                        <div id="cps-comic-bubble-rows">${bubbles.map((b, i) => this.comicBubbleRowHtml(b, i)).join('')}</div>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" id="cps-comic-bubble-add"><i class="fa-solid fa-plus"></i>添加气泡</button>
                    </div>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <div class="cps-field">
                            <label for="cps-comic-sfx-text">漫画拟声词（SFX，可留空）</label>
                            <input id="cps-comic-sfx-text" class="cps-input" type="text" maxlength="12" value="${htmlValue(sfx.text || '')}" placeholder="例：咚！ / 唰——">
                        </div>
                        <div class="cps-field">
                            <label for="cps-comic-sfx-pos">拟声词位置</label>
                            <select id="cps-comic-sfx-pos" class="cps-input cps-select">
                                ${['tl', 'tr', 'bl', 'br'].map((p) => `<option value="${p}" ${String(sfx.pos || 'tr') === p ? 'selected' : ''}>${{ tl: '左上', tr: '右上', bl: '左下', br: '右下' }[p]}</option>`).join('')}
                            </select>
                        </div>
                    </div>
                </div>`,
        });
        const body = modal.body;
        const ta = body.querySelector('#cps-comic-panel-prompt');
        this.bindAtTextarea(ta);
        const bubbleList = body.querySelector('#cps-comic-bubble-rows');
        const syncBubblesFromDom = () => {
            const rows = Array.from(bubbleList.querySelectorAll('.cps-comic-bubble-row'));
            panel.bubbles = rows.map((row) => ({
                speaker: row.querySelector('[data-b-field="speaker"]')?.value.trim() || '',
                text: row.querySelector('[data-b-field="text"]')?.value.trim() || '',
                style: row.querySelector('[data-b-field="style"]')?.value || 'speech',
                pos: row.querySelector('[data-b-field="pos"]')?.value || 'tl',
            })).filter((b) => b.text);
        };
        bubbleList.addEventListener('click', (ev) => {
            const del = ev.target.closest('[data-bubble-del]');
            if (del) {
                ev.preventDefault();
                del.closest('.cps-comic-bubble-row')?.remove();
                syncBubblesFromDom();
            }
        });
        bubbleList.addEventListener('input', syncBubblesFromDom);
        bubbleList.addEventListener('change', syncBubblesFromDom);
        body.querySelector('#cps-comic-bubble-add')?.addEventListener('click', (ev) => {
            ev.preventDefault();
            const idx = bubbleList.querySelectorAll('.cps-comic-bubble-row').length;
            const wrap = document.createElement('div');
            wrap.innerHTML = this.comicBubbleRowHtml({ speaker: '', text: '', style: 'speech', pos: 'tl' }, idx);
            bubbleList.appendChild(wrap.firstElementChild);
            syncBubblesFromDom();
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const regen = document.createElement('button');
        regen.type = 'button';
        regen.className = 'cps-btn cps-btn-primary';
        regen.innerHTML = '<i class="fa-solid fa-bolt"></i>⚡ 仅重绘本格';
        regen.addEventListener('click', async () => {
            const rawText = String(ta.value || '').trim();
            if (!rawText) {
                toast('本格提示词不能为空。', 'warning');
                return;
            }
            syncBubblesFromDom();
            const sfxText = body.querySelector('#cps-comic-sfx-text')?.value.trim() || '';
            panel.sfx = { text: sfxText.slice(0, 12), pos: body.querySelector('#cps-comic-sfx-pos')?.value || 'tr' };
            panel.seedMode = body.querySelector('#cps-comic-panel-seed-mode')?.value === 'lock' ? 'lock' : 'random';
            modal.close();
            try {
                await this.withBusy(`重绘第 ${panelIndex + 1} 格…`, () => this.generateComicImageForPanel(found.comic, panelIndex, { overrideRawText: rawText }));
                if (liveMesId !== null && found.msg) {
                    found.msg.extra = found.msg.extra || {};
                    found.msg.extra.cpsComics = found.msg.extra.cpsComics || [];
                    if (!found.msg.extra.cpsComics.some((c) => c.id === found.comic.id)) found.msg.extra.cpsComics.push(found.comic);
                    getSTContext()?.saveChatDebounced?.();
                    this.renderChatMessageComics(liveMesId);
                }
                if (this.comicWorkshopState?.comic?.id === found.comic.id) {
                    this.comicWorkshopState.comic = found.comic;
                    this.renderComicWorkshop?.();
                    this.renderComicWorkshopPreview?.();
                }
                toast(`第 ${panelIndex + 1} 格已重绘并刷新漫画页。`, 'success');
            } catch (err) {
                this.reportError?.(err, `重绘第 ${panelIndex + 1} 格失败`);
            }
        });
        footer.append(cancel, regen);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    comicBubbleRowHtml(bubble = {}, index = 0) {
        const b = bubble || {};
        const styles = { speech: '对话气泡', thought: '思考云朵泡', shout: '喊叫尖刺泡', narration: '方框旁白条' };
        const positions = { tl: '左上', tr: '右上', bl: '左下', br: '右下' };
        return `<div class="cps-comic-bubble-row" data-bubble-index="${index}">
            <input type="text" class="cps-input cps-input-sm" data-b-field="speaker" placeholder="说话人" value="${htmlValue(b.speaker || '')}">
            <input type="text" class="cps-input cps-input-sm" data-b-field="text" placeholder="台词（≤18字）" maxlength="30" value="${htmlValue(b.text || '')}">
            <select class="cps-input cps-select cps-select-sm" data-b-field="style">${Object.entries(styles).map(([k, v]) => `<option value="${k}" ${String(b.style || 'speech') === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            <select class="cps-input cps-select cps-select-sm" data-b-field="pos">${Object.entries(positions).map(([k, v]) => `<option value="${k}" ${String(b.pos || 'tl') === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
            <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-bubble-del title="删除此气泡">×</button>
        </div>`;
    },

    /* ------------------------------------------------------------------ */
    /* Standalone comic workshop                                           */
    /* ------------------------------------------------------------------ */

    getComicWorkshopState() {
        if (!this.comicWorkshopState) {
            const cfg = getChatIllustrationSettings();
            this.comicWorkshopState = {
                inputText: '',
                panelCount: Number(cfg.comicPanelCount) >= 6 ? 6 : 4,
                layout: normalizeComicLayout(cfg.comicLayout, Number(cfg.comicPanelCount) >= 6 ? 6 : 4),
                renderMode: cfg.comicRenderMode === 'single' ? 'single' : 'panels',
                filter: COMIC_FILTERS[cfg.comicFilter] ? cfg.comicFilter : 'color',
                showBubbles: cfg.comicShowBubbles !== false,
                profileId: '',
                comic: null,
                linkedMesId: null,
                busy: false,
                statusText: '',
            };
        }
        return this.comicWorkshopState;
    },

    openMessageInComicWorkshop(mesId) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || !String(msg.mes || '').trim()) {
            toast('该楼层没有可载入的正文。', 'warning');
            return;
        }
        const st = this.getComicWorkshopState();
        st.inputText = String(msg.mes || '');
        st.comic = null;
        st.linkedMesId = null;
        this.switchTab?.('comic');
        this.renderComicWorkshop?.();
        toast('已载入该楼层正文到漫画工坊。', 'success');
    },

    openComicInWorkshop(comic, { mesId = null } = {}) {
        if (!comic) return;
        const st = this.getComicWorkshopState();
        st.comic = comic;
        st.linkedMesId = mesId;
        st.inputText = String(comic.sourceText || '');
        st.panelCount = (comic.panels || []).length >= 5 ? 6 : 4;
        st.layout = normalizeComicLayout(comic.layout, st.panelCount);
        st.renderMode = comic.renderMode === 'single' ? 'single' : 'panels';
        st.filter = COMIC_FILTERS[comic.filter] ? comic.filter : 'color';
        st.showBubbles = comic.showBubbles !== false;
        st.profileId = comic.profileId || '';
        this.switchTab?.('comic');
        this.renderComicWorkshop?.();
        toast('已载入漫画工坊，可逐格微调重绘。', 'success');
    },

    renderComicWorkshop() {
        const rootEl = this.root?.querySelector('#cps-comic-root');
        if (!rootEl) return;
        const st = this.getComicWorkshopState();
        const cfg = getChatIllustrationSettings();
        const profiles = Object.values(getProfiles() || {});
        const comic = st.comic;
        const layoutOptions = Object.entries(COMIC_LAYOUTS).map(([k, v]) => `<option value="${k}" ${st.layout === k ? 'selected' : ''}>${v.label}</option>`).join('');
        const modeOptions = Object.entries(COMIC_RENDER_MODES).map(([k, v]) => `<option value="${k}" ${st.renderMode === k ? 'selected' : ''}>${v.label}</option>`).join('');
        const filterOptions = Object.entries(COMIC_FILTERS).map(([k, v]) => `<option value="${k}" ${st.filter === k ? 'selected' : ''}>${v.label}</option>`).join('');
        const taskComicProfileId = resolveProfileIdForTask('comic');
        const taskComicProfileName = profiles.find((p) => p.id === taskComicProfileId)?.name || '当前档案';
        const profileOptions = [`<option value="">跟随剧情漫画专用档案（${htmlValue(taskComicProfileName)}）</option>`].concat(profiles.map((p) => `<option value="${htmlValue(p.id)}" ${st.profileId === p.id ? 'selected' : ''}>${htmlValue(p.name)}</option>`)).join('');
        const panelsHtml = comic ? (comic.panels || []).map((p, idx) => {
            const bubbles = Array.isArray(p.bubbles) ? p.bubbles : [];
            const sfx = p.sfx || { text: '', pos: 'tr' };
            return `<article class="cps-comic-panel-card" data-workshop-panel="${idx}">
                <div class="cps-comic-panel-card-head">
                    <b>第 ${idx + 1} 格 <em class="cps-comic-beat">${htmlValue(p.beat || '')}</em></b>
                    <span class="cps-meta">${htmlValue(p.aspect || '1:1')} · ${p.status === 'loading' ? '绘制中…' : p.status === 'error' ? '失败' : p.status === 'ready' ? `seed ${p.seed}` : '待绘制'}</span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-workshop-regen-panel="${idx}">⚡ 单独重绘本格</button>
                </div>
                <div class="cps-comic-panel-card-body">
                    <canvas class="cps-comic-panel-thumb" data-panel-thumb="${idx}" width="360" height="240"></canvas>
                    <div class="cps-comic-panel-fields">
                        <label class="cps-meta">提示词（支持 @角色 / @服装 联想）</label>
                        <textarea class="cps-input cps-textarea-sm" rows="4" data-workshop-panel-input="${idx}" data-cps-at-textarea="1">${htmlValue(p.rawSlotPrompt || p.prompt || '')}</textarea>
                        <div class="cps-comic-panel-bubbles" data-workshop-bubbles="${idx}">
                            ${bubbles.map((b, bi) => this.comicBubbleRowHtml(b, bi)).join('')}
                        </div>
                        <div class="cps-comic-panel-actions">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-workshop-add-bubble="${idx}"><i class="fa-solid fa-plus"></i>气泡</button>
                            <input type="text" class="cps-input cps-input-sm cps-comic-sfx-input" data-workshop-sfx="${idx}" placeholder="拟声词（可空）" maxlength="12" value="${htmlValue(sfx.text || '')}">
                            <select class="cps-input cps-select cps-select-sm" data-workshop-sfx-pos="${idx}">${['tl', 'tr', 'bl', 'br'].map((pos) => `<option value="${pos}" ${String(sfx.pos || 'tr') === pos ? 'selected' : ''}>${{ tl: '左上', tr: '右上', bl: '左下', br: '右下' }[pos]}</option>`).join('')}</select>
                            <select class="cps-input cps-select cps-select-sm" data-workshop-seed-mode="${idx}">
                                <option value="random" ${p.seedMode !== 'lock' ? 'selected' : ''}>🎲 随机种子</option>
                                <option value="lock" ${p.seedMode === 'lock' ? 'selected' : ''}>🔒 锁种微调${Number(p.seed) >= 0 ? ` (${p.seed})` : ''}</option>
                            </select>
                        </div>
                    </div>
                </div>
            </article>`;
        }).join('') : '<div class="cps-comic-workshop-empty"><i class="fa-solid fa-clapperboard"></i><b>还没有分镜脚本</b><span>在上方粘贴或载入剧情文本，点击「AI 生成分镜脚本」开始创作。</span></div>';

        rootEl.innerHTML = `
            <div class="cps-comic-workshop">
                <section class="cps-card cps-comic-ws-inputcard">
                    <div class="cps-card-head"><div class="cps-card-heading"><b>🎬 漫画工坊 · 分镜脚本</b><span class="cps-meta">自由粘贴剧情或载入最新楼层，支持 4/6 格、逐格高清或极速单图</span></div></div>
                    <div class="cps-comic-ws-inputbar">
                        <textarea id="cps-comic-workshop-input" class="cps-input cps-textarea" rows="5" placeholder="粘贴任意剧情文本，或点击「载入最新楼层正文」…">${htmlValue(st.inputText || '')}</textarea>
                        <div class="cps-comic-ws-controls">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-comic-ws-load-latest><i class="fa-solid fa-download"></i>载入最新楼层正文</button>
                            <div class="cps-inline-field"><span>格数</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="panelCount"><option value="4" ${st.panelCount === 4 ? 'selected' : ''}>4 格</option><option value="6" ${st.panelCount === 6 ? 'selected' : ''}>6 格</option></select></div>
                            <div class="cps-inline-field"><span>渲染模式</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="renderMode">${modeOptions}</select></div>
                            <div class="cps-inline-field"><span>目标档案</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="profileId">${profileOptions}</select></div>
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-comic-ws-generate ${st.busy ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i>AI 生成分镜脚本</button>
                        </div>
                        <div class="cps-comic-ws-status cps-meta" id="cps-comic-ws-status">${htmlValue(st.statusText || '')}</div>
                    </div>
                </section>
                <div class="cps-comic-workshop-grid">
                    <section class="cps-card cps-comic-ws-panels">
                        <div class="cps-card-head"><div class="cps-card-heading"><b>分镜卡片</b><span class="cps-meta">${comic ? `${htmlValue(comic.title || '')} · ${(comic.panels || []).length} 格` : '逐格可独立编辑与重绘'}</span></div></div>
                        <div class="cps-comic-panel-list" id="cps-comic-panel-list">${panelsHtml}</div>
                    </section>
                    <section class="cps-card cps-comic-ws-preview">
                        <div class="cps-card-head"><div class="cps-card-heading"><b>实时成片预览</b><span class="cps-meta">点击画布任意一格可选中对应分镜编辑</span></div></div>
                        <div class="cps-comic-ws-previewbar">
                            <div class="cps-inline-field"><span>版式</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="layout">${layoutOptions}</select></div>
                            <div class="cps-inline-field"><span>滤镜</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="filter">${filterOptions}</select></div>
                            <label class="cps-check cps-check-compact"><input type="checkbox" data-comic-ws="showBubbles" ${st.showBubbles ? 'checked' : ''}><span>显示中文气泡</span></label>
                        </div>
                        <div class="cps-comic-ws-canvaswrap">
                            <canvas id="cps-comic-workshop-canvas" class="cps-comic-canvas cps-comic-workshop-canvas"></canvas>
                        </div>
                        <div class="cps-comic-ws-exportbar">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-comic-ws-export><i class="fa-solid fa-file-export"></i>导出高清 PNG</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-comic-ws-save-history><i class="fa-solid fa-clock-rotate-left"></i>存入 Comfy 历史图库</button>
                        </div>
                    </section>
                </div>
            </div>`;
        this.attachComicWorkshopListeners(rootEl);
    },

    attachComicWorkshopListeners(rootEl) {
        const st = this.getComicWorkshopState();
        const inputEl = rootEl.querySelector('#cps-comic-workshop-input');
        inputEl?.addEventListener('input', () => { st.inputText = inputEl.value; });
        rootEl.querySelector('[data-comic-ws-load-latest]')?.addEventListener('click', (ev) => {
            ev.preventDefault();
            const ctx = getSTContext();
            const chat = ctx?.chat || [];
            for (let i = chat.length - 1; i >= 0; i -= 1) {
                if (chat[i] && !chat[i].is_user && String(chat[i].mes || '').trim()) {
                    st.inputText = String(chat[i].mes || '');
                    st.linkedMesId = null;
                    if (inputEl) inputEl.value = st.inputText;
                    toast(`已载入最新楼层正文（#${i}）。`, 'success');
                    return;
                }
            }
            toast('当前聊天中没有可用的 AI 回复楼层。', 'warning');
        });
        rootEl.querySelectorAll('[data-comic-ws]').forEach((el) => {
            const key = el.dataset.comicWs;
            const handler = () => {
                if (el.type === 'checkbox') st[key] = Boolean(el.checked);
                else if (key === 'panelCount') st[key] = Number(el.value) >= 6 ? 6 : 4;
                else if (key === 'profileId') st[key] = String(el.value || '');
                else st[key] = el.value;
                if (st.comic) {
                    if (key === 'layout') st.comic.layout = normalizeComicLayout(st.layout, (st.comic.panels || []).length);
                    if (key === 'filter') st.comic.filter = st.filter;
                    if (key === 'showBubbles') st.comic.showBubbles = st.showBubbles;
                    if (key === 'renderMode') st.comic.renderMode = st.renderMode;
                    if (st.linkedMesId !== null) getSTContext()?.saveChatDebounced?.();
                }
                this.renderComicWorkshopPreview?.();
            };
            el.addEventListener('change', handler);
            if (el.tagName === 'SELECT' && (key === 'layout' || key === 'filter')) el.addEventListener('change', handler);
        });
        rootEl.querySelector('[data-comic-ws-generate]')?.addEventListener('click', async (ev) => {
            ev.preventDefault();
            if (st.busy) return;
            const text = String(inputEl?.value || st.inputText || '').trim();
            if (!text) {
                toast('请先粘贴剧情文本或载入最新楼层正文。', 'warning');
                return;
            }
            st.busy = true;
            st.statusText = '正在生成漫画分镜脚本…';
            this.renderComicWorkshop();
            try {
                const comic = await this.generateComicScript({
                    text,
                    panelCount: st.panelCount,
                    layout: st.layout,
                    renderMode: st.renderMode,
                    filter: st.filter,
                    showBubbles: st.showBubbles,
                    profileId: st.profileId,
                });
                st.comic = comic;
                st.linkedMesId = null;
                st.statusText = `分镜脚本已生成：${comic.title}（${comic.panels.length} 格），正在绘制画面…`;
                this.renderComicWorkshop();
                await this.withBusy('绘制漫画画面…', async () => {
                    await this.renderComicImages(comic, {
                        profileId: st.profileId,
                        onProgress: () => {
                            st.statusText = `正在绘制：${comic.renderMode === 'single' ? '极速四宫格' : `${comic.panels.filter((p) => p.status === 'ready').length}/${comic.panels.length} 格完成`}`;
                            this.renderComicWorkshop();
                        },
                    });
                });
                st.statusText = '全部画面已绘制完成，可逐格微调或导出。';
                st.busy = false;
                this.renderComicWorkshop();
                await this.renderComicWorkshopPreview?.();
            } catch (err) {
                st.busy = false;
                st.statusText = `生成失败：${err?.message || err}`;
                this.renderComicWorkshop();
                this.reportError?.(err, '生成漫画分镜失败');
            }
        });

        // Panel card events
        rootEl.querySelectorAll('[data-workshop-panel-input]').forEach((ta) => {
            const idx = Number(ta.dataset.workshopPanelInput);
            this.bindAtTextarea(ta);
            ta.addEventListener('input', () => {
                const p = st.comic?.panels?.[idx];
                if (p) p.rawSlotPrompt = ta.value;
            });
        });
        rootEl.querySelectorAll('[data-workshop-bubbles]').forEach((box) => {
            const idx = Number(box.dataset.workshopBubbles);
            const sync = () => {
                const p = st.comic?.panels?.[idx];
                if (!p) return;
                p.bubbles = Array.from(box.querySelectorAll('.cps-comic-bubble-row')).map((row) => ({
                    speaker: row.querySelector('[data-b-field="speaker"]')?.value.trim() || '',
                    text: row.querySelector('[data-b-field="text"]')?.value.trim() || '',
                    style: row.querySelector('[data-b-field="style"]')?.value || 'speech',
                    pos: row.querySelector('[data-b-field="pos"]')?.value || 'tl',
                })).filter((b) => b.text);
                this.renderComicWorkshopPreview?.();
                if (st.linkedMesId !== null) getSTContext()?.saveChatDebounced?.();
            };
            box.addEventListener('input', sync);
            box.addEventListener('change', sync);
            box.addEventListener('click', (ev) => {
                const del = ev.target.closest('[data-bubble-del]');
                if (del) {
                    ev.preventDefault();
                    del.closest('.cps-comic-bubble-row')?.remove();
                    sync();
                }
            });
        });
        rootEl.querySelectorAll('[data-workshop-add-bubble]').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                ev.preventDefault();
                const idx = Number(btn.dataset.workshopAddBubble);
                const box = rootEl.querySelector(`[data-workshop-bubbles="${idx}"]`);
                if (!box) return;
                const holder = document.createElement('div');
                holder.innerHTML = this.comicBubbleRowHtml({ speaker: '', text: '', style: 'speech', pos: 'tl' }, 0);
                const row = holder.firstElementChild;
                box.appendChild(row);
                const p = st.comic?.panels?.[idx];
                if (p) {
                    p.bubbles = Array.isArray(p.bubbles) ? p.bubbles : [];
                    p.bubbles.push({ speaker: '', text: '', style: 'speech', pos: 'tl' });
                }
            });
        });
        rootEl.querySelectorAll('[data-workshop-sfx]').forEach((inp) => {
            const idx = Number(inp.dataset.workshopSfx);
            inp.addEventListener('input', () => {
                const p = st.comic?.panels?.[idx];
                if (!p) return;
                p.sfx = { text: inp.value.trim().slice(0, 12), pos: p.sfx?.pos || 'tr' };
                this.renderComicWorkshopPreview?.();
            });
        });
        rootEl.querySelectorAll('[data-workshop-sfx-pos]').forEach((sel) => {
            const idx = Number(sel.dataset.workshopSfxPos);
            sel.addEventListener('change', () => {
                const p = st.comic?.panels?.[idx];
                if (!p) return;
                p.sfx = { text: p.sfx?.text || '', pos: sel.value || 'tr' };
                this.renderComicWorkshopPreview?.();
            });
        });
        rootEl.querySelectorAll('[data-workshop-seed-mode]').forEach((sel) => {
            const idx = Number(sel.dataset.workshopSeedMode);
            sel.addEventListener('change', () => {
                const p = st.comic?.panels?.[idx];
                if (p) p.seedMode = sel.value === 'lock' ? 'lock' : 'random';
            });
        });
        rootEl.querySelectorAll('[data-workshop-regen-panel]').forEach((btn) => {
            btn.addEventListener('click', async (ev) => {
                ev.preventDefault();
                const idx = Number(btn.dataset.workshopRegenPanel);
                const comic = st.comic;
                if (!comic || st.busy) return;
                const ta = rootEl.querySelector(`[data-workshop-panel-input="${idx}"]`);
                const rawText = ta ? String(ta.value || '') : null;
                st.busy = true;
                st.statusText = `正在重绘第 ${idx + 1} 格…`;
                this.renderComicWorkshop();
                try {
                    await this.withBusy(`重绘第 ${idx + 1} 格…`, () => this.generateComicImageForPanel(comic, idx, { overrideRawText: rawText, profileId: st.profileId }));
                    st.statusText = `第 ${idx + 1} 格已重绘。`;
                    st.busy = false;
                    if (st.linkedMesId !== null) getSTContext()?.saveChatDebounced?.();
                    this.renderComicWorkshop();
                    await this.renderComicWorkshopPreview?.();
                } catch (err) {
                    st.busy = false;
                    st.statusText = `第 ${idx + 1} 格重绘失败：${err?.message || err}`;
                    this.renderComicWorkshop();
                    this.reportError?.(err, `重绘第 ${idx + 1} 格失败`);
                }
            });
        });
        const canvas = rootEl.querySelector('#cps-comic-workshop-canvas');
        if (canvas) {
            canvas.addEventListener('click', (ev) => {
                const rects = canvas._cpsComicRects || [];
                if (!rects.length) return;
                const r = canvas.getBoundingClientRect();
                const x = (ev.clientX - r.left) * (canvas.width / r.width);
                const y = (ev.clientY - r.top) * (canvas.height / r.height);
                const idx = findPanelIndexAtPoint(x, y, rects);
                if (idx < 0) return;
                rootEl.querySelectorAll('.cps-comic-panel-card').forEach((c, i) => c.classList.toggle('is-selected', i === idx));
                const card = rootEl.querySelector(`[data-workshop-panel="${idx}"]`);
                card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                const ta = rootEl.querySelector(`[data-workshop-panel-input="${idx}"]`);
                ta?.focus({ preventScroll: true });
            });
        }
        rootEl.querySelector('[data-comic-ws-export]')?.addEventListener('click', async (ev) => {
            ev.preventDefault();
            await this.exportComicWorkshopPng?.();
        });
        rootEl.querySelector('[data-comic-ws-save-history]')?.addEventListener('click', async (ev) => {
            ev.preventDefault();
            await this.saveComicWorkshopToHistory?.();
        });
        // draw thumbs + preview asynchronously
        this.renderWorkshopPanelThumbs?.(rootEl);
        this.renderComicWorkshopPreview?.();
    },

    async renderWorkshopPanelThumbs(rootEl) {
        const st = this.getComicWorkshopState();
        const comic = st.comic;
        if (!comic) return;
        for (let i = 0; i < (comic.panels || []).length; i += 1) {
            const cv = rootEl.querySelector(`[data-panel-thumb="${i}"]`);
            if (!cv) continue;
            const p = comic.panels[i];
            const imgEntry = comic.renderMode === 'single' && comic.single
                ? { blob: comic.single.blob || null, historyId: comic.single.historyId || '', diskPath: comic.single.diskPath || '' }
                : { blob: p.blob || null, historyId: p.historyId || '', diskPath: p.diskPath || '' };
            const img = await this.resolveComicImageElement(imgEntry);
            const ctx = cv.getContext?.('2d');
            if (!ctx) continue;
            ctx.fillStyle = '#e5e7eb';
            ctx.fillRect(0, 0, cv.width, cv.height);
            if (img) {
                const iw = img.naturalWidth || img.width || 1;
                const ih = img.naturalHeight || img.height || 1;
                const scale = Math.max(cv.width / iw, cv.height / ih);
                const dw = iw * scale, dh = ih * scale;
                ctx.drawImage(img, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
            }
        }
    },

    async renderComicWorkshopPreview() {
        const rootEl = this.root?.querySelector('#cps-comic-root');
        const canvas = rootEl?.querySelector('#cps-comic-workshop-canvas');
        const st = this.getComicWorkshopState();
        if (!canvas) return;
        if (!st.comic) {
            const ctx = canvas.getContext?.('2d');
            if (ctx) {
                canvas.width = 600;
                canvas.height = 300;
                ctx.fillStyle = '#f8fafc';
                ctx.fillRect(0, 0, 600, 300);
                ctx.fillStyle = '#94a3b8';
                ctx.font = '600 20px "Microsoft YaHei", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText('生成分镜脚本后将在此实时预览漫画成片', 300, 150);
            }
            return;
        }
        st.comic.layout = normalizeComicLayout(st.layout, (st.comic.panels || []).length);
        st.comic.filter = st.filter;
        st.comic.showBubbles = st.showBubbles;
        const res = await this.composeComicToCanvas(canvas, st.comic, { mesId: st.linkedMesId });
        if (res?.rects) canvas._cpsComicRects = res.rects;
    },

    async openComicWorkshopFromComicCard(comic) {
        this.openComicInWorkshop(comic);
    },

    async composeWorkshopBlob() {
        const st = this.getComicWorkshopState();
        const rootEl = this.root?.querySelector('#cps-comic-root');
        const canvas = rootEl?.querySelector('#cps-comic-workshop-canvas');
        if (!st.comic || !canvas) return null;
        await this.renderComicWorkshopPreview();
        return canvasToBlob(canvas, 'image/png');
    },

    async composeComicBlob(comic) {
        if (!comic) return null;
        const canvas = document.createElement('canvas');
        await this.composeComicToCanvas(canvas, comic);
        return canvasToBlob(canvas, 'image/png');
    },

    async exportComicPng(comic) {
        const blob = await this.composeComicBlob(comic);
        if (!blob) {
            toast('暂无可导出的漫画成片。', 'warning');
            return;
        }
        const safeName = String(comic?.title || 'comic').replace(/[\\/:*?"<>|]/g, '_').slice(0, 24);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 2000);
        toast('已导出高清漫画 PNG。', 'success');
    },

    async saveComicToHistory(comic, precomputedBlob = null) {
        const blob = precomputedBlob || await this.composeComicBlob(comic);
        if (!blob) {
            toast('暂无可保存的漫画成片。', 'warning');
            return;
        }
        const now = Date.now();
        const record = {
            id: makeId('comic'),
            title: comic?.title || '剧情漫画',
            kind: 'comic',
            source: 'comic-workshop',
            taskType: 'comic',
            createdAt: now,
            seed: -1,
            positive: Array.isArray(comic?.panels) ? comic.panels.map((p) => p.prompt || '').filter(Boolean).join(' | ') : '',
            negative: '',
            characterIds: Array.from(new Set((comic?.panels || []).flatMap((p) => p.characterIds || []))),
            outfitIds: Array.from(new Set((comic?.panels || []).flatMap((p) => p.outfitIds || []))),
            gen: { width: 1200, height: 1200 },
            images: [{ blob, thumbBlob: blob, mimeType: 'image/png', diskPath: '' }],
        };
        try {
            await addHistory(record);
            this.historyCount = (this.historyCount || 0) + 1;
            await this.refreshHistoryCache?.().catch(() => {});
            toast('已存入 Comfy 历史图库。', 'success');
        } catch (err) {
            this.reportError?.(err, '保存漫画到历史失败');
        }
    },

    async exportComicWorkshopPng() {
        const st = this.getComicWorkshopState();
        if (!st.comic) {
            toast('暂无可导出的漫画成片。', 'warning');
            return;
        }
        const blob = await this.composeWorkshopBlob();
        if (!blob) {
            toast('暂无可导出的漫画成片。', 'warning');
            return;
        }
        await this.exportComicPngWithBlob(st.comic, blob);
    },

    async exportComicPngWithBlob(comic, blob) {
        const safeName = String(comic?.title || 'comic').replace(/[\\/:*?"<>|]/g, '_').slice(0, 24);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeName}_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 2000);
        toast('已导出高清漫画 PNG。', 'success');
    },

    async saveComicWorkshopToHistory() {
        const blob = await this.composeWorkshopBlob();
        if (!blob) {
            toast('暂无可保存的漫画成片。', 'warning');
            return;
        }
        const st = this.getComicWorkshopState();
        await this.saveComicToHistory(st.comic, blob);
    },
};

function im_ok(img) {
    return Boolean(img && (img.naturalWidth || img.width));
}
