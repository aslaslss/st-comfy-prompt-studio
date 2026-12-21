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
    getWorkflows,
    getAutoCoverConfig,
    getChatIllustrationSettings,
    saveChatIllustrationSettings,
    getAutoStorySyncSettings,
    saveAutoStorySyncSettings,
    getDbSyncSettings,
    saveDbSyncSettings,
    getExtractPrefs,
    setActiveProfile,
    makeId,
} from './profileManager.js';
import {
    getCharacters,
    saveCharacter,
    getOutfits,
    saveOutfit,
    getScenePresets,
    saveScenePreset,
    normalizeScenePreset,
    getPosePresets,
    savePosePreset,
    normalizePosePreset,
    addHistory,
    getHistory,
    getHistoryById,
} from './db.js';
import {
    normalizeCharacter,
    normalizeOutfit,
    OUTFIT_PART_IDS,
    classifyOutfitPart,
} from './wardrobe.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import {
    inferSceneCategory,
    inferPoseCategory,
    getExtractStyle,
    MOSS_EXTRACTION_RULES,
} from './extractPrompts.js';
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

function findCharacterRecord(characters, name, cardKey, { cardOnly = false } = {}) {
    const needle = normKey(name);
    if (!needle) return null;
    const list = Array.isArray(characters) ? characters : [];
    const isTagChar = (c) => String(c?.sourceType || '') === 'tag';
    // 1. Bound to current card + name/alias match
    if (cardKey) {
        const cardHit = list.find((c) => c?.boundCardKey === cardKey && collectNameKeys(c).has(needle));
        if (cardHit) return cardHit;
    }
    // 2. Unbound character + name/alias match (global Tag characters are skipped)
    const unboundHit = list.find((c) => !c?.boundCardKey && !isTagChar(c) && collectNameKeys(c).has(needle));
    if (unboundHit) return unboundHit;
    // 3. Any card fallback (unless cardOnly; global Tag characters are skipped)
    if (!cardOnly) {
        return list.find((c) => !isTagChar(c) && collectNameKeys(c).has(needle)) || null;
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

export function createBridgeApi({ getApp, ensureApp, version = '1.14.0' } = {}) {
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
        return (typeof getApp === 'function' ? getApp() : null)
            || (typeof ensureApp === 'function' ? ensureApp() : null)
            || null;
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
        return {
            ready: Boolean(app?.booted),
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
            profiles,
            characters,
            dbSync: {
                enabled: Boolean(dbSyncCfg.enabled),
                autoTranslateZh: Boolean(dbSyncCfg.autoTranslateZh),
                pendingZhCount,
                hasDrawAssetTable: Boolean(app?.dbSyncHasDrawAssetTable),
            },
            chatIllustrationEnabled: Boolean(getChatIllustrationSettings().enabled),
            autoStorySyncEnabled: Boolean(getAutoStorySyncSettings().enabled),
            autoCoverEnabled: Boolean(getAutoCoverConfig().enabled),
            queueLength: Number(queueStats.total || 0),
            activeJobs: Number(queueStats.active || 0),
        };
    }

    function buildAtCatalog(app, { cardOnly = false, kinds = null } = {}) {
        if (!app?.booted) return [];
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

    return {
        apiVersion: BRIDGE_API_VERSION,

        /* 1. Status, Profiles & Unified Language */

        getStatus() {
            const app = peekApp();
            if (!app?.booted) {
                readyApp().catch(() => {});
            }
            return buildStatusSnapshot(app);
        },

        async getStatusAsync() {
            const app = await readyApp();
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
            await readyApp();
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

        /* 2. @ Catalog & Expansion */

        getAtCatalog({ cardOnly = false, kinds = null } = {}) {
            const app = peekApp();
            if (!app?.booted) {
                readyApp().catch(() => {});
                return [];
            }
            return buildAtCatalog(app, { cardOnly, kinds });
        },

        async getAtCatalogAsync({ cardOnly = false, kinds = null } = {}) {
            const app = await readyApp();
            return buildAtCatalog(app, { cardOnly, kinds });
        },

        async expandAtText(text, { tempOverrides = {} } = {}) {
            const app = await readyApp();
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
                const app = await readyApp();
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

                const genOptions = {
                    mode: request.mode === 'outfit-only' ? 'outfit-only' : 'standard',
                    overridePositive: typeof request.positive === 'string' ? request.positive : '',
                    overrideNegative: typeof request.negative === 'string' && request.negative.trim() ? request.negative : undefined,
                    mergeNegative: true,
                    overrideWidth: request.width,
                    overrideHeight: request.height,
                    overrideProfileId: request.profileId || request.overrideProfileId || undefined,
                    overrideSeed: request.seed !== undefined && request.seed !== null ? Number(request.seed) : undefined,
                    characterIds,
                    extraPresetRefs,
                    source: String(request.source || 'bridge'),
                    taskType: String(request.taskType || ''),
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
            await readyApp();
            const id = String(historyId || '').trim();
            if (!id) return null;
            const rec = await getHistoryById(id).catch(() => null);
            const blob = rec?.images?.[0]?.blob || null;
            if (!blob) return null;
            return await blobToDataUrl(blob);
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
            const app = await readyApp();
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
            const app = await readyApp();
            const name = String(input.name || '').trim();
            if (!name) throw new Error('角色名称不能为空。');
            const cardKey = app.currentStCardKey?.() || '';
            const cardName = String(app.activeStCard?.cardName || '').trim();
            const chars = await getCharacters();
            const existing = findCharacterRecord(chars, name, cardKey, { cardOnly: false });
            const now = Date.now();
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];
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
                const incomingAppearance = String(input.appearance || '').trim();
                const keepExistingAppearance = Boolean(String(existing.appearance || '').trim());
                const nextAppearance = incomingAppearance && (!keepExistingAppearance || options.overwriteAppearance === true)
                    ? incomingAppearance
                    : existing.appearance;
                const incomingSummary = String(input.summary || '').trim();
                const nextSummary = incomingSummary && (!String(existing.summary || '').trim() || options.overwriteSummary === true)
                    ? incomingSummary
                    : existing.summary;
                const shouldWriteCover = Boolean(incomingCoverBlob && (!hasCoverBlob(existing) || options.overwriteCover === true));
                const keepUnboundTag = existing.sourceType === 'tag' && !existing.boundCardKey;
                const nextBoundCardKey = existing.boundCardKey || (keepUnboundTag ? '' : cardKey);

                const updated = normalizeCharacter({
                    ...existing,
                    aliases: mergedAliases,
                    gender: (existing.gender && existing.gender !== 'other') ? existing.gender : (input.gender || existing.gender || 'other'),
                    style: existing.style || input.style || 'moss',
                    appearance: nextAppearance,
                    summary: nextSummary,
                    sourceType: existing.sourceType || input.sourceType || 'bridge',
                    sourceName: existing.sourceName || input.sourceName || '',
                    boundCardKey: nextBoundCardKey,
                    boundCardName: existing.boundCardName || (nextBoundCardKey ? cardName : ''),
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
                await app.reloadWardrobeData?.().catch(() => {});
                safeRefreshWardrobe(app, { kind: 'character', id: updated.id, action: 'updated' });
                return { ok: true, action: 'updated', id: updated.id, character: updated };
            }

            const created = normalizeCharacter({
                id: makeId('char'),
                name,
                aliases: enforceBilingualAliases(incomingAliases, name),
                gender: input.gender || '',
                style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                appearance: String(input.appearance || '').trim(),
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
            await app.reloadWardrobeData?.().catch(() => {});
            safeRefreshWardrobe(app, { kind: 'character', id: created.id, action: 'created' });
            return { ok: true, action: 'created', id: created.id, character: created };
        },

        async upsertOutfit(input = {}, options = {}) {
            const app = await readyApp();
            const name = String(input.name || '').trim();
            const prompt = String(input.prompt || '').trim();
            if (!name) throw new Error('服装名称不能为空。');
            const cardKey = app.currentStCardKey?.() || '';
            const [outfits, chars] = await Promise.all([getOutfits(), getCharacters()]);
            const ownerChar = input.characterName
                ? findCharacterRecord(chars, input.characterName, cardKey, { cardOnly: false })
                : null;
            const rawPart = String(input.part || input.category || '').trim();
            const category = OUTFIT_PART_IDS.includes(rawPart)
                ? rawPart
                : classifyOutfitPart(`${name} ${prompt}`);
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];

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

            const now = Date.now();
            const incomingCoverBlob = input.coverBlob instanceof Blob
                ? input.coverBlob
                : (input.coverDataUrl ? dataUrlToBlob(input.coverDataUrl) : null);
            const incomingThumbBlob = incomingCoverBlob
                ? await createImageThumbnail(incomingCoverBlob).catch(() => null)
                : null;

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

            // Link outfit to owner character's recommendedOutfitIds without overwriting any other field.
            if (ownerChar && savedOutfit?.id) {
                const recIds = Array.isArray(ownerChar.recommendedOutfitIds) ? [...ownerChar.recommendedOutfitIds] : [];
                if (!recIds.includes(savedOutfit.id)) {
                    recIds.push(savedOutfit.id);
                    await saveCharacter({
                        ...ownerChar,
                        recommendedOutfitIds: recIds,
                        updatedAt: now,
                    });
                }
            }

            await app.reloadWardrobeData?.().catch(() => {});
            safeRefreshWardrobe(app, { kind: 'outfit', id: savedOutfit.id, action });
            return { ok: true, action, id: savedOutfit.id, outfit: savedOutfit, characterId: ownerChar?.id || '' };
        },

        async upsertScene(input = {}, options = {}) {
            const app = await readyApp();
            const name = String(input.name || '').trim();
            const prompt = String(input.prompt || '').trim();
            if (!name) throw new Error('场景名称不能为空。');
            const scenes = await getScenePresets();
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
                await app.reloadComboPresets?.().catch(() => {});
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
            await app.reloadComboPresets?.().catch(() => {});
            safeRefreshWardrobe(app, { kind: 'scene', id: created.id, action: 'created' });
            return { ok: true, action: 'created', id: created.id, scene: created };
        },

        async upsertPose(input = {}, options = {}) {
            const app = await readyApp();
            const name = String(input.name || '').trim();
            const prompt = String(input.prompt || '').trim();
            if (!name) throw new Error('动作名称不能为空。');
            const poses = await getPosePresets();
            const incomingAliases = Array.isArray(input.aliases) ? input.aliases : [];
            const existing = findPresetByNameOrAlias(poses, name, incomingAliases);
            const category = String(input.category || '').trim()
                ? String(input.category).trim()
                : inferPoseCategory({ name, prompt, aliases: incomingAliases });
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
                const updated = normalizePosePreset({
                    ...existing,
                    aliases: mergedAliases,
                    category: existing.category || category,
                    prompt: shouldUpdatePrompt ? prompt : existing.prompt,
                    coverBlob: shouldWriteCover ? incomingCoverBlob : existing.coverBlob,
                    coverThumbBlob: shouldWriteCover ? incomingThumbBlob : existing.coverThumbBlob,
                    updatedAt: now,
                });
                await savePosePreset(updated);
                await app.reloadComboPresets?.().catch(() => {});
                safeRefreshWardrobe(app, { kind: 'pose', id: updated.id, action: 'updated' });
                return { ok: true, action: 'updated', id: updated.id, pose: updated };
            }

            const created = normalizePosePreset({
                id: makeId('pose'),
                name,
                aliases: enforceBilingualAliases(incomingAliases, name),
                category,
                style: input.style || (typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss'),
                prompt,
                sourceName: String(input.sourceName || '').trim(),
                coverBlob: incomingCoverBlob || null,
                coverThumbBlob: incomingThumbBlob || null,
                createdAt: now,
                updatedAt: now,
            });
            await savePosePreset(created);
            await app.reloadComboPresets?.().catch(() => {});
            safeRefreshWardrobe(app, { kind: 'pose', id: created.id, action: 'created' });
            return { ok: true, action: 'created', id: created.id, pose: created };
        },

        async getCharacterByName(name, { cardOnly = true, includeCover = false } = {}) {
            const app = await readyApp();
            const cardKey = app.currentStCardKey?.() || '';
            const chars = await getCharacters();
            const rec = findCharacterRecord(chars, name, cardKey, { cardOnly });
            if (!rec) return null;
            const out = {
                id: rec.id,
                name: rec.name,
                aliases: Array.isArray(rec.aliases) ? [...rec.aliases] : [],
                primaryAlias: String(rec.aliases?.[0] || rec.name || ''),
                gender: String(rec.gender || ''),
                style: String(rec.style || ''),
                appearance: String(rec.appearance || ''),
                pendingZhAppearance: String(rec.pendingZhAppearance || ''),
                pendingZhClothing: String(rec.pendingZhClothing || ''),
                summary: String(rec.summary || ''),
                boundLoras: Array.isArray(rec.boundLoras) ? rec.boundLoras.map((l) => ({ ...l })) : [],
                hasCover: hasCoverBlob(rec),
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
            const app = await readyApp();
            const flag = Boolean(enabled);
            if (key === 'chatIllustration') {
                saveChatIllustrationSettings({ enabled: flag });
                app.updateChatIllustHeaderToggle?.();
                if (flag) app.remountAllChatIllustrations?.();
                else app.clearAllChatIllustrationDom?.();
                if (app.mounted && !app.root?.hidden && app.uiState?.().activeTab === 'settings') {
                    app.renderSettings?.({ preserveScroll: true });
                }
                return { ok: true, key, enabled: flag };
            }
            if (key === 'autoStorySync') {
                saveAutoStorySyncSettings({ enabled: flag });
                if (app.mounted && !app.root?.hidden) {
                    const tab = app.uiState?.().activeTab;
                    if (tab === 'wardrobe') app.renderWardrobe?.();
                    else if (tab === 'settings') app.renderSettings?.({ preserveScroll: true });
                }
                return { ok: true, key, enabled: flag };
            }
            if (key === 'dbSync') {
                saveDbSyncSettings({ enabled: flag });
                if (flag) app.ensureDbSyncApiSubscription?.();
                if (app.mounted && !app.root?.hidden && app.uiState?.().activeTab === 'settings') {
                    app.renderSettings?.({ preserveScroll: true });
                }
                return { ok: true, key, enabled: flag };
            }
            throw new Error(`不支持的功能开关：${key}（仅支持 chatIllustration / autoStorySync / dbSync）。`);
        },

        /* 7. Companion UI Integration, Presets By Kind, Gallery, Style Rules & DB Sync */

        async openInWorkbench({
            tab = 'workbench',
            characterName = '',
            positive = '',
            negative = '',
            profileId = '',
            openCharacterEditor = false,
        } = {}) {
            const app = await readyApp();
            if (profileId && getProfiles()?.[profileId]) {
                if (typeof app.switchProfile === 'function') {
                    await app.switchProfile(profileId);
                } else {
                    setActiveProfile(profileId);
                    app.renderHeaderStatus?.();
                }
            }
            const targetTab = ['workbench', 'wardrobe', 'settings'].includes(String(tab || ''))
                ? String(tab)
                : 'workbench';
            if (typeof app.open === 'function') {
                await app.open();
            }
            if (typeof app.switchTab === 'function') {
                app.switchTab(targetTab);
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
            let matchedCharacterId = '';
            if (characterName) {
                const cardKey = app.currentStCardKey?.() || '';
                const charRec = findCharacterRecord(app.characters || [], characterName, cardKey, { cardOnly: false });
                if (charRec) {
                    matchedCharacterId = charRec.id;
                    if (openCharacterEditor && typeof app.openCharacterDialog === 'function') {
                        app.openCharacterDialog(charRec.id);
                    } else if (targetTab === 'wardrobe') {
                        app.saveUi?.({ activeCharacterId: charRec.id, wardrobeCharsCollapsed: false });
                        app.renderWardrobe?.();
                    } else if (targetTab === 'workbench') {
                        const prevIds = Array.isArray(app.pendingClassifyCharacterIds) ? app.pendingClassifyCharacterIds : [];
                        if (!prevIds.map(String).includes(String(charRec.id))) {
                            app.pendingClassifyCharacterIds = [...prevIds, charRec.id];
                        }
                        app.renderDirectorHeaderControls?.();
                        app.renderQuickWorkbench?.();
                    }
                }
            }
            return { ok: true, tab: targetTab, characterId: matchedCharacterId };
        },

        getPresetsByKind(kind, { characterName = '', cardOnly = false } = {}) {
            const app = peekApp();
            if (!app?.booted) {
                readyApp().catch(() => {});
                return [];
            }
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

        async getCharacterGallery(name, { limit = 16 } = {}) {
            const app = await readyApp();
            const cardKey = app.currentStCardKey?.() || '';
            const charRec = findCharacterRecord(app.characters || [], name, cardKey, { cardOnly: false });
            const maxItems = Math.max(1, Math.min(64, Number(limit) || 16));
            if (!charRec) return [];
            const allHistory = await getHistory().catch(() => []);
            const matched = (allHistory || [])
                .filter((rec) => Array.isArray(rec?.characterIds) && rec.characterIds.map(String).includes(String(charRec.id)))
                .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
                .slice(0, maxItems);
            const items = [];
            for (const rec of matched) {
                const firstImg = rec.images?.[0] || null;
                const thumbBlob = firstImg?.thumbBlob || firstImg?.blob || null;
                const thumbDataUrl = thumbBlob ? await blobToDataUrl(thumbBlob).catch(() => '') : '';
                items.push({
                    historyId: String(rec.id || ''),
                    createdAt: Number(rec.createdAt || 0),
                    seed: Number(rec.seed ?? -1),
                    width: Number(rec.gen?.width || 0),
                    height: Number(rec.gen?.height || 0),
                    positive: String(rec.positive || ''),
                    negative: String(rec.negative || ''),
                    source: String(rec.source || ''),
                    taskType: String(rec.taskType || ''),
                    thumbDataUrl,
                });
            }
            return items;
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

        async syncFromDatabase({ translateMissing = false, characterNames = null } = {}) {
            const app = await readyApp();
            if (typeof app.runDbAssetSync !== 'function') {
                return { ok: false, error: '当前版本未启用数据库资产同步引擎。' };
            }
            return app.runDbAssetSync({
                manual: true,
                translateMissing: Boolean(translateMissing),
                targetNames: Array.isArray(characterNames) && characterNames.length ? characterNames : null,
                silentToast: true,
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
