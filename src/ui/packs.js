/**
 * Wordbook packs, category manager, and size-preset dialog mixin for PromptStudioApp.
 *
 * Mixed into PromptStudioApp.prototype via Object.assign.
 */
import {
    makeId,
    getPackSettings,
    savePackSettings,
    addSizePreset,
} from '../profileManager.js';
import {
    saveCategory,
    deleteCategoryWithTags,
    deleteCategoriesByIds,
    deleteTagsByPack,
} from '../db.js';
import {
    loadLocalManifest,
    fetchRemotePackList,
    fetchPackText,
    mergePackLists,
    describePackError,
    MIRROR_MODES,
    DEFAULT_REMOTE,
    packBasename,
} from '../packManager.js';
import { toast, confirmDialog, promptDialog, formatDateTime, isTouchViewport } from '../uiKit.js';
import { parseImportText } from '../tagImport.js';
import { htmlValue, selectedValue } from './helpers.js';

export const packMethods = {
    packInstalledCount(pack) {
        if (!pack) return 0;
        const id = String(pack.id || '').trim();
        const names = new Set(
            [pack.name, pack.file, packBasename(pack)]
                .map((value) => String(value || '').trim().toLowerCase())
                .filter(Boolean),
        );
        let count = 0;
        for (const tag of this.tags || []) {
            if (id && String(tag?.packId || '').trim() === id) {
                count += 1;
                continue;
            }
            const pn = String(tag?.packName || '').trim().toLowerCase();
            if (pn && names.has(pn)) count += 1;
        }
        return count;
    },

    packMatchedPackIds(pack) {
        if (!pack) return [];
        const targetId = String(pack.id || '').trim();
        const names = new Set(
            [pack.name, pack.file, packBasename(pack)]
                .map((value) => String(value || '').trim().toLowerCase())
                .filter(Boolean),
        );
        const ids = new Set();
        for (const tag of this.tags || []) {
            const pid = String(tag?.packId || '').trim();
            const pn = String(tag?.packName || '').trim().toLowerCase();
            const matches = (pid && pid === targetId) || (pn && names.has(pn));
            if (matches && pid) ids.add(pid);
        }
        if (targetId) ids.add(targetId);
        return [...ids];
    },

    packTagCounts(packs = null) {
        const counts = {};
        for (const tag of this.tags || []) {
            const id = String(tag?.packId || '').trim();
            if (id) counts[id] = (counts[id] || 0) + 1;
        }
        if (Array.isArray(packs)) {
            for (const pack of packs) {
                const n = this.packInstalledCount(pack);
                if (n) counts[pack.id] = n;
            }
        }
        return counts;
    },

    async removeEmptyPackCategories(packId, remainingTags) {
        const used = new Set((remainingTags || []).map((tag) => tag.categoryId));
        const emptyIds = (this.categories || [])
            .filter((category) => category.packId === packId && !used.has(category.id))
            .map((category) => category.id);
        if (emptyIds.length) await deleteCategoriesByIds(emptyIds);
        return emptyIds.length;
    },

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
            const packs = mergedPacks();
            const counts = this.packTagCounts(packs);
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
                if (state.mirror.mirror === 'custom' && !isTouchViewport()) root.querySelector('#cps-pack-custom-prefix')?.focus();
            }
        });
        render();
    },

    async installPackFlow(pack, state, render, root) {
        if (this.packBusy) return;
        const existing = this.packInstalledCount(pack);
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
            const fileType = pack.format || packBasename(pack).split('.').pop() || 'sql';
            // Validate & parse BEFORE removing the old pack: a bad download/parse can never wipe the installed pack.
            const previewParsed = parseImportText(fetched.text, { fileType });
            const validPreviewRows = (previewParsed?.rows || []).filter((item) => {
                const en = String(item?.en || '').trim();
                return Boolean(en) && !/[\u3400-\u9fff]/.test(en);
            });
            if (!validPreviewRows.length) {
                throw new Error('词库文件没有解析出任何有效标签，已保留当前已安装词库。');
            }
            const oldPackIds = this.packMatchedPackIds(pack);
            if (existing) {
                for (const oldId of oldPackIds) {
                    await deleteTagsByPack(oldId);
                }
                const remainingTags = (this.tags || []).filter((tag) => !oldPackIds.includes(String(tag?.packId || '').trim()));
                for (const oldId of oldPackIds) {
                    await this.removeEmptyPackCategories(oldId, remainingTags);
                }
                await this.reloadLibrary({ quiet: true, resetGrid: false });
            }
            const result = await this.importTagsFromText(fetched.text, {
                fileType,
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
    },

    async uninstallPackFlow(pack, render) {
        if (this.packBusy) return;
        const existing = this.packInstalledCount(pack);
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
            const oldPackIds = this.packMatchedPackIds(pack);
            let deleted = 0;
            for (const oldId of oldPackIds) {
                deleted += await deleteTagsByPack(oldId);
            }
            const remaining = (this.tags || []).filter((tag) => !oldPackIds.includes(String(tag?.packId || '').trim()));
            let categoriesRemoved = 0;
            for (const oldId of oldPackIds) {
                categoriesRemoved += await this.removeEmptyPackCategories(oldId, remaining);
            }
            await this.reloadLibrary({ quiet: true });
            toast(`已卸载词库包「${pack.name}」：删除 ${deleted} 条标签${categoriesRemoved ? `、${categoriesRemoved} 个专属分类` : ''}。`, 'success');
        } catch (error) {
            this.reportError(error, '卸载词库包失败');
        } finally {
            this.packBusy = false;
            render();
        }
    },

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
    },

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
    },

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
    },
};
