/**
 * Prompt autocomplete mixin for PromptStudioApp.
 *
 * Manages the in-memory tag suggestion popup for the main prompt editor and
 * fixed-prompt textareas, including caret coordinate measurement and keyboard
 * navigation. Mixed into PromptStudioApp.prototype via Object.assign.
 */
import { saveDraftText, getEngineRules } from '../profileManager.js';
import { parsePrompt } from '../promptParser.js';
import { analyzeCompletion, searchTags, applyCompletion } from '../tagAutocomplete.js';
import {
    AT_CATEGORY_FILTERS,
    analyzeAtCompletion,
    searchAtEntries,
    applyAtCompletion,
} from '../atKeywordEngine.js';
import { htmlValue } from './helpers.js';

export const autocompleteMethods = {
    isAutocompleteTarget(el) {
        if (!el || el.tagName !== 'TEXTAREA' || el.readOnly || el.disabled) return false;
        if (el.id === 'cps-editor-text') return true;
        if (el.id === 'cps-slot-character' || el.id === 'cps-slot-outfit' || el.id === 'cps-slot-scene') return true;
        if (el.matches?.('[data-cps-at-textarea="1"]')) return true;
        return el.matches?.('#cps-fixed-pre, #cps-fixed-post, #cps-fixed-negative, .cps-fixed-textarea[data-bind^="fixed."]');
    },

    /**
     * R7.1: 统一的 @ 文本框绑定器（挂载到 PromptStudioApp.prototype）。
     * 幂等防重绑；绑定 input（延迟 60ms 调度）、keydown 与 IME 组合事件。
     * 供快捷修改抽屉、正文插图/漫画单格弹窗、工坊分镜等任意 data-cps-at-textarea 输入框复用。
     */
    bindAtTextarea(textarea) {
        if (!textarea) return;
        if (textarea.dataset) {
            if (textarea.dataset.cpsAtBound === '1') return;
            textarea.dataset.cpsAtBound = '1';
        } else {
            if (textarea._cpsAtBound) return;
            textarea._cpsAtBound = true;
        }
        try { textarea.setAttribute('data-cps-at-textarea', '1'); } catch { /* ignore */ }
        if (!this.ac) this.ac = { open: false, items: [], index: 0, target: null, context: null, thumbUrls: [] };
        textarea.addEventListener('input', () => {
            this.scheduleAutocomplete?.(textarea, 60);
        });
        textarea.addEventListener('keydown', (ev) => {
            this.handleAutocompleteKeyDown?.(ev);
        });
        textarea.addEventListener('compositionstart', () => {
            if (this.ac) this.ac.composing = true;
        });
        textarea.addEventListener('compositionend', () => {
            if (this.ac) this.ac.composing = false;
            this.scheduleAutocomplete?.(textarea, 60);
        });
    },

    scheduleAutocomplete(target, delay = 80) {
        if (!this.isAutocompleteTarget(target)) return;
        const ac = this.ac;
        if (ac.timer) {
            clearTimeout(ac.timer);
            ac.timer = null;
        }
        const el = target && typeof target.value === 'string' ? target.value : '';
        const caret = target && typeof target.selectionStart === 'number' ? target.selectionStart : el.length;
        const isAtTarget = target.id === 'cps-editor-text' || target.id?.startsWith?.('cps-slot-') || target.matches?.('[data-cps-at-textarea="1"]');
        const atCtx = isAtTarget ? analyzeAtCompletion(el, caret).active : false;
        if (!this.uiState().autoMatch && !(this.ac && this.ac.open && this.ac.mode === 'at')) {
            // @ 联想不依赖标签自动匹配开关：交给 updateAutocomplete 判断是否处于 @ 上下文。
            if (!atCtx) {
                this.closeAutocomplete();
                return;
            }
        }
        if (atCtx) this.ensureAtDataReady?.(target);
        if (!this.tagsLoaded && typeof this.ensureTagsLoaded === 'function') {
            this.ensureTagsLoaded({ render: false }).then(() => {
                if (this.ac.open && !this.destroyed && document.activeElement === target) {
                    this.updateAutocomplete(target);
                }
            });
        }
        ac.timer = setTimeout(() => {
            ac.timer = null;
            this.updateAutocomplete(target);
        }, Math.max(0, Number(delay) || 0));
    },

    /**
     * R8.2: when opening @ autocomplete before the workbench has loaded wardrobe/play bridge,
     * lazily load both once with a shared lock, then refresh the popup if focus is still on the target.
     */
    ensureAtDataReady(target) {
        const needWardrobe = (!Array.isArray(this.characters) || !this.characters.length)
            && (!Array.isArray(this.outfits) || !this.outfits.length)
            && !this._acWardrobeLoading && !this._acWardrobeAttempted;
        const needPlay = !this._playLibraryBridgeReady && !this._acPlayBridgeLoading && !this._acPlayBridgeAttempted;
        if (!needWardrobe && !needPlay) return false;
        if (this._acAtDataLoading) return true;
        this._acAtDataLoading = true;
        if (needWardrobe) { this._acWardrobeLoading = true; this._acWardrobeAttempted = true; }
        if (needPlay) { this._acPlayBridgeLoading = true; this._acPlayBridgeAttempted = true; }
        Promise.all([
            needWardrobe && typeof this.reloadWardrobeData === 'function' ? this.reloadWardrobeData().catch(() => {}) : Promise.resolve(),
            needPlay && typeof this.initPlayLibraryBridge === 'function' ? this.initPlayLibraryBridge().catch(() => {}) : Promise.resolve(),
        ]).finally(() => {
            this._acAtDataLoading = false;
            this._acWardrobeLoading = false;
            this._acPlayBridgeLoading = false;
            try { this.invalidateAtIndexCache?.(); } catch { /* ignore */ }
            try {
                if (target && target.isConnected !== false && typeof document !== 'undefined' && document.activeElement === target) {
                    this.updateAutocomplete(target);
                }
            } catch { /* ignore */ }
        });
        return true;
    },

    revokeAutocompleteThumbUrls() {
        const urls = this.ac?.thumbUrls;
        if (!Array.isArray(urls) || !urls.length) return;
        for (const u of urls) {
            try { URL.revokeObjectURL(u); } catch {}
        }
        urls.length = 0;
    },

    closeAutocomplete() {
        const ac = this.ac;
        if (!ac) return;
        if (ac.timer) {
            clearTimeout(ac.timer);
            ac.timer = null;
        }
        this.revokeAutocompleteThumbUrls();
        ac.open = false;
        ac.items = [];
        ac.index = 0;
        ac.target = null;
        ac.context = null;
        ac.manualCatLock = false;
        ac.lastSlotTarget = '';
        if (ac.el) {
            ac.el.hidden = true;
            const list = ac.el.querySelector('.cps-ac-list');
            if (list) list.innerHTML = '';
        }
    },

    ensureAutocompletePopup() {
        if (this.ac.el && this.ac.el.isConnected) return this.ac.el;
        // R7.1: 弹窗已 portal 到 document.body，不依赖 this.root 是否已创建/显示，
        // 以便未打开主界面时从快捷修改抽屉/漫画单格弹窗也能稳定弹出 @ 联想。
        const el = document.createElement('div');
        el.className = 'cps-ac-popup';
        el.id = 'cps-ac-popup';
        el.hidden = true;
        el.setAttribute('role', 'listbox');
        el.setAttribute('aria-label', '标签自动匹配');
        el.innerHTML = `
            <div class="cps-ac-at-cats" data-ac-cats hidden role="tablist" aria-label="@词条分类筛选"></div>
            <button type="button" class="cps-ac-close" data-ac-close title="关闭联想（Esc）" aria-label="关闭联想">×</button>
            <div class="cps-ac-list" role="presentation"></div>`;
        el.addEventListener('mousedown', (event) => {
            if (event.target.closest('.cps-ac-row, .cps-ac-close, [data-ac-cat]')) event.preventDefault();
        });
        el.addEventListener('click', (event) => {
            if (event.target.closest('[data-ac-close]')) {
                this.closeAutocomplete();
                return;
            }
            const catBtn = event.target.closest('[data-ac-cat]');
            if (catBtn) {
                this.ac.atCategory = catBtn.dataset.acCat || 'all';
                this.ac.manualCatLock = true;
                if (this.ac.target) this.updateAutocomplete(this.ac.target);
                return;
            }
            const row = event.target.closest('.cps-ac-row');
            if (!row) return;
            const index = Number(row.dataset.acIndex);
            if (Number.isInteger(index)) this.commitAutocomplete(index);
        });
        el.addEventListener('mouseover', (event) => {
            const row = event.target.closest('.cps-ac-row');
            if (!row) return;
            const index = Number(row.dataset.acIndex);
            if (Number.isInteger(index) && index !== this.ac.index) this.setAutocompleteIndex(index, { scroll: false });
        });
        // Portal to document.body so the popup is never clipped or buried by a
        // stacking context inside the host or the workbench shell.
        document.body.appendChild(el);
        this.ac.el = el;
        return el;
    },

    handleAutocompleteKeyDown(event) {
        const ac = this.ac;
        if (!ac.open || !ac.target || !ac.items.length) return false;
        if (event.target !== ac.target) return false;
        if (event.isComposing || ac.composing) return false;
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.moveAutocomplete(1);
            return true;
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            this.moveAutocomplete(-1);
            return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            this.commitAutocomplete(ac.index);
            return true;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.closeAutocomplete();
            return true;
        }
        return false;
    },

    moveAutocomplete(delta) {
        const ac = this.ac;
        if (!ac.open || !ac.items.length) return;
        const next = (ac.index + delta + ac.items.length) % ac.items.length;
        this.setAutocompleteIndex(next, { scroll: true });
    },

    setAutocompleteIndex(index, { scroll = true } = {}) {
        const ac = this.ac;
        if (!ac.open || !ac.items.length) return;
        const clamped = Math.max(0, Math.min(ac.items.length - 1, Number(index) || 0));
        ac.index = clamped;
        const list = ac.el?.querySelector('.cps-ac-list');
        if (!list) return;
        for (const row of list.querySelectorAll('.cps-ac-row')) {
            const active = Number(row.dataset.acIndex) === clamped;
            row.classList.toggle('is-active', active);
            row.setAttribute('aria-selected', active ? 'true' : 'false');
            if (active && scroll) row.scrollIntoView({ block: 'nearest' });
        }
    },

    updateAutocomplete(target) {
        if (!this.isAutocompleteTarget(target) || !target.isConnected) {
            this.closeAutocomplete();
            return;
        }
        if (this.ac.composing || document.activeElement !== target) {
            this.closeAutocomplete();
            return;
        }
        const text = target.value || '';
        const caret = typeof target.selectionStart === 'number' ? target.selectionStart : text.length;

        // 1. Dedicated @keyword autocomplete (works even if tag autoMatch is off, on editor + 3 slots + any data-cps-at-textarea)
        const isCustomAt = Boolean(target.matches?.('[data-cps-at-textarea="1"]'));
        const isMainOrSlot = target.id === 'cps-editor-text' || target.id.startsWith('cps-slot-') || isCustomAt;
        if (isMainOrSlot) {
            const atInfo = analyzeAtCompletion(text, caret);
            if (atInfo.active) {
                this.ensureAtDataReady?.(target);
                const index = this.getAtIndex ? this.getAtIndex() : null;
                const rules = getEngineRules();
                const smartMatch = rules.atSlotSmartMatch !== false;
                const rawSlot = target.id === 'cps-slot-character' ? 'character'
                    : target.id === 'cps-slot-outfit' ? 'outfit'
                        : target.id === 'cps-slot-scene' ? 'scene'
                            : 'editor';
                const slotContext = (smartMatch && !isCustomAt) ? rawSlot : 'editor';
                if (!this.ac.manualCatLock || this.ac.lastSlotTarget !== target.id) {
                    this.ac.lastSlotTarget = target.id;
                    this.ac.manualCatLock = false;
                    this.ac.atCategory = !smartMatch ? 'all'
                        : slotContext === 'character' ? 'character'
                            : slotContext === 'outfit' ? 'outfit'
                                : slotContext === 'scene' ? 'slot_scene'
                                    : 'all';
                }
                const activeCat = this.ac.atCategory || 'all';
                const recommendedOutfitIds = [];
                if (slotContext === 'outfit') {
                    const activeCharId = this.pendingClassifyCharacterIds?.[0]
                        || this.directorSlots?.actors?.[0]?.characterId
                        || this.uiState?.().activeCharacterId
                        || '';
                    const activeChar = activeCharId ? (this.characters || []).find((c) => c.id === activeCharId) : null;
                    if (Array.isArray(activeChar?.recommendedOutfitIds)) {
                        recommendedOutfitIds.push(...activeChar.recommendedOutfitIds);
                    }
                }
                const atItems = index
                    ? searchAtEntries(index, atInfo.query, { limit: 30, category: activeCat, slotContext, recommendedOutfitIds })
                    : [];
                if (atItems.length || activeCat !== 'all') {
                    this.ac.open = true;
                    this.ac.mode = 'at';
                    this.ac.target = target;
                    this.ac.items = atItems;
                    this.ac.index = 0;
                    this.ac.context = atInfo;
                    this.renderAutocomplete();
                    return;
                }
            }
        }

        // 2. Standard tag library autocomplete
        if (!this.uiState().autoMatch) {
            this.closeAutocomplete();
            return;
        }
        const info = analyzeCompletion(text, caret);
        if (!info.active) {
            this.closeAutocomplete();
            return;
        }
        const items = searchTags(this.tagIndex, info.query, { limit: 40 });
        if (!items.length) {
            this.closeAutocomplete();
            return;
        }
        this.ac.open = true;
        this.ac.mode = 'tag';
        this.ac.target = target;
        this.ac.items = items;
        this.ac.index = 0;
        this.ac.context = info;
        this.renderAutocomplete();
    },

    renderAutocomplete() {
        const ac = this.ac;
        const el = this.ensureAutocompletePopup();
        if (!el) return;
        this.revokeAutocompleteThumbUrls();
        if (!Array.isArray(ac.thumbUrls)) ac.thumbUrls = [];
        el.hidden = false;
        const catsEl = el.querySelector('[data-ac-cats]');
        const list = el.querySelector('.cps-ac-list');
        if (ac.mode === 'at') {
            const activeCat = ac.atCategory || 'all';
            if (catsEl) {
                catsEl.hidden = false;
                catsEl.innerHTML = AT_CATEGORY_FILTERS.map((cat) => `
                    <button type="button" class="cps-ac-at-cat ${activeCat === cat.id ? 'is-active' : ''}" data-ac-cat="${cat.id}" role="tab" aria-selected="${activeCat === cat.id ? 'true' : 'false'}">${htmlValue(cat.label)}</button>`).join('');
            }
            const catIcon = (kind) => {
                if (kind === 'character') return 'fa-user';
                if (kind === 'outfit' || kind === 'outfit_combo') return 'fa-shirt';
                if (kind === 'pose') return 'fa-person-running';
                if (kind === 'scene') return 'fa-clapperboard';
                if (kind === 'full_combo') return 'fa-layer-group';
                return 'fa-at';
            };
            list.innerHTML = ac.items.length
                ? ac.items.map((item, index) => {
                    const primary = item.primaryAlias || item.alias || '';
                    const secondary = item.secondaryAlias || '';
                    let thumbHtml = `<span class="cps-ac-thumb cps-ac-thumb-icon" aria-hidden="true"><i class="fa-solid ${catIcon(item.kind)}"></i></span>`;
                    if (item.coverBlob instanceof Blob) {
                        try {
                            const url = URL.createObjectURL(item.coverBlob);
                            ac.thumbUrls.push(url);
                            thumbHtml = `<img class="cps-ac-thumb" src="${htmlValue(url)}" alt="" loading="lazy">`;
                        } catch {}
                    }
                    const subHtml = secondary ? `<span class="cps-ac-sub">(${htmlValue(secondary)})</span>` : '';
                    return `
                    <div class="cps-ac-row cps-ac-row-at ${index === ac.index ? 'is-active' : ''}" role="option" aria-selected="${index === ac.index ? 'true' : 'false'}" data-ac-index="${index}">
                        <span class="cps-ac-at-main">${thumbHtml}<span class="cps-ac-en"><b>@${htmlValue(primary)}</b>${subHtml}</span></span>
                        <span class="cps-ac-zh">${item.pinned ? '★ ' : ''}${htmlValue(item.categoryLabel || item.category || '')}</span>
                    </div>`;
                }).join('')
                : '<div class="cps-ac-empty">该分类下暂无匹配的 @ 词条</div>';
        } else {
            if (catsEl) {
                catsEl.hidden = true;
                catsEl.innerHTML = '';
            }
            list.innerHTML = ac.items.map((item, index) => `
                <div class="cps-ac-row ${index === ac.index ? 'is-active' : ''}" role="option" aria-selected="${index === ac.index ? 'true' : 'false'}" data-ac-index="${index}">
                    <span class="cps-ac-en">${htmlValue(item.en)}</span>
                    <span class="cps-ac-zh">${htmlValue(item.zh || '')}</span>
                </div>`).join('');
        }
        this.positionAutocomplete();
    },

    measureCaretPosition(textarea, caret) {
        const style = window.getComputedStyle(textarea);
        const mirror = document.createElement('div');
        mirror.style.position = 'fixed';
        mirror.style.left = '0';
        mirror.style.top = '0';
        mirror.style.visibility = 'hidden';
        mirror.style.pointerEvents = 'none';
        mirror.style.zIndex = '-1';
        mirror.style.width = `${textarea.clientWidth}px`;
        mirror.style.boxSizing = 'border-box';
        mirror.style.border = '0';
        mirror.style.paddingTop = style.paddingTop;
        mirror.style.paddingRight = style.paddingRight;
        mirror.style.paddingBottom = style.paddingBottom;
        mirror.style.paddingLeft = style.paddingLeft;
        mirror.style.fontFamily = style.fontFamily;
        mirror.style.fontSize = style.fontSize;
        mirror.style.fontWeight = style.fontWeight;
        mirror.style.fontStyle = style.fontStyle;
        mirror.style.lineHeight = style.lineHeight;
        mirror.style.letterSpacing = style.letterSpacing;
        mirror.style.textTransform = style.textTransform;
        mirror.style.whiteSpace = 'pre-wrap';
        mirror.style.overflowWrap = 'break-word';
        mirror.style.wordBreak = 'break-word';
        mirror.style.tabSize = style.tabSize;
        const value = String(textarea.value || '');
        const pos = Math.max(0, Math.min(value.length, Number(caret) || 0));
        mirror.textContent = value.slice(0, pos);
        const marker = document.createElement('span');
        marker.textContent = '\u200b';
        mirror.appendChild(marker);
        document.body.appendChild(mirror);
        const rect = textarea.getBoundingClientRect();
        const lineHeight = parseFloat(style.lineHeight) || Math.round((parseFloat(style.fontSize) || 14) * 1.4);
        const borderLeft = parseFloat(style.borderLeftWidth) || 0;
        const borderTop = parseFloat(style.borderTopWidth) || 0;
        const left = rect.left + borderLeft + marker.offsetLeft - textarea.scrollLeft;
        const lineTop = rect.top + borderTop + marker.offsetTop - textarea.scrollTop;
        mirror.remove();
        return { left, lineTop, lineHeight, top: lineTop + lineHeight + 4 };
    },

    positionAutocomplete() {
        const ac = this.ac;
        const el = ac.el;
        const target = ac.target;
        if (!el || !target) return;
        const caret = typeof target.selectionStart === 'number' ? target.selectionStart : (target.value || '').length;
        const pos = this.measureCaretPosition(target, caret);
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.max(220, Math.min(420, vw - 16));
        el.style.width = `${width}px`;
        el.style.maxHeight = `${Math.max(140, Math.min(320, vh - 24))}px`;
        const height = Math.min(el.scrollHeight || 240, Math.max(140, Math.min(320, vh - 24)));
        let left = pos.left;
        if (left + width > vw - 8) left = vw - width - 8;
        if (left < 8) left = 8;
        let top = pos.top;
        if (top + height > vh - 8) {
            const above = pos.lineTop - height - 6;
            top = above >= 8 ? above : Math.max(8, vh - height - 8);
        }
        if (top < 8) top = 8;
        el.style.left = `${Math.round(left)}px`;
        el.style.top = `${Math.round(top)}px`;
    },

    commitAutocomplete(index) {
        const ac = this.ac;
        const entry = ac.items[index];
        const target = ac.target;
        const mode = ac.mode;
        const ctx = ac.context;
        if (!entry || !target || !target.isConnected) {
            this.closeAutocomplete();
            return;
        }
        let result;
        if (mode === 'at') {
            const insertLang = getEngineRules().atInsertLang || 'zh';
            const chosenAlias = insertLang === 'en' && entry.secondaryAlias
                ? entry.secondaryAlias
                : (entry.primaryAlias || entry.alias);
            const applied = applyAtCompletion(target.value, ctx, chosenAlias, {
                autoJoiner: target.id === 'cps-slot-character',
                joiner: this.directorSlots?.connectorCharacter || ' and ',
            });
            result = { changed: true, text: applied.text, caret: applied.caret };
        } else {
            const caret = typeof target.selectionStart === 'number' ? target.selectionStart : (target.value || '').length;
            result = applyCompletion(target.value, caret, entry);
        }
        this.closeAutocomplete();
        if (!result.changed) return;
        target.value = result.text;
        try {
            target.setSelectionRange(result.caret, result.caret);
        } catch {
            // ignore selection errors on detached/hidden inputs
        }
        target.focus();
        if (target.id === 'cps-editor-text') {
            this.refreshCapsulesDebounced.cancel();
            this.editorText = result.text;
            this.editorTags = parsePrompt(result.text);
            this.updateEditorMeta();
            this.renderCapsules();
            this.renderAtHitBar?.();
            this.refreshLibrarySelection();
            this.saveDraftDebounced.cancel();
            saveDraftText(result.text);
        } else if (target.id === 'cps-slot-character' || target.id === 'cps-slot-outfit' || target.id === 'cps-slot-scene') {
            const slot = target.id.replace('cps-slot-', '');
            this.onDirectorSlotInput?.(slot, result.text);
        } else if (target.matches?.('[data-cps-at-textarea="1"]')) {
            try {
                target.dispatchEvent(new Event('input', { bubbles: true }));
            } catch { /* ignore */ }
        } else if (target.matches?.('[data-bind]')) {
            this.applyDataBinding(target);
        }
    },
};
