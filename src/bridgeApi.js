/**
 * Cross-extension Bridge API for st-comfy-prompt-studio (apiVersion: 1).
 *
 * Designed for companion SillyTavern extensions (e.g. unified statusbar /
 * sese-phone) to interoperate with Comfy Prompt Studio safely:
 *  - Silent headless operation: auto-calls `await app.boot()`, never mounts or
 *    opens the workbench UI, never triggers confirmation dialogs or toasts.
 *  - Zero-overwrite protection: never clobbers user-configured `boundLoras`,
 *    existing covers (`coverBlob` / `previewBlob`), custom aliases, or
 *    hand-tuned character appearances unless explicitly opted in.
 *  - Isolated generation: external `generate()` calls never overwrite the main
 *    workbench preview, `lastSeed`, `pendingClassifyCharacterIds`, or
 *    `activeProfileId`.
 */
import {
    getSettings,
    getProfiles,
    getApiProfiles,
    getActiveApiProfile,
    getWorkflows,
    getAutoCoverConfig,
    getChatIllustrationSettings,
    saveChatIllustrationSettings,
    getDbSyncSettings,
    saveDbSyncSettings,
    getDynamicStateSettings,
    saveDynamicStateSettings,
    getActiveWorldWorkspace,
    getExtractPrefs,
    setActiveProfile,
    setUiState,
    normalizeSeedMode,
    resolveProfileIdForTask,
    makeId,
} from './profileManager.js';
import { TASK_PRIORITY } from './comfyApi.js';
import { getCurrentChatKey } from './chatScope.js';
import { cleanExternalComfyPrompt, isExternalStatusbarOrPhoneSource } from './promptCleaner.js';
import {
    getCharacters,
    saveCharacter,
    getOutfits,
    saveOutfit,
    getOutfitCombos,
    saveOutfitCombo,
    normalizeOutfitCombo,
    getScenePresets,
    saveScenePreset,
    normalizeScenePreset,
    getPosePresets,
    savePosePreset,
    normalizePosePreset,
    addHistory,
    getHistory,
    getHistoryPage,
    getHistoryById,
    deleteHistory,
} from './db.js';
import { resolveImageBlob, deleteImageFromSillyTavernDisk } from './diskStorage.js';
import {
    normalizeCharacter,
    composeCharacterVisualPrompt,
    normalizeCharacterRace,
    inferCharacterRace,
    normalizeOutfit,
    OUTFIT_PART_IDS,
    classifyOutfitPart,
} from './wardrobe.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import {
    inferSceneCategory,
    inferPoseCategory,
    inferPoseActorScope,
    POSE_CATEGORY_DEFS,
    getExtractStyle,
    MOSS_EXTRACTION_RULES,
} from './extractPrompts.js';
import { mergeDbZhAppearance, runWithCharacterWriteLock } from './dbAssetSync.js';
import {
    DIRECTOR_TWEAKS,
    normalizeDirectorStyle,
} from './directorEngine.js';
import {
    evaluatePresetDuplicate,
    DEFAULT_DEDUP_SWITCHES,
} from './dedupEngine.js';
import { createImageThumbnail } from './uiKit.js';

export const BRIDGE_API_VERSION = 1;
const VALID_STYLES = new Set(['moss', 'tag', 'anima', 'nai']);
const VALID_POSE_CATEGORY_IDS = new Set(POSE_CATEGORY_DEFS.map((item) => item.id));

function maskSecretKey(rawKey) {
    const key = String(rawKey || '').trim();
    if (!key) return '';
    if (key.length <= 8) return '****';
    return `${key.slice(0, 4)}****${key.slice(-4)}`;
}

function resolveBridgePoseCategoryAndScope({ name = '', prompt = '', aliases = [], category = '', actorScope = '' } = {}) {
    const rawCat = String(category || '').trim();
    const rawCatLower = rawCat.toLowerCase();
    const explicitScope = String(actorScope || '').trim().toLowerCase();
    let normalizedCategory = '';
    let inferredScopeFromCat = '';

    if (rawCatLower) {
        if (/(?:duo|multi|pair|couple|group|双人|多人|情侣|群体)/.test(rawCatLower)) {
            inferredScopeFromCat = 'multi';
        }
        if (VALID_POSE_CATEGORY_IDS.has(rawCatLower)) {
            normalizedCategory = rawCatLower;
        } else if (/(?:nsfw|erotic|adult|sex|r18|18\+|hentai|lewd|侍奉|色情|成人|工口|性爱|体位)/.test(rawCatLower)) {
            normalizedCategory = 'nsfw';
        } else if (/(?:duo|multi|pair|couple|group|双人|多人|情侣)/.test(rawCatLower)) {
            normalizedCategory = 'duo';
        } else if (/(?:intimate|romance|romantic|affection|hug|kiss|亲密|互动|恋爱)/.test(rawCatLower)) {
            normalizedCategory = 'intimate';
        } else if (/(?:expression|expr|face|emotion|表情|神态)/.test(rawCatLower)) {
            normalizedCategory = 'expression';
        } else if (/(?:daily|pose|posture|casual|combat|action|dynamic|sport|日常|姿势|战斗|动态)/.test(rawCatLower)) {
            normalizedCategory = 'daily';
        }
    }

    if (!normalizedCategory || !VALID_POSE_CATEGORY_IDS.has(normalizedCategory)) {
        const guessed = inferPoseCategory({ name, prompt, aliases });
        normalizedCategory = VALID_POSE_CATEGORY_IDS.has(guessed) ? guessed : 'other';
    }

    const finalActorScope = (explicitScope === 'solo' || explicitScope === 'multi')
        ? explicitScope
        : (inferredScopeFromCat || inferPoseActorScope({ name, prompt, category: normalizedCategory, aliases }));

    return {
        category: normalizedCategory,
        actorScope: finalActorScope === 'multi' ? 'multi' : 'solo',
    };
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                     */
/* -------------------------------------------------------------------------- */

function dispatchWindowEvent(name, detail) {
    try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent(name, { detail }));
        }
    } catch {
        // Event dispatch must never break bridge operations.
    }
}

export async function blobToDataUrl(blob) {
    if (!blob) return '';
    if (typeof FileReader !== 'undefined') {
        try {
            return await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
                reader.readAsDataURL(blob);
            });
        } catch {
            // Fall through to arrayBuffer fallback.
        }
    }
    if (typeof blob.arrayBuffer === 'function') {
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        const mime = blob.type || 'image/png';
        if (typeof Buffer !== 'undefined') {
            return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
        }
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
        if (typeof btoa === 'function') {
            return `data:${mime};base64,${btoa(binary)}`;
        }
    }
    return '';
}

export function dataUrlToBlob(dataUrl) {
    const raw = String(dataUrl || '').trim();
    if (!raw) return null;
    const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/is.exec(raw);
    if (!match) return null;
    const mime = (match[1] || 'image/png').trim();
    const isBase64 = Boolean(match[2]);
    const payload = match[3] || '';
    try {
        if (isBase64) {
            if (typeof Buffer !== 'undefined') {
                const buf = Buffer.from(payload, 'base64');
                return new Blob([buf], { type: mime });
            }
            if (typeof atob === 'function') {
                const binary = atob(payload);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
                return new Blob([bytes], { type: mime });
            }
        }
        return new Blob([decodeURIComponent(payload)], { type: mime });
    } catch {
        return null;
    }
}

function normKey(value) {
    return String(value || '').trim().replace(/^@+/, '').toLowerCase();
}

function collectNameKeys(record) {
    const keys = new Set();
    const n = normKey(record?.name);
    if (n) keys.add(n);
    for (const alias of record?.aliases || []) {
        const a = normKey(alias);
        if (a) keys.add(a);
    }
    return keys;
}

function findCharacterRecord(characters, name, cardKey, { cardOnly = false, currentChatKey } = {}) {
    const needle = normKey(name);
    if (!needle) return null;
    const list = Array.isArray(characters) ? characters : [];
    const ck = (currentChatKey !== undefined && currentChatKey !== null && currentChatKey !== '')
        ? String(currentChatKey)
        : (getCurrentChatKey(cardKey || undefined) || '');
    // Prefer current-chat records: shujuku characters from other conversations must not be read by interop.
    const chatScopeOk = (c) => !ck || c?.sourceType !== 'shujuku' || String(c?.sourceChatKey || '') === ck;
    // 1. Bound to current card + current chat scope + name/alias match
    if (cardKey) {
        const cardHit = list.find((c) => c?.boundCardKey === cardKey && chatScopeOk(c) && collectNameKeys(c).has(needle));
        if (cardHit) return cardHit;
    }
    // 2. Unbound global character + name/alias match (includes global Tag characters)
    const unboundHit = list.find((c) => !c?.boundCardKey && chatScopeOk(c) && collectNameKeys(c).has(needle));
    if (unboundHit) return unboundHit;
    // 3. Any card fallback (unless cardOnly)
    if (!cardOnly) {
        return list.find((c) => chatScopeOk(c) && collectNameKeys(c).has(needle)) || null;
    }
    return null;
}

function findPresetByNameOrAlias(list, name, aliases = []) {
    const needles = new Set([normKey(name), ...(aliases || []).map(normKey)].filter(Boolean));
    if (!needles.size) return null;
    for (const item of list || []) {
        const keys = collectNameKeys(item);
        for (const needle of needles) {
            if (keys.has(needle)) return item;
        }
    }
    return null;
}

/**
 * Resolves an external preset ref ({ kind, id?, name?, alias? }) into a full
 * internal ref. When a companion extension only knows the display name/alias,
 * the matching in-memory preset record is looked up by kind so the ref is not
 * silently skipped by the generation / ingestion pipelines.
 */
function resolvePresetRefWithId(app, ref) {
    if (!ref || typeof ref !== 'object') return null;
    const kind = String(ref.kind || '').trim();
    if (!kind) return null;
    const name = String(ref.name || '').trim();
    const alias = String(ref.alias || '').trim();
    let id = String(ref.id || '').trim();
    if (!id) {
        const needle = name || alias;
        if (!needle) return null;
        let hit = null;
        if (kind === 'character') {
            const cardKey = app?.currentStCardKey?.() || '';
            hit = findCharacterRecord(app?.characters || [], needle, cardKey, { cardOnly: false });
            if (!hit && alias && alias !== needle) {
                hit = findCharacterRecord(app?.characters || [], alias, cardKey, { cardOnly: false });
            }
        } else {
            const lists = {
                outfit: app?.outfits || [],
                outfit_combo: app?.outfitCombos || [],
                pose: app?.posePresets || [],
                scene: app?.scenePresets || [],
                full_combo: app?.fullCombos || [],
            };
            const list = lists[kind] || [];
            hit = findPresetByNameOrAlias(list, needle, alias ? [alias] : []);
        }
        if (hit?.id) id = String(hit.id);
    }
    if (!id) return null;
    const resolvedName = name || alias || String(app?.characters?.find?.((c) => String(c?.id) === id)?.name || '');
    return {
        kind,
        id,
        name: resolvedName,
        alias: alias || resolvedName,
    };
}

function hasCoverBlob(rec) {
    return Boolean(rec && (rec.coverBlob || rec.coverThumbBlob || rec.previewBlob || rec.previewThumbBlob));
}

function upsertInMemoryRecord(list, record) {
    const arr = Array.isArray(list) ? list : [];
    if (!record || !record.id) return arr;
    const idStr = String(record.id);
    const idx = arr.findIndex((item) => String(item?.id || '') === idStr);
    if (idx >= 0) {
        arr[idx] = record;
    } else {
        arr.push(record);
    }
    return arr;
}

function safeRefreshWardrobe(app, detail) {
    try {
        app.invalidateAtIndex?.();
        const canRenderWardrobe = Boolean(
            app.mounted
            && !app.root?.hidden
            && app.uiState?.().activeTab === 'wardrobe'
            && (typeof document === 'undefined' || !document.querySelector('.cps-dialog-overlay')),
        );
        if (canRenderWardrobe) {
            app.renderWardrobe?.();
        }
    } catch {
        // Never disrupt foreground UI.
    }
    dispatchWindowEvent('cps:presets-changed', detail);
}

/* -------------------------------------------------------------------------- */
/* Bridge factory                                                              */
/* -------------------------------------------------------------------------- */

export function createBridgeApi({ getApp, ensureApp, version = '2.5.0' } = {}) {
    async function ensureDataReady() {
        const app = (typeof ensureApp === 'function' ? ensureApp() : null)
            || (typeof getApp === 'function' ? getApp() : null);
        if (!app) throw new Error('ComfyPromptStudio instance is unavailable.');
        if (app.booted || app.dataReady) return app;
        if (typeof app.ensureDataReady === 'function') {
            await app.ensureDataReady();
        } else if (typeof app.boot === 'function') {
            await app.boot();
        }
        return app;
    }

    async function readyApp() {
        const app = (typeof ensureApp === 'function' ? ensureApp() : null)
            || (typeof getApp === 'function' ? getApp() : null);
        if (!app) throw new Error('ComfyPromptStudio instance is unavailable.');
        if (typeof app.boot === 'function') {
            await app.boot();
        }
        return app;
    }

    function resolveCharacterIdsByNames(app, names = []) {
        const list = Array.isArray(names) ? names : [];
        const cardKey = app.currentStCardKey?.() || '';
        const chars = Array.isArray(app.characters) ? app.characters : [];
        const ids = [];
        const seen = new Set();
        for (const rawName of list) {
            const match = findCharacterRecord(chars, rawName, cardKey, { cardOnly: false });
            if (match && !seen.has(match.id)) {
                seen.add(match.id);
                ids.push(match.id);
            }
        }
        return ids;
    }

    function peekApp() {
        return (typeof getApp === 'function' ? getApp() : null) || null;
    }

    const _galleryInFlight = new Map();

    async function formatGalleryRecordLite(rec) {
        const firstImg = rec?.images?.[0] || null;
        let thumbDataUrl = '';
        if (firstImg?.thumbBlob instanceof Blob) {
            thumbDataUrl = await blobToDataUrl(firstImg.thumbBlob).catch(() => '');
        } else if (firstImg?.diskPath) {
            thumbDataUrl = String(firstImg.diskPath);
        } else if (firstImg?.blob instanceof Blob && firstImg.blob.size <= 65536) {
            thumbDataUrl = await blobToDataUrl(firstImg.blob).catch(() => '');
        } else if (firstImg) {
            // Disk-only storage mode: resolve the on-disk blob when no in-memory thumb/blob exists
            const diskBlob = await resolveImageBlob(firstImg).catch(() => null);
            if (diskBlob) thumbDataUrl = await blobToDataUrl(diskBlob).catch(() => '');
        }
        return {
            historyId: String(rec?.id || ''),
            createdAt: Number(rec?.createdAt || 0),
            seed: Number(rec?.seed ?? -1),
            width: Number(rec?.gen?.width || 0),
            height: Number(rec?.gen?.height || 0),
            positive: String(rec?.positive || ''),
            negative: String(rec?.negative || ''),
            source: String(rec?.source || ''),
            taskType: String(rec?.taskType || ''),
            diskPath: String(firstImg?.diskPath || ''),
            hasFullImage: Boolean(firstImg?.blob || firstImg?.diskPath),
            thumbDataUrl,
        };
    }

    function buildStatusSnapshot(app) {
        const settings = getSettings();
        const profilesObj = getProfiles();
        const active = app?.currentProfile?.() || profilesObj?.[settings?.activeProfileId] || Object.values(profilesObj)[0] || null;
        const profiles = Object.values(profilesObj).map((p) => ({
            id: p.id,
            name: p.name,
            width: Number(p.gen?.width || 0),
            height: Number(p.gen?.height || 0),
        }));
        const workflows = getWorkflows?.() || {};
        const url = String(settings?.connection?.apiUrl || settings?.connection?.url || '').trim();
        const hasWorkflow = Boolean(active?.workflowId && workflows[active.workflowId]);
        const configured = Boolean(url && hasWorkflow);
        const connected = Boolean(url && !app?.connectionError && (app?.cacheIsFresh?.() || hasWorkflow));
        const queueStats = app?.queue?.stats?.() || { active: 0, pending: 0, total: 0 };
        const style = typeof app?.directorStyle === 'function' ? app.directorStyle() : String(settings?.ui?.directorStyle || 'moss');
        const charList = Array.isArray(app?.characters) ? app.characters : [];
        const characters = Array.from(new Set(
            charList.map((c) => String(c?.name || '').trim()).filter(Boolean),
        ));
        const dbSyncCfg = getDbSyncSettings();
        const pendingZhCount = typeof app?.getDbSyncPendingZhCharacters === 'function'
            ? app.getDbSyncPendingZhCharacters().length
            : charList.filter((c) => c && !String(c.appearance || '').trim() && String(c.pendingZhAppearance || '').trim()).length;
        const ui = settings?.ui || {};
        const theme = String(ui.theme || 'dark').trim().toLowerCase() === 'light' ? 'light' : 'dark';
        const seedMode = normalizeSeedMode(ui.seedMode, Boolean(ui.lockLastSeed));
        const fixedSeed = String(ui.fixedSeed ?? '').trim();
        const lastSeed = ui.lastSeed !== undefined && ui.lastSeed !== null && String(ui.lastSeed).trim() !== ''
            ? Number(ui.lastSeed)
            : null;
        const chatIllustrationEnabled = Boolean(getChatIllustrationSettings().enabled);
        const dbSyncEnabled = Boolean(dbSyncCfg.enabled);
        const dynamicStateOverlayEnabled = Boolean(getDynamicStateSettings().enabled);
        const activeWorkflow = active?.workflowId ? workflows[active.workflowId] : null;
        const activeWorkflowRaw = String(activeWorkflow?.rawJson || '');
        const hasRefImageWorkflow = /%(ref_image|reference_image|ipa_image|face_image)%/i.test(activeWorkflowRaw);
        const faceIdConfigured = Boolean(
            hasRefImageWorkflow
            || charList.some((c) => Boolean(c?.refImageBlob || c?.refImageThumbBlob)),
        );
        const ws = getActiveWorldWorkspace?.() || null;
        const activeWorkspace = ws
            ? { id: String(ws.id || ''), name: String(ws.name || ''), worldTheme: String(ws.worldTheme || 'other') }
            : null;
        const counts = {
            characters: charList.length,
            outfits: Array.isArray(app?.outfits) ? app.outfits.length : 0,
            outfitCombos: Array.isArray(app?.outfitCombos) ? app.outfitCombos.length : 0,
            poses: Array.isArray(app?.posePresets) ? app.posePresets.length : 0,
            scenes: Array.isArray(app?.scenePresets) ? app.scenePresets.length : 0,
            fullCombos: Array.isArray(app?.fullCombos) ? app.fullCombos.length : 0,
        };
        const queue = {
            active: Number(queueStats.active || 0),
            pending: Number(queueStats.pending || 0),
            total: Number(queueStats.total || 0),
        };
        return {
            ready: Boolean(app?.booted),
            booted: Boolean(app?.booted),
            dataReady: Boolean(app?.dataReady || app?.booted),
            apiVersion: BRIDGE_API_VERSION,
            version,
            configured,
            connected,
            url,
            activeProfileId: String(active?.id || settings?.activeProfileId || ''),
            activeProfileName: String(active?.name || ''),
            width: Number(active?.gen?.width || 0),
            height: Number(active?.gen?.height || 0),
            style,
            theme,
            seed: {
                mode: seedMode,
                fixedSeed,
                lastSeed,
            },
            counts,
            featureToggles: {
                chatIllustration: chatIllustrationEnabled,
                dbSync: dbSyncEnabled,
                dynamicStateOverlay: dynamicStateOverlayEnabled,
            },
            faceIdConfigured,
            hasRefImageWorkflow,
            activeWorkspace,
            activeWorkspaceName: activeWorkspace?.name || '',
            dynamicStateOverlayEnabled,
            queue,
            profiles,
            characters,
            dbSync: {
                enabled: dbSyncEnabled,
                autoTranslateZh: Boolean(dbSyncCfg.autoTranslateZh),
                pendingZhCount,
                hasDirectAppearanceCol: Boolean(app?.dbSyncHasDirectAppearanceCol),
                hasDrawAssetTable: Boolean(app?.dbSyncHasDrawAssetTable),
            },
            chatIllustrationEnabled,
            autoCoverEnabled: Boolean(getAutoCoverConfig().enabled),
            queueLength: queue.total,
            activeJobs: queue.active,
        };
    }

    function buildAtCatalog(app, { cardOnly = false, kinds = null } = {}) {
        if (!app?.booted && !app?.dataReady) return [];
        const cardKey = app.currentStCardKey?.() || '';
        const kindFilter = Array.isArray(kinds) && kinds.length ? new Set(kinds.map(String)) : null;
        const entries = typeof app.getAtEntries === 'function' ? app.getAtEntries() : [];
        const charById = new Map((app.characters || []).map((c) => [c.id, c]));
        const outfitById = new Map((app.outfits || []).map((o) => [o.id, o]));
        const outfitComboById = new Map((app.outfitCombos || []).map((o) => [o.id, o]));
        const poseById = new Map((app.posePresets || []).map((p) => [p.id, p]));
        const sceneById = new Map((app.scenePresets || []).map((s) => [s.id, s]));
        const fullComboById = new Map((app.fullCombos || []).map((f) => [f.id, f]));

        const grouped = new Map();
        for (const entry of entries) {
            const kind = String(entry.kind || '');
            if (kindFilter && !kindFilter.has(kind)) continue;
            const recId = String(entry.recordId || entry.id || '');
            const rec = kind === 'character' ? charById.get(recId)
                : kind === 'outfit' ? outfitById.get(recId)
                : kind === 'outfit_combo' ? outfitComboById.get(recId)
                : kind === 'pose' ? poseById.get(recId)
                : kind === 'scene' ? sceneById.get(recId)
                : kind === 'full_combo' ? fullComboById.get(recId)
                : null;
            const boundCardKey = String(rec?.boundCardKey || entry.boundCardKey || '');
            if (cardOnly && boundCardKey && cardKey && boundCardKey !== cardKey) continue;
            const groupKey = `${kind}:${recId || entry.aliasLower}`;
            if (!grouped.has(groupKey)) {
                const aliases = Array.isArray(rec?.aliases) && rec.aliases.length
                    ? [...rec.aliases]
                    : [String(entry.alias || '')].filter(Boolean);
                grouped.set(groupKey, {
                    kind,
                    id: recId,
                    name: String(rec?.name || entry.label || entry.alias || ''),
                    aliases,
                    primaryAlias: String(aliases[0] || entry.alias || ''),
                    style: String(rec?.style || entry.style || ''),
                    category: String(rec?.category || entry.category || ''),
                    boundCardKey,
                    ...(kind === 'character' ? {
                        appearance: String(rec?.appearance || ''),
                        body: String(rec?.body || ''),
                        visualPrompt: composeCharacterVisualPrompt(rec),
                    } : {}),
                    hasCover: hasCoverBlob(rec),
                    hasBoundLoras: Boolean(kind === 'character' && Array.isArray(rec?.boundLoras) && rec.boundLoras.length > 0),
                    snippet: String(entry.value || '').slice(0, 140),
                });
            } else {
                const item = grouped.get(groupKey);
                const alias = String(entry.alias || '').trim();
                if (alias && !item.aliases.includes(alias)) item.aliases.push(alias);
            }
        }
        return Array.from(grouped.values());
    }

    async function collectCharacterGalleryRecords(name, { limit = 16, offset = 0, excludeSources = [] } = {}) {
        const maxItems = Math.max(1, Math.min(64, Number(limit) || 16));
        const skipCount = Math.max(0, Number(offset) || 0);
        const exList = (Array.isArray(excludeSources) ? excludeSources : [excludeSources]).map((s) => String(s || '').trim()).filter(Boolean);
        const lockKey = `char:${String(name || '').trim().toLowerCase()}|${maxItems}|${skipCount}|${exList.join(',')}`;
        if (_galleryInFlight.has(lockKey)) return _galleryInFlight.get(lockKey);
        const task = (async () => {
            const app = await ensureDataReady();
            const cardKey = app.currentStCardKey?.() || '';
            const charRec = findCharacterRecord(app.characters || [], name, cardKey, { cardOnly: false });
            if (!charRec) return [];
            const matched = await getHistoryPage({
                limit: maxItems,
                offset: skipCount,
                characterId: charRec.id,
                excludeSources: exList,
            }).catch(() => []);
            return Promise.all((matched || []).map((rec) => formatGalleryRecordLite(rec)));
        })();
        _galleryInFlight.set(lockKey, task);
        try {
            return await task;
        } finally {
            _galleryInFlight.delete(lockKey);
        }
    }

    return {
        apiVersion: BRIDGE_API_VERSION,

        /* 1. Status, Profiles & Unified Language */

        getStatus() {
            // Pure synchronous read-only snapshot; NEVER triggers readyApp() / IndexedDB / DOM.
            return buildStatusSnapshot(peekApp());
        },

        async ensureDataReady() {
            const app = await ensureDataReady();
            return { ok: true, dataReady: Boolean(app?.dataReady || app?.booted), booted: Boolean(app?.booted) };
        },

        async getStatusAsync() {
            const app = await ensureDataReady();
            return buildStatusSnapshot(app);
        },

        async setStyle(style) {
            const next = String(style || '').trim().toLowerCase();
            if (!VALID_STYLES.has(next)) {
                throw new Error(`无效的绘图风格「${style}」，仅支持 moss / tag / anima / nai。`);
            }
            const app = await readyApp();
            if (typeof app.setDirectorStyle === 'function') {
                app.setDirectorStyle(next);
            } else {
                app.saveUi?.({ directorStyle: next, storyPromptStyle: next });
                dispatchWindowEvent('cps:style-changed', { style: next });
            }
            return { ok: true, style: next };
        },

        async getProfiles() {
            return Object.values(getProfiles()).map((p) => ({
                id: p.id,
                name: p.name,
                width: Number(p.gen?.width || 0),
                height: Number(p.gen?.height || 0),
                steps: Number(p.gen?.steps || 0),
                cfg: Number(p.gen?.cfg || 0),
                model: String(p.gen?.model || ''),
            }));
        },

        async setActiveProfile(profileId) {
            const targetId = String(profileId || '').trim();
            const profilesMap = getProfiles();
            if (!targetId || !profilesMap?.[targetId]) {
                throw new Error(`找不到绘图配置「${profileId}」。`);
            }
            const app = await readyApp();
            if (typeof app.switchProfile === 'function') {
                await app.switchProfile(targetId, { silent: true });
            } else {
                setActiveProfile(targetId);
                app.renderHeaderStatus?.();
                dispatchWindowEvent('cps:profile-changed', {
                    activeProfileId: targetId,
                    activeProfileName: String(profilesMap[targetId]?.name || ''),
                });
            }
            const nextActive = getProfiles()?.[targetId] || profilesMap[targetId];
            return {
                ok: true,
                activeProfileId: targetId,
                activeProfileName: String(nextActive?.name || ''),
            };
        },

        async setTheme(theme) {
            const nextTheme = String(theme || '').trim().toLowerCase();
            if (nextTheme !== 'dark' && nextTheme !== 'light') {
                throw new Error(`无效的主题「${theme}」，仅支持 dark / light。`);
            }
            const app = await readyApp();
            const curTheme = String(getSettings()?.ui?.theme || 'dark').trim().toLowerCase() === 'light' ? 'light' : 'dark';
            if (curTheme !== nextTheme) {
                if (typeof app.saveUi === 'function') {
                    app.saveUi({ theme: nextTheme });
                } else {
                    setUiState({ theme: nextTheme });
                }
                if (typeof app.applyTheme === 'function') {
                    app.applyTheme();
                } else {
                    dispatchWindowEvent('cps:theme-changed', { theme: nextTheme });
                }
            }
            return { ok: true, theme: nextTheme };
        },

        async getSeedState() {
            const ui = getSettings()?.ui || {};
            const seedMode = normalizeSeedMode(ui.seedMode, Boolean(ui.lockLastSeed));
            const fixedSeed = String(ui.fixedSeed ?? '').trim();
            const lastSeed = ui.lastSeed !== undefined && ui.lastSeed !== null && String(ui.lastSeed).trim() !== ''
                ? Number(ui.lastSeed)
                : null;
            return { ok: true, seedMode, fixedSeed, lastSeed };
        },

        async setSeedState({ seedMode, fixedSeed, mode, seed } = {}) {
            const app = peekApp();
            const ui = getSettings()?.ui || {};
            const patch = {};
            const effectiveMode = seedMode !== undefined ? seedMode : mode;
            const effectiveFixedSeed = fixedSeed !== undefined ? fixedSeed : seed;
            if (effectiveMode !== undefined) {
                const raw = String(effectiveMode || '').trim().toLowerCase().replace(/-/g, '_');
                if (!['random', 'lock_last', 'fixed'].includes(raw)) {
                    throw new Error(`无效的种子模式「${effectiveMode}」，仅支持 random / lock_last / fixed。`);
                }
                patch.seedMode = raw;
                patch.lockLastSeed = raw === 'lock_last';
            }
            if (effectiveFixedSeed !== undefined) {
                const rawFixed = String(effectiveFixedSeed ?? '').trim();
                if (!rawFixed) {
                    patch.fixedSeed = '';
                } else {
                    const parsed = Math.floor(Number(rawFixed));
                    if (!Number.isFinite(parsed) || parsed < 0) {
                        throw new Error(`无效的固定种子「${effectiveFixedSeed}」，需为非负整数。`);
                    }
                    patch.fixedSeed = String(parsed);
                }
            }
            if (Object.keys(patch).length > 0) {
                if (app?.booted && typeof app.saveUi === 'function') {
                    app.saveUi(patch);
                } else {
                    setUiState(patch);
                }
                if (app?.booted) {
                    app.updateQuickDockSeedButton?.();
                    app.renderQuickWorkbench?.();
                }
            }
            const nextUi = getSettings()?.ui || ui;
            return {
                ok: true,
                seedMode: normalizeSeedMode(nextUi.seedMode, Boolean(nextUi.lockLastSeed)),
                fixedSeed: String(nextUi.fixedSeed ?? '').trim(),
                lastSeed: nextUi.lastSeed !== undefined && nextUi.lastSeed !== null && String(nextUi.lastSeed).trim() !== ''
                    ? Number(nextUi.lastSeed)
                    : null,
            };
        },

        async getApiProfiles({ includeSecrets = false } = {}) {
            const settings = getSettings() || {};
            const profilesMap = getApiProfiles() || {};
            const active = getActiveApiProfile();
            const list = Object.values(profilesMap).map((item) => {
                const rawKey = String(item?.apiKey || '');
                return {
                    ...item,
                    id: String(item?.id || ''),
                    name: String(item?.name || ''),
                    apiKey: includeSecrets ? rawKey : maskSecretKey(rawKey),
                    hasApiKey: Boolean(rawKey.trim()),
                };
            });
            return {
                ok: true,
                activeApiProfileId: String(active?.id || settings.activeApiProfileId || ''),
                apiProfiles: list,
            };
        },

        async getAssetSummary({ cardOnly = false } = {}) {
            const app = await ensureDataReady();
            const cardKey = app.currentStCardKey?.() || '';
            const CAP = 120;
            const filterByCard = (items) => {
                const list = Array.isArray(items) ? items : [];
                if (!cardOnly || !cardKey) return list;
                return list.filter((item) => !item?.boundCardKey || String(item.boundCardKey) === String(cardKey));
            };
            const mapBasic = (item) => ({
                id: String(item?.id || ''),
                name: String(item?.name || ''),
                primaryAlias: String(item?.aliases?.[0] || item?.name || ''),
                category: String(item?.category || ''),
            });
            const chars = filterByCard(app.characters).slice(0, CAP).map((c) => ({
                id: String(c?.id || ''),
                name: String(c?.name || ''),
                primaryAlias: String(c?.aliases?.[0] || c?.name || ''),
                category: String(c?.raceCategory || ''),
                gender: String(c?.gender || ''),
                style: String(c?.style || ''),
                boundCardKey: String(c?.boundCardKey || ''),
                boundLorasCount: Array.isArray(c?.boundLoras) ? c.boundLoras.length : 0,
                hasCover: hasCoverBlob(c),
                recommendedOutfitsCount: Array.isArray(c?.recommendedOutfitIds) ? c.recommendedOutfitIds.length : 0,
            }));
            const outfits = filterByCard(app.outfits).slice(0, CAP).map(mapBasic);
            const outfitCombos = filterByCard(app.outfitCombos).slice(0, CAP).map(mapBasic);
            const poses = filterByCard(app.posePresets).slice(0, CAP).map((p) => ({
                ...mapBasic(p),
                actorScope: String(p?.actorScope || ''),
            }));
            const scenes = filterByCard(app.scenePresets).slice(0, CAP).map(mapBasic);
            const fullCombos = filterByCard(app.fullCombos).slice(0, CAP).map(mapBasic);
            return {
                ok: true,
                cardOnly: Boolean(cardOnly),
                cardKey,
                characters: chars,
                outfits,
                outfitCombos,
                poses,
                scenes,
                fullCombos,
            };
        },

        /* 2. @ Catalog & Expansion */

        getAtCatalog({ cardOnly = false, kinds = null } = {}) {
            const app = peekApp();
            if (!app?.booted && !app?.dataReady) return [];
            return buildAtCatalog(app, { cardOnly, kinds });
        },

        async getAtCatalogAsync({ cardOnly = false, kinds = null } = {}) {
            const app = await ensureDataReady();
            return buildAtCatalog(app, { cardOnly, kinds });
        },

        async expandAtText(text, { tempOverrides = {} } = {}) {
            const app = await ensureDataReady();
            const raw = String(text ?? '');
            if (typeof app.resolveEditorPromptWithAt !== 'function') {
                return {
                    text: raw,
                    matchedCharacterIds: [],
                    matchedOutfitIds: [],
                    matchedPresetRefs: [],
                    replacedAliases: [],
                };
            }
            const res = app.resolveEditorPromptWithAt(raw, { tempOverrides });
            const replacedAliases = Array.isArray(res.replacedAliases)
                ? res.replacedAliases
                : Array.isArray(res.hits)
                    ? res.hits.map((h) => h.alias || h.entry?.alias).filter(Boolean)
                    : [];
            return {
                text: String(res.text ?? raw),
                matchedCharacterIds: Array.isArray(res.matchedCharacterIds) ? res.matchedCharacterIds : [],
                matchedOutfitIds: Array.isArray(res.matchedOutfitIds) ? res.matchedOutfitIds : [],
                matchedPresetRefs: Array.isArray(res.matchedPresetRefs) ? res.matchedPresetRefs : [],
                replacedAliases,
            };
        },

        /* 3. Unified Queued Generation */

        async generate(request = {}) {
            try {
                const app = await ensureDataReady();
                const characterIds = resolveCharacterIdsByNames(app, request.characterNames || []);
                const extraPresetRefs = [];
                const seenRef = new Set();
                for (const id of characterIds) {
                    const ch = app.activeCharacter?.(id);
                    if (!ch) continue;
                    const key = `character:${id}`;
                    if (!seenRef.has(key)) {
                        seenRef.add(key);
                        extraPresetRefs.push({ kind: 'character', id, name: ch.name, alias: ch.aliases?.[0] || ch.name });
                    }
                }
                for (const ref of Array.isArray(request.extraPresetRefs) ? request.extraPresetRefs : []) {
                    const resolved = resolvePresetRefWithId(app, ref);
                    if (!resolved) continue;
                    const key = `${resolved.kind}:${resolved.id}`;
                    if (seenRef.has(key)) continue;
                    seenRef.add(key);
                    extraPresetRefs.push(resolved);
                }

                const srcLower = String(request.source || 'bridge').toLowerCase();
                const typeLower = String(request.taskType || '').toLowerCase();
                const inferredPriority = request.priority !== undefined
                    ? request.priority
                    : (/inpaint|refine/.test(typeLower) ? TASK_PRIORITY.P0
                        : (/phone|proactive/.test(srcLower) || /phone|selfie/.test(typeLower) ? TASK_PRIORITY.P2
                            : (/auto|background/.test(typeLower) ? TASK_PRIORITY.P3 : TASK_PRIORITY.P1)));
                const genOptions = {
                    mode: request.mode === 'outfit-only' ? 'outfit-only' : 'standard',
                    overridePositive: (typeof request.positive === 'string'
                        ? (isExternalStatusbarOrPhoneSource(request.source)
                            ? (cleanExternalComfyPrompt(request.positive, { style: app.directorStyle?.() || 'moss' }) || request.positive)
                            : request.positive)
                        : ''),
                    overrideNegative: typeof request.negative === 'string' && request.negative.trim() ? request.negative : undefined,
                    mergeNegative: true,
                    overrideWidth: request.width,
                    overrideHeight: request.height,
                    overrideProfileId: (() => {
                        const explicit = request.profileId || request.overrideProfileId || '';
                        if (explicit) return explicit;
                        const srcRaw = String(request.source || '').toLowerCase();
                        if (!isExternalStatusbarOrPhoneSource(request.source)) return undefined;
                        const taskKey = /phone/.test(srcRaw) ? 'phone' : 'statusbar';
                        return resolveProfileIdForTask(taskKey) || undefined;
                    })(),
                    overrideSeed: request.seed !== undefined && request.seed !== null ? Number(request.seed) : undefined,
                    characterIds,
                    extraPresetRefs,
                    source: String(request.source || 'bridge'),
                    taskType: String(request.taskType || ''),
                    priority: inferredPriority,
                    // R8.2: external statusbar/phone requests default to disabling dynamic-state overlay unless explicitly opted in/out as false.
                    disableDynamicState: request.disableDynamicState === true || (request.disableDynamicState !== false && isExternalStatusbarOrPhoneSource(request.source)),
                    signal: request.signal || undefined,
                    silentExternal: true,
                    skipConfirm: true,
                    returnResult: true,
                };

                const result = await app.generate(genOptions);
                const firstImage = result?.images?.[0] || null;
                const blob = firstImage?.blob || null;
                const dataUrl = blob ? await blobToDataUrl(blob) : '';
                return {
                    ok: true,
                    dataUrl,
                    mimeType: String(firstImage?.mime || blob?.type || 'image/png'),
                    seed: Number(result?.seed ?? -1),
                    width: Number(result?.width || 0),
                    height: Number(result?.height || 0),
                    positive: String(result?.positive || ''),
                    negative: String(result?.negative || ''),
                    historyId: String(result?.historyId || result?.record?.id || ''),
                    characterIds: Array.isArray(result?.characterIds) ? result.characterIds : [],
                    matchedPresetRefs: Array.isArray(result?.matchedPresetRefs) ? result.matchedPresetRefs : [],
                    autoFilledAliases: Array.isArray(result?.autoFilledAliases) ? result.autoFilledAliases : [],
                    durationMs: Number(result?.durationMs || 0),
                    error: '',
                };
            } catch (error) {
                return {
                    ok: false,
                    dataUrl: '',
                    mimeType: '',
                    seed: -1,
                    width: 0,
                    height: 0,
                    positive: '',
                    negative: '',
                    historyId: '',
                    characterIds: [],
                    matchedPresetRefs: [],
                    autoFilledAliases: [],
                    durationMs: 0,
                    error: error?.message || String(error),
                };
            }
        },

        async getHistoryImageDataUrl(historyId) {
            const id = String(historyId || '').trim();
            if (!id) return null;
            const rec = await getHistoryById(id).catch(() => null);
            const blob = rec?.images?.[0]?.blob || null;
            if (!blob) return null;
            return await blobToDataUrl(blob);
        },

        /**
         * One-way sync delete from companion statusbar: delete matching Comfy history records,
         * clear referencing character/outfit covers, best-effort disk file cleanup and refresh UI.
         */
        async deleteHistoryImage({ historyId = '', characterName = '', seed = null, diskPath = '', silent = true } = {}) {
            const app = await readyApp();
            const hid = String(historyId || '').trim();
            let targets = [];
            if (hid) {
                const rec = await getHistoryById(hid).catch(() => null);
                if (rec) targets = [rec];
            }
            if (!targets.length && characterName && seed !== null && seed !== undefined && Number.isFinite(Number(seed))) {
                // Safe fallback: same character + exact seed, ONLY delete when uniquely matched
                const chars = (app.characters?.length ? app.characters : await getCharacters().catch(() => [])) || [];
                const cName = String(characterName || '').trim();
                const charRec = findCharacterRecord(chars, cName, app.currentStCardKey?.() || '', { cardOnly: false })
                    || chars.find((c) => String(c?.name || '').trim() === cName);
                if (charRec) {
                    const allHistory = await getHistory().catch(() => []);
                    const matches = (allHistory || []).filter((r) =>
                        Number(r?.seed) === Number(seed)
                        && Array.isArray(r?.characterIds)
                        && r.characterIds.map(String).includes(String(charRec.id))
                    );
                    if (matches.length === 1) targets = matches;
                }
            }
            if (!targets.length) {
                return { ok: true, deletedCount: 0, historyId: '' };
            }
            const deletedIds = new Set();
            const diskPaths = new Set();
            const cleanDp = String(diskPath || '').trim();
            if (cleanDp) diskPaths.add(cleanDp);
            for (const rec of targets) {
                const rid = String(rec?.id || '').trim();
                if (!rid) continue;
                for (const im of (rec.images || [])) {
                    const dp = String(im?.diskPath || '').trim();
                    if (dp) diskPaths.add(dp);
                }
                await deleteHistory(rid).catch(() => {});
                deletedIds.add(rid);
            }
            // Clear cover references on characters and outfits
            const charsAll = await getCharacters().catch(() => []);
            for (const c of charsAll || []) {
                if (c?.coverHistoryId && deletedIds.has(String(c.coverHistoryId))) {
                    await saveCharacter(normalizeCharacter({ ...c, coverBlob: null, coverThumbBlob: null, coverHistoryId: '' })).catch(() => {});
                }
            }
            const outsAll = await getOutfits().catch(() => []);
            for (const o of outsAll || []) {
                if (o?.previewHistoryId && deletedIds.has(String(o.previewHistoryId))) {
                    await saveOutfit(normalizeOutfit({ ...o, previewBlob: null, previewThumbBlob: null, previewHistoryId: '' })).catch(() => {});
                }
            }
            // Best-effort disk deletion (non-blocking)
            for (const dp of diskPaths) {
                await deleteImageFromSillyTavernDisk(dp).catch(() => {});
            }
            const nDeleted = deletedIds.size;
            app.historyRecords = (app.historyRecords || []).filter((r) => !deletedIds.has(String(r?.id)));
            app.historyCount = Math.max(0, (Number(app.historyCount) || deletedIds.size) - nDeleted);
            app.updateStorageCountsUI?.();
            await app.refreshHistoryCache?.().catch(() => {});
            await app.reloadWardrobeData?.().catch(() => {});
            if (app.uiState?.().activeTab === 'wardrobe') app.renderWardrobe?.();
            try { window.dispatchEvent(new CustomEvent('cps:history-changed', { detail: { deletedIds: [...deletedIds] } })); } catch { /* ignore */ }
            if (!silent) {
                try {
                    const { toast } = await import('./uiKit.js');
                    toast(`已同步删除 ${nDeleted} 张图片。`, 'info');
                } catch { /* ignore */ }
            }
            return { ok: true, deletedCount: nDeleted, historyId: hid || String(targets[0]?.id || '') };
        },

        /* 4. External Image Ingestion */

        async ingestExternalImage({
            dataUrl = '',
            blob = null,
            positive = '',
            negative = '',
            characterNames = [],
            presetRefs = [],
            source = 'external',
            taskType = '',
            seed = -1,
            width = 0,
            height = 0,
        } = {}) {
            const app = await ensureDataReady();
            const finalBlob = blob instanceof Blob ? blob : dataUrlToBlob(dataUrl);
            if (!finalBlob) {
                return { ok: false, error: '无效的图片数据（需要 blob 或 dataUrl）。', historyId: '', characterIds: [], matchedPresetRefs: [], autoFilledAliases: [] };
            }
            const thumbBlob = await createImageThumbnail(finalBlob).catch(() => null);
            const rawPositive = String(positive || '');
            const expanded = typeof app.resolveEditorPromptWithAt === 'function'
                ? app.resolveEditorPromptWithAt(rawPositive)
                : { text: rawPositive, matchedCharacterIds: [], matchedPresetRefs: [] };
            const byNameCharIds = resolveCharacterIdsByNames(app, characterNames);
            const charIdSet = new Set([
                ...byNameCharIds,
                ...(Array.isArray(expanded.matchedCharacterIds) ? expanded.matchedCharacterIds : []),
            ].map(String).filter((id) => Boolean(app.activeCharacter?.(id))));
            const characterIds = Array.from(charIdSet);

            const mergedRefs = [];
            const seenRef = new Set();
            const pushRef = (rawRef) => {
                const ref = resolvePresetRefWithId(app, rawRef);
                if (!ref) return;
                const k = `${ref.kind}:${ref.id}`;
                if (seenRef.has(k)) return;
                seenRef.add(k);
                mergedRefs.push(ref);
            };
            for (const id of characterIds) {
                const ch = app.activeCharacter?.(id);
                if (ch) pushRef({ kind: 'character', id, name: ch.name, alias: ch.aliases?.[0] || ch.name });
            }
            for (const ref of Array.isArray(expanded.matchedPresetRefs) ? expanded.matchedPresetRefs : []) pushRef(ref);
            for (const ref of Array.isArray(presetRefs) ? presetRefs : []) pushRef(ref);

            const record = {
                id: makeId('hist'),
                createdAt: Date.now(),
                promptId: '',
                profileName: String(source || 'external'),
                workflowName: 'external',
                positive: expanded.text || rawPositive,
                negative: String(negative || ''),
                editorText: rawPositive,
                source: String(source || 'external'),
                taskType: String(taskType || ''),
                seed: Number.isInteger(Number(seed)) ? Number(seed) : -1,
                gen: { width: Number(width) || 0, height: Number(height) || 0, seed: Number(seed) || -1 },
                characterIds,
                outfitIds: [],
                images: [{
                    filename: `external_${Date.now()}.png`,
                    subfolder: '',
                    type: 'external',
                    mime: finalBlob.type || 'image/png',
                    blob: finalBlob,
                    thumbBlob,
                }],
                durationMs: 0,
                status: 'success',
            };

            const saved = await addHistory(record);
            const historyId = String(saved?.record?.id || record.id);
            app.historyCount = (Number(app.historyCount) || 0) + 1;
            await app.refreshHistoryCache?.().catch(() => {});

            let autoFilledAliases = [];
            if (getAutoCoverConfig().enabled && typeof app.autoFillCoversFromAtRefs === 'function') {
                autoFilledAliases = await app.autoFillCoversFromAtRefs({
                    historyId,
                    record: saved?.record || record,
                    characterIds,
                    matchedPresetRefs: mergedRefs,
                    images: [{ blob: finalBlob, thumbBlob }],
                }, { silentExternal: true }).catch(() => []);
            }

            const characterNamesResolved = characterIds.map((id) => app.activeCharacter?.(id)?.name).filter(Boolean);
            dispatchWindowEvent('cps:generation-complete', {
                source: String(source || 'external'),
                taskType: String(taskType || ''),
                historyId,
                seed: record.seed,
                width: Number(width) || 0,
                height: Number(height) || 0,
                characterIds,
                characterNames: characterNamesResolved,
                matchedPresetRefs: mergedRefs,
                autoFilledAliases,
                positive: record.positive,
                negative: record.negative,
                hasImage: true,
            });

            return {
                ok: true,
                historyId,
                characterIds,
                matchedPresetRefs: mergedRefs,
                autoFilledAliases,
            };
        },

        /* 5. Incremental Asset Upserts (Zero-Overwrite + Dedup + Card Binding) */

        async upsertCharacter(input = {}, options = {}) {
            const app = await ensureDataReady();
            const name = String(input.name || '').trim();
            if (!name) throw new Error('角色名称不能为空。');
            const cardKey = app.currentStCardKey?.() || '';
            const cardName = String(app.activeStCard?.cardName || '').trim();
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];
            const incomingCoverBlob = input.coverBlob instanceof Blob
                ? input.coverBlob
                : (input.coverDataUrl ? dataUrlToBlob(input.coverDataUrl) : null);
            const incomingThumbBlob = incomingCoverBlob
                ? await createImageThumbnail(incomingCoverBlob).catch(() => null)
                : null;
            const incomingDbZh = String(input.dbZhAppearance || input.pendingZhAppearance || '').trim();
            const incomingPendingZhClothing = String(input.pendingZhClothing || '').trim();
            const incomingRace = String(input.raceCategory || '').trim()
                ? normalizeCharacterRace(input.raceCategory, '')
                : '';

            const result = await runWithCharacterWriteLock(app, async () => {
                const chars = Array.isArray(app.characters)
                    ? app.characters
                    : (app.characters = await getCharacters());
                let existing = findCharacterRecord(chars, name, cardKey, { cardOnly: false });
                if (!existing) {
                    for (const alias of incomingAliases) {
                        const aliasKey = String(alias || '').trim();
                        if (!aliasKey) continue;
                        existing = findCharacterRecord(chars, aliasKey, cardKey, { cardOnly: false });
                        if (existing) break;
                    }
                }
                if (existing) {
                    try {
                        // Zero-overwrite: always merge against the freshest persisted record
                        // (app.characters may be stale if the record was updated directly in DB).
                        const fresh = (await getCharacters()).find((c) => c && String(c.id) === String(existing.id));
                        if (fresh) existing = fresh;
                    } catch (_) {}
                }
                const now = Date.now();

                if (existing) {
                    const mergedAliases = enforceBilingualAliases(
                        [...(existing.aliases || []), ...incomingAliases],
                        existing.name || name,
                    );
                    const incomingAppearance = String(input.appearance || '').trim();
                    const incomingBody = String(input.body || input.bodyPrompt || '').trim();
                    const keepExistingAppearance = Boolean(String(existing.appearance || '').trim());
                    let nextAppearance = incomingAppearance && (!keepExistingAppearance || options.overwriteAppearance === true)
                        ? incomingAppearance
                        : existing.appearance;
                    let nextPendingZhAppearance = String(existing.pendingZhAppearance || '').trim();
                    let nextDbZhAppearance = String(existing.dbZhAppearance || '').trim();
                    if (incomingDbZh) {
                        const mergedZh = mergeDbZhAppearance(
                            { ...existing, appearance: nextAppearance },
                            incomingDbZh,
                            incomingAppearance,
                        );
                        if (!keepExistingAppearance || options.overwriteAppearance === true) {
                            nextAppearance = mergedZh.appearance;
                        }
                        nextPendingZhAppearance = mergedZh.pendingZhAppearance || nextPendingZhAppearance;
                        nextDbZhAppearance = mergedZh.dbZhAppearance || nextDbZhAppearance;
                    }
                    const nextPendingZhClothing = String(existing.pendingZhClothing || '').trim()
                        || incomingPendingZhClothing;
                    const nextRaceCategory = (existing.raceCategory && existing.raceCategory !== 'other')
                        ? existing.raceCategory
                        : (incomingRace || existing.raceCategory || 'other');
                    const incomingSummary = String(input.summary || '').trim();
                    const nextSummary = incomingSummary && (!String(existing.summary || '').trim() || options.overwriteSummary === true)
                        ? incomingSummary
                        : existing.summary;
                    const shouldWriteCover = Boolean(incomingCoverBlob && ((!hasCoverBlob(existing) && !existing.coverHistoryId) || options.overwriteCover === true));
                    const keepUnboundTag = existing.sourceType === 'tag' && !existing.boundCardKey;
                    const nextBoundCardKey = keepUnboundTag ? '' : (existing.boundCardKey || cardKey);
                    const nextBoundCardName = keepUnboundTag ? '' : (existing.boundCardName || (nextBoundCardKey ? cardName : ''));

                    const overwriteBodyAllowed = options.overwriteBody === true || options.overwriteAppearance === true;
                    const nextBody = incomingBody && (!String(existing.body || '').trim() || overwriteBodyAllowed)
                        ? incomingBody
                        : String(existing.body || '').trim();
                    const updated = normalizeCharacter({
                        ...existing,
                        body: nextBody,
                        dbZhBody: String(input.dbZhBody || existing.dbZhBody || '').trim(),
                        aliases: mergedAliases,
                        gender: (existing.gender && existing.gender !== 'other') ? existing.gender : (input.gender || existing.gender || 'other'),
                        raceCategory: nextRaceCategory,
                        style: existing.style || input.style || 'moss',
                        appearance: nextAppearance,
                        dbZhAppearance: nextDbZhAppearance,
                        pendingZhAppearance: nextPendingZhAppearance,
                        pendingZhClothing: nextPendingZhClothing,
                        summary: nextSummary,
                        sourceType: keepUnboundTag ? 'tag' : (existing.sourceType || input.sourceType || 'bridge'),
                        sourceName: keepUnboundTag ? (existing.sourceName || '') : (existing.sourceName || input.sourceName || ''),
                        boundCardKey: nextBoundCardKey,
                        boundCardName: nextBoundCardName,
                        fanwork: existing.fanwork || input.fanwork || '',
                        fanTags: (existing.fanTags?.length ? existing.fanTags : (input.fanTags ?? [])),
                        // Strictly protect user-configured LoRAs and recommended outfits!
                        boundLoras: existing.boundLoras,
                        autoApplyBoundLoras: existing.autoApplyBoundLoras,
                        recommendedOutfitIds: existing.recommendedOutfitIds,
                        coverBlob: shouldWriteCover ? incomingCoverBlob : existing.coverBlob,
                        coverThumbBlob: shouldWriteCover ? incomingThumbBlob : existing.coverThumbBlob,
                        updatedAt: now,
                    });
                    await saveCharacter(updated);
                    app.characters = upsertInMemoryRecord(app.characters, updated);
                    return { ok: true, action: 'updated', id: updated.id, character: updated };
                }

                const createdMergedZh = incomingDbZh
                    ? mergeDbZhAppearance({}, incomingDbZh, String(input.appearance || '').trim())
                    : null;
                const createdAppearance = createdMergedZh ? createdMergedZh.appearance : String(input.appearance || '').trim();
                const created = normalizeCharacter({
                    id: makeId('char'),
                    name,
                    aliases: enforceBilingualAliases(incomingAliases, name),
                    gender: input.gender || '',
                    raceCategory: incomingRace || inferCharacterRace({
                        name,
                        appearance: createdAppearance,
                        summary: String(input.summary || '').trim(),
                        pendingZhAppearance: incomingDbZh,
                    }),
                    style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                    appearance: createdAppearance,
                    body: String(input.body || input.bodyPrompt || '').trim(),
                    dbZhBody: String(input.dbZhBody || '').trim(),
                    dbZhAppearance: createdMergedZh?.dbZhAppearance || '',
                    pendingZhAppearance: createdMergedZh?.pendingZhAppearance || '',
                    pendingZhClothing: incomingPendingZhClothing,
                    summary: String(input.summary || '').trim(),
                    sourceType: input.sourceType || 'bridge',
                    sourceName: String(input.sourceName || '').trim(),
                    boundCardKey: String(input.sourceType || '') === 'tag' ? '' : cardKey,
                    boundCardName: String(input.sourceType || '') === 'tag' ? '' : (cardKey ? cardName : ''),
                    fanwork: input.fanwork ?? '',
                    fanTags: input.fanTags ?? [],
                    coverBlob: incomingCoverBlob || null,
                    coverThumbBlob: incomingThumbBlob || null,
                    createdAt: now,
                    updatedAt: now,
                });
                await saveCharacter(created);
                app.characters = upsertInMemoryRecord(app.characters, created);
                return { ok: true, action: 'created', id: created.id, character: created };
            });

            safeRefreshWardrobe(app, { kind: 'character', id: result.id, action: result.action });
            return result;
        },

        async upsertOutfit(input = {}, options = {}) {
            const app = await ensureDataReady();
            const name = String(input.name || '').trim();
            const prompt = String(input.prompt || '').trim();
            if (!name) throw new Error('服装名称不能为空。');
            const cardKey = app.currentStCardKey?.() || '';
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];
            const now = Date.now();
            const incomingCoverBlob = input.previewBlob instanceof Blob
                ? input.previewBlob
                : (input.coverBlob instanceof Blob
                    ? input.coverBlob
                    : (input.previewDataUrl
                        ? dataUrlToBlob(input.previewDataUrl)
                        : (input.coverDataUrl ? dataUrlToBlob(input.coverDataUrl) : null)));
            const incomingThumbBlob = incomingCoverBlob
                ? await createImageThumbnail(incomingCoverBlob).catch(() => null)
                : null;

            if (input.outfitCombo === true) {
                const [combos, chars] = await Promise.all([
                    Array.isArray(app.outfitCombos) ? Promise.resolve(app.outfitCombos) : getOutfitCombos().then((v) => { app.outfitCombos = v; return v; }),
                    Array.isArray(app.characters) ? Promise.resolve(app.characters) : getCharacters().then((v) => { app.characters = v; return v; }),
                ]);
                const ownerChar = input.characterName
                    ? findCharacterRecord(chars, input.characterName, cardKey, { cardOnly: false })
                    : null;
                const existingCombo = findPresetByNameOrAlias(combos, name, incomingAliases);
                let savedCombo = null;
                let action = 'created';
                if (existingCombo) {
                    action = 'matched';
                    const mergedAliases = enforceBilingualAliases(
                        [...(existingCombo.aliases || []), ...incomingAliases],
                        existingCombo.name || name,
                    );
                    const shouldWriteCover = Boolean(incomingCoverBlob && (!hasCoverBlob(existingCombo) || options.overwriteCover === true));
                    const shouldUpdatePrompt = Boolean(prompt && (!String(existingCombo.prompt || '').trim() || options.overwritePrompt === true));
                    if (shouldWriteCover || shouldUpdatePrompt || mergedAliases.length !== (existingCombo.aliases || []).length) {
                        action = 'updated';
                        savedCombo = normalizeOutfitCombo({
                            ...existingCombo,
                            aliases: mergedAliases,
                            prompt: shouldUpdatePrompt ? prompt : existingCombo.prompt,
                            coverBlob: shouldWriteCover ? incomingCoverBlob : existingCombo.coverBlob,
                            coverThumbBlob: shouldWriteCover ? incomingThumbBlob : existingCombo.coverThumbBlob,
                            updatedAt: now,
                        });
                        await saveOutfitCombo(savedCombo);
                    } else {
                        savedCombo = existingCombo;
                    }
                } else {
                    savedCombo = normalizeOutfitCombo({
                        id: makeId('ocombo'),
                        name,
                        aliases: enforceBilingualAliases(incomingAliases, name),
                        style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                        prompt,
                        characterId: ownerChar?.id || '',
                        characterName: ownerChar?.name || String(input.characterName || '').trim(),
                        sourceName: String(input.sourceName || '').trim(),
                        coverBlob: incomingCoverBlob || null,
                        coverThumbBlob: incomingThumbBlob || null,
                        createdAt: now,
                        updatedAt: now,
                    });
                    await saveOutfitCombo(savedCombo);
                }
                if (action !== 'matched') {
                    app.outfitCombos = upsertInMemoryRecord(app.outfitCombos, savedCombo);
                }
                safeRefreshWardrobe(app, { kind: 'outfit_combo', id: savedCombo.id, action });
                return { ok: true, action, id: savedCombo.id, outfitCombo: savedCombo, outfit: savedCombo, characterId: ownerChar?.id || '' };
            }

            const [outfits, chars] = await Promise.all([
                Array.isArray(app.outfits) ? Promise.resolve(app.outfits) : getOutfits().then((v) => { app.outfits = v; return v; }),
                Array.isArray(app.characters) ? Promise.resolve(app.characters) : getCharacters().then((v) => { app.characters = v; return v; }),
            ]);
            const ownerChar = input.characterName
                ? findCharacterRecord(chars, input.characterName, cardKey, { cardOnly: false })
                : null;
            const rawPart = String(input.part || input.category || '').trim().toLowerCase();
            const category = OUTFIT_PART_IDS.includes(rawPart)
                ? rawPart
                : classifyOutfitPart(`${name} ${prompt}`);

            let existing = findPresetByNameOrAlias(outfits, name, incomingAliases);
            if (!existing && prompt) {
                const prefs = getExtractPrefs();
                const dupCheck = evaluatePresetDuplicate('outfit', { name, prompt, category, aliases: incomingAliases }, outfits, {
                    switches: prefs?.dedupSwitches || DEFAULT_DEDUP_SWITCHES,
                    dedupConfig: prefs?.dedupConfig || null,
                });
                if (dupCheck?.isDuplicate && dupCheck.matchedId) {
                    existing = outfits.find((o) => String(o.id) === String(dupCheck.matchedId)) || null;
                }
            }

            let savedOutfit = null;
            let action = 'created';
            if (existing) {
                action = 'matched';
                const mergedAliases = enforceBilingualAliases(
                    [...(existing.aliases || []), ...incomingAliases],
                    existing.name || name,
                );
                const shouldWriteCover = Boolean(incomingCoverBlob && (!hasCoverBlob(existing) || options.overwriteCover === true));
                const shouldUpdatePrompt = Boolean(prompt && (!String(existing.prompt || '').trim() || options.overwritePrompt === true));
                if (shouldWriteCover || shouldUpdatePrompt || mergedAliases.length !== (existing.aliases || []).length) {
                    action = 'updated';
                    savedOutfit = normalizeOutfit({
                        ...existing,
                        aliases: mergedAliases,
                        prompt: shouldUpdatePrompt ? prompt : existing.prompt,
                        previewBlob: shouldWriteCover ? incomingCoverBlob : existing.previewBlob,
                        previewThumbBlob: shouldWriteCover ? incomingThumbBlob : existing.previewThumbBlob,
                        updatedAt: now,
                    });
                    await saveOutfit(savedOutfit);
                } else {
                    savedOutfit = existing;
                }
            } else {
                savedOutfit = normalizeOutfit({
                    id: makeId('outfit'),
                    name,
                    aliases: enforceBilingualAliases(incomingAliases, name),
                    category,
                    style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                    prompt,
                    sourceType: input.sourceType || 'bridge',
                    sourceName: String(input.sourceName || '').trim(),
                    sourceCharacterId: ownerChar?.id || '',
                    sourceCharacterName: ownerChar?.name || String(input.characterName || '').trim(),
                    previewBlob: incomingCoverBlob || null,
                    previewThumbBlob: incomingThumbBlob || null,
                    createdAt: now,
                    updatedAt: now,
                });
                await saveOutfit(savedOutfit);
            }
            if (action !== 'matched') {
                app.outfits = upsertInMemoryRecord(app.outfits, savedOutfit);
            }

            // Link outfit to owner character's recommendedOutfitIds without overwriting any other field.
            if (ownerChar && savedOutfit?.id) {
                const recIds = Array.isArray(ownerChar.recommendedOutfitIds) ? [...ownerChar.recommendedOutfitIds] : [];
                if (!recIds.includes(savedOutfit.id)) {
                    recIds.push(savedOutfit.id);
                    const updatedOwner = {
                        ...ownerChar,
                        recommendedOutfitIds: recIds,
                        updatedAt: now,
                    };
                    await saveCharacter(updatedOwner);
                    app.characters = upsertInMemoryRecord(app.characters, updatedOwner);
                }
            }

            safeRefreshWardrobe(app, { kind: 'outfit', id: savedOutfit.id, action });
            return { ok: true, action, id: savedOutfit.id, outfit: savedOutfit, characterId: ownerChar?.id || '' };
        },

        async upsertScene(input = {}, options = {}) {
            const app = await ensureDataReady();
            const name = String(input.name || '').trim();
            const prompt = String(input.prompt || '').trim();
            if (!name) throw new Error('场景名称不能为空。');
            const scenes = Array.isArray(app.scenePresets)
                ? app.scenePresets
                : (app.scenePresets = await getScenePresets());
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];
            const existing = findPresetByNameOrAlias(scenes, name, incomingAliases);
            const category = String(input.category || '').trim()
                ? String(input.category).trim()
                : inferSceneCategory({ name, prompt, aliases: incomingAliases });
            const now = Date.now();
            const incomingCoverBlob = input.coverBlob instanceof Blob
                ? input.coverBlob
                : (input.coverDataUrl ? dataUrlToBlob(input.coverDataUrl) : null);
            const incomingThumbBlob = incomingCoverBlob
                ? await createImageThumbnail(incomingCoverBlob).catch(() => null)
                : null;

            if (existing) {
                const mergedAliases = enforceBilingualAliases(
                    [...(existing.aliases || []), ...incomingAliases],
                    existing.name || name,
                );
                const shouldWriteCover = Boolean(incomingCoverBlob && (!hasCoverBlob(existing) || options.overwriteCover === true));
                const existingPromptText = String(existing.prompt || existing.scene || '').trim();
                const shouldUpdatePrompt = Boolean(prompt && (!existingPromptText || options.overwritePrompt === true));
                const nextPrompt = shouldUpdatePrompt ? prompt : existingPromptText;
                const updated = normalizeScenePreset({
                    ...existing,
                    aliases: mergedAliases,
                    category: existing.category || category,
                    prompt: nextPrompt,
                    scene: nextPrompt,
                    coverBlob: shouldWriteCover ? incomingCoverBlob : existing.coverBlob,
                    coverThumbBlob: shouldWriteCover ? incomingThumbBlob : existing.coverThumbBlob,
                    updatedAt: now,
                });
                await saveScenePreset(updated);
                app.scenePresets = upsertInMemoryRecord(app.scenePresets, updated);
                safeRefreshWardrobe(app, { kind: 'scene', id: updated.id, action: 'updated' });
                return { ok: true, action: 'updated', id: updated.id, scene: updated };
            }

            const created = normalizeScenePreset({
                id: makeId('scene'),
                name,
                aliases: enforceBilingualAliases(incomingAliases, name),
                category,
                style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                prompt,
                scene: prompt,
                sourceName: String(input.sourceName || '').trim(),
                coverBlob: incomingCoverBlob || null,
                coverThumbBlob: incomingThumbBlob || null,
                createdAt: now,
                updatedAt: now,
            });
            await saveScenePreset(created);
            app.scenePresets = upsertInMemoryRecord(app.scenePresets, created);
            safeRefreshWardrobe(app, { kind: 'scene', id: created.id, action: 'created' });
            return { ok: true, action: 'created', id: created.id, scene: created };
        },

        async upsertPose(input = {}, options = {}) {
            const app = await ensureDataReady();
            const name = String(input.name || '').trim();
            const prompt = String(input.prompt || '').trim();
            if (!name) throw new Error('动作名称不能为空。');
            const poses = Array.isArray(app.posePresets)
                ? app.posePresets
                : (app.posePresets = await getPosePresets());
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];
            const existing = findPresetByNameOrAlias(poses, name, incomingAliases);
            const resolved = resolveBridgePoseCategoryAndScope({
                name,
                prompt,
                aliases: incomingAliases,
                category: input.category,
                actorScope: input.actorScope,
            });
            const category = resolved.category;
            const actorScope = resolved.actorScope;
            const now = Date.now();
            const incomingCoverBlob = input.coverBlob instanceof Blob
                ? input.coverBlob
                : (input.coverDataUrl ? dataUrlToBlob(input.coverDataUrl) : null);
            const incomingThumbBlob = incomingCoverBlob
                ? await createImageThumbnail(incomingCoverBlob).catch(() => null)
                : null;

            if (existing) {
                const mergedAliases = enforceBilingualAliases(
                    [...(existing.aliases || []), ...incomingAliases],
                    existing.name || name,
                );
                const shouldWriteCover = Boolean(incomingCoverBlob && (!hasCoverBlob(existing) || options.overwriteCover === true));
                const shouldUpdatePrompt = Boolean(prompt && (!String(existing.prompt || '').trim() || options.overwritePrompt === true));
                const existingValidCat = VALID_POSE_CATEGORY_IDS.has(String(existing.category || '').trim())
                    ? String(existing.category).trim()
                    : '';
                const nextActorScope = (input.actorScope === 'solo' || input.actorScope === 'multi')
                    ? input.actorScope
                    : (existing.actorScope === 'solo' || existing.actorScope === 'multi' ? existing.actorScope : actorScope);
                const updated = normalizePosePreset({
                    ...existing,
                    aliases: mergedAliases,
                    category: existingValidCat || category,
                    actorScope: nextActorScope,
                    prompt: shouldUpdatePrompt ? prompt : existing.prompt,
                    coverBlob: shouldWriteCover ? incomingCoverBlob : existing.coverBlob,
                    coverThumbBlob: shouldWriteCover ? incomingThumbBlob : existing.coverThumbBlob,
                    updatedAt: now,
                });
                await savePosePreset(updated);
                app.posePresets = upsertInMemoryRecord(app.posePresets, updated);
                safeRefreshWardrobe(app, { kind: 'pose', id: updated.id, action: 'updated' });
                return { ok: true, action: 'updated', id: updated.id, pose: updated };
            }

            const created = normalizePosePreset({
                id: makeId('pose'),
                name,
                aliases: enforceBilingualAliases(incomingAliases, name),
                category,
                actorScope,
                style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                prompt,
                sourceName: String(input.sourceName || '').trim(),
                coverBlob: incomingCoverBlob || null,
                coverThumbBlob: incomingThumbBlob || null,
                createdAt: now,
                updatedAt: now,
            });
            await savePosePreset(created);
            app.posePresets = upsertInMemoryRecord(app.posePresets, created);
            safeRefreshWardrobe(app, { kind: 'pose', id: created.id, action: 'created' });
            return { ok: true, action: 'created', id: created.id, pose: created };
        },

        getCharacterAppearanceSync(name, { includeBody = true } = {}) {
            const app = peekApp();
            const rec = findCharacterRecord(app?.characters || [], String(name || '').trim(), app?.currentStCardKey?.() || '', { cardOnly: false });
            if (!rec) return null;
            const appOnly = String(rec.appearance || '').trim();
            const bodyOnly = String(rec.body || '').trim();
            return {
                appearance: appOnly,
                body: bodyOnly,
                visualPrompt: composeCharacterVisualPrompt(rec, { includeBody }),
                prompt: composeCharacterVisualPrompt(rec, { includeBody: true }),
            };
        },

        async getCharacterByName(name, { cardOnly = true, includeCover = false } = {}) {
            const app = await ensureDataReady();
            const cardKey = app.currentStCardKey?.() || '';
            let chars = Array.isArray(app.characters) ? app.characters : null;
            let outfits = Array.isArray(app.outfits) ? app.outfits : null;
            if (!chars || !outfits) {
                const [dbChars, dbOutfits] = await Promise.all([
                    chars ? Promise.resolve(chars) : getCharacters(),
                    outfits ? Promise.resolve(outfits) : getOutfits(),
                ]);
                chars = Array.isArray(dbChars) ? dbChars : [];
                outfits = Array.isArray(dbOutfits) ? dbOutfits : [];
                app.characters = chars;
                app.outfits = outfits;
            }
            const rec = findCharacterRecord(chars, name, cardKey, { cardOnly });
            if (!rec) return null;
            const currentOutfitRec = rec.currentOutfitId
                ? outfits.find((o) => String(o.id) === String(rec.currentOutfitId)) || null
                : null;
            const out = {
                id: rec.id,
                name: rec.name,
                aliases: Array.isArray(rec.aliases) ? [...rec.aliases] : [],
                primaryAlias: String(rec.aliases?.[0] || rec.name || ''),
                gender: String(rec.gender || ''),
                worldTheme: String(rec.worldTheme || 'other'),
                style: String(rec.style || ''),
                appearance: String(rec.appearance || ''),
                body: String(rec.body || ''),
                visualPrompt: composeCharacterVisualPrompt(rec),
                dbZhBody: String(rec.dbZhBody || ''),
                pendingZhAppearance: String(rec.pendingZhAppearance || ''),
                pendingZhClothing: String(rec.pendingZhClothing || ''),
                summary: String(rec.summary || ''),
                boundLoras: Array.isArray(rec.boundLoras) ? rec.boundLoras.map((l) => ({ ...l })) : [],
                hasCover: hasCoverBlob(rec),
                hasRefImage: Boolean(rec.refImageBlob || rec.refImageThumbBlob),
                currentOutfitId: String(rec.currentOutfitId || ''),
                currentOutfit: currentOutfitRec
                    ? {
                        id: currentOutfitRec.id,
                        name: currentOutfitRec.name,
                        primaryAlias: String(currentOutfitRec.aliases?.[0] || currentOutfitRec.name || ''),
                        prompt: String(currentOutfitRec.prompt || ''),
                    }
                    : null,
                recommendedOutfitIds: Array.isArray(rec.recommendedOutfitIds) ? [...rec.recommendedOutfitIds] : [],
            };
            if (includeCover) {
                const blob = rec.coverBlob || rec.coverThumbBlob || null;
                out.coverDataUrl = blob ? await blobToDataUrl(blob) : '';
            }
            return out;
        },

        /* 6. Feature Toggles (Conflict Prevention) */

        async setFeatureToggle(key, enabled) {
            const app = peekApp();
            const flag = Boolean(enabled);
            if (key === 'chatIllustration') {
                saveChatIllustrationSettings({ enabled: flag });
                if (app?.booted) {
                    app.updateChatIllustHeaderToggle?.();
                    if (flag) app.remountAllChatIllustrations?.();
                    else app.clearAllChatIllustrationDom?.();
                    if (app.mounted && !app.root?.hidden && app.uiState?.().activeTab === 'settings') {
                        app.renderSettings?.({ preserveScroll: true });
                    }
                }
                return { ok: true, key, enabled: flag };
            }
            if (key === 'dbSync') {
                saveDbSyncSettings({ enabled: flag });
                if (app?.booted) {
                    if (flag) app.ensureDbSyncApiSubscription?.();
                    if (app.mounted && !app.root?.hidden && app.uiState?.().activeTab === 'settings') {
                        app.renderSettings?.({ preserveScroll: true });
                    }
                }
                return { ok: true, key, enabled: flag };
            }
            if (key === 'dynamicStateOverlay' || key === 'dynamicOverlay' || key === 'dynamic_state') {
                saveDynamicStateSettings({ enabled: flag });
                if (app?.booted) {
                    app.renderRpFloatWindow?.();
                    if (app.mounted && !app.root?.hidden && app.uiState?.().activeTab === 'settings') {
                        app.renderSettings?.({ preserveScroll: true });
                    }
                }
                return { ok: true, key: 'dynamicStateOverlay', enabled: flag };
            }
            throw new Error(`不支持的功能开关：${key}（仅支持 chatIllustration / dbSync / dynamicStateOverlay）。`);
        },

        /* 7. Companion UI Integration, Presets By Kind, Gallery, Style Rules & DB Sync */

        async openPromptHub(options = {}) {
            const app = await ensureDataReady();
            const { openPromptHubModal } = await import('./ui/promptHubModal.js');
            const inst = openPromptHubModal(app, options || {});
            return { ok: Boolean(inst), opened: Boolean(inst) };
        },
        async openInWorkbench({
            tab = 'workbench',
            characterName = '',
            positive = '',
            negative = '',
            outfitPrompt = '',
            scenePrompt = '',
            seed = null,
            profileId = '',
            openCharacterEditor = false,
            openCharacterDetail = false,
        } = {}) {
            const app = await readyApp();
            if (profileId && getProfiles()?.[profileId]) {
                if (typeof app.switchProfile === 'function') {
                    await app.switchProfile(profileId, { silent: true });
                } else {
                    setActiveProfile(profileId);
                    app.renderHeaderStatus?.();
                }
            }
            const targetTab = ['workbench', 'wardrobe', 'settings'].includes(String(tab || ''))
                ? String(tab)
                : 'workbench';
            let matchedCharacterId = '';
            let charRec = null;
            if (characterName) {
                const cardKey = app.currentStCardKey?.() || '';
                charRec = findCharacterRecord(app.characters || [], characterName, cardKey, { cardOnly: false });
                if (charRec) {
                    matchedCharacterId = charRec.id;
                    if (targetTab === 'wardrobe' && !openCharacterEditor) {
                        const prevUi = app.uiState?.() || {};
                        if (prevUi.activeCharacterId !== charRec.id || prevUi.wardrobeCharsCollapsed) {
                            if (typeof app.saveUi === 'function') {
                                app.saveUi?.({ activeCharacterId: charRec.id, wardrobeCharsCollapsed: false });
                            } else {
                                setUiState({ activeCharacterId: charRec.id, wardrobeCharsCollapsed: false });
                            }
                            app._wardrobeDirty = true;
                        }
                    }
                }
            }
            if (typeof app.open === 'function') {
                await app.open(targetTab);
            }
            if (app._lastActiveTab !== targetTab && typeof app.switchTab === 'function') {
                app.switchTab(targetTab);
            }
            if (targetTab === 'wardrobe' && !openCharacterEditor && typeof app.renderWardrobe === 'function' && app._wardrobeDirty) {
                // app.open(targetTab) already switches tab and renders wardrobe once when needed;
                // only render here if still dirty (already-open no-op path or mock host).
                app.renderWardrobe();
            }
            if (seed !== null && seed !== undefined && String(seed).trim() !== '') {
                const parsedSeed = Math.floor(Number(seed));
                if (Number.isFinite(parsedSeed) && parsedSeed >= 0) {
                    const fixedSeedStr = String(parsedSeed);
                    if (typeof app.saveUi === 'function') {
                        app.saveUi({ seedMode: 'fixed', fixedSeed: fixedSeedStr, lockLastSeed: false });
                    } else {
                        setUiState({ seedMode: 'fixed', fixedSeed: fixedSeedStr, lockLastSeed: false });
                    }
                    app.updateQuickDockSeedButton?.();
                }
            }
            let slotsUpdated = false;
            if (app.directorSlots && typeof app.directorSlots === 'object') {
                if (typeof outfitPrompt === 'string' && outfitPrompt.trim()) {
                    app.directorSlots.outfit = outfitPrompt.trim();
                    slotsUpdated = true;
                }
                if (typeof scenePrompt === 'string' && scenePrompt.trim()) {
                    app.directorSlots.scene = scenePrompt.trim();
                    slotsUpdated = true;
                }
            }
            if (slotsUpdated) {
                app.syncEditorFromDirectorSlots?.();
                app.renderDirectorBlocks?.();
                app.renderDirectorHeaderControls?.();
                app.renderQuickWorkbench?.();
            }
            if (typeof positive === 'string' && positive.trim()) {
                if (typeof app.setEditorText === 'function') {
                    app.setEditorText(positive);
                } else {
                    app.editorText = positive;
                }
            }
            if (typeof negative === 'string' && negative.trim()) {
                // `negative` is accepted for API compatibility; companion callers that
                // need a per-request negative prompt should pass it to `bridge.generate()`.
            }
            if (charRec) {
                if (openCharacterEditor && typeof app.openCharacterDialog === 'function') {
                    app.openCharacterDialog(charRec.id);
                } else if (targetTab === 'workbench') {
                    const prevIds = Array.isArray(app.pendingClassifyCharacterIds) ? app.pendingClassifyCharacterIds : [];
                    if (!prevIds.map(String).includes(String(charRec.id))) {
                        app.pendingClassifyCharacterIds = [...prevIds, charRec.id];
                    }
                    if (app.directorSlots && typeof app.directorSlots === 'object' && !(typeof positive === 'string' && positive.trim())) {
                        const primaryAlias = String(charRec.aliases?.[0] || charRec.name || '').trim();
                        if (primaryAlias && !String(app.directorSlots.character || '').trim()) {
                            app.directorSlots.character = `@${primaryAlias}`;
                            app.directorSlots.characterNames = [charRec.name];
                            app.directorSlots.primaryCharacterId = charRec.id;
                            app.syncEditorFromDirectorSlots?.();
                        }
                    }
                    app.renderDirectorBlocks?.();
                    app.renderDirectorHeaderControls?.();
                    app.renderQuickWorkbench?.();
                }
            }
            return { ok: true, tab: targetTab, characterId: matchedCharacterId };
        },

        async getPresetsByKindAsync(kind, opts = {}) {
            await ensureDataReady();
            return this.getPresetsByKind(kind, opts);
        },

        getPresetsByKind(kind, { characterName = '', cardOnly = false } = {}) {
            const app = peekApp();
            if (!app?.booted && !app?.dataReady) return [];
            const k = String(kind || '').trim();
            const cardKey = app.currentStCardKey?.() || '';
            const formatBasic = (item, itemKind, promptField = 'prompt') => ({
                kind: itemKind,
                id: String(item.id || ''),
                name: String(item.name || ''),
                aliases: Array.isArray(item.aliases) ? [...item.aliases] : [],
                primaryAlias: String(item.aliases?.[0] || item.name || ''),
                category: String(item.category || ''),
                style: String(item.style || ''),
                prompt: String(item[promptField] || item.prompt || ''),
                hasCover: hasCoverBlob(item),
            });

            if (k === 'character') {
                return (app.characters || [])
                    .filter((c) => !(cardOnly && c?.boundCardKey && cardKey && c.boundCardKey !== cardKey))
                    .map((c) => ({
                        ...formatBasic(c, 'character', 'appearance'),
                        gender: String(c.gender || ''),
                        summary: String(c.summary || ''),
                        hasBoundLoras: Array.isArray(c.boundLoras) && c.boundLoras.length > 0,
                        recommendedOutfitIds: Array.isArray(c.recommendedOutfitIds) ? [...c.recommendedOutfitIds] : [],
                    }));
            }
            if (k === 'recommended_outfit') {
                const charRec = characterName
                    ? findCharacterRecord(app.characters || [], characterName, cardKey, { cardOnly: false })
                    : null;
                if (!charRec) return [];
                const recSet = new Set((charRec.recommendedOutfitIds || []).map(String));
                return (app.outfits || [])
                    .filter((o) => recSet.has(String(o.id)) || normKey(o.sourceCharacterName) === normKey(charRec.name))
                    .map((o) => formatBasic(o, 'outfit', 'prompt'));
            }
            if (k === 'outfit') {
                return (app.outfits || []).map((o) => formatBasic(o, 'outfit', 'prompt'));
            }
            if (k === 'outfit_combo') {
                return (app.outfitCombos || []).map((o) => formatBasic(o, 'outfit_combo', 'prompt'));
            }
            if (k === 'pose') {
                return (app.posePresets || []).map((p) => formatBasic(p, 'pose', 'prompt'));
            }
            if (k === 'scene') {
                return (app.scenePresets || []).map((s) => ({
                    ...formatBasic(s, 'scene', 'prompt'),
                    prompt: String(s.prompt || s.scene || ''),
                }));
            }
            if (k === 'full_combo') {
                return (app.fullCombos || []).map((f) => {
                    const base = formatBasic(f, 'full_combo', 'prompt');
                    if (!base.prompt) {
                        base.prompt = [f.outfitSlot?.text, f.poseSlot?.text, f.sceneSlot?.text].filter(Boolean).join(', ');
                    }
                    return base;
                });
            }
            return [];
        },

        async getCharacterGallery(name, { limit = 16, offset = 0, excludeSources = [] } = {}) {
            return collectCharacterGalleryRecords(name, { limit, offset, excludeSources });
        },

        /**
         * Lightweight cursor-paginated gallery API for companion pickers.
         */
        async getGallery({ characterName = '', name = '', limit = 16, offset = 0, characterId = '', excludeSources = [] } = {}) {
            const wanted = String(characterName || name || '').trim();
            const maxItems = Math.max(1, Math.min(64, Number(limit) || 16));
            const skipCount = Math.max(0, Number(offset) || 0);
            const exList = (Array.isArray(excludeSources) ? excludeSources : [excludeSources]).map((s) => String(s || '').trim()).filter(Boolean);
            if (!wanted && !characterId) {
                const lockKey = `all|${maxItems}|${skipCount}|${exList.join(',')}`;
                if (_galleryInFlight.has(lockKey)) return _galleryInFlight.get(lockKey);
                const task = (async () => {
                    const recs = await getHistoryPage({
                        limit: maxItems,
                        offset: skipCount,
                        excludeSources: exList,
                    }).catch(() => []);
                    return Promise.all((recs || []).map((rec) => formatGalleryRecordLite(rec)));
                })();
                _galleryInFlight.set(lockKey, task);
                try {
                    return await task;
                } finally {
                    _galleryInFlight.delete(lockKey);
                }
            }
            const app = await ensureDataReady();
            let targetName = wanted;
            if (!targetName && characterId) {
                const match = (app.characters || []).find((c) => String(c?.id || '') === String(characterId));
                targetName = String(match?.name || '').trim();
            }
            if (!targetName) return [];
            const found = findCharacterRecord(app.characters || [], targetName, app.currentStCardKey?.() || '', { cardOnly: false });
            const canonicalName = String(found?.name || targetName);
            return collectCharacterGalleryRecords(canonicalName, { limit: maxItems, offset: skipCount, excludeSources: exList });
        },

        getStyleRules(style = '') {
            const app = peekApp();
            const fallbackStyle = typeof app?.directorStyle === 'function' ? app.directorStyle() : 'moss';
            const resolved = normalizeDirectorStyle(style || fallbackStyle, 'moss');
            const spec = getExtractStyle(resolved);
            const framingIds = ['closeup', 'halfbody', 'fullbody', 'lookback'];
            const framingMap = {};
            for (const fid of framingIds) {
                const tweak = DIRECTOR_TWEAKS.find((t) => t.id === fid);
                if (tweak) framingMap[fid] = String(tweak[resolved] || tweak.moss || '');
            }
            framingMap.avatar = framingMap.closeup || (resolved === 'moss' ? 'close-up head and shoulders portrait' : 'portrait, close-up, upper body');
            framingMap.default = resolved === 'moss' ? 'medium portrait shot' : 'portrait, solo';
            const emotionMap = resolved === 'moss'
                ? {
                    happy: 'warm gentle smile with relaxed bright eyes',
                    shy: 'faint blush across cheeks with averted shy gaze',
                    sad: 'downcast glistening eyes with subdued expression',
                    angry: 'furrowed brows with sharp intense glare',
                    aroused: 'flushed cheeks, parted lips, hazy half-lidded eyes',
                    '开心': 'warm joyful smile with bright sparkling eyes',
                    '害羞': 'soft blush across cheeks with shy averted gaze',
                    '愤怒': 'knitted brows with fierce angry glare and tense jaw',
                    '嫉妒': 'narrowed envious eyes with slight pout and guarded expression',
                    '傲娇': 'flushed cheeks with stubborn averted glance and slight pout',
                    '心虚': 'guilty darting eyes with awkward nervous sweat and pursed lips',
                    '紧张': 'wide uneasy eyes with slightly parted lips and stiff posture',
                    '不屑': 'cool disdainful sidelong glance with subtly raised chin and smirk',
                    '难过': 'downcast misty eyes with sorrowful subdued expression',
                    '惊讶': 'wide astonished eyes with slightly open mouth and raised brows',
                }
                : resolved === 'anima'
                    ? {
                        happy: 'gentle smile, happy expression',
                        shy: 'light blush, shy gaze, looking away',
                        sad: 'sad expression, glistening eyes',
                        angry: 'furrowed brows, angry glare',
                        aroused: 'blush, parted lips, half-closed eyes',
                        '开心': 'happy smile, bright eyes, cheerful expression',
                        '害羞': 'light blush, shy expression, averted eyes',
                        '愤怒': 'angry expression, furrowed brows, sharp glare',
                        '嫉妒': 'jealous glare, narrowed eyes, slight pout',
                        '傲娇': 'blushing pout, tsundere expression, looking away',
                        '心虚': 'guilty expression, glancing aside, sweatdrop',
                        '紧张': 'nervous expression, tense gaze, uneasy',
                        '不屑': 'scornful sidelong glance, cold smirk, disdainful',
                        '难过': 'sad downcast eyes, misty eyes, melancholic',
                        '惊讶': 'surprised expression, wide eyes, parted lips',
                    }
                    : {
                        happy: 'smile, gentle_smile, happy',
                        shy: 'blush, shy, looking_away',
                        sad: 'sad, glistening_eyes, downcast_eyes',
                        angry: 'angry, furrowed_brow, glare',
                        aroused: 'heavy_blush, parted_lips, half-closed_eyes',
                        '开心': 'happy, smile, bright_eyes',
                        '害羞': 'shy, blush, looking_away',
                        '愤怒': 'angry, furrowed_brow, glare',
                        '嫉妒': 'jealous, narrowed_eyes, pout, glare',
                        '傲娇': 'tsundere, blush, pout, looking_away',
                        '心虚': 'nervous, sweatdrop, looking_away, guilty',
                        '紧张': 'nervous, tense, wide_eyes, sweat',
                        '不屑': 'disdain, smirk, sidelong_glance, half-closed_eyes',
                        '难过': 'sad, downcast_eyes, teary_eyes',
                        '惊讶': 'surprised, wide_eyes, open_mouth, raised_eyebrows',
                    };
            return {
                style: resolved,
                label: spec.label,
                description: spec.description,
                rules: [...spec.rules],
                mossRules: resolved === 'moss' ? [...MOSS_EXTRACTION_RULES] : [],
                framingMap,
                emotionMap,
            };
        },

        async syncFromDatabase({ translateMissing = false, characterNames = null, waitIfBusy = true } = {}) {
            const app = await readyApp();
            if (typeof app.runDbAssetSync !== 'function') {
                return { ok: false, error: '当前版本未启用数据库资产同步引擎。' };
            }
            return app.runDbAssetSync({
                manual: true,
                translateMissing: Boolean(translateMissing),
                targetNames: Array.isArray(characterNames) && characterNames.length ? characterNames : null,
                silentToast: true,
                waitIfBusy: Boolean(waitIfBusy),
            });
        },

        async writeBackCharacterToDatabase(name) {
            const app = await readyApp();
            if (typeof app.writeBackCharacterToDatabase !== 'function') {
                return { ok: false, reason: 'unavailable' };
            }
            return app.writeBackCharacterToDatabase(name);
        },
    };
}
