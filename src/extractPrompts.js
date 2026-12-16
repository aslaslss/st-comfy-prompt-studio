/**
 * Built-in prompts for the character & wardrobe extraction engine.
 *
 * The system prompts are bundled in the extension (ready to use out of the
 * box) and may be temporarily tweaked in the wizard's "高级 / 查看提示词"
 * section. Pure functions only — no DOM / storage / network access.
 */
import {
    OUTFIT_PART_IDS,
    classifyOutfitPart,
    normalizeGender,
    normalizeOutfitPart,
} from './wardrobe.js';

export const EXTRACT_STYLES = Object.freeze([
    {
        id: 'moss',
        label: '自然语言 (MOSS)',
        short: 'MOSS',
        description: '流畅、具体的英文自然语言名词短语，侧重五官细节、发质、体型与服装材质剪裁，不使用下划线和 (tag:1.2) 权重语法。',
        rules: [
            '使用流畅、连贯的英文自然语言名词短语（单一短语，首字母小写，专有名词除外），末尾不加句号或任何标点，不要写成逗号堆叠的 Tag 列表。',
            '禁止使用下划线连接单词（写 long black hair 而不是 long_black_hair）。',
            '禁止使用 (tag:1.2) 这类权重括号语法。',
        ],
    },
    {
        id: 'tag',
        label: 'Danbooru Tag',
        short: 'Tag',
        description: '标准英文逗号分隔 Tag（如 1girl, long black hair, bangs, slender）。',
        rules: [
            '输出标准 Danbooru 风格英文 Tag，用英文逗号加空格分隔。',
            'Tag 使用小写字母与下划线（如 long_black_hair, silver_eyes, slender）。',
            '不要写完整句子，不要使用权重括号。',
            '可以包含 1girl / 1boy 等人数与性别 Tag。',
        ],
    },
    {
        id: 'anima',
        label: 'Anima',
        short: 'Anima',
        description: '适配 CircleStone Anima 模型的风格（小写标签、用空格替代下划线，可带简短自然语言短语，禁止输出 score_* 系列词）。',
        rules: [
            '适配 CircleStone Anima 模型：全部使用小写字母。',
            '标签之间用英文逗号分隔，Tag 内部用空格替代下划线（写 long black hair，不要写 long_black_hair）。',
            '可以带少量简短自然语言短语来补充细节，但保持简洁。',
            '禁止输出任何 score_* 系列词（如 score_9、score_8_up 等）。',
        ],
    },
    {
        id: 'nai',
        label: 'NovelAI (NAI)',
        short: 'NAI',
        description: '适配 NAI 习惯的清晰英文 Tag 序列，不使用 SD 风格权重括号。',
        rules: [
            '输出 NovelAI 习惯的清晰英文 Tag 序列，用英文逗号加空格分隔，质量词在前、主体与细节在后。',
            'Tag 使用小写字母，下划线或空格均可但保持统一（优先下划线）。',
            '禁止使用 SD / WebUI 风格的权重括号（如 (tag:1.2)、((tag))）。',
            '不要输出解释或句子。',
        ],
    },
]);

export function getExtractStyle(styleId) {
    return EXTRACT_STYLES.find((style) => style.id === styleId) || EXTRACT_STYLES[0];
}

/**
 * Extra extraction rules injected only for the natural-language (MOSS) style.
 * Kept as a separate block so Tag / Anima / NAI prompts stay compact and the
 * JSON output contract never changes.
 */
export const MOSS_EXTRACTION_RULES = Object.freeze([
    '【单短语无句号格式】characters[].appearance、outfits[].prompt、parts[].prompt 必须全部是「首字母小写开头（专有名词除外）、末尾不带任何句号或标点」的单条流畅英文名词短语；严禁拆成多个以 She is... / She has... / Her body is... 开头的独立句子，也不要使用分号或换行。',
    '【外貌：去网文虚词转客观视觉词】characters[].appearance 控制在约 30~55 个英文词，统一以不定冠词主体开头（如 a slender teenage girl with ...），只写可见的五官、脸型、发质发色、瞳色、年龄感、身高体型、肤色等客观视觉特征；禁止提取性格、情绪、气质或行为能力词（严禁 vibrant、mischievous、affectionate、flexible、gracefully、cheerful、gentle 等）；把轻小说夸张修辞转成真实视觉英语（例如用 fair smooth skin 替代 translucent fair skin，用 soft creamy-blonde hair 替代 milk-blonde，用 full natural rosy lips 替代 plump rosy pout）。',
    '【服装：颜色 + 材质纹理 + 版型剪裁 + 关键结构细节】单件服装 outfits[].prompt / parts[].prompt 控制在约 10~25 个英文词，套装（category 为 set）约 20~45 个词；按「颜色 + 材质纹理 + 版型剪裁 + 关键结构细节（领口 / 袖型 / 衣长 / 系带 / 开衩 / 蕾丝边等）」顺序组织；严禁使用 luxurious、glamorous、elegant、delicate、stunning、sexy 等空泛评价词。',
    '【服装字段绝对纯净可双用】服装字段严禁出现人称代词、穿戴动词或人物身体词，绝对禁止 She wears、wearing、dressed in、a girl in、on her body 等写法；确保同一段服装描述既能直接拼接到人物外貌之后，又能直接用于生成无人物纯服装预览图。',
    '【禁写画风 / 构图 / 人数 / 背景 / 光影】外貌与服装字段均严禁写入画风词（anime、realistic）、构图或人数词（solo、character sheet、multiple girls）、背景或光影词（white background、studio lighting、sunlight、bokeh）；同时禁用下划线（写 long black hair）和 (tag:1.2) 权重括号。',
    '【同角色同类服装去重合并】同一角色的 outfits 数组中，如果原文的泛称与具体称呼指向同一件衣服（例如「真丝睡袍」与「酒红真丝睡袍」），必须合并为信息最完整的一条（如 a wine-red silk robe with lace trim），只保留一条，不得拆成两条重复服装；只有确实是不同单品时才分别输出。',
]);

export const EXTRACTION_MARKER = '[CPS_EXTRACT]';
export const EXTRACTION_INPUT_MARKER = '[CPS_EXTRACT_INPUT]';
export const STYLE_CONVERT_MARKER = '[CPS_STYLE_CONVERT]';
export const STYLE_CONVERT_INPUT_MARKER = '[CPS_STYLE_CONVERT_INPUT]';

/**
 * Builds the bundled character + wardrobe extraction system prompt.
 * @param {{style?: string, splitSetParts?: boolean}} options
 */
export function buildExtractSystemPrompt({ style = 'moss', splitSetParts = false } = {}) {
    const spec = getExtractStyle(style);
    const lines = [
        EXTRACTION_MARKER,
        '你是 SillyTavern 提示词工作台的「人物与衣柜提取引擎」。',
        '你的任务：从用户提供的世界书条目或角色数据库表格中，只提取明确写出的人物外貌与服装信息，并输出严格 JSON。',
        '',
        '## 核心规则（必须遵守）',
        '1. 宁缺毋滥，没读到就不管：如果输入文本中没有明确的人物外貌或服装信息，直接返回空数组或对应字段留空字符串，严禁自行脑补、推断或虚构。',
        '2. 人衣严格分离：characters[].appearance 只记录五官、脸型、发型发色、瞳色、年龄感、身高体型、身材曲线、肤色与显著身体特征，严禁出现任何衣物词（裙、衣、裤、鞋、袜、帽、外套、内衣、配饰等）；服装字段（outfits[].prompt）只记录服装本身，严禁出现发色、瞳色、身材、年龄等人物身体词。',
        '3. 套装归属明确：人物自带的整套穿搭生成 category 为 "set" 的服装，并填写 sourceCharacterName（与角色名一致）；只描述单件且未要求拆分时归入对应部位分类。',
        splitSetParts
            ? '4. 用户已开启「拆分套装为散件」：对每个套装，除 category 为 "set" 的主记录外，再把原文明确写出的单件拆到 parts 数组；parts[].category 只能是 top / bottom / dress / outerwear / underwear / footwear / accessory，只拆原文明确写出的部位，不要编造。'
            : '4. 用户未开启套装拆分：不要额外生成零散单件，套装只输出 category 为 "set" 的一条服装，parts 留空数组。',
        '5. gender 只能是 "female" / "male" / "other"；无法判断时填 "other"。',
        `6. 输出风格：${spec.label} —— ${spec.description}`,
        ...spec.rules.map((rule) => `   - ${rule}`),
        ...(spec.id === 'moss'
            ? [
                '',
                '## MOSS 自然语言人物与衣柜提取规范（必须逐条遵守）',
                ...MOSS_EXTRACTION_RULES.map((rule) => `   - ${rule}`),
            ]
            : []),
        '',
        '## 输出格式（严格 JSON，不要 markdown 代码块，不要任何解释）',
        '{"characters":[{"name":"角色名","gender":"female","summary":"一句话介绍","appearance":"仅外貌与身材","outfits":[{"name":"服装名","category":"set","prompt":"服装描述","sourceCharacterName":"角色名","parts":' + (splitSetParts ? '[{"name":"散件名","category":"top","prompt":"散件描述"}]' : '[]') + '}]}],"outfits":[{"name":"独立服装名","category":"top","prompt":"服装描述","sourceCharacterName":""}]}',
        '',
        '如果没有任何可提取内容，返回 {"characters":[],"outfits":[]}。',
    ];
    return lines.join('\n');
}

/**
 * Builds the user prompt from selected worldbook entries / database rows.
 * @param {{rows?: Array<{sourceTable?: string, name?: string, gender?: string, fields?: Record<string,string>}>}} input
 */
export function buildExtractUserPrompt({ rows = [] } = {}) {
    const blocks = [];
    (rows || []).forEach((row, index) => {
        const lines = [];
        const name = String(row?.name ?? '').trim();
        const gender = String(row?.gender ?? '').trim();
        if (name) lines.push(`- 姓名：${name}`);
        if (gender) lines.push(`- 性别：${gender}`);
        for (const [key, value] of Object.entries(row?.fields || {})) {
            const text = String(value ?? '').trim();
            if (!text) continue;
            if (key === '姓名' || key === '性别') continue;
            lines.push(`- ${key}：${text}`);
        }
        if (!lines.length) return;
        const source = row?.sourceTable ? `（来源：${row.sourceTable}）` : '';
        blocks.push(`### 资料 ${index + 1}${source}\n${lines.join('\n')}`);
    });
    return [
        EXTRACTION_INPUT_MARKER,
        '请从以下资料中提取人物外貌与服装，严格按系统提示返回 JSON：',
        '',
        ...blocks,
        '',
        '只输出 JSON。',
    ].join('\n');
}

function cleanText(value) {
    return String(value ?? '').trim();
}

function normalizeExtractedPart(raw, defaultSourceName = '') {
    const base = normalizeExtractedOutfit(raw, defaultSourceName, { partOnly: true });
    return base;
}

function normalizeExtractedOutfit(raw, defaultSourceName = '', { partOnly = false } = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const name = cleanText(raw.name || raw.title || raw.outfitName || '');
    const prompt = cleanText(raw.prompt || raw.description || raw.content || raw.text || raw.clothing || '');
    if (!name && !prompt) return null;
    const rawCategory = cleanText(raw.category || raw.part || '').toLowerCase();
    let category;
    if (OUTFIT_PART_IDS.includes(rawCategory) && (!partOnly || rawCategory !== 'set')) {
        category = rawCategory;
    } else {
        const guessed = classifyOutfitPart(`${name} ${prompt}`);
        category = partOnly
            ? normalizeOutfitPart(guessed, 'top')
            : (OUTFIT_PART_IDS.includes(guessed) ? guessed : 'set');
    }
    const parts = partOnly
        ? []
        : (Array.isArray(raw.parts) ? raw.parts : []).map((part) => normalizeExtractedPart(part, defaultSourceName)).filter(Boolean);
    const sourceCharacterName = cleanText(raw.sourceCharacterName || raw.source_character_name || defaultSourceName);
    return {
        name: name || prompt.slice(0, 24),
        category,
        prompt: prompt || name,
        sourceCharacterName,
        parts,
    };
}

/**
 * Normalizes a parsed extraction JSON object into a predictable preview shape.
 * @returns {{characters: Array<{name:string,gender:string,summary:string,appearance:string,outfits:object[]}>, outfits: object[]}}
 */
export function normalizeExtractionResult(data) {
    const source = data && typeof data === 'object' ? data : {};
    const characters = (Array.isArray(source.characters) ? source.characters : []).map((raw) => {
        if (!raw || typeof raw !== 'object') return null;
        const name = cleanText(raw.name || raw.character || raw.characterName || '');
        const appearance = cleanText(raw.appearance || raw.looks || raw.appearance_description || '');
        const summary = cleanText(raw.summary || raw.intro || raw.description || '');
        const gender = normalizeGender(raw.gender || 'other');
        const outfits = (Array.isArray(raw.outfits) ? raw.outfits : []).map((outfit) => normalizeExtractedOutfit(outfit, name)).filter(Boolean);
        if (!name && !appearance && !outfits.length) return null;
        return {
            name: name || '未命名角色',
            gender,
            summary,
            appearance,
            outfits,
        };
    }).filter(Boolean);
    const outfits = (Array.isArray(source.outfits) ? source.outfits : []).map((outfit) => normalizeExtractedOutfit(outfit, '')).filter(Boolean);
    return { characters, outfits };
}

/**
 * Extracts and parses the JSON object from an LLM response (tolerates code
 * fences, surrounding prose and trailing commas).
 */
export function extractJsonObject(raw) {
    let text = String(raw ?? '').trim();
    if (!text) throw new Error('模型返回为空，无法解析提取结果。');
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const tryParse = (candidate) => {
        try {
            return JSON.parse(candidate);
        } catch {
            return null;
        }
    };
    let parsed = tryParse(text);
    if (parsed) return parsed;
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
        const slice = text.slice(start, end + 1);
        parsed = tryParse(slice) || tryParse(slice.replace(/,\s*([}\]])/g, '$1'));
        if (parsed) return parsed;
    }
    throw new Error(`提取结果不是有效 JSON：${text.slice(0, 160)}`);
}

/**
 * Parses an LLM extraction response into the preview shape.
 * @param {string} raw
 */
export function parseExtractionResponse(raw) {
    return normalizeExtractionResult(extractJsonObject(raw));
}

/**
 * Builds the style-conversion system prompt (MOSS / Tag / Anima / NAI).
 * @param {string} targetStyle
 */
export function buildStyleConversionSystemPrompt(targetStyle = 'moss') {
    const spec = getExtractStyle(targetStyle);
    return [
        STYLE_CONVERT_MARKER,
        '你是提示词风格转换器，只负责改写角色外貌描述的风格。',
        `目标风格：${spec.label} —— ${spec.description}`,
        ...spec.rules.map((rule) => `- ${rule}`),
        '- 只改变写法与格式，不增删事实，不补充原文没有的细节，严禁加入任何服装/衣物词。',
        '- 直接输出改写后的文本，不要 JSON，不要解释，不要 markdown 代码块。',
    ].join('\n');
}

export function buildStyleConversionUserPrompt({ appearance = '', targetStyle = 'moss', name = '' } = {}) {
    const spec = getExtractStyle(targetStyle);
    return [
        STYLE_CONVERT_INPUT_MARKER,
        `目标风格：${spec.label}`,
        name ? `角色：${name}` : '',
        '原文：',
        String(appearance || '').trim(),
    ].filter(Boolean).join('\n');
}

export function parseStyleConversionResponse(raw) {
    return String(raw ?? '')
        .replace(/^```[a-zA-Z]*\s*/g, '')
        .replace(/```$/g, '')
        .trim()
        .replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '')
        .trim();
}
