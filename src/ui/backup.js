/**
 * Full backup export, restore, and history clearing mixin for PromptStudioApp.
 */
import {
    getSettings,
    replaceSettings,
    getDraftText,
    deepClone,
} from '../profileManager.js';
import {
    buildDatabaseBackup,
    restoreDatabaseBackup,
    getCategories,
    getTags,
    getPromptPresets,
    getCharacters,
    getOutfits,
    getOutfitCombos,
    getFullCombos,
    getScenePresets,
    clearHistory,
} from '../db.js';
import { parsePrompt } from '../promptParser.js';
import { toast, confirmDialog, downloadBlob, pickFile } from '../uiKit.js';
import { checkbox } from './helpers.js';

export const backupMethods = {
    openExportDialog() {
        let includeHistory = this.exportIncludeHistory;
        let includeImages = this.exportIncludeImages;
        const modal = this.openAppDialog({
            title: '导出全量数据',
            subtitle: '包含扩展设置、配置档案、工作流、固定提示词、标签库、编辑区预设、角色衣柜、服装搭配、场景与完整搭配预设及可选历史图片。',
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
    },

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
            const [categories, tags, presets, characters, outfits, outfitCombos, fullCombos, scenePresets] = await Promise.all([
                getCategories(),
                getTags(),
                getPromptPresets(),
                getCharacters(),
                getOutfits(),
                getOutfitCombos(),
                getFullCombos(),
                getScenePresets(),
            ]);
            this.categories = categories;
            this.tags = tags;
            this.presets = presets;
            this.characters = characters;
            this.outfits = outfits;
            this.outfitCombos = outfitCombos;
            this.fullCombos = fullCombos;
            this.scenePresets = scenePresets;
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
    },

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
    },
};
