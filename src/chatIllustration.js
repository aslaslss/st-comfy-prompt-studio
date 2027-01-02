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
import { partitionComicPages, getComicArtStyle, resolveComicArtStyle, listComicArtStyles, PANEL_ASPECTS } from './comicComposer.js';
import { buildSelectedPlayPromptHint, matchPlayLibraryByText, getSelectedStatusbarPlays } from './playLibraryBridge.js';
import { setComfyPrompt, resetComfyPrompt } from './promptHub.js';
import { extractJsonObject } from './extractPrompts.js';
import { composeDirectorPrompt, applySoloShield } from './directorEngine.js';
import { collectAtEntries, expandAtKeywords, enforceBilingualAliases } from './atKeywordEngine.js';
import { normalizeCharacter, outfitPromptText, composeCharacterVisualPrompt, isFaceCloseupPromptText, detectShotFraming } from './wardrobe.js';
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
        // R8 2.1: merge ZH-only skeleton characters (e.g. 19-table 重要角色表 without English columns).
        for (const zc of assets.zhSkeletonCharacters || []) {
            if (!zc || !zc.name) continue;
            const cleanName = String(zc.name).trim();
            if (!cleanName) continue;
            const exists = findByPerson(cleanName);
            const zhApp = String(zc.zhAppearance || zc.summary || '').trim();
            const zhClothing = String(zc.zhClothing || '').trim();
            if (exists) {
                if (!exists.gender && zc.gender) exists.gender = zc.gender;
                if (zhApp && !exists.zhAppearance) exists.zhAppearance = zhApp;
                if (zhClothing && !exists.currentOutfitHint) exists.currentOutfitHint = zhClothing;
                if (exists.hasEnAppearance === undefined) exists.hasEnAppearance = Boolean(String(exists.appearance || '').trim());
                if (!exists.dbSourceTable && zc.sourceTable) exists.dbSourceTable = String(zc.sourceTable);
                if (!exists.appearance && !exists.zhAppearance) exists.zhAppearance = zhApp;
            } else {
                mergedChars.push({
                    id: `db-skel:${slugKey(cleanName)}`,
                    name: cleanName,
                    aliases: [cleanName],
                    gender: zc.gender || '',
                    appearance: '',
                    body: '',
                    hasEnAppearance: false,
                    zhAppearance: zhApp,
                    zhBody: String(zc.nsfwBody || zc.dbZhBody || '').trim(),
                    style: 'moss',
                    sourceType: 'shujuku',
                    sourceKind: 'zh_skeleton',
                    boundCardKey: String(currentCardKey || ''),
                    currentOutfitHint: zhClothing,
                    dbSynced: true,
                    dbSourceTable: String(zc.sourceTable || ''),
                });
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

function findLibraryCharForSubject(subject, characters = []) {
    if (!subject || typeof subject !== 'object') return null;
    const idKey = String(subject.id || '').trim().toLowerCase();
    const nameKey = String(subject.name || '').trim().replace(/^@+/, '').toLowerCase();
    return (characters || []).find((c) => {
        if (!c) return false;
        if (idKey && String(c.id || '').trim().toLowerCase() === idKey) return true;
        if (nameKey && String(c.name || '').trim().replace(/^@+/, '').toLowerCase() === nameKey) return true;
        return Array.isArray(c.aliases) && c.aliases.some((a) => String(a || '').trim().replace(/^@+/, '').toLowerCase() === nameKey);
    }) || null;
}

function pushUniqueMention(mentions, rawName) {
    const s = String(rawName || '').trim();
    if (!s) return;
    const withAt = s.startsWith('@') ? s : `@${s}`;
    if (withAt.length > 1 && !mentions.some((x) => x.toLowerCase() === withAt.toLowerCase())) mentions.push(withAt);
}

function buildStructuredRawFallback(item) {
    const subjects = Array.isArray(item?.subjects) ? item.subjects : [];
    const parts = [String(item?.camera || '').trim()];
    for (const sub of subjects) {
        if (!sub || typeof sub !== 'object') continue;
        parts.push(String(sub.position || '').trim(), String(sub.outfit || '').trim(), String(sub.action || '').trim());
    }
    parts.push(String(item?.environment || '').trim(), String(item?.lightingMood || '').trim());
    return parts.filter(Boolean).join(', ');
}

export function buildRawPromptFromItem(item, characters = [], outfits = []) {
    const charById = new Map((characters || []).map((c) => [String(c.id), c]));
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));
    const mentions = [];
    for (const cid of item?.matchedCharacterIds || []) {
        const c = charById.get(String(cid));
        if (c?.name) pushUniqueMention(mentions, c.name);
    }
    for (const m of item?.characterMentions || []) pushUniqueMention(mentions, m);
    // R8.2: subjects[] carries per-person bindings; surface their library @names in the editable raw prompt too.
    for (const sub of Array.isArray(item?.subjects) ? item.subjects : []) {
        const c = findLibraryCharForSubject(sub, characters);
        if (c?.name) pushUniqueMention(mentions, c.name);
    }
    let outfit = '';
    if (item?.matchedOutfitId) {
        const o = outfitById.get(String(item.matchedOutfitId));
        if (o?.name) outfit = `@${o.name}`;
    }
    if (!outfit && item?.outfitText) outfit = String(item.outfitText).trim();
    let sceneText = String(item?.scenePrompt || '').trim();
    if (!sceneText && Array.isArray(item?.subjects) && item.subjects.length) {
        sceneText = buildStructuredRawFallback(item);
    }
    return [mentions.join(' '), outfit, sceneText].filter(Boolean).join(', ');
}

export function parseComicResponse(raw, { panelCount = 4 } = {}) {
    const fallbackCount = Math.max(1, Math.min(10, Number(panelCount) || 4));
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
        const aspect = ['21:9', '16:9', '3:2', '4:3', '1:1', '3:4', '2:3'].includes(String(p?.aspect || '')) ? String(p.aspect) : '1:1';
        return {
            panelIndex: idx + 1,
            directorNote: String(p?.directorNote || '').trim().slice(0, 80),
            beat: String(p?.beat || ['起', '承', '转', '合'][idx % 4]).trim().slice(0, 4),
            aspect,
            matchedCharacterIds: Array.isArray(p?.matchedCharacterIds) ? p.matchedCharacterIds.map(String).filter(Boolean) : [],
            characterMentions: Array.isArray(p?.characterMentions) ? p.characterMentions.map(String).filter(Boolean) : [],
            matchedOutfitId: String(p?.matchedOutfitId || '').trim(),
            outfitText: String(p?.outfitText || '').trim(),
            scenePrompt: String(p?.scenePrompt || p?.prompt || '').trim(),
            camera: String(p?.camera || '').trim(),
            subjects: Array.isArray(p?.subjects) ? p.subjects : [],
            environment: String(p?.environment || '').trim(),
            lightingMood: String(p?.lightingMood || '').trim(),
            bubbles,
            sfx,
            newCharacters: Array.isArray(p?.newCharacters) ? p.newCharacters : [],
        };
    }).filter((panel) => validateStoryboardScenePrompt(panel).ok)
        .map((panel, idx) => ({ ...panel, panelIndex: idx + 1 }));
    return {
        title: String(parsed.title || '').trim().slice(0, 30),
        layout: String(parsed.layout || '').trim(),
        directorNote: String(parsed.directorNote || '').trim().slice(0, 80),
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
        if (c?.name) pushUniqueMention(mentions, c.name);
    }
    for (const m of panel?.characterMentions || []) pushUniqueMention(mentions, m);
    // R8.2: extract library @names from structured subjects[] as well.
    for (const sub of Array.isArray(panel?.subjects) ? panel.subjects : []) {
        const c = findLibraryCharForSubject(sub, characters);
        if (c?.name) pushUniqueMention(mentions, c.name);
    }
    let outfit = '';
    if (panel?.matchedOutfitId) {
        const o = outfitById.get(String(panel.matchedOutfitId));
        if (o?.name) outfit = `@${o.name}`;
    }
    if (!outfit && panel?.outfitText) outfit = String(panel.outfitText).trim();
    let sceneText = String(panel?.scenePrompt || '').trim();
    if (!sceneText && Array.isArray(panel?.subjects) && panel.subjects.length) {
        sceneText = buildStructuredRawFallback(panel);
    }
    return [mentions.join(' '), outfit, sceneText].filter(Boolean).join(', ');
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
    artStyle = 'profile',
    artStyleResolved = null,
} = {}) {
    const art = artStyleResolved || getComicArtStyle(artStyle);
    const skipAdultBody = art?.skipAdultBody === true || String(artStyle || '') === 'chibi';
    const built = assembleStoryboardItemPrompt(panel, {
        characters,
        outfits,
        customKeywords,
        currentCardKey,
        style,
        soloLock,
        contextText,
        includeBody: skipAdultBody ? false : undefined,
    });
    let prompt = String(built.prompt || '').trim();
    const forbid = 'no text, no speech bubbles, no watermark';
    if (extraForbidText && !prompt.toLowerCase().includes('no text')) {
        prompt = prompt ? `${prompt}, ${forbid}` : forbid;
    }
    const rawSlotPrompt = buildComicRawSlotPrompt(panel, characters, outfits);
    return { prompt, rawSlotPrompt, characterIds: built.characterIds, outfitIds: built.outfitIds, framing: built.framing || 'full' };
}

function buildComicPageCorePrompt(panels = [], {
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
    style = 'moss',
    soloLock = false,
    contextText = '',
    nativeText = false,
    artStyle = 'profile',
    artStyleResolved = null,
    customArtStyles = [],
    styleOverrides = {},
} = {}) {
    const list = Array.isArray(panels) ? panels : [];
    const n = Math.max(1, list.length);
    const art = artStyleResolved || resolveComicArtStyle(artStyle, { customArtStyles, styleOverrides });
    const skipAdultBody = art?.skipAdultBody === true || String(artStyle || '') === 'chibi';
    const entries = collectAtEntries({ characters, outfits, customKeywords, currentCardKey });
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));
    const allChars = new Map();
    // R8.2 pass 1: gather the global unique character pool from BOTH subjects[] and legacy resolver.
    for (const p of list) {
        for (const sub of Array.isArray(p?.subjects) ? p.subjects : []) {
            const c = findLibraryCharForSubject(sub, characters);
            if (c) allChars.set(String(c.id || c.name), c);
        }
        const resolved = resolveStoryItemCharacters(p, characters, entries);
        for (const c of resolved.ordered) allChars.set(String(c.id || c.name), c);
    }
    const globalReferents = buildCharacterReferentMap([...allChars.values()]);
    const stripCjk = (v) => String(v || '').replace(/[\u4e00-\u9fff]+/g, ' ').replace(STYLE_NOISE_RE, ' ').replace(/\s{2,}/g, ' ').trim();
    const expandClean = (raw, { indoor = false, allowRain = false } = {}) => {
        let text = String(raw || '');
        try { text = expandAtKeywords(text, entries, { enabled: true }).text || text; } catch { /* ignore */ }
        return sanitizeStorySceneText(stripCjk(text), { indoor, allowRain });
    };
    const nounForText = (text) => (/female|woman|girl|\bshe\b|女/i.test(String(text || '')) ? 'woman' : /male|man|boy|\bhe\b|男/i.test(String(text || '')) ? 'man' : 'person');
    const shortReferentForSubject = (sub, char) => {
        if (char) {
            const byMap = globalReferents.get(String(char.id || char.name));
            if (byMap) return byMap;
            const noun = characterGenderNoun(char);
            const hair = detectHairAnchor(`${char.appearance || ''} ${char.body || ''}`);
            return `the ${hair ? `${hair}-haired ` : ''}${noun}`;
        }
        const fallback = String(sub?.appearanceFallback || sub?.name || '');
        const noun = nounForText(fallback);
        const hair = detectHairAnchor(fallback);
        return `the ${hair ? `${hair}-haired ` : ''}${noun}`;
    };
    const panelBits = list.map((p, idx) => {
        const subjectsRaw = Array.isArray(p?.subjects) ? p.subjects : [];
        const camera = expandClean(p?.camera || '');
        const envRaw = p?.environment || '';
        const actionsJoined = subjectsRaw.map((s) => String(s?.action || '')).join(' ');
        // R8.4.1: workshop manual prompt edits must win in single/native page rebuilds (expands @角色/@服装 too).
        const manualRawPrompt = p?.manualRawEdited === true ? String(p?.rawSlotPrompt || '').trim() : '';
        const indoor = INDOOR_SCENE_RE.test(`${p?.scenePrompt || ''} ${envRaw} ${camera} ${actionsJoined} ${manualRawPrompt}`);
        const allowRain = RAIN_MENTION_RE.test(String(contextText || ''));
        const environment = expandClean(envRaw, { indoor, allowRain });
        const lightingMood = expandClean(p?.lightingMood || '', { indoor, allowRain });
        let pageOutfit = '';
        if (p?.matchedOutfitId && outfitById.has(p.matchedOutfitId)) pageOutfit = stripCjk(outfitPromptText(outfitById.get(p.matchedOutfitId)));
        else if (p?.outfitText) pageOutfit = expandClean(p.outfitText, { indoor, allowRain });
        const clauses = [];
        if (manualRawPrompt) {
            const manualVisual = expandClean(manualRawPrompt, { indoor, allowRain });
            if (manualVisual) clauses.push(manualVisual);
        } else if (subjectsRaw.length) {
            for (const sub of subjectsRaw) {
                if (!sub || typeof sub !== 'object') continue;
                const role = String(sub.role || 'character').trim() || 'character';
                const char = findLibraryCharForSubject(sub, characters);
                if (role === 'protagonist_foreground' && !char) {
                    const baseDesc = protagonistForegroundPhrase(sub, contextText);
                    const pos = expandClean(sub.position || '', { indoor, allowRain });
                    const act = expandClean(sub.action || '', { indoor, allowRain });
                    let protOutfit = expandClean(sub.outfit || '', { indoor, allowRain });
                    const subFraming = detectShotFraming(`${p?.camera || ''} ${p?.scenePrompt || ''} ${pos}`);
                    if (!protOutfit && shouldDefaultProtagonistOutfit({
                        framing: subFraming,
                        pos,
                        act,
                        scene: `${p?.scenePrompt || ''} ${envRaw} ${contextText || ''}`,
                    })) {
                        protOutfit = PROTAGONIST_DEFAULT_OUTFIT;
                    }
                    const outfitClause = formatSubjectOutfitClause(protOutfit);
                    clauses.push([baseDesc, pos, outfitClause, act].filter(Boolean).join(', '));
                    continue;
                }
                const ref = shortReferentForSubject(sub, char);
                const position = expandClean(sub.position || '', { indoor, allowRain });
                let outfitText = expandClean(sub.outfit || '', { indoor, allowRain });
                if (!outfitText && subjectsRaw.length === 1 && pageOutfit) outfitText = pageOutfit;
                const action = expandClean(sub.action || '', { indoor, allowRain });
                const outfitClause = outfitText ? formatSubjectOutfitClause(outfitText) : '';
                clauses.push([ref, position, outfitClause, action].filter(Boolean).join(', '));
            }
        } else {
            const resolved = resolveStoryItemCharacters(p, characters, entries);
            const scene = sanitizeStorySceneText(stripCjk(resolved.scene), { indoor, allowRain });
            if (scene) clauses.push(scene);
        }
        let textBit = '';
        if (nativeText) {
            const grouped = { speech: [], thought: [], shout: [], narration: [] };
            for (const b of p.bubbles || []) {
                if (!b?.text) continue;
                const style = String(b.style || 'speech').trim().toLowerCase();
                const key = Object.prototype.hasOwnProperty.call(grouped, style) ? style : 'speech';
                const safeBubbleText = String(b.text).replace(/"/g, "'").slice(0, 24);
                grouped[key].push(`"${safeBubbleText}"`);
            }
            const styleBits = [];
            if (grouped.speech.length) styleBits.push(`clean white Chinese speech bubble containing ${grouped.speech.join(' / ')}`);
            if (grouped.thought.length) styleBits.push(`cloud-shaped Chinese thought bubble containing ${grouped.thought.join(' / ')}`);
            if (grouped.shout.length) styleBits.push(`jagged Chinese shout bubble containing ${grouped.shout.join(' / ')}`);
            if (grouped.narration.length) styleBits.push(`clean rectangular Chinese narration caption box containing ${grouped.narration.join(' / ')}`);
            if (styleBits.length) textBit = styleBits.join(', ');
            const sfxText = p.sfx && (p.sfx.text || typeof p.sfx === 'string') ? String(p.sfx.text || p.sfx).trim() : '';
            if (sfxText) textBit += `${textBit ? ', ' : ''}bold colorful comic SFX lettering "${sfxText.slice(0, 10)}"`;
        }
        // R8.2: never repeat full ~80-word appearance per panel; bind concise visual referent + camera/position/outfit/action/environment; no "Setting:" colon header.
        // R8.4.2: pure spatial panel anchor (zero panel numbers / Chinese beat stamps — mode C would otherwise paint them into corners).
        const fields = manualRawPrompt
            ? [...clauses, textBit].filter(Boolean)
            : [camera, ...clauses, environment, lightingMood, textBit].filter(Boolean);
        const slotLabel = n === 1
            ? 'full-page panel'
            : n === 2
                ? ['left panel', 'right panel'][idx]
                : n === 3
                    ? ['top-left panel', 'top-right panel', 'bottom wide panel'][idx]
                    : ['top-left panel', 'top-right panel', 'bottom-left panel', 'bottom-right panel'][idx] || 'next panel';
        return `${slotLabel}: ${fields.join(', ')}`;
    }).filter(Boolean);
    const visuals = [];
    for (const c of allChars.values()) {
        const v = composeCharacterVisualPrompt(c, { includeBody: !skipAdultBody });
        if (v) visuals.push(v);
    }
    // R8.4: unlisted supporting subjects with appearanceFallback (e.g. male supporting role) must also be anchored once globally,
    // otherwise every panel degrades into a faceless "the man" and changes face between panels.
    const fallbackSeen = new Set();
    for (const p of list) {
        for (const sub of Array.isArray(p?.subjects) ? p.subjects : []) {
            if (!sub || typeof sub !== 'object') continue;
            if (String(sub.role || 'character').trim() === 'protagonist_foreground') continue;
            if (findLibraryCharForSubject(sub, characters)) continue;
            const cleanFallback = expandClean(sub.appearanceFallback || '');
            if (!cleanFallback) continue;
            const ref = shortReferentForSubject(sub, null);
            const key = ref.toLowerCase();
            if (fallbackSeen.has(key)) continue;
            fallbackSeen.add(key);
            visuals.push(`${ref}: ${cleanFallback}`);
        }
    }
    const shellLine = String(art?.pageShell || '').trim().replace(/\{n\}/g, String(n));
    const defaultShell = nativeText
        ? `cohesive ${n}-panel full-color comic page with clean panel borders and consistent character designs, reading left to right top to bottom`
        : `clean ${n}-panel comic page layout divided by crisp black borders and white gutters, reading left to right top to bottom`;
    const nativeSuffix = String(art?.nativeSuffix || '').trim()
        || 'crisp native Chinese dialogue inside clean white speech bubbles and vivid colored comic sound-effect lettering, high-resolution inked comic art, no watermark, strictly no panel numbers or corner badges';
    const coreParts = nativeText
        ? [
            shellLine || defaultShell,
            visuals.length ? `consistent characters across all panels: ${visuals.join('; ')}` : '',
            panelBits.join(' | '),
            nativeSuffix,
        ]
        : [
            shellLine || defaultShell,
            visuals.length ? `consistent characters across all panels: ${visuals.join('; ')}` : '',
            panelBits.join(' | '),
        ];
    const corePrompt = coreParts.filter(Boolean).join(', ');
    let prompt = composeDirectorPrompt({ character: corePrompt, outfit: '', scene: '', style });
    if (soloLock) prompt = applySoloShield(prompt, { enabled: true, style, characterCount: visuals.length });
    prompt = cleanupFinalPromptText(prompt, { keepCjk: nativeText });
    if (!nativeText && !prompt.toLowerCase().includes('no text')) prompt = `${prompt}, no text, no speech bubbles, no watermark`;
    return { prompt, characterIds: [...allChars.values()].map((c) => String(c.id || c.name)), outfitIds: [] };
}

/** R8 3.3: mode B single-image page prompts (auto-partitioned: 6 → 3+3, 8 → 4+4, 10 → 4+4+2). */
export function buildComicSinglePrompt(panels = [], opts = {}) {
    const list = Array.isArray(panels) ? panels : [];
    const count = Math.max(1, Math.min(10, list.length || 1));
    let pages = [];
    try { pages = partitionComicPages(Math.max(2, count), { maxPerPage: 4 }); } catch { pages = [{ start: 0, count }]; }
    if (count <= 4) pages = [{ start: 0, count }];
    const builtPages = pages.map((pg, idx) => {
        const slice = list.slice(pg.start, pg.start + pg.count);
        const res = buildComicPageCorePrompt(slice, { ...opts, nativeText: false });
        return { ...res, start: pg.start, count: slice.length, pageIndex: idx };
    });
    return {
        prompt: builtPages[0]?.prompt || '',
        prompts: builtPages.map((p) => p.prompt),
        pages: builtPages,
        pagePanelCounts: pages.map((pg) => pg.count),
        characterIds: [...new Set(builtPages.flatMap((p) => p.characterIds || []))],
        outfitIds: [],
    };
}

/** R8 3.4: mode C native MOSS comic page prompts (baked Chinese bubbles + SFX, no `no text` negatives). */
export function buildNativeComicPagePrompt(panels = [], opts = {}) {
    const list = Array.isArray(panels) ? panels : [];
    const count = Math.max(1, Math.min(10, list.length || 1));
    let pages = [];
    try { pages = partitionComicPages(Math.max(2, count), { maxPerPage: 4 }); } catch { pages = [{ start: 0, count }]; }
    if (count <= 4) pages = [{ start: 0, count }];
    const builtPages = pages.map((pg, idx) => {
        const slice = list.slice(pg.start, pg.start + pg.count);
        const res = buildComicPageCorePrompt(slice, { ...opts, nativeText: true });
        return { ...res, start: pg.start, count: slice.length, pageIndex: idx };
    });
    return {
        prompt: builtPages[0]?.prompt || '',
        prompts: builtPages.map((p) => p.prompt),
        pages: builtPages,
        pagePanelCounts: pages.map((pg) => pg.count),
        characterIds: [...new Set(builtPages.flatMap((p) => p.characterIds || []))],
        outfitIds: [],
    };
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
    s = s.replace(/<draft[\s\S]*?<\/draft>/gi, ' ');
    s = s.replace(/<cot[\s\S]*?<\/cot>/gi, ' ');
    s = s.replace(/<plan[\s\S]*?<\/plan>/gi, ' ');
    s = s.replace(/<!--[\s\S]*?-->/g, ' ');
    s = s.replace(/<\/?(?:div|section|article|header|footer|aside|nav|main|span|p|br|hr|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|pre|code|blockquote|details|summary|iframe|canvas|svg|button|input|select|textarea|label|form|img|video|audio|figure|figcaption|strong|em|b|i|u|s|small|mark|font|center)[^>]*>/gi, ' ');
    // Unclosed tracking blocks (e.g. truncated think/tableEdit) — drop the tail.
    s = s.replace(/<(?:think|thinking|reasoning|tableEdit|UpdateVariable|draft|cot|plan)\b[\s\S]*$/i, ' ');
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
    let scene = String(item?.scenePrompt ?? item?.prompt ?? '').trim();
    if (Array.isArray(item?.subjects) && item.subjects.length) {
        const structuredText = [
            item.camera,
            item.environment,
            item.lightingMood,
            ...item.subjects.flatMap((sub) => [sub?.position, sub?.appearanceFallback, sub?.outfit, sub?.action]),
        ].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
        if (structuredText) scene = scene ? `${scene}, ${structuredText}` : structuredText;
    }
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

/** R8.5: normalizes storyboard/image aspect tokens (e.g. "2:3" / "832x1216") into a valid PANEL_ASPECTS key, invalid -> "". */
export function normalizeStoryAspect(raw) {
    const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return '';
    if (PANEL_ASPECTS[s]) return s;
    const ratioMatch = s.match(/^(\d{1,2})[:：/](\d{1,2})$/);
    if (ratioMatch) {
        const key = `${Number(ratioMatch[1])}:${Number(ratioMatch[2])}`;
        return PANEL_ASPECTS[key] ? key : '';
    }
    const dimMatch = s.match(/(\d{2,4})[x×*](\d{2,4})/);
    if (dimMatch) {
        const w = Number(dimMatch[1]);
        const h = Number(dimMatch[2]);
        if (w > 0 && h > 0) {
            for (const [key, dim] of Object.entries(PANEL_ASPECTS)) {
                if (dim.w === w && dim.h === h) return key;
            }
            const ratio = w / h;
            let best = '';
            let bestDiff = Infinity;
            for (const [key, dim] of Object.entries(PANEL_ASPECTS)) {
                const diff = Math.abs(Math.log(ratio / (dim.w / dim.h)));
                if (diff < bestDiff) { bestDiff = diff; best = key; }
            }
            if (best && bestDiff <= 0.08) return best;
        }
    }
    return '';
}

/** R8.5: compact staging reference block matched from local pose/scene presets + play library (dedupe selected plays, max 3). */
export function matchLocalStagingReferences(storyText, { posePresets = [], scenePresets = [], style = 'moss', maxTotal = 3, excludeSelectedPlays = false } = {}) {
    const text = String(storyText || '');
    if (!text.trim()) return '';
    const refs = [];
    const seen = new Set();
    const add = (label, dedupeKey) => {
        if (!label) return;
        const key = String(dedupeKey || label).toLowerCase().replace(/\s+/g, ' ').trim();
        if (!key || seen.has(key)) return;
        seen.add(key);
        refs.push(String(label));
    };
    const scan = (presets) => {
        for (const p of Array.isArray(presets) ? presets : []) {
            if (!p) continue;
            const names = [p.name, ...(Array.isArray(p.aliases) ? p.aliases : [])]
                .map((v) => String(v || '').trim())
                .filter((v) => v.length >= 2);
            if (!names.length) continue;
            const hit = names.filter((n) => text.includes(n)).sort((a, b) => b.length - a.length)[0];
            if (!hit) continue;
            const prompt = String(p.prompt || p.promptText || p.text || '').trim();
            if (!prompt) continue;
            add(`${p.name || hit}: ${prompt}`, prompt);
        }
    };
    scan(posePresets);
    scan(scenePresets);
    let selectedNames = [];
    if (excludeSelectedPlays) {
        try { selectedNames = (getSelectedStatusbarPlays() || []).map((x) => String(x?.name || '').trim()).filter(Boolean); } catch { selectedNames = []; }
    }
    let playRefs = [];
    try { playRefs = matchPlayLibraryByText(text, { limit: 2, style }) || []; } catch { playRefs = []; }
    for (const ref of playRefs) {
        const nm = String(ref || '').split(':')[0].trim();
        if (excludeSelectedPlays && selectedNames.includes(nm)) continue;
        add(ref, ref);
    }
    const list = refs.slice(0, Math.max(0, Number(maxTotal) || 3));
    if (!list.length) return '';
    return `[OPTIONAL STAGING REFERENCES (matched from local presets & play library — use ONLY if it matches the exact moment in the text; translate/adapt cleanly into the target style without copying character names or clothes)]\n${list.map((x) => `- ${x}`).join('\n')}`;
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
        directorNote: String(item?.directorNote || '').trim().slice(0, 80),
        aspect: normalizeStoryAspect(item?.aspect || item?.size || ''),
        matchedCharacterIds: Array.isArray(item?.matchedCharacterIds) ? item.matchedCharacterIds.map(String).filter(Boolean) : [],
        characterMentions: Array.isArray(item?.characterMentions) ? item.characterMentions.map(String).filter(Boolean) : [],
        matchedOutfitId: String(item?.matchedOutfitId || '').trim(),
        outfitText: String(item?.outfitText || '').trim(),
        scenePrompt: String(item?.scenePrompt || item?.prompt || '').trim(),
        camera: String(item?.camera || '').trim(),
        subjects: Array.isArray(item?.subjects) ? item.subjects : [],
        environment: String(item?.environment || '').trim(),
        lightingMood: String(item?.lightingMood || '').trim(),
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
    includeBody: includeBodyOverride = undefined,
} = {}) {
    const entries = collectAtEntries({ characters, outfits, customKeywords, currentCardKey });
    const charById = new Map((characters || []).map((c) => [String(c.id), c]));
    const outfitById = new Map((outfits || []).map((o) => [String(o.id), o]));

    // R8.6: 5-state framing-aware cropping (lower_body / face_closeup / from_behind / upper_body / full).
    const firstSubjectPos = String(item?.subjects?.[0]?.position || '');
    const framing = detectShotFraming(`${String(item?.camera || '')} ${String(item?.scenePrompt || '')} ${firstSubjectPos}`);
    const includeBody = includeBodyOverride === false ? false : framing !== 'face_closeup';

    // R8 2.2: structured subjects[] path (per-character binding, MOSS prose; backward-compatible flat items fall through).
    if (Array.isArray(item?.subjects) && item.subjects.length) {
        const structured = assembleStructuredScenePrompt(item, { characters, outfits, customKeywords, currentCardKey, style, soloLock, includeBody, contextText, framing });
        if (structured.prompt) return { prompt: structured.prompt, characterIds: structured.characterIds, outfitIds: structured.outfitIds, framing };
    }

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
        const visual = composeCharacterVisualPrompt(c, { includeBody, framing });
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
        framing,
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

/** R8.4.2: explicit first-person protagonist gender resolver (defaults to male; only explicit user/fallback text switches to female). */
function isFemaleProtagonistContext(sub, contextText = '') {
    const own = `${sub?.gender || ''} ${sub?.appearanceFallback || ''} ${sub?.name || ''}`;
    if (/(?:^|\s)(?:female|woman|girl)(?:\s|$|[,.，。])/i.test(own) || /女/.test(own)) return true;
    const ctx = String(contextText || '');
    return /\b(?:female|woman)\s+(?:protagonist|user|player|mc)\b|\b(?:protagonist|user|player|mc)\s+(?:is\s+)?(?:a\s+)?(?:female|woman)\b/i.test(ctx);
}

function cleanProtagonistFallbackText(val) {
    return String(val || '')
        .replace(/[\u4e00-\u9fff]+/g, ' ')
        .replace(STYLE_NOISE_RE, ' ')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[,\s;]+|[,\s;]+$/g, '')
        .trim();
}

function protagonistForegroundPhrase(sub, contextText = '') {
    const fallback = cleanProtagonistFallbackText(sub?.appearanceFallback || '');
    if (fallback && /\b(?:man|male|boy|woman|female|girl)\b/i.test(fallback)) {
        const hasAnon = /\b(?:faceless|cropped|behind|jawline|pov|silhouette|partial|edge)\b/i.test(fallback);
        if (hasAnon) return fallback;
        if (/^(?:a|an|the)\s+/i.test(fallback)) return fallback.replace(/^(a|an|the)\s+/i, '$1 faceless ');
        return `faceless ${fallback}`;
    }
    return isFemaleProtagonistContext(sub, contextText) ? 'a faceless young woman' : 'a faceless young man';
}

const PROTAGONIST_DEFAULT_OUTFIT = 'casual dark t-shirt';
const PROTAGONIST_PARTIAL_ONLY_RE = /\b(?:hands?|fingers?|wrists?|jawline|lips?)\b/i;
const PROTAGONIST_BROAD_BODY_RE = /\b(?:torso|chest|shoulders?|back|arms?|upper[- ]?body|full[- ]?body|body)\b/i;
const NUDE_SCENE_RE = /\b(?:nude|naked|unclothed|undressed|topless|bottomless|bare\s+(?:chest|chested))\b/i;

function isPartialProtagonistShot(pos = '', act = '') {
    const pa = `${pos || ''} ${act || ''}`.trim();
    if (!pa) return false;
    if (!PROTAGONIST_PARTIAL_ONLY_RE.test(pa)) return false;
    // R8.6.2: only inspect the protagonist's own placement/visible body in `pos`;
    // never let `act` words describing the heroine's back/shoulder/chest cancel partial-shot detection.
    return !PROTAGONIST_BROAD_BODY_RE.test(String(pos || ''));
}

function shouldDefaultProtagonistOutfit({ framing = 'auto', pos = '', act = '', scene = '' } = {}) {
    if (framing === 'lower_body') return false;
    if (framing === 'face_closeup') return false;
    if (isPartialProtagonistShot(pos, act)) return false;
    if (NUDE_SCENE_RE.test(`${scene || ''} ${pos || ''} ${act || ''}`)) return false;
    return true;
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

export const NUDE_OUTFIT_RE = /^(?:(?:completely|totally|fully|entirely|half|semi)\s+)?(?:nude|naked|unclothed|undressed|topless|bottomless|bare(?:\s+chest|\s+chested)?)\b/i;

/** R8.3: never prefix 'wearing' before nude/naked/toppless states. */
export function formatSubjectOutfitClause(outfitText, { isTagStyle = false } = {}) {
    const text = String(outfitText || '').trim().replace(/^(?:wearing|dressed in|clad in)\s+/i, '').trim();
    if (!text) return '';
    if (NUDE_OUTFIT_RE.test(text)) return text;
    return isTagStyle ? `wearing ${text}` : `wearing ${text}`;
}

function cleanupFinalPromptText(text, { characters = [], referents = null, keepCjk = false } = {}) {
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
    // R8 pure-English defense: strip any leftover raw CJK / Chinese garment words.
    if (!keepCjk) s = s.replace(/[\u4e00-\u9fff]+/g, ' ');
    // Remove stacked bare referents without verbs (e.g. "the woman the man").
    s = s.replace(/\b(the (?:[a-z-]+-haired )?(?:woman|man|person))(?=\s+(?:the (?:[a-z-]+-haired )?(?:woman|man|person))\b)/gi, '');
    s = s.replace(/(^|[^\d])\.\s*,\s*/g, '$1, ');
    return s.replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ', ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
}

/** R8 2.1: character list line labelled [LOCKED_EN] / [ZH_ONLY] for the storyboard AI. */
export function formatStoryCharacterLine(c) {
    if (!c) return '';
    const aliases = (c.aliases || [c.name]).join('/');
    const gender = c.gender || 'unknown';
    const outfitHint = c.currentOutfitHint ? ` | outfit: ${c.currentOutfitHint}` : '';
    const hasEn = c.hasEnAppearance !== false && Boolean(String(c.appearance || '').trim());
    if (hasEn) {
        return `[LOCKED_EN] ${c.id} | ${c.name} | ${gender} | aliases: ${aliases}${outfitHint} (pass id only; appearance is locked locally)`;
    }
    const zhHint = String(c.zhAppearance || '').trim();
    return `[ZH_ONLY] ${c.id} | ${c.name} | ${gender} | aliases: ${aliases} | zh appearance: ${zhHint || '(none)'}${outfitHint} (pass id + name and translate appearanceFallback into concise alluring English)`;
}

export function buildStoryboardCharacterIndex(chars = []) {
    const list = Array.isArray(chars) ? chars : [];
    return list.length ? list.map(formatStoryCharacterLine).join('\n') : '(empty)';
}

/**
 * R8 2.2: structured subjects[] assembler (per-person locked visuals + MOSS prose / TAG tags).
 */
export function assembleStructuredScenePrompt(item, {
    characters = [],
    outfits = [],
    customKeywords = [],
    currentCardKey = '',
    style = 'moss',
    soloLock = false,
    includeBody = true,
    contextText = '',
    framing = 'auto',
} = {}) {
    const entries = collectAtEntries({ characters, outfits, customKeywords, currentCardKey });
    const lookup = (raw) => {
        const key = String(raw || '').trim().replace(/^@+/, '').toLowerCase();
        if (!key) return null;
        return (characters || []).find((c) => {
            if (!c) return false;
            if (String(c.id || '').toLowerCase() === key) return true;
            if (String(c.name || '').trim().toLowerCase() === key) return true;
            return Array.isArray(c.aliases) && c.aliases.some((a) => String(a || '').trim().replace(/^@+/, '').toLowerCase() === key);
        }) || null;
    };
    const cleanEn = (val) => String(val ?? '')
        .replace(/[\u4e00-\u9fff]+/g, ' ')
        .replace(STYLE_NOISE_RE, ' ')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[,;\s]+|[,;\s]+$/g, '')
        .trim();
    const styleNorm = String(style || 'moss').toLowerCase();
    const isTagStyle = styleNorm === 'tag' || styleNorm === 'anima' || styleNorm === 'nai';
    const rawSubjects = Array.isArray(item?.subjects) ? item.subjects : [];
    const rawEnvironment = cleanEn(expandAtKeywords(String(item?.environment || ''), entries, { enabled: true }).text);
    const camera = cleanEn(item?.camera || '');
    const effFraming = framing && framing !== 'auto'
        ? framing
        : detectShotFraming(`${String(item?.camera || '')} ${String(item?.scenePrompt || '')} ${String(rawSubjects[0]?.position || '')}`);
    const effIncludeBody = includeBody !== false && effFraming !== 'face_closeup';
    const isIndoorScene = INDOOR_SCENE_RE.test(`${rawEnvironment} ${camera} ${rawSubjects.map((s) => String(s?.action || '')).join(' ')}`);
    const allowRainScene = RAIN_MENTION_RE.test(String(contextText || ''));
    const environment = sanitizeStorySceneText(rawEnvironment, { indoor: isIndoorScene, allowRain: allowRainScene });
    const lighting = sanitizeStorySceneText(cleanEn(item?.lightingMood || ''), { indoor: isIndoorScene, allowRain: allowRainScene });
    const subjects = [];
    const matchedCharIds = new Set();
    const matchedOutfitIds = [];
    for (const sub of rawSubjects) {
        if (!sub || typeof sub !== 'object') continue;
        const role = String(sub.role || 'character').trim() || 'character';
        const char = lookup(sub.id) || lookup(sub.name);
        const lockedEn = char && char.hasEnAppearance !== false && Boolean(String(char.appearance || '').trim());
        let visual = '';
        const isUnlistedProtagonist = role === 'protagonist_foreground' && !char;
        if (isUnlistedProtagonist) {
            visual = protagonistForegroundPhrase(sub, contextText);
        } else if (char && lockedEn) {
            matchedCharIds.add(String(char.id));
            visual = composeCharacterVisualPrompt(char, { includeBody: effIncludeBody, framing: effFraming });
        } else {
            if (char) matchedCharIds.add(String(char.id));
            visual = cleanEn(sub.appearanceFallback);
            if (!visual && char) {
                const noun = /female|woman|girl|女/i.test(String(char.gender || '')) ? 'woman' : /male|man|boy|男/i.test(String(char.gender || '')) ? 'man' : 'person';
                if (noun === 'woman') visual = 'a strikingly pretty young woman with bright eyes and clear luminous skin';
                else if (noun === 'man') visual = 'a strikingly handsome man with bright eyes and clear luminous skin';
                else visual = 'a charismatic young person with bright eyes and clear luminous skin';
            }
        }
        if (!visual) {
            if (sub.name) visual = 'a background figure';
        }
        const subPosition = cleanEn(sub.position);
        const subAction = sanitizeStorySceneText(cleanEn(expandAtKeywords(String(sub.action || ''), entries, { enabled: true }).text), { indoor: isIndoorScene, allowRain: allowRainScene });
        let outfit = cleanEn(expandAtKeywords(String(sub.outfit || ''), entries, { enabled: true }).text);
        if (!outfit && isUnlistedProtagonist && shouldDefaultProtagonistOutfit({
            framing: effFraming,
            pos: subPosition,
            act: subAction,
            scene: `${rawEnvironment} ${camera} ${contextText || ''}`,
        })) {
            outfit = PROTAGONIST_DEFAULT_OUTFIT;
        }
        outfit = outfit.replace(/^(?:wearing|dressed in|clad in)\s+/i, '').trim();
        subjects.push({
            name: String(sub.name || char?.name || '').trim(),
            role,
            position: subPosition,
            visual,
            outfit,
            action: subAction,
        });
    }
    let prompt = '';
    if (isTagStyle) {
        const tags = [camera, ...subjects.flatMap((sub) => [sub.position, sub.visual, sub.outfit ? formatSubjectOutfitClause(sub.outfit, { isTagStyle: true }) : '', sub.action]), environment, lighting].filter(Boolean);
        prompt = tags.join(', ');
    } else {
        const n = subjects.length;
        const opener = n === 0 ? '' : n === 1 ? 'solo' : n === 2 ? 'two-person scene' : n === 3 ? 'three-person scene' : `${n}-person scene`;
        const sentences = [];
        // R8.2: no-character empty scene starts directly with camera (never "solo,"); no "Setting:" colon header.
        if (opener) sentences.push(camera ? `${opener}, ${camera}.` : `${opener}.`);
        else if (camera) sentences.push(camera.endsWith('.') ? camera : `${camera}.`);
        for (const sub of subjects) {
            const bits = [];
            if (sub.position) bits.push(sub.position);
            if (sub.visual) bits.push(sub.visual);
            if (sub.outfit) bits.push(formatSubjectOutfitClause(sub.outfit));
            if (sub.action) bits.push(sub.action);
            if (bits.length) sentences.push(`${bits.join(', ')}.`);
        }
        if (environment) sentences.push(environment.endsWith('.') ? environment : `${environment}.`);
        if (lighting) sentences.push(lighting.endsWith('.') ? lighting : `${lighting}.`);
        prompt = sentences.join(' ');
    }
    if (soloLock) {
        prompt = applySoloShield(prompt, { enabled: true, style, characterCount: matchedCharIds.size });
    }
    prompt = cleanupFinalPromptText(prompt);
    return { prompt, characterIds: [...matchedCharIds], outfitIds: matchedOutfitIds, structured: true, framing: effFraming };
}

export function computeStoryFingerprint(text) {
    const s = String(text || '');
    let h = 0;
    for (let i = 0; i < s.length; i += 1) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    const len = s.replace(/\s+/g, '').length;
    return `${len}:${Math.abs(h)}`;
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
function wantsAutoIllust(cfg) {
    if (!cfg) return false;
    if (cfg.autoIllustOnReply !== undefined) return cfg.autoIllustOnReply === true;
    return cfg.triggerMode === 'auto';
}

function wantsAutoComic(cfg) {
    if (!cfg) return false;
    if (cfg.autoComicOnReply !== undefined) return cfg.autoComicOnReply === true;
    return cfg.triggerMode === 'auto_comic';
}

function wantsAnyAuto(cfg) {
    return Boolean(cfg && cfg.enabled && (wantsAutoIllust(cfg) || wantsAutoComic(cfg)));
}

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
            // R8.2: switching/opening a chat invalidates the auto-eligible marker and only re-hydrates existing illustrations.
            this._autoEligibleMesId = null;
            // R8.1: keep forced floors (cpsForceShow) echoed even when master switch is off.
            setTimeout(() => this.remountAllChatIllustrations(), 150);
        };
        const latestAiFloorId = () => {
            const c = getSTContext()?.chat || [];
            for (let i = c.length - 1; i >= 0; i -= 1) {
                const m = c[i];
                if (m && !m.is_user && String(m.mes || '').trim()) return i;
            }
            return -1;
        };
        const markAutoEligible = (mesId) => {
            const mid = Number(mesId);
            if (Number.isInteger(mid) && mid >= 0) {
                this._autoEligibleMesId = { mesId: mid, ts: Date.now() };
            }
        };
        const onRendered = (mesId) => {
            const cfgNow = getChatIllustrationSettings();
            const ctxNow = getSTContext();
            const msgNow = ctxNow?.chat?.[Number(mesId)];
            if (!cfgNow.enabled) {
                // R8.1: disabled master switch still re-hydrates force-rendered floors, but never decorates (no brush trigger) nor auto-generates.
                if (msgNow?.extra?.cpsForceShow) {
                    this.renderChatMessageIllustrations(mesId, { forceRender: true });
                }
                return;
            }
            this.decorateChatMessage(mesId);
            this.renderChatMessageIllustrations(mesId);
        };


        const isAutoMode = () => wantsAnyAuto(getChatIllustrationSettings());
        const onStableEvent = (mesId, source) => {
            if (!isAutoMode()) return;
            const mid = Number(mesId);
            // R8.2: CHARACTER_MESSAGE_RENDERED / MESSAGE_UPDATED may only auto-generate for the brand-new latest AI floor
            // that was just received/generated within 60s — opening old chats or editing old floors must trigger 0 auto images.
            const rec = this._autoEligibleMesId;
            if (!rec || Number(rec.mesId) !== mid) return;
            const age = Date.now() - Number(rec.ts || 0);
            if (!(age >= 0 && age <= 60000)) return;
            if (mid !== latestAiFloorId()) return;
            const ctxNow = getSTContext();
            const msg = ctxNow?.chat?.[mid];
            if (!msg || msg.is_user) return;
            this.scheduleAutoIllustForMessage?.(mid, { delayMs: 900, source: typeof source === 'string' ? source : '' });
        };
        const onReceived = (mesId, source) => {
            const cfg = getChatIllustrationSettings();
            if (!cfg.enabled) return;
            if (String(source || '').toLowerCase() === 'extension') return;
            const ctxNow = getSTContext();
            const msg = ctxNow?.chat?.[Number(mesId)];
            const elig = isEligibleStoryMessage(msg, { manual: false });
            if (!elig.ok) return;
            this.decorateChatMessage(mesId);
            markAutoEligible(mesId);
            if (wantsAnyAuto(cfg)) {
                this.scheduleAutoIllustForMessage?.(Number(mesId), { delayMs: 900, source: typeof source === 'string' ? source : '' });
            }
        };
        const onGenerationEnded = (mesId) => {
            if (!isAutoMode()) return;
            const ctxNow = getSTContext();
            const chat = ctxNow?.chat || [];
            const target = Number.isInteger(Number(mesId)) && ctxNow?.chat?.[Number(mesId)]
                ? Number(mesId)
                : (() => { for (let i = chat.length - 1; i >= 0; i -= 1) { if (chat[i] && !chat[i].is_user && String(chat[i].mes || '').trim()) return i; } return -1; })();
            if (target >= 0) {
                markAutoEligible(target);
                this.scheduleAutoIllustForMessage?.(target, { delayMs: 600, source: 'generation_ended' });
            }
        };
        const onMessageSwiped = (mesId) => {
            const mid = Number(mesId);
            if (!Number.isInteger(mid) || mid < 0) return;
            // R8.2: re-render illustrations/comics after swipe so old-swipe images never leak into the new reply.
            this.renderChatMessageIllustrations?.(mid);
            this.renderChatMessageComics?.(mid);
        };
        this._chatIllustListeners = [
            [eventTypes.CHAT_CHANGED || 'chat_id_changed', onChatChanged],
            [eventTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered', (mesId) => { onRendered(mesId); onStableEvent(mesId, 'rendered'); }],
            [eventTypes.MESSAGE_RECEIVED || 'message_received', onReceived],
            [eventTypes.GENERATION_ENDED || 'generation_ended', onGenerationEnded],
            [eventTypes.MESSAGE_UPDATED || 'message_updated', (mesId) => onStableEvent(mesId, 'updated')],
            [eventTypes.MESSAGE_SWIPED || 'message_swiped', onMessageSwiped],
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
        this.clearAllChatIllustrationDom?.();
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

    clearChatIllustrationDom({ keepForceShow = true } = {}) {
        if (typeof document === 'undefined') return;
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        const isForcedEl = (el) => {
            if (!keepForceShow) return false;
            const mesEl = el?.closest?.('.mes');
            const mid = Number(mesEl?.getAttribute?.('mesid') ?? el?.dataset?.mesId);
            if (!Number.isInteger(mid)) return false;
            return Boolean(chat[mid]?.extra?.cpsForceShow);
        };
        document.querySelectorAll('.cps-chat-illust-wrap, .cps-chat-comic-wrap, .cps-chat-illust-trigger, .cps-chat-comic-trigger, .cps-comic-quick-menu').forEach((el) => {
            if (isForcedEl(el)) return;
            el.remove();
        });
    },

    toggleChatIllustMaster() {
        const current = getChatIllustrationSettings().enabled;
        const next = saveChatIllustrationSettings({ enabled: !current });
        this.updateChatIllustHeaderToggle();
        if (next.enabled) {
            this.remountAllChatIllustrations();
            toast('已开启聊天自然插图。', 'success');
        } else {
            this.clearChatIllustrationDom({ keepForceShow: true });
            toast('已关闭聊天自然插图（静默模式）。', 'info');
        }
        if (this.uiState?.().activeTab === 'settings') this.renderSettings?.();
    },

    findChatMessageEl(mesId) {
        return document.querySelector(`.mes[mesid="${Number(mesId)}"]`);
    },

    /** R8.1: finds the latest AI floor that passes the story eligibility guard (for RP float quick actions). */
    findLatestIllustratableMessageId({ manual = true } = {}) {
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            const msg = chat[i];
            if (!msg || msg.is_user) continue;
            if (!String(msg.mes || '').trim()) continue;
            const elig = isEligibleStoryMessage(msg, { manual });
            if (elig.ok) return i;
        }
        return -1;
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
            <button type="button" data-illust-quick="comic6">🎬 出 6 格漫画</button>
            <button type="button" data-illust-quick="comic8">🎬 出 8 格漫画</button>
            <button type="button" data-illust-quick="workshop">🛠 送入漫画工坊</button>`;
        const rect = anchorEl?.getBoundingClientRect?.() || { left: 60, top: 60, height: 24, bottom: 84 };
        menu.style.position = 'fixed';
        menu.style.zIndex = '100060';
        menu.style.left = '8px';
        menu.style.top = '8px';
        const closeMenu = () => menu.remove();
        menu.addEventListener('click', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            const q = ev.target.closest('[data-illust-quick]');
            if (!q) return;
            const val = q.dataset.illustQuick;
            closeMenu();
            if (val === 'workshop') {
                this.openMessageInComicWorkshop?.(Number(mesId));
            } else if (val === 'comic4' || val === 'comic6' || val === 'comic8') {
                this.triggerComicForMessage?.(Number(mesId), { panelCount: val === 'comic8' ? 8 : val === 'comic6' ? 6 : 4 })
                    .catch((e) => this.reportError?.(e, '生成剧情漫画失败'));
            } else {
                this.triggerChatIllustrationForMessage(Number(mesId), { forceCount: val === '3' ? 3 : 1, manual: true })
                    .catch((e) => this.reportError?.(e, '生成正文插图失败'));
            }
        });
        document.body.appendChild(menu);
        // R8.2: measure real menu height after mounting; flip upward near the bottom edge and clamp horizontally.
        const menuRect = menu.getBoundingClientRect();
        const menuW = menuRect.width || 230;
        const menuH = menuRect.height || 200;
        const openUp = (rect.top + (rect.height || 24)) + 6 + menuH > window.innerHeight - 8;
        menu.style.left = `${Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left - 60))}px`;
        menu.style.top = `${Math.max(8, openUp ? rect.top - menuH - 6 : rect.top + (rect.height || 24) + 6)}px`;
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
        const enabled = Boolean(getChatIllustrationSettings().enabled);
        const ctx = getSTContext();
        const chat = ctx?.chat || [];
        for (let i = 0; i < chat.length; i += 1) {
            const msg = chat[i];
            if (!msg || msg.is_user) continue;
            const forced = Boolean(msg.extra?.cpsForceShow);
            if (!enabled && !forced) continue;
            // R8.1: when master switch is off, forced floors are echoed only — no brush buttons, no auto generation.
            if (enabled) this.decorateChatMessage(i);
            if (Array.isArray(msg.extra?.cpsImages) && msg.extra.cpsImages.length) {
                this.renderChatMessageIllustrations(i);
            }
            if (Array.isArray(msg.extra?.cpsComics) && msg.extra.cpsComics.length) {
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
        // R8.2 cross-device priority: ST URL -> server disk path -> inline data URL; IndexedDB only as last resort.
        if (entry.stUrl) return entry.stUrl;
        if (entry.diskPath) return entry.diskPath;
        if (entry.dataUrl) return entry.dataUrl;
        if (entry.historyId) {
            const cached = this._chatIllustBlobUrls?.get(entry.historyId);
            if (cached) return cached;
            const rec = await getHistoryById(entry.historyId).catch(() => null);
            const diskPath = String(rec?.images?.[0]?.diskPath || '').trim();
            if (diskPath) return diskPath;
            const blob = rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob;
            if (blob) {
                try {
                    const url = URL.createObjectURL(blob);
                    this._chatIllustBlobUrls?.set(entry.historyId, url);
                    return url;
                } catch { /* ignore */ }
            }
        }
        return '';
    },

    async renderChatMessageIllustrations(mesId, { forceRender = false } = {}) {
        const cfg = getChatIllustrationSettings();
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        // R8.1: forced floors stay visible even when the master switch is off.
        if (!cfg.enabled && !forceRender && !msg?.extra?.cpsForceShow) return;
        const el = this.findChatMessageEl(mesId);
        if (!msg || !el) return;
        const mesText = el.querySelector('.mes_text');
        if (!mesText) return;
        // R8.2: per-floor monotonic sequence prevents concurrent renders from appending duplicate DOM nodes.
        if (!(this._illustRenderSeq instanceof Map)) this._illustRenderSeq = new Map();
        const seqKey = String(Number(mesId));
        const renderSeq = (Number(this._illustRenderSeq.get(seqKey)) || 0) + 1;
        this._illustRenderSeq.set(seqKey, renderSeq);
        // R8.2: silently prune stale loading/planning skeletons not owned by a live running task (e.g. after page refresh).
        if (Array.isArray(msg.extra?.cpsImages)) {
            const isRunningNow = this._chatIllustRunning instanceof Set && this._chatIllustRunning.has(seqKey);
            let mutated = false;
            const kept = [];
            for (const img of msg.extra.cpsImages) {
                if (!img) { kept.push(img); continue; }
                const hasPrompt = Boolean(String(img.positive || '').trim() || String(img.rawPrompt || '').trim());
                const isSkeleton = img.planning === true || (img.loading === true && !hasPrompt);
                // R8.7.1: cards currently being drawn manually (drawPendingChatIllustration) must never be打回 pending on re-render.
                const isCardActive = isRunningNow || (this._chatIllustDrawingIds instanceof Set && this._chatIllustDrawingIds.has(img.id));
                if (isSkeleton) {
                    if (isCardActive) kept.push(img);
                    else mutated = true;
                    continue;
                }
                if (img.loading === true && hasPrompt && !isCardActive) {
                    img.loading = false;
                    img.status = 'pending';
                    img.errorMsg = '';
                    mutated = true;
                }
                kept.push(img);
            }
            if (mutated) {
                msg.extra.cpsImages = kept;
                ctx.saveChatDebounced?.();
            }
        }
        const currentSwipe = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        // R8.2: swipe isolation — only show illustrations belonging to the current swipe (legacy items without swipeId remain visible).
        const images = (Array.isArray(msg.extra?.cpsImages) ? msg.extra.cpsImages : [])
            .filter((img) => img && (img.swipeId === undefined || Number(img.swipeId) === currentSwipe));
        if (!images.length) {
            if (Number(this._illustRenderSeq.get(seqKey)) !== renderSeq) return;
            el.querySelectorAll('.cps-chat-illust-wrap').forEach((node) => node.remove());
            this.renderChatMessageComics?.(Number(mesId), { forceRender });
            return;
        }

        const collapsed = msg.extra?.cpsCollapsed !== undefined
            ? Boolean(msg.extra.cpsCollapsed)
            : this.shouldDefaultCollapseMessage(mesId, ctx.chat.length);

        const resolvedItems = [];
        for (const img of images) {
            let url = '';
            if (!img.loading) {
                // R8.1/R8.2: stUrl/diskPath/dataUrl resolve synchronously so "+" planning skeleton renders at 0ms without a microtask gap.
                if (img.stUrl) url = img.stUrl;
                else if (img.diskPath) url = img.diskPath;
                else if (img.dataUrl) url = img.dataUrl;
                else url = await this.resolveChatImageSrc(img);
            }
            resolvedItems.push({ ...img, url });
        }
        // A newer render superseded this one while we awaited image sources: abort without touching DOM.
        if (Number(this._illustRenderSeq.get(seqKey)) !== renderSeq) return;
        el.querySelectorAll('.cps-chat-illust-wrap').forEach((node) => node.remove());
        this.renderChatMessageComics?.(Number(mesId), { forceRender });

        const hasPromptText = (img) => Boolean(String(img?.positive || '').trim() || String(img?.rawPrompt || '').trim());
        const promptPreviewText = (img) => {
            const raw = String(img?.positive || img?.rawPrompt || '').replace(/\s+/g, ' ').trim();
            return raw.length > 150 ? `${raw.slice(0, 150)}…` : raw;
        };
        const buildCardHtml = (img, idx) => {
            if (img.loading) {
                const skeletonLabel = img.planning
                    ? htmlValue(img.title || '正在规划本段分镜…')
                    : `正在绘制：${htmlValue(img.title || '场景插画')}`;
                return `
                    <div class="cps-chat-illust-card is-loading${img.planning ? ' is-planning' : ''}" data-illust-id="${htmlValue(img.id)}">
                        <div class="cps-chat-illust-skeleton"><i class="fa-solid fa-spinner fa-spin"></i><span>${skeletonLabel}</span></div>
                        <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" title="取消/移除">×</button>
                    </div>`;
            }
            const hasPrompt = hasPromptText(img);
            const cardStatus = String(img.status || '');
            const pendingState = cardStatus === 'error'
                ? 'error'
                : (cardStatus === 'pending' || (!cardStatus && hasPrompt && !img.historyId)) ? 'pending' : '';
            if (!img.url && hasPrompt && pendingState) {
                const status = pendingState;
                const errText = status === 'error' && img.errorMsg
                    ? `<div class="cps-ci-pending-error" title="${htmlValue(img.errorMsg)}">失败原因：${htmlValue(String(img.errorMsg).slice(0, 90))}</div>`
                    : '';
                return `
                <div class="cps-chat-illust-card is-${status}" data-cps-illust-status="${status}" data-illust-index="${idx}" data-illust-id="${htmlValue(img.id)}">
                    <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" title="删除提示词卡片">×</button>
                    <div class="cps-ci-pending">
                        <div class="cps-ci-pending-head">
                            <span class="cps-ci-pending-title">${htmlValue(img.title || '待出图')}</span>
                            ${img.aspect ? `<span class="cps-ci-pending-aspect">${htmlValue(img.aspect)}</span>` : ''}
                        </div>
                        <div class="cps-ci-pending-prompt">${htmlValue(promptPreviewText(img))}</div>
                        ${errText}
                        <div class="cps-ci-pending-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-cps-illust-draw="${htmlValue(img.id)}">${status === 'error' ? '↻ 重试出图' : '⚡ 点击出图'}</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-cps-illust-edit="${htmlValue(img.id)}">✏️ 微调</button>
                        </div>
                    </div>
                </div>`;
            }
            return `
                <div class="cps-chat-illust-card" data-cps-img-action data-illust-index="${idx}" data-illust-id="${htmlValue(img.id)}" data-history-id="${htmlValue(img.historyId || '')}">
                    ${img.url ? `<img src="${htmlValue(img.url)}" alt="${htmlValue(img.title || '场景插画')}" loading="lazy">` : `<div class="cps-chat-illust-skeleton">图片缓存已清理</div>`}
                    <button type="button" class="cps-chat-illust-del" data-cps-img-delete data-illust-id="${htmlValue(img.id)}" data-history-id="${htmlValue(img.historyId || '')}" title="删除插画">×</button>
                    ${img.title ? `<span class="cps-chat-illust-cap">${htmlValue(img.title)}</span>` : ''}
                </div>`;
        };

        const createContainer = (listHtml, count, { anchorParagraph = null, existingTitles = [], pendingCount = 0, forceShowDrawAll = false } = {}) => {
            const wrap = document.createElement('div');
            wrap.className = `cps-chat-illust-wrap ${collapsed ? 'is-collapsed' : ''}`;
            wrap.dataset.mesId = String(mesId);
            const titles = (Array.isArray(existingTitles) ? existingTitles : []).map((t) => String(t || '').trim()).filter(Boolean);
            const hasAnchor = anchorParagraph !== null && anchorParagraph !== undefined && Number.isInteger(Number(anchorParagraph));
            if (hasAnchor) wrap.dataset.anchorParagraph = String(Number(anchorParagraph));
            wrap.dataset.existingTitles = JSON.stringify(titles);
            // R8.1: preserve busy/spinner state across re-renders so "+" gives 0ms feedback on the freshly rendered button too.
            const busyState = this._chatIllustBusy instanceof Map ? this._chatIllustBusy.get(String(mesId)) : undefined;
            const isBusy = busyState !== undefined && (busyState === null || (hasAnchor && Number(anchorParagraph) === Number(busyState)));
            wrap.innerHTML = `
                <div class="cps-chat-illust-head">
                    <button type="button" class="cps-chat-illust-collapse" data-ci-toggle>
                        <span>🖼️ 场景插画 (${count})</span>
                        <span class="cps-meta">${collapsed ? '展开 ▾' : '收起 ▴'}</span>
                    </button>
                    ${pendingCount >= 2 || forceShowDrawAll ? `<button type="button" class="cps-chat-illust-drawall" data-cps-illust-draw-all title="按顺序绘制本组全部待出图卡片">⚡ 全部出图</button>` : ''}
                    <button type="button" class="cps-chat-illust-add${isBusy ? ' is-busy' : ''}" data-ci-add title="再补画 1 张插图"${isBusy ? ' disabled' : ''}>${isBusy ? '<i class="fa-solid fa-spinner fa-spin"></i>' : '<i class="fa-solid fa-plus"></i>'}</button>
                </div>
                <div class="cps-chat-illust-grid" ${collapsed ? 'hidden' : ''}>${listHtml}</div>`;

            wrap.querySelector('[data-ci-toggle]')?.addEventListener('click', () => {
                msg.extra = msg.extra || {};
                msg.extra.cpsCollapsed = !collapsed;
                ctx.saveChatDebounced?.();
                this.renderChatMessageIllustrations(mesId);
            });
            const addBtn = wrap.querySelector('[data-ci-add]');
            addBtn?.addEventListener('click', () => {
                // R8.1: "+" anchors to this exact paragraph with 0ms planning skeleton + busy button.
                this.triggerChatIllustrationForMessage(Number(mesId), {
                    forceCount: 1,
                    append: true,
                    manual: true,
                    forceRender: true,
                    targetParagraph: hasAnchor ? Number(anchorParagraph) : null,
                    avoidTitles: titles.slice(),
                    triggerBtn: addBtn,
                }).catch((e) => this.reportError?.(e, '生成正文插图失败'));
            });
            // R8.7: pending/error card actions (draw single / draw all / quick edit / card tap).
            wrap.addEventListener('click', (event) => {
                const target = event.target instanceof Element ? event.target : null;
                if (!target) return;
                const drawAll = target.closest('[data-cps-illust-draw-all]');
                if (drawAll) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.drawAllPendingChatIllustrations(Number(mesId), { forceRender: true }).catch((e) => this.reportError?.(e, '批量出图失败'));
                    return;
                }
                const drawBtn = target.closest('[data-cps-illust-draw]');
                if (drawBtn) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.drawPendingChatIllustration(Number(mesId), drawBtn.dataset.cpsIllustDraw || '', { forceRender: true }).catch((e) => this.reportError?.(e, '生成正文插图失败'));
                    return;
                }
                const editBtn = target.closest('[data-cps-illust-edit]');
                if (editBtn) {
                    event.preventDefault();
                    event.stopPropagation();
                    const id = editBtn.dataset.cpsIllustEdit || '';
                    const item = (Array.isArray(msg.extra?.cpsImages) ? msg.extra.cpsImages : []).find((x) => x && x.id === id);
                    if (item) {
                        this.openQuickImageEditDrawer({ ...item, mesId: Number(mesId) }, {
                            onRegenerated: (res, info) => this.onChatIllustrationRegenerated(Number(mesId), item, res, info),
                        });
                    }
                    return;
                }
                const pendingCard = target.closest('.cps-chat-illust-card.is-pending, .cps-chat-illust-card.is-error');
                if (pendingCard && !target.closest('button')) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.drawPendingChatIllustration(Number(mesId), pendingCard.dataset.illustId || '', { forceRender: true }).catch((e) => this.reportError?.(e, '生成正文插图失败'));
                }
            });

            bindUnifiedImageGestures(wrap, {
                onClick: (card) => {
                    const id = card.dataset.illustId || '';
                    const lightboxList = resolvedItems.filter((x) => !x.loading && x.url).map((x) => ({
                        ...x,
                        mesId: Number(mesId),
                    }));
                    // R8.2: resolve the clicked card by its stable illustId (never by stale DOM dataset index).
                    const startIdx = lightboxList.findIndex((x) => x.id === id);
                    if (startIdx < 0) return;
                    openUnifiedLightbox(lightboxList, startIdx, {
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
                // R8.7.1: when pending cards are split across paragraphs (each paragraph < 2), show one floor-level "⚡ 全部出图" button on the first paragraph that has pending cards.
                const pendingCountOfGroup = (group) => group.filter(({ item }) => item && !item.url && item.loading !== true && hasPromptText(item)).length;
                const floorPendingCount = resolvedItems.filter((item) => item && !item.url && item.loading !== true && hasPromptText(item)).length;
                let anyGroupHasDrawAll = false;
                for (const group of grouped.values()) {
                    if (pendingCountOfGroup(group) >= 2) { anyGroupHasDrawAll = true; break; }
                }
                const needFloorDrawAll = floorPendingCount >= 2 && !anyGroupHasDrawAll;
                let floorDrawAllPlaced = false;
                for (const [pIdx, group] of grouped.entries()) {
                    const html = group.map(({ item, idx }) => buildCardHtml(item, idx)).join('');
                    const existingTitles = group.map(({ item }) => String(item?.title || '').trim()).filter(Boolean);
                    const pendingCount = pendingCountOfGroup(group);
                    const forceShowDrawAll = needFloorDrawAll && !floorDrawAllPlaced && pendingCount >= 1;
                    if (forceShowDrawAll) floorDrawAllPlaced = true;
                    const wrap = createContainer(html, group.length, { anchorParagraph: pIdx, existingTitles, pendingCount, forceShowDrawAll });
                    paragraphs[pIdx].insertAdjacentElement('afterend', wrap);
                }
                return;
            }
        }

        const allHtml = resolvedItems.map((img, idx) => buildCardHtml(img, idx)).join('');
        const allTitles = resolvedItems.map((item) => String(item?.title || '').trim()).filter(Boolean);
        const allPendingCount = resolvedItems.filter((item) => item && !item.url && item.loading !== true && hasPromptText(item)).length;
        mesText.insertAdjacentElement('afterend', createContainer(allHtml, resolvedItems.length, { anchorParagraph: null, existingTitles: allTitles, pendingCount: allPendingCount }));
    },

    async onChatIllustrationRegenerated(mesId, oldItem, res, { replaceInPlace = true, prompt = '', rawPrompt = '' } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[mesId];
        if (!msg) return;
        msg.extra = msg.extra || {};
        msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
        const inheritedSwipe = oldItem.swipeId !== undefined && oldItem.swipeId !== null && Number.isInteger(Number(oldItem.swipeId))
            ? Number(oldItem.swipeId)
            : (Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0);
        const newEntry = {
            id: replaceInPlace ? oldItem.id : makeId('ci'),
            historyId: res?.historyId || res?.record?.id || '',
            diskPath: res?.diskPath || res?.record?.images?.[0]?.diskPath || res?.images?.[0]?.diskPath || '',
            title: oldItem.title || '场景插画',
            anchorParagraph: oldItem.anchorParagraph ?? 0,
            aspect: oldItem.aspect || '',
            framing: oldItem.framing || 'full',
            directorNote: oldItem.directorNote || '',
            loading: false,
            status: 'done',
            errorMsg: '',
            swipeId: inheritedSwipe,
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

    /** R8.7: draw one pending/error illustration card (keep prompt on failure, never delete the card). */
    async drawPendingChatIllustration(mesId, illustId, { forceRender = true } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg || !illustId) return false;
        // R8.7.1: per-card in-flight guard so rapid double clicks never submit generate() twice.
        if (!(this._chatIllustDrawingIds instanceof Set)) this._chatIllustDrawingIds = new Set();
        if (this._chatIllustDrawingIds.has(illustId)) return false;
        msg.extra = msg.extra || {};
        msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
        const target = msg.extra.cpsImages.find((x) => x && x.id === illustId);
        if (!target) return false;
        const prompt = String(target.positive || target.rawPrompt || '').trim();
        if (!prompt) return false;
        if (target.loading === true && target.status === 'loading') return false;
        const cfg = getChatIllustrationSettings();
        const aspect = String(target.aspect || '').trim();
        const aspectDims = cfg.autoAspectRatio !== false && aspect && PANEL_ASPECTS[aspect] ? PANEL_ASPECTS[aspect] : null;
        const framing = String(target.framing || 'full');
        const stripFacialPre = framing === 'lower_body' || framing === 'from_behind';
        const taskProfileId = resolveProfileIdForTask('chatIllustration');
        this._chatIllustDrawingIds.add(illustId);
        try {
            target.loading = true;
            target.status = 'loading';
            target.errorMsg = '';
            ctx.saveChatDebounced?.();
            this.renderChatMessageIllustrations(Number(mesId), { forceRender: Boolean(forceRender) });
            try {
                await this.generate?.({
                    overridePositive: prompt,
                    rawPrompt: target.rawPrompt || '',
                    ...(aspectDims ? { overrideWidth: aspectDims.w, overrideHeight: aspectDims.h } : {}),
                    ...(stripFacialPre ? { stripFacialPreWords: true } : {}),
                    overrideProfileId: taskProfileId || undefined,
                    disableDynamicState: true,
                    source: 'chat-illustration',
                    taskType: 'chatIllustration',
                    characterIds: Array.isArray(target.characterIds) ? target.characterIds : [],
                    outfitIds: Array.isArray(target.outfitIds) ? target.outfitIds : [],
                    silentPreview: true,
                    silentExternal: true,
                    returnResult: true,
                    onSuccess: (res) => {
                        const cur = msg.extra?.cpsImages?.find((x) => x && x.id === illustId);
                        if (!cur) return;
                        cur.loading = false;
                        cur.status = 'done';
                        cur.errorMsg = '';
                        cur.historyId = res?.historyId || res?.record?.id || '';
                        cur.diskPath = res?.diskPath || res?.record?.images?.[0]?.diskPath || res?.images?.[0]?.diskPath || cur.diskPath || '';
                        cur.seed = res?.seed ?? -1;
                        cur.profileId = res?.profileId || res?.record?.profileId || taskProfileId || '';
                        cur.rawPrompt = target.rawPrompt || cur.rawPrompt || '';
                        cur.width = res?.width || res?.record?.gen?.width || 0;
                        cur.height = res?.height || res?.record?.gen?.height || 0;
                        ctx.saveChatDebounced?.();
                        this.renderChatMessageIllustrations(Number(mesId), { forceRender: Boolean(forceRender) });
                    },
                });
                return true;
            } catch (err) {
                const cur = msg.extra?.cpsImages?.find((x) => x && x.id === illustId);
                if (cur) {
                    cur.loading = false;
                    cur.status = 'error';
                    cur.errorMsg = String(err?.message || err).slice(0, 120);
                    ctx.saveChatDebounced?.();
                    this.renderChatMessageIllustrations(Number(mesId), { forceRender: Boolean(forceRender) });
                    try { toast(`出图失败：${cur.errorMsg}（提示词已保留，可点击重试）`, 'warning'); } catch { /* ignore */ }
                }
                return false;
            }
        } finally {
            this._chatIllustDrawingIds.delete(illustId);
        }
    },

    /** R8.7: sequentially draw all pending/error illustration cards on a floor. */
    async drawAllPendingChatIllustrations(mesId, { forceRender = true } = {}) {
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg?.extra?.cpsImages) return 0;
        const currentSwipe = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        const targets = msg.extra.cpsImages.filter((x) => x
            && (x.swipeId === undefined || Number(x.swipeId) === currentSwipe)
            && x.loading !== true
            && (x.status === 'pending' || x.status === 'error')
            && Boolean(String(x.positive || '').trim() || String(x.rawPrompt || '').trim()));
        let drawn = 0;
        for (const card of targets) {
            const ok = await this.drawPendingChatIllustration(Number(mesId), card.id, { forceRender });
            if (ok) drawn += 1;
        }
        return drawn;
    },

    async runStoryboardForMessage(mesId, { forceCount = 0, targetParagraph = null, avoidTitles = [] } = {}) {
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
        const charIndex = buildStoryboardCharacterIndex(chars);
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
        const hasTargetParagraph = targetParagraph !== null && targetParagraph !== undefined && Number.isInteger(Number(targetParagraph));
        const targetP = hasTargetParagraph ? Math.max(0, Number(targetParagraph)) : -1;
        if (targetP >= 0) {
            // R8.1: "+" on a paragraph forces the storyboard to stay on that exact paragraph and avoid duplicate titles.
            const avoidList = (Array.isArray(avoidTitles) ? avoidTitles : []).map((t) => String(t || '').trim()).filter(Boolean);
            userPrompt = `${userPrompt}\n\n[TARGET PARAGRAPH LOCK] The reader clicked "+" to add ONE illustration anchored to paragraph P${targetP}. Draw a new moment from paragraph P${targetP} only. Set "anchorParagraph": ${targetP} for every returned item. Avoid reusing these existing illustration titles for this paragraph: ${avoidList.join(' / ') || '(none)'}. Return exactly 1 item.`;
        }
        if (cfg.autoMatchStagingRefs !== false) {
            const stagingRefs = matchLocalStagingReferences(cleanText, {
                posePresets: this.posePresets || [],
                scenePresets: this.scenePresets || [],
                style,
                maxTotal: 3,
                excludeSelectedPlays: cfg.referenceSelectedPlays === true,
            });
            if (stagingRefs) userPrompt = `${userPrompt}\n\n${stagingRefs}`;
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
        if (targetP >= 0) {
            // R8.1: hard-lock drift even if the AI ignores the prompt and answers anchorParagraph: 2.
            for (const item of items) item.anchorParagraph = targetP;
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

    /**
     * R8: debounced / streaming-aware auto illustration (or auto comic) scheduler.
     * Waits for non-streaming / anti-truncation continuation to settle (up to 25s),
     * dedupes by swipeId + content fingerprint, and rolls back on failures.
     */
    scheduleAutoIllustForMessage(mesId, { delayMs = 900, source = '' } = {}) {
        const cfg = getChatIllustrationSettings();
        if (!wantsAnyAuto(cfg)) return;
        if (String(source || '').toLowerCase() === 'extension') return;
        if (!this._autoIllustTimers) this._autoIllustTimers = new Map();
        const key = String(mesId);
        if (this._autoIllustTimers.has(key)) {
            clearTimeout(this._autoIllustTimers.get(key));
            this._autoIllustTimers.delete(key);
        }
        const startedAt = Date.now();
        const isHostGenerating = () => {
            try {
                if (typeof window !== 'undefined' && window.is_send_press) return true;
                const ctx0 = getSTContext();
                if (ctx0?.streamingProcessor) return true;
                if (typeof document !== 'undefined') {
                    const stopBtn = document.querySelector('[id="' + ['mes', 'stop'].join('_') + '"]');
                    if (stopBtn && !stopBtn.hidden && stopBtn.offsetParent !== null) {
                        const st = typeof getComputedStyle === 'function' ? getComputedStyle(stopBtn) : null;
                        if (!st || (st.display !== 'none' && st.visibility !== 'hidden')) return true;
                    }
                }
            } catch { /* ignore */ }
            return false;
        };
        const scheduleNext = (waitMs) => {
            if (Date.now() - startedAt > 25000) {
                this._autoIllustTimers.delete(key);
                return;
            }
            this._autoIllustTimers.set(key, setTimeout(run, waitMs));
        };
        const run = async () => {
            this._autoIllustTimers.delete(key);
            const latestCfg = getChatIllustrationSettings();
            if (!wantsAnyAuto(latestCfg)) return;
            const ctx = getSTContext();
            const msg = ctx?.chat?.[Number(mesId)];
            if (!msg || msg.is_user) return;
            if (isHostGenerating()) {
                scheduleNext(800);
                return;
            }
            const elig = isEligibleStoryMessage(msg, { manual: false });
            if (!elig.ok) return;
            const swipeId = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
            const sig = computeStoryFingerprint(elig.cleanText);
            const extra = msg.extra || {};
            const curLen = elig.cleanText.replace(/\s+/g, '').length;
            const isDoneFor = (doneSwipeRaw, doneSigRaw) => {
                const doneSwipe = Number(doneSwipeRaw);
                const doneSig = String(doneSigRaw || '');
                if (!Number.isInteger(doneSwipe) || doneSwipe !== swipeId) return false;
                if (!doneSig || doneSig === sig) return true;
                const doneLen = Number(String(doneSig).split(':')[0]) || 0;
                return curLen - doneLen < 60;
            };
            const wantIll = latestCfg.autoIllustOnReply !== undefined ? latestCfg.autoIllustOnReply === true : latestCfg.triggerMode === 'auto';
            const wantComic = latestCfg.autoComicOnReply !== undefined ? latestCfg.autoComicOnReply === true : latestCfg.triggerMode === 'auto_comic';
            const hasImgSuccess = Array.isArray(extra.cpsImages)
                && extra.cpsImages.some((x) => x && Number(x.swipeId) === swipeId && !x.loading && x.historyId);
            const hasComicSuccess = Array.isArray(extra.cpsComics)
                && extra.cpsComics.some((c) => c && Number(c.swipeId) === swipeId && !c.loading && String(c.status || '') !== 'error');
            const needIll = wantIll && !hasImgSuccess && !isDoneFor(extra.cpsAutoDoneSwipe, extra.cpsAutoDoneSig);
            const needComic = wantComic && !hasComicSuccess && !isDoneFor(extra.cpsAutoComicDoneSwipe, extra.cpsAutoComicDoneSig);
            if (!needIll && !needComic) return;
            if (needIll) {
                try {
                    await this.triggerChatIllustrationForMessage?.(Number(mesId), { auto: true, autoSig: sig });
                } catch (error) {
                    console.warn('[CPS] auto illustration failed:', error);
                    try { toast(`自动插图生成失败：${String(error?.message || error).slice(0, 80)}`, 'warning'); } catch { /* ignore */ }
                }
            }
            if (needComic) {
                try {
                    await this.triggerComicForMessage?.(Number(mesId), { auto: true, autoSig: sig });
                } catch (error) {
                    console.warn('[CPS] auto comic failed:', error);
                    try { toast(`自动漫画生成失败：${String(error?.message || error).slice(0, 80)}`, 'warning'); } catch { /* ignore */ }
                }
            }
        };
        this._autoIllustTimers.set(key, setTimeout(run, Math.max(0, Number(delayMs) || 900)));
    },

    async triggerChatIllustrationForMessage(mesId, {
        forceCount = 0,
        append = false,
        manual = false,
        auto = false,
        autoSig = '',
        forceRender = false,
        targetParagraph = null,
        avoidTitles = [],
        triggerBtn = null,
    } = {}) {
        // R8.1: lazily bind host listeners when triggered from RP float / "+" before any host init.
        if (!this._chatIllustBound) {
            try { this.initChatIllustrationHost?.(); } catch { /* ignore */ }
        }
        const restoreTriggerBtn = () => {
            if (!triggerBtn) return;
            try {
                triggerBtn.disabled = false;
                triggerBtn.classList.remove('is-busy');
                triggerBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
            } catch { /* ignore */ }
        };
        const key = String(mesId);
        if (this._chatIllustRunning?.has(key)) {
            if (manual || append || forceCount > 0 || triggerBtn) {
                try { toast('本楼正在规划插图中，请稍候', 'info'); } catch { /* ignore */ }
            }
            restoreTriggerBtn();
            return;
        }
        this._chatIllustRunning?.add(key);
        const ctx = getSTContext();
        const msg = ctx?.chat?.[Number(mesId)];
        if (!msg) {
            this._chatIllustRunning?.delete(key);
            restoreTriggerBtn();
            return;
        }
        const manualMode = Boolean(manual || append || forceCount > 0);
        const elig = isEligibleStoryMessage(msg, { manual: manualMode });
        if (!elig.ok) {
            this._chatIllustRunning?.delete(key);
            restoreTriggerBtn();
            if (manualMode) toast('当前楼层不是有效剧情正文，已取消生图。', 'warning');
            return;
        }
        const swipeId = Number.isInteger(Number(msg.swipe_id)) ? Number(msg.swipe_id) : 0;
        const curSig = String(autoSig || computeStoryFingerprint(elig.cleanText));
        if (auto && !manualMode) {
            const doneSwipe = Number(msg.extra?.cpsAutoDoneSwipe);
            const doneSig = String(msg.extra?.cpsAutoDoneSig || '');
            const hasSuccess = Array.isArray(msg.extra?.cpsImages)
                && msg.extra.cpsImages.some((x) => x && Number(x.swipeId) === swipeId && !x.loading && x.historyId);
            if (hasSuccess) { this._chatIllustRunning?.delete(key); return; }
            if (Number.isInteger(doneSwipe) && doneSwipe === swipeId) {
                if (!doneSig || doneSig === curSig) { this._chatIllustRunning?.delete(key); return; }
                const doneLen = Number(String(doneSig).split(':')[0]) || 0;
                const curLen = elig.cleanText.replace(/\s+/g, '').length;
                if (curLen - doneLen < 60) { this._chatIllustRunning?.delete(key); return; }
            }
        }
        const rollbackAutoDone = () => {
            if (!(auto && !manualMode)) return;
            if (!msg.extra) return;
            if (Number(msg.extra.cpsAutoDoneSwipe) !== swipeId) return;
            // R8.7: any prompt card (pending/error/done) for this swipe keeps auto-done state so we never burn storyboard tokens twice.
            const hasPromptCard = Array.isArray(msg.extra.cpsImages)
                && msg.extra.cpsImages.some((x) => x
                    && (x.swipeId === undefined || Number(x.swipeId) === swipeId)
                    && (String(x.positive || '').trim() || String(x.rawPrompt || '').trim()));
            if (hasPromptCard) return;
            delete msg.extra.cpsAutoDoneSwipe;
            delete msg.extra.cpsAutoDoneSig;
            ctx.saveChatDebounced?.();
        };
        if (forceRender) {
            msg.extra = msg.extra || {};
            msg.extra.cpsForceShow = true;
            ctx.saveChatDebounced?.();
        }
        const lockedParagraph = (targetParagraph !== null && targetParagraph !== undefined && Number.isInteger(Number(targetParagraph)))
            ? Math.max(0, Number(targetParagraph))
            : null;
        const wantsPlanning = Boolean(manual && append);
        let planningId = '';
        if (!(this._chatIllustBusy instanceof Map)) this._chatIllustBusy = new Map();
        if (wantsPlanning) this._chatIllustBusy.set(key, lockedParagraph);
        // R8.1 "+" 0ms feedback: busy button + planning skeleton before any await.
        if (triggerBtn) {
            try {
                triggerBtn.disabled = true;
                triggerBtn.classList.add('is-busy');
                triggerBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
            } catch { /* ignore */ }
        }
        if (wantsPlanning) {
            const lastParagraphIdx = (() => {
                try {
                    const el = this.findChatMessageEl?.(Number(mesId));
                    const pCount = el?.querySelectorAll('.mes_text p')?.length || 0;
                    if (pCount > 0) return pCount - 1;
                } catch { /* ignore */ }
                const lines = String(elig.cleanText || msg.mes || '').split(/\n+/).filter((x) => String(x).trim());
                return Math.max(0, lines.length - 1);
            })();
            msg.extra = msg.extra || {};
            msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
            planningId = makeId('ci');
            msg.extra.cpsImages.push({
                id: planningId,
                loading: true,
                planning: true,
                title: '正在规划本段分镜…',
                anchorParagraph: lockedParagraph !== null ? lockedParagraph : lastParagraphIdx,
                swipeId,
                createdAt: Date.now(),
            });
            const collapsedNow = msg.extra.cpsCollapsed !== undefined
                ? Boolean(msg.extra.cpsCollapsed)
                : Boolean(this.shouldDefaultCollapseMessage?.(Number(mesId), ctx.chat.length));
            if (collapsedNow || msg.extra.cpsCollapsed === true) msg.extra.cpsCollapsed = false;
            try { this.renderChatMessageIllustrations(mesId, { forceRender: true }); } catch { /* ignore */ }
            try { toast(`已开始规划本段补画 ${forceCount > 0 ? forceCount : 1} 张…`, 'info'); } catch { /* ignore */ }
            // R8.2: temporary planning skeleton must never be persisted via saveChatDebounced().
        }
        const dropPlanningEntry = () => {
            const list = msg.extra?.cpsImages;
            if (!planningId || !Array.isArray(list)) return false;
            const idx = list.findIndex((x) => x?.id === planningId);
            if (idx < 0) { planningId = ''; return false; }
            list.splice(idx, 1);
            planningId = '';
            return true;
        };
        try {
            if (!this.characters?.length && !this.outfits?.length) {
                await this.reloadWardrobeData?.().catch(() => {});
            }
            const { items } = await this.withBusy('规划正文插图分镜', () => this.runStoryboardForMessage(mesId, {
                forceCount,
                targetParagraph: lockedParagraph,
                avoidTitles,
            }));
            if (!Array.isArray(items) || !items.length) {
                if (dropPlanningEntry()) this.renderChatMessageIllustrations(mesId, { forceRender: true });
                if (manualMode) toast('本楼未检测到可绘制的有效剧情画面（或分镜被上游拦截），已跳过生图。', 'info');
                return;
            }
            if (lockedParagraph !== null) {
                // R8.1: hard lock again at submission boundary (covers custom/stubbed storyboard providers).
                for (const entry of items) {
                    if (entry && entry.item) entry.item.anchorParagraph = lockedParagraph;
                }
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
            if (auto && !manualMode) {
                // R8: only mark swipe as done after storyboard yielded valid drawable items (real submission).
                msg.extra.cpsAutoDoneSwipe = swipeId;
                msg.extra.cpsAutoDoneSig = curSig;
                ctx.saveChatDebounced?.();
            }
            msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];

            // R8.7: immediately create persistent pending cards with prompts (never lose prompts on offline/refresh fail).
            const placeholders = items.map((entry) => {
                const ph = {
                    id: makeId('ci'),
                    loading: false,
                    status: 'pending',
                    errorMsg: '',
                    title: entry.item.title || '场景插画',
                    anchorParagraph: entry.item.anchorParagraph ?? 0,
                    aspect: entry.item.aspect || '',
                    directorNote: entry.item.directorNote || '',
                    framing: entry.framing || 'full',
                    positive: entry.prompt,
                    rawPrompt: entry.rawPrompt || '',
                    characterIds: entry.characterIds,
                    outfitIds: entry.outfitIds,
                    swipeId,
                    createdAt: Date.now(),
                };
                return { ph, entry };
            });
            const planningIndex = planningId
                ? msg.extra.cpsImages.findIndex((x) => x?.id === planningId)
                : -1;
            if (planningIndex >= 0) {
                // R8.1: replace the planning skeleton in place with draw skeletons.
                planningId = '';
                msg.extra.cpsImages.splice(planningIndex, 1, ...placeholders.map((p) => p.ph));
            } else {
                for (const { ph } of placeholders) msg.extra.cpsImages.push(ph);
            }
            ctx.saveChatDebounced?.();
            this.renderChatMessageIllustrations(mesId, { forceRender: Boolean(forceRender) });
            if (cfg.autoSubmitComfy === false) {
                try { toast(`已生成 ${placeholders.length} 张分镜提示词卡片，点击卡片即可出图`, 'success'); } catch { /* ignore */ }
                return;
            }
            for (const { ph } of placeholders) {
                if (!msg.extra.cpsImages.some((x) => x && x.id === ph.id)) continue; // cancelled by user
                await this.drawPendingChatIllustration(Number(mesId), ph.id, { forceRender: Boolean(forceRender) });
            }
        } catch (error) {
            if (dropPlanningEntry()) {
                try { this.renderChatMessageIllustrations(mesId, { forceRender: true }); } catch { /* ignore */ }
            }
            rollbackAutoDone();
            if (auto && !manualMode) {
                console.warn('[CPS] auto illustration failed:', error);
                try { toast(`自动插图生成失败：${String(error?.message || error).slice(0, 80)}`, 'warning'); } catch { /* ignore */ }
            } else if (manualMode) {
                try { toast(`本段补画失败：${String(error?.message || error).slice(0, 80)}`, 'warning'); } catch { /* ignore */ }
            }
            this.reportError?.(error, '规划正文插图失败');
        } finally {
            if (planningId) {
                try {
                    const list = msg?.extra?.cpsImages;
                    const idx = Array.isArray(list) ? list.findIndex((x) => x?.id === planningId) : -1;
                    planningId = '';
                    if (idx >= 0) {
                        list.splice(idx, 1);
                        this.renderChatMessageIllustrations(mesId, { forceRender: true });
                    }
                } catch { /* ignore */ }
            }
            this._chatIllustRunning?.delete(key);
            if (this._chatIllustBusy instanceof Map) this._chatIllustBusy.delete(key);
            restoreTriggerBtn();
            // Reset the freshly rendered "+" button too (re-render replaced the original triggerBtn node).
            try {
                if (typeof document !== 'undefined') {
                    document.querySelectorAll(`.mes[mesid="${Number(mesId)}"] .cps-chat-illust-add.is-busy`).forEach((b) => {
                        b.disabled = false;
                        b.classList.remove('is-busy');
                        b.innerHTML = '<i class="fa-solid fa-plus"></i>';
                    });
                }
            } catch { /* ignore */ }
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
        const customPromptMap = getSettings?.()?.customPrompts || {};
        const effectiveSystemPrompt = String(customPromptMap['chatIllustration:system'] || '').trim()
            || COMFY_PROMPT_DEFAULTS['chatIllustration:system']
            || DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT;
        const effectiveUserPrompt = String(customPromptMap['chatIllustration:user'] || '').trim()
            || COMFY_PROMPT_DEFAULTS['chatIllustration:user']
            || DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT;
        const varChips = CHAT_ILLUST_TEMPLATE_VARS.map((v) => `<button type="button" class="cps-token-chip" data-action="ci-insert-var" data-var="${htmlValue(v.token)}" title="点击插入变量">${htmlValue(v.token)} <b>${htmlValue(v.label)}</b></button>`).join('');
        return this.settingsSection('chat-illustration', '聊天自然插图与多宫格漫画', '在酒馆 AI 回复中自然嵌入插图与多宫格剧情漫画；关闭时零 DOM 改动、零 AI 请求；绝不污染 chat.mes 上下文。', `
            <div class="cps-trigger-row">
                <label class="cps-switch">
                    <input type="checkbox" id="cps-ci-enabled" data-ci-bind="enabled" ${cfg.enabled ? 'checked' : ''}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-trigger-copy">
                    <b>启用聊天自然插图</b>
                    <span class="cps-meta">总开关同时控制楼层插图与楼层漫画入口与自动生成；关闭时两者均隐藏、零请求。也可在工作台顶栏点击快捷开关灯随时启停。</span>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field cps-field-note">
                    <label>自动生成开关</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoIllustOnReply" ${wantsAutoIllust(cfg) ? 'checked' : ''}><span>随正文自动生成插图</span></label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoComicOnReply" ${wantsAutoComic(cfg) ? 'checked' : ''}><span>随正文自动生成多宫格漫画</span></label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoSubmitComfy" ${cfg.autoSubmitComfy !== false ? 'checked' : ''}><span>分镜出词后自动提交 ComfyUI 出图（关闭则仅生成待出图提示词框，点击卡片再画；断连/失败始终保留提示词不丢失）</span></label>
                    <span class="cps-meta">两项可独立开启；全关即仅手动点击楼层画笔/漫画图标触发。</span>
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
                <div class="cps-field cps-field-note">
                    <label>动态画幅</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoAspectRatio" ${cfg.autoAspectRatio !== false ? 'checked' : ''}><span>按构图自动匹配正文插图画幅（2:3 / 3:2 / 1:1 / 3:4 / 4:3；关闭则沿用档案宽高）</span></label>
                </div>
                <div class="cps-field cps-field-note">
                    <label>构图关键词参考</label>
                    <label class="cps-check"><input type="checkbox" data-ci-bind="autoMatchStagingRefs" ${cfg.autoMatchStagingRefs !== false ? 'checked' : ''}><span>分镜时按正文关键词自动匹配本地动作/场景预设与状态栏玩法库（最多 3 条参考）</span></label>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-comic-count">漫画默认格数</label>
                    <select id="cps-ci-comic-count" class="cps-input cps-select" data-ci-bind="comicPanelCount">
                        ${[2, 4, 6, 8, 10].map((n) => `<option value="${n}" ${Number(cfg.comicPanelCount) === n ? 'selected' : ''}>${n} 格漫画${n === 4 ? '（默认）' : ''}</option>`).join('')}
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
                        <option value="panels" ${cfg.comicRenderMode === 'panels' ? 'selected' : ''}>模式 A：逐格高清分镜 + Canvas 合成（默认）</option>
                        <option value="single" ${cfg.comicRenderMode === 'single' ? 'selected' : ''}>模式 B：单图极速分页 + Canvas 气泡叠加</option>
                        <option value="native" ${cfg.comicRenderMode === 'native' ? 'selected' : ''}>模式 C：MOSS 原生连贯漫画（自带中文对白与拟声词）</option>
                    </select>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-comic-aspect-strategy">逐格尺寸策略</label>
                    <select id="cps-ci-comic-aspect-strategy" class="cps-input cps-select" data-ci-bind="comicAspectStrategy">
                        <option value="auto-layout" ${cfg.comicAspectStrategy !== 'ai' && cfg.comicAspectStrategy !== 'profile' ? 'selected' : ''}>自动贴合版式格子比例（推荐）</option>
                        <option value="ai" ${cfg.comicAspectStrategy === 'ai' ? 'selected' : ''}>由分镜 AI 决定比例</option>
                        <option value="profile" ${cfg.comicAspectStrategy === 'profile' ? 'selected' : ''}>统一使用漫画档案默认尺寸</option>
                    </select>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-comic-art-style">默认漫画画风</label>
                    <select id="cps-ci-comic-art-style" class="cps-input cps-select" data-ci-bind="comicArtStyle">
                        ${listComicArtStyles(cfg.comicCustomArtStyles || []).map((st) => `<option value="${htmlValue(st.id)}" ${String(cfg.comicArtStyle || 'profile') === st.id ? 'selected' : ''}>${htmlValue(st.label || st.id)}</option>`).join('')}
                    </select>
                </div>
                <div class="cps-field cps-field-note">
                    <label>画风说明</label>
                    <span class="cps-meta">画风在生图请求时临时替换正/负面固定词（保留档案开头触发词），绝不改写已保存档案；工坊内可逐画风微调。</span>
                </div>
                <div class="cps-field cps-field-note">
                    <label>台词与分镜</label>
                    <span class="cps-meta">模式 C 会自动保留中文双引号台词与标点，并同步剥离防文字短语。</span>
                </div>
            </div>
            <div class="cps-settings-grid cps-settings-grid-3">
                <div class="cps-field">
                    <label for="cps-ci-comic-filter">后期色调滤镜（Canvas 实时预览，不重绘）</label>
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
                <textarea id="cps-ci-sys" class="cps-input cps-textarea-sm" rows="4" data-ci-bind="systemPrompt">${htmlValue(effectiveSystemPrompt)}</textarea>
            </div>
            <div class="cps-field">
                <label for="cps-ci-user">分镜 User 提示词</label>
                <textarea id="cps-ci-user" class="cps-input cps-textarea-sm" rows="4" data-ci-bind="userPrompt">${htmlValue(effectiveUserPrompt)}</textarea>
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
        try { resetComfyPrompt('chatIllustration:system'); resetComfyPrompt('chatIllustration:user'); } catch { /* ignore */ }
        this.refreshPromptHubCardSummaries?.();
        this.renderSettings?.();
        toast('已恢复聊天自然插图内置默认分镜提示词。', 'success');
    },
};
