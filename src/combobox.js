/**
 * Lightweight searchable combobox shared by the settings asset fields, the
 * trigger editor and the workflow visualizer inspector.
 *
 * Native <datalist> is unreliable on mobile Chrome (and refuses to show the
 * full list once the input already has a value), so every asset field now
 * renders a `.cps-combo-control` (input + clear button + toggle button) and
 * the manager below owns ONE body-mounted fixed popover (`#cps-combo-popover`,
 * z-index 99999) that escapes every `overflow: hidden` card/dialog.
 *
 * Interaction rules:
 *  - focus / click on the input or the toggle button opens the FULL list and
 *    highlights the current value (no filtering until the user actually types);
 *  - typing filters options by case-insensitive substring;
 *  - touch/pen pointerdown never calls preventDefault() so native scrolling and
 *    inertia stay smooth; selection is committed on pointerup only after a
 *    non-drag gesture (movement <= 8px) lands on the same option;
 *  - selecting / clearing dispatches bubbling `input` + `change` events so the
 *    existing data-bind and inspector handlers keep working unchanged.
 */

import { isTouchViewport } from './uiKit.js';

function escapeAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Markup for a combobox control. The `<input>` keeps whatever id / data-*
 * attributes the caller passes through `inputAttrs`.
 */
export function comboControlHtml({
    inputId = '',
    value = '',
    placeholder = '',
    list = '',
    source = '',
    inputAttrs = '',
    inputClass = 'cps-input',
    toggleTitle = '展开候选项列表',
    extraClass = '',
} = {}) {
    const attrs = [
        inputId ? `id="${escapeAttr(inputId)}"` : '',
        `class="${escapeAttr(inputClass)}"`,
        'type="text"',
        `value="${escapeAttr(value)}"`,
        `placeholder="${escapeAttr(placeholder)}"`,
        'autocomplete="off"',
        'spellcheck="false"',
        'role="combobox"',
        'aria-expanded="false"',
        'aria-autocomplete="list"',
        'data-combo-input',
        `data-combo-list="${escapeAttr(list)}"`,
        source ? `data-combo-source="${escapeAttr(source)}"` : '',
        inputAttrs || '',
    ].filter(Boolean).join(' ');
    const hasValue = String(value ?? '').length > 0;
    return `<div class="cps-combo-control ${extraClass}">
        <input ${attrs}>
        <button type="button" class="cps-combo-clear" data-combo-clear title="清除" aria-label="清除" ${hasValue ? '' : 'hidden'}><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        <button type="button" class="cps-combo-toggle" data-combo-toggle title="${escapeAttr(toggleTitle)}" aria-label="${escapeAttr(toggleTitle)}" aria-expanded="false"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
    </div>`;
}

let activeManager = null;

/** Close whichever combobox popover is open (used when overlays close). */
export function closeGlobalCombobox() {
    activeManager?.close();
}

export function createComboboxManager({ getList } = {}) {
    const state = {
        input: null,
        open: false,
        filtering: false,
        items: [],
        activeIndex: -1,
        lastTogglePointerAt: 0,
        lastClearPointerAt: 0,
        lastPointerSelectAt: 0,
        lastDragSuppressClickAt: 0,
    };
    let popover = null;
    let attached = false;
    let suppressFocusOpen = false;
    let pointerInPopover = false;
    let dragState = { active: false, pointerId: null, startX: 0, startY: 0, moved: false, item: null, pointerType: '' };
    const resetDragState = () => {
        dragState = { active: false, pointerId: null, startX: 0, startY: 0, moved: false, item: null, pointerType: '' };
    };

    function focusInput(input) {
        if (isTouchViewport()) return;
        suppressFocusOpen = true;
        try {
            input.focus({ preventScroll: true });
        } catch {
            // ignore focus quirks
        } finally {
            suppressFocusOpen = false;
        }
    }

    function ensurePopover() {
        if (popover && popover.isConnected) return popover;
        popover = document.createElement('div');
        popover.className = 'cps-search-combo-menu';
        popover.id = 'cps-combo-popover';
        popover.setAttribute('role', 'listbox');
        popover.hidden = true;
        document.body.appendChild(popover);
        popover.addEventListener('pointerdown', onPopoverPointerDown);
        popover.addEventListener('pointermove', onPopoverPointerMove, { passive: true });
        popover.addEventListener('pointerup', onPopoverPointerUp);
        popover.addEventListener('pointercancel', onPopoverPointerUp);
        popover.addEventListener('mousedown', onPopoverMouseDown);
        popover.addEventListener('click', onPopoverClick);
        return popover;
    }

    function controlOf(input) {
        return input?.closest?.('.cps-combo-control') || null;
    }

    function rawOptions(input) {
        if (!input) return [];
        let list = [];
        try {
            list = typeof getList === 'function' ? getList(input.dataset.comboList || '', input) : [];
        } catch {
            list = [];
        }
        const result = [];
        const seen = new Set();
        const current = String(input.value ?? '');
        if (current && !(Array.isArray(list) && list.includes(current))) {
            result.push(current);
            seen.add(current);
        }
        for (const item of Array.isArray(list) ? list : []) {
            const text = String(item ?? '');
            if (!text || seen.has(text)) continue;
            seen.add(text);
            result.push(text);
        }
        return result;
    }

    function updateClearButton(input) {
        const clear = controlOf(input)?.querySelector('[data-combo-clear]');
        if (clear) clear.hidden = !String(input?.value ?? '').length;
    }

    function setExpanded(input, expanded) {
        if (!input) return;
        input.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        controlOf(input)?.querySelector('[data-combo-toggle]')?.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }

    function render() {
        const input = state.input;
        if (!input) return;
        const all = rawOptions(input);
        const query = state.filtering ? String(input.value ?? '').trim().toLowerCase() : '';
        const items = query ? all.filter((value) => value.toLowerCase().includes(query)) : all;
        state.items = items;
        const current = String(input.value ?? '');
        const selectedIndex = items.findIndex((value) => value === current);
        state.activeIndex = selectedIndex >= 0 ? selectedIndex : (items.length ? 0 : -1);
        if (!items.length) {
            popover.innerHTML = '<div class="cps-combo-empty">没有匹配的候选项，可直接手动输入</div>';
            return;
        }
        popover.innerHTML = items.map((value, index) => {
            const classes = ['cps-combo-item'];
            if (value === current) classes.push('is-selected');
            if (index === state.activeIndex) classes.push('is-active');
            return `<button type="button" class="${classes.join(' ')}" role="option" data-value="${escapeAttr(value)}" aria-selected="${value === current ? 'true' : 'false'}">${escapeHtml(value)}</button>`;
        }).join('');
        const selectedEl = popover.querySelector('.cps-combo-item.is-selected') || popover.querySelector('.cps-combo-item.is-active');
        if (selectedEl) {
            const target = selectedEl.offsetTop - popover.clientHeight / 2 + selectedEl.offsetHeight / 2;
            popover.scrollTop = Math.max(0, target);
        }
    }

    function updateActiveItem() {
        if (!popover) return;
        const nodes = popover.querySelectorAll('.cps-combo-item');
        nodes.forEach((node, index) => node.classList.toggle('is-active', index === state.activeIndex));
        const active = nodes[state.activeIndex];
        if (active) {
            const target = active.offsetTop - popover.clientHeight / 2 + active.offsetHeight / 2;
            popover.scrollTop = Math.max(0, target);
        }
    }

    function position() {
        const input = state.input;
        if (!input || !popover) return;
        const anchor = controlOf(input) || input;
        const rect = anchor.getBoundingClientRect();
        const margin = 8;
        const width = Math.min(Math.max(rect.width, 200), window.innerWidth - margin * 2);
        const left = Math.min(Math.max(rect.left, margin), Math.max(margin, window.innerWidth - width - margin));
        popover.style.width = `${Math.round(width)}px`;
        popover.style.left = `${Math.round(left)}px`;
        // Account for the visual viewport (mobile soft keyboard / URL bar) so the
        // list is never cut off at the bottom of the screen.
        const vv = window.visualViewport;
        const viewTop = vv ? vv.offsetTop : 0;
        const viewHeight = vv ? vv.height : window.innerHeight;
        const viewBottom = viewTop + viewHeight;
        const belowSpace = viewBottom - rect.bottom - margin;
        const aboveSpace = rect.top - viewTop - margin;
        const cap = Math.max(140, Math.min(300, Math.round(viewHeight * 0.46)));
        const placeAbove = belowSpace < Math.min(cap, 180) && aboveSpace > belowSpace;
        if (placeAbove) {
            popover.style.top = 'auto';
            popover.style.bottom = `${Math.round(window.innerHeight - rect.top + 4)}px`;
            popover.style.maxHeight = `${Math.max(120, Math.min(cap, aboveSpace - 6))}px`;
        } else {
            popover.style.bottom = 'auto';
            popover.style.top = `${Math.round(rect.bottom + 4)}px`;
            popover.style.maxHeight = `${Math.max(120, Math.min(cap, Math.max(120, belowSpace - 6)))}px`;
        }
    }

    function open(input, { filter = false } = {}) {
        if (!input || !input.isConnected) return;
        if (state.open && state.input === input && !filter) {
            position();
            return;
        }
        state.input = input;
        state.open = true;
        state.filtering = Boolean(filter) && Boolean(String(input.value ?? '').trim());
        ensurePopover();
        render();
        position();
        popover.hidden = false;
        setExpanded(input, true);
    }

    function close() {
        resetDragState();
        pointerInPopover = false;
        if (!state.open && (!popover || popover.hidden)) return;
        const input = state.input;
        state.open = false;
        state.filtering = false;
        state.items = [];
        state.activeIndex = -1;
        if (popover) popover.hidden = true;
        setExpanded(input, false);
        state.input = null;
    }

    function select(value) {
        const input = state.input;
        if (!input) return;
        state.lastPointerSelectAt = Date.now();
        input.value = value;
        updateClearButton(input);
        close();
        focusInput(input);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function toggleFor(input) {
        if (state.open && state.input === input) close();
        else {
            open(input, { filter: false });
            focusInput(input);
        }
    }

    function clearFor(input) {
        input.value = '';
        updateClearButton(input);
        close();
        focusInput(input);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function onPopoverMouseDown(event) {
        // Only block focus-loss when pressing an actual option; never preventDefault on
        // the scrollbar track/thumb so desktop dragging and wheel scrolling work normally.
        if (event.target?.closest?.('.cps-combo-item')) event.preventDefault();
    }

    function onPopoverPointerDown(event) {
        pointerInPopover = true;
        const item = event.target?.closest?.('.cps-combo-item') || null;
        if (!item) {
            resetDragState();
            return;
        }
        // Never call preventDefault() here (especially for touch/pen): native scroll must stay smooth.
        dragState = {
            active: true,
            pointerId: event.pointerId ?? null,
            startX: Number(event.clientX) || 0,
            startY: Number(event.clientY) || 0,
            moved: false,
            item,
            pointerType: String(event.pointerType || ''),
        };
    }

    function onPopoverPointerMove(event) {
        if (!dragState.active) return;
        if (dragState.pointerId !== null && event.pointerId !== undefined && event.pointerId !== dragState.pointerId) return;
        const dx = (Number(event.clientX) || 0) - dragState.startX;
        const dy = (Number(event.clientY) || 0) - dragState.startY;
        if (Math.hypot(dx, dy) > 8) dragState.moved = true;
    }

    function onPopoverPointerUp(event) {
        const isCancel = event.type === 'pointercancel';
        const wasActive = dragState.active;
        const moved = dragState.moved || isCancel;
        const startItem = dragState.item;
        const endItem = event.target?.closest?.('.cps-combo-item') || null;
        const sameItem = Boolean(startItem && endItem && startItem === endItem);
        // R8.7.1: a drag/scroll release may still be followed by a click event; suppress selection for 450ms.
        if (moved) state.lastDragSuppressClickAt = Date.now();
        resetDragState();
        setTimeout(() => { pointerInPopover = false; }, 120);
        if (!isCancel && wasActive && !moved && sameItem) {
            select(startItem.dataset.value ?? '');
        }
    }

    function onPopoverClick(event) {
        if (Date.now() - state.lastPointerSelectAt < 500) return;
        if (Date.now() - state.lastDragSuppressClickAt < 450) return;
        const item = event.target?.closest?.('.cps-combo-item');
        if (!item) return;
        select(item.dataset.value ?? '');
    }

    function onGlobalPointerEnd(event) {
        if (!pointerInPopover) return;
        const target = event.target;
        const inside = Boolean(popover && target instanceof Node && popover.contains(target));
        if (inside) return;
        // R8.7.1: pointerdown inside the popover but released outside means popover's own pointerup never fires; reset stale state.
        resetDragState();
        setTimeout(() => { pointerInPopover = false; }, 120);
    }

    function onDocPointerDown(event) {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const toggle = target.closest('[data-combo-toggle]');
        if (toggle) {
            event.preventDefault();
            state.lastTogglePointerAt = Date.now();
            const input = controlOf(toggle)?.querySelector('[data-combo-input]');
            if (input) toggleFor(input);
            return;
        }
        const clear = target.closest('[data-combo-clear]');
        if (clear) {
            event.preventDefault();
            state.lastClearPointerAt = Date.now();
            const input = controlOf(clear)?.querySelector('[data-combo-input]');
            if (input) clearFor(input);
            return;
        }
        if (!state.open) return;
        if (popover && popover.contains(target)) return;
        if (state.input && (target === state.input || controlOf(state.input)?.contains(target))) return;
        close();
    }

    function onDocClick(event) {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const toggle = target.closest('[data-combo-toggle]');
        if (toggle) {
            // Keyboard activation (detail === 0) or programmatic .click() falls
            // back here; real pointer taps were already handled on pointerdown.
            if (Date.now() - state.lastTogglePointerAt < 500) return;
            event.preventDefault();
            const input = controlOf(toggle)?.querySelector('[data-combo-input]');
            if (input) toggleFor(input);
            return;
        }
        const clear = target.closest('[data-combo-clear]');
        if (clear) {
            if (Date.now() - state.lastClearPointerAt < 500) return;
            event.preventDefault();
            const input = controlOf(clear)?.querySelector('[data-combo-input]');
            if (input) clearFor(input);
            return;
        }
        const input = target.closest('[data-combo-input]');
        if (!input) return;
        updateClearButton(input);
        if (!state.open || state.input !== input) open(input, { filter: false });
        else if (state.filtering) {
            state.filtering = false;
            render();
            position();
        }
    }

    function onDocFocusIn(event) {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const input = target.closest('[data-combo-input]');
        if (!input) return;
        updateClearButton(input);
        if (suppressFocusOpen) return;
        open(input, { filter: false });
    }

    function onDocFocusOut(event) {
        if (!state.open) return;
        const target = event.target;
        if (!(target instanceof Element) || target !== state.input) return;
        setTimeout(() => {
            if (!state.open) return;
            // User is dragging the scrollbar or scrolling inside the popover: never close the list.
            if (pointerInPopover) return;
            const active = document.activeElement;
            if (active === state.input) return;
            if (popover && active && popover.contains(active)) return;
            close();
        }, 0);
    }

    function onDocInput(event) {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const input = target.closest('[data-combo-input]');
        if (!input) return;
        updateClearButton(input);
        if (state.open && state.input === input) {
            state.filtering = true;
            render();
            position();
        }
    }

    function onDocKeyDown(event) {
        if (!state.open) return;
        const target = event.target;
        if (!(target instanceof Element) || target !== state.input) return;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!state.items.length) return;
            const delta = event.key === 'ArrowDown' ? 1 : -1;
            state.activeIndex = (state.activeIndex + delta + state.items.length) % state.items.length;
            updateActiveItem();
        } else if (event.key === 'Enter') {
            if (state.activeIndex >= 0 && state.items[state.activeIndex] !== undefined) {
                event.preventDefault();
                select(state.items[state.activeIndex]);
            }
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
        } else if (event.key === 'Tab') {
            close();
        }
    }

    function onScroll(event) {
        if (!state.open) return;
        if (popover && event.target instanceof Node && popover.contains(event.target)) return;
        position();
    }

    function onResize() {
        if (state.open) position();
    }

    function attach() {
        if (attached) return manager;
        attached = true;
        document.addEventListener('pointerdown', onDocPointerDown, true);
        document.addEventListener('click', onDocClick, true);
        document.addEventListener('focusin', onDocFocusIn, true);
        document.addEventListener('focusout', onDocFocusOut, true);
        document.addEventListener('input', onDocInput, true);
        document.addEventListener('keydown', onDocKeyDown, true);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);
        window.addEventListener('pointerup', onGlobalPointerEnd, true);
        window.addEventListener('pointercancel', onGlobalPointerEnd, true);
        activeManager = manager;
        return manager;
    }

    function destroy() {
        if (popover) {
            popover.remove();
            popover = null;
        }
        state.open = false;
        state.input = null;
        if (attached) {
            attached = false;
            document.removeEventListener('pointerdown', onDocPointerDown, true);
            document.removeEventListener('click', onDocClick, true);
            document.removeEventListener('focusin', onDocFocusIn, true);
            document.removeEventListener('focusout', onDocFocusOut, true);
            document.removeEventListener('input', onDocInput, true);
            document.removeEventListener('keydown', onDocKeyDown, true);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
            window.removeEventListener('pointerup', onGlobalPointerEnd, true);
            window.removeEventListener('pointercancel', onGlobalPointerEnd, true);
        }
        resetDragState();
        pointerInPopover = false;
        if (activeManager === manager) activeManager = null;
    }

    const manager = {
        attach,
        destroy,
        open,
        close,
        position,
        isOpen: () => state.open,
        optionsFor: (input) => rawOptions(input),
        refreshClearButtons(root = document) {
            root.querySelectorAll?.('[data-combo-input]').forEach((input) => updateClearButton(input));
        },
    };
    return manager;
}
