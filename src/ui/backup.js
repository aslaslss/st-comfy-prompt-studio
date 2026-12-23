/**
 * Full backup & per-module JSON export/import mixin for PromptStudioApp (v1.8.0).
 */
import {
    getSettings,
    replaceSettings,
    getDraftText,
    getCustomKeywords,
    saveCustomKeywords,
    deepClone,
    makeId,
} from '../profileManager.js';
import {
    buildDatabaseBackup,
    restoreDatabaseBackup,
    buildModuleExportPayload,
    validateModuleExportPayload,
    buildWardrobeBundlePayload,
    validateWardrobeBundlePayload,
    mergeModuleRecordsByName,
    restoreBlobFields,
    CHARACTER_BLOB_FIELDS,
    OUTFIT_BLOB_FIELDS,
    COMBO_BLOB_FIELDS,
    normalizePosePreset,
    normalizeScenePreset,
    normalizeOutfitCombo,
    normalizeFullCombo,
    getCategories,
    getTags,
    getPromptPresets,
    getCharacters,
    saveCharacters,
    getOutfits,
    saveOutfits,
    getOutfitCombos,
    saveOutfitCombo,
    getPosePresets,
    savePosePreset,
    getScenePresets,
    saveScenePreset,
    getFullCombos,
    saveFullCombo,
    clearHistory,
} from '../db.js';
import {
    POSE_CATEGORY_DEFS,
    SCENE_CATEGORY_DEFS,
    inferPoseCategory,
    inferSceneCategory,
} from '../extractPrompts.js';
import { normalizeCharacter, normalizeOutfit } from '../wardrobe.js';
import { parsePrompt } from '../promptParser.js';
import { toast, confirmDialog, downloadBlob, pickFile, createImageThumbnail } from '../uiKit.js';
import { checkbox } from './helpers.js';

const MODULE_META = Object.freeze({
    characters: { label: '角色预设', filePrefix: 'CPS_characters', hasImages: true },
    outfits: { label: '服装预设（含单品与搭配）', filePrefix: 'CPS_outfits', hasImages: true },
    poses: { label: '表情动作预设', filePrefix: 'CPS_poses', hasImages: true },
    scenes: { label: '场景预设', filePrefix: 'CPS_scenes', hasImages: true },
    fullCombos: { label: '完整搭配预设', filePrefix: 'CPS_full_combos', hasImages: true },
    atKeywords: { label: '@自定义快捷词库', filePrefix: 'CPS_at_keywords', hasImages: false },
});

const WARDROBE_BUNDLE_META = Object.freeze([
    { key: 'characters', label: '角色预设', unit: '条' },
    { key: 'outfits', label: '服装单品', unit: '件' },
    { key: 'outfitCombos', label: '服装搭配', unit: '套' },
    { key: 'posePresets', label: '表情动作', unit: '条' },
    { key: 'scenePresets', label: '场景预设', unit: '条' },
    { key: 'fullCombos', label: '完整搭配', unit: '套' },
]);

function sanitizeSettingsApiKeys(settingsCopy) {
    if (!settingsCopy || typeof settingsCopy !== 'object') return settingsCopy;
    if (settingsCopy.translation && typeof settingsCopy.translation === 'object') {
        settingsCopy.translation.apiKey = '';
    }
    if (Array.isArray(settingsCopy.apiProfiles)) {
        settingsCopy.apiProfiles = settingsCopy.apiProfiles.map((p) => (p && typeof p === 'object' ? { ...p, apiKey: '' } : p));
    }
    if (Array.isArray(settingsCopy.aiProfiles)) {
        settingsCopy.aiProfiles = settingsCopy.aiProfiles.map((p) => (p && typeof p === 'object' ? { ...p, apiKey: '' } : p));
    }
    return settingsCopy;
}

async function ensureThumbBlob(record, mainField, thumbField) {
    if (!record || !record[mainField] || record[thumbField]) return record;
    try {
        const thumb = await createImageThumbnail(record[mainField]);
        if (thumb) record[thumbField] = thumb;
    } catch {
        // ignore thumbnail errors in headless/non-canvas environments
    }
    return record;
}

export const backupMethods = {
    openExportDialog() {
        let includeHistory = this.exportIncludeHistory;
        let includeImages = this.exportIncludeImages;
        let includePresetImages = true;
        let includeApiKeys = false;
        const modal = this.openAppDialog({
            title: '导出全量数据',
            subtitle: '包含扩展设置、分功能 AI 路由、配置档案、工作流、固定提示词、标签库、@词库、角色、服装、表情动作、场景与完整搭配预设及可选历史图片。',
            body: `
                <div class="cps-export-options">
                    <label class="cps-check"><input type="checkbox" id="cps-export-dialog-preset-images" ${checkbox(includePresetImages)}><span>携带预设封面图（角色/服装/动作/场景/搭配封面，Base64）</span></label>
                    <label class="cps-check"><input type="checkbox" id="cps-export-dialog-history" ${checkbox(includeHistory)}><span>包含生图历史</span></label>
                    <label class="cps-check"><input type="checkbox" id="cps-export-dialog-images" ${checkbox(includeImages)}><span>包含历史图片（Base64，体积可能很大）</span></label>
                    <label class="cps-check"><input type="checkbox" id="cps-export-dialog-apikeys" ${checkbox(includeApiKeys)}><span>导出敏感 API Key（默认不勾选，分享给他人前建议保持关闭）</span></label>
                    <p class="cps-note">未勾选「导出敏感 API Key」时，所有副 API 与多预设中的 Key 将自动清空脱敏。</p>
                </div>`,
        });
        const presetImgInput = modal.body.querySelector('#cps-export-dialog-preset-images');
        const historyInput = modal.body.querySelector('#cps-export-dialog-history');
        const imagesInput = modal.body.querySelector('#cps-export-dialog-images');
        const apiKeyInput = modal.body.querySelector('#cps-export-dialog-apikeys');
        presetImgInput.addEventListener('change', () => { includePresetImages = presetImgInput.checked; });
        historyInput.addEventListener('change', () => {
            includeHistory = historyInput.checked;
            imagesInput.disabled = !includeHistory;
        });
        imagesInput.addEventListener('change', () => { includeImages = imagesInput.checked; });
        apiKeyInput.addEventListener('change', () => { includeApiKeys = apiKeyInput.checked; });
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
                    includePresetImages,
                });
                const settingsOut = deepClone(getSettings());
                if (!includeApiKeys) sanitizeSettingsApiKeys(settingsOut);
                const payload = {
                    schemaVersion: 2,
                    type: 'st-comfy-prompt-studio-full-backup',
                    exportedAt: new Date().toISOString(),
                    meta: {
                        includeHistory,
                        includeHistoryImages: includeHistory && includeImages,
                        includePresetImages,
                        includeApiKeys,
                    },
                    settings: settingsOut,
                    database: dbBackup.data,
                };
                const text = JSON.stringify(payload, null, 2);
                downloadBlob(
                    `ComfyPromptStudio_backup_${new Date().toISOString().slice(0, 10)}.json`,
                    new Blob([text], { type: 'application/json;charset=utf-8' }),
                );
                modal.close();
                toast(`已导出全量备份（${(text.length / 1024 / 1024).toFixed(2)} MB${includeApiKeys ? ' · 含 API Key' : ' · API Key 已脱敏'}）。`, 'success');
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
        const confirmed = await new Promise((resolve) => {
            let settled = false;
            const finish = (val) => {
                if (settled) return;
                settled = true;
                resolve(val);
            };
            const modal = this.openAppDialog({
                title: '恢复全量备份',
                subtitle: '导入会覆盖当前扩展设置、配置档案、工作流、固定词、编辑区预设、全部角色/衣柜/动作/场景/搭配预设与历史。当前数据不会自动备份，建议先导出一次。',
                onClose: () => finish(null),
                body: `
                    <div class="cps-export-options">
                        <label class="cps-check"><input type="checkbox" id="cps-import-preserve-tags"><span>保留当前已安装的词库包与标签（不清空现有词库）</span></label>
                        <p class="cps-note">勾选后不会清空当前分类与标签，仅把备份中缺失的标签增量补入；扩展设置与其他预设仍按备份恢复。</p>
                    </div>`,
            });
            const cb = modal.body.querySelector('#cps-import-preserve-tags');
            const footer = document.createElement('div');
            footer.className = 'cps-form-actions';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'cps-btn cps-btn-ghost';
            cancel.textContent = '取消';
            cancel.addEventListener('click', () => modal.close());
            const run = document.createElement('button');
            run.type = 'button';
            run.className = 'cps-btn cps-btn-danger';
            run.textContent = '覆盖并恢复';
            run.addEventListener('click', () => {
                finish({ preserveTags: Boolean(cb?.checked) });
                modal.close();
            });
            footer.append(cancel, run);
            modal.footer.appendChild(footer);
            modal.footer.hidden = false;
        });
        if (!confirmed) return;
        this.setBusy(true, '恢复全量备份');
        try {
            replaceSettings(data.settings);
            this.settings = getSettings();
            const includeHistory = data.meta?.includeHistory !== false;
            await restoreDatabaseBackup({ data: data.database }, { includeHistory, preserveTags: confirmed.preserveTags === true });
            const [categories, tags, presets, characters, outfits, outfitCombos, posePresets, scenePresets, fullCombos] = await Promise.all([
                getCategories(),
                getTags(),
                getPromptPresets(),
                getCharacters(),
                getOutfits(),
                getOutfitCombos(),
                getPosePresets(),
                getScenePresets(),
                getFullCombos(),
            ]);
            this.categories = categories;
            this.tags = tags;
            this.presets = presets;
            this.characters = characters;
            this.outfits = outfits;
            this.outfitCombos = outfitCombos;
            this.posePresets = posePresets;
            this.scenePresets = scenePresets;
            this.fullCombos = fullCombos;
            this.invalidateAtIndex?.();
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
                hint: '如果导入的备份来自其他浏览器或已脱敏，副 API Key 与 ComfyUI 地址可能需要重新确认。',
            });
        } catch (error) {
            this.reportError(error, '恢复全量备份失败');
        } finally {
            this.setBusy(false, '恢复全量备份');
        }
    },

    /* ---- Modular per-preset JSON export / import (v1.8.0) ---- */

    openModuleExportDialog(moduleKey) {
        const meta = MODULE_META[moduleKey];
        if (!meta) return;
        let includeImages = false;
        const modal = this.openAppDialog({
            title: `导出 ${meta.label} JSON`,
            subtitle: '仅导出当前模块数据，带有模块类型标识，支持跨设备分享与同名合并导入。',
            body: `
                <div class="cps-export-options">
                    ${meta.hasImages
                        ? `<label class="cps-check"><input type="checkbox" id="cps-mod-exp-img"><span>携带封面图（转为 Base64，体积较大）</span></label>`
                        : '<p class="cps-meta">纯文本配置，体积极小，适合快速分享。</p>'}
                </div>`,
        });
        const imgCheck = modal.body.querySelector('#cps-mod-exp-img');
        if (imgCheck) {
            imgCheck.addEventListener('change', () => { includeImages = imgCheck.checked; });
        }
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
            run.disabled = true;
            try {
                let sourceData;
                if (moduleKey === 'characters') sourceData = this.characters || [];
                else if (moduleKey === 'outfits') sourceData = { outfits: this.outfits || [], outfitCombos: this.outfitCombos || [] };
                else if (moduleKey === 'poses') sourceData = this.posePresets || [];
                else if (moduleKey === 'scenes') sourceData = this.scenePresets || [];
                else if (moduleKey === 'fullCombos') sourceData = this.fullCombos || [];
                else if (moduleKey === 'atKeywords') sourceData = getCustomKeywords();

                const payload = await buildModuleExportPayload(moduleKey, sourceData, { includeImages });
                const count = moduleKey === 'outfits'
                    ? (payload.outfits.length + payload.outfitCombos.length)
                    : payload.items.length;
                if (!count) {
                    toast(`${meta.label}当前为空，没有可导出的数据。`, 'info');
                    modal.close();
                    return;
                }
                const text = JSON.stringify(payload, null, 2);
                const kb = (text.length / 1024).toFixed(1);
                downloadBlob(
                    `${meta.filePrefix}_${new Date().toISOString().slice(0, 10)}.json`,
                    new Blob([text], { type: 'application/json;charset=utf-8' }),
                );
                modal.close();
                toast(`已导出 ${meta.label}（共 ${count} 条 · ${kb} KB${includeImages ? ' · 含封面图' : ''}）。`, 'success');
            } catch (error) {
                this.reportError(error, `导出 ${meta.label} 失败`);
            } finally {
                run.disabled = false;
            }
        });
        footer.append(cancel, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async openModuleImportDialog(moduleKey) {
        const meta = MODULE_META[moduleKey];
        if (!meta) return;
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        let parsed;
        try {
            parsed = JSON.parse(await file.text());
        } catch (error) {
            this.reportError(new Error(`JSON 解析失败：${error.message}`), `导入 ${meta.label} 失败`);
            return;
        }
        let validated;
        try {
            validated = validateModuleExportPayload(moduleKey, parsed);
        } catch (error) {
            toast(error.message || '模块 JSON 校验失败。', 'error');
            return;
        }
        const incomingCount = moduleKey === 'outfits'
            ? (validated.outfits.length + validated.outfitCombos.length)
            : validated.items.length;
        if (!incomingCount) {
            toast('导入文件中没有有效条目。', 'info');
            return;
        }

        let strategy = 'skip';
        const isCatModule = moduleKey === 'poses' || moduleKey === 'scenes';
        const catDefs = moduleKey === 'poses' ? POSE_CATEGORY_DEFS : (moduleKey === 'scenes' ? SCENE_CATEGORY_DEFS : []);
        let catStrategy = 'keep';
        const evenSelectedCats = new Set(moduleKey === 'poses' ? ['expression', 'daily', 'intimate', 'duo'] : ['indoor', 'outdoor', 'lighting', 'camera', 'fantasy']);
        let singleCat = catDefs[0]?.id || 'daily';
        const catSectionHtml = isCatModule
            ? `<div class="cps-import-cat-box" id="cps-imp-cat-box">
                    <div class="cps-import-cat-title"><b>分类分配策略</b></div>
                    <div class="cps-export-options">
                        <label class="cps-check"><input type="radio" name="cps-mod-imp-cat-mode" value="keep" checked><span>保留原分类（缺失时自动智能识别）</span></label>
                        <label class="cps-check"><input type="radio" name="cps-mod-imp-cat-mode" value="even"><span>平均分配到所选分类（轮询均匀分配）</span></label>
                        <label class="cps-check"><input type="radio" name="cps-mod-imp-cat-mode" value="single"><span>全部归入指定分类</span></label>
                    </div>
                    <div class="cps-import-cat-even" id="cps-imp-cat-even" hidden>
                        ${catDefs.map((c) => `<label class="cps-cat-pill ${c.id === 'nsfw' ? 'is-nsfw' : ''} ${evenSelectedCats.has(c.id) ? 'is-active' : ''}"><input type="checkbox" name="cps-mod-imp-even-cat" value="${c.id}" ${evenSelectedCats.has(c.id) ? 'checked' : ''}><span>${c.label}</span></label>`).join('')}
                    </div>
                    <div class="cps-import-cat-single" id="cps-imp-cat-single" hidden>
                        <select class="cps-input cps-select cps-select-sm" id="cps-imp-cat-single-sel" aria-label="指定目标分类">
                            ${catDefs.map((c) => `<option value="${c.id}" ${c.id === singleCat ? 'selected' : ''}>${c.label}</option>`).join('')}
                        </select>
                    </div>
                </div>`
            : '';
        const modal = this.openAppDialog({
            title: `导入 ${meta.label} JSON`,
            subtitle: `已识别 ${incomingCount} 条记录${parsed.includeImages ? '（含封面图）' : '（纯文本）'}，请选择导入策略：`,
            body: `
                <div class="cps-export-options">
                    <label class="cps-check"><input type="radio" name="cps-mod-imp-strategy" value="skip" checked><span>跳过同名重复（默认 · 保护已有数据）</span></label>
                    <label class="cps-check"><input type="radio" name="cps-mod-imp-strategy" value="overwrite"><span>同名覆盖更新（以导入文件替换同名条目）</span></label>
                </div>
                ${catSectionHtml}`,
        });
        modal.body.addEventListener('change', (e) => {
            if (e.target?.name === 'cps-mod-imp-strategy') strategy = e.target.value;
            if (e.target?.name === 'cps-mod-imp-cat-mode') {
                catStrategy = e.target.value;
                const evenBox = modal.body.querySelector('#cps-imp-cat-even');
                const singleBox = modal.body.querySelector('#cps-imp-cat-single');
                if (evenBox) evenBox.hidden = catStrategy !== 'even';
                if (singleBox) singleBox.hidden = catStrategy !== 'single';
            }
            if (e.target?.name === 'cps-mod-imp-even-cat') {
                const val = e.target.value;
                if (e.target.checked) evenSelectedCats.add(val);
                else if (evenSelectedCats.size > 1) evenSelectedCats.delete(val);
                else e.target.checked = true;
                e.target.closest('.cps-cat-pill')?.classList.toggle('is-active', e.target.checked);
            }
            if (e.target?.id === 'cps-imp-cat-single-sel') singleCat = e.target.value;
        });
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
        run.innerHTML = '<i class="fa-solid fa-file-import"></i>开始导入';
        run.addEventListener('click', async () => {
            run.disabled = true;
            try {
                let added = 0;
                let overwritten = 0;
                let skipped = 0;

                if (moduleKey === 'characters') {
                    const restored = [];
                    for (const raw of validated.items) {
                        const rec = normalizeCharacter(await restoreBlobFields(raw, CHARACTER_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.characters || [], restored, { strategy, keyField: 'name', normalize: normalizeCharacter });
                    if (res.toSave.length) await saveCharacters(res.toSave);
                    ({ added, overwritten, skipped } = res);
                    this.characters = await getCharacters();
                } else if (moduleKey === 'outfits') {
                    const restoredOutfits = [];
                    for (const raw of validated.outfits) {
                        const rec = normalizeOutfit(await restoreBlobFields(raw, OUTFIT_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'previewBlob', 'previewThumbBlob');
                        restoredOutfits.push(rec);
                    }
                    const r1 = mergeModuleRecordsByName(this.outfits || [], restoredOutfits, { strategy, keyField: 'name', normalize: normalizeOutfit });
                    if (r1.toSave.length) await saveOutfits(r1.toSave);

                    const restoredCombos = [];
                    for (const raw of validated.outfitCombos) {
                        const rec = normalizeOutfitCombo(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restoredCombos.push(rec);
                    }
                    const r2 = mergeModuleRecordsByName(this.outfitCombos || [], restoredCombos, { strategy, keyField: 'name', normalize: normalizeOutfitCombo });
                    for (const rec of r2.toSave) await saveOutfitCombo(rec);

                    added = r1.added + r2.added;
                    overwritten = r1.overwritten + r2.overwritten;
                    skipped = r1.skipped + r2.skipped;
                    this.outfits = await getOutfits();
                    this.outfitCombos = await getOutfitCombos();
                } else if (moduleKey === 'poses') {
                    const restored = [];
                    const evenList = Array.from(evenSelectedCats);
                    for (let idx = 0; idx < validated.items.length; idx += 1) {
                        const raw = validated.items[idx];
                        const rec = normalizePosePreset(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        if (catStrategy === 'single') rec.category = singleCat;
                        else if (catStrategy === 'even' && evenList.length) rec.category = evenList[idx % evenList.length];
                        else if (!raw?.category) rec.category = inferPoseCategory(rec);
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.posePresets || [], restored, { strategy, keyField: 'name', normalize: normalizePosePreset });
                    for (const rec of res.toSave) await savePosePreset(rec);
                    ({ added, overwritten, skipped } = res);
                    this.posePresets = await getPosePresets();
                } else if (moduleKey === 'scenes') {
                    const restored = [];
                    const evenList = Array.from(evenSelectedCats);
                    for (let idx = 0; idx < validated.items.length; idx += 1) {
                        const raw = validated.items[idx];
                        const rec = normalizeScenePreset(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        if (catStrategy === 'single') rec.category = singleCat;
                        else if (catStrategy === 'even' && evenList.length) rec.category = evenList[idx % evenList.length];
                        else if (!raw?.category) rec.category = inferSceneCategory(rec);
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.scenePresets || [], restored, { strategy, keyField: 'name', normalize: normalizeScenePreset });
                    for (const rec of res.toSave) await saveScenePreset(rec);
                    ({ added, overwritten, skipped } = res);
                    this.scenePresets = await getScenePresets();
                } else if (moduleKey === 'fullCombos') {
                    const restored = [];
                    for (const raw of validated.items) {
                        const rec = normalizeFullCombo(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.fullCombos || [], restored, { strategy, keyField: 'name', normalize: normalizeFullCombo });
                    for (const rec of res.toSave) await saveFullCombo(rec);
                    ({ added, overwritten, skipped } = res);
                    this.fullCombos = await getFullCombos();
                } else if (moduleKey === 'atKeywords') {
                    const existing = getCustomKeywords();
                    const res = mergeModuleRecordsByName(existing, validated.items, {
                        strategy,
                        keyField: 'alias',
                        normalize: (item) => ({
                            id: String(item.id || makeId('kw')),
                            alias: String(item.alias || '').replace(/^@+/, '').trim(),
                            category: String(item.category || '其他').trim() || '其他',
                            replacement: String(item.replacement || '').trim(),
                            note: String(item.note || '').trim(),
                        }),
                    });
                    const byKey = new Map(existing.map((k) => [String(k.alias || '').toLowerCase(), k]));
                    for (const rec of res.toSave) byKey.set(String(rec.alias || '').toLowerCase(), rec);
                    saveCustomKeywords([...byKey.values()]);
                    ({ added, overwritten, skipped } = res);
                }

                this.invalidateAtIndex?.();
                modal.close();
                this.renderWardrobe?.();
                this.renderSidebar?.();
                this.renderAtHitBar?.();
                toast(`导入完成：新增 ${added} 条、覆盖 ${overwritten} 条、跳过重复 ${skipped} 条。`, 'success');
            } catch (error) {
                this.reportError(error, `导入 ${meta.label} 失败`);
            } finally {
                run.disabled = false;
            }
        });
        footer.append(cancel, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    /* ---- All-in-one wardrobe preset bundle export / import ---- */

    openWardrobeAllExportDialog() {
        const source = {
            characters: this.characters || [],
            outfits: this.outfits || [],
            outfitCombos: this.outfitCombos || [],
            posePresets: this.posePresets || [],
            scenePresets: this.scenePresets || [],
            fullCombos: this.fullCombos || [],
        };
        const counts = Object.fromEntries(WARDROBE_BUNDLE_META.map((m) => [m.key, source[m.key].length]));
        const totalAll = Object.values(counts).reduce((sum, n) => sum + n, 0);
        if (!totalAll) {
            toast('当前没有任何可导出的预设数据。', 'info');
            return;
        }
        const selected = new Set(WARDROBE_BUNDLE_META.map((m) => m.key));
        let includeImages = false;
        const modal = this.openAppDialog({
            title: '一键导出全部预设 JSON',
            subtitle: '一次覆盖全部 6 类预设：角色预设 + 服装单品 + 服装搭配 + 表情动作 + 场景预设 + 完整搭配（默认全选）。',
            body: `
                <div class="cps-export-options">
                    <div class="cps-wardrobe-bundle-grid">
                        ${WARDROBE_BUNDLE_META.map((m) => `<label class="cps-check"><input type="checkbox" data-bundle-module="${m.key}" ${checkbox(selected.has(m.key))}><span>${m.label} (${counts[m.key]})</span></label>`).join('')}
                    </div>
                    <label class="cps-check"><input type="checkbox" id="cps-bundle-exp-img"><span>携带封面图（转为 Base64，体积较大）</span></label>
                    <p class="cps-note">导出的 JSON 可通过「导入全部」一键恢复，同时向下兼容旧版单模块 JSON 导入。</p>
                </div>`,
        });
        modal.body.addEventListener('change', (e) => {
            const key = e.target?.dataset?.bundleModule;
            if (key) {
                if (e.target.checked) selected.add(key);
                else selected.delete(key);
            }
            if (e.target?.id === 'cps-bundle-exp-img') includeImages = e.target.checked;
        });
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
        run.innerHTML = '<i class="fa-solid fa-file-export"></i>一键导出 JSON';
        run.addEventListener('click', async () => {
            const modules = WARDROBE_BUNDLE_META.map((m) => m.key).filter((key) => selected.has(key));
            if (!modules.length) {
                toast('请至少勾选一类要导出的预设。', 'info');
                return;
            }
            run.disabled = true;
            try {
                const payload = await buildWardrobeBundlePayload(source, { includeImages, modules });
                const total = modules.reduce((sum, key) => sum + (payload.counts[key] || 0), 0);
                if (!total) {
                    toast('所选分类当前没有数据可导出。', 'info');
                    modal.close();
                    return;
                }
                const text = JSON.stringify(payload, null, 2);
                const kb = (text.length / 1024).toFixed(1);
                downloadBlob(
                    `ComfyPromptStudio_presets_all_${new Date().toISOString().slice(0, 10)}.json`,
                    new Blob([text], { type: 'application/json;charset=utf-8' }),
                );
                modal.close();
                const summary = WARDROBE_BUNDLE_META
                    .filter((m) => modules.includes(m.key))
                    .map((m) => `${m.label} ${payload.counts[m.key] || 0}`)
                    .join('、');
                toast(`已一键导出全部预设（共 ${total} 条 · ${kb} KB${includeImages ? ' · 含封面图' : ''}）：${summary}。`, 'success');
            } catch (error) {
                this.reportError(error, '一键导出全部预设失败');
            } finally {
                run.disabled = false;
            }
        });
        footer.append(cancel, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async openWardrobeAllImportDialog() {
        const file = await pickFile({ accept: '.json,application/json' });
        if (!file) return;
        let parsed;
        try {
            parsed = JSON.parse(await file.text());
        } catch (error) {
            this.reportError(new Error(`JSON 解析失败：${error.message}`), '一键导入全部预设失败');
            return;
        }
        let validated;
        try {
            validated = validateWardrobeBundlePayload(parsed);
        } catch (error) {
            toast(error.message || '预设 JSON 校验失败。', 'error');
            return;
        }
        const totalIncoming = Object.values(validated.counts).reduce((sum, n) => sum + n, 0);
        if (!totalIncoming) {
            toast('导入文件中没有有效条目。', 'info');
            return;
        }
        let strategy = 'skip';
        const legacyNote = validated.isLegacySingleModule
            ? `<p class="cps-note">检测到旧版单模块 JSON（${MODULE_META[validated.moduleKey]?.label || validated.moduleKey}），已自动兼容合并到对应分类。</p>`
            : '';
        const modal = this.openAppDialog({
            title: '一键导入全部预设',
            subtitle: `已识别 ${totalIncoming} 条记录${validated.includeImages ? '（含封面图）' : '（纯文本）'}，同时兼容新版一键全量包与旧版单模块 JSON。`,
            body: `
                <div class="cps-export-options">
                    <div class="cps-wardrobe-bundle-grid">
                        ${WARDROBE_BUNDLE_META.map((m) => `<span class="cps-wardrobe-bundle-count ${validated.counts[m.key] ? 'has-data' : ''}">${m.label} (${validated.counts[m.key]})</span>`).join('')}
                    </div>
                    <label class="cps-check"><input type="radio" name="cps-bundle-imp-strategy" value="skip" checked><span>跳过同名重复（默认 · 保护已有数据）</span></label>
                    <label class="cps-check"><input type="radio" name="cps-bundle-imp-strategy" value="overwrite"><span>同名覆盖更新（以导入文件替换同名条目）</span></label>
                    ${legacyNote}
                </div>`,
        });
        modal.body.addEventListener('change', (e) => {
            if (e.target?.name === 'cps-bundle-imp-strategy') strategy = e.target.value;
        });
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
        run.innerHTML = '<i class="fa-solid fa-file-import"></i>开始导入';
        run.addEventListener('click', async () => {
            run.disabled = true;
            try {
                const totals = { added: 0, overwritten: 0, skipped: 0 };
                const tally = (res) => {
                    totals.added += res.added || 0;
                    totals.overwritten += res.overwritten || 0;
                    totals.skipped += res.skipped || 0;
                };
                const data = validated.data;
                if (data.characters.length) {
                    const restored = [];
                    for (const raw of data.characters) {
                        const rec = normalizeCharacter(await restoreBlobFields(raw, CHARACTER_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.characters || [], restored, { strategy, keyField: 'name', normalize: normalizeCharacter });
                    if (res.toSave.length) await saveCharacters(res.toSave);
                    tally(res);
                    this.characters = await getCharacters();
                }
                if (data.outfits.length) {
                    const restored = [];
                    for (const raw of data.outfits) {
                        const rec = normalizeOutfit(await restoreBlobFields(raw, OUTFIT_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'previewBlob', 'previewThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.outfits || [], restored, { strategy, keyField: 'name', normalize: normalizeOutfit });
                    if (res.toSave.length) await saveOutfits(res.toSave);
                    tally(res);
                    this.outfits = await getOutfits();
                }
                if (data.outfitCombos.length) {
                    const restored = [];
                    for (const raw of data.outfitCombos) {
                        const rec = normalizeOutfitCombo(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.outfitCombos || [], restored, { strategy, keyField: 'name', normalize: normalizeOutfitCombo });
                    for (const rec of res.toSave) await saveOutfitCombo(rec);
                    tally(res);
                    this.outfitCombos = await getOutfitCombos();
                }
                if (data.posePresets.length) {
                    const restored = [];
                    for (const raw of data.posePresets) {
                        const rec = normalizePosePreset(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.posePresets || [], restored, { strategy, keyField: 'name', normalize: normalizePosePreset });
                    for (const rec of res.toSave) await savePosePreset(rec);
                    tally(res);
                    this.posePresets = await getPosePresets();
                }
                if (data.scenePresets.length) {
                    const restored = [];
                    for (const raw of data.scenePresets) {
                        const rec = normalizeScenePreset(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.scenePresets || [], restored, { strategy, keyField: 'name', normalize: normalizeScenePreset });
                    for (const rec of res.toSave) await saveScenePreset(rec);
                    tally(res);
                    this.scenePresets = await getScenePresets();
                }
                if (data.fullCombos.length) {
                    const restored = [];
                    for (const raw of data.fullCombos) {
                        const rec = normalizeFullCombo(await restoreBlobFields(raw, COMBO_BLOB_FIELDS));
                        await ensureThumbBlob(rec, 'coverBlob', 'coverThumbBlob');
                        restored.push(rec);
                    }
                    const res = mergeModuleRecordsByName(this.fullCombos || [], restored, { strategy, keyField: 'name', normalize: normalizeFullCombo });
                    for (const rec of res.toSave) await saveFullCombo(rec);
                    tally(res);
                    this.fullCombos = await getFullCombos();
                }
                this.invalidateAtIndex?.();
                modal.close();
                this.renderWardrobe?.();
                this.renderSidebar?.();
                this.renderAtHitBar?.();
                toast(`导入完成：新增 ${totals.added} 条、覆盖 ${totals.overwritten} 条、跳过重复 ${totals.skipped} 条。`, 'success');
            } catch (error) {
                this.reportError(error, '一键导入全部预设失败');
            } finally {
                run.disabled = false;
            }
        });
        footer.append(cancel, run);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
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
            this.historyRecords = [];
            this.updateStorageCountsUI();
            this.renderWardrobe();
            toast('生图历史已清空。', 'info');
        } catch (error) {
            this.reportError(error, '清空生图历史失败');
        }
    },
};
