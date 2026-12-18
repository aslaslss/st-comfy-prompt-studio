/**
 * Character & wardrobe extraction wizard mixin for PromptStudioApp.
 *
 * Reads SillyTavern worldbooks, shujuku database tables, or imported JSON
 * files, runs LLM extraction into a reviewable preview, and saves selected
 * characters and outfits to IndexedDB. Mixed into PromptStudioApp.prototype
 * via Object.assign.
 */
import {
    getTranslationSettings,
    getExtractPrefs,
    saveExtractPrefs,
} from '../profileManager.js';
import { saveCharacters, saveOutfits } from '../db.js';
import {
    getActiveStCardInfo,
    getRecentChatExcerpt,
    getSTContext,
    requestAiCompletion,
    describeAiRoute,
} from '../stIntegration.js';
import {
    OUTFIT_PARTS,
    OUTFIT_PART_IDS,
    CHARACTER_GENDERS,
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
    getExtractStyle,
    normalizeExtractMode,
    buildExtractSystemPrompt,
    buildExtractUserPrompt,
    parseExtractionResponse,
    buildOutfitCatalog,
    findOutfitDuplicate,
    normalizeOutfitName,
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
    },

    renderExtractPreview(state) {
        const modal = state.modal;
        if (!modal || !modal.overlay.isConnected) return;
        const previewEl = modal.body.querySelector('#cps-x-preview');
        if (previewEl) previewEl.innerHTML = this.extractPreviewHtml(state);
        this.updateExtractFooter(state);
        this.updateAiRouteBadges();
    },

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
        return '';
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

    extractOutfitCatalog(preferredNames = [], mode = null) {
        const resolvedMode = normalizeExtractMode(mode || this.extractState?.mode);
        if (resolvedMode === 'characters') return [];
        try {
            return buildOutfitCatalog(this.outfits || [], { preferredNames: preferredNames || [], limit: 120 });
        } catch {
            return [];
        }
    },

    extractStatsText(state, info) {
        const recent = info?.recent || { count: 0, chars: 0 };
        const recentText = state.attachRecent ? ` · 附加正文 ${recent.count} 条（约 ${recent.chars} 字符）` : '';
        const genderText = info?.skipped?.gender ? ` · 已按性别跳过 ${info.skipped.gender} 行` : '';
        if (info?.rows?.length) return `将发送 ${info.rows.length} 条资料 · 约 ${info.totalChars} 字符${recentText}${genderText}`;
        if (state.attachRecent && recent.count) return `当前没有选中的资料，仅附加正文 ${recent.count} 条（约 ${recent.chars} 字符）${genderText}`;
        return `当前没有可发送的资料${genderText}`;
    },

    updateExtractConfigStats(state) {
        const modal = state?.modal;
        if (!modal) return;
        const info = this.computeExtractRows(state);
        const statsEl = modal.body.querySelector('#cps-x-stats');
        if (statsEl) statsEl.textContent = this.extractStatsText(state, info);
        this.updateExtractFooter(state);
    },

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
        const reasonLabel = dup.reason === 'matchedId' ? 'AI 命中旧服装 ID' : dup.reason === 'prompt' ? '英文描述高度相似' : dup.reason === 'name' ? '中文名称高度相似' : '名称与描述均相似';
        return `<div class="cps-outfit-diff">
            <div class="cps-outfit-diff-col cps-outfit-diff-old"><b>现有「${htmlValue(dup.name)}」</b><p>${htmlValue(dup.prompt || '（无描述）')}</p></div>
            <div class="cps-outfit-diff-col cps-outfit-diff-new"><b>本次提取「${htmlValue(outfit.name)}」</b><p>${htmlValue(outfit.prompt || '')}</p></div>
            <span class="cps-meta cps-outfit-diff-meta">匹配度 ${percent}% · ${reasonLabel}</span>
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
            <textarea class="cps-input" rows="2" data-xfield="${fieldPrefix}:prompt" aria-label="服装描述">${htmlValue(outfit.prompt)}</textarea>
            ${partsHtml}
        </div>`;
    },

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
    },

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
    },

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
    },

    async handleExtractSelect(kind, target, state) {
        if (kind === 'wi-world') {
            const name = target.value;
            if (!name || name === state.wiSelectedWorld) return;
            await this.extractLoadWorld(name);
        }
    },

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
    },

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
    },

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
    },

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
    },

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
                featureKey: 'extractWardrobe',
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
    },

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
    },
};
