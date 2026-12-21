/**
 * Pure UI constants, default state, and formatting/escaping helpers
 * shared across Comfy Prompt Studio views.
 */
import { CHARACTER_SOURCE_TYPES } from '../wardrobe.js';
import { ComfyUiError, normalizeApiUrl } from '../comfyApi.js';
import { IntegrationError } from '../stIntegration.js';
import { escapeHtml, downloadBlob } from '../uiKit.js';

export const CJK_RE = /[\u2e80-\u2fff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
export const MAIN_ID = 'cps-root';
export const GRID_PAGE_SIZE = 120;

const APPEARANCE_BIOLOGICAL_WHITELIST_RE = /(?:\b(?:dappled|spotted|glossy|sleek|silky|velvety|striped|furry|shaggy|equine|feline|canine|wolf|fox|deer|horse|animal|fur|winter|summer|thick|short|long|soft)\s+coat\b|\bcollarbone\b|\bbarefoot\b|\bhooded\s+eyes?\b|\bringlets?\b|\bcoat\s+of\s+(?:fur|feathers?)\b)/gi;
const APPEARANCE_CLOTHING_TERM_SOURCE = '(?:裙|衣|裤|鞋|袜|帽|外套|内衣|配饰|首饰|项链|耳环|围巾|手套|腰带|制服|校服|汉服|和服|旗袍|礼服|西装|睡衣|泳装|\\b(?:uniform|dress|skirt|shirt|blouse|pants|trousers|jeans|shorts|shoes?|boots?|socks?|stockings?|hat|cap|coat|jacket|hoodie|sweater|cardigan|bra|panties|underwear|lingerie|gloves?|scarf|necklace|earrings?|bracelet|belt|ribbon|maid outfit)\\b)';
const APPEARANCE_CLOTHING_RE = new RegExp(APPEARANCE_CLOTHING_TERM_SOURCE, 'i');

export function uiDefaults() {
    return {
        theme: 'dark',
        sidebarCollapsed: false,
        activeTab: 'workbench',
        tagSize: 'md',
        showTagDelete: true,
        editorMode: 'capsule',
        libraryCollapsed: false,
        showTagImages: true,
        autoAddSearch: false,
        autoMatch: true,
        previewCollapsed: false,
        aiChatCount: 6,
        editMode: false,
        glossaryCollapsed: false,
        wardrobeTab: 'characters',
        outfitSourceTab: 'closet',
        activeCharacterId: '',
        characterGenderFilter: 'all',
        characterStyleFilter: 'all',
        characterRaceFilter: 'all',
        characterHideNonhuman: false,
        characterCardScope: 'current',
        storyPromptStyle: 'moss',
        storyPromptAutoCharacter: true,
        storyPromptAutoOutfit: false,
        storyPromptMatchScope: 'card-first',
        activeOutfitPart: 'all',
        globalServiceCollapsed: false,
        globalServiceTab: 'ai',
        wardrobeQuickCollapsed: false,
        historyCharacterFilter: 'all',
        activeCharacterTab: 'profile',
        sidebarPresetTab: 'text',
        tagScratch: [],
        scratchMoveMode: 'append',
        outfitRandomCount: 1,
        outfitRandomPool: 'closet',
        outfitRandomIncludeNsfw: false,
        sceneRandomMode: 'library',
        sceneRandomCount: 4,
        sceneRandomMagic: false,
        sceneRandomNsfw: false,
        sceneRandomCats: [],
        sceneRandomPoseCount: 1,
        sceneRandomSceneCount: 1,
        sceneRandomIncludeNsfw: false,
        sceneRandomMatchActor: true,
        mossGlossaryCollapsed: false,
        scenePresetTab: 'all',
        outfitComboSubtab: 'closet',
        atReplaceEnabled: true,
        settingsTab: 'services',
    };
}

export function truncateText(value, max = 40) {
    const text = String(value ?? '').trim();
    if (text.length <= max) return text;
    return `${text.slice(0, Math.max(1, max - 1))}…`;
}

export function detectAppearanceClothingHits(text) {
    const raw = String(text || '');
    if (!raw.trim()) return [];
    // Mask biological fur/body structures (e.g. centaur "dappled coat") before matching clothing words.
    const masked = raw.replace(APPEARANCE_BIOLOGICAL_WHITELIST_RE, (match) => ' '.repeat(match.length));
    const hits = [];
    const seen = new Set();
    const re = new RegExp(APPEARANCE_CLOTHING_TERM_SOURCE, 'gi');
    let match;
    while ((match = re.exec(masked)) !== null) {
        const word = String(match[0] || '').trim();
        const key = word.toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const start = Math.max(0, match.index - 28);
        const end = Math.min(raw.length, match.index + word.length + 28);
        let snippet = raw.slice(start, end).trim();
        if (start > 0) snippet = `…${snippet}`;
        if (end < raw.length) snippet = `${snippet}…`;
        hits.push({ word, snippet });
    }
    return hits;
}

export function stripClothingPhrasesFromAppearance(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const phrases = raw.split(/[,，;；\n]+/).map((item) => item.trim()).filter(Boolean);
    const kept = phrases.filter((phrase) => detectAppearanceClothingHits(phrase).length === 0);
    let out = kept.join(', ');
    out = out
        .replace(/^\s*(?:and|with|wearing|dressed\s+in|in)\s+/i, '')
        .replace(/\s+(?:and|with|wearing|dressed\s+in)$/i, '')
        .replace(/\s*,\s*,\s*/g, ', ')
        .replace(/\s{2,}/g, ' ')
        .replace(/^[,\s;]+|[,\s;]+$/g, '')
        .trim();
    return out;
}

export function appearanceHasClothing(text) {
    return detectAppearanceClothingHits(text).length > 0;
}

export function sourceTypeLabel(sourceType) {
    return CHARACTER_SOURCE_TYPES.find((item) => item.id === sourceType)?.label || '手动';
}

export function worldSourceLabel(source) {
    if (source === 'character') return '角色绑定';
    if (source === 'chat') return '聊天绑定';
    if (source === 'global') return '全局启用';
    return source || '';
}

export function downloadTextFile(fileName, text, mime = 'application/json;charset=utf-8') {
    downloadBlob(fileName, new Blob([text], { type: mime }));
}

export function isCjk(text) {
    return CJK_RE.test(String(text ?? ''));
}

export function pluralTags(count) {
    return `${count} 个标签`;
}

export function safeBackgroundUrl(url) {
    const value = String(url || '').trim();
    if (!value) return '';
    if (/^(https?:|data:image\/|blob:)/i.test(value)) return value;
    return '';
}

export function htmlValue(value) {
    return escapeHtml(value ?? '');
}

export function checkbox(checked) {
    return checked ? 'checked' : '';
}

export function selectedValue(value, candidate) {
    return String(value) === String(candidate) ? 'selected' : '';
}

export function optionList(values, current, placeholder = '') {
    const options = [];
    if (placeholder) {
        options.push(`<option value="">${htmlValue(placeholder)}</option>`);
    }
    for (const value of values || []) {
        options.push(`<option value="${htmlValue(value)}" ${selectedValue(current, value)}>${htmlValue(value)}</option>`);
    }
    if (current && !(values || []).includes(current)) {
        options.push(`<option value="${htmlValue(current)}" selected>${htmlValue(current)}</option>`);
    }
    return options.join('');
}

export function normalizeUrlOrEmpty(url) {
    try {
        return normalizeApiUrl(url);
    } catch {
        return '';
    }
}

export function describeError(error) {
    if (!error) return { message: '未知错误', hint: '' };
    if (error instanceof IntegrationError || error instanceof ComfyUiError) {
        return { message: error.message, hint: error.hint || '' };
    }
    return { message: error.message || String(error), hint: error.hint || '' };
}
