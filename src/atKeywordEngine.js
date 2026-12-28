import { composeCharacterVisualPrompt } from './wardrobe.js';
/**
 * @Keyword Auto-Expansion & High-Scale Indexed Matching Engine (v1.8.0)
 *
 * Pure ES module (zero DOM dependencies).
 *
 * Capabilities:
 * - Collects all `@` entries from all 6 preset stores:
 *   characters, outfits, outfitCombos, posePresets, scenePresets, fullCombos
 *   plus user `customKeywords` (with category support).
 * - Builds an O(1) first-character bucket index (`Map<firstCharLower, Entry[]>`)
 *   with each bucket pre-sorted by alias length descending (longest-match-first,
 *   supports spaces in aliases like `@Gu Caiwei`).
 * - Scans text only at `@` indices (no giant regex, no per-call sorting):
 *   handles 5,000+ entries in < 15ms.
 * - Supports 2-level safe nested expansion (e.g. `@完整搭配` referencing `@服装`
 *   + `@动作` + `@场景`) with `visited` cycle protection.
 * - Supports category-filtered autocomplete search capped at 30 items.
 */

export const AT_CATEGORY_FILTERS = Object.freeze([
    { id: 'all', label: '全部' },
    { id: 'slot_scene', label: '剧情推荐' },
    { id: 'character', label: '角色' },
    { id: 'outfit', label: '服装' },
    { id: 'pose', label: '动作' },
    { id: 'scene', label: '场景' },
    { id: 'combo', label: '搭配' },
    { id: 'custom', label: '自定义' },
]);

export const CUSTOM_KEYWORD_CATEGORIES = Object.freeze([
    '色情动作',
    '场景',
    '服装',
    '镜头',
    '画质',
    '光影',
    '表情',
    '其他',
]);

const CJK_CHAR_RE = /[\u4e00-\u9fff]/;

export function normalizeAtAlias(raw) {
    return String(raw || '')
        .replace(/^@+/, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Enforces the strict "at most 1 Chinese + 0~1 English" @ alias rule.
 * Never allows two Chinese aliases on the same preset.
 */
export function enforceBilingualAliases(rawAliases, primaryName = '') {
    const rawList = Array.isArray(rawAliases)
        ? rawAliases
        : typeof rawAliases === 'string'
            ? rawAliases.split(/[,，、;；\n|]+/)
            : [];
    const primary = normalizeAtAlias(primaryName);
    const seen = new Set();
    const zhCandidates = [];
    const enCandidates = [];
    const addCandidate = (val) => {
        const clean = normalizeAtAlias(val);
        if (!clean) return;
        const key = clean.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        if (CJK_CHAR_RE.test(clean)) zhCandidates.push(clean);
        else enCandidates.push(clean);
    };
    for (const item of rawList) addCandidate(item);
    if (primary) addCandidate(primary);

    const zh = zhCandidates[0] || '';
    const en = enCandidates[0] || '';
    const out = [];
    if (zh) out.push(zh);
    if (en && en.toLowerCase() !== zh.toLowerCase()) out.push(en);
    return out;
}

function splitPrimarySecondaryAliases(aliases, fallbackName = '') {
    const list = Array.isArray(aliases) ? aliases : [];
    const zh = list.find((a) => CJK_CHAR_RE.test(a)) || '';
    const en = list.find((a) => !CJK_CHAR_RE.test(a)) || '';
    const primaryAlias = zh || en || normalizeAtAlias(fallbackName);
    const secondaryAlias = zh ? en : '';
    return { primaryAlias, secondaryAlias };
}

function isWordBoundaryChar(ch) {
    if (!ch) return true;
    return !/[A-Za-z0-9_]/.test(ch);
}

function isBeforeAtBoundary(ch) {
    if (!ch) return true;
    return !/[A-Za-z0-9._%+-]/.test(ch);
}

function collectAliasList(record) {
    const bilingual = enforceBilingualAliases(record?.aliases, record?.name || '');
    const out = [...bilingual];
    const nameKey = normalizeAtAlias(record?.name || '');
    if (nameKey && !out.some((a) => a.toLowerCase() === nameKey.toLowerCase())) {
        out.push(nameKey);
    }
    return out;
}

function composeFullComboExpansionValue(combo) {
    if (!combo || typeof combo !== 'object') return '';
    const outfitText = String(combo.outfitSlot?.text || '').trim();
    const poseText = String(combo.poseSlot?.text || '').trim();
    const sceneText = String(combo.sceneSlot?.text || '').trim();
    const connScene = String(combo.connectors?.scene || ', ');
    const parts = [];
    if (outfitText) parts.push(outfitText);
    const tail = [poseText, sceneText].filter(Boolean).join(', ');
    if (tail) {
        if (parts.length) {
            const sep = connScene.trim() ? connScene : ', ';
            return `${parts[0]}${sep}${tail}`;
        }
        parts.push(tail);
    }
    return parts.join(', ').trim();
}

/**
 * Collects all searchable / expandable @ entries from the 6 preset stores + customKeywords.
 * Priority on duplicate alias (case-insensitive):
 *   customKeywords > current-card characters > other characters > outfits > outfitCombos
 *   > posePresets > scenePresets > fullCombos.
 */
export function collectAtEntries({
    characters = [],
    outfits = [],
    outfitCombos = [],
    posePresets = [],
    scenePresets = [],
    fullCombos = [],
    customKeywords = [],
    currentCardKey = '',
} = {}) {
    const byKey = new Map();
    const register = (entry) => {
        const alias = normalizeAtAlias(entry.alias);
        if (!alias) return;
        const key = alias.toLowerCase();
        const prev = byKey.get(key);
        if (prev && prev.priority <= entry.priority) return;
        const primaryAlias = normalizeAtAlias(entry.primaryAlias || alias) || alias;
        const secondaryAlias = normalizeAtAlias(entry.secondaryAlias || '');
        const recordKey = entry.recordKey || `${entry.kind}:${entry.id || primaryAlias.toLowerCase()}`;
        byKey.set(key, {
            ...entry,
            replacement: entry.value,
            alias,
            aliasLower: key,
            primaryAlias,
            secondaryAlias: secondaryAlias.toLowerCase() === primaryAlias.toLowerCase() ? '' : secondaryAlias,
            recordKey,
            coverBlob: entry.coverBlob || null,
            firstChar: key[0] || '',
            categoryLabel: entry.categoryLabel || entry.category || '',
            pinned: Boolean(entry.pinned),
            searchHaystack: `${key} ${primaryAlias.toLowerCase()} ${secondaryAlias.toLowerCase()} ${String(entry.label || '').toLowerCase()} ${String(entry.category || '').toLowerCase()}`,
        });
    };

    // 1. Custom keywords (priority 1)
    for (const kw of customKeywords || []) {
        if (!kw) continue;
        const alias = normalizeAtAlias(kw.alias || kw.name);
        const value = String(kw.replacement ?? kw.value ?? '').trim();
        if (!alias || !value) continue;
        const cat = String(kw.category || '其他').trim() || '其他';
        register({
            alias,
            value,
            kind: 'custom',
            filterGroup: 'custom',
            category: cat,
            id: kw.id || `kw_${alias}`,
            label: `${alias} · ${cat}`,
            priority: 1,
        });
    }

    const pickCover = (rec) => rec?.coverThumbBlob || rec?.coverBlob || rec?.previewThumbBlob || rec?.previewBlob || null;

    // 2. Characters (current card = priority 2, others = priority 3)
    for (const c of characters || []) {
        if (!c) continue;
        const value = composeCharacterVisualPrompt(c) || String(c.appearance || '').trim();
        const pendingZh = String(c.pendingZhAppearance || '').trim();
        if (!value && !pendingZh) continue;
        const missingAppearance = !value;
        const isCurrent = Boolean(currentCardKey && c.boundCardKey === currentCardKey);
        const priority = isCurrent ? 2 : 3;
        const aliasList = collectAliasList(c);
        const { primaryAlias, secondaryAlias } = splitPrimarySecondaryAliases(aliasList, c.name);
        const coverBlob = pickCover(c);
        for (const alias of aliasList) {
            register({
                alias,
                primaryAlias,
                secondaryAlias,
                coverBlob,
                value,
                missingAppearance,
                pendingZhAppearance: pendingZh,
                kind: 'character',
                filterGroup: 'character',
                category: '角色',
                categoryLabel: missingAppearance
                    ? (isCurrent ? '当前卡角色 · 待补外貌' : '角色 · 待补外貌')
                    : (isCurrent ? '当前卡角色' : '角色'),
                pinned: isCurrent,
                id: c.id || '',
                label: c.name || alias,
                priority,
                boundCardKey: c.boundCardKey || '',
            });
        }
    }

    // 3. Outfits (priority 4)
    for (const o of outfits || []) {
        if (!o) continue;
        const value = String(o.prompt || '').trim();
        if (!value) continue;
        const aliasList = collectAliasList(o);
        const { primaryAlias, secondaryAlias } = splitPrimarySecondaryAliases(aliasList, o.name);
        const coverBlob = pickCover(o);
        for (const alias of aliasList) {
            register({
                alias,
                primaryAlias,
                secondaryAlias,
                coverBlob,
                value,
                kind: 'outfit',
                filterGroup: 'outfit',
                category: '服装',
                id: o.id || '',
                label: o.name || alias,
                priority: 4,
            });
        }
    }

    // 4. Outfit combos (priority 5)
    for (const oc of outfitCombos || []) {
        if (!oc) continue;
        const value = String(oc.prompt || '').trim();
        if (!value) continue;
        const aliasList = collectAliasList(oc);
        const { primaryAlias, secondaryAlias } = splitPrimarySecondaryAliases(aliasList, oc.name);
        const coverBlob = pickCover(oc);
        for (const alias of aliasList) {
            register({
                alias,
                primaryAlias,
                secondaryAlias,
                coverBlob,
                value,
                kind: 'outfit_combo',
                filterGroup: 'outfit',
                category: '服装搭配',
                id: oc.id || '',
                label: oc.name || alias,
                priority: 5,
            });
        }
    }

    // 5. Pose presets (priority 6)
    for (const p of posePresets || []) {
        if (!p) continue;
        const value = String(p.prompt || '').trim();
        if (!value) continue;
        const aliasList = collectAliasList(p);
        const { primaryAlias, secondaryAlias } = splitPrimarySecondaryAliases(aliasList, p.name);
        const coverBlob = pickCover(p);
        for (const alias of aliasList) {
            register({
                alias,
                primaryAlias,
                secondaryAlias,
                coverBlob,
                value,
                kind: 'pose',
                filterGroup: 'pose',
                category: '表情动作',
                id: p.id || '',
                label: p.name || alias,
                priority: 6,
            });
        }
    }

    // 6. Scene presets (priority 7)
    for (const s of scenePresets || []) {
        if (!s) continue;
        const value = String(s.prompt || s.scene || '').trim();
        if (!value) continue;
        const aliasList = collectAliasList(s);
        const { primaryAlias, secondaryAlias } = splitPrimarySecondaryAliases(aliasList, s.name);
        const coverBlob = pickCover(s);
        for (const alias of aliasList) {
            register({
                alias,
                primaryAlias,
                secondaryAlias,
                coverBlob,
                value,
                kind: 'scene',
                filterGroup: 'scene',
                category: '场景',
                id: s.id || '',
                label: s.name || alias,
                priority: 7,
            });
        }
    }

    // 7. Full combos (priority 8, strictly character-free)
    for (const fc of fullCombos || []) {
        if (!fc) continue;
        const value = composeFullComboExpansionValue(fc);
        if (!value) continue;
        const aliasList = collectAliasList(fc);
        const { primaryAlias, secondaryAlias } = splitPrimarySecondaryAliases(aliasList, fc.name);
        const coverBlob = pickCover(fc);
        for (const alias of aliasList) {
            register({
                alias,
                primaryAlias,
                secondaryAlias,
                coverBlob,
                value,
                kind: 'full_combo',
                filterGroup: 'combo',
                category: '完整搭配',
                id: fc.id || '',
                label: fc.name || alias,
                priority: 8,
            });
        }
    }

    return [...byKey.values()].sort((a, b) => (a.pinned ? 0 : 1) - (b.pinned ? 0 : 1) || (a.priority || 9) - (b.priority || 9));
}

/**
 * Builds an O(1) first-char bucket index for fast `@` scanning & autocomplete.
 * Each bucket is pre-sorted by alias length descending (longest-match-first).
 */
export function buildAtIndex(entries = []) {
    if (entries && !Array.isArray(entries) && entries.buckets instanceof Map && Array.isArray(entries.entries)) {
        return entries;
    }
    const list = Array.isArray(entries) ? entries : [];
    const buckets = new Map();
    const byAlias = new Map();
    for (const raw of list) {
        if (!raw) continue;
        const aliasLower = raw.aliasLower || normalizeAtAlias(raw.alias).toLowerCase();
        if (!aliasLower) continue;
        const entry = raw.aliasLower
            ? raw
            : {
                ...raw,
                alias: normalizeAtAlias(raw.alias),
                aliasLower,
                firstChar: aliasLower[0] || '',
                searchHaystack: `${aliasLower} ${String(raw.label || '').toLowerCase()} ${String(raw.category || '').toLowerCase()}`,
            };
        byAlias.set(aliasLower, entry);
        const first = entry.firstChar;
        let bucket = buckets.get(first);
        if (!bucket) {
            bucket = [];
            buckets.set(first, bucket);
        }
        bucket.push(entry);
    }
    for (const bucket of buckets.values()) {
        bucket.sort((a, b) => b.aliasLower.length - a.aliasLower.length || (a.priority || 9) - (b.priority || 9));
    }
    return {
        entries: list,
        buckets,
        byAlias,
        count: byAlias.size,
    };
}

function ensureIndex(indexOrEntries) {
    if (!indexOrEntries) return buildAtIndex([]);
    if (!Array.isArray(indexOrEntries) && indexOrEntries.buckets instanceof Map) {
        return indexOrEntries;
    }
    return buildAtIndex(indexOrEntries);
}

/**
 * Finds all `@alias` matches in `text` using the first-char bucket index.
 * Scans only at `@` character positions; zero giant regexes, zero per-call sorts.
 */
export function findAtMatches(text, indexOrEntries = []) {
    const source = String(text || '');
    if (!source || !source.includes('@')) return [];
    const index = ensureIndex(indexOrEntries);
    if (!index.count) return [];

    const lower = source.toLowerCase();
    const matches = [];
    let pos = 0;

    while (pos < source.length) {
        const atIdx = source.indexOf('@', pos);
        if (atIdx === -1) break;

        const prevCh = atIdx > 0 ? source[atIdx - 1] : '';
        if (!isBeforeAtBoundary(prevCh)) {
            pos = atIdx + 1;
            continue;
        }

        const firstChar = lower[atIdx + 1] || '';
        const bucket = firstChar ? index.buckets.get(firstChar) : null;
        if (!bucket || !bucket.length) {
            pos = atIdx + 1;
            continue;
        }

        let matched = null;
        const afterAt = atIdx + 1;
        for (let i = 0; i < bucket.length; i += 1) {
            const entry = bucket[i];
            const len = entry.aliasLower.length;
            if (afterAt + len > lower.length) continue;
            if (lower.startsWith(entry.aliasLower, afterAt)) {
                const endIdx = afterAt + len;
                const nextCh = endIdx < source.length ? source[endIdx] : '';
                if (!isWordBoundaryChar(nextCh)) continue;
                matched = {
                    start: atIdx,
                    end: endIdx,
                    raw: source.slice(atIdx, endIdx),
                    entry,
                };
                break;
            }
        }

        if (matched) {
            matches.push(matched);
            pos = matched.end;
        } else {
            pos = atIdx + 1;
        }
    }

    return matches;
}

/**
 * Expands `@keywords` in `text` with up to `maxDepth` (default 2) levels of
 * safe nested expansion and `visited` cycle protection.
 */
export function expandAtKeywords(text, indexOrEntries = [], { enabled = true, tempOverrides = {}, maxDepth = 2 } = {}) {
    const source = String(text || '');
    const index = ensureIndex(indexOrEntries);
    const topMatches = findAtMatches(source, index);

    const uniqueHits = [];
    const seenAlias = new Set();
    const matchedCharacterIds = new Set();
    const matchedOutfitIds = new Set();
    const matchedPresetRefs = [];
    const seenPresetRef = new Set();

    const recordHit = (entry, raw, effectiveVal, isTempOverride) => {
        if (entry.kind === 'character' && entry.id) matchedCharacterIds.add(entry.id);
        if (entry.kind === 'outfit' && entry.id) matchedOutfitIds.add(entry.id);
        const refKey = `${entry.kind}:${entry.id || entry.aliasLower}`;
        if (!seenPresetRef.has(refKey)) {
            seenPresetRef.add(refKey);
            matchedPresetRefs.push({ kind: entry.kind, id: entry.id || '', alias: entry.alias });
        }
        if (!seenAlias.has(entry.aliasLower)) {
            seenAlias.add(entry.aliasLower);
            uniqueHits.push({
                alias: entry.alias,
                kind: entry.kind,
                category: entry.category || '',
                id: entry.id,
                label: entry.label,
                raw,
                value: effectiveVal,
                defaultValue: entry.value,
                isTempOverride,
            });
        }
    };

    const resolveText = (input, depth, visited) => {
        const matches = depth === 0 ? topMatches : findAtMatches(input, index);
        if (!matches.length) return input;
        let out = '';
        let cursor = 0;
        for (const m of matches) {
            out += input.slice(cursor, m.start);
            const aliasKey = m.entry.aliasLower;
            const overrideVal = tempOverrides && Object.prototype.hasOwnProperty.call(tempOverrides, aliasKey)
                ? String(tempOverrides[aliasKey] ?? '')
                : null;
            const baseVal = overrideVal !== null ? overrideVal : m.entry.value;
            recordHit(m.entry, m.raw, baseVal, overrideVal !== null);

            if (!enabled || (m.entry.missingAppearance && !baseVal)) {
                out += m.raw;
            } else if (visited.has(aliasKey)) {
                // Cycle guard: stop expanding self/mutual recursion
                out += m.raw;
            } else if (depth + 1 < maxDepth && baseVal.includes('@')) {
                const nextVisited = new Set(visited);
                nextVisited.add(aliasKey);
                out += resolveText(baseVal, depth + 1, nextVisited);
            } else {
                out += baseVal;
            }
            cursor = m.end;
        }
        out += input.slice(cursor);
        return out;
    };

    if (!topMatches.length) {
        return {
            text: source,
            expanded: source,
            hits: [],
            matchedCharacterIds: [],
            matchedOutfitIds: [],
            matchedPresetRefs: [],
            hadMatches: false,
        };
    }

    const expanded = resolveText(source, 0, new Set());
    return {
        text: expanded,
        expanded,
        hits: uniqueHits,
        matchedCharacterIds: [...matchedCharacterIds],
        matchedOutfitIds: [...matchedOutfitIds],
        matchedPresetRefs,
        hadMatches: true,
    };
}

/**
 * Detects if the cursor is currently inside an `@query` token for autocomplete.
 */
export function detectAtTokenAtCursor(text, cursorPos) {
    const src = String(text || '');
    const pos = Math.max(0, Math.min(src.length, Number(cursorPos) || 0));
    const before = src.slice(0, pos);
    const atIdx = before.lastIndexOf('@');
    if (atIdx === -1) return null;
    const prevCh = atIdx > 0 ? before[atIdx - 1] : '';
    if (!isBeforeAtBoundary(prevCh)) return null;
    const query = before.slice(atIdx + 1);
    if (/[,，。\n\r;]/.test(query)) return null;
    if (query.length > 48) return null;
    return { start: atIdx, end: pos, query };
}

export function analyzeAtCompletion(text, caret) {
    const tok = detectAtTokenAtCursor(text, caret);
    if (!tok) return { active: false, start: 0, end: 0, query: '' };
    return { active: true, start: tok.start, end: tok.end, query: tok.query };
}

export function applyAtCompletion(text, context, alias, { autoJoiner = false, joiner = ' and ' } = {}) {
    const src = String(text || '');
    const start = Math.max(0, Number(context?.start) || 0);
    const end = Math.max(start, Number(context?.end) || start);
    const clean = normalizeAtAlias(alias);
    const inserted = `@${clean}`;
    const beforeRaw = src.slice(0, start);
    const after = src.slice(end);
    const needsSpace = after && !/^[\s,，。;；)）\]]/.test(after);
    if (autoJoiner) {
        const beforeTrim = beforeRaw.replace(/[\s,，;；、]+$/g, '');
        // Supports both CJK aliases (@千代) and spaced English aliases (@Gu Caiwei),
        // without swallowing connector words (and / alongside / together with).
        const atTokenSrc = '@(?:[^\\s,，;；、@]+(?:\\s(?!and\\b|alongside\\b|together\\b)[A-Za-z][^\\s,，;；、@]*)*)';
        const beforeForCheck = beforeTrim.replace(/\s+(?:and|alongside|together\s+with)$/i, '');
        const hasPrevAt = new RegExp(`(?:^|[\\s,，;；、])${atTokenSrc}$`, 'i').test(beforeForCheck);
        if (hasPrevAt) {
            const joinerText = String(joiner || ' and ');
            const separator = beforeRaw.match(/[\s,，;；、]*$/)?.[0] || '';
            let prefix = beforeRaw.slice(0, beforeRaw.length - separator.length);
            prefix = prefix
                .replace(new RegExp(`(${atTokenSrc})\\s*(?:[,，;；、]|\\s+(?:and|alongside|together\\s+with)\\s+)\\s*(?=@)`, 'gi'), (m, token) => `${token}${joinerText}`)
                .replace(/\s+(?:and|alongside|together\s+with)$/i, '')
                .replace(/[\s,，;；、]+$/g, '');
            const nextText = `${prefix}${joinerText}${inserted}${after ? (needsSpace ? ' ' : '') + after : ''}`;
            const nextCaret = prefix.length + joinerText.length + inserted.length + (after && needsSpace ? 1 : 0);
            return { text: nextText, caret: nextCaret };
        }
    }
    const nextText = src.slice(0, start) + inserted + (needsSpace ? ' ' : '') + after;
    const nextCaret = start + inserted.length + (needsSpace ? 1 : 0);
    return { text: nextText, caret: nextCaret };
}

/**
 * Filters & ranks `@` entries for the autocomplete popup.
 * Hard-capped at `limit` (default 50) to keep DOM rendering instant even with 5,000+ entries.
 */
export function searchAtEntries(indexOrEntries = [], query = '', { limit = 50, category = 'all', slotContext = '', recommendedOutfitIds = [] } = {}) {
    const index = ensureIndex(indexOrEntries);
    const cap = Math.max(1, Math.min(50, Number(limit) || 50));
    const q = String(query || '').trim().toLowerCase();
    const cat = String(category || 'all').trim().toLowerCase();
    const slot = String(slotContext || '').trim().toLowerCase();
    const recSet = new Set((recommendedOutfitIds || []).map(String).filter(Boolean));

    const matchesCategory = (entry) => {
        if (!cat || cat === 'all') return true;
        if (cat === 'slot_scene') return entry.kind === 'pose' || entry.kind === 'scene' || entry.kind === 'full_combo';
        if (cat === 'outfit') return entry.kind === 'outfit' || entry.kind === 'outfit_combo';
        if (cat === 'combo') return entry.kind === 'full_combo' || entry.kind === 'outfit_combo';
        return entry.filterGroup === cat || entry.kind === cat;
    };

    const slotRank = (entry) => {
        if (cat === 'slot_scene') {
            if (entry.kind === 'pose') return 0;
            if (entry.kind === 'scene') return 1;
            if (entry.kind === 'full_combo') return 2;
            return 3;
        }
        if (cat === 'all') return 2;
        if (slot === 'outfit' && recSet.size && entry.kind === 'outfit' && recSet.has(String(entry.id || ''))) {
            return -1;
        }
        if (slot === 'character' && entry.kind === 'character') {
            return entry.pinned ? 0 : 1;
        }
        return 2;
    };

    const dedupMap = new Map();
    const pushCandidate = (entry, score) => {
        const rKey = entry.recordKey || `${entry.kind}:${entry.id || entry.aliasLower}`;
        const isRecommended = Boolean(recSet.size && entry.kind === 'outfit' && recSet.has(String(entry.id || '')));
        const sRank = slotRank(entry);
        const isPrimary = !entry.primaryAlias || entry.aliasLower === entry.primaryAlias.toLowerCase();
        const prev = dedupMap.get(rKey);
        if (prev) {
            if (score > prev.score || (score === prev.score && isPrimary && !prev.isPrimary)) {
                dedupMap.set(rKey, { entry, score, sRank, isRecommended, isPrimary });
            }
        } else {
            dedupMap.set(rKey, { entry, score, sRank, isRecommended, isPrimary });
        }
    };

    for (const entry of index.byAlias.values()) {
        if (!matchesCategory(entry)) continue;
        if (!q) {
            const baseScore = Math.max(0, 20 - (entry.priority || 8));
            pushCandidate(entry, baseScore);
            continue;
        }
        const a = entry.aliasLower;
        const hay = entry.searchHaystack || a;
        let score = 0;
        if (a === q) score = 120;
        else if (a.startsWith(q)) score = 90;
        else if (a.includes(q)) score = 60;
        else if (hay.includes(q)) score = 40;
        else continue;
        score += Math.max(0, 12 - (entry.priority || 8));
        pushCandidate(entry, score);
    }

    const ranked = [...dedupMap.values()];
    const sortNoQuery = (a, b) =>
        a.sRank - b.sRank
        || (b.isRecommended ? 1 : 0) - (a.isRecommended ? 1 : 0)
        || (a.entry.pinned ? 0 : 1) - (b.entry.pinned ? 0 : 1)
        || (a.entry.priority || 9) - (b.entry.priority || 9)
        || (a.entry.primaryAlias || a.entry.alias).localeCompare(b.entry.primaryAlias || b.entry.alias, 'zh-CN');
    let finalList = ranked;
    if (!q && cat === 'slot_scene') {
        const poses = ranked.filter((x) => x.entry.kind === 'pose').sort(sortNoQuery).slice(0, 12);
        const scenes = ranked.filter((x) => x.entry.kind === 'scene').sort(sortNoQuery).slice(0, 12);
        const combos = ranked.filter((x) => x.entry.kind === 'full_combo').sort(sortNoQuery).slice(0, 6);
        finalList = [...poses, ...scenes, ...combos];
    } else if (!q) {
        ranked.sort(sortNoQuery);
    } else if (cat === 'slot_scene') {
        ranked.sort((a, b) =>
            b.score - a.score
            || a.sRank - b.sRank
            || (a.entry.primaryAlias || a.entry.alias).length - (b.entry.primaryAlias || b.entry.alias).length);
    } else {
        ranked.sort((a, b) =>
            a.sRank - b.sRank
            || (b.isRecommended ? 1 : 0) - (a.isRecommended ? 1 : 0)
            || b.score - a.score
            || (a.entry.primaryAlias || a.entry.alias).length - (b.entry.primaryAlias || b.entry.alias).length);
    }
    return finalList.slice(0, cap).map((item) => ({
        ...item.entry,
        primaryAlias: item.entry.primaryAlias || item.entry.alias,
        secondaryAlias: item.entry.secondaryAlias || '',
        isRecommended: item.isRecommended,
    }));
}
