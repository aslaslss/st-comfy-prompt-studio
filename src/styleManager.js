/**
 * Lightweight stylesheet isolation manager for st-comfy-prompt-studio.
 *
 * Keeps the heavy 568KB `style.css` disabled (`sheet.disabled = true`) while
 * the workbench (`#cps-root`) and all studio modals/overlays are closed, so
 * SillyTavern never recalculates 23,000+ lines of workbench CSS during normal
 * chat streaming or scrolling.
 *
 * A tiny (~2KB) host-lite stylesheet stays resident for host entry points
 * (#cps-menu-entry, #cps-settings-card), inline chat illustrations, and toasts.
 */

const HOST_LITE_STYLE_ID = 'cps-host-lite-css';

const ACTIVE_OVERLAY_SELECTOR = [
    '.cps-dialog-overlay',
    '.cps-modal-overlay',
    '.cps-v25-modal-overlay',
    '.cps-lightbox-overlay',
    '.cps-aa-overlay',
    '.cps-sheet-wrap',
    '.cps-dir-popover',
    '.cps-ac-popup:not([hidden])',
].join(', ');

const HOST_LITE_CSS = `
#cps-root[hidden]{display:none!important;content-visibility:hidden!important}
#cps-menu-entry{display:flex;align-items:center;gap:8px}
#cps-menu-entry .cps-menu-status{margin-left:auto;font-size:11px;opacity:.72;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cps-settings-card,.cps-toast{border:1px solid #273147;background:#161c2a;color:#f1f5f9}
.cps-settings-card{margin:6px 0 10px;padding:10px 12px;border-radius:10px;contain:layout style}
.cps-settings-card-head,.cps-rp-float-head,.cps-chat-illust-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cps-settings-card-head{margin-bottom:8px}
.cps-settings-card-head b{display:block;font-size:13px}
.cps-settings-card-status{display:block;font-size:11px;opacity:.75;margin-top:2px}
.cps-open-button,.cps-ci-light-btn,.cps-chat-illust-trigger{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.cps-open-button{padding:5px 11px;font-size:12px;border-radius:8px}
.cps-settings-card-grid,.cps-rp-float-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.cps-settings-card-grid{gap:6px 10px;font-size:12px}
.cps-settings-card-row,.cps-rp-float-body,.cps-rp-float-row,.cps-rp-float-selects,.cps-chat-illust-card{display:flex;flex-direction:column}
.cps-settings-card-row{gap:2px;min-width:0}
.cps-settings-card-label{font-size:11px;opacity:.7}
.cps-settings-card-value{display:inline-flex;align-items:center;gap:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cps-settings-card-dot,.cps-ci-dot{width:8px;height:8px;border-radius:50%;background:#788296;flex:none}
.cps-settings-card-dot.is-online,.cps-ci-light-btn.is-on .cps-ci-dot{background:#22c55e}
.cps-settings-card-dot.is-error{background:#ef4444}
.cps-toast-stack{position:fixed;right:14px;bottom:14px;z-index:100020;display:flex;flex-direction:column;gap:8px;max-width:min(360px,calc(100vw - 28px));pointer-events:none}
.cps-toast{pointer-events:auto;padding:10px 13px;border-radius:12px;box-shadow:0 12px 32px #0006;font-size:12.5px;line-height:1.45}
.cps-rp-float,.cps-chat-illust-wrap{--p:#161c2a;--p2:#1c2334;--ink:#f1f5f9;--mut:#8b98b0;--ln:#273147;--lns:#1e2638;--ac:#6c7bff;--acs:#1d2444;contain:layout style}
.cps-rp-float.is-light,html body.cps-light-theme .cps-chat-illust-wrap{--p:#fff;--p2:#f3f6fb;--ink:#0f172a;--mut:#58657a;--ln:#d6dfec;--lns:#e6ecf5;--ac:#3652d9;--acs:#e6ecff}
.cps-rp-float{position:fixed;z-index:99985;user-select:none;pointer-events:auto}
.cps-rp-float.is-dragging{cursor:grabbing}
.cps-rp-float-ball,.cps-chat-illust-add,.cps-chat-illust-del{display:inline-flex;align-items:center;justify-content:center;padding:0;cursor:pointer}
.cps-rp-float-ball{position:relative;width:44px;height:44px;border-radius:50%;border:1px solid var(--ln);background:var(--p);color:var(--ink);font-size:20px;line-height:1;box-shadow:0 10px 26px #0005}
.cps-rp-float-ball:hover,.cps-rp-char-pill:hover,.cps-rp-float-card .cps-btn:hover{border-color:var(--ac);background:var(--acs)}
.cps-rp-dyn-dot{position:absolute;top:3px;right:3px;width:9px;height:9px;border-radius:50%;background:#22c55e;border:1.5px solid var(--p)}
.cps-rp-float-card,.cps-chat-illust-wrap{border:1px solid var(--ln);background:var(--p);color:var(--ink);overflow:hidden}
.cps-rp-float-card{width:min(272px,calc(100vw - 16px));border-radius:14px;box-shadow:0 12px 32px #0006;font-size:12px}
.cps-rp-float-head,.cps-chat-illust-head{background:var(--p2);border-bottom:1px solid var(--lns)}
.cps-rp-float-head{gap:6px;padding:8px 10px;cursor:grab;touch-action:none;font-weight:600}
.cps-rp-float-body{gap:9px;padding:9px 10px 10px}
.cps-rp-float-row,.cps-rp-float-selects{gap:5px}
.cps-rp-label{font-size:11px;font-weight:600;color:var(--mut)}
.cps-rp-chips,.cps-chat-illust-bar{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.cps-rp-char-pill{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;border:1px solid var(--ln);background:var(--p2);color:var(--ink);font-size:11.5px;cursor:pointer}
.cps-rp-char-pill small{font-size:10px;opacity:.72}
.cps-rp-float-card :is(.cps-btn,.cps-select,.cps-input),.cps-chat-illust-btn{border-radius:8px;border:1px solid var(--ln);background:var(--p2);color:var(--ink);font-size:12px;padding:5px 8px;cursor:pointer}
.cps-ci-icon{display:inline-block;font-size:12px;line-height:1}
.cps-chat-illust-trigger{justify-content:center;padding:3px 6px;border-radius:6px;opacity:.78}
.cps-chat-illust-trigger:hover{opacity:1;color:#6c7bff}
.cps-chat-illust-wrap{margin:10px 0 12px;border-radius:12px;font-size:12.5px}
.cps-chat-illust-head{padding:7px 11px}
.cps-chat-illust-collapse{flex:1;min-width:0;display:inline-flex;align-items:center;gap:6px;border:0;background:0 0;color:inherit;font:inherit;font-weight:600;text-align:left;cursor:pointer;min-height:24px;padding:0}
.cps-chat-illust-add{flex:0 0 auto;width:24px;height:24px;border-radius:6px;border:1px solid var(--ln);background:var(--p);color:inherit}
.cps-chat-illust-grid{padding:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
.cps-chat-illust-wrap.is-collapsed .cps-chat-illust-grid{display:none}
.cps-chat-illust-card{position:relative;border-radius:10px;overflow:hidden;border:1px solid var(--ln);background:var(--p2)}
.cps-chat-illust-card img{width:100%;aspect-ratio:3/4;object-fit:cover;display:block;cursor:zoom-in}
.cps-chat-illust-cap{display:block;padding:6px 8px;font-size:11.5px;line-height:1.4;color:var(--mut)}
.cps-chat-illust-skeleton{aspect-ratio:3/4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:12px;text-align:center;color:var(--mut);background:var(--p2);animation:cps-ci-shimmer 1.6s infinite linear}
@keyframes cps-ci-shimmer{0%,100%{opacity:.65}50%{opacity:1}}
.cps-chat-illust-del{position:absolute;top:6px;right:6px;z-index:2;width:22px;height:22px;border-radius:50%;border:1px solid rgba(255,255,255,.28);background:rgba(12,15,23,.82);color:#fff;font-size:12px;line-height:1}
@media (max-width:768px){.cps-rp-float-card{width:min(256px,calc(100vw - 16px))}.cps-chat-illust-grid{padding:8px;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}}
`.trim().replace(/\n/g, '');

export function ensureHostLiteStyle(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc?.head) return null;
    let el = doc.getElementById(HOST_LITE_STYLE_ID);
    if (!el) {
        el = doc.createElement('style');
        el.id = HOST_LITE_STYLE_ID;
        el.textContent = HOST_LITE_CSS;
        doc.head.appendChild(el);
    }
    return el;
}

export function removeHostLiteStyle(doc = typeof document !== 'undefined' ? document : null) {
    try {
        doc?.getElementById(HOST_LITE_STYLE_ID)?.remove();
    } catch {
        // ignore
    }
}

export function findMainStyleNodes(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc) return [];
    const results = [];
    const seen = new Set();
    const pushIfNew = (node) => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        results.push(node);
    };
    try {
        const candidates = doc.querySelectorAll('link[rel="stylesheet"], style[data-cps-main-style]');
        for (const el of candidates) {
            if (el.id === HOST_LITE_STYLE_ID) continue;
            if (el.hasAttribute?.('data-cps-main-style')) {
                pushIfNew(el);
                continue;
            }
            const href = String(el.getAttribute?.('href') || el.href || '');
            if (/st-comfy-prompt-studio\/style\.css(?:[?#]|$)/i.test(href)) {
                pushIfNew(el);
            }
        }
    } catch {
        // ignore
    }
    return results;
}

export function hasActiveWorkbenchOrOverlay(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc) return false;
    try {
        const root = doc.getElementById('cps-root');
        if (root && !root.hidden) return true;
        if (doc.querySelector(ACTIVE_OVERLAY_SELECTOR)) return true;
    } catch {
        // ignore
    }
    return false;
}

const ACTIVATED_DOCS = new WeakSet();

export function setMainStyleEnabled(enabled, doc = typeof document !== 'undefined' ? document : null) {
    const nodes = findMainStyleNodes(doc);
    const shouldDisable = !enabled;
    if (doc) {
        if (enabled) ACTIVATED_DOCS.add(doc);
        else ACTIVATED_DOCS.delete(doc);
    }
    for (const node of nodes) {
        try {
            node.disabled = shouldDisable;
        } catch {
            // ignore
        }
        try {
            if (node.sheet) node.sheet.disabled = shouldDisable;
        } catch {
            // ignore
        }
    }
    return nodes.length > 0 ? !shouldDisable : false;
}

export function syncMainStyleState(doc = typeof document !== 'undefined' ? document : null) {
    const active = hasActiveWorkbenchOrOverlay(doc);
    if (active) {
        setMainStyleEnabled(true, doc);
        return true;
    }
    // Keep style.css permanently enabled once the workbench or an overlay has
    // been opened at least once; disabling/re-enabling the 392KB stylesheet on
    // every close/reopen triggers a full-page 3,282-rule Recalculate Style.
    // Explicit disable still happens via setMainStyleEnabled(false) on destroy/onDisable.
    if (doc && ACTIVATED_DOCS.has(doc)) {
        return false;
    }
    setMainStyleEnabled(false, doc);
    return false;
}
