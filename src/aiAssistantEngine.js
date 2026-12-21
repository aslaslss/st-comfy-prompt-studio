/**
 * Pure logic engine for the Comfy Prompt Studio "AI Assistant (全能管家)".
 *
 * Responsibilities (zero DOM / storage / network):
 *  - Local bilingual tag retrieval (top 60-100 relevant tags + 13-category stats)
 *  - Compact preset-library index + on-demand full prompt expansion when mentioned
 *  - System & user prompt builders enforcing the `<cps_actions>[...]</cps_actions>` protocol
 *  - Robust parser & normalizer for the 7 supported structured actions
 */

export const AI_ASSISTANT_MARKER = '[CPS_AI_ASSISTANT]';

export const ASSISTANT_ACTION_TYPES = Object.freeze([
    'create_preset',
    'update_preset',
    'delete_preset',
    'set_workbench',
    'add_tags',
    'search_local_tags',
    'batch_convert_style',
]);

export const ASSISTANT_PRESET_KINDS = Object.freeze([
    'character',
    'outfit',
    'outfit_combo',
    'pose',
    'scene',
    'full_combo',
    'at_keyword',
]);

const ASSISTANT_KIND_ALIASES = Object.freeze({
    action: 'pose',
    pose_preset: 'pose',
    posepreset: 'pose',
    outfitcombo: 'outfit_combo',
    outfit_combos: 'outfit_combo',
    fullcombo: 'full_combo',
    full_combos: 'full_combo',
    atkeyword: 'at_keyword',
    at_keyword_preset: 'at_keyword',
    keyword: 'at_keyword',
    custom_keyword: 'at_keyword',
});

/**
 * Normalizes the many kind spellings an LLM may emit into the canonical
 * preset kind ids used by the plugin (`outfit_combo` / `full_combo` / `pose` / `at_keyword` ...).
 */
export function normalizeAssistantKind(kind) {
    const raw = clean(kind);
    if (!raw) return '';
    if (ASSISTANT_PRESET_KINDS.includes(raw)) return raw;
    const lower = raw.toLowerCase();
    if (ASSISTANT_KIND_ALIASES[lower]) return ASSISTANT_KIND_ALIASES[lower];
    // camelCase → snake_case fallback (e.g. outfitCombo → outfit_combo)
    const snake = raw.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    if (ASSISTANT_PRESET_KINDS.includes(snake)) return snake;
    if (ASSISTANT_KIND_ALIASES[snake]) return ASSISTANT_KIND_ALIASES[snake];
    return raw;
}

export const ASSISTANT_QUICK_PROMPTS = Object.freeze([
    { label: '造 5 个 MOSS 动作预设', prompt: '结合本地标签库，帮我创作 5 个彼此风格不同的 MOSS 表情动作预设（附简短 @别名），准备入库。' },
    { label: '配一套穿搭和场景', prompt: '根据当前工作台内容，给我配一套不改变角色的服装与场景提示词，并直接写入服装槽和剧情槽。' },
    { label: '帮衣柜补全 @别名', prompt: '检查已保存的服装和场景预设，给缺少 @别名 的条目批量补全简短好记的中文 @别名。' },
    { label: '批量转为 MOSS 风格', prompt: '把我现有的非 MOSS 风格服装或场景预设转换为流畅小写无句号的 MOSS 风格。' },
    { label: '造 3 套无人物完整搭配', prompt: '结合本地标签库，创作 3 套不含人物外貌的通用完整搭配（服装 + 动作 + 场景），附 @别名。' },
]);

const SYNONYM_GROUPS = [
    ['亲密', '互动', '色情', '性感', '暧昧', '拥抱', '接吻', '吻', '抱', '牵手', '贴近', '撩', 'intimate', 'kiss', 'hug', 'embrace', 'nsfw', 'sensual', 'blush', 'seductive', 'bedroom', 'straddle', 'holding_hands', 'leaning'],
    ['动作', '姿势', '表情', '神态', '眼神', '回眸', '微笑', '害羞', '哭', '坐', '站', '躺', 'pose', 'action', 'expression', 'smile', 'blush', 'looking_back', 'sitting', 'standing', 'lying'],
    ['服装', '衣服', '穿搭', '裙', '礼服', '外套', '裤', '鞋', '袜', '内衣', '睡衣', '泳装', 'outfit', 'dress', 'gown', 'skirt', 'jacket', 'shirt', 'lingerie', 'stockings', 'heels', 'clothes'],
    ['汉服', '古风', '古装', '仙侠', '旗袍', '和服', 'hanfu', 'traditional', 'chinese_clothes', 'qipao', 'kimono', 'robe', 'silk'],
    ['场景', '背景', '环境', '室内', '室外', '雨', '夜', '雪', '花', '森林', '海边', '卧室', '咖啡馆', '教室', 'scene', 'background', 'indoor', 'outdoor', 'rain', 'night', 'snow', 'forest', 'beach', 'bedroom', 'cafe'],
    ['光影', '镜头', '构图', '特写', '逆光', '电影感', '景深', '胶片', 'lighting', 'camera', 'cinematic', 'close-up', 'bokeh', 'backlighting', 'film', 'warm_lighting', 'rim_light'],
    ['魔法', '奇幻', '特效', '发光', '翅膀', '火焰', 'magic', 'fantasy', 'glowing', 'wings', 'sparkles', 'runes'],
];

function clean(v) {
    return String(v ?? '').trim();
}

function tokenizeQuery(query) {
    const raw = clean(query).toLowerCase();
    if (!raw) return { words: [], expanded: new Set() };
    const parts = raw
        .replace(/[^\u4e00-\u9fffa-z0-9_@\-]+/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
    const words = [];
    for (const p of parts) {
        const stripped = p.replace(/^@+/, '');
        if (!stripped) continue;
        words.push(stripped);
        // Extract 2-char CJK grams for natural Chinese sentences
        if (/^[\u4e00-\u9fff]{3,}$/.test(stripped)) {
            for (let i = 0; i < stripped.length - 1; i += 1) {
                words.push(stripped.slice(i, i + 2));
            }
        }
    }
    const expanded = new Set(words);
    for (const group of SYNONYM_GROUPS) {
        if (group.some((term) => raw.includes(term) || expanded.has(term))) {
            for (const term of group) expanded.add(term);
        }
    }
    return { words, expanded };
}

/**
 * Retrieves top relevant local tags (default 80) without dumping tens of thousands
 * of tags into the prompt, plus a compact category directory summary.
 */
export function retrieveLocalTags(query, tags = [], categories = [], { limit = 80, categoryFilter = '' } = {}) {
    const cap = Math.max(10, Math.min(500, Number(limit) || 80));
    const catMap = new Map((categories || []).map((c) => [c.id, clean(c.name) || '未分类']));
    const catCounts = new Map();
    for (const t of tags || []) {
        if (!t || !clean(t.en || t.tag)) continue;
        const cname = catMap.get(t.categoryId) || '未分类';
        catCounts.set(cname, (catCounts.get(cname) || 0) + 1);
    }
    const categorySummary = [...catCounts.entries()].map(([name, count]) => `${name}(${count})`);
    const { words, expanded } = tokenizeQuery(query);
    const catNeedle = clean(categoryFilter).toLowerCase();

    const scored = [];
    for (const t of tags || []) {
        const en = clean(t?.en || t?.tag);
        if (!en) continue;
        const zh = clean(t?.zh || t?.zhText);
        const catName = catMap.get(t.categoryId) || '未分类';
        const catLower = catName.toLowerCase();
        if (catNeedle && !catLower.includes(catNeedle)) continue;

        const enLower = en.toLowerCase();
        const enSpaced = enLower.replace(/_+/g, ' ');
        const zhLower = zh.toLowerCase();
        let score = 0;

        for (const w of words) {
            if (enLower === w || enSpaced === w || zhLower === w) score += 12;
            else if (enLower.includes(w) || enSpaced.includes(w) || zhLower.includes(w)) score += 5;
            if (catLower.includes(w)) score += 4;
        }
        for (const term of expanded) {
            if (enLower.includes(term) || enSpaced.includes(term) || zhLower.includes(term)) score += 2.5;
            if (catLower.includes(term)) score += 2;
        }
        if (score > 0 || catNeedle) {
            scored.push({ en, zh, category: catName, score });
        }
    }

    scored.sort((a, b) => b.score - a.score || a.en.length - b.en.length);
    let hits = scored.slice(0, cap);

    // Fallback: if query had no specific keyword matches, pick balanced sample across non-bulk categories
    if (!hits.length && (tags || []).length) {
        const seenCat = new Map();
        for (const t of tags) {
            const en = clean(t?.en || t?.tag);
            if (!en) continue;
            const catName = catMap.get(t.categoryId) || '未分类';
            if ((catCounts.get(catName) || 0) > 3000) continue;
            const n = seenCat.get(catName) || 0;
            if (n >= 6) continue;
            seenCat.set(catName, n + 1);
            hits.push({ en, zh: clean(t?.zh || t?.zhText), category: catName, score: 0 });
            if (hits.length >= Math.min(cap, 60)) break;
        }
    }

    return {
        hits,
        categorySummary,
        totalTags: (tags || []).length,
    };
}

/**
 * Builds a compact preset-library index (ID / name / @aliases / category).
 * When the user's query mentions a specific preset name or alias, its full prompt is expanded.
 */
export function buildPresetIndexContext({
    query = '',
    characters = [],
    outfits = [],
    outfitCombos = [],
    posePresets = [],
    scenePresets = [],
    fullCombos = [],
    customKeywords = [],
} = {}) {
    const qLower = clean(query).toLowerCase();
    const mentioned = [];
    const checkMention = (kind, item, fullText) => {
        if (!qLower || !item) return;
        const names = [clean(item.name || item.alias), ...(Array.isArray(item.aliases) ? item.aliases : [])].filter(Boolean);
        if (names.some((n) => n.length >= 2 && qLower.includes(n.toLowerCase()))) {
            mentioned.push(`- [${kind}] ${item.name || item.alias} (id:${item.id || ''}): ${clean(fullText).slice(0, 320)}`);
        }
    };

    const fmtList = (list, kind, label, getFull, limit = 40) => {
        const arr = Array.isArray(list) ? list : [];
        if (!arr.length) return `### ${label}（0）\n（空）`;
        const lines = arr.slice(0, limit).map((item) => {
            const name = clean(item.name || item.alias);
            const aliases = Array.isArray(item.aliases) && item.aliases.length ? ` @${item.aliases.join('/@')}` : '';
            const cat = item.category ? ` [${item.category}]` : '';
            const style = item.style ? ` (${item.style})` : '';
            checkMention(kind, item, getFull(item));
            return `- ${item.id || ''}: ${name}${aliases}${cat}${style}`;
        });
        const more = arr.length > limit ? `\n（其余 ${arr.length - limit} 条已省略）` : '';
        return `### ${label}（${arr.length}）\n${lines.join('\n')}${more}`;
    };

    const sections = [
        fmtList(characters, 'character', '角色预设', (c) => c.appearance || '', 30),
        fmtList(outfits, 'outfit', '服装单品', (o) => o.prompt || '', 40),
        fmtList(outfitCombos, 'outfit_combo', '服装搭配', (o) => o.prompt || '', 30),
        fmtList(posePresets, 'pose', '表情动作', (p) => p.prompt || '', 35),
        fmtList(scenePresets, 'scene', '场景预设', (s) => s.prompt || s.scene || '', 35),
        fmtList(fullCombos, 'full_combo', '完整搭配（不含人物）', (f) => [f.outfitSlot?.text, f.poseSlot?.text, f.sceneSlot?.text].filter(Boolean).join(' | '), 25),
        fmtList(customKeywords, 'at_keyword', '自定义 @词库', (k) => k.replacement || '', 35),
    ];

    if (mentioned.length) {
        sections.push(`### 用户提及的预设详情\n${mentioned.slice(0, 12).join('\n')}`);
    }
    return sections.join('\n\n');
}

/**
 * Builds the system prompt for the AI Assistant with strict `<cps_actions>` protocol.
 */
export function buildAssistantSystemPrompt({ style = 'moss', allowSearchRound = true, customSystemInstruction = '' } = {}) {
    const extraInstruction = clean(customSystemInstruction);
    const lines = [
        AI_ASSISTANT_MARKER,
        '你是 SillyTavern「ComfyUI 全能提示词工作台」的内置全能管家（插件 AI 助手）。',
        '你可以用自然、简洁的中文回答用户问题、构思提示词、整理衣柜/预设库，并在需要改动插件数据时，在回复末尾附加一个 `<cps_actions>...</cps_actions>` 块，里面是严格 JSON 数组。',
        '',
        '## 提示词与预设核心规范',
        `- 当前工作台默认目标风格：${String(style || 'moss').toUpperCase()}。`,
        '- MOSS 风格要求：流畅、具体的英文自然语言名词短语，首字母小写，末尾无句号，禁止下划线和 (tag:1.2) 权重括号；服装字段严禁出现 wearing / She wears / 人物外貌词；表情动作与场景字段严禁混入人物外貌与服装。',
        '- full_combo（完整搭配）严禁包含任何人物外貌/发色/瞳色/角色名，仅允许包含 outfit、pose、scene、connectorOutfit、connectorScene。',
        '- 所有新建预设的 aliases（@别名，不含 @ 前缀）严格遵守「最多 1 个中文 + 0~1 个英文」（允许只有中文、严禁出现 2 个中文别名），方便用户直接用 @名称 调用。',
        '',
        '## 支持的 7 类结构化动作（放入 <cps_actions>[...]</cps_actions>）',
        '1. create_preset：新建预设并入库。',
        '   {"type":"create_preset","kind":"character|outfit|outfit_combo|pose|scene|full_combo|at_keyword","name":"中文名","aliases":["别名"],"category":"可选分类","style":"moss","prompt":"英文提示词(角色放appearance,完整搭配放outfit/pose/scene)","summary":"动作说明"}',
        '2. update_preset：按 id 或 name 修改已有预设（如补全 @别名、改提示词）。',
        '   {"type":"update_preset","kind":"character|outfit|outfit_combo|pose|scene|full_combo|at_keyword","id":"已有id或留空","name":"目标名称","patch":{"name":"新名","aliases":["新别名"],"prompt":"新提示词","style":"moss"},"summary":"修改说明"}',
        '3. delete_preset：按 id 或 name 删除指定预设（前端会二次确认）。',
        '   {"type":"delete_preset","kind":"character|outfit|outfit_combo|pose|scene|full_combo|at_keyword","id":"已有id","name":"名称","summary":"删除说明"}',
        '4. set_workbench：直接写入主工作台三段积木（支持 @名称 或英文文本，未提及的槽位省略以免误覆盖）。',
        '   {"type":"set_workbench","character":"可选","outfit":"可选","scene":"可选","connectorOutfit":"可选","connectorScene":"可选","mode":"replace|append","summary":"写入工作台说明"}',
        '5. add_tags：向本地分类标签库新增中英双语 Tag。',
        '   {"type":"add_tags","category":"分类名","tags":[{"en":"english_tag","zh":"中文释义"}],"summary":"新增标签说明"}',
        allowSearchRound
            ? '6. search_local_tags：若当前注入的本地 Tag 不够，可先返回此动作向本地词库发起一次精准查词，系统会把查到的 Tag 返给你再继续回答（最多 1 轮）。\n   {"type":"search_local_tags","query":"搜索关键词","category":"可选分类名","limit":60,"summary":"站内查词"}'
            : '6. （本轮已完成站内查词，请直接给出最终回答与执行动作，不要再返回 search_local_tags。）',
        '7. batch_convert_style：将指定一批预设转换为目标风格（moss/tag/anima/nai）。',
        '   {"type":"batch_convert_style","targetStyle":"moss","items":[{"kind":"outfit|outfit_combo|pose|scene","id":"已有id","name":"名称","prompt":"转换后的新提示词"}],"summary":"批量风格转换说明"}',
        '',
        '## 输出规则',
        '- 先用简洁中文说明你的思路或结果；如果不需要修改插件数据，可以不输出 `<cps_actions>` 块。',
        '- `<cps_actions>` 内必须是合法 JSON 数组，不要夹带注释或 Markdown 代码块。',
    ];
    if (extraInstruction) {
        lines.push('', '## 用户自定义附加指令（最高优先级补充规则，但不得违反上述 JSON 协议）', extraInstruction);
    }
    return lines.join('\n');
}

/**
 * Assembles the dynamic context block for one user turn according to enabled toggles.
 */
export function buildAssistantContextBlock({
    query = '',
    workbench = null,
    tagResult = null,
    presetIndexText = '',
    stCardText = '',
    recentChatText = '',
    extraSearchResult = null,
} = {}) {
    const blocks = [];
    if (workbench) {
        blocks.push([
            '## 当前主工作台状态',
            `- 风格：${workbench.style || 'moss'} | 视图：${workbench.editorMode || 'blocks'}`,
            `- 角色槽${workbench.characterLocked ? '（已锁定）' : ''}：${clean(workbench.character) || '（空）'}`,
            `- 服装槽${workbench.outfitLocked ? '（已锁定）' : ''}：${clean(workbench.outfit) || '（空）'}`,
            `- 剧情槽${workbench.sceneLocked ? '（已锁定）' : ''}：${clean(workbench.scene) || '（空）'}`,
        ].join('\n'));
    }
    if (tagResult) {
        const hitLines = (tagResult.hits || []).map((t) => `${t.en}${t.zh ? `(${t.zh})` : ''}[${t.category}]`);
        blocks.push([
            `## 本地标签库检索结果（全库共 ${tagResult.totalTags || 0} 条）`,
            `- 分类目录：${(tagResult.categorySummary || []).join(' · ') || '（空）'}`,
            `- 本轮命中 Top ${hitLines.length}：${hitLines.join(', ') || '（无匹配）'}`,
        ].join('\n'));
    }
    if (extraSearchResult) {
        const hitLines = (extraSearchResult.hits || []).map((t) => `${t.en}${t.zh ? `(${t.zh})` : ''}[${t.category}]`);
        blocks.push(`## 站内二次精准查词结果（Top ${hitLines.length}）\n${hitLines.join(', ') || '（无匹配）'}`);
    }
    if (presetIndexText) {
        blocks.push(`## 已保存预设库索引\n${presetIndexText}`);
    }
    if (stCardText) {
        blocks.push(`## 酒馆当前角色卡与世界书\n${stCardText}`);
    }
    if (recentChatText) {
        blocks.push(`## 最近酒馆聊天记录\n${recentChatText}`);
    }
    return `${blocks.join('\n\n')}\n\n## 用户指令\n${clean(query)}`;
}

/**
 * Parses an LLM response into `{ reply, actions, parseError }`.
 * Safely extracts `<cps_actions>[...]</cps_actions>` and validates each action.
 */
export function parseAssistantResponse(raw) {
    const source = String(raw ?? '').trim();
    if (!source) return { reply: '', replyText: '', actions: [], parseError: '' };

    const match = source.match(/<cps_actions>([\s\S]*?)<\/cps_actions>/i);
    if (!match) {
        return { reply: source, replyText: source, actions: [], parseError: '' };
    }

    const reply = source.replace(match[0], '').trim();
    let jsonText = String(match[1] || '').trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

    let parsed = null;
    try {
        parsed = JSON.parse(jsonText);
    } catch {
        try {
            parsed = JSON.parse(jsonText.replace(/,\s*([}\]])/g, '$1'));
        } catch (err) {
            const replyText = reply || source;
            return { reply: replyText, replyText, actions: [], parseError: `动作 JSON 解析失败：${err?.message || err}` };
        }
    }

    const list = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? [parsed] : []);
    const actions = [];
    for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (!item || typeof item !== 'object') continue;
        const type = clean(item.type);
        if (!ASSISTANT_ACTION_TYPES.includes(type)) continue;
        const normalized = { ...item, type, _uid: `act_${Date.now()}_${i}` };
        if (normalized.kind) {
            normalized.kind = normalizeAssistantKind(normalized.kind);
        }
        if (normalized.aliases && !Array.isArray(normalized.aliases)) {
            normalized.aliases = String(normalized.aliases).split(/[,，、;]+/).map((s) => clean(s).replace(/^@+/, '')).filter(Boolean);
        }
        actions.push(normalized);
    }
    return { reply, replyText: reply, actions, parseError: '' };
}
