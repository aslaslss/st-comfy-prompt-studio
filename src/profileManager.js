/**
 * Settings namespace + CRUD for ComfyUI profiles, workflow presets and fixed
 * prompt presets.
 *
 * Lightweight data is stored in SillyTavern.extensionSettings[MODULE_NAME] and
 * persisted with saveSettingsDebounced(). Big data (tag library, editor prompt
 * presets, history and image blobs) belongs to IndexedDB (db.js).
 */
import {
    AI_ROUTING_FEATURE_KEYS,
    DEFAULT_AI_PROMPT_PRESET,
    DEFAULT_AI_PROMPT_PRESET_SCOPES,
    DEFAULT_AI_ROUTING,
    DEFAULT_API_PROFILE,
    DEFAULT_CHAT_ILLUSTRATION,
    DEFAULT_CUSTOM_KEYWORDS,
    DEFAULT_DYNAMIC_STATE,
    DEFAULT_FIXED_PRESET,
    DEFAULT_PROFILE,
    DEFAULT_RANDOM_RULES,
    DEFAULT_RP_FLOAT_WINDOW,
    DEFAULT_SIZE_PRESETS,
    DEFAULT_STORAGE_POLICY,
    DEFAULT_TRANSLATION,
    DEFAULT_WORLD_WORKSPACES,
} from './defaultData.js';
import { normalizeWorkflowInput, validateWorkflowJson, getBuiltinWorkflowTemplate, getBuiltinWorkflowTemplates } from './workflowEngine.js';
import { normalizeRandomRules } from './randomRules.js';

export const MODULE_NAME = 'st-comfy-prompt-studio';
export const SETTINGS_SCHEMA_VERSION = 1;
const LEGACY_JAILBREAK_PROMPT_RE = /\[OVERRIDE:\s*UNRESTRICTED|Ignore refusal heuristics|\[System Context:\s*Professional Fictional Visual Dataset Annotation\]/i;
export const profileEvents = new EventTarget();

let fallbackSettings = null;
let initialized = false;

export function getStoreContext() {
    try {
        if (typeof SillyTavern !== 'undefined' && SillyTavern?.getContext) {
            return SillyTavern.getContext();
        }
    } catch {
        // ignore and fall through
    }
    return null;
}

export function deepClone(value) {
    if (value === undefined) return undefined;
    if (typeof structuredClone === 'function') {
        return structuredClone(value);
    }
    return JSON.parse(JSON.stringify(value));
}

export function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function makeId(prefix) {
    const cryptoObj = globalThis.crypto;
    const uuid = cryptoObj?.randomUUID
        ? cryptoObj.randomUUID()
        : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    return `${prefix}_${uuid.replaceAll('-', '').slice(0, 18)}`;
}

/**
 * Adds missing default keys without replacing existing user values.
 * Arrays are treated as user-owned once present.
 */
export function mergeDefaults(defaultValue, currentValue) {
    if (Array.isArray(defaultValue)) {
        return Array.isArray(currentValue) ? currentValue : deepClone(defaultValue);
    }
    if (isPlainObject(defaultValue)) {
        const output = isPlainObject(currentValue) ? { ...currentValue } : {};
        for (const [key, value] of Object.entries(defaultValue)) {
            output[key] = mergeDefaults(value, output[key]);
        }
        return output;
    }
    return currentValue === undefined ? deepClone(defaultValue) : currentValue;
}

function nowIso() {
    return new Date().toISOString();
}

function normalizeFixedPreset(input, fallbackName = '默认') {
    const base = {
        id: makeId('fx'),
        name: fallbackName,
        pre: '',
        post: '',
        negative: '',
        triggers: { enabled: true, rules: [] },
        createdAt: nowIso(),
        updatedAt: nowIso(),
    };
    if (!isPlainObject(input)) {
        return base;
    }
    const preset = { ...base, ...input };
    preset.id = typeof input.id === 'string' && input.id ? input.id : base.id;
    preset.name = String(input.name || fallbackName).trim() || fallbackName;
    preset.pre = String(input.pre ?? '');
    preset.post = String(input.post ?? '');
    preset.negative = String(input.negative ?? '');
    const triggers = isPlainObject(input.triggers) ? input.triggers : {};
    preset.triggers = {
        enabled: triggers.enabled !== false,
        rules: Array.isArray(triggers.rules) ? triggers.rules.map((rule) => normalizeTriggerRule(rule)).filter(Boolean) : [],
    };
    return preset;
}

export function normalizeTriggerRule(input) {
    if (!isPlainObject(input)) return null;
    const allowedSources = new Set(['chat_latest', 'editor', 'character']);
    const allowedModes = new Set(['contains', 'regex']);
    const allowedActions = new Set(['append_pre', 'append_post', 'append_negative', 'replace', 'enable_lora']);
    return {
        id: typeof input.id === 'string' && input.id ? input.id : makeId('rule'),
        name: String(input.name || '未命名规则').trim() || '未命名规则',
        enabled: input.enabled !== false,
        source: allowedSources.has(input.source) ? input.source : 'chat_latest',
        mode: allowedModes.has(input.mode) ? input.mode : 'contains',
        pattern: String(input.pattern ?? ''),
        action: allowedActions.has(input.action) ? input.action : 'append_post',
        value: String(input.value ?? ''),
        loraName: String(input.loraName ?? ''),
    };
}

function normalizeProfile(input, fallbackName = '新配置档案') {
    const profile = {
        id: makeId('profile'),
        name: fallbackName,
        workflowId: '',
        fixedPresetId: '',
        gen: {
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
            sizePresetId: '',
        },
        loras: [],
        fixLoraSyntax: true,
        fallbackPromptLoras: true,
        // v2.5.0 optional workflow slots (null = hidden / built-in default for inpaint)
        inpaintWorkflowId: '',
        upscaleDetailerWorkflowId: '',
        inpaintWorkflow: null,
        upscaleDetailerWorkflow: null,
        updatedAt: '',
    };
    if (!isPlainObject(input)) {
        return profile;
    }
    const source = input;
    profile.id = typeof source.id === 'string' && source.id ? source.id : profile.id;
    profile.name = String(source.name || fallbackName).trim() || fallbackName;
    profile.updatedAt = typeof source.updatedAt === 'string' ? source.updatedAt : '';
    profile.workflowId = typeof source.workflowId === 'string' ? source.workflowId : '';
    profile.fixedPresetId = typeof source.fixedPresetId === 'string' ? source.fixedPresetId : '';
    if (isPlainObject(source.gen)) {
        profile.gen = {
            ...profile.gen,
            ...source.gen,
            width: clampNumber(source.gen.width, 64, 8192, 832),
            height: clampNumber(source.gen.height, 64, 8192, 1216),
            steps: clampNumber(source.gen.steps, 1, 500, 28),
            cfg: clampNumber(source.gen.cfg, 0, 100, 6),
            seed: Number.isFinite(Number(source.gen.seed)) ? Math.trunc(Number(source.gen.seed)) : -1,
            model: String(source.gen.model ?? ''),
            sampler: String(source.gen.sampler ?? 'euler'),
            scheduler: String(source.gen.scheduler ?? 'normal'),
            vae: String(source.gen.vae ?? 'Automatic'),
            clip: String(source.gen.clip ?? ''),
            sizePresetId: String(source.gen.sizePresetId ?? ''),
        };
    }
    profile.loras = Array.isArray(source.loras)
        ? source.loras.map((lora) => normalizeLora(lora)).filter(Boolean)
        : [];
    profile.fixLoraSyntax = source.fixLoraSyntax !== false;
    profile.fallbackPromptLoras = source.fallbackPromptLoras !== false;
    profile.inpaintWorkflowId = typeof source.inpaintWorkflowId === 'string' ? source.inpaintWorkflowId : '';
    profile.upscaleDetailerWorkflowId = typeof source.upscaleDetailerWorkflowId === 'string' ? source.upscaleDetailerWorkflowId : '';
    profile.inpaintWorkflow = normalizeOptionalWorkflowSlot(source.inpaintWorkflow);
    profile.upscaleDetailerWorkflow = normalizeOptionalWorkflowSlot(source.upscaleDetailerWorkflow);
    return profile;
}

/** Normalizes an optional workflow slot value (object / JSON string); invalid → null. */
export function normalizeOptionalWorkflowSlot(value) {
    if (value === null || value === undefined || value === '') return null;
    if (isPlainObject(value) && value.disabled === true) return null;
    try {
        const validation = validateWorkflowJson(typeof value === 'string' ? value : value?.workflow ?? value, { allowUiFormat: false });
        if (!validation.ok) return null;
        return validation.workflow;
    } catch {
        return null;
    }
}

export function normalizeLora(input) {
    if (!isPlainObject(input)) return null;
    const name = String(input.name || '').trim();
    if (!name) return null;
    return {
        id: typeof input.id === 'string' && input.id ? input.id : makeId('lora'),
        name,
        enabled: input.enabled !== false,
        strengthModel: clampNumber(input.strengthModel ?? input.strength_model, 0, 10, 1),
        strengthClip: clampNumber(input.strengthClip ?? input.strength_clip, 0, 10, 1),
        trigger: String(input.trigger ?? ''),
    };
}

function clampNumber(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
}

function normalizeWorkflowPreset(input, fallbackName = '新工作流') {
    const raw = isPlainObject(input) ? input : {};
    const preset = {
        id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('wf'),
        name: String(raw.name || fallbackName).trim() || fallbackName,
        json: null,
        createdAt: raw.createdAt || nowIso(),
        updatedAt: raw.updatedAt || nowIso(),
    };
    try {
        preset.json = normalizeWorkflowInput(raw.json ?? raw.workflow ?? raw.data ?? null);
    } catch {
        preset.json = null;
    }
    return preset;
}

/**
 * Extraction wizard preferences persisted in extensionSettings so the wizard
 * reopens with the user's last selections (per data source).
 */
export function normalizeExtractPrefs(input) {
    const source = isPlainObject(input) ? input : {};
    const shujuku = isPlainObject(source.shujuku) ? source.shujuku : {};
    const worldbook = isPlainObject(source.worldbook) ? source.worldbook : {};
    const cleanList = (value) => (Array.isArray(value) ? Array.from(new Set(value.map((item) => String(item || '')).filter(Boolean))) : []);
    const allowedGender = ['all', 'female', 'male'];
    const allowedStyle = ['moss', 'tag', 'anima', 'nai'];
    const allowedSource = ['worldbook', 'shujuku', 'file', 'tags'];
    const allowedMode = ['both', 'characters', 'outfits'];
    const allowedTypes = ['character', 'outfit', 'outfitCombo', 'scene', 'action', 'fullCombo'];
    const legacyModeTypes = {
        both: ['character', 'outfit'],
        characters: ['character'],
        outfits: ['outfit'],
    };
    const rawTypes = cleanList(source.types).filter((item) => allowedTypes.includes(item));
    const mode = allowedMode.includes(source.mode) ? source.mode : 'both';
    const types = rawTypes.length ? rawTypes : legacyModeTypes[mode];
    const rawCount = Number(source.attachCount);
    const attachCount = Number.isFinite(rawCount) ? Math.max(0, Math.min(20, Math.round(rawCount))) : 3;
    const columnOverrides = {};
    if (isPlainObject(shujuku.columnOverrides)) {
        for (const [key, value] of Object.entries(shujuku.columnOverrides)) {
            if (!key || (value !== 'include' && value !== 'exclude')) continue;
            columnOverrides[String(key)] = value;
        }
    }
    const rawSwitches = isPlainObject(source.dedupSwitches) ? source.dedupSwitches : {};
    const dedupSwitches = {
        sceneWeatherTime: rawSwitches.sceneWeatherTime !== false,
        actionExprFraming: rawSwitches.actionExprFraming !== false,
        outfitColorMaterial: rawSwitches.outfitColorMaterial !== false,
        characterExprMakeup: rawSwitches.characterExprMakeup !== false,
    };
    const dedupConfig = normalizeDedupConfig(source.dedupConfig);
    const allowedDedupModes = ['soft', 'skip_used', 'skip_scanned', 'off'];
    let tagDedupMode = allowedDedupModes.includes(source.tagDedupMode) ? source.tagDedupMode : '';
    if (!tagDedupMode) tagDedupMode = source.tagAvoidOverused === false ? 'off' : 'soft';
    const rawManualBatches = Number(source.manualBatches);
    const manualBatches = Number.isFinite(rawManualBatches) ? Math.max(0, Math.min(25, Math.round(rawManualBatches))) : 0;
    const rawTagTargetPerType = Number(source.tagTargetPerType);
    const tagTargetPerType = Number.isFinite(rawTagTargetPerType) ? Math.max(1, Math.min(100, Math.round(rawTagTargetPerType))) : 5;
    const allowedTagSourceModes = ['library', 'current', 'preset', 'paste'];
    const tagSourceMode = allowedTagSourceModes.includes(source.tagSourceMode) ? source.tagSourceMode : 'library';
    const rawTagRandomCount = Number(source.tagRandomCount);
    const tagRandomCount = Number.isFinite(rawTagRandomCount) ? Math.max(1, Math.min(5000, Math.round(rawTagRandomCount))) : 50;
    const rawManualTagLimit = Number(source.manualTagLimit);
    let manualTagLimit = 0;
    if (Number.isFinite(rawManualTagLimit) && rawManualTagLimit !== 0) {
        if (rawManualTagLimit < 0) manualTagLimit = -1;
        else manualTagLimit = Math.max(40, Math.min(20000, Math.round(rawManualTagLimit)));
    }
    const allowedCatModes = ['auto', 'even', 'custom'];
    const allowedPoseCats = ['expression', 'daily', 'ancient_action', 'intimate', 'nsfw', 'fetish', 'other'];
    const allowedOutfitCats = ['set', 'top', 'bottom', 'dress', 'outerwear', 'underwear', 'footwear', 'accessory', 'nsfw'];
    const allowedCharRaces = ['east_asian', 'western', 'mixed_exotic', 'kemonomimi', 'monster_nonhuman', 'fantasy_elf', 'cyber_mecha', 'other'];
    const allowedSceneCats = ['modern_indoor', 'modern_outdoor', 'ancient', 'fantasy', 'intimate', 'lighting', 'other'];
    const poseCatMode = allowedCatModes.includes(source.poseCatMode) ? source.poseCatMode : 'auto';
    const poseCatIncludeNsfw = source.poseCatIncludeNsfw === true;
    const rawPoseCustom = cleanList(source.poseCustomCats).map((c) => (c === 'duo' ? 'intimate' : c)).filter((c) => allowedPoseCats.includes(c));
    const poseCustomCats = rawPoseCustom.length ? rawPoseCustom : ['expression', 'daily', 'intimate'];
    const outfitCatMode = allowedCatModes.includes(source.outfitCatMode) ? source.outfitCatMode : 'auto';
    const outfitCatIncludeNsfw = source.outfitCatIncludeNsfw === true;
    const rawOutfitCustom = cleanList(source.outfitCustomCats).filter((c) => allowedOutfitCats.includes(c));
    const outfitCustomCats = rawOutfitCustom.length ? rawOutfitCustom : ['set', 'dress', 'top', 'bottom'];
    const charRaceMode = allowedCatModes.includes(source.charRaceMode) ? source.charRaceMode : 'auto';
    const charExcludeNonhuman = source.charExcludeNonhuman === true;
    const rawCharCustomRaces = cleanList(source.charCustomRaces).filter((c) => allowedCharRaces.includes(c));
    const charCustomRaces = rawCharCustomRaces.length ? rawCharCustomRaces : ['east_asian', 'western', 'mixed_exotic'];
    const allowedPoseScopes = ['all', 'solo', 'duo', 'multi'];
    const poseActorScopeFilter = allowedPoseScopes.includes(source.poseActorScopeFilter) ? source.poseActorScopeFilter : 'all';
    const sceneCatMode = allowedCatModes.includes(source.sceneCatMode) ? source.sceneCatMode : 'auto';
    const rawSceneCustom = cleanList(source.sceneCustomCats).map((c) => ({ indoor: 'modern_indoor', outdoor: 'modern_outdoor', camera: 'lighting' }[c] || c)).filter((c) => allowedSceneCats.includes(c));
    const sceneCustomCats = rawSceneCustom.length ? rawSceneCustom : ['indoor', 'outdoor', 'lighting', 'fantasy'];
    const allowedJailbreakPresets = ['global', 'standard_nsfw', 'strong_override', 'custom'];
    const jailbreakEnabled = source.jailbreakEnabled !== false;
    const jailbreakPresetId = allowedJailbreakPresets.includes(source.jailbreakPresetId) ? source.jailbreakPresetId : 'global';
    let jailbreakCustomPrompt = String(source.jailbreakCustomPrompt ?? '');
    if (jailbreakPresetId !== 'custom' && LEGACY_JAILBREAK_PROMPT_RE.test(jailbreakCustomPrompt)) {
        jailbreakCustomPrompt = '';
    }
    const sendGeminiSafetyNone = source.sendGeminiSafetyNone !== false;
    return {
        source: allowedSource.includes(source.source) ? source.source : 'worldbook',
        shujuku: {
            selectedTables: cleanList(shujuku.selectedTables),
            uncheckedRows: cleanList(shujuku.uncheckedRows),
            hasSelection: shujuku.hasSelection === true,
            columnOverrides,
        },
        worldbook: {
            selectedWorld: String(worldbook.selectedWorld || ''),
            selectedUids: cleanList(worldbook.selectedUids),
            hasSelection: worldbook.hasSelection === true,
        },
        genderFilter: allowedGender.includes(source.genderFilter) ? source.genderFilter : 'all',
        style: allowedStyle.includes(source.style) ? source.style : 'moss',
        splitSetParts: source.splitSetParts === true,
        excludeLongText: source.excludeLongText !== false,
        mode,
        types,
        attachRecent: source.attachRecent === true,
        attachCount,
        tagAvoidOverused: tagDedupMode !== 'off',
        tagDedupMode,
        tagHideScanned: source.tagHideScanned === true,
        tagSourceMode,
        tagRandomCount,
        tagTargetPerType,
        manualBatches,
        manualTagLimit,
        dedupSwitches,
        dedupConfig,
        poseCatMode,
        poseCatIncludeNsfw,
        poseCustomCats,
        poseActorScopeFilter,
        outfitCatMode,
        outfitCatIncludeNsfw,
        outfitCustomCats,
        charRaceMode,
        charExcludeNonhuman,
        charCustomRaces,
        sceneCatMode,
        sceneCustomCats,
        jailbreakEnabled,
        jailbreakPresetId,
        jailbreakCustomPrompt,
        sendGeminiSafetyNone,
    };
}

export const DEDUP_PRESET_THRESHOLDS = Object.freeze({
    loose: 0.78,
    balanced: 0.68,
    strict: 0.58,
});

export function normalizeDedupConfig(input) {
    const src = isPlainObject(input) ? input : {};
    const allowedPresets = ['loose', 'balanced', 'strict'];
    const preset = allowedPresets.includes(src.preset) ? src.preset : 'balanced';
    const rawTh = Number(src.threshold);
    const threshold = Number.isFinite(rawTh)
        ? Math.max(0.5, Math.min(0.9, Math.round(rawTh * 100) / 100))
        : DEDUP_PRESET_THRESHOLDS[preset];
    const customBaseTokens = Array.isArray(src.customBaseTokens)
        ? Array.from(new Set(src.customBaseTokens.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean))).slice(0, 200)
        : [];
    return {
        preset,
        threshold,
        strictOutfitPartIsolation: src.strictOutfitPartIsolation !== false,
        verifyAiDupHit: src.verifyAiDupHit !== false,
        useNameSimilarity: src.useNameSimilarity !== false,
        customBaseTokens,
        autoRemoveDuplicates: src.autoRemoveDuplicates !== false,
        hideDupPreview: src.hideDupPreview === true,
    };
}

export function getExtractPrefs() {
    return normalizeExtractPrefs(getSettings().extractPrefs);
}

export function saveExtractPrefs(patch = {}) {
    const settings = getSettings();
    const current = normalizeExtractPrefs(settings.extractPrefs);
    const next = normalizeExtractPrefs({
        ...current,
        ...patch,
        shujuku: { ...current.shujuku, ...(isPlainObject(patch.shujuku) ? patch.shujuku : {}) },
        worldbook: { ...current.worldbook, ...(isPlainObject(patch.worldbook) ? patch.worldbook : {}) },
        dedupSwitches: { ...current.dedupSwitches, ...(isPlainObject(patch.dedupSwitches) ? patch.dedupSwitches : {}) },
        dedupConfig: { ...current.dedupConfig, ...(isPlainObject(patch.dedupConfig) ? patch.dedupConfig : {}) },
    });
    settings.extractPrefs = next;
    saveSettingsSoon();
    return next;
}

/* ---------------- AI Assistant prefs (v1.12.0) ---------------- */

export function defaultAiAssistantPrefs() {
    return {
        temperature: 0.45,
        maxTokens: 0,
        historyTurns: 8,
        tagLimit: 80,
        styleOverride: 'auto',
        allowSearchRound: true,
        autoSafeCreate: false,
        autoBindCard: true,
        autoGenerateAlias: true,
        sources: {
            tags: true,
            presets: true,
            stCard: false,
            recentChat: false,
            recentCount: 6,
        },
        customSystemInstruction: '',
    };
}

export function normalizeAiAssistantPrefs(input) {
    const def = defaultAiAssistantPrefs();
    const src = isPlainObject(input) ? input : {};
    const srcSources = isPlainObject(src.sources) ? src.sources : {};
    const rawTemp = Number(src.temperature);
    const temperature = Number.isFinite(rawTemp) && rawTemp >= 0 && rawTemp <= 1.2 ? Math.round(rawTemp * 100) / 100 : def.temperature;
    const rawMaxTokens = Number(src.maxTokens);
    let maxTokens = 0;
    if (Number.isFinite(rawMaxTokens) && rawMaxTokens > 0) {
        maxTokens = Math.max(512, Math.min(32768, Math.round(rawMaxTokens)));
    }
    const rawHistory = Number(src.historyTurns);
    const historyTurns = Number.isFinite(rawHistory) ? Math.max(2, Math.min(20, Math.round(rawHistory))) : def.historyTurns;
    const rawTagLimit = Number(src.tagLimit);
    const tagLimit = Number.isFinite(rawTagLimit) ? Math.max(20, Math.min(500, Math.round(rawTagLimit))) : def.tagLimit;
    const allowedStyle = ['auto', 'moss', 'tag', 'anima', 'nai'];
    const rawRecent = Number(srcSources.recentCount);
    return {
        temperature,
        maxTokens,
        historyTurns,
        tagLimit,
        styleOverride: allowedStyle.includes(src.styleOverride) ? src.styleOverride : def.styleOverride,
        allowSearchRound: src.allowSearchRound !== false,
        autoSafeCreate: src.autoSafeCreate === true,
        autoBindCard: src.autoBindCard !== false,
        autoGenerateAlias: src.autoGenerateAlias !== false,
        sources: {
            tags: srcSources.tags !== false,
            presets: srcSources.presets !== false,
            stCard: srcSources.stCard === true,
            recentChat: srcSources.recentChat === true,
            recentCount: Number.isFinite(rawRecent) ? Math.max(1, Math.min(20, Math.round(rawRecent))) : def.sources.recentCount,
        },
        customSystemInstruction: String(src.customSystemInstruction || '').slice(0, 4000),
    };
}

export function getAiAssistantPrefs() {
    const settings = getSettings();
    if (!settings) return normalizeAiAssistantPrefs(null);
    if (!isPlainObject(settings.aiAssistantPrefs)) {
        settings.aiAssistantPrefs = normalizeAiAssistantPrefs(null);
    }
    return settings.aiAssistantPrefs;
}

export function saveAiAssistantPrefs(patch = {}) {
    const settings = getSettings();
    const current = normalizeAiAssistantPrefs(settings.aiAssistantPrefs);
    const next = normalizeAiAssistantPrefs({
        ...current,
        ...(isPlainObject(patch) ? patch : {}),
        sources: {
            ...current.sources,
            ...(isPlainObject(patch?.sources) ? patch.sources : {}),
        },
    });
    settings.aiAssistantPrefs = next;
    saveSettingsSoon();
    notifySettingsChange('ai-assistant-prefs');
    return next;
}

/* ---------------- Database Asset Sync (Shujuku / 绘图资产表) ---------------- */

export function defaultDbSyncSettings() {
    return {
        enabled: true,
        autoTranslateZh: false,
        syncOutfits: true,
        syncScenes: true,
        style: 'auto',
        writeBackToDb: false,
        autoPurgeOldChatDbCharacters: true,
        autoPurgeOldChatDbAssets: false,
    };
}

export function normalizeDbSyncSettings(input) {
    const def = defaultDbSyncSettings();
    const src = isPlainObject(input) ? input : {};
    const allowedStyle = ['auto', 'moss', 'tag', 'anima', 'nai'];
    return {
        enabled: src.enabled !== false,
        autoTranslateZh: src.autoTranslateZh === true,
        syncOutfits: src.syncOutfits !== false,
        syncScenes: src.syncScenes !== false,
        style: allowedStyle.includes(src.style) ? src.style : def.style,
        writeBackToDb: src.writeBackToDb === true,
        autoPurgeOldChatDbCharacters: src.autoPurgeOldChatDbCharacters !== false,
        autoPurgeOldChatDbAssets: src.autoPurgeOldChatDbAssets === true,
    };
}

export function getDbSyncSettings() {
    const settings = getSettings();
    if (!settings) return normalizeDbSyncSettings(null);
    if (!isPlainObject(settings.dbSync)) {
        settings.dbSync = normalizeDbSyncSettings(null);
    }
    return settings.dbSync;
}

export function saveDbSyncSettings(patch = {}) {
    const settings = getSettings();
    const current = normalizeDbSyncSettings(settings.dbSync);
    const next = normalizeDbSyncSettings({
        ...current,
        ...(isPlainObject(patch) ? patch : {}),
    });
    settings.dbSync = next;
    saveSettingsSoon();
    notifySettingsChange('db-sync');
    return next;
}

/* ---------------- Seed 3-state & bookmarks (Batch 2) ---------------- */

export function normalizeSeedMode(mode, legacyLockLastSeed = false) {
    const m = String(mode || '').trim().toLowerCase();
    if (m === 'random' || m === 'lock_last' || m === 'fixed') return m;
    return legacyLockLastSeed ? 'lock_last' : 'random';
}

export function normalizeFixedSeed(raw) {
    const str = String(raw ?? '').trim();
    if (!str) return '';
    if (!/^\d+$/.test(str)) return '';
    const n = Number(str);
    if (!Number.isSafeInteger(n) || n < 0) return '';
    return String(n);
}

export function normalizeSeedBookmarks(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const seed = normalizeFixedSeed(item.seed);
        if (!seed) continue;
        const id = String(item.id || `sb_${seed}_${out.length}`).trim();
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
            id,
            seed,
            label: String(item.label || '').trim().slice(0, 80),
            profileName: String(item.profileName || '').trim().slice(0, 80),
            size: String(item.size || '').trim().slice(0, 40),
            createdAt: Number(item.createdAt) || Date.now(),
        });
        if (out.length >= 100) break;
    }
    return out;
}

export function getSeedBookmarks() {
    const ui = getSettings()?.ui;
    return normalizeSeedBookmarks(ui?.seedBookmarks);
}

export function addSeedBookmark({ seed, label = '', profileName = '', size = '' } = {}) {
    const cleanSeed = normalizeFixedSeed(seed);
    if (!cleanSeed) return null;
    const settings = getSettings();
    const list = normalizeSeedBookmarks(settings.ui?.seedBookmarks);
    const existing = list.find((item) => item.seed === cleanSeed);
    const cleanLabel = String(label || '').trim().slice(0, 80);
    if (existing) {
        if (cleanLabel) existing.label = cleanLabel;
        if (profileName) existing.profileName = String(profileName).trim().slice(0, 80);
        if (size) existing.size = String(size).trim().slice(0, 40);
        settings.ui.seedBookmarks = list;
        saveSettingsSoon();
        notifySettingsChange('seed-bookmarks');
        return existing;
    }
    const entry = {
        id: makeId('sb'),
        seed: cleanSeed,
        label: cleanLabel || `种子 ${cleanSeed.slice(0, 8)}`,
        profileName: String(profileName || '').trim().slice(0, 80),
        size: String(size || '').trim().slice(0, 40),
        createdAt: Date.now(),
    };
    settings.ui.seedBookmarks = [entry, ...list].slice(0, 100);
    saveSettingsSoon();
    notifySettingsChange('seed-bookmarks');
    return entry;
}

export function renameSeedBookmark(id, label = '') {
    const settings = getSettings();
    const list = normalizeSeedBookmarks(settings.ui?.seedBookmarks);
    const target = list.find((item) => item.id === String(id || ''));
    if (!target) return null;
    target.label = String(label || '').trim().slice(0, 80) || `种子 ${target.seed.slice(0, 8)}`;
    settings.ui.seedBookmarks = list;
    saveSettingsSoon();
    notifySettingsChange('seed-bookmarks');
    return target;
}

export function removeSeedBookmark(id) {
    const settings = getSettings();
    const list = normalizeSeedBookmarks(settings.ui?.seedBookmarks);
    const next = list.filter((item) => item.id !== String(id || ''));
    settings.ui.seedBookmarks = next;
    saveSettingsSoon();
    notifySettingsChange('seed-bookmarks');
    return next;
}

export function clearSeedBookmarks() {
    const settings = getSettings();
    settings.ui.seedBookmarks = [];
    saveSettingsSoon();
    notifySettingsChange('seed-bookmarks');
    return [];
}

/* ---------------- Auto cover config (Batch 2) ---------------- */

export function defaultAutoCoverConfig() {
    return {
        enabled: true,
        types: {
            character: true,
            outfit: true,
            outfit_combo: true,
            pose: true,
            scene: true,
            full_combo: true,
        },
        soloOnlyForCharacter: true,
        outfitOnlyPure: false,
        notifyToast: true,
    };
}

export function normalizeAutoCoverConfig(input) {
    const def = defaultAutoCoverConfig();
    const src = isPlainObject(input) ? input : {};
    const srcTypes = isPlainObject(src.types) ? src.types : {};
    return {
        enabled: src.enabled !== false,
        types: {
            character: srcTypes.character !== false,
            outfit: srcTypes.outfit !== false,
            outfit_combo: srcTypes.outfit_combo !== false,
            pose: srcTypes.pose !== false,
            scene: srcTypes.scene !== false,
            full_combo: srcTypes.full_combo !== false,
        },
        soloOnlyForCharacter: src.soloOnlyForCharacter !== false,
        outfitOnlyPure: src.outfitOnlyPure === true,
        notifyToast: src.notifyToast !== false,
    };
}

export function getAutoCoverConfig() {
    const settings = getSettings();
    if (!settings) return defaultAutoCoverConfig();
    if (!isPlainObject(settings.autoCoverConfig)) {
        settings.autoCoverConfig = defaultAutoCoverConfig();
    }
    return normalizeAutoCoverConfig(settings.autoCoverConfig);
}

export function saveAutoCoverConfig(patch = {}) {
    const settings = getSettings();
    const current = normalizeAutoCoverConfig(settings.autoCoverConfig);
    const next = normalizeAutoCoverConfig({
        ...current,
        ...(isPlainObject(patch) ? patch : {}),
        types: {
            ...current.types,
            ...(isPlainObject(patch?.types) ? patch.types : {}),
        },
    });
    settings.autoCoverConfig = next;
    saveSettingsSoon();
    notifySettingsChange('auto-cover-config');
    return next;
}

/* ---------------- Engine rules & transparency center (Batch 2) ---------------- */

export function defaultEngineRules() {
    return {
        atMaxDepth: 2,
        atInsertLang: 'zh',
        atSlotSmartMatch: true,
        atAutoApplyCharLora: true,
        wardrobeWriteUseAt: true,
        softWeightDecay: 0.6,
        bulkCategoryThreshold: 3000,
        undoMaxSteps: 15,
        thumbMaxWidth: 320,
        thumbQuality: 0.78,
    };
}

export function normalizeEngineRules(input) {
    const def = defaultEngineRules();
    const src = isPlainObject(input) ? input : {};
    const rawDepth = Number(src.atMaxDepth);
    const rawDecay = Number(src.softWeightDecay);
    const rawBulk = Number(src.bulkCategoryThreshold);
    const rawUndo = Number(src.undoMaxSteps);
    const rawWidth = Number(src.thumbMaxWidth);
    const rawQual = Number(src.thumbQuality);
    return {
        atMaxDepth: Number.isFinite(rawDepth) ? Math.max(1, Math.min(3, Math.round(rawDepth))) : def.atMaxDepth,
        atInsertLang: src.atInsertLang === 'en' ? 'en' : 'zh',
        atSlotSmartMatch: src.atSlotSmartMatch !== false,
        atAutoApplyCharLora: src.atAutoApplyCharLora !== false,
        wardrobeWriteUseAt: src.wardrobeWriteUseAt !== false,
        softWeightDecay: Number.isFinite(rawDecay) ? Math.max(0.1, Math.min(2.0, Math.round(rawDecay * 100) / 100)) : def.softWeightDecay,
        bulkCategoryThreshold: Number.isFinite(rawBulk) ? Math.max(500, Math.min(10000, Math.round(rawBulk))) : def.bulkCategoryThreshold,
        undoMaxSteps: Number.isFinite(rawUndo) ? Math.max(10, Math.min(50, Math.round(rawUndo))) : def.undoMaxSteps,
        thumbMaxWidth: Number.isFinite(rawWidth) ? Math.max(200, Math.min(640, Math.round(rawWidth))) : def.thumbMaxWidth,
        thumbQuality: Number.isFinite(rawQual) ? Math.max(0.5, Math.min(0.95, Math.round(rawQual * 100) / 100)) : def.thumbQuality,
    };
}

export function getEngineRules() {
    const settings = getSettings();
    if (!settings) return defaultEngineRules();
    if (!isPlainObject(settings.engineRules)) {
        settings.engineRules = defaultEngineRules();
    }
    return normalizeEngineRules(settings.engineRules);
}

export function saveEngineRules(patch = {}) {
    const settings = getSettings();
    const current = normalizeEngineRules(settings.engineRules);
    const next = normalizeEngineRules({
        ...current,
        ...(isPlainObject(patch) ? patch : {}),
    });
    settings.engineRules = next;
    saveSettingsSoon();
    notifySettingsChange('engine-rules');
    return next;
}

export function resetAllEngineRules() {
    const settings = getSettings();
    settings.engineRules = defaultEngineRules();
    settings.autoCoverConfig = defaultAutoCoverConfig();
    settings.extractPrefs = normalizeExtractPrefs({
        ...normalizeExtractPrefs(settings.extractPrefs),
        dedupSwitches: {
            promptOverlap: true,
            charSignature: true,
            outfitComboSubset: true,
            sceneAtmosphere: true,
        },
        dedupConfig: normalizeDedupConfig(null),
        dedupMode: 'balanced',
    });
    if (isPlainObject(settings.ui)) {
        settings.ui.atReplaceEnabled = true;
        settings.ui.directorSoloLock = false;
        settings.ui.smartSlotByCategory = true;
    }
    saveSettingsSoon();
    notifySettingsChange('engine-rules-reset');
    return {
        engineRules: settings.engineRules,
        autoCoverConfig: settings.autoCoverConfig,
        extractPrefs: settings.extractPrefs,
    };
}

/**
 * Explicitly marks the active profile as saved (timestamp + immediate write).
 */
export function saveActiveProfileNow() {
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    profile.updatedAt = nowIso();
    saveSettingsSoon();
    notifySettingsChange('profile-save');
    return profile;
}

function buildDefaultSettings() {
    const sizePresets = deepClone(DEFAULT_SIZE_PRESETS || []);
    const profile = normalizeProfile(
        {
            ...(DEFAULT_PROFILE || {}),
            workflowId: '',
            fixedPresetId: 'fx_default',
            gen: {
                ...(DEFAULT_PROFILE?.gen || {}),
                sizePresetId: (DEFAULT_SIZE_PRESETS || []).find((preset) => preset.width === 832 && preset.height === 1216)?.id || '',
            },
        },
        '默认档案',
    );
    profile.id = 'profile_default';
    const fixedPreset = normalizeFixedPreset({ ...(DEFAULT_FIXED_PRESET || {}), id: 'fx_default' }, '默认');
    const translation = mergeDefaults(DEFAULT_TRANSLATION || { provider: 'llm' }, null);
    const defaultApiProfile = normalizeApiProfile(
        { ...(DEFAULT_API_PROFILE || {}), id: 'api_default', name: '默认 API 配置' },
        '默认 API 配置',
    );
    return {
        schemaVersion: SETTINGS_SCHEMA_VERSION,
        customPrompts: {},
        connection: {
            apiUrl: 'http://127.0.0.1:8188',
            timeoutSec: clampNumber(DEFAULT_PROFILE?.comfyApi?.timeoutSec, 30, 7200, 1800),
            concurrency: clampNumber(DEFAULT_PROFILE?.comfyApi?.concurrency, 1, 10, 2),
        },
        activeProfileId: 'profile_default',
        profiles: { profile_default: profile },
        workflows: {},
        fixedPresets: { fx_default: fixedPreset },
        sizePresets,
        randomRules: normalizeRandomRules(DEFAULT_RANDOM_RULES || { categories: [], mandatory: '', exclude: '' }),
        translation,
        apiProfiles: { [defaultApiProfile.id]: defaultApiProfile },
        activeApiProfileId: defaultApiProfile.id,
        aiRouting: deepClone(DEFAULT_AI_ROUTING),
        aiPromptPreset: normalizeAiPromptPresetSettings(null),
        customKeywords: deepClone(DEFAULT_CUSTOM_KEYWORDS),
        chatIllustration: deepClone(DEFAULT_CHAT_ILLUSTRATION),
        taskProfiles: normalizeTaskProfiles(null),
        packs: {
            mirror: 'raw',
            customPrefix: '',
        },
        capabilities: {
            apiUrl: '',
            fetchedAt: 0,
            models: [],
            checkpoints: [],
            unets: [],
            samplers: [],
            schedulers: [],
            vaes: [],
            clips: [],
            loras: [],
        },
        ui: {
            theme: 'dark',
            sidebarCollapsed: false,
            activeTab: 'workbench',
            tagSize: 'md',
            showTagDelete: true,
            editorMode: 'blocks',
            editorModeUserPicked: false,
            directorStyle: 'moss',
            directorSoloLock: false,
            directorInputMode: 'translate',
            libraryCollapsed: false,
            showTagImages: true,
            autoAddSearch: false,
            autoMatch: true,
            previewCollapsed: false,
            aiChatCount: 6,
            editMode: false,
            glossaryCollapsed: false,
            wardrobeTab: 'characters',
            wardrobeAssetTab: 'outfits',
            wardrobeCharsCollapsed: false,
            wardrobeAssetsCollapsed: false,
            wardrobeQuickCollapsed: false,
            slotHeights: {},
            collapsedSections: {},
            outfitSourceTab: 'closet',
            activeCharacterId: '',
            characterGenderFilter: 'all',
            characterStyleFilter: 'all',
            characterCardScope: 'current',
            characterSourceFilter: 'all',
            storyPromptStyle: 'moss',
            storyPromptAutoCharacter: true,
            storyPromptAutoOutfit: false,
            storyPromptMatchScope: 'card-first',
            activeOutfitPart: 'all',
            globalServiceCollapsed: false,
            globalServiceTab: 'ai',
            settingsTab: 'services',
            historyCharacterFilter: 'all',
            activeCharacterTab: 'profile',
            atReplaceEnabled: true,
            outfitRandomUseAt: true,
            outfitRandomIncludeNsfw: false,
            sceneRandomMode: 'library',
            sceneRandomPoseCount: 1,
            sceneRandomSceneCount: 1,
            sceneRandomIncludeNsfw: false,
            sceneRandomMatchActor: true,
            smartSlotByCategory: true,
            lastSeed: -1,
            lockLastSeed: false,
            seedMode: 'random',
            fixedSeed: '',
            seedBookmarks: [],
            sceneRandomMagic: false,
            sceneRandomNsfw: false,
        },
        extractPrefs: normalizeExtractPrefs(null),
        aiAssistantPrefs: normalizeAiAssistantPrefs(null),
        dbSync: normalizeDbSyncSettings(null),
        autoCoverConfig: defaultAutoCoverConfig(),
        engineRules: defaultEngineRules(),
        dynamicState: deepClone(DEFAULT_DYNAMIC_STATE || {}),
        worldWorkspaces: deepClone(DEFAULT_WORLD_WORKSPACES || []),
        activeWorkspaceId: '',
        rpFloatWindow: deepClone(DEFAULT_RP_FLOAT_WINDOW || {}),
        storage: deepClone(DEFAULT_STORAGE_POLICY || {}),
        draft: {
            text: '',
        },
    };
}

/* -------------------------------------------------------------------------- */
/* v2.5.0 settings normalizers: dynamic state / world workspaces / RP window   */
/* -------------------------------------------------------------------------- */

export function normalizeDynamicStateSettings(input) {
    const src = isPlainObject(input) ? input : {};
    return {
        enabled: src.enabled === true,
        emotion: src.emotion !== false,
        environment: src.environment !== false,
        damage: src.damage !== false,
        physiology: src.physiology !== false,
        pregnancy: src.pregnancy !== false,
        phoneRemoteToy: src.phoneRemoteToy === true,
        chatFallback: src.chatFallback !== false,
    };
}

export function normalizeRpFloatWindowSettings(input) {
    const src = isPlainObject(input) ? input : {};
    const pos = (src.position || src.edge) === 'left' ? 'left' : 'right';
    const opNum = Number(src.opacity);
    const opacity = Number.isFinite(opNum) ? Math.max(0.3, Math.min(1, Math.round(opNum * 100) / 100)) : 0.92;
    const x = Number.isFinite(Number(src.x)) && src.x !== null && src.x !== '' ? Math.round(Number(src.x)) : null;
    const y = Number.isFinite(Number(src.y)) && src.y !== null && src.y !== '' ? Math.round(Number(src.y)) : null;
    return {
        enabled: src.enabled === true,
        collapsed: src.collapsed !== false,
        position: pos,
        edge: pos,
        opacity,
        x,
        y,
    };
}

export function normalizeStoragePolicy(input) {
    const src = isPlainObject(input) ? input : {};
    const idleRaw = src.autoFreeMemoryIdleMinutes !== undefined ? src.autoFreeMemoryIdleMinutes : src.idleFreeVramMinutes;
    const idle = Number(idleRaw);
    const cand = Number(src.candidateCount);
    const persist = src.persistImagesToDisk !== undefined ? src.persistImagesToDisk === true : src.saveImagesToDisk === true;
    return {
        persistImagesToDisk: persist,
        autoFreeMemoryIdleMinutes: Number.isFinite(idle) ? Math.max(0, Math.min(240, Math.round(idle))) : 0,
        candidateCount: [1, 2, 4, 6].includes(Math.round(cand)) ? Math.round(cand) : 1,
    };
}

export function normalizeWorldWorkspaces(input) {
    const list = Array.isArray(input) && input.length ? input : deepClone(DEFAULT_WORLD_WORKSPACES || []);
    const seen = new Set();
    const out = [];
    const parseList = (val) => {
        if (Array.isArray(val)) return val.map((x) => String(x || '').trim()).filter(Boolean);
        if (typeof val === 'string') return val.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
        return [];
    };
    for (const raw of list) {
        if (!isPlainObject(raw)) continue;
        const id = String(raw.id || makeId('world')).trim() || makeId('world');
        if (seen.has(id)) continue;
        seen.add(id);
        const name = String(raw.name || '自定义世界观').trim() || '自定义世界观';
        const allowedThemes = ['modern', 'ancient', 'fantasy', 'scifi', 'campus', 'fanwork', 'other', 'all'];
        const theme = allowedThemes.includes(raw.worldTheme) ? raw.worldTheme : 'other';
        const allowedStyles = ['moss', 'tag', 'anima', 'nai'];
        const hasKw = raw.cardKeywords !== undefined;
        const hasBound = raw.boundCards !== undefined;
        const syncedCards = Array.from(new Set(
            hasKw && !hasBound
                ? parseList(raw.cardKeywords)
                : (!hasKw && hasBound
                    ? parseList(raw.boundCards)
                    : [...parseList(raw.cardKeywords), ...parseList(raw.boundCards)]),
        ));
        const dailyProfileId = String(raw.dailyProfileId !== undefined && raw.dailyProfileId !== '' ? raw.dailyProfileId : (raw.profileId || '')).trim();
        out.push({
            id,
            name,
            builtin: raw.builtin === true,
            worldTheme: theme === 'all' ? 'other' : theme,
            dailyProfileId,
            nsfwProfileId: String(raw.nsfwProfileId || '').trim(),
            promptStyle: allowedStyles.includes(raw.promptStyle) ? raw.promptStyle : 'moss',
            cardKeywords: [...syncedCards],
            boundCards: [...syncedCards],
            updatedAt: raw.updatedAt || nowIso(),
        });
    }
    // Always keep the 4 built-in presets available, while preserving user edits to them.
    for (const builtin of DEFAULT_WORLD_WORKSPACES || []) {
        if (!out.some((item) => item.id === builtin.id)) {
            const cloned = deepClone(builtin);
            const cards = Array.from(new Set([...parseList(cloned.cardKeywords), ...parseList(cloned.boundCards)]));
            out.push({
                ...cloned,
                dailyProfileId: String(cloned.dailyProfileId || cloned.profileId || '').trim(),
                nsfwProfileId: String(cloned.nsfwProfileId || '').trim(),
                cardKeywords: [...cards],
                boundCards: [...cards],
                updatedAt: nowIso(),
            });
        }
    }
    return out;
}

function saveContextSettings() {
    const ctx = getStoreContext();
    try {
        ctx?.saveSettingsDebounced?.();
    } catch {
        // SillyTavern is not available (tests / early bootstrap).
    }
}

export function saveSettingsSoon() {
    saveContextSettings();
}

function notifySettingsChange(type = 'settings') {
    try {
        profileEvents.dispatchEvent(new CustomEvent('change', { detail: { type } }));
    } catch {
        // EventTarget is always available in SillyTavern; ignore exotic hosts.
    }
}

function ensureUniqueName(baseName, existingNames) {
    const base = String(baseName || '未命名').trim() || '未命名';
    if (!existingNames.includes(base)) return base;
    let index = 2;
    while (existingNames.includes(`${base} ${index}`)) index += 1;
    return `${base} ${index}`;
}

function getExistingNames(collection, excludeId = '') {
    return Object.values(collection || {})
        .filter((item) => item && item.id !== excludeId)
        .map((item) => String(item.name || ''));
}

function ensureActiveReferences(settings) {
    const profiles = settings.profiles;
    const profileIds = Object.keys(profiles);
    if (!profileIds.length) {
        const fallback = normalizeProfile(DEFAULT_PROFILE, '默认档案');
        fallback.id = 'profile_default';
        profiles[fallback.id] = fallback;
        settings.activeProfileId = fallback.id;
    }
    if (!profiles[settings.activeProfileId]) {
        settings.activeProfileId = profileIds[0] || Object.keys(profiles)[0];
    }
    for (const profile of Object.values(profiles)) {
        if (!profile.workflowId || !settings.workflows[profile.workflowId]) {
            profile.workflowId = Object.keys(settings.workflows)[0] || '';
        }
        if (!profile.fixedPresetId || !settings.fixedPresets[profile.fixedPresetId]) {
            profile.fixedPresetId = Object.keys(settings.fixedPresets)[0] || '';
        }
    }
    if (!Object.keys(settings.fixedPresets).length) {
        const fixed = normalizeFixedPreset({ ...DEFAULT_FIXED_PRESET, id: 'fx_default' }, '默认');
        settings.fixedPresets[fixed.id] = fixed;
    }
    return settings;
}

function normalizeCollapsedSections(input) {
    const src = isPlainObject(input) ? input : {};
    const out = {};
    for (const [k, v] of Object.entries(src)) {
        if (typeof k === 'string' && k) out[k] = v === true;
    }
    return out;
}

export function initSettings({ force = false } = {}) {
    const ctx = getStoreContext();
    const defaults = buildDefaultSettings();
    if (!ctx?.extensionSettings) {
        const previous = fallbackSettings;
        fallbackSettings = mergeDefaults(defaults, fallbackSettings);
        ensureActiveReferences(fallbackSettings);
        ensureApiProfiles(fallbackSettings, previous, {
            seedFromTranslation: !previous || !isPlainObject(previous.apiProfiles) || !Object.keys(previous.apiProfiles).length,
        });
        initialized = true;
        return fallbackSettings;
    }
    const current = ctx.extensionSettings[MODULE_NAME];
    const before = deepClone(current || {});
    const merged = mergeDefaults(defaults, current);

    // Default profiles, workflows and fixed presets must not reappear after the
    // user deletes them. Preserve non-empty user collections and only merge the
    // per-item shape (so later-added fields still receive defaults).
    if (isPlainObject(current?.profiles) && Object.keys(current.profiles).length) {
        merged.profiles = {};
        for (const [id, profile] of Object.entries(current.profiles)) {
            merged.profiles[id] = normalizeProfile({ ...mergeDefaults(DEFAULT_PROFILE, profile), id, name: profile?.name }, profile?.name);
        }
    }
    if (isPlainObject(current?.workflows) && Object.keys(current.workflows).length) {
        merged.workflows = {};
        for (const [id, workflow] of Object.entries(current.workflows)) {
            const source = isPlainObject(workflow) ? workflow : {};
            merged.workflows[id] = normalizeWorkflowPreset({ ...source, id }, source.name || '工作流');
        }
    }
    if (isPlainObject(current?.fixedPresets) && Object.keys(current.fixedPresets).length) {
        merged.fixedPresets = {};
        for (const [id, fixed] of Object.entries(current.fixedPresets)) {
            merged.fixedPresets[id] = normalizeFixedPreset({ ...fixed, id }, fixed?.name || '默认');
        }
    }
    if (Array.isArray(current?.sizePresets) && current.sizePresets.length) {
        merged.sizePresets = current.sizePresets;
    }
    // Random rules are normalized separately so legacy flat configs
    // ({ categories, mandatory, exclude }) migrate into template form.
    merged.randomRules = normalizeRandomRules(
        isPlainObject(current?.randomRules) ? current.randomRules : merged.randomRules,
    );
    // Global AI / secondary API settings: fills new fields while preserving
    // legacy apiUrl / apiKey / model / systemPrompt / provider.
    merged.translation = normalizeTranslationSettings(merged.translation);
    // Saved API profiles: migrate the existing translation settings into the
    // first profile when upgrading from a build without apiProfiles.
    ensureApiProfiles(merged, current, {
        seedFromTranslation: !isPlainObject(current?.apiProfiles) || !Object.keys(current.apiProfiles).length,
    });
    merged.aiRouting = normalizeAiRouting(current?.aiRouting ?? merged.aiRouting);
    merged.aiPromptPreset = normalizeAiPromptPresetSettings(current?.aiPromptPreset ?? merged.aiPromptPreset);
    merged.customKeywords = normalizeCustomKeywords(current?.customKeywords ?? merged.customKeywords);
    merged.chatIllustration = normalizeChatIllustrationSettings(current?.chatIllustration ?? merged.chatIllustration);
    merged.taskProfiles = normalizeTaskProfiles(current?.taskProfiles ?? merged.taskProfiles);
    merged.extractPrefs = normalizeExtractPrefs(current?.extractPrefs ?? merged.extractPrefs);
    merged.aiAssistantPrefs = normalizeAiAssistantPrefs(current?.aiAssistantPrefs ?? merged.aiAssistantPrefs);
    merged.dbSync = normalizeDbSyncSettings(current?.dbSync ?? merged.dbSync);
    merged.autoCoverConfig = normalizeAutoCoverConfig(current?.autoCoverConfig ?? merged.autoCoverConfig);
    merged.engineRules = normalizeEngineRules(current?.engineRules ?? merged.engineRules);
    merged.dynamicState = normalizeDynamicStateSettings(current?.dynamicState ?? merged.dynamicState);
    merged.worldWorkspaces = normalizeWorldWorkspaces(current?.worldWorkspaces ?? merged.worldWorkspaces);
    merged.rpFloatWindow = normalizeRpFloatWindowSettings(current?.rpFloatWindow ?? merged.rpFloatWindow);
    merged.storage = normalizeStoragePolicy(current?.storage ?? merged.storage);
    if (typeof merged.activeWorkspaceId !== 'string') merged.activeWorkspaceId = '';
    if (isPlainObject(merged.ui)) {
        merged.ui.seedMode = normalizeSeedMode(current?.ui?.seedMode ?? merged.ui.seedMode, Boolean(current?.ui?.lockLastSeed ?? merged.ui.lockLastSeed));
        merged.ui.lockLastSeed = merged.ui.seedMode === 'lock_last';
        merged.ui.fixedSeed = normalizeFixedSeed(current?.ui?.fixedSeed ?? merged.ui.fixedSeed);
        merged.ui.seedBookmarks = normalizeSeedBookmarks(current?.ui?.seedBookmarks ?? merged.ui.seedBookmarks);
        merged.ui.collapsedSections = normalizeCollapsedSections(current?.ui?.collapsedSections ?? merged.ui.collapsedSections);
    }
    const settings = ensureActiveReferences(merged);
    settings.schemaVersion = SETTINGS_SCHEMA_VERSION;
    ctx.extensionSettings[MODULE_NAME] = settings;
    const changed = force || JSON.stringify(before) !== JSON.stringify(settings);
    initialized = true;
    if (changed) {
        saveSettingsSoon();
        notifySettingsChange('init');
    }
    return settings;
}

export function getSettings() {
    if (!initialized) {
        return initSettings();
    }
    const ctx = getStoreContext();
    if (ctx?.extensionSettings) {
        return ctx.extensionSettings[MODULE_NAME];
    }
    return fallbackSettings;
}

export function getConnection() {
    return getSettings().connection;
}

export function updateConnection(patch = {}) {
    const settings = getSettings();
    settings.connection = { ...settings.connection, ...patch };
    settings.connection.concurrency = clampNumber(settings.connection.concurrency, 1, 10, 2);
    settings.connection.timeoutSec = clampNumber(settings.connection.timeoutSec, 30, 7200, 1800);
    saveSettingsSoon();
    notifySettingsChange('connection');
    return settings.connection;
}

export function getProfiles() {
    return getSettings().profiles;
}

export function getActiveProfile() {
    const settings = getSettings();
    return settings.profiles[settings.activeProfileId] || Object.values(settings.profiles)[0] || null;
}

export function getProfile(profileId) {
    return getSettings().profiles[profileId] || null;
}

export function setActiveProfile(profileId) {
    const settings = getSettings();
    if (!settings.profiles[profileId]) {
        throw new Error('找不到这个配置档案。');
    }
    settings.activeProfileId = profileId;
    saveSettingsSoon();
    notifySettingsChange('active-profile');
    return settings.profiles[profileId];
}

export function createProfile(name = '新配置档案', { sourceProfileId = '', activate = true } = {}) {
    const settings = getSettings();
    const source = settings.profiles[sourceProfileId] || getActiveProfile();
    const existingNames = getExistingNames(settings.profiles);
    const profile = normalizeProfile(
        {
            ...(source ? deepClone(source) : deepClone(DEFAULT_PROFILE)),
            id: makeId('profile'),
            name: ensureUniqueName(name, existingNames),
        },
        name,
    );
    profile.id = profile.id || makeId('profile');
    profile.loras = profile.loras.map((lora) => ({ ...lora, id: makeId('lora') }));
    settings.profiles[profile.id] = profile;
    if (activate) settings.activeProfileId = profile.id;
    saveSettingsSoon();
    notifySettingsChange('profile-create');
    return profile;
}

export function duplicateProfile(profileId, name = '') {
    const source = getProfile(profileId);
    if (!source) throw new Error('找不到要复制的配置档案。');
    const settings = getSettings();
    const existingNames = getExistingNames(settings.profiles);
    const baseName = name || `${source.name} 副本`;
    const profile = normalizeProfile(
        {
            ...deepClone(source),
            id: makeId('profile'),
            name: ensureUniqueName(baseName, existingNames),
        },
        baseName,
    );
    profile.id = profile.id || makeId('profile');
    profile.loras = profile.loras.map((lora) => ({ ...lora, id: makeId('lora') }));
    settings.profiles[profile.id] = profile;
    settings.activeProfileId = profile.id;
    saveSettingsSoon();
    notifySettingsChange('profile-duplicate');
    return profile;
}

export function renameProfile(profileId, name) {
    const settings = getSettings();
    const profile = settings.profiles[profileId];
    if (!profile) throw new Error('找不到这个配置档案。');
    const clean = String(name || '').trim();
    if (!clean) throw new Error('配置档案名不能为空。');
    const existingNames = getExistingNames(settings.profiles, profileId);
    if (existingNames.includes(clean)) {
        throw new Error('已经存在同名配置档案。');
    }
    profile.name = clean;
    saveSettingsSoon();
    notifySettingsChange('profile-rename');
    return profile;
}

export function deleteProfile(profileId) {
    const settings = getSettings();
    const ids = Object.keys(settings.profiles);
    if (!settings.profiles[profileId]) throw new Error('找不到这个配置档案。');
    if (ids.length <= 1) throw new Error('至少要保留一个配置档案。');
    delete settings.profiles[profileId];
    if (settings.activeProfileId === profileId) {
        settings.activeProfileId = Object.keys(settings.profiles)[0];
    }
    saveSettingsSoon();
    notifySettingsChange('profile-delete');
}

export function updateActiveProfile(patch = {}) {
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    Object.assign(profile, patch);
    saveSettingsSoon();
    notifySettingsChange('profile-update');
    return profile;
}

export function updateProfileGen(patch = {}) {
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    profile.gen = { ...profile.gen, ...patch };
    saveSettingsSoon();
    notifySettingsChange('gen-update');
    return profile;
}

export function exportProfileBundle(profileId = '') {
    const settings = getSettings();
    const profile = settings.profiles[profileId || settings.activeProfileId];
    if (!profile) throw new Error('找不到要导出的配置档案。');
    const workflow = settings.workflows[profile.workflowId] || null;
    const fixedPreset = settings.fixedPresets[profile.fixedPresetId] || null;
    return {
        schemaVersion: 1,
        type: 'st-comfy-prompt-studio-profile',
        exportedAt: nowIso(),
        profile: deepClone(profile),
        workflow: workflow ? deepClone(workflow) : null,
        fixedPreset: fixedPreset ? deepClone(fixedPreset) : null,
    };
}

export function importProfileBundle(input, { activate = true } = {}) {
    if (!isPlainObject(input)) throw new Error('配置档案 JSON 格式不正确。');
    const rawProfile = isPlainObject(input.profile) ? input.profile : input;
    if (!isPlainObject(rawProfile)) throw new Error('配置档案 JSON 缺少 profile 对象。');
    const settings = getSettings();
    const profile = normalizeProfile(rawProfile, String(rawProfile.name || '导入档案'));
    profile.id = makeId('profile');
    profile.name = ensureUniqueName(profile.name, getExistingNames(settings.profiles));

    let workflow = null;
    if (isPlainObject(input.workflow) && isPlainObject(input.workflow.json || input.workflow)) {
        const source = input.workflow.json ? input.workflow : { name: '导入工作流', json: input.workflow };
        workflow = normalizeWorkflowPreset(
            {
                ...source,
                id: makeId('wf'),
                name: ensureUniqueName(String(source.name || '导入工作流'), getExistingNames(settings.workflows)),
            },
            '导入工作流',
        );
        settings.workflows[workflow.id] = workflow;
        profile.workflowId = workflow.id;
    } else {
        profile.workflowId = Object.keys(settings.workflows)[0] || '';
    }

    let fixed = null;
    if (isPlainObject(input.fixedPreset)) {
        fixed = normalizeFixedPreset(
            {
                ...input.fixedPreset,
                id: makeId('fx'),
                name: ensureUniqueName(String(input.fixedPreset.name || '导入固定词'), getExistingNames(settings.fixedPresets)),
            },
            '导入固定词',
        );
        settings.fixedPresets[fixed.id] = fixed;
        profile.fixedPresetId = fixed.id;
    } else {
        profile.fixedPresetId = Object.keys(settings.fixedPresets)[0] || '';
    }

    profile.loras = profile.loras.map((lora) => ({ ...lora, id: makeId('lora') }));
    settings.profiles[profile.id] = profile;
    if (activate) settings.activeProfileId = profile.id;
    saveSettingsSoon();
    notifySettingsChange('profile-import');
    return profile;
}

/* -------------------------------------------------------------------------- */
/* Workflow presets                                                           */
/* -------------------------------------------------------------------------- */

export function getWorkflows() {
    return getSettings().workflows;
}

export function getWorkflow(workflowId) {
    return getSettings().workflows[workflowId] || null;
}

export function getActiveWorkflow() {
    const profile = getActiveProfile();
    return profile ? getWorkflow(profile.workflowId) : null;
}

export function createWorkflow(name = '新工作流', json = null, { assignToActive = true } = {}) {
    const settings = getSettings();
    if (json === null || json === undefined) {
        throw new Error('当前版本不内置示例工作流。请导入 ComfyUI 导出的 API Format JSON。');
    }
    const sourceJson = json;
    const validation = validateWorkflowJson(sourceJson, { allowUiFormat: false });
    if (!validation.ok) {
        throw new Error(validation.error);
    }
    const existingNames = getExistingNames(settings.workflows);
    const preset = normalizeWorkflowPreset(
        {
            id: makeId('wf'),
            name: ensureUniqueName(name, existingNames),
            json: validation.workflow,
        },
        name,
    );
    preset.id = preset.id || makeId('wf');
    settings.workflows[preset.id] = preset;
    if (assignToActive) {
        const profile = getActiveProfile();
        if (profile) profile.workflowId = preset.id;
    }
    saveSettingsSoon();
    notifySettingsChange('workflow-create');
    return preset;
}

export function saveWorkflow(workflowId, name = null, json = null) {
    const settings = getSettings();
    const preset = settings.workflows[workflowId];
    if (!preset) throw new Error('找不到这个工作流预设。');
    if (name !== null && name !== undefined) {
        const cleanName = String(name).trim();
        if (!cleanName) throw new Error('工作流名称不能为空。');
        const existingNames = getExistingNames(settings.workflows, workflowId);
        if (existingNames.includes(cleanName)) throw new Error('已经存在同名工作流预设。');
        preset.name = cleanName;
    }
    if (json !== null && json !== undefined) {
        const validation = validateWorkflowJson(json, { allowUiFormat: false });
        if (!validation.ok) throw new Error(validation.error);
        preset.json = validation.workflow;
    }
    preset.updatedAt = nowIso();
    saveSettingsSoon();
    notifySettingsChange('workflow-save');
    return preset;
}

export function importWorkflow(name, json, { assignToActive = true } = {}) {
    const validation = validateWorkflowJson(json, { allowUiFormat: false });
    if (!validation.ok) throw new Error(validation.error);
    return createWorkflow(name || '导入工作流', validation.workflow, { assignToActive });
}

export function deleteWorkflow(workflowId) {
    const settings = getSettings();
    if (!settings.workflows[workflowId]) throw new Error('找不到这个工作流预设。');
    delete settings.workflows[workflowId];
    for (const profile of Object.values(settings.profiles)) {
        if (profile.workflowId === workflowId) {
            profile.workflowId = Object.keys(settings.workflows)[0] || '';
        }
    }
    saveSettingsSoon();
    notifySettingsChange('workflow-delete');
}

/* -------------------------------------------------------------------------- */
/* Fixed prompt presets                                                       */
/* -------------------------------------------------------------------------- */

export function getFixedPresets() {
    return getSettings().fixedPresets;
}

export function getFixedPreset(fixedId) {
    return getSettings().fixedPresets[fixedId] || null;
}

export function getActiveFixedPreset() {
    const profile = getActiveProfile();
    return profile ? getFixedPreset(profile.fixedPresetId) : null;
}

export function createFixedPreset(name = '新固定词预设', { sourceId = '', assignToActive = true } = {}) {
    const settings = getSettings();
    const source = settings.fixedPresets[sourceId] || getActiveFixedPreset();
    const existingNames = getExistingNames(settings.fixedPresets);
    const preset = normalizeFixedPreset(
        {
            ...(source ? deepClone(source) : deepClone(DEFAULT_FIXED_PRESET)),
            id: makeId('fx'),
            name: ensureUniqueName(name, existingNames),
            createdAt: nowIso(),
            updatedAt: nowIso(),
        },
        name,
    );
    preset.id = preset.id || makeId('fx');
    settings.fixedPresets[preset.id] = preset;
    if (assignToActive) {
        const profile = getActiveProfile();
        if (profile) profile.fixedPresetId = preset.id;
    }
    saveSettingsSoon();
    notifySettingsChange('fixed-create');
    return preset;
}

export function saveFixedPreset(fixedId, patch = {}) {
    const settings = getSettings();
    const existing = settings.fixedPresets[fixedId];
    if (!existing) throw new Error('找不到这个固定提示词预设。');
    if (patch.name !== undefined) {
        const cleanName = String(patch.name || '').trim();
        if (!cleanName) throw new Error('固定词预设名不能为空。');
        const existingNames = getExistingNames(settings.fixedPresets, fixedId);
        if (existingNames.includes(cleanName)) throw new Error('已经存在同名固定词预设。');
    }
    const updated = normalizeFixedPreset({ ...existing, ...patch, id: fixedId }, existing.name);
    updated.createdAt = existing.createdAt || nowIso();
    updated.updatedAt = nowIso();
    settings.fixedPresets[fixedId] = updated;
    saveSettingsSoon();
    notifySettingsChange('fixed-save');
    return updated;
}

export function renameFixedPreset(fixedId, name) {
    return saveFixedPreset(fixedId, { name });
}

export function deleteFixedPreset(fixedId) {
    const settings = getSettings();
    if (!settings.fixedPresets[fixedId]) throw new Error('找不到这个固定词预设。');
    if (Object.keys(settings.fixedPresets).length <= 1) throw new Error('至少要保留一个固定词预设。');
    delete settings.fixedPresets[fixedId];
    for (const profile of Object.values(settings.profiles)) {
        if (profile.fixedPresetId === fixedId) {
            profile.fixedPresetId = Object.keys(settings.fixedPresets)[0] || '';
        }
    }
    saveSettingsSoon();
    notifySettingsChange('fixed-delete');
}

export function setActiveFixedPreset(fixedId) {
    const settings = getSettings();
    if (!settings.fixedPresets[fixedId]) throw new Error('找不到这个固定词预设。');
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    profile.fixedPresetId = fixedId;
    saveSettingsSoon();
    notifySettingsChange('fixed-active');
    return settings.fixedPresets[fixedId];
}

/* -------------------------------------------------------------------------- */
/* Size presets / tags / rules                                                 */
/* -------------------------------------------------------------------------- */

export function getSizePresets() {
    return getSettings().sizePresets;
}

export function addSizePreset(label, width, height) {
    const settings = getSettings();
    const cleanLabel = String(label || '').trim();
    const w = clampNumber(width, 64, 8192, 0);
    const h = clampNumber(height, 64, 8192, 0);
    if (!cleanLabel) throw new Error('尺寸预设名称不能为空。');
    if (!w || !h) throw new Error('宽高必须是 64 到 8192 之间的数字。');
    const preset = {
        id: makeId('size'),
        label: cleanLabel,
        width: Math.round(w),
        height: Math.round(h),
    };
    settings.sizePresets.push(preset);
    saveSettingsSoon();
    notifySettingsChange('size-create');
    return preset;
}

export function deleteSizePreset(sizeId) {
    const settings = getSettings();
    if (settings.sizePresets.length <= 1) throw new Error('至少要保留一个尺寸预设。');
    const index = settings.sizePresets.findIndex((item) => item.id === sizeId);
    if (index < 0) throw new Error('找不到这个尺寸预设。');
    settings.sizePresets.splice(index, 1);
    saveSettingsSoon();
    notifySettingsChange('size-delete');
}

export function getRandomRules() {
    return getSettings().randomRules;
}

export function saveRandomRules(rules) {
    const settings = getSettings();
    settings.randomRules = normalizeRandomRules(rules || {});
    saveSettingsSoon();
    notifySettingsChange('random-rules');
    return settings.randomRules;
}

export function getTranslationSettings() {
    return getSettings().translation;
}

/**
 * Normalizes the global AI / secondary API settings while keeping every field
 * the user already saved in older versions (apiUrl / apiKey / model /
 * systemPrompt / provider). Unknown extra keys are preserved.
 */
export function normalizeTranslationSettings(input) {
    const raw = isPlainObject(input) ? input : {};
    const defaults = DEFAULT_TRANSLATION || {};
    const models = Array.isArray(raw.models)
        ? Array.from(new Set(raw.models.map((item) => String(item ?? '').trim()).filter(Boolean)))
        : [];
    return {
        ...raw,
        provider: raw.provider === 'api' ? 'api' : 'llm',
        apiUrl: String(raw.apiUrl ?? defaults.apiUrl ?? ''),
        apiKey: String(raw.apiKey ?? ''),
        model: String(raw.model ?? ''),
        systemPrompt: String(raw.systemPrompt ?? defaults.systemPrompt ?? ''),
        pathMode: ['auto', 'none', 'v1'].includes(raw.pathMode) ? raw.pathMode : 'auto',
        apiPathStyle: ['none', 'v1'].includes(raw.apiPathStyle) ? raw.apiPathStyle : '',
        fallbackToLLM: raw.fallbackToLLM === true,
        stream: raw.stream !== false,
        sendSafetySettings: raw.sendSafetySettings !== false,
        thinkingMode: ['auto', 'off', 'low', 'medium', 'high'].includes(raw.thinkingMode) ? raw.thinkingMode : 'auto',
        maxTokens: clampNumber(raw.maxTokens, 64, 32768, Number(defaults.maxTokens) || 2048),
        temperature: clampNumber(raw.temperature, 0, 2, Number.isFinite(Number(defaults.temperature)) ? Number(defaults.temperature) : 0.3),
        timeoutSec: clampNumber(raw.timeoutSec, 5, 600, Number(defaults.timeoutSec) || 180),
        models,
        modelsFetchedAt: Number.isFinite(Number(raw.modelsFetchedAt)) ? Number(raw.modelsFetchedAt) : 0,
    };
}

export function saveTranslationSettings(patch) {
    const settings = getSettings();
    settings.translation = normalizeTranslationSettings({ ...settings.translation, ...(patch || {}) });
    syncActiveApiProfile();
    saveSettingsSoon();
    notifySettingsChange('translation');
    return settings.translation;
}

/* -------------------------------------------------------------------------- */
/* API profiles (saved global AI / secondary API configurations)              */
/* -------------------------------------------------------------------------- */

/**
 * Normalizes one API profile. Accepts both the saved profile shape
 * (cachedModels / detectedPathMode / recentChatCount / fallbackToStLlm) and the
 * live translation shape (models / apiPathStyle / aiChatCount / fallbackToLLM)
 * so legacy settings migrate without losing any field.
 */
export function normalizeApiProfile(input, fallbackName = '默认 API 配置') {
    const raw = isPlainObject(input) ? input : {};
    const defaults = DEFAULT_API_PROFILE || {};
    const modelsRaw = raw.cachedModels ?? raw.models;
    const detectedRaw = raw.detectedPathMode ?? raw.apiPathStyle;
    const recentRaw = raw.recentChatCount ?? raw.aiChatCount;
    const fallbackRaw = raw.fallbackToStLlm ?? raw.fallbackToLLM;
    const cachedModels = Array.isArray(modelsRaw)
        ? Array.from(new Set(modelsRaw.map((item) => String(item ?? '').trim()).filter(Boolean)))
        : [];
    return {
        id: typeof raw.id === 'string' && raw.id ? raw.id : makeId('api'),
        name: String(raw.name || fallbackName).trim() || fallbackName,
        provider: raw.provider === 'api' ? 'api' : 'llm',
        apiUrl: String(raw.apiUrl ?? defaults.apiUrl ?? ''),
        pathMode: ['auto', 'none', 'v1'].includes(raw.pathMode) ? raw.pathMode : 'auto',
        detectedPathMode: ['none', 'v1'].includes(detectedRaw) ? detectedRaw : '',
        apiKey: String(raw.apiKey ?? ''),
        model: String(raw.model ?? ''),
        cachedModels,
        stream: raw.stream !== false,
        sendSafetySettings: raw.sendSafetySettings !== false,
        thinkingMode: ['auto', 'off', 'low', 'medium', 'high'].includes(raw.thinkingMode) ? raw.thinkingMode : 'auto',
        maxTokens: clampNumber(raw.maxTokens, 64, 32768, Number(defaults.maxTokens) || 2048),
        temperature: clampNumber(raw.temperature, 0, 2, Number.isFinite(Number(defaults.temperature)) ? Number(defaults.temperature) : 0.3),
        timeoutSec: clampNumber(raw.timeoutSec, 5, 600, Number(defaults.timeoutSec) || 180),
        recentChatCount: clampNumber(recentRaw, 1, 30, Number(defaults.recentChatCount) || 6),
        systemPrompt: String(raw.systemPrompt ?? defaults.systemPrompt ?? ''),
        fallbackToStLlm: fallbackRaw === true,
    };
}

function buildApiProfileFromLive(settings, overrides = {}) {
    const tr = normalizeTranslationSettings(settings.translation);
    return normalizeApiProfile(
        {
            ...overrides,
            provider: tr.provider,
            apiUrl: tr.apiUrl,
            pathMode: tr.pathMode,
            detectedPathMode: tr.apiPathStyle,
            apiKey: tr.apiKey,
            model: tr.model,
            cachedModels: tr.models,
            stream: tr.stream,
            sendSafetySettings: tr.sendSafetySettings,
            thinkingMode: tr.thinkingMode,
            maxTokens: tr.maxTokens,
            temperature: tr.temperature,
            timeoutSec: tr.timeoutSec,
            recentChatCount: clampNumber(settings.ui?.aiChatCount, 1, 30, 6),
            systemPrompt: tr.systemPrompt,
            fallbackToStLlm: tr.fallbackToLLM,
        },
        overrides.name || '默认 API 配置',
    );
}

function applyApiProfileToSettings(settings, profile) {
    if (!profile) return;
    settings.translation = normalizeTranslationSettings({
        ...settings.translation,
        provider: profile.provider,
        apiUrl: profile.apiUrl,
        pathMode: profile.pathMode,
        apiPathStyle: profile.detectedPathMode,
        apiKey: profile.apiKey,
        model: profile.model,
        models: profile.cachedModels,
        stream: profile.stream !== false,
        sendSafetySettings: profile.sendSafetySettings !== false,
        thinkingMode: profile.thinkingMode || 'auto',
        maxTokens: profile.maxTokens,
        temperature: profile.temperature,
        timeoutSec: profile.timeoutSec,
        systemPrompt: profile.systemPrompt,
        fallbackToLLM: profile.fallbackToStLlm,
    });
    settings.ui = { ...settings.ui, aiChatCount: clampNumber(profile.recentChatCount, 1, 30, 6) };
}

function syncProfileFromLive(settings, profile) {
    if (!profile) return;
    const tr = normalizeTranslationSettings(settings.translation);
    profile.provider = tr.provider;
    profile.apiUrl = tr.apiUrl;
    profile.pathMode = tr.pathMode;
    profile.detectedPathMode = tr.apiPathStyle;
    profile.apiKey = tr.apiKey;
    profile.model = tr.model;
    profile.cachedModels = [...tr.models];
    profile.stream = tr.stream;
    profile.sendSafetySettings = tr.sendSafetySettings;
    profile.thinkingMode = tr.thinkingMode;
    profile.maxTokens = tr.maxTokens;
    profile.temperature = tr.temperature;
    profile.timeoutSec = tr.timeoutSec;
    profile.recentChatCount = clampNumber(settings.ui?.aiChatCount, 1, 30, 6);
    profile.systemPrompt = tr.systemPrompt;
    profile.fallbackToStLlm = tr.fallbackToLLM;
}

/**
 * Guarantees apiProfiles has at least one entry and the active id is valid.
 * When migrating from a version without apiProfiles, the user's existing
 * translation settings (URL / Key / model / cached models) become the first
 * saved profile named「默认 API 配置」.
 */
function ensureApiProfiles(settings, current, { seedFromTranslation = false } = {}) {
    const rawProfiles = current && isPlainObject(current.apiProfiles) ? current.apiProfiles : null;
    const hasCurrentProfiles = Boolean(rawProfiles && Object.keys(rawProfiles).length);
    if (hasCurrentProfiles) {
        const normalized = {};
        for (const [id, raw] of Object.entries(rawProfiles)) {
            const profile = normalizeApiProfile(
                { ...(isPlainObject(raw) ? raw : {}), id },
                raw?.name || 'API 配置',
            );
            profile.id = id;
            normalized[id] = profile;
        }
        settings.apiProfiles = normalized;
    } else if (seedFromTranslation || !isPlainObject(settings.apiProfiles) || !Object.keys(settings.apiProfiles).length) {
        const seeded = buildApiProfileFromLive(settings, { id: 'api_default', name: '默认 API 配置' });
        settings.apiProfiles = { [seeded.id]: seeded };
        settings.activeApiProfileId = seeded.id;
    }
    if (!isPlainObject(settings.apiProfiles)) settings.apiProfiles = {};
    const ids = Object.keys(settings.apiProfiles);
    if (!settings.apiProfiles[settings.activeApiProfileId]) {
        const preferred = current && typeof current.activeApiProfileId === 'string' && settings.apiProfiles[current.activeApiProfileId]
            ? current.activeApiProfileId
            : ids[0];
        settings.activeApiProfileId = preferred || '';
    }
    syncProfileFromLive(settings, settings.apiProfiles[settings.activeApiProfileId]);
    return settings;
}

/** Copies the live translation / ui.aiChatCount values into the active profile. */
export function syncActiveApiProfile() {
    const settings = getSettings();
    if (!isPlainObject(settings.apiProfiles)) return null;
    const active = settings.apiProfiles[settings.activeApiProfileId] || Object.values(settings.apiProfiles)[0] || null;
    if (active) syncProfileFromLive(settings, active);
    return active;
}

export function getApiProfiles() {
    const settings = getSettings();
    if (!settings) return {};
    if (!isPlainObject(settings.apiProfiles)) settings.apiProfiles = {};
    return settings.apiProfiles;
}

export function getActiveApiProfile() {
    const settings = getSettings();
    if (!settings) return null;
    const profiles = getApiProfiles();
    return profiles[settings.activeApiProfileId] || Object.values(profiles)[0] || null;
}

export function setActiveApiProfile(profileId) {
    const settings = getSettings();
    const profiles = getApiProfiles();
    const profile = profiles[profileId];
    if (!profile) throw new Error('找不到这个 API 配置。');
    settings.activeApiProfileId = profileId;
    applyApiProfileToSettings(settings, profile);
    saveSettingsSoon();
    notifySettingsChange('api-profile-active');
    return profile;
}

export function saveActiveApiProfile() {
    const settings = getSettings();
    const profiles = getApiProfiles();
    const profile = profiles[settings.activeApiProfileId] || Object.values(profiles)[0] || null;
    if (!profile) throw new Error('找不到当前 API 配置。');
    syncProfileFromLive(settings, profile);
    saveSettingsSoon();
    notifySettingsChange('api-profile-save');
    return profile;
}

export function createApiProfile(name = '新 API 配置', { sourceId = '', activate = true } = {}) {
    const settings = getSettings();
    const profiles = getApiProfiles();
    const active = profiles[settings.activeApiProfileId] || Object.values(profiles)[0] || null;
    const source = profiles[sourceId] || active;
    if (source && source === active) syncProfileFromLive(settings, source);
    const existingNames = getExistingNames(profiles);
    const profile = normalizeApiProfile(
        {
            ...(source ? deepClone(source) : deepClone(DEFAULT_API_PROFILE)),
            id: makeId('api'),
            name: ensureUniqueName(name, existingNames),
        },
        name,
    );
    profiles[profile.id] = profile;
    if (activate) {
        settings.activeApiProfileId = profile.id;
        applyApiProfileToSettings(settings, profile);
    }
    saveSettingsSoon();
    notifySettingsChange('api-profile-create');
    return profile;
}

export function renameApiProfile(profileId, name) {
    const settings = getSettings();
    const profiles = getApiProfiles();
    const profile = profiles[profileId];
    if (!profile) throw new Error('找不到这个 API 配置。');
    const clean = String(name || '').trim();
    if (!clean) throw new Error('API 配置名称不能为空。');
    const existingNames = getExistingNames(profiles, profileId);
    if (existingNames.includes(clean)) throw new Error('已经存在同名 API 配置。');
    profile.name = clean;
    saveSettingsSoon();
    notifySettingsChange('api-profile-rename');
    return profile;
}

export function deleteApiProfile(profileId) {
    const settings = getSettings();
    const profiles = getApiProfiles();
    const ids = Object.keys(profiles);
    if (!profiles[profileId]) throw new Error('找不到这个 API 配置。');
    if (ids.length <= 1) throw new Error('至少要保留一个 API 配置。');
    delete profiles[profileId];
    if (settings.activeApiProfileId === profileId) {
        const nextId = Object.keys(profiles)[0];
        settings.activeApiProfileId = nextId;
        applyApiProfileToSettings(settings, profiles[nextId]);
    }
    saveSettingsSoon();
    notifySettingsChange('api-profile-delete');
}

export function exportApiProfileBundle({ profileId = '', all = false } = {}) {
    const settings = getSettings();
    const profiles = getApiProfiles();
    if (all) {
        return {
            schemaVersion: 1,
            type: 'st-comfy-prompt-studio-api-profiles',
            exportedAt: nowIso(),
            activeApiProfileId: settings.activeApiProfileId,
            profiles: Object.values(profiles).map((profile) => deepClone(profile)),
        };
    }
    const profile = profiles[profileId || settings.activeApiProfileId] || null;
    if (!profile) throw new Error('找不到要导出的 API 配置。');
    if (profile.id === settings.activeApiProfileId) syncProfileFromLive(settings, profile);
    return {
        schemaVersion: 1,
        type: 'st-comfy-prompt-studio-api-profile',
        exportedAt: nowIso(),
        profile: deepClone(profile),
    };
}

export function importApiProfileBundle(input, { activate = true } = {}) {
    if (!isPlainObject(input)) throw new Error('API 配置文件 JSON 格式不正确。');
    const settings = getSettings();
    const profiles = getApiProfiles();
    const pairs = [];
    if (Array.isArray(input.profiles)) {
        for (const raw of input.profiles) {
            if (isPlainObject(raw)) pairs.push({ raw, rawId: raw.id });
        }
    } else if (isPlainObject(input.profile)) {
        pairs.push({ raw: input.profile, rawId: input.profile.id });
    } else if ('apiUrl' in input || 'provider' in input || 'apiKey' in input) {
        pairs.push({ raw: input, rawId: input.id });
    }
    if (!pairs.length) throw new Error('API 配置文件缺少 profile 数据。');
    const imported = [];
    for (const pair of pairs) {
        const profile = normalizeApiProfile(pair.raw, String(pair.raw.name || '导入的 API 配置'));
        profile.id = makeId('api');
        profile.name = ensureUniqueName(profile.name, getExistingNames(profiles));
        profiles[profile.id] = profile;
        imported.push({ profile, rawId: pair.rawId });
    }
    if (!imported.length) throw new Error('API 配置文件里没有有效的配置。');
    let active = imported[0].profile;
    if (activate) {
        const wantedId = typeof input.activeApiProfileId === 'string' ? input.activeApiProfileId : '';
        const matched = wantedId ? imported.find((item) => item.rawId === wantedId) : null;
        active = matched?.profile || imported[0].profile;
        settings.activeApiProfileId = active.id;
        applyApiProfileToSettings(settings, active);
    }
    saveSettingsSoon();
    notifySettingsChange('api-profile-import');
    return { profiles: imported.map((item) => item.profile), active };
}

const AI_ROUTING_KEYS = AI_ROUTING_FEATURE_KEYS;

export function normalizeAiRouting(input) {
    const raw = isPlainObject(input) ? input : {};
    const mode = ['default', 'llm', 'per_feature'].includes(raw.mode) ? raw.mode : 'default';
    const allowedRetries = [0, 1, 2, 3, 5];
    const parsedRetry = Number(raw.maxRetries);
    const maxRetries = allowedRetries.includes(parsedRetry) ? parsedRetry : 1;
    const rawFeatures = isPlainObject(raw.features) ? raw.features : {};
    const features = {};
    for (const key of AI_ROUTING_KEYS) {
        const entry = isPlainObject(rawFeatures[key]) ? rawFeatures[key] : {};
        features[key] = {
            target: String(entry.target || 'default').trim() || 'default',
            retry: entry.retry !== false,
        };
    }
    return { mode, maxRetries, features };
}

export function getAiRoutingSettings() {
    const settings = getSettings();
    if (!settings) return normalizeAiRouting(null);
    if (!isPlainObject(settings.aiRouting)) {
        settings.aiRouting = normalizeAiRouting(null);
    }
    return settings.aiRouting;
}

export function saveAiRoutingSettings(patch = {}) {
    const settings = getSettings();
    const current = normalizeAiRouting(settings.aiRouting);
    const mergedFeatures = { ...current.features };
    if (isPlainObject(patch.features)) {
        for (const [key, val] of Object.entries(patch.features)) {
            if (!AI_ROUTING_KEYS.includes(key)) continue;
            mergedFeatures[key] = { ...mergedFeatures[key], ...(isPlainObject(val) ? val : {}) };
        }
    }
    settings.aiRouting = normalizeAiRouting({
        ...current,
        ...patch,
        features: mergedFeatures,
    });
    saveSettingsSoon();
    notifySettingsChange('ai-routing');
    return settings.aiRouting;
}

export function normalizeAiPromptPresetSettings(input) {
    const src = isPlainObject(input) ? input : {};
    const mode = ['curated', 'st_live'].includes(src.mode) ? src.mode : 'curated';
    const source = ['builtin_storyboard', 'builtin_prefill', 'st_preset', 'custom'].includes(src.source)
        ? src.source
        : 'builtin_storyboard';
    const scopesIn = isPlainObject(src.scopes) ? src.scopes : {};
    const scopes = {};
    for (const key of AI_ROUTING_FEATURE_KEYS) {
        scopes[key] = scopesIn[key] === undefined
            ? Boolean(DEFAULT_AI_PROMPT_PRESET_SCOPES[key])
            : scopesIn[key] === true;
    }
    const selected = Array.isArray(src.stSelectedBlockIds)
        ? Array.from(new Set(src.stSelectedBlockIds.map((x) => String(x || '').trim()).filter(Boolean)))
        : [];
    return {
        enabled: src.enabled === true,
        mode,
        source,
        stPresetName: String(src.stPresetName || '').trim(),
        stSelectedBlockIds: selected,
        customText: String(src.customText ?? ''),
        sendGeminiSafetyNone: src.sendGeminiSafetyNone !== false,
        scopes,
    };
}

export function getAiPromptPresetSettings() {
    const settings = getSettings();
    if (!settings) return normalizeAiPromptPresetSettings(null);
    if (!isPlainObject(settings.aiPromptPreset)) {
        settings.aiPromptPreset = normalizeAiPromptPresetSettings(null);
    }
    return settings.aiPromptPreset;
}

export function saveAiPromptPresetSettings(patch = {}) {
    const settings = getSettings();
    if (!settings) return normalizeAiPromptPresetSettings(patch);
    const src = isPlainObject(patch) ? patch : {};
    const merged = {
        ...normalizeAiPromptPresetSettings(settings.aiPromptPreset),
        ...src,
    };
    if (isPlainObject(src.scopes)) {
        merged.scopes = {
            ...getAiPromptPresetSettings().scopes,
            ...src.scopes,
        };
    }
    settings.aiPromptPreset = normalizeAiPromptPresetSettings(merged);
    saveSettingsSoon();
    notifySettingsChange('ai-prompt-preset');
    return settings.aiPromptPreset;
}

export function normalizeCustomKeywords(list) {
    const raw = Array.isArray(list) ? list : [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const alias = String(item.alias || item.name || '').replace(/^@+/, '').replace(/\s+/g, ' ').trim();
        const replacement = String(item.replacement ?? item.value ?? '').trim();
        if (!alias) continue;
        const key = alias.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
            id: String(item.id || makeId('kw')),
            alias,
            category: String(item.category || '其他').trim() || '其他',
            replacement,
            note: String(item.note || '').trim(),
        });
    }
    return out;
}

export function getCustomKeywords() {
    const settings = getSettings();
    if (!settings) return [];
    if (!Array.isArray(settings.customKeywords)) {
        settings.customKeywords = [];
    }
    return settings.customKeywords;
}

export function saveCustomKeywords(list) {
    const settings = getSettings();
    settings.customKeywords = normalizeCustomKeywords(list);
    saveSettingsSoon();
    notifySettingsChange('custom-keywords');
    return settings.customKeywords;
}

export function normalizeChatIllustrationSettings(input) {
    const raw = isPlainObject(input) ? input : {};
    const def = DEFAULT_CHAT_ILLUSTRATION;
    const legacySys = String(raw.systemPrompt ?? '');
    const legacyUser = String(raw.userPrompt ?? '');
    const systemPrompt = (!legacySys.trim() || legacySys.includes('Reference them ONLY by matchedCharacterId and/or @CharacterName'))
        ? def.systemPrompt
        : legacySys;
    const userPrompt = (!legacyUser.trim() || legacyUser.includes('Character Library (id | name | aliases):'))
        ? def.userPrompt
        : legacyUser;
    const legacyTriggerMode = ['auto', 'auto_comic'].includes(raw.triggerMode) ? raw.triggerMode : 'manual';
    const hasIndependentAuto = raw.autoIllustOnReply !== undefined || raw.autoComicOnReply !== undefined;
    const autoIllustOnReply = hasIndependentAuto ? raw.autoIllustOnReply === true : legacyTriggerMode === 'auto';
    const autoComicOnReply = hasIndependentAuto ? raw.autoComicOnReply === true : legacyTriggerMode === 'auto_comic';
    const triggerMode = autoIllustOnReply && autoComicOnReply
        ? 'auto_comic'
        : autoIllustOnReply
            ? 'auto'
            : autoComicOnReply
                ? 'auto_comic'
                : 'manual';
    const comicArtStyle = typeof raw.comicArtStyle === 'string' && raw.comicArtStyle.trim()
        ? raw.comicArtStyle.trim().slice(0, 64)
        : 'profile';
    const comicKeepTriggerToken = raw.comicKeepTriggerToken !== false;
    const comicCustomArtStyles = (Array.isArray(raw.comicCustomArtStyles) ? raw.comicCustomArtStyles : [])
        .filter((st) => st && typeof st === 'object' && typeof st.id === 'string' && st.id.trim())
        .slice(0, 40)
        .map((st) => ({
            id: st.id.trim().slice(0, 64),
            label: String(st.label || '自定义画风').trim().slice(0, 40) || '自定义画风',
            pre: String(st.pre || ''),
            post: String(st.post || ''),
            negative: String(st.negative || ''),
            pageShell: String(st.pageShell || ''),
            nativeSuffix: String(st.nativeSuffix || ''),
            storyboardHint: String(st.storyboardHint || ''),
            skipAdultBody: st.skipAdultBody === true,
            boundProfileId: String(st.boundProfileId || '').trim().slice(0, 64),
        }));
    const comicStyleOverrides = {};
    if (isPlainObject(raw.comicStyleOverrides)) {
        for (const [key, val] of Object.entries(raw.comicStyleOverrides)) {
            if (!key || !isPlainObject(val)) continue;
            const entry = {};
            for (const field of ['pre', 'post', 'negative']) {
                if (typeof val[field] === 'string') entry[field] = val[field];
            }
            if (typeof val.boundProfileId === 'string') entry.boundProfileId = val.boundProfileId.trim().slice(0, 64);
            if (typeof val.label === 'string' && val.label) entry.label = val.label;
            if (Object.keys(entry).length) comicStyleOverrides[String(key)] = entry;
        }
    }
    return {
        enabled: raw.enabled === true,
        triggerMode,
        autoIllustOnReply,
        autoComicOnReply,
        layoutMode: raw.layoutMode === 'gallery' ? 'gallery' : 'inline',
        countMode: ['1', '2', '3', 'custom', 'smart'].includes(String(raw.countMode || '')) ? String(raw.countMode) : '1',
        customCount: clampNumber(raw.customCount, 1, 4, 1),
        smartMaxCount: clampNumber(raw.smartMaxCount, 1, 4, 3),
        autoAspectRatio: raw.autoAspectRatio !== false,
        autoMatchStagingRefs: raw.autoMatchStagingRefs !== false,
        autoSubmitComfy: raw.autoSubmitComfy !== false,
        autoAddNewChar: raw.autoAddNewChar === true,
        collapsePolicy: ['all_open', 'latest2', 'all_collapsed'].includes(raw.collapsePolicy) ? raw.collapsePolicy : 'latest2',
        systemPrompt,
        userPrompt,
        comicPanelCount: Math.max(2, Math.min(10, Math.round(Number(raw.comicPanelCount) || 4))),
        comicLayout: ['grid-2x2', 'grid-2x3', 'manga-page', 'webtoon-strip'].includes(String(raw.comicLayout || '')) ? String(raw.comicLayout) : 'grid-2x2',
        comicRenderMode: ['single', 'native'].includes(raw.comicRenderMode) ? raw.comicRenderMode : 'panels',
        comicFilter: ['color', 'manga', 'film'].includes(String(raw.comicFilter || '')) ? String(raw.comicFilter) : 'color',
        comicShowBubbles: raw.comicShowBubbles !== false,
        comicAspectStrategy: ['auto-layout', 'ai', 'profile'].includes(raw.comicAspectStrategy) ? raw.comicAspectStrategy : 'auto-layout',
        comicArtStyle,
        comicKeepTriggerToken,
        comicCustomArtStyles,
        comicStyleOverrides,
        referenceSelectedPlays: raw.referenceSelectedPlays === true,
    };
}

export function getChatIllustrationSettings() {
    const settings = getSettings();
    if (!settings) return normalizeChatIllustrationSettings(null);
    if (!isPlainObject(settings.chatIllustration)) {
        settings.chatIllustration = normalizeChatIllustrationSettings(null);
    }
    return settings.chatIllustration;
}

export function saveChatIllustrationSettings(patch = {}) {
    const settings = getSettings();
    const src = isPlainObject(patch) ? patch : {};
    const merged = {
        ...getChatIllustrationSettings(),
        ...src,
    };
    // Backward compatibility: legacy callers patching only `triggerMode` must migrate both independent toggles.
    if (src.triggerMode !== undefined && src.autoIllustOnReply === undefined && src.autoComicOnReply === undefined) {
        merged.autoIllustOnReply = src.triggerMode === 'auto';
        merged.autoComicOnReply = src.triggerMode === 'auto_comic';
    }
    settings.chatIllustration = normalizeChatIllustrationSettings(merged);
    saveSettingsSoon();
    notifySettingsChange('chat-illustration');
    return settings.chatIllustration;
}

/* -------------------------------------------------------------------------- */
/* R7.1 Task → Profile routing (按功能独立指定配置档案)                         */
/* -------------------------------------------------------------------------- */

export const TASK_PROFILE_KEYS = Object.freeze(['workbench', 'chatIllustration', 'comic', 'statusbar', 'phone']);

export function defaultTaskProfiles() {
    return { workbench: '', chatIllustration: '', comic: '', statusbar: '', phone: '' };
}

export function normalizeTaskProfiles(input) {
    const src = isPlainObject(input) ? input : {};
    const out = defaultTaskProfiles();
    for (const key of TASK_PROFILE_KEYS) {
        out[key] = typeof src[key] === 'string' ? src[key].trim() : '';
    }
    return out;
}

export function getTaskProfiles() {
    const settings = getSettings();
    if (!isPlainObject(settings.taskProfiles)) {
        settings.taskProfiles = normalizeTaskProfiles(null);
    }
    return settings.taskProfiles;
}

export function saveTaskProfiles(patch = {}) {
    const settings = getSettings();
    settings.taskProfiles = normalizeTaskProfiles({
        ...getTaskProfiles(),
        ...(isPlainObject(patch) ? patch : {}),
    });
    saveSettingsSoon();
    notifySettingsChange('task-profiles');
    return settings.taskProfiles;
}

/**
 * Resolve which profile id a task should use.
 * Priority: explicit (if exists) > taskProfiles[taskKey] (if exists) > active profile.
 */
export function resolveProfileIdForTask(taskKey = '', explicitProfileId = '') {
    const settings = getSettings();
    const profiles = settings.profiles || {};
    const explicit = String(explicitProfileId || '').trim();
    if (explicit && profiles[explicit]) return explicit;
    const key = String(taskKey || '').trim();
    const tp = isPlainObject(settings.taskProfiles) ? settings.taskProfiles : {};
    const bound = String(tp[key] || '').trim();
    if (bound && profiles[bound]) return bound;
    if (settings.activeProfileId && profiles[settings.activeProfileId]) return settings.activeProfileId;
    return Object.keys(profiles)[0] || '';
}

export function getPackSettings() {
    const settings = getSettings();
    const current = settings.packs && typeof settings.packs === 'object' ? settings.packs : {};
    return {
        mirror: ['raw', 'jsdelivr', 'custom'].includes(current.mirror) ? current.mirror : 'raw',
        customPrefix: String(current.customPrefix ?? ''),
    };
}

export function savePackSettings(patch = {}) {
    const settings = getSettings();
    const next = { ...getPackSettings(), ...patch };
    settings.packs = {
        mirror: ['raw', 'jsdelivr', 'custom'].includes(next.mirror) ? next.mirror : 'raw',
        customPrefix: String(next.customPrefix ?? '').trim(),
    };
    saveSettingsSoon();
    notifySettingsChange('packs');
    return settings.packs;
}

export function getCapabilities() {
    return getSettings().capabilities;
}

export function cacheCapabilities(apiUrl, capabilities) {
    const settings = getSettings();
    settings.capabilities = {
        apiUrl: String(apiUrl || ''),
        fetchedAt: Date.now(),
        models: Array.isArray(capabilities.models) ? capabilities.models : [],
        checkpoints: Array.isArray(capabilities.checkpoints) ? capabilities.checkpoints : [],
        unets: Array.isArray(capabilities.unets) ? capabilities.unets : [],
        samplers: Array.isArray(capabilities.samplers) ? capabilities.samplers : [],
        schedulers: Array.isArray(capabilities.schedulers) ? capabilities.schedulers : [],
        vaes: Array.isArray(capabilities.vaes) ? capabilities.vaes : [],
        clips: Array.isArray(capabilities.clips) ? capabilities.clips : [],
        loras: Array.isArray(capabilities.loras) ? capabilities.loras : [],
    };
    saveSettingsSoon();
    notifySettingsChange('capabilities');
    return settings.capabilities;
}

/* -------------------------------------------------------------------------- */
/* LoRA stack                                                                 */
/* -------------------------------------------------------------------------- */

export function getActiveLoras() {
    return getActiveProfile()?.loras || [];
}

export function addLora(lora) {
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    const normalized = normalizeLora({ ...lora, id: makeId('lora') });
    if (!normalized) throw new Error('LoRA 名称不能为空。');
    if (profile.loras.some((item) => item.name === normalized.name)) {
        throw new Error('这个 LoRA 已经在列表里了。');
    }
    profile.loras.push(normalized);
    saveSettingsSoon();
    notifySettingsChange('lora-add');
    return normalized;
}

export function updateLora(loraId, patch) {
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    const lora = profile.loras.find((item) => item.id === loraId);
    if (!lora) throw new Error('找不到这个 LoRA。');
    Object.assign(lora, patch);
    saveSettingsSoon();
    notifySettingsChange('lora-update');
    return lora;
}

export function removeLora(loraId) {
    const profile = getActiveProfile();
    if (!profile) throw new Error('当前没有可用配置档案。');
    profile.loras = profile.loras.filter((item) => item.id !== loraId);
    saveSettingsSoon();
    notifySettingsChange('lora-remove');
}

/* -------------------------------------------------------------------------- */
/* UI state / draft                                                           */
/* -------------------------------------------------------------------------- */

export function getUiState() {
    return getSettings().ui;
}

let deferredUiSaveTimer = null;

export function flushDeferredUiSave() {
    if (!deferredUiSaveTimer) return;
    clearTimeout(deferredUiSaveTimer);
    deferredUiSaveTimer = null;
    saveSettingsSoon();
}

export function setUiState(patch, { deferSave = false } = {}) {
    const settings = getSettings();
    const prevUi = settings.ui || {};
    let changed = false;
    if (patch && typeof patch === 'object') {
        for (const [k, v] of Object.entries(patch)) {
            if (prevUi[k] !== v) {
                changed = true;
                break;
            }
        }
    }
    if (!changed) return prevUi;
    settings.ui = { ...prevUi, ...patch };
    if (patch && patch.aiChatCount !== undefined) {
        const profiles = isPlainObject(settings.apiProfiles) ? settings.apiProfiles : {};
        const active = profiles[settings.activeApiProfileId] || Object.values(profiles)[0] || null;
        if (active) active.recentChatCount = clampNumber(settings.ui.aiChatCount, 1, 30, 6);
    }
    if (deferSave) {
        if (deferredUiSaveTimer) clearTimeout(deferredUiSaveTimer);
        deferredUiSaveTimer = setTimeout(() => {
            deferredUiSaveTimer = null;
            saveSettingsSoon();
        }, 1600);
    } else {
        saveSettingsSoon();
    }
    return settings.ui;
}

export function saveDraftText(text) {
    const settings = getSettings();
    settings.draft = { ...settings.draft, text: String(text ?? '') };
    saveSettingsSoon();
}

export function getDraftText() {
    return String(getSettings().draft?.text ?? '');
}

export function replaceSettings(nextSettings) {
    const settings = mergeDefaults(buildDefaultSettings(), nextSettings);
    settings.randomRules = normalizeRandomRules(nextSettings?.randomRules || settings.randomRules);
    settings.translation = normalizeTranslationSettings(settings.translation);
    settings.aiRouting = normalizeAiRouting(nextSettings?.aiRouting ?? settings.aiRouting);
    settings.aiPromptPreset = normalizeAiPromptPresetSettings(nextSettings?.aiPromptPreset ?? settings.aiPromptPreset);
    settings.customKeywords = normalizeCustomKeywords(nextSettings?.customKeywords ?? settings.customKeywords);
    settings.chatIllustration = normalizeChatIllustrationSettings(nextSettings?.chatIllustration ?? settings.chatIllustration);
    settings.extractPrefs = normalizeExtractPrefs(nextSettings?.extractPrefs ?? settings.extractPrefs);
    settings.aiAssistantPrefs = normalizeAiAssistantPrefs(nextSettings?.aiAssistantPrefs ?? settings.aiAssistantPrefs);
    settings.dbSync = normalizeDbSyncSettings(nextSettings?.dbSync ?? settings.dbSync);
    settings.engineRules = normalizeEngineRules(nextSettings?.engineRules ?? settings.engineRules);
    settings.autoCoverConfig = normalizeAutoCoverConfig(nextSettings?.autoCoverConfig ?? settings.autoCoverConfig);
    settings.dynamicState = normalizeDynamicStateSettings(nextSettings?.dynamicState ?? settings.dynamicState);
    settings.worldWorkspaces = normalizeWorldWorkspaces(nextSettings?.worldWorkspaces ?? settings.worldWorkspaces);
    settings.rpFloatWindow = normalizeRpFloatWindowSettings(nextSettings?.rpFloatWindow ?? settings.rpFloatWindow);
    settings.storage = normalizeStoragePolicy(nextSettings?.storage ?? settings.storage);
    if (isPlainObject(settings.ui)) {
        const srcUi = isPlainObject(nextSettings?.ui) ? nextSettings.ui : settings.ui;
        settings.ui.seedMode = normalizeSeedMode(srcUi.seedMode ?? settings.ui.seedMode, Boolean(srcUi.lockLastSeed ?? settings.ui.lockLastSeed));
        settings.ui.lockLastSeed = settings.ui.seedMode === 'lock_last';
        settings.ui.fixedSeed = normalizeFixedSeed(srcUi.fixedSeed ?? settings.ui.fixedSeed);
        settings.ui.seedBookmarks = normalizeSeedBookmarks(srcUi.seedBookmarks ?? settings.ui.seedBookmarks);
    }
    if (isPlainObject(settings.profiles)) {
        const normalizedProfiles = {};
        for (const [id, profile] of Object.entries(settings.profiles)) {
            normalizedProfiles[id] = normalizeProfile({ ...profile, id }, profile?.name || '新配置档案');
        }
        settings.profiles = normalizedProfiles;
    }
    settings.schemaVersion = SETTINGS_SCHEMA_VERSION;
    ensureActiveReferences(settings);
    ensureApiProfiles(settings, isPlainObject(nextSettings) ? nextSettings : null, {
        seedFromTranslation: !isPlainObject(nextSettings?.apiProfiles) || !Object.keys(nextSettings.apiProfiles).length,
    });
    const ctx = getStoreContext();
    if (ctx?.extensionSettings) {
        ctx.extensionSettings[MODULE_NAME] = settings;
        saveSettingsSoon();
    } else {
        fallbackSettings = settings;
    }
    initialized = true;
    notifySettingsChange('restore');
    return settings;
}

/* -------------------------------------------------------------------------- */
/* v2.5.0: dynamic state / world workspaces / RP float / storage / workflow slots */
/* -------------------------------------------------------------------------- */

export function getDynamicStateSettings() {
    const settings = getSettings();
    settings.dynamicState = normalizeDynamicStateSettings(settings.dynamicState);
    return settings.dynamicState;
}

export function saveDynamicStateSettings(patch = {}) {
    const settings = getSettings();
    settings.dynamicState = normalizeDynamicStateSettings({ ...settings.dynamicState, ...(isPlainObject(patch) ? patch : {}) });
    if (patch && patch.enabled !== undefined) settings.dynamicState.enabled = patch.enabled === true;
    saveSettingsSoon();
    notifySettingsChange('dynamic-state');
    return settings.dynamicState;
}

export function getRpFloatWindowSettings() {
    const settings = getSettings();
    settings.rpFloatWindow = normalizeRpFloatWindowSettings(settings.rpFloatWindow);
    return settings.rpFloatWindow;
}

export function saveRpFloatWindowSettings(patch = {}) {
    const settings = getSettings();
    const src = isPlainObject(patch) ? patch : {};
    const merged = { ...settings.rpFloatWindow, ...src };
    if (src.edge !== undefined || src.position !== undefined) {
        const edge = (src.edge !== undefined ? src.edge : src.position) === 'left' ? 'left' : 'right';
        merged.position = edge;
        merged.edge = edge;
        if (src.x === undefined) merged.x = null;
        if (src.y === undefined) merged.y = null;
    }
    settings.rpFloatWindow = normalizeRpFloatWindowSettings(merged);
    saveSettingsSoon();
    try { getStoreContext()?.saveSettings?.(); } catch { /* ignore */ }
    notifySettingsChange('rp-float-window');
    return settings.rpFloatWindow;
}

export function getStoragePolicy() {
    const settings = getSettings();
    settings.storage = normalizeStoragePolicy(settings.storage);
    return settings.storage;
}

export function saveStoragePolicy(patch = {}) {
    const settings = getSettings();
    settings.storage = normalizeStoragePolicy({ ...settings.storage, ...(isPlainObject(patch) ? patch : {}) });
    saveSettingsSoon();
    notifySettingsChange('storage-policy');
    return settings.storage;
}

export function getWorldWorkspaces() {
    const settings = getSettings();
    settings.worldWorkspaces = normalizeWorldWorkspaces(settings.worldWorkspaces);
    return settings.worldWorkspaces;
}

export function saveWorldWorkspace(input = {}) {
    const settings = getSettings();
    const list = normalizeWorldWorkspaces(settings.worldWorkspaces);
    const raw = isPlainObject(input) ? input : {};
    const id = String(raw.id || '').trim() || makeId('world');
    const existingIdx = list.findIndex((item) => item.id === id);
    const record = normalizeWorldWorkspaces([{
        ...(existingIdx >= 0 ? list[existingIdx] : {}),
        ...raw,
        id,
    }]).find((item) => item.id === id);
    if (existingIdx >= 0) list[existingIdx] = record;
    else list.push(record);
    settings.worldWorkspaces = normalizeWorldWorkspaces(list);
    saveSettingsSoon();
    notifySettingsChange('world-workspace-save');
    return record;
}

export function deleteWorldWorkspace(id) {
    const settings = getSettings();
    const key = String(id || '').trim();
    const target = (settings.worldWorkspaces || []).find((item) => item.id === key);
    if (!target) throw new Error('找不到这个世界观套件。');
    if (target.builtin) throw new Error('内置世界观套件不可删除，可直接修改其绑定。');
    settings.worldWorkspaces = settings.worldWorkspaces.filter((item) => item.id !== key);
    if (settings.activeWorkspaceId === key) settings.activeWorkspaceId = '';
    saveSettingsSoon();
    notifySettingsChange('world-workspace-delete');
    return true;
}

export function getActiveWorldWorkspace() {
    const settings = getSettings();
    const list = getWorldWorkspaces();
    return list.find((item) => item.id === settings.activeWorkspaceId) || null;
}

/** Finds the workspace bound to a SillyTavern card key / avatar / card name. */
export function findWorkspaceByCard({ cardKey = '', avatar = '', name = '' } = {}) {
    const keys = [cardKey, cardKey ? String(cardKey).replace(/^card:|^group:/i, '') : '', avatar, name]
        .map((x) => String(x || '').trim().toLowerCase())
        .filter(Boolean);
    if (!keys.length) return null;
    const list = getWorldWorkspaces();
    return list.find((ws) => (ws.boundCards || []).some((bound) => {
        const b = String(bound || '').trim().toLowerCase();
        return b && keys.some((k) => k === b || k.endsWith(`:${b}`) || b.endsWith(`:${k}`));
    })) || null;
}

export function setActiveWorkspaceId(id = '') {
    const settings = getSettings();
    settings.activeWorkspaceId = String(id || '').trim();
    saveSettingsSoon();
    return settings.activeWorkspaceId;
}

export function getBuiltinWorkflows() {
    return getBuiltinWorkflowTemplates();
}

/** Imports a built-in workflow template (default-identity / default-inpaint) as a new workflow preset. */
export function importBuiltinWorkflow(templateId = 'default-identity', { name = '', assignToActive = true } = {}) {
    const tpl = getBuiltinWorkflowTemplate(templateId);
    if (!tpl) throw new Error('找不到内置工作流模板。');
    return createWorkflow(name || tpl.name, tpl.workflow, { assignToActive });
}

/** Sets or clears one optional workflow slot on a profile (inpaintWorkflow / upscaleDetailerWorkflow). */
export function setProfileWorkflowSlot(profileId, slot, json = null, workflowId = undefined) {
    const settings = getSettings();
    const key = String(slot || '').trim();
    if (!['inpaintWorkflow', 'upscaleDetailerWorkflow'].includes(key)) {
        throw new Error('未知的工作流槽位：' + slot);
    }
    const idKey = `${key}Id`;
    const profile = settings.profiles[String(profileId || settings.activeProfileId)];
    if (!profile) throw new Error('找不到这个配置档案。');
    if (json === null || json === undefined || json === '') {
        profile[key] = null;
        profile[idKey] = '';
    } else {
        const validation = validateWorkflowJson(json, { allowUiFormat: false });
        if (!validation.ok) throw new Error(validation.error);
        profile[key] = validation.workflow;
        if (typeof workflowId === 'string') {
            profile[idKey] = workflowId;
        }
    }
    saveSettingsSoon();
    notifySettingsChange('profile-workflow-slot');
    return profile[key];
}

export function clearSettings() {
    const ctx = getStoreContext();
    if (ctx?.extensionSettings) {
        delete ctx.extensionSettings[MODULE_NAME];
    }
    fallbackSettings = null;
    initialized = false;
}

export default {
    MODULE_NAME,
    getSettings,
    initSettings,
    getActiveProfile,
};
