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
    tagMatchesQuery,
    normalizeTagKey,
    parseBilingualLine,
    cleanTagText,
    createTag,
} from './promptParser.js';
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
    translateTagList,
    translateTextToTags,
    sendImageToChat,
    getRecentChatExcerpt,
    getLatestChatMessageText,
    getCharacterName,
    getHostFeatureStatus,
    IntegrationError,
    renameDownload,
} from './stIntegration.js';
import { openWorkflowVisualizer } from './workflowVisualizer.js';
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
        previewCollapsed: false,
        aiChatCount: 6,
        editMode: false,
    };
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

function datalistOptions(values) {
    return (values || []).map((value) => `<option value="${htmlValue(value)}"></option>`).join('');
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
            let dbError = null;
            try {
                // Deliberately no default tag library or example workflow. The
                // user imports their own data; only empty stores are opened.
                const [categories, tags, presets] = await Promise.all([
                    getCategories(),
                    getTags(),
                    getPromptPresets(),
                ]);
                this.categories = categories;
                this.tags = tags;
                this.presets = presets;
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
        if (this.root.hidden) {
            this.root.hidden = false;
            this.isOpen = true;
            document.body.classList.add('cps-body-lock');
            this.renderAll();
            this.switchTab(tab || this.uiState().activeTab || 'workbench', { persist: Boolean(tab) });
            this.applyTheme();
            this.applyShellState();
            requestAnimationFrame(() => {
                this.root.querySelector('.cps-shell')?.classList.add('is-open');
                this.root.querySelector('.cps-shell input, .cps-shell button')?.focus?.();
            });
        } else {
            this.switchTab(tab || this.uiState().activeTab || 'workbench', { persist: Boolean(tab) });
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
        this.queue?.destroy?.();
        document.removeEventListener('keydown', this.onDocumentKeyDown);
        this.revokePreviewUrls();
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
        this.applyTheme();
        this.applyShellState();
        this.renderAll();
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
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="settings">出图设置</button>
        </nav>
        <div class="cps-header-actions">
            <span class="cps-queue-chip" id="cps-queue-badge"><i class="fa-solid fa-circle"></i><span>空闲</span></span>
            <span class="cps-busy-chip" id="cps-busy-chip" hidden><i class="fa-solid fa-circle-notch fa-spin"></i><span></span></span>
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
        <aside class="cps-sidebar" id="cps-sidebar" aria-label="提示词预设栏">
            <div class="cps-side-head">
                <div><b>提示词预设</b><span class="cps-meta" id="cps-preset-count"></span></div>
                <button type="button" class="cps-icon-btn" data-action="preset-new" title="把当前编辑区保存为新预设">
                    <i class="fa-solid fa-plus"></i>
                </button>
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
                            <div class="cps-tool-group">
                                <button type="button" class="cps-tool" data-action="clear-disabled"><i class="fa-solid fa-eraser"></i>清空禁用</button>
                                <button type="button" class="cps-tool" data-action="clear-all"><i class="fa-solid fa-trash-can"></i>清空所有</button>
                                <button type="button" class="cps-tool" data-action="toggle-cap-delete" id="cps-cap-delete-btn"><i class="fa-solid fa-eye-slash"></i><span id="cps-cap-delete-label">隐藏删除</span></button>
                                <button type="button" class="cps-tool" data-action="random-tag"><i class="fa-solid fa-shuffle"></i>随机 Tag</button>
                                <button type="button" class="cps-tool" data-action="random-rules"><i class="fa-solid fa-sliders"></i>随机规则</button>
                                <button type="button" class="cps-tool" data-action="translate-tags"><i class="fa-solid fa-language"></i>翻译 Tag</button>
                            </div>
                            <div class="cps-quick-translate">
                                <input id="cps-quick-zh" class="cps-input" type="text" placeholder="输入中文，回车译成英文标签" autocomplete="off">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="translate-quick">译入</button>
                            </div>
                        </div>
                        <div class="cps-editor-surface">
                            <div class="cps-capsules" id="cps-editor-capsules" aria-label="标签胶囊"></div>
                            <textarea class="cps-editor-text" id="cps-editor-text" spellcheck="false" placeholder="输入英文 Danbooru 标签，用逗号分隔。也可以切到胶囊视图点击标签库。"></textarea>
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
                                <div class="cps-inline-field">
                                    <span>标签尺寸</span>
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

    applyShellState() {
        if (!this.root) return;
        const ui = this.uiState();
        const shell = this.root.querySelector('#cps-shell');
        if (!shell) return;
        const tab = ui.activeTab === 'settings' ? 'settings' : 'workbench';
        shell.dataset.tab = tab;
        shell.classList.toggle('is-sidebar-collapsed', Boolean(ui.sidebarCollapsed));
        shell.classList.toggle('is-library-collapsed', Boolean(ui.libraryCollapsed));
        shell.classList.toggle('is-preview-collapsed', Boolean(ui.previewCollapsed));
        const sidebarToggle = shell.querySelector('#cps-sidebar-toggle i');
        if (sidebarToggle) {
            sidebarToggle.className = ui.sidebarCollapsed ? 'fa-solid fa-angles-right' : 'fa-solid fa-angles-left';
        }
        for (const tabButton of shell.querySelectorAll('.cps-tab')) {
            tabButton.classList.toggle('is-active', tabButton.dataset.tab === tab);
            tabButton.setAttribute('aria-selected', tabButton.dataset.tab === tab ? 'true' : 'false');
        }
        const workbench = shell.querySelector('#cps-pane-workbench');
        const settings = shell.querySelector('#cps-pane-settings');
        if (workbench) workbench.hidden = tab !== 'workbench';
        if (settings) settings.hidden = tab !== 'settings';
        const libraryBody = shell.querySelector('#cps-library-body');
        if (libraryBody) libraryBody.hidden = Boolean(ui.libraryCollapsed);
        const previewBody = shell.querySelector('#cps-preview-body');
        if (previewBody) previewBody.hidden = Boolean(ui.previewCollapsed);
        this.applyTheme();
        this.renderLibraryControls();
    }

    switchTab(tab, { persist = true } = {}) {
        const target = tab === 'settings' ? 'settings' : 'workbench';
        if (persist) setUiState({ activeTab: target });
        this.applyShellState();
        if (target === 'settings') {
            this.renderSettings({ preserveScroll: false });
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
        const chip = this.root?.querySelector('#cps-busy-chip');
        if (chip) {
            chip.hidden = this.busyCount === 0;
            const labelNode = chip.querySelector('span');
            if (labelNode) labelNode.textContent = this.busyCount > 1 ? `${this.busyLabel} · ${this.busyCount} 项处理中` : this.busyLabel;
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
        this.renderCapsules();
        this.updateEditorMeta();
        this.refreshLibrarySelection();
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

    async reloadLibrary({ quiet = false, resetGrid = true } = {}) {
        try {
            const [categories, tags, presets] = await Promise.all([getCategories(), getTags(), getPromptPresets()]);
            this.categories = categories;
            this.tags = tags;
            this.presets = presets;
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
        root.innerHTML = `
            ${this.datalistsHtml(caps)}
            <div class="cps-settings-head">
                <div>
                    <b>出图设置</b>
                    <span class="cps-meta">当前档案：${htmlValue(profile.name)} · 所有改动自动保存在酒馆设置中</span>
                </div>
                <span class="cps-status ${this.connectionError ? 'cps-status-error' : (this.cacheIsFresh() ? 'cps-status-done' : '')}" id="cps-settings-status-line">${htmlValue(this.connectionStatusShort())}</span>
            </div>
            ${this.settingsSection('profile', '配置档案', '一套工作流 + 固定提示词 + 模型参数，对应一条出图管线。', `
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
                <div class="cps-meta-line">
                    <span>工作流：${workflow ? htmlValue(workflow.name) : '未绑定'}</span>
                    <span>固定词：${fixed ? htmlValue(fixed.name) : '未绑定'}</span>
                    <span>LoRA：${profile.loras?.length || 0} 个</span>
                </div>`)}

            ${this.settingsSection('connection', 'ComfyUI 连接', '数据刷新后，下面的模型与采样器下拉框会自动填充。', `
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
                </div>`)}

            ${this.settingsSection('models', '模型与采样覆盖', '这些是与工作流占位符对应的一套生成方案；切换档案会整套切换。', `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-model">模型文件</label>
                        <input id="cps-model" class="cps-input" list="cps-list-models" data-bind="profile.gen.model" data-bind-type="string" value="${htmlValue(profile.gen.model)}" placeholder="Checkpoint: 或 UNet: ...">
                        <span class="cps-help">同时兼容 Checkpoint 与 UNetLoader；显示前缀在注入时会自动去掉。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-sampler">采样方法</label>
                        <input id="cps-sampler" class="cps-input" list="cps-list-samplers" data-bind="profile.gen.sampler" data-bind-type="string" value="${htmlValue(profile.gen.sampler)}" placeholder="euler">
                    </div>
                    <div class="cps-field">
                        <label for="cps-scheduler">调度器</label>
                        <input id="cps-scheduler" class="cps-input" list="cps-list-schedulers" data-bind="profile.gen.scheduler" data-bind-type="string" value="${htmlValue(profile.gen.scheduler)}" placeholder="normal">
                    </div>
                    <div class="cps-field">
                        <label for="cps-vae">VAE</label>
                        <input id="cps-vae" class="cps-input" list="cps-list-vaes" data-bind="profile.gen.vae" data-bind-type="string" value="${htmlValue(profile.gen.vae)}" placeholder="Automatic 或具体 VAE 文件">
                    </div>
                    <div class="cps-field">
                        <label for="cps-clip">CLIP</label>
                        <input id="cps-clip" class="cps-input" list="cps-list-clips" data-bind="profile.gen.clip" data-bind-type="string" value="${htmlValue(profile.gen.clip)}" placeholder="CLIPLoader.clip_name">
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
                        <div class="cps-input-row">
                            <input id="cps-lora-search" class="cps-input" list="cps-list-loras" placeholder="可搜索，也可手动输入文件名" autocomplete="off">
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

            ${this.settingsSection('ai', 'AI 组词与翻译', '调用酒馆当前 LLM，或配置一个 OpenAI 兼容接口。使用外部接口时，聊天片段会离开本机。', `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-translation-provider">翻译/组词服务</label>
                        <select id="cps-translation-provider" class="cps-input cps-select" data-bind="translation.provider" data-bind-type="string">
                            <option value="llm" ${selectedValue(this.settings.translation.provider, 'llm')}>酒馆当前 LLM（generateQuietPrompt）</option>
                            <option value="api" ${selectedValue(this.settings.translation.provider, 'api')}>OpenAI 兼容接口</option>
                        </select>
                        <span class="cps-help">酒馆 LLM 已在连接设置里配置，不需要再填 Key。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-ai-chat-count">AI 读取最近聊天条数</label>
                        <input id="cps-ai-chat-count" class="cps-input" type="number" min="1" max="30" step="1" data-bind="ui.aiChatCount" data-bind-type="number" value="${htmlValue(this.uiState().aiChatCount || 6)}">
                    </div>
                </div>
                <div id="cps-translation-api-fields" class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-translation-url">翻译 API 地址</label>
                        <input id="cps-translation-url" class="cps-input" type="url" data-bind="translation.apiUrl" data-bind-type="string" value="${htmlValue(this.settings.translation.apiUrl)}" placeholder="http://127.0.0.1:8080/v1">
                    </div>
                    <div class="cps-field">
                        <label for="cps-translation-model">模型名</label>
                        <input id="cps-translation-model" class="cps-input" type="text" data-bind="translation.model" data-bind-type="string" value="${htmlValue(this.settings.translation.model)}" placeholder="gpt-4o-mini / qwen2.5:7b">
                    </div>
                    <div class="cps-field">
                        <label for="cps-translation-key">API Key（可选）</label>
                        <div class="cps-input-row">
                            <input id="cps-translation-key" class="cps-input" type="password" data-bind="translation.apiKey" data-bind-type="string" value="${htmlValue(this.settings.translation.apiKey)}" autocomplete="off">
                            <button type="button" class="cps-icon-btn" data-action="toggle-api-key" title="显示/隐藏 Key"><i class="fa-solid fa-eye"></i></button>
                        </div>
                        <span class="cps-help">Key 会以明文写入酒馆的 settings.json；不建议在共享实例中使用。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>免责声明</label>
                        <p class="cps-note">AI 组词会把聊天片段发送给所选服务。使用酒馆 LLM 时受酒馆连接与隐私策略约束；使用外部接口时由你自己负责该服务的隐私与费用。</p>
                    </div>
                </div>
                <div class="cps-field">
                    <label for="cps-translation-system">翻译系统提示词</label>
                    <textarea id="cps-translation-system" class="cps-input cps-textarea-sm" data-bind="translation.systemPrompt" data-bind-type="string">${htmlValue(this.settings.translation.systemPrompt)}</textarea>
                </div>
                <div class="cps-form-actions cps-form-actions-left">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="translation-test"><i class="fa-solid fa-flask"></i>测试翻译</button>
                    <span class="cps-meta">测试会把“一个女孩在雨中”翻译成英文标签。</span>
                </div>`)}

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

    datalistsHtml(caps) {
        return `
            <datalist id="cps-list-models">${datalistOptions(caps.models)}</datalist>
            <datalist id="cps-list-samplers">${datalistOptions(caps.samplers)}</datalist>
            <datalist id="cps-list-schedulers">${datalistOptions(caps.schedulers)}</datalist>
            <datalist id="cps-list-vaes">${datalistOptions(caps.vaes)}</datalist>
            <datalist id="cps-list-clips">${datalistOptions(caps.clips)}</datalist>
            <datalist id="cps-list-loras">${datalistOptions(caps.loras)}</datalist>`;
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
        if (event.target.closest?.('[data-batch-tag], .cps-batch-check')) return;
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
            'export-data': '导出失败',
            'import-data': '导入失败',
            'workflow-save': '保存工作流失败',
            'workflow-import': '导入工作流失败',
            'batch-import-run': '批量导入失败',
            'fixed-write-triggers': '触发器保存失败',
            'history-send': '发送到聊天失败',
            'result-send-chat': '发送到聊天失败',
        };
        return titles[action] || '操作失败';
    }

    onRootInput(event) {
        const target = event.target;
        if (target.id === 'cps-editor-text') {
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
        if (target.id === 'cps-workflow-json') {
            this.workflowDirty = true;
            const dirty = this.root.querySelector('#cps-workflow-dirty');
            if (dirty) dirty.textContent = '有未保存修改';
            this.validateWorkflowDebounced();
            return;
        }
        if (target.matches?.('[data-bind]')) {
            if (target.type === 'checkbox' || target.type === 'file') return;
            this.applyDataBinding(target);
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
        } else if (path.startsWith('fixed.')) {
            const fixed = getActiveFixedPreset();
            if (!fixed) return;
            this.setObjectPath(fixed, path.slice('fixed.'.length), value);
            if (!fixed.triggers) fixed.triggers = { enabled: true, rules: [] };
        } else if (path.startsWith('translation.')) {
            this.setObjectPath(settings.translation, path.slice('translation.'.length), value);
        } else if (path.startsWith('ui.')) {
            this.setObjectPath(settings.ui, path.slice('ui.'.length), value);
        } else {
            return;
        }
        this.afterDataBinding(path, value, target);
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
            this.updateTranslationFieldsVisibility();
        } else if (path === 'ui.autoAddSearch') {
            this.renderLibraryControls();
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
    }

    async handleSelectAction(action, select) {
        if (action === 'profile-select') {
            const switched = await this.switchProfile(select.value);
            if (!switched) this.renderSettings({ preserveScroll: true });
            return;
        }
        if (action === 'workflow-select') {
            const switched = await this.switchWorkflow(select.value);
            if (!switched) this.renderSettings({ preserveScroll: true });
            return;
        }
        if (action === 'fixed-select') {
            setActiveFixedPreset(select.value);
            this.renderSettings({ preserveScroll: true });
            this.updateFixedTriggerBadge();
            return;
        }
        if (action === 'size-preset-apply') {
            const size = getSizePresets().find((item) => item.id === select.value);
            const profile = this.currentProfile();
            if (!profile) return;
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
                this.saveUi({ sidebarCollapsed: !this.uiState().sidebarCollapsed });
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
            case 'random-tag':
                return this.addRandomTags();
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

    addRandomTags() {
        if (!this.tags.length) {
            toast('标签库为空，先导入或添加标签。', 'warning');
            return;
        }
        const rules = getRandomRules();
        const result = randomPickTags(this.tags, rules, {
            avoidTags: this.editorTags.map((tag) => tag.text),
        });
        if (!result.picked.length) {
            toast('随机规则没有抽到标签。检查各分类的抽取数量，或先补充分类标签。', 'warning');
            return;
        }
        const added = this.addTagsToEditor(result.picked.map((tag) => tag.en));
        const hint = result.unresolvedMandatory.length
            ? `未找到必选标签：${result.unresolvedMandatory.join(', ')}`
            : '';
        toast(`随机加入 ${added} 个标签。`, 'success', { hint });
    }

    openRandomRulesDialog() {
        const rules = deepClone(getRandomRules());
        const rows = new Map();
        for (const rule of rules.categories || []) {
            if (rule?.categoryId) rows.set(rule.categoryId, { count: rule.count || 0, must: Boolean(rule.must) });
        }
        const modal = this.openAppDialog({
            title: '随机 Tag 规则',
            subtitle: '为每个分类设置抽取数量；勾选「必选」时该分类至少抽 1 个。',
            wide: true,
            body: `
                <div class="cps-random-rule-list">
                    ${this.categories.map((category) => {
        const rule = rows.get(category.id) || { count: 0, must: false };
        return `
                            <div class="cps-random-rule-row" data-category="${htmlValue(category.id)}">
                                <div><b>${htmlValue(category.name)}</b><span class="cps-meta">${this.tags.filter((tag) => tag.categoryId === category.id).length} 个标签</span></div>
                                <label class="cps-inline-field"><span>抽取</span><input class="cps-input cps-input-xs" type="number" min="0" max="20" step="1" value="${rule.count}" data-random-count></label>
                                <label class="cps-check"><input type="checkbox" data-random-must ${checkbox(rule.must)}><span>必选（至少 1 个）</span></label>
                            </div>`;
    }).join('')}
                </div>
                <div class="cps-settings-grid cps-settings-grid-2">
                    <label class="cps-field">
                        <span>必选标签（精确中英文名，逗号/换行分隔）</span>
                        <textarea class="cps-input cps-textarea-sm" id="cps-random-mandatory">${htmlValue(rules.mandatory)}</textarea>
                    </label>
                    <label class="cps-field">
                        <span>排除词（命中中文或英文时跳过）</span>
                        <textarea class="cps-input cps-textarea-sm" id="cps-random-exclude">${htmlValue(rules.exclude)}</textarea>
                    </label>
                </div>
                <p class="cps-note">随机结果会跳过编辑区已有的标签。抽取数量设为 0 且不勾选必选，表示这个分类不参与。</p>`,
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
        save.addEventListener('click', () => {
            const next = { categories: [], mandatory: '', exclude: '' };
            for (const row of modal.body.querySelectorAll('[data-category]')) {
                const categoryId = row.dataset.category;
                if (!categoryId) continue;
                const count = Number(row.querySelector('[data-random-count]')?.value) || 0;
                const must = Boolean(row.querySelector('[data-random-must]')?.checked);
                if (count > 0 || must) {
                    next.categories.push({ categoryId, count: Math.max(0, Math.min(20, count)), must });
                }
            }
            next.mandatory = modal.body.querySelector('#cps-random-mandatory')?.value || '';
            next.exclude = modal.body.querySelector('#cps-random-exclude')?.value || '';
            saveRandomRules(next);
            modal.close();
            toast('随机 Tag 规则已保存。', 'success');
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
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
            return translateTagList(cjkTags.map((tag) => tag.text), config);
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
        const result = await this.withBusy('翻译中文标签', () => translateTextToTags(text, config));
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
        const result = await this.withBusy('翻译固定提示词', () => translateTextToTags(value, config));
        fixed[kind] = result.tags.join(', ');
        saveSettingsSoon();
        saveFixedPreset(fixed.id, { [kind]: fixed[kind] });
        const textarea = this.root?.querySelector(`#cps-fixed-${kind}`);
        if (textarea) textarea.value = fixed[kind];
        toast('固定提示词已翻译并写入。', 'success');
    }

    async testTranslation() {
        const config = getTranslationSettings();
        const result = await this.withBusy('测试翻译接口', () => translateTextToTags('一个女孩在雨中', config));
        toast(`翻译测试成功：${result.tags.join(', ')}`, 'success');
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
                            <input id="cps-rule-lora" class="cps-input" list="cps-rule-lora-list" placeholder="LoRA 文件名">
                            <datalist id="cps-rule-lora-list">${datalistOptions(uniqueLoras)}</datalist>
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
        let selected = [];
        const modal = this.openAppDialog({
            title: 'AI 辅助组词',
            subtitle: '读取最近聊天，只从你已有标签库中挑选，不会凭空生成新 Tag。',
            wide: true,
            body: `
                <div class="cps-ai-dialog">
                    <div class="cps-ai-toolbar">
                        <div class="cps-inline-field"><span>读取最近</span><input id="cps-ai-count" class="cps-input cps-input-xs" type="number" min="1" max="30" step="1" value="${htmlValue(count)}"><span>条</span></div>
                        <span class="cps-meta">当前角色：${htmlValue(features.characterName)} · ${features.hasQuietPrompt ? '酒馆 LLM 可用' : '未检测到 generateQuietPrompt'}</span>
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
            if (!features.hasQuietPrompt) {
                toast('当前酒馆没有可用的 generateQuietPrompt。请先连接 LLM。', 'error');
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

    async generate() {
        await this.boot();
        this.lastError = '';
        this.liveProgress.error = false;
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
        if (!this.editorTags.length && !fixedSnapshot.pre && !fixedSnapshot.post) {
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
        const rawSeed = Number(gen.seed);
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

        const characterName = getCharacterName();
        const triggerResult = evaluateTriggers(fixedSnapshot.triggers, {
            chatText: getLatestChatMessageText(),
            editorText: this.editorText,
            characterName,
        });
        const editorTagsForGeneration = parsePrompt(triggerResult.replacedEditorText || this.editorText);
        const enabledLoris = (profileSnapshot.loras || []).map((lora) => ({ ...lora }));
        const loraWarnings = [];
        for (const name of triggerResult.enableLoraNames || []) {
            const match = enabledLoris.find((lora) => lora.name === name || normalizeTagKey(lora.name) === normalizeTagKey(name));
            if (match) match.enabled = true;
            else loraWarnings.push(`触发器想启用 LoRA「${name}」，但当前档案的 LoRA 列表里没有它。`);
        }
        const loras = enabledLoris.filter((lora) => lora.enabled !== false && String(lora.name || '').trim());
        const plan = planLoraApplication(workflow, loras);
        if (plan.error) loraWarnings.push(plan.error);
        const usageForLora = usage;
        let lorasText = '';
        let extraPromptLoraTags = [];
        const overflowSyntax = (plan.overflowLoras || []).map((lora) => buildLoraSyntax(lora));
        if (usageForLora.has('%loras%')) {
            lorasText = overflowSyntax.join(', ');
        } else if (profileSnapshot.fallbackPromptLoras) {
            extraPromptLoraTags = overflowSyntax;
        } else if (plan.overflowLoras?.length) {
            throw new Error(`有 ${plan.overflowLoras.length} 个 LoRA 没有足够的 LoRALoader 节点，且「节点不够时拼入提示词」已关闭。`);
        }

        const assembled = assemblePrompts({
            fixedPreset: fixedSnapshot,
            editorTags: editorTagsForGeneration,
            loras,
            triggerResult,
            extraPromptLoraTags,
            fixLoraSyntax: profileSnapshot.fixLoraSyntax,
        });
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
                    images.push({ ...info, blob, mime: blob.type || 'image/png' });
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
                images: images.map((image) => ({
                    filename: image.filename,
                    subfolder: image.subfolder,
                    type: image.type,
                    mime: image.mime,
                    blob: image.blob,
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
            .then((result) => this.onGenerationSuccess(result))
            .catch((error) => this.onGenerationError(error));
        toast('任务已加入出图队列。', 'info', {
            hint: `seed ${seedInfo.seed} · 队列上限 ${this.queue.concurrency}`,
        });
    }

    onGenerationSuccess(result) {
        if (!result.historyError) this.historyCount += 1;
        this.liveProgress = { stage: '出图完成', percent: 100, active: false, error: false, aborted: false };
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
        this.updateProgressUI();
        this.updateStorageCountsUI();
        const warning = result.historyError
            ? `历史记录未保存：${result.historyError}`
            : result.imagesDropped
                ? '图片因浏览器存储配额被省略，本次预览仍可用。'
                : '';
        toast(`出图完成 · seed ${result.seed} · ${formatDuration(result.durationMs)}`, 'success', { hint: warning });
        setUiState({ previewCollapsed: false });
        this.applyShellState();
        if (this.uiState().activeTab === 'workbench') {
            this.root?.querySelector('#cps-preview-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    onGenerationError(error) {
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
            this.setBusy(false, '读取历史记录');
            return;
        } finally {
            this.setBusy(false, '读取历史记录');
        }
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
        const modal = this.openAppDialog({
            title: '生图历史',
            subtitle: `${records.length} 条记录 · 图片缓存保存在当前浏览器的 IndexedDB`,
            wide: true,
            onClose: () => {
                revoke();
                if (this.historyModal === modal) this.historyModal = null;
            },
            body: records.length
                ? `<div class="cps-history-grid"></div>`
                : `<div class="cps-preview-empty"><div class="cps-preview-empty-mark"><i class="fa-solid fa-clock-rotate-left"></i></div><div><b>还没有生图历史</b><p>成功出图后会自动保存提示词、参数、种子和图片缩略图。</p></div></div>`,
        });
        this.historyModal = modal;
        if (records.length) {
            const grid = modal.body.querySelector('.cps-history-grid');
            grid.innerHTML = records.map((record, index) => {
                let url = '';
                if (record.images?.[0]?.blob) {
                    try {
                        url = URL.createObjectURL(record.images[0].blob);
                        urls.push(url);
                    } catch {
                        url = '';
                    }
                }
                return `
                    <button type="button" class="cps-history-card" data-history-id="${htmlValue(record.id)}">
                        <div class="cps-history-thumb">
                            ${url ? `<img src="${htmlValue(url)}" alt="历史图片" loading="lazy">` : '<span><i class="fa-solid fa-image-slash"></i>无图片缓存</span>'}
                        </div>
                        <div class="cps-history-copy">
                            <b>${htmlValue(record.workflowName || '出图')} · seed ${htmlValue(record.seed)}</b>
                            <span class="cps-meta">${htmlValue(formatDateTime(record.createdAt))} · ${htmlValue(formatDuration(record.durationMs))} · ${htmlValue(record.profileName || '')}</span>
                            <span class="cps-history-prompt">${htmlValue(String(record.positive || '').slice(0, 100))}</span>
                        </div>
                    </button>`;
            }).join('');
            grid.addEventListener('click', (event) => {
                const card = event.target.closest('[data-history-id]');
                if (!card) return;
                const record = records.find((item) => item.id === card.dataset.historyId);
                if (record) this.openHistoryDetail(record);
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

    openHistoryDetail(record) {
        let imageUrl = '';
        const first = record.images?.[0];
        if (first?.blob) {
            try {
                imageUrl = URL.createObjectURL(first.blob);
            } catch {
                imageUrl = '';
            }
        }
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
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions cps-form-actions-left';
        const reuse = document.createElement('button');
        reuse.type = 'button';
        reuse.className = 'cps-btn cps-btn-primary';
        reuse.innerHTML = '<i class="fa-solid fa-rotate-right"></i>复现参数';
        reuse.addEventListener('click', async () => {
            await this.reuseHistoryRecord(record);
            modal.close();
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
        footer.append(reuse, send, download, remove, close);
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
            const [categories, tags, presets] = await Promise.all([getCategories(), getTags(), getPromptPresets()]);
            this.categories = categories;
            this.tags = tags;
            this.presets = presets;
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
