/**
 * Real-time Chinese glossary for the prompt editor.
 *
 * Pure functions, no DOM and no IndexedDB access. The glossary reuses the
 * in-memory tag search index (`src/tagAutocomplete.js`) built at boot /
 * library reload, so resolving every editor tag is a synchronous Map lookup.
 */
import { normalizeTagKey } from './promptParser.js';

function lookupScore(entry) {
    // Prefer curated (non-bulk) entries and entries that actually have a zh name.
    return (entry.isBulkCategory ? 2 : 0) + (entry.zh ? 0 : 1);
}

/**
 * Builds a normalized-key → index-entry Map for reverse lookup.
 * Keys match `normalizeTagKey()` output (lowercase, `_` → space, punctuation
 * stripped), so `silver_hair`, `Silver Hair` and `silver hair` all resolve.
 *
 * @param {Array<{en:string, zh?:string, enLower?:string, isBulkCategory?:boolean}>} index
 * @returns {Map<string, object>}
 */
export function buildTagLookup(index) {
    const map = new Map();
    for (const entry of index || []) {
        if (!entry || !entry.en) continue;
        const candidates = new Set([
            normalizeTagKey(entry.en),
            normalizeTagKey(entry.enLower || entry.en),
        ]);
        for (const key of candidates) {
            if (!key) continue;
            const existing = map.get(key);
            if (!existing || lookupScore(entry) < lookupScore(existing)) {
                map.set(key, entry);
            }
        }
    }
    return map;
}

/**
 * Resolves one parsed editor tag against the lookup map.
 * @param {object} tag parsed tag from `parsePrompt()`
 * @param {number} index position in the editor tag list
 * @param {Map<string, object>} lookup
 */
export function resolveGlossaryTag(tag, index, lookup) {
    const text = String(tag?.text ?? '');
    const isLora = Boolean(tag?.isLora) || /^<lora:/i.test(text);
    const weight = Number.isFinite(Number(tag?.weight)) ? Number(tag.weight) : 1;
    const disabled = !(weight > 0);
    const entry = isLora ? null : lookup.get(normalizeTagKey(text));
    const translated = Boolean(entry && entry.zh);
    let weightLabel = '';
    if (isLora) weightLabel = 'LoRA';
    else if (disabled) weightLabel = '禁用';
    else if (Math.abs(weight - 1) > 1e-9) weightLabel = `×${Number(weight.toFixed(2))}`;
    return {
        index,
        text,
        en: entry?.en || text,
        zh: translated ? String(entry.zh) : '',
        translated,
        known: Boolean(entry),
        disabled,
        isLora,
        weight,
        weightLabel,
        display: translated ? String(entry.zh) : text,
        title: translated
            ? `${entry.zh} · ${entry.en || text}${disabled ? '（已禁用）' : ''}`
            : (isLora ? `LoRA 语法：${text}` : `标签库未收录：${text}`),
    };
}

/**
 * Builds the ordered list of glossary chips for the current editor tags.
 * Disabled tags are marked, unknown tags keep their raw text instead of
 * silently disappearing.
 *
 * @param {object[]} tags
 * @param {object[]} index
 * @param {Map<string, object>|null} lookup optional prebuilt lookup
 */
export function buildGlossaryItems(tags, index, lookup = null) {
    const map = lookup || buildTagLookup(index);
    return (tags || []).map((tag, tagIndex) => resolveGlossaryTag(tag, tagIndex, map));
}

/**
 * Short meta line for the glossary header.
 * @param {ReturnType<typeof buildGlossaryItems>} items
 */
export function summarizeGlossary(items) {
    const list = Array.isArray(items) ? items : [];
    const known = list.filter((item) => item.translated).length;
    const unknown = list.filter((item) => !item.translated).length;
    const disabled = list.filter((item) => item.disabled).length;
    return {
        total: list.length,
        known,
        unknown,
        disabled,
        text: list.length
            ? `${known} 个已对照${unknown ? ` · ${unknown} 个未收录` : ''}${disabled ? ` · ${disabled} 个已禁用` : ''}`
            : '编辑区为空',
    };
}
