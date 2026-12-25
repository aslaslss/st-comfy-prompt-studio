/**
 * Dynamic State Overlay Engine (v2.5.0)
 *
 * Pure switch-based temporary visual modifier generator:
 * - Active strictly when `settings.enabled === true` (no hardcoded scene exemptions).
 * - Reads live RP state from `window.__ubStoryContextSnapshot?.()` (with optional
 *   lightweight chat-text fallback when `settings.chatFallback` is true).
 * - Outputs style-aware temporary visual modifiers (`moss` / `tag` / `anima` / `nai`)
 *   without ever mutating permanent character or outfit records.
 */

function pickText(obj, keys) {
    if (!obj || typeof obj !== 'object') return '';
    for (const key of keys) {
        const val = obj[key];
        if (val !== undefined && val !== null && String(val).trim()) {
            return String(val).trim();
        }
    }
    return '';
}

function pickNumber(obj, keys) {
    if (!obj || typeof obj !== 'object') return NaN;
    for (const key of keys) {
        const val = Number(obj[key]);
        if (Number.isFinite(val)) return val;
    }
    return NaN;
}

function extractTargetRecord(snapshot, characterName = '') {
    if (!snapshot || typeof snapshot !== 'object') return null;
    const targetKey = String(characterName || '').trim().toLowerCase();
    const lists = [
        snapshot.presentCharacters,
        snapshot.characters,
        snapshot.actors,
        snapshot.cast,
    ].filter(Array.isArray);
    if (targetKey) {
        for (const list of lists) {
            const hit = list.find((c) => {
                const n = String(c?.name || c?.characterName || '').trim().toLowerCase();
                return n && (n === targetKey || n.includes(targetKey) || targetKey.includes(n));
            });
            if (hit) return hit;
        }
    }
    if (snapshot.activeCharacter && typeof snapshot.activeCharacter === 'object') {
        return snapshot.activeCharacter;
    }
    for (const list of lists) {
        if (list.length > 0 && list[0] && typeof list[0] === 'object') return list[0];
    }
    return snapshot;
}

function mapEmotionPhrase(raw, isTagStyle) {
    const text = String(raw || '').trim();
    if (!text) return '';
    const rules = [
        [/羞|害羞|脸红|娇羞|blush|shy|embarrass/i, 'flushed cheeks, shy averted gaze', 'blush, shy, looking away'],
        [/泣|哭|流泪|泪眼|委屈|cry|tear|sob/i, 'glistening tears in eyes, trembling lips', 'tears, crying, watery eyes'],
        [/怒|生气|愤怒|恼火|angry|furious/i, 'furrowed brows, fierce glare', 'angry, furrowed brow, glare'],
        [/笑|开心|愉悦|温柔|幸福|happy|smile|joy|gentle/i, 'warm gentle smile, bright relaxed eyes', 'gentle smile, happy'],
        [/惊|震惊|慌张|害怕|恐惧|fear|scared|shock|panic/i, 'wide startled eyes, tense expression', 'wide-eyed, surprised, nervous'],
        [/倦|疲惫|困|虚弱|tired|exhausted|weak/i, 'heavy-lidded tired eyes, slightly parted lips', 'tired, half-closed eyes'],
        [/魅|诱惑|挑逗|迷离|沉醉|seduct|arous|dazed|horny|lust/i, 'sultry half-lidded eyes, heavy blush, parted lips', 'half-closed eyes, heavy blush, parted lips, bedroom eyes'],
    ];
    for (const [re, moss, tag] of rules) {
        if (re.test(text)) return isTagStyle ? tag : moss;
    }
    return '';
}

function mapEnvironmentPhrase(weather, timeOfDay, isTagStyle) {
    const combined = `${weather || ''} ${timeOfDay || ''}`.trim();
    if (!combined) return '';
    const parts = [];
    if (/暴雨|大雨|雷雨|storm|heavy rain/i.test(combined)) {
        parts.push(isTagStyle ? 'heavy rain, wet hair, wet clothes, rain droplets' : 'drenched in heavy rain, wet clinging hair and water droplets');
    } else if (/雨|小雨|细雨|rain|drizzle/i.test(combined)) {
        parts.push(isTagStyle ? 'light rain, damp hair, raindrops' : 'light rain droplets on hair and shoulders');
    } else if (/雪|下雪|暴雪|snow/i.test(combined)) {
        parts.push(isTagStyle ? 'falling snow, snowflakes on hair, winter breath' : 'delicate snowflakes resting on hair, crisp winter air');
    } else if (/雾|迷雾|fog|mist/i.test(combined)) {
        parts.push(isTagStyle ? 'misty atmosphere, soft fog' : 'soft misty haze in the air');
    }

    if (/深夜|午夜|黑夜|夜晚|晚上|night|midnight/i.test(combined)) {
        parts.push(isTagStyle ? 'nighttime lighting, cool moonlight' : 'soft nighttime ambient lighting');
    } else if (/黄昏|傍晚|夕阳|日落|sunset|dusk|evening/i.test(combined)) {
        parts.push(isTagStyle ? 'golden hour, warm sunset glow' : 'warm golden sunset glow');
    } else if (/清晨|黎明|早晨|日出|dawn|morning|sunrise/i.test(combined)) {
        parts.push(isTagStyle ? 'soft morning sunlight, dawn light' : 'soft cool morning light');
    }
    return parts.join(', ');
}

function mapDamagePhrase(raw, isTagStyle) {
    const text = String(raw || '').trim();
    if (!text) return '';
    const parts = [];
    if (/破损|撕裂|衣衫不整|凌乱|扯开|torn|ripped|disheveled|messy clothes/i.test(text)) {
        parts.push(isTagStyle ? 'torn clothes, disheveled clothing, messy hair' : 'disheveled slightly torn clothing and tousled hair');
    }
    if (/湿透|打湿|汗湿|soaked|wet|sweat/i.test(text)) {
        parts.push(isTagStyle ? 'wet clothes, sweat, glossy skin' : 'damp clinging fabric and glistening skin');
    }
    if (/战损|受伤|擦伤|血迹|bruise|wound|blood|battle/i.test(text)) {
        parts.push(isTagStyle ? 'light scratches, dust on skin, battle worn' : 'light scuff marks and faint dust from combat');
    }
    return parts.join(', ');
}

function mapPhysiologyPhrase(record, snapshot, isTagStyle) {
    const arousal = pickNumber(record, ['arousalLevel', 'arousal', 'lustLevel', 'desire'])
        || pickNumber(snapshot, ['arousalLevel', 'arousal']);
    const physiology = pickText(record, ['physiology', 'bodyState', 'physicalState', 'status'])
        || pickText(snapshot, ['physiology', 'bodyState']);
    const isLewd = record?.isLewd === true || snapshot?.isLewd === true;
    const parts = [];

    if ((Number.isFinite(arousal) && arousal >= 60) || /发情|动情|高潮|潮红|喘息|汗津津|敏感|aroused|flushed|sweating|panting/i.test(physiology)) {
        parts.push(isTagStyle
            ? 'heavy blush, sweat, glossy skin, parted lips, steamy breath'
            : 'deep flushed skin with light sheen of sweat and slightly parted lips');
    } else if ((Number.isFinite(arousal) && arousal >= 30) || isLewd) {
        parts.push(isTagStyle
            ? 'light blush, warm skin, slightly messy hair'
            : 'soft rosy flush across cheeks and neck');
    }
    if (/发抖|颤抖|腿软|无力|trembl|shiver/i.test(physiology)) {
        parts.push(isTagStyle ? 'trembling, unsteady posture' : 'visibly trembling posture');
    }
    return parts.join(', ');
}

function mapPregnancyPhrase(record, snapshot, isTagStyle) {
    const stage = pickText(record, ['pregnancyStage', 'pregnancy', 'pregnant'])
        || pickText(snapshot, ['pregnancyStage', 'pregnancy']);
    const weeks = pickNumber(record, ['pregnancyWeeks', 'pregnantWeeks'])
        || pickNumber(snapshot, ['pregnancyWeeks', 'pregnantWeeks']);
    if (!stage && !(Number.isFinite(weeks) && weeks > 0)) return '';
    if (/否|无|未孕|none|false|0/i.test(stage) && !(Number.isFinite(weeks) && weeks > 0)) return '';

    if ((Number.isFinite(weeks) && weeks >= 28) || /孕晚期|临产|大腹|late|third trimester/i.test(stage)) {
        return isTagStyle ? 'pregnant, visibly round pregnant belly' : 'visibly round late-stage pregnant belly';
    }
    if ((Number.isFinite(weeks) && weeks >= 14) || /孕中期|显怀|middle|second trimester/i.test(stage)) {
        return isTagStyle ? 'pregnant, gently rounded baby bump' : 'gently rounded mid-pregnancy baby bump';
    }
    if ((Number.isFinite(weeks) && weeks >= 4) || /孕早期|怀孕|early|pregnant/i.test(stage)) {
        return isTagStyle ? 'subtle early pregnancy belly curve' : 'subtle gentle curve at the lower belly';
    }
    return '';
}

function extractChatFallbackHints(chatText = '') {
    const text = String(chatText || '').slice(-1200);
    if (!text.trim()) return {};
    return {
        emotion: text,
        weather: text,
        timeOfDay: text,
        status: text,
        physiology: text,
    };
}

function readPhoneRemoteToyState() {
    const win = typeof window !== 'undefined' ? window : globalThis;
    try {
        if (typeof win?.__ubpCoreApi?.getRemoteToyState === 'function') {
            return win.__ubpCoreApi.getRemoteToyState();
        }
        if (typeof globalThis.__ubpCoreApi?.getRemoteToyState === 'function') {
            return globalThis.__ubpCoreApi.getRemoteToyState();
        }
    } catch { /* ignore */ }
    try {
        if (win?.parent && win.parent !== win && typeof win.parent.__ubpCoreApi?.getRemoteToyState === 'function') {
            return win.parent.__ubpCoreApi.getRemoteToyState();
        }
    } catch { /* ignore cross-origin parent */ }
    return null;
}

function resolveRemoteToyEntryForCharacter(remoteState, characterName = '') {
    if (!remoteState || typeof remoteState !== 'object') return null;
    const target = String(characterName || '').trim().toLowerCase();
    if (!target) return null;
    const matchesName = (candidate) => {
        const n = String(candidate || '').trim().toLowerCase();
        return Boolean(n && (n === target || n.includes(target) || target.includes(n)));
    };
    if (Array.isArray(remoteState)) {
        return remoteState.find((item) => item && typeof item === 'object'
            && matchesName(item.peer || item.characterName || item.targetName || item.name || item.charName)) || null;
    }
    const listCandidates = [remoteState.items, remoteState.targets, remoteState.activeTargets, remoteState.characters].filter(Array.isArray);
    for (const list of listCandidates) {
        const hit = list.find((item) => item && typeof item === 'object'
            && matchesName(item.peer || item.characterName || item.targetName || item.name || item.charName));
        if (hit) return hit;
    }
    const directName = remoteState.peer || remoteState.characterName || remoteState.targetName || remoteState.name || remoteState.charName || remoteState.activeCharacter;
    if (matchesName(directName)) return remoteState;
    if (remoteState.byCharacter && typeof remoteState.byCharacter === 'object') {
        for (const [k, v] of Object.entries(remoteState.byCharacter)) {
            if (v && typeof v === 'object' && (matchesName(k) || matchesName(v.peer || v.characterName || v.targetName || v.name || v.charName))) {
                return v;
            }
        }
    }
    return null;
}

function mapPhoneRemoteToyPhrase(remoteState, characterName, isTagStyle) {
    const entry = resolveRemoteToyEntryForCharacter(remoteState, characterName);
    if (!entry) return '';
    if (entry.enabled === false || entry.active === false) return '';
    const level = pickNumber(entry, ['level', 'intensity', 'gear', 'power', 'strength']);
    const hasLevel = Number.isFinite(level) && level > 0;
    const hasChallenge = Boolean(
        entry.challengeActive
        || entry.challengeScene
        || (Array.isArray(entry.challengeRules) && entry.challengeRules.length > 0)
        || entry.enduranceChallenge
        || entry.enduranceActive
        || (entry.challenge && entry.challenge.active !== false)
        || entry.catalyst
        || entry.catalystActive
        || (Array.isArray(entry.catalysts) && entry.catalysts.length > 0),
    );
    const isEdging = Boolean(
        entry.edging
        || entry.isEdging
        || entry.denial
        || /寸止|边缘|edging|denial|overdrive/i.test(String(entry.wave || entry.mode || entry.status || entry.state || '')),
    );
    if (!hasLevel && !hasChallenge && !isEdging) return '';

    if ((hasLevel && level >= 5) || isEdging) {
        return isTagStyle
            ? 'heavy blush, trembling, watery eyes, tears in eyes, parted lips, dazed expression, sweat'
            : 'deeply flushed cheeks, visibly trembling posture, glistening tears at the corners of dazed eyes, parted lips struggling to hold composure';
    }
    if ((hasLevel && level >= 3) || hasChallenge) {
        return isTagStyle
            ? 'blush, biting lip, holding back, light sweat, tense posture, shaky breath'
            : 'flushed cheeks, biting lower lip while trying to hold back, light sheen of sweat and subtly tense posture';
    }
    return isTagStyle
        ? 'light blush, shy expression, slightly flustered, averted gaze'
        : 'soft shy blush across cheeks, slightly flustered expression with subtle tension';
}

/**
 * Computes temporary dynamic visual modifiers from live RP state.
 * Pure switch-based: active strictly when `settings.enabled === true`.
 *
 * @param {object} options
 * @param {object} [options.settings] normalized dynamicState settings
 * @param {string} [options.style] 'moss' | 'tag' | 'anima' | 'nai'
 * @param {string} [options.characterName] target character name
 * @param {object|null} [options.snapshot] optional override for window.__ubStoryContextSnapshot()
 * @param {object|null} [options.remoteToyState] optional override for __ubpCoreApi.getRemoteToyState()
 * @param {string} [options.recentChatText] optional fallback text when snapshot is unavailable
 */
export function buildDynamicStateOverlay({
    settings = null,
    style = 'moss',
    characterName = '',
    snapshot = undefined,
    remoteToyState = undefined,
    recentChatText = '',
} = {}) {
    const cfg = settings && typeof settings === 'object' ? settings : { enabled: false };
    if (cfg.enabled !== true) {
        return {
            enabled: false,
            active: false,
            modifiersText: '',
            segments: [],
            snapshotUsed: false,
        };
    }

    let liveSnapshot = snapshot;
    if (liveSnapshot === undefined) {
        try {
            if (typeof globalThis.__ubStoryContextSnapshot === 'function') {
                liveSnapshot = globalThis.__ubStoryContextSnapshot();
            }
        } catch {
            liveSnapshot = null;
        }
    }

    let snapshotUsed = Boolean(liveSnapshot && typeof liveSnapshot === 'object');
    if (!snapshotUsed && cfg.chatFallback !== false && recentChatText) {
        liveSnapshot = extractChatFallbackHints(recentChatText);
    }

    const isTagStyle = style === 'tag' || style === 'nai' || style === 'anima';
    const segments = [];

    if (liveSnapshot && typeof liveSnapshot === 'object') {
        const record = extractTargetRecord(liveSnapshot, characterName) || liveSnapshot;

        if (cfg.emotion !== false) {
            const rawEmotion = pickText(record, ['emotion', 'mood', 'attitude', 'expression'])
                || pickText(liveSnapshot, ['emotion', 'mood']);
            const text = mapEmotionPhrase(rawEmotion, isTagStyle);
            if (text) segments.push({ key: 'emotion', kind: 'dynamic', label: '表情情绪', text });
        }
        if (cfg.environment !== false) {
            const weather = pickText(liveSnapshot, ['weather']) || pickText(record, ['weather']);
            const timeOfDay = pickText(liveSnapshot, ['timeOfDay', 'time', 'period']) || pickText(record, ['timeOfDay']);
            const text = mapEnvironmentPhrase(weather, timeOfDay, isTagStyle);
            if (text) segments.push({ key: 'environment', kind: 'dynamic', label: '天气时段', text });
        }
        if (cfg.damage !== false) {
            const rawDamage = pickText(record, ['damage', 'clothesState', 'clothingState', 'status'])
                || pickText(liveSnapshot, ['damage', 'status']);
            const text = mapDamagePhrase(rawDamage, isTagStyle);
            if (text) segments.push({ key: 'damage', kind: 'dynamic', label: '战损湿身', text });
        }
        if (cfg.physiology !== false) {
            const text = mapPhysiologyPhrase(record, liveSnapshot, isTagStyle);
            if (text) segments.push({ key: 'physiology', kind: 'dynamic', label: '生理发情', text });
        }
        if (cfg.pregnancy !== false) {
            const text = mapPregnancyPhrase(record, liveSnapshot, isTagStyle);
            if (text) segments.push({ key: 'pregnancy', kind: 'dynamic', label: '孕期体型', text });
        }
    }

    // Optional phone remote-toy contrast modifier: strictly gated by BOTH enabled AND phoneRemoteToy
    if (cfg.phoneRemoteToy === true) {
        const liveRemote = remoteToyState !== undefined ? remoteToyState : readPhoneRemoteToyState();
        const toyText = mapPhoneRemoteToyPhrase(liveRemote, characterName, isTagStyle);
        if (toyText) {
            segments.push({ key: 'phoneRemoteToy', kind: 'remote-toy', label: '中控台反差', text: toyText });
        }
    }

    const modifiersText = segments.map((s) => s.text).filter(Boolean).join(', ');
    return {
        enabled: true,
        active: Boolean(modifiersText),
        modifiersText,
        segments,
        snapshotUsed,
    };
}
