/**
 * Optional SillyTavern Disk Storage helper (v2.5.0)
 *
 * When `storage.persistImagesToDisk` is enabled, uploads generated images to
 * SillyTavern's `/api/images/upload` endpoint (under `comfy-studio` subfolder)
 * so IndexedDB only stores the lightweight URL + WebP thumbnail instead of
 * multi-megabyte full PNG blobs.
 */
import { getSTContext } from './stIntegration.js';

function blobToBase64Payload(blob) {
    return new Promise((resolve, reject) => {
        if (typeof FileReader !== 'function') {
            reject(new Error('FileReader 不可用'));
            return;
        }
        const reader = new FileReader();
        reader.onload = () => {
            const dataUrl = String(reader.result || '');
            const idx = dataUrl.indexOf(',');
            resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
        };
        reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
        reader.readAsDataURL(blob);
    });
}

function inferImageExt(blob, filename = '') {
    const m = String(filename || '').match(/\.([a-z0-9]{2,5})$/i);
    if (m) return m[1].toLowerCase();
    const mime = String(blob?.type || '').toLowerCase();
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
    return 'png';
}

export async function uploadImageToSillyTavernDisk(blob, {
    filename = '',
    subfolder = 'comfy-studio',
    fetchImpl = null,
} = {}) {
    if (!blob) return { ok: false, path: '', error: '缺少图片数据' };
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) return { ok: false, path: '', error: 'fetch 不可用' };
    try {
        const format = inferImageExt(blob, filename);
        const base64 = await blobToBase64Payload(blob);
        const ctx = getSTContext();
        const headers = {
            'Content-Type': 'application/json',
            ...(typeof ctx?.getRequestHeaders === 'function' ? ctx.getRequestHeaders() : {}),
        };
        const cleanBase = String(filename || `cps_${Date.now()}`).replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]+/g, '_');
        const response = await doFetch('/api/images/upload', {
            method: 'POST',
            headers,
            body: JSON.stringify({
                image: base64,
                format,
                ch_name: String(subfolder || 'comfy-studio'),
                filename: `${cleanBase}.${format}`,
            }),
        });
        if (!response.ok) {
            return { ok: false, path: '', error: `HTTP ${response.status}` };
        }
        const data = await response.json().catch(() => ({}));
        const path = String(data?.path || data?.url || '').trim();
        if (!path) return { ok: false, path: '', error: '服务端未返回文件路径' };
        return { ok: true, path, url: path };
    } catch (error) {
        return { ok: false, path: '', error: error?.message || String(error) };
    }
}

/**
 * Best-effort delete of a SillyTavern disk image (non-blocking; never throws).
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
export async function deleteImageFromSillyTavernDisk(diskPath, { fetchImpl = null } = {}) {
    const target = String(diskPath || '').trim();
    if (!target) return { ok: false, error: '空路径' };
    // Only attempt ST user-image endpoint paths; never touch arbitrary external URLs
    if (!/^(?:\/|\/user\/images\/|https?:\/\/[^/]+\/user\/images\/)/i.test(target)) {
        return { ok: false, error: '非本地落盘路径，跳过' };
    }
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) return { ok: false, error: 'fetch 不可用' };
    try {
        const ctx = getSTContext();
        const headers = {
            'Content-Type': 'application/json',
            ...(typeof ctx?.getRequestHeaders === 'function' ? ctx.getRequestHeaders() : {}),
        };
        const res = await doFetch('/api/images/delete', {
            method: 'POST',
            headers,
            body: JSON.stringify({ path: target }),
        }).catch(() => null);
        if (res && res.ok) return { ok: true };
        return { ok: false, error: res ? `HTTP ${res.status}` : '请求失败' };
    } catch (error) {
        return { ok: false, error: error?.message || String(error) };
    }
}

/**
 * Resolves a usable Blob for any history / lightbox image item.
 * Priority: in-memory `blob` -> `fetch(diskPath || url || src)` -> `thumbBlob` fallback.
 */
export async function resolveImageBlob(imageItem, { fetchImpl = null } = {}) {
    if (!imageItem || typeof imageItem !== 'object') return null;
    if (imageItem.blob instanceof Blob) return imageItem.blob;
    const recImg = imageItem.record?.images?.[0];
    if (recImg?.blob instanceof Blob) return recImg.blob;
    const path = String(
        imageItem.diskPath
        || recImg?.diskPath
        || imageItem.url
        || imageItem.src
        || '',
    ).trim();
    if (path) {
        const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
        if (doFetch) {
            try {
                const res = await doFetch(path);
                if (res?.ok) {
                    const blob = await res.blob();
                    if (blob instanceof Blob && blob.size > 0) return blob;
                }
            } catch {
                // fall through to thumbBlob if available
            }
        }
    }
    if (imageItem.thumbBlob instanceof Blob) return imageItem.thumbBlob;
    if (recImg?.thumbBlob instanceof Blob) return recImg.thumbBlob;
    return null;
}
