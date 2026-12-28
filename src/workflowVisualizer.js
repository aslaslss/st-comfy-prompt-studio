/**
 * Lightweight native SVG workflow topology viewer.
 *
 *  - parses ComfyUI API-format links [nodeId, outputIndex]
 *  - automatic layered layout
 *  - zoom / pan / fit
 *  - click a node to highlight its upstream (ancestors) and downstream nodes
 *  - edit primitive node inputs in a side inspector
 *  - asset fields (LoRA / checkpoint / UNet / VAE / CLIP / sampler / scheduler)
 *    are searchable comboboxes (src/combobox.js) fed by the cached
 *    /object_info capabilities
 *  - prompt & parameter fields offer one-click placeholder binding
 *    (%prompt%, %negative_prompt%, %loras%, %model%, %width%, …) with restore
 *
 * No external drawing library is used.
 */
import {
    findWorkflowNodes,
    getNodeNeighborhood,
    getWorkflowPlaceholderUsage,
    validateWorkflowJson,
} from './workflowEngine.js';
import { comboControlHtml, closeGlobalCombobox } from './combobox.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const NODE_WIDTH = 224;
const NODE_HEIGHT = 134;
const X_GAP = 76;
const Y_GAP = 30;
const PADDING = 40;
let activeVisualizer = null;

const PLACEHOLDER_TOKEN_RE = /^%[a-z_]+%$/;
const PROMPT_FIELD_RE = /^(text|prompt|positive|negative|positive_prompt|negative_prompt|prompt_text|text_prompt|system_prompt|user_prompt)$/i;
const NUMERIC_PLACEHOLDER_FIELDS = new Set(['width', 'height', 'steps', 'cfg', 'seed', 'noise_seed', 'rand_seed']);
const FIELD_PLACEHOLDER_MAP = Object.freeze({
    ckpt_name: '%model%',
    unet_name: '%model%',
    vae_name: '%vae%',
    clip_name: '%clip%',
    clip_name1: '%clip%',
    clip_name2: '%clip%',
    clip_name3: '%clip%',
    sampler_name: '%sampler%',
    scheduler: '%scheduler%',
    width: '%width%',
    height: '%height%',
    steps: '%steps%',
    cfg: '%cfg%',
    seed: '%seed%',
    noise_seed: '%seed%',
    rand_seed: '%seed%',
});
const EMPTY_CAPABILITIES_HINT = '暂未拉取 ComfyUI 列表，可先在「出图设置 → ComfyUI 连接」点击「连接刷新数据」，或直接手动输入。';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function isLink(value) {
    return Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1]);
}

function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function isPlaceholderToken(value) {
    return typeof value === 'string' && PLACEHOLDER_TOKEN_RE.test(value.trim());
}

function stripModelPrefix(value) {
    return String(value ?? '').replace(/^\s*(?:checkpoint|unet)\s*:\s*/i, '').trim();
}

function normalizeCapabilities(input) {
    const source = isPlainObject(input) ? input : {};
    const list = (value) => (Array.isArray(value) ? value.map((item) => String(item ?? '')).filter(Boolean) : []);
    return {
        checkpoints: list(source.checkpoints),
        unets: list(source.unets),
        models: list(source.models),
        vaes: list(source.vaes),
        clips: list(source.clips),
        samplers: list(source.samplers),
        schedulers: list(source.schedulers),
        loras: list(source.loras),
        nodeCount: Number(source.nodeCount) || 0,
    };
}

function assetBindingFor(field, caps) {
    const key = String(field || '');
    if (key === 'lora_name') return { listKey: 'loras', label: 'LoRA', list: caps.loras, model: false };
    if (key === 'ckpt_name') return { listKey: 'checkpoints', label: 'Checkpoint', list: caps.checkpoints, model: true };
    if (key === 'unet_name') return { listKey: 'unets', label: 'UNet', list: caps.unets, model: true };
    if (key === 'vae_name') return { listKey: 'vaes', label: 'VAE', list: caps.vaes, model: false };
    if (/^clip_name\d?$/.test(key)) return { listKey: 'clips', label: 'CLIP', list: caps.clips, model: false };
    if (key === 'sampler_name') return { listKey: 'samplers', label: '采样器', list: caps.samplers, model: false };
    if (key === 'scheduler') return { listKey: 'schedulers', label: '调度器', list: caps.schedulers, model: false };
    return null;
}

/** rgthree Power Lora Loader style slot: { on, lora, strength, strengthTwo }. */
function isLoraSlotValue(field, value) {
    if (!isPlainObject(value)) return false;
    if (/^lora_\d+$/i.test(String(field || ''))) return true;
    return typeof value.lora === 'string' && ('strength' in value || 'strengthTwo' in value || 'on' in value);
}

function familyForClass(classType) {
    const name = String(classType || '');
    if (/text.*encode|prompt|conditioning/i.test(name)) return 'text';
    if (/sampler|ksample/i.test(name)) return 'sampler';
    if (/checkpoint|unet|loader|vae|clip/i.test(name)) return 'loader';
    if (/lora/i.test(name)) return 'lora';
    if (/save|preview|image/i.test(name)) return 'output';
    if (/latent|empty/i.test(name)) return 'latent';
    return 'misc';
}

function truncate(value, max = 28) {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatValue(value) {
    if (isLink(value)) return `← #${value[0]}.${value[1]}`;
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return String(value);
    if (typeof value === 'string') return truncate(value, 26);
    if (Array.isArray(value)) return `[${value.length}]`;
    if (isPlainObject(value)) return '{…}';
    return String(value);
}

function graphDepth(nodes) {
    const depth = new Map();
    const visiting = new Set();
    const compute = (id) => {
        if (depth.has(id)) return depth.get(id);
        if (visiting.has(id)) return 0;
        visiting.add(id);
        const node = nodes.get(id);
        let value = 0;
        for (const input of Object.values(node?.inputs || {})) {
            if (isLink(input)) {
                const parentId = String(input[0]);
                if (nodes.has(parentId)) value = Math.max(value, compute(parentId) + 1);
            }
        }
        visiting.delete(id);
        depth.set(id, value);
        return value;
    };
    for (const id of nodes.keys()) compute(id);
    return depth;
}

function safeDomId(value) {
    return String(value ?? '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function isMobileViewport() {
    try {
        return Boolean(window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
    } catch {
        return false;
    }
}

/**
 * Creates the overlay, SVG, inspector, pan/zoom handlers, and graph renderer.
 * @param {object|string} workflowInput
 * @param {{
 *   title?: string,
 *   onApply?: (workflow: object) => void,
 *   onNotify?: (message: string, type?: string) => void,
 *   capabilities?: object,
 * }} options `capabilities` is the cached `/object_info` result
 *   ({ checkpoints, unets, vaes, clips, loras, samplers, schedulers, … }).
 */
export function openWorkflowVisualizer(workflowInput, { title = '工作流可视化', onApply = null, onNotify = null, capabilities = null } = {}) {
    activeVisualizer?.close();
    document.querySelectorAll('.cps-viz-overlay').forEach((el) => { try { el.remove(); } catch { /* ignore */ } });
    const notify = typeof onNotify === 'function' ? onNotify : () => {};
    const validation = validateWorkflowJson(workflowInput);
    if (!validation.ok) {
        const message = validation.error || '工作流 JSON 无法解析。';
        notify(message, 'error');
        throw new Error(message);
    }

    let workflow = clone(validation.workflow);
    const caps = normalizeCapabilities(capabilities);
    // Snapshot of every input value when the visualizer opens, used by
    // "恢复原值" so a mis-click can always be undone.
    const initialInputs = new Map();
    for (const [id, node] of Object.entries(workflow)) {
        if (isPlainObject(node) && isPlainObject(node.inputs)) initialInputs.set(String(id), clone(node.inputs));
    }
    let selectedNodeId = '';
    let scale = 1;
    let translateX = 0;
    let translateY = 0;
    let nodePositions = new Map();
    let nodeGroups = new Map();
    let edgePaths = [];
    let schemaWarnings = validation.warnings || [];

    const overlay = document.createElement('div');
    overlay.className = 'cps-modal-overlay cps-viz-overlay';
    overlay.innerHTML = `
        <div class="cps-viz" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
            <header class="cps-viz-head">
                <div class="cps-viz-head-main">
                    <b>${escapeHtml(title)}</b>
                    <div class="cps-viz-head-meta">
                        <span class="cps-meta cps-viz-count"></span>
                        <span class="cps-viz-head-status" aria-live="polite"></span>
                    </div>
                </div>
                <div class="cps-viz-tools">
                    <div class="cps-viz-zoom-tools">
                        <button type="button" class="cps-icon-btn" data-viz-action="zoom-out" title="缩小"><i class="fa-solid fa-minus"></i></button>
                        <span class="cps-viz-zoom">100%</span>
                        <button type="button" class="cps-icon-btn" data-viz-action="zoom-in" title="放大"><i class="fa-solid fa-plus"></i></button>
                        <button type="button" class="cps-btn cps-btn-ghost" data-viz-action="fit">适配</button>
                        <button type="button" class="cps-btn cps-btn-ghost" data-viz-action="reset">100%</button>
                    </div>
                    <button type="button" class="cps-icon-btn cps-viz-close" data-viz-action="close" title="关闭" aria-label="关闭工作流可视化"><i class="fa-solid fa-xmark"></i></button>
                </div>
            </header>
            <div class="cps-viz-mobile-tabs" role="tablist" aria-label="工作流可视化视图">
                <button type="button" class="cps-viz-mobile-tab" data-viz-mobile-tab="list" role="tab" aria-selected="false"><i class="fa-solid fa-list-ul" aria-hidden="true"></i>节点列表</button>
                <button type="button" class="cps-viz-mobile-tab" data-viz-mobile-tab="canvas" role="tab" aria-selected="false"><i class="fa-solid fa-diagram-project" aria-hidden="true"></i>画布视图</button>
                <button type="button" class="cps-viz-mobile-tab" data-viz-mobile-tab="inspector" role="tab" aria-selected="false"><i class="fa-solid fa-sliders" aria-hidden="true"></i>节点属性</button>
            </div>
            <div class="cps-viz-body" data-mobile-view="list">
                <div class="cps-viz-stage">
                    <svg class="cps-viz-svg" xmlns="${SVG_NS}" tabindex="0" aria-label="节点拓扑画布"></svg>
                    <div class="cps-viz-hint">拖拽平移 · 双指/滚轮缩放 · 点击节点查看上下游</div>
                </div>
                <div class="cps-viz-nodelist" aria-label="节点列表"></div>
                <aside class="cps-viz-inspector" aria-label="节点参数"></aside>
            </div>
            <footer class="cps-viz-foot">
                <div class="cps-viz-warning"></div>
                <div class="cps-form-actions">
                    <button type="button" class="cps-btn cps-btn-ghost" data-viz-action="close">取消</button>
                    <button type="button" class="cps-btn cps-btn-primary" data-viz-action="apply">应用修改</button>
                </div>
            </footer>
        </div>`;

    const svg = overlay.querySelector('.cps-viz-svg');
    const stage = overlay.querySelector('.cps-viz-stage');
    const inspector = overlay.querySelector('.cps-viz-inspector');
    const nodeListEl = overlay.querySelector('.cps-viz-nodelist');
    const vizEl = overlay.querySelector('.cps-viz');
    const bodyEl = overlay.querySelector('.cps-viz-body');
    const zoomLabel = overlay.querySelector('.cps-viz-zoom');
    const countLabel = overlay.querySelector('.cps-viz-count');
    const statusLabel = overlay.querySelector('.cps-viz-head-status');
    const warningBox = overlay.querySelector('.cps-viz-warning');
    let mobileTab = isMobileViewport() ? 'list' : 'canvas';
    const warningTexts = [...schemaWarnings];
    const graph = svg.appendChild(document.createElementNS(SVG_NS, 'g'));
    graph.classList.add('cps-viz-graph');
    const defs = svg.appendChild(document.createElementNS(SVG_NS, 'defs'));
    defs.innerHTML = `
        <marker id="cps-viz-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" class="cps-viz-arrow-head"></path>
        </marker>`;

    const updateZoomLabel = () => {
        zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    };

    const applyTransform = () => {
        graph.setAttribute('transform', `translate(${translateX} ${translateY}) scale(${scale})`);
        updateZoomLabel();
    };

    const svgPoint = (event) => {
        const rect = svg.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const zoomAt = (delta, cx, cy) => {
        const oldScale = scale;
        const nextScale = Math.max(0.22, Math.min(2.2, oldScale * delta));
        if (nextScale === oldScale) return;
        const point = { x: Number.isFinite(cx) ? cx : svg.clientWidth / 2, y: Number.isFinite(cy) ? cy : svg.clientHeight / 2 };
        translateX = point.x - ((point.x - translateX) / oldScale) * nextScale;
        translateY = point.y - ((point.y - translateY) / oldScale) * nextScale;
        scale = nextScale;
        applyTransform();
    };

    const fitToView = () => {
        let maxX = 0;
        let maxY = 0;
        for (const position of nodePositions.values()) {
            maxX = Math.max(maxX, position.x + NODE_WIDTH);
            maxY = Math.max(maxY, position.y + NODE_HEIGHT);
        }
        const width = Math.max(1, maxX + PADDING);
        const height = Math.max(1, maxY + PADDING);
        const viewportW = Math.max(200, svg.clientWidth || stage.clientWidth);
        const viewportH = Math.max(200, svg.clientHeight || stage.clientHeight);
        scale = Math.max(0.22, Math.min(1.5, Math.min((viewportW - 40) / width, (viewportH - 40) / height)));
        translateX = Math.max(16, (viewportW - width * scale) / 2);
        translateY = Math.max(16, (viewportH - height * scale) / 2);
        applyTransform();
    };

    const resetZoom = () => {
        scale = 1;
        translateX = 20;
        translateY = 20;
        applyTransform();
    };

    function buildLayout() {
        const nodes = new Map(findWorkflowNodes(workflow).map(({ id, node }) => [String(id), node]));
        const depth = graphDepth(nodes);
        const layers = new Map();
        for (const [id, node] of nodes.entries()) {
            const d = depth.get(id) || 0;
            if (!layers.has(d)) layers.set(d, []);
            layers.get(d).push({ id, node });
        }
        nodePositions = new Map();
        for (const [d, items] of [...layers.entries()].sort((a, b) => a[0] - b[0])) {
            items.sort((a, b) => {
                const ax = Number(a.id);
                const bx = Number(b.id);
                if (Number.isFinite(ax) && Number.isFinite(bx)) return ax - bx;
                return String(a.id).localeCompare(String(b.id));
            });
            for (let row = 0; row < items.length; row += 1) {
                nodePositions.set(items[row].id, {
                    x: PADDING + d * (NODE_WIDTH + X_GAP),
                    y: PADDING + row * (NODE_HEIGHT + Y_GAP),
                    depth: d,
                });
            }
        }
    }

    function renderEdges() {
        for (const path of edgePaths) path.remove();
        edgePaths = [];
        for (const [targetId, node] of Object.entries(workflow)) {
            if (!isPlainObject(node)) continue;
            for (const [inputName, value] of Object.entries(node.inputs || {})) {
                if (!isLink(value)) continue;
                const sourceId = String(value[0]);
                const sourcePosition = nodePositions.get(sourceId);
                const targetPosition = nodePositions.get(targetId);
                if (!sourcePosition || !targetPosition) continue;
                const startX = sourcePosition.x + NODE_WIDTH;
                const startY = sourcePosition.y + NODE_HEIGHT / 2;
                const endX = targetPosition.x;
                const endY = targetPosition.y + NODE_HEIGHT / 2;
                const distance = Math.max(40, Math.abs(endX - startX));
                const path = document.createElementNS(SVG_NS, 'path');
                path.setAttribute('d', `M ${startX} ${startY} C ${startX + distance * 0.45} ${startY}, ${endX - distance * 0.45} ${endY}, ${endX} ${endY}`);
                path.classList.add('cps-viz-edge');
                path.setAttribute('marker-end', 'url(#cps-viz-arrow)');
                path.dataset.source = sourceId;
                path.dataset.target = targetId;
                path.dataset.input = inputName;
                graph.appendChild(path);
                edgePaths.push(path);
            }
        }
    }

    function nodeParameterPreview(node, limit = 3) {
        const inputs = Object.entries(node.inputs || {}).filter(([key]) => !/^(clip|model|vae|positive|negative|samples|images|latent_image)$/i.test(key));
        return inputs.slice(0, limit);
    }

    function renderNodes() {
        for (const group of nodeGroups.values()) group.remove();
        nodeGroups = new Map();
        for (const [id, position] of nodePositions.entries()) {
            const node = workflow[id];
            if (!isPlainObject(node)) continue;
            const group = document.createElementNS(SVG_NS, 'g');
            group.classList.add('cps-viz-node', `cps-viz-family-${familyForClass(node.class_type)}`);
            group.setAttribute('transform', `translate(${position.x} ${position.y})`);
            group.dataset.nodeId = id;
            group.setAttribute('role', 'button');
            group.setAttribute('tabindex', '0');
            group.setAttribute('aria-label', `节点 ${id}：${node.class_type}`);

            const body = document.createElementNS(SVG_NS, 'rect');
            body.setAttribute('width', NODE_WIDTH);
            body.setAttribute('height', NODE_HEIGHT);
            body.classList.add('cps-viz-node-bg');
            group.appendChild(body);

            const accent = document.createElementNS(SVG_NS, 'rect');
            accent.setAttribute('width', 4);
            accent.setAttribute('height', NODE_HEIGHT);
            accent.classList.add('cps-viz-node-accent');
            group.appendChild(accent);

            const title = document.createElementNS(SVG_NS, 'text');
            title.setAttribute('x', 14);
            title.setAttribute('y', 24);
            title.classList.add('cps-viz-node-title');
            title.textContent = truncate(node._meta?.title || node.class_type, 25);
            group.appendChild(title);

            const idText = document.createElementNS(SVG_NS, 'text');
            idText.setAttribute('x', NODE_WIDTH - 12);
            idText.setAttribute('y', 24);
            idText.setAttribute('text-anchor', 'end');
            idText.classList.add('cps-viz-node-id');
            idText.textContent = `#${id}`;
            group.appendChild(idText);

            const classText = document.createElementNS(SVG_NS, 'text');
            classText.setAttribute('x', 14);
            classText.setAttribute('y', 42);
            classText.classList.add('cps-viz-node-class');
            classText.textContent = truncate(node.class_type, 30);
            group.appendChild(classText);

            const inputs = nodeParameterPreview(node);
            if (inputs.length) {
                inputs.forEach(([key, value], row) => {
                    const text = document.createElementNS(SVG_NS, 'text');
                    text.setAttribute('x', 14);
                    text.setAttribute('y', 60 + row * 16);
                    text.classList.add('cps-viz-node-param');
                    text.textContent = `${key}: ${formatValue(value)}`;
                    group.appendChild(text);
                });
            } else {
                const text = document.createElementNS(SVG_NS, 'text');
                text.setAttribute('x', 14);
                text.setAttribute('y', 62);
                text.classList.add('cps-viz-node-param');
                text.textContent = '（没有可显示的参数）';
                group.appendChild(text);
            }

            const usage = getWorkflowPlaceholderUsage(node.inputs || {});
            if (usage.tokens.length) {
                const badge = document.createElementNS(SVG_NS, 'text');
                badge.setAttribute('x', 14);
                badge.setAttribute('y', NODE_HEIGHT - 12);
                badge.classList.add('cps-viz-node-badge');
                badge.textContent = `${usage.tokens.slice(0, 2).join(' ')}${usage.tokens.length > 2 ? ` +${usage.tokens.length - 2}` : ''}`;
                group.appendChild(badge);
            }

            group.addEventListener('click', (event) => {
                event.stopPropagation();
                if (wasDragging) return;
                selectNode(id);
            });
            group.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectNode(id);
                }
            });
            graph.appendChild(group);
            nodeGroups.set(id, group);
        }
    }

    function clearHighlight() {
        for (const group of nodeGroups.values()) {
            group.classList.remove('is-selected', 'is-upstream', 'is-downstream', 'is-dimmed');
        }
        for (const path of edgePaths) path.classList.remove('is-upstream', 'is-downstream', 'is-dimmed');
    }

    function highlightNode(nodeId) {
        clearHighlight();
        if (!nodeId) return;
        const { upstream, downstream } = getNodeNeighborhood(workflow, nodeId);
        for (const [id, group] of nodeGroups.entries()) {
            group.classList.remove('is-selected', 'is-upstream', 'is-downstream', 'is-dimmed');
            if (id === nodeId) group.classList.add('is-selected');
            else if (upstream.has(id)) group.classList.add('is-upstream');
            else if (downstream.has(id)) group.classList.add('is-downstream');
            else group.classList.add('is-dimmed');
        }
        for (const path of edgePaths) {
            path.classList.remove('is-upstream', 'is-downstream', 'is-dimmed');
            const inUpstream = upstream.has(path.dataset.source) || upstream.has(path.dataset.target) || path.dataset.target === nodeId;
            const inDownstream = downstream.has(path.dataset.source) || downstream.has(path.dataset.target) || path.dataset.source === nodeId;
            if (inUpstream && inDownstream) path.classList.add('is-upstream');
            else if (inDownstream) path.classList.add('is-downstream');
            else if (inUpstream) path.classList.add('is-upstream');
            else path.classList.add('is-dimmed');
        }
    }

    /* ------------------------------------------------------------------ */
    /* Inspector rendering helpers                                         */
    /* ------------------------------------------------------------------ */

    function quickRow(field, buttons, initial, current, appends = []) {
        const changed = initial !== undefined && JSON.stringify(initial) !== JSON.stringify(current);
        const parts = [];
        for (const item of buttons) {
            parts.push(`<button type="button" class="cps-viz-quick-btn" data-viz-set="${escapeHtml(field)}" data-viz-value="${escapeHtml(item.token)}" title="把 ${escapeHtml(field)} 设为 ${escapeHtml(item.token)}">${escapeHtml(item.label)}</button>`);
        }
        for (const item of appends) {
            parts.push(`<button type="button" class="cps-viz-quick-btn" data-viz-append="${escapeHtml(field)}" data-viz-value="${escapeHtml(item.token)}" title="在现有文本后追加 ${escapeHtml(item.token)}（已包含时不重复追加）">${escapeHtml(item.label)}</button>`);
        }
        parts.push(`<button type="button" class="cps-viz-quick-btn is-restore" data-viz-restore="${escapeHtml(field)}" title="恢复为打开可视化时的原始值" ${changed ? '' : 'disabled'}>恢复原值</button>`);
        return `<div class="cps-viz-quick" role="group" aria-label="${escapeHtml(field)} 快捷操作">${parts.join('')}</div>`;
    }

    function renderLoraSlotField(field, value, initial) {
        const current = typeof value.lora === 'string' ? value.lora : '';
        const numericEntries = Object.entries(value).filter(([prop, item]) => typeof item === 'number' && prop !== 'on');
        const hint = caps.loras.length === 0
            ? `<div class="cps-viz-field-hint" data-viz-empty-caps="1">${escapeHtml(EMPTY_CAPABILITIES_HINT)}</div>`
            : '';
        const changed = initial !== undefined && JSON.stringify(initial) !== JSON.stringify(value);
        return `
            <div class="cps-viz-field cps-viz-lora-slot" data-field="${escapeHtml(field)}">
                <label>${escapeHtml(field)} <span class="cps-pill">LoRA 槽位</span>${caps.loras.length ? `<span class="cps-viz-asset-tag">LoRA · ${caps.loras.length}</span>` : ''}</label>
                <div class="cps-viz-rgthree">
                    ${Object.prototype.hasOwnProperty.call(value, 'on')
        ? `<label class="cps-switch" title="启用/禁用该槽位"><input type="checkbox" data-rg-on="${escapeHtml(field)}" ${value.on ? 'checked' : ''}><span class="cps-switch-track"></span></label>`
        : ''}
                    ${comboControlHtml({
        value: current,
        placeholder: '选择或输入 LoRA…',
        list: 'loras',
        source: 'viz',
        inputAttrs: `data-rg-lora="${escapeHtml(field)}"`,
    })}
                    ${numericEntries.map(([prop, item]) => `<label class="cps-viz-mini-num"><span>${escapeHtml(prop)}</span><input type="number" step="any" data-rg-num="${escapeHtml(field)}" data-rg-prop="${escapeHtml(prop)}" value="${escapeHtml(item)}"></label>`).join('')}
                </div>
                ${hint}
                <div class="cps-viz-quick" role="group" aria-label="${escapeHtml(field)} 快捷操作">
                    <button type="button" class="cps-viz-quick-btn is-restore" data-viz-restore="${escapeHtml(field)}" title="恢复为打开可视化时的原始槽位设置" ${changed ? '' : 'disabled'}>恢复原值</button>
                </div>
            </div>`;
    }

    function renderStringField(node, key, value, initial) {
        const placeholder = isPlaceholderToken(value) ? value.trim() : '';
        const asset = assetBindingFor(key, caps);
        const paramToken = FIELD_PLACEHOLDER_MAP[key] || '';
        const promptLike = PROMPT_FIELD_RE.test(key);
        const isLong = promptLike || value.length > 52 || value.includes('\n');
        let displayValue = value;
        let control;
        if (asset) {
            const rawCurrent = asset.model ? stripModelPrefix(value) : value;
            displayValue = rawCurrent;
            control = comboControlHtml({
                value: displayValue,
                placeholder: `选择或输入 ${asset.label}…`,
                list: asset.listKey,
                source: 'viz',
                inputAttrs: `data-edit-field="${escapeHtml(key)}" data-edit-type="string" data-edit-asset="${escapeHtml(asset.listKey)}"${asset.model ? ' data-edit-model="1"' : ''}`,
            });
        } else if (isLong) {
            control = `<textarea rows="3" data-edit-field="${escapeHtml(key)}" data-edit-type="string">${escapeHtml(value)}</textarea>`;
        } else {
            control = `<input type="text" data-edit-field="${escapeHtml(key)}" data-edit-type="string" value="${escapeHtml(value)}">`;
        }
        const assetHint = asset && asset.list.length === 0
            ? `<div class="cps-viz-field-hint" data-viz-empty-caps="1">${escapeHtml(EMPTY_CAPABILITIES_HINT)}</div>`
            : '';
        const quickButtons = [];
        if (promptLike) {
            quickButtons.push({ token: '%prompt%', label: '设为 %prompt%' });
            quickButtons.push({ token: '%negative_prompt%', label: '设为 %negative_prompt%' });
        }
        if (paramToken) quickButtons.push({ token: paramToken, label: `设为 ${paramToken}` });
        const quick = quickButtons.length || promptLike
            ? quickRow(key, quickButtons, initial, value, promptLike ? [{ token: '%loras%', label: '追加 %loras%' }] : [])
            : '';
        const tag = asset
            ? `<span class="cps-viz-asset-tag">${escapeHtml(asset.label)} · ${asset.list.length}</span>`
            : (promptLike ? '<span class="cps-viz-asset-tag is-prompt">提示词</span>' : '');
        return `
            <div class="cps-viz-field ${placeholder ? 'has-placeholder' : ''}" data-field="${escapeHtml(key)}">
                <label>${escapeHtml(key)}${placeholder ? `<span class="cps-pill cps-pill-accent">${escapeHtml(placeholder)}</span>` : ''}${tag}</label>
                ${control}
                ${assetHint}
                ${quick}
            </div>`;
    }

    function renderNumericField(key, value, initial) {
        const placeholder = typeof value === 'string' && isPlaceholderToken(value) ? value.trim() : '';
        const token = FIELD_PLACEHOLDER_MAP[key] || '';
        const control = typeof value === 'number'
            ? `<input type="number" step="any" data-edit-field="${escapeHtml(key)}" data-edit-type="number" data-edit-numeric="1" value="${escapeHtml(value)}">`
            : `<input type="text" inputmode="decimal" data-edit-field="${escapeHtml(key)}" data-edit-type="number" data-edit-numeric="1" value="${escapeHtml(value)}" placeholder="${escapeHtml(token ? `数字或 ${token}` : '数字')}">`;
        const quick = token ? quickRow(key, [{ token, label: `设为 ${token}` }], initial, value) : '';
        return `
            <div class="cps-viz-field ${placeholder ? 'has-placeholder' : ''}" data-field="${escapeHtml(key)}">
                <label>${escapeHtml(key)}${placeholder ? `<span class="cps-pill cps-pill-accent">${escapeHtml(placeholder)}</span>` : ''}${token ? `<span class="cps-viz-asset-tag">${escapeHtml(token)}</span>` : ''}</label>
                ${control}
                ${quick}
            </div>`;
    }

    function renderInspector() {
        if (!selectedNodeId || !workflow[selectedNodeId]) {
            inspector.innerHTML = `
                <div class="cps-viz-empty">
                    <div class="cps-viz-empty-mark">◇</div>
                    <b>还没有选中节点</b>
                    <p>点击任意节点查看参数、占位符状态和上下游连接。</p>
                </div>`;
            return;
        }
        const node = workflow[selectedNodeId];
        const initialNode = initialInputs.get(String(selectedNodeId)) || {};
        const usage = getWorkflowPlaceholderUsage(node.inputs || {});
        const { upstream, downstream } = getNodeNeighborhood(workflow, selectedNodeId);
        const inputRows = Object.entries(node.inputs || {}).map(([key, value]) => {
            const initial = initialNode[key];
            if (isLink(value)) {
                const sourceId = String(value[0]);
                return `
                    <div class="cps-viz-field" data-field="${escapeHtml(key)}">
                        <label>${escapeHtml(key)}</label>
                        <div class="cps-viz-link-row">
                            <span class="cps-viz-link">← #${escapeHtml(sourceId)} 输出 ${value[1]}</span>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-jump="${escapeHtml(sourceId)}">定位上游</button>
                        </div>
                    </div>`;
            }
            if (typeof value === 'boolean') {
                return `
                    <div class="cps-viz-field" data-field="${escapeHtml(key)}">
                        <label>${escapeHtml(key)}</label>
                        <label class="cps-switch"><input type="checkbox" data-edit-field="${escapeHtml(key)}" data-edit-type="boolean" ${value ? 'checked' : ''}><span class="cps-switch-track"></span></label>
                    </div>`;
            }
            if (isLoraSlotValue(key, value)) {
                return renderLoraSlotField(key, value, initial);
            }
            if (typeof value === 'number' || (NUMERIC_PLACEHOLDER_FIELDS.has(key) && typeof value === 'string')) {
                return renderNumericField(key, value, initial);
            }
            if (typeof value === 'string') {
                return renderStringField(node, key, value, initial);
            }
            return `
                <div class="cps-viz-field" data-field="${escapeHtml(key)}">
                    <label>${escapeHtml(key)} <span class="cps-meta">JSON</span></label>
                    <textarea rows="3" data-edit-field="${escapeHtml(key)}" data-edit-type="json">${escapeHtml(JSON.stringify(value, null, 2))}</textarea>
                </div>`;
        }).join('');
        inspector.innerHTML = `
            <div class="cps-viz-inspector-head">
                <div>
                    <b class="cps-viz-inspector-title">${escapeHtml(node._meta?.title || node.class_type)}</b>
                    <div class="cps-meta">#${escapeHtml(selectedNodeId)} · ${escapeHtml(node.class_type)}</div>
                </div>
                <button type="button" class="cps-icon-btn" data-viz-action="clear-selection" title="取消选中"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="cps-viz-counts">
                <span class="cps-pill">上游 ${upstream.size}</span>
                <span class="cps-pill">下游 ${downstream.size}</span>
                ${usage.tokens.length ? `<span class="cps-pill cps-pill-accent">占位符 ${usage.tokens.length}</span>` : ''}
            </div>
            ${usage.tokens.length ? `<div class="cps-viz-usage">${usage.tokens.map((token) => `<span class="cps-pill cps-pill-accent">${escapeHtml(token)}</span>`).join(' ')}</div>` : ''}
            <div class="cps-viz-fields">${inputRows || '<div class="cps-meta">这个节点没有输入参数。</div>'}</div>`;

        const afterChange = () => {
            renderGraph({ preserveSelection: true });
            renderInspector();
        };

        const applyEdit = (input, rawValue, meta) => {
            const field = input.dataset.editField;
            let next = rawValue;
            try {
                if (meta.type === 'boolean') next = Boolean(rawValue);
                else if (meta.type === 'json') next = JSON.parse(String(rawValue));
                else if (meta.numeric) {
                    const text = String(rawValue).trim();
                    if (isPlaceholderToken(text)) next = text;
                    else {
                        const parsed = Number(text);
                        if (text === '' || !Number.isFinite(parsed)) throw new Error('数字无效');
                        next = parsed;
                    }
                } else if (meta.type === 'number') {
                    next = Number(rawValue);
                    if (!Number.isFinite(next)) throw new Error('数字无效');
                }
                if (meta.model && typeof next === 'string') next = stripModelPrefix(next);
                node.inputs[field] = next;
                input.classList.remove('is-invalid');
                afterChange();
            } catch (error) {
                input.classList.add('is-invalid');
                notify(`参数 ${field} 修改失败：${error.message}`, 'error');
            }
        };

        inspector.querySelectorAll('[data-edit-field]').forEach((input) => {
            input.addEventListener('change', () => {
                const meta = {
                    type: input.dataset.editType,
                    numeric: input.dataset.editNumeric === '1',
                    model: input.dataset.editModel === '1',
                };
                const rawValue = meta.type === 'boolean' ? input.checked : input.value;
                applyEdit(input, rawValue, meta);
            });
        });
        inspector.querySelectorAll('[data-viz-set]').forEach((button) => {
            button.addEventListener('click', () => {
                const field = button.dataset.vizSet;
                node.inputs[field] = button.dataset.vizValue;
                afterChange();
            });
        });
        inspector.querySelectorAll('[data-viz-append]').forEach((button) => {
            button.addEventListener('click', () => {
                const field = button.dataset.vizAppend;
                const token = button.dataset.vizValue;
                const current = typeof node.inputs[field] === 'string' ? node.inputs[field] : '';
                if (!current.includes(token)) {
                    const trimmed = current.replace(/\s+$/, '');
                    node.inputs[field] = trimmed ? `${trimmed}, ${token}` : token;
                }
                afterChange();
            });
        });
        inspector.querySelectorAll('[data-viz-restore]').forEach((button) => {
            button.addEventListener('click', () => {
                const field = button.dataset.vizRestore;
                const initial = initialNode[field];
                if (initial === undefined) return;
                node.inputs[field] = clone(initial);
                afterChange();
            });
        });
        inspector.querySelectorAll('[data-rg-on]').forEach((input) => {
            input.addEventListener('change', () => {
                const field = input.dataset.rgOn;
                const slot = isPlainObject(node.inputs[field]) ? node.inputs[field] : {};
                node.inputs[field] = { ...slot, on: Boolean(input.checked) };
                afterChange();
            });
        });
        inspector.querySelectorAll('[data-rg-lora]').forEach((input) => {
            input.addEventListener('change', () => {
                const field = input.dataset.rgLora;
                const slot = isPlainObject(node.inputs[field]) ? node.inputs[field] : {};
                node.inputs[field] = { ...slot, lora: String(input.value ?? '').trim() };
                afterChange();
            });
        });
        inspector.querySelectorAll('[data-rg-num]').forEach((input) => {
            input.addEventListener('change', () => {
                const field = input.dataset.rgNum;
                const prop = input.dataset.rgProp;
                const slot = isPlainObject(node.inputs[field]) ? node.inputs[field] : {};
                const parsed = Number(input.value);
                if (!Number.isFinite(parsed)) {
                    input.classList.add('is-invalid');
                    notify(`参数 ${field}.${prop} 修改失败：数字无效`, 'error');
                    return;
                }
                node.inputs[field] = { ...slot, [prop]: parsed };
                afterChange();
            });
        });
        inspector.querySelectorAll('[data-jump]').forEach((button) => {
            button.addEventListener('click', () => selectNode(button.dataset.jump));
        });
    }

    function setMobileTab(tab) {
        const next = ['list', 'canvas', 'inspector'].includes(tab) ? tab : 'list';
        mobileTab = next;
        bodyEl.dataset.mobileView = next;
        vizEl.dataset.mobileView = next;
        for (const button of overlay.querySelectorAll('[data-viz-mobile-tab]')) {
            const active = button.dataset.vizMobileTab === next;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-selected', active ? 'true' : 'false');
        }
        if (next === 'canvas') {
            requestAnimationFrame(() => fitToView());
        }
    }

    function updateNodeListSelection() {
        if (!nodeListEl) return;
        for (const card of nodeListEl.querySelectorAll('.cps-viz-node-card')) {
            const active = card.dataset.vizNodeId === selectedNodeId;
            card.classList.toggle('is-selected', active);
            card.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
    }

    function renderNodeList() {
        if (!nodeListEl) return;
        const ids = Object.keys(workflow).filter((id) => isPlainObject(workflow[id]));
        ids.sort((a, b) => {
            const an = Number(a);
            const bn = Number(b);
            if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
            return String(a).localeCompare(String(b));
        });
        nodeListEl.innerHTML = ids.map((id) => {
            const node = workflow[id];
            const usage = getWorkflowPlaceholderUsage(node.inputs || {});
            const params = Object.entries(node.inputs || {})
                .filter(([key, value]) => !isLink(value) && !/^(clip|model|vae|positive|negative|samples|images|latent_image)$/i.test(key))
                .slice(0, 2)
                .map(([key, value]) => `${key}: ${formatValue(value)}`)
                .join(' · ');
            return `<button type="button" class="cps-viz-node-card ${id === selectedNodeId ? 'is-selected' : ''}" data-viz-node-id="${escapeHtml(id)}" aria-pressed="${id === selectedNodeId ? 'true' : 'false'}">
                <span class="cps-viz-node-card-head"><b>#${escapeHtml(id)} · ${escapeHtml(truncate(node._meta?.title || node.class_type, 26))}</b></span>
                <span class="cps-viz-node-card-class">${escapeHtml(node.class_type)}</span>
                ${params ? `<span class="cps-viz-node-card-params">${escapeHtml(params)}</span>` : ''}
                ${usage.tokens.length ? `<span class="cps-viz-node-card-badges">${usage.tokens.slice(0, 4).map((token) => `<span class="cps-pill cps-pill-accent">${escapeHtml(token)}</span>`).join('')}${usage.tokens.length > 4 ? `<span class="cps-pill">+${usage.tokens.length - 4}</span>` : ''}</span>` : ''}
            </button>`;
        }).join('') || '<div class="cps-viz-empty"><b>工作流里没有节点</b><p>导入包含节点的 API Format JSON 后再试。</p></div>';
    }

    nodeListEl?.addEventListener('click', (event) => {
        const card = event.target.closest?.('.cps-viz-node-card');
        if (!card) return;
        selectNode(card.dataset.vizNodeId);
    });

    overlay.querySelectorAll('[data-viz-mobile-tab]').forEach((button) => {
        button.addEventListener('click', () => setMobileTab(button.dataset.vizMobileTab));
    });

    function selectNode(nodeId) {
        if (!workflow[nodeId]) return;
        selectedNodeId = String(nodeId);
        highlightNode(selectedNodeId);
        renderInspector();
        updateNodeListSelection();
        if (isMobileViewport() && mobileTab !== 'inspector') setMobileTab('inspector');
    }

    function renderGraph({ preserveSelection = false } = {}) {
        buildLayout();
        renderEdges();
        renderNodes();
        if (preserveSelection && selectedNodeId) highlightNode(selectedNodeId);
        if (!preserveSelection) clearHighlight();
        countLabel.textContent = `${Object.keys(workflow).length} 个节点 · ${edgePaths.length} 条连接`;
        warningTexts.length = 0;
        const usage = getWorkflowPlaceholderUsage(workflow);
        if (!usage.has('%prompt%')) {
            warningTexts.push('缺少 %prompt%：编辑区提示词不会进入工作流。请用「简易修改」绑定。');
        }
        if (!usage.has('%negative_prompt%')) {
            warningTexts.push('缺少 %negative_prompt%：负面提示词不会进入工作流。');
        }
        warningBox.textContent = warningTexts.join(' ');
        warningBox.classList.toggle('is-visible', warningTexts.length > 0);
        if (statusLabel) {
            const tokenCount = Array.isArray(usage.tokens) ? usage.tokens.length : 0;
            const missingPrompt = !usage.has('%prompt%');
            statusLabel.textContent = tokenCount ? `占位符 ${tokenCount} 项${missingPrompt ? ' · 缺 %prompt%' : ''}` : '未使用占位符';
            statusLabel.classList.toggle('is-warning', missingPrompt);
        }
        renderNodeList();
        if (!selectedNodeId) renderInspector();
    }

    let wasDragging = false;
    let dragging = false;
    let dragStart = null;
    let dragOrigin = null;
    const activePointers = new Map();
    let pinchState = null;

    function onWindowPointerMove(event) {
        if (activePointers.has(event.pointerId)) activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (activePointers.size >= 2) {
            const points = [...activePointers.values()].slice(0, 2);
            const dist = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
            const mid = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
            if (pinchState && pinchState.dist > 0 && dist > 0) {
                const rect = svg.getBoundingClientRect();
                const factor = dist / pinchState.dist;
                zoomAt(factor, mid.x - rect.left, mid.y - rect.top);
                translateX += mid.x - pinchState.mid.x;
                translateY += mid.y - pinchState.mid.y;
                applyTransform();
                wasDragging = true;
            }
            pinchState = { dist, mid };
            return;
        }
        if (!dragging) return;
        const point = svgPoint(event);
        const dx = point.x - dragStart.x;
        const dy = point.y - dragStart.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) wasDragging = true;
        translateX = dragOrigin.x + dx;
        translateY = dragOrigin.y + dy;
        applyTransform();
    }

    function onWindowPointerUp(event) {
        if (event && event.pointerId !== undefined) activePointers.delete(event.pointerId);
        if (activePointers.size < 2) pinchState = null;
        if (!dragging) return;
        dragging = false;
        stage.classList.remove('is-panning');
        setTimeout(() => { wasDragging = false; }, 0);
    }

    overlay.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (!target.closest('.cps-viz-stage')) return;
        if (target.closest('.cps-viz-node')) return;
        activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (activePointers.size === 1) {
            dragging = true;
            wasDragging = false;
            dragStart = svgPoint(event);
            dragOrigin = { x: translateX, y: translateY };
            stage.classList.add('is-panning');
        } else if (activePointers.size === 2) {
            dragging = false;
            wasDragging = true;
            pinchState = null;
        }
    });

    svg.addEventListener('wheel', (event) => {
        event.preventDefault();
        const point = svgPoint(event);
        const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
        zoomAt(factor, point.x, point.y);
    }, { passive: false });

    const keyHandler = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
        }
    };
    document.addEventListener('keydown', keyHandler);

    const resizeHandler = () => {
        if (mobileTab === 'canvas') fitToView();
    };
    window.addEventListener('resize', resizeHandler);

    const close = () => {
        if (activeVisualizer === controller) activeVisualizer = null;
        closeGlobalCombobox();
        document.removeEventListener('keydown', keyHandler);
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('pointerup', onWindowPointerUp);
        window.removeEventListener('resize', resizeHandler);
        overlay.remove();
    };

    overlay.querySelectorAll('[data-viz-action]').forEach((button) => {
        button.addEventListener('click', () => {
            const action = button.dataset.vizAction;
            if (action === 'close') close();
            else if (action === 'zoom-in') zoomAt(1.18);
            else if (action === 'zoom-out') zoomAt(1 / 1.18);
            else if (action === 'fit') fitToView();
            else if (action === 'reset') resetZoom();
            else if (action === 'clear-selection') {
                selectedNodeId = '';
                clearHighlight();
                renderInspector();
                updateNodeListSelection();
            } else if (action === 'apply') {
                try {
                    // Model dropdown values carry a "Checkpoint: "/"UNet: " prefix in
                    // the cached list; never write that prefix into workflow JSON.
                    for (const node of Object.values(workflow)) {
                        if (!isPlainObject(node) || !isPlainObject(node.inputs)) continue;
                        for (const key of ['ckpt_name', 'unet_name']) {
                            if (typeof node.inputs[key] === 'string') {
                                node.inputs[key] = stripModelPrefix(node.inputs[key]);
                            }
                        }
                    }
                    const result = validateWorkflowJson(workflow);
                    if (!result.ok) throw new Error(result.error);
                    onApply?.(result.workflow);
                    close();
                } catch (error) {
                    warningTexts.length = 0;
                    warningBox.textContent = `无法应用：${error.message}`;
                    warningBox.classList.add('is-visible');
                }
            }
        });
    });

    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
    });

    const controller = { close, getWorkflow: () => clone(workflow), caps };
    activeVisualizer = controller;
    document.body.appendChild(overlay);
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);
    setMobileTab(mobileTab);
    renderGraph();
    requestAnimationFrame(() => {
        if (mobileTab === 'canvas') fitToView();
        overlay.querySelector('.cps-viz')?.classList.add('is-ready');
    });
    return controller;
}

export function closeWorkflowVisualizer() {
    activeVisualizer?.close();
}

/**
 * Capabilities snapshot owned by the currently open visualizer. The shared
 * combobox manager asks for this when an inspector field has source "viz"
 * so its options always match the lists the inspector was rendered with.
 */
export function getVisualizerCapabilities() {
    return activeVisualizer?.caps || null;
}
