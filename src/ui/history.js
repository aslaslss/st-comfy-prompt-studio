/**
 * Generation history gallery, detail modal, classification, and parameter reuse
 * mixin for PromptStudioApp.
 *
 * Mixed into PromptStudioApp.prototype via Object.assign.
 */
import {
    getWorkflows,
    getFixedPresets,
    setUiState,
    saveSettingsSoon,
    makeId,
    deepClone,
} from '../profileManager.js';
import {
    getHistoryPage,
    countRecords,
    STORE_NAMES,
    deleteHistory,
    clearHistory,
    addHistory,
    saveCharacter,
    saveOutfit,
} from '../db.js';
import { resolveImageBlob } from '../diskStorage.js';
import { getPhoneCoreApi, saveImageToPhoneModal } from '../v25Features.js';
import { sendImageToChat, renameDownload } from '../stIntegration.js';
import {
    genderLabel,
    outfitPartLabel,
    normalizeCharacter,
    normalizeOutfit,
} from '../wardrobe.js';
import {
    toast,
    confirmDialog,
    downloadBlob,
    formatDateTime,
    formatDuration,
} from '../uiKit.js';
import { bindUnifiedImageGestures } from '../imageActions.js';
import { htmlValue } from './helpers.js';

export const historyMethods = {
    async openHistory() {
        this.setBusy(true, '读取历史记录');
        const PAGE_SIZE = 48;
        let records = [];
        let totalCount = 0;
        let hasMore = false;
        try {
            const [firstPage, total] = await Promise.all([
                getHistoryPage({ limit: PAGE_SIZE, offset: 0 }),
                countRecords(STORE_NAMES.history).catch(() => 0),
            ]);
            records = firstPage;
            totalCount = Math.max(total, records.length);
            hasMore = records.length < totalCount && firstPage.length >= PAGE_SIZE;
            this.historyCount = totalCount;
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
            subtitle: `${totalCount} 条记录 · 按页游标加载（首屏 ${records.length} 条）`,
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
                    <div class="cps-history-grid" id="cps-history-grid"></div>
                    <div class="cps-history-more-wrap" id="cps-history-more-wrap" style="display:flex;justify-content:center;padding:10px 0 2px;"></div>`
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
                } else if (image?.diskPath) {
                    url = image.diskPath;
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
                    <div class="cps-history-card" data-history-id="${htmlValue(record.id)}" data-cps-img-action="1">
                        <button type="button" class="cps-img-instant-del" data-cps-img-delete="1" data-history-id="${htmlValue(record.id)}" title="极速删图（5秒内可撤销）" aria-label="删除此图"><i class="fa-solid fa-xmark"></i></button>
                        <div class="cps-history-thumb" data-history-thumb="1" title="单击高清看图 · 长按/右键快捷修改">
                            ${url ? `<img src="${htmlValue(url)}" alt="历史图片" loading="lazy">` : '<span><i class="fa-solid fa-image-slash"></i>无图片缓存</span>'}
                        </div>
                        <button type="button" class="cps-history-copy" data-history-open-detail="1" data-cps-img-tap="1">
                            <b>${htmlValue(record.workflowName || '出图')} · seed ${htmlValue(record.seed)}</b>
                            <span class="cps-meta">${htmlValue(formatDateTime(record.createdAt))} · ${htmlValue(formatDuration(record.durationMs))} · ${htmlValue(record.profileName || '')}</span>
                            <span class="cps-history-tags">${tags.join('')}</span>
                            <span class="cps-history-prompt">${htmlValue(String(record.positive || '').slice(0, 100))}</span>
                        </button>
                    </div>`;
            }).join('');
            const moreWrap = modal.body.querySelector('#cps-history-more-wrap');
            if (moreWrap) {
                if (hasMore) {
                    moreWrap.innerHTML = `<button type="button" class="cps-btn cps-btn-ghost" id="cps-history-load-more">加载更多历史（已加载 ${records.length} / ${totalCount}）</button>`;
                    moreWrap.querySelector('#cps-history-load-more')?.addEventListener('click', async (ev) => {
                        const btn = ev.currentTarget;
                        btn.disabled = true;
                        btn.textContent = '加载中...';
                        try {
                            const nextPage = await getHistoryPage({ limit: PAGE_SIZE, offset: records.length });
                            if (nextPage.length) records = records.concat(nextPage);
                            hasMore = records.length < totalCount && nextPage.length >= PAGE_SIZE;
                            renderGrid();
                        } catch (err) {
                            this.reportError(err, '加载更多历史失败');
                        }
                    });
                } else {
                    moreWrap.innerHTML = '';
                }
            }
        };
        const refreshRecords = async () => {
            const [firstPage, total] = await Promise.all([
                getHistoryPage({ limit: Math.max(PAGE_SIZE, records.length), offset: 0 }),
                countRecords(STORE_NAMES.history).catch(() => 0),
            ]);
            records = firstPage;
            totalCount = Math.max(total, records.length);
            hasMore = records.length < totalCount;
            this.historyCount = totalCount;
            this.updateStorageCountsUI();
            await this.reloadWardrobeData().catch(() => {});
            renderGrid();
        };
        if (records.length) {
            renderGrid();
            bindUnifiedImageGestures(grid, {
                selector: '[data-history-id]',
                onTap: (card, event) => {
                    const record = records.find((item) => item.id === card.dataset.historyId);
                    if (!record) return;
                    if (event?.target?.closest?.('[data-history-thumb]')) {
                        const filtered = records.filter((item) => matchesFilter(item, filter));
                        const idx = Math.max(0, filtered.findIndex((item) => item.id === record.id));
                        this.openUnifiedLightbox({
                            items: filtered.map((item) => ({
                                historyId: item.id,
                                record: item,
                                blob: item.images?.[0]?.blob || item.images?.[0]?.thumbBlob,
                                diskPath: item.images?.[0]?.diskPath || '',
                                promptSegments: item.promptSegments || [],
                                caption: `${item.workflowName || '出图'} · seed ${item.seed}`,
                            })),
                            index: idx,
                            onChanged: refreshRecords,
                        });
                        return;
                    }
                    this.openHistoryDetail(record, { onChanged: refreshRecords });
                },
                onLongPress: (card) => {
                    const record = records.find((item) => item.id === card.dataset.historyId);
                    if (!record) return;
                    this.openQuickImageEditDrawer({ historyId: record.id, record, onChanged: refreshRecords });
                },
                onDelete: (card) => {
                    const record = records.find((item) => item.id === card.dataset.historyId);
                    if (!record) return;
                    this.instantDeleteImageFlow({ historyId: record.id, record, onChanged: refreshRecords });
                },
            });
            modal.body.addEventListener('click', (event) => {
                const filterBtn = event.target.closest('[data-history-filter]');
                if (filterBtn) {
                    filter = filterBtn.dataset.historyFilter || 'all';
                    this.historyFilter = filter;
                    setUiState({ historyCharacterFilter: filter });
                    renderGrid();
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
    },

    async ensureHistoryImage(record, index = 0) {
        const image = record?.images?.[index] || record?.images?.[0];
        if (!image) return null;
        if (image.blob instanceof Blob) return image;
        if (image.diskPath) {
            const diskBlob = await resolveImageBlob(image);
            if (diskBlob instanceof Blob) {
                image.blob = diskBlob;
                image.mime = diskBlob.type || image.mime || 'image/png';
                return image;
            }
        }
        if (!image.filename) return null;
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
    },

    async openHistoryDetail(record, options = {}) {
        if (!this.characters?.length && !this.outfits?.length) {
            await this.reloadWardrobeData().catch(() => {});
        }
        let imageUrl = '';
        let createdObjectUrl = false;
        const first = record.images?.[0];
        if (first?.blob) {
            try {
                imageUrl = URL.createObjectURL(first.blob);
                createdObjectUrl = true;
            } catch {
                imageUrl = '';
            }
        } else if (first?.diskPath) {
            imageUrl = first.diskPath;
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
                if (createdObjectUrl && imageUrl) URL.revokeObjectURL(imageUrl);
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
                            ${Number.isInteger(Number(record.seed)) && Number(record.seed) >= 0 ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-seed-fav-btn" data-history-bookmark-seed="${htmlValue(record.seed)}" title="收藏这个种子到种子收藏夹"><i class="fa-solid fa-star"></i>收藏种子</button>` : ''}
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
        const favSeedBtn = modal.body.querySelector('[data-history-bookmark-seed]');
        favSeedBtn?.addEventListener('click', async () => {
            const seedVal = favSeedBtn.dataset.historyBookmarkSeed;
            const sizeText = record.gen?.width && record.gen?.height ? `${record.gen.width}×${record.gen.height}` : '';
            await this.bookmarkSeedFlow?.({ seed: seedVal, profileName: record.profileName || '', size: sizeText });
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
        if (getPhoneCoreApi()) {
            const savePhone = document.createElement('button');
            savePhone.type = 'button';
            savePhone.className = 'cps-btn cps-btn-ghost';
            savePhone.dataset.historyAction = 'save-to-phone';
            savePhone.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i>📱 存进小手机';
            savePhone.addEventListener('click', () => {
                saveImageToPhoneModal(this, {
                    record,
                    blob: first?.blob || null,
                    diskPath: first?.diskPath || '',
                    positive: record.positive || '',
                    characterIds: record.characterIds || [],
                    title: record.workflowName || 'ComfyUI 生图',
                });
            });
            footer.appendChild(savePhone);
        }
        footer.append(send, download, remove, close);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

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
    },
};
