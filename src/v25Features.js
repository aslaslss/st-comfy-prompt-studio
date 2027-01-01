import { COMFY_PROMPT_DEFAULTS } from './promptDefaults.js';
/**
 * Comfy Prompt Studio v2.5.0 Feature Modules
 *
 * Modular UI & runtime helpers for:
 *  - Lightbox Canvas Inpaint drawer (brush/eraser + Denoise + @ prompt -> P0 queue)
 *  - Optional Upscale / FaceDetailer runner (only when configured on profile)
 *  - VLM Multimodal "以图建角 / 拆衣" modal (upload/paste -> secondary API -> save char/outfit + FaceID ref)
 *  - Collapsible RP Floating Light Window (default OFF; no progress bar, no TTS)
 *  - Prompt X-Ray source segment highlighter
 *  - Manual & idle VRAM free controller
 *  - World Workspace auto-switch on card change
 */
import {
    DEFAULT_INPAINT_WORKFLOW,
    DEFAULT_CHARACTER_REF_PARAMS,
} from './defaultData.js';
import { setMainStyleEnabled, syncMainStyleState } from './styleManager.js';
import {
    getSettings,
    getProfiles,
    setActiveProfile,
    getDynamicStateSettings,
    saveDynamicStateSettings,
    getRpFloatWindowSettings,
    saveRpFloatWindowSettings,
    getStoragePolicy,
    getWorldWorkspaces,
    getActiveWorldWorkspace,
    setActiveWorkspaceId,
    makeId,
} from './profileManager.js';
import {
    uploadImageToComfy,
    freeComfyMemory,
    getSystemStats,
    extractOutputImages,
    formatComfyError,
    TASK_PRIORITY,
} from './comfyApi.js';
import { resolveImageBlob } from './diskStorage.js';
import {
    normalizeWorkflowInput,
    buildPlaceholderContext,
    resolveWorkflow,
} from './workflowEngine.js';
import {
    saveCharacter,
    saveOutfit,
    addHistory,
} from './db.js';
import {
    makeWardrobeId,
    normalizeCharacter,
    normalizeOutfit,
    classifyOutfitPart,
    characterBoundCardKey,
    CHARACTER_WORLD_THEMES,
    CHARACTER_RACE_CATEGORIES,
    OUTFIT_STYLE_THEMES,
} from './wardrobe.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import { requestAiCompletion, getActiveStCardInfo } from './stIntegration.js';
import { toast, createImageThumbnail } from './uiKit.js';
import { htmlValue as escapeHtml } from './ui/helpers.js';

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        if (!blob) { resolve(''); return; }
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
        reader.readAsDataURL(blob);
    });
}

/* -------------------------------------------------------------------------- */
/* 0. Optional Companion Phone Bridge (Save Image to Album / Vault)           */
/* -------------------------------------------------------------------------- */

export function getPhoneCoreApi() {
    if (typeof window === 'undefined') return null;
    try {
        if (window.__ubpCoreApi && typeof window.__ubpCoreApi === 'object') return window.__ubpCoreApi;
    } catch { /* ignore */ }
    try {
        if (window.parent && window.parent !== window && window.parent.__ubpCoreApi && typeof window.parent.__ubpCoreApi === 'object') {
            return window.parent.__ubpCoreApi;
        }
    } catch { /* ignore */ }
    return null;
}

export async function saveImageToPhoneModal(app, imageItem = {}) {
    const api = getPhoneCoreApi();
    if (!api) {
        toast('未检测到伴生小手机插件，无法存入。', 'warn');
        return false;
    }
    const canAlbum = typeof api.saveDataUrl === 'function';
    const canVault = typeof api.saveToVault === 'function';
    if (!canAlbum && !canVault) {
        toast('当前伴生小手机版本未提供相册保存接口。', 'warn');
        return false;
    }

    const chars = Array.isArray(app?.characters) ? app.characters : (Array.isArray(app?.state?.characters) ? app.state.characters : []);
    const firstCharId = Array.isArray(imageItem?.characterIds) ? imageItem.characterIds[0] : '';
    const matchedChar = firstCharId ? chars.find((c) => c.id === firstCharId) : null;
    const defaultCharName = String(imageItem?.characterName || matchedChar?.name || '').trim();
    const defaultDesc = String(imageItem?.caption || imageItem?.title || imageItem?.positive || '').trim().slice(0, 240);

    const overlay = document.createElement('div');
    overlay.className = 'cps-v25-modal-overlay';
    overlay.style.zIndex = '100020';
    overlay.innerHTML = `
        <div class="cps-v25-modal-card" style="max-width:440px;">
            <div class="cps-v25-modal-header">
                <h3><i class="fa-solid fa-mobile-screen-button"></i> 存进小手机</h3>
                <button type="button" class="cps-icon-btn" data-phone-act="close" aria-label="关闭"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="cps-v25-modal-body" style="display:flex;flex-direction:column;gap:10px;">
                <div class="cps-meta">选择要存入的小手机相册位置（仅本地写入伴生小手机，不修改酒馆正文）。</div>
                <label class="cps-field">
                    <span class="cps-label">关联角色名（可选）</span>
                    <input type="text" class="cps-input" data-phone-field="charName" value="${escapeHtml(defaultCharName)}" placeholder="如角色名，可留空">
                </label>
                <label class="cps-field">
                    <span class="cps-label">图片备注 / 提示词摘要（可选）</span>
                    <textarea class="cps-textarea" rows="2" data-phone-field="desc" placeholder="可选描述...">${escapeHtml(defaultDesc)}</textarea>
                </label>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
                    ${canAlbum ? '<button type="button" class="cps-btn cps-btn-primary" data-phone-act="album" style="flex:1;"><i class="fa-solid fa-images"></i> 存入普通相册</button>' : ''}
                    ${canVault ? '<button type="button" class="cps-btn cps-btn-ghost" data-phone-act="vault" style="flex:1;"><i class="fa-solid fa-lock"></i> 🔒 存入相册密室</button>' : ''}
                </div>
            </div>
        </div>`;
    document.body.appendChild(overlay);

    const close = () => { try { overlay.remove(); } catch { /* ignore */ } };
    const resolveDataUrl = async () => {
        const blob = await resolveImageBlob(imageItem);
        if (blob) return blobToDataUrl(blob);
        const rawUrl = String(imageItem?.url || '').trim();
        if (rawUrl.startsWith('data:')) return rawUrl;
        if (rawUrl) {
            const resp = await fetch(rawUrl);
            if (resp.ok) return blobToDataUrl(await resp.blob());
        }
        return '';
    };

    return new Promise((resolve) => {
        let busy = false;
        overlay.addEventListener('click', async (event) => {
            if (event.target === overlay || event.target.closest('[data-phone-act="close"]')) {
                close();
                resolve(false);
                return;
            }
            const btn = event.target.closest('[data-phone-act="album"], [data-phone-act="vault"]');
            if (!btn || busy) return;
            busy = true;
            const target = btn.dataset.phoneAct;
            const charName = String(overlay.querySelector('[data-phone-field="charName"]')?.value || '').trim();
            const desc = String(overlay.querySelector('[data-phone-field="desc"]')?.value || '').trim();
            const origHtml = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 写入中…';
            try {
                const dataUrl = await resolveDataUrl();
                if (!dataUrl) throw new Error('无法读取原图数据');
                const genMeta = imageItem?.positive ? { prompt: String(imageItem.positive).trim() } : undefined;
                if (target === 'vault') {
                    const res = await api.saveToVault({
                        dataUrl,
                        peer: charName,
                        desc: desc || '密室私藏',
                        ...(genMeta ? { gen: genMeta } : {}),
                    });
                    if (res && res.ok === false) throw new Error(res.error || '小手机密室写入失败');
                    toast('已存入小手机相册密室。', 'success');
                } else {
                    const res = await api.saveDataUrl(dataUrl, {
                        source: 'import',
                        characters: charName ? [charName] : [],
                        desc: desc || String(imageItem?.title || '').trim(),
                        ...(genMeta ? { gen: genMeta } : {}),
                    });
                    if (!res || !res.path) throw new Error(res?.error || '小手机相册写入失败');
                    toast('已存入小手机普通相册。', 'success');
                }
                close();
                resolve(true);
            } catch (err) {
                toast(`存入小手机失败：${err?.message || err}`, 'error');
                btn.disabled = false;
                btn.innerHTML = origHtml;
                busy = false;
            }
        });
    });
}

/* -------------------------------------------------------------------------- */
/* 1. Manual & Idle VRAM Free                                                 */
/* -------------------------------------------------------------------------- */

export async function handleManualFreeVram(app, { silent = false } = {}) {
    const settings = getSettings();
    const apiUrl = String(settings?.connection?.apiUrl || settings?.connection?.url || '').trim();
    if (!apiUrl) {
        if (!silent) toast('请先在设置中填写 ComfyUI API 地址。', 'warning');
        return { ok: false, error: '未配置 ComfyUI 地址' };
    }
    try {
        await freeComfyMemory(apiUrl, { unloadModels: true, freeMemory: true });
        let detail = '';
        try {
            const stats = await getSystemStats(apiUrl);
            if (stats.vramTotal > 0) {
                const freeGb = (stats.vramFree / (1024 ** 3)).toFixed(1);
                const totalGb = (stats.vramTotal / (1024 ** 3)).toFixed(1);
                detail = `（可用显存 ${freeGb} / ${totalGb} GB）`;
            }
        } catch {
            // ignore stats query failure
        }
        if (!silent) toast(`已通知 ComfyUI 释放显存并卸载空闲模型${detail}。`, 'success');
        return { ok: true };
    } catch (error) {
        if (!silent) toast(`释放显存失败：${formatComfyError(error)}`, 'error');
        return { ok: false, error: error?.message || String(error) };
    }
}

export function scheduleIdleVramFree(app) {
    if (!app || typeof app !== 'object') return;
    if (app._idleVramTimer) {
        clearTimeout(app._idleVramTimer);
        app._idleVramTimer = null;
    }
    const policy = getStoragePolicy();
    const mins = Number(policy?.autoFreeMemoryIdleMinutes || 0);
    if (!Number.isFinite(mins) || mins <= 0) return;
    app._idleVramTimer = setTimeout(async () => {
        app._idleVramTimer = null;
        const stats = app.queue?.stats?.();
        if (stats && (stats.active > 0 || stats.pending > 0)) {
            scheduleIdleVramFree(app);
            return;
        }
        await handleManualFreeVram(app, { silent: true });
    }, Math.round(mins * 60 * 1000));
}

/* -------------------------------------------------------------------------- */
/* 2. World Workspace Auto-Switch                                             */
/* -------------------------------------------------------------------------- */

export async function applyWorldWorkspace(app, workspaceId, { silent = false } = {}) {
    const workspaces = getWorldWorkspaces();
    const ws = workspaces.find((item) => item.id === workspaceId);
    if (!ws) return null;
    setActiveWorkspaceId(ws.id);
    if (ws.dailyProfileId && getProfiles()?.[ws.dailyProfileId]) {
        if (typeof app?.switchProfile === 'function') {
            await app.switchProfile(ws.dailyProfileId, { silent: true }).catch(() => {});
        } else {
            setActiveProfile(ws.dailyProfileId);
        }
    }
    if (ws.promptStyle && typeof app?.saveUi === 'function') {
        app.saveUi({
            directorStyle: ws.promptStyle,
            wardrobeCharWorldFilter: ws.worldTheme || 'all',
        });
    }
    app?.renderHeaderStatus?.();
    app?.renderRpFloatWindow?.();
    if (!silent) toast(`已切换世界观套件：${ws.name}`, 'info');
    return ws;
}

export async function applyWorldWorkspaceForCard(app, cardKey, cardName = '') {
    const key = String(cardKey || '').trim();
    const name = String(cardName || '').trim();
    if (!key && !name) return null;
    const keyLower = key.toLowerCase();
    const nameLower = name.toLowerCase();
    const haystack = [nameLower, keyLower].filter(Boolean).join(' ');
    const workspaces = getWorldWorkspaces();
    const getTokens = (ws) => Array.from(new Set([
        ...(Array.isArray(ws.boundCards) ? ws.boundCards : []),
        ...(Array.isArray(ws.cardKeywords) ? ws.cardKeywords : []),
    ].map((x) => String(x || '').trim()).filter(Boolean)));
    // 1) Exact match on cardKey or cardName (case-insensitive)
    let matched = workspaces.find((ws) => getTokens(ws).some((tok) => {
        const t = tok.toLowerCase();
        return (keyLower && t === keyLower) || (nameLower && t === nameLower);
    }));
    // 2) Substring keyword match against cardName / cardKey (case-insensitive)
    if (!matched && haystack) {
        matched = workspaces.find((ws) => getTokens(ws).some((tok) => {
            const t = tok.toLowerCase();
            return t.length >= 1 && haystack.includes(t);
        }));
    }
    if (!matched) return null;
    return applyWorldWorkspace(app, matched.id, { silent: true });
}

/* -------------------------------------------------------------------------- */
/* 3. Lightbox Canvas Inpaint Modal                                           */
/* -------------------------------------------------------------------------- */

export function openInpaintModal(app, imageItem = {}) {
    if (!app || !imageItem) return;
    setMainStyleEnabled(true);
    const existing = document.getElementById('cps-inpaint-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'cps-inpaint-modal';
    modal.className = 'cps-v25-modal-overlay cps-dialog-overlay cps-inpaint-backdrop';
    modal.innerHTML = `
        <div class="cps-v25-modal-card cps-inpaint-modal" role="dialog" aria-modal="true" aria-label="局部重绘">
            <div class="cps-v25-modal-header">
                <h3>🖌️ 局部重绘（Inpaint）</h3>
                <button type="button" class="cps-icon-btn" data-inpaint="close" aria-label="关闭">✕</button>
            </div>
            <div class="cps-inpaint-body">
                <div class="cps-inpaint-canvas-wrap">
                    <canvas class="cps-inpaint-base"></canvas>
                    <canvas class="cps-inpaint-mask"></canvas>
                </div>
                <div class="cps-inpaint-controls">
                    <div class="cps-inpaint-tool-row">
                        <button type="button" class="cps-btn cps-btn-sm is-active" data-inpaint="brush">🖌️ 画笔涂抹</button>
                        <button type="button" class="cps-btn cps-btn-sm" data-inpaint="eraser">🧽 橡皮擦</button>
                        <button type="button" class="cps-btn cps-btn-sm" data-inpaint="clear">🗑️ 清空蒙版</button>
                    </div>
                    <label class="cps-field">
                        <span>笔刷大小：<b data-inpaint="size-val">36</b> px</span>
                        <input type="range" min="8" max="120" value="36" data-inpaint="size" />
                    </label>
                    <label class="cps-field">
                        <span>重绘幅度（Denoise）：<b data-inpaint="denoise-val">0.65</b></span>
                        <input type="range" min="0.15" max="1" step="0.05" value="0.65" data-inpaint="denoise" />
                    </label>
                    <label class="cps-field">
                        <span>重绘提示词（支持 @角色 / @服装 / @动作）</span>
                        <textarea rows="4" class="cps-textarea" data-inpaint="prompt" placeholder="描述涂抹区域要修改的内容...">${escapeHtml(imageItem.positive || '')}</textarea>
                    </label>
                    <div class="cps-inpaint-status" data-inpaint="status">用画笔涂抹需要重绘的区域（红色半透明蒙版）</div>
                    <div class="cps-modal-actions">
                        <button type="button" class="cps-btn" data-inpaint="close">取消</button>
                        <button type="button" class="cps-btn cps-btn-primary" data-inpaint="run">🚀 提交局部重绘 (P0)</button>
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const baseCanvas = modal.querySelector('.cps-inpaint-base');
    const maskCanvas = modal.querySelector('.cps-inpaint-mask');
    const baseCtx = baseCanvas.getContext('2d');
    const maskCtx = maskCanvas.getContext('2d');
    const sizeInput = modal.querySelector('[data-inpaint="size"]');
    const sizeVal = modal.querySelector('[data-inpaint="size-val"]');
    const denoiseInput = modal.querySelector('[data-inpaint="denoise"]');
    const denoiseVal = modal.querySelector('[data-inpaint="denoise-val"]');
    const promptInput = modal.querySelector('[data-inpaint="prompt"]');
    const statusEl = modal.querySelector('[data-inpaint="status"]');

    let tool = 'brush';
    let brushSize = 36;
    let drawing = false;
    let sourceUrl = '';
    let revokeLater = false;
    let modalClosed = false;

    const loadImg = new Image();
    loadImg.crossOrigin = 'anonymous';
    loadImg.onload = () => {
        if (modalClosed) return;
        const w = loadImg.naturalWidth || 768;
        const h = loadImg.naturalHeight || 768;
        baseCanvas.width = w;
        baseCanvas.height = h;
        maskCanvas.width = w;
        maskCanvas.height = h;
        baseCtx.drawImage(loadImg, 0, 0, w, h);
    };
    if (imageItem.blob instanceof Blob) {
        sourceUrl = URL.createObjectURL(imageItem.blob);
        revokeLater = true;
        loadImg.src = sourceUrl;
    } else {
        resolveImageBlob(imageItem).then((resolvedBlob) => {
            if (modalClosed) return;
            if (resolvedBlob instanceof Blob) {
                sourceUrl = URL.createObjectURL(resolvedBlob);
                revokeLater = true;
                loadImg.src = sourceUrl;
            } else {
                const fallbackSrc = imageItem.diskPath || imageItem.url || imageItem.src || '';
                if (fallbackSrc) loadImg.src = fallbackSrc;
            }
        }).catch(() => {
            if (modalClosed) return;
            const fallbackSrc = imageItem.diskPath || imageItem.url || imageItem.src || '';
            if (fallbackSrc) loadImg.src = fallbackSrc;
        });
    }

    const closeModal = () => {
        if (modalClosed) return;
        modalClosed = true;
        loadImg.onload = null;
        loadImg.src = '';
        if (revokeLater && sourceUrl) {
            try { URL.revokeObjectURL(sourceUrl); } catch { /* ignore */ }
            sourceUrl = '';
            revokeLater = false;
        }
        modal.remove();
        syncMainStyleState();
    };

    const getCanvasPos = (ev) => {
        const rect = maskCanvas.getBoundingClientRect();
        const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
        const clientY = ev.touches ? ev.touches[0].clientY : ev.clientY;
        return {
            x: ((clientX - rect.left) / Math.max(1, rect.width)) * maskCanvas.width,
            y: ((clientY - rect.top) / Math.max(1, rect.height)) * maskCanvas.height,
        };
    };

    const strokeAt = (ev) => {
        if (!drawing) return;
        const { x, y } = getCanvasPos(ev);
        maskCtx.save();
        maskCtx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
        maskCtx.fillStyle = 'rgba(255, 64, 96, 0.72)';
        maskCtx.beginPath();
        maskCtx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
        maskCtx.fill();
        maskCtx.restore();
    };

    maskCanvas.addEventListener('pointerdown', (ev) => {
        drawing = true;
        maskCanvas.setPointerCapture?.(ev.pointerId);
        strokeAt(ev);
    });
    maskCanvas.addEventListener('pointermove', strokeAt);
    maskCanvas.addEventListener('pointerup', () => { drawing = false; });
    maskCanvas.addEventListener('pointercancel', () => { drawing = false; });

    sizeInput.addEventListener('input', () => {
        brushSize = Number(sizeInput.value) || 36;
        sizeVal.textContent = String(brushSize);
    });
    denoiseInput.addEventListener('input', () => {
        denoiseVal.textContent = Number(denoiseInput.value || 0.65).toFixed(2);
    });

    modal.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-inpaint]');
        if (!btn) {
            if (ev.target === modal) closeModal();
            return;
        }
        const act = btn.getAttribute('data-inpaint');
        if (act === 'close') {
            closeModal();
            return;
        }
        if (act === 'brush' || act === 'eraser') {
            tool = act;
            modal.querySelectorAll('[data-inpaint="brush"], [data-inpaint="eraser"]').forEach((b) => {
                b.classList.toggle('is-active', b.getAttribute('data-inpaint') === tool);
            });
            return;
        }
        if (act === 'clear') {
            maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
            return;
        }
        if (act === 'run') {
            btn.disabled = true;
            statusEl.textContent = '正在上传原图与蒙版并提交局部重绘…';
            try {
                const initBlob = await new Promise((resolve) => baseCanvas.toBlob(resolve, 'image/png'));
                // Build ComfyUI alpha mask PNG (transparent = keep, opaque alpha = inpaint mask)
                const alphaCanvas = document.createElement('canvas');
                alphaCanvas.width = maskCanvas.width;
                alphaCanvas.height = maskCanvas.height;
                const aCtx = alphaCanvas.getContext('2d');
                aCtx.drawImage(baseCanvas, 0, 0);
                const imgData = aCtx.getImageData(0, 0, alphaCanvas.width, alphaCanvas.height);
                const maskData = maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
                for (let i = 0; i < imgData.data.length; i += 4) {
                    // ComfyUI LoadImageMask alpha channel: alpha=0 marks painted region in LoadImage alpha mode
                    imgData.data[i + 3] = maskData.data[i + 3] > 20 ? 0 : 255;
                }
                aCtx.putImageData(imgData, 0, 0);
                const maskBlob = await new Promise((resolve) => alphaCanvas.toBlob(resolve, 'image/png'));

                const client = app.ensureClient?.();
                if (!client) throw new Error('ComfyUI API 地址无效');
                const [initUp, maskUp] = await Promise.all([
                    uploadImageToComfy(client.apiUrl, initBlob, `cps_inpaint_init_${Date.now()}.png`),
                    uploadImageToComfy(client.apiUrl, maskBlob, `cps_inpaint_mask_${Date.now()}.png`, { skipCache: true }),
                ]);

                const profile = app.currentProfile?.();
                const gen = profile?.gen || {};
                const rawPrompt = String(promptInput.value || '').trim();
                const expanded = typeof app.resolveEditorPromptWithAt === 'function'
                    ? app.resolveEditorPromptWithAt(rawPrompt)
                    : { text: rawPrompt };
                const inpaintSlot = profile?.inpaintWorkflow?.rawJson
                    ? normalizeWorkflowInput(profile.inpaintWorkflow.rawJson)
                    : { ok: true, data: DEFAULT_INPAINT_WORKFLOW };
                const workflowData = inpaintSlot.ok ? inpaintSlot.data : DEFAULT_INPAINT_WORKFLOW;
                const seed = Math.floor(Math.random() * 2147483647);
                const ctx = buildPlaceholderContext({
                    positive: expanded.text || rawPrompt,
                    negative: imageItem.negative || '',
                    model: gen.model,
                    vae: gen.vae,
                    clip: gen.clip,
                    sampler: gen.sampler,
                    scheduler: gen.scheduler,
                    width: baseCanvas.width,
                    height: baseCanvas.height,
                    steps: gen.steps,
                    cfg: gen.cfg,
                    seed,
                    initImage: initUp.name,
                    maskImage: maskUp.name,
                    denoise: Number(denoiseInput.value) || 0.65,
                });
                const resolved = resolveWorkflow(workflowData, ctx, null, { fixLoraSyntax: profile?.fixLoraSyntax });
                const job = app.queue.enqueue(async (signal) => {
                    const submitted = await client.submitPrompt(resolved.workflow, { signal });
                    const hist = await client.waitForPrompt(submitted.promptId, { signal });
                    const outs = extractOutputImages(hist);
                    if (!outs.length) throw new Error('局部重绘未返回图片输出');
                    const blob = await client.getViewBlob(outs[0], { signal });
                    const thumbBlob = blob ? await createImageThumbnail(blob).catch(() => null) : null;
                    await addHistory({
                        id: makeId('hist'),
                        createdAt: Date.now(),
                        promptId: submitted.promptId,
                        profileName: profile?.name || '默认档案',
                        workflowName: profile?.inpaintWorkflow?.name || '内置局部重绘',
                        positive: expanded.text || rawPrompt,
                        negative: imageItem.negative || '',
                        seed,
                        source: 'inpaint',
                        taskType: 'inpaint',
                        images: [{ ...outs[0], blob, thumbBlob, mime: blob?.type || 'image/png' }],
                        status: 'success',
                    });
                    return { blob };
                }, { priority: TASK_PRIORITY.P0, source: 'inpaint', taskType: 'inpaint' });
                await job.promise;
                await app.reloadHistory?.().catch(() => {});
                toast('局部重绘已完成并写入历史画廊。', 'success');
                closeModal();
            } catch (error) {
                statusEl.textContent = `局部重绘失败：${formatComfyError(error)}`;
                btn.disabled = false;
            }
        }
    });
}

/* -------------------------------------------------------------------------- */
/* 4. Optional Upscale / FaceDetailer Runner                                  */
/* -------------------------------------------------------------------------- */

export function hasUpscaleDetailerConfigured(app) {
    const profile = app?.currentProfile?.();
    return Boolean(profile?.upscaleDetailerWorkflow?.rawJson && String(profile.upscaleDetailerWorkflow.rawJson).trim());
}

export async function runUpscaleDetailer(app, imageItem = {}) {
    const profile = app?.currentProfile?.();
    const slot = profile?.upscaleDetailerWorkflow;
    if (!slot?.rawJson) {
        toast('当前档案未配置「高清修复 / 修脸工作流」，请先在出图设置中导入。', 'warning');
        return { ok: false };
    }
    const parsed = normalizeWorkflowInput(slot.rawJson);
    if (!parsed.ok) {
        toast(`高清修复工作流 JSON 无效：${parsed.error}`, 'error');
        return { ok: false };
    }
    const client = app.ensureClient?.();
    if (!client) {
        toast('ComfyUI API 地址无效。', 'error');
        return { ok: false };
    }
    const srcBlob = await resolveImageBlob(imageItem);
    if (!(srcBlob instanceof Blob)) {
        toast('未找到可上传的原图数据。', 'warning');
        return { ok: false };
    }
    toast('已加入 P0 队列：正在执行高清修复 / 修脸…', 'info');
    try {
        const uploaded = await uploadImageToComfy(client.apiUrl, srcBlob, `cps_upscale_${Date.now()}.png`);
        const gen = profile?.gen || {};
        const seed = Math.floor(Math.random() * 2147483647);
        const ctx = buildPlaceholderContext({
            positive: imageItem.positive || '',
            negative: imageItem.negative || '',
            model: gen.model,
            vae: gen.vae,
            clip: gen.clip,
            sampler: gen.sampler,
            scheduler: gen.scheduler,
            width: gen.width,
            height: gen.height,
            steps: gen.steps,
            cfg: gen.cfg,
            seed,
            initImage: uploaded.name,
            refImage: uploaded.name,
            denoise: 0.4,
        });
        const resolved = resolveWorkflow(parsed.data, ctx, null, { fixLoraSyntax: profile?.fixLoraSyntax });
        const job = app.queue.enqueue(async (signal) => {
            const submitted = await client.submitPrompt(resolved.workflow, { signal });
            const hist = await client.waitForPrompt(submitted.promptId, { signal });
            const outs = extractOutputImages(hist);
            if (!outs.length) throw new Error('高清修复未返回图片输出');
            const blob = await client.getViewBlob(outs[0], { signal });
            const thumbBlob = blob ? await createImageThumbnail(blob).catch(() => null) : null;
            await addHistory({
                id: makeId('hist'),
                createdAt: Date.now(),
                promptId: submitted.promptId,
                profileName: profile?.name || '默认档案',
                workflowName: slot.name || '修脸/高清工作流',
                positive: imageItem.positive || '',
                negative: imageItem.negative || '',
                seed,
                source: 'upscale_detailer',
                taskType: 'refine',
                images: [{ ...outs[0], blob, thumbBlob, mime: blob?.type || 'image/png' }],
                status: 'success',
            });
            return { blob };
        }, { priority: TASK_PRIORITY.P0, source: 'upscale_detailer', taskType: 'refine' });
        await job.promise;
        await app.reloadHistory?.().catch(() => {});
        toast('修脸 / 高清修复已完成并写入历史画廊。', 'success');
        return { ok: true };
    } catch (error) {
        toast(`修脸 / 高清修复失败：${formatComfyError(error)}`, 'error');
        return { ok: false, error: error?.message || String(error) };
    }
}

/* -------------------------------------------------------------------------- */
/* 5. VLM Multimodal "以图建角 / 拆衣" Modal                                   */
/* -------------------------------------------------------------------------- */

export function openVlmImageBuilderModal(app) {
    if (!app) return;
    setMainStyleEnabled(true);
    const existing = document.getElementById('cps-vlm-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'cps-vlm-modal';
    modal.className = 'cps-v25-modal-overlay cps-dialog-overlay';
    modal.innerHTML = `
        <div class="cps-v25-modal-card cps-vlm-modal" role="dialog" aria-modal="true" aria-label="以图建角与拆衣">
            <div class="cps-v25-modal-header">
                <h3>🖼️ 以图建角 / 拆衣（VLM 识图）</h3>
                <button type="button" class="cps-icon-btn" data-vlm="close" aria-label="关闭">✕</button>
            </div>
            <div class="cps-vlm-body">
                <div class="cps-vlm-dropzone" data-vlm="dropzone">
                    <input type="file" accept="image/*" data-vlm="file" hidden />
                    <div class="cps-vlm-preview-wrap" data-vlm="preview-wrap">
                        <p>点击选择图片，或直接 <b>Ctrl+V</b> 粘贴参考图</p>
                    </div>
                </div>
                <div class="cps-vlm-options">
                    <label class="cps-checkbox"><input type="checkbox" data-vlm="save-char" checked /> <span>提取角色外貌并建角</span></label>
                    <label class="cps-checkbox"><input type="checkbox" data-vlm="save-outfit" checked /> <span>拆解服装并入服装库</span></label>
                    <label class="cps-checkbox"><input type="checkbox" data-vlm="save-ref" checked /> <span>同步存为角色封面与 FaceID 参考图</span></label>
                </div>
                <div class="cps-vlm-result" data-vlm="result" hidden>
                    <label class="cps-field">
                        <span>角色名</span>
                        <input type="text" class="cps-input" data-vlm="char-name" placeholder="角色名称" />
                    </label>
                    <div class="cps-vlm-grid2">
                        <label class="cps-field">
                            <span>世界观题材</span>
                            <select class="cps-select" data-vlm="world-theme">
                                ${CHARACTER_WORLD_THEMES.map((t) => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="cps-field">
                            <span>族裔分类</span>
                            <select class="cps-select" data-vlm="race">
                                ${CHARACTER_RACE_CATEGORIES.map((r) => `<option value="${r.id}">${escapeHtml(r.label)}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                    <label class="cps-field">
                        <span>外貌提示词（头面/五官/发质）</span>
                        <textarea rows="3" class="cps-textarea" data-vlm="appearance"></textarea>
                    </label>
                    <label class="cps-field">
                        <span>身材提示词（身高/体型/三围）</span>
                        <textarea rows="2" class="cps-textarea" data-vlm="body" placeholder="纯身材比例英文短语，不含头面与服装"></textarea>
                    </label>
                    <div class="cps-vlm-grid2">
                        <label class="cps-field">
                            <span>服装名称</span>
                            <input type="text" class="cps-input" data-vlm="outfit-name" placeholder="服装名称" />
                        </label>
                        <label class="cps-field">
                            <span>服装题材</span>
                            <select class="cps-select" data-vlm="outfit-theme">
                                ${OUTFIT_STYLE_THEMES.map((t) => `<option value="${t.id}">${escapeHtml(t.label)}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                    <label class="cps-field">
                        <span>服装提示词（纯净服装）</span>
                        <textarea rows="3" class="cps-textarea" data-vlm="outfit-prompt"></textarea>
                    </label>
                </div>
                <div class="cps-vlm-status" data-vlm="status">需要副 API 支持多模态视觉（image_url）</div>
                <div class="cps-modal-actions">
                    <button type="button" class="cps-btn" data-vlm="close">关闭</button>
                    <button type="button" class="cps-btn cps-btn-primary" data-vlm="analyze" disabled>🔍 开始识图提取</button>
                    <button type="button" class="cps-btn cps-btn-primary" data-vlm="commit" hidden>💾 入库保存</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const fileInput = modal.querySelector('[data-vlm="file"]');
    const dropzone = modal.querySelector('[data-vlm="dropzone"]');
    const previewWrap = modal.querySelector('[data-vlm="preview-wrap"]');
    const analyzeBtn = modal.querySelector('[data-vlm="analyze"]');
    const commitBtn = modal.querySelector('[data-vlm="commit"]');
    const resultBox = modal.querySelector('[data-vlm="result"]');
    const statusEl = modal.querySelector('[data-vlm="status"]');

    let currentBlob = null;
    let currentDataUrl = '';

    const setFile = async (blob) => {
        if (!blob) return;
        currentBlob = blob;
        currentDataUrl = await blobToDataUrl(blob);
        previewWrap.innerHTML = `<img src="${currentDataUrl}" alt="参考图预览" class="cps-vlm-preview-img" />`;
        analyzeBtn.disabled = false;
        statusEl.textContent = '已加载参考图，点击「开始识图提取」。';
    };

    const onPaste = (ev) => {
        const items = ev.clipboardData?.items || [];
        for (const item of items) {
            if (item.type && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) { setFile(file); break; }
            }
        }
    };
    document.addEventListener('paste', onPaste);

    const closeModal = () => {
        document.removeEventListener('paste', onPaste);
        modal.remove();
        syncMainStyleState();
    };

    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (file) setFile(file);
    });

    modal.addEventListener('click', async (ev) => {
        const btn = ev.target.closest('[data-vlm]');
        if (!btn) {
            if (ev.target === modal) closeModal();
            return;
        }
        const act = btn.getAttribute('data-vlm');
        if (act === 'close') { closeModal(); return; }
        if (act === 'analyze') {
            if (!currentDataUrl) return;
            analyzeBtn.disabled = true;
            statusEl.textContent = '正在调用多模态副 API 识别角色外貌与服装…';
            try {
                const style = typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss';
                const sysPrompt = String(getSettings?.()?.customPrompts?.['vlm:imageBuilder'] || '').trim() || COMFY_PROMPT_DEFAULTS['vlm:imageBuilder'];
                const res = await requestAiCompletion({
                    systemPrompt: sysPrompt,
                    userPrompt: `请将这张参考图拆解为「人物外貌 appearance」「身材 body」与「服装穿搭」三段英文提示词（风格：${style}），严格只返回 JSON。`,
                    featureKey: 'vlmVision',
                    images: [currentDataUrl],
                    stream: false,
                    temperature: 0.2,
                    maxTokens: 1600,
                });
                const rawText = String(res?.text || res || '').trim();
                const match = rawText.match(/\{[\s\S]*\}/);
                const parsed = JSON.parse(match ? match[0] : rawText);
                modal.querySelector('[data-vlm="char-name"]').value = parsed.characterName || '识图角色';
                modal.querySelector('[data-vlm="world-theme"]').value = parsed.worldTheme || 'modern';
                modal.querySelector('[data-vlm="race"]').value = parsed.raceCategory || 'east_asian';
                modal.querySelector('[data-vlm="appearance"]').value = parsed.appearance || '';
                modal.querySelector('[data-vlm="body"]').value = parsed.body || '';
                modal.querySelector('[data-vlm="outfit-name"]').value = parsed.outfitName || '识图穿搭';
                modal.querySelector('[data-vlm="outfit-theme"]').value = parsed.outfitStyleTheme || 'modern';
                modal.querySelector('[data-vlm="outfit-prompt"]').value = parsed.outfitPrompt || '';
                resultBox.hidden = false;
                commitBtn.hidden = false;
                statusEl.textContent = '识图完成！可微调后点击「入库保存」。';
            } catch (error) {
                statusEl.textContent = `识图失败（请确认副 API 支持视觉多模态）：${error?.message || error}`;
            } finally {
                analyzeBtn.disabled = false;
            }
            return;
        }
        if (act === 'commit') {
            const doChar = modal.querySelector('[data-vlm="save-char"]').checked;
            const doOutfit = modal.querySelector('[data-vlm="save-outfit"]').checked;
            const doRef = modal.querySelector('[data-vlm="save-ref"]').checked;
            const style = typeof app.directorStyle === 'function' ? app.directorStyle() : 'moss';
            const now = new Date().toISOString();
            const thumbBlob = currentBlob ? await createImageThumbnail(currentBlob).catch(() => null) : null;
            let savedOutfitId = '';
            const charName = String(modal.querySelector('[data-vlm="char-name"]').value || '').trim() || '识图角色';
            const outfitName = String(modal.querySelector('[data-vlm="outfit-name"]').value || '').trim() || '识图穿搭';
            const outfitPrompt = String(modal.querySelector('[data-vlm="outfit-prompt"]').value || '').trim();

            if (doOutfit && outfitPrompt) {
                const outfitRec = normalizeOutfit({
                    id: makeId('outfit'),
                    name: outfitName,
                    aliases: enforceBilingualAliases([outfitName], outfitName),
                    category: classifyOutfitPart(`${outfitName} ${outfitPrompt}`),
                    styleTheme: modal.querySelector('[data-vlm="outfit-theme"]').value || 'modern',
                    style,
                    prompt: outfitPrompt,
                    sourceType: 'vlm',
                    sourceName: 'VLM 识图拆衣',
                    sourceCharacterName: doChar ? charName : '',
                    previewBlob: doRef ? currentBlob : null,
                    previewThumbBlob: doRef ? thumbBlob : null,
                    createdAt: now,
                    updatedAt: now,
                });
                await saveOutfit(outfitRec);
                savedOutfitId = outfitRec.id;
            }
            if (doChar) {
                const charRec = normalizeCharacter({
                    id: makeWardrobeId('char'),
                    name: charName,
                    aliases: enforceBilingualAliases([charName], charName),
                    worldTheme: modal.querySelector('[data-vlm="world-theme"]').value || 'modern',
                    raceCategory: modal.querySelector('[data-vlm="race"]').value || 'east_asian',
                    style,
                    appearance: String(modal.querySelector('[data-vlm="appearance"]').value || '').trim(),
                    body: String(modal.querySelector('[data-vlm="body"]').value || '').trim(),
                    sourceType: 'vlm',
                    sourceName: 'VLM 以图建角',
                    recommendedOutfitIds: savedOutfitId ? [savedOutfitId] : [],
                    currentOutfitId: savedOutfitId || '',
                    coverBlob: doRef ? currentBlob : null,
                    coverThumbBlob: doRef ? thumbBlob : null,
                    refImageBlob: doRef ? currentBlob : null,
                    refImageThumbBlob: doRef ? thumbBlob : null,
                    refParams: { ...DEFAULT_CHARACTER_REF_PARAMS },
                    createdAt: now,
                    updatedAt: now,
                });
                await saveCharacter(charRec);
            }
            await app.reloadWardrobeData?.().catch(() => {});
            app.renderWardrobe?.();
            toast('以图建角 / 拆衣已入库保存。', 'success');
            closeModal();
        }
    });
}

/* -------------------------------------------------------------------------- */
/* 6. RP Draggable Floating Ball + Light Panel (NO progress bar, NO TTS)      */
/* -------------------------------------------------------------------------- */

function resolveRpPresentCharacters(app) {
    const out = [];
    const seen = new Set();
    let location = '';
    const outfits = Array.isArray(app?.outfits) ? app.outfits : [];
    const chars = Array.isArray(app?.characters) ? app.characters : [];
    // R8.1: only a wardrobe record matched by currentOutfitId is safe to expand as @服装名.
    const outfitRecForChar = (name) => {
        const rec = chars.find((c) => c?.name === name);
        if (!rec?.currentOutfitId) return null;
        return outfits.find((o) => o.id === rec.currentOutfitId) || null;
    };
    const outfitNameForChar = (name) => String(outfitRecForChar(name)?.name || '').trim();
    try {
        const snap = typeof globalThis.__ubStoryContextSnapshot === 'function' ? globalThis.__ubStoryContextSnapshot() : null;
        if (snap && typeof snap === 'object') {
            location = String(snap.location || snap.scene || '').trim();
            const list = Array.isArray(snap.presentCharacters) ? snap.presentCharacters : [];
            for (const item of list) {
                const name = String(typeof item === 'string' ? item : (item?.name || '')).trim();
                if (!name || seen.has(name)) continue;
                seen.add(name);
                const outfitHint = String(
                    (typeof item === 'object' ? (item?.outfit || item?.clothing || item?.wearing || item?.currentOutfit) : '')
                    || outfitNameForChar(name)
                    || '',
                ).trim();
                const matchedOutfit = outfitRecForChar(name);
                out.push({
                    name,
                    outfitHint,
                    outfitName: String(matchedOutfit?.name || '').trim(),
                    outfitId: String(matchedOutfit?.id || ''),
                });
            }
        }
    } catch { /* ignore snapshot errors */ }

    if (!out.length) {
        const cardInfo = (() => {
            try { return getActiveStCardInfo?.() || {}; } catch { return {}; }
        })();
        const cardKey = String(cardInfo.cardKey || '').trim();
        const bound = cardKey
            ? chars.filter((c) => characterBoundCardKey(c) === cardKey)
            : chars;
        for (const c of bound.slice(0, 6)) {
            const name = String(c?.name || '').trim();
            if (!name || seen.has(name)) continue;
            seen.add(name);
            const matchedOutfit = c.currentOutfitId
                ? outfits.find((o) => o.id === c.currentOutfitId) || null
                : null;
            const outfitName = String(matchedOutfit?.name || '').trim();
            out.push({ name, outfitHint: outfitName, outfitName, outfitId: String(matchedOutfit?.id || '') });
        }
        if (!out.length && cardInfo.cardName) {
            const cardName = String(cardInfo.cardName).trim();
            if (cardName) out.push({ name: cardName, outfitHint: '' });
        }
    }
    return { characters: out.slice(0, 6), location };
}

/** R8.1: latest AI floor that can go through the illustration/comic pipeline. */
function findLatestRpStoryMessageId(app) {
    try {
        if (typeof app?.findLatestIllustratableMessageId === 'function') {
            const id = Number(app.findLatestIllustratableMessageId({ manual: true }));
            if (Number.isInteger(id) && id >= 0) return id;
        }
    } catch { /* fall through to local scan */ }
    try {
        const ctx = typeof SillyTavern !== 'undefined' && SillyTavern?.getContext ? SillyTavern.getContext() : null;
        const chat = ctx?.chat || [];
        for (let i = chat.length - 1; i >= 0; i -= 1) {
            const m = chat[i];
            if (!m || m.is_user || m.is_system) continue;
            if (!String(m.mes || '').trim()) continue;
            return i;
        }
    } catch { /* ignore */ }
    return -1;
}

/** R8.1: RP float comic menu (4/6/8/10 panels or open the current floor in the comic workshop). */
function openRpComicMenu(anchorBtn, curApp) {
    document.querySelectorAll('.cps-comic-quick-menu').forEach((n) => n.remove());
    const menu = document.createElement('div');
    menu.className = 'cps-comic-quick-menu cps-rp-comic-menu';
    menu.innerHTML = `
        <button type="button" data-rp-comic-quick="4">🎬 4 格漫画</button>
        <button type="button" data-rp-comic-quick="6">🎬 6 格漫画</button>
        <button type="button" data-rp-comic-quick="8">🎬 8 格漫画</button>
        <button type="button" data-rp-comic-quick="10">🎬 10 格漫画</button>
        <button type="button" data-rp-comic-quick="workshop">🛠 送入漫画工坊</button>`;
    const rect = anchorBtn?.getBoundingClientRect?.() || { left: 60, top: 80, height: 24, bottom: 104 };
    menu.style.position = 'fixed';
    menu.style.zIndex = '100060';
    menu.style.left = '8px';
    menu.style.top = '8px';
    const closeMenu = () => menu.remove();
    menu.addEventListener('click', async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const q = ev.target.closest('[data-rp-comic-quick]');
        if (!q) return;
        const val = q.dataset.rpComicQuick;
        closeMenu();
        const latestMesId = findLatestRpStoryMessageId(curApp);
        if (latestMesId < 0) {
            toast('当前聊天没有可拍摄的 AI 剧情楼层', 'warning');
            return;
        }
        if (val === 'workshop') {
            try {
                if (typeof curApp?.open === 'function') await curApp.open('comic');
            } catch { /* ignore open errors */ }
            if (typeof curApp?.openMessageInComicWorkshop === 'function') {
                curApp.openMessageInComicWorkshop(latestMesId);
            }
            return;
        }
        if (typeof curApp?.triggerComicForMessage === 'function') {
            curApp.triggerComicForMessage(latestMesId, { panelCount: Number(val) || 4, forceRender: true })
                .catch((err) => toast(`漫画生成失败：${formatComfyError(err)}`, 'error'));
        }
    });
    document.body.appendChild(menu);
    // R8.2: measure real height after mounting; flip upward near the bottom edge and clamp horizontally.
    const menuRect = menu.getBoundingClientRect();
    const menuW = menuRect.width || 196;
    const menuH = menuRect.height || 180;
    const anchorBottom = rect.bottom || (rect.top + 24);
    const openUp = anchorBottom + 6 + menuH > window.innerHeight - 8;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left))}px`;
    menu.style.top = `${Math.max(8, openUp ? rect.top - menuH - 6 : anchorBottom + 6)}px`;
    setTimeout(() => {
        const off = (ev) => {
            if (!menu.contains(ev.target)) {
                closeMenu();
                document.removeEventListener('pointerdown', off, true);
            }
        };
        document.addEventListener('pointerdown', off, true);
    }, 0);
}

function clampRpCoords(x, y, width, height) {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const pad = 8;
    const maxX = Math.max(pad, vw - Math.max(44, width) - pad);
    const maxY = Math.max(pad, vh - Math.max(44, height) - pad);
    return {
        x: Math.round(Math.max(pad, Math.min(maxX, x))),
        y: Math.round(Math.max(pad, Math.min(maxY, y))),
    };
}

let rpFloatRuntimeCollapsed = true;

export function removeRpFloatWindow() {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('#cps-rp-float, .cps-rp-float').forEach((el) => el.remove());
}

export function renderRpFloatWindow(app) {
    const existing = document.getElementById('cps-rp-float');
    const cfg = getRpFloatWindowSettings();
    if (!cfg.enabled) {
        removeRpFloatWindow();
        return;
    }
    const collapsedNow = rpFloatRuntimeCollapsed === true;
    const host = existing || document.createElement('div');
    host.id = 'cps-rp-float';
    const isLight = app?.uiState?.()?.theme === 'light' || document.body?.classList?.contains('cps-light-theme');
    host.className = `cps-rp-float is-${cfg.position || 'right'}${collapsedNow ? ' is-collapsed' : ' is-expanded'}${isLight ? ' is-light' : ''}`;
    host.style.opacity = String(cfg.opacity ?? 0.92);

    const dynCfg = getDynamicStateSettings();
    const { characters: presentChars } = resolveRpPresentCharacters(app);
    const profiles = Object.values(getProfiles() || {});
    const activeProfileId = getSettings()?.activeProfileId || '';
    const workspaces = getWorldWorkspaces();
    const activeWsId = getActiveWorldWorkspace()?.id || '';

    if (collapsedNow) {
        host.innerHTML = `<button type="button" class="cps-rp-float-ball" data-rp="expand" title="展开跑团绘图轻浮窗（可拖动到屏幕任意位置）" aria-label="展开跑团绘图轻浮窗">🎨${dynCfg.enabled ? '<span class="cps-rp-dyn-dot" title="动态状态叠加已开启"></span>' : ''}</button>`;
    } else {
        host.innerHTML = `
            <div class="cps-rp-float-card">
                <div class="cps-rp-float-head" data-rp-drag-handle="1" title="按住拖动位置">
                    <span>🎨 跑团快捷面板</span>
                    <button type="button" class="cps-icon-btn" data-rp="collapse" title="收起为悬浮球" aria-label="收起">—</button>
                </div>
                <div class="cps-rp-float-body">
                    <div class="cps-rp-float-row">
                        <span class="cps-rp-label">在场角色</span>
                        <div class="cps-rp-chips">
                            ${presentChars.length
                                ? presentChars.map((c) => `<button type="button" class="cps-rp-char-pill" data-rp="snap-char" data-name="${escapeHtml(c.name)}" data-outfit="${escapeHtml(c.outfitName || '')}" title="${escapeHtml(c.outfitHint ? `当前穿着：${c.outfitHint}（点击单拍）` : `点击单拍 ${c.name}`)}"><b>${escapeHtml(c.name)}</b>${c.outfitHint ? `<small>${escapeHtml(c.outfitHint.slice(0, 12))}</small>` : ''}</button>`).join('')
                                : '<span class="cps-muted">暂无在场角色</span>'}
                        </div>
                    </div>
                    <div class="cps-rp-float-actions">
                        <button type="button" class="cps-btn cps-btn-xs cps-btn-primary" data-rp="snap-scene">📸 拍当前场景</button>
                        <button type="button" class="cps-btn cps-btn-xs" data-rp="illust-3">🖼️ 补3张插图</button>
                        <button type="button" class="cps-btn cps-btn-xs" data-rp="comic-menu">🎬 生成漫画</button>
                        <button type="button" class="cps-btn cps-btn-xs${dynCfg.enabled ? ' is-active' : ''}" data-rp="toggle-dyn">${dynCfg.enabled ? '✨ 动态:开' : '✨ 动态:关'}</button>
                        <button type="button" class="cps-btn cps-btn-xs" data-rp="free-vram">🧹 释显存</button>
                        <button type="button" class="cps-btn cps-btn-xs" data-rp="open-studio">打开工作台</button>
                    </div>
                    <div class="cps-rp-float-selects">
                        <label class="cps-rp-float-row">
                            <span class="cps-rp-label">画风档案</span>
                            <select class="cps-select cps-select-sm" data-rp="profile">
                                ${profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === activeProfileId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                            </select>
                        </label>
                        <label class="cps-rp-float-row">
                            <span class="cps-rp-label">世界观套件</span>
                            <select class="cps-select cps-select-sm" data-rp="workspace">
                                <option value="">未指定套件</option>
                                ${workspaces.map((ws) => `<option value="${escapeHtml(ws.id)}" ${ws.id === activeWsId ? 'selected' : ''}>${escapeHtml(ws.name)}</option>`).join('')}
                            </select>
                        </label>
                    </div>
                </div>
            </div>
        `;
    }

    if (!existing) {
        document.body.appendChild(host);
    }

    // Position host using persisted (x, y) or default edge anchor, clamped within viewport
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const rect = host.getBoundingClientRect();
    const w = rect.width || (collapsedNow ? 44 : 268);
    const h = rect.height || (collapsedNow ? 44 : 240);
    let targetX = cfg.x;
    let targetY = cfg.y;
    if (targetX === null || targetY === null) {
        targetX = cfg.position === 'left' ? 14 : (vw - w - 14);
        targetY = Math.max(64, vh - h - 72);
    }
    const clamped = clampRpCoords(targetX, targetY, w, h);
    host.style.left = `${clamped.x}px`;
    host.style.top = `${clamped.y}px`;
    host.style.right = 'auto';
    host.style.bottom = 'auto';

    host._cpsApp = app;

    if (!host._cpsRpBound) {
        host._cpsRpBound = true;
        let dragState = null;
        let suppressNextClick = false;

        host.addEventListener('pointerdown', (ev) => {
            if (ev.button !== undefined && ev.button !== 0) return;
            const handle = ev.target.closest('.cps-rp-float-ball, [data-rp-drag-handle]');
            if (!handle || ev.target.closest('[data-rp="collapse"]')) return;
            const r = host.getBoundingClientRect();
            dragState = {
                pointerId: ev.pointerId,
                startX: ev.clientX,
                startY: ev.clientY,
                origLeft: r.left,
                origTop: r.top,
                width: r.width,
                height: r.height,
                moved: false,
            };
            try { handle.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
        });

        host.addEventListener('pointermove', (ev) => {
            if (!dragState || ev.pointerId !== dragState.pointerId) return;
            const dx = ev.clientX - dragState.startX;
            const dy = ev.clientY - dragState.startY;
            if (!dragState.moved && Math.hypot(dx, dy) > 5) {
                dragState.moved = true;
                host.classList.add('is-dragging');
            }
            if (!dragState.moved) return;
            ev.preventDefault();
            const pos = clampRpCoords(dragState.origLeft + dx, dragState.origTop + dy, dragState.width, dragState.height);
            host.style.left = `${pos.x}px`;
            host.style.top = `${pos.y}px`;
        });

        const finishDrag = (ev) => {
            if (!dragState || ev.pointerId !== dragState.pointerId) return;
            const wasMoved = dragState.moved;
            host.classList.remove('is-dragging');
            if (wasMoved) {
                suppressNextClick = true;
                setTimeout(() => { suppressNextClick = false; }, 120);
                const r = host.getBoundingClientRect();
                const pos = clampRpCoords(r.left, r.top, r.width, r.height);
                saveRpFloatWindowSettings({ x: pos.x, y: pos.y });
            }
            dragState = null;
        };
        host.addEventListener('pointerup', finishDrag);
        host.addEventListener('pointercancel', finishDrag);

        host.addEventListener('click', async (ev) => {
            if (suppressNextClick) {
                ev.preventDefault();
                ev.stopPropagation();
                return;
            }
            const curApp = host._cpsApp;
            const btn = ev.target.closest('[data-rp]');
            if (!btn) return;
            const act = btn.getAttribute('data-rp');
            if (act === 'collapse') {
                const r = host.getBoundingClientRect();
                rpFloatRuntimeCollapsed = true;
                saveRpFloatWindowSettings({ x: Math.round(r.left), y: Math.round(r.top) });
                renderRpFloatWindow(curApp);
                return;
            }
            if (act === 'expand') {
                const r = host.getBoundingClientRect();
                rpFloatRuntimeCollapsed = false;
                saveRpFloatWindowSettings({ x: Math.round(r.left), y: Math.round(r.top) });
                renderRpFloatWindow(curApp);
                return;
            }
            if (act === 'toggle-dyn') {
                const cur = getDynamicStateSettings();
                saveDynamicStateSettings({ enabled: !cur.enabled });
                renderRpFloatWindow(curApp);
                toast(!cur.enabled ? '已开启动态状态叠加' : '已关闭动态状态叠加', 'info');
                return;
            }
            if (act === 'free-vram') {
                await handleManualFreeVram(curApp, { silent: false });
                return;
            }
            if (act === 'open-studio') {
                curApp?.open?.();
                return;
            }
            if (act === 'snap-scene') {
                // R8.1: snap the latest valid AI story floor through the real storyboard illustration pipeline.
                const latestMesId = findLatestRpStoryMessageId(curApp);
                if (latestMesId < 0) {
                    toast('当前聊天没有可拍摄的 AI 剧情楼层', 'warning');
                    return;
                }
                if (typeof curApp?.triggerChatIllustrationForMessage === 'function') {
                    curApp.triggerChatIllustrationForMessage(latestMesId, { forceCount: 1, append: true, manual: true, forceRender: true })
                        .catch((err) => toast(`出图失败：${formatComfyError(err)}`, 'error'));
                }
                return;
            }
            if (act === 'illust-3') {
                const latestMesId = findLatestRpStoryMessageId(curApp);
                if (latestMesId < 0) {
                    toast('当前聊天没有可拍摄的 AI 剧情楼层', 'warning');
                    return;
                }
                if (typeof curApp?.triggerChatIllustrationForMessage === 'function') {
                    curApp.triggerChatIllustrationForMessage(latestMesId, { forceCount: 3, append: true, manual: true, forceRender: true })
                        .catch((err) => toast(`出图失败：${formatComfyError(err)}`, 'error'));
                }
                return;
            }
            if (act === 'comic-menu') {
                openRpComicMenu(btn, curApp);
                return;
            }
            if (act === 'snap-char') {
                const name = btn.getAttribute('data-name') || '';
                const outfitName = btn.getAttribute('data-outfit') || '';
                if (!name) return;
                // R8.1: only wardrobe-matched currentOutfitId is expanded as @服装名 (never raw Chinese outfit hint).
                const prompt = [`@${name}`, outfitName ? `@${outfitName}` : ''].filter(Boolean).join(', ');
                toast(`正在为 ${name} 单拍…`, 'info');
                if (typeof curApp?.generate === 'function') {
                    curApp.generate({ overridePositive: prompt, source: 'rp_float', priority: TASK_PRIORITY.P1 })
                        .catch((err) => toast(`出图失败：${formatComfyError(err)}`, 'error'));
                }
            }
        });
        host.addEventListener('change', async (ev) => {
            const curApp = host._cpsApp;
            const profSel = ev.target.closest('[data-rp="profile"]');
            if (profSel) {
                const pid = profSel.value;
                if (pid && typeof curApp?.switchProfile === 'function') {
                    await curApp.switchProfile(pid, { silent: false }).catch(() => {});
                    renderRpFloatWindow(curApp);
                }
                return;
            }
            const wsSel = ev.target.closest('[data-rp="workspace"]');
            if (wsSel) {
                const wsId = wsSel.value;
                if (wsId) {
                    await applyWorldWorkspace(curApp, wsId, { silent: false });
                } else {
                    setActiveWorkspaceId('');
                    renderRpFloatWindow(curApp);
                }
            }
        });
        if (typeof window !== 'undefined' && !window._cpsRpResizeBound) {
            window._cpsRpResizeBound = true;
            window.addEventListener('resize', () => {
                const el = document.getElementById('cps-rp-float');
                if (!el) return;
                const r = el.getBoundingClientRect();
                const pos = clampRpCoords(r.left, r.top, r.width, r.height);
                el.style.left = `${pos.x}px`;
                el.style.top = `${pos.y}px`;
            });
            const onStoryContextUpdated = () => {
                const el = document.getElementById('cps-rp-float');
                if (el && el._cpsApp) renderRpFloatWindow(el._cpsApp);
            };
            window.addEventListener('ub:story-context-updated', onStoryContextUpdated);
            try {
                if (window.parent && window.parent !== window) {
                    window.parent.addEventListener('ub:story-context-updated', onStoryContextUpdated);
                }
            } catch { /* ignore cross-origin parent */ }
        }
    }
}

/* -------------------------------------------------------------------------- */
/* 7. Prompt X-Ray Source Highlighter                                         */
/* -------------------------------------------------------------------------- */

export { resolveImageBlob };

export function buildPromptXRayHtml(segments = [], { interactive = false, disabledIndices = [] } = {}) {
    const list = Array.isArray(segments) ? segments.filter((s) => s && String(s.text || '').trim()) : [];
    if (!list.length) return '';
    const disabledSet = new Set(Array.isArray(disabledIndices) ? disabledIndices.map(Number) : []);
    const chips = list.map((seg, idx) => {
        const isDisabled = disabledSet.has(idx);
        const tag = interactive ? 'button' : 'span';
        const attrs = interactive
            ? `type="button" data-xray-toggle="${idx}" aria-pressed="${isDisabled ? 'false' : 'true'}"`
            : `data-xray-idx="${idx}"`;
        return `
            <${tag} class="cps-xray-chip is-${escapeHtml(seg.kind || 'base')}${isDisabled ? ' is-disabled' : ''}" ${attrs} title="${escapeHtml((seg.label || seg.kind || '') + (interactive ? '（点击启用/屏蔽此片段）' : ''))}">
                <b>${escapeHtml(seg.label || seg.kind || '片段')}</b>
                <span>${escapeHtml(String(seg.text || '').slice(0, 72))}${String(seg.text || '').length > 72 ? '…' : ''}</span>
            </${tag}>`;
    }).join('');
    const regenBar = interactive
        ? `<div class="cps-xray-actions"><span class="cps-meta">点击任意色块可临时屏蔽/恢复该段来源</span><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-xray-regen="1"><i class="fa-solid fa-rotate-right"></i>按勾选片段同种子重绘</button></div>`
        : '';
    return `<div class="cps-xray-bar" role="region" aria-label="Prompt X-Ray 来源透视">${chips}</div>${regenBar}`;
}
