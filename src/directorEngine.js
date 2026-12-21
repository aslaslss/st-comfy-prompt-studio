/**
 * Pure-logic engine for the Director Console ("导演排戏操作台").
 * Zero DOM or storage dependencies so it can be unit-tested cleanly.
 */
import {
    normalizeMossAppearanceText,
    normalizeMossOutfitText,
    stripOutfitWearingText,
    endsWithWearing,
    joinPromptFragments,
} from './wardrobe.js';

export const DIRECTOR_STYLES = Object.freeze([
    { id: 'moss', label: 'MOSS' },
    { id: 'tag', label: 'Tag' },
    { id: 'anima', label: 'Anima' },
    { id: 'nai', label: 'NAI' },
]);

export const DIRECTOR_TWEAKS = Object.freeze([
    {
        id: 'closeup',
        label: '近景特写',
        moss: 'close-up portrait framing focusing on face and expression',
        tag: 'close-up, portrait, upper face focus',
        anima: 'close-up portrait, detailed face',
        nai: 'close-up, portrait',
    },
    {
        id: 'halfbody',
        label: '半身像',
        moss: 'medium half-body shot from the waist up',
        tag: 'upper body, cowboy shot',
        anima: 'upper body shot',
        nai: 'upper body',
    },
    {
        id: 'fullbody',
        label: '全身照',
        moss: 'full-body standing shot showing entire outfit from head to toe',
        tag: 'full body, standing',
        anima: 'full body shot, head to toe',
        nai: 'full body',
    },
    {
        id: 'lookback',
        label: '侧身回眸',
        moss: 'turning head to glance back over shoulder with a gentle gaze',
        tag: 'looking back, over shoulder, from side',
        anima: 'turning over shoulder, looking back',
        nai: 'looking back, over shoulder',
    },
    {
        id: 'warmback',
        label: '暖光逆光',
        moss: 'warm golden-hour backlighting with soft rim light along hair and shoulders',
        tag: 'backlighting, warm lighting, rim light, golden hour',
        anima: 'warm golden backlighting, soft rim light',
        nai: 'backlighting, warm lighting, rim light',
    },
    {
        id: 'windowlight',
        label: '自然窗光',
        moss: 'soft natural daylight streaming through a nearby window',
        tag: 'window light, natural lighting, soft light',
        anima: 'soft natural window daylight',
        nai: 'natural lighting, sunlight through window',
    },
    {
        id: 'cinematicdof',
        label: '电影浅景深',
        moss: 'cinematic shallow depth of field with creamy bokeh background',
        tag: 'depth of field, bokeh, cinematic composition',
        anima: 'cinematic shallow depth of field, soft bokeh',
        nai: 'depth of field, bokeh, cinematic lighting',
    },
    {
        id: 'rainynight',
        label: '雨夜氛围',
        moss: 'moody rainy night atmosphere with glistening wet reflections and soft city lights',
        tag: 'rain, night, wet, reflections, atmospheric lighting',
        anima: 'rainy night atmosphere, wet reflections, city glow',
        nai: 'rain, night, moody lighting, reflections',
    },
]);

export function normalizeDirectorStyle(style, fallback = 'moss') {
    const raw = String(style || '').trim().toLowerCase();
    if (DIRECTOR_STYLES.some((item) => item.id === raw)) return raw;
    return fallback;
}

export function getDirectorTweakText(tweakId, style = 'moss') {
    const item = DIRECTOR_TWEAKS.find((entry) => entry.id === tweakId);
    if (!item) return '';
    const key = normalizeDirectorStyle(style, 'moss');
    return item[key] || item.moss;
}

export function stripDirectorTweakFromText(text, tweakId) {
    const item = DIRECTOR_TWEAKS.find((entry) => entry.id === tweakId);
    if (!item) return String(text || '');
    let out = String(text || '');
    const variants = [item.moss, item.tag, item.anima, item.nai].filter(Boolean);
    for (const phrase of variants) {
        const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp(`(?:^|,\\s*)${escaped}(?=\\s*,|$)`, 'gi'), '');
    }
    return out
        .replace(/,\s*,+/g, ', ')
        .replace(/^\s*,\s*|\s*,\s*$/g, '')
        .trim();
}

export const CHARACTER_CONNECTORS = Object.freeze([
    { id: 'and', label: ' and ', value: ' and ' },
    { id: 'alongside', label: ' alongside ', value: ' alongside ' },
    { id: 'together_with', label: ' together with ', value: ' together with ' },
    { id: 'semicolon', label: '; ', value: '; ' },
    { id: 'comma', label: ', ', value: ', ' },
]);

export const OUTFIT_CONNECTORS = Object.freeze([
    { id: 'wearing', label: ', wearing ', value: ', wearing ' },
    { id: 'dressed_in', label: ', dressed in ', value: ', dressed in ' },
    { id: 'holding', label: ', holding ', value: ', holding ' },
    { id: 'comma', label: '仅逗号 (, )', value: ', ' },
]);

export const SCENE_CONNECTORS = Object.freeze([
    { id: 'comma', label: '自动逗号 (, )', value: ', ' },
    { id: 'in', label: ', in ', value: ', in ' },
    { id: 'at', label: ', at ', value: ', at ' },
    { id: 'standing_in', label: ', standing in ', value: ', standing in ' },
    { id: 'sitting_in', label: ', sitting in ', value: ', sitting in ' },
    { id: 'under', label: ', under ', value: ', under ' },
]);

/** Normalizes full-width Chinese punctuation used between English / @ tokens. */
export function cleanDirectorSlotPunctuation(text) {
    return String(text || '')
        .replace(/[，、]/g, ', ')
        .replace(/；/g, '; ')
        .replace(/\s*,\s*/g, ', ')
        .replace(/\s*;\s*/g, '; ')
        .replace(/\s+/g, ' ')
        .trim();
}

/** Normalizes separators between consecutive @character tokens to connectorCharacter. */
export function normalizeCharacterConnectors(text, connector = ' and ') {
    const conn = String(connector || ' and ');
    const src = cleanDirectorSlotPunctuation(text);
    if (!src) return '';
    // Supports both CJK aliases (@千代) and spaced English aliases (@Gu Caiwei),
    // stopping before connector words (and / alongside / together with).
    const atTokenSrc = '@(?:[^\\s,;，；、@]+(?:\\s(?!and\\b|alongside\\b|together\\b)[A-Za-z][^\\s,;，；、@]*)*)';
    const connectorRe = new RegExp(`(${atTokenSrc})\\s*(?:[,;]|\\s+(?:and|alongside|together\\s+with)\\s+)\\s*(?=@)`, 'gi');
    let prev = null;
    let out = src;
    while (prev !== out) {
        prev = out;
        out = out.replace(connectorRe, (m, token) => `${token}${conn}`);
    }
    return out;
}

function formatConnectorJoin(left, connector, right) {
    const a = String(left || '').trim().replace(/,+$/, '').trim();
    const b = String(right || '').trim().replace(/^,+/, '').trim();
    if (!a) return b;
    if (!b) return a;
    const conn = String(connector ?? ', ');
    if (!conn || conn === ', ') return `${a}, ${b}`;
    const normalized = conn.startsWith(',') ? conn : `, ${conn.trim()} `;
    const withSpace = normalized.endsWith(' ') ? normalized : `${normalized} `;
    return `${a}${withSpace}${b}`;
}

/**
 * Composes the 3 director slots into a single prompt string.
 * MOSS mode supports customizable inter-slot connectors (never mutating raw textarea text)
 * and multi-actor per-character outfit binding ("分身防串衣").
 */
export function composeDirectorPrompt({
    character = '',
    outfit = '',
    scene = '',
    style = 'moss',
    activeTweaks = [],
    connectorCharacter = ' and ',
    connectorOutfit = ', wearing ',
    connectorScene = ', ',
    actors = null,
} = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    const rawChar = normalizeCharacterConnectors(character, connectorCharacter);
    const rawOutfit = cleanDirectorSlotPunctuation(outfit);
    let rawScene = cleanDirectorSlotPunctuation(scene);

    const tweakPhrases = [];
    for (const tweakId of Array.isArray(activeTweaks) ? activeTweaks : []) {
        const phrase = getDirectorTweakText(tweakId, mode);
        if (!phrase) continue;
        if (rawScene.toLowerCase().includes(phrase.toLowerCase())) continue;
        tweakPhrases.push(phrase);
    }
    if (tweakPhrases.length) {
        rawScene = joinPromptFragments([rawScene, ...tweakPhrases]);
    }

    const validActors = Array.isArray(actors) && actors.length >= 2
        ? actors.filter((a) => a && (String(a.character || '').trim() || String(a.outfit || '').trim()))
        : [];

    if (mode === 'moss') {
        const cleanScene = rawScene ? normalizeMossAppearanceText(rawScene) : '';
        let subject = '';
        if (validActors.length >= 1) {
            const actorParts = validActors.map((actor) => {
                const c = actor.character ? normalizeMossAppearanceText(normalizeCharacterConnectors(actor.character, connectorCharacter)) : '';
                const o = actor.outfit ? normalizeMossOutfitText(stripOutfitWearingText(cleanDirectorSlotPunctuation(actor.outfit))) : '';
                if (c && o) {
                    return endsWithWearing(c) ? `${c} ${o}` : formatConnectorJoin(c, connectorOutfit || ', wearing ', o);
                }
                return c || o;
            }).filter(Boolean);
            subject = actorParts.join('; ');
        } else {
            const cleanChar = rawChar ? normalizeMossAppearanceText(rawChar) : '';
            const cleanOutfit = rawOutfit ? normalizeMossOutfitText(stripOutfitWearingText(rawOutfit)) : '';
            if (cleanChar && cleanOutfit) {
                subject = endsWithWearing(cleanChar)
                    ? `${cleanChar} ${cleanOutfit}`
                    : formatConnectorJoin(cleanChar, connectorOutfit || ', wearing ', cleanOutfit);
            } else {
                subject = cleanChar || cleanOutfit;
            }
        }
        if (subject && cleanScene) {
            return formatConnectorJoin(subject, connectorScene || ', ', cleanScene);
        }
        return subject || cleanScene;
    }

    if (validActors.length >= 1) {
        const actorFrags = validActors.flatMap((actor) => [
            normalizeCharacterConnectors(actor.character || '', connectorCharacter),
            actor.outfit ? stripOutfitWearingText(cleanDirectorSlotPunctuation(actor.outfit)) : '',
        ]);
        return joinPromptFragments([...actorFrags, rawScene]);
    }
    const cleanOutfit = rawOutfit ? stripOutfitWearingText(rawOutfit) : '';
    return joinPromptFragments([rawChar, cleanOutfit, rawScene]);
}

/**
 * Local zero-latency heuristic splitter: text -> { character, outfit, scene }.
 * Never drops text; unmatched text falls back into `scene` cleanly.
 */
export function splitPromptToDirectorSlots(text, { style = 'moss' } = {}) {
    const raw = String(text || '').trim();
    if (!raw) return { character: '', outfit: '', scene: '' };

    const wearingRe = /(?:,\s*|;\s*|\s+)(?:wearing|dressed in|clad in)\s+/i;
    const match = wearingRe.exec(raw);
    if (match) {
        const charPart = raw.slice(0, match.index).replace(/,\s*$/, '').trim();
        const rest = raw.slice(match.index + match[0].length).trim();

        const sceneCueRe = /,\s*(?=(?:standing|sitting|leaning|walking|looking|turning|holding|smiling|gazing|in a |in the |inside |outside |at a |at the |under |beside |near |against |on a |on the |close-up|medium |full-body|upper body|cinematic|soft |warm |moody |rainy |backlighting|window light|depth of field|bokeh))/i;
        const sceneMatch = sceneCueRe.exec(rest);
        if (sceneMatch) {
            const outfitPart = rest.slice(0, sceneMatch.index).replace(/,\s*$/, '').trim();
            const scenePart = rest.slice(sceneMatch.index + 1).trim();
            return {
                character: charPart,
                outfit: stripOutfitWearingText(outfitPart),
                scene: scenePart,
            };
        }
        return {
            character: charPart,
            outfit: stripOutfitWearingText(rest),
            scene: '',
        };
    }

    const mode = normalizeDirectorStyle(style, 'moss');
    if (mode === 'moss' && /^(?:a |an |the )?(?:slender |tall |petite |young |elegant |graceful )?(?:girl|woman|man|boy|teenage|lady|person)/i.test(raw)) {
        return { character: raw, outfit: '', scene: '' };
    }
    return { character: '', outfit: '', scene: raw };
}

/**
 * Decides whether the smart footer should show the MOSS natural-language helper bar
 * instead of the Danbooru tag glossary chips.
 */
export function shouldShowNaturalLanguageBar({ text = '', style = 'moss', glossarySummary = null } = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    if (mode === 'moss') return true;
    const raw = String(text || '').trim();
    if (!raw) return false;
    if (!glossarySummary) {
        return !raw.includes(',') && raw.length >= 60;
    }
    const matched = Number(glossarySummary.matched ?? glossarySummary.known ?? 0);
    const total = Number(glossarySummary.total ?? (matched + Number(glossarySummary.unknown || 0)));
    if (total <= 0) return !raw.includes(',') && raw.length >= 60;
    if (total >= 3 && matched === 0 && raw.length >= 48) return true;
    const avgLen = raw.length / total;
    return avgLen >= 28 && matched / total < 0.25;
}

/**
 * Appends a solo anchor at final generation assembly time (without mutating editorText).
 */
export function applySoloShield(promptText, { enabled = false, style = 'moss', characterCount = 0 } = {}) {
    const base = String(promptText || '').trim();
    if (!enabled || characterCount >= 2 || !base) return base;
    const lower = base.toLowerCase();
    if (/\b(?:solo|single person|one person only|strictly one person|1girl|1boy)\b/.test(lower)) {
        return base;
    }
    const mode = normalizeDirectorStyle(style, 'moss');
    const anchor = mode === 'moss'
        ? 'solo single subject alone in frame, strictly one person'
        : 'solo';
    return joinPromptFragments([anchor, base]);
}

/**
 * Generates gentle, non-blocking director warnings for the smart footer bar.
 */
export function buildDirectorWarnings({ width = 0, height = 0, characterCount = 0, sceneText = '', hasSubject = false } = {}) {
    const warnings = [];
    if (characterCount === 1 && width > 0 && height > 0 && width > height) {
        warnings.push({
            id: 'solo-landscape',
            text: `单人角色配横屏 (${width}×${height}) 易出多人，建议竖屏或开启单人锁`,
        });
    }
    if (hasSubject && !String(sceneText || '').trim()) {
        warnings.push({
            id: 'empty-scene',
            text: '剧情/动作/场景槽为空，可补充动作或点选导演微调胶囊',
        });
    }
    return warnings;
}

/**
 * 15-step local undo/redo snapshot stack.
 */
export function createUndoStack(limit = 15) {
    const past = [];
    const future = [];
    const max = Math.max(2, Number(limit) || 15);

    const cloneSnapshot = (snap) => JSON.parse(JSON.stringify(snap));
    const sameSnapshot = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    return {
        push(snapshot) {
            if (!snapshot) return false;
            const copy = cloneSnapshot(snapshot);
            if (past.length && sameSnapshot(past[past.length - 1], copy)) return false;
            past.push(copy);
            if (past.length > max) past.shift();
            future.length = 0;
            return true;
        },
        undo(currentSnapshot) {
            if (!past.length) return null;
            if (currentSnapshot) {
                future.push(cloneSnapshot(currentSnapshot));
                if (future.length > max) future.shift();
            }
            return cloneSnapshot(past.pop());
        },
        redo(currentSnapshot) {
            if (!future.length) return null;
            if (currentSnapshot) {
                past.push(cloneSnapshot(currentSnapshot));
                if (past.length > max) past.shift();
            }
            return cloneSnapshot(future.pop());
        },
        canUndo() {
            return past.length > 0;
        },
        canRedo() {
            return future.length > 0;
        },
        clear() {
            past.length = 0;
            future.length = 0;
        },
        size() {
            return { past: past.length, future: future.length };
        },
    };
}

/* ---- AI Prompt Builders (routed via requestAiCompletion) ---- */

export function buildDirectorStyleConvertPrompts({ text = '', targetStyle = 'moss', mode = 'convert' } = {}) {
    const style = normalizeDirectorStyle(targetStyle, 'moss');
    const styleGuide = {
        moss: 'MOSS natural English visual description (single flowing phrase without period, no underscores, no (tag:1.2) weights, use ", wearing " to bridge character and outfit).',
        tag: 'Standard Danbooru comma-separated English tags (concise, accurate, no prose sentences).',
        anima: 'CircleStone Anima style clear English tags/short phrases (avoid score_* tags).',
        nai: 'NovelAI style clean comma-separated English tags (avoid SD (tag:1.2) numeric weights).',
    }[style];

    if (mode === 'polish') {
        return {
            systemPrompt: [
                'You are a ComfyUI prompt director.',
                `Polish and enrich visual details (lighting, texture, atmosphere, subtle pose/expression) in ${styleGuide}`,
                'CRITICAL: Strictly preserve the existing character identity, hair/eye features, and outfit items without changing them.',
                'Return ONLY the final prompt text with no markdown fences, quotes, or explanation.',
            ].join('\n'),
            userPrompt: `Current prompt (${style.toUpperCase()}):\n${text}`,
        };
    }

    return {
        systemPrompt: [
            'You are a ComfyUI prompt converter.',
            `Convert the prompt accurately into ${styleGuide}`,
            'Preserve all character appearance details, clothing items, poses, and scene elements.',
            'Return ONLY the converted prompt text with no markdown fences, quotes, or explanation.',
        ].join('\n'),
        userPrompt: `Convert to ${style.toUpperCase()}:\n${text}`,
    };
}

export function buildDirectorSplitPrompts({ text = '', style = 'moss' } = {}) {
    return {
        systemPrompt: [
            'Split the given image prompt into exactly 3 clean parts as strict JSON:',
            '{"character":"...","outfit":"...","scene":"..."}',
            '- character: physical appearance, hair, eyes, face, body only (NO clothing, NO wearing).',
            '- outfit: clothing, footwear, accessories only (pure garment description, NO "wearing", NO "dressed in", NO person nouns).',
            '- scene: pose, expression, action, framing, lighting, background, atmosphere.',
            'Return ONLY valid JSON without markdown code fences or extra text.',
        ].join('\n'),
        userPrompt: `Style: ${normalizeDirectorStyle(style, 'moss')}\nPrompt:\n${text}`,
    };
}

export function buildDirectorRewritePrompts({ text = '', slots = null, instruction = '', style = 'moss' } = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    const slotContext = slots
        ? `Character slot: ${slots.character || '(empty)'}\nOutfit slot: ${slots.outfit || '(empty)'}\nScene slot: ${slots.scene || '(empty)'}`
        : `Prompt: ${text}`;
    return {
        systemPrompt: [
            'You are a precision ComfyUI prompt editor.',
            'Apply ONLY the user\'s Chinese edit instruction to the target part of the prompt.',
            'CRITICAL: Keep every untouched appearance detail, outfit item, or scene element completely intact.',
            `Output style: ${mode.toUpperCase()} (${mode === 'moss' ? 'natural English phrases, no period, pure outfit without wearing' : 'comma-separated English tags'}).`,
            'Return strict JSON: {"character":"...","outfit":"...","scene":"..."} with no markdown fences or explanation.',
        ].join('\n'),
        userPrompt: `${slotContext}\n\nEdit instruction:\n${instruction}`,
    };
}

export function buildDirectorZhOverviewPrompts({ text = '' } = {}) {
    return {
        systemPrompt: '将下面的英文生图提示词准确、简洁地翻译成自然流畅的中文画面描述（2-4句以内，保留关键人物特征、服装、动作与光影，不要解释，不要加标题）。',
        userPrompt: String(text || '').trim(),
    };
}

export function buildDirectorZhTranslatePrompts({ text = '', style = 'moss' } = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    return {
        systemPrompt: mode === 'moss'
            ? 'Translate the Chinese visual/action/scene description into a concise, natural MOSS English visual phrase (no trailing period, no quotes, no explanation).'
            : `Translate the Chinese description into concise comma-separated ${mode.toUpperCase()} English tags (no quotes, no explanation).`,
        userPrompt: String(text || '').trim(),
    };
}

export function buildSceneMergePrompts({ sceneText = '', style = 'moss' } = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    return {
        systemPrompt: [
            'You are a ComfyUI scene prompt writer.',
            mode === 'moss'
                ? 'Merge the loose English/Chinese tags or fragments into ONE cohesive, natural MOSS English scene/action/lighting phrase (no trailing period, no character appearance, no clothing, no quotes, no markdown).'
                : `Organize and polish these scene/action/lighting tags into clean comma-separated ${mode.toUpperCase()} tags (no character appearance, no clothing, no quotes).`,
            'Return ONLY the final scene prompt text.',
        ].join('\n'),
        userPrompt: String(sceneText || '').trim(),
    };
}

/**
 * Builds a strict JSON bilingual (English ↔ Chinese) sentence-by-sentence
 * translation prompt for the three director slots (MOSS glossary v1.6).
 */
export function buildDirectorSentenceBilingualPrompts({ character = '', outfit = '', scene = '', style = 'moss' } = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    return {
        systemPrompt: [
            'You are a bilingual ComfyUI prompt translator.',
            'Translate each provided slot (character / outfit / scene) from English into natural, accurate Simplified Chinese.',
            'Keep the translation faithful to every visual detail; do not add or omit details.',
            'Return strict JSON ONLY: {"character":{"en":"...","zh":"..."},"outfit":{"en":"...","zh":"..."},"scene":{"en":"...","zh":"..."}}',
            'Use empty strings for empty slots. No markdown fences, no explanation.',
        ].join('\n'),
        userPrompt: JSON.stringify({
            style: mode,
            character: String(character || '').trim(),
            outfit: String(outfit || '').trim(),
            scene: String(scene || '').trim(),
        }, null, 2),
    };
}

/* -------------------------------------------------------------------------- */
/* Targeted 13-category randomization & smart slot routing (v1.5.0)           */
/* -------------------------------------------------------------------------- */

const BULK_DANBOORU_THRESHOLD = 3000;
const CHARACTER_CAT_RE = /(?:^|[\s/])(?:人物|角色|外貌|脸|发型|character|person)(?:$|[\s/])/i;
const OUTFIT_NORMAL_CAT_RE = /(?:服饰|服装|穿搭|衣柜|clothes|outfit|costume)/i;
const OUTFIT_GUFENG_CAT_RE = /(?:汉服|古装|古风服饰|hanfu)/i;
const SCENE_CORE_CAT_RE = /(?:表情动作|表情|动作|姿势|画面|构图|环境|场景|背景|物品|道具|镜头|视角|光影|氛围|pose|expression|action|scene|background|environment|object|camera|lighting)/i;
const MAGIC_CAT_RE = /(?:魔法|魔幻|法术|奇幻|magic|fantasy)/i;
const NSFW_CAT_RE = /(?:nsfw|r18|r-18|成人|色情|限制级|露骨|性爱)/i;

export const SCENE_RANDOM_GROUPS = Object.freeze([
    { id: 'expression', label: '表情动作', re: /(?:表情动作|表情|动作|姿势|pose|expression|action)/i },
    { id: 'picture', label: '画面', re: /(?:画面|构图|画风|composition)/i },
    { id: 'environment', label: '环境', re: /(?:环境|背景|氛围|environment|background)/i },
    { id: 'scene', label: '场景', re: /(?:场景|scene)/i },
    { id: 'object', label: '物品', re: /(?:物品|道具|object|prop)/i },
    { id: 'camera', label: '镜头', re: /(?:镜头|视角|光影|camera|lighting)/i },
]);

export function sceneGroupIdForCategory(categoryName = '') {
    const name = String(categoryName || '').trim();
    const hit = SCENE_RANDOM_GROUPS.find((group) => group.re.test(name));
    return hit ? hit.id : '';
}

function formatTagForStyle(en, style = 'moss') {
    const raw = String(en || '').trim();
    if (!raw) return '';
    const mode = normalizeDirectorStyle(style, 'moss');
    if (mode === 'moss' || mode === 'anima') {
        return raw.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    }
    return raw;
}

function buildCategoryCountMap(tags = []) {
    const counts = new Map();
    for (const tag of tags || []) {
        const cid = String(tag?.categoryId || '');
        if (!cid) continue;
        counts.set(cid, (counts.get(cid) || 0) + 1);
    }
    return counts;
}

function isBlockedBulkCategory(category, countMap) {
    const name = String(category?.name || '');
    if (/danbooru/i.test(name) && (countMap.get(category.id) || 0) > 500) return true;
    return (countMap.get(category.id) || 0) > BULK_DANBOORU_THRESHOLD;
}

function sampleUnique(list, count, rng = Math.random) {
    const pool = [...list];
    const out = [];
    const n = Math.min(pool.length, Math.max(0, Number(count) || 0));
    for (let i = 0; i < n; i += 1) {
        const idx = Math.floor(rng() * pool.length);
        out.push(pool.splice(idx, 1)[0]);
    }
    return out;
}

/**
 * Maps a tag's category name to the target director slot ('character' | 'outfit' | 'scene').
 */
export function classifyTagSlotByCategory(categoryName = '') {
    const name = String(categoryName || '').trim();
    if (!name) return 'scene';
    if (OUTFIT_NORMAL_CAT_RE.test(name) || OUTFIT_GUFENG_CAT_RE.test(name)) return 'outfit';
    if (CHARACTER_CAT_RE.test(name)) return 'character';
    return 'scene';
}

/**
 * Picks random outfit tags from the Tag Library (normal: 服饰, gufeng: 汉服, mixed: both).
 * Hard-blocks bulk Danbooru categories.
 */
export function pickRandomOutfitFromTags(tags = [], categories = [], { style = 'moss', gufeng = false, pool: poolKind = '', count = 2, rng = Math.random } = {}) {
    const countMap = buildCategoryCountMap(tags);
    const kind = poolKind === 'mixed' || poolKind === 'normal' || poolKind === 'gufeng'
        ? poolKind
        : (gufeng ? 'gufeng' : 'normal');
    const allowedCatIds = new Set(
        (categories || [])
            .filter((cat) => {
                if (!cat || isBlockedBulkCategory(cat, countMap)) return false;
                const name = String(cat.name || '');
                const isGufeng = OUTFIT_GUFENG_CAT_RE.test(name);
                const isNormal = !isGufeng && OUTFIT_NORMAL_CAT_RE.test(name);
                if (kind === 'gufeng') return isGufeng;
                if (kind === 'mixed') return isGufeng || isNormal;
                return isNormal;
            })
            .map((cat) => cat.id),
    );
    const pool = (tags || []).filter((tag) => tag?.en && allowedCatIds.has(tag.categoryId));
    const picked = sampleUnique(pool, Math.max(1, Math.min(12, Number(count) || 2)), rng);
    return picked.map((tag) => formatTagForStyle(tag.en, style)).filter(Boolean);
}

/**
 * Picks random outfits from the saved wardrobe closet (or tag pools).
 * pool: 'closet' (outfits + outfitCombos) | 'outfits' | 'combos' | 'normal' | 'gufeng' | 'mixed'.
 * Returns an array of prompt fragments (or raw records when rawRecords=true).
 */
export function pickRandomOutfits({
    outfits = [],
    outfitCombos = [],
    tags = [],
    categories = [],
    style = 'moss',
    pool = 'closet',
    count = 1,
    asAtRef = false,
    includeNsfw = false,
    rawRecords = false,
    rng = Math.random,
} = {}) {
    const n = Math.max(1, Math.min(12, Number(count) || 1));
    if (['closet', 'outfits', 'combos'].includes(pool)) {
        const sourceList = pool === 'outfits' ? outfits : (pool === 'combos' ? outfitCombos : [...(outfits || []), ...(outfitCombos || [])]);
        const seenIds = new Set();
        const candidates = sourceList.filter((item) => {
            if (!item || !String(item.prompt || '').trim()) return false;
            if (!includeNsfw && String(item.category || '').trim().toLowerCase() === 'nsfw') return false;
            const key = String(item.id || item.name || item.prompt || '').trim();
            if (key && seenIds.has(key)) return false;
            if (key) seenIds.add(key);
            return true;
        });
        const picked = sampleUnique(candidates, n, rng);
        if (rawRecords) return picked;
        return picked.map((item) => {
            if (asAtRef) {
                const cleanName = String((Array.isArray(item.aliases) && item.aliases[0]) || item.name || '').replace(/^@+/, '').trim();
                if (cleanName) return `@${cleanName}`;
            }
            const raw = String(item.prompt || '').trim();
            if (normalizeDirectorStyle(style, 'moss') === 'moss') {
                return normalizeMossOutfitText(stripOutfitWearingText(raw));
            }
            return stripOutfitWearingText(raw);
        }).filter(Boolean);
    }
    return pickRandomOutfitFromTags(tags, categories, { style, pool, count: n, rng });
}

/**
 * Picks random scene tags strictly from the 6 core scene categories
 * (表情动作 / 画面 / 环境 / 场景 / 物品 / 镜头) plus optional 魔法系 / NSFW.
 * Hard-blocks 人物 and >3000-tag bulk Danbooru categories.
 */
export function pickRandomSceneFromTags(
    tags = [],
    categories = [],
    { style = 'moss', count = 4, allowMagic = false, allowNsfw = false, allowedGroups = null, rng = Math.random } = {},
) {
    const countMap = buildCategoryCountMap(tags);
    const groupSet = Array.isArray(allowedGroups) && allowedGroups.length
        ? new Set(allowedGroups)
        : null;
    const allowedCatIds = new Set();
    for (const cat of categories || []) {
        if (!cat || isBlockedBulkCategory(cat, countMap)) continue;
        const name = String(cat.name || '').trim();
        if (!name) continue;
        if (CHARACTER_CAT_RE.test(name)) continue;
        if (OUTFIT_NORMAL_CAT_RE.test(name) || OUTFIT_GUFENG_CAT_RE.test(name)) continue;
        if (NSFW_CAT_RE.test(name)) {
            if (allowNsfw) allowedCatIds.add(cat.id);
            continue;
        }
        if (MAGIC_CAT_RE.test(name)) {
            if (allowMagic) allowedCatIds.add(cat.id);
            continue;
        }
        if (SCENE_CORE_CAT_RE.test(name)) {
            if (groupSet) {
                const groupId = sceneGroupIdForCategory(name);
                if (!groupId || !groupSet.has(groupId)) continue;
            }
            allowedCatIds.add(cat.id);
        }
    }
    const pool = (tags || []).filter((tag) => tag?.en && allowedCatIds.has(tag.categoryId));
    const picked = sampleUnique(pool, Math.max(1, Math.min(10, Number(count) || 4)), rng);
    return picked.map((tag) => formatTagForStyle(tag.en, style)).filter(Boolean);
}
