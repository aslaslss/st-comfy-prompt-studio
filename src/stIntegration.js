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
import { cleanLlmTagOutput, normalizeTagKey, splitTopLevel } from './promptParser.js';

export class IntegrationError extends Error {
    constructor(message, { code = 'integration', hint = '', cause = null } = {}) {
        super(message);
        this.name = 'IntegrationError';
        this.code = code;
        this.hint = hint;
        if (cause) this.cause = cause;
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
        const text = stripHtml(message.mes).slice(0, 1400);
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

function buildChatCompletionsUrl(apiUrl) {
    let raw = String(apiUrl || '').trim().replace(/\/+$/, '');
    if (!raw) {
        throw new IntegrationError('翻译 API 地址为空。', {
            code: 'translation-config',
            hint: '在设置页填写 OpenAI 兼容地址，例如 http://127.0.0.1:8080/v1。',
        });
    }
    if (/\/chat\/completions$/i.test(raw)) return raw;
    if (/\/v1$/i.test(raw)) return `${raw}/chat/completions`;
    if (/\/v1\//i.test(raw)) return `${raw.replace(/\/+$/, '')}/chat/completions`;
    try {
        const parsed = new URL(raw);
        if (!parsed.pathname || parsed.pathname === '/') {
            return `${parsed.origin}/v1/chat/completions`;
        }
        return `${raw}/chat/completions`;
    } catch {
        throw new IntegrationError(`翻译 API 地址格式不正确：${raw}`, {
            code: 'translation-config',
        });
    }
}

function extractChatCompletionText(payload) {
    const choice = payload?.choices?.[0];
    const content = choice?.message?.content ?? choice?.text ?? '';
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content.map((part) => (typeof part === 'string' ? part : part?.text || '')).join(' ');
    }
    return '';
}

/**
 * Calls the optional OpenAI-compatible endpoint configured in Settings.
 * @returns {Promise<string>} raw model text
 */
export async function generateWithTranslationApi(prompt, config, options = {}) {
    const url = buildChatCompletionsUrl(config?.apiUrl);
    const model = String(config?.model || '').trim();
    if (!model) {
        throw new IntegrationError('翻译 API 的模型名称为空。', {
            code: 'translation-config',
            hint: '请在设置页填写模型名（例如 qwen2.5:7b 或 gpt-4o-mini）。',
        });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(config?.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
            },
            body: JSON.stringify({
                model,
                messages: [
                    { role: 'system', content: String(options?.systemPrompt || '').trim() || buildSystemInstruction(config) },
                    { role: 'user', content: String(prompt ?? '') },
                ],
                temperature: 0.2,
                max_tokens: Math.min(4000, Math.max(200, Number(options?.maxTokens) || 500)),
            }),
            signal: controller.signal,
            credentials: 'omit',
        });
        const text = await response.text();
        if (!response.ok) {
            throw new IntegrationError(`翻译 API 返回 HTTP ${response.status}：${text.slice(0, 300)}`, {
                code: 'translation-api',
                hint: '请检查地址、模型名和 Key；如果浏览器跨域拦截，给翻译服务开启 CORS。',
            });
        }
        let payload;
        try {
            payload = JSON.parse(text);
        } catch {
            throw new IntegrationError('翻译 API 返回的不是 JSON。', { code: 'translation-api', details: text.slice(0, 300) });
        }
        const content = extractChatCompletionText(payload);
        if (!content) {
            throw new IntegrationError('翻译 API 返回内容为空。', { code: 'translation-api' });
        }
        return content;
    } catch (error) {
        if (error instanceof IntegrationError) throw error;
        if (error?.name === 'AbortError') {
            throw new IntegrationError('翻译 API 请求超时（45 秒）。', { code: 'translation-timeout' });
        }
        throw new IntegrationError(`连接翻译 API 失败：${error?.message || error}`, {
            code: 'translation-network',
            hint: `请确认 ${url} 可访问；跨域时需要在翻译服务端允许 CORS。`,
            cause: error,
        });
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Dispatches a structured (system + user) prompt to whichever LLM provider the
 * user configured for the extension: SillyTavern's quiet prompt or the
 * optional OpenAI-compatible endpoint. Used by the character/wardrobe
 * extraction engine and style conversion.
 * @returns {Promise<string>} raw model text
 */
export async function generateWithConfiguredLLM({
    systemPrompt = '',
    userPrompt = '',
    responseLength = 1200,
    config = null,
    quietName = 'Comfy Prompt Studio Extract',
} = {}) {
    const cfg = config || {};
    const system = String(systemPrompt || '').trim();
    const user = String(userPrompt || '').trim();
    if (cfg?.provider === 'api') {
        return generateWithTranslationApi(user, { ...cfg, systemPrompt: system || cfg.systemPrompt }, {
            systemPrompt: system || cfg.systemPrompt,
            maxTokens: Math.max(800, Number(responseLength) || 1200),
        });
    }
    const prompt = system ? `${system}\n\n${user}` : user;
    return generateWithSTLLM(prompt, { responseLength, quietName });
}

async function translateThroughProvider(prompt, config) {
    if (config?.provider === 'api') {
        return generateWithTranslationApi(prompt, config);
    }
    return generateWithSTLLM(prompt, { responseLength: 400, quietName: 'Comfy Prompt Studio Translate' });
}

/**
 * Translates free text into one or more English/Danbooru tags.
 * @returns {Promise<{tags: string[], raw: string}>}
 */
export async function translateTextToTags(text, config) {
    const input = String(text ?? '').trim();
    if (!input) {
        throw new IntegrationError('要翻译的内容为空。', { code: 'translation-input' });
    }
    const prompt = [
        buildSystemInstruction(config),
        'Translate the following phrase into concise English Danbooru image tags.',
        'Prefer tags commonly used on Danbooru. Output comma-separated tags only.',
        '',
        `Text: ${input}`,
    ].join('\n');
    const raw = await translateThroughProvider(prompt, config);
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
 * Batched translation for the editor's Chinese capsules. One LLM/API request is
 * used for all items; results keep the original order.
 * @param {string[]} items
 * @returns {Promise<{translations: string[], warnings: string[]}>}
 */
export async function translateTagList(items, config) {
    const list = (items || []).map((item) => String(item ?? '').trim());
    if (!list.length) return { translations: [], warnings: [] };
    const prompt = [
        buildSystemInstruction(config),
        'Translate each numbered Chinese expression into one concise English Danbooru image tag.',
        'Keep the same numbering. Output exactly one line per input in the form "1. english tag".',
        'Do not add explanations.',
        '',
        ...list.map((item, index) => `${index + 1}. ${item}`),
    ].join('\n');
    const raw = await translateThroughProvider(prompt, config);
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
export async function aiComposeTags({ chatCount = 6, libraryTags = [], currentTags = [], config = null } = {}) {
    const { excerpt, characterName, messages } = getRecentChatExcerpt(chatCount);
    if (!excerpt) {
        throw new IntegrationError('当前聊天没有可用消息，无法读取剧情。', { code: 'no-chat' });
    }
    const allowed = (libraryTags || []).filter((tag) => tag && tag.en);
    if (!allowed.length) {
        throw new IntegrationError('标签库为空，没有可供 AI 选择的标签。', { code: 'no-tags' });
    }
    const limited = allowed.slice(0, 500);
    const allowedList = limited.map((tag) => `${tag.en}${tag.zh ? ` = ${tag.zh}` : ''}`).join('\n');
    const prompt = [
        'You are selecting Danbooru image prompt tags for a roleplay scene.',
        `Current character/group: ${characterName}`,
        'Read the chat excerpt and choose 10 to 20 tags that describe the visible scene, character appearance, pose, composition, lighting and atmosphere.',
        'You MUST choose tags only from the allowed library below. Do not invent tags. Do not include opinions.',
        'Return only comma-separated English tags on one line.',
        currentTags.length ? `Tags already in the editor (avoid repeating them): ${currentTags.join(', ')}` : '',
        '',
        'Allowed tag library:',
        allowedList,
        '',
        'Chat excerpt:',
        excerpt,
    ].filter(Boolean).join('\n');
    const raw = await generateWithSTLLM(prompt, { responseLength: 500, quietName: 'Comfy Prompt Studio AI Tags' });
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
