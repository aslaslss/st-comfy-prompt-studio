/**
 * Comic Composer — pure front-end HTML5 Canvas comic page layout & rendering engine.
 *
 * Used by both the chat-floor multi-panel comic card and the standalone "漫画工坊"
 * workspace. No external dependencies; works in browser and (for layout helpers)
 * in Node unit tests.
 */

export const COMIC_LAYOUTS = Object.freeze({
    'grid-2x2': { label: '四宫格', w: 1200, h: 1200 },
    'grid-2x3': { label: '六宫格', w: 1200, h: 1700 },
    'manga-page': { label: '日漫不规则分镜页', w: 1200, h: 1320 },
    'webtoon-strip': { label: '竖向条漫', w: 900, h: 0 },
});

export const COMIC_FILTERS = Object.freeze({
    color: { label: '彩漫' },
    manga: { label: '黑白日漫网点' },
    film: { label: '胶片四格' },
});

export const COMIC_RENDER_MODES = Object.freeze({
    panels: { label: '模式 A：逐格高清分镜 + Canvas 合成（默认）' },
    single: { label: '模式 B：单图极速分页 + Canvas 气泡叠加' },
    native: { label: '模式 C：MOSS 原生连贯漫画（自带中文对白与拟声词）' },
});

export const PANEL_ASPECTS = Object.freeze({
    '21:9': { w: 1344, h: 576 },
    '16:9': { w: 1280, h: 768 },
    '3:2': { w: 1216, h: 832 },
    '4:3': { w: 1152, h: 896 },
    '1:1': { w: 1024, h: 1024 },
    '3:4': { w: 896, h: 1152 },
    '2:3': { w: 832, h: 1216 },
});


/* -------------------------------------------------------------------------- */
/* R8.4: lightweight comic art style presets (request-scoped, never mutates    */
/* saved profile fixed prompt presets)                                         */
/* -------------------------------------------------------------------------- */

export const COMIC_ART_STYLES = Object.freeze({
    profile: Object.freeze({
        id: 'profile',
        label: '跟随档案默认',
        pre: '',
        post: '',
        negative: '',
        pageShell: '',
        nativeSuffix: '',
        storyboardHint: '',
        skipAdultBody: false,
    }),
    manhwa_adult: Object.freeze({
        id: 'manhwa_adult',
        label: '韩漫·成人全彩（秘密教学/美丽新世界系）',
        pre: 'pure 2D Korean adult webtoon manhwa illustration, flat 2D hand-drawn digital comic art, crisp ultra-fine dark-brown ink outlines, clean 2D cel-shading with warm peach-pink blush gradients, luminous anime-styled porcelain skin, large expressive 2D manhwa eyes with crisp white catchlights, sleek glossy drawn hair strands, glamorous curvy webtoon proportions, simplified 2D painted modern interior background and flat cel-shaded props, strictly 2D drawn webtoon artwork not 3D not photo',
        post: 'polished commercial 2D Korean manhwa webtoon finish, crisp 2D cel coloring, vibrant warm color palette, clean flat illustrated shading on both characters and backgrounds, sharp focus on faces expressions and clothing folds, strictly 2D comic illustration, no watermark, strictly no panel numbers or corner badges',
        negative: 'photorealistic, real photo, live action, 3d cgi render, rough sketch, heavy thick black western comic ink, monochrome, grayscale, halftone screentone dots, flat muddy coloring, dull matte dry skin, wrinkles, aged face, ugly face, distorted anatomy, extra fingers, watermark, signature',
        pageShell: 'cohesive {n}-panel full-color Korean webtoon comic page with crisp white gutters and clean panel borders, consistent character designs across all panels, reading left to right top to bottom',
        nativeSuffix: 'crisp native Chinese dialogue inside clean white speech bubbles placed strictly inside each matching panel and vivid colored 2D webtoon SFX lettering, pure 2D Korean manhwa art, no watermark, strictly no panel numbers or corner badges',
        storyboardHint: 'Korean adult webtoon manhwa style (Secret Class / A Wonderful New World aesthetic): sensual glossy skin highlights, expressive alluring glances, dramatic romantic/intimate close-ups and curvy flattering framing.',
        skipAdultBody: false,
    }),
    manga_shonen: Object.freeze({
        id: 'manga_shonen',
        label: '日漫·少年热血（强笔触/速度线）',
        pre: 'classic Japanese shonen action manga page art, bold expressive G-pen black ink linework with sharp dynamic line weight variation, high-contrast monochrome black and white, dramatic solid black ink shadows, energetic radial speed lines and impact action framing, crisp halftone screentone shading, dynamic foreshortening and intense heroic expressions',
        post: 'authentic serialized Japanese shonen jump manga print quality, razor-sharp black ink strokes on crisp white paper, explosive visual kinetic energy, dramatic lighting contrast, clean panel gutters, no watermark',
        negative: 'full color, colorful, watercolor, oil painting, photorealistic, real photo, live action, 3d render, soft airbrushed cel shading, blurry soft edges, pastel palette, muddy gray wash, deformed hands, extra fingers, watermark',
        pageShell: 'dynamic {n}-panel black-and-white Japanese shonen action manga page with bold inked borders, high-energy diagonal momentum and consistent character designs, reading left to right top to bottom',
        nativeSuffix: 'crisp native Chinese dialogue inside bold manga speech bubbles and explosive black-and-white manga SFX lettering, razor-sharp inked shonen manga art, no watermark, strictly no panel numbers or corner badges',
        storyboardHint: 'Japanese shonen action manga style: bold dynamic angles, dramatic foreshortening, intense expressions, high-energy action staging and punchy impactful dialogue.',
        skipAdultBody: false,
    }),
    manga_master: Object.freeze({
        id: 'manga_master',
        label: '日漫·大触精绘（顶级青年/商业本大师）',
        pre: 'master-tier Japanese seinen and doujinshi manga illustration, exquisitely refined fine G-pen and maru-pen ink linework, rich monochrome black and white with delicate layered gradient screentones and intricate fine pen cross-hatching, captivating glossy expressive eyes with crisp white highlight reflections, subtle blush hatching lines on cheeks, luminous glistening skin and sweat highlights carved in crisp white ink, lush detailed hair strands, master-level anatomical elegance and intense sensual emotional micro-expressions',
        post: 'museum-grade Japanese manga tankobon print scan quality, ultra-crisp fine ink precision, sumptuous tonal depth across blacks grays and pure whites, refined drapery folds and atmospheric screentone lighting, no watermark',
        negative: 'full color, colorful, neon colors, photorealistic, real photo, 3d cgi, crude rough sketch, amateur drawing, thick clumsy outlines, flat unshaded gray, muddy blurry wash, ugly face, distorted anatomy, extra fingers, watermark',
        pageShell: 'masterfully inked {n}-panel monochrome Japanese manga page with razor-clean black panel borders, rich layered screentones and consistent character designs across all panels, reading left to right top to bottom',
        nativeSuffix: 'crisp native Chinese dialogue inside clean refined manga speech bubbles and expressive hand-lettered manga SFX, master-tier fine-inked Japanese manga art, no watermark, strictly no panel numbers or corner badges',
        storyboardHint: 'Master-tier Japanese seinen/doujinshi manga style: focus on intense facial micro-expressions, glossy eye reflections, delicate blush/sweat details, intricate drapery folds, and refined sensual framing.',
        skipAdultBody: false,
    }),
    anime_color: Object.freeze({
        id: 'anime_color',
        label: '日系全彩动画漫',
        pre: 'high-budget theatrical Japanese anime comic art style, crisp clean refined anime lineart, vibrant luminous cel-shaded coloring with soft painterly gradient shadows, sparkling detailed anime eyes with bright catchlights, expressive character acting, dramatic anime cinematography and rich atmospheric lighting',
        post: 'polished full-color Japanese anime key-visual comic quality, vivid harmonious color palette, crisp highlights, clean readable composition, high-resolution digital anime illustration, no watermark',
        negative: 'photorealistic, real photo, live action, 3d cgi, monochrome, grayscale, rough messy sketch, dull washed-out colors, flat amateur coloring, distorted face, extra fingers, watermark',
        pageShell: 'cohesive {n}-panel full-color Japanese anime comic page with clean panel borders and consistent character designs, reading left to right top to bottom',
        nativeSuffix: 'crisp native Chinese dialogue inside clean white speech bubbles and vibrant colored anime SFX lettering, theatrical full-color anime comic art, no watermark, strictly no panel numbers or corner badges',
        storyboardHint: 'Full-color theatrical Japanese anime comic style: vivid expressive framing, clean anime visual acting and luminous lighting.',
        skipAdultBody: false,
    }),
    realistic: Object.freeze({
        id: 'realistic',
        label: '电影真人版',
        pre: 'cinematic live-action movie still photography, candid third-person narrative film frame, natural unposed authentic acting, unaware of the camera, strikingly attractive natural facial features, clear luminous realistic skin with subtle natural texture, shallow depth of field, naturalistic environmental lighting',
        post: 'shot on 35mm cinema lens, rich cinematic color grading, subtle organic film grain, authentic film storyboard composition, realistic photographic depth, no watermark',
        negative: 'anime, manga, cartoon, 2d illustration, cel shading, inked lineart, comic drawing, chibi, 3d cgi plastic skin, overly airbrushed, deformed face, extra fingers, watermark',
        pageShell: 'cohesive {n}-panel cinematic live-action movie storyboard grid with clean dark borders and consistent real-life actors across all frames, reading left to right top to bottom',
        nativeSuffix: 'clean white Chinese dialogue speech bubbles and crisp colored comic SFX overlaid on cinematic live-action film frames, no watermark, strictly no panel numbers or corner badges',
        storyboardHint: 'Cinematic live-action film photography style: realistic 35mm camera framing, natural unposed acting, realistic environmental lighting.',
        skipAdultBody: false,
    }),
    chibi: Object.freeze({
        id: 'chibi',
        label: 'Q 版萌系（不限格数）',
        pre: 'adorable Japanese chibi comic art style, cute 2-head-tall super-deformed chibi character proportions, soft round plump cheeks, oversized sparkling expressive anime eyes, lively exaggerated comedic reactions, clean smooth rounded warm-toned ink outlines, bright cheerful pastel cel-shading, playful lighthearted atmosphere',
        post: 'charming high-resolution chibi comic illustration finish, clean vibrant colors, crisp adorable facial expressions, tidy uncluttered cute backgrounds, no watermark',
        negative: 'realistic adult body proportions, tall realistic anatomy, photorealistic, real photo, live action, 3d cgi, gritty dark horror, harsh heavy shadows, wrinkles, realistic muscular details, scary face, distorted limbs, extra fingers, watermark',
        pageShell: 'adorable {n}-panel full-color chibi comic page with clean rounded panel borders and consistent cute chibi character designs across all panels, reading left to right top to bottom',
        nativeSuffix: 'cute white Chinese speech bubbles with playful dialogue and colorful bouncy chibi SFX lettering, adorable full-color chibi comic art, no watermark, strictly no panel numbers or corner badges',
        storyboardHint: 'Adorable super-deformed 2-head-tall chibi comic style (works for any panel count): use lively exaggerated cute comedic expressions (sparkling eyes, puffed cheeks, sweat drops, flustered blush) and punchy witty Chinese dialogue; keep character hair/eyes/signature marks recognizable in chibi form.',
        skipAdultBody: true,
    }),
});

export function listComicArtStyles(customStyles = []) {
    const builtin = Object.entries(COMIC_ART_STYLES).map(([id, v]) => ({ ...v, id, custom: false }));
    const custom = (Array.isArray(customStyles) ? customStyles : [])
        .filter((s) => s && s.id && !COMIC_ART_STYLES[s.id])
        .map((s) => ({
            id: String(s.id),
            label: String(s.label || '自定义画风'),
            pre: String(s.pre || ''),
            post: String(s.post || ''),
            negative: String(s.negative || ''),
            pageShell: String(s.pageShell || ''),
            nativeSuffix: String(s.nativeSuffix || ''),
            storyboardHint: String(s.storyboardHint || ''),
            skipAdultBody: s.skipAdultBody === true,
            boundProfileId: String(s.boundProfileId || '').trim(),
            custom: true,
        }));
    return [...builtin, ...custom];
}

export function getComicArtStyle(id, customStyles = []) {
    const key = String(id || 'profile');
    if (COMIC_ART_STYLES[key]) return { ...COMIC_ART_STYLES[key], boundProfileId: String(COMIC_ART_STYLES[key].boundProfileId || ''), custom: false };
    const found = (Array.isArray(customStyles) ? customStyles : []).find((s) => s && String(s.id) === key);
    if (found) {
        return {
            id: key,
            label: String(found.label || '自定义画风'),
            pre: String(found.pre || ''),
            post: String(found.post || ''),
            negative: String(found.negative || ''),
            pageShell: String(found.pageShell || ''),
            nativeSuffix: String(found.nativeSuffix || ''),
            storyboardHint: String(found.storyboardHint || ''),
            skipAdultBody: found.skipAdultBody === true,
            boundProfileId: String(found.boundProfileId || '').trim(),
            custom: true,
        };
    }
    return { ...COMIC_ART_STYLES.profile, boundProfileId: '', custom: false };
}

export function resolveComicArtStyle(id, { customArtStyles = [], styleOverrides = {} } = {}) {
    const base = getComicArtStyle(id, customArtStyles);
    base.hasOverride = false;
    // R8.4.1: track exactly which fields the user overrode (so profile partial tweaks never wipe other archive fixed words).
    base.overriddenFields = { pre: false, post: false, negative: false };
    const ovMap = styleOverrides && typeof styleOverrides === 'object' ? styleOverrides : {};
    const ov = ovMap[base.id];
    if (ov && typeof ov === 'object') {
        if (typeof ov.pre === 'string') { base.pre = ov.pre; base.hasOverride = true; base.overriddenFields.pre = true; }
        if (typeof ov.post === 'string') { base.post = ov.post; base.hasOverride = true; base.overriddenFields.post = true; }
        if (typeof ov.negative === 'string') { base.negative = ov.negative; base.hasOverride = true; base.overriddenFields.negative = true; }
        if (typeof ov.boundProfileId === 'string') {
            base.boundProfileId = ov.boundProfileId.trim();
            base.hasOverride = true;
        }
        if (typeof ov.label === 'string' && ov.label) base.label = ov.label;
    }
    return base;
}

/** Resolve request-scoped generate() option overrides for one comic art style. */
export function buildComicStyleGenerateOptions(artStyle, keepTriggerToken = true) {
    const art = artStyle || { id: 'profile', pre: '', post: '', negative: '' };
    const isProfile = art.id === 'profile';
    if (isProfile) {
        const fields = art.overriddenFields || {};
        const out = {};
        // R8.4.1: only pass keys the user actually overrode AND that are non-empty; archive pre/post/negative stay untouched otherwise.
        if (fields.pre && String(art.pre || '').trim()) out.overrideFixedPre = String(art.pre);
        if (fields.post && String(art.post || '').trim()) out.overrideFixedPost = String(art.post);
        if (fields.negative && String(art.negative || '').trim()) out.overrideNegative = String(art.negative);
        if (!Object.keys(out).length) return {};
        out.keepProfileTriggerToken = keepTriggerToken !== false;
        return out;
    }
    return {
        overrideFixedPre: String(art.pre || ''),
        overrideFixedPost: String(art.post || ''),
        overrideNegative: String(art.negative || ''),
        keepProfileTriggerToken: keepTriggerToken !== false,
    };
}

export const MAX_COMIC_PANELS = 10;

export function clampComicPanelCount(panelCount = 4) {
    const n = Math.round(Number(panelCount) || 4);
    return Math.max(2, Math.min(MAX_COMIC_PANELS, n));
}

/** Pick the nearest 64px-aligned generation aspect for a layout slot rect. */
export function pickNearestPanelAspect(rectW, rectH) {
    const ratio = Math.max(0.1, Number(rectW) || 1) / Math.max(0.1, Number(rectH) || 1);
    let best = '1:1';
    let bestDiff = Infinity;
    for (const [key, dim] of Object.entries(PANEL_ASPECTS)) {
        const diff = Math.abs(Math.log(ratio / (dim.w / dim.h)));
        if (diff < bestDiff) {
            bestDiff = diff;
            best = key;
        }
    }
    return best;
}

/** Human-readable per-panel slot descriptions injected into comicUser {{panel_slots}}. */
export function describeLayoutPanelSlots(layout, panelCount = 4, width = 1200, height = 0) {
    const count = clampComicPanelCount(panelCount);
    const normLayout = normalizeComicLayout(layout, count);
    const size = height ? { width, height } : computeComicCanvasSize(normLayout, count);
    const rects = computeComicPanelRects(normLayout, count, size.width, size.height);
    const shapeDesc = (key) => {
        if (key === '21:9') return '21:9 panoramic horizontal strip — frame horizontally, keep heads/eyes centered vertically';
        if (key === '16:9') return '16:9 wide establishing shot';
        if (key === '3:2') return '3:2 wide';
        if (key === '4:3') return '4:3 landscape';
        if (key === '1:1') return '1:1 square';
        if (key === '3:4') return '3:4 vertical portrait';
        if (key === '2:3') return '2:3 tall vertical portrait';
        return key;
    };
    return rects.map((r, idx) => {
        const aspect = pickNearestPanelAspect(r.w, r.h);
        return `Panel ${idx + 1}: ${shapeDesc(aspect)} (preferred aspect ${aspect})`;
    }).join('; ');
}

/** Page partition used by mode B (single-image comic pages) and mode C (native comic). */
export function partitionComicPages(panelCount = 4, { maxPerPage = 4 } = {}) {
    const count = clampComicPanelCount(panelCount);
    const pages = [];
    if (count <= maxPerPage) {
        pages.push({ start: 0, count });
    } else if (count === 6 && maxPerPage === 4) {
        pages.push({ start: 0, count: 3 }, { start: 3, count: 3 });
    } else {
        let start = 0;
        while (start < count) {
            const remain = count - start;
            let size = Math.min(maxPerPage, remain);
            if (remain === 5) size = 3; // avoid 4+1 orphan page for 5/9-like leftovers
            pages.push({ start, count: size });
            start += size;
        }
    }
    return pages;
}

export function normalizeComicLayout(layout, panelCount = 4) {
    const l = String(layout || '').trim();
    const count = clampComicPanelCount(panelCount);
    if (l === 'grid-2x2' || l === 'grid-2x3' || l === 'grid-2xN') return count >= 5 ? 'grid-2x3' : 'grid-2x2';
    if (l === 'manga-page') return 'manga-page';
    if (l === 'webtoon-strip') return 'webtoon-strip';
    return count >= 5 ? 'grid-2x3' : 'grid-2x2';
}

export function computeComicCanvasSize(layout, panelCount = 4) {
    const count = clampComicPanelCount(panelCount);
    if (layout === 'webtoon-strip') {
        return { width: 900, height: 420 + count * 420 };
    }
    if (layout === 'manga-page') {
        if (count <= 4) return { width: 1200, height: 1320 };
        if (count <= 6) return { width: 1200, height: 1700 };
        if (count <= 8) return { width: 1200, height: 2320 };
        return { width: 1200, height: 2940 };
    }
    if (layout === 'grid-2x3') {
        const rows = Math.ceil(count / 2);
        if (count <= 4) return { width: 1200, height: 1200 };
        if (count <= 6) return { width: 1200, height: 1700 };
        return { width: 1200, height: Math.max(2200, rows * 600) };
    }
    return { width: 1200, height: 1200 };
}

/**
 * Returns panel rectangles (in pixels) for the chosen layout.
 * Layouts intentionally mimic comic page rhythm with irregular manga splits.
 */
export function computeComicPanelRects(layout, panelCount = 4, width = 1200, height = 1200, { margin = 22, gutter = 18 } = {}) {
    const count = Math.max(1, Math.min(MAX_COMIC_PANELS, Number(panelCount) || 4));
    const innerW = Math.max(100, width - margin * 2);
    const innerH = Math.max(100, height - margin * 2);
    const finishGrid = (cols, rows) => {
        const cw = (innerW - gutter * (cols - 1)) / cols;
        const ch = (innerH - gutter * (rows - 1)) / rows;
        const out = [];
        for (let i = 0; i < count; i += 1) {
            const c = i % cols, r = Math.floor(i / cols);
            out.push({ x: Math.round(margin + c * (cw + gutter)), y: Math.round(margin + r * (ch + gutter)), w: Math.round(cw), h: Math.round(ch) });
        }
        return out;
    };
    if (layout === 'webtoon-strip') {
        const h = (innerH - gutter * (count - 1)) / count;
        const out = [];
        for (let i = 0; i < count; i += 1) out.push({ x: margin, y: Math.round(margin + i * (h + gutter)), w: innerW, h: Math.round(h) });
        return out;
    }
    if (layout === 'manga-page') {
        let norm = [];
        if (count <= 2) {
            norm = [{ x: 0, y: 0, w: 1, h: 0.49 }, { x: 0, y: 0.51, w: 1, h: 0.49 }].slice(0, count);
        } else if (count <= 4) {
            norm = [
                { x: 0, y: 0, w: 0.58, h: 0.45 },
                { x: 0.6, y: 0, w: 0.4, h: 0.45 },
                { x: 0, y: 0.47, w: 0.4, h: 0.53 },
                { x: 0.42, y: 0.47, w: 0.58, h: 0.53 },
                { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
                { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
            ].slice(0, count);
        } else if (count <= 6) {
            // R8: 6-panel row 3 height relaxed 0.28 -> 0.33 to avoid ultra-thin strips
            norm = [
                { x: 0, y: 0, w: 0.6, h: 0.36 },
                { x: 0.62, y: 0, w: 0.38, h: 0.36 },
                { x: 0, y: 0.38, w: 1, h: 0.33 },
                { x: 0, y: 0.73, w: 0.38, h: 0.27 },
                { x: 0.4, y: 0.73, w: 0.3, h: 0.27 },
                { x: 0.72, y: 0.73, w: 0.28, h: 0.27 },
            ].slice(0, count);
        } else if (count <= 8) {
            norm = [
                { x: 0, y: 0, w: 0.58, h: 0.28 },
                { x: 0.6, y: 0, w: 0.4, h: 0.28 },
                { x: 0, y: 0.3, w: 0.38, h: 0.34 },
                { x: 0.4, y: 0.3, w: 0.6, h: 0.34 },
                { x: 0, y: 0.66, w: 0.6, h: 0.34 },
                { x: 0.62, y: 0.66, w: 0.38, h: 0.16 },
                { x: 0.62, y: 0.84, w: 0.38, h: 0.16 },
                { x: 0.0, y: 0.0, w: 0.5, h: 0.5 },
            ].slice(0, count);
        } else {
            const rows = [
                [0, 0.26, [0.58, 0.4]],
                [0.28, 0.24, [0.38, 0.6]],
                [0.54, 0.22, [0.28, 0.30, 0.34]],
                [0.78, 0.22, [0.22, 0.36, 0.34]],
            ];
            const slots = 2 + 2 + 3 + 3;
            norm = [];
            for (let r = 0; r < rows.length && norm.length < slots; r += 1) {
                const [y, h, widths] = rows[r];
                let x = 0;
                for (const w of widths) {
                    norm.push({ x, y, w, h });
                    x += w + 0.02;
                }
            }
            norm = norm.slice(0, count);
        }
        const gap = gutter / innerW;
        const gapY = gutter / innerH;
        return norm.map((r) => ({
            x: Math.round(margin + r.x * innerW + (r.x > 0 ? gap / 2 * innerW : 0)),
            y: Math.round(margin + r.y * innerH + (r.y > 0 ? gapY / 2 * innerH : 0)),
            w: Math.round(r.w * innerW - (r.x > 0 && r.x + r.w < 0.999 ? gap / 2 * innerW : 0) - (r.w < 1 && r.x === 0 ? gap / 2 * innerW : 0)),
            h: Math.round(r.h * innerH - (r.y > 0 && r.y + r.h < 0.999 ? gapY / 2 * innerH : 0) - (r.h < 1 && r.y === 0 ? gapY / 2 * innerH : 0)),
        }));
    }
    // grid-2xN family: 2 columns, 1..5 rows
    if (count <= 2) return finishGrid(1, count);
    if (count <= 4) return finishGrid(2, 2);
    return finishGrid(2, Math.ceil(count / 2));
}

export function findPanelIndexAtPoint(x, y, rects = []) {
    for (let i = 0; i < rects.length; i += 1) {
        const r = rects[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return i;
    }
    return -1;
}

function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
}

function wrapChineseText(ctx, text, maxWidth) {
    const s = String(text || '').trim();
    if (!s) return [];
    const lines = [];
    let line = '';
    for (const ch of s) {
        if (ch === '\n') {
            if (line) lines.push(line);
            line = '';
            continue;
        }
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) {
            lines.push(line);
            line = ch;
        } else {
            line = test;
        }
    }
    if (line) lines.push(line);
    return lines;
}

function bubbleBoxRect(panelRect, pos, wFrac, hFrac) {
    const pad = Math.max(10, Math.min(panelRect.w, panelRect.h) * 0.035);
    const bw = Math.min(panelRect.w - pad * 2, Math.max(panelRect.w * wFrac, 150));
    const bh = Math.min(panelRect.h - pad * 2, Math.max(panelRect.h * hFrac, 64));
    const p = String(pos || 'tl').toLowerCase();
    let x = panelRect.x + pad;
    let y = panelRect.y + pad;
    if (p === 'tr') x = panelRect.x + panelRect.w - pad - bw;
    if (p === 'bl') y = panelRect.y + panelRect.h - pad - bh;
    if (p === 'br') {
        x = panelRect.x + panelRect.w - pad - bw;
        y = panelRect.y + panelRect.h - pad - bh;
    }
    return { x, y, w: bw, h: bh };
}

export function drawComicBubble(ctx, bubble, panelRect) {
    if (!ctx || !bubble || !panelRect) return;
    const text = String(bubble.text || '').trim();
    if (!text) return;
    const style = ['speech', 'thought', 'shout', 'narration'].includes(bubble.style) ? bubble.style : 'speech';
    const fontSize = Math.max(18, Math.min(34, Math.round(panelRect.w / 17)));
    ctx.save();
    ctx.font = `700 ${fontSize}px "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const padX = Math.round(fontSize * 0.85);
    const padY = Math.round(fontSize * 0.62);
    // Measure wrapped text to size bubble around it
    const maxTextW = Math.max(120, Math.min(panelRect.w * 0.62, 420));
    let lines = wrapChineseText(ctx, text, maxTextW);
    if (lines.length > 4) lines = lines.slice(0, 4);
    const lineH = Math.round(fontSize * 1.28);
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
    const boxW = Math.min(panelRect.w - 20, Math.ceil(textW + padX * 2 + (style === 'thought' ? 14 : 0)));
    const boxH = Math.min(panelRect.h - 20, Math.ceil(lines.length * lineH + padY * 2 + (style === 'thought' ? 10 : 0)));
    const pad = Math.max(10, Math.min(panelRect.w, panelRect.h) * 0.035);
    const p = String(bubble.pos || 'tl').toLowerCase();
    let cx = panelRect.x + pad + boxW / 2;
    let cy = panelRect.y + pad + boxH / 2;
    if (String(p).includes('r')) cx = panelRect.x + panelRect.w - pad - boxW / 2;
    if (String(p).includes('b')) cy = panelRect.y + panelRect.h - pad - boxH / 2;
    const x = cx - boxW / 2;
    const y = cy - boxH / 2;

    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111';
    ctx.fillStyle = style === 'narration' ? '#fffdf2' : '#ffffff';
    ctx.lineWidth = Math.max(2.5, fontSize * 0.12);

    if (style === 'narration') {
        ctx.fillRect(x, y, boxW, boxH);
        ctx.strokeRect(x, y, boxW, boxH);
        ctx.fillStyle = '#111';
    } else if (style === 'thought') {
        // Cloud puffs
        ctx.beginPath();
        const puffs = 10;
        const rx = boxW / 2, ry = boxH / 2;
        for (let i = 0; i < puffs; i += 1) {
            const ang = (Math.PI * 2 * i) / puffs;
            const px = cx + Math.cos(ang) * (rx - 4);
            const py = cy + Math.sin(ang) * (ry - 4);
            const rr = Math.min(boxW, boxH) * 0.14;
            ctx.moveTo(px + rr, py);
            ctx.arc(px, py, rr, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        const trail = [
            { dx: 0.56, dy: 0.72, r: 0.075 },
            { dx: 0.66, dy: 0.88, r: 0.048 },
        ];
        for (const t of trail) {
            const tx = cx + boxW * (p.includes('r') ? -t.dx : t.dx) * 0.75;
            const ty = cy + boxH * (p.includes('b') ? -t.dy : t.dy) * 0.72;
            const rr = Math.min(boxW, boxH) * t.r;
            ctx.moveTo(tx + rr, ty);
            ctx.arc(tx, ty, rr, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#111';
    } else if (style === 'shout') {
        const spikes = 16;
        const rx = boxW / 2 + 10, ry = boxH / 2 + 8;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i += 1) {
            const ang = (Math.PI * i) / spikes;
            const k = i % 2 === 0 ? 1 : 0.78;
            const px = cx + Math.cos(ang) * rx * k;
            const py = cy + Math.sin(ang) * ry * k;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#111';
    } else {
        // Speech: rounded capsule + tail towards center
        const rad = Math.min(boxH / 2, 26);
        roundRectPath(ctx, x, y, boxW, boxH, rad);
        ctx.fill();
        ctx.stroke();
        const tailDirX = p.includes('r') ? -1 : 1;
        const tailDirY = p.includes('b') ? -1 : 1;
        const tx = cx + tailDirX * boxW * 0.26;
        const ty = cy + tailDirY * (boxH / 2 - 2);
        ctx.beginPath();
        ctx.moveTo(tx - 12, ty);
        ctx.lineTo(tx + tailDirX * 26, ty + tailDirY * 42);
        ctx.lineTo(tx + 16, ty);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = '#111';
        ctx.stroke();
        // re-mask join line
        ctx.beginPath();
        ctx.moveTo(tx - 10, ty - tailDirY * 2);
        ctx.lineTo(tx + 14, ty - tailDirY * 2);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(4, fontSize * 0.16);
        ctx.stroke();
        ctx.fillStyle = '#111';
    }

    // Speaker tiny label above text
    let textTop = y + padY;
    const speaker = String(bubble.speaker || '').trim();
    if (speaker) {
        ctx.fillStyle = 'rgba(17,17,17,0.62)';
        ctx.font = `600 ${Math.max(12, Math.round(fontSize * 0.58))}px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(speaker.slice(0, 10), x + 10, y - 6);
        ctx.textAlign = 'center';
    }
    ctx.fillStyle = '#111';
    ctx.font = `700 ${fontSize}px "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif`;
    lines.forEach((line, idx) => {
        ctx.fillText(line, cx, textTop + lineH * idx + lineH / 2 + (speaker ? 4 : 0));
    });
    ctx.restore();
}

export function drawComicSfx(ctx, sfx, panelRect) {
    if (!ctx || !sfx) return;
    const text = String(sfx.text || (typeof sfx === 'string' ? sfx : '') || '').trim();
    if (!text) return;
    const pos = String(sfx.pos || 'tr').toLowerCase();
    const fontSize = Math.max(30, Math.min(64, Math.round(panelRect.w / 9)));
    ctx.save();
    ctx.font = `900 italic ${fontSize}px "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const pad = 22;
    let cx = panelRect.x + panelRect.w - pad - tw / 2;
    let cy = panelRect.y + pad + fontSize * 0.7;
    if (pos.includes('l')) cx = panelRect.x + pad + tw / 2;
    if (pos.includes('b')) cy = panelRect.y + panelRect.h - pad - fontSize * 0.7;
    cx = Math.max(panelRect.x + tw / 2 + 8, Math.min(panelRect.x + panelRect.w - tw / 2 - 8, cx));
    cy = Math.max(panelRect.y + fontSize * 0.65, Math.min(panelRect.y + panelRect.h - fontSize * 0.65, cy));
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(8, fontSize * 0.28);
    ctx.strokeStyle = '#ffffff';
    ctx.strokeText(text, cx, cy);
    ctx.lineWidth = Math.max(4, fontSize * 0.12);
    ctx.strokeStyle = '#111111';
    ctx.strokeText(text, cx, cy);
    ctx.fillStyle = '#facc15';
    ctx.fillText(text, cx, cy);
    ctx.restore();
}

function drawImageCover(ctx, img, x, y, w, h, cropAlign = 'top') {
    if (!img) {
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(x, y, w, h);
        return;
    }
    const iw = img.naturalWidth || img.width || 1;
    const ih = img.naturalHeight || img.height || 1;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = x + (w - dw) / 2;
    // R8: default vertical crop anchor 28% from top (prevents decapitating heads); 'center'=0.5, 'bottom'=0.72
    const frac = cropAlign === 'center' ? 0.5 : cropAlign === 'bottom' ? 0.72 : 0.28;
    const dy = y - (dh - h) * frac;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
}

function applyComicFilter(ctx, filter, x, y, w, h) {
    if (filter === 'manga') {
        // Desaturate via multiply/saturation blend + subtle screentone dots
        ctx.save();
        ctx.globalCompositeOperation = 'saturation';
        ctx.fillStyle = '#808080';
        ctx.fillRect(x, y, w, h);
        ctx.restore();
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = 'rgba(30,30,30,0.28)';
        ctx.fillRect(x, y, w, h);
        ctx.restore();
        ctx.save();
        ctx.fillStyle = 'rgba(17,17,17,0.13)';
        const step = 10;
        for (let py = y + 4; py < y + h; py += step) {
            for (let px = x + ((Math.floor((py - y) / step) % 2) ? step / 2 : 0); px < x + w; px += step) {
                ctx.beginPath();
                ctx.arc(px, py, 1.35, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    } else if (filter === 'film') {
        ctx.save();
        ctx.fillStyle = 'rgba(255,196,120,0.16)';
        ctx.fillRect(x, y, w, h);
        const g = ctx.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.28, x + w / 2, y + h / 2, Math.max(w, h) * 0.72);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, 'rgba(20,12,4,0.38)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, h);
        ctx.restore();
    }
}

/**
 * Renders a full comic page onto a canvas.
 * `images` is an array aligned with `panels`; each item may be HTMLImageElement/Canvas/ImageBitmap/null.
 * For `single` render mode the caller passes the single generated page image via `singleImage`.
 */
export function renderComicPage(canvas, {
    layout = 'grid-2x2',
    filter = 'color',
    showBubbles = true,
    panels = [],
    images = [],
    singleImage = null,
    renderMode = 'panels',
    title = '',
    cropAlign = 'top',
    singleImages = null,
    pagePanelCounts = null,
    pageImages = null,
} = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') return { ok: false, reason: 'no-canvas' };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, reason: 'no-ctx' };
    // R8 mode C: native comic pages (generated with baked Chinese text) — vertically stack pages, never overlay bubbles.
    const nativePages = Array.isArray(pageImages) ? pageImages.filter(Boolean) : (renderMode === 'native' && singleImage ? [singleImage] : []);
    if (renderMode === 'native' && nativePages.length) {
        const pageW = 1024;
        const dims = nativePages.map((img) => {
            const iw = img.naturalWidth || img.width || pageW;
            const ih = img.naturalHeight || img.height || pageW;
            return { w: pageW, h: Math.max(256, Math.round(pageW * ih / Math.max(1, iw))) };
        });
        const totalH = dims.reduce((sum, d) => sum + d.h, 0);
        canvas.width = pageW;
        canvas.height = totalH;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageW, totalH);
        const counts = Array.isArray(pagePanelCounts) && pagePanelCounts.length === nativePages.length
            ? pagePanelCounts
            : nativePages.map((_, pi) => {
                const pagePanels = panels.filter((p) => Number(p?.pageIndex) === pi);
                return Number(pagePanels[0]?.pageCount) || pagePanels.length || 4;
            });
        const rects = [];
        let y = 0;
        nativePages.forEach((img, i) => {
            const ph = dims[i].h;
            ctx.drawImage(img, 0, y, pageW, ph);
            // R8.4: mode C native pages must also honour the post filter (Canvas-only, no redraw).
            applyComicFilter(ctx, filter, 0, y, pageW, ph);
            // R8.2: native pages also expose real per-panel global rects (2-panel last page = 2x1, not 2x2).
            const pc = Math.max(1, Math.min(4, Number(counts[i]) || 4));
            const cols = pc <= 1 ? 1 : 2;
            const rows = pc <= 2 ? 1 : 2;
            const qw = pageW / cols;
            const qh = ph / rows;
            for (let k = 0; k < pc; k += 1) {
                rects.push({
                    x: (k % cols) * qw,
                    y: y + Math.floor(k / cols) * qh,
                    w: qw,
                    h: qh,
                });
            }
            y += ph;
        });
        return { ok: true, width: pageW, height: totalH, rects, layout: 'native', pages: dims.length };
    }
    // R8 mode B multi-page (e.g. 6 panels = 3+3 pages) stacked vertically
    const singlePages = Array.isArray(singleImages) ? singleImages.filter(Boolean) : (Array.isArray(pageImages) ? pageImages.filter(Boolean) : []);
    if (renderMode === 'single' && singlePages.length > 1) {
        const counts = Array.isArray(pagePanelCounts) && pagePanelCounts.length === singlePages.length
            ? pagePanelCounts
            : singlePages.map(() => 4);
        const pageW = 1200;
        const pageDims = singlePages.map((img) => {
            const iw = img.naturalWidth || img.width || pageW;
            const ih = img.naturalHeight || img.height || pageW;
            return { w: pageW, h: Math.max(400, Math.round(pageW * ih / Math.max(1, iw))) };
        });
        const totalH = pageDims.reduce((sum, d) => sum + d.h, 0);
        canvas.width = pageW;
        canvas.height = totalH;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageW, totalH);
        let cursorY = 0;
        let panelOffset = 0;
        const multiRects = [];
        singlePages.forEach((img, pageIdx) => {
            const pc = Math.max(1, Math.min(4, Number(counts[pageIdx]) || 4));
            const cols = pc <= 1 ? 1 : 2;
            // R8.2: 2-panel last page (e.g. 10-page = 4+4+2) is a 2x1 strip, never 2 rows.
            const rows = pc <= 2 ? 1 : 2;
            const ph = pageDims[pageIdx].h;
            ctx.drawImage(img, 0, cursorY, pageW, ph);
            applyComicFilter(ctx, filter, 0, cursorY, pageW, ph);
            const qw = pageW / cols;
            const qh = ph / rows;
            for (let i = 0; i < pc; i += 1) {
                const quadRect = {
                    x: (i % cols) * qw,
                    y: cursorY + Math.floor(i / cols) * qh,
                    w: qw,
                    h: qh,
                };
                multiRects.push(quadRect);
                if (!showBubbles) continue;
                const p = panels[panelOffset + i] || {};
                for (const b of p.bubbles || []) drawComicBubble(ctx, b, quadRect);
                if (p.sfx && (p.sfx.text || typeof p.sfx === 'string')) drawComicSfx(ctx, p.sfx, quadRect);
            }
            cursorY += ph;
            panelOffset += pc;
        });
        return { ok: true, width: pageW, height: totalH, rects: multiRects, layout: 'multi-single', pages: singlePages.length };
    }
    const count = Math.max(1, Math.min(MAX_COMIC_PANELS, panels.length || 4));
    const normLayout = normalizeComicLayout(layout, count);
    const size = computeComicCanvasSize(normLayout, count);
    canvas.width = size.width;
    canvas.height = size.height;
    // Paper background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size.width, size.height);
    const rects = computeComicPanelRects(normLayout, count, size.width, size.height);
    if (title) {
        // Keep top margin clean: title uses subtle caption bar if provided
        ctx.save();
        ctx.fillStyle = '#111';
        ctx.font = `800 30px "Noto Sans SC", "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(String(title).slice(0, 24), 24, 4);
        ctx.restore();
    }
    const useSingle = renderMode === 'single' && singleImage;
    if (useSingle) {
        // Single four-panel image already contains grid; overlay bubbles per quadrant
        drawImageCover(ctx, singleImage, 0, 0, size.width, size.height, cropAlign);
        applyComicFilter(ctx, filter, 0, 0, size.width, size.height);
        if (showBubbles) {
            const halfW = size.width / 2;
            const halfH = size.height / 2;
            rects.forEach((r, idx) => {
                const p = panels[idx] || {};
                const quadRect = {
                    x: (idx % 2) * halfW,
                    y: Math.floor(idx / 2) * halfH,
                    w: halfW,
                    h: halfH,
                };
                for (const b of p.bubbles || []) drawComicBubble(ctx, b, quadRect);
                if (p.sfx && (p.sfx.text || typeof p.sfx === 'string')) drawComicSfx(ctx, p.sfx, quadRect);
            });
        }
        return { ok: true, width: size.width, height: size.height, rects, layout: normLayout };
    }
    rects.forEach((r, idx) => {
        const img = images[idx] || null;
        drawImageCover(ctx, img, r.x, r.y, r.w, r.h, cropAlign);
        applyComicFilter(ctx, filter, r.x, r.y, r.w, r.h);
        // Crisp comic panel border
        ctx.save();
        ctx.strokeStyle = '#111111';
        ctx.lineWidth = 6;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.restore();
        if (showBubbles) {
            const p = panels[idx] || {};
            for (const b of p.bubbles || []) drawComicBubble(ctx, b, r);
            if (p.sfx && (p.sfx.text || typeof p.sfx === 'string')) drawComicSfx(ctx, p.sfx, r);
        }
    });
    return { ok: true, width: size.width, height: size.height, rects, layout: normLayout };
}

export function canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
    return new Promise((resolve) => {
        if (!canvas || typeof canvas.toBlob !== 'function') {
            resolve(null);
            return;
        }
        try {
            canvas.toBlob((blob) => resolve(blob), type, quality);
        } catch {
            resolve(null);
        }
    });
}

export function canvasToDataUrl(canvas, type = 'image/png', quality = 0.95) {
    try {
        return canvas.toDataURL(type, quality);
    } catch {
        return '';
    }
}

export const comicComposer = {
    COMIC_LAYOUTS,
    COMIC_FILTERS,
    COMIC_RENDER_MODES,
    COMIC_ART_STYLES,
    PANEL_ASPECTS,
    MAX_COMIC_PANELS,
    listComicArtStyles,
    getComicArtStyle,
    resolveComicArtStyle,
    buildComicStyleGenerateOptions,
    clampComicPanelCount,
    pickNearestPanelAspect,
    describeLayoutPanelSlots,
    partitionComicPages,
    normalizeComicLayout,
    computeComicCanvasSize,
    computeComicPanelRects,
    findPanelIndexAtPoint,
    drawComicBubble,
    drawComicSfx,
    renderComicPage,
    canvasToBlob,
    canvasToDataUrl,
};
