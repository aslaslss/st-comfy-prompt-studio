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
    buildStoryboardCharacterIndex,
    buildComicSinglePrompt,
    buildNativeComicPagePrompt,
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
    COMIC_ART_STYLES,
    PANEL_ASPECTS,
    normalizeComicLayout,
    clampComicPanelCount,
    describeLayoutPanelSlots,
    partitionComicPages,
    pickNearestPanelAspect,
    computeComicPanelRects,
    findPanelIndexAtPoint,
    renderComicPage,
    canvasToBlob,
    listComicArtStyles,
    resolveComicArtStyle,
    buildComicStyleGenerateOptions,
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

/** R8.4.2: explicit workshop profile > art style boundProfileId (if profile exists) > comic task profile. */
export function resolveComicGenerationProfileId(profileId = '', art = null) {
    const explicit = String(profileId || '').trim();
    if (explicit) return explicit;
    const bound = String(art?.boundProfileId || '').trim();
    if (bound) {
        try {
            const profiles = getProfiles?.() || {};
            if (profiles[bound]) return bound;
        } catch { /* ignore */ }
    }
    return resolveProfileIdForTask('comic') || '';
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
        // R8.3: reuse storyboard [LOCKED_EN]/[ZH_ONLY] labelled index for consistent look & outfit locking.
        return buildStoryboardCharacterIndex(characters || []);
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
        // R8.2: stable-key cache (historyId || diskPath, FIFO max 60) + WeakMap for pure in-memory blobs; no per-call Map leak.
        const cacheKey = String(entry.historyId || entry.diskPath || '').trim();
        const blob = entry.blob || null;
        if (blob && typeof WeakMap !== 'undefined') {
            if (!this._comicBlobImgCache) this._comicBlobImgCache = new WeakMap();
            if (this._comicBlobImgCache.has(blob)) return this._comicBlobImgCache.get(blob);
        }
        if (cacheKey) {
            if (!(this._comicImageEls instanceof Map)) this._comicImageEls = new Map();
            if (this._comicImageEls.has(cacheKey)) return this._comicImageEls.get(cacheKey);
        }
        let srcBlob = blob;
        let diskPath = String(entry.diskPath || '').trim();
        if (!srcBlob && !diskPath && entry.historyId) {
            const rec = await getHistoryById(entry.historyId).catch(() => null);
            srcBlob = rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob || null;
            diskPath = String(rec?.images?.[0]?.diskPath || '').trim();
        }
        let url = '';
        let createdUrl = '';
        if (diskPath) {
            url = diskPath;
        } else if (srcBlob) {
            try {
                createdUrl = URL.createObjectURL(srcBlob);
                url = createdUrl;
            } catch {
                url = '';
            }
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
            if (img) {
                if (createdUrl && cacheKey) {
                    if (!(this._comicBlobUrls instanceof Map)) this._comicBlobUrls = new Map();
                    this._comicBlobUrls.set(cacheKey, createdUrl);
                    // keep url alive for canvas draw
                    if (!Array.isArray(this._comicLiveUrls)) this._comicLiveUrls = [];
                    this._comicLiveUrls.push(createdUrl);
                }
                if (cacheKey) {
                    if (!(this._comicImageEls instanceof Map)) this._comicImageEls = new Map();
                    this._comicImageEls.set(cacheKey, img);
                    while (this._comicImageEls.size > 60) {
                        const oldestKey = this._comicImageEls.keys().next().value;
                        this._comicImageEls.delete(oldestKey);
                        const oldUrl = this._comicBlobUrls instanceof Map ? this._comicBlobUrls.get(oldestKey) : '';
                        if (oldUrl && String(oldUrl).startsWith('blob:')) {
                            try { URL.revokeObjectURL(oldUrl); } catch { /* ignore */ }
                            this._comicBlobUrls.delete(oldestKey);
                        }
                    }
                }
                if (blob && typeof WeakMap !== 'undefined') {
                    if (!this._comicBlobImgCache) this._comicBlobImgCache = new WeakMap();
                    this._comicBlobImgCache.set(blob, img);
                }
            } else if (createdUrl) {
                try { URL.revokeObjectURL(createdUrl); } catch { /* ignore */ }
            }
            if (img && !this._comicImageEls) this._comicImageEls = new Map();
            return img;
        } catch {
            if (createdUrl) {
                try { URL.revokeObjectURL(createdUrl); } catch { /* ignore */ }
            }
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
        artStyle = '',
        directorNote = '',
    } = {}) {
        const cleanText = sanitizeStoryMessageForStoryboard(text);
        if (!cleanText) throw new Error('没有可改编成漫画的剧情正文。');
        const resolvedProfileId = resolveProfileIdForTask('comic', profileId);
        const count = clampComicPanelCount(panelCount);
        const normLayout = normalizeComicLayout(layout, count);
        const mode = renderMode === 'single' ? 'single' : renderMode === 'native' ? 'native' : 'panels';
        const merged = await this.loadComicMergedContext();
        const style = merged.style;
        const cfg = getChatIllustrationSettings();
        const effArtStyleId = String(artStyle || cfg.comicArtStyle || 'profile');
        const art = resolveComicArtStyle(effArtStyleId, {
            customArtStyles: cfg.comicCustomArtStyles || [],
            styleOverrides: cfg.comicStyleOverrides || {},
        });
        const cleanDirectorNote = String(directorNote || '').trim();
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
            comic_mode: mode === 'single' ? 'mode B single-image paginated comic page' : mode === 'native' ? 'mode C native MOSS comic with baked Chinese bubbles & SFX' : 'mode A individual high-res panel renders composited by Canvas',
            panel_slots: describeLayoutPanelSlots(normLayout, count),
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
        // R8.4: inject art style direction so the storyboard AI adapts staging to the chosen visual style.
        if (art.storyboardHint) {
            userPrompt = `${userPrompt}\n\n[ART STYLE DIRECTION]\n${art.storyboardHint}`;
        }
        if (cleanDirectorNote) {
            userPrompt = `${userPrompt}\n\n[DIRECTOR NOTE]\n${cleanDirectorNote}`;
        }
        let routeMax = 0;
        try {
            const route = resolveFeatureAiRoute('chatComic');
            routeMax = Number(route?.config?.maxTokens) || 0;
        } catch { routeMax = 0; }
        const floor = count >= 8 ? 8192 : count >= 6 ? 6144 : 4096;
        const raw = await requestAiCompletion({
            systemPrompt,
            userPrompt,
            temperature: 0.55,
            maxTokens: Math.max(floor, routeMax || floor),
            taskName: `${count}格剧情漫画分镜`,
            featureKey: 'chatComic',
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
                artStyle: effArtStyleId,
                artStyleResolved: art,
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
            title: parsed.title || `${count}格剧情漫画`,
            layout: normLayout,
            renderMode: mode,
            filter: COMIC_FILTERS[filter] ? filter : 'color',
            showBubbles: showBubbles !== false,
            artStyle: effArtStyleId,
            directorNote: cleanDirectorNote,
            profileId: String(resolvedProfileId || ''),
            createdAt: Date.now(),
            sourceText: cleanText,
            rawScript: raw,
            panels,
            panelCount: count,
            cropAlign: 'top',
            single: null,
            status: 'script',
        };
    },

    async generateComicImageForPanel(comic, panelIndex, { overrideRawText = null, profileId = '' } = {}) {
        const panel = comic?.panels?.[panelIndex];
        if (!panel) return;
        const cfg = getChatIllustrationSettings();
        const effArtStyleId = String(comic?.artStyle || cfg.comicArtStyle || 'profile');
        const art = resolveComicArtStyle(effArtStyleId, {
            customArtStyles: cfg.comicCustomArtStyles || [],
            styleOverrides: cfg.comicStyleOverrides || {},
        });
        const styleGenOptions = buildComicStyleGenerateOptions(art, cfg.comicKeepTriggerToken !== false);
        const isManualEdit = overrideRawText !== null || panel.manualRawEdited === true;
        const hasStructuredSubjects = !isManualEdit && Array.isArray(panel.subjects) && panel.subjects.length > 0;
        let rawText = overrideRawText !== null ? String(overrideRawText || '') : String(panel.rawSlotPrompt || panel.prompt || '');
        let expanded = null;
        let positive = '';
        let structuredCharIds = [];
        let structuredOutfitIds = [];
        if (hasStructuredSubjects) {
            // R8.2: first render (or untouched structured prompt) must assemble from R8 subjects[] directly,
            // never flatten panel.rawSlotPrompt back through expandAtTextForComic into "the woman the man" comma soup.
            try {
                const merged = await this.loadComicMergedContext();
                const built = assembleComicPanelPrompt(panel, {
                    characters: merged.characters,
                    outfits: merged.outfits,
                    customKeywords: merged.customKeywords,
                    currentCardKey: merged.cardKey,
                    style: merged.style,
                    soloLock: merged.soloLock,
                    contextText: comic?.sourceText || '',
                    artStyle: effArtStyleId,
                    artStyleResolved: art,
                });
                positive = String(built.prompt || '');
                structuredCharIds = Array.isArray(built.characterIds) ? built.characterIds : [];
                structuredOutfitIds = Array.isArray(built.outfitIds) ? built.outfitIds : [];
                if (built.rawSlotPrompt) {
                    panel.rawSlotPrompt = built.rawSlotPrompt;
                    rawText = built.rawSlotPrompt;
                }
            } catch {
                positive = '';
            }
        }
        if (!hasStructuredSubjects || !positive) {
            rawText = overrideRawText !== null ? String(overrideRawText || '') : String(panel.rawSlotPrompt || panel.prompt || '');
            try {
                expanded = await this.expandAtTextForComic(rawText, { contextText: comic?.sourceText || '' });
            } catch {
                expanded = null;
            }
            positive = expanded?.text ? String(expanded.text) : String(panel.prompt || rawText);
        }
        if (positive && !positive.toLowerCase().includes('no text')) positive = `${positive}, ${FORBID_TEXT}`;
        panel.rawSlotPrompt = rawText;
        panel.prompt = positive;
        // R8 3.2 / R8.2: auto-layout picks nearest 64px aspect for this panel's slot; profile strategy leaves native profile size untouched.
        let dims = aspectDims(panel.aspect);
        const strategy = comic?.aspectStrategy || 'auto-layout';
        if (strategy !== 'profile' && !panel.aspectOverride && strategy === 'auto-layout') {
            try {
                const count = (comic.panels || []).length;
                const norm = normalizeComicLayout(comic.layout, count);
                const sz = computeComicCanvasSize(norm, count);
                const rects = computeComicPanelRects(norm, count, sz.width, sz.height);
                const rect = rects[panelIndex];
                if (rect) {
                    const nearest = pickNearestPanelAspect(rect.w, rect.h);
                    panel.autoAspect = nearest;
                    dims = aspectDims(nearest);
                }
            } catch { /* fallback to AI aspect */ }
        }
        const useProfileNativeDims = strategy === 'profile';
        const seed = panel.seedMode === 'lock' && Number(panel.seed) >= 0 ? Number(panel.seed) : -1;
        const activeCharIds = (expanded?.matchedCharacterIds?.length
            ? expanded.matchedCharacterIds
            : (structuredCharIds.length ? structuredCharIds : panel.matchedCharacterIds || []))
            .filter((id) => Boolean(this.activeCharacter?.(id)));
        const activeOutfitIds = (expanded?.matchedOutfitIds?.length
            ? expanded.matchedOutfitIds
            : (structuredOutfitIds.length ? structuredOutfitIds : panel.outfitIds || []))
            .filter((id) => (this.outfits || []).some((o) => o.id === id));
        panel.status = 'loading';
        const effProfile = resolveComicGenerationProfileId(profileId, art);
        const res = await this.generate?.({
            overridePositive: positive,
            overrideSeed: seed,
            overrideWidth: useProfileNativeDims ? undefined : dims.w,
            overrideHeight: useProfileNativeDims ? undefined : dims.h,
            overrideProfileId: effProfile || undefined,
            characterIds: activeCharIds,
            outfitIds: activeOutfitIds,
            silentPreview: true,
            silentExternal: true,
            returnResult: true,
            disableDynamicState: true,
            source: 'comic-panel',
            taskType: 'comic',
            ...styleGenOptions,
        });
        const imgBlob = res?.images?.[0]?.blob || null;
        panel.status = 'ready';
        panel.historyId = res?.historyId || res?.record?.id || '';
        panel.diskPath = res?.record?.images?.[0]?.diskPath || res?.images?.[0]?.diskPath || res?.diskPath || '';
        panel.seed = Number.isInteger(Number(res?.seed)) && Number(res.seed) >= 0 ? Number(res.seed) : panel.seed;
        if (imgBlob) panel.blob = imgBlob;
        if (this._comicImageEls instanceof Map) {
            const rk = String(panel.historyId || '');
            if (rk) this._comicImageEls.delete(rk);
            if (panel.diskPath) this._comicImageEls.delete(String(panel.diskPath));
        }
        return panel;
    },

    resolveNativeComicPageDims(comic, pagePanelCount = 4, profileId = '') {
        const pc = Math.max(1, Number(pagePanelCount) || 4);
        // R8.2: vertical comic page defaults (2 panels square; 3-4 panels 896x1152; 5+ panels 1024x1280).
        let w = pc <= 2 ? 1024 : pc <= 4 ? 896 : 1024;
        let h = pc <= 2 ? 1024 : pc <= 4 ? 1152 : 1280;
        // Allow explicit override on the comic record or inside the dedicated comic profile (never touches default profile gen size).
        let profile = null;
        try { profile = (getProfiles?.() || {})[profileId] || null; } catch { profile = null; }
        const candidatesW = [
            comic?.nativePageWidth, comic?.nativeWidth,
            profile?.nativeComicWidth, profile?.comicNativeWidth, profile?.gen?.nativeComicWidth,
        ];
        const candidatesH = [
            comic?.nativePageHeight, comic?.nativeHeight,
            profile?.nativeComicHeight, profile?.comicNativeHeight, profile?.gen?.nativeComicHeight,
        ];
        const ow = Number(candidatesW.find((v) => v !== undefined && v !== null && v !== ''));
        const oh = Number(candidatesH.find((v) => v !== undefined && v !== null && v !== ''));
        if (Number.isFinite(ow) && ow >= 64) w = Math.round(ow);
        if (Number.isFinite(oh) && oh >= 64) h = Math.round(oh);
        return { w, h };
    },

    async generateComicSingleImage(comic, { profileId = '', onProgress = null } = {}) {
        const merged = await this.loadComicMergedContext();
        const isNative = comic.renderMode === 'native';
        const cfg = getChatIllustrationSettings();
        const effArtStyleId = String(comic.artStyle || cfg.comicArtStyle || 'profile');
        const art = resolveComicArtStyle(effArtStyleId, {
            customArtStyles: cfg.comicCustomArtStyles || [],
            styleOverrides: cfg.comicStyleOverrides || {},
        });
        const styleGenOptions = buildComicStyleGenerateOptions(art, cfg.comicKeepTriggerToken !== false);
        const builder = isNative ? buildNativeComicPagePrompt : buildComicSinglePrompt;
        const built = builder(comic.panels || [], {
            characters: merged.characters,
            outfits: merged.outfits,
            customKeywords: merged.customKeywords,
            currentCardKey: merged.cardKey,
            style: merged.style,
            soloLock: merged.soloLock,
            contextText: comic.sourceText || '',
            artStyle: effArtStyleId,
            artStyleResolved: art,
        });
        comic.single = { status: 'loading', native: isNative, prompt: built.prompt, pages: [], historyId: '', diskPath: '', seed: -1 };
        const pages = Array.isArray(built.pages) && built.pages.length ? built.pages : [{ prompt: built.prompt, start: 0, count: (comic.panels || []).length }];
        const outPages = [];
        const effProfile = resolveComicGenerationProfileId(profileId, art) || undefined;
        const progressCb = typeof comic._onProgress === 'function' ? comic._onProgress : onProgress;
        for (let pi = 0; pi < pages.length; pi += 1) {
            const pg = pages[pi];
            const pageCount = Number(pg.count) || (comic.panels || []).length || 4;
            const dims = isNative
                ? this.resolveNativeComicPageDims(comic, pageCount, effProfile || '')
                : { w: 1024, h: 1024 };
            const res = await this.generate?.({
                overridePositive: pg.prompt,
                overrideSeed: -1,
                overrideWidth: dims.w,
                overrideHeight: dims.h,
                overrideProfileId: effProfile,
                allowNativeComicText: isNative,
                characterIds: (built.characterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))),
                outfitIds: [],
                silentPreview: true,
                silentExternal: true,
                returnResult: true,
                disableDynamicState: true,
                source: isNative ? 'comic-native' : 'comic-single',
                taskType: 'comic',
                ...styleGenOptions,
            });
            const pageBlob = res?.images?.[0]?.blob || null;
            const pageHistoryId = res?.historyId || res?.record?.id || '';
            const pageSeed = Number.isInteger(Number(res?.seed)) ? Number(res.seed) : -1;
            const pageDiskPath = res?.record?.images?.[0]?.diskPath || res?.images?.[0]?.diskPath || res?.diskPath || '';
            outPages.push({
                pageIndex: pi,
                start: Number(pg.start) || 0,
                count: Number(pg.count) || 0,
                prompt: pg.prompt,
                blob: pageBlob,
                historyId: pageHistoryId,
                diskPath: pageDiskPath,
                seed: pageSeed,
                width: Number(res?.width) || dims.w,
                height: Number(res?.height) || dims.h,
            });
            // R8 3.3: sync every panel status/seed to ready for its own page slice (never stays 待绘制).
            for (let i = 0; i < (Number(pg.count) || 0); i += 1) {
                const panel = comic.panels[(Number(pg.start) || 0) + i];
                if (!panel) continue;
                panel.status = 'ready';
                panel.pageIndex = pi;
                panel.pageStart = Number(pg.start) || 0;
                panel.pageCount = Number(pg.count) || 0;
                panel.seed = pageSeed;
                panel.historyId = pageHistoryId;
                panel.diskPath = pageDiskPath;
                panel.blob = null;
            }
            if (typeof progressCb === 'function') progressCb(pi);
        }
        comic.single = {
            status: 'ready',
            native: isNative,
            prompt: built.prompt,
            pages: outPages,
            historyId: outPages[0]?.historyId || '',
            diskPath: outPages[0]?.diskPath || '',
            seed: outPages[0]?.seed ?? -1,
            blob: outPages[0]?.blob || null,
        };
        return comic.single;
    },

    /** R8.4: regenerate one single/native comic page only, leaving every other page untouched. */
    async regenerateComicPage(comic, pageIdx, { profileId = '' } = {}) {
        if (!comic || !Array.isArray(comic?.single?.pages)) return null;
        const isNative = comic.renderMode === 'native';
        if (!isNative && comic.renderMode !== 'single') return null;
        const targetIdx = Number(pageIdx);
        if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= comic.single.pages.length) return null;
        const merged = await this.loadComicMergedContext();
        const cfg = getChatIllustrationSettings();
        const effArtStyleId = String(comic.artStyle || cfg.comicArtStyle || 'profile');
        const art = resolveComicArtStyle(effArtStyleId, {
            customArtStyles: cfg.comicCustomArtStyles || [],
            styleOverrides: cfg.comicStyleOverrides || {},
        });
        const styleGenOptions = buildComicStyleGenerateOptions(art, cfg.comicKeepTriggerToken !== false);
        const builder = isNative ? buildNativeComicPagePrompt : buildComicSinglePrompt;
        const built = builder(comic.panels || [], {
            characters: merged.characters,
            outfits: merged.outfits,
            customKeywords: merged.customKeywords,
            currentCardKey: merged.cardKey,
            style: merged.style,
            soloLock: merged.soloLock,
            contextText: comic.sourceText || '',
            artStyle: effArtStyleId,
            artStyleResolved: art,
        });
        const builtPages = Array.isArray(built.pages) ? built.pages : [];
        const pg = builtPages.find((item) => Number(item.pageIndex) === targetIdx) || builtPages[targetIdx];
        if (!pg) return null;
        const oldPage = comic.single.pages[targetIdx] || {};
        const pageCount = Number(pg.count) || Number(oldPage.count) || 4;
        const effProfile = resolveComicGenerationProfileId(profileId, art) || undefined;
        const dims = isNative
            ? this.resolveNativeComicPageDims(comic, pageCount, effProfile || '')
            : { w: 1024, h: 1024 };
        const res = await this.generate?.({
            overridePositive: pg.prompt,
            overrideSeed: -1,
            overrideWidth: dims.w,
            overrideHeight: dims.h,
            overrideProfileId: effProfile,
            allowNativeComicText: isNative,
            characterIds: (built.characterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))),
            outfitIds: [],
            silentPreview: true,
            silentExternal: true,
            returnResult: true,
            disableDynamicState: true,
            source: isNative ? 'comic-native' : 'comic-single',
            taskType: 'comic',
            ...styleGenOptions,
        });
        const pageBlob = res?.images?.[0]?.blob || null;
        const pageHistoryId = res?.historyId || res?.record?.id || '';
        const pageSeed = Number.isInteger(Number(res?.seed)) ? Number(res.seed) : -1;
        const pageDiskPath = res?.record?.images?.[0]?.diskPath || res?.images?.[0]?.diskPath || res?.diskPath || '';
        const start = Number(pg.start) || Number(oldPage.start) || 0;
        const nextPage = {
            ...oldPage,
            pageIndex: targetIdx,
            start,
            count: pageCount,
            prompt: pg.prompt,
            blob: pageBlob,
            historyId: pageHistoryId,
            diskPath: pageDiskPath,
            seed: pageSeed,
            width: Number(res?.width) || dims.w,
            height: Number(res?.height) || dims.h,
        };
        comic.single.pages[targetIdx] = nextPage;
        for (let i = 0; i < pageCount; i += 1) {
            const panel = comic.panels?.[start + i];
            if (!panel) continue;
            panel.status = 'ready';
            panel.pageIndex = targetIdx;
            panel.pageStart = start;
            panel.pageCount = pageCount;
            panel.seed = pageSeed;
            panel.historyId = pageHistoryId;
            panel.diskPath = pageDiskPath;
            panel.blob = null;
        }
        // drop stale image-element caches for the replaced page
        if (this._comicImageEls instanceof Map) {
            for (const key of [oldPage.historyId, oldPage.diskPath, pageHistoryId, pageDiskPath]) {
                if (key) this._comicImageEls.delete(String(key));
            }
        }
        const firstPage = comic.single.pages[0] || nextPage;
        comic.single.status = 'ready';
        comic.single.native = isNative;
        comic.single.prompt = built.prompt;
        comic.single.historyId = firstPage.historyId || '';
        comic.single.diskPath = firstPage.diskPath || '';
        comic.single.seed = firstPage.seed ?? -1;
        comic.single.blob = firstPage.blob || null;
        return nextPage;
    },

    async renderComicImages(comic, { profileId = '', onProgress = null } = {}) {
        if (!comic) return;
        comic.status = 'rendering';
        if (comic.renderMode === 'single' || comic.renderMode === 'native') {
            try {
                // R8.2: mode C (native MOSS pages) must take the real single-image page pipeline, not fall through to empty per-panel renders.
                await this.generateComicSingleImage(comic, { profileId, onProgress });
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
                <button type="button" data-comic-quick="8">🎬 8 格漫画</button>
                <button type="button" data-comic-quick="workshop">🛠 送入漫画工坊微调</button>`;
            const rect = btn.getBoundingClientRect();
            menu.style.position = 'fixed';
            menu.style.zIndex = '100060';
            menu.style.left = '8px';
            menu.style.top = '8px';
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
            // R8.2: measure real menu height after mounting; flip upward near the bottom edge and clamp horizontally.
            const menuRect = menu.getBoundingClientRect();
            const menuW = menuRect.width || 210;
            const menuH = menuRect.height || 160;
            const leftClamped = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left - 60));
            const openUp = rect.bottom + 6 + menuH > window.innerHeight - 8;
            menu.style.left = `${leftClamped}px`;
            menu.style.top = `${Math.max(8, openUp ? rect.top - menuH - 6 : rect.bottom + 6)}px`;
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

    async triggerComicForMessage(mesId, { panelCount = 0, layout = '', renderMode = '', filter = '', profileId = '', auto = false, autoSig = '', forceRender = false } = {}) {
        // R8.1: lazily bind host listeners when triggered from RP float before any host init.
        if (!this._chatIllustBound) {
            try { this.initChatIllustrationHost?.(); } catch { /* ignore */ }
        }
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || !String(msg.mes || '').trim()) {
            if (!auto) toast('目标楼层没有可用的正文内容。', 'warning');
            return;
        }
        // R7.1b A1 / R8: same story eligibility guard as inline illustrations (blocks user/system/error/empty floors).
        const elig = isEligibleStoryMessage(msg, { manual: !auto });
        if (!elig.ok) {
            if (!auto) toast('当前楼层不是有效剧情正文，已取消生图。', 'warning');
            return;
        }
        if (forceRender) {
            // R8.1: force-rendered comics stay visible even when the master switch is off.
            msg.extra = msg.extra || {};
            msg.extra.cpsForceShow = true;
            ctx.saveChatDebounced?.();
        }
        const swipeId = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        const curSig = String(autoSig || `${elig.cleanText.replace(/\s+/g, '').length}:${elig.cleanText.length}`);
        if (auto) {
            const extraNow = msg.extra || {};
            const hasSuccess = Array.isArray(extraNow.cpsComics)
                && extraNow.cpsComics.some((c) => c && !c.loading && String(c.status || '') !== 'error' && Number(c.swipeId) === swipeId);
            if (hasSuccess) return;
            const doneSwipe = Number(extraNow.cpsAutoComicDoneSwipe);
            const doneSig = String(extraNow.cpsAutoComicDoneSig || '');
            if (Number.isInteger(doneSwipe) && doneSwipe === swipeId) {
                if (!doneSig || doneSig === curSig) return;
                const doneLen = Number(String(doneSig).split(':')[0]) || 0;
                const curLen = elig.cleanText.replace(/\s+/g, '').length;
                if (curLen - doneLen < 60) return;
            }
        }
        const cfg = getChatIllustrationSettings();
        const count = clampComicPanelCount(Number(panelCount) > 0 ? Number(panelCount) : Number(cfg.comicPanelCount) || 4);
        const useLayout = normalizeComicLayout(layout || cfg.comicLayout || (count >= 5 ? 'grid-2x3' : 'grid-2x2'), count);
        const requestedMode = renderMode || cfg.comicRenderMode;
        const useMode = requestedMode === 'single' ? 'single' : requestedMode === 'native' ? 'native' : 'panels';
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
            swipeId,
            createdAt: Date.now(),
            panels: Array.from({ length: count }, (_, idx) => ({ panelIndex: idx + 1, status: 'pending', bubbles: [], sfx: { text: '', pos: 'tr' }, aspect: '1:1' })),
            status: 'scripting',
            loading: true,
        };
        msg.extra.cpsComics.push(placeholder);
        ctx.saveChatDebounced?.();
        this.renderChatMessageComics(mesId);
        try {
            const comic = await this.withBusy(`构思${count}格漫画分镜…`, () => this.generateComicScript({
                text: msg.mes,
                panelCount: count,
                layout: useLayout,
                renderMode: useMode,
                filter: useFilter,
                showBubbles,
                profileId: resolvedTaskProfileId,
            }));
            comic.swipeId = swipeId;
            const idx = msg.extra.cpsComics.findIndex((c) => c.id === placeholder.id);
            if (idx >= 0) msg.extra.cpsComics[idx] = comic;
            if (auto) {
                msg.extra.cpsAutoComicDoneSwipe = swipeId;
                msg.extra.cpsAutoComicDoneSig = curSig;
            }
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
            if (auto && Number(msg.extra?.cpsAutoComicDoneSwipe) === swipeId) {
                const hasReady = Array.isArray(msg.extra.cpsComics) && msg.extra.cpsComics.some((c) => c && Number(c.swipeId) === swipeId && !c.loading && String(c.status || '') !== 'error');
                if (!hasReady) {
                    delete msg.extra.cpsAutoComicDoneSwipe;
                    delete msg.extra.cpsAutoComicDoneSig;
                }
            }
            if (auto) {
                console.warn('[CPS] auto comic failed:', err);
                try { toast(`自动漫画生成失败：${String(err?.message || err).slice(0, 80)}`, 'warning'); } catch { /* ignore */ }
            }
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

    renderChatMessageComics(mesId, { forceRender = false } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg) return;
        const cfgCi = getChatIllustrationSettings();
        // R8.1: forced floors (cpsForceShow) keep their comics visible even when the master switch is off.
        if (!cfgCi.enabled && !forceRender && !msg?.extra?.cpsForceShow) return;
        const el = this.findChatMessageEl?.(mesId);
        if (!el) return;
        const mesText = el.querySelector('.mes_text');
        if (!mesText) return;
        el.querySelectorAll('.cps-chat-comic-wrap').forEach((n) => n.remove());
        const currentSwipe = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        // R8.2: swipe isolation — only show comics belonging to the current swipe (legacy items without swipeId remain visible).
        const comics = (Array.isArray(msg.extra?.cpsComics) ? msg.extra.cpsComics : [])
            .filter((c) => c && (c.swipeId === undefined || Number(c.swipeId) === currentSwipe));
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
        if (comic.renderMode === 'single' || comic.renderMode === 'native') {
            const isNative = comic.renderMode === 'native';
            const pageList = Array.isArray(comic.single?.pages) && comic.single.pages.length
                ? comic.single.pages
                : (comic.single ? [{ blob: comic.single.blob || null, historyId: comic.single.historyId || '', diskPath: comic.single.diskPath || '', start: 0, count: panels.length }] : []);
            const pageImgs = [];
            for (const pg of pageList) {
                let img = null;
                if (pg.blob) img = await this.resolveComicImageElement({ blob: pg.blob, historyId: pg.historyId || '', diskPath: pg.diskPath || '' });
                else if (pg.historyId || pg.diskPath) img = await this.resolveComicImageElement({ historyId: pg.historyId || '', diskPath: pg.diskPath || '' });
                pageImgs.push(img);
            }
            const res = renderComicPage(canvas, {
                layout: normalizeComicLayout(comic.layout, panels.length),
                filter: comic.filter,
                showBubbles: isNative ? false : comic.showBubbles !== false,
                panels,
                images: [],
                singleImage: pageImgs[0] || null,
                singleImages: pageImgs,
                pageImageList: pageImgs,
                pagePanelCounts: pageList.map((pg) => Number(pg.count) || 4),
                pageImages: isNative ? pageImgs : null,
                renderMode: isNative ? 'native' : 'single',
                cropAlign: comic.cropAlign || 'top',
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
            cropAlign: comic.cropAlign || 'top',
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
        // R8.2: edit only drafts; Cancel must never mutate panel bubbles/SFX.
        const draftBubbles = (Array.isArray(panel.bubbles) ? panel.bubbles : []).map((b) => ({ ...(b || {}) }));
        const draftSfx = { ...(panel.sfx && typeof panel.sfx === 'object' ? panel.sfx : { text: '', pos: 'tr' }) };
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
                        <div id="cps-comic-bubble-rows">${draftBubbles.map((b, i) => this.comicBubbleRowHtml(b, i)).join('')}</div>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" id="cps-comic-bubble-add"><i class="fa-solid fa-plus"></i>添加气泡</button>
                    </div>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <div class="cps-field">
                            <label for="cps-comic-sfx-text">漫画拟声词（SFX，可留空）</label>
                            <input id="cps-comic-sfx-text" class="cps-input" type="text" maxlength="12" value="${htmlValue(draftSfx.text || '')}" placeholder="例：咚！ / 唰——">
                        </div>
                        <div class="cps-field">
                            <label for="cps-comic-sfx-pos">拟声词位置</label>
                            <select id="cps-comic-sfx-pos" class="cps-input cps-select">
                                ${['tl', 'tr', 'bl', 'br'].map((p) => `<option value="${p}" ${String(draftSfx.pos || 'tr') === p ? 'selected' : ''}>${{ tl: '左上', tr: '右上', bl: '左下', br: '右下' }[p]}</option>`).join('')}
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
            draftBubbles.length = 0;
            rows.map((row) => ({
                speaker: row.querySelector('[data-b-field="speaker"]')?.value.trim() || '',
                text: row.querySelector('[data-b-field="text"]')?.value.trim() || '',
                style: row.querySelector('[data-b-field="style"]')?.value || 'speech',
                pos: row.querySelector('[data-b-field="pos"]')?.value || 'tl',
            })).filter((b) => b.text).forEach((b) => draftBubbles.push(b));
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
        const applyDraftBubblesAndSfx = () => {
            syncBubblesFromDom();
            panel.bubbles = draftBubbles.map((b) => ({ ...b }));
            const sfxText = body.querySelector('#cps-comic-sfx-text')?.value.trim() || '';
            panel.sfx = { text: sfxText.slice(0, 12), pos: body.querySelector('#cps-comic-sfx-pos')?.value || 'tr' };
        };
        const saveOnly = document.createElement('button');
        saveOnly.type = 'button';
        saveOnly.className = 'cps-btn cps-btn-ghost';
        saveOnly.innerHTML = '💾 仅保存气泡与拟声词（不重绘）';
        saveOnly.addEventListener('click', () => {
            applyDraftBubblesAndSfx();
            if (liveMesId !== null && found.msg) {
                found.msg.extra = found.msg.extra || {};
                found.msg.extra.cpsComics = found.msg.extra.cpsComics || [];
                if (!found.msg.extra.cpsComics.some((c) => c.id === found.comic.id)) found.msg.extra.cpsComics.push(found.comic);
                getSTContext()?.saveChatDebounced?.();
                this.renderChatMessageComics(liveMesId);
            }
            if (this.comicWorkshopState?.comic?.id === found.comic.id) {
                this.comicWorkshopState.comic = found.comic;
                this.renderComicWorkshopPreview?.();
                this.renderWorkshopPanelThumbs?.(this.root?.querySelector('#cps-comic-root'));
            }
            modal.close();
            toast('已保存气泡与拟声词（未调用 ComfyUI 重绘）。', 'success');
        });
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
            applyDraftBubblesAndSfx();
            panel.manualRawEdited = true;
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
        footer.append(cancel, saveOnly, regen);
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
                panelCount: clampComicPanelCount(Number(cfg.comicPanelCount) || 4),
                layout: normalizeComicLayout(cfg.comicLayout, clampComicPanelCount(Number(cfg.comicPanelCount) || 4)),
                renderMode: cfg.comicRenderMode === 'single' ? 'single' : cfg.comicRenderMode === 'native' ? 'native' : 'panels',
                filter: COMIC_FILTERS[cfg.comicFilter] ? cfg.comicFilter : 'color',
                showBubbles: cfg.comicShowBubbles !== false,
                artStyle: String(cfg.comicArtStyle || 'profile'),
                directorNote: '',
                showStyleEditor: false,
                regenPage: null,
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
        st.inputText = sanitizeStoryMessageForStoryboard(msg.mes || '');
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
        st.panelCount = clampComicPanelCount((comic.panels || []).length || 4);
        st.layout = normalizeComicLayout(comic.layout, st.panelCount);
        st.renderMode = comic.renderMode === 'single' ? 'single' : comic.renderMode === 'native' ? 'native' : 'panels';
        st.filter = COMIC_FILTERS[comic.filter] ? comic.filter : 'color';
        st.showBubbles = comic.showBubbles !== false;
        st.profileId = comic.profileId || '';
        const cfg = getChatIllustrationSettings();
        st.artStyle = String(comic.artStyle || cfg.comicArtStyle || 'profile');
        st.directorNote = String(comic.directorNote || '');
        this.switchTab?.('comic');
        this.renderComicWorkshop?.();
        toast('已载入漫画工坊，可逐格微调重绘。', 'success');
    },

    /** R8.4: write workshop edits back to the linked chat floor (or pin to the latest valid AI floor). */
    async syncWorkshopComicBackToMessage() {
        const st = this.getComicWorkshopState();
        const comic = st.comic;
        if (!comic) {
            toast('工坊里还没有漫画可同步。', 'warning');
            return false;
        }
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        let targetMesId = null;
        if (st.linkedMesId !== null && st.linkedMesId !== undefined && chat[Number(st.linkedMesId)]) {
            targetMesId = Number(st.linkedMesId);
        } else {
            for (let i = chat.length - 1; i >= 0; i -= 1) {
                const msg = chat[i];
                if (!msg) continue;
                const elig = isEligibleStoryMessage(msg, { manual: true });
                if (elig.ok) { targetMesId = i; break; }
            }
        }
        if (targetMesId === null) {
            toast('当前聊天中没有可写入的有效 AI 楼层。', 'warning');
            return false;
        }
        const msg = chat[targetMesId];
        msg.extra = msg.extra || {};
        msg.extra.cpsComics = Array.isArray(msg.extra.cpsComics) ? msg.extra.cpsComics : [];
        const idx = msg.extra.cpsComics.findIndex((c) => c && c.id === comic.id);
        const swipeId = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        if (comic.swipeId === undefined || comic.swipeId === null) comic.swipeId = swipeId;
        msg.extra.cpsForceShow = true;
        if (idx >= 0) msg.extra.cpsComics[idx] = comic;
        else msg.extra.cpsComics.push(comic);
        st.linkedMesId = targetMesId;
        ctx.saveChatDebounced?.();
        this.renderChatMessageComics(targetMesId, { forceRender: true });
        try {
            await this.renderComicWorkshop?.();
        } catch { /* ignore */ }
        toast(`已同步更新到第 ${targetMesId} 楼漫画卡片`, 'success');
        return true;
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
        const comicStyles = listComicArtStyles(cfg.comicCustomArtStyles || []);
        let curArtStyleId = String(st.artStyle || cfg.comicArtStyle || 'profile');
        if (!comicStyles.some((x) => x.id === curArtStyleId)) curArtStyleId = 'profile';
        const curArt = resolveComicArtStyle(curArtStyleId, {
            customArtStyles: cfg.comicCustomArtStyles || [],
            styleOverrides: cfg.comicStyleOverrides || {},
        });
        const artStyleOptions = comicStyles.map((x) => `<option value="${htmlValue(x.id)}" ${curArtStyleId === x.id ? 'selected' : ''}>${htmlValue(x.label || x.id)}</option>`).join('');
        const isCustomArtStyle = curArt.custom === true || !Object.prototype.hasOwnProperty.call(COMIC_ART_STYLES, curArtStyleId);
        const styleEditorHtml = st.showStyleEditor ? `
            <div class="cps-comic-ws-styleeditor" data-comic-style-editor-panel>
                <div class="cps-comic-ws-styleeditor-head">
                    <label class="cps-check cps-check-compact"><input type="checkbox" data-comic-style-editor="keepTriggerToken" ${cfg.comicKeepTriggerToken !== false ? 'checked' : ''}><span>保留档案开头触发词（如 s2msun9）</span></label>
                    <label class="cps-inline-field cps-comic-style-bound"><span>本画风绑定档案（可选）</span><select class="cps-input cps-select cps-select-sm" data-comic-style-editor="boundProfileId">
                        <option value="">不单独绑定（跟随当前漫画档案）</option>
                        ${profiles.map((p) => `<option value="${htmlValue(p.id)}" ${String(curArt.boundProfileId || '') === p.id ? 'selected' : ''}>${htmlValue(p.name)}</option>`).join('')}
                    </select></label>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-style-reset>恢复本画风默认</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-style-save>另存为新画风</button>
                    ${isCustomArtStyle ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-style-delete>删除此自定义画风</button>' : ''}
                </div>
                <div class="cps-comic-ws-styleeditor-grid">
                    <label><span>正面前置 pre</span><textarea class="cps-input cps-textarea-sm" rows="2" data-comic-style-editor="pre">${htmlValue(curArt.pre || '')}</textarea></label>
                    <label><span>正面后置 post</span><textarea class="cps-input cps-textarea-sm" rows="2" data-comic-style-editor="post">${htmlValue(curArt.post || '')}</textarea></label>
                    <label><span>负面词 negative</span><textarea class="cps-input cps-textarea-sm" rows="2" data-comic-style-editor="negative">${htmlValue(curArt.negative || '')}</textarea></label>
                </div>
                <div class="cps-meta">仅本次生图请求临时生效，不修改已保存档案固定提示词；改完即时用于整套绘制、单格重绘与单页重绘。</div>
            </div>` : '';
        const directorNoteHtml = `
            <div class="cps-comic-ws-director">
                <input type="text" id="cps-comic-ws-director" class="cps-input cps-input-sm" data-comic-ws="directorNote" placeholder="导演临时要求（可选，仅对本次分镜生效，如：做成Q版搞笑日常 / 聚焦亲密互动 / 最后一格留反转）" value="${htmlValue(st.directorNote || '')}">
                <div class="cps-comic-director-chips">
                    ${['Q版搞笑日常', '聚焦亲密互动', '节奏紧凑反转', '保留原文金句'].map((t) => `<button type="button" class="cps-comic-chip" data-comic-director-fill="${htmlValue(t)}">${htmlValue(t)}</button>`).join('')}
                </div>
            </div>`;
        const pagesBarHtml = (comic && (st.renderMode === 'single' || st.renderMode === 'native') && Array.isArray(comic.single?.pages) && comic.single.pages.length)
            ? `<div class="cps-comic-ws-pagesbar">${comic.single.pages.map((pg, pi) => {
                const pStart = Number(pg.start) || 0;
                const pCnt = Number(pg.count) || 0;
                const busyPage = st.regenPage === pi;
                return `<div class="cps-comic-page-pill"><span>第 ${pi + 1} 页（格 ${pStart + 1}–${pStart + Math.max(1, pCnt)}）</span><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-comic-ws-regen-page="${pi}" ${busyPage || st.busy ? 'disabled' : ''}>${busyPage ? '<i class="fa-solid fa-spinner fa-spin"></i> 重绘中…' : '↻ 重绘本页'}</button></div>`;
            }).join('')}</div>`
            : '';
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
                            <select class="cps-input cps-select cps-select-sm" data-workshop-panel-aspect="${idx}" title="本格尺寸比例">
                                ${Object.keys(PANEL_ASPECTS).map((k) => `<option value="${k}" ${String(p.aspect || '1:1') === k ? 'selected' : ''}>本格比例 ${k}</option>`).join('')}
                            </select>
                            <select class="cps-input cps-select cps-select-sm" data-workshop-panel-crop="${idx}" title="裁切焦点">
                                <option value="top" ${String(p.cropAlign || 'top') === 'top' ? 'selected' : ''}>裁切：偏上</option>
                                <option value="center" ${String(p.cropAlign || 'top') === 'center' ? 'selected' : ''}>裁切：居中</option>
                                <option value="bottom" ${String(p.cropAlign || 'top') === 'bottom' ? 'selected' : ''}>裁切：偏下</option>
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
                        ${directorNoteHtml}
                        <div class="cps-comic-ws-controls">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-comic-ws-load-latest><i class="fa-solid fa-download"></i>载入最新楼层正文</button>
                            <div class="cps-inline-field"><span>格数</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="panelCount">${[2, 4, 6, 8, 10].map((n) => `<option value="${n}" ${st.panelCount === n ? 'selected' : ''}>${n} 格</option>`).join('')}</select></div>
                            <div class="cps-inline-field"><span>渲染模式</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="renderMode">${modeOptions}</select></div>
                            <div class="cps-inline-field"><span>画风</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="artStyle">${artStyleOptions}</select></div>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-comic-ws-toggle-style-editor>✏️ 调画风词</button>
                            <div class="cps-inline-field"><span>目标档案</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="profileId">${profileOptions}</select></div>
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-comic-ws-generate ${st.busy ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i>AI 生成分镜脚本</button>
                        </div>
                        ${styleEditorHtml}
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
                            <div class="cps-inline-field"><span>后期滤镜</span><select class="cps-input cps-select cps-select-sm" data-comic-ws="filter">${filterOptions}</select></div>
                            <label class="cps-check cps-check-compact"><input type="checkbox" data-comic-ws="showBubbles" ${st.showBubbles ? 'checked' : ''}><span>显示中文气泡</span></label>
                        </div>
                        ${pagesBarHtml}
                        <div class="cps-comic-ws-canvaswrap">
                            <canvas id="cps-comic-workshop-canvas" class="cps-comic-canvas cps-comic-workshop-canvas"></canvas>
                        </div>
                        <div class="cps-comic-ws-exportbar">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-comic-ws-sync-floor>${st.linkedMesId !== null && st.linkedMesId !== undefined ? '🔄 同步回原楼层' : '📌 贴到最新 AI 楼层'}</button>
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
                    st.inputText = sanitizeStoryMessageForStoryboard(chat[i].mes || '');
                    st.linkedMesId = null;
                    if (inputEl) inputEl.value = st.inputText;
                    toast(`已载入最新楼层正文（#${i}，已自动清洗预设/思考块）。`, 'success');
                    return;
                }
            }
            toast('当前聊天中没有可用的 AI 回复楼层。', 'warning');
        });
        rootEl.querySelectorAll('[data-comic-ws]').forEach((el) => {
            const key = el.dataset.comicWs;
            const handler = () => {
                if (key === 'artStyle') {
                    st.artStyle = String(el.value || 'profile');
                    if (st.comic) st.comic.artStyle = st.artStyle;
                    if (st.linkedMesId !== null) getSTContext()?.saveChatDebounced?.();
                    this.renderComicWorkshop?.();
                    return;
                }
                if (el.type === 'checkbox') st[key] = Boolean(el.checked);
                else if (key === 'panelCount') st[key] = clampComicPanelCount(Number(el.value));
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
        });
        // R8.4: director note live binding + quick-fill chips
        rootEl.querySelectorAll('[data-comic-ws="directorNote"]').forEach((inp) => {
            inp.addEventListener('input', () => { st.directorNote = inp.value; });
        });
        rootEl.querySelectorAll('[data-comic-director-fill]').forEach((btn) => {
            btn.addEventListener('click', (ev) => {
                ev.preventDefault();
                const note = String(btn.dataset.comicDirectorFill || '');
                st.directorNote = note;
                const inp = rootEl.querySelector('[data-comic-ws="directorNote"]');
                if (inp) inp.value = note;
            });
        });
        rootEl.querySelector('[data-comic-ws-toggle-style-editor]')?.addEventListener('click', (ev) => {
            ev.preventDefault();
            st.showStyleEditor = !st.showStyleEditor;
            this.renderComicWorkshop();
        });
        {
            const styleId = String(st.artStyle || getChatIllustrationSettings().comicArtStyle || 'profile');
            const applyStyleOverride = (field, value) => {
                const cfgNow = getChatIllustrationSettings();
                const ovMap = { ...(cfgNow.comicStyleOverrides || {}) };
                const cur = { ...(ovMap[styleId] || {}) };
                cur[field] = value;
                ovMap[styleId] = cur;
                saveChatIllustrationSettings({ comicStyleOverrides: ovMap });
            };
            rootEl.querySelectorAll('[data-comic-style-editor]').forEach((el) => {
                const field = el.dataset.comicStyleEditor;
                if (field === 'keepTriggerToken') {
                    el.addEventListener('change', () => {
                        saveChatIllustrationSettings({ comicKeepTriggerToken: Boolean(el.checked) });
                        toast(el.checked ? '后续漫画请求将保留档案开头触发词。' : '后续漫画请求不再自动保留档案触发词。', 'info');
                    });
                    return;
                }
                el.addEventListener('input', () => applyStyleOverride(field, el.value));
                el.addEventListener('change', () => applyStyleOverride(field, el.value));
            });
            rootEl.querySelector('[data-comic-style-reset]')?.addEventListener('click', (ev) => {
                ev.preventDefault();
                const cfgNow = getChatIllustrationSettings();
                const ovMap = { ...(cfgNow.comicStyleOverrides || {}) };
                delete ovMap[styleId];
                saveChatIllustrationSettings({ comicStyleOverrides: ovMap });
                this.renderComicWorkshop();
                toast('已恢复本画风默认词（未触发重绘）。', 'success');
            });
            rootEl.querySelector('[data-comic-style-delete]')?.addEventListener('click', (ev) => {
                ev.preventDefault();
                const cfgNow = getChatIllustrationSettings();
                const customStyles = (cfgNow.comicCustomArtStyles || []).filter((x) => x && x.id !== styleId);
                const ovMap = { ...(cfgNow.comicStyleOverrides || {}) };
                delete ovMap[styleId];
                saveChatIllustrationSettings({ comicCustomArtStyles: customStyles, comicStyleOverrides: ovMap });
                st.artStyle = 'profile';
                if (st.comic) st.comic.artStyle = 'profile';
                this.renderComicWorkshop();
                toast('已删除该自定义画风并切回跟随档案默认。', 'success');
            });
            rootEl.querySelector('[data-comic-style-save]')?.addEventListener('click', (ev) => {
                ev.preventDefault();
                const cfgNow = getChatIllustrationSettings();
                const listNow = listComicArtStyles(cfgNow.comicCustomArtStyles || []);
                const curArtNow = resolveComicArtStyle(styleId, {
                    customArtStyles: cfgNow.comicCustomArtStyles || [],
                    styleOverrides: cfgNow.comicStyleOverrides || {},
                });
                const customCount = listNow.filter((x) => x.custom).length + 1;
                const newId = `custom_${Date.now().toString(36)}`;
                const label = `自定义画风 ${customCount}`;
                const customStyles = [
                    ...(cfgNow.comicCustomArtStyles || []),
                    {
                        id: newId,
                        label,
                        pre: curArtNow.pre || '',
                        post: curArtNow.post || '',
                        negative: curArtNow.negative || '',
                        pageShell: curArtNow.pageShell || '',
                        nativeSuffix: curArtNow.nativeSuffix || '',
                        storyboardHint: curArtNow.storyboardHint || '',
                        skipAdultBody: curArtNow.skipAdultBody === true,
                        boundProfileId: curArtNow.boundProfileId || '',
                    },
                ];
                const ovMap = { ...(cfgNow.comicStyleOverrides || {}) };
                delete ovMap[newId];
                saveChatIllustrationSettings({ comicCustomArtStyles: customStyles, comicStyleOverrides: ovMap });
                st.artStyle = newId;
                if (st.comic) st.comic.artStyle = newId;
                this.renderComicWorkshop();
                toast(`已另存为新画风「${label}」。`, 'success');
            });
        }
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
                    artStyle: st.artStyle,
                    directorNote: st.directorNote,
                });
                st.comic = comic;
                st.linkedMesId = null;
                st.statusText = `分镜脚本已生成：${comic.title}（${comic.panels.length} 格），正在绘制画面…`;
                this.renderComicWorkshop();
                await this.withBusy('绘制漫画画面…', async () => {
                    await this.renderComicImages(comic, {
                        profileId: st.profileId,
                        onProgress: () => {
                            st.statusText = `正在绘制：${comic.renderMode === 'native' ? 'MOSS 原生连贯漫画' : comic.renderMode === 'single' ? '极速分页单图' : `${comic.panels.filter((p) => p.status === 'ready').length}/${comic.panels.length} 格完成`}`;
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
                if (p) {
                    p.rawSlotPrompt = ta.value;
                    p.manualRawEdited = true;
                }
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
        rootEl.querySelectorAll('[data-workshop-panel-aspect]').forEach((sel) => {
            sel.addEventListener('change', () => {
                const idx = Number(sel.dataset.workshopPanelAspect);
                if (st.comic?.panels?.[idx]) {
                    st.comic.panels[idx].aspect = sel.value;
                    st.comic.panels[idx].aspectOverride = true;
                    if (st.linkedMesId !== null) getSTContext()?.saveChatDebounced?.();
                }
            });
        });
        rootEl.querySelectorAll('[data-workshop-panel-crop]').forEach((sel) => {
            sel.addEventListener('change', () => {
                const idx = Number(sel.dataset.workshopPanelCrop);
                if (st.comic?.panels?.[idx]) {
                    st.comic.panels[idx].cropAlign = sel.value;
                    this.renderComicWorkshopPreview?.();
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
        // R8.4: per-page redraw for mode B / mode C
        rootEl.querySelectorAll('[data-comic-ws-regen-page]').forEach((btn) => {
            btn.addEventListener('click', async (ev) => {
                ev.preventDefault();
                const pi = Number(btn.dataset.comicWsRegenPage);
                const comic = st.comic;
                if (!comic || st.busy) return;
                st.busy = true;
                st.regenPage = pi;
                st.statusText = `正在重绘第 ${pi + 1} 页…`;
                this.renderComicWorkshop();
                try {
                    await this.withBusy(`重绘第 ${pi + 1} 页…`, () => this.regenerateComicPage(comic, pi, { profileId: st.profileId }));
                    st.statusText = `第 ${pi + 1} 页已重绘（其他页保持不变）。`;
                    st.busy = false;
                    st.regenPage = null;
                    if (st.linkedMesId !== null) getSTContext()?.saveChatDebounced?.();
                    this.renderComicWorkshop();
                    await this.renderComicWorkshopPreview?.();
                } catch (err) {
                    st.busy = false;
                    st.regenPage = null;
                    st.statusText = `第 ${pi + 1} 页重绘失败：${err?.message || err}`;
                    this.renderComicWorkshop();
                    this.reportError?.(err, `重绘第 ${pi + 1} 页失败`);
                }
            });
        });
        rootEl.querySelector('[data-comic-ws-sync-floor]')?.addEventListener('click', async (ev) => {
            ev.preventDefault();
            await this.syncWorkshopComicBackToMessage?.();
        });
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
            const paginated = (comic.renderMode === 'single' || comic.renderMode === 'native') && comic.single;
            const pageEntry = paginated
                ? (Array.isArray(comic.single.pages) && comic.single.pages.length
                    ? (() => {
                        const pg = comic.single.pages.find((x, idx) => Number(p?.pageIndex) === idx || (i >= Number(x.start) && i < Number(x.start) + Number(x.count))) || comic.single.pages[0];
                        return { blob: pg?.blob || null, historyId: pg?.historyId || '', diskPath: pg?.diskPath || '' };
                    })()
                    : { blob: comic.single.blob || null, historyId: comic.single.historyId || '', diskPath: comic.single.diskPath || '' })
                : null;
            const imgEntry = pageEntry || { blob: p.blob || null, historyId: p.historyId || '', diskPath: p.diskPath || '' };
            const img = await this.resolveComicImageElement(imgEntry);
            const ctx = cv.getContext?.('2d');
            if (!ctx) continue;
            ctx.fillStyle = '#e5e7eb';
            ctx.fillRect(0, 0, cv.width, cv.height);
            if (img) {
                const iw = img.naturalWidth || img.width || 1;
                const ih = img.naturalHeight || img.height || 1;
                if (paginated) {
                    // R8 3.3: crop ONLY this panel's cell region from the page image (no repeated full-page thumbnails).
                    const pc = Math.max(1, Math.min(4, Number(p?.pageCount) || 4));
                    const localIdx = Math.max(0, i - (Number(p?.pageStart) || 0));
                    const cols = pc <= 1 ? 1 : 2;
                    // R8.2: pc=2 last page is a 2x1 horizontal strip (not 2x2), matching the generated page grid.
                    const rows = pc <= 2 ? 1 : 2;
                    const cellW = iw / cols;
                    const cellH = ih / rows;
                    const sx = (localIdx % cols) * cellW;
                    const sy = Math.floor(localIdx / cols) * cellH;
                    const scale = Math.max(cv.width / cellW, cv.height / cellH);
                    const dw = cellW * scale, dh = cellH * scale;
                    ctx.drawImage(img, sx, sy, cellW, cellH, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
                } else {
                    const scale = Math.max(cv.width / iw, cv.height / ih);
                    const dw = iw * scale, dh = ih * scale;
                    ctx.drawImage(img, (cv.width - dw) / 2, (cv.height - dh) / 2, dw, dh);
                }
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
        let blob = precomputedBlob || null;
        let canvasWidth = 0;
        let canvasHeight = 0;
        if (!blob) {
            const canvas = document.createElement('canvas');
            await this.composeComicToCanvas(canvas, comic);
            canvasWidth = Number(canvas.width) || 0;
            canvasHeight = Number(canvas.height) || 0;
            blob = await canvasToBlob(canvas, 'image/png');
        } else {
            const wsCanvas = this.root?.querySelector('#cps-comic-workshop-canvas');
            if (wsCanvas && wsCanvas.width && wsCanvas.height) {
                canvasWidth = Number(wsCanvas.width) || 0;
                canvasHeight = Number(wsCanvas.height) || 0;
            }
        }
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
            gen: { width: canvasWidth || 1200, height: canvasHeight || 1200 },
            images: [{ blob, thumbBlob: blob, mime: 'image/png', diskPath: '' }],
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
