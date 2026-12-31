/**
 * Unified Image Actions & Lightbox / Quick-Edit Drawer (v1.5.0).
 *
 * Provides consistent interactions across EVERY plugin image surface:
 *  - Workbench preview, history gallery, character gallery, chat inline
 *    illustrations, character/outfit detail covers.
 *  - Single click  -> Fullscreen HD lightbox (zoom, prev/next, prompt/seed/params).
 *  - Long-press (~450ms) / right-click -> "快捷修改图片" drawer:
 *      (1) Inline quick prompt edit & regenerate (replace in-place or save new)
 *      (2) Restore full workbenchSnapshot to workbench
 *      (3) Same-seed tweak / new-seed reroll
 *      (4) Direct "👤 设为人物封面" / "👗 设为服装封面"
 *      (Fallback when no workbenchSnapshot: character appearance cover regen
 *       or pure-outfit no-person regen)
 *  - Top-right × -> Instant non-blocking delete + 5s undo toast with full-chain sync.
 */
import {
    getHistoryById,
    addHistory,
    deleteHistory,
    saveCharacter,
    saveOutfit,
} from './db.js';
import { setMainStyleEnabled, syncMainStyleState } from './styleManager.js';
import {
    buildOutfitOnlyPrompt,
    normalizeCharacter,
    normalizeOutfit,
} from './wardrobe.js';
import { getSTContext } from './stIntegration.js';
import { getProfiles, resolveProfileIdForTask } from './profileManager.js';
import { resolveImageBlob, deleteImageFromSillyTavernDisk } from './diskStorage.js';
import { getPhoneCoreApi, saveImageToPhoneModal } from './v25Features.js';
import { toast, openModal, copyText, formatDateTime, createImageThumbnail } from './uiKit.js';
import { htmlValue } from './ui/helpers.js';

const LONG_PRESS_MS = 450;
let activeUnifiedLightboxClose = null;

/**
 * Attaches unified click / long-press / contextmenu handlers via delegation on a container.
 * Elements with `[data-cps-img-action]` participate automatically.
 */
export function bindUnifiedImageGestures(container, handlers = {}) {
    if (!container) return;
    container._cpsImgGestureHandlers = handlers || {};
    if (container._cpsImgGesturesBound) return;
    container._cpsImgGesturesBound = true;

    const getHandlers = () => container._cpsImgGestureHandlers || {};
    const getSelector = () => getHandlers().selector || '[data-cps-img-action]';
    const fireTap = (target, event) => {
        const h = getHandlers();
        return (h.onClick || h.onTap)?.(target, event);
    };
    const fireLongPress = (target, event) => {
        const h = getHandlers();
        return (h.onLongPress || h.onContextMenu)?.(target, event);
    };
    // Buttons inside a card are normally independent controls (download, etc.);
    // only explicit "open" triggers should still count as a card tap / long-press.
    const isBlockedButton = (event) => {
        const btn = event.target?.closest?.('button');
        if (!btn) return false;
        return !btn.matches('[data-cps-img-tap], [data-history-open-detail]');
    };

    let pressTimer = null;
    let longPressed = false;
    let startX = 0;
    let startY = 0;

    const clearTimer = () => {
        if (pressTimer) {
            clearTimeout(pressTimer);
            pressTimer = null;
        }
    };

    const onDeletePress = (event) => {
        const delBtn = event.target?.closest?.('[data-cps-img-delete]');
        if (!delBtn || !container.contains(delBtn)) return;
        event.stopPropagation();
        clearTimer();
        longPressed = false;
    };
    container.addEventListener('pointerdown', onDeletePress, true);
    container.addEventListener('touchstart', onDeletePress, { capture: true, passive: true });

    container.addEventListener('pointerdown', (event) => {
        if (event.button && event.button !== 0) return;
        const target = event.target?.closest?.(getSelector());
        if (!target || event.target.closest('[data-cps-img-delete]') || isBlockedButton(event)) return;
        longPressed = false;
        startX = event.clientX;
        startY = event.clientY;
        clearTimer();
        pressTimer = setTimeout(() => {
            longPressed = true;
            pressTimer = null;
            fireLongPress(target, event);
        }, LONG_PRESS_MS);
    }, { passive: true });

    container.addEventListener('pointermove', (event) => {
        if (!pressTimer) return;
        if (Math.hypot(event.clientX - startX, event.clientY - startY) > 10) {
            clearTimer();
        }
    }, { passive: true });

    container.addEventListener('pointerup', clearTimer, { passive: true });
    container.addEventListener('pointercancel', clearTimer, { passive: true });

    container.addEventListener('contextmenu', (event) => {
        const target = event.target?.closest?.(getSelector());
        if (!target || event.target.closest('[data-cps-img-delete]') || isBlockedButton(event)) return;
        event.preventDefault();
        clearTimer();
        fireLongPress(target, event);
    });

    container.addEventListener('click', (event) => {
        const delBtn = event.target?.closest?.('[data-cps-img-delete]');
        if (delBtn) {
            event.preventDefault();
            event.stopPropagation();
            const cardEl = delBtn.closest(getSelector()) || delBtn;
            getHandlers().onDelete?.(cardEl, event, delBtn);
            return;
        }
        const target = event.target?.closest?.(getSelector());
        if (!target) return;
        if (longPressed) {
            event.preventDefault();
            event.stopPropagation();
            longPressed = false;
            return;
        }
        if (isBlockedButton(event)) return;
        event.preventDefault();
        fireTap(target, event);
    });
}

/**
 * Fullscreen HD lightbox with zoom toggle, prev/next navigation, and prompt/seed inspection.
 */
export function openUnifiedLightbox(items = [], startIndex = 0, { onOpenDrawer = null, onSetCover = null, onInpaint = null, onUpscaleDetailer = null, onSaveToPhone = null, onRenderXRay = null, onXRayRegenerate = null, onClose = null } = {}) {
    const list = (items || []).filter((item) => item && item.url);
    if (!list.length) return null;
    setMainStyleEnabled(true);
    // Singleton guard: close previous lightbox (unbinds keydown & revokes URLs via onClose) and remove any stray overlays
    try { activeUnifiedLightboxClose?.(); } catch { /* ignore */ }
    activeUnifiedLightboxClose = null;
    document.querySelectorAll('.cps-lightbox-overlay').forEach((el) => { try { el.remove(); } catch { /* ignore */ } });
    let index = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));
    let zoomed = false;
    let disabledXRay = new Set();
    let xrayOpen = false;

    const overlay = document.createElement('div');
    overlay.className = 'cps-lightbox-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', '高清预览灯箱');

    const render = () => {
        const cur = list[index];
        const metaParts = [];
        if (cur.seed !== undefined && cur.seed !== null && cur.seed !== '') metaParts.push(`seed ${cur.seed}`);
        if (cur.width && cur.height) metaParts.push(`${cur.width}×${cur.height}`);
        if (cur.profileName) metaParts.push(cur.profileName);
        if (cur.createdAt) metaParts.push(formatDateTime(cur.createdAt));

        overlay.innerHTML = `
            <div class="cps-lightbox-bar">
                <div class="cps-lightbox-info">
                    <b>${htmlValue(cur.title || '图片预览')}</b>
                    <span class="cps-meta">${list.length > 1 ? `${index + 1} / ${list.length} · ` : ''}${htmlValue(metaParts.join(' · '))}</span>
                </div>
                <div class="cps-lightbox-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="zoom"><i class="fa-solid fa-magnifying-glass-${zoomed ? 'minus' : 'plus'}"></i>${zoomed ? '适应屏幕' : '放大'}</button>
                    ${onOpenDrawer ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="edit"><i class="fa-solid fa-sliders"></i>✏️ 查看/微调提示词重绘</button>` : ''}
                    ${onInpaint ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="inpaint"><i class="fa-solid fa-paintbrush"></i>局部重绘</button>` : ''}
                    ${onUpscaleDetailer ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="upscale"><i class="fa-solid fa-wand-magic-sparkles"></i>修脸/高清</button>` : ''}
                    ${onSaveToPhone ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="save-phone"><i class="fa-solid fa-mobile-screen-button"></i>📱 存进小手机</button>` : ''}
                    ${onSetCover ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="cover-char"><i class="fa-solid fa-user"></i>设为人物封面</button>` : ''}
                    ${onSetCover ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="cover-outfit"><i class="fa-solid fa-shirt"></i>设为服装封面</button>` : ''}
                </div>
                <button type="button" class="cps-icon-btn cps-lightbox-close" data-lb="close" title="关闭 (Esc)" aria-label="关闭"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="cps-lightbox-stage ${zoomed ? 'is-zoomed' : ''}">
                ${list.length > 1 ? `<button type="button" class="cps-lightbox-nav is-prev" data-lb="prev" aria-label="上一张"><i class="fa-solid fa-chevron-left"></i></button>` : ''}
                <img src="${htmlValue(cur.url)}" alt="${htmlValue(cur.title || '预览图')}" data-lb="zoom">
                ${list.length > 1 ? `<button type="button" class="cps-lightbox-nav is-next" data-lb="next" aria-label="下一张"><i class="fa-solid fa-chevron-right"></i></button>` : ''}
            </div>
            ${cur.positive ? `
                <div class="cps-lightbox-prompt">
                    <span class="cps-lightbox-prompt-text">${htmlValue(cur.positive)}</span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-lb="copy"><i class="fa-regular fa-copy"></i>复制</button>
                </div>` : ''}
            ${(Array.isArray(cur.promptSegments) && cur.promptSegments.length && typeof onRenderXRay === 'function') ? `
                <details class="cps-xray-details cps-lightbox-xray" ${xrayOpen ? 'open' : ''}>
                    <summary>🔬 提示词来源透视（X 光高亮）</summary>
                    ${onRenderXRay(cur.promptSegments, disabledXRay)}
                </details>` : ''}`;
    };

    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKeyDown);
        overlay.remove();
        if (activeUnifiedLightboxClose === close) activeUnifiedLightboxClose = null;
        onClose?.();
        syncMainStyleState();
    };

    const onKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
        } else if (event.key === 'ArrowLeft' && list.length > 1) {
            index = (index - 1 + list.length) % list.length;
            zoomed = false;
            disabledXRay = new Set();
            render();
        } else if (event.key === 'ArrowRight' && list.length > 1) {
            index = (index + 1) % list.length;
            zoomed = false;
            disabledXRay = new Set();
            render();
        }
    };

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
            close();
            return;
        }
        const cur = list[index];
        const xrayChip = event.target.closest('[data-xray-toggle]');
        if (xrayChip) {
            const idx = Number(xrayChip.dataset.xrayToggle);
            if (Number.isInteger(idx)) {
                if (disabledXRay.has(idx)) disabledXRay.delete(idx);
                else disabledXRay.add(idx);
                xrayOpen = true;
                render();
            }
            return;
        }
        const xrayRegenBtn = event.target.closest('[data-xray-regen]');
        if (xrayRegenBtn && typeof onXRayRegenerate === 'function') {
            const activeText = (cur.promptSegments || [])
                .filter((s, i) => s && String(s.text || '').trim() && !disabledXRay.has(i))
                .map((s) => String(s.text || '').trim())
                .join(', ');
            if (!activeText) {
                toast('请至少保留 1 个提示词片段后再重绘。', 'warning');
                return;
            }
            close();
            onXRayRegenerate(cur, activeText);
            return;
        }
        const btn = event.target.closest('[data-lb]');
        if (!btn) return;
        const action = btn.dataset.lb;
        if (action === 'close') close();
        else if (action === 'zoom') {
            zoomed = !zoomed;
            render();
        } else if (action === 'prev' && list.length > 1) {
            index = (index - 1 + list.length) % list.length;
            zoomed = false;
            disabledXRay = new Set();
            render();
        } else if (action === 'next' && list.length > 1) {
            index = (index + 1) % list.length;
            zoomed = false;
            disabledXRay = new Set();
            render();
        } else if (action === 'copy') {
            copyText(cur.positive || '').then(() => toast('已复制提示词。', 'success')).catch(() => {});
        } else if (action === 'edit') {
            close();
            onOpenDrawer?.(cur);
        } else if (action === 'inpaint') {
            close();
            onInpaint?.(cur);
        } else if (action === 'upscale') {
            close();
            onUpscaleDetailer?.(cur);
        } else if (action === 'save-phone') {
            onSaveToPhone?.(cur);
        } else if (action === 'cover-char') {
            onSetCover?.(cur, 'character');
        } else if (action === 'cover-outfit') {
            onSetCover?.(cur, 'outfit');
        }
    });

    document.addEventListener('keydown', onKeyDown);
    activeUnifiedLightboxClose = close;
    document.body.appendChild(overlay);
    render();
    return { close };
}

/**
 * Methods mixed into PromptStudioApp.prototype for unified image actions,
 * cover setting, quick edit drawer, and instant delete with 5s undo.
 */
export const imageActionMethods = {
    openUnifiedLightbox(arg1, arg2 = 0, arg3 = {}) {
        if (Array.isArray(arg1)) {
            return openUnifiedLightbox(arg1, arg2, arg3);
        }
        const opts = (arg1 && typeof arg1 === 'object') ? arg1 : {};
        const rawItems = Array.isArray(opts.items) ? opts.items : [];
        const startIndex = Number(opts.index) || 0;
        const onChanged = typeof opts.onChanged === 'function' ? opts.onChanged : null;
        const createdUrls = [];
        const normalized = rawItems.map((raw) => {
            if (!raw) return null;
            const rec = raw.record || null;
            const blob = raw.blob || raw.thumbBlob || rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob || rec?.thumbBlob || null;
            const diskPath = String(raw.diskPath || rec?.images?.[0]?.diskPath || '').trim();
            let url = raw.url || '';
            if (!url && blob) {
                try {
                    url = URL.createObjectURL(blob);
                    createdUrls.push(url);
                } catch {
                    url = '';
                }
            }
            if (!url && diskPath) {
                url = diskPath;
            }
            if (!url) return null;
            return {
                ...raw,
                url,
                blob,
                diskPath,
                record: rec,
                historyId: raw.historyId || rec?.id || '',
                title: raw.title || raw.caption || rec?.title || '图片预览',
                seed: raw.seed ?? rec?.seed,
                width: raw.width || rec?.gen?.width || 0,
                height: raw.height || rec?.gen?.height || 0,
                positive: raw.positive || rec?.positive || '',
                promptSegments: Array.isArray(raw.promptSegments) && raw.promptSegments.length ? raw.promptSegments : (rec?.promptSegments || []),
                profileName: raw.profileName || rec?.profileName || '',
                createdAt: raw.createdAt || rec?.createdAt || '',
                characterIds: raw.characterIds || rec?.characterIds || [],
                outfitIds: raw.outfitIds || rec?.outfitIds || [],
                onChanged: raw.onChanged || onChanged,
            };
        }).filter(Boolean);
        if (!normalized.length) return null;
        const revokeCreated = () => {
            for (const u of createdUrls) {
                try { URL.revokeObjectURL(u); } catch { /* ignore */ }
            }
            createdUrls.length = 0;
        };
        const canUpscale = typeof this.hasUpscaleDetailerConfigured === 'function' && this.hasUpscaleDetailerConfigured();
        const hasPhoneApi = Boolean(getPhoneCoreApi());
        return openUnifiedLightbox(normalized, startIndex, {
            onOpenDrawer: opts.onOpenDrawer ?? ((cur) => this.openQuickImageEditDrawer(cur, { onRegenerated: () => onChanged?.() })),
            onInpaint: opts.onInpaint ?? ((cur) => this.openInpaintModal?.(cur)),
            onUpscaleDetailer: opts.onUpscaleDetailer ?? (canUpscale ? ((cur) => this.runUpscaleDetailer?.(cur)) : null),
            onSaveToPhone: opts.onSaveToPhone !== undefined ? opts.onSaveToPhone : (hasPhoneApi ? ((cur) => saveImageToPhoneModal(this, cur)) : null),
            onRenderXRay: opts.onRenderXRay ?? ((segs, disabledSet) => this.buildPromptXRayHtml?.(segs, { interactive: true, disabledIndices: Array.from(disabledSet || []) }) || ''),
            onXRayRegenerate: opts.onXRayRegenerate ?? ((cur, activePositive) => {
                this.generate?.({
                    overridePositive: activePositive,
                    overrideSeed: Number.isInteger(Number(cur.seed)) && Number(cur.seed) >= 0 ? Number(cur.seed) : undefined,
                    skipFixedPrompts: true,
                    characterIds: cur.characterIds,
                });
            }),
            onSetCover: opts.onSetCover ?? ((cur, kind) => this.setImageAsCoverFlow(cur, kind)),
            onClose: () => {
                revokeCreated();
                onChanged?.();
            },
        });
    },

    buildWorkbenchSnapshot(overrides = {}) {
        const profile = this.currentProfile?.();
        const s = this.directorSlots || {};
        return {
            version: 1,
            style: this.directorStyle?.() || 'moss',
            editorMode: this.effectiveEditorMode?.() || 'blocks',
            editorText: String(this.editorText || ''),
            slots: {
                character: String(s.character || ''),
                outfit: String(s.outfit || ''),
                scene: String(s.scene || ''),
                connectorOutfit: String(s.connectorOutfit || ', wearing '),
                connectorScene: String(s.connectorScene || ', '),
                characterNames: [...(s.characterNames || [])],
                outfitNames: [...(s.outfitNames || [])],
                activeTweaks: [...(s.activeTweaks || [])],
                actors: Array.isArray(s.actors) ? s.actors.map((a) => ({ ...a })) : [],
            },
            characterIds: [...(this.pendingClassifyCharacterIds || [])],
            outfitIds: [...(overrides.outfitIds || [])],
            atHits: [...(overrides.atHits || [])],
            width: Number(overrides.width ?? profile?.gen?.width) || 832,
            height: Number(overrides.height ?? profile?.gen?.height) || 1216,
            seed: Number(overrides.seed ?? profile?.gen?.seed ?? -1),
            profileId: String(overrides.profileId ?? profile?.id ?? ''),
        };
    },

    async restoreWorkbenchSnapshot(snapshot, { switchToWorkbench = true } = {}) {
        if (!snapshot) return false;
        this.pushDirectorUndoSnapshot?.();
        if (snapshot.style) {
            this.setDirectorStyle?.(snapshot.style);
        }
        if (snapshot.slots) {
            this.directorSlots = {
                ...this.directorSlots,
                character: String(snapshot.slots.character || ''),
                outfit: String(snapshot.slots.outfit || ''),
                scene: String(snapshot.slots.scene || ''),
                connectorOutfit: String(snapshot.slots.connectorOutfit || ', wearing '),
                connectorScene: String(snapshot.slots.connectorScene || ', '),
                characterNames: [...(snapshot.slots.characterNames || [])],
                outfitNames: [...(snapshot.slots.outfitNames || [])],
                activeTweaks: [...(snapshot.slots.activeTweaks || [])],
                actors: Array.isArray(snapshot.slots.actors) ? snapshot.slots.actors.map((a) => ({ ...a })) : [],
            };
        }
        if (Array.isArray(snapshot.characterIds)) {
            this.pendingClassifyCharacterIds = [...snapshot.characterIds];
        }
        if (snapshot.profileId && this.settings?.profiles?.[snapshot.profileId]) {
            await this.switchProfile?.(snapshot.profileId);
        }
        const profile = this.currentProfile?.();
        if (profile?.gen) {
            if (Number(snapshot.width) >= 64) profile.gen.width = Number(snapshot.width);
            if (Number(snapshot.height) >= 64) profile.gen.height = Number(snapshot.height);
            if (Number.isFinite(Number(snapshot.seed))) profile.gen.seed = Number(snapshot.seed);
        }
        this._directorSyncing = true;
        try {
            this.setEditorText(snapshot.editorText || '', { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        this.renderDirectorBlocks?.();
        this.renderDirectorClassifyBar?.();
        this.renderQuickParamsBar?.();
        if (switchToWorkbench) {
            this.switchTab?.('workbench');
        }
        toast('已完整回填三段积木与出图参数到工作台。', 'success');
        return true;
    },

    async setImageAsCoverFlow(item, kind = 'character') {
        const finalBlob = await resolveImageBlob(item);
        if (finalBlob && item) item.blob = finalBlob;
        if (!finalBlob) {
            toast('当前图片不可用，无法设为封面。', 'warning');
            return;
        }
        if (!this.characters?.length && !this.outfits?.length) {
            await this.reloadWardrobeData?.().catch(() => {});
        }
        const list = kind === 'outfit' ? (this.outfits || []) : (this.characters || []);
        if (!list.length) {
            toast(kind === 'outfit' ? '衣柜为空，请先新建服装。' : '角色库为空，请先新建角色。', 'info');
            return;
        }
        const defaultId = kind === 'outfit'
            ? (item.outfitId || item.outfitIds?.[0] || list[0].id)
            : (item.characterId || item.characterIds?.[0] || this.pendingClassifyCharacterIds?.[0] || list[0].id);

        const modal = openModal({
            title: kind === 'outfit' ? '设为服装封面' : '设为人物封面',
            subtitle: '选择要更新封面的目标预设',
            body: `
                <div class="cps-field">
                    <label for="cps-cover-target-select">${kind === 'outfit' ? '目标服装' : '目标角色'}</label>
                    <select id="cps-cover-target-select" class="cps-input cps-select">
                        ${list.map((entry) => `<option value="${htmlValue(entry.id)}" ${entry.id === defaultId ? 'selected' : ''}>${htmlValue(entry.name)}</option>`).join('')}
                    </select>
                </div>`,
        });
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const ok = document.createElement('button');
        ok.type = 'button';
        ok.className = 'cps-btn cps-btn-primary';
        ok.textContent = '确认设为封面';
        ok.addEventListener('click', async () => {
            const targetId = modal.body.querySelector('#cps-cover-target-select')?.value;
            if (!targetId) return;
            try {
                const thumbBlob = await createImageThumbnail(finalBlob).catch(() => finalBlob) || finalBlob;
                if (kind === 'outfit') {
                    const outfit = this.outfits.find((o) => o.id === targetId);
                    if (!outfit) return;
                    const updated = normalizeOutfit({
                        ...outfit,
                        previewBlob: finalBlob,
                        previewThumbBlob: thumbBlob,
                        previewHistoryId: item.historyId || '',
                        updatedAt: new Date().toISOString(),
                    });
                    await saveOutfit(updated);
                    toast(`已设为服装「${updated.name}」封面。`, 'success');
                } else {
                    const char = this.characters.find((c) => c.id === targetId);
                    if (!char) return;
                    const updated = normalizeCharacter({
                        ...char,
                        coverBlob: finalBlob,
                        coverThumbBlob: thumbBlob,
                        coverHistoryId: item.historyId || '',
                        updatedAt: new Date().toISOString(),
                    });
                    await saveCharacter(updated);
                    toast(`已设为角色「${updated.name}」封面。`, 'success');
                }
                await this.reloadWardrobeData?.().catch(() => {});
                if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
                modal.close();
            } catch (error) {
                this.reportError?.(error, '设置封面失败');
            }
        });
        footer.append(cancel, ok);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async openQuickImageEditDrawer(item, { onRegenerated = null } = {}) {
        if (!item) return;
        let record = item.record || null;
        if (!record && item.historyId) {
            record = await getHistoryById(item.historyId).catch(() => null);
        }
        const snap = item.workbenchSnapshot || record?.workbenchSnapshot || null;
        const hasSnap = Boolean(snap);
        const fallbackChar = item.characterId ? this.activeCharacter?.(item.characterId) : null;
        const fallbackOutfit = item.outfitId ? (this.outfits || []).find((o) => o.id === item.outfitId) : null;
        const currentPrompt = item.rawPrompt || item.positive || record?.positive || snap?.editorText || fallbackChar?.appearance || fallbackOutfit?.prompt || '';
        const currentSeed = Number.isFinite(Number(item.seed ?? record?.seed)) ? Number(item.seed ?? record?.seed) : -1;
        // R7.1: 快捷重绘默认沿用该图记录的 profileId / 所属任务档案，并允许在抽屉内临时换档案重绘。
        const profileMap = getProfiles() || {};
        const profileList = Object.values(profileMap);
        const recSource = String(record?.source || item.source || '').toLowerCase();
        const recTask = String(record?.taskType || item.taskType || '').toLowerCase();
        const taskKey = (/comic/.test(recTask) || /comic/.test(recSource))
            ? 'comic'
            : ((/chat-illustration|illustration/.test(recSource) || /chatillustr/.test(recTask) || item.mesId !== undefined) ? 'chatIllustration' : 'workbench');
        const recordedProfileId = String(item.profileId || record?.profileId || '').trim();
        const defaultTaskProfileId = resolveProfileIdForTask(taskKey);
        const defaultProfileName = profileMap[defaultTaskProfileId]?.name || '当前档案';
        const defaultProfileSelected = (recordedProfileId && profileMap[recordedProfileId]) ? recordedProfileId : '';
        const profileOptionsHtml = [
            `<option value="" ${defaultProfileSelected === '' ? 'selected' : ''}>跟随${taskKey === 'comic' ? '剧情漫画' : taskKey === 'chatIllustration' ? '正文插图' : '工作台'}专用档案（当前：${htmlValue(defaultProfileName)}）</option>`,
            ...profileList.map((p) => `<option value="${htmlValue(p.id)}" ${defaultProfileSelected === p.id ? 'selected' : ''}>${htmlValue(p.name)}</option>`),
        ].join('');

        const modeHint = hasSnap
            ? '已识别完整工作台快照，可直接微调提示词重绘、回填工作台或锁种微调。'
            : fallbackOutfit
                ? '无工作台快照（服装静物封面）：可修改服装描述并重绘纯服装静物图（无人像）。'
                : fallbackChar
                    ? '无工作台快照（角色封面）：可修改角色外貌并重绘人物封面。'
                    : '可直接编辑提示词重新生成，或一键设为角色/服装封面。';

        let drawerThumbUrl = item.url || item.diskPath || record?.images?.[0]?.diskPath || '';
        let createdDrawerUrl = '';
        if (item.blob) {
            try {
                createdDrawerUrl = URL.createObjectURL(item.blob);
                drawerThumbUrl = createdDrawerUrl;
            } catch {
                createdDrawerUrl = '';
            }
        }
        const modal = openModal({
            title: '快捷修改图片',
            subtitle: modeHint,
            wide: true,
            onClose: () => {
                this.closeAutocomplete?.();
                if (createdDrawerUrl) {
                    try { URL.revokeObjectURL(createdDrawerUrl); } catch { /* ignore */ }
                }
            },
            body: `
                <div class="cps-quick-edit-drawer">
                    ${drawerThumbUrl ? `<div class="cps-quick-edit-thumb"><img src="${htmlValue(drawerThumbUrl)}" alt="当前图片"></div>` : ''}
                    <div class="cps-quick-edit-form">
                        <div class="cps-field">
                            <label for="cps-qe-prompt">${fallbackOutfit && !hasSnap ? '服装提示词（重绘纯服装静物）' : fallbackChar && !hasSnap ? '角色外貌提示词（重绘封面）' : '提示词（可直接修改后重绘，支持 @角色 / @服装 / @动作 / @场景 联想）'}</label>
                            <textarea id="cps-qe-prompt" class="cps-input" rows="4" data-cps-at-textarea="1">${htmlValue(currentPrompt)}</textarea>
                            <span class="cps-help">出图前会自动展开 @ 词条（最新 TavernDB + Comfy 角色/衣柜/玩法库）；原始 @ 写法会保留在上下文中便于下次继续微调。</span>
                        </div>
                        <div class="cps-settings-grid cps-settings-grid-2">
                            <div class="cps-field">
                                <label for="cps-qe-seed">种子模式</label>
                                <select id="cps-qe-seed" class="cps-input cps-select">
                                    <option value="random">🎲 新随机种子（-1）</option>
                                    ${currentSeed >= 0 ? `<option value="same">🔒 同种子微调 (${currentSeed})</option>` : ''}
                                </select>
                            </div>
                            <div class="cps-field">
                                <label for="cps-qe-replace">重绘结果保存方式</label>
                                <select id="cps-qe-replace" class="cps-input cps-select">
                                    <option value="replace">原位替换当前图片</option>
                                    <option value="new">保留旧图，另存新记录</option>
                                </select>
                            </div>
                            <div class="cps-field">
                                <label for="cps-qe-profile">重绘所用档案（画风/工作流）</label>
                                <select id="cps-qe-profile" class="cps-input cps-select">${profileOptionsHtml}</select>
                                <span class="cps-help">默认沿用该图记录/所属任务档案，可随时切换其它档案换画风重绘。</span>
                            </div>
                        </div>
                        ${fallbackChar && !hasSnap ? `<div class="cps-field">
                            <label class="cps-check"><input type="checkbox" id="cps-qe-sync-char-appearance"><span>同时把修改后的提示词写回角色永久外貌</span></label>
                            <span class="cps-help">默认仅更新封面（coverBlob / coverThumbBlob / coverHistoryId），不会改动角色库永久外貌。</span>
                        </div>` : ''}
                        <div class="cps-btn-row cps-btn-row-wrap">
                            ${hasSnap ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-qe="restore"><i class="fa-solid fa-arrow-up-right-from-square"></i>完整回填到工作台</button>` : ''}
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-qe="cover-char"><i class="fa-solid fa-user"></i>设为人物封面</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-qe="cover-outfit"><i class="fa-solid fa-shirt"></i>设为服装封面</button>
                        </div>
                    </div>
                </div>`,
        });

        modal.body.addEventListener('click', async (event) => {
            const btn = event.target.closest('[data-qe]');
            if (!btn) return;
            const act = btn.dataset.qe;
            if (act === 'restore' && snap) {
                await this.restoreWorkbenchSnapshot(snap);
                modal.close();
            } else if (act === 'cover-char') {
                this.setImageAsCoverFlow(item, 'character');
            } else if (act === 'cover-outfit') {
                this.setImageAsCoverFlow(item, 'outfit');
            }
        });
        const qeTextarea = modal.body.querySelector('#cps-qe-prompt');
        if (qeTextarea) {
            if (typeof this.bindAtTextarea === 'function') {
                this.bindAtTextarea(qeTextarea);
            } else if (typeof this.scheduleAutocomplete === 'function') {
                qeTextarea.addEventListener('input', () => this.scheduleAutocomplete(qeTextarea, 60));
                qeTextarea.addEventListener('keydown', (ev) => this.handleAutocompleteKeyDown?.(ev));
            }
        }

        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());

        const regen = document.createElement('button');
        regen.type = 'button';
        regen.className = 'cps-btn cps-btn-primary';
        regen.innerHTML = '<i class="fa-solid fa-bolt"></i>立即重绘';
        regen.addEventListener('click', async () => {
            const rawNext = String(modal.body.querySelector('#cps-qe-prompt')?.value || '').trim();
            if (!rawNext) {
                toast('提示词不能为空。', 'warning');
                return;
            }
            let nextPrompt = rawNext;
            try {
                if (typeof this.expandAtTextForComic === 'function') {
                    const exp = await this.expandAtTextForComic(rawNext);
                    if (exp && exp.text) nextPrompt = String(exp.text);
                }
            } catch {
                nextPrompt = rawNext;
            }
            const seedChoice = modal.body.querySelector('#cps-qe-seed')?.value === 'same' && currentSeed >= 0 ? currentSeed : -1;
            const replaceInPlace = modal.body.querySelector('#cps-qe-replace')?.value === 'replace';
            const chosenProfile = String(modal.body.querySelector('#cps-qe-profile')?.value || '').trim();
            const overrideProfileId = chosenProfile || resolveProfileIdForTask(taskKey) || undefined;
            // R8.2: default is cover-only; only write permanent character appearance when explicitly checked.
            const syncCharAppearance = Boolean(modal.body.querySelector('#cps-qe-sync-char-appearance')?.checked);
            modal.close();

            const notifyRegen = (res) => {
                onRegenerated?.(res, { replaceInPlace, prompt: nextPrompt, rawPrompt: rawNext });
                item.onChanged?.(res, { replaceInPlace, prompt: nextPrompt, rawPrompt: rawNext });
            };
            try {
                if (fallbackOutfit && !hasSnap) {
                    const pure = buildOutfitOnlyPrompt({ ...fallbackOutfit, prompt: nextPrompt }, { style: fallbackOutfit.style || 'moss' });
                    await this.generate?.({
                        overridePositive: pure.positive,
                        overrideNegative: pure.negative,
                        overrideSeed: seedChoice,
                        overrideProfileId,
                        skipFixedPrompts: true,
                        outfitIds: [fallbackOutfit.id],
                        characterIds: [],
                        onSuccess: async (res) => {
                            if (replaceInPlace && res?.images?.[0]?.blob) {
                                const thumb = await createImageThumbnail(res.images[0].blob).catch(() => res.images[0].blob);
                                await saveOutfit(normalizeOutfit({
                                    ...fallbackOutfit,
                                    prompt: nextPrompt,
                                    previewBlob: res.images[0].blob,
                                    previewThumbBlob: thumb,
                                    updatedAt: new Date().toISOString(),
                                }));
                                await this.reloadWardrobeData?.().catch(() => {});
                                if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
                            }
                            notifyRegen(res);
                        },
                    });
                    return;
                }
                if (fallbackChar && !hasSnap) {
                    await this.generate?.({
                        overridePositive: nextPrompt,
                        overrideSeed: seedChoice,
                        overrideProfileId,
                        characterIds: [fallbackChar.id],
                        onSuccess: async (res) => {
                            if (replaceInPlace && res?.images?.[0]?.blob) {
                                const thumb = await createImageThumbnail(res.images[0].blob).catch(() => res.images[0].blob);
                                await saveCharacter(normalizeCharacter({
                                    ...fallbackChar,
                                    // R8.2: permanent appearance is only overwritten when the explicit checkbox is ticked.
                                    ...(syncCharAppearance ? { appearance: nextPrompt } : {}),
                                    coverBlob: res.images[0].blob,
                                    coverThumbBlob: thumb,
                                    coverHistoryId: res?.historyId || res?.record?.id || fallbackChar.coverHistoryId || '',
                                    coverDiskPath: res?.diskPath || res?.record?.images?.[0]?.diskPath || fallbackChar.coverDiskPath || '',
                                    updatedAt: new Date().toISOString(),
                                }));
                                await this.reloadWardrobeData?.().catch(() => {});
                                if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
                            }
                            notifyRegen(res);
                        },
                    });
                    return;
                }
                await this.generate?.({
                    overridePositive: nextPrompt,
                    overrideSeed: seedChoice,
                    overrideProfileId,
                    disableDynamicState: taskKey === 'chatIllustration' || taskKey === 'comic',
                    characterIds: item.characterIds || record?.characterIds || [],
                    outfitIds: item.outfitIds || record?.outfitIds || [],
                    replaceHistoryId: replaceInPlace ? (item.historyId || record?.id || '') : '',
                    onSuccess: (res) => {
                        notifyRegen(res);
                    },
                });
            } catch (error) {
                this.reportError?.(error, '快捷重绘失败');
            }
        });

        footer.append(cancel, regen);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    /**
     * Instant non-blocking delete across history + chat extra.cpsImages + character/outfit cover,
     * paired with a 5-second Undo toast.
     */
    async instantDeleteImageFlow({ historyId = '', chatMesId = null, chatImageId = '', onAfterDelete = null, onAfterUndo = null, onChanged = null } = {}) {
        const deletedRecord = historyId ? await getHistoryById(historyId).catch(() => null) : null;
        let removedChatEntry = null;
        let removedChatIndex = -1;
        const ctx = getSTContext();
        // R8.2: remember server disk files so they are deleted only after the 5s undo window expires without undo.
        const diskPathsToClean = new Set();
        const rememberDiskPath = (p) => {
            const v = String(p || '').trim();
            if (v) diskPathsToClean.add(v);
        };
        for (const img of deletedRecord?.images || []) rememberDiskPath(img?.diskPath);

        // 1. Delete from IndexedDB history
        if (historyId) {
            await deleteHistory(historyId).catch(() => {});
            this.historyCount = Math.max(0, (this.historyCount || 1) - 1);
            this.updateStorageCountsUI?.();
        }

        // 2. Delete from SillyTavern chat[mesId].extra.cpsImages if linked
        if (ctx?.chat && (chatMesId !== null && chatMesId !== undefined)) {
            const msg = ctx.chat[Number(chatMesId)];
            const list = msg?.extra?.cpsImages;
            if (Array.isArray(list)) {
                removedChatIndex = list.findIndex((img) => (chatImageId && img.id === chatImageId) || (historyId && img.historyId === historyId));
                if (removedChatIndex >= 0) {
                    removedChatEntry = list.splice(removedChatIndex, 1)[0];
                    rememberDiskPath(removedChatEntry?.diskPath);
                    ctx.saveChatDebounced?.();
                }
            }
        }

        // 3. Clear matching cover reference if a character/outfit used this historyId
        const clearedChars = [];
        const clearedOutfits = [];
        if (historyId && Array.isArray(this.characters)) {
            for (const char of this.characters) {
                if (char.coverHistoryId === historyId) {
                    clearedChars.push({ ...char });
                    await saveCharacter(normalizeCharacter({ ...char, coverBlob: null, coverThumbBlob: null, coverHistoryId: '' })).catch(() => {});
                }
            }
        }
        if (historyId && Array.isArray(this.outfits)) {
            for (const outfit of this.outfits) {
                if (outfit.previewHistoryId === historyId) {
                    clearedOutfits.push({ ...outfit });
                    await saveOutfit(normalizeOutfit({ ...outfit, previewBlob: null, previewThumbBlob: null, previewHistoryId: '' })).catch(() => {});
                }
            }
        }

        await this.refreshHistoryCache?.().catch(() => {});
        await this.reloadWardrobeData?.().catch(() => {});
        if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
        onAfterDelete?.();
        onChanged?.();

        // 5-second undo toast
        let undoClicked = false;
        const cleanupTimer = setTimeout(() => {
            if (undoClicked) return;
            for (const dp of diskPathsToClean) {
                Promise.resolve(deleteImageFromSillyTavernDisk(dp)).catch(() => {});
            }
        }, 5100);
        toast('已删除图片（5 秒内可撤销）。', 'info', {
            duration: 5000,
            actionLabel: '撤销删除',
            onAction: async () => {
                undoClicked = true;
                clearTimeout(cleanupTimer);
                if (deletedRecord) {
                    await addHistory(deletedRecord).catch(() => {});
                    this.historyCount = (this.historyCount || 0) + 1;
                    this.updateStorageCountsUI?.();
                }
                if (removedChatEntry && ctx?.chat && (chatMesId !== null && chatMesId !== undefined)) {
                    const msg = ctx.chat[Number(chatMesId)];
                    if (msg) {
                        msg.extra = msg.extra || {};
                        msg.extra.cpsImages = Array.isArray(msg.extra.cpsImages) ? msg.extra.cpsImages : [];
                        const insertAt = Math.min(Math.max(0, removedChatIndex), msg.extra.cpsImages.length);
                        msg.extra.cpsImages.splice(insertAt, 0, removedChatEntry);
                        ctx.saveChatDebounced?.();
                    }
                }
                for (const prevChar of clearedChars) {
                    await saveCharacter(normalizeCharacter(prevChar)).catch(() => {});
                }
                for (const prevOutfit of clearedOutfits) {
                    await saveOutfit(normalizeOutfit(prevOutfit)).catch(() => {});
                }
                await this.refreshHistoryCache?.().catch(() => {});
                await this.reloadWardrobeData?.().catch(() => {});
                if (this.uiState?.().activeTab === 'wardrobe') this.renderWardrobe?.();
                onAfterUndo?.();
                onChanged?.();
                toast('已恢复刚才删除的图片。', 'success');
            },
        });
    },
};
