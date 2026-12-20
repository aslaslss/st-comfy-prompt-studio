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

const APPEARANCE_CLOTHING_RE = /(裙|衣|裤|鞋|袜|帽|外套|内衣|配饰|首饰|项链|耳环|围巾|手套|腰带|制服|校服|汉服|和服|旗袍|礼服|西装|睡衣|泳装|\b(uniform|dress|skirt|shirt|blouse|pants|trousers|jeans|shorts|shoes?|boots?|socks?|stockings?|hat|cap|coat|jacket|hoodie|sweater|cardigan|bra|panties|underwear|lingerie|gloves?|scarf|necklace|earrings?|bracelet|belt|ribbon|maid outfit)\b)/i;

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
        sceneRandomCount: 4,
        sceneRandomMagic: false,
        sceneRandomNsfw: false,
        sceneRandomCats: [],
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

export function appearanceHasClothing(text) {
    return APPEARANCE_CLOTHING_RE.test(String(text || ''));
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
