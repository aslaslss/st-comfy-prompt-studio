/**
 * Real-time Shujuku (龙血玄黄·数据库) → ComfyUI Asset Sync Engine.
 *
 * Dual-mode architecture:
 *  1. 0-AI direct sync: reads `绘图资产表` (and direct English prompt columns)
 *     via `extractDirectDatabaseAssets()` and upserts characters / outfits / scenes
 *     with strict zero-overwrite protection (`boundLoras`, `coverBlob`, existing
 *     non-empty `appearance`, `recommendedOutfitIds`, custom aliases).
 *  2. 3rd-party Chinese-only fallback: builds 0-AI Chinese skeleton characters
 *     (`appearance: ''`, `pendingZhAppearance`, `pendingZhClothing`). LLM
 *     translation runs ONLY when explicitly triggered (`translateMissing: true`)
 *     or when `dbSync.autoTranslateZh` is explicitly turned ON (default OFF).
 */
import {
    getCharacters,
    saveCharacter,
    deleteCharacter,
    getHistory,
    deleteHistory,
    getOutfits,
    saveOutfit,
    getScenePresets,
    saveScenePreset,
    normalizeScenePreset,
} from './db.js';
import {
    getSTContext,
    getActiveStCardInfo,
    requestAiCompletion,
    resolveFeatureAiRoute,
} from './stIntegration.js';
import {
    getShujukuApi,
    loadShujukuTables,
    extractDirectDatabaseAssets,
    isCharacterInfoTable,
    isProtagonistTable,
    DRAW_ASSET_TABLE_RE,
    NAME_HEADER_RE,
    IMAGE_PROMPT_HEADER_RE,
    BODY_PROMPT_HEADER_RE,
    ASSET_TYPE_HEADER_RE,
    ASSET_OWNER_HEADER_RE,
    ASSET_NOTE_HEADER_RE,
} from './loreDatabaseAdapter.js';
import {
    BUILTIN_DB_TEMPLATES,
    downloadBuiltinDbTemplate,
    importBuiltinDbTemplateToDb,
} from './dbTemplates.js';
import {
    buildExtractSystemPrompt,
    parseExtractionResponse,
    inferSceneCategory,
} from './extractPrompts.js';
import {
    evaluatePresetDuplicate,
    DEFAULT_DEDUP_SWITCHES,
} from './dedupEngine.js';
import {
    makeWardrobeId,
    normalizeCharacter,
    normalizeOutfit,
    classifyOutfitPart,
    characterBoundCardKey,
} from './wardrobe.js';
import { getCurrentChatKey, getCurrentCardAndChat, computeDbTableSignature } from './chatScope.js';
import { deleteImageFromSillyTavernDisk } from './diskStorage.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import {
    getDbSyncSettings,
    saveDbSyncSettings,
    getExtractPrefs,
    getTranslationSettings,
    makeId,
} from './profileManager.js';
import { toast } from './uiKit.js';
import { htmlValue } from './ui/helpers.js';

const DBSYNC_STYLE_OPTIONS = [
    { id: 'auto', label: '跟随工作台当前风格 (auto)' },
    { id: 'moss', label: 'MOSS 自然语言' },
    { id: 'tag', label: 'Danbooru Tag' },
    { id: 'anima', label: 'Anima' },
    { id: 'nai', label: 'NovelAI (NAI)' },
];

function normNameKey(value) {
    return String(value || '').trim().replace(/^@+/, '').toLowerCase();
}

const THEME_TAG_TO_OUTFIT_STYLE = {
    '现代日常': 'modern',
    '古风仙侠': 'ancient',
    '校园制服': 'campus',
    '西幻奇幻': 'fantasy',
    '科幻赛博': 'modern',
    '礼服华服': 'formal',
    '居家泳装': 'swim_home',
    '情趣私密': 'nsfw',
};

const THEME_TAG_TO_CHAR_WORLD = {
    '现代日常': 'modern',
    '古风仙侠': 'ancient',
    '校园制服': 'campus',
    '西幻奇幻': 'fantasy',
    '科幻赛博': 'scifi',
    '礼服华服': 'modern',
    '居家泳装': 'modern',
    '情趣私密': 'modern',
};

export function mapThemeTagToOutfitStyleTheme(tag) {
    const clean = String(tag || '').trim();
    if (!clean) return '';
    if (THEME_TAG_TO_OUTFIT_STYLE[clean]) return THEME_TAG_TO_OUTFIT_STYLE[clean];
    const low = clean.toLowerCase();
    if (/古风|仙侠|汉服|古代|ancient/.test(low)) return 'ancient';
    if (/校园|制服|学院|campus|school/.test(low)) return 'campus';
    if (/奇幻|西幻|魔幻|fantasy/.test(low)) return 'fantasy';
    if (/礼服|华服|晚宴|婚纱|formal/.test(low)) return 'formal';
    if (/泳装|居家|睡衣|浴袍|swim|home/.test(low)) return 'swim_home';
    if (/情趣|私密|nsfw|成人|束缚/.test(low)) return 'nsfw';
    if (/现代|日常|都市|科幻|赛博|modern/.test(low)) return 'modern';
    return '';
}

export function mapThemeTagToCharWorldTheme(tag) {
    const clean = String(tag || '').trim();
    if (!clean) return '';
    if (THEME_TAG_TO_CHAR_WORLD[clean]) return THEME_TAG_TO_CHAR_WORLD[clean];
    const low = clean.toLowerCase();
    if (/古风|仙侠|汉服|ancient/.test(low)) return 'ancient';
    if (/西幻|奇幻|魔幻|fantasy/.test(low)) return 'fantasy';
    if (/科幻|赛博|未来|scifi|cyber/.test(low)) return 'scifi';
    if (/校园|学院|campus/.test(low)) return 'campus';
    if (/同人|二次元|fanwork/.test(low)) return 'fanwork';
    if (/现代|日常|都市|modern/.test(low)) return 'modern';
    return '';
}

/**
 * Serializes all concurrent character writes (e.g. `runDbAssetSync` and
 * `bridge.upsertCharacter`) on the same `app` instance so IndexedDB `characters`
 * read-modify-write sequences never race and create duplicate records.
 */
export function runWithCharacterWriteLock(app, fn) {
    const host = app && typeof app === 'object' ? app : globalThis;
    const prev = host._charWriteQueue && typeof host._charWriteQueue.then === 'function'
        ? host._charWriteQueue
        : Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
        host._charWriteLockActive = (host._charWriteLockActive || 0) + 1;
        try {
            return await fn();
        } finally {
            host._charWriteLockActive = Math.max(0, (host._charWriteLockActive || 1) - 1);
        }
    });
    host._charWriteQueue = next.catch(() => {});
    return next;
}

function parseTimestampMs(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    const s = String(val || '').trim();
    if (!s) return Number.MAX_SAFE_INTEGER;
    const num = Number(s);
    if (Number.isFinite(num)) return num;
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
}

function hasCharacterCover(rec) {
    return Boolean(rec && (rec.coverBlob || rec.coverThumbBlob || rec.coverHistoryId));
}

function compareCharacterMasterPriority(a, b) {
    // 1) Has cover image
    const covA = hasCharacterCover(a) ? 1 : 0;
    const covB = hasCharacterCover(b) ? 1 : 0;
    if (covA !== covB) return covB - covA;
    // 2) Has non-empty English appearance
    const appA = String(a?.appearance || '').trim() ? 1 : 0;
    const appB = String(b?.appearance || '').trim() ? 1 : 0;
    if (appA !== appB) return appB - appA;
    // 3) Has boundLoras (more wins)
    const loraA = Array.isArray(a?.boundLoras) ? a.boundLoras.length : 0;
    const loraB = Array.isArray(b?.boundLoras) ? b.boundLoras.length : 0;
    if ((loraA > 0) !== (loraB > 0)) return loraB - loraA;
    if (loraA !== loraB) return loraB - loraA;
    // 4) Has recommendedOutfitIds (more wins)
    const outA = Array.isArray(a?.recommendedOutfitIds) ? a.recommendedOutfitIds.length : 0;
    const outB = Array.isArray(b?.recommendedOutfitIds) ? b.recommendedOutfitIds.length : 0;
    if ((outA > 0) !== (outB > 0)) return outB - outA;
    if (outA !== outB) return outB - outA;
    // 5) Earlier createdAt
    return parseTimestampMs(a?.createdAt) - parseTimestampMs(b?.createdAt);
}

/**
 * Pure deduplication helper for same-card, same-name duplicate characters.
 * Strictly operates ONLY when `boundCardKey` is non-empty and identical;
 * never touches unbound global characters (including global Tag characters)
 * or characters belonging to different cards.
 */
export function dedupeSameCardCharacters(characters = []) {
    const list = Array.isArray(characters) ? characters : [];
    const groups = new Map();
    for (const rec of list) {
        if (!rec || typeof rec !== 'object') continue;
        const cardKey = String(rec.boundCardKey || '').trim();
        const nameKey = String(rec.name || '').trim().toLowerCase();
        if (!cardKey || !nameKey) continue;
        const chatScopeKey = (String(rec.sourceType || '') === 'shujuku' && String(rec.sourceChatKey || '').trim())
            ? `${cardKey}::${String(rec.sourceChatKey).trim()}::${nameKey}`
            : `${cardKey}::${nameKey}`;
        const groupKey = chatScopeKey;
        if (!groups.has(groupKey)) groups.set(groupKey, []);
        groups.get(groupKey).push(rec);
    }

    const masterById = new Map();
    const deleteIdSet = new Set();
    const toSave = [];
    let mergedGroups = 0;

    for (const members of groups.values()) {
        if (members.length <= 1) continue;
        mergedGroups += 1;
        const sorted = [...members].sort(compareCharacterMasterPriority);
        const master = sorted[0];
        const secondaries = sorted.slice(1);

        const allAliases = [...(Array.isArray(master.aliases) ? master.aliases : [])];
        for (const sec of secondaries) {
            if (Array.isArray(sec.aliases)) allAliases.push(...sec.aliases);
        }
        const mergedAliases = enforceBilingualAliases(allAliases, master.name);

        const loraMap = new Map();
        for (const src of [master, ...secondaries]) {
            for (const l of Array.isArray(src.boundLoras) ? src.boundLoras : []) {
                const key = String(l?.name || '').trim().toLowerCase();
                if (key && !loraMap.has(key)) loraMap.set(key, { ...l });
            }
        }
        const mergedBoundLoras = Array.from(loraMap.values());
        const mergedAutoApplyLoras = Boolean(
            master.autoApplyBoundLoras || secondaries.some((s) => Boolean(s.autoApplyBoundLoras)),
        );

        const outfitIdSet = new Set();
        for (const src of [master, ...secondaries]) {
            for (const oid of Array.isArray(src.recommendedOutfitIds) ? src.recommendedOutfitIds : []) {
                const idStr = String(oid || '').trim();
                if (idStr) outfitIdSet.add(idStr);
            }
        }
        const mergedRecommendedOutfitIds = Array.from(outfitIdSet);

        const pickFirstNonEmpty = (field) => {
            for (const src of [master, ...secondaries]) {
                const v = String(src?.[field] || '').trim();
                if (v) return v;
            }
            return '';
        };
        const pickFirstSpecific = (field) => {
            for (const src of [master, ...secondaries]) {
                const v = String(src?.[field] || '').trim();
                if (v && v !== 'other') return v;
            }
            return String(master?.[field] || '').trim();
        };

        const mergedAppearance = pickFirstNonEmpty('appearance');
        const mergedDbZh = pickFirstNonEmpty('dbZhAppearance');
        const mergedPendingZh = mergedAppearance ? '' : pickFirstNonEmpty('pendingZhAppearance');
        const mergedPendingClothing = pickFirstNonEmpty('pendingZhClothing');
        const mergedSummary = pickFirstNonEmpty('summary');
        const mergedGender = pickFirstSpecific('gender') || 'other';
        const mergedRace = pickFirstSpecific('raceCategory') || 'other';

        const coverDonor = [master, ...secondaries].find((s) => hasCharacterCover(s)) || master;
        const merged = normalizeCharacter({
            ...master,
            aliases: mergedAliases,
            gender: mergedGender,
            raceCategory: mergedRace,
            appearance: mergedAppearance,
            dbZhAppearance: mergedDbZh,
            pendingZhAppearance: mergedPendingZh,
            pendingZhClothing: mergedPendingClothing,
            summary: mergedSummary,
            boundLoras: mergedBoundLoras,
            autoApplyBoundLoras: mergedAutoApplyLoras,
            recommendedOutfitIds: mergedRecommendedOutfitIds,
            coverBlob: master.coverBlob || coverDonor.coverBlob || null,
            coverThumbBlob: master.coverThumbBlob || coverDonor.coverThumbBlob || null,
            coverHistoryId: master.coverHistoryId || coverDonor.coverHistoryId || '',
            updatedAt: new Date().toISOString(),
        });

        masterById.set(master.id, merged);
        toSave.push(merged);
        for (const sec of secondaries) {
            if (sec?.id && sec.id !== master.id) {
                deleteIdSet.add(sec.id);
            }
        }
    }

    const nextCharacters = [];
    for (const rec of list) {
        if (!rec || deleteIdSet.has(rec.id)) continue;
        nextCharacters.push(masterById.get(rec.id) || rec);
    }

    return {
        characters: nextCharacters,
        toSave,
        toDeleteIds: Array.from(deleteIdSet),
        mergedGroups,
    };
}

/**
 * Pure merge helper for database Chinese appearance reference:
 *  - never overrides an existing non-empty English `appearance`;
 *  - updates `dbZhAppearance` only when the database provides non-empty Chinese text;
 *  - keeps `pendingZhAppearance` non-empty only while `appearance` is empty.
 */
export function mergeDbZhAppearance(existing, zhRefCombined, fallbackAppearance = '') {
    const cur = existing && typeof existing === 'object' ? existing : {};
    const hasEngAppearance = Boolean(String(cur.appearance || '').trim());
    const nextAppearance = hasEngAppearance
        ? cur.appearance
        : String(fallbackAppearance || cur.appearance || '').trim();
    const zh = String(zhRefCombined || '').trim();
    return {
        appearance: nextAppearance,
        dbZhAppearance: zh || String(cur.dbZhAppearance || '').trim(),
        pendingZhAppearance: nextAppearance
            ? ''
            : (String(cur.pendingZhAppearance || '').trim() || zh),
    };
}

/**
 * Parses AI translation response into [{ name, appearance, body }] (dual-column contract).
 * Tolerates legacy AI responses that only return `appearance` (missing `body` -> '').
 */
export function parseDualCharacterReply(rawReply, style = 'moss') {
    let list = [];
    try {
        const parsed = parseExtractionResponse(rawReply, { style, types: ['character'] });
        if (Array.isArray(parsed?.characters) && parsed.characters.length) list = parsed.characters;
    } catch (_) { /* fallback below */ }
    if (!list.length) {
        try {
            const txt = String(rawReply || '').replace(/```[a-zA-Z]*\s*/g, '').replace(/```/g, '');
            const arrMatch = txt.match(/\[[\s\S]*\]/);
            if (arrMatch) {
                const arr = JSON.parse(arrMatch[0]);
                if (Array.isArray(arr)) list = arr.filter((x) => x && typeof x === 'object');
            }
        } catch (_) { /* ignore */ }
    }
    return (list || []).map((c) => ({
        name: String(c?.name || '').trim(),
        appearance: String(c?.appearance || '').trim(),
        body: String(c?.body || c?.bodyPrompt || c?.body_prompt || '').trim(),
    })).filter((c) => c.name || c.appearance || c.body);
}

function collectNameKeys(rec) {
    const keys = new Set();
    const n = normNameKey(rec?.name);
    if (n) keys.add(n);
    for (const a of rec?.aliases || []) {
        const k = normNameKey(a);
        if (k) keys.add(k);
    }
    return keys;
}

function findCharByName(list, name, cardKey, currentChatKey = '') {
    const needle = normNameKey(name);
    if (!needle) return null;
    const isTagChar = (c) => String(c?.sourceType || '') === 'tag';
    // When currentChatKey is provided, shujuku characters may ONLY match the exact same chat scope
    // (never hijack/reuse a previous chat's shujuku record, its coverBlob, or its id).
    const chatScopeOk = (c) => {
        if (!currentChatKey) return true;
        if (String(c?.sourceType || '') !== 'shujuku') return true;
        return String(c?.sourceChatKey || '') === currentChatKey;
    };
    if (cardKey) {
        const hit = list.find((c) => c?.boundCardKey === cardKey && chatScopeOk(c) && collectNameKeys(c).has(needle));
        if (hit) return hit;
    }
    // 2) Unbound non-Tag characters first, then unbound global Tag characters, then other cards.
    const unboundNonTag = list.find((c) => !c?.boundCardKey && !isTagChar(c) && chatScopeOk(c) && collectNameKeys(c).has(needle));
    if (unboundNonTag) return unboundNonTag;
    const unboundTag = list.find((c) => !c?.boundCardKey && isTagChar(c) && chatScopeOk(c) && collectNameKeys(c).has(needle));
    if (unboundTag) return unboundTag;
    return list.find((c) => chatScopeOk(c) && collectNameKeys(c).has(needle)) || null;
}

function findByNameOrAlias(list, name) {
    const needle = normNameKey(name);
    if (!needle) return null;
    return (list || []).find((item) => collectNameKeys(item).has(needle)) || null;
}

function dispatchDbSyncEvent(name, detail) {
    try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent(name, { detail }));
        }
    } catch {
        // Never fail sync on event dispatch.
    }
}

function optionsOverwriteBodyForExisting() { return false; }

export const dbAssetSyncMethods = {
    initDbAssetSync() {
        if (this._dbSyncInited) return;
        this._dbSyncInited = true;
        this.dbSyncBusy = false;
        this.dbSyncHasDirectAppearanceCol = false;
        this.dbSyncHasDrawAssetTable = false;
        this.dbSyncSelectedTemplateId = this.dbSyncSelectedTemplateId || BUILTIN_DB_TEMPLATES[0].id;
        this._dbSyncDebounceTimer = null;
        this._dbSyncApiUnsub = null;
        this._dbSyncChatListeners = [];

        // 1) Register Shujuku / SeseLedger table update callback if supported.
        //    The database plugin may load after this extension; ensureDbSyncApiSubscription()
        //    is re-attempted on CHAT_CHANGED / APP_READY / settings+wardrobe open / every sync.
        this.ensureDbSyncApiSubscription();

        // 2) Listen to SillyTavern CHAT_CHANGED and APP_READY
        try {
            const ctx = getSTContext();
            const eventSource = ctx?.eventSource;
            if (eventSource && typeof eventSource.on === 'function') {
                const eventTypes = ctx.eventTypes || ctx.event_types || {};
                const chatEvt = eventTypes.CHAT_CHANGED || 'chat_id_changed';
                const appReadyEvt = eventTypes.APP_READY || 'app_ready';
                const onChatChanged = () => {
                    this.ensureDbSyncApiSubscription();
                    this.handleDbChatContextChange?.();
                    this.scheduleDbAssetSync();
                };
                const onAppReady = () => {
                    this.ensureDbSyncApiSubscription();
                    this.scheduleDbAssetSync();
                };
                eventSource.on(chatEvt, onChatChanged);
                this._dbSyncChatListeners.push([chatEvt, onChatChanged]);
                if (chatEvt !== 'chat_id_changed') {
                    try { eventSource.on('chat_id_changed', onChatChanged); this._dbSyncChatListeners.push(['chat_id_changed', onChatChanged]); } catch (_) {}
                }
                eventSource.on(appReadyEvt, onAppReady);
                this._dbSyncChatListeners.push([appReadyEvt, onAppReady]);
            }
        } catch {
            // Ignore in headless/non-ST environments.
        }

        // 3) Run an initial 0-AI sync shortly after boot when enabled (do not wait
        //    for an APP_READY that may already have fired before init).
        if (getDbSyncSettings().enabled) {
            this.scheduleDbAssetSync(600);
        }
    },

    /**
     * Composite sync scope: character card + current chat branch. Switching to
     * another chat of the same card must still sync that chat's database tables.
     */
    currentDbSyncScopeKey() {
        try {
            const ctx = getSTContext();
            const cardKey = this.currentStCardKey?.() || this.activeStCard?.cardKey || '';
            const chatId = String(ctx?.chatId || ctx?.chat_metadata?.file_name || '').trim();
            return `${cardKey}::${chatId}`;
        } catch {
            const cardKey = this.currentStCardKey?.() || this.activeStCard?.cardKey || '';
            return `${cardKey}::`;
        }
    },

    /**
     * Silent sync trigger for open()/switchTab('wardrobe'): runs once per
     * card+chat scope per session so repeated tab switches never spam empty syncs.
     */
    maybeScheduleDbSyncForCurrentCard(delayMs = 300) {
        try {
            if (!getDbSyncSettings().enabled) return false;
            const scopeKey = this.currentDbSyncScopeKey();
            if (this._dbSyncLastScopeKey && this._dbSyncLastScopeKey === scopeKey) return false;
            this.scheduleDbAssetSync(delayMs);
            return true;
        } catch {
            return false;
        }
    },

    scheduleDbAssetSync(delayMs = 800) {
        if (!getDbSyncSettings().enabled) return;
        if (this._dbSyncDebounceTimer) clearTimeout(this._dbSyncDebounceTimer);
        const wait = Number.isFinite(Number(delayMs)) ? Math.max(0, Number(delayMs)) : 800;
        this._dbSyncDebounceTimer = setTimeout(() => {
            this._dbSyncDebounceTimer = null;
            this.runDbAssetSync?.({ manual: false, translateMissing: false }).catch(() => {});
        }, wait);
    },

    /**
     * Idempotently subscribes to Shujuku's table-update callback. Safe to call
     * repeatedly: it only probes the global API while no subscription is held,
     * so a database plugin that loads AFTER this extension still gets hooked.
     */
    ensureDbSyncApiSubscription() {
        if (this._dbSyncApiUnsub) return true;
        try {
            const api = getShujukuApi(globalThis);
            if (!api || typeof api.registerTableUpdateCallback !== 'function') return false;
            const cb = () => this.scheduleDbAssetSync();
            const ret = api.registerTableUpdateCallback(cb);
            this._dbSyncApiUnsub = typeof ret === 'function'
                ? ret
                : (typeof api.unregisterTableUpdateCallback === 'function'
                    ? () => api.unregisterTableUpdateCallback(cb)
                    : () => {});
            return true;
        } catch {
            return false;
        }
    },

    destroyDbAssetSync() {
        if (this._dbSyncDebounceTimer) {
            clearTimeout(this._dbSyncDebounceTimer);
            this._dbSyncDebounceTimer = null;
        }
        try {
            this._dbSyncApiUnsub?.();
        } catch {
            // ignore
        }
        this._dbSyncApiUnsub = null;
        try {
            const ctx = getSTContext();
            if (ctx?.eventSource && Array.isArray(this._dbSyncChatListeners)) {
                for (const [evt, fn] of this._dbSyncChatListeners) {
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
        this._dbSyncChatListeners = [];
        this._dbSyncInited = false;
    },

    getDbSyncPendingZhCharacters(targetNames = null) {
        const filterSet = Array.isArray(targetNames) && targetNames.length
            ? new Set(targetNames.map(normNameKey).filter(Boolean))
            : null;
        return (Array.isArray(this.characters) ? this.characters : []).filter((c) => {
            if (!c || String(c.appearance || '').trim()) return false;
            if (!String(c.pendingZhAppearance || '').trim()) return false;
            if (filterSet && !filterSet.has(normNameKey(c.name))) return false;
            return true;
        });
    },

    dbSyncStatusBadgeText() {
        const dbApi = getShujukuApi(globalThis);
        return dbApi
            ? (this.dbSyncHasDirectAppearanceCol
                ? '已连接数据库 · 已检测到人物主表「外貌提示词」列（0 AI 直通）'
                : (this.dbSyncHasDrawAssetTable
                    ? '已连接数据库 · 兼容旧版「绘图资产表」（0 AI 直通）'
                    : '已连接数据库 · 第三方中文模板模式（0 AI 中文骨架兜底）'))
            : '未检测到数据库插件（可先下载或安装龙血玄黄·数据库）';
    },

    refreshDbSyncStatusLine() {
        const line = typeof document !== 'undefined' ? document.getElementById('cps-dbsync-status-line') : null;
        if (!line) return false;
        const pendingCount = this.getDbSyncPendingZhCharacters().length;
        line.textContent = '';
        line.appendChild(document.createTextNode(this.dbSyncStatusBadgeText() + ' · 待转译中文外貌角色：'));
        const b = document.createElement('b');
        b.textContent = String(pendingCount);
        line.appendChild(b);
        line.appendChild(document.createTextNode(' 人'));
        const btn = typeof document !== 'undefined' ? document.querySelector('[data-action="dbsync-translate-pending"]') : null;
        if (btn) {
            btn.disabled = Boolean(this.dbSyncBusy) || !pendingCount;
            btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>手动生成待转译外貌词（' + pendingCount + ' 人）';
        }
        return true;
    },

    getDbSyncRuntimeStatus() {
        const cfg = getDbSyncSettings();
        const pendingZhCount = this.getDbSyncPendingZhCharacters().length;
        return {
            enabled: Boolean(cfg.enabled),
            autoTranslateZh: Boolean(cfg.autoTranslateZh),
            pendingZhCount,
            hasDirectAppearanceCol: Boolean(this.dbSyncHasDirectAppearanceCol),
            hasDrawAssetTable: Boolean(this.dbSyncHasDrawAssetTable),
        };
    },

    resolveDbSyncStyle() {
        const cfg = getDbSyncSettings();
        if (cfg.style && cfg.style !== 'auto') return cfg.style;
        return typeof this.directorStyle === 'function' ? this.directorStyle() : 'moss';
    },

    /**
     * Runs 0-AI database sync (characters, outfits, scenes, and Chinese skeleton fallback)
     * plus optional AI translation ONLY when `translateMissing === true` or
     * `(!manual && cfg.autoTranslateZh)`.
     */
    async runDbAssetSync({
        manual = false,
        translateMissing = false,
        targetNames = null,
        tablesOverride = null,
        llmOverride = null,
        silentToast = false,
        waitIfBusy = false,
    } = {}) {
        this.ensureDbSyncApiSubscription();
        if (this.dbSyncBusy) {
            if (waitIfBusy && this._dbSyncInFlightPromise) {
                return await this._dbSyncInFlightPromise;
            }
            return { ok: false, busy: true, message: '数据库同步正在进行中…' };
        }
        this.dbSyncBusy = true;
        const cfg = getDbSyncSettings();
        const resolvedStyle = this.resolveDbSyncStyle();
        const activeCard = this.activeStCard || getActiveStCardInfo() || {};
        const cardKey = this.currentStCardKey?.() || activeCard.cardKey || '';
        const cardName = String(activeCard.cardName || '').trim();
        const scopeKey = this.currentDbSyncScopeKey();
        const chatKeyForChars = getCurrentChatKey(cardKey) || scopeKey;
        const prevScopeKey = this._dbSyncLastScopeKey || '';
        const targetFilter = Array.isArray(targetNames) && targetNames.length
            ? new Set(targetNames.map(normNameKey).filter(Boolean))
            : null;

        const runPromise = (async () => {
        try {
            let tables = Array.isArray(tablesOverride) ? tablesOverride : null;
            if (!tables) {
                const loaded = await loadShujukuTables();
                tables = loaded.ok ? loaded.tables : [];
            }

            const extracted = extractDirectDatabaseAssets(tables);
            const tableSignature = computeDbTableSignature(tables);
            this.dbSyncHasDirectAppearanceCol = Boolean(extracted.hasDirectAppearanceCol);
            this.dbSyncHasDrawAssetTable = Boolean(extracted.hasDrawAssetTable);
            const characterTableCount = (tables || []).filter((t) => isCharacterInfoTable(t) && !isProtagonistTable(t)).length;
            const recognizedCharacters = extracted.directCharacters.length + extracted.zhSkeletonCharacters.length;

            let chars = [];
            let outfits = [];
            let scenes = [];
            const nowIso = new Date().toISOString();
            const nowMs = Date.now();

            const stats = {
                hasDirectAppearanceCol: Boolean(extracted.hasDirectAppearanceCol),
                hasDrawAssetTable: Boolean(extracted.hasDrawAssetTable),
                characterTables: characterTableCount,
                recognizedCharacters,
                charactersCreated: 0,
                charactersUpdated: 0,
                duplicatesMerged: 0,
                skeletonsCreated: 0,
                outfitsCreated: 0,
                scenesCreated: 0,
                translated: 0,
                llmCalls: 0,
                dbRemoved: 0,
            };

            await runWithCharacterWriteLock(this, async () => {
                chars = (!manual && Array.isArray(this.characters) && (this.characters.length > 0 || this.booted || this.dataReady))
                    ? [...this.characters]
                    : await getCharacters();
                const deduped = dedupeSameCardCharacters(chars);
                if (deduped.toDeleteIds.length > 0) {
                    for (const master of deduped.toSave) {
                        await saveCharacter(master);
                    }
                    for (const dupId of deduped.toDeleteIds) {
                        await deleteCharacter(dupId);
                    }
                    chars = deduped.characters;
                    stats.duplicatesMerged += deduped.toDeleteIds.length;
                }
                outfits = await getOutfits();
                scenes = await getScenePresets();

                // R6.5: entry-level cleanup covers cold start / refresh / blank new chat / cross-card return.
                // Only removes same-card, old-chat `shujuku` characters; never manual/tag/worldbook/story/other cards.
                const runChatKey = String(chatKeyForChars || '');
                const runHasValidChatId = runChatKey.includes('::') && Boolean(runChatKey.slice(runChatKey.indexOf('::') + 2).trim());
                if (cardKey && runHasValidChatId && (cfg.autoPurgeOldChatDbCharacters !== false || cfg.autoPurgeOldChatDbAssets === true)) {
                    const purgedOldChatIds = new Set();
                    const keptChars = [];
                    for (const c of chars) {
                        if (c && c.sourceType === 'shujuku') {
                            const cCard = characterBoundCardKey(c) || String(c.boundCardKey || '');
                            const cChat = String(c.sourceChatKey || '');
                            if (cCard === cardKey && cChat !== runChatKey) {
                                await deleteCharacter(c.id).catch(() => {});
                                purgedOldChatIds.add(String(c.id));
                                stats.dbRemoved += 1;
                                continue;
                            }
                        }
                        keptChars.push(c);
                    }
                    if (purgedOldChatIds.size > 0) {
                        chars = keptChars;
                        if (this.selectedCharacterIds instanceof Set) {
                            for (const id of purgedOldChatIds) this.selectedCharacterIds.delete(id);
                        }
                        const activeId = this.uiState?.().activeCharacterId;
                        if (activeId && purgedOldChatIds.has(String(activeId))) {
                            this.saveUi?.({ activeCharacterId: '' });
                        }
                        this._wardrobeDirty = true;
                    }
                }


            // 1) 0-AI Direct Characters (from 绘图资产表 & English 绘图提示词 columns)
            for (const item of extracted.directCharacters) {
                if (targetFilter && !targetFilter.has(normNameKey(item.name))) continue;
                const bodyPrompt = String(item.body || '').trim();
                const dbZhBodyItem = String(item.dbZhBody || item.nsfwBody || '').trim();
                const zhRefCombined = [item.zhAppearance, item.nsfwBody].filter(Boolean).join('；');
                const existing = findCharByName(chars, item.name, cardKey, chatKeyForChars);
                if (existing) {
                    const protectTag = existing.sourceType === 'tag' && !existing.boundCardKey;
                    const mergedZh = mergeDbZhAppearance(existing, zhRefCombined, protectTag ? '' : item.appearance);
                    const nextAppearance = protectTag ? existing.appearance : mergedZh.appearance;
                    const nextGender = protectTag
                        ? existing.gender
                        : ((existing.gender && existing.gender !== 'other')
                            ? existing.gender
                            : (item.gender || existing.gender || 'other'));
                    const nextSummary = protectTag ? existing.summary : (String(existing.summary || '').trim() || item.summary || '');
                    const nextBoundCardKey = protectTag ? '' : (existing.boundCardKey || cardKey);
                    const nextBoundCardName = protectTag ? '' : (existing.boundCardName || (nextBoundCardKey ? cardName : ''));
                    const nextBody = existing.body && existing.sourceType !== 'shujuku' && !optionsOverwriteBodyForExisting(bodyPrompt)
                        ? existing.body
                        : (bodyPrompt || existing.body || '');
                    const isShujukuExisting = existing.sourceType === 'shujuku';
                    const changed = nextAppearance !== existing.appearance
                        || nextBody !== (existing.body || '')
                        || dbZhBodyItem !== String(existing.dbZhBody || '')
                        || (isShujukuExisting && (existing.sourceChatKey !== chatKeyForChars || existing.dbTableSignature !== tableSignature))
                        || nextGender !== existing.gender
                        || nextSummary !== existing.summary
                        || nextBoundCardKey !== existing.boundCardKey
                        || nextBoundCardName !== existing.boundCardName
                        || mergedZh.dbZhAppearance !== String(existing.dbZhAppearance || '').trim()
                        || mergedZh.pendingZhAppearance !== String(existing.pendingZhAppearance || '')
                        || (existing.pendingZhAppearance && nextAppearance);
                    if (changed) {
                        const updated = normalizeCharacter({
                            ...existing,
                            gender: nextGender,
                            appearance: nextAppearance,
                            body: nextBody,
                            pendingZhAppearance: mergedZh.pendingZhAppearance,
                            pendingZhClothing: existing.pendingZhClothing || item.zhClothing || '',
                            dbZhAppearance: mergedZh.dbZhAppearance,
                            dbZhBody: dbZhBodyItem || existing.dbZhBody || '',
                            ...(isShujukuExisting ? { sourceChatKey: chatKeyForChars, dbTableSignature: tableSignature } : {}),
                            summary: nextSummary,
                            sourceType: protectTag ? 'tag' : existing.sourceType,
                            sourceName: protectTag ? existing.sourceName : existing.sourceName,
                            boundCardKey: nextBoundCardKey,
                            boundCardName: nextBoundCardName,
                            // Strictly protect user LoRAs, covers, outfits & aliases
                            aliases: existing.aliases,
                            boundLoras: existing.boundLoras,
                            autoApplyBoundLoras: existing.autoApplyBoundLoras,
                            recommendedOutfitIds: existing.recommendedOutfitIds,
                            coverBlob: existing.coverBlob,
                            coverThumbBlob: existing.coverThumbBlob,
                            updatedAt: nowIso,
                        });
                        await saveCharacter(updated);
                        const idx = chars.findIndex((c) => c.id === updated.id);
                        if (idx >= 0) chars[idx] = updated;
                        stats.charactersUpdated += 1;
                    }
                } else {
                    const created = normalizeCharacter({
                        id: makeWardrobeId('char'),
                        name: item.name,
                        aliases: enforceBilingualAliases([item.name], item.name),
                        gender: item.gender || 'other',
                        style: resolvedStyle,
                        appearance: item.appearance,
                        body: bodyPrompt,
                        pendingZhAppearance: '',
                        pendingZhClothing: item.zhClothing || '',
                        dbZhAppearance: zhRefCombined,
                        dbZhBody: dbZhBodyItem,
                        sourceChatKey: chatKeyForChars,
                        dbTableSignature: tableSignature,
                        summary: item.summary || '',
                        sourceType: 'shujuku',
                        sourceName: item.sourceTable || '绘图资产表',
                        boundCardKey: cardKey,
                        boundCardName: cardKey ? cardName : '',
                        createdAt: nowIso,
                        updatedAt: nowIso,
                    });
                    await saveCharacter(created);
                    chars.push(created);
                    stats.charactersCreated += 1;
                }
            }

            // 2) 0-AI Third-Party Chinese Skeleton Characters
            for (const sk of extracted.zhSkeletonCharacters) {
                if (targetFilter && !targetFilter.has(normNameKey(sk.name))) continue;
                const zhAppCombined = [sk.zhAppearance, sk.nsfwBody].filter(Boolean).join('；');
                const existing = findCharByName(chars, sk.name, cardKey, chatKeyForChars);
                if (existing) {
                    const protectTag = existing.sourceType === 'tag' && !existing.boundCardKey;
                    const mergedZh = mergeDbZhAppearance(existing, zhAppCombined, '');
                    const nextPendingZh = mergedZh.pendingZhAppearance;
                    const nextPendingCloth = String(existing.pendingZhClothing || '').trim() || sk.zhClothing || '';
                    const nextGender = protectTag
                        ? existing.gender
                        : ((existing.gender && existing.gender !== 'other')
                            ? existing.gender
                            : (sk.gender || existing.gender || 'other'));
                    const nextSummary = protectTag ? existing.summary : (String(existing.summary || '').trim() || sk.summary || '');
                    const nextDbZh = mergedZh.dbZhAppearance;
                    if (
                        nextPendingZh !== (existing.pendingZhAppearance || '')
                        || nextPendingCloth !== (existing.pendingZhClothing || '')
                        || nextDbZh !== (existing.dbZhAppearance || '')
                        || nextGender !== existing.gender
                        || nextSummary !== existing.summary
                    ) {
                        const updated = normalizeCharacter({
                            ...existing,
                            gender: nextGender,
                            summary: nextSummary,
                            pendingZhAppearance: nextPendingZh,
                            pendingZhClothing: nextPendingCloth,
                            dbZhAppearance: nextDbZh,
                            dbZhBody: sk.dbZhBody || sk.nsfwBody || existing.dbZhBody || '',
                            ...(existing.sourceType === 'shujuku' ? { sourceChatKey: chatKeyForChars, dbTableSignature: tableSignature } : {}),
                            sourceType: protectTag ? 'tag' : existing.sourceType,
                            sourceName: existing.sourceName,
                            boundCardKey: protectTag ? '' : existing.boundCardKey,
                            boundCardName: protectTag ? '' : existing.boundCardName,
                            boundLoras: existing.boundLoras,
                            autoApplyBoundLoras: existing.autoApplyBoundLoras,
                            recommendedOutfitIds: existing.recommendedOutfitIds,
                            coverBlob: existing.coverBlob,
                            coverThumbBlob: existing.coverThumbBlob,
                            updatedAt: nowIso,
                        });
                        await saveCharacter(updated);
                        const idx = chars.findIndex((c) => c.id === updated.id);
                        if (idx >= 0) chars[idx] = updated;
                        stats.charactersUpdated += 1;
                    }
                } else {
                    const created = normalizeCharacter({
                        id: makeWardrobeId('char'),
                        name: sk.name,
                        aliases: enforceBilingualAliases([sk.name], sk.name),
                        gender: sk.gender || 'other',
                        style: resolvedStyle,
                        appearance: '',
                        pendingZhAppearance: zhAppCombined,
                        pendingZhClothing: sk.zhClothing || '',
                        dbZhAppearance: zhAppCombined,
                        dbZhBody: sk.dbZhBody || sk.nsfwBody || '',
                        sourceChatKey: chatKeyForChars,
                        dbTableSignature: tableSignature,
                        summary: sk.summary || '',
                        sourceType: 'shujuku',
                        sourceName: sk.sourceTable || '数据库',
                        boundCardKey: cardKey,
                        boundCardName: cardKey ? cardName : '',
                        createdAt: nowIso,
                        updatedAt: nowIso,
                    });
                    await saveCharacter(created);
                    chars.push(created);
                    stats.skeletonsCreated += 1;
                }
            }

            // 2.5) Strict alignment: current-chat `shujuku` characters must match current chat's DB tables.
            // Never remove when tables or character tables were not read (protects against transient empty reads).
            if (!targetFilter && tables.length > 0 && characterTableCount > 0) {
                const directByKey = new Map(extracted.directCharacters.map((it) => [normNameKey(it.name), it]));
                const skByKey = new Map(extracted.zhSkeletonCharacters.map((it) => [normNameKey(it.name), it]));
                const toRemoveIds = new Set();
                for (const c of [...chars]) {
                    if (!c || c.sourceType !== 'shujuku') continue;
                    const cChat = String(c.sourceChatKey || '');
                    if (cChat && cChat !== chatKeyForChars) continue; // belongs to another chat scope
                    const cCard = characterBoundCardKey(c) || String(c.boundCardKey || '');
                    if (cCard && cardKey && cCard !== cardKey) continue; // other card
                    const nk = normNameKey(c.name);
                    if (!directByKey.has(nk) && !skByKey.has(nk)) {
                        await deleteCharacter(c.id);
                        toRemoveIds.add(c.id);
                        stats.dbRemoved += 1;
                        continue;
                    }
                    const dItem = directByKey.get(nk);
                    const skItem = skByKey.get(nk);
                    const patch = {
                        sourceChatKey: chatKeyForChars,
                        dbTableSignature: tableSignature,
                    };
                    if (dItem) {
                        if (dItem.appearance && !c.appearanceLocked) patch.appearance = dItem.appearance;
                        if (dItem.body && !c.bodyLocked) patch.body = dItem.body;
                        if (dItem.zhAppearance) patch.dbZhAppearance = dItem.zhAppearance;
                        if (dItem.dbZhBody || dItem.nsfwBody) patch.dbZhBody = dItem.dbZhBody || dItem.nsfwBody;
                    } else if (skItem) {
                        const zhSk = [skItem.zhAppearance, skItem.nsfwBody].filter(Boolean).join('；');
                        if (zhSk) {
                            patch.dbZhAppearance = zhSk;
                            if (!String(c.appearance || '').trim()) patch.pendingZhAppearance = zhSk;
                        }
                        if (skItem.dbZhBody || skItem.nsfwBody) patch.dbZhBody = skItem.dbZhBody || skItem.nsfwBody;
                    }
                    const updatedC = normalizeCharacter({ ...c, ...patch, updatedAt: nowIso });
                    await saveCharacter(updatedC);
                    const ci = chars.findIndex((x) => x.id === c.id);
                    if (ci >= 0) chars[ci] = updatedC;
                }
                if (toRemoveIds.size) {
                    chars = chars.filter((c) => !toRemoveIds.has(c.id));
                    const activeId = this.uiState?.().activeCharacterId;
                    if (activeId && toRemoveIds.has(activeId)) {
                        const nextVisible = chars.find((c) => c.sourceType !== 'shujuku' || !c.sourceChatKey || c.sourceChatKey === chatKeyForChars);
                        this.saveUi?.({ activeCharacterId: nextVisible ? nextVisible.id : '' });
                    }
                    this._wardrobeDirty = true;
                    this.refreshHistoryCache?.().catch(() => {});
                }
            }

            // 3) 0-AI Direct Outfits (Thin Table Current State + Permanent Comfy Outfit History)
            if (cfg.syncOutfits) {
                const prefs = getExtractPrefs();
                for (const item of extracted.directOutfits) {
                    const ownerChar = item.characterName ? findCharByName(chars, item.characterName, cardKey, chatKeyForChars) : null;
                    const category = classifyOutfitPart(`${item.name} ${item.prompt}`);
                    const mappedStyleTheme = mapThemeTagToOutfitStyleTheme(item.themeTag);
                    const ownerKey = normNameKey(ownerChar?.name || item.characterName || '');
                    // First look up by (name + ownerCharacter) so historical outfits are permanently preserved and reused cleanly.
                    let existing = outfits.find((o) => {
                        const sameName = normNameKey(o?.name) === normNameKey(item.name);
                        if (!sameName) return false;
                        if (!ownerKey) return true;
                        const oOwner = normNameKey(o?.sourceCharacterName || '');
                        return !oOwner || oOwner === ownerKey || (ownerChar?.id && o?.sourceCharacterId === ownerChar.id);
                    }) || null;
                    if (!existing && !ownerKey) {
                        existing = findByNameOrAlias(outfits, item.name);
                    }
                    if (!existing) {
                        const scopedOutfits = ownerKey
                            ? outfits.filter((o) => {
                                const oOwner = normNameKey(o?.sourceCharacterName || '');
                                return !oOwner || oOwner === ownerKey || (ownerChar?.id && o?.sourceCharacterId === ownerChar.id);
                            })
                            : outfits;
                        const dupCheck = evaluatePresetDuplicate('outfit', { name: item.name, prompt: item.prompt, category }, scopedOutfits, {
                            switches: prefs?.dedupSwitches || DEFAULT_DEDUP_SWITCHES,
                            dedupConfig: prefs?.dedupConfig || null,
                        });
                        if (dupCheck?.isDuplicate && dupCheck.matchedId) {
                            existing = outfits.find((o) => String(o.id) === String(dupCheck.matchedId)) || null;
                        }
                    }
                    let outfitId = existing?.id || '';
                    if (!existing) {
                        const created = normalizeOutfit({
                            id: makeId('outfit'),
                            name: item.name,
                            aliases: enforceBilingualAliases([item.name], item.name),
                            category,
                            styleTheme: mappedStyleTheme || undefined,
                            style: resolvedStyle,
                            prompt: item.prompt,
                            sourceType: 'shujuku',
                            sourceName: item.sourceTable || '绘图资产表',
                            sourceCharacterId: ownerChar?.id || '',
                            sourceCharacterName: ownerChar?.name || item.characterName || '',
                            createdAt: nowIso,
                            updatedAt: nowIso,
                        });
                        await saveOutfit(created);
                        outfits.push(created);
                        outfitId = created.id;
                        stats.outfitsCreated += 1;
                    } else if (mappedStyleTheme && (!existing.styleTheme || existing.styleTheme === 'modern') && existing.styleTheme !== mappedStyleTheme) {
                        const patched = normalizeOutfit({
                            ...existing,
                            styleTheme: mappedStyleTheme,
                            updatedAt: nowIso,
                        });
                        await saveOutfit(patched);
                        const oIdx = outfits.findIndex((o) => o.id === patched.id);
                        if (oIdx >= 0) outfits[oIdx] = patched;
                    }
                    if (ownerChar && outfitId) {
                        const recIds = Array.isArray(ownerChar.recommendedOutfitIds) ? [...ownerChar.recommendedOutfitIds] : [];
                        const addedRec = !recIds.includes(outfitId);
                        if (addedRec) recIds.push(outfitId);
                        const currentChanged = String(ownerChar.currentOutfitId || '') !== String(outfitId);
                        if (addedRec || currentChanged) {
                            const linked = normalizeCharacter({
                                ...ownerChar,
                                recommendedOutfitIds: recIds,
                                currentOutfitId: outfitId,
                                updatedAt: nowIso,
                            });
                            await saveCharacter(linked);
                            const idx = chars.findIndex((c) => c.id === linked.id);
                            if (idx >= 0) chars[idx] = linked;
                        }
                    }
                }
            }

            // 4) 0-AI Direct Scenes (when enabled)
            if (cfg.syncScenes) {
                for (const item of extracted.directScenes) {
                    const existing = findByNameOrAlias(scenes, item.name);
                    if (!existing) {
                        const category = inferSceneCategory({ name: item.name, prompt: item.prompt });
                        const created = normalizeScenePreset({
                            id: makeId('scene'),
                            name: item.name,
                            aliases: enforceBilingualAliases([item.name], item.name),
                            category,
                            style: resolvedStyle,
                            prompt: item.prompt,
                            scene: item.prompt,
                            sourceName: item.sourceTable || '绘图资产表',
                            createdAt: nowMs,
                            updatedAt: nowMs,
                        });
                        await saveScenePreset(created);
                        scenes.push(created);
                        stats.scenesCreated += 1;
                    }
                }
            }

            // Update in-memory character list in place without re-reading full IndexedDB
            this.characters = chars;
            this.outfits = outfits;
            this.scenePresets = scenes;
            });

            // 5) Optional AI Translation for pending Chinese skeleton characters
            const shouldTranslate = Boolean(translateMissing === true || (!manual && cfg.autoTranslateZh === true));
            if (shouldTranslate) {
                const pendingList = this.getDbSyncPendingZhCharacters(targetNames);
                if (pendingList.length) {
                    const systemPrompt = buildExtractSystemPrompt({ style: resolvedStyle, types: ['character'] });
                    const rowsText = pendingList.map((c, idx) => (
                        `${idx + 1}. 姓名：${c.name}\n性别：${c.gender || '未知'}\n中文外貌与身材：${c.pendingZhAppearance}\n简介：${c.summary || '无'}`
                    )).join('\n\n');
                    const userPrompt = `请将以下角色的中文外貌与身材描述严格拆分为英文双字段输出（appearance：流畅自然的英文头面外貌短语，只写永久性脸型、发型发色、瞳色、眉睫、肤色肤质与资料明确提到的永久标记，约 30~50 词，严禁身材与服装；body：流畅自然的英文身材短语，只写体格体型、视觉身高感（如 petite/tall/slender/voluptuous，禁写 168cm/55kg 等纯数字）、肩颈线条、胸的大小与形状、腰、臀、腿形与资料明确提到的永久身体标记（禁写默认 bare feet / feet / hands 等手脚词），约 15~30 词，严禁头面与服装；严禁互相混写、严禁中文/下划线/权重语法、严禁凭空发明资料未提的痣/疤痕/纹身，严格按系统 JSON Schema 输出 characters 数组，每项含 name、appearance、body）：\n\n${rowsText}`;
                    stats.llmCalls += 1;
                    const routeCfg = resolveFeatureAiRoute('extractWardrobe').config;
                    const rawReply = typeof llmOverride === 'function'
                        ? await llmOverride({ systemPrompt, userPrompt, style: resolvedStyle, pendingList })
                        : await requestAiCompletion({
                            systemPrompt,
                            userPrompt,
                            temperature: 0.35,
                            maxTokens: Math.max(8192, Number(routeCfg.maxTokens) || 8192),
                            timeoutMs: Math.max(180000, (Number(routeCfg.timeoutSec) || 180) * 1000),
                            taskName: '数据库外貌转译',
                            featureKey: 'extractWardrobe',
                            config: routeCfg,
                            quietName: 'Comfy Prompt Studio DB Sync',
                            hooks: this.aiHooks?.(),
                        });
                    const parsedChars = parseDualCharacterReply(rawReply, resolvedStyle);
                    const translatedNames = [];
                    await runWithCharacterWriteLock(this, async () => {
                        chars = (Array.isArray(this.characters) && (this.characters.length > 0 || this.booted || this.dataReady))
                            ? [...this.characters]
                            : await getCharacters();
                        for (const pChar of parsedChars) {
                            const engAppearance = String(pChar?.appearance || '').trim();
                            const engBody = String(pChar?.body || '').trim();
                            if (!engAppearance && !engBody) continue;
                            const match = findCharByName(chars, pChar.name, cardKey, chatKeyForChars);
                            if (!match) continue;
                            if (String(match.appearance || '').trim() && !engBody) continue;
                            const updated = normalizeCharacter({
                                ...match,
                                style: resolvedStyle,
                                appearance: engAppearance || match.appearance || '',
                                body: engBody || match.body || '',
                                pendingZhAppearance: engAppearance ? '' : (match.pendingZhAppearance || ''),
                                // Zero-overwrite guarantee on LoRAs, covers, outfits, aliases
                                aliases: match.aliases,
                                boundLoras: match.boundLoras,
                                autoApplyBoundLoras: match.autoApplyBoundLoras,
                                recommendedOutfitIds: match.recommendedOutfitIds,
                                coverBlob: match.coverBlob,
                                coverThumbBlob: match.coverThumbBlob,
                                updatedAt: new Date().toISOString(),
                            });
                            await saveCharacter(updated);
                            const cIdx = chars.findIndex((c) => c.id === updated.id);
                            if (cIdx >= 0) chars[cIdx] = updated;
                            stats.translated += 1;
                            translatedNames.push(updated.name);
                        }
                        this.characters = chars;
                    });
                    // Write translated dual columns back to DB character tables (non-blocking)
                    for (const tName of translatedNames) {
                        await this.writeBackCharacterToDatabase?.(tName).catch(() => {});
                    }
                }
            }

            // Mark idle BEFORE refreshing the settings UI so the busy-gated buttons
            // (e.g. 手动生成待转译外貌词) render in their enabled state after completion.
            this.dbSyncBusy = false;

            // Refresh UI safely if visible and no dialog open
            try {
                this.invalidateAtIndex?.();
                const hasDialog = typeof document !== 'undefined' && Boolean(document.querySelector('.cps-dialog-overlay'));
                if (this.mounted && !this.root?.hidden && !hasDialog) {
                    const tab = this.uiState?.().activeTab;
                    if (tab === 'wardrobe') this.renderWardrobe?.();
                    else if (tab === 'settings') this.renderSettings?.({ preserveScroll: true });
                }
                this.renderRpFloatWindow?.();
            } catch {
                // ignore
            }

            const totalAdded = stats.charactersCreated + stats.skeletonsCreated + stats.outfitsCreated + stats.scenesCreated + stats.translated;
            if (totalAdded > 0 || stats.charactersUpdated > 0 || stats.duplicatesMerged > 0) {
                dispatchDbSyncEvent('cps:presets-changed', { kind: 'db-sync', stats });
            }

            if (manual && !silentToast) {
                if (!tables.length) {
                    toast('未读取到数据库表格（请确认数据库插件已启用，或当前聊天包含数据库表快照）。', 'info');
                } else if (recognizedCharacters === 0) {
                    toast(`数据库同步完成：读取到 ${tables.length} 张表，但未识别到角色表或角色行（请检查表头是否包含「姓名/角色名」以及「外貌/性别/简介」等列）。`, 'info');
                } else {
                    const summaryParts = [];
                    if (characterTableCount) summaryParts.push(`识别 ${characterTableCount} 张角色表`);
                    if (stats.charactersCreated) summaryParts.push(`新增角色 ${stats.charactersCreated}`);
                    if (stats.skeletonsCreated) summaryParts.push(`中文骨架 ${stats.skeletonsCreated} 人（可在角色详情一键转译为英文）`);
                    if (stats.charactersUpdated) summaryParts.push(`更新角色 ${stats.charactersUpdated}`);
                    if (stats.duplicatesMerged) summaryParts.push(`合并重复 ${stats.duplicatesMerged}`);
                    if (stats.outfitsCreated) summaryParts.push(`服装 ${stats.outfitsCreated}`);
                    if (stats.scenesCreated) summaryParts.push(`场景 ${stats.scenesCreated}`);
                    if (stats.translated) summaryParts.push(`已转译外貌 ${stats.translated}`);
                    if (!summaryParts.length) summaryParts.push(`角色均已是最新（共 ${recognizedCharacters} 人）`);
                    toast(`数据库同步完成：${summaryParts.join(' · ')}`, 'success');
                }
            }

            // Only lock the card+chat scope after tables were actually read; an empty
            // read usually means the DB plugin / chat is not ready yet, so the next
            // open()/wardrobe visit should retry automatically.
            if (tables.length > 0) {
                this._dbSyncLastScopeKey = scopeKey;
                if (!(this._dbSyncScopeSignatures instanceof Map)) this._dbSyncScopeSignatures = new Map();
                this._dbSyncScopeSignatures.set(scopeKey, tableSignature);
            }
            return {
                ok: true,
                ...stats,
                pendingZhCount: this.getDbSyncPendingZhCharacters().length,
            };
        } finally {
            this.dbSyncBusy = false;
            if (this._dbSyncInFlightPromise === runPromise) {
                this._dbSyncInFlightPromise = null;
            }
        }
        })();
        this._dbSyncInFlightPromise = runPromise;
        return runPromise;
    },

    /**
     * Translates one character's `pendingZhAppearance` into English appearance prompt.
     */
    async translatePendingCharacterAppearance(charIdOrName, { llmOverride = null, returnDetails = false } = {}) {
        const list = Array.isArray(this.characters) ? this.characters : await getCharacters();
        const needle = String(charIdOrName || '').trim();
        const target = list.find((c) => c.id === needle || normNameKey(c.name) === normNameKey(needle));
        if (!target) throw new Error('找不到目标角色。');
        const zhSource = String(target.pendingZhAppearance || target.dbZhAppearance || '').trim();
        if (!zhSource) {
            throw new Error('该角色没有待转译的数据库中文外貌。');
        }
        const style = this.resolveDbSyncStyle();
        const systemPrompt = buildExtractSystemPrompt({ style, types: ['character'] });
        const userPrompt = `请将以下角色的中文描述严格拆分为英文双字段（appearance 为流畅自然的英文头面外貌短语，只写脸型、发型发色、瞳色、眉睫、肤色肤质与资料明确提到的永久标记；body 为流畅自然的英文身材短语，只写体格体型、视觉身高感（禁写 168cm / 55kg 等纯数字）、胸腰臀腿比例与资料明确提到的永久身体标记；严禁混写、中文/下划线/权重语法与服装词，严禁凭空发明资料未提的痣/疤痕/纹身，按系统 JSON Schema 输出 characters 数组，每项含 name、appearance、body）：\n\n1. 姓名：${target.name}\n性别：${target.gender || '未知'}\n中文外貌与身材：${zhSource}\n简介：${target.summary || '无'}`;
        const routeCfg = resolveFeatureAiRoute('extractWardrobe').config;
        const rawReply = typeof llmOverride === 'function'
            ? await llmOverride({ systemPrompt, userPrompt, style, target })
            : await requestAiCompletion({
                systemPrompt,
                userPrompt,
                temperature: 0.35,
                maxTokens: Math.max(8192, Number(routeCfg.maxTokens) || 8192),
                timeoutMs: Math.max(180000, (Number(routeCfg.timeoutSec) || 180) * 1000),
                taskName: '数据库外貌转译',
                featureKey: 'extractWardrobe',
                config: routeCfg,
                quietName: 'Comfy Prompt Studio DB Sync',
                hooks: this.aiHooks?.(),
            });
        const parsedChars = parseDualCharacterReply(rawReply, style);
        const hit = parsedChars.find((x) => x.name === target.name) || parsedChars[0] || null;
        const eng = String(hit?.appearance || '').trim();
        const body = String(hit?.body || '').trim();
        if (!eng && !body) throw new Error('AI 未返回有效的外貌或身材提示词。');
        return returnDetails ? { name: target.name, appearance: eng, body } : (eng || body);
    },

    /**
     * Safely writes a character's English `appearance` back to Shujuku's NPC character tables
     * (`恋爱对象表` / `重要角色表`, skipping `主角信息表` to avoid same-name protagonist duplicates)
     * `外貌提示词` column first. Swallows errors so UI save is never blocked.
     */
    async writeBackCharacterToDatabase(name, { win = globalThis } = {}) {
        try {
            const cleanName = String(name || '').trim();
            if (!cleanName) return { ok: false, reason: 'empty-name' };
            const api = getShujukuApi(win);
            if (!api) return { ok: false, reason: 'no-db-api' };

            const chars = (Array.isArray(this.characters) && (this.characters.length > 0 || this.booted || this.dataReady))
                ? this.characters
                : await getCharacters();
            const cardKey = this.currentStCardKey?.() || '';
            const currentChatKey = getCurrentChatKey(cardKey) || '';
            const rec = findCharByName(chars, cleanName, cardKey, currentChatKey);
            const appText = String(rec?.appearance || '').trim();
            const bodyText = String(rec?.body || '').trim();
            const mergedSingle = [appText, bodyText].filter(Boolean).join(', ');
            if (!rec || (!appText && !bodyText)) return { ok: false, reason: 'no-appearance' };

            const loaded = await loadShujukuTables({ win });
            if (!loaded.ok || !loaded.tables.length) return { ok: false, reason: 'no-tables' };

            // 1) Prefer NPC character info tables carrying an `外貌提示词` / `appearance_prompt` column; never write protagonist sheet
            for (const charTable of loaded.tables) {
                if (!isCharacterInfoTable(charTable) || isProtagonistTable(charTable)) continue;
                const headers = Array.isArray(charTable.headers) ? charTable.headers : [];
                const nameIdx = headers.findIndex((h) => NAME_HEADER_RE.test(String(h || '')));
                const promptIdx = headers.findIndex((h) => IMAGE_PROMPT_HEADER_RE.test(String(h || '')));
                const bodyIdx = headers.findIndex((h) => BODY_PROMPT_HEADER_RE.test(String(h || '')));
                if (nameIdx < 0 || (promptIdx < 0 && bodyIdx < 0)) continue;
                const existingIdx = (charTable.rows || []).findIndex(
                    (row) => normNameKey(String(row?.[nameIdx] || '').trim()) === normNameKey(cleanName),
                );
                if (existingIdx < 0) continue;
                const tableName = charTable.name || charTable.id;
                if (bodyIdx >= 0) {
                    // Dual-column table: write appearance_prompt and body_prompt strictly separately.
                    // Prefer positional api.updateCell(tableName, rowIndex, colName, value); fallback to
                    // single-object api.updateRow({ tableName, rowIndex, data }) signature only when needed.
                    if (typeof api.updateCell === 'function') {
                        if (promptIdx >= 0) await api.updateCell(tableName, existingIdx + 1, headers[promptIdx], appText);
                        await api.updateCell(tableName, existingIdx + 1, headers[bodyIdx], bodyText);
                        return { ok: true, action: 'updated', tableId: charTable.id, tableName, dual: true };
                    }
                    if (typeof api.updateRow === 'function') {
                        const patch = { [headers[bodyIdx]]: bodyText };
                        if (promptIdx >= 0) patch[headers[promptIdx]] = appText;
                        await api.updateRow({ tableName, rowIndex: existingIdx + 1, data: patch });
                        return { ok: true, action: 'updated', tableId: charTable.id, tableName, dual: true };
                    }
                    return { ok: false, reason: 'write-api-unavailable' };
                }
                if (promptIdx < 0) continue;
                // Legacy single 外貌提示词 column NPC table: safely merge appearance + body
                if (typeof api.updateCell === 'function') {
                    await api.updateCell(tableName, existingIdx + 1, headers[promptIdx], mergedSingle || appText);
                    return { ok: true, action: 'updated', tableId: charTable.id, tableName };
                }
                if (typeof api.updateRow === 'function') {
                    await api.updateRow({ tableName, rowIndex: existingIdx + 1, data: { [headers[promptIdx]]: mergedSingle || appText } });
                    return { ok: true, action: 'updated', tableId: charTable.id, tableName };
                }
                return { ok: false, reason: 'write-api-unavailable' };
            }

            return { ok: false, reason: 'no-appearance-column' };
        } catch (error) {
            return { ok: false, reason: error?.message || String(error) };
        }
    },

    saveDbSyncField(key, value) {
        if (key === 'selectedTemplateId') {
            this.dbSyncSelectedTemplateId = String(value || BUILTIN_DB_TEMPLATES[0].id);
            return;
        }
        saveDbSyncSettings({ [key]: value });
        if (this.mounted && !this.root?.hidden && this.uiState?.().activeTab === 'settings') {
            this.renderSettings?.({ preserveScroll: true });
        }
    },

    async handleDbSyncAction(action) {
        const templateId = this.dbSyncSelectedTemplateId || BUILTIN_DB_TEMPLATES[0].id;
        switch (action) {
            case 'dbsync-import-global':
                return importBuiltinDbTemplateToDb(templateId, { setAsGlobalDefault: true, applyToCurrentChat: false });
            case 'dbsync-import-chat':
                return importBuiltinDbTemplateToDb(templateId, { setAsGlobalDefault: true, applyToCurrentChat: true });
            case 'dbsync-download-template':
                return downloadBuiltinDbTemplate(templateId);
            case 'dbsync-run-now':
                return this.runDbAssetSync({ manual: true, translateMissing: false });
            case 'dbsync-translate-pending':
                return this.runDbAssetSync({ manual: true, translateMissing: true });
            default:
                return null;
        }
    },

    /**
     * Called on CHAT_CHANGED / chat_id_changed: resets debounce locks and triggers strict chat-scoped realignment.
     * R6.5: no longer requires prevChatKey; cold start / refresh / blank new chat / cross-card return also clean
     * old-chat `shujuku` characters for the same card (as long as current cardKey + chatId are valid).
     */
    handleDbChatContextChange(previousChatKeyOverride = '') {
        if (!(this._dbChatKeySeen instanceof Map)) this._dbChatKeySeen = new Map();
        if (!(this._autoPurgedTransitions instanceof Set)) this._autoPurgedTransitions = new Set();
        const cc = getCurrentCardAndChat();
        const cardKey = cc.cardKey || this.currentStCardKey?.() || '';
        const currentChatKey = cc.chatKey || getCurrentChatKey(cardKey);
        const prevChatKey = previousChatKeyOverride || this._dbChatKeySeen.get(cardKey) || '';
        if (cardKey) this._dbChatKeySeen.set(cardKey, currentChatKey);
        // Reset debounce lock / last scope lock so next sync does a fresh full read of current tables
        if (this._dbSyncLastScopeKey && this._dbSyncLastScopeKey !== currentChatKey) {
            this._dbSyncLastScopeKey = '';
        }
        this._wardrobeDirty = true;
        const cfg = getDbSyncSettings();
        const sep = String(currentChatKey || '').indexOf('::');
        const keyCard = sep > 0 ? String(currentChatKey).slice(0, sep) : '';
        const hasValidChat = sep > 0 && Boolean(String(currentChatKey).slice(sep + 2).trim());
        if (cardKey && keyCard === cardKey && hasValidChat
            && (cfg.autoPurgeOldChatDbCharacters !== false || cfg.autoPurgeOldChatDbAssets === true)) {
            this.purgeOldChatDbAssetsForNewChat(prevChatKey, currentChatKey).catch(() => {});
        }
    },

    /**
     * Physical cleanup for old-chat DB data:
     *  - `autoPurgeOldChatDbCharacters` (default ON): permanently remove same-card, old-chat `shujuku` characters;
     *  - `autoPurgeOldChatDbAssets` (省空间模式, default OFF): additionally remove old-chat `history` images / disk files.
     * Never touches manual/Tag/worldbook/story characters, other cards' data, or global outfits.
     */
    async purgeOldChatDbAssetsForNewChat(previousChatKey = '', currentChatKey = '', { force = false } = {}) {
        const cfg = getDbSyncSettings();
        const shouldPurgeChars = force || cfg.autoPurgeOldChatDbCharacters !== false || cfg.autoPurgeOldChatDbAssets === true;
        const shouldPurgeImages = force || cfg.autoPurgeOldChatDbAssets === true;
        if (!shouldPurgeChars && !shouldPurgeImages) return { ok: false, skipped: true, purgedCharacters: 0, purgedImages: 0 };
        const cc = getCurrentCardAndChat();
        const curChatKey = currentChatKey || cc.chatKey || '';
        const sep = String(curChatKey).indexOf('::');
        const cardKey = sep > 0 ? String(curChatKey).slice(0, sep) : '';
        const chatId = sep > 0 ? String(curChatKey).slice(sep + 2).trim() : '';
        if (!cardKey || !chatId) return { ok: false, skipped: true, purgedCharacters: 0, purgedImages: 0 };
        if (previousChatKey && previousChatKey === curChatKey) return { ok: false, skipped: true, purgedCharacters: 0, purgedImages: 0 };
        if (!(this._autoPurgedTransitions instanceof Set)) this._autoPurgedTransitions = new Set();
        const transKey = `${previousChatKey || '*'}->${curChatKey}`;
        if (this._autoPurgedTransitions.has(transKey)) return { ok: true, deduped: true, purgedCharacters: 0, purgedImages: 0 };
        this._autoPurgedTransitions.add(transKey);

        let purgedCharacters = 0;
        if (shouldPurgeChars) {
            await runWithCharacterWriteLock(this, async () => {
                const chars = await getCharacters().catch(() => []);
                const deletedIds = new Set();
                for (const c of chars || []) {
                    if (!c || c.sourceType !== 'shujuku') continue;
                    const cCard = characterBoundCardKey(c) || String(c.boundCardKey || '');
                    if (cCard !== cardKey) continue; // never touch other card
                    if (String(c.sourceChatKey || '') === curChatKey) continue;
                    await deleteCharacter(c.id).catch(() => {});
                    deletedIds.add(String(c.id));
                    purgedCharacters += 1;
                }
                if (deletedIds.size > 0) {
                    if (this.selectedCharacterIds instanceof Set) {
                        for (const id of deletedIds) this.selectedCharacterIds.delete(id);
                    }
                    const activeId = this.uiState?.().activeCharacterId;
                    if (activeId && deletedIds.has(String(activeId))) {
                        this.saveUi?.({ activeCharacterId: '' });
                    }
                    this._wardrobeDirty = true;
                }
            });
        }

        let purgedImages = 0;
        if (shouldPurgeImages) {
            const hist = await getHistory().catch(() => []);
            const diskPaths = new Set();
            for (const r of hist || []) {
                const rChat = String(r?.sourceChatKey || '');
                if (!rChat || rChat === curChatKey) continue;
                const rCard = String(r?.sourceCardKey || '') || rChat.split('::')[0];
                if (rCard !== cardKey) continue;
                for (const im of (r.images || [])) {
                    if (im?.diskPath) diskPaths.add(String(im.diskPath));
                }
                await deleteHistory(String(r.id)).catch(() => {});
                purgedImages += 1;
            }
            for (const dp of diskPaths) {
                await deleteImageFromSillyTavernDisk(dp).catch(() => {});
            }
        }
        if (purgedCharacters === 0 && purgedImages === 0) {
            return { ok: true, purgedCharacters: 0, purgedImages: 0 };
        }
        await this.reloadWardrobeData?.().catch(() => {});
        await this.refreshHistoryCache?.().catch(() => {});
        this._wardrobeDirty = true;
        if (this.mounted && !this.root?.hidden && this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
        if (purgedImages > 0) {
            try { toast(`省空间模式：已自动清理同卡旧对话的数据库角色 ${purgedCharacters} 个与历史图片 ${purgedImages} 张。`, 'info'); } catch (_) {}
        } else if (purgedCharacters > 0) {
            try { toast(`已自动清理同卡旧对话表格人物 ${purgedCharacters} 个。`, 'info'); } catch (_) {}
        }
        return { ok: true, purgedCharacters, purgedImages };
    },


    dbSyncSettingsSectionHtml() {
        const cfg = getDbSyncSettings();
        const busy = Boolean(this.dbSyncBusy);
        const dbApi = getShujukuApi(globalThis);
        const pendingCount = this.getDbSyncPendingZhCharacters().length;
        const selectedTplId = this.dbSyncSelectedTemplateId || BUILTIN_DB_TEMPLATES[0].id;
        const tplOptions = BUILTIN_DB_TEMPLATES.map((t) => (
            `<option value="${htmlValue(t.id)}" ${selectedTplId === t.id ? 'selected' : ''}>${htmlValue(t.label)}</option>`
        )).join('');
        const styleOptions = DBSYNC_STYLE_OPTIONS.map((item) => (
            `<option value="${htmlValue(item.id)}" ${cfg.style === item.id ? 'selected' : ''}>${htmlValue(item.label)}</option>`
        )).join('');
        const statusBadge = this.dbSyncStatusBadgeText();

        return this.settingsSection(
            'db-asset-sync',
            '数据库外貌直读同步与内置模板',
            '与「龙血玄黄·数据库（shujuku）」深度联动：零独立资产表，直接 0 AI 读取人物主表「外貌提示词」列（同步人物外貌与身材，服装/场景由工作台按需管理，兼容旧存档绘图资产表）；第三方纯中文模板自动建骨架卡并支持按需转译，严格保护已有 LoRA 与封面。',
            `
            <div class="cps-field">
                <label for="cps-dbsync-tpl">内置外貌直读联运数据库模板</label>
                <select id="cps-dbsync-tpl" class="cps-input cps-select" data-dbsync-bind="selectedTemplateId">${tplOptions}</select>
                <div class="cps-btn-row cps-btn-row-wrap" style="margin-top:8px;">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="dbsync-import-global"><i class="fa-solid fa-bolt" aria-hidden="true"></i>一键导入并设为默认模板</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="dbsync-import-chat"><i class="fa-solid fa-thumbtack" aria-hidden="true"></i>同时应用到当前聊天</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="dbsync-download-template"><i class="fa-solid fa-download" aria-hidden="true"></i>下载模板 JSON</button>
                </div>
            </div>
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-dbsync-enabled" data-dbsync-bind="enabled" ${cfg.enabled ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>启用数据库更新自动同步（0 AI 耗费）</b>
                    <span class="cps-meta">监听数据库填表与切卡事件，实时直读人物主表「外貌提示词」列与中文角色骨架。</span>
                </div>
            </div>
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-dbsync-auto-translate" data-dbsync-bind="autoTranslateZh" ${cfg.autoTranslateZh ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>第三方无英文列模板自动后台转译（消耗 AI，默认关闭）</b>
                    <span class="cps-meta">关闭时仅建中文骨架卡，可随时在下方或角色编辑弹窗手动一键生成英文外貌词。</span>
                </div>
            </div>
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-dbsync-auto-purge-chars" data-dbsync-bind="autoPurgeOldChatDbCharacters" ${cfg.autoPurgeOldChatDbCharacters !== false ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>开启新对话时默认不保留同卡旧对话的表格人物（自动清理）</b>
                    <span class="cps-meta">默认开启。每次在该角色卡开启新对话或切到其他存档时，自动清理同卡旧对话同步的 shujuku 表格人物，防止重开/删档后人物库堆积同名重复角色（手工/Tag/世界书角色与其他角色卡不受影响；若需在「全部」视图同时保留同卡多存档人物，关闭此项即可）。</span>
                </div>
            </div>
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-dbsync-auto-purge" data-dbsync-bind="autoPurgeOldChatDbAssets" ${cfg.autoPurgeOldChatDbAssets ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>同时自动删除同卡旧对话的历史图片（省空间模式）</b>
                    <span class="cps-meta">默认关闭。开启后，在切换/新开同卡对话时连同旧对话的历史图片与磁盘图一并永久删除。</span>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field cps-field-note">
                    <label>兼容同步服装词</label>
                    <label class="cps-check"><input type="checkbox" data-dbsync-bind="syncOutfits" ${cfg.syncOutfits ? 'checked' : ''}><span>兼容在场角色表穿搭词与旧版资产表服装</span></label>
                </div>
                <div class="cps-field cps-field-note">
                    <label>兼容同步场景词</label>
                    <label class="cps-check"><input type="checkbox" data-dbsync-bind="syncScenes" ${cfg.syncScenes ? 'checked' : ''}><span>兼容地图点场景词与旧版资产表场景</span></label>
                </div>
                <div class="cps-field cps-field-note">
                    <label>手修外貌回写数据库</label>
                    <label class="cps-check"><input type="checkbox" data-dbsync-bind="writeBackToDb" ${cfg.writeBackToDb ? 'checked' : ''}><span>保存角色外貌时反哺写入人物主表「外貌提示词」列</span></label>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-2">
                <div class="cps-field">
                    <label for="cps-dbsync-style">新增/转译提示词风格</label>
                    <select id="cps-dbsync-style" class="cps-input cps-select" data-dbsync-bind="style">${styleOptions}</select>
                </div>
                <div class="cps-field cps-field-note">
                    <label>当前联动状态</label>
                    <span class="cps-meta" id="cps-dbsync-status-line">${htmlValue(statusBadge)} · 待转译中文外貌角色：<b>${pendingCount}</b> 人</span>
                </div>
            </div>
            <div class="cps-form-actions cps-form-actions-left">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="dbsync-run-now" ${busy ? 'disabled' : ''}><i class="fa-solid fa-rotate" aria-hidden="true"></i>${busy ? '同步中…' : '立即同步数据库（0 AI）'}</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="dbsync-translate-pending" ${busy || !pendingCount ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>手动生成待转译外貌词（${pendingCount} 人）</button>
            </div>`,
        );
    },
};
