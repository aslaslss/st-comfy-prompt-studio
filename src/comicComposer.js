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
    panels: { label: '逐格高清分镜 + Canvas 合成（默认）' },
    single: { label: '单图极速四宫格 + Canvas 气泡叠加' },
});

export const PANEL_ASPECTS = Object.freeze({
    '1:1': { w: 1024, h: 1024 },
    '3:4': { w: 896, h: 1152 },
    '4:3': { w: 1152, h: 896 },
    '16:9': { w: 1280, h: 768 },
});

export function normalizeComicLayout(layout, panelCount = 4) {
    const l = String(layout || '').trim();
    if (l === 'grid-2x2') return 'grid-2x2';
    if (l === 'grid-2x3') return panelCount >= 5 ? 'grid-2x3' : 'grid-2x2';
    if (l === 'manga-page') return 'manga-page';
    if (l === 'webtoon-strip') return 'webtoon-strip';
    return Number(panelCount) >= 5 ? 'grid-2x3' : 'grid-2x2';
}

export function computeComicCanvasSize(layout, panelCount = 4) {
    const count = Math.max(1, Math.min(6, Number(panelCount) || 4));
    if (layout === 'webtoon-strip') {
        return { width: 900, height: 420 + count * 420 };
    }
    if (layout === 'grid-2x3') {
        return { width: 1200, height: count >= 5 ? 1700 : 1200 };
    }
    if (layout === 'manga-page') {
        return { width: 1200, height: count >= 5 ? 1700 : 1320 };
    }
    return { width: 1200, height: 1200 };
}

/**
 * Returns panel rectangles (in pixels) for the chosen layout.
 * Layouts intentionally mimic comic page rhythm with irregular manga splits.
 */
export function computeComicPanelRects(layout, panelCount = 4, width = 1200, height = 1200, { margin = 22, gutter = 18 } = {}) {
    const count = Math.max(1, Math.min(6, Number(panelCount) || 4));
    const innerW = Math.max(100, width - margin * 2);
    const innerH = Math.max(100, height - margin * 2);
    const unit = (f) => f;
    let norm = [];
    if (layout === 'webtoon-strip') {
        const h = (innerH - gutter * (count - 1)) / count;
        for (let i = 0; i < count; i += 1) {
            norm.push({ x: 0, y: i * (h + gutter), w: innerW, h });
        }
        return norm.map((r) => ({ ...r, x: Math.round(r.x + margin), y: Math.round(r.y + margin), w: Math.round(r.w), h: Math.round(r.h) }));
    }
    if (layout === 'manga-page') {
        if (count <= 4) {
            norm = [
                { x: 0, y: 0, w: 0.58, h: 0.45 },
                { x: 0.6, y: 0, w: 0.4, h: 0.45 },
                { x: 0, y: 0.47, w: 0.4, h: 0.53 },
                { x: 0.42, y: 0.47, w: 0.58, h: 0.53 },
                { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
                { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
            ].slice(0, count);
        } else {
            norm = [
                { x: 0, y: 0, w: 0.6, h: 0.36 },
                { x: 0.62, y: 0, w: 0.38, h: 0.36 },
                { x: 0, y: 0.38, w: 1, h: 0.28 },
                { x: 0, y: 0.68, w: 0.38, h: 0.32 },
                { x: 0.4, y: 0.68, w: 0.3, h: 0.32 },
                { x: 0.72, y: 0.68, w: 0.28, h: 0.32 },
            ];
        }
    } else if (layout === 'grid-2x3' && count > 4) {
        const cols = 2, rows = Math.ceil(count / cols);
        const cw = (innerW - gutter * (cols - 1)) / cols;
        const ch = (innerH - gutter * (rows - 1)) / rows;
        for (let i = 0; i < count; i += 1) {
            const c = i % cols, r = Math.floor(i / cols);
            norm.push({ x: margin + c * (cw + gutter), y: margin + r * (ch + gutter), w: cw, h: ch });
        }
        return norm.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
    } else {
        const cols = 2, rows = 2;
        const cw = (innerW - gutter * (cols - 1)) / cols;
        const ch = (innerH - gutter * (rows - 1)) / rows;
        for (let i = 0; i < Math.min(count, 4); i += 1) {
            const c = i % cols, r = Math.floor(i / cols);
            norm.push({ x: margin + c * (cw + gutter), y: margin + r * (ch + gutter), w: cw, h: ch });
        }
        // Extra panels (5th/6th in a square grid) split the last cell into two columns
        if (count > 4) {
            const last = norm[3];
            const smallW = (last.w - gutter) / 2;
            norm[3] = { ...last, w: last.w, h: last.h };
            // Use bottom-right region split vertically for 5th/6th
            norm.length = 3;
            const third = (last.h - gutter) / 2;
            norm.push({ x: last.x, y: last.y, w: last.w, h: third });
            norm.push({ x: last.x, y: last.y + third + gutter, w: last.w, h: third });
            if (count >= 6) {
                const fifth = norm[4];
                norm[4] = { x: fifth.x, y: fifth.y, w: smallW, h: fifth.h };
                norm.push({ x: fifth.x + smallW + gutter, y: fifth.y, w: smallW, h: fifth.h });
                norm.length = 6;
            }
        }
        return norm.map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }));
    }
    // manga-page normalized rects
    const gap = gutter / innerW;
    const gapY = gutter / innerH;
    return norm.map((r) => ({
        x: Math.round(margin + r.x * innerW + (r.x > 0 ? gap / 2 * innerW : 0)),
        y: Math.round(margin + r.y * innerH + (r.y > 0 ? gapY / 2 * innerH : 0)),
        w: Math.round(r.w * innerW - (r.x > 0 && r.x + r.w < 1 ? gap / 2 * innerW : 0) - (r.w < 1 && r.x === 0 ? gap / 2 * innerW : 0)),
        h: Math.round(r.h * innerH - (r.y > 0 && r.y + r.h < 1 ? gapY / 2 * innerH : 0) - (r.h < 1 && r.y === 0 ? gapY / 2 * innerH : 0)),
    }));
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

function drawImageCover(ctx, img, x, y, w, h) {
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
    const dy = y + (h - dh) / 2;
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
} = {}) {
    if (!canvas || typeof canvas.getContext !== 'function') return { ok: false, reason: 'no-canvas' };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, reason: 'no-ctx' };
    const count = Math.max(1, Math.min(6, panels.length || 4));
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
        drawImageCover(ctx, singleImage, 0, 0, size.width, size.height);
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
        drawImageCover(ctx, img, r.x, r.y, r.w, r.h);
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
    PANEL_ASPECTS,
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
