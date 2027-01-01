/**
 * SillyTavern integration helpers:
 *  - read recent chat / latest message / character name
 *  - call the currently selected SillyTavern LLM through generateQuietPrompt
 *  - optional OpenAI-compatible translation endpoint
 *  - import a generated image as a SillyTavern chat media message
 *
 * Host API signatures were checked against SillyTavern 1.18.0 public source
 * (`getContext().generateQuietPrompt`, `/api/images/upload`, `extra.media`).
 * They remain version-sensitive; the README lists the live gates.
 */
import { cleanLlmTagOutput, normalizeTagKey } from './promptParser.js';
import {
    getTranslationSettings,
    getApiProfiles,
    getAiRoutingSettings,
    getAiPromptPresetSettings,
    normalizeTranslationSettings,
} from './profileManager.js';
import { BUILTIN_PROMPT_FRAMING, BUILTIN_PREFILL_MESSAGES } from './promptDefaults.js';
import {
    buildStoryPromptSystemPrompt,
    buildStoryPromptUserPrompt,
    parseStoryPromptResponse,
} from './extractPrompts.js';

export class IntegrationError extends Error {
    constructor(message, options = {}) {
        const { code = 'integration', hint = '', cause = null, ...rest } = options && typeof options === 'object' ? options : {};
        super(message);
        this.name = 'IntegrationError';
        this.code = code;
        this.hint = hint;
        if (cause) this.cause = cause;
        // Preserve structured metadata (status / url / details / ...) so retry
        // classification and UI diagnostics can inspect HTTP status codes.
        for (const [key, value] of Object.entries(rest)) {
            if (value !== undefined) this[key] = value;
        }
    }
}

export function getSTContext() {
    try {
        if (typeof SillyTavern !== 'undefined' && SillyTavern?.getContext) {
            return SillyTavern.getContext();
        }
    } catch (error) {
        console.warn('[Comfy Prompt Studio] getContext failed', error);
    }
    return null;
}

function stripHtml(value) {
    return String(value ?? '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
}

export function getCharacterName() {
    const ctx = getSTContext();
    if (!ctx) return '角色';
    if (ctx.groupId) {
        const group = Array.isArray(ctx.groups) ? ctx.groups.find((item) => String(item.id) === String(ctx.groupId)) : null;
        return group?.name || '群聊角色';
    }
    if (ctx.name2) return String(ctx.name2);
    const character = Array.isArray(ctx.characters) && ctx.characterId !== undefined
        ? ctx.characters[ctx.characterId]
        : null;
    return character?.name || '角色';
}

/**
 * Reads the currently active SillyTavern character card / group chat.
 *
 * The binding key never uses the volatile `characterId` array index:
 *  - single chat: `card:${char.avatar}` (falls back to `card:${char.name}`)
 *  - group chat:  `group:${groupId}`
 *  - no context:  `''`
 *
 * @returns {{cardKey: string, cardName: string, kind: 'card'|'group'|'none', avatar: string}}
 */
export function getActiveStCardInfo() {
    const ctx = getSTContext();
    if (!ctx) return { cardKey: '', cardName: '', kind: 'none', avatar: '' };
    const gid = ctx.groupId;
    if (gid !== null && gid !== undefined && String(gid).trim() !== '') {
        const idText = String(gid).trim();
        const group = Array.isArray(ctx.groups)
            ? ctx.groups.find((item) => String(item?.id) === idText)
            : null;
        const groupName = String(group?.name || '').trim() || '群聊';
        return { cardKey: `group:${idText}`, cardName: groupName, kind: 'group', avatar: '' };
    }
    let character = null;
    if (Array.isArray(ctx.characters) && ctx.characterId !== undefined && ctx.characterId !== null) {
        character = ctx.characters[ctx.characterId] || null;
    }
    const avatar = String(character?.avatar || '').trim();
    const charName = String(character?.name || '').trim();
    const fallbackName = String(ctx.name2 || '').trim();
    const name = charName || fallbackName;
    const keyPart = avatar || charName || fallbackName;
    if (!keyPart) return { cardKey: '', cardName: name || '未选择角色卡', kind: 'none', avatar: '' };
    return {
        cardKey: `card:${keyPart}`,
        cardName: name || keyPart,
        kind: 'card',
        avatar,
    };
}

/**
 * Subscribes to SillyTavern character-card / chat switches.
 * Listens to CHAT_CHANGED and (when available) CHARACTER_SELECTED.
 * @param {(info: object, args: any[]) => void} handler
 * @returns {() => void} unsubscribe
 */
export function subscribeStCardChanges(handler) {
    const ctx = getSTContext();
    const source = ctx?.eventSource;
    if (!source || typeof source.on !== 'function' || typeof handler !== 'function') {
        return () => {};
    }
    const types = ctx.eventTypes || ctx.event_types || {};
    const chatChanged = types.CHAT_CHANGED ?? 'chat_changed';
    const characterSelected = types.CHARACTER_SELECTED ?? 'character_selected';
    const events = [chatChanged];
    if (characterSelected && characterSelected !== chatChanged) events.push(characterSelected);
    const listener = (...args) => {
        try {
            handler(getActiveStCardInfo(), args);
        } catch (error) {
            console.warn('[Comfy Prompt Studio] card change handler failed', error);
        }
    };
    for (const eventName of events) {
        try {
            source.on(eventName, listener);
        } catch (error) {
            console.warn('[Comfy Prompt Studio] subscribe card event failed', eventName, error);
        }
    }
    return () => {
        for (const eventName of events) {
            try {
                if (typeof source.off === 'function') source.off(eventName, listener);
                else if (typeof source.removeListener === 'function') source.removeListener(eventName, listener);
            } catch {
                // ignore unsubscribe errors
            }
        }
    };
}

export function getLatestChatMessageText() {
    const ctx = getSTContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    for (let index = chat.length - 1; index >= 0; index -= 1) {
        const message = chat[index];
        if (!message || typeof message.mes !== 'string' || !message.mes.trim()) continue;
        if (message.is_system) continue;
        return stripHtml(message.mes);
    }
    return '';
}

/** R8.3: strip reasoning/draft/table noise blocks (including unclosed tail) before excerpting chat. */
export function stripStoryNoiseBlocks(text) {
    let s = String(text || '');
    for (const tag of ['think', 'thought', 'thinking', 'reasoning', 'draft', 'cot', 'plan', 'tableEdit', 'UpdateVariable', 'details']) {
        const closed = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${tag}>`, 'gi');
        s = s.replace(closed, ' ');
        const open = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*$`, 'i');
        s = s.replace(open, ' ');
    }
    return s;
}

export function getRecentChatExcerpt(count = 6, { maxChars = 9000 } = {}) {
    const ctx = getSTContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const limit = Math.max(1, Math.min(50, Number(count) || 6));
    const picked = [];
    for (let index = chat.length - 1; index >= 0 && picked.length < limit; index -= 1) {
        const message = chat[index];
        if (!message || typeof message.mes !== 'string' || !message.mes.trim()) continue;
        if (message.is_system) continue;
        const speaker = message.is_user ? (ctx.name1 || 'User') : (message.name || getCharacterName());
        const text = stripHtml(stripStoryNoiseBlocks(message.mes)).slice(0, 1400);
        picked.push({ speaker, text, isUser: Boolean(message.is_user) });
    }
    picked.reverse();
    let excerpt = '';
    for (const item of picked) {
        const block = `${item.speaker}：${item.text}`;
        if (excerpt.length + block.length > maxChars) break;
        excerpt += `${excerpt ? '\n\n' : ''}${block}`;
    }
    return {
        excerpt,
        messages: picked,
        characterName: getCharacterName(),
        chatLength: chat.length,
    };
}

export function hasChatContext() {
    const ctx = getSTContext();
    return Boolean(ctx && Array.isArray(ctx.chat) && ctx.chat.length > 0);
}

export function getHostFeatureStatus() {
    const ctx = getSTContext();
    return {
        hasContext: Boolean(ctx),
        hasChat: Boolean(ctx && Array.isArray(ctx.chat)),
        hasQuietPrompt: Boolean(ctx && typeof ctx.generateQuietPrompt === 'function'),
        hasImageUpload: Boolean(ctx && typeof ctx.getRequestHeaders === 'function'),
        hasAddMessage: Boolean(ctx && typeof ctx.addOneMessage === 'function'),
        characterName: getCharacterName(),
        onlineStatus: ctx?.onlineStatus || '',
        mainApi: ctx?.mainApi || '',
        messageCount: Array.isArray(ctx?.chat) ? ctx.chat.length : 0,
    };
}

function noLlmError() {
    return new IntegrationError('当前酒馆上下文没有可用的 generateQuietPrompt。请确认酒馆已连接 LLM 且版本不低于 1.12。', {
        code: 'no-llm',
        hint: '这个功能调用的是酒馆当前选择的 LLM，不会读取 API Key，也不会绕过酒馆的连接设置。',
    });
}

/**
 * Calls SillyTavern's quiet generation. No chat message is created.
 * @returns {Promise<string>}
 */
export async function generateWithSTLLM(prompt, { responseLength = 400, quietName = 'Comfy Prompt Studio' } = {}) {
    const ctx = getSTContext();
    if (!ctx || typeof ctx.generateQuietPrompt !== 'function') {
        throw noLlmError();
    }
    try {
        const raw = await ctx.generateQuietPrompt({
            quietPrompt: String(prompt ?? ''),
            quietName,
            skipWIAN: true,
            responseLength,
            removeReasoning: true,
            trimToSentence: true,
        });
        return String(raw ?? '').trim();
    } catch (error) {
        if (error?.name === 'AbortError') {
            throw new IntegrationError('酒馆 LLM 调用被中止。', { code: 'aborted', cause: error });
        }
        throw new IntegrationError(`调用酒馆 LLM 失败：${error?.message || error}`, {
            code: 'llm',
            hint: '请确认酒馆当前连接正常、模型可用，并且没有在生成中打开本工作台。',
            cause: error,
        });
    }
}

function buildSystemInstruction(config) {
    const configured = String(config?.systemPrompt || '').trim();
    return configured || 'Return only comma-separated Danbooru tags in English. No explanations, no quotes, no markdown.';
}

/* -------------------------------------------------------------------------- */
/* Global AI routing / secondary API URL resolution                           */
/* -------------------------------------------------------------------------- */

export const AI_PATH_MODES = ['auto', 'none', 'v1'];
const VERSION_SEGMENT_RE = /\/v\d+(?:\.\d+)?(?:beta|alpha)?\d*(?:\/|$)/i;
const PATH_NOT_FOUND_RE = /not\s*found|no\s+route|cannot\s+(?:get|post)|invalid\s+path|unknown\s+path|endpoint.*(?:not|invalid)|接口不存在|路径不存在/i;

function trimTrailingSlashes(value) {
    return String(value ?? '').trim().replace(/\/+$/, '');
}

function buildEndpointCandidate(style, baseWithPath, basePath) {
    if (style === 'v1') {
        const alreadyVersioned = VERSION_SEGMENT_RE.test(basePath);
        const prefix = alreadyVersioned ? baseWithPath : `${baseWithPath}/v1`;
        return { style: 'v1', modelsUrl: `${prefix}/models`, chatUrl: `${prefix}/chat/completions` };
    }
    return { style: 'none', modelsUrl: `${baseWithPath}/models`, chatUrl: `${baseWithPath}/chat/completions` };
}

/**
 * Resolves the `/models` and `/chat/completions` endpoints from a user-entered
 * Base URL (or a full chat/models endpoint).
 *
 * Rules:
 *  - A full path ending in `/chat/completions` or `/models` is kept, and its
 *    sibling endpoint is derived (never double-appended).
 *  - An explicit version segment (`/v1`, `/v1beta`, `/v2`, ...) is appended to.
 *  - Otherwise `pathMode` decides: `none` → `{base}/models`, `v1` →
 *    `{base}/v1/models`, `auto` → tries the remembered `preferredStyle` first
 *    (default `/v1`), then the other one as a 404 fallback.
 */
export function resolveApiEndpoints({ apiUrl, pathMode = 'auto', preferredStyle = '' } = {}) {
    const raw = trimTrailingSlashes(apiUrl);
    if (!raw) {
        return { ok: false, error: '副 API 地址为空。', hint: '在设置页填写 Base URL，例如 https://example.com 或 https://example.com/v1。' };
    }
    let parsed;
    try {
        parsed = new URL(raw);
    } catch {
        return { ok: false, error: `副 API 地址格式不正确：${raw}`, hint: '地址需要以 http:// 或 https:// 开头。' };
    }
    if (!/^https?:$/i.test(parsed.protocol)) {
        return { ok: false, error: `副 API 地址只支持 http/https：${raw}` };
    }
    const mode = AI_PATH_MODES.includes(pathMode) ? pathMode : 'auto';
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const baseWithPath = `${parsed.origin}${cleanPath}`;
    const preferred = ['none', 'v1'].includes(preferredStyle) ? preferredStyle : '';
    const finish = (candidates, extra = {}) => {
        const unique = [];
        const seen = new Set();
        for (const candidate of candidates) {
            if (seen.has(candidate.modelsUrl)) continue;
            seen.add(candidate.modelsUrl);
            unique.push(candidate);
        }
        return {
            ok: true,
            input: raw,
            baseUrl: baseWithPath,
            basePath: cleanPath,
            mode,
            preferredStyle: preferred,
            candidates: unique,
            style: unique[0].style,
            modelsUrl: unique[0].modelsUrl,
            chatUrl: unique[0].chatUrl,
            ...extra,
        };
    };
    if (/\/chat\/completions$/i.test(cleanPath)) {
        const parent = cleanPath.replace(/\/chat\/completions$/i, '');
        const parentUrl = `${parsed.origin}${parent}`;
        return finish([{ style: 'explicit', modelsUrl: `${parentUrl}/models`, chatUrl: `${parsed.origin}${cleanPath}` }], { fullPath: 'chat', explicitVersion: VERSION_SEGMENT_RE.test(cleanPath) });
    }
    if (/\/models$/i.test(cleanPath)) {
        const parent = cleanPath.replace(/\/models$/i, '');
        const parentUrl = `${parsed.origin}${parent}`;
        return finish([{ style: 'explicit', modelsUrl: `${parsed.origin}${cleanPath}`, chatUrl: `${parentUrl}/chat/completions` }], { fullPath: 'models', explicitVersion: VERSION_SEGMENT_RE.test(cleanPath) });
    }
    if (VERSION_SEGMENT_RE.test(cleanPath)) {
        return finish([{ style: 'explicit', modelsUrl: `${baseWithPath}/models`, chatUrl: `${baseWithPath}/chat/completions` }], { fullPath: '', explicitVersion: true });
    }
    if (mode === 'none') return finish([buildEndpointCandidate('none', baseWithPath, cleanPath)], { fullPath: '', explicitVersion: false });
    if (mode === 'v1') return finish([buildEndpointCandidate('v1', baseWithPath, cleanPath)], { fullPath: '', explicitVersion: false });
    const order = preferred === 'none' ? ['none', 'v1'] : ['v1', 'none'];
    return finish(order.map((style) => buildEndpointCandidate(style, baseWithPath, cleanPath)), { fullPath: '', explicitVersion: false });
}

export function formatApiEndpointsPreview(resolved) {
    if (!resolved?.ok) return resolved?.error || '副 API 地址格式不正确。';
    const suffix = resolved.candidates.length > 1 ? '（自动探测：404 时自动回退另一种路径）' : '';
    return `模型接口：${resolved.modelsUrl} ｜ 对话接口：${resolved.chatUrl}${suffix}`;
}

export const AI_FEATURES = Object.freeze([
    {
        key: 'storyPrompt',
        label: '剧情生词',
        hint: '读取近期聊天与角色/衣柜库，生成当前剧情对应的画面提示词。',
    },
    {
        key: 'chatIllustration',
        label: '正文自然插图分镜',
        hint: '解析酒馆 AI 回复，规划自然插图位置与分镜提示词（严禁改写已有角色外貌）。',
    },
    {
        key: 'chatComic',
        label: '剧情多宫格漫画分镜',
        hint: '将剧情改编为多宫格漫画分镜，可独立指定高输出 / 低审查模型。',
    },
    {
        key: 'extractWardrobe',
        label: '世界书 / 角色卡提取',
        hint: '从世界书或 TavernDB 数据库提取人衣分离的角色与服装预设。',
    },
    {
        key: 'dbAssetSync',
        label: '数据库外貌 / 穿搭自动转译',
        hint: 'TavernDB 数据库角色与穿搭条目的自动中译英转译。',
    },
    {
        key: 'vlmVision',
        label: '以图反推建角与拆衣',
        hint: '多模态视觉模型：上传参考图反推角色外貌、身材与服装。',
    },
    {
        key: 'playLibraryTranslate',
        label: '状态栏 458 玩法库构图转译',
        hint: '将状态栏玩法库条目转译为 Comfy 构图动作提示词。',
    },
    {
        key: 'translateRewrite',
        label: '中文译入 / 翻译与 AI 局部改写',
        hint: '涵盖编辑区中文译入、AI 局部改写、一键翻译 Tag 与固定提示词一键翻译。',
    },
    {
        key: 'stylePolishSplit',
        label: '风格转换 / 润色 / 散词融句 / 拆槽',
        hint: '涵盖 MOSS/Tag/Anima/NAI 风格互转、一键润色、散词融句与 AI 精准拆槽。',
    },
    {
        key: 'aiCompose',
        label: 'AI 辅助选词',
        hint: '从已有标签库中按剧情挑选合适标签。',
    },
    {
        key: 'aiAssistant',
        label: '插件 AI 助手',
        hint: '主页全能管家，支持检索本地 Tag、预设库与可选酒馆世界书并直接修改插件内容。',
    },
]);

const ST_PRESET_HOST_PLACEHOLDER_IDS = new Set([
    'chatHistory',
    'worldInfoBefore',
    'worldInfoAfter',
    'worldInfo',
    'personaDescription',
    'charDescription',
    'charPersonality',
    'scenario',
    'dialogueExamples',
]);

function getStChatPresetContainers() {
    const out = [];
    const push = (obj) => { if (obj && typeof obj === 'object' && !out.includes(obj)) out.push(obj); };
    try {
        const ctx = getSTContext();
        push(ctx?.chatCompletionSettings);
        push(ctx?.oaiSettings);
        push(ctx?.oai_settings);
    } catch {}
    try { push(typeof window !== 'undefined' ? window?.oai_settings : null); } catch {}
    try { push(typeof window !== 'undefined' ? window?.chatCompletionSettings : null); } catch {}
    try { push(typeof globalThis !== 'undefined' ? globalThis?.oai_settings : null); } catch {}
    return out;
}

function getStPresetMapFromContainer(container) {
    if (!container || typeof container !== 'object') return null;
    for (const key of ['preset_settings_openai', 'presetSettingsOpenai', 'presets']) {
        const map = container[key];
        if (map && typeof map === 'object' && !Array.isArray(map)) return map;
    }
    return null;
}

function getStActivePresetNameFromContainers() {
    for (const c of getStChatPresetContainers()) {
        for (const key of ['preset_name', 'presetName', 'current_preset_name', 'activePresetName']) {
            const val = c?.[key];
            if (typeof val === 'string' && val.trim()) return val.trim();
        }
    }
    return '';
}

function getStPromptManager() {
    try {
        const ctx = getSTContext();
        if (ctx && typeof ctx.getPresetManager === 'function') {
            const pm = ctx.getPresetManager('openai');
            if (pm) return pm;
        }
    } catch { /* ignore */ }
    return null;
}

/**
 * Lists available SillyTavern Chat Completion preset names and the active preset.
 * Tolerates multiple host layouts (PresetManager, oai_settings, chatCompletionSettings).
 */
export async function listSillyTavernChatPresets() {
    const names = new Set();
    const containers = getStChatPresetContainers();
    for (const c of containers) {
        const map = getStPresetMapFromContainer(c);
        if (map) {
            for (const [name, val] of Object.entries(map)) {
                if (val && typeof val === 'object') names.add(String(name));
            }
        }
    }
    let active = getStActivePresetNameFromContainers();
    const pm = getStPromptManager();
    if (pm) {
        try {
            let list = null;
            if (typeof pm.getPresetList === 'function') list = await pm.getPresetList();
            else if (typeof pm.getPresetListSync === 'function') list = pm.getPresetListSync();
            if (Array.isArray(list)) {
                for (const item of list) {
                    const n = typeof item === 'string' ? item : (item?.name || item?.presetName || '');
                    if (n) names.add(String(n));
                }
            }
        } catch { /* ignore */ }
        try {
            if (!active && typeof pm.getActivePresetName === 'function') active = String(await pm.getActivePresetName() || '').trim();
            if (!active && typeof pm.getPresetName === 'function') active = String(await pm.getPresetName() || '').trim();
            if (!active && typeof pm.activePreset === 'string') active = pm.activePreset.trim();
            if (!active && pm.activePreset?.name) active = String(pm.activePreset.name).trim();
        } catch { /* ignore */ }
    }
    const presets = Array.from(names).sort((a, b) => a.localeCompare(b, 'zh'));
    return {
        ok: presets.length > 0,
        presets,
        active,
        error: presets.length ? '' : '未检测到酒馆 Chat Completion 预设（请检查酒馆版本或预设容器）',
    };
}

function normalizeStPromptOrder(promptOrder) {
    const list = [];
    const eat = (arr) => {
        if (!Array.isArray(arr)) return;
        for (const item of arr) {
            if (!item || typeof item !== 'object') continue;
            const identifier = String(item.identifier || item.id || '').trim();
            if (!identifier) continue;
            list.push({ identifier, enabled: item.enabled !== false });
        }
    };
    if (Array.isArray(promptOrder)) {
        if (promptOrder.some((x) => x && typeof x === 'object' && (x.identifier || x.id))) eat(promptOrder);
        else {
            const groups = promptOrder.filter((g) => g && typeof g === 'object' && Array.isArray(g.order));
            if (groups.length) {
                const preferred = groups.find((g) => String(g.character_id) === '100001') || groups[0];
                eat(preferred.order);
            }
        }
    }
    return list;
}

async function readStPresetObject(presetName = '') {
    const wanted = String(presetName || '').trim();
    let active = getStActivePresetNameFromContainers();
    const pm = getStPromptManager();
    if (!active && pm) {
        try {
            if (typeof pm.getActivePresetName === 'function') active = String(await pm.getActivePresetName() || '').trim();
            else if (typeof pm.activePreset === 'string') active = pm.activePreset.trim();
            else if (pm.activePreset?.name) active = String(pm.activePreset.name).trim();
        } catch { /* ignore */ }
    }
    const nameToUse = wanted || active;
    for (const c of getStChatPresetContainers()) {
        const map = getStPresetMapFromContainer(c);
        if (map) {
            if (nameToUse && map[nameToUse] && typeof map[nameToUse] === 'object') return { preset: map[nameToUse], name: nameToUse };
            if (!nameToUse) {
                const first = Object.entries(map).find(([, v]) => v && typeof v === 'object');
                if (first) return { preset: first[1], name: first[0] };
            }
        }
    }
    if (pm && nameToUse) {
        for (const method of ['getPreset', 'getCompletionPresetByName', 'readPreset', 'getPresetByName']) {
            if (typeof pm[method] !== 'function') continue;
            try {
                const res = await pm[method](nameToUse);
                if (res && typeof res === 'object') return { preset: res, name: nameToUse };
            } catch { /* try next */ }
        }
    }
    return { preset: null, name: nameToUse };
}

/**
 * Extracts pure instruction text blocks from a SillyTavern Chat Completion preset.
 * Filters host context placeholders and markers; orders blocks by prompt_order.
 */
export async function extractSillyTavernPresetBlocks(presetName = '') {
    const { preset, name } = await readStPresetObject(presetName);
    if (!preset) {
        return { ok: false, presetName: name || String(presetName || ''), blocks: [], error: '未找到指定的酒馆 Chat Completion 预设' };
    }
    const prompts = Array.isArray(preset.prompts) ? preset.prompts : [];
    const order = normalizeStPromptOrder(preset.prompt_order);
    const orderIndex = new Map(order.map((o, i) => [o.identifier, { enabled: o.enabled, idx: i }]));
    const blocks = [];
    prompts.forEach((p, idx) => {
        if (!p || typeof p !== 'object') return;
        const identifier = String(p.identifier || p.id || '').trim();
        if (!identifier) return;
        if (ST_PRESET_HOST_PLACEHOLDER_IDS.has(identifier) || /^worldInfo/i.test(identifier)) return;
        if (p.marker === true) return;
        const content = String(p.content ?? '').trim();
        if (!content) return;
        const ord = orderIndex.get(identifier);
        blocks.push({
            id: identifier,
            identifier,
            name: String(p.name || identifier),
            role: String(p.role || 'system'),
            content,
            enabled: ord ? ord.enabled : p.enabled !== false,
            order: ord ? ord.idx : 1000 + idx,
        });
    });
    blocks.sort((a, b) => a.order - b.order);
    return { ok: true, presetName: name, blocks, error: '' };
}

/**
 * Resolves the global framing preset for a feature key. Returns inactive when
 * the master switch is off or the feature is not in scopes.
 */
export async function resolveGlobalPromptFraming({ featureKey = '', skip = false } = {}) {
    const preset = getAiPromptPresetSettings();
    const inactive = {
        active: false,
        enabled: preset.enabled === true,
        mode: preset.mode,
        systemPrefix: '',
        prefillMessages: [],
        sendSafetySettings: null,
        useStLive: false,
    };
    if (skip || !preset.enabled) return inactive;
    if (!featureKey || !preset.scopes || preset.scopes[featureKey] !== true) return inactive;
    if (preset.mode === 'st_live') {
        return { ...inactive, active: true, mode: 'st_live', useStLive: true };
    }
    let text = '';
    let prefill = [];
    if (preset.source === 'builtin_storyboard') {
        text = BUILTIN_PROMPT_FRAMING.builtin_storyboard || '';
    } else if (preset.source === 'builtin_prefill') {
        text = BUILTIN_PROMPT_FRAMING.builtin_prefill || '';
        prefill = BUILTIN_PREFILL_MESSAGES.map((item) => ({ ...item }));
    } else if (preset.source === 'st_preset') {
        const info = await extractSillyTavernPresetBlocks(preset.stPresetName);
        if (info.ok) {
            const selected = Array.isArray(preset.stSelectedBlockIds) ? preset.stSelectedBlockIds : [];
            let picked;
            if (selected.length) {
                const wanted = new Set(selected);
                picked = info.blocks.filter((b) => wanted.has(b.identifier) || wanted.has(b.id));
            } else {
                picked = info.blocks.filter((b) => b.enabled);
            }
            text = picked.map((b) => String(b.content || '').trim()).filter(Boolean).join('\n\n');
        }
    } else if (preset.source === 'custom') {
        text = String(preset.customText || '').trim();
    }
    const systemPrefix = String(text || '').trim();
    return {
        active: Boolean(systemPrefix || prefill.length),
        enabled: true,
        mode: 'curated',
        systemPrefix,
        prefillMessages: prefill,
        sendSafetySettings: preset.sendGeminiSafetyNone ? true : null,
        useStLive: false,
    };
}

function apiProfileToConfig(profile, baseTr) {
    if (!profile) return baseTr;
    return normalizeTranslationSettings({
        ...baseTr,
        provider: profile.provider,
        apiUrl: profile.apiUrl,
        pathMode: profile.pathMode,
        apiPathStyle: profile.detectedPathMode,
        apiKey: profile.apiKey,
        model: profile.model,
        models: profile.cachedModels,
        stream: profile.stream !== false,
        sendSafetySettings: profile.sendSafetySettings !== false,
        thinkingMode: profile.thinkingMode || 'auto',
        maxTokens: profile.maxTokens,
        temperature: profile.temperature,
        timeoutSec: profile.timeoutSec,
        systemPrompt: profile.systemPrompt,
        fallbackToLLM: profile.fallbackToStLlm,
    });
}

/**
 * Resolves the effective AI provider, API config, and retry policy for a given featureKey.
 */
export function resolveFeatureAiRoute(featureKey = '', { config = null, routing = null, apiProfiles = null } = {}) {
    const baseCfg = config || getTranslationSettings();
    const routeCfg = routing || getAiRoutingSettings();
    const profiles = apiProfiles || getApiProfiles();
    const maxRetries = Math.max(0, Math.min(5, Number(routeCfg?.maxRetries ?? 1) || 0));
    const featureMeta = AI_FEATURES.find((item) => item.key === featureKey) || null;
    const featureEntry = (featureKey && routeCfg?.features?.[featureKey]) || { target: 'default', retry: true };
    const retryEnabled = featureEntry.retry !== false;

    // Explicit caller override config takes precedence unless routing is per_feature without override.
    if (config) {
        const provider = config.provider === 'api' ? 'api' : 'llm';
        const model = provider === 'api' ? (String(config.model || '').trim() || '未填写模型') : '';
        return {
            featureKey,
            featureLabel: featureMeta?.label || '',
            mode: routeCfg?.mode || 'default',
            provider,
            model,
            profileId: '',
            profileName: '',
            config,
            retryEnabled,
            maxRetries: retryEnabled ? maxRetries : 0,
        };
    }

    if (routeCfg?.mode === 'llm') {
        return {
            featureKey,
            featureLabel: featureMeta?.label || '',
            mode: 'llm',
            provider: 'llm',
            model: '',
            profileId: '',
            profileName: '酒馆主 API',
            config: { ...baseCfg, provider: 'llm' },
            retryEnabled,
            maxRetries: retryEnabled ? maxRetries : 0,
        };
    }

    if (routeCfg?.mode === 'per_feature' && featureKey) {
        const target = String(featureEntry.target || 'default');
        if (target === 'llm') {
            return {
                featureKey,
                featureLabel: featureMeta?.label || '',
                mode: 'per_feature',
                provider: 'llm',
                model: '',
                profileId: '',
                profileName: '酒馆主 API',
                config: { ...baseCfg, provider: 'llm' },
                retryEnabled,
                maxRetries: retryEnabled ? maxRetries : 0,
            };
        }
        if (target !== 'default' && profiles?.[target]) {
            const prof = profiles[target];
            const resolvedCfg = apiProfileToConfig(prof, baseCfg);
            const provider = resolvedCfg.provider === 'api' ? 'api' : 'llm';
            return {
                featureKey,
                featureLabel: featureMeta?.label || '',
                mode: 'per_feature',
                provider,
                model: provider === 'api' ? (String(resolvedCfg.model || '').trim() || '未填写模型') : '',
                profileId: prof.id,
                profileName: prof.name,
                config: resolvedCfg,
                retryEnabled,
                maxRetries: retryEnabled ? maxRetries : 0,
            };
        }
    }

    const provider = baseCfg?.provider === 'api' ? 'api' : 'llm';
    const model = provider === 'api' ? (String(baseCfg.model || '').trim() || '未填写模型') : '';
    return {
        featureKey,
        featureLabel: featureMeta?.label || '',
        mode: routeCfg?.mode || 'default',
        provider,
        model,
        profileId: '',
        profileName: '默认副 API',
        config: baseCfg,
        retryEnabled,
        maxRetries: retryEnabled ? maxRetries : 0,
    };
}

/**
 * Human-readable summary of the currently active AI route, used by the badges
 * at the top of every AI dialog and by the settings panel.
 */
export function describeAiRoute(config = null, featureKey = '') {
    const resolved = resolveFeatureAiRoute(featureKey, { config });
    if (resolved.provider === 'api') {
        const prefix = resolved.profileName && resolved.mode === 'per_feature' ? `${resolved.profileName} · ` : '副 API · ';
        return {
            provider: 'api',
            model: resolved.model,
            short: `${prefix}${resolved.model}`,
            text: `当前 AI：${prefix}${resolved.model}`,
            mode: resolved.mode,
        };
    }
    return { provider: 'llm', model: '', short: '酒馆当前 LLM', text: '当前 AI：酒馆当前 LLM', mode: resolved.mode };
}

/**
 * Normalizes the many `/models` payload shapes used by OpenAI-compatible
 * relays: `{ data: [{ id }] }`, `{ models: [...] }`, plain string arrays, etc.
 * Returns a de-duplicated, naturally sorted list of model ids.
 */
export function normalizeModelListPayload(payload) {
    const raw = [];
    const push = (item) => {
        if (item === null || item === undefined) return;
        if (typeof item === 'string') {
            raw.push(item);
            return;
        }
        if (typeof item === 'object') {
            const value = item.id ?? item.name ?? item.model ?? item.value ?? item.slug ?? item.display_name;
            if (typeof value === 'string') raw.push(value);
        }
    };
    if (Array.isArray(payload)) payload.forEach(push);
    else if (payload && typeof payload === 'object') {
        if (Array.isArray(payload.data)) payload.data.forEach(push);
        if (Array.isArray(payload.models)) payload.models.forEach(push);
        if (Array.isArray(payload.result)) payload.result.forEach(push);
        if (Array.isArray(payload.list)) payload.list.forEach(push);
    }
    const map = new Map();
    for (const value of raw) {
        const clean = String(value).trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!map.has(key)) map.set(key, clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
}

export function classifySecondaryApiHttpError(status, text, url = '') {
    const snippet = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 220);
    if (status === 499 || /(?:^|\b)499\b|cancelled|client closed/i.test(snippet)) {
        return new IntegrationError('连接被代理或网络中途断开（499 / cancelled）。', {
            code: 'client-cancelled',
            status: 499,
            url,
            details: snippet,
            hint: '建议保持开启流式传输或减小单批词池后重试。',
        });
    }
    if (status === 401 || status === 403) {
        return new IntegrationError(`副 API 鉴权失败（HTTP ${status}）：Key 无效或无权限。`, {
            code: 'auth',
            status,
            url,
            details: snippet,
            hint: '请检查 API Key 是否正确填写，以及该 Key 是否有权限访问所选模型。',
        });
    }
    if (status === 404 || (status >= 400 && PATH_NOT_FOUND_RE.test(snippet))) {
        return new IntegrationError(`404 路径不匹配：${url || '接口地址'}（建议切换路径模式）`, {
            code: 'path-not-found',
            status,
            url,
            details: snippet,
            hint: '在「全局 AI / 副 API 设置」里切换「路径模式」：自动探测 / 不补 /v1 / 自动补 /v1。',
        });
    }
    if (status === 429) {
        return new IntegrationError(`副 API 限流（HTTP 429）：${snippet || '请求过于频繁'}`, {
            code: 'rate-limit',
            status: 429,
            url,
            details: snippet,
            hint: '请稍后重试，或减小单批词池 / 并发。',
        });
    }
    if (!EXTENSION_FIELD_ERROR_RE.test(snippet) && SAFETY_REASON_RE.test(snippet)) {
        return new IntegrationError(`模型安全拦截（HTTP ${status}）：${snippet || '安全策略拦截'}`, {
            code: 'safety-blocked',
            status,
            url,
            details: snippet,
            hint: '建议切换到「多轮预填破限（专治 Gemini 空回）」或减小单批词池后重试。',
        });
    }
    return new IntegrationError(`副 API 返回 HTTP ${status}：${snippet || '无响应内容'}`, {
        code: 'api-http',
        status,
        url,
        details: snippet,
    });
}

function classifySecondaryApiNetworkError(error, url, action) {
    if (error instanceof IntegrationError) return error;
    if (error?.name === 'AbortError') {
        return new IntegrationError(`${action}超时：${url}`, { code: 'timeout', url, cause: error });
    }
    return new IntegrationError(`连接副 API 失败（跨域 CORS / 网络不通）：${error?.message || error}`, {
        code: 'network',
        url,
        cause: error,
        hint: `请确认 ${url} 可访问；浏览器跨域时需要在副 API 服务端允许 CORS（Access-Control-Allow-Origin）。`,
    });
}

/**
 * GET `/models` with Bearer auth, following the same path candidates as chat
 * completions. In auto mode a 404 on `/v1/models` automatically retries
 * `{base}/models` (and vice versa) and reports which style succeeded so the
 * caller can persist it.
 */
export async function fetchModelList({
    apiUrl,
    apiKey = '',
    pathMode = 'auto',
    preferredStyle = '',
    timeoutMs = 20000,
    fetchImpl = null,
} = {}) {
    const resolved = resolveApiEndpoints({ apiUrl, pathMode, preferredStyle });
    if (!resolved.ok) {
        throw new IntegrationError(resolved.error, { code: 'translation-config', hint: resolved.hint || '' });
    }
    const fetchFn = fetchImpl || globalThis.fetch;
    if (typeof fetchFn !== 'function') {
        throw new IntegrationError('当前环境不支持 fetch，无法拉取模型列表。', { code: 'network' });
    }
    const seconds = Math.max(1, Math.round(Number(timeoutMs) / 1000) || 20);
    const attempts = [];
    let lastError = null;
    for (let index = 0; index < resolved.candidates.length; index += 1) {
        const candidate = resolved.candidates[index];
        const hasNext = index < resolved.candidates.length - 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetchFn(candidate.modelsUrl, {
                method: 'GET',
                headers: {
                    Accept: 'application/json',
                    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                },
                signal: controller.signal,
                credentials: 'omit',
            });
            const text = await response.text();
            attempts.push({ url: candidate.modelsUrl, status: response.status });
            if (!response.ok) {
                const error = classifySecondaryApiHttpError(response.status, text, candidate.modelsUrl);
                if (error.code === 'path-not-found' && hasNext) {
                    lastError = error;
                    continue;
                }
                throw error;
            }
            let payload;
            try {
                payload = JSON.parse(text);
            } catch {
                throw new IntegrationError(`模型列表接口返回的不是 JSON：${candidate.modelsUrl}`, {
                    code: 'bad-json',
                    url: candidate.modelsUrl,
                    details: text.slice(0, 200),
                });
            }
            const models = normalizeModelListPayload(payload);
            if (!models.length) {
                throw new IntegrationError(`模型列表接口返回为空：${candidate.modelsUrl}`, {
                    code: 'empty-models',
                    url: candidate.modelsUrl,
                    hint: '该中转站可能不提供 /models；可以手动填写模型名。',
                });
            }
            return {
                ok: true,
                models,
                style: candidate.style,
                modelsUrl: candidate.modelsUrl,
                chatUrl: candidate.chatUrl,
                attempts,
                autoResolved: resolved.mode === 'auto' && resolved.candidates.length > 1,
            };
        } catch (error) {
            if (error instanceof IntegrationError) {
                if (error.code === 'path-not-found' && hasNext) {
                    lastError = error;
                    continue;
                }
                throw error;
            }
            const wrapped = classifySecondaryApiNetworkError(error, candidate.modelsUrl, '拉取模型列表');
            if (wrapped.code === 'timeout') {
                throw new IntegrationError(`拉取模型列表超时（${seconds} 秒）：${candidate.modelsUrl}`, {
                    code: 'timeout',
                    url: candidate.modelsUrl,
                    cause: error,
                });
            }
            throw wrapped;
        } finally {
            clearTimeout(timer);
        }
    }
    throw lastError || new IntegrationError('拉取模型列表失败：没有可用接口路径。', { code: 'not-found' });
}

function clampTemperature(value, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(2, Math.max(0, num));
}

function resolveMaxTokens(value, fallback = 2048) {
    const num = Number(value);
    if (!Number.isFinite(num) || num <= 0) return fallback;
    return Math.min(32768, Math.max(16, Math.round(num)));
}

const GEMINI_SAFETY_SETTINGS_BLOCK_NONE = [
    { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
    { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
];

const THINK_TAG_RE = /<(think|thought)\b[^>]*>([\s\S]*?)<\/\1>/gi;
const THINK_TAG_OPEN_CLOSE_RE = /<\/?(?:think|thought)\b[^>]*>/gi;
const SAFETY_REASON_RE = /PROHIBITED_CONTENT|CONTENT_FILTER|SAFETY|RECITATION|BLOCKLIST|SPII|OTHER_SAFETY|REFUSAL|POLICY|MODERATION/i;
const EXTENSION_FIELD_ERROR_RE = /unknown field|extra_forbidden|unsupported|invalid parameter|safety_settings|reasoning_effort|thinking/i;

function normalizeThinkingMode(value) {
    return ['auto', 'off', 'low', 'medium', 'high'].includes(value) ? value : 'auto';
}

function stripThinkTags(text) {
    let out = String(text ?? '').replace(THINK_TAG_RE, '');
    const unclosedOpen = /<(?:think|thought)\b[^>]*>/i.exec(out);
    if (unclosedOpen) out = out.slice(0, unclosedOpen.index);
    return out.replace(THINK_TAG_OPEN_CLOSE_RE, '');
}

function extractThinkTagText(text) {
    let raw = String(text ?? '');
    const chunks = [];
    THINK_TAG_RE.lastIndex = 0;
    let match;
    while ((match = THINK_TAG_RE.exec(raw))) {
        if (match[2]) chunks.push(match[2]);
    }
    THINK_TAG_RE.lastIndex = 0;
    raw = raw.replace(THINK_TAG_RE, '');
    const unclosed = /<(?:think|thought)\b[^>]*>/i.exec(raw);
    if (unclosed) {
        const rest = raw.slice(unclosed.index + unclosed[0].length);
        if (rest) chunks.push(rest);
    }
    return chunks.join('');
}

function extractTextFromContentParts(parts) {
    if (typeof parts === 'string') return parts;
    if (!Array.isArray(parts)) return '';
    const out = [];
    for (const part of parts) {
        if (typeof part === 'string') {
            out.push(part);
            continue;
        }
        if (!part || typeof part !== 'object') continue;
        const pType = String(part.type || '').toLowerCase();
        if (pType === 'thinking' || pType === 'reasoning' || pType === 'reasoning_content' || part.thought === true) {
            continue;
        }
        if (typeof part.text === 'string') out.push(part.text);
        else if (typeof part.content === 'string') out.push(part.content);
    }
    return out.join('');
}

function extractGeminiParts(parts) {
    if (typeof parts === 'string') return { text: parts, reasoning: '' };
    if (!Array.isArray(parts)) return { text: '', reasoning: '' };
    let text = '';
    let reasoning = '';
    for (const part of parts) {
        if (typeof part === 'string') {
            text += part;
            continue;
        }
        if (!part || typeof part !== 'object') continue;
        const pType = String(part.type || '').toLowerCase();
        const isThought = part.thought === true || pType === 'thinking' || pType === 'reasoning' || pType === 'reasoning_content';
        const value = typeof part.text === 'string' ? part.text : (typeof part.thinking === 'string' ? part.thinking : (typeof part.content === 'string' ? part.content : ''));
        if (!value) continue;
        if (isThought) reasoning += value;
        else text += value;
    }
    return { text, reasoning };
}

function extractReasoningFromCandidate(candidate) {
    if (!candidate || typeof candidate !== 'object') return '';
    return extractGeminiParts(candidate.content?.parts).reasoning;
}

function buildChatMessages({ systemPrompt = '', userPrompt = '', prefillMessages = null, images = null } = {}) {
    const messages = [];
    const system = String(systemPrompt ?? '').trim();
    if (system) messages.push({ role: 'system', content: system });
    if (Array.isArray(prefillMessages)) {
        for (const item of prefillMessages) {
            if (!item || typeof item !== 'object') continue;
            const role = ['system', 'user', 'assistant'].includes(item.role) ? item.role : '';
            const content = String(item.content ?? '');
            if (!role || !content.trim()) continue;
            messages.push({ role, content });
        }
    }
    const imgs = Array.isArray(images) ? images.filter((u) => typeof u === 'string' && u.trim()) : [];
    if (imgs.length) messages.push({ role: 'user', content: [{ type: 'text', text: String(userPrompt ?? '') }, ...imgs.map((url) => ({ type: 'image_url', image_url: { url } }))] });
    else messages.push({ role: 'user', content: String(userPrompt ?? '') });
    return messages;
}

function classifyApiErrorPayload(obj, url = '', status = 200) {
    const rawError = obj && typeof obj === 'object' ? (obj.error ?? obj.error_response ?? null) : null;
    if (!rawError) return null;
    const errObj = typeof rawError === 'object' ? rawError : { message: String(rawError) };
    const message = String(errObj.message || errObj.msg || errObj.detail || errObj.type || rawError || '未知错误');
    const codeRaw = String(errObj.code || errObj.type || errObj.status || '');
    const statusNum = Number(errObj.status || errObj.status_code || errObj.code) || Number(status) || 0;
    const combined = `${message} ${codeRaw}`;
    const snippet = String(JSON.stringify(rawError)).slice(0, 300);
    if (!EXTENSION_FIELD_ERROR_RE.test(combined) && SAFETY_REASON_RE.test(combined)) {
        return new IntegrationError(`模型安全拦截：${message}`, {
            code: 'safety-blocked',
            status: statusNum || 200,
            url,
            details: snippet,
            hint: '建议切换到「多轮预填破限（专治 Gemini 空回）」或减小单批词池后重试。',
        });
    }
    if (statusNum === 429 || /rate.?limit|too many requests|quota/i.test(combined)) {
        return new IntegrationError(`副 API 限流（429）：${message}`, {
            code: 'rate-limit',
            status: 429,
            url,
            details: snippet,
            hint: '请求过于频繁或额度不足，请稍后重试或减小单批词池。',
        });
    }
    if (statusNum === 499 || /499|cancelled|client closed/i.test(combined)) {
        return new IntegrationError('连接被代理或网络中途断开（499 / cancelled）。', {
            code: 'client-cancelled',
            status: 499,
            url,
            details: snippet,
            hint: '建议保持开启流式传输或减小单批词池后重试。',
        });
    }
    return new IntegrationError(`副 API 返回错误：${message}`, {
        code: 'api-http',
        status: statusNum || 200,
        url,
        details: snippet,
    });
}

function extractReasoningFromChoice(choice) {
    if (!choice || typeof choice !== 'object') return '';
    const msg = choice.message || choice.delta || {};
    const direct = msg.reasoning_content || msg.reasoning || choice.reasoning_content || choice.reasoning || '';
    if (typeof direct === 'string' && direct.trim()) return direct;
    if (Array.isArray(msg.content)) {
        const thoughts = [];
        for (const part of msg.content) {
            if (!part || typeof part !== 'object') continue;
            const pType = String(part.type || '').toLowerCase();
            if (pType === 'thinking' || pType === 'reasoning' || pType === 'reasoning_content' || part.thought === true) {
                if (typeof part.text === 'string') thoughts.push(part.text);
                else if (typeof part.thinking === 'string') thoughts.push(part.thinking);
                else if (typeof part.content === 'string') thoughts.push(part.content);
            }
        }
        if (thoughts.length) return thoughts.join('');
    }
    return '';
}

function tryExtractJsonFromReasoning(reasoningText) {
    const raw = String(reasoningText || '').trim();
    if (!raw) return '';
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start < 0 || end <= start) return '';
    const candidate = raw.slice(start, end + 1);
    try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === 'object') return candidate;
    } catch {
        // ignore invalid json
    }
    return '';
}

/**
 * Parses a "fake streaming" SSE chat completion payload (`data: {...}\n`)
 * returned by proxies that ignore `stream: false`.
 */
export function parseSseChatCompletionText(rawText) {
    const raw = String(rawText ?? '');
    if (!raw.includes('data:')) return { text: '', reasoning: '', finishReason: '', refusal: '', blockReason: '', error: null, isSse: false };
    const lines = raw.split(/\r?\n/);
    let sawData = false;
    let text = '';
    let reasoning = '';
    let finishReason = '';
    let refusal = '';
    let blockReason = '';
    let error = null;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        sawData = true;
        const dataStr = trimmed.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        let obj = null;
        try {
            obj = JSON.parse(dataStr);
        } catch {
            continue;
        }
        if (obj?.error || obj?.error_response) {
            error = obj.error || obj.error_response;
            continue;
        }
        if (obj?.promptFeedback?.blockReason) blockReason = String(obj.promptFeedback.blockReason);
        const choice = obj?.choices?.[0];
        if (choice) {
            if (choice.finish_reason) finishReason = String(choice.finish_reason);
            const refusalPiece = choice.delta?.refusal ?? choice.message?.refusal ?? choice.refusal;
            if (refusalPiece) refusal += String(refusalPiece);
            const deltaContent = choice.delta?.content;
            const msgContent = choice.message?.content;
            const piece = deltaContent !== undefined
                ? extractTextFromContentParts(deltaContent)
                : msgContent !== undefined
                    ? extractTextFromContentParts(msgContent)
                    : typeof choice.text === 'string'
                        ? choice.text
                        : '';
            if (piece) text += piece;
            const rPiece = extractReasoningFromChoice(choice);
            if (rPiece) reasoning += rPiece;
        } else if (Array.isArray(obj?.candidates)) {
            const cand = obj.candidates[0];
            if (cand?.finishReason) finishReason = String(cand.finishReason);
            const partsInfo = extractGeminiParts(cand?.content?.parts);
            if (partsInfo.text) text += partsInfo.text;
            if (partsInfo.reasoning) reasoning += partsInfo.reasoning;
        }
    }
    return { text, reasoning, finishReason, refusal, blockReason, error, isSse: sawData };
}

export function extractChatCompletionText(payload) {
    const choice = payload?.choices?.[0];
    if (choice) {
        const rawContent = choice.message?.content ?? choice.delta?.content ?? choice.text ?? '';
        const rawText = extractTextFromContentParts(rawContent);
        const cleaned = stripThinkTags(rawText).trim();
        if (cleaned) return cleaned;
        const inlineThink = extractThinkTagText(rawText);
        if (inlineThink) {
            const fallbackJson = tryExtractJsonFromReasoning(inlineThink);
            if (fallbackJson) return fallbackJson;
        }
        const reasoning = extractReasoningFromChoice(choice);
        const fallbackJson = tryExtractJsonFromReasoning(reasoning);
        if (fallbackJson) return fallbackJson;
        return '';
    }
    const candidate = payload?.candidates?.[0];
    if (candidate?.content?.parts) {
        const rawText = extractTextFromContentParts(candidate.content.parts);
        const cleaned = stripThinkTags(rawText).trim();
        if (cleaned) return cleaned;
        const inlineThink = extractThinkTagText(rawText) || extractReasoningFromCandidate(candidate);
        if (inlineThink) {
            const fallbackJson = tryExtractJsonFromReasoning(inlineThink);
            if (fallbackJson) return fallbackJson;
        }
        return '';
    }
    return '';
}

function diagnoseEmptyCompletion({ payload = null, reasoning = '', finishReason = '', refusal = '', url = '', rawText = '' } = {}) {
    const choice = payload?.choices?.[0];
    const candidate = payload?.candidates?.[0];
    const blockReason = String(payload?.promptFeedback?.blockReason || payload?.promptFeedback?.block_reason || '').trim();
    const effectiveRefusal = String(refusal || choice?.message?.refusal || choice?.refusal || payload?.refusal || '').trim();
    const effectiveFinish = String(
        finishReason
        || choice?.finish_reason
        || candidate?.finishReason
        || blockReason
        || '',
    ).trim();
    const effectiveReasoning = String(
        reasoning
        || (choice ? extractReasoningFromChoice(choice) : '')
        || (candidate ? extractReasoningFromCandidate(candidate) : '')
        || '',
    ).trim();
    const upperFinish = effectiveFinish.toUpperCase();
    const safetyProbe = `${upperFinish} ${blockReason} ${effectiveRefusal}`.trim();
    if (effectiveRefusal || SAFETY_REASON_RE.test(safetyProbe)) {
        const reasonText = effectiveRefusal || blockReason || effectiveFinish || '安全策略拦截';
        return new IntegrationError(
            `触发了模型安全审查被拦截（${reasonText}），未返回有效正文。`,
            {
                code: 'safety-blocked',
                url,
                details: rawText.slice(0, 300),
                hint: '建议切换到「多轮预填破限（专治 Gemini 空回）」或减小单批词池后重试。',
            },
        );
    }
    if (upperFinish === 'LENGTH' && effectiveReasoning) {
        return new IntegrationError(
            '思考链耗尽了 max_tokens 导致正文为空，请调大最大输出 Token（建议 ≥ 8192）或关闭思考。',
            { code: 'thinking-exhausted', url, details: rawText.slice(0, 300) },
        );
    }
    if (effectiveFinish) {
        return new IntegrationError(
            `副 API 返回内容为空（finish_reason: ${effectiveFinish}）。`,
            { code: 'empty-response', url, details: rawText.slice(0, 300) },
        );
    }
    return new IntegrationError('副 API 返回内容为空。', {
        code: 'empty-response',
        url,
        details: rawText.slice(0, 300),
    });
}

/**
 * Low-level OpenAI-compatible chat completion request. Always called through
 * `requestAiCompletion()` so routing / fallback stays in one place.
 */
async function callSecondaryApi({
    systemPrompt = '',
    userPrompt = '',
    temperature = null,
    maxTokens = null,
    timeoutMs = null,
    config = null,
    hooks = null,
    taskName = 'AI',
    sendSafetySettings = null,
    signal = null,
    stream = null,
    thinkingMode = null,
    prefillMessages = null,
    strictMaxTokens = false,
    images = null,
} = {}) {
    if (signal?.aborted) {
        throw new IntegrationError('已取消 AI 请求。', { code: 'aborted' });
    }
    const cfg = config || getTranslationSettings();
    const resolved = resolveApiEndpoints({
        apiUrl: cfg.apiUrl,
        pathMode: cfg.pathMode,
        preferredStyle: cfg.apiPathStyle,
    });
    if (!resolved.ok) {
        throw new IntegrationError(resolved.error, { code: 'translation-config', hint: resolved.hint || '' });
    }
    const model = String(cfg.model || '').trim();
    if (!model) {
        throw new IntegrationError('副 API 的模型名称为空。', {
            code: 'translation-config',
            hint: '请在「全局 AI / 副 API 设置」里填写模型名，或点击「拉取模型」选择。',
        });
    }
    const seconds = Math.max(5, Math.min(600, Number(cfg.timeoutSec) || 180));
    const effectiveTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : seconds * 1000;
    const effectiveStream = stream === null || stream === undefined ? cfg.stream !== false : Boolean(stream);
    const effectiveSafety = sendSafetySettings === null || sendSafetySettings === undefined
        ? cfg.sendSafetySettings !== false
        : Boolean(sendSafetySettings);
    const effectiveThinkingMode = normalizeThinkingMode(thinkingMode ?? cfg.thinkingMode);
    const requestedMax = resolveMaxTokens(maxTokens ?? cfg.maxTokens, 2048);
    const cfgMax = resolveMaxTokens(cfg.maxTokens, 2048);
    const effectiveMaxTokens = strictMaxTokens ? requestedMax : Math.max(requestedMax, cfgMax);
    const messages = buildChatMessages({ systemPrompt, userPrompt, prefillMessages, images });
    const baseBody = {
        model,
        stream: effectiveStream,
        messages,
        temperature: clampTemperature(temperature ?? cfg.temperature, 0.3),
        max_tokens: effectiveMaxTokens,
    };
    const buildBody = ({ withSafety, withThinking }) => {
        const body = { ...baseBody, messages: messages.map((m) => ({ ...m })) };
        if (withThinking && effectiveThinkingMode !== 'auto') {
            body.reasoning_effort = effectiveThinkingMode === 'off' ? 'none' : effectiveThinkingMode;
        }
        if (withSafety) body.safety_settings = GEMINI_SAFETY_SETTINGS_BLOCK_NONE;
        return body;
    };
    const extensionErrorRe = EXTENSION_FIELD_ERROR_RE;
    let lastError = null;
    for (let index = 0; index < resolved.candidates.length; index += 1) {
        const candidate = resolved.candidates[index];
        const hasNext = index < resolved.candidates.length - 1;
        let useSafety = effectiveSafety;
        let useThinking = effectiveThinkingMode !== 'auto';
        let retriedWithoutSafety = false;
        let retriedWithoutThinking = false;
        while (true) {
            if (signal?.aborted) {
                throw new IntegrationError('已取消 AI 请求。', { code: 'aborted' });
            }
            const controller = new AbortController();
            let timedOut = false;
            let timer = null;
            const armTimer = (ms) => {
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => {
                    timedOut = true;
                    controller.abort();
                }, ms);
            };
            armTimer(effectiveTimeout);
            let activeReader = null;
            const onExternalAbort = () => {
                try {
                    activeReader?.cancel?.();
                } catch {
                    // ignore cancel errors
                }
                controller.abort();
            };
            if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });
            const startedAt = Date.now();
            try {
                const response = await fetch(candidate.chatUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: effectiveStream ? 'text/event-stream, application/json' : 'application/json',
                        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
                    },
                    body: JSON.stringify(buildBody({ withSafety: useSafety, withThinking: useThinking })),
                    signal: controller.signal,
                    credentials: 'omit',
                });
                const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
                if (!response.ok) {
                    const text = typeof response.text === 'function' ? await response.text() : '';
                    const canDowngrade = response.status === 400
                        || response.status === 422
                        || (response.status === 500 && extensionErrorRe.test(text));
                    if (canDowngrade && useThinking && !retriedWithoutThinking) {
                        useThinking = false;
                        retriedWithoutThinking = true;
                        continue;
                    }
                    if (canDowngrade && useSafety && !retriedWithoutSafety) {
                        useSafety = false;
                        retriedWithoutSafety = true;
                        continue;
                    }
                    const error = classifySecondaryApiHttpError(response.status, text, candidate.chatUrl);
                    if (error.code === 'path-not-found' && hasNext) {
                        lastError = error;
                        break;
                    }
                    throw error;
                }
                const wantsStreamRead = Boolean(response.body && typeof response.body.getReader === 'function')
                    && (contentType.includes('text/event-stream') || (effectiveStream && !contentType.includes('application/json')));
                let content = '';
                let reasoning = '';
                let finishReason = '';
                let refusal = '';
                let blockReason = '';
                let rawText = '';
                let payload = null;
                if (wantsStreamRead) {
                    const reader = response.body.getReader();
                    activeReader = reader;
                    const decoder = new TextDecoder();
                    let lineBuffer = '';
                    let pendingDataLines = [];
                    let sawSse = false;
                    let sawDataLine = false;
                    let lastProgressAt = 0;
                    const emitProgress = (stage, force = false) => {
                        const now = Date.now();
                        if (!force && now - lastProgressAt < 250) return;
                        lastProgressAt = now;
                        try {
                            hooks?.onStreamProgress?.({
                                contentChars: content.length,
                                reasoningChars: reasoning.length,
                                elapsedMs: now - startedAt,
                                stage,
                            });
                        } catch {
                            // progress hooks must never break streaming
                        }
                    };
                    const applyParsedEvent = (obj) => {
                        const apiErr = classifyApiErrorPayload(obj, candidate.chatUrl, 200);
                        if (apiErr) throw apiErr;
                        if (obj?.promptFeedback?.blockReason) blockReason = String(obj.promptFeedback.blockReason);
                        const choice = obj?.choices?.[0];
                        if (choice) {
                            if (choice.finish_reason) finishReason = String(choice.finish_reason);
                            const deltaContent = choice.delta?.content ?? choice.message?.content ?? choice.text;
                            if (deltaContent !== undefined) {
                                const piece = extractTextFromContentParts(deltaContent);
                                if (piece) content += piece;
                            }
                            const rPiece = extractReasoningFromChoice(choice);
                            if (rPiece) reasoning += rPiece;
                            const refusalPiece = choice.delta?.refusal ?? choice.message?.refusal ?? choice.refusal;
                            if (refusalPiece) refusal += String(refusalPiece);
                        }
                        const cand = obj?.candidates?.[0];
                        if (cand) {
                            if (cand.finishReason) finishReason = String(cand.finishReason);
                            const partsInfo = extractGeminiParts(cand.content?.parts);
                            if (partsInfo.text) content += partsInfo.text;
                            if (partsInfo.reasoning) reasoning += partsInfo.reasoning;
                        }
                        emitProgress(reasoning.length > 0 && content.length === 0 ? 'thinking' : content.length > 0 ? 'writing' : 'waiting');
                    };
                    const flushPendingDataLines = () => {
                        if (!pendingDataLines.length) return;
                        const joined = pendingDataLines.join('\n');
                        pendingDataLines = [];
                        if (!joined || joined === '[DONE]') return;
                        let obj = null;
                        try {
                            obj = JSON.parse(joined);
                        } catch {
                            return;
                        }
                        applyParsedEvent(obj);
                    };
                    const processSseLine = (line) => {
                        const trimmed = String(line || '').trim();
                        if (!trimmed) {
                            flushPendingDataLines();
                            return;
                        }
                        if (trimmed.startsWith(':') || !trimmed.startsWith('data:')) return;
                        sawDataLine = true;
                        const dataStr = trimmed.slice(5).trim();
                        if (!dataStr) return;
                        if (dataStr === '[DONE]') {
                            pendingDataLines = [];
                            return;
                        }
                        if (!pendingDataLines.length) {
                            let obj = null;
                            try {
                                obj = JSON.parse(dataStr);
                            } catch {
                                obj = null;
                            }
                            if (obj !== null) {
                                applyParsedEvent(obj);
                                return;
                            }
                            pendingDataLines.push(dataStr);
                            return;
                        }
                        const joined = [...pendingDataLines, dataStr].join('\n');
                        let joinedObj = null;
                        try {
                            joinedObj = JSON.parse(joined);
                        } catch {
                            joinedObj = null;
                        }
                        if (joinedObj !== null) {
                            pendingDataLines = [];
                            applyParsedEvent(joinedObj);
                            return;
                        }
                        let soloObj = null;
                        try {
                            soloObj = JSON.parse(dataStr);
                        } catch {
                            soloObj = null;
                        }
                        if (soloObj !== null) {
                            pendingDataLines = [];
                            applyParsedEvent(soloObj);
                            return;
                        }
                        pendingDataLines.push(dataStr);
                    };
                    const processLineBuffer = (flush = false) => {
                        if (flush) {
                            if (lineBuffer) {
                                processSseLine(lineBuffer);
                                lineBuffer = '';
                            }
                            return;
                        }
                        const lines = lineBuffer.split(/\r?\n/);
                        lineBuffer = lines.pop() || '';
                        for (const line of lines) processSseLine(line);
                    };
                    while (true) {
                        const { value, done } = await reader.read();
                        if (signal?.aborted) {
                            throw new IntegrationError('已取消提取。', { code: 'aborted' });
                        }
                        if (done) break;
                        if (value && value.length) armTimer(effectiveTimeout);
                        const chunk = decoder.decode(value, { stream: true });
                        if (!chunk) continue;
                        rawText += chunk;
                        lineBuffer += chunk;
                        if (rawText.includes('data:') || contentType.includes('text/event-stream')) sawSse = true;
                        if (sawSse) processLineBuffer(false);
                    }
                    if (signal?.aborted) {
                        throw new IntegrationError('已取消提取。', { code: 'aborted' });
                    }
                    const tail = decoder.decode();
                    if (tail) {
                        rawText += tail;
                        lineBuffer += tail;
                    }
                    if (sawSse) {
                        processLineBuffer(true);
                        flushPendingDataLines();
                    }
                    if (!sawDataLine && rawText.trim()) {
                        try {
                            payload = JSON.parse(rawText);
                        } catch {
                            payload = null;
                        }
                        if (payload) {
                            const apiErr = classifyApiErrorPayload(payload, candidate.chatUrl, 200);
                            if (apiErr) throw apiErr;
                            content = extractChatCompletionText(payload) || '';
                            reasoning = extractReasoningFromChoice(payload?.choices?.[0]) || extractReasoningFromCandidate(payload?.candidates?.[0]) || '';
                            finishReason = payload?.choices?.[0]?.finish_reason || payload?.candidates?.[0]?.finishReason || '';
                            blockReason = payload?.promptFeedback?.blockReason || '';
                            refusal = payload?.choices?.[0]?.message?.refusal || '';
                        }
                    }
                    activeReader = null;
                    const thinkText = extractThinkTagText(content);
                    let cleanContent = stripThinkTags(content).trim();
                    if (!cleanContent && thinkText) cleanContent = tryExtractJsonFromReasoning(thinkText);
                    if (!cleanContent && reasoning) cleanContent = tryExtractJsonFromReasoning(reasoning);
                    emitProgress('done', true);
                    if (!cleanContent) {
                        throw diagnoseEmptyCompletion({
                            payload,
                            reasoning: reasoning || thinkText,
                            finishReason: finishReason || blockReason,
                            refusal,
                            url: candidate.chatUrl,
                            rawText,
                        });
                    }
                    content = cleanContent;
                } else {
                    const text = typeof response.text === 'function' ? await response.text() : '';
                    if (signal?.aborted) {
                        throw new IntegrationError('已取消提取。', { code: 'aborted' });
                    }
                    rawText = text;
                    let thinkText = '';
                    if (!text.trim()) {
                        throw diagnoseEmptyCompletion({ payload: null, reasoning: '', finishReason: '', url: candidate.chatUrl, rawText: text });
                    }
                    let parsedJson = null;
                    try {
                        parsedJson = JSON.parse(text);
                    } catch {
                        parsedJson = null;
                    }
                    if (parsedJson) {
                        const apiErr = classifyApiErrorPayload(parsedJson, candidate.chatUrl, 200);
                        if (apiErr) throw apiErr;
                        payload = parsedJson;
                        content = extractChatCompletionText(parsedJson) || '';
                        reasoning = extractReasoningFromChoice(parsedJson?.choices?.[0]) || extractReasoningFromCandidate(parsedJson?.candidates?.[0]) || '';
                        finishReason = parsedJson?.choices?.[0]?.finish_reason || parsedJson?.candidates?.[0]?.finishReason || '';
                        blockReason = parsedJson?.promptFeedback?.blockReason || '';
                        refusal = parsedJson?.choices?.[0]?.message?.refusal || '';
                        const rawContent = parsedJson?.choices?.[0]?.message?.content ?? parsedJson?.choices?.[0]?.delta?.content ?? parsedJson?.candidates?.[0]?.content?.parts ?? '';
                        thinkText = extractThinkTagText(extractTextFromContentParts(rawContent)) || extractThinkTagText(text);
                    } else if (text.includes('data:')) {
                        const sse = parseSseChatCompletionText(text);
                        if (!sse.isSse) {
                            throw new IntegrationError('副 API 返回的不是 JSON。', {
                                code: 'api-http',
                                url: candidate.chatUrl,
                                details: text.slice(0, 300),
                            });
                        }
                        if (sse.error) {
                            const apiErr = classifyApiErrorPayload({ error: sse.error }, candidate.chatUrl, 200);
                            if (apiErr) throw apiErr;
                        }
                        thinkText = extractThinkTagText(sse.text);
                        content = stripThinkTags(sse.text).trim()
                            || (thinkText ? tryExtractJsonFromReasoning(thinkText) : '')
                            || tryExtractJsonFromReasoning(sse.reasoning)
                            || '';
                        reasoning = sse.reasoning;
                        finishReason = sse.finishReason;
                        refusal = sse.refusal;
                        blockReason = sse.blockReason;
                    } else {
                        throw new IntegrationError('副 API 返回的不是 JSON。', {
                            code: 'api-http',
                            url: candidate.chatUrl,
                            details: text.slice(0, 300),
                        });
                    }
                    if (!String(content || '').trim()) {
                        throw diagnoseEmptyCompletion({
                            payload,
                            reasoning: reasoning || thinkText,
                            finishReason: finishReason || blockReason,
                            refusal,
                            url: candidate.chatUrl,
                            rawText: text,
                        });
                    }
                }
                if (hooks?.onPathResolved && resolved.mode === 'auto' && resolved.candidates.length > 1 && candidate.style !== cfg.apiPathStyle) {
                    try {
                        hooks.onPathResolved(candidate.style);
                    } catch {
                        // persistence failure must not break the AI response
                    }
                }
                return content;
            } catch (error) {
                if (signal?.aborted) {
                    throw new IntegrationError('已取消提取。', { code: 'aborted', cause: error });
                }
                if (timedOut) {
                    throw new IntegrationError(
                        `副 API 请求超时（${Math.round(effectiveTimeout / 1000)} 秒${effectiveStream ? '，流式读取期间长时间未收到新数据' : ''}）。`,
                        {
                            code: 'timeout',
                            url: candidate.chatUrl,
                            cause: error,
                            hint: '可在「全局 AI / 副 API 设置」中调大「请求超时（秒）」，或保持流式传输开启。',
                        },
                    );
                }
                if (error instanceof IntegrationError) {
                    const extensionErrorText = `${error.message || ''} ${error.details || ''}`;
                    if (error.code === 'api-http' && extensionErrorRe.test(extensionErrorText)) {
                        if (useThinking && !retriedWithoutThinking) {
                            useThinking = false;
                            retriedWithoutThinking = true;
                            continue;
                        }
                        if (useSafety && !retriedWithoutSafety) {
                            useSafety = false;
                            retriedWithoutSafety = true;
                            continue;
                        }
                    }
                    if (error.code === 'path-not-found' && hasNext) {
                        lastError = error;
                        break;
                    }
                    throw error;
                }
                const wrapped = classifySecondaryApiNetworkError(error, candidate.chatUrl, '副 API 请求');
                if (wrapped.code === 'timeout') {
                    throw new IntegrationError(`副 API 请求超时（${Math.round(effectiveTimeout / 1000)} 秒）。`, {
                        code: 'timeout',
                        url: candidate.chatUrl,
                        cause: error,
                        hint: '可在「全局 AI / 副 API 设置」中调大「请求超时（秒）」。',
                    });
                }
                throw wrapped;
            } finally {
                if (timer) clearTimeout(timer);
                if (signal) signal.removeEventListener('abort', onExternalAbort);
                if (activeReader && signal?.aborted) {
                    try {
                        await activeReader.cancel();
                    } catch {
                        // ignore cancel errors
                    }
                }
            }
        }
    }
    throw lastError || new IntegrationError('副 API 请求失败：没有可用接口路径。', { code: 'not-found' });
}

function resolveResponseLength(responseLength, maxTokens) {
    const explicit = Number(responseLength);
    if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
    const fromMax = Number(maxTokens);
    if (Number.isFinite(fromMax) && fromMax > 0) return Math.min(8192, Math.max(128, Math.round(fromMax)));
    return 800;
}

/**
 * Unified AI dispatch entry used by every AI feature in the extension.
 *
 * Routing:
 *  - `translation.provider === 'api'` → secondary OpenAI-compatible API only.
 *    Never silently falls back unless `translation.fallbackToLLM === true`; in
 *    that case the failure triggers `hooks.onFallback` (UI shows a Toast) and
 *    the prompt is retried through SillyTavern's `generateQuietPrompt`.
 *  - `translation.provider === 'llm'` → SillyTavern `generateQuietPrompt`.
 *
 * @returns {Promise<string>} raw model text
 */
function isRetryableAiError(error) {
    if (!error) return false;
    const code = String(error.code || '');
    if (['aborted', 'auth', 'translation-config', 'no-llm', 'safety-blocked', 'thinking-exhausted'].includes(code)) return false;
    const status = Number(error.status || 0);
    if (status === 401 || status === 403 || status === 400 || status === 404) return false;
    if (status === 429 || status === 502 || status === 503 || status === 504 || status >= 500) return true;
    if (['network', 'timeout', 'empty-response', 'bad-json', 'api-http', 'llm', 'client-cancelled', 'rate-limit'].includes(code)) return true;
    return false;
}

function sleepMs(ms, signal = null) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new IntegrationError('已取消提取。', { code: 'aborted' }));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(new IntegrationError('已取消提取。', { code: 'aborted' }));
        };
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

export async function requestAiCompletion({
    systemPrompt = '',
    userPrompt = '',
    temperature = null,
    maxTokens = null,
    timeoutMs = null,
    taskName = 'AI',
    featureKey = '',
    config = null,
    responseLength = null,
    quietName = 'Comfy Prompt Studio',
    allowFallback = true,
    retryOverride = null,
    retryDelayMs = 600,
    sendSafetySettings = null,
    hooks = null,
    signal = null,
    stream = null,
    thinkingMode = null,
    prefillMessages = null,
    strictMaxTokens = false,
    images = null,
    skipGlobalFraming = false,
} = {}) {
    if (signal?.aborted) {
        throw new IntegrationError('已取消 AI 请求。', { code: 'aborted' });
    }
    const route = resolveFeatureAiRoute(featureKey, { config });
    const cfg = route.config;
    const provider = route.provider;
    const maxRetries = typeof retryOverride === 'number' ? Math.max(0, Math.min(5, retryOverride)) : route.maxRetries;
    const effectiveSendSafety = sendSafetySettings === null || sendSafetySettings === undefined
        ? cfg?.sendSafetySettings !== false
        : Boolean(sendSafetySettings);
    const system = String(systemPrompt ?? '').trim();
    const user = String(userPrompt ?? '').trim();
    const prompt = [system, user].filter(Boolean).join('\n\n');

    // R8.3 global framing preset injection (curated prefix or st_live main LLM pass-through)
    const framing = await resolveGlobalPromptFraming({ featureKey, skip: skipGlobalFraming });
    let finalSystem = system;
    let finalPrefill = prefillMessages;
    let finalSendSafety = effectiveSendSafety;
    let forceStLive = false;
    if (framing.active) {
        if (framing.useStLive) {
            if (!(Array.isArray(images) && images.length)) forceStLive = true;
        } else {
            if (framing.systemPrefix) finalSystem = `${framing.systemPrefix}\n\n${system}`.trim();
            if (Array.isArray(framing.prefillMessages) && framing.prefillMessages.length) {
                finalPrefill = [...framing.prefillMessages, ...(Array.isArray(prefillMessages) ? prefillMessages : [])];
            }
            if (framing.sendSafetySettings === true) finalSendSafety = true;
        }
    }
    const framedPrompt = [finalSystem, user].filter(Boolean).join('\n\n');

    const executeOnce = async () => {
        if (signal?.aborted) {
            throw new IntegrationError('已取消 AI 请求。', { code: 'aborted' });
        }
        if (forceStLive) {
            const liveResult = await generateWithSTLLM(prompt, { responseLength: resolveResponseLength(responseLength, maxTokens), quietName });
            if (signal?.aborted) {
                throw new IntegrationError('已取消提取。', { code: 'aborted' });
            }
            return liveResult;
        }
        if (provider === 'api') {
            return callSecondaryApi({
                systemPrompt: finalSystem,
                userPrompt: user,
                temperature,
                maxTokens,
                timeoutMs,
                config: cfg,
                hooks,
                taskName,
                sendSafetySettings: finalSendSafety,
                signal,
                stream,
                thinkingMode,
                prefillMessages: finalPrefill,
                strictMaxTokens,
                images,
            });
        }
        if (Array.isArray(images) && images.length) {
            throw new IntegrationError('识图多模态功能需要走副 API 视觉模型，请在「设置 → AI 路由」中将该功能路由到副 API。', { code: 'vlm-needs-api' });
        }
        const result = await generateWithSTLLM(framedPrompt, { responseLength: resolveResponseLength(responseLength, maxTokens), quietName });
        if (signal?.aborted) {
            throw new IntegrationError('已取消提取。', { code: 'aborted' });
        }
        return result;
    };

    let lastError = null;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
        try {
            return await executeOnce();
        } catch (error) {
            lastError = error;
            if (error?.code === 'aborted' || signal?.aborted) {
                if (error?.code === 'aborted') throw error;
                throw new IntegrationError('已取消提取。', { code: 'aborted', cause: error });
            }
            const errorCode = String(error?.code || '');
            const status = Number(error?.status || 0);
            const retryCap = (errorCode === 'client-cancelled' || errorCode === 'timeout' || status === 499)
                ? Math.min(maxRetries, 1)
                : maxRetries;
            const canRetry = attempt < retryCap && isRetryableAiError(error);
            if (canRetry) {
                const wait = Math.min(4000, Math.max(0, Number(retryDelayMs) || 0) * Math.pow(2, attempt));
                try {
                    hooks?.onRetry?.({ attempt: attempt + 1, maxRetries, error, taskName, featureKey });
                } catch {
                    // ignore hook errors
                }
                if (wait > 0) await sleepMs(wait, signal);
                continue;
            }
            if (provider === 'api' && allowFallback && cfg?.fallbackToLLM === true) {
                if (signal?.aborted) {
                    throw new IntegrationError('已取消提取。', { code: 'aborted' });
                }
                try {
                    hooks?.onFallback?.({ error, taskName, provider, model: String(cfg.model || '').trim() || '未填写模型' });
                } catch {
                    // ignore hook errors
                }
                return generateWithSTLLM(framedPrompt, { responseLength: resolveResponseLength(responseLength, maxTokens), quietName });
            }
            throw error;
        }
    }
    throw lastError;
}

/**
 * Legacy API-only helper (kept for compatibility). Delegates to the unified
 * dispatcher with the secondary API forced on and fallback disabled.
 * @returns {Promise<string>} raw model text
 */
export async function generateWithTranslationApi(prompt, config, options = {}) {
    const cfg = { ...(config || getTranslationSettings()), provider: 'api', fallbackToLLM: false };
    return requestAiCompletion({
        systemPrompt: options?.systemPrompt ?? cfg.systemPrompt ?? '',
        userPrompt: String(prompt ?? ''),
        temperature: options?.temperature ?? 0.2,
        maxTokens: options?.maxTokens ?? 500,
        timeoutMs: options?.timeoutMs ?? 45000,
        taskName: options?.taskName || '副 API',
        config: cfg,
        responseLength: 400,
        quietName: options?.quietName || 'Comfy Prompt Studio Translate',
        allowFallback: false,
        hooks: options?.hooks || null,
    });
}

/**
 * Structured (system + user) completion through the unified dispatcher.
 * Used by extraction / style conversion.
 * @returns {Promise<string>} raw model text
 */
export async function generateWithConfiguredLLM({
    systemPrompt = '',
    userPrompt = '',
    responseLength = 1200,
    config = null,
    quietName = 'Comfy Prompt Studio Extract',
    temperature = null,
    maxTokens = null,
    timeoutMs = null,
    hooks = null,
    taskName = '',
    allowFallback = true,
} = {}) {
    const cfg = config || getTranslationSettings();
    const effectiveMaxTokens = maxTokens ?? Math.max(800, Number(responseLength) || 1200);
    return requestAiCompletion({
        systemPrompt,
        userPrompt,
        temperature,
        maxTokens: effectiveMaxTokens,
        timeoutMs,
        taskName: taskName || '提取/改写',
        config: cfg,
        responseLength,
        quietName,
        allowFallback,
        hooks,
    });
}

/**
 * Sends a tiny handshake request to the currently routed provider and reports
 * the measured round-trip time. Never falls back: the point is to test the
 * configured service itself.
 * @returns {Promise<{ok: true, provider: string, model: string, elapsedMs: number, text: string, label: string}>}
 */
export async function testAiConnection({ config = null, hooks = null } = {}) {
    const cfg = config || getTranslationSettings();
    const route = describeAiRoute(cfg);
    const started = Date.now();
    const cfgThinking = normalizeThinkingMode(cfg?.thinkingMode);
    const testThinkingMode = cfgThinking === 'auto' ? 'off' : cfgThinking;
    const testMaxTokens = Math.max(256, Math.min(2048, Number(cfg?.maxTokens) || 512));
    const text = await requestAiCompletion({
        systemPrompt: 'You are a connectivity test. Reply with OK only.',
        userPrompt: 'ping',
        temperature: 0,
        maxTokens: testMaxTokens,
        strictMaxTokens: true,
        thinkingMode: testThinkingMode,
        timeoutMs: Math.min(60000, Math.max(5000, (Number(cfg?.timeoutSec) || 60) * 1000)),
        taskName: '连接测试',
        config: cfg,
        responseLength: 32,
        quietName: 'Comfy Prompt Studio Ping',
        allowFallback: false,
        hooks,
    });
    const elapsedMs = Math.max(1, Date.now() - started);
    const seconds = (elapsedMs / 1000).toFixed(1);
    const model = route.provider === 'api' ? String(cfg.model || '').trim() : '酒馆当前 LLM';
    return {
        ok: true,
        provider: route.provider,
        model,
        elapsedMs,
        text,
        label: `连接成功 · ${model} · ${seconds}s`,
    };
}

/**
 * Translates free text into one or more English/Danbooru tags.
 * @returns {Promise<{tags: string[], raw: string}>}
 */
export async function translateTextToTags(text, config = null, hooks = null) {
    const input = String(text ?? '').trim();
    if (!input) {
        throw new IntegrationError('要翻译的内容为空。', { code: 'translation-input' });
    }
    const route = resolveFeatureAiRoute('translateRewrite', { config });
    const systemPrompt = buildSystemInstruction(route.config);
    const userPrompt = [
        'Translate the following phrase into concise English Danbooru image tags.',
        'Prefer tags commonly used on Danbooru. Output comma-separated tags only.',
        '',
        `Text: ${input}`,
    ].join('\n');
    const raw = await requestAiCompletion({
        systemPrompt,
        userPrompt,
        temperature: 0.2,
        maxTokens: 500,
        taskName: '翻译标签',
        featureKey: 'translateRewrite',
        config,
        responseLength: 400,
        quietName: 'Comfy Prompt Studio Translate',
        hooks,
    });
    const tags = cleanLlmTagOutput(raw);
    if (!tags.length) {
        throw new IntegrationError(`翻译服务返回的结果里没有可用英文标签：${raw.slice(0, 200)}`, {
            code: 'translation-output',
        });
    }
    return { tags, raw };
}

function parseNumberedTranslations(raw, expectedCount) {
    const results = new Array(expectedCount).fill('');
    const lines = String(raw ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
        const match = line.match(/^(\d+)\s*[.)、:：-]\s*(.+)$/);
        if (!match) continue;
        const index = Number(match[1]) - 1;
        if (index < 0 || index >= expectedCount) continue;
        const tags = cleanLlmTagOutput(match[2]);
        if (tags.length) results[index] = tags.join(', ');
    }
    return results;
}

/**
 * Batched translation for the editor's Chinese capsules. One request is used
 * for all items; results keep the original order.
 * @param {string[]} items
 * @returns {Promise<{translations: string[], warnings: string[]}>}
 */
export async function translateTagList(items, config = null, hooks = null) {
    const list = (items || []).map((item) => String(item ?? '').trim());
    if (!list.length) return { translations: [], warnings: [] };
    const route = resolveFeatureAiRoute('translateRewrite', { config });
    const systemPrompt = buildSystemInstruction(route.config);
    const userPrompt = [
        'Translate each numbered Chinese expression into one concise English Danbooru image tag.',
        'Keep the same numbering. Output exactly one line per input in the form "1. english tag".',
        'Do not add explanations.',
        '',
        ...list.map((item, index) => `${index + 1}. ${item}`),
    ].join('\n');
    const raw = await requestAiCompletion({
        systemPrompt,
        userPrompt,
        temperature: 0.2,
        maxTokens: 600,
        taskName: '翻译标签列表',
        featureKey: 'translateRewrite',
        config,
        responseLength: 400,
        quietName: 'Comfy Prompt Studio Translate',
        hooks,
    });
    let translations = parseNumberedTranslations(raw, list.length);
    if (translations.filter(Boolean).length === 0) {
        // Fall back to line/comma zip for models that ignore numbering.
        const flat = cleanLlmTagOutput(raw);
        const byLine = String(raw ?? '')
            .split(/\r?\n/)
            .map((line) => cleanLlmTagOutput(line).join(', '))
            .filter(Boolean);
        if (byLine.length >= list.length) {
            translations = byLine.slice(0, list.length);
        } else if (flat.length >= list.length) {
            translations = flat.slice(0, list.length);
        } else {
            translations = list.map((item, index) => byLine[index] || '');
        }
    }
    const warnings = [];
    const missing = translations.filter((value) => !value).length;
    if (missing) warnings.push(`${missing} 个标签未得到有效英文翻译，已保留原文。`);
    return { translations, warnings };
}

/**
 * AI assisted tag selection from the user's existing tag library.
 */
export async function aiComposeTags({ chatCount = 6, libraryTags = [], currentTags = [], config = null, hooks = null } = {}) {
    const { excerpt, characterName, messages } = getRecentChatExcerpt(chatCount);
    if (!excerpt) {
        throw new IntegrationError('当前聊天没有可用消息，无法读取剧情。', { code: 'no-chat' });
    }
    const allowed = (libraryTags || []).filter((tag) => tag && tag.en);
    if (!allowed.length) {
        throw new IntegrationError('标签库为空，没有可供 AI 选择的标签。', { code: 'no-tags' });
    }
    const limited = allowed.slice(0, 1200);
    const allowedList = limited.map((tag) => `${tag.en}${tag.zh ? ` = ${tag.zh}` : ''}`).join('\n');
    const systemPrompt = [
        'You are selecting Danbooru image prompt tags for a roleplay scene.',
        'Read the chat excerpt and choose 10 to 20 tags that describe the visible scene, character appearance, pose, composition, lighting and atmosphere.',
        'You MUST choose tags only from the allowed library below. Do not invent tags. Do not include opinions.',
        'Return only comma-separated English tags on one line.',
    ].join('\n');
    const userPrompt = [
        `Current character/group: ${characterName}`,
        currentTags.length ? `Tags already in the editor (avoid repeating them): ${currentTags.join(', ')}` : '',
        '',
        'Allowed tag library:',
        allowedList,
        '',
        'Chat excerpt:',
        excerpt,
    ].filter(Boolean).join('\n');
    const raw = await requestAiCompletion({
        systemPrompt,
        userPrompt,
        temperature: 0.4,
        maxTokens: 600,
        taskName: 'AI 辅助组词',
        featureKey: 'aiCompose',
        config,
        responseLength: 500,
        quietName: 'Comfy Prompt Studio AI Tags',
        hooks,
    });
    const candidates = cleanLlmTagOutput(raw);
    const index = new Map();
    for (const tag of limited) {
        index.set(normalizeTagKey(tag.en), tag);
        if (tag.zh) index.set(normalizeTagKey(tag.zh), tag);
        if (Array.isArray(tag.aliases)) {
            for (const alias of tag.aliases) index.set(normalizeTagKey(alias), tag);
        }
    }
    const selected = [];
    const selectedKeys = new Set();
    const unknown = [];
    for (const candidate of candidates) {
        const tag = index.get(normalizeTagKey(candidate));
        if (!tag) {
            unknown.push(candidate);
            continue;
        }
        const key = normalizeTagKey(tag.en);
        if (selectedKeys.has(key)) continue;
        selectedKeys.add(key);
        selected.push(tag);
    }
    if (!selected.length) {
        throw new IntegrationError('AI 没有返回标签库里的标签，请重试或换用更大的模型。', {
            code: 'ai-empty',
            hint: raw ? `模型原始输出：${raw.slice(0, 160)}` : '',
        });
    }
    return {
        tags: selected,
        raw,
        unknown,
        messages,
        cutoff: allowed.length > limited.length
            ? `标签库有 ${allowed.length} 个，AI 只读取了前 ${limited.length} 个以避免超长提示词。`
            : '',
    };
}

/* -------------------------------------------------------------------------- */
/* Story → prompt generation (character library aware)                        */
/* -------------------------------------------------------------------------- */

/**
 * Single structured AI analysis of the recent chat + character/outfit indexes.
 * Always routed through `requestAiCompletion` (secondary API first).
 *
 * @returns {Promise<{sceneSummary:string, characters:object[], scenePrompt:string, raw:string, messages:object[], excerpt:string, characterName:string}>}
 */
/**
 * Safely reads live structured story context exposed by companion statusbar
 * extensions (`__ubStoryContextSnapshot()`). Returns null when absent or invalid.
 */
export function readCompanionStoryContext(win = globalThis) {
    let raw = null;
    try {
        if (typeof win?.__ubStoryContextSnapshot === 'function') {
            raw = win.__ubStoryContextSnapshot();
        } else if (win?.parent && win.parent !== win && typeof win.parent.__ubStoryContextSnapshot === 'function') {
            raw = win.parent.__ubStoryContextSnapshot();
        }
    } catch {
        return null;
    }
    if (!raw || typeof raw !== 'object') return null;
    const cleanStr = (v, max = 160) => String(v ?? '').trim().slice(0, max);
    const location = cleanStr(raw.location);
    const weather = cleanStr(raw.weather);
    const timeOfDay = cleanStr(raw.timeOfDay);
    const season = cleanStr(raw.season);
    const isLewd = typeof raw.isLewd === 'boolean' ? raw.isLewd : null;
    const selectedPlays = Array.isArray(raw.selectedPlays)
        ? raw.selectedPlays.map((p) => cleanStr(p, 80)).filter(Boolean).slice(0, 20)
        : [];
    const presentCharacters = Array.isArray(raw.presentCharacters)
        ? raw.presentCharacters
            .map((c) => {
                if (typeof c === 'string') {
                    const name = cleanStr(c, 80);
                    return name ? { name, emotion: '', status: '', clothing: '', pregnancyStage: '' } : null;
                }
                if (!c || typeof c !== 'object') return null;
                const name = cleanStr(c.name, 80);
                if (!name) return null;
                return {
                    name,
                    emotion: cleanStr(c.emotion, 60),
                    status: cleanStr(c.status, 100),
                    clothing: cleanStr(c.clothing, 200),
                    pregnancyStage: cleanStr(c.pregnancyStage, 60),
                };
            })
            .filter(Boolean)
            .slice(0, 12)
        : [];
    if (!location && !weather && !timeOfDay && !season && isLewd === null && !selectedPlays.length && !presentCharacters.length) {
        return null;
    }
    return {
        location,
        weather,
        timeOfDay,
        season,
        isLewd,
        selectedPlays,
        presentCharacters,
    };
}

export async function generateStoryPrompt({
    chatCount = 6,
    style = 'moss',
    characters = [],
    outfits = [],
    extra = '',
    allowAllCharacters = false,
    config = null,
    hooks = null,
    companionContext = undefined,
} = {}) {
    const { excerpt, messages, characterName } = getRecentChatExcerpt(chatCount);
    if (!excerpt) {
        throw new IntegrationError('当前聊天没有可用消息，无法读取剧情。', {
            code: 'no-chat',
            hint: '请先在 SillyTavern 中打开一段包含对话的聊天记录。',
        });
    }
    const resolvedCompanion = companionContext === undefined
        ? readCompanionStoryContext()
        : companionContext;
    const systemPrompt = buildStoryPromptSystemPrompt({ style, allowAllCharacters });
    const userPrompt = buildStoryPromptUserPrompt({
        excerpt,
        characters,
        outfits,
        extra,
        characterName,
        style,
        companionContext: resolvedCompanion,
    });
    const raw = await requestAiCompletion({
        systemPrompt,
        userPrompt,
        temperature: 0.4,
        maxTokens: 1800,
        taskName: '按剧情生成提示词',
        featureKey: 'storyPrompt',
        config,
        responseLength: 1500,
        quietName: 'Comfy Prompt Studio Story Prompt',
        hooks,
    });
    const parsed = parseStoryPromptResponse(raw);
    return {
        ...parsed,
        raw,
        messages,
        excerpt,
        characterName,
    };
}

/* -------------------------------------------------------------------------- */
/* Image insertion                                                            */
/* -------------------------------------------------------------------------- */

function blobToRawBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const comma = result.indexOf(',');
            resolve({
                base64: comma >= 0 ? result.slice(comma + 1) : result,
                dataUrl: result,
                mime: blob?.type || 'image/png',
            });
        };
        reader.onerror = () => reject(reader.error || new Error('图片读取失败。'));
        reader.readAsDataURL(blob);
    });
}

function mimeToExtension(mime) {
    if (/jpe?g/i.test(mime)) return 'jpg';
    if (/webp/i.test(mime)) return 'webp';
    if (/gif/i.test(mime)) return 'gif';
    return 'png';
}

function messageTimestamp() {
    return new Date().toISOString();
}

/**
 * Uploads a generated image through SillyTavern and inserts it into the current
 * chat as a media message. Mirrors the shape used by the built-in Image
 * Generation extension in 1.18.
 *
 * @param {{blob?: Blob, dataUrl?: string, prompt?: string, negative?: string, title?: string}} options
 */
export async function sendImageToChat({ blob, dataUrl, prompt = '', negative = '', title = '' } = {}) {
    const ctx = getSTContext();
    if (!ctx) {
        throw new IntegrationError('无法获取酒馆上下文，图片不能插入聊天。', { code: 'no-context' });
    }
    if (typeof ctx.getRequestHeaders !== 'function') {
        throw new IntegrationError('当前酒馆没有 getRequestHeaders，无法上传图片。', { code: 'no-upload' });
    }
    if (typeof ctx.addOneMessage !== 'function' || !Array.isArray(ctx.chat)) {
        throw new IntegrationError('当前酒馆不支持 addOneMessage 或聊天数组不可用。', { code: 'no-message-api' });
    }
    let base64 = '';
    let mime = 'image/png';
    if (blob instanceof Blob) {
        const converted = await blobToRawBase64(blob);
        base64 = converted.base64;
        mime = blob.type || converted.mime;
    } else if (dataUrl) {
        const match = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/s);
        if (!match) {
            throw new IntegrationError('图片数据不是有效的 data URL。', { code: 'bad-image' });
        }
        mime = match[1];
        base64 = match[2];
    } else {
        throw new IntegrationError('没有可发送的图片。', { code: 'bad-image' });
    }
    const extension = mimeToExtension(mime);
    const characterName = getCharacterName();
    const safeName = `${characterName}_comfy_${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    let uploadResult;
    try {
        const response = await fetch('/api/images/upload', {
            method: 'POST',
            headers: ctx.getRequestHeaders(),
            body: JSON.stringify({
                image: base64,
                format: extension,
                ch_name: ctx.groupId ? '' : characterName.replace(/[^\w \-.]/g, '_'),
                filename: safeName,
            }),
        });
        if (!response.ok) {
            const text = await response.text().catch(() => '');
            throw new Error(`HTTP ${response.status}：${text.slice(0, 200)}`);
        }
        uploadResult = await response.json();
    } catch (error) {
        throw new IntegrationError(`上传图片到酒馆失败：${error?.message || error}`, {
            code: 'upload',
            hint: '可能是酒馆服务端写入权限、文件夹名称或 CSRF 问题；图片本身仍可下载。',
            cause: error,
        });
    }
    const imageUrl = uploadResult?.path || uploadResult?.url;
    if (!imageUrl) {
        throw new IntegrationError('酒馆上传接口没有返回图片路径。', { code: 'upload', details: uploadResult });
    }
    const displayName = ctx.groupId ? 'System' : (ctx.name2 || characterName);
    const lastIndex = ctx.chat.length;
    const message = {
        name: displayName,
        is_user: false,
        is_system: Boolean(ctx.groupId),
        send_date: messageTimestamp(),
        mes: '',
        extra: {
            media: [{
                url: imageUrl,
                type: 'image',
                title: String(title || prompt || 'ComfyUI'),
                source: 'generated',
                generation_type: 'free',
            }],
            media_display: 'gallery',
            media_index: 0,
            inline_image: false,
        },
    };
    ctx.chat.push(message);
    let inserted = false;
    try {
        await ctx.eventSource?.emit?.(ctx.eventTypes?.MESSAGE_RECEIVED ?? ctx.event_types?.MESSAGE_RECEIVED, lastIndex, 'extension');
        ctx.addOneMessage(message);
        inserted = true;
        await ctx.eventSource?.emit?.(
            ctx.eventTypes?.CHARACTER_MESSAGE_RENDERED ?? ctx.event_types?.CHARACTER_MESSAGE_RENDERED,
            lastIndex,
            'extension',
        );
        await ctx.saveChat?.();
    } catch (error) {
        if (!inserted) {
            try {
                const index = ctx.chat.indexOf(message);
                if (index >= 0) ctx.chat.splice(index, 1);
                await ctx.saveChat?.();
            } catch {
                // ignore rollback failure
            }
        }
        throw new IntegrationError(
            inserted
                ? `图片已插入当前聊天界面，但聊天保存失败：${error?.message || error}`
                : `图片已上传，但插入聊天失败：${error?.message || error}`,
            {
                code: 'chat-insert',
                hint: inserted ? '可以手动保存当前聊天；图片本身仍可下载。' : '',
                cause: error,
            },
        );
    }
    return { path: imageUrl, message };
}

/**
 * Converts a downloaded /view blob to a data URL for the backup exporter.
 */
export function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        if (!blob) {
            resolve('');
            return;
        }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('图片读取失败。'));
        reader.readAsDataURL(blob);
    });
}

export function renameDownload(fileName, prompt = '') {
    const suffix = prompt ? prompt.slice(0, 24).replace(/[^a-zA-Z0-9_-]/g, '_') : 'comfy';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const extension = fileName.includes('.') ? fileName.split('.').pop() : 'png';
    return `ComfyPromptStudio_${stamp}_${suffix}.${extension}`;
}
