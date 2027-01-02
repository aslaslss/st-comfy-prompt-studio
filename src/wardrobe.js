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
    { id: 'east_asian', label: '东亚', short: '东亚', hint: '东亚面孔、国风日韩系角色' },
    { id: 'western', label: '欧美', short: '欧美', hint: '欧美西洋面孔、金发碧眼等' },
    { id: 'mixed_exotic', label: '混血·异域', short: '混血', hint: '混血儿、异域风情、西域角色' },
    { id: 'kemonomimi', label: '兽耳·亚人', short: '兽耳', hint: '兽耳、尾巴、猫耳狐耳等亚人' },
    { id: 'fantasy_elf', label: '精灵·神魔', short: '精灵', hint: '精灵、矮人、龙裔、天使、神魔等' },
    { id: 'monster_nonhuman', label: '异种·非人', short: '异种', hint: '魔物娘、蛇女、人鱼、半人马等' },
    { id: 'cyber_mecha', label: '机娘·赛博体', short: '赛博', hint: '机娘、仿生人、义体与赛博改造' },
    { id: 'other', label: '其他', short: '其他', hint: '未归类或通用人类角色' },
]);
export const CHARACTER_NONHUMAN_RACE_IDS = Object.freeze(['kemonomimi', 'monster_nonhuman', 'fantasy_elf', 'cyber_mecha']);

/* -------------------------------------------------------------------------- */
/* v2.5.0 统一正交分类体系：题材世界观 / 服装题材 / 服装搭配 / 完整搭配           */
/* -------------------------------------------------------------------------- */

export const CHARACTER_WORLD_THEMES = Object.freeze([
    { id: 'modern', label: '现代都市', short: '现代' },
    { id: 'ancient', label: '古风·仙侠', short: '古风' },
    { id: 'fantasy', label: '西幻·奇幻', short: '西幻' },
    { id: 'scifi', label: '科幻·赛博', short: '科幻' },
    { id: 'campus', label: '校园·职场', short: '校园' },
    { id: 'fanwork', label: '同人', short: '同人' },
    { id: 'other', label: '其他', short: '其他' },
]);
export const CHARACTER_WORLD_THEME_IDS = Object.freeze(CHARACTER_WORLD_THEMES.map((item) => item.id));

export function normalizeCharacterWorldTheme(value, fallback = 'other') {
    const id = String(value || '').trim().toLowerCase();
    if (id === 'anime' || id === 'xianxia' || id === 'wuxia' || id === 'guofeng') return 'ancient';
    if (id === 'cyberpunk' || id === 'science_fiction' || id === 'sci_fi') return 'scifi';
    if (id === 'school' || id === 'work' || id === 'office') return 'campus';
    if (id === 'european' || id === 'medieval') return 'fantasy';
    if (CHARACTER_WORLD_THEME_IDS.includes(id)) return id;
    const fb = String(fallback || '').trim().toLowerCase();
    return CHARACTER_WORLD_THEME_IDS.includes(fb) ? fb : 'other';
}

export function inferCharacterWorldTheme(item = {}) {
    const explicit = normalizeCharacterWorldTheme(item?.worldTheme, '');
    if (explicit && explicit !== 'other') return explicit;
    if (item?.fanwork) return 'fanwork';
    const text = [item?.name, item?.appearance, item?.summary, item?.dbZhAppearance, item?.sourceName, ...(Array.isArray(item?.aliases) ? item.aliases : [])]
        .filter(Boolean).join(' ').toLowerCase();
    if (!text.trim()) return 'other';
    if (/(cyberpunk|sci-?fi|mecha|android|robot|neon|spaceship|hologram|nanotech|赛博|科幻|机甲|未来|星际|仿生|义体)/.test(text)) return 'scifi';
    if (/(xianxia|wuxia|hanfu|qipao|cheongsam|kimono|hanbok|ancient china|immortal|taoist|仙侠|武侠|古风|汉服|旗袍|修仙|宗门|仙尊|剑修)/.test(text)) return 'ancient';
    if (/(elf|dragon|knight|wizard|witch|magic|castle|fairy|dwarf|orc|demon|angel|fantasy|精灵|魔法|骑士|龙裔|城堡|西幻|奇幻|法师)/.test(text)) return 'fantasy';
    if (/(school uniform|sailor uniform|student|classroom|campus|office lady|salaryman|blazer|校园|校服|学生|教室|职场|白领|社畜)/.test(text)) return 'campus';
    if (/(modern|streetwear|hoodie|jeans|t-shirt|sneaker|city|都市|现代|街头|卫衣|牛仔|T恤)/.test(text)) return 'modern';
    return 'other';
}

export const OUTFIT_STYLE_THEMES = Object.freeze([
    { id: 'modern', label: '现代日常', short: '现代' },
    { id: 'ancient', label: '古风·仙侠', short: '古风' },
    { id: 'uniform', label: '校园·制服', short: '制服' },
    { id: 'formal', label: '礼服·华服', short: '礼服' },
    { id: 'fantasy', label: '西幻·战甲', short: '西幻' },
    { id: 'scifi', label: '科幻·赛博', short: '科幻' },
    { id: 'casual', label: '居家·泳装', short: '居家' },
    { id: 'nsfw', label: '情趣·涩涩', short: '情趣' },
    { id: 'other', label: '其他', short: '其他' },
]);
export const OUTFIT_STYLE_THEME_IDS = Object.freeze(OUTFIT_STYLE_THEMES.map((item) => item.id));

export function normalizeOutfitStyleTheme(value, fallback = '') {
    const id = String(value || '').trim().toLowerCase();
    const aliases = { regular: 'modern', daily: 'modern', tangzhuang: 'ancient', chinese: 'ancient', school: 'uniform', battle: 'fantasy', armor: 'fantasy', home: 'casual', swim: 'casual', sexy: 'nsfw', erotic: 'nsfw', underwear: 'nsfw' };
    const mapped = aliases[id] || id;
    if (OUTFIT_STYLE_THEME_IDS.includes(mapped)) return mapped;
    const fb = String(fallback || '').trim().toLowerCase();
    return OUTFIT_STYLE_THEME_IDS.includes(fb) ? fb : '';
}

export function inferOutfitStyleTheme(item = {}) {
    const explicit = normalizeOutfitStyleTheme(item?.styleTheme, '');
    if (explicit) return explicit;
    const category = String(item?.category || '').trim().toLowerCase();
    const text = [item?.name, item?.prompt, item?.note, ...(Array.isArray(item?.aliases) ? item.aliases : [])].filter(Boolean).join(' ').toLowerCase();
    if (category === 'nsfw' || /(erotic|lingerie|crotchless|bondage|bdsm|sexy|lingerie|情趣|涩涩|色情|开裆|束缚|内衣)/.test(text)) return 'nsfw';
    if (/(cyberpunk|sci-?fi|plugsuit|bodysuit|mecha|neon|exo-?suit|techwear|赛博|科幻|机甲|机能|战斗服|太空服)/.test(text)) return 'scifi';
    if (/(hanfu|qipao|cheongsam|kimono|yukata|hanbok|wuxia|xianxia|ancient chinese|chinese clothes|古风|汉服|旗袍|仙侠|武侠|古装|罗裙|襦裙|马面裙)/.test(text)) return 'ancient';
    if (/(armor|armour|knight|battle suit|plate|chainmail|cloak|cape|mage robe|战甲|铠甲|骑士|法师|披风|盔甲)/.test(text)) return 'fantasy';
    if (/(uniform|school uniform|sailor|serafuku|jk|制服|校服|水手服|工作服|军装|职业装)/.test(text)) return 'uniform';
    if (/(wedding dress|evening gown|gown|tuxedo|formal|礼服|婚纱|晚礼服|华服|西装礼服)/.test(text)) return 'formal';
    if (/(bikini|swimsuit|pajamas|nightgown|lingerie|homewear|loungewear|sleepwear|泳装|泳衣|睡衣|家居服|睡裙|比基尼)/.test(text)) return 'casual';
    return 'modern';
}

export const OUTFIT_COMBO_CATEGORIES = Object.freeze([
    { id: 'modern', label: '现代常服', group: 'regular' },
    { id: 'ancient', label: '古风·仙侠', group: 'regular' },
    { id: 'uniform', label: '校园·制服', group: 'regular' },
    { id: 'office', label: '职场·OL', group: 'regular' },
    { id: 'formal', label: '礼服·华服', group: 'regular' },
    { id: 'casual', label: '居家·泳装', group: 'regular' },
    { id: 'fantasy', label: '奇幻·战甲', group: 'regular' },
    { id: 'lingerie', label: '情趣·内衣', group: 'nsfw' },
    { id: 'bondage', label: '情趣·缚具/露出', group: 'nsfw' },
    { id: 'damaged', label: '战损·凌乱', group: 'nsfw' },
]);
export const OUTFIT_COMBO_CATEGORY_IDS = Object.freeze(OUTFIT_COMBO_CATEGORIES.map((item) => item.id));
export const OUTFIT_COMBO_NSFW_IDS = Object.freeze(OUTFIT_COMBO_CATEGORIES.filter((item) => item.group === 'nsfw').map((item) => item.id));
export const OUTFIT_COMBO_LEGACY_MAP = Object.freeze({ regular: 'modern', nsfw: 'lingerie' });

export function normalizeOutfitComboCategory(value, fallback = '') {
    const raw = String(value || '').trim().toLowerCase();
    const mapped = OUTFIT_COMBO_LEGACY_MAP[raw] || raw;
    if (OUTFIT_COMBO_CATEGORY_IDS.includes(mapped)) return mapped;
    const fb = String(fallback || '').trim().toLowerCase();
    if (OUTFIT_COMBO_CATEGORY_IDS.includes(fb)) return fb;
    return '';
}

export function inferOutfitComboCategory(item = {}) {
    const explicit = normalizeOutfitComboCategory(item?.category, '');
    if (explicit) return explicit;
    const text = [item?.name, item?.prompt, item?.note, ...(item?.items || []).map((x) => (typeof x === 'string' ? x : `${x?.text || ''} ${x?.name || ''}`)), ...(Array.isArray(item?.aliases) ? item.aliases : [])]
        .filter(Boolean).join(' ').toLowerCase();
    if (/(bondage|bdsm|shibari|rope|bound|leash|collar|exposed|see-through|约束|束缚|捆绑|缚具|露出|牵引|项圈)/.test(text)) return 'bondage';
    if (/(torn|ripped|damaged|battle damaged|disheveled|messy|bloodstain|战损|破损|撕裂|凌乱|狼狈|伤痕)/.test(text)) return 'damaged';
    if (/(lingerie|crotchless|garter|erotic|sexy|micro bikini|情趣|内衣|开裆|乳贴|丝袜情趣)/.test(text)) return 'lingerie';
    if (/(armor|knight|mage|wizard|cloak|cape|fantasy|dragon|战甲|铠甲|骑士|法师|奇幻|魔法|披风)/.test(text)) return 'fantasy';
    if (/(hanfu|qipao|cheongsam|kimono|hanbok|xianxia|wuxia|ancient|古风|汉服|旗袍|仙侠|武侠|古装|襦裙)/.test(text)) return 'ancient';
    if (/(office lady|office|blazer|business suit|pencil skirt|职场|职业装|OL|西装裙|通勤)/.test(text)) return 'office';
    if (/(gown|evening dress|wedding|tuxedo|formal|礼服|婚纱|晚礼服|华服)/.test(text)) return 'formal';
    if (/(uniform|school|sailor|serafuku|制服|校服|水手服)/.test(text)) return 'uniform';
    if (/(pajamas|loungewear|homewear|swimsuit|bikini|sleepwear|居家|睡衣|泳装|比基尼|家居)/.test(text)) return 'casual';
    if (/(modern|casual|street|hoodie|jeans|t-shirt|现代|日常|街头|卫衣|牛仔)/.test(text)) return 'modern';
    return 'modern';
}

export const FULL_COMBO_CATEGORIES = Object.freeze([
    { id: 'modern', label: '现代日常' },
    { id: 'ancient', label: '古风·仙侠' },
    { id: 'uniform', label: '校园·制服' },
    { id: 'fantasy', label: '西幻·奇幻' },
    { id: 'romantic', label: '浪漫约会' },
    { id: 'nsfw', label: '亲密·NSFW' },
    { id: 'fetish', label: '特殊情趣' },
    { id: 'other', label: '其他' },
]);
export const FULL_COMBO_CATEGORY_IDS = Object.freeze(FULL_COMBO_CATEGORIES.map((item) => item.id));

export const PARTICIPANT_SCOPES = Object.freeze([
    { id: 'solo', label: '单人' },
    { id: 'duo', label: '双人' },
    { id: 'multi', label: '多人' },
]);
export const PARTICIPANT_SCOPE_IDS = Object.freeze(PARTICIPANT_SCOPES.map((item) => item.id));

export function normalizeParticipantScope(value, fallback = 'solo') {
    const id = String(value || '').trim().toLowerCase();
    if (id === 'single' || id === '1') return 'solo';
    if (id === 'pair' || id === 'couple' || id === 'two' || id === '2') return 'duo';
    if (id === 'group' || id === '3p' || id === 'multi' || id === '3+') return 'multi';
    if (PARTICIPANT_SCOPE_IDS.includes(id)) return id;
    const fb = String(fallback || '').trim().toLowerCase();
    return PARTICIPANT_SCOPE_IDS.includes(fb) ? fb : 'solo';
}

export function inferParticipantScope(input = '') {
    const obj = typeof input === 'object' && input ? input : { text: String(input || '') };
    const explicit = obj.participantScope || obj.actorScope || '';
    if (PARTICIPANT_SCOPE_IDS.includes(String(explicit).toLowerCase())) {
        const ex = String(explicit).toLowerCase();
        // Legacy actorScope only knows solo/multi; explicit participantScope wins.
        if (obj.participantScope) return ex;
        if (ex === 'solo') return 'solo';
    }
    const text = [obj.name, obj.text, obj.prompt, obj.scene, ...(Array.isArray(obj.aliases) ? obj.aliases : [])].filter(Boolean).join(' ').toLowerCase();
    if (/(3p|4p|threesome|foursome|gangbang|orgy|multi|multiple|group|crowd|群|多人|后宫|3 人|3人|四人|多人同框)/.test(text)) return 'multi';
    if (/(2girls|2boys|1boy\s*1girl|couple|two people|two girls|duo|pair|双人|情侣|两人|二人|彼此|互相|拥抱|接吻|亲吻|牵手|依偎|合影|合照)/.test(text)) return 'duo';
    return normalizeParticipantScope(obj.participantScope || obj.actorScope, 'solo');
}

export function inferFullComboCategory(item = {}) {
    const explicit = String(item?.category || '').trim().toLowerCase();
    if (FULL_COMBO_CATEGORY_IDS.includes(explicit)) return explicit;
    const text = [item?.name, item?.prompt, ...(item?.aliases || []), item?.outfitSlot?.text, ...(item?.outfitSlot?.names || []), item?.poseSlot?.text, item?.sceneSlot?.text].filter(Boolean).join(' ').toLowerCase();
    if (/(fetish|bondage|bdsm|shibari|束缚|捆绑|调教|缚具|露出)/.test(text)) return 'fetish';
    if (/(nsfw|nude|naked|erotic|lingerie|sex|情趣|涩涩|色情|裸|内衣|亲密)/.test(text)) return 'nsfw';
    if (/(date|romantic|valentine|dinner|flower|rose|festival|约会|浪漫|约会|情人节|烛光|告白)/.test(text)) return 'romantic';
    if (/(hanfu|xianxia|wuxia|ancient|qipao|kimono|古风|汉服|仙侠|武侠|古装)/.test(text)) return 'ancient';
    if (/(armor|knight|dragon|magic|castle|fantasy|战甲|骑士|奇幻|魔法|城堡|龙)/.test(text)) return 'fantasy';
    if (/(school uniform|uniform|classroom|sailor|campus|校服|制服|校园|教室)/.test(text)) return 'uniform';
    if (/(modern|street|hoodie|jeans|t-shirt|city|现代|日常|街头|都市)/.test(text)) return 'modern';
    return 'other';
}

export function inferFullComboParticipantScope(item = {}) {
    const explicit = item?.participantScope;
    if (PARTICIPANT_SCOPE_IDS.includes(String(explicit || '').toLowerCase())) return String(explicit).toLowerCase();
    const text = [item?.name, item?.poseSlot?.text, ...(item?.poseSlot?.names || []), ...(item?.aliases || [])].filter(Boolean).join(' ').toLowerCase();
    return inferParticipantScope({ text });
}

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

function clampRefNum(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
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
        body: String(source.body || source.bodyPrompt || '').trim(),
        pendingZhAppearance: String(source.pendingZhAppearance || '').trim(),
        pendingZhClothing: String(source.pendingZhClothing || '').trim(),
        dbZhAppearance: String(source.dbZhAppearance || '').trim(),
        dbZhBody: String(source.dbZhBody || '').trim(),
        sourceChatKey: String(source.sourceChatKey || '').trim(),
        dbTableSignature: String(source.dbTableSignature || '').trim(),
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
        // v2.5.0: world theme, reference image (IP-Adapter/FaceID) & current outfit pointer
        worldTheme: normalizeCharacterWorldTheme(source.worldTheme, inferCharacterWorldTheme(source)),
        refImageBlob: source.refImageBlob || null,
        refImageThumbBlob: source.refImageThumbBlob || null,
        refImageHistoryId: String(source.refImageHistoryId || '').trim(),
        ipaPreset: String(source.ipaPreset || 'PLUS (high strength)').trim() || 'PLUS (high strength)',
        ipaWeight: clampRefNum(source.ipaWeight, 0, 5, 0.8),
        faceidWeight: clampRefNum(source.faceidWeight, 0, 10, 1.1),
        ipaDetailWeight: clampRefNum(source.ipaDetailWeight, -1, 5, 0.8),
        ipaStyleWeight: clampRefNum(source.ipaStyleWeight, -1, 5, 0.8),
        currentOutfitId: String(source.currentOutfitId || '').trim(),
        createdAt: source.createdAt || now,
        updatedAt: source.updatedAt || now,
    };
}

/**
 * R8.6: read-only cleaner that strips legacy height/weight measurements from body text
 * (e.g. "around 168cm and 55kg") without ever mutating IndexedDB records.
 */
export function stripLegacyBodyNumbers(text) {
    let s = String(text || '');
    if (!s.trim()) return '';
    s = s
        .replace(/\b(?:around|about|approx\.?|approximately|roughly)?\s*\d{2,3}(?:\.\d+)?\s*cm\b(?:\s*(?:and|\/|&|,)\s*\d{2,3}(?:\.\d+)?\s*kg\b)?/gi, '')
        .replace(/\b\d{2,3}(?:\.\d+)?\s*kg\b/gi, '')
        .replace(/\b(?:around|about)\s*(?=,|$)/gi, '')
        .replace(/,\s*(?:and|or)\s*(?=,|$)/gi, '')
        .replace(/\s*,\s*,+/g, ', ')
        .replace(/\s+,/g, ',')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[,\s]+|[,\s]+$/g, '')
        .trim();
    return s;
}

export function isFaceCloseupPromptText(text = '') {
    return /(extreme close[- ]?up|tight close[- ]?up|close[- ]?up(?: vertical)? portrait|close[- ]?up on face|face[- ]?close[- ]?up|facial close[- ]?up|headshot|face only|portrait of (?:a|an|the) face)/i.test(String(text || ''));
}

/**
 * R8.6: 5-state shot framing detector (lower_body > face_closeup > from_behind > upper_body > full).
 * Uses only the shot/camera description text; never mutates any data.
 */
export function detectShotFraming(text = '') {
    const s = String(text || '');
    if (!s.trim()) return 'full';
    const hasFullBody = /\bfull[- ]?body\b/i.test(s);
    if (!hasFullBody && /(?:cropped\s+from\s+(?:the\s+)?(?:lower\s+)?waist\s+down|waist\s+down|lower[- ]?body(?:\s+only|\s+shot|\s+focus)?|mid[- ]?thigh\s+shot|thigh\s+focus|crotch\s+focus|pussy\s+focus|ass\s+focus|leg\s+focus|foot\s+focus|feet\s+focus|headless|head\s+out\s+of\s+frame)/i.test(s)) {
        return 'lower_body';
    }
    if (isFaceCloseupPromptText(s)) return 'face_closeup';
    if (/(?:from\s+behind|back\s+view|rear\s+view|seen\s+from\s+behind)/i.test(s) && !/looking\s+back|over\s+(?:her|his)\s+shoulder/i.test(s)) {
        return 'from_behind';
    }
    if (/(?:upper[- ]?body|bust\s+shot|chest[- ]?up|medium\s+close[- ]?up|waist[- ]?up|shoulders?\s+up)/i.test(s)) {
        return 'upper_body';
    }
    return 'full';
}

const FACIAL_FEATURE_RE = /(?:oval\s+face|jawline|brows?|eyes?|irises?|catchlights?|lashes?|nose|lips?|cheekbones?|makeup)/i;
const UPPER_BODY_FEATURE_RE = /\b(?:shoulders?|neck|collarbone|bust|breasts?|chest|forearms?|wrists?|arms?)\b/i;
const LOWER_BODY_FEATURE_RE = /\b(?:hips?|thighs?|legs?|calves|ankles?|feet|foot|toes)\b/i;

function splitPromptSegments(text) {
    return String(text || '').split(',').map((seg) => seg.trim()).filter(Boolean);
}

function filterSegments(segments, excludeRe) {
    return segments.filter((seg) => !excludeRe.test(seg));
}

function buildLowerBodyAnchor(char) {
    const app = String(char?.appearance || '');
    const genderSrc = `${char?.gender || ''} ${app}`;
    const gender = /female|woman|girl|女/i.test(genderSrc) ? 'woman' : /male|man|boy|男/i.test(genderSrc) ? 'man' : 'person';
    const ethnicMap = [
        [/east\s+asian|chinese|japanese|korean|东亚|中国|日本|韩国/i, 'East Asian'],
        [/european|caucasian|western|欧美|欧洲/i, 'European'],
        [/mixed|half[- ]|混血/i, 'mixed-race'],
        [/latin|hispanic/i, 'Latina'],
        [/southeast\s+asian|thai|vietnamese/i, 'Southeast Asian'],
    ];
    let ethnic = '';
    for (const [re, label] of ethnicMap) {
        if (re.test(app)) { ethnic = label; break; }
    }
    const skinMap = [
        [/\b(?:fair|pale|porcelain|ivory|white)[- ]?(?:skinned|skin)?\b/i, 'fair-skinned'],
        [/\b(?:tan|tanned|bronze|sun-?kissed)\b/i, 'tanned'],
        [/\bolive\b/i, 'olive-skinned'],
        [/\b(?:dark|ebony)[- ]?(?:skinned|skin)?\b/i, 'dark-skinned'],
    ];
    let skin = '';
    for (const [re, label] of skinMap) {
        if (re.test(app)) { skin = label; break; }
    }
    const isYoung = /\b(?:young|youthful|petite|teen)\b/i.test(app);
    const core = [skin, ethnic].filter(Boolean).join(' ');
    const noun = [core, isYoung ? 'young' : '', gender].filter(Boolean).join(' ').trim() || gender;
    return `a ${noun}`;
}

/**
 * Unified visual prompt for a character: combines pure-face `appearance` and pure-body `body`
 * (when includeBody is true), trimming and removing duplicate comma-separated fragments.
 * R8.6: adds `framing`-aware filtering (lower_body / face_closeup / from_behind / upper_body / full / auto)
 * and strips legacy height/weight numbers from body (read-only).
 */
export function composeCharacterVisualPrompt(char, { includeBody = true, framing = 'auto' } = {}) {
    if (!char || typeof char !== 'object') return '';
    const rawApp = stripLegacyBodyNumbers(String(char.appearance || '').trim());
    const rawBody = stripLegacyBodyNumbers(String(char.body || '').trim());
    const mode = String(framing || 'auto');
    const appSegs = splitPromptSegments(rawApp);
    const bodySegs = splitPromptSegments(rawBody);
    let outApp = appSegs;
    let outBody = includeBody ? bodySegs : [];
    if (!includeBody) {
        outApp = appSegs;
        outBody = [];
    } else if (mode === 'lower_body') {
        outApp = [buildLowerBodyAnchor(char)];
        outBody = filterSegments(bodySegs, UPPER_BODY_FEATURE_RE);
    } else if (mode === 'face_closeup') {
        outApp = appSegs;
        outBody = [];
    } else if (mode === 'from_behind') {
        outApp = filterSegments(appSegs, FACIAL_FEATURE_RE);
        if (!outApp.some((seg) => /\b(?:woman|man|girl|boy|person)\b/i.test(seg))) {
            outApp = [buildLowerBodyAnchor(char), ...outApp];
        }
        outBody = bodySegs;
    } else if (mode === 'upper_body') {
        outApp = appSegs;
        outBody = filterSegments(bodySegs, LOWER_BODY_FEATURE_RE);
    } else {
        outApp = appSegs;
        outBody = bodySegs;
    }
    const parts = [];
    const seen = new Set();
    for (const piece of [outApp.join(', '), outBody.join(', ')]) {
        if (!piece) continue;
        for (const seg of piece.split(',')) {
            const segTrim = seg.trim();
            if (!segTrim) continue;
            const k = segTrim.toLowerCase();
            if (seen.has(k)) continue;
            seen.add(k);
            parts.push(segTrim);
        }
    }
    return parts.join(', ');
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
        styleTheme: normalizeOutfitStyleTheme(source.styleTheme, inferOutfitStyleTheme({ ...source, category: OUTFIT_PART_IDS.includes(category) ? category : classifyOutfitPart(`${source.name || ''} ${prompt}`) })),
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
export function filterCharacters(characters, { gender = 'all', style = 'all', raceCategory = 'all', worldTheme = 'all', hideNonhuman = false, query = '', cardKey = '', currentCardKey = '', sourceFilter = 'all', currentChatKey = '' } = {}) {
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
        const themeFilter = String(worldTheme || 'all').trim().toLowerCase();
        if (themeFilter && themeFilter !== 'all') {
            const theme = normalizeCharacterWorldTheme(character.worldTheme, inferCharacterWorldTheme(character));
            if (theme !== themeFilter) return false;
        }
        if (hideNonhuman && isNonhumanRace(charRace)) return false;
        if (scope && scope !== 'all') {
            const key = characterBoundCardKey(character);
            if (scope === '__unbound__') {
                if (key) return false;
            } else if (key !== normalizeStCardKey(scope)) {
                return false;
            }
        }
        const stType = String(character.sourceType || 'manual').toLowerCase();
        if (stType === 'shujuku' && currentChatKey) {
            if (String(character.sourceChatKey || '') !== currentChatKey) return false;
        }
        if (srcFilter && srcFilter !== 'all') {
            const st = stType;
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

export function filterOutfits(outfits, { category = 'all', styleTheme = 'all', query = '' } = {}) {
    const needle = String(query || '').trim().toLowerCase();
    const theme = String(styleTheme || 'all').trim().toLowerCase();
    return (outfits || []).filter((outfit) => {
        if (category && category !== 'all' && outfit.category !== category) return false;
        if (theme && theme !== 'all' && normalizeOutfitStyleTheme(outfit.styleTheme, inferOutfitStyleTheme(outfit)) !== theme) return false;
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
            body: patch.body || base.body || '',
            dbZhBody: base.dbZhBody || patch.dbZhBody || '',
            sourceChatKey: base.sourceChatKey || patch.sourceChatKey || '',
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
