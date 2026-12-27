/**
 * Small DOM helpers shared by the main UI. Deliberately framework-free.
 */
import { setMainStyleEnabled, syncMainStyleState } from './styleManager.js';

let modalStack = [];
let toastStack = null;
let toastSeq = 0;

/** True on coarse-pointer / narrow touch viewports where auto-focus would pop the soft keyboard. */
export function isTouchViewport() {
    if (typeof window === 'undefined') return false;
    try {
        if (window.matchMedia?.('(pointer: coarse)')?.matches) return true;
    } catch {
        // ignore matchMedia quirks
    }
    return Number(window.innerWidth) <= 768;
}

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function debounce(fn, wait = 300) {
    let timer = null;
    const wrapped = (...args) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            fn(...args);
        }, wait);
    };
    wrapped.cancel = () => {
        if (timer) clearTimeout(timer);
        timer = null;
    };
    wrapped.flush = (...args) => {
        if (timer === null) return;
        clearTimeout(timer);
        timer = null;
        fn(...args);
    };
    return wrapped;
}

export function formatDateTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('zh-CN', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        }).format(date);
    } catch {
        return date.toLocaleString();
    }
}

export function formatRelativeTime(value) {
    const timestamp = new Date(value).getTime();
    if (!Number.isFinite(timestamp)) return '';
    const diff = Date.now() - timestamp;
    if (diff < 60_000) return '刚刚';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
    return formatDateTime(value);
}

export function formatDuration(ms) {
    const number = Number(ms);
    if (!Number.isFinite(number) || number < 0) return '';
    if (number < 1000) return `${Math.round(number)} ms`;
    const seconds = number / 1000;
    if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} 秒`;
    const minutes = Math.floor(seconds / 60);
    const rest = Math.round(seconds % 60);
    return `${minutes} 分 ${rest} 秒`;
}

export function clamp(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.max(min, Math.min(max, number));
}

export function getNested(object, path, fallback = undefined) {
    let value = object;
    for (const part of String(path).split('.')) {
        if (!value || typeof value !== 'object') return fallback;
        value = value[part];
    }
    return value === undefined ? fallback : value;
}

export function setNested(object, path, value) {
    const parts = String(path).split('.');
    let target = object;
    for (let index = 0; index < parts.length - 1; index += 1) {
        if (!target[parts[index]] || typeof target[parts[index]] !== 'object') {
            target[parts[index]] = {};
        }
        target = target[parts[index]];
    }
    target[parts[parts.length - 1]] = value;
    return object;
}

export function fileSafeName(name, fallback = 'file') {
    const value = String(name || '').trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, '_');
    return value.slice(0, 90) || fallback;
}

export function downloadBlob(fileName, blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadJson(fileName, object) {
    const text = JSON.stringify(object, null, 2);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    downloadBlob(fileName, blob);
    return text.length;
}

export function pickFile({ accept = '', multiple = false } = {}) {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.multiple = multiple;
        input.style.display = 'none';
        const cleanup = () => {
            setTimeout(() => input.remove(), 100);
        };
        input.addEventListener('change', () => {
            const files = Array.from(input.files || []);
            resolve(multiple ? files : (files[0] || null));
            cleanup();
        }, { once: true });
        document.body.appendChild(input);
        input.click();
        // If the user cancels, the change event never fires. Keep the input
        // hidden; it is harmless and a later dialog will create a fresh one.
    });
}

export function copyText(text) {
    const value = String(text ?? '');
    if (navigator.clipboard?.writeText) {
        return navigator.clipboard.writeText(value).then(() => true).catch(() => fallbackCopy(value));
    }
    return Promise.resolve(fallbackCopy(value));
}

function fallbackCopy(value) {
    try {
        const textarea = document.createElement('textarea');
        textarea.value = value;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        textarea.setAttribute('readonly', '');
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const ok = document.execCommand('copy');
        textarea.remove();
        return ok;
    } catch {
        return false;
    }
}

const TOAST_ICONS = {
    success: 'fa-circle-check',
    info: 'fa-circle-info',
    warning: 'fa-triangle-exclamation',
    error: 'fa-circle-xmark',
};

function ensureToastStack() {
    if (toastStack && document.body.contains(toastStack)) return toastStack;
    toastStack = document.createElement('div');
    toastStack.className = 'cps-toast-stack';
    toastStack.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastStack);
    return toastStack;
}

/**
 * @param {string} message
 * @param {'success'|'info'|'warning'|'error'} type
 * @param {{hint?: string, timeout?: number, title?: string}} options
 */
export function toast(message, type = 'info', options = {}) {
    const stack = ensureToastStack();
    const id = `cps_toast_${++toastSeq}`;
    const item = document.createElement('div');
    item.className = `cps-toast cps-toast-${type}`;
    item.id = id;
    const icon = type === 'error' ? 'fa-circle-xmark' : type === 'warning' ? 'fa-triangle-exclamation' : type === 'success' ? 'fa-circle-check' : 'fa-circle-info';
    const hasAction = Boolean(options.actionLabel && typeof options.onAction === 'function');
    item.innerHTML = `
        <i class="fa-solid ${icon} cps-toast-icon" aria-hidden="true"></i>
        <div class="cps-toast-main">
            ${options.title ? `<div class="cps-toast-title">${escapeHtml(options.title)}</div>` : ''}
            <div class="cps-toast-message"></div>
            ${options.hint ? `<div class="cps-toast-hint"></div>` : ''}
        </div>
        ${hasAction ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-toast-action">${escapeHtml(options.actionLabel)}</button>` : ''}
        <button type="button" class="cps-toast-close" aria-label="关闭提示"><i class="fa-solid fa-xmark"></i></button>`;
    item.querySelector('.cps-toast-message').textContent = String(message ?? '');
    if (options.hint) item.querySelector('.cps-toast-hint').textContent = options.hint;
    const remove = () => {
        if (!item.parentNode) return;
        item.classList.add('is-leaving');
        setTimeout(() => item.remove(), 180);
    };
    if (hasAction) {
        item.querySelector('.cps-toast-action')?.addEventListener('click', () => {
            try {
                options.onAction();
            } finally {
                remove();
            }
        });
    }
    item.querySelector('.cps-toast-close').addEventListener('click', remove);
    stack.appendChild(item);
    while (stack.children.length > 4) stack.firstElementChild?.remove();
    const timeout = options.duration ?? options.timeout ?? (type === 'error' ? 8000 : type === 'warning' ? 6000 : 4000);
    if (timeout > 0) setTimeout(remove, timeout);
    return remove;
}

/**
 * Opens a dialog. `body` and `footer` may be HTML strings or DOM nodes.
 * @returns {{overlay: HTMLElement, dialog: HTMLElement, body: HTMLElement, footer: HTMLElement, close: () => void, setTitle: (title: string, subtitle?: string) => void}}
 */
export function openModal({
    title = '',
    subtitle = '',
    body = '',
    footer = '',
    wide = false,
    extraClass = '',
    closeOnBackdrop = true,
    onClose = null,
    labelledBy = '',
} = {}) {
    setMainStyleEnabled(true);
    const titleId = labelledBy || `cps_dialog_title_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const overlay = document.createElement('div');
    const isLight = document.body.classList.contains('cps-light-theme');
    overlay.className = `cps-dialog-overlay${isLight ? ' is-light' : ''}`;
    const dialog = document.createElement('div');
    dialog.className = `cps-dialog${wide ? ' is-wide' : ''} ${extraClass}`.trim();
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', titleId);
    overlay.appendChild(dialog);
    dialog.innerHTML = `
        <header class="cps-dialog-head">
            <div class="cps-dialog-title-wrap">
                <b class="cps-dialog-title" id="${escapeHtml(titleId)}">${escapeHtml(title)}</b>
                <span class="cps-dialog-subtitle">${escapeHtml(subtitle)}</span>
            </div>
            <button type="button" class="cps-icon-btn cps-dialog-close" aria-label="关闭"><i class="fa-solid fa-xmark"></i></button>
        </header>
        <div class="cps-dialog-body"></div>
        <footer class="cps-dialog-foot"></footer>`;
    const titleEl = dialog.querySelector('.cps-dialog-title');
    const subtitleEl = dialog.querySelector('.cps-dialog-subtitle');
    const bodyEl = dialog.querySelector('.cps-dialog-body');
    const footerEl = dialog.querySelector('.cps-dialog-foot');
    if (body instanceof Node) bodyEl.appendChild(body);
    else bodyEl.innerHTML = String(body ?? '');
    if (footer instanceof Node) footerEl.appendChild(footer);
    else footerEl.innerHTML = String(footer ?? '');
    footerEl.hidden = !String(footerEl.innerHTML).trim();

    let closed = false;
    const openedAt = Date.now();
    const close = () => {
        if (closed) return;
        closed = true;
        overlay.classList.add('is-leaving');
        modalStack = modalStack.filter((entry) => entry.overlay !== overlay);
        document.removeEventListener('keydown', onKeyDown, true);
        setTimeout(() => {
            overlay.remove();
            onClose?.();
            syncMainStyleState();
        }, 120);
    };
    const onKeyDown = (event) => {
        if (event.key !== 'Escape') return;
        const top = modalStack[modalStack.length - 1];
        if (top?.overlay !== overlay) return;
        event.preventDefault();
        event.stopPropagation();
        close();
    };
    dialog.querySelector('.cps-dialog-close').addEventListener('click', (event) => {
        event.stopPropagation();
        close();
    });
    if (closeOnBackdrop) {
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay && Date.now() - openedAt >= 180) close();
        });
    }
    overlay.dataset.modalId = `cps_modal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    document.body.appendChild(overlay);
    modalStack.push({ overlay });
    document.addEventListener('keydown', onKeyDown, true);
    requestAnimationFrame(() => {
        overlay.classList.add('is-ready');
        const focusTarget = dialog.querySelector('input:not([type="hidden"]), textarea, select, button');
        focusTarget?.focus?.();
    });
    return {
        overlay,
        dialog,
        body: bodyEl,
        footer: footerEl,
        close,
        setTitle: (nextTitle, nextSubtitle = '') => {
            titleEl.textContent = nextTitle;
            subtitleEl.textContent = nextSubtitle;
        },
    };
}

export function confirmDialog({
    title = '确认操作',
    message = '',
    confirmText = '确定',
    cancelText = '取消',
    danger = false,
} = {}) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const modal = openModal({
            title,
            body: `<div class="cps-dialog-text"></div>`,
            closeOnBackdrop: true,
            onClose: () => finish(false),
        });
        const text = modal.body.querySelector('.cps-dialog-text');
        text.textContent = message;
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = cancelText;
        cancel.addEventListener('click', () => {
            finish(false);
            modal.close();
        });
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = `cps-btn ${danger ? 'cps-btn-danger' : 'cps-btn-primary'}`;
        confirm.textContent = confirmText;
        confirm.addEventListener('click', () => {
            finish(true);
            modal.close();
        });
        actions.append(cancel, confirm);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    });
}

export function promptDialog({
    title = '输入',
    label = '',
    value = '',
    placeholder = '',
    multiline = false,
    confirmText = '确定',
    cancelText = '取消',
} = {}) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            resolve(result);
        };
        const modal = openModal({
            title,
            body: `
                <label class="cps-dialog-field">
                    ${label ? `<span>${escapeHtml(label)}</span>` : ''}
                    ${multiline
        ? `<textarea rows="4" class="cps-input" placeholder="${escapeHtml(placeholder)}"></textarea>`
        : `<input type="text" class="cps-input" placeholder="${escapeHtml(placeholder)}">`}
                </label>`,
            closeOnBackdrop: true,
            onClose: () => finish(null),
        });
        const input = modal.body.querySelector('input, textarea');
        input.value = String(value ?? '');
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = cancelText;
        cancel.addEventListener('click', () => {
            finish(null);
            modal.close();
        });
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'cps-btn cps-btn-primary';
        confirm.textContent = confirmText;
        const submit = () => {
            finish(input.value.trim());
            modal.close();
        };
        confirm.addEventListener('click', submit);
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !multiline && !event.isComposing) {
                event.preventDefault();
                submit();
            }
        });
        actions.append(cancel, confirm);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
        requestAnimationFrame(() => {
            if (isTouchViewport()) return;
            input.focus();
            if (!multiline) input.select?.();
        });
    });
}

export function progressBar(percent = 0) {
    const width = Math.max(0, Math.min(100, Number(percent) || 0));
    return `<div class="cps-progress-track"><div class="cps-progress-fill" style="width:${width.toFixed(1)}%"></div></div>`;
}

/**
 * Creates a lightweight thumbnail blob from an image blob using a native
 * Canvas (max width 320px, WebP/JPEG quality 0.78 → typically 20~40KB).
 * Returns `null` when the browser cannot decode the image or canvas is missing.
 *
 * @param {Blob} blob
 * @param {{maxWidth?: number, quality?: number, mime?: string}} options
 * @returns {Promise<Blob|null>}
 */
let defaultThumbOptions = { maxWidth: 320, quality: 0.78 };

export function setDefaultThumbnailOptions({ maxWidth, quality } = {}) {
    const w = Number(maxWidth);
    const q = Number(quality);
    if (Number.isFinite(w)) defaultThumbOptions.maxWidth = Math.max(200, Math.min(640, Math.round(w)));
    if (Number.isFinite(q)) defaultThumbOptions.quality = Math.max(0.5, Math.min(0.95, Math.round(q * 100) / 100));
    return { ...defaultThumbOptions };
}

export function getDefaultThumbnailOptions() {
    return { ...defaultThumbOptions };
}

export async function createImageThumbnail(blob, { maxWidth, quality, mime = 'image/webp' } = {}) {
    if (!blob || typeof document === 'undefined') return null;
    const effWidth = maxWidth !== undefined ? maxWidth : defaultThumbOptions.maxWidth;
    const effQuality = quality !== undefined ? quality : defaultThumbOptions.quality;
    const limit = Math.max(64, Number(effWidth) || 320);
    quality = Math.max(0.5, Math.min(0.95, Number(effQuality) || 0.78));
    let source = null;
    let releaseSource = () => {};
    try {
        if (typeof createImageBitmap === 'function') {
            source = await createImageBitmap(blob);
            releaseSource = () => {
                try {
                    source?.close?.();
                } catch {
                    // ignore
                }
            };
        } else {
            const url = URL.createObjectURL(blob);
            const img = await new Promise((resolve, reject) => {
                const element = new Image();
                element.onload = () => resolve(element);
                element.onerror = () => reject(new Error('图片解码失败'));
                element.src = url;
            });
            source = img;
            releaseSource = () => {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    // ignore
                }
            };
        }
        const sourceWidth = Number(source.width || source.naturalWidth) || 0;
        const sourceHeight = Number(source.height || source.naturalHeight) || 0;
        if (!sourceWidth || !sourceHeight) return null;
        const scale = Math.min(1, limit / sourceWidth);
        const width = Math.max(1, Math.round(sourceWidth * scale));
        const height = Math.max(1, Math.round(sourceHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) return null;
        context.drawImage(source, 0, 0, width, height);
        const toBlob = (type) => new Promise((resolve) => {
            try {
                canvas.toBlob((result) => resolve(result || null), type, quality);
            } catch {
                resolve(null);
            }
        });
        let output = await toBlob(mime);
        if (!output) output = await toBlob('image/jpeg');
        return output || null;
    } catch {
        return null;
    } finally {
        releaseSource();
    }
}

export async function blobToDataUrl(blob) {
    if (!blob) return null;
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('文件读取失败。'));
        reader.readAsDataURL(blob);
    });
}
