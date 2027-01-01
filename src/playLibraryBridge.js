/**
 * Statusbar "灵感玩法库" (458 plays) zero-copy read-only bridge + smart visual
 * translation cache + Comfy UI integration.
 *
 * - Reads the statusbar play library through `window.__ubPlayLibraryBridge`
 *   (never copies the 458 raw play texts into Comfy bundles).
 * - Translations are cached in IndexedDB (meta store) keyed by
 *   `playName::targetStyle`, so repeated fills are instant and token-free.
 */
import {
    getSettings,
    getChatIllustrationSettings,
} from './profileManager.js';
import { COMFY_PROMPT_DEFAULTS } from './promptDefaults.js';
import { requestAiCompletion } from './stIntegration.js';
import { getMeta, setMeta, savePosePreset } from './db.js';
import { toast } from './uiKit.js';
import { htmlValue } from './ui/helpers.js';

export const PLAY_LIBRARY_CACHE_META_KEY = 'playLibraryTranslationCache_v1';
export const PLAY_LIBRARY_CATEGORIES = Object.freeze(['体位', '多人体位', '侍奉', '场景', '附加玩法']);

const memoryCache = {
    bridge: null,
    keys: null,
    translated: null,
};

function candidateWindows() {
    const out = [];
    const push = (w) => { if (w && !out.includes(w)) out.push(w); };
    try { push(typeof window !== 'undefined' ? window : null); } catch { /* ignore */ }
    try { push(typeof globalThis !== 'undefined' ? globalThis : null); } catch { /* ignore */ }
    for (const base of [...out]) {
        try { push(base.parent && base.parent !== base ? base.parent : null); } catch { /* ignore */ }
        try { push(base.top && base.top !== base ? base.top : null); } catch { /* ignore */ }
    }
    return out;
}

export function getPlayLibraryBridge() {
    if (memoryCache.bridge && typeof memoryCache.bridge.getAllPlays === 'function') return memoryCache.bridge;
    for (const w of candidateWindows()) {
        try {
            const b = w.__ubPlayLibraryBridge;
            if (b && typeof b.getAllPlays === 'function') {
                memoryCache.bridge = b;
                return b;
            }
        } catch { /* ignore */ }
        try {
            const b = w.__ubComfyBridge?.playLibrary;
            if (b && typeof b.getAllPlays === 'function') {
                memoryCache.bridge = b;
                return b;
            }
        } catch { /* ignore */ }
    }
    return null;
}

export function resetPlayLibraryBridgeCache() {
    memoryCache.bridge = null;
    memoryCache.keys = null;
    memoryCache.translated = null;
}

export function isPlayLibraryAvailable() {
    const b = getPlayLibraryBridge();
    if (!b) return false;
    try {
        if (typeof b.isAvailable === 'function') return Boolean(b.isAvailable());
        return b.getAllPlays().length > 0;
    } catch {
        return false;
    }
}

export function getPlayLibraryPlays() {
    const b = getPlayLibraryBridge();
    if (!b) return [];
    try {
        const list = b.getAllPlays();
        return Array.isArray(list) ? list.map((p) => ({
            name: String(p?.name || '').trim(),
            category: String(p?.category || '').trim(),
            categoryKey: String(p?.categoryKey || '').trim(),
            favorite: Boolean(p?.favorite),
            content: String(p?.content || ''),
            hasImage: Boolean(p?.hasImage),
            custom: Boolean(p?.custom),
        })).filter((p) => p.name) : [];
    } catch {
        return [];
    }
}

export function getSelectedStatusbarPlays() {
    const b = getPlayLibraryBridge();
    if (!b || typeof b.getSelectedPlays !== 'function') return [];
    try {
        const list = b.getSelectedPlays();
        return Array.isArray(list) ? list.slice(0, 5).map((p) => ({
            name: String(p?.name || '').trim(),
            category: String(p?.category || '').trim(),
            content: String(p?.content || ''),
            favorite: Boolean(p?.favorite),
            hasImage: Boolean(p?.hasImage),
        })).filter((p) => p.name) : [];
    } catch {
        return [];
    }
}

export function getPlayPreviewImage(name) {
    const b = getPlayLibraryBridge();
    if (!b || typeof b.getPlayPreviewImage !== 'function') return '';
    try {
        return String(b.getPlayPreviewImage(String(name || '').trim()) || '');
    } catch {
        return '';
    }
}

export function filterPlayLibraryPlays(plays = [], { query = '', category = 'all', favoritesOnly = false } = {}) {
    const q = String(query || '').trim().toLowerCase();
    const cat = String(category || 'all');
    return (Array.isArray(plays) ? plays : []).filter((p) => {
        if (!p) return false;
        if (favoritesOnly && !p.favorite) return false;
        if (cat !== 'all' && p.category !== cat) return false;
        if (q) {
            const hay = `${p.name} ${p.category} ${p.content}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

export function pickRandomPlay(plays = [], excludeNames = []) {
    const excluded = new Set((excludeNames || []).map((n) => String(n || '').trim()));
    const pool = (Array.isArray(plays) ? plays : []).filter((p) => p && !excluded.has(p.name));
    const src = pool.length ? pool : (Array.isArray(plays) ? plays : []);
    if (!src.length) return null;
    return src[Math.floor(Math.random() * src.length)];
}

export function playCacheKey(name, targetStyle = 'moss') {
    const style = String(targetStyle || 'moss').toLowerCase();
    return `${String(name || '').trim()}::${style === 'tag' ? 'tag' : 'moss'}`;
}

export async function loadPlayTranslationCache() {
    if (memoryCache.translated) return memoryCache.translated;
    try {
        const stored = await getMeta(PLAY_LIBRARY_CACHE_META_KEY, null);
        memoryCache.translated = stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...stored } : {};
    } catch {
        memoryCache.translated = {};
    }
    return memoryCache.translated;
}

export function getPlayTranslationCacheSync() {
    return memoryCache.translated || {};
}

export async function getPlayTranslationCached(name, targetStyle = 'moss') {
    if (!memoryCache.translated) await loadPlayTranslationCache();
    const key = playCacheKey(name, targetStyle);
    return memoryCache.translated[key] || null;
}

export async function savePlayTranslationCacheEntry(name, targetStyle = 'moss', entry = {}) {
    if (!memoryCache.translated) await loadPlayTranslationCache();
    const key = playCacheKey(name, targetStyle);
    memoryCache.translated[key] = {
        name: String(entry.name || name || '').trim(),
        prompt: String(entry.prompt || '').trim(),
        recommendedAspect: String(entry.recommendedAspect || '').trim(),
        summaryZh: String(entry.summaryZh || '').trim(),
        manual: Boolean(entry.manual),
        updatedAt: Date.now(),
    };
    try {
        await setMeta(PLAY_LIBRARY_CACHE_META_KEY, { ...memoryCache.translated });
    } catch { /* persistence failure degrades to memory cache */ }
    return memoryCache.translated[key];
}

export function buildPlayTranslatePrompts(play = {}, targetStyle = 'moss') {
    const style = String(targetStyle || 'moss').toLowerCase() === 'tag' ? 'tag' : 'moss';
    const custom = getSettings?.()?.customPrompts || {};
    const sys = String(custom['playLibrary:translateSystem'] || '').trim()
        || COMFY_PROMPT_DEFAULTS['playLibrary:translateSystem'];
    const systemPrompt = sys.replace(/\{\{\s*style\s*\}\}/gi, style === 'tag' ? 'TAG (Danbooru tags)' : 'MOSS (natural English visual phrases)');
    const userPrompt = [
        `Target style: ${style.toUpperCase()}`,
        `Play name: ${String(play?.name || '').trim()}`,
        `Category: ${String(play?.category || '').trim()}`,
        'Chinese scenario YAML:',
        String(play?.content || '').trim().slice(0, 4000),
    ].join('\n');
    return { systemPrompt, userPrompt, style };
}

export function parsePlayTranslateResponse(raw) {
    const text = String(raw || '').trim();
    if (!text) return { prompt: '', recommendedAspect: '', summaryZh: '' };
    let parsed = null;
    try {
        parsed = JSON.parse(text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim());
    } catch {
        const s = text.indexOf('{');
        const e = text.lastIndexOf('}');
        if (s >= 0 && e > s) {
            try { parsed = JSON.parse(text.slice(s, e + 1)); } catch { parsed = null; }
        }
    }
    if (parsed && typeof parsed === 'object') {
        return {
            prompt: String(parsed.prompt || '').trim(),
            recommendedAspect: ['2:3', '3:2', '1:1', '4:3', '3:4'].includes(String(parsed.recommendedAspect || '')) ? String(parsed.recommendedAspect) : '',
            summaryZh: String(parsed.summaryZh || '').trim().slice(0, 30),
        };
    }
    return { prompt: text.slice(0, 600), recommendedAspect: '', summaryZh: '' };
}

export async function translatePlayToPrompt(play = {}, targetStyle = 'moss', { hooks = null, force = false } = {}) {
    const name = String(play?.name || '').trim();
    if (!name) throw new Error('玩法名称为空');
    if (!force) {
        const cached = await getPlayTranslationCached(name, targetStyle);
        if (cached && cached.prompt) return { ...cached, cacheHit: true };
    }
    const { systemPrompt, userPrompt, style } = buildPlayTranslatePrompts(play, targetStyle);
    const raw = await requestAiCompletion({
        systemPrompt,
        userPrompt,
        temperature: 0.3,
        maxTokens: 800,
        taskName: `转译玩法：${name}`,
        featureKey: 'playLibraryTranslate',
        hooks,
    });
    const parsed = parsePlayTranslateResponse(raw);
    if (!parsed.prompt) throw new Error('玩法库转译未返回有效 prompt');
    const saved = await savePlayTranslationCacheEntry(name, style, parsed);
    return { ...saved, cacheHit: false };
}

/** R8.5: match 458 play library strictly by explicit name / core keyword hits; cached translation preferred, else <=80-char Chinese gist. */
function extractPlayKeywords(play) {
    const raw = [];
    const name = String(play?.name || '').trim();
    if (name) {
        raw.push(name);
        const base = name.replace(/[（(][^）)]*[）)]/g, '').trim();
        if (base) raw.push(base);
        for (const part of name.split(/[、,，/／|｜·・\s]+/)) if (part) raw.push(part.trim());
    }
    const direct = play?.keywords;
    if (Array.isArray(direct)) for (const k of direct) raw.push(String(k || ''));
    else if (typeof direct === 'string') for (const k of direct.split(/[、,，/／|｜\s]+/)) raw.push(k);
    const content = String(play?.content || '');
    for (const line of (content.match(/^\s*(?:keywords?|tags?|关键词|标签)\s*[:：]\s*(.+)$/gim) || [])) {
        const val = line.split(/[:：]/).slice(1).join(':');
        for (const k of val.split(/[、,，/／|｜\s]+/)) raw.push(String(k || '').replace(/^[-*•\s]+/, '').replace(/[\[\]'"“”‘’]/g, ''));
    }
    const plain = content
        .replace(/<[^>]+>/g, ' ')
        .replace(/[a-zA-Z0-9_:{}\-\n\r\t]+/g, ' ')
        .replace(/[：:；;，,。.!！?？、/\\|()（）\[\]【】"“”'‘’]+/g, ' ');
    for (const tok of plain.split(/\s+/)) {
        const t = tok.trim();
        if (t.length >= 2 && t.length <= 8) raw.push(t);
    }
    const stop = new Set(['女方', '男方', '双方', '两人', '二人', '一起', '然后', '可以', '进行', '需要', '自己', '对方', '身体', '动作', '姿势', '时候', '同时', '以及', '或者', '如果', '因为', '所以', '这样', '那样', '两个', '一个', '女方们', '男方们', '小穴', '阴道', '后面', '前面', '上面', '下面', '女性', '男性']);
    const out = [];
    for (const k of raw) {
        const t = String(k || '').trim().replace(/^[-*•\s]+/, '');
        if (t.length < 2) continue;
        if (stop.has(t)) continue;
        if (!out.includes(t)) out.push(t);
    }
    return out;
}

export function matchPlayLibraryByText(storyText, { limit = 2, style = 'moss' } = {}) {
    const text = String(storyText || '');
    if (!text.trim()) return [];
    let plays = [];
    try { plays = getPlayLibraryPlays(); } catch { plays = []; }
    if (!Array.isArray(plays) || !plays.length) return [];
    const cache = getPlayTranslationCacheSync() || {};
    const scored = [];
    for (const play of plays) {
        if (!play?.name) continue;
        const keywords = extractPlayKeywords(play);
        let score = 0;
        let bestLen = 0;
        for (const kw of keywords) {
            if (kw.length < 2) continue;
            if (!text.includes(kw)) continue;
            const isNameHit = play.name.includes(kw);
            const len = kw.length;
            score += isNameHit ? len * 10 : len * 2;
            if (len > bestLen) bestLen = len;
        }
        if (score <= 0) continue;
        const cached = cache[playCacheKey(play.name, style)];
        const cachedPrompt = String(cached?.prompt || '').trim();
        let refText = cachedPrompt;
        if (!refText) {
            let plain = String(play.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (plain.startsWith(play.name)) plain = plain.slice(play.name.length).replace(/^[\s:：\-]+/, '');
            plain = plain.replace(/\b(?:basics|steps|eroticism_focus|girl1|girl2|boy|description|tags?|keywords?)\b\s*[:：]?/gi, ' ').replace(/\s+/g, ' ').trim();
            const room = Math.max(16, 80 - play.name.length - 2);
            refText = plain.slice(0, room);
        }
        scored.push({ name: play.name, text: `${play.name}: ${refText}`, score, bestLen, nameLen: play.name.length });
    }
    scored.sort((a, b) => b.bestLen - a.bestLen || b.score - a.score || b.nameLen - a.nameLen);
    return scored.slice(0, Math.max(0, Number(limit) || 0)).map((x) => x.text);
}

export function buildSelectedPlayPromptHint() {
    const selected = getSelectedStatusbarPlays();
    if (!selected.length) return '';
    const cache = getPlayTranslationCacheSync();
    const bits = selected.map((p) => {
        const tr = cache[playCacheKey(p.name, 'moss')] || cache[playCacheKey(p.name, 'tag')];
        if (tr && tr.prompt) return `${p.name}: ${tr.prompt}`;
        const snippet = String(p.content || '').replace(/\s+/g, ' ').slice(0, 120);
        return `${p.name} (${p.category || '玩法'})${snippet ? `: ${snippet}` : ''}`;
    });
    return `Optional statusbar play-library staging references (ONLY use when the story text actually depicts the matching situation; otherwise ignore): ${bits.join(' ; ')}`;
}

/* -------------------------------------------------------------------------- */
/* UI mixin                                                                   */
/* -------------------------------------------------------------------------- */

export const playLibraryMethods = {
    getPlayLibraryState() {
        if (!this._playLibraryState) {
            this._playLibraryState = {
                loaded: false,
                available: false,
                plays: [],
                query: '',
                category: 'all',
                favoritesOnly: false,
                previewName: '',
                previewPrompt: '',
                translating: '',
                mode: 'scene-picker',
                selectedOnly: false,
            };
        }
        return this._playLibraryState;
    },

    async initPlayLibraryBridge() {
        await loadPlayTranslationCache();
        this._playLibraryBridgeReady = true;
        this.invalidateAtIndexCache?.();
    },

    async refreshPlayLibrary({ force = false } = {}) {
        const st = this.getPlayLibraryState();
        if (st.loaded && !force) return st;
        st.available = isPlayLibraryAvailable();
        st.plays = st.available ? getPlayLibraryPlays() : [];
        st.loaded = true;
        await loadPlayTranslationCache();
        return st;
    },

    getPlayLibraryAtKeywords() {
        const cache = memoryCache.translated || {};
        const out = [];
        for (const [key, entry] of Object.entries(cache)) {
            if (!entry || !entry.prompt) continue;
            const name = String(entry.name || key.split('::')[0] || '').trim();
            if (!name) continue;
            out.push({
                alias: name,
                value: String(entry.prompt || '').trim(),
                category: '玩法',
                kind: 'custom',
                id: `play_${name}`,
                label: `${name} · 玩法库`,
                priority: 1,
            });
        }
        return out;
    },

    invalidateAtIndexCache() {
        this._atIndexCache = null;
        this._atIndexCardKey = '';
    },

    async applyPlayPromptToScene(prompt) {
        const text = String(prompt || '').trim();
        if (!text) return;
        if (this.directorSlots?.sceneLocked) {
            toast('剧情槽已锁定，请先解锁再写入玩法构图。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        this.directorSlots.scene = [String(this.directorSlots.scene || '').trim(), text].filter(Boolean).join(', ').replace(/^,\s*/, '');
        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        this.syncAutoClassifyFromPrompt?.();
        this.renderAtHitBar?.();
        toast('已将玩法构图写入剧情 / 动作槽。', 'success');
    },

    async obtainPlayTranslation(play, { force = false } = {}) {
        const style = this.directorStyle?.() || 'moss';
        const entry = await translatePlayToPrompt(play, style, { hooks: this.aiHooks?.(), force });
        this.invalidateAtIndexCache();
        return entry;
    },

    getFilteredPlayList() {
        const st = this.getPlayLibraryState();
        const selected = st.selectedOnly ? getSelectedStatusbarPlays() : null;
        let list = selected || st.plays;
        if (st.selectedOnly && !list.length) list = [];
        return filterPlayLibraryPlays(list, { query: st.query, category: st.category, favoritesOnly: st.favoritesOnly });
    },

    renderPlayLibraryPanelHtml() {
        const st = this.getPlayLibraryState();
        if (!st.available) {
            return `<div class="cps-playlib-panel" data-playlib-panel="1"><div class="cps-playlib-empty"><i class="fa-solid fa-plug-circle-xmark"></i><b>未检测到状态栏灵感玩法库</b><span>请先在同页加载「色色灵感状态栏 V4.200」并保持开启；此提示不影响工作台其他功能，可随时关闭本页签。</span></div></div>`;
        }
        const cats = ['all', ...PLAY_LIBRARY_CATEGORIES];
        const countAll = st.selectedOnly ? getSelectedStatusbarPlays().length : st.plays.length;
        const catBtns = cats.map((c) => {
            const label = c === 'all' ? `全部 (${countAll})` : c;
            return `<button type="button" class="cps-filter-chip ${st.category === c ? 'is-active' : ''}" data-play-cat="${htmlValue(c)}">${htmlValue(label)}</button>`;
        }).join('');
        return `<div class="cps-playlib-panel" data-playlib-panel="1">
            <div class="cps-playlib-toolbar">
                <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" class="cps-input cps-input-sm" id="cps-playlib-search" placeholder="搜索玩法名称 / 内容…" value="${htmlValue(st.query || '')}" autocomplete="off"></div>
                <label class="cps-check cps-check-compact"><input type="checkbox" id="cps-playlib-fav" ${st.favoritesOnly ? 'checked' : ''}><span>★ 仅看收藏</span></label>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-play-random>🎲 随机抽一签</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-play-load-selected>⚡ 载入状态栏当前已选</button>
            </div>
            <div class="cps-playlib-cats" role="group" aria-label="玩法分类">${catBtns}</div>
            <div class="cps-playlib-body">
                <div class="cps-playlib-list" data-playlib-list>${this.renderPlayLibraryListHtml()}</div>
                <div class="cps-playlib-preview" data-playlib-preview>${this.renderPlayLibraryPreviewHtml()}</div>
            </div>
        </div>`;
    },

    renderPlayLibraryListHtml() {
        const st = this.getPlayLibraryState();
        if (st.selectedOnly && !getSelectedStatusbarPlays().length) {
            return '<div class="cps-playlib-empty-s"><i class="fa-solid fa-circle-info"></i>状态栏当前没有已勾选的玩法。</div>';
        }
        const list = this.getFilteredPlayList();
        if (!list.length) return '<div class="cps-playlib-empty-s">没有匹配的玩法。</div>';
        const cache = getPlayTranslationCacheSync();
        const style = this.directorStyle?.() || 'moss';
        return list.slice(0, 160).map((p) => {
            const cached = cache[playCacheKey(p.name, style)] || cache[playCacheKey(p.name, 'tag')];
            const img = p.hasImage ? getPlayPreviewImage(p.name) : '';
            return `<div class="cps-playlib-row ${st.previewName === p.name ? 'is-active' : ''}" data-play-row="${htmlValue(p.name)}">
                ${img ? `<img class="cps-playlib-thumb" src="${htmlValue(img)}" alt="" loading="lazy">` : `<span class="cps-playlib-thumb cps-playlib-thumb-icon" aria-hidden="true"><i class="fa-solid fa-dice-d20"></i></span>`}
                <div class="cps-playlib-row-main">
                    <b>${p.favorite ? '★ ' : ''}${htmlValue(p.name)}</b>
                    <span class="cps-meta">${htmlValue(p.category || '玩法')}${cached ? ' · 已缓存译文' : ''}</span>
                </div>
                <div class="cps-playlib-row-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-play-translate="${htmlValue(p.name)}">${cached ? '译文' : '转译预览'}</button>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-play-fill="${htmlValue(p.name)}">填入场景/动作槽</button>
                </div>
            </div>`;
        }).join('');
    },

    renderPlayLibraryPreviewHtml() {
        const st = this.getPlayLibraryState();
        const name = st.previewName;
        if (!name) {
            return '<div class="cps-playlib-preview-empty"><i class="fa-solid fa-hand-pointer"></i><span>点击左侧任意玩法查看详情、示意图与英文构图转译。</span></div>';
        }
        const plays = st.selectedOnly ? getSelectedStatusbarPlays() : st.plays;
        const play = plays.find((p) => p.name === name) || st.plays.find((p) => p.name === name) || { name };
        const img = play.hasImage ? getPlayPreviewImage(play.name) : '';
        const cache = getPlayTranslationCacheSync();
        const style = this.directorStyle?.() || 'moss';
        const cached = cache[playCacheKey(play.name, style)] || cache[playCacheKey(play.name, 'tag')];
        const promptVal = st.previewPrompt || cached?.prompt || '';
        const meta = cached
            ? `已缓存${cached.manual ? '（手动微调）' : ''} · ${cached.summaryZh || ''} ${cached.recommendedAspect || ''}`
            : '尚未转译（点击「转译预览」或「填入场景/动作槽」自动调用文本 AI 转译并缓存）';
        return `<div class="cps-playlib-preview-card">
            ${img ? `<div class="cps-playlib-preview-img"><img src="${htmlValue(img)}" alt="${htmlValue(play.name)} 示意图"></div>` : ''}
            <div class="cps-playlib-preview-head"><b>${htmlValue(play.name)}</b><span class="cps-meta">${htmlValue(play.category || '玩法')}</span></div>
            <details class="cps-playlib-detail"><summary>查看玩法原文（中文 YAML）</summary><pre>${htmlValue(String(play.content || '').slice(0, 2400))}</pre></details>
            <div class="cps-field">
                <label for="cps-playlib-translation">英文构图/动作译文（${htmlValue(style)}）</label>
                <textarea id="cps-playlib-translation" class="cps-input cps-textarea-sm" rows="4" placeholder="转译结果会出现在这里，可手动修改后保存缓存">${htmlValue(promptVal)}</textarea>
                <span class="cps-meta">${htmlValue(meta)}</span>
            </div>
            <div class="cps-playlib-preview-actions">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-play-save-translation="${htmlValue(play.name)}">保存译文缓存</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-play-save-preset="${htmlValue(play.name)}">存为 Comfy 动作预设并绑定 @别名</button>
            </div>
        </div>`;
    },

    async bindPlayLibraryPanel(container, { onFill = null, onTranslated = null } = {}) {
        if (!container) return;
        await this.refreshPlayLibrary();
        container.innerHTML = this.renderPlayLibraryPanelHtml();
        const refreshAll = () => {
            container.innerHTML = this.renderPlayLibraryPanelHtml();
            bindSearch();
            bindStatic();
        };
        const refreshListAndPreview = () => {
            const listEl = container.querySelector('[data-playlib-list]');
            if (listEl) listEl.innerHTML = this.renderPlayLibraryListHtml();
            const prevEl = container.querySelector('[data-playlib-preview]');
            if (prevEl) prevEl.innerHTML = this.renderPlayLibraryPreviewHtml();
        };
        const bindSearch = () => {
            const inp = container.querySelector('#cps-playlib-search');
            if (!inp) return;
            inp.addEventListener('input', () => {
                this.getPlayLibraryState().query = inp.value || '';
                const listEl = container.querySelector('[data-playlib-list]');
                if (listEl) listEl.innerHTML = this.renderPlayLibraryListHtml();
            });
            const fav = container.querySelector('#cps-playlib-fav');
            fav?.addEventListener('change', () => {
                this.getPlayLibraryState().favoritesOnly = Boolean(fav.checked);
                refreshAll();
            });
        };
        const bindStatic = () => {
            container.querySelectorAll('[data-play-cat]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    this.getPlayLibraryState().category = btn.dataset.playCat || 'all';
                    refreshAll();
                });
            });
            container.querySelector('[data-play-random]')?.addEventListener('click', () => {
                const st = this.getPlayLibraryState();
                const pool = st.selectedOnly ? getSelectedStatusbarPlays() : st.plays;
                const picked = pickRandomPlay(pool, []);
                if (!picked) { toast('玩法库为空，无法随机。', 'warning'); return; }
                st.previewName = picked.name;
                st.previewPrompt = '';
                refreshListAndPreview();
            });
            container.querySelector('[data-play-load-selected]')?.addEventListener('click', () => {
                const st = this.getPlayLibraryState();
                st.selectedOnly = true;
                st.category = 'all';
                st.query = '';
                st.previewName = '';
                const selected = getSelectedStatusbarPlays();
                refreshAll();
                toast(selected.length ? `已载入状态栏当前已选 ${selected.length} 条玩法。` : '状态栏当前没有已勾选的玩法。', selected.length ? 'success' : 'info');
                if (selected.length) {
                    st.previewName = selected[0].name;
                    refreshListAndPreview();
                    onTranslated?.(selected[0]);
                }
            });
        };
        const handleTranslate = async (name, { fill = false } = {}) => {
            const st = this.getPlayLibraryState();
            const play = st.plays.find((p) => p.name === name) || getSelectedStatusbarPlays().find((p) => p.name === name);
            if (!play) { toast('未找到该玩法。', 'warning'); return; }
            st.previewName = name;
            let entry = await getPlayTranslationCached(name, this.directorStyle?.() || 'moss');
            if (!entry || !entry.prompt) {
                st.translating = name;
                st.previewPrompt = '';
                try {
                    entry = await this.withBusy?.(`即时转译玩法：${name}`, () => this.obtainPlayTranslation(play, { force: false })) || await this.obtainPlayTranslation(play);
                } catch (err) {
                    this.reportError?.(err, '玩法库转译失败');
                    return;
                } finally {
                    st.translating = '';
                }
                toast(`玩法「${name}」已转译为英文构图并永久缓存。`, 'success');
            }
            st.previewPrompt = entry.prompt || '';
            refreshListAndPreview();
            if (fill) {
                if (typeof onFill === 'function') onFill(entry.prompt, play, entry);
                else await this.applyPlayPromptToScene(entry.prompt);
            }
            onTranslated?.(play, entry);
        };
        container.onclick = async (ev) => {
            const target = ev.target instanceof Element ? ev.target : ev.target?.parentElement;
            if (!target) return;
            const catBtn = target.closest('[data-play-cat]');
            if (catBtn) return; // handled by bindStatic listeners
            const fillBtn = target.closest('[data-play-fill]');
            if (fillBtn) {
                ev.preventDefault();
                ev.stopPropagation();
                await handleTranslate(fillBtn.dataset.playFill || '', { fill: true });
                return;
            }
            const trBtn = target.closest('[data-play-translate]');
            if (trBtn) {
                ev.preventDefault();
                ev.stopPropagation();
                await handleTranslate(trBtn.dataset.playTranslate || '', { fill: false });
                return;
            }
            const saveTr = target.closest('[data-play-save-translation]');
            if (saveTr) {
                ev.preventDefault();
                const name = saveTr.dataset.playSaveTranslation || '';
                const ta = container.querySelector('#cps-playlib-translation');
                const val = String(ta?.value || '').trim();
                if (!val) { toast('译文不能为空。', 'warning'); return; }
                const style = this.directorStyle?.() || 'moss';
                const entry = await savePlayTranslationCacheEntry(name, style, { prompt: val, manual: true, summaryZh: '手动微调' });
                this.invalidateAtIndexCache();
                this.getPlayLibraryState().previewPrompt = val;
                refreshListAndPreview();
                toast('已保存手动译文到缓存。', 'success');
                return;
            }
            const savePreset = target.closest('[data-play-save-preset]');
            if (savePreset) {
                ev.preventDefault();
                const name = savePreset.dataset.playSavePreset || '';
                const ta = container.querySelector('#cps-playlib-translation');
                const prompt = String(ta?.value || '').trim();
                if (!prompt) { toast('请先转译玩法获得英文构图提示词。', 'warning'); return; }
                const st = this.getPlayLibraryState();
                const play = st.plays.find((p) => p.name === name) || { name };
                const style = this.directorStyle?.() || 'moss';
                try {
                    await savePosePreset({
                        name: play.name,
                        category: 'daily',
                        prompt,
                        style,
                        aliases: [play.name],
                        sourceType: 'manual',
                    });
                    await savePlayTranslationCacheEntry(name, style, { prompt, manual: false, summaryZh: '已存为动作预设' });
                    this.invalidateAtIndexCache();
                    await this.reloadComboPresets?.();
                    toast(`已存为 Comfy 动作预设「${play.name}」，可在提示词框用 @${play.name} 调用。`, 'success');
                } catch (err) {
                    this.reportError?.(err, '保存玩法为动作预设失败');
                }
                return;
            }
            const row = target.closest('[data-play-row]');
            if (row) {
                const st = this.getPlayLibraryState();
                const name = row.dataset.playRow || '';
                if (st.previewName === name) return;
                st.previewName = name;
                st.previewPrompt = '';
                refreshListAndPreview();
            }
        };
        bindSearch();
        bindStatic();
    },
};
