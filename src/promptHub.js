/**
 * Three-plugin Prompt Hub core logic ("三端提示词统一审查与一键导入/导出中心").
 *
 * Aggregates Comfy local prompts (persisted in `settings.customPrompts`) plus the
 * live registries exposed by statusbar (`window.__ubPromptRegistry`) and phone
 * (`window.__ubpPromptRegistry`), with pack v1 export / preview / import / reset-all.
 *
 * Kept free of UI dependencies so it can be unit-tested in Node directly.
 */
import { getSettings, saveSettingsSoon } from './profileManager.js';
import { COMFY_PROMPT_DEFAULTS, COMFY_PROMPT_META, PROMPT_PACK_FORMAT, PROMPT_PACK_VERSION } from './promptDefaults.js';
import { PHONE_GAMES_THINK_NOTE_TEXT } from './promptDefaults.js';

export const PROMPT_PLUGIN_LABELS = Object.freeze({
    comfy: 'Comfy 工作台',
    statusbar: '状态栏 V4.200',
    phone: '瑟瑟小手机 V1.600',
});

const PHONE_IGNORED_INFO_KEYS = new Set(['games:thinkTagNote']);

function getCandidateWindows() {
    const out = [];
    const push = (w) => {
        if (!w || out.includes(w)) return;
        out.push(w);
    };
    try { push(typeof window !== 'undefined' ? window : null); } catch {}
    try { push(typeof globalThis !== 'undefined' ? globalThis : null); } catch {}
    for (const base of [...out]) {
        try { push(base.parent && base.parent !== base ? base.parent : null); } catch {}
        try { push(base.top && base.top !== base ? base.top : null); } catch {}
    }
    return out;
}

function findExternalRegistry(kind, opts = {}) {
    if (kind === 'statusbar' && opts.statusbarRegistry) return opts.statusbarRegistry;
    if (kind === 'phone' && opts.phoneRegistry) return opts.phoneRegistry;
    const globals = kind === 'statusbar' ? ['__ubPromptRegistry'] : ['__ubpPromptRegistry'];
    const bridgeGlobals = kind === 'statusbar' ? ['__ubComfyBridge'] : ['__ubpComfyBridge'];
    for (const w of getCandidateWindows()) {
        try {
            for (const g of globals) {
                const reg = w[g];
                if (reg && typeof reg.list === 'function') return reg;
            }
            for (const bg of bridgeGlobals) {
                const reg = w[bg]?.prompts;
                if (reg && typeof reg.list === 'function') return reg;
            }
            const comp = w.ComfyPromptStudio?.prompts;
            if (kind === 'comfy' && comp && typeof comp.list === 'function') return comp;
        } catch {
            // Cross-origin frame access ignored.
        }
    }
    return null;
}

function persistComfyCustomPrompts(nextMap) {
    const settings = getSettings();
    settings.customPrompts = nextMap && typeof nextMap === 'object' ? { ...nextMap } : {};
    saveSettingsSoon();
}

export function getComfyCustomPrompts() {
    const settings = getSettings();
    const cp = settings?.customPrompts;
    return cp && typeof cp === 'object' && !Array.isArray(cp) ? cp : {};
}

export function getEffectiveComfyPrompt(key, fallback = '') {
    const def = COMFY_PROMPT_DEFAULTS[key] ?? fallback;
    const over = String(getComfyCustomPrompts()[key] || '').trim();
    return over || def;
}

export function listComfyPrompts() {
    const overrides = getComfyCustomPrompts();
    return Object.keys(COMFY_PROMPT_DEFAULTS).map((key) => {
        const meta = COMFY_PROMPT_META[key] || { label: key, category: 'other', structural: false };
        const defaultText = COMFY_PROMPT_DEFAULTS[key];
        const custom = String(overrides[key] || '').trim();
        const isCustom = Boolean(custom && custom !== defaultText.trim());
        return {
            key,
            label: meta.label,
            category: meta.category,
            structural: Boolean(meta.structural),
            defaultText,
            currentText: isCustom ? custom : defaultText,
            isCustom,
        };
    });
}

export function setComfyPrompt(key, text) {
    if (!Object.prototype.hasOwnProperty.call(COMFY_PROMPT_DEFAULTS, key)) {
        return { ok: false, reason: '未知 Comfy 提示词槽位：' + key };
    }
    const next = { ...getComfyCustomPrompts() };
    const t = String(text ?? '').trim();
    const defaultText = COMFY_PROMPT_DEFAULTS[key];
    if (!t || t === defaultText.trim()) {
        delete next[key];
    } else {
        next[key] = String(text).trim();
    }
    persistComfyCustomPrompts(next);
    return { ok: true, key, isCustom: Object.prototype.hasOwnProperty.call(next, key) };
}

export function resetComfyPrompt(key) {
    return setComfyPrompt(key, '');
}

export function resetAllComfyPrompts() {
    persistComfyCustomPrompts({});
    return { ok: true, reset: Object.keys(COMFY_PROMPT_DEFAULTS).length };
}

function normalizeExternalItem(raw, plugin) {
    if (!raw || typeof raw !== 'object' || !raw.key) return null;
    return {
        key: String(raw.key),
        label: String(raw.label || raw.key),
        category: String(raw.category || 'other'),
        structural: Boolean(raw.structural),
        defaultText: String(raw.defaultText ?? ''),
        currentText: String(raw.currentText ?? raw.defaultText ?? ''),
        isCustom: Boolean(raw.isCustom),
        plugin,
        pluginLabel: PROMPT_PLUGIN_LABELS[plugin] || plugin,
    };
}

export function getExternalPromptRegistry(plugin, opts = {}) {
    if (plugin === 'comfy') return null;
    return findExternalRegistry(plugin, opts);
}

export function getPromptHubAvailability(opts = {}) {
    return {
        comfy: true,
        statusbar: Boolean(findExternalRegistry('statusbar', opts)),
        phone: Boolean(findExternalRegistry('phone', opts)),
    };
}

export async function listAllPrompts(opts = {}) {
    const items = listComfyPrompts().map((it) => ({ ...it, plugin: 'comfy', pluginLabel: PROMPT_PLUGIN_LABELS.comfy }));
    const availability = { comfy: true, statusbar: false, phone: false };

    const sbReg = findExternalRegistry('statusbar', opts);
    if (sbReg) {
        try {
            const raw = await sbReg.list();
            if (Array.isArray(raw)) {
                availability.statusbar = true;
                for (const r of raw) {
                    const it = normalizeExternalItem(r, 'statusbar');
                    if (it) items.push(it);
                }
            }
        } catch {
            // Statusbar list failure degrades gracefully.
        }
    }

    const phReg = findExternalRegistry('phone', opts);
    if (phReg) {
        try {
            const raw = await phReg.list();
            if (Array.isArray(raw)) {
                availability.phone = true;
                for (const r of raw) {
                    const it = normalizeExternalItem(r, 'phone');
                    if (it) items.push(it);
                }
            }
        } catch {
            // Phone list failure degrades gracefully.
        }
    }

    const counts = {
        comfy: items.filter((i) => i.plugin === 'comfy').length,
        statusbar: items.filter((i) => i.plugin === 'statusbar').length,
        phone: items.filter((i) => i.plugin === 'phone').length,
        customComfy: items.filter((i) => i.plugin === 'comfy' && i.isCustom).length,
        customStatusbar: items.filter((i) => i.plugin === 'statusbar' && i.isCustom).length,
        customPhone: items.filter((i) => i.plugin === 'phone' && i.isCustom).length,
    };
    counts.totalCustom = counts.customComfy + counts.customStatusbar + counts.customPhone;
    return { items, availability, counts };
}

function formatPromptTextForPack(entry) {
    const out = {
        label: String(entry.label || entry.key),
        category: String(entry.category || 'other'),
    };
    if (entry.structural) out.structural = true;
    out.text = String(entry.currentText ?? '');
    return out;
}

export async function exportPromptsPack(opts = {}) {
    const all = await listAllPrompts(opts);
    const comfySec = {};
    const sbSec = {};
    const phSec = {};
    for (const it of all.items) {
        if (it.plugin === 'comfy') comfySec[it.key] = formatPromptTextForPack(it);
        else if (it.plugin === 'statusbar') sbSec[it.key] = formatPromptTextForPack(it);
        else if (it.plugin === 'phone') phSec[it.key] = formatPromptTextForPack(it);
    }
    if (all.availability.phone) {
        phSec['games:thinkTagNote'] = {
            label: '桌游中心（谁是卧底/狼人杀/海龟汤）思考标签说明',
            category: 'games',
            text: PHONE_GAMES_THINK_NOTE_TEXT,
        };
    }
    return {
        format: PROMPT_PACK_FORMAT,
        version: PROMPT_PACK_VERSION,
        packId: `prompt-hub-export-${Date.now()}`,
        title: '三端提示词完整备份（统一审查中心导出）',
        description: '由 Comfy 三端提示词审查与一键导入/导出中心自动导出的当前生效提示词全集。',
        createdAt: new Date().toISOString(),
        plugins: {
            comfy: comfySec,
            statusbar: sbSec,
            phone: phSec,
            database: {},
        },
    };
}

export function parsePromptPackInput(input) {
    let obj = input;
    if (typeof input === 'string') {
        try {
            obj = JSON.parse(input);
        } catch (err) {
            return { ok: false, reason: 'JSON 解析失败：' + (err?.message || err) };
        }
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        return { ok: false, reason: '提示词包必须是 JSON 对象' };
    }
    if (!obj.plugins || typeof obj.plugins !== 'object' || Array.isArray(obj.plugins)) {
        return { ok: false, reason: '提示词包缺少 plugins 字段（非 st-three-plugin-prompts-pack 格式）' };
    }
    return { ok: true, pack: obj };
}

export async function previewImportPromptsPack(input, opts = {}) {
    const parsed = parsePromptPackInput(input);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    const pack = parsed.pack;
    const all = await listAllPrompts(opts);

    const summary = {};
    for (const p of ['comfy', 'statusbar', 'phone']) {
        const sec = (pack.plugins[p] && typeof pack.plugins[p] === 'object') ? pack.plugins[p] : {};
        const entries = Object.entries(sec).filter(([, v]) => v && typeof v === 'object' && typeof v.text === 'string');
        const liveByKey = new Map(all.items.filter((i) => i.plugin === p).map((i) => [i.key, i]));
        const available = p === 'comfy' ? true : Boolean(all.availability[p]);
        let changes = 0, same = 0, ignored = 0, unavailable = 0, structural = 0;
        const changeKeys = [];
        for (const [key, val] of entries) {
            const live = liveByKey.get(key);
            if (!available) {
                unavailable += 1;
                continue;
            }
            if (!live || (p === 'phone' && PHONE_IGNORED_INFO_KEYS.has(key))) {
                ignored += 1;
                continue;
            }
            if (live.structural) structural += 1;
            if (String(val.text) === String(live.currentText)) same += 1;
            else {
                changes += 1;
                if (changeKeys.length < 200) changeKeys.push(key);
            }
        }
        summary[p] = {
            label: PROMPT_PLUGIN_LABELS[p],
            available,
            total: entries.length,
            applicable: available ? entries.length - ignored : 0,
            changes,
            same,
            ignored,
            unavailable,
            structural,
            changeKeys,
        };
    }

    return {
        ok: true,
        pack,
        format: pack.format || '',
        version: pack.version ?? null,
        packId: String(pack.packId || ''),
        title: String(pack.title || '导入的提示词包'),
        summary,
        hasDatabase: Boolean(pack.plugins.database && Object.keys(pack.plugins.database).length),
    };
}

export async function applyImportPromptsPack(input, selection = {}, opts = {}) {
    const parsed = parsePromptPackInput(input);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    const pack = parsed.pack;
    const sel = {
        comfy: selection.comfy !== false,
        statusbar: selection.statusbar !== false,
        phone: selection.phone !== false,
    };

    const result = {
        ok: true,
        applied: { comfy: 0, statusbar: 0, phone: 0 },
        unchanged: { comfy: 0, statusbar: 0, phone: 0 },
        ignored: [],
        skippedPlugins: [],
        errors: [],
    };

    for (const p of ['comfy', 'statusbar', 'phone']) {
        if (!sel[p]) {
            result.skippedPlugins.push({ plugin: p, reason: '用户未勾选' });
            continue;
        }
        const sec = (pack.plugins[p] && typeof pack.plugins[p] === 'object') ? pack.plugins[p] : {};
        let reg = null;
        let validKeys = null;
        let currentByKey = new Map();
        if (p === 'comfy') {
            validKeys = new Set(Object.keys(COMFY_PROMPT_DEFAULTS));
            currentByKey = new Map(listComfyPrompts().map((i) => [i.key, i.currentText]));
        } else {
            reg = findExternalRegistry(p, opts);
            if (!reg || typeof reg.set !== 'function') {
                if (Object.keys(sec).length) result.skippedPlugins.push({ plugin: p, reason: '未检测到该插件或提示词注册表，已自动跳过' });
                continue;
            }
            try {
                const liveList = await reg.list();
                validKeys = new Set((liveList || []).map((it) => it.key));
                currentByKey = new Map((liveList || []).map((it) => [it.key, it.currentText]));
            } catch (err) {
                result.skippedPlugins.push({ plugin: p, reason: '读取注册表失败：' + (err?.message || err) });
                continue;
            }
        }

        for (const [key, entry] of Object.entries(sec)) {
            if (!entry || typeof entry.text !== 'string') continue;
            if (!validKeys.has(key) || (p === 'phone' && PHONE_IGNORED_INFO_KEYS.has(key))) {
                result.ignored.push({ plugin: p, key });
                continue;
            }
            const txt = entry.text;
            if (String(currentByKey.get(key) ?? '') === String(txt)) {
                result.unchanged[p] += 1;
                continue;
            }
            try {
                const r = p === 'comfy' ? setComfyPrompt(key, txt) : await reg.set(key, txt);
                if (r === false || (r && typeof r === 'object' && r.ok === false)) {
                    result.errors.push({ plugin: p, key, reason: r?.reason || r?.error || '写入被拒绝' });
                } else {
                    result.applied[p] += 1;
                }
            } catch (err) {
                result.errors.push({ plugin: p, key, reason: err?.message || String(err) });
            }
        }
    }
    result.ok = result.errors.length === 0;
    return result;
}

export async function resetAllPromptsToNewDefaults(opts = {}) {
    const res = { ok: true, comfy: 0, statusbar: false, phone: false };
    const rc = resetAllComfyPrompts();
    res.comfy = rc.reset || 0;
    const sbReg = findExternalRegistry('statusbar', opts);
    if (sbReg && typeof sbReg.resetAll === 'function') {
        try {
            const r = await sbReg.resetAll();
            res.statusbar = !(r && r.ok === false);
        } catch {
            res.statusbar = false;
        }
    }
    const phReg = findExternalRegistry('phone', opts);
    if (phReg && typeof phReg.resetAll === 'function') {
        try {
            const r = await phReg.resetAll();
            res.phone = !(r && r.ok === false);
        } catch {
            res.phone = false;
        }
    }
    return res;
}
