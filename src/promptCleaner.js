/**
 * Unified external Comfy prompt cleaner ("Comfy 提示词清洗器").
 * Strips multimodal form headers, NAI coordinates and per-character UC blocks,
 * normalizes punctuation & adjacent/duplicate phrases, and converts NAI curly /
 * weight syntax according to the target Comfy prompt style.
 *
 * Pure zero-dependency ES module: only apply to external prompts coming from
 * statusbar (`unified-statusbar`) or phone (`sese-phone`) integrations, never to
 * the user's own typed `@` workbench text or fixed profile pre/post prompts.
 */

const FORM_LABEL_PATTERNS = [
    // Character (xxx): / Character (xxx), / Character (xxx)：
    /Character\s*\([^()\n]{0,100}\)\s*[:：,，]/gi,
    /Character\s+\d+\s+Prompt\s*[:：]/gi,
    /(?:Scene\s+Composition|Composition|Appearance|Outfit|Action\s*\/\s*Pose\s*\/\s*Expression|Action\s*\/\s*Pose|Action\s*\/\s*Expression|Emphasized\s+body\s+parts|Interaction|Objects|Background)\s*[:：]/gi,
];

function splitByCommaDepthAware(text) {
    const out = [];
    let depth = 0;
    let buf = '';
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === '(' || ch === '[') depth += 1;
        else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
        if (ch === ',' && depth === 0) {
            out.push(buf);
            buf = '';
        } else {
            buf += ch;
        }
    }
    out.push(buf);
    return out;
}

export function cleanExternalComfyPrompt(text, { style = 'moss' } = {}) {
    let s = String(text ?? '');
    if (!s.trim()) return '';
    const mode = String(style || 'moss').trim().toLowerCase();

    // 1. Remove NAI per-character negative sections (Character N UC: ... ;) and centers coordinates.
    s = s.replace(/Character\s+\d+\s*UC\s*[:：][^;；\n]*[;；]?/gi, ', ');
    s = s.replace(/\|\s*centers\s*[:：]\s*[a-eA-E][1-5](?:\s*,\s*[a-eA-E][1-5])*/gi, ', ');

    // 2. Strip form labels (inline or line-start).
    for (const re of FORM_LABEL_PATTERNS) {
        // R8: MOSS mode separates per-character blocks with sentence stops instead of merging into one comma stream.
        s = s.replace(re, mode === 'moss' ? ' \u0002 ' : ', ');
    }

    // 3. Style-specific weight conversion.
    if (mode === 'moss') {
        // 1.5::tag:: / 1.2::tag:: -> tag
        s = s.replace(/(\d+(?:\.\d+)?)::([^:;{}]+?)::/g, (_, _w, inner) => ` ${inner.trim()} `);
        // {{tag}} / {{{tag}}} -> tag
        for (let pass = 0; pass < 4 && /\{[{}]*[^{}]+\}/.test(s); pass++) {
            s = s.replace(/\{\{([^{}]+)\}\}/g, (_, inner) => ` ${inner.trim()} `);
        }
        s = s.replace(/\{\{\{?([^{}]+?)\}\}\}?/g, ' $1 ');
        // (tag:1.2) explicit weights -> tag (MOSS uses natural prose without weight parens)
        s = s.replace(/\(([^()]+?):(\d+(?:\.\d+)?)\)/g, ' $1 ');
        // Strip stray remaining braces used as NAI emphasis.
        s = s.replace(/[{}]/g, '');
    } else if (mode === 'tag' || mode === 'anima') {
        // 1.5::tag:: -> (tag:1.5)
        s = s.replace(/(\d+(?:\.\d+)?)::([^:;{}]+?)::/g, (_, w, inner) => ` (${inner.trim()}:${w}) `);
        // Arbitrary-depth nested braces: {tag} -> (tag:1.1), {{tag}} -> ((tag:1.1):1.1), {{{tag}}} -> nested weights.
        for (let pass = 0; pass < 32 && /\{[^{}]*\}/.test(s); pass++) {
            s = s.replace(/\{([^{}]*)\}/g, (_, inner) => {
                const t = inner.trim();
                return t ? `(${t}:1.1)` : ' ';
            });
        }
        // Strip any leftover isolated/unbalanced braces so zero { or } ever leaks.
        s = s.replace(/[{}]/g, '');
    }

    // 4. Normalize line breaks, semicolons, Chinese commas/semicolons to comma separators.
    s = s.replace(/[\r\n;；]+/g, ', ');
    s = s.replace(/，/g, ',');
    // Remove periods before commas (`.,`), protect decimals (1.5), then turn inter-sentence periods
    // (`a. b` / `a.b` / trailing `.`) into `, ` — never delete `.` directly, which glues English words.
    s = s.replace(/\.+\s*(?=,)/g, '');
    s = s.replace(/(\d)\.(\d)/g, '$1\x00$2'); // protect decimal numbers temporarily
    s = s.replace(/\.+\s*/g, ', ');
    s = s.replace(/\x00/g, '.');

    // 5. Split into items, trim, drop empty fragments & exact duplicates (case-insensitive).
    const items = splitByCommaDepthAware(s)
        .map((part) => part.replace(/\s+/g, ' ').trim().replace(/^[·•\-\s]+|[·•\s]+$/g, '').trim())
        .filter((part) => part && part !== '.');

    const seen = new Set();
    const deduped = [];
    for (const item of items) {
        const key = item.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(item);
    }

    let result = deduped.join(', ');
    if (mode === 'moss') {
        result = result.replace(/\s*\u0002\s*/g, '. ');
        result = result.replace(/\s+\./g, '.').replace(/\.+\s*$/g, '').replace(/\.\s*\./g, '. ');
    }
    return result.replace(/(?:,\s*){2,}/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
}

export function isExternalStatusbarOrPhoneSource(source) {
    const s = String(source || '').trim().toLowerCase();
    if (!s) return false;
    return s.includes('unified-statusbar') || s.includes('ub-statusbar') || s.includes('statusbar')
        || s.includes('sese-phone') || s.includes('ub-phone') || s.includes('se-phone');
}
