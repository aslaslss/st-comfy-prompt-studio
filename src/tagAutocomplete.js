/**
 * Lightweight in-memory tag search index and prompt completion helpers.
 *
 * No IndexedDB access happens here: the UI keeps a plain array index in memory
 * and rebuilds it only when the tag library changes. Matching supports:
 *  - English prefix / word-boundary / substring matches (underscore ↔ space)
 *  - Chinese meaning matches against the tag's `zh` field
 *  - curated (non-bulk) categories ranked before huge bulk wordbooks
 */

const BULK_NAME_RE = /(danbooru|全量|总库)/i;
const SEPARATOR_RE = /[,，\r\n]/;
const CJK_RE = /[\u2e80-\u2fff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const LEADING_BRACKETS_RE = /^(\s*[([{]*\s*)/;
const CLOSING_BRACKETS = [')', ']', '}'];

/**
 * Builds the compact search index from the in-memory library.
 * @param {object[]} tags
 * @param {object[]} categories
 */
export function buildTagSearchIndex(tags = [], categories = []) {
    const categoryCounts = new Map();
    for (const tag of tags) {
        if (!tag) continue;
        categoryCounts.set(tag.categoryId, (categoryCounts.get(tag.categoryId) || 0) + 1);
    }
    const bulkCategories = new Set();
    for (const category of categories || []) {
        if (!category?.id) continue;
        const count = categoryCounts.get(category.id) || 0;
        if (BULK_NAME_RE.test(String(category.name || '')) || count > 3000) bulkCategories.add(category.id);
    }
    const index = [];
    for (const tag of tags || []) {
        if (!tag || !tag.en) continue;
        const en = String(tag.en);
        const zh = String(tag.zh || '');
        const enLower = en.toLowerCase();
        index.push({
            id: tag.id || '',
            en,
            enLower,
            enSpaced: enLower.replace(/_/g, ' '),
            zh,
            zhLower: zh.toLowerCase(),
            isBulkCategory: bulkCategories.has(tag.categoryId),
            categoryId: tag.categoryId || '',
        });
    }
    return index;
}

/**
 * Asynchronous time-sliced version of buildTagSearchIndex so 16,000+ tags never
 * lock the main thread when opening the workbench or switching tabs.
 */
export function buildTagSearchIndexChunked(tags = [], categories = [], { chunkSize = 500, budgetMs = 8, shouldAbort = null } = {}) {
    return new Promise((resolve) => {
        const list = Array.isArray(tags) ? tags : [];
        const cats = Array.isArray(categories) ? categories : [];
        const categoryCounts = new Map();
        for (let i = 0; i < list.length; i += 1) {
            const tag = list[i];
            if (!tag) continue;
            categoryCounts.set(tag.categoryId, (categoryCounts.get(tag.categoryId) || 0) + 1);
        }
        const bulkCategories = new Set();
        for (let i = 0; i < cats.length; i += 1) {
            const category = cats[i];
            if (!category?.id) continue;
            const count = categoryCounts.get(category.id) || 0;
            if (BULK_NAME_RE.test(String(category.name || '')) || count > 3000) bulkCategories.add(category.id);
        }
        const index = [];
        let cursor = 0;
        const scheduleNext = (fn) => {
            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(fn, { timeout: 50 });
            } else {
                setTimeout(fn, 0);
            }
        };
        const step = () => {
            if (typeof shouldAbort === 'function' && shouldAbort()) {
                resolve(index);
                return;
            }
            const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
            while (cursor < list.length) {
                const end = Math.min(cursor + chunkSize, list.length);
                for (let i = cursor; i < end; i += 1) {
                    const tag = list[i];
                    if (!tag || !tag.en) continue;
                    const en = String(tag.en);
                    const zh = String(tag.zh || '');
                    const enLower = en.toLowerCase();
                    index.push({
                        id: tag.id || '',
                        en,
                        enLower,
                        enSpaced: enLower.replace(/_/g, ' '),
                        zh,
                        zhLower: zh.toLowerCase(),
                        isBulkCategory: bulkCategories.has(tag.categoryId),
                        categoryId: tag.categoryId || '',
                    });
                }
                cursor = end;
                const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - start;
                if (elapsed >= budgetMs && cursor < list.length) {
                    scheduleNext(step);
                    return;
                }
            }
            resolve(index);
        };
        if (list.length <= chunkSize) {
            step();
        } else {
            scheduleNext(step);
        }
    });
}

/**
 * Extracts the current comma-separated segment around the caret and strips a
 * leading weight bracket (e.g. `(`) for matching while keeping it in the text.
 */
export function analyzeCompletion(text, caret) {
    const value = String(text ?? '');
    const rawCaret = Number(caret);
    const pos = Number.isFinite(rawCaret)
        ? Math.max(0, Math.min(value.length, Math.trunc(rawCaret)))
        : value.length;
    let segmentStart = pos;
    while (segmentStart > 0 && !SEPARATOR_RE.test(value[segmentStart - 1])) segmentStart -= 1;
    let segmentEnd = pos;
    while (segmentEnd < value.length && !SEPARATOR_RE.test(value[segmentEnd])) segmentEnd += 1;
    const before = value.slice(segmentStart, pos);
    const lead = before.match(LEADING_BRACKETS_RE);
    const leadLength = lead ? lead[1].length : 0;
    const rawQuery = before.slice(leadLength);
    const query = rawQuery.trim();
    return {
        active: query.length > 0,
        query,
        rawQuery,
        replaceStart: segmentStart + leadLength,
        replaceEnd: pos,
        segmentStart,
        segmentEnd,
        caret: pos,
    };
}

function normalizeQuery(query) {
    return String(query ?? '').trim().toLowerCase();
}

function isWordBoundary(text, index) {
    if (index <= 0) return true;
    const prev = text[index - 1];
    return prev === ' ' || prev === '_' || prev === '-' || prev === '(' || prev === '[' || prev === ',';
}

function scoreEnglish(entry, querySpaced, queryRaw) {
    const candidates = [entry.enLower, entry.enSpaced];
    let best = null;
    for (const haystack of candidates) {
        if (!haystack) continue;
        const q = haystack === entry.enSpaced ? querySpaced : queryRaw;
        if (!q) continue;
        if (haystack.startsWith(q)) {
            best = best === null ? 0 : Math.min(best, 0);
            continue;
        }
        const first = haystack.indexOf(q);
        if (first < 0) continue;
        let boundaryHit = -1;
        let from = first;
        while (from >= 0 && from <= haystack.length) {
            const at = haystack.indexOf(q, from);
            if (at < 0) break;
            if (isWordBoundary(haystack, at)) {
                boundaryHit = at;
                break;
            }
            from = at + 1;
        }
        const rank = boundaryHit >= 0 ? 1 : 2;
        best = best === null ? rank : Math.min(best, rank);
    }
    return best;
}

function scoreChinese(entry, query) {
    if (!entry.zhLower) return null;
    if (entry.zhLower.startsWith(query)) return 0;
    const at = entry.zhLower.indexOf(query);
    if (at < 0) return null;
    const prev = entry.zhLower[at - 1] || '';
    if (!prev || /[\s,，、;；/|()（）\-]/.test(prev)) return 1;
    return 2;
}

/**
 * Searches the in-memory index and returns at most `limit` entries.
 * Ranking: exact prefix > word-boundary match > substring match; then
 * curated categories before bulk wordbooks, shorter tags first.
 */
export function searchTags(index, query, { limit = 40 } = {}) {
    const normalized = normalizeQuery(query);
    if (!normalized) return [];
    const max = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 40)));
    const hasCjk = CJK_RE.test(normalized);
    const queryRaw = normalized.replace(/\s+/g, ' ');
    const querySpaced = queryRaw.replace(/_/g, ' ');
    const queryUnderscore = querySpaced.replace(/\s+/g, '_');
    const matches = [];
    for (const entry of index || []) {
        if (!entry || !entry.en) continue;
        let rank = null;
        if (hasCjk) {
            rank = scoreChinese(entry, normalized);
        } else {
            rank = scoreEnglish(entry, querySpaced, queryUnderscore);
        }
        if (rank === null) continue;
        matches.push({ entry, rank });
    }
    matches.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        const bulkDiff = Number(a.entry.isBulkCategory) - Number(b.entry.isBulkCategory);
        if (bulkDiff !== 0) return bulkDiff;
        const lengthDiff = a.entry.en.length - b.entry.en.length;
        if (lengthDiff !== 0) return lengthDiff;
        const locale = a.entry.en.localeCompare(b.entry.en, 'en');
        if (locale !== 0) return locale;
        return a.entry.id.localeCompare(b.entry.id);
    });
    return matches.slice(0, max).map((item) => item.entry);
}

/**
 * Replaces the current segment (from after any leading weight bracket to the
 * caret) with the selected English tag. Adds `, ` when there is no comma after
 * the caret, and returns the new caret position.
 */
export function applyCompletion(text, caret, entry) {
    const value = String(text ?? '');
    const info = analyzeCompletion(value, caret);
    const tag = String(entry?.en || '').trim();
    if (!tag) return { text: value, caret: info.caret, changed: false };
    const start = info.replaceStart;
    const end = info.replaceEnd;
    const after = value.slice(end);
    const afterTrimmed = after.replace(/^[ \t]+/, '');
    const nextChar = afterTrimmed[0] || '';
    const hasSeparator = nextChar === ',' || nextChar === '，' || nextChar === '\n' || nextChar === '\r'
        || CLOSING_BRACKETS.includes(nextChar);
    let insertion = tag;
    if (!hasSeparator) insertion = `${tag}, `;
    const nextText = `${value.slice(0, start)}${insertion}${after}`;
    const nextCaret = start + insertion.length;
    return { text: nextText, caret: nextCaret, changed: true };
}
