/**
 * ComfyUI Prompt Studio — Anti-Reskinning & Core Structure Dedup Engine (v1.10.0)
 *
 * Core principle:
 *   Allow 1~2 common base tags (e.g. skirt, window, blush, sunlight, white stockings)
 *   to be reused across presets, while strictly blocking high-similarity "reskins"
 *   that keep the same core skeleton (posture / location / outfit silhouette / character build)
 *   and only swap surface modifiers (weather/time/lighting, expression/framing, color/fabric/accessories).
 */

export const DEFAULT_DEDUP_SWITCHES = Object.freeze({
    sceneWeatherTime: true,
    actionExprFraming: true,
    outfitColorMaterial: true,
    characterExprMakeup: true,
});

export function normalizeDedupSwitches(input = {}) {
    const src = input && typeof input === 'object' ? input : {};
    return {
        sceneWeatherTime: src.sceneWeatherTime !== false,
        actionExprFraming: src.actionExprFraming !== false,
        outfitColorMaterial: src.outfitColorMaterial !== false,
        characterExprMakeup: src.characterExprMakeup !== false,
    };
}

export function normalizeSigToken(raw) {
    return String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s_-]+/g, ' ')
        .replace(/[\s-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48);
}

export function normalizeDedupType(type) {
    const t = String(type || '').toLowerCase();
    if (t === 'actions' || t === 'action' || t === 'pose' || t === 'poses') return 'action';
    if (t === 'scenes' || t === 'scene') return 'scene';
    if (t === 'outfitcombos' || t === 'outfitcombo' || t === 'outfit_combo') return 'outfitCombo';
    if (t === 'outfits' || t === 'outfit') return 'outfit';
    if (t === 'characters' || t === 'character') return 'character';
    if (t === 'fullcombos' || t === 'fullcombo' || t === 'full_combo') return 'fullCombo';
    return t || 'scene';
}

export function normalizeDedupSig(type, raw) {
    if (!raw || typeof raw !== 'object') return null;
    const kind = normalizeDedupType(type);
    if (kind === 'action') {
        const posture = normalizeSigToken(raw.posture);
        const interaction = normalizeSigToken(raw.interaction);
        if (!posture && !interaction) return null;
        return { posture, interaction };
    }
    if (kind === 'scene') {
        const location = normalizeSigToken(raw.location);
        const setting = normalizeSigToken(raw.setting);
        if (!location && !setting) return null;
        return { location, setting };
    }
    if (kind === 'outfit' || kind === 'outfitCombo') {
        const archetype = normalizeSigToken(raw.archetype);
        const pieces = Array.isArray(raw.pieces)
            ? [...new Set(raw.pieces.map((p) => normalizeSigToken(p)).filter(Boolean))].slice(0, 8)
            : [];
        if (!archetype && !pieces.length) return null;
        return { archetype, pieces };
    }
    if (kind === 'character') {
        const ageBuild = normalizeSigToken(raw.ageBuild || raw.age_build);
        const hair = normalizeSigToken(raw.hair);
        const eyes = normalizeSigToken(raw.eyes);
        if (!ageBuild && !hair && !eyes) return null;
        return { ageBuild, hair, eyes };
    }
    if (kind === 'fullCombo') {
        const outfitArchetype = normalizeSigToken(raw.outfitArchetype || raw.outfit_archetype || raw.archetype);
        const posture = normalizeSigToken(raw.posture);
        const location = normalizeSigToken(raw.location);
        if (!outfitArchetype && !posture && !location) return null;
        return { outfitArchetype, posture, location };
    }
    return null;
}

/* ---------------- Heuristic Prototype Dictionaries (Legacy Backfill) ---------------- */

const SCENE_LOCATION_PATTERNS = [
    ['classroom', /\b(classroom|schoolroom|lecture hall|homeroom|desk by the window)\b|教室|课室/i],
    ['balcony', /\b(balcony|veranda|terrace|railing overlooking)\b|阳台|露台/i],
    ['rooftop', /\b(rooftop|school roof|roof terrace)\b|天台|楼顶|屋顶/i],
    ['bedroom', /\b(bedroom|dorm room|bedside|on a bed|messy bed)\b|卧室|宿舍|床边/i],
    ['library', /\b(library|bookshelves|book stacks|reading room)\b|图书馆|书架/i],
    ['bookstore', /\b(bookstore|bookshop)\b|书店/i],
    ['cafe', /\b(cafe|coffee shop|coffeeshop|bakery|teahouse|tearoom|bistro)\b|咖啡馆|咖啡厅|茶室/i],
    ['train_station', /\b(train station|subway station|platform|railroad platform|inside a train|subway car)\b|车站|站台|电车|地铁/i],
    ['corridor', /\b(corridor|hallway|school hallway)\b|走廊|过道/i],
    ['alley', /\b(alley|alleyway|backstreet|back alley)\b|小巷|胡同|暗巷/i],
    ['street', /\b(street|sidewalk|crosswalk|downtown|city street|shopping street)\b|街道|街头|十字路口/i],
    ['beach', /\b(beach|seaside|shoreline|coast|ocean shore)\b|海滩|海边|沙滩/i],
    ['forest', /\b(forest|woods|woodland|bamboo grove)\b|森林|树林|竹林/i],
    ['park', /\b(park|park bench|fountain plaza|botanical garden)\b|公园/i],
    ['garden', /\b(garden|courtyard|greenhouse|flower field|flower garden)\b|花园|庭院|温室/i],
    ['shrine', /\b(shrine|torii|temple|pagoda)\b|神社|鸟居|寺庙/i],
    ['kitchen', /\b(kitchen|cooking counter|dining room)\b|厨房|餐厅/i],
    ['bathroom', /\b(bathroom|bathhouse|bathtub|shower room)\b|浴室|洗手间/i],
    ['onsen', /\b(onsen|hot spring|open-air bath)\b|温泉/i],
    ['pool', /\b(swimming pool|poolside)\b|泳池/i],
    ['office', /\b(office|study room|workspace|cubicle)\b|办公室|书房/i],
    ['bridge', /\b(bridge|overpass|footbridge)\b|大桥|天桥|桥上/i],
    ['church', /\b(church|cathedral|chapel)\b|教堂/i],
    ['bar', /\b(bar counter|tavern|pub|izakaya|lounge)\b|酒吧|居酒屋/i],
    ['stage', /\b(concert stage|spotlight stage|auditorium)\b|舞台/i],
    ['studio', /\b(art studio|photo studio|music room|atelier)\b|画室|摄影棚|音乐室/i],
    ['hospital', /\b(hospital|infirmary|clinic)\b|医院|医务室/i],
    ['convenience_store', /\b(convenience store|konbini)\b|便利店/i],
];

const OUTDOOR_HINT_RE = /\b(outdoor|outdoors|outside|sky|street|alley|beach|forest|park|garden|rooftop|bridge|shrine|balcony|terrace|courtyard|rain|snow|clouds|sunset|moonlight|cityscape)\b|户外|室外|街道|天台|海边|森林|公园|阳台/i;
const INDOOR_HINT_RE = /\b(indoor|indoors|inside|room|classroom|bedroom|library|cafe|kitchen|bathroom|office|corridor|hallway|church|studio|bar|bookstore|hospital|convenience store)\b|室内|房间|教室|卧室|图书馆|咖啡馆|厨房|办公室|走廊/i;

const ACTION_POSTURE_PATTERNS = [
    ['sitting', /\b(sitting|seated|perched|sitting on|sitting cross-legged|sitting at)\b|坐着|坐在|端坐/i],
    ['kneeling', /\b(kneeling|on knees|seiza|on one knee)\b|跪着|跪坐/i],
    ['lying', /\b(lying|lying down|reclining|sprawled|lying on|on back|on stomach)\b|躺着|卧姿|趴着/i],
    ['crouching', /\b(crouching|squatting|hunched)\b|蹲着|蹲下/i],
    ['leaning', /\b(leaning|leaning against|leaning forward|leaning on|resting elbows)\b|倚靠|靠着|斜倚|趴在/i],
    ['walking', /\b(walking|strolling|striding|stepping)\b|行走|散步|漫步/i],
    ['running', /\b(running|sprinting|dashing|jogging)\b|奔跑|跑步/i],
    ['jumping', /\b(jumping|leaping|mid-air|floating)\b|跳跃|腾空/i],
    ['turning_back', /\b(turning back|looking over shoulder|glancing back|turned around)\b|回眸|回头|转身/i],
    ['bending_over', /\b(bending over|stooping|bowing)\b|弯腰|俯身|鞠躬/i],
    ['hugging', /\b(hugging|embracing|holding tight|cuddling)\b|拥抱|抱着/i],
    ['stretching', /\b(stretching|arms raised|arms up)\b|伸懒腰|举手|伸展/i],
    ['standing', /\b(standing|upright|poised)\b|站立|站着/i],
];

const ACTION_INTERACTION_PATTERNS = [
    ['holding_book', /\b(holding a? ?book|reading a? ?book|open book|turning pages|reading)\b|看书|捧书|翻书/i],
    ['drinking', /\b(drinking|sipping|holding a? ?cup|holding a? ?mug|teacup|coffee cup)\b|喝茶|喝咖啡|端杯/i],
    ['holding_umbrella', /\b(holding an? ?umbrella|transparent umbrella|umbrella)\b|撑伞|打伞/i],
    ['using_phone', /\b(smartphone|cellphone|holding phone|texting|taking a selfie)\b|看手机|玩手机|自拍/i],
    ['fixing_hair', /\b(tucking hair|brushing hair|tying hair|hair behind ear|adjusting hair|touching hair)\b|撩发|扎头发|整理头发/i],
    ['resting_chin', /\b(resting chin|hand on chin|chin in hand|propping chin)\b|托腮|撑下巴/i],
    ['writing', /\b(writing|drawing|sketching|holding a? ?pen|brush)\b|写字|画画|执笔/i],
    ['leaning_railing', /\b(railing|handrail|balustrade|windowsill)\b|扶栏|倚栏|窗台/i],
    ['holding_flowers', /\b(bouquet|holding flowers|flower)\b|捧花|拿花/i],
    ['playing_instrument', /\b(guitar|violin|piano|flute|instrument)\b|弹琴|演奏/i],
    ['carrying_bag', /\b(school bag|handbag|backpack|tote bag|suitcase)\b|拎包|背包/i],
    ['adjusting_clothes', /\b(adjusting collar|lifting skirt|holding skirt|pulling tie|fixing ribbon)\b|提裙|整理衣领/i],
    ['eating', /\b(eating|ice cream|cake|pastry|chopsticks|fork|spoon)\b|吃东西|甜点/i],
    ['waving', /\b(waving|beckoning|reaching out|outstretched hand)\b|挥手|伸手/i],
];

const OUTFIT_ARCHETYPE_PATTERNS = [
    ['sailor_uniform', /\b(sailor uniform|serafuku|sailor collar|sailor dress|sailor bikini)\b|水手服/i],
    ['school_uniform', /\b(school uniform|blazer uniform|jk uniform|academy uniform)\b|校服|学院风|JK/i],
    ['maid_outfit', /\b(maid outfit|maid dress|maid uniform|apron dress|frilly apron)\b|女仆装/i],
    ['hanfu', /\b(hanfu|ruqun|mamianqun|aoqun|qixiong|traditional chinese dress)\b|汉服|马面裙|齐胸|襦裙/i],
    ['kimono', /\b(kimono|yukata|furisode|hakama|obi sash)\b|和服|浴衣|振袖|袴/i],
    ['cheongsam', /\b(cheongsam|qipao|china dress)\b|旗袍/i],
    ['lolita_dress', /\b(lolita|gothic lolita|sweet lolita|petticoat)\b|洛丽塔/i],
    ['evening_gown', /\b(evening gown|ball gown|cocktail dress|formal gown|banquet dress)\b|晚礼服|礼服裙/i],
    ['wedding_dress', /\b(wedding dress|bridal gown|bridal veil)\b|婚纱/i],
    ['sundress', /\b(sundress|summer dress|maxi dress|midi dress|floral dress|one-piece dress)\b|连衣裙|吊带裙|碎花裙/i],
    ['business_suit', /\b(business suit|office lady|pencil skirt|tailored suit|pantsuit|ol uniform)\b|西装|职业装|OL/i],
    ['swimsuit', /\b(swimsuit|bikini|one-piece swimsuit|school swimsuit|sukumizu)\b|泳装|比基尼|死库水/i],
    ['lingerie', /\b(lingerie|babydoll|negligee|corset|bra and panties|bodysuit)\b|内衣|睡裙|束身衣/i],
    ['pajamas', /\b(pajamas|pyjamas|nightgown|sleepwear|loungewear)\b|睡衣|家居服/i],
    ['sportswear', /\b(gym uniform|tracksuit|sportswear|athletic wear|tennis outfit|cheerleader)\b|运动服|体操服|网球服/i],
    ['hoodie_casual', /\b(hoodie|sweatshirt|oversized hoodie)\b|卫衣|连帽衫/i],
    ['sweater_casual', /\b(sweater|knitwear|cardigan|turtleneck)\b|毛衣|针织衫|开衫/i],
    ['denim_streetwear', /\b(denim jacket|jeans|hot pants|denim shorts|streetwear)\b|牛仔|热裤|街头/i],
    ['trench_coat', /\b(trench coat|overcoat|wool coat|pea coat)\b|风衣|大衣/i],
    ['fantasy_armor', /\b(armor|knight|breastplate|pauldron|cloak|cape)\b|铠甲|骑士装/i],
    ['witch_robe', /\b(witch|wizard|mage robe|sorceress|wizard hat)\b|魔女|法师袍/i],
    ['nurse_outfit', /\b(nurse uniform|nurse cap|medical coat|lab coat)\b|护士服|白大褂/i],
];

const OUTFIT_PIECE_PATTERNS = [
    ['blazer', /\b(blazer|suit jacket)\b/i],
    ['jacket', /\b(jacket|bomber|denim jacket|leather jacket)\b/i],
    ['coat', /\b(coat|trench coat|overcoat|cape|cloak)\b/i],
    ['cardigan', /\b(cardigan)\b/i],
    ['sweater', /\b(sweater|pullover|turtleneck|knit top)\b/i],
    ['hoodie', /\b(hoodie|sweatshirt)\b/i],
    ['blouse', /\b(blouse|dress shirt|button-up|collared shirt|shirt)\b/i],
    ['camisole', /\b(camisole|tank top|crop top|halter top|tube top)\b/i],
    ['tshirt', /\b(t-shirt|tee)\b/i],
    ['dress', /\b(dress|gown|one-piece|sundress|qipao|cheongsam|kimono|yukata|hanfu)\b/i],
    ['pleated_skirt', /\b(pleated skirt|plaid skirt)\b/i],
    ['skirt', /\b(skirt|miniskirt|pencil skirt|long skirt|midi skirt|maxi skirt)\b/i],
    ['shorts', /\b(shorts|hot pants|denim shorts)\b/i],
    ['pants', /\b(pants|trousers|jeans|slacks|leggings)\b/i],
    ['apron', /\b(apron)\b/i],
    ['swimsuit', /\b(swimsuit|bikini|sukumizu)\b/i],
    ['thighhighs', /\b(thighhighs|thigh-high|over-knee|knee-high|stockings|pantyhose|tights)\b/i],
    ['socks', /\b(socks|loose socks|ankle socks|calf socks)\b/i],
    ['boots', /\b(boots|ankle boots|combat boots|knee boots)\b/i],
    ['heels', /\b(heels|high heels|pumps|mary janes)\b/i],
    ['loafers', /\b(loafers|oxford shoes|leather shoes)\b/i],
    ['sneakers', /\b(sneakers|running shoes|canvas shoes)\b/i],
    ['sandals', /\b(sandals|geta|zori)\b/i],
];

function matchFirstPattern(text, patterns) {
    for (const [key, re] of patterns) {
        if (re.test(text)) return key;
    }
    return '';
}

function extractCharacterHairEyes(text) {
    const hairMatch = text.match(/\b((?:very\s+)?(?:long|short|medium|shoulder-length|waist-length|twin|braided|wavy|curly|straight)?\s*(?:black|white|silver|blonde|blond|brown|chestnut|red|crimson|pink|blue|purple|violet|green|gray|grey|golden|auburn|dark|light)?\s*(?:hair|twintails|ponytail|bob cut|braids?))\b/i);
    const eyeMatch = text.match(/\b((?:bright|deep|pale|dark|light|warm|cold|sharp|feline|almond)?\s*(?:blue|red|crimson|amber|gold|golden|green|emerald|brown|black|purple|violet|pink|silver|gray|grey|teal|cyan|heterochromia)\s*eyes?)\b/i);
    const buildMatch = text.match(/\b(petite|slender|tall|curvy|athletic|voluptuous|young woman|young girl|teenage girl|girl|woman|boy|young man|man)\b/i);
    return {
        ageBuild: normalizeSigToken(buildMatch ? buildMatch[1] : ''),
        hair: normalizeSigToken(hairMatch ? hairMatch[1] : ''),
        eyes: normalizeSigToken(eyeMatch ? eyeMatch[1] : ''),
    };
}

export function extractHeuristicDedupSig(type, item = {}) {
    const kind = normalizeDedupType(type);
    const existing = normalizeDedupSig(kind, item?.dedupSig);
    const text = [
        item?.prompt,
        item?.appearance,
        item?.outfit,
        item?.scene,
        item?.character,
        item?.name,
        item?.summary,
        item?.bio,
    ].filter(Boolean).join(', ');

    if (kind === 'scene') {
        const location = existing?.location || matchFirstPattern(text, SCENE_LOCATION_PATTERNS);
        let setting = existing?.setting || '';
        if (!setting) {
            if (OUTDOOR_HINT_RE.test(text) && INDOOR_HINT_RE.test(text)) setting = 'semi_outdoor';
            else if (OUTDOOR_HINT_RE.test(text)) setting = 'outdoor';
            else if (INDOOR_HINT_RE.test(text)) setting = 'indoor';
        }
        return (location || setting) ? { location, setting } : null;
    }
    if (kind === 'action') {
        const posture = existing?.posture || matchFirstPattern(text, ACTION_POSTURE_PATTERNS);
        const interaction = existing?.interaction || matchFirstPattern(text, ACTION_INTERACTION_PATTERNS);
        return (posture || interaction) ? { posture, interaction } : null;
    }
    if (kind === 'outfit' || kind === 'outfitCombo') {
        const archetype = existing?.archetype || matchFirstPattern(text, OUTFIT_ARCHETYPE_PATTERNS);
        const pieces = existing?.pieces?.length
            ? existing.pieces
            : OUTFIT_PIECE_PATTERNS.filter(([, re]) => re.test(text)).map(([k]) => k).slice(0, 8);
        return (archetype || pieces.length) ? { archetype, pieces } : null;
    }
    if (kind === 'character') {
        const h = extractCharacterHairEyes(text);
        const ageBuild = existing?.ageBuild || h.ageBuild;
        const hair = existing?.hair || h.hair;
        const eyes = existing?.eyes || h.eyes;
        return (ageBuild || hair || eyes) ? { ageBuild, hair, eyes } : null;
    }
    if (kind === 'fullCombo') {
        const outfitText = String(item?.outfit || text);
        const sceneText = String(item?.scene || text);
        const outfitArchetype = existing?.outfitArchetype || matchFirstPattern(outfitText, OUTFIT_ARCHETYPE_PATTERNS);
        const posture = existing?.posture || matchFirstPattern(sceneText, ACTION_POSTURE_PATTERNS);
        const location = existing?.location || matchFirstPattern(sceneText, SCENE_LOCATION_PATTERNS);
        return (outfitArchetype || posture || location) ? { outfitArchetype, posture, location } : null;
    }
    return existing;
}

/* ---------------- Per-Category Surface-Modifier Strip Dictionaries ---------------- */

const GENERAL_STOPWORDS = new Set([
    'a', 'an', 'the', 'of', 'in', 'on', 'at', 'by', 'to', 'for', 'with', 'and', 'or', 'from', 'into', 'onto',
    'over', 'under', 'near', 'around', 'through', 'against', 'between', 'wearing', 'dressed', 'featuring',
    'styled', 'paired', 'matching', 'detailed', 'intricate', 'elegant', 'beautiful', 'cute', 'lovely',
    'soft', 'gentle', 'subtle', 'delicate', 'classic', 'modern', 'style', 'look', 'vibe', 'aesthetic',
    '1girl', '1boy', 'solo', 'girl', 'woman', 'boy', 'man', 'masterpiece', 'best', 'quality', 'highres',
    'absurdres', 'very', 'slightly', 'lightly', 'gently', 'softly', 'quietly', 'calmly', 'her', 'his', 'she', 'he',
]);

const SCENE_SURFACE_WORDS = new Set([
    'rain', 'rainy', 'raining', 'drizzle', 'downpour', 'storm', 'stormy', 'thunder', 'lightning',
    'snow', 'snowy', 'snowing', 'snowfall', 'blizzard', 'frost', 'fog', 'foggy', 'mist', 'misty', 'haze', 'hazy',
    'cloud', 'clouds', 'cloudy', 'overcast', 'sunny', 'clear', 'wind', 'windy', 'breeze', 'breezy', 'gust',
    'sunset', 'dusk', 'dawn', 'sunrise', 'morning', 'noon', 'midday', 'afternoon', 'evening', 'night', 'nighttime',
    'midnight', 'twilight', 'daytime', 'daylight', 'golden', 'hour', 'blue', 'spring', 'summer', 'autumn', 'fall', 'winter',
    'sunlight', 'sunbeam', 'sunbeams', 'rays', 'moonlight', 'starlight', 'backlight', 'backlit', 'rim', 'light',
    'lighting', 'lights', 'glow', 'glowing', 'warm', 'cool', 'cold', 'amber', 'orange', 'crimson', 'violet',
    'neon', 'shadow', 'shadows', 'dappled', 'volumetric', 'tyndall', 'cinematic', 'dramatic', 'atmospheric',
    'ambient', 'dim', 'dimly', 'bright', 'brightly', 'dark', 'darkness', 'flare', 'lens', 'contrast', 'tone', 'tones',
    'hues', 'palette', 'pastel', 'vivid', 'muted', 'moody', 'cozy', 'serene', 'melancholic', 'nostalgic', 'dreamy',
    'petal', 'petals', 'cherry', 'blossom', 'blossoms', 'sakura', 'dust', 'motes', 'sparkle', 'sparkles',
    'bokeh', 'raindrop', 'raindrops', 'droplets', 'puddle', 'puddles', 'wet', 'damp', 'reflection', 'reflections',
    'steam', 'vapor', 'particles', 'leaf', 'leaves', 'fallen', 'floating', 'drifting', 'falling', 'shimmering',
]);

const ACTION_SURFACE_WORDS = new Set([
    'smile', 'smiling', 'grin', 'grinning', 'smirk', 'smirking', 'laugh', 'laughing', 'giggle', 'chuckle',
    'blush', 'blushing', 'flushed', 'shy', 'bashful', 'embarrassed', 'timid', 'nervous', 'anxious',
    'angry', 'frown', 'frowning', 'glare', 'glaring', 'pout', 'pouting', 'annoyed', 'serious', 'stern',
    'sad', 'crying', 'tears', 'teary', 'weeping', 'sobbing', 'melancholy', 'lonely', 'pensive', 'wistful',
    'surprised', 'shocked', 'wide-eyed', 'confused', 'curious', 'playful', 'teasing', 'seductive', 'alluring',
    'calm', 'serene', 'peaceful', 'relaxed', 'content', 'happy', 'joyful', 'cheerful', 'gentle', 'tender',
    'expression', 'expressionless', 'stoic', 'aloof', 'confident', 'proud', 'smug', 'sleepy', 'drowsy', 'tired',
    'looking', 'viewer', 'away', 'side', 'glance', 'glancing', 'gaze', 'gazing', 'stare', 'staring',
    'eye', 'eyes', 'contact', 'wink', 'winking', 'closed', 'half-closed', 'narrowed', 'parted', 'lips', 'mouth', 'open',
    'close-up', 'closeup', 'close', 'medium', 'shot', 'full', 'body', 'upper', 'cowboy', 'portrait', 'wide',
    'long', 'angle', 'low', 'high', 'dutch', 'above', 'below', 'behind', 'front', 'profile', 'three-quarter',
    'cinematic', 'framing', 'composition', 'focus', 'depth', 'field', 'dof', 'bokeh', 'camera', 'perspective', 'view',
    'sweat', 'sweating', 'sweaty', 'sweatdrop', 'panting', 'breath', 'breathing', 'wet', 'damp', 'trembling', 'shivering',
]);

const OUTFIT_SURFACE_WORDS = new Set([
    'white', 'black', 'red', 'blue', 'navy', 'sky', 'royal', 'cobalt', 'indigo', 'pink', 'rose', 'blush',
    'crimson', 'scarlet', 'burgundy', 'maroon', 'wine', 'pastel', 'ivory', 'cream', 'off-white', 'beige', 'tan',
    'camel', 'khaki', 'brown', 'chocolate', 'coffee', 'gray', 'grey', 'charcoal', 'silver', 'gold', 'golden',
    'green', 'emerald', 'mint', 'sage', 'olive', 'forest', 'teal', 'cyan', 'turquoise', 'purple', 'violet',
    'lavender', 'lilac', 'plum', 'yellow', 'mustard', 'lemon', 'orange', 'peach', 'coral', 'apricot',
    'dark', 'light', 'pale', 'deep', 'bright', 'soft', 'muted', 'rich', 'vivid', 'faded', 'washed', 'monochrome',
    'plaid', 'tartan', 'striped', 'stripes', 'checkered', 'gingham', 'floral', 'flower', 'polka', 'dot', 'dots',
    'argyle', 'houndstooth', 'printed', 'print', 'embroidered', 'embroidery', 'patterned', 'pattern', 'solid', 'plain',
    'silk', 'silky', 'satin', 'cotton', 'linen', 'wool', 'woolen', 'cashmere', 'velvet', 'velvety', 'suede',
    'leather', 'faux', 'denim', 'chiffon', 'organza', 'tulle', 'mesh', 'lace', 'lacy', 'knitted', 'knit',
    'ribbed', 'sheer', 'translucent', 'transparent', 'semi-transparent', 'glossy', 'matte', 'shiny', 'plush', 'fluffy',
    'ribbon', 'ribbons', 'bow', 'bows', 'choker', 'necklace', 'pendant', 'earrings', 'earring', 'bracelet',
    'bangle', 'ring', 'rings', 'hairpin', 'brooch', 'pin', 'badge', 'trim', 'trimmed', 'frill', 'frills',
    'frilly', 'ruffle', 'ruffles', 'ruffled', 'button', 'buttons', 'zipper', 'buckle', 'studs', 'studded',
    'belt', 'sash', 'chain', 'chains', 'pearl', 'pearls', 'crystal', 'gem', 'metal', 'metallic',
]);

const CHARACTER_SURFACE_WORDS = new Set([
    'smile', 'smiling', 'blush', 'blushing', 'shy', 'gentle', 'cool', 'aloof', 'cheerful', 'confident',
    'playful', 'serene', 'melancholy', 'tsundere', 'energetic', 'mysterious', 'charming', 'sweet', 'warm',
    'calm', 'serious', 'expression', 'looking', 'viewer', 'gaze', 'wink', 'pout', 'smirk',
    'makeup', 'lipstick', 'gloss', 'glossy', 'eyeshadow', 'eyeliner', 'mascara', 'rouge', 'cosmetics',
    'earrings', 'earring', 'necklace', 'choker', 'hairpin', 'ribbon', 'bow', 'glasses', 'spectacles',
    'hat', 'beret', 'headband', 'hairband', 'tiara', 'crown', 'veil', 'jewelry', 'accessories',
]);

const COMMON_BASE_TOKENS = new Set([
    'skirt', 'pleated', 'window', 'windows', 'blush', 'sunlight', 'smile', 'stockings', 'thighhighs', 'thigh',
    'socks', 'white', 'black', 'hair', 'eyes', 'light', 'shadow', 'shadows', 'clouds', 'sky', 'wind',
    'ribbon', 'bow', 'collar', 'sleeves', 'shirt', 'blouse', 'dress', 'jacket', 'shoes', 'boots',
    'desk', 'chair', 'table', 'bench', 'railing', 'wall', 'floor', 'door', 'curtain', 'curtains',
    'hand', 'hands', 'fingers', 'head', 'shoulder', 'shoulders', 'back', 'side', 'front', 'standing', 'sitting',
]);

function tokenizeEnglishWords(text) {
    return String(text || '')
        .toLowerCase()
        .replace(/[()[\]{}<>:;'"!?/\\|,.+~*]+/g, ' ')
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2 && !/^\d+(\.\d+)?$/.test(w));
}

export function stripCategorySurfaceTokens(type, text, switches = DEFAULT_DEDUP_SWITCHES) {
    const kind = normalizeDedupType(type);
    const sw = normalizeDedupSwitches(switches);
    const rawTokens = tokenizeEnglishWords(text);
    const dropSet = new Set(GENERAL_STOPWORDS);
    if (kind === 'scene' && sw.sceneWeatherTime) {
        for (const w of SCENE_SURFACE_WORDS) dropSet.add(w);
    } else if (kind === 'action' && sw.actionExprFraming) {
        for (const w of ACTION_SURFACE_WORDS) dropSet.add(w);
    } else if ((kind === 'outfit' || kind === 'outfitCombo') && sw.outfitColorMaterial) {
        for (const w of OUTFIT_SURFACE_WORDS) dropSet.add(w);
    } else if (kind === 'character' && sw.characterExprMakeup) {
        for (const w of CHARACTER_SURFACE_WORDS) dropSet.add(w);
    } else if (kind === 'fullCombo') {
        if (sw.sceneWeatherTime) for (const w of SCENE_SURFACE_WORDS) dropSet.add(w);
        if (sw.actionExprFraming) for (const w of ACTION_SURFACE_WORDS) dropSet.add(w);
        if (sw.outfitColorMaterial) for (const w of OUTFIT_SURFACE_WORDS) dropSet.add(w);
    }
    const out = new Set();
    for (const tok of rawTokens) {
        if (dropSet.has(tok)) continue;
        if (tok.includes('-')) {
            const parts = tok.split('-').filter(Boolean);
            if (parts.length && parts.every((p) => dropSet.has(p))) continue;
        }
        out.add(tok);
    }
    return out;
}

export function computeStrippedContainment(setA, setB) {
    if (!setA?.size || !setB?.size) return { containment: 0, shared: [], minSize: 0 };
    const shared = [];
    for (const tok of setA) {
        if (setB.has(tok)) shared.push(tok);
    }
    const minSize = Math.min(setA.size, setB.size);
    return {
        containment: minSize > 0 ? shared.length / minSize : 0,
        shared,
        minSize,
    };
}

function surfaceOverlapRatio(textA, textB, surfaceSet) {
    const a = new Set(tokenizeEnglishWords(textA).filter((w) => surfaceSet.has(w)));
    const b = new Set(tokenizeEnglishWords(textB).filter((w) => surfaceSet.has(w)));
    if (!a.size || !b.size) return 0;
    let inter = 0;
    for (const w of a) if (b.has(w)) inter++;
    return inter / Math.max(a.size, b.size);
}

function itemTextForType(type, item) {
    const kind = normalizeDedupType(type);
    if (kind === 'character') return String(item?.appearance || item?.prompt || '');
    if (kind === 'fullCombo') return [item?.outfit, item?.scene].filter(Boolean).join(', ');
    return String(item?.prompt || item?.outfit || item?.scene || '');
}

const SIG_LABEL_ZH = {
    classroom: '教室/classroom',
    balcony: '阳台/balcony',
    rooftop: '天台/rooftop',
    bedroom: '卧室/bedroom',
    library: '图书馆/library',
    bookstore: '书店/bookstore',
    cafe: '咖啡馆/cafe',
    train_station: '车站/train_station',
    corridor: '走廊/corridor',
    alley: '小巷/alley',
    street: '街道/street',
    beach: '海滩/beach',
    forest: '森林/forest',
    park: '公园/park',
    garden: '花园/garden',
    shrine: '神社/shrine',
    kitchen: '厨房/kitchen',
    bathroom: '浴室/bathroom',
    onsen: '温泉/onsen',
    pool: '泳池/pool',
    office: '办公室/office',
    bridge: '桥上/bridge',
    church: '教堂/church',
    bar: '酒吧/bar',
    stage: '舞台/stage',
    studio: '画室/studio',
    sitting: '坐姿/sitting',
    standing: '站姿/standing',
    kneeling: '跪姿/kneeling',
    lying: '卧姿/lying',
    crouching: '蹲姿/crouching',
    leaning: '倚靠/leaning',
    walking: '行走/walking',
    running: '奔跑/running',
    jumping: '跳跃/jumping',
    turning_back: '回眸/turning_back',
    bending_over: '俯身/bending_over',
    hugging: '拥抱/hugging',
    sailor_uniform: '水手服/sailor_uniform',
    school_uniform: '校服/school_uniform',
    maid_outfit: '女仆装/maid_outfit',
    hanfu: '汉服/hanfu',
    kimono: '和服/kimono',
    cheongsam: '旗袍/cheongsam',
    lolita_dress: '洛丽塔/lolita_dress',
    evening_gown: '礼服裙/evening_gown',
    sundress: '连衣裙/sundress',
    business_suit: '西装职业装/business_suit',
    swimsuit: '泳装/swimsuit',
    lingerie: '内衣睡裙/lingerie',
    pajamas: '睡衣/pajamas',
    sportswear: '运动服/sportswear',
    hoodie_casual: '卫衣休闲/hoodie_casual',
    sweater_casual: '针织毛衣/sweater_casual',
    denim_streetwear: '牛仔街头/denim_streetwear',
    trench_coat: '风衣大衣/trench_coat',
};

function labelSig(token) {
    const t = normalizeSigToken(token);
    return SIG_LABEL_ZH[t] || t;
}

function compareDedupSigs(kind, sigA, sigB, textA, textB, switches) {
    if (!sigA || !sigB) return { matched: false, differs: false, reason: '', score: 0 };

    if (kind === 'scene') {
        if (sigA.location && sigB.location) {
            if (sigA.location === sigB.location) {
                if (!switches.sceneWeatherTime) {
                    const surf = surfaceOverlapRatio(textA, textB, SCENE_SURFACE_WORDS);
                    if (surf < 0.6) return { matched: false, differs: false, reason: '', score: 0.4 };
                }
                return {
                    matched: true,
                    differs: false,
                    reason: `疑似场景换皮：同为「${labelSig(sigA.location)}」，仅更换了天气、时段或光影`,
                    score: 0.94,
                };
            }
            return { matched: false, differs: true, reason: '', score: 0 };
        }
        return { matched: false, differs: false, reason: '', score: 0 };
    }

    if (kind === 'action') {
        if (sigA.posture && sigB.posture) {
            if (sigA.posture === sigB.posture) {
                const sameInteraction = !sigA.interaction || !sigB.interaction || sigA.interaction === sigB.interaction;
                if (!switches.actionExprFraming) {
                    const surf = surfaceOverlapRatio(textA, textB, ACTION_SURFACE_WORDS);
                    if (!sameInteraction || surf < 0.6) return { matched: false, differs: false, reason: '', score: 0.4 };
                }
                if (sameInteraction) {
                    const extra = sigA.interaction && sigB.interaction && sigA.interaction === sigB.interaction
                        ? ` + ${labelSig(sigA.interaction)}`
                        : '';
                    return {
                        matched: true,
                        differs: false,
                        reason: `疑似动作换皮：同为「${labelSig(sigA.posture)}${extra}」，仅更换了表情、视线或景别`,
                        score: 0.93,
                    };
                }
            } else {
                return { matched: false, differs: true, reason: '', score: 0 };
            }
        }
        return { matched: false, differs: false, reason: '', score: 0 };
    }

    if (kind === 'outfit' || kind === 'outfitCombo') {
        const sameArch = Boolean(sigA.archetype && sigB.archetype && sigA.archetype === sigB.archetype);
        const diffArch = Boolean(sigA.archetype && sigB.archetype && sigA.archetype !== sigB.archetype);
        let pieceOverlap = 0;
        let commonPieces = 0;
        const bothHavePieces = Boolean(sigA.pieces?.length && sigB.pieces?.length);
        if (bothHavePieces) {
            const setB = new Set(sigB.pieces);
            commonPieces = sigA.pieces.filter((p) => setB.has(p)).length;
            pieceOverlap = commonPieces / Math.min(sigA.pieces.length, sigB.pieces.length);
        }
        if (sameArch && bothHavePieces && commonPieces === 0) {
            const tokA = stripCategorySurfaceTokens(kind, textA, switches);
            const tokB = stripCategorySurfaceTokens(kind, textB, switches);
            const { containment } = computeStrippedContainment(tokA, tokB);
            if (containment < 0.35) {
                return { matched: false, differs: false, reason: '', score: 0 };
            }
        }
        if (sameArch || (pieceOverlap >= 0.75 && !diffArch && Math.min(sigA.pieces?.length || 0, sigB.pieces?.length || 0) >= 2)) {
            if (!switches.outfitColorMaterial) {
                const surf = surfaceOverlapRatio(textA, textB, OUTFIT_SURFACE_WORDS);
                if (surf < 0.6) return { matched: false, differs: false, reason: '', score: 0.4 };
            }
            const label = sameArch ? labelSig(sigA.archetype) : sigA.pieces.slice(0, 2).join('+');
            return {
                matched: true,
                differs: false,
                reason: `疑似服装换皮：同为「${label}」版型结构，仅更换了颜色、材质或配饰`,
                score: sameArch ? 0.93 : 0.86,
            };
        }
        if (diffArch) return { matched: false, differs: true, reason: '', score: 0 };
        return { matched: false, differs: false, reason: '', score: 0 };
    }

    if (kind === 'character') {
        const hairMatch = Boolean(sigA.hair && sigB.hair && sigA.hair === sigB.hair);
        const eyeMatch = Boolean(sigA.eyes && sigB.eyes && sigA.eyes === sigB.eyes);
        const buildMatch = !sigA.ageBuild || !sigB.ageBuild || sigA.ageBuild === sigB.ageBuild;
        if (hairMatch && eyeMatch && buildMatch) {
            if (!switches.characterExprMakeup) {
                const surf = surfaceOverlapRatio(textA, textB, CHARACTER_SURFACE_WORDS);
                if (surf < 0.6) return { matched: false, differs: false, reason: '', score: 0.4 };
            }
            return {
                matched: true,
                differs: false,
                reason: `疑似人物换皮：同为「${sigA.hair} + ${sigA.eyes}」，仅更换了表情或妆容`,
                score: 0.92,
            };
        }
        if ((sigA.hair && sigB.hair && sigA.hair !== sigB.hair) || (sigA.eyes && sigB.eyes && sigA.eyes !== sigB.eyes)) {
            return { matched: false, differs: true, reason: '', score: 0 };
        }
        return { matched: false, differs: false, reason: '', score: 0 };
    }

    if (kind === 'fullCombo') {
        let hits = 0;
        let compared = 0;
        const matchedParts = [];
        for (const [field, zh] of [['outfitArchetype', '服装'], ['posture', '动作'], ['location', '场景']]) {
            if (sigA[field] && sigB[field]) {
                compared++;
                if (sigA[field] === sigB[field]) {
                    hits++;
                    matchedParts.push(`${zh}:${labelSig(sigA[field])}`);
                }
            }
        }
        if (hits >= 2) {
            return {
                matched: true,
                differs: false,
                reason: `疑似完整搭配三换一：${matchedParts.join('、')} 高度雷同`,
                score: 0.9,
            };
        }
        if (compared >= 2 && hits === 0) return { matched: false, differs: true, reason: '', score: 0 };
        return { matched: false, differs: false, reason: '', score: 0 };
    }

    return { matched: false, differs: false, reason: '', score: 0 };
}

function hasDifferentOutfitCategory(a, b) {
    const ca = String(a?.category || '').trim().toLowerCase();
    const cb = String(b?.category || '').trim().toLowerCase();
    return Boolean(ca && cb && ca !== 'other' && cb !== 'other' && ca !== cb);
}

function hasDisjointOutfitPieces(sigA, sigB) {
    const pa = Array.isArray(sigA?.pieces) ? sigA.pieces : [];
    const pb = Array.isArray(sigB?.pieces) ? sigB.pieces : [];
    if (!pa.length || !pb.length) return false;
    const setB = new Set(pb);
    return !pa.some((p) => setB.has(p));
}

export function evaluatePresetDuplicate(type, candidate, existingList = [], { switches = DEFAULT_DEDUP_SWITCHES, existingById = null, dedupConfig = null } = {}) {
    const kind = normalizeDedupType(type);
    const sw = normalizeDedupSwitches(switches);
    const cfg = dedupConfig && typeof dedupConfig === 'object' ? dedupConfig : {};
    const strictPartIsolation = cfg.strictOutfitPartIsolation !== false;
    const verifyAiDupHit = cfg.verifyAiDupHit !== false;
    const tokenThreshold = Number.isFinite(Number(cfg.threshold))
        ? Math.max(0.5, Math.min(0.9, Number(cfg.threshold)))
        : 0.72;
    const customBase = new Set(Array.isArray(cfg.customBaseTokens) ? cfg.customBaseTokens.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean) : []);
    const isCommonBase = (w) => COMMON_BASE_TOKENS.has(w) || customBase.has(w);

    const list = Array.isArray(existingList) ? existingList : (existingList ? [existingList] : []);
    const candText = itemTextForType(kind, candidate);
    const candSig = extractHeuristicDedupSig(kind, candidate);
    const candTokens = stripCategorySurfaceTokens(kind, candText, sw);
    const formatRedReason = (msg) => (String(msg || '').startsWith('🔴') ? String(msg) : `🔴 ${msg}`);

    const reportedId = String(candidate?.closestExistingId || '').trim();
    if (reportedId) {
        const hitItem = existingById?.get?.(reportedId)
            || list.find((x) => x && String(x.id || '') === reportedId);
        if (hitItem) {
            const partBlocked = strictPartIsolation && kind === 'outfit' && hasDifferentOutfitCategory(candidate, hitItem);
            if (!partBlocked) {
                const hitText = itemTextForType(kind, hitItem);
                const hitSig = extractHeuristicDedupSig(kind, hitItem);
                const sigCheck = compareDedupSigs(kind, candSig, hitSig, candText, hitText, sw);
                const relaxedOut = sigCheck.score === 0.4 && !sigCheck.matched;
                let aiVetoed = false;
                if (verifyAiDupHit) {
                    const hitTokens = stripCategorySurfaceTokens(kind, hitText, sw);
                    const { containment } = computeStrippedContainment(candTokens, hitTokens);
                    if ((kind === 'outfit' || kind === 'outfitCombo') && hasDisjointOutfitPieces(candSig, hitSig) && containment < 0.35) {
                        aiVetoed = true;
                    } else if (!sigCheck.matched && sigCheck.differs && containment < 0.35) {
                        aiVetoed = true;
                    }
                }
                if (!relaxedOut && !aiVetoed) {
                    const score = Math.max(0.88, sigCheck.score || 0.88);
                    const dupName = hitItem.name || reportedId;
                    return {
                        isDup: true,
                        isDuplicate: true,
                        level: 'red',
                        reason: formatRedReason(sigCheck.reason || `AI 判定与现有「${dupName}」核心结构雷同`),
                        dupName,
                        matchedName: dupName,
                        dupScore: score,
                        score,
                        matchedId: reportedId,
                        matchedSig: hitSig || candSig,
                        sig: candSig,
                    };
                }
            }
        }
    }

    let bestDup = null;
    for (const ex of list) {
        if (!ex) continue;
        if (strictPartIsolation && kind === 'outfit' && hasDifferentOutfitCategory(candidate, ex)) {
            continue;
        }
        const exText = itemTextForType(kind, ex);
        const exSig = extractHeuristicDedupSig(kind, ex);
        const exName = ex.name || ex.id || '已有预设';

        const sigCmp = compareDedupSigs(kind, candSig, exSig, candText, exText, sw);
        if (sigCmp.matched) {
            if (!bestDup || sigCmp.score > bestDup.dupScore) {
                bestDup = {
                    isDup: true,
                    isDuplicate: true,
                    level: 'red',
                    reason: formatRedReason(sigCmp.reason),
                    dupName: exName,
                    matchedName: exName,
                    dupScore: sigCmp.score,
                    score: sigCmp.score,
                    matchedId: ex.id || '',
                    matchedSig: exSig || candSig,
                    sig: candSig,
                };
            }
            continue;
        }

        const exTokens = stripCategorySurfaceTokens(kind, exText, sw);
        const { containment, shared, minSize } = computeStrippedContainment(candTokens, exTokens);

        if (sigCmp.differs && containment < 0.5) {
            continue;
        }
        if (shared.length <= 2 && shared.every((w) => isCommonBase(w)) && containment < tokenThreshold) {
            continue;
        }

        const tokenHit = containment >= tokenThreshold && (shared.length >= 2 || (minSize === 1 && shared.length === 1));
        if (tokenHit) {
            const surfaceMap = {
                scene: sw.sceneWeatherTime ? null : SCENE_SURFACE_WORDS,
                action: sw.actionExprFraming ? null : ACTION_SURFACE_WORDS,
                outfit: sw.outfitColorMaterial ? null : OUTFIT_SURFACE_WORDS,
                outfitCombo: sw.outfitColorMaterial ? null : OUTFIT_SURFACE_WORDS,
                character: sw.characterExprMakeup ? null : CHARACTER_SURFACE_WORDS,
            };
            const relaxedSurface = surfaceMap[kind];
            if (relaxedSurface) {
                const surf = surfaceOverlapRatio(candText, exText, relaxedSurface);
                if (surf < 0.5) continue;
            }
            const catHint = kind === 'scene'
                ? '疑似场景换皮'
                : kind === 'action'
                    ? '疑似动作换皮'
                    : (kind === 'outfit' || kind === 'outfitCombo')
                        ? '疑似服装换皮'
                        : kind === 'character'
                            ? '疑似人物换皮'
                            : '疑似完整搭配雷同';
            const reason = formatRedReason(`${catHint}：核心骨架词与「${exName}」高度重合（${shared.slice(0, 3).join(' / ')}）`);
            const score = Number(containment.toFixed(2));
            if (!bestDup || score > bestDup.dupScore) {
                bestDup = {
                    isDup: true,
                    isDuplicate: true,
                    level: 'red',
                    reason,
                    dupName: exName,
                    matchedName: exName,
                    dupScore: score,
                    score,
                    matchedId: ex.id || '',
                    matchedSig: exSig || candSig,
                    sig: candSig,
                };
            }
        }
    }

    if (bestDup) return bestDup;
    return {
        isDup: false,
        isDuplicate: false,
        level: 'green',
        reason: '全新结构',
        dupName: '',
        matchedName: '',
        dupScore: 0,
        score: 0,
        matchedId: '',
        matchedSig: null,
        sig: candSig,
    };
}

export function formatDedupSigCompact(sig) {
    if (!sig || typeof sig !== 'object') return '';
    const parts = [];
    for (const [k, v] of Object.entries(sig)) {
        if (Array.isArray(v)) {
            if (v.length) parts.push(`${k}=[${v.slice(0, 4).join(',')}]`);
        } else if (v) {
            parts.push(`${k}=${v}`);
        }
    }
    return parts.join('; ');
}

/* ---------------- Tag Usage Ledger (Soft Weight + Pair Co-occurrence + Scanned Track) ---------------- */

/** Normalizes a tag object / string into the canonical lowercase ledger key. */
export function tagLedgerKey(raw) {
    const src = raw && typeof raw === 'object' ? (raw.en || raw.tag || raw.key || '') : raw;
    return String(src || '').trim().toLowerCase().replace(/\s+/g, '_');
}

export const TAG_LEDGER_SCANNED_LIMIT = 30000;

export function normalizeTagUsageLedger(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const counts = {};
    const rawCounts = src.counts && typeof src.counts === 'object'
        ? src.counts
        : (src.tagCounts && typeof src.tagCounts === 'object' ? src.tagCounts : null);
    if (rawCounts) {
        for (const [k, v] of Object.entries(rawCounts)) {
            const key = String(k || '').trim().toLowerCase();
            const n = Number(v);
            if (key && Number.isFinite(n) && n > 0) counts[key] = Math.round(n);
        }
    }
    const pairs = {};
    const rawPairs = src.pairs && typeof src.pairs === 'object'
        ? src.pairs
        : (src.tagPairHistory && typeof src.tagPairHistory === 'object' ? src.tagPairHistory : null);
    if (rawPairs) {
        for (const [k, v] of Object.entries(rawPairs)) {
            const key = String(k || '').trim().toLowerCase();
            const n = Number(v);
            if (key && key.includes('|') && Number.isFinite(n) && n > 0) pairs[key] = Math.round(n);
        }
    }
    const scanned = {};
    if (src.scanned && typeof src.scanned === 'object') {
        for (const [k, v] of Object.entries(src.scanned)) {
            const key = tagLedgerKey(k);
            const t = Number(v);
            if (key && Number.isFinite(t) && t > 0) scanned[key] = Math.round(t);
        }
    }
    let finalScanned = scanned;
    const scannedEntries = Object.entries(scanned);
    if (scannedEntries.length > TAG_LEDGER_SCANNED_LIMIT) {
        scannedEntries.sort((a, b) => b[1] - a[1]);
        finalScanned = Object.fromEntries(scannedEntries.slice(0, TAG_LEDGER_SCANNED_LIMIT));
    }
    return {
        counts,
        pairs,
        scanned: finalScanned,
        updatedAt: Number(src.updatedAt) || 0,
    };
}

/** True when the tag has been scanned/extracted before (present in ledger.scanned). */
export function isTagScanned(ledger, tag) {
    if (!ledger || typeof ledger !== 'object') return false;
    const key = tagLedgerKey(tag);
    if (!key) return false;
    if (ledger.scanned && typeof ledger.scanned === 'object') {
        const direct = ledger.scanned[key];
        if (direct !== undefined) return Number(direct) > 0;
        // Fast path: if ledger already has canonical keys, avoid O(M) re-normalization
        return false;
    }
    const norm = normalizeTagUsageLedger(ledger);
    return Boolean(norm.scanned[key] > 0);
}

/** Marks the given tags (objects or strings) as scanned at `now` (default Date.now()). */
export function recordScannedTags(ledger, tags = [], now = Date.now()) {
    const next = normalizeTagUsageLedger(ledger);
    const stamp = Number.isFinite(Number(now)) && Number(now) > 0 ? Math.round(Number(now)) : Date.now();
    for (const raw of tags || []) {
        const key = tagLedgerKey(raw);
        if (!key) continue;
        next.scanned[key] = stamp;
    }
    const entries = Object.entries(next.scanned);
    if (entries.length > TAG_LEDGER_SCANNED_LIMIT) {
        entries.sort((a, b) => b[1] - a[1]);
        next.scanned = Object.fromEntries(entries.slice(0, TAG_LEDGER_SCANNED_LIMIT));
    }
    next.updatedAt = stamp;
    return next;
}

/** Clears scanned marks: pass null/undefined to reset all, or a list of tag keys/objects for a subset. */
export function clearScannedTags(ledger, tagKeysOrNull = null) {
    const next = normalizeTagUsageLedger(ledger);
    if (tagKeysOrNull === null || tagKeysOrNull === undefined) {
        next.scanned = {};
        next.updatedAt = Date.now();
        return next;
    }
    const keys = Array.isArray(tagKeysOrNull) || tagKeysOrNull instanceof Set ? [...tagKeysOrNull] : [tagKeysOrNull];
    for (const raw of keys) {
        const key = tagLedgerKey(raw);
        if (key) delete next.scanned[key];
    }
    next.updatedAt = Date.now();
    return next;
}

export function computeTagSoftWeight(count = 0, decay = 0.6) {
    const c = Math.max(0, Number(count) || 0);
    const rawK = Number(decay);
    const k = Number.isFinite(rawK) ? Math.max(0.1, Math.min(2.0, rawK)) : 0.6;
    return 1 / (1 + c * k);
}

/**
 * Weighted tag sampler. Accepts both call styles:
 *   sampleTagsSoftWeighted(tags, count, ledger, { avoidOverused, rng, softWeightDecay })
 *   sampleTagsSoftWeighted(tags, count, { ledger, avoidOverused, rng, softWeightDecay })
 */
export function sampleTagsSoftWeighted(tags = [], count = 12, ledgerOrOptions = null, maybeOptions = {}) {
    let ledger = ledgerOrOptions;
    let options = maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
    if (ledgerOrOptions && typeof ledgerOrOptions === 'object' && !Array.isArray(ledgerOrOptions)) {
        const looksLikeLedger = Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'counts')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'pairs')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'scanned')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'tagCounts')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'tagPairHistory');
        const hasOptionKeys = Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'ledger')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'avoidOverused')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'rng')
            || Object.prototype.hasOwnProperty.call(ledgerOrOptions, 'softWeightDecay');
        if (!looksLikeLedger && hasOptionKeys) {
            options = ledgerOrOptions;
            ledger = ledgerOrOptions.ledger || null;
        }
    }
    const { avoidOverused = true, rng = Math.random, softWeightDecay = 0.6 } = options || {};
    const pool = [...(tags || [])];
    const target = Math.max(0, Math.min(Number(count) || 0, pool.length));
    if (!target) return [];
    const normLedger = normalizeTagUsageLedger(ledger);
    const chosen = [];
    const remaining = pool.map((t) => {
        const key = tagLedgerKey(t);
        const used = normLedger.counts[key] || 0;
        return {
            tag: t,
            weight: avoidOverused ? computeTagSoftWeight(used, softWeightDecay) : 1,
        };
    });
    for (let i = 0; i < target && remaining.length; i++) {
        let totalW = 0;
        for (const item of remaining) totalW += item.weight;
        let r = rng() * (totalW || remaining.length);
        let pickIdx = remaining.length - 1;
        for (let j = 0; j < remaining.length; j++) {
            r -= remaining[j].weight;
            if (r <= 0) {
                pickIdx = j;
                break;
            }
        }
        chosen.push(remaining[pickIdx].tag);
        remaining.splice(pickIdx, 1);
    }
    return chosen;
}

export function recordTagUsageLedger(ledger, items = []) {
    const next = normalizeTagUsageLedger(ledger);
    const now = Date.now();
    for (const item of items || []) {
        if (!item) continue;
        const rawTokens = Array.isArray(item.sourceTags) && item.sourceTags.length
            ? item.sourceTags
            : String(item.prompt || item.appearance || item.outfit || item.scene || '')
                .split(/[,，\n]+/)
                .map((s) => s.trim())
                .filter((s) => s.length >= 2 && s.length <= 40);
        const norm = [...new Set(rawTokens.map((t) => tagLedgerKey(t)).filter(Boolean))].slice(0, 12);
        for (const tok of norm) {
            next.counts[tok] = (next.counts[tok] || 0) + 1;
            next.scanned[tok] = now;
        }
        const core = norm.slice(0, 6);
        for (let i = 0; i < core.length; i++) {
            for (let j = i + 1; j < core.length; j++) {
                const pairKey = core[i] < core[j] ? `${core[i]}|${core[j]}` : `${core[j]}|${core[i]}`;
                next.pairs[pairKey] = (next.pairs[pairKey] || 0) + 1;
            }
        }
    }
    const countEntries = Object.entries(next.counts);
    if (countEntries.length > 25000) {
        countEntries.sort((a, b) => b[1] - a[1]);
        next.counts = Object.fromEntries(countEntries.slice(0, 25000));
    }
    const scannedEntries = Object.entries(next.scanned);
    if (scannedEntries.length > TAG_LEDGER_SCANNED_LIMIT) {
        scannedEntries.sort((a, b) => b[1] - a[1]);
        next.scanned = Object.fromEntries(scannedEntries.slice(0, TAG_LEDGER_SCANNED_LIMIT));
    }
    const pairEntries = Object.entries(next.pairs);
    if (pairEntries.length > 800) {
        pairEntries.sort((a, b) => b[1] - a[1]);
        next.pairs = Object.fromEntries(pairEntries.slice(0, 600));
    }
    next.updatedAt = now;
    return next;
}

export function buildPairAvoidanceHints(ledger, selectedTags = [], maxPairs = 12) {
    const normLedger = normalizeTagUsageLedger(ledger);
    let tagsArr = [];
    let limit = typeof maxPairs === 'number' && maxPairs > 0 ? maxPairs : 12;
    if (Array.isArray(selectedTags)) {
        tagsArr = selectedTags;
    } else if (selectedTags && typeof selectedTags === 'object') {
        if (Array.isArray(selectedTags.selectedTags)) tagsArr = selectedTags.selectedTags;
        const optLimit = Number(selectedTags.limit || selectedTags.maxPairs);
        if (optLimit > 0) limit = optLimit;
    }
    const selSet = new Set(tagsArr.map((t) => String(t?.en || t || '').trim().toLowerCase()).filter(Boolean));
    const hits = [];
    for (const [pairKey, cnt] of Object.entries(normLedger.pairs)) {
        if (cnt < 1) continue;
        const [a, b] = pairKey.split('|');
        if (!a || !b) continue;
        if (!selSet.size || (selSet.has(a) && selSet.has(b))) {
            hits.push({ a, b, cnt });
        }
    }
    hits.sort((x, y) => y.cnt - x.cnt);
    return hits.slice(0, limit).map((h) => `${h.a} + ${h.b} (已组合 ${h.cnt} 次)`);
}
