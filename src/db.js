/**
 * IndexedDB storage for the large, non-settings data of Comfy Prompt Studio.
 *
 * Stores:
 *  - categories      tag categories (keyPath: id)
 *  - tags            tag cards (keyPath: id, index: categoryId)
 *  - promptPresets   editor prompt presets (keyPath: id)
 *  - history         generation history (keyPath: id, index: createdAt)
 *  - meta            small bookkeeping records (keyPath: key)
 *
 * The extension settings (profiles, workflows, fixed prompts, trigger rules,
 * connection cache) live in SillyTavern.extensionSettings, not here.
 */

export const DB_NAME = 'st-comfy-prompt-studio';
export const DB_VERSION = 1;
export const STORE_NAMES = Object.freeze({
    categories: 'categories',
    tags: 'tags',
    promptPresets: 'promptPresets',
    history: 'history',
    meta: 'meta',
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
            if (!db.objectStoreNames.contains(STORE_NAMES.categories)) {
                db.createObjectStore(STORE_NAMES.categories, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.tags)) {
                const store = db.createObjectStore(STORE_NAMES.tags, { keyPath: 'id' });
                store.createIndex('categoryId', 'categoryId', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.promptPresets)) {
                const store = db.createObjectStore(STORE_NAMES.promptPresets, { keyPath: 'id' });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.history)) {
                const store = db.createObjectStore(STORE_NAMES.history, { keyPath: 'id' });
                store.createIndex('createdAt', 'createdAt', { unique: false });
            }
            if (!db.objectStoreNames.contains(STORE_NAMES.meta)) {
                db.createObjectStore(STORE_NAMES.meta, { keyPath: 'key' });
            }
        };
        request.onblocked = () => {
            reject(new Error('IndexedDB 升级被另一个页面占用，请关闭其他酒馆页面后重试。'));
        };
        request.onerror = () => reject(request.error || new Error('IndexedDB 打开失败。'));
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

export async function deleteRecord(storeName, key) {
    return withStore(storeName, 'readwrite', (store) => makeRequestPromise(store.delete(key)));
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
    try {
        await putRecord(STORE_NAMES.history, record);
        await pruneHistoryTo(HISTORY_SOFT_LIMIT);
        return { record, imagesDropped: false };
    } catch (error) {
        const isQuota = error && (error.name === 'QuotaExceededError' || error.code === 22);
        if (!isQuota) {
            throw error;
        }
        const fallback = {
            ...record,
            images: (record.images || []).map((image) => ({ ...image, blob: null })),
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

export async function deleteHistory(historyId) {
    return deleteRecord(STORE_NAMES.history, historyId);
}

export async function clearHistory() {
    return clearStore(STORE_NAMES.history);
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

function serializeHistoryForBackup(record, includeImages) {
    const images = Array.isArray(record.images) ? record.images : [];
    return {
        ...record,
        images: includeImages
            ? images.map((image) => ({ ...image, blob: null }))
            : images.map((image) => ({ ...image, blob: null })),
    };
}

/**
 * Builds an exportable, JSON-safe data snapshot.
 * @param {{includeHistory?: boolean, includeHistoryImages?: boolean}} options
 */
export async function buildDatabaseBackup({ includeHistory = true, includeHistoryImages = true } = {}) {
    const categories = await getAll(STORE_NAMES.categories);
    const tags = await getAll(STORE_NAMES.tags);
    const promptPresets = await getAll(STORE_NAMES.promptPresets);
    const historyRaw = includeHistory ? await getAll(STORE_NAMES.history) : [];
    const history = [];
    for (const record of historyRaw) {
        const item = serializeHistoryForBackup(record, includeHistoryImages);
        if (includeHistoryImages) {
            item.images = [];
            for (const image of record.images || []) {
                item.images.push({
                    ...image,
                    blob: undefined,
                    dataUrl: image.blob ? await blobToDataUrl(image.blob) : null,
                });
            }
        }
        history.push(item);
    }
    return {
        schemaVersion: 1,
        type: 'st-comfy-prompt-studio-backup',
        exportedAt: new Date().toISOString(),
        data: { categories, tags, promptPresets, history },
    };
}

function normalizeArray(value, fallback = []) {
    return Array.isArray(value) ? value : fallback;
}

/**
 * Restores data from a backup. Callers should ask for confirmation first.
 * @returns {Promise<{categories: number, tags: number, promptPresets: number, history: number}>}
 */
export async function restoreDatabaseBackup(backup, { includeHistory = true } = {}) {
    const data = backup && typeof backup === 'object' ? (backup.data || backup) : null;
    if (!data || typeof data !== 'object') {
        throw new Error('备份文件格式不正确：缺少 data 字段。');
    }
    const categories = normalizeArray(data.categories);
    const tags = normalizeArray(data.tags);
    const promptPresets = normalizeArray(data.promptPresets);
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
                blob: image.dataUrl ? await dataUrlToBlob(image.dataUrl) : null,
            });
        }
        history.push({ ...record, images });
    }

    await clearStore(STORE_NAMES.categories);
    await clearStore(STORE_NAMES.tags);
    await clearStore(STORE_NAMES.promptPresets);
    // When a backup intentionally excludes history, keep the local history so
    // a settings-only export/import does not silently destroy it.
    if (includeHistory) {
        await clearStore(STORE_NAMES.history);
    }
    if (categories.length) await bulkPut(STORE_NAMES.categories, categories);
    if (tags.length) await bulkPut(STORE_NAMES.tags, tags);
    if (promptPresets.length) await bulkPut(STORE_NAMES.promptPresets, promptPresets);
    if (includeHistory && history.length) await bulkPut(STORE_NAMES.history, history);
    await setMeta('seeded', true);
    await setMeta('importedAt', new Date().toISOString());
    return {
        categories: categories.length,
        tags: tags.length,
        promptPresets: promptPresets.length,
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
