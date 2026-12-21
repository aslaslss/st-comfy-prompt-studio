/**
 * Character presets & wardrobe (outfit presets) pure logic.
 *
 * Data boundaries enforced here:
 *  - characters store appearance only (face / hair / eyes / age / body / skin);
 *    clothing text belongs to outfits and is never merged into `appearance`.
 *  - outfits are stored in IndexedDB `outfits` with a fine-grained part
 *    category (set / top / bottom / dress / outerwear / underwear / footwear /
 *    accessory). `set` outfits extracted from a character keep
 *    `sourceCharacterName` so the UI can show a prominent source badge.
 *  - the tag-library outfit tab is a read-only mapping built on the fly from
 *    library tags; it never copies records into the `outfits` store.
 *
 * No DOM / storage access in this module.
 */
import { normalizeTagKey } from './promptParser.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';

export const OUTFIT_PARTS = Object.freeze([
    { id: 'set', label: '套装', short: '套装', hint: '整套搭配，卡片会显示来源角色徽章' },
    { id: 'top', label: '上装', short: '上装', hint: '衬衫、T 恤、针织衫等' },
    { id: 'bottom', label: '下装', short: '下装', hint: '裙子、长裤、短裤等' },
    { id: 'dress', label: '连衣裙 / 全身装', short: '连衣裙', hint: '连衣裙、汉服、和服、旗袍等' },
    { id: 'outerwear', label: '外套', short: '外套', hint: '大衣、夹克、披风等' },
    { id: 'underwear', label: '内衣 / 贴身', short: '内衣', hint: '内衣、睡衣、泳装等' },
    { id: 'footwear', label: '鞋袜 / 腿饰', short: '鞋袜', hint: '鞋、靴、袜子、腿饰等' },
    { id: 'accessory', label: '配饰 / 头饰', short: '配饰', hint: '帽子、发饰、首饰、包等' },
    { id: 'nsfw', label: 'NSFW / 情趣', short: '情趣', hint: '情趣内衣、色情服饰、束缚装、暴露情趣制服、情趣配饰等' },
]);

export const OUTFIT_PART_IDS = Object.freeze(OUTFIT_PARTS.map((part) => part.id));
const OUTFIT_PART_LABEL_MAP = Object.fromEntries(OUTFIT_PARTS.map((part) => [part.id, part.label]));

export const CHARACTER_GENDERS = Object.freeze([
    { id: 'female', label: '女性' },
    { id: 'male', label: '男性' },
    { id: 'other', label: '其他' },
]);

export const CHARACTER_STYLES = Object.freeze([
    { id: 'moss', label: '自然语言 (MOSS)', short: 'MOSS' },
    { id: 'tag', label: 'Danbooru Tag', short: 'Tag' },
    { id: 'anima', label: 'Anima', short: 'Anima' },
    { id: 'nai', label: 'NovelAI (NAI)', short: 'NAI' },
]);

export const CHARACTER_SOURCE_TYPES = Object.freeze([
    { id: 'worldbook', label: '世界书' },
    { id: 'shujuku', label: '龙血玄黄数据库' },
    { id: 'manual', label: '手动' },
    { id: 'story', label: '剧情生成' },
    { id: 'tag', label: 'Tag 生成' },
]);

export const CHARACTER_RACE_CATEGORIES = Object.freeze([
    { id: 'east_asian', label: '东亚 / 国风日韩', short: '东亚', hint: '东亚面孔、国风、日韩系角色' },
    { id: 'western', label: '欧美 / 西洋', short: '欧美', hint: '欧美西洋面孔、金发碧眼等' },
    { id: 'mixed_exotic', label: '混血 / 异域', short: '混血', hint: '混血儿、异域风情、西域角色' },
    { id: 'kemonomimi', label: '兽耳 / 亚人', short: '兽耳', hint: '兽耳、尾巴、猫娘狐娘等亚人' },
    { id: 'monster_nonhuman', label: '异种 / 魔物娘', short: '异种', hint: '魔物娘、蛇女、人鱼、半人马等' },
    { id: 'fantasy_elf', label: '奇幻种族', short: '奇幻', hint: '精灵、矮人、兽人、龙裔、天使等' },
    { id: 'cyber_mecha', label: '机械 / 赛博', short: '赛博', hint: '机娘、仿生人、义体与赛博改造' },
    { id: 'other', label: '其他 / 通用', short: '其他', hint: '未归类或通用人类角色' },
]);
export const CHARACTER_NONHUMAN_RACE_IDS = Object.freeze(['kemonomimi', 'monster_nonhuman', 'fantasy_elf', 'cyber_mecha']);

export function normalizeCharacterRace(race, fallback = 'other') {
    const id = String(race || '').trim().toLowerCase();
    if (CHARACTER_RACE_CATEGORIES.some((item) => item.id === id)) return id;
    const fb = String(fallback || '').trim().toLowerCase();
    return CHARACTER_RACE_CATEGORIES.some((item) => item.id === fb) ? fb : 'other';
}

export function characterRaceLabel(race) {
    const id = normalizeCharacterRace(race, 'other');
    return CHARACTER_RACE_CATEGORIES.find((item) => item.id === id)?.label || '其他 / 通用';
}

export function isNonhumanRace(race) {
    return CHARACTER_NONHUMAN_RACE_IDS.includes(normalizeCharacterRace(race, 'other'));
}

export function inferCharacterRace(item = {}) {
    const explicit = String(item?.raceCategory || item?.race_category || '').trim().toLowerCase();
    if (CHARACTER_RACE_CATEGORIES.some((r) => r.id === explicit)) return explicit;
    const text = [
        item?.name,
        item?.appearance,
        item?.summary,
        ...(Array.isArray(item?.aliases) ? item.aliases : []),
    ].filter(Boolean).join(' ').toLowerCase();
    if (!text.trim()) return 'other';
    if (/(mecha|android|cyborg|robot|gynoid|cyberpunk|cybernetic|机械|机娘|赛博|仿生|义体|机器人)/i.test(text)) return 'cyber_mecha';
    if (/(monster girl|lamia|mermaid|harpy|arachne|centaur|slime|dragon girl|succubus|demon girl|vampire|tentacle|魔物娘|蛇女|人鱼|半人马|史莱姆|龙娘|魅魔|吸血鬼|恶魔|异种|触手)/i.test(text)) return 'monster_nonhuman';
    if (/(elf|elven|fairy|dwarf|orc|dragonkin|angel|tiefling|精灵|矮人|兽人|龙裔|妖精|天使|奇幻种族|尖耳)/i.test(text)) return 'fantasy_elf';
    if (/(kemonomimi|animal ears|cat ears|fox ears|wolf ears|rabbit ears|horse ears|catgirl|fox girl|wolf girl|rabbit girl|tail|furry|兽耳|猫耳|狐耳|狼耳|兔耳|亚人|兽娘|尾巴)/i.test(text)) return 'kemonomimi';
    if (/(mixed|half-|hapa|eurasian|exotic|混血|异域|西域|半血|混血儿)/i.test(text)) return 'mixed_exotic';
    if (/(western|caucasian|european|american|blonde|blond|blue eyes|green eyes|freckles|欧美|西洋|金发|碧眼|蓝眼|雀斑|高鼻深目)/i.test(text)) return 'western';
    if (/(east asian|chinese|japanese|korean|hanfu|qipao|cheongsam|kimono|hanbok|black hair|dark brown eyes|东亚|国风|中式|日系|韩系|东方|黑发|黑瞳|古风)/i.test(text)) return 'east_asian';
    return 'other';
}

export function makeWardrobeId(prefix = 'wardrobe') {
    const random = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function outfitPartLabel(partId) {
    return OUTFIT_PART_LABEL_MAP[partId] || '其他服饰';
}

export function normalizeOutfitPart(partId, fallback = 'set') {
    const id = String(partId || '').trim().toLowerCase();
    return OUTFIT_PART_IDS.includes(id) ? id : fallback;
}

export function genderLabel(gender) {
    return CHARACTER_GENDERS.find((item) => item.id === gender)?.label || '其他';
}

export function normalizeGender(gender) {
    const value = String(gender || '').trim().toLowerCase();
    if (['female', 'f', '女', '女性', '姑娘', '女子', '女生'].includes(value)) return 'female';
    if (['male', 'm', '男', '男性', '男子', '男生'].includes(value)) return 'male';
    return 'other';
}

export function styleLabel(style) {
    return CHARACTER_STYLES.find((item) => item.id === style)?.label || 'Danbooru Tag';
}

export function normalizeCharacterStyle(style, fallback = 'tag') {
    const id = String(style || '').trim().toLowerCase();
    return CHARACTER_STYLES.some((item) => item.id === id) ? id : fallback;
}

export function normalizeCharacterSourceType(sourceType, fallback = 'manual') {
    const id = String(sourceType || '').trim().toLowerCase();
    return CHARACTER_SOURCE_TYPES.some((item) => item.id === id) ? id : fallback;
}

export function normalizeOutfitStyle(style, fallback = 'moss') {
    return normalizeCharacterStyle(style, fallback);
}

/**
 * Normalizes a character-bound LoRA entry.
 * `boundLoras: [{ name, strengthModel, strengthClip, triggerWords }]`
 */
export function normalizeBoundLora(input) {
    if (!input || typeof input !== 'object') return null;
    const name = String(input.name || '').trim();
    if (!name) return null;
    const rawWords = input.triggerWords ?? input.trigger ?? '';
    const triggerWords = Array.isArray(rawWords)
        ? rawWords.map((item) => String(item || '').trim()).filter(Boolean).join(', ')
        : String(rawWords || '').trim();
    const clamp = (value, fallback) => {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return Math.min(10, Math.max(0, number));
    };
    return {
        name,
        strengthModel: clamp(input.strengthModel ?? input.strength_model, 1),
        strengthClip: clamp(input.strengthClip ?? input.strength_clip, 1),
        triggerWords,
    };
}

export function normalizeBoundLoras(list) {
    const result = [];
    const seen = new Set();
    for (const item of Array.isArray(list) ? list : []) {
        const lora = normalizeBoundLora(item);
        if (!lora) continue;
        const key = lora.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        result.push(lora);
    }
    return result;
}

/**
 * MOSS pure-outfit wrapper template. `{outfit_prompt}` is replaced with the
 * sanitized garment phrase; users may edit the rendered text in the outfit
 * dialog before generating.
 */
export const OUTFIT_ONLY_MOSS_TEMPLATE = 'Commercial e-commerce flat-lay product photography of {outfit_prompt}, neatly laid flat on a clean matte light-beige linen backdrop, empty garment only, strictly no person, no human model, no mannequin, no body parts, soft even overhead studio lighting, sharp fabric texture and stitching details, centered top-down view';

const TRAILING_PROMPT_PUNCT_RE = /[\s.,;，。；、]+$/;
const WEARING_PREFIX_PATTERNS = [
    /^(?:she|he|they)\s+(?:is\s+|was\s+|are\s+)?(?:wears?|wore|wearing|dressed\s+in|clad\s+in)\s+/i,
    /^(?:wearing|dressed\s+in|clad\s+in)\s+/i,
    /^(?:a|an|the)\s+(?:girl|woman|boy|man|lady|character|person)\s+(?:in|wearing)\s+/i,
];

/**
 * Strips pronouns / wearing verbs / body references from a garment phrase so
 * it stays a pure clothing description.
 */
export function stripOutfitWearingText(text) {
    let value = String(text ?? '').replace(/\s+/g, ' ').trim();
    value = value.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
    let changed = true;
    while (changed) {
        changed = false;
        for (const pattern of WEARING_PREFIX_PATTERNS) {
            if (pattern.test(value)) {
                value = value.replace(pattern, '').trim();
                changed = true;
            }
        }
    }
    value = value.replace(/\s+on\s+(?:her|his|their)\s+body\b/gi, '');
    return value;
}

/**
 * Normalizes one MOSS prompt segment: collapses whitespace, strips quotes,
 * trailing `.` / `,` / `;`, and lowercases a leading `A ` / `An ` / `The `
 * article (proper nouns otherwise keep their case).
 */
export function normalizeMossSegment(text, { stripWearing = false } = {}) {
    let value = stripWearing
        ? stripOutfitWearingText(text)
        : String(text ?? '').replace(/\s+/g, ' ').trim();
    value = value.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
    value = value.replace(TRAILING_PROMPT_PUNCT_RE, '');
    value = value.replace(/^(A|An|The)\b/, (match) => match.toLowerCase());
    return value.trim();
}

export function normalizeMossOutfitText(text) {
    return normalizeMossSegment(text, { stripWearing: true });
}

export function normalizeMossAppearanceText(text) {
    return normalizeMossSegment(text, { stripWearing: false });
}

export function sanitizeOutfitPromptForPure(text) {
    return normalizeMossOutfitText(text);
}

export function buildOutfitOnlyMossPrompt(outfitPrompt, { template = '' } = {}) {
    const clean = sanitizeOutfitPromptForPure(outfitPrompt);
    const tpl = String(template || '').trim() || OUTFIT_ONLY_MOSS_TEMPLATE;
    if (tpl.includes('{outfit_prompt}')) return tpl.replace(/\{outfit_prompt\}/g, clean);
    return tpl;
}

/**
 * Pure-outfit ("clothing only, no humans") prompt builder used by the outfit
 * detail dialog's one-click preview generator. It must never include character
 * appearance, bound LoRAs or fixed prompt pre/post text.
 *
 * `promptOverride` lets the user submit a hand-edited wrapper prompt from the
 * outfit dialog; when empty the built-in template is used.
 */
export function buildOutfitOnlyPrompt(outfit, { style = '', template = '', promptOverride = '' } = {}) {
    const prompt = String(outfit?.prompt || outfit?.name || '').trim();
    const resolvedStyle = normalizeOutfitStyle(style || outfit?.style, 'moss');
    const override = String(promptOverride || '').trim();
    if (resolvedStyle === 'moss') {
        return {
            style: resolvedStyle,
            positive: override || buildOutfitOnlyMossPrompt(prompt, { template }),
            negative: 'person, human, woman, man, girl, boy, model, mannequin, face, head, body, hands, arms, legs, skin, wearing',
        };
    }
    return {
        style: resolvedStyle,
        positive: override || `no humans, clothes only, outfit showcase, flat lay, garment product photography, clean simple white background, centered, high detail fabric, ${prompt}`,
        negative: '1girl, 1boy, solo, person, human, mannequin, face, body, hands, legs, skin',
    };
}

export const THUMBNAIL_SPEC = Object.freeze({ maxWidth: 320, quality: 0.78 });

/* -------------------------------------------------------------------------- */
/* Outfit part classification (keyword heuristics)                             */
/* -------------------------------------------------------------------------- */

const PART_RULES = [
    {
        part: 'nsfw',
        re: /\b(erotic lingerie|crotchless|nippleless|open cup|cupless|open bra|shelf bra|pasties|nipple pasties|bondage outfit|bdsm|leather harness|body harness|collar and leash|latex catsuit|micro bikini|sling bikini|slingshot swimsuit|virgin killer|naked apron|naked ribbon|see-through lingerie|sheer lingerie|fishnet bodysuit|reverse bunny|erotic maid|sexy nurse|garter straps|sex costume|sexy lingerie)\b|情趣|情趣内衣|情趣制服|情趣睡衣|情趣女仆|情趣护士|开裆|开档|开胸|露乳|露点|乳贴|束缚装|拘束衣|皮带束缚|项圈牵引|裸体围裙|丝带缠身|透视情趣|渔网情趣|反兔女郎|色情服饰|丁字裤|极小比基尼|捆绑衣/,
    },
    {
        part: 'underwear',
        re: /\b(underwear|lingerie|bra|panties|panty|boxers|briefs|bikini|swimsuit|leotard|nightgown|pajamas?|negligee|bodysuit|corset|babydoll|camisole)\b|内衣|胸罩|内裤|泳装|泳衣|比基尼|睡衣|睡裙|肚兜|贴身|裹胸/,
    },
    {
        part: 'footwear',
        re: /\b(shoes?|boots?|sneakers?|sandals?|heels?|high heels|loafers?|slippers?|socks?|stockings?|pantyhose|thighhighs?|legwear|footwear|geta|clogs|mary janes|knee boots|ankle boots|thigh boots)\b|鞋|靴|袜|高跟鞋|凉鞋|拖鞋|丝袜|过膝袜|腿环|腿饰|木屐|足袋/,
    },
    {
        part: 'accessory',
        re: /\b(hats?|cap|beret|headband|hairband|hairpin|hair ornament|hair ornament|ribbon|bow|glasses|eyewear|sunglasses|earrings?|necklace|bracelet|ring|choker|scarf|gloves?|belt|bag|handbag|backpack|umbrella|crown|tiara|veil|mask|watch|brooch|pendant|hairclip|headdress|kanzashi|hair flower|hair bow)\b|帽|头饰|发饰|眼镜|耳环|耳饰|项链|手链|手镯|戒指|颈饰|围巾|手套|腰带|包包|挎包|背包|伞|皇冠|面纱|口罩|手表|胸针|蝴蝶结|发簪|发带|发夹|头纱|披肩/,
    },
    {
        part: 'outerwear',
        re: /\b(jacket|coat|cardigan|hoodie|sweater|pullover|jumper|blazer|cloak|shawl|windbreaker|parka|trench coat|overcoat|poncho|cape|mantle|haori|sweatshirt)\b|外套|夹克|开衫|卫衣|毛衣|披风|斗篷|风衣|大衣|羽织|斗篷/,
    },
    {
        part: 'set',
        re: /\b(uniform|school uniform|suit|outfit|costume|armor|armour|maid outfit|maid|nurse uniform|serafuku|sailor uniform|military uniform|jumpsuit|overalls|bodysuit|combat suit|battle suit)\b|套装|制服|校服|工作服|西装|军装|盔甲|铠甲|女仆装|护士服|水手服|连体工装|战斗服/,
    },
    {
        part: 'dress',
        re: /\b(dress|gown|robe|kimono|yukata|hanfu|qipao|cheongsam|china dress|chinese clothes|wedding dress|evening gown|sundress|wedding|sarafan|hanbok)\b|连衣裙|长裙|礼服|汉服|和服|旗袍|婚纱|洛丽塔|lo裙|古装|长袍|襦裙|襦裙|齐胸|马面裙|唐装|宋制|明制/,
    },
    {
        part: 'bottom',
        re: /\b(skirt|miniskirt|pleated skirt|pants|trousers|jeans|shorts|leggings|bloomers|hakama|sarong|culottes|short shorts)\b|下装|裙子|短裙|半身裙|长裤|裤子|牛仔裤|短裤|热裤|裙裤|百褶裙|马面裙/,
    },
    {
        part: 'top',
        re: /\b(shirt|blouse|t-shirt|tshirt|tee|tank top|vest|crop top|turtleneck|polo shirt|sailor collar|sweater vest|cardigan vest|halterneck|camisole top)\b|上装|上衣|衬衫|T恤|t恤|背心|吊带|针织衫|打底衫|马甲|抹胸/,
    },
];

/**
 * Classifies free text (tag English/Chinese or an outfit description) into one
 * of the 8 outfit parts. Returns `'other'` when nothing matches.
 * @param {string} text
 */
export function classifyOutfitPart(text) {
    const normalized = String(text || '').toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    if (!normalized) return 'other';
    for (const rule of PART_RULES) {
        if (rule.re.test(normalized)) return rule.part;
    }
    return 'other';
}

/* -------------------------------------------------------------------------- */
/* Normalization                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Normalizes a SillyTavern character-card binding key.
 * Single chat: `card:${avatar}` (falls back to `card:${name}` when the card
 * has no avatar); group chat: `group:${groupId}`; empty string = unbound.
 */
export function normalizeStCardKey(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    if (/^(?:card|group):/i.test(raw)) return raw;
    return `card:${raw}`;
}

/**
 * Builds the binding key from SillyTavern context parts. Never uses the
 * volatile `characterId` array index.
 */
export function buildStCardKey({ avatar = '', name = '', groupId = null } = {}) {
    const gid = groupId === null || groupId === undefined ? '' : String(groupId).trim();
    if (gid) return `group:${gid}`;
    const label = String(avatar || '').trim() || String(name || '').trim();
    return label ? `card:${label}` : '';
}

export function characterBoundCardKey(character) {
    return normalizeStCardKey(character?.boundCardKey);
}

/** Counts non-Tag characters whose `boundCardKey` is empty (legacy / global). */
export function countUnboundCharacters(characters) {
    return (characters || []).filter((character) => character?.sourceType !== 'tag' && !characterBoundCardKey(character)).length;
}

const DEFAULT_PLACEHOLDER_NAMES = new Set([
    '未命名角色',
    '未命名服装',
    '未命名表情动作',
    '未命名场景',
    '未命名服装搭配',
    '未命名完整搭配',
]);

export function normalizeAliases(input, primaryName = '') {
    const primary = String(primaryName || '').trim();
    const shouldStripPlaceholder = Boolean(primary) && !DEFAULT_PLACEHOLDER_NAMES.has(primary);
    let cleaned = input;
    if (shouldStripPlaceholder) {
        if (Array.isArray(input)) {
            cleaned = input.filter((item) => !DEFAULT_PLACEHOLDER_NAMES.has(String(item || '').trim().replace(/^@+/, '')));
        } else if (typeof input === 'string') {
            cleaned = input
                .split(/[,，\n、]+/)
                .map((s) => s.trim())
                .filter((s) => s && !DEFAULT_PLACEHOLDER_NAMES.has(s.replace(/^@+/, '')));
        }
    }
    return enforceBilingualAliases(cleaned, primary);
}

export function normalizeCharacter(raw = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const now = new Date().toISOString();
    const recommended = Array.isArray(source.recommendedOutfitIds) ? source.recommendedOutfitIds : [];
    const boundCardKey = normalizeStCardKey(source.boundCardKey);
    const name = String(source.name || '未命名角色').trim() || '未命名角色';
    const fanwork = typeof source.fanwork === 'boolean'
        ? (source.fanwork ? 'fanwork' : '')
        : String(source.fanwork || '').trim();
    const rawFanTags = source.fanTags;
    const fanTags = Array.isArray(rawFanTags)
        ? Array.from(new Set(rawFanTags.map((t) => String(t ?? '').trim()).filter(Boolean)))
        : (rawFanTags && typeof rawFanTags === 'object'
            ? Array.from(new Set([rawFanTags.character, rawFanTags.copyright].map((t) => String(t ?? '').trim()).filter(Boolean)))
            : []);
    return {
        id: String(source.id || makeWardrobeId('char')),
        name,
        aliases: normalizeAliases(source.aliases, name),
        gender: normalizeGender(source.gender),
        raceCategory: normalizeCharacterRace(source.raceCategory || source.race_category || '', inferCharacterRace(source)),
        style: normalizeCharacterStyle(source.style),
        appearance: String(source.appearance || '').trim(),
        pendingZhAppearance: String(source.pendingZhAppearance || '').trim(),
        pendingZhClothing: String(source.pendingZhClothing || '').trim(),
        dbZhAppearance: String(source.dbZhAppearance || '').trim(),
        summary: String(source.summary || '').trim(),
        sourceType: normalizeCharacterSourceType(source.sourceType),
        sourceName: String(source.sourceName || '').trim(),
        boundCardKey,
        boundCardName: boundCardKey ? String(source.boundCardName || '').trim() : '',
        fanwork,
        fanTags,
        dedupSig: source.dedupSig && typeof source.dedupSig === 'object' ? { ...source.dedupSig } : null,
        recommendedOutfitIds: Array.from(new Set(recommended.map((id) => String(id || '').trim()).filter(Boolean))),
        boundLoras: normalizeBoundLoras(source.boundLoras),
        autoApplyBoundLoras: source.autoApplyBoundLoras === true,
        coverBlob: source.coverBlob || null,
        coverThumbBlob: source.coverThumbBlob || null,
        coverHistoryId: String(source.coverHistoryId || '').trim(),
        createdAt: source.createdAt || now,
        updatedAt: source.updatedAt || now,
    };
}

export function normalizeOutfit(raw = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const now = new Date().toISOString();
    const category = String(source.category || '').trim().toLowerCase();
    const prompt = String(source.prompt || '').trim();
    const name = String(source.name || '未命名服装').trim() || '未命名服装';
    return {
        id: String(source.id || makeWardrobeId('outfit')),
        name,
        aliases: normalizeAliases(source.aliases, name),
        category: OUTFIT_PART_IDS.includes(category) ? category : (category === 'other' ? 'other' : classifyOutfitPart(`${source.name || ''} ${prompt}`)),
        prompt,
        style: normalizeOutfitStyle(source.style, 'moss'),
        sourceType: normalizeCharacterSourceType(source.sourceType),
        sourceName: String(source.sourceName || '').trim(),
        sourceCharacterId: String(source.sourceCharacterId || '').trim(),
        sourceCharacterName: String(source.sourceCharacterName || '').trim(),
        dedupSig: source.dedupSig && typeof source.dedupSig === 'object' ? { ...source.dedupSig } : null,
        partIds: Array.isArray(source.partIds) ? source.partIds.map((id) => String(id || '').trim()).filter(Boolean) : [],
        previewBlob: source.previewBlob || null,
        previewThumbBlob: source.previewThumbBlob || null,
        previewHistoryId: String(source.previewHistoryId || '').trim(),
        createdAt: source.createdAt || now,
        updatedAt: source.updatedAt || now,
    };
}

/* -------------------------------------------------------------------------- */
/* Compose / merge / filter                                                    */
/* -------------------------------------------------------------------------- */

export function outfitPromptText(outfit) {
    if (!outfit) return '';
    return String(outfit.prompt || outfit.name || '').trim();
}

/**
 * Joins prompt fragments with commas, skipping empties and duplicates.
 * @param {string[]} parts
 */
export function joinPromptFragments(parts, separator = ', ') {
    const seen = new Set();
    const list = [];
    for (const part of parts || []) {
        const text = String(part || '').trim().replace(/^,+|,+$/g, '').trim();
        if (!text) continue;
        const key = normalizeTagKey(text);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        list.push(text);
    }
    return list.join(separator);
}

/**
 * Composes "character appearance + outfits" for writing into the prompt editor.
 * @param {{character?: object, outfits?: object[], includeAppearance?: boolean}} input
 */
export function composeWardrobePrompt({ character = null, outfits = [], includeAppearance = true } = {}) {
    const fragments = [];
    if (includeAppearance && character) {
        fragments.push(character.appearance || '');
    }
    for (const outfit of outfits || []) {
        fragments.push(outfitPromptText(outfit));
    }
    return joinPromptFragments(fragments);
}

/** True when text already ends with the word `wearing` (or `, wearing`). */
export function endsWithWearing(text) {
    return /(?:^|[\s,])wearing$/i.test(String(text || '').trim());
}

function mossOutfitTextList(outfits) {
    return (outfits || [])
        .map((outfit) => normalizeMossOutfitText(typeof outfit === 'string' ? outfit : outfitPromptText(outfit)))
        .filter(Boolean);
}

function joinMossNaturalList(items) {
    if (!items.length) return '';
    if (items.length === 1) return items[0];
    if (items.length === 2) return `${items[0]} and ${items[1]}`;
    return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * Pure garment concatenation used by previews / storage-safe set composition.
 * `moss: true` normalizes segments and joins with commas without `wearing`.
 */
export function composePureOutfitPrompt(outfits, { moss = false } = {}) {
    const list = Array.isArray(outfits) ? outfits : [];
    if (!moss) return joinPromptFragments(list.map((outfit) => outfitPromptText(outfit)));
    return mossOutfitTextList(list).join(', ');
}

/**
 * Composes the exact text written into the prompt editor.
 *
 * Tag / Anima / NAI mode keeps the legacy comma-separated fragments. MOSS
 * mode normalizes legacy capitalization / trailing punctuation, strips any
 * `She wears` prefix from garments, joins outfits naturally and adds the
 * `, wearing ` connector when appending pure outfits to non-empty editor
 * content. The original `outfits[].prompt` storage is never modified here.
 *
 * @param {{character?: object|null, outfits?: object[], includeAppearance?: boolean, moss?: boolean, existingText?: string, mode?: 'append'|'replace'}} input
 */
export function composeWardrobeWritePrompt({
    character = null,
    outfits = [],
    includeAppearance = true,
    moss = false,
    existingText = '',
    mode = 'append',
} = {}) {
    const list = Array.isArray(outfits) ? outfits : [];
    if (!moss) {
        const fragments = [];
        if (includeAppearance && character && String(character.appearance || '').trim()) {
            fragments.push(character.appearance);
        }
        for (const outfit of list) fragments.push(outfitPromptText(outfit));
        return joinPromptFragments(fragments);
    }
    const existing = String(existingText || '').trim();
    const existingLower = existing.toLowerCase();
    const appearance = includeAppearance && character ? normalizeMossAppearanceText(character.appearance) : '';
    const outfitTexts = mossOutfitTextList(list);
    if (!appearance && !outfitTexts.length) return '';

    const appendPureOutfits = (texts) => {
        const missing = texts.filter((text) => !existingLower.includes(text.toLowerCase()));
        if (!missing.length) return existing;
        const base = existing.replace(TRAILING_PROMPT_PUNCT_RE, '');
        if (endsWithWearing(base)) return `${base} ${missing.join(', ')}`;
        return `${base}, wearing ${missing.join(', ')}`;
    };

    if (appearance) {
        const composed = outfitTexts.length
            ? `${appearance}, wearing ${joinMossNaturalList(outfitTexts)}`
            : appearance;
        if (mode === 'append' && existing) {
            if (existingLower.includes(composed.toLowerCase())) return existing;
            if (existingLower.includes(appearance.toLowerCase())) {
                return appendPureOutfits(outfitTexts);
            }
            return `${existing.replace(TRAILING_PROMPT_PUNCT_RE, '')}, ${composed}`;
        }
        return composed;
    }

    if (mode === 'append' && existing) {
        return appendPureOutfits(outfitTexts);
    }
    return outfitTexts.join(', ');
}

/**
 * Outfits recommended for a character: explicit `recommendedOutfitIds` first,
 * then any outfit whose `sourceCharacterId` matches (legacy/imported data).
 */
export function recommendedOutfitsFor(character, outfits) {
    if (!character) return [];
    const all = Array.isArray(outfits) ? outfits : [];
    const byId = new Map(all.map((outfit) => [outfit.id, outfit]));
    const result = [];
    const seen = new Set();
    for (const id of character.recommendedOutfitIds || []) {
        const outfit = byId.get(id);
        if (outfit && !seen.has(outfit.id)) {
            seen.add(outfit.id);
            result.push(outfit);
        }
    }
    for (const outfit of all) {
        if (outfit.sourceCharacterId && outfit.sourceCharacterId === character.id && !seen.has(outfit.id)) {
            seen.add(outfit.id);
            result.push(outfit);
        }
    }
    return result;
}

/**
 * Filters characters by gender / style / query / character-card binding.
 * `cardKey`: `'all'` or empty skips card filtering; `'__unbound__'` matches
 * characters with an empty `boundCardKey`; otherwise exact `boundCardKey`.
 */
export function filterCharacters(characters, { gender = 'all', style = 'all', raceCategory = 'all', hideNonhuman = false, query = '', cardKey = '', currentCardKey = '', sourceFilter = 'all' } = {}) {
    const needle = String(query || '').trim().toLowerCase();
    const scope = String(cardKey || '').trim();
    const curKey = normalizeStCardKey(currentCardKey || (scope && scope !== 'all' && scope !== '__unbound__' ? scope : ''));
    const srcFilter = String(sourceFilter || 'all').trim().toLowerCase();
    const raceFilter = String(raceCategory || 'all').trim().toLowerCase();
    return (characters || []).filter((character) => {
        if (gender && gender !== 'all' && character.gender !== gender) return false;
        if (style && style !== 'all' && character.style !== style) return false;
        const charRace = normalizeCharacterRace(character.raceCategory, inferCharacterRace(character));
        if (raceFilter && raceFilter !== 'all' && charRace !== raceFilter) return false;
        if (hideNonhuman && isNonhumanRace(charRace)) return false;
        if (scope && scope !== 'all') {
            const key = characterBoundCardKey(character);
            if (scope === '__unbound__') {
                if (key) return false;
            } else if (key !== normalizeStCardKey(scope)) {
                return false;
            }
        }
        if (srcFilter && srcFilter !== 'all') {
            const st = String(character.sourceType || 'manual').toLowerCase();
            if (srcFilter === 'current') {
                if (!curKey || characterBoundCardKey(character) !== curKey) return false;
            } else if (srcFilter === 'tag') {
                if (st !== 'tag') return false;
            } else if (srcFilter === 'story_wb') {
                if (st !== 'worldbook' && st !== 'shujuku' && st !== 'story') return false;
            } else if (st !== srcFilter) {
                return false;
            }
        }
        if (!needle) return true;
        const haystack = `${character.name || ''} ${character.summary || ''} ${character.appearance || ''} ${character.sourceName || ''} ${character.boundCardName || ''}`.toLowerCase();
        return haystack.includes(needle);
    });
}

export function filterOutfits(outfits, { category = 'all', query = '' } = {}) {
    const needle = String(query || '').trim().toLowerCase();
    return (outfits || []).filter((outfit) => {
        if (category && category !== 'all' && outfit.category !== category) return false;
        if (!needle) return true;
        const haystack = `${outfit.name || ''} ${outfit.prompt || ''} ${outfit.sourceCharacterName || ''} ${outfit.sourceName || ''}`.toLowerCase();
        return haystack.includes(needle);
    });
}

/**
 * Prominent source badge for `set` outfits.
 * @returns {string} e.g. `来源：顾采薇` or ''
 */
export function buildOutfitSourceBadge(outfit, characters = []) {
    if (!outfit) return '';
    const name = String(outfit.sourceCharacterName || '').trim()
        || (outfit.sourceCharacterId ? (characters || []).find((c) => c.id === outfit.sourceCharacterId)?.name || '' : '');
    if (!name) return '';
    if (outfit.category !== 'set' && !outfit.sourceCharacterId) return '';
    return `来源：${name}`;
}

/**
 * Combines selected part outfits into a new `set` outfit record.
 * @param {object[]} parts
 * @param {string} name
 * @param {{sourceType?: string, sourceName?: string, sourceCharacterName?: string}} meta
 */
export function combineOutfitsToSet(parts, name, meta = {}) {
    const list = (parts || []).filter(Boolean);
    const prompt = joinPromptFragments(list.map((outfit) => outfitPromptText(outfit)));
    const now = new Date().toISOString();
    return normalizeOutfit({
        id: makeWardrobeId('outfit'),
        name: String(name || '').trim() || `混搭套装 ${list.length} 件`,
        category: 'set',
        prompt,
        sourceType: meta.sourceType || 'manual',
        sourceName: meta.sourceName || '',
        sourceCharacterName: meta.sourceCharacterName || '',
        partIds: list.map((outfit) => outfit.id).filter(Boolean),
        createdAt: now,
        updatedAt: now,
    });
}

/**
 * Merges incoming extracted character data into an existing character.
 * mode `overwrite` updates appearance/summary/style/gender; mode `append`
 * keeps the existing appearance and only appends new recommended outfits.
 */
export function mergeCharacterWithExisting(existing, incoming, mode = 'append', newOutfitIds = []) {
    const base = normalizeCharacter(existing);
    const patch = normalizeCharacter({ ...incoming, id: base.id, createdAt: base.createdAt });
    const mergedIds = Array.from(new Set([
        ...(mode === 'overwrite' ? [] : base.recommendedOutfitIds),
        ...base.recommendedOutfitIds,
        ...patch.recommendedOutfitIds,
        ...(newOutfitIds || []),
    ]));
    const updatedAt = new Date().toISOString();
    if (mode === 'overwrite') {
        const hasExplicitAliases = Array.isArray(incoming?.aliases) && incoming.aliases.length > 0;
        return normalizeCharacter({
            ...base,
            ...patch,
            id: base.id,
            createdAt: base.createdAt,
            updatedAt,
            aliases: hasExplicitAliases ? patch.aliases : base.aliases,
            boundLoras: base.boundLoras?.length ? base.boundLoras : patch.boundLoras,
            autoApplyBoundLoras: Boolean(base.autoApplyBoundLoras || patch.autoApplyBoundLoras),
            coverBlob: base.coverBlob || patch.coverBlob,
            coverThumbBlob: base.coverThumbBlob || patch.coverThumbBlob,
            coverHistoryId: base.coverHistoryId || patch.coverHistoryId,
            dbZhAppearance: base.dbZhAppearance || patch.dbZhAppearance,
            // Extraction never clears an existing card binding unless the
            // incoming payload explicitly carries a new binding.
            boundCardKey: patch.boundCardKey || base.boundCardKey,
            boundCardName: patch.boundCardKey ? patch.boundCardName : base.boundCardName,
            recommendedOutfitIds: mergedIds,
        });
    }
    return normalizeCharacter({
        ...base,
        updatedAt,
        recommendedOutfitIds: mergedIds,
    });
}

/* -------------------------------------------------------------------------- */
/* Tag-library read-only mapping (Tab B)                                       */
/* -------------------------------------------------------------------------- */

const OUTFIT_CATEGORY_NAME_RE = /(服饰|服装|汉服|鞋|配饰|内衣|穿搭|衣服|时装|裙|袜|帽|饰品|衣装|制服|古风服饰|洛丽塔)/i;

/**
 * Scans the local tag library for outfit-related categories and buckets the
 * tags by the 8 part keywords. Pure read-only projection: returns plain data,
 * never touches the `outfits` store.
 *
 * @param {object[]} tags
 * @param {object[]} categories
 */
export function collectLibraryOutfitBuckets(tags, categories = []) {
    const categoryMap = new Map((categories || []).map((category) => [category.id, category]));
    const matchedCategories = (categories || []).filter((category) => OUTFIT_CATEGORY_NAME_RE.test(String(category?.name || '')));
    const matchedIds = new Set(matchedCategories.map((category) => category.id));
    const buckets = {};
    for (const part of OUTFIT_PARTS) buckets[part.id] = [];
    buckets.other = [];
    const countsByCategory = new Map();
    let total = 0;
    for (const tag of tags || []) {
        if (!tag || !matchedIds.has(tag.categoryId)) continue;
        const category = categoryMap.get(tag.categoryId);
        const part = classifyOutfitPart(`${tag.en || ''} ${tag.zh || ''}`);
        const item = {
            id: tag.id,
            en: tag.en || '',
            zh: tag.zh || '',
            categoryId: tag.categoryId,
            categoryName: category?.name || '',
            part,
            bucket: OUTFIT_PART_IDS.includes(part) ? part : 'other',
        };
        buckets[item.bucket].push(item);
        countsByCategory.set(tag.categoryId, (countsByCategory.get(tag.categoryId) || 0) + 1);
        total += 1;
    }
    const counts = Object.fromEntries(Object.entries(buckets).map(([key, list]) => [key, list.length]));
    return {
        categories: matchedCategories.map((category) => ({
            id: category.id,
            name: category.name,
            tagCount: countsByCategory.get(category.id) || 0,
        })),
        buckets,
        counts,
        total,
    };
}
