/**
 * Workflow engine:
 *  - validates ComfyUI API-format workflows
 *  - scans/maps placeholder bindings ("简易修改")
 *  - evaluates prompt triggers
 *  - assembles the final prompt and injects LoRAs
 *  - deep-replaces %placeholders% while preserving numbers vs strings
 */
import { cleanTagText, normalizeTagKey, serializeTagsForPrompt } from './promptParser.js';

export const PLACEHOLDERS = Object.freeze([
    { token: '%prompt%', label: '完整正面提示词', group: 'prompt', type: 'string', description: '前置固定词 + 触发词 + 动态标签 + LoRA 触发词 + 后置固定词' },
    { token: '%negative_prompt%', label: '完整负面提示词', group: 'prompt', type: 'string', description: '固定负面词 + 触发器追加的负面词' },
    { token: '%model%', label: '模型文件', group: 'model', type: 'string', description: '兼容 Checkpoint 与 UNETLoader，注入时会去掉前缀' },
    { token: '%vae%', label: 'VAE 文件', group: 'model', type: 'string' },
    { token: '%clip%', label: 'CLIP 文件', group: 'model', type: 'string' },
    { token: '%sampler%', label: '采样方法', group: 'sampler', type: 'string' },
    { token: '%scheduler%', label: '调度器', group: 'sampler', type: 'string' },
    { token: '%width%', label: '宽度', group: 'latent', type: 'number' },
    { token: '%height%', label: '高度', group: 'latent', type: 'number' },
    { token: '%steps%', label: '步数', group: 'sampler', type: 'number' },
    { token: '%cfg%', label: 'CFG', group: 'sampler', type: 'number' },
    { token: '%seed%', label: '种子', group: 'sampler', type: 'number' },
    { token: '%loras%', label: 'LoRA 标签串', group: 'lora', type: 'string', description: '没有可用 LoRA 节点时，把已选 LoRA 拼成 <lora:name:strength>' },
]);

const PLACEHOLDER_TOKENS = PLACEHOLDERS.map((item) => item.token);
const NUMERIC_PLACEHOLDERS = new Set(['%width%', '%height%', '%steps%', '%cfg%', '%seed%']);
const PLACEHOLDER_RE = /%(?:prompt|negative_prompt|model|vae|clip|sampler|scheduler|width|height|steps|cfg|seed|loras)%/g;

const TEXT_NODE_RE = /clip.*text.*encode|text.*encode|prompt.*node|weilin/i;
const SAMPLER_NODE_RE = /ksampler|sampler.*custom|samplercustom|efficient.*sampler/i;
const LATENT_NODE_RE = /empty.*latent|latent.*image|empty.*sd3.*latent/i;
const CHECKPOINT_NODE_RE = /checkpoint/i;
const UNET_NODE_RE = /unet.*loader|load.*diffusion.*model|unetloader/i;
const VAE_NODE_RE = /vae.*loader|vae/i;
const CLIP_LOADER_NODE_RE = /clip.*loader|dual.*clip/i;
const LORA_NODE_RE = /lora.*loader|lora/i;
const RGW_LORA_NODE_RE = /power.*lora|rgthree.*lora/i;

export function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function nowIso() {
    return new Date().toISOString();
}

/**
 * Accepts a JSON string, an API-format object, or the `{ prompt: {...} }`
 * wrapper some tools emit. Throws a user-facing error for UI-format workflows.
 */
export function normalizeWorkflowInput(input) {
    let value = input;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) {
            throw new Error('工作流 JSON 为空。请先粘贴 ComfyUI 导出的 API Format JSON。');
        }
        try {
            value = JSON.parse(trimmed);
        } catch (error) {
            throw new Error(`工作流 JSON 解析失败：${error.message}`);
        }
    }
    if (!isPlainObject(value)) {
        throw new Error('工作流必须是 JSON 对象。');
    }
    if (Array.isArray(value.nodes) || Array.isArray(value.links)) {
        throw new Error('这看起来是 ComfyUI 的界面保存格式（包含 nodes/links），不是 API Format。请在 ComfyUI 里使用「导出 (API)」，再粘贴导出的 JSON。');
    }
    if (isPlainObject(value.prompt) && Object.keys(value).length <= 3) {
        value = value.prompt;
    }
    if (!isPlainObject(value)) {
        throw new Error('工作流 JSON 没有节点对象。');
    }
    return clone(value);
}

export function findWorkflowNodes(workflow) {
    return Object.entries(workflow || {})
        .filter(([, node]) => isPlainObject(node) && typeof node.class_type === 'string')
        .map(([id, node]) => ({ id, node }));
}

function collectLinkProblems(workflow) {
    const warnings = [];
    const ids = new Set(Object.keys(workflow));
    const walk = (value, path, nodeId) => {
        if (Array.isArray(value)) {
            if (value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1])) {
                if (!ids.has(value[0])) {
                    warnings.push(`节点 ${nodeId} 的 ${path} 引用了不存在的节点 ${value[0]}。`);
                }
                return;
            }
            for (let index = 0; index < value.length; index += 1) {
                walk(value[index], `${path}[${index}]`, nodeId);
            }
            return;
        }
        if (isPlainObject(value)) {
            for (const [key, child] of Object.entries(value)) {
                walk(child, `${path}.${key}`, nodeId);
            }
        }
    };
    for (const [nodeId, node] of Object.entries(workflow)) {
        if (!isPlainObject(node)) continue;
        walk(node.inputs || {}, 'inputs', nodeId);
    }
    return warnings;
}

/**
 * @returns {{ok: boolean, error?: string, warnings: string[], workflow?: object, nodeCount?: number, hasPrompt?: boolean, hasNegativePrompt?: boolean}}
 */
export function validateWorkflowJson(input, { allowUiFormat = false } = {}) {
    const warnings = [];
    let workflow;
    try {
        if (allowUiFormat && isPlainObject(input) && Array.isArray(input.nodes)) {
            return {
                ok: false,
                error: '当前只接受 ComfyUI API Format；界面格式无法直接提交。请在 ComfyUI 使用「导出 (API)」。',
                warnings,
            };
        }
        workflow = normalizeWorkflowInput(input);
    } catch (error) {
        return { ok: false, error: error.message, warnings };
    }
    const keys = Object.keys(workflow);
    if (!keys.length) {
        return { ok: false, error: '工作流 JSON 没有任何节点。', warnings };
    }
    for (const [nodeId, node] of Object.entries(workflow)) {
        if (!isPlainObject(node)) {
            return { ok: false, error: `节点 ${nodeId} 不是对象。`, warnings };
        }
        if (typeof node.class_type !== 'string' || !node.class_type.trim()) {
            return { ok: false, error: `节点 ${nodeId} 缺少 class_type，可能不是 ComfyUI API Format。`, warnings };
        }
        if (node.inputs !== undefined && !isPlainObject(node.inputs)) {
            return { ok: false, error: `节点 ${nodeId} 的 inputs 不是对象。`, warnings };
        }
        if (!node.inputs) {
            warnings.push(`节点 ${nodeId} 没有 inputs，已自动按空对象处理。`);
            node.inputs = {};
        }
    }
    warnings.push(...collectLinkProblems(workflow));
    const usage = getWorkflowPlaceholderUsage(workflow);
    if (!usage.has('%prompt%')) {
        warnings.push('工作流里没有 %prompt%。编辑区的提示词不会自动进入工作流，请点击「简易修改」绑定 CLIPTextEncode 的 text 字段。');
    }
    if (!usage.has('%negative_prompt%')) {
        warnings.push('工作流里没有 %negative_prompt%。固定负面提示词不会进入工作流。');
    }
    return {
        ok: true,
        workflow,
        nodeCount: Object.keys(workflow).length,
        warnings,
        hasPrompt: usage.has('%prompt%'),
        hasNegativePrompt: usage.has('%negative_prompt%'),
        usage,
    };
}

/**
 * Recursively scans string values (not object keys) for placeholder tokens.
 */
export function getWorkflowPlaceholderUsage(workflow) {
    const found = new Map();
    const walk = (value, path) => {
        if (typeof value === 'string') {
            const matches = value.match(PLACEHOLDER_RE) || [];
            for (const token of matches) {
                if (!found.has(token)) found.set(token, []);
                found.get(token).push(path);
            }
            return;
        }
        if (Array.isArray(value)) {
            value.forEach((item, index) => walk(item, `${path}[${index}]`));
            return;
        }
        if (isPlainObject(value)) {
            for (const [key, child] of Object.entries(value)) {
                walk(child, path ? `${path}.${key}` : key);
            }
        }
    };
    walk(workflow, '');
    return {
        has: (token) => found.has(token),
        tokens: Array.from(found.keys()),
        paths: found,
    };
}

function getNodeInputs(node) {
    return isPlainObject(node?.inputs) ? node.inputs : {};
}

function isLink(value) {
    return Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1]);
}

export function getWorkflowNodeMap(workflow) {
    const map = new Map();
    for (const [id, node] of Object.entries(workflow || {})) {
        if (isPlainObject(node)) map.set(String(id), node);
    }
    return map;
}

/**
 * Computes ancestors and descendants of one node for the visualizer highlight.
 */
export function getNodeNeighborhood(workflow, nodeId) {
    const nodes = getWorkflowNodeMap(workflow);
    const upstream = new Set();
    const downstream = new Set();
    const visitUp = (id) => {
        const node = nodes.get(String(id));
        if (!node) return;
        for (const value of Object.values(getNodeInputs(node))) {
            if (isLink(value)) {
                const parentId = String(value[0]);
                if (!upstream.has(parentId) && parentId !== String(nodeId)) {
                    upstream.add(parentId);
                    visitUp(parentId);
                }
            }
        }
    };
    const visitDown = (id) => {
        for (const [candidateId, node] of nodes.entries()) {
            if (downstream.has(candidateId)) continue;
            for (const value of Object.values(getNodeInputs(node))) {
                if (isLink(value) && String(value[0]) === String(id)) {
                    downstream.add(candidateId);
                    visitDown(candidateId);
                    break;
                }
            }
        }
    };
    visitUp(nodeId);
    visitDown(nodeId);
    return { upstream, downstream };
}

export function getBindableOptions(nodeClass, field) {
    const cls = String(nodeClass || '');
    const name = String(field || '');
    if (/text|prompt/i.test(name) && TEXT_NODE_RE.test(cls)) {
        return ['%prompt%', '%negative_prompt%', '%loras%'];
    }
    if (name === 'ckpt_name' || name === 'unet_name') return ['%model%'];
    if (name === 'vae_name') return ['%vae%'];
    if (/^clip_name\d?$/.test(name)) return ['%clip%'];
    if (name === 'sampler_name') return ['%sampler%'];
    if (name === 'scheduler') return ['%scheduler%'];
    if (name === 'width') return ['%width%'];
    if (name === 'height') return ['%height%'];
    if (name === 'steps') return ['%steps%'];
    if (name === 'cfg') return ['%cfg%'];
    if (name === 'seed' || name === 'noise_seed' || name === 'rand_seed') return ['%seed%'];
    if (name === 'lora_name') return [];
    return [];
}

function placeholderInValue(value) {
    if (typeof value !== 'string') return '';
    const match = value.trim().match(/^%[a-z_]+%$/);
    return match ? match[0] : '';
}

/**
 * Returns every mapping-relevant node field with its current value.
 */
export function scanWorkflow(workflowInput) {
    const validation = validateWorkflowJson(workflowInput);
    if (!validation.ok) {
        return { ok: false, error: validation.error, rows: [], warnings: validation.warnings, workflow: null };
    }
    const workflow = validation.workflow;
    const rows = [];
    for (const { id, node } of findWorkflowNodes(workflow)) {
        const cls = node.class_type;
        const inputs = getNodeInputs(node);
        const addRow = (field, label, options = null) => {
            if (!(field in inputs)) return;
            const value = inputs[field];
            const optionList = options ?? getBindableOptions(cls, field);
            if (!optionList.length) return;
            rows.push({
                nodeId: id,
                classType: cls,
                field,
                label,
                value,
                currentPlaceholder: placeholderInValue(value),
                options: optionList,
            });
        };

        if (TEXT_NODE_RE.test(cls)) {
            addRow('text', '文本编码 text');
            addRow('text_g', '文本编码 text_g');
            addRow('text_l', '文本编码 text_l');
        }
        if (SAMPLER_NODE_RE.test(cls)) {
            addRow('seed', '种子 seed');
            addRow('noise_seed', '种子 noise_seed');
            addRow('rand_seed', '种子 rand_seed');
            addRow('steps', '步数 steps');
            addRow('cfg', 'CFG');
            addRow('sampler_name', '采样器 sampler_name');
            addRow('scheduler', '调度器 scheduler');
        }
        if (LATENT_NODE_RE.test(cls) || (('width' in inputs) && ('height' in inputs))) {
            addRow('width', '宽度 width');
            addRow('height', '高度 height');
        }
        if (CHECKPOINT_NODE_RE.test(cls) || 'ckpt_name' in inputs) {
            addRow('ckpt_name', '模型 ckpt_name');
        }
        if (UNET_NODE_RE.test(cls) || 'unet_name' in inputs) {
            addRow('unet_name', '模型 unet_name');
        }
        if (VAE_NODE_RE.test(cls) || 'vae_name' in inputs) {
            addRow('vae_name', 'VAE');
        }
        if (CLIP_LOADER_NODE_RE.test(cls) || /^clip_name\d?$/.test(Object.keys(inputs).find((key) => /^clip_name\d?$/.test(key)) || '')) {
            addRow('clip_name', 'CLIP clip_name');
            addRow('clip_name1', 'CLIP clip_name1');
            addRow('clip_name2', 'CLIP clip_name2');
            addRow('clip_name3', 'CLIP clip_name3');
        }
        // LoraLoader rows are displayed as read-only in the mapping dialog:
        // the LoRA stack fills them automatically.
        if (LORA_NODE_RE.test(cls) && !RGW_LORA_NODE_RE.test(cls)) {
            rows.push({
                nodeId: id,
                classType: cls,
                field: 'lora_name',
                label: 'LoRA（由 LoRA 栈自动填充）',
                value: inputs.lora_name ?? '',
                currentPlaceholder: '',
                options: [],
                readOnlyReason: '这个字段由「LoRA 堆叠」自动管理；在映射窗口里只需要确认节点存在。',
            });
        }
    }
    return {
        ok: true,
        rows,
        warnings: validation.warnings,
        workflow,
        nodes: findWorkflowNodes(workflow),
    };
}

function setNodeInput(workflow, nodeId, field, value) {
    const node = workflow[nodeId];
    if (!node) return false;
    node.inputs = isPlainObject(node.inputs) ? node.inputs : {};
    node.inputs[field] = value;
    return true;
}

/**
 * Applies mapping rows `{nodeId, field, placeholder}`. An empty placeholder means
 * "leave this field alone".
 */
export function applyBindings(workflowInput, rows) {
    const validation = validateWorkflowJson(workflowInput);
    if (!validation.ok) throw new Error(validation.error);
    const workflow = clone(validation.workflow);
    const applied = [];
    for (const row of rows || []) {
        if (!row || !row.nodeId || !row.field || !row.placeholder) continue;
        if (!PLACEHOLDER_TOKENS.includes(row.placeholder)) continue;
        if (setNodeInput(workflow, row.nodeId, row.field, row.placeholder)) {
            applied.push({ nodeId: row.nodeId, field: row.field, placeholder: row.placeholder });
        }
    }
    return { workflow, applied };
}

function resolveTextNodeIdForLink(workflow, linkValue) {
    if (!isLink(linkValue)) return '';
    const nodeId = String(linkValue[0]);
    const visited = new Set();
    let currentId = nodeId;
    for (let guard = 0; guard < 12; guard += 1) {
        if (visited.has(currentId)) return '';
        visited.add(currentId);
        const node = workflow[currentId];
        if (!node) return '';
        if (TEXT_NODE_RE.test(node.class_type)) return currentId;
        // Follow a single conditioning/link input when the sampler points at a
        // helper node instead of the text encoder directly.
        const inputs = getNodeInputs(node);
        const nextLink = Object.entries(inputs).find(([key, value]) => {
            if (!isLink(value)) return false;
            return /positive|negative|conditioning|text|clip/i.test(key);
        });
        if (!nextLink) return '';
        currentId = String(nextLink[1][0]);
    }
    return '';
}

/**
 * One-click best-effort binding for standard ComfyUI workflows.
 */
export function autoBindWorkflow(workflowInput) {
    const validation = validateWorkflowJson(workflowInput);
    if (!validation.ok) throw new Error(validation.error);
    const workflow = clone(validation.workflow);
    const bindings = [];
    const notes = [];
    const nodeEntries = findWorkflowNodes(workflow);

    const chooseTextField = (nodeId, { preferNegative = false } = {}) => {
        const node = workflow[nodeId];
        if (!node) return '';
        const fields = ['text', 'text_g', 'text_l'].filter((field) => typeof node.inputs?.[field] === 'string');
        if (!fields.length) return '';
        if (preferNegative && fields.includes('text')) return 'text';
        return fields[0];
    };

    const samplerEntries = nodeEntries.filter(({ node }) => SAMPLER_NODE_RE.test(node.class_type));
    let positiveNodeId = '';
    let negativeNodeId = '';
    for (const { node } of samplerEntries) {
        const inputs = getNodeInputs(node);
        if (!positiveNodeId && isLink(inputs.positive)) {
            positiveNodeId = resolveTextNodeIdForLink(workflow, inputs.positive);
        }
        if (!negativeNodeId && isLink(inputs.negative)) {
            negativeNodeId = resolveTextNodeIdForLink(workflow, inputs.negative);
        }
        if (positiveNodeId && negativeNodeId) break;
    }
    if (!positiveNodeId || !negativeNodeId) {
        const textNodes = nodeEntries.filter(({ node }) => TEXT_NODE_RE.test(node.class_type));
        for (const entry of textNodes) {
            if (!positiveNodeId && !negativeNodeId) {
                positiveNodeId = entry.id;
            } else if (!negativeNodeId) {
                negativeNodeId = entry.id;
            }
        }
        if (positiveNodeId) notes.push('按节点顺序推断正面文本编码节点，请检查 mapping 是否正确。');
        if (negativeNodeId) notes.push('按节点顺序推断负面文本编码节点，请检查 mapping 是否正确。');
    }

    if (positiveNodeId) {
        const field = chooseTextField(positiveNodeId);
        if (field) {
            workflow[positiveNodeId].inputs[field] = '%prompt%';
            bindings.push({ nodeId: positiveNodeId, field, placeholder: '%prompt%' });
        }
    } else {
        notes.push('没有找到可绑定 %prompt% 的 CLIPTextEncode 节点。');
    }
    if (negativeNodeId && negativeNodeId !== positiveNodeId) {
        const field = chooseTextField(negativeNodeId, { preferNegative: true });
        if (field) {
            workflow[negativeNodeId].inputs[field] = '%negative_prompt%';
            bindings.push({ nodeId: negativeNodeId, field, placeholder: '%negative_prompt%' });
        }
    } else if (!negativeNodeId) {
        notes.push('没有找到可绑定 %negative_prompt% 的第二个文本编码节点。');
    } else {
        notes.push('正负提示词似乎指向同一个文本节点，未自动绑定负面词。');
    }

    for (const { id, node } of nodeEntries) {
        const inputs = getNodeInputs(node);
        if (SAMPLER_NODE_RE.test(node.class_type) && 'steps' in inputs) {
            workflow[id].inputs.steps = '%steps%';
            bindings.push({ nodeId: id, field: 'steps', placeholder: '%steps%' });
        }
        if ('cfg' in inputs) {
            workflow[id].inputs.cfg = '%cfg%';
            bindings.push({ nodeId: id, field: 'cfg', placeholder: '%cfg%' });
        }
        if ('sampler_name' in inputs) {
            workflow[id].inputs.sampler_name = '%sampler%';
            bindings.push({ nodeId: id, field: 'sampler_name', placeholder: '%sampler%' });
        }
        if ('scheduler' in inputs) {
            workflow[id].inputs.scheduler = '%scheduler%';
            bindings.push({ nodeId: id, field: 'scheduler', placeholder: '%scheduler%' });
        }
        for (const seedField of ['seed', 'noise_seed', 'rand_seed']) {
            if (seedField in inputs) {
                workflow[id].inputs[seedField] = '%seed%';
                bindings.push({ nodeId: id, field: seedField, placeholder: '%seed%' });
            }
        }
        if ((LATENT_NODE_RE.test(node.class_type) || ('width' in inputs && 'height' in inputs))) {
            if ('width' in inputs) {
                workflow[id].inputs.width = '%width%';
                bindings.push({ nodeId: id, field: 'width', placeholder: '%width%' });
            }
            if ('height' in inputs) {
                workflow[id].inputs.height = '%height%';
                bindings.push({ nodeId: id, field: 'height', placeholder: '%height%' });
            }
        }
        if ('ckpt_name' in inputs) {
            workflow[id].inputs.ckpt_name = '%model%';
            bindings.push({ nodeId: id, field: 'ckpt_name', placeholder: '%model%' });
        }
        if ('unet_name' in inputs) {
            workflow[id].inputs.unet_name = '%model%';
            bindings.push({ nodeId: id, field: 'unet_name', placeholder: '%model%' });
        }
        if ('vae_name' in inputs) {
            workflow[id].inputs.vae_name = '%vae%';
            bindings.push({ nodeId: id, field: 'vae_name', placeholder: '%vae%' });
        }
        for (const clipField of ['clip_name', 'clip_name1', 'clip_name2', 'clip_name3']) {
            if (clipField in inputs) {
                workflow[id].inputs[clipField] = '%clip%';
                bindings.push({ nodeId: id, field: clipField, placeholder: '%clip%' });
                if (clipField !== 'clip_name') {
                    notes.push('DualCLIPLoader 可能需要两份不同的 CLIP 文件；%clip% 会填入同一个值，请按实际模型手动调整。');
                }
            }
        }
    }

    return {
        workflow,
        bindings,
        notes: Array.from(new Set(notes)),
    };
}

/* -------------------------------------------------------------------------- */
/* LoRA planning and injection                                                */
/* -------------------------------------------------------------------------- */

export function normalizeModelValue(model) {
    return String(model ?? '')
        .replace(/^(checkpoint|unet|unetloader)\s*[:：]\s*/i, '')
        .trim();
}

export function normalizeLoraFilename(name) {
    return String(name ?? '').trim().replace(/^<lora:/, '').replace(/>$/, '');
}

export function buildLoraSyntax(lora) {
    const name = normalizeLoraFilename(lora.name);
    const strength = Number(lora.strengthModel);
    const value = Number.isFinite(strength) ? strength : 1;
    return `<lora:${name}:${Number(value.toFixed(4))}>`;
}

export function normalizeLoraSyntax(text) {
    return String(text ?? '').replace(/<lora:([^>]+)>/gi, (match, inner) => {
        const parts = String(inner).split(':');
        const name = parts[0]?.trim();
        if (!name) return match;
        let strength = parts.length > 1 ? Number(parts[parts.length - 1]) : 1;
        if (!Number.isFinite(strength)) {
            // A filename can legitimately contain a colon on Windows paths, but
            // ComfyUI's prompt syntax expects name:strength. If the tail is not a
            // number, keep the whole inner text as the name and append strength.
            const lastColon = String(inner).lastIndexOf(':');
            const tail = Number(String(inner).slice(lastColon + 1));
            if (String(inner).includes(':') && Number.isFinite(tail)) {
                strength = tail;
            } else {
                return `<lora:${String(inner).trim()}:1>`;
            }
        }
        if (!Number.isFinite(strength)) strength = 1;
        return `<lora:${name}:${Number(strength.toFixed(4))}>`;
    });
}

function isRgthreeNode(node) {
    return RGW_LORA_NODE_RE.test(node?.class_type || '');
}

function hasLoraSlots(node) {
    return Object.keys(getNodeInputs(node)).some((key) => /^lora/i.test(key) || /^lora_\d+$/i.test(key));
}

/**
 * @returns {{mode: 'rgthree'|'nodes'|'prompt', nodeLoras: object[], overflowLoras: object[], promptLoraTags: object[], slotCount: number}}
 */
export function planLoraApplication(workflowInput, loras) {
    const enabled = (loras || []).filter((lora) => lora && lora.enabled !== false && String(lora.name || '').trim());
    const emptyPlan = { mode: 'prompt', nodeLoras: [], overflowLoras: enabled, promptLoraTags: [], slotCount: 0 };
    let workflow;
    try {
        const validation = validateWorkflowJson(workflowInput);
        if (!validation.ok) return { ...emptyPlan, error: validation.error };
        workflow = validation.workflow;
    } catch (error) {
        return { ...emptyPlan, error: error.message };
    }
    const rgthreeNodes = findWorkflowNodes(workflow).filter(({ node }) => isRgthreeNode(node) && hasLoraSlots(node));
    if (rgthreeNodes.length) {
        return {
            mode: 'rgthree',
            nodeLoras: enabled,
            overflowLoras: [],
            promptLoraTags: [],
            slotCount: Number.POSITIVE_INFINITY,
        };
    }
    const loraNodes = findWorkflowNodes(workflow).filter(({ node }) => {
        return !isRgthreeNode(node) && /^lora/i.test(node.class_type || '') && ('lora_name' in getNodeInputs(node));
    });
    if (loraNodes.length) {
        const capacity = loraNodes.length;
        const nodeLoras = enabled.slice(0, capacity);
        const overflowLoras = enabled.slice(capacity);
        return {
            mode: 'nodes',
            nodeLoras,
            overflowLoras,
            promptLoraTags: [],
            slotCount: capacity,
        };
    }
    return emptyPlan;
}

function applyRgthreeLoras(workflow, nodeId, loras) {
    const node = workflow[nodeId];
    if (!node) return 0;
    node.inputs = isPlainObject(node.inputs) ? node.inputs : {};
    const slotKeys = Object.keys(node.inputs)
        .filter((key) => {
            const value = node.inputs[key];
            return /^lora/i.test(key) && isPlainObject(value) && ('lora' in value || 'on' in value || 'strength' in value);
        })
        .sort((a, b) => {
            const ai = Number(a.match(/\d+/)?.[0] || 0);
            const bi = Number(b.match(/\d+/)?.[0] || 0);
            return ai - bi;
        });
    let applied = 0;
    for (let index = 0; index < loras.length; index += 1) {
        const lora = loras[index];
        let key = slotKeys[index];
        if (!key) {
            let serial = slotKeys.length + 1;
            while (node.inputs[`lora_${serial}`]) serial += 1;
            key = `lora_${serial}`;
            node.inputs[key] = { on: true, lora: '', strength: 1 };
            slotKeys.push(key);
        }
        const existing = isPlainObject(node.inputs[key]) ? node.inputs[key] : {};
        node.inputs[key] = {
            ...existing,
            on: true,
            lora: normalizeLoraFilename(lora.name),
            strength: Number.isFinite(Number(lora.strengthModel)) ? Number(lora.strengthModel) : 1,
        };
        applied += 1;
    }
    // Disable leftover active slots so stale LoRAs from the preset do not ride along.
    for (let index = loras.length; index < slotKeys.length; index += 1) {
        const key = slotKeys[index];
        if (!isPlainObject(node.inputs[key])) continue;
        if (node.inputs[key].on) {
            node.inputs[key] = { ...node.inputs[key], on: false };
        }
    }
    return applied;
}

function applyNodeLoras(workflow, loras) {
    const nodes = findWorkflowNodes(workflow).filter(({ node }) => {
        return !isRgthreeNode(node) && /^lora/i.test(node.class_type || '') && ('lora_name' in getNodeInputs(node));
    });
    let count = 0;
    for (let index = 0; index < nodes.length && index < loras.length; index += 1) {
        const { id, node } = nodes[index];
        const lora = loras[index];
        node.inputs = isPlainObject(node.inputs) ? node.inputs : {};
        node.inputs.lora_name = normalizeLoraFilename(lora.name);
        if ('strength_model' in node.inputs) {
            node.inputs.strength_model = Number.isFinite(Number(lora.strengthModel)) ? Number(lora.strengthModel) : 1;
        }
        if ('strength_clip' in node.inputs) {
            node.inputs.strength_clip = Number.isFinite(Number(lora.strengthClip)) ? Number(lora.strengthClip) : 1;
        }
        count += 1;
    }
    return count;
}

/**
 * Applies a previously computed LoRA plan to a resolved workflow. `%loras%`
 * still works on its own; this function only fills real LoRA nodes.
 */
export function injectLoraNodes(workflowInput, plan) {
    if (!plan || !plan.nodeLoras?.length) {
        return { workflow: clone(workflowInput), injected: 0 };
    }
    const workflow = clone(workflowInput);
    let injected = 0;
    if (plan.mode === 'rgthree') {
        const rgthreeNodes = findWorkflowNodes(workflow).filter(({ node }) => isRgthreeNode(node) && hasLoraSlots(node));
        if (rgthreeNodes.length) {
            injected += applyRgthreeLoras(workflow, rgthreeNodes[0].id, plan.nodeLoras);
        }
    } else if (plan.mode === 'nodes') {
        injected += applyNodeLoras(workflow, plan.nodeLoras);
    }
    return { workflow, injected };
}

/* -------------------------------------------------------------------------- */
/* Trigger evaluation                                                         */
/* -------------------------------------------------------------------------- */

function splitPatternTerms(pattern) {
    return String(pattern ?? '')
        .split(/[|\n]/)
        .map((term) => term.trim())
        .filter(Boolean);
}

function makeRegex(rule) {
    const raw = String(rule.pattern || '').trim();
    if (!raw) return null;
    if (rule.mode !== 'regex') {
        const terms = splitPatternTerms(raw);
        if (!terms.length) return null;
        const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
        return new RegExp(escaped, 'gi');
    }
    const slash = raw.match(/^\/(.*)\/([a-z]+)?$/is);
    try {
        if (slash) {
            const flags = (slash[2] || 'i').includes('g') ? slash[2] : `${slash[2] || 'i'}g`;
            return new RegExp(slash[1], flags);
        }
        return new RegExp(raw, 'gi');
    } catch (error) {
        throw new Error(`正则表达式无效：${error.message}`);
    }
}

function getRuleSourceText(rule, context) {
    switch (rule.source) {
        case 'editor':
            return String(context.editorText || '');
        case 'character':
            return String(context.characterName || '');
        case 'chat_latest':
        default:
            return String(context.chatText || '');
    }
}

/**
 * Evaluates all enabled rules and returns append/replace/enable-lora instructions.
 * Replacement actions rewrite `context.editorText` for the generation only; the
 * user's editor text is not modified.
 */
export function evaluateTriggers(triggersOrRules, context = {}) {
    const rules = Array.isArray(triggersOrRules)
        ? triggersOrRules
        : Array.isArray(triggersOrRules?.rules)
            ? triggersOrRules.rules
            : [];
    const enabledMaster = Array.isArray(triggersOrRules) ? true : triggersOrRules?.enabled !== false;
    const result = {
        matches: [],
        appendPre: [],
        appendPost: [],
        appendNegative: [],
        enableLoraNames: [],
        errors: [],
        replacedEditorText: String(context.editorText || ''),
        replacementCount: 0,
    };
    if (!enabledMaster) {
        return result;
    }
    for (const rule of rules) {
        if (!rule || rule.enabled === false) continue;
        let regex;
        try {
            regex = makeRegex(rule);
        } catch (error) {
            result.errors.push(`${rule.name || '未命名规则'}：${error.message}`);
            continue;
        }
        if (!regex) continue;
        const sourceText = getRuleSourceText(rule, context);
        regex.lastIndex = 0;
        if (!regex.test(sourceText)) continue;
        regex.lastIndex = 0;
        result.matches.push({ rule, source: rule.source, pattern: rule.pattern });
        switch (rule.action) {
            case 'append_pre':
                if (rule.value) result.appendPre.push(rule.value);
                break;
            case 'append_post':
                if (rule.value) result.appendPost.push(rule.value);
                break;
            case 'append_negative':
                if (rule.value) result.appendNegative.push(rule.value);
                break;
            case 'replace': {
                if (!rule.value) break;
                try {
                    const replaceRegex = makeRegex(rule);
                    if (replaceRegex) {
                        replaceRegex.lastIndex = 0;
                        const before = result.replacedEditorText;
                        result.replacedEditorText = result.replacedEditorText.replace(replaceRegex, rule.value);
                        if (before !== result.replacedEditorText) {
                            result.replacementCount += 1;
                            result.matches.at(-1).actionValue = rule.value;
                        }
                    }
                } catch (error) {
                    result.errors.push(`${rule.name || '未命名规则'} 替换失败：${error.message}`);
                }
                break;
            }
            case 'enable_lora':
                if (rule.loraName) result.enableLoraNames.push(rule.loraName);
                break;
            default:
                break;
        }
    }
    result.enableLoraNames = Array.from(new Set(result.enableLoraNames));
    return result;
}

/* -------------------------------------------------------------------------- */
/* Prompt assembly                                                            */
/* -------------------------------------------------------------------------- */

function cleanPart(value) {
    return String(value ?? '').trim().replace(/^,\s*/, '').replace(/,\s*$/, '');
}

function joinPromptParts(parts) {
    return parts
        .map(cleanPart)
        .filter(Boolean)
        .join(', ')
        .replace(/,\s*,+/g, ', ')
        .replace(/[\t ]+/g, ' ')
        .replace(/,\s*$/, '')
        .trim();
}

function includesNormalized(haystack, needle) {
    const a = String(haystack || '').toLowerCase();
    const b = String(needle || '').trim().toLowerCase();
    if (!b) return true;
    return a.includes(b);
}

/**
 * @param {object} options
 * @param {object} options.fixedPreset
 * @param {object[]} options.editorTags
 * @param {object[]} options.loras
 * @param {object} [options.triggerResult]
 * @param {string[]} [options.extraPromptLoraTags]
 * @param {boolean} [options.fixLoraSyntax]
 * @returns {{positive: string, negative: string, segments: object}}
 */
export function assemblePrompts({
    fixedPreset = {},
    editorTags = [],
    loras = [],
    triggerResult = {},
    extraPromptLoraTags = [],
    fixLoraSyntax = true,
}) {
    const dynamic = serializeTagsForPrompt(editorTags);
    const enabledLoras = (loras || []).filter((lora) => lora && lora.enabled !== false && lora.name);
    const loraTriggers = [];
    for (const lora of enabledLoras) {
        const trigger = cleanPart(lora.trigger);
        if (!trigger) continue;
        if (includesNormalized(dynamic, trigger)) continue;
        if (loraTriggers.some((item) => includesNormalized(item, trigger))) continue;
        loraTriggers.push(trigger);
    }
    const loraSyntax = Array.from(new Set(extraPromptLoraTags.map(cleanPart).filter(Boolean)));
    const preParts = [fixedPreset.pre, ...(triggerResult.appendPre || [])];
    const postParts = [...(triggerResult.appendPost || []), fixedPreset.post];
    const positiveParts = [cleanPart(fixedPreset.pre), ...(triggerResult.appendPre || []).map(cleanPart), dynamic, ...loraTriggers, ...loraSyntax, ...(triggerResult.appendPost || []).map(cleanPart), cleanPart(fixedPreset.post)];
    const negativeParts = [cleanPart(fixedPreset.negative), ...(triggerResult.appendNegative || []).map(cleanPart)];

    let positive = joinPromptParts(positiveParts);
    let negative = joinPromptParts(negativeParts);
    if (fixLoraSyntax) {
        positive = normalizeLoraSyntax(positive);
        negative = normalizeLoraSyntax(negative);
    }
    return {
        positive,
        negative,
        segments: {
            pre: fixedPreset.pre || '',
            triggerPre: (triggerResult.appendPre || []).join(', '),
            dynamic,
            loraTriggers: loraTriggers.join(', '),
            loraSyntax: loraSyntax.join(', '),
            triggerPost: (triggerResult.appendPost || []).join(', '),
            post: fixedPreset.post || '',
            negative: fixedPreset.negative || '',
            triggerNegative: (triggerResult.appendNegative || []).join(', '),
            replacedEditorText: triggerResult.replacedEditorText || '',
        },
        preParts,
        postParts,
    };
}

/**
 * Builds the typed value map used by deep placeholder replacement.
 */
export function buildPlaceholderContext({
    positive = '',
    negative = '',
    model = '',
    vae = '',
    clip = '',
    sampler = 'euler',
    scheduler = 'normal',
    width = 832,
    height = 1216,
    steps = 28,
    cfg = 6,
    seed = -1,
    lorasText = '',
}) {
    return {
        '%prompt%': String(positive ?? ''),
        '%negative_prompt%': String(negative ?? ''),
        '%model%': normalizeModelValue(model),
        '%vae%': String(vae ?? ''),
        '%clip%': String(clip ?? ''),
        '%sampler%': String(sampler ?? 'euler'),
        '%scheduler%': String(scheduler ?? 'normal'),
        '%width%': Math.round(Number(width) || 832),
        '%height%': Math.round(Number(height) || 1216),
        '%steps%': Math.round(Number(steps) || 28),
        '%cfg%': Number(cfg) || 0,
        '%seed%': Math.trunc(Number(seed) || 0),
        '%loras%': String(lorasText ?? ''),
    };
}

function replaceString(value, context) {
    const exact = value.match(/^%(?:prompt|negative_prompt|model|vae|clip|sampler|scheduler|width|height|steps|cfg|seed|loras)%$/);
    if (exact && cellInContext(context, exact[0])) {
        return context[exact[0]];
    }
    return value.replace(PLACEHOLDER_RE, (token) => {
        const replacement = context[token];
        if (replacement === undefined || replacement === null) return token;
        return String(replacement);
    });
}

function cellInContext(context, token) {
    return Object.prototype.hasOwnProperty.call(context, token);
}

/**
 * Deep replacement over values only. Object keys (node ids) stay untouched so
 * graph links do not break.
 */
export function deepReplacePlaceholders(value, context) {
    if (typeof value === 'string') {
        return replaceString(value, context);
    }
    if (Array.isArray(value)) {
        return value.map((item) => deepReplacePlaceholders(item, context));
    }
    if (isPlainObject(value)) {
        const output = {};
        for (const [key, child] of Object.entries(value)) {
            output[key] = deepReplacePlaceholders(child, context);
            if (key === 'class_type' && typeof child === 'string') output[key] = child;
        }
        return output;
    }
    return value;
}

/**
 * Full workflow resolution: placeholders first, then LoRA node injection.
 * `loraPlan` comes from planLoraApplication(); pass `null` to only use %loras%.
 */
export function resolveWorkflow(workflowInput, context, loraPlan = null, { fixLoraSyntax = true } = {}) {
    const validation = validateWorkflowJson(workflowInput);
    if (!validation.ok) throw new Error(validation.error);
    let workflow = deepReplacePlaceholders(clone(validation.workflow), context);
    let injected = 0;
    const warnings = [...validation.warnings];
    if (loraPlan) {
        const result = injectLoraNodes(workflow, loraPlan);
        workflow = result.workflow;
        injected = result.injected;
        if (loraPlan.mode === 'nodes' && loraPlan.overflowLoras?.length) {
            warnings.push(`工作流只有 ${loraPlan.slotCount} 个 LoRA 节点，额外 ${loraPlan.overflowLoras.length} 个 LoRA 已按兼容设置拼到提示词。`);
        }
    }
    if (fixLoraSyntax) {
        workflow = deepReplaceStringValues(workflow, normalizeLoraSyntax);
    }
    return { workflow, injected, warnings, usage: verificationUsage(workflow) };
}

function deepReplaceStringValues(value, mapper, seen = new WeakSet()) {
    if (typeof value === 'string') return mapper(value);
    if (Array.isArray(value)) return value.map((item) => deepReplaceStringValues(item, mapper, seen));
    if (isPlainObject(value)) {
        if (seen.has(value)) return value;
        seen.add(value);
        const output = {};
        for (const [key, child] of Object.entries(value)) {
            output[key] = deepReplaceStringValues(child, mapper, seen);
        }
        return output;
    }
    return value;
}

function verificationUsage(workflow) {
    const usage = getWorkflowPlaceholderUsage(workflow);
    return {
        hasPrompt: usage.has('%prompt%'),
        hasNegativePrompt: usage.has('%negative_prompt%'),
        tokens: usage.tokens,
    };
}

export function randomSeed() {
    const cryptoObj = globalThis.crypto;
    if (cryptoObj?.getRandomValues) {
        const buffer = new Uint32Array(2);
        cryptoObj.getRandomValues(buffer);
        const high = buffer[0] % 900000;
        const low = buffer[1] % 1000000000;
        return 100000000000000 + high * 1000000000 + low;
    }
    return Math.floor(100000000000000 + Math.random() * 900000000000000);
}

export function isValidSeed(value) {
    const number = Number(value);
    return Number.isInteger(number);
}

export function normalizeSeedForGeneration(value, currentSeed) {
    if (Number(value) === -1) {
        return { seed: randomSeed(), randomized: true };
    }
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) {
        return { seed: Math.max(0, Math.trunc(Number(currentSeed) || 0)), randomized: false };
    }
    return { seed: parsed, randomized: false };
}

export function getPlaceholderLabel(token) {
    return PLACEHOLDERS.find((item) => item.token === token)?.label || token;
}

export function getWorkflowNodeDisplayName(node, fallbackId) {
    const title = node?._meta?.title || node?.class_type || fallbackId;
    return String(title);
}

export function createWorkflowTimestamp() {
    return nowIso();
}

export { PLACEHOLDER_TOKENS, PLACEHOLDER_RE, NUMERIC_PLACEHOLDERS };
