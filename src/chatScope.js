/**
 * Unified current-chat scope helpers (zero-dependency module to avoid circular imports).
 * Every history record and database-synced character is anchored to `${cardKey}::${chatId}`.
 */

function resolveContext() {
    try {
        if (globalThis?.SillyTavern?.getContext) return globalThis.SillyTavern.getContext();
        const parentWin = globalThis?.parent && globalThis.parent !== globalThis ? globalThis.parent : null;
        if (parentWin?.SillyTavern?.getContext) return parentWin.SillyTavern.getContext();
    } catch {
        // Cross-origin access or non-browser environment: ignore.
    }
    return null;
}

export function getCurrentCardKeyFromContext(ctx = resolveContext()) {
    if (!ctx) return '';
    const gid = ctx.groupId;
    if (gid !== null && gid !== undefined && String(gid).trim() !== '') {
        return `group:${String(gid).trim()}`;
    }
    let character = null;
    if (Array.isArray(ctx.characters) && ctx.characterId !== undefined && ctx.characterId !== null) {
        character = ctx.characters[ctx.characterId] || null;
    }
    const avatar = String(character?.avatar || '').trim();
    const charName = String(character?.name || '').trim();
    const fallbackName = String(ctx.name2 || '').trim();
    const keyPart = avatar || charName || fallbackName;
    return keyPart ? `card:${keyPart}` : '';
}

export function getCurrentChatIdFromContext(ctx = resolveContext()) {
    if (!ctx) return '';
    return String(ctx.chatId || ctx.chat_metadata?.file_name || ctx.chatMetadata?.file_name || '').trim();
}

/**
 * Returns `${cardKey}::${chatId}` for the active conversation, or `''` when no chat is active.
 * @param {string} [cardKeyOverride] Optional explicit cardKey (e.g. app.currentStCardKey()).
 */
export function getCurrentChatKey(cardKeyOverride = undefined) {
    const ctx = resolveContext();
    const chatId = getCurrentChatIdFromContext(ctx);
    if (!chatId) return '';
    const cardKey = String(cardKeyOverride !== undefined && cardKeyOverride !== null ? cardKeyOverride : getCurrentCardKeyFromContext(ctx) || '').trim();
    return `${cardKey}::${chatId}`;
}

export function getCurrentCardAndChat() {
    const ctx = resolveContext();
    const cardKey = getCurrentCardKeyFromContext(ctx);
    const chatId = getCurrentChatIdFromContext(ctx);
    return {
        cardKey,
        chatId,
        chatKey: chatId ? `${cardKey}::${chatId}` : '',
    };
}

/**
 * Fingerprint of current character-relevant table names and column headers.
 * Changing DB template (columns) or table layout changes this signature.
 */
export function computeDbTableSignature(tables = []) {
    const parts = [];
    for (const t of Array.isArray(tables) ? tables : []) {
        const name = String(t?.name || t?.id || '').trim();
        if (!name) continue;
        // Skip pure non-character noise tables so unrelated template sheets don't churn character signature unnecessarily,
        // but include all character/person/appearance-bearing tables.
        const headers = Array.isArray(t?.headers) ? t.headers.map((h) => String(h || '').trim()) : [];
        const relevant = /(角色|人物|恋爱|主角|NSFW|在场|地图|服装)/i.test(name)
            || headers.some((h) => /(姓名|外貌提示词|身材提示词|appearance_prompt|body_prompt)/i.test(h));
        if (relevant) parts.push(`${name}#${headers.join('|')}`);
    }
    parts.sort();
    const raw = parts.join(';');
    let h = 5381;
    for (let i = 0; i < raw.length; i++) h = ((33 * h) ^ raw.charCodeAt(i)) >>> 0;
    return `sig-${h.toString(36)}-${parts.length}-${raw.length}`;
}
