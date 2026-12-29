/**
 * Three-plugin Prompt Hub modal UI and settings card ("三端提示词统一审查与一键导入/导出中心").
 * Pure native DOM (zero-build ESM), strict singleton, light/dark theme aware, 390x844 mobile friendly.
 */
import { confirmDialog, toast } from '../uiKit.js';
import { htmlValue } from './helpers.js';
import {
    listAllPrompts,
    setComfyPrompt,
    exportPromptsPack,
    previewImportPromptsPack,
    applyImportPromptsPack,
    resetAllPromptsToNewDefaults,
    getExternalPromptRegistry,
    PROMPT_PLUGIN_LABELS,
} from '../promptHub.js';

let activeHubInstance = null;
let globalDelegationBound = false;

function safeToast(msg, type = 'info') {
    try { toast(msg, type); } catch {}
}

async function callPluginRegistrySet(item, text) {
    if (item.plugin === 'comfy') return setComfyPrompt(item.key, text);
    const reg = getExternalPromptRegistry(item.plugin);
    if (!reg) return { ok: false, reason: '未检测到该插件（导入/编辑时自动跳过）' };
    return reg.set(item.key, text);
}

async function callPluginRegistryReset(item) {
    if (item.plugin === 'comfy') return setComfyPrompt(item.key, '');
    const reg = getExternalPromptRegistry(item.plugin);
    if (!reg) return { ok: false, reason: '未检测到该插件' };
    if (typeof reg.reset === 'function') return reg.reset(item.key);
    return reg.set(item.key, '');
}

export function pickPromptPackJsonFile(onText) {
    document.querySelectorAll('[data-cps-ph-dynamic-file]').forEach((el) => { try { el.remove(); } catch {} });
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.dataset.cpsPhDynamicFile = '1';
    input.style.display = 'none';
    let settled = false;
    input.addEventListener('change', async () => {
        if (settled) return;
        settled = true;
        try {
            const f = input.files?.[0];
            if (f && typeof onText === 'function') await onText(await f.text(), f.name);
        } finally {
            try { input.remove(); } catch {}
        }
    });
    document.body.appendChild(input);
    try { input.click(); } catch {}
}

function buildDownloadFileName() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    return `三端提示词备份_${stamp}.json`;
}

export async function exportAndDownloadPromptsPack({ download = true } = {}) {
    const pack = await exportPromptsPack();
    try { window.__cpsLastExportedPromptPack = pack; } catch {}
    if (download) {
        try {
            const json = JSON.stringify(pack, null, 2);
            const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = buildDownloadFileName();
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                try { a.remove(); URL.revokeObjectURL(url); } catch {}
            }, 1500);
        } catch {
            // Download blocked in headless harness: pack is still available on window.__cpsLastExportedPromptPack.
        }
    }
    return pack;
}

export async function refreshPromptHubCardSummaries() {
    try {
        const nodes = document.querySelectorAll('[data-cps-ph-summary]');
        if (!nodes.length) return;
        const { counts, availability } = await listAllPrompts();
        const text = `Comfy ${counts.comfy} 项（自定义 ${counts.customComfy}） · 状态栏 ${availability.statusbar ? `${counts.statusbar} 项（自定义 ${counts.customStatusbar}）` : '未检测到'} · 小手机 ${availability.phone ? `${counts.phone} 项（自定义 ${counts.customPhone}）` : '未检测到'}`;
        nodes.forEach((n) => { n.textContent = text; });
    } catch {}
}

export function openPromptHubModal(app, options = {}) {
    if (!document?.body) return null;
    // Strict singleton: close any previous instance cleanly and remove stale overlays.
    if (activeHubInstance) {
        try { activeHubInstance.close(); } catch {}
        activeHubInstance = null;
    }
    document.querySelectorAll('#cps-prompt-hub-overlay').forEach((el) => el.remove());

    const state = {
        tab: options.tab || 'all',
        search: '',
        onlyCustom: false,
        selectedKey: options.focusKey ? `${options.plugin || 'comfy'}|${options.focusKey}` : null,
        items: [],
        availability: { comfy: true, statusbar: false, phone: false },
        counts: {},
        importPreview: null,
        importResult: null,
        confirmResetAll: false,
        editorDirty: false,
    };

    const overlay = document.createElement('div');
    overlay.id = 'cps-prompt-hub-overlay';
    overlay.className = 'cps-dialog-overlay cps-prompt-hub-overlay is-ready';
    overlay.setAttribute('role', 'presentation');
    overlay.innerHTML = `
        <div class="cps-prompt-hub-card" role="dialog" aria-modal="true" aria-label="三端提示词审查中心">
            <header class="cps-ph-topbar">
                <div class="cps-ph-title-wrap">
                    <h3 class="cps-ph-title">🔍 三端提示词审查中心</h3>
                    <span class="cps-ph-subtitle" data-cps-ph-summary>正在汇总三端提示词…</span>
                </div>
                <button type="button" class="cps-icon-btn cps-ph-close-btn" data-cps-ph-act="close" aria-label="关闭提示词审查中心">✕</button>
            </header>

            <div class="cps-ph-toolbar">
                <div class="cps-ph-tabs" role="tablist" aria-label="插件筛选">
                    <button type="button" class="cps-ph-tab" data-cps-ph-tab="all" role="tab">全部</button>
                    <button type="button" class="cps-ph-tab" data-cps-ph-tab="comfy" role="tab">Comfy 工作台</button>
                    <button type="button" class="cps-ph-tab" data-cps-ph-tab="statusbar" role="tab">状态栏 V4.200</button>
                    <button type="button" class="cps-ph-tab" data-cps-ph-tab="phone" role="tab">瑟瑟小手机 V1.600</button>
                </div>
                <div class="cps-ph-filter-row">
                    <input type="search" class="cps-input cps-ph-search" data-cps-ph-search placeholder="搜索中文名 / key / 提示词文本…" aria-label="搜索提示词" />
                    <label class="cps-ph-check"><input type="checkbox" data-cps-ph-only-custom /><span>只看已修改</span></label>
                </div>
            </div>

            <div class="cps-ph-actionbar">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-cps-ph-act="export">📤 一键导出全部</button>
                <button type="button" class="cps-btn cps-btn-sm" data-cps-ph-act="import">📥 一键导入</button>
                <button type="button" class="cps-btn cps-btn-sm" data-cps-ph-act="reset-all">♻️ 全部恢复新版默认</button>
                <span class="cps-ph-conn-line" data-cps-ph-conn></span>
            </div>

            <div class="cps-ph-banner" data-cps-ph-banner hidden></div>

            <div class="cps-ph-body">
                <aside class="cps-ph-list-pane">
                    <div class="cps-ph-list-meta" data-cps-ph-list-meta>0 项</div>
                    <div class="cps-ph-list" id="cps-ph-list" data-cps-ph-list></div>
                </aside>
                <main class="cps-ph-editor-pane" data-cps-ph-editor-pane>
                    <div class="cps-ph-empty-editor">请从左侧选择一条提示词进行查看、对比或编辑。</div>
                </main>
            </div>

            <section class="cps-ph-import-overlay" data-cps-ph-import-panel hidden></section>
        </div>
    `;
    document.body.appendChild(overlay);

    const q = (sel) => overlay.querySelector(sel);
    const qa = (sel) => Array.from(overlay.querySelectorAll(sel));

    function showBanner(msg, isError = false) {
        const b = q('[data-cps-ph-banner]');
        if (!b) return;
        b.textContent = msg || '';
        b.hidden = !msg;
        b.classList.toggle('is-error', Boolean(isError));
    }

    function filteredItems() {
        const kw = state.search.trim().toLowerCase();
        return state.items.filter((it) => {
            if (state.tab !== 'all' && it.plugin !== state.tab) return false;
            if (state.onlyCustom && !it.isCustom) return false;
            if (!kw) return true;
            return (`${it.label} ${it.key} ${it.currentText} ${it.pluginLabel}`).toLowerCase().includes(kw);
        });
    }

    function renderTabsAndConn() {
        qa('[data-cps-ph-tab]').forEach((btn) => {
            const active = btn.dataset.cpsPhTab === state.tab;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        const conn = q('[data-cps-ph-conn]');
        if (conn) {
            conn.textContent = `状态栏：${state.availability.statusbar ? '已连接' : '未检测到'} ｜ 小手机：${state.availability.phone ? '已连接' : '未检测到'}`;
        }
    }

    function renderListOnly() {
        const listEl = q('[data-cps-ph-list]');
        const metaEl = q('[data-cps-ph-list-meta]');
        const list = filteredItems();
        if (metaEl) metaEl.textContent = `显示 ${list.length} / 共 ${state.items.length} 条提示词`;
        if (!listEl) return;
        if (!list.length) {
            const msg = (!state.availability.statusbar || !state.availability.phone) && state.tab !== 'comfy'
                ? '当前筛选下无匹配项（未安装/未连接的插件会自动跳过）。'
                : '当前筛选条件下没有匹配的提示词。';
            listEl.innerHTML = `<div class="cps-ph-empty-list">${htmlValue(msg)}</div>`;
            return;
        }
        listEl.innerHTML = list.map((it) => {
            const uid = `${it.plugin}|${it.key}`;
            const sel = state.selectedKey === uid;
            const badges = [
                `<span class="cps-ph-badge cps-ph-badge-plugin">${htmlValue(it.pluginLabel)}</span>`,
                it.structural ? `<span class="cps-ph-badge cps-ph-badge-struct">含结构校验</span>` : '',
                it.isCustom ? `<span class="cps-ph-badge cps-ph-badge-custom">已自定义</span>` : `<span class="cps-ph-badge cps-ph-badge-default">默认</span>`,
            ].filter(Boolean).join('');
            return `<button type="button" class="cps-ph-item${sel ? ' is-selected' : ''}" data-cps-ph-select="${htmlValue(uid)}">
                <span class="cps-ph-item-head">${badges}</span>
                <span class="cps-ph-item-label">${htmlValue(it.label)}</span>
                <span class="cps-ph-item-key">${htmlValue(it.key)}</span>
            </button>`;
        }).join('');
    }

    function renderEditorOnly(force = false) {
        const pane = q('[data-cps-ph-editor-pane]');
        if (!pane) return;
        const item = state.items.find((it) => `${it.plugin}|${it.key}` === state.selectedKey);
        if (!item) {
            pane.innerHTML = `<div class="cps-ph-empty-editor">请从左侧选择一条提示词进行查看、对比或编辑。</div>`;
            return;
        }
        pane.innerHTML = `
            <div class="cps-ph-editor-head">
                <div>
                    <div class="cps-ph-editor-title">${htmlValue(item.label)}</div>
                    <div class="cps-ph-editor-key">${htmlValue(item.pluginLabel)} · ${htmlValue(item.key)}</div>
                </div>
                <span class="cps-ph-badge ${item.isCustom ? 'cps-ph-badge-custom' : 'cps-ph-badge-default'}">${item.isCustom ? '已自定义' : '默认'}</span>
            </div>
            ${item.structural ? `<div class="cps-ph-struct-note">⚠️ 本槽位含解析结构契约，保存前会校验必需 token（缺失将拒绝写入）。</div>` : ''}
            <textarea class="cps-textarea cps-ph-editor" data-cps-ph-editor rows="10" spellcheck="false" aria-label="提示词编辑框">${htmlValue(item.currentText)}</textarea>
            <div class="cps-ph-editor-actions">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-cps-ph-act="save-one">💾 保存此条</button>
                <button type="button" class="cps-btn cps-btn-sm" data-cps-ph-act="reset-one">↩ 恢复此条默认</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-cps-ph-act="toggle-diff">🔍 对比内置默认</button>
            </div>
            <div class="cps-ph-default-box" data-cps-ph-default-box ${state._showDefault ? '' : 'hidden'}>
                <div class="cps-ph-default-title">内置新版默认原文（供对比，点击上方「对比内置默认」显隐）：</div>
                <pre class="cps-ph-default-pre">${htmlValue(item.defaultText)}</pre>
            </div>
        `;
        if (!force && state._keepDraft && state._draftText !== undefined) {
            const ta = q('[data-cps-ph-editor]');
            if (ta) ta.value = state._draftText;
        }
        state._keepDraft = false;
        state._draftText = undefined;
    }

    function renderResetConfirmBanner() {
        let box = q('[data-cps-ph-reset-banner]');
        if (!box) {
            box = document.createElement('div');
            box.className = 'cps-ph-reset-banner';
            box.setAttribute('data-cps-ph-reset-banner', '1');
            const body = q('.cps-ph-body');
            body?.parentNode?.insertBefore(box, body);
        }
        if (!state.confirmResetAll) {
            box.hidden = true;
            box.innerHTML = '';
            return;
        }
        box.hidden = false;
        box.innerHTML = `
            <span>确定要把 <b>Comfy + 状态栏 + 小手机</b> 的全部提示词恢复为「新版优化内置默认」吗？所有自定义修改将被清除。</span>
            <span class="cps-ph-inline-btns">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-cps-ph-act="confirm-reset-all">确认全部恢复新版默认</button>
                <button type="button" class="cps-btn cps-btn-sm" data-cps-ph-act="cancel-reset-all">取消</button>
            </span>
        `;
    }

    async function refreshData({ preserveEditor = false } = {}) {
        const res = await listAllPrompts();
        state.items = res.items;
        state.availability = res.availability;
        state.counts = res.counts;
        const sum = q('[data-cps-ph-summary]');
        if (sum) {
            sum.textContent = `Comfy ${res.counts.comfy} 项 · 状态栏 ${res.availability.statusbar ? `${res.counts.statusbar} 项` : '未检测到'} · 小手机 ${res.availability.phone ? `${res.counts.phone} 项` : '未检测到'}（已自定义共 ${res.counts.totalCustom} 项）`;
        }
        if (!state.selectedKey && state.items.length) {
            const first = state.items.find((i) => i.plugin === 'comfy') || state.items[0];
            state.selectedKey = `${first.plugin}|${first.key}`;
        }
        renderTabsAndConn();
        renderListOnly();
        if (!preserveEditor) renderEditorOnly();
        refreshPromptHubCardSummaries();
    }

    async function showImportPreviewFromText(text, sourceName = '') {
        const prev = await previewImportPromptsPack(text);
        if (!prev.ok) {
            safeToast(prev.reason || '提示词包解析失败', 'error');
            return { ok: false, reason: prev.reason };
        }
        state.importPreview = prev;
        state.importResult = null;
        renderImportPanel();
        return prev;
    }

    function renderImportPanel() {
        const panel = q('[data-cps-ph-import-panel]');
        if (!panel) return;
        if (!state.importPreview) {
            panel.hidden = true;
            panel.innerHTML = '';
            return;
        }
        panel.hidden = false;
        const prev = state.importPreview;
        const s = prev.summary;
        const rowHtml = (p) => {
            const info = s[p];
            const dis = !info.available ? 'disabled' : '';
            return `<label class="cps-ph-imp-row">
                <input type="checkbox" data-cps-ph-imp-check="${p}" ${info.available ? 'checked' : ''} ${dis} />
                <span class="cps-ph-imp-name">${htmlValue(info.label)}</span>
                <span class="cps-ph-imp-stat" data-cps-ph-imp-stats="${p}">${info.available ? `共 ${info.total} 条 · 变更 <b>${info.changes}</b> 条 · 一致 ${info.same} 条${info.ignored ? ` · 忽略说明/未知 ${info.ignored} 项` : ''}` : '未检测到该插件（导入时自动跳过）'}</span>
            </label>`;
        };
        if (!state.importResult) {
            panel.innerHTML = `
                <div class="cps-ph-imp-card" role="region" aria-label="导入预览确认">
                    <h4>📥 导入预览确认（确认后才会写入三端）</h4>
                    <div class="cps-ph-imp-meta">包名：${htmlValue(prev.title || prev.packId || sourceFileLabel(prev))}<br/>格式：${htmlValue(prev.format || 'st-three-plugin-prompts-pack')} v${htmlValue(String(prev.version ?? 1))}</div>
                    ${rowHtml('comfy')}
                    ${rowHtml('statusbar')}
                    ${rowHtml('phone')}
                    ${prev.hasDatabase ? `<div class="cps-ph-imp-note">ℹ️ 包内附带数据库模板参考说明（database 字段）：仅作信息展示，不会改动当前数据库表结构。</div>` : ''}
                    <div class="cps-ph-imp-note">结构校验未通过的槽位会被单独拒绝并列出原因，不影响包内其他正常槽位导入。</div>
                    <div class="cps-ph-editor-actions">
                        <button type="button" class="cps-btn cps-btn-primary" data-cps-ph-act="confirm-import">✅ 确认按勾选导入</button>
                        <button type="button" class="cps-btn" data-cps-ph-act="cancel-import">取消导入</button>
                    </div>
                </div>
            `;
        } else {
            const r = state.importResult;
            const errList = (r.errors || []).slice(0, 12).map((e) => `<li>${htmlValue(PROMPT_PLUGIN_LABELS[e.plugin] || e.plugin)} / ${htmlValue(e.key)}：${htmlValue(e.reason)}</li>`).join('');
            const skipped = (r.skippedPlugins || []).map((x) => `${PROMPT_PLUGIN_LABELS[x.plugin] || x.plugin}（${x.reason}）`).join('、');
            panel.innerHTML = `
                <div class="cps-ph-imp-card" role="region" aria-label="导入结果汇报">
                    <h4>${r.errors.length ? '⚠️ 导入完成（部分槽位未通过校验）' : '✅ 提示词包导入完成'}</h4>
                    <div class="cps-ph-imp-meta">
                        成功写入变更：Comfy <b>${r.applied.comfy}</b> 条、状态栏 <b>${r.applied.statusbar}</b> 条、小手机 <b>${r.applied.phone}</b> 条；原本一致跳过 ${r.unchanged.comfy + r.unchanged.statusbar + r.unchanged.phone} 条，说明/未知忽略 ${(r.ignored || []).length} 项。
                    </div>
                    ${skipped ? `<div class="cps-ph-imp-note">已跳过插件/选项：${htmlValue(skipped)}</div>` : ''}
                    ${errList ? `<div class="cps-ph-imp-errors"><b>结构校验失败明细（${r.errors.length} 条，未写入）：</b><ul>${errList}</ul></div>` : ''}
                    <div class="cps-ph-editor-actions">
                        <button type="button" class="cps-btn cps-btn-primary" data-cps-ph-act="close-import-preview">完成</button>
                    </div>
                </div>
            `;
        }
    }

    function sourceFileLabel(prev) {
        return prev.title || prev.packId || '提示词备份包';
    }

    async function handleAction(act, target) {
        if (act === 'close') { instance.close(); return; }
        if (act === 'export') {
            const pack = await exportAndDownloadPromptsPack({ download: true });
            showBanner(`已导出全部三端提示词包（Comfy ${Object.keys(pack.plugins.comfy).length} 项、状态栏 ${Object.keys(pack.plugins.statusbar).length} 项、小手机 ${Object.keys(pack.plugins.phone).length} 项）`);
            safeToast('三端提示词备份 JSON 已导出', 'success');
            return pack;
        }
        if (act === 'import') {
            pickPromptPackJsonFile(async (text) => {
                await showImportPreviewFromText(text);
            });
            return;
        }
        if (act === 'reset-all') {
            state.confirmResetAll = true;
            renderResetConfirmBanner();
            return;
        }
        if (act === 'cancel-reset-all') {
            state.confirmResetAll = false;
            renderResetConfirmBanner();
            return;
        }
        if (act === 'confirm-reset-all') {
            state.confirmResetAll = false;
            renderResetConfirmBanner();
            const r = await resetAllPromptsToNewDefaults();
            state._keepDraft = false;
            await refreshData({ preserveEditor: false });
            showBanner(`已恢复新版默认（Comfy ${r.comfy} 项${r.statusbar ? '、状态栏已重置' : ''}${r.phone ? '、小手机已重置' : ''}）`);
            safeToast('三端提示词已全部恢复为新版优化默认', 'success');
            return r;
        }
        if (act === 'save-one') {
            const item = state.items.find((it) => `${it.plugin}|${it.key}` === state.selectedKey);
            const ta = q('[data-cps-ph-editor]');
            if (!item || !ta) return;
            const text = ta.value;
            const res = await callPluginRegistrySet(item, text);
            try { window.__cpsLastPromptHubOpResult = res; } catch {}
            if (res && res.ok !== false && res !== false) {
                await refreshData({ preserveEditor: false });
                showBanner(`已保存「${item.label}」并持久化生效。`);
                safeToast(`已保存：${item.label}`, 'success');
            } else {
                showBanner(`保存被拒绝：${res?.reason || res?.error || '未知原因'}`, true);
                safeToast(`保存被拒绝：${res?.reason || ''}`, 'error');
            }
            return res;
        }
        if (act === 'reset-one') {
            const item = state.items.find((it) => `${it.plugin}|${it.key}` === state.selectedKey);
            if (!item) return;
            const res = await callPluginRegistryReset(item);
            if (res && res.ok !== false && res !== false) {
                state._keepDraft = false;
                await refreshData({ preserveEditor: false });
                showBanner(`已恢复「${item.label}」为内置新版默认。`);
                safeToast(`已恢复默认：${item.label}`, 'info');
            } else {
                showBanner(`重置失败：${res?.reason || '未知原因'}`, true);
            }
            return res;
        }
        if (act === 'toggle-diff') {
            const ta = q('[data-cps-ph-editor]');
            if (ta) state._draftText = ta.value;
            state._keepDraft = true;
            state._showDefault = !state._showDefault;
            renderEditorOnly();
            return;
        }
        if (act === 'confirm-import') {
            if (!state.importPreview) return;
            const selection = {};
            qa('[data-cps-ph-imp-check]').forEach((cb) => {
                selection[cb.dataset.cpsPhImpCheck] = Boolean(cb.checked);
            });
            const res = await applyImportPromptsPack(state.importPreview.pack, selection);
            state.importResult = res;
            try { window.__cpsLastPromptHubImportResult = res; } catch {}
            state._keepDraft = false;
            await refreshData({ preserveEditor: false });
            renderImportPanel();
            return res;
        }
        if (act === 'cancel-import' || act === 'close-import-preview') {
            state.importPreview = null;
            state.importResult = null;
            renderImportPanel();
            return;
        }
        return undefined;
    }

    const onClick = async (ev) => {
        if (ev.target === overlay) {
            instance.close();
            return;
        }
        const tabBtn = ev.target.closest('[data-cps-ph-tab]');
        if (tabBtn && overlay.contains(tabBtn)) {
            state.tab = tabBtn.dataset.cpsPhTab || 'all';
            renderTabsAndConn();
            renderListOnly();
            // Auto-select first item of new tab if current selection filtered out
            const visible = filteredItems();
            if (visible.length && !visible.some((it) => `${it.plugin}|${it.key}` === state.selectedKey)) {
                state.selectedKey = `${visible[0].plugin}|${visible[0].key}`;
                renderListOnly();
                renderEditorOnly();
            }
            return;
        }
        const selBtn = ev.target.closest('[data-cps-ph-select]');
        if (selBtn && overlay.contains(selBtn)) {
            state.selectedKey = selBtn.dataset.cpsPhSelect || null;
            state._keepDraft = false;
            renderListOnly();
            renderEditorOnly(true);
            return;
        }
        const actBtn = ev.target.closest('[data-cps-ph-act]');
        if (actBtn && overlay.contains(actBtn)) {
            ev.preventDefault();
            await handleAction(actBtn.dataset.cpsPhAct, actBtn);
        }
    };

    const onInput = (ev) => {
        if (ev.target.matches('[data-cps-ph-search]')) {
            state.search = ev.target.value || '';
            renderListOnly();
        } else if (ev.target.matches('[data-cps-ph-editor]')) {
            state._draftText = ev.target.value;
        }
    };

    const onChange = async (ev) => {
        if (ev.target.matches('[data-cps-ph-only-custom]')) {
            state.onlyCustom = Boolean(ev.target.checked);
            renderListOnly();
        }
    };

    const onKeyDown = (ev) => {
        if (ev.key === 'Escape') {
            ev.stopPropagation();
            instance.close();
        }
    };

    overlay.addEventListener('click', onClick);
    overlay.addEventListener('input', onInput);
    overlay.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeyDown, true);

    const instance = {
        overlay,
        state,
        close() {
            try { overlay.removeEventListener('click', onClick); } catch {}
            try { overlay.removeEventListener('input', onInput); } catch {}
            try { overlay.removeEventListener('change', onChange); } catch {}
            try { document.removeEventListener('keydown', onKeyDown, true); } catch {}
            try { overlay.remove(); } catch {}
            try { document.querySelectorAll('[data-cps-ph-dynamic-file]').forEach((el) => el.remove()); } catch {}
            if (activeHubInstance === instance) activeHubInstance = null;
            if (window.__cpsActivePromptHub === instance) {
                try { delete window.__cpsActivePromptHub; } catch {}
            }
            refreshPromptHubCardSummaries();
        },
        refresh: refreshData,
        handleAction,
        showImportPreviewFromText,
    };

    activeHubInstance = instance;
    try { window.__cpsActivePromptHub = instance; } catch {}

    // Bind settings-card / global actions once
    ensureGlobalPromptHubDelegation();

    refreshData().then(() => {
        if (options.importText) showImportPreviewFromText(options.importText);
    }).catch(() => {});

    return instance;
}

function ensureGlobalPromptHubDelegation() {
    if (globalDelegationBound) return;
    globalDelegationBound = true;
    document.addEventListener('click', async (ev) => {
        const cardBtn = ev.target.closest('[data-cps-ph-card-act]');
        if (!cardBtn) return;
        const act = cardBtn.dataset.cpsPhCardAct;
        if (act === 'open') {
            openPromptHubModal(null, {});
        } else if (act === 'export') {
            await exportAndDownloadPromptsPack({ download: true });
            safeToast('已导出全部三端提示词备份 JSON', 'success');
            await refreshPromptHubCardSummaries();
        } else if (act === 'import') {
            pickPromptPackJsonFile(async (text) => {
                openPromptHubModal(null, { importText: text });
            });
        } else if (act === 'reset-all') {
            const ok = await confirmDialog({
                title: '全部恢复新版默认提示词？',
                message: '将把 Comfy、状态栏和小手机的全部提示词恢复为新版内置默认，当前所有自定义覆盖将被清除。建议先「一键导出全部」备份。',
                confirmText: '全部恢复新版默认',
                danger: true,
            });
            if (ok) {
                await resetAllPromptsToNewDefaults();
                await refreshPromptHubCardSummaries();
                safeToast('三端提示词已全部恢复为新版优化默认', 'success');
            }
        }
    });
}

export function promptHubSettingsSectionHtml() {
    ensureGlobalPromptHubDelegation();
    const self = this;
    return self.settingsSection(
        'prompt-hub',
        '三端提示词审查与一键导入/导出',
        '在一个中心内审查、编辑、对比和重置 Comfy 工作台、色色灵感状态栏与小手机的全部提示词，支持一键整包备份与导入回滚。',
        `<div class="cps-ph-settings-card" data-cps-ph-card="1">
            <div class="cps-ph-card-summary-line" data-cps-ph-summary>Comfy 5 项 · 状态栏 11 项 · 小手机 49 项（读取实时状态中…）</div>
            <div class="cps-btn-row cps-btn-row-wrap" style="margin-top:10px;">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-cps-ph-card-act="open">🔍 打开三端提示词审查中心</button>
                <button type="button" class="cps-btn cps-btn-sm" data-cps-ph-card-act="export">📤 一键导出全部三端提示词 (JSON)</button>
                <button type="button" class="cps-btn cps-btn-sm" data-cps-ph-card-act="import">📥 一键导入提示词包 (JSON)</button>
                <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-cps-ph-card-act="reset-all">♻️ 全部恢复新版默认</button>
            </div>
            <p class="cps-note" style="margin-top:8px;">提示：导入与导出格式为 <code>st-three-plugin-prompts-pack</code> v1，可直接导入旧版备份包无损回滚；结构校验失败的单条不会破坏整包其他内容。</p>
        </div>`,
    );
}

export const promptHubModalMethods = {
    promptHubSettingsSectionHtml() {
        return promptHubSettingsSectionHtml.call(this);
    },
    openPromptHubCenter(options = {}) {
        ensureGlobalPromptHubDelegation();
        return openPromptHubModal(this, options);
    },
    closePromptHubCenter() {
        activeHubInstance?.close();
    },
    promptHubExportPack(opts) {
        return exportPromptsPack(opts);
    },
    promptHubPreviewImport(input, opts) {
        return previewImportPromptsPack(input, opts);
    },
    promptHubApplyImport(input, selection, opts) {
        return applyImportPromptsPack(input, selection, opts);
    },
    promptHubResetAllToDefaults(opts) {
        return resetAllPromptsToNewDefaults(opts);
    },
    refreshPromptHubCardSummaries() {
        return refreshPromptHubCardSummaries();
    },
};

// Cold-start safety: bind delegated settings-card actions as soon as the module
// is evaluated in a browser, so card buttons work before the modal is ever opened.
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    try {
        ensureGlobalPromptHubDelegation();
    } catch {}
}
