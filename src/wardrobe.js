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

export const OUTFIT_PARTS = Object.freeze([
    { id: 'set', label: '套装', short: '套装', hint: '整套搭配，卡片会显示来源角色徽章' },
    { id: 'top', label: '上装', short: '上装', hint: '衬衫、T 恤、针织衫等' },
    { id: 'bottom', label: '下装', short: '下装', hint: '裙子、长裤、短裤等' },
    { id: 'dress', label: '连衣裙 / 全身装', short: '连衣裙', hint: '连衣裙、汉服、和服、旗袍等' },
    { id: 'outerwear', label: '外套', short: '外套', hint: '大衣、夹克、披风等' },
    { id: 'underwear', label: '内衣 / 贴身', short: '内衣', hint: '内衣、睡衣、泳装等' },
    { id: 'footwear', label: '鞋袜 / 腿饰', short: '鞋袜', hint: '鞋、靴、袜子、腿饰等' },
    { id: 'accessory', label: '配饰 / 头饰', short: '配饰', hint: '帽子、发饰、首饰、包等' },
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
]);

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
 * Pure-outfit ("clothing only, no humans") prompt builder used by the outfit
 * detail dialog's one-click preview generator. It must never include character
 * appearance, bound LoRAs or fixed prompt pre/post text.
 */
export function buildOutfitOnlyPrompt(outfit, { style = '' } = {}) {
    const prompt = String(outfit?.prompt || outfit?.name || '').trim();
    const resolvedStyle = normalizeOutfitStyle(style || outfit?.style, 'moss');
    if (resolvedStyle === 'moss') {
        return {
            style: resolvedStyle,
            positive: `Commercial studio product photography of clothing only, strictly no person, no human, no model, no mannequin, no face, no hands, no skin. Neat flat-lay or invisible ghost-mannequin garment display centered on a clean soft warm-white studio background, even diffused lighting, crisp fabric texture, full outfit visible: ${prompt}`,
            negative: 'person, human, woman, man, girl, boy, model, mannequin, face, head, body, hands, arms, legs, skin, wearing',
        };
    }
    return {
        style: resolvedStyle,
        positive: `no humans, clothes only, outfit showcase, flat lay, garment product photography, clean simple white background, centered, high detail fabric, ${prompt}`,
        negative: '1girl, 1boy, solo, person, human, mannequin, face, body, hands, legs, skin',
    };
}

export const THUMBNAIL_SPEC = Object.freeze({ maxWidth: 320, quality: 0.78 });

/* -------------------------------------------------------------------------- */
/* Outfit part classification (keyword heuristics)                             */
/* -------------------------------------------------------------------------- */

const PART_RULES = [
    {
        part: 'underwear',
        re: /\b(underwear|lingerie|bra|panties|panty|boxers|briefs|bikini|swimsuit|leotard|nightgown|pajamas?|negligee|bodysuit|corset|babydoll|camisole)\b|内衣|胸罩|内裤|泳装|泳衣|比基尼|睡衣|睡裙|情趣|肚兜|贴身|裹胸/,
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

export function normalizeCharacter(raw = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const now = new Date().toISOString();
    const recommended = Array.isArray(source.recommendedOutfitIds) ? source.recommendedOutfitIds : [];
    return {
        id: String(source.id || makeWardrobeId('char')),
        name: String(source.name || '未命名角色').trim() || '未命名角色',
        gender: normalizeGender(source.gender),
        style: normalizeCharacterStyle(source.style),
        appearance: String(source.appearance || '').trim(),
        summary: String(source.summary || '').trim(),
        sourceType: normalizeCharacterSourceType(source.sourceType),
        sourceName: String(source.sourceName || '').trim(),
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
    return {
        id: String(source.id || makeWardrobeId('outfit')),
        name: String(source.name || '未命名服装').trim() || '未命名服装',
        category: OUTFIT_PART_IDS.includes(category) ? category : (category === 'other' ? 'other' : classifyOutfitPart(`${source.name || ''} ${prompt}`)),
        prompt,
        style: normalizeOutfitStyle(source.style, 'moss'),
        sourceType: normalizeCharacterSourceType(source.sourceType),
        sourceName: String(source.sourceName || '').trim(),
        sourceCharacterId: String(source.sourceCharacterId || '').trim(),
        sourceCharacterName: String(source.sourceCharacterName || '').trim(),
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

export function filterCharacters(characters, { gender = 'all', style = 'all', query = '' } = {}) {
    const needle = String(query || '').trim().toLowerCase();
    return (characters || []).filter((character) => {
        if (gender && gender !== 'all' && character.gender !== gender) return false;
        if (style && style !== 'all' && character.style !== style) return false;
        if (!needle) return true;
        const haystack = `${character.name || ''} ${character.summary || ''} ${character.appearance || ''} ${character.sourceName || ''}`.toLowerCase();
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
        return normalizeCharacter({
            ...base,
            ...patch,
            id: base.id,
            createdAt: base.createdAt,
            updatedAt,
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
