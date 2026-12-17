/**
 * Main UI for Comfy Prompt Studio.
 *
 * The UI is plain HTML/CSS/JS inside one vanilla overlay. There are two tabs:
 *  - 标签工作台: prompt presets, capsule editor, tag library, generation preview
 *  - 出图设置: profiles, ComfyUI connection, model/generation params, fixed prompts,
 *    triggers, LoRA stack, workflow JSON, AI/translation and backup tools.
 *
 * All host DOM ids and CSS classes are namespaced with `cps-` / `#cps-`.
 */
import {
    initSettings,
    getSettings,
    saveSettingsSoon,
    getActiveProfile,
    getProfiles,
    setActiveProfile,
    createProfile,
    duplicateProfile,
    renameProfile,
    deleteProfile,
    updateActiveProfile,
    exportProfileBundle,
    importProfileBundle,
    getWorkflows,
    createWorkflow,
    saveWorkflow,
    importWorkflow,
    deleteWorkflow,
    getFixedPresets,
    getActiveFixedPreset,
    createFixedPreset,
    saveFixedPreset,
    deleteFixedPreset,
    setActiveFixedPreset,
    getSizePresets,
    addSizePreset,
    getRandomRules,
    saveRandomRules,
    getTranslationSettings,
    saveTranslationSettings,
    syncActiveApiProfile,
    getApiProfiles,
    getActiveApiProfile,
    setActiveApiProfile,
    saveActiveApiProfile,
    createApiProfile,
    renameApiProfile,
    deleteApiProfile,
    exportApiProfileBundle,
    importApiProfileBundle,
    getCapabilities,
    cacheCapabilities,
    addLora,
    updateLora,
    removeLora,
    getUiState,
    setUiState,
    saveDraftText,
    getDraftText,
    replaceSettings,
    updateConnection,
    getPackSettings,
    savePackSettings,
    saveActiveProfileNow,
    getExtractPrefs,
    saveExtractPrefs,
    makeId,
    deepClone,
} from './profileManager.js';
import {
    saveCategory,
    deleteCategoryWithTags,
    getCategories,
    getTags,
    saveTag,
    saveTags,
    deleteTag,
    deleteTags,
    getPromptPresets,
    savePromptPreset,
    deletePromptPreset,
    getHistory,
    deleteHistory,
    clearHistory,
    addHistory,
    countRecords,
    buildDatabaseBackup,
    restoreDatabaseBackup,
    bulkPutChunked,
    deleteTagsByPack,
    deleteCategoriesByIds,
    getCharacters,
    saveCharacter,
    saveCharacters,
    deleteCharacter,
    getOutfits,
    saveOutfit,
    saveOutfits,
    deleteOutfit,
} from './db.js';
import {
    parseImportText,
    parseCsvLine,
    hasCjk,
    detectImportFormat,
} from './tagImport.js';
import {
    loadLocalManifest,
    fetchRemotePackList,
    fetchPackText,
    mergePackLists,
    normalizePackSettings,
    describePackError,
    MIRROR_MODES,
    DEFAULT_REMOTE,
    packBasename,
} from './packManager.js';
import {
    ComfyClient,
    TaskQueue,
    ComfyUiError,
    CancelledError,
    formatComfyError,
    createComfyStatusText,
    extractOutputImages,
    normalizeApiUrl,
} from './comfyApi.js';
import {
    parsePrompt,
    serializeTags,
    serializeTagsForPrompt,
    toggleTag,
    adjustTagWeight,
    removeTagAt,
    moveTag,
    estimateTokens,
    randomPickTags,
    splitRuleTerms,
    tagMatchesQuery,
    normalizeTagKey,
    parseBilingualLine,
    cleanTagText,
    createTag,
} from './promptParser.js';
import {
    normalizeRandomRules,
    prepareRandomRules,
    getActiveTemplate,
    buildSmartCategories,
    applySmartFill,
    assignNsfwToTemplate,
    stripNsfwFromTemplate,
    setTemplateCategory,
    clearTemplateCategories,
    summarizeTemplate,
    createBlankTemplate,
    createTemplateCopy,
    upsertTemplate,
    selectTemplate,
    renameTemplate,
    deleteTemplate,
    fillCommonExcludeWords,
    inferSemanticFromName,
    classifyCategory,
    isNsfwCategory,
    isBulkCategory,
    SEMANTIC_LABELS,
    templateModeOf,
    templateHasAnyRule,
    RANDOM_MODES,
} from './randomRules.js';
import {
    buildTagSearchIndex,
    analyzeCompletion,
    searchTags,
    applyCompletion,
} from './tagAutocomplete.js';
import {
    validateWorkflowJson,
    scanWorkflow,
    autoBindWorkflow,
    applyBindings,
    evaluateTriggers,
    assemblePrompts,
    buildPlaceholderContext,
    planLoraApplication,
    resolveWorkflow,
    buildLoraSyntax,
    getWorkflowPlaceholderUsage,
    normalizeSeedForGeneration,
    PLACEHOLDERS,
} from './workflowEngine.js';
import {
    aiComposeTags,
    generateStoryPrompt,
    getActiveStCardInfo,
    subscribeStCardChanges,
    translateTagList,
    translateTextToTags,
    sendImageToChat,
    getRecentChatExcerpt,
    getLatestChatMessageText,
    getCharacterName,
    getHostFeatureStatus,
    getSTContext,
    requestAiCompletion,
    testAiConnection,
    describeAiRoute,
    resolveApiEndpoints,
    formatApiEndpointsPreview,
    fetchModelList,
    IntegrationError,
    renameDownload,
} from './stIntegration.js';
import { openWorkflowVisualizer, getVisualizerCapabilities } from './workflowVisualizer.js';
import { comboControlHtml, createComboboxManager } from './combobox.js';
import { buildTagLookup, buildGlossaryItems, summarizeGlossary } from './editorGlossary.js';
import {
    OUTFIT_PARTS,
    OUTFIT_PART_IDS,
    CHARACTER_GENDERS,
    CHARACTER_STYLES,
    CHARACTER_SOURCE_TYPES,
    outfitPartLabel,
    normalizeOutfitPart,
    genderLabel,
    normalizeGender,
    styleLabel,
    normalizeCharacterStyle,
    normalizeOutfitStyle,
    normalizeCharacterSourceType,
    normalizeCharacter,
    normalizeOutfit,
    normalizeBoundLora,
    buildOutfitOnlyPrompt,
    normalizeMossOutfitText,
    normalizeMossAppearanceText,
    composeWardrobeWritePrompt,
    composePureOutfitPrompt,
    outfitPromptText,
    joinPromptFragments,
    composeWardrobePrompt,
    recommendedOutfitsFor,
    filterCharacters,
    filterOutfits,
    characterBoundCardKey,
    countUnboundCharacters,
    buildOutfitSourceBadge,
    combineOutfitsToSet,
    mergeCharacterWithExisting,
    collectLibraryOutfitBuckets,
    makeWardrobeId,
    classifyOutfitPart,
} from './wardrobe.js';
import {
    EXTRACT_STYLES,
    EXTRACT_MODES,
    getExtractStyle,
    normalizeExtractMode,
    buildExtractSystemPrompt,
    buildExtractUserPrompt,
    parseExtractionResponse,
    buildOutfitCatalog,
    findOutfitDuplicate,
    normalizeOutfitName,
    buildStyleConversionSystemPrompt,
    buildStyleConversionUserPrompt,
    parseStyleConversionResponse,
} from './extractPrompts.js';
import {
    collectWorldInfoNames,
    loadWorldInfoEntries,
    buildWorldInfoExtractionRows,
    loadShujukuTables,
    importShujukuJsonText,
    selectTablesSmart,
    tableMetaLabel,
    rowPreviewInfo,
    buildExtractionRows,
    filterColumnsForExtraction,
    resolveColumnState,
    columnOverrideKey,
    tableRowCount,
    getShujukuApi,
} from './loreDatabaseAdapter.js';
import {
    escapeHtml,
    toast,
    openModal,
    confirmDialog,
    promptDialog,
    downloadJson,
    downloadBlob,
    pickFile,
    copyText,
    formatDateTime,
    formatRelativeTime,
    formatDuration,
    debounce,
    fileSafeName,
    clamp,
    createImageThumbnail,
} from './uiKit.js';

const CJK_RE = /[\u2e80-\u2fff\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const MAIN_ID = 'cps-root';
const GRID_PAGE_SIZE = 120;
let activeApp = null;

function uiDefaults() {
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
    };
}

function truncateText(value, max = 40) {
    const text = String(value ?? '').trim();
    if (text.length <= max) return text;
    return `${text.slice(0, Math.max(1, max - 1))}…`;
}

const APPEARANCE_CLOTHING_RE = /(裙|衣|裤|鞋|袜|帽|外套|内衣|配饰|首饰|项链|耳环|围巾|手套|腰带|制服|校服|汉服|和服|旗袍|礼服|西装|睡衣|泳装|\b(uniform|dress|skirt|shirt|blouse|pants|trousers|jeans|shorts|shoes?|boots?|socks?|stockings?|hat|cap|coat|jacket|hoodie|sweater|cardigan|bra|panties|underwear|lingerie|gloves?|scarf|necklace|earrings?|bracelet|belt|ribbon|maid outfit)\b)/i;

function appearanceHasClothing(text) {
    return APPEARANCE_CLOTHING_RE.test(String(text || ''));
}

function sourceTypeLabel(sourceType) {
    return CHARACTER_SOURCE_TYPES.find((item) => item.id === sourceType)?.label || '手动';
}

function worldSourceLabel(source) {
    if (source === 'character') return '角色绑定';
    if (source === 'chat') return '聊天绑定';
    if (source === 'global') return '全局启用';
    return source || '';
}

function downloadTextFile(fileName, text, mime = 'application/json;charset=utf-8') {
    downloadBlob(fileName, new Blob([text], { type: mime }));
}

function isCjk(text) {
    return CJK_RE.test(String(text ?? ''));
}

function pluralTags(count) {
    return `${count} 个标签`;
}

function safeBackgroundUrl(url) {
    const value = String(url || '').trim();
    if (!value) return '';
    if (/^(https?:|data:image\/|blob:)/i.test(value)) return value;
    return '';
}

function htmlValue(value) {
    return escapeHtml(value ?? '');
}

function checkbox(checked) {
    return checked ? 'checked' : '';
}

function selectedValue(value, candidate) {
    return String(value) === String(candidate) ? 'selected' : '';
}

function optionList(values, current, placeholder = '') {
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

function normalizeUrlOrEmpty(url) {
    try {
        return normalizeApiUrl(url);
    } catch {
        return '';
    }
}

function describeError(error) {
    if (!error) return { message: '未知错误', hint: '' };
    if (error instanceof IntegrationError || error instanceof ComfyUiError) {
        return { message: error.message, hint: error.hint || '' };
    }
    return { message: error.message || String(error), hint: error.hint || '' };
}

export class PromptStudioApp {
    constructor() {
        this.root = null;
        this.mounted = false;
        this.booted = false;
        this.bootPromise = null;
        this.isOpen = false;
        this.destroyed = false;

        this.categories = [];
        this.tags = [];
        this.presets = [];
        this.activePresetId = '';
        this.editorText = '';
        this.editorTags = [];
        this.libraryQuery = '';
        this.categoryId = 'all';
        this.librarySelection = new Set();
        this.presetSearch = '';
        this.presetSort = 'updated';

        this.workflowDirty = false;
        this.connectionError = '';
        this.lastError = '';
        this.exportIncludeHistory = true;
        this.exportIncludeImages = true;
        this.collapsedSections = new Set();

        this.previewResult = null;
        this.previewUrls = [];
        this.liveProgress = { stage: '空闲', percent: 0, active: false, error: false };
        this.busyCount = 0;
        this.busyLabel = '';
        this.appDialogs = new Set();
        this.historyCount = 0;
        this.dragIndex = null;
        this.gridRenderLimit = GRID_PAGE_SIZE;
        this.packList = [];
        this.packListLoaded = false;
        this.packListSource = 'builtin';
        this.packListMessage = '';
        this.packBusy = false;
        this.tagIndex = [];
        this.tagLookup = null;
        this.characters = [];
        this.outfits = [];
        this.historyRecords = [];
        this.wardrobeRenderUrls = [];
        this.pendingClassifyCharacterIds = [];
        this.activeStCard = { cardKey: '', cardName: '', kind: 'none', avatar: '' };
        this.unbindStCardEvents = null;
        this.storyPromptState = null;
        this.combobox = null;
        this.mobileSidebarOpen = false;
        this.wasMobileViewport = null;
        this.mobileQuickExpanded = false;
        this.ruleLoraOptions = [];
        this.profileDirty = false;
        this.historyFilter = 'all';
        this.mixOutfitIds = new Set();
        this.mixPreviewCollapsed = false;
        this.mixPreviewForcedOpen = false;
        this.expandedOutfitPromptIds = new Set();
        this.libraryOutfitSlot = [];
        this.characterQuery = '';
        this.outfitQuery = '';
        this.libraryOutfitPart = 'all';
        this.libraryOutfitQuery = '';
        this.libraryOutfitLimit = 120;
        this.extractState = null;
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        this.aiModelsLoading = false;
        this.aiTestingConnection = false;
        this.aiTestingTranslation = false;
        this.ac = {
            open: false,
            el: null,
            target: null,
            items: [],
            index: 0,
            context: null,
            timer: null,
            composing: false,
        };

        this.saveDraftDebounced = debounce((text) => {
            try {
                saveDraftText(text);
            } catch (error) {
                console.warn('[CPS] draft save failed', error);
            }
        }, 500);
        this.refreshCapsulesDebounced = debounce(() => {
            this.renderCapsules();
            this.updateEditorMeta();
            this.refreshLibrarySelection();
        }, 250);
        this.validateWorkflowDebounced = debounce(() => this.updateWorkflowValidationUI(), 300);
    }

    /* ------------------------------------------------------------------ */
    /* Boot and lifecycle                                                  */
    /* ------------------------------------------------------------------ */

    async boot() {
        if (this.booted) return this;
        if (this.bootPromise) return this.bootPromise;
        this.bootPromise = (async () => {
            this.settings = initSettings();
            this.activeStCard = getActiveStCardInfo();
            let dbError = null;
            try {
                // Deliberately no default tag library or example workflow. The
                // user imports their own data; only empty stores are opened.
                const [categories, tags, presets, characters, outfits] = await Promise.all([
                    getCategories(),
                    getTags(),
                    getPromptPresets(),
                    getCharacters(),
                    getOutfits(),
                ]);
                this.categories = categories;
                this.tags = tags;
                this.presets = presets;
                this.characters = characters;
                this.outfits = outfits;
                this.rebuildTagIndex();
            } catch (error) {
                dbError = error;
                console.error('[CPS] IndexedDB init failed', error);
            }
            this.editorText = getDraftText();
            this.editorTags = parsePrompt(this.editorText);
            this.activePresetId = this.presets.find((preset) => preset.text === this.editorText)?.id || '';
            this.queue = new TaskQueue({
                concurrency: this.settings.connection?.concurrency || 2,
                onChange: (stats) => this.onQueueChange(stats),
            });
            this.ensureClient({ silent: true });
            this.mount();
            this.booted = true;
            if (dbError) {
                toast('标签库与历史存储不可用，核心设置和出图仍可使用。', 'error', {
                    title: 'IndexedDB 初始化失败',
                    hint: dbError.message,
                });
            }
            this.countHistory().catch(() => {});
            this.updateHostIndicators();
            return this;
        })();
        return this.bootPromise;
    }

    async open(tab = '') {
        await this.boot();
        if (this.destroyed || !this.mounted) return;
        // Force the workbench to be the last direct child of <body> so it can
        // never be trapped inside a host stacking context (#sheld, drawers…).
        this.ensureTopLayer();
        // Re-calibrate the active SillyTavern character card every time the
        // workbench opens (covers hosts that miss CHAT_CHANGED).
        this.refreshActiveStCard({ silent: true });
        // Mobile always starts with the presets sidebar collapsed so the
        // editor owns the full viewport; desktop keeps its saved preference.
        this.mobileSidebarOpen = false;
        this.mobileQuickExpanded = false;
        if (this.root.hidden) {
            this.root.hidden = false;
            this.isOpen = true;
            document.body.classList.add('cps-body-lock');
            this.renderAll();
            this.switchTab(tab || this.uiState().activeTab || 'workbench', { persist: Boolean(tab) });
            this.applyTheme();
            this.applyShellState();
            requestAnimationFrame(() => {
                if (this.root && (this.root.parentNode !== document.body || document.body.lastElementChild !== this.root)) {
                    document.body.appendChild(this.root);
                }
                this.root?.querySelector('.cps-shell')?.classList.add('is-open');
                this.root?.querySelector('.cps-shell input, .cps-shell button')?.focus?.();
            });
        } else {
            this.switchTab(tab || this.uiState().activeTab || 'workbench', { persist: Boolean(tab) });
        }
    }

    /**
     * Keeps #cps-root as the last direct child of document.body and collapses
     * the SillyTavern extensions dropdown that would otherwise intercept taps
     * on mobile.
     */
    ensureTopLayer() {
        if (!this.root) return;
        if (this.root.parentNode !== document.body || document.body.lastElementChild !== this.root) {
            document.body.appendChild(this.root);
        }
        this.closeHostExtensionMenu();
    }

    closeHostExtensionMenu() {
        try {
            const menu = document.getElementById('extensionsMenu');
            if (menu) {
                try {
                    const jq = window.jQuery || window.$;
                    if (typeof jq === 'function') {
                        const wrapped = jq(menu);
                        wrapped.stop?.(true, true);
                        wrapped.fadeOut?.(120);
                    }
                } catch {
                    // ignore jQuery differences
                }
                menu.style.display = 'none';
                menu.classList.remove('open', 'show');
                menu.setAttribute('aria-hidden', 'true');
            }
            const button = document.getElementById('extensionsMenuButton');
            if (button) button.setAttribute('aria-expanded', 'false');
        } catch {
            // host DOM is optional (tests / early bootstrap)
        }
    }

    close({ force = false } = {}) {
        if (!this.root || this.root.hidden) return;
        this.saveDraftDebounced.flush(this.editorText);
        for (const modal of [...this.appDialogs]) {
            try {
                modal.close();
            } catch {
                // ignore
            }
        }
        this.appDialogs.clear();
        this.closeAutocomplete();
        this.root.hidden = true;
        this.isOpen = false;
        document.body.classList.remove('cps-body-lock');
        if (!force) {
            this.root.querySelector('.cps-shell')?.classList.remove('is-open');
        }
    }

    async requestClose() {
        if (!this.isOpen) return;
        if (this.workflowDirty) {
            const close = await confirmDialog({
                title: '还有未保存的工作流修改',
                message: '关闭工作台会丢弃这些修改。要先去「出图设置」里保存吗？',
                confirmText: '丢弃并关闭',
                danger: true,
            });
            if (!close) {
                this.switchTab('settings');
                return;
            }
            this.workflowDirty = false;
        }
        this.close();
    }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        try {
            this.close({ force: true });
        } catch {
            // ignore
        }
        this.saveDraftDebounced.cancel();
        this.refreshCapsulesDebounced.cancel();
        this.validateWorkflowDebounced.cancel();
        this.closeAutocomplete();
        this.combobox?.destroy();
        this.combobox = null;
        try {
            this.unbindStCardEvents?.();
        } catch {
            // ignore
        }
        this.unbindStCardEvents = null;
        if (this.onDocumentPointerDown) document.removeEventListener('pointerdown', this.onDocumentPointerDown);
        if (this.onWindowResize) window.removeEventListener('resize', this.onWindowResize);
        this.queue?.destroy?.();
        this.busyCount = 0;
        this.busyLabel = '';
        this.tagIndex = [];
        document.removeEventListener('keydown', this.onDocumentKeyDown);
        this.revokePreviewUrls();
        this.ac.el?.remove();
        this.ac.el = null;
        this.root?.remove();
        document.body.classList.remove('cps-light-theme', 'cps-body-lock');
        this.root = null;
        this.mounted = false;
        if (activeApp === this) activeApp = null;
    }

    countHistory() {
        return countRecords('history').then((count) => {
            this.historyCount = count;
            this.updateStorageCountsUI();
            return count;
        });
    }

    mount() {
        if (this.mounted) return;
        document.getElementById(MAIN_ID)?.remove();
        const root = document.createElement('div');
        root.id = MAIN_ID;
        root.className = 'cps-overlay';
        root.hidden = true;
        root.innerHTML = this.shellTemplate();
        document.body.appendChild(root);
        this.root = root;
        this.mounted = true;
        this.onDocumentKeyDown = (event) => this.handleDocumentKeyDown(event);
        document.addEventListener('keydown', this.onDocumentKeyDown);
        root.addEventListener('click', (event) => this.onRootClick(event));
        root.addEventListener('input', (event) => this.onRootInput(event));
        root.addEventListener('change', (event) => this.onRootChange(event));
        root.addEventListener('keydown', (event) => this.onRootKeyDown(event));
        root.addEventListener('wheel', (event) => this.onCapsuleWheel(event), { passive: false });
        root.addEventListener('dragstart', (event) => this.onCapsuleDragStart(event));
        root.addEventListener('dragover', (event) => this.onCapsuleDragOver(event));
        root.addEventListener('drop', (event) => this.onCapsuleDrop(event));
        root.addEventListener('compositionstart', (event) => {
            if (!this.isAutocompleteTarget(event.target)) return;
            this.ac.composing = true;
            this.closeAutocomplete();
        });
        root.addEventListener('compositionend', (event) => {
            if (!this.isAutocompleteTarget(event.target)) return;
            this.ac.composing = false;
            this.scheduleAutocomplete(event.target, 30);
        });
        this.onDocumentPointerDown = (event) => {
            if (!this.ac.open) return;
            const popup = this.ac.el;
            if (popup && popup.contains(event.target)) return;
            if (this.ac.target && (event.target === this.ac.target || this.ac.target.contains?.(event.target))) return;
            this.closeAutocomplete();
        };
        document.addEventListener('pointerdown', this.onDocumentPointerDown, true);
        this.combobox = createComboboxManager({ getList: (key, input) => this.comboListFor(key, input) });
        this.combobox.attach();
        this.onWindowResize = () => {
            this.closeAutocomplete();
            this.syncMobileViewport();
            this.combobox?.position?.();
        };
        window.addEventListener('resize', this.onWindowResize);
        this.activeStCard = getActiveStCardInfo();
        this.unbindStCardEvents = subscribeStCardChanges(() => this.handleStCardChanged());
        this.applyTheme();
        this.wasMobileViewport = this.isMobileViewport();
        this.applyShellState();
        this.renderAll();
        this.updateBusyIndicator();
        this.updateHostIndicators();
    }

    shellTemplate() {
        return `
<div class="cps-scrim" data-action="close-main" aria-hidden="true"></div>
<div class="cps-shell" id="cps-shell" role="dialog" aria-modal="true" aria-labelledby="cps-brand-title">
    <header class="cps-header">
        <div class="cps-brand">
            <span class="cps-brand-mark" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="22" height="22" fill="none">
                    <circle cx="16" cy="16" r="11" stroke="currentColor" stroke-width="1.6"/>
                    <path d="M16 5 L20.5 16 L16 27 L11.5 16 Z" stroke="currentColor" stroke-width="1.2"/>
                    <circle cx="16" cy="16" r="3.2" fill="currentColor"/>
                </svg>
            </span>
            <div class="cps-brand-copy">
                <b id="cps-brand-title">ComfyUI 全能提示词工作台</b>
                <span class="cps-meta" id="cps-host-badge">正在读取配置…</span>
            </div>
        </div>
        <nav class="cps-tabs" aria-label="主要视图">
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="workbench">标签工作台</button>
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="wardrobe">角色与衣柜</button>
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="settings">出图设置</button>
        </nav>
        <div class="cps-header-actions">
            <span class="cps-queue-chip" id="cps-queue-badge"><i class="fa-solid fa-circle"></i><span>空闲</span></span>
            <span class="cps-busy-chip" id="cps-busy-chip" hidden role="status" aria-live="polite" aria-busy="false" title="当前没有正在执行的异步任务"><i class="fa-solid fa-circle-notch" aria-hidden="true"></i><span></span></span>
            <button type="button" class="cps-header-btn" data-action="open-ai" title="用当前酒馆 LLM 从标签库选词">
                <i class="fa-solid fa-wand-magic-sparkles"></i><span>AI 组词</span>
            </button>
            <button type="button" class="cps-header-btn" data-action="open-history" title="查看生图历史">
                <i class="fa-solid fa-clock-rotate-left"></i><span>历史</span>
            </button>
            <button type="button" class="cps-icon-btn" data-action="toggle-theme" title="切换明暗主题">
                <i class="fa-solid fa-sun" id="cps-theme-icon"></i>
            </button>
            <button type="button" class="cps-icon-btn" data-action="toggle-sidebar" title="收起/展开预设栏" id="cps-sidebar-toggle">
                <i class="fa-solid fa-angles-left"></i>
            </button>
            <button type="button" class="cps-icon-btn" data-action="close-main" title="关闭工作台" aria-label="关闭工作台">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
    </header>
    <div class="cps-body">
        <div class="cps-sidebar-scrim" data-action="close-sidebar-drawer" aria-hidden="true"></div>
        <aside class="cps-sidebar" id="cps-sidebar" aria-label="提示词预设栏">
            <div class="cps-side-head">
                <div><b>提示词预设</b><span class="cps-meta" id="cps-preset-count"></span></div>
                <div class="cps-side-head-actions">
                    <button type="button" class="cps-icon-btn" data-action="preset-new" title="把当前编辑区保存为新预设">
                        <i class="fa-solid fa-plus"></i>
                    </button>
                    <button type="button" class="cps-icon-btn cps-sidebar-close" data-action="close-sidebar-drawer" title="收起预设栏" aria-label="收起预设栏">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>
            <div class="cps-side-tools">
                <div class="cps-searchbox">
                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                    <input id="cps-preset-search" class="cps-input" type="search" placeholder="搜索预设名称或内容" autocomplete="off">
                </div>
                <select id="cps-preset-sort" class="cps-input cps-select" aria-label="预设排序">
                    <option value="updated">时间 后→先</option>
                    <option value="name">名称 A→Z</option>
                </select>
            </div>
            <div class="cps-preset-list" id="cps-preset-list"></div>
            <div class="cps-side-foot">
                <button type="button" class="cps-side-foot-btn" data-action="export-all"><i class="fa-solid fa-file-export"></i>导出数据</button>
                <button type="button" class="cps-side-foot-btn" data-action="import-all"><i class="fa-solid fa-file-import"></i>导入数据</button>
            </div>
        </aside>
        <main class="cps-content">
            <section class="cps-pane cps-pane-workbench" id="cps-pane-workbench">
                <div class="cps-workbench-scroll">
                    <section class="cps-card cps-editor-card">
                        <div class="cps-card-head">
                            <div class="cps-card-heading">
                                <b>提示词编辑</b>
                                <span class="cps-meta" id="cps-editor-meta"></span>
                            </div>
                            <div class="cps-segmented" role="group" aria-label="编辑视图">
                                <button type="button" data-action="editor-mode" data-mode="capsule"><i class="fa-solid fa-capsules"></i>胶囊</button>
                                <button type="button" data-action="editor-mode" data-mode="text"><i class="fa-solid fa-align-left"></i>文本</button>
                            </div>
                        </div>
                        <div class="cps-editor-toolbar">
                            <div class="cps-tool-group cps-tool-group-main">
                                <button type="button" class="cps-tool cps-tool-story" data-action="story-prompt-open" title="读取最近酒馆剧情，联动角色库生成提示词"><i class="fa-solid fa-book-open"></i>剧情生词</button>
                                <button type="button" class="cps-tool" data-action="random-tag"><i class="fa-solid fa-shuffle"></i>随机 Tag</button>
                                <button type="button" class="cps-tool" data-action="translate-tags"><i class="fa-solid fa-language"></i>翻译 Tag</button>
                                <button type="button" class="cps-mode-pill" data-action="random-mode-toggle" id="cps-random-mode-badge" title="随机写入模式：点击切换 替换编辑区 / 追加到编辑区">替换编辑区</button>
                                <button type="button" class="cps-tool" data-action="random-rules"><i class="fa-solid fa-sliders"></i>随机规则</button>
                            </div>
                            <span class="cps-tool-divider" aria-hidden="true"></span>
                            <div class="cps-tool-group cps-tool-group-clean">
                                <button type="button" class="cps-tool" data-action="clear-disabled"><i class="fa-solid fa-eraser"></i>清空禁用</button>
                                <button type="button" class="cps-tool" data-action="clear-all"><i class="fa-solid fa-trash-can"></i>清空所有</button>
                                <button type="button" class="cps-tool" data-action="toggle-cap-delete" id="cps-cap-delete-btn"><i class="fa-solid fa-eye-slash"></i><span id="cps-cap-delete-label">隐藏删除</span></button>
                                <label class="cps-check cps-check-compact cps-ac-toggle" title="输入提示词时实时联想标签库（可随时关闭）">
                                    <input type="checkbox" data-bind="ui.autoMatch" data-bind-type="boolean" checked>
                                    <span>输入自动匹配</span>
                                </label>
                            </div>
                        </div>
                        <div class="cps-quick-translate">
                            <i class="fa-solid fa-language cps-quick-translate-icon" aria-hidden="true"></i>
                            <input id="cps-quick-zh" class="cps-input" type="text" placeholder="输入中文，回车译成英文标签" autocomplete="off">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="translate-quick">译入</button>
                        </div>
                        <div class="cps-editor-surface">
                            <div class="cps-capsules" id="cps-editor-capsules" aria-label="标签胶囊"></div>
                            <textarea class="cps-editor-text" id="cps-editor-text" spellcheck="false" placeholder="输入英文 Danbooru 标签，用逗号分隔。也可以切到胶囊视图点击标签库。"></textarea>
                        </div>
                        <div class="cps-glossary" id="cps-editor-glossary" aria-label="中文匹配对照栏">
                            <div class="cps-glossary-head">
                                <span class="cps-glossary-title"><i class="fa-solid fa-language" aria-hidden="true"></i>中文匹配对照</span>
                                <span class="cps-meta" id="cps-glossary-summary"></span>
                                <button type="button" class="cps-glossary-toggle" id="cps-glossary-toggle" data-action="glossary-toggle" aria-expanded="true" title="收起/展开中文对照栏">
                                    <i class="fa-solid fa-chevron-up" aria-hidden="true"></i><span id="cps-glossary-toggle-label">收起</span>
                                </button>
                            </div>
                            <div class="cps-glossary-list" id="cps-glossary-list" aria-live="polite"></div>
                        </div>
                        <div class="cps-editor-foot">
                            <span class="cps-meta" id="cps-editor-count"></span>
                            <span class="cps-token-count" id="cps-token-count">≈ 0 tokens</span>
                        </div>
                    </section>

                    <section class="cps-card cps-library-card" id="cps-library-card">
                        <div class="cps-card-head">
                            <div class="cps-card-heading">
                                <b>分类标签库</b>
                                <span class="cps-meta" id="cps-library-total"></span>
                            </div>
                            <div class="cps-card-head-actions">
                                <button type="button" class="cps-icon-btn" data-action="library-refresh" title="从 IndexedDB 重新读取"><i class="fa-solid fa-rotate"></i></button>
                                <button type="button" class="cps-icon-btn" data-action="toggle-library" title="折叠标签库"><i class="fa-solid fa-chevron-up"></i></button>
                            </div>
                        </div>
                        <div id="cps-library-body">
                            <div class="cps-library-tools">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="batch-import"><i class="fa-solid fa-file-arrow-up"></i>批量导入Tag</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="open-packs"><i class="fa-solid fa-box-open"></i>词库包 / 可选下载</button>
                                <label class="cps-check cps-check-compact">
                                    <input type="checkbox" data-bind="ui.autoAddSearch" data-bind-type="boolean">
                                    <span>搜索的Tag自动加到提示词</span>
                                </label>
                                <label class="cps-check cps-check-compact">
                                    <input type="checkbox" data-bind="ui.showTagImages" data-bind-type="boolean">
                                    <span>显示示意图</span>
                                </label>
                                <div class="cps-inline-field cps-tag-size-field">
                                    <span>尺寸</span>
                                    <select class="cps-input cps-select cps-select-sm" data-select-action="tag-size-set" aria-label="标签尺寸">
                                        <option value="sm">小</option>
                                        <option value="md">中</option>
                                        <option value="lg">大</option>
                                    </select>
                                </div>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="toggle-edit-mode" id="cps-edit-mode-btn">编辑模式</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="category-add"><i class="fa-solid fa-plus"></i>添加分类</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="category-manage">管理分类</button>
                            </div>
                            <div class="cps-library-searchbar">
                                <div class="cps-searchbox">
                                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                                    <input id="cps-library-search" class="cps-input" type="search" placeholder="搜索中文或英文 Tag（回车可按设置快速加入）" autocomplete="off">
                                </div>
                                <span class="cps-meta" id="cps-library-count"></span>
                            </div>
                            <div class="cps-edit-bar" id="cps-edit-bar" hidden></div>
                            <div class="cps-category-nav" id="cps-category-nav" role="tablist" aria-label="标签分类"></div>
                            <div class="cps-tag-grid cps-tags-md" id="cps-tag-grid"></div>
                            <div class="cps-library-foot">
                                <span class="cps-meta" id="cps-library-footnote"></span>
                                <span class="cps-meta" id="cps-library-selection"></span>
                            </div>
                        </div>
                    </section>

                    <section class="cps-card cps-preview-card" id="cps-preview-card">
                        <div class="cps-card-head">
                            <div class="cps-card-heading">
                                <b>最近出图</b>
                                <span class="cps-status" id="cps-generation-status">空闲</span>
                            </div>
                            <div class="cps-card-head-actions">
                                <button type="button" class="cps-icon-btn" data-action="toggle-preview" title="折叠出图预览"><i class="fa-solid fa-chevron-up"></i></button>
                            </div>
                        </div>
                        <div class="cps-live-progress" id="cps-live-progress"></div>
                        <div class="cps-preview-body" id="cps-preview-body"></div>
                    </section>
                </div>
                <footer class="cps-actionbar">
                    <div class="cps-actionbar-group">
                        <button type="button" class="cps-btn cps-btn-ghost" data-action="open-add-tag"><i class="fa-solid fa-plus"></i>添加Tag</button>
                        <button type="button" class="cps-btn cps-btn-ghost" data-action="share-tags"><i class="fa-solid fa-share-nodes"></i>批量分享Tag</button>
                        <button type="button" class="cps-btn cps-btn-ghost" data-action="batch-delete"><i class="fa-solid fa-trash-can"></i>批量删除</button>
                    </div>
                    <div class="cps-actionbar-group cps-actionbar-mid" id="cps-queue-detail"></div>
                    <div class="cps-actionbar-group">
                        <button type="button" class="cps-btn cps-btn-danger-outline" data-action="abort"><i class="fa-solid fa-stop"></i>中止生成</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-generate-btn" data-action="generate"><i class="fa-solid fa-bolt"></i>一键生成</button>
                    </div>
                </footer>
            </section>
            <section class="cps-pane cps-pane-wardrobe" id="cps-pane-wardrobe" hidden>
                <div class="cps-wardrobe-scroll" id="cps-wardrobe-root"></div>
            </section>
            <section class="cps-pane cps-pane-settings" id="cps-pane-settings" hidden>
                <div class="cps-settings-scroll" id="cps-settings-root"></div>
            </section>
        </main>
    </div>
</div>`;
    }

    /* ------------------------------------------------------------------ */
    /* Small state helpers                                                 */
    /* ------------------------------------------------------------------ */

    uiState() {
        return { ...uiDefaults(), ...(getSettings().ui || {}) };
    }

    saveUi(patch) {
        const next = setUiState(patch);
        this.applyShellState();
        return next;
    }

    currentProfile() {
        return getActiveProfile();
    }

    currentFixed() {
        return getActiveFixedPreset();
    }

    currentWorkflow() {
        const profile = this.currentProfile();
        if (!profile) return null;
        return getWorkflows()[profile.workflowId] || null;
    }

    capabilities() {
        return getCapabilities() || {};
    }

    currentHostFeatures() {
        return getHostFeatureStatus();
    }

    updateHostIndicators() {
        if (!this.root && !document.getElementById('cps-settings-connection')) return;
        const profile = this.currentProfile();
        const cache = this.capabilities();
        const cacheFresh = Boolean(cache?.fetchedAt) && normalizeUrlOrEmpty(cache.apiUrl) === normalizeUrlOrEmpty(this.settings?.connection?.apiUrl);
        const connectionText = cacheFresh
            ? `已缓存 ${cache.models?.length || 0} 个模型 · ${formatRelativeTime(cache.fetchedAt)}`
            : '未刷新连接 / 缓存已过期';
        const hostBadge = this.root?.querySelector('#cps-host-badge');
        if (hostBadge) {
            hostBadge.textContent = profile
                ? `档案：${profile.name || '未命名'} · ${connectionText}`
                : '尚未创建配置档案';
        }
        const profileEl = document.getElementById('cps-settings-profile');
        if (profileEl) profileEl.textContent = profile?.name || '无';
        const connectionEl = document.getElementById('cps-settings-connection');
        if (connectionEl) connectionEl.textContent = connectionText;
        const dot = document.getElementById('cps-settings-connection-dot');
        if (dot) {
            dot.classList.toggle('is-online', cacheFresh);
            dot.classList.toggle('is-offline', !cacheFresh);
        }
        const menuStatus = document.getElementById('cps-menu-status');
        if (menuStatus) {
            menuStatus.textContent = profile ? `当前：${profile.name}` : '尚未配置';
        }
    }

    ensureClient({ silent = false } = {}) {
        const url = String(getSettings().connection?.apiUrl || '').trim();
        try {
            const normalized = normalizeApiUrl(url);
            if (!this.client || this.client.apiUrl !== normalized) {
                this.client = new ComfyClient(normalized, {
                    timeoutSec: getSettings().connection?.timeoutSec || 1800,
                });
            }
            this.client.timeoutSec = Number(getSettings().connection?.timeoutSec) || 1800;
            if (this.queue) {
                this.queue.setConcurrency(Number(getSettings().connection?.concurrency) || 2);
            }
            return this.client;
        } catch (error) {
            if (!silent) this.reportError(error, 'ComfyUI 地址无效');
            return null;
        }
    }

    applyTheme() {
        if (!this.root) return;
        const theme = this.uiState().theme === 'light' ? 'light' : 'dark';
        this.root.classList.toggle('cps-theme-light', theme === 'light');
        document.body.classList.toggle('cps-light-theme', theme === 'light');
        const icon = this.root.querySelector('#cps-theme-icon');
        if (icon) icon.className = theme === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
    }

    isMobileViewport() {
        try {
            return Boolean(window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
        } catch {
            return false;
        }
    }

    syncMobileViewport() {
        if (!this.root) return;
        const mobile = this.isMobileViewport();
        if (this.wasMobileViewport !== mobile) {
            this.wasMobileViewport = mobile;
            this.mobileSidebarOpen = false;
            this.applyShellState();
        }
    }

    comboListFor(key, input) {
        if (key === 'rule-loras') return this.ruleLoraOptions || [];
        if (input?.dataset?.comboSource === 'viz') {
            const vizCaps = getVisualizerCapabilities();
            if (vizCaps) {
                const vizList = vizCaps[key];
                return Array.isArray(vizList) ? vizList : [];
            }
        }
        const caps = this.capabilities() || {};
        const list = caps[key];
        return Array.isArray(list) ? list : [];
    }

    applyShellState() {
        if (!this.root) return;
        const ui = this.uiState();
        const shell = this.root.querySelector('#cps-shell');
        if (!shell) return;
        const tab = ui.activeTab === 'settings' ? 'settings' : ui.activeTab === 'wardrobe' ? 'wardrobe' : 'workbench';
        shell.dataset.tab = tab;
        const mobile = this.isMobileViewport();
        const sidebarCollapsed = mobile ? !this.mobileSidebarOpen : Boolean(ui.sidebarCollapsed);
        shell.classList.toggle('is-mobile-viewport', mobile);
        shell.classList.toggle('is-sidebar-collapsed', sidebarCollapsed);
        shell.classList.toggle('is-sidebar-drawer-open', mobile && this.mobileSidebarOpen);
        shell.classList.toggle('is-library-collapsed', Boolean(ui.libraryCollapsed));
        shell.classList.toggle('is-preview-collapsed', Boolean(ui.previewCollapsed));
        const sidebarToggle = shell.querySelector('#cps-sidebar-toggle i');
        if (sidebarToggle) {
            sidebarToggle.className = sidebarCollapsed ? 'fa-solid fa-angles-right' : 'fa-solid fa-angles-left';
        }
        const sidebarToggleBtn = shell.querySelector('#cps-sidebar-toggle');
        if (sidebarToggleBtn) {
            sidebarToggleBtn.title = mobile
                ? (this.mobileSidebarOpen ? '收起提示词预设抽屉' : '展开提示词预设抽屉')
                : '收起/展开预设栏';
        }
        for (const tabButton of shell.querySelectorAll('.cps-tab')) {
            tabButton.classList.toggle('is-active', tabButton.dataset.tab === tab);
            tabButton.setAttribute('aria-selected', tabButton.dataset.tab === tab ? 'true' : 'false');
        }
        const workbench = shell.querySelector('#cps-pane-workbench');
        const wardrobe = shell.querySelector('#cps-pane-wardrobe');
        const settings = shell.querySelector('#cps-pane-settings');
        if (workbench) workbench.hidden = tab !== 'workbench';
        if (wardrobe) wardrobe.hidden = tab !== 'wardrobe';
        if (settings) settings.hidden = tab !== 'settings';
        const glossary = shell.querySelector('#cps-editor-glossary');
        if (glossary) {
            const collapsed = Boolean(ui.glossaryCollapsed);
            glossary.classList.toggle('is-collapsed', collapsed);
            const toggle = glossary.querySelector('#cps-glossary-toggle');
            if (toggle) {
                toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
                toggle.title = collapsed ? '展开中文对照栏' : '收起中文对照栏';
            }
            const label = glossary.querySelector('#cps-glossary-toggle-label');
            if (label) label.textContent = collapsed ? '展开' : '收起';
            const icon = glossary.querySelector('#cps-glossary-toggle i');
            if (icon) icon.className = collapsed ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
            const list = glossary.querySelector('#cps-glossary-list');
            if (list) list.hidden = collapsed;
        }
        const libraryBody = shell.querySelector('#cps-library-body');
        if (libraryBody) libraryBody.hidden = Boolean(ui.libraryCollapsed);
        const previewBody = shell.querySelector('#cps-preview-body');
        if (previewBody) previewBody.hidden = Boolean(ui.previewCollapsed);
        this.applyTheme();
        this.renderLibraryControls();
    }

    switchTab(tab, { persist = true } = {}) {
        const target = tab === 'settings' ? 'settings' : tab === 'wardrobe' ? 'wardrobe' : 'workbench';
        if (persist) setUiState({ activeTab: target });
        // Switching tabs on a phone always lands with the drawer closed.
        if (this.isMobileViewport()) this.mobileSidebarOpen = false;
        this.combobox?.close();
        this.applyShellState();
        if (target === 'settings') {
            this.renderSettings({ preserveScroll: false });
        } else if (target === 'wardrobe') {
            // Entering the wardrobe on a phone always starts with the quick
            // workbench collapsed into the slim bottom bar.
            if (this.isMobileViewport()) this.mobileQuickExpanded = false;
            this.renderWardrobe();
        } else {
            this.renderSidebar();
            this.renderEditor();
            this.renderLibrary();
            this.renderPreview();
            this.updateProgressUI();
        }
    }

    renderAll() {
        this.applyTheme();
        this.applyShellState();
        this.renderHeaderStatus();
        this.renderSidebar();
        this.renderEditor();
        this.renderLibraryControls();
        this.renderLibrary();
        this.renderPreview();
        this.updateProgressUI();
        if (this.uiState().activeTab === 'settings') {
            this.renderSettings({ preserveScroll: true });
        } else if (this.uiState().activeTab === 'wardrobe') {
            this.renderWardrobe();
        }
        this.updateHostIndicators();
    }

    renderHeaderStatus() {
        if (!this.root) return;
        const queueBadge = this.root.querySelector('#cps-queue-badge');
        if (queueBadge) {
            const stats = this.queue?.stats?.() || { active: 0, pending: 0 };
            const textNode = queueBadge.querySelector('span');
            if (textNode) textNode.textContent = createComfyStatusText(stats);
            queueBadge.classList.toggle('is-active', Boolean(stats.active || stats.pending));
            queueBadge.classList.toggle('is-error', Boolean(this.liveProgress?.error));
        }
        this.updateHostIndicators();
    }

    updateQueueBadgeOnly() {
        const queueBadge = this.root?.querySelector('#cps-queue-badge');
        if (!queueBadge) return;
        const stats = this.queue?.stats?.() || { active: 0, pending: 0 };
        const textNode = queueBadge.querySelector('span');
        if (textNode) textNode.textContent = createComfyStatusText(stats);
        queueBadge.classList.toggle('is-active', Boolean(stats.active || stats.pending));
        queueBadge.classList.toggle('is-error', Boolean(this.liveProgress?.error));
        const detail = this.root?.querySelector('#cps-queue-detail');
        if (detail) {
            detail.textContent = stats.active || stats.pending
                ? `${createComfyStatusText(stats)} · 并发上限 ${stats.concurrency}`
                : '队列空闲';
        }
    }

    onQueueChange(stats) {
        this.updateQueueBadgeOnly();
        this.updateProgressUI();
        if (stats.active === 0 && stats.pending === 0 && this.liveProgress?.active) {
            this.liveProgress.active = false;
            if (!this.liveProgress.error) this.liveProgress.stage = '空闲';
            this.updateProgressUI();
        }
    }

    /* ------------------------------------------------------------------ */
    /* Busy + errors                                                       */
    /* ------------------------------------------------------------------ */

    setBusy(on, label = '') {
        if (on) {
            this.busyCount += 1;
            this.busyLabel = label;
        } else {
            this.busyCount = Math.max(0, this.busyCount - 1);
            if (this.busyCount === 0) this.busyLabel = '';
        }
        this.updateBusyIndicator();
    }

    /**
     * Renders the header busy chip. The spinner animation is driven ONLY by
     * the `is-loading` class (see style.css), and the element is hidden via
     * both `[hidden]` and `display: none` when no async task is running, so an
     * idle workbench never shows a spinning indicator.
     */
    updateBusyIndicator() {
        const chip = this.root?.querySelector('#cps-busy-chip');
        if (!chip) return;
        const busy = this.busyCount > 0;
        chip.hidden = !busy;
        chip.classList.toggle('is-loading', busy);
        chip.setAttribute('aria-busy', busy ? 'true' : 'false');
        chip.title = busy
            ? `正在处理：${this.busyLabel || '异步任务'}（完成后自动停止；批量导入、AI 选词、连接刷新、导出/恢复备份等任务进行时会显示在此处）`
            : '当前没有正在执行的异步任务；批量导入、AI 选词、连接刷新、导出/恢复备份等任务进行时会在此显示进度';
        const labelNode = chip.querySelector('span');
        if (labelNode) {
            labelNode.textContent = busy
                ? (this.busyCount > 1 ? `${this.busyLabel || '处理中'} · ${this.busyCount} 项处理中` : (this.busyLabel || '处理中…'))
                : '';
        }
    }

    async withBusy(label, fn) {
        this.setBusy(true, label);
        try {
            return await fn();
        } finally {
            this.setBusy(false, label);
        }
    }

    reportError(error, title = '操作失败') {
        console.error(`[CPS] ${title}`, error);
        const { message, hint } = describeError(error);
        toast(message || '操作失败', 'error', { title, hint });
    }

    openAppDialog(options = {}) {
        const modal = openModal({
            ...options,
            onClose: () => {
                this.appDialogs.delete(modal);
                options.onClose?.();
            },
        });
        this.appDialogs.add(modal);
        return modal;
    }

    /* ------------------------------------------------------------------ */
    /* Sidebar / editor presets                                            */
    /* ------------------------------------------------------------------ */

    renderSidebar() {
        if (!this.root) return;
        const search = String(this.presetSearch || '').trim().toLowerCase();
        let list = [...this.presets];
        if (search) {
            list = list.filter((preset) => {
                return String(preset.name || '').toLowerCase().includes(search)
                    || String(preset.text || '').toLowerCase().includes(search);
            });
        }
        list.sort((a, b) => {
            if (this.presetSort === 'name') return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
            return (Number(b.updatedAt) || new Date(b.updatedAt || 0).getTime() || 0)
                - (Number(a.updatedAt) || new Date(a.updatedAt || 0).getTime() || 0);
        });
        const countEl = this.root.querySelector('#cps-preset-count');
        if (countEl) countEl.textContent = `${this.presets.length} 个`;
        const listEl = this.root.querySelector('#cps-preset-list');
        if (!listEl) return;
        if (!list.length) {
            listEl.innerHTML = `
                <div class="cps-side-empty">
                    <i class="fa-solid fa-bookmark"></i>
                    <span>${search ? '没有匹配的预设' : '还没有编辑区预设'}</span>
                    <small>点右上角 + 把当前提示词存起来。</small>
                </div>`;
            return;
        }
        listEl.innerHTML = list.map((preset) => {
            const tagCount = parsePrompt(preset.text).length;
            const isActive = preset.id === this.activePresetId;
            return `
                <article class="cps-preset-item ${isActive ? 'is-active' : ''}" data-preset-id="${htmlValue(preset.id)}">
                    <button type="button" class="cps-preset-main" data-action="preset-load" data-id="${htmlValue(preset.id)}" title="载入这个预设">
                        <b>${htmlValue(preset.name || '未命名预设')}</b>
                        <span class="cps-meta">${tagCount} 个标签 · ${formatRelativeTime(preset.updatedAt || preset.createdAt)}</span>
                    </button>
                    <div class="cps-preset-actions">
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="preset-update" data-id="${htmlValue(preset.id)}" title="用当前编辑区内容覆盖"><i class="fa-solid fa-floppy-disk"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="preset-rename" data-id="${htmlValue(preset.id)}" title="重命名"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="preset-delete" data-id="${htmlValue(preset.id)}" title="删除"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </article>`;
        }).join('');
    }

    renderEditor() {
        if (!this.root) return;
        const textarea = this.root.querySelector('#cps-editor-text');
        if (textarea && textarea.value !== this.editorText) textarea.value = this.editorText;
        this.applyEditorMode();
        this.updateEditorToolbarState();
        this.renderCapsules();
        this.updateEditorMeta();
        this.refreshLibrarySelection();
    }

    updateEditorToolbarState() {
        if (!this.root) return;
        const ui = this.uiState();
        for (const input of this.root.querySelectorAll('[data-bind="ui.autoMatch"]')) {
            input.checked = Boolean(ui.autoMatch);
        }
        const badge = this.root.querySelector('#cps-random-mode-badge');
        if (badge) {
            const mode = templateModeOf(getRandomRules());
            badge.textContent = mode === 'append' ? '追加编辑区' : '替换编辑区';
            badge.classList.toggle('is-append', mode === 'append');
            badge.classList.toggle('is-replace', mode !== 'append');
            badge.title = mode === 'append'
                ? '当前随机写入模式：追加到编辑区（点击切换为替换编辑区）'
                : '当前随机写入模式：替换编辑区（点击切换为追加到编辑区）';
        }
    }

    applyEditorMode() {
        if (!this.root) return;
        const mode = this.uiState().editorMode === 'text' ? 'text' : 'capsule';
        const capsules = this.root.querySelector('#cps-editor-capsules');
        const textarea = this.root.querySelector('#cps-editor-text');
        if (capsules) capsules.hidden = mode === 'text';
        if (textarea) textarea.hidden = mode === 'capsule';
        const shell = this.root.querySelector('#cps-shell');
        shell?.querySelectorAll('[data-action="editor-mode"]').forEach((button) => {
            button.classList.toggle('is-active', button.dataset.mode === mode);
        });
        const deleteLabel = this.root.querySelector('#cps-cap-delete-label');
        if (deleteLabel) deleteLabel.textContent = this.uiState().showTagDelete ? '隐藏删除' : '显示删除';
        if (capsules) capsules.classList.toggle('hide-delete', !this.uiState().showTagDelete);
    }

    updateEditorMeta() {
        if (!this.root) return;
        const active = this.editorTags.filter((tag) => tag.weight > 0 && !tag.isLora).length;
        const disabled = this.editorTags.filter((tag) => tag.weight <= 0).length;
        const loras = this.editorTags.filter((tag) => tag.isLora).length;
        const promptText = serializeTagsForPrompt(this.editorTags);
        const meta = this.root.querySelector('#cps-editor-meta');
        if (meta) {
            meta.textContent = `${pluralTags(active)}参与出图${disabled ? ` · ${disabled} 个已禁用` : ''}${loras ? ` · ${loras} 个 LoRA 语法` : ''}`;
        }
        const count = this.root.querySelector('#cps-editor-count');
        if (count) {
            count.textContent = `编辑区 ${this.editorTags.length} 项${this.editorTokensHint ? ` · ${this.editorTokensHint}` : ''}`;
        }
        const token = this.root.querySelector('#cps-token-count');
        if (token) {
            const estimate = estimateTokens(promptText);
            token.textContent = `≈ ${estimate} tokens`;
            token.title = '估算值：按字符/词长近似，不等同某个具体 CLIP tokenizer 的精确计数。';
        }
        this.renderGlossary();
    }

    renderGlossary() {
        if (!this.root) return;
        const list = this.root.querySelector('#cps-glossary-list');
        const summaryEl = this.root.querySelector('#cps-glossary-summary');
        if (!list) return;
        const items = buildGlossaryItems(this.editorTags, this.tagIndex, this.tagLookup);
        const summary = summarizeGlossary(items);
        if (summaryEl) summaryEl.textContent = summary.text;
        if (!items.length) {
            list.innerHTML = '<span class="cps-glossary-empty">编辑区还没有 Tag，写入后会在这里实时显示中文对照。</span>';
            return;
        }
        list.innerHTML = items.map((item) => {
            const classes = ['cps-glossary-chip'];
            if (!item.translated) classes.push('is-unknown');
            if (item.disabled) classes.push('is-disabled');
            if (item.isLora) classes.push('is-lora');
            const raw = truncateText(item.text, item.isLora ? 34 : 26);
            const label = item.translated ? item.display : raw;
            const weight = item.weightLabel ? `<span class="cps-glossary-weight">${htmlValue(item.weightLabel)}</span>` : '';
            const stateText = item.disabled ? '已禁用（单击启用）' : '已启用（单击禁用）';
            const title = `${item.title} · ${stateText}`;
            return `<button type="button" class="${classes.join(' ')}" data-action="glossary-chip-toggle" data-index="${item.index}" aria-pressed="${item.disabled ? 'false' : 'true'}" title="${htmlValue(title)}">
                <span class="cps-glossary-text">${htmlValue(label)}</span>${weight}
            </button>`;
        }).join('');
    }

    renderCapsules() {
        if (!this.root) return;
        const container = this.root.querySelector('#cps-editor-capsules');
        if (!container) return;
        if (!this.editorTags.length) {
            container.innerHTML = `
                <div class="cps-editor-empty">
                    <i class="fa-solid fa-layer-group"></i>
                    <b>编辑区还是空的</b>
                    <span>点下方标签库，或在文本模式输入英文标签。</span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="random-tag">随机来一组</button>
                </div>`;
            return;
        }
        container.innerHTML = this.editorTags.map((tag, index) => {
            const disabled = tag.weight <= 0;
            const weightLabel = tag.isLora ? 'LoRA' : disabled ? '禁用' : `×${Number(tag.weight.toFixed(2))}`;
            const weightButtons = tag.isLora ? '' : `
                <button type="button" class="cps-cap-tool" data-action="cap-minus" data-index="${index}" title="降低权重">−</button>
                <button type="button" class="cps-cap-tool" data-action="cap-plus" data-index="${index}" title="提高权重">+</button>`;
            return `
                <div class="cps-cap ${disabled ? 'is-disabled' : ''} ${tag.isLora ? 'is-lora' : ''}" draggable="true" data-cap-index="${index}">
                    <span class="cps-cap-body" role="button" tabindex="0" data-action="cap-toggle" data-index="${index}" title="${tag.isLora ? 'LoRA 语法标签' : '单击禁用/启用，滚轮调权重'}">
                        <span class="cps-cap-text">${htmlValue(tag.text)}</span>
                        <span class="cps-cap-weight">${weightLabel}</span>
                    </span>
                    <span class="cps-cap-controls">
                        ${weightButtons}
                        <button type="button" class="cps-cap-tool cps-cap-remove" data-action="cap-remove" data-index="${index}" title="从编辑区删除">×</button>
                    </span>
                </div>`;
        }).join('');
    }

    onCapsuleWheel(event) {
        const cap = event.target.closest?.('.cps-cap');
        if (!cap) return;
        const index = Number(cap.dataset.capIndex);
        const tag = this.editorTags[index];
        if (!tag || tag.isLora) return;
        event.preventDefault();
        adjustTagWeight(tag, event.deltaY < 0 ? 1 : -1);
        this.syncEditorFromTags();
    }

    onCapsuleDragStart(event) {
        const cap = event.target.closest?.('.cps-cap');
        if (!cap) return;
        if (event.target.closest('.cps-cap-controls, .cps-cap-tool')) {
            event.preventDefault();
            return;
        }
        this.dragIndex = Number(cap.dataset.capIndex);
        try {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(this.dragIndex));
        } catch {
            // ignore
        }
        cap.classList.add('is-dragging');
    }

    onCapsuleDragOver(event) {
        const cap = event.target.closest?.('.cps-cap');
        if (!cap) return;
        event.preventDefault();
        try {
            event.dataTransfer.dropEffect = 'move';
        } catch {
            // ignore
        }
        this.root.querySelectorAll('.cps-cap').forEach((item) => item.classList.toggle('is-drop-target', item === cap));
    }

    onCapsuleDrop(event) {
        const cap = event.target.closest?.('.cps-cap');
        if (!cap) return;
        event.preventDefault();
        const from = this.dragIndex ?? Number(event.dataTransfer.getData('text/plain'));
        const to = Number(cap.dataset.capIndex);
        this.root.querySelectorAll('.cps-cap').forEach((item) => item.classList.remove('is-drop-target', 'is-dragging'));
        this.dragIndex = null;
        if (!Number.isInteger(from) || !Number.isInteger(to) || from === to) return;
        moveTag(this.editorTags, from, to);
        this.syncEditorFromTags();
    }

    syncEditorFromTags({ render = true } = {}) {
        this.editorText = serializeTags(this.editorTags);
        const textarea = this.root?.querySelector('#cps-editor-text');
        if (textarea) textarea.value = this.editorText;
        this.syncQuickEditorText();
        this.saveDraftDebounced(this.editorText);
        if (render) {
            this.renderCapsules();
            this.updateEditorMeta();
            this.refreshLibrarySelection();
        }
    }

    onEditorTextInput(value) {
        this.editorText = value;
        this.editorTags = parsePrompt(value);
        this.syncQuickEditorText();
        this.updateEditorMeta();
        this.saveDraftDebounced(value);
        this.refreshCapsulesDebounced();
    }

    toggleEditorTag(tagRecord) {
        const key = normalizeTagKey(tagRecord.en);
        const indexes = this.editorTags
            .map((tag, index) => ({ tag, index }))
            .filter(({ tag }) => normalizeTagKey(tag.text) === key || normalizeTagKey(tag.text.replace(/^<lora:/, '')) === key);
        if (indexes.length) {
            for (const { index } of indexes.reverse()) {
                this.editorTags.splice(index, 1);
            }
        } else {
            const clean = cleanTagText(tagRecord.en);
            if (!clean) return;
            this.editorTags.push(createTag(clean, 1));
        }
        this.syncEditorFromTags();
    }

    addTagsToEditor(texts, { weight = 1 } = {}) {
        const existing = new Set(this.editorTags.filter((tag) => tag.weight > 0).map((tag) => normalizeTagKey(tag.text)));
        let added = 0;
        const parsed = parsePrompt((texts || []).join(', '));
        for (const tag of parsed) {
            const key = normalizeTagKey(tag.text);
            if (!key || existing.has(key)) continue;
            tag.weight = weight;
            tag.enabled = weight > 0;
            this.editorTags.push(tag);
            existing.add(key);
            added += 1;
        }
        if (added) {
            this.syncEditorFromTags();
            this.refreshLibrarySelection();
        }
        return added;
    }

    /* ------------------------------------------------------------------ */
    /* Tag library                                                         */
    /* ------------------------------------------------------------------ */

    sortedTags() {
        const categoryOrder = new Map(this.categories.map((category, index) => [category.id, index]));
        return [...this.tags].sort((a, b) => {
            const ca = categoryOrder.get(a.categoryId) ?? 999;
            const cb = categoryOrder.get(b.categoryId) ?? 999;
            if (ca !== cb) return ca - cb;
            return String(a.en || '').localeCompare(String(b.en || ''), 'en');
        });
    }

    filteredTags() {
        const query = String(this.libraryQuery || '').trim();
        return this.sortedTags().filter((tag) => {
            if (this.categoryId !== 'all' && tag.categoryId !== this.categoryId) return false;
            return tagMatchesQuery(tag, query);
        });
    }

    renderLibraryControls() {
        if (!this.root) return;
        const ui = this.uiState();
        const search = this.root.querySelector('#cps-library-search');
        if (search && search !== document.activeElement) search.value = this.libraryQuery;
        for (const input of this.root.querySelectorAll('[data-bind="ui.autoAddSearch"]')) input.checked = Boolean(ui.autoAddSearch);
        for (const input of this.root.querySelectorAll('[data-bind="ui.showTagImages"]')) input.checked = Boolean(ui.showTagImages);
        const sizeSelect = this.root.querySelector('[data-select-action="tag-size-set"]');
        if (sizeSelect) sizeSelect.value = ui.tagSize || 'md';
        const editButton = this.root.querySelector('#cps-edit-mode-btn');
        if (editButton) {
            editButton.classList.toggle('is-active', Boolean(ui.editMode));
            editButton.innerHTML = `<i class="fa-solid fa-${ui.editMode ? 'check' : 'pen-to-square'}"></i>${ui.editMode ? '退出编辑' : '编辑模式'}`;
        }
        const grid = this.root.querySelector('#cps-tag-grid');
        if (grid) {
            grid.classList.remove('cps-tags-sm', 'cps-tags-md', 'cps-tags-lg');
            grid.classList.add(`cps-tags-${ui.tagSize || 'md'}`);
        }
        const libraryBody = this.root.querySelector('#cps-library-body');
        if (libraryBody) libraryBody.hidden = Boolean(ui.libraryCollapsed);
        const collapseIcon = this.root.querySelector('[data-action="toggle-library"] i');
        if (collapseIcon) collapseIcon.className = ui.libraryCollapsed ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
        const editBar = this.root.querySelector('#cps-edit-bar');
        if (editBar) {
            editBar.hidden = !ui.editMode;
            if (ui.editMode) {
                editBar.innerHTML = `
                    <span><b>${this.librarySelection.size}</b> 个已勾选</span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="select-visible-tags">勾选当前结果</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="clear-tag-selection">取消勾选</button>
                    <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="batch-delete"><i class="fa-solid fa-trash-can"></i>删除选中</button>`;
            }
        }
    }

    renderLibrary() {
        if (!this.root) return;
        const filtered = this.filteredTags();
        const totalEl = this.root.querySelector('#cps-library-total');
        if (totalEl) totalEl.textContent = `${this.tags.length} 个 Tag · ${this.categories.length} 个分类`;
        const countEl = this.root.querySelector('#cps-library-count');
        if (countEl) {
            const disabledText = this.libraryQuery ? `匹配 ${filtered.length} 个` : `${filtered.length} 个`;
            countEl.textContent = this.categoryId === 'all' ? disabledText : `${disabledText} · 当前分类`;
        }
        this.renderLibraryControls();
        this.renderCategoryNav();
        this.renderTagGrid(filtered);
        this.renderLibraryFooter(filtered);
    }

    renderCategoryNav() {
        const nav = this.root?.querySelector('#cps-category-nav');
        if (!nav) return;
        const counts = new Map();
        for (const tag of this.tags) counts.set(tag.categoryId, (counts.get(tag.categoryId) || 0) + 1);
        const chips = [
            `<button type="button" class="cps-category-chip ${this.categoryId === 'all' ? 'is-active' : ''}" data-action="library-category" data-category="all" role="tab" aria-selected="${this.categoryId === 'all'}">全部 <span>${this.tags.length}</span></button>`,
            ...this.categories.map((category) => {
                const count = counts.get(category.id) || 0;
                return `<button type="button" class="cps-category-chip ${this.categoryId === category.id ? 'is-active' : ''}" data-action="library-category" data-category="${htmlValue(category.id)}" role="tab" aria-selected="${this.categoryId === category.id}">${htmlValue(category.name)} <span>${count}</span></button>`;
            }),
        ];
        nav.innerHTML = chips.join('');
    }

    renderTagGrid(filtered) {
        const grid = this.root?.querySelector('#cps-tag-grid');
        if (!grid) return;
        const activeKeys = new Set(this.editorTags.filter((tag) => tag.weight > 0).map((tag) => normalizeTagKey(tag.text)));
        const editMode = Boolean(this.uiState().editMode);
        const showImages = Boolean(this.uiState().showTagImages);
        // Incremental rendering: large imported wordbooks (thousands of tags)
        // must never dump every card into the DOM at once.
        const limit = Math.max(GRID_PAGE_SIZE, Number(this.gridRenderLimit) || GRID_PAGE_SIZE);
        const visible = filtered.slice(0, limit);
        if (!visible.length) {
            grid.innerHTML = `
                <div class="cps-grid-empty">
                    <i class="fa-solid fa-tags"></i>
                    <b>${this.tags.length ? '没有匹配的 Tag' : '标签库为空'}</b>
                    <span>${this.tags.length ? '换个关键词或分类试试。' : '点「批量导入Tag」或「添加分类」开始建立标签库。'}</span>
                </div>`;
            return;
        }
        grid.innerHTML = visible.map((tag) => {
            const active = activeKeys.has(normalizeTagKey(tag.en));
            const checked = this.librarySelection.has(tag.id);
            const image = showImages && tag.image ? safeBackgroundUrl(tag.image) : '';
            return `
                <article class="cps-tag-card ${active ? 'is-active' : ''} ${checked ? 'is-batch-selected' : ''}" data-action="tag-toggle" data-tag-id="${htmlValue(tag.id)}" tabindex="0" aria-pressed="${active}">
                    <div class="cps-tag-card-top">
                        <span class="cps-tag-check" aria-hidden="true"><i class="fa-solid fa-check"></i></span>
                        ${editMode ? `<label class="cps-check cps-batch-check" title="加入批量选择"><input type="checkbox" data-batch-tag="${htmlValue(tag.id)}" ${checkbox(checked)}></label>` : ''}
                    </div>
                    ${image ? `<div class="cps-tag-image"><img src="${htmlValue(image)}" alt="" loading="lazy"></div>` : ''}
                    <div class="cps-tag-copy">
                        <span class="cps-tag-en">${htmlValue(tag.en)}</span>
                        ${tag.zh ? `<span class="cps-tag-zh">${htmlValue(tag.zh)}</span>` : ''}
                    </div>
                    ${editMode ? `
                        <div class="cps-tag-actions">
                            <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="tag-edit" data-tag-id="${htmlValue(tag.id)}" title="编辑"><i class="fa-solid fa-pen"></i></button>
                            <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="tag-delete" data-tag-id="${htmlValue(tag.id)}" title="删除"><i class="fa-solid fa-xmark"></i></button>
                        </div>` : ''}
                </article>`;
        }).join('');
        if (filtered.length > visible.length) {
            const remaining = filtered.length - visible.length;
            grid.innerHTML += `<div class="cps-grid-more"><span>已显示 ${visible.length} / ${filtered.length} 个</span><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="load-more-tags"><i class="fa-solid fa-chevron-down"></i>加载更多（剩余 ${remaining} 个）</button></div>`;
        } else if (filtered.length > GRID_PAGE_SIZE) {
            grid.innerHTML += `<div class="cps-grid-more"><span>已显示全部 ${filtered.length} 个</span></div>`;
        }
    }

    renderLibraryFooter(filtered) {
        const footnote = this.root?.querySelector('#cps-library-footnote');
        if (footnote) {
            footnote.textContent = this.tags.length
                ? '单击 Tag 加入/移出编辑区；编辑模式可修改分类与批量删除。标签过多时按批加载。'
                : '支持“中文,english_tag”文本、CSV、JSON、WeiLin / Danbooru 的 .sql 词库与「词库包」一键安装。';
        }
        const selection = this.root?.querySelector('#cps-library-selection');
        if (selection) selection.textContent = this.librarySelection.size
            ? `已勾选 ${this.librarySelection.size} 个`
            : (this.uiState().editMode ? '勾选 Tag 后可批量操作' : '');
    }

    refreshLibrarySelection() {
        if (!this.root) return;
        const activeKeys = new Set(this.editorTags.filter((tag) => tag.weight > 0).map((tag) => normalizeTagKey(tag.text)));
        for (const card of this.root.querySelectorAll('.cps-tag-card[data-tag-id]')) {
            const tag = this.tags.find((item) => item.id === card.dataset.tagId);
            if (!tag) continue;
            const active = activeKeys.has(normalizeTagKey(tag.en));
            card.classList.toggle('is-active', active);
            card.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        this.renderLibraryControls();
    }

    rebuildTagIndex() {
        try {
            this.tagIndex = buildTagSearchIndex(this.tags || [], this.categories || []);
        } catch (error) {
            console.warn('[CPS] tag index rebuild failed', error);
            this.tagIndex = [];
        }
        try {
            this.tagLookup = buildTagLookup(this.tagIndex);
        } catch (error) {
            console.warn('[CPS] tag lookup build failed', error);
            this.tagLookup = null;
        }
        this.renderGlossary();
        return this.tagIndex;
    }

    categoryTagCounts() {
        const counts = new Map();
        for (const tag of this.tags || []) {
            counts.set(tag.categoryId, (counts.get(tag.categoryId) || 0) + 1);
        }
        return counts;
    }

    async reloadLibrary({ quiet = false, resetGrid = true } = {}) {
        try {
            const [categories, tags, presets] = await Promise.all([getCategories(), getTags(), getPromptPresets()]);
            this.categories = categories;
            this.tags = tags;
            this.presets = presets;
            this.rebuildTagIndex();
            if (resetGrid) this.gridRenderLimit = GRID_PAGE_SIZE;
            if (this.categoryId !== 'all' && !categories.some((category) => category.id === this.categoryId)) {
                this.categoryId = 'all';
            }
            for (const id of [...this.librarySelection]) {
                if (!tags.some((tag) => tag.id === id)) this.librarySelection.delete(id);
            }
            this.renderLibrary();
            this.renderSidebar();
            this.renderTagLibraryStatus?.(quiet);
            if (!quiet) toast('标签库已刷新。', 'success');
        } catch (error) {
            this.reportError(error, '刷新标签库失败');
        }
    }

    /* ------------------------------------------------------------------ */
    /* Preview + queue progress                                            */
    /* ------------------------------------------------------------------ */

    revokePreviewUrls() {
        for (const url of this.previewUrls) {
            try {
                URL.revokeObjectURL(url);
            } catch {
                // ignore
            }
        }
        this.previewUrls = [];
    }

    setPreviewResult(result) {
        this.revokePreviewUrls();
        this.previewResult = result;
        for (const image of result?.images || []) {
            if (image.blob) {
                try {
                    this.previewUrls.push(URL.createObjectURL(image.blob));
                } catch {
                    // ignore
                }
            } else {
                this.previewUrls.push('');
            }
        }
        this.liveProgress = { stage: '出图完成', percent: 100, active: false, error: false };
        this.renderPreview();
        this.updateProgressUI();
    }

    renderPreview() {
        if (!this.root) return;
        const body = this.root.querySelector('#cps-preview-body');
        if (!body) return;
        const ui = this.uiState();
        const shell = this.root.querySelector('#cps-shell');
        shell?.classList.toggle('is-preview-collapsed', Boolean(ui.previewCollapsed));
        const collapseIcon = this.root.querySelector('[data-action="toggle-preview"] i');
        if (collapseIcon) collapseIcon.className = ui.previewCollapsed ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up';
        if (!this.previewResult) {
            body.innerHTML = `
                <div class="cps-preview-empty">
                    <div class="cps-preview-empty-mark"><i class="fa-solid fa-image"></i></div>
                    <div>
                        <b>还没有出图</b>
                        <p>写好标签后点右下角「一键生成」。结果会在这里预览，并同步进入历史记录。</p>
                    </div>
                </div>`;
            return;
        }
        const { record } = this.previewResult;
        const images = (this.previewResult.images || []).filter(Boolean);
        const imageUrls = this.previewUrls;
        body.innerHTML = `
            <div class="cps-result-meta">
                <span class="cps-pill cps-pill-accent">seed ${htmlValue(record.seed)}</span>
                <span class="cps-pill">${htmlValue(record.gen?.width || '?')} × ${htmlValue(record.gen?.height || '?')}</span>
                <span class="cps-pill">${htmlValue(record.gen?.steps || '?')} 步 · CFG ${htmlValue(record.gen?.cfg || '?')}</span>
                <span class="cps-pill">${htmlValue(record.workflowName || '工作流')}</span>
                ${record.durationMs ? `<span class="cps-meta">耗时 ${htmlValue(formatDuration(record.durationMs))}</span>` : ''}
            </div>
            <div class="cps-result-layout">
                <div class="cps-result-images">
                    ${imageUrls.map((url, index) => `
                        <div class="cps-result-image">
                            ${url ? `<img src="${htmlValue(url)}" alt="生成结果 ${index + 1}" loading="lazy">` : `<div class="cps-image-missing"><i class="fa-solid fa-image-slash"></i>图片缓存不可用</div>`}
                            <div class="cps-result-image-tools">
                                <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="result-download" data-index="${index}" title="下载这张图"><i class="fa-solid fa-download"></i></button>
                            </div>
                        </div>`).join('') || `<div class="cps-image-missing">本次结果没有可显示的图片。</div>`}
                </div>
                <div class="cps-result-side">
                    <div class="cps-result-prompt">
                        <b>最终正面提示词</b>
                        <p>${htmlValue(record.positive || '（空）')}</p>
                    </div>
                    <div class="cps-result-prompt">
                        <b>负面提示词</b>
                        <p>${htmlValue(record.negative || '（空）')}</p>
                    </div>
                    ${record.triggerHits?.length ? `<div class="cps-result-trigger"><b>触发器命中</b><span>${record.triggerHits.map((name) => `<span class="cps-pill">${htmlValue(name)}</span>`).join(' ')}</span></div>` : ''}
                    <div class="cps-result-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="result-send-chat"><i class="fa-solid fa-comment"></i>发送到当前聊天</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-view-prompt"><i class="fa-solid fa-code"></i>查看最终提示词</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-regenerate"><i class="fa-solid fa-rotate-right"></i>重新生成</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-download"><i class="fa-solid fa-download"></i>下载图片</button>
                    </div>
                    ${record.warnings?.length ? `<div class="cps-inline-warning">${record.warnings.map((warning) => `<span>${htmlValue(warning)}</span>`).join('')}</div>` : ''}
                </div>
            </div>`;
    }

    updateProgressUI() {
        if (!this.root) return;
        const live = this.root.querySelector('#cps-live-progress');
        const status = this.root.querySelector('#cps-generation-status');
        const detail = this.root.querySelector('#cps-queue-detail');
        const stats = this.queue?.stats?.() || { active: 0, pending: 0, concurrency: 2 };
        const progress = this.liveProgress || { stage: '', percent: 0, active: false, error: false };
        if (detail) {
            detail.textContent = stats.active || stats.pending
                ? `${createComfyStatusText(stats)} · 并发上限 ${stats.concurrency}`
                : '队列空闲';
        }
        if (status) {
            if (progress.error) {
                status.textContent = progress.stage || '生成失败';
                status.className = 'cps-status cps-status-error';
            } else if (stats.active || stats.pending || progress.active) {
                status.textContent = progress.stage || '生成中';
                status.className = 'cps-status cps-status-busy';
            } else if (progress.aborted) {
                status.textContent = '已中止';
                status.className = 'cps-status cps-status-aborted';
            } else if (this.previewResult) {
                status.textContent = '最近一次已出图';
                status.className = 'cps-status cps-status-done';
            } else {
                status.textContent = '空闲';
                status.className = 'cps-status';
            }
        }
        this.updateQuickWorkbenchStatus();
        if (!live) return;
        if (!progress.active && !progress.error && !progress.aborted && !stats.active && !stats.pending) {
            live.innerHTML = '';
            live.hidden = true;
            return;
        }
        live.hidden = false;
        const percent = clamp(progress.percent || 0, 0, 100);
        const fillClass = progress.error ? 'is-error' : (progress.aborted ? 'is-aborted' : '');
        const rightMeta = stats.active || stats.pending
            ? `${stats.active ? `执行 ${stats.active}` : ''}${stats.pending ? ` · 排队 ${stats.pending}` : ''}${progress.active ? ` · ${Math.round(percent)}%` : ''}`
            : (progress.aborted ? '已中止' : '');
        live.innerHTML = `
            <div class="cps-live-top">
                <span>${htmlValue(progress.stage || '生成中')}</span>
                <span class="cps-meta">${rightMeta}</span>
            </div>
            <div class="cps-progress-track"><div class="cps-progress-fill ${fillClass}" style="width:${percent.toFixed(1)}%"></div></div>`;
    }

    updateStorageCountsUI() {
        const historyCount = document.getElementById('cps-storage-history-count');
        if (historyCount) historyCount.textContent = String(this.historyCount);
        const tagsCount = document.getElementById('cps-storage-tag-count');
        if (tagsCount) tagsCount.textContent = String(this.tags.length);
        const presetCount = document.getElementById('cps-storage-preset-count');
        if (presetCount) presetCount.textContent = String(this.presets.length);
        const categoryCount = document.getElementById('cps-storage-category-count');
        if (categoryCount) categoryCount.textContent = String(this.categories.length);
    }

    /* ------------------------------------------------------------------ */
    /* Settings tab — render                                               */
    /* ------------------------------------------------------------------ */

    renderSettings({ preserveScroll = true } = {}) {
        const root = this.root?.querySelector('#cps-settings-root');
        if (!root) return;
        this.combobox?.close();
        const previousScroll = preserveScroll ? root.scrollTop : 0;
        const previousWorkflow = this.workflowDirty ? root.querySelector('#cps-workflow-json')?.value : null;
        this.settings = getSettings();
        const profile = this.currentProfile();
        const workflow = this.currentWorkflow();
        const fixed = this.currentFixed();
        const caps = this.capabilities();
        if (!profile) {
            root.innerHTML = `
                <div class="cps-settings-empty">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <b>没有可用的配置档案</b>
                    <p>重新载入酒馆页面，或在设置初始化后新建一个配置档案。</p>
                </div>`;
            return;
        }
        const profileList = Object.values(getProfiles());
        const workflowList = Object.values(getWorkflows());
        const fixedList = Object.values(getFixedPresets());
        const sizes = getSizePresets();
        const tr = this.settings.translation;
        if (this.uiState().globalServiceCollapsed) this.collapsedSections.add('global-services');
        else this.collapsedSections.delete('global-services');
        root.innerHTML = `
            <div class="cps-settings-head">
                <div>
                    <b>出图设置</b>
                    <span class="cps-meta">当前档案：${htmlValue(profile.name)} · 所有改动自动保存在酒馆设置中</span>
                </div>
                <span class="cps-status ${this.connectionError ? 'cps-status-error' : (this.cacheIsFresh() ? 'cps-status-done' : '')}" id="cps-settings-status-line">${htmlValue(this.connectionStatusShort())}</span>
            </div>
            ${this.globalServicesSectionHtml(tr)}
            ${this.profileSectionHtml(profile, profileList, workflow, fixed)}
            <div class="cps-profile-group-note"><i class="fa-solid fa-layer-group"></i><span>以下模块均随当前配置档案独立保存与切换</span></div>



            ${this.settingsSection('models', '模型与采样覆盖', '这些是与工作流占位符对应的一套生成方案；切换档案会整套切换。', `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-model">模型文件</label>
                        ${comboControlHtml({ inputId: 'cps-model', value: profile.gen.model, placeholder: 'Checkpoint: 或 UNet: ...', list: 'models', inputAttrs: 'data-bind="profile.gen.model" data-bind-type="string"' })}
                        <span class="cps-help">同时兼容 Checkpoint 与 UNetLoader；显示前缀在注入时会自动去掉。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-sampler">采样方法</label>
                        ${comboControlHtml({ inputId: 'cps-sampler', value: profile.gen.sampler, placeholder: 'euler', list: 'samplers', inputAttrs: 'data-bind="profile.gen.sampler" data-bind-type="string"' })}
                    </div>
                    <div class="cps-field">
                        <label for="cps-scheduler">调度器</label>
                        ${comboControlHtml({ inputId: 'cps-scheduler', value: profile.gen.scheduler, placeholder: 'normal', list: 'schedulers', inputAttrs: 'data-bind="profile.gen.scheduler" data-bind-type="string"' })}
                    </div>
                    <div class="cps-field">
                        <label for="cps-vae">VAE</label>
                        ${comboControlHtml({ inputId: 'cps-vae', value: profile.gen.vae, placeholder: 'Automatic 或具体 VAE 文件', list: 'vaes', inputAttrs: 'data-bind="profile.gen.vae" data-bind-type="string"' })}
                    </div>
                    <div class="cps-field">
                        <label for="cps-clip">CLIP</label>
                        ${comboControlHtml({ inputId: 'cps-clip', value: profile.gen.clip, placeholder: 'CLIPLoader.clip_name', list: 'clips', inputAttrs: 'data-bind="profile.gen.clip" data-bind-type="string"' })}
                        <span class="cps-help">DualCLIPLoader 需要两份不同文件时，建议在工作流里手动填；%clip% 只能给一个值。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>缓存状态</label>
                        <p class="cps-note">${this.cacheIsFresh()
        ? `已缓存 ${caps.models?.length || 0} 个模型、${caps.samplers?.length || 0} 个采样器、${caps.loras?.length || 0} 个 LoRA。`
        : '还没有可用缓存。点「连接刷新数据」拉取 /object_info；也可以手动输入文件名。'}</p>
                    </div>
                </div>`)}

            ${this.settingsSection('generation', '生成参数', '宽高与步数等会写入 %width% / %height% / %steps% / %cfg% / %seed%。', `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-size-select">预设尺寸</label>
                        <div class="cps-input-row">
                            <select id="cps-size-select" class="cps-input cps-select" data-select-action="size-preset-apply">
                                <option value="">自定义尺寸</option>
                                ${sizes.map((size) => `<option value="${htmlValue(size.id)}" ${selectedValue(profile.gen.sizePresetId, size.id)}>${htmlValue(size.label)} — ${size.width}×${size.height}</option>`).join('')}
                            </select>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="add-size-preset"><i class="fa-solid fa-plus"></i>新增预设</button>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label>宽高 <span class="cps-meta" id="cps-aspect-note"></span></label>
                        <div class="cps-input-row">
                            <input id="cps-width" class="cps-input cps-input-xs" type="number" min="64" max="8192" step="8" data-bind="profile.gen.width" data-bind-type="number" value="${htmlValue(profile.gen.width)}" aria-label="宽度">
                            <span class="cps-meta">×</span>
                            <input id="cps-height" class="cps-input cps-input-xs" type="number" min="64" max="8192" step="8" data-bind="profile.gen.height" data-bind-type="number" value="${htmlValue(profile.gen.height)}" aria-label="高度">
                            <button type="button" class="cps-icon-btn" data-action="swap-size" title="宽高互换"><i class="fa-solid fa-right-left"></i></button>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label for="cps-steps">步数</label>
                        <input id="cps-steps" class="cps-input" type="number" min="1" max="500" step="1" data-bind="profile.gen.steps" data-bind-type="number" value="${htmlValue(profile.gen.steps)}">
                    </div>
                    <div class="cps-field">
                        <label for="cps-cfg">CFG <span class="cps-meta">支持小数</span></label>
                        <input id="cps-cfg" class="cps-input" type="number" min="0" max="100" step="0.1" data-bind="profile.gen.cfg" data-bind-type="number" value="${htmlValue(profile.gen.cfg)}">
                        <span class="cps-help">Flux 蒸馏模型常用 1；常规模型通常 5–7。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-seed">种子 seed</label>
                        <div class="cps-input-row">
                            <input id="cps-seed" class="cps-input" type="number" step="1" data-bind="profile.gen.seed" data-bind-type="number" value="${htmlValue(profile.gen.seed)}">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="seed-randomize">设为 -1（随机）</button>
                        </div>
                        <span class="cps-help" id="cps-seed-hint"></span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>常用比例</label>
                        <p class="cps-note">1024×1024 适合 SDXL 方形；832×1216 适合竖图；1216×832 适合横图。宽高不是 8 的倍数时，ComfyUI 可能自动对齐。</p>
                    </div>
                </div>`)}

            ${this.settingsSection('fixed', '固定提示词与触发器', '这套固定词和触发器会随档案一起切换；编辑后即时保存。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-fixed-select">固定提示词预设</label>
                        <select id="cps-fixed-select" class="cps-input cps-select" data-select-action="fixed-select">
                            ${fixedList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(fixed?.id, item.id)}>${htmlValue(item.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="fixed-new"><i class="fa-solid fa-plus"></i>新建</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="fixed-save"><i class="fa-solid fa-floppy-disk"></i>保存整套</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="fixed-rename"><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="fixed-delete"><i class="fa-solid fa-trash-can"></i>删除</button>
                    </div>
                </div>
                <div class="cps-trigger-row">
                    <label class="cps-switch">
                        <input type="checkbox" data-bind="fixed.triggers.enabled" data-bind-type="boolean" ${checkbox(fixed?.triggers?.enabled !== false)}>
                        <span class="cps-switch-track"></span>
                    </label>
                    <div class="cps-trigger-copy">
                        <b>提示词触发器</b>
                        <span class="cps-meta">读聊天/编辑区/角色名，命中后追加固定词、替换词或启用 LoRA。</span>
                    </div>
                    <span class="cps-pill cps-pill-accent" id="cps-trigger-badge"></span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="fixed-write-triggers"><i class="fa-solid fa-list-check"></i>编写触发器</button>
                </div>
                ${this.fixedPromptField(fixed, 'pre', '固定正面提示词（前置）', '总在动态标签之前；适合放画质和风格基础词。')}
                ${this.fixedPromptField(fixed, 'post', '后置固定正面提示词（后置）', '总在动态标签之后；适合放画面收尾、统一氛围。')}
                ${this.fixedPromptField(fixed, 'negative', '固定负面提示词', '与触发器追加的负面词合并后写入 %negative_prompt%。')}
                <div class="cps-form-actions cps-form-actions-left">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="fixed-save"><i class="fa-solid fa-floppy-disk"></i>保存固定词预设</button>
                    <span class="cps-meta">编辑内容会即时写入设置，保存按钮用于确认更新时间和整套内容。</span>
                </div>`)}

            ${this.settingsSection('lora', 'LoRA 堆叠', '启用的 LoRA 会优先填入工作流中的 LoRALoader；没有可用节点时按兼容设置拼入提示词。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-lora-search">添加 LoRA</label>
                        <div class="cps-input-row cps-lora-add-row">
                            ${comboControlHtml({ inputId: 'cps-lora-search', placeholder: '可搜索，也可手动输入文件名', list: 'loras' })}
                            <button type="button" class="cps-btn cps-btn-primary" data-action="lora-add"><i class="fa-solid fa-plus"></i>添加</button>
                        </div>
                        <span class="cps-help">列表来自 ComfyUI 的 LoraLoader / rgthree；刷新连接后更新。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>兼容设置</label>
                        <label class="cps-check"><input type="checkbox" data-bind="profile.fixLoraSyntax" data-bind-type="boolean" ${checkbox(profile.fixLoraSyntax)}><span>修复 LoRA 语法（自动补全缺失强度）</span></label>
                        <label class="cps-check"><input type="checkbox" data-bind="profile.fallbackPromptLoras" data-bind-type="boolean" ${checkbox(profile.fallbackPromptLoras)}><span>节点不够时把 &lt;lora:...&gt; 拼入提示词</span></label>
                    </div>
                </div>
                <div class="cps-lora-list">
                    ${this.loraRowsHtml(profile)}
                </div>`)}

            ${this.settingsSection('workflow', '工作流', '这里编辑的是 ComfyUI 的 API Format。占位符可在「简易修改」里一键绑定。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-workflow-select">工作流预设</label>
                        <select id="cps-workflow-select" class="cps-input cps-select" data-select-action="workflow-select">
                            ${workflowList.length
        ? workflowList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(workflow?.id, item.id)}>${htmlValue(item.name)}</option>`).join('')
        : '<option value="">还没有工作流，请导入 API JSON</option>'}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-rename" ${workflow ? '' : 'disabled'}><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="workflow-delete" ${workflow ? '' : 'disabled'}><i class="fa-solid fa-trash-can"></i>删除</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="workflow-import"><i class="fa-solid fa-file-import"></i>导入 API JSON</button>
                    </div>
                </div>
                <div class="cps-workflow-status-row">
                    <span class="cps-status" id="cps-workflow-status">正在检查…</span>
                    <span class="cps-meta" id="cps-workflow-dirty"></span>
                </div>
                <textarea id="cps-workflow-json" class="cps-code-editor" spellcheck="false" aria-label="工作表 JSON">${htmlValue(workflow ? JSON.stringify(workflow.json, null, 2) : '')}</textarea>
                <div class="cps-workflow-warning" id="cps-workflow-warning"></div>
                <div class="cps-form-actions cps-form-actions-left">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="workflow-save"><i class="fa-solid fa-floppy-disk"></i>保存工作流</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-simple-map"><i class="fa-solid fa-list"></i>简易修改</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-visualize"><i class="fa-solid fa-diagram-project"></i>可视化</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-format"><i class="fa-solid fa-align-left"></i>格式化</button>
                </div>
                <div class="cps-token-bar" title="可用的占位符">${PLACEHOLDERS.map((item) => `<span class="cps-token-chip" title="${htmlValue(item.description || item.label)}">${htmlValue(item.token)} <b>${htmlValue(item.label)}</b></span>`).join('')}</div>`)}

            ${this.settingsSection('storage', '数据与备份', '标签库、编辑区预设、历史与图片缓存保存在当前浏览器 IndexedDB；档案、工作流、固定提示词和连接参数保存在酒馆设置。', `
                <div class="cps-storage-summary">
                    <span class="cps-pill">分类 <b id="cps-storage-category-count">${this.categories.length}</b></span>
                    <span class="cps-pill">标签 <b id="cps-storage-tag-count">${this.tags.length}</b></span>
                    <span class="cps-pill">编辑预设 <b id="cps-storage-preset-count">${this.presets.length}</b></span>
                    <span class="cps-pill">历史 <b id="cps-storage-history-count">${this.historyCount}</b></span>
                </div>
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label>全量备份导出</label>
                        <label class="cps-check"><input type="checkbox" id="cps-export-include-history" ${checkbox(this.exportIncludeHistory)}><span>包含生图历史</span></label>
                        <label class="cps-check"><input type="checkbox" id="cps-export-include-images" ${checkbox(this.exportIncludeImages)}><span>包含历史图片（体积可能很大）</span></label>
                        <div class="cps-btn-row">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="export-data"><i class="fa-solid fa-file-export"></i>导出全量 JSON</button>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label>全量备份恢复</label>
                        <p class="cps-note">导入会覆盖当前扩展设置和 IndexedDB 中的标签库、预设与历史。建议先导出当前备份。</p>
                        <div class="cps-btn-row">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="import-data"><i class="fa-solid fa-file-import"></i>选择备份文件导入</button>
                            <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="clear-history"><i class="fa-solid fa-broom"></i>清空生图历史</button>
                        </div>
                    </div>
                </div>
                <div class="cps-note-block">
                    <b>存储边界</b>
                    <p>导出的全量 JSON 可跨浏览器恢复；设置中的翻译 API Key 也会包含在备份里，请妥善保管。卸载扩展不会自动删除 IndexedDB，除非在扩展管理器里执行「Clean extension data」。</p>
                </div>`)}
        `;
        if (previousWorkflow !== null && previousWorkflow !== undefined) {
            const textarea = root.querySelector('#cps-workflow-json');
            if (textarea) {
                textarea.value = previousWorkflow;
                this.workflowDirty = true;
            }
        }
        root.scrollTop = previousScroll;
        this.updateWorkflowValidationUI();
        this.updateConnectionStatusUI();
        this.updateFixedTriggerBadge();
        this.updateTranslationFieldsVisibility();
        this.updateAspectNote();
        this.updateSeedHint();
        this.updateStorageCountsUI();
        this.renderLibraryControls();
    }

    connectionSectionHtml() {
        return this.settingsSection('connection', 'ComfyUI 连接', '数据刷新后，下面的模型与采样器下拉框会自动填充。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-api-url">API 地址</label>
                        <div class="cps-input-row">
                            <input id="cps-api-url" class="cps-input" type="url" data-bind="connection.apiUrl" data-bind-type="string" value="${htmlValue(this.settings.connection.apiUrl)}" placeholder="http://127.0.0.1:8188">
                            <button type="button" class="cps-btn cps-btn-primary" data-action="connection-refresh"><i class="fa-solid fa-rotate"></i>连接刷新数据</button>
                        </div>
                        <span class="cps-help">直连 ComfyUI 时通常填 http://127.0.0.1:8188；局域网换成对应 IP。</span>
                    </div>
                </div>
                <div class="cps-connection-status" id="cps-connection-status">
                    <span class="cps-dot" id="cps-connection-dot"></span>
                    <div><b id="cps-connection-status-text"></b><span class="cps-meta" id="cps-connection-detail"></span></div>
                </div>
                <div class="cps-settings-grid cps-settings-grid-3">
                    <div class="cps-field">
                        <label for="cps-concurrency-number">并发请求上限 <span class="cps-meta">1–10</span></label>
                        <div class="cps-input-row">
                            <input id="cps-concurrency-range" type="range" min="1" max="10" step="1" data-bind="connection.concurrency" data-bind-type="number" value="${htmlValue(this.settings.connection.concurrency)}">
                            <input id="cps-concurrency-number" class="cps-input cps-input-xs" type="number" min="1" max="10" step="1" data-bind="connection.concurrency" data-bind-type="number" value="${htmlValue(this.settings.connection.concurrency)}">
                        </div>
                        <span class="cps-help">超过上限的请求会留在前端队列里，按顺序提交。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-timeout">请求超时时间（秒）</label>
                        <input id="cps-timeout" class="cps-input" type="number" min="30" max="7200" step="30" data-bind="connection.timeoutSec" data-bind-type="number" value="${htmlValue(this.settings.connection.timeoutSec)}">
                        <span class="cps-help">默认 1800 秒（30 分钟）。超时只停止前端等待，不会自动删除 ComfyUI 上的任务。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>跨域提示</label>
                        <p class="cps-note">如果刷新时报「Failed to fetch」，给 ComfyUI 启动参数加 <code>--enable-cors-header "*"</code> 后重启。浏览器直连时这一步几乎必须。</p>
                    </div>
                </div>`);
    }

    globalServiceSummary() {
        const conn = this.connectionError
            ? 'ComfyUI 连接异常'
            : this.cacheIsFresh()
                ? `ComfyUI 已连 · ${this.capabilities().models?.length || 0}模型`
                : 'ComfyUI 未连接';
        const tr = getSettings().translation || {};
        const ai = tr.provider === 'api'
            ? (tr.apiUrl && tr.model ? '副 API 就绪' : '副 API 未配置')
            : '酒馆 LLM 就绪';
        return `${conn} | ${ai}`;
    }

    globalServicesSectionHtml(tr) {
        const collapsed = this.collapsedSections.has('global-services') || Boolean(this.uiState().globalServiceCollapsed);
        return `
            <section class="cps-settings-section cps-global-services ${collapsed ? 'is-collapsed' : ''}" data-section="global-services">
                <div class="cps-settings-section-head">
                    <div>
                        <b>全局服务（全档案共用）</b>
                        <span class="cps-meta" id="cps-global-summary">${htmlValue(this.globalServiceSummary())}</span>
                    </div>
                    <button type="button" class="cps-icon-btn" data-action="toggle-settings-section" data-section="global-services" title="折叠/展开">
                        <i class="fa-solid fa-chevron-${collapsed ? 'down' : 'up'}"></i>
                    </button>
                </div>
                <div class="cps-settings-section-body">
                    <div class="cps-global-services-note"><i class="fa-solid fa-globe"></i>以下连接配置所有配置档案共用；切换配置档案不会改变这里的 ComfyUI 地址与全局 AI 服务。</div>
                    ${this.connectionSectionHtml()}
                    ${this.aiSettingsSectionHtml(tr)}
                </div>
            </section>`;
    }

    profileSectionHtml(profile, profileList, workflow, fixed) {
        return this.settingsSection('profile', '配置档案', '一套工作流 + 固定提示词 + 模型参数，对应一条出图管线。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-profile-select">当前配置档案</label>
                        <select id="cps-profile-select" class="cps-input cps-select" data-select-action="profile-select">
                            ${profileList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(profile.id, item.id)}>${htmlValue(item.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-new"><i class="fa-solid fa-plus"></i>新建</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-duplicate"><i class="fa-solid fa-copy"></i>复制</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-rename"><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="profile-delete"><i class="fa-solid fa-trash-can"></i>删除</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-import"><i class="fa-solid fa-file-import"></i>导入档案</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-export"><i class="fa-solid fa-file-export"></i>导出档案</button>
                    </div>
                </div>
                <div class="cps-profile-save-row">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="profile-save" id="cps-profile-save"><i class="fa-solid fa-floppy-disk"></i>保存当前档案</button>
                    <span class="cps-profile-dirty ${this.profileDirty ? 'is-dirty' : ''}" id="cps-profile-dirty"><i class="fa-solid fa-circle" aria-hidden="true"></i>有未保存修改</span>
                    <span class="cps-meta" id="cps-profile-updated">${profile.updatedAt ? `上次保存：${htmlValue(formatDateTime(profile.updatedAt))}` : '尚未手动保存（修改会自动暂存）'}</span>
                </div>
                <div class="cps-meta-line">
                    <span>工作流：${workflow ? htmlValue(workflow.name) : '未绑定'}</span>
                    <span>固定词：${fixed ? htmlValue(fixed.name) : '未绑定'}</span>
                    <span>LoRA：${profile.loras?.length || 0} 个</span>
                </div>`);
    }

    markProfileDirty() {
        if (this.profileDirty) return;
        this.profileDirty = true;
        this.root?.querySelector('#cps-profile-dirty')?.classList.add('is-dirty');
    }

    clearProfileDirty() {
        this.profileDirty = false;
        this.root?.querySelector('#cps-profile-dirty')?.classList.remove('is-dirty');
    }

    async saveCurrentProfileFlow() {
        const profile = saveActiveProfileNow();
        this.clearProfileDirty();
        const updatedEl = this.root?.querySelector('#cps-profile-updated');
        if (updatedEl) updatedEl.textContent = `上次保存：${formatDateTime(profile.updatedAt)}`;
        toast(`已保存配置档案「${profile.name}」。`, 'success', { hint: `更新时间 ${formatDateTime(profile.updatedAt)}` });
    }

    apiProfileBarHtml() {
        const profiles = Object.values(getApiProfiles());
        const active = getActiveApiProfile();
        return `
            <div class="cps-api-profile-bar" id="cps-api-profile-bar">
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-api-profile-select">API 配置档案</label>
                        <select id="cps-api-profile-select" class="cps-input cps-select" data-select-action="api-profile-select">
                            ${profiles.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(active?.id, item.id)}>${htmlValue(item.name)}${item.provider === 'api' && item.model ? ` · ${htmlValue(item.model)}` : ''}</option>`).join('')}
                        </select>
                        <span class="cps-help">切换配置会立即把该套服务地址、Key、模型缓存与参数写入当前生效的全局 AI 设置。</span>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="api-profile-save"><i class="fa-solid fa-floppy-disk"></i>保存配置</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-save-as"><i class="fa-solid fa-plus"></i>另存为</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-rename"><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="api-profile-delete"><i class="fa-solid fa-trash-can"></i>删除</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-export"><i class="fa-solid fa-file-export"></i>导出配置文件 (.json)</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-export-all"><i class="fa-solid fa-file-zipper"></i>导出全部配置 (.json)</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-import"><i class="fa-solid fa-file-import"></i>导入配置文件 (.json)</button>
                    </div>
                </div>
                <div class="cps-api-profile-note">配置文件独立保存服务地址、Key、模型缓存与全部 AI 参数；导出的 .json 文件包含明文 API Key，请妥善保管，不要公开分享。</div>
            </div>`;
    }

    aiSettingsSectionHtml(tr) {
        return this.settingsSection('ai', '全局 AI / 副 API 设置', '插件内所有 AI 功能（AI 组词、翻译、世界书/数据库提取、风格转换）统一优先使用此处配置；聊天片段会发送给所选服务。', `
                ${this.apiProfileBarHtml()}
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-translation-provider">AI 服务模式</label>
                        <select id="cps-translation-provider" class="cps-input cps-select" data-bind="translation.provider" data-bind-type="string">
                            <option value="api" ${selectedValue(tr.provider, 'api')}>副 API（OpenAI 兼容接口）</option>
                            <option value="llm" ${selectedValue(tr.provider, 'llm')}>酒馆当前 LLM</option>
                        </select>
                        <span class="cps-help">选「副 API」时，插件内所有 AI 功能都只调用下面配置的服务，绝不绕回酒馆主 LLM；选「酒馆当前 LLM」时全部走 generateQuietPrompt。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-ai-chat-count">AI 读取最近聊天条数</label>
                        <input id="cps-ai-chat-count" class="cps-input" type="number" min="1" max="30" step="1" data-bind="ui.aiChatCount" data-bind-type="number" value="${htmlValue(this.uiState().aiChatCount || 6)}">
                        <span class="cps-help">用于「AI 辅助组词」读取聊天剧情。</span>
                    </div>
                </div>
                <div id="cps-translation-api-fields" class="cps-ai-api-fields">
                    <div class="cps-ai-url-row">
                        <div class="cps-field cps-field-grow">
                            <label for="cps-translation-url">副 API 地址（Base URL）</label>
                            <input id="cps-translation-url" class="cps-input" type="url" data-bind="translation.apiUrl" data-bind-type="string" value="${htmlValue(tr.apiUrl)}" placeholder="https://example.com 或 https://example.com/v1" spellcheck="false" autocomplete="off">
                            <div class="cps-api-preview" id="cps-api-url-preview" aria-live="polite"></div>
                        </div>
                        <div class="cps-field cps-ai-path-mode-field">
                            <label for="cps-translation-path-mode">路径模式</label>
                            <select id="cps-translation-path-mode" class="cps-input cps-select" data-bind="translation.pathMode" data-bind-type="string">
                                <option value="auto" ${selectedValue(tr.pathMode, 'auto')}>自动探测（默认）</option>
                                <option value="none" ${selectedValue(tr.pathMode, 'none')}>不补 /v1（直接拼接）</option>
                                <option value="v1" ${selectedValue(tr.pathMode, 'v1')}>自动补 /v1</option>
                            </select>
                            <span class="cps-help" id="cps-ai-path-hint">${tr.apiPathStyle ? `已记住路径：${tr.apiPathStyle === 'v1' ? '补 /v1' : '不补 /v1'}` : '自动探测在 404 时回退并记住成功路径'}</span>
                        </div>
                    </div>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <div class="cps-field">
                            <label for="cps-translation-model">模型名</label>
                            <div class="cps-ai-combo" id="cps-ai-model-combo">
                                <div class="cps-ai-combo-row">
                                    <input id="cps-translation-model" class="cps-input" type="text" data-bind="translation.model" data-bind-type="string" value="${htmlValue(tr.model)}" placeholder="gemini-2.5-flash / gpt-4o-mini / qwen2.5:7b" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="cps-ai-model-menu" aria-autocomplete="list">
                                    <button type="button" class="cps-icon-btn cps-ai-combo-toggle" id="cps-ai-model-toggle" data-action="ai-model-toggle" title="展开/收起模型列表" aria-label="展开/收起模型列表" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i></button>
                                </div>
                                <div class="cps-combo-menu" id="cps-ai-model-menu" role="listbox" hidden></div>
                            </div>
                            <div class="cps-ai-model-row">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" id="cps-ai-models-fetch" data-action="ai-models-fetch"><i class="fa-solid fa-cloud-arrow-down"></i>拉取模型</button>
                                <span class="cps-help" id="cps-ai-models-meta">${htmlValue(this.aiModelsMetaText())}</span>
                            </div>
                        </div>
                        <div class="cps-field">
                            <label for="cps-translation-key">API Key（可选）</label>
                            <div class="cps-input-row">
                                <input id="cps-translation-key" class="cps-input" type="password" data-bind="translation.apiKey" data-bind-type="string" value="${htmlValue(tr.apiKey)}" autocomplete="off">
                                <button type="button" class="cps-icon-btn" data-action="toggle-api-key" title="显示/隐藏 Key"><i class="fa-solid fa-eye"></i></button>
                            </div>
                            <span class="cps-help">Key 会以明文写入酒馆的 settings.json、API 配置文件与全量备份；不建议在共享实例中使用。</span>
                        </div>
                    </div>
                    <div class="cps-ai-advanced-row">
                        <div class="cps-field">
                            <label for="cps-translation-max-tokens">最大输出 Token (max_tokens)</label>
                            <input id="cps-translation-max-tokens" class="cps-input" type="number" min="64" max="8192" step="64" data-bind="translation.maxTokens" data-bind-type="number" value="${htmlValue(tr.maxTokens)}">
                        </div>
                        <div class="cps-field">
                            <label for="cps-translation-temperature">温度 (Temperature)</label>
                            <input id="cps-translation-temperature" class="cps-input" type="number" min="0" max="2" step="0.1" data-bind="translation.temperature" data-bind-type="number" value="${htmlValue(tr.temperature)}">
                        </div>
                        <div class="cps-field">
                            <label for="cps-translation-timeout">请求超时（秒）</label>
                            <input id="cps-translation-timeout" class="cps-input" type="number" min="5" max="600" step="5" data-bind="translation.timeoutSec" data-bind-type="number" value="${htmlValue(tr.timeoutSec)}">
                        </div>
                    </div>
                    <div class="cps-ai-fallback-row">
                        <label class="cps-check"><input type="checkbox" id="cps-translation-fallback" data-bind="translation.fallbackToLLM" data-bind-type="boolean" ${checkbox(tr.fallbackToLLM)}><span>副 API 失败时自动回退到酒馆当前 LLM</span></label>
                        <span class="cps-help">默认关闭：副 API 报错时不会静默消耗酒馆主模型额度。开启后失败会自动回退并弹出 Toast 提示。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>隐私与费用</label>
                        <p class="cps-note">AI 组词会把聊天片段发送给所选服务；世界书 / 数据库提取会把所选条目发送给所选服务。使用外部接口时由你自己负责该服务的隐私与费用。</p>
                    </div>
                </div>
                <div class="cps-field">
                    <label for="cps-translation-system">翻译系统提示词</label>
                    <textarea id="cps-translation-system" class="cps-input cps-textarea-sm" data-bind="translation.systemPrompt" data-bind-type="string">${htmlValue(tr.systemPrompt)}</textarea>
                </div>
                <div class="cps-form-actions cps-form-actions-left cps-ai-actions-row">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="ai-test-connection"><i class="fa-solid fa-plug-circle-check"></i>测试连接</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="translation-test"><i class="fa-solid fa-flask"></i>测试翻译</button>
                    <span class="cps-ai-test-result" id="cps-ai-test-result" aria-live="polite"></span>
                </div>
                <div class="cps-ai-route-row">
                    ${this.aiRouteBadgeHtml()}
                    <span class="cps-meta">测试翻译会把“一个女孩在雨中”翻译成英文标签；测试连接会向当前模型发送一次极简握手请求并显示耗时。</span>
                </div>`);
    }

    settingsSection(id, title, description, bodyHtml) {
        const collapsed = this.collapsedSections.has(id);
        return `
            <section class="cps-settings-section ${collapsed ? 'is-collapsed' : ''}" data-section="${htmlValue(id)}">
                <div class="cps-settings-section-head">
                    <div>
                        <b>${htmlValue(title)}</b>
                        <span class="cps-meta">${htmlValue(description)}</span>
                    </div>
                    <button type="button" class="cps-icon-btn" data-action="toggle-settings-section" data-section="${htmlValue(id)}" title="折叠/展开">
                        <i class="fa-solid fa-chevron-${collapsed ? 'down' : 'up'}"></i>
                    </button>
                </div>
                <div class="cps-settings-section-body">${bodyHtml}</div>
            </section>`;
    }

    fixedPromptField(fixed, key, label, help) {
        const value = fixed?.[key] ?? '';
        return `
            <div class="cps-fixed-field">
                <div class="cps-fixed-field-head">
                    <label for="cps-fixed-${htmlValue(key)}">${htmlValue(label)}</label>
                    <div class="cps-inline-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="fixed-translate" data-kind="${htmlValue(key)}"><i class="fa-solid fa-language"></i>一键翻译</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="fixed-insert-tag" data-kind="${htmlValue(key)}"><i class="fa-solid fa-tags"></i>从标签库插入</button>
                    </div>
                </div>
                <textarea id="cps-fixed-${htmlValue(key)}" class="cps-input cps-fixed-textarea" data-bind="fixed.${htmlValue(key)}" data-bind-type="string" placeholder="${htmlValue(help)}">${htmlValue(value)}</textarea>
                <span class="cps-help">${htmlValue(help)}</span>
            </div>`;
    }

    loraRowsHtml(profile) {
        const loras = profile.loras || [];
        if (!loras.length) {
            return `<div class="cps-inline-empty"><i class="fa-solid fa-layer-group"></i>还没有 LoRA。连接刷新后从下拉框添加，或手动输入文件名。</div>`;
        }
        return loras.map((lora) => `
            <article class="cps-lora-row" data-lora-id="${htmlValue(lora.id)}">
                <label class="cps-switch" title="启用/禁用">
                    <input type="checkbox" data-lora-id="${htmlValue(lora.id)}" data-lora-field="enabled" ${checkbox(lora.enabled)}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-lora-name" title="${htmlValue(lora.name)}">${htmlValue(lora.name)}</div>
                <label class="cps-lora-strength"><span>M</span><input type="number" step="0.05" min="0" max="10" data-lora-id="${htmlValue(lora.id)}" data-lora-field="strengthModel" value="${htmlValue(lora.strengthModel)}"></label>
                <label class="cps-lora-strength"><span>C</span><input type="number" step="0.05" min="0" max="10" data-lora-id="${htmlValue(lora.id)}" data-lora-field="strengthClip" value="${htmlValue(lora.strengthClip)}"></label>
                <input class="cps-lora-trigger" type="text" data-lora-id="${htmlValue(lora.id)}" data-lora-field="trigger" value="${htmlValue(lora.trigger)}" placeholder="触发词（可选）" aria-label="LoRA 触发词">
                <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="lora-remove" data-lora-id="${htmlValue(lora.id)}" title="移除"><i class="fa-solid fa-xmark"></i></button>
            </article>`).join('');
    }

    cacheIsFresh() {
        const caps = this.capabilities();
        const current = normalizeUrlOrEmpty(getSettings().connection?.apiUrl);
        return Boolean(caps?.fetchedAt) && Boolean(current) && normalizeUrlOrEmpty(caps.apiUrl) === current;
    }

    connectionStatusShort() {
        if (this.connectionError) return '连接异常';
        if (this.cacheIsFresh()) return `已缓存 ${this.capabilities().models?.length || 0} 个模型`;
        return '尚未刷新连接';
    }

    updateConnectionStatusUI() {
        const statusEl = this.root?.querySelector('#cps-connection-status');
        if (!statusEl) return;
        const cache = this.capabilities();
        const fresh = this.cacheIsFresh();
        const dot = this.root.querySelector('#cps-connection-dot');
        const title = this.root.querySelector('#cps-connection-status-text');
        const detail = this.root.querySelector('#cps-connection-detail');
        dot?.classList.toggle('is-online', fresh);
        dot?.classList.toggle('is-offline', !fresh);
        if (title) {
            title.textContent = this.connectionError ? '连接失败' : fresh ? '连接数据已缓存' : '尚未刷新连接';
        }
        if (detail) {
            if (this.connectionError) {
                detail.textContent = String(this.connectionError).split('\n')[0].slice(0, 220);
            } else if (fresh) {
                const fetched = formatDateTime(cache.fetchedAt);
                detail.textContent = `${cache.checkpoints?.length || 0} 个 Checkpoint · ${cache.unets?.length || 0} 个 UNet · ${cache.samplers?.length || 0} 个采样器 · ${cache.loras?.length || 0} 个 LoRA · ${fetched}`;
            } else {
                detail.textContent = '点「连接刷新数据」测试连通性，并拉取 /object_info。';
            }
        }
        const statusLine = this.root.querySelector('#cps-settings-status-line');
        if (statusLine) {
            statusLine.textContent = this.connectionStatusShort();
            statusLine.className = `cps-status ${this.connectionError ? 'cps-status-error' : fresh ? 'cps-status-done' : ''}`;
        }
        this.updateHostIndicators();
        this.updateGlobalServiceSummary();
    }

    updateGlobalServiceSummary() {
        const el = this.root?.querySelector('#cps-global-summary');
        if (!el) return;
        const text = this.globalServiceSummary();
        if (el.textContent !== text) el.textContent = text;
    }

    updateFixedTriggerBadge() {
        const fixed = this.currentFixed();
        const rules = fixed?.triggers?.rules || [];
        const enabled = rules.filter((rule) => rule.enabled !== false).length;
        const badge = this.root?.querySelector('#cps-trigger-badge');
        if (badge) badge.textContent = `已启用 ${enabled}/${rules.length}`;
    }

    updateTranslationFieldsVisibility() {
        const fields = this.root?.querySelector('#cps-translation-api-fields');
        if (!fields) return;
        const provider = getSettings().translation?.provider || 'llm';
        fields.hidden = provider !== 'api';
        this.updateAiUrlPreview();
        this.updateAiModelsButton();
        this.updateAiTestButtons();
        this.updateAiRouteBadges();
    }

    /* ----------------------- Global AI / secondary API ---------------------- */

    aiHooks() {
        return {
            onFallback: ({ error, taskName, model }) => {
                toast(`副 API 调用失败，已回退到酒馆当前 LLM（${taskName || 'AI'} · ${model}）：${error?.message || error}`, 'warning');
            },
            onPathResolved: (style) => {
                if (!['none', 'v1'].includes(style)) return;
                if (getTranslationSettings().apiPathStyle === style) return;
                saveTranslationSettings({ apiPathStyle: style });
                this.updateAiUrlPreview();
            },
        };
    }

    aiRouteBadgeHtml(extraClass = '') {
        const route = describeAiRoute(getTranslationSettings());
        return `<div class="cps-ai-route-badge ${extraClass}" data-ai-route-badge title="${htmlValue(route.provider === 'api' ? '所有 AI 请求都会发送到配置的副 API' : '所有 AI 请求都会走酒馆当前 LLM（generateQuietPrompt）')}"><i class="fa-solid fa-route" aria-hidden="true"></i><span>${htmlValue(route.text)}</span></div>`;
    }

    updateAiRouteBadges() {
        const text = describeAiRoute(getTranslationSettings()).text;
        document.querySelectorAll('[data-ai-route-badge] span').forEach((el) => {
            if (el.textContent !== text) el.textContent = text;
        });
        const headRoute = document.getElementById('cps-x-head-route');
        if (headRoute) headRoute.textContent = text.replace(/^当前 AI：/, '');
        this.updateGlobalServiceSummary();
    }

    aiModelsMetaText() {
        const tr = getTranslationSettings();
        const count = Array.isArray(tr.models) ? tr.models.length : 0;
        if (!count) return '尚未缓存模型列表';
        return `已缓存 ${count} 个模型${tr.modelsFetchedAt ? ` · ${formatRelativeTime(tr.modelsFetchedAt)}` : ''}`;
    }

    updateAiUrlPreview() {
        const preview = this.root?.querySelector('#cps-api-url-preview');
        const hint = this.root?.querySelector('#cps-ai-path-hint');
        const meta = this.root?.querySelector('#cps-ai-models-meta');
        const cfg = getTranslationSettings();
        const resolved = resolveApiEndpoints({ apiUrl: cfg.apiUrl, pathMode: cfg.pathMode, preferredStyle: cfg.apiPathStyle });
        if (preview) {
            preview.textContent = formatApiEndpointsPreview(resolved);
            preview.classList.toggle('is-error', !resolved.ok);
            preview.title = resolved.ok
                ? resolved.candidates.map((item) => `${item.modelsUrl} | ${item.chatUrl}`).join('\n')
                : (resolved.error || '');
        }
        if (hint) {
            hint.textContent = cfg.apiPathStyle
                ? `已记住路径：${cfg.apiPathStyle === 'v1' ? '补 /v1' : '不补 /v1'}`
                : (cfg.pathMode === 'auto' ? '自动探测在 404 时回退并记住成功路径' : '手动指定路径拼接规则');
        }
        if (meta) meta.textContent = this.aiModelsMetaText();
        this.updateAiModelMenu();
        this.updateAiRouteBadges();
    }

    aiModelOptions() {
        const models = Array.isArray(getTranslationSettings().models) ? getTranslationSettings().models : [];
        const query = String(this.aiModelQuery || '').trim().toLowerCase();
        if (!query) return models;
        return models.filter((item) => String(item).toLowerCase().includes(query));
    }

    updateAiModelMenu() {
        const menu = this.root?.querySelector('#cps-ai-model-menu');
        const input = this.root?.querySelector('#cps-translation-model');
        if (!menu || !input) return;
        const cfg = getTranslationSettings();
        const all = Array.isArray(cfg.models) ? cfg.models : [];
        const items = this.aiModelOptions();
        if (!all.length) {
            menu.innerHTML = '<div class="cps-combo-empty">还没有模型缓存。点击下方「拉取模型」从副 API 获取。</div>';
        } else if (!items.length) {
            menu.innerHTML = `<div class="cps-combo-empty">没有匹配「${htmlValue(this.aiModelQuery)}」的模型。</div>`;
        } else {
            const current = String(cfg.model || '').trim().toLowerCase();
            menu.innerHTML = items.map((model) => {
                const active = String(model).toLowerCase() === current;
                return `<button type="button" class="cps-combo-item ${active ? 'is-active' : ''}" role="option" aria-selected="${active ? 'true' : 'false'}" data-action="ai-model-pick" data-model="${htmlValue(model)}" title="${htmlValue(model)}">${htmlValue(model)}</button>`;
            }).join('');
        }
        menu.hidden = !this.aiModelMenuOpen;
        input.setAttribute('aria-expanded', this.aiModelMenuOpen ? 'true' : 'false');
        const toggle = this.root.querySelector('#cps-ai-model-toggle');
        if (toggle) toggle.setAttribute('aria-expanded', this.aiModelMenuOpen ? 'true' : 'false');
    }

    pickAiModel(model) {
        const clean = String(model || '').trim();
        if (!clean) return;
        saveTranslationSettings({ model: clean });
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        const input = this.root?.querySelector('#cps-translation-model');
        if (input) input.value = clean;
        this.updateAiModelMenu();
        this.updateAiRouteBadges();
    }

    updateAiModelsButton() {
        const btn = this.root?.querySelector('#cps-ai-models-fetch');
        if (!btn) return;
        btn.disabled = this.aiModelsLoading;
        btn.classList.toggle('is-loading', this.aiModelsLoading);
        btn.innerHTML = this.aiModelsLoading
            ? '<i class="fa-solid fa-circle-notch cps-spin"></i>拉取中…'
            : '<i class="fa-solid fa-cloud-arrow-down"></i>拉取模型';
    }

    updateAiTestButtons() {
        const conn = this.root?.querySelector('[data-action="ai-test-connection"]');
        if (conn) {
            conn.disabled = this.aiTestingConnection;
            conn.classList.toggle('is-loading', this.aiTestingConnection);
            conn.innerHTML = this.aiTestingConnection
                ? '<i class="fa-solid fa-circle-notch cps-spin"></i>测试中…'
                : '<i class="fa-solid fa-plug-circle-check"></i>测试连接';
        }
        const trans = this.root?.querySelector('[data-action="translation-test"]');
        if (trans) {
            trans.disabled = this.aiTestingTranslation;
            trans.classList.toggle('is-loading', this.aiTestingTranslation);
            trans.innerHTML = this.aiTestingTranslation
                ? '<i class="fa-solid fa-circle-notch cps-spin"></i>测试中…'
                : '<i class="fa-solid fa-flask"></i>测试翻译';
        }
    }

    async fetchAiModelsFlow() {
        if (this.aiModelsLoading) return;
        const cfg = getTranslationSettings();
        if (cfg.provider !== 'api') {
            toast('请先把「AI 服务模式」切换为「副 API（OpenAI 兼容接口）」。', 'info');
            return;
        }
        const inputUrl = String(this.root?.querySelector('#cps-translation-url')?.value ?? '').trim();
        if (inputUrl && inputUrl !== cfg.apiUrl) saveTranslationSettings({ apiUrl: inputUrl });
        const latest = getTranslationSettings();
        this.aiModelsLoading = true;
        this.updateAiModelsButton();
        try {
            const result = await fetchModelList({
                apiUrl: latest.apiUrl,
                apiKey: latest.apiKey,
                pathMode: latest.pathMode,
                preferredStyle: latest.apiPathStyle,
                timeoutMs: Math.max(5000, (Number(latest.timeoutSec) || 60) * 1000),
            });
            const patch = { models: result.models, modelsFetchedAt: Date.now() };
            if (result.autoResolved && ['none', 'v1'].includes(result.style)) patch.apiPathStyle = result.style;
            saveTranslationSettings(patch);
            this.aiModelMenuOpen = true;
            this.aiModelQuery = '';
            this.updateAiUrlPreview();
            const pathNote = result.autoResolved
                ? `（自动探测命中 ${result.style === 'v1' ? '/v1' : '无 /v1'} 路径并已记住）`
                : '';
            toast(`已拉取 ${result.models.length} 个模型${pathNote}，可从「模型名」下拉选择。`, 'success', {
                hint: result.models.slice(0, 8).join(', '),
            });
        } catch (error) {
            this.reportError(error, '拉取模型失败');
        } finally {
            this.aiModelsLoading = false;
            this.updateAiModelsButton();
        }
    }

    async testAiConnectionFlow() {
        if (this.aiTestingConnection) return;
        this.aiTestingConnection = true;
        this.updateAiTestButtons();
        const resultEl = this.root?.querySelector('#cps-ai-test-result');
        if (resultEl) {
            resultEl.textContent = '正在测试连接…';
            resultEl.className = 'cps-ai-test-result';
        }
        try {
            const result = await testAiConnection({ config: getTranslationSettings(), hooks: this.aiHooks() });
            if (resultEl) {
                resultEl.textContent = result.label;
                resultEl.className = 'cps-ai-test-result is-ok';
            }
            toast(result.label, 'success');
        } catch (error) {
            if (resultEl) {
                resultEl.textContent = `连接失败：${error?.message || error}`;
                resultEl.className = 'cps-ai-test-result is-error';
            }
            this.reportError(error, '测试连接失败');
        } finally {
            this.aiTestingConnection = false;
            this.updateAiTestButtons();
        }
    }

    updateAspectNote() {
        const profile = this.currentProfile();
        const note = this.root?.querySelector('#cps-aspect-note');
        if (!profile || !note) return;
        const w = Number(profile.gen.width) || 0;
        const h = Number(profile.gen.height) || 0;
        if (!w || !h) {
            note.textContent = '';
            return;
        }
        const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
        const divisor = gcd(Math.round(w), Math.round(h)) || 1;
        note.textContent = `${Math.round(w / divisor)}:${Math.round(h / divisor)}`;
    }

    updateSeedHint() {
        const profile = this.currentProfile();
        const hint = this.root?.querySelector('#cps-seed-hint');
        if (!profile || !hint) return;
        const seed = Number(profile.gen.seed);
        hint.textContent = seed === -1
            ? '当前为 -1：每次生图自动生成 15 位正整数种子。'
            : `当前锁定种子 ${seed}；相同参数会尽量复现同一张图。`;
    }

    currentWorkflowText() {
        const workflow = this.currentWorkflow();
        return workflow ? JSON.stringify(workflow.json, null, 2) : '';
    }

    updateWorkflowValidationUI(text = null) {
        const root = this.root;
        if (!root) return;
        const textarea = root.querySelector('#cps-workflow-json');
        const status = root.querySelector('#cps-workflow-status');
        const warning = root.querySelector('#cps-workflow-warning');
        if (!status) return;
        const value = text !== null && text !== undefined ? text : (textarea?.value ?? this.currentWorkflowText());
        const dirtyLabel = root.querySelector('#cps-workflow-dirty');
        if (dirtyLabel) dirtyLabel.textContent = this.workflowDirty ? '有未保存修改' : '';
        if (!value.trim()) {
            status.textContent = '没有工作流 JSON';
            status.className = 'cps-status cps-status-error';
            if (warning) {
                warning.innerHTML = '<span>还没有绑定工作流。请导入 ComfyUI 导出的 API JSON。</span>';
            }
            return;
        }
        const validation = validateWorkflowJson(value);
        if (!validation.ok) {
            status.textContent = 'JSON 错误';
            status.className = 'cps-status cps-status-error';
            if (warning) warning.innerHTML = `<span>${htmlValue(validation.error)}</span>`;
            return;
        }
        status.textContent = `${validation.nodeCount} 个节点 · API Format 正常`;
        status.className = 'cps-status cps-status-done';
        if (warning) {
            const items = [];
            if (!validation.hasPrompt) items.push('缺少 %prompt%：编辑区提示词不会进入工作流。点「简易修改」绑定 CLIPTextEncode。');
            if (!validation.hasNegativePrompt) items.push('缺少 %negative_prompt%：固定负面词不会进入工作流。');
            for (const item of validation.warnings || []) {
                if (!item.includes('没有 %prompt%') && !item.includes('没有 %negative_prompt%')) items.push(item);
            }
            warning.innerHTML = items.length ? items.map((item) => `<span>${htmlValue(item)}</span>`).join('') : '';
            warning.hidden = items.length === 0;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Event plumbing                                                      */
    /* ------------------------------------------------------------------ */

    handleDocumentKeyDown(event) {
        if (event.key !== 'Escape' || !this.isOpen) return;
        if (document.querySelector('.cps-dialog-overlay')) return;
        event.preventDefault();
        this.requestClose().catch((error) => this.reportError(error, '关闭失败'));
    }

    onRootKeyDown(event) {
        const target = event.target;
        if (this.handleAutocompleteKeyDown(event)) return;
        if (target.id === 'cps-translation-model') {
            if (event.key === 'Escape') {
                this.aiModelMenuOpen = false;
                this.updateAiModelMenu();
                return;
            }
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                this.aiModelMenuOpen = true;
                this.aiModelQuery = '';
                this.updateAiModelMenu();
                return;
            }
            if (event.key === 'Enter' && this.aiModelMenuOpen) {
                const items = this.aiModelOptions();
                if (items.length) {
                    event.preventDefault();
                    this.pickAiModel(items[0]);
                }
                return;
            }
        }
        if (target.id === 'cps-quick-zh' && event.key === 'Enter') {
            event.preventDefault();
            this.translateQuick().catch((error) => this.reportError(error, '翻译失败'));
            return;
        }
        if (target.id === 'cps-library-search' && event.key === 'Enter') {
            event.preventDefault();
            this.onLibrarySearchEnter().catch((error) => this.reportError(error, '快捷加入失败'));
            return;
        }
        if (target.id === 'cps-lora-search' && event.key === 'Enter') {
            event.preventDefault();
            this.addLoraFromInput().catch((error) => this.reportError(error, '添加 LoRA 失败'));
            return;
        }
        if ((event.key === 'Enter' || event.key === ' ') && target.closest?.('.cps-cap-body')) {
            event.preventDefault();
            const index = Number(target.closest('.cps-cap-body').dataset.index);
            const tag = this.editorTags[index];
            if (tag) {
                toggleTag(tag);
                this.syncEditorFromTags();
            }
            return;
        }
        if ((event.key === 'Enter' || event.key === ' ') && target.closest?.('.cps-tag-card[data-action="tag-toggle"]')) {
            event.preventDefault();
            const tagId = target.closest('.cps-tag-card').dataset.tagId;
            const tag = this.tags.find((item) => item.id === tagId);
            if (tag) {
                this.toggleEditorTag(tag);
                this.renderTagGrid(this.filteredTags());
            }
        }
    }

    onRootClick(event) {
        if (this.aiModelMenuOpen && !event.target.closest?.('.cps-ai-combo')) {
            this.aiModelMenuOpen = false;
            this.updateAiModelMenu();
        }
        if (event.target.id === 'cps-translation-model') {
            this.aiModelMenuOpen = true;
            this.aiModelQuery = '';
            this.updateAiModelMenu();
            return;
        }
        if (event.target.closest?.('[data-batch-tag], .cps-batch-check')) return;
        const promptPreviewHit = event.target.closest?.('.cps-outfit-card .cps-outfit-prompt');
        if (promptPreviewHit) {
            const card = promptPreviewHit.closest('.cps-outfit-card');
            if (card?.dataset.outfitId) {
                event.preventDefault();
                this.toggleOutfitPromptPreview(card.dataset.outfitId);
                return;
            }
        }
        const actionEl = event.target.closest?.('[data-action]');
        if (!actionEl) return;
        if (actionEl.tagName === 'INPUT' || actionEl.tagName === 'SELECT' || actionEl.tagName === 'TEXTAREA') return;
        const action = actionEl.dataset.action;
        if (!action) return;
        event.preventDefault();
        this.executeAction(action, actionEl, event);
    }

    async executeAction(action, el, event) {
        try {
            await this.handleAction(action, el, event);
        } catch (error) {
            this.reportError(error, this.actionErrorTitle(action));
        }
    }

    actionErrorTitle(action) {
        const titles = {
            generate: '生成失败',
            abort: '中止失败',
            'connection-refresh': '刷新 ComfyUI 数据失败',
            'translate-tags': '翻译失败',
            'translate-quick': '翻译失败',
            'fixed-translate': '固定词翻译失败',
            'ai-open-generate': 'AI 组词失败',
            'story-prompt-open': '剧情生词失败',
            'export-data': '导出失败',
            'import-data': '导入失败',
            'workflow-save': '保存工作流失败',
            'workflow-import': '导入工作流失败',
            'batch-import-run': '批量导入失败',
            'fixed-write-triggers': '触发器保存失败',
            'history-send': '发送到聊天失败',
            'result-send-chat': '发送到聊天失败',
            'translation-test': '测试翻译失败',
            'ai-test-connection': '测试连接失败',
            'ai-models-fetch': '拉取模型失败',
            'api-profile-save': '保存 API 配置失败',
            'api-profile-save-as': '另存 API 配置失败',
            'api-profile-rename': '重命名 API 配置失败',
            'api-profile-delete': '删除 API 配置失败',
            'api-profile-export': '导出 API 配置失败',
            'api-profile-export-all': '导出 API 配置失败',
            'api-profile-import': '导入 API 配置失败',
        };
        return titles[action] || '操作失败';
    }

    onRootInput(event) {
        const target = event.target;
        if (target.id === 'cps-editor-text') {
            this.onEditorTextInput(target.value);
            this.scheduleAutocomplete(target);
            return;
        }
        if (target.id === 'cps-quick-editor-text') {
            this.onEditorTextInput(target.value);
            return;
        }
        if (target.id === 'cps-preset-search') {
            this.presetSearch = target.value;
            this.renderSidebar();
            return;
        }
        if (target.id === 'cps-library-search') {
            this.libraryQuery = target.value;
            this.gridRenderLimit = GRID_PAGE_SIZE;
            this.renderLibrary();
            return;
        }
        if (target.id === 'cps-character-search') {
            this.characterQuery = target.value;
            this.renderCharacterList();
            return;
        }
        if (target.id === 'cps-outfit-search') {
            this.outfitQuery = target.value;
            this.renderOutfitClosetList();
            return;
        }
        if (target.id === 'cps-library-outfit-search') {
            this.libraryOutfitQuery = target.value;
            this.libraryOutfitLimit = 120;
            this.renderLibraryOutfitList();
            return;
        }
        if (target.id === 'cps-workflow-json') {
            this.workflowDirty = true;
            const dirty = this.root.querySelector('#cps-workflow-dirty');
            if (dirty) dirty.textContent = '有未保存修改';
            this.validateWorkflowDebounced();
            return;
        }
        if (target.id === 'cps-translation-model') {
            this.aiModelQuery = target.value;
            this.aiModelMenuOpen = true;
            this.applyDataBinding(target);
            this.updateAiModelMenu();
            return;
        }
        if (target.matches?.('[data-bind]')) {
            if (target.type === 'checkbox' || target.type === 'file') return;
            this.applyDataBinding(target);
            if (this.isAutocompleteTarget(target)) this.scheduleAutocomplete(target);
        }
    }

    onRootChange(event) {
        const target = event.target;
        if (target.id === 'cps-export-include-history') {
            this.exportIncludeHistory = Boolean(target.checked);
            return;
        }
        if (target.id === 'cps-export-include-images') {
            this.exportIncludeImages = Boolean(target.checked);
            return;
        }
        if (target.matches?.('[data-batch-tag]')) {
            const tagId = target.dataset.batchTag;
            if (target.checked) this.librarySelection.add(tagId);
            else this.librarySelection.delete(tagId);
            const card = target.closest('.cps-tag-card');
            card?.classList.toggle('is-batch-selected', target.checked);
            this.renderLibraryControls();
            this.renderLibraryFooter(this.filteredTags());
            return;
        }
        if (target.matches?.('[data-lora-field]')) {
            this.applyLoraBinding(target);
            return;
        }
        if (target.matches?.('[data-bind]')) {
            this.applyDataBinding(target);
            return;
        }
        if (target.matches?.('[data-select-action]')) {
            this.handleSelectAction(target.dataset.selectAction, target).catch((error) => this.reportError(error));
        }
    }

    applyDataBinding(target) {
        const path = target.dataset.bind;
        if (!path) return;
        const type = target.dataset.bindType || (target.type === 'checkbox' ? 'boolean' : target.type === 'number' || target.type === 'range' ? 'number' : 'string');
        let value;
        if (type === 'boolean') value = Boolean(target.checked);
        else if (type === 'number') {
            if (String(target.value).trim() === '') return;
            value = Number(target.value);
            if (!Number.isFinite(value)) return;
        } else {
            value = String(target.value);
        }
        const settings = getSettings();
        if (path.startsWith('connection.')) {
            settings.connection[path.slice('connection.'.length)] = value;
        } else if (path.startsWith('profile.')) {
            const profile = getActiveProfile();
            if (!profile) return;
            this.setObjectPath(profile, path.slice('profile.'.length), value);
            this.markProfileDirty();
        } else if (path.startsWith('fixed.')) {
            const fixed = getActiveFixedPreset();
            if (!fixed) return;
            this.setObjectPath(fixed, path.slice('fixed.'.length), value);
            if (!fixed.triggers) fixed.triggers = { enabled: true, rules: [] };
            this.markProfileDirty();
        } else if (path.startsWith('translation.')) {
            this.setObjectPath(settings.translation, path.slice('translation.'.length), value);
        } else if (path.startsWith('ui.')) {
            this.setObjectPath(settings.ui, path.slice('ui.'.length), value);
        } else {
            return;
        }
        this.afterDataBinding(path, value, target);
        if (path.startsWith('translation.') || path === 'ui.aiChatCount') {
            syncActiveApiProfile();
        }
        saveSettingsSoon();
        this.syncBindingPeers(path, target, value);
    }

    setObjectPath(object, path, value) {
        const parts = path.split('.');
        let current = object;
        for (let index = 0; index < parts.length - 1; index += 1) {
            if (!current[parts[index]] || typeof current[parts[index]] !== 'object') current[parts[index]] = {};
            current = current[parts[index]];
        }
        current[parts[parts.length - 1]] = value;
    }

    afterDataBinding(path, value, target) {
        if (path === 'connection.apiUrl') {
            this.connectionError = '';
            this.ensureClient({ silent: true });
            this.updateConnectionStatusUI();
            this.updateHostIndicators();
        } else if (path === 'connection.concurrency') {
            this.queue?.setConcurrency(Number(value) || 2);
            this.ensureClient({ silent: true });
            this.updateQueueBadgeOnly();
        } else if (path === 'connection.timeoutSec') {
            if (this.client) this.client.timeoutSec = Number(value) || 1800;
        } else if (path === 'profile.gen.width' || path === 'profile.gen.height') {
            this.updateAspectNote();
            this.updateSizePresetSelectFromGen();
        } else if (path === 'profile.gen.seed') {
            this.updateSeedHint();
        } else if (path === 'fixed.triggers.enabled') {
            this.updateFixedTriggerBadge();
        } else if (path === 'translation.provider') {
            this.aiModelMenuOpen = false;
            this.updateTranslationFieldsVisibility();
        } else if (path === 'translation.apiUrl') {
            this.aiModelMenuOpen = false;
            this.updateAiUrlPreview();
        } else if (path === 'translation.pathMode') {
            if (getSettings().translation?.apiPathStyle) saveTranslationSettings({ apiPathStyle: '' });
            this.aiModelMenuOpen = false;
            this.updateAiUrlPreview();
        } else if (path === 'translation.model') {
            this.updateAiRouteBadges();
            this.updateAiModelMenu();
        } else if (path === 'translation.apiKey') {
            // no extra UI state
        } else if (path === 'ui.autoAddSearch') {
            this.renderLibraryControls();
        } else if (path === 'ui.autoMatch') {
            if (!value) this.closeAutocomplete();
            this.updateEditorToolbarState();
        } else if (path === 'ui.showTagImages') {
            this.renderLibrary();
        } else if (path === 'ui.theme') {
            this.applyTheme();
        } else if (path === 'ui.aiChatCount') {
            // used when opening the AI dialog
        }
    }

    syncBindingPeers(path, target, value) {
        if (!this.root) return;
        for (const peer of this.root.querySelectorAll(`[data-bind="${CSS.escape(path)}"]`)) {
            if (peer === target) continue;
            if (peer.type === 'checkbox') peer.checked = Boolean(value);
            else if (peer !== document.activeElement) peer.value = String(value);
        }
    }

    updateSizePresetSelectFromGen() {
        const profile = this.currentProfile();
        const select = this.root?.querySelector('#cps-size-select');
        if (!profile || !select) return;
        const match = getSizePresets().find((size) => Number(size.width) === Number(profile.gen.width) && Number(size.height) === Number(profile.gen.height));
        select.value = match?.id || '';
    }

    applyLoraBinding(target) {
        const loraId = target.dataset.loraId;
        const field = target.dataset.loraField;
        if (!loraId || !field) return;
        let value;
        if (field === 'enabled') value = Boolean(target.checked);
        else if (field === 'strengthModel' || field === 'strengthClip') {
            if (String(target.value).trim() === '') return;
            value = Number(target.value);
            if (!Number.isFinite(value)) return;
        } else {
            value = String(target.value);
        }
        updateLora(loraId, { [field]: value });
        saveSettingsSoon();
        this.markProfileDirty();
    }

    async handleSelectAction(action, select) {
        if (action === 'api-profile-select') {
            const profile = setActiveApiProfile(select.value);
            this.aiModelMenuOpen = false;
            this.aiModelQuery = '';
            this.renderSettings({ preserveScroll: true });
            toast(`已切换到 API 配置「${profile.name}」。`, 'info');
            return;
        }
        if (action === 'profile-select') {
            const switched = await this.switchProfile(select.value);
            if (!switched) this.renderSettings({ preserveScroll: true });
            return;
        }
        if (action === 'workflow-select') {
            const switched = await this.switchWorkflow(select.value);
            if (!switched) this.renderSettings({ preserveScroll: true });
            else this.markProfileDirty();
            return;
        }
        if (action === 'fixed-select') {
            setActiveFixedPreset(select.value);
            this.markProfileDirty();
            this.renderSettings({ preserveScroll: true });
            this.updateFixedTriggerBadge();
            return;
        }
        if (action === 'size-preset-apply') {
            const size = getSizePresets().find((item) => item.id === select.value);
            const profile = this.currentProfile();
            if (!profile) return;
            this.markProfileDirty();
            if (!size) {
                profile.gen.sizePresetId = '';
                saveSettingsSoon();
                return;
            }
            profile.gen.width = Number(size.width) || 832;
            profile.gen.height = Number(size.height) || 1216;
            profile.gen.sizePresetId = size.id;
            saveSettingsSoon();
            const width = this.root?.querySelector('#cps-width');
            const height = this.root?.querySelector('#cps-height');
            if (width) width.value = String(profile.gen.width);
            if (height) height.value = String(profile.gen.height);
            this.updateAspectNote();
            return;
        }
        if (action === 'tag-size-set') {
            this.saveUi({ tagSize: select.value });
            this.renderTagGrid(this.filteredTags());
            return;
        }
        if (action === 'preset-sort') {
            this.presetSort = select.value;
            this.renderSidebar();
        }
    }

    async handleAction(action, el, event) {
        switch (action) {
            case 'close-main':
                return this.requestClose();
            case 'switch-tab':
                return this.switchTab(el.dataset.tab || 'workbench');
            case 'toggle-theme': {
                const theme = this.uiState().theme === 'light' ? 'dark' : 'light';
                this.saveUi({ theme });
                this.applyTheme();
                return;
            }
            case 'toggle-sidebar': {
                if (this.isMobileViewport()) {
                    this.mobileSidebarOpen = !this.mobileSidebarOpen;
                    this.applyShellState();
                    return;
                }
                this.saveUi({ sidebarCollapsed: !this.uiState().sidebarCollapsed });
                return;
            }
            case 'close-sidebar-drawer': {
                if (!this.mobileSidebarOpen) return;
                this.mobileSidebarOpen = false;
                this.applyShellState();
                return;
            }
            case 'toggle-library': {
                this.saveUi({ libraryCollapsed: !this.uiState().libraryCollapsed });
                this.renderLibraryControls();
                return;
            }
            case 'toggle-preview': {
                this.saveUi({ previewCollapsed: !this.uiState().previewCollapsed });
                this.renderPreview();
                return;
            }
            case 'toggle-settings-section': {
                const section = el.dataset.section;
                if (!section) return;
                if (this.collapsedSections.has(section)) this.collapsedSections.delete(section);
                else this.collapsedSections.add(section);
                const sectionEl = el.closest('.cps-settings-section');
                sectionEl?.classList.toggle('is-collapsed', this.collapsedSections.has(section));
                const icon = el.querySelector('i');
                if (icon) icon.className = `fa-solid fa-chevron-${this.collapsedSections.has(section) ? 'down' : 'up'}`;
                if (section === 'global-services') {
                    this.saveUi({ globalServiceCollapsed: this.collapsedSections.has(section) });
                }
                return;
            }
            case 'editor-mode': {
                this.saveUi({ editorMode: el.dataset.mode === 'text' ? 'text' : 'capsule' });
                this.applyEditorMode();
                if (el.dataset.mode === 'text') this.root.querySelector('#cps-editor-text')?.focus();
                return;
            }
            case 'clear-disabled': {
                const before = this.editorTags.length;
                this.editorTags = this.editorTags.filter((tag) => tag.weight > 0);
                const removed = before - this.editorTags.length;
                this.syncEditorFromTags();
                toast(removed ? `已清空 ${removed} 个禁用标签。` : '没有禁用标签需要清空。', removed ? 'success' : 'info');
                return;
            }
            case 'clear-all': {
                if (!this.editorTags.length) {
                    toast('编辑区已经是空的。', 'info');
                    return;
                }
                const confirmed = await confirmDialog({
                    title: '清空编辑区',
                    message: '会移除所有标签，包括已禁用的标签。这个操作可以撤销吗？可以重新载入预设，但当前文本不会自动备份。',
                    confirmText: '清空',
                    danger: true,
                });
                if (!confirmed) return;
                this.setEditorText('');
                toast('编辑区已清空。', 'success');
                return;
            }
            case 'toggle-cap-delete': {
                this.saveUi({ showTagDelete: !this.uiState().showTagDelete });
                this.applyEditorMode();
                return;
            }
            case 'cap-toggle': {
                const index = Number(el.dataset.index);
                const tag = this.editorTags[index];
                if (!tag) return;
                toggleTag(tag);
                this.syncEditorFromTags();
                return;
            }
            case 'cap-plus':
            case 'cap-minus': {
                const index = Number(el.dataset.index);
                const tag = this.editorTags[index];
                if (!tag) return;
                adjustTagWeight(tag, action === 'cap-plus' ? 1 : -1);
                this.syncEditorFromTags();
                return;
            }
            case 'cap-remove': {
                const index = Number(el.dataset.index);
                removeTagAt(this.editorTags, index);
                this.syncEditorFromTags();
                return;
            }
            case 'glossary-toggle': {
                this.saveUi({ glossaryCollapsed: !this.uiState().glossaryCollapsed });
                return;
            }
            case 'glossary-chip-toggle': {
                const index = Number(el.dataset.index);
                const tag = this.editorTags[index];
                if (!tag) return;
                toggleTag(tag);
                this.syncEditorFromTags();
                return;
            }
            case 'wardrobe-tab': {
                const tab = el.dataset.tab === 'outfits' ? 'outfits' : 'characters';
                setUiState({ wardrobeTab: tab });
                this.renderWardrobe();
                return;
            }
            case 'outfit-source-tab': {
                const tab = el.dataset.tab === 'library' ? 'library' : 'closet';
                setUiState({ outfitSourceTab: tab });
                this.renderWardrobe();
                return;
            }
            case 'character-gender-filter': {
                setUiState({ characterGenderFilter: el.dataset.value || 'all' });
                this.renderWardrobe();
                return;
            }
            case 'character-style-filter': {
                setUiState({ characterStyleFilter: el.dataset.value || 'all' });
                this.renderWardrobe();
                return;
            }
            case 'character-card-scope': {
                const scope = el.dataset.scope === 'all' ? 'all' : 'current';
                setUiState({ characterCardScope: scope });
                if (scope === 'current') {
                    const info = this.activeStCard || getActiveStCardInfo();
                    const active = this.activeCharacter(this.uiState().activeCharacterId);
                    if (active && characterBoundCardKey(active) !== info.cardKey) {
                        setUiState({ activeCharacterId: '' });
                        this.mixOutfitIds.clear();
                        this.mixPreviewCollapsed = false;
                        this.mixPreviewForcedOpen = false;
                    }
                }
                this.renderWardrobe();
                return;
            }
            case 'character-bind-all-unbound':
                return this.bindAllUnboundCharactersFlow();
            case 'outfit-part-filter': {
                const raw = String(el.dataset.part || 'all');
                setUiState({ activeOutfitPart: raw === 'all' || OUTFIT_PART_IDS.includes(raw) ? raw : 'all' });
                this.renderWardrobe();
                return;
            }
            case 'character-select': {
                const id = el.dataset.id || '';
                setUiState({ activeCharacterId: this.uiState().activeCharacterId === id ? '' : id });
                this.mixOutfitIds.clear();
                this.mixPreviewCollapsed = false;
                this.mixPreviewForcedOpen = false;
                this.renderWardrobe();
                return;
            }
            case 'character-new':
                return this.openCharacterDialog('');
            case 'character-edit':
                return this.openCharacterDialog(el.dataset.id || '');
            case 'character-delete':
                return this.deleteCharacterFlow(el.dataset.id || '');
            case 'character-clear':
                return this.clearCharactersFlow();
            case 'character-write-appearance':
                return this.writeCharacterAppearance(el.dataset.id || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'character-style-convert':
                return this.openStyleConvertDialog(el.dataset.id || '');
            case 'character-write-recommended':
                return this.writeCharacterRecommended(el.dataset.id || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'outfit-new':
                return this.openOutfitDialog('');
            case 'outfit-edit':
                return this.openOutfitDialog(el.dataset.id || '');
            case 'outfit-delete':
                return this.deleteOutfitFlow(el.dataset.id || '');
            case 'outfit-delete-selected':
                return this.deleteSelectedOutfitsFlow();
            case 'outfit-clear-all':
                return this.clearOutfitsFlow();
            case 'outfit-mix-toggle': {
                const id = el.dataset.id || '';
                if (!id) return;
                if (this.mixOutfitIds.has(id)) this.mixOutfitIds.delete(id);
                else this.mixOutfitIds.add(id);
                if (!this.mixOutfitIds.size) {
                    this.mixPreviewCollapsed = false;
                    this.mixPreviewForcedOpen = false;
                }
                this.renderWardrobe();
                return;
            }
            case 'outfit-mix-clear':
                this.mixOutfitIds.clear();
                this.mixPreviewCollapsed = false;
                this.mixPreviewForcedOpen = false;
                this.renderWardrobe();
                return;
            case 'wardrobe-preview-toggle': {
                const hasSelection = this.mixOutfitIds.size > 0;
                if (hasSelection) this.mixPreviewCollapsed = !this.mixPreviewCollapsed;
                else this.mixPreviewForcedOpen = !this.mixPreviewForcedOpen;
                this.renderWardrobe();
                return;
            }
            case 'wardrobe-preview-copy':
                return this.copyMixPreview(el.dataset.previewScope === 'pure' ? 'pure' : 'final');
            case 'outfit-prompt-preview':
                this.toggleOutfitPromptPreview(el.dataset.id || '');
                return;
            case 'outfit-prompt-copy':
                return this.copyOutfitPromptText(el.dataset.id || '');
            case 'outfit-write':
                return this.writeOutfitFlow(el.dataset.id || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'outfit-combine-write':
                return this.writeMixedOutfitsFlow(el.dataset.mode === 'replace' ? 'replace' : 'append', el.dataset.withCharacter === '1');
            case 'outfit-save-set':
                return this.saveMixedAsSetFlow();
            case 'library-outfit-part': {
                this.libraryOutfitPart = el.dataset.part || 'all';
                this.libraryOutfitLimit = 120;
                this.renderWardrobe();
                return;
            }
            case 'library-outfit-add': {
                const tag = this.tags.find((item) => item.id === el.dataset.id);
                if (!tag) return;
                if (!this.libraryOutfitSlot.some((item) => item.id === tag.id)) {
                    this.libraryOutfitSlot.push({ id: tag.id, en: tag.en || '', zh: tag.zh || '' });
                }
                this.renderWardrobe();
                return;
            }
            case 'library-outfit-slot-remove': {
                this.libraryOutfitSlot = this.libraryOutfitSlot.filter((item) => item.id !== el.dataset.id);
                this.renderWardrobe();
                return;
            }
            case 'library-outfit-slot-clear':
                this.libraryOutfitSlot = [];
                this.renderWardrobe();
                return;
            case 'library-outfit-slot-write':
                return this.writeLibraryOutfitSlotFlow(el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'library-outfit-write': {
                const tag = this.tags.find((item) => item.id === el.dataset.id);
                if (!tag) return;
                return this.writeWardrobePrompt(tag.en || tag.zh || '', el.dataset.mode === 'replace' ? 'replace' : 'append', '标签库服饰');
            }
            case 'library-outfit-more':
                this.libraryOutfitLimit += 120;
                this.renderWardrobe();
                return;
            case 'character-back':
                setUiState({ activeCharacterId: '' });
                this.mixOutfitIds.clear();
                this.mixPreviewCollapsed = false;
                this.mixPreviewForcedOpen = false;
                this.renderWardrobe();
                return;
            case 'character-detail-tab': {
                const tab = el.dataset.tab || 'profile';
                const section = this.root?.querySelector(`[data-detail-section="${tab}"]`);
                this.root?.querySelectorAll('.cps-detail-subnav-btn').forEach((button) => {
                    button.classList.toggle('is-active', button === el);
                });
                section?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            case 'character-gallery-open': {
                const record = (this.historyRecords || []).find((item) => item.id === el.dataset.historyId);
                if (record) {
                    this.openHistoryDetail(record, {
                        contextCharacterId: el.dataset.characterId || '',
                        onChanged: () => this.afterHistoryMutated(),
                    });
                }
                return;
            }
            case 'character-cover-upload':
                return this.characterCoverUploadFlow(el.dataset.id || '');
            case 'character-cover-latest':
                return this.characterCoverLatestFlow(el.dataset.id || '');
            case 'character-cover-zoom':
                return this.characterCoverZoom(el.dataset.id || '');
            case 'character-profile-save':
                return this.characterProfileSaveFlow(el.dataset.id || '');
            case 'character-bound-lora-add': {
                const list = this.root?.querySelector('#cps-bound-lora-list');
                if (!list) return;
                list.querySelector('#cps-bound-lora-empty')?.remove();
                const row = document.createElement('div');
                row.className = 'cps-bound-lora-row';
                row.innerHTML = `
                    <input class="cps-input cps-input-sm cps-bound-name" data-bound-field="name" value="" placeholder="LoRA 文件名（如 style/xxx.safetensors）" aria-label="绑定 LoRA 文件名">
                    <input class="cps-input cps-input-sm cps-bound-strength" type="number" step="0.05" min="0" max="10" data-bound-field="strengthModel" value="1" title="模型强度" aria-label="模型强度">
                    <input class="cps-input cps-input-sm cps-bound-strength" type="number" step="0.05" min="0" max="10" data-bound-field="strengthClip" value="1" title="CLIP 强度" aria-label="CLIP 强度">
                    <input class="cps-input cps-input-sm cps-bound-trigger" data-bound-field="triggerWords" value="" placeholder="触发词（可选）" aria-label="触发词">
                    <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="character-bound-lora-remove" title="移除绑定 LoRA"><i class="fa-solid fa-xmark"></i></button>`;
                list.appendChild(row);
                row.querySelector('input')?.focus();
                return;
            }
            case 'character-bound-lora-remove': {
                el.closest('.cps-bound-lora-row')?.remove();
                const list = this.root?.querySelector('#cps-bound-lora-list');
                if (list && !list.querySelector('.cps-bound-lora-row')) {
                    list.innerHTML = '<div class="cps-meta cps-bound-empty" id="cps-bound-lora-empty">还没有绑定专属 LoRA。可添加角色专属 LoRA 与触发词，生成时自动启用。</div>';
                }
                return;
            }
            case 'outfit-detail-open':
                return this.openOutfitDialog(el.dataset.id || '');
            case 'quick-toggle': {
                if (this.isMobileViewport()) {
                    this.mobileQuickExpanded = !this.mobileQuickExpanded;
                } else {
                    this.saveUi({ wardrobeQuickCollapsed: !this.uiState().wardrobeQuickCollapsed });
                }
                this.renderQuickWorkbench();
                return;
            }
            case 'quick-clear':
                this.setEditorText('');
                toast('快捷工作台提示词已清空。', 'info');
                return;
            case 'quick-open-main': {
                await this.switchTab('workbench');
                this.root?.querySelector('#cps-editor-text')?.focus();
                return;
            }
            case 'quick-open-settings':
                return this.switchTab('settings');
            case 'quick-generate':
            case 'quick-regenerate':
                return this.generate({ mode: 'quick' });
            case 'quick-abort':
                return this.abortGeneration();
            case 'quick-remove-character':
                this.removePendingClassifyCharacter(el.dataset.id || '');
                return;
            case 'quick-add-character':
                return this.openQuickClassifyDialog();
            case 'quick-send-chat':
                return this.sendPreviewToChat();
            case 'quick-set-character-cover':
                return this.quickSetCharacterCover();
            case 'quick-download':
                return this.downloadPreviewImage(0);
            case 'quick-preview-zoom': {
                const image = this.previewImage(0);
                this.openImageLightbox(image?.blob, '本次生成预览');
                return;
            }
            case 'profile-save':
                return this.saveCurrentProfileFlow();
            case 'extract-open':
                return this.openExtractWizard();
            case 'random-tag':
                return this.addRandomTags();
            case 'random-mode-toggle':
                return this.toggleRandomMode();
            case 'random-rules':
                return this.openRandomRulesDialog();
            case 'translate-tags':
                return this.translateEditorTags();
            case 'translate-quick':
                return this.translateQuick();
            case 'library-refresh':
                return this.reloadLibrary();
            case 'toggle-edit-mode': {
                const editMode = !Boolean(this.uiState().editMode);
                this.saveUi({ editMode });
                if (!editMode) this.librarySelection.clear();
                this.renderLibrary();
                return;
            }
            case 'library-category': {
                this.categoryId = el.dataset.category || 'all';
                this.gridRenderLimit = GRID_PAGE_SIZE;
                this.renderCategoryNav();
                this.renderTagGrid(this.filteredTags());
                this.renderLibraryFooter(this.filteredTags());
                return;
            }
            case 'load-more-tags': {
                this.gridRenderLimit = Math.max(GRID_PAGE_SIZE, Number(this.gridRenderLimit) || GRID_PAGE_SIZE) + GRID_PAGE_SIZE;
                this.renderTagGrid(this.filteredTags());
                return;
            }
            case 'open-packs':
                return this.openPacksDialog();
            case 'tag-toggle': {
                const tag = this.tags.find((item) => item.id === el.dataset.tagId);
                if (!tag) return;
                this.toggleEditorTag(tag);
                this.renderTagGrid(this.filteredTags());
                return;
            }
            case 'tag-edit':
                return this.openTagEditDialog(el.dataset.tagId || '');
            case 'tag-delete':
                return this.deleteLibraryTag(el.dataset.tagId || '');
            case 'select-visible-tags': {
                for (const tag of this.filteredTags()) this.librarySelection.add(tag.id);
                this.renderTagGrid(this.filteredTags());
                this.renderLibraryControls();
                this.renderLibraryFooter(this.filteredTags());
                return;
            }
            case 'clear-tag-selection':
                this.librarySelection.clear();
                this.renderTagGrid(this.filteredTags());
                this.renderLibraryControls();
                this.renderLibraryFooter(this.filteredTags());
                return;
            case 'batch-delete':
                return this.deleteSelectedLibraryTags();
            case 'batch-import':
                return this.openBatchImportDialog();
            case 'category-add':
                return this.openCategoryCreateDialog();
            case 'category-manage':
                return this.openCategoryManageDialog();
            case 'share-tags':
                return this.shareSelectedOrFilteredTags();
            case 'open-add-tag':
                return this.openAddTagDialog();
            case 'preset-new':
                return this.createEditorPresetFlow();
            case 'preset-load':
                return this.loadEditorPreset(el.dataset.id);
            case 'preset-update':
                return this.updateEditorPresetFlow(el.dataset.id);
            case 'preset-rename':
                return this.renameEditorPresetFlow(el.dataset.id);
            case 'preset-delete':
                return this.deleteEditorPresetFlow(el.dataset.id);
            case 'export-all':
                return this.openExportDialog();
            case 'import-all':
                return this.importFullBackupFlow();
            case 'profile-new':
                return this.newProfileFlow();
            case 'profile-duplicate':
                return this.duplicateProfileFlow();
            case 'profile-rename':
                return this.renameProfileFlow();
            case 'profile-delete':
                return this.deleteProfileFlow();
            case 'profile-import':
                return this.importProfileFile();
            case 'profile-export':
                return this.exportProfileFile();
            case 'connection-refresh':
                return this.refreshConnection();
            case 'add-size-preset':
                return this.addSizePresetFlow();
            case 'swap-size': {
                const profile = this.currentProfile();
                if (!profile) return;
                const width = Number(profile.gen.width) || 832;
                profile.gen.width = Number(profile.gen.height) || 1216;
                profile.gen.height = width;
                profile.gen.sizePresetId = '';
                saveSettingsSoon();
                this.root.querySelector('#cps-width').value = String(profile.gen.width);
                this.root.querySelector('#cps-height').value = String(profile.gen.height);
                const sizeSelect = this.root.querySelector('#cps-size-select');
                if (sizeSelect) sizeSelect.value = '';
                this.updateAspectNote();
                return;
            }
            case 'seed-randomize': {
                const profile = this.currentProfile();
                if (!profile) return;
                profile.gen.seed = -1;
                saveSettingsSoon();
                const seedInput = this.root?.querySelector('#cps-seed');
                if (seedInput) seedInput.value = '-1';
                this.updateSeedHint();
                return;
            }
            case 'fixed-new':
                return this.newFixedPresetFlow();
            case 'fixed-save':
                return this.saveFixedPresetFlow();
            case 'fixed-rename':
                return this.renameFixedPresetFlow();
            case 'fixed-delete':
                return this.deleteFixedPresetFlow();
            case 'fixed-translate':
                return this.translateFixedField(el.dataset.kind);
            case 'fixed-insert-tag':
                return this.insertTagIntoFixedField(el.dataset.kind);
            case 'fixed-write-triggers':
                return this.openTriggerEditor();
            case 'lora-add':
                return this.addLoraFromInput();
            case 'lora-remove': {
                const loraId = el.dataset.loraId;
                if (!loraId) return;
                removeLora(loraId);
                this.renderSettings({ preserveScroll: true });
                toast('LoRA 已移除。', 'success');
                return;
            }
            case 'workflow-save':
                return this.saveWorkflowFlow();
            case 'workflow-new':
                return this.newWorkflowFlow();
            case 'workflow-rename':
                return this.renameWorkflowFlow();
            case 'workflow-delete':
                return this.deleteWorkflowFlow();
            case 'workflow-import':
                return this.importWorkflowFile();
            case 'workflow-format':
                return this.formatWorkflowFlow();
            case 'workflow-simple-map':
                return this.openSimpleMappingDialog();
            case 'workflow-visualize':
                return this.openWorkflowVisualizerFlow();
            case 'translation-test':
                return this.testTranslation();
            case 'ai-test-connection':
                return this.testAiConnectionFlow();
            case 'ai-models-fetch':
                return this.fetchAiModelsFlow();
            case 'api-profile-save':
                return this.saveApiProfileFlow();
            case 'api-profile-save-as':
                return this.saveApiProfileAsFlow();
            case 'api-profile-rename':
                return this.renameApiProfileFlow();
            case 'api-profile-delete':
                return this.deleteApiProfileFlow();
            case 'api-profile-export':
                return this.exportApiProfileFile(false);
            case 'api-profile-export-all':
                return this.exportApiProfileFile(true);
            case 'api-profile-import':
                return this.importApiProfileFile();
            case 'ai-model-toggle': {
                this.aiModelMenuOpen = !this.aiModelMenuOpen;
                this.aiModelQuery = '';
                this.updateAiModelMenu();
                return;
            }
            case 'ai-model-pick':
                return this.pickAiModel(el.dataset.model || '');
            case 'toggle-api-key': {
                const input = this.root?.querySelector('#cps-translation-key');
                if (!input) return;
                input.type = input.type === 'password' ? 'text' : 'password';
                const icon = el.querySelector('i');
                if (icon) icon.className = input.type === 'password' ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
                return;
            }
            case 'export-data':
                return this.openExportDialog();
            case 'import-data':
                return this.importFullBackupFlow();
            case 'clear-history':
                return this.clearHistoryFlow();
            case 'open-history':
                return this.openHistory();
            case 'open-ai':
                return this.openAiDialog();
            case 'story-prompt-open':
                return this.openStoryPromptDialog();
            case 'generate':
                return this.generate();
            case 'abort':
                return this.abortGeneration();
            case 'result-send-chat':
                return this.sendPreviewToChat();
            case 'result-view-prompt':
                return this.openPromptDetails();
            case 'result-regenerate':
                return this.generate();
            case 'result-download':
                return this.downloadPreviewImage(Number(el.dataset.index ?? 0));
            default:
                return;
        }
    }

    /* ------------------------------------------------------------------ */
    /* Editor presets                                                      */
    /* ------------------------------------------------------------------ */

    async createEditorPresetFlow() {
        const name = await promptDialog({
            title: '新建编辑区预设',
            label: '预设名称',
            value: `预设 ${this.presets.length + 1}`,
            placeholder: '例如：雨夜氛围',
            confirmText: '保存当前编辑区',
        });
        if (!name) return;
        const now = new Date().toISOString();
        const preset = {
            id: makeId('preset'),
            name,
            text: this.editorText,
            createdAt: now,
            updatedAt: now,
        };
        await savePromptPreset(preset);
        this.presets = await getPromptPresets();
        this.activePresetId = preset.id;
        this.renderSidebar();
        toast(`已保存预设「${name}」。`, 'success');
    }

    async loadEditorPreset(id) {
        const preset = this.presets.find((item) => item.id === id);
        if (!preset) return;
        this.setEditorText(preset.text);
        this.activePresetId = preset.id;
        this.renderSidebar();
        this.renderEditor();
        if (this.isMobileViewport() && this.mobileSidebarOpen) {
            this.mobileSidebarOpen = false;
            this.applyShellState();
        }
        toast(`已载入「${preset.name}」。`, 'info');
    }

    async updateEditorPresetFlow(id) {
        const preset = this.presets.find((item) => item.id === id);
        if (!preset) return;
        const confirmed = await confirmDialog({
            title: '覆盖预设',
            message: `用当前编辑区内容覆盖「${preset.name}」？这个预设的旧内容会被替换。`,
            confirmText: '覆盖',
        });
        if (!confirmed) return;
        const updated = { ...preset, text: this.editorText, updatedAt: new Date().toISOString() };
        await savePromptPreset(updated);
        this.presets = await getPromptPresets();
        this.activePresetId = id;
        this.renderSidebar();
        toast('预设已更新。', 'success');
    }

    async renameEditorPresetFlow(id) {
        const preset = this.presets.find((item) => item.id === id);
        if (!preset) return;
        const name = await promptDialog({ title: '重命名预设', label: '新名称', value: preset.name });
        if (!name) return;
        const updated = { ...preset, name, updatedAt: new Date().toISOString() };
        await savePromptPreset(updated);
        this.presets = await getPromptPresets();
        this.renderSidebar();
        toast('预设已重命名。', 'success');
    }

    async deleteEditorPresetFlow(id) {
        const preset = this.presets.find((item) => item.id === id);
        if (!preset) return;
        const confirmed = await confirmDialog({
            title: '删除预设',
            message: `删除「${preset.name}」？不会影响当前编辑区。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deletePromptPreset(id);
        this.presets = await getPromptPresets();
        if (this.activePresetId === id) this.activePresetId = '';
        this.renderSidebar();
        toast('预设已删除。', 'success');
    }

    setEditorText(text) {
        this.editorText = String(text ?? '');
        this.editorTags = parsePrompt(this.editorText);
        this.saveDraftDebounced(this.editorText);
        const textarea = this.root?.querySelector('#cps-editor-text');
        if (textarea) textarea.value = this.editorText;
        this.syncQuickEditorText();
        this.renderCapsules();
        this.updateEditorMeta();
        this.refreshLibrarySelection();
    }

    /* ------------------------------------------------------------------ */
    /* Library tag CRUD (small wrappers)                                   */
    /* ------------------------------------------------------------------ */

    async deleteLibraryTag(tagId) {
        const tag = this.tags.find((item) => item.id === tagId);
        if (!tag) return;
        const confirmed = await confirmDialog({
            title: '删除标签',
            message: `从标签库删除「${tag.zh || tag.en}」（${tag.en}）？覆盖该 Tag 的编辑区内容不会被自动删除。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deleteTag(tagId);
        this.librarySelection.delete(tagId);
        await this.reloadLibrary({ quiet: true });
        toast('标签已删除。', 'success');
    }

    async deleteSelectedLibraryTags() {
        if (!this.uiState().editMode) {
            toast('批量删除只作用于标签库。先打开「编辑模式」，勾选要删除的 Tag。', 'warning');
            return;
        }
        if (!this.librarySelection.size) {
            toast('还没有勾选任何标签。', 'info');
            return;
        }
        const confirmed = await confirmDialog({
            title: '批量删除标签',
            message: `会从标签库删除 ${this.librarySelection.size} 个标签。编辑区里已使用的标签不受影响。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        const ids = [...this.librarySelection];
        await deleteTags(ids);
        this.librarySelection.clear();
        await this.reloadLibrary({ quiet: true });
        toast(`已删除 ${ids.length} 个标签。`, 'success');
    }

    async shareSelectedOrFilteredTags() {
        let source = this.librarySelection.size
            ? this.tags.filter((tag) => this.librarySelection.has(tag.id))
            : this.filteredTags();
        if (!source.length) {
            toast('当前没有可分享的标签。', 'info');
            return;
        }
        const text = source.map((tag) => tag.en).join(', ');
        const hint = `共 ${source.length} 个标签；${this.librarySelection.size ? '来自批量勾选' : `来自当前筛选（${this.categoryId === 'all' ? '全部分类' : '当前分类'}）`}`;
        const modal = this.openAppDialog({
            title: '批量分享 Tag',
            subtitle: `${hint}。可复制英文提示词，或下载成 txt。`,
            wide: true,
            body: `<div class="cps-share-box"><textarea class="cps-input cps-code-editor cps-share-text" readonly></textarea></div>`,
        });
        const textarea = modal.body.querySelector('.cps-share-text');
        textarea.value = text;
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const downloadButton = document.createElement('button');
        downloadButton.type = 'button';
        downloadButton.className = 'cps-btn cps-btn-ghost';
        downloadButton.innerHTML = '<i class="fa-solid fa-download"></i>下载 txt';
        downloadButton.addEventListener('click', () => {
            downloadBlob(`ComfyPromptStudio_tags_${Date.now()}.txt`, new Blob([text], { type: 'text/plain;charset=utf-8' }));
        });
        const copyButton = document.createElement('button');
        copyButton.type = 'button';
        copyButton.className = 'cps-btn cps-btn-primary';
        copyButton.innerHTML = '<i class="fa-solid fa-copy"></i>复制到剪贴板';
        copyButton.addEventListener('click', async () => {
            const ok = await copyText(text);
            toast(ok ? '已复制英文标签列表。' : '复制失败，请手动选择文本。', ok ? 'success' : 'error');
        });
        const closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'cps-btn cps-btn-ghost';
        closeButton.textContent = '关闭';
        closeButton.addEventListener('click', () => modal.close());
        actions.append(downloadButton, copyButton, closeButton);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    /* ------------------------------------------------------------------ */
    /* Profile management                                                  */
    /* ------------------------------------------------------------------ */

    async switchProfile(profileId) {
        if (!profileId || profileId === this.currentProfile()?.id) return true;
        if (this.workflowDirty) {
            const confirmed = await confirmDialog({
                title: '工作流未保存',
                message: '切换配置档案会丢失当前工作流 JSON 的未保存修改。继续切换？',
                confirmText: '丢弃并切换',
                danger: true,
            });
            if (!confirmed) return false;
            this.workflowDirty = false;
        }
        const profile = setActiveProfile(profileId);
        this.clearProfileDirty();
        this.ensureClient({ silent: true });
        this.renderSettings({ preserveScroll: true });
        this.updateHostIndicators();
        this.updateFixedTriggerBadge();
        toast(`已切换到「${profile.name}」。`, 'success');
        return true;
    }

    async newProfileFlow() {
        const name = await promptDialog({
            title: '新建配置档案',
            label: '档案名',
            value: `配置档案 ${Object.keys(getProfiles()).length + 1}`,
            confirmText: '新建并切换',
        });
        if (!name) return;
        const profile = createProfile(name, { sourceProfileId: this.currentProfile()?.id || '', activate: true });
        this.workflowDirty = false;
        this.clearProfileDirty();
        this.renderSettings();
        this.updateHostIndicators();
        toast(`已新建并切换到「${profile.name}」。`, 'success');
    }

    async duplicateProfileFlow() {
        const profile = this.currentProfile();
        if (!profile) return;
        const name = await promptDialog({
            title: '复制配置档案',
            label: '副本名称',
            value: `${profile.name} 副本`,
            confirmText: '复制并切换',
        });
        if (!name) return;
        const copy = duplicateProfile(profile.id, name);
        this.workflowDirty = false;
        this.clearProfileDirty();
        this.renderSettings();
        this.updateHostIndicators();
        toast(`已复制为「${copy.name}」。`, 'success');
    }

    async renameProfileFlow() {
        const profile = this.currentProfile();
        if (!profile) return;
        const name = await promptDialog({ title: '重命名配置档案', label: '新名称', value: profile.name });
        if (!name) return;
        renameProfile(profile.id, name);
        this.renderSettings({ preserveScroll: true });
        this.updateHostIndicators();
        toast('配置档案已重命名。', 'success');
    }

    async deleteProfileFlow() {
        const profile = this.currentProfile();
        if (!profile) return;
        if (Object.keys(getProfiles()).length <= 1) {
            toast('至少要保留一个配置档案。', 'warning');
            return;
        }
        const confirmed = await confirmDialog({
            title: '删除配置档案',
            message: `删除「${profile.name}」？只会删除这个档案及其参数绑定，不会删除工作流、固定词预设或 LoRA 文件。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        deleteProfile(profile.id);
        this.workflowDirty = false;
        this.renderSettings();
        this.updateHostIndicators();
        toast('配置档案已删除。', 'success');
    }

    async exportProfileFile() {
        const profile = this.currentProfile();
        if (!profile) return;
        const data = exportProfileBundle(profile.id);
        downloadJson(`ComfyPromptStudio_profile_${fileSafeName(profile.name)}_${new Date().toISOString().slice(0, 10)}.json`, data);
        toast(`已导出配置档案「${profile.name}」。`, 'success');
    }

    async importProfileFile() {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        const text = await file.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (error) {
            this.reportError(new Error(`JSON 解析失败：${error.message}`), '导入配置档案失败');
            return;
        }
        if (this.workflowDirty) {
            const confirmed = await confirmDialog({
                title: '工作流未保存',
                message: '导入配置档案并切换会丢失当前工作流 JSON 的未保存修改。继续？',
                confirmText: '继续导入',
                danger: true,
            });
            if (!confirmed) return;
            this.workflowDirty = false;
        }
        const profile = importProfileBundle(data, { activate: true });
        this.renderSettings();
        this.updateHostIndicators();
        toast(`已导入配置档案「${profile.name}」。`, 'success');
    }

    /* ------------------------------------------------------------------ */
    /* API profiles (saved global AI configurations)                       */
    /* ------------------------------------------------------------------ */

    async saveApiProfileFlow() {
        const profile = saveActiveApiProfile();
        this.renderSettings({ preserveScroll: true });
        toast(`已保存 API 配置「${profile.name}」。`, 'success');
    }

    async saveApiProfileAsFlow() {
        const current = getActiveApiProfile();
        const name = await promptDialog({
            title: '另存为 API 配置',
            label: '新配置名称',
            value: `${current?.name || 'API 配置'} 副本`,
            placeholder: '例如：Gemini 主接口 / 本地 Ollama',
            confirmText: '另存并切换',
        });
        if (!name) return;
        saveActiveApiProfile();
        const profile = createApiProfile(name, { sourceId: current?.id || '', activate: true });
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        this.renderSettings({ preserveScroll: true });
        toast(`已另存为「${profile.name}」并切换生效。`, 'success');
    }

    async renameApiProfileFlow() {
        const profile = getActiveApiProfile();
        if (!profile) return;
        const name = await promptDialog({
            title: '重命名 API 配置',
            label: '配置名称',
            value: profile.name,
            placeholder: '输入新的配置名称',
            confirmText: '保存名称',
        });
        if (!name) return;
        const updated = renameApiProfile(profile.id, name);
        this.renderSettings({ preserveScroll: true });
        toast(`API 配置已重命名为「${updated.name}」。`, 'success');
    }

    async deleteApiProfileFlow() {
        const profile = getActiveApiProfile();
        if (!profile) return;
        if (Object.keys(getApiProfiles()).length <= 1) {
            toast('至少要保留一个 API 配置。', 'warning');
            return;
        }
        const confirmed = await confirmDialog({
            title: '删除 API 配置',
            message: `删除「${profile.name}」？该配置里的服务地址、Key、模型缓存与参数都会一并删除。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        deleteApiProfile(profile.id);
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        this.renderSettings({ preserveScroll: true });
        toast('API 配置已删除。', 'success');
    }

    async exportApiProfileFile(all = false) {
        if (!all) saveActiveApiProfile();
        const data = exportApiProfileBundle({ all });
        const active = getActiveApiProfile();
        const date = new Date().toISOString().slice(0, 10);
        const fileName = all
            ? `ComfyPromptStudio_api-profiles_all_${date}.json`
            : `ComfyPromptStudio_api-profile_${fileSafeName(active?.name || 'api')}_${date}.json`;
        downloadJson(fileName, data);
        toast(
            all
                ? `已导出全部 ${data.profiles.length} 个 API 配置（含明文 Key，请妥善保管）。`
                : `已导出 API 配置「${active?.name || ''}」（含明文 Key，请妥善保管）。`,
            'success',
        );
    }

    async importApiProfileFile() {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        const text = await file.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (error) {
            this.reportError(new Error(`JSON 解析失败：${error.message}`), '导入 API 配置文件失败');
            return;
        }
        const result = importApiProfileBundle(data, { activate: true });
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        this.renderSettings({ preserveScroll: true });
        toast(`已导入 API 配置「${result.active.name}」并切换生效。`, 'success');
    }

    /* ------------------------------------------------------------------ */
    /* Fixed presets                                                       */
    /* ------------------------------------------------------------------ */

    async newFixedPresetFlow() {
        const name = await promptDialog({
            title: '新建固定提示词预设',
            label: '预设名称',
            value: `固定词预设 ${Object.keys(getFixedPresets()).length + 1}`,
            confirmText: '新建并绑定',
        });
        if (!name) return;
        createFixedPreset(name, { sourceId: this.currentFixed()?.id || '', assignToActive: true });
        this.renderSettings({ preserveScroll: true });
        this.updateFixedTriggerBadge();
        toast('已新建固定词预设。', 'success');
    }

    async saveFixedPresetFlow() {
        const fixed = this.currentFixed();
        if (!fixed) return;
        const saved = saveFixedPreset(fixed.id, {
            pre: fixed.pre,
            post: fixed.post,
            negative: fixed.negative,
            triggers: fixed.triggers,
        });
        this.updateFixedTriggerBadge();
        toast(`固定词预设「${saved.name}」已保存。`, 'success');
    }

    async renameFixedPresetFlow() {
        const fixed = this.currentFixed();
        if (!fixed) return;
        const name = await promptDialog({ title: '重命名固定词预设', label: '新名称', value: fixed.name });
        if (!name) return;
        saveFixedPreset(fixed.id, { name });
        this.renderSettings({ preserveScroll: true });
        toast('固定词预设已重命名。', 'success');
    }

    async deleteFixedPresetFlow() {
        const fixed = this.currentFixed();
        if (!fixed) return;
        if (Object.keys(getFixedPresets()).length <= 1) {
            toast('至少要保留一个固定词预设。', 'warning');
            return;
        }
        const confirmed = await confirmDialog({
            title: '删除固定词预设',
            message: `删除「${fixed.name}」及其全部触发器？不会删除工作流或历史图片。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        deleteFixedPreset(fixed.id);
        this.renderSettings();
        this.updateFixedTriggerBadge();
        toast('固定词预设已删除。', 'success');
    }

    /* ------------------------------------------------------------------ */
    /* LoRA / workflow / connection                                        */
    /* ------------------------------------------------------------------ */

    async addLoraFromInput() {
        const input = this.root?.querySelector('#cps-lora-search');
        const name = String(input?.value || '').trim();
        if (!name) {
            toast('先在输入框里选择或填写一个 LoRA 文件名。', 'info');
            return;
        }
        const lora = addLora({ name, enabled: true, strengthModel: 1, strengthClip: 1, trigger: '' });
        if (input) input.value = '';
        this.renderSettings({ preserveScroll: true });
        toast(`已添加 LoRA「${lora.name}」。`, 'success');
    }

    async saveWorkflowFlow() {
        const workflow = this.currentWorkflow();
        if (!workflow) {
            toast('当前档案还没有绑定工作流。先新建或导入一个工作流预设。', 'warning');
            return;
        }
        const textarea = this.root?.querySelector('#cps-workflow-json');
        const text = textarea?.value || '';
        const validation = validateWorkflowJson(text);
        if (!validation.ok) {
            this.updateWorkflowValidationUI(text);
            toast(validation.error, 'error', { title: '工作流 JSON 未保存' });
            return;
        }
        saveWorkflow(workflow.id, null, validation.workflow);
        this.workflowDirty = false;
        this.renderSettings({ preserveScroll: true });
        toast(`工作流「${workflow.name}」已保存。`, 'success');
    }

    async newWorkflowFlow() {
        toast('工作台不内置示例工作流。请在 ComfyUI 用「导出 (API)」生成 JSON，然后点「导入 API JSON」。', 'info');
        return this.importWorkflowFile();
    }

    async switchWorkflow(workflowId) {
        const profile = this.currentProfile();
        if (!profile) return false;
        if (!workflowId || workflowId === profile.workflowId) return true;
        if (this.workflowDirty) {
            const confirmed = await confirmDialog({
                title: '工作流未保存',
                message: '切换工作流会丢失当前 JSON 的未保存修改。继续切换？',
                confirmText: '丢弃并切换',
                danger: true,
            });
            if (!confirmed) return false;
            this.workflowDirty = false;
        }
        profile.workflowId = workflowId;
        saveSettingsSoon();
        this.renderSettings({ preserveScroll: true });
        return true;
    }

    async renameWorkflowFlow() {
        const workflow = this.currentWorkflow();
        if (!workflow) return;
        const name = await promptDialog({ title: '重命名工作流', label: '新名称', value: workflow.name });
        if (!name) return;
        saveWorkflow(workflow.id, name, null);
        this.renderSettings({ preserveScroll: true });
        toast('工作流已重命名。', 'success');
    }

    async deleteWorkflowFlow() {
        const workflow = this.currentWorkflow();
        if (!workflow) return;
        const confirmed = await confirmDialog({
            title: '删除工作流预设',
            message: `删除「${workflow.name}」？使用它的档案会自动改绑到列表中的第一个工作流。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        this.workflowDirty = false;
        deleteWorkflow(workflow.id);
        this.renderSettings();
        toast('工作流已删除。', 'success');
    }

    async importWorkflowFile() {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        const text = await file.text();
        let data;
        try {
            data = JSON.parse(text);
        } catch (error) {
            this.reportError(new Error(`JSON 解析失败：${error.message}`), '导入工作流失败');
            return;
        }
        const validation = validateWorkflowJson(data);
        if (!validation.ok) {
            toast(validation.error, 'error', { title: '不是可用的 API Format' });
            return;
        }
        const defaultName = file.name.replace(/\.json$/i, '') || '导入工作流';
        const name = await promptDialog({ title: '导入工作流', label: '预设名称', value: defaultName });
        if (!name) return;
        const preset = importWorkflow(name, validation.workflow, { assignToActive: true });
        this.workflowDirty = false;
        this.renderSettings();
        toast(`已导入工作流「${preset.name}」并绑定到当前档案。`, 'success');
    }

    async formatWorkflowFlow() {
        const textarea = this.root?.querySelector('#cps-workflow-json');
        if (!textarea) return;
        const validation = validateWorkflowJson(textarea.value);
        if (!validation.ok) {
            toast(validation.error, 'error', { title: 'JSON 无法格式化' });
            return;
        }
        textarea.value = JSON.stringify(validation.workflow, null, 2);
        this.workflowDirty = true;
        this.updateWorkflowValidationUI(textarea.value);
        toast('已格式化 JSON（还未保存）。', 'info');
    }

    async refreshConnection() {
        const urlInput = this.root?.querySelector('#cps-api-url');
        const url = String(urlInput?.value || getSettings().connection.apiUrl || '').trim();
        updateConnection({ apiUrl: url });
        this.connectionError = '';
        this.updateConnectionStatusUI();
        return this.withBusy('连接 ComfyUI', async () => {
            const client = this.ensureClient();
            if (!client) throw new ComfyUiError('请先填写有效的 ComfyUI API 地址。', { code: 'config' });
            try {
                const capabilities = await client.refreshCapabilities();
                cacheCapabilities(client.apiUrl, capabilities);
                const profile = this.currentProfile();
                if (profile) {
                    if (!profile.gen.model) {
                        const firstCheckpoint = capabilities.checkpoints?.[0];
                        const firstUnet = capabilities.unets?.[0];
                        profile.gen.model = firstCheckpoint ? `Checkpoint: ${firstCheckpoint}` : firstUnet ? `UNet: ${firstUnet}` : '';
                    }
                    if (!profile.gen.sampler && capabilities.samplers?.[0]) profile.gen.sampler = capabilities.samplers[0];
                    if (!profile.gen.scheduler && capabilities.schedulers?.[0]) profile.gen.scheduler = capabilities.schedulers[0];
                    saveSettingsSoon();
                }
                this.connectionError = '';
                this.updateConnectionStatusUI();
                this.renderSettings({ preserveScroll: true });
                toast(`连接成功：${capabilities.nodeCount} 个节点，${capabilities.models.length} 个模型，${capabilities.samplers.length} 个采样器。`, 'success', {
                    hint: '模型下拉框现已填充，可以继续设置参数。',
                });
            } catch (error) {
                this.connectionError = formatComfyError(error);
                this.updateConnectionStatusUI();
                const hint = error instanceof ComfyUiError ? error.hint : '';
                toast(error.message || '连接失败', 'error', {
                    title: '连接 ComfyUI 失败',
                    hint: hint || '请检查地址、ComfyUI 是否启动，以及是否加了 --enable-cors-header "*"。',
                });
                throw error;
            }
        });
    }

    /* ------------------------------------------------------------------ */
    /* Random rules / random tags                                          */
    /* ------------------------------------------------------------------ */

    nsfwCategoryIds(categories = this.categories, tagCounts = this.categoryTagCounts()) {
        const ids = new Set();
        for (const category of categories || []) {
            if (!category?.id) continue;
            if (isNsfwCategory(category, Number(tagCounts.get(category.id)) || 0)) ids.add(category.id);
        }
        return ids;
    }

    toggleRandomMode() {
        const rules = normalizeRandomRules(deepClone(getRandomRules()));
        const active = getActiveTemplate(rules);
        const nextMode = active.mode === 'append' ? 'replace' : 'append';
        active.mode = nextMode;
        rules.mode = nextMode;
        saveRandomRules(rules);
        this.updateEditorToolbarState();
        toast(`随机写入模式：${nextMode === 'append' ? '追加到编辑区' : '替换编辑区'}`, 'info');
    }

    addRandomTags() {
        if (!this.tags.length) {
            toast('标签库为空，先导入或添加标签。', 'warning');
            return;
        }
        const tagCounts = this.categoryTagCounts();
        let prepared = prepareRandomRules(getRandomRules(), this.categories, tagCounts);
        let rules = prepared.rules;
        if (prepared.changed) {
            try {
                rules = saveRandomRules(rules);
            } catch (error) {
                console.warn('[CPS] random rules auto-save failed', error);
            }
        }
        const active = getActiveTemplate(rules);
        let categories = (active?.categories || []).filter((entry) => entry && entry.categoryId && (Number(entry.count) > 0 || entry.must));
        const mandatory = active?.mandatory ?? rules.mandatory ?? '';
        const exclude = active?.exclude ?? rules.exclude ?? '';
        const mode = active?.mode === 'append' || rules.mode === 'append' ? 'append' : 'replace';
        const nsfwIds = this.nsfwCategoryIds(this.categories, tagCounts);
        let usedFallback = false;
        if (!categories.length && !splitRuleTerms(mandatory).length) {
            // Empty-rule safety net: never fail silently — run a smart
            // "日常人像" pick against the current library and tell the user.
            usedFallback = true;
            categories = buildSmartCategories('daily', this.categories, tagCounts, { allowNsfw: rules.allowNsfw });
        }
        const pick = (categoryRules, avoidTags) => randomPickTags(this.tags, {
            categories: categoryRules,
            mandatory,
            exclude,
            allowNsfw: rules.allowNsfw,
        }, {
            avoidTags,
            nsfwCategoryIds: nsfwIds,
        });
        const avoidTags = mode === 'append' ? this.editorTags.map((tag) => tag.text) : [];
        let result = pick(categories, avoidTags);
        if (!result.picked.length && usedFallback) {
            const fallbackCategories = this.categories
                .filter((category) => {
                    const count = Number(tagCounts.get(category.id)) || 0;
                    const semantic = classifyCategory(category, count);
                    return count > 0 && semantic !== 'bulk' && semantic !== 'nsfw';
                })
                .slice(0, 6)
                .map((category) => ({ categoryId: category.id, count: 1, must: false }));
            if (fallbackCategories.length) result = pick(fallbackCategories, avoidTags);
        }
        if (!result.picked.length) {
            const hint = usedFallback
                ? '已尝试按「日常人像」智能匹配，但当前分类里没有可抽取的标签。'
                : '检查各分类的抽取数量，或确认分类里已有标签。';
            toast('随机规则没有抽到标签。', 'warning', { hint });
            return;
        }
        let added = 0;
        if (mode === 'replace') {
            this.editorTags = result.picked.map((tag) => createTag(cleanTagText(tag.en), 1));
            this.editorText = serializeTags(this.editorTags);
            const textarea = this.root?.querySelector('#cps-editor-text');
            if (textarea) textarea.value = this.editorText;
            this.saveDraftDebounced(this.editorText);
            this.renderCapsules();
            this.updateEditorMeta();
            this.refreshLibrarySelection();
            added = result.picked.length;
        } else {
            added = this.addTagsToEditor(result.picked.map((tag) => tag.en));
        }
        const hints = [];
        if (usedFallback) hints.push('未配置有效抽取数量，已按「日常人像」智能匹配抽取；可在「随机规则」中微调模板。');
        if (result.unresolvedMandatory.length) hints.push(`未找到必选标签：${result.unresolvedMandatory.join('、')}`);
        const message = mode === 'replace'
            ? `已替换编辑区：${added} 个随机标签。`
            : `随机加入 ${added} 个标签。`;
        toast(message, 'success', { hint: hints.join(' ') });
    }

    openRandomRulesDialog() {
        const categories = [...this.categories];
        const tagCounts = this.categoryTagCounts();
        const prepared = prepareRandomRules(getRandomRules(), categories, tagCounts);
        let state = deepClone(prepared.rules);
        if (prepared.changed) {
            try {
                state = deepClone(saveRandomRules(state));
            } catch (error) {
                console.warn('[CPS] random rules auto-save failed', error);
            }
        }
        const nsfwIds = this.nsfwCategoryIds(categories, tagCounts);
        const semanticOf = (category) => classifyCategory(category, Number(tagCounts.get(category.id)) || 0);
        const activeTemplate = () => state.templates.find((tpl) => tpl.id === state.activeTemplateId) || state.templates[0];
        let dirty = false;

        const modal = this.openAppDialog({
            title: '随机 Tag 规则',
            subtitle: '按当前分类自动语义匹配；内置模板可改，也能新建/另存/重命名/删除自定义模板。',
            wide: true,
            body: `
                <div class="cps-rr" id="cps-rr-root">
                    <div id="cps-rr-top"></div>
                    <div class="cps-random-rule-list" id="cps-rr-grid"></div>
                    <div class="cps-settings-grid cps-settings-grid-2 cps-rr-fields">
                        <label class="cps-field">
                            <span>必选标签（精确中英文名，逗号/换行分隔）</span>
                            <textarea class="cps-input cps-textarea-sm" id="cps-random-mandatory"></textarea>
                        </label>
                        <div class="cps-field">
                            <div class="cps-rr-field-head">
                                <span>排除词（命中中文或英文时跳过）</span>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="fill-exclude">填入常用防雷词</button>
                            </div>
                            <textarea class="cps-input cps-textarea-sm" id="cps-random-exclude"></textarea>
                        </div>
                    </div>
                    <p class="cps-note" id="cps-rr-note">「替换编辑区」会用抽到的标签覆盖当前编辑区（默认推荐）；「追加到编辑区」会跳过已有标签追加。所有分类数量为 0 且无必选标签时，点击「随机 Tag」会自动按「日常人像」智能匹配兜底。关闭「允许 NSFW」时敏感分类数量归 0；超大词库默认屏蔽。</p>
                </div>`,
        });

        const topEl = modal.body.querySelector('#cps-rr-top');
        const gridEl = modal.body.querySelector('#cps-rr-grid');
        const mandatoryEl = () => modal.body.querySelector('#cps-random-mandatory');
        const excludeEl = () => modal.body.querySelector('#cps-random-exclude');
        const summaryEl = () => modal.body.querySelector('#cps-rr-summary');

        const updateSummary = () => {
            const active = activeTemplate();
            const el = summaryEl();
            if (!active || !el) return;
            const existingIds = new Set(categories.map((category) => category.id));
            let total = 0;
            let enabled = 0;
            for (const entry of active.categories || []) {
                if (!existingIds.has(entry.categoryId)) continue;
                if (nsfwIds.has(entry.categoryId) && !state.allowNsfw) continue;
                const count = Number(entry.count) || 0;
                const must = Boolean(entry.must);
                if (count <= 0 && !must) continue;
                enabled += 1;
                total += must ? Math.max(1, count) : count;
            }
            total += splitRuleTerms(active.mandatory || '').length;
            el.textContent = `预计每次抽取：${total} 个标签（已启用 ${enabled} 个分类）`;
        };

        const renderTop = () => {
            const active = activeTemplate();
            if (!active) return;
            topEl.innerHTML = `
                <div class="cps-rr-template-row">
                    <label class="cps-rr-template-pick">
                        <span>模板</span>
                        <select id="cps-rr-template-select" class="cps-input cps-select">
                            ${state.templates.map((tpl) => `<option value="${htmlValue(tpl.id)}" ${selectedValue(tpl.id, state.activeTemplateId)}>${htmlValue(tpl.name)}${tpl.builtin ? '（内置）' : '（自定义）'}</option>`).join('')}
                        </select>
                    </label>
                    <div class="cps-rr-template-chips">
                        ${state.templates.map((tpl) => `<button type="button" class="cps-rr-chip ${tpl.id === state.activeTemplateId ? 'is-active' : ''}" data-rr-template="${htmlValue(tpl.id)}">${htmlValue(tpl.name)}</button>`).join('')}
                    </div>
                </div>
                <div class="cps-rr-template-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="new">+ 新建模板</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="save">保存修改</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="save-as">另存为新模板</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="rename">重命名</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="delete" ${active.builtin ? 'disabled title="内置模板不能删除，可恢复智能默认"' : ''}>删除</button>
                    ${active.builtin ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="restore">恢复智能默认</button>' : ''}
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="smart-fill">按当前分类智能填充</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="zero">全部清零</button>
                </div>
                <div class="cps-rr-mode-row">
                    <div class="cps-segmented cps-rr-mode" role="group" aria-label="随机写入模式">
                        <button type="button" class="${active.mode === 'append' ? '' : 'is-active'}" data-rr-mode="replace">替换编辑区（推荐）</button>
                        <button type="button" class="${active.mode === 'append' ? 'is-active' : ''}" data-rr-mode="append">追加到编辑区</button>
                    </div>
                    <label class="cps-switch cps-rr-nsfw" title="开启后自动给识别到的 NSFW 分类分配 1~2 个标签；关闭时归 0">
                        <input type="checkbox" id="cps-rr-allow-nsfw" ${checkbox(state.allowNsfw)}>
                        <span class="cps-switch-track"></span>
                        <span class="cps-rr-nsfw-label">允许 NSFW</span>
                    </label>
                    <span class="cps-rr-summary" id="cps-rr-summary"></span>
                </div>`;
        };

        const renderGrid = () => {
            const active = activeTemplate();
            if (!active) return;
            const ruleMap = new Map((active.categories || []).map((entry) => [entry.categoryId, entry]));
            const rows = categories.map((category, index) => {
                const semantic = semanticOf(category);
                const entry = ruleMap.get(category.id) || { count: 0, must: false };
                const isNsfw = semantic === 'nsfw';
                const blocked = isNsfw && !state.allowNsfw;
                const count = blocked ? 0 : (Number(entry.count) || 0);
                const must = blocked ? false : Boolean(entry.must);
                const enabled = count > 0 || must;
                const bulk = semantic === 'bulk';
                const group = bulk ? 2 : (enabled ? 0 : 1);
                return { category, index, semantic, count, must, enabled, bulk, blocked, isNsfw, group };
            });
            rows.sort((a, b) => a.group - b.group || a.index - b.index);
            gridEl.innerHTML = rows.map(({ category, semantic, count, must, enabled, bulk, blocked, isNsfw }) => {
                const tagCount = Number(tagCounts.get(category.id)) || 0;
                const semanticLabel = SEMANTIC_LABELS[semantic] || SEMANTIC_LABELS.other;
                return `
                    <div class="cps-random-rule-row ${enabled ? 'is-enabled' : ''} ${bulk ? 'is-bulk' : ''} ${isNsfw ? 'is-nsfw' : ''}" data-category="${htmlValue(category.id)}" data-semantic="${htmlValue(semantic)}">
                        <div class="cps-rr-cat-main">
                            <b>${htmlValue(category.name)}</b>
                            <span class="cps-meta">${tagCount} 个标签</span>
                            <span class="cps-rr-tag cps-rr-tag-${htmlValue(semantic)}">${htmlValue(semanticLabel)}</span>
                            ${bulk ? '<span class="cps-rr-bulk-note">超大词库默认屏蔽</span>' : ''}
                            ${blocked ? '<span class="cps-rr-bulk-note">NSFW 未开启，已归 0</span>' : ''}
                        </div>
                        <div class="cps-rr-cat-controls">
                            <label class="cps-inline-field"><span>抽取</span><input class="cps-input cps-input-xs" type="number" min="0" max="20" step="1" value="${count}" data-random-count ${blocked ? 'disabled' : ''}></label>
                            <label class="cps-check"><input type="checkbox" data-random-must ${checkbox(must)} ${blocked ? 'disabled' : ''}><span>必选（至少 1 个）</span></label>
                        </div>
                    </div>`;
            }).join('');
            if (!rows.length) {
                gridEl.innerHTML = '<div class="cps-inline-empty"><i class="fa-solid fa-tags"></i>当前标签库还没有分类，先导入或添加标签后再配置随机规则。</div>';
            }
        };

        const renderFields = () => {
            const active = activeTemplate();
            if (!active) return;
            const mandatory = mandatoryEl();
            const exclude = excludeEl();
            if (mandatory && mandatory.value !== active.mandatory) mandatory.value = active.mandatory || '';
            if (exclude && exclude.value !== active.exclude) exclude.value = active.exclude || '';
        };

        const refresh = () => {
            renderTop();
            renderGrid();
            renderFields();
            updateSummary();
        };

        const persistState = ({ toastMessage = '' } = {}) => {
            const saved = saveRandomRules(deepClone(state));
            state = deepClone(saved);
            dirty = false;
            this.updateEditorToolbarState();
            if (toastMessage) toast(toastMessage, 'success');
        };

        const saveCurrent = ({ close = false } = {}) => {
            const active = activeTemplate();
            if (dirty && active?.builtin) active.customized = true;
            const message = close ? '随机 Tag 规则已保存。' : `模板「${active?.name || ''}」已保存。`;
            persistState({});
            if (close) {
                modal.close();
                toast(message, 'success');
            } else {
                refresh();
                toast(message, 'success');
            }
        };

        const switchTemplate = (id) => {
            if (!state.templates.some((tpl) => tpl.id === id)) return;
            state.activeTemplateId = id;
            state.mode = activeTemplate().mode;
            refresh();
        };

        const setAllowNsfw = (checked) => {
            state.allowNsfw = Boolean(checked);
            for (const tpl of state.templates) {
                if (!state.allowNsfw) {
                    tpl.categories = stripNsfwFromTemplate(tpl, categories, tagCounts).categories;
                } else if (tpl.builtin && !tpl.customized) {
                    tpl.categories = buildSmartCategories(tpl.semantic, categories, tagCounts, { allowNsfw: true });
                }
            }
            if (state.allowNsfw) {
                const active = activeTemplate();
                if (active) {
                    const hasNsfw = (active.categories || []).some((entry) => nsfwIds.has(entry.categoryId) && Number(entry.count) > 0);
                    if (!hasNsfw) {
                        active.categories = assignNsfwToTemplate(active, categories, tagCounts).categories;
                        if (active.builtin) active.customized = true;
                    }
                }
            }
            dirty = true;
            renderGrid();
            updateSummary();
        };

        const uniqueTemplateName = (base, excludeId = '') => {
            const clean = String(base || '').trim() || '未命名模板';
            const taken = new Set(state.templates.filter((tpl) => tpl.id !== excludeId).map((tpl) => tpl.name));
            if (!taken.has(clean)) return clean;
            let index = 2;
            while (taken.has(`${clean} ${index}`)) index += 1;
            return `${clean} ${index}`;
        };

        const handleRuleAction = async (action) => {
            const active = activeTemplate();
            if (!active) return;
            if (action === 'save') {
                saveCurrent({ close: false });
                return;
            }
            if (action === 'new') {
                const name = await promptDialog({ title: '新建随机模板', label: '模板名称', value: '新模板' });
                if (!name || !String(name).trim()) return;
                const tpl = createBlankTemplate(String(name), state.templates);
                state.templates.push(tpl);
                state.activeTemplateId = tpl.id;
                state.mode = tpl.mode;
                dirty = true;
                persistState({ toastMessage: `已新建模板：${tpl.name}` });
                refresh();
                return;
            }
            if (action === 'save-as') {
                const name = await promptDialog({ title: '另存为新模板', label: '模板名称', value: `${active.name} 副本` });
                if (!name || !String(name).trim()) return;
                const tpl = createTemplateCopy(active, String(name), state.templates);
                state.templates.push(tpl);
                state.activeTemplateId = tpl.id;
                state.mode = tpl.mode;
                dirty = true;
                persistState({ toastMessage: `已另存为模板：${tpl.name}` });
                refresh();
                return;
            }
            if (action === 'rename') {
                const name = await promptDialog({ title: '重命名模板', label: '新名称', value: active.name });
                if (!name || !String(name).trim()) return;
                active.name = uniqueTemplateName(name, active.id);
                dirty = true;
                persistState({ toastMessage: `模板已重命名为：${active.name}` });
                refresh();
                return;
            }
            if (action === 'delete') {
                if (active.builtin) {
                    toast('内置模板不能删除，只能「恢复智能默认」。', 'info');
                    return;
                }
                const confirmed = await confirmDialog({
                    title: '删除随机模板',
                    message: `确定删除模板「${active.name}」？此操作不会影响标签库。`,
                    confirmText: '删除',
                    danger: true,
                });
                if (!confirmed) return;
                state.templates = state.templates.filter((tpl) => tpl.id !== active.id);
                state.activeTemplateId = 'builtin_daily';
                state.mode = activeTemplate().mode;
                dirty = true;
                persistState({ toastMessage: `已删除模板：${active.name}` });
                refresh();
                return;
            }
            if (action === 'restore') {
                if (!active.builtin) return;
                active.categories = buildSmartCategories(active.semantic, categories, tagCounts, { allowNsfw: state.allowNsfw });
                active.customized = false;
                dirty = true;
                persistState({ toastMessage: `已恢复「${active.name}」的智能默认规则。` });
                refresh();
                return;
            }
            if (action === 'smart-fill') {
                const semantic = active.semantic || inferSemanticFromName(active.name);
                active.categories = buildSmartCategories(semantic, categories, tagCounts, { allowNsfw: state.allowNsfw });
                dirty = true;
                renderGrid();
                updateSummary();
                toast('已按当前分类智能填充，点击「保存修改」生效。', 'info');
                return;
            }
            if (action === 'zero') {
                clearTemplateCategories(active);
                if (active.builtin) active.customized = true;
                dirty = true;
                renderGrid();
                updateSummary();
                toast('已清零当前模板的分类数量，点击「保存修改」生效。', 'info');
                return;
            }
            if (action === 'fill-exclude') {
                const next = fillCommonExcludeWords(active.exclude);
                active.exclude = next;
                const el = excludeEl();
                if (el) el.value = next;
                if (active.builtin) active.customized = true;
                dirty = true;
                toast('已填入常用防雷词（自动去重）。', 'info');
            }
        };

        modal.body.addEventListener('input', (event) => {
            const target = event.target;
            const active = activeTemplate();
            if (!active) return;
            if (target.matches?.('[data-random-count]')) {
                const row = target.closest('.cps-random-rule-row');
                const categoryId = row?.dataset.category;
                if (!categoryId) return;
                setTemplateCategory(active, categoryId, { count: target.value });
                if (active.builtin) active.customized = true;
                dirty = true;
                row.classList.toggle('is-enabled', (Number(target.value) || 0) > 0 || Boolean(row.querySelector('[data-random-must]')?.checked));
                updateSummary();
                return;
            }
            if (target.id === 'cps-random-mandatory') {
                active.mandatory = target.value;
                if (active.builtin) active.customized = true;
                dirty = true;
                updateSummary();
                return;
            }
            if (target.id === 'cps-random-exclude') {
                active.exclude = target.value;
                if (active.builtin) active.customized = true;
                dirty = true;
            }
        });

        modal.body.addEventListener('change', (event) => {
            const target = event.target;
            const active = activeTemplate();
            if (!active) return;
            if (target.matches?.('[data-random-must]')) {
                const row = target.closest('.cps-random-rule-row');
                const categoryId = row?.dataset.category;
                if (!categoryId) return;
                setTemplateCategory(active, categoryId, { must: target.checked });
                if (active.builtin) active.customized = true;
                dirty = true;
                row.classList.toggle('is-enabled', target.checked || (Number(row.querySelector('[data-random-count]')?.value) || 0) > 0);
                updateSummary();
                return;
            }
            if (target.id === 'cps-rr-template-select') {
                switchTemplate(target.value);
                return;
            }
            if (target.id === 'cps-rr-allow-nsfw') {
                setAllowNsfw(target.checked);
            }
        });

        modal.body.addEventListener('click', (event) => {
            const modeBtn = event.target.closest('[data-rr-mode]');
            if (modeBtn) {
                const active = activeTemplate();
                if (!active) return;
                active.mode = modeBtn.dataset.rrMode === 'append' ? 'append' : 'replace';
                if (active.builtin) active.customized = true;
                state.mode = active.mode;
                dirty = true;
                modal.body.querySelectorAll('[data-rr-mode]').forEach((button) => {
                    button.classList.toggle('is-active', button.dataset.rrMode === active.mode);
                });
                updateSummary();
                return;
            }
            const chip = event.target.closest('[data-rr-template]');
            if (chip) {
                switchTemplate(chip.dataset.rrTemplate);
                return;
            }
            const actionEl = event.target.closest('[data-rr-action]');
            if (!actionEl || actionEl.disabled) return;
            void handleRuleAction(actionEl.dataset.rrAction).catch((error) => this.reportError(error, '随机规则操作失败'));
        });

        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = '保存规则';
        save.addEventListener('click', () => saveCurrent({ close: true }));
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
        refresh();
    }

    /* ------------------------------------------------------------------ */
    /* Prompt autocomplete (in-memory tag index)                           */
    /* ------------------------------------------------------------------ */

    isAutocompleteTarget(el) {
        if (!el || el.tagName !== 'TEXTAREA') return false;
        if (el.id === 'cps-editor-text') return true;
        return el.matches?.('#cps-fixed-pre, #cps-fixed-post, #cps-fixed-negative, .cps-fixed-textarea[data-bind^="fixed."]');
    }

    scheduleAutocomplete(target, delay = 80) {
        if (!this.isAutocompleteTarget(target)) return;
        const ac = this.ac;
        if (ac.timer) {
            clearTimeout(ac.timer);
            ac.timer = null;
        }
        if (!this.uiState().autoMatch) {
            this.closeAutocomplete();
            return;
        }
        ac.timer = setTimeout(() => {
            ac.timer = null;
            this.updateAutocomplete(target);
        }, Math.max(0, Number(delay) || 0));
    }

    closeAutocomplete() {
        const ac = this.ac;
        if (!ac) return;
        if (ac.timer) {
            clearTimeout(ac.timer);
            ac.timer = null;
        }
        ac.open = false;
        ac.items = [];
        ac.index = 0;
        ac.target = null;
        ac.context = null;
        if (ac.el) {
            ac.el.hidden = true;
            const list = ac.el.querySelector('.cps-ac-list');
            if (list) list.innerHTML = '';
        }
    }

    ensureAutocompletePopup() {
        if (this.ac.el && this.ac.el.isConnected) return this.ac.el;
        if (!this.root) return null;
        const el = document.createElement('div');
        el.className = 'cps-ac-popup';
        el.id = 'cps-ac-popup';
        el.hidden = true;
        el.setAttribute('role', 'listbox');
        el.setAttribute('aria-label', '标签自动匹配');
        el.innerHTML = `
            <button type="button" class="cps-ac-close" data-ac-close title="关闭联想（Esc）" aria-label="关闭联想">×</button>
            <div class="cps-ac-list" role="presentation"></div>`;
        el.addEventListener('mousedown', (event) => {
            if (event.target.closest('.cps-ac-row, .cps-ac-close')) event.preventDefault();
        });
        el.addEventListener('click', (event) => {
            if (event.target.closest('[data-ac-close]')) {
                this.closeAutocomplete();
                return;
            }
            const row = event.target.closest('.cps-ac-row');
            if (!row) return;
            const index = Number(row.dataset.acIndex);
            if (Number.isInteger(index)) this.commitAutocomplete(index);
        });
        el.addEventListener('mouseover', (event) => {
            const row = event.target.closest('.cps-ac-row');
            if (!row) return;
            const index = Number(row.dataset.acIndex);
            if (Number.isInteger(index) && index !== this.ac.index) this.setAutocompleteIndex(index, { scroll: false });
        });
        // Portal to document.body so the popup is never clipped or buried by a
        // stacking context inside the host or the workbench shell.
        document.body.appendChild(el);
        this.ac.el = el;
        return el;
    }

    handleAutocompleteKeyDown(event) {
        const ac = this.ac;
        if (!ac.open || !ac.target || !ac.items.length) return false;
        if (event.target !== ac.target) return false;
        if (event.isComposing || ac.composing) return false;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.moveAutocomplete(1);
            return true;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            this.moveAutocomplete(-1);
            return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            this.commitAutocomplete(ac.index);
            return true;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.closeAutocomplete();
            return true;
        }
        return false;
    }

    moveAutocomplete(delta) {
        const ac = this.ac;
        if (!ac.open || !ac.items.length) return;
        const next = (ac.index + delta + ac.items.length) % ac.items.length;
        this.setAutocompleteIndex(next, { scroll: true });
    }

    setAutocompleteIndex(index, { scroll = true } = {}) {
        const ac = this.ac;
        if (!ac.open || !ac.items.length) return;
        const clamped = Math.max(0, Math.min(ac.items.length - 1, Number(index) || 0));
        ac.index = clamped;
        const list = ac.el?.querySelector('.cps-ac-list');
        if (!list) return;
        for (const row of list.querySelectorAll('.cps-ac-row')) {
            const active = Number(row.dataset.acIndex) === clamped;
            row.classList.toggle('is-active', active);
            row.setAttribute('aria-selected', active ? 'true' : 'false');
            if (active && scroll) row.scrollIntoView({ block: 'nearest' });
        }
    }

    updateAutocomplete(target) {
        if (!this.root || !this.isAutocompleteTarget(target) || !target.isConnected) {
            this.closeAutocomplete();
            return;
        }
        if (!this.uiState().autoMatch || this.ac.composing || document.activeElement !== target) {
            this.closeAutocomplete();
            return;
        }
        const text = target.value || '';
        const caret = typeof target.selectionStart === 'number' ? target.selectionStart : text.length;
        const info = analyzeCompletion(text, caret);
        if (!info.active) {
            this.closeAutocomplete();
            return;
        }
        const items = searchTags(this.tagIndex, info.query, { limit: 40 });
        if (!items.length) {
            this.closeAutocomplete();
            return;
        }
        this.ac.open = true;
        this.ac.target = target;
        this.ac.items = items;
        this.ac.index = 0;
        this.ac.context = info;
        this.renderAutocomplete();
    }

    renderAutocomplete() {
        const ac = this.ac;
        const el = this.ensureAutocompletePopup();
        if (!el) return;
        el.hidden = false;
        const list = el.querySelector('.cps-ac-list');
        list.innerHTML = ac.items.map((item, index) => `
            <div class="cps-ac-row ${index === ac.index ? 'is-active' : ''}" role="option" aria-selected="${index === ac.index ? 'true' : 'false'}" data-ac-index="${index}">
                <span class="cps-ac-en">${htmlValue(item.en)}</span>
                <span class="cps-ac-zh">${htmlValue(item.zh || '')}</span>
            </div>`).join('');
        this.positionAutocomplete();
    }

    measureCaretPosition(textarea, caret) {
        const style = window.getComputedStyle(textarea);
        const mirror = document.createElement('div');
        mirror.style.position = 'fixed';
        mirror.style.left = '0';
        mirror.style.top = '0';
        mirror.style.visibility = 'hidden';
        mirror.style.pointerEvents = 'none';
        mirror.style.zIndex = '-1';
        mirror.style.width = `${textarea.clientWidth}px`;
        mirror.style.boxSizing = 'border-box';
        mirror.style.border = '0';
        mirror.style.paddingTop = style.paddingTop;
        mirror.style.paddingRight = style.paddingRight;
        mirror.style.paddingBottom = style.paddingBottom;
        mirror.style.paddingLeft = style.paddingLeft;
        mirror.style.fontFamily = style.fontFamily;
        mirror.style.fontSize = style.fontSize;
        mirror.style.fontWeight = style.fontWeight;
        mirror.style.fontStyle = style.fontStyle;
        mirror.style.lineHeight = style.lineHeight;
        mirror.style.letterSpacing = style.letterSpacing;
        mirror.style.textTransform = style.textTransform;
        mirror.style.whiteSpace = 'pre-wrap';
        mirror.style.overflowWrap = 'break-word';
        mirror.style.wordBreak = 'break-word';
        mirror.style.tabSize = style.tabSize;
        const value = String(textarea.value || '');
        const pos = Math.max(0, Math.min(value.length, Number(caret) || 0));
        mirror.textContent = value.slice(0, pos);
        const marker = document.createElement('span');
        marker.textContent = '\u200b';
        mirror.appendChild(marker);
        document.body.appendChild(mirror);
        const rect = textarea.getBoundingClientRect();
        const lineHeight = parseFloat(style.lineHeight) || Math.round((parseFloat(style.fontSize) || 14) * 1.4);
        const borderLeft = parseFloat(style.borderLeftWidth) || 0;
        const borderTop = parseFloat(style.borderTopWidth) || 0;
        const left = rect.left + borderLeft + marker.offsetLeft - textarea.scrollLeft;
        const lineTop = rect.top + borderTop + marker.offsetTop - textarea.scrollTop;
        mirror.remove();
        return { left, lineTop, lineHeight, top: lineTop + lineHeight + 4 };
    }

    positionAutocomplete() {
        const ac = this.ac;
        const el = ac.el;
        const target = ac.target;
        if (!el || !target) return;
        const caret = typeof target.selectionStart === 'number' ? target.selectionStart : (target.value || '').length;
        const pos = this.measureCaretPosition(target, caret);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.max(220, Math.min(420, vw - 16));
        el.style.width = `${width}px`;
        el.style.maxHeight = `${Math.max(140, Math.min(320, vh - 24))}px`;
        const height = Math.min(el.scrollHeight || 240, Math.max(140, Math.min(320, vh - 24)));
        let left = pos.left;
        if (left + width > vw - 8) left = vw - width - 8;
        if (left < 8) left = 8;
        let top = pos.top;
        if (top + height > vh - 8) {
            const above = pos.lineTop - height - 6;
            top = above >= 8 ? above : Math.max(8, vh - height - 8);
        }
        if (top < 8) top = 8;
        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
    }

    commitAutocomplete(index) {
        const ac = this.ac;
        const entry = ac.items[index];
        const target = ac.target;
        if (!entry || !target || !target.isConnected) {
            this.closeAutocomplete();
            return;
        }
        const caret = typeof target.selectionStart === 'number' ? target.selectionStart : (target.value || '').length;
        const result = applyCompletion(target.value, caret, entry);
        this.closeAutocomplete();
        if (!result.changed) return;
        target.value = result.text;
        try {
            target.setSelectionRange(result.caret, result.caret);
        } catch {
            // ignore selection errors on detached/hidden inputs
        }
        target.focus();
        if (target.id === 'cps-editor-text') {
            this.refreshCapsulesDebounced.cancel();
            this.editorText = result.text;
            this.editorTags = parsePrompt(result.text);
            this.updateEditorMeta();
            this.renderCapsules();
            this.refreshLibrarySelection();
            this.saveDraftDebounced.cancel();
            saveDraftText(result.text);
        } else if (target.matches?.('[data-bind]')) {
            this.applyDataBinding(target);
        }
    }

    /* ------------------------------------------------------------------ */
    /* Translation                                                         */
    /* ------------------------------------------------------------------ */

    async translateEditorTags() {
        const cjkTags = this.editorTags.filter((tag) => !tag.isLora && isCjk(tag.text));
        if (!cjkTags.length) {
            toast('编辑区没有中文标签需要翻译。', 'info');
            return;
        }
        const config = getTranslationSettings();
        const translationsResult = await this.withBusy('翻译编辑区标签', () => {
            return translateTagList(cjkTags.map((tag) => tag.text), config, this.aiHooks());
        });
        let cjkIndex = 0;
        let translatedCount = 0;
        const nextTags = [];
        for (const tag of this.editorTags) {
            if (tag.isLora || !isCjk(tag.text)) {
                nextTags.push(tag);
                continue;
            }
            const translated = String(translationsResult.translations[cjkIndex] || '').trim();
            cjkIndex += 1;
            if (!translated) {
                nextTags.push(tag);
                continue;
            }
            const replacements = parsePrompt(translated);
            if (!replacements.length) {
                nextTags.push(tag);
                continue;
            }
            for (const replacement of replacements) {
                replacement.weight = tag.weight;
                replacement.lastWeight = tag.lastWeight;
                replacement.enabled = tag.weight > 0;
                nextTags.push(replacement);
            }
            translatedCount += 1;
        }
        this.editorTags = nextTags;
        this.syncEditorFromTags();
        toast(`已翻译 ${translatedCount} 个中文标签。`, translatedCount ? 'success' : 'warning', {
            hint: translationsResult.warnings.join(' '),
        });
    }

    async translateQuick() {
        const input = this.root?.querySelector('#cps-quick-zh');
        const text = String(input?.value || '').trim();
        if (!text) {
            input?.focus();
            toast('先在输入框里写一个中文词。', 'info');
            return;
        }
        const config = getTranslationSettings();
        const result = await this.withBusy('翻译中文标签', () => translateTextToTags(text, config, this.aiHooks()));
        const added = this.addTagsToEditor(result.tags);
        if (input) input.value = '';
        if (added) {
            toast(`已译入 ${added} 个英文标签：${result.tags.join(', ')}`, 'success');
        } else {
            toast('翻译成功，但这些标签已经在编辑区里。', 'info', { hint: result.tags.join(', ') });
        }
        input?.focus();
    }

    async translateFixedField(kind) {
        const fixed = this.currentFixed();
        if (!fixed || !['pre', 'post', 'negative'].includes(kind)) return;
        const value = String(fixed[kind] || '');
        if (!value.trim()) {
            toast('这个固定词框是空的。', 'info');
            return;
        }
        if (!isCjk(value)) {
            toast('这个固定词框里没有中文内容，不需要翻译。', 'info');
            return;
        }
        const config = getTranslationSettings();
        const result = await this.withBusy('翻译固定提示词', () => translateTextToTags(value, config, this.aiHooks()));
        fixed[kind] = result.tags.join(', ');
        saveSettingsSoon();
        saveFixedPreset(fixed.id, { [kind]: fixed[kind] });
        const textarea = this.root?.querySelector(`#cps-fixed-${kind}`);
        if (textarea) textarea.value = fixed[kind];
        toast('固定提示词已翻译并写入。', 'success');
    }

    async testTranslation() {
        if (this.aiTestingTranslation) return;
        this.aiTestingTranslation = true;
        this.updateAiTestButtons();
        try {
            const config = getTranslationSettings();
            const result = await this.withBusy('测试翻译接口', () => translateTextToTags('一个女孩在雨中', config, this.aiHooks()));
            toast(`翻译测试成功：${result.tags.join(', ')}`, 'success');
        } finally {
            this.aiTestingTranslation = false;
            this.updateAiTestButtons();
        }
    }

    /* ------------------------------------------------------------------ */
    /* Trigger editor                                                      */
    /* ------------------------------------------------------------------ */

    openTriggerEditor() {
        const fixed = this.currentFixed();
        if (!fixed) return;
        const rules = deepClone(fixed.triggers?.rules || []);
        let editingId = '';
        const loraOptions = [
            ...(getCapabilities().loras || []),
            ...(this.currentProfile()?.loras || []).map((lora) => lora.name),
            ...rules.map((rule) => rule.loraName).filter(Boolean),
        ];
        const uniqueLoras = Array.from(new Set(loraOptions));
        this.ruleLoraOptions = uniqueLoras;
        const modal = this.openAppDialog({
            title: '编写提示词触发器',
            subtitle: '规则只在生成时求值；不会修改聊天内容，也不会自动改写你正在编辑的提示词。',
            wide: true,
            body: `
                <div class="cps-trigger-editor">
                    <div class="cps-trigger-form">
                        <div class="cps-settings-grid cps-settings-grid-2">
                            <div class="cps-field">
                                <label>规则名</label>
                                <input id="cps-rule-name" class="cps-input" type="text" placeholder="例如：雨天氛围">
                            </div>
                            <div class="cps-field">
                                <label>启用</label>
                                <label class="cps-check"><input id="cps-rule-enabled" type="checkbox" checked><span>这条规则生效</span></label>
                            </div>
                            <div class="cps-field">
                                <label>匹配来源</label>
                                <select id="cps-rule-source" class="cps-input cps-select">
                                    <option value="chat_latest">当前酒馆最新聊天记录</option>
                                    <option value="editor">当前编辑区提示词</option>
                                    <option value="character">当前角色/群聊名</option>
                                </select>
                            </div>
                            <div class="cps-field">
                                <label>匹配模式</label>
                                <select id="cps-rule-mode" class="cps-input cps-select">
                                    <option value="contains">关键词包含（用 | 分隔多个词）</option>
                                    <option value="regex">正则表达式</option>
                                </select>
                            </div>
                            <div class="cps-field cps-field-grow">
                                <label>匹配内容</label>
                                <input id="cps-rule-pattern" class="cps-input" type="text" placeholder="rain|雨 / 正则表达式">
                                <span class="cps-help">包含模式不区分大小写；多个关键词用 | 分隔。正则请写合法表达式，可直接写 /pattern/i。</span>
                            </div>
                            <div class="cps-field">
                                <label>触发动作</label>
                                <select id="cps-rule-action" class="cps-input cps-select">
                                    <option value="append_pre">追加到前置正面词</option>
                                    <option value="append_post">追加到后置正面词</option>
                                    <option value="append_negative">追加到负面词</option>
                                    <option value="replace">替换编辑区指定词</option>
                                    <option value="enable_lora">自动启用指定 LoRA</option>
                                </select>
                            </div>
                        </div>
                        <div class="cps-field">
                            <label id="cps-rule-value-label">追加/替换文本</label>
                            <textarea id="cps-rule-value" class="cps-input cps-textarea-sm" placeholder="要追加或替换成的内容；替换动作会把匹配内容换成这里的文本"></textarea>
                        </div>
                        <div class="cps-field" id="cps-rule-lora-field">
                            <label>目标 LoRA（仅自动启用时使用）</label>
                            ${comboControlHtml({ inputId: 'cps-rule-lora', placeholder: 'LoRA 文件名', list: 'rule-loras' })}
                        </div>
                        <div class="cps-form-actions cps-form-actions-left">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" id="cps-rule-save-row">添加规则</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" id="cps-rule-clear-form">清空表单</button>
                            <span class="cps-meta" id="cps-rule-edit-hint">当前为新增模式</span>
                        </div>
                    </div>
                    <div class="cps-trigger-list-head"><b>已有规则</b><span class="cps-meta" id="cps-rule-list-count"></span></div>
                    <div class="cps-trigger-rule-list" id="cps-rule-list"></div>
                </div>`,
        });

        const form = {
            name: modal.body.querySelector('#cps-rule-name'),
            enabled: modal.body.querySelector('#cps-rule-enabled'),
            source: modal.body.querySelector('#cps-rule-source'),
            mode: modal.body.querySelector('#cps-rule-mode'),
            pattern: modal.body.querySelector('#cps-rule-pattern'),
            action: modal.body.querySelector('#cps-rule-action'),
            value: modal.body.querySelector('#cps-rule-value'),
            lora: modal.body.querySelector('#cps-rule-lora'),
            hint: modal.body.querySelector('#cps-rule-edit-hint'),
            saveRow: modal.body.querySelector('#cps-rule-save-row'),
            clearRow: modal.body.querySelector('#cps-rule-clear-form'),
            list: modal.body.querySelector('#cps-rule-list'),
            count: modal.body.querySelector('#cps-rule-list-count'),
        };
        const actionLabels = {
            append_pre: '追加前置',
            append_post: '追加后置',
            append_negative: '追加负面',
            replace: '替换词',
            enable_lora: '启用 LoRA',
        };
        const sourceLabels = {
            chat_latest: '最新聊天',
            editor: '编辑区',
            character: '角色名',
        };

        const resetForm = () => {
            editingId = '';
            form.name.value = '';
            form.enabled.checked = true;
            form.source.value = 'chat_latest';
            form.mode.value = 'contains';
            form.pattern.value = '';
            form.action.value = 'append_post';
            form.value.value = '';
            form.lora.value = '';
            form.hint.textContent = '当前为新增模式';
            form.saveRow.textContent = '添加规则';
        };
        const fillForm = (rule) => {
            editingId = rule.id;
            form.name.value = rule.name || '';
            form.enabled.checked = rule.enabled !== false;
            form.source.value = rule.source || 'chat_latest';
            form.mode.value = rule.mode || 'contains';
            form.pattern.value = rule.pattern || '';
            form.action.value = rule.action || 'append_post';
            form.value.value = rule.value || '';
            form.lora.value = rule.loraName || '';
            form.hint.textContent = `正在编辑：${rule.name || '未命名规则'}`;
            form.saveRow.textContent = '更新选中规则';
        };
        const readForm = () => {
            const rule = {
                id: editingId || makeId('rule'),
                name: String(form.name.value || '').trim(),
                enabled: Boolean(form.enabled.checked),
                source: form.source.value,
                mode: form.mode.value,
                pattern: String(form.pattern.value || '').trim(),
                action: form.action.value,
                value: String(form.value.value || '').trim(),
                loraName: String(form.lora.value || '').trim(),
            };
            if (!rule.name) throw new Error('规则名不能为空。');
            if (!rule.pattern) throw new Error('匹配内容不能为空。');
            if (rule.mode === 'regex') {
                try {
                    new RegExp(rule.pattern, 'i');
                } catch (error) {
                    throw new Error(`正则表达式无效：${error.message}`);
                }
            }
            if (rule.action === 'replace' && !rule.value) throw new Error('替换动作需要填写替换文本。');
            if (rule.action === 'enable_lora' && !rule.loraName) throw new Error('自动启用 LoRA 需要填写目标 LoRA。');
            if (!['append_pre', 'append_post', 'append_negative', 'replace', 'enable_lora'].includes(rule.action)) {
                throw new Error('触发动作不受支持。');
            }
            return rule;
        };
        const renderList = () => {
            form.count.textContent = `${rules.length} 条`;
            if (!rules.length) {
                form.list.innerHTML = `<div class="cps-inline-empty"><i class="fa-solid fa-list-check"></i>还没有规则。先在上方添加一条。</div>`;
                return;
            }
            form.list.innerHTML = rules.map((rule) => `
                <article class="cps-trigger-rule ${rule.enabled === false ? 'is-disabled' : ''}" data-rule-id="${htmlValue(rule.id)}">
                    <label class="cps-switch" title="启用/停用">
                        <input type="checkbox" data-rule-toggle ${checkbox(rule.enabled !== false)}>
                        <span class="cps-switch-track"></span>
                    </label>
                    <div class="cps-trigger-rule-copy">
                        <b>${htmlValue(rule.name)}</b>
                        <span class="cps-meta">${htmlValue(sourceLabels[rule.source] || rule.source)} · ${rule.mode === 'regex' ? '正则' : '包含'} · ${htmlValue(actionLabels[rule.action] || rule.action)}</span>
                        <span class="cps-trigger-rule-pattern">${htmlValue(rule.pattern)}${rule.value ? ` → ${htmlValue(rule.value)}` : ''}${rule.loraName ? ` → ${htmlValue(rule.loraName)}` : ''}</span>
                    </div>
                    <div class="cps-inline-actions">
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-rule-edit title="编辑"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-rule-delete title="删除"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </article>`).join('');
        };
        form.list.addEventListener('click', (event) => {
            const row = event.target.closest('[data-rule-id]');
            if (!row) return;
            const rule = rules.find((item) => item.id === row.dataset.ruleId);
            if (!rule) return;
            if (event.target.closest('[data-rule-edit]')) {
                fillForm(rule);
                modal.body.querySelector('#cps-rule-name')?.focus();
            } else if (event.target.closest('[data-rule-delete]')) {
                const index = rules.findIndex((item) => item.id === rule.id);
                if (index >= 0) rules.splice(index, 1);
                if (editingId === rule.id) resetForm();
                renderList();
            }
        });
        form.list.addEventListener('change', (event) => {
            const toggle = event.target.closest('[data-rule-toggle]');
            const row = event.target.closest('[data-rule-id]');
            if (!toggle || !row) return;
            const rule = rules.find((item) => item.id === row.dataset.ruleId);
            if (rule) {
                rule.enabled = Boolean(toggle.checked);
                renderList();
            }
        });
        form.saveRow.addEventListener('click', () => {
            try {
                const rule = readForm();
                const existing = rules.findIndex((item) => item.id === editingId);
                if (existing >= 0) rules[existing] = rule;
                else rules.push(rule);
                renderList();
                resetForm();
            } catch (error) {
                toast(error.message, 'error', { title: '触发器规则未添加' });
            }
        });
        form.clearRow.addEventListener('click', resetForm);
        const updateActionHints = () => {
            const action = form.action.value;
            const label = modal.body.querySelector('#cps-rule-value-label');
            if (label) {
                label.textContent = action === 'replace'
                    ? '替换为（编辑区里命中的内容会换成这段文本）'
                    : action === 'enable_lora'
                        ? '备注文本（可选，自动启用 LoRA 时不拼入提示词）'
                        : '追加文本';
            }
        };
        form.action.addEventListener('change', updateActionHints);
        updateActionHints();
        renderList();

        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.innerHTML = '<i class="fa-solid fa-floppy-disk"></i>保存全部规则';
        save.addEventListener('click', () => {
            for (const rule of rules) {
                if (rule.mode === 'regex') {
                    try {
                        new RegExp(rule.pattern, 'i');
                    } catch (error) {
                        toast(`规则「${rule.name}」正则无效：${error.message}`, 'error');
                        return;
                    }
                }
            }
            const triggers = { ...(fixed.triggers || {}), rules };
            saveFixedPreset(fixed.id, { triggers });
            this.updateFixedTriggerBadge();
            modal.close();
            toast(`触发器已保存，共 ${rules.length} 条规则。`, 'success');
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    /* ------------------------------------------------------------------ */
    /* Tag picker / import / edit                                          */
    /* ------------------------------------------------------------------ */

    openTagPicker({ title = '从标签库插入', subtitle = '选中后插入到目标文本框末尾。', onConfirm = null } = {}) {
        if (!this.tags.length) {
            toast('标签库为空，无法插入。', 'warning');
            return;
        }
        const selected = new Set();
        let query = '';
        let category = 'all';
        const modal = this.openAppDialog({
            title,
            subtitle,
            wide: true,
            body: `
                <div class="cps-library-searchbar">
                    <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass"></i><input id="cps-picker-search" class="cps-input" type="search" placeholder="搜索中文/英文 Tag"></div>
                    <select id="cps-picker-category" class="cps-input cps-select cps-select-sm">
                        <option value="all">全部分类</option>
                        ${this.categories.map((item) => `<option value="${htmlValue(item.id)}">${htmlValue(item.name)}</option>`).join('')}
                    </select>
                    <span class="cps-meta" id="cps-picker-count"></span>
                </div>
                <div class="cps-tag-grid cps-tags-md cps-picker-grid" id="cps-picker-grid"></div>`,
        });
        const grid = modal.body.querySelector('#cps-picker-grid');
        const count = modal.body.querySelector('#cps-picker-count');
        const search = modal.body.querySelector('#cps-picker-search');
        const categorySelect = modal.body.querySelector('#cps-picker-category');
        const render = () => {
            const filtered = this.sortedTags().filter((tag) => {
                if (category !== 'all' && tag.categoryId !== category) return false;
                return tagMatchesQuery(tag, query);
            }).slice(0, 260);
            count.textContent = `${filtered.length} 个结果 · 已选 ${selected.size}`;
            if (!filtered.length) {
                grid.innerHTML = `<div class="cps-grid-empty"><b>没有匹配的标签</b><span>换个关键词或分类试试。</span></div>`;
                return;
            }
            grid.innerHTML = filtered.map((tag) => `
                <button type="button" class="cps-picker-tag ${selected.has(tag.id) ? 'is-selected' : ''}" data-picker-id="${htmlValue(tag.id)}">
                    <span class="cps-tag-en">${htmlValue(tag.en)}</span>
                    ${tag.zh ? `<span class="cps-tag-zh">${htmlValue(tag.zh)}</span>` : ''}
                </button>`).join('');
            grid.querySelectorAll('[data-picker-id]').forEach((button) => {
                button.addEventListener('click', () => {
                    const tagId = button.dataset.pickerId;
                    if (selected.has(tagId)) selected.delete(tagId);
                    else selected.add(tagId);
                    render();
                });
            });
        };
        search.addEventListener('input', () => {
            query = search.value;
            render();
        });
        categorySelect.addEventListener('change', () => {
            category = categorySelect.value;
            render();
        });
        render();
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'cps-btn cps-btn-primary';
        confirm.textContent = '插入选中的 Tag';
        confirm.addEventListener('click', () => {
            const records = this.tags.filter((tag) => selected.has(tag.id));
            if (!records.length) {
                toast('还没有选中标签。', 'info');
                return;
            }
            onConfirm?.(records);
            modal.close();
        });
        actions.append(cancel, confirm);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async insertTagIntoFixedField(kind) {
        const fixed = this.currentFixed();
        if (!fixed || !['pre', 'post', 'negative'].includes(kind)) return;
        this.openTagPicker({
            title: '插入固定提示词',
            onConfirm: (records) => {
                const addition = records.map((tag) => tag.en).join(', ');
                const value = String(fixed[kind] || '').trim();
                fixed[kind] = value ? `${value}, ${addition}` : addition;
                saveSettingsSoon();
                saveFixedPreset(fixed.id, { [kind]: fixed[kind] });
                const textarea = this.root?.querySelector(`#cps-fixed-${kind}`);
                if (textarea) textarea.value = fixed[kind];
                toast(`已插入 ${records.length} 个标签到${kind === 'negative' ? '负面词' : '固定正面词'}。`, 'success');
            },
        });
    }

    async openTagEditDialog(tagId = '') {
        const existing = tagId ? this.tags.find((tag) => tag.id === tagId) : null;
        if (!this.categories.length) {
            toast('先添加一个分类，再管理标签。', 'warning');
            return;
        }
        const modal = this.openAppDialog({
            title: existing ? '编辑标签' : '添加标签',
            subtitle: existing ? '修改会同步到标签库，编辑区里已加入的旧文本不会自动变。' : '英文 Tag 是实际写入提示词的内容。',
            body: `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <label class="cps-field"><span>英文 Tag</span><input id="cps-tag-edit-en" class="cps-input" type="text" value="${htmlValue(existing?.en || '')}" placeholder="例如 long hair"></label>
                    <label class="cps-field"><span>中文释义</span><input id="cps-tag-edit-zh" class="cps-input" type="text" value="${htmlValue(existing?.zh || '')}" placeholder="例如 长发"></label>
                    <label class="cps-field"><span>分类</span><select id="cps-tag-edit-category" class="cps-input cps-select">${this.categories.map((category) => `<option value="${htmlValue(category.id)}" ${selectedValue(existing?.categoryId || this.categoryId, category.id)}>${htmlValue(category.name)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>示意图 URL（可选）</span><input id="cps-tag-edit-image" class="cps-input" type="url" value="${htmlValue(existing?.image || '')}" placeholder="https://... 或 data:image/..."></label>
                </div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '添加标签';
        save.addEventListener('click', async () => {
            const en = cleanTagText(modal.body.querySelector('#cps-tag-edit-en').value);
            const zh = cleanTagText(modal.body.querySelector('#cps-tag-edit-zh').value);
            const categoryId = modal.body.querySelector('#cps-tag-edit-category').value;
            const image = String(modal.body.querySelector('#cps-tag-edit-image').value || '').trim();
            if (!en) {
                toast('英文 Tag 不能为空。', 'error');
                return;
            }
            if (!this.categories.some((category) => category.id === categoryId)) {
                toast('请选择一个有效分类。', 'error');
                return;
            }
            const duplicate = this.tags.find((tag) => tag.id !== existing?.id && normalizeTagKey(tag.en) === normalizeTagKey(en));
            if (duplicate) {
                toast(`标签库里已经有「${duplicate.en}」。`, 'error');
                return;
            }
            await saveTag({
                id: existing?.id || makeId('tag'),
                categoryId,
                en,
                zh,
                ...(image ? { image } : {}),
            });
            await this.reloadLibrary({ quiet: true });
            modal.close();
            toast(existing ? '标签已更新。' : '标签已添加。', 'success');
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async openAddTagDialog() {
        if (!this.categories.length) {
            const createCategory = await confirmDialog({
                title: '还没有分类',
                message: '标签必须属于一个分类。现在去添加一个分类吗？',
                confirmText: '添加分类',
            });
            if (createCategory) await this.openCategoryCreateDialog();
            return;
        }
        const modal = this.openAppDialog({
            title: '添加 Tag',
            subtitle: '可以只加入编辑区，也可以同时保存到标签库。',
            body: `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <label class="cps-field"><span>英文 Tag</span><input id="cps-new-tag-en" class="cps-input" placeholder="例如 rainy night"></label>
                    <label class="cps-field"><span>中文释义</span><input id="cps-new-tag-zh" class="cps-input" placeholder="例如 雨夜"></label>
                    <label class="cps-field"><span>分类</span><select id="cps-new-tag-category" class="cps-input cps-select">${this.categories.map((category) => `<option value="${htmlValue(category.id)}">${htmlValue(category.name)}</option>`).join('')}</select></label>
                    <div class="cps-field cps-field-note">
                        <label class="cps-check"><input id="cps-new-tag-save-library" type="checkbox" checked><span>同时保存到标签库</span></label>
                        <label class="cps-check"><input id="cps-new-tag-add-editor" type="checkbox" checked><span>加入编辑区</span></label>
                    </div>
                </div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = '添加';
        save.addEventListener('click', async () => {
            const en = cleanTagText(modal.body.querySelector('#cps-new-tag-en').value);
            const zh = cleanTagText(modal.body.querySelector('#cps-new-tag-zh').value);
            const categoryId = modal.body.querySelector('#cps-new-tag-category').value;
            const saveLibrary = Boolean(modal.body.querySelector('#cps-new-tag-save-library').checked);
            const addEditor = Boolean(modal.body.querySelector('#cps-new-tag-add-editor').checked);
            if (!en) {
                toast('英文 Tag 不能为空。', 'error');
                return;
            }
            if (saveLibrary) {
                if (!this.categories.some((category) => category.id === categoryId)) {
                    toast('请选择一个有效分类。', 'error');
                    return;
                }
                const duplicate = this.tags.find((tag) => normalizeTagKey(tag.en) === normalizeTagKey(en));
                if (duplicate) {
                    toast(`标签库里已经有「${duplicate.en}」。`, 'error');
                    return;
                }
                await saveTag({ id: makeId('tag'), categoryId, en, zh });
                await this.reloadLibrary({ quiet: true });
            }
            if (addEditor) this.addTagsToEditor([en]);
            modal.close();
            toast(addEditor ? 'Tag 已加入编辑区。' : 'Tag 已保存。', 'success');
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async openBatchImportDialog() {
        if (!this.categories.length) {
            // Only a structural container is created; no default tags are
            // inserted. The user's own import immediately becomes its content.
            await saveCategory({ id: makeId('cat'), name: '导入标签', order: 10 });
            this.categories = await getCategories();
            this.renderLibrary();
            toast('已创建「导入标签」分类作为导入容器，可稍后重命名。', 'info');
        }
        let fileType = '';
        const modal = this.openAppDialog({
            title: '批量导入 Tag',
            subtitle: '支持“中文,english_tag”文本、CSV、JSON 数组、WeiLin 词库 JSON 与 .sql 词库（WeiLin / Danbooru）。大词库会分批写入并显示进度。',
            wide: true,
            body: `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-import-category">默认导入到分类 <span class="cps-meta">（词库自带分类时优先使用词库分类）</span></label>
                        <select id="cps-import-category" class="cps-input cps-select">${this.categories.map((category) => `<option value="${htmlValue(category.id)}">${htmlValue(category.name)}</option>`).join('')}</select>
                    </div>
                    <button type="button" class="cps-btn cps-btn-ghost" id="cps-import-file"><i class="fa-solid fa-folder-open"></i>选择 JSON / CSV / TXT / SQL</button>
                </div>
                <div class="cps-field">
                    <label for="cps-import-text">导入文本</label>
                    <textarea id="cps-import-text" class="cps-code-editor cps-import-textarea" spellcheck="false" placeholder="中文,english_tag&#10;长发,long hair&#10;微笑,smile&#10;&#10;也可以粘贴 JSON 数组 / WeiLin JSON、CSV，或 SQLite / MySQL 导出的 INSERT 语句（.sql 词库）。"></textarea>
                    <span class="cps-help" id="cps-import-file-hint">未选择文件。CSV 表头可用 zh,en,categoryId,image；.sql 会自动识别 tag_groups / tag_subgroups / tag_tags 与 danbooru_tag。</span>
                </div>
                <div class="cps-import-progress" id="cps-import-progress" hidden>
                    <div class="cps-import-progress-top"><span id="cps-import-progress-label">准备导入…</span><span class="cps-meta" id="cps-import-progress-count"></span></div>
                    <div class="cps-progress-track"><div class="cps-progress-fill" id="cps-import-progress-fill" style="width:0%"></div></div>
                </div>`,
        });
        const textarea = modal.body.querySelector('#cps-import-text');
        const hint = modal.body.querySelector('#cps-import-file-hint');
        const progressBox = modal.body.querySelector('#cps-import-progress');
        const progressLabel = modal.body.querySelector('#cps-import-progress-label');
        const progressCount = modal.body.querySelector('#cps-import-progress-count');
        const progressFill = modal.body.querySelector('#cps-import-progress-fill');
        const updateProgress = ({ label, percent, count }) => {
            progressBox.hidden = false;
            if (label !== undefined) progressLabel.textContent = label;
            if (count !== undefined) progressCount.textContent = count;
            if (percent !== undefined) progressFill.style.width = `${Math.max(0, Math.min(100, Number(percent) || 0)).toFixed(1)}%`;
        };
        modal.body.querySelector('#cps-import-file').addEventListener('click', async () => {
            const file = await pickFile({ accept: '.json,.csv,.txt,.sql,.ndjson,text/plain,application/json,text/csv,application/sql' });
            if (!file) return;
            fileType = file.name.split('.').pop().toLowerCase();
            const text = await file.text();
            textarea.value = text;
            const detected = detectImportFormat(text, fileType).toUpperCase();
            hint.textContent = `已选择 ${file.name}（${Math.max(1, Math.round(file.size / 1024))} KB）· 识别格式：${detected}。点「开始导入」解析。`;
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'cps-btn cps-btn-primary';
        run.innerHTML = '<i class="fa-solid fa-file-arrow-up"></i>开始导入';
        run.addEventListener('click', async () => {
            if (run.disabled) return;
            run.disabled = true;
            cancel.disabled = true;
            this.setBusy(true, '批量导入 Tag');
            try {
                const categoryId = modal.body.querySelector('#cps-import-category').value;
                updateProgress({ label: '正在解析导入内容…', percent: 3, count: '' });
                // Let the browser paint the progress box before heavy parsing.
                await new Promise((resolve) => setTimeout(resolve, 20));
                const result = await this.importTagsFromText(textarea.value, {
                    fileType,
                    defaultCategoryId: categoryId,
                    onProgress: (written, total) => {
                        const percent = total ? (written / total) * 100 : 100;
                        updateProgress({ label: '正在分批写入标签库…', percent, count: `${written} / ${total} 条` });
                    },
                });
                updateProgress({ label: '正在刷新标签库…', percent: 100, count: `${result.imported} 条` });
                await this.reloadLibrary({ quiet: true });
                modal.close();
                const parts = [`新增 ${result.imported} 条`, `跳过重复 ${result.duplicates} 条`, `创建分类 ${result.categoriesCreated} 个`];
                if (result.skippedInvalid) parts.push(`无效 ${result.skippedInvalid} 条`);
                toast(`导入完成：${parts.join('、')}。`, result.imported ? 'success' : 'warning', {
                    hint: result.format ? `识别格式：${result.format.toUpperCase()}` : '',
                });
            } catch (error) {
                progressBox.hidden = true;
                this.reportError(error, '批量导入失败');
            } finally {
                run.disabled = false;
                cancel.disabled = false;
                this.setBusy(false, '批量导入 Tag');
            }
        });
        actions.append(cancel, run);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    /**
     * Parses and imports tags from text / CSV / JSON / WeiLin JSON / SQL.
     * Deduplicates against the current library and within the payload, creates
     * missing categories by name, and writes to IndexedDB in chunks.
     *
     * @param {string} raw
     * @param {{fileType?: string, defaultCategoryId?: string, packId?: string, packName?: string,
     *          categoryOverride?: string, chunkSize?: number,
     *          onProgress?: (written: number, total: number) => void}} options
     */
    async importTagsFromText(raw, {
        fileType = '',
        defaultCategoryId = '',
        packId = '',
        packName = '',
        categoryOverride = '',
        chunkSize = 400,
        onProgress = null,
    } = {}) {
        const text = String(raw ?? '');
        if (!text.trim()) throw new Error('导入文本为空。');
        const parsed = parseImportText(text, { fileType });
        const format = parsed.format;
        const items = parsed.rows;
        if (!items.length) throw new Error('没有从内容里解析出任何标签。');
        const existingKeys = new Set(this.tags.map((tag) => normalizeTagKey(tag.en)));
        const categoryByName = new Map(this.categories.map((category) => [String(category.name || '').trim(), { ...category }]));
        const newCategories = [];
        let orderCursor = this.categories.reduce((max, category) => Math.max(max, Number(category.order) || 0), 0);
        const fallbackName = String(categoryOverride || packName || '导入标签').trim() || '导入标签';
        let fallbackCategoryId = defaultCategoryId && this.categories.some((category) => category.id === defaultCategoryId)
            ? defaultCategoryId
            : '';
        const ensureCategory = (rawName) => {
            let name = String(rawName || '').trim();
            if (!name) {
                if (fallbackCategoryId) return fallbackCategoryId;
                name = fallbackName;
            }
            const existing = categoryByName.get(name);
            if (existing) {
                if (!fallbackCategoryId && name === fallbackName) fallbackCategoryId = existing.id;
                return existing.id;
            }
            orderCursor += 10;
            const category = {
                id: makeId('cat'),
                name,
                order: orderCursor,
                ...(packId ? { packId, packName: packName || '' } : {}),
            };
            categoryByName.set(name, category);
            newCategories.push(category);
            if (!fallbackCategoryId && name === fallbackName) fallbackCategoryId = category.id;
            return category.id;
        };
        const tagsToSave = [];
        let duplicates = 0;
        let invalid = 0;
        for (const item of items) {
            let en = cleanTagText(item.en);
            let zh = cleanTagText(item.zh);
            // Legacy text/CSV behaviour: a lone Chinese cell is still treated as
            // the tag text and then rejected by the CJK check below.
            if (!en && zh && (format === 'txt' || format === 'csv')) {
                en = zh;
                zh = '';
            }
            if (!en || hasCjk(en)) {
                invalid += 1;
                continue;
            }
            const key = normalizeTagKey(en);
            if (!key) {
                invalid += 1;
                continue;
            }
            if (existingKeys.has(key)) {
                duplicates += 1;
                continue;
            }
            existingKeys.add(key);
            const categoryId = ensureCategory(item.categoryName);
            const tag = { id: makeId('tag'), categoryId, en, zh };
            if (item.subgroup) tag.subgroup = item.subgroup;
            if (item.image) tag.image = item.image;
            if (packId) {
                tag.packId = packId;
                if (packName) tag.packName = packName;
            }
            tagsToSave.push(tag);
        }
        if (!tagsToSave.length) {
            throw new Error(`没有可导入的新标签（跳过重复 ${duplicates} 条、无效 ${invalid} 条）。`);
        }
        if (newCategories.length) {
            await bulkPutChunked('categories', newCategories, { chunkSize: 200 });
        }
        await bulkPutChunked('tags', tagsToSave, { chunkSize, onProgress });
        return {
            format,
            imported: tagsToSave.length,
            duplicates,
            skippedInvalid: invalid,
            skipped: duplicates + invalid,
            categoriesCreated: newCategories.length,
            createdCategoryNames: newCategories.map((category) => category.name),
        };
    }

    parseCsvLine(line) {
        return parseCsvLine(line);
    }

    /* ------------------------------------------------------------------ */
    /* Wordbook packs ("词库包 / 可选下载")                                 */
    /* ------------------------------------------------------------------ */

    packTagCounts() {
        const counts = {};
        for (const tag of this.tags || []) {
            const id = String(tag?.packId || '').trim();
            if (id) counts[id] = (counts[id] || 0) + 1;
        }
        return counts;
    }

    async removeEmptyPackCategories(packId, remainingTags) {
        const used = new Set((remainingTags || []).map((tag) => tag.categoryId));
        const emptyIds = (this.categories || [])
            .filter((category) => category.packId === packId && !used.has(category.id))
            .map((category) => category.id);
        if (emptyIds.length) await deleteCategoriesByIds(emptyIds);
        return emptyIds.length;
    }

    async openPacksDialog() {
        const modal = this.openAppDialog({
            title: '词库包 / 可选下载',
            subtitle: '按需安装精选词库包；首次启动保持空库，只有点击「安装」才会写入当前浏览器的标签库。',
            wide: true,
            body: `<div class="cps-packs" id="cps-packs"><div class="cps-inline-empty"><i class="fa-solid fa-spinner fa-spin"></i>正在读取词库包清单…</div></div>`,
        });
        const root = modal.body.querySelector('#cps-packs');
        const state = {
            manifest: null,
            localPacks: [],
            remotePacks: [],
            liveRemotePacks: null,
            listSource: 'builtin',
            listMessage: '',
            error: '',
            busyPackId: '',
            progress: null,
            mirror: getPackSettings(),
        };
        try {
            state.manifest = await loadLocalManifest();
            state.localPacks = state.manifest.packs.filter((pack) => pack.source !== 'remote');
            state.remotePacks = state.manifest.packs.filter((pack) => pack.source === 'remote');
        } catch (error) {
            state.error = describePackError(error, state.mirror).message;
        }
        const mergedPacks = () => mergePackLists(state.localPacks, state.liveRemotePacks || state.remotePacks);

        const render = () => {
            if (!root.isConnected) return;
            const counts = this.packTagCounts();
            const packs = mergedPacks();
            const settings = state.mirror;
            const customDisabled = settings.mirror !== 'custom';
            const localCount = packs.filter((pack) => pack.source === 'local').length;
            const remoteCount = packs.filter((pack) => pack.source === 'remote').length;
            const statusText = state.error
                || state.listMessage
                || `当前显示 ${packs.length} 个词库包（本地 ${localCount} 个、远程 ${remoteCount} 个）。远程列表来源：${state.listSource === 'github' ? 'GitHub API（实时）' : '内置清单'}。`;
            root.innerHTML = `
                <div class="cps-packs-toolbar">
                    <label class="cps-inline-field"><span>下载源</span>
                        <select id="cps-pack-mirror" class="cps-input cps-select cps-select-sm" aria-label="词库包下载源">
                            ${MIRROR_MODES.map((mode) => `<option value="${mode.id}" ${selectedValue(settings.mirror, mode.id)}>${htmlValue(mode.label)}</option>`).join('')}
                        </select>
                    </label>
                    <input id="cps-pack-custom-prefix" class="cps-input cps-pack-prefix" type="url" placeholder="https://your-mirror.example/weilin" value="${htmlValue(settings.customPrefix)}" ${customDisabled ? 'disabled' : ''} aria-label="自定义镜像前缀">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-pack-action="save-mirror"><i class="fa-solid fa-floppy-disk"></i>保存镜像</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-pack-action="refresh-remote" ${this.packBusy ? 'disabled' : ''}><i class="fa-solid fa-cloud-arrow-down"></i>刷新云端列表</button>
                </div>
                <div class="cps-packs-status" id="cps-packs-status"><span class="cps-meta">${htmlValue(statusText)}</span></div>
                <div class="cps-packs-list">
                    ${packs.length ? packs.map((pack) => {
        const installed = counts[pack.id] || 0;
        const progress = state.progress && state.progress.packId === pack.id ? state.progress : null;
        return `
                        <article class="cps-pack-row ${installed ? 'is-installed' : ''} ${this.packBusy && state.busyPackId === pack.id ? 'is-busy' : ''}" data-pack-id="${htmlValue(pack.id)}">
                            <div class="cps-pack-main">
                                <div class="cps-pack-title">
                                    <b>${htmlValue(pack.name || pack.file)}</b>
                                    <span class="cps-pill ${pack.source === 'local' ? 'cps-pill-local' : 'cps-pill-remote'}">${pack.source === 'local' ? '本地' : '远程'}</span>
                                    <span class="cps-pill">${htmlValue(String(pack.format || 'sql').toUpperCase())}</span>
                                    <span class="cps-pack-state ${installed ? 'is-installed' : ''}">${installed ? `已安装 ${installed} 条` : '未安装'}</span>
                                </div>
                                <span class="cps-meta cps-pack-file">${htmlValue(packBasename(pack))}${pack.size ? ` · ${(Number(pack.size) / 1024).toFixed(1)} KB` : ''}${pack.group === 'danbooru' ? ' · 归入「Danbooru」分类' : ''}</span>
                                <p class="cps-pack-desc">${htmlValue(pack.description || '')}</p>
                                <div class="cps-import-progress" data-pack-progress ${progress ? '' : 'hidden'}>
                                    <div class="cps-import-progress-top"><span data-progress-label>${htmlValue(progress?.label || '')}</span><span class="cps-meta" data-progress-count>${htmlValue(progress?.count || '')}</span></div>
                                    <div class="cps-progress-track"><div class="cps-progress-fill" data-progress-fill style="width:${Number(progress?.percent || 0).toFixed(1)}%"></div></div>
                                </div>
                            </div>
                            <div class="cps-pack-actions">
                                <button type="button" class="cps-btn ${installed ? 'cps-btn-ghost' : 'cps-btn-primary'} cps-btn-sm" data-pack-action="install" data-pack-id="${htmlValue(pack.id)}" ${this.packBusy ? 'disabled' : ''}>
                                    <i class="fa-solid fa-${installed ? 'rotate-right' : 'download'}"></i>${installed ? '重新安装' : '安装'}
                                </button>
                                <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-pack-action="uninstall" data-pack-id="${htmlValue(pack.id)}" ${installed && !this.packBusy ? '' : 'disabled'}>
                                    <i class="fa-solid fa-trash-can"></i>卸载
                                </button>
                            </div>
                        </article>`;
    }).join('') : '<div class="cps-inline-empty"><i class="fa-solid fa-box-open"></i>清单里没有可用的词库包。</div>'}
                </div>`;
        };

        const refreshRemote = async () => {
            if (this.packBusy) return;
            this.packBusy = true;
            state.listMessage = '正在从 GitHub API 获取最新云端词库列表…';
            render();
            try {
                const remote = state.manifest?.remote || DEFAULT_REMOTE;
                const result = await fetchRemotePackList({ remote });
                state.liveRemotePacks = result.packs;
                state.listSource = 'github';
                state.error = '';
                state.listMessage = `已从 GitHub 获取 ${result.packs.length} 个云端词库文件（${formatDateTime(Date.now())}）；与本地 packs/ 同名的文件会优先读取本地。`;
                toast(`云端列表已刷新：${result.packs.length} 个词库文件。`, 'success');
            } catch (error) {
                const described = describePackError(error, state.mirror);
                state.liveRemotePacks = null;
                state.listSource = 'builtin';
                state.error = '';
                state.listMessage = `${described.message} 已回退到内置清单（${state.remotePacks.length} 个远程词库）。`;
                toast(described.message, 'warning', { title: '刷新云端列表失败', hint: described.hint || '已回退到内置清单。' });
            } finally {
                this.packBusy = false;
                render();
            }
        };

        root.addEventListener('click', async (event) => {
            const button = event.target.closest?.('[data-pack-action]');
            if (!button || button.disabled) return;
            const action = button.dataset.packAction;
            if (action === 'save-mirror') {
                const mirror = root.querySelector('#cps-pack-mirror')?.value || 'raw';
                const customPrefix = root.querySelector('#cps-pack-custom-prefix')?.value || '';
                state.mirror = savePackSettings({ mirror, customPrefix });
                state.listMessage = `下载源已保存：${MIRROR_MODES.find((mode) => mode.id === state.mirror.mirror)?.label || state.mirror.mirror}${state.mirror.mirror === 'custom' ? `（${state.mirror.customPrefix || '未填写前缀'}）` : ''}。`;
                render();
                toast('下载源设置已保存。', 'success');
                return;
            }
            if (action === 'refresh-remote') {
                await refreshRemote();
                return;
            }
            const pack = mergedPacks().find((item) => item.id === button.dataset.packId);
            if (!pack) return;
            if (action === 'install') await this.installPackFlow(pack, state, render, root);
            else if (action === 'uninstall') await this.uninstallPackFlow(pack, render);
        });
        root.addEventListener('change', (event) => {
            if (event.target?.id === 'cps-pack-mirror') {
                state.mirror = { ...state.mirror, mirror: event.target.value };
                savePackSettings({ mirror: state.mirror.mirror });
                render();
                if (state.mirror.mirror === 'custom') root.querySelector('#cps-pack-custom-prefix')?.focus();
            }
        });
        render();
    }

    async installPackFlow(pack, state, render, root) {
        if (this.packBusy) return;
        const existing = this.packTagCounts()[pack.id] || 0;
        if (existing) {
            const confirmed = await confirmDialog({
                title: '重新安装词库包',
                message: `「${pack.name}」已安装 ${existing} 条标签。重新安装会先移除该包之前导入的标签，再按最新文件重新导入；不影响你手动添加的标签。`,
                confirmText: '重新安装',
            });
            if (!confirmed) return;
        }
        this.packBusy = true;
        state.busyPackId = pack.id;
        state.progress = { packId: pack.id, label: '正在获取词库文件…', percent: 5, count: '' };
        render();
        const setProgress = (patch) => {
            state.progress = { ...(state.progress || { packId: pack.id }), ...patch, packId: pack.id };
            const row = [...root.querySelectorAll('.cps-pack-row')].find((el) => el.dataset.packId === pack.id);
            const box = row?.querySelector('[data-pack-progress]');
            if (!box) return;
            box.hidden = false;
            box.querySelector('[data-progress-label]').textContent = state.progress.label || '';
            box.querySelector('[data-progress-count]').textContent = state.progress.count || '';
            box.querySelector('[data-progress-fill]').style.width = `${Math.max(0, Math.min(100, Number(state.progress.percent) || 0)).toFixed(1)}%`;
        };
        try {
            const manifest = state.manifest || (await loadLocalManifest());
            const settings = getPackSettings();
            const fetched = await fetchPackText(pack, { settings, remote: manifest.remote, localManifest: manifest });
            setProgress({
                label: `已获取词库文件（${fetched.from === 'local' ? '本地 packs/' : '远程下载'}），正在解析…`,
                percent: 15,
                count: `${Math.max(1, Math.round(fetched.text.length / 1024))} KB`,
            });
            await new Promise((resolve) => setTimeout(resolve, 20));
            if (existing) {
                await deleteTagsByPack(pack.id);
                await this.removeEmptyPackCategories(pack.id, this.tags.filter((tag) => tag.packId !== pack.id));
                await this.reloadLibrary({ quiet: true, resetGrid: false });
            }
            const result = await this.importTagsFromText(fetched.text, {
                fileType: pack.format || packBasename(pack).split('.').pop() || 'sql',
                defaultCategoryId: '',
                categoryOverride: pack.category || pack.name || '词库包',
                packId: pack.id,
                packName: pack.name || pack.file || '',
                onProgress: (written, total) => {
                    const percent = total ? 15 + (written / total) * 80 : 95;
                    setProgress({ label: '正在分批写入标签库…', percent, count: `${written} / ${total} 条` });
                },
            });
            setProgress({ label: '正在刷新标签库…', percent: 100, count: `${result.imported} 条` });
            await this.reloadLibrary({ quiet: true });
            state.progress = null;
            state.busyPackId = '';
            this.packBusy = false;
            render();
            const parts = [`新增 ${result.imported} 条`, `跳过重复 ${result.duplicates} 条`, `创建分类 ${result.categoriesCreated} 个`];
            if (result.skippedInvalid) parts.push(`无效 ${result.skippedInvalid} 条`);
            toast(`词库包「${pack.name}」安装完成：${parts.join('、')}。`, 'success', {
                hint: `来源：${fetched.from === 'local' ? '本地 packs/' : '远程下载'} · 格式 ${String(result.format || '').toUpperCase()}`,
            });
        } catch (error) {
            state.progress = null;
            state.busyPackId = '';
            this.packBusy = false;
            render();
            const described = describePackError(error, getPackSettings());
            toast(described.message, 'error', { title: '安装词库包失败', hint: described.hint || '' });
        }
    }

    async uninstallPackFlow(pack, render) {
        if (this.packBusy) return;
        const existing = this.packTagCounts()[pack.id] || 0;
        if (!existing) return;
        const confirmed = await confirmDialog({
            title: '卸载词库包',
            message: `将删除词库包「${pack.name}」导入的 ${existing} 条标签，以及仅由该词库包创建且已空的分类。你手动创建或其他来源导入的标签不受影响。`,
            confirmText: '卸载',
            danger: true,
        });
        if (!confirmed) return;
        this.packBusy = true;
        try {
            const deleted = await deleteTagsByPack(pack.id);
            const remaining = (this.tags || []).filter((tag) => tag.packId !== pack.id);
            const categoriesRemoved = await this.removeEmptyPackCategories(pack.id, remaining);
            await this.reloadLibrary({ quiet: true });
            toast(`已卸载词库包「${pack.name}」：删除 ${deleted} 条标签${categoriesRemoved ? `、${categoriesRemoved} 个专属分类` : ''}。`, 'success');
        } catch (error) {
            this.reportError(error, '卸载词库包失败');
        } finally {
            this.packBusy = false;
            render();
        }
    }

    async openCategoryCreateDialog() {
        const name = await promptDialog({
            title: '添加分类',
            label: '分类名称',
            value: '新分类',
            confirmText: '添加',
        });
        if (!name) return;
        if (this.categories.some((category) => category.name === name)) {
            toast('已经有同名分类。', 'error');
            return;
        }
        const order = this.categories.reduce((max, category) => Math.max(max, Number(category.order) || 0), 0) + 10;
        await saveCategory({ id: makeId('cat'), name, order });
        await this.reloadLibrary({ quiet: true });
        this.renderSettings({ preserveScroll: true });
        toast(`分类「${name}」已添加。`, 'success');
    }

    async openCategoryManageDialog() {
        const modal = this.openAppDialog({
            title: '分类管理',
            subtitle: '重命名只改显示名；删除分类会同时删除该分类下的标签。',
            body: `<div class="cps-category-manager" id="cps-category-manager"></div>`,
        });
        const body = modal.body.querySelector('#cps-category-manager');
        const render = () => {
            body.innerHTML = this.categories.length
                ? this.categories.map((category) => {
                    const count = this.tags.filter((tag) => tag.categoryId === category.id).length;
                    return `
                        <article class="cps-category-manager-row" data-category-id="${htmlValue(category.id)}">
                            <div><b>${htmlValue(category.name)}</b><span class="cps-meta">${count} 个标签 · 排序 ${category.order ?? ''}</span></div>
                            <div class="cps-inline-actions">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-category-rename>重命名</button>
                                <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-category-delete>删除</button>
                            </div>
                        </article>`;
                }).join('')
                : '<div class="cps-inline-empty">还没有分类。</div>';
        };
        render();
        body.addEventListener('click', async (event) => {
            const row = event.target.closest('[data-category-id]');
            if (!row) return;
            const category = this.categories.find((item) => item.id === row.dataset.categoryId);
            if (!category) return;
            if (event.target.closest('[data-category-rename]')) {
                const name = await promptDialog({ title: '重命名分类', label: '新名称', value: category.name });
                if (!name) return;
                await saveCategory({ ...category, name });
                await this.reloadLibrary({ quiet: true });
                render();
                this.renderSettings({ preserveScroll: true });
                toast('分类已重命名。', 'success');
            } else if (event.target.closest('[data-category-delete]')) {
                const confirmed = await confirmDialog({
                    title: '删除分类',
                    message: `删除分类「${category.name}」和它下面的所有标签？编辑区里已经写入的文本不会删除。`,
                    confirmText: '删除分类和标签',
                    danger: true,
                });
                if (!confirmed) return;
                const removedTags = await deleteCategoryWithTags(category.id);
                if (this.categoryId === category.id) this.categoryId = 'all';
                await this.reloadLibrary({ quiet: true });
                render();
                this.renderSettings({ preserveScroll: true });
                toast(`分类已删除，同时删除 ${removedTags} 个标签。`, 'success');
            }
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'cps-btn cps-btn-ghost';
        add.innerHTML = '<i class="fa-solid fa-plus"></i>添加分类';
        add.addEventListener('click', async () => {
            await this.openCategoryCreateDialog();
            render();
        });
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-primary';
        close.textContent = '完成';
        close.addEventListener('click', () => modal.close());
        actions.append(add, close);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async addSizePresetFlow() {
        if (!this.root) return;
        const modal = this.openAppDialog({
            title: '新增尺寸预设',
            subtitle: '宽高建议使用 64–8192 之间的整数；SDXL 常用 8 的倍数。',
            body: `
                <div class="cps-settings-grid cps-settings-grid-3">
                    <label class="cps-field"><span>显示名称</span><input id="cps-size-label" class="cps-input" value="1024x1536"></label>
                    <label class="cps-field"><span>宽度</span><input id="cps-size-width" class="cps-input" type="number" min="64" max="8192" step="8" value="1024"></label>
                    <label class="cps-field"><span>高度</span><input id="cps-size-height" class="cps-input" type="number" min="64" max="8192" step="8" value="1536"></label>
                </div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = '保存预设';
        save.addEventListener('click', () => {
            try {
                const label = modal.body.querySelector('#cps-size-label').value.trim();
                const width = Number(modal.body.querySelector('#cps-size-width').value);
                const height = Number(modal.body.querySelector('#cps-size-height').value);
                addSizePreset(label, width, height);
                this.renderSettings({ preserveScroll: true });
                modal.close();
                toast('尺寸预设已添加。', 'success');
            } catch (error) {
                this.reportError(error, '添加尺寸预设失败');
            }
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    /* ------------------------------------------------------------------ */
    /* Simple mapping + visualizer                                         */
    /* ------------------------------------------------------------------ */

    openWorkflowVisualizerFlow() {
        const textarea = this.root?.querySelector('#cps-workflow-json');
        const text = textarea?.value || this.currentWorkflowText();
        const validation = validateWorkflowJson(text);
        if (!validation.ok) {
            toast(validation.error, 'error', { title: '工作流无法可视化' });
            return;
        }
        const onNotify = (message, type = 'info') => toast(message, type);
        openWorkflowVisualizer(validation.workflow, {
            title: '工作流可视化',
            onNotify,
            capabilities: this.capabilities(),
            onApply: (workflow) => {
                const text = JSON.stringify(workflow, null, 2);
                if (textarea) {
                    textarea.value = text;
                    this.workflowDirty = true;
                }
                this.updateWorkflowValidationUI(text);
                toast('节点修改已应用到 JSON 编辑框，记得点保存。', 'success');
            },
        });
    }

    openSimpleMappingDialog() {
        const textarea = this.root?.querySelector('#cps-workflow-json');
        const text = textarea?.value || this.currentWorkflowText();
        const validation = validateWorkflowJson(text);
        if (!validation.ok) {
            toast(validation.error, 'error', { title: '工作流 JSON 有错误' });
            return;
        }
        let workflow = deepClone(validation.workflow);
        let autoNotes = [];
        const modal = this.openAppDialog({
            title: '简易修改：占位符映射',
            subtitle: '把关键节点字段绑定到 %xxx%。自动识别会尽量按 KSampler 的上下游关系判断正负面文本节点。',
            wide: true,
            body: `<div class="cps-map-body" id="cps-map-body"></div>`,
        });
        const body = modal.body.querySelector('#cps-map-body');

        const render = () => {
            const scanned = scanWorkflow(workflow);
            if (!scanned.ok) {
                body.innerHTML = `<div class="cps-inline-warning"><span>${htmlValue(scanned.error)}</span></div>`;
                return;
            }
            const groups = new Map();
            for (const row of scanned.rows) {
                if (!groups.has(row.nodeId)) groups.set(row.nodeId, []);
                groups.get(row.nodeId).push(row);
            }
            const nodes = [...groups.entries()].sort((a, b) => {
                const ai = Number(a[0]);
                const bi = Number(b[0]);
                if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
                return String(a[0]).localeCompare(String(b[0]));
            });
            body.innerHTML = `
                <div class="cps-map-summary">
                    <span class="cps-pill">${scanned.nodes?.length || 0} 个节点</span>
                    <span class="cps-pill">${scanned.rows.length} 个可映射字段</span>
                    <span class="cps-pill ${scanned.warnings.some((w) => w.includes('%prompt%')) ? 'cps-pill-danger' : 'cps-pill-accent'}">${scanned.warnings.some((w) => w.includes('%prompt%')) ? '缺少 %prompt%' : '已包含 %prompt%'}</span>
                </div>
                ${autoNotes.length ? `<div class="cps-inline-warning"><span>${autoNotes.map((note) => htmlValue(note)).join('<br>')}</span></div>` : ''}
                ${nodes.length ? nodes.map(([nodeId, rows]) => `
                    <section class="cps-map-node">
                        <div class="cps-map-node-head"><b>#${htmlValue(nodeId)}</b><span class="cps-meta">${htmlValue(rows[0]?.classType || '节点')}</span></div>
                        ${rows.map((row) => row.readOnlyReason ? `
                            <div class="cps-map-row cps-map-row-readonly">
                                <div><b>${htmlValue(row.label)}</b><span class="cps-meta">${htmlValue(row.currentPlaceholder || '未绑定')}</span></div>
                                <span class="cps-help">${htmlValue(row.readOnlyReason)}</span>
                            </div>` : `
                            <div class="cps-map-row">
                                <div class="cps-map-field-name"><b>${htmlValue(row.label)}</b><span class="cps-meta">当前：${htmlValue(String(row.value).slice(0, 44))}</span></div>
                                <select class="cps-input cps-select cps-select-sm" data-map-node="${htmlValue(row.nodeId)}" data-map-field="${htmlValue(row.field)}">
                                    <option value="">保持原值</option>
                                    ${row.options.map((option) => `<option value="${htmlValue(option)}" ${selectedValue(row.currentPlaceholder, option)}>${htmlValue(option)}</option>`).join('')}
                                </select>
                            </div>`).join('')}
                    </section>`).join('') : '<div class="cps-inline-empty">没有发现可映射的常见字段。这个工作流可能使用自定义节点，可以直接在 JSON 里手写占位符。</div>'}
                <p class="cps-note">LoRALoader 不在这里手动绑定：引擎会按档案的 LoRA 栈自动填充可用节点。若工作流有 %loras% 文本字段，它接收未被节点消费的 LoRA 语法。</p>`;
        };
        render();

        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const autoButton = document.createElement('button');
        autoButton.type = 'button';
        autoButton.className = 'cps-btn cps-btn-ghost';
        autoButton.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i>自动识别并绑定';
        autoButton.addEventListener('click', () => {
            try {
                const result = autoBindWorkflow(workflow);
                workflow = result.workflow;
                autoNotes = [...(result.notes || []), `自动绑定了 ${result.bindings.length} 个字段。`];
                render();
                toast('自动识别完成，检查下拉框后点应用。', 'info');
            } catch (error) {
                this.reportError(error, '自动识别失败');
            }
        });
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'cps-btn cps-btn-primary';
        apply.innerHTML = '<i class="fa-solid fa-check"></i>应用到 JSON';
        apply.addEventListener('click', () => {
            try {
                const rows = [...body.querySelectorAll('[data-map-node][data-map-field]')]
                    .map((select) => ({
                        nodeId: select.dataset.mapNode,
                        field: select.dataset.mapField,
                        placeholder: select.value,
                    }))
                    .filter((row) => row.placeholder);
                const result = applyBindings(workflow, rows);
                const nextText = JSON.stringify(result.workflow, null, 2);
                if (textarea) textarea.value = nextText;
                this.workflowDirty = true;
                this.updateWorkflowValidationUI(nextText);
                modal.close();
                toast(`已应用 ${result.applied.length} 个占位符绑定，记得点「保存工作流」。`, 'success');
            } catch (error) {
                this.reportError(error, '应用映射失败');
            }
        });
        footer.append(cancel, autoButton, apply);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    }

    /* ------------------------------------------------------------------ */
    /* AI dialog                                                           */
    /* ------------------------------------------------------------------ */

    openAiDialog() {
        const features = this.currentHostFeatures();
        const count = Number(this.uiState().aiChatCount) || 6;
        const excerptData = getRecentChatExcerpt(count);
        const route = describeAiRoute(getTranslationSettings());
        const routeDetail = route.provider === 'api'
            ? '所有请求只发送到副 API'
            : (features.hasQuietPrompt ? '使用酒馆当前 LLM（generateQuietPrompt）' : '未检测到 generateQuietPrompt');
        let selected = [];
        const modal = this.openAppDialog({
            title: 'AI 辅助组词',
            subtitle: '读取最近聊天，只从你已有标签库中挑选，不会凭空生成新 Tag。',
            wide: true,
            body: `
                <div class="cps-ai-dialog">
                    <div class="cps-ai-route-row">
                        ${this.aiRouteBadgeHtml()}
                        <span class="cps-meta">${htmlValue(routeDetail)}</span>
                    </div>
                    <div class="cps-ai-toolbar">
                        <div class="cps-inline-field"><span>读取最近</span><input id="cps-ai-count" class="cps-input cps-input-xs" type="number" min="1" max="30" step="1" value="${htmlValue(count)}"><span>条</span></div>
                        <span class="cps-meta">当前角色：${htmlValue(features.characterName)} · ${route.provider === 'api' ? `副 API：${htmlValue(route.model)}` : (features.hasQuietPrompt ? '酒馆 LLM 可用' : '未检测到 generateQuietPrompt')}</span>
                    </div>
                    ${features.hasChat ? `<div class="cps-ai-excerpt" id="cps-ai-excerpt">${htmlValue(excerptData.excerpt || '（没有可读取的消息）')}</div>` : `<div class="cps-ai-excerpt">当前聊天还没有消息。先和角色聊几句再回来。</div>`}
                    <div class="cps-ai-results" id="cps-ai-results">
                        <div class="cps-inline-empty"><i class="fa-solid fa-wand-magic-sparkles"></i>点右下角按钮，让 AI 从标签库里选一组画面 Tag。</div>
                    </div>
                </div>`,
        });
        const results = modal.body.querySelector('#cps-ai-results');
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-ghost';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'cps-btn cps-btn-ghost';
        add.innerHTML = '<i class="fa-solid fa-plus"></i>加入编辑区';
        add.disabled = true;
        add.addEventListener('click', () => {
            if (!selected.length) return;
            const added = this.addTagsToEditor(selected.map((tag) => tag.en));
            toast(added ? `已加入 ${added} 个 AI 选中的 Tag。` : '这些 Tag 已经在编辑区了。', added ? 'success' : 'info');
        });
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'cps-btn cps-btn-primary';
        run.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i>从标签库选词';
        run.addEventListener('click', async () => {
            const activeRoute = describeAiRoute(getTranslationSettings());
            if (activeRoute.provider === 'llm' && !features.hasQuietPrompt) {
                toast('当前酒馆没有可用的 generateQuietPrompt。请先连接 LLM，或在设置里切换为副 API。', 'error');
                return;
            }
            const chatCount = Number(modal.body.querySelector('#cps-ai-count')?.value) || count;
            setUiState({ aiChatCount: chatCount });
            this.setBusy(true, 'AI 选词');
            try {
                const currentTags = this.editorTags.filter((tag) => tag.weight > 0 && !tag.isLora).map((tag) => tag.text);
                const result = await aiComposeTags({
                    chatCount,
                    libraryTags: this.tags,
                    currentTags,
                    config: getTranslationSettings(),
                    hooks: this.aiHooks(),
                });
                selected = result.tags;
                add.disabled = false;
                results.innerHTML = `
                    <div class="cps-ai-result-head">
                        <span>AI 从标签库中选中 <b>${result.tags.length}</b> 个</span>
                        ${result.unknown.length ? `<span class="cps-meta">已丢弃 ${result.unknown.length} 个不在库里的候选</span>` : ''}
                    </div>
                    <div class="cps-ai-chips">${result.tags.map((tag) => `<button type="button" class="cps-ai-chip" title="${htmlValue(tag.zh || tag.en)}">${htmlValue(tag.en)}${tag.zh ? `<span>${htmlValue(tag.zh)}</span>` : ''}</button>`).join('')}</div>
                    ${result.cutoff ? `<div class="cps-inline-warning"><span>${htmlValue(result.cutoff)}</span></div>` : ''}
                    ${result.unknown.length ? `<div class="cps-meta">模型还返回了这些不在库里的词：${htmlValue(result.unknown.slice(0, 8).join(', '))}</div>` : ''}
                    <p class="cps-note">确认无误后点「加入编辑区」。AI 不会覆盖你现有标签。</p>`;
                toast(`AI 选中 ${result.tags.length} 个标签。`, 'success');
            } catch (error) {
                this.reportError(error, 'AI 组词失败');
            } finally {
                this.setBusy(false, 'AI 选词');
            }
        });
        footer.append(close, add, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    }

    /* ------------------------------------------------------------------ */
    /* Story → prompt (links character library / wardrobe)                 */
    /* ------------------------------------------------------------------ */

    openStoryPromptDialog() {
        const features = this.currentHostFeatures();
        const ui = this.uiState();
        const count = Math.min(30, Math.max(1, Number(ui.aiChatCount) || 6));
        const style = ['moss', 'tag', 'anima', 'nai'].includes(ui.storyPromptStyle) ? ui.storyPromptStyle : 'moss';
        const matchScope = ui.storyPromptMatchScope === 'card-only' ? 'card-only' : 'card-first';
        const autoChar = ui.storyPromptAutoCharacter !== false;
        const autoOutfit = ui.storyPromptAutoOutfit === true;
        const excerptData = getRecentChatExcerpt(count);
        const route = describeAiRoute(getTranslationSettings());
        const cardInfo = this.activeStCard || getActiveStCardInfo();
        const routeDetail = route.provider === 'api'
            ? '所有请求只发送到副 API'
            : (features.hasQuietPrompt ? '使用酒馆当前 LLM（generateQuietPrompt）' : '未检测到 generateQuietPrompt');
        const styleOptions = CHARACTER_STYLES
            .map((item) => `<option value="${item.id}" ${selectedValue(style, item.id)}>${htmlValue(item.label)}</option>`)
            .join('');
        const scopeState = this.characterScopeState();
        const modal = this.openAppDialog({
            title: '剧情生词 · 按当前剧情生成提示词',
            subtitle: '读取最近酒馆聊天，联动角色库固定已有外貌、自动补建新角色，并自动挂载本次出图归类角色。',
            wide: true,
            body: `
                <div class="cps-story-dialog" id="cps-story-dialog">
                    <div class="cps-ai-route-row">
                        ${this.aiRouteBadgeHtml()}
                        <span class="cps-meta">${htmlValue(routeDetail)} · 当前角色卡：${htmlValue(cardInfo.cardName || '未选择')}（${scopeState.currentCount} 个绑定角色）</span>
                    </div>
                    <div class="cps-story-config">
                        <div class="cps-story-config-row">
                            <div class="cps-inline-field"><span>读取最近</span><input id="cps-story-count" class="cps-input cps-input-xs" type="number" min="1" max="30" step="1" value="${htmlValue(count)}"><span>条</span></div>
                            <div class="cps-story-count-quick" role="group" aria-label="快捷聊天条数">
                                ${[3, 5, 10].map((n) => `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="story-count-quick" data-count="${n}">${n} 条</button>`).join('')}
                            </div>
                            <label class="cps-inline-field"><span>目标输出风格</span><select id="cps-story-style" class="cps-input cps-input-sm">${styleOptions}</select></label>
                        </div>
                        <label class="cps-field cps-story-extra-field"><span>额外画面补充（可选，如：近景特写 / 只画顾采薇）</span><input id="cps-story-extra" class="cps-input" type="text" value="" placeholder="例如：近景特写，只画顾采薇" autocomplete="off"></label>
                        <div class="cps-story-checks">
                            <label class="cps-check"><input type="checkbox" id="cps-story-auto-char" ${checkbox(autoChar)}><span>剧情中出现的新角色自动生成外貌并加入当前角色卡的角色库</span></label>
                            <label class="cps-check"><input type="checkbox" id="cps-story-auto-outfit" ${checkbox(autoOutfit)}><span>剧情中出现的新服装也同步加入衣柜</span></label>
                        </div>
                        <label class="cps-inline-field cps-story-scope-field"><span>角色库匹配范围</span><select id="cps-story-match-scope" class="cps-input cps-input-sm">
                            <option value="card-first" ${matchScope === 'card-first' ? 'selected' : ''}>当前角色卡优先（未命中再检索全部角色）</option>
                            <option value="card-only" ${matchScope === 'card-only' ? 'selected' : ''}>仅匹配当前角色卡绑定的角色</option>
                        </select></label>
                    </div>
                    ${features.hasChat ? `<details class="cps-story-excerpt-wrap" open><summary>最近 ${count} 条聊天预览</summary><div class="cps-ai-excerpt" id="cps-story-excerpt">${htmlValue(excerptData.excerpt || '（没有可读取的消息）')}</div></details>` : '<div class="cps-ai-excerpt">当前聊天还没有消息。先和角色聊几句再回来。</div>'}
                    <div class="cps-story-results" id="cps-story-results">
                        <div class="cps-inline-empty"><i class="fa-solid fa-book-open"></i>点右下角「生成剧情提示词」，AI 会分析剧情并联动角色库拼装最终提示词。</div>
                    </div>
                </div>`,
        });
        const results = modal.body.querySelector('#cps-story-results');
        let lastState = null;
        const refreshExcerpt = () => {
            const nextCount = Math.min(30, Math.max(1, Number(modal.body.querySelector('#cps-story-count')?.value) || count));
            const data = getRecentChatExcerpt(nextCount);
            const box = modal.body.querySelector('#cps-story-excerpt');
            if (box) box.textContent = data.excerpt || '（没有可读取的消息）';
            const summary = modal.body.querySelector('.cps-story-excerpt-wrap summary');
            if (summary) summary.textContent = `最近 ${nextCount} 条聊天预览`;
        };
        const renderStoryResult = (state) => {
            const badgeHtml = state.badges.length
                ? state.badges.map((badge) => {
                    if (badge.type === 'library') {
                        return `<span class="cps-story-badge is-library" data-story-badge="library">✓ 库内直取：${htmlValue(badge.name)}</span>`;
                    }
                    if (badge.type === 'created') {
                        return `<button type="button" class="cps-story-badge is-created" data-action="story-open-character" data-id="${htmlValue(badge.id)}" title="点击打开角色编辑">+ 新建入库：${htmlValue(badge.name)}</button>`;
                    }
                    return `<span class="cps-story-badge is-inline" data-story-badge="inline">+ 新角色（未入库）：${htmlValue(badge.name)}</span>`;
                }).join('')
                : '<span class="cps-meta">本段剧情未识别到出场角色。</span>';
            const names = state.characterIds.map((id) => this.activeCharacter(id)?.name || '').filter(Boolean);
            results.innerHTML = `
                <div class="cps-story-summary">
                    <div class="cps-story-badges" id="cps-story-badges">${badgeHtml}</div>
                    ${state.sceneSummary ? `<div class="cps-meta cps-story-scene-summary">画面：${htmlValue(state.sceneSummary)}</div>` : ''}
                    <div class="cps-meta cps-story-classify-meta">本次出图自动归类角色：${names.length ? htmlValue(names.join('、')) : '无'}${state.createdOutfitCount ? ` · 新服装入库 ${state.createdOutfitCount} 件` : ''}</div>
                </div>
                <label class="cps-field cps-story-final-field"><span>最终英文提示词（可微调后写入）</span><textarea id="cps-story-final-prompt" class="cps-input" rows="6" spellcheck="false">${htmlValue(state.finalPrompt)}</textarea></label>
                <div class="cps-story-result-actions">
                    <button type="button" class="cps-btn cps-btn-primary" data-action="story-write" data-mode="replace"><i class="fa-solid fa-pen-to-square"></i>写入编辑区（替换）</button>
                    <button type="button" class="cps-btn cps-btn-ghost" data-action="story-write" data-mode="append"><i class="fa-solid fa-plus"></i>写入编辑区（追加）</button>
                    <button type="button" class="cps-btn cps-btn-primary" data-action="story-write" data-mode="generate"><i class="fa-solid fa-bolt"></i>写入并直接出图</button>
                </div>`;
        };
        const applyStoryWrite = async (mode) => {
            if (!lastState) {
                toast('请先生成剧情提示词。', 'info');
                return;
            }
            const text = String(modal.body.querySelector('#cps-story-final-prompt')?.value || lastState.finalPrompt || '').trim();
            if (!text) {
                toast('最终提示词为空，无法写入。', 'info');
                return;
            }
            if (mode === 'append') {
                const existing = String(this.editorText || '').trim();
                if (existing && existing.toLowerCase().includes(text.toLowerCase())) {
                    // already present
                } else if (existing) {
                    this.setEditorText(`${existing.replace(/[\s.,;，。；、]+$/g, '')}, ${text}`);
                } else {
                    this.setEditorText(text);
                }
            } else {
                this.setEditorText(text);
            }
            this.pendingClassifyCharacterIds = lastState.characterIds.filter((id) => Boolean(this.activeCharacter(id)));
            this.renderQuickClassify();
            this.syncQuickEditorText();
            if (mode === 'generate') {
                modal.close();
                await this.generate({ mode: 'quick', characterIds: [...this.pendingClassifyCharacterIds] });
                return;
            }
            toast(`已写入编辑区，并自动归类 ${this.pendingClassifyCharacterIds.length} 位出场角色。`, 'success');
        };
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-ghost';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'cps-btn cps-btn-primary';
        run.innerHTML = '<i class="fa-solid fa-book-open"></i>生成剧情提示词';
        run.addEventListener('click', async () => {
            const activeRoute = describeAiRoute(getTranslationSettings());
            if (activeRoute.provider === 'llm' && !features.hasQuietPrompt) {
                toast('当前酒馆没有可用的 generateQuietPrompt。请先连接 LLM，或在设置里切换为副 API。', 'error');
                return;
            }
            const chatCount = Math.min(30, Math.max(1, Number(modal.body.querySelector('#cps-story-count')?.value) || count));
            const targetStyle = normalizeCharacterStyle(modal.body.querySelector('#cps-story-style')?.value, 'moss');
            const extra = String(modal.body.querySelector('#cps-story-extra')?.value || '').trim();
            const autoAddChar = Boolean(modal.body.querySelector('#cps-story-auto-char')?.checked);
            const autoAddOutfit = Boolean(modal.body.querySelector('#cps-story-auto-outfit')?.checked);
            const scopeMode = modal.body.querySelector('#cps-story-match-scope')?.value === 'card-only' ? 'card-only' : 'card-first';
            setUiState({
                aiChatCount: chatCount,
                storyPromptStyle: targetStyle,
                storyPromptAutoCharacter: autoAddChar,
                storyPromptAutoOutfit: autoAddOutfit,
                storyPromptMatchScope: scopeMode,
            });
            const info = this.activeStCard || getActiveStCardInfo();
            const currentKey = info.cardKey || '';
            const indexChars = [];
            const pushChar = (character) => {
                if (character && !indexChars.some((item) => item.id === character.id)) indexChars.push(character);
            };
            const cardChars = currentKey ? this.characters.filter((character) => characterBoundCardKey(character) === currentKey) : [];
            if (scopeMode === 'card-only') {
                if (currentKey) cardChars.forEach(pushChar);
                else this.characters.forEach(pushChar);
            } else {
                cardChars.forEach(pushChar);
                this.characters.forEach(pushChar);
            }
            const charIndex = indexChars.slice(0, 200).map((character) => ({
                id: character.id,
                name: character.name,
                gender: character.gender,
                summary: character.summary,
                boundCardName: character.boundCardName || '',
            }));
            const outfitIndex = [];
            const pushOutfit = (outfit) => {
                if (outfit && !outfitIndex.some((item) => item.id === outfit.id)) {
                    outfitIndex.push({ id: outfit.id, name: outfit.name });
                }
            };
            for (const character of indexChars) {
                for (const outfit of recommendedOutfitsFor(character, this.outfits)) pushOutfit(outfit);
            }
            if (outfitIndex.length < 60) {
                for (const outfit of this.outfits) {
                    if (outfitIndex.length >= 80) break;
                    pushOutfit(outfit);
                }
            }
            run.disabled = true;
            this.setBusy(true, '剧情生词');
            results.innerHTML = '<div class="cps-inline-empty"><i class="fa-solid fa-circle-notch fa-spin"></i>正在读取最近剧情并分析画面…</div>';
            try {
                const data = await generateStoryPrompt({
                    chatCount,
                    style: targetStyle,
                    characters: charIndex,
                    outfits: outfitIndex,
                    extra,
                    allowAllCharacters: scopeMode !== 'card-only',
                    config: getTranslationSettings(),
                    hooks: this.aiHooks(),
                });
                const state = await this.applyStoryPromptResult({
                    data,
                    style: targetStyle,
                    autoChar: autoAddChar,
                    autoOutfit: autoAddOutfit,
                    scopeMode,
                    info,
                });
                lastState = state;
                renderStoryResult(state);
                toast(`剧情生词完成：出场 ${state.characters.length} 人${state.createdCount ? `，新建入库 ${state.createdCount} 人` : ''}。`, 'success');
            } catch (error) {
                results.innerHTML = '<div class="cps-inline-empty"><i class="fa-solid fa-triangle-exclamation"></i>生成失败，请检查聊天内容或 AI 设置后重试。</div>';
                this.reportError(error, '剧情生词失败');
            } finally {
                run.disabled = false;
                this.setBusy(false, '剧情生词');
            }
        });
        footer.append(close, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
        modal.body.addEventListener('click', async (event) => {
            const quick = event.target.closest?.('[data-action="story-count-quick"]');
            if (quick) {
                const input = modal.body.querySelector('#cps-story-count');
                if (input) input.value = quick.dataset.count || '5';
                refreshExcerpt();
                return;
            }
            const openChar = event.target.closest?.('[data-action="story-open-character"]');
            if (openChar) {
                const id = openChar.dataset.id || '';
                if (!id) return;
                modal.close();
                this.openCharacterDialog(id);
                return;
            }
            const writeBtn = event.target.closest?.('[data-action="story-write"]');
            if (writeBtn) {
                writeBtn.disabled = true;
                try {
                    await applyStoryWrite(writeBtn.dataset.mode === 'append' ? 'append' : (writeBtn.dataset.mode === 'generate' ? 'generate' : 'replace'));
                } finally {
                    writeBtn.disabled = false;
                }
            }
        });
        modal.body.addEventListener('change', (event) => {
            if (event.target?.id === 'cps-story-count') refreshExcerpt();
        });
    }

    /**
     * Local "force-read from library" pipeline for story prompts:
     *  - library hits keep their exact stored `appearance` text
     *  - unknown characters / outfits are optionally persisted
     *  - final prompt is composed in the requested style and returned with
     *    the character ids that should be auto-classified on generation
     */
    async applyStoryPromptResult({ data, style = 'moss', autoChar = true, autoOutfit = false, scopeMode = 'card-first', info = null } = {}) {
        const now = new Date().toISOString();
        const moss = normalizeCharacterStyle(style, 'moss') === 'moss';
        const cardInfo = info || this.activeStCard || getActiveStCardInfo();
        const currentKey = String(cardInfo?.cardKey || '');
        const cardName = String(cardInfo?.cardName || '');
        const workingCharacters = this.characters.map((character) => normalizeCharacter(character));
        const workingOutfits = this.outfits.map((outfit) => normalizeOutfit(outfit));
        const createdCharacters = [];
        const createdOutfits = [];
        const promptKey = (text) => String(text || '').toLowerCase().replace(/[\s.,;，。；、]+$/g, '').replace(/\s+/g, ' ').trim();
        const findByName = (name) => {
            const needle = String(name || '').trim().toLowerCase();
            if (!needle) return null;
            const matchIn = (list) => list.find((character) => String(character.name || '').trim().toLowerCase() === needle) || null;
            if (scopeMode === 'card-only') {
                return currentKey
                    ? matchIn(workingCharacters.filter((character) => characterBoundCardKey(character) === currentKey))
                    : matchIn(workingCharacters);
            }
            if (currentKey) {
                const inCard = matchIn(workingCharacters.filter((character) => characterBoundCardKey(character) === currentKey));
                if (inCard) return inCard;
            }
            return matchIn(workingCharacters);
        };
        const findLibraryCharacter = (item) => {
            const matchedId = String(item?.matchedCharacterId || '').trim();
            if (matchedId) {
                const byId = workingCharacters.find((character) => character.id === matchedId);
                if (byId) return byId;
            }
            return findByName(item?.name);
        };
        const findLibraryOutfit = (item) => {
            const matchedId = String(item?.matchedOutfitId || '').trim();
            if (matchedId) {
                const byId = workingOutfits.find((outfit) => outfit.id === matchedId);
                if (byId) return byId;
            }
            const key = promptKey(item?.clothingPrompt);
            if (!key) return null;
            return workingOutfits.find((outfit) => promptKey(outfit.prompt) === key) || null;
        };

        const resolvedCharacters = [];
        const badges = [];
        const characterIds = [];
        const involvedRecords = [];

        for (const item of data?.characters || []) {
            const libraryCharacter = findLibraryCharacter(item);
            let charRecord = libraryCharacter;
            let source = 'library';
            let appearance = '';
            if (libraryCharacter) {
                // Force-read the exact stored appearance from IndexedDB — AI must
                // never rewrite a fixed face.
                appearance = String(libraryCharacter.appearance || '');
                if (!characterIds.includes(libraryCharacter.id)) characterIds.push(libraryCharacter.id);
                badges.push({ type: 'library', name: libraryCharacter.name, id: libraryCharacter.id });
                involvedRecords.push(libraryCharacter);
            } else {
                const newName = String(item?.name || '').trim() || '未命名角色';
                appearance = String(item?.appearance || '').trim();
                if (autoChar) {
                    charRecord = normalizeCharacter({
                        id: makeWardrobeId('char'),
                        name: newName,
                        gender: item?.gender,
                        style,
                        appearance,
                        summary: item?.summary || '',
                        sourceType: 'story',
                        sourceName: `剧情生成 · ${cardName || '当前聊天'}`,
                        boundCardKey: currentKey,
                        boundCardName: currentKey ? cardName : '',
                        recommendedOutfitIds: [],
                        createdAt: now,
                        updatedAt: now,
                    });
                    workingCharacters.push(charRecord);
                    createdCharacters.push(charRecord);
                    characterIds.push(charRecord.id);
                    involvedRecords.push(charRecord);
                    badges.push({ type: 'created', name: charRecord.name, id: charRecord.id });
                } else {
                    source = 'inline';
                    charRecord = {
                        id: '',
                        name: newName,
                        appearance,
                        summary: String(item?.summary || '').trim(),
                        style,
                        boundCardKey: currentKey,
                        boundCardName: currentKey ? cardName : '',
                        autoApplyBoundLoras: false,
                        boundLoras: [],
                    };
                    badges.push({ type: 'inline', name: newName, id: '' });
                }
            }

            const libraryOutfit = findLibraryOutfit(item);
            let clothingPrompt = '';
            if (libraryOutfit) {
                clothingPrompt = outfitPromptText(libraryOutfit);
            } else if (String(item?.clothingPrompt || '').trim()) {
                clothingPrompt = String(item.clothingPrompt).trim();
                if (autoOutfit) {
                    const newOutfit = normalizeOutfit({
                        id: makeWardrobeId('outfit'),
                        name: String(item.newOutfitName || '').trim() || clothingPrompt.split(/\s+/).slice(0, 5).join(' '),
                        category: item.newOutfitCategory || classifyOutfitPart(`${item.newOutfitName || ''} ${clothingPrompt}`),
                        prompt: clothingPrompt,
                        style,
                        sourceType: 'story',
                        sourceName: `剧情生成 · ${cardName || '当前聊天'}`,
                        sourceCharacterId: charRecord?.id || '',
                        sourceCharacterName: charRecord?.name || item?.name || '',
                        createdAt: now,
                        updatedAt: now,
                    });
                    workingOutfits.push(newOutfit);
                    createdOutfits.push(newOutfit);
                }
            }

            let composed = '';
            if (moss) {
                const cleanClothing = clothingPrompt ? normalizeMossOutfitText(clothingPrompt) : '';
                if (appearance && cleanClothing) composed = `${appearance}, wearing ${cleanClothing}`;
                else composed = appearance || cleanClothing;
            } else {
                composed = joinPromptFragments([appearance, clothingPrompt]);
            }
            if (composed) {
                resolvedCharacters.push({
                    id: charRecord?.id || '',
                    name: charRecord?.name || item?.name || '',
                    source,
                    appearance,
                    clothingPrompt,
                    composed,
                });
            }
        }

        const scenePromptRaw = String(data?.scenePrompt || '').trim();
        const scenePrompt = scenePromptRaw
            ? (moss ? normalizeMossAppearanceText(scenePromptRaw) : scenePromptRaw)
            : '';
        const parts = resolvedCharacters.map((character) => character.composed);
        if (scenePrompt) parts.push(scenePrompt);
        let finalPrompt = joinPromptFragments(parts);
        const triggerWords = [];
        for (const record of involvedRecords) {
            if (!record || !record.autoApplyBoundLoras) continue;
            for (const lora of record.boundLoras || []) {
                if (lora?.triggerWords) triggerWords.push(lora.triggerWords);
            }
        }
        const triggerText = joinPromptFragments(triggerWords);
        if (triggerText && finalPrompt && !finalPrompt.toLowerCase().includes(triggerText.toLowerCase())) {
            finalPrompt = `${finalPrompt}, ${triggerText}`;
        }

        if (createdCharacters.length) await saveCharacters(createdCharacters);
        if (createdOutfits.length) await saveOutfits(createdOutfits);
        if (createdCharacters.length || createdOutfits.length) {
            await this.reloadWardrobeData();
            if (this.root && !this.root.hidden && this.uiState().activeTab === 'wardrobe') {
                this.renderWardrobe();
            }
        }

        const validCharacterIds = Array.from(new Set(characterIds)).filter((id) => Boolean(this.activeCharacter(id)));
        return {
            sceneSummary: String(data?.sceneSummary || '').trim(),
            scenePrompt,
            finalPrompt,
            characters: resolvedCharacters,
            characterIds: validCharacterIds,
            badges,
            createdCount: createdCharacters.length,
            createdOutfitCount: createdOutfits.length,
        };
    }

    onLibrarySearchEnter() {
        if (!this.uiState().autoAddSearch) {
            toast('回车自动加词需要先勾选左上方的「搜索的Tag自动加到提示词」。', 'info');
            return;
        }
        const filtered = this.filteredTags();
        if (!filtered.length) {
            toast('没有匹配的标签可加入。', 'info');
            return;
        }
        const first = filtered[0];
        const existing = this.editorTags.some((tag) => normalizeTagKey(tag.text) === normalizeTagKey(first.en) && tag.weight > 0);
        if (existing) {
            toast(`「${first.en}」已经在编辑区里了。`, 'info');
            return;
        }
        const added = this.addTagsToEditor([first.en]);
        if (added) {
            this.renderTagGrid(filtered);
            toast(`已加入「${first.en}」。当前筛选有 ${filtered.length} 个匹配。`, 'success');
        }
    }

    /* ------------------------------------------------------------------ */
    /* Generate                                                            */
    /* ------------------------------------------------------------------ */

    setLiveProgress(stage, percent = null) {
        this.liveProgress = {
            ...(this.liveProgress || {}),
            stage,
            percent: percent === null ? (this.liveProgress?.percent || 0) : Math.max(0, Math.min(100, Number(percent) || 0)),
            active: true,
            error: false,
            aborted: false,
        };
        this.updateProgressUI();
        this.updateQueueBadgeOnly();
    }

    askMissingPromptPlaceholder() {
        return new Promise((resolve) => {
            let settled = false;
            const finish = (value) => {
                if (settled) return;
                settled = true;
                resolve(value);
                modal.close();
            };
            const modal = this.openAppDialog({
                title: '工作流缺少 %prompt%',
                subtitle: '没有 %prompt% 时，编辑区里的标签不会进入 ComfyUI 的文本编码节点。',
                body: `<div class="cps-dialog-text">当前工作流没有检测到 <code>%prompt%</code>。通常需要把正面 CLIPTextEncode 的 text 字段绑定到它。可以现在打开「简易修改」一键绑定，或仍然用工作流里写死的提示词生成。</div>`,
                onClose: () => {
                    if (!settled) {
                        settled = true;
                        resolve(false);
                    }
                },
            });
            const actions = document.createElement('div');
            actions.className = 'cps-form-actions';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'cps-btn cps-btn-ghost';
            cancel.textContent = '取消';
            cancel.addEventListener('click', () => {
                settled = true;
                resolve(false);
                modal.close();
            });
            const mapping = document.createElement('button');
            mapping.type = 'button';
            mapping.className = 'cps-btn cps-btn-ghost';
            mapping.innerHTML = '<i class="fa-solid fa-list"></i>打开简易修改';
            mapping.addEventListener('click', () => {
                settled = true;
                resolve(false);
                modal.close();
                this.switchTab('settings');
                setTimeout(() => this.openSimpleMappingDialog(), 50);
            });
            const proceed = document.createElement('button');
            proceed.type = 'button';
            proceed.className = 'cps-btn cps-btn-primary';
            proceed.textContent = '仍然生成';
            proceed.addEventListener('click', () => finish(true));
            actions.append(cancel, mapping, proceed);
            modal.footer.appendChild(actions);
            modal.footer.hidden = false;
            if (!settled) {
                // no-op; keeps the promise pending until a button or close
            }
        });
    }

    async generate(options = {}) {
        await this.boot();
        this.lastError = '';
        this.liveProgress.error = false;
        const mode = options.mode || 'standard';
        const isOutfitOnly = mode === 'outfit-only';
        const settings = getSettings();
        const profileSnapshot = deepClone(this.currentProfile());
        const fixedSnapshot = deepClone(this.currentFixed());
        const workflowRecord = this.currentWorkflow();
        if (!profileSnapshot) throw new Error('没有可用的配置档案。');
        if (!fixedSnapshot) throw new Error('当前档案没有绑定固定提示词预设。');
        if (!workflowRecord) throw new Error('当前档案没有绑定工作流。请先导入 ComfyUI 导出的 API JSON。');
        const workflowValidation = validateWorkflowJson(workflowRecord.json);
        if (!workflowValidation.ok) throw new Error(`当前工作流不可用：${workflowValidation.error}`);
        const workflow = deepClone(workflowValidation.workflow);
        const usage = getWorkflowPlaceholderUsage(workflow);
        if (!usage.has('%prompt%')) {
            const proceed = await this.askMissingPromptPlaceholder();
            if (!proceed) return;
        }
        if (!isOutfitOnly && !this.editorTags.length && !fixedSnapshot.pre && !fixedSnapshot.post) {
            const proceed = await confirmDialog({
                title: '提示词看起来是空的',
                message: '编辑区和固定提示词都没有内容，生成结果可能完全由工作流里的静态词决定。仍然生成？',
                confirmText: '仍然生成',
            });
            if (!proceed) return;
        }

        // Validate the connection + numeric fields that are about to be injected.
        const timeoutSec = Number(settings.connection.timeoutSec) || 1800;
        const gen = profileSnapshot.gen;
        const width = Math.round(Number(gen.width) || 0);
        const height = Math.round(Number(gen.height) || 0);
        const steps = Math.round(Number(gen.steps) || 0);
        const cfg = Number(gen.cfg);
        let rawSeed = Number(gen.seed);
        if (isOutfitOnly && options.regenerate) rawSeed = -1;
        if (!Number.isInteger(rawSeed) || rawSeed < -1) throw new Error('种子必须是 -1 或非负整数。');
        if (usage.has('%width%') && (!width || width < 64 || width > 8192)) throw new Error('宽度必须在 64 到 8192 之间。');
        if (usage.has('%height%') && (!height || height < 64 || height > 8192)) throw new Error('高度必须在 64 到 8192 之间。');
        if (usage.has('%steps%') && (!steps || steps < 1)) throw new Error('步数必须大于 0。');
        if (usage.has('%cfg%') && !Number.isFinite(cfg)) throw new Error('CFG 必须是数字。');
        if (usage.has('%model%') && !String(gen.model || '').trim()) throw new Error('工作流使用 %model%，请先在「连接刷新数据」后选择模型。');
        if (usage.has('%vae%') && (!String(gen.vae || '').trim() || /^automatic|自动$/i.test(String(gen.vae)))) {
            throw new Error('工作流使用 %vae%，请先选择具体 VAE 文件（Automatic 不能写入 VAELoader）。');
        }
        if (usage.has('%clip%') && !String(gen.clip || '').trim()) throw new Error('工作流使用 %clip%，请先选择 CLIP 文件。');
        const seedInfo = normalizeSeedForGeneration(rawSeed, rawSeed);
        if (!Number.isInteger(seedInfo.seed) || seedInfo.seed < 0) throw new Error('无法生成有效种子。');

        const classifyCharacterIds = (Array.isArray(options.characterIds) ? options.characterIds : (this.pendingClassifyCharacterIds || []))
            .map(String)
            .filter((id) => Boolean(this.activeCharacter(id)));
        const loraWarnings = [];
        let triggerResult = { matches: [], errors: [], enableLoraNames: [], replacedEditorText: '' };
        let loras = [];
        let plan = { assignments: [], overflowLoras: [], error: '' };
        let lorasText = '';
        let assembled;
        if (isOutfitOnly) {
            const built = options.prompt || buildOutfitOnlyPrompt(options.outfit, {});
            assembled = {
                positive: built.positive,
                negative: joinPromptFragments([fixedSnapshot.negative || '', built.negative]),
            };
        } else {
            const characterName = getCharacterName();
            triggerResult = evaluateTriggers(fixedSnapshot.triggers, {
                chatText: getLatestChatMessageText(),
                editorText: this.editorText,
                characterName,
            });
            const editorTagsForGeneration = parsePrompt(triggerResult.replacedEditorText || this.editorText);
            const enabledLoris = (profileSnapshot.loras || []).map((lora) => ({ ...lora }));
            // Character-bound LoRAs: auto-enabled when the character has the switch on.
            for (const characterId of classifyCharacterIds) {
                const character = this.activeCharacter(characterId);
                if (!character || !character.autoApplyBoundLoras) continue;
                for (const bound of character.boundLoras || []) {
                    if (!bound?.name) continue;
                    const existing = enabledLoris.find((lora) => lora.name === bound.name || normalizeTagKey(lora.name) === normalizeTagKey(bound.name));
                    if (existing) {
                        existing.enabled = true;
                        existing.strengthModel = bound.strengthModel;
                        existing.strengthClip = bound.strengthClip;
                    } else {
                        enabledLoris.push({
                            id: `bound_${characterId}_${bound.name}`,
                            name: bound.name,
                            enabled: true,
                            strengthModel: bound.strengthModel ?? 1,
                            strengthClip: bound.strengthClip ?? 1,
                            trigger: bound.triggerWords || '',
                        });
                    }
                }
            }
            for (const name of triggerResult.enableLoraNames || []) {
                const match = enabledLoris.find((lora) => lora.name === name || normalizeTagKey(lora.name) === normalizeTagKey(name));
                if (match) match.enabled = true;
                else loraWarnings.push(`触发器想启用 LoRA「${name}」，但当前档案的 LoRA 列表里没有它。`);
            }
            loras = enabledLoris.filter((lora) => lora.enabled !== false && String(lora.name || '').trim());
            plan = planLoraApplication(workflow, loras);
            if (plan.error) loraWarnings.push(plan.error);
            const usageForLora = usage;
            let extraPromptLoraTags = [];
            const overflowSyntax = (plan.overflowLoras || []).map((lora) => buildLoraSyntax(lora));
            if (usageForLora.has('%loras%')) {
                lorasText = overflowSyntax.join(', ');
            } else if (profileSnapshot.fallbackPromptLoras) {
                extraPromptLoraTags = overflowSyntax;
            } else if (plan.overflowLoras?.length) {
                throw new Error(`有 ${plan.overflowLoras.length} 个 LoRA 没有足够的 LoRALoader 节点，且「节点不够时拼入提示词」已关闭。`);
            }
            assembled = assemblePrompts({
                fixedPreset: fixedSnapshot,
                editorTags: editorTagsForGeneration,
                loras,
                triggerResult,
                extraPromptLoraTags,
                fixLoraSyntax: profileSnapshot.fixLoraSyntax,
            });
        }
        if (!assembled.positive && usage.has('%prompt%')) {
            toast('最终正面提示词是空的，ComfyUI 可能只按负面词生成。', 'warning');
        }
        const placeholderContext = buildPlaceholderContext({
            positive: assembled.positive,
            negative: assembled.negative,
            model: gen.model,
            vae: gen.vae,
            clip: gen.clip,
            sampler: gen.sampler,
            scheduler: gen.scheduler,
            width,
            height,
            steps,
            cfg,
            seed: seedInfo.seed,
            lorasText,
        });
        let resolved;
        try {
            resolved = resolveWorkflow(workflow, placeholderContext, plan, { fixLoraSyntax: profileSnapshot.fixLoraSyntax });
        } catch (error) {
            throw new Error(`组装工作流失败：${error.message}`);
        }
        const warnings = [
            ...(workflowValidation.warnings || []),
            ...(resolved.warnings || []),
            ...(triggerResult.errors || []),
            ...loraWarnings,
        ];
        if (resolved.usage?.tokens?.length) {
            warnings.push(`工作流替换后仍有占位符：${resolved.usage.tokens.join(', ')}。ComfyUI 可能会把占位符当成字面量。`);
        }
        if (seedInfo.randomized) warnings.push(`种子为 -1，本次随机生成：${seedInfo.seed}。`);
        if (triggerResult.matches?.length) {
            warnings.push(`触发器命中 ${triggerResult.matches.length} 条规则。`);
        }
        for (const error of triggerResult.errors || []) {
            toast(error, 'warning', { title: '触发器规则有错误' });
        }
        const client = this.ensureClient();
        if (!client) throw new Error('ComfyUI API 地址无效，无法提交生成。');
        const nodeMap = Object.fromEntries(Object.entries(resolved.workflow).map(([id, node]) => [id, node.class_type]));
        const jobMeta = { stage: '排队中', promptId: '', startedAt: Date.now(), seed: seedInfo.seed };
        this.liveProgress = { stage: '已加入队列', percent: 0, active: true, error: false, aborted: false };
        this.updateProgressUI();
        this.updateQueueBadgeOnly();
        const job = this.queue.enqueue(async (signal, meta) => {
            this.setLiveProgress('提交 ComfyUI 任务', 0);
            const submitted = await client.submitPrompt(resolved.workflow, { signal });
            meta.promptId = submitted.promptId;
            this.setLiveProgress('已提交，等待执行', 0);
            const historyEntry = await client.waitForPrompt(submitted.promptId, {
                nodeMap,
                timeoutSec,
                signal,
                onStage: (stage) => this.setLiveProgress(stage),
                onProgress: (progress) => this.setLiveProgress(
                    progress.node ? `采样 ${progress.percent}% · 节点 #${progress.node}` : `采样 ${progress.percent}%`,
                    progress.percent,
                ),
                onWsFallback: (info) => {
                    toast(info.reason, 'warning', {
                        title: '实时进度已降级',
                        hint: '出图本身不受影响；完成后可通过 /history 取得结果。',
                    });
                },
            });
            this.setLiveProgress('读取图片', 99);
            const outputImages = extractOutputImages(historyEntry);
            if (!outputImages.length) {
                throw new Error('ComfyUI 执行完成，但历史记录里没有 SaveImage 输出。确认工作流包含 SaveImage 节点。');
            }
            const images = [];
            const imageWarnings = [];
            for (const info of outputImages) {
                try {
                    const blob = await client.getViewBlob(info, { signal });
                    const thumbBlob = blob ? await createImageThumbnail(blob).catch(() => null) : null;
                    images.push({ ...info, blob, thumbBlob, mime: blob.type || 'image/png' });
                } catch (error) {
                    if (error instanceof CancelledError) throw error;
                    imageWarnings.push(`读取图片 ${info.filename} 失败：${error.message}`);
                }
            }
            if (!images.length) throw new Error('ComfyUI 已出图，但所有图片都读取失败。检查 /view 是否被跨域拦截。');
            const durationMs = Date.now() - meta.startedAt;
            const record = {
                id: makeId('hist'),
                createdAt: Date.now(),
                promptId: submitted.promptId,
                profileName: profileSnapshot.name,
                workflowName: workflowRecord.name,
                workflowId: profileSnapshot.workflowId,
                fixedPresetId: profileSnapshot.fixedPresetId,
                positive: assembled.positive,
                negative: assembled.negative,
                editorText: this.editorText,
                seed: seedInfo.seed,
                gen: { ...deepClone(gen), seed: seedInfo.seed },
                loras: loras.map((lora) => ({
                    name: lora.name,
                    enabled: lora.enabled !== false,
                    strengthModel: lora.strengthModel,
                    strengthClip: lora.strengthClip,
                    trigger: lora.trigger,
                })),
                triggerHits: triggerResult.matches?.map((match) => match.rule.name) || [],
                triggerDetails: triggerResult.matches?.map((match) => ({
                    name: match.rule.name,
                    source: match.source,
                    pattern: match.pattern,
                    action: match.rule.action,
                })) || [],
                warnings: [...warnings, ...imageWarnings],
                mode: isOutfitOnly ? 'outfit-only' : 'standard',
                outfitId: isOutfitOnly && options.outfitId ? String(options.outfitId) : '',
                characterIds: isOutfitOnly ? [] : classifyCharacterIds,
                outfitIds: isOutfitOnly && options.outfitId ? [String(options.outfitId)] : [],
                images: images.map((image) => ({
                    filename: image.filename,
                    subfolder: image.subfolder,
                    type: image.type,
                    mime: image.mime,
                    blob: image.blob,
                    thumbBlob: image.thumbBlob || null,
                })),
                durationMs,
                status: 'success',
            };
            let savedRecord = record;
            let historyError = '';
            let imagesDropped = false;
            try {
                const saved = await addHistory(record);
                savedRecord = saved.record;
                imagesDropped = saved.imagesDropped;
                if (imagesDropped) imageWarnings.push('浏览器配额不足，历史中的图片被省略；本次预览图仍可用。');
            } catch (error) {
                historyError = error.message;
                console.error('[CPS] history save failed', error);
            }
            return {
                record: savedRecord,
                images,
                positive: assembled.positive,
                negative: assembled.negative,
                seed: seedInfo.seed,
                durationMs,
                warnings: [...warnings, ...imageWarnings, ...(historyError ? [`历史记录保存失败：${historyError}`] : [])],
                historyError,
                imagesDropped,
                jobMeta,
            };
        }, jobMeta);
        job.promise
            .then((result) => this.onGenerationSuccess(result, options))
            .catch((error) => this.onGenerationError(error, options));
        toast('任务已加入出图队列。', 'info', {
            hint: `seed ${seedInfo.seed} · 队列上限 ${this.queue.concurrency}`,
        });
    }

    async onGenerationSuccess(result, options = {}) {
        const isOutfitOnly = options?.mode === 'outfit-only' || result?.record?.mode === 'outfit-only';
        if (!result.historyError) this.historyCount += 1;
        this.liveProgress = { stage: '出图完成', percent: 100, active: false, error: false, aborted: false };
        if (!isOutfitOnly) {
            this.previewResult = result;
            this.revokePreviewUrls();
            this.previewUrls = (result.images || []).map((image) => {
                try {
                    return image.blob ? URL.createObjectURL(image.blob) : '';
                } catch {
                    return '';
                }
            });
            this.renderPreview();
        }
        this.updateProgressUI();
        this.updateStorageCountsUI();
        const warning = result.historyError
            ? `历史记录未保存：${result.historyError}`
            : result.imagesDropped
                ? '图片因浏览器存储配额被省略，本次预览仍可用。'
                : '';
        toast(`出图完成 · seed ${result.seed} · ${formatDuration(result.durationMs)}`, 'success', { hint: warning });
        if (!isOutfitOnly) {
            setUiState({ previewCollapsed: false });
            this.applyShellState();
            if (this.uiState().activeTab === 'workbench') {
                this.root?.querySelector('#cps-preview-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
        if (!isOutfitOnly) {
            this.pendingClassifyCharacterIds = [];
            await this.refreshHistoryCache().catch(() => {});
            if (this.uiState().activeTab === 'wardrobe') {
                await this.reloadWardrobeData().catch(() => {});
                this.renderWardrobe();
            } else {
                this.renderQuickWorkbench();
            }
        }
        if (typeof options?.onSuccess === 'function') {
            try {
                await options.onSuccess(result);
            } catch (callbackError) {
                console.error('[CPS] generation onSuccess callback failed', callbackError);
            }
        }
    }

    onGenerationError(error, options = {}) {
        const cancelled = error instanceof CancelledError || error?.name === 'CancelledError';
        this.liveProgress = {
            stage: cancelled ? '已中止' : '生成失败',
            percent: this.liveProgress?.percent || 0,
            active: false,
            error: !cancelled,
            aborted: cancelled,
        };
        this.lastError = error?.message || String(error);
        this.updateProgressUI();
        this.updateQueueBadgeOnly();
        if (typeof options?.onError === 'function') {
            try {
                options.onError(error);
            } catch (callbackError) {
                console.error('[CPS] generation onError callback failed', callbackError);
            }
        }
        if (cancelled) {
            toast('生成任务已中止。', 'info');
            return;
        }
        const { message, hint } = describeError(error);
        toast(message, 'error', {
            title: '出图失败',
            hint: hint || (error instanceof ComfyUiError ? '检查工作流节点、模型文件名和 ComfyUI 控制台。' : ''),
        });
    }

    async abortGeneration() {
        const stats = this.queue?.stats?.();
        if (!stats || stats.total === 0) {
            toast('当前没有排队或执行中的任务。', 'info');
            return;
        }
        const active = this.queue.getActiveMeta();
        const promptIds = active.map((entry) => entry.meta?.promptId).filter(Boolean);
        const pendingCount = this.queue.cancelAllPending();
        let interruptError = '';
        if (active.length) {
            const client = this.ensureClient({ silent: true });
            if (client) {
                if (promptIds.length) await client.deleteQueuedPrompts(promptIds).catch(() => false);
                try {
                    await client.interrupt();
                } catch (error) {
                    interruptError = describeError(error).message;
                }
            }
            this.queue.cancelActive();
        }
        this.liveProgress = {
            stage: '已中止',
            percent: this.liveProgress?.percent || 0,
            active: false,
            error: false,
            aborted: true,
        };
        this.updateProgressUI();
        this.updateQueueBadgeOnly();
        toast(`已中止 ${active.length} 个执行中任务，清空 ${pendingCount} 个前端排队任务。`, interruptError ? 'warning' : 'success', {
            hint: interruptError ? `中止接口调用失败：${interruptError}` : '',
        });
    }

    /* ------------------------------------------------------------------ */
    /* Result actions + prompt detail                                      */
    /* ------------------------------------------------------------------ */

    previewImage(index = 0) {
        const images = this.previewResult?.images || [];
        return images[index] || images[0] || null;
    }

    async sendPreviewToChat() {
        const image = this.previewImage(0);
        const record = this.previewResult?.record;
        if (!image?.blob) {
            toast('预览图片缓存不可用，无法发送。可以重新生成或下载。', 'error');
            return;
        }
        await this.withBusy('发送到酒馆聊天', async () => {
            const result = await sendImageToChat({
                blob: image.blob,
                prompt: record?.positive || '',
                negative: record?.negative || '',
                title: record?.profileName || 'ComfyUI',
            });
            toast('图片已插入当前聊天。', 'success', { hint: result.path });
        });
    }

    downloadPreviewImage(index = 0) {
        const image = this.previewImage(index);
        if (!image?.blob) {
            toast('图片缓存不可用，无法下载。请查看历史或重新生成。', 'error');
            return;
        }
        const name = renameDownload(image.filename || 'comfy-output.png', this.previewResult?.record?.positive || '');
        downloadBlob(name, image.blob);
        toast('图片下载已开始。', 'success');
    }

    openPromptDetails() {
        const record = this.previewResult?.record;
        if (!record) {
            toast('还没有可查看的出图结果。', 'info');
            return;
        }
        const modal = this.openAppDialog({
            title: '最终组装提示词',
            subtitle: `seed ${record.seed} · ${record.gen?.width}×${record.gen?.height} · ${record.workflowName}`,
            wide: true,
            body: `
                <div class="cps-prompt-detail">
                    <div class="cps-prompt-detail-block">
                        <div class="cps-inline-actions"><b>正面提示词</b><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-copy-kind="positive"><i class="fa-solid fa-copy"></i>复制</button></div>
                        <textarea class="cps-code-editor" readonly id="cps-detail-positive">${htmlValue(record.positive || '')}</textarea>
                    </div>
                    <div class="cps-prompt-detail-block">
                        <div class="cps-inline-actions"><b>负面提示词</b><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-copy-kind="negative"><i class="fa-solid fa-copy"></i>复制</button></div>
                        <textarea class="cps-code-editor" readonly id="cps-detail-negative">${htmlValue(record.negative || '')}</textarea>
                    </div>
                    <div class="cps-result-meta">
                        <span class="cps-pill cps-pill-accent">seed ${htmlValue(record.seed)}</span>
                        ${record.loras?.filter((lora) => lora.enabled).map((lora) => `<span class="cps-pill">LoRA ${htmlValue(lora.name)} · ${htmlValue(lora.strengthModel)}</span>`).join('') || '<span class="cps-meta">没有启用 LoRA</span>'}
                    </div>
                    ${record.triggerHits?.length ? `<div class="cps-prompt-detail-block"><b>触发器命中</b><p>${record.triggerHits.map((name) => htmlValue(name)).join(' / ')}</p></div>` : ''}
                    ${record.warnings?.length ? `<div class="cps-inline-warning">${record.warnings.map((warning) => `<span>${htmlValue(warning)}</span>`).join('')}</div>` : ''}
                </div>`,
        });
        modal.body.querySelectorAll('[data-copy-kind]').forEach((button) => {
            button.addEventListener('click', async () => {
                const kind = button.dataset.copyKind;
                const text = kind === 'positive' ? record.positive : record.negative;
                const ok = await copyText(text || '');
                toast(ok ? '提示词已复制。' : '复制失败，请手动选择。', ok ? 'success' : 'error');
            });
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-primary';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        footer.appendChild(close);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    }

    /* ------------------------------------------------------------------ */
    /* History                                                             */
    /* ------------------------------------------------------------------ */

    async openHistory() {
        this.setBusy(true, '读取历史记录');
        let records = [];
        try {
            records = await getHistory();
            this.historyCount = records.length;
            this.updateStorageCountsUI();
        } catch (error) {
            this.reportError(error, '读取历史失败');
            return;
        } finally {
            this.setBusy(false, '读取历史记录');
        }
        if (!this.characters?.length && !this.outfits?.length) {
            await this.reloadWardrobeData().catch(() => {});
        }
        let filter = this.historyFilter || this.uiState().historyCharacterFilter || 'all';
        this.historyFilter = filter;
        let urls = [];
        const revoke = () => {
            for (const url of urls) {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    // ignore
                }
            }
            urls = [];
        };
        const matchesFilter = (record, value) => {
            const charIds = Array.isArray(record.characterIds) ? record.characterIds : [];
            const outfitIds = Array.isArray(record.outfitIds) ? record.outfitIds : [];
            if (value === 'all') return true;
            if (value === 'outfit') return outfitIds.length > 0;
            if (value === 'unclassified') return !charIds.length && !outfitIds.length;
            if (String(value).startsWith('char:')) return charIds.includes(String(value).slice(5));
            return true;
        };
        const filterBarHtml = () => {
            const chars = this.characters || [];
            const chips = [
                { value: 'all', label: '全部' },
                ...chars.map((character) => ({ value: `char:${character.id}`, label: character.name })),
                { value: 'outfit', label: '服装静物' },
                { value: 'unclassified', label: '未归类' },
            ];
            return chips.map((chip) => `<button type="button" class="cps-history-filter-chip ${filter === chip.value ? 'is-active' : ''}" data-history-filter="${htmlValue(chip.value)}">${htmlValue(chip.label)}</button>`).join('');
        };
        const modal = this.openAppDialog({
            title: '生图历史',
            subtitle: `${records.length} 条记录 · 图片缓存保存在当前浏览器的 IndexedDB`,
            wide: true,
            extraClass: 'cps-history-dialog',
            onClose: () => {
                revoke();
                if (this.historyModal === modal) this.historyModal = null;
            },
            body: records.length
                ? `<div class="cps-history-toolbar">
                        <div class="cps-history-filter-label"><i class="fa-solid fa-filter"></i><span>按角色筛选</span></div>
                        <div class="cps-history-filter-bar" id="cps-history-filter-bar">${filterBarHtml()}</div>
                    </div>
                    <div class="cps-history-grid" id="cps-history-grid"></div>`
                : `<div class="cps-preview-empty"><div class="cps-preview-empty-mark"><i class="fa-solid fa-clock-rotate-left"></i></div><div><b>还没有生图历史</b><p>成功出图后会自动保存提示词、参数、种子和图片缩略图。</p></div></div>`,
        });
        this.historyModal = modal;
        const grid = modal.body.querySelector('#cps-history-grid');
        const renderGrid = () => {
            if (!grid) return;
            revoke();
            const chars = this.characters || [];
            if (String(filter).startsWith('char:') && !chars.some((character) => `char:${character.id}` === filter)) {
                filter = 'all';
                this.historyFilter = 'all';
            }
            const bar = modal.body.querySelector('#cps-history-filter-bar');
            if (bar) bar.innerHTML = filterBarHtml();
            const filtered = records.filter((record) => matchesFilter(record, filter));
            if (!filtered.length) {
                grid.innerHTML = `<div class="cps-inline-empty cps-inline-empty-sm"><i class="fa-solid fa-images"></i>这个筛选条件下还没有历史图片。</div>`;
                return;
            }
            grid.innerHTML = filtered.map((record) => {
                const image = record.images?.[0];
                const source = image?.thumbBlob || image?.blob;
                let url = '';
                if (source) {
                    try {
                        url = URL.createObjectURL(source);
                        urls.push(url);
                    } catch {
                        url = '';
                    }
                }
                const charNames = (record.characterIds || [])
                    .map((id) => chars.find((character) => character.id === id)?.name)
                    .filter(Boolean);
                const isOutfit = (record.outfitIds || []).length > 0;
                const tags = [];
                if (charNames.length) tags.push(`<span class="cps-pill cps-pill-char">${htmlValue(charNames.join(' × '))}</span>`);
                if (isOutfit) tags.push('<span class="cps-pill">服装静物</span>');
                if (!charNames.length && !isOutfit) tags.push('<span class="cps-pill">未归类</span>');
                return `
                    <button type="button" class="cps-history-card" data-history-id="${htmlValue(record.id)}">
                        <div class="cps-history-thumb">
                            ${url ? `<img src="${htmlValue(url)}" alt="历史图片" loading="lazy">` : '<span><i class="fa-solid fa-image-slash"></i>无图片缓存</span>'}
                        </div>
                        <div class="cps-history-copy">
                            <b>${htmlValue(record.workflowName || '出图')} · seed ${htmlValue(record.seed)}</b>
                            <span class="cps-meta">${htmlValue(formatDateTime(record.createdAt))} · ${htmlValue(formatDuration(record.durationMs))} · ${htmlValue(record.profileName || '')}</span>
                            <span class="cps-history-tags">${tags.join('')}</span>
                            <span class="cps-history-prompt">${htmlValue(String(record.positive || '').slice(0, 100))}</span>
                        </div>
                    </button>`;
            }).join('');
        };
        if (records.length) {
            renderGrid();
            modal.body.addEventListener('click', (event) => {
                const filterBtn = event.target.closest('[data-history-filter]');
                if (filterBtn) {
                    filter = filterBtn.dataset.historyFilter || 'all';
                    this.historyFilter = filter;
                    setUiState({ historyCharacterFilter: filter });
                    renderGrid();
                    return;
                }
                const card = event.target.closest('[data-history-id]');
                if (!card) return;
                const record = records.find((item) => item.id === card.dataset.historyId);
                if (record) {
                    this.openHistoryDetail(record, {
                        onChanged: async () => {
                            records = await getHistory();
                            this.historyCount = records.length;
                            await this.reloadWardrobeData().catch(() => {});
                            renderGrid();
                        },
                    });
                }
            });
        }
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'cps-btn cps-btn-danger-outline';
        clear.innerHTML = '<i class="fa-solid fa-broom"></i>清空全部历史';
        clear.disabled = !records.length;
        clear.addEventListener('click', async () => {
            const confirmed = await confirmDialog({
                title: '清空生图历史',
                message: '会删除全部历史参数和图片缓存。当前预览不受影响。',
                confirmText: '清空历史',
                danger: true,
            });
            if (!confirmed) return;
            await clearHistory();
            this.historyCount = 0;
            this.updateStorageCountsUI();
            await this.reloadWardrobeData().catch(() => {});
            modal.close();
            toast('生图历史已清空。', 'success');
        });
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-primary';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        footer.append(clear, close);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    }

    async ensureHistoryImage(record, index = 0) {
        const image = record?.images?.[index] || record?.images?.[0];
        if (image?.blob) return image;
        if (!image?.filename) return null;
        const client = this.ensureClient({ silent: true });
        if (!client) return null;
        try {
            const blob = await client.getViewBlob(image);
            image.blob = blob;
            image.mime = blob.type || image.mime || 'image/png';
            return image;
        } catch {
            return null;
        }
    }

    async openHistoryDetail(record, options = {}) {
        if (!this.characters?.length && !this.outfits?.length) {
            await this.reloadWardrobeData().catch(() => {});
        }
        let imageUrl = '';
        const first = record.images?.[0];
        if (first?.blob) {
            try {
                imageUrl = URL.createObjectURL(first.blob);
            } catch {
                imageUrl = '';
            }
        }
        const contextCharacter = options.contextCharacterId ? this.activeCharacter(options.contextCharacterId) : null;
        const classifyHtml = () => {
            const names = (record.characterIds || [])
                .map((id) => this.activeCharacter(id)?.name)
                .filter(Boolean);
            const pills = [];
            if (names.length) pills.push(...names.map((name) => `<span class="cps-pill cps-pill-char">${htmlValue(name)}</span>`));
            if ((record.outfitIds || []).length) pills.push('<span class="cps-pill">服装静物</span>');
            if (!pills.length) pills.push('<span class="cps-meta">未归类（仅总图库）</span>');
            return `<span class="cps-meta">归类：</span>${pills.join('')}`;
        };
        const modal = this.openAppDialog({
            title: '历史详情',
            subtitle: `${record.profileName || ''} · ${record.workflowName || ''} · ${formatDateTime(record.createdAt)}`,
            wide: true,
            onClose: () => {
                if (imageUrl) URL.revokeObjectURL(imageUrl);
            },
            body: `
                <div class="cps-history-detail">
                    <div class="cps-history-detail-image">
                        ${imageUrl ? `<img src="${htmlValue(imageUrl)}" alt="历史生成结果">` : '<div class="cps-image-missing"><i class="fa-solid fa-image-slash"></i>图片缓存不可用</div>'}
                    </div>
                    <div class="cps-history-detail-copy">
                        <div class="cps-result-meta" id="cps-history-classify">${classifyHtml()}</div>
                        <div class="cps-result-meta">
                            <span class="cps-pill cps-pill-accent">seed ${htmlValue(record.seed)}</span>
                            <span class="cps-pill">${htmlValue(record.gen?.width)}×${htmlValue(record.gen?.height)}</span>
                            <span class="cps-pill">${htmlValue(record.gen?.steps)} 步 · CFG ${htmlValue(record.gen?.cfg)}</span>
                            <span class="cps-pill">${htmlValue(record.gen?.sampler)} / ${htmlValue(record.gen?.scheduler)}</span>
                            ${record.durationMs ? `<span class="cps-meta">耗时 ${htmlValue(formatDuration(record.durationMs))}</span>` : ''}
                        </div>
                        <div class="cps-prompt-detail-block"><b>正面提示词</b><textarea class="cps-code-editor" readonly>${htmlValue(record.positive || '')}</textarea></div>
                        <div class="cps-prompt-detail-block"><b>负面提示词</b><textarea class="cps-code-editor" readonly>${htmlValue(record.negative || '')}</textarea></div>
                        <div class="cps-result-meta">
                            ${record.loras?.filter((lora) => lora.enabled).map((lora) => `<span class="cps-pill">LoRA ${htmlValue(lora.name)} · ${htmlValue(lora.strengthModel)}</span>`).join('') || '<span class="cps-meta">没有启用 LoRA</span>'}
                        </div>
                        ${record.triggerHits?.length ? `<div class="cps-meta">触发器：${htmlValue(record.triggerHits.join(', '))}</div>` : ''}
                        ${record.warnings?.length ? `<div class="cps-inline-warning">${record.warnings.map((warning) => `<span>${htmlValue(warning)}</span>`).join('')}</div>` : ''}
                    </div>
                </div>`,
        });
        const refreshClassify = () => {
            const box = modal.body.querySelector('#cps-history-classify');
            if (box) box.innerHTML = classifyHtml();
        };
        const afterMutate = async () => {
            await this.refreshHistoryCache().catch(() => {});
            await this.reloadWardrobeData().catch(() => {});
            if (this.uiState().activeTab === 'wardrobe') this.renderWardrobe();
            refreshClassify();
            if (typeof options.onChanged === 'function') {
                try {
                    await options.onChanged(record);
                } catch {
                    // ignore
                }
            }
        };
        const persistRecord = async (patch = {}) => {
            Object.assign(record, patch);
            const saved = await addHistory(record);
            if (saved?.record) Object.assign(record, saved.record);
            await afterMutate();
        };
        const openClassifyDialog = () => {
            if (!this.characters?.length) {
                toast('还没有角色预设，先新建或提取角色。', 'info');
                return;
            }
            const selected = new Set(record.characterIds || []);
            const picker = this.openAppDialog({
                title: '归类到角色',
                subtitle: '可多选；同一条历史会同时出现在多位角色的角色图库中，总图库仍只保留这一条记录。',
                body: `<div class="cps-quick-classify-picker">${this.characters.map((character) => `<label class="cps-check"><input type="checkbox" class="cps-history-classify-check" value="${htmlValue(character.id)}" ${selected.has(character.id) ? 'checked' : ''}><span><b>${htmlValue(character.name)}</b> · ${htmlValue(genderLabel(character.gender))}</span></label>`).join('')}</div>`,
            });
            const actions = document.createElement('div');
            actions.className = 'cps-form-actions';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'cps-btn cps-btn-ghost';
            cancel.textContent = '取消';
            cancel.addEventListener('click', () => picker.close());
            const confirm = document.createElement('button');
            confirm.type = 'button';
            confirm.className = 'cps-btn cps-btn-primary';
            confirm.textContent = '保存归类';
            confirm.addEventListener('click', async () => {
                const ids = Array.from(picker.body.querySelectorAll('.cps-history-classify-check:checked')).map((input) => input.value);
                picker.close();
                await persistRecord({ characterIds: ids });
                toast(ids.length ? `已归类到 ${ids.length} 个角色。` : '已取消全部角色归类（仍保留在总图库）。', 'success');
            });
            actions.append(cancel, confirm);
            picker.footer.appendChild(actions);
            picker.footer.hidden = false;
        };
        const pickCharacterForCover = () => {
            if (contextCharacter && this.activeCharacter(contextCharacter.id)) {
                return Promise.resolve(contextCharacter.id);
            }
            if (!this.characters?.length) {
                toast('还没有角色预设。', 'info');
                return Promise.resolve('');
            }
            return new Promise((resolve) => {
                let settled = false;
                const finish = (value) => {
                    if (settled) return;
                    settled = true;
                    resolve(value);
                };
                const picker = this.openAppDialog({
                    title: '设为角色封面',
                    subtitle: '选择要使用这张图作为封面的角色。',
                    onClose: () => finish(''),
                    body: `<label class="cps-field"><span>角色</span><select id="cps-history-cover-character" class="cps-input cps-select">${this.characters.map((character) => `<option value="${htmlValue(character.id)}">${htmlValue(character.name)}</option>`).join('')}</select></label>`,
                });
                const actions = document.createElement('div');
                actions.className = 'cps-form-actions';
                const cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'cps-btn cps-btn-ghost';
                cancel.textContent = '取消';
                cancel.addEventListener('click', () => picker.close());
                const confirm = document.createElement('button');
                confirm.type = 'button';
                confirm.className = 'cps-btn cps-btn-primary';
                confirm.textContent = '设为封面';
                confirm.addEventListener('click', () => {
                    const id = picker.body.querySelector('#cps-history-cover-character')?.value || '';
                    finish(id);
                    picker.close();
                });
                actions.append(cancel, confirm);
                picker.footer.appendChild(actions);
                picker.footer.hidden = false;
            });
        };
        const pickOutfitForPreview = () => {
            if (!this.outfits?.length) {
                toast('衣柜里还没有服装预设。', 'info');
                return Promise.resolve('');
            }
            return new Promise((resolve) => {
                let settled = false;
                const finish = (value) => {
                    if (settled) return;
                    settled = true;
                    resolve(value);
                };
                const picker = this.openAppDialog({
                    title: '设为服装预览图',
                    subtitle: '选择要使用这张图作为预览图的服装。',
                    onClose: () => finish(''),
                    body: `<label class="cps-field"><span>服装</span><select id="cps-history-preview-outfit" class="cps-input cps-select">${this.outfits.map((outfit) => `<option value="${htmlValue(outfit.id)}">${htmlValue(outfit.name)} · ${htmlValue(outfitPartLabel(outfit.category))}</option>`).join('')}</select></label>`,
                });
                const actions = document.createElement('div');
                actions.className = 'cps-form-actions';
                const cancel = document.createElement('button');
                cancel.type = 'button';
                cancel.className = 'cps-btn cps-btn-ghost';
                cancel.textContent = '取消';
                cancel.addEventListener('click', () => picker.close());
                const confirm = document.createElement('button');
                confirm.type = 'button';
                confirm.className = 'cps-btn cps-btn-primary';
                confirm.textContent = '设为预览图';
                confirm.addEventListener('click', () => {
                    const id = picker.body.querySelector('#cps-history-preview-outfit')?.value || '';
                    finish(id);
                    picker.close();
                });
                actions.append(cancel, confirm);
                picker.footer.appendChild(actions);
                picker.footer.hidden = false;
            });
        };
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions cps-form-actions-left cps-history-detail-actions';
        const reuse = document.createElement('button');
        reuse.type = 'button';
        reuse.className = 'cps-btn cps-btn-primary';
        reuse.innerHTML = '<i class="fa-solid fa-rotate-right"></i>复现参数';
        reuse.addEventListener('click', async () => {
            await this.reuseHistoryRecord(record);
            modal.close();
        });
        const classify = document.createElement('button');
        classify.type = 'button';
        classify.className = 'cps-btn cps-btn-ghost';
        classify.dataset.historyAction = 'classify';
        classify.innerHTML = '<i class="fa-solid fa-tags"></i>归类到角色';
        classify.addEventListener('click', () => openClassifyDialog());
        const cover = document.createElement('button');
        cover.type = 'button';
        cover.className = 'cps-btn cps-btn-ghost';
        cover.dataset.historyAction = 'set-character-cover';
        cover.innerHTML = '<i class="fa-solid fa-image"></i>设为角色封面';
        cover.addEventListener('click', async () => {
            const characterId = await pickCharacterForCover();
            if (!characterId) return;
            const character = this.activeCharacter(characterId);
            if (!character) return;
            const updated = normalizeCharacter({
                ...character,
                coverHistoryId: record.id,
                coverBlob: null,
                coverThumbBlob: null,
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(updated);
            const ids = Array.isArray(record.characterIds) ? [...record.characterIds] : [];
            if (!ids.includes(characterId)) await persistRecord({ characterIds: [...ids, characterId] });
            else await afterMutate();
            toast(`已设为「${character.name}」的封面。`, 'success');
        });
        const preview = document.createElement('button');
        preview.type = 'button';
        preview.className = 'cps-btn cps-btn-ghost';
        preview.dataset.historyAction = 'set-outfit-preview';
        preview.innerHTML = '<i class="fa-solid fa-shirt"></i>设为服装预览图';
        preview.addEventListener('click', async () => {
            const outfitId = await pickOutfitForPreview();
            if (!outfitId) return;
            const outfit = this.outfits.find((item) => item.id === outfitId);
            if (!outfit) return;
            const updated = normalizeOutfit({
                ...outfit,
                previewHistoryId: record.id,
                previewBlob: null,
                previewThumbBlob: null,
                updatedAt: new Date().toISOString(),
            });
            await saveOutfit(updated);
            await afterMutate();
            toast(`已设为服装「${outfit.name}」的预览图。`, 'success');
        });
        const send = document.createElement('button');
        send.type = 'button';
        send.className = 'cps-btn cps-btn-ghost';
        send.innerHTML = '<i class="fa-solid fa-comment"></i>发送到当前聊天';
        send.addEventListener('click', async () => {
            this.setBusy(true, '发送历史图片');
            try {
                const image = await this.ensureHistoryImage(record, 0);
                if (!image?.blob) throw new Error('历史图片缓存已不可用，无法发送。');
                await sendImageToChat({
                    blob: image.blob,
                    prompt: record.positive || '',
                    negative: record.negative || '',
                    title: record.profileName || 'ComfyUI',
                });
                toast('历史图片已插入当前聊天。', 'success');
            } catch (error) {
                this.reportError(error, '发送历史图片失败');
            } finally {
                this.setBusy(false, '发送历史图片');
            }
        });
        const download = document.createElement('button');
        download.type = 'button';
        download.className = 'cps-btn cps-btn-ghost';
        download.innerHTML = '<i class="fa-solid fa-download"></i>下载图片';
        download.addEventListener('click', async () => {
            const image = await this.ensureHistoryImage(record, 0);
            if (!image?.blob) {
                toast('历史图片缓存不可用，无法下载。', 'error');
                return;
            }
            downloadBlob(renameDownload(image.filename || 'history.png', record.positive || ''), image.blob);
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'cps-btn cps-btn-danger-outline';
        remove.innerHTML = '<i class="fa-solid fa-trash-can"></i>删除这条';
        remove.addEventListener('click', async () => {
            const confirmed = await confirmDialog({
                title: '删除历史记录',
                message: '删除这条历史及其图片缓存？这个操作不能撤销。',
                confirmText: '删除',
                danger: true,
            });
            if (!confirmed) return;
            await deleteHistory(record.id);
            this.historyCount = Math.max(0, this.historyCount - 1);
            this.updateStorageCountsUI();
            await this.refreshHistoryCache().catch(() => {});
            await this.reloadWardrobeData().catch(() => {});
            if (this.uiState().activeTab === 'wardrobe') this.renderWardrobe();
            modal.close();
            this.historyModal?.close();
            setTimeout(() => this.openHistory(), 180);
            toast('历史记录已删除。', 'success');
        });
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-ghost';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        footer.append(reuse, classify, cover, preview);
        if (contextCharacter) {
            const removeFromCharacter = document.createElement('button');
            removeFromCharacter.type = 'button';
            removeFromCharacter.className = 'cps-btn cps-btn-danger-outline';
            removeFromCharacter.dataset.historyAction = 'remove-from-character';
            removeFromCharacter.innerHTML = `<i class="fa-solid fa-user-minus"></i>从「${htmlValue(contextCharacter.name)}」移出归类`;
            removeFromCharacter.addEventListener('click', async () => {
                const ids = (record.characterIds || []).filter((id) => id !== contextCharacter.id);
                await persistRecord({ characterIds: ids });
                if (contextCharacter.coverHistoryId === record.id) {
                    const fresh = this.activeCharacter(contextCharacter.id);
                    if (fresh) {
                        await saveCharacter(normalizeCharacter({ ...fresh, coverHistoryId: '', updatedAt: new Date().toISOString() }));
                        await this.reloadWardrobeData().catch(() => {});
                        if (this.uiState().activeTab === 'wardrobe') this.renderWardrobe();
                    }
                }
                toast(`已从「${contextCharacter.name}」移出归类（总图库原图仍保留）。`, 'success');
                modal.close();
            });
            footer.appendChild(removeFromCharacter);
        }
        footer.append(send, download, remove, close);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    }

    async reuseHistoryRecord(record) {
        const confirmed = await confirmDialog({
            title: '复现参数',
            message: '会把这条历史的提示词、生成参数、LoRA 和绑定的工作流读回当前配置档案，然后由你点「一键生成」。当前档案的这些参数会被覆盖。',
            confirmText: '载入到当前档案',
        });
        if (!confirmed) return;
        const profile = this.currentProfile();
        if (!profile) return;
        this.setEditorText(record.editorText || record.positive || '');
        profile.gen = {
            ...(profile.gen || {}),
            ...(deepClone(record.gen) || {}),
            seed: record.seed,
        };
        if (record.workflowId && getWorkflows()[record.workflowId]) {
            profile.workflowId = record.workflowId;
        }
        if (record.fixedPresetId && getFixedPresets()[record.fixedPresetId]) {
            profile.fixedPresetId = record.fixedPresetId;
        }
        profile.loras = (record.loras || []).map((lora) => ({
            id: makeId('lora'),
            name: lora.name,
            enabled: lora.enabled !== false,
            strengthModel: Number(lora.strengthModel) || 1,
            strengthClip: Number(lora.strengthClip) || 1,
            trigger: lora.trigger || '',
        }));
        saveSettingsSoon();
        this.ensureClient({ silent: true });
        this.renderSettings({ preserveScroll: true });
        this.switchTab('workbench');
        this.renderSettings({ preserveScroll: true });
        toast('历史参数已载入当前档案。点「一键生成」重新出图。', 'success', {
            hint: '如果这条历史的工作流已被删除，会保留当前档案原来的工作流。',
        });
    }

    /* ------------------------------------------------------------------ */
    /* Backup / restore                                                    */
    /* ------------------------------------------------------------------ */

    /* ------------------------------------------------------------------ */
    /* Character presets & wardrobe                                        */
    /* ------------------------------------------------------------------ */

    refreshActiveStCard({ silent = true } = {}) {
        return this.handleStCardChanged(null, { silent });
    }

    /**
     * Updates the active SillyTavern card and reacts to card / chat switches:
     *  - in "current card" scope the gallery refreshes to the new card's cast
     *  - a detail page belonging to the previous card returns to the gallery
     */
    handleStCardChanged(nextInfo = null, { silent = false } = {}) {
        const prev = this.activeStCard || { cardKey: '' };
        const info = nextInfo || getActiveStCardInfo();
        this.activeStCard = info;
        const changed = String(prev.cardKey || '') !== String(info.cardKey || '');
        if (changed) {
            const ui = this.uiState();
            const active = this.activeCharacter(ui.activeCharacterId);
            if (active && characterBoundCardKey(active) !== info.cardKey) {
                setUiState({ activeCharacterId: '' });
                this.mixOutfitIds.clear();
                this.mixPreviewCollapsed = false;
                this.mixPreviewForcedOpen = false;
            }
        }
        if (!silent && changed && this.root && !this.root.hidden && this.uiState().activeTab === 'wardrobe') {
            this.renderWardrobe();
        }
        return changed;
    }

    characterScopeState() {
        const ui = this.uiState();
        const info = this.activeStCard || getActiveStCardInfo();
        const currentKey = String(info.cardKey || '');
        const requested = ui.characterCardScope === 'all' ? 'all' : 'current';
        const scope = requested === 'current' && currentKey ? 'current' : 'all';
        const currentCount = currentKey
            ? this.characters.filter((character) => characterBoundCardKey(character) === currentKey).length
            : 0;
        return {
            info,
            currentKey,
            requested,
            scope,
            currentCount,
            allCount: this.characters.length,
            unboundCount: countUnboundCharacters(this.characters),
        };
    }

    activeCharacter(id = '') {
        return (this.characters || []).find((character) => character.id === id) || null;
    }

    async bindAllUnboundCharactersFlow() {
        const info = this.activeStCard || getActiveStCardInfo();
        if (!info.cardKey) {
            toast('当前没有打开的酒馆角色卡，无法归入。', 'info');
            return;
        }
        const unbound = this.characters.filter((character) => !characterBoundCardKey(character));
        if (!unbound.length) {
            toast('没有未绑定的旧角色。', 'info');
            return;
        }
        const updated = unbound.map((character) => normalizeCharacter({
            ...character,
            boundCardKey: info.cardKey,
            boundCardName: info.cardName,
            updatedAt: new Date().toISOString(),
        }));
        await saveCharacters(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已将 ${updated.length} 个未绑定旧角色归入当前卡「${info.cardName}」。`, 'success');
    }

    async reloadWardrobeData() {
        const [characters, outfits, history] = await Promise.all([getCharacters(), getOutfits(), getHistory().catch(() => [])]);
        this.characters = characters;
        this.outfits = outfits;
        this.historyRecords = history;
        for (const id of [...this.mixOutfitIds]) {
            if (!outfits.some((outfit) => outfit.id === id)) this.mixOutfitIds.delete(id);
        }
        const activeId = this.uiState().activeCharacterId;
        if (activeId && !characters.some((character) => character.id === activeId)) {
            setUiState({ activeCharacterId: '' });
        }
        this.libraryOutfitSlot = this.libraryOutfitSlot.filter((item) => this.tags.some((tag) => tag.id === item.id));
    }

    writeWardrobePrompt(text, mode = 'append', label = '') {
        const clean = String(text || '').trim();
        if (!clean) {
            toast('没有可写入的提示词内容。', 'info');
            return 0;
        }
        const suffix = label ? ` ${label}` : '';
        if (mode === 'replace') {
            this.setEditorText(clean);
            const count = this.editorTags.length;
            toast(`已替换编辑区为${suffix || '新内容'}（${count} 项）。`, 'success');
            return count;
        }
        const added = this.addTagsToEditor([clean]);
        if (added) toast(`已追加 ${added} 项${suffix}到编辑区。`, 'success');
        else toast('这些内容已经在编辑区里了。', 'info');
        return added;
    }

    isMossComposition(character, outfits = []) {
        if (character) return normalizeCharacterStyle(character.style, 'tag') === 'moss';
        const list = (outfits || []).filter(Boolean);
        return list.length > 0 && list.every((outfit) => normalizeOutfitStyle(outfit.style, 'moss') === 'moss');
    }

    writeMossWardrobePrompt(text, mode = 'append', label = '') {
        const clean = String(text || '').trim();
        if (!clean) {
            toast('没有可写入的提示词内容。', 'info');
            return 0;
        }
        const suffix = label ? ` ${label}` : '';
        if (mode === 'replace') {
            this.setEditorText(clean);
            const count = this.editorTags.length;
            toast(`已替换编辑区为${suffix || '新内容'}（${count} 项）。`, 'success');
            return count;
        }
        const existing = String(this.editorText || '').trim();
        if (existing && clean === existing) {
            toast('这些内容已经在编辑区里了。', 'info');
            return 0;
        }
        const beforeCount = parsePrompt(existing).length;
        this.setEditorText(clean);
        const added = Math.max(1, parsePrompt(clean).length - beforeCount);
        toast(`已追加 ${added} 项${suffix}到编辑区。`, 'success');
        return added;
    }

    writeMossPlainPrompt(segment, mode = 'append', label = '') {
        const clean = normalizeMossAppearanceText(segment);
        if (!clean) {
            toast('没有可写入的提示词内容。', 'info');
            return 0;
        }
        if (mode === 'replace') return this.writeMossWardrobePrompt(clean, 'replace', label);
        const existing = String(this.editorText || '').trim();
        if (!existing) return this.writeMossWardrobePrompt(clean, 'append', label);
        if (existing.toLowerCase().includes(clean.toLowerCase())) {
            toast('这些内容已经在编辑区里了。', 'info');
            return 0;
        }
        return this.writeMossWardrobePrompt(`${existing.replace(/[\s.,;，。；、]+$/g, '')}, ${clean}`, 'append', label);
    }

    selectedMixOutfits() {
        const result = [];
        for (const id of this.mixOutfitIds) {
            const outfit = this.outfits.find((item) => item.id === id);
            if (outfit) result.push(outfit);
        }
        return result;
    }

    writeCharacterAppearance(id, mode = 'append') {
        const character = this.activeCharacter(id);
        if (!character) {
            toast('请先选择一个角色。', 'error');
            return;
        }
        if (!String(character.appearance || '').trim()) {
            toast('这个角色还没有外貌描述，先编辑补充。', 'info');
            return;
        }
        this.addPendingClassifyCharacter(character.id);
        const trigger = character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora.triggerWords).filter(Boolean).join(', ')
            : '';
        const moss = normalizeCharacterStyle(character.style, 'tag') === 'moss';
        const appearance = moss ? normalizeMossAppearanceText(character.appearance) : String(character.appearance || '').trim();
        const text = [appearance, trigger].filter(Boolean).join(', ');
        if (moss) this.writeMossPlainPrompt(text, mode, `「${character.name}」外貌`);
        else this.writeWardrobePrompt(text, mode, `「${character.name}」外貌`);
    }

    writeCharacterRecommended(id, mode = 'append') {
        const character = this.activeCharacter(id);
        if (!character) return;
        const recommended = recommendedOutfitsFor(character, this.outfits);
        if (!String(character.appearance || '').trim() && !recommended.length) {
            toast('这个角色还没有外貌或推荐服装。', 'info');
            return;
        }
        this.addPendingClassifyCharacter(character.id);
        const trigger = character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora.triggerWords).filter(Boolean).join(', ')
            : '';
        const moss = this.isMossComposition(character, recommended);
        const base = moss
            ? composeWardrobeWritePrompt({
                character,
                outfits: recommended,
                includeAppearance: true,
                moss: true,
                existingText: mode === 'append' ? this.editorText : '',
                mode,
            })
            : composeWardrobePrompt({ character, outfits: recommended, includeAppearance: true });
        const text = trigger && base && !base.toLowerCase().includes(trigger.toLowerCase()) ? [base, trigger].join(', ') : base;
        const label = `「${character.name}」+ 推荐服装`;
        if (moss) this.writeMossWardrobePrompt(text, mode, label);
        else this.writeWardrobePrompt(text, mode, label);
    }

    writeOutfitFlow(id, mode = 'append') {
        const outfit = this.outfits.find((item) => item.id === id);
        if (!outfit) return;
        const moss = normalizeOutfitStyle(outfit.style, 'moss') === 'moss';
        const label = `服装「${outfit.name}」`;
        if (moss) {
            const text = composeWardrobeWritePrompt({
                character: null,
                outfits: [outfit],
                includeAppearance: false,
                moss: true,
                existingText: mode === 'append' ? this.editorText : '',
                mode,
            });
            this.writeMossWardrobePrompt(text, mode, label);
            return;
        }
        this.writeWardrobePrompt(outfitPromptText(outfit), mode, label);
    }

    writeMixedOutfitsFlow(mode = 'append', withCharacter = false) {
        const outfits = this.selectedMixOutfits();
        if (!outfits.length) {
            toast('先在衣柜里点选至少一件服装。', 'info');
            return;
        }
        const character = withCharacter ? this.activeCharacter(this.uiState().activeCharacterId) : null;
        if (character) this.addPendingClassifyCharacter(character.id);
        const trigger = character && character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora.triggerWords).filter(Boolean).join(', ')
            : '';
        const moss = this.isMossComposition(character, outfits);
        const base = moss
            ? composeWardrobeWritePrompt({
                character,
                outfits,
                includeAppearance: Boolean(character),
                moss: true,
                existingText: mode === 'append' ? this.editorText : '',
                mode,
            })
            : composeWardrobePrompt({ character, outfits, includeAppearance: Boolean(character) });
        const text = trigger && base && !base.toLowerCase().includes(trigger.toLowerCase()) ? [base, trigger].join(', ') : base;
        const label = character
            ? `「${character.name}」+ ${outfits.length} 件混搭服装`
            : `${outfits.length} 件混搭服装`;
        if (moss) this.writeMossWardrobePrompt(text, mode, label);
        else this.writeWardrobePrompt(text, mode, label);
    }

    /* ---------------------- wardrobe prompt previews ---------------------- */

    toggleOutfitPromptPreview(id) {
        if (!id) return;
        if (this.expandedOutfitPromptIds.has(id)) this.expandedOutfitPromptIds.delete(id);
        else this.expandedOutfitPromptIds.add(id);
        this.renderOutfitClosetList();
    }

    async copyOutfitPromptText(id) {
        const outfit = this.outfits.find((item) => item.id === id);
        if (!outfit) return;
        const ok = await copyText(outfitPromptText(outfit));
        toast(ok ? `已复制服装「${outfit.name}」的完整提示词。` : '复制失败，请手动选择文本复制。', ok ? 'success' : 'warning');
    }

    mixPreviewHtml({ character = null } = {}) {
        const selected = this.selectedMixOutfits();
        const hasSelection = selected.length > 0;
        const open = hasSelection ? !this.mixPreviewCollapsed : Boolean(this.mixPreviewForcedOpen);
        const moss = this.isMossComposition(character, selected);
        const pureText = composePureOutfitPrompt(selected, { moss });
        const finalText = composeWardrobeWritePrompt({
            character,
            outfits: selected,
            includeAppearance: Boolean(character),
            moss,
            mode: 'replace',
        });
        const scope = character ? 'final' : 'pure';
        const styleTag = moss ? 'MOSS 自然语言拼接' : 'Tag 逗号拼接';
        return `<div class="cps-prompt-preview ${open ? 'is-open' : 'is-collapsed'}" id="cps-mix-preview">
            <div class="cps-prompt-preview-head">
                <button type="button" class="cps-prompt-preview-toggle" data-action="wardrobe-preview-toggle" aria-expanded="${open ? 'true' : 'false'}">
                    <i class="fa-solid fa-chevron-${open ? 'down' : 'right'}"></i><b>提示词预览</b>
                    <span class="cps-meta">已选 ${selected.length} 件${hasSelection ? ` · ${styleTag}` : ''}</span>
                </button>
                <span class="cps-prompt-preview-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="wardrobe-preview-copy" data-preview-scope="${scope}" ${hasSelection ? '' : 'disabled'}><i class="fa-solid fa-copy"></i>一键复制</button>
                </span>
            </div>
            ${open ? `<div class="cps-prompt-preview-body">
                ${hasSelection ? `
                <div class="cps-prompt-preview-row">
                    <span class="cps-prompt-preview-label">纯服装拼接</span>
                    <code class="cps-prompt-preview-code" id="cps-mix-preview-pure">${htmlValue(pureText)}</code>
                </div>
                ${character ? `<div class="cps-prompt-preview-row">
                    <span class="cps-prompt-preview-label">外貌 + 服装最终写入</span>
                    <code class="cps-prompt-preview-code" id="cps-mix-preview-final">${htmlValue(finalText)}</code>
                </div>` : ''}
                <span class="cps-meta cps-prompt-preview-note">${character
        ? '点「外貌 + 混搭写入」时写进编辑区的就是上面的最终写入结果；wearing 仅在写入时动态拼接，不会修改衣柜原始描述。'
        : '点「合成写入编辑区」时若编辑区已有内容，会自动用 ", wearing " 衔接；wearing 不会写回衣柜原始描述。'}</span>`
        : '<span class="cps-meta cps-prompt-preview-empty">在下方勾选 1 件或多件服装后，这里会实时显示拼接后的英文提示词。</span>'}
            </div>` : ''}
        </div>`;
    }

    async copyMixPreview(scope = 'final') {
        const character = scope === 'final' ? this.activeCharacter(this.uiState().activeCharacterId) : null;
        const selected = this.selectedMixOutfits();
        if (!selected.length) {
            toast('先在衣柜里点选至少一件服装。', 'info');
            return;
        }
        const moss = this.isMossComposition(character, selected);
        const text = composeWardrobeWritePrompt({
            character,
            outfits: selected,
            includeAppearance: Boolean(character),
            moss,
            mode: 'replace',
        });
        const ok = await copyText(text);
        toast(ok ? '已复制提示词预览。' : '复制失败，请手动选择文本复制。', ok ? 'success' : 'warning');
    }

    async saveMixedAsSetFlow() {
        const outfits = this.selectedMixOutfits();
        if (!outfits.length) {
            toast('先在衣柜里点选至少一件服装。', 'info');
            return;
        }
        const defaultName = `混搭套装 ${this.outfits.filter((outfit) => outfit.category === 'set').length + 1}`;
        const name = await promptDialog({
            title: '另存为新套装',
            label: '套装名称',
            value: defaultName,
            confirmText: '保存为套装',
        });
        if (!name) return;
        const record = combineOutfitsToSet(outfits, name, { sourceType: 'manual', sourceName: '衣柜混搭' });
        await saveOutfit(record);
        this.mixOutfitIds.clear();
        this.mixPreviewCollapsed = false;
        this.mixPreviewForcedOpen = false;
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已保存套装「${record.name}」。`, 'success');
    }

    writeLibraryOutfitSlotFlow(mode = 'append') {
        const text = this.libraryOutfitSlot.map((item) => item.en || item.zh).filter(Boolean).join(', ');
        if (!text) {
            toast('穿搭槽还是空的，先点选标签库服饰。', 'info');
            return;
        }
        this.writeWardrobePrompt(text, mode, '标签库服饰');
    }

    openCharacterDialog(id = '') {
        const existing = id ? this.characters.find((character) => character.id === id) : null;
        const activeCard = this.activeStCard || getActiveStCardInfo();
        const draft = existing || normalizeCharacter({
            name: '',
            gender: 'female',
            style: 'tag',
            sourceType: 'manual',
            sourceName: '手动',
            appearance: '',
            summary: '',
            boundCardKey: activeCard.cardKey || '',
            boundCardName: activeCard.cardKey ? activeCard.cardName || '' : '',
        });
        const recommended = new Set(draft.recommendedOutfitIds || []);
        const outfitChecks = this.outfits.length
            ? this.outfits.map((outfit) => `<label class="cps-check cps-char-rec-item"><input type="checkbox" class="cps-char-rec" data-outfit-id="${htmlValue(outfit.id)}" ${recommended.has(outfit.id) ? 'checked' : ''}><span><b>${htmlValue(outfit.name)}</b> · ${htmlValue(outfitPartLabel(outfit.category))}${buildOutfitSourceBadge(outfit, this.characters) ? ` · ${htmlValue(buildOutfitSourceBadge(outfit, this.characters))}` : ''}</span></label>`).join('')
            : '<span class="cps-meta">衣柜里还没有服装预设，可以先保存角色，稍后再到「服装预设」里新建或提取。</span>';
        const modal = this.openAppDialog({
            title: existing ? `编辑角色 · ${existing.name}` : '新建角色预设',
            subtitle: '外貌字段只写五官、发型、瞳色、年龄感、身高体型、肤色等身体特征；服装请放到服装预设。',
            body: `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <label class="cps-field"><span>角色名</span><input id="cps-char-name" class="cps-input" type="text" value="${htmlValue(draft.name)}" placeholder="例如 顾采薇"></label>
                    <label class="cps-field"><span>性别</span><select id="cps-char-gender" class="cps-input cps-select">${CHARACTER_GENDERS.map((item) => `<option value="${item.id}" ${selectedValue(draft.gender, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>默认风格</span><select id="cps-char-style" class="cps-input cps-select">${CHARACTER_STYLES.map((item) => `<option value="${item.id}" ${selectedValue(draft.style, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>所属角色卡</span><select id="cps-char-bound-card" class="cps-input cps-select">${this.characterBoundCardOptionsHtml(existing || draft)}</select></label>
                    <label class="cps-field"><span>来源类型</span><select id="cps-char-source-type" class="cps-input cps-select">${CHARACTER_SOURCE_TYPES.map((item) => `<option value="${item.id}" ${selectedValue(draft.sourceType, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>来源名称（可选）</span><input id="cps-char-source-name" class="cps-input" type="text" value="${htmlValue(draft.sourceName)}" placeholder="例如 世界书：雨夜学园 / 手动"></label>
                    <label class="cps-field cps-field-wide"><span>一句话介绍</span><input id="cps-char-summary" class="cps-input" type="text" value="${htmlValue(draft.summary)}" placeholder="例如 雨夜车站里遇见的长发少女"></label>
                    <label class="cps-field cps-field-wide"><span>外貌与身材（仅人物特征，严禁混入服装）</span><textarea id="cps-char-appearance" class="cps-input" rows="4" placeholder="例如：银白色长直发，灰蓝色瞳孔，五官清冷，身材纤细高挑，肤色白皙。">${htmlValue(draft.appearance)}</textarea></label>
                    <div class="cps-field cps-field-wide"><span>推荐服装（角色自带）</span><div class="cps-char-rec-list">${outfitChecks}</div></div>
                </div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存角色';
        save.addEventListener('click', async () => {
            const name = String(modal.body.querySelector('#cps-char-name').value || '').trim();
            const appearance = String(modal.body.querySelector('#cps-char-appearance').value || '').trim();
            if (!name) {
                toast('角色名不能为空。', 'error');
                return;
            }
            if (appearance && appearanceHasClothing(appearance)) {
                toast('角色外貌里不要写服装描述（裙/衣/裤/鞋/袜/帽/外套/内衣/配饰等），请把服装放进服装预设。', 'error', { title: '人衣分离校验未通过' });
                modal.body.querySelector('#cps-char-appearance')?.focus();
                return;
            }
            const duplicate = this.characters.find((character) => character.id !== existing?.id && character.name.trim().toLowerCase() === name.toLowerCase());
            if (duplicate) {
                toast(`已经存在同名角色「${duplicate.name}」，请改名或直接编辑已有角色。`, 'error');
                return;
            }
            const boundCard = this.resolveBoundCardSelection(
                modal.body.querySelector('#cps-char-bound-card')?.value ?? '__current__',
                existing,
            );
            const record = normalizeCharacter({
                ...(existing || {}),
                id: existing?.id || makeWardrobeId('char'),
                name,
                gender: normalizeGender(modal.body.querySelector('#cps-char-gender').value),
                style: normalizeCharacterStyle(modal.body.querySelector('#cps-char-style').value),
                sourceType: normalizeCharacterSourceType(modal.body.querySelector('#cps-char-source-type').value),
                sourceName: String(modal.body.querySelector('#cps-char-source-name').value || '').trim(),
                summary: String(modal.body.querySelector('#cps-char-summary').value || '').trim(),
                appearance,
                boundCardKey: boundCard.boundCardKey,
                boundCardName: boundCard.boundCardName,
                recommendedOutfitIds: Array.from(modal.body.querySelectorAll('.cps-char-rec:checked')).map((input) => input.dataset.outfitId),
                createdAt: existing?.createdAt,
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(record);
            if (!existing) setUiState({ activeCharacterId: record.id });
            await this.reloadWardrobeData();
            this.renderWardrobe();
            modal.close();
            toast(existing ? '角色已更新。' : `角色「${record.name}」已保存。`, 'success');
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async deleteCharacterFlow(id) {
        const character = this.activeCharacter(id);
        if (!character) return;
        const confirmed = await confirmDialog({
            title: '删除角色预设',
            message: `会删除角色「${character.name}」。它关联的服装预设不会被删除，仍保留在衣柜里。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deleteCharacter(character.id);
        if (this.uiState().activeCharacterId === character.id) setUiState({ activeCharacterId: '' });
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast('角色已删除。', 'success');
    }

    openStyleConvertDialog(id) {
        const character = this.activeCharacter(id);
        if (!character) return;
        if (!String(character.appearance || '').trim()) {
            toast('这个角色还没有外貌描述，先编辑补充。', 'info');
            return;
        }
        let targetStyle = normalizeCharacterStyle(character.style, 'moss');
        const modal = this.openAppDialog({
            title: `转换风格 · ${character.name}`,
            subtitle: '调用当前配置的 LLM，在 MOSS / Tag / Anima / NAI 之间改写外貌描述（不增删事实、不混入服装）。',
            body: `
                <div class="cps-style-convert">
                    <div class="cps-ai-route-row">
                        ${this.aiRouteBadgeHtml()}
                        <span class="cps-meta">风格转换会按当前 AI 服务路由发送请求</span>
                    </div>
                    <div class="cps-field"><span>目标风格</span>
                        <div class="cps-style-options cps-style-options-4">
                            ${CHARACTER_STYLES.map((style) => `<label class="cps-style-option ${style.id === targetStyle ? 'is-active' : ''}"><input type="radio" name="cps-style-target" value="${style.id}" ${style.id === targetStyle ? 'checked' : ''}><b>${htmlValue(style.short)}</b><span>${htmlValue(style.description)}</span></label>`).join('')}
                        </div>
                    </div>
                    <label class="cps-field"><span>原文（仅外貌）</span><textarea id="cps-style-source" class="cps-input" rows="3" readonly>${htmlValue(character.appearance)}</textarea></label>
                    <label class="cps-field"><span>转换结果（可微调后保存）</span><textarea id="cps-style-result" class="cps-input" rows="4" placeholder="点击下方「转换风格」后显示结果"></textarea></label>
                </div>`,
        });
        modal.body.addEventListener('change', (event) => {
            if (event.target.matches?.('input[name="cps-style-target"]')) {
                targetStyle = normalizeCharacterStyle(event.target.value, 'moss');
                modal.body.querySelectorAll('.cps-style-option').forEach((label) => {
                    label.classList.toggle('is-active', Boolean(label.querySelector('input')?.checked));
                });
            }
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const convert = document.createElement('button');
        convert.type = 'button';
        convert.className = 'cps-btn cps-btn-ghost';
        convert.innerHTML = '<i class="fa-solid fa-language"></i>转换风格';
        convert.addEventListener('click', async () => {
            convert.disabled = true;
            this.setBusy(true, '转换风格');
            try {
                const raw = await requestAiCompletion({
                    systemPrompt: buildStyleConversionSystemPrompt(targetStyle),
                    userPrompt: buildStyleConversionUserPrompt({ appearance: character.appearance, targetStyle, name: character.name }),
                    temperature: 0.3,
                    maxTokens: 800,
                    taskName: '风格转换',
                    config: getTranslationSettings(),
                    responseLength: 500,
                    quietName: 'Comfy Prompt Studio Style',
                    hooks: this.aiHooks(),
                });
                const result = parseStyleConversionResponse(raw);
                if (!result) throw new Error('模型返回为空。');
                modal.body.querySelector('#cps-style-result').value = result;
                toast('风格转换完成，可微调后保存到角色。', 'success');
            } catch (error) {
                this.reportError(error, '转换风格失败');
            } finally {
                convert.disabled = false;
                this.setBusy(false, '转换风格');
            }
        });
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = '保存到角色';
        save.addEventListener('click', async () => {
            const result = String(modal.body.querySelector('#cps-style-result').value || '').trim();
            if (!result) {
                toast('请先转换出结果，或手动填写。', 'warning');
                return;
            }
            if (appearanceHasClothing(result)) {
                toast('转换结果里出现了服装词，请先删掉服装描述再保存。', 'error');
                return;
            }
            const updated = normalizeCharacter({
                ...character,
                appearance: result,
                style: targetStyle,
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(updated);
            await this.reloadWardrobeData();
            this.renderWardrobe();
            modal.close();
            toast(`「${character.name}」外貌已转换为 ${styleLabel(targetStyle)}。`, 'success');
        });
        actions.append(cancel, convert, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async deleteOutfitFlow(id) {
        const outfit = this.outfits.find((item) => item.id === id);
        if (!outfit) return;
        const confirmed = await confirmDialog({
            title: '删除服装预设',
            message: `会从衣柜删除「${outfit.name}」，并把它从角色的推荐服装里移除。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deleteOutfit(outfit.id);
        this.mixOutfitIds.delete(outfit.id);
        const affected = this.characters.filter((character) => (character.recommendedOutfitIds || []).includes(outfit.id));
        for (const character of affected) {
            const updated = normalizeCharacter({
                ...character,
                recommendedOutfitIds: (character.recommendedOutfitIds || []).filter((item) => item !== outfit.id),
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(updated);
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast('服装已删除。', 'success');
    }

    async removeOutfitsByIds(ids = []) {
        const set = new Set(ids.filter(Boolean));
        if (!set.size) return 0;
        for (const id of set) await deleteOutfit(id);
        for (const id of set) this.mixOutfitIds.delete(id);
        const now = new Date().toISOString();
        const affected = this.characters.filter((character) => (character.recommendedOutfitIds || []).some((id) => set.has(id)));
        for (const character of affected) {
            const updated = normalizeCharacter({
                ...character,
                recommendedOutfitIds: (character.recommendedOutfitIds || []).filter((item) => !set.has(item)),
                updatedAt: now,
            });
            await saveCharacter(updated);
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        return set.size;
    }

    async deleteSelectedOutfitsFlow() {
        const ids = Array.from(this.mixOutfitIds || []).filter((id) => this.outfits.some((outfit) => outfit.id === id));
        if (!ids.length) {
            toast('请先在服装卡片左上角勾选要删除的服装。', 'info');
            return;
        }
        const confirmed = await confirmDialog({
            title: `删除选中的 ${ids.length} 件服装`,
            message: `将从衣柜删除选中的 ${ids.length} 件服装，并把它们从角色的推荐服装里移除。不会影响只读的「标签库服饰」。`,
            confirmText: `确认删除 ${ids.length} 件`,
            danger: true,
        });
        if (!confirmed) return;
        const removed = await this.removeOutfitsByIds(ids);
        toast(`已删除 ${removed} 件服装（标签库服饰不受影响）。`, 'success');
    }

    async clearOutfitsFlow() {
        if (!this.outfits.length) {
            toast('衣柜已经是空的。', 'info');
            return;
        }
        const count = this.outfits.length;
        const confirmed = await confirmDialog({
            title: `一键清空衣柜（${count} 件）`,
            message: `将删除衣柜里全部 ${count} 件自建 / 提取服装，并把它们从所有角色的推荐服装里移除。不会影响只读的「标签库服饰」。`,
            confirmText: `确认清空 ${count} 件`,
            danger: true,
        });
        if (!confirmed) return;
        const removed = await this.removeOutfitsByIds(this.outfits.map((outfit) => outfit.id));
        toast(`已清空衣柜 ${removed} 件服装（标签库服饰不受影响）。`, 'success');
    }

    async clearCharactersFlow() {
        const scope = this.characterScopeState();
        const current = scope.scope === 'current';
        const targets = current
            ? this.characters.filter((character) => characterBoundCardKey(character) === scope.currentKey)
            : this.characters.slice();
        if (!targets.length) {
            toast(current ? '当前角色卡下没有可清空的角色预设。' : '角色库已经是空的。', 'info');
            return;
        }
        const label = current ? '清空当前卡' : '清空全部角色';
        const confirmed = await confirmDialog({
            title: `${label}（${targets.length} 个角色）`,
            message: `将删除${current ? `当前角色卡「${scope.info.cardName || '未命名'}」绑定的` : '角色库里全部'} ${targets.length} 个角色预设。仅删除角色预设，不会删除全局衣柜服装与总图库原图。`,
            confirmText: `确认清空 ${targets.length} 个角色`,
            danger: true,
        });
        if (!confirmed) return;
        const ids = new Set(targets.map((character) => character.id));
        for (const character of targets) await deleteCharacter(character.id);
        if (ids.has(this.uiState().activeCharacterId)) setUiState({ activeCharacterId: '' });
        this.pendingClassifyCharacterIds = (this.pendingClassifyCharacterIds || []).filter((id) => !ids.has(id));
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已清空 ${targets.length} 个角色预设（全局衣柜服装与总图库原图保留）。`, 'success');
    }

    /* -------------------------- wardrobe rendering -------------------------- */

    trackUrl(blob, bucket) {
        if (!blob) return '';
        try {
            const url = URL.createObjectURL(blob);
            if (Array.isArray(bucket)) bucket.push(url);
            return url;
        } catch {
            return '';
        }
    }

    revokeUrls(list) {
        for (const url of list || []) {
            try {
                URL.revokeObjectURL(url);
            } catch {
                // ignore
            }
        }
    }

    characterCoverInfo(character) {
        if (!character) return null;
        if (character.coverBlob || character.coverThumbBlob) {
            return { blob: character.coverThumbBlob || character.coverBlob, originalBlob: character.coverBlob || character.coverThumbBlob, kind: 'manual' };
        }
        const records = this.historyRecords || [];
        if (character.coverHistoryId) {
            const record = records.find((item) => item.id === character.coverHistoryId);
            const image = record?.images?.[0];
            if (image) return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'history', record };
        }
        const latest = records.find((record) => (record.characterIds || []).includes(character.id) && record.images?.[0]);
        if (latest) {
            const image = latest.images[0];
            return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'latest', record: latest };
        }
        return null;
    }

    outfitPreviewInfo(outfit) {
        if (!outfit) return null;
        if (outfit.previewBlob || outfit.previewThumbBlob) {
            return { blob: outfit.previewThumbBlob || outfit.previewBlob, originalBlob: outfit.previewBlob || outfit.previewThumbBlob, kind: 'manual' };
        }
        const records = this.historyRecords || [];
        if (outfit.previewHistoryId) {
            const record = records.find((item) => item.id === outfit.previewHistoryId);
            const image = record?.images?.[0];
            if (image) return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'history', record };
        }
        const latest = records.find((record) => (record.outfitIds || []).includes(outfit.id) && record.images?.[0]);
        if (latest) {
            const image = latest.images[0];
            return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'latest', record: latest };
        }
        return null;
    }

    historyRecordsForCharacter(characterId) {
        if (!characterId) return [];
        return (this.historyRecords || []).filter((record) => (record.characterIds || []).includes(characterId) && record.images?.length);
    }

    historyRecordsForOutfit(outfitId) {
        if (!outfitId) return [];
        return (this.historyRecords || []).filter((record) => (record.outfitIds || []).includes(outfitId) && record.images?.length);
    }

    async refreshHistoryCache() {
        try {
            this.historyRecords = await getHistory();
        } catch {
            this.historyRecords = this.historyRecords || [];
        }
        return this.historyRecords;
    }

    renderWardrobe() {
        if (!this.root) return;
        const rootEl = this.root.querySelector('#cps-wardrobe-root');
        if (!rootEl) return;
        this.revokeUrls(this.wardrobeRenderUrls);
        this.wardrobeRenderUrls = [];
        const ui = this.uiState();
        const subTab = ui.wardrobeTab === 'outfits' ? 'outfits' : 'characters';
        const activeCharacter = this.activeCharacter(ui.activeCharacterId);
        const scroll = rootEl.scrollTop;
        rootEl.innerHTML = `
            <section class="cps-card cps-wardrobe-head">
                <div class="cps-wardrobe-head-row">
                    <div class="cps-wardrobe-tabs cps-wardrobe-seg" role="tablist" aria-label="角色与衣柜子页签">
                        <button type="button" class="cps-wardrobe-tab ${subTab === 'characters' ? 'is-active' : ''}" role="tab" aria-selected="${subTab === 'characters'}" data-action="wardrobe-tab" data-tab="characters"><i class="fa-solid fa-user" aria-hidden="true"></i><span>角色预设</span><span class="cps-seg-count">(${this.characters.length})</span></button>
                        <button type="button" class="cps-wardrobe-tab ${subTab === 'outfits' ? 'is-active' : ''}" role="tab" aria-selected="${subTab === 'outfits'}" data-action="wardrobe-tab" data-tab="outfits"><i class="fa-solid fa-shirt" aria-hidden="true"></i><span>服装预设</span><span class="cps-seg-count">(${this.outfits.length})</span></button>
                    </div>
                    <span class="cps-meta cps-wardrobe-meta" id="cps-wardrobe-meta" aria-live="polite">${this.characters.length} 个角色 · ${this.outfits.length} 件服装</span>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm cps-wardrobe-extract-btn" data-action="extract-open" title="从世界书 / 数据库提取人物与服装"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span class="cps-extract-btn-text">从世界书 / 数据库提取</span><span class="cps-extract-btn-short">提取</span></button>
                </div>
            </section>
            <div id="cps-wardrobe-body">${subTab === 'characters' ? this.characterPageHtml(activeCharacter) : this.outfitPageHtml()}</div>
            ${this.quickWorkbenchHtml()}`;
        rootEl.scrollTop = scroll;
        this.updateQuickWorkbenchStatus();
    }

    filterChip(label, value, active, action, { count = null, part = null } = {}) {
        const countHtml = count === null ? '' : `<span class="cps-filter-count">${count}</span>`;
        const partAttr = part === null ? '' : ` data-part="${htmlValue(part)}"`;
        return `<button type="button" class="cps-filter-chip ${active ? 'is-active' : ''}" data-action="${action}" data-value="${htmlValue(value)}"${partAttr} aria-pressed="${active ? 'true' : 'false'}">${htmlValue(label)}${countHtml}</button>`;
    }

    partChipsHtml(activePart, action, outfits) {
        const counts = new Map();
        for (const outfit of outfits || []) counts.set(outfit.category, (counts.get(outfit.category) || 0) + 1);
        const chips = [this.filterChip('全部', 'all', activePart === 'all', action, { count: (outfits || []).length, part: 'all' })];
        for (const part of OUTFIT_PARTS) {
            chips.push(this.filterChip(part.short, part.id, activePart === part.id, action, { count: counts.get(part.id) || 0, part: part.id }));
        }
        return chips.join('');
    }

    characterScopeSegmentHtml() {
        const scope = this.characterScopeState();
        const cardLabel = scope.currentKey ? scope.info.cardName : '未打开角色卡';
        return `<div class="cps-card-scope-seg" id="cps-character-card-scope" role="group" aria-label="角色库视图范围">
            <button type="button" class="cps-scope-btn ${scope.scope === 'current' ? 'is-active' : ''}" data-action="character-card-scope" data-scope="current" aria-pressed="${scope.scope === 'current' ? 'true' : 'false'}" title="只显示绑定当前酒馆角色卡的角色"><i class="fa-solid fa-id-card" aria-hidden="true"></i><span>当前卡：${htmlValue(cardLabel)} · ${scope.currentCount}</span></button>
            <button type="button" class="cps-scope-btn ${scope.scope === 'all' ? 'is-active' : ''}" data-action="character-card-scope" data-scope="all" aria-pressed="${scope.scope === 'all' ? 'true' : 'false'}" title="查看全部角色卡角色与未绑定角色"><i class="fa-solid fa-layer-group" aria-hidden="true"></i><span>全部角色 · ${scope.allCount}</span></button>
        </div>`;
    }

    unboundBannerHtml() {
        const scope = this.characterScopeState();
        if (scope.scope !== 'current' || !scope.unboundCount) return '';
        return `<div class="cps-unbound-banner" id="cps-unbound-banner">
            <span class="cps-unbound-text"><i class="fa-solid fa-circle-info" aria-hidden="true"></i>库中有 <b>${scope.unboundCount}</b> 个未绑定旧角色</span>
            <span class="cps-unbound-actions">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-action="character-bind-all-unbound" ${scope.currentKey ? '' : 'disabled'}>全部归入当前卡</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-card-scope" data-scope="all">切到全部角色</button>
            </span>
        </div>`;
    }

    characterPageHtml(activeCharacter) {
        const ui = this.uiState();
        const scope = this.characterScopeState();
        const genderFilter = ['all', 'female', 'male'].includes(ui.characterGenderFilter) ? ui.characterGenderFilter : 'all';
        const styleFilter = ['all', ...CHARACTER_STYLES.map((style) => style.id)].includes(ui.characterStyleFilter) ? ui.characterStyleFilter : 'all';
        const genderChips = [['all', '全部'], ['female', '女性'], ['male', '男性']]
            .map(([id, label]) => this.filterChip(label, id, genderFilter === id, 'character-gender-filter'))
            .join('');
        const styleChips = [['all', '全部风格'], ...CHARACTER_STYLES.map((style) => [style.id, style.short])]
            .map(([id, label]) => this.filterChip(label, id, styleFilter === id, 'character-style-filter'))
            .join('');
        const clearableCount = scope.scope === 'current' ? scope.currentCount : this.characters.length;
        const clearLabel = scope.scope === 'current' ? '清空当前卡' : '清空全部角色';
        return `
            <div class="cps-wardrobe-gallery ${activeCharacter ? 'is-hidden' : ''}" id="cps-character-gallery" ${activeCharacter ? 'hidden' : ''}>
                <section class="cps-card cps-wardrobe-card">
                    <div class="cps-wardrobe-toolbar cps-character-toolbar">
                        <div class="cps-wardrobe-filters">
                            ${this.characterScopeSegmentHtml()}
                            <div class="cps-filter-scroll">
                                <span class="cps-filter-label">性别</span><div class="cps-filter-chips">${genderChips}</div>
                                <span class="cps-filter-label">风格</span><div class="cps-filter-chips">${styleChips}</div>
                            </div>
                        </div>
                        <div class="cps-wardrobe-toolbar-right">
                            <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-character-search" class="cps-input" type="search" placeholder="搜索角色名 / 简介 / 外貌" value="${htmlValue(this.characterQuery)}" autocomplete="off"></div>
                            <div class="cps-wardrobe-tool-actions">
                                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-new"><i class="fa-solid fa-plus" aria-hidden="true"></i>新建角色</button>
                                <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="character-clear" ${clearableCount ? '' : 'disabled'} title="${clearLabel}：仅删除角色预设，不会删除全局衣柜服装与总图库原图"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>${clearLabel}</button>
                            </div>
                        </div>
                    </div>
                    ${this.unboundBannerHtml()}
                    <div class="cps-character-list cps-gallery-grid" id="cps-character-list">${this.characterListHtml()}</div>
                </section>
            </div>
            ${activeCharacter ? this.characterDetailHtml(activeCharacter) : ''}`;
    }

    characterListHtml() {
        const ui = this.uiState();
        const scope = this.characterScopeState();
        const list = filterCharacters(this.characters, {
            gender: ui.characterGenderFilter,
            style: ui.characterStyleFilter,
            query: this.characterQuery,
            cardKey: scope.scope === 'current' ? scope.currentKey : '',
        });
        if (!this.characters.length) {
            return `<div class="cps-inline-empty cps-empty-card cps-wardrobe-empty-single">
                <span class="cps-empty-icon"><i class="fa-solid fa-user-plus" aria-hidden="true"></i></span>
                <b class="cps-empty-title">还没有角色预设</b>
                <span class="cps-empty-desc">手动新建第一个角色，或用提取向导从世界书 / 数据库批量提取人物与服装。</span>
                <span class="cps-empty-actions">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-new"><i class="fa-solid fa-plus" aria-hidden="true"></i>新建角色</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="extract-open"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>从世界书 / 数据库提取</button>
                </span>
            </div>`;
        }
        if (!list.length) {
            const message = scope.scope === 'current'
                ? `当前角色卡「${htmlValue(scope.info.cardName)}」下没有符合筛选条件的角色。`
                : '没有符合筛选条件的角色。';
            return `<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>${message}</div>`;
        }
        const showOwner = scope.scope === 'all';
        return list.map((character) => {
            const recommended = recommendedOutfitsFor(character, this.outfits);
            const active = character.id === ui.activeCharacterId;
            const cover = this.characterCoverInfo(character);
            const coverUrl = cover?.blob ? this.trackUrl(cover.blob, this.wardrobeRenderUrls) : '';
            const imageCount = this.historyRecordsForCharacter(character.id).length;
            const summary = truncateText(character.summary || character.appearance || '（暂无简介）', 42);
            const initial = (character.name || '?').trim().slice(0, 1) || '?';
            const styleShort = CHARACTER_STYLES.find((item) => item.id === character.style)?.short || styleLabel(character.style);
            const ownerName = character.boundCardName || (characterBoundCardKey(character) ? '已绑定角色卡' : '未绑定全局');
            const hoverTitle = `${character.name} · ${genderLabel(character.gender)} · ${styleLabel(character.style)} · 所属：${ownerName} · 简介：${character.summary || '（暂无）'}`;
            return `
                <article class="cps-character-card cps-gallery-card ${active ? 'is-active' : ''}" data-character-id="${htmlValue(character.id)}" data-bound-card="${htmlValue(characterBoundCardKey(character))}" title="${htmlValue(hoverTitle)}">
                    <button type="button" class="cps-gallery-cover" data-action="character-select" data-id="${htmlValue(character.id)}" aria-expanded="${active ? 'true' : 'false'}" title="${htmlValue(hoverTitle)}">
                        ${coverUrl
        ? `<img class="cps-gallery-img" src="${htmlValue(coverUrl)}" alt="${htmlValue(character.name)} 封面" loading="lazy">`
        : `<span class="cps-gallery-placeholder cps-gallery-placeholder-char"><span class="cps-gallery-initial">${htmlValue(initial)}</span></span>`}
                        ${showOwner ? `<span class="cps-card-owner" title="所属角色卡：${htmlValue(ownerName)}">${htmlValue(ownerName)}</span>` : ''}
                        <span class="cps-gallery-overlay">
                            <span class="cps-character-title">
                                <b>${htmlValue(character.name)}</b>
                                <span class="cps-badge cps-badge-gender">${htmlValue(genderLabel(character.gender))}</span>
                                <span class="cps-badge cps-badge-style">${htmlValue(styleShort)}</span>
                            </span>
                            <span class="cps-gallery-stats"><span>👕 ${recommended.length}</span><span>·</span><span>🖼️ ${imageCount}</span></span>
                        </span>
                    </button>
                    <div class="cps-character-actions cps-gallery-actions">
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="character-edit" data-id="${htmlValue(character.id)}" title="编辑角色"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="character-delete" data-id="${htmlValue(character.id)}" title="删除角色"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </article>`;
        }).join('');
    }

    renderCharacterList() {
        const el = this.root?.querySelector('#cps-character-list');
        if (el) el.innerHTML = this.characterListHtml();
    }

    characterBoundCardOptionsHtml(character = null) {
        const info = this.activeStCard || getActiveStCardInfo();
        const currentKey = String(info.cardKey || '');
        const selectedKey = characterBoundCardKey(character);
        const options = [];
        if (currentKey) {
            options.push(`<option value="__current__" ${selectedKey === currentKey ? 'selected' : ''}>绑定到当前角色卡：${htmlValue(info.cardName || currentKey)}</option>`);
        }
        options.push(`<option value="" ${!selectedKey ? 'selected' : ''}>设为未绑定全局（所有角色卡通用）</option>`);
        if (selectedKey && selectedKey !== currentKey) {
            const owner = String(character?.boundCardName || '').trim() || selectedKey;
            options.push(`<option value="${htmlValue(selectedKey)}" selected>保持原绑定：${htmlValue(owner)}</option>`);
        }
        return options.join('');
    }

    resolveBoundCardSelection(value, existing = null) {
        const info = this.activeStCard || getActiveStCardInfo();
        const raw = String(value ?? '__current__');
        if (raw === '__current__') {
            return { boundCardKey: info.cardKey || '', boundCardName: info.cardKey ? (info.cardName || '') : '' };
        }
        if (!raw) return { boundCardKey: '', boundCardName: '' };
        const existingKey = characterBoundCardKey(existing);
        if (existingKey && existingKey === raw) {
            return { boundCardKey: existingKey, boundCardName: String(existing?.boundCardName || '').trim() };
        }
        if (info.cardKey && raw === info.cardKey) {
            return { boundCardKey: raw, boundCardName: String(info.cardName || '').trim() };
        }
        return { boundCardKey: raw, boundCardName: String(existing?.boundCardKey === raw ? existing.boundCardName || '' : '').trim() };
    }

    characterBoundLorasHtml(character) {
        const rows = (character?.boundLoras || []).map((lora, index) => `
            <div class="cps-bound-lora-row" data-index="${index}">
                <input class="cps-input cps-input-sm cps-bound-name" data-bound-field="name" value="${htmlValue(lora.name)}" placeholder="LoRA 文件名（如 style/xxx.safetensors）" aria-label="绑定 LoRA 文件名">
                <input class="cps-input cps-input-sm cps-bound-strength" type="number" step="0.05" min="0" max="10" data-bound-field="strengthModel" value="${htmlValue(lora.strengthModel)}" title="模型强度" aria-label="模型强度">
                <input class="cps-input cps-input-sm cps-bound-strength" type="number" step="0.05" min="0" max="10" data-bound-field="strengthClip" value="${htmlValue(lora.strengthClip)}" title="CLIP 强度" aria-label="CLIP 强度">
                <input class="cps-input cps-input-sm cps-bound-trigger" data-bound-field="triggerWords" value="${htmlValue(lora.triggerWords)}" placeholder="触发词（可选）" aria-label="触发词">
                <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="character-bound-lora-remove" title="移除绑定 LoRA"><i class="fa-solid fa-xmark"></i></button>
            </div>`).join('');
        return `<div class="cps-bound-lora-list" id="cps-bound-lora-list">${rows || '<div class="cps-meta cps-bound-empty" id="cps-bound-lora-empty">还没有绑定专属 LoRA。可添加角色专属 LoRA 与触发词，生成时自动启用。</div>'}</div>`;
    }

    characterGalleryHtml(character) {
        const records = this.historyRecordsForCharacter(character.id);
        if (!records.length) {
            return '<div class="cps-inline-empty cps-inline-empty-sm"><i class="fa-solid fa-images"></i>这个角色还没有归类的生图。在页面底部快捷工作台生成，或从总历史里把旧图「归类到角色」。</div>';
        }
        return `<div class="cps-role-gallery-grid">${records.map((record) => {
            const image = record.images?.[0];
            const url = image ? this.trackUrl(image.thumbBlob || image.blob, this.wardrobeRenderUrls) : '';
            return `<button type="button" class="cps-role-gallery-item" data-action="character-gallery-open" data-history-id="${htmlValue(record.id)}" data-character-id="${htmlValue(character.id)}" title="点击查看大图与操作">
                ${url ? `<img src="${htmlValue(url)}" alt="角色图库图片" loading="lazy">` : '<span class="cps-role-gallery-missing"><i class="fa-solid fa-image-slash"></i></span>'}
                <span class="cps-role-gallery-meta">seed ${htmlValue(record.seed)}</span>
            </button>`;
        }).join('')}</div>`;
    }

    characterDetailHtml(character) {
        const ui = this.uiState();
        const recommended = recommendedOutfitsFor(character, this.outfits);
        const partFilter = ui.activeOutfitPart || 'all';
        const filteredMixOutfits = filterOutfits(this.outfits, { category: partFilter, query: this.outfitQuery });
        const selected = this.selectedMixOutfits();
        const cover = this.characterCoverInfo(character);
        const coverUrl = cover?.blob ? this.trackUrl(cover.blob, this.wardrobeRenderUrls) : '';
        const galleryCount = this.historyRecordsForCharacter(character.id).length;
        const recommendedHtml = recommended.length
            ? `<div class="cps-outfit-mini-list">${recommended.map((outfit) => {
                const badge = buildOutfitSourceBadge(outfit, this.characters);
                return `<div class="cps-outfit-mini">
                    <span class="cps-outfit-mini-name"><b>${htmlValue(outfit.name)}</b><span class="cps-badge cps-badge-part">${htmlValue(outfitPartLabel(outfit.category))}</span>${badge ? `<span class="cps-outfit-source">${htmlValue(badge)}</span>` : ''}</span>
                    <span class="cps-meta cps-outfit-prompt">${htmlValue(truncateText(outfitPromptText(outfit), 90))}</span>
                    <span class="cps-outfit-mini-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="append">追加</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="replace">替换</button>
                    </span>
                </div>`;
            }).join('')}</div>`
            : '<div class="cps-inline-empty cps-inline-empty-sm">这个角色还没有推荐服装，可在下方衣柜勾选服装混搭，或到「服装预设」里新建 / 提取。</div>';
        const coverButtons = `
            <div class="cps-detail-cover-actions">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-cover-zoom" data-id="${htmlValue(character.id)}" ${coverUrl ? '' : 'disabled'}><i class="fa-solid fa-expand"></i>点击放大</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-cover-upload" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-upload"></i>本地上传封面</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-cover-latest" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-rotate-left"></i>恢复最新生图封面</button>
            </div>`;
        return `
            <section class="cps-character-detail-page" id="cps-character-detail" data-character-id="${htmlValue(character.id)}">
                <div class="cps-detail-page-head">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-detail-back" data-action="character-back"><i class="fa-solid fa-arrow-left"></i>返回全部角色</button>
                    <div class="cps-card-heading">
                        <b>${htmlValue(character.name)}</b>
                        <span class="cps-badge cps-badge-gender">${htmlValue(genderLabel(character.gender))}</span>
                        <span class="cps-badge cps-badge-style">${htmlValue(styleLabel(character.style))}</span>
                        <span class="cps-meta">来源：${htmlValue(character.sourceName || sourceTypeLabel(character.sourceType))}</span>
                    </div>
                    <div class="cps-card-head-actions cps-character-detail-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-edit" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-pen"></i>编辑</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-style-convert" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-language"></i>转换风格</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-delete" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-trash-can"></i>删除</button>
                    </div>
                </div>
                <div class="cps-detail-subnav" role="tablist" aria-label="角色详情分区">
                    <button type="button" class="cps-detail-subnav-btn is-active" data-action="character-detail-tab" data-tab="profile">① 角色资料与外观</button>
                    <button type="button" class="cps-detail-subnav-btn" data-action="character-detail-tab" data-tab="wardrobe">② 角色与衣柜</button>
                    <button type="button" class="cps-detail-subnav-btn" data-action="character-detail-tab" data-tab="gallery">③ 角色图库 <span class="cps-filter-count">${galleryCount}</span></button>
                </div>

                <section class="cps-card cps-detail-section" data-detail-section="profile" id="cps-detail-profile">
                    <div class="cps-detail-profile-grid">
                        <div class="cps-detail-cover-col">
                            <div class="cps-detail-cover-frame" id="cps-character-cover-frame">
                                ${coverUrl ? `<img src="${htmlValue(coverUrl)}" alt="${htmlValue(character.name)} 封面" class="cps-detail-cover-img">` : `<div class="cps-gallery-placeholder cps-gallery-placeholder-char"><span class="cps-gallery-initial">${htmlValue((character.name || '?').slice(0, 1))}</span><span class="cps-gallery-summary">${htmlValue(truncateText(character.summary || character.appearance || '暂无封面', 60))}</span></div>`}
                            </div>
                            ${coverButtons}
                            <span class="cps-meta">${cover?.kind === 'manual' ? '当前：手动设置封面' : cover?.kind === 'history' ? '当前：图库选定封面' : cover?.kind === 'latest' ? '当前：自动取最新生图' : '当前：无图占位卡面'}</span>
                        </div>
                        <div class="cps-detail-profile-fields">
                            <div class="cps-settings-grid cps-settings-grid-2">
                                <label class="cps-field"><span>角色名</span><input id="cps-char-detail-name" class="cps-input" type="text" value="${htmlValue(character.name)}" placeholder="例如 顾采薇"></label>
                                <label class="cps-field"><span>性别</span><select id="cps-char-detail-gender" class="cps-input cps-select">${CHARACTER_GENDERS.map((item) => `<option value="${item.id}" ${selectedValue(character.gender, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>默认风格</span><select id="cps-char-detail-style" class="cps-input cps-select">${CHARACTER_STYLES.map((item) => `<option value="${item.id}" ${selectedValue(character.style, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>来源</span><input class="cps-input" type="text" value="${htmlValue(character.sourceName || sourceTypeLabel(character.sourceType))}" readonly></label>
                                <label class="cps-field"><span>所属角色卡</span><select id="cps-char-detail-bound-card" class="cps-input cps-select">${this.characterBoundCardOptionsHtml(character)}</select></label>
                                <label class="cps-field cps-field-wide"><span>一句话简介</span><input id="cps-char-detail-summary" class="cps-input" type="text" value="${htmlValue(character.summary)}" placeholder="例如 雨夜车站里遇见的长发少女"></label>
                                <label class="cps-field cps-field-wide"><span>外貌与身材（仅人物特征，严禁混入服装）</span><textarea id="cps-char-detail-appearance" class="cps-input" rows="4" placeholder="例如：银白色长直发，灰蓝色瞳孔，五官清冷，身材纤细高挑，肤色白皙。">${htmlValue(character.appearance)}</textarea></label>
                            </div>
                            <div class="cps-detail-block cps-detail-bound-loras">
                                <div class="cps-detail-block-head">
                                    <b>绑定专属 LoRA / 触发词</b>
                                    <span class="cps-detail-actions">
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-bound-lora-add"><i class="fa-solid fa-plus"></i>添加 LoRA</button>
                                    </span>
                                </div>
                                <label class="cps-check"><input type="checkbox" id="cps-char-auto-lora" ${checkbox(character.autoApplyBoundLoras)}><span>写入该角色时自动启用绑定 LoRA</span></label>
                                ${this.characterBoundLorasHtml(character)}
                            </div>
                            <div class="cps-detail-block">
                                <div class="cps-detail-block-head">
                                    <b>外貌与身材</b><span class="cps-meta">仅五官 / 发型 / 瞳色 / 体型 / 肤色，不含服装</span>
                                    <span class="cps-detail-actions">
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-write-appearance" data-id="${htmlValue(character.id)}" data-mode="append">仅写入外貌（追加）</button>
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-write-appearance" data-id="${htmlValue(character.id)}" data-mode="replace">仅写入外貌（替换）</button>
                                    </span>
                                </div>
                                <p class="cps-appearance-text">${htmlValue(character.appearance || '（还没有外貌描述）')}</p>
                                ${character.summary ? `<p class="cps-meta">简介：${htmlValue(character.summary)}</p>` : ''}
                                <div class="cps-form-actions cps-form-actions-left">
                                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-profile-save" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-floppy-disk"></i>保存角色资料</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="cps-card cps-detail-section" data-detail-section="wardrobe" id="cps-detail-wardrobe">
                    <div class="cps-detail-block cps-detail-recommended">
                        <div class="cps-detail-block-head">
                            <b>推荐服装（角色自带）</b><span class="cps-meta">${recommended.length} 件</span>
                            <span class="cps-detail-actions">
                                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-write-recommended" data-id="${htmlValue(character.id)}" data-mode="append">角色 + 推荐装（追加）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-write-recommended" data-id="${htmlValue(character.id)}" data-mode="replace">角色 + 推荐装（替换）</button>
                            </span>
                        </div>
                        ${recommendedHtml}
                    </div>
                    <div class="cps-detail-block cps-detail-mix">
                        <div class="cps-detail-block-head">
                            <b>所有服装（衣柜混搭）</b><span class="cps-meta">已选 ${selected.length} 件</span>
                            <span class="cps-detail-actions">
                                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-combine-write" data-mode="append" data-with-character="1">外貌 + 混搭写入（追加）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-combine-write" data-mode="replace" data-with-character="1">外貌 + 混搭写入（替换）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-mix-clear">清空混搭</button>
                            </span>
                        </div>
                        <div class="cps-part-chips">${this.partChipsHtml(partFilter, 'outfit-part-filter', this.outfits)}</div>
                        <div class="cps-searchbox-row cps-detail-mix-search">
                            <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-outfit-search" class="cps-input" type="search" placeholder="搜索服装名称 / 描述 / 来源角色" value="${htmlValue(this.outfitQuery)}" autocomplete="off"></div>
                            <span class="cps-meta" id="cps-detail-outfit-count">${filteredMixOutfits.length} / ${this.outfits.length} 件</span>
                        </div>
                        ${this.mixPreviewHtml({ character })}
                        <div class="cps-outfit-list cps-gallery-grid cps-gallery-grid-sm" id="cps-outfit-closet-list">${this.outfitClosetListHtml({ outfits: filteredMixOutfits })}</div>
                    </div>
                </section>

                <section class="cps-card cps-detail-section" data-detail-section="gallery" id="cps-detail-gallery">
                    <div class="cps-detail-block-head">
                        <b>角色图库（历史相册）</b><span class="cps-meta">${galleryCount} 张 · 与总图库共享同一张原图，点击查看大图与操作</span>
                    </div>
                    ${this.characterGalleryHtml(character)}
                </section>
            </section>`;
    }

    outfitPageHtml() {
        const sourceTab = this.uiState().outfitSourceTab === 'library' ? 'library' : 'closet';
        const selectedCount = this.mixOutfitIds.size;
        return `
            <section class="cps-card cps-wardrobe-card">
                <div class="cps-wardrobe-toolbar cps-outfit-toolbar">
                    <div class="cps-outfit-source-tabs" role="tablist" aria-label="服装来源页签">
                        <button type="button" class="cps-source-tab ${sourceTab === 'closet' ? 'is-active' : ''}" role="tab" aria-selected="${sourceTab === 'closet'}" data-action="outfit-source-tab" data-tab="closet"><i class="fa-solid fa-shirt" aria-hidden="true"></i>提取与自建衣柜</button>
                        <button type="button" class="cps-source-tab ${sourceTab === 'library' ? 'is-active' : ''}" role="tab" aria-selected="${sourceTab === 'library'}" data-action="outfit-source-tab" data-tab="library"><i class="fa-solid fa-book" aria-hidden="true"></i>标签库服饰（只读映射）</button>
                    </div>
                    ${sourceTab === 'closet' ? `<div class="cps-wardrobe-tool-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-new"><i class="fa-solid fa-plus" aria-hidden="true"></i>新建服装</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-outfit-delete-selected" data-action="outfit-delete-selected" ${selectedCount ? '' : 'disabled'} title="删除服装卡片左上角已勾选的服装"><i class="fa-solid fa-square-check" aria-hidden="true"></i>删除选中 (${selectedCount})</button>
                        <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="outfit-clear-all" ${this.outfits.length ? '' : 'disabled'} title="清空衣柜：不会影响只读的标签库服饰"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>一键清空衣柜</button>
                    </div>` : ''}
                </div>
                ${sourceTab === 'closet' ? this.outfitClosetPageHtml() : this.libraryOutfitPageHtml()}
            </section>`;
    }

    outfitClosetPageHtml() {
        const ui = this.uiState();
        const partFilter = ui.activeOutfitPart || 'all';
        const filtered = filterOutfits(this.outfits, { category: partFilter, query: this.outfitQuery });
        const selected = this.selectedMixOutfits();
        const tray = selected.length
            ? `<div class="cps-mix-tray" id="cps-mix-tray">
                    <span class="cps-mix-tray-title"><i class="fa-solid fa-layer-group"></i>混搭槽 ${selected.length} 件：${selected.map((outfit) => `<span class="cps-mix-tag">${htmlValue(outfit.name)}<button type="button" data-action="outfit-mix-toggle" data-id="${htmlValue(outfit.id)}" title="移出混搭槽" aria-label="移出 ${htmlValue(outfit.name)}">×</button></span>`).join('')}</span>
                    <span class="cps-mix-tray-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-combine-write" data-mode="append">合成写入编辑区</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-combine-write" data-mode="replace">替换写入</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-save-set">另存为新套装</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-mix-clear">清空</button>
                    </span>
                </div>`
            : '<div class="cps-mix-hint cps-meta" title="勾选服装卡片左上角的小方框即可跨部位多选"><i class="fa-solid fa-circle-info" aria-hidden="true"></i>点服装卡片左上角勾选框可跨部位多选（上装 + 下装 + 鞋袜 + 配饰），再「合成写入编辑区」或「另存为新套装」。</div>';
        return `
            <div class="cps-wardrobe-filters cps-outfit-part-filters">
                <span class="cps-filter-label">部位</span>
                <div class="cps-filter-chips">${this.partChipsHtml(partFilter, 'outfit-part-filter', this.outfits)}</div>
            </div>
            <div class="cps-wardrobe-search-row">
                <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-outfit-search" class="cps-input" type="search" placeholder="搜索服装名称 / 描述 / 来源角色" value="${htmlValue(this.outfitQuery)}" autocomplete="off"></div>
                <span class="cps-meta">${filtered.length} / ${this.outfits.length} 件</span>
            </div>
            ${tray}
            ${this.mixPreviewHtml({ character: null })}
            <div class="cps-outfit-list cps-gallery-grid" id="cps-outfit-closet-list">${this.outfitClosetListHtml({ outfits: filtered })}</div>`;
    }

    outfitPartIcon(partId) {
        const icons = {
            set: 'fa-layer-group',
            top: 'fa-shirt',
            bottom: 'fa-socks',
            dress: 'fa-person-dress',
            outerwear: 'fa-vest',
            underwear: 'fa-heart',
            footwear: 'fa-shoe-prints',
            accessory: 'fa-hat-cowboy',
            other: 'fa-shirt',
        };
        return icons[partId] || 'fa-shirt';
    }

    outfitCardHtml(outfit) {
        const selected = this.mixOutfitIds.has(outfit.id);
        const badge = buildOutfitSourceBadge(outfit, this.characters);
        const preview = this.outfitPreviewInfo(outfit);
        const url = preview?.blob ? this.trackUrl(preview.blob, this.wardrobeRenderUrls) : '';
        const partLabel = outfitPartLabel(outfit.category);
        const fullPrompt = outfitPromptText(outfit);
        const cardTitle = [outfit.name, partLabel, badge, fullPrompt].filter(Boolean).join(' · ');
        const promptOpen = this.expandedOutfitPromptIds.has(outfit.id);
        return `
            <article class="cps-outfit-card cps-gallery-card ${selected ? 'is-selected' : ''} ${promptOpen ? 'is-prompt-open' : ''}" data-outfit-id="${htmlValue(outfit.id)}" title="${htmlValue(cardTitle)}">
                <div class="cps-gallery-cover-wrap">
                    <button type="button" class="cps-gallery-cover" data-action="outfit-detail-open" data-id="${htmlValue(outfit.id)}" title="${htmlValue(cardTitle)}">
                        ${url
        ? `<img class="cps-gallery-img" src="${htmlValue(url)}" alt="${htmlValue(outfit.name)} 预览" loading="lazy">`
        : `<span class="cps-gallery-placeholder cps-gallery-placeholder-outfit"><i class="fa-solid ${this.outfitPartIcon(outfit.category)}"></i><span>${htmlValue(partLabel)}</span></span>`}
                        <span class="cps-gallery-overlay cps-outfit-overlay">
                            <span class="cps-outfit-prompt cps-outfit-overlay-name" title="${htmlValue(cardTitle)}">${htmlValue(outfit.name)}</span>
                        </span>
                    </button>
                    <button type="button" class="cps-outfit-select" data-action="outfit-mix-toggle" data-id="${htmlValue(outfit.id)}" aria-pressed="${selected ? 'true' : 'false'}" title="${selected ? '移出混搭槽' : '加入混搭槽'}"><i class="fa-solid ${selected ? 'fa-square-check' : 'fa-square'}"></i></button>
                    <div class="cps-outfit-cover-actions">
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="outfit-edit" data-id="${htmlValue(outfit.id)}" title="编辑服装" aria-label="编辑服装"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="outfit-delete" data-id="${htmlValue(outfit.id)}" title="删除服装" aria-label="删除服装"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>
                ${promptOpen ? `<div class="cps-outfit-prompt-full" data-prompt-panel="${htmlValue(outfit.id)}">
                    <div class="cps-outfit-prompt-full-text">${htmlValue(fullPrompt)}</div>
                    <div class="cps-outfit-prompt-full-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-prompt-copy" data-id="${htmlValue(outfit.id)}"><i class="fa-solid fa-copy"></i>一键复制</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-prompt-preview" data-id="${htmlValue(outfit.id)}">收起</button>
                    </div>
                </div>` : ''}
                <div class="cps-outfit-card-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="append" title="把服装描述追加写入编辑区"><i class="fa-solid fa-file-import" aria-hidden="true"></i>写入</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="replace" title="把服装描述替换写入编辑区"><i class="fa-solid fa-rotate" aria-hidden="true"></i>替换</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-prompt-preview" data-id="${htmlValue(outfit.id)}" title="预览完整提示词" aria-expanded="${promptOpen ? 'true' : 'false'}"><i class="fa-solid fa-eye" aria-hidden="true"></i>预览</button>
                </div>
            </article>`;
    }

    outfitClosetListHtml({ outfits = [] } = {}) {
        if (!this.outfits.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-shirt"></i>衣柜还是空的。点上方「新建服装」手动添加，或用「从世界书 / 数据库提取」批量入库。</div>';
        }
        if (!outfits.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>没有符合筛选条件的服装。</div>';
        }
        return outfits.map((outfit) => this.outfitCardHtml(outfit)).join('');
    }

    renderOutfitClosetList() {
        const el = this.root?.querySelector('#cps-outfit-closet-list');
        if (!el) return;
        const category = this.uiState().activeOutfitPart || 'all';
        const filtered = filterOutfits(this.outfits, { category, query: this.outfitQuery });
        el.innerHTML = this.outfitClosetListHtml({ outfits: filtered });
        const detailCount = this.root?.querySelector('#cps-detail-outfit-count');
        if (detailCount) detailCount.textContent = `${filtered.length} / ${this.outfits.length} 件`;
    }

    filterLibraryOutfitItems(data) {
        const part = this.libraryOutfitPart || 'all';
        const buckets = data.buckets || {};
        let list;
        if (part === 'all') {
            list = [];
            for (const id of [...OUTFIT_PART_IDS, 'other']) list.push(...(buckets[id] || []));
        } else {
            list = buckets[part] || [];
        }
        const needle = String(this.libraryOutfitQuery || '').trim().toLowerCase();
        if (!needle) return list;
        return list.filter((item) => `${item.zh || ''} ${item.en || ''} ${item.categoryName || ''}`.toLowerCase().includes(needle));
    }

    libraryOutfitPageHtml() {
        const data = collectLibraryOutfitBuckets(this.tags, this.categories);
        const activePart = this.libraryOutfitPart || 'all';
        const filtered = this.filterLibraryOutfitItems(data);
        const partChips = [this.filterChip('全部', 'all', activePart === 'all', 'library-outfit-part', { count: data.total, part: 'all' })];
        for (const part of OUTFIT_PARTS) {
            partChips.push(this.filterChip(part.short, part.id, activePart === part.id, 'library-outfit-part', { count: data.counts[part.id] || 0, part: part.id }));
        }
        partChips.push(this.filterChip('其他服饰', 'other', activePart === 'other', 'library-outfit-part', { count: data.counts.other || 0, part: 'other' }));
        const slot = this.libraryOutfitSlot || [];
        const slotHtml = slot.length
            ? `<div class="cps-mix-tray" id="cps-library-slot">
                    <span class="cps-mix-tray-title"><i class="fa-solid fa-bag-shopping"></i>穿搭槽 ${slot.length} 件：${slot.map((item) => `<span class="cps-mix-tag">${htmlValue(item.zh || item.en)}<button type="button" data-action="library-outfit-slot-remove" data-id="${htmlValue(item.id)}" title="移除" aria-label="移除 ${htmlValue(item.zh || item.en)}">×</button></span>`).join('')}</span>
                    <span class="cps-mix-tray-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="library-outfit-slot-write" data-mode="append">穿搭槽写入（追加）</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="library-outfit-slot-write" data-mode="replace">替换写入</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="library-outfit-slot-clear">清空</button>
                    </span>
                </div>`
            : '';
        return `
            <div class="cps-library-outfit-note"><i class="fa-solid fa-lock"></i>只读映射：直接读取本地标签库中含「服饰 / 服装 / 汉服 / 鞋 / 配饰 / 内衣 / 穿搭」等分类的标签，不会把标签复制进衣柜数据库。</div>
            <div class="cps-wardrobe-filters cps-outfit-part-filters">
                <span class="cps-filter-label">部位</span>
                <div class="cps-filter-chips">${partChips.join('')}</div>
            </div>
            <div class="cps-wardrobe-search-row">
                <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-library-outfit-search" class="cps-input" type="search" placeholder="搜索标签库服饰中文或英文" value="${htmlValue(this.libraryOutfitQuery)}" autocomplete="off"></div>
                <span class="cps-meta" id="cps-library-outfit-count">${filtered.length} 个标签 · 来自 ${data.categories.length} 个分类</span>
            </div>
            ${slotHtml}
            <div class="cps-library-outfit-list" id="cps-library-outfit-list">${this.libraryOutfitListHtml()}</div>`;
    }

    libraryOutfitListHtml() {
        const data = collectLibraryOutfitBuckets(this.tags, this.categories);
        if (!data.total) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-book"></i>当前标签库里没有服饰相关分类（服饰 / 服装 / 汉服 / 鞋 / 配饰 / 内衣 / 穿搭 等）。</div>';
        }
        const all = this.filterLibraryOutfitItems(data);
        if (!all.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>没有匹配的服饰标签。</div>';
        }
        const visible = all.slice(0, this.libraryOutfitLimit);
        return `
            <div class="cps-library-outfit-grid">
                ${visible.map((item) => `
                    <article class="cps-lib-outfit-item" data-tag-id="${htmlValue(item.id)}">
                        <div class="cps-lib-outfit-main">
                            <b>${htmlValue(item.zh || item.en)}</b>
                            <span class="cps-meta">${htmlValue(item.en)}</span>
                            <span class="cps-badge cps-badge-part">${htmlValue(outfitPartLabel(item.part === 'other' ? 'other' : item.part))}</span>
                            ${item.categoryName ? `<span class="cps-meta">${htmlValue(item.categoryName)}</span>` : ''}
                        </div>
                        <div class="cps-lib-outfit-actions">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="library-outfit-add" data-id="${htmlValue(item.id)}">加入穿搭槽</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="library-outfit-write" data-id="${htmlValue(item.id)}" data-mode="append">写入</button>
                        </div>
                    </article>`).join('')}
            </div>
            ${all.length > visible.length ? `<div class="cps-grid-more"><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="library-outfit-more">显示更多（已显示 ${visible.length} / ${all.length}）</button></div>` : ''}`;
    }

    renderLibraryOutfitList() {
        if (!this.root) return;
        const listEl = this.root.querySelector('#cps-library-outfit-list');
        if (!listEl) return;
        listEl.innerHTML = this.libraryOutfitListHtml();
        const countEl = this.root.querySelector('#cps-library-outfit-count');
        if (countEl) {
            const data = collectLibraryOutfitBuckets(this.tags, this.categories);
            countEl.textContent = `${this.filterLibraryOutfitItems(data).length} 个标签 · 来自 ${data.categories.length} 个分类`;
        }
    }

    /* ----------------------- outfit detail dialog ----------------------- */

    outfitPreviewFrameHtml(outfit, bucket) {
        const preview = this.outfitPreviewInfo(outfit);
        const url = preview?.blob ? this.trackUrl(preview.blob, bucket) : '';
        if (!url) {
            return `<div class="cps-gallery-placeholder cps-gallery-placeholder-outfit cps-outfit-preview-placeholder"><i class="fa-solid ${this.outfitPartIcon(outfit?.category || 'set')}"></i><span>${htmlValue(outfitPartLabel(outfit?.category || 'set'))} · 暂无预览图</span></div>`;
        }
        return `<img src="${htmlValue(url)}" alt="${htmlValue(outfit?.name || '服装预览')}" class="cps-outfit-preview-img">`;
    }

    openOutfitDialog(id = '') {
        const existing = id ? this.outfits.find((outfit) => outfit.id === id) : null;
        const draft = existing || normalizeOutfit({ name: '', category: 'set', style: 'moss', prompt: '', sourceType: 'manual', sourceName: '手动' });
        const modalUrls = [];
        const state = {
            record: existing ? normalizeOutfit(existing) : null,
            draft: { ...draft, previewHistoryId: draft.previewHistoryId || '' },
            pickerSource: existing?.sourceCharacterId ? 'character' : 'all',
            generatedResult: null,
            purePromptOpen: true,
            purePromptDirty: false,
            urls: modalUrls,
        };
        const initialPurePrompt = buildOutfitOnlyPrompt(draft, { style: draft.style }).positive;
        const modal = this.openAppDialog({
            title: existing ? `编辑服装 · ${existing.name}` : '新建服装预设',
            subtitle: '服装只记录服装本身；可设置预览图，或一键生成无人物纯服装预览图。',
            wide: true,
            extraClass: 'cps-outfit-dialog',
            onClose: () => {
                this.revokeUrls(modalUrls);
            },
            body: `
                <div class="cps-outfit-detail" id="cps-outfit-detail">
                    <div class="cps-outfit-detail-layout">
                        <div class="cps-outfit-detail-preview">
                            <div class="cps-outfit-preview-frame" id="cps-outfit-preview-frame">${this.outfitPreviewFrameHtml(state.record || state.draft, modalUrls)}</div>
                            <div class="cps-outfit-preview-actions">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="pick-toggle"><i class="fa-solid fa-images"></i>从图库选择预览图</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="upload"><i class="fa-solid fa-upload"></i>本地上传预览图</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="generate"><i class="fa-solid fa-wand-magic-sparkles"></i>生成纯服装预览图（无人物）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="generate" data-regenerate="1"><i class="fa-solid fa-rotate-right"></i>不满意，换种子重生成</button>
                            </div>
                            <div class="cps-outfit-pure-prompt ${state.purePromptOpen ? 'is-open' : 'is-collapsed'}" id="cps-outfit-pure-prompt-panel">
                                <div class="cps-outfit-pure-prompt-head">
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-outfit-action="pure-prompt-toggle" aria-expanded="${state.purePromptOpen ? 'true' : 'false'}"><i class="fa-solid fa-chevron-${state.purePromptOpen ? 'down' : 'right'}"></i>查看 / 微调纯服装生图提示词</button>
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-outfit-action="pure-prompt-reset"><i class="fa-solid fa-rotate-left"></i>恢复默认模板</button>
                                </div>
                                <div class="cps-outfit-pure-prompt-body" id="cps-outfit-pure-prompt-body" ${state.purePromptOpen ? '' : 'hidden'}>
                                    <textarea id="cps-outfit-pure-prompt" class="cps-input cps-code-editor" rows="5" spellcheck="false" aria-label="纯服装生图提示词">${htmlValue(initialPurePrompt)}</textarea>
                                    <span class="cps-meta" id="cps-outfit-pure-prompt-note">随「服装描述」与「风格」实时更新；手动修改后优先按上方提示词提交生图，点「恢复默认模板」可重新同步。</span>
                                </div>
                            </div>
                            <div class="cps-outfit-gallery-picker" id="cps-outfit-gallery-picker" hidden>
                                <div class="cps-outfit-picker-head">
                                    <div class="cps-segmented" role="group" aria-label="图库来源">
                                        <button type="button" data-outfit-action="picker-source" data-source="character">当前角色图库</button>
                                        <button type="button" data-outfit-action="picker-source" data-source="all">全部历史图库</button>
                                    </div>
                                    <span class="cps-meta">点选任意一张即设为服装预览图</span>
                                </div>
                                <div class="cps-outfit-picker-grid" id="cps-outfit-picker-grid"></div>
                            </div>
                            <div class="cps-outfit-generate-result" id="cps-outfit-generate-result"></div>
                        </div>
                        <div class="cps-outfit-detail-fields">
                            <label class="cps-field"><span>服装名称</span><input id="cps-outfit-name" class="cps-input" type="text" value="${htmlValue(draft.name)}" placeholder="例如 顾采薇·月白汉服"></label>
                            <div class="cps-settings-grid cps-settings-grid-2">
                                <label class="cps-field"><span>部位分类</span><select id="cps-outfit-category" class="cps-input cps-select">${OUTFIT_PARTS.map((part) => `<option value="${part.id}" ${selectedValue(draft.category, part.id)}>${htmlValue(part.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>风格</span><select id="cps-outfit-style" class="cps-input cps-select">${CHARACTER_STYLES.map((style) => `<option value="${style.id}" ${selectedValue(draft.style, style.id)}>${htmlValue(style.label)}</option>`).join('')}</select></label>
                            </div>
                            <label class="cps-field"><span>来源角色</span><input id="cps-outfit-source-input" class="cps-input" type="text" value="${htmlValue(draft.sourceCharacterName || '')}" readonly placeholder="无（独立服装）"></label>
                            <label class="cps-field"><span>服装描述 / 提示词</span><textarea id="cps-outfit-prompt" class="cps-input" rows="5" placeholder="例如：月白色交领汉服，宽袖长裙，腰间系淡青色丝带。">${htmlValue(draft.prompt)}</textarea></label>
                            <div class="cps-meta" id="cps-outfit-detail-meta">${state.record ? `上次更新：${htmlValue(formatDateTime(state.record.updatedAt))}` : '新建后会自动保存到衣柜数据库'}</div>
                        </div>
                    </div>
                </div>`,
        });

        const saveFromForm = async ({ silent = false, closeAfter = false } = {}) => {
            const name = String(modal.body.querySelector('#cps-outfit-name').value || '').trim();
            const prompt = String(modal.body.querySelector('#cps-outfit-prompt').value || '').trim();
            const category = normalizeOutfitPart(modal.body.querySelector('#cps-outfit-category').value, 'set');
            const style = normalizeCharacterStyle(modal.body.querySelector('#cps-outfit-style').value, 'moss');
            if (!name) {
                toast('服装名称不能为空。', 'error');
                return null;
            }
            if (!prompt) {
                toast('服装描述不能为空。', 'error');
                return null;
            }
            const base = state.record || {};
            const record = normalizeOutfit({
                ...base,
                id: base.id || makeWardrobeId('outfit'),
                name,
                category,
                style,
                prompt,
                sourceType: base.sourceType || 'manual',
                sourceName: base.sourceName || '手动',
                sourceCharacterId: base.sourceCharacterId || '',
                sourceCharacterName: base.sourceCharacterName || '',
                previewHistoryId: state.draft.previewHistoryId || '',
                previewBlob: state.draft.previewBlob || null,
                previewThumbBlob: state.draft.previewThumbBlob || null,
                updatedAt: new Date().toISOString(),
            });
            await saveOutfit(record);
            state.record = record;
            await this.reloadWardrobeData();
            this.renderWardrobe();
            const metaEl = modal.body.querySelector('#cps-outfit-detail-meta');
            if (metaEl) metaEl.textContent = `上次更新：${formatDateTime(record.updatedAt)}`;
            if (!silent) toast(base.id ? '服装已更新。' : `服装「${record.name}」已保存。`, 'success');
            if (closeAfter) modal.close();
            return record;
        };

        const refreshPreview = () => {
            const frame = modal.body.querySelector('#cps-outfit-preview-frame');
            if (frame) frame.innerHTML = this.outfitPreviewFrameHtml(state.record || state.draft, modalUrls);
        };

        const purePromptNoteText = () => (state.purePromptDirty
            ? '已手动修改：生成时优先使用上方提示词，点「恢复默认模板」可重新同步服装描述。'
            : '随「服装描述」与「风格」实时更新；手动修改后优先按上方提示词提交生图，点「恢复默认模板」可重新同步。');

        const refreshPurePrompt = ({ force = false } = {}) => {
            const textarea = modal.body.querySelector('#cps-outfit-pure-prompt');
            const note = modal.body.querySelector('#cps-outfit-pure-prompt-note');
            if (note) note.textContent = purePromptNoteText();
            if (!textarea) return;
            if (!force && state.purePromptDirty) return;
            const prompt = String(modal.body.querySelector('#cps-outfit-prompt')?.value || '').trim();
            const style = normalizeCharacterStyle(modal.body.querySelector('#cps-outfit-style')?.value, 'moss');
            textarea.value = buildOutfitOnlyPrompt({ prompt, style }, { style }).positive;
        };

        modal.body.addEventListener('input', (event) => {
            if (event.target.id === 'cps-outfit-prompt') {
                refreshPurePrompt();
            } else if (event.target.id === 'cps-outfit-pure-prompt') {
                state.purePromptDirty = true;
                const note = modal.body.querySelector('#cps-outfit-pure-prompt-note');
                if (note) note.textContent = purePromptNoteText();
            }
        });

        modal.body.addEventListener('change', (event) => {
            if (event.target.id === 'cps-outfit-style') {
                refreshPurePrompt();
            }
        });

        const renderPickerGrid = () => {
            const grid = modal.body.querySelector('#cps-outfit-picker-grid');
            if (!grid) return;
            modal.body.querySelectorAll('[data-outfit-action="picker-source"]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.source === state.pickerSource);
            });
            const targetCharacterId = state.record?.sourceCharacterId || this.uiState().activeCharacterId;
            const records = (this.historyRecords || []).filter((record) => record.images?.[0] && (state.pickerSource === 'all' || (record.characterIds || []).includes(targetCharacterId)));
            if (!records.length) {
                grid.innerHTML = `<div class="cps-inline-empty cps-inline-empty-sm"><i class="fa-solid fa-images"></i>${state.pickerSource === 'character' ? '当前角色图库还没有图片，可切到「全部历史图库」选择。' : '总历史里还没有图片。'}</div>`;
                return;
            }
            grid.innerHTML = records.map((record) => {
                const image = record.images[0];
                const url = this.trackUrl(image.thumbBlob || image.blob, modalUrls);
                return `<button type="button" class="cps-outfit-picker-item" data-outfit-action="pick-history" data-history-id="${htmlValue(record.id)}" title="设为服装预览图">${url ? `<img src="${htmlValue(url)}" alt="图库图片" loading="lazy">` : '<span class="cps-meta">无图</span>'}</button>`;
            }).join('');
        };

        const showGenerated = (result) => {
            const box = modal.body.querySelector('#cps-outfit-generate-result');
            if (!box) return;
            const image = result?.images?.[0];
            const url = image?.blob ? this.trackUrl(image.blob, modalUrls) : '';
            box.innerHTML = url
                ? `<div class="cps-outfit-generated"><img src="${htmlValue(url)}" alt="纯服装生成结果"><span class="cps-meta">已自动设为该服装预览图并写入总历史（服装静物，seed ${htmlValue(result.seed)}）</span></div>`
                : '';
        };

        modal.body.addEventListener('click', async (event) => {
            const btn = event.target.closest?.('[data-outfit-action]');
            if (!btn) return;
            event.preventDefault();
            const action = btn.dataset.outfitAction;
            try {
                if (action === 'pure-prompt-toggle') {
                    state.purePromptOpen = !state.purePromptOpen;
                    const bodyEl = modal.body.querySelector('#cps-outfit-pure-prompt-body');
                    if (bodyEl) bodyEl.hidden = !state.purePromptOpen;
                    btn.setAttribute('aria-expanded', state.purePromptOpen ? 'true' : 'false');
                    const chevron = btn.querySelector('i');
                    if (chevron) chevron.className = `fa-solid fa-chevron-${state.purePromptOpen ? 'down' : 'right'}`;
                    return;
                }
                if (action === 'pure-prompt-reset') {
                    state.purePromptDirty = false;
                    refreshPurePrompt({ force: true });
                    toast('已恢复默认纯服装生图提示词模板。', 'info');
                    return;
                }
                if (action === 'pick-toggle') {
                    const picker = modal.body.querySelector('#cps-outfit-gallery-picker');
                    if (!picker) return;
                    picker.hidden = !picker.hidden;
                    if (!picker.hidden) renderPickerGrid();
                    return;
                }
                if (action === 'picker-source') {
                    state.pickerSource = btn.dataset.source === 'character' ? 'character' : 'all';
                    renderPickerGrid();
                    return;
                }
                if (action === 'pick-history') {
                    const record = (this.historyRecords || []).find((item) => item.id === btn.dataset.historyId);
                    const image = record?.images?.[0];
                    if (!record || !image) return;
                    if (state.record) {
                        const updated = normalizeOutfit({ ...state.record, previewHistoryId: record.id, previewBlob: null, previewThumbBlob: null, updatedAt: new Date().toISOString() });
                        await saveOutfit(updated);
                        state.record = updated;
                        await this.reloadWardrobeData();
                        this.renderWardrobe();
                    } else {
                        state.draft.previewHistoryId = record.id;
                        state.draft.previewBlob = null;
                        state.draft.previewThumbBlob = null;
                    }
                    refreshPreview();
                    toast('已设为服装预览图。', 'success');
                    return;
                }
                if (action === 'upload') {
                    const file = await pickFile({ accept: 'image/*' });
                    if (!file) return;
                    const blob = file;
                    const thumb = await createImageThumbnail(blob).catch(() => null);
                    if (state.record) {
                        const updated = normalizeOutfit({ ...state.record, previewBlob: blob, previewThumbBlob: thumb, previewHistoryId: '', updatedAt: new Date().toISOString() });
                        await saveOutfit(updated);
                        state.record = updated;
                        await this.reloadWardrobeData();
                        this.renderWardrobe();
                    } else {
                        state.draft.previewBlob = blob;
                        state.draft.previewThumbBlob = thumb;
                        state.draft.previewHistoryId = '';
                    }
                    refreshPreview();
                    toast('已上传服装预览图。', 'success');
                    return;
                }
                if (action === 'generate') {
                    const promptOverride = String(modal.body.querySelector('#cps-outfit-pure-prompt')?.value || '').trim();
                    const saved = await saveFromForm({ silent: true });
                    if (!saved) return;
                    const regenerate = btn.dataset.regenerate === '1';
                    await this.generatePureOutfitPreview(saved.id, {
                        regenerate,
                        promptOverride,
                        onResult: (result) => {
                            const updated = this.outfits.find((item) => item.id === saved.id) || saved;
                            state.record = normalizeOutfit(updated);
                            refreshPreview();
                            showGenerated(result);
                        },
                    });
                    return;
                }
            } catch (error) {
                this.reportError(error, '服装详情操作失败');
            }
        });

        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存服装';
        save.addEventListener('click', async () => {
            const saved = await saveFromForm({ closeAfter: true });
            if (!saved) return;
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    /* ---------------------- pure outfit generation ---------------------- */

    async generatePureOutfitPreview(outfitId, { regenerate = false, onResult = null, promptOverride = '' } = {}) {
        const outfit = this.outfits.find((item) => item.id === outfitId);
        if (!outfit) {
            toast('找不到要生成预览的服装。', 'error');
            return;
        }
        const built = buildOutfitOnlyPrompt(outfit, { style: outfit.style, promptOverride });
        await this.generate({
            mode: 'outfit-only',
            outfitId,
            outfit,
            prompt: built,
            regenerate,
            onSuccess: async (result) => {
                const image = result?.images?.[0];
                const latest = this.outfits.find((item) => item.id === outfitId) || outfit;
                const updated = normalizeOutfit({
                    ...latest,
                    previewHistoryId: result.record?.id || '',
                    previewBlob: image?.blob || null,
                    previewThumbBlob: image?.thumbBlob || image?.thumb || null,
                    updatedAt: new Date().toISOString(),
                });
                await saveOutfit(updated);
                await this.reloadWardrobeData();
                this.renderWardrobe();
                toast('纯服装预览图已生成并设为服装封面。', 'success', { hint: `seed ${result.seed}` });
                if (typeof onResult === 'function') onResult(result);
            },
            onError: (error) => {
                if (typeof onResult === 'function') onResult(null);
                this.reportError(error, '生成纯服装预览图失败');
            },
        });
    }

    /* --------------------------- quick workbench --------------------------- */

    quickClassifyHtml() {
        const chars = (this.pendingClassifyCharacterIds || []).map((id) => this.activeCharacter(id)).filter(Boolean);
        const loraLinked = chars.some((character) => character.autoApplyBoundLoras && (character.boundLoras || []).length);
        return `<span class="cps-quick-classify-label">归类到：</span>
            ${chars.length
        ? chars.map((character) => `<span class="cps-classify-chip" data-character-id="${htmlValue(character.id)}">${htmlValue(character.name)}<button type="button" data-action="quick-remove-character" data-id="${htmlValue(character.id)}" aria-label="取消归类 ${htmlValue(character.name)}">×</button></span>`).join('')
        : '<span class="cps-meta">未指定（仅进总图库）</span>'}
            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-add-character"><i class="fa-solid fa-plus"></i>添加</button>
            ${loraLinked ? '<span class="cps-quick-lora-note"><i class="fa-solid fa-link"></i>已联动角色绑定 LoRA</span>' : ''}`;
    }

    quickSummaryText() {
        const text = String(this.editorText || '').replace(/\s+/g, ' ').trim();
        const chars = (this.pendingClassifyCharacterIds || []).map((id) => this.activeCharacter(id)).filter(Boolean);
        const classify = chars.length ? `归类 ${chars.map((character) => character.name).join('、')}` : '未指定归类';
        if (!text) return `提示词为空 · ${classify}`;
        const clipped = text.length > 40 ? `${text.slice(0, 40)}…` : text;
        return `${clipped} · ${classify}`;
    }

    quickWorkbenchHtml() {
        const ui = this.uiState();
        const mobile = this.isMobileViewport();
        const collapsed = mobile ? !this.mobileQuickExpanded : Boolean(ui.wardrobeQuickCollapsed);
        const result = this.previewResult;
        const url = this.previewUrls?.[0] || '';
        const activeChar = this.activeCharacter(ui.activeCharacterId);
        const summary = this.quickSummaryText();
        return `
            <section class="cps-card cps-quick-workbench ${collapsed ? 'is-collapsed' : ''} ${mobile ? 'is-mobile' : ''}" id="cps-quick-workbench">
                <div class="cps-card-head">
                    <div class="cps-card-heading">
                        <b>快捷出图工作台</b>
                        <span class="cps-meta">与主「标签工作台」实时同步同一份草稿，可直接在角色与衣柜页微调并出图</span>
                        <span class="cps-quick-summary" id="cps-quick-summary">${htmlValue(summary)}</span>
                    </div>
                    <div class="cps-quick-head-actions">
                        ${mobile && collapsed ? '<button type="button" class="cps-btn cps-btn-primary cps-btn-sm cps-quick-bar-generate" data-action="quick-generate" aria-label="一键生成"><i class="fa-solid fa-bolt" aria-hidden="true"></i>一键生成</button>' : ''}
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-quick-toggle-btn" data-action="quick-toggle" aria-expanded="${collapsed ? 'false' : 'true'}"><i class="fa-solid fa-chevron-${collapsed ? 'up' : 'down'}" aria-hidden="true"></i>${mobile ? (collapsed ? '展开微调' : '收起') : (collapsed ? '展开' : '折叠')}</button>
                    </div>
                </div>
                <div class="cps-quick-body">
                    <textarea id="cps-quick-editor-text" class="cps-input cps-quick-textarea" rows="3" spellcheck="false" placeholder="当前组合提示词会实时同步到这里，也可以在这里直接微调。">${htmlValue(this.editorText)}</textarea>
                    <div class="cps-quick-toolbar">
                        <div class="cps-quick-tool-left">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-clear"><i class="fa-solid fa-eraser"></i>清空</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-open-main"><i class="fa-solid fa-up-right-from-square"></i>切到主工作台细调</button>
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="story-prompt-open" title="读取最近酒馆剧情，联动角色库生成提示词"><i class="fa-solid fa-book-open"></i>剧情生词</button>
                        </div>
                        <div class="cps-quick-classify" id="cps-quick-classify">${this.quickClassifyHtml()}</div>
                    </div>
                    <div class="cps-quick-run-row">
                        <div class="cps-quick-run-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="quick-generate" id="cps-quick-generate"><i class="fa-solid fa-bolt"></i>一键生成</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-abort" id="cps-quick-abort"><i class="fa-solid fa-stop"></i>中止生成</button>
                        </div>
                        <button type="button" class="cps-quick-params" data-action="quick-open-settings" id="cps-quick-params" title="点击跳到出图设置修改参数"></button>
                        <div class="cps-quick-progress" id="cps-quick-progress">
                            <div class="cps-progress-track"><div class="cps-progress-fill" id="cps-quick-progress-fill" style="width:0%"></div></div>
                            <span class="cps-meta" id="cps-quick-status">队列空闲</span>
                        </div>
                    </div>
                    <div class="cps-quick-preview" id="cps-quick-preview">
                        ${url ? `<div class="cps-quick-preview-card">
                            <button type="button" class="cps-quick-preview-img" data-action="quick-preview-zoom" title="点击放大"><img src="${htmlValue(url)}" alt="本次生成预览"></button>
                            <div class="cps-quick-preview-side">
                                <div class="cps-result-meta">
                                    <span class="cps-pill cps-pill-accent">seed ${htmlValue(result.record?.seed)}</span>
                                    <span class="cps-pill">${htmlValue(result.record?.gen?.width)}×${htmlValue(result.record?.gen?.height)}</span>
                                    ${result.record?.characterIds?.length ? `<span class="cps-pill">已归类 ${result.record.characterIds.length} 个角色</span>` : ''}
                                    ${result.record?.outfitIds?.length ? '<span class="cps-pill">服装静物</span>' : ''}
                                </div>
                                <div class="cps-quick-preview-actions">
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-send-chat"><i class="fa-solid fa-comment"></i>发送到当前聊天</button>
                                    ${activeChar ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-set-character-cover"><i class="fa-solid fa-image"></i>设为「${htmlValue(activeChar.name)}」封面</button>` : ''}
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-regenerate"><i class="fa-solid fa-rotate-right"></i>重新生成</button>
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-download"><i class="fa-solid fa-download"></i>下载</button>
                                </div>
                            </div>
                        </div>` : `<div class="cps-quick-preview-empty cps-meta"><i class="fa-solid fa-image"></i>还没有出图。写好后点「一键生成」，结果会在这里显示并自动进入角色图库与总图库。</div>`}
                    </div>
                </div>
            </section>`;
    }

    renderQuickWorkbench() {
        const el = this.root?.querySelector('#cps-quick-workbench');
        if (!el) return;
        const wrapper = document.createElement('div');
        wrapper.innerHTML = this.quickWorkbenchHtml().trim();
        const next = wrapper.firstElementChild;
        if (!next) return;
        el.replaceWith(next);
        this.updateQuickWorkbenchStatus();
    }

    renderQuickClassify() {
        const el = this.root?.querySelector('#cps-quick-classify');
        if (el) el.innerHTML = this.quickClassifyHtml();
        this.updateQuickSummary();
    }

    updateQuickSummary() {
        const el = this.root?.querySelector('#cps-quick-summary');
        if (el) el.textContent = this.quickSummaryText();
    }

    syncQuickEditorText() {
        const quick = this.root?.querySelector('#cps-quick-editor-text');
        if (quick && quick !== document.activeElement) quick.value = this.editorText;
        this.updateQuickSummary();
    }

    updateQuickWorkbenchStatus() {
        const params = this.root?.querySelector('#cps-quick-params');
        const fill = this.root?.querySelector('#cps-quick-progress-fill');
        const status = this.root?.querySelector('#cps-quick-status');
        if (!params && !fill && !status) return;
        const profile = this.currentProfile();
        const gen = profile?.gen || {};
        const stats = this.queue?.stats?.() || { active: 0, pending: 0, concurrency: 2 };
        const progress = this.liveProgress || { stage: '', percent: 0, active: false, error: false };
        if (params) {
            params.textContent = `${profile?.name || '无档案'} · ${gen.width || '?'}×${gen.height || '?'} · ${gen.steps || '?'} 步 · CFG ${gen.cfg ?? '?'}`;
        }
        if (fill) {
            const percent = progress.active ? Math.max(0, Math.min(100, Number(progress.percent) || 0)) : (stats.active || stats.pending ? 4 : 0);
            fill.style.width = `${percent.toFixed(1)}%`;
        }
        if (status) {
            status.textContent = progress.active || stats.active || stats.pending
                ? `${progress.stage || '生成中'} · 队列 ${stats.active}/${stats.pending}`
                : progress.error ? (progress.stage || '生成失败') : progress.aborted ? '已中止' : '队列空闲';
        }
    }

    addPendingClassifyCharacter(characterId) {
        const id = String(characterId || '').trim();
        if (!id || !this.activeCharacter(id)) return;
        if (!Array.isArray(this.pendingClassifyCharacterIds)) this.pendingClassifyCharacterIds = [];
        if (!this.pendingClassifyCharacterIds.includes(id)) this.pendingClassifyCharacterIds.push(id);
        this.renderQuickClassify();
    }

    removePendingClassifyCharacter(characterId) {
        this.pendingClassifyCharacterIds = (this.pendingClassifyCharacterIds || []).filter((id) => id !== characterId);
        this.renderQuickClassify();
    }

    openQuickClassifyDialog() {
        if (!this.characters.length) {
            toast('还没有角色预设，先新建或提取角色。', 'info');
            return;
        }
        const selected = new Set(this.pendingClassifyCharacterIds || []);
        const modal = this.openAppDialog({
            title: '选择本次出图自动归类的角色',
            subtitle: '可多选（多人合照会同时进入多位角色的角色图库，总图库只保留一条记录）。',
            body: `<div class="cps-quick-classify-picker">${this.characters.map((character) => `<label class="cps-check"><input type="checkbox" class="cps-quick-classify-check" value="${htmlValue(character.id)}" ${selected.has(character.id) ? 'checked' : ''}><span><b>${htmlValue(character.name)}</b> · ${htmlValue(genderLabel(character.gender))}${character.autoApplyBoundLoras && (character.boundLoras || []).length ? ' · 已绑定 LoRA' : ''}</span></label>`).join('')}</div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'cps-btn cps-btn-primary';
        confirm.textContent = '保存归类';
        confirm.addEventListener('click', () => {
            this.pendingClassifyCharacterIds = Array.from(modal.body.querySelectorAll('.cps-quick-classify-check:checked')).map((input) => input.value);
            modal.close();
            this.renderQuickClassify();
        });
        actions.append(cancel, confirm);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async quickSetCharacterCover() {
        const character = this.activeCharacter(this.uiState().activeCharacterId);
        if (!character) {
            toast('当前没有打开的角色详情页。', 'info');
            return;
        }
        const record = this.previewResult?.record;
        if (!record) {
            toast('还没有可设为封面的出图结果。', 'info');
            return;
        }
        const image = this.previewImage(0);
        const updated = normalizeCharacter({
            ...character,
            coverHistoryId: record.id,
            coverBlob: null,
            coverThumbBlob: null,
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        if (!Array.isArray(record.characterIds)) record.characterIds = [];
        if (!record.characterIds.includes(character.id)) {
            record.characterIds = [...record.characterIds, character.id];
            await addHistory(record);
            await this.refreshHistoryCache();
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已设为「${character.name}」的封面${image ? '' : ''}。`, 'success');
    }

    /* ----------------------- character cover / profile ----------------------- */

    async characterCoverUploadFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const file = await pickFile({ accept: 'image/*' });
        if (!file) return;
        const blob = file;
        const thumb = await createImageThumbnail(blob).catch(() => null);
        const updated = normalizeCharacter({
            ...character,
            coverBlob: blob,
            coverThumbBlob: thumb,
            coverHistoryId: '',
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已上传「${character.name}」的封面。`, 'success');
    }

    async characterCoverLatestFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const updated = normalizeCharacter({
            ...character,
            coverBlob: null,
            coverThumbBlob: null,
            coverHistoryId: '',
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast('已恢复为自动取最新生图封面。', 'success');
    }

    characterCoverZoom(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const cover = this.characterCoverInfo(character);
        if (!cover?.blob) {
            toast('这个角色还没有封面图。', 'info');
            return;
        }
        this.openImageLightbox(cover.originalBlob || cover.blob, `${character.name} · 角色封面`);
    }

    openImageLightbox(blob, title = '图片预览') {
        if (!blob) {
            toast('图片不可用。', 'info');
            return;
        }
        const url = URL.createObjectURL(blob);
        const modal = this.openAppDialog({
            title,
            wide: true,
            extraClass: 'cps-lightbox-dialog',
            onClose: () => {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    // ignore
                }
            },
            body: `<div class="cps-lightbox"><img src="${htmlValue(url)}" alt="${htmlValue(title)}"></div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-primary';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        actions.appendChild(close);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    }

    async characterProfileSaveFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const modalBody = this.root;
        const name = String(modalBody?.querySelector('#cps-char-detail-name')?.value || '').trim();
        const appearance = String(modalBody?.querySelector('#cps-char-detail-appearance')?.value || '').trim();
        if (!name) {
            toast('角色名不能为空。', 'error');
            return;
        }
        if (appearance && appearanceHasClothing(appearance)) {
            toast('角色外貌里不要写服装描述（裙/衣/裤/鞋/袜/帽/外套/内衣/配饰等），请把服装放进服装预设。', 'error', { title: '人衣分离校验未通过' });
            return;
        }
        const duplicate = this.characters.find((item) => item.id !== character.id && item.name.trim().toLowerCase() === name.toLowerCase());
        if (duplicate) {
            toast(`已经存在同名角色「${duplicate.name}」，请改名或直接编辑已有角色。`, 'error');
            return;
        }
        const boundLoras = [];
        for (const row of this.root?.querySelectorAll('#cps-bound-lora-list .cps-bound-lora-row') || []) {
            const get = (field) => row.querySelector(`[data-bound-field="${field}"]`)?.value || '';
            const lora = normalizeBoundLora({
                name: get('name'),
                strengthModel: Number(get('strengthModel')),
                strengthClip: Number(get('strengthClip')),
                triggerWords: get('triggerWords'),
            });
            if (lora) boundLoras.push(lora);
        }
        const boundCard = this.resolveBoundCardSelection(
            this.root?.querySelector('#cps-char-detail-bound-card')?.value ?? '__current__',
            character,
        );
        const updated = normalizeCharacter({
            ...character,
            name,
            gender: normalizeGender(this.root?.querySelector('#cps-char-detail-gender')?.value),
            style: normalizeCharacterStyle(this.root?.querySelector('#cps-char-detail-style')?.value),
            summary: String(this.root?.querySelector('#cps-char-detail-summary')?.value || '').trim(),
            appearance,
            boundCardKey: boundCard.boundCardKey,
            boundCardName: boundCard.boundCardName,
            boundLoras,
            autoApplyBoundLoras: Boolean(this.root?.querySelector('#cps-char-auto-lora')?.checked),
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`角色「${updated.name}」资料已保存。`, 'success');
    }

    /* --------------------------- history lightbox --------------------------- */

    async afterHistoryMutated() {
        await this.refreshHistoryCache();
        await this.reloadWardrobeData();
        if (this.uiState().activeTab === 'wardrobe') this.renderWardrobe();
    }


    /* ------------------------------------------------------------------ */
    /* Extraction wizard                                                   */
    /* ------------------------------------------------------------------ */

    openExtractWizard() {
        const namesInfo = collectWorldInfoNames(getSTContext());
        const prefs = getExtractPrefs();
        const savedWorld = prefs.worldbook.selectedWorld && namesInfo.names.some((item) => item.name === prefs.worldbook.selectedWorld)
            ? prefs.worldbook.selectedWorld
            : (namesInfo.names[0]?.name || '');
        const state = {
            source: 'worldbook',
            wiNames: namesInfo.names,
            wiSelectedWorld: savedWorld,
            wiEntries: [],
            wiSelectedUids: new Set(),
            wiQuery: '',
            wiLoading: false,
            wiMessage: namesInfo.names.length ? '' : '当前没有检测到已绑定或全局启用的酒馆世界书。可以切换到「龙血玄黄·数据库」或导入数据库 JSON 文件。',
            tables: [],
            shujukuInfo: '',
            shujukuLoading: false,
            shujukuError: '',
            shujukuQuery: '',
            expandedTableIds: new Set(),
            selectedTableIds: new Set(),
            selectedRows: null,
            fileName: '',
            genderFilter: prefs.genderFilter,
            style: prefs.style,
            splitSetParts: prefs.splitSetParts,
            excludeLongText: prefs.excludeLongText,
            mode: normalizeExtractMode(prefs.mode),
            attachRecent: prefs.attachRecent === true,
            attachCount: Number.isFinite(Number(prefs.attachCount)) ? Number(prefs.attachCount) : 3,
            columnOverrides: { ...(prefs.shujuku?.columnOverrides || {}) },
            advancedOpen: false,
            systemPromptOverride: '',
            preview: null,
            running: false,
            error: '',
            prefs,
        };
        const modal = this.openAppDialog({
            title: '提取人物与服装',
            subtitle: '只读读取酒馆世界书或龙血玄黄数据库，严格 JSON 提取后预览勾选再入库。',
            wide: true,
            extraClass: 'cps-extract-dialog',
            onClose: () => {
                if (this.extractState === state) this.extractState = null;
            },
            body: `
                <div class="cps-extract">
                    <div class="cps-ai-route-row cps-extract-route-row" id="cps-x-route-row">
                        ${this.aiRouteBadgeHtml()}
                        <span class="cps-meta">提取请求按当前 AI 服务路由发送（副 API 或酒馆当前 LLM）</span>
                    </div>
                    <div class="cps-extract-source-tabs" role="tablist" aria-label="数据源">
                        <button type="button" class="cps-source-tab is-active" data-xaction="source" data-source="worldbook" title="酒馆世界书"><i class="fa-solid fa-book-atlas"></i><span class="cps-source-tab-text">酒馆世界书</span><span class="cps-source-tab-short">世界书</span></button>
                        <button type="button" class="cps-source-tab" data-xaction="source" data-source="shujuku" title="龙血玄黄·数据库 (shujuku)"><i class="fa-solid fa-database"></i><span class="cps-source-tab-text">龙血玄黄·数据库 (shujuku)</span><span class="cps-source-tab-short">数据库</span></button>
                        <button type="button" class="cps-source-tab" data-xaction="source" data-source="file" title="导入数据库 JSON 文件"><i class="fa-solid fa-file-import"></i><span class="cps-source-tab-text">导入数据库 JSON 文件</span><span class="cps-source-tab-short">JSON</span></button>
                    </div>
                    <section class="cps-extract-section" id="cps-x-source"></section>
                    <section class="cps-extract-section" id="cps-x-config"></section>
                    <section class="cps-extract-section" id="cps-x-preview"></section>
                </div>`,
        });
        state.modal = modal;
        this.extractState = state;
        const headWrap = modal.dialog.querySelector('.cps-dialog-title-wrap');
        if (headWrap) {
            const routeText = describeAiRoute(getTranslationSettings()).text.replace(/^当前 AI：/, '');
            const chip = document.createElement('span');
            chip.className = 'cps-extract-head-route';
            chip.id = 'cps-x-head-route';
            chip.textContent = routeText;
            headWrap.appendChild(chip);
        }
        const body = modal.body;
        body.addEventListener('click', (event) => {
            const btn = event.target.closest?.('[data-xaction]');
            if (!btn || btn.tagName === 'INPUT' || btn.tagName === 'SELECT' || btn.tagName === 'TEXTAREA') return;
            this.handleExtractClick(btn.dataset.xaction, btn, state).catch((error) => this.reportError(error, '提取向导操作失败'));
        });
        body.addEventListener('change', (event) => {
            const target = event.target;
            if (target.matches?.('[data-xcheck]')) {
                this.handleExtractCheck(target.dataset.xcheck, target, state);
            } else if (target.matches?.('[data-xselect]')) {
                this.handleExtractSelect(target.dataset.xselect, target, state).catch((error) => this.reportError(error, '读取失败'));
            } else if (target.matches?.('[data-xfield]') && target.tagName === 'SELECT') {
                this.handleExtractFieldInput(target.dataset.xfield, target);
            }
        });
        body.addEventListener('input', (event) => {
            const target = event.target;
            if (target.id === 'cps-x-wi-search') {
                state.wiQuery = target.value;
                this.renderExtractWorldList(state);
            } else if (target.id === 'cps-x-shujuku-search') {
                state.shujukuQuery = target.value;
                this.renderExtractTableList(state);
            } else if (target.id === 'cps-x-prompt') {
                state.systemPromptOverride = target.value;
            } else if (target.dataset?.xfield) {
                this.handleExtractFieldInput(target.dataset.xfield, target);
            }
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions cps-extract-actions';
        footer.innerHTML = `
            <span class="cps-meta" id="cps-x-footer-hint"></span>
            <button type="button" class="cps-btn cps-btn-ghost" data-xfooter="close">关闭</button>
            <button type="button" class="cps-btn cps-btn-primary" data-xfooter="run"><i class="fa-solid fa-wand-magic-sparkles"></i>生成预览</button>
            <button type="button" class="cps-btn cps-btn-primary" data-xfooter="apply" disabled><i class="fa-solid fa-floppy-disk"></i>确认入库</button>`;
        footer.addEventListener('click', (event) => {
            const btn = event.target.closest?.('[data-xfooter]');
            if (!btn) return;
            const kind = btn.dataset.xfooter;
            if (kind === 'close') modal.close();
            else if (kind === 'run') this.runExtractPreview(state).catch((error) => this.reportError(error, '提取失败'));
            else if (kind === 'apply') this.applyExtractionResult(state).catch((error) => this.reportError(error, '入库失败'));
        });
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
        this.renderExtractModal(state);
        if (state.wiSelectedWorld) {
            this.extractLoadWorld(state.wiSelectedWorld).catch(() => {});
        }
    }

    captureExtractScroll(state) {
        const modal = state?.modal;
        if (!modal) return null;
        const tables = modal.body.querySelector('#cps-x-shujuku-tables');
        const world = modal.body.querySelector('#cps-x-wi-list');
        return {
            tables: tables ? tables.scrollTop : null,
            world: world ? world.scrollTop : null,
            body: modal.body.scrollTop,
        };
    }

    restoreExtractScroll(state, snapshot) {
        const modal = state?.modal;
        if (!modal || !snapshot) return;
        const tables = modal.body.querySelector('#cps-x-shujuku-tables');
        if (tables && snapshot.tables !== null && snapshot.tables !== undefined) tables.scrollTop = snapshot.tables;
        const world = modal.body.querySelector('#cps-x-wi-list');
        if (world && snapshot.world !== null && snapshot.world !== undefined) world.scrollTop = snapshot.world;
        if (snapshot.body !== null && snapshot.body !== undefined) modal.body.scrollTop = snapshot.body;
    }

    persistExtractPrefs(state) {
        if (!state) return;
        const prefs = {
            source: state.source,
            genderFilter: state.genderFilter,
            style: state.style,
            splitSetParts: Boolean(state.splitSetParts),
            excludeLongText: state.excludeLongText !== false,
            mode: normalizeExtractMode(state.mode),
            attachRecent: state.attachRecent === true,
            attachCount: Number.isFinite(Number(state.attachCount)) ? Math.max(0, Math.min(20, Math.round(Number(state.attachCount)))) : 3,
        };
        if (state.wiEntries.length || state.wiSelectedWorld) {
            prefs.worldbook = {
                selectedWorld: state.wiSelectedWorld || '',
                selectedUids: Array.from(state.wiSelectedUids || []).map(String),
                hasSelection: state.wiEntries.length > 0,
            };
        }
        if (state.tables.length) {
            const selectedTables = [];
            for (const table of state.tables) {
                if (state.selectedTableIds.has(table.id)) selectedTables.push(String(table.name || table.id));
            }
            const uncheckedRows = [];
            if (state.selectedRows instanceof Set) {
                for (const table of state.tables) {
                    if (!state.selectedTableIds.has(table.id)) continue;
                    const count = tableRowCount(table);
                    const tableName = String(table.name || table.id);
                    for (let index = 0; index < count; index += 1) {
                        if (!state.selectedRows.has(`${table.id}::${index}`)) uncheckedRows.push(`${tableName}::${index}`);
                    }
                }
            }
            prefs.shujuku = {
                selectedTables,
                uncheckedRows,
                hasSelection: true,
                columnOverrides: { ...(state.columnOverrides || {}) },
            };
        }
        try {
            state.prefs = saveExtractPrefs(prefs);
        } catch {
            // settings persistence must never break the wizard
        }
    }

    applyShujukuPrefs(state) {
        const saved = state.prefs?.shujuku;
        if (!saved || saved.hasSelection !== true) return false;
        const byName = new Map(state.tables.map((table) => [String(table.name || table.id), table]));
        const selected = [];
        for (const name of saved.selectedTables || []) {
            const table = byName.get(String(name));
            if (table) selected.push(table.id);
        }
        if (!selected.length && (saved.selectedTables || []).length) return false;
        state.selectedTableIds = new Set(selected);
        const unchecked = new Set((saved.uncheckedRows || []).map(String));
        if (unchecked.size) {
            const rows = new Set();
            for (const table of state.tables) {
                if (!state.selectedTableIds.has(table.id)) continue;
                const count = tableRowCount(table);
                const tableName = String(table.name || table.id);
                for (let index = 0; index < count; index += 1) {
                    if (!unchecked.has(`${tableName}::${index}`)) rows.add(`${table.id}::${index}`);
                }
            }
            state.selectedRows = rows;
        } else {
            state.selectedRows = null;
        }
        state.expandedTableIds = new Set(selected.length ? [selected[0]] : []);
        return true;
    }

    renderExtractModal(state) {
        const modal = state.modal;
        if (!modal || !modal.overlay.isConnected) return;
        const sameSource = state._renderedSource === state.source;
        const scrollSnapshot = sameSource ? this.captureExtractScroll(state) : null;
        modal.body.querySelectorAll('.cps-extract-source-tabs .cps-source-tab').forEach((btn) => {
            const active = btn.dataset.source === state.source;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        const sourceEl = modal.body.querySelector('#cps-x-source');
        if (sourceEl) sourceEl.innerHTML = this.extractSourceHtml(state);
        const configEl = modal.body.querySelector('#cps-x-config');
        if (configEl) configEl.innerHTML = this.extractConfigHtml(state);
        const previewEl = modal.body.querySelector('#cps-x-preview');
        if (previewEl) previewEl.innerHTML = this.extractPreviewHtml(state);
        state._renderedSource = state.source;
        if (scrollSnapshot) this.restoreExtractScroll(state, scrollSnapshot);
        this.updateExtractFooter(state);
        this.updateAiRouteBadges();
    }

    renderExtractPreview(state) {
        const modal = state.modal;
        if (!modal || !modal.overlay.isConnected) return;
        const previewEl = modal.body.querySelector('#cps-x-preview');
        if (previewEl) previewEl.innerHTML = this.extractPreviewHtml(state);
        this.updateExtractFooter(state);
        this.updateAiRouteBadges();
    }

    updateExtractFooter(state) {
        const modal = state.modal;
        if (!modal) return;
        const hint = modal.footer.querySelector('#cps-x-footer-hint');
        if (hint) {
            if (state.running) hint.textContent = '正在调用 LLM 提取…';
            else if (state.preview) hint.textContent = `预览已生成：${state.preview.characters.length} 个角色 / ${state.preview.outfits.length} 件独立服装`;
            else {
                const info = this.computeExtractRows(state);
                hint.textContent = this.extractStatsText(state, info);
            }
        }
        const applyBtn = modal.footer.querySelector('[data-xfooter="apply"]');
        if (applyBtn) applyBtn.disabled = !state.preview || state.running;
        const runBtn = modal.footer.querySelector('[data-xfooter="run"]');
        if (runBtn) {
            runBtn.disabled = state.running;
            runBtn.innerHTML = state.running ? '<i class="fa-solid fa-circle-notch cps-spin"></i>提取中…' : '<i class="fa-solid fa-wand-magic-sparkles"></i>生成预览';
        }
    }

    filteredWorldEntries(state) {
        const needle = String(state.wiQuery || '').trim().toLowerCase();
        if (!needle) return state.wiEntries;
        return state.wiEntries.filter((entry) => `${entry.title || ''} ${(entry.keys || []).join(' ')} ${entry.content || ''}`.toLowerCase().includes(needle));
    }

    extractWorldListHtml(state) {
        if (state.wiLoading) return '<div class="cps-inline-empty"><i class="fa-solid fa-circle-notch cps-spin"></i>正在读取世界书条目…</div>';
        if (!state.wiEntries.length) return `<div class="cps-inline-empty"><i class="fa-solid fa-book"></i>${htmlValue(state.wiMessage || '这本世界书没有可读取的条目。')}</div>`;
        const list = this.filteredWorldEntries(state);
        if (!list.length) return '<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>没有匹配的条目。</div>';
        return list.map((entry) => {
            const uid = String(entry.uid);
            const checked = state.wiSelectedUids.has(uid);
            return `<label class="cps-extract-check-row ${checked ? 'is-selected' : ''}">
                <input type="checkbox" data-xcheck="wi-entry" data-uid="${htmlValue(uid)}" ${checked ? 'checked' : ''}>
                <span class="cps-extract-check-main">
                    <b>${htmlValue(entry.title)}</b>
                    ${entry.keys?.length ? `<span class="cps-meta">关键词：${htmlValue(entry.keys.join(', '))}</span>` : ''}
                    <span class="cps-extract-preview">${htmlValue(truncateText(String(entry.content || '').replace(/\s+/g, ' '), 96))}</span>
                </span>
                ${entry.enabled === false ? '<span class="cps-badge">已禁用</span>' : ''}
            </label>`;
        }).join('');
    }

    renderExtractWorldList(state) {
        const modal = state.modal;
        if (!modal) return;
        const listEl = modal.body.querySelector('#cps-x-wi-list');
        const scrollTop = listEl ? listEl.scrollTop : 0;
        if (listEl) listEl.innerHTML = this.extractWorldListHtml(state);
        if (listEl) listEl.scrollTop = scrollTop;
        const countEl = modal.body.querySelector('#cps-x-wi-count');
        if (countEl) countEl.textContent = state.wiLoading ? '读取中…' : `已选 ${state.wiSelectedUids.size} / ${state.wiEntries.length} 条`;
    }

    extractSourceHtml(state) {
        if (state.source === 'worldbook') {
            if (!state.wiNames.length) {
                return `<div class="cps-extract-note cps-inline-warning"><i class="fa-solid fa-triangle-exclamation"></i><span>${htmlValue(state.wiMessage || '当前没有可用的世界书。')}</span></div>`;
            }
            const options = state.wiNames.map((item) => `<option value="${htmlValue(item.name)}" ${selectedValue(state.wiSelectedWorld, item.name)}>${htmlValue(item.name)}${item.sources?.length ? `（${item.sources.map(worldSourceLabel).join(' / ')}）` : ''}</option>`).join('');
            return `
                <div class="cps-extract-row">
                    <label class="cps-field cps-field-inline"><span>世界书</span><select id="cps-x-wi-world" class="cps-input cps-select" data-xselect="wi-world">${options}</select></label>
                    <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-x-wi-search" class="cps-input" type="search" placeholder="搜索条目标题 / 关键词 / 正文" value="${htmlValue(state.wiQuery)}" autocomplete="off"></div>
                    <span class="cps-meta" id="cps-x-wi-count">${state.wiLoading ? '读取中…' : `已选 ${state.wiSelectedUids.size} / ${state.wiEntries.length} 条`}</span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="wi-select-all">全选</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="wi-select-none">清空</button>
                </div>
                ${state.wiMessage ? `<div class="cps-inline-warning">${htmlValue(state.wiMessage)}</div>` : ''}
                <div class="cps-extract-list" id="cps-x-wi-list">${this.extractWorldListHtml(state)}</div>`;
        }
        if (state.source === 'shujuku' || state.source === 'file') {
            const header = state.source === 'shujuku'
                ? `<div class="cps-extract-row">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-xaction="shujuku-load"><i class="fa-solid fa-database"></i>${state.tables.length ? '重新读取数据库表格' : '读取数据库表格'}</button>
                        <span class="cps-meta">优先调用 window.AutoCardUpdaterAPI（兼容 AutoCardUpdaterV2API）只读导出；不可用时扫描聊天记录 TavernDB_ACU_* 快照。</span>
                    </div>
                    ${state.shujukuError ? `<div class="cps-inline-warning">${htmlValue(state.shujukuError)}</div>` : ''}`
                : `<div class="cps-extract-row">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-xaction="file-pick"><i class="fa-solid fa-file-import"></i>选择数据库 JSON 文件</button>
                        <span class="cps-meta">${htmlValue(state.fileName ? `已读取：${state.fileName} · ${state.tables.length} 张表` : '支持 shujuku 导出的 sheet_* / tables / content / rows 结构，解析器与在线读取完全一致。')}</span>
                    </div>
                    ${state.error ? `<div class="cps-inline-warning">${htmlValue(state.error)}</div>` : ''}`;
            if (state.shujukuLoading) {
                return `${header}<div class="cps-inline-empty"><i class="fa-solid fa-circle-notch cps-spin"></i>正在读取数据库表格…</div>`;
            }
            if (!state.tables.length) {
                return `${header}<div class="cps-inline-empty"><i class="fa-solid fa-table"></i>${state.source === 'file' ? '选择数据库 JSON 文件后，这里会列出识别到的表格。' : '还没有读取到表格。点「读取数据库表格」开始。'}</div>`;
            }
            return `${header}
                <div class="cps-extract-row">
                    ${state.shujukuInfo ? `<span class="cps-extract-source-info"><i class="fa-solid fa-circle-info"></i>${htmlValue(state.shujukuInfo)}</span>` : ''}
                    <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-x-shujuku-search" class="cps-input" type="search" placeholder="搜索表名 / 列名" value="${htmlValue(state.shujukuQuery)}" autocomplete="off"></div>
                    <span class="cps-meta" id="cps-x-table-count">已选 ${state.selectedTableIds.size} 张表</span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="shujuku-reselect">智能预选</button>
                </div>
                <div class="cps-extract-table-list" id="cps-x-shujuku-tables">${this.extractTableListHtml(state)}</div>`;
        }
        return '';
    }

    filteredTables(state) {
        const needle = String(state.shujukuQuery || '').trim().toLowerCase();
        if (!needle) return state.tables;
        return state.tables.filter((table) => `${table.name || ''} ${(table.headers || []).join(' ')}`.toLowerCase().includes(needle));
    }

    extractTableListHtml(state) {
        const list = this.filteredTables(state);
        if (!list.length) return `<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>${state.tables.length ? '没有匹配的表格。' : '没有可用的表格数据。'}</div>`;
        return list.map((table) => {
            const checked = state.selectedTableIds.has(table.id);
            const expanded = state.expandedTableIds.has(table.id);
            const rowCount = tableRowCount(table);
            let rowsHtml = '';
            if (expanded) {
                const rows = [];
                for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
                    const info = rowPreviewInfo(table, rowIndex);
                    const key = `${table.id}::${rowIndex}`;
                    const rowChecked = state.selectedRows === null ? checked : state.selectedRows.has(key);
                    const genderText = info.genderRaw ? `${genderLabel(info.gender || 'other')}${info.genderRaw !== info.gender && info.gender ? `（${info.genderRaw}）` : ''}` : '';
                    const exists = Boolean(this.findExistingCharacter(info.name));
                    rows.push(`<label class="cps-extract-row-item ${rowChecked ? 'is-selected' : ''}">
                        <input type="checkbox" data-xcheck="row" data-table="${htmlValue(table.id)}" data-row="${rowIndex}" ${rowChecked ? 'checked' : ''}>
                        <span class="cps-extract-row-main">
                            <b>${htmlValue(info.name)}</b>
                            ${genderText ? `<span class="cps-badge cps-badge-gender">${htmlValue(genderText)}</span>` : ''}
                            ${exists ? '<span class="cps-badge cps-extract-row-exists" title="角色库里已有同名角色，提取预览时默认跳过">库中已有</span>' : ''}
                            <span class="cps-meta">${htmlValue(info.preview || '（无外貌 / 服装预览）')}</span>
                        </span>
                    </label>`);
                }
                const pills = (table.headers || []).map((header) => {
                    const colState = resolveColumnState(table, header, { excludeLongText: state.excludeLongText, columnOverrides: state.columnOverrides || {} });
                    const label = colState.kept ? `✓ ${header}` : `× ${header}(已排除)`;
                    return `<button type="button" class="cps-col-pill ${colState.kept ? 'is-included' : 'is-excluded'}" data-xaction="toggle-column" data-table="${htmlValue(table.id)}" data-header="${htmlValue(header)}" aria-pressed="${colState.kept ? 'true' : 'false'}" title="${colState.kept ? '点击排除该列，不发送给 AI' : '点击让该列参与提取'}">${htmlValue(label)}</button>`;
                }).join('');
                rowsHtml = `<div class="cps-extract-rows">${rows.join('') || '<span class="cps-meta">这张表没有数据行。</span>'}
                    <div class="cps-extract-cols cps-extract-dropped" data-table-cols="${htmlValue(table.id)}">
                        <span class="cps-meta cps-extract-cols-label">参与提取的列（点击列名可单独切换）：</span>
                        <span class="cps-col-pills">${pills}</span>
                    </div>
                </div>`;
            }
            return `<div class="cps-extract-table ${checked ? 'is-selected' : ''} ${expanded ? 'is-expanded' : ''}">
                <div class="cps-extract-table-head">
                    <input type="checkbox" data-xcheck="table" data-table="${htmlValue(table.id)}" ${checked ? 'checked' : ''} aria-label="选择表 ${htmlValue(table.name)}">
                    <span class="cps-extract-table-main"><b>${htmlValue(table.name)}</b><span class="cps-meta">${htmlValue(tableMetaLabel(table))}</span></span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="table-expand" data-table="${htmlValue(table.id)}">${expanded ? '收起人物行' : '展开人物行'}</button>
                </div>
                ${rowsHtml}
            </div>`;
        }).join('');
    }

    findExistingCharacter(name) {
        const key = normalizeOutfitName(name);
        if (!key) return null;
        return (this.characters || []).find((character) => normalizeOutfitName(character.name) === key) || null;
    }

    renderExtractTableList(state) {
        const modal = state.modal;
        if (!modal) return;
        const listEl = modal.body.querySelector('#cps-x-shujuku-tables');
        const scrollTop = listEl ? listEl.scrollTop : 0;
        if (listEl) listEl.innerHTML = this.extractTableListHtml(state);
        if (listEl) listEl.scrollTop = scrollTop;
        const countEl = modal.body.querySelector('#cps-x-table-count');
        if (countEl) countEl.textContent = `已选 ${state.selectedTableIds.size} 张表`;
    }

    extractOutfitCatalog(preferredNames = [], mode = null) {
        const resolvedMode = normalizeExtractMode(mode || this.extractState?.mode);
        if (resolvedMode === 'characters') return [];
        try {
            return buildOutfitCatalog(this.outfits || [], { preferredNames: preferredNames || [], limit: 120 });
        } catch {
            return [];
        }
    }

    extractStatsText(state, info) {
        const recent = info?.recent || { count: 0, chars: 0 };
        const recentText = state.attachRecent ? ` · 附加正文 ${recent.count} 条（约 ${recent.chars} 字符）` : '';
        const genderText = info?.skipped?.gender ? ` · 已按性别跳过 ${info.skipped.gender} 行` : '';
        if (info?.rows?.length) return `将发送 ${info.rows.length} 条资料 · 约 ${info.totalChars} 字符${recentText}${genderText}`;
        if (state.attachRecent && recent.count) return `当前没有选中的资料，仅附加正文 ${recent.count} 条（约 ${recent.chars} 字符）${genderText}`;
        return `当前没有可发送的资料${genderText}`;
    }

    updateExtractConfigStats(state) {
        const modal = state?.modal;
        if (!modal) return;
        const info = this.computeExtractRows(state);
        const statsEl = modal.body.querySelector('#cps-x-stats');
        if (statsEl) statsEl.textContent = this.extractStatsText(state, info);
        this.updateExtractFooter(state);
    }

    extractConfigHtml(state) {
        const mode = normalizeExtractMode(state.mode);
        const info = this.computeExtractRows(state);
        const catalog = this.extractOutfitCatalog(info.rows.map((row) => row.name), mode);
        const builtPrompt = buildExtractSystemPrompt({ style: state.style, splitSetParts: state.splitSetParts, mode, existingOutfits: catalog });
        const promptValue = state.systemPromptOverride || builtPrompt;
        const genderButtons = [['all', '全部'], ['female', '仅女性'], ['male', '仅男性']]
            .map(([id, label]) => `<button type="button" class="cps-filter-chip ${state.genderFilter === id ? 'is-active' : ''}" data-xaction="gender-filter" data-value="${id}" aria-pressed="${state.genderFilter === id ? 'true' : 'false'}">${label}</button>`)
            .join('');
        const modeButtons = EXTRACT_MODES.map((item) => `<button type="button" class="cps-extract-mode-btn ${mode === item.id ? 'is-active' : ''}" data-xaction="extract-mode" data-value="${item.id}" aria-pressed="${mode === item.id ? 'true' : 'false'}">${htmlValue(item.label)}</button>`).join('');
        const styleCards = EXTRACT_STYLES.map((style) => `<label class="cps-style-option ${state.style === style.id ? 'is-active' : ''}">
            <input type="radio" name="cps-x-style" data-xcheck="style" value="${style.id}" ${state.style === style.id ? 'checked' : ''}>
            <b>${htmlValue(style.short)}</b><span>${htmlValue(style.description)}</span>
        </label>`).join('');
        const attachCount = Number.isFinite(Number(state.attachCount)) ? Math.max(0, Math.min(20, Math.round(Number(state.attachCount)))) : 3;
        const attachChips = [0, 3, 5, 10].map((count) => {
            const active = state.attachRecent ? attachCount === count : count === 0;
            return `<button type="button" class="cps-attach-chip ${active ? 'is-active' : ''}" data-xaction="attach-count" data-value="${count}" aria-pressed="${active ? 'true' : 'false'}">${count === 0 ? '不附带' : `${count}条`}</button>`;
        }).join('');
        const recent = info.recent || { count: 0, chars: 0 };
        const promptMeta = `当前：${EXTRACT_STYLES.find((style) => style.id === state.style)?.short || 'MOSS'} · ${mode === 'characters' ? '仅人物' : mode === 'outfits' ? '仅服装' : '人物 + 服装'} · ${state.splitSetParts ? '拆分套装为散件' : '不拆分套装'}${catalog.length ? ` · 现有衣柜 ${catalog.length} 件防重` : ''}`;
        return `
            <div class="cps-extract-config">
                <div class="cps-extract-config-row cps-extract-mode-row">
                    <span class="cps-extract-config-label">提取模式</span>
                    <div class="cps-extract-mode-seg" role="group" aria-label="提取模式">${modeButtons}</div>
                    <span class="cps-meta cps-extract-mode-hint">${mode === 'characters' ? '只生成并入库人物，不触碰衣柜' : mode === 'outfits' ? '只生成并入库服装，不触碰角色库' : '同时提取人物与服装'}</span>
                </div>
                <div class="cps-extract-config-row cps-extract-controls-row">
                    <div class="cps-extract-control-group">
                        <span class="cps-extract-config-label">性别过滤</span>
                        <div class="cps-filter-chips">${genderButtons}</div>
                    </div>
                    <div class="cps-extract-control-group cps-extract-attach-group">
                        <span class="cps-extract-config-label">附加最近正文</span>
                        <label class="cps-check cps-check-compact cps-attach-switch"><input type="checkbox" data-xcheck="attach-recent" ${state.attachRecent ? 'checked' : ''}><span>开启</span></label>
                        <div class="cps-attach-chips" role="group" aria-label="附加正文条数快捷选择">${attachChips}</div>
                        <div class="cps-inline-field cps-attach-num"><span>条数</span><input type="number" min="0" max="20" step="1" class="cps-input cps-input-sm" data-xfield="attach-count" value="${attachCount}" aria-label="附加最近正文条数"></div>
                    </div>
                </div>
                <div class="cps-extract-config-row cps-extract-stats-row">
                    <span class="cps-meta" id="cps-x-stats">${htmlValue(this.extractStatsText(state, info))}</span>
                    ${state.attachRecent && recent.count ? '<span class="cps-meta cps-extract-recent-note"><i class="fa-solid fa-comments" aria-hidden="true"></i>正文仅作补充参考，与表格/世界书冲突时以最新正文为准</span>' : ''}
                </div>
                <div class="cps-extract-config-row cps-extract-style-row">
                    <span class="cps-extract-config-label">目标风格</span>
                    <div class="cps-style-options cps-style-options-4">${styleCards}</div>
                </div>
                <div class="cps-extract-config-row cps-extract-switches">
                    <label class="cps-check"><input type="checkbox" data-xcheck="split-parts" ${state.splitSetParts ? 'checked' : ''}><span>同时将套装拆分为散件（上装 / 下装 / 鞋袜 / 配饰）</span></label>
                    <label class="cps-check"><input type="checkbox" data-xcheck="exclude-long" ${state.excludeLongText ? 'checked' : ''}><span>排除超长纯剧情字段（过往经历 / 日记 / 纪要 等）</span></label>
                </div>
                <div class="cps-extract-prompt-entry" id="cps-extract-prompt-entry">
                    <div class="cps-extract-prompt-entry-head">
                        <span class="cps-extract-prompt-entry-title"><i class="fa-solid fa-file-code"></i><b>查看 / 编辑内置提取提示词（含人物与衣柜规则）</b><span class="cps-meta" id="cps-extract-prompt-meta">${htmlValue(promptMeta)}</span></span>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="toggle-advanced" aria-expanded="${state.advancedOpen ? 'true' : 'false'}">${state.advancedOpen ? '收起内置提取提示词' : '展开预览 / 微调'}</button>
                    </div>
                    ${state.advancedOpen ? `<div class="cps-extract-prompt-wrap" id="cps-extract-prompt-wrap">
                        <div class="cps-extract-prompt-head"><span class="cps-meta">临时微调提取系统提示词（仅本次生效，不写入设置）；切换提取模式 / 目标风格 / 拆分套装时会自动同步刷新为对应内置规则</span><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="reset-prompt"><i class="fa-solid fa-rotate-left"></i>恢复内置默认</button></div>
                        <textarea id="cps-x-prompt" class="cps-input cps-code-editor" rows="10" spellcheck="false">${htmlValue(promptValue)}</textarea>
                    </div>` : ''}
                </div>
            </div>`;
    }

    extractRecentMessages(state) {
        if (!state?.attachRecent) return [];
        try {
            const excerpt = getRecentChatExcerpt(Number(state.attachCount) || 3, { maxChars: 8000 });
            return Array.isArray(excerpt?.messages) ? excerpt.messages : [];
        } catch {
            return [];
        }
    }

    extractRecentChars(messages = []) {
        return (messages || []).reduce((sum, item) => sum + String(item?.speaker || '').length + String(item?.text || '').length + 4, 0);
    }

    computeExtractRows(state) {
        const recentMessages = this.extractRecentMessages(state);
        const recentChars = this.extractRecentChars(recentMessages);
        const recent = { count: recentMessages.length, chars: recentChars, messages: recentMessages };
        if (state.source === 'worldbook') {
            const entries = state.wiEntries.filter((entry) => state.wiSelectedUids.has(String(entry.uid)));
            const rows = buildWorldInfoExtractionRows(entries, { worldName: state.wiSelectedWorld });
            const totalChars = rows.reduce((sum, row) => sum + Object.values(row.fields || {}).join('').length, 0) + recentChars;
            return { rows, totalChars, skipped: { gender: 0, empty: 0 }, columns: [], recent };
        }
        const result = buildExtractionRows({
            tables: state.tables,
            selectedTableIds: state.selectedTableIds,
            selectedRows: state.selectedRows,
            genderFilter: state.genderFilter,
            excludeLongText: state.excludeLongText,
            columnOverrides: state.columnOverrides || {},
        });
        return { ...result, totalChars: result.totalChars + recentChars, recent };
    }

    outfitStrategySelectHtml(outfit, kind, attrs = '') {
        const strategy = outfit.strategy || (outfit.dup ? 'skip' : 'import');
        const option = (value, label) => `<option value="${value}" ${selectedValue(strategy, value)}>${label}</option>`;
        return `<label class="cps-inline-field cps-extract-dup-strategy"><span>处理</span><select class="cps-input cps-select cps-select-sm" data-xcheck="outfit-strategy" data-kind="${kind}" ${attrs} aria-label="疑似重复服装处理方式">${option('skip', '不管（跳过）')}${option('overwrite', '覆盖更新原服装')}${option('import', '仍作为新服装导入')}</select></label>`;
    }

    outfitDupBadgeHtml(outfit, kind, attrs = '') {
        const dup = outfit.dup;
        if (!dup) return '';
        return `<button type="button" class="cps-badge cps-badge-dup" data-xaction="toggle-outfit-diff" data-kind="${kind}" ${attrs} aria-expanded="${outfit.diffOpen ? 'true' : 'false'}" title="点击对比新旧服装描述">疑似与「${htmlValue(dup.name)}」重复 <i class="fa-solid fa-chevron-${outfit.diffOpen ? 'up' : 'down'}" aria-hidden="true"></i></button>`;
    }

    outfitDupDiffHtml(outfit) {
        const dup = outfit.dup;
        if (!dup || !outfit.diffOpen) return '';
        const percent = Math.round((Number(dup.score) || 0) * 100);
        const reasonLabel = dup.reason === 'matchedId' ? 'AI 命中旧服装 ID' : dup.reason === 'prompt' ? '英文描述高度相似' : dup.reason === 'name' ? '中文名称高度相似' : '名称与描述均相似';
        return `<div class="cps-outfit-diff">
            <div class="cps-outfit-diff-col cps-outfit-diff-old"><b>现有「${htmlValue(dup.name)}」</b><p>${htmlValue(dup.prompt || '（无描述）')}</p></div>
            <div class="cps-outfit-diff-col cps-outfit-diff-new"><b>本次提取「${htmlValue(outfit.name)}」</b><p>${htmlValue(outfit.prompt || '')}</p></div>
            <span class="cps-meta cps-outfit-diff-meta">匹配度 ${percent}% · ${reasonLabel}</span>
        </div>`;
    }

    extractOutfitPreviewHtml(outfit, fieldPrefix, partPrefix, ctx = {}) {
        const isPart = ctx.kind === 'part';
        const kind = isPart ? 'part' : ctx.checkKind === 'char-outfit' ? 'co' : 'so';
        const checkAttr = ctx.checkKind === 'char-outfit'
            ? `data-xcheck="char-outfit" data-ci="${ctx.ci}" data-oi="${ctx.oi}"`
            : `data-xcheck="standalone-outfit" data-oi="${ctx.oi}"`;
        const dup = outfit.dup || null;
        const strategy = outfit.strategy || (dup ? 'skip' : 'import');
        const skipped = Boolean(dup && strategy === 'skip');
        const parts = Array.isArray(outfit.parts) ? outfit.parts : [];
        const partsHtml = parts.length
            ? `<div class="cps-extract-parts">
                    <span class="cps-meta">拆分出的散件（勾选的会各存为一件独立服装）：</span>
                    ${parts.map((part, pi) => {
                        const partDup = part.dup || null;
                        const partStrategy = part.strategy || (partDup ? 'skip' : 'import');
                        const partSkipped = Boolean(partDup && partStrategy === 'skip');
                        const partAttrs = `data-ci="${ctx.ci ?? ''}" data-oi="${ctx.oi ?? ''}" data-pi="${pi}"`;
                        return `<div class="cps-extract-part-row ${partDup ? 'is-dup' : ''} ${partSkipped ? 'is-skip' : ''}">
                            <input type="checkbox" data-xcheck="char-part" data-ci="${ctx.ci ?? ''}" data-oi="${ctx.oi ?? ''}" data-pi="${pi}" ${part.checked !== false ? 'checked' : ''} aria-label="入库散件 ${htmlValue(part.name)}">
                            <input class="cps-input cps-input-sm" data-xfield="${partPrefix}:${pi}:name" value="${htmlValue(part.name)}" aria-label="散件名称">
                            <select class="cps-input cps-select cps-select-sm" data-xfield="${partPrefix}:${pi}:category" aria-label="散件部位">${OUTFIT_PARTS.filter((item) => item.id !== 'set').map((item) => `<option value="${item.id}" ${selectedValue(part.category, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select>
                            <input class="cps-input cps-input-sm cps-extract-prompt-input" data-xfield="${partPrefix}:${pi}:prompt" value="${htmlValue(part.prompt)}" aria-label="散件描述">
                            ${partDup ? `<div class="cps-extract-part-dup">${this.outfitDupBadgeHtml(part, 'part', partAttrs)}${this.outfitStrategySelectHtml(part, 'part', partAttrs)}</div>` : ''}
                            ${partDup ? this.outfitDupDiffHtml(part) : ''}
                        </div>`;
                    }).join('')}
                </div>`
            : '';
        return `<div class="cps-extract-outfit-card ${outfit.checked === false ? 'is-unchecked' : ''} ${dup ? 'is-dup' : ''} ${skipped ? 'is-skip' : ''}">
            <div class="cps-extract-outfit-head">
                <label class="cps-check"><input type="checkbox" ${checkAttr} ${outfit.checked === false ? '' : 'checked'}><span>入库</span></label>
                <input class="cps-input cps-input-sm" data-xfield="${fieldPrefix}:name" value="${htmlValue(outfit.name)}" aria-label="服装名">
                <select class="cps-input cps-select cps-select-sm" data-xfield="${fieldPrefix}:category" aria-label="部位">${OUTFIT_PARTS.map((item) => `<option value="${item.id}" ${selectedValue(outfit.category, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select>
                ${outfit.sourceCharacterName ? `<span class="cps-outfit-source">来源：${htmlValue(outfit.sourceCharacterName)}</span>` : ''}
                ${this.outfitDupBadgeHtml(outfit, kind, `data-ci="${ctx.ci ?? ''}" data-oi="${ctx.oi ?? ''}"`)}
            </div>
            ${dup ? `<div class="cps-extract-merge-row cps-extract-dup-row">${this.outfitStrategySelectHtml(outfit, kind, `data-ci="${ctx.ci ?? ''}" data-oi="${ctx.oi ?? ''}"`)}</div>` : ''}
            ${this.outfitDupDiffHtml(outfit)}
            <textarea class="cps-input" rows="2" data-xfield="${fieldPrefix}:prompt" aria-label="服装描述">${htmlValue(outfit.prompt)}</textarea>
            ${partsHtml}
        </div>`;
    }

    extractPreviewHtml(state) {
        if (state.running) return '<div class="cps-inline-empty"><i class="fa-solid fa-circle-notch cps-spin"></i>正在调用 LLM 提取，请稍候…</div>';
        if (state.error) {
            return `<div class="cps-extract-preview-error cps-inline-warning"><i class="fa-solid fa-triangle-exclamation"></i><span>${htmlValue(state.error)}</span></div>`;
        }
        if (!state.preview) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-eye"></i>选择资料并设置提取选项后，点右下角「生成预览」。提取结果会先显示在这里，可勾选与微调后再入库。</div>';
        }
        const { characters, outfits } = state.preview;
        if (!characters.length && !outfits.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-inbox"></i>模型没有从所选资料里提取到人物外貌或服装。可以尝试勾选更多条目，或调整提示词后重试。</div>';
        }
        const existsCount = characters.filter((character) => character.exists).length;
        const dupOutfits = [];
        characters.forEach((character) => (character.outfits || []).forEach((outfit) => {
            if (outfit.dup) dupOutfits.push(outfit);
            (outfit.parts || []).forEach((part) => { if (part.dup) dupOutfits.push(part); });
        }));
        outfits.forEach((outfit) => { if (outfit.dup) dupOutfits.push(outfit); });
        const batchBar = (existsCount || dupOutfits.length)
            ? `<div class="cps-extract-preview-bar">
                <span class="cps-meta">共 ${characters.length} 个角色 / ${outfits.length} 件独立服装${existsCount ? ` · 已有角色 ${existsCount}` : ''}${dupOutfits.length ? ` · 疑似重复服装 ${dupOutfits.length}` : ''}</span>
                <span class="cps-extract-preview-batch">
                    ${existsCount ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-skip">老人物全部跳过</button><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-update">老人物全部更新</button>' : ''}
                    ${dupOutfits.length ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-outfit-skip">疑似重复服装全部跳过</button>' : ''}
                </span>
            </div>`
            : '';
        const mode = normalizeExtractMode(state.mode);
        const charHtml = characters.map((character, ci) => {
            const exists = Boolean(character.exists);
            const strategy = character.strategy || (exists ? 'skip' : 'new');
            const skipped = exists && strategy === 'skip';
            const allowAppend = mode !== 'characters';
            const strategyRow = exists
                ? `<div class="cps-extract-merge-row cps-extract-char-strategy">
                    <label class="cps-inline-field"><span>已存在处理</span><select class="cps-input cps-select cps-select-sm" data-xcheck="char-strategy" data-index="${ci}" aria-label="已存在角色处理方式">
                        <option value="skip" ${selectedValue(strategy, 'skip')}>不管（跳过）</option>
                        <option value="overwrite" ${selectedValue(strategy, 'overwrite')}>更新覆盖外貌与资料</option>
                        ${allowAppend ? `<option value="append" ${selectedValue(strategy, 'append')}>保留外貌，仅追加新服装</option>` : ''}
                    </select></label>
                    <span class="cps-meta">${strategy === 'skip' ? '默认跳过，不会改动角色库里已有的记录' : strategy === 'overwrite' ? '用本次预览内容覆盖旧记录' : '保留旧外貌与资料，只把新服装加入推荐'}</span>
                </div>`
                : '';
            const outfitsHtml = mode === 'characters'
                ? ''
                : (character.outfits || []).length
                    ? character.outfits.map((outfit, oi) => this.extractOutfitPreviewHtml(outfit, `co:${ci}:${oi}`, `cp:${ci}:${oi}`, { checkKind: 'char-outfit', ci, oi })).join('')
                    : '<span class="cps-meta">没有提取到服装。</span>';
            return `<article class="cps-extract-preview-card ${character.checked === false ? 'is-unchecked' : ''} ${exists ? 'is-existing' : ''} ${skipped ? 'is-skip' : ''}" data-preview-char="${ci}">
                <div class="cps-extract-preview-head">
                    <label class="cps-check"><input type="checkbox" data-xcheck="char" data-index="${ci}" ${character.checked === false ? '' : 'checked'}><span>入库此角色</span></label>
                    <input class="cps-input cps-input-sm" data-xfield="char:${ci}:name" value="${htmlValue(character.name)}" aria-label="角色名">
                    <select class="cps-input cps-select cps-select-sm" data-xfield="char:${ci}:gender" aria-label="性别">${CHARACTER_GENDERS.map((item) => `<option value="${item.id}" ${selectedValue(character.gender, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select>
                    ${exists ? '<span class="cps-badge cps-badge-warn cps-badge-exists">已存在</span>' : ''}
                </div>
                ${strategyRow}
                <div class="cps-extract-preview-grid">
                    <label class="cps-field"><span>一句话介绍</span><input class="cps-input" data-xfield="char:${ci}:summary" value="${htmlValue(character.summary)}"></label>
                    <label class="cps-field cps-field-wide"><span>外貌与身材（严禁混入服装）</span><textarea class="cps-input" rows="2" data-xfield="char:${ci}:appearance">${htmlValue(character.appearance)}</textarea></label>
                </div>
                ${mode === 'characters' ? '' : `<div class="cps-extract-suboutfits">
                    <b>自带服装（${(character.outfits || []).length}）</b>
                    ${outfitsHtml}
                </div>`}
            </article>`;
        }).join('');
        const standaloneHtml = outfits.length
            ? `<div class="cps-extract-standalone"><b>独立服装（${outfits.length}）</b>${outfits.map((outfit, oi) => this.extractOutfitPreviewHtml(outfit, `so:${oi}`, '', { checkKind: 'standalone-outfit', oi })).join('')}</div>`
            : '';
        return `<div class="cps-extract-preview" data-extract-mode="${mode}">${batchBar}${charHtml}${standaloneHtml}</div>`;
    }

    handleExtractFieldInput(path, target) {
        const state = this.extractState;
        if (path === 'attach-count') {
            if (!state) return;
            const raw = Number(target.value);
            const count = Number.isFinite(raw) ? Math.max(0, Math.min(20, Math.round(raw))) : 0;
            state.attachCount = count;
            state.attachRecent = count > 0;
            const modal = state.modal;
            if (modal) {
                const toggle = modal.body.querySelector('[data-xcheck="attach-recent"]');
                if (toggle) toggle.checked = state.attachRecent;
                modal.body.querySelectorAll('.cps-attach-chip').forEach((chip) => {
                    const active = state.attachRecent ? Number(chip.dataset.value) === count : Number(chip.dataset.value) === 0;
                    chip.classList.toggle('is-active', active);
                    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
                });
            }
            this.persistExtractPrefs(state);
            this.updateExtractConfigStats(state);
            return;
        }
        const preview = state?.preview;
        if (!preview) return;
        const value = target.value;
        const parts = String(path || '').split(':');
        const kind = parts[0];
        if (kind === 'char') {
            const character = preview.characters[Number(parts[1])];
            if (character) character[parts[2]] = value;
        } else if (kind === 'co') {
            const outfit = preview.characters[Number(parts[1])]?.outfits?.[Number(parts[2])];
            if (outfit) outfit[parts[3]] = value;
        } else if (kind === 'cp') {
            const part = preview.characters[Number(parts[1])]?.outfits?.[Number(parts[2])]?.parts?.[Number(parts[3])];
            if (part) part[parts[4]] = value;
        } else if (kind === 'so') {
            const outfit = preview.outfits[Number(parts[1])];
            if (outfit) outfit[parts[2]] = value;
        }
    }

    handleExtractCheck(kind, target, state) {
        if (kind === 'wi-entry') {
            const uid = String(target.dataset.uid);
            if (target.checked) state.wiSelectedUids.add(uid);
            else state.wiSelectedUids.delete(uid);
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'table') {
            const id = target.dataset.table;
            if (target.checked) state.selectedTableIds.add(id);
            else state.selectedTableIds.delete(id);
            const table = state.tables.find((item) => item.id === id);
            if (state.selectedRows !== null && table) {
                for (let index = 0; index < tableRowCount(table); index += 1) {
                    const key = `${id}::${index}`;
                    if (target.checked) state.selectedRows.add(key);
                    else state.selectedRows.delete(key);
                }
            }
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'row') {
            const tableId = target.dataset.table;
            const rowIndex = Number(target.dataset.row);
            if (state.selectedRows === null) {
                state.selectedRows = new Set();
                for (const table of state.tables) {
                    if (!state.selectedTableIds.has(table.id)) continue;
                    for (let index = 0; index < tableRowCount(table); index += 1) {
                        state.selectedRows.add(`${table.id}::${index}`);
                    }
                }
            }
            if (target.checked) {
                state.selectedTableIds.add(tableId);
                state.selectedRows.add(`${tableId}::${rowIndex}`);
            } else {
                state.selectedRows.delete(`${tableId}::${rowIndex}`);
            }
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'style') {
            state.style = getExtractStyle(target.value).id;
            state.systemPromptOverride = '';
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'split-parts') {
            state.splitSetParts = Boolean(target.checked);
            state.systemPromptOverride = '';
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'exclude-long') {
            state.excludeLongText = Boolean(target.checked);
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'attach-recent') {
            state.attachRecent = Boolean(target.checked);
            if (state.attachRecent && (!Number(state.attachCount) || Number(state.attachCount) < 1)) state.attachCount = 3;
            if (!state.attachRecent) state.attachCount = 0;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        const preview = state.preview;
        if (!preview) return;
        if (kind === 'char') {
            const character = preview.characters[Number(target.dataset.index)];
            if (character) character.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        } else if (kind === 'char-strategy') {
            const character = preview.characters[Number(target.dataset.index)];
            if (character) {
                const value = ['skip', 'overwrite', 'append'].includes(target.value) ? target.value : 'skip';
                character.strategy = value;
            }
            this.renderExtractPreview(state);
        } else if (kind === 'outfit-strategy') {
            const strategy = ['skip', 'overwrite', 'import'].includes(target.value) ? target.value : 'skip';
            const kindName = target.dataset.kind || 'so';
            let outfit = null;
            if (kindName === 'co') outfit = preview.characters[Number(target.dataset.ci)]?.outfits?.[Number(target.dataset.oi)];
            else if (kindName === 'part') outfit = preview.characters[Number(target.dataset.ci)]?.outfits?.[Number(target.dataset.oi)]?.parts?.[Number(target.dataset.pi)];
            else outfit = preview.outfits[Number(target.dataset.oi)];
            if (outfit) outfit.strategy = strategy;
            this.renderExtractPreview(state);
        } else if (kind === 'char-outfit') {
            const outfit = preview.characters[Number(target.dataset.ci)]?.outfits?.[Number(target.dataset.oi)];
            if (outfit) outfit.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        } else if (kind === 'char-part') {
            const part = preview.characters[Number(target.dataset.ci)]?.outfits?.[Number(target.dataset.oi)]?.parts?.[Number(target.dataset.pi)];
            if (part) part.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        } else if (kind === 'standalone-outfit') {
            const outfit = preview.outfits[Number(target.dataset.oi)];
            if (outfit) outfit.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        }
    }

    async handleExtractSelect(kind, target, state) {
        if (kind === 'wi-world') {
            const name = target.value;
            if (!name || name === state.wiSelectedWorld) return;
            await this.extractLoadWorld(name);
        }
    }

    async extractLoadWorld(name) {
        const state = this.extractState;
        if (!state) return;
        state.wiSelectedWorld = name;
        state.wiLoading = true;
        state.wiEntries = [];
        state.wiSelectedUids = new Set();
        state.wiMessage = '';
        state.preview = null;
        this.renderExtractModal(state);
        try {
            const result = await loadWorldInfoEntries(name, { ctx: getSTContext() });
            if (this.extractState !== state || state.wiSelectedWorld !== name) return;
            state.wiEntries = result.entries || [];
            const saved = state.prefs?.worldbook;
            const enabledUids = state.wiEntries.filter((entry) => entry.enabled !== false).map((entry) => String(entry.uid));
            if (saved?.hasSelection && saved.selectedWorld === name) {
                const valid = new Set(state.wiEntries.map((entry) => String(entry.uid)));
                const picked = (saved.selectedUids || []).filter((uid) => valid.has(String(uid)));
                if (picked.length || (saved.selectedUids || []).length === 0) state.wiSelectedUids = new Set(picked);
                else state.wiSelectedUids = new Set(enabledUids);
            } else {
                state.wiSelectedUids = new Set(enabledUids);
            }
            state.wiMessage = state.wiEntries.length ? '' : '这本世界书没有可读取的条目。';
            this.persistExtractPrefs(state);
        } catch (error) {
            if (this.extractState !== state) return;
            state.wiEntries = [];
            state.wiMessage = `读取世界书失败：${error?.message || error}`;
        } finally {
            if (this.extractState === state) {
                state.wiLoading = false;
                this.renderExtractModal(state);
            }
        }
    }

    async extractLoadShujuku(state) {
        state.shujukuLoading = true;
        state.shujukuError = '';
        state.preview = null;
        this.renderExtractModal(state);
        try {
            const result = await loadShujukuTables({ ctx: getSTContext(), win: window });
            if (this.extractState !== state) return;
            state.tables = result.tables || [];
            state.shujukuInfo = result.message || '';
            if (state.tables.length) {
                const restored = this.applyShujukuPrefs(state);
                if (!restored) {
                    const smart = selectTablesSmart(state.tables);
                    state.selectedTableIds = new Set(smart.selected);
                    state.selectedRows = null;
                    state.expandedTableIds = new Set(smart.selected.length ? [smart.selected[0]] : []);
                }
                this.persistExtractPrefs(state);
            } else {
                state.selectedTableIds = new Set();
                state.selectedRows = null;
                state.expandedTableIds = new Set();
            }
        } catch (error) {
            if (this.extractState === state) {
                state.tables = [];
                state.shujukuError = error?.message || String(error);
            }
        } finally {
            if (this.extractState === state) {
                state.shujukuLoading = false;
                this.renderExtractModal(state);
            }
        }
    }

    async extractPickFile(state) {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        try {
            const text = await file.text();
            const result = importShujukuJsonText(text);
            if (this.extractState !== state) return;
            state.tables = result.tables || [];
            state.fileName = file.name || '数据库 JSON';
            state.shujukuInfo = `已从文件 ${file.name || ''} 读取 ${state.tables.length} 张表。`;
            state.error = '';
            state.preview = null;
            const restored = this.applyShujukuPrefs(state);
            if (!restored) {
                const smart = selectTablesSmart(state.tables);
                state.selectedTableIds = new Set(smart.selected);
                state.selectedRows = null;
                state.expandedTableIds = new Set(smart.selected.length ? [smart.selected[0]] : []);
            }
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            toast(`已读取 ${state.tables.length} 张表。`, 'success');
        } catch (error) {
            state.error = error?.message || String(error);
            state.tables = [];
            this.renderExtractModal(state);
            this.reportError(error, '导入数据库 JSON 失败');
        }
    }

    async handleExtractClick(action, btn, state) {
        if (action === 'source') {
            const source = ['worldbook', 'shujuku', 'file'].includes(btn.dataset.source) ? btn.dataset.source : 'worldbook';
            if (state.source === source) return;
            state.source = source;
            state.preview = null;
            state.error = '';
            this.renderExtractModal(state);
            if (source === 'worldbook' && state.wiSelectedWorld && !state.wiEntries.length && !state.wiLoading) {
                await this.extractLoadWorld(state.wiSelectedWorld);
            } else if (source === 'shujuku' && !state.tables.length && !state.shujukuLoading) {
                await this.extractLoadShujuku(state);
            }
            return;
        }
        if (action === 'wi-select-all') {
            const list = this.filteredWorldEntries(state);
            for (const entry of list) state.wiSelectedUids.add(String(entry.uid));
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'wi-select-none') {
            state.wiSelectedUids.clear();
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'table-expand') {
            const id = btn.dataset.table || '';
            if (!id) return;
            if (state.expandedTableIds.has(id)) state.expandedTableIds.delete(id);
            else state.expandedTableIds.add(id);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'shujuku-load' || action === 'shujuku-reload') {
            await this.extractLoadShujuku(state);
            return;
        }
        if (action === 'shujuku-reselect') {
            const smart = selectTablesSmart(state.tables);
            state.selectedTableIds = new Set(smart.selected);
            state.selectedRows = null;
            state.expandedTableIds = new Set(smart.selected.length ? [smart.selected[0]] : []);
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'file-pick') {
            await this.extractPickFile(state);
            return;
        }
        if (action === 'gender-filter') {
            const value = ['all', 'female', 'male'].includes(btn.dataset.value) ? btn.dataset.value : 'all';
            state.genderFilter = value;
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'toggle-advanced') {
            state.advancedOpen = !state.advancedOpen;
            this.renderExtractModal(state);
            return;
        }
        if (action === 'extract-mode') {
            const next = normalizeExtractMode(btn.dataset.value);
            if (state.mode === next) return;
            state.mode = next;
            state.systemPromptOverride = '';
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'attach-count') {
            const count = Number(btn.dataset.value);
            if (!Number.isFinite(count) || count <= 0) {
                state.attachRecent = false;
                state.attachCount = 0;
            } else {
                state.attachRecent = true;
                state.attachCount = Math.max(1, Math.min(20, Math.round(count)));
            }
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'toggle-column') {
            const table = state.tables.find((item) => item.id === btn.dataset.table);
            const header = btn.dataset.header || '';
            if (!table || !header) return;
            const key = columnOverrideKey(table, header);
            const current = resolveColumnState(table, header, { excludeLongText: state.excludeLongText, columnOverrides: state.columnOverrides || {} });
            state.columnOverrides = { ...(state.columnOverrides || {}), [key]: current.kept ? 'exclude' : 'include' };
            state.preview = null;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'preview-batch-skip' || action === 'preview-batch-update' || action === 'preview-batch-outfit-skip') {
            const preview = state.preview;
            if (!preview) return;
            if (action === 'preview-batch-outfit-skip') {
                const mark = (outfit) => {
                    if (!outfit) return;
                    if (outfit.dup) outfit.strategy = 'skip';
                    (outfit.parts || []).forEach((part) => { if (part.dup) part.strategy = 'skip'; });
                };
                (preview.characters || []).forEach((character) => (character.outfits || []).forEach(mark));
                (preview.outfits || []).forEach(mark);
            } else {
                const mode = action === 'preview-batch-skip' ? 'skip' : 'overwrite';
                (preview.characters || []).forEach((character) => {
                    if (character.exists) character.strategy = mode;
                });
            }
            this.renderExtractPreview(state);
            return;
        }
        if (action === 'toggle-outfit-diff') {
            const preview = state.preview;
            if (!preview) return;
            let outfit = null;
            const kind = btn.dataset.kind || 'so';
            if (kind === 'co') outfit = preview.characters[Number(btn.dataset.ci)]?.outfits?.[Number(btn.dataset.oi)];
            else if (kind === 'part') outfit = preview.characters[Number(btn.dataset.ci)]?.outfits?.[Number(btn.dataset.oi)]?.parts?.[Number(btn.dataset.pi)];
            else outfit = preview.outfits[Number(btn.dataset.oi)];
            if (!outfit) return;
            outfit.diffOpen = !outfit.diffOpen;
            this.renderExtractPreview(state);
            return;
        }
        if (action === 'reset-prompt') {
            state.systemPromptOverride = '';
            this.renderExtractModal(state);
            return;
        }
    }

    async runExtractPreview(state) {
        if (state.running) return;
        const { rows, recent } = this.computeExtractRows(state);
        const mode = normalizeExtractMode(state.mode);
        const recentMessages = state.attachRecent ? (recent?.messages || []) : [];
        if (!rows.length && !recentMessages.length) {
            toast('请先选择至少一条要提取的资料（世界书条目或数据库表格行），或开启「附加最近正文」。', 'warning');
            return;
        }
        const catalog = this.extractOutfitCatalog(rows.map((row) => row.name), mode);
        const systemPrompt = String(state.systemPromptOverride || '').trim()
            || buildExtractSystemPrompt({ style: state.style, splitSetParts: state.splitSetParts, mode, existingOutfits: catalog });
        const userPrompt = buildExtractUserPrompt({ rows, mode, recentMessages });
        state.running = true;
        state.error = '';
        state.preview = null;
        this.renderExtractModal(state);
        this.setBusy(true, '提取人物与服装');
        const cfg = getTranslationSettings();
        try {
            const raw = await requestAiCompletion({
                systemPrompt,
                userPrompt,
                temperature: 0.2,
                maxTokens: Math.max(2048, Number(cfg.maxTokens) || 2048),
                taskName: '人物与衣柜提取',
                config: cfg,
                responseLength: 1800,
                quietName: 'Comfy Prompt Studio Extract',
                hooks: this.aiHooks(),
            });
            const normalized = parseExtractionResponse(raw, { mode });
            if (this.extractState !== state) return;
            const existingOutfits = (this.outfits || []).map((outfit) => normalizeOutfit(outfit));
            const dupInfo = (hit) => (hit ? {
                id: hit.outfit.id,
                name: hit.outfit.name,
                prompt: hit.outfit.prompt || hit.outfit.name || '',
                score: hit.score,
                reason: hit.reason,
            } : null);
            const markOutfit = (outfit) => {
                const hit = mode === 'characters' ? null : findOutfitDuplicate(outfit, existingOutfits);
                return {
                    ...outfit,
                    checked: true,
                    dup: dupInfo(hit),
                    strategy: hit ? 'skip' : 'import',
                    diffOpen: false,
                    parts: (outfit.parts || []).map((part) => {
                        const partHit = mode === 'characters' ? null : findOutfitDuplicate(part, existingOutfits);
                        return {
                            ...part,
                            checked: true,
                            dup: dupInfo(partHit),
                            strategy: partHit ? 'skip' : 'import',
                            diffOpen: false,
                        };
                    }),
                };
            };
            const previewCharacters = mode === 'outfits' ? [] : normalized.characters.map((character) => {
                const exists = Boolean(this.findExistingCharacter(character.name));
                return {
                    ...character,
                    checked: true,
                    exists,
                    strategy: exists ? 'skip' : 'new',
                    outfits: mode === 'characters' ? [] : (character.outfits || []).map(markOutfit),
                };
            });
            state.preview = {
                characters: previewCharacters,
                outfits: mode === 'characters' ? [] : normalized.outfits.map(markOutfit),
            };
            const total = state.preview.characters.length + state.preview.outfits.length;
            toast(total ? `提取完成：${state.preview.characters.length} 个角色 / ${state.preview.outfits.length} 件独立服装，请预览确认。` : '模型没有提取到人物或服装，可调整资料或提示词后重试。', total ? 'success' : 'info');
        } catch (error) {
            if (this.extractState === state) {
                state.preview = null;
                state.error = error?.message || String(error);
            }
            this.reportError(error, '提取失败');
        } finally {
            state.running = false;
            this.setBusy(false, '提取人物与服装');
            if (this.extractState === state) this.renderExtractModal(state);
        }
    }

    async applyExtractionResult(state) {
        const preview = state.preview;
        if (!preview) {
            toast('请先生成预览。', 'info');
            return;
        }
        const mode = normalizeExtractMode(state.mode);
        const allChars = mode === 'outfits' ? [] : (preview.characters || []);
        const allStandalone = mode === 'characters' ? [] : (preview.outfits || []);
        const anyChecked = allChars.some((character) => character.checked !== false) || allStandalone.some((outfit) => outfit.checked !== false);
        if (!anyChecked) {
            toast('没有勾选任何要入库的角色或服装。', 'info');
            return;
        }
        const checkedChars = allChars.filter((character) => character.checked !== false && character.strategy !== 'skip');
        const checkedStandalone = allStandalone.filter((outfit) => outfit.checked !== false && outfit.strategy !== 'skip');
        const skippedStandaloneCount = allStandalone.filter((outfit) => outfit.checked !== false && outfit.strategy === 'skip').length;
        if (!checkedChars.length && !checkedStandalone.length) {
            toast('已存在角色或疑似重复服装均为「跳过」，没有需要入库的新内容。', 'info');
            return;
        }
        const sourceType = state.source === 'worldbook' ? 'worldbook' : (state.source === 'shujuku' || state.source === 'file') ? 'shujuku' : 'manual';
        const sourceName = state.source === 'worldbook'
            ? (state.wiSelectedWorld || '酒馆世界书')
            : (state.fileName || '龙血玄黄·数据库');
        const activeCard = this.activeStCard || getActiveStCardInfo();
        const now = new Date().toISOString();
        const workingCharacters = this.characters.map((character) => normalizeCharacter(character));
        const workingOutfits = this.outfits.map((outfit) => normalizeOutfit(outfit));
        const findCharByName = (name) => {
            const key = normalizeOutfitName(name);
            if (key) {
                const hit = workingCharacters.find((character) => normalizeOutfitName(character.name) === key);
                if (hit) return hit;
            }
            return workingCharacters.find((character) => String(character.name || '').trim().toLowerCase() === String(name || '').trim().toLowerCase()) || null;
        };
        let newCharCount = 0;
        let updatedCharCount = 0;
        let newOutfitCount = 0;
        let updatedOutfitCount = 0;
        let skippedOutfitCount = skippedStandaloneCount;

        const addOutfit = (rawOutfit, meta) => {
            const record = normalizeOutfit({
                ...rawOutfit,
                id: makeWardrobeId('outfit'),
                sourceType,
                sourceName,
                sourceCharacterId: meta.characterId || '',
                sourceCharacterName: meta.characterName || rawOutfit.sourceCharacterName || '',
                createdAt: now,
                updatedAt: now,
            });
            workingOutfits.push(record);
            newOutfitCount += 1;
            return record;
        };

        const applyOutfit = (rawOutfit, meta) => {
            if (!rawOutfit || rawOutfit.checked === false) return null;
            const strategy = ['skip', 'overwrite', 'import'].includes(rawOutfit.strategy)
                ? rawOutfit.strategy
                : (rawOutfit.dup ? 'skip' : 'import');
            if (strategy === 'skip') {
                skippedOutfitCount += 1;
                return null;
            }
            const dupId = rawOutfit.dup?.id || rawOutfit.matchedOutfitId || '';
            const existingIndex = strategy === 'overwrite' && dupId
                ? workingOutfits.findIndex((outfit) => outfit.id === dupId)
                : -1;
            if (existingIndex >= 0) {
                const previous = workingOutfits[existingIndex];
                const category = OUTFIT_PART_IDS.includes(rawOutfit.category)
                    ? rawOutfit.category
                    : (previous.category || 'set');
                const updated = normalizeOutfit({
                    ...previous,
                    name: String(rawOutfit.name || '').trim() || previous.name,
                    category,
                    prompt: String(rawOutfit.prompt || '').trim() || previous.prompt || '',
                    sourceCharacterId: previous.sourceCharacterId || meta.characterId || '',
                    sourceCharacterName: previous.sourceCharacterName || meta.characterName || rawOutfit.sourceCharacterName || '',
                    updatedAt: now,
                });
                workingOutfits[existingIndex] = updated;
                updatedOutfitCount += 1;
                return updated;
            }
            return addOutfit(rawOutfit, meta);
        };

        for (const rawChar of checkedChars) {
            const name = String(rawChar.name || '').trim() || '未命名角色';
            const appearance = String(rawChar.appearance || '').trim();
            if (appearance && appearanceHasClothing(appearance)) {
                toast(`角色「${name}」的外貌里混入了服装描述，请先在预览里删掉服装词再入库。`, 'error', { title: '人衣分离校验未通过' });
                return;
            }
            const existing = findCharByName(name);
            const strategy = existing ? (['overwrite', 'append'].includes(rawChar.strategy) ? rawChar.strategy : 'skip') : 'new';
            if (existing && strategy === 'skip') continue;
            const characterId = existing?.id || makeWardrobeId('char');
            const incoming = normalizeCharacter({
                name,
                gender: normalizeGender(rawChar.gender),
                style: state.style,
                appearance,
                summary: String(rawChar.summary || '').trim(),
                sourceType,
                sourceName,
                // Newly created characters default to the active SillyTavern card;
                // existing characters keep their original binding.
                boundCardKey: existing ? '' : activeCard.cardKey || '',
                boundCardName: existing ? '' : (activeCard.cardKey ? activeCard.cardName || '' : ''),
                recommendedOutfitIds: [],
                createdAt: now,
                updatedAt: now,
            });
            const outfitIds = [];
            if (mode !== 'characters') {
                for (const rawOutfit of rawChar.outfits || []) {
                    if (rawOutfit.checked === false) continue;
                    const record = applyOutfit(rawOutfit, { characterId, characterName: name });
                    if (record) outfitIds.push(record.id);
                    for (const rawPart of rawOutfit.parts || []) {
                        if (rawPart.checked === false) continue;
                        const partCategory = OUTFIT_PART_IDS.includes(rawPart.category) && rawPart.category !== 'set'
                            ? rawPart.category
                            : classifyOutfitPart(`${rawPart.name || ''} ${rawPart.prompt || ''}`);
                        const partRecord = applyOutfit({ ...rawPart, category: partCategory === 'other' ? 'top' : partCategory }, { characterId, characterName: name });
                        if (partRecord) outfitIds.push(partRecord.id);
                    }
                }
            }
            if (existing) {
                const merged = mergeCharacterWithExisting(
                    existing,
                    { ...incoming, sourceType: existing.sourceType || sourceType, sourceName: existing.sourceName || sourceName },
                    strategy,
                    outfitIds,
                );
                const index = workingCharacters.findIndex((character) => character.id === existing.id);
                if (index >= 0) workingCharacters[index] = merged;
                updatedCharCount += 1;
            } else {
                workingCharacters.push(normalizeCharacter({
                    ...incoming,
                    id: characterId,
                    recommendedOutfitIds: outfitIds,
                    createdAt: now,
                    updatedAt: now,
                }));
                newCharCount += 1;
            }
        }

        for (const rawOutfit of checkedStandalone) {
            applyOutfit(rawOutfit, { characterId: '', characterName: rawOutfit.sourceCharacterName || '' });
        }

        this.setBusy(true, '角色与衣柜入库');
        try {
            await saveCharacters(workingCharacters);
            await saveOutfits(workingOutfits);
            await this.reloadWardrobeData();
            state.modal?.close();
            this.renderWardrobe();
            const skippedText = skippedOutfitCount ? `、跳过 ${skippedOutfitCount} 件重复服装` : '';
            toast(`已入库：新增 ${newCharCount} 个角色、更新 ${updatedCharCount} 个角色、新增 ${newOutfitCount} 件服装${updatedOutfitCount ? `、覆盖更新 ${updatedOutfitCount} 件服装` : ''}${skippedText}。`, 'success');
        } finally {
            this.setBusy(false, '角色与衣柜入库');
        }
    }

    openExportDialog() {
        let includeHistory = this.exportIncludeHistory;
        let includeImages = this.exportIncludeImages;
        const modal = this.openAppDialog({
            title: '导出全量数据',
            subtitle: '包含扩展设置、配置档案、工作流、固定提示词、标签库、编辑区预设和可选历史图片。',
            body: `
                <div class="cps-export-options">
                    <label class="cps-check"><input type="checkbox" id="cps-export-dialog-history" ${checkbox(includeHistory)}><span>包含生图历史</span></label>
                    <label class="cps-check"><input type="checkbox" id="cps-export-dialog-images" ${checkbox(includeImages)}><span>包含历史图片（Base64，体积可能很大）</span></label>
                    <p class="cps-note">导出的 JSON 含翻译 API Key（如已填写），请像对待密码一样保管。</p>
                </div>`,
        });
        const historyInput = modal.body.querySelector('#cps-export-dialog-history');
        const imagesInput = modal.body.querySelector('#cps-export-dialog-images');
        historyInput.addEventListener('change', () => {
            includeHistory = historyInput.checked;
            imagesInput.disabled = !includeHistory;
        });
        imagesInput.addEventListener('change', () => {
            includeImages = imagesInput.checked;
        });
        imagesInput.disabled = !includeHistory;
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'cps-btn cps-btn-primary';
        run.innerHTML = '<i class="fa-solid fa-file-export"></i>导出 JSON';
        run.addEventListener('click', async () => {
            this.setBusy(true, '导出全量数据');
            run.disabled = true;
            try {
                const dbBackup = await buildDatabaseBackup({
                    includeHistory,
                    includeHistoryImages: includeHistory && includeImages,
                });
                const payload = {
                    schemaVersion: 1,
                    type: 'st-comfy-prompt-studio-full-backup',
                    exportedAt: new Date().toISOString(),
                    meta: { includeHistory, includeHistoryImages: includeHistory && includeImages },
                    settings: deepClone(getSettings()),
                    database: dbBackup.data,
                };
                const text = JSON.stringify(payload, null, 2);
                downloadBlob(
                    `ComfyPromptStudio_backup_${new Date().toISOString().slice(0, 10)}.json`,
                    new Blob([text], { type: 'application/json;charset=utf-8' }),
                );
                modal.close();
                toast(`已导出全量备份（${(text.length / 1024 / 1024).toFixed(1)} MB）。`, 'success');
                this.exportIncludeHistory = includeHistory;
                this.exportIncludeImages = includeImages;
            } catch (error) {
                this.reportError(error, '导出全量数据失败');
            } finally {
                run.disabled = false;
                this.setBusy(false, '导出全量数据');
            }
        });
        footer.append(cancel, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    }

    async importFullBackupFlow() {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        let data;
        try {
            data = JSON.parse(await file.text());
        } catch (error) {
            this.reportError(new Error(`JSON 解析失败：${error.message}`), '导入全量备份失败');
            return;
        }
        if (!data || data.type !== 'st-comfy-prompt-studio-full-backup' || !data.settings || !data.database) {
            toast('这个文件不是 Comfy Prompt Studio 的全量备份，或缺少 settings/database 字段。', 'error');
            return;
        }
        const confirmed = await confirmDialog({
            title: '恢复全量备份',
            message: '导入会覆盖当前扩展设置、配置档案、工作流、固定词、标签库、编辑区预设和历史。当前数据不会自动备份，建议先导出一次。',
            confirmText: '覆盖并恢复',
            danger: true,
        });
        if (!confirmed) return;
        this.setBusy(true, '恢复全量备份');
        try {
            replaceSettings(data.settings);
            this.settings = getSettings();
            const includeHistory = data.meta?.includeHistory !== false;
            await restoreDatabaseBackup({ data: data.database }, { includeHistory });
            const [categories, tags, presets, characters, outfits] = await Promise.all([
                getCategories(),
                getTags(),
                getPromptPresets(),
                getCharacters(),
                getOutfits(),
            ]);
            this.categories = categories;
            this.tags = tags;
            this.presets = presets;
            this.characters = characters;
            this.outfits = outfits;
            this.mixOutfitIds.clear();
            this.libraryOutfitSlot = [];
            this.rebuildTagIndex();
            this.librarySelection.clear();
            this.workflowDirty = false;
            this.editorText = getDraftText() || this.presets[0]?.text || '';
            this.editorTags = parsePrompt(this.editorText);
            this.activePresetId = this.presets.find((preset) => preset.text === this.editorText)?.id || '';
            this.categoryId = 'all';
            this.libraryQuery = '';
            this.ensureClient({ silent: true });
            this.queue?.setConcurrency(Number(getSettings().connection?.concurrency) || 2);
            this.renderAll();
            this.renderSettings({ preserveScroll: false });
            await this.countHistory();
            this.updateHostIndicators();
            toast('全量备份已恢复。建议刷新页面确认所有视图状态。', 'success', {
                hint: '如果导入的备份来自其他浏览器，翻译 API 与 ComfyUI 地址可能需要重新确认。',
            });
        } catch (error) {
            this.reportError(error, '恢复全量备份失败');
        } finally {
            this.setBusy(false, '恢复全量备份');
        }
    }

    async clearHistoryFlow() {
        if (!this.historyCount) {
            toast('生图历史已经是空的。', 'info');
            return;
        }
        const confirmed = await confirmDialog({
            title: '清空生图历史',
            message: '会删除全部历史参数、提示词和图片缓存。标签库、编辑区预设和配置档案不受影响。',
            confirmText: '清空历史',
            danger: true,
        });
        if (!confirmed) return;
        try {
            await clearHistory();
            this.historyCount = 0;
            this.updateStorageCountsUI();
            this.historyModal?.close();
            toast('生图历史已清空。', 'success');
        } catch (error) {
            this.reportError(error, '清空历史失败');
        }
    }
}

export function createStudio() {
    if (activeApp && !activeApp.destroyed) return activeApp;
    activeApp = new PromptStudioApp();
    return activeApp;
}

export function getStudio() {
    return activeApp;
}

export function destroyStudio() {
    activeApp?.destroy();
    activeApp = null;
}
