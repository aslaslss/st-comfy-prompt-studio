/**
 * Danbooru-style prompt parsing and serialization.
 *
 * The editor stores tags as plain text. A tag with weight 0 is treated as
 * disabled: it stays visible in the editor but is removed from the final prompt.
 * This makes the textarea and the capsule view stay in sync without a second
 * hidden state store.
 */

const CJK_RE = /[\u2e80-\u2fff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/g;
const LORA_RE = /^<lora:[^>]+>$/i;
const MAX_WEIGHT = 10;
const MIN_POSITIVE_WEIGHT = 0.05;
const WEIGHT_STEP = 0.05;

function makeLocalId(index) {
    return `cap_${index}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createTag(text, weight = 1) {
    const clean = cleanTagText(text);
    const normalizedWeight = clampWeight(weight);
    return {
        id: makeLocalId(0),
        text: clean,
        weight: normalizedWeight,
        lastWeight: normalizedWeight > 0 ? normalizedWeight : 1,
        enabled: normalizedWeight > 0,
        isLora: LORA_RE.test(clean),
    };
}

export function cleanTagText(text) {
    return String(text ?? '')
        .replace(/\u200b/g, '')
        .replace(/^```[a-zA-Z]*\s*/, '')
        .replace(/```$/g, '')
        .replace(/^\s*[-*•]\s+/, '')
        .replace(/^\s*\d+\.\s+/, '')
        .replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '')
        .replace(/\s+/g, ' ')
        .replace(/,\s*$/, '')
        .trim();
}

function isEscaped(text, index) {
    let slashCount = 0;
    let i = index - 1;
    while (i >= 0 && text[i] === '\\') {
        slashCount += 1;
        i -= 1;
    }
    return slashCount % 2 === 1;
}

/**
 * Splits a prompt on top-level commas and newlines. Commas inside balanced
 * parentheses (for example a literal tag name) are preserved.
 */
export function splitTopLevel(text) {
    const input = String(text ?? '');
    const result = [];
    let buffer = '';
    let depth = 0;
    for (let index = 0; index < input.length; index += 1) {
        const char = input[index];
        if (char === '\\' && index + 1 < input.length) {
            buffer += char + input[index + 1];
            index += 1;
            continue;
        }
        if (char === '(' || char === '[' || char === '{' || char === '<') {
            depth += 1;
            buffer += char;
            continue;
        }
        if (char === ')' || char === ']' || char === '}' || char === '>') {
            depth = Math.max(0, depth - 1);
            buffer += char;
            continue;
        }
        if ((char === ',' || char === '\n' || char === '\r') && depth === 0) {
            if (buffer.trim()) result.push(buffer.trim());
            buffer = '';
            continue;
        }
        buffer += char;
    }
    if (buffer.trim()) result.push(buffer.trim());
    return result;
}

function findOuterParenEnd(text) {
    if (text[0] !== '(') return -1;
    let depth = 0;
    for (let index = 0; index < text.length; index += 1) {
        const char = text[index];
        if (isEscaped(text, index)) continue;
        if (char === '(') depth += 1;
        else if (char === ')') {
            depth -= 1;
            if (depth === 0) return index;
        }
    }
    return -1;
}

function findTopLevelColon(inner) {
    let depth = 0;
    let lastColon = -1;
    for (let index = 0; index < inner.length; index += 1) {
        const char = inner[index];
        if (isEscaped(inner, index)) continue;
        if (char === '(' || char === '[' || char === '{') depth += 1;
        else if (char === ')' || char === ']' || char === '}') depth = Math.max(0, depth - 1);
        else if (char === ':' && depth === 0) lastColon = index;
    }
    return lastColon;
}

/**
 * Unwraps repeated `(...)` / `(...:1.2)` weight groups and returns the bare tag.
 */
function unwrapWeight(raw) {
    let text = raw.trim();
    let weight = 1;
    let guard = 0;
    while (guard < 12) {
        guard += 1;
        const end = findOuterParenEnd(text);
        if (end !== text.length - 1) break;
        const inner = text.slice(1, -1);
        const colon = findTopLevelColon(inner);
        if (colon >= 0) {
            const tail = inner.slice(colon + 1).trim();
            if (/^\d+(?:\.\d+)?$|^\.\d+$/.test(tail)) {
                const parsed = Number(tail);
                if (Number.isFinite(parsed)) {
                    weight *= parsed;
                    text = inner.slice(0, colon).trim();
                    continue;
                }
            }
            break;
        }
        // Plain parentheses imply a Danbooru emphasis weight of 1.1.
        weight *= 1.1;
        text = inner.trim();
    }
    return { text, weight };
}

function clampWeight(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 1;
    return Math.max(0, Math.min(MAX_WEIGHT, number));
}

export function roundWeight(value) {
    const number = clampWeight(value);
    const rounded = Math.round(number * 20) / 20;
    return Math.min(MAX_WEIGHT, Math.max(0, rounded));
}

function formatWeight(value) {
    const number = roundWeight(value);
    return Number(number.toFixed(4)).toString();
}

export function parseTagToken(token, index = 0) {
    const raw = String(token ?? '').trim();
    if (!raw) return null;
    if (LORA_RE.test(raw)) {
        return {
            id: makeLocalId(index),
            text: raw,
            weight: 1,
            lastWeight: 1,
            enabled: true,
            isLora: true,
        };
    }
    const unwrapped = unwrapWeight(raw);
    const text = cleanTagText(unwrapped.text);
    if (!text) return null;
    const weight = roundWeight(unwrapped.weight);
    return {
        id: makeLocalId(index),
        text,
        weight,
        lastWeight: weight > 0 ? weight : 1,
        enabled: weight > 0,
        isLora: LORA_RE.test(text),
    };
}

export function parsePrompt(text) {
    const tokens = splitTopLevel(text);
    const tags = [];
    for (const token of tokens) {
        const tag = parseTagToken(token, tags.length);
        if (tag) tags.push(tag);
    }
    return tags;
}

export function serializeTag(tag, { includeDisabled = true } = {}) {
    if (!tag || !tag.text) return '';
    if (tag.isLora || LORA_RE.test(tag.text)) return tag.text;
    const weight = clampWeight(tag.weight ?? 1);
    if (weight <= 0) {
        return includeDisabled ? `(${tag.text}:0)` : '';
    }
    if (weight === 1) return tag.text;
    return `(${tag.text}:${formatWeight(weight)})`;
}

export function serializeTags(tags, { includeDisabled = true } = {}) {
    return (tags || [])
        .map((tag) => serializeTag(tag, { includeDisabled }))
        .filter(Boolean)
        .join(', ');
}

export function serializeTagsForPrompt(tags) {
    return serializeTags(tags, { includeDisabled: false });
}

export function setTagWeight(tag, value) {
    const weight = roundWeight(value);
    tag.weight = weight;
    tag.enabled = weight > 0;
    if (weight > 0) tag.lastWeight = weight;
    return tag;
}

export function toggleTag(tag) {
    if (!tag) return tag;
    if (tag.weight > 0) {
        tag.lastWeight = tag.weight;
        tag.weight = 0;
        tag.enabled = false;
    } else {
        tag.weight = tag.lastWeight > 0 ? roundWeight(tag.lastWeight) : 1;
        tag.enabled = true;
    }
    return tag;
}

export function adjustTagWeight(tag, delta) {
    if (!tag) return tag;
    if (tag.isLora) return tag;
    if (tag.weight <= 0) {
        if (delta > 0) setTagWeight(tag, tag.lastWeight > 0 ? tag.lastWeight : 1);
        return tag;
    }
    const direction = Math.sign(Number(delta) || 0);
    const current = tag.weight;
    const next = roundWeight(current + direction * WEIGHT_STEP);
    if (next <= MIN_POSITIVE_WEIGHT && direction < 0) {
        setTagWeight(tag, MIN_POSITIVE_WEIGHT);
    } else {
        setTagWeight(tag, next);
    }
    return tag;
}

export function removeTagAt(tags, index) {
    if (!Array.isArray(tags) || index < 0 || index >= tags.length) return tags;
    tags.splice(index, 1);
    return tags;
}

export function moveTag(tags, fromIndex, toIndex) {
    if (!Array.isArray(tags)) return tags;
    const from = Number(fromIndex);
    const to = Number(toIndex);
    if (!Number.isInteger(from) || !Number.isInteger(to)) return tags;
    if (from < 0 || from >= tags.length || to < 0 || to >= tags.length || from === to) {
        return tags;
    }
    const [item] = tags.splice(from, 1);
    tags.splice(to, 0, item);
    return tags;
}

export function clearDisabledTags(tags) {
    return (tags || []).filter((tag) => tag.weight > 0);
}

export function estimateTokens(text) {
    const value = String(text ?? '').trim();
    if (!value) return 0;
    const cjkCount = (value.match(CJK_RE) || []).length;
    const words = value.replace(CJK_RE, ' ').split(/[\s,;|]+/).filter(Boolean);
    let tokens = cjkCount * 1.15;
    for (const word of words) {
        const core = word.replace(/[()[\]{}<>:"']/g, '');
        if (!core) continue;
        // BPE tokenizers usually split English words into 1-3 pieces. This is a
        // deliberately conservative, model-independent estimate, not a Promise
        // that a particular CLIP tokenizer returns the same count.
        tokens += Math.max(1, Math.ceil(core.length / 4));
    }
    tokens += Math.ceil(value.length / 40);
    return Math.ceil(tokens);
}

export function normalizeTagKey(text) {
    return String(text ?? '')
        .toLowerCase()
        .replace(/_/g, ' ')
        .replace(/[()[\]{}:;]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function getTagSearchText(tag) {
    if (!tag) return '';
    const aliases = Array.isArray(tag.aliases) ? tag.aliases.join(' ') : '';
    return `${tag.en || ''} ${tag.zh || ''} ${aliases}`.toLowerCase();
}

export function tagMatchesQuery(tag, query) {
    const needle = String(query ?? '').trim().toLowerCase();
    if (!needle) return true;
    const haystack = getTagSearchText(tag);
    const parts = needle.split(/\s+/).filter(Boolean);
    return parts.every((part) => haystack.includes(part));
}

export function filterTags(tags, { query = '', categoryId = '' } = {}) {
    return (tags || []).filter((tag) => {
        if (categoryId && tag.categoryId !== categoryId) return false;
        return tagMatchesQuery(tag, query);
    });
}

export function splitRuleTerms(text) {
    return String(text ?? '')
        .split(/[,，\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function shuffle(list, rng) {
    const array = [...list];
    for (let index = array.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(rng() * (index + 1));
        [array[index], array[swapIndex]] = [array[swapIndex], array[index]];
    }
    return array;
}

/**
 * Random picker driven by the "随机 Tag 规则" dialog.
 *
 * @param {object[]} libraryTags
 * @param {{categories?: object[], mandatory?: string, exclude?: string, allowNsfw?: boolean}} rules
 * @param {{rng?: () => number, avoidTags?: string[], nsfwCategoryIds?: Iterable<string>}} options
 * @returns {{picked: object[], unresolvedMandatory: string[], count: number}}
 */
export function randomPickTags(libraryTags, rules = {}, options = {}) {
    const rng = typeof options.rng === 'function' ? options.rng : Math.random;
    const tags = Array.isArray(libraryTags) ? libraryTags : [];
    const excludeTerms = splitRuleTerms(rules.exclude).map((term) => term.toLowerCase());
    const mandatoryTerms = splitRuleTerms(rules.mandatory);
    const categoryRules = Array.isArray(rules.categories) ? rules.categories : [];
    const avoid = new Set((options.avoidTags || []).map(normalizeTagKey));
    const nsfwCategoryIds = new Set(options.nsfwCategoryIds || []);
    const allowNsfw = Boolean(rules.allowNsfw);
    const selected = [];
    const selectedKeys = new Set();
    const unresolvedMandatory = [];

    const isExcluded = (tag) => {
        if (avoid.has(normalizeTagKey(tag.en))) return true;
        const haystack = `${tag.en || ''} ${tag.zh || ''}`.toLowerCase();
        return excludeTerms.some((term) => term && haystack.includes(term));
    };

    for (const term of mandatoryTerms) {
        const key = normalizeTagKey(term);
        const match = tags.find((tag) => {
            return !isExcluded(tag) && (normalizeTagKey(tag.en) === key || normalizeTagKey(tag.zh) === key);
        });
        if (match && !selectedKeys.has(normalizeTagKey(match.en))) {
            selected.push(match);
            selectedKeys.add(normalizeTagKey(match.en));
        } else if (!match) {
            unresolvedMandatory.push(term);
        }
    }

    for (const rule of categoryRules) {
        if (!rule || !rule.categoryId) continue;
        if (!allowNsfw && nsfwCategoryIds.has(rule.categoryId)) continue;
        const count = Number.isFinite(Number(rule.count)) ? Math.max(0, Math.min(50, Math.trunc(Number(rule.count)))) : 0;
        const effectiveCount = rule.must ? Math.max(1, count) : count;
        if (effectiveCount <= 0) continue;
        const candidates = tags.filter((tag) => {
            return tag.categoryId === rule.categoryId && !isExcluded(tag) && !selectedKeys.has(normalizeTagKey(tag.en));
        });
        const shuffled = shuffle(candidates, rng);
        for (const tag of shuffled.slice(0, effectiveCount)) {
            selected.push(tag);
            selectedKeys.add(normalizeTagKey(tag.en));
        }
    }

    return { picked: selected, unresolvedMandatory, count: selected.length };
}

/**
 * Cleans a raw LLM/comma list into individual English-ish tag strings.
 */
export function cleanLlmTagOutput(raw) {
    let text = String(raw ?? '').trim();
    text = text.replace(/^```[a-zA-Z]*\s*/g, '').replace(/```$/g, '').trim();
    text = text.replace(/^(here are|these are|prompt|tags)[^:]*:\s*/i, '');
    const tokens = splitTopLevel(text)
        .flatMap((token) => token.split(/\n/))
        .map((token) => cleanTagText(token))
        .map((token) => token.replace(/^[-*•]\s+/, '').replace(/^\d+\.\s+/, ''))
        .map((token) => token.replace(/^["'`]+|["'`]+$/g, '').trim())
        .filter(Boolean)
        .filter((token) => !CJK_RE.test(token))
        .filter((token) => !/[:;]/.test(token) || /^<lora:/i.test(token))
        .filter((token) => token.split(/\s+/).length <= 10)
        .filter((token) => token.length <= 80);
    return Array.from(new Set(tokens));
}

/**
 * Parse a bilingual import line: `中文,english_tag` or `english_tag,中文`.
 */
export function parseBilingualLine(line) {
    const raw = String(line ?? '').trim();
    if (!raw) return null;
    const parts = splitTopLevel(raw);
    if (!parts.length) return null;
    if (parts.length >= 2) {
        const first = parts[0];
        const rest = parts.slice(1).join(', ');
        const firstHasCjk = CJK_RE.test(first);
        const restHasCjk = CJK_RE.test(rest);
        if (firstHasCjk && !restHasCjk) return { zh: first.trim(), en: rest.trim() };
        if (!firstHasCjk && restHasCjk) return { zh: rest.trim(), en: first.trim() };
        return { zh: first.trim(), en: rest.trim() };
    }
    return { zh: '', en: parts[0].trim() };
}

export { MAX_WEIGHT, MIN_POSITIVE_WEIGHT, WEIGHT_STEP, LORA_RE };
