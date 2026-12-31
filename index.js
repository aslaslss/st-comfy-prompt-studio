/**
 * SillyTavern UI extension entry point.
 *
 * Lifecycle contract: manifest hooks (SillyTavern 1.18+) call onActivate,
 * onDisable and onClean. The extension never auto-opens the workbench and never
 * seeds a default tag library or example workflow.
 *
 * Host entry points:
 *  - #extensionsMenu  → "ComfyUI 全能提示词工作台"
 *  - #extensions_settings → a compact status card + open button
 */
import { createStudio, destroyStudio, getStudio } from './src/ui.js';
import { createBridgeApi, BRIDGE_API_VERSION } from './src/bridgeApi.js';
import {
    initSettings,
    clearSettings,
    getActiveProfile,
    getChatIllustrationSettings,
    getRpFloatWindowSettings,
    getDbSyncSettings,
} from './src/profileManager.js';
import { wipeDatabase, closeDatabase } from './src/db.js';
import { toast } from './src/uiKit.js';
import {
    ensureHostLiteStyle,
    removeHostLiteStyle,
    setMainStyleEnabled,
    syncMainStyleState,
} from './src/styleManager.js';

const MODULE_NAME = 'st-comfy-prompt-studio';
const MENU_ID = 'cps-menu-entry';
const MENU_CONTAINER_ID = 'cps-menu-container';
const SETTINGS_CARD_ID = 'cps-settings-card';
const APP_READY_EVENT = 'app_ready';

let initialized = false;
let active = false;
let menuRetryTimer = null;
let menuRetries = 0;
let appReadyHandler = null;
let documentReadyHandler = null;
let lazyTriggerHandler = null;
let lazyChatChangedHandler = null;
let suppressAutoBootOnce = false;
let lazyAcuBound = false;
let lazyAcuRetryTimer = null;
let idleBootHandle = null;
let idleWarmupTimer = null;
let idleWarmupIdleId = null;

function getContext() {
    try {
        if (typeof SillyTavern !== 'undefined' && SillyTavern?.getContext) {
            return SillyTavern.getContext();
        }
    } catch (error) {
        console.warn(`[${MODULE_NAME}] getContext failed`, error);
    }
    return null;
}

function ensureStudio() {
    return getStudio() || createStudio();
}

async function openWorkbench(tab = '') {
    if (!active) return;
    try {
        setMainStyleEnabled(true);
        const app = ensureStudio();
        await app.open(tab);
    } catch (error) {
        console.error(`[${MODULE_NAME}] open failed`, error);
        syncMainStyleState();
        toast(error?.message || String(error), 'error', { title: '无法打开提示词工作台' });
    }
}

function statusText() {
    const app = getStudio();
    if (app?.booted) {
        try {
            const profile = app.currentProfile();
            return profile ? `${profile.name}` : '尚未配置';
        } catch {
            return '尚未配置';
        }
    }
    try {
        const profile = getActiveProfile();
        return profile?.name ? `${profile.name}（待机）` : '待机 · 点开载入';
    } catch {
        return '待机 · 点开载入';
    }
}

function updateEntryStatus() {
    const text = statusText();
    const status = document.getElementById('cps-menu-status');
    if (status) status.textContent = text;
    const cardStatus = document.getElementById('cps-card-status');
    if (cardStatus) cardStatus.textContent = text ? `当前：${text}` : '';
    const profileEl = document.getElementById('cps-settings-profile');
    if (profileEl && !getStudio()?.booted) {
        try {
            const profile = getActiveProfile();
            profileEl.textContent = profile?.name || '尚未配置';
        } catch {
            // ignore
        }
    }
}

function ensureMenuEntry() {
    if (!active) return false;
    if (document.getElementById(MENU_ID)) return true;
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return false;
    const container = document.createElement('div');
    container.id = MENU_CONTAINER_ID;
    container.className = 'extension_container';
    const button = document.createElement('div');
    button.id = MENU_ID;
    button.className = 'menu_button menu_button_icon cps-menu-entry';
    button.setAttribute('role', 'button');
    button.setAttribute('tabindex', '0');
    button.title = '打开 ComfyUI 全能提示词工作台';
    button.innerHTML = `
        <i class="fa-solid fa-camera-retro" aria-hidden="true"></i>
        <span>ComfyUI 全能提示词工作台</span>
        <span class="cps-menu-status" id="cps-menu-status">待机 · 点开载入</span>`;
    button.addEventListener('click', () => {
        openWorkbench();
    });
    button.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openWorkbench();
        }
    });
    container.appendChild(button);
    menu.appendChild(container);
    return true;
}

function ensureSettingsCard() {
    if (!active) return false;
    if (document.getElementById(SETTINGS_CARD_ID)) return true;
    const container = document.getElementById('extensions_settings');
    if (!container) return false;
    const card = document.createElement('div');
    card.id = SETTINGS_CARD_ID;
    card.className = 'cps-settings-card';
    card.innerHTML = `
        <div class="cps-settings-card-head">
            <div>
                <b>ComfyUI 全能提示词工作台</b>
                <span id="cps-card-status" class="cps-settings-card-status">待机 · 点开载入</span>
            </div>
            <button type="button" class="menu_button cps-open-button" id="cps-open-button">
                <i class="fa-solid fa-up-right-from-square" aria-hidden="true"></i>
                <span>打开</span>
            </button>
        </div>
        <div class="cps-settings-card-grid">
            <div class="cps-settings-card-row">
                <span class="cps-settings-card-label">当前配置档</span>
                <span class="cps-settings-card-value" id="cps-settings-profile">尚未配置</span>
            </div>
            <div class="cps-settings-card-row">
                <span class="cps-settings-card-label">连接状态</span>
                <span class="cps-settings-card-value"><span class="cps-settings-card-dot" id="cps-settings-connection-dot"></span><span id="cps-settings-connection">待机省电模式</span></span>
            </div>
        </div>`;
    card.querySelector('#cps-open-button')?.addEventListener('click', () => openWorkbench());
    container.prepend(card);
    return true;
}

function scheduleIdleLazyBoot() {
    if (!active || idleBootHandle || getStudio()?.booted) return;
    const run = () => {
        idleBootHandle = null;
        if (!active || getStudio()?.booted) return;
        bootStatus().catch((error) => {
            console.warn(`[${MODULE_NAME}] lazy boot failed`, error);
        });
    };
    if (typeof requestIdleCallback === 'function') {
        idleBootHandle = requestIdleCallback(run, { timeout: 2500 });
    } else {
        idleBootHandle = setTimeout(run, 1200);
    }
}

function tryBindLazyAcuCallback() {
    if (!active || lazyAcuBound || getStudio()?.booted) return lazyAcuBound;
    const dbCfg = getDbSyncSettings?.() || {};
    if (dbCfg.enabled === false || dbCfg.autoSync === false) return false;
    const api = (typeof window !== 'undefined') && (window.AutoCardUpdaterAPI || window.AutoCardUpdaterAPI_V2 || window.SeseLedgerAPI);
    if (!api || typeof api.registerTableUpdateCallback !== 'function') return false;
    try {
        api.registerTableUpdateCallback(() => {
            if (!active) return;
            const latestCfg = getDbSyncSettings?.() || {};
            if (latestCfg.enabled === false || latestCfg.autoSync === false) return;
            if (getStudio()?.booted) return;
            bootStatus().then(() => {
                getStudio()?.maybeScheduleDbSyncForCurrentCard?.(120);
            }).catch(() => {});
        });
        lazyAcuBound = true;
        if (lazyAcuRetryTimer) {
            clearTimeout(lazyAcuRetryTimer);
            lazyAcuRetryTimer = null;
        }
        return true;
    } catch {
        return false;
    }
}

function getLatestAiMesId() {
    const ctx = getContext();
    const chat = ctx?.chat || [];
    for (let i = chat.length - 1; i >= 0; i -= 1) {
        if (chat[i] && !chat[i].is_user && String(chat[i].mes || '').trim()) return i;
    }
    return -1;
}

function isAutoIllustrationMode() {
    const cfg = getChatIllustrationSettings?.() || {};
    return cfg.enabled === true && (cfg.triggerMode === 'auto' || cfg.triggerMode === 'auto_comic');
}

function bindLazyHostTriggers() {
    if (!active) return;
    const chatIllustOn = Boolean(getChatIllustrationSettings?.()?.enabled);
    const chatAutoOn = isAutoIllustrationMode();
    const rpFloatOn = Boolean(getRpFloatWindowSettings?.()?.enabled);
    const dbCfg = getDbSyncSettings?.() || {};
    const dbAutoSyncOn = dbCfg.enabled !== false && dbCfg.autoSync !== false;
    if (rpFloatOn) {
        scheduleIdleLazyBoot();
        return;
    }
    if (dbAutoSyncOn && !lazyAcuBound) {
        if (!tryBindLazyAcuCallback() && !lazyAcuRetryTimer) {
            let attempts = 0;
            const poll = () => {
                lazyAcuRetryTimer = null;
                if (!active || lazyAcuBound || getStudio()?.booted) return;
                if (!tryBindLazyAcuCallback() && attempts < 10) {
                    attempts += 1;
                    lazyAcuRetryTimer = setTimeout(poll, 1500);
                }
            };
            lazyAcuRetryTimer = setTimeout(poll, 1200);
        }
    }
    if (!chatIllustOn && !dbAutoSyncOn) return;
    if (lazyTriggerHandler) return;
    const ctx = getContext();
    const es = ctx?.eventSource;
    const evTypes = ctx?.eventTypes || ctx?.event_types || {};
    if (es && typeof es.on === 'function') {
        lazyTriggerHandler = () => {
            if (!active) return;
            if (getStudio()?.booted) {
                // R8: studio booted — complement host listeners so first-round auto illustrations are never dropped.
                if (isAutoIllustrationMode()) {
                    const lastId = getLatestAiMesId();
                    if (lastId >= 0) getStudio()?.scheduleAutoIllustForMessage?.(lastId, { delayMs: 600, source: 'lazy_trigger' });
                }
                return;
            }
            if (getChatIllustrationSettings?.()?.enabled || chatAutoOn) {
                scheduleIdleLazyBoot();
                return;
            }
            if (!lazyAcuBound) tryBindLazyAcuCallback();
        };
        // R8.2: CHAT_CHANGED never auto-generates old chats; it only wakes a cold host to rehydrate existing illustrations.
        lazyChatChangedHandler = () => {
            if (!active) return;
            const app = getStudio();
            if (app?.booted) {
                try { app.remountAllChatIllustrations?.(); } catch { /* ignore */ }
                return;
            }
            if (getChatIllustrationSettings?.()?.enabled || chatAutoOn) {
                suppressAutoBootOnce = true;
                scheduleIdleLazyBoot();
                return;
            }
            if (!lazyAcuBound) tryBindLazyAcuCallback();
        };
        const msgEvt = evTypes.MESSAGE_RECEIVED || 'message_received';
        const genEvt = evTypes.GENERATION_ENDED || 'generation_ended';
        const chatEvt = evTypes.CHAT_CHANGED || 'chat_id_changed';
        try { es.on(msgEvt, lazyTriggerHandler); } catch { /* ignore */ }
        try { es.on(genEvt, lazyTriggerHandler); } catch { /* ignore */ }
        try { es.on(chatEvt, lazyChatChangedHandler); } catch { /* ignore */ }
    }
}

function scheduleIdleWarmup() {
    if (!active || idleWarmupTimer || idleWarmupIdleId) return;
    const runWarmup = async () => {
        idleWarmupTimer = null;
        idleWarmupIdleId = null;
        if (!active) return;
        try {
            // 一次启用 392KB style.css 并常驻，避免首次点击打开时的整页样式重算
            setMainStyleEnabled(true);
            const app = ensureStudio();
            if (!app.dataReady) {
                await app.ensureDataReady();
            }
            if (!active || app.destroyed) return;
            // 预先挂载隐藏态 #cps-root[hidden]（0 渲染、0 弹窗、不加载 16,000+ Tag、不连接 ComfyUI 网络）
            if (!app.mounted) {
                app.settings = app.settings || initSettings();
                app.mount();
            }
            // R8: mount chat illustration host right after idle warmup so cold-start auto events are not lost.
            if (isAutoIllustrationMode()) {
                try { app.initChatIllustrationHost?.(); } catch { /* ignore */ }
            }
        } catch {
            // 静默预热失败不影响后续手动打开
        }
    };
    const trigger = () => {
        idleWarmupTimer = null;
        if (!active) return;
        if (typeof requestIdleCallback === 'function') {
            idleWarmupIdleId = requestIdleCallback(() => { runWarmup(); }, { timeout: 2000 });
        } else {
            runWarmup();
        }
    };
    idleWarmupTimer = setTimeout(trigger, 1400);
}

function retryEntryPoints() {
    if (!active) return;
    ensureHostLiteStyle();
    syncMainStyleState();
    const menuOk = ensureMenuEntry();
    const cardOk = ensureSettingsCard();
    updateEntryStatus();
    if (menuOk && cardOk) {
        if (menuRetryTimer) {
            clearTimeout(menuRetryTimer);
            menuRetryTimer = null;
        }
        bindLazyHostTriggers();
        scheduleIdleWarmup();
        return;
    }
    menuRetries += 1;
    if (menuRetries < 30) {
        menuRetryTimer = setTimeout(retryEntryPoints, 400);
    }
}

async function bootStatus() {
    if (!active) return;
    const app = ensureStudio();
    try {
        await app.boot();
        updateEntryStatus();
        syncMainStyleState();
        const suppressAuto = suppressAutoBootOnce;
        suppressAutoBootOnce = false;
        if (isAutoIllustrationMode()) {
            try { app.initChatIllustrationHost?.(); } catch { /* ignore */ }
            if (!suppressAuto) {
                const lastId = getLatestAiMesId();
                if (lastId >= 0) {
                    setTimeout(() => {
                        try { getStudio()?.scheduleAutoIllustForMessage?.(lastId, { delayMs: 600, source: 'boot' }); } catch { /* ignore */ }
                    }, 120);
                }
            }
        }
        try {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('cps:bridge-ready', {
                    detail: { apiVersion: BRIDGE_API_VERSION, version: '2.5.0' },
                }));
            }
        } catch {
            // ignore
        }
    } catch (error) {
        console.error(`[${MODULE_NAME}] boot failed`, error);
        const cardStatus = document.getElementById('cps-card-status');
        if (cardStatus) cardStatus.textContent = '载入失败，打开控制台查看错误';
    }
}

function scheduleEntryPoints() {
    if (!active) return;
    if (document.readyState === 'loading') {
        documentReadyHandler = () => retryEntryPoints();
        document.addEventListener('DOMContentLoaded', documentReadyHandler, { once: true });
    } else {
        retryEntryPoints();
    }
    const ctx = getContext();
    const eventTypes = ctx?.eventTypes || ctx?.event_types;
    const readyEvent = eventTypes?.APP_READY || APP_READY_EVENT;
    if (ctx?.eventSource && !appReadyHandler) {
        appReadyHandler = () => retryEntryPoints();
        ctx.eventSource.on(readyEvent, appReadyHandler);
    }
}

function removeEntryPoints() {
    if (menuRetryTimer) {
        clearTimeout(menuRetryTimer);
        menuRetryTimer = null;
    }
    if (idleBootHandle) {
        try {
            if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idleBootHandle);
            else clearTimeout(idleBootHandle);
        } catch {
            // ignore
        }
        idleBootHandle = null;
    }
    if (idleWarmupTimer) {
        clearTimeout(idleWarmupTimer);
        idleWarmupTimer = null;
    }
    if (idleWarmupIdleId) {
        try {
            if (typeof cancelIdleCallback === 'function') cancelIdleCallback(idleWarmupIdleId);
        } catch {
            // ignore
        }
        idleWarmupIdleId = null;
    }
    document.getElementById(MENU_CONTAINER_ID)?.remove();
    document.getElementById(SETTINGS_CARD_ID)?.remove();
    documentReadyHandler && document.removeEventListener('DOMContentLoaded', documentReadyHandler);
    documentReadyHandler = null;
    const ctx = getContext();
    if (ctx?.eventSource && appReadyHandler) {
        ctx.eventSource.removeListener?.(ctx.eventTypes?.APP_READY || ctx.event_types?.APP_READY || APP_READY_EVENT, appReadyHandler);
        ctx.eventSource.off?.(ctx.eventTypes?.APP_READY || ctx.event_types?.APP_READY || APP_READY_EVENT, appReadyHandler);
        appReadyHandler = null;
    }
    if (ctx?.eventSource && lazyTriggerHandler) {
        const evTypes = ctx.eventTypes || ctx.event_types || {};
        for (const ev of [evTypes.MESSAGE_RECEIVED || 'message_received', evTypes.GENERATION_ENDED || 'generation_ended']) {
            ctx.eventSource.removeListener?.(ev, lazyTriggerHandler);
            ctx.eventSource.off?.(ev, lazyTriggerHandler);
        }
        lazyTriggerHandler = null;
    }
    if (ctx?.eventSource && lazyChatChangedHandler) {
        const ev = ctx.eventTypes?.CHAT_CHANGED || ctx.event_types?.CHAT_CHANGED || 'chat_id_changed';
        ctx.eventSource.removeListener?.(ev, lazyChatChangedHandler);
        ctx.eventSource.off?.(ev, lazyChatChangedHandler);
        lazyChatChangedHandler = null;
    }
    for (const overlay of document.querySelectorAll('.cps-dialog-overlay, .cps-modal-overlay, .cps-v25-modal-overlay, .cps-sheet-wrap, .cps-dir-popover, .cps-aa-overlay, .cps-lightbox-overlay')) {
        overlay.remove();
    }
    document.querySelector('.cps-toast-stack')?.remove();
    document.querySelector('.cps-ac-popup')?.remove();
    document.getElementById('cps-combo-popover')?.remove();
    document.documentElement.classList.remove('cps-body-lock');
    document.body.classList.remove('cps-body-lock', 'cps-light-theme', 'cps-sheet-open');
    removeHostLiteStyle();
    setMainStyleEnabled(false);
}

/* -------------------------------------------------------------------------- */
/* Lifecycle hooks (manifest.hooks)                                           */
/* -------------------------------------------------------------------------- */

export function onActivate() {
    if (initialized && active) return;
    const ctx = getContext();
    if (!ctx?.extensionSettings) {
        console.error(`[${MODULE_NAME}] SillyTavern context is unavailable; extension cannot initialize.`);
        return;
    }
    initSettings();
    ensureHostLiteStyle();
    setMainStyleEnabled(false);
    initialized = true;
    active = true;
    menuRetries = 0;
    const bridge = createBridgeApi({
        getApp: () => getStudio(),
        ensureApp: () => ensureStudio(),
        version: '2.5.0',
    });
    globalThis.ComfyPromptStudio = {
        get version() {
            return '2.5.0';
        },
        open: (tab = '') => openWorkbench(tab),
        close: () => getStudio()?.close(),
        get app() {
            return getStudio() || null;
        },
        boot: () => bootStatus(),
        bridge,
    };
    scheduleEntryPoints();
    try {
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('cps:bridge-ready', {
                detail: { apiVersion: BRIDGE_API_VERSION, version: '2.5.0', lazy: true },
            }));
        }
    } catch {
        // ignore
    }
}

export function onDisable() {
    active = false;
    initialized = false;
    removeEntryPoints();
    destroyStudio();
    delete globalThis.ComfyPromptStudio;
    console.info(`[${MODULE_NAME}] disabled; settings and IndexedDB data preserved.`);
}

export async function onClean() {
    active = false;
    initialized = false;
    removeEntryPoints();
    // Tear down the mounted workbench and its queue so no in-memory UI
    // instance survives a "clean extension data" action.
    destroyStudio();
    try {
        await wipeDatabase();
    } catch (error) {
        console.warn(`[${MODULE_NAME}] could not wipe IndexedDB`, error);
    } finally {
        try {
            await closeDatabase();
        } catch {
            // ignore
        }
    }
    clearSettings();
    try {
        const ctx = getContext();
        ctx?.saveSettingsDebounced?.();
    } catch {
        // ignore
    }
    delete globalThis.ComfyPromptStudio;
    console.info(`[${MODULE_NAME}] extension data cleaned.`);
}
