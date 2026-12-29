/**
 * Built-in ComfyUI × Shujuku (龙血玄黄·数据库) linked database templates.
 *
 * Pure zero-build ES module: loads bundled JSON templates dynamically via
 * `fetch(new URL('../packs/db-templates/...', import.meta.url))` (with safe
 * Node `fs` fallback for unit tests) so missing files never break extension boot.
 */
import { toast } from './uiKit.js';

export const BUILTIN_DB_TEMPLATES = Object.freeze([
    {
        id: 'default-lite',
        label: 'Comfy联运·默认精简版 (8表·外貌直读)',
        presetName: 'Comfy联运·默认精简版(8表·外貌直读)',
        filename: 'TavernDB_默认模板_外貌联运版_8表.json',
        tableCount: 8,
        desc: '精简 8 表零独立资产表：内置「外貌提示词」与「身材提示词」双列（「重要角色表」双列分写外貌与身材；「主角信息表」不写入绘图提示词，避免同名主角跨卡重复入库），供 ComfyUI 0-AI 直读，服装与场景按需由工作台管理。',
    },
    {
        id: 'statusbar-full',
        label: 'Comfy联运·状态栏完整版 (19表·外貌直读)',
        presetName: 'Comfy联运·状态栏完整版(19表·外貌直读)',
        filename: 'TavernDB_瑟瑟状态栏完整版_外貌联运加固版_19表.json',
        tableCount: 19,
        desc: '19 表零独立资产表：内置「外貌提示词」与「身材提示词」双列（「恋爱对象表」双列分写外貌与身材；「主角信息表」不写入绘图提示词，避免同名主角跨卡重复入库），供 ComfyUI 0-AI 直读，与色色灵感状态栏 & 瑟瑟小手机无缝联动。',
    },
]);

export function getBuiltinDbTemplateMeta(templateId) {
    const id = String(templateId || '').trim();
    return BUILTIN_DB_TEMPLATES.find((item) => item.id === id) || BUILTIN_DB_TEMPLATES[0];
}

function resolveDbHostApi(win = globalThis) {
    const candidates = [win];
    try {
        if (win?.parent && win.parent !== win) candidates.push(win.parent);
    } catch {
        // Cross-origin parent access ignored.
    }
    for (const scope of candidates) {
        if (!scope) continue;
        const api = scope.AutoCardUpdaterAPI
            || scope.AutoCardUpdaterV2API
            || scope.SeseLedgerAPI?.__legacyFace
            || scope.SeseLedgerAPI
            || null;
        if (api) return api;
    }
    return null;
}

/**
 * Loads and validates one built-in template JSON.
 * @param {string} templateId
 * @param {{ fetchImpl?: Function }} [options]
 * @returns {Promise<{ meta: object, jsonObject: object, jsonText: string }>}
 */
export async function loadBuiltinDbTemplate(templateId, { fetchImpl = null } = {}) {
    const meta = getBuiltinDbTemplateMeta(templateId);
    const url = new URL(`../packs/db-templates/${meta.filename}`, import.meta.url);
    let jsonText = '';

    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (doFetch && url.protocol !== 'file:') {
        const res = await doFetch(url.href, { cache: 'no-store' });
        if (!res?.ok) {
            throw new Error(`模板文件「${meta.filename}」读取失败（HTTP ${res?.status ?? '?'}），请确认 packs/db-templates/ 目录已完整安装。`);
        }
        jsonText = await res.text();
    } else if (url.protocol === 'file:') {
        // Node.js test environment or file:// runtime fallback
        const { readFile } = await import('node:fs/promises');
        jsonText = await readFile(url, 'utf8');
    } else {
        throw new Error('当前环境缺少 fetch，无法读取内置数据库模板。');
    }

    let jsonObject = null;
    try {
        jsonObject = JSON.parse(jsonText);
    } catch (error) {
        throw new Error(`模板文件「${meta.filename}」不是合法的 JSON：${error?.message || error}`);
    }
    if (!jsonObject || typeof jsonObject !== 'object') {
        throw new Error(`模板文件「${meta.filename}」格式异常（根节点不是对象）。`);
    }
    return { meta, jsonObject, jsonText };
}

/**
 * Triggers browser download of the built-in template JSON file.
 */
export async function downloadBuiltinDbTemplate(templateId, { fetchImpl = null, silentToast = false } = {}) {
    const { meta, jsonText } = await loadBuiltinDbTemplate(templateId, { fetchImpl });
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
        return { ok: true, filename: meta.filename, size: jsonText.length };
    }
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = meta.filename;
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
    } finally {
        setTimeout(() => {
            try { URL.revokeObjectURL(objectUrl); } catch {}
        }, 1500);
    }
    if (!silentToast) {
        toast(`已开始下载模板：${meta.filename}`, 'success');
    }
    return { ok: true, filename: meta.filename, size: jsonText.length };
}

/**
 * Imports a built-in template into Shujuku (AutoCardUpdaterAPI / SeseLedgerAPI),
 * optionally switching it as global default preset and/or seeding the current chat
 * with `dataMode: 'seed', conflictPolicy: 'keep-current'` (never clobbers existing rows).
 */
export async function importBuiltinDbTemplateToDb(
    templateId,
    {
        setAsGlobalDefault = true,
        applyToCurrentChat = false,
        win = globalThis,
        fetchImpl = null,
        silentToast = false,
    } = {},
) {
    const api = resolveDbHostApi(win);
    if (!api || typeof api.importTemplateFromData !== 'function') {
        const msg = '未检测到「龙血玄黄·数据库（AutoCardUpdaterAPI）」或当前版本不支持 importTemplateFromData，请先安装/启用数据库插件，或点击「下载模板 JSON」手动导入。';
        if (!silentToast) toast(msg, 'warning', { title: '数据库插件未就绪' });
        return { ok: false, presetName: '', message: msg };
    }

    const { meta, jsonText } = await loadBuiltinDbTemplate(templateId, { fetchImpl });
    let switchedGlobal = false;
    let appliedChat = false;

    if (setAsGlobalDefault) {
        const globalImportRes = await api.importTemplateFromData(jsonText, {
            scope: 'global',
            presetName: meta.presetName,
        });
        if (globalImportRes && globalImportRes.success === false) {
            const errMsg = globalImportRes.message || '导入失败';
            if (!silentToast) toast(errMsg, 'error', { title: '数据库模板导入失败' });
            return { ok: false, presetName: meta.presetName, message: errMsg };
        }
        if (typeof api.switchTemplatePreset === 'function') {
            const switchRes = await api.switchTemplatePreset(meta.presetName, { scope: 'global' });
            if (switchRes && switchRes.success === false) {
                const errMsg = switchRes.message || '导入失败';
                if (!silentToast) toast(errMsg, 'error', { title: '切换全局模板失败' });
                return { ok: false, presetName: meta.presetName, message: errMsg };
            }
            switchedGlobal = true;
        }
    }

    if (applyToCurrentChat) {
        const chatImportRes = await api.importTemplateFromData(jsonText, {
            scope: 'chat',
            presetName: meta.presetName,
            dataMode: 'seed',
            conflictPolicy: 'keep-current',
        });
        if (chatImportRes && chatImportRes.success === false) {
            const errMsg = chatImportRes.message || '导入失败';
            if (!silentToast) toast(errMsg, 'error', { title: '应用模板到当前聊天失败' });
            return { ok: false, presetName: meta.presetName, message: errMsg };
        }
        appliedChat = true;
    }

    const parts = [];
    if (setAsGlobalDefault) {
        parts.push(switchedGlobal ? `已导入并设为全局默认模板「${meta.presetName}」` : `已导入全局预设「${meta.presetName}」`);
    }
    if (appliedChat) {
        parts.push('已安全补入当前聊天（保留已有数据行）');
    }
    const message = parts.join('，') || `已处理模板「${meta.presetName}」。`;
    if (!silentToast) {
        toast(message, 'success', { title: '数据库模板已导入' });
    }
    return {
        ok: true,
        presetName: meta.presetName,
        switchedGlobal,
        appliedChat,
        message,
    };
}
