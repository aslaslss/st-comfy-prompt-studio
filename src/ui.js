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
    getAiRoutingSettings,
    saveAiRoutingSettings,
    getChatIllustrationSettings,
    saveChatIllustrationSettings,
    resolveProfileIdForTask,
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
    flushDeferredUiSave,
    saveDraftText,
    getDraftText,
    replaceSettings,
    updateConnection,
    getPackSettings,
    savePackSettings,
    saveActiveProfileNow,
    getExtractPrefs,
    saveExtractPrefs,
    normalizeSeedMode,
    normalizeFixedSeed,
    getAutoCoverConfig,
    getEngineRules,
    getDynamicStateSettings,
    getStoragePolicy,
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
    getOutfitCombos,
    saveOutfitCombo,
    getPosePresets,
    savePosePreset,
    migrateLegacyActionScenePresets,
    getFullCombos,
    saveFullCombo,
    getScenePresets,
    saveScenePreset,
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
    TASK_PRIORITY,
    ComfyUiError,
    CancelledError,
    formatComfyError,
    createComfyStatusText,
    extractOutputImages,
    normalizeApiUrl,
    uploadImageToComfy,
} from './comfyApi.js';
import { DEFAULT_CHARACTER_REF_PARAMS } from './defaultData.js';
import { buildDynamicStateOverlay } from './dynamicStateEngine.js';
import { uploadImageToSillyTavernDisk, resolveImageBlob } from './diskStorage.js';
import { setMainStyleEnabled, syncMainStyleState } from './styleManager.js';
import {
    handleManualFreeVram,
    scheduleIdleVramFree,
    applyWorldWorkspace,
    applyWorldWorkspaceForCard,
    openInpaintModal,
    hasUpscaleDetailerConfigured,
    runUpscaleDetailer,
    openVlmImageBuilderModal,
    renderRpFloatWindow,
    buildPromptXRayHtml,
} from './v25Features.js';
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
    buildTagSearchIndexChunked,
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
    OUTFIT_STYLE_THEME_IDS,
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
    setDefaultThumbnailOptions,
    isTouchViewport,
} from './uiKit.js';
import {
    CJK_RE,
    MAIN_ID,
    GRID_PAGE_SIZE,
    uiDefaults,
    truncateText,
    appearanceHasClothing,
    sourceTypeLabel,
    worldSourceLabel,
    downloadTextFile,
    isCjk,
    pluralTags,
    safeBackgroundUrl,
    htmlValue,
    checkbox,
    selectedValue,
    optionList,
    normalizeUrlOrEmpty,
    describeError,
} from './ui/helpers.js';
import { buildShellTemplate } from './ui/shellTemplate.js';
import { presetMethods } from './ui/presets.js';
import { backupMethods } from './ui/backup.js';
import { autocompleteMethods } from './ui/autocomplete.js';
import { packMethods } from './ui/packs.js';
import { historyMethods } from './ui/history.js';
import { randomRulesMethods } from './ui/randomRulesDialog.js';
import { extractWizardMethods } from './ui/extractWizard.js';
import { wardrobeMethods } from './ui/wardrobe.js';
import { settingsMethods } from './ui/settings.js';
import { directorMethods } from './ui/director.js';
import { applySoloShield, classifyTagSlotByCategory } from './directorEngine.js';
import { imageActionMethods, bindUnifiedImageGestures } from './imageActions.js';
import { getCurrentChatKey as resolveCurrentChatKey } from './chatScope.js';
import { chatIllustrationMethods } from './chatIllustration.js';
import { aiAssistantMethods } from './ui/aiAssistant.js';
import { dbAssetSyncMethods } from './dbAssetSync.js';
import { promptHubModalMethods } from './ui/promptHubModal.js';
import { comicMethods } from './ui/comic.js';
import { playLibraryMethods } from './playLibraryBridge.js';
import { DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT, DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT } from './defaultData.js';

let activeApp = null;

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
        this.tagByIdMap = new Map();
        this._libraryVersion = 0;
        this._renderedLibraryVersion = -1;
        this._renderedLibraryQuery = null;
        this._renderedLibraryCategory = null;
        this._sortedTagsCache = null;
        this._renderedOnce = false;
        this._workbenchDirty = true;
        this._workbenchRendered = false;
        this._wardrobeDirty = true;
        this._settingsDirty = true;
        this._headerDirty = true;
        this._lastActiveTab = '';
        this.outfitClosetLimit = 36;
        this.characters = [];
        this.outfits = [];
        this.outfitCombos = [];
        this.posePresets = [];
        this.fullCombos = [];
        this.scenePresets = [];
        this.historyRecords = [];
        this.wardrobeRenderUrls = [];
        this._atIndexCache = null;
        this._atIndexCardKey = '';
        this.poseCategoryFilter = 'all';
        this.poseActorScopeFilter = 'all';
        this.outfitComboCatFilter = 'all';
        this.poseQuery = '';
        this.sceneCategoryFilter = 'all';
        this.sceneQuery = '';
        this.fullComboQuery = '';
        this.presetPages = { characters: 1, outfits: 1, outfitCombos: 1, poses: 1, scenes: 1, fullCombos: 1 };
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
        this.selectedCharacterIds = new Set();
        this.selectedPresetIds = {};
        this.expandedPresetPreviewKeys = new Set();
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
        this.extractSession = null;
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        this.aiModelsLoading = false;
        this.initDirectorState();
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
        }, 120);
        this.librarySearchDebounced = debounce(() => {
            this.gridRenderLimit = GRID_PAGE_SIZE;
            this.renderLibrary();
        }, 160);
        this.characterSearchDebounced = debounce(() => this.renderCharacterList(), 160);
        this.outfitSearchDebounced = debounce(() => {
            this.outfitClosetLimit = 36;
            this.renderOutfitClosetList();
        }, 160);
        this.libraryOutfitSearchDebounced = debounce(() => {
            this.libraryOutfitLimit = 120;
            this.renderLibraryOutfitList();
        }, 160);
        this.presetSearchDebounced = debounce(() => this.renderSidebar(), 160);
        this.validateWorkflowDebounced = debounce(() => this.updateWorkflowValidationUI(), 300);
    }

    /* ------------------------------------------------------------------ */
    /* Boot and lifecycle                                                  */
    /* ------------------------------------------------------------------ */

    async ensureDataReady() {
        if (this.dataReady || this.booted) return this;
        if (this._dataReadyPromise) return this._dataReadyPromise;
        this._dataReadyPromise = (async () => {
            this.settings = this.settings || initSettings();
            const bootRules = getEngineRules();
            setDefaultThumbnailOptions({ maxWidth: bootRules.thumbMaxWidth, quality: bootRules.thumbQuality });
            this.activeStCard = getActiveStCardInfo();
            try {
                const [characters, outfits, outfitCombos, posePresets, fullCombos, scenePresets] = await Promise.all([
                    getCharacters(),
                    getOutfits(),
                    getOutfitCombos(),
                    getPosePresets(),
                    getFullCombos(),
                    getScenePresets(),
                ]);
                this.characters = characters;
                this.outfits = outfits;
                this.outfitCombos = outfitCombos;
                this.posePresets = posePresets;
                this.fullCombos = fullCombos;
                this.scenePresets = scenePresets;
                this.invalidateAtIndex?.();
                this.dataReady = true;
            } catch (error) {
                console.error('[CPS] Lightweight IndexedDB data init failed', error);
            }
            return this;
        })().catch((error) => {
            this._dataReadyPromise = null;
            throw error;
        });
        return this._dataReadyPromise;
    }

    async ensureGenReady() {
        await this.ensureDataReady();
        if (!this.queue) {
            this.queue = new TaskQueue({
                concurrency: this.settings?.connection?.concurrency || 2,
                onChange: (stats) => this.onQueueChange(stats),
            });
        }
        if (!this.client) {
            this.ensureClient({ silent: true });
        }
        return this;
    }

    async boot() {
        if (this.booted) return this;
        if (this.bootPromise) return this.bootPromise;
        this.bootPromise = (async () => {
            this.settings = initSettings();
            const bootRules = getEngineRules();
            setDefaultThumbnailOptions({ maxWidth: bootRules.thumbMaxWidth, quality: bootRules.thumbQuality });
            this.activeStCard = getActiveStCardInfo();
            let dbError = null;
            try {
                // Deliberately no default tag library or example workflow. The
                // user imports their own data; only empty stores are opened.
                await migrateLegacyActionScenePresets().catch(() => {});
                if (this.dataReady) {
                    const [categories, presets] = await Promise.all([
                        getCategories(),
                        getPromptPresets(),
                    ]);
                    this.categories = categories;
                    this.presets = presets;
                } else {
                    const [categories, presets, characters, outfits, outfitCombos, posePresets, fullCombos, scenePresets] = await Promise.all([
                        getCategories(),
                        getPromptPresets(),
                        getCharacters(),
                        getOutfits(),
                        getOutfitCombos(),
                        getPosePresets(),
                        getFullCombos(),
                        getScenePresets(),
                    ]);
                    this.categories = categories;
                    this.presets = presets;
                    this.characters = characters;
                    this.outfits = outfits;
                    this.outfitCombos = outfitCombos;
                    this.posePresets = posePresets;
                    this.fullCombos = fullCombos;
                    this.scenePresets = scenePresets;
                    this.dataReady = true;
                }
                this.tags = [];
                this.tagsLoaded = false;
                this._tagsLoadPromise = null;
                this.invalidateAtIndex?.();
            } catch (error) {
                dbError = error;
                console.error('[CPS] IndexedDB init failed', error);
            }
            this.editorText = getDraftText();
            this.editorTags = parsePrompt(this.editorText);
            this.activePresetId = this.presets.find((preset) => preset.text === this.editorText)?.id || '';
            if (!this.queue) {
                this.queue = new TaskQueue({
                    concurrency: this.settings.connection?.concurrency || 2,
                    onChange: (stats) => this.onQueueChange(stats),
                });
            }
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
            this.initChatIllustrationHost?.();
            this.initDbAssetSync?.();
            this.renderRpFloatWindow?.();
            return this;
        })().catch((error) => {
            this.bootPromise = null;
            throw error;
        });
        return this.bootPromise;
    }

    async ensureTagsLoaded({ render = true } = {}) {
        if (this.tagsLoaded) return this.tags;
        if (this._tagsLoadPromise) return this._tagsLoadPromise;
        this._tagsLoadPromise = (async () => {
            try {
                const tags = await getTags();
                this.tags = Array.isArray(tags) ? tags : [];
                this.tagsLoaded = true;
                this.tagByIdMap = new Map(this.tags.map((tag) => [String(tag.id), tag]));
                this._sortedTagsCache = null;
                this._libraryVersion = (Number(this._libraryVersion) || 0) + 1;
                if (render && this.isOpen && !this.destroyed) {
                    this.renderLibrary?.({ force: true });
                }
                const buildToken = (this._tagIndexBuildToken = (this._tagIndexBuildToken || 0) + 1);
                buildTagSearchIndexChunked(this.tags, this.categories || [], {
                    chunkSize: 500,
                    budgetMs: 8,
                    shouldAbort: () => this.destroyed || this._tagIndexBuildToken !== buildToken,
                }).then((index) => {
                    if (this.destroyed || this._tagIndexBuildToken !== buildToken) return;
                    this.tagIndex = index;
                    try {
                        this.tagLookup = buildTagLookup(this.tagIndex);
                    } catch {
                        this.tagLookup = null;
                    }
                    this.renderGlossary?.();
                }).catch(() => {});
                return this.tags;
            } catch (error) {
                console.warn('[CPS] deferred tag library load failed', error);
                this._tagsLoadPromise = null;
                return this.tags || [];
            }
        })();
        return this._tagsLoadPromise;
    }

    async open(tab = '') {
        setMainStyleEnabled(true);
        const wasHidden = !this.root || Boolean(this.root.hidden);
        if (!this.booted) {
            if (!this.mounted && !this.destroyed) {
                this.settings = this.settings || initSettings();
                this.mount();
            }
            if (this.root && this.root.hidden) {
                this.ensureTopLayer();
                this.root.hidden = false;
                this.isOpen = true;
                this.root.querySelector('.cps-shell')?.classList.add('is-open');
                const preTab = tab || this.uiState().activeTab || 'workbench';
                const skTarget = preTab === 'settings' ? '#cps-settings-root' : preTab === 'wardrobe' ? '#cps-wardrobe-root' : '#cps-tag-grid';
                const skEl = this.root.querySelector(skTarget);
                if (skEl && !skEl.childElementCount) {
                    skEl.innerHTML = '<div class="cps-inline-empty" data-cps-skeleton="1"><i class="fa-solid fa-spinner fa-spin"></i>正在载入工作台数据…</div>';
                }
            }
            await this.boot();
            this.root?.querySelectorAll('[data-cps-skeleton]')?.forEach((el) => el.remove());
        }
        if (this.destroyed || !this.mounted) {
            syncMainStyleState();
            return;
        }
        // Force the workbench to be the last direct child of <body> so it can
        // never be trapped inside a host stacking context (#sheld, drawers…).
        this.ensureTopLayer();
        // Re-calibrate the active SillyTavern character card every time the
        // workbench opens (covers hosts that miss CHAT_CHANGED).
        this.refreshActiveStCard({ silent: true });
        const openedCard = this.activeStCard || getActiveStCardInfo();
        const openedWsKey = String(openedCard?.cardKey || openedCard?.cardName || '');
        if (openedWsKey && this._lastWorldWorkspaceCardKey !== openedWsKey) {
            this._lastWorldWorkspaceCardKey = openedWsKey;
            this.applyWorldWorkspaceForCard?.(openedCard.cardKey, openedCard.cardName);
        }
        // Mobile always starts with the presets sidebar collapsed so the
        // editor owns the full viewport; desktop keeps its saved preference.
        this.mobileSidebarOpen = false;
        this.mobileQuickExpanded = false;
        const rawTarget = tab || this.uiState().activeTab || 'workbench';
        const targetTab = rawTarget === 'settings' ? 'settings' : rawTarget === 'wardrobe' ? 'wardrobe' : 'workbench';
        if (wasHidden || this.root.hidden) {
            this.root.hidden = false;
            this.isOpen = true;
            // Always re-sync theme class/icon on open (covers external theme switches while closed)
            this.applyTheme();
            if (!this._renderedOnce) {
                this.renderHeaderStatus();
                this.updateChatIllustHeaderToggle?.();
                this.updateHostIndicators();
                this._headerDirty = false;
                this.switchTab(targetTab, { persist: Boolean(tab) });
                this._renderedOnce = true;
            } else {
                if (this._headerDirty) {
                    this.renderHeaderStatus();
                    this.updateChatIllustHeaderToggle?.();
                    this.updateHostIndicators();
                    this._headerDirty = false;
                }
                if (targetTab !== this._lastActiveTab) {
                    this.switchTab(targetTab, { persist: Boolean(tab) });
                } else if (targetTab === 'wardrobe') {
                    const rootEl = this.root?.querySelector('#cps-wardrobe-root');
                    if (this._wardrobeDirty || !rootEl || !rootEl.childElementCount) {
                        this.renderWardrobe();
                    }
                } else if (targetTab === 'settings') {
                    const settingsRoot = this.root?.querySelector('#cps-settings-root');
                    if (this._settingsDirty || !settingsRoot || !settingsRoot.childElementCount) {
                        this.renderSettings({ preserveScroll: true });
                    }
                } else if (this._workbenchDirty || !this._workbenchRendered) {
                    this.renderSidebar();
                    this.renderEditor();
                    this.renderAtHitBar?.();
                    this.renderQuickParamsBar();
                    this.renderLibraryControls();
                    this.renderLibrary({ force: false });
                    this.renderPreview();
                    this.updateProgressUI();
                    this._workbenchDirty = false;
                    this._workbenchRendered = true;
                }
            }
            requestAnimationFrame(() => {
                if (this.root && (this.root.parentNode !== document.body || document.body.lastElementChild !== this.root)) {
                    document.body.appendChild(this.root);
                }
                this.root?.querySelector('.cps-shell')?.classList.add('is-open');
                this.root?.querySelector('.cps-shell input, .cps-shell button')?.focus?.();
                if (!this.tagsLoaded && targetTab === 'workbench') {
                    this.ensureTagsLoaded({ render: true });
                }
            });
        } else {
            if (!this._renderedOnce || this._headerDirty) {
                this.applyTheme();
                this.renderHeaderStatus();
                this.updateChatIllustHeaderToggle?.();
                this.updateHostIndicators();
                this._headerDirty = false;
            }
            if (targetTab !== this._lastActiveTab || !this._renderedOnce) {
                this.switchTab(targetTab, { persist: Boolean(tab) });
                this._renderedOnce = true;
            } else if (targetTab === 'wardrobe' && this._wardrobeDirty) {
                this.renderWardrobe();
            } else if (targetTab === 'settings' && this._settingsDirty) {
                this.renderSettings({ preserveScroll: true });
            } else if (targetTab === 'workbench' && this._workbenchDirty) {
                this.renderSidebar();
                this.renderEditor();
                this.renderLibrary({ force: false });
                this.renderPreview();
                this.updateProgressUI();
                this._workbenchDirty = false;
            }
            if (!this.tagsLoaded && targetTab === 'workbench') {
                this.ensureTagsLoaded({ render: true });
            }
        }
        if (targetTab === 'wardrobe') this.maybeScheduleDbSyncForCurrentCard?.();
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
        if (!this.root || this.root.hidden) {
            syncMainStyleState();
            return;
        }
        this.root.hidden = true;
        this.isOpen = false;
        if (!force) {
            this.root.querySelector('.cps-shell')?.classList.remove('is-open');
        }
        for (const modal of [...this.appDialogs]) {
            try {
                modal.close();
            } catch {
                // ignore
            }
        }
        this.appDialogs.clear();
        this.closeAutocomplete();
        this.revokePreviewUrls?.();
        syncMainStyleState();
        const pendingDraft = this.editorText;
        setTimeout(() => {
            try { this.saveDraftDebounced.flush(pendingDraft); } catch { /* ignore */ }
            try { flushDeferredUiSave(); } catch { /* ignore */ }
        }, 0);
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
                setUiState({ settingsTab: 'pipeline' });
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
        this.librarySearchDebounced.cancel();
        this.characterSearchDebounced?.cancel();
        this.outfitSearchDebounced?.cancel();
        this.libraryOutfitSearchDebounced?.cancel();
        this.presetSearchDebounced?.cancel();
        this.validateWorkflowDebounced.cancel();
        this.closeAutocomplete();
        this.closeDirectorPopover?.();
        this.combobox?.destroy();
        this.combobox = null;
        try {
            this.unbindStCardEvents?.();
        } catch {
            // ignore
        }
        this.unbindStCardEvents = null;
        this.destroyChatIllustrationHost?.();
        this.destroyAiAssistantDrawer?.();
        this.destroyDbAssetSync?.();
        if (this.onDocumentPointerDown) document.removeEventListener('pointerdown', this.onDocumentPointerDown, true);
        if (this.onWindowResize) window.removeEventListener('resize', this.onWindowResize);
        this.queue?.destroy?.();
        this.busyCount = 0;
        this.busyLabel = '';
        this.tagIndex = [];
        document.removeEventListener('keydown', this.onDocumentKeyDown);
        this.revokePreviewUrls();
        this.releaseStableBlobUrls?.();
        this.revokeUrls(this.wardrobeRenderUrls);
        this.wardrobeRenderUrls = [];
        this.ac.el?.remove();
        this.ac.el = null;
        this.root?.remove();
        document.body.classList.remove('cps-light-theme');
        setMainStyleEnabled(false);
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
        if (!isTouchViewport()) {
            const capsulesEl = root.querySelector('#cps-editor-capsules');
            capsulesEl?.addEventListener('wheel', (event) => this.onCapsuleWheel(event), { passive: false });
        }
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
        const initWsKey = String(this.activeStCard?.cardKey || this.activeStCard?.cardName || '');
        if (initWsKey) {
            this._lastWorldWorkspaceCardKey = initWsKey;
            this.applyWorldWorkspaceForCard?.(this.activeStCard.cardKey, this.activeStCard.cardName);
        }
        this.unbindStCardEvents = subscribeStCardChanges((nextInfo) => {
            this.handleStCardChanged(nextInfo);
            const curCard = this.activeStCard || getActiveStCardInfo();
            const curWsKey = String(curCard?.cardKey || curCard?.cardName || '');
            if (curWsKey && this._lastWorldWorkspaceCardKey !== curWsKey) {
                this._lastWorldWorkspaceCardKey = curWsKey;
                this.applyWorldWorkspaceForCard?.(curCard.cardKey, curCard.cardName);
            }
        });
        this.applyTheme();
        this.initPlayLibraryBridge?.();
        this.wasMobileViewport = this.isMobileViewport();
        this.applyShellState();
        this._renderedOnce = false;
        this._workbenchDirty = true;
        this._wardrobeDirty = true;
        this._settingsDirty = true;
        this._headerDirty = true;
        this.updateBusyIndicator();
        this.updateHostIndicators();
    }

    shellTemplate() {
        return buildShellTemplate();
    }

    /* ------------------------------------------------------------------ */
    /* Small state helpers                                                 */
    /* ------------------------------------------------------------------ */

    currentStCardKey() {
        return this.activeStCard?.cardKey || getActiveStCardInfo()?.cardKey || '';
    }

    getCurrentChatKey() {
        return resolveCurrentChatKey(this.currentStCardKey() || undefined);
    }

    uiState() {
        return { ...uiDefaults(), ...(getSettings().ui || {}) };
    }

    saveUi(patch) {
        const next = setUiState(patch);
        if (patch && ['seedMode', 'fixedSeed', 'lockLastSeed', 'lastSeed'].some((key) => Object.prototype.hasOwnProperty.call(patch, key))) {
            this._wardrobeDirty = true;
            this.updateQuickDockSeedButton?.();
        }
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
        const profileLabel = profile ? `当前：${profile.name}` : '尚未配置';
        if (menuStatus) {
            menuStatus.textContent = profileLabel;
        }
        const cardStatus = document.getElementById('cps-card-status');
        if (cardStatus) {
            cardStatus.textContent = profileLabel;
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
        const theme = this.uiState().theme === 'light' ? 'light' : 'dark';
        const changed = this._lastAppliedTheme !== undefined && this._lastAppliedTheme !== theme;
        this._lastAppliedTheme = theme;
        if (this.root) {
            this.root.classList.toggle('cps-theme-light', theme === 'light');
            const icon = this.root.querySelector('#cps-theme-icon');
            if (icon) icon.className = theme === 'light' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        }
        if (typeof document !== 'undefined' && document.body) {
            document.body.classList.toggle('cps-light-theme', theme === 'light');
        }
        if (changed && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            try { window.dispatchEvent(new CustomEvent('cps:theme-changed', { detail: { theme } })); } catch {}
        }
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
            this.renderWardrobe?.();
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

    openLibraryMobileMenu(anchorEl) {
        const ui = this.uiState();
        const size = ui.tagSize || 'md';
        const html = `
            <div class="cps-lib-manage-sheet">
                <div class="cps-lib-manage-grid">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="open-add-tag"><i class="fa-solid fa-plus" aria-hidden="true"></i>添加Tag</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="batch-import"><i class="fa-solid fa-file-arrow-up" aria-hidden="true"></i>导入Tag</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="share-tags"><i class="fa-solid fa-share-nodes" aria-hidden="true"></i>分享Tag</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="batch-delete"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>批量删除</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="toggle-edit-mode" id="cps-edit-mode-btn-sheet"><i class="fa-solid fa-${ui.editMode ? 'check' : 'pen-to-square'}" aria-hidden="true"></i>${ui.editMode ? '退出编辑' : '编辑模式'}</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="category-add"><i class="fa-solid fa-plus" aria-hidden="true"></i>添加分类</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="category-manage"><i class="fa-solid fa-folder-tree" aria-hidden="true"></i>管理分类</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="open-packs"><i class="fa-solid fa-box-open" aria-hidden="true"></i>词库包</button>
                </div>
                <div class="cps-lib-manage-row">
                    <label class="cps-check cps-check-compact">
                        <input type="checkbox" data-bind="ui.showTagImages" data-bind-type="boolean" ${ui.showTagImages ? 'checked' : ''}>
                        <span>显示示意图</span>
                    </label>
                    <label class="cps-inline-field cps-tag-size-field">
                        <span>标签尺寸</span>
                        <select class="cps-input cps-select cps-select-sm" data-select-action="tag-size-set" aria-label="标签尺寸">
                            <option value="sm" ${size === 'sm' ? 'selected' : ''}>小</option>
                            <option value="md" ${size === 'md' ? 'selected' : ''}>中</option>
                            <option value="lg" ${size === 'lg' ? 'selected' : ''}>大</option>
                        </select>
                    </label>
                </div>
            </div>`;
        const pop = this.openDirectorPopover?.('library-manage', anchorEl, html);
        if (!pop) return;
        const closeActs = new Set(['open-add-tag', 'batch-import', 'share-tags', 'batch-delete', 'toggle-edit-mode', 'category-add', 'category-manage', 'open-packs']);
        pop.addEventListener('click', (ev) => {
            const btn = ev.target.closest?.('[data-action]');
            if (!btn) return;
            ev.preventDefault();
            const act = btn.dataset.action;
            if (closeActs.has(act)) this.closeDirectorPopover?.();
            this.executeAction(act, btn, ev);
        });
        pop.addEventListener('change', (ev) => {
            this.onRootChange(ev);
            const editBtn = pop.querySelector('#cps-edit-mode-btn-sheet');
            if (editBtn) {
                const on = Boolean(this.uiState().editMode);
                editBtn.innerHTML = `<i class="fa-solid fa-${on ? 'check' : 'pen-to-square'}" aria-hidden="true"></i>${on ? '退出编辑' : '编辑模式'}`;
            }
        });
    }

    applyShellState() {
        if (!this.root) return;
        const ui = this.uiState();
        const shell = this.root.querySelector('#cps-shell');
        if (!shell) return;
        const tab = ui.activeTab === 'settings' ? 'settings' : ui.activeTab === 'wardrobe' ? 'wardrobe' : ui.activeTab === 'comic' ? 'comic' : 'workbench';
        const isWorkbench = tab === 'workbench';
        if (!isWorkbench && this.mobileSidebarOpen) {
            this.mobileSidebarOpen = false;
        }
        shell.dataset.tab = tab;
        const mobile = this.isMobileViewport();
        const sidebarCollapsed = mobile ? !this.mobileSidebarOpen : Boolean(ui.sidebarCollapsed);
        shell.classList.toggle('is-mobile-viewport', mobile);
        shell.classList.toggle('is-sidebar-collapsed', sidebarCollapsed);
        shell.classList.toggle('is-sidebar-drawer-open', isWorkbench && mobile && this.mobileSidebarOpen);
        shell.classList.toggle('is-library-collapsed', Boolean(ui.libraryCollapsed));
        shell.classList.toggle('is-preview-collapsed', Boolean(ui.previewCollapsed));
        const sidebarToggle = shell.querySelector('#cps-sidebar-toggle i');
        if (sidebarToggle) {
            sidebarToggle.className = sidebarCollapsed ? 'fa-solid fa-angles-right' : 'fa-solid fa-angles-left';
        }
        const sidebarToggleBtn = shell.querySelector('#cps-sidebar-toggle');
        if (sidebarToggleBtn) {
            sidebarToggleBtn.hidden = !isWorkbench;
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
        const comic = shell.querySelector('#cps-pane-comic');
        if (workbench) workbench.hidden = tab !== 'workbench';
        if (wardrobe) wardrobe.hidden = tab !== 'wardrobe';
        if (settings) settings.hidden = tab !== 'settings';
        if (comic) comic.hidden = tab !== 'comic';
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
        const target = tab === 'settings' ? 'settings' : tab === 'wardrobe' ? 'wardrobe' : tab === 'comic' ? 'comic' : 'workbench';
        this._lastActiveTab = target;
        if (persist) setUiState({ activeTab: target }, { deferSave: true });
        // Switching tabs on a phone always lands with the drawer closed.
        if (this.isMobileViewport()) this.mobileSidebarOpen = false;
        this.combobox?.close();
        this.applyShellState();
        if (target === 'wardrobe') this.maybeScheduleDbSyncForCurrentCard?.();
        if (target === 'comic') {
            this.renderComicWorkshop?.();
        } else if (target === 'settings') {
            const settingsRoot = this.root?.querySelector('#cps-settings-root');
            const hasShell = Boolean(settingsRoot?.querySelector('[data-settings-shell="1"]'));
            if (!hasShell || this._settingsDirty) {
                this.renderSettings({ preserveScroll: false });
            }
        } else if (target === 'wardrobe') {
            // Entering the wardrobe on a phone always starts with the quick
            // workbench collapsed into the slim bottom bar.
            const rootEl = this.root?.querySelector('#cps-wardrobe-root');
            const mobileReset = this.isMobileViewport() && this.mobileQuickExpanded;
            if (this.isMobileViewport()) this.mobileQuickExpanded = false;
            if (this._wardrobeDirty || mobileReset || !rootEl || !rootEl.childElementCount) {
                this.renderWardrobe();
            } else {
                this.updateQuickWorkbenchStatus?.();
                this.syncQuickEditorText?.();
                this.renderQuickClassify?.();
                this.renderQuickAtBar?.();
            }
        } else {
            if (this._workbenchDirty || !this._workbenchRendered) {
                this.renderSidebar();
                this.renderEditor();
                this.renderAtHitBar?.();
                this.renderQuickParamsBar();
                this.renderLibraryControls();
                this.renderLibrary({ force: false });
                this.renderPreview();
                this.updateProgressUI();
                this._workbenchDirty = false;
                this._workbenchRendered = true;
            }
        }
    }

    renderAll() {
        this.applyTheme();
        this.applyShellState();
        this.renderHeaderStatus();
        this.renderSidebar();
        this.renderEditor();
        this.renderAtHitBar?.();
        this.renderQuickParamsBar();
        this.renderLibraryControls();
        this.renderLibrary({ force: true });
        this.renderPreview();
        this.updateProgressUI();
        this.updateChatIllustHeaderToggle?.();
        const activeTab = this.uiState().activeTab || 'workbench';
        this._lastActiveTab = activeTab;
        this._renderedOnce = true;
        this._headerDirty = false;
        this._workbenchDirty = false;
        this._workbenchRendered = true;
        if (activeTab === 'settings') {
            this.renderSettings({ preserveScroll: true });
            this._wardrobeDirty = true;
        } else if (activeTab === 'wardrobe') {
            this.renderWardrobe();
            this._settingsDirty = true;
        } else if (activeTab === 'comic') {
            this.renderComicWorkshop?.();
            this._wardrobeDirty = true;
            this._settingsDirty = true;
        } else {
            this._wardrobeDirty = true;
            this._settingsDirty = true;
        }
        this.updateHostIndicators();
    }

    renderQuickParamsBar() {
        const bar = this.root?.querySelector('#cps-quick-params-bar');
        if (!bar) return;
        const profiles = Object.values(getProfiles() || {});
        const activeProfile = this.currentProfile();
        const sizes = getSizePresets() || [];
        const currentWidth = Number(activeProfile?.gen?.width || 832);
        const currentHeight = Number(activeProfile?.gen?.height || 1216);
        const matchedSize = sizes.find((s) => Number(s.width) === currentWidth && Number(s.height) === currentHeight);
        const ui = this.uiState();
        const seedMode = normalizeSeedMode(ui.seedMode, Boolean(ui.lockLastSeed));
        const lastSeed = Number.isInteger(Number(ui.lastSeed)) && Number(ui.lastSeed) >= 0 ? String(ui.lastSeed) : '';
        const fixedSeed = normalizeFixedSeed(ui.fixedSeed);
        const isLockedMode = seedMode === 'lock_last' || (seedMode === 'fixed' && Boolean(fixedSeed));
        const seedLabel = seedMode === 'fixed' && fixedSeed
            ? `📌 固定 ${fixedSeed.slice(0, 8)}${fixedSeed.length > 8 ? '…' : ''}`
            : seedMode === 'lock_last'
                ? (lastSeed ? `🔒 锁上次 (${lastSeed.slice(0, 6)}…)` : '🔒 锁上次')
                : '🎲 随机';
        const seedTitle = seedMode === 'fixed' && fixedSeed
            ? `当前固定种子 ${fixedSeed}，点击打开种子管理与收藏夹`
            : seedMode === 'lock_last'
                ? `已锁定上次种子 ${lastSeed || '（尚无上次种子）'}，点击打开种子管理与收藏夹`
                : '当前随机种子，点击打开种子管理与收藏夹';
        bar.innerHTML = `
            <select class="cps-qp-select" data-select-action="quick-profile-select" title="快速切换出图配置档案" aria-label="切换配置档案">
                ${profiles.map((p) => `<option value="${htmlValue(p.id)}" ${p.id === activeProfile?.id ? 'selected' : ''}>${htmlValue(p.name || '未命名')}</option>`).join('')}
            </select>
            <select class="cps-qp-select" data-select-action="quick-size-select" title="快速切换画幅尺寸" aria-label="切换画幅">
                ${!matchedSize ? `<option value="" selected>${currentWidth}×${currentHeight}</option>` : ''}
                ${sizes.map((s) => `<option value="${htmlValue(s.id)}" ${matchedSize?.id === s.id ? 'selected' : ''}>${htmlValue(s.label || `${s.width}×${s.height}`)}</option>`).join('')}
            </select>
            <button type="button" class="cps-qp-seed-btn ${isLockedMode ? 'is-locked' : ''}" data-action="quick-seed-toggle" title="${htmlValue(seedTitle)}">
                <span>${htmlValue(seedLabel)}</span>
            </button>`;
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

    /* Sidebar / editor presets live in ./ui/presets.js */

    renderEditor() {
        if (!this.root) return;
        const textarea = this.root.querySelector('#cps-editor-text');
        if (textarea && textarea.value !== this.editorText) textarea.value = this.editorText;
        this.renderDirectorHeaderControls();
        this.applyEditorMode();
        this.updateEditorToolbarState();
        this.renderDirectorBlocks();
        this.renderCapsules();
        this.updateEditorMeta();
        this.refreshLibrarySelection();
        this._workbenchDirty = false;
        this._workbenchRendered = true;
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
        this.updateDirectorUndoButtons?.();
    }

    applyEditorMode() {
        if (!this.root) return;
        const mode = this.effectiveEditorMode();
        const blocks = this.root.querySelector('#cps-director-blocks');
        const capsules = this.root.querySelector('#cps-editor-capsules');
        const textarea = this.root.querySelector('#cps-editor-text');
        const auxBar = this.root.querySelector('#cps-capsule-aux-bar');
        if (blocks) blocks.hidden = mode !== 'blocks';
        if (capsules) capsules.hidden = mode !== 'capsule';
        if (textarea) textarea.hidden = mode !== 'text';
        if (auxBar) auxBar.hidden = mode !== 'capsule';
        const shell = this.root.querySelector('#cps-shell');
        shell?.querySelectorAll('[data-action="editor-mode"]').forEach((button) => {
            button.classList.toggle('is-active', button.dataset.mode === mode);
        });
        const deleteLabel = this.root.querySelector('#cps-cap-delete-label');
        if (deleteLabel) deleteLabel.textContent = this.uiState().showTagDelete ? '隐藏删除' : '显示删除';
        if (capsules) capsules.classList.toggle('hide-delete', !this.uiState().showTagDelete);
        const textHandle = this.root.querySelector('#cps-editor-text-resize');
        if (textHandle) textHandle.hidden = mode !== 'text';
        this.applySlotHeights?.();
        this.bindSlotResizeHandles?.();
    }

    updateEditorMeta({ glossary = true } = {}) {
        if (!this.root) return;
        const scratch = this.directorSlots ? (Array.isArray(this.uiState().tagScratch) ? this.uiState().tagScratch : []) : [];
        const finalPositive = this.buildFinalPositivePrompt ? this.buildFinalPositivePrompt() : serializeTagsForPrompt(this.editorTags);
        const finalTags = parsePrompt(finalPositive || '');
        const active = finalTags.filter((tag) => tag.weight > 0 && !tag.isLora).length;
        // Disabled tags are filtered out of the final positive prompt, so count
        // them from the editor tag list instead of the serialized final text.
        const disabled = (this.editorTags || []).filter((tag) => Number(tag?.weight) <= 0 && !tag?.isLora).length;
        const loras = finalTags.filter((tag) => tag.isLora).length;
        const promptText = finalPositive || serializeTagsForPrompt(this.editorTags);
        const meta = this.root.querySelector('#cps-editor-meta');
        if (meta) {
            meta.textContent = `${pluralTags(active)}参与出图${disabled ? ` · ${disabled} 个已禁用` : ''}${loras ? ` · ${loras} 个 LoRA 语法` : ''}${scratch.length ? ` · 暂存 ${scratch.length} 个待移入` : ''}`;
            meta.title = '统计口径与最终发往 ComfyUI 的正面提示词一致（含固定前置/后置词、@ 展开与单人锁锚点；暂存 Tag 未移入积木前不参与出图）。';
        }
        const count = this.root.querySelector('#cps-editor-count');
        if (count) {
            count.textContent = `编辑区 ${this.editorTags.length} 项${scratch.length ? ` · 暂存 ${scratch.length} 项` : ''}`;
        }
        const token = this.root.querySelector('#cps-token-count');
        if (token) {
            const estimate = estimateTokens(promptText);
            token.textContent = `≈ ${estimate} tokens`;
            token.title = '估算值：按最终发往 ComfyUI 的正面提示词近似，不等同某个具体 CLIP tokenizer 的精确计数。';
        }
        this.renderScratchZone?.();
        if (glossary) this.renderGlossary();
    }

    buildMossSlotGlossaryItems() {
        const slots = this.directorSlots || {};
        const items = [];
        const seen = new Set();
        const slotLabel = (slot) => (slot === 'character' ? '角色' : slot === 'outfit' ? '服装' : '剧情');
        const pushItem = (item) => {
            if (!item.key || seen.has(item.key)) return;
            seen.add(item.key);
            items.push(item);
        };
        const lookup = this.tagLookup;
        for (const slot of ['character', 'outfit', 'scene']) {
            const text = String(slots[slot] || '').trim();
            if (!text) continue;
            for (const raw of text.split(/[,，;；\n]+/)) {
                const phrase = raw.trim().replace(/^(?:wearing|dressed in|clad in)\s+/i, '').replace(/^[,.\s]+|[,.\s]+$/g, '').trim();
                if (!phrase) continue;
                const key = normalizeTagKey(phrase);
                if (!key) continue;
                const entry = lookup?.get?.(key);
                if (entry) {
                    const zh = entry.zh ? String(entry.zh) : '';
                    pushItem({
                        index: null, key, slot, phrase, text: phrase, en: entry.en || phrase, zh,
                        translated: Boolean(zh), disabled: false, isLora: false, weight: 1, weightLabel: '',
                        display: zh || phrase,
                        title: zh ? `${zh} · ${entry.en || phrase} · 点击从${slotLabel(slot)}槽移除` : `标签库未收录：${phrase}`,
                    });
                    continue;
                }
                // Natural-language MOSS phrases rarely equal a raw tag: scan word n-grams
                // (longest first, non-overlapping) so every library term still gets a Chinese chip.
                const words = phrase.replace(/[^A-Za-z0-9\-' ]+/g, ' ').split(/\s+/).filter(Boolean);
                const matched = [];
                let i = 0;
                while (i < words.length) {
                    let hit = null;
                    for (let len = Math.min(5, words.length - i); len >= 2; len -= 1) {
                        const gram = words.slice(i, i + len).join(' ');
                        const gEntry = lookup?.get?.(normalizeTagKey(gram));
                        if (gEntry && gEntry.zh) {
                            hit = { entry: gEntry, len };
                            break;
                        }
                    }
                    if (hit) {
                        matched.push(hit.entry);
                        i += hit.len;
                    } else {
                        i += 1;
                    }
                }
                if (!matched.length) {
                    for (const word of words) {
                        if (word.length < 3) continue;
                        const wEntry = lookup?.get?.(normalizeTagKey(word));
                        if (wEntry && wEntry.zh) matched.push(wEntry);
                    }
                }
                if (matched.length) {
                    for (const mEntry of matched) {
                        const en = String(mEntry.en || '').trim();
                        if (!en) continue;
                        pushItem({
                            index: null, key: normalizeTagKey(en), slot, phrase: en, text: en, en, zh: String(mEntry.zh),
                            translated: true, disabled: false, isLora: false, weight: 1, weightLabel: '',
                            display: String(mEntry.zh),
                            title: `${mEntry.zh} · ${en}（来自${slotLabel(slot)}槽短语，点击从槽内移除）`,
                        });
                    }
                    continue;
                }
                pushItem({
                    index: null, key, slot, phrase, text: phrase, en: phrase, zh: '',
                    translated: false, disabled: false, isLora: false, weight: 1, weightLabel: '',
                    display: truncateText(phrase, 26),
                    title: `标签库未收录：${phrase}`,
                });
            }
        }
        return items;
    }

    renderGlossary() {
        if (!this.root) return;
        const list = this.root.querySelector('#cps-glossary-list');
        const summaryEl = this.root.querySelector('#cps-glossary-summary');
        if (!list) return;
        const isMoss = this.directorStyle?.() === 'moss';
        const mossSlotItems = isMoss ? this.buildMossSlotGlossaryItems() : [];
        const tagItems = buildGlossaryItems(this.editorTags, this.tagIndex, this.tagLookup);
        const useMossSlots = isMoss && mossSlotItems.length > 0;
        const items = useMossSlots ? mossSlotItems : tagItems;
        const summary = summarizeGlossary(items);
        const mobile = Boolean(this.isMobileViewport?.());
        if (summaryEl) {
            if (mobile) {
                const compact = items.length
                    ? `${summary.known} 已对照${summary.unknown ? ` / ${summary.unknown} 未收录` : ''}${summary.disabled ? ` / ${summary.disabled} 已禁用` : ''}`
                    : '空';
                summaryEl.textContent = `(${compact})`;
            } else {
                summaryEl.textContent = useMossSlots
                    ? (items.length ? `${summary.text} · 扫描三槽实时对照` : '三槽为空')
                    : summary.text;
            }
        }
        this.renderDirectorSmartFooter?.(summary);
        if (!items.length) {
            list.innerHTML = isMoss
                ? '<span class="cps-glossary-empty">三槽还没有内容；写入角色 / 服装 / 剧情后会在上方实时显示 MOSS 中英对照。</span>'
                : '<span class="cps-glossary-empty">编辑区还没有 Tag，写入后会在这里实时显示中文对照。</span>';
            this.renderDirectorBilingual?.();
            return;
        }
        const GLOSSARY_MOBILE_CAP = 12;
        const truncated = mobile && !this.glossaryChipsExpanded && items.length > GLOSSARY_MOBILE_CAP;
        const visibleItems = truncated ? items.slice(0, GLOSSARY_MOBILE_CAP) : items;
        const moreHtml = truncated
            ? `<button type="button" class="cps-glossary-chip cps-glossary-more" data-action="glossary-expand-chips">+${items.length - GLOSSARY_MOBILE_CAP} 更多</button>`
            : '';
        if (useMossSlots) {
            list.innerHTML = visibleItems.map((item) => {
                const classes = ['cps-glossary-chip', 'is-moss-slot'];
                if (!item.translated) classes.push('is-unknown');
                return `<button type="button" class="${classes.join(' ')}" data-action="glossary-slot-toggle" data-slot="${htmlValue(item.slot || '')}" data-phrase="${htmlValue(item.phrase || item.text || '')}" aria-pressed="true" title="${htmlValue(item.title || '')}">
                    <span class="cps-glossary-text">${htmlValue(item.display)}</span>
                </button>`;
            }).join('') + moreHtml;
            this.renderDirectorBilingual?.();
            return;
        }
        list.innerHTML = visibleItems.map((item) => {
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
        }).join('') + moreHtml;
        this.renderDirectorBilingual?.();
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
        this.syncDirectorSlotsFromText?.(value);
        this.renderAtHitBar?.();
        this.syncQuickEditorText();
        this.updateEditorMeta({ glossary: false });
        this.saveDraftDebounced(value);
        this.refreshCapsulesDebounced();
    }

    toggleEditorTag(tagRecord) {
        const key = normalizeTagKey(tagRecord.en);
        const indexes = this.editorTags
            .map((tag, index) => ({ tag, index }))
            .filter(({ tag }) => normalizeTagKey(tag.text) === key || normalizeTagKey(tag.text.replace(/^<lora:/, '')) === key);
        this.pushDirectorUndoSnapshot?.();
        if (indexes.length) {
            for (const { index } of indexes.reverse()) {
                this.editorTags.splice(index, 1);
            }
            this.syncEditorFromTags();
            this.syncDirectorSlotsFromText?.(this.editorText);
            if (this.effectiveEditorMode?.() === 'blocks') this.renderDirectorBlocks?.();
        } else {
            const clean = cleanTagText(tagRecord.en);
            if (!clean) return;
            if (this.effectiveEditorMode?.() === 'blocks') {
                let targetSlot = 'scene';
                if (this.uiState().smartSlotByCategory !== false) {
                    const cat = (this.categories || []).find((c) => c.id === tagRecord.categoryId);
                    const routed = classifyTagSlotByCategory(cat?.name || '');
                    if (routed === 'outfit') targetSlot = 'outfit';
                    else if (routed === 'character' && !this.directorSlots?.characterLocked) targetSlot = 'character';
                }
                this.directorSlots[targetSlot] = joinPromptFragments([this.directorSlots[targetSlot], clean]);
                this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
                return;
            }
            this.editorTags.push(createTag(clean, 1));
            this.syncEditorFromTags();
        }
    }

    addTagsToEditor(texts, { weight = 1 } = {}) {
        if (this.effectiveEditorMode?.() === 'blocks' && typeof this.addToScratch === 'function') {
            return this.addToScratch(texts, { silent: true });
        }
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
        const version = Number(this._libraryVersion) || 0;
        if (this._sortedTagsCache && this._sortedTagsCache.version === version) {
            return this._sortedTagsCache.tags;
        }
        const categoryOrder = new Map(this.categories.map((category, index) => [category.id, index]));
        const tags = [...this.tags].sort((a, b) => {
            const ca = categoryOrder.get(a.categoryId) ?? 999;
            const cb = categoryOrder.get(b.categoryId) ?? 999;
            if (ca !== cb) return ca - cb;
            const ea = String(a.en || '').toLowerCase();
            const eb = String(b.en || '').toLowerCase();
            return ea < eb ? -1 : ea > eb ? 1 : 0;
        });
        this._sortedTagsCache = { version, tags };
        return tags;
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

    renderLibrary({ force = false } = {}) {
        if (!this.root) return;
        const grid = this.root.querySelector('#cps-tag-grid');
        const version = Number(this._libraryVersion) || 0;
        const canReuseGrid = !force
            && this._renderedLibraryVersion === version
            && this._renderedLibraryQuery === this.libraryQuery
            && this._renderedLibraryCategory === this.categoryId
            && grid
            && grid.childElementCount > 0;
        if (canReuseGrid) {
            this.renderLibraryControls();
            return;
        }
        const filtered = this.filteredTags();
        const totalEl = this.root.querySelector('#cps-library-total');
        if (totalEl) {
            totalEl.textContent = this.isMobileViewport?.()
                ? `(${this.tags.length} 个 Tag)`
                : `${this.tags.length} 个 Tag · ${this.categories.length} 个分类`;
        }
        const countEl = this.root.querySelector('#cps-library-count');
        if (countEl) {
            const disabledText = this.libraryQuery ? `匹配 ${filtered.length} 个` : `${filtered.length} 个`;
            countEl.textContent = this.categoryId === 'all' ? disabledText : `${disabledText} · 当前分类`;
        }
        this.renderLibraryControls();
        this.renderCategoryNav();
        this.renderTagGrid(filtered);
        this._renderedLibraryVersion = version;
        this._renderedLibraryQuery = this.libraryQuery;
        this._renderedLibraryCategory = this.categoryId;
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
            const tag = this.tagByIdMap?.get(card.dataset.tagId) || this.tags.find((item) => item.id === card.dataset.tagId);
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
        this.tagByIdMap = new Map((this.tags || []).map((tag) => [String(tag.id), tag]));
        this._sortedTagsCache = null;
        this._libraryVersion = (Number(this._libraryVersion) || 0) + 1;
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
            this.tagsLoaded = true;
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
            if (typeof url === 'string' && url.startsWith('blob:')) {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    // ignore
                }
            }
        }
        this.previewUrls = [];
    }

    setPreviewResult(result) {
        this.revokePreviewUrls();
        this.previewResult = result;
        this._previewXRayDisabled = new Set();
        for (const image of result?.images || []) {
            if (image.blob) {
                try {
                    this.previewUrls.push(URL.createObjectURL(image.blob));
                } catch {
                    this.previewUrls.push(image.diskPath || '');
                }
            } else if (image.diskPath) {
                this.previewUrls.push(image.diskPath);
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
                ${Number.isInteger(Number(record.seed)) && Number(record.seed) >= 0 ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-seed-fav-btn" data-action="result-bookmark-seed" title="收藏当前种子到种子收藏夹"><i class="fa-solid fa-star"></i>收藏种子</button>` : ''}
                <span class="cps-pill">${htmlValue(record.gen?.width || '?')} × ${htmlValue(record.gen?.height || '?')}</span>
                <span class="cps-pill">${htmlValue(record.gen?.steps || '?')} 步 · CFG ${htmlValue(record.gen?.cfg || '?')}</span>
                <span class="cps-pill">${htmlValue(record.workflowName || '工作流')}</span>
                ${record.durationMs ? `<span class="cps-meta">耗时 ${htmlValue(formatDuration(record.durationMs))}</span>` : ''}
            </div>
            <div class="cps-result-layout">
                <div class="cps-result-images">
                    ${imageUrls.map((url, index) => `
                        <div class="cps-result-image" data-cps-img-action="1" data-preview-index="${index}" title="单击高清看图 · 长按/右键快捷修改">
                            <button type="button" class="cps-img-instant-del" data-cps-img-delete="1" title="极速删图（5秒内可撤销）" aria-label="删除此图"><i class="fa-solid fa-xmark"></i></button>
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
                    ${((Array.isArray(record.promptSegments) && record.promptSegments.length) || (Array.isArray(this.lastPromptSegments) && this.lastPromptSegments.length)) ? `
                    <details class="cps-xray-details" ${this._previewXRayOpen ? 'open' : ''}>
                        <summary>🔬 提示词来源透视（X 光高亮）</summary>
                        ${this.buildPromptXRayHtml(record.promptSegments?.length ? record.promptSegments : this.lastPromptSegments, { interactive: true, disabledIndices: Array.from(this._previewXRayDisabled || []) })}
                    </details>` : ''}
                    ${record.triggerHits?.length ? `<div class="cps-result-trigger"><b>触发器命中</b><span>${record.triggerHits.map((name) => `<span class="cps-pill">${htmlValue(name)}</span>`).join(' ')}</span></div>` : ''}
                    <div class="cps-result-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="result-send-chat"><i class="fa-solid fa-comment"></i>发送到当前聊天</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-set-char-cover"><i class="fa-solid fa-user-check"></i>设为人物封面</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-set-outfit-cover"><i class="fa-solid fa-shirt"></i>设为服装封面</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-view-prompt"><i class="fa-solid fa-code"></i>查看最终提示词</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-regenerate"><i class="fa-solid fa-rotate-right"></i>重新生成</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="result-download"><i class="fa-solid fa-download"></i>下载图片</button>
                    </div>
                    ${record.warnings?.length ? `<div class="cps-inline-warning">${record.warnings.map((warning) => `<span>${htmlValue(warning)}</span>`).join('')}</div>` : ''}
                </div>
            </div>`;
        const xrayDetails = body.querySelector('.cps-xray-details');
        if (xrayDetails) {
            xrayDetails.addEventListener('toggle', () => {
                this._previewXRayOpen = xrayDetails.open;
            });
            xrayDetails.addEventListener('click', (ev) => {
                const chip = ev.target.closest('[data-xray-toggle]');
                if (chip) {
                    const idx = Number(chip.dataset.xrayToggle);
                    if (!this._previewXRayDisabled) this._previewXRayDisabled = new Set();
                    if (this._previewXRayDisabled.has(idx)) this._previewXRayDisabled.delete(idx);
                    else this._previewXRayDisabled.add(idx);
                    this._previewXRayOpen = true;
                    this.renderPreview();
                    return;
                }
                const regenBtn = ev.target.closest('[data-xray-regen]');
                if (regenBtn) {
                    const segs = record.promptSegments?.length ? record.promptSegments : (this.lastPromptSegments || []);
                    const disabled = this._previewXRayDisabled || new Set();
                    const activeText = segs
                        .filter((s, i) => s && String(s.text || '').trim() && !disabled.has(i))
                        .map((s) => String(s.text || '').trim())
                        .join(', ');
                    if (!activeText) {
                        toast('请至少保留 1 个提示词片段后再重绘。', 'warning');
                        return;
                    }
                    this.generate({
                        overridePositive: activeText,
                        overrideSeed: Number.isInteger(Number(record.seed)) && Number(record.seed) >= 0 ? Number(record.seed) : undefined,
                        skipFixedPrompts: true,
                        characterIds: record.characterIds,
                    });
                }
            });
        }
        const fallbackRes = this.previewResult;
        bindUnifiedImageGestures(body, {
            selector: '.cps-result-image',
            onTap: (imgWrap) => {
                const liveRes = this.previewResult || fallbackRes;
                const liveRec = liveRes?.record || record;
                const liveImages = (liveRes?.images || images).filter(Boolean);
                const idx = Number(imgWrap.dataset.previewIndex) || 0;
                this.openUnifiedLightbox({
                    items: liveImages.map((img, i) => ({
                        historyId: liveRec.id,
                        record: liveRec,
                        blob: img?.blob || img?.thumbBlob,
                        diskPath: img?.diskPath || '',
                        promptSegments: liveRec.promptSegments || this.lastPromptSegments || [],
                        caption: `${liveRec.workflowName || '出图'} · seed ${liveRec.seed} (${i + 1}/${liveImages.length})`,
                    })),
                    index: idx,
                    onChanged: () => this.afterHistoryMutated?.(),
                });
            },
            onLongPress: () => {
                const liveRes = this.previewResult || fallbackRes;
                const liveRec = liveRes?.record || record;
                this.openQuickImageEditDrawer({
                    historyId: liveRec.id,
                    record: liveRec,
                    onChanged: () => this.afterHistoryMutated?.(),
                });
            },
            onDelete: (cardEl, _ev, delBtn) => {
                const liveRes = this.previewResult || fallbackRes;
                const liveRec = liveRes?.record || record;
                const hid = delBtn?.dataset?.historyId || cardEl?.dataset?.historyId || liveRec.id;
                this.instantDeleteImageFlow({
                    historyId: hid || liveRec.id,
                    record: liveRec,
                    onChanged: () => {
                        this.previewResult = null;
                        this.revokePreviewUrls();
                        this.renderPreview();
                    },
                });
            },
        });
    }

    updateProgressUI() {
        if (!this.root) return;
        const live = this.root.querySelector('#cps-live-progress');
        const status = this.root.querySelector('#cps-generation-status');
        const detail = this.root.querySelector('#cps-queue-detail');
        const stats = this.queue?.stats?.() || { active: 0, pending: 0, concurrency: 2 };
        const progress = this.liveProgress || { stage: '', percent: 0, active: false, error: false };
        const generating = Boolean(stats.active || stats.pending || progress.active);
        this.root.classList.toggle('is-generating', generating);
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

    /* Settings tab render & Global AI / secondary API live in ./ui/settings.js */

    /* ------------------------------------------------------------------ */
    /* Event plumbing                                                      */
    /* ------------------------------------------------------------------ */

    handleDocumentKeyDown(event) {
        if (!this.isOpen) return;
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            if (document.querySelector('.cps-dialog-overlay, .cps-modal-overlay')) return;
            const activeTab = this.uiState().activeTab;
            if (activeTab === 'workbench' || activeTab === 'wardrobe') {
                event.preventDefault();
                this.generate().catch((error) => this.reportError(error, '生成失败'));
            }
            return;
        }
        if (event.key !== 'Escape') return;
        if (document.querySelector('.cps-dialog-overlay, .cps-modal-overlay')) return;
        event.preventDefault();
        this.requestClose().catch((error) => this.reportError(error, '关闭失败'));
    }

    onRootKeyDown(event) {
        const target = event.target;
        if (this.handleAutocompleteKeyDown(event)) return;
        if ((event.ctrlKey || event.metaKey) && !event.altKey) {
            const k = String(event.key || '').toLowerCase();
            const isTypingField = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
            if (k === 'z' && !isTypingField) {
                event.preventDefault();
                if (event.shiftKey) this.directorRedo?.();
                else this.directorUndo?.();
                return;
            }
            if (k === 'y' && !isTypingField) {
                event.preventDefault();
                this.directorRedo?.();
                return;
            }
        }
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
        if ((event.key === 'Enter' || event.key === ' ') && target.closest?.('.cps-settings-section-head') && target === target.closest('.cps-settings-section-head')) {
            event.preventDefault();
            const head = target.closest('.cps-settings-section-head');
            this.executeAction('toggle-settings-section', head, event);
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
        const targetEl = event.target instanceof Element ? event.target : event.target?.parentElement;
        if (!targetEl) return;
        if (targetEl.closest?.('.cps-sheet-wrap')) return;
        const isPopoverTrigger = Boolean(targetEl.closest?.(
            '.cps-dir-popover, .cps-sheet-wrap, [data-action^="director-"], [data-action="toggle-at-replace"], [data-action="open-at-keywords"], [data-action="at-hit-popover"], [data-action="library-mobile-menu"], [data-action="story-prompt-open"], [data-action="open-full-combos"], [data-action="quick-seed-toggle"]'
        ));
        if (this.directorPopoverEl && !isPopoverTrigger) {
            this.closeDirectorPopover();
        }
        if (this.aiModelMenuOpen && !targetEl.closest?.('.cps-ai-combo')) {
            this.aiModelMenuOpen = false;
            this.updateAiModelMenu();
        }
        if (targetEl.id === 'cps-translation-model') {
            this.aiModelMenuOpen = true;
            this.aiModelQuery = '';
            this.updateAiModelMenu();
            return;
        }
        if (targetEl.closest?.('[data-batch-tag], .cps-batch-check')) return;
        const promptPreviewHit = targetEl.closest?.('.cps-outfit-card .cps-outfit-prompt');
        if (promptPreviewHit) {
            const card = promptPreviewHit.closest('.cps-outfit-card');
            if (card?.dataset.outfitId) {
                event.preventDefault();
                this.toggleOutfitPromptPreview(card.dataset.outfitId);
                return;
            }
        }
        const actionEl = targetEl.closest?.('[data-action]');
        if (!actionEl) return;
        const innerHeadBtn = targetEl.closest?.('.cps-settings-section-head button');
        if (innerHeadBtn && innerHeadBtn !== actionEl && !innerHeadBtn.hasAttribute('data-action')) return;
        if (actionEl.tagName === 'INPUT' || actionEl.tagName === 'SELECT' || actionEl.tagName === 'TEXTAREA') return;
        const action = actionEl.dataset.action;
        if (!action) return;
        event.preventDefault();
        if (isPopoverTrigger || actionEl.closest?.('.cps-dir-slot-head')) {
            event.stopPropagation();
        }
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
        if (target.matches?.('[data-cps-at-textarea="1"]')) {
            this.scheduleAutocomplete(target, 60);
        }
        if (target.id === 'cps-slot-character' || target.id === 'cps-slot-outfit' || target.id === 'cps-slot-scene') {
            const slot = target.id.replace('cps-slot-', '');
            this.onDirectorSlotInput?.(slot, target.value);
            this.scheduleAutocomplete(target);
            return;
        }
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
            this.presetSearchDebounced();
            return;
        }
        if (target.id === 'cps-library-search') {
            this.libraryQuery = target.value;
            this.librarySearchDebounced();
            return;
        }
        if (target.id === 'cps-character-search') {
            this.characterQuery = target.value;
            this.characterSearchDebounced();
            return;
        }
        if (target.id === 'cps-outfit-search') {
            this.outfitQuery = target.value;
            this.outfitSearchDebounced();
            return;
        }
        if (target.id === 'cps-library-outfit-search') {
            this.libraryOutfitQuery = target.value;
            this.libraryOutfitSearchDebounced();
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
        if (target.matches?.('[data-ci-bind]')) {
            if (target.type === 'checkbox' || target.tagName === 'SELECT') return;
            const key = target.dataset.ciBind;
            if (key) saveChatIllustrationSettings({ [key]: target.value });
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
        if (target.matches?.('[data-select-action="character-gender-select"]')) {
            setUiState({ characterGenderFilter: target.value || 'all' });
            this.renderWardrobe();
            return;
        }
        if (target.matches?.('[data-select-action="character-style-select"]')) {
            setUiState({ characterStyleFilter: target.value || 'all' });
            this.renderWardrobe();
            return;
        }
        if (target.matches?.('[data-select-action="character-race-select"]')) {
            setUiState({ characterRaceFilter: target.value || 'all' });
            this.renderWardrobe();
            return;
        }
        if (target.matches?.('[data-select-action="character-world-select"]')) {
            setUiState({ characterWorldFilter: target.value || 'all' });
            this.renderWardrobe();
            return;
        }
        if (target.matches?.('[data-char-action="hide-nonhuman"]')) {
            setUiState({ characterHideNonhuman: Boolean(target.checked) });
            this.renderWardrobe();
            return;
        }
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
        if (target.matches?.('[data-ai-route-mode]')) {
            saveAiRoutingSettings({ mode: target.value });
            this.renderSettings({ preserveScroll: true });
            this.updateAiRouteBadges();
            return;
        }
        if (target.matches?.('[data-ai-route-retries]')) {
            saveAiRoutingSettings({ maxRetries: Number(target.value) });
            return;
        }
        if (target.matches?.('[data-ai-route-target]')) {
            const key = target.dataset.aiRouteTarget;
            const routing = getAiRoutingSettings();
            const current = routing.features?.[key] || {};
            saveAiRoutingSettings({ features: { [key]: { ...current, target: target.value } } });
            this.updateAiRouteBadges();
            return;
        }
        if (target.matches?.('[data-ai-route-retry]')) {
            const key = target.dataset.aiRouteRetry;
            const routing = getAiRoutingSettings();
            const current = routing.features?.[key] || {};
            saveAiRoutingSettings({ features: { [key]: { ...current, retry: Boolean(target.checked) } } });
            return;
        }
        if (target.matches?.('[data-ci-bind]')) {
            const key = target.dataset.ciBind;
            if (key) {
                const val = target.type === 'checkbox' ? Boolean(target.checked) : target.value;
                saveChatIllustrationSettings({ [key]: val });
                this.updateChatIllustHeaderToggle?.();
                if (key === 'countMode') {
                    this.renderSettings({ preserveScroll: true });
                } else if (key === 'enabled') {
                    if (val) this.remountAllChatIllustrations?.();
                    this.renderSettings({ preserveScroll: true });
                }
            }
            return;
        }
        if (target.matches?.('[data-dbsync-bind]')) {
            const key = target.dataset.dbsyncBind;
            if (key) {
                const val = target.type === 'checkbox' ? Boolean(target.checked) : target.value;
                this.saveDbSyncField?.(key, val);
            }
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
            this.renderLibrary({ force: true });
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
            return;
        }
        if (action === 'quick-profile-select') {
            const switched = await this.switchProfile(select.value);
            this.renderQuickParamsBar();
            if (switched) toast(`已切换配置档案「${this.currentProfile()?.name || ''}」。`, 'info');
            return;
        }
        if (action === 'quick-size-select') {
            const size = getSizePresets().find((item) => item.id === select.value);
            const profile = this.currentProfile();
            if (!profile || !size) return;
            profile.gen.width = Number(size.width) || 832;
            profile.gen.height = Number(size.height) || 1216;
            profile.gen.sizePresetId = size.id;
            saveSettingsSoon();
            this.renderQuickParamsBar();
            toast(`已切换画幅为 ${profile.gen.width}×${profile.gen.height}。`, 'info');
        }
    }

    async handleAction(action, el, event) {
        if ((action.startsWith('director-') || action === 'toggle-at-replace' || action === 'open-at-keywords' || action === 'at-hit-popover') && await this.handleDirectorAction?.(action, el, event)) return;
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
            case 'open-full-combos': {
                this.saveUi({ sidebarPresetTab: 'full' });
                if (this.isMobileViewport()) {
                    this.mobileSidebarOpen = true;
                    this.applyShellState();
                } else if (this.uiState().sidebarCollapsed) {
                    this.saveUi({ sidebarCollapsed: false });
                }
                this.renderSidebar();
                return;
            }
            case 'library-mobile-menu': {
                this.openLibraryMobileMenu(el);
                return;
            }
            case 'wardrobe-chars-more': {
                const html = `
                    <div class="cps-lib-manage-sheet">
                        <div class="cps-lib-manage-grid">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="dbsync-run-now"><i class="fa-solid fa-database" aria-hidden="true"></i>同步数据库</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="wardrobe-all-export"><i class="fa-solid fa-file-export" aria-hidden="true"></i>导出全部预设</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="wardrobe-all-import"><i class="fa-solid fa-file-import" aria-hidden="true"></i>导入全部预设</button>
                        </div>
                    </div>`;
                const pop = this.openDirectorPopover?.('wardrobe-chars-more', el, html);
                if (pop) {
                    pop.addEventListener('click', (ev) => {
                        const btn = ev.target.closest?.('[data-action]');
                        if (!btn) return;
                        ev.preventDefault();
                        this.closeDirectorPopover?.();
                        this.executeAction(btn.dataset.action, btn, ev);
                    });
                }
                return;
            }
            case 'toggle-sidebar': {
                if (this.uiState().activeTab !== 'workbench') return;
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
                const sectionEl = el.closest('.cps-settings-section');
                const nextCollapsed = sectionEl ? !sectionEl.classList.contains('is-collapsed') : !this.collapsedSections.has(section);
                if (nextCollapsed) this.collapsedSections.add(section);
                else this.collapsedSections.delete(section);
                sectionEl?.classList.toggle('is-collapsed', nextCollapsed);
                const icon = el.querySelector('i') || el.closest('.cps-settings-section')?.querySelector('.cps-section-chevron i');
                if (icon) icon.className = `fa-solid fa-chevron-${nextCollapsed ? 'down' : 'up'}`;
                const headEl = sectionEl?.querySelector('.cps-settings-section-head');
                if (headEl) headEl.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
                if (el.getAttribute && el.getAttribute('role') === 'button') el.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
                const prevMap = (this.uiState().collapsedSections && typeof this.uiState().collapsedSections === 'object')
                    ? this.uiState().collapsedSections
                    : {};
                const patch = { collapsedSections: { ...prevMap, [section]: nextCollapsed } };
                if (section === 'global-services') patch.globalServiceCollapsed = nextCollapsed;
                setUiState(patch, { deferSave: true });
                return;
            }
            case 'editor-mode': {
                const nextMode = ['blocks', 'text', 'capsule'].includes(el.dataset.mode) ? el.dataset.mode : 'blocks';
                if (nextMode === 'blocks') {
                    const composed = String(this.composeCurrentSlots?.() || '').trim();
                    const current = String(this.editorText || '').trim();
                    if (this.editorTags.length && composed !== current) {
                        // Unassigned tags from capsule/text/random inspiration go to the scratch pool
                        // instead of silently diverging from the three director slots.
                        this.addToScratch?.(this.editorTags.filter((tag) => tag.weight > 0).map((tag) => tag.text), { silent: true });
                        this.editorTags = [];
                        this.editorText = '';
                    }
                    this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
                }
                this.saveUi({ editorMode: nextMode, editorModeUserPicked: true });
                this.applyEditorMode();
                if (nextMode === 'blocks') this.renderDirectorBlocks?.();
                this.updateEditorMeta?.();
                return;
            }
            case 'clear-disabled': {
                this.pushDirectorUndoSnapshot?.();
                const before = this.editorTags.length;
                this.editorTags = this.editorTags.filter((tag) => tag.weight > 0);
                const removed = before - this.editorTags.length;
                this.syncEditorFromTags();
                toast(removed ? `已清空 ${removed} 个禁用标签。` : '没有禁用标签需要清空。', removed ? 'success' : 'info');
                return;
            }
            case 'clear-all': {
                const hasSlotsMeta = Boolean(
                    this.directorSlots?.actors?.length
                    || this.directorSlots?.characterNames?.length
                    || this.directorSlots?.outfitNames?.length
                    || this.directorSlots?.activeTweaks?.length
                    || this.pendingClassifyCharacterIds?.length
                );
                if (!this.editorTags.length && !this.editorText.trim() && !hasSlotsMeta) {
                    toast('编辑区已经是空的。', 'info');
                    return;
                }
                this.pushDirectorUndoSnapshot?.();
                if (!this.directorSlots.characterLocked) {
                    this.directorSlots.character = '';
                    this.directorSlots.characterNames = [];
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                    this.autoClassifyCharacterIds = new Set();
                    this.manualClassifyCharacterIds = new Set();
                    this.pendingClassifyCharacterIds = [];
                }
                this.directorSlots.outfit = '';
                this.directorSlots.outfitNames = [];
                this.directorSlots.scene = '';
                this.directorSlots.activeTweaks = [];
                this.saveScratchTags?.([]);
                if (this.directorSlots.characterLocked && this.directorSlots.character) {
                    this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
                    this.renderDirectorClassifyBar?.();
                    this.renderQuickClassify?.();
                    this.renderQuickWorkbench?.();
                    toast('已清空服装与剧情槽（角色槽已锁定，可撤销）。', 'success');
                } else {
                    this.setEditorText('', { skipUndo: true, skipSlotSync: true });
                    this.renderDirectorBlocks?.();
                    this.renderDirectorClassifyBar?.();
                    this.renderQuickClassify?.();
                    this.renderAtHitBar?.();
                    this.renderQuickWorkbench?.();
                    toast('编辑区已清空（可点击撤销或 Ctrl+Z 恢复）。', 'success');
                }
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
                const nextCollapsed = !this.uiState().glossaryCollapsed;
                this.saveUi({ glossaryCollapsed: nextCollapsed });
                if (nextCollapsed) this.glossaryChipsExpanded = false;
                return;
            }
            case 'glossary-expand-chips': {
                this.glossaryChipsExpanded = true;
                this.renderGlossary();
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
            case 'glossary-slot-toggle': {
                const slot = el.dataset.slot;
                const phrase = String(el.dataset.phrase || '').trim();
                if (!['character', 'outfit', 'scene'].includes(slot) || !phrase) return;
                if ((slot === 'character' && this.directorSlots.characterLocked)
                    || (slot === 'outfit' && this.directorSlots.outfitLocked)
                    || (slot === 'scene' && this.directorSlots.sceneLocked)) {
                    toast('该槽位已锁定，请先解锁再禁用短语。', 'warning');
                    return;
                }
                const key = normalizeTagKey(phrase);
                const currentText = String(this.directorSlots[slot] || '');
                const parts = currentText.split(/[,，;；\n]+/);
                const kept = parts.filter((part) => normalizeTagKey(part.replace(/^(?:wearing|dressed in|clad in)\s+/i, '').trim()) !== key);
                if (kept.length !== parts.length) {
                    this.pushDirectorUndoSnapshot?.();
                    this.directorSlots[slot] = kept.map((p) => p.trim()).filter(Boolean).join(', ');
                } else {
                    // Sub-phrase chip (word n-gram match inside a natural-language phrase):
                    // remove just that term and tidy leftover connectors / punctuation.
                    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const re = new RegExp(`\\s*(?:\\b(?:and|with)\\b)?\\s*${escaped}\\s*`, 'i');
                    if (!re.test(currentText)) return;
                    this.pushDirectorUndoSnapshot?.();
                    let next = currentText.replace(re, ' ');
                    next = next
                        .replace(/\b(wearing|dressed in|clad in)\s+(?=(?:and|with)\b|,|;|$)/gi, '')
                        .replace(/\b(?:a|an|the)\s+(?=(?:and|with)\b)/gi, '')
                        .replace(/\s+(?:and|with)\b\s*(?=,|;|$)/gi, '')
                        .replace(/\s+([,.;])/g, '$1')
                        .replace(/([,;])\s*(?=[,;])/g, '')
                        .replace(/\s{2,}/g, ' ')
                        .replace(/^[\s,;.]+|[\s,;.]+$/g, '')
                        .trim();
                    this.directorSlots[slot] = next;
                }
                this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
                this.updateEditorMeta?.();
                toast(`已从${slot === 'character' ? '角色' : slot === 'outfit' ? '服装' : '剧情'}槽禁用并移除：${truncateText(phrase, 24)}（可撤销）`, 'info');
                return;
            }
            case 'sidebar-preset-tab': {
                const tab = el.dataset.tab === 'full' ? 'full' : 'text';
                this.saveUi({ sidebarPresetTab: tab });
                this.renderSidebar();
                return;
            }
            case 'wardrobe-toggle-chars': {
                setUiState({ wardrobeCharsCollapsed: !this.uiState().wardrobeCharsCollapsed });
                this.renderWardrobe();
                return;
            }
            case 'wardrobe-toggle-assets': {
                setUiState({ wardrobeAssetsCollapsed: !this.uiState().wardrobeAssetsCollapsed });
                this.renderWardrobe();
                return;
            }
            case 'wardrobe-tab': {
                const raw = el.dataset.tab;
                const tab = ['outfits', 'poses', 'scenes', 'fullCombos'].includes(raw) ? raw : 'outfits';
                setUiState({ wardrobeAssetTab: tab, wardrobeTab: tab, wardrobeAssetsCollapsed: false });
                this.renderWardrobe();
                return;
            }
            case 'outfit-source-tab': {
                const raw = el.dataset.tab;
                const tab = ['closet', 'library', 'combos'].includes(raw) ? raw : 'closet';
                setUiState({ outfitSourceTab: tab });
                this.renderWardrobe();
                return;
            }
            case 'character-select-toggle': {
                const id = el.dataset.id || '';
                if (!id) return;
                if (!this.selectedCharacterIds) this.selectedCharacterIds = new Set();
                if (this.selectedCharacterIds.has(id)) this.selectedCharacterIds.delete(id);
                else this.selectedCharacterIds.add(id);
                if (typeof this.updateWardrobeSelectionUI === 'function') {
                    this.updateWardrobeSelectionUI('character', id);
                } else {
                    this.renderWardrobe();
                    this.renderQuickWorkbench?.();
                }
                return;
            }
            case 'character-select-clear':
                this.selectedCharacterIds?.clear?.();
                this.renderWardrobe();
                this.renderQuickWorkbench?.();
                return;
            case 'character-card-write':
                return this.characterWriteToSlotFlow([el.dataset.id || ''], el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'character-batch-write':
                return this.characterWriteToSlotFlow(Array.from(this.selectedCharacterIds || []), el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'character-batch-delete':
                return this.characterBatchDeleteFlow();
            case 'wardrobe-bundle-write':
                return this.wardrobeBundleWriteFlow(el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'wardrobe-bundle-clear':
                return this.clearAllWardrobeSelections();
            case 'assets-selection-clear': {
                this.mixOutfitIds?.clear?.();
                for (const k of ['outfitCombo', 'pose', 'scene', 'fullCombo']) {
                    this.presetSelectedSet(k).clear();
                }
                this.renderWardrobe();
                this.renderQuickWorkbench?.();
                return;
            }
            case 'preset-select-toggle': {
                const kind = el.dataset.kind || '';
                const id = el.dataset.id || '';
                if (!kind || !id) return;
                const set = this.presetSelectedSet(kind);
                if (set.has(id)) set.delete(id);
                else set.add(id);
                if (typeof this.updateWardrobeSelectionUI === 'function') {
                    this.updateWardrobeSelectionUI(kind, id);
                } else {
                    this.renderWardrobe();
                    this.renderQuickWorkbench?.();
                }
                return;
            }
            case 'preset-select-clear': {
                const kind = el.dataset.kind || '';
                if (kind) this.presetSelectedSet(kind).clear();
                this.renderWardrobe();
                this.renderQuickWorkbench?.();
                return;
            }
            case 'preset-prompt-preview': {
                const kind = el.dataset.kind || '';
                const id = el.dataset.id || '';
                if (!kind || !id) return;
                if (!this.expandedPresetPreviewKeys) this.expandedPresetPreviewKeys = new Set();
                const key = `${kind}:${id}`;
                if (this.expandedPresetPreviewKeys.has(key)) this.expandedPresetPreviewKeys.delete(key);
                else this.expandedPresetPreviewKeys.add(key);
                this.renderWardrobe();
                return;
            }
            case 'preset-prompt-copy': {
                const text = this.presetPromptTextByKind(el.dataset.kind || '', el.dataset.id || '', { raw: true });
                if (!text) {
                    toast('没有可复制的提示词。', 'info');
                    return;
                }
                await copyText(text);
                toast('已复制预设提示词。', 'success');
                return;
            }
            case 'preset-batch-write':
                return this.presetBatchWriteFlow(el.dataset.kind || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'preset-batch-delete':
                return this.presetBatchDeleteFlow(el.dataset.kind || '');
            case 'preset-batch-recat': {
                const kind = el.dataset.kind || '';
                const select = el.closest('.cps-batch-recat-group')?.querySelector('.cps-batch-cat-select');
                if (select?.value) return this.presetBatchRecatFlow(kind, select.value);
                return;
            }
            case 'pose-smart-classify':
                return this.smartClassifyPresetsFlow('pose');
            case 'scene-smart-classify':
                return this.smartClassifyPresetsFlow('scene');
            case 'outfit-combo-new':
                this.openOutfitComboDialog('');
                return;
            case 'outfit-combo-edit':
                this.openOutfitComboDialog(el.dataset.id || '');
                return;
            case 'outfit-combo-write':
                return this.outfitComboWriteFlow(el.dataset.id || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'outfit-combo-delete':
                return this.deleteOutfitComboFlow(el.dataset.id || '');
            case 'outfit-combo-clear-all':
                return this.clearPresetBucketFlow('outfitCombo');
            case 'outfit-combo-cat-filter':
                this.outfitComboCatFilter = el.dataset.value || 'all';
                this.presetPages.outfitCombos = 1;
                this.renderWardrobe();
                return;
            case 'outfit-combo-smart-classify':
                return this.smartClassifyOutfitCombosFlow();
            case 'outfit-smart-classify':
                return this.smartClassifyOutfitsFlow();
            case 'pose-preset-new':
                this.openPosePresetDialog('');
                return;
            case 'pose-preset-edit':
                this.openPosePresetDialog(el.dataset.id || '');
                return;
            case 'pose-preset-write':
                return this.posePresetWriteFlow(el.dataset.id || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'pose-preset-delete':
                return this.deletePosePresetFlow(el.dataset.id || '');
            case 'pose-preset-clear-all':
                return this.clearPresetBucketFlow('pose');
            case 'pose-cat-filter':
                this.poseCategoryFilter = el.dataset.value || 'all';
                this.presetPages.poses = 1;
                this.renderWardrobe();
                return;
            case 'pose-actor-scope-filter':
                this.poseActorScopeFilter = ['all', 'solo', 'duo', 'multi'].includes(el.dataset.value) ? el.dataset.value : 'all';
                this.presetPages.poses = 1;
                this.renderWardrobe();
                return;
            case 'full-combo-cat-filter':
                this.fullComboCatFilter = el.dataset.value || 'all';
                this.presetPages.fullCombos = 1;
                this.renderWardrobe();
                return;
            case 'full-combo-scope-filter':
                this.fullComboScopeFilter = ['all', 'solo', 'duo', 'multi'].includes(el.dataset.value) ? el.dataset.value : 'all';
                this.presetPages.fullCombos = 1;
                this.renderWardrobe();
                return;
            case 'vlm-image-builder':
                return this.openVlmImageBuilderModal?.();
            case 'free-comfy-vram':
                return this.handleManualFreeVram?.();
            case 'scene-preset-new':
                this.openScenePresetDialog('');
                return;
            case 'scene-preset-edit':
                this.openScenePresetDialog(el.dataset.id || '');
                return;
            case 'scene-preset-write':
                return this.scenePresetWriteFlow(el.dataset.id || '', el.dataset.mode === 'replace' ? 'replace' : 'append');
            case 'scene-preset-delete':
                return this.deleteScenePresetFlow(el.dataset.id || '');
            case 'scene-preset-clear-all':
                return this.clearPresetBucketFlow('scene');
            case 'scene-cat-filter':
                this.sceneCategoryFilter = el.dataset.value || 'all';
                this.presetPages.scenes = 1;
                this.renderWardrobe();
                return;
            case 'full-combo-clear-all':
                return this.clearPresetBucketFlow('fullCombo');
            case 'full-combo-new':
                this.openFullComboDialog('');
                return;
            case 'full-combo-edit':
                this.openFullComboDialog(el.dataset.id || '');
                return;
            case 'preset-page': {
                const bucket = el.dataset.bucket || '';
                const nextPage = Math.max(1, Number(el.dataset.page) || 1);
                if (bucket && this.presetPages && Object.prototype.hasOwnProperty.call(this.presetPages, bucket)) {
                    this.presetPages[bucket] = nextPage;
                    this.renderWardrobe();
                }
                return;
            }
            case 'module-export':
                this.openModuleExportDialog?.(el.dataset.module || '');
                return;
            case 'module-import':
                return this.openModuleImportDialog?.(el.dataset.module || '');
            case 'wardrobe-all-export':
                this.openWardrobeAllExportDialog?.();
                return;
            case 'wardrobe-all-import':
                return this.openWardrobeAllImportDialog?.();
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
            case 'character-race-filter': {
                setUiState({ characterRaceFilter: el.dataset.value || 'all' });
                this.renderWardrobe();
                return;
            }
            case 'character-world-filter': {
                setUiState({ characterWorldFilter: el.dataset.value || 'all' });
                this.renderWardrobe();
                return;
            }
            case 'character-smart-classify':
                return this.smartClassifyCharacterRacesFlow?.();
            case 'character-view-filter': {
                const view = String(el.dataset.view || 'all');
                if (view === 'current') {
                    setUiState({ characterCardScope: 'current', characterSourceFilter: 'all' });
                } else if (view === 'tag') {
                    setUiState({ characterCardScope: 'all', characterSourceFilter: 'tag' });
                } else if (view === 'story_wb') {
                    setUiState({ characterCardScope: 'all', characterSourceFilter: 'story_wb' });
                } else {
                    setUiState({ characterCardScope: 'all', characterSourceFilter: 'all' });
                }
                this.renderWardrobe();
                return;
            }
            case 'character-source-filter': {
                const raw = String(el.dataset.value || 'all');
                const valid = ['all', 'current', 'tag', 'story_wb'].includes(raw) ? raw : 'all';
                setUiState({ characterSourceFilter: valid });
                this.renderWardrobe();
                return;
            }
            case 'character-bind-current': {
                const id = el.dataset.id || '';
                const info = this.activeStCard || getActiveStCardInfo();
                if (!info.cardKey) {
                    toast('请先在酒馆里打开一张角色卡。', 'info');
                    return;
                }
                const target = (this.characters || []).find((c) => c.id === id);
                if (!target) return;
                const updated = normalizeCharacter({
                    ...target,
                    boundCardKey: info.cardKey,
                    boundCardName: info.cardName || '',
                    updatedAt: new Date().toISOString(),
                });
                await saveCharacters([updated]);
                await this.reloadWardrobeData();
                this.renderWardrobe();
                toast(`已将「${updated.name}」归入当前卡「${info.cardName || info.cardKey}」。`, 'success');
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
                this.outfitClosetLimit = 36;
                this.renderWardrobe();
                return;
            }
            case 'outfit-style-theme-filter': {
                const raw = String(el.dataset.styleTheme || 'all');
                setUiState({ activeOutfitStyleTheme: raw === 'all' || OUTFIT_STYLE_THEME_IDS.includes(raw) ? raw : 'all' });
                this.outfitClosetLimit = 36;
                this.renderWardrobe();
                return;
            }
            case 'outfit-closet-more': {
                this.outfitClosetLimit = Math.max(36, Number(this.outfitClosetLimit) || 36) + 36;
                if (this.root?.querySelector('#cps-outfit-closet-list')) this.renderOutfitClosetList();
                else this.renderWardrobe();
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
            case 'char-gallery-chat-scope':
                return this.setCharacterGalleryChatScope(el.dataset.value || 'current');
            case 'char-gallery-clear-current-chat':
                return this.clearCurrentChatGalleryFlow(el.dataset.id || '');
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
                if (typeof this.updateWardrobeSelectionUI === 'function') {
                    this.updateWardrobeSelectionUI('outfit', id);
                } else {
                    this.renderWardrobe();
                    this.renderQuickWorkbench?.();
                }
                return;
            }
            case 'outfit-mix-clear':
                this.mixOutfitIds.clear();
                this.mixPreviewCollapsed = false;
                this.mixPreviewForcedOpen = false;
                this.renderWardrobe();
                this.renderQuickWorkbench?.();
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
            case 'outfit-set-current':
                return this.setCharacterCurrentOutfitFlow?.(el.dataset.id || '', el.dataset.charId || '');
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
            case 'character-ref-upload':
                return this.characterRefUploadFlow?.(el.dataset.id || '');
            case 'character-ref-clear':
                return this.characterRefClearFlow?.(el.dataset.id || '');
            case 'character-profile-save':
                return this.characterProfileSaveFlow(el.dataset.id || '');
            case 'character-detail-fill-zh':
                return this.characterDetailFillZhFlow(el.dataset.id || '');
            case 'character-detail-translate-zh':
                return this.characterDetailTranslateZhFlow(el.dataset.id || '', el);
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
                if (!isTouchViewport()) row.querySelector('input')?.focus();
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
            case 'quick-clear': {
                this.pushDirectorUndoSnapshot?.();
                if (!this.directorSlots.characterLocked) {
                    this.directorSlots.character = '';
                    this.directorSlots.characterNames = [];
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                    this.autoClassifyCharacterIds = new Set();
                    this.manualClassifyCharacterIds = new Set();
                    this.pendingClassifyCharacterIds = [];
                }
                this.directorSlots.outfit = '';
                this.directorSlots.outfitNames = [];
                this.directorSlots.scene = '';
                this.directorSlots.activeTweaks = [];
                this.saveScratchTags?.([]);
                if (this.directorSlots.characterLocked && this.directorSlots.character) {
                    this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
                } else {
                    this.setEditorText('', { skipUndo: true, skipSlotSync: true });
                    this.renderDirectorBlocks?.();
                }
                this.renderDirectorClassifyBar?.();
                this.renderQuickClassify?.();
                this.renderAtHitBar?.();
                this.renderQuickWorkbench?.();
                toast('快捷工作台提示词已清空。', 'info');
                return;
            }
            case 'quick-open-main': {
                await this.switchTab('workbench');
                return;
            }
            case 'settings-jump': {
                const targetSection = String(el.dataset.jump || 'connection');
                this.jumpToSettingsSection?.(targetSection);
                return;
            }
            case 'settings-tab': {
                const raw = String(el.dataset.tab || 'services');
                this.switchSettingsSubTab?.(raw);
                return;
            }
            case 'quick-open-settings':
                this.switchTab('settings');
                this.jumpToSettingsSection?.('profile');
                return;
            case 'quick-generate':
            case 'quick-regenerate':
                return this.generate({ mode: 'quick' });
            case 'quick-abort':
                return this.abortGeneration();
            case 'quick-remove-character':
                this.removePendingClassifyCharacter(el.dataset.id || '');
                this.renderDirectorClassifyBar?.();
                this.renderDirectorSmartFooter?.();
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
            case 'ci-toggle-master': {
                const cur = getChatIllustrationSettings();
                const next = saveChatIllustrationSettings({ enabled: !cur.enabled });
                this.updateChatIllustHeaderToggle?.();
                if (next.enabled) this.remountAllChatIllustrations?.();
                if (this.uiState().activeTab === 'settings') this.renderSettings({ preserveScroll: true });
                toast(next.enabled ? '已开启聊天自然插图。' : '已关闭聊天自然插图（不占用任何消息流资源）。', 'info');
                return;
            }
            case 'ci-dry-run':
                return this.dryRunLatestMessageStoryboard?.();
            case 'ci-reset-prompts': {
                saveChatIllustrationSettings({
                    systemPrompt: DEFAULT_CHAT_ILLUSTRATION_SYSTEM_PROMPT,
                    userPrompt: DEFAULT_CHAT_ILLUSTRATION_USER_PROMPT,
                });
                this.renderSettings({ preserveScroll: true });
                toast('已恢复聊天插图内置默认 System / User 提示词。', 'success');
                return;
            }
            case 'ci-insert-var': {
                const token = el.dataset.var || '';
                const ta = this.root?.querySelector('#cps-ci-user');
                if (ta && token) {
                    const start = ta.selectionStart ?? ta.value.length;
                    const end = ta.selectionEnd ?? ta.value.length;
                    ta.value = `${ta.value.slice(0, start)}${token}${ta.value.slice(end)}`;
                    ta.focus();
                    ta.setSelectionRange(start + token.length, start + token.length);
                    saveChatIllustrationSettings({ userPrompt: ta.value });
                }
                return;
            }
            case 'dbsync-import-global':
            case 'dbsync-import-chat':
            case 'dbsync-download-template':
            case 'dbsync-run-now':
            case 'dbsync-translate-pending':
                return this.handleDbSyncAction?.(action, el);
            case 'quick-seed-toggle':
                return this.openSeedPopover?.(el);
            case 'result-bookmark-seed': {
                const rec = this.previewResult?.record;
                if (!rec) return;
                const sizeText = rec.gen?.width && rec.gen?.height ? `${rec.gen.width}×${rec.gen.height}` : '';
                return this.bookmarkSeedFlow?.({ seed: rec.seed, profileName: rec.profileName || '', size: sizeText });
            }
            case 'result-set-char-cover':
                return this.setImageAsCoverFlow?.({
                    targetType: 'character',
                    historyId: this.previewResult?.record?.id || '',
                    record: this.previewResult?.record || null,
                    blob: this.previewImage(0)?.blob || null,
                });
            case 'result-set-outfit-cover':
                return this.setImageAsCoverFlow?.({
                    targetType: 'outfit',
                    historyId: this.previewResult?.record?.id || '',
                    record: this.previewResult?.record || null,
                    blob: this.previewImage(0)?.blob || null,
                });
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
                this.renderLibrary({ force: true });
                return;
            }
            case 'library-category': {
                this.categoryId = el.dataset.category || 'all';
                this.gridRenderLimit = GRID_PAGE_SIZE;
                const filteredNow = this.filteredTags();
                this.renderCategoryNav();
                this.renderTagGrid(filteredNow);
                this.renderLibraryFooter(filteredNow);
                this._renderedLibraryVersion = Number(this._libraryVersion) || 0;
                this._renderedLibraryQuery = this.libraryQuery;
                this._renderedLibraryCategory = this.categoryId;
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
                const tag = this.tagByIdMap?.get(String(el.dataset.tagId || '')) || this.tags.find((item) => item.id === el.dataset.tagId);
                if (!tag) return;
                this.toggleEditorTag(tag);
                this.refreshLibrarySelection();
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
                if (this.uiState().sidebarPresetTab === 'full') return this.directorSaveFullComboFlow();
                return this.createEditorPresetFlow();
            case 'full-combo-load':
                return this.loadFullCombo(el.dataset.id, { mode: el.dataset.mode === 'append' ? 'append' : 'replace' });
            case 'full-combo-rename':
                return this.renameFullComboFlow(el.dataset.id);
            case 'full-combo-delete':
                return this.deleteFullComboFlow(el.dataset.id);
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
            case 'open-ai-assistant':
                return this.openAiAssistantDrawer();
            case 'story-prompt-open':
                if (this.isMobileViewport() && el?.closest?.('.cps-director-toolbar')) {
                    return this.openDirectorMenu('story', el);
                }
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

    /* Editor preset CRUD lives in ./ui/presets.js */

    setEditorText(text, { skipUndo = false, skipSlotSync = false } = {}) {
        const next = String(text ?? '');
        if (!skipUndo && next !== this.editorText) {
            this.pushDirectorUndoSnapshot?.();
        }
        this.editorText = next;
        this.editorTags = parsePrompt(this.editorText);
        if (!skipSlotSync) {
            this.syncDirectorSlotsFromText?.(this.editorText);
        }
        this.saveDraftDebounced(this.editorText);
        const textarea = this.root?.querySelector('#cps-editor-text');
        if (textarea) textarea.value = this.editorText;
        this.syncQuickEditorText();
        const workbenchVisible = this.uiState?.().activeTab === 'workbench';
        if (!skipSlotSync && workbenchVisible) this.renderDirectorBlocks?.();
        this.renderAtHitBar?.();
        if (!workbenchVisible) {
            this._workbenchDirty = true;
            return;
        }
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

    async switchProfile(profileId, { silent = false } = {}) {
        if (!profileId || profileId === this.currentProfile()?.id) return true;
        if (this.workflowDirty && !silent) {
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
        this._wardrobeDirty = true;
        this.clearProfileDirty();
        this.ensureClient({ silent: true });
        this.renderSettings({ preserveScroll: true });
        this.updateHostIndicators();
        this.updateFixedTriggerBadge();
        this.updateQuickWorkbenchStatus?.();
        this.updateQuickDockSeedButton?.();
        if (!silent) toast(`已切换到「${profile.name}」。`, 'success');
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            try { window.dispatchEvent(new CustomEvent('cps:profile-changed', { detail: { activeProfileId: profile.id, activeProfileName: profile.name } })); } catch {}
        }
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
        this._wardrobeDirty = true;
        this.workflowDirty = false;
        this.clearProfileDirty();
        this.renderSettings();
        this.updateHostIndicators();
        this.updateQuickWorkbenchStatus?.();
        this.updateQuickDockSeedButton?.();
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
        this._wardrobeDirty = true;
        this.workflowDirty = false;
        this.clearProfileDirty();
        this.renderSettings();
        this.updateHostIndicators();
        this.updateQuickWorkbenchStatus?.();
        this.updateQuickDockSeedButton?.();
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
        this._wardrobeDirty = true;
        this.workflowDirty = false;
        this.renderSettings();
        this.updateHostIndicators();
        this.updateQuickWorkbenchStatus?.();
        this.updateQuickDockSeedButton?.();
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
        // R8 4.3: local UI refresh only — never rebuild the whole settings page (prevents scroll jump / flicker).
        this.updateWorkflowValidationUI(text);
        const statusEl = this.root?.querySelector('#cps-workflow-status');
        if (statusEl) statusEl.textContent = `已保存 · ${formatDateTime(Date.now())}`;
        const dirtyEl = this.root?.querySelector('#cps-workflow-dirty');
        if (dirtyEl) dirtyEl.textContent = '';
        const summaryEl = this.root?.querySelector('#cps-settings-head-meta');
        if (summaryEl) summaryEl.textContent = `当前档案：${this.currentProfile()?.name || ''} · 所有改动自动保存在酒馆设置中`;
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

    /* Random rules & quick random-tag picker live in ./ui/randomRulesDialog.js */

    /* Prompt autocomplete methods live in ./ui/autocomplete.js */

    /* ------------------------------------------------------------------ */
    /* Translation                                                         */
    /* ------------------------------------------------------------------ */

    async translateEditorTags() {
        const cjkTags = this.editorTags.filter((tag) => !tag.isLora && isCjk(tag.text));
        if (!cjkTags.length) {
            toast('编辑区没有中文标签需要翻译。', 'info');
            return;
        }
        const translationsResult = await this.withBusy('翻译编辑区标签', () => {
            return translateTagList(cjkTags.map((tag) => tag.text), null, this.aiHooks());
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
        return this.executeDirectorCommandBar();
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
        const result = await this.withBusy('翻译固定提示词', () => translateTextToTags(value, null, this.aiHooks()));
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
                if (!isTouchViewport()) modal.body.querySelector('#cps-rule-name')?.focus();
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
            this.renderLibrary({ force: true });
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

    /* Wordbook packs, category manager & size-preset dialogs live in ./ui/packs.js */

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
        if (this.liveProgress?.aborted || !this.queue?.stats?.().total) return;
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
                setUiState({ settingsTab: 'pipeline' });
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

    async generateMultiCandidateFlow(candidateCount, options = {}) {
        const count = Math.max(2, Math.min(6, Number(candidateCount) || 2));
        toast(`已开启多图候选抽卡（${count} 张），正在依次生成候选图…`, 'info');
        const candidates = [];
        const usedSeeds = new Set();
        for (let i = 0; i < count; i += 1) {
            let seed = Math.floor(Math.random() * 2147483647);
            while (usedSeeds.has(seed)) seed = (seed + 1) % 2147483647;
            usedSeeds.add(seed);
            this.setLiveProgress?.(`候选图 ${i + 1}/${count} 生成中`, Math.round((i / count) * 100));
            try {
                const res = await this.generate({
                    ...options,
                    _singleCandidate: true,
                    _skipHistorySave: true,
                    silentPreview: true,
                    returnResult: true,
                    skipConfirm: true,
                    overrideSeed: seed,
                });
                if (res?.images?.length) candidates.push(res);
            } catch (err) {
                if (err instanceof CancelledError) break;
                console.warn('[CPS] candidate generation failed:', err);
            }
        }
        this.liveProgress = { stage: '候选图已就绪，请选择最佳结果', percent: 100, active: false, error: false, aborted: false };
        this.updateProgressUI?.();
        if (!candidates.length) {
            toast('多图候选抽卡未生成任何有效图片。', 'warning');
            return null;
        }
        if (candidates.length === 1) {
            return this.commitChosenCandidate(candidates[0], options);
        }
        return this.openCandidatePickerModal(candidates, options);
    }

    async commitChosenCandidate(chosen, options = {}) {
        if (!chosen?.record) return null;
        const record = chosen.record;
        const storagePolicy = getStoragePolicy();
        if (storagePolicy?.persistImagesToDisk && Array.isArray(record.images)) {
            record.images = await Promise.all(record.images.map(async (image) => {
                let diskPath = image.diskPath || '';
                if (!diskPath && image.blob instanceof Blob) {
                    const up = await uploadImageToSillyTavernDisk(image.blob, { filename: image.filename });
                    if (up.ok && up.path) diskPath = up.path;
                }
                return { ...image, diskPath, blob: diskPath ? null : image.blob };
            }));
        }
        let savedRecord = record;
        try {
            const saved = await addHistory(record);
            scheduleIdleVramFree(this);
            savedRecord = saved.record;
        } catch (err) {
            console.error('[CPS] candidate history save failed', err);
        }
        const finalResult = { ...chosen, record: savedRecord, historyId: savedRecord?.id || '' };
        await this.onGenerationSuccess(finalResult, { ...options, silentPreview: false, silentExternal: false });
        return finalResult;
    }

    openCandidatePickerModal(candidates = [], options = {}) {
        const urls = [];
        const cardsHtml = candidates.map((cand, idx) => {
            const img = cand.images?.[0];
            let url = '';
            if (img?.blob instanceof Blob) {
                try {
                    url = URL.createObjectURL(img.blob);
                    urls.push(url);
                } catch { url = ''; }
            } else if (img?.diskPath) {
                url = img.diskPath;
            }
            return `
                <button type="button" class="cps-candidate-card" data-candidate-idx="${idx}">
                    <div class="cps-candidate-thumb">${url ? `<img src="${htmlValue(url)}" alt="候选图 ${idx + 1}">` : '<span>无预览</span>'}</div>
                    <div class="cps-candidate-meta"><b>候选 #${idx + 1}</b><span>seed ${htmlValue(cand.seed)}</span></div>
                </button>`;
        }).join('');
        return new Promise((resolve) => {
            let resolved = false;
            const cleanup = () => {
                for (const u of urls) {
                    try { URL.revokeObjectURL(u); } catch { /* ignore */ }
                }
            };
            const modal = this.openAppDialog({
                title: `选择最佳候选图（共 ${candidates.length} 张）`,
                subtitle: '点击你满意的一张入库并设为当前预览，其余候选图不会写入历史库。',
                wide: true,
                body: `<div class="cps-candidate-grid">${cardsHtml}</div>`,
                onClose: () => {
                    cleanup();
                    if (!resolved) { resolved = true; resolve(null); }
                },
            });
            modal.body.addEventListener('click', async (ev) => {
                const btn = ev.target.closest('[data-candidate-idx]');
                if (!btn || resolved) return;
                const idx = Number(btn.dataset.candidateIdx);
                const chosen = candidates[idx];
                if (!chosen) return;
                resolved = true;
                modal.close();
                const committed = await this.commitChosenCandidate(chosen, options);
                toast(`已选用候选 #${idx + 1}（seed ${chosen.seed}）并写入历史。`, 'success');
                resolve(committed);
            });
        });
    }

    async generate(options = {}) {
        const silentExternal = Boolean(options.silentExternal);
        if (silentExternal) {
            await this.ensureGenReady();
        } else {
            await this.boot();
        }
        const skipConfirm = Boolean(options.skipConfirm || silentExternal);
        const mode = options.mode || 'standard';
        const isOutfitOnly = mode === 'outfit-only';
        const isManualMultiCandidate = !silentExternal
            && !isOutfitOnly
            && options._singleCandidate !== true
            && !options.returnResult
            && options.overrideSeed === undefined;
        if (isManualMultiCandidate) {
            const storagePolicy = getStoragePolicy();
            const candidateCount = Math.max(1, Number(storagePolicy?.candidateCount) || 1);
            if (candidateCount > 1) {
                return this.generateMultiCandidateFlow(candidateCount, options);
            }
        }
        if (!silentExternal) {
            this.lastError = '';
            this.liveProgress.error = false;
        }
        const settings = getSettings();
        let profileSnapshot = null;
        let fixedSnapshot = null;
        let workflowRecord = null;
        if (options.overrideProfileId) {
            const targetProfile = getProfiles()[String(options.overrideProfileId)];
            if (!targetProfile) throw new Error(`指定的配置档案不存在：${options.overrideProfileId}`);
            profileSnapshot = deepClone(targetProfile);
            fixedSnapshot = deepClone(getFixedPresets()[profileSnapshot.fixedPresetId] || this.currentFixed());
            workflowRecord = getWorkflows()[profileSnapshot.workflowId] || null;
        } else {
            // R7.1: 工作台出图可独立绑定 taskProfiles.workbench（未绑定则沿用当前激活档案）。
            const workbenchProfileId = resolveProfileIdForTask('workbench');
            const taskProfile = workbenchProfileId ? getProfiles()[workbenchProfileId] : null;
            if (taskProfile && taskProfile.id !== this.currentProfile()?.id) {
                profileSnapshot = deepClone(taskProfile);
                fixedSnapshot = deepClone(getFixedPresets()[taskProfile.fixedPresetId] || this.currentFixed());
                workflowRecord = getWorkflows()[taskProfile.workflowId] || null;
            } else {
                profileSnapshot = deepClone(this.currentProfile());
                fixedSnapshot = deepClone(this.currentFixed());
                workflowRecord = this.currentWorkflow();
            }
        }
        if (!profileSnapshot) throw new Error('没有可用的配置档案。');
        if (!fixedSnapshot) throw new Error('当前档案没有绑定固定提示词预设。');
        if (!workflowRecord) throw new Error('当前档案没有绑定工作流。请先导入 ComfyUI 导出的 API JSON。');
        const workflowValidation = validateWorkflowJson(workflowRecord.json);
        if (!workflowValidation.ok) throw new Error(`当前工作流不可用：${workflowValidation.error}`);
        const workflow = deepClone(workflowValidation.workflow);
        const usage = getWorkflowPlaceholderUsage(workflow);
        if (!usage.has('%prompt%')) {
            if (skipConfirm) throw new Error('当前工作流缺少 %prompt% 占位符。');
            const proceed = await this.askMissingPromptPlaceholder();
            if (!proceed) return;
        }
        if (!isOutfitOnly && !skipConfirm && !String(options.overridePositive || '').trim() && !this.editorTags.length && !fixedSnapshot.pre && !fixedSnapshot.post) {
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
        const width = Number.isFinite(Number(options.overrideWidth)) && Number(options.overrideWidth) > 0
            ? Math.round(Number(options.overrideWidth))
            : Math.round(Number(gen.width) || 0);
        const height = Number.isFinite(Number(options.overrideHeight)) && Number(options.overrideHeight) > 0
            ? Math.round(Number(options.overrideHeight))
            : Math.round(Number(gen.height) || 0);
        const steps = Math.round(Number(gen.steps) || 0);
        const cfg = Number(gen.cfg);
        let rawSeed = options.overrideSeed !== undefined ? Number(options.overrideSeed) : Number(gen.seed);
        if (options.overrideSeed === undefined && !isOutfitOnly && !silentExternal) {
            const uiSeed = this.uiState();
            const seedMode = normalizeSeedMode(uiSeed.seedMode, Boolean(uiSeed.lockLastSeed));
            const fixedSeedStr = normalizeFixedSeed(uiSeed.fixedSeed);
            if (seedMode === 'fixed' && fixedSeedStr) {
                rawSeed = Number(fixedSeedStr);
            } else if (seedMode === 'lock_last' && Number.isInteger(Number(uiSeed.lastSeed)) && Number(uiSeed.lastSeed) >= 0) {
                rawSeed = Number(uiSeed.lastSeed);
            }
        }
        if (silentExternal && options.overrideSeed === undefined && (!Number.isInteger(rawSeed) || rawSeed < -1)) {
            rawSeed = -1;
        }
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

        const rawEditorSource = typeof options.overridePositive === 'string' ? options.overridePositive : this.editorText;
        const atExpanded = (!isOutfitOnly && typeof this.resolveEditorPromptWithAt === 'function')
            ? this.resolveEditorPromptWithAt(rawEditorSource)
            : { text: rawEditorSource, matchedCharacterIds: [], matchedPresetRefs: [], matchedOutfitIds: [] };
        const effectiveEditorText = atExpanded.text || rawEditorSource;
        const explicitCharacterIds = (Array.isArray(options.characterIds) ? options.characterIds : (silentExternal ? [] : (this.pendingClassifyCharacterIds || []))).map(String).filter((id) => Boolean(this.activeCharacter(id)));
        const classifySet = new Set([
            ...explicitCharacterIds,
            ...(atExpanded.matchedCharacterIds || []),
        ].map(String).filter((id) => Boolean(this.activeCharacter(id))));
        const classifyCharacterIds = Array.from(classifySet);
        const loraCharacterIds = getEngineRules().atAutoApplyCharLora !== false ? classifyCharacterIds : explicitCharacterIds;
        const loraWarnings = [];
        let triggerResult = { matches: [], errors: [], enableLoraNames: [], replacedEditorText: '' };
        let loras = [];
        let plan = { assignments: [], overflowLoras: [], error: '' };
        let lorasText = '';
        let assembled;
        if (isOutfitOnly) {
            const outfitSource = options.outfit
                || (effectiveEditorText ? { prompt: effectiveEditorText, style: this.directorStyle() } : null);
            const built = options.prompt || buildOutfitOnlyPrompt(outfitSource, {});
            let negative = joinPromptFragments([fixedSnapshot.negative || '', built.negative]);
            if (typeof options.overrideNegative === 'string') {
                negative = options.mergeNegative
                    ? joinPromptFragments([negative, options.overrideNegative])
                    : options.overrideNegative;
            }
            assembled = {
                positive: built.positive,
                negative,
            };
        } else {
            const characterName = getCharacterName();
            triggerResult = evaluateTriggers(fixedSnapshot.triggers, {
                chatText: getLatestChatMessageText(),
                editorText: effectiveEditorText,
                characterName,
            });
            const editorTagsForGeneration = parsePrompt(triggerResult.replacedEditorText || effectiveEditorText);
            const enabledLoris = (profileSnapshot.loras || []).map((lora) => ({ ...lora }));
            // Character-bound LoRAs: auto-enabled when the character has the switch on.
            for (const characterId of loraCharacterIds) {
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
            assembled = options.skipFixedPrompts
                ? {
                    positive: effectiveEditorText,
                    negative: typeof options.overrideNegative === 'string' ? options.overrideNegative : (fixedSnapshot.negative || ''),
                }
                : assemblePrompts({
                    fixedPreset: fixedSnapshot,
                    editorTags: editorTagsForGeneration,
                    loras,
                    triggerResult,
                    extraPromptLoraTags,
                    fixLoraSyntax: profileSnapshot.fixLoraSyntax,
                });
            if (typeof options.overrideNegative === 'string') {
                assembled.negative = options.mergeNegative
                    ? joinPromptFragments([assembled.negative || '', options.overrideNegative])
                    : options.overrideNegative;
            }
            // R8 3.4: mode C native comic temporarily strips anti-text / anti-panel negatives for THIS request only (never mutates saved profile).
            if (options.allowNativeComicText === true) {
                // R8.2: expanded strip list also covers chinese text / speech balloon / dialogue / 4koma / manga / comic / multiple views.
                const stripRe = /\b(?:text|chinese\s+text|speech\s+balloons?|speech\s+bubbles?|dialogue(?:\s+box(?:es)?)?|subtitles?|captions?|4koma|manga|comic|multiple\s+views|comic\s+panel\s+borders?|split\s+screen|multiple\s+panels|collage)\b/i;
                assembled.negative = String(assembled.negative || '')
                    .split(',')
                    .map((token) => token.trim())
                    .filter((token) => token && !stripRe.test(token))
                    .join(', ');
            }
            // R8.2: floor illustrations/comics already control solo vs multi in the storyboard assembler — skip workbench Solo Lock for them.
            const soloShieldSkipSources = ['comic-single', 'comic-native', 'chat-illustration', 'comic-panel'];
            if (!options.skipFixedPrompts && !soloShieldSkipSources.includes(String(options.source || ''))) {
                assembled.positive = applySoloShield(assembled.positive, {
                    enabled: Boolean(this.uiState().directorSoloLock),
                    style: this.directorStyle(),
                    characterCount: classifyCharacterIds.length,
                });
            }
        }
        // v2.5 Dynamic State Overlay (pure switch-based, never mutates permanent records)
        const dynSettings = getDynamicStateSettings();
        const primaryChar = classifyCharacterIds.length ? this.activeCharacter?.(classifyCharacterIds[0]) : null;
        const dynOverlay = (!isOutfitOnly && options.disableDynamicState !== true && dynSettings.enabled)
            ? buildDynamicStateOverlay({
                settings: dynSettings,
                style: this.directorStyle(),
                characterName: primaryChar?.name || '',
            })
            : { enabled: false, active: false, modifiersText: '', segments: [] };
        if (dynOverlay.active && dynOverlay.modifiersText) {
            assembled.positive = [assembled.positive, dynOverlay.modifiersText].filter(Boolean).join(', ');
        }
        // v2.5 Prompt X-Ray source segments
        const promptSegments = [];
        if (!options.skipFixedPrompts && fixedSnapshot?.pre) {
            promptSegments.push({ kind: 'fixed', label: '固定起手', text: String(fixedSnapshot.pre).trim() });
        }
        const slots = this.directorSlots || {};
        if (!isOutfitOnly && !silentExternal && typeof options.overridePositive !== 'string') {
            if (String(slots.character || '').trim()) {
                promptSegments.push({ kind: 'char', label: '角色外貌', text: String(slots.character).trim() });
            }
            if (String(slots.outfit || '').trim()) {
                promptSegments.push({ kind: 'outfit', label: '当前衣服', text: String(slots.outfit).trim() });
            }
            if (String(slots.scene || '').trim()) {
                promptSegments.push({ kind: 'scene', label: '表情动作/场景', text: String(slots.scene).trim() });
            }
        }
        if (!promptSegments.some((s) => s.kind === 'char' || s.kind === 'outfit' || s.kind === 'scene') && String(effectiveEditorText || '').trim()) {
            promptSegments.push({ kind: 'base', label: '主提示词', text: String(effectiveEditorText).trim() });
        }
        if (triggerResult.matches?.length) {
            const trigText = triggerResult.matches.map((m) => String(m.rule?.addPositive || m.rule?.name || '').trim()).filter(Boolean).join(', ');
            if (trigText) promptSegments.push({ kind: 'trigger', label: '触发器', text: trigText });
        }
        if (dynOverlay.active && Array.isArray(dynOverlay.segments) && dynOverlay.segments.length) {
            for (const seg of dynOverlay.segments) {
                if (!seg?.text) continue;
                promptSegments.push({
                    kind: seg.kind || (seg.key === 'phoneRemoteToy' ? 'remote-toy' : 'dynamic'),
                    label: seg.label || '动态状态',
                    text: String(seg.text).trim(),
                });
            }
        } else if (dynOverlay.active && dynOverlay.modifiersText) {
            promptSegments.push({ kind: 'dynamic', label: '动态状态', text: dynOverlay.modifiersText });
        }
        if (!options.skipFixedPrompts && fixedSnapshot?.post) {
            promptSegments.push({ kind: 'fixed', label: '固定收尾', text: String(fixedSnapshot.post).trim() });
        }
        if (!silentExternal) {
            this.lastPromptSegments = promptSegments;
        }
        if (!silentExternal && !assembled.positive && usage.has('%prompt%')) {
            toast('最终正面提示词是空的，ComfyUI 可能只按负面词生成。', 'warning');
        }
        const client = this.ensureClient();
        if (!client) throw new Error('ComfyUI API 地址无效，无法提交生成。');
        if (options.signal?.aborted) {
            throw new CancelledError('生成任务已取消。');
        }
        // v2.5 FaceID / Ref Image auto-upload & IPA parameter injection when workflow contains %ref_image%
        let refImageName = '';
        const refParams = { ...DEFAULT_CHARACTER_REF_PARAMS, ...(primaryChar?.refParams || {}) };
        const needsRefImage = usage.has('%ref_image%') || usage.has('%reference_image%') || usage.has('%ipa_image%') || usage.has('%face_image%');
        if (needsRefImage) {
            const refBlob = options.refImageBlob || primaryChar?.refImageBlob || primaryChar?.coverBlob || null;
            if (refBlob instanceof Blob) {
                try {
                    const uploaded = await uploadImageToComfy(client.apiUrl, refBlob, `cps_ref_${primaryChar?.id || 'char'}.png`, { signal: options.signal });
                    refImageName = uploaded?.name || '';
                } catch (upErr) {
                    if (upErr instanceof CancelledError) throw upErr;
                    console.warn('[CPS] refImage upload failed:', upErr);
                }
            }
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
            refImage: refImageName,
            ipaPreset: refParams.ipaPreset,
            ipaWeight: refParams.ipaWeight,
            faceidWeight: refParams.faceidWeight,
            ipaDetailWeight: refParams.ipaDetailWeight,
            ipaStyleWeight: refParams.ipaStyleWeight,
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
        if (!silentExternal) {
            for (const error of triggerResult.errors || []) {
                toast(error, 'warning', { title: '触发器规则有错误' });
            }
        }
        const mergedPresetRefs = [];
        const presetRefSeen = new Set();
        for (const ref of [...(Array.isArray(atExpanded.matchedPresetRefs) ? atExpanded.matchedPresetRefs : []), ...(Array.isArray(options.extraPresetRefs) ? options.extraPresetRefs : [])]) {
            if (!ref || !ref.kind || !ref.id) continue;
            const key = `${ref.kind}:${ref.id}`;
            if (presetRefSeen.has(key)) continue;
            presetRefSeen.add(key);
            mergedPresetRefs.push(ref);
        }
        const nodeMap = Object.fromEntries(Object.entries(resolved.workflow).map(([id, node]) => [id, node.class_type]));
        const jobPriority = options.priority !== undefined ? options.priority : TASK_PRIORITY.P1;
        const jobMeta = { stage: '排队中', promptId: '', startedAt: Date.now(), seed: seedInfo.seed, source: String(options.source || 'workbench'), taskType: String(options.taskType || ''), priority: jobPriority };
        if (!silentExternal) {
            this.liveProgress = { stage: '已加入队列', percent: 0, active: true, error: false, aborted: false };
            this.updateProgressUI();
        }
        this.updateQueueBadgeOnly();
        const job = this.queue.enqueue(async (signal, meta) => {
            if (!silentExternal) this.setLiveProgress('提交 ComfyUI 任务', 0);
            const submitted = await client.submitPrompt(resolved.workflow, { signal });
            meta.promptId = submitted.promptId;
            if (!silentExternal) this.setLiveProgress('已提交，等待执行', 0);
            const historyEntry = await client.waitForPrompt(submitted.promptId, {
                nodeMap,
                timeoutSec,
                signal,
                onStage: (stage) => { if (!silentExternal) this.setLiveProgress(stage); },
                onProgress: (progress) => {
                    if (silentExternal) return;
                    this.setLiveProgress(
                        progress.node ? `采样 ${progress.percent}% · 节点 #${progress.node}` : `采样 ${progress.percent}%`,
                        progress.percent,
                    );
                },
                onWsFallback: (info) => {
                    if (silentExternal) return;
                    toast(info.reason, 'warning', {
                        title: '实时进度已降级',
                        hint: '出图本身不受影响；完成后可通过 /history 取得结果。',
                    });
                },
            });
            if (!silentExternal) this.setLiveProgress('读取图片', 99);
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
                profileId: String(profileSnapshot.id || ''),
                workflowName: workflowRecord.name,
                workflowId: profileSnapshot.workflowId,
                fixedPresetId: profileSnapshot.fixedPresetId,
                positive: assembled.positive,
                negative: assembled.negative,
                promptSegments,
                editorText: silentExternal ? rawEditorSource : this.editorText,
                source: String(options.source || 'workbench'),
                taskType: String(options.taskType || ''),
                seed: seedInfo.seed,
                gen: { ...deepClone(gen), width, height, seed: seedInfo.seed },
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
                mode: isOutfitOnly ? 'outfit-only' : (options.mode || 'standard'),
                outfitId: isOutfitOnly && options.outfitId ? String(options.outfitId) : '',
                characterIds: isOutfitOnly ? [] : classifyCharacterIds,
                outfitIds: Array.isArray(options.outfitIds) ? options.outfitIds.map(String) : (isOutfitOnly && options.outfitId ? [String(options.outfitId)] : []),
                workbenchSnapshot: this.buildWorkbenchSnapshot?.({
                    positive: assembled.positive,
                    negative: assembled.negative,
                    editorText: rawEditorSource,
                    characterIds: classifyCharacterIds,
                    seed: seedInfo.seed,
                }) || null,
                images: await Promise.all(images.map(async (image) => {
                    const storagePolicy = getStoragePolicy();
                    let diskPath = '';
                    // R8.2 cross-device: floor illustrations/comics always persist to ST server disk (or when policy enables disk persistence);
                    // upload failures silently fall back to local blob and never abort the image flow.
                    const floorArtSource = ['chat-illustration', 'comic-panel', 'comic-single', 'comic-native'].includes(String(options.source || ''));
                    const shouldPersistDisk = floorArtSource || (!options._skipHistorySave && Boolean(storagePolicy?.persistImagesToDisk));
                    if (shouldPersistDisk && image.blob instanceof Blob) {
                        try {
                            const up = await uploadImageToSillyTavernDisk(image.blob, { filename: image.filename });
                            if (up?.ok && up.path) diskPath = up.path;
                        } catch {
                            diskPath = '';
                        }
                    }
                    return {
                        filename: image.filename,
                        subfolder: image.subfolder,
                        type: image.type,
                        mime: image.mime,
                        diskPath,
                        blob: diskPath ? null : image.blob,
                        thumbBlob: image.thumbBlob || null,
                    };
                })),
                durationMs,
                status: 'success',
            };
            let savedRecord = record;
            let historyError = '';
            let imagesDropped = false;
            let replacedHistoryId = '';
            if (!options._skipHistorySave) {
                try {
                    const saved = await addHistory(record);
                    scheduleIdleVramFree(this);
                    savedRecord = saved.record;
                    imagesDropped = saved.imagesDropped;
                    if (imagesDropped) imageWarnings.push('浏览器配额不足，历史中的图片被省略；本次预览图仍可用。');
                    const replaceId = String(options.replaceHistoryId || '').trim();
                    if (replaceId && replaceId !== savedRecord?.id) {
                        try {
                            await deleteHistory(replaceId);
                            replacedHistoryId = replaceId;
                        } catch (replaceError) {
                            console.warn('[CPS] replace history delete failed', replaceError);
                        }
                    }
                } catch (error) {
                    historyError = error.message;
                    console.error('[CPS] history save failed', error);
                }
            }
            return {
                record: savedRecord,
                historyId: savedRecord?.id || '',
                diskPath: savedRecord?.images?.[0]?.diskPath || '',
                replacedHistoryId,
                width,
                height,
                characterIds: savedRecord?.characterIds || [],
                outfitIds: savedRecord?.outfitIds || [],
                matchedPresetRefs: mergedPresetRefs,
                matchedOutfitIds: Array.isArray(atExpanded.matchedOutfitIds) ? atExpanded.matchedOutfitIds : [],
                images,
                positive: assembled.positive,
                negative: assembled.negative,
                seed: seedInfo.seed,
                durationMs,
                profileId: String(profileSnapshot.id || ''),
                source: String(options.source || 'workbench'),
                taskType: String(options.taskType || ''),
                warnings: [...warnings, ...imageWarnings, ...(historyError ? [`历史记录保存失败：${historyError}`] : [])],
                historyError,
                imagesDropped,
                jobMeta,
            };
        }, jobMeta);
        const externalSignal = options.signal;
        let abortHandler = null;
        if (externalSignal && typeof externalSignal.addEventListener === 'function') {
            abortHandler = () => {
                job.cancel('外部请求已取消。');
                if (job.meta?.promptId) {
                    client.deleteQueuedPrompts([job.meta.promptId]).catch(() => {});
                    client.interrupt().catch(() => {});
                }
            };
            if (externalSignal.aborted) {
                abortHandler();
            } else {
                externalSignal.addEventListener('abort', abortHandler, { once: true });
            }
        }
        const settledPromise = job.promise
            .then((result) => this.onGenerationSuccess(result, options))
            .catch((error) => {
                this.onGenerationError(error, options);
                if (silentExternal || options.returnResult) throw error;
            })
            .finally(() => {
                if (externalSignal && abortHandler) {
                    externalSignal.removeEventListener('abort', abortHandler);
                }
            });
        if (!silentExternal) {
            toast('任务已加入出图队列。', 'info', {
                hint: `seed ${seedInfo.seed} · 队列上限 ${this.queue.concurrency}`,
            });
        }
        if (silentExternal || options.returnResult) {
            return await settledPromise;
        }
    }

    async onGenerationSuccess(result, options = {}) {
        const isOutfitOnly = options?.mode === 'outfit-only' || result?.record?.mode === 'outfit-only';
        const silentPreview = Boolean(options?.silentPreview);
        const silentExternal = Boolean(options?.silentExternal);
        if (!silentExternal && Number.isInteger(Number(result?.seed)) && Number(result.seed) >= 0) {
            this.saveUi({ lastSeed: Number(result.seed) });
            this.renderQuickParamsBar();
        }
        if (!result.historyError) this.historyCount += 1;
        if (!result.historyError && result.replacedHistoryId) this.historyCount = Math.max(0, this.historyCount - 1);
        if (!silentExternal) {
            this.liveProgress = { stage: '出图完成', percent: 100, active: false, error: false, aborted: false };
        }
        if (!isOutfitOnly && !silentPreview && !silentExternal) {
            this.previewResult = result;
            this._previewXRayDisabled = new Set();
            this.revokePreviewUrls();
            this.previewUrls = (result.images || []).map((image) => {
                try {
                    return image.blob ? URL.createObjectURL(image.blob) : (image.diskPath || '');
                } catch {
                    return image.diskPath || '';
                }
            });
            this.renderPreview();
        }
        if (!silentExternal) this.updateProgressUI();
        this.updateStorageCountsUI();
        if (!silentExternal) {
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
                // 正常出图成功后只清空手动归类；仍留在编辑区里的 @角色 由 syncAutoClassifyFromPrompt 重新归类，
                // 不再让「归类到」突然变空；聊天自然插图（silentExternal）不会走到这里。
                this.manualClassifyCharacterIds = new Set();
                this.syncAutoClassifyFromPrompt?.();
                this.renderDirectorClassifyBar?.();
                this.renderQuickClassify?.();
                this.renderAtHitBar?.();
                await this.refreshHistoryCache().catch(() => {});
                if (this.uiState().activeTab === 'wardrobe') {
                    await this.reloadWardrobeData().catch(() => {});
                    this.renderWardrobe();
                } else {
                    this.renderQuickWorkbench();
                }
            }
        } else {
            await this.refreshHistoryCache().catch(() => {});
        }
        let autoFilledAliases = [];
        if (result?.images?.[0]?.blob && getAutoCoverConfig().enabled) {
            autoFilledAliases = await this.autoFillCoversFromAtRefs(result, options).catch((err) => {
                console.warn('[CPS] autoFillCoversFromAtRefs failed', err);
                return [];
            });
        }
        result.autoFilledAliases = Array.isArray(autoFilledAliases) ? autoFilledAliases : [];
        try {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                const characterIds = Array.isArray(result?.characterIds) ? result.characterIds : [];
                const characterNames = characterIds.map((id) => this.activeCharacter?.(id)?.name).filter(Boolean);
                window.dispatchEvent(new CustomEvent('cps:generation-complete', {
                    detail: {
                        source: String(options?.source || result?.source || 'workbench'),
                        taskType: String(options?.taskType || result?.taskType || ''),
                        historyId: String(result?.historyId || result?.record?.id || ''),
                        seed: Number(result?.seed ?? -1),
                        width: Number(result?.width || 0),
                        height: Number(result?.height || 0),
                        characterIds,
                        characterNames,
                        matchedPresetRefs: Array.isArray(result?.matchedPresetRefs) ? result.matchedPresetRefs : [],
                        autoFilledAliases: result.autoFilledAliases,
                        positive: String(result?.positive || ''),
                        negative: String(result?.negative || ''),
                        hasImage: Boolean(result?.images?.[0]?.blob),
                    },
                }));
            }
        } catch {
            // ignore
        }
        if (typeof options?.onSuccess === 'function') {
            try {
                await options.onSuccess(result);
            } catch (callbackError) {
                console.error('[CPS] generation onSuccess callback failed', callbackError);
            }
        }
        return result;
    }

    async autoFillCoversFromAtRefs(result, options = {}) {
        const cfg = getAutoCoverConfig();
        if (!cfg.enabled) return [];
        const blob = result?.images?.[0]?.blob;
        if (!(blob instanceof Blob)) return [];
        const refs = Array.isArray(result?.matchedPresetRefs) ? result.matchedPresetRefs : [];
        if (!refs.length) return [];
        const isOutfitOnly = options?.mode === 'outfit-only' || result?.record?.mode === 'outfit-only';
        const historyId = String(result?.historyId || result?.record?.id || '');
        const charCount = Array.isArray(result?.characterIds) ? result.characterIds.length : 0;

        let thumbBlob = result?.images?.[0]?.thumbBlob || null;
        if (!(thumbBlob instanceof Blob)) {
            thumbBlob = await createImageThumbnail(blob).catch(() => null);
        }

        const historyList = Array.isArray(this.historyRecords) ? this.historyRecords : [];
        const hasEarlierHistoryImage = (kind, id) => historyList.some((h) => {
            if (!h || !h.images?.length) return false;
            if (historyId && String(h.id) === historyId) return false;
            if (kind === 'character') return Array.isArray(h.characterIds) && h.characterIds.includes(id);
            if (kind === 'outfit') return Array.isArray(h.outfitIds) && h.outfitIds.includes(id);
            return false;
        });
        const hasAnyCover = (rec, kind = '') => Boolean(
            rec && (
                rec.coverBlob || rec.coverThumbBlob || rec.previewBlob || rec.previewThumbBlob
                || rec.coverHistoryId || rec.previewHistoryId
                || ((kind === 'character' || kind === 'outfit') && hasEarlierHistoryImage(kind, rec.id))
            )
        );
        const filledAliases = [];
        const seen = new Set();

        const [chars, outfits, oCombos, poses, scenes, fCombos] = await Promise.all([
            refs.some((r) => r.kind === 'character') ? getCharacters() : Promise.resolve([]),
            refs.some((r) => r.kind === 'outfit') ? getOutfits() : Promise.resolve([]),
            refs.some((r) => r.kind === 'outfit_combo') ? getOutfitCombos() : Promise.resolve([]),
            refs.some((r) => r.kind === 'pose') ? getPosePresets() : Promise.resolve([]),
            refs.some((r) => r.kind === 'scene') ? getScenePresets() : Promise.resolve([]),
            refs.some((r) => r.kind === 'full_combo') ? getFullCombos() : Promise.resolve([]),
        ]);

        for (const ref of refs) {
            if (!ref || !ref.kind || !ref.id) continue;
            const key = `${ref.kind}:${ref.id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            if (cfg.types?.[ref.kind] === false) continue;

            if (ref.kind === 'character') {
                if (cfg.soloOnlyForCharacter && charCount > 1) continue;
                const rec = chars.find((c) => c.id === ref.id);
                if (!rec || hasAnyCover(rec, 'character')) continue;
                await saveCharacter(normalizeCharacter({
                    ...rec,
                    coverBlob: blob,
                    coverThumbBlob: thumbBlob,
                    coverHistoryId: historyId,
                    boundCardKey: rec.boundCardKey || '',
                    boundCardName: rec.boundCardName || '',
                    updatedAt: new Date().toISOString(),
                }));
                filledAliases.push(`@${ref.alias || rec.name}`);
            } else if (ref.kind === 'outfit') {
                if (cfg.outfitOnlyPure && !isOutfitOnly) continue;
                const rec = outfits.find((o) => o.id === ref.id);
                if (!rec || hasAnyCover(rec, 'outfit')) continue;
                await saveOutfit({ ...rec, previewBlob: blob, previewThumbBlob: thumbBlob, previewHistoryId: historyId, updatedAt: Date.now() });
                filledAliases.push(`@${ref.alias || rec.name}`);
            } else if (ref.kind === 'outfit_combo') {
                const rec = oCombos.find((oc) => oc.id === ref.id);
                if (!rec || hasAnyCover(rec, 'outfit_combo')) continue;
                await saveOutfitCombo({ ...rec, coverBlob: blob, coverThumbBlob: thumbBlob, updatedAt: Date.now() });
                filledAliases.push(`@${ref.alias || rec.name}`);
            } else if (ref.kind === 'pose') {
                const rec = poses.find((p) => p.id === ref.id);
                if (!rec || hasAnyCover(rec, 'pose')) continue;
                await savePosePreset({ ...rec, coverBlob: blob, coverThumbBlob: thumbBlob, updatedAt: Date.now() });
                filledAliases.push(`@${ref.alias || rec.name}`);
            } else if (ref.kind === 'scene') {
                const rec = scenes.find((s) => s.id === ref.id);
                if (!rec || hasAnyCover(rec, 'scene')) continue;
                await saveScenePreset({ ...rec, coverBlob: blob, coverThumbBlob: thumbBlob, updatedAt: Date.now() });
                filledAliases.push(`@${ref.alias || rec.name}`);
            } else if (ref.kind === 'full_combo') {
                const rec = fCombos.find((fc) => fc.id === ref.id);
                if (!rec || hasAnyCover(rec, 'full_combo')) continue;
                await saveFullCombo({ ...rec, coverBlob: blob, coverThumbBlob: thumbBlob, updatedAt: Date.now() });
                filledAliases.push(`@${ref.alias || rec.name}`);
            }
        }

        if (filledAliases.length) {
            await this.reloadWardrobeData?.().catch(() => {});
            await this.reloadComboPresets?.().catch(() => {});
            this.invalidateAtIndex?.();
            const canRefreshWardrobe = this.mounted
                && !this.root?.hidden
                && this.uiState().activeTab === 'wardrobe'
                && (typeof document === 'undefined' || !document.querySelector('.cps-dialog-overlay'));
            if (canRefreshWardrobe) {
                this.renderWardrobe?.();
            }
            if (cfg.notifyToast && !options?.silentExternal) {
                toast(`已自动为 ${filledAliases.join('、')} 补全封面。`, 'success');
            }
        }
        return filledAliases;
    }

    onGenerationError(error, options = {}) {
        const cancelled = error instanceof CancelledError || error?.name === 'CancelledError';
        const silentExternal = Boolean(options?.silentExternal);
        if (!silentExternal) {
            this.liveProgress = {
                stage: cancelled ? '已中止' : '生成失败',
                percent: this.liveProgress?.percent || 0,
                active: false,
                error: !cancelled,
                aborted: cancelled,
            };
            this.lastError = error?.message || String(error);
            this.updateProgressUI();
        }
        this.updateQueueBadgeOnly();
        if (typeof options?.onError === 'function') {
            try {
                options.onError(error);
            } catch (callbackError) {
                console.error('[CPS] generation onError callback failed', callbackError);
            }
        }
        if (silentExternal) return;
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
        if (active.length) this.queue.cancelActive();
        this.liveProgress = {
            stage: '已中止',
            percent: this.liveProgress?.percent || 0,
            active: false,
            error: false,
            aborted: true,
        };
        this.updateProgressUI();
        this.updateQueueBadgeOnly();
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
        }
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
        const blob = await resolveImageBlob(image);
        if (!blob) {
            toast('预览图片缓存不可用，无法发送。可以重新生成或下载。', 'error');
            return;
        }
        await this.withBusy('发送到酒馆聊天', async () => {
            const result = await sendImageToChat({
                blob,
                prompt: record?.positive || '',
                negative: record?.negative || '',
                title: record?.profileName || 'ComfyUI',
            });
            toast('图片已插入当前聊天。', 'success', { hint: result.path });
        });
    }

    async downloadPreviewImage(index = 0) {
        const image = this.previewImage(index);
        const blob = await resolveImageBlob(image);
        if (!blob) {
            toast('图片缓存不可用，无法下载。请查看历史或重新生成。', 'error');
            return;
        }
        const name = renameDownload(image.filename || 'comfy-output.png', this.previewResult?.record?.positive || '');
        downloadBlob(name, blob);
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

    /* History gallery, detail modal & parameter reuse live in ./ui/history.js */

    /* ------------------------------------------------------------------ */
    /* Backup / restore                                                    */
    /* ------------------------------------------------------------------ */

    /* Character presets, wardrobe, outfit dialog & quick workbench live in ./ui/wardrobe.js */






    /* Character & wardrobe extraction wizard lives in ./ui/extractWizard.js */

    /* Full backup export/restore & clearHistoryFlow live in ./ui/backup.js */
}

Object.assign(
    PromptStudioApp.prototype,
    presetMethods,
    backupMethods,
    autocompleteMethods,
    packMethods,
    historyMethods,
    randomRulesMethods,
    extractWizardMethods,
    wardrobeMethods,
    settingsMethods,
    directorMethods,
    imageActionMethods,
    chatIllustrationMethods,
    comicMethods,
    playLibraryMethods,
    aiAssistantMethods,
    dbAssetSyncMethods,
    promptHubModalMethods,
    {
        renderRpFloatWindow() { return renderRpFloatWindow(this); },
        openInpaintModal(imageItem) { return openInpaintModal(this, imageItem); },
        hasUpscaleDetailerConfigured() { return hasUpscaleDetailerConfigured(this); },
        runUpscaleDetailer(imageItem) { return runUpscaleDetailer(this, imageItem); },
        openVlmImageBuilderModal() { return openVlmImageBuilderModal(this); },
        handleManualFreeVram(opts) { return handleManualFreeVram(this, opts); },
        applyWorldWorkspace(id, opts) { return applyWorldWorkspace(this, id, opts); },
        applyWorldWorkspaceForCard(cardKey, cardName) { return applyWorldWorkspaceForCard(this, cardKey, cardName); },
        buildPromptXRayHtml(segments, opts) { return buildPromptXRayHtml(segments, opts); },
    },
);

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
