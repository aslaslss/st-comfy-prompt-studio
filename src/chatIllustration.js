/**
 * SillyTavern Chat Natural Inline Illustrations (v1.5.0).
 *
 * - Completely silent (zero DOM mutations, zero AI/ComfyUI calls) when disabled.
 * - Never mutates `chat[mesId].mes` (zero context pollution). Persists metadata
 *   in `chat[mesId].extra.cpsImages` + `saveChatDebounced()`.
 * - Strictly preserves existing library character `appearance` (AI outputs
 *   `matchedCharacterIds` / `@Name` + outfit + action/scene; local engine
 *   assembles final prompts via `@` expansion + DB appearance + connectors +
 *   Solo lock + fixed prompts + triggers + bound LoRAs).
 * - Supports paragraph-inline insertion (with end-of-message fallback) or
 *   end-of-message gallery, progressive skeleton rendering, collapsible header,
 *   and reuses unified image gestures (`imageActions.js`).
 */
import {
    getChatIllustrationSettings,
    getSettings,
    saveChatIllustrationSettings,
    getCustomKeywords,
    resolveProfileIdForTask,
    makeId,
} from './profileManager.js';
import {
    DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
    DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
    DEFAULT_COMIC_SYSTEM_PROMPT,
    DEFAULT_COMIC_USER_PROMPT,
} from './defaultData.js';
import { COMFY_PROMPT_DEFAULTS } from './promptDefaults.js';
import {
    getSTContext,
    requestAiCompletion,
    getRecentChatExcerpt,
    resolveFeatureAiRoute,
} from './stIntegration.js';
import { loadShujukuTables, extractDirectDatabaseAssets } from './loreDatabaseAdapter.js';
import { buildSelectedPlayPromptHint } from './playLibraryBridge.js';
import { extractJsonObject } from './extractPrompts.js';
import { composeDirectorPrompt, applySoloShield } from './directorEngine.js';
import { collectAtEntries, expandAtKeywords, enforceBilingualAliases } from './atKeywordEngine.js';
import { normalizeCharacter, outfitPromptText, composeCharacterVisualPrompt, isFaceCloseupPromptText } from './wardrobe.js';
import { saveCharacter, getHistoryById } from './db.js';
import { bindUnifiedImageGestures, openUnifiedLightbox } from './imageActions.js';
import { toast, openModal } from './uiKit.js';
import { htmlValue } from './ui/helpers.js';

export const CHAT_ILLUST_TEMPLATE_VARS = Object.freeze([
    { token: '{{count}}', label: '生图数量' },
    { token: '{{style}}', label: '提示词风格' },
    { token: '{{characters}}', label: '角色索引' },
    { token: '{{outfits}}', label: '服装索引' },
    { token: '{{message}}', label: '目标楼层正文' },
    { token: '{{recent_chat}}', label: '近期聊天上下文' },
    { token: '{{style_hint}}', label: '当前激活画风倾向提示' },
]);

export const COMIC_TEMPLATE_VARS = Object.freeze([
    { token: '{{panel_count}}', label: '漫画格数（4/6）' },
    { token: '{{comic_layout}}', label: '漫画版式' },
    { token: '{{comic_mode}}', label: '渲染模式' },
    { token: '{{style}}', label: '提示词风格' },
    { token: '{{style_hint}}', label: '当前激活画风倾向提示' },
    { token: '{{characters}}', label: '角色索引' },
    { token: '{{outfits}}', label: '服装索引' },
    { token: '{{recent_chat}}', label: '近期聊天上下文' },
    { token: '{{message}}', label: '目标剧情正文' },
]);

/** Resolves a concise active visual profile hint for {{style_hint}}. */
export function resolveActiveStyleHint(app = null, settings = null) {
    const s = settings || (app && typeof app.settings === 'object' ? app.settings : null) || (typeof getSettings === 'function' ? getSettings() : {}) || {};
    const profile = (app && typeof app.currentProfile === 'function' && app.currentProfile()) || s.profiles?.[s.activeProfileId] || null;
    const workflow = profile ? (s.workflows?.[profile.workflowId] || null) : null;
    const fixed = profile ? (s.fixedPresets?.[profile.fixedPresetId] || null) : null;
    const hay = [
        profile?.name,
        profile?.gen?.model,
        profile?.gen?.vae,
        workflow?.name,
        fixed?.pre,
        fixed?.post,
    ].filter(Boolean).join(' ').toLowerCase();
    if (/manga|comic|漫画|线稿|网点|黑白/.test(hay)) return 'black-and-white manga / comic ink illustration with screentone';
    if (/二次元|anime|2d|illustration|插画|cel[ -]?shad|nai|novelai|danbooru/.test(hay)) return 'clean 2D anime illustration with crisp linework and cel shading';
    if (/photo|realistic|写实|摄影|真实|dslr|35mm|film|cinematic|真人/.test(hay)) return 'photorealistic cinematic photography with natural lens and lighting';
    if (!hay) return 'cinematic semi-realistic illustration (follow the active profile style)';
    return 'cinematic semi-realistic illustration tailored to the active profile';
}

function slugKey(raw) {
    return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-').replace(/^-+|-+$/g, '') || 'x';
}

/**
 * Unified dual-source resolver for story illustration / comic panels.
 * Merges the Comfy local library (current card characters & outfits) with live
 * TavernDB tables (19-table & 8-table schemas, respecting protagonist-table skip),
 * giving table `appearance_prompt` / `body_prompt` / current-outfit authority.
 */
export async function collectMergedStoryCharactersAndOutfits({
    characters = [],
    outfits = [],
    tables = null,
    loadTables = true,
    currentCardKey = '',
} = {}) {
    const cardKey = String(currentCardKey || '').trim().toLowerCase();
    const cardMatches = (raw) => {
        const bound = String(raw || '').trim().toLowerCase();
        if (!bound || !cardKey) return true;
        if (bound === cardKey) return true;
        const a = bound.replace(/^(card|group):/, '');
        const b = cardKey.replace(/^(card|group):/, '');
        return Boolean(a && b && (a === b || a.endsWith(`:${b}`) || b.endsWith(`:${a}`)));
    };
    // R7.1: 仅保留未绑定卡或属于当前卡的角色/服装，绝不把无关角色卡带入当前上下文。
    const mergedChars = (Array.isArray(characters) ? characters : []).filter((c) => cardMatches(c?.boundCardKey)).map((c) => ({ ...c }));
    const mergedOutfits = (Array.isArray(outfits) ? outfits : []).filter((o) => !o?.boundCardKey || cardMatches(o.boundCardKey)).map((o) => ({ ...o }));
    let loadedTables = Array.isArray(tables) ? tables : null;
    let tablesLoaded = Boolean(loadedTables);
    if (!loadedTables && loadTables) {
        try {
            const res = await loadShujukuTables({});
            if (res?.ok && Array.isArray(res.tables) && res.tables.length) {
                loadedTables = res.tables;
                tablesLoaded = true;
            }
        } catch {
            loadedTables = null;
        }
    }
    let dbCharactersAdded = 0;
    let dbOutfitsAdded = 0;
    let dbCharactersUpdated = 0;
    if (loadedTables && loadedTables.length) {
        let assets = { directCharacters: [], directOutfits: [] };
        try {
            assets = extractDirectDatabaseAssets(loadedTables) || assets;
        } catch {
            assets = { directCharacters: [], directOutfits: [] };
        }
        const findByPerson = (name) => {
            const key = String(name || '').trim().toLowerCase();
            if (!key) return null;
            return mergedChars.find((c) => {
                if (String(c.name || '').trim().toLowerCase() === key) return true;
                return Array.isArray(c.aliases) && c.aliases.some((a) => String(a || '').trim().replace(/^@/, '').toLowerCase() === key);
            }) || null;
        };
        for (const dbc of assets.directCharacters || []) {
            if (!dbc || !dbc.name) continue;
            const exists = findByPerson(dbc.name);
            const app = String(dbc.appearance || '').trim();
            const body = String(dbc.body || '').trim();
            if (exists) {
                if (app) exists.appearance = app;
                if (body) exists.body = body;
                if (!exists.gender && dbc.gender) exists.gender = dbc.gender;
                if (dbc.zhClothing) exists.currentOutfitHint = String(dbc.zhClothing).trim();
                exists.dbSynced = true;
                exists.dbSourceTable = String(dbc.sourceTable || '');
                dbCharactersUpdated += 1;
            } else {
                const synthetic = {
                    id: `db-char:${slugKey(dbc.name)}`,
                    name: String(dbc.name).trim(),
                    aliases: [String(dbc.name).trim()],
                    gender: dbc.gender || '',
                    appearance: app,
                    body,
                    style: 'moss',
                    sourceType: 'shujuku',
                    boundCardKey: String(currentCardKey || ''),
                    currentOutfitHint: String(dbc.zhClothing || '').trim(),
                    dbSynced: true,
                    dbSourceTable: String(dbc.sourceTable || ''),
                };
                mergedChars.push(synthetic);
                dbCharactersAdded += 1;
            }
        }
        const findOutfit = (name, characterName) => {
            const key = String(name || '').trim().toLowerCase();
            if (!key) return null;
            const ownerKey = String(characterName || '').trim().toLowerCase();
            return mergedOutfits.find((o) => {
                const nameMatch = String(o.name || '').trim().toLowerCase() === key
                    || (Array.isArray(o.aliases) && o.aliases.some((a) => String(a || '').trim().replace(/^@/, '').toLowerCase() === key));
                if (!nameMatch) return false;
                if (!ownerKey) return true;
                const oOwner = String(o.sourceCharacterName || '').trim().toLowerCase();
                return !oOwner || oOwner === ownerKey;
            }) || null;
        };
        for (const dbo of assets.directOutfits || []) {
            if (!dbo || !dbo.name || !String(dbo.prompt || '').trim()) continue;
            const exists = findOutfit(dbo.name, dbo.characterName);
            const prompt = String(dbo.prompt || '').trim();
            if (exists) {
                exists.prompt = prompt;
                exists.dbSynced = true;
                if (!exists.sourceCharacterName && dbo.characterName) exists.sourceCharacterName = String(dbo.characterName).trim();
            } else {
                mergedOutfits.push({
                    id: `db-outfit:${slugKey(dbo.characterName || 'shared')}:${slugKey(dbo.name)}`,
                    name: String(dbo.name).trim(),
                    aliases: [String(dbo.name).trim()],
                    prompt,
                    category: 'other',
                    style: 'moss',
                    sourceType: 'shujuku',
                    sourceCharacterName: String(dbo.characterName || '').trim(),
                    dbSynced: true,
                });
                dbOutfitsAdded += 1;
            }
            if (dbo.characterName) {
                const ch = findByPerson(dbo.characterName);
                if (ch && !ch.currentOutfitHint) ch.currentOutfitHint = String(dbo.name).trim();
            }
        }
        // Fallback outfit hints from matching outfit owner/name
        for (const c of mergedChars) {
            if (c.currentOutfitHint) continue;
            const nm = String(c.name || '').trim().toLowerCase();
            if (!nm) continue;
            const match = mergedOutfits.find((o) => {
                const owner = String(o.sourceCharacterName || '').trim().toLowerCase();
                return owner === nm || String(o.name || '').toLowerCase().includes(`${nm}当前`);
            });
            if (match) c.currentOutfitHint = String(match.name || '').trim();
        }
    }
    return {
        characters: mergedChars,
        outfits: mergedOutfits,
        tablesLoaded,
        tables,
        stats: { dbCharactersAdded, dbCharactersUpdated, dbOutfitsAdded },
    };
}

export function buildRawPromptFromItem(item, characters = [], outfits = []) {
    const charById = new Map((characters || []).map((c) => [String(c.id), c]));
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));
    const mentions = [];
    for (const cid of item?.matchedCharacterIds || []) {
        const c = charById.get(String(cid));
        if (c?.name) mentions.push(`@${c.name}`);
    }
    for (const m of item?.characterMentions || []) {
        const s = String(m || '').trim();
        if (!s) continue;
        if (!mentions.some((x) => x.toLowerCase() === (s.startsWith('@') ? s : `@${s}`).toLowerCase())) mentions.push(s.startsWith('@') ? s : `@${s}`);
    }
    let outfit = '';
    if (item?.matchedOutfitId) {
        const o = outfitById.get(String(item.matchedOutfitId));
        if (o?.name) outfit = `@${o.name}`;
    }
    if (!outfit && item?.outfitText) outfit = String(item.outfitText).trim();
    return [mentions.join(' '), outfit, String(item?.scenePrompt || '').trim()].filter(Boolean).join(', ');
}

export function parseComicResponse(raw, { panelCount = 4 } = {}) {
    const fallbackCount = Math.max(1, Math.min(6, Number(panelCount) || 4));
    const text = String(raw || '').trim();
    if (!text) return { title: '', layout: '', panels: [] };
    let parsed = null;
    try {
        const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        parsed = JSON.parse(cleaned);
    } catch {
        const objStart = text.indexOf('{');
        const objEnd = text.lastIndexOf('}');
        if (objStart >= 0 && objEnd > objStart) {
            try { parsed = JSON.parse(text.slice(objStart, objEnd + 1)); } catch { parsed = null; }
        }
        if (!parsed) {
            try { parsed = extractJsonObject(text); } catch { parsed = null; }
        }
    }
    if (!parsed || typeof parsed !== 'object') return { title: '', layout: '', panels: [] };
    const rawPanels = Array.isArray(parsed.panels) ? parsed.panels : Array.isArray(parsed.items) ? parsed.items : [];
    const panels = rawPanels.slice(0, fallbackCount).map((p, idx) => {
        const bubbles = Array.isArray(p?.bubbles) ? p.bubbles.slice(0, 3).map((b) => ({
            speaker: String(b?.speaker || '').trim(),
            text: String(b?.text || b?.content || '').trim().slice(0, 30),
            style: ['speech', 'thought', 'shout', 'narration'].includes(String(b?.style || '')) ? String(b.style) : 'speech',
            pos: ['tl', 'tr', 'bl', 'br'].includes(String(b?.pos || '')) ? String(b.pos) : 'tl',
        })).filter((b) => b.text) : [];
        const sfxRaw = p?.sfx;
        const sfx = sfxRaw && typeof sfxRaw === 'object'
            ? { text: String(sfxRaw.text || '').trim().slice(0, 12), pos: ['tl', 'tr', 'bl', 'br'].includes(String(sfxRaw.pos || '')) ? String(sfxRaw.pos) : 'tr' }
            : (typeof sfxRaw === 'string' && sfxRaw.trim() ? { text: sfxRaw.trim().slice(0, 12), pos: 'tr' } : { text: '', pos: 'tr' });
        const aspect = ['1:1', '16:9', '3:4', '4:3'].includes(String(p?.aspect || '')) ? String(p.aspect) : '1:1';
        return {
            panelIndex: idx + 1,
            beat: String(p?.beat || ['起', '承', '转', '合'][idx % 4]).trim().slice(0, 4),
            aspect,
            matchedCharacterIds: Array.isArray(p?.matchedCharacterIds) ? p.matchedCharacterIds.map(String).filter(Boolean) : [],
            characterMentions: Array.isArray(p?.characterMentions) ? p.characterMentions.map(String).filter(Boolean) : [],
            matchedOutfitId: String(p?.matchedOutfitId || '').trim(),
            outfitText: String(p?.outfitText || '').trim(),
            scenePrompt: String(p?.scenePrompt || p?.prompt || '').trim(),
            bubbles,
            sfx,
            newCharacters: Array.isArray(p?.newCharacters) ? p.newCharacters : [],
        };
    }).filter((panel) => validateStoryboardScenePrompt(panel).ok)
        .map((panel, idx) => ({ ...panel, panelIndex: idx + 1 }));
    return {
        title: String(parsed.title || '').trim().slice(0, 30),
        layout: String(parsed.layout || '').trim(),
        anchorParagraph: Number.isFinite(Number(parsed.anchorParagraph)) ? Number(parsed.anchorParagraph) : 0,
        panels,
    };
}

export function buildComicRawSlotPrompt(panel, characters = [], outfits = []) {
    const charById = new Map((characters || []).map((c) => [String(c.id), c]));
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));
    const mentions = [];
    for (const cid of panel?.matchedCharacterIds || []) {
        const c = charById.get(String(cid));
        if (c?.name) mentions.push(`@${c.name}`);
    }
    for (const m of panel?.characterMentions || []) {
        const s = String(m || '').trim();
        const withAt = s.startsWith('@') ? s : `@${s}`;
        if (withAt.length > 1 && !mentions.some((x) => x.toLowerCase() === withAt.toLowerCase())) mentions.push(withAt);
    }
    let outfit = '';
    if (panel?.matchedOutfitId) {
        const o = outfitById.get(String(panel.matchedOutfitId));
        if (o?.name) outfit = `@${o.name}`;
    }
    if (!outfit && panel?.outfitText) outfit = String(panel.outfitText).trim();
    return [mentions.join(' '), outfit, String(panel?.scenePrompt || '').trim()].filter(Boolean).join(', ');
}

export function assembleComicPanelPrompt(panel, {
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
    style = 'moss',
    soloLock = false,
    extraForbidText = true,
    contextText = '',
} = {}) {
    const built = assembleStoryboardItemPrompt(panel, { characters, outfits, customKeywords, currentCardKey, style, soloLock, contextText });
    let prompt = String(built.prompt || '').trim();
    const forbid = 'no text, no speech bubbles, no watermark';
    if (extraForbidText && !prompt.toLowerCase().includes('no text')) {
        prompt = prompt ? `${prompt}, ${forbid}` : forbid;
    }
    const rawSlotPrompt = buildComicRawSlotPrompt(panel, characters, outfits);
    return { prompt, rawSlotPrompt, characterIds: built.characterIds, outfitIds: built.outfitIds };
}

export function buildComicSinglePrompt(panels = [], {
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
    style = 'moss',
    soloLock = false,
    contextText = '',
} = {}) {
    const list = (Array.isArray(panels) ? panels : []).slice(0, 4);
    const n = Math.max(1, list.length);
    const entries = collectAtEntries({ characters, outfits, customKeywords, currentCardKey });
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));
    const allChars = new Map();
    const panelBits = list.map((p, idx) => {
        const resolved = resolveStoryItemCharacters(p, characters, entries);
        for (const c of resolved.ordered) allChars.set(String(c.id || c.name), c);
        let outfit = '';
        if (p.matchedOutfitId && outfitById.has(p.matchedOutfitId)) outfit = outfitPromptText(outfitById.get(p.matchedOutfitId));
        else if (p.outfitText) outfit = expandAtKeywords(p.outfitText, entries, { enabled: true }).text;
        const indoor = INDOOR_SCENE_RE.test(String(p.scenePrompt || ''));
        const allowRain = RAIN_MENTION_RE.test(String(contextText || ''));
        const scene = sanitizeStorySceneText(resolved.scene, { indoor, allowRain });
        return `panel ${idx + 1} (${p.beat || ''}): ${[outfit, scene].filter(Boolean).join(', ')}`;
    }).filter(Boolean);
    const visuals = [];
    for (const c of allChars.values()) {
        const v = composeCharacterVisualPrompt(c, { includeBody: true });
        if (v) visuals.push(v);
    }
    const corePrompt = [
        `clean ${n}-panel comic page layout divided by crisp black borders and white gutters, reading left to right top to bottom`,
        visuals.length ? `consistent characters across all panels: ${visuals.join('; ')}` : '',
        panelBits.join(' | '),
    ].filter(Boolean).join(', ');
    let prompt = composeDirectorPrompt({ character: corePrompt, outfit: '', scene: '', style });
    if (soloLock) prompt = applySoloShield(prompt, { enabled: true, style, characterCount: visuals.length });
    prompt = cleanupFinalPromptText(prompt);
    if (!prompt.toLowerCase().includes('no text')) prompt = `${prompt}, no text, no speech bubbles, no watermark`;
    return { prompt, characterIds: [...allChars.values()].map((c) => String(c.id || c.name)), outfitIds: [] };
}

/**
 * Pure helper: resolves how many images to storyboard for a message.
 */
export function resolveIllustrationCount(cfg, messageText = '') {
    const mode = String(cfg?.countMode || '1');
    if (mode === '1' || mode === '2' || mode === '3') return Number(mode);
    if (mode === 'custom') return Math.max(1, Math.min(4, Number(cfg?.customCount) || 1));
    // smart: scale with paragraph count up to smartMaxCount
    const paras = String(messageText || '').split(/\n+/).map((p) => p.trim()).filter(Boolean);
    const maxN = Math.max(1, Math.min(4, Number(cfg?.smartMaxCount) || 3));
    if (paras.length >= 6) return Math.min(maxN, 3);
    if (paras.length >= 3) return Math.min(maxN, 2);
    return 1;
}

/* -------------------------------------------------------------------------- */
/* R7.1b: story message eligibility, sanitizer & storyboard quality guards     */
/* -------------------------------------------------------------------------- */

const STORYBOARD_JUNK_RE = /\b(?:ui\s+alert|alert\s+card|stop\s+emblem|warning\s+icon|error\s+screen|error\s+card|system\s+notification|frosted\s+glass\s+ui|editorial\s+design|ui\s+card|warning\s+card|error\s+icon|stop\s+sign|i\s+cannot|as\s+an\s+ai|content\s+policy|safety\s+guideline)\b/i;
const STOPPED_ERROR_RE = /^(?:\[?\s*(?:generation stopped|stopped|error|aborted|已停止|生成已停止|请求失败|连接失败))/i;

/**
 * Strips non-story blocks (think chains, table edits, variable updates, scripts/styles,
 * details blocks, HTML comments/block tags) before sending a message to the storyboard AI.
 */
export function sanitizeStoryMessageForStoryboard(rawText) {
    let s = String(rawText ?? '');
    if (!s.trim()) return '';
    s = s.replace(/<think(?:ing)?[\s\S]*?<\/think(?:ing)?>/gi, ' ');
    s = s.replace(/<reasoning[\s\S]*?<\/reasoning>/gi, ' ');
    s = s.replace(/<tableEdit[\s\S]*?<\/tableEdit>/gi, ' ');
    s = s.replace(/<UpdateVariable[\s\S]*?<\/UpdateVariable>/gi, ' ');
    s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
    s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ');
    s = s.replace(/<details[\s\S]*?<\/details>/gi, ' ');
    s = s.replace(/<!--[\s\S]*?-->/g, ' ');
    s = s.replace(/<\/?(?:div|section|article|header|footer|aside|nav|main|span|p|br|hr|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|pre|code|blockquote|details|summary|iframe|canvas|svg|button|input|select|textarea|label|form|img|video|audio|figure|figcaption|strong|em|b|i|u|s|small|mark|font|center)[^>]*>/gi, ' ');
    // Unclosed tracking blocks (e.g. truncated think/tableEdit) — drop the tail.
    s = s.replace(/<(?:think|thinking|reasoning|tableEdit|UpdateVariable)\b[\s\S]*$/i, ' ');
    s = s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return s;
}

/**
 * Unified eligibility guard for chat illustration triggers (auto receive + manual click).
 * Returns { ok, reason, cleanText }.
 */
export function isEligibleStoryMessage(msg, { manual = false } = {}) {
    if (!msg || typeof msg !== 'object') return { ok: false, reason: 'missing', cleanText: '' };
    if (msg.is_user === true) return { ok: false, reason: 'user', cleanText: '' };
    if (msg.is_system === true) return { ok: false, reason: 'system', cleanText: '' };
    if (msg.extra?.isSmallSys === true) return { ok: false, reason: 'small_sys', cleanText: '' };
    const cleanText = sanitizeStoryMessageForStoryboard(msg.mes ?? msg.message ?? '');
    if (!cleanText) return { ok: false, reason: 'empty', cleanText: '' };
    const effectiveLength = cleanText.replace(/\s+/g, '').length;
    if (!manual && effectiveLength < 40) return { ok: false, reason: 'short', cleanText };
    if (STOPPED_ERROR_RE.test(cleanText.trim())) return { ok: false, reason: 'error', cleanText };
    return { ok: true, reason: '', cleanText };
}

/**
 * Quality guard for one storyboard / comic panel result. Rejects empty or UI-card / refusal junk.
 */
export function validateStoryboardScenePrompt(item) {
    const scene = String(item?.scenePrompt ?? item?.prompt ?? '').trim();
    if (!scene) return { ok: false, reason: 'empty', scene: '' };
    if (STORYBOARD_JUNK_RE.test(scene)) return { ok: false, reason: 'junk', scene };
    return { ok: true, reason: '', scene };
}

/**
 * Pure helper: formats message paragraphs with 0-based indices for the storyboard prompt.
 */
export function formatIndexedParagraphs(messageText = '') {
    const paras = String(messageText || '')
        .split(/\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
    return paras.map((p, idx) => `[P${idx}] ${p}`).join('\n');
}

/**
 * Pure helper: interpolates template variables in System/User storyboard prompts.
 */
export function renderStoryboardTemplate(template, vars = {}) {
    return String(template || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key) => {
        const k = String(key || '').toLowerCase();
        return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : '';
    });
}

/**
 * Pure helper: parses AI storyboard JSON (supports array or `{ items: [...] }` or single object).
 */
export function parseStoryboardResponse(raw, maxItems = 4) {
    const text = String(raw || '').trim();
    if (!text) return [];
    let parsed = null;
    try {
        const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
        parsed = JSON.parse(cleaned);
    } catch {
        const arrStart = text.indexOf('[');
        const arrEnd = text.lastIndexOf(']');
        if (arrStart >= 0 && arrEnd > arrStart) {
            try {
                parsed = JSON.parse(text.slice(arrStart, arrEnd + 1));
            } catch {
                parsed = null;
            }
        }
        if (!parsed) {
            try {
                parsed = extractJsonObject(text);
            } catch {
                parsed = null;
            }
        }
    }
    const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
            ? parsed.items
            : Array.isArray(parsed?.illustrations)
                ? parsed.illustrations
                : parsed && typeof parsed === 'object'
                    ? [parsed]
                    : [];
    return rawList.slice(0, Math.max(1, maxItems)).map((item, idx) => ({
        anchorParagraph: Number.isFinite(Number(item?.anchorParagraph)) ? Math.max(0, Math.round(Number(item.anchorParagraph))) : idx,
        anchorQuote: String(item?.anchorQuote || '').trim(),
        title: String(item?.title || `分镜 ${idx + 1}`).trim(),
        matchedCharacterIds: Array.isArray(item?.matchedCharacterIds) ? item.matchedCharacterIds.map(String).filter(Boolean) : [],
        characterMentions: Array.isArray(item?.characterMentions) ? item.characterMentions.map(String).filter(Boolean) : [],
        matchedOutfitId: String(item?.matchedOutfitId || '').trim(),
        outfitText: String(item?.outfitText || '').trim(),
        scenePrompt: String(item?.scenePrompt || item?.prompt || '').trim(),
        newCharacters: Array.isArray(item?.newCharacters) ? item.newCharacters : [],
    }));
}

/**
 * Pure helper: locally assembles one storyboard item into a final ComfyUI prompt,
 * strictly grounding existing library characters in their DB `appearance` (never invented).
 */
export function assembleStoryboardItemPrompt(item, {
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
    style = 'moss',
    soloLock = false,
    contextText = '',
} = {}) {
    const entries = collectAtEntries({ characters, outfits, customKeywords, currentCardKey });
    const charById = new Map((characters || []).map((c) => [String(c.id), c]));
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));

    const includeBody = !isFaceCloseupPromptText(String(item?.scenePrompt || ''));

    // 1-2. 多键容错匹配 + 正文/场景裸人名自动补全（同时处理 matchedCharacterIds / characterMentions / scene 内 @名与裸名 / 主角）。
    const resolved = resolveStoryItemCharacters(item, characters, entries);

    // 3. Resolve outfit (matchedOutfitId -> DB prompt, else item.outfitText).
    let outfitStr = '';
    const matchedOutfitIds = [];
    if (item?.matchedOutfitId && outfitById.has(item.matchedOutfitId)) {
        const o = outfitById.get(item.matchedOutfitId);
        outfitStr = outfitPromptText(o);
        matchedOutfitIds.push(o.id);
    } else if (item?.outfitText) {
        const expOutfit = expandAtKeywords(item.outfitText, entries, { enabled: true });
        outfitStr = expOutfit.text;
        for (const oid of expOutfit.matchedOutfitIds) matchedOutfitIds.push(oid);
    }

    // 4. Scene sanitization: 去掉误输出的 MOSS/TAG style 噪音、室内场景过滤冲突天气词、替换裸中文名残留。
    const indoor = INDOOR_SCENE_RE.test(String(item?.scenePrompt || ''));
    const allowRain = RAIN_MENTION_RE.test(String(contextText || ''));
    let sceneStr = sanitizeStorySceneText(resolved.scene, { indoor, allowRain });

    // 5. 收集按顺序去重的权威角色外貌（严格每个角色只注入一次，禁止重复长外貌）。
    const matchedCharIds = new Set(resolved.ordered.map((c) => String(c.id)));
    const appearanceParts = [];
    for (const c of resolved.ordered) {
        const visual = composeCharacterVisualPrompt(c, { includeBody });
        if (visual) appearanceParts.push(visual);
    }

    // 6. Compose via director engine + optional Solo lock.
    let composed = composeDirectorPrompt({
        character: appearanceParts.join('; '),
        outfit: outfitStr,
        scene: sceneStr,
        style,
    });
    composed = applySoloShield(composed, {
        enabled: soloLock,
        style,
        characterCount: matchedCharIds.size,
    });
    composed = cleanupFinalPromptText(composed, { characters: resolved.ordered, referents: resolved.referents });

    return {
        prompt: composed,
        characterIds: [...matchedCharIds],
        outfitIds: matchedOutfitIds,
    };
}

/* -------------------------------------------------------------------------- */
/* R7.1: 4-layer storyboard face protection helpers                            */
/* -------------------------------------------------------------------------- */

const PROTAGONIST_TOKENS = ['主角', '{{user}}', '{{USER}}', '用户'];
const INDOOR_SCENE_RE = /(?:living\s*room|bedroom|interior|indoor|indoors|office|classroom|kitchen|bathroom|hallway|corridor|apartment|hotel\s*room|室内|卧室|客厅|书房|教室|办公室|房间|厨房|浴室)/i;
const RAIN_MENTION_RE = /(?:淋雨|下雨|雨水|湿透|雨夜|暴雨|大雨|rain(?:ing|y)?\b|drenched|soaked|wet\s+(?:hair|clothes|body))/i;
const WEATHER_CONFLICT_RE = /(?:\b(?:heavy\s+)?(?:rain|raining|rainy|rainstorm|downpour|thunderstorm|stormy?)\b)/i;
const STYLE_NOISE_RE = /(?:\bin\s+)?\b(?:MOSS|TAG|ANIMA)\s+style\b/gi;

function charMatchKey(raw) {
    return String(raw || '').trim().replace(/^@+/, '').toLowerCase();
}

function characterGenderNoun(char) {
    const g = String(char?.gender || '').trim().toLowerCase();
    if (/female|woman|girl|女/.test(g)) return 'woman';
    if (/male|man|boy|男/.test(g)) return 'man';
    return 'person';
}

function detectHairAnchor(text) {
    const s = String(text || '').toLowerCase();
    const order = ['black', 'dark', 'brown', 'blonde', 'blond', 'silver', 'white', 'grey', 'gray', 'red', 'auburn', 'pink', 'blue', 'purple', 'green', 'golden', 'gold'];
    for (const token of order) {
        if (new RegExp(`\\b${token}\\b`).test(s)) {
            if (token === 'black' || token === 'dark') return 'dark';
            if (token === 'blond' || token === 'golden' || token === 'gold') return 'blonde';
            if (token === 'grey' || token === 'gray') return 'gray';
            if (token === 'auburn') return 'red';
            return token;
        }
    }
    return '';
}

function buildCharacterReferentMap(chars = []) {
    const map = new Map();
    const list = [];
    const seen = new Set();
    for (const c of chars) {
        if (!c) continue;
        const key = String(c.id || c.name);
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(c);
    }
    const totals = { woman: 0, man: 0, person: 0 };
    for (const c of list) totals[characterGenderNoun(c)] += 1;
    for (const c of list) {
        const noun = characterGenderNoun(c);
        const key = String(c.id || c.name);
        if (totals[noun] > 1) {
            const hair = detectHairAnchor(`${c.appearance || ''} ${c.body || ''}`);
            map.set(key, `the ${hair ? `${hair}-haired ` : ''}${noun}`);
        } else {
            map.set(key, `the ${noun}`);
        }
    }
    return map;
}

function sanitizeStorySceneText(scene, { indoor = false, allowRain = false } = {}) {
    let s = String(scene || '');
    s = s.replace(STYLE_NOISE_RE, '');
    if (indoor && !allowRain) {
        const parts = s.split(/[,，;；]+/).map((x) => x.trim()).filter(Boolean);
        s = parts.filter((part) => !WEATHER_CONFLICT_RE.test(part)).join(', ');
    }
    return s.replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
}

function cleanupFinalPromptText(text, { characters = [], referents = null } = {}) {
    let s = String(text || '');
    s = s.replace(STYLE_NOISE_RE, '');
    for (const tok of PROTAGONIST_TOKENS) {
        if (s.includes(tok)) s = s.split(tok).join('the person');
    }
    const refMap = referents || buildCharacterReferentMap(characters);
    for (const c of characters) {
        if (!c) continue;
        const ref = refMap.get(String(c.id || c.name)) || `the ${characterGenderNoun(c)}`;
        const names = [c.name, ...(c.aliases || [])].map((x) => String(x || '').replace(/^@+/, '').trim()).filter((x) => x && /[\u4e00-\u9fff]/.test(x));
        for (const nm of names) {
            if (s.includes(nm)) s = s.split(nm).join(ref);
        }
    }
    return s.replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
}

/**
 * 4-layer tolerant character resolver for a storyboard item:
 *  - id / name / alias multi-key lookup (with or without @)
 *  - @Name / bare Chinese name auto-detection inside scenePrompt
 *  - protagonist placeholders → neutral English referent
 *  - deduplicated ordered character list (one visual per character)
 */
export function resolveStoryItemCharacters(item, characters = [], entries = null) {
    const list = Array.isArray(characters) ? characters : [];
    const charById = new Map();
    const charLookup = new Map();
    const register = (key, char) => {
        const k = charMatchKey(key);
        if (!k || charLookup.has(k)) return;
        charLookup.set(k, char);
    };
    for (const c of list) {
        if (!c) continue;
        if (c.id) charById.set(String(c.id), c);
        register(c.id, c);
        register(c.name, c);
        for (const a of c.aliases || []) register(a, c);
    }
    const lookup = (raw) => {
        const rawStr = String(raw || '').trim();
        if (!rawStr) return null;
        if (charById.has(rawStr)) return charById.get(rawStr);
        return charLookup.get(charMatchKey(rawStr)) || null;
    };
    const ordered = [];
    const seen = new Set();
    const addChar = (c) => {
        if (!c) return null;
        const key = String(c.id || c.name);
        if (!seen.has(key)) {
            seen.add(key);
            ordered.push(c);
        }
        return c;
    };

    // Layer 1: matchedCharacterIds (id / name / alias tolerant)
    for (const cid of item?.matchedCharacterIds || []) {
        const c = lookup(cid);
        if (c) addChar(c);
    }
    // Layer 1b: characterMentions — accept bare name, @name, alias or id
    for (const mention of item?.characterMentions || []) {
        const c = lookup(mention);
        if (c) addChar(c);
    }
    const mentionStr = (item?.characterMentions || []).join(', ');
    if (mentionStr && entries) {
        const expM = expandAtKeywords(mentionStr, entries, { enabled: true });
        for (const cid of expM.matchedCharacterIds || []) {
            const c = lookup(cid) || charById.get(String(cid));
            if (c) addChar(c);
        }
    }

    // Layer 2: scan scenePrompt for @Name and bare names, replace with placeholders.
    let scene = String(item?.scenePrompt || item?.prompt || '');
    const namePatterns = [];
    for (const c of list) {
        if (!c) continue;
        const names = new Set();
        if (c.name) names.add(String(c.name).replace(/^@+/, '').trim());
        for (const a of c.aliases || []) {
            const v = String(a || '').replace(/^@+/, '').trim();
            if (v) names.add(v);
        }
        for (const n of names) {
            if (!n || n.length < 2) continue;
            namePatterns.push({ name: n, char: c });
        }
    }
    namePatterns.sort((a, b) => b.name.length - a.name.length);
    const placeholders = new Map();
    let phSeq = 0;
    const phFor = (c) => {
        for (const [tok, cc] of placeholders.entries()) {
            if (cc === c) return tok;
        }
        const token = `__CPSC_${phSeq++}__`;
        placeholders.set(token, c);
        return token;
    };
    const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const { name, char } of namePatterns) {
        const esc = escRe(name);
        const isAscii = /^[\x00-\x7f]+$/.test(name);
        const atFlags = isAscii ? 'gi' : 'g';
        const atRe = new RegExp(`@${esc}`, atFlags);
        if (scene.match(atRe)) {
            addChar(char);
            scene = scene.replace(new RegExp(`@${esc}`, atFlags), () => phFor(char));
        }
        const barePattern = isAscii ? `(?<![@\\w])${esc}(?![\\w])` : esc;
        const bareRe = new RegExp(barePattern, isAscii ? 'gi' : 'g');
        if (scene.match(bareRe)) {
            addChar(char);
            scene = scene.replace(new RegExp(barePattern, isAscii ? 'gi' : 'g'), () => phFor(char));
        }
    }
    let hasProtagonist = false;
    for (const tok of PROTAGONIST_TOKENS) {
        if (scene.includes(tok)) {
            hasProtagonist = true;
            scene = scene.split(tok).join('__CPSP__');
        }
    }

    // Layer 3: expand any remaining @ tokens (pose / outfit / unknown), collecting still-missing characters.
    if (entries) {
        const expScene = expandAtKeywords(scene, entries, { enabled: true });
        for (const cid of expScene.matchedCharacterIds || []) {
            const c = lookup(cid) || charById.get(String(cid));
            if (c) addChar(c);
        }
        scene = String(expScene.text || scene);
    }

    // Layer 4: substitute referents computed on the final character set.
    const referents = buildCharacterReferentMap(ordered);
    const phTokens = [...placeholders.keys()].sort((a, b) => b.length - a.length);
    for (const tok of phTokens) {
        const c = placeholders.get(tok);
        const ref = referents.get(String(c.id || c.name)) || `the ${characterGenderNoun(c)}`;
        scene = scene.split(tok).join(ref);
    }
    if (hasProtagonist) scene = scene.split('__CPSP__').join('the person');
    // 去重：同一 referent 若紧邻重复出现（如 "the woman and the woman"），保留一次。
    scene = scene.replace(/\b(the (?:[a-z-]+-haired )?(?:woman|man|person))(?:\s*(?:,|and|with)\s*\1\b)+/gi, '$1');

    return { ordered, scene, charById, lookup, namePatterns, referents };
}

/**
 * Methods mixed onto PromptStudioApp.prototype for Chat Natural Inline Illustrations.
 */
export const chatIllustrationMethods = {
    initChatIllustrationHost() {
        if (this._chatIllustBound) return;
        this._chatIllustBound = true;
        this._chatIllustRunning = new Set();
        this._chatIllustBlobUrls = new Map();

        const ctx = getSTContext();
        const eventTypes = ctx?.eventTypes || ctx?.event_types;
        if (!ctx?.eventSource || !eventTypes) return;

        const onChatChanged = () => {
            if (!getChatIllustrationSettings().enabled) return;
            setTimeout(() => this.remountAllChatIllustrations(), 150);
        };
        const onRendered = (mesId) => {
            if (!getChatIllustrationSettings().enabled) return;
            this.decorateChatMessage(mesId);
            this.renderChatMessageIllustrations(mesId);
        };
        const onReceived = (mesId, source) => {
            const cfg = getChatIllustrationSettings();
            if (!cfg.enabled) return;
            // R7.1b A1: ignore extension-originated events (own illustration injection recursion)
            if (String(source || '').toLowerCase() === 'extension') return;
            const ctxNow = getSTContext();
            const msg = ctxNow?.chat?.[Number(mesId)];
            const elig = isEligibleStoryMessage(msg, { manual: false });
            if (!elig.ok) return;
            this.decorateChatMessage(mesId);
            if (cfg.triggerMode === 'auto') {
                this.triggerChatIllustrationForMessage(mesId, { auto: true }).catch(() => {});
            }
        };

        this._chatIllustListeners = [
            [eventTypes.CHAT_CHANGED || 'chat_id_changed', onChatChanged],
            [eventTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', onRendered],
            [eventTypes.MESSAGE_RECEIVED || 'message_received', onReceived],
        ];
        for (const [evt, fn] of this._chatIllustListeners) {
            ctx.eventSource.on(evt, fn);
        }

        if (getChatIllustrationSettings().enabled) {
            setTimeout(() => this.remountAllChatIllustrations(), 200);
        }
    },

    destroyChatIllustrationHost() {
        const ctx = getSTContext();
        if (ctx?.eventSource && Array.isArray(this._chatIllustListeners)) {
            for (const [evt, fn] of this._chatIllustListeners) {
                try {
                    ctx.eventSource.removeListener?.(evt, fn);
                    ctx.eventSource.off?.(evt, fn);
                } catch {
                    // ignore
                }
            }
        }
        this._chatIllustListeners = [];
        this._chatIllustBound = false;
        this.clearAllChatIllustrationDom();
    },

    clearAllChatIllustrationDom() {
        document.querySelectorAll('.cps-chat-illust-wrap, .cps-chat-illust-trigger, .cps-chat-comic-wrap, .cps-chat-comic-trigger, .cps-comic-quick-menu').forEach((el) => el.remove());
        if (this._chatIllustBlobUrls) {
            for (const url of this._chatIllustBlobUrls.values()) {
                try { URL.revokeObjectURL(url); } catch { /* ignore */ }
            }
            this._chatIllustBlobUrls.clear();
        }
    },

    updateChatIllustHeaderToggle() {
        const btn = this.root?.querySelector('#cps-chat-illust-toggle');
        if (!btn) return;
        const enabled = getChatIllustrationSettings().enabled;
        btn.classList.toggle('is-active', enabled);
        btn.classList.toggle('is-on', enabled);
        btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        btn.setAttribute('aria-label', enabled ? '聊天自然插图：已开启' : '聊天自然插图：已关闭');
        btn.title = enabled ? '聊天自然插图：已开启（点击快速关闭）' : '聊天自然插图：已关闭（点击快速开启）';
        const icon = btn.querySelector('.cps-ci-icon');
        if (icon) icon.className = `fa-solid ${enabled ? 'fa-paintbrush' : 'fa-paintbrush'} cps-ci-icon`;
    },

    toggleChatIllustMaster() {
        const current = getChatIllustrationSettings().enabled;
        const next = saveChatIllustrationSettings({ enabled: !current });
        this.updateChatIllustHeaderToggle();
        if (next.enabled) {
            this.remountAllChatIllustrations();
            toast('已开启聊天自然插图。', 'success');
        } else {
            this.clearAllChatIllustrationDom();
            toast('已关闭聊天自然插图（静默模式）。', 'info');
        }
        if (this.uiState?.().activeTab === 'settings') this.renderSettings?.();
    },

    findChatMessageEl(mesId) {
        return document.querySelector(`.mes[mesid="${Number(mesId)}"]`);
    },

    decorateChatMessage(mesId) {
        if (!getChatIllustrationSettings().enabled) return;
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || msg.is_user) return;
        const el = this.findChatMessageEl(mesId);
        if (!el) return;
        const extraBtns = el.querySelector('.extraMesButtons') || el.querySelector('.mes_buttons');
        if (!extraBtns || extraBtns.querySelector('.cps-chat-illust-trigger')) return;
        const btn = document.createElement('div');
        btn.className = 'mes_button fa-solid fa-paintbrush cps-chat-illust-trigger';
        btn.title = '生成本楼自然插图（Comfy Prompt Studio）';
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.openChatIllustQuickMenu(Number(mesId), btn);
        });
        btn.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                this.openChatIllustQuickMenu(Number(mesId), btn);
            }
        });
        extraBtns.prepend(btn);
        this.decorateChatComicTrigger?.(Number(mesId), extraBtns);
    },

    openChatIllustQuickMenu(mesId, anchorEl) {
        document.querySelectorAll('.cps-comic-quick-menu').forEach((n) => n.remove());
        const menu = document.createElement('div');
        menu.className = 'cps-comic-quick-menu cps-illust-quick-menu';
        menu.innerHTML = `
            <button type="button" data-illust-quick="1">🖌️ 出 1 张插图</button>
            <button type="button" data-illust-quick="3">🖌️ 一批出 3 张（1 次分镜）</button>
            <button type="button" data-illust-quick="comic4">🎬 出 4 格漫画</button>
            <button type="button" data-illust-quick="comic6">🎬 出 6 格漫画</button>`;
        const rect = anchorEl?.getBoundingClientRect?.() || { left: 60, bottom: 80 };
        menu.style.position = 'fixed';
        menu.style.zIndex = '100060';
        menu.style.left = `${Math.max(8, Math.min(window.innerWidth - 230, rect.left - 60))}px`;
        menu.style.top = `${Math.max(8, rect.top + (rect.height || 24) + 6)}px`;
        const closeMenu = () => menu.remove();
        menu.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const q = ev.target.closest('[data-illust-quick]');
            if (!q) return;
            const val = q.dataset.illustQuick;
            closeMenu();
            if (val === 'comic4' || val === 'comic6') {
                this.triggerComicForMessage?.(Number(mesId), { panelCount: val === 'comic6' ? 6 : 4 })
                    .catch((e) => this.reportError?.(e, '生成剧情漫画失败'));
            } else {
                this.triggerChatIllustrationForMessage(Number(mesId), { forceCount: val === '3' ? 3 : 1, manual: true })
                    .catch((e) => this.reportError?.(e, '生成正文插图失败'));
            }
        });
        document.body.appendChild(menu);
        setTimeout(() => {
            const off = (ev) => {
                if (!menu.contains(ev.target)) {
                    closeMenu();
                    document.removeEventListener('pointerdown', off, true);
                }
            };
            document.addEventListener('pointerdown', off, true);
        }, 0);
    },

    remountAllChatIllustrations() {
        if (!getChatIllustrationSettings().enabled) return;
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        for (let i = 0; i < chat.length; i += 1) {
            if (!chat[i] || chat[i].is_user) continue;
            this.decorateChatMessage(i);
            if (Array.isArray(chat[i]?.extra?.cpsImages) && chat[i].extra.cpsImages.length) {
                this.renderChatMessageIllustrations(i);
            }
            if (Array.isArray(chat[i]?.extra?.cpsComics) && chat[i].extra.cpsComics.length) {
                this.renderChatMessageComics?.(i);
            }
        }
    },

    shouldDefaultCollapseMessage(mesId, totalMessages) {
        const policy = getChatIllustrationSettings().collapsePolicy;
        if (policy === 'all_open') return false;
        if (policy === 'all_collapsed') return true;
        // latest2: keep the newest 2 AI messages expanded
        return Number(mesId) < Math.max(0, totalMessages - 2);
    },

    async resolveChatImageSrc(entry) {
        if (!entry) return '';
        if (entry.stUrl) return entry.stUrl;
        if (entry.dataUrl) return entry.dataUrl;
        if (entry.historyId) {
            const cached = this._chatIllustBlobUrls?.get(entry.historyId);
            if (cached) return cached;
            const rec = await getHistoryById(entry.historyId).catch(() => null);
            const blob = rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob;
            if (blob) {
                const url = URL.createObjectURL(blob);
                this._chatIllustBlobUrls?.set(entry.historyId, url);
                return url;
            }
        }
        return '';
    },

    async renderChatMessageIllustrations(mesId) {
        const cfg = getChatIllustrationSettings();
        if (!cfg.enabled) return;
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        const el = this.findChatMessageEl(mesId);
        if (!msg || !el) return;
        const mesText = el.querySelector('.mes_text');
        if (!mesText) return;

        el.querySelectorAll('.cps-chat-illust-wrap').forEach((node) => node.remove());
        this.renderChatMessageComics?.(Number(mesId));
        const images = Array.isArray(msg.extra?.cpsImages) ? msg.extra.cpsImages : [];
        if (!images.length) return;

        const collapsed = msg.extra?.cpsCollapsed !== undefined
            ? Boolean(msg.extra.cpsCollapsed)
            : this.shouldDefaultCollapseMessage(mesId, ctx.chat.length);

        const resolvedItems = [];
        for (const img of images) {
            const url = img.loading ? '' : await this.resolveChatImageSrc(img);
            resolvedItems.push({ ...img, url });
        }

        const buildCardHtml = (img, idx) => {
            if (img.loading) {
                return `
                    <div class="cps-chat-illust-card is-loading" data-illust-id="${htmlValue(img.id)}">
                        <div class="cps-chat-illust-skeleton"><i class="fa-solid fa-spinner fa-spin"></i><span>正在绘制：${htmlValue(img.title || '场景插画')}</span></div>
                        <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" title="取消/移除">×</button>
                    </div>`;
            }
            return `
                <div class="cps-chat-illust-card" data-cps-img-action data-illust-index="${idx}" data-illust-id="${htmlValue(img.id)}" data-history-id="${htmlValue(img.historyId || '')}">
                    ${img.url ? `<img src="${htmlValue(img.url)}" alt="${htmlValue(img.title || '场景插画')}" loading="lazy">` : `<div class="cps-chat-illust-skeleton">图片缓存已清理</div>`}
                    <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" data-history-id="${htmlValue(img.historyId || '')}" title="删除插画">×</button>
                    ${img.title ? `<span class="cps-chat-illust-cap">${htmlValue(img.title)}</span>` : ''}
                </div>`;
        };

        const createContainer = (listHtml, count) => {
            const wrap = document.createElement('div');
            wrap.className = `cps-chat-illust-wrap ${collapsed ? 'is-collapsed' : ''}`;
            wrap.dataset.mesId = String(mesId);
            wrap.innerHTML = `
                <div class="cps-chat-illust-head">
                    <button type="button" class="cps-chat-illust-collapse" data-ci-toggle>
                        <span>🖼️ 场景插画 (${count})</span>
                        <span class="cps-meta">${collapsed ? '展开 ▾' : '收起 ▴'}</span>
                    </button>
                    <button type="button" class="cps-chat-illust-add" data-ci-add title="再补画 1 张插图"><i class="fa-solid fa-plus"></i></button>
                </div>
                <div class="cps-chat-illust-grid" ${collapsed ? 'hidden' : ''}>${listHtml}</div>`;

            wrap.querySelector('[data-ci-toggle]')?.addEventListener('click', () => {
                msg.extra = msg.extra || {};
                msg.extra.cpsCollapsed = !collapsed;
                ctx.saveChatDebounced?.();
                this.renderChatMessageIllustrations(mesId);
            });
            wrap.querySelector('[data-ci-add]')?.addEventListener('click', () => {
                this.triggerChatIllustrationForMessage(Number(mesId), { forceCount: 1, append: true, manual: true });
            });

            bindUnifiedImageGestures(wrap, {
                onClick: (card) => {
                    const idx = Number(card.dataset.illustIndex) || 0;
                    const lightboxList = resolvedItems.filter((x) => !x.loading && x.url).map((x) => ({
                        ...x,
                        mesId: Number(mesId),
                    }));
                    openUnifiedLightbox(lightboxList, idx, {
                        onOpenDrawer: (item) => this.openQuickImageEditDrawer(item, {
                            onRegenerated: (res, info) => this.onChatIllustrationRegenerated(Number(mesId), item, res, info),
                        }),
                        onSetCover: (item, kind) => this.setImageAsCoverFlow(item, kind),
                    });
                },
                onLongPress: (card) => {
                    const id = card.dataset.illustId;
                    const item = resolvedItems.find((x) => x.id === id);
                    if (!item || item.loading) return;
                    this.openQuickImageEditDrawer({ ...item, mesId: Number(mesId) }, {
                        onRegenerated: (res, info) => this.onChatIllustrationRegenerated(Number(mesId), item, res, info),
                    });
                },
                onDelete: (cardEl, _ev, delBtn) => {
                    const id = delBtn?.dataset?.illustId || cardEl?.dataset?.illustId || '';
                    const historyId = delBtn?.dataset?.historyId || cardEl?.dataset?.historyId || '';
                    this.instantDeleteImageFlow({
                        historyId,
                        chatMesId: Number(mesId),
                        chatImageId: id,
                        onAfterDelete: () => this.renderChatMessageIllustrations(mesId),
                        onAfterUndo: () => this.renderChatMessageIllustrations(mesId),
                    });
                },
            });
            return wrap;
        };

        if (cfg.layoutMode === 'inline') {
            const paragraphs = Array.from(mesText.querySelectorAll('p'));
            if (paragraphs.length > 0 && resolvedItems.length > 0) {
                const grouped = new Map();
                resolvedItems.forEach((item, idx) => {
                    const pIdx = Math.min(paragraphs.length - 1, Math.max(0, Number(item.anchorParagraph) || 0));
                    if (!grouped.has(pIdx)) grouped.set(pIdx, []);
                    grouped.get(pIdx).push({ item, idx });
                });
                for (const [pIdx, group] of grouped.entries()) {
                    const html = group.map(({ item, idx }) => buildCardHtml(item, idx)).join('');
                    const wrap = createContainer(html, group.length);
                    paragraphs[pIdx].insertAdjacentElement('afterend', wrap);
                }
                return;
            }
        }

        const allHtml = resolvedItems.map((img, idx) => buildCardHtml(img, idx)).join('');
        mesText.insertAdjacentElement('afterend', createContainer(allHtml, resolvedItems.length));
    },

    async onChatIllustrationRegenerated(mesId, oldItem, res, { replaceInPlace = true, prompt = '', rawPrompt = '' } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[mesId];
        if (!msg) return;
        msg.extra = msg.extra || {};
        msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
        const newEntry = {
            id: replaceInPlace ? oldItem.id : makeId('ci'),
            historyId: res?.historyId || res?.record?.id || '',
            title: oldItem.title || '场景插画',
            anchorParagraph: oldItem.anchorParagraph ?? 0,
            positive: prompt || res?.positive || oldItem.positive || '',
            rawPrompt: rawPrompt || oldItem.rawPrompt || oldItem.positive || '',
            seed: res?.seed ?? -1,
            characterIds: res?.characterIds || oldItem.characterIds || [],
            outfitIds: res?.outfitIds || oldItem.outfitIds || [],
            profileId: res?.profileId || res?.record?.profileId || oldItem.profileId || '',
            createdAt: Date.now(),
        };
        if (replaceInPlace) {
            const idx = msg.extra.cpsImages.findIndex((x) => x.id === oldItem.id);
            if (idx >= 0) msg.extra.cpsImages[idx] = newEntry;
            else msg.extra.cpsImages.push(newEntry);
        } else {
            msg.extra.cpsImages.push(newEntry);
        }
        ctx.saveChatDebounced?.();
        this.renderChatMessageIllustrations(mesId);
    },

    async runStoryboardForMessage(mesId, { forceCount = 0 } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || !String(msg.mes || '').trim()) {
            throw new Error('目标楼层没有正文内容。');
        }
        const cleanText = sanitizeStoryMessageForStoryboard(msg.mes);
        if (!cleanText) {
            return { raw: '', items: [], dropped: 0, cleanText: '' };
        }
        const cfg = getChatIllustrationSettings();
        const count = forceCount > 0 ? forceCount : resolveIllustrationCount(cfg, cleanText);
        const style = this.directorStyle?.() || 'moss';
        let merged = { characters: this.characters || [], outfits: this.outfits || [] };
        try {
            merged = await collectMergedStoryCharactersAndOutfits({
                characters: this.characters || [],
                outfits: this.outfits || [],
                currentCardKey: this.currentStCardKey?.() || '',
            });
        } catch {
            // TavernDB unavailable → simply use the local Comfy library.
        }
        const chars = merged.characters || [];
        const outfits = merged.outfits || [];
        const charLabel = (c) => {
            const parts = [c.id, c.name, c.gender || '', `aliases: ${(c.aliases || [c.name]).join('/')}`];
            if (c.currentOutfitHint) parts.push(`outfit: ${c.currentOutfitHint}`);
            return parts.join(' | ');
        };
        const charIndex = chars.length ? chars.map(charLabel).join('\n') : '(empty)';
        const outfitIndex = outfits.length
            ? outfits.map((o) => `${o.id} | ${o.name} | ${o.category || 'other'}`).join('\n')
            : '(empty)';
        const { excerpt } = getRecentChatExcerpt(4);
        const vars = {
            count,
            style: style.toUpperCase(),
            style_hint: resolveActiveStyleHint(this),
            characters: charIndex,
            outfits: outfitIndex,
            message: formatIndexedParagraphs(cleanText),
            recent_chat: excerpt || '(none)',
        };
        const customPrompts = getSettings?.()?.customPrompts || {};
        const sysBase = String(customPrompts['chatIllustration:system'] || '').trim()
            || COMFY_PROMPT_DEFAULTS['chatIllustration:system']
            || cfg.systemPrompt
            || DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT;
        const userBase = String(customPrompts['chatIllustration:user'] || '').trim()
            || COMFY_PROMPT_DEFAULTS['chatIllustration:user']
            || cfg.userPrompt
            || DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT;
        const systemPrompt = renderStoryboardTemplate(sysBase, vars);
        let userPrompt = renderStoryboardTemplate(userBase, vars);
        if (cfg.referenceSelectedPlays) {
            const playHint = buildSelectedPlayPromptHint();
            if (playHint) userPrompt = `${userPrompt}\n\n${playHint}`;
        }
        let routeMax = 0;
        try {
            const route = resolveFeatureAiRoute('chatIllustration');
            routeMax = Number(route?.config?.maxTokens) || 0;
        } catch { routeMax = 0; }

        const raw = await requestAiCompletion({
            systemPrompt,
            userPrompt,
            temperature: 0.4,
            maxTokens: Math.max(4096, routeMax || 4096),
            taskName: '正文自然插图分镜',
            featureKey: 'chatIllustration',
            hooks: this.aiHooks?.(),
        });
        const parsedItems = parseStoryboardResponse(raw, count);
        const items = parsedItems.filter((item) => validateStoryboardScenePrompt(item).ok);
        if (!items.length) {
            return { raw, items: [], dropped: parsedItems.length, cleanText };
        }
        const assembled = items.map((item) => {
            const built = assembleStoryboardItemPrompt(item, {
                characters: chars,
                outfits,
                customKeywords: getCustomKeywords(),
                currentCardKey: this.currentStCardKey?.() || '',
                style,
                soloLock: Boolean(this.uiState?.().directorSoloLock),
                contextText: msg.mes,
            });
            return {
                item,
                ...built,
                rawPrompt: buildRawPromptFromItem(item, chars, outfits),
                sourceCharacters: chars,
                sourceOutfits: outfits,
            };
        });
        return { raw, items: assembled, dropped: parsedItems.length - items.length, cleanText };
    },

    async triggerChatIllustrationForMessage(mesId, { forceCount = 0, append = false, manual = false, auto = false } = {}) {
        const key = String(mesId);
        if (this._chatIllustRunning?.has(key)) return;
        this._chatIllustRunning?.add(key);
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg) {
            this._chatIllustRunning?.delete(key);
            return;
        }
        const manualMode = Boolean(manual || append || forceCount > 0);
        const elig = isEligibleStoryMessage(msg, { manual: manualMode });
        if (!elig.ok) {
            this._chatIllustRunning?.delete(key);
            if (manualMode) toast('当前楼层不是有效剧情正文，已取消生图。', 'warning');
            return;
        }
        const swipeId = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        if (auto && !manualMode) {
            const alreadyDone = msg.extra?.cpsAutoDoneSwipe === swipeId
                || (Array.isArray(msg.extra?.cpsImages) && msg.extra.cpsImages.some((x) => x && Number(x.swipeId) === swipeId));
            if (alreadyDone) {
                this._chatIllustRunning?.delete(key);
                return;
            }
            msg.extra = msg.extra || {};
            msg.extra.cpsAutoDoneSwipe = swipeId;
            ctx.saveChatDebounced?.();
        }
        const rollbackAutoDone = () => {
            if (!(auto && !manualMode)) return;
            if (!msg.extra || msg.extra.cpsAutoDoneSwipe !== swipeId) return;
            const generated = Array.isArray(msg.extra.cpsImages)
                && msg.extra.cpsImages.some((x) => x && !x.loading && (x.historyId || x.seed >= 0));
            if (generated) return;
            delete msg.extra.cpsAutoDoneSwipe;
            ctx.saveChatDebounced?.();
        };
        try {
            if (!this.characters?.length && !this.outfits?.length) {
                await this.reloadWardrobeData?.().catch(() => {});
            }
            const { items } = await this.withBusy('规划正文插图分镜', () => this.runStoryboardForMessage(mesId, { forceCount }));
            if (!Array.isArray(items) || !items.length) {
                if (manualMode) toast('本楼未检测到可绘制的有效剧情画面（或分镜被上游拦截），已跳过生图。', 'info');
                return;
            }
            const cfg = getChatIllustrationSettings();

            // Optional: auto-add brand-new characters returned by storyboard
            if (cfg.autoAddNewChar) {
                for (const entry of items) {
                    for (const nc of entry.item.newCharacters || []) {
                        if (!nc?.name || (!nc?.appearance && !nc?.body)) continue;
                        const exists = (this.characters || []).some((c) => c.name.toLowerCase() === String(nc.name).trim().toLowerCase());
                        if (!exists) {
                            const activeCard = this.activeStCard || {};
                            await saveCharacter(normalizeCharacter({
                                name: nc.name,
                                aliases: enforceBilingualAliases([], nc.name),
                                gender: nc.gender || 'other',
                                appearance: nc.appearance || '',
                                body: String(nc.body || '').trim(),
                                style: this.directorStyle?.() || 'moss',
                                sourceType: 'story',
                                boundCardKey: this.currentStCardKey?.() || '',
                                boundCardName: activeCard.cardName || activeCard.name || '',
                            })).catch(() => {});
                        }
                    }
                }
                await this.reloadWardrobeData?.().catch(() => {});
            }

            msg.extra = msg.extra || {};
            if (!append || !Array.isArray(msg.extra.cpsImages)) {
                msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
            }

            // Insert progressive skeleton placeholders first
            const placeholders = items.map((entry) => {
                const ph = {
                    id: makeId('ci'),
                    loading: true,
                    title: entry.item.title || '场景插画',
                    anchorParagraph: entry.item.anchorParagraph ?? 0,
                    positive: entry.prompt,
                    rawPrompt: entry.rawPrompt || '',
                    characterIds: entry.characterIds,
                    outfitIds: entry.outfitIds,
                    swipeId,
                    createdAt: Date.now(),
                };
                msg.extra.cpsImages.push(ph);
                return { ph, entry };
            });
            this.renderChatMessageIllustrations(mesId);

            // Generate each image progressively via existing ComfyUI queue
            const taskProfileId = resolveProfileIdForTask('chatIllustration');
            for (const { ph, entry } of placeholders) {
                if (!msg.extra.cpsImages.some((x) => x.id === ph.id)) continue; // cancelled by user
                try {
                    await this.generate?.({
                        overridePositive: entry.prompt,
                        rawPrompt: entry.rawPrompt || '',
                        overrideProfileId: taskProfileId || undefined,
                        disableDynamicState: true,
                        source: 'chat-illustration',
                        taskType: 'chatIllustration',
                        characterIds: entry.characterIds,
                        outfitIds: entry.outfitIds,
                        silentPreview: true,
                        silentExternal: true,
                        returnResult: true,
                        onSuccess: (res) => {
                            const target = msg.extra.cpsImages.find((x) => x.id === ph.id);
                            if (!target) return;
                            target.loading = false;
                            target.historyId = res?.historyId || res?.record?.id || '';
                            target.seed = res?.seed ?? -1;
                            target.profileId = res?.profileId || res?.record?.profileId || taskProfileId || '';
                            target.rawPrompt = entry.rawPrompt || target.rawPrompt || '';
                            target.width = res?.width || res?.record?.gen?.width || 0;
                            target.height = res?.height || res?.record?.gen?.height || 0;
                            ctx.saveChatDebounced?.();
                            this.renderChatMessageIllustrations(mesId);
                        },
                    });
                } catch (err) {
                    const idx = msg.extra.cpsImages.findIndex((x) => x.id === ph.id);
                    if (idx >= 0) msg.extra.cpsImages.splice(idx, 1);
                    rollbackAutoDone();
                    this.renderChatMessageIllustrations(mesId);
                    this.reportError?.(err, '生成正文插图失败');
                }
            }
        } catch (error) {
            rollbackAutoDone();
            this.reportError?.(error, '规划正文插图失败');
        } finally {
            this._chatIllustRunning?.delete(key);
        }
    },

    async dryRunLatestMessageStoryboard() {
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        let targetIdx = -1;
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            if (chat[i] && !chat[i].is_user && String(chat[i].mes || '').trim()) {
                targetIdx = i;
                break;
            }
        }
        if (targetIdx < 0) {
            toast('当前聊天中没有可用的 AI 回复楼层。', 'warning');
            return;
        }
        try {
            const { raw, items } = await this.withBusy('试跑最新楼层分镜', () => this.runStoryboardForMessage(targetIdx));
            const previewHtml = items.map((entry, i) => `
                <div class="cps-dryrun-item">
                    <b>#${i + 1} ${htmlValue(entry.item.title)} · 锚定段落 P${entry.item.anchorParagraph}</b>
                    <div class="cps-meta">命中角色：${entry.characterIds.length ? htmlValue(entry.characterIds.map((id) => this.activeCharacter?.(id)?.name || id).join(', ')) : '无'}</div>
                    <textarea class="cps-code-editor" rows="3" readonly>${htmlValue(entry.prompt)}</textarea>
                </div>`).join('');
            openModal({
                title: `分镜试跑预览（楼层 #${targetIdx}，未提交 ComfyUI）`,
                subtitle: `共规划 ${items.length} 张插图；下方展示本地展开后的最终组装提示词与原始 JSON。`,
                wide: true,
                body: `
                    <div class="cps-dryrun-list">${previewHtml}</div>
                    <div class="cps-field" style="margin-top:10px">
                        <label>AI 原始分镜 JSON</label>
                        <textarea class="cps-code-editor" rows="5" readonly>${htmlValue(raw)}</textarea>
                    </div>`,
            });
        } catch (error) {
            this.reportError?.(error, '试跑分镜失败');
        }
    },

    chatIllustrationSettingsSectionHtml() {
        const cfg = getChatIllustrationSettings();
        const varChips = CHAT_ILLUST_TEMPLATE_VARS.map((v) => `<button type="button" class="cps-token-chip" data-action="ci-insert-var" data-var="${htmlValue(v.token)}" title="点击插入变量">${htmlValue(v.token)} <b>${htmlValue(v.label)}</b></button>`).join('');
        return this.settingsSection('chat-illustration', '聊天自然插图与多宫格漫画', '在酒馆 AI 回复中自然嵌入插图与多宫格剧情漫画；关闭时零 DOM 改动、零 AI 请求；绝不污染 chat.mes 上下文。', `
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-ci-enabled" data-ci-bind="enabled" ${cfg.enabled ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>启用聊天自然插图</b>
                    <span class="cps-meta">也可在工作台顶栏点击快捷开关灯随时启停。</span>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-trigger">触发时机</label>
                    <select id="cps-ci-trigger" class="cps-input cps-select" data-ci-bind="triggerMode">
                        <option value="manual" ${cfg.triggerMode === 'manual' ? 'selected' : ''}>手动点击楼层画笔图标</option>
                        <option value="auto" ${cfg.triggerMode === 'auto' ? 'selected' : ''}>AI 回复完成后自动生成</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-layout">排版位置</label>
                    <select id="cps-ci-layout" class="cps-input cps-select" data-ci-bind="layoutMode">
                        <option value="inline" ${cfg.layoutMode === 'inline' ? 'selected' : ''}>段落间自然插入（默认）</option>
                        <option value="gallery" ${cfg.layoutMode === 'gallery' ? 'selected' : ''}>消息末尾画廊</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-collapse">默认折叠策略</label>
                    <select id="cps-ci-collapse" class="cps-input cps-select" data-ci-bind="collapsePolicy">
                        <option value="latest2" ${cfg.collapsePolicy === 'latest2' ? 'selected' : ''}>仅展开最新 1~2 楼（默认）</option>
                        <option value="all_open" ${cfg.collapsePolicy === 'all_open' ? 'selected' : ''}>全部展开</option>
                        <option value="all_collapsed" ${cfg.collapsePolicy === 'all_collapsed' ? 'selected' : ''}>全部默认折叠</option>
                    </select>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-count-mode">单楼生图数量</label>
                    <select id="cps-ci-count-mode" class="cps-input cps-select" data-ci-bind="countMode">
                        <option value="1" ${cfg.countMode === '1' ? 'selected' : ''}>1 张</option>
                        <option value="2" ${cfg.countMode === '2' ? 'selected' : ''}>2 张</option>
                        <option value="3" ${cfg.countMode === '3' ? 'selected' : ''}>3 张</option>
                        <option value="custom" ${cfg.countMode === 'custom' ? 'selected' : ''}>自定义 (1~4)</option>
                        <option value="smart" ${cfg.countMode === 'smart' ? 'selected' : ''}>智能按段数决定 (1~N)</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-custom-count">自定义/智能上限 (1~4)</label>
                    <input id="cps-ci-custom-count" class="cps-input" type="number" min="1" max="4" step="1" data-ci-bind="${cfg.countMode === 'smart' ? 'smartMaxCount' : 'customCount'}" value="${htmlValue(cfg.countMode === 'smart' ? cfg.smartMaxCount : cfg.customCount)}">
                </div>
                <div class="cps-field cps-field-note">
                    <label>新角色自动入库</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoAddNewChar" ${cfg.autoAddNewChar ? 'checked' : ''}><span>识别到库外全新角色时自动入库</span></label>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-comic-count">漫画默认格数</label>
                    <select id="cps-ci-comic-count" class="cps-input cps-select" data-ci-bind="comicPanelCount">
                        <option value="4" ${Number(cfg.comicPanelCount) !== 6 ? 'selected' : ''}>4 格漫画（默认）</option>
                        <option value="6" ${Number(cfg.comicPanelCount) === 6 ? 'selected' : ''}>6 格漫画</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-comic-layout">漫画默认版式</label>
                    <select id="cps-ci-comic-layout" class="cps-input cps-select" data-ci-bind="comicLayout">
                        <option value="grid-2x2" ${cfg.comicLayout === 'grid-2x2' ? 'selected' : ''}>四宫格 grid-2x2</option>
                        <option value="grid-2x3" ${cfg.comicLayout === 'grid-2x3' ? 'selected' : ''}>六宫格 grid-2x3</option>
                        <option value="manga-page" ${cfg.comicLayout === 'manga-page' ? 'selected' : ''}>日漫不规则分镜页 manga-page</option>
                        <option value="webtoon-strip" ${cfg.comicLayout === 'webtoon-strip' ? 'selected' : ''}>竖向条漫 webtoon-strip</option>
                    </select>
                </div>
                <div class="cps-field">
                    <label for="cps-ci-comic-mode">漫画默认渲染模式</label>
                    <select id="cps-ci-comic-mode" class="cps-input cps-select" data-ci-bind="comicRenderMode">
                        <option value="panels" ${cfg.comicRenderMode !== 'single' ? 'selected' : ''}>模式 A：逐格高清分镜 + Canvas 合成（默认）</option>
                        <option value="single" ${cfg.comicRenderMode === 'single' ? 'selected' : ''}>模式 B：单图极速四宫格 + Canvas 气泡叠加</option>
                    </select>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-comic-filter">漫画画风滤镜</label>
                    <select id="cps-ci-comic-filter" class="cps-input cps-select" data-ci-bind="comicFilter">
                        <option value="color" ${cfg.comicFilter === 'color' ? 'selected' : ''}>彩漫</option>
                        <option value="manga" ${cfg.comicFilter === 'manga' ? 'selected' : ''}>黑白日漫网点</option>
                        <option value="film" ${cfg.comicFilter === 'film' ? 'selected' : ''}>胶片四格</option>
                    </select>
                </div>
                <div class="cps-field cps-field-note">
                    <label>中文对白气泡</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="comicShowBubbles" ${cfg.comicShowBubbles !== false ? 'checked' : ''}><span>漫画页显示中文对白气泡与拟声词</span></label>
                </div>
                <div class="cps-field cps-field-note">
                    <label>状态栏玩法库协同</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="referenceSelectedPlays" ${cfg.referenceSelectedPlays ? 'checked' : ''}><span>参考状态栏当前已选玩法构图（仅当正文实际描写对应情节时采用，默认关闭）</span></label>
                </div>
            </div>
            <div class="cps-field">
                <label>可用变量（点击复制到剪贴板）</label>
                <div class="cps-token-bar">${varChips}</div>
            </div>
            <div class="cps-field">
                <label for="cps-ci-sys">分镜 System 提示词</label>
                <textarea id="cps-ci-sys" class="cps-input cps-textarea-sm" rows="4" data-ci-bind="systemPrompt">${htmlValue(cfg.systemPrompt)}</textarea>
            </div>
            <div class="cps-field">
                <label for="cps-ci-user">分镜 User 提示词</label>
                <textarea id="cps-ci-user" class="cps-input cps-textarea-sm" rows="4" data-ci-bind="userPrompt">${htmlValue(cfg.userPrompt)}</textarea>
            </div>
            <div class="cps-form-actions cps-form-actions-left">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="ci-dry-run"><i class="fa-solid fa-flask"></i>拿最新消息试跑分镜</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="ci-reset-prompts"><i class="fa-solid fa-rotate-left"></i>恢复内置默认</button>
            </div>
        `);
    },

    resetChatIllustrationPrompts() {
        saveChatIllustrationSettings({
            systemPrompt: DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
            userPrompt: DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
        });
        this.renderSettings?.();
        toast('已恢复聊天自然插图内置默认分镜提示词。', 'success');
    },
};
