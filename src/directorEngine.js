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

/**
 * Composes the 3 director slots into a single prompt string.
 * MOSS mode uses natural `, wearing ` bridging and skips redundant connectors when a slot is empty.
 */
export function composeDirectorPrompt({
    character = '',
    outfit = '',
    scene = '',
    style = 'moss',
    activeTweaks = [],
} = {}) {
    const mode = normalizeDirectorStyle(style, 'moss');
    const rawChar = String(character || '').trim();
    const rawOutfit = String(outfit || '').trim();
    let rawScene = String(scene || '').trim();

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

    if (mode === 'moss') {
        const cleanChar = rawChar ? normalizeMossAppearanceText(rawChar) : '';
        const cleanOutfit = rawOutfit ? normalizeMossOutfitText(stripOutfitWearingText(rawOutfit)) : '';
        const cleanScene = rawScene ? normalizeMossAppearanceText(rawScene) : '';
        let subject = '';
        if (cleanChar && cleanOutfit) {
            subject = endsWithWearing(cleanChar)
                ? `${cleanChar} ${cleanOutfit}`
                : `${cleanChar}, wearing ${cleanOutfit}`;
        } else {
            subject = cleanChar || cleanOutfit;
        }
        return joinPromptFragments([subject, cleanScene]);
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
