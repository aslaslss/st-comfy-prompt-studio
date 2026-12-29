/**
 * Read-only adapters for the two extraction data sources.
 *
 * 1. SillyTavern World Info:
 *    - probes host methods (`ctx.loadWorldInfo` / `ctx.getWorldInfo`) first;
 *    - falls back to `POST /api/worldinfo/get` with `getRequestHeaders()`.
 *
 * 2. 龙血玄黄·数据库 (https://github.com/AlbusKen/shujuku), three read-only layers:
 *    - layer 1: global `window.AutoCardUpdaterAPI` (or `AutoCardUpdaterV2API`),
 *      calling `exportTableAsJson()` and friends; accepts JSON string or object;
 *    - layer 2: chat snapshot scan for `TavernDB_ACU_*` metadata fields;
 *    - layer 3: offline JSON file imported by the user.
 *
 * Nothing in this module ever writes to the database, the chat or host state.
 * It also provides the table/row selection helpers (smart table preselect,
 * long story column filtering, gender filtering, prompt row building).
 */
import { getSTContext } from './stIntegration.js';

/* -------------------------------------------------------------------------- */
/* Small helpers                                                               */
/* -------------------------------------------------------------------------- */

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseMaybeJson(value) {
    if (typeof value !== 'string') return value ?? null;
    const text = value.replace(/^\uFEFF/, '').trim();
    if (!text) return null;
    if (!/^[[{]/.test(text)) return null;
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function cellText(value) {
    if (value == null) return '';
    if (typeof value === 'object') {
        try {
            return JSON.stringify(value);
        } catch {
            return String(value);
        }
    }
    return String(value).trim();
}

function uniqueNames(list) {
    const seen = new Set();
    const result = [];
    for (const item of list) {
        const name = String(item || '').trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        result.push(name);
    }
    return result;
}

/* -------------------------------------------------------------------------- */
/* 1. SillyTavern World Info                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Collects candidate worldbook names bound to the current character, the
 * current chat and global enabled worldbooks.
 * @param {object} ctx SillyTavern context
 */
export function collectWorldInfoNames(ctx = getSTContext()) {
    const characterWorlds = [];
    const chatWorlds = [];
    const globalWorlds = [];
    const char = Array.isArray(ctx?.characters) && ctx?.characterId !== undefined
        ? ctx.characters[ctx.characterId]
        : null;
    const pushChar = (value) => {
        if (Array.isArray(value)) value.forEach(pushChar);
        else if (typeof value === 'string' && value.trim()) characterWorlds.push(value.trim());
    };
    pushChar(char?.data?.extensions?.world);
    pushChar(char?.extensions?.world);
    pushChar(char?.data?.character_book?.name);
    pushChar(char?.character_book?.name);

    const pushChat = (value) => {
        if (Array.isArray(value)) value.forEach(pushChat);
        else if (typeof value === 'string' && value.trim()) chatWorlds.push(value.trim());
    };
    pushChat(ctx?.chatMetadata?.world_info);
    pushChat(ctx?.chat_metadata?.world_info);
    pushChat(ctx?.chatMetadata?.worldInfo);

    const wiSettings = ctx?.worldInfoSettings || ctx?.world_info_settings || ctx?.worldInfo || null;
    const globalRaw = wiSettings?.world_info?.globalSelect
        ?? wiSettings?.globalSelect
        ?? wiSettings?.global_select
        ?? wiSettings?.world_info
        ?? [];
    const pushGlobal = (value) => {
        if (Array.isArray(value)) value.forEach(pushGlobal);
        else if (typeof value === 'string' && value.trim()) globalWorlds.push(value.trim());
    };
    pushGlobal(globalRaw);
    const extraNames = Array.isArray(ctx?.world_names) ? ctx.world_names : Array.isArray(ctx?.worldInfoNames) ? ctx.worldInfoNames : [];
    extraNames.forEach((name) => pushGlobal(name));

    const names = [];
    const add = (name, source) => {
        const clean = String(name || '').trim();
        if (!clean) return;
        let entry = names.find((item) => item.name === clean);
        if (!entry) {
            entry = { name: clean, sources: [] };
            names.push(entry);
        }
        if (!entry.sources.includes(source)) entry.sources.push(source);
    };
    characterWorlds.forEach((name) => add(name, 'character'));
    chatWorlds.forEach((name) => add(name, 'chat'));
    globalWorlds.forEach((name) => add(name, 'global'));

    return {
        characterWorld: uniqueNames(characterWorlds)[0] || '',
        chatWorld: uniqueNames(chatWorlds)[0] || '',
        globalWorlds: uniqueNames(globalWorlds),
        names,
    };
}

/**
 * Normalizes the many World Info entry shapes into a flat list.
 * @param {any} data host response (`{ entries: { '0': {...} } }` or array)
 */
export function normalizeWorldInfoEntries(data) {
    const parsed = parseMaybeJson(data);
    if (!parsed) return [];
    let rawEntries = parsed.entries ?? parsed.worldInfo?.entries ?? parsed;
    if (isPlainObject(rawEntries) && Array.isArray(rawEntries.entries)) rawEntries = rawEntries.entries;
    const list = Array.isArray(rawEntries) ? rawEntries : isPlainObject(rawEntries) ? Object.values(rawEntries) : [];
    const entries = [];
    list.forEach((raw, index) => {
        if (!raw || typeof raw !== 'object') return;
        const rawKeys = Array.isArray(raw.key) ? raw.key : Array.isArray(raw.keys) ? raw.keys : Array.isArray(raw.keysecondary) ? [] : typeof raw.key === 'string' ? raw.key.split(/[,，]/) : [];
        const keys = rawKeys.map((key) => String(key ?? '').trim()).filter(Boolean);
        const content = String(raw.content ?? raw.text ?? raw.value ?? '').trim();
        if (!content) return;
        const title = String(raw.comment || raw.title || raw.name || keys[0] || `条目 ${index + 1}`).trim();
        entries.push({
            uid: raw.uid ?? raw.id ?? index,
            title,
            keys,
            content,
            enabled: raw.disable !== true && raw.enabled !== false && raw.disabled !== true,
        });
    });
    return entries;
}

/**
 * Loads one worldbook's entries. Host method first, `/api/worldinfo/get`
 * fallback second.
 * @returns {Promise<{name: string, entries: object[], source: 'host'|'api'}>}
 */
export async function loadWorldInfoEntries(name, { ctx = getSTContext(), fetchImpl = null } = {}) {
    const worldName = String(name || '').trim();
    if (!worldName) throw new Error('世界书名称为空。');
    let data = null;
    let source = 'host';
    if (typeof ctx?.loadWorldInfo === 'function') {
        data = await ctx.loadWorldInfo(worldName);
    } else if (typeof ctx?.getWorldInfo === 'function') {
        data = await ctx.getWorldInfo(worldName);
    }
    if (!data) {
        const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
        if (!doFetch) throw new Error('当前环境没有可用的 fetch，无法读取世界书。');
        source = 'api';
        const headers = {
            'Content-Type': 'application/json',
            ...(typeof ctx?.getRequestHeaders === 'function' ? ctx.getRequestHeaders() : {}),
        };
        const response = await doFetch('/api/worldinfo/get', {
            method: 'POST',
            headers,
            body: JSON.stringify({ name: worldName }),
        });
        if (!response?.ok) {
            throw new Error(`读取世界书失败：HTTP ${response?.status ?? '?'}`);
        }
        data = await response.json();
    }
    const entries = normalizeWorldInfoEntries(data);
    return { name: worldName, entries, source };
}

/**
 * Converts selected worldbook entries into extraction prompt rows.
 * @param {object[]} entries
 * @param {{worldName?: string, maxChars?: number}} options
 */
export function buildWorldInfoExtractionRows(entries, { worldName = '', maxChars = 1200 } = {}) {
    return (entries || [])
        .filter((entry) => entry && String(entry.content || '').trim())
        .map((entry) => ({
            sourceTable: worldName ? `世界书：${worldName}` : '世界书',
            name: String(entry.title || '世界书条目'),
            gender: '',
            fields: {
                关键词: (entry.keys || []).join(', '),
                正文: String(entry.content || '').trim().slice(0, Math.max(80, Number(maxChars) || 1200)),
            },
        }));
}

/* -------------------------------------------------------------------------- */
/* 2. Shujuku (龙血玄黄·数据库) table parsing                                  */
/* -------------------------------------------------------------------------- */

function normalizeHeaders(list) {
    return (Array.isArray(list) ? list : []).map((header, index) => {
        const text = isPlainObject(header)
            ? String(header.name ?? header.title ?? header.label ?? header.key ?? '')
            : String(header ?? '');
        return text.trim() || `列${index + 1}`;
    });
}

function normalizeTable(id, raw) {
    const parsed = parseMaybeJson(raw);
    if (parsed == null) return null;
    let name = String(id || '');
    let headers = [];
    let rows = [];

    const fromObjects = (objects) => {
        headers = Array.from(new Set(objects.flatMap((row) => Object.keys(row))));
        rows = objects.map((row) => headers.map((header) => cellText(row[header])));
    };

    if (Array.isArray(parsed)) {
        if (parsed.length && isPlainObject(parsed[0])) {
            fromObjects(parsed);
        } else if (parsed.length && Array.isArray(parsed[0])) {
            headers = normalizeHeaders(parsed[0]);
            rows = parsed.slice(1).map((row) => headers.map((_, index) => cellText(Array.isArray(row) ? row[index] : '')));
        }
    } else if (isPlainObject(parsed)) {
        name = String(parsed.name || parsed.title || parsed.tableName || parsed.sheetName || id || '未命名表格');
        const explicitHeaders = Array.isArray(parsed.headers) ? parsed.headers : Array.isArray(parsed.columns) ? parsed.columns : null;
        const content = parsed.content ?? parsed.data ?? parsed.values ?? parsed.table ?? null;
        if (Array.isArray(content)) {
            if (content.length && isPlainObject(content[0])) {
                fromObjects(content);
            } else if (content.length && Array.isArray(content[0])) {
                if (explicitHeaders) {
                    headers = normalizeHeaders(explicitHeaders);
                    const looksLikeHeaderRow = content[0].length === headers.length
                        && content[0].every((cell, index) => String(cell ?? '').trim() === headers[index]);
                    const body = looksLikeHeaderRow ? content.slice(1) : content;
                    rows = body.map((row) => headers.map((_, index) => cellText(Array.isArray(row) ? row[index] : '')));
                } else {
                    headers = normalizeHeaders(content[0]);
                    rows = content.slice(1).map((row) => headers.map((_, index) => cellText(Array.isArray(row) ? row[index] : '')));
                }
            } else if (!content.length && explicitHeaders) {
                headers = normalizeHeaders(explicitHeaders);
            }
        } else if (explicitHeaders && Array.isArray(parsed.rows)) {
            headers = normalizeHeaders(explicitHeaders);
            rows = parsed.rows.map((row) => {
                if (isPlainObject(row)) return headers.map((header, index) => cellText(row[header] ?? row[Object.keys(row)[index]]));
                return headers.map((_, index) => cellText(Array.isArray(row) ? row[index] : ''));
            });
        } else if (Array.isArray(parsed.rows)) {
            if (parsed.rows.length && isPlainObject(parsed.rows[0])) {
                fromObjects(parsed.rows);
            } else if (parsed.rows.length && Array.isArray(parsed.rows[0])) {
                headers = normalizeHeaders(parsed.rows[0]);
                rows = parsed.rows.slice(1).map((row) => headers.map((_, index) => cellText(Array.isArray(row) ? row[index] : '')));
            }
        }
    }
    if (!name) name = String(id || '未命名表格');
    return { id: String(id || name), name, headers, rows };
}

/**
 * Unwraps ACU v2 isolated storage snapshots:
 *   { _acu_storage_version: 2, storageFrame: { checkpoint: { data }, perSheetCheckpoints } }
 * Handles both direct frames and `TavernDB_ACU_IsolatedData` buckets keyed by chat/sheet.
 */
function extractAcuStorageTables(payload) {
    if (!payload || typeof payload !== 'object') return [];
    const candidates = [];
    const visited = new Set();
    const pushTables = (tables, recency = 0) => {
        for (const table of tables || []) {
            if (table && ((table.headers && table.headers.length) || (table.rows && table.rows.length))) {
                candidates.push({ table, recency });
            }
        }
    };
    const visit = (node, depth = 0) => {
        if (!node || typeof node !== 'object' || depth > 4 || visited.has(node)) return;
        visited.add(node);
        if (Array.isArray(node)) {
            for (const item of node) visit(item, depth + 1);
            return;
        }
        const frame = node.storageFrame || node.storage_frame;
        if (frame && typeof frame === 'object') {
            const cp = frame.checkpoint || frame.check_point;
            const cpData = cp && typeof cp === 'object' ? (cp.data ?? cp.payload ?? null) : null;
            if (cpData) pushTables(parseShujukuPayload(cpData, { skipAcu: true }), 0);
            const perSheet = frame.perSheetCheckpoints || frame.per_sheet_checkpoints;
            if (perSheet && typeof perSheet === 'object') {
                const entries = Array.isArray(perSheet)
                    ? perSheet.map((entry, idx) => ({ key: entry?.sheetId || entry?.sheetName || entry?.name || `sheet_${idx}`, entry }))
                    : Object.entries(perSheet).map(([key, entry]) => ({ key, entry }));
                const ranked = entries.map(({ key, entry }, idx) => ({
                    key,
                    entry,
                    idx,
                    ts: Number(entry?.updatedAt ?? entry?.savedAt ?? entry?.timestamp ?? entry?.ts ?? entry?.version ?? 0) || 0,
                })).sort((a, b) => (b.ts - a.ts) || (b.idx - a.idx));
                for (const { key, entry, ts } of ranked) {
                    if (!entry || typeof entry !== 'object') continue;
                    const rawData = entry.data ?? entry.checkpoint?.data ?? entry.payload ?? entry.value ?? entry;
                    let parsed = parseShujukuPayload(rawData, { skipAcu: true });
                    if (!parsed.length && (Array.isArray(rawData) || isPlainObject(rawData))) {
                        const single = normalizeTable(entry.name || entry.sheetName || key, rawData);
                        if (single && (single.headers.length || single.rows.length)) parsed = [single];
                    }
                    pushTables(parsed, ts || 1);
                }
            }
        }
        if (depth < 3) {
            for (const [key, value] of Object.entries(node)) {
                if (key === 'storageFrame' || key === 'storage_frame' || key === 'checkpoint' || key === 'check_point'
                    || key === 'perSheetCheckpoints' || key === 'per_sheet_checkpoints') continue;
                if (value && typeof value === 'object') visit(value, depth + 1);
            }
        }
    };
    visit(payload);
    if (!candidates.length) return [];
    candidates.sort((a, b) => b.recency - a.recency);
    const seen = new Set();
    const out = [];
    for (const { table } of candidates) {
        const key = `${table.id}::${table.name}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(table);
    }
    return out;
}

/**
 * Parses a Shujuku payload (string or object) into normalized tables.
 * Supports the `sheet_*` structure (`{ name, content: [[headers],[...rows]] }`),
 * `tables` / `sheets` containers, `headers + rows` variants and object rows.
 * Also unwraps ACU v2 `storageFrame` / `TavernDB_ACU_IsolatedData` snapshots.
 *
 * @param {any} payload
 * @param {{skipAcu?: boolean}} options
 * @returns {Array<{id:string, name:string, headers:string[], rows:string[][]}>}
 */
export function parseShujukuPayload(payload, { skipAcu = false } = {}) {
    const parsed = parseMaybeJson(payload);
    if (parsed == null) return [];
    const tables = [];
    const pushTable = (id, raw) => {
        const table = normalizeTable(id, raw);
        if (table && (table.headers.length || table.rows.length)) tables.push(table);
    };
    if (Array.isArray(parsed)) {
        parsed.forEach((item, index) => {
            if (!isPlainObject(item)) return;
            const id = item.id || item.name || `table_${index + 1}`;
            pushTable(id, item);
        });
    } else if (isPlainObject(parsed)) {
        const container = parsed.tables ?? parsed.sheets ?? parsed.sheetData ?? parsed.sheet_data ?? null;
        if (Array.isArray(container)) {
            container.forEach((item, index) => {
                if (!isPlainObject(item)) return;
                pushTable(item.id || item.name || `table_${index + 1}`, item);
            });
        } else if (isPlainObject(container)) {
            for (const [key, value] of Object.entries(container)) pushTable(key, value);
        } else {
            const sheetKeys = Object.keys(parsed).filter((key) => /^sheet_/i.test(key)
                || (isPlainObject(parsed[key]) && ('content' in parsed[key] || 'rows' in parsed[key])));
            if (sheetKeys.length) {
                for (const key of sheetKeys) pushTable(key, parsed[key]);
            } else if ('content' in parsed || 'rows' in parsed || 'headers' in parsed) {
                pushTable(parsed.id || parsed.name || 'table_1', parsed);
            } else {
                for (const [key, value] of Object.entries(parsed)) {
                    if (Array.isArray(value) || isPlainObject(value)) pushTable(key, value);
                }
            }
        }
    }
    if (!skipAcu) {
        const acuTables = extractAcuStorageTables(parsed);
        if (acuTables.length) tables.push(...acuTables);
    }
    const seen = new Set();
    return tables.map((table, index) => {
        let id = table.id || `table_${index + 1}`;
        let suffix = 2;
        while (seen.has(id)) {
            id = `${table.id}#${suffix}`;
            suffix += 1;
        }
        seen.add(id);
        return { ...table, id };
    });
}

export function getShujukuApi(win = globalThis) {
    const pick = (scope) => scope?.AutoCardUpdaterAPI
        || scope?.AutoCardUpdaterV2API
        || scope?.SeseLedgerAPI?.__legacyFace
        || scope?.SeseLedgerAPI
        || scope?.TavernDB_API
        || scope?.stMemoryEnhancement
        || null;
    const direct = pick(win);
    if (direct) return direct;
    // Same-origin iframe fallback (SillyTavern hosts may mount the DB plugin in a parent frame).
    try {
        if (win && win.parent && win.parent !== win) {
            const parentApi = pick(win.parent);
            if (parentApi) return parentApi;
        }
    } catch {
        // Cross-origin parent access throws; ignore safely.
    }
    return null;
}

/**
 * Layer 1: read-only global API export.
 * @returns {Promise<{ok:boolean, source:'api', method:string, tables:object[], reason?:string}>}
 */
export async function readShujukuViaApi(win = globalThis) {
    const api = getShujukuApi(win);
    if (!api) return { ok: false, source: 'api', method: '', tables: [], reason: 'no-api' };
    const candidates = [
        'exportTableAsJson',
        'exportTablesAsJson',
        'exportAllTablesAsJson',
        'getAllTableData',
        'getAllTables',
        'getTables',
        'getTableData',
        'exportTables',
        'getSheetData',
        'getCurrentChatTables',
        'exportTableSnapshotsAtMessages',
    ];
    for (const method of candidates) {
        if (typeof api[method] !== 'function') continue;
        try {
            const raw = await api[method]();
            const tables = parseShujukuPayload(raw);
            if (tables.length) return { ok: true, source: 'api', method, tables };
        } catch {
            // Try the next candidate method; the database must stay untouched.
        }
    }
    for (const prop of ['tables', 'sheets', 'data']) {
        try {
            const raw = api?.[prop];
            if (!raw || typeof raw !== 'object') continue;
            const tables = parseShujukuPayload(raw);
            if (tables.length) return { ok: true, source: 'api', method: prop, tables };
        } catch {
            // Ignore unreadable fallback properties.
        }
    }
    return { ok: false, source: 'api', method: '', tables: [], reason: 'empty' };
}

/**
 * Layer 2: read-only scan of recent chat messages (and chat metadata / opening
 * message) for `TavernDB_ACU_*`, `tavern_db*`, `sese_ledger*`, `hash_sheets`,
 * `dataTable` / `tableData` table snapshots.
 */
export function readShujukuFromChat(ctx = getSTContext(), { maxMessages = 100 } = {}) {
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const limit = Math.max(1, Math.min(200, Number(maxMessages) || 100));
    const start = Math.max(0, chat.length - limit);
    const isTableKey = (key) => /^TavernDB_ACU/i.test(key)
        || /tavern_db/i.test(key)
        || /sese_ledger/i.test(key)
        || /^hash_sheets$/i.test(key)
        || /^(dataTable|tableData)$/i.test(key);

    const collectFound = (container, depth = 0, found = []) => {
        if (!container || typeof container !== 'object' || depth > 3) return found;
        for (const [key, value] of Object.entries(container)) {
            if (isTableKey(key)) {
                found.push({ key, value });
            } else if (depth < 2 && value && typeof value === 'object'
                && ['extra', 'metadata', 'variables', 'data', 'swipe_info', 'chatMetadata', 'chat_metadata'].includes(key)) {
                collectFound(value, depth + 1, found);
            }
        }
        return found;
    };

    const tablesFromFound = (found) => {
        if (!found.length) return [];
        const tables = [];
        for (const { value } of found) {
            const parsed = parseMaybeJson(value);
            if (!parsed) continue;
            const direct = parseShujukuPayload(parsed);
            if (direct.length) tables.push(...direct);
            const acuTables = extractAcuStorageTables(parsed);
            if (acuTables.length) tables.push(...acuTables);
            if (isPlainObject(parsed)) {
                for (const [key, inner] of Object.entries(parsed)) {
                    if (!/^TavernDB_ACU/i.test(key) && !/table/i.test(key)) continue;
                    const nested = parseShujukuPayload(inner);
                    if (nested.length) tables.push(...nested);
                }
            }
        }
        if (!tables.length) return [];
        const deduped = [];
        const seen = new Set();
        for (const table of tables) {
            const key = `${table.id}::${table.name}`;
            if (seen.has(key)) continue;
            seen.add(key);
            deduped.push(table);
        }
        return deduped;
    };

    const tryContainer = (container, messageIndex) => {
        if (!container || typeof container !== 'object') return null;
        const found = collectFound(container);
        if (!found.length) return null;
        const tables = tablesFromFound(found);
        if (!tables.length) return null;
        return { ok: true, source: 'chat', tables, messageIndex, key: found[0].key };
    };

    for (let index = chat.length - 1; index >= start; index -= 1) {
        const res = tryContainer(chat[index], index);
        if (res) return res;
    }
    // Also inspect the opening message (index 0) even when the chat is longer than the window.
    if (start > 0 && chat.length > 0) {
        const first = tryContainer(chat[0], 0);
        if (first) return first;
    }
    // Chat-level metadata snapshots (ctx.chatMetadata / ctx.chat_metadata).
    const metadata = ctx?.chatMetadata || ctx?.chat_metadata;
    if (metadata && typeof metadata === 'object') {
        const metaRes = tryContainer(metadata, -1);
        if (metaRes) return metaRes;
    }
    return { ok: false, source: 'chat', tables: [], messageIndex: -1, key: '' };
}

/**
 * Tries layer 1 (global API) then layer 2 (chat snapshot).
 */
export async function loadShujukuTables({ ctx = getSTContext(), win = globalThis } = {}) {
    const api = await readShujukuViaApi(win);
    if (api.ok) {
        return {
            ok: true,
            source: 'api',
            method: api.method,
            tables: api.tables,
            message: `已通过 AutoCardUpdaterAPI.${api.method}() 读取 ${api.tables.length} 张表。`,
        };
    }
    const chat = readShujukuFromChat(ctx);
    if (chat.ok) {
        return {
            ok: true,
            source: 'chat',
            method: 'chat-snapshot',
            tables: chat.tables,
            message: `未检测到可用的全局导出 API，已从聊天记录快照（${chat.key}）读取 ${chat.tables.length} 张表。`,
        };
    }
    return {
        ok: false,
        source: 'none',
        method: '',
        tables: [],
        message: '未检测到 window.AutoCardUpdaterAPI / AutoCardUpdaterV2API，聊天记录里也没有 TavernDB_ACU_* 表格快照。可以手动导入数据库编辑器导出的 JSON 文件。',
    };
}

/**
 * Layer 3: parses a user-imported Shujuku JSON file.
 */
export function importShujukuJsonText(text) {
    const parsed = parseMaybeJson(text);
    if (parsed == null) throw new Error('文件不是有效的 JSON。');
    const tables = parseShujukuPayload(parsed);
    if (!tables.length) throw new Error('JSON 中没有识别到表格（需要 sheet_* / tables / content / rows 结构）。');
    return { ok: true, source: 'file', tables };
}

/* -------------------------------------------------------------------------- */
/* Table selection & extraction rows                                           */
/* -------------------------------------------------------------------------- */

export const TABLE_POSITIVE_NAME_RE = /(人物|角色|主角|恋爱对象|伙伴|NPC|在场|外貌|身材|服装|穿着|衣柜|衣装)/i;
export const TABLE_HARD_NEGATIVE_NAME_RE = /(日记|纪要|备忘录|地图|地点|技能|检定|杂表|物品|背包|装备|道具|任务|时间线|事件|里程碑|性格偏移|偏移|生理|反应|选项|全局数据|检定建议|商店|商城|货币|账单|抽奖|战利品|公告)/i;
// Kept as an exported alias so wizard pre-selection and auto-sync share the same negative list.
export const TABLE_NEGATIVE_NAME_RE = TABLE_HARD_NEGATIVE_NAME_RE;
export const ROW_POSITIVE_HEADER_RE = /(姓名|角色名|人物名|外貌|外貌特征|身材|服装|穿着|衣着|服饰|性别|绘图提示词|绘图外貌提示词|外貌提示词|生图提示词|image_prompt|appearance_prompt)/i;

export const NAME_HEADER_RE = /(姓名|名字|名称|角色名|人物名|名讳)/;
export const NON_PERSON_NAME_HEADER_RE = /(技能|物品|装备|道具|任务|地点|地名|场景|事件|里程碑|选项|标题|项目|道具名|技能名|武器|药水|建筑)/i;
export const PERSON_NAME_HEADER_RE = /^(?!.*(?:技能|物品|装备|道具|任务|地点|地名|场景|事件|里程碑|选项|标题|项目|道具名|技能名|武器|药水|建筑)).*(?:姓名|名字|角色名|人物名|名讳|称呼|代号|姓名\/称呼|角色名称|人物名称|^名称$|^名字$|^角色$|^人物$|^name$|^character$|^character_name$)/i;
export const GENDER_HEADER_RE = /(性别|gender)/i;
export const APPEARANCE_HEADER_RE = /(外貌特征|外貌描写|外貌描述|外貌|长相|容貌|相貌|体型|身材|体态|外观|样貌|形象特征|形象描述|形象|立绘描述|画风外貌|appearance)/i;
export const CLOTHING_HEADER_RE = /(服装|穿着|衣着|服饰|衣服|穿搭|装扮)/;
export const IMAGE_PROMPT_HEADER_RE = /(绘图提示词|绘图外貌提示词|外貌提示词|生图提示词|image_prompt|appearance_prompt)/i;
export const BODY_PROMPT_HEADER_RE = /(身材提示词|体型提示词|body_prompt|figure_prompt)/i;
export const SCENE_PROMPT_HEADER_RE = /(场景绘图词|场景提示词|scene_prompt)/i;
export const OUTFIT_PROMPT_HEADER_RE = /(穿搭绘图词|服装绘图词|服装提示词|outfit_prompt)/i;
export const DRAW_ASSET_TABLE_RE = /(绘图资产表|生图资产表|draw_assets|image_assets|hui_?tu_?zi_?chan_?biao)/i;
export const ASSET_TYPE_HEADER_RE = /(资产类型|类型|asset_type)/i;
export const ASSET_OWNER_HEADER_RE = /(归属角色|所属角色|角色|owner_character)/i;
export const ASSET_THEME_HEADER_RE = /(题材标签|主题标签|风格标签|题材|theme_tag|style_theme)/i;
export const ASSET_NOTE_HEADER_RE = /(备注|说明|简介|note_text)/i;
export const LONG_STORY_HEADER_RE = /(过往经历|最近亲密互动|恋爱日记|日记|经历|纪要|回忆|剧情|故事|背景故事|备忘录|总结|记录|事件|时间线|关系|好感|亲密度)/;

export function tableRowCount(table) {
    return Array.isArray(table?.rows) ? table.rows.length : 0;
}

export function tableColumnCount(table) {
    return Array.isArray(table?.headers) ? table.headers.length : 0;
}

export function tableMetaLabel(table) {
    return `${tableRowCount(table)}行·${tableColumnCount(table)}列`;
}

export function getRowObject(table, rowIndex) {
    const headers = Array.isArray(table?.headers) ? table.headers : [];
    const row = Array.isArray(table?.rows) ? table.rows[rowIndex] || [] : [];
    const object = {};
    headers.forEach((header, index) => {
        object[header] = String(row[index] ?? '');
    });
    return object;
}

export function findHeader(headers, re) {
    return (headers || []).find((header) => re.test(String(header || ''))) || '';
}

export function pickField(object, re) {
    const header = findHeader(Object.keys(object || {}), re);
    return header ? String(object[header] ?? '').trim() : '';
}

export function isLongStoryHeader(header) {
    const text = String(header || '');
    if (IMAGE_PROMPT_HEADER_RE.test(text) || SCENE_PROMPT_HEADER_RE.test(text) || OUTFIT_PROMPT_HEADER_RE.test(text)) return false;
    return LONG_STORY_HEADER_RE.test(text);
}

export function normalizeGenderValue(raw) {
    const value = String(raw ?? '').trim().toLowerCase();
    if (!value) return '';
    if (['female', 'f', '女', '女性', '姑娘', '女子', '女生'].includes(value) || value.includes('女')) return 'female';
    if (['male', 'm', '男', '男性', '男子', '男生'].includes(value) || value.includes('男')) return 'male';
    return 'other';
}

/**
 * Smart preselect: picks non-empty tables whose name/headers look like
 * character tables and skips diary / meeting-minutes / map / skill tables.
 * @returns {{selected: string[], skipped: Array<{id:string, reason:string}>}}
 */
export function selectTablesSmart(tables) {
    const selected = [];
    const skipped = [];
    for (const table of tables || []) {
        if (!tableRowCount(table)) {
            skipped.push({ id: table.id, reason: 'empty' });
            continue;
        }
        const name = String(table.name || '');
        const headerText = (table.headers || []).join(' ');
        const isDrawAssetTable = DRAW_ASSET_TABLE_RE.test(name) || DRAW_ASSET_TABLE_RE.test(String(table.id || ''));
        if (isDrawAssetTable || isCharacterInfoTable(table)) {
            selected.push(table.id);
            continue;
        }
        const negativeName = TABLE_HARD_NEGATIVE_NAME_RE.test(name);
        const relationLikeName = /(关系表|好感表|好感度表|状态栏|设定集)/i.test(name);
        const positiveName = TABLE_POSITIVE_NAME_RE.test(name);
        const positiveHeader = ROW_POSITIVE_HEADER_RE.test(headerText);
        if (negativeName || relationLikeName || positiveName || positiveHeader) {
            skipped.push({ id: table.id, reason: 'non-character' });
        } else {
            skipped.push({ id: table.id, reason: 'no-character-signal' });
        }
    }
    return { selected, skipped };
}

/**
 * Row summary for the wizard's row checkboxes: name, gender and a 40-char
 * appearance preview.
 */
export function rowPreviewInfo(table, rowIndex) {
    const object = getRowObject(table, rowIndex);
    const name = pickField(object, NAME_HEADER_RE) || `第 ${rowIndex + 1} 行`;
    const genderRaw = pickField(object, GENDER_HEADER_RE);
    const gender = normalizeGenderValue(genderRaw);
    const appearance = pickField(object, APPEARANCE_HEADER_RE);
    const clothing = pickField(object, CLOTHING_HEADER_RE);
    const imagePrompt = pickField(object, IMAGE_PROMPT_HEADER_RE);
    const scenePrompt = pickField(object, SCENE_PROMPT_HEADER_RE);
    const fallback = Object.entries(object)
        .filter(([header, value]) => value && !isLongStoryHeader(header) && !NAME_HEADER_RE.test(header) && !GENDER_HEADER_RE.test(header))
        .map(([, value]) => value)
        .join(' ');
    const preview = (appearance || imagePrompt || clothing || fallback).replace(/\s+/g, ' ').trim().slice(0, 40);
    return {
        index: rowIndex,
        name,
        genderRaw,
        gender,
        appearance,
        clothing,
        imagePrompt,
        scenePrompt,
        preview,
    };
}

/**
 * Builds the rows sent to the extraction prompt from selected tables/rows.
 * @param {{
 *   tables?: object[],
 *   selectedTableIds?: string[]|Set<string>,
 *   selectedRows?: string[]|Set<string>|null,
 *   genderFilter?: 'all'|'female'|'male',
 *   excludeLongText?: boolean,
 *   columnOverrides?: Record<string, 'include'|'exclude'>,
 *   maxCharsPerRow?: number
 * }} options
 */
export function buildExtractionRows({
    tables = [],
    selectedTableIds = [],
    selectedRows = null,
    genderFilter = 'all',
    excludeLongText = true,
    columnOverrides = {},
    maxCharsPerRow = 900,
} = {}) {
    const tableIds = new Set(selectedTableIds || []);
    const rowFilter = selectedRows == null ? null : new Set(selectedRows);
    const rows = [];
    const columns = new Set();
    const skipped = { gender: 0, empty: 0 };
    let totalChars = 0;
    for (const table of tables || []) {
        if (!tableIds.has(table.id)) continue;
        const headers = Array.isArray(table.headers) ? table.headers : [];
        const keptHeaders = filterColumnsForExtraction(table, { excludeLongText, columnOverrides });
        for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
            const rowKey = `${table.id}::${rowIndex}`;
            if (rowFilter && !rowFilter.has(rowKey)) continue;
            const object = getRowObject(table, rowIndex);
            const name = pickField(object, NAME_HEADER_RE) || '';
            const genderRaw = pickField(object, GENDER_HEADER_RE);
            const gender = normalizeGenderValue(genderRaw);
            const appearance = pickField(object, APPEARANCE_HEADER_RE);
            const clothing = pickField(object, CLOTHING_HEADER_RE);
            const imagePrompt = pickField(object, IMAGE_PROMPT_HEADER_RE);
            const scenePrompt = pickField(object, SCENE_PROMPT_HEADER_RE);
            const hasAnyContent = headers.some((header) => String(object[header] ?? '').trim());
            if (!hasAnyContent && !name && !appearance && !clothing && !imagePrompt && !scenePrompt) {
                skipped.empty += 1;
                continue;
            }
            if (genderFilter && genderFilter !== 'all' && gender !== genderFilter) {
                skipped.gender += 1;
                continue;
            }
            const fields = {};
            let used = 0;
            const budget = Math.max(120, Number(maxCharsPerRow) || 900);
            for (const header of headers) {
                if (!keptHeaders.includes(header)) continue;
                let value = String(object[header] ?? '').trim();
                if (!value) continue;
                if (used + value.length > budget) {
                    const remaining = Math.max(0, budget - used);
                    if (remaining < 8) break;
                    value = `${value.slice(0, remaining)}…`;
                }
                fields[header] = value;
                used += value.length;
                columns.add(header);
                if (used >= budget) break;
            }
            rows.push({
                tableId: table.id,
                tableName: table.name,
                sourceTable: table.name,
                rowIndex,
                name: name || `第 ${rowIndex + 1} 行`,
                gender,
                imagePrompt,
                scenePrompt,
                fields,
            });
            totalChars += used;
        }
    }
    return {
        rows,
        skipped,
        columns: Array.from(columns),
        totalChars,
    };
}

/** Stable key for a per-table column override. */
export function columnOverrideKey(table, header) {
    const name = String(table?.name || table?.id || '');
    return `${name}::${String(header ?? '')}`;
}

/**
 * Resolves whether a column participates in extraction, honouring explicit
 * per-column overrides ("include" / "exclude") on top of the global heuristic.
 * @returns {{ kept: boolean, longStory: boolean, overridden: boolean }}
 */
export function resolveColumnState(table, header, { excludeLongText = true, columnOverrides = {} } = {}) {
    const override = columnOverrides && typeof columnOverrides === 'object'
        ? columnOverrides[columnOverrideKey(table, header)]
        : '';
    const longStory = isLongStoryHeader(header);
    if (override === 'include') return { kept: true, longStory, overridden: true };
    if (override === 'exclude') return { kept: false, longStory, overridden: true };
    return { kept: !(excludeLongText && longStory), longStory, overridden: false };
}

/**
 * Convenience helper used by tests / UI diagnostics: describes which columns
 * would be kept for a table under `excludeLongText` and per-column overrides.
 */
export function filterColumnsForExtraction(table, { excludeLongText = true, columnOverrides = {} } = {}) {
    const headers = Array.isArray(table?.headers) ? table.headers : [];
    return headers.filter((header) => resolveColumnState(table, header, { excludeLongText, columnOverrides }).kept);
}

const PROTAGONIST_TABLE_RE = /(主角信息表|主角表|主角信息|sheet_zhu_jue_xin_xi_biao|sheet_protagonist|zhujuexinxibiao)/i;
const DIRECT_CHAR_TABLE_RE = /(恋爱对象|攻略对象|后宫|重要角色|人物信息|角色信息|角色档案|人物档案|人物设定|角色设定|人物列表|角色列表|登场角色|已登场|伙伴|队友|同伴|成员|配角|花名册|名册|通讯录|NPC|人物表|角色表|女角|男角)/i;
const DIRECT_NSFW_TABLE_RE = /(nsfw|性癖|亲密|身体信息)/i;
/** Returns true when a table name / id / uid refers to the protagonist sheet (never synced as an NPC character table). */
export function isProtagonistTable(tableOrName) {
    if (typeof tableOrName === 'string') return PROTAGONIST_TABLE_RE.test(tableOrName);
    if (!tableOrName || typeof tableOrName !== 'object') return false;
    return [tableOrName.name, tableOrName.id, tableOrName.uid].some((v) => PROTAGONIST_TABLE_RE.test(String(v || '')));
}
const SUMMARY_HEADER_RE = /(一句话介绍|介绍|简介|身份|职业|定位|性格|备注|关系|称呼)/;
const INVALID_PERSON_NAME_RE = /^(无|暂无|未填写|待补充|待定|未知|空|none|null|n\/a|-+|—+)$/i;

function isInvalidPersonName(name) {
    const text = String(name || '').trim();
    return !text || INVALID_PERSON_NAME_RE.test(text);
}

/**
 * Directly extracts structured character records carrying `imagePrompt` from
 * character tables (主角信息表 / 恋爱对象表 / 重要角色表) and joins matching rows
 * from NSFW信息表 by character name, enabling zero-LLM fast sync.
 * @param {Array<{id:string, name:string, headers:string[], rows:string[][]}>} tables
 */
export function extractDirectDatabaseCharacters(tables = []) {
    const list = Array.isArray(tables) ? tables : [];
    const nsfwByName = new Map();
    for (const table of list) {
        const tName = String(table?.name || '');
        if (!DIRECT_NSFW_TABLE_RE.test(tName)) continue;
        for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
            const obj = getRowObject(table, rowIndex);
            const name = pickField(obj, NAME_HEADER_RE);
            if (isInvalidPersonName(name)) continue;
            const key = name.trim().toLowerCase();
            const nsfwPrompt = pickField(obj, IMAGE_PROMPT_HEADER_RE);
            const fields = {};
            for (const [k, v] of Object.entries(obj)) {
                const val = String(v ?? '').trim();
                if (val && !NAME_HEADER_RE.test(k)) fields[k] = val;
            }
            const prev = nsfwByName.get(key) || { nsfwPrompt: '', nsfwFields: {}, sourceTable: tName };
            nsfwByName.set(key, {
                nsfwPrompt: prev.nsfwPrompt || nsfwPrompt,
                nsfwFields: { ...prev.nsfwFields, ...fields },
                sourceTable: prev.sourceTable || tName,
            });
        }
    }

    const byName = new Map();
    const order = [];
    for (const table of list) {
        const tName = String(table?.name || '');
        if (isProtagonistTable(table)) continue;
        if (DIRECT_NSFW_TABLE_RE.test(tName) && !DIRECT_CHAR_TABLE_RE.test(tName)) continue;
        if (!isCharacterInfoTable(table)) continue;
        for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
            const obj = getRowObject(table, rowIndex);
            const name = pickField(obj, PERSON_NAME_HEADER_RE);
            if (isInvalidPersonName(name)) continue;
            const key = name.trim().toLowerCase();
            const genderRaw = pickField(obj, GENDER_HEADER_RE);
            const gender = normalizeGenderValue(genderRaw);
            const appearance = pickField(obj, APPEARANCE_HEADER_RE);
            const clothing = pickField(obj, CLOTHING_HEADER_RE);
            const imagePrompt = pickField(obj, IMAGE_PROMPT_HEADER_RE);
            const summary = pickField(obj, SUMMARY_HEADER_RE);
            const nsfwJoin = nsfwByName.get(key) || null;
            const existing = byName.get(key);
            if (existing) {
                if (!existing.gender && gender) existing.gender = gender;
                if (!existing.genderRaw && genderRaw) existing.genderRaw = genderRaw;
                if (!existing.appearance && appearance) existing.appearance = appearance;
                if (!existing.clothing && clothing) existing.clothing = clothing;
                if (!existing.imagePrompt && imagePrompt) existing.imagePrompt = imagePrompt;
                if (!existing.summary && summary) existing.summary = summary;
                existing.fields = { ...existing.fields, ...obj };
                continue;
            }
            const entry = {
                name: name.trim(),
                gender,
                genderRaw,
                appearance,
                clothing,
                imagePrompt,
                hasImagePrompt: Boolean(imagePrompt),
                nsfwPrompt: nsfwJoin?.nsfwPrompt || '',
                nsfwFields: nsfwJoin?.nsfwFields ? { ...nsfwJoin.nsfwFields } : {},
                summary,
                sourceTable: tName,
                rowIndex,
                fields: { ...obj },
            };
            byName.set(key, entry);
            order.push(entry);
        }
    }
    return order;
}

const PRESENT_CHAR_TABLE_RE = /(在场角色表|在场人物|present_char)/i;
const WORLD_MAP_TABLE_RE = /(世界地图点|地图点|地点表|world_map)/i;
const LOCATION_NAME_HEADER_RE = /(地点名称|地名|场景名|名称|name)/i;
const NSFW_BODY_HEADER_RE = /(身高|体重|三围|罩杯|身材|特异性征)/;

/**
 * Structure-first character table detection:
 *  - hard rejects draw-asset / pure non-human / present-cast / world-map / NSFW-only tables;
 *  - requires a legal person-name column (PERSON_NAME_HEADER_RE);
 *  - Track A: any table name with person-name + appearance/image-prompt columns;
 *  - Track B: character-table-like name + at least one trait column
 *    (gender / summary / appearance / image prompt), rejecting pure relation tables.
 */
export function isCharacterInfoTable(table) {
    if (!table || typeof table !== 'object') return false;
    if (isProtagonistTable(table)) return false;
    const tName = String(table.name || '');
    const tId = String(table.id || '');
    if (DRAW_ASSET_TABLE_RE.test(tName) || DRAW_ASSET_TABLE_RE.test(tId)) return false;
    if (TABLE_HARD_NEGATIVE_NAME_RE.test(tName)) return false;
    if (PRESENT_CHAR_TABLE_RE.test(tName) || WORLD_MAP_TABLE_RE.test(tName)) return false;
    const headers = (Array.isArray(table.headers) ? table.headers : []).map((h) => String(h || ''));
    const hasPersonName = headers.some((h) => PERSON_NAME_HEADER_RE.test(h) && !NON_PERSON_NAME_HEADER_RE.test(h));
    if (!hasPersonName) return false;
    const hasAppearance = headers.some((h) => APPEARANCE_HEADER_RE.test(h));
    const hasImagePrompt = headers.some((h) => IMAGE_PROMPT_HEADER_RE.test(h));
    const hasGender = headers.some((h) => GENDER_HEADER_RE.test(h));
    const hasSummary = headers.some((h) => SUMMARY_HEADER_RE.test(h));
    const isDirectNsfwOnly = DIRECT_NSFW_TABLE_RE.test(tName) && !DIRECT_CHAR_TABLE_RE.test(tName);
    if (isDirectNsfwOnly && !hasAppearance) return false;
    // Track A: strong generic signal (any table name).
    if (hasAppearance || hasImagePrompt) return true;
    // Track B: character-table-like name + trait column.
    if (!DIRECT_CHAR_TABLE_RE.test(tName)) return false;
    if (/(关系表|好感表|好感度表)/i.test(tName) && !(hasSummary || hasGender)) return false;
    return Boolean(hasGender || hasSummary);
}

function normalizeAssetType(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    if (['角色', '人物', 'character', 'char'].includes(s) || s.includes('角色') || s.includes('人物')) return 'character';
    if (['服装', '穿搭', '衣着', '服饰', 'outfit', 'clothing'].includes(s) || s.includes('服') || s.includes('装') || s.includes('穿搭')) return 'outfit';
    if (['场景', '地点', '背景', 'scene', 'location'].includes(s) || s.includes('场景') || s.includes('地点')) return 'scene';
    if (['动作', '表情', '姿势', 'pose', 'action'].includes(s) || s.includes('动作') || s.includes('姿势')) return 'pose';
    return '';
}

function hasEnglishPromptSignal(text) {
    const s = String(text || '').trim();
    if (!s) return false;
    const latinChars = (s.match(/[A-Za-z]/g) || []).length;
    return latinChars >= 6;
}

/**
 * Unified single-pass scanner for linked database templates & 3rd-party Chinese templates.
 * Returns:
 *  - `hasDirectAppearanceCol`: whether any character info table defines an `外貌提示词` / `appearance_prompt` column
 *  - `hasDrawAssetTable`: whether legacy `绘图资产表` exists in `tables` (read-only backward compatibility)
 *  - `directCharacters`: 0-AI English characters from character tables with `外貌提示词` / `绘图提示词` & legacy `绘图资产表`
 *  - `directOutfits`: 0-AI English outfits from legacy `绘图资产表` & `在场角色表` (`穿搭绘图词`)
 *  - `directScenes`: 0-AI English scenes from legacy `绘图资产表` & `世界地图点` (`场景绘图词`)
 *  - `zhSkeletonCharacters`: 3rd-party fallback Chinese characters lacking direct English prompts
 */
export function extractDirectDatabaseAssets(tables = []) {
    const list = Array.isArray(tables) ? tables : [];
    let hasDrawAssetTable = false;
    let hasDirectAppearanceCol = false;

    // 1) Index NSFW body info by character name
    const nsfwByName = new Map();
    for (const table of list) {
        const tName = String(table?.name || '');
        if (!DIRECT_NSFW_TABLE_RE.test(tName)) continue;
        for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
            const obj = getRowObject(table, rowIndex);
            const name = pickField(obj, NAME_HEADER_RE);
            if (isInvalidPersonName(name)) continue;
            const key = name.trim().toLowerCase();
            const bodyParts = [];
            for (const [k, v] of Object.entries(obj)) {
                const val = String(v ?? '').trim();
                if (!val || NAME_HEADER_RE.test(k)) continue;
                if (NSFW_BODY_HEADER_RE.test(k)) bodyParts.push(`${k}：${val}`);
            }
            const nsfwPrompt = pickField(obj, IMAGE_PROMPT_HEADER_RE);
            const prev = nsfwByName.get(key) || { nsfwBody: '', nsfwPrompt: '' };
            nsfwByName.set(key, {
                nsfwBody: [prev.nsfwBody, bodyParts.join('；')].filter(Boolean).join('；'),
                nsfwPrompt: prev.nsfwPrompt || nsfwPrompt,
            });
        }
    }

    // 2) Index character meta from real character info tables
    const charMetaByName = new Map();
    const charMetaOrder = [];
    for (const table of list) {
        const tName = String(table?.name || '');
        if (isProtagonistTable(table)) continue;
        if (DIRECT_NSFW_TABLE_RE.test(tName) && !DIRECT_CHAR_TABLE_RE.test(tName)) continue;
        if (!isCharacterInfoTable(table)) continue;
        if (Array.isArray(table?.headers) && table.headers.some((h) => IMAGE_PROMPT_HEADER_RE.test(String(h || '')))) {
            hasDirectAppearanceCol = true;
        }
        for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
            const obj = getRowObject(table, rowIndex);
            const name = pickField(obj, PERSON_NAME_HEADER_RE);
            if (isInvalidPersonName(name)) continue;
            const key = name.trim().toLowerCase();
            const genderRaw = pickField(obj, GENDER_HEADER_RE);
            const gender = normalizeGenderValue(genderRaw);
            const summary = pickField(obj, SUMMARY_HEADER_RE);
            const objForZh = Object.fromEntries(Object.entries(obj).filter(([k]) => !IMAGE_PROMPT_HEADER_RE.test(k) && !BODY_PROMPT_HEADER_RE.test(k) && !SCENE_PROMPT_HEADER_RE.test(k) && !OUTFIT_PROMPT_HEADER_RE.test(k)));
            const zhAppearance = pickField(objForZh, APPEARANCE_HEADER_RE);
            const zhClothing = pickField(objForZh, CLOTHING_HEADER_RE);
            const imagePrompt = pickField(obj, IMAGE_PROMPT_HEADER_RE);
            const bodyPrompt = pickField(obj, BODY_PROMPT_HEADER_RE);
            const prev = charMetaByName.get(key);
            if (prev) {
                if (!prev.gender && gender) prev.gender = gender;
                if (!prev.summary && summary) prev.summary = summary;
                if (!prev.zhAppearance && zhAppearance) prev.zhAppearance = zhAppearance;
                if (!prev.zhClothing && zhClothing) prev.zhClothing = zhClothing;
                if (!prev.imagePrompt && imagePrompt) prev.imagePrompt = imagePrompt;
                if (!prev.bodyPrompt && bodyPrompt) prev.bodyPrompt = bodyPrompt;
            } else {
                const entry = {
                    name: name.trim(),
                    gender,
                    summary,
                    zhAppearance,
                    zhClothing,
                    imagePrompt,
                    bodyPrompt,
                    sourceTable: tName,
                };
                charMetaByName.set(key, entry);
                charMetaOrder.push(entry);
            }
        }
    }

    const directCharMap = new Map();
    const directCharacters = [];
    const directOutfitSet = new Set();
    const directOutfits = [];
    const directSceneSet = new Set();
    const directScenes = [];

    const addDirectChar = ({ name, prompt, bodyPrompt = '', note = '', themeTag = '', gender = '', summary = '', sourceTable = '' }) => {
        const cleanName = String(name || '').trim();
        const cleanPrompt = String(prompt || '').trim();
        const cleanBody = String(bodyPrompt || '').trim();
        if (isInvalidPersonName(cleanName) || (!cleanPrompt && !cleanBody)) return;
        const key = cleanName.toLowerCase();
        const meta = charMetaByName.get(key);
        const nsfw = nsfwByName.get(key);
        const nsfwBodyText = nsfw?.nsfwBody || '';
        if (directCharMap.has(key)) {
            const prev = directCharMap.get(key);
            if (!prev.appearance && cleanPrompt) prev.appearance = cleanPrompt;
            if (!prev.body && cleanBody) prev.body = cleanBody;
            if (!prev.dbZhBody && nsfwBodyText) prev.dbZhBody = nsfwBodyText;
            if (!prev.themeTag && themeTag) prev.themeTag = String(themeTag).trim();
            if (!prev.gender && (gender || meta?.gender)) prev.gender = gender || meta?.gender || '';
            if (!prev.summary && (summary || note || meta?.summary)) prev.summary = summary || note || meta?.summary || '';
            return;
        }
        const rec = {
            name: cleanName,
            gender: gender || meta?.gender || '',
            summary: summary || meta?.summary || note || '',
            appearance: cleanPrompt,
            body: cleanBody,
            themeTag: String(themeTag || '').trim(),
            zhAppearance: meta?.zhAppearance || '',
            zhClothing: meta?.zhClothing || '',
            nsfwBody: nsfwBodyText,
            dbZhBody: nsfwBodyText,
            note: String(note || '').trim(),
            sourceTable: String(sourceTable || meta?.sourceTable || '绘图资产表'),
        };
        directCharMap.set(key, rec);
        directCharacters.push(rec);
    };

    const addDirectOutfit = ({ name, prompt, characterName = '', themeTag = '', note = '', sourceTable = '' }) => {
        const cleanName = String(name || '').trim();
        const cleanPrompt = String(prompt || '').trim();
        if (isInvalidPersonName(cleanName) || !cleanPrompt) return;
        const dedupKey = `${cleanName.toLowerCase()}::${String(characterName || '').trim().toLowerCase()}`;
        if (directOutfitSet.has(dedupKey)) return;
        directOutfitSet.add(dedupKey);
        directOutfits.push({
            name: cleanName,
            prompt: cleanPrompt,
            characterName: String(characterName || '').trim(),
            themeTag: String(themeTag || '').trim(),
            note: String(note || '').trim(),
            sourceTable: String(sourceTable || '绘图资产表'),
        });
    };

    const addDirectScene = ({ name, prompt, themeTag = '', note = '', sourceTable = '' }) => {
        const cleanName = String(name || '').trim();
        const cleanPrompt = String(prompt || '').trim();
        if (isInvalidPersonName(cleanName) || !cleanPrompt) return;
        const dedupKey = cleanName.toLowerCase();
        if (directSceneSet.has(dedupKey)) return;
        directSceneSet.add(dedupKey);
        directScenes.push({
            name: cleanName,
            prompt: cleanPrompt,
            themeTag: String(themeTag || '').trim(),
            note: String(note || '').trim(),
            sourceTable: String(sourceTable || '绘图资产表'),
        });
    };

    // 3) Scan 绘图资产表 first (highest priority; compatible with both legacy 5-col and v2.5 6-col schemas)
    for (const table of list) {
        const tName = String(table?.name || '');
        const tId = String(table?.id || '');
        if (!DRAW_ASSET_TABLE_RE.test(tName) && !DRAW_ASSET_TABLE_RE.test(tId)) continue;
        hasDrawAssetTable = true;
        for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
            const obj = getRowObject(table, rowIndex);
            const assetType = normalizeAssetType(pickField(obj, ASSET_TYPE_HEADER_RE));
            const name = pickField(obj, NAME_HEADER_RE);
            const owner = pickField(obj, ASSET_OWNER_HEADER_RE);
            let themeTag = pickField(obj, ASSET_THEME_HEADER_RE);
            let prompt = pickField(obj, IMAGE_PROMPT_HEADER_RE) || pickField(obj, SCENE_PROMPT_HEADER_RE) || pickField(obj, OUTFIT_PROMPT_HEADER_RE);
            let note = pickField(obj, ASSET_NOTE_HEADER_RE);
            if ((!prompt || !hasEnglishPromptSignal(prompt)) && themeTag && hasEnglishPromptSignal(themeTag)) {
                if (!note && prompt) note = prompt;
                prompt = themeTag;
                themeTag = '';
            }
            if (!name || !prompt) continue;
            if (assetType === 'character') {
                addDirectChar({ name, prompt, themeTag, note, sourceTable: tName });
            } else if (assetType === 'outfit') {
                addDirectOutfit({ name, prompt, characterName: owner, themeTag, note, sourceTable: tName });
            } else if (assetType === 'scene') {
                addDirectScene({ name, prompt, themeTag, note, sourceTable: tName });
            }
        }
    }

    // 4) Scan character tables with English 绘图提示词 column, 在场角色表 (穿搭绘图词), and 世界地图点 (场景绘图词)
    for (const meta of charMetaOrder) {
        const hasEngApp = Boolean(meta.imagePrompt && hasEnglishPromptSignal(meta.imagePrompt));
        const hasEngBody = Boolean(meta.bodyPrompt && hasEnglishPromptSignal(meta.bodyPrompt));
        if (hasEngApp || hasEngBody) {
            addDirectChar({
                name: meta.name,
                prompt: hasEngApp ? meta.imagePrompt : '',
                bodyPrompt: hasEngBody ? meta.bodyPrompt : '',
                gender: meta.gender,
                summary: meta.summary,
                sourceTable: meta.sourceTable,
            });
        }
    }
    for (const table of list) {
        const tName = String(table?.name || '');
        if (PRESENT_CHAR_TABLE_RE.test(tName)) {
            for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
                const obj = getRowObject(table, rowIndex);
                const charName = pickField(obj, NAME_HEADER_RE);
                const outfitPrompt = pickField(obj, OUTFIT_PROMPT_HEADER_RE);
                const currentOutfitName = pickField(obj, CLOTHING_HEADER_RE) || (charName ? `${charName}当前穿搭` : '');
                if (outfitPrompt && currentOutfitName) {
                    addDirectOutfit({ name: currentOutfitName, prompt: outfitPrompt, characterName: charName, sourceTable: tName });
                }
            }
        } else if (WORLD_MAP_TABLE_RE.test(tName)) {
            for (let rowIndex = 0; rowIndex < tableRowCount(table); rowIndex += 1) {
                const obj = getRowObject(table, rowIndex);
                const locName = pickField(obj, LOCATION_NAME_HEADER_RE);
                const scenePrompt = pickField(obj, SCENE_PROMPT_HEADER_RE);
                if (locName && scenePrompt) {
                    addDirectScene({ name: locName, prompt: scenePrompt, sourceTable: tName });
                }
            }
        }
    }

    // 5) Third-party Chinese-only fallback: characters in 主角/恋爱对象/重要角色/人物表 without direct English prompts
    const zhSkeletonCharacters = [];
    for (const meta of charMetaOrder) {
        const key = meta.name.toLowerCase();
        if (directCharMap.has(key)) continue;
        const nsfw = nsfwByName.get(key);
        zhSkeletonCharacters.push({
            name: meta.name,
            gender: meta.gender,
            summary: meta.summary,
            zhAppearance: meta.zhAppearance,
            zhClothing: meta.zhClothing,
            nsfwBody: nsfw?.nsfwBody || '',
            dbZhBody: nsfw?.nsfwBody || '',
            sourceTable: meta.sourceTable,
        });
    }

    return {
        hasDirectAppearanceCol,
        hasDrawAssetTable,
        directCharacters,
        directOutfits,
        directScenes,
        zhSkeletonCharacters,
    };
}
