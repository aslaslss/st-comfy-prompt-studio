/**
 * Character presets, wardrobe closet, outfit detail dialog, pure outfit
 * generation, quick workbench, cover/profile management & image lightbox
 * mixed onto PromptStudioApp.prototype.
 */
import { dedupeSameCardCharacters, runWithCharacterWriteLock } from '../dbAssetSync.js';
import {
    getTranslationSettings,
    getDbSyncSettings,
    getEngineRules,
    setUiState,
    normalizeSeedMode,
    normalizeFixedSeed,
} from '../profileManager.js';
import {
    getCharacters,
    saveCharacter,
    saveCharacters,
    deleteCharacter,
    getOutfits,
    saveOutfit,
    deleteOutfit,
    getHistoryPage,
    getHistory,
    deleteHistory,
    addHistory,
    getOutfitCombos,
    saveOutfitCombo,
    deleteOutfitCombo,
    clearOutfitCombos,
    getPosePresets,
    savePosePreset,
    deletePosePreset,
    clearPosePresets,
    getScenePresets,
    saveScenePreset,
    deleteScenePreset,
    clearScenePresets,
    getFullCombos,
    saveFullCombo,
    deleteFullCombo,
    clearFullCombos,
    normalizePresetAliases,
} from '../db.js';
import {
    parsePrompt,
} from '../promptParser.js';
import {
    getActiveStCardInfo,
    requestAiCompletion,
} from '../stIntegration.js';
import { getCurrentChatKey } from '../chatScope.js';
import { deleteImageFromSillyTavernDisk } from '../diskStorage.js';
import {
    bindUnifiedImageGestures,
} from '../imageActions.js';
import {
    enforceBilingualAliases,
} from '../atKeywordEngine.js';
import {
    POSE_CATEGORY_DEFS,
    SCENE_CATEGORY_DEFS,
    inferPoseCategory,
    inferPoseActorScope,
    inferPoseParticipantScope,
    inferSceneCategory,
} from '../extractPrompts.js';

/**
 * Pure helper: formats a preset/character/outfit record into a concise `@主别名`
 * token (respecting `lang: 'zh' | 'en'`), falling back to `fallbackText` when
 * the record has no expandable English/prompt content.
 */
export function presetAtToken(record, { lang = 'zh', fallbackText = '' } = {}) {
    if (!record || typeof record !== 'object') return String(fallbackText || '').trim();
    const expandable = String(
        record.appearance
        || record.prompt
        || record.scene
        || [record.outfitSlot?.text, record.poseSlot?.text, record.sceneSlot?.text].filter(Boolean).join(', ')
        || '',
    ).trim();
    if (!expandable) return String(fallbackText || '').trim();
    const rawName = String(record.name || '').trim();
    const placeholders = new Set(['未命名角色', '未命名服装', '未命名表情动作', '未命名场景', '未命名服装搭配', '未命名完整搭配']);
    const rawAliases = Array.isArray(record.aliases)
        ? record.aliases.filter((a) => !rawName || placeholders.has(rawName) || !placeholders.has(String(a || '').trim().replace(/^@+/, '')))
        : record.aliases;
    const aliases = enforceBilingualAliases(rawAliases, rawName);
    if (!aliases.length) return String(fallbackText || expandable).trim();
    const isCjk = (s) => /[\u3400-\u9fff]/.test(String(s || ''));
    const chosen = lang === 'en'
        ? (aliases.find((a) => !isCjk(a)) || aliases[0])
        : (aliases.find((a) => isCjk(a)) || aliases[0]);
    return chosen ? `@${chosen}` : String(fallbackText || expandable).trim();
}

/**
 * Stable Blob URL cache: the same Blob instance is only turned into an object
 * URL once, so re-rendering cards never revokes/re-decodes images and causes
 * flicker. All created URLs are tracked for cleanup on app destroy().
 */
let BLOB_URL_CACHE = new WeakMap();
const STABLE_BLOB_URLS = new Set();

function getStableBlobUrl(blob) {
    if (!blob) return '';
    const cached = BLOB_URL_CACHE.get(blob);
    if (cached) return cached;
    try {
        const url = URL.createObjectURL(blob);
        BLOB_URL_CACHE.set(blob, url);
        STABLE_BLOB_URLS.add(url);
        return url;
    } catch {
        return '';
    }
}

function releaseStableBlobUrls() {
    for (const url of STABLE_BLOB_URLS) {
        try {
            URL.revokeObjectURL(url);
        } catch {
            // ignore
        }
    }
    STABLE_BLOB_URLS.clear();
    BLOB_URL_CACHE = new WeakMap();
}
import {
    OUTFIT_PARTS,
    OUTFIT_PART_IDS,
    CHARACTER_GENDERS,
    CHARACTER_STYLES,
    CHARACTER_SOURCE_TYPES,
    CHARACTER_RACE_CATEGORIES,
    CHARACTER_NONHUMAN_RACE_IDS,
    CHARACTER_WORLD_THEMES,
    normalizeCharacterWorldTheme,
    inferCharacterWorldTheme,
    OUTFIT_COMBO_CATEGORIES,
    OUTFIT_COMBO_NSFW_IDS,
    inferOutfitComboCategory,
    normalizeOutfitComboCategory,
    OUTFIT_STYLE_THEMES,
    OUTFIT_STYLE_THEME_IDS,
    normalizeOutfitStyleTheme,
    inferOutfitStyleTheme,
    FULL_COMBO_CATEGORIES,
    PARTICIPANT_SCOPES,
    inferFullComboCategory,
    inferFullComboParticipantScope,
    characterRaceLabel,
    normalizeCharacterRace,
    inferCharacterRace,
    isNonhumanRace,
    outfitPartLabel,
    normalizeOutfitPart,
    classifyOutfitPart,
    genderLabel,
    normalizeGender,
    styleLabel,
    normalizeCharacterStyle,
    normalizeOutfitStyle,
    normalizeCharacterSourceType,
    normalizeCharacter,
    composeCharacterVisualPrompt,
    normalizeOutfit,
    normalizeAliases,
    normalizeBoundLora,
    buildOutfitOnlyPrompt,
    normalizeMossAppearanceText,
    normalizeMossOutfitText,
    composeWardrobeWritePrompt,
    composePureOutfitPrompt,
    outfitPromptText,
    stripOutfitWearingText,
    joinPromptFragments,
    composeWardrobePrompt,
    recommendedOutfitsFor,
    filterCharacters,
    filterOutfits,
    characterBoundCardKey,
    countUnboundCharacters,
    buildOutfitSourceBadge,
    combineOutfitsToSet,
    collectLibraryOutfitBuckets,
    makeWardrobeId,
} from '../wardrobe.js';
import {
    buildStyleConversionSystemPrompt,
    buildStyleConversionUserPrompt,
    parseStyleConversionResponse,
} from '../extractPrompts.js';
import {
    toast,
    confirmDialog,
    promptDialog,
    pickFile,
    copyText,
    formatDateTime,
    createImageThumbnail,
} from '../uiKit.js';
import {
    truncateText,
    appearanceHasClothing,
    detectAppearanceClothingHits,
    stripClothingPhrasesFromAppearance,
    sourceTypeLabel,
    htmlValue,
    checkbox,
    selectedValue,
} from './helpers.js';

export const wardrobeMethods = {
    refreshActiveStCard({ silent = true } = {}) {
        return this.handleStCardChanged(null, { silent });
    },

    /**
     * Updates the active SillyTavern card and reacts to card / chat switches:
     *  - in "current card" scope the gallery refreshes to the new card's cast
     *  - a detail page belonging to the previous card returns to the gallery
     */
    handleStCardChanged(nextInfo = null, { silent = false } = {}) {
        const prev = this.activeStCard || { cardKey: '' };
        const info = nextInfo || getActiveStCardInfo();
        this.activeStCard = info;
        const changed = String(prev.cardKey || '') !== String(info.cardKey || '');
        const nowChatKey = getCurrentChatKey(info.cardKey || undefined);
        const prevChatKey = this._lastUiChatKey !== undefined ? this._lastUiChatKey : getCurrentChatKey(prev.cardKey || undefined);
        const chatChanged = prevChatKey !== nowChatKey && Boolean(nowChatKey || prevChatKey);
        this._lastUiChatKey = nowChatKey;
        if (chatChanged) {
            this._wardrobeDirty = true;
            if (this._dbSyncDebounceTimer) { clearTimeout(this._dbSyncDebounceTimer); this._dbSyncDebounceTimer = null; }
            this._dbSyncLastScopeKey = '';
            this.handleDbChatContextChange?.(prevChatKey || undefined);
            const ui0 = this.uiState();
            const active0 = this.activeCharacter(ui0.activeCharacterId);
            if (active0 && active0.sourceType === 'shujuku' && String(active0.sourceChatKey || '') !== nowChatKey) {
                const firstInChat = (this.characters || []).find((c) => c.sourceType !== 'shujuku' || String(c.sourceChatKey || '') === nowChatKey);
                setUiState({ activeCharacterId: firstInChat ? firstInChat.id : '' });
            }
            this.refreshHistoryCache?.().catch(() => {});
            this.historyModal?._cpsRefreshHistory?.();
            if (this.root && !this.root.hidden && this.uiState().activeTab === 'wardrobe') this.renderWardrobe();
        }
        if (changed) {
            this._wardrobeDirty = true;
            const nextWsKey = String(info.cardKey || info.cardName || '');
            if (nextWsKey && this._lastWorldWorkspaceCardKey !== nextWsKey) {
                this._lastWorldWorkspaceCardKey = nextWsKey;
                this.applyWorldWorkspaceForCard?.(info.cardKey, info.cardName);
            }
            this.renderRpFloatWindow?.();
            if (getDbSyncSettings().enabled) {
                this.scheduleDbAssetSync?.(500);
            }
            const session = this.extractSession;
            if (session && !session.running && !session.preview) {
                session.wiEntries = [];
                session.wiSelectedWorld = '';
                session.tables = [];
                session.shujukuInfo = '';
            }
            const ui = this.uiState();
            const active = this.activeCharacter(ui.activeCharacterId);
            if (active && characterBoundCardKey(active) !== info.cardKey) {
                setUiState({ activeCharacterId: '' });
                this.mixOutfitIds.clear();
                this.mixPreviewCollapsed = false;
                this.mixPreviewForcedOpen = false;
            }
        }
        if (!silent && changed && this.root && !this.root.hidden && this.uiState().activeTab === 'wardrobe') {
            this.renderWardrobe();
        }
        return changed;
    },

    characterScopeState() {
        const ui = this.uiState();
        const info = this.activeStCard || getActiveStCardInfo();
        const currentKey = String(info.cardKey || '');
        const requested = ui.characterCardScope === 'all' ? 'all' : 'current';
        const scope = requested === 'current' && currentKey ? 'current' : 'all';
        const currentChatKey = getCurrentChatKey(currentKey || undefined) || '';
        const currentCount = currentKey
            ? this.characters.filter((character) => {
                if (characterBoundCardKey(character) !== currentKey) return false;
                if (currentChatKey && character.sourceType === 'shujuku' && character.sourceChatKey !== currentChatKey) return false;
                return true;
            }).length
            : 0;
        return {
            info,
            currentKey,
            requested,
            scope,
            currentCount,
            allCount: this.characters.length,
            unboundCount: countUnboundCharacters(this.characters),
        };
    },

    activeCharacter(id = '') {
        return (this.characters || []).find((character) => character.id === id) || null;
    },

    async bindAllUnboundCharactersFlow() {
        const info = this.activeStCard || getActiveStCardInfo();
        if (!info.cardKey) {
            toast('当前没有打开的酒馆角色卡，无法归入。', 'info');
            return;
        }
        const unbound = this.characters.filter((character) => character?.sourceType !== 'tag' && !characterBoundCardKey(character));
        if (!unbound.length) {
            toast('没有未绑定的旧角色。', 'info');
            return;
        }
        const updated = unbound.map((character) => normalizeCharacter({
            ...character,
            boundCardKey: info.cardKey,
            boundCardName: info.cardName,
            updatedAt: new Date().toISOString(),
        }));
        await saveCharacters(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已将 ${updated.length} 个未绑定旧角色归入当前卡「${info.cardName}」。`, 'success');
    },

    async reloadWardrobeData() {
        let [characters, outfits, history] = await Promise.all([getCharacters(), getOutfits(), getHistoryPage({ limit: 2000, offset: 0 }).catch(() => [])]);
        if (!this.dbSyncBusy && !this._charWriteLockActive && dedupeSameCardCharacters(characters).toDeleteIds.length > 0) {
            characters = await runWithCharacterWriteLock(this, async () => {
                const latest = await getCharacters();
                const deduped = dedupeSameCardCharacters(latest);
                if (deduped.toDeleteIds.length > 0) {
                    for (const master of deduped.toSave) {
                        await saveCharacter(master);
                    }
                    for (const dupId of deduped.toDeleteIds) {
                        await deleteCharacter(dupId);
                    }
                }
                return deduped.characters;
            }).catch(() => characters);
        }
        this.characters = characters;
        this.outfits = outfits;
        this.historyRecords = history;
        this._wardrobeDirty = true;
        for (const id of [...this.mixOutfitIds]) {
            if (!outfits.some((outfit) => outfit.id === id)) this.mixOutfitIds.delete(id);
        }
        if (this.selectedCharacterIds instanceof Set) {
            for (const id of [...this.selectedCharacterIds]) {
                if (!characters.some((character) => character.id === id)) this.selectedCharacterIds.delete(id);
            }
        }
        const activeId = this.uiState().activeCharacterId;
        if (activeId && !characters.some((character) => character.id === activeId)) {
            setUiState({ activeCharacterId: '' });
        }
        this.libraryOutfitSlot = this.libraryOutfitSlot.filter((item) => this.tags.some((tag) => tag.id === item.id));
        this.invalidateAtIndex?.();
        if (!this.pendingExtractPreviewSnapshot && typeof this.restorePendingExtractPreview === 'function') {
            this.restorePendingExtractPreview().catch(() => {});
        }
    },

    writeWardrobePrompt(text, mode = 'append', label = '') {
        const clean = String(text || '').trim();
        if (!clean) {
            toast('没有可写入的提示词内容。', 'info');
            return 0;
        }
        const suffix = label ? ` ${label}` : '';
        if (mode === 'replace') {
            this.setEditorText(clean);
            const count = this.editorTags.length;
            toast(`已替换编辑区为${suffix || '新内容'}（${count} 项）。`, 'success');
            return count;
        }
        const added = this.addTagsToEditor([clean]);
        if (added) toast(`已追加 ${added} 项${suffix}到编辑区。`, 'success');
        else toast('这些内容已经在编辑区里了。', 'info');
        return added;
    },

    isMossComposition(character, outfits = []) {
        if (character) return normalizeCharacterStyle(character.style, 'tag') === 'moss';
        const list = (outfits || []).filter(Boolean);
        return list.length > 0 && list.every((outfit) => normalizeOutfitStyle(outfit.style, 'moss') === 'moss');
    },

    writeMossWardrobePrompt(text, mode = 'append', label = '') {
        const clean = String(text || '').trim();
        if (!clean) {
            toast('没有可写入的提示词内容。', 'info');
            return 0;
        }
        const suffix = label ? ` ${label}` : '';
        if (mode === 'replace') {
            this.setEditorText(clean);
            const count = this.editorTags.length;
            toast(`已替换编辑区为${suffix || '新内容'}（${count} 项）。`, 'success');
            return count;
        }
        const existing = String(this.editorText || '').trim();
        if (existing && clean === existing) {
            toast('这些内容已经在编辑区里了。', 'info');
            return 0;
        }
        const beforeCount = parsePrompt(existing).length;
        this.setEditorText(clean);
        const added = Math.max(1, parsePrompt(clean).length - beforeCount);
        toast(`已追加 ${added} 项${suffix}到编辑区。`, 'success');
        return added;
    },

    writeMossPlainPrompt(segment, mode = 'append', label = '') {
        const clean = normalizeMossAppearanceText(segment);
        if (!clean) {
            toast('没有可写入的提示词内容。', 'info');
            return 0;
        }
        if (mode === 'replace') return this.writeMossWardrobePrompt(clean, 'replace', label);
        const existing = String(this.editorText || '').trim();
        if (!existing) return this.writeMossWardrobePrompt(clean, 'append', label);
        if (existing.toLowerCase().includes(clean.toLowerCase())) {
            toast('这些内容已经在编辑区里了。', 'info');
            return 0;
        }
        return this.writeMossWardrobePrompt(`${existing.replace(/[\s.,;，。；、]+$/g, '')}, ${clean}`, 'append', label);
    },

    selectedMixOutfits() {
        const result = [];
        for (const id of this.mixOutfitIds) {
            const outfit = this.outfits.find((item) => item.id === id);
            if (outfit) result.push(outfit);
        }
        return result;
    },

    useWardrobeAtWrite() {
        return getEngineRules().wardrobeWriteUseAt !== false;
    },

    presetAtToken(record, fallbackText = '') {
        if (!this.useWardrobeAtWrite()) return String(fallbackText || '').trim();
        const lang = getEngineRules().atInsertLang === 'en' ? 'en' : 'zh';
        return presetAtToken(record, { lang, fallbackText });
    },

    writeCharacterAppearance(id, mode = 'append') {
        const character = this.activeCharacter(id);
        if (!character) {
            toast('请先选择一个角色。', 'error');
            return;
        }
        if (!String(character.appearance || '').trim()) {
            toast('这个角色还没有外貌描述，先编辑补充。', 'info');
            return;
        }
        if (this.useWardrobeAtWrite()) {
            this.characterWriteToSlotFlow([character.id], mode);
            return;
        }
        this.addPendingClassifyCharacter(character.id);
        const trigger = character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora.triggerWords).filter(Boolean).join(', ')
            : '';
        const moss = normalizeCharacterStyle(character.style, 'tag') === 'moss';
        const combinedVisual = composeCharacterVisualPrompt(character);
        const appearance = moss ? normalizeMossAppearanceText(combinedVisual) : combinedVisual;
        const text = [appearance, trigger].filter(Boolean).join(', ');
        if (moss) this.writeMossPlainPrompt(text, mode, `「${character.name}」外貌`);
        else this.writeWardrobePrompt(text, mode, `「${character.name}」外貌`);
    },

    writeCharacterRecommended(id, mode = 'append') {
        const character = this.activeCharacter(id);
        if (!character) return;
        const recommended = recommendedOutfitsFor(character, this.outfits);
        if (!String(character.appearance || '').trim() && !recommended.length) {
            toast('这个角色还没有外貌或推荐服装。', 'info');
            return;
        }
        if (this.useWardrobeAtWrite()) {
            if (this.directorSlots?.characterLocked && String(character.appearance || '').trim()) {
                toast('角色槽已锁定，请先解锁后再写入。', 'warning');
                return;
            }
            const curChar = String(this.directorSlots.character || '').trim();
            const curOutfit = String(this.directorSlots.outfit || '').trim();
            const hasChar = Boolean(String(character.appearance || '').trim() && !this.directorSlots?.characterLocked);
            const hasOutfit = Boolean(recommended.length && !this.directorSlots?.outfitLocked);
            const charTok = hasChar ? this.presetAtToken(character, this.characterAppearanceWithTrigger(character)) : '';
            const nextChar = hasChar ? ((mode === 'replace' || !curChar) ? charTok : joinPromptFragments([curChar, charTok])) : curChar;
            const outfitToks = hasOutfit ? recommended.map((o) => this.presetAtToken(o, outfitPromptText(o))).filter(Boolean) : [];
            const outfitStr = joinPromptFragments(outfitToks);
            const nextOutfit = hasOutfit ? ((mode === 'replace' || !curOutfit) ? outfitStr : joinPromptFragments([curOutfit, outfitStr])) : curOutfit;
            if (mode === 'append' && nextChar === curChar && nextOutfit === curOutfit) {
                toast(`「${character.name}」+ 推荐服装已经在编辑区里了。`, 'info');
                return;
            }
            this.pushDirectorUndoSnapshot?.();
            if (hasChar) {
                this.directorSlots.character = nextChar;
                this.directorSlots.characterNames = mode === 'replace'
                    ? [character.name]
                    : Array.from(new Set([...(this.directorSlots.characterNames || []), character.name]));
                this.directorSlots.primaryCharacterId = character.id;
                this.directorSlots.actors = [];
                this.directorSlots.activeActorIndex = 0;
            }
            if (hasOutfit) {
                this.writeOutfitTextToDirectorSlot(outfitStr, recommended.map((o) => o.name), mode);
            }
            this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
            this.syncAutoClassifyFromPrompt?.();
            this.renderAtHitBar?.();
            this.renderDirectorClassifyBar?.();
            this.renderQuickClassify?.();
            this.renderQuickWorkbench?.();
            this.renderEditor?.();
            toast(`${mode === 'replace' ? '已替换' : '已追加'}「${character.name}」+ 推荐服装（@简写）。`, 'success');
            return;
        }
        this.addPendingClassifyCharacter(character.id);
        const trigger = character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora.triggerWords).filter(Boolean).join(', ')
            : '';
        const moss = this.isMossComposition(character, recommended);
        const base = moss
            ? composeWardrobeWritePrompt({
                character,
                outfits: recommended,
                includeAppearance: true,
                moss: true,
                existingText: mode === 'append' ? this.editorText : '',
                mode,
            })
            : composeWardrobePrompt({ character, outfits: recommended, includeAppearance: true });
        const text = trigger && base && !base.toLowerCase().includes(trigger.toLowerCase()) ? [base, trigger].join(', ') : base;
        const label = `「${character.name}」+ 推荐服装`;
        if (moss) this.writeMossWardrobePrompt(text, mode, label);
        else this.writeWardrobePrompt(text, mode, label);
    },

    writeOutfitTextToDirectorSlot(text, names = [], mode = 'append') {
        const cleanText = String(text || '').trim();
        if (!cleanText || !this.directorSlots) return { multiActor: false, actorName: '' };
        const nameList = Array.isArray(names) ? names.filter(Boolean) : (names ? [names] : []);
        const s = this.directorSlots;
        if (Array.isArray(s.actors) && s.actors.length >= 2) {
            const idx = Math.max(0, Math.min(s.actors.length - 1, Number(s.activeActorIndex) || 0));
            const actor = s.actors[idx];
            const curActorOutfit = String(actor.outfit || '').trim();
            actor.outfit = (mode === 'replace' || !curActorOutfit)
                ? cleanText
                : joinPromptFragments([curActorOutfit, cleanText]);
            s.outfit = actor.outfit;
            s.outfitNames = mode === 'replace'
                ? Array.from(new Set(nameList))
                : Array.from(new Set([...(s.outfitNames || []), ...nameList]));
            return { multiActor: true, actorName: actor.name || `角色${idx + 1}` };
        }
        const cur = String(s.outfit || '').trim();
        s.outfit = (mode === 'replace' || !cur) ? cleanText : joinPromptFragments([cur, cleanText]);
        s.outfitNames = mode === 'replace'
            ? Array.from(new Set(nameList))
            : Array.from(new Set([...(s.outfitNames || []), ...nameList]));
        return { multiActor: false, actorName: '' };
    },

    writeOutfitFlow(id, mode = 'append') {
        const outfit = this.outfits.find((item) => item.id === id);
        if (!outfit) return;
        if (this.useWardrobeAtWrite()) {
            if (this.directorSlots?.outfitLocked) {
                toast('服装槽已锁定，请先解锁再写入服装。', 'warning');
                return;
            }
            this.pushDirectorUndoSnapshot?.();
            const token = this.presetAtToken(outfit, outfitPromptText(outfit));
            const target = this.writeOutfitTextToDirectorSlot(token, [outfit.name], mode);
            this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
            const actorHint = target.multiActor ? `（分身：${target.actorName}）` : '';
            toast(`${mode === 'replace' ? '已替换服装槽' : '已追加到服装槽'}${actorHint}：${token}`, 'success');
            return;
        }
        const moss = normalizeOutfitStyle(outfit.style, 'moss') === 'moss';
        const label = `服装「${outfit.name}」`;
        if (moss) {
            const text = composeWardrobeWritePrompt({
                character: null,
                outfits: [outfit],
                includeAppearance: false,
                moss: true,
                existingText: mode === 'append' ? this.editorText : '',
                mode,
            });
            this.writeMossWardrobePrompt(text, mode, label);
            return;
        }
        this.writeWardrobePrompt(outfitPromptText(outfit), mode, label);
    },

    writeMixedOutfitsFlow(mode = 'append', withCharacter = false) {
        const outfits = this.selectedMixOutfits();
        if (!outfits.length) {
            toast('先在衣柜里点选至少一件服装。', 'info');
            return;
        }
        const character = withCharacter ? this.activeCharacter(this.uiState().activeCharacterId) : null;
        if (this.useWardrobeAtWrite()) {
            if (this.directorSlots?.outfitLocked) {
                toast('服装槽已锁定，请先解锁再写入混搭服装。', 'warning');
                return;
            }
            if (character && this.directorSlots?.characterLocked) {
                toast('角色槽已锁定，请先解锁后再写入角色。', 'warning');
                return;
            }
            this.pushDirectorUndoSnapshot?.();
            if (character && String(character.appearance || '').trim()) {
                const charTok = this.presetAtToken(character, this.characterAppearanceWithTrigger(character));
                const curChar = String(this.directorSlots.character || '').trim();
                this.directorSlots.character = (mode === 'replace' || !curChar) ? charTok : joinPromptFragments([curChar, charTok]);
                this.directorSlots.characterNames = mode === 'replace'
                    ? [character.name]
                    : Array.from(new Set([...(this.directorSlots.characterNames || []), character.name]));
                this.directorSlots.actors = [];
                this.directorSlots.activeActorIndex = 0;
            }
            const tokens = outfits.map((o) => this.presetAtToken(o, outfitPromptText(o))).filter(Boolean);
            const outfitStr = joinPromptFragments(tokens);
            const target = this.writeOutfitTextToDirectorSlot(outfitStr, outfits.map((o) => o.name), mode);
            this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
            this.syncAutoClassifyFromPrompt?.();
            this.renderAtHitBar?.();
            this.renderDirectorClassifyBar?.();
            this.renderQuickClassify?.();
            this.renderQuickWorkbench?.();
            this.renderEditor?.();
            const label = character ? `「${character.name}」+ ${outfits.length} 件混搭服装` : `${outfits.length} 件混搭服装`;
            const actorHint = target.multiActor ? ` · 分身：${target.actorName}` : '';
            toast(`${mode === 'replace' ? '已替换' : '已写入'}${label}（@简写${actorHint}）。`, 'success');
            return;
        }
        if (character) this.addPendingClassifyCharacter(character.id);
        const trigger = character && character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora.triggerWords).filter(Boolean).join(', ')
            : '';
        const moss = this.isMossComposition(character, outfits);
        const base = moss
            ? composeWardrobeWritePrompt({
                character,
                outfits,
                includeAppearance: Boolean(character),
                moss: true,
                existingText: mode === 'append' ? this.editorText : '',
                mode,
            })
            : composeWardrobePrompt({ character, outfits, includeAppearance: Boolean(character) });
        const text = trigger && base && !base.toLowerCase().includes(trigger.toLowerCase()) ? [base, trigger].join(', ') : base;
        const label = character
            ? `「${character.name}」+ ${outfits.length} 件混搭服装`
            : `${outfits.length} 件混搭服装`;
        if (moss) this.writeMossWardrobePrompt(text, mode, label);
        else this.writeWardrobePrompt(text, mode, label);
    },

    /* ---------------------- wardrobe prompt previews ---------------------- */

    toggleOutfitPromptPreview(id) {
        if (!id) return;
        if (this.expandedOutfitPromptIds.has(id)) this.expandedOutfitPromptIds.delete(id);
        else this.expandedOutfitPromptIds.add(id);
        this.renderOutfitClosetList();
    },

    async copyOutfitPromptText(id) {
        const outfit = this.outfits.find((item) => item.id === id);
        if (!outfit) return;
        const ok = await copyText(outfitPromptText(outfit));
        toast(ok ? `已复制服装「${outfit.name}」的完整提示词。` : '复制失败，请手动选择文本复制。', ok ? 'success' : 'warning');
    },

    mixPreviewHtml({ character = null } = {}) {
        const selected = this.selectedMixOutfits();
        const hasSelection = selected.length > 0;
        const open = hasSelection ? !this.mixPreviewCollapsed : Boolean(this.mixPreviewForcedOpen);
        const moss = this.isMossComposition(character, selected);
        const pureText = composePureOutfitPrompt(selected, { moss });
        const finalText = composeWardrobeWritePrompt({
            character,
            outfits: selected,
            includeAppearance: Boolean(character),
            moss,
            mode: 'replace',
        });
        const scope = character ? 'final' : 'pure';
        const styleTag = moss ? 'MOSS 自然语言拼接' : 'Tag 逗号拼接';
        return `<div class="cps-prompt-preview ${open ? 'is-open' : 'is-collapsed'} ${hasSelection ? '' : 'is-empty-selection'}" id="cps-mix-preview">
            <div class="cps-prompt-preview-head">
                <button type="button" class="cps-prompt-preview-toggle" data-action="wardrobe-preview-toggle" aria-expanded="${open ? 'true' : 'false'}">
                    <i class="fa-solid fa-chevron-${open ? 'down' : 'right'}"></i><b>提示词预览</b>
                    <span class="cps-meta">已选 ${selected.length} 件${hasSelection ? ` · ${styleTag}` : ''}</span>
                </button>
                <span class="cps-prompt-preview-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="wardrobe-preview-copy" data-preview-scope="${scope}" ${hasSelection ? '' : 'disabled'}><i class="fa-solid fa-copy"></i>一键复制</button>
                </span>
            </div>
            ${open ? `<div class="cps-prompt-preview-body">
                ${hasSelection ? `
                <div class="cps-prompt-preview-row">
                    <span class="cps-prompt-preview-label">纯服装拼接</span>
                    <code class="cps-prompt-preview-code" id="cps-mix-preview-pure">${htmlValue(pureText)}</code>
                </div>
                ${character ? `<div class="cps-prompt-preview-row">
                    <span class="cps-prompt-preview-label">外貌 + 服装最终写入</span>
                    <code class="cps-prompt-preview-code" id="cps-mix-preview-final">${htmlValue(finalText)}</code>
                </div>` : ''}
                <span class="cps-meta cps-prompt-preview-note">${character
        ? '点「外貌 + 混搭写入」时写进编辑区的就是上面的最终写入结果；wearing 仅在写入时动态拼接，不会修改衣柜原始描述。'
        : '点「合成写入编辑区」时若编辑区已有内容，会自动用 ", wearing " 衔接；wearing 不会写回衣柜原始描述。'}</span>`
        : '<span class="cps-meta cps-prompt-preview-empty">在下方勾选 1 件或多件服装后，这里会实时显示拼接后的英文提示词。</span>'}
            </div>` : ''}
        </div>`;
    },

    async copyMixPreview(scope = 'final') {
        const character = scope === 'final' ? this.activeCharacter(this.uiState().activeCharacterId) : null;
        const selected = this.selectedMixOutfits();
        if (!selected.length) {
            toast('先在衣柜里点选至少一件服装。', 'info');
            return;
        }
        const moss = this.isMossComposition(character, selected);
        const text = composeWardrobeWritePrompt({
            character,
            outfits: selected,
            includeAppearance: Boolean(character),
            moss,
            mode: 'replace',
        });
        const ok = await copyText(text);
        toast(ok ? '已复制提示词预览。' : '复制失败，请手动选择文本复制。', ok ? 'success' : 'warning');
    },

    async saveMixedAsSetFlow() {
        const outfits = this.selectedMixOutfits();
        if (!outfits.length) {
            toast('先在衣柜里点选至少一件服装。', 'info');
            return;
        }
        const defaultName = `混搭套装 ${this.outfits.filter((outfit) => outfit.category === 'set').length + 1}`;
        const name = await promptDialog({
            title: '另存为新套装',
            label: '套装名称',
            value: defaultName,
            confirmText: '保存为套装',
        });
        if (!name) return;
        const record = combineOutfitsToSet(outfits, name, { sourceType: 'manual', sourceName: '衣柜混搭' });
        await saveOutfit(record);
        this.mixOutfitIds.clear();
        this.mixPreviewCollapsed = false;
        this.mixPreviewForcedOpen = false;
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已保存套装「${record.name}」。`, 'success');
    },

    writeLibraryOutfitSlotFlow(mode = 'append') {
        const text = this.libraryOutfitSlot.map((item) => item.en || item.zh).filter(Boolean).join(', ');
        if (!text) {
            toast('穿搭槽还是空的，先点选标签库服饰。', 'info');
            return;
        }
        this.writeWardrobePrompt(text, mode, '标签库服饰');
    },

    openCharacterDialog(id = '') {
        const existing = id ? this.characters.find((character) => character.id === id) : null;
        const activeCard = this.activeStCard || getActiveStCardInfo();
        const draft = existing || normalizeCharacter({
            name: '',
            gender: 'female',
            style: 'tag',
            sourceType: 'manual',
            sourceName: '手动',
            appearance: '',
            summary: '',
            boundCardKey: activeCard.cardKey || '',
            boundCardName: activeCard.cardKey ? activeCard.cardName || '' : '',
        });
        const recommended = new Set(draft.recommendedOutfitIds || []);
        const outfitChecks = this.outfits.length
            ? this.outfits.map((outfit) => `<label class="cps-check cps-char-rec-item"><input type="checkbox" class="cps-char-rec" data-outfit-id="${htmlValue(outfit.id)}" ${recommended.has(outfit.id) ? 'checked' : ''}><span><b>${htmlValue(outfit.name)}</b> · ${htmlValue(outfitPartLabel(outfit.category))}${buildOutfitSourceBadge(outfit, this.characters) ? ` · ${htmlValue(buildOutfitSourceBadge(outfit, this.characters))}` : ''}</span></label>`).join('')
            : '<span class="cps-meta">衣柜里还没有服装预设，可以先保存角色，稍后再到「服装预设」里新建或提取。</span>';
        const modal = this.openAppDialog({
            title: existing ? `编辑角色 · ${existing.name}` : '新建角色预设',
            subtitle: '外貌框只写头面五官/发质/肤质，身材框只写身高体型比例；服装请放到服装预设。',
            body: `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <label class="cps-field"><span>角色名</span><input id="cps-char-name" class="cps-input" type="text" value="${existing ? htmlValue(draft.name) : ''}" placeholder="例如 顾采薇"></label>
                    <label class="cps-field"><span>性别</span><select id="cps-char-gender" class="cps-input cps-select">${CHARACTER_GENDERS.map((item) => `<option value="${item.id}" ${selectedValue(draft.gender, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>族裔分类</span><select id="cps-char-race" class="cps-input cps-select">${CHARACTER_RACE_CATEGORIES.map((item) => `<option value="${item.id}" ${selectedValue(normalizeCharacterRace(draft.raceCategory, inferCharacterRace(draft)), item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>默认风格</span><select id="cps-char-style" class="cps-input cps-select">${CHARACTER_STYLES.map((item) => `<option value="${item.id}" ${selectedValue(draft.style, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>所属角色卡</span><select id="cps-char-bound-card" class="cps-input cps-select">${this.characterBoundCardOptionsHtml(existing || draft)}</select></label>
                    <label class="cps-field"><span>来源类型</span><select id="cps-char-source-type" class="cps-input cps-select">${CHARACTER_SOURCE_TYPES.map((item) => `<option value="${item.id}" ${selectedValue(draft.sourceType, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>来源名称（可选）</span><input id="cps-char-source-name" class="cps-input" type="text" value="${htmlValue(draft.sourceName)}" placeholder="例如 世界书：雨夜学园 / 手动"></label>
                    <label class="cps-field cps-field-wide"><span>@触发别名（逗号分隔，支持英文带空格名）</span><input id="cps-char-aliases" class="cps-input" type="text" value="${existing ? htmlValue((draft.aliases || []).join(', ')) : ''}" placeholder="例如 采薇, Gu Caiwei, 大小姐"></label>
                    <label class="cps-field cps-field-wide"><span>一句话介绍</span><input id="cps-char-summary" class="cps-input" type="text" value="${htmlValue(draft.summary)}" placeholder="例如 雨夜车站里遇见的长发少女"></label>
                    <label class="cps-field cps-field-wide"><span>外貌提示词（头面/五官/发质）${draft.pendingZhAppearance && !draft.appearance ? ' <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" id="cps-char-gen-from-zh" style="margin-left:8px;">✨ 从数据库中文外貌生成</button>' : ''}</span><textarea id="cps-char-appearance" class="cps-input" rows="4" placeholder="例如：鹅蛋脸，杏眼双眼皮，鼻梁挺直，银白色长直发齐刘海，冷白皮，左眼下一颗泪痣（不含身材与服装）。">${htmlValue(draft.appearance)}</textarea>${draft.pendingZhAppearance && !draft.appearance ? `<span class="cps-meta">数据库中文外貌待转译：${htmlValue(draft.pendingZhAppearance.slice(0, 120))}</span>` : ''}</label>
                    <label class="cps-field cps-field-wide"><span>身材提示词（身高/体型/三围）</span><textarea id="cps-char-body" class="cps-input" rows="3" placeholder="例如：slender hourglass build, narrow shoulders, full bust with slim waist（纯身材比例，不含五官与服装）">${htmlValue(draft.body || '')}</textarea>${draft.dbZhBody ? `<span class="cps-meta">中文身材参考：${htmlValue(String(draft.dbZhBody).slice(0, 120))}</span>` : ''}</label>
                    <div class="cps-field cps-field-wide"><span>推荐服装（角色自带）</span><div class="cps-char-rec-list">${outfitChecks}</div></div>
                </div>`,
        });
        const genZhBtn = modal.body.querySelector('#cps-char-gen-from-zh');
        if (genZhBtn) {
            genZhBtn.addEventListener('click', async () => {
                genZhBtn.disabled = true;
                genZhBtn.textContent = '生成中…';
                try {
                    const resDual = await this.translatePendingCharacterAppearance?.(existing?.id || draft.name, { returnDetails: true });
                    const eng = typeof resDual === 'string' ? resDual : resDual?.appearance;
                    const bdy = typeof resDual === 'object' ? (resDual?.body || '') : '';
                    const ta = modal.body.querySelector('#cps-char-appearance');
                    if (ta && eng) ta.value = eng;
                    const taB = modal.body.querySelector('#cps-char-body');
                    if (taB && bdy) taB.value = bdy;
                    toast('已从数据库中文外貌生成英文提示词，确认后点击保存即可。', 'success');
                } catch (err) {
                    toast(err?.message || String(err), 'error');
                } finally {
                    genZhBtn.disabled = false;
                    genZhBtn.textContent = '✨ 从数据库中文外貌生成';
                }
            });
        }
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存角色';
        save.addEventListener('click', async () => {
            const name = String(modal.body.querySelector('#cps-char-name').value || '').trim();
            let appearance = String(modal.body.querySelector('#cps-char-appearance').value || '').trim();
            if (!name) {
                toast('角色名不能为空。', 'error');
                return;
            }
            if (appearance && appearanceHasClothing(appearance)) {
                const resolved = await this.confirmClothingInAppearanceFlow?.({ charName: name, appearance });
                if (!resolved || resolved.action === 'edit') {
                    modal.body.querySelector('#cps-char-appearance')?.focus();
                    return;
                }
                if (resolved.action === 'strip') {
                    appearance = String(resolved.appearance || '').trim();
                    const ta = modal.body.querySelector('#cps-char-appearance');
                    if (ta) ta.value = appearance;
                }
            }
            const duplicate = this.characters.find((character) => character.id !== existing?.id && character.name.trim().toLowerCase() === name.toLowerCase());
            if (duplicate) {
                toast(`已经存在同名角色「${duplicate.name}」，请改名或直接编辑已有角色。`, 'error');
                return;
            }
            const boundCard = this.resolveBoundCardSelection(
                modal.body.querySelector('#cps-char-bound-card')?.value ?? '__current__',
                existing,
            );
            const record = normalizeCharacter({
                ...(existing || {}),
                id: existing?.id || makeWardrobeId('char'),
                name,
                aliases: normalizeAliases(modal.body.querySelector('#cps-char-aliases')?.value || ''),
                gender: normalizeGender(modal.body.querySelector('#cps-char-gender').value),
                raceCategory: normalizeCharacterRace(modal.body.querySelector('#cps-char-race')?.value || '', inferCharacterRace({ name })),
                style: normalizeCharacterStyle(modal.body.querySelector('#cps-char-style').value),
                sourceType: normalizeCharacterSourceType(modal.body.querySelector('#cps-char-source-type').value),
                sourceName: String(modal.body.querySelector('#cps-char-source-name').value || '').trim(),
                summary: String(modal.body.querySelector('#cps-char-summary').value || '').trim(),
                appearance,
                body: String(modal.body.querySelector('#cps-char-body')?.value || '').trim(),
                pendingZhAppearance: appearance ? '' : (existing?.pendingZhAppearance || ''),
                boundCardKey: boundCard.boundCardKey,
                boundCardName: boundCard.boundCardName,
                recommendedOutfitIds: Array.from(modal.body.querySelectorAll('.cps-char-rec:checked')).map((input) => input.dataset.outfitId),
                createdAt: existing?.createdAt,
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(record);
            if (record.appearance && getDbSyncSettings?.().writeBackToDb) {
                this.writeBackCharacterToDatabase?.(record.name).catch(() => {});
            }
            if (!existing) setUiState({ activeCharacterId: record.id });
            await this.reloadWardrobeData();
            this.renderWardrobe();
            if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
                try {
                    window.dispatchEvent(new CustomEvent('cps:presets-changed', {
                        detail: {
                            kind: 'character',
                            id: record.id,
                            name: record.name,
                            appearance: record.appearance || '',
                            style: record.style || 'moss',
                            action: existing ? 'updated' : 'created',
                        },
                    }));
                } catch {}
            }
            modal.close();
            toast(existing ? '角色已更新。' : `角色「${record.name}」已保存。`, 'success');
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    },

    async deleteCharacterFlow(id) {
        const character = this.activeCharacter(id);
        if (!character) return;
        const confirmed = await confirmDialog({
            title: '删除角色预设',
            message: `会删除角色「${character.name}」。它关联的服装预设不会被删除，仍保留在衣柜里。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deleteCharacter(character.id);
        this.selectedCharacterIds?.delete?.(character.id);
        this.manualClassifyCharacterIds?.delete?.(character.id);
        this.autoClassifyCharacterIds?.delete?.(character.id);
        this.pendingClassifyCharacterIds = (this.pendingClassifyCharacterIds || []).filter((cid) => cid !== character.id);
        if (this.directorSlots) {
            if (this.directorSlots.primaryCharacterId === character.id) this.directorSlots.primaryCharacterId = '';
            if (Array.isArray(this.directorSlots.actors)) {
                this.directorSlots.actors = this.directorSlots.actors.filter((a) => a?.characterId !== character.id);
                this.directorSlots.activeActorIndex = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            }
        }
        if (this.uiState().activeCharacterId === character.id) setUiState({ activeCharacterId: '' });
        this.renderDirectorBlocks?.();
        this.renderDirectorClassifyBar?.();
        this.renderQuickClassify?.();
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast('角色已删除。', 'success');
    },

    openStyleConvertDialog(id) {
        const character = this.activeCharacter(id);
        if (!character) return;
        if (!String(character.appearance || '').trim()) {
            toast('这个角色还没有外貌描述，先编辑补充。', 'info');
            return;
        }
        let targetStyle = normalizeCharacterStyle(character.style, 'moss');
        const modal = this.openAppDialog({
            title: `转换风格 · ${character.name}`,
            subtitle: '调用当前配置的 LLM，在 MOSS / Tag / Anima / NAI 之间改写外貌描述（不增删事实、不混入服装）。',
            body: `
                <div class="cps-style-convert">
                    <div class="cps-ai-route-row">
                        ${this.aiRouteBadgeHtml()}
                        <span class="cps-meta">风格转换会按当前 AI 服务路由发送请求</span>
                    </div>
                    <div class="cps-field"><span>目标风格</span>
                        <div class="cps-style-options cps-style-options-4">
                            ${CHARACTER_STYLES.map((style) => `<label class="cps-style-option ${style.id === targetStyle ? 'is-active' : ''}"><input type="radio" name="cps-style-target" value="${style.id}" ${style.id === targetStyle ? 'checked' : ''}><b>${htmlValue(style.short)}</b><span>${htmlValue(style.description)}</span></label>`).join('')}
                        </div>
                    </div>
                    <label class="cps-field"><span>原文（仅外貌）</span><textarea id="cps-style-source" class="cps-input" rows="3" readonly>${htmlValue(character.appearance)}</textarea></label>
                    <label class="cps-field"><span>转换结果（可微调后保存）</span><textarea id="cps-style-result" class="cps-input" rows="4" placeholder="点击下方「转换风格」后显示结果"></textarea></label>
                </div>`,
        });
        modal.body.addEventListener('change', (event) => {
            if (event.target.matches?.('input[name="cps-style-target"]')) {
                targetStyle = normalizeCharacterStyle(event.target.value, 'moss');
                modal.body.querySelectorAll('.cps-style-option').forEach((label) => {
                    label.classList.toggle('is-active', Boolean(label.querySelector('input')?.checked));
                });
            }
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const convert = document.createElement('button');
        convert.type = 'button';
        convert.className = 'cps-btn cps-btn-ghost';
        convert.innerHTML = '<i class="fa-solid fa-language"></i>转换风格';
        convert.addEventListener('click', async () => {
            convert.disabled = true;
            this.setBusy(true, '转换风格');
            try {
                const raw = await requestAiCompletion({
                    systemPrompt: buildStyleConversionSystemPrompt(targetStyle),
                    userPrompt: buildStyleConversionUserPrompt({ appearance: character.appearance, targetStyle, name: character.name }),
                    temperature: 0.3,
                    maxTokens: 800,
                    taskName: '风格转换',
                    featureKey: 'stylePolishSplit',
                    responseLength: 500,
                    quietName: 'Comfy Prompt Studio Style',
                    hooks: this.aiHooks(),
                });
                const result = parseStyleConversionResponse(raw);
                if (!result) throw new Error('模型返回为空。');
                modal.body.querySelector('#cps-style-result').value = result;
                toast('风格转换完成，可微调后保存到角色。', 'success');
            } catch (error) {
                this.reportError(error, '转换风格失败');
            } finally {
                convert.disabled = false;
                this.setBusy(false, '转换风格');
            }
        });
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = '保存到角色';
        save.addEventListener('click', async () => {
            const result = String(modal.body.querySelector('#cps-style-result').value || '').trim();
            if (!result) {
                toast('请先转换出结果，或手动填写。', 'warning');
                return;
            }
            if (appearanceHasClothing(result)) {
                toast('转换结果里出现了服装词，请先删掉服装描述再保存。', 'error');
                return;
            }
            const updated = normalizeCharacter({
                ...character,
                appearance: result,
                style: targetStyle,
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(updated);
            await this.reloadWardrobeData();
            this.renderWardrobe();
            modal.close();
            toast(`「${character.name}」外貌已转换为 ${styleLabel(targetStyle)}。`, 'success');
        });
        actions.append(cancel, convert, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    },

    async deleteOutfitFlow(id) {
        const outfit = this.outfits.find((item) => item.id === id);
        if (!outfit) return;
        const confirmed = await confirmDialog({
            title: '删除服装预设',
            message: `会从衣柜删除「${outfit.name}」，并把它从角色的推荐服装里移除。`,
            confirmText: '删除',
            danger: true,
        });
        if (!confirmed) return;
        await deleteOutfit(outfit.id);
        this.mixOutfitIds.delete(outfit.id);
        const affected = this.characters.filter((character) => (character.recommendedOutfitIds || []).includes(outfit.id));
        for (const character of affected) {
            const updated = normalizeCharacter({
                ...character,
                recommendedOutfitIds: (character.recommendedOutfitIds || []).filter((item) => item !== outfit.id),
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(updated);
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast('服装已删除。', 'success');
    },

    async removeOutfitsByIds(ids = []) {
        const set = new Set(ids.filter(Boolean));
        if (!set.size) return 0;
        for (const id of set) await deleteOutfit(id);
        for (const id of set) this.mixOutfitIds.delete(id);
        const now = new Date().toISOString();
        const affected = this.characters.filter((character) => (character.recommendedOutfitIds || []).some((id) => set.has(id)));
        for (const character of affected) {
            const updated = normalizeCharacter({
                ...character,
                recommendedOutfitIds: (character.recommendedOutfitIds || []).filter((item) => !set.has(item)),
                updatedAt: now,
            });
            await saveCharacter(updated);
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        return set.size;
    },

    async deleteSelectedOutfitsFlow() {
        const ids = Array.from(this.mixOutfitIds || []).filter((id) => this.outfits.some((outfit) => outfit.id === id));
        if (!ids.length) {
            toast('请先在服装卡片左上角勾选要删除的服装。', 'info');
            return;
        }
        const confirmed = await confirmDialog({
            title: `删除选中的 ${ids.length} 件服装`,
            message: `将从衣柜删除选中的 ${ids.length} 件服装，并把它们从角色的推荐服装里移除。不会影响只读的「标签库服饰」。`,
            confirmText: `确认删除 ${ids.length} 件`,
            danger: true,
        });
        if (!confirmed) return;
        const removed = await this.removeOutfitsByIds(ids);
        toast(`已删除 ${removed} 件服装（标签库服饰不受影响）。`, 'success');
    },

    async clearOutfitsFlow() {
        if (!this.outfits.length) {
            toast('衣柜已经是空的。', 'info');
            return;
        }
        const count = this.outfits.length;
        const confirmed = await confirmDialog({
            title: `一键清空衣柜（${count} 件）`,
            message: `将删除衣柜里全部 ${count} 件自建 / 提取服装，并把它们从所有角色的推荐服装里移除。不会影响只读的「标签库服饰」。`,
            confirmText: `确认清空 ${count} 件`,
            danger: true,
        });
        if (!confirmed) return;
        const removed = await this.removeOutfitsByIds(this.outfits.map((outfit) => outfit.id));
        toast(`已清空衣柜 ${removed} 件服装（标签库服饰不受影响）。`, 'success');
    },

    async clearPresetBucketFlow(kind) {
        const metaMap = {
            outfitCombo: { list: this.outfitCombos || [], label: '服装搭配', unit: '套', clearFn: clearOutfitCombos, reloadFn: () => this.reloadOutfitCombos(), keyPrefix: 'outfitCombo:' },
            pose: { list: this.posePresets || [], label: '表情动作', unit: '条', clearFn: clearPosePresets, reloadFn: () => this.reloadPosePresets(), keyPrefix: 'pose:' },
            scene: { list: this.scenePresets || [], label: '场景预设', unit: '条', clearFn: clearScenePresets, reloadFn: () => this.reloadScenePresets(), keyPrefix: 'scene:' },
            fullCombo: { list: this.fullCombos || [], label: '完整搭配', unit: '套', clearFn: clearFullCombos, reloadFn: () => this.reloadFullCombos(), keyPrefix: 'fullCombo:' },
        };
        const meta = metaMap[kind];
        if (!meta) return;
        const count = meta.list.length;
        if (!count) {
            toast(`当前没有可清空的${meta.label}预设。`, 'info');
            return;
        }
        const ok = await confirmDialog({
            title: `一键清空${meta.label}（${count} ${meta.unit}）`,
            message: `确定永久清空全部 ${count} ${meta.unit}${meta.label}预设？仅删除该类预设，不会影响总图库历史原图或其他分类预设。`,
            confirmText: `确认清空 ${count} ${meta.unit}`,
            danger: true,
        });
        if (!ok) return;
        await meta.clearFn();
        this.presetSelectedSet(kind).clear();
        if (this.expandedPresetPreviewKeys instanceof Set) {
            for (const key of Array.from(this.expandedPresetPreviewKeys)) {
                if (String(key).startsWith(meta.keyPrefix)) this.expandedPresetPreviewKeys.delete(key);
            }
        }
        await meta.reloadFn();
        this.invalidateAtIndex?.();
        this.renderWardrobe();
        this.renderQuickWorkbench?.();
        this.renderAtHitBar?.();
        toast(`已清空全部 ${count} ${meta.unit}${meta.label}预设。`, 'success');
    },

    async clearCharactersFlow() {
        const scope = this.characterScopeState();
        const current = scope.scope === 'current';
        const targets = current
            ? this.characters.filter((character) => characterBoundCardKey(character) === scope.currentKey)
            : this.characters.slice();
        if (!targets.length) {
            toast(current ? '当前角色卡下没有可清空的角色预设。' : '角色库已经是空的。', 'info');
            return;
        }
        const label = current ? '清空当前卡' : '清空全部角色';
        const confirmed = await confirmDialog({
            title: `${label}（${targets.length} 个角色）`,
            message: `将删除${current ? `当前角色卡「${scope.info.cardName || '未命名'}」绑定的` : '角色库里全部'} ${targets.length} 个角色预设。仅删除角色预设，不会删除全局衣柜服装与总图库原图。`,
            confirmText: `确认清空 ${targets.length} 个角色`,
            danger: true,
        });
        if (!confirmed) return;
        const ids = new Set(targets.map((character) => character.id));
        for (const character of targets) await deleteCharacter(character.id);
        for (const id of ids) {
            this.selectedCharacterIds?.delete?.(id);
            this.manualClassifyCharacterIds?.delete?.(id);
            this.autoClassifyCharacterIds?.delete?.(id);
        }
        if (this.directorSlots) {
            if (ids.has(this.directorSlots.primaryCharacterId)) this.directorSlots.primaryCharacterId = '';
            if (Array.isArray(this.directorSlots.actors)) {
                this.directorSlots.actors = this.directorSlots.actors.filter((a) => !ids.has(a?.characterId));
                this.directorSlots.activeActorIndex = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            }
        }
        if (ids.has(this.uiState().activeCharacterId)) setUiState({ activeCharacterId: '' });
        this.pendingClassifyCharacterIds = (this.pendingClassifyCharacterIds || []).filter((id) => !ids.has(id));
        this.renderDirectorBlocks?.();
        this.renderDirectorClassifyBar?.();
        this.renderQuickClassify?.();
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已清空 ${targets.length} 个角色预设（全局衣柜服装与总图库原图保留）。`, 'success');
    },

    /* -------------------------- wardrobe rendering -------------------------- */

    trackUrl(blob, bucket) {
        if (!blob) return '';
        return getStableBlobUrl(blob);
    },

    releaseStableBlobUrls() {
        releaseStableBlobUrls();
    },

    revokeUrls(list) {
        for (const url of list || []) {
            try {
                URL.revokeObjectURL(url);
            } catch {
                // ignore
            }
        }
    },

    characterCoverInfo(character, cache = null) {
        if (!character) return null;
        if (character.coverBlob || character.coverThumbBlob) {
            return { blob: character.coverThumbBlob || character.coverBlob, originalBlob: character.coverBlob || character.coverThumbBlob, kind: 'manual', diskPath: String(character.coverDiskPath || '') };
        }
        const currentChatKey = getCurrentChatKey(this.currentStCardKey?.() || undefined);
        const rawRecords = cache?.records || this.historyRecords || [];
        const records = (this.characterGalleryScope !== 'all' && currentChatKey)
            ? rawRecords.filter((r) => r?.sourceChatKey === currentChatKey)
            : rawRecords;
        if (character.coverHistoryId) {
            const found = cache?.byId?.get?.(character.coverHistoryId) || records.find((item) => item.id === character.coverHistoryId);
            const record = (records.includes(found)) ? found : null;
            const image = record?.images?.[0];
            if (image) return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'history', record, diskPath: image.diskPath || '' };
        }
        if (cache?.stats) {
            const earliest = cache.stats.get(character.id)?.earliest;
            const image = earliest?.images?.[0];
            if (image) return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'earliest', record: earliest, diskPath: image.diskPath || '' };
            return null;
        }
        const charMatches = records.filter((record) => (record.characterIds || []).includes(character.id) && record.images?.[0]);
        if (charMatches.length) {
            const earliest = charMatches.reduce((best, cur) => (Number(cur.createdAt || 0) < Number(best.createdAt || 0) ? cur : best), charMatches[0]);
            const image = earliest.images[0];
            return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'earliest', record: earliest, diskPath: image.diskPath || '' };
        }
        return null;
    },

    buildOutfitHistoryCache() {
        const byId = new Map();
        const earliestByOutfit = new Map();
        for (const record of this.historyRecords || []) {
            if (!record) continue;
            if (record.id) byId.set(record.id, record);
            const image = record.images?.[0];
            if (!image) continue;
            for (const outfitId of record.outfitIds || []) {
                const current = earliestByOutfit.get(outfitId);
                if (!current || Number(record.createdAt || 0) < Number(current.createdAt || 0)) {
                    earliestByOutfit.set(outfitId, record);
                }
            }
        }
        return { byId, earliestByOutfit };
    },

    outfitPreviewInfo(outfit, historyCache = null) {
        if (!outfit) return null;
        if (outfit.previewBlob || outfit.previewThumbBlob) {
            return { blob: outfit.previewThumbBlob || outfit.previewBlob, originalBlob: outfit.previewBlob || outfit.previewThumbBlob, kind: 'manual' };
        }
        const records = this.historyRecords || [];
        if (outfit.previewHistoryId) {
            const record = historyCache?.byId
                ? historyCache.byId.get(outfit.previewHistoryId)
                : records.find((item) => item.id === outfit.previewHistoryId);
            const image = record?.images?.[0];
            if (image) return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'history', record };
        }
        if (historyCache?.earliestByOutfit) {
            const earliest = historyCache.earliestByOutfit.get(outfit.id);
            const image = earliest?.images?.[0];
            if (image) return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'earliest', record: earliest };
            return null;
        }
        const outfitMatches = records.filter((record) => (record.outfitIds || []).includes(outfit.id) && record.images?.[0]);
        if (outfitMatches.length) {
            const earliest = outfitMatches.reduce((best, cur) => (Number(cur.createdAt || 0) < Number(best.createdAt || 0) ? cur : best), outfitMatches[0]);
            const image = earliest.images[0];
            return { blob: image.thumbBlob || image.blob, originalBlob: image.blob || image.thumbBlob, kind: 'earliest', record: earliest };
        }
        return null;
    },

    historyRecordsForCharacter(characterId, { scope = null } = {}) {
        if (!characterId) return [];
        const galleryScope = scope || this.characterGalleryScope || 'current';
        const currentChatKey = getCurrentChatKey(this.currentStCardKey?.() || undefined);
        return (this.historyRecords || []).filter((record) => {
            if (!(record.characterIds || []).includes(characterId) || !record.images?.length) return false;
            if (galleryScope === 'current') {
                return Boolean(currentChatKey) && record.sourceChatKey === currentChatKey;
            }
            return true;
        });
    },

    setCharacterGalleryChatScope(scope = 'current') {
        this.characterGalleryScope = scope === 'all' ? 'all' : 'current';
        this._wardrobeDirty = true;
        this.renderWardrobe?.();
    },

    async clearCurrentChatGalleryFlow(characterId = '') {
        const currentChatKey = getCurrentChatKey(this.currentStCardKey?.() || undefined);
        if (!currentChatKey) {
            toast('当前没有可识别的对话 ID，无法清空当前对话图片。', 'warning');
            return { ok: false, deletedCount: 0 };
        }
        const targetChars = characterId
            ? [characterId]
            : (this.characters || []).filter((c) => c.sourceType !== 'shujuku' || c.sourceChatKey === currentChatKey).map((c) => c.id);
        const targetSet = new Set(targetChars.map(String));
        const victims = (this.historyRecords || []).filter((r) => r.sourceChatKey === currentChatKey && (r.characterIds || []).some((id) => targetSet.has(String(id))));
        if (!victims.length) {
            toast('当前对话下没有角色图库图片可清理。', 'info');
            return { ok: true, deletedCount: 0 };
        }
        const okConfirm = await confirmDialog({
            title: '一键清空当前对话图片',
            message: `确定永久删除当前对话下角色图库的 ${victims.length} 张图片吗？（仅当前对话归属图，其他对话与预设不受影响）`,
            confirmText: '确认清空',
            danger: true,
        });
        if (!okConfirm) return { ok: false, cancelled: true, deletedCount: 0 };
        const ids = new Set(victims.map((r) => String(r.id)));
        for (const r of victims) {
            await deleteHistory(String(r.id)).catch(() => {});
            for (const im of (r.images || [])) {
                if (im?.diskPath) await deleteImageFromSillyTavernDisk(im.diskPath).catch(() => {});
            }
        }
        // Clear coverHistoryId references pointing to removed images
        for (const c of this.characters || []) {
            if (c.coverHistoryId && ids.has(String(c.coverHistoryId))) {
                await saveCharacter(normalizeCharacter({ ...c, coverBlob: null, coverThumbBlob: null, coverHistoryId: '' })).catch(() => {});
            }
        }
        this.historyCount = Math.max(0, (Number(this.historyCount) || ids.size) - ids.size);
        await this.refreshHistoryCache?.();
        await this.reloadWardrobeData?.().catch(() => {});
        this._wardrobeDirty = true;
        this.renderWardrobe?.();
        toast(`已清空当前对话图库图片 ${ids.size} 张。`, 'success');
        return { ok: true, deletedCount: ids.size };
    },

    historyRecordsForOutfit(outfitId) {
        if (!outfitId) return [];
        return (this.historyRecords || []).filter((record) => (record.outfitIds || []).includes(outfitId) && record.images?.length);
    },

    async refreshHistoryCache() {
        try {
            this.historyRecords = await getHistoryPage({ limit: 2000, offset: 0 });
        } catch {
            this.historyRecords = this.historyRecords || [];
        }
        this._wardrobeDirty = true;
        return this.historyRecords;
    },

    renderWardrobe() {
        if (!this.root) return;
        const rootEl = this.root.querySelector('#cps-wardrobe-root');
        if (!rootEl) return;
        this.ensureDbSyncApiSubscription?.();
        this.refreshDbSyncStatusLine?.();
        this.wardrobeRenderUrls = [];
        const ui = this.uiState();
        const legacyTab = ['outfits', 'poses', 'scenes', 'fullCombos'].includes(ui.wardrobeTab) ? ui.wardrobeTab : '';
        const assetTab = ['outfits', 'poses', 'scenes', 'fullCombos'].includes(ui.wardrobeAssetTab)
            ? ui.wardrobeAssetTab
            : (legacyTab || 'outfits');
        const charsCollapsed = Boolean(ui.wardrobeCharsCollapsed);
        const assetsCollapsed = Boolean(ui.wardrobeAssetsCollapsed);
        const activeCharacter = !charsCollapsed ? this.activeCharacter(ui.activeCharacterId) : null;
        const scroll = rootEl.scrollTop;
        const scope = this.characterScopeState();
        const tagCharCount = (this.characters || []).filter((c) => c.sourceType === 'tag').length;
        const poseCount = (this.posePresets || []).length;
        const sceneCount = (this.scenePresets || []).length;
        const fullCount = (this.fullCombos || []).length;
        const assetBodyHtml = assetsCollapsed
            ? ''
            : assetTab === 'outfits'
                ? this.outfitPageHtml()
                : assetTab === 'poses'
                    ? this.posePresetsPageHtml()
                    : assetTab === 'scenes'
                        ? this.scenePresetsPageHtml()
                        : this.fullCombosPageHtml();
        const dockEl = this.root.querySelector('#cps-wardrobe-quick-dock');
        const quickHtml = this.quickWorkbenchHtml();
        const mobile = this.isMobileViewport();
        const dockCollapsed = mobile ? !this.mobileQuickExpanded : Boolean(ui.wardrobeQuickCollapsed);
        rootEl.innerHTML = `
            <section class="cps-card cps-wardrobe-chars-panel ${charsCollapsed ? 'is-collapsed' : ''}" id="cps-wardrobe-chars-panel">
                <div class="cps-wardrobe-panel-head">
                    <div class="cps-wardrobe-panel-title">
                        <b><i class="fa-solid fa-user" aria-hidden="true"></i> 角色预设 (${this.characters.length})</b>
                        <span class="cps-meta">当前卡 ${scope.currentCount} · 全部 ${this.characters.length}${tagCharCount ? ` · Tag ${tagCharCount}` : ''}</span>
                    </div>
                    <div class="cps-wardrobe-panel-head-ops">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm cps-wardrobe-extract-btn" data-action="extract-open" title="从世界书 / 数据库 / Tag 提取预设"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span class="cps-extract-btn-text">提取</span><span class="cps-extract-btn-short">提取</span>${this.extractButtonBadgeHtml ? this.extractButtonBadgeHtml() : ''}</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="vlm-image-builder" title="上传参考图，用多模态视觉模型反推外貌/服装/姿势/场景并一键建档"><i class="fa-solid fa-eye" aria-hidden="true"></i><span class="cps-btn-full">以图反推</span><span class="cps-btn-short">反推</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-char-op-desktop-only" data-action="dbsync-run-now" title="立即从当前聊天数据库同步角色（0 AI，支持任意角色表模板）"><i class="fa-solid fa-database" aria-hidden="true"></i><span class="cps-btn-full">同步库</span><span class="cps-btn-short">同步</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-char-op-desktop-only" data-action="wardrobe-all-export" title="一键导出全部 6 类预设（角色 / 服装 / 搭配 / 动作 / 场景 / 完整搭配）"><i class="fa-solid fa-file-export" aria-hidden="true"></i><span class="cps-btn-full">导出全部</span><span class="cps-btn-short">导出</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-char-op-desktop-only" data-action="wardrobe-all-import" title="一键导入全部预设包（同时兼容旧版单模块 JSON）"><i class="fa-solid fa-file-import" aria-hidden="true"></i><span class="cps-btn-full">导入全部</span><span class="cps-btn-short">导入</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-char-op-mobile-only" data-action="wardrobe-chars-more" title="更多操作：同步库 / 导出 / 导入" aria-label="更多操作"><i class="fa-solid fa-ellipsis" aria-hidden="true"></i></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-collapse-toggle-btn" data-action="wardrobe-toggle-chars" aria-expanded="${charsCollapsed ? 'false' : 'true'}" aria-label="${charsCollapsed ? '展开角色预设' : '收起角色预设'}">
                            <i class="fa-solid fa-chevron-${charsCollapsed ? 'down' : 'up'}" aria-hidden="true"></i><span class="cps-btn-full">${charsCollapsed ? '展开' : '收起'}</span>
                        </button>
                    </div>
                </div>
                ${charsCollapsed ? '' : `<div class="cps-wardrobe-panel-body" id="cps-wardrobe-chars-body">${this.characterPageHtml(activeCharacter)}</div>`}
            </section>
            <section class="cps-card cps-wardrobe-assets-panel ${assetsCollapsed ? 'is-collapsed' : ''}" id="cps-wardrobe-assets-panel">
                <div class="cps-wardrobe-head-row cps-wardrobe-assets-head">
                    <div class="cps-wardrobe-tabs cps-wardrobe-seg cps-wardrobe-tabs-4" role="tablist" aria-label="素材预设库页签">
                        <button type="button" class="cps-wardrobe-tab ${assetTab === 'outfits' ? 'is-active' : ''}" role="tab" aria-selected="${assetTab === 'outfits'}" data-action="wardrobe-tab" data-tab="outfits"><i class="fa-solid fa-shirt" aria-hidden="true"></i><span class="cps-wt-full">服装预设</span><span class="cps-wt-short">服装</span><span class="cps-seg-count">(${this.outfits.length})</span></button>
                        <button type="button" class="cps-wardrobe-tab ${assetTab === 'poses' ? 'is-active' : ''}" role="tab" aria-selected="${assetTab === 'poses'}" data-action="wardrobe-tab" data-tab="poses"><i class="fa-solid fa-person-running" aria-hidden="true"></i><span class="cps-wt-full">表情动作</span><span class="cps-wt-short">动作</span><span class="cps-seg-count">(${poseCount})</span></button>
                        <button type="button" class="cps-wardrobe-tab ${assetTab === 'scenes' ? 'is-active' : ''}" role="tab" aria-selected="${assetTab === 'scenes'}" data-action="wardrobe-tab" data-tab="scenes"><i class="fa-solid fa-clapperboard" aria-hidden="true"></i><span class="cps-wt-full">场景预设</span><span class="cps-wt-short">场景</span><span class="cps-seg-count">(${sceneCount})</span></button>
                        <button type="button" class="cps-wardrobe-tab ${assetTab === 'fullCombos' ? 'is-active' : ''}" role="tab" aria-selected="${assetTab === 'fullCombos'}" data-action="wardrobe-tab" data-tab="fullCombos"><i class="fa-solid fa-layer-group" aria-hidden="true"></i><span class="cps-wt-full">完整搭配</span><span class="cps-wt-short">完整搭配</span><span class="cps-seg-count">(${fullCount})</span></button>
                    </div>
                    <div class="cps-wardrobe-assets-head-ops">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-collapse-toggle-btn" data-action="wardrobe-toggle-assets" aria-expanded="${assetsCollapsed ? 'false' : 'true'}" aria-label="${assetsCollapsed ? '展开素材预设' : '收起素材预设'}">
                            <i class="fa-solid fa-chevron-${assetsCollapsed ? 'down' : 'up'}" aria-hidden="true"></i><span class="cps-btn-full">${assetsCollapsed ? '展开' : '收起'}</span>
                        </button>
                    </div>
                </div>
                ${assetsCollapsed ? '' : `
                    <div id="cps-assets-selection-slot">${this.assetsSelectionTrayHtml()}</div>
                    <div id="cps-wardrobe-body">${assetBodyHtml}</div>`}
            </section>`;
        if (dockEl) {
            dockEl.innerHTML = quickHtml;
            dockEl.hidden = false;
            dockEl.classList.toggle('is-dock-collapsed', !mobile && dockCollapsed);
        }
        rootEl.scrollTop = scroll;
        this.updateQuickWorkbenchStatus();
        this.updateExtractButtonStatus?.();
        if (activeCharacter) this.bindWardrobeDetailImageGestures(activeCharacter);
        this.bindPresetVisualCardGestures(rootEl);
        this.bindPresetSearchInputs(rootEl);
        this.bindHorizontalWheelScroll?.(rootEl);
        this._wardrobeDirty = false;
    },

    bindHorizontalWheelScroll(rootEl) {
        if (!rootEl) return;
        rootEl.querySelectorAll('.cps-filter-chips, .cps-card-scope-seg, .cps-wardrobe-tabs').forEach((el) => {
            if (el._cpsWheelScrollBound) return;
            el._cpsWheelScrollBound = true;
            el.addEventListener('wheel', (event) => {
                if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
                if (el.scrollWidth <= el.clientWidth + 2) return;
                event.preventDefault();
                el.scrollLeft += event.deltaY;
            }, { passive: false });
        });
    },

    bindWardrobeDetailImageGestures(character) {
        const detailEl = this.root?.querySelector('#cps-character-detail');
        if (!detailEl || !character) return;
        const coverFrame = detailEl.querySelector('#cps-character-cover-frame');
        if (coverFrame) {
            const cover = this.characterCoverInfo(character);
            if (cover?.blob || cover?.diskPath) {
                bindUnifiedImageGestures(coverFrame, {
                    selector: '.cps-detail-cover-img',
                    onTap: () => this.openUnifiedLightbox({
                        items: [{
                            historyId: cover.record?.id || '',
                            record: cover.record || null,
                            blob: cover.originalBlob || cover.blob,
                            diskPath: cover.diskPath || '',
                            url: cover.diskPath || '',
                            characterId: character.id,
                            caption: `${character.name} · 角色封面`,
                        }],
                        index: 0,
                        onChanged: () => this.afterHistoryMutated(),
                    }),
                    onLongPress: () => this.openQuickImageEditDrawer({
                        historyId: cover.record?.id || '',
                        record: cover.record || null,
                        diskPath: cover.diskPath || '',
                        url: cover.diskPath || '',
                        characterId: character.id,
                        onChanged: () => this.afterHistoryMutated(),
                    }),
                });
            }
        }
        const galleryGrid = detailEl.querySelector('.cps-role-gallery-grid');
        if (galleryGrid) {
            const records = this.historyRecordsForCharacter(character.id);
            bindUnifiedImageGestures(galleryGrid, {
                selector: '.cps-role-gallery-item',
                onTap: (itemEl) => {
                    const hid = itemEl.dataset.historyId || '';
                    const idx = Math.max(0, records.findIndex((r) => r.id === hid));
                    this.openUnifiedLightbox({
                        items: records.map((r) => ({
                            historyId: r.id,
                            record: r,
                            blob: r.images?.[0]?.blob || r.images?.[0]?.thumbBlob,
                            diskPath: r.images?.[0]?.diskPath || '',
                            url: r.images?.[0]?.diskPath || '',
                            characterId: character.id,
                            caption: `${character.name} · seed ${r.seed}`,
                        })),
                        index: idx,
                        onChanged: () => this.afterHistoryMutated(),
                    });
                },
                onLongPress: (itemEl) => {
                    const hid = itemEl.dataset.historyId || '';
                    const rec = records.find((r) => r.id === hid);
                    if (!rec) return;
                    this.openQuickImageEditDrawer({ historyId: rec.id, record: rec, characterId: character.id, onChanged: () => this.afterHistoryMutated() });
                },
                onDelete: (itemEl, _ev, delBtn) => {
                    const hid = delBtn?.dataset?.historyId || itemEl?.dataset?.historyId || '';
                    const rec = records.find((r) => r.id === hid);
                    if (!rec) return;
                    this.instantDeleteImageFlow({ historyId: rec.id, record: rec, onChanged: () => this.afterHistoryMutated() });
                },
            });
        }
    },

    filterChip(label, value, active, action, { count = null, part = null, extraClass = '' } = {}) {
        const countHtml = count === null ? '' : `<span class="cps-filter-count">${count}</span>`;
        const partAttr = part === null ? '' : ` data-part="${htmlValue(part)}"`;
        const cls = `cps-filter-chip ${active ? 'is-active' : ''} ${extraClass || ''}`.replace(/\s+/g, ' ').trim();
        return `<button type="button" class="${cls}" data-action="${action}" data-value="${htmlValue(value)}"${partAttr} aria-pressed="${active ? 'true' : 'false'}">${htmlValue(label)}${countHtml}</button>`;
    },

    partChipsHtml(activePart, action, outfits) {
        const counts = new Map();
        for (const outfit of outfits || []) counts.set(outfit.category, (counts.get(outfit.category) || 0) + 1);
        const chips = [this.filterChip('全部', 'all', activePart === 'all', action, { count: (outfits || []).length, part: 'all' })];
        for (const part of OUTFIT_PARTS) {
            chips.push(this.filterChip(part.short, part.id, activePart === part.id, action, { count: counts.get(part.id) || 0, part: part.id, extraClass: part.id === 'nsfw' ? 'is-nsfw' : '' }));
        }
        return chips.join('');
    },

    characterScopeSegmentHtml() {
        const ui = this.uiState();
        const scope = this.characterScopeState();
        const sourceFilter = ['all', 'current', 'tag', 'story_wb'].includes(ui.characterSourceFilter) ? ui.characterSourceFilter : 'all';
        const activeView = sourceFilter === 'tag'
            ? 'tag'
            : sourceFilter === 'story_wb'
                ? 'story_wb'
                : (scope.scope === 'current' || sourceFilter === 'current') ? 'current' : 'all';
        const cardLabel = scope.currentKey ? scope.info.cardName : '未打开角色卡';
        const tagCount = (this.characters || []).filter((c) => c.sourceType === 'tag').length;
        return `<div class="cps-char-scope-wrap">
            <div class="cps-card-scope-seg cps-char-view-seg" id="cps-character-card-scope" role="group" aria-label="角色库视图筛选">
                <button type="button" class="cps-scope-btn ${activeView === 'current' ? 'is-active' : ''}" data-action="character-view-filter" data-view="current" aria-pressed="${activeView === 'current' ? 'true' : 'false'}" title="只显示绑定当前酒馆角色卡（${htmlValue(cardLabel)}）的角色"><i class="fa-solid fa-id-card" aria-hidden="true"></i><span class="cps-scope-card-name">当前卡${scope.currentKey ? `：${htmlValue(cardLabel)}` : ''}</span><span class="cps-scope-short">当前卡</span><span class="cps-scope-count">(${scope.currentCount})</span></button>
                <button type="button" class="cps-scope-btn ${activeView === 'all' ? 'is-active' : ''}" data-action="character-view-filter" data-view="all" aria-pressed="${activeView === 'all' ? 'true' : 'false'}" title="查看全部角色卡角色与未绑定角色"><i class="fa-solid fa-layer-group" aria-hidden="true"></i><span class="cps-scope-full">全部 (${scope.allCount})</span><span class="cps-scope-short">全部(${scope.allCount})</span></button>
                <button type="button" class="cps-scope-btn ${activeView === 'tag' ? 'is-active' : ''}" data-action="character-view-filter" data-view="tag" aria-pressed="${activeView === 'tag' ? 'true' : 'false'}" title="仅显示从 Tag 提取生成的角色"><span class="cps-scope-full">🏷️ Tag (${tagCount})</span><span class="cps-scope-short">Tag(${tagCount})</span></button>
                <button type="button" class="cps-scope-btn ${activeView === 'story_wb' ? 'is-active' : ''}" data-action="character-view-filter" data-view="story_wb" aria-pressed="${activeView === 'story_wb' ? 'true' : 'false'}" title="仅显示从剧情或世界书提取的角色"><span class="cps-scope-full">📖 剧情·世界书</span><span class="cps-scope-short">剧情</span></button>
            </div>
            ${scope.currentKey ? `<div class="cps-scope-card-sub" title="当前角色卡：${htmlValue(cardLabel)}">当前卡：${htmlValue(cardLabel)}</div>` : ''}
        </div>`;
    },

    unboundBannerHtml() {
        // Retired: switching cards must not nag about unbound legacy/Tag characters.
        return '';
    },

    characterPageHtml(activeCharacter) {
        const ui = this.uiState();
        const scope = this.characterScopeState();
        const genderFilter = ['all', 'female', 'male'].includes(ui.characterGenderFilter) ? ui.characterGenderFilter : 'all';
        const styleFilter = ['all', ...CHARACTER_STYLES.map((style) => style.id)].includes(ui.characterStyleFilter) ? ui.characterStyleFilter : 'all';
        const raceFilter = ['all', ...CHARACTER_RACE_CATEGORIES.map((race) => race.id)].includes(ui.characterRaceFilter) ? ui.characterRaceFilter : 'all';
        const worldFilter = ['all', ...CHARACTER_WORLD_THEMES.map((w) => w.id)].includes(ui.characterWorldFilter) ? ui.characterWorldFilter : 'all';
        const hideNonhuman = ui.characterHideNonhuman === true;
        const genderChips = [['all', '全部'], ['female', '女性'], ['male', '男性']]
            .map(([id, label]) => this.filterChip(label, id, genderFilter === id, 'character-gender-filter'))
            .join('');
        const styleChips = [['all', '全部风格'], ...CHARACTER_STYLES.map((style) => [style.id, style.short])]
            .map(([id, label]) => this.filterChip(label, id, styleFilter === id, 'character-style-filter'))
            .join('');
        const worldChips = [['all', '全部题材'], ...CHARACTER_WORLD_THEMES.map((w) => [w.id, w.short])]
            .map(([id, label]) => this.filterChip(label, id, worldFilter === id, 'character-world-filter'))
            .join('');
        const raceChips = [['all', '全部族裔'], ...CHARACTER_RACE_CATEGORIES.map((race) => [race.id, race.short])]
            .map(([id, label]) => this.filterChip(label, id, raceFilter === id, 'character-race-filter'))
            .join('');
        const genderOptions = [['all', '性别：全部'], ['female', '性别：女性'], ['male', '性别：男性']]
            .map(([id, label]) => `<option value="${htmlValue(id)}" ${genderFilter === id ? 'selected' : ''}>${htmlValue(label)}</option>`)
            .join('');
        const styleOptions = [['all', '风格：全部'], ...CHARACTER_STYLES.map((style) => [style.id, `风格：${style.short}`])]
            .map(([id, label]) => `<option value="${htmlValue(id)}" ${styleFilter === id ? 'selected' : ''}>${htmlValue(label)}</option>`)
            .join('');
        const worldOptions = [['all', '题材：全部'], ...CHARACTER_WORLD_THEMES.map((w) => [w.id, `题材：${w.short}`])]
            .map(([id, label]) => `<option value="${htmlValue(id)}" ${worldFilter === id ? 'selected' : ''}>${htmlValue(label)}</option>`)
            .join('');
        const raceOptions = [['all', '族裔：全部'], ...CHARACTER_RACE_CATEGORIES.map((race) => [race.id, `族裔：${race.short}`])]
            .map(([id, label]) => `<option value="${htmlValue(id)}" ${raceFilter === id ? 'selected' : ''}>${htmlValue(label)}</option>`)
            .join('');
        const clearableCount = scope.scope === 'current' ? scope.currentCount : this.characters.length;
        const clearLabel = scope.scope === 'current' ? '清空当前卡' : '清空全部角色';
        return `
            <div class="cps-wardrobe-gallery ${activeCharacter ? 'is-hidden' : ''}" id="cps-character-gallery" ${activeCharacter ? 'hidden' : ''}>
                <div class="cps-wardrobe-inner">
                    <div class="cps-wardrobe-toolbar cps-character-toolbar">
                        <div class="cps-wardrobe-filters">
                            ${this.characterScopeSegmentHtml()}
                            <div class="cps-filter-scroll cps-char-desktop-chips">
                                <div class="cps-filter-group"><span class="cps-filter-label">性别</span><div class="cps-filter-chips">${genderChips}</div></div>
                                <div class="cps-filter-group"><span class="cps-filter-label">风格</span><div class="cps-filter-chips">${styleChips}</div></div>
                                <div class="cps-filter-group"><span class="cps-filter-label">题材</span><div class="cps-filter-chips">${worldChips}</div></div>
                                <div class="cps-filter-group"><span class="cps-filter-label">族裔</span><div class="cps-filter-chips">${raceChips}</div><label class="cps-check cps-check-compact cps-char-hide-nonhuman"><input type="checkbox" data-char-action="hide-nonhuman" ${hideNonhuman ? 'checked' : ''}><span>隐藏异种</span></label></div>
                            </div>
                            <div class="cps-char-mobile-selects">
                                <select class="cps-input cps-select cps-char-mobile-select" data-select-action="character-gender-select" aria-label="按性别筛选">${genderOptions}</select>
                                <select class="cps-input cps-select cps-char-mobile-select" data-select-action="character-style-select" aria-label="按风格筛选">${styleOptions}</select>
                                <select class="cps-input cps-select cps-char-mobile-select" data-select-action="character-world-select" aria-label="按题材筛选">${worldOptions}</select>
                                <select class="cps-input cps-select cps-char-mobile-select" data-select-action="character-race-select" aria-label="按族裔筛选">${raceOptions}</select>
                                <label class="cps-check cps-check-compact cps-char-hide-nonhuman"><input type="checkbox" data-char-action="hide-nonhuman" ${hideNonhuman ? 'checked' : ''}><span class="cps-nh-full">隐藏异种</span><span class="cps-nh-short">去异种</span></label>
                            </div>
                        </div>
                        <div class="cps-wardrobe-toolbar-right">
                            <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-character-search" class="cps-input" type="search" placeholder="搜索角色名 / 简介 / 外貌" value="${htmlValue(this.characterQuery)}" autocomplete="off"></div>
                            <div class="cps-wardrobe-tool-actions cps-char-tool-actions">
                                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-new"><i class="fa-solid fa-plus" aria-hidden="true"></i><span class="cps-btn-full">新建角色</span><span class="cps-btn-short">新建</span></button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-smart-classify" title="按角色名、简介与外貌一键本地智能归类族裔（0 AI 耗时）"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span class="cps-btn-full">智能归类</span><span class="cps-btn-short">归类</span></button>
                                <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="character-clear" ${clearableCount ? '' : 'disabled'} title="${clearLabel}：仅删除角色预设，不会删除全局衣柜服装与总图库原图"><i class="fa-solid fa-trash-can" aria-hidden="true"></i><span class="cps-btn-full">${clearLabel}</span><span class="cps-btn-short">清空</span></button>
                            </div>
                        </div>
                    </div>
                    ${this.unboundBannerHtml()}
                    ${this.characterCastTrayHtml()}
                    <div class="cps-character-list cps-gallery-grid" id="cps-character-list">${this.characterListHtml()}</div>
                </div>
            </div>
            ${activeCharacter ? this.characterDetailHtml(activeCharacter) : ''}`;
    },

    characterListHtml() {
        const ui = this.uiState();
        const scope = this.characterScopeState();
        const list = filterCharacters(this.characters, {
            gender: ui.characterGenderFilter,
            style: ui.characterStyleFilter,
            raceCategory: ui.characterRaceFilter || 'all',
            worldTheme: ui.characterWorldFilter || 'all',
            hideNonhuman: ui.characterHideNonhuman === true,
            sourceFilter: ui.characterSourceFilter || 'all',
            currentCardKey: scope.currentKey,
            query: this.characterQuery,
            cardKey: scope.scope === 'current' ? scope.currentKey : '',
            currentChatKey: (scope.scope === 'current' || ui.characterSourceFilter === 'current') ? getCurrentChatKey(scope.currentKey || undefined) : '',
        });
        if (!this.characters.length) {
            return `<div class="cps-inline-empty cps-empty-card cps-wardrobe-empty-single">
                <span class="cps-empty-icon"><i class="fa-solid fa-user-plus" aria-hidden="true"></i></span>
                <b class="cps-empty-title">还没有角色预设</b>
                <span class="cps-empty-desc">手动新建第一个角色，或用提取向导从世界书 / 数据库批量提取人物与服装。</span>
                <span class="cps-empty-actions">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-new"><i class="fa-solid fa-plus" aria-hidden="true"></i>新建角色</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-wardrobe-extract-btn" data-action="extract-open"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>从世界书 / 数据库提取${this.extractButtonBadgeHtml ? this.extractButtonBadgeHtml() : ''}</button>
                </span>
            </div>`;
        }
        if (!list.length) {
            const message = scope.scope === 'current'
                ? `当前角色卡「${htmlValue(scope.info.cardName)}」下没有符合筛选条件的角色。`
                : '没有符合筛选条件的角色。';
            return `<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>${message}</div>`;
        }
        const showOwner = scope.scope === 'all';
        const selSet = this.selectedCharacterIds instanceof Set ? this.selectedCharacterIds : new Set();
        // Pre-index history + recommended outfits once (O(N+M)) instead of
        // filtering the whole history/outfit arrays for every single card.
        const outfitById = new Map((this.outfits || []).map((o) => [o.id, o]));
        const recSets = new Map(list.map((c) => [c.id, new Set()]));
        for (const c of list) {
            const set = recSets.get(c.id);
            for (const id of c.recommendedOutfitIds || []) {
                if (outfitById.has(id)) set.add(id);
            }
        }
        for (const o of this.outfits || []) {
            if (o.sourceCharacterId && recSets.has(o.sourceCharacterId)) recSets.get(o.sourceCharacterId).add(o.id);
        }
        const currentChatKey = getCurrentChatKey(scope.currentKey || undefined);
        const records = (this.characterGalleryScope !== 'all' && currentChatKey)
            ? (this.historyRecords || []).filter((r) => r?.sourceChatKey === currentChatKey)
            : (this.historyRecords || []);
        const historyStats = new Map();
        const historyById = new Map((this.historyRecords || []).map((r) => [r?.id, r]));
        for (const record of records) {
            if (!record) continue;
            if (record.id) historyById.set(record.id, record);
            if (!record.images?.length) continue;
            const charIds = new Set(Array.isArray(record.characterIds) ? record.characterIds : []);
            for (const cid of charIds) {
                let st = historyStats.get(cid);
                if (!st) {
                    st = { count: 0, earliest: null };
                    historyStats.set(cid, st);
                }
                st.count += 1;
                if (!st.earliest || Number(record.createdAt || 0) < Number(st.earliest.createdAt || 0)) st.earliest = record;
            }
        }
        const coverCache = { records, byId: historyById, stats: historyStats };
        return list.map((character) => {
            const recommendedCount = recSets.get(character.id)?.size || 0;
            const active = character.id === ui.activeCharacterId;
            const selected = selSet.has(character.id);
            const cover = this.characterCoverInfo(character, coverCache);
            const coverUrl = cover?.diskPath || (cover?.blob ? this.trackUrl(cover.blob, this.wardrobeRenderUrls) : '');
            const imageCount = historyStats.get(character.id)?.count || 0;
            const initial = (character.name || '?').trim().slice(0, 1) || '?';
            const summaryText = String(character.summary || '').trim();
            const boundKey = characterBoundCardKey(character);
            const isTagSourceUnbound = character.sourceType === 'tag' && !boundKey;
            const ownerName = character.boundCardName || (boundKey ? '已绑定角色卡' : '未绑定全局');
            const hoverTitle = `${character.name} · ${genderLabel(character.gender)} · ${styleLabel(character.style)} · 服装 ${recommendedCount} · 图库 ${imageCount} · 所属：${ownerName} · 简介：${character.summary || '（暂无）'}`;
            const bottomBadges = [isTagSourceUnbound ? '<span class="cps-card-source-tag cps-card-bottom-badge" title="来自 Tag 提取（未绑定角色卡）">🏷️ Tag</span>' : '', showOwner && !isTagSourceUnbound ? `<span class="cps-card-owner cps-card-bottom-badge" title="所属角色卡：${htmlValue(ownerName)}">${htmlValue(ownerName)}</span>` : ''].filter(Boolean).join('');
            return `
                <article class="cps-character-card cps-outfit-card cps-gallery-card ${active ? 'is-active' : ''} ${selected ? 'is-selected' : ''}" data-character-id="${htmlValue(character.id)}" data-bound-card="${htmlValue(boundKey)}" title="${htmlValue(hoverTitle)}">
                    <div class="cps-gallery-cover-wrap">
                        <button type="button" class="cps-gallery-cover" data-action="character-select" data-id="${htmlValue(character.id)}" aria-expanded="${active ? 'true' : 'false'}" title="${htmlValue(hoverTitle)}">
                            ${coverUrl
        ? `<img class="cps-gallery-img" src="${htmlValue(coverUrl)}" alt="${htmlValue(character.name)} 封面" loading="lazy">`
        : `<span class="cps-gallery-placeholder cps-gallery-placeholder-char"><span class="cps-gallery-initial">${htmlValue(initial)}</span></span>`}
                            <span class="cps-gallery-overlay">
                                <span class="cps-character-title">
                                    <b>${htmlValue(character.name)}</b>${bottomBadges}
                                </span>
                                ${summaryText ? `<span class="cps-character-card-summary">${htmlValue(summaryText)}</span>` : ''}
                            </span>
                        </button>
                        <button type="button" class="cps-outfit-select cps-card-select-box" data-action="character-select-toggle" data-id="${htmlValue(character.id)}" aria-pressed="${selected ? 'true' : 'false'}" title="${selected ? '取消选中角色' : '多选角色加入出场槽'}"><i class="${selected ? 'fa-solid fa-check' : 'fa-regular fa-square'}"></i></button>
                        <div class="cps-character-actions cps-outfit-cover-actions">
                            <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="character-edit" data-id="${htmlValue(character.id)}" title="编辑角色"><i class="fa-solid fa-pen"></i></button>
                            <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="character-delete" data-id="${htmlValue(character.id)}" title="删除角色"><i class="fa-solid fa-xmark"></i></button>
                        </div>
                    </div>
                    <div class="cps-outfit-card-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-card-write" data-id="${htmlValue(character.id)}" data-mode="append" title="追加写入角色槽"><i class="fa-solid fa-file-import" aria-hidden="true"></i>写入</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-card-write" data-id="${htmlValue(character.id)}" data-mode="replace" title="替换写入角色槽"><i class="fa-solid fa-rotate" aria-hidden="true"></i>替换</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-select" data-id="${htmlValue(character.id)}" title="打开角色详情"><i class="fa-solid fa-id-card" aria-hidden="true"></i>详情</button>
                    </div>
                </article>`;
        }).join('');
    },

    characterCastTrayHtml() {
        const selSet = this.selectedCharacterIds instanceof Set ? this.selectedCharacterIds : new Set();
        const selected = (this.characters || []).filter((c) => selSet.has(c.id));
        if (!selected.length) return '';
        return `
            <div class="cps-mix-tray cps-char-cast-tray" id="cps-char-cast-tray">
                <span class="cps-mix-tray-title"><i class="fa-solid fa-users"></i>角色出场槽 ${selected.length} 人：${selected.map((c) => `<span class="cps-mix-tag">${htmlValue(c.name)}<button type="button" data-action="character-select-toggle" data-id="${htmlValue(c.id)}" title="移出出场槽" aria-label="移出 ${htmlValue(c.name)}">×</button></span>`).join('')}</span>
                <span class="cps-mix-tray-actions">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-batch-write" data-mode="append">${selected.length >= 2 ? '多角色写入角色槽' : '写入角色槽'}</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-batch-write" data-mode="replace">替换角色槽</button>
                    <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="character-batch-delete">批量删除 (${selected.length})</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-select-clear">清空选择</button>
                </span>
            </div>`;
    },

    renderCharacterList() {
        const el = this.root?.querySelector('#cps-character-list');
        if (el) el.innerHTML = this.characterListHtml();
    },

    updateWardrobeSelectionUI(kind, id) {
        if (!this.root) return;
        const escape = (val) => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(String(val))
            : String(val).replace(/["\\]/g, '\\$&'));
        const safeId = escape(id);
        let selected = false;
        let cardSelector = '';
        let toggleAction = '';
        if (kind === 'character') {
            selected = Boolean(this.selectedCharacterIds instanceof Set && this.selectedCharacterIds.has(id));
            cardSelector = `article[data-character-id="${safeId}"]`;
            toggleAction = 'character-select-toggle';
        } else if (kind === 'outfit') {
            selected = Boolean(this.mixOutfitIds instanceof Set && this.mixOutfitIds.has(id));
            cardSelector = `article[data-outfit-id="${safeId}"]`;
            toggleAction = 'outfit-mix-toggle';
        } else {
            const presetKind = String(kind || '');
            selected = this.presetSelectedSet(presetKind).has(id);
            cardSelector = `article[data-preset-kind="${escape(presetKind)}"][data-preset-id="${safeId}"]`;
            toggleAction = 'preset-select-toggle';
        }
        this.root.querySelectorAll(cardSelector).forEach((card) => {
            card.classList.toggle('is-selected', selected);
            const btn = card.querySelector(`[data-action="${toggleAction}"]`);
            if (!btn) return;
            btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
            const icon = btn.querySelector('i');
            if (icon) icon.className = selected ? 'fa-solid fa-check' : 'fa-regular fa-square';
            if (toggleAction === 'character-select-toggle') btn.title = selected ? '取消选中角色' : '多选角色加入出场槽';
            else if (toggleAction === 'outfit-mix-toggle') btn.title = selected ? '移出混搭槽' : '加入混搭槽';
            else btn.title = selected ? '取消选中' : '勾选多选';
        });
        if (kind === 'character') {
            const html = this.characterCastTrayHtml();
            const existing = this.root.querySelector('#cps-char-cast-tray');
            if (html) {
                if (existing) existing.outerHTML = html;
                else {
                    const list = this.root.querySelector('#cps-character-list');
                    if (list) list.insertAdjacentHTML('beforebegin', html);
                }
            } else if (existing) {
                existing.remove();
            }
        } else if (kind === 'outfit') {
            const detailPreview = this.root.querySelector('#cps-character-detail #cps-mix-preview');
            const previewEls = Array.from(this.root.querySelectorAll('#cps-mix-preview'));
            if (detailPreview) {
                const trayHtml = this.outfitMixTrayHtml();
                const existingTray = this.root.querySelector('#cps-character-detail #cps-mix-tray');
                const hint = detailPreview.previousElementSibling?.classList?.contains('cps-mix-hint') ? detailPreview.previousElementSibling : null;
                if (existingTray) {
                    if (!this.mixOutfitIds.size) existingTray.remove();
                    else existingTray.outerHTML = trayHtml;
                } else if (hint) {
                    hint.outerHTML = trayHtml;
                } else if (this.mixOutfitIds.size) {
                    detailPreview.insertAdjacentHTML('beforebegin', trayHtml);
                }
            }
            for (const previewEl of previewEls) {
                const character = previewEl.closest('#cps-character-detail') ? this.activeCharacter(this.uiState().activeCharacterId) : null;
                previewEl.outerHTML = this.mixPreviewHtml({ character });
            }
            const delBtn = this.root.querySelector('#cps-wardrobe-body .cps-outfit-delete-selected');
            if (delBtn) {
                const count = this.mixOutfitIds.size;
                delBtn.disabled = !count;
                delBtn.innerHTML = `<i class="fa-solid fa-square-check" aria-hidden="true"></i>删除选中 (${count})`;
            }
            const detailHeadMeta = this.root.querySelector('#cps-detail-wardrobe .cps-detail-mix .cps-detail-block-head .cps-meta');
            if (detailHeadMeta) detailHeadMeta.textContent = `已选 ${this.mixOutfitIds.size} 件`;
        }
        const assetsSlot = this.root.querySelector('#cps-assets-selection-slot');
        if (assetsSlot) assetsSlot.innerHTML = this.assetsSelectionTrayHtml();
        const bundleSlot = this.root.querySelector('#cps-quick-bundle-slot');
        if (bundleSlot) bundleSlot.innerHTML = this.quickBundleBarHtml();
    },

    characterBoundCardOptionsHtml(character = null) {
        const info = this.activeStCard || getActiveStCardInfo();
        const currentKey = String(info.cardKey || '');
        const selectedKey = characterBoundCardKey(character);
        const options = [];
        if (currentKey) {
            options.push(`<option value="__current__" ${selectedKey === currentKey ? 'selected' : ''}>绑定到当前角色卡：${htmlValue(info.cardName || currentKey)}</option>`);
        }
        options.push(`<option value="" ${!selectedKey ? 'selected' : ''}>设为未绑定全局（所有角色卡通用）</option>`);
        if (selectedKey && selectedKey !== currentKey) {
            const owner = String(character?.boundCardName || '').trim() || selectedKey;
            options.push(`<option value="${htmlValue(selectedKey)}" selected>保持原绑定：${htmlValue(owner)}</option>`);
        }
        return options.join('');
    },

    resolveBoundCardSelection(value, existing = null) {
        const info = this.activeStCard || getActiveStCardInfo();
        const raw = String(value ?? '__current__');
        if (raw === '__current__') {
            return { boundCardKey: info.cardKey || '', boundCardName: info.cardKey ? (info.cardName || '') : '' };
        }
        if (!raw) return { boundCardKey: '', boundCardName: '' };
        const existingKey = characterBoundCardKey(existing);
        if (existingKey && existingKey === raw) {
            return { boundCardKey: existingKey, boundCardName: String(existing?.boundCardName || '').trim() };
        }
        if (info.cardKey && raw === info.cardKey) {
            return { boundCardKey: raw, boundCardName: String(info.cardName || '').trim() };
        }
        return { boundCardKey: raw, boundCardName: String(existing?.boundCardKey === raw ? existing.boundCardName || '' : '').trim() };
    },

    characterBoundLorasHtml(character) {
        const rows = (character?.boundLoras || []).map((lora, index) => `
            <div class="cps-bound-lora-row" data-index="${index}">
                <input class="cps-input cps-input-sm cps-bound-name" data-bound-field="name" value="${htmlValue(lora.name)}" placeholder="LoRA 文件名（如 style/xxx.safetensors）" aria-label="绑定 LoRA 文件名">
                <input class="cps-input cps-input-sm cps-bound-strength" type="number" step="0.05" min="0" max="10" data-bound-field="strengthModel" value="${htmlValue(lora.strengthModel)}" title="模型强度" aria-label="模型强度">
                <input class="cps-input cps-input-sm cps-bound-strength" type="number" step="0.05" min="0" max="10" data-bound-field="strengthClip" value="${htmlValue(lora.strengthClip)}" title="CLIP 强度" aria-label="CLIP 强度">
                <input class="cps-input cps-input-sm cps-bound-trigger" data-bound-field="triggerWords" value="${htmlValue(lora.triggerWords)}" placeholder="触发词（可选）" aria-label="触发词">
                <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="character-bound-lora-remove" title="移除绑定 LoRA"><i class="fa-solid fa-xmark"></i></button>
            </div>`).join('');
        return `<div class="cps-bound-lora-list" id="cps-bound-lora-list">${rows || '<div class="cps-meta cps-bound-empty" id="cps-bound-lora-empty">还没有绑定专属 LoRA。可添加角色专属 LoRA 与触发词，生成时自动启用。</div>'}</div>`;
    },

    characterGalleryHtml(character) {
        const galleryScope = this.characterGalleryScope || 'current';
        const records = this.historyRecordsForCharacter(character.id, { scope: galleryScope });
        const currentChatKey = getCurrentChatKey(this.currentStCardKey?.() || undefined);
        const scopeBar = `<div class="cps-gallery-chat-scope-bar" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;margin:0 0 8px;">
            <div class="cps-gallery-chat-scope-seg" style="display:inline-flex;gap:4px;">
                <button type="button" class="cps-btn cps-btn-xs ${galleryScope === 'current' ? 'cps-btn-primary' : 'cps-btn-ghost'}" data-action="char-gallery-chat-scope" data-value="current" aria-pressed="${galleryScope === 'current'}">当前对话</button>
                <button type="button" class="cps-btn cps-btn-xs ${galleryScope === 'all' ? 'cps-btn-primary' : 'cps-btn-ghost'}" data-action="char-gallery-chat-scope" data-value="all" aria-pressed="${galleryScope === 'all'}">全部对话</button>
            </div>
            <button type="button" class="cps-btn cps-btn-xs cps-btn-ghost" data-action="char-gallery-clear-current-chat" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-trash-can"></i>一键清空当前对话图片</button>
        </div>`;
        if (!records.length) {
            const emptyMsg = galleryScope === 'current'
                ? '当前对话下这个角色还没有归类的生图（切「全部对话」可查看历史对话存档）。'
                : '这个角色还没有归类的生图。';
            return `${scopeBar}<div class="cps-inline-empty cps-inline-empty-sm"><i class="fa-solid fa-images"></i>${emptyMsg}${currentChatKey ? '' : ''}</div>`;
        }
        return `${scopeBar}<div class="cps-role-gallery-grid">${records.map((record) => {
            const image = record.images?.[0];
            // R8.2 cross-device: prefer server diskPath; fall back to in-memory blob/thumb only when no disk file exists.
            const url = image ? (image.diskPath || this.trackUrl(image.thumbBlob || image.blob, this.wardrobeRenderUrls)) : '';
            return `<div class="cps-role-gallery-item" data-history-id="${htmlValue(record.id)}" data-character-id="${htmlValue(character.id)}" data-cps-img-action="1" title="单击高清看图 · 长按/右键快捷修改">
                <button type="button" class="cps-img-instant-del" data-cps-img-delete="1" data-history-id="${htmlValue(record.id)}" title="极速删图（5秒内可撤销）" aria-label="删除此图"><i class="fa-solid fa-xmark"></i></button>
                ${url ? `<img src="${htmlValue(url)}" alt="角色图库图片" loading="lazy">` : '<span class="cps-role-gallery-missing"><i class="fa-solid fa-image-slash"></i></span>'}
                <span class="cps-role-gallery-meta">seed ${htmlValue(record.seed)}</span>
            </div>`;
        }).join('')}</div>`;
    },

    characterDetailHtml(character) {
        const ui = this.uiState();
        const recommended = recommendedOutfitsFor(character, this.outfits);
        const partFilter = ui.activeOutfitPart || 'all';
        const filteredMixOutfits = filterOutfits(this.outfits, { category: partFilter, query: this.outfitQuery });
        const selected = this.selectedMixOutfits();
        const cover = this.characterCoverInfo(character);
        const coverUrl = cover?.diskPath || (cover?.blob ? this.trackUrl(cover.blob, this.wardrobeRenderUrls) : '');
        const galleryCount = this.historyRecordsForCharacter(character.id).length;
        const zhRef = String(character.dbZhAppearance || character.pendingZhAppearance || '').trim();
        const hasEng = Boolean(String(character.appearance || '').trim());
        const zhSourceName = String(character.sourceName || sourceTypeLabel(character.sourceType) || '数据库').trim();
        const zhRefHtml = zhRef
            ? (!hasEng
                ? `<div class="cps-db-zh-ref-card cps-field-wide">
                        <div class="cps-db-zh-ref-head">
                            <b><i class="fa-solid fa-database" aria-hidden="true"></i> 数据库中文外貌参考</b>
                            <span class="cps-meta">来源：${htmlValue(zhSourceName)}</span>
                        </div>
                        <p class="cps-db-zh-ref-text">${htmlValue(zhRef)}</p>
                        <div class="cps-db-zh-ref-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-action="character-detail-translate-zh" data-id="${htmlValue(character.id)}">✨ 一键转译为英文</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-detail-fill-zh" data-id="${htmlValue(character.id)}">⬇️ 填入上方框</button>
                        </div>
                    </div>`
                : `<details class="cps-db-zh-ref-details cps-field-wide">
                        <summary>📖 数据库中文外貌参考（来源：${htmlValue(zhSourceName)}）</summary>
                        <p>${htmlValue(zhRef)}</p>
                    </details>`)
            : '';
        const recommendedHtml = recommended.length
            ? `<div class="cps-outfit-mini-list">${recommended.map((outfit) => {
                const fullPrompt = outfitPromptText(outfit);
                const sourceBadge = buildOutfitSourceBadge(outfit, this.characters);
                const isCurrentOutfit = Boolean(character.currentOutfitId && character.currentOutfitId === outfit.id);
                return `<div class="cps-outfit-mini${isCurrentOutfit ? ' is-current-outfit' : ''}" title="${htmlValue(fullPrompt)}">
                    <div class="cps-outfit-mini-head">
                        <b class="cps-outfit-mini-title">${htmlValue(outfit.name)}</b>
                        ${isCurrentOutfit ? '<span class="cps-badge cps-badge-current">👗 当前穿着</span>' : ''}
                        <span class="cps-badge cps-badge-part">${htmlValue(outfitPartLabel(outfit.category))}</span>
                    </div>
                    ${sourceBadge ? `<span class="cps-outfit-source cps-outfit-mini-source">${htmlValue(sourceBadge)}</span>` : ''}
                    <span class="cps-meta cps-outfit-prompt">${htmlValue(truncateText(fullPrompt, 48))}</span>
                    <span class="cps-outfit-mini-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="append">追加</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="replace">替换</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs${isCurrentOutfit ? ' is-active' : ''}" data-action="outfit-set-current" data-id="${htmlValue(outfit.id)}" data-char-id="${htmlValue(character.id)}" title="设为该角色当前穿着">${isCurrentOutfit ? '✓ 当前穿着' : '👗 设为当前穿着'}</button>
                    </span>
                </div>`;
            }).join('')}</div>`
            : '<div class="cps-inline-empty cps-inline-empty-sm">这个角色还没有推荐服装，可在下方衣柜勾选服装混搭，或到「服装预设」里新建 / 提取。</div>';
        const coverButtons = `
            <div class="cps-detail-cover-actions">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-cover-zoom" data-id="${htmlValue(character.id)}" ${coverUrl ? '' : 'disabled'}><i class="fa-solid fa-expand"></i>点击放大</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-cover-upload" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-upload"></i>本地上传封面</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="character-cover-latest" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-rotate-left"></i>恢复最新生图封面</button>
            </div>`;
        return `
            <section class="cps-character-detail-page" id="cps-character-detail" data-character-id="${htmlValue(character.id)}">
                <div class="cps-detail-page-head">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-detail-back" data-action="character-back"><i class="fa-solid fa-arrow-left"></i>返回全部角色</button>
                    <div class="cps-card-heading">
                        <b>${htmlValue(character.name)}</b>
                        <span class="cps-badge cps-badge-gender">${htmlValue(genderLabel(character.gender))}</span>
                        <span class="cps-badge cps-badge-race">${htmlValue(characterRaceLabel(normalizeCharacterRace(character.raceCategory, inferCharacterRace(character))))}</span>
                        <span class="cps-badge cps-badge-style">${htmlValue(styleLabel(character.style))}</span>
                        <span class="cps-meta">来源：${htmlValue(character.sourceName || sourceTypeLabel(character.sourceType))}</span>
                    </div>
                    <div class="cps-card-head-actions cps-character-detail-actions">
                        ${character.sourceType !== 'tag' && !characterBoundCardKey(character) && (this.activeStCard || getActiveStCardInfo()).cardKey ? `<button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-bind-current" data-id="${htmlValue(character.id)}" title="将该角色一键归入当前酒馆角色卡"><i class="fa-solid fa-id-card"></i>归入当前卡</button>` : ''}
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-edit" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-pen"></i>编辑</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-style-convert" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-language"></i>转换风格</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-delete" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-trash-can"></i>删除</button>
                    </div>
                </div>
                <div class="cps-detail-subnav" role="tablist" aria-label="角色详情分区">
                    <button type="button" class="cps-detail-subnav-btn is-active" data-action="character-detail-tab" data-tab="profile">① 角色资料与外观</button>
                    <button type="button" class="cps-detail-subnav-btn" data-action="character-detail-tab" data-tab="wardrobe">② 角色与衣柜</button>
                    <button type="button" class="cps-detail-subnav-btn" data-action="character-detail-tab" data-tab="gallery">③ 角色图库 <span class="cps-filter-count">${galleryCount}</span></button>
                </div>

                <section class="cps-card cps-detail-section" data-detail-section="profile" id="cps-detail-profile">
                    <div class="cps-detail-profile-grid">
                        <div class="cps-detail-cover-col">
                            <div class="cps-detail-cover-frame" id="cps-character-cover-frame">
                                ${coverUrl ? `<img src="${htmlValue(coverUrl)}" alt="${htmlValue(character.name)} 封面" class="cps-detail-cover-img">` : `<div class="cps-gallery-placeholder cps-gallery-placeholder-char"><span class="cps-gallery-initial">${htmlValue((character.name || '?').slice(0, 1))}</span><span class="cps-gallery-summary">${htmlValue(truncateText(character.summary || character.appearance || '暂无封面', 36))}</span></div>`}
                            </div>
                            <div class="cps-detail-cover-side">
                                <div class="cps-detail-cover-brief">
                                    <b>${htmlValue(character.name)}</b>
                                    <div class="cps-detail-cover-badges">
                                        <span class="cps-badge cps-badge-gender">${htmlValue(genderLabel(character.gender))}</span>
                                        <span class="cps-badge cps-badge-style">${htmlValue(styleLabel(character.style))}</span>
                                    </div>
                                    ${character.summary ? `<p class="cps-detail-cover-summary">${htmlValue(truncateText(character.summary, 64))}</p>` : ''}
                                </div>
                                ${coverButtons}
                                <span class="cps-meta cps-detail-cover-status">${cover?.kind === 'manual' ? '当前：手动设置封面' : cover?.kind === 'history' ? '当前：图库选定封面' : cover?.kind === 'earliest' ? '当前：沿用早期生图封面' : '当前：无图占位卡面'}</span>
                            </div>
                        </div>
                        <div class="cps-detail-profile-fields">
                            <div class="cps-settings-grid cps-settings-grid-2">
                                <label class="cps-field"><span>角色名</span><input id="cps-char-detail-name" class="cps-input" type="text" value="${htmlValue(character.name)}" placeholder="例如 顾采薇"></label>
                                <label class="cps-field"><span>性别</span><select id="cps-char-detail-gender" class="cps-input cps-select">${CHARACTER_GENDERS.map((item) => `<option value="${item.id}" ${selectedValue(character.gender, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>族裔分类</span><select id="cps-char-detail-race" class="cps-input cps-select">${CHARACTER_RACE_CATEGORIES.map((item) => `<option value="${item.id}" ${selectedValue(normalizeCharacterRace(character.raceCategory, inferCharacterRace(character)), item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>题材世界观</span><select id="cps-char-detail-world-theme" class="cps-input cps-select">${CHARACTER_WORLD_THEMES.map((item) => `<option value="${item.id}" ${selectedValue(normalizeCharacterWorldTheme(character.worldTheme, inferCharacterWorldTheme(character)), item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>默认风格</span><select id="cps-char-detail-style" class="cps-input cps-select">${CHARACTER_STYLES.map((item) => `<option value="${item.id}" ${selectedValue(character.style, item.id)}>${htmlValue(item.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>来源</span><input class="cps-input" type="text" value="${htmlValue(character.sourceName || sourceTypeLabel(character.sourceType))}" readonly></label>
                                <label class="cps-field"><span>所属角色卡</span><select id="cps-char-detail-bound-card" class="cps-input cps-select">${this.characterBoundCardOptionsHtml(character)}</select></label>
                                <label class="cps-field cps-field-wide"><span>@触发别名（逗号分隔，支持英文带空格名）</span><input id="cps-char-detail-aliases" class="cps-input" type="text" value="${htmlValue((character.aliases || []).join(', '))}" placeholder="例如 采薇, Gu Caiwei, 大小姐"></label>
                                <label class="cps-field cps-field-wide"><span>一句话简介</span><input id="cps-char-detail-summary" class="cps-input" type="text" value="${htmlValue(character.summary)}" placeholder="例如 雨夜车站里遇见的长发少女"></label>
                                <label class="cps-field cps-field-wide"><span>外貌提示词（头面/五官/发质）</span><textarea id="cps-char-detail-appearance" class="cps-input" rows="4" placeholder="纯头面五官、眼褶眉睫、鼻唇、发质发色与肤质锚点（不含身材与服装）。">${htmlValue(character.appearance)}</textarea></label>
                                <label class="cps-field cps-field-wide"><span>身材提示词（身高/体型/三围）</span><textarea id="cps-char-detail-body" class="cps-input" rows="3" placeholder="纯身高骨架体型、胸腰臀比例与四肢线条（不含头面与服装）。">${htmlValue(character.body || '')}</textarea>${character.dbZhBody ? `<span class="cps-meta">中文身材参考：${htmlValue(String(character.dbZhBody).slice(0, 140))}</span>` : ''}</label>
                                ${zhRefHtml}
                            </div>
                            <div class="cps-detail-block cps-detail-bound-loras">
                                <div class="cps-detail-block-head">
                                    <b>绑定专属 LoRA / 触发词</b>
                                    <span class="cps-detail-actions">
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-bound-lora-add"><i class="fa-solid fa-plus"></i>添加 LoRA</button>
                                    </span>
                                </div>
                                <label class="cps-check"><input type="checkbox" id="cps-char-auto-lora" ${checkbox(character.autoApplyBoundLoras)}><span>写入该角色时自动启用绑定 LoRA</span></label>
                                ${this.characterBoundLorasHtml(character)}
                            </div>
                            <div class="cps-detail-block cps-detail-faceid">
                                <div class="cps-detail-block-head">
                                    <b>人脸 / 身份参考图（IP-Adapter / FaceID）</b>
                                    <span class="cps-detail-actions">
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-ref-upload" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-upload"></i>上传参考图</button>
                                        ${(character.refImageBlob || character.refImageThumbBlob) ? `<button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="character-ref-clear" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-xmark"></i>清除</button>` : ''}
                                    </span>
                                </div>
                                ${(character.refImageThumbBlob || character.refImageBlob) ? `<div class="cps-ref-preview-row"><img class="cps-ref-thumb" src="${this.trackUrl(character.refImageThumbBlob || character.refImageBlob, this.wardrobeRenderUrls)}" alt="参考图"><span class="cps-meta">已绑定参考图 · 出图时若工作流含 %ref_image% 将自动上传并注入以下参数</span></div>` : '<span class="cps-meta">未绑定参考图。上传清晰正脸或角色三视图后，配合含 %ref_image% 占位符的工作流可保持人物一致性。</span>'}
                                <div class="cps-settings-grid cps-settings-grid-3" style="margin-top:8px">
                                    <label class="cps-field"><span>参考权重</span><input id="cps-char-ref-weight" class="cps-input cps-input-sm" type="number" step="0.05" min="0" max="2" value="${htmlValue(character.refWeight ?? 0.85)}"></label>
                                    <label class="cps-field"><span>FaceID 权重</span><input id="cps-char-ref-weight-faceid" class="cps-input cps-input-sm" type="number" step="0.05" min="0" max="2" value="${htmlValue(character.refWeightFaceId ?? 1.0)}"></label>
                                    <label class="cps-field"><span>权重类型</span><select id="cps-char-ref-weight-type" class="cps-input cps-select cps-input-sm">${['style and composition', 'linear', 'ease in', 'ease out', 'ease in-out', 'strong style transfer', 'composition'].map((wt) => `<option value="${wt}" ${selectedValue(character.refWeightType || 'style and composition', wt)}>${wt}</option>`).join('')}</select></label>
                                    <label class="cps-field"><span>生效起点 (Start)</span><input id="cps-char-ref-start-at" class="cps-input cps-input-sm" type="number" step="0.05" min="0" max="1" value="${htmlValue(character.refStartAt ?? 0.0)}"></label>
                                    <label class="cps-field"><span>生效终点 (End)</span><input id="cps-char-ref-end-at" class="cps-input cps-input-sm" type="number" step="0.05" min="0" max="1" value="${htmlValue(character.refEndAt ?? 1.0)}"></label>
                                </div>
                            </div>
                            <div class="cps-detail-block">
                                <div class="cps-detail-block-head">
                                    <b>外貌与身材</b><span class="cps-meta">仅五官 / 发型 / 瞳色 / 体型 / 肤色，不含服装</span>
                                    <span class="cps-detail-actions">
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-write-appearance" data-id="${htmlValue(character.id)}" data-mode="append">仅写入外貌（追加）</button>
                                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-write-appearance" data-id="${htmlValue(character.id)}" data-mode="replace">仅写入外貌（替换）</button>
                                    </span>
                                </div>
                                <p class="cps-appearance-text">${htmlValue(character.appearance || '（还没有外貌描述）')}</p>
                                ${character.summary ? `<p class="cps-meta">简介：${htmlValue(character.summary)}</p>` : ''}
                                <div class="cps-form-actions cps-form-actions-left">
                                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-profile-save" data-id="${htmlValue(character.id)}"><i class="fa-solid fa-floppy-disk"></i>保存角色资料</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="cps-card cps-detail-section" data-detail-section="wardrobe" id="cps-detail-wardrobe">
                    <div class="cps-detail-block cps-detail-recommended">
                        <div class="cps-detail-block-head">
                            <b>推荐服装（角色自带）</b><span class="cps-meta">${recommended.length} 件</span>
                            <span class="cps-detail-actions">
                                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="character-write-recommended" data-id="${htmlValue(character.id)}" data-mode="append">角色 + 推荐装（追加）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="character-write-recommended" data-id="${htmlValue(character.id)}" data-mode="replace">角色 + 推荐装（替换）</button>
                            </span>
                        </div>
                        ${recommendedHtml}
                    </div>
                    <div class="cps-detail-block cps-detail-mix">
                        <div class="cps-detail-block-head">
                            <b>所有服装（衣柜混搭）</b><span class="cps-meta">已选 ${selected.length} 件</span>
                            <span class="cps-detail-actions">
                                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-combine-write" data-mode="append" data-with-character="1">外貌 + 混搭写入（追加）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-combine-write" data-mode="replace" data-with-character="1">外貌 + 混搭写入（替换）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-mix-clear">清空混搭</button>
                            </span>
                        </div>
                        <div class="cps-part-chips">${this.partChipsHtml(partFilter, 'outfit-part-filter', this.outfits)}</div>
                        <div class="cps-searchbox-row cps-detail-mix-search">
                            <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-outfit-search" class="cps-input" type="search" placeholder="搜索服装名称 / 描述 / 来源角色" value="${htmlValue(this.outfitQuery)}" autocomplete="off"></div>
                            <span class="cps-meta" id="cps-detail-outfit-count">${filteredMixOutfits.length} / ${this.outfits.length} 件</span>
                        </div>
                        ${this.mixPreviewHtml({ character })}
                        <div class="cps-outfit-list cps-gallery-grid cps-gallery-grid-sm" id="cps-outfit-closet-list">${this.outfitClosetListHtml({ outfits: filteredMixOutfits })}</div>
                    </div>
                </section>

                <section class="cps-card cps-detail-section" data-detail-section="gallery" id="cps-detail-gallery">
                    <div class="cps-detail-block-head">
                        <b>角色图库（历史相册）</b><span class="cps-meta">${galleryCount} 张 · 与总图库共享同一张原图，点击查看大图与操作</span>
                    </div>
                    ${this.characterGalleryHtml(character)}
                </section>
            </section>`;
    },

    outfitPageHtml() {
        const rawTab = this.uiState().outfitSourceTab;
        const sourceTab = ['closet', 'combos', 'library'].includes(rawTab) ? rawTab : 'closet';
        const selectedCount = this.mixOutfitIds.size;
        const contentHtml = sourceTab === 'closet'
            ? this.outfitClosetPageHtml()
            : sourceTab === 'combos'
                ? this.outfitCombosPageHtml()
                : this.libraryOutfitPageHtml();
        return `
            <div class="cps-wardrobe-inner">
                <div class="cps-wardrobe-toolbar cps-outfit-toolbar">
                    <div class="cps-outfit-source-tabs" role="tablist" aria-label="服装来源页签">
                        <button type="button" class="cps-source-tab ${sourceTab === 'closet' ? 'is-active' : ''}" role="tab" aria-selected="${sourceTab === 'closet'}" data-action="outfit-source-tab" data-tab="closet"><i class="fa-solid fa-shirt" aria-hidden="true"></i><span class="cps-wardrobe-src-full">提取与自建衣柜</span><span class="cps-wardrobe-src-short">自建衣柜</span></button>
                        <button type="button" class="cps-source-tab ${sourceTab === 'combos' ? 'is-active' : ''}" role="tab" aria-selected="${sourceTab === 'combos'}" data-action="outfit-source-tab" data-tab="combos"><i class="fa-solid fa-suitcase-rolling" aria-hidden="true"></i><span class="cps-wardrobe-src-full">服装搭配 (${(this.outfitCombos || []).length})</span><span class="cps-wardrobe-src-short">服装搭配</span></button>
                        <button type="button" class="cps-source-tab ${sourceTab === 'library' ? 'is-active' : ''}" role="tab" aria-selected="${sourceTab === 'library'}" data-action="outfit-source-tab" data-tab="library"><i class="fa-solid fa-book" aria-hidden="true"></i><span class="cps-wardrobe-src-full">标签库服饰（只读）</span><span class="cps-wardrobe-src-short">标签库</span></button>
                    </div>
                    <div class="cps-wardrobe-tool-actions ${sourceTab === 'closet' ? 'cps-outfit-closet-actions' : ''}">
                        ${sourceTab === 'closet' ? `<button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-new"><i class="fa-solid fa-plus" aria-hidden="true"></i><span class="cps-wardrobe-btn-full">新建服装</span><span class="cps-wardrobe-btn-short">新建</span></button>` : ''}
                        ${sourceTab === 'combos' ? `<button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-combo-new"><i class="fa-solid fa-plus" aria-hidden="true"></i>新建服装搭配</button>` : ''}
                        ${sourceTab === 'closet' ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-smart-classify" title="根据服装名称与提示词一键本地智能归类（含 NSFW / 情趣 识别）"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span class="cps-wardrobe-btn-full">一键智能归类</span><span class="cps-wardrobe-btn-short">归类</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-outfit-delete-selected" data-action="outfit-delete-selected" ${selectedCount ? '' : 'disabled'} title="删除服装卡片左上角已勾选的服装"><i class="fa-solid fa-square-check" aria-hidden="true"></i><span class="cps-wardrobe-btn-full">删除选中 (${selectedCount})</span><span class="cps-wardrobe-btn-short">删选(${selectedCount})</span></button>
                        <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="outfit-clear-all" ${this.outfits.length ? '' : 'disabled'} title="清空衣柜：不会影响只读的标签库服饰"><i class="fa-solid fa-trash-can" aria-hidden="true"></i><span class="cps-wardrobe-btn-full">一键清空衣柜</span><span class="cps-wardrobe-btn-short">清空</span></button>` : ''}
                        ${sourceTab === 'combos' ? `<button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="outfit-combo-clear-all" ${(this.outfitCombos || []).length ? '' : 'disabled'} title="一键清空全部服装搭配预设"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>清空全部搭配</button>` : ''}
                    </div>
                </div>
                ${contentHtml}
            </div>`;
    },

    openWardrobeOutfitComboManager() {
        setUiState({ activeTab: 'wardrobe', wardrobeTab: 'outfits', wardrobeAssetTab: 'outfits', wardrobeAssetsCollapsed: false, outfitSourceTab: 'combos' });
        if (typeof this.switchTab === 'function') this.switchTab('wardrobe', { persist: true });
        this.renderWardrobe();
    },

    openWardrobeSceneManager() {
        setUiState({ activeTab: 'wardrobe', wardrobeTab: 'scenes', wardrobeAssetTab: 'scenes', wardrobeAssetsCollapsed: false });
        if (typeof this.switchTab === 'function') this.switchTab('wardrobe', { persist: true });
        this.renderWardrobe();
    },

    presetCoverUrl(record) {
        const blob = record?.coverThumbBlob || record?.coverBlob || null;
        if (!blob) return '';
        return getStableBlobUrl(blob);
    },

    presetPagerHtml(bucket, total, page, pageSize = 24) {
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        if (totalPages <= 1) return '';
        return `<div class="cps-pager">
            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="preset-page" data-bucket="${bucket}" data-page="${Math.max(1, page - 1)}" ${page <= 1 ? 'disabled' : ''}>上一页</button>
            <span class="cps-meta">第 ${page} / ${totalPages} 页 · 共 ${total} 条（每页 ${pageSize} 条）</span>
            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="preset-page" data-bucket="${bucket}" data-page="${Math.min(totalPages, page + 1)}" ${page >= totalPages ? 'disabled' : ''}>下一页</button>
        </div>`;
    },

    presetSelectedSet(kind) {
        if (!this.selectedPresetIds) this.selectedPresetIds = {};
        if (!(this.selectedPresetIds[kind] instanceof Set)) this.selectedPresetIds[kind] = new Set();
        return this.selectedPresetIds[kind];
    },

    presetSelectionTrayHtml(kind, items = []) {
        const set = this.presetSelectedSet(kind);
        const selected = (items || []).filter((item) => set.has(item.id));
        if (!selected.length) return '';
        const label = kind === 'pose' ? '表情动作' : kind === 'scene' ? '场景预设' : kind === 'outfitCombo' ? '服装搭配' : '完整搭配';
        const writeButtonsHtml = kind === 'outfitCombo'
            ? `<button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="preset-batch-write" data-kind="outfitCombo" data-mode="append">合成写入服装槽</button><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="preset-batch-write" data-kind="outfitCombo" data-mode="replace">替换服装槽</button>`
            : (kind === 'pose' || kind === 'scene')
                ? `<button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="preset-batch-write" data-kind="${htmlValue(kind)}" data-mode="append">合成写入剧情槽</button><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="preset-batch-write" data-kind="${htmlValue(kind)}" data-mode="replace">替换剧情槽</button>`
                : `<button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="preset-batch-write" data-kind="fullCombo" data-mode="append">写入工作台</button><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="preset-batch-write" data-kind="fullCombo" data-mode="replace">替换工作台</button>`;
        const catDefs = kind === 'pose'
            ? POSE_CATEGORY_DEFS
            : (kind === 'scene'
                ? SCENE_CATEGORY_DEFS
                : (kind === 'outfitCombo' ? OUTFIT_COMBO_CATEGORIES : []));
        const recatHtml = catDefs.length
            ? `<span class="cps-batch-recat-group">
                    <select class="cps-input cps-select cps-select-sm cps-batch-cat-select" data-batch-cat-kind="${htmlValue(kind)}" aria-label="选择目标子分类">
                        ${catDefs.map((c) => `<option value="${htmlValue(c.id)}">${htmlValue(c.label)}</option>`).join('')}
                    </select>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="preset-batch-recat" data-kind="${htmlValue(kind)}"><i class="fa-solid fa-tags" aria-hidden="true"></i>改分类</button>
                </span>`
            : '';
        return `
            <div class="cps-mix-tray cps-preset-select-tray">
                <span class="cps-mix-tray-title"><i class="fa-solid fa-check-double"></i>已选 ${selected.length} 项${label}：${selected.map((it) => `<span class="cps-mix-tag">${htmlValue(it.name)}<button type="button" data-action="preset-select-toggle" data-kind="${htmlValue(kind)}" data-id="${htmlValue(it.id)}" title="取消选中">×</button></span>`).join('')}</span>
                <span class="cps-mix-tray-actions">
                    ${writeButtonsHtml}
                    ${recatHtml}
                    <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="preset-batch-delete" data-kind="${htmlValue(kind)}">批量删除 (${selected.length})</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="preset-select-clear" data-kind="${htmlValue(kind)}">清空选择</button>
                </span>
            </div>`;
    },

    assetsSelectionTrayHtml() {
        const outfitSet = this.mixOutfitIds instanceof Set ? this.mixOutfitIds : new Set();
        const outfits = (this.outfits || []).filter((o) => outfitSet.has(o.id));
        const outfitCombos = (this.outfitCombos || []).filter((c) => this.presetSelectedSet('outfitCombo').has(c.id));
        const poses = (this.posePresets || []).filter((p) => this.presetSelectedSet('pose').has(p.id));
        const scenes = (this.scenePresets || []).filter((s) => this.presetSelectedSet('scene').has(s.id));
        const fullCombos = (this.fullCombos || []).filter((f) => this.presetSelectedSet('fullCombo').has(f.id));
        const total = outfits.length + outfitCombos.length + poses.length + scenes.length + fullCombos.length;
        if (!total) return '';
        const capsule = (kindShort, name, attrs) => `<span class="cps-mix-tag"><em class="cps-mix-kind">${kindShort}</em>${htmlValue(name)}<button type="button" ${attrs} title="取消选中" aria-label="取消选中 ${htmlValue(name)}">×</button></span>`;
        const tagsHtml = [
            ...outfits.map((o) => capsule('服装', o.name, `data-action="outfit-mix-toggle" data-id="${htmlValue(o.id)}"`)),
            ...outfitCombos.map((c) => capsule('搭配', c.name, `data-action="preset-select-toggle" data-kind="outfitCombo" data-id="${htmlValue(c.id)}"`)),
            ...poses.map((p) => capsule('动作', p.name, `data-action="preset-select-toggle" data-kind="pose" data-id="${htmlValue(p.id)}"`)),
            ...scenes.map((s) => capsule('场景', s.name, `data-action="preset-select-toggle" data-kind="scene" data-id="${htmlValue(s.id)}"`)),
            ...fullCombos.map((f) => capsule('完整', f.name, `data-action="preset-select-toggle" data-kind="fullCombo" data-id="${htmlValue(f.id)}"`)),
        ].join('');
        const ui = this.uiState();
        const assetTab = ['outfits', 'poses', 'scenes', 'fullCombos'].includes(ui.wardrobeAssetTab) ? ui.wardrobeAssetTab : 'outfits';
        const outfitSourceTab = ['closet', 'combos', 'library'].includes(ui.outfitSourceTab) ? ui.outfitSourceTab : 'closet';
        const recatHtml = (kind, defs) => `<span class="cps-batch-recat-group">
                <select class="cps-input cps-select cps-select-sm cps-batch-cat-select" data-batch-cat-kind="${htmlValue(kind)}" aria-label="选择目标子分类">
                    ${defs.map((c) => `<option value="${htmlValue(c.id)}">${htmlValue(c.label)}</option>`).join('')}
                </select>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="preset-batch-recat" data-kind="${htmlValue(kind)}"><i class="fa-solid fa-tags" aria-hidden="true"></i>改分类</button>
            </span>`;
        const presetDeleteBtn = (kind, count) => `<button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="preset-batch-delete" data-kind="${htmlValue(kind)}">批量删除 (${count})</button>`;
        let manageHtml = '';
        if (assetTab === 'poses' && poses.length) {
            manageHtml = recatHtml('pose', POSE_CATEGORY_DEFS) + presetDeleteBtn('pose', poses.length);
        } else if (assetTab === 'scenes' && scenes.length) {
            manageHtml = recatHtml('scene', SCENE_CATEGORY_DEFS) + presetDeleteBtn('scene', scenes.length);
        } else if (assetTab === 'outfits' && outfitSourceTab === 'combos' && outfitCombos.length) {
            manageHtml = recatHtml('outfitCombo', OUTFIT_COMBO_CATEGORIES) + presetDeleteBtn('outfitCombo', outfitCombos.length);
        } else if (assetTab === 'outfits' && outfitSourceTab === 'closet' && outfits.length) {
            manageHtml = `<button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-save-set"><i class="fa-solid fa-floppy-disk" aria-hidden="true"></i>存为套装</button><button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="outfit-delete-selected">批量删除 (${outfits.length})</button>`;
        } else if (assetTab === 'fullCombos' && fullCombos.length) {
            manageHtml = presetDeleteBtn('fullCombo', fullCombos.length);
        }
        return `
            <div class="cps-mix-tray cps-assets-selection-tray" id="cps-assets-selection-tray">
                <span class="cps-mix-tray-title"><i class="fa-solid fa-check-double" aria-hidden="true"></i>已选 ${total} 项：${tagsHtml}</span>
                <span class="cps-mix-tray-actions">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="wardrobe-bundle-write" data-mode="append">全部写入工作台</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="wardrobe-bundle-write" data-mode="replace">全部替换</button>
                    ${manageHtml}
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="assets-selection-clear">清空已选</button>
                </span>
            </div>`;
    },

    async smartClassifyCharacterRacesFlow() {
        const list = this.characters || [];
        if (!list.length) {
            toast('角色库为空，没有可归类的角色。', 'info');
            return;
        }
        const updates = [];
        for (const character of list) {
            const current = normalizeCharacterRace(character.raceCategory, 'other');
            const inferred = inferCharacterRace({ ...character, raceCategory: '' });
            if (inferred !== current) {
                updates.push(normalizeCharacter({ ...character, raceCategory: inferred, updatedAt: new Date().toISOString() }));
            }
        }
        if (!updates.length) {
            toast(`当前 ${list.length} 个角色的族裔分类均已准确，无需调整。`, 'info');
            return;
        }
        const ok = await confirmDialog({
            title: '智能归类角色族裔',
            message: `本地关键词分析检测到 ${updates.length} / ${list.length} 个角色可更新族裔分类（8 大族裔，0 AI 耗时，不改动外貌、服装与绑定关系）。确认批量更新吗？`,
            confirmText: `确认归类 (${updates.length})`,
        });
        if (!ok) return;
        await saveCharacters(updates);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已智能归类 ${updates.length} 个角色的族裔。`, 'success');
    },

    async smartClassifyOutfitsFlow() {
        const list = this.outfits || [];
        if (!list.length) {
            toast('衣柜里还没有服装单品。', 'info');
            return;
        }
        const updates = [];
        for (const outfit of list) {
            const nextCat = classifyOutfitPart(`${outfit.name || ''} ${outfit.prompt || ''}`);
            if (nextCat && nextCat !== 'other' && nextCat !== outfit.category) {
                updates.push({ ...outfit, category: nextCat, updatedAt: Date.now() });
            }
        }
        if (!updates.length) {
            toast(`当前 ${list.length} 件服装部位分类均已准确，无需调整。`, 'info');
            return;
        }
        const ok = await confirmDialog({
            title: '一键智能归类服装单品',
            message: `本地关键词分析检测到 ${updates.length} / ${list.length} 件服装可更新更精准的部位分类（含 NSFW / 情趣 识别，0 AI 耗时，不改动提示词与封面）。确认批量更新吗？`,
            confirmText: `确认归类 (${updates.length})`,
        });
        if (!ok) return;
        for (const rec of updates) await saveOutfit(rec);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已智能重新归类 ${updates.length} 件服装。`, 'success');
    },

    async smartClassifyOutfitCombosFlow() {
        const list = this.outfitCombos || [];
        if (!list.length) {
            toast('还没有服装搭配预设。', 'info');
            return;
        }
        const updates = [];
        for (const combo of list) {
            const currentCat = inferOutfitComboCategory(combo);
            const nextCat = inferOutfitComboCategory({ ...combo, category: '' });
            if (nextCat !== currentCat) {
                updates.push({ ...combo, category: nextCat, updatedAt: Date.now() });
            }
        }
        if (!updates.length) {
            toast(`当前 ${list.length} 套服装搭配分类均已准确，无需调整。`, 'info');
            return;
        }
        const ok = await confirmDialog({
            title: '一键智能归类服装搭配',
            message: `本地关键词分析检测到 ${updates.length} / ${list.length} 套服装搭配可更新为更精准的分类（现代常服 / 古风仙侠 / 校园制服 / 职场 OL / 礼服华服 / 居家泳装 / 奇幻战甲 / 情趣分类，0 AI 耗时，不改动提示词与封面）。确认批量更新吗？`,
            confirmText: `确认归类 (${updates.length})`,
        });
        if (!ok) return;
        for (const rec of updates) await saveOutfitCombo(rec);
        await this.reloadOutfitCombos();
        this.renderWardrobe();
        toast(`已智能重新归类 ${updates.length} 套服装搭配。`, 'success');
    },

    async smartClassifyPresetsFlow(kind) {
        const isPose = kind === 'pose';
        const list = isPose ? (this.posePresets || []) : (this.scenePresets || []);
        const label = isPose ? '表情动作' : '场景预设';
        if (!list.length) {
            toast(`当前没有可归类的${label}。`, 'info');
            return;
        }
        const updates = [];
        for (const item of list) {
            const nextCat = isPose ? inferPoseCategory(item) : inferSceneCategory(item);
            if (isPose) {
                const nextScope = inferPoseActorScope({ ...item, category: nextCat, actorScope: '' });
                if ((nextCat && nextCat !== item.category) || nextScope !== item.actorScope) {
                    updates.push({ ...item, category: nextCat || item.category, actorScope: nextScope, updatedAt: Date.now() });
                }
            } else if (nextCat && nextCat !== item.category) {
                updates.push({ ...item, category: nextCat, updatedAt: Date.now() });
            }
        }
        if (!updates.length) {
            toast(`当前 ${list.length} 条${label}${isPose ? '分类与单/多人定位' : '分类'}均已准确，无需调整。`, 'info');
            return;
        }
        const ok = await confirmDialog({
            title: `一键智能归类${label}`,
            message: `本地关键词分析检测到 ${updates.length} / ${list.length} 条${label}可更新${isPose ? '子分类与单/多人定位' : '更精准的子分类'}（0 AI 耗时，不改动提示词与封面）。确认批量更新吗？`,
            confirmText: `确认归类 (${updates.length})`,
        });
        if (!ok) return;
        for (const rec of updates) {
            if (isPose) await savePosePreset(rec);
            else await saveScenePreset(rec);
        }
        if (isPose) await this.reloadPosePresets();
        else await this.reloadScenePresets();
        this.renderWardrobe();
        toast(`已智能重新归类 ${updates.length} 条${label}。`, 'success');
    },

    async presetBatchRecatFlow(kind, targetCategory) {
        if (kind === 'outfitCombo') {
            const targetDef = OUTFIT_COMBO_CATEGORIES.find((c) => c.id === targetCategory);
            if (!targetDef) return;
            const set = this.presetSelectedSet('outfitCombo');
            const picked = (this.outfitCombos || []).filter((item) => set.has(item.id));
            if (!picked.length) return;
            for (const item of picked) {
                await saveOutfitCombo({ ...item, category: targetCategory, updatedAt: Date.now() });
            }
            set.clear();
            await this.reloadOutfitCombos();
            this.renderWardrobe();
            toast(`已将 ${picked.length} 条服装搭配移入「${targetDef.label}」。`, 'success');
            return;
        }
        const isPose = kind === 'pose';
        const validIds = (isPose ? POSE_CATEGORY_DEFS : SCENE_CATEGORY_DEFS).map((c) => c.id);
        if (!validIds.includes(targetCategory)) return;
        const set = this.presetSelectedSet(kind);
        const list = isPose ? (this.posePresets || []) : (this.scenePresets || []);
        const picked = list.filter((item) => set.has(item.id));
        if (!picked.length) return;
        const catLabel = (isPose ? POSE_CATEGORY_DEFS : SCENE_CATEGORY_DEFS).find((c) => c.id === targetCategory)?.label || targetCategory;
        for (const item of picked) {
            const rec = { ...item, category: targetCategory, updatedAt: Date.now() };
            if (isPose) await savePosePreset(rec);
            else await saveScenePreset(rec);
        }
        set.clear();
        if (isPose) await this.reloadPosePresets();
        else await this.reloadScenePresets();
        this.renderWardrobe();
        toast(`已将 ${picked.length} 条移入「${catLabel}」。`, 'success');
    },

    presetVisualCardHtml({ kind, record, badge, previewText, writeAction, editAction, deleteAction, placeholderIcon = 'fa-image' }) {
        const coverUrl = this.presetCoverUrl(record);
        const hasCover = Boolean(coverUrl);
        const bilingual = enforceBilingualAliases(record.aliases || [], record.name || '');
        const aliases = bilingual.length ? bilingual : [record.name].filter(Boolean);
        const aliasHint = aliases.slice(0, 2).map((a) => `@${a}`).join(' ');
        const selected = this.presetSelectedSet(kind).has(record.id);
        const pKey = `${kind}:${record.id}`;
        if (!(this.expandedPresetPreviewKeys instanceof Set)) this.expandedPresetPreviewKeys = new Set();
        const promptOpen = this.expandedPresetPreviewKeys.has(pKey);
        const cardTitle = [record.name, badge, aliasHint, previewText].filter(Boolean).join(' · ');
        return `
            <article class="cps-outfit-card cps-gallery-card cps-preset-visual-card ${selected ? 'is-selected' : ''} ${promptOpen ? 'is-prompt-open' : ''}" data-preset-kind="${htmlValue(kind)}" data-preset-id="${htmlValue(record.id)}" title="${htmlValue(cardTitle)}">
                <div class="cps-gallery-cover-wrap">
                    <button type="button" class="cps-gallery-cover cps-preset-visual-cover ${hasCover ? 'has-image' : ''}" data-preset-cover-tap="${htmlValue(pKey)}" ${hasCover ? 'data-cps-img-tap="1"' : `data-action="preset-prompt-preview" data-kind="${htmlValue(kind)}" data-id="${htmlValue(record.id)}"`} title="${htmlValue(cardTitle)}">
                        ${hasCover
                            ? `<img class="cps-gallery-img" src="${coverUrl}" alt="${htmlValue(record.name)}" loading="lazy" decoding="async">`
                            : `<span class="cps-gallery-placeholder cps-gallery-placeholder-outfit"><i class="fa-solid ${placeholderIcon}" aria-hidden="true"></i></span>`}
                        <span class="cps-card-owner cps-card-bottom-badge">${htmlValue(badge)}</span>
                        <span class="cps-gallery-overlay cps-outfit-overlay">
                            <span class="cps-outfit-prompt cps-outfit-overlay-name" title="${htmlValue(record.name)}">${htmlValue(record.name)}</span>
                            <span class="cps-gallery-stats cps-preset-alias-line">${htmlValue(aliasHint)}</span>
                        </span>
                    </button>
                    <button type="button" class="cps-outfit-select cps-card-select-box" data-action="preset-select-toggle" data-kind="${htmlValue(kind)}" data-id="${htmlValue(record.id)}" aria-pressed="${selected ? 'true' : 'false'}" title="${selected ? '取消选中' : '勾选多选'}"><i class="${selected ? 'fa-solid fa-check' : 'fa-regular fa-square'}"></i></button>
                    <div class="cps-outfit-cover-actions">
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="${editAction}" data-id="${htmlValue(record.id)}" title="编辑" aria-label="编辑"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="${deleteAction}" data-id="${htmlValue(record.id)}" title="删除" aria-label="删除"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>
                ${promptOpen ? `<div class="cps-outfit-prompt-full" data-preset-preview-panel="${htmlValue(pKey)}">
                    <div class="cps-meta cps-preset-preview-alias">${htmlValue(aliasHint)}</div>
                    <div class="cps-outfit-prompt-full-text">${htmlValue(previewText || '（空）')}</div>
                    <div class="cps-outfit-prompt-full-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="preset-prompt-copy" data-kind="${htmlValue(kind)}" data-id="${htmlValue(record.id)}"><i class="fa-solid fa-copy"></i>一键复制</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="preset-prompt-preview" data-kind="${htmlValue(kind)}" data-id="${htmlValue(record.id)}">收起</button>
                    </div>
                </div>` : ''}
                <div class="cps-outfit-card-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="${writeAction}" data-id="${htmlValue(record.id)}" data-mode="append" title="追加写入目标槽位"><i class="fa-solid fa-file-import" aria-hidden="true"></i>写入</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="${writeAction}" data-id="${htmlValue(record.id)}" data-mode="replace" title="替换目标槽位"><i class="fa-solid fa-rotate" aria-hidden="true"></i>替换</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="preset-prompt-preview" data-kind="${htmlValue(kind)}" data-id="${htmlValue(record.id)}" title="预览完整提示词" aria-expanded="${promptOpen ? 'true' : 'false'}"><i class="fa-solid fa-eye" aria-hidden="true"></i>预览</button>
                </div>
            </article>`;
    },

    bindPresetVisualCardGestures(rootEl) {
        if (!rootEl) return;
        const grid = rootEl.querySelector('.cps-preset-visual-grid');
        if (!grid) return;
        bindUnifiedImageGestures(grid, {
            selector: '.cps-preset-visual-cover.has-image',
            onTap: (el) => {
                const raw = String(el.dataset.presetCoverTap || '');
                const [kind, id] = raw.split(':');
                const pool = kind === 'outfitCombo' ? this.outfitCombos
                    : kind === 'pose' ? this.posePresets
                        : kind === 'scene' ? this.scenePresets
                            : kind === 'fullCombo' ? this.fullCombos
                                : [];
                const rec = (pool || []).find((x) => x.id === id);
                if (!rec || (!rec.coverBlob && !rec.coverThumbBlob)) return;
                const previewText = this.presetPromptTextByKind?.(kind, id, { raw: true }) || '';
                this.openUnifiedLightbox({
                    items: [{
                        blob: rec.coverBlob || rec.coverThumbBlob,
                        title: rec.name,
                        caption: `${rec.name} · 预设封面`,
                        positive: previewText,
                    }],
                    index: 0,
                });
            },
        });
    },

    bindPresetSearchInputs(rootEl) {
        if (!rootEl) return;
        const bind = (selector, prop, pageBucket, wrapSelector, gridMethod) => {
            const el = rootEl.querySelector(selector);
            if (!el) return;
            let timer = null;
            el.addEventListener('input', () => {
                this[prop] = el.value || '';
                if (this.presetPages) this.presetPages[pageBucket] = 1;
                if (timer) clearTimeout(timer);
                timer = setTimeout(() => {
                    timer = null;
                    const gridWrap = rootEl.querySelector(wrapSelector) || this.root?.querySelector(wrapSelector);
                    if (gridWrap && typeof this[gridMethod] === 'function') {
                        gridWrap.innerHTML = this[gridMethod]();
                        this.bindPresetVisualCardGestures(gridWrap);
                    }
                }, 160);
            });
        };
        bind('#cps-pose-search', 'poseQuery', 'poses', '#cps-pose-grid-wrap', 'posePresetsGridHtml');
        bind('#cps-scene-search', 'sceneQuery', 'scenes', '#cps-scene-grid-wrap', 'scenePresetsGridHtml');
        bind('#cps-fullcombo-search', 'fullComboQuery', 'fullCombos', '#cps-fullcombo-grid-wrap', 'fullCombosGridHtml');
    },

    outfitCombosPageHtml() {
        const all = [...(this.outfitCombos || [])].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        const validIds = ['all', ...OUTFIT_COMBO_CATEGORIES.map((c) => c.id)];
        const activeCat = validIds.includes(this.outfitComboCatFilter) ? this.outfitComboCatFilter : 'all';
        const catLabelMap = Object.fromEntries(OUTFIT_COMBO_CATEGORIES.map((c) => [c.id, c.label]));
        const list = all.filter((combo) => activeCat === 'all' || inferOutfitComboCategory(combo) === activeCat);
        const pageSize = 24;
        const page = Math.max(1, Math.min(Math.max(1, Math.ceil(list.length / pageSize)), this.presetPages?.outfitCombos || 1));
        const slice = list.slice((page - 1) * pageSize, page * pageSize);
        const cards = slice.length
            ? slice.map((combo) => {
                const catId = inferOutfitComboCategory(combo);
                return this.presetVisualCardHtml({
                    kind: 'outfitCombo',
                    record: combo,
                    badge: `${catLabelMap[catId] || '现代常服'} · ${String(combo.style || 'moss').toUpperCase()}`,
                    previewText: String(combo.prompt || '').trim(),
                    writeAction: 'outfit-combo-write',
                    writeLabel: '写入服装槽',
                    editAction: 'outfit-combo-edit',
                    deleteAction: 'outfit-combo-delete',
                    placeholderIcon: 'fa-suitcase-rolling',
                });
            }).join('')
            : `<div class="cps-inline-empty">${all.length ? '当前分类下没有服装搭配预设，可切换上方分类筛选查看。' : '还没有服装搭配预设。点击「新建服装搭配」，自由组合衣柜单品、标签库 Tag 与手写补充。'}</div>`;
        const catDefs = [{ id: 'all', label: '全部' }, ...OUTFIT_COMBO_CATEGORIES];
        return `
            <div class="cps-combo-toolbar">
                <div class="cps-combo-toolbar-row">
                    <div class="cps-filter-chips">
                        ${catDefs.map((c) => this.filterChip(c.label, c.id, activeCat === c.id, 'outfit-combo-cat-filter', { extraClass: OUTFIT_COMBO_NSFW_IDS.includes(c.id) ? 'is-nsfw' : '' })).join('')}
                    </div>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-combo-classify-btn" data-action="outfit-combo-smart-classify" title="根据搭配名称与提示词一键本地智能归类"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>一键智能归类</button>
                </div>
                <span class="cps-meta cps-combo-toolbar-meta">共 ${list.length}${activeCat !== 'all' ? ` / ${all.length}` : ''} 套服装搭配预设 · 自动注册为 @名称，支持封面预览与跨设备 JSON 导入导出</span>
            </div>
            <div class="cps-preset-visual-grid cps-gallery-grid">${cards}</div>
            ${this.presetPagerHtml('outfitCombos', list.length, page, pageSize)}`;
    },

    posePresetsGridHtml() {
        const catLabels = Object.fromEntries(POSE_CATEGORY_DEFS.map((c) => [c.id, c.label]));
        const scopeLabels = { solo: '单人', duo: '双人', multi: '多人' };
        const activeCat = this.poseCategoryFilter || 'all';
        const activeScope = this.poseActorScopeFilter || 'all';
        const q = String(this.poseQuery || '').trim().toLowerCase();
        const all = [...(this.posePresets || [])].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        const filtered = all.filter((p) => {
            const cat = inferPoseCategory(p);
            if (activeCat !== 'all' && cat !== activeCat) return false;
            const scope = inferPoseParticipantScope(p);
            if (activeScope !== 'all' && scope !== activeScope) return false;
            if (!q) return true;
            return `${p.name} ${(p.aliases || []).join(' ')} ${p.prompt}`.toLowerCase().includes(q);
        });
        const pageSize = 24;
        const page = Math.max(1, Math.min(Math.max(1, Math.ceil(filtered.length / pageSize)), this.presetPages?.poses || 1));
        const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
        const cards = slice.length
            ? slice.map((p) => {
                const cat = inferPoseCategory(p);
                const scope = inferPoseParticipantScope(p);
                return this.presetVisualCardHtml({
                    kind: 'pose',
                    record: p,
                    badge: `${catLabels[cat] || '日常姿势'} · ${scopeLabels[scope] || '单人'}`,
                    previewText: p.prompt || '',
                    writeAction: 'pose-preset-write',
                    writeLabel: '写入剧情槽',
                    editAction: 'pose-preset-edit',
                    deleteAction: 'pose-preset-delete',
                    placeholderIcon: 'fa-person-running',
                });
            }).join('')
            : '<div class="cps-inline-empty">还没有符合条件的表情动作预设。点击「新建表情动作」创建，或在工作台剧情槽「存为 ▾ → 存为表情动作预设」。</div>';
        return `
            <div class="cps-preset-visual-grid cps-gallery-grid">${cards}</div>
            ${this.presetPagerHtml('poses', filtered.length, page, pageSize)}`;
    },

    posePresetsPageHtml() {
        const cats = [{ id: 'all', label: '全部' }, ...POSE_CATEGORY_DEFS];
        const scopes = [{ id: 'all', label: '全部人数' }, ...PARTICIPANT_SCOPES];
        const activeCat = this.poseCategoryFilter || 'all';
        const activeScope = this.poseActorScopeFilter || 'all';
        return `
            <div class="cps-wardrobe-inner">
                <div class="cps-wardrobe-toolbar">
                    <div class="cps-filter-chips">
                        ${cats.map((c) => this.filterChip(c.label, c.id, activeCat === c.id, 'pose-cat-filter', { extraClass: (c.id === 'nsfw' || c.id === 'fetish') ? 'is-nsfw' : '' })).join('')}
                        <span class="cps-filter-sep" aria-hidden="true"></span>
                        ${scopes.map((s) => this.filterChip(s.label, s.id, activeScope === s.id, 'pose-actor-scope-filter')).join('')}
                    </div>
                    <div class="cps-wardrobe-toolbar-right">
                        <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass"></i><input id="cps-pose-search" class="cps-input" type="search" value="${htmlValue(this.poseQuery || '')}" placeholder="搜索动作名 / 别名 / 提示词" autocomplete="off"></div>
                        <div class="cps-wardrobe-tool-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="pose-preset-new"><i class="fa-solid fa-plus"></i>新建表情动作</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="pose-smart-classify" title="根据名称与英文提示词一键本地智能归类并补齐单/双/多人定位"><i class="fa-solid fa-wand-magic-sparkles"></i>一键智能归类</button>
                            <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="pose-preset-clear-all" ${(this.posePresets || []).length ? '' : 'disabled'} title="一键清空全部表情动作预设"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>清空全部动作</button>
                        </div>
                    </div>
                </div>
                <div id="cps-pose-grid-wrap">${this.posePresetsGridHtml()}</div>
            </div>`;
    },

    scenePresetsGridHtml() {
        const catLabels = Object.fromEntries(SCENE_CATEGORY_DEFS.map((c) => [c.id, c.label]));
        const activeCat = this.sceneCategoryFilter || 'all';
        const q = String(this.sceneQuery || '').trim().toLowerCase();
        const all = [...(this.scenePresets || [])].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        const filtered = all.filter((p) => {
            const cat = inferSceneCategory(p);
            if (activeCat !== 'all' && cat !== activeCat) return false;
            if (!q) return true;
            return `${p.name} ${(p.aliases || []).join(' ')} ${p.prompt || p.scene || ''}`.toLowerCase().includes(q);
        });
        const pageSize = 24;
        const page = Math.max(1, Math.min(Math.max(1, Math.ceil(filtered.length / pageSize)), this.presetPages?.scenes || 1));
        const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
        const cards = slice.length
            ? slice.map((preset) => {
                const cat = inferSceneCategory(preset);
                return this.presetVisualCardHtml({
                    kind: 'scene',
                    record: preset,
                    badge: `${catLabels[cat] || '现代室内'} · ${String(preset.style || 'moss').toUpperCase()}`,
                    previewText: String(preset.prompt || preset.scene || '').trim(),
                    writeAction: 'scene-preset-write',
                    writeLabel: '写入剧情槽',
                    editAction: 'scene-preset-edit',
                    deleteAction: 'scene-preset-delete',
                    placeholderIcon: 'fa-clapperboard',
                });
            }).join('')
            : '<div class="cps-inline-empty">还没有场景预设。点击「新建场景预设」，或在工作台剧情槽「存为 ▾ → 存为场景预设」。</div>';
        return `
            <div class="cps-preset-visual-grid cps-gallery-grid">${cards}</div>
            ${this.presetPagerHtml('scenes', filtered.length, page, pageSize)}`;
    },

    scenePresetsPageHtml() {
        const cats = [{ id: 'all', label: '全部' }, ...SCENE_CATEGORY_DEFS];
        const activeCat = this.sceneCategoryFilter || 'all';
        return `
            <div class="cps-wardrobe-inner">
                <div class="cps-wardrobe-toolbar">
                    <div class="cps-filter-chips">
                        ${cats.map((c) => this.filterChip(c.label, c.id, activeCat === c.id, 'scene-cat-filter', { extraClass: c.id === 'intimate' ? 'is-nsfw' : '' })).join('')}
                    </div>
                    <div class="cps-wardrobe-toolbar-right">
                        <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass"></i><input id="cps-scene-search" class="cps-input" type="search" value="${htmlValue(this.sceneQuery || '')}" placeholder="搜索场景名 / 别名 / 提示词" autocomplete="off"></div>
                        <div class="cps-wardrobe-tool-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="scene-preset-new"><i class="fa-solid fa-plus"></i>新建场景预设</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="scene-smart-classify" title="根据名称与英文提示词一键本地智能归类现有场景"><i class="fa-solid fa-wand-magic-sparkles"></i>一键智能归类</button>
                            <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="scene-preset-clear-all" ${(this.scenePresets || []).length ? '' : 'disabled'} title="一键清空全部场景预设"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>清空全部场景</button>
                        </div>
                    </div>
                </div>
                <div id="cps-scene-grid-wrap">${this.scenePresetsGridHtml()}</div>
            </div>`;
    },

    fullCombosGridHtml() {
        const catLabels = Object.fromEntries(FULL_COMBO_CATEGORIES.map((c) => [c.id, c.label]));
        const scopeLabels = { solo: '单人', duo: '双人', multi: '多人' };
        const activeCat = this.fullComboCatFilter || 'all';
        const activeScope = this.fullComboScopeFilter || 'all';
        const q = String(this.fullComboQuery || '').trim().toLowerCase();
        const all = [...(this.fullCombos || [])].sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
        const filtered = all.filter((c) => {
            if (activeCat !== 'all' && inferFullComboCategory(c) !== activeCat) return false;
            if (activeScope !== 'all' && inferFullComboParticipantScope(c) !== activeScope) return false;
            if (!q) return true;
            return `${c.name} ${(c.aliases || []).join(' ')} ${c.outfitSlot?.text || ''} ${c.poseSlot?.text || ''} ${c.sceneSlot?.text || ''}`.toLowerCase().includes(q);
        });
        const pageSize = 24;
        const page = Math.max(1, Math.min(Math.max(1, Math.ceil(filtered.length / pageSize)), this.presetPages?.fullCombos || 1));
        const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
        const cards = slice.length
            ? slice.map((combo) => {
                const cat = inferFullComboCategory(combo);
                const scope = inferFullComboParticipantScope(combo);
                const preview = [combo.outfitSlot?.text, combo.poseSlot?.text, combo.sceneSlot?.text].filter(Boolean).join(' / ');
                return this.presetVisualCardHtml({
                    kind: 'fullCombo',
                    record: combo,
                    badge: `${catLabels[cat] || '现代日常'} · ${scopeLabels[scope] || '单人'}`,
                    previewText: preview,
                    writeAction: 'full-combo-load',
                    writeLabel: '套用搭配',
                    editAction: 'full-combo-edit',
                    deleteAction: 'full-combo-delete',
                    placeholderIcon: 'fa-layer-group',
                });
            }).join('')
            : '<div class="cps-inline-empty">还没有符合条件的完整搭配预设。完整搭配仅包含「服装 + 动作 + 场景 + 连接词」（不含角色），可任意套用到不同角色而不覆盖角色槽。</div>';
        return `
            <div class="cps-preset-visual-grid cps-gallery-grid">${cards}</div>
            ${this.presetPagerHtml('fullCombos', filtered.length, page, pageSize)}`;
    },

    fullCombosPageHtml() {
        const cats = [{ id: 'all', label: '全部' }, ...FULL_COMBO_CATEGORIES];
        const scopes = [{ id: 'all', label: '全部人数' }, ...PARTICIPANT_SCOPES];
        const activeCat = this.fullComboCatFilter || 'all';
        const activeScope = this.fullComboScopeFilter || 'all';
        return `
            <div class="cps-wardrobe-inner">
                <div class="cps-wardrobe-toolbar">
                    <div class="cps-filter-chips">
                        ${cats.map((c) => this.filterChip(c.label, c.id, activeCat === c.id, 'full-combo-cat-filter', { extraClass: (c.id === 'nsfw' || c.id === 'fetish') ? 'is-nsfw' : '' })).join('')}
                        <span class="cps-filter-sep" aria-hidden="true"></span>
                        ${scopes.map((s) => this.filterChip(s.label, s.id, activeScope === s.id, 'full-combo-scope-filter')).join('')}
                    </div>
                    <div class="cps-wardrobe-toolbar-right">
                        <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass"></i><input id="cps-fullcombo-search" class="cps-input" type="search" value="${htmlValue(this.fullComboQuery || '')}" placeholder="搜索搭配名 / 服装 / 动作 / 场景" autocomplete="off"></div>
                        <div class="cps-wardrobe-tool-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="full-combo-new"><i class="fa-solid fa-plus"></i>新建完整搭配</button>
                            <button type="button" class="cps-btn cps-btn-danger-soft cps-btn-sm" data-action="full-combo-clear-all" ${(this.fullCombos || []).length ? '' : 'disabled'} title="一键清空全部完整搭配预设"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>清空全部完整搭配</button>
                        </div>
                    </div>
                </div>
                <div id="cps-fullcombo-grid-wrap">${this.fullCombosGridHtml()}</div>
            </div>`;
    },

    async reloadOutfitCombos() {
        try {
            this.outfitCombos = await getOutfitCombos();
            this.invalidateAtIndex?.();
        } catch {
            this.outfitCombos = this.outfitCombos || [];
        }
        this._wardrobeDirty = true;
        return this.outfitCombos;
    },

    async reloadPosePresets() {
        try {
            this.posePresets = await getPosePresets();
            this.invalidateAtIndex?.();
        } catch {
            this.posePresets = this.posePresets || [];
        }
        this._wardrobeDirty = true;
        return this.posePresets;
    },

    async reloadScenePresets() {
        try {
            this.scenePresets = await getScenePresets();
            this.invalidateAtIndex?.();
        } catch {
            this.scenePresets = this.scenePresets || [];
        }
        this._wardrobeDirty = true;
        return this.scenePresets;
    },

    async reloadFullCombos() {
        try {
            this.fullCombos = await getFullCombos();
            this.invalidateAtIndex?.();
        } catch {
            this.fullCombos = this.fullCombos || [];
        }
        this._wardrobeDirty = true;
        return this.fullCombos;
    },

    openOutfitComboDialog(id = '') {
        const existing = (this.outfitCombos || []).find((item) => item.id === id) || null;
        const draft = {
            id: existing?.id || '',
            name: existing?.name || '',
            category: existing ? (normalizeOutfitComboCategory(existing.category, '') || inferOutfitComboCategory(existing)) : 'modern',
            style: existing?.style || 'moss',
            aliases: Array.isArray(existing?.aliases) ? existing.aliases.join(', ') : '',
            prompt: existing?.prompt || '',
            coverBlob: existing?.coverBlob || null,
            coverThumbBlob: existing?.coverThumbBlob || null,
        };
        const outfits = [...(this.outfits || [])];
        let cleanupCover = () => {};
        const modal = this.openAppDialog({
            title: existing ? `编辑服装搭配 · ${existing.name}` : '新建服装搭配预设',
            subtitle: '自由组合：勾选衣柜单品、点选 / 搜索本地标签库 Tag、混合拼装、手动打字补充；支持 @别名 与 3:4 封面图。',
            wide: true,
            extraClass: 'cps-combo-dialog',
            onClose: () => cleanupCover(),
            body: `
                <div class="cps-combo-editor" id="cps-ocombo-editor">
                    <div class="cps-settings-grid cps-settings-grid-3">
                        <label class="cps-field"><span>搭配名称</span><input id="cps-ocombo-name" class="cps-input" type="text" value="${htmlValue(draft.name)}" placeholder="例如：红毯酒会礼服 / 学院风日常"></label>
                        <label class="cps-field"><span>风格</span><select id="cps-ocombo-style" class="cps-input cps-select">${['moss', 'tag', 'anima', 'nai'].map((st) => `<option value="${st}" ${draft.style === st ? 'selected' : ''}>${st.toUpperCase()}</option>`).join('')}</select></label>
                        <label class="cps-field"><span>分类</span><select id="cps-ocombo-category" class="cps-input cps-select">${OUTFIT_COMBO_CATEGORIES.map((c) => `<option value="${c.id}" ${draft.category === c.id ? 'selected' : ''}>${c.label}</option>`).join('')}</select></label>
                        <label class="cps-field"><span>@ 别名（逗号分隔，可选）</span><input id="cps-ocombo-aliases" class="cps-input" type="text" value="${htmlValue(draft.aliases)}" placeholder="例如：红毯装, gala dress"></label>
                    </div>
                    ${this.presetCoverEditorHtml(draft)}
                    <div class="cps-combo-sources">
                        <div class="cps-combo-source-col">
                            <div class="cps-combo-source-title"><b>① 衣柜单品</b><span class="cps-meta">点击追加到搭配（共 ${outfits.length} 件）</span></div>
                            <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-ocombo-outfit-search" class="cps-input" type="search" placeholder="搜索全部衣柜单品（名称 / 描述 / 来源）" autocomplete="off"></div>
                            <div class="cps-combo-pick-list" id="cps-ocombo-outfit-list"></div>
                        </div>
                        <div class="cps-combo-source-col">
                            <div class="cps-combo-source-title"><b>② 标签库 Tag</b><span class="cps-meta">默认服饰 / 汉服，可搜索全库</span></div>
                            <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-ocombo-tag-search" class="cps-input" type="search" placeholder="搜索中文或英文 Tag（留空显示服饰/汉服）" autocomplete="off"></div>
                            <div class="cps-combo-tag-results" id="cps-ocombo-tag-results"></div>
                        </div>
                    </div>
                    <label class="cps-field"><span>③ 最终服装提示词（可手动打字补充，或直接编辑）</span>
                        <textarea id="cps-ocombo-prompt" class="cps-input" rows="4" spellcheck="false" placeholder="例如：a wine-red silk evening gown with lace trim, pearl necklace">${htmlValue(draft.prompt)}</textarea>
                    </label>
                    <div class="cps-combo-preview-box"><span class="cps-meta">最终预览（MOSS 自动去下划线、规范逗号）</span><p id="cps-ocombo-preview"></p></div>
                </div>`,
        });
        const body = modal.body;
        cleanupCover = this.bindPresetCoverEditor(body, draft);
        const promptEl = body.querySelector('#cps-ocombo-prompt');
        const previewEl = body.querySelector('#cps-ocombo-preview');
        const styleEl = body.querySelector('#cps-ocombo-style');
        const resultsEl = body.querySelector('#cps-ocombo-tag-results');
        const outfitListEl = body.querySelector('#cps-ocombo-outfit-list');
        const cleanPrompt = () => {
            const raw = String(promptEl.value || '').trim();
            const style = styleEl.value || 'moss';
            return style === 'moss' ? normalizeMossOutfitText(stripOutfitWearingText(raw)) : raw;
        };
        const syncPreview = () => {
            previewEl.textContent = cleanPrompt() || '（空）';
        };
        const appendText = (text) => {
            const clean = String(text || '').trim();
            if (!clean) return;
            promptEl.value = joinPromptFragments([promptEl.value, clean]);
            syncPreview();
        };
        const renderOutfitResults = () => {
            const q = String(body.querySelector('#cps-ocombo-outfit-search')?.value || '').trim().toLowerCase();
            const list = outfits.filter((o) => {
                if (!o) return false;
                if (!q) return true;
                return `${o.name || ''} ${o.prompt || ''} ${o.sourceCharacterName || ''} ${(o.aliases || []).join(' ')}`.toLowerCase().includes(q);
            });
            outfitListEl.innerHTML = list.length
                ? list.map((o) => `<button type="button" class="cps-combo-pick-item" data-ocombo-add-outfit="${htmlValue(o.id)}" title="${htmlValue(o.prompt)}"><b>${htmlValue(o.name)}</b><span>${htmlValue(truncateText(outfitPromptText(o), 40))}</span></button>`).join('')
                : `<div class="cps-inline-empty cps-inline-empty-sm">${outfits.length ? '没有匹配的衣柜单品' : '衣柜为空'}</div>`;
        };
        const renderTagResults = () => {
            const q = String(body.querySelector('#cps-ocombo-tag-search')?.value || '').trim().toLowerCase();
            const cats = new Map((this.categories || []).map((c) => [c.id, c]));
            const list = (this.tags || []).filter((tag) => {
                if (!tag?.en) return false;
                if (q) return `${tag.en} ${tag.zh || ''}`.toLowerCase().includes(q);
                const catName = cats.get(tag.categoryId)?.name || '';
                return /(服饰|服装|汉服|古装|配饰|首饰|鞋|袜|帽|clothes|outfit|hanfu)/i.test(catName);
            }).slice(0, 120);
            resultsEl.innerHTML = list.length
                ? list.map((tag) => `<button type="button" class="cps-combo-tag-chip" data-ocombo-add-tag="${htmlValue(tag.id)}" title="${htmlValue(tag.en)}"><b>${htmlValue(tag.zh || tag.en)}</b><span>${htmlValue(tag.en)}</span></button>`).join('')
                : '<div class="cps-inline-empty cps-inline-empty-sm">没有匹配的 Tag</div>';
        };
        body.addEventListener('click', (e) => {
            const outfitBtn = e.target.closest?.('[data-ocombo-add-outfit]');
            if (outfitBtn) {
                const outfit = (this.outfits || []).find((o) => o.id === outfitBtn.dataset.ocomboAddOutfit);
                if (outfit) appendText(stripOutfitWearingText(outfitPromptText(outfit)));
                return;
            }
            const tagBtn = e.target.closest?.('[data-ocombo-add-tag]');
            if (tagBtn) {
                const tag = (this.tags || []).find((t) => t.id === tagBtn.dataset.ocomboAddTag);
                if (tag) appendText(tag.en);
            }
        });
        body.addEventListener('input', (e) => {
            if (e.target === promptEl) syncPreview();
            else if (e.target.id === 'cps-ocombo-tag-search') renderTagResults();
            else if (e.target.id === 'cps-ocombo-outfit-search') renderOutfitResults();
        });
        styleEl.addEventListener('change', syncPreview);
        renderOutfitResults();
        renderTagResults();
        syncPreview();
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存服装搭配';
        save.addEventListener('click', async () => {
            const name = String(body.querySelector('#cps-ocombo-name')?.value || '').trim();
            const rawAliases = String(body.querySelector('#cps-ocombo-aliases')?.value || '').split(/[,，、;\n]+/).map((s) => s.trim()).filter(Boolean);
            const aliases = enforceBilingualAliases(rawAliases, name);
            const prompt = cleanPrompt();
            if (!name) {
                toast('请填写服装搭配名称。', 'warning');
                return;
            }
            if (!prompt) {
                toast('请至少选择一件单品、一个 Tag，或手动输入服装提示词。', 'warning');
                return;
            }
            await saveOutfitCombo({
                ...(existing || {}),
                id: draft.id || undefined,
                name,
                category: normalizeOutfitComboCategory(body.querySelector('#cps-ocombo-category')?.value, '') || inferOutfitComboCategory({ name, prompt }),
                style: styleEl.value || 'moss',
                aliases,
                prompt,
                coverBlob: draft.coverBlob || null,
                coverThumbBlob: draft.coverThumbBlob || null,
                items: [{ kind: 'text', text: prompt }],
            });
            await this.reloadOutfitCombos();
            modal.close();
            this.renderWardrobe();
            if (typeof this.renderSidebar === 'function') this.renderSidebar();
            toast(`已保存服装搭配「${name}」。`, 'success');
        });
        footer.append(cancel, save);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async outfitComboWriteFlow(id, mode = 'append') {
        const combo = (this.outfitCombos || []).find((item) => item.id === id);
        if (!combo) return;
        if (this.directorSlots?.outfitLocked) {
            toast('服装槽已锁定，请先解锁再写入服装搭配。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        const rawPrompt = String(combo.prompt || '').trim();
        const fallback = this.directorStyle?.() === 'moss' ? normalizeMossOutfitText(stripOutfitWearingText(rawPrompt)) : stripOutfitWearingText(rawPrompt);
        const text = this.useWardrobeAtWrite() ? this.presetAtToken(combo, fallback) : fallback;
        const target = this.writeOutfitTextToDirectorSlot(text, [combo.name], mode);
        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        const actorHint = target.multiActor ? `（分身：${target.actorName}）` : '';
        toast(`${mode === 'replace' ? '已替换服装槽' : '已追加到服装槽'}${actorHint}：${text}`, 'success');
    },

    async deleteOutfitComboFlow(id) {
        const combo = (this.outfitCombos || []).find((item) => item.id === id);
        if (!combo) return;
        const ok = await confirmDialog({ title: '删除服装搭配', message: `删除服装搭配「${combo.name}」？`, confirmText: '删除', danger: true });
        if (!ok) return;
        await deleteOutfitCombo(id);
        this.presetSelectedSet('outfitCombo').delete(id);
        this.expandedPresetPreviewKeys?.delete?.(`outfitCombo:${id}`);
        await this.reloadOutfitCombos();
        this.renderWardrobe();
        if (typeof this.renderSidebar === 'function') this.renderSidebar();
        toast('已删除服装搭配。', 'info');
    },

    presetCoverEditorHtml(draft) {
        const previewBlob = draft.coverThumbBlob || draft.coverBlob || null;
        return `<div class="cps-preset-cover-editor" data-pce-root>
            <div class="cps-preset-cover-preview" data-pce-preview>
                <span class="cps-meta">${previewBlob ? '加载封面预览...' : '暂无封面图（可选 · 3:4 比例展示）'}</span>
            </div>
            <div class="cps-preset-cover-btns">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pce-upload><i class="fa-solid fa-upload"></i>本地上传</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pce-gallery><i class="fa-solid fa-images"></i>从图库选择</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pce-clear ${previewBlob ? '' : 'disabled'}><i class="fa-solid fa-xmark"></i>移除封面</button>
            </div>
        </div>`;
    },

    bindPresetCoverEditor(container, draft) {
        const root = container?.querySelector('[data-pce-root]');
        if (!root) return () => {};
        let liveUrl = '';
        const previewBox = root.querySelector('[data-pce-preview]');
        const clearBtn = root.querySelector('[data-pce-clear]');
        const refreshPreview = () => {
            if (liveUrl) {
                try { URL.revokeObjectURL(liveUrl); } catch { /* ignore */ }
                liveUrl = '';
            }
            const blob = draft.coverThumbBlob || draft.coverBlob || null;
            if (blob) {
                try { liveUrl = URL.createObjectURL(blob); } catch { liveUrl = ''; }
                previewBox.innerHTML = liveUrl ? `<img src="${liveUrl}" alt="封面预览">` : '<span class="cps-meta">已选择封面</span>';
                if (clearBtn) clearBtn.disabled = false;
            } else {
                previewBox.innerHTML = '<span class="cps-meta">暂无封面图（可选 · 3:4 比例展示）</span>';
                if (clearBtn) clearBtn.disabled = true;
            }
        };
        refreshPreview();
        root.addEventListener('click', async (e) => {
            if (e.target.closest?.('[data-pce-upload]')) {
                const file = await pickFile({ accept: 'image/*' });
                if (!file) return;
                const thumb = await createImageThumbnail(file).catch(() => null);
                draft.coverBlob = file;
                draft.coverThumbBlob = thumb || file;
                refreshPreview();
                return;
            }
            if (e.target.closest?.('[data-pce-gallery]')) {
                const records = await getHistoryPage({ limit: 2000, offset: 0 }).catch(() => []);
                const withImg = records.filter((r) => r?.images?.[0]?.blob || r?.images?.[0]?.thumbBlob);
                if (!withImg.length) {
                    toast('历史图库中还没有可选图片。', 'info');
                    return;
                }
                const urls = [];
                const picker = this.openAppDialog({
                    title: '从历史图库选择封面图',
                    wide: true,
                    body: `<div class="cps-gallery-pick-grid">${withImg.map((r) => {
                        const b = r.images[0].thumbBlob || r.images[0].blob;
                        const u = URL.createObjectURL(b);
                        urls.push(u);
                        return `<button type="button" class="cps-gallery-pick-tile" data-pick-hist="${htmlValue(r.id)}"><img src="${u}" loading="lazy" alt="seed ${r.seed}"></button>`;
                    }).join('')}</div>`,
                    onClose: () => { for (const u of urls) { try { URL.revokeObjectURL(u); } catch { /* ignore */ } } },
                });
                picker.body.addEventListener('click', async (ev) => {
                    const btn = ev.target.closest?.('[data-pick-hist]');
                    if (!btn) return;
                    const rec = withImg.find((r) => r.id === btn.dataset.pickHist);
                    const fullBlob = rec?.images?.[0]?.blob || rec?.images?.[0]?.thumbBlob;
                    if (!fullBlob) return;
                    const thumb = rec?.images?.[0]?.thumbBlob || await createImageThumbnail(fullBlob).catch(() => null);
                    draft.coverBlob = fullBlob;
                    draft.coverThumbBlob = thumb || fullBlob;
                    picker.close();
                    refreshPreview();
                });
                return;
            }
            if (e.target.closest?.('[data-pce-clear]')) {
                draft.coverBlob = null;
                draft.coverThumbBlob = null;
                refreshPreview();
            }
        });
        return () => {
            if (liveUrl) { try { URL.revokeObjectURL(liveUrl); } catch { /* ignore */ } }
        };
    },

    openPosePresetDialog(id = '') {
        const existing = (this.posePresets || []).find((item) => item.id === id) || null;
        const draft = {
            id: existing?.id || '',
            name: existing?.name || '',
            category: existing?.category || 'daily',
            actorScope: existing?.actorScope === 'solo' || existing?.actorScope === 'multi' ? existing.actorScope : inferPoseActorScope(existing || {}),
            style: existing?.style || 'moss',
            aliases: Array.isArray(existing?.aliases) ? existing.aliases.join(', ') : '',
            prompt: existing?.prompt || '',
            coverBlob: existing?.coverBlob || null,
            coverThumbBlob: existing?.coverThumbBlob || null,
        };
        const catOptions = [
            ['expression', '表情神态'],
            ['daily', '日常姿势'],
            ['intimate', '亲密互动'],
            ['nsfw', 'NSFW'],
            ['duo', '双人动作'],
            ['other', '其他'],
        ];
        let cleanupCover = () => {};
        const modal = this.openAppDialog({
            title: existing ? `编辑表情动作 · ${existing.name}` : '新建表情动作预设',
            subtitle: '保存可复用的表情与肢体动作提示词，自动注册为 @名称 与 @别名，支持 3:4 封面图。',
            wide: true,
            extraClass: 'cps-combo-dialog',
            onClose: () => cleanupCover(),
            body: `
                <div class="cps-combo-editor">
                    <div class="cps-settings-grid cps-settings-grid-3">
                        <label class="cps-field"><span>预设名称</span><input id="cps-pose-name" class="cps-input" type="text" value="${htmlValue(draft.name)}" placeholder="例如：害羞回眸 / 托腮浅笑"></label>
                        <label class="cps-field"><span>子分类</span><select id="cps-pose-cat" class="cps-input cps-select">${catOptions.map(([v, l]) => `<option value="${v}" ${draft.category === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="cps-field"><span>人数定位</span><select id="cps-pose-actor-scope" class="cps-input cps-select"><option value="solo" ${draft.actorScope === 'solo' ? 'selected' : ''}>单人</option><option value="multi" ${draft.actorScope === 'multi' ? 'selected' : ''}>多人</option></select></label>
                    </div>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <label class="cps-field"><span>风格</span><select id="cps-pose-style" class="cps-input cps-select">${['moss', 'tag', 'anima', 'nai'].map((st) => `<option value="${st}" ${draft.style === st ? 'selected' : ''}>${st.toUpperCase()}</option>`).join('')}</select></label>
                        <label class="cps-field"><span>自定义 @别名（逗号分隔，可选）</span><input id="cps-pose-aliases" class="cps-input" type="text" value="${htmlValue(draft.aliases)}" placeholder="例如：回眸, shy look"></label>
                    </div>
                    <label class="cps-field"><span>表情 / 动作提示词（支持从下方标签库点击追加或手动编辑）</span><textarea id="cps-pose-prompt" class="cps-input" rows="4" spellcheck="false" placeholder="例如：looking back over shoulder, shy smile, slight blush, hand near chin">${htmlValue(draft.prompt)}</textarea></label>
                    ${this.presetCoverEditorHtml(draft)}
                </div>`,
        });
        cleanupCover = this.bindPresetCoverEditor(modal.body, draft);
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存表情动作';
        save.addEventListener('click', async () => {
            const name = String(modal.body.querySelector('#cps-pose-name')?.value || '').trim();
            const prompt = String(modal.body.querySelector('#cps-pose-prompt')?.value || '').trim();
            if (!name || !prompt) {
                toast('请填写预设名称与提示词。', 'warning');
                return;
            }
            const actorScopeVal = modal.body.querySelector('#cps-pose-actor-scope')?.value;
            await savePosePreset({
                ...(existing || {}),
                id: draft.id || undefined,
                name,
                category: modal.body.querySelector('#cps-pose-cat')?.value || 'daily',
                actorScope: actorScopeVal === 'multi' ? 'multi' : 'solo',
                style: modal.body.querySelector('#cps-pose-style')?.value || 'moss',
                aliases: normalizePresetAliases(modal.body.querySelector('#cps-pose-aliases')?.value || ''),
                prompt,
                coverBlob: draft.coverBlob || null,
                coverThumbBlob: draft.coverThumbBlob || null,
                updatedAt: Date.now(),
            });
            await this.reloadPosePresets();
            modal.close();
            this.renderWardrobe();
            toast(`已保存表情动作预设「${name}」。`, 'success');
        });
        footer.append(cancel, save);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async posePresetWriteFlow(id, mode = 'append') {
        const preset = (this.posePresets || []).find((item) => item.id === id);
        if (!preset) return;
        if (this.directorSlots?.sceneLocked) {
            toast('剧情槽已锁定，请先解锁再写入表情动作。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        const text = this.useWardrobeAtWrite() ? this.presetAtToken(preset, preset.prompt) : String(preset.prompt || '').trim();
        const cur = String(this.directorSlots.scene || '').trim();
        this.directorSlots.scene = (mode === 'replace' || !cur) ? text : joinPromptFragments([cur, text]);
        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        toast(`${mode === 'replace' ? '已替换剧情槽' : '已追加到剧情槽'}：${text}`, 'success');
    },

    async deletePosePresetFlow(id) {
        const preset = (this.posePresets || []).find((item) => item.id === id);
        if (!preset) return;
        const ok = await confirmDialog({ title: '删除表情动作预设', message: `删除表情动作「${preset.name}」？`, confirmText: '删除', danger: true });
        if (!ok) return;
        await deletePosePreset(id);
        this.presetSelectedSet('pose').delete(id);
        this.expandedPresetPreviewKeys?.delete?.(`pose:${id}`);
        await this.reloadPosePresets();
        this.renderWardrobe();
        toast('已删除表情动作预设。', 'info');
    },

    openScenePresetDialog(id = '') {
        const existing = (this.scenePresets || []).find((item) => item.id === id) || null;
        const draft = {
            id: existing?.id || '',
            name: existing?.name || '',
            category: existing?.category || 'indoor',
            style: existing?.style || 'moss',
            aliases: Array.isArray(existing?.aliases) ? existing.aliases.join(', ') : '',
            prompt: existing?.prompt || existing?.scene || '',
            coverBlob: existing?.coverBlob || null,
            coverThumbBlob: existing?.coverThumbBlob || null,
        };
        const catOptions = [
            ['indoor', '室内场景'],
            ['outdoor', '室外环境'],
            ['lighting', '光影氛围'],
            ['camera', '镜头构图'],
            ['fantasy', '奇幻魔法'],
            ['other', '其他'],
        ];
        let cleanupCover = () => {};
        const modal = this.openAppDialog({
            title: existing ? `编辑场景预设 · ${existing.name}` : '新建场景预设',
            subtitle: '按室内/室外/光影/镜头/奇幻分类管理，自动注册为 @名称 与 @别名，支持 3:4 封面图。',
            wide: true,
            extraClass: 'cps-combo-dialog',
            onClose: () => cleanupCover(),
            body: `
                <div class="cps-combo-editor">
                    <div class="cps-settings-grid cps-settings-grid-3">
                        <label class="cps-field"><span>预设名称</span><input id="cps-spreset-name" class="cps-input" type="text" value="${htmlValue(draft.name)}" placeholder="例如：雨夜车站 / 霓虹天台"></label>
                        <label class="cps-field"><span>场景分类</span><select id="cps-spreset-cat" class="cps-input cps-select">${catOptions.map(([v, l]) => `<option value="${v}" ${draft.category === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
                        <label class="cps-field"><span>风格</span><select id="cps-spreset-style" class="cps-input cps-select">${['moss', 'tag', 'anima', 'nai'].map((st) => `<option value="${st}" ${draft.style === st ? 'selected' : ''}>${st.toUpperCase()}</option>`).join('')}</select></label>
                    </div>
                    <label class="cps-field"><span>自定义 @别名（逗号分隔，可选）</span><input id="cps-spreset-aliases" class="cps-input" type="text" value="${htmlValue(draft.aliases)}" placeholder="例如：雨夜, rainy station"></label>
                    <label class="cps-field"><span>场景 / 光影 / 镜头提示词</span><textarea id="cps-spreset-prompt" class="cps-input" rows="4" spellcheck="false" placeholder="例如：rainy night train station platform, neon reflections on wet pavement, cinematic bokeh">${htmlValue(draft.prompt)}</textarea></label>
                    ${this.presetCoverEditorHtml(draft)}
                </div>`,
        });
        cleanupCover = this.bindPresetCoverEditor(modal.body, draft);
        const body = modal.body;
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存场景预设';
        save.addEventListener('click', async () => {
            const name = String(body.querySelector('#cps-spreset-name')?.value || '').trim();
            const prompt = String(body.querySelector('#cps-spreset-prompt')?.value || '').trim();
            if (!name || !prompt) {
                toast('请填写预设名称与提示词。', 'warning');
                return;
            }
            const category = body.querySelector('#cps-spreset-cat')?.value || 'indoor';
            await saveScenePreset({
                ...(existing || {}),
                id: draft.id || undefined,
                name,
                category,
                type: category === 'lighting' ? 'lighting' : 'scene',
                style: body.querySelector('#cps-spreset-style')?.value || 'moss',
                aliases: normalizePresetAliases(body.querySelector('#cps-spreset-aliases')?.value || ''),
                prompt,
                scene: prompt,
                coverBlob: draft.coverBlob || null,
                coverThumbBlob: draft.coverThumbBlob || null,
                updatedAt: Date.now(),
            });
            await this.reloadScenePresets();
            modal.close();
            this.renderWardrobe();
            toast(`已保存场景预设「${name}」。`, 'success');
        });
        footer.append(cancel, save);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    async scenePresetWriteFlow(id, mode = 'append') {
        const preset = (this.scenePresets || []).find((item) => item.id === id);
        if (!preset) return;
        if (this.directorSlots?.sceneLocked) {
            toast('剧情槽已锁定，请先解锁再写入场景预设。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        const rawText = String(preset.prompt || preset.scene || '').trim();
        const nextText = this.useWardrobeAtWrite() ? this.presetAtToken(preset, rawText) : rawText;
        const cur = String(this.directorSlots.scene || '').trim();
        this.directorSlots.scene = (mode === 'replace' || !cur) ? nextText : joinPromptFragments([cur, nextText]);
        this.directorSlots.connectorScene = preset.connectorScene || ', ';
        if (mode === 'replace') this.directorSlots.activeTweaks = [...(preset.tweaks || [])];
        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        toast(`${mode === 'replace' ? '已替换剧情槽' : '已追加到剧情槽'}：${nextText}`, 'success');
    },

    async deleteScenePresetFlow(id) {
        const preset = (this.scenePresets || []).find((item) => item.id === id);
        if (!preset) return;
        const ok = await confirmDialog({ title: '删除场景预设', message: `删除场景预设「${preset.name}」？`, confirmText: '删除', danger: true });
        if (!ok) return;
        await deleteScenePreset(id);
        this.presetSelectedSet('scene').delete(id);
        this.expandedPresetPreviewKeys?.delete?.(`scene:${id}`);
        await this.reloadScenePresets();
        this.renderWardrobe();
        toast('已删除场景预设。', 'info');
    },

    openFullComboDialog(id = '') {
        const existing = (this.fullCombos || []).find((item) => item.id === id) || null;
        const draft = {
            id: existing?.id || '',
            name: existing?.name || '',
            style: existing?.style || 'moss',
            aliases: Array.isArray(existing?.aliases) ? existing.aliases.join(', ') : '',
            outfitText: existing?.outfitSlot?.text || '',
            poseText: existing?.poseSlot?.text || '',
            sceneText: existing?.sceneSlot?.text || '',
            connectorOutfit: existing?.connectors?.outfit || ', wearing ',
            connectorScene: existing?.connectors?.scene || ', ',
            coverBlob: existing?.coverBlob || null,
            coverThumbBlob: existing?.coverThumbBlob || null,
        };
        let cleanupCover = () => {};
        const modal = this.openAppDialog({
            title: existing ? `编辑完整搭配 · ${existing.name}` : '新建完整搭配预设（不含角色）',
            subtitle: '纯通用搭配：自由组合服装 + 表情动作 + 场景 + 连接词（支持直接填 @服装名 / @动作名 / @场景名）；套用时绝不改动角色槽。',
            wide: true,
            extraClass: 'cps-combo-dialog',
            onClose: () => cleanupCover(),
            body: `
                <div class="cps-combo-editor">
                    <div class="cps-settings-grid cps-settings-grid-3">
                        <label class="cps-field"><span>搭配名称</span><input id="cps-fc-name" class="cps-input" type="text" value="${htmlValue(draft.name)}" placeholder="例如：雨夜红裙回眸"></label>
                        <label class="cps-field"><span>风格</span><select id="cps-fc-style" class="cps-input cps-select">${['moss', 'tag', 'anima', 'nai'].map((st) => `<option value="${st}" ${draft.style === st ? 'selected' : ''}>${st.toUpperCase()}</option>`).join('')}</select></label>
                        <label class="cps-field"><span>自定义 @别名</span><input id="cps-fc-aliases" class="cps-input" type="text" value="${htmlValue(draft.aliases)}" placeholder="逗号分隔，可选"></label>
                    </div>
                    <label class="cps-field"><span>👗 服装内容（支持 @服装名 / @服装搭配）</span><textarea id="cps-fc-outfit" class="cps-input" rows="2" spellcheck="false" placeholder="例如：@红毯礼服 或 a wine-red evening gown">${htmlValue(draft.outfitText)}</textarea></label>
                    <label class="cps-field"><span>🕺 表情动作内容（支持 @动作名）</span><textarea id="cps-fc-pose" class="cps-input" rows="2" spellcheck="false" placeholder="例如：@害羞回眸 或 looking back over shoulder, shy smile">${htmlValue(draft.poseText)}</textarea></label>
                    <label class="cps-field"><span>🎬 场景光影内容（支持 @场景名）</span><textarea id="cps-fc-scene" class="cps-input" rows="2" spellcheck="false" placeholder="例如：@雨夜车站 或 rainy night neon street, cinematic lighting">${htmlValue(draft.sceneText)}</textarea></label>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <label class="cps-field"><span>服装连接词</span><input id="cps-fc-conn-outfit" class="cps-input" type="text" value="${htmlValue(draft.connectorOutfit)}"></label>
                        <label class="cps-field"><span>场景连接词</span><input id="cps-fc-conn-scene" class="cps-input" type="text" value="${htmlValue(draft.connectorScene)}"></label>
                    </div>
                    ${this.presetCoverEditorHtml(draft)}
                </div>`,
        });
        cleanupCover = this.bindPresetCoverEditor(modal.body, draft);
        const body = modal.body;
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存完整搭配';
        save.addEventListener('click', async () => {
            const name = String(body.querySelector('#cps-fc-name')?.value || '').trim();
            const outfitText = String(body.querySelector('#cps-fc-outfit')?.value || '').trim();
            const poseText = String(body.querySelector('#cps-fc-pose')?.value || '').trim();
            const sceneText = String(body.querySelector('#cps-fc-scene')?.value || '').trim();
            if (!name) {
                toast('请填写完整搭配名称。', 'warning');
                return;
            }
            if (!outfitText && !poseText && !sceneText) {
                toast('请至少填写服装、动作或场景中的一项内容。', 'warning');
                return;
            }
            await saveFullCombo({
                ...(existing || {}),
                id: draft.id || undefined,
                name,
                style: body.querySelector('#cps-fc-style')?.value || 'moss',
                aliases: normalizePresetAliases(body.querySelector('#cps-fc-aliases')?.value || ''),
                outfitSlot: { text: outfitText, names: [], outfitIds: [], outfitComboIds: [] },
                poseSlot: { text: poseText, names: [], posePresetIds: [] },
                sceneSlot: { text: sceneText, tweaks: existing?.sceneSlot?.tweaks || [], scenePresetIds: [] },
                connectors: {
                    outfit: body.querySelector('#cps-fc-conn-outfit')?.value || ', wearing ',
                    scene: body.querySelector('#cps-fc-conn-scene')?.value || ', ',
                },
                coverBlob: draft.coverBlob || null,
                coverThumbBlob: draft.coverThumbBlob || null,
                updatedAt: Date.now(),
            });
            await this.reloadFullCombos();
            modal.close();
            this.renderWardrobe();
            this.renderSidebar?.();
            toast(`已保存完整搭配「${name}」（纯通用搭配，不含角色）。`, 'success');
        });
        footer.append(cancel, save);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    outfitMixTrayHtml() {
        const selected = this.selectedMixOutfits();
        return selected.length
            ? `<div class="cps-mix-tray" id="cps-mix-tray">
                    <span class="cps-mix-tray-title"><i class="fa-solid fa-layer-group"></i>混搭槽 ${selected.length} 件：${selected.map((outfit) => `<span class="cps-mix-tag">${htmlValue(outfit.name)}<button type="button" data-action="outfit-mix-toggle" data-id="${htmlValue(outfit.id)}" title="移出混搭槽" aria-label="移出 ${htmlValue(outfit.name)}">×</button></span>`).join('')}</span>
                    <span class="cps-mix-tray-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="outfit-combine-write" data-mode="append">合成写入编辑区</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-combine-write" data-mode="replace">替换写入</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-save-set">另存为新套装</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-mix-clear">清空</button>
                    </span>
                </div>`
            : '<div class="cps-mix-hint cps-meta" title="勾选服装卡片左上角的小方框即可跨部位多选"><i class="fa-solid fa-circle-info" aria-hidden="true"></i>点服装卡片左上角勾选框可跨部位多选（上装 + 下装 + 鞋袜 + 配饰），再「合成写入编辑区」或「另存为新套装」。</div>';
    },

    outfitClosetPageHtml() {
        const ui = this.uiState();
        const partFilter = ui.activeOutfitPart || 'all';
        const styleThemeFilter = ui.activeOutfitStyleTheme || 'all';
        const filtered = filterOutfits(this.outfits, { category: partFilter, styleTheme: styleThemeFilter, query: this.outfitQuery });
        const partScoped = filterOutfits(this.outfits, { category: partFilter, styleTheme: 'all', query: '' });
        const themeCounts = new Map();
        for (const item of partScoped) {
            const t = inferOutfitStyleTheme(item);
            themeCounts.set(t, (themeCounts.get(t) || 0) + 1);
        }
        const sortedThemes = [...OUTFIT_STYLE_THEMES].sort((a, b) => {
            const ca = (themeCounts.get(a.id) || 0) > 0 || styleThemeFilter === a.id ? 0 : 1;
            const cb = (themeCounts.get(b.id) || 0) > 0 || styleThemeFilter === b.id ? 0 : 1;
            return ca - cb;
        });
        const themeChips = [
            `<button type="button" class="cps-filter-chip ${styleThemeFilter === 'all' ? 'is-active' : ''}" data-action="outfit-style-theme-filter" data-style-theme="all">全部 <span>${partScoped.length}</span></button>`,
            ...sortedThemes.map((theme) => {
                const count = themeCounts.get(theme.id) || 0;
                const isEmpty = count === 0 && styleThemeFilter !== theme.id;
                return `<button type="button" class="cps-filter-chip ${styleThemeFilter === theme.id ? 'is-active' : ''} ${isEmpty ? 'is-empty' : ''}" data-action="outfit-style-theme-filter" data-style-theme="${htmlValue(theme.id)}">${htmlValue(theme.label)} <span>${count}</span></button>`;
            }),
        ].join('');
        return `
            <div class="cps-wardrobe-filters cps-outfit-part-filters">
                <span class="cps-filter-label">部位</span>
                <div class="cps-filter-chips">${this.partChipsHtml(partFilter, 'outfit-part-filter', this.outfits)}</div>
            </div>
            <div class="cps-wardrobe-filters cps-outfit-theme-filters">
                <span class="cps-filter-label">题材</span>
                <div class="cps-filter-chips">${themeChips}</div>
            </div>
            <div class="cps-wardrobe-search-row">
                <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-outfit-search" class="cps-input" type="search" placeholder="搜索服装名称 / 描述 / 来源角色" value="${htmlValue(this.outfitQuery)}" autocomplete="off"></div>
                <span class="cps-meta">${filtered.length} / ${this.outfits.length} 件</span>
            </div>
            ${this.mixPreviewHtml({ character: null })}
            <div class="cps-outfit-list cps-gallery-grid" id="cps-outfit-closet-list">${this.outfitClosetListHtml({ outfits: filtered })}</div>`;
    },

    outfitPartIcon(partId) {
        const icons = {
            set: 'fa-layer-group',
            top: 'fa-shirt',
            bottom: 'fa-socks',
            dress: 'fa-person-dress',
            outerwear: 'fa-vest',
            underwear: 'fa-heart',
            footwear: 'fa-shoe-prints',
            accessory: 'fa-hat-cowboy',
            other: 'fa-shirt',
        };
        return icons[partId] || 'fa-shirt';
    },

    outfitCardHtml(outfit, historyCache = null) {
        const selected = this.mixOutfitIds.has(outfit.id);
        const badge = buildOutfitSourceBadge(outfit, this.characters);
        const preview = this.outfitPreviewInfo(outfit, historyCache);
        const url = preview?.blob ? this.trackUrl(preview.blob, this.wardrobeRenderUrls) : '';
        const partLabel = outfitPartLabel(outfit.category);
        const fullPrompt = outfitPromptText(outfit);
        const cardTitle = [outfit.name, partLabel, badge, fullPrompt].filter(Boolean).join(' · ');
        const promptOpen = this.expandedOutfitPromptIds.has(outfit.id);
        return `
            <article class="cps-outfit-card cps-gallery-card ${selected ? 'is-selected' : ''} ${promptOpen ? 'is-prompt-open' : ''}" data-outfit-id="${htmlValue(outfit.id)}" title="${htmlValue(cardTitle)}">
                <div class="cps-gallery-cover-wrap">
                    <button type="button" class="cps-gallery-cover" data-action="outfit-detail-open" data-id="${htmlValue(outfit.id)}" title="${htmlValue(cardTitle)}">
                        ${url
        ? `<img class="cps-gallery-img" src="${htmlValue(url)}" alt="${htmlValue(outfit.name)} 预览" loading="lazy">`
        : `<span class="cps-gallery-placeholder cps-gallery-placeholder-outfit"><i class="fa-solid ${this.outfitPartIcon(outfit.category)}"></i></span>`}
                        <span class="cps-card-owner cps-card-bottom-badge">${htmlValue(badge || partLabel)}</span>
                        <span class="cps-gallery-overlay cps-outfit-overlay">
                            <span class="cps-outfit-prompt cps-outfit-overlay-name" title="${htmlValue(cardTitle)}">${htmlValue(outfit.name)}</span>
                        </span>
                    </button>
                    <button type="button" class="cps-outfit-select" data-action="outfit-mix-toggle" data-id="${htmlValue(outfit.id)}" aria-pressed="${selected ? 'true' : 'false'}" title="${selected ? '移出混搭槽' : '加入混搭槽'}"><i class="${selected ? 'fa-solid fa-check' : 'fa-regular fa-square'}"></i></button>
                    <div class="cps-outfit-cover-actions">
                        ${(() => {
                            const activeChar = this.activeCharacter?.(this.uiState?.().activeCharacterId);
                            if (!activeChar) return '';
                            const isCur = activeChar.currentOutfitId === outfit.id;
                            return `<button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn${isCur ? ' is-active' : ''}" data-action="outfit-set-current" data-id="${htmlValue(outfit.id)}" data-char-id="${htmlValue(activeChar.id)}" title="${isCur ? `当前穿着：${htmlValue(activeChar.name)}` : `设为 ${htmlValue(activeChar.name)} 当前穿着`}" aria-label="设为当前穿着"><i class="fa-solid ${isCur ? 'fa-shirt' : 'fa-user-check'}"></i></button>`;
                        })()}
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="outfit-edit" data-id="${htmlValue(outfit.id)}" title="编辑服装" aria-label="编辑服装"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn" data-action="outfit-delete" data-id="${htmlValue(outfit.id)}" title="删除服装" aria-label="删除服装"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>
                ${promptOpen ? `<div class="cps-outfit-prompt-full" data-prompt-panel="${htmlValue(outfit.id)}">
                    <div class="cps-outfit-prompt-full-text">${htmlValue(fullPrompt)}</div>
                    <div class="cps-outfit-prompt-full-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-prompt-copy" data-id="${htmlValue(outfit.id)}"><i class="fa-solid fa-copy"></i>一键复制</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-prompt-preview" data-id="${htmlValue(outfit.id)}">收起</button>
                    </div>
                </div>` : ''}
                <div class="cps-outfit-card-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="append" title="把服装描述追加写入编辑区"><i class="fa-solid fa-file-import" aria-hidden="true"></i>写入</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-write" data-id="${htmlValue(outfit.id)}" data-mode="replace" title="把服装描述替换写入编辑区"><i class="fa-solid fa-rotate" aria-hidden="true"></i>替换</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="outfit-prompt-preview" data-id="${htmlValue(outfit.id)}" title="预览完整提示词" aria-expanded="${promptOpen ? 'true' : 'false'}"><i class="fa-solid fa-eye" aria-hidden="true"></i>预览</button>
                </div>
            </article>`;
    },

    async setCharacterCurrentOutfitFlow(outfitId, characterId = '') {
        const outfit = (this.outfits || []).find((item) => item.id === outfitId);
        if (!outfit) {
            toast('未找到该服装记录。', 'warning');
            return null;
        }
        const charId = characterId || this.uiState?.().activeCharacterId || '';
        const character = this.activeCharacter?.(charId);
        if (!character) {
            toast('请先进入某个角色详情后再设为当前穿着。', 'info');
            return null;
        }
        const oneShotBridge = (() => {
            try { if (typeof globalThis.__ubOneShotPromptBridge?.push === 'function') return globalThis.__ubOneShotPromptBridge; } catch { /* ignore */ }
            try {
                if (globalThis.parent && globalThis.parent !== globalThis && typeof globalThis.parent.__ubOneShotPromptBridge?.push === 'function') {
                    return globalThis.parent.__ubOneShotPromptBridge;
                }
            } catch { /* ignore */ }
            return null;
        })();
        const applyWear = async (pushToStory = false) => {
            const updated = normalizeCharacter({
                ...character,
                currentOutfitId: outfit.id,
                updatedAt: new Date().toISOString(),
            });
            await saveCharacter(updated);
            await this.reloadWardrobeData?.().catch(() => {});
            this.renderWardrobe?.();
            this.renderRpFloatWindow?.();
            if (pushToStory && oneShotBridge) {
                try {
                    const summary = `【换装同步】${character.name} 现在换上了「${outfit.name}」${outfit.prompt ? `（${String(outfit.prompt).slice(0, 120)}）` : ''}。`;
                    const res = await oneShotBridge.push({
                        source: 'comfy_outfit',
                        category: '换装同步',
                        title: `${character.name} 换装`,
                        content: summary,
                        visibility: 'mention',
                        peer: character.name,
                    });
                    if (res && res.ok === false) {
                        throw new Error(res.reason || '状态栏未启用一次性注入槽');
                    }
                    toast(`已设为「${character.name}」当前穿着，并已推入下轮正文。`, 'success');
                    return updated;
                } catch (err) {
                    toast(`已设为当前穿着，但推入正文失败：${err?.message || err}`, 'warning');
                    return updated;
                }
            }
            toast(`已将「${outfit.name}」设为「${character.name}」的当前穿着。`, 'success');
            return updated;
        };
        if (!oneShotBridge) {
            return applyWear(false);
        }
        return new Promise((resolve) => {
            let settled = false;
            const modal = this.openAppDialog({
                title: '👗 设为当前穿着',
                subtitle: `将「${outfit.name}」设为「${character.name}」当前穿着的服装。`,
                body: `
                    <label class="cps-check" style="margin-top:4px">
                        <input type="checkbox" id="cps-wear-push-oneshot">
                        <span>同时把本次换装推入下轮正文（可选，勾选后生效）</span>
                    </label>`,
                onClose: () => {
                    if (!settled) { settled = true; resolve(null); }
                },
            });
            const footer = document.createElement('div');
            footer.className = 'cps-form-actions';
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'cps-btn cps-btn-ghost';
            cancelBtn.textContent = '取消';
            cancelBtn.addEventListener('click', () => modal.close());
            const confirmBtn = document.createElement('button');
            confirmBtn.type = 'button';
            confirmBtn.className = 'cps-btn cps-btn-primary';
            confirmBtn.textContent = '确认换上';
            confirmBtn.addEventListener('click', async () => {
                if (settled) return;
                settled = true;
                const pushChecked = Boolean(modal.body.querySelector('#cps-wear-push-oneshot')?.checked);
                modal.close();
                resolve(await applyWear(pushChecked));
            });
            footer.append(cancelBtn, confirmBtn);
            modal.footer.appendChild(footer);
            modal.footer.hidden = false;
        });
    },

    outfitClosetListHtml({ outfits = [] } = {}) {
        if (!this.outfits.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-shirt"></i>衣柜还是空的。点上方「新建服装」手动添加，或用「从世界书 / 数据库提取」批量入库。</div>';
        }
        if (!outfits.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>没有符合筛选条件的服装。</div>';
        }
        const pageSize = 36;
        const limit = Math.max(pageSize, Number(this.outfitClosetLimit) || pageSize);
        const visible = outfits.slice(0, limit);
        const historyCache = this.buildOutfitHistoryCache();
        const cards = visible.map((outfit) => this.outfitCardHtml(outfit, historyCache)).join('');
        if (outfits.length <= visible.length) return cards;
        return `${cards}<div class="cps-grid-more"><span>已显示 ${visible.length} / ${outfits.length} 件</span><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="outfit-closet-more"><i class="fa-solid fa-chevron-down"></i>显示更多（剩余 ${outfits.length - visible.length} 件）</button></div>`;
    },

    renderOutfitClosetList() {
        const el = this.root?.querySelector('#cps-outfit-closet-list');
        if (!el) return;
        const category = this.uiState().activeOutfitPart || 'all';
        const filtered = filterOutfits(this.outfits, { category, query: this.outfitQuery });
        el.innerHTML = this.outfitClosetListHtml({ outfits: filtered });
        const detailCount = this.root?.querySelector('#cps-detail-outfit-count');
        if (detailCount) detailCount.textContent = `${filtered.length} / ${this.outfits.length} 件`;
    },

    filterLibraryOutfitItems(data) {
        const part = this.libraryOutfitPart || 'all';
        const buckets = data.buckets || {};
        let list;
        if (part === 'all') {
            list = [];
            for (const id of [...OUTFIT_PART_IDS, 'other']) list.push(...(buckets[id] || []));
        } else {
            list = buckets[part] || [];
        }
        const needle = String(this.libraryOutfitQuery || '').trim().toLowerCase();
        if (!needle) return list;
        return list.filter((item) => `${item.zh || ''} ${item.en || ''} ${item.categoryName || ''}`.toLowerCase().includes(needle));
    },

    libraryOutfitPageHtml() {
        const data = collectLibraryOutfitBuckets(this.tags, this.categories);
        const activePart = this.libraryOutfitPart || 'all';
        const filtered = this.filterLibraryOutfitItems(data);
        const partChips = [this.filterChip('全部', 'all', activePart === 'all', 'library-outfit-part', { count: data.total, part: 'all' })];
        for (const part of OUTFIT_PARTS) {
            partChips.push(this.filterChip(part.short, part.id, activePart === part.id, 'library-outfit-part', { count: data.counts[part.id] || 0, part: part.id, extraClass: part.id === 'nsfw' ? 'is-nsfw' : '' }));
        }
        partChips.push(this.filterChip('其他服饰', 'other', activePart === 'other', 'library-outfit-part', { count: data.counts.other || 0, part: 'other' }));
        const slot = this.libraryOutfitSlot || [];
        const slotHtml = slot.length
            ? `<div class="cps-mix-tray" id="cps-library-slot">
                    <span class="cps-mix-tray-title"><i class="fa-solid fa-bag-shopping"></i>穿搭槽 ${slot.length} 件：${slot.map((item) => `<span class="cps-mix-tag">${htmlValue(item.zh || item.en)}<button type="button" data-action="library-outfit-slot-remove" data-id="${htmlValue(item.id)}" title="移除" aria-label="移除 ${htmlValue(item.zh || item.en)}">×</button></span>`).join('')}</span>
                    <span class="cps-mix-tray-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="library-outfit-slot-write" data-mode="append">穿搭槽写入（追加）</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="library-outfit-slot-write" data-mode="replace">替换写入</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="library-outfit-slot-clear">清空</button>
                    </span>
                </div>`
            : '';
        return `
            <div class="cps-library-outfit-note"><i class="fa-solid fa-lock"></i>只读映射：直接读取本地标签库中含「服饰 / 服装 / 汉服 / 鞋 / 配饰 / 内衣 / 穿搭」等分类的标签，不会把标签复制进衣柜数据库。</div>
            <div class="cps-wardrobe-filters cps-outfit-part-filters">
                <span class="cps-filter-label">部位</span>
                <div class="cps-filter-chips">${partChips.join('')}</div>
            </div>
            <div class="cps-wardrobe-search-row">
                <div class="cps-searchbox"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="cps-library-outfit-search" class="cps-input" type="search" placeholder="搜索标签库服饰中文或英文" value="${htmlValue(this.libraryOutfitQuery)}" autocomplete="off"></div>
                <span class="cps-meta" id="cps-library-outfit-count">${filtered.length} 个标签 · 来自 ${data.categories.length} 个分类</span>
            </div>
            ${slotHtml}
            <div class="cps-library-outfit-list" id="cps-library-outfit-list">${this.libraryOutfitListHtml()}</div>`;
    },

    libraryOutfitListHtml() {
        const data = collectLibraryOutfitBuckets(this.tags, this.categories);
        if (!data.total) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-book"></i>当前标签库里没有服饰相关分类（服饰 / 服装 / 汉服 / 鞋 / 配饰 / 内衣 / 穿搭 等）。</div>';
        }
        const all = this.filterLibraryOutfitItems(data);
        if (!all.length) {
            return '<div class="cps-inline-empty"><i class="fa-solid fa-filter"></i>没有匹配的服饰标签。</div>';
        }
        const visible = all.slice(0, this.libraryOutfitLimit);
        return `
            <div class="cps-library-outfit-grid">
                ${visible.map((item) => `
                    <article class="cps-lib-outfit-item" data-tag-id="${htmlValue(item.id)}">
                        <div class="cps-lib-outfit-main">
                            <b>${htmlValue(item.zh || item.en)}</b>
                            <span class="cps-meta">${htmlValue(item.en)}</span>
                            <span class="cps-badge cps-badge-part">${htmlValue(outfitPartLabel(item.part === 'other' ? 'other' : item.part))}</span>
                            ${item.categoryName ? `<span class="cps-meta">${htmlValue(item.categoryName)}</span>` : ''}
                        </div>
                        <div class="cps-lib-outfit-actions">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="library-outfit-add" data-id="${htmlValue(item.id)}">加入穿搭槽</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="library-outfit-write" data-id="${htmlValue(item.id)}" data-mode="append">写入</button>
                        </div>
                    </article>`).join('')}
            </div>
            ${all.length > visible.length ? `<div class="cps-grid-more"><button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="library-outfit-more">显示更多（已显示 ${visible.length} / ${all.length}）</button></div>` : ''}`;
    },

    renderLibraryOutfitList() {
        if (!this.root) return;
        const listEl = this.root.querySelector('#cps-library-outfit-list');
        if (!listEl) return;
        listEl.innerHTML = this.libraryOutfitListHtml();
        const countEl = this.root.querySelector('#cps-library-outfit-count');
        if (countEl) {
            const data = collectLibraryOutfitBuckets(this.tags, this.categories);
            countEl.textContent = `${this.filterLibraryOutfitItems(data).length} 个标签 · 来自 ${data.categories.length} 个分类`;
        }
    },

    /* ----------------------- outfit detail dialog ----------------------- */

    outfitPreviewFrameHtml(outfit, bucket) {
        const preview = this.outfitPreviewInfo(outfit);
        const url = preview?.blob ? this.trackUrl(preview.blob, bucket) : '';
        if (!url) {
            return `<div class="cps-gallery-placeholder cps-gallery-placeholder-outfit cps-outfit-preview-placeholder"><i class="fa-solid ${this.outfitPartIcon(outfit?.category || 'set')}"></i><span>${htmlValue(outfitPartLabel(outfit?.category || 'set'))} · 暂无预览图</span></div>`;
        }
        return `<img src="${htmlValue(url)}" alt="${htmlValue(outfit?.name || '服装预览')}" class="cps-outfit-preview-img">`;
    },

    openOutfitDialog(id = '') {
        const existing = id ? this.outfits.find((outfit) => outfit.id === id) : null;
        const draft = existing || normalizeOutfit({ name: '', category: 'set', style: 'moss', prompt: '', sourceType: 'manual', sourceName: '手动' });
        const modalUrls = [];
        const state = {
            record: existing ? normalizeOutfit(existing) : null,
            draft: { ...draft, previewHistoryId: draft.previewHistoryId || '' },
            pickerSource: existing?.sourceCharacterId ? 'character' : 'all',
            generatedResult: null,
            purePromptOpen: true,
            purePromptDirty: false,
            urls: modalUrls,
        };
        const initialPurePrompt = buildOutfitOnlyPrompt(draft, { style: draft.style }).positive;
        const modal = this.openAppDialog({
            title: existing ? `编辑服装 · ${existing.name}` : '新建服装预设',
            subtitle: '服装只记录服装本身；可设置预览图，或一键生成无人物纯服装预览图。',
            wide: true,
            extraClass: 'cps-outfit-dialog',
            onClose: () => {
                this.revokeUrls(modalUrls);
            },
            body: `
                <div class="cps-outfit-detail" id="cps-outfit-detail">
                    <div class="cps-outfit-detail-layout">
                        <div class="cps-outfit-detail-preview">
                            <div class="cps-outfit-preview-frame" id="cps-outfit-preview-frame">${this.outfitPreviewFrameHtml(state.record || state.draft, modalUrls)}</div>
                            <div class="cps-outfit-preview-actions">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="pick-toggle"><i class="fa-solid fa-images"></i>从图库选择预览图</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="upload"><i class="fa-solid fa-upload"></i>本地上传预览图</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="generate"><i class="fa-solid fa-wand-magic-sparkles"></i>生成纯服装预览图（无人物）</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-outfit-action="generate" data-regenerate="1"><i class="fa-solid fa-rotate-right"></i>不满意，换种子重生成</button>
                            </div>
                            <div class="cps-outfit-pure-prompt ${state.purePromptOpen ? 'is-open' : 'is-collapsed'}" id="cps-outfit-pure-prompt-panel">
                                <div class="cps-outfit-pure-prompt-head">
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-outfit-action="pure-prompt-toggle" aria-expanded="${state.purePromptOpen ? 'true' : 'false'}"><i class="fa-solid fa-chevron-${state.purePromptOpen ? 'down' : 'right'}"></i>查看 / 微调纯服装生图提示词</button>
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-outfit-action="pure-prompt-reset"><i class="fa-solid fa-rotate-left"></i>恢复默认模板</button>
                                </div>
                                <div class="cps-outfit-pure-prompt-body" id="cps-outfit-pure-prompt-body" ${state.purePromptOpen ? '' : 'hidden'}>
                                    <textarea id="cps-outfit-pure-prompt" class="cps-input cps-code-editor" rows="5" spellcheck="false" aria-label="纯服装生图提示词">${htmlValue(initialPurePrompt)}</textarea>
                                    <span class="cps-meta" id="cps-outfit-pure-prompt-note">随「服装描述」与「风格」实时更新；手动修改后优先按上方提示词提交生图，点「恢复默认模板」可重新同步。</span>
                                </div>
                            </div>
                            <div class="cps-outfit-gallery-picker" id="cps-outfit-gallery-picker" hidden>
                                <div class="cps-outfit-picker-head">
                                    <div class="cps-segmented" role="group" aria-label="图库来源">
                                        <button type="button" data-outfit-action="picker-source" data-source="character">当前角色图库</button>
                                        <button type="button" data-outfit-action="picker-source" data-source="all">全部历史图库</button>
                                    </div>
                                    <span class="cps-meta">点选任意一张即设为服装预览图</span>
                                </div>
                                <div class="cps-outfit-picker-grid" id="cps-outfit-picker-grid"></div>
                            </div>
                            <div class="cps-outfit-generate-result" id="cps-outfit-generate-result"></div>
                        </div>
                        <div class="cps-outfit-detail-fields">
                            <label class="cps-field"><span>服装名称</span><input id="cps-outfit-name" class="cps-input" type="text" value="${existing ? htmlValue(draft.name) : ''}" placeholder="例如 顾采薇·月白汉服"></label>
                            <div class="cps-settings-grid cps-settings-grid-3">
                                <label class="cps-field"><span>部位分类</span><select id="cps-outfit-category" class="cps-input cps-select">${OUTFIT_PARTS.map((part) => `<option value="${part.id}" ${selectedValue(draft.category, part.id)}>${htmlValue(part.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>题材风格</span><select id="cps-outfit-style-theme" class="cps-input cps-select"><option value="">自动识别（${htmlValue(OUTFIT_STYLE_THEMES.find((t) => t.id === inferOutfitStyleTheme(draft))?.label || '现代日常')}）</option>${OUTFIT_STYLE_THEMES.map((t) => `<option value="${t.id}" ${selectedValue(draft.styleTheme || '', t.id)}>${htmlValue(t.label)}</option>`).join('')}</select></label>
                                <label class="cps-field"><span>画风格式</span><select id="cps-outfit-style" class="cps-input cps-select">${CHARACTER_STYLES.map((style) => `<option value="${style.id}" ${selectedValue(draft.style, style.id)}>${htmlValue(style.label)}</option>`).join('')}</select></label>
                            </div>
                            <label class="cps-field"><span>来源角色</span><input id="cps-outfit-source-input" class="cps-input" type="text" value="${htmlValue(draft.sourceCharacterName || '')}" readonly placeholder="无（独立服装）"></label>
                            <label class="cps-field"><span>@触发别名（逗号分隔，用于提示词 @服装名 快捷替换）</span><input id="cps-outfit-aliases" class="cps-input" type="text" value="${existing ? htmlValue((draft.aliases || []).join(', ')) : ''}" placeholder="例如 月白汉服, 校服"></label>
                            <label class="cps-field"><span>服装描述 / 提示词</span><textarea id="cps-outfit-prompt" class="cps-input" rows="5" placeholder="例如：月白色交领汉服，宽袖长裙，腰间系淡青色丝带。">${htmlValue(draft.prompt)}</textarea></label>
                            <div class="cps-meta" id="cps-outfit-detail-meta">${state.record ? `上次更新：${htmlValue(formatDateTime(state.record.updatedAt))}` : '新建后会自动保存到衣柜数据库'}</div>
                        </div>
                    </div>
                </div>`,
        });

        const saveFromForm = async ({ silent = false, closeAfter = false } = {}) => {
            const name = String(modal.body.querySelector('#cps-outfit-name').value || '').trim();
            const prompt = String(modal.body.querySelector('#cps-outfit-prompt').value || '').trim();
            const category = normalizeOutfitPart(modal.body.querySelector('#cps-outfit-category').value, 'set');
            const styleTheme = normalizeOutfitStyleTheme(modal.body.querySelector('#cps-outfit-style-theme')?.value || '', '');
            const style = normalizeCharacterStyle(modal.body.querySelector('#cps-outfit-style').value, 'moss');
            if (!name) {
                toast('服装名称不能为空。', 'error');
                return null;
            }
            if (!prompt) {
                toast('服装描述不能为空。', 'error');
                return null;
            }
            const base = state.record || {};
            const record = normalizeOutfit({
                ...base,
                id: base.id || makeWardrobeId('outfit'),
                name,
                aliases: normalizeAliases(modal.body.querySelector('#cps-outfit-aliases')?.value || '', name),
                category,
                styleTheme,
                style,
                prompt,
                sourceType: base.sourceType || 'manual',
                sourceName: base.sourceName || '手动',
                sourceCharacterId: base.sourceCharacterId || '',
                sourceCharacterName: base.sourceCharacterName || '',
                previewHistoryId: state.draft.previewHistoryId || '',
                previewBlob: state.draft.previewBlob || null,
                previewThumbBlob: state.draft.previewThumbBlob || null,
                updatedAt: new Date().toISOString(),
            });
            await saveOutfit(record);
            state.record = record;
            await this.reloadWardrobeData();
            this.renderWardrobe();
            const metaEl = modal.body.querySelector('#cps-outfit-detail-meta');
            if (metaEl) metaEl.textContent = `上次更新：${formatDateTime(record.updatedAt)}`;
            if (!silent) toast(base.id ? '服装已更新。' : `服装「${record.name}」已保存。`, 'success');
            if (closeAfter) modal.close();
            return record;
        };

        const refreshPreview = () => {
            const frame = modal.body.querySelector('#cps-outfit-preview-frame');
            if (frame) frame.innerHTML = this.outfitPreviewFrameHtml(state.record || state.draft, modalUrls);
        };

        const purePromptNoteText = () => (state.purePromptDirty
            ? '已手动修改：生成时优先使用上方提示词，点「恢复默认模板」可重新同步服装描述。'
            : '随「服装描述」与「风格」实时更新；手动修改后优先按上方提示词提交生图，点「恢复默认模板」可重新同步。');

        const refreshPurePrompt = ({ force = false } = {}) => {
            const textarea = modal.body.querySelector('#cps-outfit-pure-prompt');
            const note = modal.body.querySelector('#cps-outfit-pure-prompt-note');
            if (note) note.textContent = purePromptNoteText();
            if (!textarea) return;
            if (!force && state.purePromptDirty) return;
            const prompt = String(modal.body.querySelector('#cps-outfit-prompt')?.value || '').trim();
            const style = normalizeCharacterStyle(modal.body.querySelector('#cps-outfit-style')?.value, 'moss');
            textarea.value = buildOutfitOnlyPrompt({ prompt, style }, { style }).positive;
        };

        modal.body.addEventListener('input', (event) => {
            if (event.target.id === 'cps-outfit-prompt') {
                refreshPurePrompt();
            } else if (event.target.id === 'cps-outfit-pure-prompt') {
                state.purePromptDirty = true;
                const note = modal.body.querySelector('#cps-outfit-pure-prompt-note');
                if (note) note.textContent = purePromptNoteText();
            }
        });

        modal.body.addEventListener('change', (event) => {
            if (event.target.id === 'cps-outfit-style') {
                refreshPurePrompt();
            }
        });

        const renderPickerGrid = () => {
            const grid = modal.body.querySelector('#cps-outfit-picker-grid');
            if (!grid) return;
            modal.body.querySelectorAll('[data-outfit-action="picker-source"]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.source === state.pickerSource);
            });
            const targetCharacterId = state.record?.sourceCharacterId || this.uiState().activeCharacterId;
            const records = (this.historyRecords || []).filter((record) => record.images?.[0] && (state.pickerSource === 'all' || (record.characterIds || []).includes(targetCharacterId)));
            if (!records.length) {
                grid.innerHTML = `<div class="cps-inline-empty cps-inline-empty-sm"><i class="fa-solid fa-images"></i>${state.pickerSource === 'character' ? '当前角色图库还没有图片，可切到「全部历史图库」选择。' : '总历史里还没有图片。'}</div>`;
                return;
            }
            grid.innerHTML = records.map((record) => {
                const image = record.images[0];
                const url = this.trackUrl(image.thumbBlob || image.blob, modalUrls);
                return `<button type="button" class="cps-outfit-picker-item" data-outfit-action="pick-history" data-history-id="${htmlValue(record.id)}" title="设为服装预览图">${url ? `<img src="${htmlValue(url)}" alt="图库图片" loading="lazy">` : '<span class="cps-meta">无图</span>'}</button>`;
            }).join('');
        };

        const showGenerated = (result) => {
            const box = modal.body.querySelector('#cps-outfit-generate-result');
            if (!box) return;
            const image = result?.images?.[0];
            const url = image?.blob ? this.trackUrl(image.blob, modalUrls) : '';
            box.innerHTML = url
                ? `<div class="cps-outfit-generated"><img src="${htmlValue(url)}" alt="纯服装生成结果"><span class="cps-meta">已自动设为该服装预览图并写入总历史（服装静物，seed ${htmlValue(result.seed)}）</span></div>`
                : '';
        };

        modal.body.addEventListener('click', async (event) => {
            const btn = event.target.closest?.('[data-outfit-action]');
            if (!btn) return;
            event.preventDefault();
            const action = btn.dataset.outfitAction;
            try {
                if (action === 'pure-prompt-toggle') {
                    state.purePromptOpen = !state.purePromptOpen;
                    const bodyEl = modal.body.querySelector('#cps-outfit-pure-prompt-body');
                    if (bodyEl) bodyEl.hidden = !state.purePromptOpen;
                    btn.setAttribute('aria-expanded', state.purePromptOpen ? 'true' : 'false');
                    const chevron = btn.querySelector('i');
                    if (chevron) chevron.className = `fa-solid fa-chevron-${state.purePromptOpen ? 'down' : 'right'}`;
                    return;
                }
                if (action === 'pure-prompt-reset') {
                    state.purePromptDirty = false;
                    refreshPurePrompt({ force: true });
                    toast('已恢复默认纯服装生图提示词模板。', 'info');
                    return;
                }
                if (action === 'pick-toggle') {
                    const picker = modal.body.querySelector('#cps-outfit-gallery-picker');
                    if (!picker) return;
                    picker.hidden = !picker.hidden;
                    if (!picker.hidden) renderPickerGrid();
                    return;
                }
                if (action === 'picker-source') {
                    state.pickerSource = btn.dataset.source === 'character' ? 'character' : 'all';
                    renderPickerGrid();
                    return;
                }
                if (action === 'pick-history') {
                    const record = (this.historyRecords || []).find((item) => item.id === btn.dataset.historyId);
                    const image = record?.images?.[0];
                    if (!record || !image) return;
                    if (state.record) {
                        const updated = normalizeOutfit({ ...state.record, previewHistoryId: record.id, previewBlob: null, previewThumbBlob: null, updatedAt: new Date().toISOString() });
                        await saveOutfit(updated);
                        state.record = updated;
                        await this.reloadWardrobeData();
                        this.renderWardrobe();
                    } else {
                        state.draft.previewHistoryId = record.id;
                        state.draft.previewBlob = null;
                        state.draft.previewThumbBlob = null;
                    }
                    refreshPreview();
                    toast('已设为服装预览图。', 'success');
                    return;
                }
                if (action === 'upload') {
                    const file = await pickFile({ accept: 'image/*' });
                    if (!file) return;
                    const blob = file;
                    const thumb = await createImageThumbnail(blob).catch(() => null);
                    if (state.record) {
                        const updated = normalizeOutfit({ ...state.record, previewBlob: blob, previewThumbBlob: thumb, previewHistoryId: '', updatedAt: new Date().toISOString() });
                        await saveOutfit(updated);
                        state.record = updated;
                        await this.reloadWardrobeData();
                        this.renderWardrobe();
                    } else {
                        state.draft.previewBlob = blob;
                        state.draft.previewThumbBlob = thumb;
                        state.draft.previewHistoryId = '';
                    }
                    refreshPreview();
                    toast('已上传服装预览图。', 'success');
                    return;
                }
                if (action === 'generate') {
                    const promptOverride = String(modal.body.querySelector('#cps-outfit-pure-prompt')?.value || '').trim();
                    const saved = await saveFromForm({ silent: true });
                    if (!saved) return;
                    const regenerate = btn.dataset.regenerate === '1';
                    await this.generatePureOutfitPreview(saved.id, {
                        regenerate,
                        promptOverride,
                        onResult: (result) => {
                            const updated = this.outfits.find((item) => item.id === saved.id) || saved;
                            state.record = normalizeOutfit(updated);
                            refreshPreview();
                            showGenerated(result);
                        },
                    });
                    return;
                }
            } catch (error) {
                this.reportError(error, '服装详情操作失败');
            }
        });

        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const save = document.createElement('button');
        save.type = 'button';
        save.className = 'cps-btn cps-btn-primary';
        save.textContent = existing ? '保存修改' : '保存服装';
        save.addEventListener('click', async () => {
            const saved = await saveFromForm({ closeAfter: true });
            if (!saved) return;
        });
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    },

    /* ---------------------- pure outfit generation ---------------------- */

    async generatePureOutfitPreview(outfitId, { regenerate = false, onResult = null, promptOverride = '' } = {}) {
        const outfit = this.outfits.find((item) => item.id === outfitId);
        if (!outfit) {
            toast('找不到要生成预览的服装。', 'error');
            return;
        }
        const built = buildOutfitOnlyPrompt(outfit, { style: outfit.style, promptOverride });
        await this.generate({
            mode: 'outfit-only',
            outfitId,
            outfit,
            prompt: built,
            regenerate,
            onSuccess: async (result) => {
                const image = result?.images?.[0];
                const latest = this.outfits.find((item) => item.id === outfitId) || outfit;
                const updated = normalizeOutfit({
                    ...latest,
                    previewHistoryId: result.record?.id || '',
                    previewBlob: image?.blob || null,
                    previewThumbBlob: image?.thumbBlob || image?.thumb || null,
                    updatedAt: new Date().toISOString(),
                });
                await saveOutfit(updated);
                await this.reloadWardrobeData();
                this.renderWardrobe();
                toast('纯服装预览图已生成并设为服装封面。', 'success', { hint: `seed ${result.seed}` });
                if (typeof onResult === 'function') onResult(result);
            },
            onError: (error) => {
                if (typeof onResult === 'function') onResult(null);
                this.reportError(error, '生成纯服装预览图失败');
            },
        });
    },

    /* --------------------------- quick workbench --------------------------- */

    quickClassifyHtml() {
        const chars = (this.pendingClassifyCharacterIds || []).map((id) => this.activeCharacter(id)).filter(Boolean);
        const loraLinked = chars.some((character) => character.autoApplyBoundLoras && (character.boundLoras || []).length);
        return `<span class="cps-quick-classify-label">归类到：</span>
            ${chars.length
        ? chars.map((character) => `<span class="cps-classify-chip" data-character-id="${htmlValue(character.id)}">${htmlValue(character.name)}<button type="button" data-action="quick-remove-character" data-id="${htmlValue(character.id)}" aria-label="取消归类 ${htmlValue(character.name)}">×</button></span>`).join('')
        : '<span class="cps-meta">未指定（仅进总图库）</span>'}
            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-add-character"><i class="fa-solid fa-plus"></i>添加</button>
            ${loraLinked ? '<span class="cps-quick-lora-note"><i class="fa-solid fa-link"></i>已联动角色绑定 LoRA</span>' : ''}`;
    },

    quickSummaryText() {
        const text = String(this.editorText || '').replace(/\s+/g, ' ').trim();
        const chars = (this.pendingClassifyCharacterIds || []).map((id) => this.activeCharacter(id)).filter(Boolean);
        const classify = chars.length ? `归类 ${chars.map((character) => character.name).join('、')}` : '未指定归类';
        if (!text) return `提示词为空 · ${classify}`;
        const clipped = text.length > 40 ? `${text.slice(0, 40)}…` : text;
        return `${clipped} · ${classify}`;
    },

    wardrobeAllSelectedSummary() {
        const charSet = this.selectedCharacterIds instanceof Set ? this.selectedCharacterIds : new Set();
        const outfitSet = this.mixOutfitIds instanceof Set ? this.mixOutfitIds : new Set();
        const comboSet = this.presetSelectedSet('outfitCombo');
        const poseSet = this.presetSelectedSet('pose');
        const sceneSet = this.presetSelectedSet('scene');
        const fullSet = this.presetSelectedSet('fullCombo');
        const characters = (this.characters || []).filter((c) => charSet.has(c.id));
        const outfits = (this.outfits || []).filter((o) => outfitSet.has(o.id));
        const outfitCombos = (this.outfitCombos || []).filter((c) => comboSet.has(c.id));
        const poses = (this.posePresets || []).filter((p) => poseSet.has(p.id));
        const scenes = (this.scenePresets || []).filter((s) => sceneSet.has(s.id));
        const fullCombos = (this.fullCombos || []).filter((f) => fullSet.has(f.id));
        const outfitTotal = outfits.length + outfitCombos.length;
        const parts = [];
        if (characters.length) parts.push(`角色 ${characters.length}`);
        if (outfitTotal) parts.push(`服装 ${outfitTotal}`);
        if (poses.length) parts.push(`动作 ${poses.length}`);
        if (scenes.length) parts.push(`场景 ${scenes.length}`);
        if (fullCombos.length) parts.push(`完整搭配 ${fullCombos.length}`);
        const total = characters.length + outfitTotal + poses.length + scenes.length + fullCombos.length;
        return {
            characters,
            outfits,
            outfitCombos,
            poses,
            scenes,
            fullCombos,
            total,
            summaryText: parts.join(' · '),
        };
    },

    clearAllWardrobeSelections() {
        this.selectedCharacterIds?.clear?.();
        this.mixOutfitIds?.clear?.();
        for (const k of ['outfitCombo', 'pose', 'scene', 'fullCombo']) {
            this.presetSelectedSet(k).clear();
        }
        this.renderWardrobe();
        this.renderQuickWorkbench?.();
        toast('已清空衣柜跨页勾选。', 'info');
    },

    async wardrobeBundleWriteFlow(mode = 'append') {
        const bundle = this.wardrobeAllSelectedSummary();
        if (!bundle.total) {
            toast('请先在衣柜各页签勾选要导入的条目。', 'info');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        const s = this.directorSlots;
        const useAt = this.useWardrobeAtWrite();
        const skipped = [];

        // In replace mode, clear all unlocked slots & metadata upfront so unselected categories leave no stale state
        if (mode === 'replace') {
            if (!s.characterLocked) {
                s.character = '';
                s.characterNames = [];
                s.primaryCharacterId = '';
                s.actors = [];
                s.activeActorIndex = 0;
                this.autoClassifyCharacterIds = new Set();
                this.manualClassifyCharacterIds = new Set();
                this.pendingClassifyCharacterIds = [];
            }
            if (!s.outfitLocked) {
                s.outfit = '';
                s.outfitNames = [];
            }
            if (!s.sceneLocked) {
                s.scene = '';
                s.activeTweaks = [];
            }
        }

        // 1. Characters -> character slot (auto multi-actor when >= 2)
        if (bundle.characters.length) {
            if (s.characterLocked) {
                skipped.push('角色槽已锁定');
            } else {
                let merged = [];
                if (mode === 'append') {
                    const existingIds = Array.isArray(s.actors) && s.actors.length
                        ? s.actors.map((a) => a.characterId).filter(Boolean)
                        : (this.pendingClassifyCharacterIds || []);
                    const seen = new Set();
                    for (const eid of existingIds) {
                        const found = (this.characters || []).find((c) => c.id === eid);
                        if (found && !seen.has(found.id)) { seen.add(found.id); merged.push(found); }
                    }
                    for (const c of bundle.characters) {
                        if (!seen.has(c.id)) { seen.add(c.id); merged.push(c); }
                    }
                } else {
                    merged = bundle.characters;
                }
                const prevActorMap = new Map((s.actors || []).map((a) => [a.characterId, a]));
                const charEntries = merged.map((c) => ({
                    c,
                    text: useAt ? this.presetAtToken(c, this.characterAppearanceWithTrigger(c)) : this.characterAppearanceWithTrigger(c),
                })).filter((x) => x.text);
                if (charEntries.length) {
                    s.character = joinPromptFragments(charEntries.map((x) => x.text));
                    s.characterNames = charEntries.map((x) => x.c.name);
                    this.pendingClassifyCharacterIds = charEntries.map((x) => x.c.id);
                    if (charEntries.length >= 2) {
                        s.actors = charEntries.map((x) => ({
                            characterId: x.c.id,
                            name: x.c.name,
                            character: x.text,
                            outfit: prevActorMap.get(x.c.id)?.outfit || '',
                        }));
                        s.activeActorIndex = 0;
                        s.primaryCharacterId = '';
                    } else {
                        s.actors = [];
                        s.activeActorIndex = 0;
                        s.primaryCharacterId = !useAt ? charEntries[0].c.id : '';
                    }
                }
            }
        }

        // 2. Outfits + OutfitCombos -> outfit slot (routes to active actor when multi-actor)
        const outfitTokens = [];
        const outfitNames = [];
        for (const o of bundle.outfits) {
            const tok = useAt ? this.presetAtToken(o, outfitPromptText(o)) : outfitPromptText(o);
            if (tok) { outfitTokens.push(tok); outfitNames.push(o.name); }
        }
        for (const oc of bundle.outfitCombos) {
            const raw = String(oc.prompt || '').trim();
            const fb = this.directorStyle?.() === 'moss' ? normalizeMossOutfitText(stripOutfitWearingText(raw)) : stripOutfitWearingText(raw);
            const tok = useAt ? this.presetAtToken(oc, fb) : fb;
            if (tok) { outfitTokens.push(tok); outfitNames.push(oc.name); }
        }
        if (outfitTokens.length) {
            if (s.outfitLocked) {
                skipped.push('服装槽已锁定');
            } else {
                const combined = joinPromptFragments(outfitTokens);
                this.writeOutfitTextToDirectorSlot(combined, outfitNames, mode);
            }
        }

        // 3. Poses + Scenes -> scene slot
        const sceneTokens = [];
        for (const p of bundle.poses) {
            const tok = useAt ? this.presetAtToken(p, p.prompt) : String(p.prompt || '').trim();
            if (tok) sceneTokens.push(tok);
        }
        for (const sc of bundle.scenes) {
            const raw = String(sc.prompt || sc.scene || '').trim();
            const tok = useAt ? this.presetAtToken(sc, raw) : raw;
            if (tok) sceneTokens.push(tok);
        }
        if (sceneTokens.length) {
            if (s.sceneLocked) {
                skipped.push('剧情槽已锁定');
            } else {
                const combined = joinPromptFragments(sceneTokens);
                const cur = String(s.scene || '').trim();
                s.scene = (mode === 'replace' || !cur) ? combined : joinPromptFragments([cur, combined]);
            }
        }

        // 4. FullCombos -> outfit + scene slots (character-free)
        if (bundle.fullCombos.length) {
            for (let i = 0; i < bundle.fullCombos.length; i += 1) {
                const fc = bundle.fullCombos[i];
                const fcMode = (mode === 'replace' && i === 0 && !outfitTokens.length && !sceneTokens.length) ? 'replace' : 'append';
                const fcConnectors = fc.connectors || {};
                if (!s.connectorOutfit) s.connectorOutfit = fcConnectors.outfit || ', wearing ';
                if (!s.connectorScene) s.connectorScene = fcConnectors.scene || ', ';
                const fcToken = useAt && typeof this.presetAtToken === 'function' ? this.presetAtToken(fc, '') : '';
                const fcHasSplitIds = Boolean(
                    (Array.isArray(fc.outfitSlot?.outfitIds) && fc.outfitSlot.outfitIds.length)
                    || (Array.isArray(fc.outfitSlot?.outfitComboIds) && fc.outfitSlot.outfitComboIds.length)
                    || fc.outfitSlot?.outfitComboId
                    || (Array.isArray(fc.poseSlot?.posePresetIds) && fc.poseSlot.posePresetIds.length)
                    || (Array.isArray(fc.sceneSlot?.scenePresetIds) && fc.sceneSlot.scenePresetIds.length),
                );
                if (useAt && fcToken && fcToken.startsWith('@') && !fcHasSplitIds && typeof this.applyFullComboTokenToSlots === 'function') {
                    this.applyFullComboTokenToSlots(fc, fcToken, fcMode);
                    continue;
                }
                if (!s.outfitLocked && String(fc.outfitSlot?.text || '').trim()) {
                    const oText = String(fc.outfitSlot.text).trim();
                    const oNames = Array.isArray(fc.outfitSlot?.names) && fc.outfitSlot.names.length ? fc.outfitSlot.names : [fc.name];
                    this.writeOutfitTextToDirectorSlot(oText, oNames, fcMode);
                }
                if (!s.sceneLocked) {
                    const fcScene = [String(fc.poseSlot?.text || '').trim(), String(fc.sceneSlot?.text || '').trim()].filter(Boolean).join(', ');
                    if (fcScene) {
                        const cur = String(s.scene || '').trim();
                        s.scene = (fcMode === 'replace' || !cur) ? fcScene : joinPromptFragments([cur, fcScene]);
                    }
                    const mergedTweaks = [...(s.activeTweaks || []), ...(Array.isArray(fc.sceneSlot?.tweaks) ? fc.sceneSlot.tweaks : [])];
                    s.activeTweaks = Array.from(new Set(mergedTweaks.filter(Boolean)));
                }
            }
        }

        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        toast(`${mode === 'replace' ? '已全部替换' : '已全部写入'}（${bundle.summaryText}）${skipped.length ? `；跳过：${skipped.join('、')}` : ''}。`, skipped.length ? 'warning' : 'success');
    },

    quickBundleBarHtml() {
        const bundle = this.wardrobeAllSelectedSummary();
        if (!bundle.total) return '';
        return `<div class="cps-quick-bundle-bar" id="cps-quick-bundle-bar">
                    <span class="cps-quick-bundle-text"><i class="fa-solid fa-layer-group" aria-hidden="true"></i>已跨页勾选：<b>${htmlValue(bundle.summaryText)}</b></span>
                    <span class="cps-quick-bundle-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-action="wardrobe-bundle-write" data-mode="append">全部写入</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="wardrobe-bundle-write" data-mode="replace">全部替换</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="wardrobe-bundle-clear" title="清空衣柜所有页签的勾选">清空已选</button>
                    </span>
                </div>`;
    },

    quickWorkbenchHtml() {
        const ui = this.uiState();
        const mobile = this.isMobileViewport();
        const collapsed = mobile ? !this.mobileQuickExpanded : Boolean(ui.wardrobeQuickCollapsed);
        const result = this.previewResult;
        const url = this.previewUrls?.[0] || '';
        const activeChar = this.activeCharacter(ui.activeCharacterId);
        const summary = this.quickSummaryText();
        const seedMode = normalizeSeedMode(ui.seedMode, Boolean(ui.lockLastSeed));
        const fixedSeed = normalizeFixedSeed(ui.fixedSeed);
        const lastSeed = Number.isInteger(Number(ui.lastSeed)) && Number(ui.lastSeed) >= 0 ? String(ui.lastSeed) : '';
        const seedLocked = seedMode === 'lock_last' || (seedMode === 'fixed' && Boolean(fixedSeed));
        const seedShortLabel = seedMode === 'fixed' && fixedSeed
            ? `📌 ${fixedSeed.slice(0, 6)}`
            : seedMode === 'lock_last'
                ? (lastSeed ? `🔒 ${lastSeed.slice(0, 6)}` : '🔒 锁上次')
                : '🎲 随机';
        return `
            <section class="cps-card cps-quick-workbench ${collapsed ? 'is-collapsed' : ''} ${mobile ? 'is-mobile' : 'is-desktop-dock'} ${mobile && !collapsed ? 'is-expanded-sheet' : ''}" id="cps-quick-workbench">
                ${!mobile && collapsed ? `
                    <button type="button" class="cps-quick-rail-btn" data-action="quick-toggle" title="展开右侧快捷出图工作台" aria-expanded="false">
                        <i class="fa-solid fa-chevron-left" aria-hidden="true"></i>
                        <span class="cps-quick-rail-text">⚡ 快捷出图</span>
                    </button>` : `
                <div class="cps-card-head">
                    <div class="cps-card-heading">
                        <b>快捷出图工作台</b>
                        <span class="cps-meta">与主工作台实时同步草稿，选完直接出图</span>
                        <span class="cps-quick-summary" id="cps-quick-summary">${htmlValue(summary)}</span>
                    </div>
                    <div class="cps-quick-head-actions">
                        ${mobile && collapsed ? '<button type="button" class="cps-btn cps-btn-primary cps-btn-sm cps-quick-bar-generate" data-action="quick-generate" aria-label="一键生成"><i class="fa-solid fa-bolt" aria-hidden="true"></i>生成</button>' : ''}
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm cps-quick-toggle-btn" data-action="quick-toggle" aria-expanded="${collapsed ? 'false' : 'true'}"><i class="fa-solid fa-chevron-${mobile ? (collapsed ? 'up' : 'down') : 'right'}" aria-hidden="true"></i>${mobile ? (collapsed ? '展开' : '收起') : '收起'}</button>
                    </div>
                </div>
                <div class="cps-quick-body">
                    <div id="cps-quick-bundle-slot">${this.quickBundleBarHtml()}</div>
                    <textarea id="cps-quick-editor-text" class="cps-input cps-quick-textarea" rows="4" spellcheck="false" placeholder="当前组合提示词会实时同步到这里，也可以在这里直接微调。">${htmlValue(this.editorText)}</textarea>
                    <div class="cps-at-hit-bar cps-quick-at-bar" id="cps-quick-at-bar" hidden></div>
                    <div class="cps-quick-toolbar">
                        <div class="cps-quick-tool-left">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-clear"><i class="fa-solid fa-eraser"></i>清空</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-open-main" title="切到主工作台细调"><i class="fa-solid fa-up-right-from-square"></i><span class="cps-tool-label-full">主工作台</span><span class="cps-tool-label-short">主工作台</span></button>
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-action="story-prompt-open" title="读取最近酒馆剧情，联动角色库生成提示词"><i class="fa-solid fa-book-open"></i>剧情生词</button>
                        </div>
                        <div class="cps-quick-classify" id="cps-quick-classify">${this.quickClassifyHtml()}</div>
                    </div>
                    <div class="cps-quick-run-row">
                        <div class="cps-quick-run-actions">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="quick-generate" id="cps-quick-generate"><i class="fa-solid fa-bolt"></i>一键生成</button>
                            <button type="button" class="cps-qp-seed-btn ${seedLocked ? 'is-locked' : ''}" data-action="quick-seed-toggle" title="点击打开种子管理与收藏夹"><span>${htmlValue(seedShortLabel)}</span></button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="quick-abort" id="cps-quick-abort"><i class="fa-solid fa-stop"></i>中止</button>
                        </div>
                        <button type="button" class="cps-quick-params" data-action="quick-open-settings" id="cps-quick-params" title="点击跳到出图设置修改参数"></button>
                        <div class="cps-quick-progress" id="cps-quick-progress">
                            <div class="cps-progress-track"><div class="cps-progress-fill" id="cps-quick-progress-fill" style="width:0%"></div></div>
                            <span class="cps-meta" id="cps-quick-status">队列空闲</span>
                        </div>
                    </div>
                    <div class="cps-quick-preview" id="cps-quick-preview">
                        ${url ? `<div class="cps-quick-preview-card">
                            <button type="button" class="cps-quick-preview-img" data-action="quick-preview-zoom" title="点击放大"><img src="${htmlValue(url)}" alt="本次生成预览"></button>
                            <div class="cps-quick-preview-side">
                                <div class="cps-result-meta">
                                    <span class="cps-pill cps-pill-accent">seed ${htmlValue(result.record?.seed)}</span>
                                    <span class="cps-pill">${htmlValue(result.record?.gen?.width)}×${htmlValue(result.record?.gen?.height)}</span>
                                    ${result.record?.characterIds?.length ? `<span class="cps-pill">已归类 ${result.record.characterIds.length} 人</span>` : ''}
                                    ${result.record?.outfitIds?.length ? '<span class="cps-pill">服装静物</span>' : ''}
                                </div>
                                <div class="cps-quick-preview-actions">
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-send-chat"><i class="fa-solid fa-comment"></i>发聊天</button>
                                    ${activeChar ? `<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-set-character-cover"><i class="fa-solid fa-image"></i>设封面</button>` : ''}
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-regenerate"><i class="fa-solid fa-rotate-right"></i>重画</button>
                                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="quick-download"><i class="fa-solid fa-download"></i>下载</button>
                                </div>
                            </div>
                        </div>` : `<div class="cps-quick-preview-empty cps-meta"><i class="fa-solid fa-image"></i>还没有出图。写好后点「一键生成」，结果会在这里显示并自动进入角色图库与总图库。</div>`}
                    </div>
                </div>`}
            </section>`;
    },

    renderQuickWorkbench() {
        const mobile = this.isMobileViewport();
        const dockEl = this.root?.querySelector('#cps-wardrobe-quick-dock');
        if (dockEl) {
            const rootQuick = this.root?.querySelector('#cps-wardrobe-root #cps-quick-workbench');
            if (rootQuick) rootQuick.remove();
            dockEl.innerHTML = this.quickWorkbenchHtml();
            dockEl.hidden = false;
            const collapsed = mobile ? !this.mobileQuickExpanded : Boolean(this.uiState().wardrobeQuickCollapsed);
            dockEl.classList.toggle('is-dock-collapsed', !mobile && collapsed);
            this.updateQuickWorkbenchStatus();
            this.renderQuickAtBar?.();
            return;
        }
        const el = this.root?.querySelector('#cps-quick-workbench');
        if (!el) return;
        const wrapper = document.createElement('div');
        wrapper.innerHTML = this.quickWorkbenchHtml().trim();
        const next = wrapper.querySelector('#cps-quick-workbench');
        if (!next) return;
        el.replaceWith(next);
        this.updateQuickWorkbenchStatus();
        this.renderQuickAtBar?.();
    },

    renderQuickClassify() {
        const el = this.root?.querySelector('#cps-quick-classify');
        if (el) el.innerHTML = this.quickClassifyHtml();
        this.updateQuickSummary();
    },

    updateQuickDockSeedButton() {
        const btn = this.root?.querySelector('#cps-wardrobe-quick-dock .cps-qp-seed-btn');
        if (!btn) return;
        const ui = this.uiState();
        const seedMode = normalizeSeedMode(ui.seedMode, Boolean(ui.lockLastSeed));
        const fixedSeed = normalizeFixedSeed(ui.fixedSeed);
        const lastSeed = Number.isInteger(Number(ui.lastSeed)) && Number(ui.lastSeed) >= 0 ? String(ui.lastSeed) : '';
        const seedLocked = seedMode === 'lock_last' || (seedMode === 'fixed' && Boolean(fixedSeed));
        const seedShortLabel = seedMode === 'fixed' && fixedSeed
            ? `📌 ${fixedSeed.slice(0, 6)}`
            : seedMode === 'lock_last'
                ? (lastSeed ? `🔒 ${lastSeed.slice(0, 6)}` : '🔒 锁上次')
                : '🎲 随机';
        btn.classList.toggle('is-locked', seedLocked);
        const label = btn.querySelector('span');
        if (label) label.textContent = seedShortLabel;
    },

    updateQuickSummary() {
        const el = this.root?.querySelector('#cps-quick-summary');
        if (el) el.textContent = this.quickSummaryText();
    },

    syncQuickEditorText() {
        const quick = this.root?.querySelector('#cps-quick-editor-text');
        if (quick && quick !== document.activeElement) quick.value = this.editorText;
        this.updateQuickSummary();
        this.renderQuickAtBar?.();
    },

    updateQuickWorkbenchStatus() {
        const params = this.root?.querySelector('#cps-quick-params');
        const fill = this.root?.querySelector('#cps-quick-progress-fill');
        const status = this.root?.querySelector('#cps-quick-status');
        if (!params && !fill && !status) return;
        const profile = this.currentProfile();
        const gen = profile?.gen || {};
        const stats = this.queue?.stats?.() || { active: 0, pending: 0, concurrency: 2 };
        const progress = this.liveProgress || { stage: '', percent: 0, active: false, error: false };
        if (params) {
            params.textContent = `${profile?.name || '无档案'} · ${gen.width || '?'}×${gen.height || '?'} · ${gen.steps || '?'} 步 · CFG ${gen.cfg ?? '?'}`;
        }
        if (fill) {
            const percent = progress.active ? Math.max(0, Math.min(100, Number(progress.percent) || 0)) : (stats.active || stats.pending ? 4 : 0);
            fill.style.width = `${percent.toFixed(1)}%`;
        }
        if (status) {
            status.textContent = progress.active || stats.active || stats.pending
                ? `${progress.stage || '生成中'} · 队列 ${stats.active}/${stats.pending}`
                : progress.error ? (progress.stage || '生成失败') : progress.aborted ? '已中止' : '队列空闲';
        }
    },

    addPendingClassifyCharacter(characterId, { manual = true } = {}) {
        const id = String(characterId || '').trim();
        if (!id || !this.activeCharacter(id)) return;
        if (!(this.manualClassifyCharacterIds instanceof Set)) this.manualClassifyCharacterIds = new Set();
        if (!(this.autoClassifyCharacterIds instanceof Set)) this.autoClassifyCharacterIds = new Set();
        if (manual) this.manualClassifyCharacterIds.add(id);
        else this.autoClassifyCharacterIds.add(id);
        if (typeof this.mergeClassifyCharacterIds === 'function') {
            this.mergeClassifyCharacterIds();
        } else {
            if (!Array.isArray(this.pendingClassifyCharacterIds)) this.pendingClassifyCharacterIds = [];
            if (!this.pendingClassifyCharacterIds.includes(id)) this.pendingClassifyCharacterIds.push(id);
        }
        this.renderQuickClassify();
        this.renderDirectorClassifyBar?.();
    },

    removePendingClassifyCharacter(characterId) {
        const id = String(characterId || '').trim();
        if (this.manualClassifyCharacterIds instanceof Set) this.manualClassifyCharacterIds.delete(id);
        if (this.autoClassifyCharacterIds instanceof Set) this.autoClassifyCharacterIds.delete(id);
        this.pendingClassifyCharacterIds = (this.pendingClassifyCharacterIds || []).filter((x) => String(x) !== id);
        const charRec = this.activeCharacter?.(id);
        const charName = String(charRec?.name || '').trim();
        if (this.directorSlots) {
            if (Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length) {
                const nextActors = this.directorSlots.actors.filter((a) => String(a?.characterId || '') !== id && (!charName || String(a?.name || '').trim() !== charName));
                if (nextActors.length !== this.directorSlots.actors.length) {
                    if (nextActors.length === 1) {
                        this.directorSlots.character = nextActors[0].character || '';
                        this.directorSlots.outfit = nextActors[0].outfit || '';
                        this.directorSlots.characterNames = nextActors[0].name ? [nextActors[0].name] : [];
                        this.directorSlots.actors = [];
                        this.directorSlots.activeActorIndex = 0;
                    } else if (nextActors.length === 0) {
                        this.directorSlots.actors = [];
                        this.directorSlots.activeActorIndex = 0;
                        this.directorSlots.characterNames = [];
                    } else {
                        this.directorSlots.actors = nextActors;
                        this.directorSlots.activeActorIndex = Math.min(this.directorSlots.activeActorIndex || 0, nextActors.length - 1);
                        this.directorSlots.characterNames = nextActors.map((a) => a.name).filter(Boolean);
                    }
                }
            } else if (charName && Array.isArray(this.directorSlots.characterNames)) {
                this.directorSlots.characterNames = this.directorSlots.characterNames.filter((n) => String(n).trim() !== charName);
            }
        }
        this.renderQuickClassify();
        this.renderDirectorClassifyBar?.();
        this.renderDirectorBlocks?.();
    },

    openQuickClassifyDialog() {
        if (!this.characters.length) {
            toast('还没有角色预设，先新建或提取角色。', 'info');
            return;
        }
        const selected = new Set(this.pendingClassifyCharacterIds || []);
        const modal = this.openAppDialog({
            title: '选择本次出图自动归类的角色',
            subtitle: '可多选（多人合照会同时进入多位角色的角色图库，总图库只保留一条记录）。',
            body: `<div class="cps-quick-classify-picker">${this.characters.map((character) => `<label class="cps-check"><input type="checkbox" class="cps-quick-classify-check" value="${htmlValue(character.id)}" ${selected.has(character.id) ? 'checked' : ''}><span><b>${htmlValue(character.name)}</b> · ${htmlValue(genderLabel(character.gender))}${character.autoApplyBoundLoras && (character.boundLoras || []).length ? ' · 已绑定 LoRA' : ''}</span></label>`).join('')}</div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'cps-btn cps-btn-ghost';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => modal.close());
        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'cps-btn cps-btn-primary';
        confirm.textContent = '保存归类';
        confirm.addEventListener('click', () => {
            const picked = Array.from(modal.body.querySelectorAll('.cps-quick-classify-check:checked')).map((input) => input.value);
            const pickedSet = new Set(picked);
            this.manualClassifyCharacterIds = new Set(picked);
            if (this.autoClassifyCharacterIds instanceof Set) {
                for (const id of [...this.autoClassifyCharacterIds]) {
                    if (!pickedSet.has(id)) this.autoClassifyCharacterIds.delete(id);
                }
            }
            this.pendingClassifyCharacterIds = picked;
            modal.close();
            this.renderQuickClassify();
            this.renderDirectorClassifyBar?.();
        });
        actions.append(cancel, confirm);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    },

    async quickSetCharacterCover() {
        const character = this.activeCharacter(this.uiState().activeCharacterId);
        if (!character) {
            toast('当前没有打开的角色详情页。', 'info');
            return;
        }
        const record = this.previewResult?.record;
        if (!record) {
            toast('还没有可设为封面的出图结果。', 'info');
            return;
        }
        const image = this.previewImage(0);
        const updated = normalizeCharacter({
            ...character,
            coverHistoryId: record.id,
            coverBlob: null,
            coverThumbBlob: null,
            boundCardKey: character.boundCardKey || '',
            boundCardName: character.boundCardName || '',
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        if (!Array.isArray(record.characterIds)) record.characterIds = [];
        if (!record.characterIds.includes(character.id)) {
            record.characterIds = [...record.characterIds, character.id];
            await addHistory(record);
            await this.refreshHistoryCache();
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已设为「${character.name}」的封面${image ? '' : ''}。`, 'success');
    },

    /* ----------------------- character cover / profile ----------------------- */

    async characterCoverUploadFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const file = await pickFile({ accept: 'image/*' });
        if (!file) return;
        const blob = file;
        const thumb = await createImageThumbnail(blob).catch(() => null);
        const updated = normalizeCharacter({
            ...character,
            coverBlob: blob,
            coverThumbBlob: thumb,
            coverHistoryId: '',
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已上传「${character.name}」的封面。`, 'success');
    },

    async characterCoverLatestFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const updated = normalizeCharacter({
            ...character,
            coverBlob: null,
            coverThumbBlob: null,
            coverHistoryId: '',
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast('已恢复为自动取最新生图封面。', 'success');
    },

    async characterRefUploadFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const file = await pickFile({ accept: 'image/*' });
        if (!file) return;
        const thumb = await createImageThumbnail(file).catch(() => null);
        const updated = normalizeCharacter({
            ...character,
            refImageBlob: file,
            refImageThumbBlob: thumb,
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已为「${character.name}」绑定人脸/身份参考图。`, 'success');
    },

    async characterRefClearFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const updated = normalizeCharacter({
            ...character,
            refImageBlob: null,
            refImageThumbBlob: null,
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已清除「${character.name}」的参考图。`, 'info');
    },

    characterCoverZoom(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const cover = this.characterCoverInfo(character);
        if (!cover || (!cover.blob && !cover.diskPath)) {
            toast('这个角色还没有封面图。', 'info');
            return;
        }
        // R8.2: pass diskPath/url through so covers persisted to ST disk still open full-size even without IndexedDB blobs.
        if (cover.diskPath) {
            this.openUnifiedLightbox({
                items: [{
                    historyId: cover.record?.id || '',
                    record: cover.record || null,
                    blob: cover.originalBlob || cover.blob || null,
                    diskPath: cover.diskPath,
                    url: cover.diskPath,
                    characterId: character.id,
                    caption: `${character.name} · 角色封面`,
                }],
                index: 0,
                onChanged: () => this.afterHistoryMutated?.(),
            });
            return;
        }
        this.openImageLightbox(cover.originalBlob || cover.blob, `${character.name} · 角色封面`);
    },

    openImageLightbox(blob, title = '图片预览') {
        if (!blob) {
            toast('图片不可用。', 'info');
            return;
        }
        const url = URL.createObjectURL(blob);
        const modal = this.openAppDialog({
            title,
            wide: true,
            extraClass: 'cps-lightbox-dialog',
            onClose: () => {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    // ignore
                }
            },
            body: `<div class="cps-lightbox"><img src="${htmlValue(url)}" alt="${htmlValue(title)}"></div>`,
        });
        const actions = document.createElement('div');
        actions.className = 'cps-form-actions';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'cps-btn cps-btn-primary';
        close.textContent = '关闭';
        close.addEventListener('click', () => modal.close());
        actions.appendChild(close);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
    },

    characterDetailZhRef(character) {
        return String(character?.dbZhAppearance || character?.pendingZhAppearance || '').trim();
    },

    characterDetailFillZhFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const zh = this.characterDetailZhRef(character);
        if (!zh) {
            toast('该角色没有数据库中文外貌参考。', 'info');
            return;
        }
        const textarea = this.root?.querySelector('#cps-char-detail-appearance');
        if (textarea) {
            textarea.value = zh;
            textarea.focus?.();
        }
        toast('已将数据库中文外貌填入上方文本框，确认后点击「保存角色资料」。', 'success');
    },

    async characterDetailTranslateZhFlow(characterId, triggerEl = null) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const zh = this.characterDetailZhRef(character);
        if (!zh) {
            toast('该角色没有数据库中文外貌参考。', 'info');
            return;
        }
        if (typeof this.translatePendingCharacterAppearance !== 'function') {
            toast('当前环境不支持 AI 转译。', 'warning');
            return;
        }
        const btn = triggerEl || this.root?.querySelector(`[data-action="character-detail-translate-zh"][data-id="${characterId}"]`);
        const original = btn ? btn.textContent : '';
        if (btn) {
            btn.disabled = true;
            btn.textContent = '转译中…';
        }
        try {
            const resDual = await this.translatePendingCharacterAppearance(characterId, { returnDetails: true });
            const eng = typeof resDual === 'string' ? resDual : resDual?.appearance;
            const bdy = typeof resDual === 'object' ? (resDual?.body || '') : '';
            const textarea = this.root?.querySelector('#cps-char-detail-appearance');
            if (textarea && eng) textarea.value = eng;
            const textareaB = this.root?.querySelector('#cps-char-detail-body');
            if (textareaB && bdy) textareaB.value = bdy;
            toast('已从数据库中文外貌转译为英文，确认后点击「保存角色资料」。', 'success');
        } catch (err) {
            toast(err?.message || String(err), 'error');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = original || '✨ 一键转译为英文';
            }
        }
    },

    async confirmClothingInAppearanceFlow({ charName = '', appearance = '' } = {}) {
        const raw = String(appearance || '').trim();
        const hits = detectAppearanceClothingHits(raw);
        if (!hits.length) return { action: 'allow' };
        const stripped = stripClothingPhrasesFromAppearance(raw);
        return new Promise((resolve) => {
            let settled = false;
            const finish = (val) => {
                if (settled) return;
                settled = true;
                resolve(val);
            };
            const modal = this.openAppDialog({
                title: '人衣分离校验：发现疑似服装词',
                subtitle: `角色「${charName || '未命名角色'}」的外貌描写中命中以下服装词，请选择处理方式。`,
                onClose: () => finish(null),
                body: `
                    <div class="cps-clothing-hits">
                        <div class="cps-clothing-hits-list">
                            ${hits.map((hit) => `<div class="cps-clothing-hit"><span class="cps-badge cps-badge-warn">${htmlValue(hit.word)}</span><span class="cps-meta">${htmlValue(hit.snippet)}</span></div>`).join('')}
                        </div>
                        <div class="cps-field">
                            <span>一键剥离后的外貌预览</span>
                            <p class="cps-clothing-strip-preview">${htmlValue(stripped || '（剥离后为空）')}</p>
                        </div>
                    </div>`,
            });
            const footer = document.createElement('div');
            footer.className = 'cps-form-actions';
            const edit = document.createElement('button');
            edit.type = 'button';
            edit.className = 'cps-btn cps-btn-ghost';
            edit.textContent = '✏️ 手动修改';
            edit.addEventListener('click', () => {
                finish({ action: 'edit' });
                modal.close();
            });
            const allow = document.createElement('button');
            allow.type = 'button';
            allow.className = 'cps-btn cps-btn-ghost';
            allow.textContent = '✅ 确认为纯外貌，放行保存';
            allow.addEventListener('click', () => {
                finish({ action: 'allow' });
                modal.close();
            });
            const strip = document.createElement('button');
            strip.type = 'button';
            strip.className = 'cps-btn cps-btn-primary';
            strip.textContent = '✨ 一键剥离服装词并继续';
            strip.addEventListener('click', () => {
                finish({ action: 'strip', appearance: stripped });
                modal.close();
            });
            footer.append(edit, allow, strip);
            modal.footer.appendChild(footer);
            modal.footer.hidden = false;
        });
    },

    async characterProfileSaveFlow(characterId) {
        const character = this.activeCharacter(characterId);
        if (!character) return;
        const modalBody = this.root;
        const name = String(modalBody?.querySelector('#cps-char-detail-name')?.value || '').trim();
        let appearance = String(modalBody?.querySelector('#cps-char-detail-appearance')?.value || '').trim();
        if (!name) {
            toast('角色名不能为空。', 'error');
            return;
        }
        if (appearance && appearanceHasClothing(appearance)) {
            const resolved = await this.confirmClothingInAppearanceFlow?.({ charName: name, appearance });
            if (!resolved || resolved.action === 'edit') {
                modalBody?.querySelector('#cps-char-detail-appearance')?.focus();
                return;
            }
            if (resolved.action === 'strip') {
                appearance = String(resolved.appearance || '').trim();
                const ta = modalBody?.querySelector('#cps-char-detail-appearance');
                if (ta) ta.value = appearance;
            }
        }
        const duplicate = this.characters.find((item) => item.id !== character.id && item.name.trim().toLowerCase() === name.toLowerCase());
        if (duplicate) {
            toast(`已经存在同名角色「${duplicate.name}」，请改名或直接编辑已有角色。`, 'error');
            return;
        }
        const boundLoras = [];
        for (const row of this.root?.querySelectorAll('#cps-bound-lora-list .cps-bound-lora-row') || []) {
            const get = (field) => row.querySelector(`[data-bound-field="${field}"]`)?.value || '';
            const lora = normalizeBoundLora({
                name: get('name'),
                strengthModel: Number(get('strengthModel')),
                strengthClip: Number(get('strengthClip')),
                triggerWords: get('triggerWords'),
            });
            if (lora) boundLoras.push(lora);
        }
        const boundCard = this.resolveBoundCardSelection(
            this.root?.querySelector('#cps-char-detail-bound-card')?.value ?? '__current__',
            character,
        );
        const refWeightVal = Number(this.root?.querySelector('#cps-char-ref-weight')?.value);
        const refWeightFaceIdVal = Number(this.root?.querySelector('#cps-char-ref-weight-faceid')?.value);
        const refStartAtVal = Number(this.root?.querySelector('#cps-char-ref-start-at')?.value);
        const refEndAtVal = Number(this.root?.querySelector('#cps-char-ref-end-at')?.value);
        const updated = normalizeCharacter({
            ...character,
            name,
            aliases: normalizeAliases(this.root?.querySelector('#cps-char-detail-aliases')?.value || ''),
            gender: normalizeGender(this.root?.querySelector('#cps-char-detail-gender')?.value),
            raceCategory: normalizeCharacterRace(this.root?.querySelector('#cps-char-detail-race')?.value || '', character.raceCategory || 'other'),
            worldTheme: normalizeCharacterWorldTheme(this.root?.querySelector('#cps-char-detail-world-theme')?.value || '', character.worldTheme || 'other'),
            style: normalizeCharacterStyle(this.root?.querySelector('#cps-char-detail-style')?.value),
            summary: String(this.root?.querySelector('#cps-char-detail-summary')?.value || '').trim(),
            appearance,
            body: String(modalBody?.querySelector('#cps-char-detail-body')?.value || '').trim(),
            pendingZhAppearance: appearance ? '' : (character.pendingZhAppearance || ''),
            boundCardKey: boundCard.boundCardKey,
            boundCardName: boundCard.boundCardName,
            boundLoras,
            autoApplyBoundLoras: Boolean(this.root?.querySelector('#cps-char-auto-lora')?.checked),
            refWeight: Number.isFinite(refWeightVal) ? refWeightVal : (character.refWeight ?? 0.85),
            refWeightFaceId: Number.isFinite(refWeightFaceIdVal) ? refWeightFaceIdVal : (character.refWeightFaceId ?? 1.0),
            refWeightType: String(this.root?.querySelector('#cps-char-ref-weight-type')?.value || character.refWeightType || 'style and composition'),
            refStartAt: Number.isFinite(refStartAtVal) ? refStartAtVal : (character.refStartAt ?? 0.0),
            refEndAt: Number.isFinite(refEndAtVal) ? refEndAtVal : (character.refEndAt ?? 1.0),
            updatedAt: new Date().toISOString(),
        });
        await saveCharacter(updated);
        if (updated.appearance && getDbSyncSettings?.().writeBackToDb) {
            this.writeBackCharacterToDatabase?.(updated.name).catch(() => {});
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
            try {
                window.dispatchEvent(new CustomEvent('cps:presets-changed', {
                    detail: {
                        kind: 'character',
                        id: updated.id,
                        name: updated.name,
                        appearance: updated.appearance || '',
                        style: updated.style || 'moss',
                        action: 'updated',
                    },
                }));
            } catch {}
        }
        toast(`角色「${updated.name}」资料已保存。`, 'success');
    },

    /* --------------------------- history lightbox --------------------------- */

    async afterHistoryMutated() {
        await this.refreshHistoryCache();
        await this.reloadWardrobeData();
        if (this.uiState().activeTab === 'wardrobe') this.renderWardrobe();
    },

    /* --------------------------- Batch 3: character multi-select & preset batch ops --------------------------- */

    characterAppearanceWithTrigger(character) {
        if (!character) return '';
        const moss = normalizeCharacterStyle(character.style, 'tag') === 'moss';
        const appearance = moss
            ? normalizeMossAppearanceText(character.appearance || '')
            : String(character.appearance || '').trim();
        const trigger = character.autoApplyBoundLoras
            ? (character.boundLoras || []).map((lora) => lora?.triggerWords).filter(Boolean).join(', ')
            : '';
        return [appearance, trigger].filter(Boolean).join(', ');
    },

    characterWriteToSlotFlow(ids = [], mode = 'append') {
        const list = (Array.isArray(ids) ? ids : [ids])
            .map((id) => (this.characters || []).find((c) => c.id === id))
            .filter(Boolean);
        if (!list.length) {
            toast('请先选择至少一个角色。', 'info');
            return;
        }
        if (this.directorSlots?.characterLocked) {
            toast('角色槽已锁定，请先解锁后再写入。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        let merged = [];
        if (mode === 'append') {
            const existingIds = Array.isArray(this.directorSlots?.actors) && this.directorSlots.actors.length
                ? this.directorSlots.actors.map((a) => a.characterId).filter(Boolean)
                : (this.pendingClassifyCharacterIds || []);
            const seen = new Set();
            for (const eid of existingIds) {
                const found = (this.characters || []).find((c) => c.id === eid);
                if (found && !seen.has(found.id)) {
                    seen.add(found.id);
                    merged.push(found);
                }
            }
            for (const c of list) {
                if (!seen.has(c.id)) {
                    seen.add(c.id);
                    merged.push(c);
                }
            }
        } else {
            merged = list;
        }
        const useAt = this.useWardrobeAtWrite();
        const charTokenFor = (c) => (useAt ? this.presetAtToken(c, this.characterAppearanceWithTrigger(c)) : this.characterAppearanceWithTrigger(c));
        const texts = merged.map((c) => charTokenFor(c)).filter(Boolean);
        if (!texts.length) {
            toast('所选角色还没有外貌描述，请先编辑补充。', 'info');
            return;
        }
        const prevActorMap = new Map((this.directorSlots.actors || []).map((a) => [a.characterId, a]));
        this.directorSlots.character = joinPromptFragments(texts);
        this.directorSlots.characterNames = merged.map((c) => c.name);
        this.pendingClassifyCharacterIds = merged.map((c) => c.id);
        if (merged.length >= 2) {
            this.directorSlots.actors = merged.map((c) => ({
                characterId: c.id,
                name: c.name,
                character: charTokenFor(c),
                outfit: prevActorMap.get(c.id)?.outfit || '',
            }));
            this.directorSlots.activeActorIndex = 0;
            this.directorSlots.primaryCharacterId = '';
        } else {
            this.directorSlots.actors = [];
            this.directorSlots.activeActorIndex = 0;
            this.directorSlots.primaryCharacterId = !useAt && merged.length === 1 ? merged[0].id : '';
        }
        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        const names = merged.map((c) => c.name).join('、');
        toast(`${mode === 'replace' ? '已替换角色槽' : '已写入角色槽'}：${names}${merged.length >= 2 ? '（已启用多角色分身防串衣）' : ''}`, 'success');
    },

    async characterBatchDeleteFlow() {
        const ids = Array.from(this.selectedCharacterIds || []);
        if (!ids.length) {
            toast('请先勾选要删除的角色。', 'info');
            return;
        }
        const ok = await confirmDialog({
            title: '批量删除角色',
            message: `确定永久删除已选中的 ${ids.length} 个角色预设？`,
            confirmText: `删除 ${ids.length} 个`,
            danger: true,
        });
        if (!ok) return;
        for (const id of ids) {
            await deleteCharacter(id);
        }
        this.selectedCharacterIds?.clear?.();
        const activeId = this.uiState().activeCharacterId;
        if (activeId && ids.includes(activeId)) {
            setUiState({ activeCharacterId: '' });
        }
        await this.reloadWardrobeData();
        this.renderWardrobe();
        toast(`已批量删除 ${ids.length} 个角色。`, 'info');
    },

    presetPromptTextByKind(kind, id, { raw = false } = {}) {
        const useAt = !raw && this.useWardrobeAtWrite();
        if (kind === 'outfitCombo') {
            const p = (this.outfitCombos || []).find((x) => x.id === id);
            if (!p) return '';
            return useAt ? this.presetAtToken(p, p.prompt) : String(p.prompt || '');
        }
        if (kind === 'pose') {
            const p = (this.posePresets || []).find((x) => x.id === id);
            if (!p) return '';
            return useAt ? this.presetAtToken(p, p.prompt) : String(p.prompt || '');
        }
        if (kind === 'scene') {
            const p = (this.scenePresets || []).find((x) => x.id === id);
            if (!p) return '';
            const rawText = String(p.prompt || p.scene || '');
            return useAt ? this.presetAtToken(p, rawText) : rawText;
        }
        if (kind === 'fullCombo') {
            const p = (this.fullCombos || []).find((x) => x.id === id);
            if (!p) return '';
            const rawText = [p.outfitSlot?.text, p.poseSlot?.text, p.sceneSlot?.text].filter(Boolean).join(', ');
            return useAt ? this.presetAtToken(p, rawText) : rawText;
        }
        return '';
    },

    presetBatchWriteFlow(kind, mode = 'append') {
        const set = this.presetSelectedSet(kind);
        const ids = Array.from(set);
        if (!ids.length) {
            toast('请先勾选要写入的预设。', 'info');
            return;
        }
        if (kind === 'fullCombo') {
            const combos = ids.map((id) => (this.fullCombos || []).find((x) => x.id === id)).filter(Boolean);
            if (!combos.length) {
                toast('所选完整搭配暂无有效内容。', 'info');
                return;
            }
            combos.forEach((combo, idx) => {
                const curMode = idx === 0 ? mode : 'append';
                this.applyFullCombo?.(combo, { mode: curMode });
            });
            return;
        }
        const texts = ids.map((id) => this.presetPromptTextByKind(kind, id)).filter(Boolean);
        if (!texts.length) {
            toast('所选预设暂无提示词内容。', 'info');
            return;
        }
        if (this.directorSlots?.sceneLocked && (kind === 'pose' || kind === 'scene')) {
            toast('剧情槽已锁定，请先解锁。', 'warning');
            return;
        }
        if (this.directorSlots?.outfitLocked && kind === 'outfitCombo') {
            toast('服装槽已锁定，请先解锁。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot?.();
        const combined = joinPromptFragments(texts);
        let actorHint = '';
        if (kind === 'outfitCombo') {
            const names = ids.map((id) => (this.outfitCombos || []).find((x) => x.id === id)?.name).filter(Boolean);
            const target = this.writeOutfitTextToDirectorSlot(combined, names, mode);
            if (target.multiActor) actorHint = `（分身：${target.actorName}）`;
        } else {
            const cur = String(this.directorSlots.scene || '').trim();
            this.directorSlots.scene = (mode === 'replace' || !cur) ? combined : joinPromptFragments([cur, combined]);
        }
        this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
        this.syncAutoClassifyFromPrompt?.();
        this.renderAtHitBar?.();
        this.renderQuickWorkbench?.();
        this.renderEditor?.();
        const slotLabel = kind === 'outfitCombo' ? '服装槽' : '剧情槽';
        toast(`已合成${mode === 'replace' ? '替换' : '追加'} ${ids.length} 项到${slotLabel}${actorHint}。`, 'success');
    },

    async presetBatchDeleteFlow(kind) {
        const set = this.presetSelectedSet(kind);
        const ids = Array.from(set);
        if (!ids.length) {
            toast('请先勾选要删除的预设。', 'info');
            return;
        }
        const labelMap = {
            outfitCombo: '服装搭配',
            pose: '表情动作预设',
            scene: '场景预设',
            fullCombo: '完整搭配预设',
        };
        const label = labelMap[kind] || '预设';
        const ok = await confirmDialog({
            title: `批量删除${label}`,
            message: `确定永久删除已选中的 ${ids.length} 条${label}？`,
            confirmText: `删除 ${ids.length} 条`,
            danger: true,
        });
        if (!ok) return;
        for (const id of ids) {
            if (kind === 'outfitCombo') await deleteOutfitCombo(id);
            else if (kind === 'pose') await deletePosePreset(id);
            else if (kind === 'scene') await deleteScenePreset(id);
            else if (kind === 'fullCombo') await deleteFullCombo(id);
        }
        set.clear();
        if (kind === 'outfitCombo') await this.reloadOutfitCombos?.();
        else if (kind === 'pose') await this.reloadPosePresets?.();
        else if (kind === 'scene') await this.reloadScenePresets?.();
        else if (kind === 'fullCombo') await this.reloadFullCombos?.();
        this.renderWardrobe();
        this.renderSidebar?.();
        toast(`已批量删除 ${ids.length} 条${label}。`, 'info');
    },
};
