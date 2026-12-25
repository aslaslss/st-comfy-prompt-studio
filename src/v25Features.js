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
    CHARACTER_WORLD_THEMES,
    CHARACTER_RACE_CATEGORIES,
    OUTFIT_STYLE_THEMES,
} from './wardrobe.js';
import { enforceBilingualAliases } from './atKeywordEngine.js';
import { requestAiCompletion } from './stIntegration.js';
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

export async function applyWorldWorkspaceForCard(app, cardKey) {
    const key = String(cardKey || '').trim();
    if (!key) return null;
    const workspaces = getWorldWorkspaces();
    const matched = workspaces.find((ws) => Array.isArray(ws.boundCards) && ws.boundCards.includes(key));
    if (!matched) return null;
    return applyWorldWorkspace(app, matched.id, { silent: true });
}

/* -------------------------------------------------------------------------- */
/* 3. Lightbox Canvas Inpaint Modal                                           */
/* -------------------------------------------------------------------------- */

export function openInpaintModal(app, imageItem = {}) {
    if (!app || !imageItem) return;
    const existing = document.getElementById('cps-inpaint-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'cps-inpaint-modal';
    modal.className = 'cps-modal-backdrop cps-inpaint-backdrop';
    modal.innerHTML = `
        <div class="cps-modal cps-inpaint-modal" role="dialog" aria-modal="true" aria-label="局部重绘">
            <div class="cps-modal-header">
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

    const loadImg = new Image();
    loadImg.crossOrigin = 'anonymous';
    loadImg.onload = () => {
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
            if (resolvedBlob instanceof Blob) {
                sourceUrl = URL.createObjectURL(resolvedBlob);
                revokeLater = true;
                loadImg.src = sourceUrl;
            } else {
                const fallbackSrc = imageItem.diskPath || imageItem.url || imageItem.src || '';
                if (fallbackSrc) loadImg.src = fallbackSrc;
            }
        }).catch(() => {
            const fallbackSrc = imageItem.diskPath || imageItem.url || imageItem.src || '';
            if (fallbackSrc) loadImg.src = fallbackSrc;
        });
    }

    const closeModal = () => {
        if (revokeLater && sourceUrl) URL.revokeObjectURL(sourceUrl);
        modal.remove();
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
    const existing = document.getElementById('cps-vlm-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'cps-vlm-modal';
    modal.className = 'cps-modal-backdrop';
    modal.innerHTML = `
        <div class="cps-modal cps-vlm-modal" role="dialog" aria-modal="true" aria-label="以图建角与拆衣">
            <div class="cps-modal-header">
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
                        <span>外貌提示词（人衣分离）</span>
                        <textarea rows="3" class="cps-textarea" data-vlm="appearance"></textarea>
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
                const sysPrompt = 'You are an expert visual prompt extractor for image generation. Output strictly valid JSON with keys: characterName (Chinese), worldTheme (modern|ancient|fantasy|scifi|campus|fanwork|other), raceCategory (east_asian|western|mixed_exotic|kemonomimi|monster_girl|fantasy_race|mecha_cyber|other), appearance (English visual prompt, person appearance ONLY without clothing), outfitName (Chinese), outfitStyleTheme (modern|ancient|campus|fantasy|formal|swim_home|nsfw), outfitPrompt (English clothing ONLY without person/pronouns).';
                const userMessages = [
                    { role: 'system', content: sysPrompt },
                    {
                        role: 'user',
                        content: [
                            { type: 'text', text: `请将这张参考图拆解为「人物外貌」与「服装穿搭」两段英文提示词（风格：${style}），严格只返回 JSON。` },
                            { type: 'image_url', image_url: { url: currentDataUrl } },
                        ],
                    },
                ];
                const res = await requestAiCompletion({
                    messages: userMessages,
                    taskType: 'extract',
                    expectJson: true,
                });
                const rawText = String(res?.text || res || '').trim();
                const match = rawText.match(/\{[\s\S]*\}/);
                const parsed = JSON.parse(match ? match[0] : rawText);
                modal.querySelector('[data-vlm="char-name"]').value = parsed.characterName || '识图角色';
                modal.querySelector('[data-vlm="world-theme"]').value = parsed.worldTheme || 'modern';
                modal.querySelector('[data-vlm="race"]').value = parsed.raceCategory || 'east_asian';
                modal.querySelector('[data-vlm="appearance"]').value = parsed.appearance || '';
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
/* 6. RP Floating Light Window (default OFF, NO progress bar, NO TTS)         */
/* -------------------------------------------------------------------------- */

export function renderRpFloatWindow(app) {
    const existing = document.getElementById('cps-rp-float');
    const cfg = getRpFloatWindowSettings();
    if (!cfg.enabled) {
        if (existing) existing.remove();
        return;
    }
    const host = existing || document.createElement('div');
    host.id = 'cps-rp-float';
    host.className = `cps-rp-float is-${cfg.position || 'right'}${cfg.collapsed ? ' is-collapsed' : ''}`;

    const dynCfg = getDynamicStateSettings();
    const snap = (() => {
        try { return typeof globalThis.__ubStoryContextSnapshot === 'function' ? globalThis.__ubStoryContextSnapshot() : null; } catch { return null; }
    })();
    const presentNames = Array.isArray(snap?.presentCharacters)
        ? snap.presentCharacters.map((c) => String(c?.name || c || '').trim()).filter(Boolean)
        : (app?.characters || []).slice(0, 4).map((c) => c.name);
    const profiles = Object.values(getProfiles() || {});
    const activeProfileId = getSettings()?.activeProfileId || '';

    if (cfg.collapsed) {
        host.innerHTML = `<button type="button" class="cps-rp-float-ball" data-rp="expand" title="展开跑团绘图轻浮窗">🎨</button>`;
    } else {
        host.innerHTML = `
            <div class="cps-rp-float-card">
                <div class="cps-rp-float-head">
                    <span>🎨 跑团轻浮窗</span>
                    <button type="button" class="cps-icon-btn" data-rp="collapse" title="收起为悬浮球">—</button>
                </div>
                <div class="cps-rp-float-body">
                    <div class="cps-rp-float-row">
                        <span class="cps-rp-label">在场角色</span>
                        <div class="cps-rp-chips">
                            ${presentNames.length
                                ? presentNames.slice(0, 5).map((n) => `<button type="button" class="cps-chip cps-chip-sm" data-rp="snap-char" data-name="${escapeHtml(n)}">${escapeHtml(n)}</button>`).join('')
                                : '<span class="cps-muted">暂无在场角色</span>'}
                        </div>
                    </div>
                    <div class="cps-rp-float-row">
                        <span class="cps-rp-label">画风档案</span>
                        <select class="cps-select cps-select-sm" data-rp="profile">
                            ${profiles.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === activeProfileId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-rp-float-actions">
                        <button type="button" class="cps-btn cps-btn-sm cps-btn-primary" data-rp="snap-scene">📸 拍当前场景</button>
                        <button type="button" class="cps-btn cps-btn-sm${dynCfg.enabled ? ' is-active' : ''}" data-rp="toggle-dyn">${dynCfg.enabled ? '✨ 动态状态:开' : '✨ 动态状态:关'}</button>
                        <button type="button" class="cps-btn cps-btn-sm" data-rp="open-studio">打开工作台</button>
                    </div>
                </div>
            </div>
        `;
    }

    if (!existing) {
        host.addEventListener('click', async (ev) => {
            const btn = ev.target.closest('[data-rp]');
            if (!btn) return;
            const act = btn.getAttribute('data-rp');
            if (act === 'collapse') {
                saveRpFloatWindowSettings({ collapsed: true });
                renderRpFloatWindow(app);
                return;
            }
            if (act === 'expand') {
                saveRpFloatWindowSettings({ collapsed: false });
                renderRpFloatWindow(app);
                return;
            }
            if (act === 'toggle-dyn') {
                const cur = getDynamicStateSettings();
                saveDynamicStateSettings({ enabled: !cur.enabled });
                renderRpFloatWindow(app);
                toast(!cur.enabled ? '已开启动态状态叠加' : '已关闭动态状态叠加', 'info');
                return;
            }
            if (act === 'open-studio') {
                app?.open?.();
                return;
            }
            if (act === 'snap-scene') {
                const curSnap = typeof globalThis.__ubStoryContextSnapshot === 'function' ? globalThis.__ubStoryContextSnapshot() : null;
                const loc = String(curSnap?.location || curSnap?.scene || '').trim();
                const names = Array.isArray(curSnap?.presentCharacters)
                    ? curSnap.presentCharacters.map((c) => String(c?.name || '').trim()).filter(Boolean)
                    : [];
                const prompt = [...names.map((n) => `@${n}`), loc].filter(Boolean).join(', ');
                if (typeof app?.generate === 'function') {
                    app.generate({ overridePositive: prompt || undefined, source: 'rp_float', priority: TASK_PRIORITY.P1 })
                        .catch((err) => toast(`出图失败：${formatComfyError(err)}`, 'error'));
                }
                return;
            }
            if (act === 'snap-char') {
                const name = btn.getAttribute('data-name') || '';
                if (name && typeof app?.generate === 'function') {
                    app.generate({ overridePositive: `@${name}`, source: 'rp_float', priority: TASK_PRIORITY.P1 })
                        .catch((err) => toast(`出图失败：${formatComfyError(err)}`, 'error'));
                }
            }
        });
        host.addEventListener('change', async (ev) => {
            const sel = ev.target.closest('[data-rp="profile"]');
            if (!sel) return;
            const pid = sel.value;
            if (pid && typeof app?.switchProfile === 'function') {
                await app.switchProfile(pid, { silent: false }).catch(() => {});
                renderRpFloatWindow(app);
            }
        });
        document.body.appendChild(host);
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
