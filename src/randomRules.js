/**
 * Smart random-tag rule templates.
 *
 * The random picker used to rely on a single flat list of per-category counts.
 * This module adds semantic category detection, editable built-in templates
 * (日常人像 / 轻度极简 / 古风汉服 / 奇幻魔法) and full custom-template CRUD.
 *
 * Everything here is pure data / pure functions so it can be unit-tested in
 * Node without IndexedDB or a DOM. Category IDs are never hard-coded: smart
 * templates are always computed from the real categories currently stored in
 * IndexedDB, matched by category name and tag count.
 */

export const RANDOM_MODES = ['replace', 'append'];

export const COMMON_EXCLUDE_WORDS = [
    'monochrome',
    'greyscale',
    'comic',
    'watermark',
    'text',
    'signature',
];

export const BUILTIN_RANDOM_TEMPLATES = [
    { id: 'builtin_daily', name: '日常人像', semantic: 'daily' },
    { id: 'builtin_minimal', name: '轻度极简', semantic: 'minimal' },
    { id: 'builtin_hanfu', name: '古风汉服', semantic: 'hanfu' },
    { id: 'builtin_fantasy', name: '奇幻魔法', semantic: 'fantasy' },
];

export const SEMANTIC_LABELS = {
    subject: '人物主体',
    outfit: '服饰',
    expression: '动作表情',
    picture: '画面质感',
    scene: '场景',
    environment: '环境背景',
    lens: '镜头构图',
    item: '物品道具',
    hanfu: '古风汉服',
    fantasy: '奇幻魔法',
    mecha: '机甲',
    cyber: '赛博',
    nsfw: 'NSFW',
    bulk: '超大词库',
    other: '其他',
};

const BULK_NAME_RE = /(danbooru|全量|总库)/i;
const NSFW_NAME_RE = /(nsfw|r-?18|r18|成人|色情|18\+)/i;

const SEMANTIC_RULES = [
    { key: 'hanfu', re: /(汉服|古风|和服)/ },
    { key: 'fantasy', re: /(魔法|奇幻)/ },
    { key: 'mecha', re: /(机甲)/ },
    { key: 'cyber', re: /(赛博)/ },
    { key: 'subject', re: /(人物|角色|外貌|发型)/ },
    { key: 'outfit', re: /(服饰|服装|穿搭)/ },
    { key: 'expression', re: /(表情|动作|姿势)/ },
    { key: 'lens', re: /(镜头)/ },
    { key: 'scene', re: /(场景)/ },
    { key: 'environment', re: /(环境|背景)/ },
    { key: 'picture', re: /(画面|画质|光影|构图|氛围|画风)/ },
    { key: 'item', re: /(物品|道具)/ },
];

const TEMPLATE_SEMANTICS = {
    daily: { subject: 2, outfit: 2, expression: 1, picture: 1, scene: 1, environment: 1, lens: 1 },
    minimal: { subject: 1, outfit: 1, expression: 1, scene: 1, lens: 1 },
    hanfu: { subject: 2, hanfu: 2, expression: 1, scene: 1, environment: 1, lens: 1 },
    fantasy: { subject: 2, outfit: 1, fantasy: 2, expression: 1, picture: 1, environment: 1, lens: 1 },
};

const DEFAULT_TEMPLATE_MODE = 'replace';

function clone(value) {
    if (value === undefined) return undefined;
    try {
        return JSON.parse(JSON.stringify(value));
    } catch {
        return value;
    }
}

function toCount(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.max(0, Math.min(20, Math.trunc(number)));
}

function countOf(tagCounts, categoryId) {
    if (!tagCounts) return 0;
    if (tagCounts instanceof Map) return Number(tagCounts.get(categoryId)) || 0;
    if (typeof tagCounts === 'function') return Number(tagCounts(categoryId)) || 0;
    return Number(tagCounts[categoryId]) || 0;
}

/**
 * Classifies a real library category into a semantic bucket.
 * @param {{name?: string}} category
 * @param {number} tagCount
 * @returns {string}
 */
export function classifyCategory(category, tagCount = 0) {
    const name = String(category?.name ?? '').trim();
    if (BULK_NAME_RE.test(name) || Number(tagCount) > 3000) return 'bulk';
    if (NSFW_NAME_RE.test(name)) return 'nsfw';
    for (const rule of SEMANTIC_RULES) {
        if (rule.re.test(name)) return rule.key;
    }
    return 'other';
}

export function isNsfwCategory(category, tagCount = 0) {
    return classifyCategory(category, tagCount) === 'nsfw';
}

export function isBulkCategory(category, tagCount = 0) {
    return classifyCategory(category, tagCount) === 'bulk';
}

export function inferSemanticFromName(name) {
    const value = String(name ?? '');
    if (/(极简|简单|轻量|moss)/i.test(value)) return 'minimal';
    if (/(古风|汉服|和服)/.test(value)) return 'hanfu';
    if (/(奇幻|魔法)/.test(value)) return 'fantasy';
    return 'daily';
}

export function templateSemanticCounts(semantic) {
    return { ...(TEMPLATE_SEMANTICS[semantic] || TEMPLATE_SEMANTICS.daily) };
}

/**
 * Distributes a semantic count across all matching categories. When several
 * categories share a semantic bucket (for example 人物 + 发型) the count is
 * split evenly instead of being duplicated for every category.
 */
function distributeCount(categories, count) {
    const total = toCount(count);
    if (!categories.length || total <= 0) return [];
    const base = Math.floor(total / categories.length);
    const remainder = total % categories.length;
    return categories
        .map((category, index) => ({
            categoryId: category.id,
            count: base + (index < remainder ? 1 : 0),
            must: false,
        }))
        .filter((entry) => entry.count > 0);
}

/**
 * Builds NSFW entries (1~2 tags total) for detected NSFW categories.
 */
export function buildNsfwCategories(categories, tagCounts) {
    const nsfw = (categories || []).filter((category) => {
        if (!category?.id) return false;
        return classifyCategory(category, countOf(tagCounts, category.id)) === 'nsfw';
    });
    if (!nsfw.length) return [];
    // Only categories that actually contain tags can produce picks.
    const populated = nsfw.filter((category) => countOf(tagCounts, category.id) > 0);
    const pool = populated.length ? populated : nsfw;
    if (pool.length === 1) {
        return [{ categoryId: pool[0].id, count: 2, must: false }];
    }
    return pool.map((category) => ({ categoryId: category.id, count: 1, must: false }));
}

/**
 * Computes per-category rules for a built-in semantic template using the real
 * categories and tag counts currently in the library.
 */
export function buildSmartCategories(semantic, categories, tagCounts, { allowNsfw = false } = {}) {
    const list = Array.isArray(categories) ? categories.filter((category) => category?.id) : [];
    const semanticMap = templateSemanticCounts(semantic);
    const groups = new Map();
    for (const category of list) {
        const count = countOf(tagCounts, category.id);
        const key = classifyCategory(category, count);
        if (key === 'bulk' || key === 'nsfw' || key === 'other') continue;
        // Empty categories cannot yield tags; skip them so the summary stays honest.
        if (count <= 0) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(category);
    }
    const result = [];
    for (const [key, target] of Object.entries(semanticMap)) {
        const matched = groups.get(key) || [];
        result.push(...distributeCount(matched, target));
    }
    if (allowNsfw) {
        for (const entry of buildNsfwCategories(list, tagCounts)) {
            if (!result.some((item) => item.categoryId === entry.categoryId)) result.push(entry);
        }
    }
    return result;
}

export function applySmartFill(template, categories, tagCounts, { allowNsfw = false } = {}) {
    const semantic = template?.semantic || inferSemanticFromName(template?.name);
    return {
        ...template,
        categories: buildSmartCategories(semantic, categories, tagCounts, { allowNsfw }),
    };
}

export function createDefaultTemplates() {
    return BUILTIN_RANDOM_TEMPLATES.map((item) => ({
        id: item.id,
        name: item.name,
        builtin: true,
        semantic: item.semantic,
        customized: false,
        categories: [],
        mandatory: '',
        exclude: '',
        mode: DEFAULT_TEMPLATE_MODE,
    }));
}

function normalizeTemplate(raw, fallback = {}) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const id = String(source.id || fallback.id || '').trim() || `tpl_${Math.random().toString(36).slice(2, 9)}`;
    const builtinDef = BUILTIN_RANDOM_TEMPLATES.find((item) => item.id === id);
    const builtin = builtinDef ? true : Boolean(source.builtin);
    const semantic = source.semantic || builtinDef?.semantic || null;
    const seen = new Set();
    const categories = [];
    for (const entry of Array.isArray(source.categories) ? source.categories : []) {
        if (!entry || !entry.categoryId) continue;
        const categoryId = String(entry.categoryId);
        if (seen.has(categoryId)) continue;
        const count = toCount(entry.count);
        const must = Boolean(entry.must);
        if (count <= 0 && !must) continue;
        seen.add(categoryId);
        categories.push({ categoryId, count, must });
    }
    const mode = source.mode === 'append' ? 'append' : 'replace';
    return {
        id,
        name: String(source.name || fallback.name || builtinDef?.name || '未命名模板').trim() || '未命名模板',
        builtin,
        semantic: builtin ? semantic : (source.semantic || null),
        customized: builtin ? Boolean(source.customized) : true,
        categories,
        mandatory: String(source.mandatory ?? ''),
        exclude: String(source.exclude ?? ''),
        mode,
    };
}

function ensureUniqueName(name, templates, excludeId = '') {
    const base = String(name || '').trim() || '未命名模板';
    const taken = new Set((templates || []).filter((item) => item.id !== excludeId).map((item) => item.name));
    if (!taken.has(base)) return base;
    let index = 2;
    while (taken.has(`${base} ${index}`)) index += 1;
    return `${base} ${index}`;
}

export function makeTemplateId() {
    return `tpl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Normalizes persisted random rules and migrates the legacy flat shape
 * `{ categories, mandatory, exclude }` into a custom template.
 */
export function normalizeRandomRules(raw) {
    const source = raw && typeof raw === 'object' ? raw : {};
    const mode = source.mode === 'append' ? 'append' : 'replace';
    const allowNsfw = Boolean(source.allowNsfw);

    const templates = [];
    const rawTemplates = Array.isArray(source.templates) ? source.templates : [];
    for (const item of rawTemplates) {
        const normalized = normalizeTemplate(item);
        if (templates.some((tpl) => tpl.id === normalized.id)) continue;
        templates.push(normalized);
    }
    // Built-in templates must always be present (deletion is only allowed for custom ones).
    for (const builtin of BUILTIN_RANDOM_TEMPLATES) {
        if (templates.some((tpl) => tpl.id === builtin.id)) continue;
        templates.push(normalizeTemplate({
            id: builtin.id,
            name: builtin.name,
            builtin: true,
            semantic: builtin.semantic,
            categories: [],
            mode,
        }));
    }

    const hasExplicitTemplates = Array.isArray(source.templates) && source.templates.length > 0;
    let activeTemplateId = String(source.activeTemplateId || '');
    if (!templates.some((tpl) => tpl.id === activeTemplateId)) activeTemplateId = 'builtin_daily';

    if (!hasExplicitTemplates) {
        const legacyCategories = Array.isArray(source.categories) ? source.categories : [];
        const legacyMandatory = String(source.mandatory ?? '');
        const legacyExclude = String(source.exclude ?? '');
        const hasLegacyContent = legacyCategories.some((entry) => entry && entry.categoryId && (toCount(entry.count) > 0 || entry.must))
            || legacyMandatory.trim().length > 0
            || legacyExclude.trim().length > 0;
        if (hasLegacyContent) {
            const legacy = normalizeTemplate({
                id: 'legacy_custom',
                name: '我的规则',
                builtin: false,
                semantic: null,
                categories: legacyCategories,
                mandatory: legacyMandatory,
                exclude: legacyExclude,
                mode,
            });
            const existingIndex = templates.findIndex((tpl) => tpl.id === 'legacy_custom');
            if (existingIndex >= 0) templates[existingIndex] = legacy;
            else templates.push(legacy);
            activeTemplateId = 'legacy_custom';
        } else {
            activeTemplateId = 'builtin_daily';
        }
    }

    const active = templates.find((tpl) => tpl.id === activeTemplateId) || templates[0];
    const result = {
        version: 2,
        mode: active.mode === 'append' ? 'append' : 'replace',
        allowNsfw,
        activeTemplateId: active.id,
        templates,
        // Legacy mirror fields kept in sync with the active template so older
        // readers and backups continue to understand the rule set.
        categories: clone(active.categories),
        mandatory: active.mandatory,
        exclude: active.exclude,
    };
    return result;
}

export function getActiveTemplate(rules) {
    const normalized = rules && Array.isArray(rules.templates) ? rules : normalizeRandomRules(rules);
    return normalized.templates.find((tpl) => tpl.id === normalized.activeTemplateId) || normalized.templates[0];
}

function syncMirror(rules) {
    const active = rules.templates.find((tpl) => tpl.id === rules.activeTemplateId) || rules.templates[0];
    rules.activeTemplateId = active.id;
    rules.mode = active.mode === 'append' ? 'append' : 'replace';
    rules.categories = clone(active.categories);
    rules.mandatory = active.mandatory;
    rules.exclude = active.exclude;
    return rules;
}

/**
 * Prepares rules against the current library: built-in templates that the user
 * has not customized are (re)computed from the real categories, and NSFW
 * entries are stripped while the NSFW switch is off.
 * @returns {{rules: object, changed: boolean}}
 */
export function prepareRandomRules(rawRules, categories, tagCounts, { allowNsfw } = {}) {
    const rules = normalizeRandomRules(clone(rawRules));
    const before = JSON.stringify(rules);
    if (typeof allowNsfw === 'boolean') rules.allowNsfw = allowNsfw;
    const nsfwIds = new Set((categories || [])
        .filter((category) => category?.id && classifyCategory(category, countOf(tagCounts, category.id)) === 'nsfw')
        .map((category) => category.id));
    for (const template of rules.templates) {
        if (template.builtin && !template.customized) {
            template.categories = buildSmartCategories(template.semantic, categories, tagCounts, { allowNsfw: rules.allowNsfw });
        } else if (!rules.allowNsfw && template.categories.some((entry) => nsfwIds.has(entry.categoryId))) {
            template.categories = template.categories.filter((entry) => !nsfwIds.has(entry.categoryId));
        }
    }
    syncMirror(rules);
    return { rules, changed: before !== JSON.stringify(rules) };
}

/**
 * Ensures the template has NSFW entries when the switch is turned on.
 */
export function assignNsfwToTemplate(template, categories, tagCounts) {
    const nsfwEntries = buildNsfwCategories(categories, tagCounts);
    if (!nsfwEntries.length) return template;
    const nsfwIds = new Set(nsfwEntries.map((entry) => entry.categoryId));
    const existing = template.categories.filter((entry) => nsfwIds.has(entry.categoryId) && entry.count > 0);
    const kept = template.categories.filter((entry) => !nsfwIds.has(entry.categoryId));
    const merged = [...kept, ...(existing.length ? existing : nsfwEntries)];
    return { ...template, categories: merged };
}

export function stripNsfwFromTemplate(template, categories, tagCounts) {
    const nsfwIds = new Set((categories || [])
        .filter((category) => category?.id && classifyCategory(category, countOf(tagCounts, category.id)) === 'nsfw')
        .map((category) => category.id));
    if (!nsfwIds.size) return template;
    return {
        ...template,
        categories: template.categories.filter((entry) => !nsfwIds.has(entry.categoryId)),
    };
}

export function setTemplateCategory(template, categoryId, patch = {}) {
    if (!template || !categoryId) return template;
    const list = [...(template.categories || [])];
    const index = list.findIndex((entry) => entry.categoryId === categoryId);
    const current = index >= 0 ? list[index] : { categoryId, count: 0, must: false };
    const next = {
        categoryId,
        count: patch.count !== undefined ? toCount(patch.count) : toCount(current.count),
        must: patch.must !== undefined ? Boolean(patch.must) : Boolean(current.must),
    };
    if (next.count <= 0 && !next.must) {
        if (index >= 0) list.splice(index, 1);
    } else if (index >= 0) {
        list[index] = next;
    } else {
        list.push(next);
    }
    template.categories = list;
    return template;
}

export function clearTemplateCategories(template) {
    if (!template) return template;
    template.categories = [];
    return template;
}

export function summarizeTemplate(template) {
    let total = 0;
    let enabled = 0;
    for (const entry of template?.categories || []) {
        const count = toCount(entry.count);
        const must = Boolean(entry.must);
        if (count <= 0 && !must) continue;
        enabled += 1;
        total += must ? Math.max(1, count) : count;
    }
    return { total, enabled };
}

export function createBlankTemplate(name, templates = []) {
    return normalizeTemplate({
        id: makeTemplateId(),
        name: ensureUniqueName(name || '新模板', templates),
        builtin: false,
        semantic: null,
        categories: [],
        mandatory: '',
        exclude: '',
        mode: DEFAULT_TEMPLATE_MODE,
    });
}

export function createTemplateCopy(baseTemplate, name, templates = []) {
    const source = clone(baseTemplate || {});
    return normalizeTemplate({
        ...source,
        id: makeTemplateId(),
        name: ensureUniqueName(name || `${source.name || '模板'} 副本`, templates),
        builtin: false,
        semantic: null,
        customized: true,
    });
}

export function upsertTemplate(rules, template) {
    const next = normalizeRandomRules(clone(rules));
    const index = next.templates.findIndex((tpl) => tpl.id === template.id);
    const normalized = normalizeTemplate(template);
    if (index >= 0) next.templates[index] = normalized;
    else next.templates.push(normalized);
    return syncMirror(next);
}

export function selectTemplate(rules, templateId) {
    const next = normalizeRandomRules(clone(rules));
    if (next.templates.some((tpl) => tpl.id === templateId)) next.activeTemplateId = templateId;
    return syncMirror(next);
}

export function renameTemplate(rules, templateId, name) {
    const next = normalizeRandomRules(clone(rules));
    const target = next.templates.find((tpl) => tpl.id === templateId);
    if (!target) return next;
    target.name = ensureUniqueName(name, next.templates, templateId);
    return syncMirror(next);
}

export function deleteTemplate(rules, templateId) {
    const next = normalizeRandomRules(clone(rules));
    const target = next.templates.find((tpl) => tpl.id === templateId);
    if (!target) return next;
    if (target.builtin) throw new Error('内置模板不能删除，只能「恢复智能默认」。');
    next.templates = next.templates.filter((tpl) => tpl.id !== templateId);
    if (next.activeTemplateId === templateId) next.activeTemplateId = 'builtin_daily';
    return syncMirror(next);
}

/**
 * Appends the common "anti-flower" exclude words, deduplicated case-insensitively.
 */
export function fillCommonExcludeWords(existing) {
    const current = String(existing ?? '');
    const terms = current
        .split(/[,，\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
    const seen = new Set(terms.map((item) => item.toLowerCase()));
    for (const word of COMMON_EXCLUDE_WORDS) {
        if (seen.has(word.toLowerCase())) continue;
        terms.push(word);
        seen.add(word.toLowerCase());
    }
    return terms.join(', ');
}

export function templateModeOf(rules) {
    const active = getActiveTemplate(rules);
    return active?.mode === 'append' ? 'append' : 'replace';
}

export function templateHasAnyRule(rules) {
    const active = getActiveTemplate(rules);
    if (!active) return false;
    const { enabled } = summarizeTemplate(active);
    const mandatory = String(active.mandatory || '').split(/[,，\n]/).map((item) => item.trim()).filter(Boolean);
    return enabled > 0 || mandatory.length > 0;
}
