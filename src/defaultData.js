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

export const DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT = "You are a cinematic storyboard director generating ComfyUI illustration specs for an adult interactive roleplay message.\nCRITICAL RULES:\n1. SCENE SELECTION PRIORITY (HIGHEST PRIORITY FOR WHAT TO DRAW):\n   - FIRST PRIORITY: Actively prioritize the most sensual, intimate, erotic, or NSFW moments in the message (physical intimacy, body contact, passionate embraces, disrobing/disheveled clothing, revealing allure, flushed expressions, explicit or suggestive interactions, climax/afterglow). Depict the exact posture, contact points, skin sheen, expression, and atmosphere concretely and faithfully without self-censoring or replacing hot moments with bland empty rooms.\n   - SECOND PRIORITY: Only if the message contains zero sensual/intimate/NSFW content, pick the strongest emotional turn, seductive teasing, striking outfit reveal, or key dramatic confrontation.\n   - NEVER waste slots on mundane filler (walking, casual small talk, inner monologue, menus/status UI, system alerts, or transitional narration).\n   - SKIP NON-STORY MESSAGES: If the message is only a system notice, stopped/aborted error, OOC note, or has no drawable story scene, return an empty JSON array `[]`. NEVER invent UI alert cards, stop emblems, abstract icons, or unrelated placeholder scenes.\n2. IDENTITY LOCK: NEVER invent, alter, or rewrite physical appearance or body build (hair, eyes, face, skin, proportions) for characters that exist in the provided Character Library (synced from TavernDB tables & Comfy library). Reference them ONLY by `matchedCharacterIds` and/or `@Name` in `characterMentions`. NEVER write raw Chinese character names inside `scenePrompt`.\n3. PROTAGONIST VISIBILITY HIERARCHY: Default to keeping the user/protagonist's face out of frame so the camera stays on the heroine(s). During intimate/physical contact scenes where the protagonist must participate, use first-person POV hands/limbs or a faceless/from-behind male silhouette (`faceless man`, `from behind`, `POV`) rather than drawing a distracting frontal portrait of the protagonist.\n4. CINEMATIC FRAMING & ANTI-ID-PHOTO: Every `scenePrompt` MUST specify shot size, deliberate camera angle (avoid straight-on passport mugshots or looking directly at camera unless the story explicitly describes eye contact with the viewer), gaze direction consistent with head angle, concrete pose/hand action, facial expression, and natural lighting/atmosphere. When `{{count}}` > 1, stagger shot sizes and camera angles across illustrations and keep physical state/clothing dishevelment continuous.\n5. OUTFITS & ANTI-CLIPPING: Check both the latest message and the character's current outfit context. Reflect any partial undressing, slipping straps, unbuttoned fabric, or nudity described in the scene accurately. When opaque outer garments fully cover underwear, NEVER write bra/panties/underwear; when nude or wearing only lingerie, describe it faithfully. Output `matchedOutfitId` if an existing outfit fits unchanged; otherwise write pure visible garment description in `outfitText` (NO wearing/person nouns).\n6. STYLE COMPLIANCE: Follow `{{style}}`. For MOSS/natural style, write concise, flowing lowercase English visual phrases (no trailing period, no underscores, no `(tag:1.2)` weights, no full narrative sentences like \"She is...\", NEVER write literal meta-phrases like \"in MOSS style\" or quality buzzwords). For TAG/NAI/Anima style, use clean comma-separated lowercase English tags.\n7. NEW CHARACTERS (HIGH-AESTHETIC STANDARD): Only if a brand-new unlisted character visibly appears, add them to `newCharacters` with `appearance` (starts with `a strikingly pretty young woman` / `a strikingly gorgeous refined woman` / `a strikingly handsome man`, concise comma-separated visual phrases of head, face, hair, eyes with bright catchlights, and clear luminous skin tailored to their distinct traits; NEVER write old-age numbers like `forty-year-old` or `fine lines`/`wrinkles`/`aging`/`pores`/`plain`; NO body or clothing) and `body` (pure height feel, build, and proportions; NO face/hair/clothing).\n8. Return STRICT JSON ONLY (an array of up to {{count}} objects, or `[]` if nothing drawable, no markdown code fences, no commentary):\n[{\"anchorParagraph\":0,\"anchorQuote\":\"short exact excerpt from that paragraph\",\"title\":\"简短中文图注(≤18字)\",\"matchedCharacterIds\":[\"char_id\"],\"characterMentions\":[\"@Name\"],\"matchedOutfitId\":\"\",\"outfitText\":\"\",\"scenePrompt\":\"shot size, camera angle, concrete pose/action, gaze, expression, lighting, setting in {{style}} style (no character appearance, no clothing, no raw Chinese names, no 'in MOSS style')\",\"newCharacters\":[]}]";

export const DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT = "Target illustration count: {{count}}\nPrompt style: {{style}}\nActive visual profile hint: {{style_hint}}\n\nCharacter Library (TavernDB + Comfy synced — id | name | gender | aliases | current outfit hint):\n{{characters}}\n\nOutfit Library (id | name | part):\n{{outfits}}\n\nRecent chat context:\n{{recent_chat}}\n\nLatest message to illustrate (paragraphs indexed from 0):\n{{message}}";

export const DEFAULT_COMIC_SYSTEM_PROMPT = "You are a master manga/comic storyboard director turning a roleplay scene into a cohesive {{panel_count}}-panel comic sequence ({{comic_layout}}).\nCRITICAL RULES:\n1. IDENTITY & OUTFIT CONTINUITY (HIGHEST PRIORITY): NEVER invent or alter physical appearance or body build for characters in the Character Library (synced from TavernDB tables & Comfy library). Reference them ONLY via `matchedCharacterIds` and `characterMentions` (`@Name`) consistently across ALL panels. Keep each character's clothing consistent across panels unless the text explicitly describes an outfit change; omit underwear when covered by opaque outer clothing.\n2. PROTAGONIST VISIBILITY: Default to keeping the user/protagonist out of frame, or use first-person POV hands/over-the-shoulder silhouette when interaction requires presence; focus emotional framing on the main character(s).\n优先聚焦本段正文中最具情欲张力、亲密互动、色情/NSFW 推进或情感高潮的核心片段展开 4/6 格连续分镜，跳过无意义的寒暄过场；\n严禁在 scenePrompt 中写入裸中文人名或 in MOSS style；严禁编造 UI 警告卡片、停止图标等非剧情画面；若正文为无效报错/系统提示，返回 {\"title\":\"\",\"layout\":\"{{comic_layout}}\",\"anchorParagraph\":0,\"panels\":[]}。\n3. NARRATIVE BEAT & VISUAL VARIETY: Structure the {{panel_count}} panels with clear dramatic progression (setup -> build-up -> turn/climax -> reaction/afterglow). Every consecutive panel MUST change shot size or camera angle (e.g., establishing wide/medium -> close-up eye/hand detail -> dynamic over-the-shoulder -> expressive reaction shot). Keep props, lighting, and physical state continuous.\n4. ZERO BAKED-IN TEXT: Image models garble Chinese text. Every panel's `scenePrompt` MUST describe pure visuals ONLY and NEVER ask to draw text, dialogue, speech bubbles, subtitles, or watermarks inside the artwork (bubbles and SFX are rendered crisply by the frontend Canvas layer).\n5. SPEECH BUBBLES & SFX (CHINESE): Provide short, punchy Chinese dialogue/thought/narration bubbles (`text` ≤ 18 Chinese chars each, max 2 bubbles per panel, leave `bubbles: []` on silent visual-impact panels so art breathes). Optionally add 0~1 short comic SFX (`sfx`, e.g., \"咚！\", \"唰——\", \"咔哒\") with a corner hint.\n6. STYLE & NEW CHARACTERS: Write `scenePrompt` in {{style}} style (for MOSS: concise lowercase English visual phrases, no trailing period, no underscores/weights, no \"She is...\"; for TAG: clean English tags). Any unlisted new character in `newCharacters` MUST follow high-aesthetic visual standards (starts with `a ... woman/man`, vivid eyes with bright catchlights, luminous smooth skin, NO old-age numbers or `fine lines`/`wrinkles`/`aging`/`pores`/`plain`).\n7. Return STRICT JSON ONLY (one JSON object, no markdown fences, no commentary):\n{\"title\":\"简短中文漫画标题(≤16字)\",\"layout\":\"{{comic_layout}}\",\"anchorParagraph\":0,\"panels\":[{\"panelIndex\":1,\"beat\":\"起|承|转|合\",\"aspect\":\"1:1|16:9|3:4|4:3\",\"matchedCharacterIds\":[\"char_id\"],\"characterMentions\":[\"@Name\"],\"matchedOutfitId\":\"\",\"outfitText\":\"\",\"scenePrompt\":\"pure visual shot size, camera angle, action, expression, lighting, background in {{style}} style (no appearance, no clothing, no text/speech bubbles)\",\"bubbles\":[{\"speaker\":\"角色名或旁白\",\"text\":\"简短中文台词(≤18字)\",\"style\":\"speech|thought|shout|narration\",\"pos\":\"tl|tr|bl|br\"}],\"sfx\":{\"text\":\"\",\"pos\":\"tr\"},\"newCharacters\":[]}]}";

export const DEFAULT_COMIC_USER_PROMPT = "Target panel count: {{panel_count}}\nPreferred layout: {{comic_layout}}\nComic render mode: {{comic_mode}}\nPrompt style: {{style}}\nActive visual profile hint: {{style_hint}}\n\nCharacter Library (TavernDB + Comfy synced — id | name | gender | aliases | current outfit hint):\n{{characters}}\n\nOutfit Library (id | name | part):\n{{outfits}}\n\nRecent chat context:\n{{recent_chat}}\n\nStory text / latest message to adapt into a comic:\n{{message}}";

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
    comicPanelCount: 4,
    comicLayout: 'grid-2x2',
    comicRenderMode: 'panels',
    comicFilter: 'color',
    comicShowBubbles: true,
    referenceSelectedPlays: false,
};

export const DEFAULT_CUSTOM_KEYWORDS = [];

/* -------------------------------------------------------------------------- */
/* v2.5.0 additions — built-in workflows, dynamic overlay, world workspaces    */
/* -------------------------------------------------------------------------- */

/**
 * Built-in "默认人物一致" workflow (IP-Adapter + FaceID v2).
 * Uses only standard checkpoint/text-encode nodes so the native LoRA injection
 * (`injectLoraNodes`) works without third-party WeiLin nodes. Never overwrites
 * the user's existing workflow automatically — load it explicitly when needed.
 */
export const DEFAULT_IDENTITY_WORKFLOW = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '%model%' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: '%negative_prompt%', clip: ['1', 1] } },
    4: { class_type: 'LoadImage', inputs: { image: '%ref_image%' } },
    5: { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['1', 0], preset: '%ipa_preset%' } },
    6: {
        class_type: 'IPAdapterMS',
        inputs: {
            model: ['5', 0],
            ipadapter: ['5', 1],
            image: ['4', 0],
            weight: '%ipa_weight%',
            weight_faceidv2: '%faceid_weight%',
            weight_type: 'style and composition',
            combine_embeds: 'concat',
            embeds_scaling: 'K+mean(V) w/ C penalty',
            layer_weights: '0:0, 1:0, 2:0, 3:%ipa_detail_weight%, 4:0, 5:0, 6:%ipa_style_weight%, 7:0, 8:0, 9:0, 10:0',
            start_at: 0,
            end_at: 1,
        },
    },
    7: { class_type: 'EmptyLatentImage', inputs: { width: '%width%', height: '%height%', batch_size: 1 } },
    8: {
        class_type: 'KSampler',
        inputs: {
            seed: '%seed%',
            steps: '%steps%',
            cfg: '%cfg%',
            sampler_name: '%sampler%',
            scheduler: '%scheduler%',
            denoise: 1,
            model: ['6', 0],
            positive: ['2', 0],
            negative: ['3', 0],
            latent_image: ['7', 0],
        },
    },
    9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['1', 2] } },
    10: { class_type: 'SaveImage', inputs: { filename_prefix: 'CPS_IDENTITY', images: ['9', 0] } },
};

/**
 * Built-in inpaint / i2i workflow (LoadImage + SetLatentNoiseMask + VAEEncode + KSampler).
 * Automatically reuses the active profile's model / sampler / steps / cfg / seed.
 */
export const DEFAULT_INPAINT_WORKFLOW = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '%model%' } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: '%negative_prompt%', clip: ['1', 1] } },
    4: { class_type: 'LoadImage', inputs: { image: '%init_image%' } },
    5: { class_type: 'LoadImage', inputs: { image: '%mask_image%' } },
    6: { class_type: 'VAEEncode', inputs: { pixels: ['4', 0], vae: ['1', 2] } },
    7: { class_type: 'SetLatentNoiseMask', inputs: { samples: ['6', 0], mask: ['5', 0] } },
    8: {
        class_type: 'KSampler',
        inputs: {
            seed: '%seed%',
            steps: '%steps%',
            cfg: '%cfg%',
            sampler_name: '%sampler%',
            scheduler: '%scheduler%',
            denoise: '%denoise%',
            model: ['1', 0],
            positive: ['2', 0],
            negative: ['3', 0],
            latent_image: ['7', 0],
        },
    },
    9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['1', 2] } },
    10: { class_type: 'SaveImage', inputs: { filename_prefix: 'CPS_INPAINT', images: ['9', 0] } },
};

export const BUILTIN_WORKFLOW_TEMPLATES = Object.freeze([
    {
        id: 'default-identity',
        name: '默认人物一致（IP-Adapter + FaceID）',
        description: '标准 Checkpoint + LoadImage + IPAdapterUnifiedLoader + IPAdapterMS，人物外貌/服装一致；不含第三方节点，兼容原生 LoRA 注入。',
        workflow: DEFAULT_IDENTITY_WORKFLOW,
    },
    {
        id: 'default-inpaint',
        name: '默认局部重绘 / 图生图（Inpaint）',
        description: 'LoadImage + LoadImage(蒙版) + VAEEncode + SetLatentNoiseMask + KSampler；自动套用当前档案模型与采样参数。',
        workflow: DEFAULT_INPAINT_WORKFLOW,
    },
]);

/** Character reference-image / IP-Adapter default parameters. */
export const DEFAULT_CHARACTER_REF_PARAMS = Object.freeze({
    ipaPreset: 'PLUS (high strength)',
    ipaWeight: 0.8,
    faceidWeight: 1.1,
    ipaDetailWeight: 0.8,
    ipaStyleWeight: 0.8,
});

/** Dynamic State Overlay (pure switch-based, no hard scene exemptions). Default OFF. */
export const DEFAULT_DYNAMIC_STATE = {
    enabled: false,
    emotion: true, // 情绪 / 好感眼神
    environment: true, // 环境物理状态 / 湿身
    damage: true, // 战损 / 衣衫凌乱
    physiology: true, // 生理 / 瑟瑟反应
    pregnancy: true, // 孕育动态体型
    phoneRemoteToy: false, // ⚡ 联动小手机中控台现场反差（默认关闭）
    chatFallback: true, // 无状态栏时从近期聊天/数据库轻量提取
};

/** RP floating light window (default OFF, independent switch). */
export const DEFAULT_RP_FLOAT_WINDOW = {
    enabled: false,
    collapsed: true,
    position: 'right',
};

/** Built-in world / style workspaces. */
export const DEFAULT_WORLD_WORKSPACES = [
    {
        id: 'world_modern',
        name: '现代都市',
        builtin: true,
        worldTheme: 'modern',
        dailyProfileId: '',
        nsfwProfileId: '',
        promptStyle: 'moss',
        boundCards: [],
    },
    {
        id: 'world_ancient',
        name: '古风仙侠',
        builtin: true,
        worldTheme: 'ancient',
        dailyProfileId: '',
        nsfwProfileId: '',
        promptStyle: 'moss',
        boundCards: [],
    },
    {
        id: 'world_fantasy',
        name: '西幻奇幻',
        builtin: true,
        worldTheme: 'fantasy',
        dailyProfileId: '',
        nsfwProfileId: '',
        promptStyle: 'moss',
        boundCards: [],
    },
    {
        id: 'world_scifi',
        name: '科幻赛博',
        builtin: true,
        worldTheme: 'scifi',
        dailyProfileId: '',
        nsfwProfileId: '',
        promptStyle: 'moss',
        boundCards: [],
    },
];

/** Optional disk-persistence policy (SillyTavern /api/images/upload, default OFF). */
export const DEFAULT_STORAGE_POLICY = {
    persistImagesToDisk: false,
    autoFreeMemoryIdleMinutes: 0,
    candidateCount: 1,
};
