/**
 * Default values for Comfy Prompt Studio.
 *
 * Deliberately contains NO default tag library and NO example workflow.
 * The user imports their own ComfyUI API workflow and tag library.
 * These defaults therefore cover only the extension's connection-neutral
 * scaffolding: size presets, a fixed-prompt preset, profile parameters,
 * random-rule placeholder and translation settings.
 */

export const DEFAULT_SIZE_PRESETS = [
    { id: 'size_512_512', label: '512x512 (1:1)', width: 512, height: 512 },
    { id: 'size_768_1024', label: '768x1024 (3:4)', width: 768, height: 1024 },
    { id: 'size_832_1216', label: '832x1216 (竖图)', width: 832, height: 1216 },
    { id: 'size_1024_1024', label: '1024x1024 (1:1)', width: 1024, height: 1024 },
    { id: 'size_1216_832', label: '1216x832 (横图)', width: 1216, height: 832 },
    { id: 'size_1024_1536', label: '1024x1536 (2:3)', width: 1024, height: 1536 },
    { id: 'size_1536_1024', label: '1536x1024 (3:2)', width: 1536, height: 1024 },
    { id: 'size_1920_1080', label: '1920x1080 (16:9)', width: 1920, height: 1080 },
];

export const DEFAULT_FIXED_PRESET = {
    id: 'fx_default',
    name: '默认',
    pre: 'masterpiece, best quality, highly detailed',
    post: '',
    negative: 'lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, jpeg artifacts, signature, watermark, username, blurry',
    triggers: {
        enabled: true,
        rules: [
            {
                id: 'rule_example_rain',
                name: '雨天氛围补充',
                enabled: true,
                source: 'chat_latest',
                mode: 'contains',
                // "contains" mode splits multiple keywords with "|", so the
                // example rule must use "|" rather than a comma.
                pattern: 'rain|雨',
                action: 'append_post',
                value: 'rain, wet hair, cinematic lighting',
                loraName: '',
            },
        ],
    },
};

export const DEFAULT_PROFILE = {
    id: 'profile_default',
    name: '默认档案',
    workflowId: '',
    fixedPresetId: 'fx_default',
    comfyApi: {
        timeoutSec: 1800,
        concurrency: 2,
    },
    gen: {
        // 工作流导入后，由用户在模型/采样覆盖区选择。
        model: '',
        sampler: 'euler',
        scheduler: 'normal',
        vae: 'Automatic',
        clip: '',
        width: 832,
        height: 1216,
        steps: 28,
        cfg: 6,
        seed: -1,
        sizePresetId: 'size_832_1216',
    },
    loras: [],
    fixLoraSyntax: true,
    fallbackPromptLoras: true,
};

export const DEFAULT_RANDOM_RULES = {
    // 分类规则由用户在标签库导入后配置；这里不预置任何分类。
    categories: [],
    mandatory: '',
    exclude: '',
};

export const DEFAULT_TRANSLATION = {
    provider: 'llm',
    apiUrl: 'http://127.0.0.1:8080/v1',
    apiKey: '',
    model: '',
    systemPrompt: 'Return only comma-separated Danbooru tags in English. No explanations, no quotes, no markdown.',
    // 副 API（全局 AI 服务）参数：全部带默认值，旧版设置由 mergeDefaults 补齐。
    pathMode: 'auto', // 'auto' | 'none' | 'v1'
    apiPathStyle: '', // 自动探测成功后记住的路径规则：'' | 'none' | 'v1'
    fallbackToLLM: false,
    stream: true, // 真流式 SSE（默认开启，防 499/代理断连）
    sendSafetySettings: true, // 全局发送 Gemini BLOCK_NONE 安全参数
    thinkingMode: 'auto', // 'auto' | 'off' | 'low' | 'medium' | 'high'
    maxTokens: 2048,
    temperature: 0.3,
    timeoutSec: 180,
    models: [],
    modelsFetchedAt: 0,
};

/**
 * Default shape of one saved API profile. Profiles are stored in
 * extensionSettings[st-comfy-prompt-studio].apiProfiles keyed by id; the
 * active one mirrors the live `translation` + `ui.aiChatCount` settings.
 */
export const DEFAULT_API_PROFILE = {
    id: 'api_default',
    name: '默认 API 配置',
    provider: 'llm',
    apiUrl: 'http://127.0.0.1:8080/v1',
    pathMode: 'auto',
    detectedPathMode: '',
    apiKey: '',
    model: '',
    cachedModels: [],
    stream: true,
    sendSafetySettings: true,
    thinkingMode: 'auto',
    maxTokens: 2048,
    temperature: 0.3,
    timeoutSec: 180,
    recentChatCount: 6,
    systemPrompt: 'Return only comma-separated Danbooru tags in English. No explanations, no quotes, no markdown.',
    fallbackToStLlm: false,
};

/**
 * Per-feature AI routing & retry settings (v1.5.0).
 * mode:
 *  - 'default'     → follow active default API profile (legacy compatible)
 *  - 'llm'         → force SillyTavern main LLM for all features
 *  - 'per_feature' → each feature picks its own preset / ST LLM + retry toggle
 */
export const DEFAULT_AI_ROUTING = {
    mode: 'default',
    maxRetries: 1,
    features: {
        storyPrompt: { target: 'default', retry: true },
        chatIllustration: { target: 'default', retry: true },
        extractWardrobe: { target: 'default', retry: true },
        translateRewrite: { target: 'default', retry: true },
        stylePolishSplit: { target: 'default', retry: true },
        aiCompose: { target: 'default', retry: true },
        aiAssistant: { target: 'default', retry: true },
    },
};

export const DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT = [
    'You are a storyboard director generating ComfyUI illustration specs for a roleplay message.',
    'CRITICAL RULES:',
    '1. NEVER invent, alter, or rewrite physical appearance (hair, eyes, face, body, skin) for characters that exist in the provided Character Library. Reference them ONLY by matchedCharacterId and/or @CharacterName.',
    '2. For outfits: if an existing outfit in the Outfit Library fits, output matchedOutfitId; otherwise output a pure garment description WITHOUT wearing/person nouns.',
    '3. Return STRICT JSON ONLY (an array of {{count}} objects, no markdown code fences, no commentary):',
    '[{"anchorParagraph":0,"anchorQuote":"short excerpt from that paragraph","title":"short Chinese caption","matchedCharacterIds":["char_id"],"characterMentions":["@Name"],"matchedOutfitId":"","outfitText":"","scenePrompt":"action, pose, expression, framing, lighting, setting in {{style}} style","newCharacters":[]}]',
    '4. If a brand-new unnamed or unlisted character visibly appears, put {"name":"...","gender":"female|male|other","appearance":"..."} in newCharacters.',
].join('\n');

export const DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT = [
    'Target illustration count: {{count}}',
    'Prompt style: {{style}}',
    '',
    'Character Library (id | name | aliases):',
    '{{characters}}',
    '',
    'Outfit Library (id | name | part):',
    '{{outfits}}',
    '',
    'Recent chat context:',
    '{{recent_chat}}',
    '',
    'Latest message to illustrate (paragraphs indexed from 0):',
    '{{message}}',
].join('\n');

export const DEFAULT_CHAT_ILLUSTRATION = {
    enabled: false,
    triggerMode: 'manual', // 'manual' | 'auto'
    layoutMode: 'inline', // 'inline' | 'gallery'
    countMode: '1', // '1' | '2' | '3' | 'custom' | 'smart'
    customCount: 1,
    smartMaxCount: 3,
    autoAddNewChar: false,
    collapsePolicy: 'latest2', // 'all_open' | 'latest2' | 'all_collapsed'
    systemPrompt: DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
    userPrompt: DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
};

export const DEFAULT_CUSTOM_KEYWORDS = [];
