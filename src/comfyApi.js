/**
 * ComfyUI REST + WebSocket client, capability discovery, concurrency queue and
 * prompt progress monitoring.
 *
 * No server-side proxy is required. ComfyUI must allow the SillyTavern origin
 * (CORS) when it runs on another origin; the README documents the launch flag.
 */

const DEFAULT_POLL_MS = 2000;
const MAX_POLL_FAILURES = 5;

export class ComfyUiError extends Error {
    constructor(message, { code = 'error', hint = '', details = null, cause = null } = {}) {
        super(message);
        this.name = 'ComfyUiError';
        this.code = code;
        this.hint = hint;
        this.details = details;
        if (cause) this.cause = cause;
    }
}

export class CancelledError extends Error {
    constructor(message = '任务已取消。') {
        super(message);
        this.name = 'CancelledError';
        this.code = 'cancelled';
    }
}

export function normalizeApiUrl(input) {
    let raw = String(input ?? '').trim();
    if (!raw) {
        throw new ComfyUiError('请先填写 ComfyUI API 地址。', { code: 'config' });
    }
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) {
        raw = `http://${raw}`;
    }
    let parsed;
    try {
        parsed = new URL(raw);
    } catch {
        throw new ComfyUiError(`API 地址格式不正确：${raw}`, {
            code: 'config',
            hint: '示例：http://127.0.0.1:8188 或 http://192.168.1.20:8188',
        });
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new ComfyUiError('ComfyUI 地址必须是 http:// 或 https://。', { code: 'config' });
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

export function getWebSocketUrl(apiUrl, clientId) {
    const parsed = new URL(normalizeApiUrl(apiUrl));
    parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const basePath = parsed.pathname.replace(/\/+$/, '');
    parsed.pathname = `${basePath}/ws`.replace(/\/+ws\/+/, '/ws');
    parsed.search = `?clientId=${encodeURIComponent(clientId)}`;
    parsed.hash = '';
    return parsed.toString();
}

function makeClientId() {
    try {
        if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    } catch {
        // ignore
    }
    return `cps_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function timeoutSecondsLabel(ms) {
    const seconds = Math.round(ms / 1000);
    return seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
}

function networkHint(apiUrl) {
    return [
        `无法连接 ${apiUrl}。`,
        '如果是跨域（SillyTavern 与 ComfyUI 不在同一个地址/端口），请给 ComfyUI 启动参数加上 --enable-cors-header "*" 后重启。',
        '如果你是从另一台电脑访问酒馆，API 地址要填局域网可访问的地址，并确认防火墙放行 8188 端口。',
    ].join('\n');
}

function httpErrorFromResponse(response, bodyText) {
    let payload = null;
    try {
        payload = JSON.parse(bodyText);
    } catch {
        payload = null;
    }
    let message = `ComfyUI 返回 HTTP ${response.status}`;
    if (payload?.error) {
        if (typeof payload.error === 'string') message += `：${payload.error}`;
        else if (payload.error.message) message += `：${payload.error.message}`;
        else if (payload.error.type) message += `：${payload.error.type}`;
    } else if (bodyText) {
        message += `：${bodyText.slice(0, 300)}`;
    }
    const nodeErrors = formatNodeErrors(payload?.node_errors);
    if (nodeErrors) message += `\n${nodeErrors}`;
    return new ComfyUiError(message, {
        code: 'http',
        details: payload,
        hint: response.status === 400 ? '请检查工作流与占位符映射是否完整。' : '',
    });
}

function formatNodeErrors(nodeErrors) {
    if (!nodeErrors || typeof nodeErrors !== 'object') return '';
    const lines = [];
    for (const [nodeId, error] of Object.entries(nodeErrors)) {
        const parts = [];
        if (Array.isArray(error?.errors)) {
            for (const item of error.errors) {
                if (item?.message) parts.push(String(item.message));
                else if (item?.error?.message) parts.push(String(item.error.message));
            }
        }
        if (!parts.length && error?.message) parts.push(String(error.message));
        if (parts.length) lines.push(`节点 ${nodeId}（${error?.class_type || '未知类'}）：${parts.join('；')}`);
    }
    return lines.length ? `节点校验失败：\n${lines.join('\n')}`.slice(0, 1200) : '';
}

export function formatComfyError(error) {
    if (!(error instanceof Error)) return String(error);
    const hint = error instanceof ComfyUiError ? error.hint : '';
    return [error.message, hint].filter(Boolean).join('\n');
}

function collectEnumValues(fieldDefinition) {
    if (!Array.isArray(fieldDefinition)) return [];
    const first = fieldDefinition[0];
    if (Array.isArray(first)) {
        return first.filter((item) => typeof item === 'string' || typeof item === 'number').map(String);
    }
    if (typeof first === 'string' && (first === 'COMBO' || first === 'combo')) {
        const options = fieldDefinition[1]?.options;
        if (Array.isArray(options)) {
            return options.filter((item) => typeof item === 'string' || typeof item === 'number').map(String);
        }
    }
    // Some custom nodes ship a bare option array instead of the standard
    // [options, config] tuple.
    if (fieldDefinition.every((item) => typeof item === 'string')) {
        return fieldDefinition.map(String);
    }
    return [];
}

function addValues(target, values) {
    for (const value of values) {
        const text = String(value ?? '').trim();
        if (text) target.add(text);
    }
}

/**
 * @param {object} objectInfo raw GET /object_info response
 * @returns {{checkpoints: string[], unets: string[], models: string[], samplers: string[], schedulers: string[], vaes: string[], clips: string[], loras: string[], nodeCount: number, classTypes: string[]}}
 */
export function parseObjectInfo(objectInfo) {
    if (!objectInfo || typeof objectInfo !== 'object') {
        throw new ComfyUiError('ComfyUI 返回的 /object_info 不是 JSON 对象。', { code: 'protocol' });
    }
    const fieldValues = new Map();
    const classTypes = [];

    const addField = (field, definition) => {
        const values = collectEnumValues(definition);
        if (!values.length) return;
        if (!fieldValues.has(field)) fieldValues.set(field, new Set());
        addValues(fieldValues.get(field), values);
    };

    for (const [classType, nodeInfo] of Object.entries(objectInfo)) {
        if (!nodeInfo || typeof nodeInfo !== 'object') continue;
        classTypes.push(classType);
        const inputSpec = nodeInfo.input || nodeInfo.inputs || {};
        for (const section of ['required', 'optional']) {
            const fields = inputSpec?.[section];
            if (!fields || typeof fields !== 'object') continue;
            for (const [field, definition] of Object.entries(fields)) {
                addField(field, definition);
            }
        }
    }

    const getField = (...names) => {
        const set = new Set();
        for (const name of names) {
            for (const value of fieldValues.get(name) || []) set.add(value);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'en'));
    };

    const checkpoints = getField('ckpt_name');
    const unets = getField('unet_name');
    const samplers = getField('sampler_name');
    const schedulers = getField('scheduler');
    const vaes = getField('vae_name');
    const clips = getField(
        'clip_name',
        'clip_name1',
        'clip_name2',
        'clip_name3',
        'clip_name4',
    );
    // rgthree Power Lora Loader keeps LoRA filenames inside dynamic slots rather
    // than a normal COMBO field. Union every field whose name indicates LoRA and
    // whose values look like model files; core LoraLoader also contributes its
    // lora_name list.
    const loras = new Set();
    for (const [field, values] of fieldValues.entries()) {
        if (!/lora/i.test(field)) continue;
        for (const value of values) {
            if (/\.(safetensors|ckpt|pt|pth|bin)$/i.test(value) || /^lora/i.test(field)) {
                loras.add(value);
            }
        }
    }
    for (const value of getField('lora_name')) loras.add(value);

    const models = [
        ...checkpoints.map((name) => `Checkpoint: ${name}`),
        ...unets.map((name) => `UNet: ${name}`),
    ].sort((a, b) => a.localeCompare(b, 'en'));

    return {
        checkpoints,
        unets,
        models,
        samplers,
        schedulers,
        vaes,
        clips,
        loras: Array.from(loras).sort((a, b) => a.localeCompare(b, 'en')),
        nodeCount: classTypes.length,
        classTypes,
    };
}

export function extractOutputImages(historyEntry) {
    const images = [];
    const outputs = historyEntry?.outputs;
    if (!outputs || typeof outputs !== 'object') return images;
    for (const [nodeId, output] of Object.entries(outputs)) {
        if (!output || typeof output !== 'object') continue;
        for (const [outputName, value] of Object.entries(output)) {
            if (!Array.isArray(value)) continue;
            for (const image of value) {
                if (!image || typeof image !== 'object' || typeof image.filename !== 'string') continue;
                images.push({
                    filename: image.filename,
                    subfolder: image.subfolder || '',
                    type: image.type || 'output',
                    nodeId,
                    outputName,
                });
            }
        }
    }
    return images.sort((a, b) => {
        const ai = Number(a.nodeId);
        const bi = Number(b.nodeId);
        if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
        return String(a.nodeId).localeCompare(String(b.nodeId));
    });
}

function extractHistoryError(entry) {
    const messages = entry?.status?.messages;
    if (Array.isArray(messages)) {
        for (const message of messages) {
            if (!Array.isArray(message)) continue;
            if (message[0] === 'execution_error') {
                const data = message[1] || {};
                return new ComfyUiError(
                    data.exception_message
                        ? `ComfyUI 执行失败：${data.exception_message}`
                        : 'ComfyUI 执行失败，请在 ComfyUI 控制台查看具体节点错误。',
                    { code: 'execution', details: data },
                );
            }
            if (message[0] === 'execution_interrupted') {
                return new CancelledError('ComfyUI 端已中断生成。');
            }
        }
    }
    if (entry?.status?.status_str === 'error') {
        return new ComfyUiError('ComfyUI 执行失败，请查看 ComfyUI 控制台。', {
            code: 'execution',
            details: entry.status,
        });
    }
    return null;
}

export class ComfyClient {
    constructor(apiUrl, { timeoutSec = 1800 } = {}) {
        this.apiUrl = normalizeApiUrl(apiUrl);
        this.timeoutSec = Number(timeoutSec) || 1800;
        this.clientId = makeClientId();
    }

    setApiUrl(apiUrl) {
        this.apiUrl = normalizeApiUrl(apiUrl);
        this.clientId = makeClientId();
    }

    url(path) {
        return `${this.apiUrl}${path.startsWith('/') ? path : `/${path}`}`;
    }

    async request(path, {
        method = 'GET',
        body = null,
        signal = null,
        timeoutMs = 30000,
        responseType = 'json',
    } = {}) {
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, Math.max(1000, Number(timeoutMs) || 30000));
        const onAbort = () => controller.abort();
        if (signal) {
            if (signal.aborted) controller.abort();
            else signal.addEventListener('abort', onAbort, { once: true });
        }
        const headers = {};
        if (body !== null && body !== undefined) {
            headers['Content-Type'] = 'application/json';
        }
        try {
            const response = await fetch(this.url(path), {
                method,
                headers,
                body: body === null || body === undefined ? undefined : JSON.stringify(body),
                signal: controller.signal,
                credentials: 'omit',
            });
            if (!response.ok) {
                const text = await response.text().catch(() => '');
                throw httpErrorFromResponse(response, text);
            }
            if (responseType === 'blob') {
                return await response.blob();
            }
            if (responseType === 'text') {
                return await response.text();
            }
            const text = await response.text();
            if (!text) return null;
            try {
                return JSON.parse(text);
            } catch (error) {
                throw new ComfyUiError(`ComfyUI 返回了无法解析的响应：${error.message}`, {
                    code: 'protocol',
                    details: text.slice(0, 500),
                });
            }
        } catch (error) {
            if (timedOut) {
                throw new ComfyUiError(`请求 ComfyUI 超时（${timeoutSecondsLabel(timeoutMs)}）。`, {
                    code: 'timeout',
                    hint: '如果 ComfyUI 正在运行长任务，请在设置里提高「请求超时时间」；也可以先点「中止生成」。',
                    cause: error,
                });
            }
            if (signal?.aborted || error?.name === 'AbortError' || error instanceof CancelledError) {
                throw new CancelledError();
            }
            if (error instanceof ComfyUiError) throw error;
            if (error instanceof TypeError) {
                throw new ComfyUiError(networkHint(this.apiUrl), {
                    code: 'network',
                    hint: '浏览器把连接失败归为 TypeError；最常见原因是跨域或地址/端口错误。',
                    cause: error,
                });
            }
            throw new ComfyUiError(`连接 ComfyUI 失败：${error?.message || error}`, {
                code: 'network',
                hint: networkHint(this.apiUrl),
                cause: error,
            });
        } finally {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
        }
    }

    async fetchObjectInfo({ signal = null, timeoutMs = 60000 } = {}) {
        const objectInfo = await this.request('/object_info', { signal, timeoutMs });
        const parsed = parseObjectInfo(objectInfo);
        return {
            ...parsed,
            apiUrl: this.apiUrl,
            fetchedAt: Date.now(),
        };
    }

    async refreshCapabilities({ signal = null } = {}) {
        return this.fetchObjectInfo({ signal, timeoutMs: 60000 });
    }

    async submitPrompt(workflow, { signal = null } = {}) {
        if (!workflow || typeof workflow !== 'object') {
            throw new ComfyUiError('没有可提交的工作流。', { code: 'config' });
        }
        let payload;
        try {
            payload = await this.request('/prompt', {
                method: 'POST',
                body: { prompt: workflow, client_id: this.clientId },
                signal,
                timeoutMs: 60000,
            });
        } catch (error) {
            if (error instanceof ComfyUiError && error.details?.node_errors) {
                const nodeText = formatNodeErrors(error.details.node_errors);
                if (nodeText) error.message += `\n${nodeText}`;
            }
            throw error;
        }
        const promptId = payload?.prompt_id;
        if (!promptId) {
            const nodeText = formatNodeErrors(payload?.node_errors);
            throw new ComfyUiError(
                ['ComfyUI 没有返回 prompt_id，工作流可能未通过校验。', nodeText].filter(Boolean).join('\n'),
                { code: 'validation', details: payload },
            );
        }
        return {
            promptId,
            number: payload.number,
            nodeErrors: payload.node_errors || null,
        };
    }

    async getHistory(promptId, { signal = null, timeoutMs = 30000 } = {}) {
        const data = await this.request(`/history/${encodeURIComponent(promptId)}`, { signal, timeoutMs });
        if (!data || typeof data !== 'object') return null;
        return data[promptId] || null;
    }

    async interrupt({ signal = null } = {}) {
        await this.request('/interrupt', {
            method: 'POST',
            body: {},
            signal,
            timeoutMs: 15000,
            responseType: 'text',
        }).catch((error) => {
            if (error instanceof CancelledError) throw error;
            throw new ComfyUiError(`中止生成请求失败：${error.message}`, { code: 'interrupt' });
        });
    }

    async deleteQueuedPrompts(promptIds, { signal = null } = {}) {
        const ids = (promptIds || []).filter(Boolean);
        if (!ids.length) return false;
        try {
            await this.request('/queue', {
                method: 'POST',
                body: { delete: ids },
                signal,
                timeoutMs: 15000,
                responseType: 'text',
            });
            return true;
        } catch {
            return false;
        }
    }

    async getViewBlob(image, { signal = null } = {}) {
        if (!image?.filename) throw new ComfyUiError('图片信息不完整。', { code: 'image' });
        const params = new URLSearchParams({
            filename: image.filename,
            subfolder: image.subfolder || '',
            type: image.type || 'output',
        });
        return this.request(`/view?${params.toString()}`, {
            signal,
            timeoutMs: 60000,
            responseType: 'blob',
        });
    }

    /**
     * Waits for one submitted prompt. Progress is received from its own
     * WebSocket; history polling runs in parallel as the reliable fallback.
     * @returns {Promise<object>} the history entry
     */
    async waitForPrompt(promptId, {
        nodeMap = {},
        timeoutSec = this.timeoutSec,
        signal = null,
        onProgress = () => {},
        onStage = () => {},
        onWsFallback = () => {},
        pollIntervalMs = DEFAULT_POLL_MS,
    } = {}) {
        const nodes = nodeMap instanceof Map ? nodeMap : new Map(Object.entries(nodeMap || {}));
        const timeoutMs = Math.max(30, Number(timeoutSec) || 1800) * 1000;
        return new Promise((resolve, reject) => {
            let finished = false;
            let ws = null;
            let pollTimer = null;
            let timeoutTimer = null;
            let pollFailures = 0;
            let wsFallbackNotified = false;
            let isCurrentExecution = false;
            let lastWsError = null;
            const innerAbort = new AbortController();
            const onExternalAbort = () => {
                innerAbort.abort();
                finish(() => reject(new CancelledError()));
            };

            const labelForNode = (nodeId) => {
                if (nodeId === null || nodeId === undefined) return '保存结果';
                const node = nodes.get(String(nodeId));
                if (!node) return `节点 ${nodeId}`;
                if (typeof node === 'string') return `${node}（#${nodeId}）`;
                return `${node.class_type || node._meta?.title || '节点'}（#${nodeId}）`;
            };

            const cleanup = () => {
                if (timeoutTimer) clearTimeout(timeoutTimer);
                if (pollTimer) clearTimeout(pollTimer);
                timeoutTimer = null;
                pollTimer = null;
                if (ws) {
                    try {
                        ws.onmessage = null;
                        ws.onerror = null;
                        ws.onclose = null;
                        ws.close();
                    } catch {
                        // ignore
                    }
                    ws = null;
                }
                if (signal) signal.removeEventListener('abort', onExternalAbort);
            };

            const finish = (fn) => {
                if (finished) return;
                finished = true;
                cleanup();
                fn();
            };

            const notifyFallback = (reason) => {
                if (wsFallbackNotified) return;
                wsFallbackNotified = true;
                onWsFallback({
                    reason: reason || 'WebSocket 连接失败，已自动改用 /history 轮询。',
                    lastError: lastWsError,
                });
            };

            const checkEntry = (entry) => {
                const historyError = extractHistoryError(entry);
                if (historyError) {
                    finish(() => reject(historyError));
                    return true;
                }
                if (entry?.status?.completed || (entry?.outputs && Object.keys(entry.outputs).length && entry?.status?.status_str === 'success')) {
                    onProgress({ value: 100, max: 100, percent: 100, node: null });
                    onStage('生成完成');
                    finish(() => resolve(entry));
                    return true;
                }
                return false;
            };

            const schedulePoll = (delay = pollIntervalMs) => {
                if (finished) return;
                if (pollTimer) clearTimeout(pollTimer);
                pollTimer = setTimeout(poll, delay);
            };

            const poll = async () => {
                if (finished) return;
                pollTimer = null;
                try {
                    const entry = await this.getHistory(promptId, { signal: innerAbort.signal, timeoutMs: 30000 });
                    pollFailures = 0;
                    if (entry) {
                        if (checkEntry(entry)) return;
                        onStage('ComfyUI 已执行，正在整理输出');
                    } else {
                        onStage('排队/执行中');
                    }
                } catch (error) {
                    if (finished) return;
                    if (error instanceof CancelledError) {
                        if (innerAbort.signal.aborted) finish(() => reject(new CancelledError()));
                        return;
                    }
                    pollFailures += 1;
                    lastWsError = error;
                    if (!wsFallbackNotified) notifyFallback('连接进度通道失败，已自动改用历史轮询。');
                    if (pollFailures >= MAX_POLL_FAILURES) {
                        finish(() => reject(
                            error instanceof ComfyUiError
                                ? error
                                : new ComfyUiError(`获取生成进度失败：${error?.message || error}`, { code: 'poll' }),
                        ));
                        return;
                    }
                }
                schedulePoll();
            };

            timeoutTimer = setTimeout(() => {
                finish(() => reject(new ComfyUiError(
                    `等待 ComfyUI 出图超时（${timeoutSecondsLabel(timeoutMs)}）。任务可能仍在服务器上执行。`,
                    {
                        code: 'timeout',
                        hint: '可以点「中止生成」调用 /interrupt；也可以把设置里的超时时间调大后重试。',
                    },
                )));
            }, timeoutMs);

            if (signal) {
                if (signal.aborted) {
                    finish(() => reject(new CancelledError()));
                    return;
                }
                signal.addEventListener('abort', onExternalAbort, { once: true });
            }

            try {
                ws = new WebSocket(getWebSocketUrl(this.apiUrl, this.clientId));
            } catch (error) {
                notifyFallback(`WebSocket 创建失败：${error.message}`);
                ws = null;
            }

            if (ws) {
                ws.onopen = () => {
                    if (finished) return;
                    wsFallbackNotified = false;
                    onStage('实时进度已连接');
                };
                ws.onmessage = (event) => {
                    if (finished) return;
                    let message;
                    try {
                        message = JSON.parse(event.data);
                    } catch {
                        return;
                    }
                    const data = message?.data || {};
                    const messagePromptId = data.prompt_id || message?.prompt_id;
                    if (messagePromptId && messagePromptId !== promptId) {
                        if (message.type === 'execution_start' || message.type === 'executing') {
                            isCurrentExecution = false;
                        }
                        return;
                    }
                    switch (message.type) {
                        case 'execution_start':
                            isCurrentExecution = true;
                            onStage('开始执行');
                            break;
                        case 'execution_cached':
                            onStage('命中缓存');
                            break;
                        case 'status':
                            if (data?.status?.exec_info?.queue_remaining !== undefined) {
                                onStage(`执行中（ComfyUI 队列剩余 ${data.status.exec_info.queue_remaining}）`);
                            }
                            break;
                        case 'executing':
                            if (messagePromptId) isCurrentExecution = true;
                            if (data.node === null || data.node === undefined) {
                                onStage('保存结果');
                            } else {
                                onStage(`执行 ${labelForNode(data.node)}`);
                            }
                            break;
                        case 'progress':
                            if (!messagePromptId && !isCurrentExecution) break;
                            if (data.value !== undefined && data.max !== undefined) {
                                const max = Number(data.max) || 1;
                                const value = Number(data.value) || 0;
                                onProgress({
                                    value,
                                    max,
                                    percent: Math.min(100, Math.max(0, Math.round((value / max) * 100))),
                                    node: data.node,
                                });
                            }
                            break;
                        case 'execution_error':
                            finish(() => {
                                const exception = data.exception_message || data.exception_type || '未知错误';
                                reject(new ComfyUiError(`ComfyUI 执行失败：${exception}`, {
                                    code: 'execution',
                                    details: data,
                                }));
                            });
                            break;
                        case 'execution_interrupted':
                            finish(() => reject(new CancelledError('ComfyUI 端已中断生成。')));
                            break;
                        case 'execution_success':
                            onProgress({ value: 100, max: 100, percent: 100, node: null });
                            schedulePoll(600);
                            break;
                        default:
                            break;
                    }
                };
                ws.onerror = (event) => {
                    lastWsError = event;
                    notifyFallback();
                };
                ws.onclose = () => {
                    if (!finished) notifyFallback('WebSocket 已断开，进度改由 /history 轮询。');
                };
            } else {
                notifyFallback();
            }

            // Always poll: WS gives smooth progress, polling guarantees completion
            // detection across ComfyUI versions.
            schedulePoll(800);
        });
    }
}

/* -------------------------------------------------------------------------- */
/* Frontend task queue                                                        */
/* -------------------------------------------------------------------------- */

export class TaskQueue {
    constructor({ concurrency = 2, onChange = () => {} } = {}) {
        this.concurrency = this.normalizeConcurrency(concurrency);
        this.onChange = typeof onChange === 'function' ? onChange : () => {};
        this.pending = [];
        this.active = new Map();
        this.jobs = new Map();
        this.nextId = 1;
        this.destroyed = false;
    }

    normalizeConcurrency(value) {
        const number = Number(value);
        if (!Number.isFinite(number)) return 2;
        return Math.max(1, Math.min(10, Math.round(number)));
    }

    setConcurrency(value) {
        this.concurrency = this.normalizeConcurrency(value);
        this.emit();
        this.pump();
    }

    stats() {
        return {
            active: this.active.size,
            pending: this.pending.length,
            concurrency: this.concurrency,
            total: this.active.size + this.pending.length,
        };
    }

    emit() {
        try {
            this.onChange({ ...this.stats(), activeJobs: this.getActiveMeta() });
        } catch {
            // A queue listener must never break scheduling.
        }
    }

    getActiveMeta() {
        return Array.from(this.active.values()).map((job) => ({ id: job.id, meta: job.meta, startedAt: job.startedAt }));
    }

    /**
     * @param {(signal: AbortSignal, meta: object) => Promise<any>} task
     * @param {object} meta mutable metadata; the UI stores promptId on it
     */
    enqueue(task, meta = {}) {
        if (this.destroyed) {
            return {
                id: -1,
                promise: Promise.reject(new CancelledError('队列已销毁。')),
                meta,
                cancel: () => {},
            };
        }
        const id = this.nextId++;
        const controller = new AbortController();
        const job = {
            id,
            task,
            meta,
            controller,
            resolve: null,
            reject: null,
            cancelled: false,
            startedAt: 0,
        };
        const promise = new Promise((resolve, reject) => {
            job.resolve = resolve;
            job.reject = reject;
        });
        this.jobs.set(id, job);
        this.pending.push(job);
        this.emit();
        this.pump();
        return {
            id,
            meta,
            promise,
            cancel: (reason) => this.cancel(id, reason),
        };
    }

    pump() {
        if (this.destroyed) return;
        while (this.active.size < this.concurrency && this.pending.length) {
            const job = this.pending.shift();
            if (!job || job.cancelled) continue;
            this.start(job);
        }
        this.emit();
    }

    async start(job) {
        if (job.cancelled) {
            job.reject(new CancelledError());
            this.jobs.delete(job.id);
            return;
        }
        this.active.set(job.id, job);
        job.startedAt = Date.now();
        this.emit();
        try {
            const result = await job.task(job.controller.signal, job.meta);
            job.resolve(result);
        } catch (error) {
            job.reject(error);
        } finally {
            this.active.delete(job.id);
            this.jobs.delete(job.id);
            this.emit();
            this.pump();
        }
    }

    cancel(id, reason = '任务已取消。') {
        const job = this.jobs.get(id);
        if (!job) return false;
        if (this.pending.includes(job)) {
            job.cancelled = true;
            this.pending = this.pending.filter((item) => item.id !== id);
            job.controller.abort();
            job.reject(new CancelledError(reason));
            this.jobs.delete(id);
            this.emit();
            this.pump();
            return true;
        }
        if (this.active.has(id)) {
            job.cancelled = true;
            job.controller.abort();
            return true;
        }
        return false;
    }

    cancelAllPending(reason = '已清空前端等待队列。') {
        const count = this.pending.length;
        for (const job of [...this.pending]) {
            job.cancelled = true;
            job.controller.abort();
            job.reject(new CancelledError(reason));
            this.jobs.delete(job.id);
        }
        this.pending = [];
        this.emit();
        this.pump();
        return count;
    }

    cancelActive(reason = '已请求中止当前生成。') {
        let count = 0;
        for (const job of this.active.values()) {
            job.cancelled = true;
            job.controller.abort();
            count += 1;
        }
        return count;
    }

    clearFully(reason = '队列已清空。') {
        const pendingCount = this.cancelAllPending(reason);
        const activeCount = this.cancelActive(reason);
        return { pendingCount, activeCount };
    }

    destroy() {
        this.destroyed = true;
        this.cancelAllPending('扩展已卸载。');
        this.active.clear();
        this.jobs.clear();
        this.onChange = () => {};
    }
}

export function createComfyStatusText(stats) {
    if (!stats) return '空闲';
    if (stats.active > 0 && stats.pending > 0) return `执行 ${stats.active} · 排队 ${stats.pending}`;
    if (stats.active > 0) return `执行中 ${stats.active}`;
    if (stats.pending > 0) return `排队 ${stats.pending}`;
    return '空闲';
}
