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
    DRAW_ASSET_TABLE_RE,
    NAME_HEADER_RE,
    IMAGE_PROMPT_HEADER_RE,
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
} from './wardrobe.js';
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
        const groupKey = `${cardKey}::${nameKey}`;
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

function findCharByName(list, name, cardKey) {
    const needle = normNameKey(name);
    if (!needle) return null;
    const isTagChar = (c) => String(c?.sourceType || '') === 'tag';
    if (cardKey) {
        const hit = list.find((c) => c?.boundCardKey === cardKey && collectNameKeys(c).has(needle));
        if (hit) return hit;
    }
    // 2) Unbound non-Tag characters first, then unbound global Tag characters, then other cards.
    const unboundNonTag = list.find((c) => !c?.boundCardKey && !isTagChar(c) && collectNameKeys(c).has(needle));
    if (unboundNonTag) return unboundNonTag;
    const unboundTag = list.find((c) => !c?.boundCardKey && isTagChar(c) && collectNameKeys(c).has(needle));
    if (unboundTag) return unboundTag;
    return list.find((c) => collectNameKeys(c).has(needle)) || null;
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
                    this.scheduleDbAssetSync();
                };
                const onAppReady = () => {
                    this.ensureDbSyncApiSubscription();
                    this.scheduleDbAssetSync();
                };
                eventSource.on(chatEvt, onChatChanged);
                this._dbSyncChatListeners.push([chatEvt, onChatChanged]);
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
            this.dbSyncHasDirectAppearanceCol = Boolean(extracted.hasDirectAppearanceCol);
            this.dbSyncHasDrawAssetTable = Boolean(extracted.hasDrawAssetTable);
            const characterTableCount = (tables || []).filter((t) => isCharacterInfoTable(t)).length;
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
            };

            await runWithCharacterWriteLock(this, async () => {
                chars = await getCharacters();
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

            // 1) 0-AI Direct Characters (from 绘图资产表 & English 绘图提示词 columns)
            for (const item of extracted.directCharacters) {
                if (targetFilter && !targetFilter.has(normNameKey(item.name))) continue;
                const zhRefCombined = [item.zhAppearance, item.nsfwBody].filter(Boolean).join('；');
                const existing = findCharByName(chars, item.name, cardKey);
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
                    const changed = nextAppearance !== existing.appearance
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
                            pendingZhAppearance: mergedZh.pendingZhAppearance,
                            pendingZhClothing: existing.pendingZhClothing || item.zhClothing || '',
                            dbZhAppearance: mergedZh.dbZhAppearance,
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
                        pendingZhAppearance: '',
                        pendingZhClothing: item.zhClothing || '',
                        dbZhAppearance: zhRefCombined,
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
                const existing = findCharByName(chars, sk.name, cardKey);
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

            // 3) 0-AI Direct Outfits (Thin Table Current State + Permanent Comfy Outfit History)
            if (cfg.syncOutfits) {
                const prefs = getExtractPrefs();
                for (const item of extracted.directOutfits) {
                    const ownerChar = item.characterName ? findCharByName(chars, item.characterName, cardKey) : null;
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

            // Refresh in-memory lists before optional AI translation
            await this.reloadWardrobeData?.().catch(() => {});
            await this.reloadComboPresets?.().catch(() => {});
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
                    const userPrompt = `请将以下角色的中文外貌与身材描述转换为英文绘图外貌提示词（只提取客观视觉外貌，严禁混入服装，严格按系统 JSON Schema 输出 characters 数组）：\n\n${rowsText}`;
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
                    const parsed = parseExtractionResponse(rawReply, { style: resolvedStyle, types: ['character'] });
                    const parsedChars = Array.isArray(parsed?.characters) ? parsed.characters : [];
                    await runWithCharacterWriteLock(this, async () => {
                        chars = await getCharacters();
                        for (const pChar of parsedChars) {
                            const engAppearance = String(pChar?.appearance || '').trim();
                            if (!engAppearance) continue;
                            const match = findCharByName(chars, pChar.name, cardKey);
                            if (!match || String(match.appearance || '').trim()) continue;
                            const updated = normalizeCharacter({
                                ...match,
                                style: resolvedStyle,
                                appearance: engAppearance,
                                pendingZhAppearance: '',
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
                            stats.translated += 1;
                        }
                        await this.reloadWardrobeData?.().catch(() => {});
                    });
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
    async translatePendingCharacterAppearance(charIdOrName, { llmOverride = null } = {}) {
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
        const userPrompt = `请将以下角色的中文外貌与身材描述转换为英文绘图外貌提示词（严禁混入服装，严格按系统 JSON Schema 输出 characters 数组）：\n\n1. 姓名：${target.name}\n性别：${target.gender || '未知'}\n中文外貌与身材：${zhSource}\n简介：${target.summary || '无'}`;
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
        const parsed = parseExtractionResponse(rawReply, { style, types: ['character'] });
        const eng = String(parsed?.characters?.[0]?.appearance || '').trim();
        if (!eng) throw new Error('AI 未返回有效的外貌提示词。');
        return eng;
    },

    /**
     * Safely writes a character's English `appearance` back to Shujuku's character table
     * (`主角信息表` / `恋爱对象表` / `重要角色表`) `外貌提示词` column first, falling back to
     * legacy `绘图资产表` if present. Swallows errors so UI save is never blocked.
     */
    async writeBackCharacterToDatabase(name, { win = globalThis } = {}) {
        try {
            const cleanName = String(name || '').trim();
            if (!cleanName) return { ok: false, reason: 'empty-name' };
            const api = getShujukuApi(win);
            if (!api) return { ok: false, reason: 'no-db-api' };

            const chars = await getCharacters();
            const cardKey = this.currentStCardKey?.() || '';
            const rec = findCharByName(chars, cleanName, cardKey);
            const promptText = String(rec?.appearance || '').trim();
            if (!rec || !promptText) return { ok: false, reason: 'no-appearance' };

            const loaded = await loadShujukuTables({ win });
            if (!loaded.ok || !loaded.tables.length) return { ok: false, reason: 'no-tables' };

            // 1) Prefer character info tables carrying an `外貌提示词` / `appearance_prompt` column
            for (const charTable of loaded.tables) {
                if (!isCharacterInfoTable(charTable)) continue;
                const headers = Array.isArray(charTable.headers) ? charTable.headers : [];
                const nameIdx = headers.findIndex((h) => NAME_HEADER_RE.test(String(h || '')));
                const promptIdx = headers.findIndex((h) => IMAGE_PROMPT_HEADER_RE.test(String(h || '')));
                if (nameIdx < 0 || promptIdx < 0) continue;
                const existingIdx = (charTable.rows || []).findIndex(
                    (row) => normNameKey(String(row?.[nameIdx] || '').trim()) === normNameKey(cleanName),
                );
                if (existingIdx < 0) continue;
                const tableName = charTable.name || charTable.id;
                if (typeof api.updateCell === 'function') {
                    await api.updateCell(tableName, existingIdx + 1, headers[promptIdx], promptText);
                    return { ok: true, action: 'updated', tableId: charTable.id, tableName };
                }
                if (typeof api.updateRow === 'function') {
                    await api.updateRow(tableName, existingIdx + 1, { [headers[promptIdx]]: promptText });
                    return { ok: true, action: 'updated', tableId: charTable.id, tableName };
                }
                return { ok: false, reason: 'write-api-unavailable' };
            }

            // 2) Backward-compatible fallback: legacy `绘图资产表`
            const drawTable = loaded.tables.find((t) => DRAW_ASSET_TABLE_RE.test(String(t.name || '')) || DRAW_ASSET_TABLE_RE.test(String(t.id || '')));
            if (drawTable) {
                const headers = drawTable.headers || [];
                const typeIdx = headers.findIndex((h) => ASSET_TYPE_HEADER_RE.test(String(h)));
                const nameIdx = headers.findIndex((h) => NAME_HEADER_RE.test(String(h)));
                const ownerIdx = headers.findIndex((h) => ASSET_OWNER_HEADER_RE.test(String(h)));
                const promptIdx = headers.findIndex((h) => IMAGE_PROMPT_HEADER_RE.test(String(h)));
                const noteIdx = headers.findIndex((h) => ASSET_NOTE_HEADER_RE.test(String(h)));
                if (nameIdx < 0 || promptIdx < 0) return { ok: false, reason: 'missing-columns' };

                const tableName = drawTable.name || drawTable.id;
                const existingIdx = (drawTable.rows || []).findIndex((row) => {
                    const rowType = typeIdx >= 0 ? String(row[typeIdx] || '').trim() : '角色';
                    const rowName = String(row[nameIdx] || '').trim();
                    return (typeIdx < 0 || rowType.includes('角色') || rowType.toLowerCase() === 'character')
                        && normNameKey(rowName) === normNameKey(cleanName);
                });

                if (existingIdx >= 0) {
                    if (typeof api.updateCell === 'function') {
                        await api.updateCell(tableName, existingIdx + 1, headers[promptIdx], promptText);
                        return { ok: true, action: 'updated', tableId: drawTable.id };
                    }
                    if (typeof api.updateRow === 'function') {
                        await api.updateRow(tableName, existingIdx + 1, { [headers[promptIdx]]: promptText });
                        return { ok: true, action: 'updated', tableId: drawTable.id };
                    }
                } else if (typeof api.insertRow === 'function') {
                    const rowObj = {};
                    if (typeIdx >= 0 && headers[typeIdx]) rowObj[headers[typeIdx]] = '角色';
                    if (headers[nameIdx]) rowObj[headers[nameIdx]] = rec.name;
                    if (ownerIdx >= 0 && headers[ownerIdx]) rowObj[headers[ownerIdx]] = rec.name;
                    if (headers[promptIdx]) rowObj[headers[promptIdx]] = promptText;
                    if (noteIdx >= 0 && headers[noteIdx]) rowObj[headers[noteIdx]] = rec.summary || 'ComfyUI 回写';
                    await api.insertRow(tableName, rowObj);
                    return { ok: true, action: 'inserted', tableId: drawTable.id };
                }
                return { ok: false, reason: 'write-api-unavailable' };
            }

            return { ok: false, reason: 'no-draw-asset-table' };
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
        const statusBadge = dbApi
            ? (this.dbSyncHasDirectAppearanceCol
                ? '已连接数据库 · 已检测到人物主表「外貌提示词」列（0 AI 直通）'
                : (this.dbSyncHasDrawAssetTable
                    ? '已连接数据库 · 兼容旧版「绘图资产表」（0 AI 直通）'
                    : '已连接数据库 · 第三方中文模板模式（0 AI 中文骨架兜底）'))
            : '未检测到数据库插件（可先下载或安装龙血玄黄·数据库）';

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
