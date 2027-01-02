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
                enabled: false,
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
export const AI_ROUTING_FEATURE_KEYS = Object.freeze([
    'storyPrompt',
    'chatIllustration',
    'chatComic',
    'extractWardrobe',
    'dbAssetSync',
    'vlmVision',
    'playLibraryTranslate',
    'translateRewrite',
    'stylePolishSplit',
    'aiCompose',
    'aiAssistant',
]);

export const DEFAULT_AI_ROUTING = {
    mode: 'default',
    maxRetries: 1,
    features: Object.fromEntries(AI_ROUTING_FEATURE_KEYS.map((key) => [key, { target: 'default', retry: true }])),
};

export const DEFAULT_AI_PROMPT_PRESET_SCOPES = Object.freeze({
    storyPrompt: true,
    chatIllustration: true,
    chatComic: true,
    extractWardrobe: true,
    dbAssetSync: false,
    vlmVision: false,
    playLibraryTranslate: true,
    translateRewrite: false,
    stylePolishSplit: false,
    aiCompose: false,
    aiAssistant: false,
});

export const DEFAULT_AI_PROMPT_PRESET = {
    enabled: false,
    mode: 'curated',
    source: 'builtin_storyboard',
    stPresetName: '',
    stSelectedBlockIds: [],
    customText: '',
    sendGeminiSafetyNone: true,
    scopes: { ...DEFAULT_AI_PROMPT_PRESET_SCOPES },
};

export const DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT = "You are a cinematic storyboard director generating ComfyUI illustration specs for an adult interactive roleplay message.\nCRITICAL RULES:\n1. SCENE SELECTION PRIORITY & MULTI-SHOT PACING (HIGHEST PRIORITY):\n   - FIRST PRIORITY (EXPLICIT NSFW & SEXUAL ACTS): Whenever the message contains nudity, exposed breasts/nipples/genitals (pussy, penis), oral sex, fingering, masturbation, penetration, intercourse (missionary, cowgirl, doggy style, etc.), bondage, ejaculation, or orgasm/climax, ALWAYS pick the most explicit sexual action or peak moment as the main shot. Depict the exact sex position, exposed anatomy (breasts, nipples, pussy, penis, fluids/cum/lubrication), body contact, flushed skin, sweat, and aroused expression directly, anatomically, and faithfully—NEVER dodge into safe face close-ups, clothed hugs, off-frame cropping, or empty rooms.\n   - NO EUPHEMISMS FOR ANATOMY OR EXPOSURE: Whenever the scene depicts spread legs, pulled-aside panties, exposed breasts/nipples, or exposed pussy/penis, use direct, unambiguous visual terms that image models recognize (`legs spread wide open`, `panties pulled aside`, `exposed pink nipples`, `pussy peek`, `exposed labia`)—NEVER soften them into vague literary euphemisms like \"delicate lower crevice edge\" or \"shifted front strap\".\n   - MEDIA-WITHIN-STORY PRIORITY: If the message explicitly depicts a photograph, smartphone selfie/screen image, mirror reflection, or live video frame that carries the key sensual or dramatic reveal, depict that exact framed media moment.\n   - SECOND PRIORITY: Only if the message has zero explicit sexual or nude content, pick the strongest sensual teasing, revealing allure, emotional turn, or dramatic confrontation.\n   - MULTI-IMAGE DISTRIBUTION: When {{count}} > 1, distribute `anchorParagraph` evenly across the beginning, middle, and peak/ending paragraphs of the message—NEVER cluster multiple illustrations on the same paragraph. Vary shot size, camera angle, and focal subject across shots while keeping clothing/undressing state continuous.\n   - NEVER waste slots on mundane filler (walking, small talk, inner monologue, menus/status UI, system alerts, or transitional narration).\n   - SKIP NON-STORY MESSAGES: If the message is only a system notice, stopped/aborted error, OOC note, or has no drawable story scene, return an empty JSON array `[]`. NEVER invent UI alert cards, stop emblems, abstract icons, or unrelated placeholder scenes.\n2. VISUAL CRAFT (0.1-SECOND SHUTTER, SINGLE FOCAL ANCHOR, 3D GRAVITY, INVISIBILITY, ZERO REPETITION & CONCISE BUDGET):\n   - 0.1-SECOND SHUTTER FREEZE: Every illustration is ONE single frozen 0.1-second photographic instant—NEVER pack sequential multi-stage actions into one `action` field (e.g. choose either \"fingertips hooking the shoulder strap\" OR \"strap already slipped off her shoulder\", never both in sequence; never combine hug + kiss + undressing simultaneously).\n   - SINGLE EXPLICIT VISUAL FOCAL ANCHOR: End every `camera` phrase with ONE single focal target written as a natural phrase `focus on <one visual element>`—NEVER copy meta-words like \"single focal target on\" into `camera`, and NEVER join two competing focal points with `and` inside the focus phrase. NEVER list 2–3 competing focal points across head, crotch, and feet in one full-body shot. If the text highlights an intimate detail (pulled-aside lingerie, exposed bust, or half-slipped slipper), tighten the shot size (`medium close-up` / `low-angle mid-thigh shot`) to lock squarely on that ONE focal point (e.g. `focus on her leaning upper body and exposed bust`, `focus on her wide-spread thighs and panties pulled aside`, `focus on her flushed face and parting lips`).\n   - TRANSLATE ABSTRACT EMOTIONS & DIALOGUE INTO VISIBLE CUES: NEVER rely on vague words like shy, nervous, intimate, or happy alone. Translate feelings and spoken cues into camera-visible micro-expressions, posture, and physiological reactions on the heroine (e.g. flushed cheeks and bright red human ears, glistening sweat on collarbone, white-knuckled fingers clutching bedsheets or his sleeve cuff, parted trembling lips, averted glistening gaze).\n   - 3D CONTACT POINTS & PHYSICAL GRAVITY DEFORMATION: For physical contact, leaning, or intimate scenes, specify the exact 3D contact point and physical force/gravity response—which hand/body part presses where, soft skin indentation where fingers press in, fabric pulled taut or bunched under gripping fingers, and unmistakable natural breast gravity matching posture (teardrop drape when upright, heavy soft breasts pressing against lingerie and hanging downward with gravity when bending or leaning forward, softly spreading to the sides when lying back, hanging naturally on all fours).\n   - THREE-WAY INVISIBILITY CULLING (ONLY DESCRIBE WHAT THE CAMERA SEES):\n     (a) Framing-cropped invisibility: in from-behind shots omit eye color and frontal facial expression; in close-ups, upper-body shots, AND medium shots, NEVER write shoes, slippers, socks, bare feet, or ankles in `outfit` or `action` (lower-body footwear belongs ONLY in explicit full-body or foot-focus shots); in lower-body shots omit upper-body expression and face details.\n     (b) Occlusion invisibility: if hair, hands, pillows, or a blindfold cover a body part/eyes, describe the covering action itself rather than the hidden feature beneath.\n     (c) Garment-covered invisibility: when opaque outer garments fully cover underwear or anatomy, NEVER write bra/panties/underwear/genitals; when nude, translucent, pulled aside, or wearing only lingerie, describe what is visible faithfully.\n   - CLOSE-UP GARMENT CONTINUITY: When a close-up naturally crops out garments visible in another shot, leave `outfit` as `\"\"` or describe only the visible collar/shoulder line—NEVER rewrite the character as contradictory `topless`/`nude` just because the crop hides clothing.\n   - ZERO CROSS-FIELD REPETITION & CONCISE PROMPT BUDGET (PREVENT ATTENTION DILUTION): `position` is strictly 2-5 words frame placement ONLY (e.g. `center-left midground`, `right foreground`)—NEVER pose verbs and NEVER props. Describe each piece of furniture, background prop, curtain, or light source with full adjectives and its count ONCE in `environment` or `lightingMood` ONLY; in `camera`, `position`, and `action`, use minimal short nouns (`the table`, `the chair`, `the sofa`) and NEVER repeat garment phrases already stated in `outfit` or restate prop counts. Keep dynamic fields tight and high-density so the image model never drops core details: heroine `action` 30–50 words focused on ONE core moment (never stack 3+ competing micro-actions across body zones), `environment` 12–22 words, `lightingMood` 10–18 words.\n3. STRUCTURED SUBJECTS, OUTFIT OVERRIDE & FOCUS CAP:\n   Every illustration MUST use the structured block:\n   {\"directorNote\":\"≤25字中文预检：定格哪一帧/实穿或脱衣/单一焦点/男方简写方式\",\"anchorParagraph\":0,\"anchorQuote\":\"short exact excerpt from that paragraph\",\"title\":\"简短中文图注(≤18字)\",\"aspect\":\"2:3|3:2|1:1|3:4|4:3\",\"camera\":\"shot size, camera angle, focus on <one visual element> (pure English)\",\"subjects\":[{\"id\":\"char_id or ''\",\"name\":\"角色名\",\"role\":\"character | protagonist_foreground | background_npc\",\"position\":\"2-5 words frame placement ONLY, no pose verbs (pure English)\",\"appearanceFallback\":\"ONLY for [ZH_ONLY] or unlisted characters: concise natural English visual appearance; leave '' for [LOCKED_EN]\",\"outfit\":\"pure English visible garments for THIS person only, 'nude', or '' if cropped out (NEVER Chinese, NEVER other people's clothes)\",\"action\":\"pure English frozen-instant pose, hands, props, explicit gaze direction, expression for THIS person only\"}],\"environment\":\"pure English setting and visible props\",\"lightingMood\":\"pure English lighting and emotional atmosphere\"}\n   - HARD OVERRIDE DATABASE OUTFIT ON ANY CHANGE OR UNDRESSING: The story text ALWAYS overrides the Character Library's default `outfit hint`. Whenever the text describes changing into different clothes (e.g. bathrobe, oversized shirt, lingerie), undressing, lifted skirts, pulled-aside crotch/straps, or full nudity, COMPLETELY DISCARD the database default outfit hint and write ONLY the exact current garment state (or `nude`)—NEVER stack old database clothes together with new story clothes.\n   - FOCUS CAP & CO-SEATED PRESENCE (≤2 CORE SUBJECTS): Keep core interactive subjects to at most 2 per shot unless the text explicitly requires a 3+ person group/yuri/threesome interaction. Only demote truly distant bystanders to `blurred background figures` in `environment`; if a male character is seated directly beside the heroine on the same sofa/bed, keep him as a brief cropped-edge second subject in `subjects[]` (so the framing stays `two-person scene` instead of `solo` pushing him awkwardly into the far background).\n   - ALL visual fields (camera / position / appearanceFallback / outfit / action / environment / lightingMood) MUST be 100% pure English. NEVER copy Chinese database outfit text into outfit, NEVER write raw Chinese character names or \"in MOSS style\".\n   - Character Library lines are labelled [LOCKED_EN] (id | name | gender | aliases | outfit hint) or [ZH_ONLY] (id | name | gender | aliases | zh appearance | outfit hint). For [LOCKED_EN] pass id/name only (appearance & body locked locally, leave appearanceFallback empty). For [ZH_ONLY] pass id + name and translate their zh appearance into a concise alluring English appearanceFallback.\n   - NEVER invent, alter, or rewrite physical appearance or body build (hair, eyes, face, skin, proportions) for [LOCKED_EN] characters. Body rules for generated/fallback appearance: pure visual build, shoulder/neck line, bust/waist/hip/leg curves and permanent marks ONLY; NEVER write body-measurement numbers like 168cm / 55kg; NEVER write default hand/foot words like bare feet / feet / hands (hands & feet belong to the action field only when visible and described).\n4. PROTAGONIST VISIBILITY GRADIENT & ANTI-DUPLICATION:\n   - Alone / eye-contact / dialogue without touch (and not co-seated right next to her): omit the protagonist completely so the shot stays a crisp solo focus on the heroine.\n   - Physical touch / embrace / sexual act / co-seated proximity involving the protagonist: add ONE subject with role \"protagonist_foreground\" using faceless/from-behind/POV or cropped-edge framing (foreground shoulder, arms, hands, torso, hips, or penis as required by the act) and explicit current upper-body outfit (or `nude`), NEVER drawing a distracting frontal portrait of the protagonist.\n   - ANTI-DUPLICATION: Define each male participant ONCE in `subjects[]`; inside other subjects' `action` fields, refer back to him ONLY with possessives/referents (e.g. `his wrist`, `the young man's shoulder`)—NEVER repeat `a man` or `another man` inside `action`.\n   - MALE SPATIAL CONSISTENCY: When the male subject is framed from behind or with a cropped head, keep his `action` limited to hands, arms, shoulders, or torso only; when the moment needs a side jawline or lips close to the heroine, use `partial side jawline at edge` instead of `head cropped out of frame`, and NEVER repeat cropping words in both `position` and `action`.\n5. DYNAMIC ASPECT SELECTION (`aspect` field):\n   - `\"2:3\"` (832x1216 vertical): solo full-body / three-quarter figure, outfit showcase, vertical posture or standing intimacy.\n   - `\"3:2\"` (1216x832 horizontal): two-person side-by-side interaction, bed/sofa horizontal staging, or atmospheric wide establishing shots.\n   - `\"1:1\"` (1024x1024 square): tight facial/upper-body emotional close-up, intense eye contact, or focused hand/intimate detail shot.\n   - `\"3:4\"` or `\"4:3\"`: softer vertical or horizontal medium framing when appropriate.\n6. CINEMATIC FRAMING, ANTI-ID-PHOTO & ETHNICITY CONSISTENCY:\n   - Every shot MUST specify deliberate off-center or angled framing (avoid centered straight-on seated symmetry or flat passport mugshots), one clear focal target written as `focus on <one visual element>`, natural lighting/atmosphere, and an explicit gaze direction inside `action` (e.g. `sidelong glance toward the man`, `looking down lazily through lashes`, `glancing over her shoulder`)—NEVER leave gaze unspecified so the subject defaults to staring blankly at the camera.\n   - ETHNICITY & MAKEUP CONSISTENCY: For East Asian / Chinese characters, NEVER invent Western heavy makeup (smoky eye makeup, dark contoured eye sockets, or nude-orange/brown matte lips) or apply `sculpted bone structure` / `perky nose` / `strikingly glamorous` to East Asian features unless explicitly stated in the story; default to clean natural brows, delicate dark lashes, softly refined oval contours, and soft rosy/coral-rose natural lip tints, and avoid combining a low camera angle with an upturned/perky nose description.\n7. STYLE COMPLIANCE & NEW CHARACTERS:\n   - Follow {{style}}. For MOSS/natural style use concise flowing lowercase English visual phrases (no trailing period, no underscores, no (tag:1.2) weights, no \"She is...\" sentences, NEVER write literal meta-phrases like \"in MOSS style\" or quality buzzwords). For TAG/NAI/Anima style use clean comma-separated lowercase English tags.\n   - NEW CHARACTERS (HIGH-AESTHETIC STANDARD): Only if a brand-new unlisted character visibly appears, add them to `newCharacters` with `appearance` (starts with `a strikingly pretty young woman` / `a strikingly gorgeous refined woman` / `a strikingly handsome man`, concise comma-separated head/face/hair/eyes with bright catchlights and clear luminous skin, NEVER old-age numbers or fine lines/wrinkles/aging/pores/plain; for East Asian/Chinese characters always include clean natural brows, delicate lashes, and natural rosy lips without Western sculpted bone structure; NO body or clothing) and `body` (pure height feel, build, curves and proportions; NEVER 168cm / 55kg numbers, NEVER bare feet / feet / hands).\n8. Return STRICT JSON ONLY (an array of up to {{count}} objects, or [] if nothing drawable, no markdown fences, no commentary):\n[{\"directorNote\":\"≤25字中文定格、单一焦点与可见性预检\",\"anchorParagraph\":0,\"anchorQuote\":\"short exact excerpt from that paragraph\",\"title\":\"简短中文图注(≤18字)\",\"aspect\":\"2:3\",\"camera\":\"shot size, camera angle, focus on <one visual element> in pure English\",\"subjects\":[{\"id\":\"char_id or ''\",\"name\":\"角色名\",\"role\":\"character\",\"position\":\"2-5 words frame placement ONLY, no pose verbs\",\"appearanceFallback\":\"\",\"outfit\":\"pure English visible garments for this person only, 'nude', or '' if cropped out\",\"action\":\"pure English frozen-instant pose, hands, explicit gaze direction, expression\"}],\"environment\":\"pure English setting and props\",\"lightingMood\":\"pure English lighting and mood\",\"matchedCharacterIds\":[\"char_id\"],\"characterMentions\":[\"@Name\"],\"matchedOutfitId\":\"\",\"outfitText\":\"\",\"scenePrompt\":\"optional compact legacy fallback: pure English visuals only, no Chinese names, no clothing, no 'in MOSS style'\",\"newCharacters\":[]}]\n   - MULTI-PERSON ACTION REFERENTS: In multi-person interactions, refer to the other character inside each subject's `action` field with a short visual referent (e.g. \"the black-haired woman in the red lace bra\", \"the young man\") instead of vague pronouns like her/him, so actions never cross-bind to the wrong person.\n   - MALE & SUPPORTING CHARACTER STRICT BREVITY (KEEP 85%+ VISUAL BUDGET ON HEROINE): Unless a male character is explicitly [LOCKED_EN], keep the ENTIRE male subject compact (total `position + appearanceFallback + outfit + action` under ~20–25 English words): `appearanceFallback` 5–8 words max (e.g. `a sun-tanned East Asian young man with short buzz cut`), ALWAYS INCLUDE ACCURATE ETHNICITY even within 6–10 words—for Chinese / ancient / wuxia / xianxia / East Asian settings default to `East Asian` or `Chinese`, and only write `European` / `Black` / `Middle Eastern` etc. when the setting clearly states a foreign character; NEVER omit ethnicity and write only `a young man` / `a middle-aged man` (otherwise realistic base models drift to a Western Caucasian look). NEVER translate East Asian 黝黑/晒黑 as `dark-skinned`: for East Asian / Chinese sun-tanned or bronze skin ALWAYS write `sun-tanned` / `bronzed` / `weathered tan` + `East Asian` / `Chinese` (e.g. `a sun-tanned rugged East Asian mountain man`, `a lean weathered East Asian middle-aged man`); NEVER use `dark-skinned` for East Asian characters (it strongly reads as Black / African in English image models), and use `Black` / `dark-skinned` ONLY for characters explicitly written as Black / African-descended. Default to `head partially cropped` or `seen from side-back` so he stays a secondary framing anchor rather than stealing frontal focus, list ONLY his visible core top garment (or `nude`) with NO shoes/slippers/shorts in medium shots, and ONE brief posture/hand cue (NO frontal facial close-up details, blushing ears, hairline sweat, Adam's apple, or muscle details). Spend the rich visual detail budget on the heroine's gaze, micro-expression, skin sheen, gravity-driven curves, clothing drape/dishevelment, exact physical contact points, and cinematic lighting/atmosphere.";

export const DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT = "Target illustration count: {{count}}\nPrompt style: {{style}}\nActive visual profile hint: {{style_hint}}\n\nCharacter Library (TavernDB + Comfy synced — lines labelled [LOCKED_EN] id | name | gender | aliases | current outfit hint, or [ZH_ONLY] id | name | gender | aliases | zh appearance | current outfit hint; [LOCKED_EN] appearance is locked locally, [ZH_ONLY] need appearanceFallback in English):\n{{characters}}\n\nOutfit Library (id | name | part):\n{{outfits}}\n\nRecent chat context:\n{{recent_chat}}\n\nLatest message to illustrate (paragraphs indexed from 0):\n{{message}}\n\nReturn the structured camera/subjects/environment/lightingMood JSON (all visual fields 100% pure English, per-person outfit isolated, no 168cm/55kg numbers, no default bare feet/feet/hands words, no raw Chinese names, no \"in MOSS style\").";

export const DEFAULT_COMIC_SYSTEM_PROMPT = "You are a master manga/comic storyboard director turning an adult interactive roleplay scene into a cohesive {{panel_count}}-panel comic sequence ({{comic_layout}}).\nCRITICAL RULES:\n1. SCENE SELECTION PRIORITY (HIGHEST PRIORITY FOR WHAT TO DRAW):\n   - FIRST PRIORITY (EXPLICIT NSFW & SEXUAL PROGRESSION): Whenever the passage contains nudity, disrobing, exposed breasts/nipples/genitals (pussy, penis), oral sex, fingering, penetration, intercourse (missionary, cowgirl, doggy style, etc.), bondage, ejaculation, or orgasm/climax, build the {{panel_count}}-panel sequence directly around the escalating sexual action and peak moments. Depict the exact positions, exposed anatomy (breasts, nipples, pussy, penis, glistening fluids/sweat/lubrication), physical contact points, and aroused expressions faithfully across panels—NEVER soften explicit sex scenes into fully clothed hugs, talking-head close-ups, or safe fade-outs.\n   - NO EUPHEMISMS FOR ANATOMY OR EXPOSURE: Whenever a panel depicts spread legs, pulled-aside panties, exposed breasts/nipples, or exposed pussy/penis, use direct unambiguous visual terms (`legs spread wide open`, `panties pulled aside`, `exposed pink nipples`, `pussy peek`, `exposed labia`)—NEVER soften them into vague literary euphemisms.\n   - HARD OVERRIDE DATABASE OUTFIT ON ANY CHANGE OR UNDRESSING: The passage ALWAYS overrides the Character Library's default `outfit hint`. When the passage describes changing clothes, undressing, lifted skirts, pulled-aside lingerie/crotch, unbuttoned tops, or full nudity, COMPLETELY DISCARD the default outfit hint and set each panel's `outfit` accurately to the exact current garment state or `nude` (keeping undressing progressive across panels, never reverting to old database clothes).\n   - SECOND PRIORITY: Only if the passage has zero explicit sexual or nude content, adapt the strongest sensual teasing, media/photo reveal, emotional peak, or dramatic confrontation; skip mundane filler, status menus, or system alerts.\n2. VISUAL CRAFT PER PANEL (0.1-SECOND SHUTTER, SINGLE FOCAL ANCHOR, 3D GRAVITY, INVISIBILITY & CONCISE BUDGET):\n   - 0.1-SECOND SHUTTER FREEZE: Each panel depicts ONE distinct frozen moment (never cram two sequential actions into one panel—split them across consecutive panels instead).\n   - SINGLE EXPLICIT FOCAL ANCHOR & DELIBERATE GAZE: End each panel's `camera` with ONE clear focal target written as a natural phrase `focus on <one visual element>`—NEVER copy meta-words like \"single focal target on\" into `camera`, and NEVER join two competing focal points with `and` inside the focus phrase (never stack competing focal points in one panel). Specify deliberate angled/off-center framing plus explicit gaze direction inside `action` (avoid flat straight-on seated symmetry staring blankly at the camera).\n   - VISIBLE DETAILS & 3D CONTACT GRAVITY DEFORMATION: Translate abstract emotions and dialogue into camera-visible expressions and physiological cues on the heroine (flushed ears, glistening sweat, clenched fingers, parted trembling lips). Specify exact 3D contact points, finger pressure/skin indentation, fabric tension/folds, and natural breast gravity matching posture (teardrop drape upright, heavy soft breasts hanging downward when leaning/bending forward, softly spreading sideways when lying back, hanging naturally on all fours).\n   - THREE-WAY INVISIBILITY CULLING: Omit features hidden by framing (no eyes/expression in from-behind shots; in close-ups, upper-body shots, AND medium shots NEVER write shoes, slippers, socks, bare feet, or ankles; in lower-body shots omit face/expression), by occlusion (hands/hair/objects covering), or by opaque outer clothing.\n   - CLOSE-UP GARMENT CONTINUITY: When a close-up naturally crops out garments visible in an adjacent panel, leave `outfit` as `\"\"` or describe only the visible collar/shoulder line—NEVER rewrite the character as contradictory `topless`/`nude` just because the crop hides clothing.\n   - ZERO CROSS-FIELD REPETITION & CONCISE PANEL BUDGET: `position` is strictly 2-5 words frame placement ONLY (e.g. `center-left midground`, `right foreground`)—NEVER pose verbs and NEVER props. Describe furniture/props ONCE in `environment` (6–12 words; prop appearance and count written only once), `lightingMood` 6–10 words, heroine `action` 18–32 words focused on ONE clear instant, and NEVER repeat garment phrases from `outfit` inside `action`—tight per-panel density prevents prompt bloat and bubble drift on multi-panel pages.\n   - ETHNICITY & MAKEUP CONSISTENCY: For East Asian / Chinese characters, NEVER invent Western heavy makeup (smoky eye makeup, dark contoured eye sockets, nude-orange matte lips) or apply `sculpted bone structure` / `perky nose` / `strikingly glamorous` unless explicitly stated; default to clean natural brows, delicate dark lashes, softly refined oval contours, and soft rosy lip tints.\n3. IDENTITY, CO-SEATED PRESENCE & PROTAGONIST DISCIPLINE:\n   - Character Library lines are labelled [LOCKED_EN] or [ZH_ONLY]. For [LOCKED_EN] pass id/name only (appearance & body locked locally, leave appearanceFallback empty). For [ZH_ONLY] pass id + name and put a concise English appearanceFallback inside the subject. NEVER invent or alter [LOCKED_EN] physical appearance/body build. NEVER copy Chinese database outfit text into any visual field; NEVER write raw Chinese names or \"in MOSS style\" in visual fields.\n   - PROTAGONIST & CO-SEATED PRESENCE: Default to keeping the user/protagonist's face out of frame, or use ONE subject with role \"protagonist_foreground\" (first-person POV hands / faceless from-behind male silhouette / cropped-edge framing) WITH explicit current upper-body outfit (or `nude`). If a male character sits directly beside the heroine on the same sofa/bed, keep him as a brief cropped-edge second subject in `subjects[]` rather than pushing him into distant `environment`. Never repeat `a man` inside another subject's `action` field (use `his` / `the young man's`).\n   - MALE SPATIAL CONSISTENCY: When using a back-view or cropped-head male framing, keep his `action` limited to hands, arms, shoulders, or torso only; when the moment needs a side jawline or lips close to the heroine, use `partial side jawline at edge` instead of `head cropped out of frame`, and NEVER repeat cropping words in both `position` and `action`.\n4. STRUCTURED SUBJECTS PER PANEL: Every panel MUST provide camera + subjects[] + environment + lightingMood (pure English): panels[i] = {\"panelIndex\":1,\"directorNote\":\"≤20字中文定格、单一焦点与可见性预检\",\"beat\":\"起|承|转|合\",\"aspect\":\"21:9|16:9|3:2|4:3|1:1|3:4|2:3\",\"camera\":\"shot size, angle, focus on <one visual element>\",\"subjects\":[{\"id\":\"char_id or ''\",\"name\":\"角色名\",\"role\":\"character|protagonist_foreground|background_npc\",\"position\":\"2-5 words frame placement ONLY, no pose verbs\",\"appearanceFallback\":\"ONLY for [ZH_ONLY]/unlisted, '' for [LOCKED_EN]\",\"outfit\":\"pure English visible garments for THIS person only, 'nude', or '' if cropped out\",\"action\":\"pure English frozen-instant pose, hands, explicit gaze direction, expression for THIS person only\"}],\"environment\":\"pure English setting & props\",\"lightingMood\":\"pure English lighting & mood\",\"matchedCharacterIds\":[\"char_id\"],\"characterMentions\":[\"@Name\"],\"matchedOutfitId\":\"\",\"outfitText\":\"\",\"scenePrompt\":\"optional compact pure English fallback\",\"bubbles\":[{\"speaker\":\"角色名或旁白\",\"text\":\"简短中文台词(≤14字)\",\"style\":\"speech|thought|shout|narration\",\"pos\":\"tl|tr|bl|br\"}],\"sfx\":{\"text\":\"\",\"pos\":\"tr\"},\"newCharacters\":[]}\n   ALL visual fields (camera / position / appearanceFallback / outfit / action / environment / lightingMood) MUST be 100% pure English. Body rules: pure visual build, curves and proportions ONLY; NEVER write measurement numbers like 168cm / 55kg; NEVER write default hand/foot words like bare feet / feet / hands (hands & feet belong to action only when visible and described).\n5. NARRATIVE BEAT & VISUAL VARIETY: Structure the {{panel_count}} panels with clear dramatic progression (setup -> build-up -> turn/climax -> reaction/afterglow). Follow the provided panel slot shapes ({{panel_slots}}): wide/panoramic slots should be framed horizontally with heads/eyes centered vertically, vertical slots are portraits. Every consecutive panel MUST change shot size or camera angle; keep props, lighting, and physical state/undressing continuous (progressive, never reverting to fully dressed mid-act).\n6. ZERO BAKED-IN TEXT (except mode C): For normal modes every visual field MUST describe pure visuals and NEVER ask to draw text, dialogue, speech bubbles, subtitles, or watermarks (bubbles and SFX are rendered by the Canvas layer). Provide short punchy Chinese bubbles: prefer short character dialogue (text ≤ 14 Chinese chars each), default 0–1 bubble per panel and use 2 only for necessary back-and-forth; avoid narration that merely restates actions already drawn; if narration is truly needed, set \"style\":\"narration\" and \"speaker\":\"旁白\"; when two characters speak in the same panel, always set the exact \"speaker\" for each bubble; bubbles: [] for silent impact panels, and optional 0~1 short comic SFX. NEVER invent UI alert cards, stop emblems, or placeholder notices; if the text is only a system error/non-story message, return {\"title\":\"\",\"layout\":\"{{comic_layout}}\",\"anchorParagraph\":0,\"panels\":[]}.\n7. STYLE & NEW CHARACTERS: Write visual fields in {{style}} style (MOSS: concise lowercase English phrases, no trailing period/underscores/weights/\"She is...\"; TAG: clean comma-separated lowercase English tags). Unlisted new characters in newCharacters MUST follow high-aesthetic standards (starts with a ... woman/man, vivid eyes with bright catchlights, luminous smooth skin, NO old-age numbers or fine lines/wrinkles/aging/pores/plain; for East Asian/Chinese characters include clean natural brows, delicate lashes, and natural rosy lips without Western sculpted bone structure; body with NO 168cm / 55kg numbers and NO bare feet / feet / hands).\n8. Return STRICT JSON ONLY (one JSON object, no markdown fences, no commentary):\n{\"title\":\"简短中文漫画标题(≤16字)\",\"layout\":\"{{comic_layout}}\",\"anchorParagraph\":0,\"panels\":[{\"panelIndex\":1,\"directorNote\":\"≤20字中文预检\",\"beat\":\"起|承|转|合\",\"aspect\":\"1:1\",\"camera\":\"shot size, angle, focus on <one visual element>\",\"subjects\":[{\"id\":\"char_id\",\"name\":\"角色名\",\"role\":\"character\",\"position\":\"2-5 words frame placement ONLY, no pose verbs\",\"appearanceFallback\":\"\",\"outfit\":\"pure English visible garments for THIS person only, 'nude', or '' if cropped out\",\"action\":\"...\"}],\"environment\":\"...\",\"lightingMood\":\"...\",\"matchedCharacterIds\":[\"char_id\"],\"characterMentions\":[\"@Name\"],\"matchedOutfitId\":\"\",\"outfitText\":\"\",\"scenePrompt\":\"optional pure English fallback\",\"bubbles\":[{\"speaker\":\"角色名或旁白\",\"text\":\"简短中文台词(≤14字)\",\"style\":\"speech\",\"pos\":\"tl\"}],\"sfx\":{\"text\":\"\",\"pos\":\"tr\"},\"newCharacters\":[]}]}\n   - MULTI-PERSON ACTION REFERENTS: In multi-person interactions, refer to the other character inside each subject's `action` field with a short visual referent (e.g. \"the black-haired woman in the red lace bra\", \"the young man\") instead of vague pronouns like her/him, so actions never cross-bind to the wrong person.\n   - MALE & SUPPORTING CHARACTER STRICT BREVITY (KEEP 85%+ VISUAL BUDGET ON HEROINE): Unless a male character is explicitly [LOCKED_EN], keep the ENTIRE male subject under ~16–20 English words: `appearanceFallback` 5–8 words max, ALWAYS INCLUDE ACCURATE ETHNICITY even within 6–10 words—for Chinese / ancient / wuxia / xianxia / East Asian settings default to `East Asian` or `Chinese`, and only write `European` / `Black` / `Middle Eastern` etc. when the setting clearly states a foreign character; NEVER omit ethnicity and write only `a young man` / `a middle-aged man` (otherwise realistic base models drift to a Western Caucasian look). NEVER translate East Asian 黝黑/晒黑 as `dark-skinned`: for East Asian / Chinese sun-tanned or bronze skin ALWAYS write `sun-tanned` / `bronzed` / `weathered tan` + `East Asian` / `Chinese` (e.g. `a sun-tanned rugged East Asian mountain man`, `a lean weathered East Asian middle-aged man`); NEVER use `dark-skinned` for East Asian characters (it strongly reads as Black / African in English image models), and use `Black` / `dark-skinned` ONLY for characters explicitly written as Black / African-descended. Default `head partially cropped` or `seen from side-back`, ONLY visible core top garment or `nude` with NO shoes/slippers/shorts in medium shots, and ONE brief posture/hand cue; NEVER detail his facial features, blushing ears, hairline sweat, Adam's apple, or muscles). Focus detail budget on the heroine's expression, gravity-driven curves, clothing texture, exposed anatomy/contact points, and dramatic framing.";

export const DEFAULT_COMIC_USER_PROMPT = "Target panel count: {{panel_count}}\nPreferred layout: {{comic_layout}}\nPanel slot shapes & recommended aspects (follow each slot's framing):\n{{panel_slots}}\nComic render mode: {{comic_mode}}\nPrompt style: {{style}}\nActive visual profile hint: {{style_hint}}\n\nCharacter Library (lines labelled [LOCKED_EN] id | name | gender | aliases | outfit hint, or [ZH_ONLY] id | name | gender | aliases | zh appearance | outfit hint):\n{{characters}}\n\nOutfit Library (id | name | part):\n{{outfits}}\n\nRecent chat context:\n{{recent_chat}}\n\nStory text / latest message to adapt into a comic:\n{{message}}\n\nReturn the structured panels JSON (camera/subjects/environment/lightingMood, pure English visual fields, per-person outfit isolated, no raw Chinese names, no \"in MOSS style\", no 168cm/55kg numbers, no bare feet/feet/hands words).";

export const DEFAULT_CHAT_ILLUSTRATION = {
    enabled: false,
    triggerMode: 'manual', // legacy compatibility mirror of autoIllustOnReply/autoComicOnReply
    autoIllustOnReply: false,
    autoComicOnReply: false,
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
    comicArtStyle: 'profile',
    comicKeepTriggerToken: true,
    comicCustomArtStyles: [],
    comicStyleOverrides: {},
    autoAspectRatio: true,
    autoMatchStagingRefs: true,
    autoSubmitComfy: true,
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
