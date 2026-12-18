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

import { normalizeCharacter, normalizeOutfit } from './wardrobe.js';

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
export const DB_VERSION = 6;
export const STORE_NAMES = Object.freeze({
    categories: 'categories',
    tags: 'tags',
    promptPresets: 'promptPresets',
    history: 'history',
    meta: 'meta',
    characters: 'characters',
    outfits: 'outfits',
    scenePresets: 'scenePresets',
    outfitCombos: 'outfitCombos',
    fullCombos: 'fullCombos',
});

const HISTORY_SOFT_LIMIT = 200;
let dbPromise = null;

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
    const sorted = all.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    const overflow = sorted.slice(0, all.length - limit);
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

export function normalizeScenePreset(preset = {}) {
    const now = Date.now();
    const type = SCENE_PRESET_TYPES.includes(preset?.type) ? preset.type : 'scene';
    const record = {
        id: String(preset?.id || `scene_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name: String(preset?.name || '未命名场景').trim() || '未命名场景',
        type,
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
    return record;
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

/* -------------------------------------------------------------------------- */
/* Outfit combos (服装搭配预设) & full combos (完整搭配预设)                    */
/* -------------------------------------------------------------------------- */

export function normalizeOutfitCombo(combo = {}) {
    const now = Date.now();
    return {
        id: String(combo?.id || `ocombo_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name: String(combo?.name || '未命名服装搭配').trim() || '未命名服装搭配',
        style: ['moss', 'tag', 'anima', 'nai'].includes(combo?.style) ? combo.style : 'moss',
        items: Array.isArray(combo?.items) ? combo.items.filter((item) => item && (item.text || item.id || item.name)) : [],
        prompt: String(combo?.prompt || '').trim(),
        coverBlob: combo?.coverBlob || null,
        coverThumbBlob: combo?.coverThumbBlob || null,
        sourceCharacterId: String(combo?.sourceCharacterId || ''),
        sourceCharacterName: String(combo?.sourceCharacterName || ''),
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

export function normalizeFullCombo(combo = {}) {
    const now = Date.now();
    const slots = combo && typeof combo === 'object' ? combo : {};
    return {
        id: String(combo?.id || `fcombo_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name: String(combo?.name || '未命名完整搭配').trim() || '未命名完整搭配',
        style: ['moss', 'tag', 'anima', 'nai'].includes(combo?.style) ? combo.style : 'moss',
        coverBlob: combo?.coverBlob || null,
        coverThumbBlob: combo?.coverThumbBlob || null,
        characterSlot: {
            characterIds: Array.isArray(slots.characterSlot?.characterIds) ? slots.characterSlot.characterIds.map(String).filter(Boolean) : [],
            names: Array.isArray(slots.characterSlot?.names) ? slots.characterSlot.names.map(String).filter(Boolean) : [],
            keywords: String(slots.characterSlot?.keywords || ''),
            appearance: String(slots.characterSlot?.appearance || ''),
        },
        outfitSlot: {
            outfitIds: Array.isArray(slots.outfitSlot?.outfitIds) ? slots.outfitSlot.outfitIds.map(String).filter(Boolean) : [],
            outfitComboIds: Array.isArray(slots.outfitSlot?.outfitComboIds) ? slots.outfitSlot.outfitComboIds.map(String).filter(Boolean) : [],
            outfitComboId: String(slots.outfitSlot?.outfitComboId || ''),
            names: Array.isArray(slots.outfitSlot?.names) ? slots.outfitSlot.names.map(String).filter(Boolean) : [],
            text: String(slots.outfitSlot?.text || ''),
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
        actors: Array.isArray(slots.actors) ? slots.actors : [],
        activeActorIndex: Number(slots.activeActorIndex) || 0,
        classifyCharacterIds: Array.isArray(slots.classifyCharacterIds) ? slots.classifyCharacterIds.map(String).filter(Boolean) : [],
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

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        if (!blob) {
            resolve(null);
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('图片读取失败。'));
        reader.readAsDataURL(blob);
    });
}

async function dataUrlToBlob(dataUrl) {
    if (!dataUrl || typeof dataUrl !== 'string') {
        return null;
    }
    const response = await fetch(dataUrl);
    if (!response.ok) {
        throw new Error('备份图片解码失败。');
    }
    return response.blob();
}

async function serializeBlobFields(record, fields) {
    const output = { ...record };
    for (const [blobField, dataField] of fields) {
        const value = record?.[blobField];
        output[blobField] = undefined;
        output[dataField] = value ? await blobToDataUrl(value) : null;
    }
    return output;
}

async function restoreBlobFields(record, fields) {
    const output = { ...record };
    for (const [blobField, dataField] of fields) {
        output[blobField] = record?.[dataField] ? await dataUrlToBlob(record[dataField]) : (record?.[blobField] || null);
        delete output[dataField];
    }
    return output;
}

const CHARACTER_BLOB_FIELDS = [
    ['coverBlob', 'coverDataUrl'],
    ['coverThumbBlob', 'coverThumbDataUrl'],
];
const OUTFIT_BLOB_FIELDS = [
    ['previewBlob', 'previewDataUrl'],
    ['previewThumbBlob', 'previewThumbDataUrl'],
];
const COMBO_BLOB_FIELDS = [
    ['coverBlob', 'coverDataUrl'],
    ['coverThumbBlob', 'coverThumbDataUrl'],
];

/**
 * Builds an exportable, JSON-safe data snapshot.
 * @param {{includeHistory?: boolean, includeHistoryImages?: boolean}} options
 */
export async function buildDatabaseBackup({ includeHistory = true, includeHistoryImages = true } = {}) {
    const categories = await getAll(STORE_NAMES.categories);
    const tags = await getAll(STORE_NAMES.tags);
    const promptPresets = await getAll(STORE_NAMES.promptPresets);
    const charactersRaw = await getAll(STORE_NAMES.characters);
    const outfitsRaw = await getAll(STORE_NAMES.outfits);
    const scenePresetsRaw = await getAll(STORE_NAMES.scenePresets);
    const outfitCombosRaw = await getAll(STORE_NAMES.outfitCombos);
    const fullCombosRaw = await getAll(STORE_NAMES.fullCombos);
    const characters = [];
    for (const record of charactersRaw) {
        characters.push(await serializeBlobFields(record, CHARACTER_BLOB_FIELDS));
    }
    const outfits = [];
    for (const record of outfitsRaw) {
        outfits.push(await serializeBlobFields(record, OUTFIT_BLOB_FIELDS));
    }
    const scenePresets = [];
    for (const record of scenePresetsRaw) {
        scenePresets.push(await serializeBlobFields(normalizeScenePreset(record), COMBO_BLOB_FIELDS));
    }
    const outfitCombos = [];
    for (const record of outfitCombosRaw) {
        outfitCombos.push(await serializeBlobFields(normalizeOutfitCombo(record), COMBO_BLOB_FIELDS));
    }
    const fullCombos = [];
    for (const record of fullCombosRaw) {
        fullCombos.push(await serializeBlobFields(normalizeFullCombo(record), COMBO_BLOB_FIELDS));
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
    return {
        schemaVersion: 1,
        type: 'st-comfy-prompt-studio-backup',
        exportedAt: new Date().toISOString(),
        data: { categories, tags, promptPresets, characters, outfits, scenePresets, outfitCombos, fullCombos, history },
    };
}

function normalizeArray(value, fallback = []) {
    return Array.isArray(value) ? value : fallback;
}

/**
 * Restores data from a backup. Callers should ask for confirmation first.
 * @returns {Promise<{categories: number, tags: number, promptPresets: number, characters: number, outfits: number, history: number}>}
 */
export async function restoreDatabaseBackup(backup, { includeHistory = true } = {}) {
    const data = backup && typeof backup === 'object' ? (backup.data || backup) : null;
    if (!data || typeof data !== 'object') {
        throw new Error('备份文件格式不正确：缺少 data 字段。');
    }
    const categories = normalizeArray(data.categories);
    const tags = normalizeArray(data.tags);
    const promptPresets = normalizeArray(data.promptPresets);
    const charactersRaw = normalizeArray(data.characters);
    const outfitsRaw = normalizeArray(data.outfits);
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

    await clearStore(STORE_NAMES.categories);
    await clearStore(STORE_NAMES.tags);
    await clearStore(STORE_NAMES.promptPresets);
    await clearStore(STORE_NAMES.characters);
    await clearStore(STORE_NAMES.outfits);
    await clearStore(STORE_NAMES.scenePresets);
    await clearStore(STORE_NAMES.outfitCombos);
    await clearStore(STORE_NAMES.fullCombos);
    // When a backup intentionally excludes history, keep the local history so
    // a settings-only export/import does not silently destroy it.
    if (includeHistory) {
        await clearStore(STORE_NAMES.history);
    }
    if (categories.length) await bulkPut(STORE_NAMES.categories, categories);
    if (tags.length) await bulkPut(STORE_NAMES.tags, tags);
    if (promptPresets.length) await bulkPut(STORE_NAMES.promptPresets, promptPresets);
    if (characters.length) await bulkPut(STORE_NAMES.characters, characters);
    if (outfits.length) await bulkPut(STORE_NAMES.outfits, outfits);
    if (scenePresets.length) await bulkPut(STORE_NAMES.scenePresets, scenePresets);
    if (outfitCombos.length) await bulkPut(STORE_NAMES.outfitCombos, outfitCombos);
    if (fullCombos.length) await bulkPut(STORE_NAMES.fullCombos, fullCombos);
    if (includeHistory && history.length) await bulkPut(STORE_NAMES.history, history);
    await setMeta('seeded', true);
    await setMeta('importedAt', new Date().toISOString());
    return {
        categories: categories.length,
        tags: tags.length,
        promptPresets: promptPresets.length,
        characters: characters.length,
        outfits: outfits.length,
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
