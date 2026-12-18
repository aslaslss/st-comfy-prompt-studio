/**
 * @keyword binding & silent background replacement engine (v1.5.0).
 *
 * Pure-logic module (zero DOM / storage dependencies) supporting:
 *  - Character aliases (auto-includes character.name; current-card pinned)
 *  - Outfit aliases (auto-includes outfit.name)
 *  - Custom shortcut keywords (e.g. `@胶片感` → film photography prompt)
 *  - Longest-first prefix/dictionary matching so English names with spaces
 *    like `@Gu Caiwei` match and replace intact (NEVER `/@\S+/g`).
 *  - Single-pass non-recursive background expansion on generation / preview.
 */
import { characterBoundCardKey, outfitPromptText, normalizeAliases } from './wardrobe.js';

const WORD_CHAR_RE = /[A-Za-z0-9_]/;

function isValidBoundaryAfter(text, endIndex, alias) {
    if (endIndex >= text.length) return true;
    const lastChar = alias[alias.length - 1] || '';
    const nextChar = text[endIndex] || '';
    // If alias ends with ASCII word char and next char is also ASCII word char,
    // prevent partial prefix match like `@Gu` inside `@GuCaiwei`.
    if (WORD_CHAR_RE.test(lastChar) && WORD_CHAR_RE.test(nextChar)) {
        return false;
    }
    return true;
}

function isValidBoundaryBefore(text, atIndex) {
    if (atIndex <= 0) return true;
    const prev = text[atIndex - 1] || '';
    // Avoid matching email addresses like `foo@bar.com`.
    if (WORD_CHAR_RE.test(prev)) return false;
    return true;
}

/**
 * Collects all registered @keyword entries from characters, outfits, and custom keywords.
 * Priority: current-card characters > other characters > outfits > custom keywords.
 */
export function collectAtEntries({
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
} = {}) {
    const entries = [];
    const cardKey = String(currentCardKey || '').trim();

    const addEntry = (entry) => {
        const alias = String(entry.alias || '').replace(/^@+/, '').replace(/\s+/g, ' ').trim();
        if (!alias) return;
        entries.push({
            ...entry,
            alias,
            aliasLower: alias.toLowerCase(),
            token: `@${alias}`,
        });
    };

    const sortedChars = [...(characters || [])].sort((a, b) => {
        const aPin = cardKey && characterBoundCardKey(a) === cardKey ? 0 : 1;
        const bPin = cardKey && characterBoundCardKey(b) === cardKey ? 0 : 1;
        if (aPin !== bPin) return aPin - bPin;
        return String(a?.name || '').localeCompare(String(b?.name || ''), 'zh-CN');
    });

    for (const char of sortedChars) {
        if (!char || !char.id) continue;
        const pinned = Boolean(cardKey && characterBoundCardKey(char) === cardKey);
        const aliases = normalizeAliases(char.aliases, char.name);
        for (const alias of aliases) {
            addEntry({
                kind: 'character',
                id: String(char.id),
                name: String(char.name || ''),
                alias,
                replacement: String(char.appearance || '').trim(),
                pinned,
                categoryLabel: pinned ? '当前卡角色' : '角色外貌',
                sourceObj: char,
            });
        }
    }

    for (const outfit of outfits || []) {
        if (!outfit || !outfit.id) continue;
        const aliases = normalizeAliases(outfit.aliases, outfit.name);
        for (const alias of aliases) {
            addEntry({
                kind: 'outfit',
                id: String(outfit.id),
                name: String(outfit.name || ''),
                alias,
                replacement: outfitPromptText(outfit),
                pinned: false,
                categoryLabel: '服装衣柜',
                sourceObj: outfit,
            });
        }
    }

    for (const kw of customKeywords || []) {
        if (!kw) continue;
        const alias = String(kw.alias || kw.name || '').replace(/^@+/, '').trim();
        const replacement = String(kw.replacement || kw.value || '').trim();
        if (!alias) continue;
        addEntry({
            kind: 'custom',
            id: String(kw.id || `kw_${alias.toLowerCase()}`),
            name: alias,
            alias,
            replacement,
            pinned: false,
            categoryLabel: '自定义快捷词',
            sourceObj: kw,
        });
    }

    // Deduplicate by aliasLower keeping highest priority entry (already in priority order).
    const deduped = [];
    const seen = new Set();
    for (const item of entries) {
        if (seen.has(item.aliasLower)) continue;
        seen.add(item.aliasLower);
        deduped.push(item);
    }
    return deduped;
}

/**
 * Longest-first dictionary matcher for `@alias` occurrences in `text`.
 * Supports spaces inside aliases (e.g. `@Gu Caiwei`), Chinese names (`@顾采薇`),
 * and prevents partial word-prefix collisions.
 *
 * @returns {Array<{start: number, end: number, token: string, entry: object}>}
 */
export function findAtMatches(text, entries = []) {
    const source = String(text || '');
    if (!source.includes('@') || !entries?.length) return [];

    // Sort longest alias first so `@Gu Caiwei` always beats `@Gu`.
    const byLength = [...entries].sort((a, b) => b.alias.length - a.alias.length);
    const sourceLower = source.toLowerCase();
    const matches = [];

    let cursor = 0;
    while (cursor < source.length) {
        const atIndex = source.indexOf('@', cursor);
        if (atIndex < 0) break;
        if (!isValidBoundaryBefore(source, atIndex)) {
            cursor = atIndex + 1;
            continue;
        }
        let matched = null;
        const afterAt = atIndex + 1;
        for (const entry of byLength) {
            const len = entry.aliasLower.length;
            if (!len || afterAt + len > source.length) continue;
            if (sourceLower.slice(afterAt, afterAt + len) === entry.aliasLower) {
                const end = afterAt + len;
                if (isValidBoundaryAfter(source, end, entry.alias)) {
                    matched = {
                        start: atIndex,
                        end,
                        token: source.slice(atIndex, end),
                        entry,
                    };
                    break;
                }
            }
        }
        if (matched) {
            matches.push(matched);
            cursor = matched.end;
        } else {
            cursor = atIndex + 1;
        }
    }
    return matches;
}

/**
 * Detects whether the caret is currently typing an `@query` token.
 * Allows spaces inside the query (e.g., `@Gu Ca`) up to comma / semicolon / newline / bracket.
 */
export function analyzeAtCompletion(text, caret) {
    const value = String(text || '');
    const pos = Math.max(0, Math.min(value.length, Number(caret) || 0));
    const before = value.slice(0, pos);
    const lastAt = before.lastIndexOf('@');
    if (lastAt < 0) return { active: false };
    if (!isValidBoundaryBefore(value, lastAt)) return { active: false };
    const fragment = before.slice(lastAt + 1);
    // Stop at delimiters that end a prompt segment.
    if (/[,，;；\n\r()\[\]{}<>|]/.test(fragment)) {
        return { active: false };
    }
    // Avoid staying open after excessive spaces (e.g., user moved on to a full sentence).
    if (fragment.length > 48 || /\s{2,}/.test(fragment)) {
        return { active: false };
    }
    return {
        active: true,
        start: lastAt,
        end: pos,
        query: fragment.trim(),
    };
}

/**
 * Searches registered `@` entries with fuzzy Chinese/English matching.
 * Current-card characters stay pinned at the top.
 */
export function searchAtEntries(entries = [], query = '', { limit = 25 } = {}) {
    const q = String(query || '').trim().toLowerCase();
    const list = Array.isArray(entries) ? entries : [];
    const scored = [];
    for (let i = 0; i < list.length; i += 1) {
        const entry = list[i];
        if (!q) {
            scored.push({ entry, score: (entry.pinned ? 1000 : 0) - i });
            continue;
        }
        const aliasL = entry.aliasLower;
        const nameL = String(entry.name || '').toLowerCase();
        const repL = String(entry.replacement || '').toLowerCase();
        let score = -1;
        if (aliasL === q) score = 500;
        else if (aliasL.startsWith(q)) score = 400;
        else if (nameL.startsWith(q)) score = 350;
        else if (aliasL.includes(q)) score = 260;
        else if (nameL.includes(q)) score = 220;
        else if (repL.includes(q)) score = 120;
        if (score >= 0) {
            if (entry.pinned) score += 1000;
            if (entry.kind === 'character') score += 40;
            else if (entry.kind === 'outfit') score += 20;
            scored.push({ entry, score });
        }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, Math.max(1, Number(limit) || 25)).map((item) => item.entry);
}

/**
 * Replaces the active `@query` span with `@alias` and returns new text + caret.
 */
export function applyAtCompletion(text, context, alias) {
    const value = String(text || '');
    const start = Math.max(0, Number(context?.start) || 0);
    const end = Math.max(start, Number(context?.end) || start);
    const inserted = `@${String(alias || '').replace(/^@+/, '').trim()}`;
    const after = value.slice(end);
    const needsSpace = after && !/^[\s,，;；.)\]]/.test(after);
    const nextText = value.slice(0, start) + inserted + (needsSpace ? ' ' : '') + after;
    const nextCaret = start + inserted.length + (needsSpace ? 1 : 0);
    return { text: nextText, caret: nextCaret };
}

/**
 * Single-pass, non-recursive expansion of `@alias` references in `text`.
 *
 * - Never re-scans replacement text (immune to circular `@A -> @B -> @A` loops).
 * - Respects `tempOverrides` map (`aliasLower -> overrideText`) for one-off edits.
 * - Returns `{ text, hits, matchedCharacterIds, matchedOutfitIds }`.
 */
export function expandAtKeywords(text, entries = [], { enabled = true, tempOverrides = null } = {}) {
    const source = String(text || '');
    const matches = findAtMatches(source, entries);
    const matchedCharacterIds = [];
    const matchedOutfitIds = [];
    const seenChars = new Set();
    const seenOutfits = new Set();
    const hits = [];

    for (const match of matches) {
        const entry = match.entry;
        const overrideVal = tempOverrides && typeof tempOverrides === 'object'
            ? tempOverrides[entry.aliasLower]
            : undefined;
        const resolvedReplacement = overrideVal !== undefined && overrideVal !== null
            ? String(overrideVal).trim()
            : String(entry.replacement || '').trim();
        hits.push({
            ...match,
            replacement: resolvedReplacement,
            overridden: overrideVal !== undefined && overrideVal !== null,
        });
        if (entry.kind === 'character' && entry.id && !seenChars.has(entry.id)) {
            seenChars.add(entry.id);
            matchedCharacterIds.push(entry.id);
        }
        if (entry.kind === 'outfit' && entry.id && !seenOutfits.has(entry.id)) {
            seenOutfits.add(entry.id);
            matchedOutfitIds.push(entry.id);
        }
    }

    if (!enabled || !hits.length) {
        return { text: source, hits, matchedCharacterIds, matchedOutfitIds };
    }

    // Single-pass forward assembly (non-recursive).
    let out = '';
    let lastPos = 0;
    for (const hit of hits) {
        out += source.slice(lastPos, hit.start);
        out += hit.replacement || hit.token;
        lastPos = hit.end;
    }
    out += source.slice(lastPos);
    return { text: out, hits, matchedCharacterIds, matchedOutfitIds };
}
