/**
 * Wordbook pack ("词库包") manager.
 *
 * A pack is a single wordbook file that the user installs explicitly:
 *  - local packs live inside the extension under `packs/` (zero network);
 *  - remote packs live in `weilin9999/WeiLin-Comfyui-Tools-Prompt` (master
 *    branch) and are fetched from a selectable mirror (GitHub Raw, jsDelivr or
 *    a custom prefix). A local file with the same basename always wins.
 *
 * Nothing here writes to IndexedDB; installing is orchestrated by ui.js so the
 * first-run library stays empty until the user clicks 安装.
 */

export const PACKS_BASE_URL = new URL('../packs/', import.meta.url).href;
export const DEFAULT_REMOTE = Object.freeze({
    provider: 'github',
    repo: 'weilin9999/WeiLin-Comfyui-Tools-Prompt',
    branch: 'master',
});

export const MIRROR_MODES = Object.freeze([
    { id: 'raw', label: 'GitHub Raw 直连' },
    { id: 'jsdelivr', label: 'jsDelivr CDN' },
    { id: 'custom', label: '自定义镜像前缀' },
]);

export class PackError extends Error {
    constructor(message, { code = 'pack', hint = '', status = 0, cause = null } = {}) {
        super(message);
        this.name = 'PackError';
        this.code = code;
        this.hint = hint;
        this.status = status;
        if (cause) this.cause = cause;
    }
}

let manifestCache = null;

export function normalizePackSettings(input) {
    const raw = input && typeof input === 'object' ? input : {};
    const mirror = ['raw', 'jsdelivr', 'custom'].includes(raw.mirror) ? raw.mirror : 'raw';
    return {
        mirror,
        customPrefix: String(raw.customPrefix ?? '').trim(),
    };
}

export function encodePackPath(remotePath) {
    return String(remotePath || '')
        .split('/')
        .filter((part) => part !== '')
        .map((part) => encodeURIComponent(part))
        .join('/');
}

export function packBasename(pack) {
    const value = String(pack?.file || pack?.remotePath || '').trim();
    const parts = value.split(/[\\/]/);
    return parts[parts.length - 1] || '';
}

/**
 * Builds the download URL for a remote pack under the chosen mirror.
 */
export function buildRemotePackUrl(pack, settings = {}, remote = DEFAULT_REMOTE) {
    const repo = String(remote?.repo || DEFAULT_REMOTE.repo);
    const branch = String(remote?.branch || DEFAULT_REMOTE.branch);
    const remotePath = String(pack?.remotePath || '').replace(/^\/+/, '');
    if (!remotePath) throw new PackError('这个词库包缺少远程路径。', { code: 'config' });
    const normalized = normalizePackSettings(settings);
    const encoded = encodePackPath(remotePath);
    if (normalized.mirror === 'jsdelivr') {
        return `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${encoded}`;
    }
    if (normalized.mirror === 'custom') {
        const prefix = normalized.customPrefix.replace(/\/+$/, '');
        if (!prefix) {
            throw new PackError('已选择「自定义镜像前缀」，但还没有填写前缀地址。', {
                code: 'config',
                hint: '例如 https://your-mirror.example/weilin（会拼成 <前缀>/<仓库内路径>），或切换回 GitHub Raw / jsDelivr。',
            });
        }
        if (!/^https?:\/\//i.test(prefix)) {
            throw new PackError(`自定义镜像前缀必须以 http:// 或 https:// 开头：${prefix}`, { code: 'config' });
        }
        return `${prefix}/${encoded}`;
    }
    return `https://raw.githubusercontent.com/${repo}/${branch}/${encoded}`;
}

export function buildLocalPackUrl(pack) {
    const file = encodeURIComponent(packBasename(pack));
    if (!file) throw new PackError('这个词库包缺少文件名。', { code: 'config' });
    return `${PACKS_BASE_URL}${file}`;
}

export function buildRemoteTreeUrl(remote = DEFAULT_REMOTE) {
    const repo = String(remote?.repo || DEFAULT_REMOTE.repo);
    const branch = String(remote?.branch || DEFAULT_REMOTE.branch);
    return `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
}

export function describePackError(error, settings = {}) {
    const mirror = normalizePackSettings(settings).mirror;
    if (error instanceof PackError) return { message: error.message, hint: error.hint || '' };
    const message = error?.message || String(error);
    if (/Failed to fetch|NetworkError|Load failed|TypeError/i.test(message)) {
        return {
            message: '无法访问词库下载源（网络错误或被浏览器拦截）。',
            hint: '可以在词库包窗口顶部切换到 jsDelivr CDN 或自定义镜像后重试；也可以把文件直接放进扩展的 packs/ 目录作为本地词库包。',
        };
    }
    return { message, hint: mirror === 'raw' ? '如持续失败，请切换到 jsDelivr CDN 或自定义镜像。' : '' };
}

function isRemotePack(pack) {
    return pack?.source === 'remote' && Boolean(pack?.remotePath);
}

/**
 * Merges local and remote pack lists. Local files always win: a remote entry
 * whose basename matches a local pack is dropped, and remote entries whose
 * basename matches a local pack are converted to the local entry.
 */
export function mergePackLists(localPacks = [], remotePacks = []) {
    const localByBase = new Map();
    for (const pack of localPacks || []) {
        if (!pack) continue;
        const base = packBasename(pack);
        if (base) localByBase.set(base, { ...pack, source: 'local' });
    }
    const merged = [...localByBase.values()];
    const seen = new Set(localByBase.keys());
    for (const pack of remotePacks || []) {
        if (!pack) continue;
        const base = packBasename(pack);
        if (!base || seen.has(base)) continue;
        seen.add(base);
        merged.push({ ...pack, source: 'remote' });
    }
    return merged;
}

function packTitleFromPath(remotePath) {
    const base = String(remotePath).split('/').pop() || remotePath;
    const danbooru = /^danbooru[_-]?(\d{4})[_-](\d{2})[_-](\d{2})[_-](\d+)/i.exec(base);
    if (danbooru) {
        return `Danbooru 分卷 ${danbooru[4]}（${danbooru[1]}-${danbooru[2]}-${danbooru[3]}）`;
    }
    const tagsMatch = /^tags[_-]?(\d{4})[_-](\d{2})[_-](\d{2})/i.exec(base);
    if (tagsMatch) {
        return `WeiLin 云端 Tag 词库（${tagsMatch[1]}-${tagsMatch[2]}-${tagsMatch[3]}）`;
    }
    const nsfw = /NSFW.*?(\d{4})[_-](\d{2})[_-](\d{2})[_-](\d+)/i.exec(base);
    if (nsfw) {
        return `WeiLin NSFW 词库（${nsfw[1]}-${nsfw[2]}-${nsfw[3]} #${nsfw[4]}）`;
    }
    return base.replace(/\.(sql|json|csv|txt)$/i, '');
}

function packDescriptionFromPath(remotePath) {
    const path = String(remotePath);
    if (/^danbooru\//i.test(path)) {
        return 'Danbooru 热门标签分卷（含中文翻译，每卷约 2000 条）。安装后归入「Danbooru」分类，可按分卷单独卸载。';
    }
    if (/nsfw/i.test(path)) {
        return 'WeiLin 专属 NSFW 词库（R18 词），带中文释义与分组。';
    }
    if (/^tags\//i.test(path)) {
        return 'WeiLin 云端通用 Tag 词库，带中文释义与一/二级分类。';
    }
    return '远程词库文件。';
}

/**
 * Turns a GitHub `git/trees?recursive=1` response into remote pack entries.
 * Only `.sql` / `.json` / `.csv` / `.txt` files under `tags/` and `danbooru/`
 * are treated as wordbooks.
 */
export function remotePacksFromTree(treeJson, remote = DEFAULT_REMOTE) {
    const entries = Array.isArray(treeJson?.tree) ? treeJson.tree : [];
    const repo = String(remote?.repo || DEFAULT_REMOTE.repo);
    const branch = String(remote?.branch || DEFAULT_REMOTE.branch);
    const packs = [];
    for (const entry of entries) {
        if (!entry || entry.type !== 'blob') continue;
        const path = String(entry.path || '');
        if (!/\.(sql|json|csv|txt)$/i.test(path)) continue;
        if (!/^(tags|danbooru)\//i.test(path)) continue;
        const base = path.split('/').pop();
        const format = path.toLowerCase().endsWith('.sql') ? 'sql' : path.toLowerCase().endsWith('.json') ? 'json' : path.toLowerCase().endsWith('.csv') ? 'csv' : 'txt';
        packs.push({
            id: `remote:${path}`,
            name: packTitleFromPath(path),
            description: packDescriptionFromPath(path),
            file: base,
            remotePath: path,
            format,
            source: 'remote',
            group: /^danbooru\//i.test(path) ? 'danbooru' : 'weilin-tags',
            category: /^danbooru\//i.test(path) ? 'Danbooru' : '',
            size: Number(entry.size) || 0,
            repo,
            branch,
        });
    }
    // Stable order: tags first (newest date first), then danbooru by file name.
    packs.sort((a, b) => {
        const ga = a.group === 'danbooru' ? 1 : 0;
        const gb = b.group === 'danbooru' ? 1 : 0;
        if (ga !== gb) return ga - gb;
        return a.remotePath.localeCompare(b.remotePath, 'en');
    });
    return packs;
}

/**
 * Loads `packs/index.json` bundled with the extension.
 */
export async function loadLocalManifest({ force = false } = {}) {
    if (manifestCache && !force) return manifestCache;
    const url = `${PACKS_BASE_URL}index.json`;
    let response;
    try {
        response = await fetch(url, { credentials: 'omit', cache: 'no-store' });
    } catch (error) {
        throw new PackError('读取本地词库包清单失败：无法加载 packs/index.json。', {
            code: 'manifest',
            hint: '请确认扩展目录中存在 packs/index.json；如果是 GitHub 安装，确认该文件已随仓库上传。',
            cause: error,
        });
    }
    if (!response.ok) {
        throw new PackError(`读取本地词库包清单失败：HTTP ${response.status}。`, {
            code: 'manifest',
            status: response.status,
            hint: '请确认扩展目录中存在 packs/index.json。',
        });
    }
    let manifest;
    try {
        manifest = await response.json();
    } catch (error) {
        throw new PackError(`packs/index.json 不是有效的 JSON：${error.message}`, { code: 'manifest' });
    }
    const remote = { ...DEFAULT_REMOTE, ...(manifest?.remote && typeof manifest.remote === 'object' ? manifest.remote : {}) };
    const packs = Array.isArray(manifest?.packs) ? manifest.packs.filter((pack) => pack && pack.id && (pack.file || pack.remotePath)) : [];
    manifestCache = { ...manifest, remote, packs };
    return manifestCache;
}

export function clearManifestCache() {
    manifestCache = null;
}

/**
 * Fetches the live file list from the GitHub API.
 * @returns {Promise<{packs: object[], remote: object}>}
 */
export async function fetchRemotePackList({ remote = DEFAULT_REMOTE, signal = null } = {}) {
    const url = buildRemoteTreeUrl(remote);
    let response;
    try {
        response = await fetch(url, {
            credentials: 'omit',
            cache: 'no-store',
            headers: { Accept: 'application/vnd.github+json' },
            signal,
        });
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        throw new PackError('刷新云端词库列表失败：无法连接 GitHub API。', {
            code: 'network',
            hint: '可能是网络/代理问题，或 GitHub API 在当前网络不可达；已回退到内置清单。也可以直接把词库文件放进扩展的 packs/ 目录。',
            cause: error,
        });
    }
    if (response.status === 403 || response.status === 429) {
        throw new PackError(`刷新云端词库列表失败：GitHub API 返回 HTTP ${response.status}（未登录请求有每小时 60 次的限额）。`, {
            code: 'rate-limit',
            status: response.status,
            hint: '稍后再试即可；期间继续使用内置清单里的远程词库条目。',
        });
    }
    if (!response.ok) {
        throw new PackError(`刷新云端词库列表失败：GitHub API 返回 HTTP ${response.status}。`, {
            code: 'http',
            status: response.status,
            hint: '已回退到内置清单；如果仓库路径有变化，请检查 packs/index.json 的 remote.repo / remote.branch。',
        });
    }
    let payload;
    try {
        payload = await response.json();
    } catch (error) {
        throw new PackError(`GitHub API 返回的不是 JSON：${error.message}`, { code: 'protocol' });
    }
    const packs = remotePacksFromTree(payload, remote);
    if (!packs.length) {
        throw new PackError('GitHub API 返回的文件列表里没有找到词库文件。', {
            code: 'empty',
            hint: '已回退到内置清单；仓库可能调整了目录结构。',
        });
    }
    return { packs, remote };
}

/**
 * Fetches the text of a pack. Local packs (and remote packs that have a local
 * twin with the same basename) are read from the extension's own `packs/`
 * folder; everything else is downloaded from the selected mirror.
 *
 * @returns {Promise<{text: string, from: 'local'|'remote', url: string}>}
 */
export async function fetchPackText(pack, { settings = {}, remote = DEFAULT_REMOTE, localManifest = null, signal = null } = {}) {
    const base = packBasename(pack);
    const localPacks = Array.isArray(localManifest?.packs) ? localManifest.packs : [];
    const hasLocalTwin = localPacks.some((item) => item?.source !== 'remote' && packBasename(item) === base);
    const useLocal = pack?.source !== 'remote' || hasLocalTwin;
    if (useLocal) {
        const url = buildLocalPackUrl({ file: base });
        let response;
        try {
            response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal });
        } catch (error) {
            throw new PackError(`读取本地词库包失败：${base}`, {
                code: 'local-missing',
                hint: '请确认 packs/ 目录下存在该文件；如果扩展是从 GitHub 安装的，确认 packs/ 已随仓库上传。',
                cause: error,
            });
        }
        if (!response.ok) {
            throw new PackError(`读取本地词库包失败：${base}（HTTP ${response.status}）。`, {
                code: 'local-missing',
                status: response.status,
                hint: '请确认 packs/ 目录下存在该文件，或改用远程词库条目下载。',
            });
        }
        return { text: await response.text(), from: 'local', url };
    }
    const url = buildRemotePackUrl(pack, settings, remote);
    let response;
    try {
        response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal });
    } catch (error) {
        if (error?.name === 'AbortError') throw error;
        throw new PackError(`下载词库包失败：无法连接下载源（${base}）。`, {
            code: 'network',
            hint: '请检查网络/代理，或在词库包窗口顶部切换下载源（GitHub Raw / jsDelivr CDN / 自定义镜像）后重试。',
            cause: error,
        });
    }
    if (!response.ok) {
        const modeHint = normalizePackSettings(settings).mirror === 'raw'
            ? '可以切换到 jsDelivr CDN 或自定义镜像后重试；也可以把文件放进扩展的 packs/ 目录。'
            : '请检查自定义镜像前缀是否正确（会拼成 <前缀>/<仓库内路径>），或换回 GitHub Raw / jsDelivr。';
        throw new PackError(`下载词库包失败：${base}（HTTP ${response.status}）。`, {
            code: 'http',
            status: response.status,
            hint: modeHint,
        });
    }
    return { text: await response.text(), from: 'remote', url };
}
