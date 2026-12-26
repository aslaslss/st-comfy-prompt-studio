/**
 * IndexedDB storage for the large, non-settings data of Comfy Prompt Studio.
 *
 * Stores:
 *  - categories      tag categories (keyPath: id)
 *  - tags            tag cards (keyPath: id, index: categoryId)
 *  - promptPresets   editor prompt presets (keyPath: id)
 *  - history         generation history (keyPath: id, index: createdAt)
 *  - meta            small bookkeeping records (keyPath: key)
 *  - characters      character presets (keyPath: id)
 *  - outfits         outfit presets / wardrobe (keyPath: id, index: category)
 *
 * The extension settings (profiles, workflows, fixed prompts, trigger rules,
 * connection cache) live in SillyTavern.extensionSettings, not here.
 */

import {
    normalizeCharacter,
    normalizeOutfit,
    classifyOutfitPart,
    normalizeOutfitStyleTheme,
    inferOutfitStyleTheme,
    OUTFIT_COMBO_CATEGORIES,
    normalizeOutfitComboCategory,
    inferOutfitComboCategory,
    FULL_COMBO_CATEGORY_IDS,
    inferFullComboCategory,
    inferFullComboParticipantScope,
    normalizeParticipantScope,
    PARTICIPANT_SCOPE_IDS,
} from './wardrobe.js';
import { normalizeTagUsageLedger } from './dedupEngine.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import { inferPoseActorScope, inferPoseCategory, inferPoseParticipantScope } from './extractPrompts.js';

export const DB_NAME = 'st-comfy-prompt-studio';
// v2: adds the `packId` index on `tags` and `categories` so wordbook packs can
// be counted and uninstalled without scanning every record.
// v3: adds the `characters` and `outfits` stores for the character & wardrobe
// module. Both upgrades are purely additive (existing stores/records are
// untouched), and `onupgradeneeded` creates missing stores/indexes idempotently
// so a v1 or v2 database upgrades smoothly in one step.
// v4: adds `history.characterIds` / `history.outfitIds` multiEntry indexes for
// the character gallery, plus lightweight `thumbBlob` on history images and
// cover/preview blobs on characters/outfits (all additive).
// v5: adds `scenePresets` store for director console scene presets and preserves
// `workbenchSnapshot` on history records (all additive).
// v6: adds `outfitCombos` (服装搭配预设) and `fullCombos` (完整搭配预设) stores,
// and extends `scenePresets` records with type/items/prompt/cover fields while
// keeping legacy {name,scene,connectorScene,tweaks} records fully compatible.
// v7: adds `posePresets` (表情动作预设) store, adds `aliases` & category fields
// across preset stores, and makes `fullCombos` strictly character-free.
export const DB_VERSION = 7;
export const STORE_NAMES = Object.freeze({
    categories: 'categories',
    tags: 'tags',
    promptPresets: 'promptPresets',
    history: 'history',
    meta: 'meta',
    characters: 'characters',
    outfits: 'outfits',
    posePresets: 'posePresets',
    scenePresets: 'scenePresets',
    outfitCombos: 'outfitCombos',
    fullCombos: 'fullCombos',
});

const HISTORY_SOFT_LIMIT = 500;
let dbPromise = null;

/** Asks the browser for persistent storage so IndexedDB is not evicted under pressure. */
export async function requestPersistentStorage() {
    try {
        if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
        if (typeof navigator.storage.persisted === 'function' && await navigator.storage.persisted()) return true;
        return Boolean(await navigator.storage.persist());
    } catch {
        return false;
    }
}

/** Reports persistent-storage grant status and usage/quota estimates (MB). */
export async function getStoragePersistenceInfo() {
    const out = { supported: false, persisted: false, usage: 0, quota: 0, usageMB: 0, quotaMB: 0 };
    try {
        if (typeof navigator === 'undefined' || !navigator.storage) return out;
        out.supported = typeof navigator.storage.persist === 'function' || typeof navigator.storage.persisted === 'function';
        if (typeof navigator.storage.persisted === 'function') {
            out.persisted = Boolean(await navigator.storage.persisted());
        }
        if (typeof navigator.storage.estimate === 'function') {
            const est = await navigator.storage.estimate();
            out.usage = Number(est?.usage) || 0;
            out.quota = Number(est?.quota) || 0;
            out.usageMB = Math.round((out.usage / 1048576) * 100) / 100;
            out.quotaMB = Math.round((out.quota / 1048576) * 100) / 100;
        }
    } catch {
        // ignore unsupported / denied storage APIs
    }
    return out;
}

function ensureIndexedDb() {
    if (typeof indexedDB === 'undefined' || !indexedDB) {
        throw new Error('当前浏览器不支持 IndexedDB，标签库与历史记录无法保存。');
    }
}

function openDatabase() {
    if (dbPromise) {
        return dbPromise;
    }
    ensureIndexedDb();
    // First DB open: silently request persistent storage (never blocks / never throws).
    try { requestPersistentStorage().catch(() => {}); } catch { /* ignore */ }
    dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            const upgradeTx = request.transaction;
            let categoryStore;
            let tagStore;
            if (!db.objectStoreNames.contains(STORE_NAMES.categories)) {
                categoryStore = db.createObjectStore(STORE_NAMES.categories, { keyPath: 'id' });
            } else {
                categoryStore = upgradeTx.objectStore(STORE_NAMES.categories);
            }
            if (!categoryStore.indexNames.contains('packId')) {
                categoryStore.createIndex('packId', 'packId', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.tags)) {
                tagStore = db.createObjectStore(STORE_NAMES.tags, { keyPath: 'id' });
                tagStore.createIndex('categoryId', 'categoryId', { unique: false });
            } else {
                tagStore = upgradeTx.objectStore(STORE_NAMES.tags);
            }
            if (!tagStore.indexNames.contains('packId')) {
                tagStore.createIndex('packId', 'packId', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.promptPresets)) {
                const store = db.createObjectStore(STORE_NAMES.promptPresets, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.history)) {
                const store = db.createObjectStore(STORE_NAMES.history, { keyPath: 'id' });
                store.createIndex('createdAt', 'createdAt', { unique: false });
                store.createIndex('characterIds', 'characterIds', { unique: false, multiEntry: true });
                store.createIndex('outfitIds', 'outfitIds', { unique: false, multiEntry: true });
            } else {
                const historyStore = upgradeTx.objectStore(STORE_NAMES.history);
                if (!historyStore.indexNames.contains('characterIds')) {
                    historyStore.createIndex('characterIds', 'characterIds', { unique: false, multiEntry: true });
                }
                if (!historyStore.indexNames.contains('outfitIds')) {
                    historyStore.createIndex('outfitIds', 'outfitIds', { unique: false, multiEntry: true });
                }
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.meta)) {
                db.createObjectStore(STORE_NAMES.meta, { keyPath: 'key' });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.characters)) {
                const store = db.createObjectStore(STORE_NAMES.characters, { keyPath: 'id' });
                store.createIndex('name', 'name', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.outfits)) {
                const store = db.createObjectStore(STORE_NAMES.outfits, { keyPath: 'id' });
                store.createIndex('category', 'category', { unique: false });
                store.createIndex('sourceCharacterId', 'sourceCharacterId', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.posePresets)) {
                const store = db.createObjectStore(STORE_NAMES.posePresets, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
                store.createIndex('category', 'category', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.scenePresets)) {
                const store = db.createObjectStore(STORE_NAMES.scenePresets, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.outfitCombos)) {
                const store = db.createObjectStore(STORE_NAMES.outfitCombos, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.fullCombos)) {
                const store = db.createObjectStore(STORE_NAMES.fullCombos, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
        };
        request.onblocked = () => {
            dbPromise = null;
            reject(new Error('IndexedDB 升级被另一个页面占用，请关闭其他酒馆页面后重试。'));
        };
        request.onerror = () => {
            dbPromise = null;
            reject(request.error || new Error('IndexedDB 打开失败。'));
        };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => {
                try {
                    db.close();
                } catch {
                    // ignore
                }
                dbPromise = null;
            };
            resolve(db);
        };
    });
    return dbPromise;
}

function makeRequestPromise(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB 请求失败。'));
    });
}

function transactionDone(tx) {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('IndexedDB 事务失败。'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB 事务被取消。'));
    });
}

/**
 * Runs one read/write transaction over a single object store.
 * @template T
 * @param {string} storeName
 * @param {IDBTransactionMode} mode
 * @param {(store: IDBObjectStore, tx: IDBTransaction) => Promise<T>|T} handler
 * @returns {Promise<T>}
 */
async function withStore(storeName, mode, handler) {
    const db = await openDatabase();
    const tx = db.transaction(storeName, mode);
    const done = transactionDone(tx);
    const store = tx.objectStore(storeName);
    let result;
    try {
        result = await handler(store, tx);
    } catch (error) {
        try {
            tx.abort();
        } catch {
            // already finished
        }
        throw error;
    }
    await done;
    return result;
}

export async function getAll(storeName) {
    return withStore(storeName, 'readonly', (store) => makeRequestPromise(store.getAll()));
}

export async function getRecord(storeName, key) {
    return withStore(storeName, 'readonly', (store) => makeRequestPromise(store.get(key)));
}

export async function putRecord(storeName, value) {
    return withStore(storeName, 'readwrite', (store) => makeRequestPromise(store.put(value)));
}

export async function bulkPut(storeName, values) {
    const list = Array.isArray(values) ? values : [];
    if (!list.length) {
        return 0;
    }
    return withStore(storeName, 'readwrite', async (store) => {
        for (const value of list) {
            // Fire requests synchronously inside the transaction, then await the last one.
            store.put(value);
        }
        return list.length;
    });
}

function yieldToMainThread() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Writes a large list in separate transactions so the UI can repaint between
 * chunks. Used by the tag importer and wordbook pack installer.
 *
 * @param {string} storeName
 * @param {object[]} values
 * @param {{chunkSize?: number, onProgress?: (written: number, total: number) => void}} options
 * @returns {Promise<number>} number of records written
 */
export async function bulkPutChunked(storeName, values, { chunkSize = 400, onProgress = null } = {}) {
    const list = Array.isArray(values) ? values : [];
    const size = Math.max(1, Math.min(5000, Number(chunkSize) || 400));
    let written = 0;
    for (let start = 0; start < list.length; start += size) {
        const chunk = list.slice(start, start + size);
        await withStore(storeName, 'readwrite', (store) => {
            for (const value of chunk) store.put(value);
            return chunk.length;
        });
        written += chunk.length;
        if (typeof onProgress === 'function') {
            try {
                onProgress(written, list.length);
            } catch {
                // progress listeners must never abort an import
            }
        }
        if (start + size < list.length) {
            // Give the browser a chance to paint progress and handle input.
            await yieldToMainThread();
        }
    }
    return written;
}

export async function deleteRecord(storeName, key) {
    return withStore(storeName, 'readwrite', (store) => makeRequestPromise(store.delete(key)));
}

/**
 * Deletes every tag that was imported by a wordbook pack (`tag.packId === packId`).
 * Uses the `packId` index; falls back to a full scan when the index is missing.
 * @returns {Promise<number>} deleted count
 */
export async function deleteTagsByPack(packId) {
    const id = String(packId || '').trim();
    if (!id) return 0;
    const db = await openDatabase();
    const tx = db.transaction(STORE_NAMES.tags, 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore(STORE_NAMES.tags);
    let deleted = 0;
    const deleteKeys = (keys) => {
        for (const key of keys) {
            store.delete(key);
            deleted += 1;
        }
    };
    if (store.indexNames.contains('packId')) {
        const keys = await makeRequestPromise(store.index('packId').getAllKeys(IDBKeyRange.only(id)));
        deleteKeys(keys);
    } else {
        const all = await makeRequestPromise(store.getAll());
        deleteKeys(all.filter((tag) => tag?.packId === id).map((tag) => tag.id));
    }
    await done;
    return deleted;
}

/**
 * @returns {Promise<Record<string, number>>} packId → number of tags
 */
export async function getPackTagCounts() {
    const tags = await getAll(STORE_NAMES.tags);
    const counts = {};
    for (const tag of tags) {
        const packId = String(tag?.packId || '').trim();
        if (!packId) continue;
        counts[packId] = (counts[packId] || 0) + 1;
    }
    return counts;
}

/**
 * Deletes categories by id (used when uninstalling a pack; the caller is
 * responsible for making sure they are empty first).
 * @returns {Promise<number>}
 */
export async function deleteCategoriesByIds(ids) {
    const unique = Array.from(new Set((ids || []).filter(Boolean)));
    if (!unique.length) return 0;
    return withStore(STORE_NAMES.categories, 'readwrite', (store) => {
        for (const id of unique) store.delete(id);
        return unique.length;
    });
}

export async function clearStore(storeName) {
    return withStore(storeName, 'readwrite', (store) => makeRequestPromise(store.clear()));
}

export async function countRecords(storeName) {
    return withStore(storeName, 'readonly', (store) => makeRequestPromise(store.count()));
}

export async function getMeta(key, fallback = null) {
    const record = await getRecord(STORE_NAMES.meta, key);
    return record ? record.value : fallback;
}

export async function setMeta(key, value) {
    return putRecord(STORE_NAMES.meta, { key, value });
}

/* -------------------------------------------------------------------------- */
/* Tag library                                                                 */
/* -------------------------------------------------------------------------- */

export async function getCategories() {
    const categories = await getAll(STORE_NAMES.categories);
    return categories.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}

export async function saveCategory(category) {
    return putRecord(STORE_NAMES.categories, category);
}

export async function deleteCategoryWithTags(categoryId) {
    const db = await openDatabase();
    const tx = db.transaction([STORE_NAMES.categories, STORE_NAMES.tags], 'readwrite');
    const done = transactionDone(tx);
    const categoryStore = tx.objectStore(STORE_NAMES.categories);
    const tagStore = tx.objectStore(STORE_NAMES.tags);
    categoryStore.delete(categoryId);
    const index = tagStore.index('categoryId');
    const keysRequest = index.getAllKeys(IDBKeyRange.only(categoryId));
    const keys = await makeRequestPromise(keysRequest);
    for (const key of keys) {
        tagStore.delete(key);
    }
    await done;
    return keys.length;
}

export async function getTags() {
    return getAll(STORE_NAMES.tags);
}

export async function getTagsByCategory(categoryId) {
    return withStore(STORE_NAMES.tags, 'readonly', (store) => {
        const index = store.index('categoryId');
        return makeRequestPromise(index.getAll(IDBKeyRange.only(categoryId)));
    });
}

export async function saveTag(tag) {
    return putRecord(STORE_NAMES.tags, tag);
}

export async function saveTags(tags) {
    return bulkPut(STORE_NAMES.tags, tags);
}

export async function deleteTag(tagId) {
    return deleteRecord(STORE_NAMES.tags, tagId);
}

export async function deleteTags(tagIds) {
    const ids = Array.from(new Set((tagIds || []).filter(Boolean)));
    if (!ids.length) {
        return 0;
    }
    return withStore(STORE_NAMES.tags, 'readwrite', async (store) => {
        for (const id of ids) {
            store.delete(id);
        }
        return ids.length;
    });
}

/* -------------------------------------------------------------------------- */
/* Editor prompt presets                                                       */
/* -------------------------------------------------------------------------- */

export async function getPromptPresets() {
    return getAll(STORE_NAMES.promptPresets);
}

export async function savePromptPreset(preset) {
    return putRecord(STORE_NAMES.promptPresets, preset);
}

export async function deletePromptPreset(presetId) {
    return deleteRecord(STORE_NAMES.promptPresets, presetId);
}

/* -------------------------------------------------------------------------- */
/* Generation history                                                         */
/* -------------------------------------------------------------------------- */

async function pruneHistoryTo(limit = HISTORY_SOFT_LIMIT) {
    const all = await getAll(STORE_NAMES.history);
    if (all.length <= limit) {
        return 0;
    }
    const [characters, outfits] = await Promise.all([
        getAll(STORE_NAMES.characters),
        getAll(STORE_NAMES.outfits),
    ]);
    const protectedIds = new Set();
    for (const character of characters || []) {
        const id = String(character?.coverHistoryId || '').trim();
        if (id) protectedIds.add(id);
    }
    for (const outfit of outfits || []) {
        const id = String(outfit?.previewHistoryId || '').trim();
        if (id) protectedIds.add(id);
    }
    const sorted = all.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    const removable = sorted.filter((record) => !protectedIds.has(String(record?.id || '')));
    const overflow = removable.slice(0, Math.max(0, all.length - limit));
    if (!overflow.length) return 0;
    return withStore(STORE_NAMES.history, 'readwrite', async (store) => {
        for (const record of overflow) {
            store.delete(record.id);
        }
        return overflow.length;
    });
}

/**
 * Adds a history record. If the browser quota is exceeded, retries once without
 * the image blobs so at least the parameters and prompt survive.
 * @returns {Promise<{record: object, imagesDropped: boolean}>}
 */
export async function addHistory(record) {
    const normalized = {
        ...record,
        characterIds: Array.isArray(record?.characterIds) ? record.characterIds.map(String).filter(Boolean) : [],
        outfitIds: Array.isArray(record?.outfitIds) ? record.outfitIds.map(String).filter(Boolean) : [],
    };
    try {
        await putRecord(STORE_NAMES.history, normalized);
        await pruneHistoryTo(HISTORY_SOFT_LIMIT);
        return { record: normalized, imagesDropped: false };
    } catch (error) {
        const isQuota = error && (error.name === 'QuotaExceededError' || error.code === 22);
        if (!isQuota) {
            throw error;
        }
        const fallback = {
            ...normalized,
            images: (normalized.images || []).map((image) => ({ ...image, blob: null, thumbBlob: null })),
            imagesDropped: true,
        };
        await putRecord(STORE_NAMES.history, fallback);
        return { record: fallback, imagesDropped: true };
    }
}

export async function getHistory() {
    const history = await getAll(STORE_NAMES.history);
    return history.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}

/**
 * Cursor-paginated reverse-chronological history query.
 * Scans `createdAt` index in `'prev'` order and stops as soon as `limit` matching
 * records are collected, avoiding full-store `getAll()` Blob scans.
 */
export async function getHistoryPage({ limit = 16, offset = 0, characterId = '', excludeSources = [] } = {}) {
    const maxItems = Math.max(1, Math.min(64, Number(limit) || 16));
    const skipCount = Math.max(0, Number(offset) || 0);
    const charIdStr = String(characterId || '').trim();
    const excluded = new Set(
        (Array.isArray(excludeSources) ? excludeSources : [excludeSources])
            .map((s) => String(s || '').trim().toLowerCase())
            .filter(Boolean),
    );
    return withStore(STORE_NAMES.history, 'readonly', (store) => new Promise((resolve, reject) => {
        const items = [];
        let matchedSoFar = 0;
        let settled = false;
        const finish = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
        };
        const source = store.indexNames && store.indexNames.contains('createdAt')
            ? store.index('createdAt')
            : store;
        let req;
        try {
            req = source.openCursor(null, 'prev');
        } catch (err) {
            // Fallback for minimal mock IDB stores without openCursor
            const getAllReq = store.getAll();
            getAllReq.onsuccess = () => {
                const all = (Array.isArray(getAllReq.result) ? getAllReq.result : [])
                    .sort((a, b) => (Number(b?.createdAt) || 0) - (Number(a?.createdAt) || 0));
                const filtered = all.filter((rec) => {
                    if (!rec) return false;
                    if (charIdStr && !(Array.isArray(rec.characterIds) && rec.characterIds.map(String).includes(charIdStr))) return false;
                    if (excluded.size && excluded.has(String(rec.source || '').trim().toLowerCase())) return false;
                    return true;
                });
                finish(filtered.slice(skipCount, skipCount + maxItems));
            };
            getAllReq.onerror = () => reject(getAllReq.error || err);
            return;
        }
        req.onsuccess = (ev) => {
            const cursor = ev.target?.result || req.result;
            if (!cursor) {
                finish(items);
                return;
            }
            const rec = cursor.value;
            let ok = Boolean(rec);
            if (ok && charIdStr) {
                ok = Array.isArray(rec.characterIds) && rec.characterIds.map(String).includes(charIdStr);
            }
            if (ok && excluded.size) {
                ok = !excluded.has(String(rec.source || '').trim().toLowerCase());
            }
            if (ok) {
                if (matchedSoFar >= skipCount) {
                    items.push(rec);
                }
                matchedSoFar += 1;
                if (items.length >= maxItems) {
                    finish(items);
                    return;
                }
            }
            cursor.continue();
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB 游标分页读取历史失败。'));
    }));
}

export async function getHistoryById(historyId) {
    if (!historyId) return null;
    return getRecord(STORE_NAMES.history, String(historyId));
}

export async function deleteHistory(historyId) {
    return deleteRecord(STORE_NAMES.history, historyId);
}

export async function clearHistory() {
    return clearStore(STORE_NAMES.history);
}

/* -------------------------------------------------------------------------- */
/* Director scene presets (片场预设)                                           */
/* -------------------------------------------------------------------------- */

const SCENE_PRESET_TYPES = ['scene', 'action', 'lighting', 'combo'];

export const POSE_PRESET_CATEGORIES = Object.freeze(['expression', 'daily', 'ancient_action', 'intimate', 'nsfw', 'fetish', 'other']);
export const POSE_PARTICIPANT_SCOPES = Object.freeze(['solo', 'duo', 'multi']);
export const SCENE_PRESET_CATEGORIES = Object.freeze(['modern_indoor', 'modern_outdoor', 'ancient', 'fantasy', 'intimate', 'lighting', 'other']);
export const LEGACY_SCENE_CATEGORY_MAP = Object.freeze({ indoor: 'modern_indoor', outdoor: 'modern_outdoor', camera: 'lighting' });
const ALLOWED_SCENE_CATEGORY_VALUES = Object.freeze([...SCENE_PRESET_CATEGORIES, 'indoor', 'outdoor', 'camera']);
export const OUTFIT_COMBO_CATEGORY_IDS = Object.freeze(OUTFIT_COMBO_CATEGORIES.map((item) => item.id));

/** Maps legacy scene category ids to the v2.5 7-class grouping (UI filter / smart reclassify). */
export function normalizeSceneCategoryGroup(value) {
    const id = String(value || '').trim().toLowerCase();
    return LEGACY_SCENE_CATEGORY_MAP[id] || (SCENE_PRESET_CATEGORIES.includes(id) ? id : 'other');
}

export function normalizePresetAliases(raw, primaryName = '') {
    return enforceBilingualAliases(raw, primaryName);
}

export function normalizePosePreset(preset = {}) {
    const now = Date.now();
    const style = ['moss', 'tag', 'anima', 'nai'].includes(preset?.style) ? preset.style : 'moss';
    const prompt = String(preset?.prompt || preset?.scene || '').trim();
    const name = String(preset?.name || '未命名表情动作').trim() || '未命名表情动作';
    const rawCat = String(preset?.category || '').trim().toLowerCase();
    const isLegacyDuoCat = rawCat === 'duo' || rawCat === '双人动作' || rawCat === '双人';
    let category;
    if (POSE_PRESET_CATEGORIES.includes(rawCat)) {
        category = rawCat;
    } else if (isLegacyDuoCat) {
        // Legacy `category: 'duo'` migration: move duo info to participantScope and
        // re-derive the orthogonal content category from the prompt/name.
        const inferred = inferPoseCategory({ name, prompt, aliases: preset?.aliases, category: '' });
        category = POSE_PRESET_CATEGORIES.includes(inferred) ? inferred : 'intimate';
    } else {
        const numericAliases = { '表情': 'expression', '日常': 'daily', '古风': 'ancient_action', '古典': 'ancient_action', '战斗': 'ancient_action', '亲密': 'intimate', '情趣': 'fetish', 'nsfw动作': 'nsfw' };
        const mapped = numericAliases[rawCat] || '';
        category = POSE_PRESET_CATEGORIES.includes(mapped) ? mapped : 'daily';
    }
    let participantScope = '';
    if (preset?.participantScope && PARTICIPANT_SCOPE_IDS.includes(String(preset.participantScope).toLowerCase())) {
        participantScope = String(preset.participantScope).toLowerCase();
    } else if (preset?.actorScope === 'duo') {
        participantScope = 'duo';
    } else if (isLegacyDuoCat) {
        participantScope = 'duo';
    } else {
        participantScope = inferPoseParticipantScope({ name, category, prompt, aliases: preset?.aliases, actorScope: preset?.actorScope });
    }
    if (!PARTICIPANT_SCOPE_IDS.includes(participantScope)) participantScope = 'solo';
    // Legacy `actorScope` field kept in sync for statusbar / external bridge compatibility.
    const actorScope = (preset?.actorScope === 'solo' || preset?.actorScope === 'multi')
        ? preset.actorScope
        : (participantScope === 'solo' ? 'solo' : 'multi');
    return {
        id: String(preset?.id || `pose_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name,
        category,
        participantScope,
        actorScope,
        style,
        prompt,
        sourceName: String(preset?.sourceName || '').trim(),
        aliases: normalizePresetAliases(preset?.aliases, name),
        dedupSig: preset?.dedupSig && typeof preset.dedupSig === 'object' ? { ...preset.dedupSig } : null,
        items: Array.isArray(preset?.items)
            ? preset.items.map((item) => (typeof item === 'string' ? { kind: 'tag', text: item } : item)).filter((item) => item && (item.text || item.id))
            : [],
        coverBlob: preset?.coverBlob || null,
        coverThumbBlob: preset?.coverThumbBlob || null,
        createdAt: Number(preset?.createdAt) || Number(preset?.updatedAt) || now,
        updatedAt: Number(preset?.updatedAt) || now,
    };
}

export async function getPosePresets() {
    const list = await getAll(STORE_NAMES.posePresets);
    return list
        .map((item) => normalizePosePreset(item))
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export async function savePosePreset(preset) {
    const record = normalizePosePreset(preset);
    await putRecord(STORE_NAMES.posePresets, record);
    return record;
}

export async function deletePosePreset(presetId) {
    return deleteRecord(STORE_NAMES.posePresets, presetId);
}

export async function clearPosePresets() {
    return clearStore(STORE_NAMES.posePresets);
}

/**
 * Idempotent v6 -> v7 migration: moves legacy scenePresets with type==='action'
 * into the dedicated posePresets store once, preserving cover blobs.
 */
export async function migrateLegacyActionScenePresets() {
    const migrated = await getMeta('migratedActionPosesV7', false);
    if (migrated) return { migrated: 0 };
    const scenes = await getAll(STORE_NAMES.scenePresets);
    const legacyActions = scenes.filter((item) => item?.type === 'action');
    if (!legacyActions.length) {
        await setMeta('migratedActionPosesV7', true);
        return { migrated: 0 };
    }
    const existingPoses = await getAll(STORE_NAMES.posePresets);
    const existingNames = new Set(existingPoses.map((p) => String(p?.name || '').trim().toLowerCase()));
    let count = 0;
    for (const item of legacyActions) {
        const key = String(item.name || '').trim().toLowerCase();
        if (!existingNames.has(key)) {
            await putRecord(STORE_NAMES.posePresets, normalizePosePreset({
                id: `pose_mig_${item.id}`,
                name: item.name,
                category: 'daily',
                style: item.style || 'moss',
                prompt: item.prompt || item.scene || '',
                aliases: item.aliases || [],
                items: item.items || [],
                coverBlob: item.coverBlob || null,
                coverThumbBlob: item.coverThumbBlob || null,
                createdAt: item.createdAt || item.updatedAt,
                updatedAt: item.updatedAt,
            }));
            existingNames.add(key);
            count += 1;
        }
        await deleteRecord(STORE_NAMES.scenePresets, item.id);
    }
    await setMeta('migratedActionPosesV7', true);
    return { migrated: count };
}

export function normalizeScenePreset(preset = {}) {
    const now = Date.now();
    const type = SCENE_PRESET_TYPES.includes(preset?.type) ? preset.type : 'scene';
    const fallbackCategory = type === 'lighting' ? 'lighting' : (type === 'combo' ? 'other' : 'modern_indoor');
    const rawSceneCat = String(preset?.category || '').trim().toLowerCase();
    // Accept legacy ids (indoor / outdoor / camera) verbatim for lossless old-data
    // compatibility; UI filtering groups them via normalizeSceneCategoryGroup().
    const category = ALLOWED_SCENE_CATEGORY_VALUES.includes(rawSceneCat) ? rawSceneCat : fallbackCategory;
    const style = ['moss', 'tag', 'anima', 'nai'].includes(preset?.style) ? preset.style : 'moss';
    const name = String(preset?.name || '未命名场景').trim() || '未命名场景';
    return {
        id: String(preset?.id || `scene_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name,
        type,
        category,
        style,
        sourceName: String(preset?.sourceName || '').trim(),
        aliases: normalizePresetAliases(preset?.aliases, name),
        dedupSig: preset?.dedupSig && typeof preset.dedupSig === 'object' ? { ...preset.dedupSig } : null,
        scene: String(preset?.scene || preset?.prompt || '').trim(),
        prompt: String(preset?.prompt || preset?.scene || '').trim(),
        connectorScene: String(preset?.connectorScene || ', '),
        tweaks: Array.isArray(preset?.tweaks) ? preset.tweaks.map(String).filter(Boolean) : [],
        items: Array.isArray(preset?.items)
            ? preset.items.map((item) => (typeof item === 'string' ? { kind: 'tag', text: item } : item)).filter((item) => item && (item.text || item.id))
            : [],
        coverBlob: preset?.coverBlob || null,
        coverThumbBlob: preset?.coverThumbBlob || null,
        updatedAt: Number(preset?.updatedAt) || now,
        createdAt: Number(preset?.createdAt) || Number(preset?.updatedAt) || now,
    };
}

export async function getScenePresets() {
    const list = await getAll(STORE_NAMES.scenePresets);
    return list
        .map((item) => normalizeScenePreset(item))
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export async function saveScenePreset(preset) {
    const record = normalizeScenePreset(preset);
    await putRecord(STORE_NAMES.scenePresets, record);
    return record;
}

export async function deleteScenePreset(presetId) {
    return deleteRecord(STORE_NAMES.scenePresets, presetId);
}

export async function clearScenePresets() {
    return clearStore(STORE_NAMES.scenePresets);
}

/* -------------------------------------------------------------------------- */
/* Outfit combos (服装搭配预设) & full combos (完整搭配预设)                    */
/* -------------------------------------------------------------------------- */

export function normalizeOutfitCombo(combo = {}) {
    const now = Date.now();
    const name = String(combo?.name || '未命名服装搭配').trim() || '未命名服装搭配';
    const prompt = String(combo?.prompt || '').trim();
    const rawCategory = String(combo?.category || '').trim().toLowerCase();
    const category = normalizeOutfitComboCategory(rawCategory, '')
        || inferOutfitComboCategory({ name, prompt, category: '', items: combo?.items, aliases: combo?.aliases });
    return {
        id: String(combo?.id || `ocombo_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name,
        category,
        style: ['moss', 'tag', 'anima', 'nai'].includes(combo?.style) ? combo.style : 'moss',
        aliases: normalizePresetAliases(combo?.aliases, name),
        dedupSig: combo?.dedupSig && typeof combo.dedupSig === 'object' ? { ...combo.dedupSig } : null,
        items: Array.isArray(combo?.items) ? combo.items.filter((item) => item && (item.text || item.id || item.name)) : [],
        prompt,
        coverBlob: combo?.coverBlob || null,
        coverThumbBlob: combo?.coverThumbBlob || null,
        sourceCharacterId: String(combo?.sourceCharacterId || ''),
        sourceCharacterName: String(combo?.sourceCharacterName || ''),
        sourceType: String(combo?.sourceType || '').trim(),
        sourceName: String(combo?.sourceName || '').trim(),
        createdAt: Number(combo?.createdAt) || now,
        updatedAt: Number(combo?.updatedAt) || now,
    };
}

export async function getOutfitCombos() {
    const list = await getAll(STORE_NAMES.outfitCombos);
    return list
        .map((item) => normalizeOutfitCombo(item))
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export async function saveOutfitCombo(combo) {
    const record = normalizeOutfitCombo(combo);
    await putRecord(STORE_NAMES.outfitCombos, record);
    return record;
}

export async function deleteOutfitCombo(comboId) {
    return deleteRecord(STORE_NAMES.outfitCombos, comboId);
}

export async function clearOutfitCombos() {
    return clearStore(STORE_NAMES.outfitCombos);
}

/**
 * v1.8.0: FullCombos are strictly character-free universal combos
 * (outfit + pose + scene + connectors). Legacy characterSlot / classifyCharacterIds
 * fields are intentionally dropped on normalize so applying a fullCombo never
 * touches the user's Character slot.
 */
export function normalizeFullCombo(combo = {}) {
    const now = Date.now();
    const slots = combo && typeof combo === 'object' ? combo : {};
    const name = String(combo?.name || '未命名完整搭配').trim() || '未命名完整搭配';
    return {
        id: String(combo?.id || `fcombo_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name,
        style: ['moss', 'tag', 'anima', 'nai'].includes(combo?.style) ? combo.style : 'moss',
        category: (FULL_COMBO_CATEGORY_IDS.includes(String(combo?.category || '').trim().toLowerCase())
            ? String(combo.category).trim().toLowerCase()
            : inferFullComboCategory({ ...combo, category: '' })),
        participantScope: (() => {
            const explicit = String(combo?.participantScope || '').trim().toLowerCase();
            if (PARTICIPANT_SCOPE_IDS.includes(explicit)) return explicit;
            return inferFullComboParticipantScope(combo);
        })(),
        aliases: normalizePresetAliases(combo?.aliases, name),
        dedupSig: combo?.dedupSig && typeof combo.dedupSig === 'object' ? { ...combo.dedupSig } : null,
        coverBlob: combo?.coverBlob || null,
        coverThumbBlob: combo?.coverThumbBlob || null,
        outfitSlot: {
            outfitIds: Array.isArray(slots.outfitSlot?.outfitIds) ? slots.outfitSlot.outfitIds.map(String).filter(Boolean) : [],
            outfitComboIds: Array.isArray(slots.outfitSlot?.outfitComboIds) ? slots.outfitSlot.outfitComboIds.map(String).filter(Boolean) : [],
            outfitComboId: String(slots.outfitSlot?.outfitComboId || ''),
            names: Array.isArray(slots.outfitSlot?.names) ? slots.outfitSlot.names.map(String).filter(Boolean) : [],
            text: String(slots.outfitSlot?.text || ''),
        },
        poseSlot: {
            posePresetIds: Array.isArray(slots.poseSlot?.posePresetIds) ? slots.poseSlot.posePresetIds.map(String).filter(Boolean) : [],
            names: Array.isArray(slots.poseSlot?.names) ? slots.poseSlot.names.map(String).filter(Boolean) : [],
            text: String(slots.poseSlot?.text || ''),
        },
        sceneSlot: {
            text: String(slots.sceneSlot?.text || ''),
            tweaks: Array.isArray(slots.sceneSlot?.tweaks) ? slots.sceneSlot.tweaks.map(String).filter(Boolean) : [],
            scenePresetIds: Array.isArray(slots.sceneSlot?.scenePresetIds) ? slots.sceneSlot.scenePresetIds.map(String).filter(Boolean) : [],
        },
        connectors: {
            outfit: String(slots.connectors?.outfit ?? '').trim() ? String(slots.connectors.outfit) : ', wearing ',
            scene: String(slots.connectors?.scene ?? '').trim() ? String(slots.connectors.scene) : ', ',
        },
        profileId: String(slots.profileId || ''),
        sizeId: String(slots.sizeId || ''),
        createdAt: Number(combo?.createdAt) || now,
        updatedAt: Number(combo?.updatedAt) || now,
    };
}

export async function getFullCombos() {
    const list = await getAll(STORE_NAMES.fullCombos);
    return list
        .map((item) => normalizeFullCombo(item))
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
}

export async function saveFullCombo(combo) {
    const record = normalizeFullCombo(combo);
    await putRecord(STORE_NAMES.fullCombos, record);
    return record;
}

export async function deleteFullCombo(comboId) {
    return deleteRecord(STORE_NAMES.fullCombos, comboId);
}

export async function clearFullCombos() {
    return clearStore(STORE_NAMES.fullCombos);
}

/* -------------------------------------------------------------------------- */
/* Character presets & wardrobe                                                */
/* -------------------------------------------------------------------------- */

export async function getCharacters() {
    const characters = await getAll(STORE_NAMES.characters);
    return characters.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'));
}

export async function saveCharacter(character) {
    return putRecord(STORE_NAMES.characters, character);
}

export async function saveCharacters(characters) {
    return bulkPut(STORE_NAMES.characters, characters);
}

export async function deleteCharacter(characterId) {
    return deleteRecord(STORE_NAMES.characters, characterId);
}

export async function getOutfits() {
    const outfits = await getAll(STORE_NAMES.outfits);
    return outfits.sort((a, b) => {
        const aSet = a.category === 'set' ? 0 : 1;
        const bSet = b.category === 'set' ? 0 : 1;
        if (aSet !== bSet) return aSet - bSet;
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    });
}

export async function saveOutfit(outfit) {
    return putRecord(STORE_NAMES.outfits, outfit);
}

export async function saveOutfits(outfits) {
    return bulkPut(STORE_NAMES.outfits, outfits);
}

export async function deleteOutfit(outfitId) {
    return deleteRecord(STORE_NAMES.outfits, outfitId);
}

/**
 * Idempotently sanitizes aliases across all 6 preset stores using the
 * "at most 1 Chinese + 0~1 English" rule.
 */
export async function sanitizeAllPresetAliases() {
    const stores = [
        ['characters', STORE_NAMES.characters],
        ['outfits', STORE_NAMES.outfits],
        ['outfitCombos', STORE_NAMES.outfitCombos],
        ['posePresets', STORE_NAMES.posePresets],
        ['scenePresets', STORE_NAMES.scenePresets],
        ['fullCombos', STORE_NAMES.fullCombos],
    ];
    const byStore = {};
    let totalUpdated = 0;
    for (const [key, storeName] of stores) {
        const records = await getAll(storeName).catch(() => []);
        let updated = 0;
        for (const rec of records) {
            if (!rec || typeof rec !== 'object') continue;
            const prev = Array.isArray(rec.aliases) ? rec.aliases : [];
            const next = enforceBilingualAliases(prev, rec.name || '');
            const changed = prev.length !== next.length || prev.some((v, i) => v !== next[i]);
            if (changed) {
                await putRecord(storeName, { ...rec, aliases: next });
                updated += 1;
            }
        }
        byStore[key] = updated;
        totalUpdated += updated;
    }
    return { totalUpdated, byStore };
}

/* -------------------------------------------------------------------------- */
/* Seeding                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Legacy seeding helper. NOT called by the UI and NOT part of the startup path:
 * the extension deliberately starts from an empty library and empty workflow
 * list (the user imports their own tags and ComfyUI API JSON). It is kept only
 * as an explicit, opt-in utility; do not wire it back into boot().
 *
 * Seeds the database exactly once. Existing user data is never overwritten.
 * @param {{categories?: object[], tags?: object[], promptPresets?: object[]}} seedData
 * @returns {Promise<{seeded: boolean, counts: {categories: number, tags: number, presets: number}}>}
 */
export async function seedDatabase(seedData = {}) {
    const seeded = await getMeta('seeded', false);
    const counts = {
        categories: await countRecords(STORE_NAMES.categories),
        tags: await countRecords(STORE_NAMES.tags),
        presets: await countRecords(STORE_NAMES.promptPresets),
    };
    if (seeded) {
        return { seeded: false, counts };
    }
    let changed = false;
    if (counts.categories === 0 && Array.isArray(seedData.categories) && seedData.categories.length) {
        await bulkPut(STORE_NAMES.categories, seedData.categories);
        counts.categories = seedData.categories.length;
        changed = true;
    }
    if (counts.tags === 0 && Array.isArray(seedData.tags) && seedData.tags.length) {
        await bulkPut(STORE_NAMES.tags, seedData.tags);
        counts.tags = seedData.tags.length;
        changed = true;
    }
    if (counts.presets === 0 && Array.isArray(seedData.promptPresets) && seedData.promptPresets.length) {
        await bulkPut(STORE_NAMES.promptPresets, seedData.promptPresets);
        counts.presets = seedData.promptPresets.length;
        changed = true;
    }
    await setMeta('seeded', true);
    await setMeta('seededAt', new Date().toISOString());
    return { seeded: changed, counts };
}

/* -------------------------------------------------------------------------- */
/* Backup / restore                                                           */
/* -------------------------------------------------------------------------- */

export function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        if (!blob) {
            resolve(null);
            return;
        }
        if (typeof FileReader === 'undefined') {
            Promise.resolve(blob.arrayBuffer?.()).then((buf) => {
                if (!buf) { resolve(null); return; }
                const base64 = typeof Buffer !== 'undefined' ? Buffer.from(buf).toString('base64') : '';
                resolve(`data:${blob.type || 'application/octet-stream'};base64,${base64}`);
            }).catch(reject);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('图片读取失败。'));
        reader.readAsDataURL(blob);
    });
}

export async function dataUrlToBlob(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') {
        return null;
    }
    if (dataUrl.startsWith('data:') && typeof fetch === 'function') {
        try {
            const response = await fetch(dataUrl);
            if (response.ok) return response.blob();
        } catch {
            // fallback to manual decode
        }
    }
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/i.exec(dataUrl);
    if (!match) {
        throw new Error('备份图片解码失败。');
    }
    const mime = match[1] || 'application/octet-stream';
    const isB64 = Boolean(match[2]);
    const raw = match[3] || '';
    let bytes;
    if (isB64) {
        if (typeof Buffer !== 'undefined') {
            bytes = new Uint8Array(Buffer.from(raw, 'base64'));
        } else {
            const bin = atob(raw);
            bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        }
    } else {
        bytes = new TextEncoder().encode(decodeURIComponent(raw));
    }
    return new Blob([bytes], { type: mime });
}

export async function serializeBlobFields(record, fields, { includeImages = true } = {}) {
    const output = { ...record };
    for (const [blobField, dataField] of fields) {
        const value = record?.[blobField];
        delete output[blobField];
        output[dataField] = includeImages && value ? await blobToDataUrl(value) : null;
    }
    return output;
}

export async function restoreBlobFields(record, fields) {
    const output = { ...record };
    for (const [blobField, dataField] of fields) {
        output[blobField] = record?.[dataField] ? await dataUrlToBlob(record[dataField]) : (record?.[blobField] || null);
        delete output[dataField];
    }
    return output;
}

export const CHARACTER_BLOB_FIELDS = [
    ['coverBlob', 'coverDataUrl'],
    ['coverThumbBlob', 'coverThumbDataUrl'],
    ['refImageBlob', 'refImageDataUrl'],
    ['refImageThumbBlob', 'refImageThumbDataUrl'],
];
export const OUTFIT_BLOB_FIELDS = [
    ['previewBlob', 'previewDataUrl'],
    ['previewThumbBlob', 'previewThumbDataUrl'],
];
export const COMBO_BLOB_FIELDS = [
    ['coverBlob', 'coverDataUrl'],
    ['coverThumbBlob', 'coverThumbDataUrl'],
];

export const MODULE_EXPORT_TYPES = Object.freeze({
    characters: 'cps-module-characters',
    outfits: 'cps-module-outfits',
    poses: 'cps-module-poses',
    scenes: 'cps-module-scenes',
    fullCombos: 'cps-module-full-combos',
    atKeywords: 'cps-module-at-keywords',
});

/**
 * Builds a modular JSON export payload for a single preset module.
 */
export async function buildModuleExportPayload(moduleKey, data, { includeImages = false } = {}) {
    const exportType = MODULE_EXPORT_TYPES[moduleKey];
    if (!exportType) {
        throw new Error(`不支持的模块导出类型：${moduleKey}`);
    }
    const payload = {
        schemaVersion: 1,
        cpsExportType: exportType,
        module: moduleKey,
        includeImages: Boolean(includeImages),
        exportedAt: new Date().toISOString(),
        items: [],
    };
    if (moduleKey === 'characters') {
        for (const record of Array.isArray(data) ? data : []) {
            payload.items.push(await serializeBlobFields(normalizeCharacter(record), CHARACTER_BLOB_FIELDS, { includeImages }));
        }
    } else if (moduleKey === 'outfits') {
        const outfits = Array.isArray(data?.outfits) ? data.outfits : (Array.isArray(data) ? data : []);
        const outfitCombos = Array.isArray(data?.outfitCombos) ? data.outfitCombos : [];
        payload.outfits = [];
        payload.outfitCombos = [];
        for (const record of outfits) {
            payload.outfits.push(await serializeBlobFields(normalizeOutfit(record), OUTFIT_BLOB_FIELDS, { includeImages }));
        }
        for (const record of outfitCombos) {
            payload.outfitCombos.push(await serializeBlobFields(normalizeOutfitCombo(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
        payload.items = payload.outfits;
    } else if (moduleKey === 'poses') {
        for (const record of Array.isArray(data) ? data : []) {
            payload.items.push(await serializeBlobFields(normalizePosePreset(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    } else if (moduleKey === 'scenes') {
        for (const record of Array.isArray(data) ? data : []) {
            payload.items.push(await serializeBlobFields(normalizeScenePreset(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    } else if (moduleKey === 'fullCombos') {
        for (const record of Array.isArray(data) ? data : []) {
            payload.items.push(await serializeBlobFields(normalizeFullCombo(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    } else if (moduleKey === 'atKeywords') {
        payload.items = Array.isArray(data) ? data.map((k) => ({
            id: String(k.id || ''),
            alias: String(k.alias || '').trim(),
            category: String(k.category || '其他').trim() || '其他',
            replacement: String(k.replacement || '').trim(),
            note: String(k.note || '').trim(),
        })).filter((k) => k.alias) : [];
    }
    return payload;
}

/**
 * Validates a modular JSON export payload against the expected moduleKey.
 */
export function validateModuleExportPayload(moduleKey, parsed) {
    const expected = MODULE_EXPORT_TYPES[moduleKey];
    if (!expected) throw new Error(`未知的导入模块：${moduleKey}`);
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('JSON 格式不正确：根节点必须是对象。');
    }
    if (parsed.cpsExportType !== expected) {
        throw new Error(`模块类型不匹配：期望 ${expected}，实际为 ${parsed.cpsExportType || '未知格式'}。请使用对应模块的导入入口。`);
    }
    if (moduleKey === 'outfits') {
        const outfits = Array.isArray(parsed.outfits) ? parsed.outfits : (Array.isArray(parsed.items) ? parsed.items : []);
        const outfitCombos = Array.isArray(parsed.outfitCombos) ? parsed.outfitCombos : [];
        return { outfits, outfitCombos };
    }
    if (!Array.isArray(parsed.items)) {
        throw new Error('JSON 缺少合法的 items 数组。');
    }
    return { items: parsed.items };
}

export const WARDROBE_BUNDLE_EXPORT_TYPE = 'cps-wardrobe-bundle';

export const WARDROBE_BUNDLE_MODULE_KEYS = Object.freeze([
    'characters',
    'outfits',
    'outfitCombos',
    'posePresets',
    'scenePresets',
    'fullCombos',
]);

/**
 * Builds a single all-in-one JSON-safe payload covering all 6 wardrobe preset categories.
 * `modules` may restrict which categories are serialized (defaults to all 6).
 */
export async function buildWardrobeBundlePayload(source = {}, { includeImages = false, modules = null } = {}) {
    const wanted = Array.isArray(modules) && modules.length
        ? new Set(modules)
        : (modules instanceof Set && modules.size ? modules : null);
    const pick = (key) => !wanted || wanted.has(key);
    const src = source && typeof source === 'object' ? source : {};
    const toList = (value) => (Array.isArray(value) ? value : []);

    const characters = [];
    if (pick('characters')) {
        for (const record of toList(src.characters)) {
            characters.push(await serializeBlobFields(normalizeCharacter(record), CHARACTER_BLOB_FIELDS, { includeImages }));
        }
    }
    const outfits = [];
    if (pick('outfits')) {
        for (const record of toList(src.outfits)) {
            outfits.push(await serializeBlobFields(normalizeOutfit(record), OUTFIT_BLOB_FIELDS, { includeImages }));
        }
    }
    const outfitCombos = [];
    if (pick('outfitCombos')) {
        for (const record of toList(src.outfitCombos)) {
            outfitCombos.push(await serializeBlobFields(normalizeOutfitCombo(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    }
    const posePresets = [];
    if (pick('posePresets')) {
        for (const record of toList(src.posePresets)) {
            posePresets.push(await serializeBlobFields(normalizePosePreset(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    }
    const scenePresets = [];
    if (pick('scenePresets')) {
        for (const record of toList(src.scenePresets)) {
            scenePresets.push(await serializeBlobFields(normalizeScenePreset(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    }
    const fullCombos = [];
    if (pick('fullCombos')) {
        for (const record of toList(src.fullCombos)) {
            fullCombos.push(await serializeBlobFields(normalizeFullCombo(record), COMBO_BLOB_FIELDS, { includeImages }));
        }
    }
    const data = { characters, outfits, outfitCombos, posePresets, scenePresets, fullCombos };
    const counts = {};
    for (const key of WARDROBE_BUNDLE_MODULE_KEYS) counts[key] = data[key].length;
    return {
        schemaVersion: 1,
        cpsExportType: WARDROBE_BUNDLE_EXPORT_TYPE,
        includeImages: Boolean(includeImages),
        exportedAt: new Date().toISOString(),
        counts,
        data,
    };
}

/**
 * Validates an all-in-one wardrobe preset bundle, while also accepting legacy
 * single-module JSON files (cps-module-characters / outfits / poses / scenes / full-combos).
 */
export function validateWardrobeBundlePayload(parsed) {
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('JSON 格式不正确：根节点必须是对象。');
    }
    const toList = (value) => (Array.isArray(value) ? value : []);
    const summarize = (data) => {
        const counts = {};
        for (const key of WARDROBE_BUNDLE_MODULE_KEYS) counts[key] = data[key].length;
        return counts;
    };
    if (parsed.cpsExportType === WARDROBE_BUNDLE_EXPORT_TYPE) {
        const src = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};
        const data = {
            characters: toList(src.characters),
            outfits: toList(src.outfits),
            outfitCombos: toList(src.outfitCombos),
            posePresets: toList(src.posePresets),
            scenePresets: toList(src.scenePresets),
            fullCombos: toList(src.fullCombos),
        };
        return {
            isLegacySingleModule: false,
            moduleKey: '',
            includeImages: Boolean(parsed.includeImages),
            data,
            counts: summarize(data),
        };
    }
    const legacyMap = {
        [MODULE_EXPORT_TYPES.characters]: 'characters',
        [MODULE_EXPORT_TYPES.outfits]: 'outfits',
        [MODULE_EXPORT_TYPES.poses]: 'poses',
        [MODULE_EXPORT_TYPES.scenes]: 'scenes',
        [MODULE_EXPORT_TYPES.fullCombos]: 'fullCombos',
    };
    const moduleKey = legacyMap[String(parsed.cpsExportType || '')];
    if (!moduleKey) {
        throw new Error(`无法识别的预设文件格式：${parsed.cpsExportType || '未知格式'}。请选择「导出全部」生成的 JSON，或旧版单模块 JSON。`);
    }
    const data = {
        characters: [],
        outfits: [],
        outfitCombos: [],
        posePresets: [],
        scenePresets: [],
        fullCombos: [],
    };
    if (moduleKey === 'characters') {
        data.characters = toList(parsed.items);
    } else if (moduleKey === 'outfits') {
        data.outfits = Array.isArray(parsed.outfits) ? parsed.outfits : toList(parsed.items);
        data.outfitCombos = toList(parsed.outfitCombos);
    } else if (moduleKey === 'poses') {
        data.posePresets = toList(parsed.items);
    } else if (moduleKey === 'scenes') {
        data.scenePresets = toList(parsed.items);
    } else if (moduleKey === 'fullCombos') {
        data.fullCombos = toList(parsed.items);
    }
    return {
        isLegacySingleModule: true,
        moduleKey,
        includeImages: Boolean(parsed.includeImages),
        data,
        counts: summarize(data),
    };
}

/**
 * Pure merge helper for modular import with skip / overwrite by name (case-insensitive).
 */
export function mergeModuleRecordsByName(existingList, incomingList, { strategy = 'skip', keyField = 'name', normalize = (x) => x } = {}) {    const existingByKey = new Map();
    for (const item of existingList || []) {
        const key = String(item?.[keyField] || '').trim().toLowerCase();
        if (key) existingByKey.set(key, item);
    }
    const toSave = [];
    let added = 0;
    let overwritten = 0;
    let skipped = 0;
    for (const raw of incomingList || []) {
        const norm = normalize(raw);
        const key = String(norm?.[keyField] || '').trim().toLowerCase();
        if (!key) {
            skipped += 1;
            continue;
        }
        const hit = existingByKey.get(key);
        if (hit) {
            if (strategy === 'overwrite') {
                // Non-destructive overwrite: importing a text-only JSON must never wipe
                // local cover/preview images, character LoRAs or card bindings.
                const keepFields = {};
                for (const field of ['coverBlob', 'coverThumbBlob', 'previewBlob', 'previewThumbBlob']) {
                    if ((norm[field] === null || norm[field] === undefined) && hit[field] !== undefined) {
                        keepFields[field] = hit[field];
                    }
                }
                if (norm.coverBlob == null && norm.coverThumbBlob == null && hit.coverHistoryId !== undefined) {
                    keepFields.coverHistoryId = hit.coverHistoryId;
                }
                if (norm.previewBlob == null && norm.previewThumbBlob == null && hit.previewHistoryId !== undefined) {
                    keepFields.previewHistoryId = hit.previewHistoryId;
                }
                const isCharacterRecord = Object.prototype.hasOwnProperty.call(hit, 'boundLoras')
                    || Object.prototype.hasOwnProperty.call(norm, 'boundLoras');
                if (isCharacterRecord) {
                    const normLoras = Array.isArray(norm.boundLoras) ? norm.boundLoras : [];
                    const hitLoras = Array.isArray(hit.boundLoras) ? hit.boundLoras : [];
                    if (!normLoras.length && hitLoras.length) {
                        keepFields.boundLoras = hit.boundLoras;
                        if (hit.autoApplyBoundLoras !== undefined) {
                            keepFields.autoApplyBoundLoras = hit.autoApplyBoundLoras;
                        }
                    }
                    if (!String(norm.boundCardKey || '').trim() && String(hit.boundCardKey || '').trim()) {
                        keepFields.boundCardKey = hit.boundCardKey;
                        if (hit.boundCardName !== undefined) keepFields.boundCardName = hit.boundCardName;
                    }
                }
                const merged = normalize({
                    ...hit,
                    ...norm,
                    ...keepFields,
                    id: hit.id,
                    createdAt: hit.createdAt || norm.createdAt,
                    updatedAt: Date.now(),
                });
                toSave.push(merged);
                existingByKey.set(key, merged);
                overwritten += 1;
            } else {
                skipped += 1;
            }
        } else {
            toSave.push(norm);
            existingByKey.set(key, norm);
            added += 1;
        }
    }
    return { toSave, added, overwritten, skipped };
}

/**
 * Builds an exportable, JSON-safe data snapshot.
 * @param {{includeHistory?: boolean, includeHistoryImages?: boolean, includePresetImages?: boolean}} options
 */
export async function buildDatabaseBackup({ includeHistory = true, includeHistoryImages = true, includePresetImages = true } = {}) {
    const categories = await getAll(STORE_NAMES.categories);
    const tags = await getAll(STORE_NAMES.tags);
    const promptPresets = await getAll(STORE_NAMES.promptPresets);
    const charactersRaw = await getAll(STORE_NAMES.characters);
    const outfitsRaw = await getAll(STORE_NAMES.outfits);
    const posePresetsRaw = await getAll(STORE_NAMES.posePresets);
    const scenePresetsRaw = await getAll(STORE_NAMES.scenePresets);
    const outfitCombosRaw = await getAll(STORE_NAMES.outfitCombos);
    const fullCombosRaw = await getAll(STORE_NAMES.fullCombos);
    const characters = [];
    for (const record of charactersRaw) {
        characters.push(await serializeBlobFields(record, CHARACTER_BLOB_FIELDS, { includeImages: includePresetImages }));
    }
    const outfits = [];
    for (const record of outfitsRaw) {
        outfits.push(await serializeBlobFields(record, OUTFIT_BLOB_FIELDS, { includeImages: includePresetImages }));
    }
    const posePresets = [];
    for (const record of posePresetsRaw) {
        posePresets.push(await serializeBlobFields(normalizePosePreset(record), COMBO_BLOB_FIELDS, { includeImages: includePresetImages }));
    }
    const scenePresets = [];
    for (const record of scenePresetsRaw) {
        scenePresets.push(await serializeBlobFields(normalizeScenePreset(record), COMBO_BLOB_FIELDS, { includeImages: includePresetImages }));
    }
    const outfitCombos = [];
    for (const record of outfitCombosRaw) {
        outfitCombos.push(await serializeBlobFields(normalizeOutfitCombo(record), COMBO_BLOB_FIELDS, { includeImages: includePresetImages }));
    }
    const fullCombos = [];
    for (const record of fullCombosRaw) {
        fullCombos.push(await serializeBlobFields(normalizeFullCombo(record), COMBO_BLOB_FIELDS, { includeImages: includePresetImages }));
    }
    const historyRaw = includeHistory ? await getAll(STORE_NAMES.history) : [];
    const history = [];
    for (const record of historyRaw) {
        const item = {
            ...record,
            characterIds: Array.isArray(record.characterIds) ? record.characterIds : [],
            outfitIds: Array.isArray(record.outfitIds) ? record.outfitIds : [],
            images: [],
        };
        for (const image of record.images || []) {
            item.images.push({
                ...image,
                blob: undefined,
                thumbBlob: undefined,
                dataUrl: includeHistoryImages && image.blob ? await blobToDataUrl(image.blob) : null,
                thumbDataUrl: includeHistoryImages && image.thumbBlob ? await blobToDataUrl(image.thumbBlob) : null,
            });
        }
        history.push(item);
    }
    const tagUsageLedgerRaw = await getMeta('tagUsageLedger');
    const tagUsageLedger = normalizeTagUsageLedger(tagUsageLedgerRaw);
    return {
        schemaVersion: 2,
        type: 'st-comfy-prompt-studio-backup',
        exportedAt: new Date().toISOString(),
        data: { categories, tags, promptPresets, characters, outfits, posePresets, scenePresets, outfitCombos, fullCombos, history, tagUsageLedger },
    };
}

function normalizeArray(value, fallback = []) {
    return Array.isArray(value) ? value : fallback;
}

/**
 * Restores data from a backup. Callers should ask for confirmation first.
 */
export async function restoreDatabaseBackup(backup, { includeHistory = true, preserveTags = false } = {}) {
    const data = backup && typeof backup === 'object' ? (backup.data || backup) : null;
    if (!data || typeof data !== 'object') {
        throw new Error('备份文件格式不正确：缺少 data 字段。');
    }
    const categories = normalizeArray(data.categories);
    const tags = normalizeArray(data.tags);
    const promptPresets = normalizeArray(data.promptPresets);
    const charactersRaw = normalizeArray(data.characters);
    const outfitsRaw = normalizeArray(data.outfits);
    const posePresetsRaw = normalizeArray(data.posePresets);
    const scenePresetsRaw = normalizeArray(data.scenePresets);
    const outfitCombosRaw = normalizeArray(data.outfitCombos);
    const fullCombosRaw = normalizeArray(data.fullCombos);
    const historyRaw = includeHistory ? normalizeArray(data.history) : [];

    for (const category of categories) {
        if (!category || typeof category.id !== 'string') {
            throw new Error('备份中的分类数据缺少合法 id。');
        }
    }
    for (const tag of tags) {
        if (!tag || typeof tag.id !== 'string' || typeof tag.en !== 'string') {
            throw new Error('备份中的标签数据缺少合法 id/en。');
        }
    }
    for (const preset of promptPresets) {
        if (!preset || typeof preset.id !== 'string') {
            throw new Error('备份中的提示词预设缺少合法 id。');
        }
    }
    for (const character of charactersRaw) {
        if (!character || typeof character.id !== 'string') {
            throw new Error('备份中的角色预设缺少合法 id。');
        }
    }
    for (const outfit of outfitsRaw) {
        if (!outfit || typeof outfit.id !== 'string') {
            throw new Error('备份中的服装预设缺少合法 id。');
        }
    }

    const characters = [];
    for (const character of charactersRaw) {
        const restored = await restoreBlobFields(character, CHARACTER_BLOB_FIELDS);
        characters.push(normalizeCharacter(restored));
    }
    const outfits = [];
    for (const outfit of outfitsRaw) {
        const restored = await restoreBlobFields(outfit, OUTFIT_BLOB_FIELDS);
        outfits.push(normalizeOutfit(restored));
    }
    const posePresets = [];
    for (const preset of posePresetsRaw) {
        const restored = await restoreBlobFields(preset, COMBO_BLOB_FIELDS);
        posePresets.push(normalizePosePreset(restored));
    }
    const scenePresets = [];
    for (const preset of scenePresetsRaw) {
        const restored = await restoreBlobFields(preset, COMBO_BLOB_FIELDS);
        scenePresets.push(normalizeScenePreset(restored));
    }
    const outfitCombos = [];
    for (const combo of outfitCombosRaw) {
        if (!combo || typeof combo.id !== 'string') {
            throw new Error('备份中的服装搭配预设缺少合法 id。');
        }
        const restored = await restoreBlobFields(combo, COMBO_BLOB_FIELDS);
        outfitCombos.push(normalizeOutfitCombo(restored));
    }
    const fullCombos = [];
    for (const combo of fullCombosRaw) {
        if (!combo || typeof combo.id !== 'string') {
            throw new Error('备份中的完整搭配预设缺少合法 id。');
        }
        const restored = await restoreBlobFields(combo, COMBO_BLOB_FIELDS);
        fullCombos.push(normalizeFullCombo(restored));
    }

    const history = [];
    for (const record of historyRaw) {
        const images = [];
        for (const image of normalizeArray(record.images)) {
            images.push({
                filename: image.filename || '',
                subfolder: image.subfolder || '',
                type: image.type || 'output',
                width: Number(image.width) || null,
                height: Number(image.height) || null,
                mime: image.mime || 'image/png',
                blob: image.dataUrl ? await dataUrlToBlob(image.dataUrl) : (image.blob || null),
                thumbBlob: image.thumbDataUrl ? await dataUrlToBlob(image.thumbDataUrl) : (image.thumbBlob || null),
            });
        }
        history.push({
            ...record,
            characterIds: Array.isArray(record.characterIds) ? record.characterIds.map(String).filter(Boolean) : [],
            outfitIds: Array.isArray(record.outfitIds) ? record.outfitIds.map(String).filter(Boolean) : [],
            images,
        });
    }

    let addedCategoryCount = 0;
    let addedTagCount = 0;
    if (preserveTags) {
        const existingCategories = await getAll(STORE_NAMES.categories);
        const existingTags = await getAll(STORE_NAMES.tags);
        const normalizeTagNameKey = (en) => String(en || '').trim().toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ');
        const catIds = new Set(existingCategories.map((item) => String(item?.id || '')));
        const catByName = new Map(existingCategories
            .map((item) => [String(item?.name || '').trim().toLowerCase(), String(item?.id || '')])
            .filter(([name, id]) => name && id));
        const catIdMap = new Map();
        const missingCategories = [];
        for (const item of categories) {
            const id = String(item.id);
            if (catIds.has(id)) continue;
            const nameKey = String(item.name || '').trim().toLowerCase();
            if (nameKey && catByName.has(nameKey)) {
                catIdMap.set(id, catByName.get(nameKey));
                continue;
            }
            missingCategories.push(item);
            catIds.add(id);
            if (nameKey) catByName.set(nameKey, id);
        }
        const tagIds = new Set(existingTags.map((item) => String(item?.id || '')));
        const tagNameKeys = new Set(existingTags.map((item) => normalizeTagNameKey(item?.en)).filter(Boolean));
        const missingTags = [];
        for (const tag of tags) {
            const id = String(tag.id);
            const nameKey = normalizeTagNameKey(tag.en);
            if (tagIds.has(id) || (nameKey && tagNameKeys.has(nameKey))) continue;
            const mappedCategoryId = catIdMap.get(String(tag.categoryId || ''));
            missingTags.push(mappedCategoryId ? { ...tag, categoryId: mappedCategoryId } : tag);
            tagIds.add(id);
            if (nameKey) tagNameKeys.add(nameKey);
        }
        if (missingCategories.length) await bulkPut(STORE_NAMES.categories, missingCategories);
        if (missingTags.length) await bulkPut(STORE_NAMES.tags, missingTags);
        addedCategoryCount = missingCategories.length;
        addedTagCount = missingTags.length;
    } else {
        await clearStore(STORE_NAMES.categories);
        await clearStore(STORE_NAMES.tags);
        if (categories.length) await bulkPut(STORE_NAMES.categories, categories);
        if (tags.length) await bulkPut(STORE_NAMES.tags, tags);
    }
    await clearStore(STORE_NAMES.promptPresets);
    await clearStore(STORE_NAMES.characters);
    await clearStore(STORE_NAMES.outfits);
    await clearStore(STORE_NAMES.posePresets);
    await clearStore(STORE_NAMES.scenePresets);
    await clearStore(STORE_NAMES.outfitCombos);
    await clearStore(STORE_NAMES.fullCombos);
    if (includeHistory) {
        await clearStore(STORE_NAMES.history);
    }
    if (promptPresets.length) await bulkPut(STORE_NAMES.promptPresets, promptPresets);
    if (characters.length) await bulkPut(STORE_NAMES.characters, characters);
    if (outfits.length) await bulkPut(STORE_NAMES.outfits, outfits);
    if (posePresets.length) await bulkPut(STORE_NAMES.posePresets, posePresets);
    if (scenePresets.length) await bulkPut(STORE_NAMES.scenePresets, scenePresets);
    if (outfitCombos.length) await bulkPut(STORE_NAMES.outfitCombos, outfitCombos);
    if (fullCombos.length) await bulkPut(STORE_NAMES.fullCombos, fullCombos);
    if (includeHistory && history.length) await bulkPut(STORE_NAMES.history, history);
    await setMeta('seeded', true);
    await setMeta('importedAt', new Date().toISOString());
    // v1.12.1: restore the Tag usage / scanned ledger when the backup carries one
    // (older backups without the field keep the current ledger untouched).
    if (data.tagUsageLedger && typeof data.tagUsageLedger === 'object') {
        await setMeta('tagUsageLedger', normalizeTagUsageLedger(data.tagUsageLedger));
    }
    return {
        categories: preserveTags ? addedCategoryCount : categories.length,
        tags: preserveTags ? addedTagCount : tags.length,
        promptPresets: promptPresets.length,
        characters: characters.length,
        outfits: outfits.length,
        posePresets: posePresets.length,
        scenePresets: scenePresets.length,
        outfitCombos: outfitCombos.length,
        fullCombos: fullCombos.length,
        history: history.length,
    };
}

/**
 * Full wipe used by the extension "clean data" hook.
 */
export async function wipeDatabase() {
    const names = Object.values(STORE_NAMES);
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(names, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('清空数据库失败。'));
        tx.onabort = () => reject(tx.error || new Error('清空数据库被取消。'));
        for (const name of names) {
            tx.objectStore(name).clear();
        }
    });
}

export async function closeDatabase() {
    if (!dbPromise) {
        return;
    }
    try {
        const db = await dbPromise;
        db.close();
    } catch {
        // ignore
    }
    dbPromise = null;
}
