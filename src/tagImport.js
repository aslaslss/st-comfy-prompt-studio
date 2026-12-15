/**
 * Tag import parsers.
 *
 * Pure functions (no DOM / no IndexedDB) so they can be unit-tested in Node.
 *
 * Supported inputs:
 *  - SQL dumps:
 *      · WeiLin tag DB tables: `tag_groups` / `tag_subgroups` / `tag_tags`
 *        (both the numeric `group_id` / `subgroup_id` linkage and the UUID
 *        `p_uuid` / `g_uuid` linkage; the two published dumps swap which UUID
 *        column holds the subgroup's own id, so resolution is order-agnostic);
 *      · Danbooru table: `danbooru_tag` (`tag`, `translate`, …);
 *      · generic `INSERT INTO <tag-like table>` with en/zh/category columns;
 *      · single-row and multi-row VALUES, backtick / double-quote / bracket
 *        identifiers, `''` and backslash escapes, `--` / `#` / block comments.
 *  - JSON:
 *      · WeiLin-style DB dump objects (`{ tag_groups, tag_subgroups, tag_tags }`);
 *      · `{ "en": "zh" }` dictionaries (or `{ "zh": "en" }`, auto-detected);
 *      · arrays of tag objects with common field aliases;
 *      · nested category trees / `{ "分类": [ ... ] }` maps;
 *      · wrappers like `{ tags: [...] }`, `{ data: [...] }`, `{ categories: [...] }`.
 *  - Legacy text / CSV:
 *      · `中文,english_tag` lines, CSV with or without header, flat JSON arrays.
 *
 * Every row is normalised to `{ en, zh, categoryName, subgroup, image }`.
 * Chinese/English sides are validated with CJK character detection so a
 * "中文,english" line can never be stored with the Chinese text as the tag.
 */
import { cleanTagText, parseBilingualLine } from './promptParser.js';

const CJK_RE = /[\u2e80-\u2fff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

export function hasCjk(value) {
    return CJK_RE.test(String(value ?? ''));
}

/* -------------------------------------------------------------------------- */
/* SQL tokenizer                                                              */
/* -------------------------------------------------------------------------- */

function isWordStart(ch) {
    return /[A-Za-z_$]/.test(ch);
}

function isWordPart(ch) {
    return /[A-Za-z0-9_$]/.test(ch);
}

/**
 * Tokenises SQL into `{ type: 'string' | 'ident' | 'number' | 'word' | 'punct', value }`.
 * Comments are dropped, string escapes (`''`, `\'`, `\n`, …) are decoded.
 */
export function tokenizeSql(sql) {
    const text = String(sql ?? '').replace(/^\uFEFF/, '');
    const tokens = [];
    const length = text.length;
    let i = 0;
    while (i < length) {
        const ch = text[i];
        if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
            i += 1;
            continue;
        }
        // -- line comment
        if (ch === '-' && text[i + 1] === '-') {
            i += 2;
            while (i < length && text[i] !== '\n') i += 1;
            continue;
        }
        // # line comment (MySQL)
        if (ch === '#') {
            i += 1;
            while (i < length && text[i] !== '\n') i += 1;
            continue;
        }
        // /* block comment */
        if (ch === '/' && text[i + 1] === '*') {
            i += 2;
            const end = text.indexOf('*/', i);
            i = end < 0 ? length : end + 2;
            continue;
        }
        // single-quoted string
        if (ch === "'") {
            let value = '';
            i += 1;
            while (i < length) {
                const c = text[i];
                if (c === '\\') {
                    const next = text[i + 1];
                    if (next === undefined) {
                        i += 1;
                        break;
                    }
                    if (next === 'n') value += '\n';
                    else if (next === 'r') value += '\r';
                    else if (next === 't') value += '\t';
                    else if (next === '0') value += '\0';
                    else if (next === 'b') value += '\b';
                    else if (next === 'Z') value += '\x1a';
                    else value += next;
                    i += 2;
                    continue;
                }
                if (c === "'") {
                    if (text[i + 1] === "'") {
                        value += "'";
                        i += 2;
                        continue;
                    }
                    i += 1;
                    break;
                }
                value += c;
                i += 1;
            }
            tokens.push({ type: 'string', value });
            continue;
        }
        // quoted identifier: "..." or `...` or [...]
        if (ch === '"' || ch === '`' || ch === '[') {
            const close = ch === '[' ? ']' : ch;
            let value = '';
            i += 1;
            while (i < length) {
                const c = text[i];
                if (c === close) {
                    if (text[i + 1] === close && close !== ']') {
                        value += close;
                        i += 2;
                        continue;
                    }
                    i += 1;
                    break;
                }
                value += c;
                i += 1;
            }
            tokens.push({ type: 'ident', value });
            continue;
        }
        // number (including .5)
        if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(text[i + 1] || ''))) {
            const match = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(text.slice(i));
            const raw = match ? match[0] : ch;
            tokens.push({ type: 'number', value: Number(raw) });
            i += raw.length;
            continue;
        }
        // word / keyword / bare identifier
        if (isWordStart(ch)) {
            let j = i + 1;
            while (j < length && isWordPart(text[j])) j += 1;
            tokens.push({ type: 'word', value: text.slice(i, j) });
            i = j;
            continue;
        }
        tokens.push({ type: 'punct', value: ch });
        i += 1;
    }
    return tokens;
}

/* -------------------------------------------------------------------------- */
/* SQL statement parser                                                       */
/* -------------------------------------------------------------------------- */

const INSERT_MODIFIERS = new Set(['OR', 'REPLACE', 'IGNORE', 'LOW_PRIORITY', 'DELAYED', 'HIGH_PRIORITY', 'INTO']);

function isPunct(token, value) {
    return token && token.type === 'punct' && token.value === value;
}

function isWord(token, upper) {
    return token && token.type === 'word' && token.value.toUpperCase() === upper;
}

function readNameToken(tokens, index) {
    const token = tokens[index];
    if (!token) return null;
    if (token.type === 'word' || token.type === 'ident') return { name: String(token.value), next: index + 1 };
    return null;
}

function readValue(tokens, index) {
    const token = tokens[index];
    if (!token) return { value: null, next: index };
    if (token.type === 'string') return { value: token.value, next: index + 1 };
    if (token.type === 'number') return { value: token.value, next: index + 1 };
    if (isPunct(token, '-') && tokens[index + 1]?.type === 'number') {
        return { value: -Number(tokens[index + 1].value), next: index + 2 };
    }
    if (isPunct(token, '+') && tokens[index + 1]?.type === 'number') {
        return { value: Number(tokens[index + 1].value), next: index + 2 };
    }
    if (token.type === 'word') {
        const upper = token.value.toUpperCase();
        if (upper === 'NULL') return { value: null, next: index + 1 };
        if (upper === 'TRUE') return { value: true, next: index + 1 };
        if (upper === 'FALSE') return { value: false, next: index + 1 };
        // e.g. X'...' hex literal, CURRENT_TIMESTAMP, DEFAULT — keep raw word
        return { value: token.value, next: index + 1 };
    }
    // Unknown construct: skip one token so the parser never loops forever.
    return { value: null, next: index + 1 };
}

/**
 * Tries to parse an INSERT / REPLACE statement starting at `start`.
 * @returns {{statement: {table: string, columns: string[], rows: any[][]}, next: number}|null}
 */
function parseInsertAt(tokens, start) {
    let i = start;
    const first = tokens[i];
    if (!first || first.type !== 'word') return null;
    const head = first.value.toUpperCase();
    if (head !== 'INSERT' && head !== 'REPLACE') return null;
    i += 1;
    if (head === 'INSERT') {
        // modifiers: [OR REPLACE | OR IGNORE | IGNORE | LOW_PRIORITY ...] INTO
        let guard = 0;
        while (i < tokens.length && guard < 8) {
            const token = tokens[i];
            if (token.type !== 'word') break;
            const upper = token.value.toUpperCase();
            if (upper === 'INTO') break;
            if (!INSERT_MODIFIERS.has(upper)) return null;
            i += 1;
            guard += 1;
        }
    }
    if (isWord(tokens[i], 'INTO')) i += 1;
    else return null;

    // [schema.]table
    let tablePart = readNameToken(tokens, i);
    if (!tablePart) return null;
    let tableName = tablePart.name;
    i = tablePart.next;
    while (isPunct(tokens[i], '.') && tokens[i + 1] && (tokens[i + 1].type === 'word' || tokens[i + 1].type === 'ident')) {
        tableName = String(tokens[i + 1].value);
        i += 2;
    }

    // optional column list
    let columns = [];
    if (isPunct(tokens[i], '(')) {
        i += 1;
        const cols = [];
        while (i < tokens.length && !isPunct(tokens[i], ')')) {
            const token = tokens[i];
            if (isPunct(token, ',')) {
                i += 1;
                continue;
            }
            if (token.type === 'word' || token.type === 'ident') {
                cols.push(String(token.value));
                i += 1;
                continue;
            }
            return null;
        }
        if (!isPunct(tokens[i], ')')) return null;
        i += 1;
        columns = cols;
    }

    if (isWord(tokens[i], 'VALUES') || isWord(tokens[i], 'VALUE')) i += 1;
    else return null;

    const rows = [];
    while (i < tokens.length) {
        if (!isPunct(tokens[i], '(')) break;
        i += 1;
        const row = [];
        let expectValue = true;
        while (i < tokens.length) {
            const token = tokens[i];
            if (isPunct(token, ')')) {
                i += 1;
                break;
            }
            if (isPunct(token, ',')) {
                if (expectValue) row.push(null);
                i += 1;
                expectValue = true;
                continue;
            }
            if (isPunct(token, '(')) {
                // Nested function call / tuple inside VALUES: skip balanced group.
                let depth = 1;
                i += 1;
                while (i < tokens.length && depth > 0) {
                    if (isPunct(tokens[i], '(')) depth += 1;
                    else if (isPunct(tokens[i], ')')) depth -= 1;
                    i += 1;
                }
                row.push(null);
                expectValue = false;
                continue;
            }
            const parsed = readValue(tokens, i);
            row.push(parsed.value);
            i = parsed.next;
            expectValue = false;
        }
        rows.push(row);
        if (isPunct(tokens[i], ',')) {
            i += 1;
            continue;
        }
        break;
    }

    // Skip to the statement terminator (or the next INSERT keyword when the
    // terminator is missing, which happens in hand-edited dumps).
    while (i < tokens.length && !isPunct(tokens[i], ';')) {
        if (isWord(tokens[i], 'INSERT') || isWord(tokens[i], 'REPLACE')) break;
        i += 1;
    }
    if (isPunct(tokens[i], ';')) i += 1;

    if (!rows.length) return null;
    return { statement: { table: tableName, columns, rows }, next: i };
}

/**
 * Parses every INSERT / REPLACE statement in a SQL dump. Other statements
 * (CREATE TABLE, PRAGMA, BEGIN, COMMIT, …) are ignored.
 * @returns {{statements: {table: string, columns: string[], rows: any[][]}[], skipped: number}}
 */
export function parseSqlStatements(sql) {
    const tokens = tokenizeSql(sql);
    const statements = [];
    let skipped = 0;
    let i = 0;
    while (i < tokens.length) {
        const token = tokens[i];
        if (token.type === 'word') {
            const upper = token.value.toUpperCase();
            if (upper === 'INSERT' || upper === 'REPLACE') {
                const parsed = parseInsertAt(tokens, i);
                if (parsed) {
                    statements.push(parsed.statement);
                    i = parsed.next;
                    continue;
                }
                skipped += 1;
            }
        }
        i += 1;
    }
    return { statements, skipped };
}

/* -------------------------------------------------------------------------- */
/* Table → row interpretation                                                 */
/* -------------------------------------------------------------------------- */

const EN_FIELDS = ['en', 'english', 'tag', 'text', 'name', 'tag_en', 'tagen', 'word', 'prompt', 'key', 'value', 'label'];
const ZH_FIELDS = ['zh', 'chinese', 'zh_cn', 'zhcn', 'cn', 'desc', 'description', 'translate', 'translation', 'meaning', 'zh_name', 'zhname', 'title'];
const CATEGORY_FIELDS = ['categoryname', 'category_name', 'category', 'categoryid', 'category_id', 'groupname', 'group_name', 'group', 'type', 'folder', 'pack'];
const SUBGROUP_FIELDS = ['subgroup', 'sub_group', 'subgroup_name', 'subcategory', 'sub_category'];
const IMAGE_FIELDS = ['image', 'img', 'imageurl', 'image_url', 'url', 'preview', 'icon'];

function lowerKey(name) {
    return String(name ?? '').trim().replace(/^["'`\[]|["'`\]]$/g, '').toLowerCase();
}

function buildColumnIndex(columns) {
    const map = new Map();
    (columns || []).forEach((column, index) => {
        const key = lowerKey(column);
        if (key && !map.has(key)) map.set(key, index);
    });
    return map;
}

function readField(row, columnIndex, synonyms) {
    for (const synonym of synonyms) {
        const index = columnIndex.get(synonym);
        if (index === undefined) continue;
        const value = row[index];
        if (value === null || value === undefined) continue;
        const text = String(value).trim();
        if (text) return text;
    }
    return '';
}

function cellText(value) {
    if (value === null || value === undefined) return '';
    return String(value).trim();
}

/**
 * Normalises a raw en/zh pair using CJK detection:
 *  - "中文, english" or "english, 中文" never get stored with the wrong side;
 *  - a row whose "en" slot only contains CJK and has no zh counterpart is
 *    returned as `{ en: '', zh }` so the importer can skip it as invalid.
 */
export function normalizeEnZh(enRaw, zhRaw) {
    let en = cleanTagText(enRaw);
    let zh = cleanTagText(zhRaw);
    if (en && zh && hasCjk(en) && !hasCjk(zh)) {
        const swap = en;
        en = zh;
        zh = swap;
    } else if (en && !zh && hasCjk(en)) {
        zh = en;
        en = '';
    }
    return { en, zh };
}

function makeRow({ en, zh, categoryName = '', subgroup = '', image = '' }) {
    const normalized = normalizeEnZh(en, zh);
    return {
        en: normalized.en,
        zh: normalized.zh,
        categoryName: cleanTagText(categoryName),
        subgroup: cleanTagText(subgroup),
        image: String(image || '').trim(),
    };
}

function classifyTable(tableName) {
    const table = lowerKey(tableName);
    if (!table) return 'ignore';
    if (table === 'tag_groups' || table === 'tag_group' || table === 'groups' || table === 'tag_categories') return 'groups';
    if (table === 'tag_subgroups' || table === 'tag_subgroup' || table === 'subgroups' || table === 'tag_sub_categories') return 'subgroups';
    if (table === 'tag_tags' || table === 'tag_tag') return 'weilin_tags';
    if (/danbooru/.test(table)) return 'danbooru';
    if (/(^|_)tags?$/.test(table) || /^tag_/.test(table) || /_tags?$/.test(table) || /prompts?/.test(table) || /words?$/.test(table)) return 'generic';
    return 'ignore';
}

function positionalFallback(row) {
    // No column list: pick the first non-CJK string as en and first CJK string as zh.
    let en = '';
    let zh = '';
    for (const value of row) {
        if (typeof value !== 'string') continue;
        const text = cleanTagText(value);
        if (!text) continue;
        if (hasCjk(text)) {
            if (!zh) zh = text;
        } else if (!en && /^[\x20-\x7e\u00a0-\uffff]+$/.test(text)) {
            en = text;
        }
    }
    return { en, zh };
}

/**
 * Interprets a list of parsed SQL statements (or JSON dump tables) into tag rows.
 * Handles the WeiLin hierarchy:
 *   tag_groups (一级分类) → tag_subgroups (二级分类) → tag_tags (标签)
 * with both linkage styles:
 *   - numeric: tag_subgroups.group_id → tag_groups.id_index,
 *              tag_tags.subgroup_id → tag_subgroups.id_index
 *   - uuid:    one of (p_uuid, g_uuid) is the subgroup's own id, the other
 *              points at the parent group; tag_tags.g_uuid references the
 *              subgroup's own id.
 *
 * @param {{table: string, columns?: string[], rows: any[][]}[]} statements
 * @returns {{rows: object[], stats: object}}
 */
export function interpretTables(statements) {
    const groupRows = [];
    const subgroupRows = [];
    const weilinTagRows = [];
    const danbooruRows = [];
    const genericRows = [];
    const tableCounts = {};

    for (const statement of statements || []) {
        if (!statement || !Array.isArray(statement.rows) || !statement.rows.length) continue;
        const kind = classifyTable(statement.table);
        tableCounts[kind] = (tableCounts[kind] || 0) + statement.rows.length;
        if (kind === 'groups') groupRows.push(statement);
        else if (kind === 'subgroups') subgroupRows.push(statement);
        else if (kind === 'weilin_tags') weilinTagRows.push(statement);
        else if (kind === 'danbooru') danbooruRows.push(statement);
        else if (kind === 'generic') genericRows.push(statement);
    }

    /* ---- groups ---- */
    const groupsByUuid = new Map();
    const groupsById = new Map();
    for (const statement of groupRows) {
        const index = buildColumnIndex(statement.columns);
        for (const row of statement.rows) {
            const name = readField(row, index, ['name', 'title', 'label', 'group_name', 'groupname', 'text', 'category']);
            if (!name) continue;
            const pUuid = readField(row, index, ['p_uuid', 'puuid', 'uuid', 'g_uuid']);
            const id = readField(row, index, ['id_index', 'id', 'group_id']);
            const group = { name, pUuid, id };
            if (pUuid) groupsByUuid.set(pUuid, group);
            if (id) groupsById.set(id, group);
        }
    }

    /* ---- subgroups ---- */
    const subgroupRaw = [];
    for (const statement of subgroupRows) {
        const index = buildColumnIndex(statement.columns);
        for (const row of statement.rows) {
            const name = readField(row, index, ['name', 'title', 'label', 'subgroup_name', 'subgroupname', 'text']);
            if (!name) continue;
            subgroupRaw.push({
                name,
                pUuid: readField(row, index, ['p_uuid', 'puuid', 'uuid']),
                gUuid: readField(row, index, ['g_uuid', 'guuid']),
                groupId: readField(row, index, ['group_id', 'groupid']),
                id: readField(row, index, ['id_index', 'id', 'subgroup_id']),
            });
        }
    }
    // Determine each subgroup's own UUID + parent group (handles both dumps).
    const subgroupsBySelf = new Map();
    const subgroupsById = new Map();
    const resolvedSubgroups = [];
    for (const sub of subgroupRaw) {
        const parentViaG = sub.gUuid ? groupsByUuid.get(sub.gUuid) : null;
        const parentViaP = sub.pUuid ? groupsByUuid.get(sub.pUuid) : null;
        let self = '';
        let parent = null;
        if (parentViaG && !parentViaP) {
            self = sub.pUuid;
            parent = parentViaG;
        } else if (parentViaP && !parentViaG) {
            self = sub.gUuid;
            parent = parentViaP;
        } else if (parentViaG && parentViaP) {
            // Both look like a group uuid: the one that is not the group's own
            // p_uuid is the subgroup's self id.
            const groupP = parentViaG.pUuid;
            self = sub.pUuid && sub.pUuid !== groupP ? sub.pUuid : sub.gUuid;
            parent = parentViaG;
        } else {
            // No matching group row: fall back to numeric group_id, keep the
            // first uuid as the self id (tags usually reference it).
            self = sub.pUuid || sub.gUuid;
            parent = sub.groupId ? groupsById.get(sub.groupId) || null : null;
        }
        const entry = { name: sub.name, self, parent, id: sub.id };
        resolvedSubgroups.push(entry);
        if (self) subgroupsBySelf.set(self, entry);
        if (sub.gUuid) subgroupsBySelf.set(sub.gUuid, entry);
        if (sub.pUuid) subgroupsBySelf.set(sub.pUuid, entry);
        if (sub.id) subgroupsById.set(sub.id, entry);
    }

    const rows = [];

    /* ---- WeiLin tag_tags ---- */
    for (const statement of weilinTagRows) {
        const index = buildColumnIndex(statement.columns);
        const hasColumns = statement.columns && statement.columns.length;
        for (const row of statement.rows) {
            let en = '';
            let zh = '';
            let categoryName = '';
            let subgroupName = '';
            if (hasColumns) {
                en = readField(row, index, ['text', 'tag', 'en', 'english', 'name', 'word']);
                zh = readField(row, index, ['desc', 'zh', 'translate', 'translation', 'chinese', 'cn', 'description', 'meaning']);
                const gUuid = readField(row, index, ['g_uuid', 'guuid', 'subgroup_uuid']);
                const subgroupId = readField(row, index, ['subgroup_id', 'subgroupid']);
                const sub = (gUuid && subgroupsBySelf.get(gUuid)) || (subgroupId && subgroupsById.get(subgroupId)) || null;
                if (sub) {
                    subgroupName = sub.name;
                    const group = sub.parent || (gUuid && groupsByUuid.get(gUuid)) || null;
                    categoryName = group?.name || sub.name;
                } else if (gUuid && groupsByUuid.get(gUuid)) {
                    categoryName = groupsByUuid.get(gUuid).name;
                }
            } else {
                const fallback = positionalFallback(row);
                en = fallback.en;
                zh = fallback.zh;
            }
            if (!en && !zh) continue;
            rows.push(makeRow({ en, zh, categoryName, subgroup: subgroupName }));
        }
    }

    /* ---- danbooru_tag ---- */
    for (const statement of danbooruRows) {
        const index = buildColumnIndex(statement.columns);
        const hasColumns = statement.columns && statement.columns.length;
        for (const row of statement.rows) {
            let en = '';
            let zh = '';
            if (hasColumns) {
                en = readField(row, index, ['tag', 'text', 'name', 'en', 'english']);
                zh = readField(row, index, ['translate', 'translation', 'zh', 'desc', 'chinese', 'cn', 'meaning']);
            } else {
                // danbooru positional: (id_index, tag, color_id, translate, hot, aliases)
                en = cellText(row[1]);
                zh = cellText(row[3]);
                if (!en && !zh) {
                    const fallback = positionalFallback(row);
                    en = fallback.en;
                    zh = fallback.zh;
                }
            }
            if (!en && !zh) continue;
            rows.push(makeRow({ en, zh }));
        }
    }

    /* ---- generic tag-like tables ---- */
    for (const statement of genericRows) {
        const index = buildColumnIndex(statement.columns);
        const hasColumns = statement.columns && statement.columns.length;
        for (const row of statement.rows) {
            let en = '';
            let zh = '';
            let categoryName = '';
            let subgroup = '';
            let image = '';
            if (hasColumns) {
                en = readField(row, index, EN_FIELDS);
                zh = readField(row, index, ZH_FIELDS);
                categoryName = readField(row, index, CATEGORY_FIELDS);
                subgroup = readField(row, index, SUBGROUP_FIELDS);
                image = readField(row, index, IMAGE_FIELDS);
            } else {
                const fallback = positionalFallback(row);
                en = fallback.en;
                zh = fallback.zh;
            }
            if (!en && !zh) continue;
            rows.push(makeRow({ en, zh, categoryName, subgroup, image }));
        }
    }

    return {
        rows,
        stats: {
            tableCounts,
            groups: groupRows.reduce((sum, item) => sum + item.rows.length, 0),
            subgroups: subgroupRows.reduce((sum, item) => sum + item.rows.length, 0),
            statements: (statements || []).length,
        },
    };
}

export function parseSqlDump(sql) {
    const { statements, skipped } = parseSqlStatements(sql);
    const interpreted = interpretTables(statements);
    return {
        format: 'sql',
        rows: interpreted.rows,
        stats: { ...interpreted.stats, skippedStatements: skipped },
    };
}

/* -------------------------------------------------------------------------- */
/* JSON parsing                                                               */
/* -------------------------------------------------------------------------- */

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function firstString(object, keys) {
    if (!isPlainObject(object)) return '';
    const index = new Map();
    for (const [key, value] of Object.entries(object)) {
        const lower = key.toLowerCase();
        if (!index.has(lower)) index.set(lower, value);
    }
    for (const key of keys) {
        const value = index.get(key);
        if (value === null || value === undefined) continue;
        if (typeof value === 'string' || typeof value === 'number') {
            const text = String(value).trim();
            if (text) return text;
        }
    }
    return '';
}

function hasAnyKey(object, keys) {
    if (!isPlainObject(object)) return false;
    const names = Object.keys(object).map((key) => key.toLowerCase());
    return keys.some((key) => names.includes(key));
}

const CHILD_KEYS = ['tags', 'items', 'children', 'list', 'words', 'values', 'entries', 'subcategories', 'sub', 'groups'];
const WRAPPER_KEYS = ['tags', 'data', 'items', 'list', 'records', 'rows', 'result', 'results', 'tag_list', 'taglist', 'prompts'];
const DB_DUMP_KEYS = ['tag_groups', 'tag_subgroups', 'tag_tags', 'danbooru_tag'];

const EXPLICIT_TAG_KEYS = ['en', 'english', 'tag', 'tag_en', 'tagen', 'text', 'word', 'zh', 'chinese', 'zh_cn', 'zhcn', 'cn', 'desc', 'description', 'translate', 'translation'];

function looksLikeTagObject(item) {
    if (!isPlainObject(item)) return false;
    // A category node such as { name: "人物", tags: [...] } also carries a
    // `name` field, so objects with child lists only count as tags when they
    // have an explicit tag / translation field.
    if (hasAnyKey(item, CHILD_KEYS)) {
        return hasAnyKey(item, EXPLICIT_TAG_KEYS);
    }
    return hasAnyKey(item, [...EN_FIELDS, ...ZH_FIELDS]);
}

function joinCategory(ctxPath, category) {
    const parts = [...(ctxPath || [])];
    if (category) parts.push(category);
    return parts.filter(Boolean).join(' / ');
}

function extractTagRow(item, ctx) {
    const en = firstString(item, EN_FIELDS);
    const zh = firstString(item, ZH_FIELDS);
    const category = firstString(item, CATEGORY_FIELDS);
    const subgroup = firstString(item, SUBGROUP_FIELDS);
    const image = firstString(item, IMAGE_FIELDS);
    const categoryName = category ? joinCategory(ctx.path, category) : joinCategory(ctx.path, '');
    return makeRow({ en, zh, categoryName, subgroup, image });
}

function collectFromArray(array, ctx, rows) {
    for (const item of array) {
        if (typeof item === 'string') {
            const text = item.trim();
            if (!text) continue;
            rows.push(makeRow({ en: hasCjk(text) ? '' : text, zh: hasCjk(text) ? text : '' }));
            continue;
        }
        if (typeof item === 'number' || item === null || item === undefined) continue;
        if (Array.isArray(item)) {
            // e.g. ["long hair", "长发"] or ["long hair", "长发", "人物"]
            const en = cellText(item[0]);
            const zh = cellText(item[1]);
            const category = cellText(item[2]);
            if (en || zh) rows.push(makeRow({ en, zh, categoryName: joinCategory(ctx.path, category) }));
            continue;
        }
        if (!isPlainObject(item)) continue;
        if (looksLikeTagObject(item)) {
            rows.push(extractTagRow(item, ctx));
            continue;
        }
        // Category node: { name/title: "...", tags/children: [...] }
        const nodeName = firstString(item, ['name', 'title', 'label', 'category', 'group', 'groupname', 'group_name']);
        const nextCtx = nodeName ? { ...ctx, path: [...ctx.path, nodeName] } : ctx;
        let descended = false;
        for (const key of CHILD_KEYS) {
            const child = Object.entries(item).find(([entryKey]) => entryKey.toLowerCase() === key)?.[1];
            if (child === undefined) continue;
            descended = true;
            collectFromNode(child, nextCtx, rows);
        }
        if (!descended) {
            // Unknown object shape inside an array: try treating it as a map.
            collectFromObjectMap(item, nextCtx, rows);
        }
    }
}

function collectFromObjectMap(object, ctx, rows) {
    for (const [key, value] of Object.entries(object)) {
        if (key.startsWith('$') || key === '__proto__') continue;
        if (typeof value === 'string' || typeof value === 'number') {
            const text = String(value).trim();
            if (!text && typeof value !== 'number') continue;
            // { "en": "zh" } or { "zh": "en" } inside a category map
            rows.push(makeRow({ en: key, zh: text, categoryName: joinCategory(ctx.path, '') }));
            continue;
        }
        if (Array.isArray(value)) {
            collectFromArray(value, { ...ctx, path: [...ctx.path, key] }, rows);
            continue;
        }
        if (isPlainObject(value)) {
            if (looksLikeTagObject(value)) {
                // { "long hair": { zh: "长发", category: "人物" } } — key is the en fallback
                const en = firstString(value, EN_FIELDS) || key;
                const zh = firstString(value, ZH_FIELDS);
                const category = firstString(value, CATEGORY_FIELDS);
                const subgroup = firstString(value, SUBGROUP_FIELDS);
                const image = firstString(value, IMAGE_FIELDS);
                rows.push(makeRow({
                    en,
                    zh,
                    categoryName: category ? joinCategory(ctx.path, category) : joinCategory(ctx.path, ''),
                    subgroup,
                    image,
                }));
                continue;
            }
            // nested category object: { "人物": { "tags": [...] } } or { "人物": { "身份": [...] } }
            const nested = { ...value };
            const innerTags = CHILD_KEYS
                .map((childKey) => Object.entries(nested).find(([k]) => k.toLowerCase() === childKey))
                .filter((entry) => entry !== undefined);
            if (innerTags.length) {
                const nextCtx = { ...ctx, path: [...ctx.path, key] };
                for (const [, child] of innerTags) collectFromNode(child, nextCtx, rows);
                continue;
            }
            collectFromObjectMap(value, { ...ctx, path: [...ctx.path, key] }, rows);
        }
    }
}

function collectFromNode(node, ctx, rows) {
    if (Array.isArray(node)) {
        collectFromArray(node, ctx, rows);
        return;
    }
    if (isPlainObject(node)) {
        if (looksLikeTagObject(node)) {
            rows.push(extractTagRow(node, ctx));
            return;
        }
        collectFromObjectMap(node, ctx, rows);
    }
}

function collectCategoryTreeArray(categories, ctx, rows) {
    for (const category of categories) {
        if (!isPlainObject(category)) continue;
        const name = firstString(category, ['name', 'title', 'label', 'category', 'group']);
        const nextCtx = name ? { ...ctx, path: [...ctx.path, name] } : ctx;
        for (const key of CHILD_KEYS) {
            const child = Object.entries(category).find(([entryKey]) => entryKey.toLowerCase() === key)?.[1];
            if (child !== undefined) collectFromNode(child, nextCtx, rows);
        }
    }
}

function isDictionary(object) {
    if (!isPlainObject(object) || !Object.keys(object).length) return false;
    const values = Object.values(object);
    if (!values.every((value) => typeof value === 'string' || typeof value === 'number')) return false;
    // Reject metadata-like objects: { name: "x", description: "y" } is not a dictionary.
    const metaKeys = new Set(['name', 'title', 'description', 'version', 'author', 'category', 'type', 'format', 'source', 'url', 'count']);
    const keys = Object.keys(object).map((key) => key.toLowerCase());
    if (keys.every((key) => metaKeys.has(key))) return false;
    return true;
}

function interpretDbDump(object) {
    const statements = [];
    for (const [key, value] of Object.entries(object)) {
        if (!Array.isArray(value) || !value.length) continue;
        const first = value.find((item) => isPlainObject(item));
        if (!first) continue;
        const columns = Array.from(new Set(value.filter(isPlainObject).flatMap((item) => Object.keys(item))));
        const rows = value.filter(isPlainObject).map((item) => columns.map((column) => item[column] ?? null));
        statements.push({ table: key, columns, rows });
    }
    const interpreted = interpretTables(statements);
    return { rows: interpreted.rows, stats: interpreted.stats };
}

/**
 * Parses a JSON value into tag rows. Accepts already-parsed JSON.
 * @returns {{rows: object[], stats: object}}
 */
export function parseTagJsonValue(root) {
    const rows = [];
    let dbStats = null;
    if (Array.isArray(root)) {
        collectFromArray(root, { path: [] }, rows);
    } else if (isPlainObject(root)) {
        const dbKeys = DB_DUMP_KEYS.filter((key) => Array.isArray(root[key]) || isPlainObject(root[key]));
        if (dbKeys.length) {
            const dump = interpretDbDump(root);
            rows.push(...dump.rows);
            dbStats = dump.stats;
        } else {
            const wrapperKey = WRAPPER_KEYS.find((key) => {
                const value = Object.entries(root).find(([entryKey]) => entryKey.toLowerCase() === key)?.[1];
                return Array.isArray(value) || isPlainObject(value);
            });
            if (wrapperKey) {
                const wrapperValue = Object.entries(root).find(([entryKey]) => entryKey.toLowerCase() === wrapperKey)?.[1];
                const metaCategory = firstString(root, ['name', 'category', 'title']);
                const ctx = { path: metaCategory && !looksLikeTagObject(root) ? [metaCategory] : [] };
                if (Array.isArray(wrapperValue)) collectFromArray(wrapperValue, ctx, rows);
                else if (isDictionary(wrapperValue)) {
                    for (const [en, zh] of Object.entries(wrapperValue)) {
                        rows.push(makeRow({ en, zh: String(zh ?? ''), categoryName: joinCategory(ctx.path, '') }));
                    }
                } else collectFromObjectMap(wrapperValue, ctx, rows);
            } else if (Array.isArray(root.categories)) {
                collectCategoryTreeArray(root.categories, { path: [] }, rows);
            } else if (isDictionary(root)) {
                for (const [key, value] of Object.entries(root)) {
                    rows.push(makeRow({ en: key, zh: String(value ?? '') }));
                }
            } else {
                collectFromObjectMap(root, { path: [] }, rows);
            }
        }
    }
    return {
        rows,
        stats: dbStats || { statements: 0, groups: 0, subgroups: 0, tableCounts: {} },
    };
}

export function parseTagJson(text) {
    let parsed;
    try {
        parsed = JSON.parse(String(text ?? '').replace(/^\uFEFF/, ''));
    } catch (error) {
        throw new Error(`JSON 解析失败：${error.message}`);
    }
    const result = parseTagJsonValue(parsed);
    if (!result.rows.length) {
        throw new Error('JSON 里没有识别到标签数据（支持 {en: zh} 字典、标签数组、嵌套分类树、WeiLin 数据库转储等形态）。');
    }
    return { format: 'json', rows: result.rows, stats: result.stats };
}

/* -------------------------------------------------------------------------- */
/* CSV / text (legacy formats, preserved)                                     */
/* -------------------------------------------------------------------------- */

export function parseCsvLine(line) {
    const cells = [];
    let current = '';
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (char === '"') {
            if (quoted && line[index + 1] === '"') {
                current += '"';
                index += 1;
            } else {
                quoted = !quoted;
            }
        } else if (char === ',' && !quoted) {
            cells.push(current);
            current = '';
        } else {
            current += char;
        }
    }
    cells.push(current);
    return cells;
}

const CSV_HEADER_NAMES = ['en', 'english', 'tag', 'text', 'zh', 'chinese', 'cn', 'desc', 'translate', 'categoryid', 'category', 'category_name', 'group', 'subgroup', 'image'];

function parseCsvText(text) {
    const lines = String(text).split(/\r?\n/).filter((line) => line.trim());
    if (!lines.length) throw new Error('CSV 为空。');
    const firstCells = parseCsvLine(lines[0]).map((cell) => cell.trim().toLowerCase());
    const hasHeader = firstCells.some((cell) => CSV_HEADER_NAMES.includes(cell));
    const headerIndex = hasHeader ? new Map(firstCells.map((name, index) => [name, index])) : null;
    const dataLines = hasHeader ? lines.slice(1) : lines;
    const rows = [];
    for (const line of dataLines) {
        const cells = parseCsvLine(line);
        if (headerIndex) {
            const get = (...names) => {
                for (const name of names) {
                    const index = headerIndex.get(name);
                    if (index !== undefined && cells[index]) return cleanTagText(cells[index]);
                }
                return '';
            };
            const en = get('en', 'english', 'tag', 'text', 'name');
            const zh = get('zh', 'chinese', 'cn', 'desc', 'description', 'translate');
            if (!en && !zh) continue;
            rows.push(makeRow({
                en,
                zh,
                categoryName: get('category', 'category_name', 'group'),
                subgroup: get('subgroup', 'sub_group'),
                image: get('image', 'img', 'url'),
            }));
        } else {
            const first = cleanTagText(cells[0] || '');
            const second = cleanTagText(cells[1] || '');
            if (!first && !second) continue;
            rows.push(makeRow({ en: first, zh: second }));
        }
    }
    return rows;
}

function parseTextLines(text) {
    return String(text)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => {
            const parsed = parseBilingualLine(line);
            if (!parsed) return null;
            return makeRow({ en: parsed.en, zh: parsed.zh });
        })
        .filter(Boolean);
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Detects the import format from the explicit file type and the content.
 * @param {string} text
 * @param {string} fileType e.g. 'sql', 'json', 'csv', 'txt' (with or without dot)
 * @returns {'sql' | 'json' | 'csv' | 'txt'}
 */
export function detectImportFormat(text, fileType = '') {
    const kind = String(fileType || '').toLowerCase().replace(/^\./, '').trim();
    if (kind === 'sql') return 'sql';
    if (kind === 'json' || kind === 'ndjson') return 'json';
    if (kind === 'csv') return 'csv';
    if (kind === 'txt' || kind === 'text') return 'txt';
    const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trimStart();
    if (/^(--|#|\/\*|INSERT\b|REPLACE\b|BEGIN\b|PRAGMA\b|CREATE\b|DROP\b|ALTER\b)/i.test(trimmed)) return 'sql';
    if (/\bINSERT\s+(OR\s+\w+\s+)?INTO\b/i.test(trimmed.slice(0, 4000))) return 'sql';
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) return 'json';
    if (trimmed.includes(',')) return 'csv';
    return 'txt';
}

/**
 * Parses any supported import payload into normalised rows.
 *
 * @param {string} raw
 * @param {{fileType?: string, format?: string}} options
 * @returns {{format: 'sql'|'json'|'csv'|'txt', rows: object[], stats: object}}
 */
export function parseImportText(raw, { fileType = '', format = '' } = {}) {
    const text = String(raw ?? '').replace(/^\uFEFF/, '');
    if (!text.trim()) throw new Error('导入文本为空。');
    const kind = format || detectImportFormat(text, fileType);
    if (kind === 'sql') return parseSqlDump(text);
    if (kind === 'json') return parseTagJson(text);
    if (kind === 'csv') {
        const rows = parseCsvText(text);
        return { format: 'csv', rows, stats: { statements: 0, groups: 0, subgroups: 0, tableCounts: {} } };
    }
    const rows = parseTextLines(text);
    return { format: 'txt', rows, stats: { statements: 0, groups: 0, subgroups: 0, tableCounts: {} } };
}
