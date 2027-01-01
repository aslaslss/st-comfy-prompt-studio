/**
 * Character & wardrobe extraction wizard mixin for PromptStudioApp.
 *
 * Reads SillyTavern worldbooks, shujuku database tables, or imported JSON
 * files, runs LLM extraction into a reviewable preview, and saves selected
 * characters and outfits to IndexedDB. Mixed into PromptStudioApp.prototype
 * via Object.assign.
 */
import {
    getExtractPrefs,
    saveExtractPrefs,
    getEngineRules,
    normalizeDedupConfig,
    DEDUP_PRESET_THRESHOLDS,
} from '../profileManager.js';
import { getCurrentChatKey } from '../chatScope.js';
import {
    getMeta,
    setMeta,
    saveCharacters,
    saveOutfits,
    saveOutfitCombo,
    savePosePreset,
    saveScenePreset,
    saveFullCombo,
} from '../db.js';
import {
    DEFAULT_DEDUP_SWITCHES,
    normalizeDedupSwitches,
    normalizeDedupSig,
    extractHeuristicDedupSig,
    formatDedupSigCompact,
    evaluatePresetDuplicate,
    normalizeTagUsageLedger,
    sampleTagsSoftWeighted,
    recordTagUsageLedger,
    buildPairAvoidanceHints,
    tagLedgerKey,
    isTagScanned,
    recordScannedTags,
    clearScannedTags,
} from '../dedupEngine.js';
import {
    getActiveStCardInfo,
    getRecentChatExcerpt,
    getSTContext,
    requestAiCompletion,
    describeAiRoute,
    resolveFeatureAiRoute,
} from '../stIntegration.js';
import {
    OUTFIT_PARTS,
    OUTFIT_PART_IDS,
    OUTFIT_COMBO_CATEGORIES,
    normalizeOutfitComboCategory,
    inferOutfitComboCategory,
    CHARACTER_GENDERS,
    CHARACTER_RACE_CATEGORIES,
    CHARACTER_NONHUMAN_RACE_IDS,
    genderLabel,
    normalizeGender,
    normalizeCharacter,
    normalizeOutfit,
    mergeCharacterWithExisting,
    makeWardrobeId,
    classifyOutfitPart,
} from '../wardrobe.js';
import {
    EXTRACT_STYLES,
    EXTRACT_MODES,
    EXTRACT_TYPES,
    EXTRACT_TYPE_IDS,
    normalizeExtractTypes,
    getExtractStyle,
    normalizeExtractMode,
    buildExtractSystemPrompt,
    buildExtractUserPrompt,
    parseExtractionResponse,
    buildOutfitCatalog,
    findOutfitDuplicate,
    outfitPromptSimilarity,
    normalizeOutfitName,
    groupTagsByCategory,
    planTagBatchExtraction,
    sampleBalancedTagsForBatch,
    extractConsumedTagTokens,
    buildExistingPresetFingerprints,
    buildTagBatchSystemPrompt,
    buildTagBatchUserPrompt,
    detectBatchDuplicates,
    generateShortAlias,
    matchSourceTagsFromPrompt,
    POSE_CATEGORY_DEFS,
    SCENE_CATEGORY_DEFS,
    inferPoseCategory,
    inferPoseActorScope,
    inferSceneCategory,
    normalizeCategoryPlan,
    EXTRACT_JAILBREAK_PRESETS,
    resolveExtractJailbreakPrompt,
    applyExtractJailbreakToPrompts,
} from '../extractPrompts.js';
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
    resolveColumnState,
    columnOverrideKey,
    tableRowCount,
} from '../loreDatabaseAdapter.js';
import { toast, pickFile } from '../uiKit.js';
import {
    truncateText,
    appearanceHasClothing,
    worldSourceLabel,
    htmlValue,
    selectedValue,
} from './helpers.js';

export const extractWizardMethods = {
    openExtractWizard() {
        if (this.extractState && this.extractState.modal) return;
        const namesInfo = collectWorldInfoNames(getSTContext());
        const prefs = getExtractPrefs();
        const savedWorld = prefs.worldbook.selectedWorld && namesInfo.names.some((item) => item.name === prefs.worldbook.selectedWorld)
            ? prefs.worldbook.selectedWorld
            : (namesInfo.names[0]?.name || '');
        const initialTypes = normalizeExtractTypes(prefs.types, { mode: normalizeExtractMode(prefs.mode) });
        const existing = this.extractSession;
        const resumable = Boolean(existing);
        const pendingSnap = !resumable && this.pendingExtractPreviewSnapshot && this.previewTotalCount(this.pendingExtractPreviewSnapshot.preview) > 0
            ? this.pendingExtractPreviewSnapshot
            : null;
        const dedupConfig = normalizeDedupConfig(prefs.dedupConfig);
        let state;
        if (resumable) {
            // v1.12.0: restore the background/running or pending-apply session instead of starting from scratch.
            state = existing;
            state.prefs = prefs;
            state.dedupConfig = normalizeDedupConfig(state.dedupConfig || prefs.dedupConfig);
            state.wiNames = namesInfo.names;
            if (!state.wiSelectedWorld && savedWorld) state.wiSelectedWorld = savedWorld;
        } else {
            state = {
                source: ['worldbook', 'shujuku', 'file', 'tags'].includes(prefs.source) ? prefs.source : 'worldbook',
                wiNames: namesInfo.names,
                wiSelectedWorld: savedWorld,
                wiEntries: [],
                wiSelectedUids: new Set(),
                wiQuery: '',
                wiLoading: false,
                wiMessage: namesInfo.names.length ? '' : '当前没有检测到已绑定或全局启用的酒馆世界书。可以切换到「龙血玄黄·数据库」「从 Tag 提取」或导入数据库 JSON 文件。',
                tables: [],
                shujukuInfo: '',
                shujukuLoading: false,
                shujukuError: '',
                shujukuQuery: '',
                expandedTableIds: new Set(),
                selectedTableIds: new Set(),
                selectedRows: null,
                fileName: '',
                tagSourceMode: ['library', 'current', 'preset', 'paste'].includes(prefs.tagSourceMode) ? prefs.tagSourceMode : 'library',
                tagLibraryQuery: '',
                tagCategoryId: 'all',
                tagShowBulkCats: false,
                tagRandomCount: Number.isFinite(Number(prefs.tagRandomCount)) ? Math.max(1, Math.min(5000, Math.round(Number(prefs.tagRandomCount)))) : 50,
                tagTargetPerType: Number.isFinite(Number(prefs.tagTargetPerType)) ? Math.max(1, Math.min(100, Math.round(Number(prefs.tagTargetPerType)))) : 5,
                manualBatches: Number.isFinite(Number(prefs.manualBatches)) ? Math.max(0, Math.min(25, Math.round(Number(prefs.manualBatches)))) : 0,
                manualTagLimit: Number.isFinite(Number(prefs.manualTagLimit)) ? Number(prefs.manualTagLimit) : 0,
                tagPickedIds: new Set(),
                tagPresetId: '',
                tagPastedText: '',
                batchProgress: null,
                batchAbortRequested: false,
                streamProgress: null,
                diagnostics: null,
                estimatedInputTokens: 0,
                tagAvoidOverused: prefs.tagAvoidOverused !== false,
                tagDedupMode: ['soft', 'skip_used', 'skip_scanned', 'off'].includes(prefs.tagDedupMode)
                    ? prefs.tagDedupMode
                    : (prefs.tagAvoidOverused === false ? 'off' : 'soft'),
                tagHideScanned: prefs.tagHideScanned === true,
                dedupSwitches: normalizeDedupSwitches(prefs.dedupSwitches),
                dedupConfig,
                ...normalizeCategoryPlan(prefs),
                previewHideDup: Boolean(dedupConfig.hideDupPreview),
                tagUsageLedger: normalizeTagUsageLedger(null),
                genderFilter: prefs.genderFilter,
                style: pendingSnap?.style || prefs.style,
                splitSetParts: prefs.splitSetParts,
                excludeLongText: prefs.excludeLongText,
                mode: normalizeExtractMode(pendingSnap?.mode || prefs.mode),
                types: pendingSnap?.types ? normalizeExtractTypes(pendingSnap.types, { mode: normalizeExtractMode(pendingSnap.mode || prefs.mode) }) : initialTypes,
                attachRecent: prefs.attachRecent === true,
                attachCount: Number.isFinite(Number(prefs.attachCount)) ? Number(prefs.attachCount) : 3,
                columnOverrides: { ...(prefs.shujuku?.columnOverrides || {}) },
                advancedOpen: false,
                systemPromptOverride: '',
                jailbreakEnabled: prefs.jailbreakEnabled !== false,
                jailbreakPresetId: ['global', 'standard_nsfw', 'strong_override', 'custom'].includes(prefs.jailbreakPresetId) ? prefs.jailbreakPresetId : 'global',
                jailbreakCustomPrompt: String(prefs.jailbreakCustomPrompt ?? ''),
                sendGeminiSafetyNone: prefs.sendGeminiSafetyNone !== false,
                jailbreakEditorOpen: false,
                failedBatches: [],
                lastBatchMeta: null,
                preview: pendingSnap?.preview || null,
                running: false,
                error: '',
                abortController: null,
                cancelRequested: false,
                prefs,
            };
            if (pendingSnap?.source && ['worldbook', 'shujuku', 'tags', 'file'].includes(pendingSnap.source)) {
                state.source = pendingSnap.source;
            }
            this.extractSession = state;
            this.restoreExtractDraftSelection(state).catch(() => {});
        }
        const modal = this.openAppDialog({
            title: '智能提取预设',
            subtitle: '4 大数据源（酒馆世界书 / 数据库 shujuku / 从 Tag 提取 / JSON 纯文本）× 6 大预设类型，AI 结构化拆解后预览勾选再入库。',
            wide: true,
            extraClass: 'cps-extract-dialog',
            onClose: () => {
                // v1.12.0: closing the dialog never aborts background extraction or drops pending preview results.
                if (state.modal === modal) state.modal = null;
                if (this.extractState === state) this.extractState = null;
                this.updateExtractButtonStatus?.();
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
                        <button type="button" class="cps-source-tab" data-xaction="source" data-source="tags" title="从 Tag 提取：编辑区 / 标签库 / 文本预设 / 手动粘贴"><i class="fa-solid fa-tags"></i><span class="cps-source-tab-text">从 Tag 提取</span><span class="cps-source-tab-short">从Tag</span></button>
                        <button type="button" class="cps-source-tab" data-xaction="source" data-source="file" title="导入数据库 JSON 文件 / 纯文本"><i class="fa-solid fa-file-import"></i><span class="cps-source-tab-text">JSON / 纯文本</span><span class="cps-source-tab-short">JSON</span></button>
                    </div>
                    <section class="cps-extract-section" id="cps-x-source"></section>
                    <section class="cps-extract-section" id="cps-x-config"></section>
                    <section class="cps-extract-section" id="cps-x-preview"></section>
                </div>`,
        });
        state.modal = modal;
        this.extractState = state;
        getMeta('tagUsageLedger').then((raw) => {
            if (this.extractSession !== state) return;
            state.tagUsageLedger = normalizeTagUsageLedger(raw);
            if (state.modal && state.source === 'tags' && state.tagSourceMode === 'library') {
                this.renderExtractTagLibrary(state);
            }
        }).catch(() => {});
        const headWrap = modal.dialog.querySelector('.cps-dialog-title-wrap');
        if (headWrap) {
            const routeText = describeAiRoute(null, 'extractWardrobe').text.replace(/^当前 AI：/, '');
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
                this.handleExtractFieldInput(target.dataset.xfield, target, { commit: true });
            } else if (target.matches?.('[data-xfield]') && target.tagName === 'INPUT') {
                const field = target.dataset.xfield;
                if (field === 'target-per-type' || field === 'manual-batches' || field === 'tag-rand-count' || field === 'attach-count') {
                    this.handleExtractFieldInput(field, target, { commit: true });
                }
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
            } else if (target.id === 'cps-x-tag-search') {
                state.tagLibraryQuery = target.value;
                this.renderExtractTagLibrary(state);
            } else if (target.dataset?.xfield) {
                this.handleExtractFieldInput(target.dataset.xfield, target);
            }
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions cps-extract-actions';
        footer.innerHTML = `
            <span class="cps-meta" id="cps-x-footer-hint"></span>
            <button type="button" class="cps-btn cps-btn-ghost" data-xfooter="background" hidden><i class="fa-solid fa-window-minimize"></i>后台继续</button>
            <button type="button" class="cps-btn cps-btn-danger-soft" data-xfooter="cancel" hidden><i class="fa-solid fa-stop"></i>取消提取</button>
            <button type="button" class="cps-btn cps-btn-ghost" data-xfooter="close">关闭</button>
            <button type="button" class="cps-btn cps-btn-ghost" data-xfooter="clear" hidden><i class="fa-solid fa-trash-can"></i>清空结果</button>
            <button type="button" class="cps-btn cps-btn-primary" data-xfooter="run"><i class="fa-solid fa-wand-magic-sparkles"></i>生成预览</button>
            <button type="button" class="cps-btn cps-btn-primary" data-xfooter="apply" disabled><i class="fa-solid fa-floppy-disk"></i>确认入库</button>`;
        const detachModal = () => {
            if (state.modal === modal) state.modal = null;
            if (this.extractState === state) this.extractState = null;
        };
        footer.addEventListener('click', (event) => {
            const btn = event.target.closest?.('[data-xfooter]');
            if (!btn) return;
            const kind = btn.dataset.xfooter;
            if (kind === 'close') {
                detachModal();
                modal.close();
                this.updateExtractButtonStatus?.();
            } else if (kind === 'background') {
                detachModal();
                modal.close();
                toast('已转入后台继续提取，完成后会提示你查看并入库。', 'info');
                this.updateExtractButtonStatus?.();
            } else if (kind === 'clear') {
                this.clearExtractSession(state);
            } else if (kind === 'cancel') {
                this.cancelExtractRun(state);
            } else if (kind === 'run') this.runExtractPreview(state).catch((error) => this.reportError(error, '提取失败'));
            else if (kind === 'apply') this.applyExtractionResult(state).catch((error) => this.reportError(error, '入库失败'));
        });
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
        this.renderExtractModal(state);
        if (state.source === 'worldbook' && state.wiSelectedWorld && !state.wiEntries.length && !state.wiLoading) {
            this.extractLoadWorld(state.wiSelectedWorld).catch(() => {});
        } else if (state.source === 'shujuku' && (!state.tables.length || state.fileName) && !state.shujukuLoading) {
            this.extractLoadShujuku(state).catch(() => {});
        }
    },

    /* v1.12.0: persistent extraction session helpers (background continue + pending apply) */
    extractSessionStatus() {
        const session = this.extractSession;
        if (session?.running) {
            const bp = session.batchProgress;
            const total = Math.max(1, Number(bp?.total) || 1);
            const cur = Math.max(1, Math.min(total, Number(bp?.current) || 1));
            return { kind: 'running', text: total > 1 ? `提取中 ${cur}/${total}` : '提取中…' };
        }
        const pendingPreview = session?.preview || this.pendingExtractPreviewSnapshot?.preview || null;
        if (pendingPreview) {
            const total = this.previewTotalCount(pendingPreview);
            if (total > 0) return { kind: 'pending', text: `待入库 (${total})` };
        }
        return { kind: 'idle', text: '' };
    },

    persistPendingExtractPreview(state, { immediate = false } = {}) {
        if (this._pendingExtractSaveTimer) {
            clearTimeout(this._pendingExtractSaveTimer);
            this._pendingExtractSaveTimer = null;
        }
        const total = this.previewTotalCount(state?.preview);
        if (!state?.preview || total <= 0) {
            this.pendingExtractPreviewSnapshot = null;
            setMeta('pendingExtractPreview', null).catch(() => {});
            this.updateExtractButtonStatus?.();
            return;
        }
        const snapshot = {
            preview: state.preview,
            source: state.source || 'worldbook',
            types: normalizeExtractTypes(state.types, { mode: state.mode }),
            style: state.style || 'moss',
            mode: normalizeExtractMode(state.mode),
            savedAt: Date.now(),
        };
        this.pendingExtractPreviewSnapshot = snapshot;
        this.updateExtractButtonStatus?.();
        const flush = () => {
            this._pendingExtractSaveTimer = null;
            setMeta('pendingExtractPreview', snapshot).catch(() => {});
        };
        if (immediate) flush();
        else this._pendingExtractSaveTimer = setTimeout(flush, 300);
    },

    clearPendingExtractPreview() {
        if (this._pendingExtractSaveTimer) {
            clearTimeout(this._pendingExtractSaveTimer);
            this._pendingExtractSaveTimer = null;
        }
        this.pendingExtractPreviewSnapshot = null;
        setMeta('pendingExtractPreview', null).catch(() => {});
        this.updateExtractButtonStatus?.();
    },

    async restorePendingExtractPreview() {
        try {
            const snap = await getMeta('pendingExtractPreview');
            if (snap && snap.preview && this.previewTotalCount(snap.preview) > 0) {
                this.pendingExtractPreviewSnapshot = snap;
                this.updateExtractButtonStatus?.();
                return snap;
            }
            this.pendingExtractPreviewSnapshot = null;
            return null;
        } catch {
            return null;
        }
    },

    extractButtonBadgeHtml() {
        const status = this.extractSessionStatus();
        if (status.kind === 'idle') return '';
        return `<span class="cps-extract-btn-badge is-${status.kind}" data-extract-badge>${htmlValue(status.text)}</span>`;
    },

    updateExtractButtonStatus() {
        const status = this.extractSessionStatus();
        const buttons = this.root?.querySelectorAll?.('.cps-wardrobe-extract-btn') || [];
        buttons.forEach((btn) => {
            let badge = btn.querySelector('[data-extract-badge]');
            if (status.kind === 'idle') {
                if (badge) {
                    badge.remove();
                }
                btn.classList.remove('has-extract-status');
                return;
            }
            if (!badge) {
                badge = document.createElement('span');
                badge.dataset.extractBadge = '';
                btn.appendChild(badge);
            }
            badge.className = `cps-extract-btn-badge is-${status.kind}`;
            badge.textContent = status.text;
            btn.classList.add('has-extract-status');
        });
    },

    clearExtractSession(state = null) {
        const target = state || this.extractSession;
        if (target?.running) {
            toast('提取仍在后台运行，请等待完成或使用「后台继续」查看进度。', 'info');
            return;
        }
        if (target && this.extractSession === target) this.extractSession = null;
        if (target && this.extractState === target) this.extractState = null;
        if (target) {
            target.preview = null;
            target.tagPickedIds = new Set();
            target.tagPastedText = '';
            const modal = target.modal;
            target.modal = null;
            modal?.close?.();
        }
        this.clearPendingExtractPreview();
        this.clearExtractDraftSelection();
        toast('已清空未入库的提取结果。', 'info');
    },

    cancelExtractRun(state) {
        if (!state || !state.running) return;
        state.batchAbortRequested = true;
        state.cancelRequested = true;
        try {
            state.abortController?.abort();
        } catch {
            // ignore abort errors
        }
        this.updateExtractFooter(state);
        toast('正在取消提取…', 'info');
    },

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
    },

    restoreExtractScroll(state, snapshot) {
        const modal = state?.modal;
        if (!modal || !snapshot) return;
        const tables = modal.body.querySelector('#cps-x-shujuku-tables');
        if (tables && snapshot.tables !== null && snapshot.tables !== undefined) tables.scrollTop = snapshot.tables;
        const world = modal.body.querySelector('#cps-x-wi-list');
        if (world && snapshot.world !== null && snapshot.world !== undefined) world.scrollTop = snapshot.world;
        if (snapshot.body !== null && snapshot.body !== undefined) modal.body.scrollTop = snapshot.body;
    },

    persistExtractPrefs(state) {
        if (!state) return;
        const dedupMode = ['soft', 'skip_used', 'skip_scanned', 'off'].includes(state.tagDedupMode)
            ? state.tagDedupMode
            : (state.tagAvoidOverused === false ? 'off' : 'soft');
        const prefs = {
            source: state.source,
            genderFilter: state.genderFilter,
            style: state.style,
            splitSetParts: Boolean(state.splitSetParts),
            excludeLongText: state.excludeLongText !== false,
            mode: normalizeExtractMode(state.mode),
            types: normalizeExtractTypes(state.types, { mode: state.mode }),
            attachRecent: state.attachRecent === true,
            attachCount: Number.isFinite(Number(state.attachCount)) ? Math.max(0, Math.min(20, Math.round(Number(state.attachCount)))) : 3,
            tagAvoidOverused: dedupMode !== 'off',
            tagDedupMode: dedupMode,
            tagHideScanned: state.tagHideScanned === true,
            tagSourceMode: ['library', 'current', 'preset', 'paste'].includes(state.tagSourceMode) ? state.tagSourceMode : 'library',
            tagRandomCount: Number.isFinite(Number(state.tagRandomCount)) ? Math.max(1, Math.min(5000, Math.round(Number(state.tagRandomCount)))) : 50,
            tagTargetPerType: Number.isFinite(Number(state.tagTargetPerType)) ? Math.max(1, Math.min(100, Math.round(Number(state.tagTargetPerType)))) : 5,
            manualBatches: Number.isFinite(Number(state.manualBatches)) ? Math.max(0, Math.min(25, Math.round(Number(state.manualBatches)))) : 0,
            manualTagLimit: Number.isFinite(Number(state.manualTagLimit)) ? Number(state.manualTagLimit) : 0,
            jailbreakEnabled: state.jailbreakEnabled !== false,
            jailbreakPresetId: ['global', 'standard_nsfw', 'strong_override', 'custom'].includes(state.jailbreakPresetId) ? state.jailbreakPresetId : 'global',
            jailbreakCustomPrompt: String(state.jailbreakCustomPrompt ?? ''),
            sendGeminiSafetyNone: state.sendGeminiSafetyNone !== false,
            dedupSwitches: normalizeDedupSwitches(state.dedupSwitches),
            dedupConfig: normalizeDedupConfig(state.dedupConfig),
            ...normalizeCategoryPlan(state),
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
    },

    persistExtractDraftSelection(state) {
        if (!state) return;
        if (this._extractDraftSaveTimer) {
            clearTimeout(this._extractDraftSaveTimer);
            this._extractDraftSaveTimer = null;
        }
        this._extractDraftSaveTimer = setTimeout(() => {
            this._extractDraftSaveTimer = null;
            const ids = state.tagPickedIds instanceof Set
                ? Array.from(state.tagPickedIds).map(String).slice(0, 20000)
                : [];
            const pasted = String(state.tagPastedText || '').slice(0, 200000);
            if (!ids.length && !pasted) {
                setMeta('extractDraftSelection', null).catch(() => {});
                return;
            }
            setMeta('extractDraftSelection', {
                tagPickedIds: ids,
                tagPastedText: pasted,
                savedAt: Date.now(),
            }).catch(() => {});
        }, 250);
    },

    clearExtractDraftSelection() {
        if (this._extractDraftSaveTimer) {
            clearTimeout(this._extractDraftSaveTimer);
            this._extractDraftSaveTimer = null;
        }
        setMeta('extractDraftSelection', null).catch(() => {});
    },

    async restoreExtractDraftSelection(state) {
        try {
            const raw = await getMeta('extractDraftSelection');
            if (!raw || typeof raw !== 'object') return;
            if (this.extractSession !== state) return;
            const ids = Array.isArray(raw.tagPickedIds) ? raw.tagPickedIds.map(String).slice(0, 20000) : [];
            const validIds = new Set((this.tags || []).map((tag) => String(tag.id)));
            const restored = ids.filter((id) => validIds.has(id));
            if (restored.length) {
                if (!(state.tagPickedIds instanceof Set)) state.tagPickedIds = new Set();
                for (const id of restored) state.tagPickedIds.add(id);
            }
            if (typeof raw.tagPastedText === 'string' && raw.tagPastedText) {
                state.tagPastedText = raw.tagPastedText;
            }
            if (state.modal) {
                if (state.source === 'tags' && state.tagSourceMode === 'library') {
                    this.renderExtractTagLibrary(state);
                }
                if (state.source === 'tags' && state.tagSourceMode === 'paste') {
                    const pasteArea = state.modal.body.querySelector('textarea[data-xfield="tag-paste"]');
                    if (pasteArea && pasteArea !== document.activeElement && pasteArea.value !== (state.tagPastedText || '')) {
                        pasteArea.value = state.tagPastedText || '';
                    }
                }
                this.updateExtractConfigStats?.(state);
            }
        } catch {
            // draft selection restore is best-effort
        }
    },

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
    },

    renderExtractModal(state) {
        const modal = state.modal;
        if (!modal || !modal.overlay.isConnected || modal.overlay.classList.contains('is-leaving')) return;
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
    },

    renderExtractConfig(state, { syncPreview = false } = {}) {
        const modal = state.modal;
        if (!modal || !modal.overlay.isConnected || modal.overlay.classList.contains('is-leaving')) return;
        const configEl = modal.body.querySelector('#cps-x-config');
        if (configEl) configEl.innerHTML = this.extractConfigHtml(state);
        if (syncPreview) {
            const previewEl = modal.body.querySelector('#cps-x-preview');
            if (previewEl) previewEl.innerHTML = this.extractPreviewHtml(state);
        }
        this.updateExtractFooter(state);
        this.updateAiRouteBadges();
    },

    renderExtractPreview(state) {
        const modal = state.modal;
        if (!modal || !modal.overlay.isConnected || modal.overlay.classList.contains('is-leaving')) return;
        const previewEl = modal.body.querySelector('#cps-x-preview');
        if (previewEl) previewEl.innerHTML = this.extractPreviewHtml(state);
        this.updateExtractFooter(state);
        this.updateAiRouteBadges();
    },

    previewCountsText(preview) {
        if (!preview) return '';
        const parts = [];
        const chars = (preview.characters || []).length;
        const outfits = (preview.outfits || []).length;
        const combos = (preview.outfitCombos || []).length;
        const scenes = (preview.scenes || []).length;
        const actions = (preview.actions || []).length;
        const fulls = (preview.fullCombos || []).length;
        if (chars) parts.push(`${chars} 个角色`);
        if (outfits) parts.push(`${outfits} 件独立服装`);
        if (combos) parts.push(`${combos} 个服装搭配`);
        if (scenes) parts.push(`${scenes} 个场景`);
        if (actions) parts.push(`${actions} 个动作`);
        if (fulls) parts.push(`${fulls} 个完整搭配`);
        return parts.join(' / ');
    },

    previewTotalCount(preview) {
        if (!preview) return 0;
        return ['characters', 'outfits', 'outfitCombos', 'scenes', 'actions', 'fullCombos']
            .reduce((sum, key) => sum + ((preview[key] || []).length), 0);
    },

    updateExtractFooter(state) {
        const modal = state.modal;
        if (!modal) return;
        const hint = modal.footer.querySelector('#cps-x-footer-hint');
        if (hint) {
            if (state.running) {
                const bp = state.batchProgress;
                const progressNote = bp && (bp.total || 1) > 1 ? `（第 ${bp.current || 1}/${bp.total} 批）` : '';
                hint.textContent = `正在调用 LLM 提取${progressNote}…可点「后台继续」关闭弹窗，提取不会中断`;
            } else if (state.preview) hint.textContent = `预览已生成：${this.previewCountsText(state.preview) || '无结果'}`;
            else {
                const info = this.computeExtractRows(state);
                hint.textContent = this.extractStatsText(state, info);
            }
        }
        const applyBtn = modal.footer.querySelector('[data-xfooter="apply"]');
        if (applyBtn) {
            applyBtn.disabled = !state.preview || state.running;
            applyBtn.hidden = Boolean(state.running);
        }
        const runBtn = modal.footer.querySelector('[data-xfooter="run"]');
        if (runBtn) {
            runBtn.disabled = state.running;
            runBtn.innerHTML = state.running ? '<i class="fa-solid fa-circle-notch cps-spin"></i>提取中…' : '<i class="fa-solid fa-wand-magic-sparkles"></i>生成预览';
        }
        const bgBtn = modal.footer.querySelector('[data-xfooter="background"]');
        if (bgBtn) bgBtn.hidden = !state.running;
        const cancelBtn = modal.footer.querySelector('[data-xfooter="cancel"]');
        if (cancelBtn) cancelBtn.hidden = !state.running;
        const closeBtn = modal.footer.querySelector('[data-xfooter="close"]');
        if (closeBtn) closeBtn.hidden = Boolean(state.running);
        const clearBtn = modal.footer.querySelector('[data-xfooter="clear"]');
        if (clearBtn) clearBtn.hidden = Boolean(state.running) || !state.preview;
        this.updateExtractButtonStatus?.();
    },

    filteredWorldEntries(state) {
        const needle = String(state.wiQuery || '').trim().toLowerCase();
        if (!needle) return state.wiEntries;
        return state.wiEntries.filter((entry) => `${entry.title || ''} ${(entry.keys || []).join(' ')} ${entry.content || ''}`.toLowerCase().includes(needle));
    },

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
    },

    renderExtractWorldList(state) {
        const modal = state.modal;
        if (!modal) return;
        const listEl = modal.body.querySelector('#cps-x-wi-list');
        const scrollTop = listEl ? listEl.scrollTop : 0;
        if (listEl) listEl.innerHTML = this.extractWorldListHtml(state);
        if (listEl) listEl.scrollTop = scrollTop;
        const countEl = modal.body.querySelector('#cps-x-wi-count');
        if (countEl) countEl.textContent = state.wiLoading ? '读取中…' : `已选 ${state.wiSelectedUids.size} / ${state.wiEntries.length} 条`;
    },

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
        if (state.source === 'tags') {
            return this.extractTagSourceHtml(state);
        }
        return '';
    },

    extractTagBuckets(state) {
        const rules = getEngineRules();
        const tags = this.tags || [];
        const cats = this.categories || [];
        const threshold = Number(rules.bulkCategoryThreshold) || 0;
        const cacheKey = `${tags.length}|${cats.length}|${threshold}`;
        if (state && state._cachedBuckets && state._cachedBucketsKey === cacheKey
            && state._cachedBucketsTagsRef === tags && state._cachedBucketsCatsRef === cats) {
            return state._cachedBuckets;
        }
        const buckets = groupTagsByCategory(tags, cats, threshold);
        if (state) {
            state._cachedBucketsKey = cacheKey;
            state._cachedBucketsTagsRef = tags;
            state._cachedBucketsCatsRef = cats;
            state._cachedBuckets = buckets;
        }
        return buckets;
    },

    extractTagSelectedSummaryText(state, buckets = null) {
        const picked = state.tagPickedIds || new Set();
        if (!picked.size) return '尚未勾选 Tag（可点上方分类胶囊 + 「全选本类」或「本类随机抽 N 个」快速建池）';
        const list = buckets || this.extractTagBuckets(state);
        const parts = [];
        for (const b of list) {
            let count = 0;
            for (const t of b.tags) {
                if (picked.has(t.id)) count += 1;
            }
            if (count > 0) parts.push(`${b.name} ${count}`);
        }
        return `已选 ${picked.size} 个 Tag${parts.length ? `：${parts.join(' · ')}` : ''}`;
    },

    extractTagSourceHtml(state) {
        const modes = [
            ['library', '从本地标签库勾选 / 搜索 Tag'],
            ['current', '读取当前编辑区 / 积木提示词'],
            ['preset', '点选已保存文本预设'],
            ['paste', '手动粘贴任意 Tag 列表 / 英文提示词'],
        ];
        const tabs = modes.map(([id, label]) => `<button type="button" class="cps-filter-chip ${state.tagSourceMode === id ? 'is-active' : ''}" data-xaction="tag-source-mode" data-value="${id}" aria-pressed="${state.tagSourceMode === id ? 'true' : 'false'}">${htmlValue(label)}</button>`).join('');
        let body = '';
        if (state.tagSourceMode === 'library') {
            const picked = state.tagPickedIds || new Set();
            const buckets = this.extractTagBuckets(state);
            const activeCatId = state.tagCategoryId || 'all';
            const catPills = this.extractTagCatPillsHtml(state, buckets);
            const randN = Math.max(1, Math.min(5000, Math.round(Number(state.tagRandomCount) || 50)));
            const randQuickChips = [30, 50, 100, 200].map((n) => `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs ${randN === n ? 'is-active' : ''}" data-xaction="tag-cat-rand-preset" data-count="${n}">${n}</button>`).join('');
            const activeBucket = buckets.find((b) => b.id === activeCatId);
            const catScopeLabel = activeBucket ? `「${activeBucket.name}」` : '当前筛选';
            body = `
                <div class="cps-extract-row">
                    <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-x-tag-search" class="cps-input" type="search" placeholder="搜索本地标签库（中文 / 英文）" value="${htmlValue(state.tagLibraryQuery)}" autocomplete="off"></div>
                    <span class="cps-meta" id="cps-x-tag-count">已选 ${picked.size} 个 Tag</span>
                </div>
                <div class="cps-x-cat-bar" id="cps-x-cat-bar" role="tablist" aria-label="标签分类">${catPills}</div>
                <div class="cps-x-cat-tools">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="tag-cat-pick-all"><i class="fa-solid fa-check-double"></i>全选${htmlValue(catScopeLabel)}</button>
                    <div class="cps-x-rand-group">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-xaction="tag-cat-pick-rand"><i class="fa-solid fa-dice"></i>本类随机抽 ${randN} 个</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="tag-all-cats-pick-rand" title="从除超大杂项外的每个常规分类各随机抽 ${randN} 个"><i class="fa-solid fa-layer-group"></i>各分类抽 ${randN} 个</button>
                        <span class="cps-x-rand-presets">${randQuickChips}</span>
                        <input type="number" min="1" max="5000" step="10" class="cps-input cps-input-sm cps-rand-num" data-xfield="tag-rand-count" value="${randN}" aria-label="本类随机抽取数量">
                        <label class="cps-inline-field cps-x-dedup-mode-field" title="避重模式：软降权保留百搭词 / 跳过已用过或已扫过的 Tag / 完全不避重">
                            <span>避重</span>
                            <select class="cps-input cps-select cps-select-sm" data-xfield="tag-dedup-mode" aria-label="Tag 避重模式">
                                <option value="soft" ${state.tagDedupMode === 'soft' || !state.tagDedupMode ? 'selected' : ''}>软降权避重（默认）</option>
                                <option value="skip_used" ${state.tagDedupMode === 'skip_used' ? 'selected' : ''}>跳过已用过 Tag</option>
                                <option value="skip_scanned" ${state.tagDedupMode === 'skip_scanned' ? 'selected' : ''}>跳过已扫过 Tag</option>
                                <option value="off" ${state.tagDedupMode === 'off' ? 'selected' : ''}>不避重</option>
                            </select>
                        </label>
                        <label class="cps-check cps-check-compact" title="列表里隐藏已经提取/扫描过的 Tag（关闭时已扫词条带「已扫」徽标）"><input type="checkbox" data-xcheck="tag-hide-scanned" ${state.tagHideScanned ? 'checked' : ''}><span>隐藏已扫 Tag</span></label>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="tag-pick-drop-scanned" title="从当前已选 Tag 中移除所有已扫过的"><i class="fa-solid fa-broom"></i>剔除已扫</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="tag-reset-scanned" title="重置已扫记录，让 Tag 重新进入可抽取池"><i class="fa-solid fa-rotate-left"></i>重置已扫</button>
                    </div>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="tag-cat-pick-clear">清空本类</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="tag-pick-clear">清空全部</button>
                </div>
                <div class="cps-x-tag-buckets-summary" id="cps-x-tag-buckets">${htmlValue(this.extractTagSelectedSummaryText(state, buckets))}</div>
                <div class="cps-extract-list cps-extract-tag-list" id="cps-x-tag-library">${this.extractTagLibraryHtml(state)}</div>`;
        } else if (state.tagSourceMode === 'preset') {
            const presets = Array.isArray(this.presets) ? this.presets : [];
            body = presets.length
                ? `<div class="cps-extract-list cps-extract-tag-list">${presets.map((preset) => {
                    const checked = state.tagPresetId === preset.id;
                    const text = String(preset.text || '');
                    return `<label class="cps-extract-check-row ${checked ? 'is-selected' : ''}">
                        <input type="checkbox" data-xcheck="tag-preset" data-id="${htmlValue(preset.id)}" ${checked ? 'checked' : ''}>
                        <span class="cps-extract-check-main">
                            <b>${htmlValue(preset.name || '未命名预设')}</b>
                            <span class="cps-extract-preview">${htmlValue(truncateText(text.replace(/\s+/g, ' '), 120))}</span>
                        </span>
                        <span class="cps-badge">${text.length} 字符</span>
                    </label>`;
                }).join('')}</div>`
                : '<div class="cps-inline-empty"><i class="fa-solid fa-bookmark"></i>还没有保存过文本预设。可以先在工作台保存预设，或改用「手动粘贴」。</div>';
        } else if (state.tagSourceMode === 'paste') {
            body = `<textarea id="cps-x-tag-paste" class="cps-input cps-code-editor" rows="6" spellcheck="false" data-xfield="tag-paste" placeholder="粘贴任意 Tag 列表或长段英文提示词，例如：1girl, silver hair, white blouse, standing by a window...">${htmlValue(state.tagPastedText || '')}</textarea>`;
        } else {
            const current = String(this.editorText || (typeof this.composeCurrentSlots === 'function' ? this.composeCurrentSlots() : '') || '').trim();
            body = `<div class="cps-extract-tag-current">${current
                ? `<span class="cps-meta">当前编辑区（${current.length} 字符）：</span><p>${htmlValue(truncateText(current.replace(/\s+/g, ' '), 600))}</p>`
                : '<div class="cps-inline-empty"><i class="fa-solid fa-pen-to-square"></i>当前编辑区为空。可以切换到「从本地标签库勾选」「点选文本预设」或「手动粘贴」。</div>'}</div>`;
        }
        return `
            <div class="cps-extract-tag-source">
                <div class="cps-extract-row cps-extract-tag-modes" role="group" aria-label="Tag 取词方式">${tabs}</div>
                ${body}
            </div>`;
    },

    filteredTagLibrary(state, { includeHiddenScanned = false } = {}) {
        const needle = String(state.tagLibraryQuery || '').trim().toLowerCase();
        const activeCat = state.tagCategoryId || 'all';
        let list = Array.isArray(this.tags) ? this.tags : [];
        if (activeCat && activeCat !== 'all') {
            if (activeCat === '__uncategorized__') {
                const catIds = new Set((this.categories || []).map((c) => c.id));
                list = list.filter((tag) => !catIds.has(tag.categoryId));
            } else {
                list = list.filter((tag) => tag.categoryId === activeCat);
            }
        }
        if (needle) {
            list = list.filter((tag) => `${tag.en || tag.tag || ''} ${tag.zh || tag.zhText || ''}`.toLowerCase().includes(needle));
        }
        if (state.tagHideScanned && !includeHiddenScanned) {
            const scannedMap = normalizeTagUsageLedger(state.tagUsageLedger).scanned || {};
            list = list.filter((tag) => !scannedMap[tagLedgerKey(tag)]);
        }
        return list;
    },

    extractTagLibraryHtml(state) {
        const list = this.filteredTagLibrary(state);
        if (!list.length) {
            const hiddenNote = state.tagHideScanned ? '（已开启「隐藏已扫 Tag」，可关闭或点「重置已扫」恢复）' : '';
            return `<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>没有匹配的 Tag。${hiddenNote}</div>`;
        }
        const picked = state.tagPickedIds || new Set();
        const scannedMap = normalizeTagUsageLedger(state.tagUsageLedger).scanned || {};
        return list.slice(0, 120).map((tag) => {
            const checked = picked.has(tag.id);
            const scanned = Boolean(scannedMap[tagLedgerKey(tag)]);
            const en = String(tag.en || tag.tag || '');
            const zh = String(tag.zh || tag.zhText || '');
            return `<label class="cps-extract-check-row ${checked ? 'is-selected' : ''} ${scanned ? 'is-scanned' : ''}">
                <input type="checkbox" data-xcheck="tag-pick" data-id="${htmlValue(tag.id)}" ${checked ? 'checked' : ''}>
                <span class="cps-extract-check-main">
                    <b>${htmlValue(en)}</b>
                    ${zh ? `<span class="cps-meta">${htmlValue(zh)}</span>` : ''}
                </span>
                ${scanned ? '<span class="cps-badge cps-tag-scanned-badge" title="该 Tag 已提取/扫描过">已扫</span>' : ''}
            </label>`;
        }).join('') + (list.length > 120 ? `<div class="cps-inline-empty cps-meta">当前分类共 ${list.length} 条，列表预览前 120 条（可直接点「全选本类」或「本类随机抽 N 个」批量操作全量）。</div>` : '');
    },

    extractTagCatPillsHtml(state, buckets = null) {
        const picked = state.tagPickedIds || new Set();
        const allBuckets = buckets || this.extractTagBuckets(state);
        const normalBuckets = allBuckets.filter((b) => !b.isBulk);
        const bulkBuckets = allBuckets.filter((b) => b.isBulk);
        const visibleBuckets = state.tagShowBulkCats ? allBuckets : normalBuckets;
        const scannedMap = normalizeTagUsageLedger(state.tagUsageLedger).scanned || {};
        const bucketScannedCounts = new Map();
        let totalAllTags = 0;
        let totalScanned = 0;
        for (const b of allBuckets) {
            const tags = b.tags || [];
            totalAllTags += tags.length;
            let sc = 0;
            for (const t of tags) {
                if (scannedMap[tagLedgerKey(t)]) sc += 1;
            }
            bucketScannedCounts.set(b.id, sc);
            totalScanned += sc;
        }
        const statsTitle = (total, scanned) => `总计 ${total} · 未扫 ${Math.max(0, total - scanned)} · 已扫 ${scanned}`;
        const activeCatId = state.tagCategoryId || 'all';
        return [
            `<button type="button" class="cps-filter-chip cps-x-cat-pill ${activeCatId === 'all' ? 'is-active' : ''}" data-xaction="tag-cat-select" data-cat="all" aria-pressed="${activeCatId === 'all' ? 'true' : 'false'}" title="${htmlValue(statsTitle(totalAllTags, totalScanned))}">全部 (${picked.size}/${totalAllTags})</button>`,
            ...visibleBuckets.map((b) => {
                let sel = 0;
                for (const t of b.tags) if (picked.has(t.id)) sel += 1;
                const isActive = activeCatId === b.id;
                const hasPicked = !isActive && sel > 0;
                const scanned = bucketScannedCounts.get(b.id) || 0;
                const title = `${b.isBulk ? '超大杂项分类 · ' : ''}${statsTitle(b.tags.length, scanned)}`;
                return `<button type="button" class="cps-filter-chip cps-x-cat-pill ${isActive ? 'is-active' : ''} ${hasPicked ? 'has-picked' : ''} ${b.isBulk ? 'is-bulk' : ''}" data-xaction="tag-cat-select" data-cat="${htmlValue(b.id)}" aria-pressed="${isActive ? 'true' : 'false'}" title="${htmlValue(title)}">${htmlValue(b.name)} (${sel}/${b.tags.length})</button>`;
            }),
            ...(bulkBuckets.length ? [`<button type="button" class="cps-filter-chip cps-x-cat-pill cps-x-cat-bulk-toggle" data-xaction="tag-toggle-bulk">${state.tagShowBulkCats ? '折叠超大杂项' : `+ 超大杂项 (${bulkBuckets.length} 类)`}</button>`] : []),
        ].join('');
    },

    renderExtractTagLibrary(state) {
        const modal = state.modal;
        if (!modal) return;
        const buckets = this.extractTagBuckets(state);
        const catBarEl = modal.body.querySelector('#cps-x-cat-bar');
        if (catBarEl) catBarEl.innerHTML = this.extractTagCatPillsHtml(state, buckets);
        const pickAllBtn = modal.body.querySelector('[data-xaction="tag-cat-pick-all"]');
        if (pickAllBtn) {
            const activeCatId = state.tagCategoryId || 'all';
            const activeBucket = buckets.find((b) => b.id === activeCatId);
            const catScopeLabel = activeBucket ? `「${activeBucket.name}」` : '当前筛选';
            pickAllBtn.innerHTML = `<i class="fa-solid fa-check-double"></i>全选${htmlValue(catScopeLabel)}`;
        }
        const listEl = modal.body.querySelector('#cps-x-tag-library');
        if (listEl) listEl.innerHTML = this.extractTagLibraryHtml(state);
        const countEl = modal.body.querySelector('#cps-x-tag-count');
        if (countEl) countEl.textContent = `已选 ${state.tagPickedIds ? state.tagPickedIds.size : 0} 个 Tag`;
        const summaryEl = modal.body.querySelector('#cps-x-tag-buckets');
        if (summaryEl) summaryEl.textContent = this.extractTagSelectedSummaryText(state, buckets);
    },

    filteredTables(state) {
        const needle = String(state.shujukuQuery || '').trim().toLowerCase();
        if (!needle) return state.tables;
        return state.tables.filter((table) => `${table.name || ''} ${(table.headers || []).join(' ')}`.toLowerCase().includes(needle));
    },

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
    },

    findExistingCharacter(name) {
        const key = normalizeOutfitName(name);
        if (!key) return null;
        return (this.characters || []).find((character) => normalizeOutfitName(character.name) === key) || null;
    },

    renderExtractTableList(state) {
        const modal = state.modal;
        if (!modal) return;
        const listEl = modal.body.querySelector('#cps-x-shujuku-tables');
        const scrollTop = listEl ? listEl.scrollTop : 0;
        if (listEl) listEl.innerHTML = this.extractTableListHtml(state);
        if (listEl) listEl.scrollTop = scrollTop;
        const countEl = modal.body.querySelector('#cps-x-table-count');
        if (countEl) countEl.textContent = `已选 ${state.selectedTableIds.size} 张表`;
    },

    extractOutfitCatalog(preferredNames = [], mode = null, types = null) {
        const resolvedTypes = Array.isArray(types) && types.length ? types : ((this.extractState || this.extractSession)?.types || null);
        if (resolvedTypes && resolvedTypes.length) {
            if (!resolvedTypes.includes('outfit') && !resolvedTypes.includes('outfitCombo')) return [];
        } else if (normalizeExtractMode(mode || (this.extractState || this.extractSession)?.mode) === 'characters') {
            return [];
        }
        try {
            return buildOutfitCatalog(this.outfits || [], { preferredNames: preferredNames || [], limit: 120 });
        } catch {
            return [];
        }
    },

    extractEstimatedInputTokens(state, info = null) {
        const resolved = info || this.computeExtractRows(state);
        if (state.source === 'tags') {
            const batchInfo = this.extractBatchPlan(state);
            const picked = Number(batchInfo?.pickedCount) || 0;
            const limit = Number(batchInfo?.plan?.batchTagLimit) || picked;
            const actualPerBatch = picked > 0 ? Math.min(picked, limit) : 0;
            const estChars = actualPerBatch > 0 ? Math.round(actualPerBatch * 18 + (resolved?.recent?.chars || 0)) : 0;
            return { tokens: Math.ceil(estChars / 2.2), picked, actualPerBatch, estChars };
        }
        const estChars = Number(resolved?.totalChars) || 0;
        return { tokens: Math.ceil(estChars / 2.2), picked: 0, actualPerBatch: 0, estChars };
    },

    extractTokenWarning(state, info = null) {
        const est = this.extractEstimatedInputTokens(state, info);
        const batchInfo = state.source === 'tags' ? this.extractBatchPlan(state) : null;
        const manualSingleBatch = Number(state.manualBatches) === 1 || Number(batchInfo?.plan?.manualBatches) === 1;
        const tagSingleBatch = state.source === 'tags' && est.picked > 1500 && manualSingleBatch;
        if (est.tokens > 15000 || tagSingleBatch) {
            return `⚠️ 单批估算约 ${est.tokens.toLocaleString('en-US')} tokens，过大输入易触发公益站限流或安全空回，建议减小「每批词池」或增加分批数`;
        }
        return '';
    },

    formatStreamProgress(progress) {
        if (!progress) return '';
        const contentChars = Number(progress.contentChars) || 0;
        const reasoningChars = Number(progress.reasoningChars) || 0;
        const totalChars = contentChars + reasoningChars;
        const stage = reasoningChars > 0 && contentChars === 0
            ? '思考中'
            : contentChars > 0
                ? (reasoningChars > 0 ? '思考中 / 正在输出 JSON' : '正在输出 JSON')
                : '等待响应';
        const elapsedSec = Math.max(0, Math.round((Number(progress.elapsedMs) || 0) / 1000));
        return `已接收 ${totalChars.toLocaleString('en-US')} 字（${stage}）· 已耗时 ${elapsedSec}s`;
    },

    extractAiHooks(state) {
        const base = this.aiHooks?.() || {};
        return {
            ...base,
            onStreamProgress: (progress) => {
                if (!progress) return;
                state.streamProgress = progress;
                if (!state.modal || !state.running) return;
                const el = state.modal.body?.querySelector('#cps-x-stream-progress');
                if (el) el.textContent = this.formatStreamProgress(progress);
            },
        };
    },

    buildExtractDiagnostics(state, error, cfg = null, startedAt = Date.now()) {
        const routeText = describeAiRoute(null, 'extractWardrobe').text.replace(/^当前 AI：/, '');
        return {
            route: routeText,
            stream: cfg?.stream !== false ? '开启（SSE）' : '关闭',
            elapsedMs: Math.max(0, Date.now() - (Number(startedAt) || Date.now())),
            estTokens: Number(state?.estimatedInputTokens) || 0,
            httpStatus: error?.status || '',
            code: error?.code || '',
            rawSnippet: String(error?.details || error?.message || '').slice(0, 300),
            hint: error?.hint || '',
        };
    },

    formatExtractErrorMessage(state, error) {
        let message = error?.message || String(error);
        if (error?.code === 'safety-blocked' && state?.jailbreakEnabled !== false && (state?.jailbreakPresetId || 'global') === 'standard_nsfw') {
            const hint = '建议：切换到「内置 B · 多轮 Prefill 结构锁」或减小单批词池后重试。';
            if (!message.includes(hint)) message += ` ${hint}`;
        }
        return message;
    },

    extractDiagnosticsHtml(diag) {
        if (!diag || typeof diag !== 'object') return '';
        const rows = [
            ['路由模型', diag.route || '—'],
            ['流式状态', diag.stream || '—'],
            ['耗时', diag.elapsedMs !== undefined ? `${(Number(diag.elapsedMs) / 1000).toFixed(1)}s` : '—'],
            ['估算输入 Token', diag.estTokens !== undefined ? `约 ${Number(diag.estTokens || 0).toLocaleString('en-US')} tokens` : '—'],
            ['HTTP 状态码', diag.httpStatus || '—'],
            ['错误码', diag.code || '—'],
            ['原始响应片段', diag.rawSnippet || '—'],
        ];
        return `<details class="cps-extract-diagnostic"><summary>查看诊断详情 ▾</summary><div class="cps-extract-diagnostic-body">${rows.map(([label, value]) => `<div class="cps-extract-diagnostic-row"><span class="cps-extract-diagnostic-label">${htmlValue(label)}</span><span class="cps-extract-diagnostic-value">${htmlValue(String(value ?? '—'))}</span></div>`).join('')}</div></details>`;
    },

    extractStatsText(state, info) {
        const recent = info?.recent || { count: 0, chars: 0 };
        const recentText = state.attachRecent ? ` · 附加正文 ${recent.count} 条（约 ${recent.chars} 字符）` : '';
        const genderText = info?.skipped?.gender ? ` · 已按性别跳过 ${info.skipped.gender} 行` : '';
        const tokenWarning = this.extractTokenWarning(state, info);
        const warningSuffix = tokenWarning ? ` · ${tokenWarning}` : '';
        if (state.source === 'tags') {
            const batchInfo = this.extractBatchPlan(state);
            const picked = Number(batchInfo?.pickedCount) || 0;
            const limit = Number(batchInfo?.plan?.batchTagLimit) || picked;
            const actualPerBatch = picked > 0 ? Math.min(picked, limit) : 0;
            const estChars = actualPerBatch > 0 ? Math.round(actualPerBatch * 18 + (info?.recent?.chars || 0)) : 0;
            if (picked > 0) {
                return `已选 ${picked} 个 Tag · 每批实际送入 ${actualPerBatch} 个 · 预计单批约 ${estChars} 字${recentText}${genderText}${warningSuffix}`;
            }
        }
        if (info?.rows?.length) return `将发送 ${info.rows.length} 条资料 · 约 ${info.totalChars} 字符${recentText}${genderText}${warningSuffix}`;
        if (state.attachRecent && recent.count) return `当前没有选中的资料，仅附加正文 ${recent.count} 条（约 ${recent.chars} 字符）${genderText}${warningSuffix}`;
        return `当前没有可发送的资料${genderText}`;
    },

    updateExtractConfigStats(state) {
        const modal = state?.modal;
        if (!modal) return;
        const info = this.computeExtractRows(state);
        const statsEl = modal.body.querySelector('#cps-x-stats');
        if (statsEl) {
            const statsText = this.extractStatsText(state, info);
            const textEl = statsEl.querySelector('#cps-x-stats-text');
            if (textEl) textEl.textContent = statsText;
            else statsEl.textContent = statsText;
            statsEl.classList.toggle('is-token-warning', Boolean(this.extractTokenWarning(state, info)));
        }
        this.updateExtractFooter(state);
    },

    extractCompatMode(types = []) {
        const list = Array.isArray(types) ? types : [];
        if (list.length === 1 && list[0] === 'character') return 'characters';
        if (list.length === 1 && list[0] === 'outfit') return 'outfits';
        return 'both';
    },

    extractTypeHint(types = []) {
        const set = new Set(Array.isArray(types) ? types : []);
        if (set.size === 1 && set.has('character')) return '只生成并入库人物，不触碰衣柜';
        if (set.size === 1 && set.has('outfit')) return '只生成并入库服装，不触碰角色库';
        if (set.size === 2 && set.has('character') && set.has('outfit')) return '同时提取人物与服装';
        if (!set.size) return '请至少勾选一种提取类型';
        return `将提取：${EXTRACT_TYPE_IDS.filter((id) => set.has(id)).map((id) => EXTRACT_TYPES.find((item) => item.id === id)?.label || id).join('、')}`;
    },

    extractBatchPlan(state) {
        const mode = normalizeExtractMode(state.mode);
        const types = normalizeExtractTypes(state.types, { mode });
        const targetPerType = Math.max(1, Math.min(100, Math.round(Number(state.tagTargetPerType) || 5)));
        const pickedCount = state.source === 'tags' && state.tagSourceMode === 'library' ? (state.tagPickedIds?.size || 0) : 0;
        const tagCount = state.source === 'tags'
            ? (pickedCount || this.extractTagSourceText(state).split(/[,，\n]/).filter((s) => s.trim()).length)
            : 0;
        const plan = state.source === 'tags'
            ? planTagBatchExtraction({
                tagCount,
                targetPerType,
                types,
                manualBatches: state.manualBatches,
                manualTagLimit: state.manualTagLimit,
            })
            : null;
        return { plan, pickedCount, tagCount, targetPerType, types };
    },

    extractBatchHintText(state, plan = null) {
        const info = this.extractBatchPlan(state);
        const p = plan || info.plan;
        if (!p) return '';
        const manual = Number(p.manualBatches) || 0;
        const modeLabel = manual === 1 ? '手动单批：' : (manual >= 2 ? `手动 ${p.batches} 批：` : '自动：');
        const base = p.useBatched
            ? `${modeLabel}分 ${p.batches} 批（每批约 ${p.perBatch} 套 / 每批词池 ${p.batchTagLimit} 个 Tag，反换皮防重）`
            : `${modeLabel}单批直接生成（每批词池 ${p.batchTagLimit} 个 Tag，支持核心指纹反换皮防重）`;
        const poolNote = info.tagCount > 0
            ? ` · 当前共选 ${info.tagCount} 个 Tag，每批实际送入 ${Math.min(info.tagCount, p.batchTagLimit)} 个`
            : '';
        return `${base}${poolNote}`;
    },

    extractConfigHtml(state) {
        const mode = normalizeExtractMode(state.mode);
        const types = normalizeExtractTypes(state.types, { mode });
        const typeSet = new Set(types);
        const info = this.computeExtractRows(state);
        const categoryPlan = normalizeCategoryPlan(state);
        let catalog = [];
        let promptValue = '';
        if (state.advancedOpen) {
            catalog = this.extractOutfitCatalog(info.rows.map((row) => row.name), mode, types);
            const builtPrompt = buildExtractSystemPrompt({ style: state.style, splitSetParts: state.splitSetParts, mode, types, existingOutfits: catalog, categoryPlan, countTarget: state.source === 'tags' ? (Number(state.tagTargetPerType) || 5) : 0 });
            promptValue = state.systemPromptOverride || builtPrompt;
        }
        const genderButtons = [['all', '全部'], ['female', '仅女性'], ['male', '仅男性']]
            .map(([id, label]) => `<button type="button" class="cps-filter-chip ${state.genderFilter === id ? 'is-active' : ''}" data-xaction="gender-filter" data-value="${id}" aria-pressed="${state.genderFilter === id ? 'true' : 'false'}">${label}</button>`)
            .join('');
        const typeButtons = EXTRACT_TYPES.map((item) => `<button type="button" class="cps-extract-type-btn ${typeSet.has(item.id) ? 'is-active' : ''}" data-xaction="extract-type" data-type="${item.id}" aria-pressed="${typeSet.has(item.id) ? 'true' : 'false'}" title="${htmlValue(item.hint)}">${htmlValue(item.label)}</button>`).join('');
        const modeButtons = EXTRACT_MODES.map((item) => {
            const active = item.id === 'characters'
                ? (typeSet.size === 1 && typeSet.has('character'))
                : item.id === 'outfits'
                    ? (typeSet.size === 1 && typeSet.has('outfit'))
                    : (typeSet.size === 2 && typeSet.has('character') && typeSet.has('outfit'));
            return `<button type="button" class="cps-extract-mode-btn ${active ? 'is-active' : ''}" data-xaction="extract-mode" data-value="${item.id}" aria-pressed="${active ? 'true' : 'false'}">${htmlValue(item.label)}</button>`;
        }).join('');
        const isNoCharCombo = typeSet.size === 4 && typeSet.has('outfitCombo') && typeSet.has('action') && typeSet.has('scene') && typeSet.has('fullCombo');
        const isActionScene = typeSet.size === 2 && typeSet.has('action') && typeSet.has('scene');
        const extraModeButtons = `
            <button type="button" class="cps-extract-mode-btn ${isNoCharCombo ? 'is-active' : ''}" data-xaction="extract-mode-preset" data-value="no-char-pack" aria-pressed="${isNoCharCombo ? 'true' : 'false'}">无人物搭配包</button>
            <button type="button" class="cps-extract-mode-btn ${isActionScene ? 'is-active' : ''}" data-xaction="extract-mode-preset" data-value="action-scene" aria-pressed="${isActionScene ? 'true' : 'false'}">表情动作 + 场景</button>
        `;
        const typeLabels = EXTRACT_TYPE_IDS.filter((id) => typeSet.has(id)).map((id) => EXTRACT_TYPES.find((item) => item.id === id)?.label || id).join(' + ') || '未选择';
        const modeHint = this.extractTypeHint(types);
        const styleCards = EXTRACT_STYLES.map((style) => `<label class="cps-style-option ${state.style === style.id ? 'is-active' : ''}">
            <input type="radio" name="cps-x-style" data-xcheck="style" value="${style.id}" ${state.style === style.id ? 'checked' : ''}>
            <b>${htmlValue(style.short)}</b><span>${htmlValue(style.description)}</span>
        </label>`).join('');
        const attachCount = Number.isFinite(Number(state.attachCount)) ? Math.max(0, Math.min(20, Math.round(Number(state.attachCount)))) : 3;
        const attachChips = [0, 3, 5, 10].map((count) => {
            const active = state.attachRecent ? attachCount === count : count === 0;
            return `<button type="button" class="cps-attach-chip ${active ? 'is-active' : ''}" data-xaction="attach-count" data-value="${count}" aria-pressed="${active ? 'true' : 'false'}">${count === 0 ? '不附带' : `${count}条`}</button>`;
        }).join('');
        const targetPerType = Math.max(1, Math.min(100, Math.round(Number(state.tagTargetPerType) || 5)));
        const targetChips = [3, 5, 10, 20, 30, 50].map((count) => {
            const active = targetPerType === count;
            return `<button type="button" class="cps-attach-chip ${active ? 'is-active' : ''}" data-xaction="extract-target-per-type" data-value="${count}" aria-pressed="${active ? 'true' : 'false'}">${count}套</button>`;
        }).join('');
        const batchInfo = state.source === 'tags' ? this.extractBatchPlan(state) : { plan: null, pickedCount: 0 };
        const batchPlan = batchInfo.plan;
        const manualBatches = Math.max(0, Math.min(25, Math.round(Number(state.manualBatches) || 0)));
        const manualTagLimit = Number.isFinite(Number(state.manualTagLimit)) ? Number(state.manualTagLimit) : 0;
        const batchChipDefs = [[0, '自动'], [1, '1批(单批)'], [2, '2批'], [3, '3批'], [4, '4批'], [5, '5批']];
        const batchChips = batchChipDefs.map(([value, label]) => `<button type="button" class="cps-batch-chip ${manualBatches === value ? 'is-active' : ''}" data-xaction="extract-batch-preset" data-value="${value}" aria-pressed="${manualBatches === value ? 'true' : 'false'}">${label}</button>`).join('');
        const limitOptions = [[0, '自动'], [120, '120'], [300, '300'], [500, '500'], [1000, '1000'], [2000, '2000'], [5000, '5000'], [-1, '全部已选（不截断）']];
        const extraLimitOption = manualTagLimit > 0 && !limitOptions.some(([v]) => v === manualTagLimit)
            ? `<option value="${manualTagLimit}" selected>${manualTagLimit}</option>`
            : '';
        const limitSelectOptions = limitOptions.map(([value, label]) => `<option value="${value}" ${manualTagLimit === value ? 'selected' : ''}>${label}</option>`).join('') + extraLimitOption;
        const dedupSw = normalizeDedupSwitches(state.dedupSwitches);
        const targetRowHtml = state.source === 'tags'
            ? `<div class="cps-extract-config-row cps-extract-target-row">
                    <span class="cps-extract-config-label">每类计划生成</span>
                    <div class="cps-attach-chips" role="group" aria-label="每类计划生成数量">${targetChips}</div>
                    <div class="cps-inline-field cps-attach-num"><span>数量</span><input type="number" min="1" max="100" step="1" class="cps-input cps-input-sm" data-xfield="target-per-type" value="${targetPerType}" aria-label="每类计划生成数量"></div>
                    <span class="cps-meta cps-extract-batch-hint">${htmlValue(this.extractBatchHintText(state, batchPlan))}</span>
                </div>
                <div class="cps-extract-config-row cps-extract-batch-row" role="group" aria-label="Tag 分批策略">
                    <span class="cps-extract-config-label">分批策略</span>
                    <div class="cps-batch-chips" role="group" aria-label="手动分批数快捷选择">${batchChips}</div>
                    <div class="cps-inline-field cps-attach-num"><span>批数</span><input type="number" min="0" max="25" step="1" class="cps-input cps-input-sm" data-xfield="manual-batches" value="${manualBatches}" placeholder="自动" aria-label="手动分批数（0 为自动，1~25 强制分批）" title="0 为自动分批；1 强制单批直出；2~25 严格拆分为对应批数"></div>
                    <label class="cps-inline-field cps-batch-limit-field" title="每批发送给模型的 Tag 词池上限；「全部已选」不截断">
                        <span>每批词池</span>
                        <select class="cps-input cps-select cps-select-sm" data-xfield="manual-tag-limit" aria-label="每批词池上限">${limitSelectOptions}</select>
                    </label>
                </div>
                <div class="cps-extract-config-row cps-dedup-switches" role="group" aria-label="反换皮判重开关">
                    <span class="cps-extract-config-label">反换皮判重</span>
                    <div class="cps-dedup-switch-grid">
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-xcheck="dedup-switch" data-key="sceneWeatherTime" ${dedupSw.sceneWeatherTime ? 'checked' : ''}><span>场景换天气/时段/光影判重</span></label>
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-xcheck="dedup-switch" data-key="actionExprFraming" ${dedupSw.actionExprFraming ? 'checked' : ''}><span>动作换表情/视线/景别判重</span></label>
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-xcheck="dedup-switch" data-key="outfitColorMaterial" ${dedupSw.outfitColorMaterial ? 'checked' : ''}><span>服装换颜色/材质/配饰判重</span></label>
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-xcheck="dedup-switch" data-key="characterExprMakeup" ${dedupSw.characterExprMakeup ? 'checked' : ''}><span>人物换表情/妆容判重</span></label>
                    </div>
                </div>`
            : '';
        const recent = info.recent || { count: 0, chars: 0 };
        const promptMeta = `当前：${EXTRACT_STYLES.find((style) => style.id === state.style)?.short || 'MOSS'} · ${typeLabels} · ${state.splitSetParts ? '拆分套装为散件' : '不拆分套装'}${catalog.length ? ` · 现有衣柜 ${catalog.length} 件防重` : ''}`;
        return `
            <div class="cps-extract-config">
                <div class="cps-extract-config-row cps-extract-types-row">
                    <span class="cps-extract-config-label">提取类型（可多选）</span>
                    <div class="cps-extract-type-seg" role="group" aria-label="提取类型">${typeButtons}
                        <button type="button" class="cps-extract-type-btn cps-extract-type-quick" data-xaction="extract-type-all" title="勾选全部 6 类">全选</button>
                        <button type="button" class="cps-extract-type-btn cps-extract-type-quick" data-xaction="extract-type-common" title="人物 + 服装单品 + 服装搭配">常用组合</button>
                    </div>
                </div>
                <div class="cps-extract-config-row cps-extract-mode-row">
                    <span class="cps-extract-config-label">快捷模式</span>
                    <div class="cps-extract-mode-seg" role="group" aria-label="提取模式">${modeButtons}${extraModeButtons}</div>
                    <span class="cps-meta cps-extract-mode-hint">${htmlValue(modeHint)}</span>
                </div>
                ${(() => {
                    if (!typeSet.has('action') && !typeSet.has('scene') && !typeSet.has('outfit') && !typeSet.has('outfitCombo') && !typeSet.has('character')) return '';
                    const modeDefs = [['auto', '智能自动'], ['even', '各类平均'], ['custom', '自选分类']];
                    const scopeDefs = [['all', '全部'], ['solo', '仅单人'], ['multi', '仅多人']];
                    const charRow = typeSet.has('character')
                        ? `<div class="cps-cat-plan-row">
                                <span class="cps-cat-plan-tag">人物</span>
                                <div class="cps-dedup-preset-seg">${modeDefs.map(([id, lbl]) => `<button type="button" class="cps-dedup-preset-btn ${categoryPlan.charRaceMode === id ? 'is-active' : ''}" data-xaction="char-race-mode" data-value="${id}" aria-pressed="${categoryPlan.charRaceMode === id ? 'true' : 'false'}">${lbl}</button>`).join('')}</div>
                                <label class="cps-check cps-check-compact cps-cat-nsfw-check"><input type="checkbox" data-xcheck="char-exclude-nonhuman" ${categoryPlan.charExcludeNonhuman ? 'checked' : ''}><span><i class="fa-solid fa-user-check" aria-hidden="true"></i> 去除异种（仅人类）</span></label>
                                ${categoryPlan.charRaceMode === 'custom' ? `<div class="cps-cat-pill-row">${CHARACTER_RACE_CATEGORIES.map((c) => {
                                    const disabled = categoryPlan.charExcludeNonhuman && CHARACTER_NONHUMAN_RACE_IDS.includes(c.id);
                                    const active = !disabled && categoryPlan.charCustomRaces.includes(c.id);
                                    return `<button type="button" class="cps-cat-pill ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}" data-xaction="char-custom-race" data-value="${c.id}" aria-pressed="${active ? 'true' : 'false'}" ${disabled ? 'disabled' : ''}>${htmlValue(c.label)}</button>`;
                                }).join('')}</div>` : ''}
                            </div>`
                        : '';
                    const outfitRow = (typeSet.has('outfit') || typeSet.has('outfitCombo'))
                        ? `<div class="cps-cat-plan-row">
                                <span class="cps-cat-plan-tag">服装</span>
                                <div class="cps-dedup-preset-seg">${modeDefs.map(([id, lbl]) => `<button type="button" class="cps-dedup-preset-btn ${categoryPlan.outfitCatMode === id ? 'is-active' : ''}" data-xaction="outfit-cat-mode" data-value="${id}" aria-pressed="${categoryPlan.outfitCatMode === id ? 'true' : 'false'}">${lbl}</button>`).join('')}</div>
                                ${categoryPlan.outfitCatMode !== 'custom' ? `<label class="cps-check cps-check-compact cps-cat-nsfw-check"><input type="checkbox" data-xcheck="outfit-cat-nsfw" ${categoryPlan.outfitCatIncludeNsfw ? 'checked' : ''}><span>含 NSFW / 情趣服装</span></label>` : ''}
                                ${categoryPlan.outfitCatMode === 'custom' ? `<div class="cps-cat-pill-row">${OUTFIT_PARTS.map((c) => `<button type="button" class="cps-cat-pill ${c.id === 'nsfw' ? 'is-nsfw' : ''} ${categoryPlan.outfitCustomCats.includes(c.id) ? 'is-active' : ''}" data-xaction="outfit-custom-cat" data-value="${c.id}" aria-pressed="${categoryPlan.outfitCustomCats.includes(c.id) ? 'true' : 'false'}">${htmlValue(c.label)}</button>`).join('')}</div>` : ''}
                            </div>`
                        : '';
                    const poseRow = typeSet.has('action')
                        ? `<div class="cps-cat-plan-row">
                                <span class="cps-cat-plan-tag">动作</span>
                                <div class="cps-dedup-preset-seg">${modeDefs.map(([id, lbl]) => `<button type="button" class="cps-dedup-preset-btn ${categoryPlan.poseCatMode === id ? 'is-active' : ''}" data-xaction="pose-cat-mode" data-value="${id}" aria-pressed="${categoryPlan.poseCatMode === id ? 'true' : 'false'}">${lbl}</button>`).join('')}</div>
                                <span class="cps-cat-plan-tag cps-cat-plan-tag-sub" title="按动作实际参与人数筛选（单人 / 多人，NSFW 同样按实际人数区分）">人数</span>
                                <div class="cps-dedup-preset-seg">${scopeDefs.map(([id, lbl]) => `<button type="button" class="cps-dedup-preset-btn ${categoryPlan.poseActorScopeFilter === id ? 'is-active' : ''}" data-xaction="pose-actor-scope" data-value="${id}" aria-pressed="${categoryPlan.poseActorScopeFilter === id ? 'true' : 'false'}">${lbl}</button>`).join('')}</div>
                                ${categoryPlan.poseCatMode !== 'custom' ? `<label class="cps-check cps-check-compact cps-cat-nsfw-check"><input type="checkbox" data-xcheck="pose-cat-nsfw" ${categoryPlan.poseCatIncludeNsfw ? 'checked' : ''}><span>含 NSFW 动作</span></label>` : ''}
                                ${categoryPlan.poseCatMode === 'custom' ? `<div class="cps-cat-pill-row">${POSE_CATEGORY_DEFS.map((c) => `<button type="button" class="cps-cat-pill ${c.id === 'nsfw' ? 'is-nsfw' : ''} ${categoryPlan.poseCustomCats.includes(c.id) ? 'is-active' : ''}" data-xaction="pose-custom-cat" data-value="${c.id}" aria-pressed="${categoryPlan.poseCustomCats.includes(c.id) ? 'true' : 'false'}">${htmlValue(c.label)}</button>`).join('')}</div>` : ''}
                            </div>`
                        : '';
                    const sceneRow = typeSet.has('scene')
                        ? `<div class="cps-cat-plan-row">
                                <span class="cps-cat-plan-tag">场景</span>
                                <div class="cps-dedup-preset-seg">${modeDefs.map(([id, lbl]) => `<button type="button" class="cps-dedup-preset-btn ${categoryPlan.sceneCatMode === id ? 'is-active' : ''}" data-xaction="scene-cat-mode" data-value="${id}" aria-pressed="${categoryPlan.sceneCatMode === id ? 'true' : 'false'}">${lbl}</button>`).join('')}</div>
                                ${categoryPlan.sceneCatMode === 'custom' ? `<div class="cps-cat-pill-row">${SCENE_CATEGORY_DEFS.map((c) => `<button type="button" class="cps-cat-pill ${categoryPlan.sceneCustomCats.includes(c.id) ? 'is-active' : ''}" data-xaction="scene-custom-cat" data-value="${c.id}" aria-pressed="${categoryPlan.sceneCustomCats.includes(c.id) ? 'true' : 'false'}">${htmlValue(c.label)}</button>`).join('')}</div>` : ''}
                            </div>`
                        : '';
                    return `<div class="cps-extract-config-row cps-cat-plan-box" role="group" aria-label="动作与场景子分类分配">
                        <span class="cps-extract-config-label">子分类分配</span>
                        <div class="cps-cat-plan-rows">${charRow}${outfitRow}${poseRow}${sceneRow}</div>
                    </div>`;
                })()}
                ${targetRowHtml}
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
                    <span class="cps-meta ${this.extractTokenWarning(state, info) ? 'is-token-warning' : ''}" id="cps-x-stats"><i class="fa-solid fa-circle-info" aria-hidden="true"></i><span id="cps-x-stats-text">${htmlValue(this.extractStatsText(state, info))}</span></span>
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
                ${(() => {
                    const dc = normalizeDedupConfig(state.dedupConfig);
                    const presetDefs = [['loose', '宽松'], ['balanced', '标准'], ['strict', '严格']];
                    const presetHtml = presetDefs.map(([id, label]) => `<button type="button" class="cps-dedup-preset-btn ${dc.preset === id ? 'is-active' : ''}" data-xaction="dedup-preset" data-value="${id}" aria-pressed="${dc.preset === id ? 'true' : 'false'}" title="阈值 ${Math.round((DEDUP_PRESET_THRESHOLDS[id] || 0.68) * 100)}%">${label}</button>`).join('');
                    return `<div class="cps-extract-config-row cps-dedup-config-row" role="group" aria-label="去重严格度配置">
                        <span class="cps-extract-config-label">去重严格度</span>
                        <div class="cps-dedup-preset-seg">${presetHtml}</div>
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-xcheck="dedup-part-isolation" ${dc.strictOutfitPartIsolation ? 'checked' : ''}><span>不同部位服装不互判重复</span></label>
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-xcheck="dedup-verify-ai" ${dc.verifyAiDupHit ? 'checked' : ''}><span>AI 判重二次校验</span></label>
                    </div>`;
                })()}
                <div class="cps-extract-prompt-entry cps-jailbreak-card" id="cps-extract-jailbreak-entry">
                    <div class="cps-extract-prompt-entry-head cps-jailbreak-head">
                        <span class="cps-extract-prompt-entry-title">
                            <label class="cps-check cps-check-compact cps-jailbreak-switch"><input type="checkbox" data-xcheck="jailbreak-enabled" ${state.jailbreakEnabled !== false ? 'checked' : ''}><span><i class="fa-solid fa-unlock-keyhole" aria-hidden="true"></i><b>内置破限模块与提示词</b></span></label>
                            <select class="cps-input cps-select cps-select-sm cps-jailbreak-select" data-xfield="jailbreak-preset" aria-label="破限模板">${EXTRACT_JAILBREAK_PRESETS.map((p) => `<option value="${htmlValue(p.id)}" ${(state.jailbreakPresetId || 'global') === p.id ? 'selected' : ''}>${htmlValue(p.label)}</option>`).join('')}</select>
                            <label class="cps-check cps-check-compact" title="向兼容代理请求体附带 Gemini safety_settings 全 BLOCK_NONE；若代理报 400 自动剥离重发"><input type="checkbox" data-xcheck="jailbreak-safety-none" ${state.sendGeminiSafetyNone !== false ? 'checked' : ''}><span>附带 Gemini BLOCK_NONE</span></label>
                        </span>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="jailbreak-toggle-editor" aria-expanded="${state.jailbreakEditorOpen ? 'true' : 'false'}">${state.jailbreakEditorOpen ? '收起破限词' : '展开编辑破限词'}</button>
                    </div>
                    ${state.jailbreakEditorOpen ? `<div class="cps-extract-prompt-wrap" id="cps-extract-jailbreak-wrap">
                        <div class="cps-extract-prompt-head"><span class="cps-meta">开启后会前置注入系统提示词，并在用户提示词末尾附带 \`{\` 输出锚点，防止 NSFW 提取被拒答或空回。</span><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="jailbreak-reset-prompt"><i class="fa-solid fa-rotate-left"></i>恢复内置默认</button></div>
                        <textarea id="cps-x-jailbreak" class="cps-input cps-code-editor" rows="5" spellcheck="false" data-xfield="jailbreak-custom" placeholder="在此编辑自定义破限提示词…">${htmlValue(state.jailbreakPresetId === 'custom' ? (state.jailbreakCustomPrompt || '') : resolveExtractJailbreakPrompt({ jailbreakEnabled: true, jailbreakPresetId: state.jailbreakPresetId || 'global', jailbreakCustomPrompt: state.jailbreakCustomPrompt || '' }))}</textarea>
                    </div>` : ''}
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
    },

    extractRecentMessages(state) {
        if (!state?.attachRecent) return [];
        try {
            const excerpt = getRecentChatExcerpt(Number(state.attachCount) || 3, { maxChars: 8000 });
            return Array.isArray(excerpt?.messages) ? excerpt.messages : [];
        } catch {
            return [];
        }
    },

    extractRecentChars(messages = []) {
        return (messages || []).reduce((sum, item) => sum + String(item?.speaker || '').length + String(item?.text || '').length + 4, 0);
    },

    extractTagSourceText(state) {
        if (state.source !== 'tags') return '';
        if (state.tagSourceMode === 'library') {
            const picked = state.tagPickedIds || new Set();
            return (this.tags || [])
                .filter((tag) => picked.has(tag.id))
                .map((tag) => String(tag.en || tag.tag || '').trim())
                .filter(Boolean)
                .join(', ');
        }
        if (state.tagSourceMode === 'preset') {
            const preset = (this.presets || []).find((item) => item.id === state.tagPresetId);
            return preset ? String(preset.text || '') : '';
        }
        if (state.tagSourceMode === 'paste') return String(state.tagPastedText || '');
        return String(this.editorText || (typeof this.composeCurrentSlots === 'function' ? this.composeCurrentSlots() : '') || '');
    },

    computeExtractRows(state) {
        const recentMessages = this.extractRecentMessages(state);
        const recentChars = this.extractRecentChars(recentMessages);
        const recent = { count: recentMessages.length, chars: recentChars, messages: recentMessages };
        if (state.source === 'tags') {
            const text = this.extractTagSourceText(state).trim();
            const rows = text ? [{ name: '', gender: '', sourceTable: 'Tag 提取', fields: { 'Tag / 提示词': text } }] : [];
            const totalChars = (text ? text.length : 0) + recentChars;
            return { rows, totalChars, skipped: { gender: 0, empty: 0 }, columns: [], recent };
        }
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
    },

    outfitStrategySelectHtml(outfit, kind, attrs = '') {
        const strategy = outfit.strategy || (outfit.dup ? 'skip' : 'import');
        const option = (value, label) => `<option value="${value}" ${selectedValue(strategy, value)}>${label}</option>`;
        return `<label class="cps-inline-field cps-extract-dup-strategy"><span>处理</span><select class="cps-input cps-select cps-select-sm" data-xcheck="outfit-strategy" data-kind="${kind}" ${attrs} aria-label="疑似重复服装处理方式">${option('skip', '不管（跳过）')}${option('overwrite', '覆盖更新原服装')}${option('import', '仍作为新服装导入')}</select></label>`;
    },

    outfitDupBadgeHtml(outfit, kind, attrs = '') {
        const dup = outfit.dup;
        if (!dup) return '';
        return `<button type="button" class="cps-badge cps-badge-dup" data-xaction="toggle-outfit-diff" data-kind="${kind}" ${attrs} aria-expanded="${outfit.diffOpen ? 'true' : 'false'}" title="点击对比新旧服装描述">疑似与「${htmlValue(dup.name)}」重复 <i class="fa-solid fa-chevron-${outfit.diffOpen ? 'up' : 'down'}" aria-hidden="true"></i></button>`;
    },

    outfitDupDiffHtml(outfit) {
        const dup = outfit.dup;
        if (!dup || !outfit.diffOpen) return '';
        const percent = Math.round((Number(dup.score) || 0) * 100);
        const rawReason = String(dup.reason || '').trim();
        const reasonLabel = rawReason === 'matchedId' ? 'AI 命中旧服装 ID'
            : rawReason === 'prompt' ? '英文描述高度相似'
                : rawReason === 'name' ? '中文名称高度相似'
                    : rawReason === 'both' ? '名称与描述均相似'
                        : (rawReason ? htmlValue(rawReason) : '结构/描述高度相似');
        return `<div class="cps-outfit-diff">
            <div class="cps-outfit-diff-col cps-outfit-diff-old"><b>现有「${htmlValue(dup.name)}」</b><p>${htmlValue(dup.prompt || '（无描述）')}</p></div>
            <div class="cps-outfit-diff-col cps-outfit-diff-new"><b>本次提取「${htmlValue(outfit.name)}」</b><p>${htmlValue(outfit.prompt || '')}</p></div>
            <span class="cps-meta cps-outfit-diff-meta">匹配度 ${percent}% · ${reasonLabel}</span>
        </div>`;
    },

    extractSourceTagsHtml(item) {
        const tags = Array.isArray(item?.sourceTags) ? item.sourceTags.map((t) => String(t || '').trim()).filter(Boolean) : [];
        const note = String(item?.comboNote || '').trim();
        if (!tags.length && !note) return '';
        const allTags = this.tags || [];
        const allCats = this.categories || [];
        if (!this._extractLocalTagMap || this._extractLocalTagMapRef !== allTags || this._extractLocalTagMapLen !== allTags.length) {
            const map = new Map();
            for (const tag of allTags) {
                const key = tagLedgerKey(tag);
                if (key && !map.has(key)) map.set(key, tag);
            }
            this._extractLocalTagMap = map;
            this._extractLocalTagMapRef = allTags;
            this._extractLocalTagMapLen = allTags.length;
        }
        if (!this._extractLocalCatMap || this._extractLocalCatMapRef !== allCats || this._extractLocalCatMapLen !== allCats.length) {
            this._extractLocalCatMap = new Map(allCats.map((c) => [c.id, c.name || '未分类']));
            this._extractLocalCatMapRef = allCats;
            this._extractLocalCatMapLen = allCats.length;
        }
        const localMap = this._extractLocalTagMap;
        const catMap = this._extractLocalCatMap;
        const chips = tags.map((raw) => {
            const key = tagLedgerKey(raw);
            const local = localMap.get(key);
            const en = local ? String(local.en || local.tag || raw) : raw;
            const zh = local ? String(local.zh || local.zhText || '') : '';
            const catName = local ? (catMap.get(local.categoryId) || '未分类') : '来源';
            return `<span class="cps-source-tag-chip" title="${htmlValue(`${catName} · ${en}${zh ? ` · ${zh}` : ''}`)}"><i>[${htmlValue(catName)}]</i><b>${htmlValue(en)}</b>${zh ? `<em>(${htmlValue(zh)})</em>` : ''}</span>`;
        }).join('');
        return `<div class="cps-extract-source-tags">
            ${note ? `<div class="cps-source-combo-note"><i class="fa-solid fa-lightbulb" aria-hidden="true"></i><span>${htmlValue(note)}</span></div>` : ''}
            ${chips ? `<div class="cps-source-tag-chips">${chips}</div>` : ''}
        </div>`;
    },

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
            ${this.extractSourceTagsHtml(outfit)}
            <textarea class="cps-input" rows="2" data-xfield="${fieldPrefix}:prompt" aria-label="服装描述">${htmlValue(outfit.prompt)}</textarea>
            ${partsHtml}
        </div>`;
    },

    extractPreviewHtml(state) {
        const streamProgressText = this.formatStreamProgress(state.streamProgress);
        if (state.running) {
            const progressLine = `<div class="cps-extract-stream-progress" id="cps-x-stream-progress">${htmlValue(streamProgressText || '已连接 AI 服务，等待首个数据块…')}</div>`;
            if (state.batchProgress) {
                const { current, total, produced } = state.batchProgress;
                const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
                return `<div class="cps-batch-progress-box">
                    <div class="cps-batch-progress-head">
                        <span><i class="fa-solid fa-circle-notch cps-spin" aria-hidden="true"></i> 正在生成第 <b>${current} / ${total}</b> 批（已产出 <b>${produced}</b> 套）…</span>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="extract-abort-batch" ${state.batchAbortRequested ? 'disabled' : ''}>${state.batchAbortRequested ? '正在收尾当前批…' : '中止后续批次，保留已生成结果'}</button>
                    </div>
                    <div class="cps-batch-progress-track"><div class="cps-batch-progress-bar" style="width:${pct}%"></div></div>
                    ${progressLine}
                </div>`;
            }
            return `<div class="cps-inline-empty"><i class="fa-solid fa-circle-notch cps-spin"></i>正在调用 LLM 提取，请稍候…</div>${progressLine}`;
        }
        if (state.error) {
            return `<div class="cps-extract-preview-error cps-inline-warning"><i class="fa-solid fa-triangle-exclamation"></i><span>${htmlValue(state.error)}</span>${this.extractDiagnosticsHtml(state.diagnostics)}</div>`;
        }
        if (!state.preview) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-eye"></i>选择资料并勾选提取类型后，点右下角「生成预览」。提取结果会按类型分组显示在这里，可勾选与微调后再入库。</div>';
        }
        const preview = state.preview;
        const characters = preview.characters || [];
        const outfits = preview.outfits || [];
        const outfitCombos = preview.outfitCombos || [];
        const scenes = preview.scenes || [];
        const actions = preview.actions || [];
        const fullCombos = preview.fullCombos || [];
        if (!characters.length && !outfits.length && !outfitCombos.length && !scenes.length && !actions.length && !fullCombos.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-inbox"></i>模型没有从所选资料里提取到所选类型的预设。可以尝试勾选更多条目 / 更换数据源，或调整提示词后重试。</div>';
        }
        const existsCount = characters.filter((character) => character.exists).length;
        const dupOutfits = [];
        characters.forEach((character) => (character.outfits || []).forEach((outfit) => {
            if (outfit.dup) dupOutfits.push(outfit);
            (outfit.parts || []).forEach((part) => { if (part.dup) dupOutfits.push(part); });
        }));
        outfits.forEach((outfit) => { if (outfit.dup) dupOutfits.push(outfit); });
        const dupCombos = outfitCombos.filter((item) => item.dupName || item.dupReason).length;
        const dupPresets = [...scenes, ...actions].filter((item) => item.dupName || item.dupReason).length;
        const dupFulls = fullCombos.filter((item) => item.dupName || item.dupReason).length;
        const totalDupGeneric = dupCombos + dupPresets + dupFulls;
        const totalDupAll = existsCount + dupOutfits.length + totalDupGeneric;
        const categoryDefs = [
            { id: 'character', label: '人物', count: characters.length },
            { id: 'outfit', label: '独立服装', count: outfits.length },
            { id: 'outfitCombo', label: '服装搭配', count: outfitCombos.length },
            { id: 'action', label: '表情动作', count: actions.length },
            { id: 'scene', label: '完整场景', count: scenes.length },
            { id: 'fullCombo', label: '完整搭配', count: fullCombos.length },
        ].filter((c) => c.count > 0);
        const totalItems = categoryDefs.reduce((acc, c) => acc + c.count, 0);
        const rawFilter = state.previewFilterType || 'all';
        const activeFilter = (rawFilter === 'all' || categoryDefs.some((c) => c.id === rawFilter)) ? rawFilter : 'all';
        const hideDup = Boolean(state.previewHideDup);
        const filterBar = (categoryDefs.length > 1 || totalDupAll > 0)
            ? `<div class="cps-extract-preview-tabs" role="tablist" aria-label="预览分类筛选">
                <button type="button" class="cps-extract-preview-tab ${activeFilter === 'all' ? 'is-active' : ''}" data-xaction="preview-filter-type" data-value="all">全部 <span>${totalItems}</span></button>
                ${categoryDefs.map((cat) => `<button type="button" class="cps-extract-preview-tab ${activeFilter === cat.id ? 'is-active' : ''}" data-xaction="preview-filter-type" data-value="${cat.id}">${cat.label} <span>${cat.count}</span></button>`).join('')}
                ${totalDupAll > 0 ? `<button type="button" class="cps-extract-preview-tab cps-extract-preview-tab-dup ${hideDup ? 'is-active' : ''}" data-xaction="preview-toggle-hide-dup">${hideDup ? '已隐藏重复' : '隐藏重复'} <span>${totalDupAll}</span></button>` : ''}
            </div>`
            : '';
        const dedupCfg = normalizeDedupConfig(state.dedupConfig);
        const autoRemoveDups = dedupCfg.autoRemoveDuplicates !== false;
        const batchBar = (existsCount || dupOutfits.length || totalDupGeneric)
            ? `<div class="cps-extract-preview-bar">
                <span class="cps-meta">共 ${this.previewCountsText(preview) || '0 项'}${existsCount ? ` · 已有/重复角色 ${existsCount}` : ''}${dupOutfits.length ? ` · 疑似重复服装 ${dupOutfits.length}` : ''}${dupCombos ? ` · 疑似重复服装搭配 ${dupCombos}` : ''}${dupPresets ? ` · 疑似重复场景/动作 ${dupPresets}` : ''}${dupFulls ? ` · 疑似重复完整搭配 ${dupFulls}` : ''}</span>
                <span class="cps-extract-preview-batch">
                    <label class="cps-check cps-check-compact cps-preview-autoremove" title="开启后自动取消勾选全部疑似重复项并设为跳过"><input type="checkbox" data-xcheck="dedup-auto-remove" ${autoRemoveDups ? 'checked' : ''}><span>自动去除重复项</span></label>
                    ${totalDupAll > 0 ? '<button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-xaction="preview-regen-dups" title="将本批命中的重复骨架注入禁止名单，仅重新生成重复项"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i>仅重生成重复项</button>' : ''}
                    ${existsCount ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-skip">老人物全部跳过</button><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-update">老人物全部更新</button>' : ''}
                    ${dupOutfits.length ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-outfit-skip">疑似重复服装全部跳过</button>' : ''}
                    ${totalDupGeneric ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xaction="preview-batch-dedup">仅保留非重复项</button>' : ''}
                </span>
            </div>`
            : '';
        const mode = normalizeExtractMode(state.mode);
        const types = normalizeExtractTypes(state.types, { mode });
        const showOutfits = types.includes('outfit');
        const showCategory = (id) => activeFilter === 'all' || activeFilter === id;
        const renderDupTag = (item) => {
            if (item.dupReason) {
                return `<span class="cps-badge cps-dup-badge is-red" title="${htmlValue(item.dupReason)}">${htmlValue(item.dupReason)}</span>`;
            }
            if (item.dupName) return `<span class="cps-badge cps-dup-badge is-red">🔴 已存在同名「${htmlValue(item.dupName)}」（将跳过）</span>`;
            if (item.dupLevel === 'green') return `<span class="cps-badge cps-dup-badge is-green" title="核心骨架与老库及本批均不重合">🟢 全新</span>`;
            return '';
        };
        const renderAliasesRow = (aliases) => {
            const list = Array.isArray(aliases) ? aliases.filter(Boolean) : [];
            if (!list.length) return '';
            return `<div class="cps-extract-alias-row">${list.map((a) => `<span class="cps-alias-chip">@${htmlValue(a)}</span>`).join('')}</div>`;
        };
        const sortDupFirst = (arr, isDupFn) => arr
            .map((item, idx) => ({ item, idx, isDup: Boolean(isDupFn(item)) }))
            .filter(({ isDup }) => !hideDup || !isDup)
            .sort((a, b) => Number(b.isDup) - Number(a.isDup) || a.idx - b.idx);
        const charDupCount = characters.filter((c) => c.exists || c.dupReason).length;
        const visibleChars = sortDupFirst(characters, (c) => c.exists || c.dupReason);
        const charHtml = (showCategory('character') && characters.length)
            ? `<div class="cps-extract-group" data-type="character"><div class="cps-extract-group-head"><b>角色（${visibleChars.length}${hideDup ? `/${characters.length}` : ''}）</b>${charDupCount ? `<span class="cps-badge cps-badge-dup-count">疑似重复 ${charDupCount} 条</span>` : ''}</div>${visibleChars.length ? visibleChars.map(({ item: character, idx: ci }) => {
                const exists = Boolean(character.exists);
                const strategy = character.strategy || (exists ? 'skip' : 'new');
                const skipped = exists && strategy === 'skip';
                const allowAppend = showOutfits;
                const strategyRow = exists
                    ? `<div class="cps-extract-merge-row cps-extract-char-strategy">
                        <label class="cps-inline-field"><span>已存在处理</span><select class="cps-input cps-select cps-select-sm" data-xcheck="char-strategy" data-index="${ci}" aria-label="已存在角色处理方式">
                            <option value="skip" ${selectedValue(strategy, 'skip')}>不管（跳过）</option>
                            <option value="overwrite" ${selectedValue(strategy, 'overwrite')}>更新覆盖外貌与资料</option>
                            ${allowAppend ? `<option value="append" ${selectedValue(strategy, 'append')}>保留外貌，仅追加新服装</option>` : ''}
                        </select></label>
                        <span class="cps-meta">${character.dupReason ? `${htmlValue(character.dupReason)} · ` : ''}${strategy === 'skip' ? '默认跳过，不会改动角色库里已有的记录' : strategy === 'overwrite' ? '用本次预览内容覆盖旧记录' : '保留旧外貌与资料，只把新服装加入推荐'}</span>
                    </div>`
                    : '';
                const outfitsHtml = !showOutfits
                    ? ''
                    : (character.outfits || []).length
                        ? character.outfits.map((outfit, oi) => this.extractOutfitPreviewHtml(outfit, `co:${ci}:${oi}`, `cp:${ci}:${oi}`, { checkKind: 'char-outfit', ci, oi })).join('')
                        : '<span class="cps-meta">没有提取到服装。</span>';
                return `<article class="cps-extract-preview-card ${character.checked === false ? 'is-unchecked' : ''} ${exists ? 'is-existing' : ''} ${skipped ? 'is-skip' : ''}" data-preview-char="${ci}">
                    <div class="cps-extract-preview-head">
                        <label class="cps-check"><input type="checkbox" data-xcheck="char" data-index="${ci}" ${character.checked === false ? '' : 'checked'}><span>入库此角色</span></label>
                        <input class="cps-input cps-input-sm" data-xfield="char:${ci}:name" value="${htmlValue(character.name)}" aria-label="角色名">
                        <select class="cps-input cps-select cps-select-sm" data-xfield="char:${ci}:gender" aria-label="性别">${CHARACTER_GENDERS.map((item) => `<option value="${item.id}" ${selectedValue(character.gender, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select>
                        <select class="cps-input cps-select cps-select-sm" data-xfield="char:${ci}:raceCategory" aria-label="族裔分类">${CHARACTER_RACE_CATEGORIES.map((item) => `<option value="${item.id}" ${selectedValue(character.raceCategory || 'other', item.id)}>${htmlValue(item.label)}</option>`).join('')}</select>
                        ${character.dupReason ? `<span class="cps-badge cps-badge-warn cps-badge-exists" title="${htmlValue(character.dupReason)}">批内重复</span>` : (exists ? '<span class="cps-badge cps-badge-warn cps-badge-exists">已存在</span>' : '')}
                    </div>
                    ${strategyRow}
                    ${this.extractSourceTagsHtml(character)}
                    <div class="cps-extract-preview-grid">
                        <label class="cps-field"><span>一句话介绍</span><input class="cps-input" data-xfield="char:${ci}:summary" value="${htmlValue(character.summary)}"></label>
                        <label class="cps-field cps-field-wide"><span>外貌与身材（严禁混入服装）</span><textarea class="cps-input" rows="2" data-xfield="char:${ci}:appearance">${htmlValue(character.appearance)}</textarea></label>
                    </div>
                    ${!showOutfits ? '' : `<div class="cps-extract-suboutfits">
                        <b>自带服装（${(character.outfits || []).length}）</b>
                        ${outfitsHtml}
                    </div>`}
                </article>`;
            }).join('') : '<div class="cps-inline-empty">该分类下均为已存在/重复角色，已隐藏。</div>'}</div>`
            : '';
        const standaloneDupCount = outfits.filter((o) => o.dup).length;
        const visibleStandalone = sortDupFirst(outfits, (o) => o.dup);
        const standaloneHtml = (showCategory('outfit') && outfits.length)
            ? `<div class="cps-extract-group cps-extract-standalone" data-type="outfit"><div class="cps-extract-group-head"><b>独立服装（${visibleStandalone.length}/${outfits.length}）</b>${standaloneDupCount ? `<span class="cps-badge cps-badge-dup-count">疑似重复 ${standaloneDupCount} 条</span>` : ''}</div>${visibleStandalone.length ? visibleStandalone.map(({ item: outfit, idx: oi }) => this.extractOutfitPreviewHtml(outfit, `so:${oi}`, '', { checkKind: 'standalone-outfit', oi })).join('') : '<div class="cps-inline-empty">独立服装均为疑似重复项，已隐藏。</div>'}</div>`
            : '';
        const visibleCombos = sortDupFirst(outfitCombos, (c) => c.dupName || c.dupReason);
        const comboHtml = (showCategory('outfitCombo') && outfitCombos.length)
            ? `<div class="cps-extract-group" data-type="outfitCombo">
                <div class="cps-extract-group-head"><b>服装搭配（${visibleCombos.length}${hideDup ? `/${outfitCombos.length}` : ''}）</b>${dupCombos ? `<span class="cps-badge cps-badge-dup-count">疑似重复 ${dupCombos} 条</span>` : ''}<span class="cps-meta">入库到「服装搭配」预设库，自动注册 @快捷词</span></div>
                ${visibleCombos.length ? visibleCombos.map(({ item: combo, idx: i }) => `<div class="cps-extract-combo-card ${combo.checked === false ? 'is-unchecked' : ''} ${(combo.dupName || combo.dupReason) ? 'is-dup' : ''}">
                    <div class="cps-extract-outfit-head">
                        <label class="cps-check"><input type="checkbox" data-xcheck="oc" data-index="${i}" ${combo.checked === false ? '' : 'checked'}><span>入库</span></label>
                        <input class="cps-input cps-input-sm" data-xfield="oc:${i}:name" value="${htmlValue(combo.name)}" aria-label="服装搭配名">
                        <select class="cps-input cps-select cps-select-sm" data-xfield="oc:${i}:style" aria-label="风格">${EXTRACT_STYLES.map((style) => `<option value="${style.id}" ${selectedValue(combo.style, style.id)}>${htmlValue(style.short)}</option>`).join('')}</select>
                        <select class="cps-input cps-select cps-select-sm" data-xfield="oc:${i}:category" aria-label="服装搭配分类">${OUTFIT_COMBO_CATEGORIES.map((c) => `<option value="${c.id}" ${selectedValue(normalizeOutfitComboCategory(combo.category, '') || inferOutfitComboCategory(combo), c.id)}>${htmlValue(c.label)}</option>`).join('')}</select>
                        ${combo.sourceCharacterName ? `<span class="cps-outfit-source">来源：${htmlValue(combo.sourceCharacterName)}</span>` : ''}
                        ${renderDupTag(combo)}
                    </div>
                    ${renderAliasesRow(combo.aliases)}
                    ${this.extractSourceTagsHtml(combo)}
                    <textarea class="cps-input" rows="2" data-xfield="oc:${i}:prompt" aria-label="服装搭配提示词">${htmlValue(combo.prompt)}</textarea>
                </div>`).join('') : '<div class="cps-inline-empty">该分类下均为重复项，已隐藏。</div>'}
            </div>`
            : '';
        const presetGroupHtml = (list, type, checkKind, prefix, label, targetHint) => {
            if (!list.length || !showCategory(type)) return '';
            const dupCnt = list.filter((item) => item.dupName || item.dupReason).length;
            const visible = sortDupFirst(list, (item) => item.dupName || item.dupReason);
            return `<div class="cps-extract-group" data-type="${type}">
                <div class="cps-extract-group-head"><b>${label}（${visible.length}${hideDup ? `/${list.length}` : ''}）</b>${dupCnt ? `<span class="cps-badge cps-badge-dup-count">疑似重复 ${dupCnt} 条</span>` : ''}<span class="cps-meta">${targetHint}</span></div>
                ${visible.length ? visible.map(({ item, idx: i }) => {
                    const catDefs = type === 'action' ? POSE_CATEGORY_DEFS : SCENE_CATEGORY_DEFS;
                    const curCat = item.categoryManual && item.category ? item.category : (type === 'action' ? inferPoseCategory(item) : inferSceneCategory(item));
                    const curScope = type === 'action'
                        ? (item.actorScopeManual && (item.actorScope === 'solo' || item.actorScope === 'multi') ? item.actorScope : inferPoseActorScope({ ...item, category: curCat }))
                        : '';
                    return `<div class="cps-extract-preset-card ${item.checked === false ? 'is-unchecked' : ''} ${(item.dupName || item.dupReason) ? 'is-dup' : ''}">
                    <div class="cps-extract-outfit-head">
                        <label class="cps-check"><input type="checkbox" data-xcheck="${checkKind}" data-index="${i}" ${item.checked === false ? '' : 'checked'}><span>入库</span></label>
                        <input class="cps-input cps-input-sm" data-xfield="${prefix}:${i}:name" value="${htmlValue(item.name)}" aria-label="${label}名">
                        <select class="cps-input cps-select cps-select-sm" data-xfield="${prefix}:${i}:category" aria-label="${label}子分类">${catDefs.map((c) => `<option value="${c.id}" ${selectedValue(curCat, c.id)}>${htmlValue(c.label)}</option>`).join('')}</select>
                        ${type === 'action' ? `<select class="cps-input cps-select cps-select-sm cps-select-scope" data-xfield="${prefix}:${i}:actorScope" aria-label="动作人数定位"><option value="solo" ${selectedValue(curScope, 'solo')}>单人</option><option value="multi" ${selectedValue(curScope, 'multi')}>多人</option></select>` : ''}
                        ${renderDupTag(item)}
                    </div>
                    ${renderAliasesRow(item.aliases)}
                    ${this.extractSourceTagsHtml(item)}
                    <textarea class="cps-input" rows="2" data-xfield="${prefix}:${i}:prompt" aria-label="${label}提示词">${htmlValue(item.prompt)}</textarea>
                </div>`;
                }).join('') : '<div class="cps-inline-empty">该分类下均为重复项，已隐藏。</div>'}
            </div>`;
        };
        const sceneHtml = presetGroupHtml(scenes, 'scene', 'sc', 'sc', '完整场景', '入库到「完整场景」预设库，自动注册 @快捷词');
        const actionHtml = presetGroupHtml(actions, 'action', 'ac', 'ac', '表情动作', '入库到「表情动作」预设库，自动注册 @快捷词');
        const visibleFulls = sortDupFirst(fullCombos, (c) => c.dupName || c.dupReason);
        const fullHtml = (showCategory('fullCombo') && fullCombos.length)
            ? `<div class="cps-extract-group" data-type="fullCombo">
                <div class="cps-extract-group-head"><b>完整搭配（不含人物，${visibleFulls.length}${hideDup ? `/${fullCombos.length}` : ''}）</b>${dupFulls ? `<span class="cps-badge cps-badge-dup-count">疑似重复 ${dupFulls} 条</span>` : ''}<span class="cps-meta">入库到「完整搭配」预设库（服装 + 表情动作 + 场景），应用时保留当前角色</span></div>
                ${visibleFulls.length ? visibleFulls.map(({ item: combo, idx: i }) => `<div class="cps-extract-full-card ${combo.checked === false ? 'is-unchecked' : ''} ${(combo.dupName || combo.dupReason) ? 'is-dup' : ''}">
                    <div class="cps-extract-outfit-head">
                        <label class="cps-check"><input type="checkbox" data-xcheck="fc" data-index="${i}" ${combo.checked === false ? '' : 'checked'}><span>入库</span></label>
                        <input class="cps-input cps-input-sm" data-xfield="fc:${i}:name" value="${htmlValue(combo.name)}" aria-label="完整搭配名">
                        <select class="cps-input cps-select cps-select-sm" data-xfield="fc:${i}:style" aria-label="风格">${EXTRACT_STYLES.map((style) => `<option value="${style.id}" ${selectedValue(combo.style, style.id)}>${htmlValue(style.short)}</option>`).join('')}</select>
                        ${renderDupTag(combo)}
                    </div>
                    ${renderAliasesRow(combo.aliases)}
                    ${this.extractSourceTagsHtml(combo)}
                    <div class="cps-extract-full-grid">
                        <label class="cps-field"><span>服装槽</span><textarea class="cps-input" rows="2" data-xfield="fc:${i}:outfit">${htmlValue(combo.outfit)}</textarea></label>
                        <label class="cps-field"><span>表情动作</span><textarea class="cps-input" rows="2" data-xfield="fc:${i}:pose">${htmlValue(combo.pose || '')}</textarea></label>
                        <label class="cps-field"><span>场景 / 构图 / 光影</span><textarea class="cps-input" rows="2" data-xfield="fc:${i}:scene">${htmlValue(combo.scene)}</textarea></label>
                    </div>
                </div>`).join('') : '<div class="cps-inline-empty">该分类下均为重复项，已隐藏。</div>'}
            </div>`
            : '';
        const failedList = Array.isArray(state.failedBatches) ? state.failedBatches : [];
        const totalB = Number(state.lastBatchMeta?.totalBatches) || (failedList.length ? Math.max(...failedList.map((f) => f.batch || 1)) : 1);
        const okCount = Math.max(0, totalB - failedList.length);
        const failedBanner = failedList.length
            ? `<div class="cps-batch-partial-banner cps-inline-warning" role="status">
                    <span class="cps-batch-partial-text"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>已完成 <b>${okCount}/${totalB}</b> 批（共 <b>${totalItems}</b> 项），失败：${htmlValue(failedList.map((f) => `第 ${f.batch} 批（${String(f.error || '').slice(0, 80)}）`).join('；'))}</span>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-xaction="retry-failed-batches"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i>🔄 重试失败批次</button>
                </div>`
            : '';
        return `<div class="cps-extract-preview" data-extract-mode="${mode}">${failedBanner}${filterBar}${batchBar}${charHtml}${standaloneHtml}${comboHtml}${sceneHtml}${actionHtml}${fullHtml}</div>`;
    },

    updateExtractBatchHintDom(state) {
        const modal = state?.modal;
        if (!modal) return;
        const hintEl = modal.body.querySelector('.cps-extract-batch-hint');
        if (hintEl) hintEl.textContent = this.extractBatchHintText(state);
        const manual = Math.max(0, Math.min(25, Math.round(Number(state.manualBatches) || 0)));
        modal.body.querySelectorAll('[data-xaction="extract-batch-preset"]').forEach((btn) => {
            const active = Number(btn.dataset.value) === manual;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    },

    handleExtractFieldInput(path, target, { commit = false } = {}) {
        const state = this.extractState || this.extractSession;
        if (path === 'tag-dedup-mode') {
            if (!state) return;
            const mode = ['soft', 'skip_used', 'skip_scanned', 'off'].includes(target.value) ? target.value : 'soft';
            state.tagDedupMode = mode;
            state.tagAvoidOverused = mode !== 'off';
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (path === 'manual-batches') {
            if (!state) return;
            const raw = String(target.value ?? '').trim();
            if (!commit && raw === '') return;
            const parsed = raw === '' ? 0 : Number(raw);
            const clamped = Number.isFinite(parsed) ? Math.max(0, Math.min(25, Math.round(parsed))) : 0;
            state.manualBatches = clamped;
            if (commit && target.tagName === 'INPUT') target.value = String(clamped);
            this.persistExtractPrefs(state);
            if (target.tagName === 'SELECT') this.renderExtractModal(state);
            else this.updateExtractBatchHintDom(state);
            return;
        }
        if (path === 'manual-tag-limit') {
            if (!state) return;
            const raw = Number(target.value);
            let limit = 0;
            if (Number.isFinite(raw) && raw !== 0) {
                limit = raw < 0 ? -1 : Math.max(40, Math.min(20000, Math.round(raw)));
            }
            state.manualTagLimit = limit;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (path === 'jailbreak-preset') {
            if (!state) return;
            const val = ['global', 'standard_nsfw', 'strong_override', 'custom'].includes(target.value) ? target.value : 'global';
            state.jailbreakPresetId = val;
            if (val !== 'custom') {
                const preset = EXTRACT_JAILBREAK_PRESETS.find((p) => p.id === val) || EXTRACT_JAILBREAK_PRESETS[0];
                state.jailbreakCustomPrompt = preset.prompt;
            }
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (path === 'jailbreak-custom') {
            if (!state) return;
            state.jailbreakCustomPrompt = target.value;
            this.persistExtractPrefs(state);
            return;
        }
        if (path === 'tag-paste') {
            if (!state) return;
            state.tagPastedText = target.value;
            this.persistExtractDraftSelection(state);
            const previewEl = state.modal?.body.querySelector('#cps-x-preview');
            if (previewEl) previewEl.innerHTML = this.extractPreviewHtml(state);
            this.updateExtractConfigStats(state);
            return;
        }
        if (path === 'tag-rand-count') {
            if (!state) return;
            const rawStr = String(target.value ?? '').trim();
            if (!commit && rawStr === '') return;
            const raw = rawStr === '' ? 50 : Number(rawStr);
            const n = Number.isFinite(raw) ? Math.max(1, Math.min(5000, Math.round(raw))) : 50;
            state.tagRandomCount = n;
            if (commit && target.tagName === 'INPUT') target.value = String(n);
            const body = state.modal?.body;
            if (body) {
                const pickRandBtn = body.querySelector('[data-xaction="tag-cat-pick-rand"]');
                if (pickRandBtn) pickRandBtn.innerHTML = `<i class="fa-solid fa-dice"></i>本类随机抽 ${n} 个`;
                const allCatsBtn = body.querySelector('[data-xaction="tag-all-cats-pick-rand"]');
                if (allCatsBtn) {
                    allCatsBtn.innerHTML = `<i class="fa-solid fa-layer-group"></i>各分类抽 ${n} 个`;
                    allCatsBtn.title = `从除超大杂项外的每个常规分类各随机抽 ${n} 个`;
                }
                body.querySelectorAll('[data-xaction="tag-cat-rand-preset"]').forEach((btn) => {
                    btn.classList.toggle('is-active', Number(btn.dataset.count) === n);
                });
            }
            this.persistExtractPrefs(state);
            return;
        }
        if (path === 'target-per-type') {
            if (!state) return;
            const rawStr = String(target.value ?? '').trim();
            if (!commit && rawStr === '') return;
            const raw = rawStr === '' ? 5 : Number(rawStr);
            const n = Number.isFinite(raw) ? Math.max(1, Math.min(100, Math.round(raw))) : 5;
            state.tagTargetPerType = n;
            if (commit && target.tagName === 'INPUT') target.value = String(n);
            const body = state.modal?.body;
            if (body) {
                body.querySelectorAll('[data-xaction="extract-target-per-type"]').forEach((btn) => {
                    const active = Number(btn.dataset.value) === n;
                    btn.classList.toggle('is-active', active);
                    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
                });
            }
            this.persistExtractPrefs(state);
            this.updateExtractBatchHintDom(state);
            return;
        }
        if (path === 'attach-count') {
            if (!state) return;
            const rawStr = String(target.value ?? '').trim();
            if (!commit && rawStr === '') return;
            const raw = rawStr === '' ? 0 : Number(rawStr);
            const count = Number.isFinite(raw) ? Math.max(0, Math.min(20, Math.round(raw))) : 0;
            state.attachCount = count;
            state.attachRecent = count > 0;
            if (commit && target.tagName === 'INPUT') target.value = String(count);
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
        } else if (kind === 'oc') {
            const combo = preview.outfitCombos?.[Number(parts[1])];
            if (combo) combo[parts[2]] = value;
        } else if (kind === 'sc') {
            const item = preview.scenes?.[Number(parts[1])];
            if (item) {
                item[parts[2]] = value;
                if (parts[2] === 'category') item.categoryManual = true;
            }
        } else if (kind === 'ac') {
            const item = preview.actions?.[Number(parts[1])];
            if (item) {
                item[parts[2]] = value;
                if (parts[2] === 'category') item.categoryManual = true;
                if (parts[2] === 'actorScope') item.actorScopeManual = true;
            }
        } else if (kind === 'fc') {
            const combo = preview.fullCombos?.[Number(parts[1])];
            if (combo) combo[parts[2]] = value;
        }
        this.persistPendingExtractPreview(state);
    },

    handleExtractCheck(kind, target, state) {
        if (kind === 'wi-entry') {
            const uid = String(target.dataset.uid);
            if (target.checked) state.wiSelectedUids.add(uid);
            else state.wiSelectedUids.delete(uid);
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
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'tag-pick') {
            const id = String(target.dataset.id || '');
            if (!id) return;
            if (!(state.tagPickedIds instanceof Set)) state.tagPickedIds = new Set();
            if (target.checked) state.tagPickedIds.add(id);
            else state.tagPickedIds.delete(id);
            this.persistExtractDraftSelection(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'tag-preset') {
            const id = String(target.dataset.id || '');
            state.tagPresetId = target.checked ? id : '';
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'tag-avoid-overused') {
            state.tagAvoidOverused = Boolean(target.checked);
            state.tagDedupMode = state.tagAvoidOverused ? 'soft' : 'off';
            this.persistExtractPrefs(state);
            return;
        }
        if (kind === 'tag-hide-scanned') {
            state.tagHideScanned = Boolean(target.checked);
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'dedup-switch') {
            const key = String(target.dataset.key || '');
            if (key && Object.prototype.hasOwnProperty.call(DEFAULT_DEDUP_SWITCHES, key)) {
                state.dedupSwitches = normalizeDedupSwitches({
                    ...(state.dedupSwitches || DEFAULT_DEDUP_SWITCHES),
                    [key]: Boolean(target.checked),
                });
                state.systemPromptOverride = '';
                this.persistExtractPrefs(state);
            }
            return;
        }
        if (kind === 'dedup-part-isolation') {
            state.dedupConfig = normalizeDedupConfig({
                ...(state.dedupConfig || {}),
                strictOutfitPartIsolation: Boolean(target.checked),
            });
            this.persistExtractPrefs(state);
            return;
        }
        if (kind === 'dedup-verify-ai') {
            state.dedupConfig = normalizeDedupConfig({
                ...(state.dedupConfig || {}),
                verifyAiDupHit: Boolean(target.checked),
            });
            this.persistExtractPrefs(state);
            return;
        }
        if (kind === 'dedup-auto-remove') {
            const enabled = Boolean(target.checked);
            state.dedupConfig = normalizeDedupConfig({
                ...(state.dedupConfig || {}),
                autoRemoveDuplicates: enabled,
            });
            this.persistExtractPrefs(state);
            this.applyAutoRemoveDuplicates(state, enabled);
            return;
        }
        if (kind === 'style') {
            state.style = getExtractStyle(target.value).id;
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state, { syncPreview: true });
            return;
        }
        if (kind === 'split-parts') {
            state.splitSetParts = Boolean(target.checked);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state, { syncPreview: true });
            return;
        }
        if (kind === 'exclude-long') {
            state.excludeLongText = Boolean(target.checked);
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (kind === 'pose-cat-nsfw') {
            state.poseCatIncludeNsfw = Boolean(target.checked);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (kind === 'outfit-cat-nsfw') {
            state.outfitCatIncludeNsfw = Boolean(target.checked);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (kind === 'char-exclude-nonhuman') {
            state.charExcludeNonhuman = Boolean(target.checked);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (kind === 'attach-recent') {
            state.attachRecent = Boolean(target.checked);
            if (state.attachRecent && (!Number(state.attachCount) || Number(state.attachCount) < 1)) state.attachCount = 3;
            if (!state.attachRecent) state.attachCount = 0;
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (kind === 'jailbreak-enabled') {
            state.jailbreakEnabled = Boolean(target.checked);
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (kind === 'jailbreak-safety-none') {
            state.sendGeminiSafetyNone = Boolean(target.checked);
            this.persistExtractPrefs(state);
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
        } else if (kind === 'oc') {
            const combo = preview.outfitCombos?.[Number(target.dataset.index)];
            if (combo) combo.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        } else if (kind === 'sc') {
            const item = preview.scenes?.[Number(target.dataset.index)];
            if (item) item.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        } else if (kind === 'ac') {
            const item = preview.actions?.[Number(target.dataset.index)];
            if (item) item.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        } else if (kind === 'fc') {
            const combo = preview.fullCombos?.[Number(target.dataset.index)];
            if (combo) combo.checked = Boolean(target.checked);
            this.renderExtractPreview(state);
        }
        this.persistPendingExtractPreview(state);
    },

    applyAutoRemoveDuplicates(state, enabled) {
        const preview = state?.preview;
        if (!preview) return;
        for (const ch of preview.characters || []) {
            if (ch.exists || ch.dupReason) {
                ch.checked = !enabled;
                if (enabled) ch.strategy = 'skip';
                else if (ch.dupReason && ch.existsInLib === false) ch.strategy = 'new';
            }
            for (const o of ch.outfits || []) {
                if (o.dup) {
                    o.checked = !enabled;
                    o.strategy = enabled ? 'skip' : 'import';
                }
                for (const p of o.parts || []) {
                    if (p.dup) {
                        p.checked = !enabled;
                        p.strategy = enabled ? 'skip' : 'import';
                    }
                }
            }
        }
        for (const o of preview.outfits || []) {
            if (o.dup) {
                o.checked = !enabled;
                o.strategy = enabled ? 'skip' : 'import';
            }
            for (const p of o.parts || []) {
                if (p.dup) {
                    p.checked = !enabled;
                    p.strategy = enabled ? 'skip' : 'import';
                }
            }
        }
        for (const list of [preview.outfitCombos, preview.scenes, preview.actions, preview.fullCombos]) {
            for (const item of list || []) {
                if (item.dupName || item.dupReason) {
                    item.checked = !enabled;
                }
            }
        }
        this.persistPendingExtractPreview(state);
        this.renderExtractPreview(state);
    },

    async handleExtractSelect(kind, target, state) {
        if (kind === 'wi-world') {
            const name = target.value;
            if (!name || name === state.wiSelectedWorld) return;
            await this.extractLoadWorld(name);
        }
    },

    async extractLoadWorld(name, stateArg = null) {
        const state = stateArg || this.extractState || this.extractSession;
        if (!state) return;
        state.wiSelectedWorld = name;
        state.wiLoading = true;
        state.wiEntries = [];
        state.wiSelectedUids = new Set();
        state.wiMessage = '';
        this.renderExtractModal(state);
        try {
            const result = await loadWorldInfoEntries(name, { ctx: getSTContext() });
            if (this.extractSession !== state || state.wiSelectedWorld !== name) return;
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
            if (this.extractSession !== state) return;
            state.wiEntries = [];
            state.wiMessage = `读取世界书失败：${error?.message || error}`;
        } finally {
            if (this.extractSession === state) {
                state.wiLoading = false;
                this.renderExtractModal(state);
            }
        }
    },

    async extractLoadShujuku(state) {
        state.shujukuLoading = true;
        state.shujukuError = '';
        this.renderExtractModal(state);
        try {
            const result = await loadShujukuTables({ ctx: getSTContext(), win: window });
            if (this.extractSession !== state) return;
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
            if (this.extractSession === state) {
                state.tables = [];
                state.shujukuError = error?.message || String(error);
            }
        } finally {
            if (this.extractSession === state) {
                state.shujukuLoading = false;
                this.renderExtractModal(state);
            }
        }
    },

    async extractPickFile(state) {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        try {
            const text = await file.text();
            const result = importShujukuJsonText(text);
            if (this.extractSession !== state) return;
            state.tables = result.tables || [];
            state.fileName = file.name || '数据库 JSON';
            state.shujukuInfo = `已从文件 ${file.name || ''} 读取 ${state.tables.length} 张表。`;
            state.error = '';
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
    },

    setExtractTypes(state, nextTypes) {
        const ordered = EXTRACT_TYPE_IDS.filter((id) => (nextTypes || []).includes(id));
        if (!ordered.length) return false;
        state.types = ordered;
        state.mode = this.extractCompatMode(ordered);
        state.systemPromptOverride = '';
        this.persistExtractPrefs(state);
        this.renderExtractConfig(state, { syncPreview: true });
        return true;
    },

    extractTagDedupMode(state) {
        const mode = state?.tagDedupMode;
        if (['soft', 'skip_used', 'skip_scanned', 'off'].includes(mode)) return mode;
        return state?.tagAvoidOverused === false ? 'off' : 'soft';
    },

    filterTagPoolByDedupMode(state, list) {
        const mode = this.extractTagDedupMode(state);
        const arr = Array.isArray(list) ? list : [];
        if (mode !== 'skip_used' && mode !== 'skip_scanned') return { list: arr, excluded: 0, mode };
        const ledger = normalizeTagUsageLedger(state.tagUsageLedger);
        const kept = arr.filter((tag) => {
            const key = tagLedgerKey(tag);
            if (!key) return true;
            return mode === 'skip_used' ? !(ledger.counts[key] > 0) : !(ledger.scanned[key] > 0);
        });
        return { list: kept, excluded: arr.length - kept.length, mode };
    },

    extractTagShortageMessage() {
        return '该分类剩余未扫 Tag 已全部抽完，可点击「重置已扫」开启新一轮';
    },

    extractTagModeNote(mode) {
        if (mode === 'soft') return '（已启用软降权避重）';
        if (mode === 'skip_used') return '（已跳过已用过 Tag）';
        if (mode === 'skip_scanned') return '（已跳过已扫过 Tag）';
        return '';
    },

    openExtractResetScannedDialog(state) {
        if (!state) return;
        const activeCatId = state.tagCategoryId || 'all';
        const buckets = this.extractTagBuckets(state);
        const activeBucket = buckets.find((b) => b.id === activeCatId);
        const scopeLabel = activeBucket ? `「${activeBucket.name}」` : '全部分类';
        const modal = this.openAppDialog({
            title: '重置已扫 Tag',
            subtitle: '「已扫 / 已用」记录用于判断哪些 Tag 已被提取或使用过；重置后它们会重新进入可抽取池。',
            body: `<div class="cps-dialog-text">请选择重置范围：</div>`,
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'cps-btn cps-btn-ghost';
        cancelBtn.textContent = '取消';
        cancelBtn.addEventListener('click', () => modal.close());
        const catBtn = document.createElement('button');
        catBtn.type = 'button';
        catBtn.className = 'cps-btn cps-btn-ghost';
        catBtn.dataset.xreset = 'cat';
        catBtn.innerHTML = `<i class="fa-solid fa-rotate-left"></i>仅重置当前分类（${htmlValue(scopeLabel)}）`;
        const allBtn = document.createElement('button');
        allBtn.type = 'button';
        allBtn.className = 'cps-btn cps-btn-primary';
        allBtn.dataset.xreset = 'all';
        allBtn.innerHTML = `<i class="fa-solid fa-rotate-left"></i>重置全部已扫与使用记录`;
        footer.append(cancelBtn, catBtn, allBtn);
        footer.addEventListener('click', async (event) => {
            const btn = event.target.closest?.('[data-xreset]');
            if (!btn) return;
            const scope = btn.dataset.xreset;
            modal.close();
            const baseLedger = normalizeTagUsageLedger(await getMeta('tagUsageLedger').catch(() => state.tagUsageLedger));
            let next;
            if (scope === 'all') {
                next = normalizeTagUsageLedger(clearScannedTags(baseLedger, null));
                next.counts = {};
                next.pairs = {};
                next.updatedAt = Date.now();
            } else {
                // v1.12.1: single-category reset clears BOTH the scanned track and the usage
                // counts / pair history for that category's tags, so "skip_scanned" and
                // "skip_used" both take effect immediately after resetting.
                const keys = activeBucket
                    ? activeBucket.tags.map((t) => t.en || t.tag || '')
                    : buckets.flatMap((b) => (b.tags || []).map((t) => t.en || t.tag || ''));
                next = clearScannedTags(baseLedger, keys);
                const keySet = new Set(keys.map((raw) => tagLedgerKey(raw)).filter(Boolean));
                for (const key of keySet) delete next.counts[key];
                for (const pairKey of Object.keys(next.pairs || {})) {
                    if (String(pairKey).split('|').some((tok) => keySet.has(tok))) delete next.pairs[pairKey];
                }
                next.updatedAt = Date.now();
            }
            state.tagUsageLedger = next;
            await setMeta('tagUsageLedger', next).catch(() => {});
            this.renderExtractModal(state);
            toast(scope === 'all' ? '已重置全部已扫与使用记录。' : `已重置${scopeLabel}的已扫与使用记录。`, 'success');
        });
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async handleExtractClick(action, btn, state) {
        if (action === 'source') {
            const source = ['worldbook', 'shujuku', 'tags', 'file'].includes(btn.dataset.source) ? btn.dataset.source : 'worldbook';
            if (state.source === source) {
                if (source === 'worldbook' && state.wiSelectedWorld && !state.wiEntries.length && !state.wiLoading) {
                    await this.extractLoadWorld(state.wiSelectedWorld);
                } else if (source === 'shujuku' && (!state.tables.length || state.fileName) && !state.shujukuLoading) {
                    await this.extractLoadShujuku(state);
                }
                return;
            }
            state.source = source;
            state.error = '';
            if (source === 'tags') {
                // Default to local tag library and turn off recent chat attachment for pure tag extraction.
                if (!['library', 'current', 'preset', 'paste'].includes(state.tagSourceMode)) state.tagSourceMode = 'library';
                state.attachRecent = false;
                state.attachCount = 0;
            }
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            if (source === 'worldbook' && state.wiSelectedWorld && !state.wiEntries.length && !state.wiLoading) {
                await this.extractLoadWorld(state.wiSelectedWorld);
            } else if (source === 'shujuku' && (!state.tables.length || state.fileName) && !state.shujukuLoading) {
                await this.extractLoadShujuku(state);
            }
            return;
        }
        if (action === 'tag-source-mode') {
            const mode = ['library', 'current', 'preset', 'paste'].includes(btn.dataset.value) ? btn.dataset.value : 'library';
            if (state.tagSourceMode === mode) return;
            state.tagSourceMode = mode;
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'tag-cat-select') {
            const catId = String(btn.dataset.cat || 'all');
            if (state.tagCategoryId === catId) return;
            state.tagCategoryId = catId;
            this.renderExtractTagLibrary(state);
            return;
        }
        if (action === 'tag-toggle-bulk') {
            state.tagShowBulkCats = !state.tagShowBulkCats;
            this.renderExtractTagLibrary(state);
            return;
        }
        if (action === 'tag-cat-pick-all' || action === 'tag-pick-all') {
            const rawList = this.filteredTagLibrary(state);
            const { list, excluded, mode } = this.filterTagPoolByDedupMode(state, rawList);
            if (!(state.tagPickedIds instanceof Set)) state.tagPickedIds = new Set();
            if (!list.length) {
                toast(rawList.length && excluded > 0 ? this.extractTagShortageMessage() : '当前筛选下没有可勾选的 Tag。', 'info');
                return;
            }
            const cap = 20000;
            const toAdd = list.slice(0, cap);
            for (const tag of toAdd) state.tagPickedIds.add(tag.id);
            if (excluded > 0) toast(`已自动跳过 ${excluded} 个${mode === 'skip_used' ? '已用过' : '已扫过'} Tag。`, 'info');
            if (state.tagPickedIds.size > 2000) {
                toast(`已全选当前筛选下 ${toAdd.length} 个 Tag，当前共选 ${state.tagPickedIds.size} 个；词池较大时可配合「每批词池」上限或分批提取。`, 'info');
            } else if (list.length > cap) {
                toast(`本类共 ${list.length} 个标签，已勾选前 ${cap} 个。`, 'info');
            }
            this.persistExtractDraftSelection(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'tag-cat-rand-preset') {
            const n = Math.max(1, Math.min(5000, Math.round(Number(btn.dataset.count) || 50)));
            state.tagRandomCount = n;
            this.persistExtractPrefs(state);
            const bodyEl = state.modal?.body;
            if (bodyEl) {
                const numInput = bodyEl.querySelector('input[data-xfield="tag-rand-count"]');
                if (numInput) numInput.value = String(n);
                bodyEl.querySelectorAll('[data-xaction="tag-cat-rand-preset"]').forEach((pBtn) => {
                    const on = Number(pBtn.dataset.count) === n;
                    pBtn.classList.toggle('is-active', on);
                    pBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
                });
                const catRandBtn = bodyEl.querySelector('[data-xaction="tag-cat-pick-rand"]');
                if (catRandBtn) catRandBtn.innerHTML = `<i class="fa-solid fa-dice"></i>本类随机抽 ${n} 个`;
                const allRandBtn = bodyEl.querySelector('[data-xaction="tag-all-cats-pick-rand"]');
                if (allRandBtn) allRandBtn.innerHTML = `<i class="fa-solid fa-layer-group"></i>各分类抽 ${n} 个`;
            }
            return;
        }
        if (action === 'tag-cat-pick-rand') {
            const n = Math.max(1, Math.min(5000, Math.round(Number(state.tagRandomCount) || 50)));
            const rawList = this.filteredTagLibrary(state);
            const { list, excluded, mode } = this.filterTagPoolByDedupMode(state, rawList);
            if (!(state.tagPickedIds instanceof Set)) state.tagPickedIds = new Set();
            if (!list.length) {
                toast(rawList.length && excluded > 0 ? this.extractTagShortageMessage() : '当前分类没有可抽取的 Tag。', 'info');
                return;
            }
            const unpicked = list.filter((t) => !state.tagPickedIds.has(t.id));
            const pool = unpicked.length ? unpicked : list;
            const sampled = sampleTagsSoftWeighted(pool, n, {
                ledger: state.tagUsageLedger,
                avoidOverused: mode === 'soft',
                softWeightDecay: getEngineRules().softWeightDecay,
            });
            for (const tag of sampled) state.tagPickedIds.add(tag.id);
            if ((mode === 'skip_used' || mode === 'skip_scanned') && sampled.length < n) {
                toast(this.extractTagShortageMessage(), 'info');
            } else {
                toast(`已随机勾选 ${sampled.length} 个标签${this.extractTagModeNote(mode)}（当前共选 ${state.tagPickedIds.size} 个）。`, 'success');
            }
            this.persistExtractDraftSelection(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'tag-all-cats-pick-rand') {
            const n = Math.max(1, Math.min(5000, Math.round(Number(state.tagRandomCount) || 50)));
            const buckets = this.extractTagBuckets(state).filter((b) => !b.isBulk && b.tags.length > 0);
            if (!buckets.length) {
                toast('没有可抽取的常规标签分类。', 'warning');
                return;
            }
            if (!(state.tagPickedIds instanceof Set)) state.tagPickedIds = new Set();
            const mode = this.extractTagDedupMode(state);
            const beforeSize = state.tagPickedIds.size;
            let touchedCats = 0;
            let shortageCats = 0;
            for (const bucket of buckets) {
                const { list } = this.filterTagPoolByDedupMode(state, bucket.tags);
                if (!list.length) {
                    shortageCats += 1;
                    continue;
                }
                const unpicked = list.filter((t) => !state.tagPickedIds.has(t.id));
                const pool = unpicked.length ? unpicked : list;
                const sampled = sampleTagsSoftWeighted(pool, n, {
                    ledger: state.tagUsageLedger,
                    avoidOverused: mode === 'soft',
                    softWeightDecay: getEngineRules().softWeightDecay,
                });
                if (sampled.length) touchedCats += 1;
                if ((mode === 'skip_used' || mode === 'skip_scanned') && sampled.length < n) shortageCats += 1;
                for (const tag of sampled) state.tagPickedIds.add(tag.id);
            }
            const addedCount = state.tagPickedIds.size - beforeSize;
            toast(`已从 ${touchedCats} 个常规分类各随机抽最多 ${n} 个，新增 ${addedCount} 个（当前共选 ${state.tagPickedIds.size} 个）${this.extractTagModeNote(mode)}。`, 'success');
            if (shortageCats > 0) toast(this.extractTagShortageMessage(), 'info');
            this.persistExtractDraftSelection(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'tag-pick-drop-scanned') {
            if (!(state.tagPickedIds instanceof Set) || !state.tagPickedIds.size) {
                toast('当前没有已选 Tag。', 'info');
                return;
            }
            const ledger = normalizeTagUsageLedger(state.tagUsageLedger);
            let removed = 0;
            for (const tag of this.tags || []) {
                if (!state.tagPickedIds.has(tag.id)) continue;
                const key = tagLedgerKey(tag);
                if (key && ledger.scanned[key] > 0) {
                    state.tagPickedIds.delete(tag.id);
                    removed += 1;
                }
            }
            toast(removed ? `已从已选 Tag 中剔除 ${removed} 个已扫过的 Tag。` : '已选 Tag 中没有已扫过的词条。', removed ? 'success' : 'info');
            this.persistExtractDraftSelection(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'tag-reset-scanned') {
            this.openExtractResetScannedDialog(state);
            return;
        }
        if (action === 'extract-batch-preset') {
            const value = Math.max(0, Math.min(25, Math.round(Number(btn.dataset.value) || 0)));
            state.manualBatches = value;
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'tag-cat-pick-clear') {
            const list = this.filteredTagLibrary(state, { includeHiddenScanned: true });
            if (state.tagPickedIds instanceof Set) {
                for (const tag of list) state.tagPickedIds.delete(tag.id);
            }
            this.persistExtractDraftSelection(state);
            this.renderExtractTagLibrary(state);
            this.renderExtractConfig(state, { syncPreview: true });
            return;
        }
        if (action === 'tag-pick-clear') {
            state.tagPickedIds = new Set();
            this.clearExtractDraftSelection();
            this.renderExtractTagLibrary(state);
            this.renderExtractConfig(state, { syncPreview: true });
            return;
        }
        if (action === 'extract-target-per-type') {
            const n = Math.max(1, Math.min(100, Math.round(Number(btn.dataset.value) || 5)));
            state.tagTargetPerType = n;
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'extract-abort-batch') {
            state.batchAbortRequested = true;
            this.renderExtractPreview(state);
            return;
        }
        if (action === 'extract-type') {
            const type = btn.dataset.type || '';
            if (!EXTRACT_TYPE_IDS.includes(type)) return;
            const current = normalizeExtractTypes(state.types, { mode: state.mode });
            const next = current.includes(type) ? current.filter((item) => item !== type) : [...current, type];
            if (!next.length) {
                toast('至少保留一种提取类型。', 'info');
                return;
            }
            this.setExtractTypes(state, next);
            return;
        }
        if (action === 'extract-type-all') {
            this.setExtractTypes(state, [...EXTRACT_TYPE_IDS]);
            return;
        }
        if (action === 'extract-type-common') {
            this.setExtractTypes(state, ['character', 'outfit', 'outfitCombo']);
            return;
        }
        if (action === 'extract-mode-preset') {
            const preset = btn.dataset.value || '';
            if (preset === 'no-char-pack') {
                this.setExtractTypes(state, ['outfitCombo', 'action', 'scene', 'fullCombo']);
            } else if (preset === 'action-scene') {
                this.setExtractTypes(state, ['action', 'scene']);
            }
            return;
        }
        if (action === 'wi-select-all') {
            const list = this.filteredWorldEntries(state);
            for (const entry of list) state.wiSelectedUids.add(String(entry.uid));
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'wi-select-none') {
            state.wiSelectedUids.clear();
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
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state, { syncPreview: true });
            return;
        }
        if (action === 'toggle-advanced') {
            state.advancedOpen = !state.advancedOpen;
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'extract-mode') {
            const next = normalizeExtractMode(btn.dataset.value);
            const nextTypes = next === 'characters' ? ['character'] : next === 'outfits' ? ['outfit'] : ['character', 'outfit'];
            if (normalizeExtractTypes(state.types, { mode: state.mode }).join(',') === nextTypes.join(',') && state.mode === next) return;
            state.mode = next;
            this.setExtractTypes(state, nextTypes);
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
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'toggle-column') {
            const table = state.tables.find((item) => item.id === btn.dataset.table);
            const header = btn.dataset.header || '';
            if (!table || !header) return;
            const key = columnOverrideKey(table, header);
            const current = resolveColumnState(table, header, { excludeLongText: state.excludeLongText, columnOverrides: state.columnOverrides || {} });
            state.columnOverrides = { ...(state.columnOverrides || {}), [key]: current.kept ? 'exclude' : 'include' };
            this.persistExtractPrefs(state);
            this.renderExtractModal(state);
            return;
        }
        if (action === 'preview-batch-skip' || action === 'preview-batch-update' || action === 'preview-batch-outfit-skip' || action === 'preview-batch-dedup') {
            const preview = state.preview;
            if (!preview) return;
            if (action === 'preview-batch-dedup') {
                for (const list of [preview.outfitCombos, preview.scenes, preview.actions, preview.fullCombos]) {
                    for (const item of list || []) {
                        if (item.dupName || item.dupReason) item.checked = false;
                    }
                }
            } else if (action === 'preview-batch-outfit-skip') {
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
            this.persistPendingExtractPreview(state);
            this.renderExtractPreview(state);
            return;
        }
        if (action === 'pose-cat-mode') {
            state.poseCatMode = ['auto', 'even', 'custom'].includes(btn.dataset.value) ? btn.dataset.value : 'auto';
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'outfit-cat-mode') {
            state.outfitCatMode = ['auto', 'even', 'custom'].includes(btn.dataset.value) ? btn.dataset.value : 'auto';
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'char-race-mode') {
            state.charRaceMode = ['auto', 'even', 'custom'].includes(btn.dataset.value) ? btn.dataset.value : 'auto';
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'pose-actor-scope') {
            state.poseActorScopeFilter = ['all', 'solo', 'multi'].includes(btn.dataset.value) ? btn.dataset.value : 'all';
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'scene-cat-mode') {
            state.sceneCatMode = ['auto', 'even', 'custom'].includes(btn.dataset.value) ? btn.dataset.value : 'auto';
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'pose-custom-cat') {
            const val = String(btn.dataset.value || '');
            const cur = new Set(normalizeCategoryPlan(state).poseCustomCats);
            if (cur.has(val)) {
                if (cur.size > 1) cur.delete(val);
            } else if (POSE_CATEGORY_DEFS.some((c) => c.id === val)) {
                cur.add(val);
            }
            state.poseCustomCats = Array.from(cur);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'outfit-custom-cat') {
            const val = String(btn.dataset.value || '');
            const cur = new Set(normalizeCategoryPlan(state).outfitCustomCats);
            if (cur.has(val)) {
                if (cur.size > 1) cur.delete(val);
            } else if (OUTFIT_PARTS.some((c) => c.id === val)) {
                cur.add(val);
            }
            state.outfitCustomCats = Array.from(cur);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'char-custom-race') {
            const val = String(btn.dataset.value || '');
            const plan = normalizeCategoryPlan(state);
            if (CHARACTER_NONHUMAN_RACE_IDS.includes(val) && normalizeCategoryPlan(state).charExcludeNonhuman) return;
            const cur = new Set(plan.charCustomRaces);
            if (cur.has(val)) {
                const visibleActiveCount = Array.from(cur).filter((id) => !(plan.charExcludeNonhuman && CHARACTER_NONHUMAN_RACE_IDS.includes(id))).length;
                if (visibleActiveCount > 1) cur.delete(val);
            } else if (CHARACTER_RACE_CATEGORIES.some((c) => c.id === val)) {
                cur.add(val);
            }
            state.charCustomRaces = Array.from(cur);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'scene-custom-cat') {
            const val = String(btn.dataset.value || '');
            const cur = new Set(normalizeCategoryPlan(state).sceneCustomCats);
            if (cur.has(val)) {
                if (cur.size > 1) cur.delete(val);
            } else if (SCENE_CATEGORY_DEFS.some((c) => c.id === val)) {
                cur.add(val);
            }
            state.sceneCustomCats = Array.from(cur);
            state.systemPromptOverride = '';
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'dedup-preset') {
            const preset = ['loose', 'balanced', 'strict'].includes(btn.dataset.value) ? btn.dataset.value : 'balanced';
            state.dedupConfig = normalizeDedupConfig({
                ...(state.dedupConfig || {}),
                preset,
                threshold: DEDUP_PRESET_THRESHOLDS[preset] ?? 0.68,
            });
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'preview-filter-type') {
            state.previewFilterType = btn.dataset.value || 'all';
            this.renderExtractPreview(state);
            return;
        }
        if (action === 'preview-toggle-hide-dup') {
            state.previewHideDup = !state.previewHideDup;
            state.dedupConfig = normalizeDedupConfig({
                ...(state.dedupConfig || {}),
                hideDupPreview: state.previewHideDup,
            });
            this.persistExtractPrefs(state);
            this.renderExtractPreview(state);
            return;
        }
        if (action === 'preview-regen-dups') {
            await this.regenDuplicatePreviewItems(state);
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
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'jailbreak-toggle-editor') {
            state.jailbreakEditorOpen = !state.jailbreakEditorOpen;
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'jailbreak-reset-prompt') {
            const preset = EXTRACT_JAILBREAK_PRESETS.find((p) => p.id === (state.jailbreakPresetId || 'global')) || EXTRACT_JAILBREAK_PRESETS[0];
            state.jailbreakCustomPrompt = preset.id === 'custom' ? '' : preset.prompt;
            this.persistExtractPrefs(state);
            this.renderExtractConfig(state);
            return;
        }
        if (action === 'retry-failed-batches') {
            await this.retryFailedExtractBatches(state);
            return;
        }
    },

    collectSelectedTagsForBatch(state) {
        if (state.source !== 'tags') return [];
        if (state.tagSourceMode === 'library') {
            const picked = state.tagPickedIds || new Set();
            return (this.tags || []).filter((tag) => picked.has(tag.id));
        }
        const rawText = this.extractTagSourceText(state);
        return String(rawText || '')
            .split(/[,，\n]+/)
            .map((part, idx) => part.trim())
            .filter(Boolean)
            .map((en, idx) => ({ id: `raw_${idx}`, en, zh: '', category: 'other' }));
    },

    openPendingPreviewInterceptDialog(state, existingTotal) {
        const dialog = this.openAppDialog({
            title: `当前还有 ${existingTotal} 项提取结果未保存入库`,
            subtitle: '继续新一轮提取前，请选择如何处理当前尚未入库的预览结果：',
            body: `<div class="cps-inline-empty cps-inline-empty-sm">已有待入库预览：<b>${htmlValue(this.previewCountsText(state.preview) || `${existingTotal} 项`)}</b>。您可以先返回检查并入库，或选择保留旧结果并追加，或丢弃旧结果重新提取。</div>`,
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        footer.innerHTML = `
            <button type="button" class="cps-btn cps-btn-ghost" data-xpending="back">返回查看当前结果</button>
            <button type="button" class="cps-btn cps-btn-primary" data-xpending="append">保留旧结果并追加新提取</button>
            <button type="button" class="cps-btn cps-btn-danger-soft" data-xpending="replace">丢弃旧结果，重新提取</button>`;
        footer.addEventListener('click', (event) => {
            const btn = event.target.closest?.('[data-xpending]');
            if (!btn) return;
            const choice = btn.dataset.xpending;
            dialog.close();
            if (choice === 'back') {
                state.modal?.body?.querySelector('#cps-x-preview')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                return;
            }
            if (choice === 'append') {
                this.runExtractPreview(state, { modeOverride: 'append' }).catch((error) => this.reportError(error, '提取失败'));
                return;
            }
            if (choice === 'replace') {
                this.runExtractPreview(state, { modeOverride: 'replace' }).catch((error) => this.reportError(error, '提取失败'));
            }
        });
        dialog.footer.appendChild(footer);
        dialog.footer.hidden = false;
    },

    async runExtractPreview(state, { modeOverride = null } = {}) {
        if (state.running) return;
        const existingTotal = this.previewTotalCount(state.preview);
        if (!modeOverride && existingTotal > 0) {
            this.openPendingPreviewInterceptDialog(state, existingTotal);
            return;
        }
        const prevPreview = modeOverride === 'append' && state.preview ? state.preview : null;
        const beforePreview = state.preview || null;
        const { rows, recent } = this.computeExtractRows(state);
        const types = normalizeExtractTypes(state.types, { mode: state.mode });
        const mode = this.extractCompatMode(types);
        const recentMessages = state.attachRecent ? (recent?.messages || []) : [];
        if (!rows.length && !recentMessages.length) {
            toast(state.source === 'tags'
                ? '请先选择或粘贴至少一段 Tag / 英文提示词，或开启「附加最近正文」。'
                : '请先选择至少一条要提取的资料（世界书条目或数据库表格行），或开启「附加最近正文」。', 'warning');
            return;
        }
        const catalog = this.extractOutfitCatalog(rows.map((row) => row.name), mode, types);
        const isTagLibraryBatch = state.source === 'tags' && state.tagSourceMode === 'library';
        const selectedTagObjs = isTagLibraryBatch ? this.collectSelectedTagsForBatch(state) : [];
        const targetPerType = Math.max(1, Math.min(100, Math.round(Number(state.tagTargetPerType) || 5)));
        const batchPlan = isTagLibraryBatch
            ? planTagBatchExtraction({
                tagCount: selectedTagObjs.length,
                targetPerType,
                types,
                manualBatches: state.manualBatches,
                manualTagLimit: state.manualTagLimit,
            })
            : { useBatched: false, batches: 1, perBatch: targetPerType, batchTagLimit: 80 };
        const tagDedupMode = this.extractTagDedupMode(state);

        state.running = true;
        state.error = '';
        state.preview = null;
        state.batchAbortRequested = false;
        state.cancelRequested = false;
        state.streamProgress = null;
        state.diagnostics = null;
        const runStartedAt = Date.now();
        state.estimatedInputTokens = this.extractEstimatedInputTokens(state).tokens;
        const abortController = new AbortController();
        state.abortController = abortController;
        const abortSignal = abortController.signal;
        state.batchProgress = batchPlan.useBatched ? { current: 1, total: batchPlan.batches, produced: 0 } : null;
        this.renderExtractModal(state);
        this.setBusy(true, '智能提取预设');
        const cfg = resolveFeatureAiRoute('extractWardrobe').config;

        const accumulated = {
            characters: [],
            outfits: [],
            outfitCombos: [],
            scenes: [],
            actions: [],
            fullCombos: [],
        };

        const dedupSwitches = normalizeDedupSwitches(state.dedupSwitches);
        const failedBatches = [];
        let salvagedAny = false;
        state.failedBatches = [];
        state.lastBatchMeta = null;
        try {
            if (isTagLibraryBatch && (batchPlan.useBatched || selectedTagObjs.length > 0)) {
                const consumedTagSet = new Set();
                const generatedTitles = [];
                const pairAvoidanceHints = buildPairAvoidanceHints(state.tagUsageLedger, selectedTagObjs, 18);
                const existingFingerprints = buildExistingPresetFingerprints({
                    characters: this.characters || [],
                    outfits: this.outfits || [],
                    outfitCombos: this.outfitCombos || [],
                    posePresets: this.posePresets || [],
                    scenePresets: this.scenePresets || [],
                    fullCombos: this.fullCombos || [],
                    types,
                    switches: dedupSwitches,
                });
                const totalBatches = batchPlan.useBatched ? batchPlan.batches : 1;
                const perBatch = batchPlan.useBatched ? batchPlan.perBatch : targetPerType;
                state.lastBatchMeta = { totalBatches, perBatch };
                const extractTimeoutMs = Math.max(180000, (Number(cfg.timeoutSec) || 180) * 1000);
                const extractMaxTokens = Math.min(32768, Math.max(8192, perBatch * Math.max(1, types.length) * 900, Number(cfg.maxTokens) || 8192));
                for (let b = 1; b <= totalBatches; b += 1) {
                    if (state.batchAbortRequested || this.extractSession !== state) break;
                    const producedSoFar = accumulated.characters.length + accumulated.outfits.length
                        + accumulated.outfitCombos.length + accumulated.scenes.length
                        + accumulated.actions.length + accumulated.fullCombos.length;
                    if (totalBatches > 1) {
                        state.batchProgress = { current: b, total: totalBatches, produced: producedSoFar };
                        this.renderExtractPreview(state);
                        this.updateExtractButtonStatus?.();
                    }
                    const dedupPool = this.filterTagPoolByDedupMode(state, selectedTagObjs);
                    const samplePool = dedupPool.list.length ? dedupPool.list : selectedTagObjs;
                    const sampledTags = sampleBalancedTagsForBatch(samplePool, {
                        limit: batchPlan.batchTagLimit,
                        consumedTagSet,
                        tagUsageLedger: state.tagUsageLedger,
                        softWeighted: true,
                        avoidOverused: tagDedupMode === 'soft',
                        categories: this.categories || [],
                        types,
                        excludeNonhuman: types.includes('character') && normalizeCategoryPlan(state).charExcludeNonhuman,
                    });
                    const rawSystemPrompt = String(state.systemPromptOverride || '').trim()
                        || buildTagBatchSystemPrompt({
                            style: state.style,
                            splitSetParts: state.splitSetParts,
                            types,
                            perBatch,
                            batchIndex: b,
                            totalBatches,
                            categoryPlan: normalizeCategoryPlan(state),
                        });
                    const rawUserPrompt = buildTagBatchUserPrompt({
                        batchIndex: b,
                        totalBatches,
                        perBatch,
                        sampledTags,
                        categories: this.categories || [],
                        generatedTitles,
                        existingFingerprints,
                        pairAvoidanceHints,
                        recentMessages,
                        types,
                    });
                    const { systemPrompt, userPrompt, prefillMessages } = applyExtractJailbreakToPrompts({
                        systemPrompt: rawSystemPrompt,
                        userPrompt: rawUserPrompt,
                        jailbreakEnabled: state.jailbreakEnabled !== false,
                        jailbreakPresetId: state.jailbreakPresetId || 'global',
                        jailbreakCustomPrompt: state.jailbreakCustomPrompt || '',
                    });
                    try {
                        const raw = await requestAiCompletion({
                            systemPrompt,
                            userPrompt,
                            prefillMessages,
                            temperature: totalBatches > 1 ? 0.45 : 0.25,
                            maxTokens: extractMaxTokens,
                            timeoutMs: extractTimeoutMs,
                            sendSafetySettings: Boolean(state.sendGeminiSafetyNone !== false),
                            taskName: totalBatches > 1 ? `批量提取预设（第 ${b}/${totalBatches} 批）` : '智能提取预设',
                            featureKey: 'extractWardrobe',
                            skipGlobalFraming: !(state.jailbreakEnabled !== false && (state.jailbreakPresetId || 'global') === 'global'),
                            responseLength: 2000,
                            quietName: 'Comfy Prompt Studio Extract',
                            hooks: this.extractAiHooks(state),
                            signal: abortSignal,
                        });
                        if (this.extractSession !== state) return;
                        const parsed = parseExtractionResponse(raw, { mode, types });
                        if (parsed._salvaged) salvagedAny = true;
                        const batchItems = [
                            ...(parsed.characters || []),
                            ...(parsed.outfits || []),
                            ...(parsed.outfitCombos || []),
                            ...(parsed.scenes || []),
                            ...(parsed.actions || []),
                            ...(parsed.fullCombos || []),
                        ];
                        for (const item of batchItems) {
                            if (item?.name) generatedTitles.push(item.name);
                            if (!Array.isArray(item?.sourceTags) || !item.sourceTags.length) {
                                const matched = matchSourceTagsFromPrompt(item, sampledTags);
                                if (matched.length) item.sourceTags = matched;
                            }
                            const tokens = extractConsumedTagTokens(item);
                            for (const tok of tokens) consumedTagSet.add(tok);
                        }
                        // Large pools (>300 tags): only mark actually referenced sourceTags as scanned,
                        // so sending 3,000 tags never marks the whole library as scanned.
                        const scannedBatch = sampledTags.length > 300
                            ? Array.from(new Set(batchItems.flatMap((item) => (Array.isArray(item?.sourceTags) ? item.sourceTags : []))))
                            : sampledTags;
                        if (scannedBatch.length) {
                            state.tagUsageLedger = recordScannedTags(state.tagUsageLedger, scannedBatch);
                            await setMeta('tagUsageLedger', state.tagUsageLedger).catch(() => {});
                        }
                        accumulated.characters.push(...(parsed.characters || []));
                        accumulated.outfits.push(...(parsed.outfits || []));
                        accumulated.outfitCombos.push(...(parsed.outfitCombos || []));
                        accumulated.scenes.push(...(parsed.scenes || []));
                        accumulated.actions.push(...(parsed.actions || []));
                        accumulated.fullCombos.push(...(parsed.fullCombos || []));
                    } catch (batchErr) {
                        const errCode = String(batchErr?.code || '');
                        if (errCode === 'aborted' || abortSignal.aborted || state.cancelRequested) {
                            state.cancelRequested = true;
                            state.batchAbortRequested = true;
                            break;
                        }
                        const isFatalConfig = errCode === 'auth' || errCode === 'translation-config' || errCode === 'safety-blocked' || errCode === 'thinking-exhausted' || errCode === 'client-cancelled';
                        failedBatches.push({
                            batch: b,
                            sampledTags,
                            error: batchErr?.message || String(batchErr),
                        });
                        if (isFatalConfig) {
                            if (totalBatches <= 1 || (accumulated.characters.length + accumulated.outfits.length + accumulated.outfitCombos.length + accumulated.scenes.length + accumulated.actions.length + accumulated.fullCombos.length) === 0) {
                                throw batchErr;
                            }
                            break;
                        }
                    }
                    if (totalBatches > 1) {
                        const nowProduced = accumulated.characters.length + accumulated.outfits.length
                            + accumulated.outfitCombos.length + accumulated.scenes.length
                            + accumulated.actions.length + accumulated.fullCombos.length;
                        state.batchProgress = { current: b, total: totalBatches, produced: nowProduced };
                        this.renderExtractPreview(state);
                        this.updateExtractButtonStatus?.();
                    }
                }
                state.failedBatches = failedBatches;
                const totalProducedAfterLoop = accumulated.characters.length + accumulated.outfits.length
                    + accumulated.outfitCombos.length + accumulated.scenes.length
                    + accumulated.actions.length + accumulated.fullCombos.length;
                if (state.cancelRequested && totalProducedAfterLoop === 0) {
                    state.preview = beforePreview;
                    state.failedBatches = [];
                    if (state.preview) this.persistPendingExtractPreview(state, { immediate: true });
                    else this.clearPendingExtractPreview?.();
                    toast('已取消本次提取。', 'info');
                    return;
                }
                if (totalProducedAfterLoop === 0 && failedBatches.length > 0) {
                    throw new Error(failedBatches.map((f) => (totalBatches > 1 ? `第 ${f.batch} 批：${f.error}` : f.error)).join('；'));
                }
            } else {
                const rawSystemPrompt = String(state.systemPromptOverride || '').trim()
                    || buildExtractSystemPrompt({ style: state.style, splitSetParts: state.splitSetParts, mode, types, existingOutfits: catalog, sourceKind: state.source === 'tags' ? 'tags' : '', categoryPlan: normalizeCategoryPlan(state), countTarget: state.source === 'tags' ? (Number(state.tagTargetPerType) || 5) : 0 });
                const rawUserPrompt = buildExtractUserPrompt({ rows, mode, recentMessages, types, sourceKind: state.source === 'tags' ? 'tags' : '' });
                const { systemPrompt, userPrompt, prefillMessages } = applyExtractJailbreakToPrompts({
                    systemPrompt: rawSystemPrompt,
                    userPrompt: rawUserPrompt,
                    jailbreakEnabled: state.jailbreakEnabled !== false,
                    jailbreakPresetId: state.jailbreakPresetId || 'global',
                    jailbreakCustomPrompt: state.jailbreakCustomPrompt || '',
                });
                const raw = await requestAiCompletion({
                    systemPrompt,
                    userPrompt,
                    prefillMessages,
                    temperature: 0.2,
                    maxTokens: Math.min(32768, Math.max(8192, (Number(state.tagTargetPerType) || 5) * Math.max(1, types.length) * 900, Number(cfg.maxTokens) || 8192)),
                    timeoutMs: Math.max(180000, (Number(cfg.timeoutSec) || 180) * 1000),
                    sendSafetySettings: Boolean(state.sendGeminiSafetyNone !== false),
                    taskName: '智能提取预设',
                    featureKey: 'extractWardrobe',
                    skipGlobalFraming: !(state.jailbreakEnabled !== false && (state.jailbreakPresetId || 'global') === 'global'),
                    responseLength: 1800,
                    quietName: 'Comfy Prompt Studio Extract',
                    hooks: this.extractAiHooks(state),
                    signal: abortSignal,
                });
                if (this.extractSession !== state) return;
                const parsed = parseExtractionResponse(raw, { mode, types });
                if (parsed._salvaged) salvagedAny = true;
                if (state.source === 'tags') {
                    const fallbackPool = this.collectSelectedTagsForBatch(state);
                    const parsedItems = [
                        ...(parsed.characters || []),
                        ...(parsed.outfits || []),
                        ...(parsed.outfitCombos || []),
                        ...(parsed.scenes || []),
                        ...(parsed.actions || []),
                        ...(parsed.fullCombos || []),
                    ];
                    for (const item of parsedItems) {
                        if (!Array.isArray(item?.sourceTags) || !item.sourceTags.length) {
                            const matched = matchSourceTagsFromPrompt(item, fallbackPool);
                            if (matched.length) item.sourceTags = matched;
                        }
                    }
                }
                Object.assign(accumulated, parsed);
            }

            const normalized = accumulated;
            if (this.extractSession !== state) return;
            const isTagSource = state.source === 'tags';
            const dedupConfig = normalizeDedupConfig(state.dedupConfig);
            const autoRemoveDups = dedupConfig.autoRemoveDuplicates !== false;
            const wantOutfit = types.includes('outfit');
            const existingOutfits = (this.outfits || []).map((outfit) => normalizeOutfit(outfit));
            const seenOutfits = [...existingOutfits];
            const existingOutfitById = new Map(existingOutfits.filter((o) => o.id).map((o) => [String(o.id), o]));
            const findOutfitReskinHit = (outfit) => {
                if (!wantOutfit) return null;
                const legacyHit = findOutfitDuplicate(outfit, seenOutfits, {
                    threshold: dedupConfig.threshold,
                    strictOutfitPartIsolation: dedupConfig.strictOutfitPartIsolation,
                    useNameSimilarity: dedupConfig.useNameSimilarity,
                });
                if (legacyHit) return { outfit: legacyHit.outfit, score: legacyHit.score, reason: legacyHit.reason };
                if (!isTagSource) return null;
                for (const ex of seenOutfits) {
                    const res = evaluatePresetDuplicate('outfit', outfit, ex, { switches: dedupSwitches, dedupConfig, existingById: existingOutfitById });
                    if (res.isDuplicate) {
                        return { outfit: ex, score: res.score, reason: res.reason, matchedSig: res.matchedSig || null };
                    }
                }
                return null;
            };
            const dupInfo = (hit) => (hit ? {
                id: hit.outfit.id,
                name: hit.outfit.name,
                prompt: hit.outfit.prompt || hit.outfit.name || '',
                score: hit.score,
                reason: hit.reason,
                matchedSig: hit.matchedSig || null,
            } : null);
            const markOutfit = (outfit) => {
                const sig = normalizeDedupSig('outfit', outfit?.dedupSig) || extractHeuristicDedupSig('outfit', outfit);
                const enriched = { ...outfit, dedupSig: sig };
                const hit = findOutfitReskinHit(enriched);
                if (!hit && wantOutfit) seenOutfits.push(normalizeOutfit(enriched));
                return {
                    ...enriched,
                    checked: hit && autoRemoveDups ? false : true,
                    dupLevel: hit ? 'red' : 'green',
                    dup: dupInfo(hit),
                    dupReason: hit && typeof hit.reason === 'string' && hit.reason.startsWith('🔴') ? hit.reason : '',
                    strategy: hit && autoRemoveDups ? 'skip' : 'import',
                    diffOpen: false,
                    parts: (outfit.parts || []).map((part) => {
                        const partSig = normalizeDedupSig('outfit', part?.dedupSig) || extractHeuristicDedupSig('outfit', part);
                        const partEnriched = { ...part, dedupSig: partSig };
                        const partHit = findOutfitReskinHit(partEnriched);
                        if (!partHit && wantOutfit) seenOutfits.push(normalizeOutfit(partEnriched));
                        return {
                            ...partEnriched,
                            checked: partHit && autoRemoveDups ? false : true,
                            dupLevel: partHit ? 'red' : 'green',
                            dup: dupInfo(partHit),
                            strategy: partHit && autoRemoveDups ? 'skip' : 'import',
                            diffOpen: false,
                        };
                    }),
                };
            };
            const existingChars = (this.characters || []).map((c) => normalizeCharacter(c));
            const existingCharById = new Map(existingChars.filter((c) => c.id).map((c) => [String(c.id), c]));
            const seenBatchChars = [];
            const previewCharacters = (normalized.characters || []).map((character) => {
                const charSig = normalizeDedupSig('character', character?.dedupSig) || extractHeuristicDedupSig('character', character);
                const enrichedChar = { ...character, dedupSig: charSig };
                const existsInLib = Boolean(this.findExistingCharacter(character.name));
                let dupReason = '';
                let matchedSig = null;
                if (isTagSource && !existsInLib) {
                    for (const ex of existingChars) {
                        const res = evaluatePresetDuplicate('character', enrichedChar, ex, { switches: dedupSwitches, dedupConfig, existingById: existingCharById });
                        if (res.isDuplicate) {
                            dupReason = res.reason;
                            matchedSig = res.matchedSig || null;
                            break;
                        }
                    }
                }
                if (!existsInLib && !dupReason) {
                    const normName = normalizeOutfitName(character.name);
                    const batchHit = seenBatchChars.find((prev) => {
                        const prevName = normalizeOutfitName(prev.name);
                        if (normName && prevName && (normName === prevName || (normName.length >= 2 && prevName.length >= 2 && (normName.includes(prevName) || prevName.includes(normName))))) return true;
                        if (isTagSource) {
                            const res = evaluatePresetDuplicate('character', enrichedChar, prev, { switches: dedupSwitches, dedupConfig });
                            if (res.isDuplicate) return true;
                        }
                        if (character.appearance && prev.appearance && outfitPromptSimilarity(character.appearance, prev.appearance) >= 0.62) return true;
                        return false;
                    });
                    if (batchHit) {
                        dupReason = `🔴 疑似人物换皮：与同批角色「${batchHit.name}」核心外貌高度重复`;
                        matchedSig = batchHit.dedupSig || null;
                    } else {
                        seenBatchChars.push(enrichedChar);
                    }
                }
                const exists = existsInLib || Boolean(dupReason);
                const batchOnlyDup = !existsInLib && Boolean(dupReason);
                return {
                    ...enrichedChar,
                    existsInLib,
                    checked: exists && autoRemoveDups ? false : true,
                    dupLevel: exists ? 'red' : 'green',
                    exists,
                    dupReason,
                    matchedSig,
                    strategy: batchOnlyDup && !autoRemoveDups ? 'new' : (exists ? 'skip' : 'new'),
                    outfits: wantOutfit ? (character.outfits || []).map(markOutfit) : [],
                };
            });

            // Layer 3: category-aware stripped dedup + dedupSig core prototype matching (strict anti-reskin on Tag extraction)
            const ensureAliases = (item) => {
                const list = Array.isArray(item.aliases) && item.aliases.length ? item.aliases : [];
                if (list.length) return list;
                const auto = generateShortAlias(item.name);
                return auto ? [auto] : [];
            };
            const applyAutoCheck = (list) => list.map((item) => ((item.dupName || item.dupReason) ? { ...item, checked: !autoRemoveDups } : item));
            const previewCombos = applyAutoCheck(detectBatchDuplicates(
                (normalized.outfitCombos || []).map((c) => ({ ...c, aliases: ensureAliases(c) })),
                this.outfitCombos || [],
                { type: isTagSource ? 'outfitCombo' : '', switches: dedupSwitches, dedupConfig, getPrompt: (c) => c.prompt || '' },
            ));
            const previewScenes = applyAutoCheck(detectBatchDuplicates(
                (normalized.scenes || []).map((s) => ({ ...s, type: 'scene', aliases: ensureAliases(s) })),
                this.scenePresets || [],
                { type: isTagSource ? 'scene' : '', switches: dedupSwitches, dedupConfig, getPrompt: (s) => s.prompt || s.scene || '' },
            ));
            const previewActions = applyAutoCheck(detectBatchDuplicates(
                (normalized.actions || []).map((a) => ({ ...a, type: 'action', aliases: ensureAliases(a) })),
                this.posePresets || [],
                { type: isTagSource ? 'action' : '', switches: dedupSwitches, dedupConfig, getPrompt: (a) => a.prompt || a.pose || '' },
            ));
            const previewFulls = applyAutoCheck(detectBatchDuplicates(
                (normalized.fullCombos || []).map((f) => ({ ...f, aliases: ensureAliases(f) })),
                this.fullCombos || [],
                { type: isTagSource ? 'fullCombo' : '', switches: dedupSwitches, dedupConfig, getPrompt: (f) => [f.outfit, f.pose, f.scene, f.outfitSlot?.text, f.poseSlot?.text, f.sceneSlot?.text].filter(Boolean).join(', ') },
            ));

            state.previewFilterType = 'all';
            state.previewHideDup = Boolean(dedupConfig.hideDupPreview);
            const nextPreview = {
                characters: previewCharacters,
                outfits: wantOutfit ? (normalized.outfits || []).map(markOutfit) : [],
                outfitCombos: previewCombos,
                scenes: previewScenes,
                actions: previewActions,
                fullCombos: previewFulls,
            };
            state.preview = prevPreview
                ? {
                    characters: [...(prevPreview.characters || []), ...nextPreview.characters],
                    outfits: [...(prevPreview.outfits || []), ...nextPreview.outfits],
                    outfitCombos: [...(prevPreview.outfitCombos || []), ...nextPreview.outfitCombos],
                    scenes: [...(prevPreview.scenes || []), ...nextPreview.scenes],
                    actions: [...(prevPreview.actions || []), ...nextPreview.actions],
                    fullCombos: [...(prevPreview.fullCombos || []), ...nextPreview.fullCombos],
                }
                : nextPreview;
            this.persistPendingExtractPreview(state, { immediate: true });
            const total = this.previewTotalCount(state.preview);
            const abortedNote = state.batchAbortRequested ? (state.cancelRequested ? '（已取消后续批次并保留已生成结果）' : '（已中止后续批次并保留已生成结果）') : '';
            const salvagedNote = salvagedAny ? '（部分输出被截断，已自动抢救完整条目）' : '';
            const modalVisible = Boolean(state.modal && state.modal.overlay?.isConnected && !state.modal.overlay.classList.contains('is-leaving'));
            if (modalVisible) {
                toast(total ? `提取完成${abortedNote}${salvagedNote}：${this.previewCountsText(state.preview)}，请预览确认。` : '模型没有提取到所选类型的预设，可调整资料或提示词后重试。', total ? 'success' : 'info');
            } else if (total) {
                // Background completion: clickable toast that reopens the wizard with the pending preview restored.
                toast(`智能提取已完成：共 ${total} 项${salvagedNote}，点击查看并入库`, 'success', {
                    actionLabel: '查看并入库',
                    onAction: () => this.openExtractWizard(),
                    duration: 15000,
                });
            } else {
                toast('后台提取已完成：模型没有提取到所选类型的预设。', 'info', {
                    actionLabel: '查看',
                    onAction: () => this.openExtractWizard(),
                    duration: 10000,
                });
            }
        } catch (error) {
            const isAborted = String(error?.code || '') === 'aborted' || state.cancelRequested || abortSignal.aborted;
            if (isAborted) {
                if (this.extractSession === state) {
                    state.preview = beforePreview || null;
                    state.error = '';
                    state.failedBatches = [];
                    if (state.preview) this.persistPendingExtractPreview(state, { immediate: true });
                    else this.clearPendingExtractPreview?.();
                }
                toast('已取消本次提取。', 'info');
            } else if (this.extractSession === state) {
                // Keep the previous preview when the user chose "append" and the new run failed.
                state.preview = prevPreview || beforePreview || null;
                state.error = this.formatExtractErrorMessage(state, error);
                state.diagnostics = this.buildExtractDiagnostics(state, error, cfg, runStartedAt);
                this.reportError(error, '提取失败');
            } else {
                this.reportError(error, '提取失败');
            }
        } finally {
            state.running = false;
            state.batchProgress = null;
            state.abortController = null;
            state.cancelRequested = false;
            this.setBusy(false, '智能提取预设');
            this.updateExtractButtonStatus?.();
            if (state.modal) this.renderExtractModal(state);
        }
    },

    async retryFailedExtractBatches(state) {
        if (!state || state.running) return;
        const queue = Array.isArray(state.failedBatches) ? [...state.failedBatches] : [];
        if (!queue.length) return;
        const mode = normalizeExtractMode(state.mode);
        const types = normalizeExtractTypes(state.types, { mode });
        const cfg = resolveFeatureAiRoute('extractWardrobe').config;
        const dedupSwitches = normalizeDedupSwitches(state.dedupSwitches);
        const perBatch = Number(state.lastBatchMeta?.perBatch) || Math.max(1, Number(state.tagTargetPerType) || 5);
        const totalBatches = Number(state.lastBatchMeta?.totalBatches) || Math.max(...queue.map((f) => Number(f.batch) || 1));
        const existingPreview = state.preview || { characters: [], outfits: [], outfitCombos: [], scenes: [], actions: [], fullCombos: [] };
        const retryStartedAt = Date.now();
        const existingFingerprints = buildExistingPresetFingerprints({
            characters: [...(this.characters || []), ...(existingPreview.characters || [])],
            outfits: [...(this.outfits || []), ...(existingPreview.outfits || [])],
            outfitCombos: [...(this.outfitCombos || []), ...(existingPreview.outfitCombos || [])],
            posePresets: [...(this.posePresets || []), ...(existingPreview.actions || [])],
            scenePresets: [...(this.scenePresets || []), ...(existingPreview.scenes || [])],
            fullCombos: [...(this.fullCombos || []), ...(existingPreview.fullCombos || [])],
            types,
            switches: dedupSwitches,
        });
        const generatedTitles = [
            ...(existingPreview.characters || []),
            ...(existingPreview.outfits || []),
            ...(existingPreview.outfitCombos || []),
            ...(existingPreview.scenes || []),
            ...(existingPreview.actions || []),
            ...(existingPreview.fullCombos || []),
        ].map((item) => item?.name).filter(Boolean);
        state.running = true;
        state.error = '';
        state.batchAbortRequested = false;
        state.cancelRequested = false;
        const abortController = new AbortController();
        state.abortController = abortController;
        const abortSignal = abortController.signal;
        this.renderExtractPreview(state);
        this.updateExtractButtonStatus?.();
        this.setBusy(true, '重试失败批次');
        const stillFailed = [];
        let remainingQueue = [];
        let addedCount = 0;
        let retrySalvaged = false;
        try {
            const extractTimeoutMs = Math.max(180000, (Number(cfg.timeoutSec) || 180) * 1000);
            const extractMaxTokens = Math.min(32768, Math.max(8192, perBatch * Math.max(1, types.length) * 900, Number(cfg.maxTokens) || 8192));
            for (let qi = 0; qi < queue.length; qi += 1) {
                const entry = queue[qi];
                if (state.cancelRequested || abortSignal.aborted) {
                    remainingQueue = queue.slice(qi);
                    break;
                }
                if (state.batchAbortRequested || this.extractSession !== state) {
                    stillFailed.push(entry);
                    continue;
                }
                const sampledTags = Array.isArray(entry.sampledTags) ? entry.sampledTags : [];
                const rawSystemPrompt = String(state.systemPromptOverride || '').trim()
                    || buildTagBatchSystemPrompt({
                        style: state.style,
                        splitSetParts: state.splitSetParts,
                        types,
                        perBatch,
                        batchIndex: entry.batch,
                        totalBatches,
                        categoryPlan: normalizeCategoryPlan(state),
                    });
                const rawUserPrompt = buildTagBatchUserPrompt({
                    batchIndex: entry.batch,
                    totalBatches,
                    perBatch,
                    sampledTags,
                    categories: this.categories || [],
                    generatedTitles,
                    existingFingerprints,
                    recentMessages: this.extractRecentMessages(state),
                    types,
                });
                const { systemPrompt, userPrompt, prefillMessages } = applyExtractJailbreakToPrompts({
                    systemPrompt: rawSystemPrompt,
                    userPrompt: rawUserPrompt,
                    jailbreakEnabled: state.jailbreakEnabled !== false,
                    jailbreakPresetId: state.jailbreakPresetId || 'global',
                    jailbreakCustomPrompt: state.jailbreakCustomPrompt || '',
                });
                try {
                    const raw = await requestAiCompletion({
                        systemPrompt,
                        userPrompt,
                        prefillMessages,
                        temperature: 0.45,
                        maxTokens: extractMaxTokens,
                        timeoutMs: extractTimeoutMs,
                        sendSafetySettings: Boolean(state.sendGeminiSafetyNone !== false),
                        taskName: `重试第 ${entry.batch}/${totalBatches} 批`,
                        featureKey: 'extractWardrobe',
                        skipGlobalFraming: !(state.jailbreakEnabled !== false && (state.jailbreakPresetId || 'global') === 'global'),
                        responseLength: 2000,
                        quietName: 'Comfy Prompt Studio Retry Batch',
                        hooks: this.extractAiHooks(state),
                        signal: abortSignal,
                    });
                    if (this.extractSession !== state) return;
                    const parsed = parseExtractionResponse(raw, { mode, types });
                    if (parsed._salvaged) retrySalvaged = true;
                    const newItems = [
                        ...(parsed.characters || []),
                        ...(parsed.outfits || []),
                        ...(parsed.outfitCombos || []),
                        ...(parsed.scenes || []),
                        ...(parsed.actions || []),
                        ...(parsed.fullCombos || []),
                    ];
                    for (const item of newItems) {
                        if (item?.name) generatedTitles.push(item.name);
                        if (!Array.isArray(item?.sourceTags) || !item.sourceTags.length) {
                            const matched = matchSourceTagsFromPrompt(item, sampledTags);
                            if (matched.length) item.sourceTags = matched;
                        }
                    }
                    const scannedBatch = sampledTags.length > 300
                        ? Array.from(new Set(newItems.flatMap((item) => (Array.isArray(item?.sourceTags) ? item.sourceTags : []))))
                        : sampledTags;
                    if (scannedBatch.length) {
                        state.tagUsageLedger = recordScannedTags(state.tagUsageLedger, scannedBatch);
                        await setMeta('tagUsageLedger', state.tagUsageLedger).catch(() => {});
                    }
                    const retryTagSource = state.source === 'tags';
                    const retryDedupConfig = normalizeDedupConfig(state.dedupConfig);
                    const retryAutoRemoveDups = retryDedupConfig.autoRemoveDuplicates !== false;
                    const retryEnsureAliases = (item) => {
                        const list = Array.isArray(item.aliases) && item.aliases.length ? item.aliases : [];
                        if (list.length) return list;
                        const auto = generateShortAlias(item.name);
                        return auto ? [auto] : [];
                    };
                    const retryApplyAutoCheck = (list) => list.map((item) => ((item.dupName || item.dupReason) ? { ...item, checked: !retryAutoRemoveDups } : item));
                    const retryCombos = retryApplyAutoCheck(detectBatchDuplicates(
                        (parsed.outfitCombos || []).map((c) => ({ ...c, aliases: retryEnsureAliases(c) })),
                        [...(this.outfitCombos || []), ...(existingPreview.outfitCombos || [])],
                        { type: retryTagSource ? 'outfitCombo' : '', switches: dedupSwitches, dedupConfig: retryDedupConfig, getPrompt: (c) => c.prompt || '' },
                    ));
                    const retryScenes = retryApplyAutoCheck(detectBatchDuplicates(
                        (parsed.scenes || []).map((s) => ({ ...s, type: 'scene', aliases: retryEnsureAliases(s) })),
                        [...(this.scenePresets || []), ...(existingPreview.scenes || [])],
                        { type: retryTagSource ? 'scene' : '', switches: dedupSwitches, dedupConfig: retryDedupConfig, getPrompt: (s) => s.prompt || s.scene || '' },
                    ));
                    const retryActions = retryApplyAutoCheck(detectBatchDuplicates(
                        (parsed.actions || []).map((a) => ({ ...a, type: 'action', aliases: retryEnsureAliases(a) })),
                        [...(this.posePresets || []), ...(existingPreview.actions || [])],
                        { type: retryTagSource ? 'action' : '', switches: dedupSwitches, dedupConfig: retryDedupConfig, getPrompt: (a) => a.prompt || a.pose || '' },
                    ));
                    const retryFulls = retryApplyAutoCheck(detectBatchDuplicates(
                        (parsed.fullCombos || []).map((f) => ({ ...f, aliases: retryEnsureAliases(f) })),
                        [...(this.fullCombos || []), ...(existingPreview.fullCombos || [])],
                        { type: retryTagSource ? 'fullCombo' : '', switches: dedupSwitches, dedupConfig: retryDedupConfig, getPrompt: (f) => [f.outfit, f.pose, f.scene, f.outfitSlot?.text, f.poseSlot?.text, f.sceneSlot?.text].filter(Boolean).join(', ') },
                    ));
                    // Retry batches: label characters / outfits with the same exists / strategy / dup / checked
                    // structure as runExtractPreview so applyExtractionResult and the preview UI stay consistent.
                    const retryExistingOutfits = [...(this.outfits || []), ...(existingPreview.outfits || [])].map((outfit) => normalizeOutfit(outfit));
                    const retrySeenOutfits = [...retryExistingOutfits];
                    const retryExistingOutfitById = new Map(retryExistingOutfits.filter((o) => o.id).map((o) => [String(o.id), o]));
                    const retryFindOutfitHit = (outfit) => {
                        const legacyHit = findOutfitDuplicate(outfit, retrySeenOutfits, {
                            threshold: retryDedupConfig.threshold,
                            strictOutfitPartIsolation: retryDedupConfig.strictOutfitPartIsolation,
                            useNameSimilarity: retryDedupConfig.useNameSimilarity,
                        });
                        if (legacyHit) return { outfit: legacyHit.outfit, score: legacyHit.score, reason: legacyHit.reason };
                        if (!retryTagSource) return null;
                        for (const ex of retrySeenOutfits) {
                            const res = evaluatePresetDuplicate('outfit', outfit, ex, { switches: dedupSwitches, dedupConfig: retryDedupConfig, existingById: retryExistingOutfitById });
                            if (res.isDuplicate) return { outfit: ex, score: res.score, reason: res.reason, matchedSig: res.matchedSig || null };
                        }
                        return null;
                    };
                    const retryDupInfo = (hit) => (hit ? {
                        id: hit.outfit.id,
                        name: hit.outfit.name,
                        prompt: hit.outfit.prompt || hit.outfit.name || '',
                        score: hit.score,
                        reason: hit.reason,
                        matchedSig: hit.matchedSig || null,
                    } : null);
                    const retryMarkOutfit = (outfit) => {
                        const sig = normalizeDedupSig('outfit', outfit?.dedupSig) || extractHeuristicDedupSig('outfit', outfit);
                        const enriched = { ...outfit, dedupSig: sig };
                        const hit = retryFindOutfitHit(enriched);
                        if (!hit) retrySeenOutfits.push(normalizeOutfit(enriched));
                        return {
                            ...enriched,
                            checked: hit && retryAutoRemoveDups ? false : true,
                            dupLevel: hit ? 'red' : 'green',
                            dup: retryDupInfo(hit),
                            dupReason: hit && typeof hit.reason === 'string' && hit.reason.startsWith('🔴') ? hit.reason : '',
                            strategy: hit && retryAutoRemoveDups ? 'skip' : 'import',
                            diffOpen: false,
                            parts: (outfit.parts || []).map((part) => {
                                const partSig = normalizeDedupSig('outfit', part?.dedupSig) || extractHeuristicDedupSig('outfit', part);
                                const partEnriched = { ...part, dedupSig: partSig };
                                const partHit = retryFindOutfitHit(partEnriched);
                                if (!partHit) retrySeenOutfits.push(normalizeOutfit(partEnriched));
                                return {
                                    ...partEnriched,
                                    checked: partHit && retryAutoRemoveDups ? false : true,
                                    dupLevel: partHit ? 'red' : 'green',
                                    dup: retryDupInfo(partHit),
                                    strategy: partHit && retryAutoRemoveDups ? 'skip' : 'import',
                                    diffOpen: false,
                                };
                            }),
                        };
                    };
                    const retryExistingChars = (this.characters || []).map((c) => normalizeCharacter(c));
                    const retryExistingCharById = new Map(retryExistingChars.filter((c) => c.id).map((c) => [String(c.id), c]));
                    const retrySeenChars = [];
                    const retryChars = (parsed.characters || []).map((character) => {
                        const charSig = normalizeDedupSig('character', character?.dedupSig) || extractHeuristicDedupSig('character', character);
                        const enrichedChar = { ...character, dedupSig: charSig };
                        const existsInLib = Boolean(this.findExistingCharacter(character.name));
                        let dupReason = '';
                        let matchedSig = null;
                        if (!existsInLib) {
                            if (retryTagSource) {
                                for (const ex of retryExistingChars) {
                                    const res = evaluatePresetDuplicate('character', enrichedChar, ex, { switches: dedupSwitches, dedupConfig: retryDedupConfig, existingById: retryExistingCharById });
                                    if (res.isDuplicate) { dupReason = res.reason; matchedSig = res.matchedSig || null; break; }
                                }
                            }
                            if (!dupReason) {
                                for (const prev of [...(existingPreview.characters || []), ...retrySeenChars]) {
                                    const normName = normalizeOutfitName(character.name);
                                    const prevName = normalizeOutfitName(prev?.name);
                                    if (normName && prevName && (normName === prevName || (normName.length >= 2 && prevName.length >= 2 && (normName.includes(prevName) || prevName.includes(normName))))) {
                                        dupReason = `🔴 疑似人物换皮：与已有角色「${prev.name}」核心外貌高度重复`;
                                        matchedSig = prev.matchedSig || prev.dedupSig || null;
                                        break;
                                    }
                                    if (retryTagSource) {
                                        const res = evaluatePresetDuplicate('character', enrichedChar, prev, { switches: dedupSwitches, dedupConfig: retryDedupConfig });
                                        if (res.isDuplicate) { dupReason = res.reason; matchedSig = res.matchedSig || null; break; }
                                    } else if (character.appearance && prev?.appearance && outfitPromptSimilarity(character.appearance, prev.appearance) >= 0.62) {
                                        dupReason = `🔴 疑似人物换皮：与已有角色「${prev.name}」核心外貌高度重复`;
                                        matchedSig = prev.matchedSig || prev.dedupSig || null;
                                        break;
                                    }
                                }
                            }
                            if (!dupReason) retrySeenChars.push(enrichedChar);
                        }
                        const exists = existsInLib || Boolean(dupReason);
                        const batchOnlyDup = !existsInLib && Boolean(dupReason);
                        return {
                            ...enrichedChar,
                            existsInLib,
                            checked: exists && retryAutoRemoveDups ? false : true,
                            dupLevel: exists ? 'red' : 'green',
                            exists,
                            dupReason,
                            matchedSig,
                            strategy: batchOnlyDup && !retryAutoRemoveDups ? 'new' : (exists ? 'skip' : 'new'),
                            outfits: (character.outfits || []).map(retryMarkOutfit),
                        };
                    });
                    const retryOutfits = (parsed.outfits || []).map(retryMarkOutfit);
                    existingPreview.characters = [...(existingPreview.characters || []), ...retryChars];
                    existingPreview.outfits = [...(existingPreview.outfits || []), ...retryOutfits];
                    existingPreview.outfitCombos = [...(existingPreview.outfitCombos || []), ...retryCombos];
                    existingPreview.scenes = [...(existingPreview.scenes || []), ...retryScenes];
                    existingPreview.actions = [...(existingPreview.actions || []), ...retryActions];
                    existingPreview.fullCombos = [...(existingPreview.fullCombos || []), ...retryFulls];
                    addedCount += newItems.length;
                } catch (err) {
                    if (String(err?.code || '') === 'aborted' || abortSignal.aborted || state.cancelRequested) {
                        state.cancelRequested = true;
                        state.batchAbortRequested = true;
                        remainingQueue = queue.slice(qi + 1);
                        break;
                    }
                    stillFailed.push({ ...entry, error: err?.message || String(err) });
                }
            }
            state.preview = existingPreview;
            state.failedBatches = state.cancelRequested ? remainingQueue : stillFailed;
            this.persistPendingExtractPreview(state, { immediate: true });
            if (state.cancelRequested) {
                toast(addedCount > 0 ? `已取消补跑，保留已追加的 ${addedCount} 项结果。` : '已取消本次提取。', 'info');
            } else if (addedCount > 0 && !stillFailed.length) {
                toast(`失败批次补跑完成，已追加 ${addedCount} 项结果。${retrySalvaged ? '（部分输出被截断，已自动抢救完整条目）' : ''}`, 'success');
            } else if (addedCount > 0) {
                toast(`补跑追加了 ${addedCount} 项，仍有 ${stillFailed.length} 批失败。`, 'info');
            } else {
                toast(`重试失败批次仍未成功：${stillFailed[0]?.error || '请检查配置'}`, 'error');
            }
        } catch (error) {
            if (String(error?.code || '') === 'aborted' || state.cancelRequested) {
                state.preview = existingPreview;
                toast('已取消本次提取。', 'info');
            } else {
                state.error = this.formatExtractErrorMessage(state, error);
                state.diagnostics = this.buildExtractDiagnostics(state, error, cfg, retryStartedAt);
                this.reportError(error, '重试失败批次失败');
            }
        } finally {
            state.running = false;
            state.abortController = null;
            state.cancelRequested = false;
            this.setBusy(false, '重试失败批次');
            this.updateExtractButtonStatus?.();
            if (state.modal) this.renderExtractModal(state);
        }
    },

    async regenDuplicatePreviewItems(state) {
        if (!state || state.running || !state.preview) return;
        const preview = state.preview;
        const dedupSwitches = normalizeDedupSwitches(state.dedupSwitches);
        const dedupConfig = normalizeDedupConfig(state.dedupConfig);
        const autoRemoveDups = dedupConfig.autoRemoveDuplicates !== false;
        const isDupGeneric = (item) => Boolean(item && (item.dupLevel === 'red' || item.dupReason || item.dupName));
        // v1.12.0: characters and standalone outfits flagged as duplicates/reskins are also regenerated in place.
        const isDupChar = (c) => Boolean(c && (c.dupReason || c.matchedSig || (!c.exists && c.dupLevel === 'red')));
        const isDupOutfit = (o) => Boolean(o && (o.dup || o.dupReason || o.dupLevel === 'red'));
        const dupCounts = {
            character: (preview.characters || []).filter(isDupChar).length,
            outfit: (preview.outfits || []).filter(isDupOutfit).length,
            outfitCombo: (preview.outfitCombos || []).filter(isDupGeneric).length,
            scene: (preview.scenes || []).filter(isDupGeneric).length,
            action: (preview.actions || []).filter(isDupGeneric).length,
            fullCombo: (preview.fullCombos || []).filter(isDupGeneric).length,
        };
        const regenTypes = Object.entries(dupCounts).filter(([, n]) => n > 0).map(([k]) => k);
        if (!regenTypes.length) {
            toast('当前预览中没有可重生成的重复预设项。', 'info');
            return;
        }
        const forbiddenSigs = [];
        const pushSig = (type, item) => {
            const sig = item?.matchedSig || item?.dedupSig || extractHeuristicDedupSig(type, item);
            const text = formatDedupSigCompact(sig);
            if (text) forbiddenSigs.push(`[${type}] ${text} (${item?.name || '重复项'})`);
        };
        (preview.characters || []).forEach((it) => { if (isDupChar(it)) pushSig('character', it); });
        (preview.outfits || []).forEach((it) => { if (isDupOutfit(it)) pushSig('outfit', it); });
        (preview.outfitCombos || []).forEach((it) => { if (isDupGeneric(it)) pushSig('outfitCombo', it); });
        (preview.scenes || []).forEach((it) => { if (isDupGeneric(it)) pushSig('scene', it); });
        (preview.actions || []).forEach((it) => { if (isDupGeneric(it)) pushSig('action', it); });
        (preview.fullCombos || []).forEach((it) => { if (isDupGeneric(it)) pushSig('fullCombo', it); });

        const selectedTagObjs = state.source === 'tags' ? this.collectSelectedTagsForBatch(state) : [];
        const maxCount = Math.max(...regenTypes.map((t) => dupCounts[t]), 1);
        const cfg = resolveFeatureAiRoute('extractWardrobe').config;
        const regenStartedAt = Date.now();
        state.running = true;
        state.error = '';
        state.cancelRequested = false;
        let regenSalvaged = false;
        const abortController = new AbortController();
        state.abortController = abortController;
        const abortSignal = abortController.signal;
        this.renderExtractPreview(state);
        this.updateExtractButtonStatus?.();
        this.setBusy(true, '仅重生成重复项');
        try {
            const pairAvoidanceHints = buildPairAvoidanceHints(state.tagUsageLedger, selectedTagObjs, 18);
            const existingFingerprints = buildExistingPresetFingerprints({
                characters: [...(this.characters || []), ...(preview.characters || []).filter((x) => !isDupChar(x))],
                outfits: [...(this.outfits || []), ...(preview.outfits || []).filter((x) => !isDupOutfit(x))],
                outfitCombos: [...(this.outfitCombos || []), ...(preview.outfitCombos || []).filter((x) => !isDupGeneric(x))],
                posePresets: [...(this.posePresets || []), ...(preview.actions || []).filter((x) => !isDupGeneric(x))],
                scenePresets: [...(this.scenePresets || []), ...(preview.scenes || []).filter((x) => !isDupGeneric(x))],
                fullCombos: [...(this.fullCombos || []), ...(preview.fullCombos || []).filter((x) => !isDupGeneric(x))],
                types: regenTypes,
                switches: dedupSwitches,
            });
            const tagDedupMode = this.extractTagDedupMode(state);
            const dedupPool = this.filterTagPoolByDedupMode(state, selectedTagObjs);
            const samplePool = dedupPool.list.length ? dedupPool.list : selectedTagObjs;
            const regenBatchPlan = planTagBatchExtraction({
                tagCount: selectedTagObjs.length,
                targetPerType: maxCount,
                types: regenTypes,
                manualBatches: state.manualBatches,
                manualTagLimit: state.manualTagLimit,
            });
            const sampledTags = sampleBalancedTagsForBatch(samplePool, {
                limit: regenBatchPlan.batchTagLimit,
                tagUsageLedger: state.tagUsageLedger,
                softWeighted: true,
                avoidOverused: tagDedupMode === 'soft',
                categories: this.categories || [],
                types: regenTypes,
                excludeNonhuman: regenTypes.includes('character') && normalizeCategoryPlan(state).charExcludeNonhuman,
            });
            const rawSystemPrompt = buildTagBatchSystemPrompt({
                style: state.style,
                splitSetParts: state.splitSetParts,
                types: regenTypes,
                perBatch: maxCount,
                categoryPlan: normalizeCategoryPlan(state),
            });
            const rawUserPrompt = buildTagBatchUserPrompt({
                batchIndex: 1,
                totalBatches: 1,
                perBatch: maxCount,
                sampledTags,
                categories: this.categories || [],
                existingFingerprints,
                pairAvoidanceHints,
                forbiddenSigs,
                types: regenTypes,
            });
            const { systemPrompt, userPrompt, prefillMessages } = applyExtractJailbreakToPrompts({
                systemPrompt: rawSystemPrompt,
                userPrompt: rawUserPrompt,
                jailbreakEnabled: state.jailbreakEnabled !== false,
                jailbreakPresetId: state.jailbreakPresetId || 'global',
                jailbreakCustomPrompt: state.jailbreakCustomPrompt || '',
            });
            const raw = await requestAiCompletion({
                systemPrompt,
                userPrompt,
                prefillMessages,
                temperature: 0.55,
                maxTokens: Math.min(32768, Math.max(8192, maxCount * Math.max(1, regenTypes.length) * 900, Number(cfg.maxTokens) || 8192)),
                timeoutMs: Math.max(180000, (Number(cfg.timeoutSec) || 180) * 1000),
                sendSafetySettings: Boolean(state.sendGeminiSafetyNone !== false),
                taskName: '仅重生成重复项',
                featureKey: 'extractWardrobe',
                skipGlobalFraming: !(state.jailbreakEnabled !== false && (state.jailbreakPresetId || 'global') === 'global'),
                responseLength: 1800,
                quietName: 'Comfy Prompt Studio Regen Dups',
                hooks: this.extractAiHooks(state),
                signal: abortSignal,
            });
            if (this.extractSession !== state) return;
            state.tagUsageLedger = recordScannedTags(state.tagUsageLedger, sampledTags);
            await setMeta('tagUsageLedger', state.tagUsageLedger).catch(() => {});
            const parsed = parseExtractionResponse(raw, { mode: 'both', types: regenTypes });
            if (parsed._salvaged) regenSalvaged = true;
            const parsedAll = [
                ...(parsed.characters || []),
                ...(parsed.outfits || []),
                ...(parsed.outfitCombos || []),
                ...(parsed.scenes || []),
                ...(parsed.actions || []),
                ...(parsed.fullCombos || []),
            ];
            for (const item of parsedAll) {
                if (!Array.isArray(item?.sourceTags) || !item.sourceTags.length) {
                    const matched = matchSourceTagsFromPrompt(item, sampledTags);
                    if (matched.length) item.sourceTags = matched;
                }
            }
            const ensureAliases = (item) => {
                const list = Array.isArray(item.aliases) && item.aliases.length ? item.aliases : [];
                if (list.length) return list;
                const auto = generateShortAlias(item.name);
                return auto ? [auto] : [];
            };
            const replaceDupsInPlace = (currentList, incomingList, existingList, type, getPrompt) => {
                const kept = (currentList || []).filter((x) => !isDupGeneric(x));
                const dupSlots = (currentList || []).length - kept.length;
                if (!dupSlots || !Array.isArray(incomingList) || !incomingList.length) return currentList || [];
                const fresh = detectBatchDuplicates(
                    incomingList.slice(0, dupSlots).map((x) => ({ ...x, ...(type === 'scene' || type === 'action' ? { type } : {}), aliases: ensureAliases(x) })),
                    [...(existingList || []), ...kept],
                    { type, switches: dedupSwitches, dedupConfig, getPrompt },
                );
                let fi = 0;
                return (currentList || []).map((orig) => {
                    if (!isDupGeneric(orig) || fi >= fresh.length) return orig;
                    const next = fresh[fi++];
                    const hit = Boolean(next.dupName || next.dupReason);
                    return {
                        ...next,
                        checked: hit && autoRemoveDups ? false : (next.checked !== false),
                        strategy: hit && autoRemoveDups ? 'skip' : (next.strategy || 'import'),
                    };
                });
            };
            if (dupCounts.character > 0) {
                const kept = (preview.characters || []).filter((x) => !isDupChar(x));
                const dupSlots = (preview.characters || []).length - kept.length;
                const incoming = (parsed.characters || []).slice(0, dupSlots);
                if (incoming.length) {
                    const existingList = (this.characters || []).map((c) => normalizeCharacter(c));
                    const fresh = detectBatchDuplicates(
                        incoming.map((c) => ({ ...c, aliases: ensureAliases(c) })),
                        [...existingList, ...kept],
                        { type: 'character', switches: dedupSwitches, dedupConfig, getPrompt: (c) => c.appearance || '' },
                    ).map((c) => {
                        const hit = Boolean(c.dupName || c.dupReason);
                        return {
                            ...c,
                            checked: hit && autoRemoveDups ? false : true,
                            dupLevel: hit ? 'red' : 'green',
                            exists: false,
                            existsInLib: false,
                            dupReason: hit ? (c.dupReason || `🔴 疑似与「${c.dupName || '已有角色'}」重复`) : '',
                            strategy: hit && autoRemoveDups ? 'skip' : 'new',
                            outfits: (c.outfits || []).map((o) => ({
                                ...o,
                                checked: o.checked !== false,
                                dupLevel: 'green',
                                dup: null,
                                dupReason: '',
                                strategy: 'import',
                                diffOpen: false,
                                parts: (o.parts || []).map((p) => ({ ...p, checked: p.checked !== false, dupLevel: 'green', dup: null, strategy: 'import', diffOpen: false })),
                            })),
                        };
                    });
                    let fi = 0;
                    preview.characters = (preview.characters || []).map((orig) => (isDupChar(orig) && fi < fresh.length ? fresh[fi++] : orig));
                }
            }
            if (dupCounts.outfit > 0) {
                const kept = (preview.outfits || []).filter((x) => !isDupOutfit(x));
                const dupSlots = (preview.outfits || []).length - kept.length;
                const incoming = (parsed.outfits || []).slice(0, dupSlots);
                if (incoming.length) {
                    const seen = [...(this.outfits || []).map((o) => normalizeOutfit(o)), ...kept.map((o) => normalizeOutfit(o))];
                    const fresh = incoming.map((outfit) => {
                        const sig = normalizeDedupSig('outfit', outfit?.dedupSig) || extractHeuristicDedupSig('outfit', outfit);
                        const enriched = { ...outfit, dedupSig: sig };
                        const legacyHit = findOutfitDuplicate(enriched, seen, {
                            threshold: dedupConfig.threshold,
                            strictOutfitPartIsolation: dedupConfig.strictOutfitPartIsolation,
                            useNameSimilarity: dedupConfig.useNameSimilarity,
                        });
                        let hit = legacyHit ? { outfit: legacyHit.outfit, score: legacyHit.score, reason: legacyHit.reason } : null;
                        if (!hit) {
                            for (const ex of seen) {
                                const res = evaluatePresetDuplicate('outfit', enriched, ex, { switches: dedupSwitches, dedupConfig });
                                if (res.isDuplicate) {
                                    hit = { outfit: ex, score: res.score, reason: res.reason, matchedSig: res.matchedSig || null };
                                    break;
                                }
                            }
                        }
                        if (!hit) seen.push(normalizeOutfit(enriched));
                        return {
                            ...enriched,
                            checked: hit && autoRemoveDups ? false : true,
                            dupLevel: hit ? 'red' : 'green',
                            dup: hit ? {
                                id: hit.outfit?.id || '',
                                name: hit.outfit?.name || '已有服装',
                                prompt: hit.outfit?.prompt || hit.outfit?.name || '',
                                score: hit.score,
                                reason: hit.reason,
                                matchedSig: hit.matchedSig || null,
                            } : null,
                            dupReason: hit && typeof hit.reason === 'string' && hit.reason.startsWith('🔴') ? hit.reason : '',
                            strategy: hit && autoRemoveDups ? 'skip' : 'import',
                            diffOpen: false,
                            parts: (outfit.parts || []).map((part) => ({
                                ...part,
                                checked: part.checked !== false,
                                dupLevel: 'green',
                                dup: null,
                                strategy: 'import',
                                diffOpen: false,
                            })),
                        };
                    });
                    let fi = 0;
                    preview.outfits = (preview.outfits || []).map((orig) => (isDupOutfit(orig) && fi < fresh.length ? fresh[fi++] : orig));
                }
            }
            if (dupCounts.outfitCombo > 0) {
                preview.outfitCombos = replaceDupsInPlace(preview.outfitCombos, parsed.outfitCombos, this.outfitCombos, 'outfitCombo', (c) => c.prompt || '');
            }
            if (dupCounts.scene > 0) {
                preview.scenes = replaceDupsInPlace(preview.scenes, parsed.scenes, this.scenePresets, 'scene', (s) => s.prompt || s.scene || '');
            }
            if (dupCounts.action > 0) {
                preview.actions = replaceDupsInPlace(preview.actions, parsed.actions, this.posePresets, 'action', (a) => a.prompt || a.pose || '');
            }
            if (dupCounts.fullCombo > 0) {
                preview.fullCombos = replaceDupsInPlace(preview.fullCombos, parsed.fullCombos, this.fullCombos, 'fullCombo', (f) => [f.outfit, f.pose, f.scene, f.outfitSlot?.text, f.poseSlot?.text, f.sceneSlot?.text].filter(Boolean).join(', '));
            }
            this.persistPendingExtractPreview(state, { immediate: true });
            toast(`已完成重复项定向重生成，并自动复检核心指纹。${regenSalvaged ? '（部分输出被截断，已自动抢救完整条目）' : ''}`, 'success');
        } catch (error) {
            if (String(error?.code || '') === 'aborted' || state.cancelRequested || abortSignal.aborted) {
                toast('已取消本次提取。', 'info');
            } else {
                state.error = this.formatExtractErrorMessage(state, error);
                state.diagnostics = this.buildExtractDiagnostics(state, error, cfg, regenStartedAt);
                this.reportError(error, '仅重生成重复项失败');
            }
        } finally {
            state.running = false;
            state.abortController = null;
            state.cancelRequested = false;
            this.setBusy(false, '仅重生成重复项');
            this.updateExtractButtonStatus?.();
            this.renderExtractPreview(state);
        }
    },

    async applyExtractionResult(state) {
        const preview = state.preview;
        if (!preview) {
            toast('请先生成预览。', 'info');
            return;
        }
        const types = normalizeExtractTypes(state.types, { mode: state.mode });
        const allChars = types.includes('character') ? (preview.characters || []) : [];
        const allStandalone = types.includes('outfit') ? (preview.outfits || []) : [];
        const allCombos = preview.outfitCombos || [];
        const allScenes = preview.scenes || [];
        const allActions = preview.actions || [];
        const allFulls = preview.fullCombos || [];
        const anyChecked = allChars.some((character) => character.checked !== false)
            || allStandalone.some((outfit) => outfit.checked !== false)
            || allCombos.some((combo) => combo.checked !== false)
            || allScenes.some((item) => item.checked !== false)
            || allActions.some((item) => item.checked !== false)
            || allFulls.some((combo) => combo.checked !== false);
        if (!anyChecked) {
            toast('没有勾选任何要入库的预设。', 'info');
            return;
        }
        const checkedChars = allChars.filter((character) => character.checked !== false && character.strategy !== 'skip');
        const checkedStandalone = allStandalone.filter((outfit) => outfit.checked !== false && outfit.strategy !== 'skip');
        const checkedCombos = allCombos.filter((combo) => combo.checked !== false);
        const checkedScenes = allScenes.filter((item) => item.checked !== false);
        const checkedActions = allActions.filter((item) => item.checked !== false);
        const checkedFulls = allFulls.filter((combo) => combo.checked !== false);
        const skippedStandaloneCount = allStandalone.filter((outfit) => outfit.checked !== false && outfit.strategy === 'skip').length;
        const skippedComboCount = allCombos.filter((combo) => combo.checked === false).length;
        const skippedPresetCount = [...allScenes, ...allActions].filter((item) => item.checked === false).length;
        const skippedFullCount = allFulls.filter((combo) => combo.checked === false).length;
        const totalNew = checkedChars.length + checkedStandalone.length + checkedCombos.length + checkedScenes.length + checkedActions.length + checkedFulls.length;
        if (!totalNew) {
            toast('勾选的内容均为「跳过 / 已存在」，没有需要入库的新内容。', 'info');
            return;
        }
        const sourceType = state.source === 'worldbook' ? 'worldbook' : (state.source === 'shujuku' || state.source === 'file') ? 'shujuku' : state.source === 'tags' ? 'tag' : 'manual';
        const sourceName = state.source === 'worldbook'
            ? (state.wiSelectedWorld || '酒馆世界书')
            : state.source === 'tags'
                ? '从 Tag 提取'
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
            let appearance = String(rawChar.appearance || '').trim();
            if (appearance && appearanceHasClothing(appearance)) {
                const resolved = await this.confirmClothingInAppearanceFlow?.({ charName: name, appearance });
                if (!resolved || resolved.action === 'edit') return;
                if (resolved.action === 'strip') {
                    appearance = String(resolved.appearance || '').trim();
                    rawChar.appearance = appearance;
                }
            }
            const existing = findCharByName(name);
            const strategy = existing ? (['overwrite', 'append'].includes(rawChar.strategy) ? rawChar.strategy : 'skip') : 'new';
            if (existing && strategy === 'skip') continue;
            const characterId = existing?.id || makeWardrobeId('char');
            const incoming = normalizeCharacter({
                name,
                gender: normalizeGender(rawChar.gender),
                raceCategory: rawChar.raceCategory || existing?.raceCategory || '',
                style: state.style,
                appearance,
                body: String(rawChar.body || '').trim(),
                sourceChatKey: sourceType === 'shujuku' ? (getCurrentChatKey(activeCard.cardKey || undefined) || '') : '',
                summary: String(rawChar.summary || '').trim(),
                sourceType,
                sourceName,
                // Tag-extracted characters go to global "All Characters" (unbound);
                // worldbook/shujuku characters bind to the active SillyTavern card.
                boundCardKey: (existing || state.source === 'tags') ? '' : activeCard.cardKey || '',
                boundCardName: (existing || state.source === 'tags') ? '' : (activeCard.cardKey ? activeCard.cardName || '' : ''),
                recommendedOutfitIds: [],
                createdAt: now,
                updatedAt: now,
            });
            const outfitIds = [];
            if (types.includes('outfit')) {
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
        let newComboCount = 0;
        let newSceneCount = 0;
        let newPoseCount = 0;
        let newFullCount = 0;
        const resolveAliases = (item) => {
            const list = Array.isArray(item?.aliases) ? item.aliases.map((a) => String(a || '').trim().replace(/^@+/, '')).filter(Boolean) : [];
            if (list.length) return list;
            const auto = generateShortAlias(item?.name || '');
            return auto ? [auto] : [];
        };
        try {
            await saveCharacters(workingCharacters);
            await saveOutfits(workingOutfits);
            const ledgerItems = [...checkedChars, ...checkedStandalone];
            // v1.12.0: record nested outfit source tags too when characters carry outfits.
            for (const character of checkedChars) {
                for (const outfit of character.outfits || []) {
                    if (outfit && outfit.checked !== false && outfit.strategy !== 'skip') ledgerItems.push(outfit);
                }
            }
            for (const combo of checkedCombos) {
                const promptText = String(combo.prompt || '').trim();
                const sig = normalizeDedupSig('outfitCombo', combo.dedupSig) || extractHeuristicDedupSig('outfitCombo', combo);
                await saveOutfitCombo({
                    name: String(combo.name || '').trim() || promptText.slice(0, 24) || '未命名服装搭配',
                    ...(combo.category ? { category: normalizeOutfitComboCategory(combo.category, '') || inferOutfitComboCategory({ ...combo, category: '' }) } : {}),
                    style: combo.style || state.style,
                    prompt: promptText,
                    items: promptText ? [{ kind: 'text', text: promptText }] : [],
                    aliases: resolveAliases(combo),
                    sourceCharacterId: '',
                    sourceCharacterName: String(combo.sourceCharacterName || '').trim(),
                    ...(sig ? { dedupSig: sig } : {}),
                });
                ledgerItems.push(combo);
                newComboCount += 1;
            }
            for (const item of checkedScenes) {
                const promptText = String(item.prompt || '').trim();
                const sig = normalizeDedupSig('scene', item.dedupSig) || extractHeuristicDedupSig('scene', item);
                await saveScenePreset({
                    name: String(item.name || '').trim() || promptText.slice(0, 24) || '未命名场景',
                    type: 'scene',
                    category: item.categoryManual && item.category ? item.category : inferSceneCategory(item),
                    style: state.style || 'moss',
                    scene: promptText,
                    prompt: promptText,
                    aliases: resolveAliases(item),
                    ...(sig ? { dedupSig: sig } : {}),
                });
                ledgerItems.push(item);
                newSceneCount += 1;
            }
            for (const item of checkedActions) {
                const promptText = String(item.prompt || '').trim();
                const sig = normalizeDedupSig('action', item.dedupSig) || extractHeuristicDedupSig('action', item);
                const finalCat = item.categoryManual && item.category ? item.category : inferPoseCategory(item);
                const finalScope = item.actorScopeManual && (item.actorScope === 'solo' || item.actorScope === 'multi')
                    ? item.actorScope
                    : inferPoseActorScope({ ...item, category: finalCat, prompt: promptText });
                await savePosePreset({
                    name: String(item.name || '').trim() || promptText.slice(0, 24) || '未命名表情动作',
                    category: finalCat,
                    actorScope: finalScope,
                    style: state.style || 'moss',
                    pose: promptText,
                    prompt: promptText,
                    aliases: resolveAliases(item),
                    ...(sig ? { dedupSig: sig } : {}),
                });
                ledgerItems.push(item);
                newPoseCount += 1;
            }
            for (const combo of checkedFulls) {
                const sig = normalizeDedupSig('fullCombo', combo.dedupSig) || extractHeuristicDedupSig('fullCombo', combo);
                await saveFullCombo({
                    name: String(combo.name || '').trim() || '未命名完整搭配',
                    style: combo.style || state.style,
                    outfitSlot: { text: String(combo.outfit || '').trim() },
                    poseSlot: { text: String(combo.pose || '').trim() },
                    sceneSlot: { text: String(combo.scene || '').trim() },
                    connectors: {
                        outfit: String(combo.connectorOutfit || ', wearing '),
                        scene: String(combo.connectorScene || ', '),
                    },
                    aliases: resolveAliases(combo),
                    ...(sig ? { dedupSig: sig } : {}),
                });
                ledgerItems.push(combo);
                newFullCount += 1;
            }
            if (ledgerItems.length) {
                try {
                    const currentLedger = normalizeTagUsageLedger(await getMeta('tagUsageLedger'));
                    const nextLedger = recordTagUsageLedger(currentLedger, ledgerItems);
                    state.tagUsageLedger = nextLedger;
                    await setMeta('tagUsageLedger', nextLedger);
                } catch {
                    // tag usage ledger persistence is non-fatal
                }
            }
            await this.reloadWardrobeData();
            if (typeof this.reloadComboPresets === 'function') await this.reloadComboPresets();
            if (typeof this.invalidateAtIndex === 'function') this.invalidateAtIndex();
            // v1.12.0: a successful apply resets the extraction session (background/continue state cleared).
            if (this.extractSession === state) this.extractSession = null;
            if (this.extractState === state) this.extractState = null;
            state.preview = null;
            state.tagPickedIds = new Set();
            state.tagPastedText = '';
            this.clearPendingExtractPreview();
            this.clearExtractDraftSelection();
            const appliedModal = state.modal;
            state.modal = null;
            appliedModal?.close?.();
            this.renderWardrobe();
            this.updateExtractButtonStatus?.();
            if (typeof this.renderSidebar === 'function') this.renderSidebar();
            const skippedParts = [];
            if (skippedOutfitCount) skippedParts.push(`${skippedOutfitCount} 件重复服装`);
            if (skippedComboCount) skippedParts.push(`${skippedComboCount} 个已存在服装搭配`);
            if (skippedPresetCount) skippedParts.push(`${skippedPresetCount} 个已存在场景/动作`);
            if (skippedFullCount) skippedParts.push(`${skippedFullCount} 个已存在完整搭配`);
            const skippedText = skippedParts.length ? `、跳过 ${skippedParts.join(' / ')}` : '';
            const extraParts = [];
            if (newComboCount) extraParts.push(`新增 ${newComboCount} 个服装搭配`);
            if (newPoseCount) extraParts.push(`新增 ${newPoseCount} 个表情动作`);
            if (newSceneCount) extraParts.push(`新增 ${newSceneCount} 个完整场景`);
            if (newFullCount) extraParts.push(`新增 ${newFullCount} 个完整搭配`);
            toast(`已入库：新增 ${newCharCount} 个角色、更新 ${updatedCharCount} 个角色、新增 ${newOutfitCount} 件服装${updatedOutfitCount ? `、覆盖更新 ${updatedOutfitCount} 件服装` : ''}${extraParts.length ? `、${extraParts.join('、')}` : ''}${skippedText}。`, 'success');
        } finally {
            this.setBusy(false, '角色与衣柜入库');
        }
    },
};
