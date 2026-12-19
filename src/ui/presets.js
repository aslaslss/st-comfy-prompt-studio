/**
 * Sidebar prompt presets rendering and CRUD mixin for PromptStudioApp.
 */
import { makeId } from '../profileManager.js';
import { getPromptPresets, savePromptPreset, deletePromptPreset, getFullCombos, saveFullCombo, deleteFullCombo } from '../db.js';
import { parsePrompt } from '../promptParser.js';
import { toast, confirmDialog, promptDialog, formatRelativeTime } from '../uiKit.js';
import { htmlValue } from './helpers.js';

export const presetMethods = {
    renderSidebar() {
        if (!this.root) return;
        const ui = this.uiState();
        const tab = ui.sidebarPresetTab === 'full' ? 'full' : 'text';
        for (const btn of this.root.querySelectorAll('.cps-side-tab')) {
            const active = btn.dataset.tab === tab;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        const heading = this.root.querySelector('.cps-side-heading b');
        if (heading) heading.textContent = tab === 'full' ? '完整搭配预设' : '提示词预设';
        const addBtn = this.root.querySelector('.cps-side-head-actions [data-action="preset-new"]');
        if (addBtn) {
            addBtn.title = tab === 'full' ? '把当前服装槽 + 剧情槽与连接词存为通用完整搭配（不含角色）' : '把当前编辑区保存为新预设';
            addBtn.setAttribute('aria-label', tab === 'full' ? '新建完整搭配' : '新建文本预设');
        }
        const search = String(this.presetSearch || '').trim().toLowerCase();
        const countEl = this.root.querySelector('#cps-preset-count');
        const listEl = this.root.querySelector('#cps-preset-list');
        if (!listEl) return;
        if (tab === 'full') {
            let list = [...(this.fullCombos || [])];
            if (search) {
                list = list.filter((combo) => {
                    const hay = [combo.name, combo.style, combo.outfitSlot?.text, combo.poseSlot?.text, combo.sceneSlot?.text, ...(combo.aliases || [])].join(' ').toLowerCase();
                    return hay.includes(search);
                });
            }
            list.sort((a, b) => {
                if (this.presetSort === 'name') return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
                return (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0);
            });
            if (countEl) countEl.textContent = `${(this.fullCombos || []).length} 个`;
            if (!list.length) {
                listEl.innerHTML = `
                    <div class="cps-side-empty">
                        <i class="fa-solid fa-layer-group"></i>
                        <span>${search ? '没有匹配的完整搭配' : '还没有完整搭配预设'}</span>
                        <small>保存通用「服装 + 动作 + 场景」搭配（不含角色），套用时不改角色槽。</small>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="director-save-full-combo"><i class="fa-solid fa-plus"></i>存为完整搭配</button>
                    </div>`;
                return;
            }
            listEl.innerHTML = list.map((combo) => {
                const o = combo.outfitSlot || {};
                const p = combo.poseSlot || {};
                const sc = combo.sceneSlot || {};
                const preview = [o.text, p.text, sc.text].filter(Boolean).join(' / ');
                return `
                <article class="cps-preset-item cps-full-combo-item" data-full-combo-id="${htmlValue(combo.id)}">
                    <button type="button" class="cps-preset-main" data-action="full-combo-load" data-id="${htmlValue(combo.id)}" title="套用服装 + 动作 + 场景（不改动角色槽）">
                        <b>${htmlValue(combo.name || '未命名完整搭配')}</b>
                        <span class="cps-meta">${htmlValue(String(combo.style || 'moss').toUpperCase())} · 通用搭配（不含角色）</span>
                        <span class="cps-meta cps-full-combo-preview">${htmlValue(preview.slice(0, 72) || '（空）')}</span>
                    </button>
                    <div class="cps-preset-actions">
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="full-combo-rename" data-id="${htmlValue(combo.id)}" title="重命名"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="full-combo-delete" data-id="${htmlValue(combo.id)}" title="删除"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </article>`;
            }).join('');
            return;
        }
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
        if (countEl) countEl.textContent = `${this.presets.length} 个`;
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
    },

    async loadFullCombo(id, options = {}) {
        const combo = (this.fullCombos || []).find((item) => item.id === id);
        if (!combo) return;
        await this.applyFullCombo?.(combo, options);
        this.renderSidebar();
        if (this.isMobileViewport?.() && this.mobileSidebarOpen) {
            this.mobileSidebarOpen = false;
            this.applyShellState?.();
        }
    },

    async renameFullComboFlow(id) {
        const combo = (this.fullCombos || []).find((item) => item.id === id);
        if (!combo) return;
        const name = await promptDialog({ title: '重命名完整搭配', label: '新名称', value: combo.name });
        if (!name) return;
        await saveFullCombo({ ...combo, name, updatedAt: Date.now() });
        this.fullCombos = await getFullCombos();
        this.renderSidebar();
        toast('完整搭配已重命名。', 'success');
    },

    async deleteFullComboFlow(id) {
        const combo = (this.fullCombos || []).find((item) => item.id === id);
        if (!combo) return;
        const confirmed = await confirmDialog({
            title: '删除完整搭配',
            message: `删除「${combo.name}」？不会影响当前编辑区。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deleteFullCombo(id);
        this.presetSelectedSet?.('fullCombo')?.delete(id);
        this.expandedPresetPreviewKeys?.delete?.(`fullCombo:${id}`);
        this.fullCombos = await getFullCombos();
        this.renderSidebar();
        if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
        toast('完整搭配已删除。', 'success');
    },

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
    },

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
    },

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
    },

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
    },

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
    },
};
