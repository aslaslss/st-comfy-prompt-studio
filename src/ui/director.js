/**
 * Director Console ("导演排戏操作台") UI methods mixed into PromptStudioApp.
 * Handles 3-slot blocks, style pills, floating character/outfit pickers,
 * dropdown menus, 15-step undo/redo, Chinese director command bar,
 * smart natural-language footer & Solo Shield.
 */
import {
    getRandomRules,
    getCustomKeywords,
    saveCustomKeywords,
    getEngineRules,
    normalizeSeedMode,
    normalizeFixedSeed,
    getSeedBookmarks,
    addSeedBookmark,
    renameSeedBookmark,
    removeSeedBookmark,
    makeId,
} from '../profileManager.js';
import { getSettings } from '../profileManager.js';
import {
    saveCharacter,
    saveOutfit,
    getPosePresets,
    savePosePreset,
    deletePosePreset,
    getScenePresets,
    saveScenePreset,
    deleteScenePreset,
    getOutfitCombos,
    saveOutfitCombo,
    deleteOutfitCombo,
    getFullCombos,
    saveFullCombo,
    deleteFullCombo,
} from '../db.js';
import {
    AT_CATEGORY_FILTERS,
    CUSTOM_KEYWORD_CATEGORIES,
    collectAtEntries,
    buildAtIndex,
    findAtMatches,
    expandAtKeywords,
} from '../atKeywordEngine.js';
import {
    parsePrompt,
    serializeTagsForPrompt,
    cleanTagText,
    normalizeTagKey,
} from '../promptParser.js';
import { templateModeOf, upsertTemplate, getActiveTemplate } from '../randomRules.js';
import { searchTags } from '../tagAutocomplete.js';
import {
    requestAiCompletion,
    getActiveStCardInfo,
    generateStoryPrompt,
} from '../stIntegration.js';
import {
    composeCharacterVisualPrompt,
    OUTFIT_PARTS,
    normalizeCharacter,
    normalizeOutfit,
    normalizeMossOutfitText,
    stripOutfitWearingText,
    composePureOutfitPrompt,
    recommendedOutfitsFor,
    filterCharacters,
    filterOutfits,
    characterBoundCardKey,
    makeWardrobeId,
    classifyOutfitPart,
    joinPromptFragments,
    outfitPromptText,
    outfitPartLabel,
} from '../wardrobe.js';
import { findOutfitDuplicate, extractJsonObject, inferPoseActorScope } from '../extractPrompts.js';
import { toast, confirmDialog, promptDialog, copyText } from '../uiKit.js';
import { htmlValue, truncateText, isCjk } from './helpers.js';
import {
    DIRECTOR_STYLES,
    DIRECTOR_TWEAKS,
    CHARACTER_CONNECTORS,
    OUTFIT_CONNECTORS,
    SCENE_CONNECTORS,
    normalizeDirectorStyle,
    getDirectorTweakText,
    stripDirectorTweakFromText,
    composeDirectorPrompt,
    splitPromptToDirectorSlots,
    shouldShowNaturalLanguageBar,
    applySoloShield,
    buildDirectorWarnings,
    createUndoStack,
    buildDirectorStyleConvertPrompts,
    buildDirectorSplitPrompts,
    buildDirectorRewritePrompts,
    buildDirectorZhOverviewPrompts,
    buildDirectorZhTranslatePrompts,
    buildSceneMergePrompts,
    buildDirectorSentenceBilingualPrompts,
    pickRandomOutfitFromTags,
    pickRandomOutfits,
    pickRandomSceneFromTags,
    classifyTagSlotByCategory,
    sceneGroupIdForCategory,
    SCENE_RANDOM_GROUPS,
} from '../directorEngine.js';

function cleanAiPlainText(raw) {
    return String(raw || '')
        .trim()
        .replace(/^```[a-zA-Z]*\s*/i, '')
        .replace(/```\s*$/i, '')
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim();
}

export const directorMethods = {
    initDirectorState() {
        const maxUndo = getEngineRules().undoMaxSteps || 15;
        this.directorUndoStack = createUndoStack(maxUndo);
        this.directorSlots = {
            character: '',
            outfit: '',
            scene: '',
            characterLocked: false,
            outfitLocked: false,
            sceneLocked: false,
            connectorCharacter: ' and ',
            connectorOutfit: ', wearing ',
            connectorScene: ', ',
            characterNames: [],
            outfitNames: [],
            activeTweaks: [],
            actors: [],
            activeActorIndex: 0,
        };
        this.atTempOverrides = {};
        this.directorSlotsCollapsed = {
            character: false,
            outfit: false,
            scene: false,
        };
        this.directorTweaksOpen = false;
        this.directorZhOverview = '';
        this.directorZhOverviewOpen = false;
        this.directorBilingual = null;
        this.directorBilingualOpen = false;
        this.directorPopoverEl = null;
        this.directorPopoverAnchor = null;
        this.directorPopoverWide = false;
        this.directorPopoverKind = '';
        this._directorSyncing = false;
        this._mossDisabledPhrases = {};
    },

    directorStyle() {
        return normalizeDirectorStyle(this.uiState().directorStyle || this.uiState().storyPromptStyle || 'moss', 'moss');
    },

    effectiveEditorMode() {
        const ui = this.uiState();
        const raw = ui.editorMode;
        if (raw === 'blocks' || raw === 'text' || raw === 'capsule') return raw;
        return this.directorStyle() === 'moss' ? 'blocks' : 'capsule';
    },

    captureDirectorSnapshot() {
        return {
            editorText: String(this.editorText || ''),
            slots: {
                character: String(this.directorSlots.character || ''),
                outfit: String(this.directorSlots.outfit || ''),
                scene: String(this.directorSlots.scene || ''),
                characterLocked: Boolean(this.directorSlots.characterLocked),
                outfitLocked: Boolean(this.directorSlots.outfitLocked),
                sceneLocked: Boolean(this.directorSlots.sceneLocked),
                connectorCharacter: String(this.directorSlots.connectorCharacter || ' and '),
                connectorOutfit: String(this.directorSlots.connectorOutfit || ', wearing '),
                connectorScene: String(this.directorSlots.connectorScene || ', '),
                characterNames: [...(this.directorSlots.characterNames || [])],
                outfitNames: [...(this.directorSlots.outfitNames || [])],
                primaryCharacterId: String(this.directorSlots.primaryCharacterId || ''),
                activeTweaks: [...(this.directorSlots.activeTweaks || [])],
                actors: (this.directorSlots.actors || []).map((a) => ({ ...a })),
                activeActorIndex: Number(this.directorSlots.activeActorIndex) || 0,
            },
            classifyIds: [...(this.pendingClassifyCharacterIds || [])],
            manualClassifyIds: Array.from(this.manualClassifyCharacterIds || []),
            autoClassifyIds: Array.from(this.autoClassifyCharacterIds || []),
            scratch: [...(this.uiState().tagScratch || [])],
        };
    },

    pushDirectorUndoSnapshot() {
        if (!this.directorUndoStack) this.initDirectorState();
        this.directorUndoStack.push(this.captureDirectorSnapshot());
        this.updateDirectorUndoButtons();
    },

    restoreDirectorSnapshot(snapshot) {
        if (!snapshot) return;
        this.directorSlots = {
            character: String(snapshot.slots?.character || ''),
            outfit: String(snapshot.slots?.outfit || ''),
            scene: String(snapshot.slots?.scene || ''),
            characterLocked: Boolean(snapshot.slots?.characterLocked),
            outfitLocked: Boolean(snapshot.slots?.outfitLocked),
            sceneLocked: Boolean(snapshot.slots?.sceneLocked),
            connectorCharacter: String(snapshot.slots?.connectorCharacter || ' and '),
            connectorOutfit: String(snapshot.slots?.connectorOutfit || ', wearing '),
            connectorScene: String(snapshot.slots?.connectorScene || ', '),
            characterNames: [...(snapshot.slots?.characterNames || [])],
            outfitNames: [...(snapshot.slots?.outfitNames || [])],
            primaryCharacterId: String(snapshot.slots?.primaryCharacterId || ''),
            activeTweaks: [...(snapshot.slots?.activeTweaks || [])],
            actors: (snapshot.slots?.actors || []).map((a) => ({ ...a })),
            activeActorIndex: Number(snapshot.slots?.activeActorIndex) || 0,
        };
        this.pendingClassifyCharacterIds = [...(snapshot.classifyIds || [])];
        this.manualClassifyCharacterIds = new Set(Array.isArray(snapshot.manualClassifyIds) ? snapshot.manualClassifyIds : []);
        this.autoClassifyCharacterIds = new Set(Array.isArray(snapshot.autoClassifyIds) ? snapshot.autoClassifyIds : []);
        if (Array.isArray(snapshot.scratch)) this.saveUi({ tagScratch: snapshot.scratch });
        this._directorSyncing = true;
        try {
            this.setEditorText(snapshot.editorText || '', { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        this.renderDirectorBlocks();
        this.renderAtHitBar();
        this.renderDirectorClassifyBar();
        this.renderQuickClassify?.();
        this.updateDirectorUndoButtons();
    },

    directorUndo() {
        if (!this.directorUndoStack?.canUndo()) {
            toast('没有可撤销的操作。', 'info');
            return;
        }
        const prev = this.directorUndoStack.undo(this.captureDirectorSnapshot());
        this.restoreDirectorSnapshot(prev);
        toast('已撤销上一步修改。', 'info');
    },

    directorRedo() {
        if (!this.directorUndoStack?.canRedo()) {
            toast('没有可重做的操作。', 'info');
            return;
        }
        const next = this.directorUndoStack.redo(this.captureDirectorSnapshot());
        this.restoreDirectorSnapshot(next);
        toast('已重做修改。', 'info');
    },

    updateDirectorUndoButtons() {
        if (!this.root) return;
        const undoBtn = this.root.querySelector('[data-action="director-undo"]');
        const redoBtn = this.root.querySelector('[data-action="director-redo"]');
        if (undoBtn) undoBtn.disabled = !this.directorUndoStack?.canUndo();
        if (redoBtn) redoBtn.disabled = !this.directorUndoStack?.canRedo();
    },

    /* ---- Scratch Tag Pool (暂存 / 自由 Tag 池 ↔ 积木三槽联动) ---- */

    scratchTags() {
        const raw = this.uiState().tagScratch;
        return Array.isArray(raw) ? raw.map((item) => String(item || '').trim()).filter(Boolean) : [];
    },

    saveScratchTags(list) {
        const unique = [];
        const seen = new Set();
        for (const item of list || []) {
            const text = String(item || '').trim();
            if (!text) continue;
            const key = normalizeTagKey(text);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            unique.push(text);
        }
        this.saveUi({ tagScratch: unique });
        this.renderScratchZone?.();
        return unique;
    },

    addToScratch(texts, { silent = false } = {}) {
        const incoming = (Array.isArray(texts) ? texts : [texts]).map((t) => String(t || '').trim()).filter(Boolean);
        if (!incoming.length) return 0;
        const existing = this.scratchTags();
        const seen = new Set(existing.map((t) => normalizeTagKey(t)));
        const added = [];
        for (const text of incoming) {
            const key = normalizeTagKey(text);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            added.push(text);
        }
        if (added.length) {
            this.saveScratchTags([...existing, ...added]);
            this.updateEditorMeta?.();
            if (!silent) toast(`已加入暂存 Tag 池：${added.length} 个（可在积木上方一键移入三槽）`, 'info');
        }
        return added.length;
    },

    scratchZhFor(text) {
        const key = normalizeTagKey(text);
        const entry = this.tagLookup?.get?.(key);
        return entry?.zh || '';
    },

    scratchSlotFor(text) {
        const key = normalizeTagKey(text);
        const entry = this.tagLookup?.get?.(key);
        const catId = entry?.categoryId || '';
        const cat = (this.categories || []).find((c) => c.id === catId);
        const name = cat?.name || '';
        return classifyTagSlotByCategory(name);
    },

    renderScratchZone() {
        if (!this.root) return;
        const zone = this.root.querySelector('#cps-scratch-zone');
        if (!zone) return;
        const list = this.scratchTags();
        if (!list.length) {
            zone.hidden = true;
            zone.innerHTML = '';
            return;
        }
        zone.hidden = false;
        const mode = this.uiState().scratchMoveMode === 'replace' ? 'replace' : 'append';
        const chips = list.map((text, idx) => {
            const zh = this.scratchZhFor(text);
            return `<span class="cps-scratch-chip" title="${htmlValue(zh ? `${zh} · ${text}` : text)}">
                <span class="cps-scratch-zh">${htmlValue(zh || truncateText(text, 22))}</span>
                <span class="cps-scratch-en">${htmlValue(truncateText(text, 28))}</span>
                <button type="button" class="cps-scratch-remove" data-action="director-scratch-remove" data-index="${idx}" aria-label="移除暂存 ${htmlValue(truncateText(text, 16))}" title="从暂存区移除">×</button>
            </span>`;
        }).join('');
        zone.innerHTML = `
            <div class="cps-scratch-head">
                <div class="cps-scratch-title"><i class="fa-solid fa-inbox" aria-hidden="true"></i><b>暂存 Tag 池</b><span class="cps-meta">${list.length} 个未分槽 · 尚未参与出图</span></div>
                <div class="cps-scratch-actions">
                    <div class="cps-split-btn cps-scratch-move-split">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="director-move-scratch" title="按分类语义自动移入对应积木槽（服饰→服装槽，动作/场景/画面/镜头/物品→剧情槽）">⬆️ 一键移入积木</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm cps-split-caret" data-action="director-menu-scratch-move" aria-label="更多移入方式" title="全部移入剧情槽 / 全部移入服装槽 / 移入剧情槽并 AI 融句为 MOSS"><i class="fa-solid fa-caret-down"></i></button>
                    </div>
                    <button type="button" class="cps-slot-btn cps-scratch-mode ${mode === 'replace' ? 'is-active' : ''}" data-action="director-scratch-mode" title="切换移入方式：替换目标槽 / 追加到目标槽">${mode === 'replace' ? '替换' : '追加'}</button>
                    <button type="button" class="cps-slot-btn cps-scratch-clear" data-action="director-clear-scratch" title="清空暂存区">清空</button>
                </div>
            </div>
            <div class="cps-scratch-list">${chips}</div>`;
    },

    moveScratchToSlots({ target = 'auto', mode = '' } = {}) {
        const list = this.scratchTags();
        if (!list.length) {
            toast('暂存区是空的。', 'info');
            return;
        }
        const moveMode = mode || (this.uiState().scratchMoveMode === 'replace' ? 'replace' : 'append');
        const slots = this.directorSlots;
        const buckets = { character: [], outfit: [], scene: [] };
        const stay = [];
        for (const text of list) {
            let slot = target === 'scene' ? 'scene' : target === 'outfit' ? 'outfit' : this.scratchSlotFor(text);
            if (!['character', 'outfit', 'scene'].includes(slot)) slot = 'scene';
            if (slot === 'character' && slots.characterLocked) {
                stay.push(text);
                continue;
            }
            if (slot === 'outfit' && slots.outfitLocked) {
                stay.push(text);
                continue;
            }
            if (slot === 'scene' && slots.sceneLocked) {
                stay.push(text);
                continue;
            }
            buckets[slot].push(text);
        }
        const movedCount = buckets.character.length + buckets.outfit.length + buckets.scene.length;
        if (!movedCount) {
            toast('目标槽位已锁定，暂存 Tag 未移动，请先解锁对应槽位。', 'warning');
            return 0;
        }
        this.pushDirectorUndoSnapshot();
        const multiActor = Array.isArray(slots.actors) && slots.actors.length >= 2;
        const activeIdx = multiActor ? Math.max(0, Math.min(slots.actors.length - 1, Number(slots.activeActorIndex) || 0)) : 0;
        if (buckets.character.length) {
            slots.character = moveMode === 'replace' ? buckets.character.join(', ') : joinPromptFragments([slots.character, ...buckets.character]);
        }
        if (buckets.outfit.length) {
            const joined = moveMode === 'replace' ? buckets.outfit.join(', ') : joinPromptFragments([multiActor ? slots.actors[activeIdx].outfit : slots.outfit, ...buckets.outfit]);
            if (multiActor) slots.actors[activeIdx].outfit = joined;
            else slots.outfit = joined;
            slots.outfitNames = moveMode === 'replace' ? ['暂存移入'] : [...new Set([...(slots.outfitNames || []), '暂存移入'])];
        }
        if (buckets.scene.length) {
            slots.scene = moveMode === 'replace' ? buckets.scene.join(', ') : joinPromptFragments([slots.scene, ...buckets.scene]);
        }
        this.saveScratchTags(stay);
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        this.updateEditorMeta?.();
        const skipped = stay.length ? `；${stay.length} 个因槽位锁定保留在暂存区` : '';
        toast(`已移入积木：角色槽 ${buckets.character.length} · 服装槽 ${buckets.outfit.length} · 剧情槽 ${buckets.scene.length}（${moveMode === 'replace' ? '替换' : '追加'}）${skipped}`, 'success');
        return movedCount;
    },

    async directorMoveScratchAndMergeScene() {
        const list = this.scratchTags();
        if (!list.length) {
            toast('暂存区是空的。', 'info');
            return;
        }
        if (this.directorSlots.sceneLocked) {
            toast('剧情槽已锁定，请先解锁再移入并融句。', 'warning');
            return;
        }
        const combined = joinPromptFragments([this.directorSlots.scene, ...list]);
        this.saveScratchTags([]);
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = combined;
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        await this.directorMergeSceneFlow();
    },

    mergeClassifyCharacterIds() {
        if (!(this.autoClassifyCharacterIds instanceof Set)) this.autoClassifyCharacterIds = new Set();
        if (!(this.manualClassifyCharacterIds instanceof Set)) this.manualClassifyCharacterIds = new Set();
        const merged = [];
        const seen = new Set();
        const pushValid = (id) => {
            const key = String(id || '').trim();
            if (!key || seen.has(key)) return;
            if (typeof this.activeCharacter === 'function' && !this.activeCharacter(key)) return;
            seen.add(key);
            merged.push(key);
        };
        for (const id of this.manualClassifyCharacterIds) pushValid(id);
        for (const id of this.autoClassifyCharacterIds) pushValid(id);
        this.pendingClassifyCharacterIds = merged;
        return merged;
    },

    syncAutoClassifyFromPrompt() {
        if (!(this.autoClassifyCharacterIds instanceof Set)) this.autoClassifyCharacterIds = new Set();
        if (!(this.manualClassifyCharacterIds instanceof Set)) this.manualClassifyCharacterIds = new Set();
        const s = this.directorSlots || {};
        const parts = [
            this.editorText || '',
            s.character || '',
            s.outfit || '',
            s.scene || '',
            ...((Array.isArray(s.actors) ? s.actors : []).flatMap((a) => [a?.character || '', a?.outfit || ''])),
        ].map((v) => String(v || '').trim()).filter(Boolean);
        const combined = parts.join(', ');
        const nextAuto = new Set();
        if (combined && typeof this.getAtEntries === 'function') {
            const matches = findAtMatches(combined, this.getAtEntries());
            for (const m of matches) {
                if (m?.entry?.kind === 'character' && m.entry.id) nextAuto.add(String(m.entry.id));
            }
        }
        if (Array.isArray(s.actors)) {
            for (const a of s.actors) {
                if (a?.characterId && (String(a.character || '').trim() || String(a.outfit || '').trim())) {
                    nextAuto.add(String(a.characterId));
                }
            }
        }
        if (s.primaryCharacterId && String(s.character || '').trim()) {
            nextAuto.add(String(s.primaryCharacterId));
        }
        // 手动归类（+ 添加 / 批量写入 / 归类到）只清理已从角色库删除的无效 ID；
        // 是否出现在正文里由 autoClassifyCharacterIds 负责，避免用户主动添加的芯片被打字误删。
        for (const id of Array.from(this.manualClassifyCharacterIds)) {
            const key = String(id || '').trim();
            const alive = key && (typeof this.activeCharacter !== 'function' || Boolean(this.activeCharacter(key)));
            if (!alive) this.manualClassifyCharacterIds.delete(id);
        }
        this.autoClassifyCharacterIds = nextAuto;
        return this.mergeClassifyCharacterIds();
    },

    resetDirectorMetadataForSlot(slot) {
        const s = this.directorSlots;
        if (!s) return;
        if (slot === 'character' || slot === 'all') {
            s.character = '';
            s.characterNames = [];
            s.primaryCharacterId = '';
            s.actors = [];
            s.activeActorIndex = 0;
        }
        if (slot === 'outfit' || slot === 'all') {
            s.outfit = '';
            s.outfitNames = [];
        }
        if (slot === 'scene' || slot === 'all') {
            s.scene = '';
            s.activeTweaks = [];
        }
        if (slot === 'all') {
            this.autoClassifyCharacterIds = new Set();
            this.manualClassifyCharacterIds = new Set();
            this.pendingClassifyCharacterIds = [];
        } else {
            this.syncAutoClassifyFromPrompt();
        }
    },

    syncDirectorSlotsFromText(text, { force = false } = {}) {
        if (this._directorSyncing) return;
        const raw = String(text || '').trim();
        if (!raw) {
            if (!this.directorSlots.characterLocked || force) {
                this.directorSlots.character = '';
                this.directorSlots.characterNames = [];
                this.directorSlots.primaryCharacterId = '';
                this.directorSlots.actors = [];
                this.directorSlots.activeActorIndex = 0;
            }
            this.directorSlots.outfit = '';
            this.directorSlots.outfitNames = [];
            this.directorSlots.scene = '';
            this.directorSlots.activeTweaks = [];
            this.syncAutoClassifyFromPrompt();
            this.renderDirectorClassifyBar?.();
            this.renderQuickClassify?.();
            return;
        }
        const split = splitPromptToDirectorSlots(text, { style: this.directorStyle() });
        if (!this.directorSlots.characterLocked || force) {
            this.directorSlots.character = split.character;
            if (!String(split.character || '').trim()) {
                this.directorSlots.primaryCharacterId = '';
                this.directorSlots.characterNames = [];
            }
            if (Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2) {
                const lowerRaw = raw.toLowerCase();
                const remaining = this.directorSlots.actors.filter((actor) => {
                    const charText = String(actor?.character || '').trim();
                    if (charText && lowerRaw.includes(charText.toLowerCase())) return true;
                    const aName = String(actor?.name || '').trim();
                    if (aName && (lowerRaw.includes(`@${aName.toLowerCase()}`) || lowerRaw.includes(aName.toLowerCase()))) return true;
                    const rec = actor?.characterId ? (this.characters || []).find((c) => c.id === actor.characterId) : null;
                    if (rec && Array.isArray(rec.aliases)) {
                        return rec.aliases.some((al) => { const k = String(al || '').trim().toLowerCase(); return k && lowerRaw.includes(`@${k}`); });
                    }
                    return false;
                });
                if (remaining.length < this.directorSlots.actors.length) {
                    if (remaining.length >= 2) {
                        this.directorSlots.actors = remaining;
                        this.directorSlots.activeActorIndex = Math.min(this.directorSlots.activeActorIndex || 0, remaining.length - 1);
                        this.directorSlots.characterNames = remaining.map((a) => a.name).filter(Boolean);
                    } else if (remaining.length === 1) {
                        this.directorSlots.actors = [];
                        this.directorSlots.activeActorIndex = 0;
                        this.directorSlots.characterNames = remaining[0].name ? [remaining[0].name] : [];
                        this.directorSlots.primaryCharacterId = remaining[0].characterId || '';
                    } else {
                        this.directorSlots.actors = [];
                        this.directorSlots.activeActorIndex = 0;
                        this.directorSlots.characterNames = [];
                        this.directorSlots.primaryCharacterId = '';
                    }
                }
            }
        }
        this.directorSlots.outfit = split.outfit;
        this.directorSlots.scene = split.scene;
        this.syncAutoClassifyFromPrompt();
        this.renderDirectorClassifyBar?.();
        this.renderQuickClassify?.();
    },

    composeCurrentSlots() {
        const actors = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2
            ? this.directorSlots.actors
            : null;
        return composeDirectorPrompt({
            character: this.directorSlots.character,
            outfit: this.directorSlots.outfit,
            scene: this.directorSlots.scene,
            style: this.directorStyle(),
            activeTweaks: this.directorSlots.activeTweaks,
            connectorCharacter: this.directorSlots.connectorCharacter || ' and ',
            connectorOutfit: this.directorSlots.connectorOutfit || ', wearing ',
            connectorScene: this.directorSlots.connectorScene || ', ',
            actors,
        });
    },

    buildFinalPositivePrompt() {
        const fixed = this.currentFixed?.() || {};
        const rawPositive = serializeTagsForPrompt(this.editorTags);
        const expanded = this.resolveEditorPromptWithAt ? this.resolveEditorPromptWithAt(rawPositive) : { text: rawPositive, matchedCharacterIds: [] };
        const charCount = new Set([
            ...(this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))),
            ...(expanded.matchedCharacterIds || []),
        ]).size;
        const withSolo = applySoloShield(expanded.text, {
            enabled: Boolean(this.uiState().directorSoloLock),
            style: this.directorStyle(),
            characterCount: charCount,
        });
        return joinPromptFragments([fixed.pre || '', withSolo, fixed.post || '']);
    },

    syncEditorFromDirectorSlots({ pushUndo = false, renderBlocks = false } = {}) {
        if (pushUndo) this.pushDirectorUndoSnapshot();
        const composed = this.composeCurrentSlots();
        this._directorSyncing = true;
        try {
            this.setEditorText(composed, { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        this.syncAutoClassifyFromPrompt();
        if (renderBlocks) {
            if (this.uiState?.().activeTab === 'workbench') this.renderDirectorBlocks();
            else this._workbenchDirty = true;
        }
        this.renderDirectorClassifyBar?.();
        this.renderQuickClassify?.();
        this.renderAtHitBar();
        this.updateDirectorUndoButtons();
    },

    /* ---- Header Style Pills & Classify Bar ---- */

    renderDirectorHeaderControls() {
        if (!this.root) return;
        const style = this.directorStyle();
        this.root.querySelectorAll('[data-action="director-style"]').forEach((btn) => {
            const active = btn.dataset.style === style;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        this.renderDirectorClassifyBar();
        this.updateDirectorInputModeUI();
        this.updateDirectorUndoButtons();
    },

    renderDirectorClassifyBar() {
        if (!this.root) return;
        const container = this.root.querySelector('#cps-director-classify');
        if (!container) return;
        const ids = (this.pendingClassifyCharacterIds || [])
            .map(String)
            .filter((id) => Boolean(this.activeCharacter?.(id)));
        const chips = ids.map((id) => {
            const char = this.activeCharacter(id);
            return `<span class="cps-dir-classify-chip" title="本次出图自动归类到角色：${htmlValue(char.name)}">
                <span>${htmlValue(char.name)}</span>
                <button type="button" data-action="quick-remove-character" data-id="${htmlValue(id)}" aria-label="取消归类 ${htmlValue(char.name)}">×</button>
            </span>`;
        }).join('');
        container.innerHTML = `
            ${chips}
            <button type="button" class="cps-dir-classify-add" data-action="director-pick-character" title="选择出场角色并自动归类">
                <i class="fa-solid fa-plus" aria-hidden="true"></i>${ids.length ? '' : '<span>归类角色</span>'}
            </button>`;
    },

    setDirectorStyle(style) {
        const next = normalizeDirectorStyle(style, 'moss');
        const patch = { directorStyle: next, storyPromptStyle: next };
        if (next === 'moss' && !this.uiState().editorModeUserPicked) {
            patch.editorMode = 'blocks';
        }
        this.saveUi(patch);
        this.renderDirectorHeaderControls();
        this.applyEditorMode();
        this.renderDirectorBlocks();
        this.updateEditorMeta();
        try {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent('cps:style-changed', { detail: { style: next } }));
            }
        } catch {
            // ignore
        }
    },

    /* ---- 3-Slot Director Blocks Renderer ---- */

    renderDirectorBlocks() {
        if (!this.root) return;
        const root = this.root.querySelector('#cps-director-blocks');
        if (!root) return;
        const s = this.directorSlots;
        const col = this.directorSlotsCollapsed;
        const style = this.directorStyle();
        const isMoss = style === 'moss';

        const multiActor = Array.isArray(s.actors) && s.actors.length >= 2;
        const activeIdx = multiActor ? Math.max(0, Math.min(s.actors.length - 1, Number(s.activeActorIndex) || 0)) : 0;
        const currentActor = multiActor ? s.actors[activeIdx] : null;
        const displayChar = multiActor ? (currentActor?.character || '') : (s.character || '');
        const displayOutfit = multiActor ? (currentActor?.outfit || '') : (s.outfit || '');

        const actorTabsHtml = multiActor
            ? `<div class="cps-dir-actor-tabs" role="tablist" aria-label="多人分身防串衣">
                ${s.actors.map((a, idx) => `<span class="cps-dir-actor-tab-wrap ${idx === activeIdx ? 'is-active' : ''}"><button type="button" class="cps-dir-actor-tab ${idx === activeIdx ? 'is-active' : ''}" data-action="director-select-actor" data-actor-index="${idx}">${htmlValue(a.name || `人物 ${idx + 1}`)}</button><button type="button" class="cps-dir-actor-remove" data-action="director-remove-actor" data-actor-index="${idx}" title="移出 ${htmlValue(a.name || `人物 ${idx + 1}`)}" aria-label="移出 ${htmlValue(a.name || `人物 ${idx + 1}`)}">×</button></span>`).join('')}
                <span class="cps-meta">各自独立服装 · 共享下方剧情槽</span>
               </div>`
            : '';

        const charBadges = (s.characterNames || []).length
            ? s.characterNames.map((n) => `<span class="cps-slot-badge">${htmlValue(n)}</span>`).join('')
            : '<span class="cps-slot-hint">未选角色（支持 @角色名）</span>';

        const outfitBadges = (s.outfitNames || []).length
            ? s.outfitNames.map((n) => `<span class="cps-slot-badge is-outfit">${htmlValue(n)}</span>`).join('')
            : '<span class="cps-slot-hint">纯服装描述（不含 wearing）</span>';

        const activeTweakSet = new Set(s.activeTweaks || []);
        const tweaksHtml = DIRECTOR_TWEAKS.map((item) => {
            const active = activeTweakSet.has(item.id);
            return `<button type="button" class="cps-tweak-chip ${active ? 'is-active' : ''}" data-action="director-toggle-tweak" data-tweak="${item.id}" aria-pressed="${active ? 'true' : 'false'}" title="${htmlValue(getDirectorTweakText(item.id, style))}">${htmlValue(item.label)}</button>`;
        }).join('');

        const hasChar = Boolean(displayChar.trim());
        const hasOutfit = Boolean(displayOutfit.trim());
        const hasScene = Boolean(String(s.scene || '').trim());
        const charAtTokens = displayChar.match(/@(?:[^\s,，;；、@]+(?:\s(?!and\b|alongside\b|together\b)[A-Za-z][^\s,，;；、@]*)*)/gi) || [];
        const showCharConnector = isMoss && charAtTokens.length >= 2;
        const connCharVal = s.connectorCharacter || ' and ';
        const connCharLabel = CHARACTER_CONNECTORS.find((c) => c.value === connCharVal)?.label || connCharVal;
        const connOutfitVal = s.connectorOutfit || ', wearing ';
        const connSceneVal = s.connectorScene || ', ';
        const connOutfitLabel = OUTFIT_CONNECTORS.find((c) => c.value === connOutfitVal)?.label || connOutfitVal;
        const connSceneLabel = SCENE_CONNECTORS.find((c) => c.value === connSceneVal)?.label || connSceneVal;

        const connCharHtml = showCharConnector ? `
            <div class="cps-slot-connector-inline cps-slot-connector-char">
                <span class="cps-conn-prefix">↳ 人物连接：</span>
                <button type="button" class="cps-connector-pill cps-connector-chip" data-action="director-connector-menu" data-connector="character" title="MOSS 连续 @角色 之间的连接词">
                    <span>${htmlValue(connCharLabel)}</span><i class="fa-solid fa-caret-down" aria-hidden="true"></i>
                </button>
            </div>` : '';

        const connOutfitHtml = isMoss ? `
            <div class="cps-slot-connector-inline ${hasChar ? '' : 'is-dim'}">
                <span class="cps-conn-prefix">↳ 接续角色：</span>
                <button type="button" class="cps-connector-pill cps-connector-chip" data-action="director-connector-menu" data-connector="outfit" title="MOSS 槽间连接词（不污染输入框原文）">
                    <span>${htmlValue(connOutfitLabel)}</span><i class="fa-solid fa-caret-down" aria-hidden="true"></i>
                </button>
                ${hasChar ? '' : '<span class="cps-conn-hint">待前槽填写后生效</span>'}
            </div>` : '';

        const connSceneHtml = isMoss ? `
            <div class="cps-slot-connector-inline ${(hasChar || hasOutfit) ? '' : 'is-dim'}">
                <span class="cps-conn-prefix">↳ 接续上文：</span>
                <button type="button" class="cps-connector-pill cps-connector-chip" data-action="director-connector-menu" data-connector="scene" title="MOSS 槽间连接词（不污染输入框原文）">
                    <span>${htmlValue(connSceneLabel)}</span><i class="fa-solid fa-caret-down" aria-hidden="true"></i>
                </button>
                ${(hasChar || hasOutfit) ? '' : '<span class="cps-conn-hint">待前槽填写后生效</span>'}
            </div>` : '';

        root.innerHTML = `
            <div class="cps-dir-blocks-top">
                <span class="cps-meta">三段积木自动按 <b>${htmlValue(style.toUpperCase())}</b> 风格无损拼接</span>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="director-ai-split" title="调用全局 AI 将当前完整提示词精准拆分到三个槽位">
                    <i class="fa-solid fa-wand-sparkles" aria-hidden="true"></i>AI 精准拆槽
                </button>
            </div>
            ${actorTabsHtml}

            <div class="cps-dir-slot cps-dir-slot-char ${s.characterLocked ? 'is-locked' : ''} ${col.character ? 'is-collapsed' : ''}" data-slot="character">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="character">
                        <i class="fa-solid fa-user" aria-hidden="true"></i>
                        <b><span class="cps-slot-title-full">${multiActor ? `角色槽 · ${htmlValue(currentActor?.name || '')}` : '角色槽'}</span><span class="cps-slot-title-short">角色</span></b>
                        <span class="cps-slot-badges">${charBadges}</span>
                    </button>
                    <div class="cps-dir-slot-actions cps-d-only">
                        <div class="cps-dir-slot-funcs">
                            <button type="button" class="cps-slot-btn" data-action="director-pick-character">换人</button>
                            <button type="button" class="cps-slot-btn" data-action="director-save-character">存为角色</button>
                        </div>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn ${s.characterLocked ? 'is-active' : ''}" data-action="director-lock-char" data-slot="character" aria-label="${s.characterLocked ? '解锁角色槽' : '锁定角色槽'}" title="${s.characterLocked ? '已锁定：随机/换装/只补场景不会修改角色槽（点击解锁）' : '锁定角色槽（随机/换装时跳过）'}">
                            <i class="fa-solid ${s.characterLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-clear-slot" data-slot="character" aria-label="清空角色槽" title="清空角色槽">
                            <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                        </button>
                    </div>
                    <div class="cps-dir-slot-mobile-actions cps-m-only">
                        <button type="button" class="cps-slot-btn" data-action="director-pick-character">换人</button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn ${s.characterLocked ? 'is-active' : ''}" data-action="director-lock-char" data-slot="character" aria-label="${s.characterLocked ? '解锁角色槽' : '锁定角色槽'}" title="${s.characterLocked ? '解锁角色槽' : '锁定角色槽'}">
                            <i class="fa-solid ${s.characterLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-slot-menu" data-slot="character" aria-label="更多角色槽操作" title="更多操作（存为角色 / 清空）">
                            <i class="fa-solid fa-ellipsis" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.character ? 'hidden' : ''}>
                    <textarea id="cps-slot-character" class="cps-input cps-slot-textarea" rows="2" placeholder="人物外貌、发型、瞳色、气质，或输入 @角色名 自动联想" ${s.characterLocked ? 'readonly' : ''}>${htmlValue(displayChar)}</textarea>
                    ${connCharHtml}
                    <div class="cps-slot-resize-handle" data-slot-resize="character" role="separator" aria-orientation="horizontal" aria-label="拖动调整角色槽高度" title="拖动调整高度（双击恢复默认）"><span class="cps-resize-grip" aria-hidden="true"></span></div>
                </div>
            </div>

            <div class="cps-dir-slot cps-dir-slot-outfit ${s.outfitLocked ? 'is-locked' : ''} ${col.outfit ? 'is-collapsed' : ''}" data-slot="outfit">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="outfit">
                        <i class="fa-solid fa-shirt" aria-hidden="true"></i>
                        <b><span class="cps-slot-title-full">${multiActor ? `服装槽 · ${htmlValue(currentActor?.name || '')}` : '服装槽'}</span><span class="cps-slot-title-short">服装</span></b>
                        <span class="cps-slot-badges">${outfitBadges}</span>
                    </button>
                    <div class="cps-dir-slot-actions cps-d-only">
                        <div class="cps-dir-slot-funcs">
                            <button type="button" class="cps-slot-btn" data-action="director-pick-outfit" title="从衣柜与服装搭配预设选择">换装/搭配</button>
                            <button type="button" class="cps-slot-btn" data-action="director-menu-random-outfit" title="随机抽服饰：数量、衣柜 / 服饰 / 汉服 / 混合池">🎲 随机 ▾</button>
                            <button type="button" class="cps-slot-btn" data-action="director-menu-save-outfit" title="存为单品衣柜 / 存为服装搭配">存为 ▾</button>
                        </div>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn ${s.outfitLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="outfit" aria-label="${s.outfitLocked ? '解锁服装槽' : '锁定服装槽'}" title="${s.outfitLocked ? '已锁定：随机时跳过（点击解锁）' : '锁定服装槽（随机时跳过）'}">
                            <i class="fa-solid ${s.outfitLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-clear-slot" data-slot="outfit" aria-label="清空服装槽" title="清空服装槽">
                            <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                        </button>
                    </div>
                    <div class="cps-dir-slot-mobile-actions cps-m-only">
                        <button type="button" class="cps-slot-btn" data-action="director-pick-outfit" title="换装 / 搭配">换装</button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-menu-random-outfit" aria-label="随机抽服饰" title="随机抽服饰"><i class="fa-solid fa-dice" aria-hidden="true"></i></button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn ${s.outfitLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="outfit" aria-label="${s.outfitLocked ? '解锁服装槽' : '锁定服装槽'}" title="${s.outfitLocked ? '解锁服装槽' : '锁定服装槽'}">
                            <i class="fa-solid ${s.outfitLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-slot-menu" data-slot="outfit" aria-label="更多服装槽操作" title="更多操作（存为衣柜 / 存为搭配 / 清空）">
                            <i class="fa-solid fa-ellipsis" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.outfit ? 'hidden' : ''}>
                    ${connOutfitHtml}
                    <textarea id="cps-slot-outfit" class="cps-input cps-slot-textarea" rows="2" placeholder="纯服装与配饰描述，不需要写 wearing（拼接 MOSS 时会自动衔接）" ${s.outfitLocked ? 'readonly' : ''}>${htmlValue(displayOutfit)}</textarea>
                    <div class="cps-slot-resize-handle" data-slot-resize="outfit" role="separator" aria-orientation="horizontal" aria-label="拖动调整服装槽高度" title="拖动调整高度（双击恢复默认）"><span class="cps-resize-grip" aria-hidden="true"></span></div>
                </div>
            </div>

            <div class="cps-dir-slot cps-dir-slot-scene ${s.sceneLocked ? 'is-locked' : ''} ${col.scene ? 'is-collapsed' : ''}" data-slot="scene">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="scene">
                        <i class="fa-solid fa-clapperboard" aria-hidden="true"></i>
                        <b><span class="cps-slot-title-full">剧情 / 动作 / 场景槽</span><span class="cps-slot-title-short">剧情</span></b>
                        <span class="cps-slot-hint">定向随机 · 场景搭配 · 散词融句</span>
                    </button>
                    <div class="cps-dir-slot-actions cps-d-only">
                        <div class="cps-dir-slot-funcs">
                            <button type="button" class="cps-slot-btn" data-action="director-pick-scene-preset" title="场景 / 动作 / 光影 / 场景搭配预设">🎬 场景/搭配</button>
                            <button type="button" class="cps-slot-btn" data-action="director-menu-random-scene" title="随机场景：数量、含魔法系/NSFW、6 大基础分类">🎲 随机 ▾</button>
                            <button type="button" class="cps-slot-btn" data-action="director-merge-scene" title="用 AI 将剧情槽散词融合为流畅 MOSS 画面句（不动角色与服装）">✨ 融句</button>
                            <button type="button" class="cps-slot-btn ${this.directorTweaksOpen ? 'is-active' : ''}" data-action="director-toggle-tweaks" title="导演微调胶囊">
                                <i class="fa-solid fa-sliders" aria-hidden="true"></i>微调${activeTweakSet.size ? ` (${activeTweakSet.size})` : ''}
                            </button>
                            <button type="button" class="cps-slot-btn" data-action="director-menu-save-scene" title="存为场景/动作预设 / 存为完整搭配">存为 ▾</button>
                        </div>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn ${s.sceneLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="scene" aria-label="${s.sceneLocked ? '解锁剧情槽' : '锁定剧情槽'}" title="${s.sceneLocked ? '已锁定：随机时跳过（点击解锁）' : '锁定剧情槽（随机时跳过）'}">
                            <i class="fa-solid ${s.sceneLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-clear-slot" data-slot="scene" aria-label="清空剧情槽" title="清空剧情槽">
                            <i class="fa-solid fa-trash-can" aria-hidden="true"></i>
                        </button>
                    </div>
                    <div class="cps-dir-slot-mobile-actions cps-m-only">
                        <button type="button" class="cps-slot-btn" data-action="director-pick-scene-preset" title="场景 / 动作 / 光影 / 场景搭配预设">场景</button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-menu-random-scene" aria-label="随机场景" title="随机场景 / 动作"><i class="fa-solid fa-dice" aria-hidden="true"></i></button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-merge-scene" aria-label="散词融句" title="散词融句"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i></button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn ${s.sceneLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="scene" aria-label="${s.sceneLocked ? '解锁剧情槽' : '锁定剧情槽'}" title="${s.sceneLocked ? '解锁剧情槽' : '锁定剧情槽'}">
                            <i class="fa-solid ${s.sceneLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>
                        </button>
                        <button type="button" class="cps-slot-btn cps-slot-icon-btn" data-action="director-slot-menu" data-slot="scene" aria-label="更多剧情槽操作" title="更多操作（微调 / 存为预设 / 清空）">
                            <i class="fa-solid fa-ellipsis" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.scene ? 'hidden' : ''}>
                    ${connSceneHtml}
                    <div class="cps-dir-tweaks-bar" ${this.directorTweaksOpen ? '' : 'hidden'}>${tweaksHtml}</div>
                    <textarea id="cps-slot-scene" class="cps-input cps-slot-textarea" rows="2" placeholder="姿势、表情、剧情动作、构图景别、光影与环境背景（支持 @快捷词）" ${s.sceneLocked ? 'readonly' : ''}>${htmlValue(s.scene)}</textarea>
                    <div class="cps-slot-resize-handle" data-slot-resize="scene" role="separator" aria-orientation="horizontal" aria-label="拖动调整剧情槽高度" title="拖动调整高度（双击恢复默认）"><span class="cps-resize-grip" aria-hidden="true"></span></div>
                </div>
            </div>`;
        this.renderScratchZone?.();
        this.applySlotHeights?.();
        this.bindSlotResizeHandles?.();
    },

    /* ---- Slot/textarea resizable heights (pointer drag + dblclick reset, persisted in ui.slotHeights) ---- */
    slotHeights() {
        const raw = this.uiState?.()?.slotHeights;
        return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    },

    slotDefaultHeight(slot) {
        return slot === 'scene' || slot === 'text' ? 96 : 82;
    },

    saveSlotHeight(slot, height) {
        const next = { ...this.slotHeights() };
        const h = Number(height);
        if (!Number.isFinite(h) || h <= 0) delete next[slot];
        else next[slot] = Math.max(60, Math.min(360, Math.round(h)));
        this.saveUi?.({ slotHeights: next });
    },

    applySlotHeights() {
        if (!this.root) return;
        const heights = this.slotHeights();
        for (const slot of ['character', 'outfit', 'scene', 'text']) {
            const ta = slot === 'text'
                ? this.root.querySelector('#cps-editor-text')
                : this.root.querySelector(`#cps-slot-${slot}`);
            if (!ta) continue;
            const saved = Number(heights[slot]);
            if (Number.isFinite(saved) && saved >= 60) {
                ta.style.height = `${Math.max(60, Math.min(360, Math.round(saved)))}px`;
            } else {
                ta.style.removeProperty('height');
            }
        }
    },

    bindSlotResizeHandles(scope = this.root) {
        if (!scope || typeof scope.querySelectorAll !== 'function') return;
        scope.querySelectorAll('.cps-slot-resize-handle:not([data-resize-bound])').forEach((handle) => {
            const slot = String(handle.dataset.slotResize || '');
            const textarea = slot === 'text'
                ? scope.querySelector('#cps-editor-text')
                : scope.querySelector(`#cps-slot-${slot}`);
            if (!slot || !textarea) return;
            handle.dataset.resizeBound = '1';
            const getHeight = () => {
                const rectH = textarea.getBoundingClientRect().height;
                if (rectH > 0) return rectH;
                const inline = parseFloat(textarea.style.height);
                return Number.isFinite(inline) && inline > 0 ? inline : this.slotDefaultHeight(slot);
            };
            const applyHeight = (h, persist = false) => {
                const clamped = Math.max(60, Math.min(360, Math.round(h)));
                textarea.style.height = `${clamped}px`;
                if (persist) this.saveSlotHeight(slot, clamped);
                return clamped;
            };
            let drag = null;
            handle.addEventListener('pointerdown', (event) => {
                if (event.pointerType === 'mouse' && typeof event.button === 'number' && event.button !== 0) return;
                event.preventDefault();
                drag = { pointerId: event.pointerId, startY: event.clientY, startH: getHeight() };
                try { handle.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
                handle.classList.add('is-dragging');
            });
            handle.addEventListener('pointermove', (event) => {
                if (!drag || event.pointerId !== drag.pointerId) return;
                event.preventDefault();
                applyHeight(drag.startH + (event.clientY - drag.startY));
            });
            const finish = (event) => {
                if (!drag || (event && event.pointerId !== drag.pointerId)) return;
                const pointerId = drag.pointerId;
                drag = null;
                try { handle.releasePointerCapture?.(pointerId); } catch { /* ignore */ }
                handle.classList.remove('is-dragging');
                applyHeight(getHeight(), true);
            };
            handle.addEventListener('pointerup', finish);
            handle.addEventListener('pointercancel', finish);
            handle.addEventListener('dblclick', (event) => {
                event.preventDefault();
                const def = this.slotDefaultHeight(slot);
                applyHeight(def, true);
            });
        });
    },

    onDirectorSlotInput(slot, value) {
        if (!['character', 'outfit', 'scene'].includes(slot)) return;
        if (slot === 'character' && this.directorSlots.characterLocked) return;
        if (slot === 'outfit' && this.directorSlots.outfitLocked) return;
        if (slot === 'scene' && this.directorSlots.sceneLocked) return;
        const trimmed = String(value || '').trim();
        const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
        let collapsedAllActors = false;
        if (multiActor && (slot === 'character' || slot === 'outfit')) {
            const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            this.directorSlots.actors[idx][slot] = value;
            const allEmpty = this.directorSlots.actors.every((a) => !String(a?.character || '').trim() && !String(a?.outfit || '').trim());
            if (allEmpty) {
                this.directorSlots.actors = [];
                this.directorSlots.activeActorIndex = 0;
                this.directorSlots.character = '';
                this.directorSlots.outfit = '';
                this.directorSlots.characterNames = [];
                this.directorSlots.primaryCharacterId = '';
                this.directorSlots.outfitNames = [];
                collapsedAllActors = true;
            }
        } else {
            this.directorSlots[slot] = value;
            if (slot === 'character' && !trimmed) {
                this.directorSlots.characterNames = [];
                this.directorSlots.primaryCharacterId = '';
            }
            if (slot === 'outfit' && !trimmed) this.directorSlots.outfitNames = [];
        }
        if (!trimmed || collapsedAllActors) {
            const badgeEl = this.root?.querySelector(`.cps-dir-slot[data-slot="${slot}"] .cps-slot-badges`);
            if (badgeEl) {
                if (slot === 'character') {
                    badgeEl.innerHTML = (this.directorSlots.characterNames || []).length
                        ? this.directorSlots.characterNames.map((n) => `<span class="cps-slot-badge">${htmlValue(n)}</span>`).join('')
                        : '<span class="cps-slot-hint">未选角色（支持 @角色名）</span>';
                } else if (slot === 'outfit') {
                    badgeEl.innerHTML = (this.directorSlots.outfitNames || []).length
                        ? this.directorSlots.outfitNames.map((n) => `<span class="cps-slot-badge is-outfit">${htmlValue(n)}</span>`).join('')
                        : '<span class="cps-slot-hint">纯服装描述（不含 wearing）</span>';
                }
            }
            if (collapsedAllActors) {
                this.root?.querySelector('.cps-dir-actor-tabs')?.remove();
                const charTitle = this.root?.querySelector('.cps-dir-slot[data-slot="character"] .cps-slot-title-full');
                if (charTitle) charTitle.textContent = '角色槽';
                const outfitTitle = this.root?.querySelector('.cps-dir-slot[data-slot="outfit"] .cps-slot-title-full');
                if (outfitTitle) outfitTitle.textContent = '服装槽';
            }
        }
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: false });
    },

    toggleDirectorTweak(tweakId) {
        this.pushDirectorUndoSnapshot();
        const set = new Set(this.directorSlots.activeTweaks || []);
        if (set.has(tweakId)) {
            set.delete(tweakId);
            this.directorSlots.scene = stripDirectorTweakFromText(this.directorSlots.scene, tweakId);
        } else {
            set.add(tweakId);
            const phrase = getDirectorTweakText(tweakId, this.directorStyle());
            if (phrase && !this.directorSlots.scene.toLowerCase().includes(phrase.toLowerCase())) {
                this.directorSlots.scene = joinPromptFragments([this.directorSlots.scene, phrase]);
            }
        }
        this.directorSlots.activeTweaks = [...set];
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
    },

    /* ---- Smart Natural-Language Footer & Solo Shield ---- */

    renderDirectorSmartFooter(glossarySummary = null) {
        if (!this.root) return;
        const glossary = this.root.querySelector('#cps-editor-glossary');
        const nlBar = this.root.querySelector('#cps-director-nl-bar');
        const mobileTools = this.root.querySelector('#cps-glossary-mobile-tools');
        const isMoss = this.directorStyle() === 'moss';
        const mobile = Boolean(this.isMobileViewport?.());
        const titleText = this.root.querySelector('#cps-glossary-title-text');
        if (titleText) {
            titleText.textContent = mobile
                ? (isMoss ? '中英对照' : '中文对照')
                : (isMoss ? 'MOSS 中英对照（实时词库）' : '中文匹配对照');
        }

        if (glossarySummary) this._lastGlossarySummary = glossarySummary;
        const summary = glossarySummary || this._lastGlossarySummary || null;

        const useNl = shouldShowNaturalLanguageBar({
            text: this.editorText,
            style: this.directorStyle(),
            glossarySummary: summary,
        });
        // v1.6: the glossary bar is NEVER hidden in MOSS mode — both coexist.
        if (glossary) glossary.hidden = false;
        if (!nlBar) return;

        const ui = this.uiState();
        const charCount = (this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))).length;
        const isMulti = charCount >= 2;
        const soloOn = Boolean(ui.directorSoloLock) && !isMulti;
        const soloPill = (compact) => (isMulti
            ? `<span class="cps-nl-solo-pill is-multi" title="已选 ${charCount} 位角色，自动暂免单人锁"><i class="fa-solid fa-users" aria-hidden="true"></i>多人 (${charCount})</span>`
            : `<button type="button" class="cps-nl-solo-pill ${soloOn ? 'is-active' : ''}" data-action="director-toggle-solo" aria-pressed="${soloOn ? 'true' : 'false'}" title="针对无负面词工作流：出图最终组装时自动补充单人锚点，不污染编辑区">
                <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>${compact ? `单人锁${soloOn ? ' · 开' : ''}` : `单人锁 (Solo)${soloOn ? ' · 已开' : ''}`}
            </button>`);

        const overviewHtml = this.directorZhOverviewOpen && this.directorZhOverview
            ? `<div class="cps-nl-overview">
                <div class="cps-nl-overview-head">
                    <span><i class="fa-solid fa-globe" aria-hidden="true"></i>中文画面速览</span>
                    <button type="button" class="cps-slot-btn" data-action="director-close-overview">收起</button>
                </div>
                <p>${htmlValue(this.directorZhOverview)}</p>
            </div>`
            : '';

        if (mobile) {
            // v1.7: merge the MOSS bilingual shortcut + solo shield into the
            // glossary header as one compact single-line tool strip.
            if (mobileTools) mobileTools.innerHTML = useNl ? soloPill(true) : '';
            const showOverview = useNl && Boolean(this.directorZhOverviewOpen && this.directorZhOverview);
            nlBar.hidden = !showOverview;
            nlBar.innerHTML = showOverview ? overviewHtml : '';
            this.renderDirectorBilingual?.();
            return;
        }
        if (mobileTools) mobileTools.innerHTML = '';

        nlBar.hidden = !useNl;
        if (!useNl) {
            this.renderDirectorBilingual?.();
            return;
        }

        const gen = this.currentProfile?.()?.gen || {};
        const warnings = buildDirectorWarnings({
            width: Number(gen.width || 0),
            height: Number(gen.height || 0),
            characterCount: charCount,
            sceneText: this.directorSlots.scene,
            hasSubject: Boolean(this.directorSlots.character || this.directorSlots.outfit),
        });

        const warningHtml = warnings.length
            ? warnings.map((w) => `<span class="cps-nl-warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>${htmlValue(w.text)}</span>`).join('')
            : '';

        nlBar.innerHTML = `
            <div class="cps-nl-row">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="director-zh-overview" title="调用全局 AI 将当前英文提示词翻译为简洁中文速览">
                    <i class="fa-solid fa-globe" aria-hidden="true"></i>一键中文速览
                </button>
                ${soloPill(false)}
                ${warningHtml}
            </div>
            ${overviewHtml}`;
        this.renderDirectorBilingual?.();
    },

    /* ---- MOSS Sentence-by-Sentence Bilingual Cards (v1.6) ---- */

    bilingualSourceHash() {
        const s = this.directorSlots;
        return JSON.stringify([String(s.character || '').trim(), String(s.outfit || '').trim(), String(s.scene || '').trim()]);
    },

    renderDirectorBilingual() {
        if (!this.root) return;
        const box = this.root.querySelector('#cps-glossary-bilingual');
        const btn = this.root.querySelector('#cps-glossary-bilingual-btn');
        if (!box) return;
        if (btn) btn.setAttribute('aria-expanded', this.directorBilingualOpen ? 'true' : 'false');
        if (!this.directorBilingualOpen) {
            box.hidden = true;
            return;
        }
        const cache = this.directorBilingual;
        box.hidden = false;
        if (!cache) {
            box.innerHTML = '<div class="cps-bilingual-empty">还没有逐句对照缓存，点击「逐句中英对照」生成。</div>';
            return;
        }
        const stale = cache.hash !== this.bilingualSourceHash();
        const labels = { character: '角色槽', outfit: '服装槽', scene: '剧情 / 动作 / 场景槽' };
        const cards = ['character', 'outfit', 'scene'].map((slot) => {
            const item = cache.slots?.[slot] || {};
            const en = String(item.en || '').trim();
            const zh = String(item.zh || '').trim();
            if (!en && !zh) return '';
            return `<div class="cps-bilingual-card" data-slot="${slot}">
                <div class="cps-bilingual-slot"><span>${labels[slot]}</span></div>
                <p class="cps-bilingual-en">${htmlValue(en || '（空）')}</p>
                <p class="cps-bilingual-zh">${htmlValue(zh || '（暂无译文）')}</p>
            </div>`;
        }).filter(Boolean).join('');
        box.innerHTML = `
            <div class="cps-bilingual-head">
                <b><i class="fa-solid fa-globe" aria-hidden="true"></i>逐句中英对照</b>
                ${stale ? '<span class="cps-bilingual-stale">文本已变化 · 译文可能过期</span>' : '<span class="cps-meta">三槽逐句双语对照</span>'}
                <div class="cps-bilingual-actions">
                    <button type="button" class="cps-slot-btn" data-action="director-bilingual-refresh" title="按当前三槽文本重新翻译">${stale ? '刷新对照' : '重新翻译'}</button>
                    <button type="button" class="cps-slot-btn" data-action="director-bilingual-close">收起</button>
                </div>
            </div>
            <div class="cps-bilingual-cards">${cards || '<div class="cps-bilingual-empty">三槽为空，暂无可对照内容。</div>'}</div>`;
    },

    async directorBilingualTranslateFlow() {
        const s = this.directorSlots;
        const character = String(s.character || '').trim();
        const outfit = String(s.outfit || '').trim();
        const scene = String(s.scene || '').trim();
        if (!character && !outfit && !scene) {
            toast('三槽为空，暂无可对照内容。', 'info');
            return;
        }
        const prompts = buildDirectorSentenceBilingualPrompts({ character, outfit, scene, style: this.directorStyle() });
        const raw = await this.withBusy('逐句中英对照', () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: 0.2,
            maxTokens: 900,
            taskName: 'MOSS 逐句中英对照',
            featureKey: 'stylePolishSplit',
            quietName: 'Comfy Prompt Studio Bilingual',
            hooks: this.aiHooks(),
        }));
        let parsed = null;
        try {
            parsed = extractJsonObject(raw);
        } catch {
            parsed = null;
        }
        const pickPair = (value, fallbackEn) => {
            if (value && typeof value === 'object') {
                return { en: String(value.en || fallbackEn || '').trim(), zh: String(value.zh || '').trim() };
            }
            if (typeof value === 'string' && value.trim()) return { en: fallbackEn || '', zh: value.trim() };
            return { en: fallbackEn || '', zh: '' };
        };
        if (!parsed || typeof parsed !== 'object') {
            const plain = cleanAiPlainText(raw);
            if (!plain) throw new Error('AI 未返回逐句对照结果。');
            this.directorBilingual = {
                hash: this.bilingualSourceHash(),
                slots: { character: { en: character, zh: plain }, outfit: { en: outfit, zh: '' }, scene: { en: scene, zh: '' } },
            };
        } else {
            this.directorBilingual = {
                hash: this.bilingualSourceHash(),
                slots: {
                    character: pickPair(parsed.character, character),
                    outfit: pickPair(parsed.outfit, outfit),
                    scene: pickPair(parsed.scene, scene),
                },
            };
        }
        this.directorBilingualOpen = true;
        this.renderDirectorBilingual();
        toast('已生成三槽逐句中英对照。', 'success');
    },

    async directorBilingualToggle() {
        if (this.directorBilingualOpen) {
            this.directorBilingualOpen = false;
            this.renderDirectorBilingual();
            return;
        }
        if (this.directorBilingual) {
            this.directorBilingualOpen = true;
            this.renderDirectorBilingual();
            return;
        }
        await this.directorBilingualTranslateFlow();
    },

    /* ---- Chinese Director Command Bar ---- */

    updateDirectorInputModeUI() {
        if (!this.root) return;
        const mode = this.uiState().directorInputMode === 'rewrite' ? 'rewrite' : 'translate';
        this.root.querySelectorAll('[data-action="director-input-mode"]').forEach((btn) => {
            const active = btn.dataset.mode === mode;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        const mobileToggle = this.root.querySelector('[data-action="director-input-mode-cycle"]');
        if (mobileToggle) {
            mobileToggle.textContent = mode === 'rewrite' ? '改写 ⇄' : '译入 ⇄';
            mobileToggle.classList.toggle('is-active', mode === 'rewrite');
            mobileToggle.setAttribute('aria-pressed', mode === 'rewrite' ? 'true' : 'false');
        }
        const input = this.root.querySelector('#cps-quick-zh');
        const submitBtn = this.root.querySelector('[data-action="translate-quick"]');
        if (input) {
            input.placeholder = mode === 'rewrite'
                ? '输入中文改词指令（如：把牛仔热裤换成黑色百褶裙 / 改成雨夜街头撑伞）'
                : '输入中文词或画面句，回车本地直查词库或译入剧情槽';
        }
        if (submitBtn) {
            submitBtn.textContent = mode === 'rewrite' ? '改写' : '译入';
        }
    },

    async executeDirectorCommandBar() {
        const input = this.root?.querySelector('#cps-quick-zh');
        const text = String(input?.value || '').trim();
        if (!text) {
            input?.focus();
            toast('先在指令栏里输入中文词或改词指令。', 'info');
            return;
        }
        const mode = this.uiState().directorInputMode === 'rewrite' ? 'rewrite' : 'translate';
        if (mode === 'rewrite') {
            return this.directorAiRewrite(text, input);
        }

        // Mode: translate / append
        // 1. Short Chinese exact-hit in local tag library -> zero API cost!
        if (text.length <= 16 && !/[，。！？,.!?]/.test(text) && Array.isArray(this.tagIndex) && this.tagIndex.length) {
            const hits = searchTags(this.tagIndex, text, { limit: 6 });
            const exact = hits.find((h) => String(h.zh || '').trim().toLowerCase() === text.toLowerCase());
            if (exact) {
                this.pushDirectorUndoSnapshot();
                this.directorSlots.scene = joinPromptFragments([this.directorSlots.scene, exact.en]);
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                if (input) input.value = '';
                toast(`本地词库直出：${exact.en}（未消耗 API）`, 'success');
                return;
            }
        }

        // 2. Call global AI to translate in current director style and append into scene slot.
        const style = this.directorStyle();
        const prompts = buildDirectorZhTranslatePrompts({ text, style });
        const raw = await this.withBusy('译入剧情槽', () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: 0.3,
            maxTokens: 512,
            taskName: '中文导演指令译入',
            featureKey: 'translateRewrite',
            quietName: 'Comfy Prompt Studio Director Translate',
            hooks: this.aiHooks(),
        }));
        const translated = cleanAiPlainText(raw);
        if (!translated) throw new Error('AI 未返回有效译文。');
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = joinPromptFragments([this.directorSlots.scene, translated]);
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        if (input) input.value = '';
        toast(`已译入剧情槽：${truncateText(translated, 48)}`, 'success');
    },

    async directorAiRewrite(instruction, inputEl = null) {
        if (!String(this.editorText || '').trim()) {
            toast('当前编辑区还是空的，请先填入提示词再执行局部改写。', 'info');
            return;
        }
        const style = this.directorStyle();
        const prompts = buildDirectorRewritePrompts({
            text: this.editorText,
            slots: this.directorSlots,
            instruction,
            style,
        });
        const raw = await this.withBusy('AI 局部改写', () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: 0.25,
            maxTokens: 1200,
            taskName: 'AI 局部改写提示词',
            featureKey: 'translateRewrite',
            quietName: 'Comfy Prompt Studio Director Rewrite',
            hooks: this.aiHooks(),
        }));
        const parsed = extractJsonObject(raw);
        this.pushDirectorUndoSnapshot();
        if (parsed && typeof parsed === 'object') {
            if (!this.directorSlots.characterLocked && typeof parsed.character === 'string') {
                this.directorSlots.character = parsed.character.trim();
            }
            if (typeof parsed.outfit === 'string') {
                this.directorSlots.outfit = stripOutfitWearingText(parsed.outfit.trim());
            }
            if (typeof parsed.scene === 'string') {
                this.directorSlots.scene = parsed.scene.trim();
            }
            this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        } else {
            const plain = cleanAiPlainText(raw);
            if (!plain) throw new Error('AI 未返回有效改写结果。');
            this.setEditorText(plain, { skipUndo: true });
            this.renderDirectorBlocks();
        }
        if (inputEl) inputEl.value = '';
        toast('已完成局部改写（可 Ctrl+Z 撤销）。', 'success');
    },

    /* ---- AI Split / Style Convert / Polish / Zh Overview ---- */

    async directorAiSplit() {
        const text = String(this.editorText || '').trim();
        if (!text) {
            toast('编辑区为空，无需拆槽。', 'info');
            return;
        }
        const prompts = buildDirectorSplitPrompts({ text, style: this.directorStyle(), systemPromptOverride: getSettings()?.customPrompts?.['director:split'] || '' });
        const raw = await this.withBusy('AI 精准拆槽', () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: 0.15,
            maxTokens: 1000,
            taskName: 'AI 精准拆槽',
            featureKey: 'stylePolishSplit',
            quietName: 'Comfy Prompt Studio Director Split',
            hooks: this.aiHooks(),
        }));
        const parsed = extractJsonObject(raw);
        if (!parsed || typeof parsed !== 'object') {
            throw new Error('AI 返回格式无法解析为三槽 JSON。');
        }
        this.pushDirectorUndoSnapshot();
        if (!this.directorSlots.characterLocked) {
            this.directorSlots.character = String(parsed.character || '').trim();
        }
        if (!this.directorSlots.outfitLocked) {
            this.directorSlots.outfit = stripOutfitWearingText(String(parsed.outfit || '').trim());
        }
        if (!this.directorSlots.sceneLocked) {
            this.directorSlots.scene = String(parsed.scene || '').trim();
        }
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast('已完成 AI 精准拆槽。', 'success');
    },

    async directorMergeSceneFlow() {
        if (this.directorSlots.sceneLocked) {
            toast('剧情槽已锁定，请先解锁再执行散词融句。', 'warning');
            return;
        }
        const sceneText = String(this.directorSlots.scene || '').trim();
        if (!sceneText) {
            toast('剧情/动作/场景槽是空的，请先填入散词或点选标签。', 'info');
            return;
        }
        const prompts = buildSceneMergePrompts({ sceneText, style: this.directorStyle() });
        const raw = await this.withBusy('散词融句', () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: 0.35,
            maxTokens: 600,
            taskName: '剧情槽散词融句',
            featureKey: 'stylePolishSplit',
            quietName: 'Comfy Prompt Studio Scene Merge',
            hooks: this.aiHooks(),
        }));
        const merged = cleanAiPlainText(raw);
        if (!merged) throw new Error('AI 未返回有效融句结果。');
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = merged;
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast('已完成剧情槽散词融句（可 Ctrl+Z 撤销）。', 'success');
    },

    async directorStyleConvertOrPolish({ targetStyle = '', mode = 'convert' } = {}) {
        const text = String(this.editorText || '').trim();
        if (!text) {
            toast('编辑区为空，无法执行风格转换或润色。', 'info');
            return;
        }
        const style = normalizeDirectorStyle(targetStyle || this.directorStyle(), 'moss');
        const prompts = buildDirectorStyleConvertPrompts({ text, targetStyle: style, mode });
        const label = mode === 'polish' ? '一键润色增强' : `转换为 ${style.toUpperCase()}`;
        const raw = await this.withBusy(label, () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: mode === 'polish' ? 0.45 : 0.2,
            maxTokens: 1200,
            taskName: label,
            featureKey: 'stylePolishSplit',
            quietName: 'Comfy Prompt Studio Style Convert',
            hooks: this.aiHooks(),
        }));
        const converted = cleanAiPlainText(raw);
        if (!converted) throw new Error('AI 未返回有效内容。');
        this.pushDirectorUndoSnapshot();
        if (mode === 'convert') {
            this.saveUi({ directorStyle: style, storyPromptStyle: style });
        }
        this.setEditorText(converted, { skipUndo: true });
        this.renderDirectorHeaderControls();
        this.renderDirectorBlocks();
        toast(`${label}完成（可撤销）。`, 'success');
    },

    async directorZhOverviewFlow() {
        const text = String(this.editorText || '').trim();
        if (!text) {
            toast('编辑区为空，暂无可翻译内容。', 'info');
            return;
        }
        const prompts = buildDirectorZhOverviewPrompts({ text });
        const raw = await this.withBusy('中文速览翻译', () => requestAiCompletion({
            systemPrompt: prompts.systemPrompt,
            userPrompt: prompts.userPrompt,
            temperature: 0.2,
            maxTokens: 420,
            taskName: '一键中文速览',
            featureKey: 'translateRewrite',
            quietName: 'Comfy Prompt Studio Zh Overview',
            hooks: this.aiHooks(),
        }));
        const zh = cleanAiPlainText(raw);
        if (!zh) throw new Error('AI 未返回中文速览。');
        this.directorZhOverview = zh;
        this.directorZhOverviewOpen = true;
        this.renderDirectorSmartFooter();
    },

    /* ---- Story Quick Actions (Scene-Only vs Full) ---- */

    async directorStorySceneOnlyFlow() {
        const ui = this.uiState();
        const style = this.directorStyle();
        const chatCount = Number(ui.aiChatCount) || 6;
        const activeCardKey = this.currentStCardKey?.() || this.activeStCard?.cardKey || '';
        const sortBoundFirst = (list) => [...(list || [])].sort((a, b) => {
            const aBound = activeCardKey && String(a?.boundCardKey || '') === activeCardKey ? 1 : 0;
            const bBound = activeCardKey && String(b?.boundCardKey || '') === activeCardKey ? 1 : 0;
            return bBound - aBound;
        });
        const result = await this.withBusy('读取剧情补充动作与场景', () => generateStoryPrompt({
            chatCount,
            style,
            characters: sortBoundFirst(this.characters).slice(0, 200),
            outfits: this.outfits.slice(0, 200),
            extra: 'Focus strictly on pose, expression, action, lighting, framing and scene background.',
            allowAllCharacters: true,
            hooks: this.aiHooks(),
        }));
        const scene = String(result?.scenePrompt || '').trim();
        if (!scene) {
            toast('未能从最近剧情提取到动作或场景描述。', 'warning');
            return;
        }
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = scene;
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast('已只补动作与场景（保留当前角色槽与服装槽）。', 'success');
    },

    /* ---- Random Inspiration Actions ---- */

    applyRandomOutfitText(text, names = []) {
        const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
        if (multiActor) {
            const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            this.directorSlots.actors[idx].outfit = text;
        } else {
            this.directorSlots.outfit = text;
        }
        this.directorSlots.outfitNames = names;
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
    },

    directorRandomOutfitFlow() {
        this.directorRandomOutfitUnifiedFlow({ pool: 'closet', count: 1 });
    },

    directorRandomOutfitUnifiedFlow({ pool = '', count = null, useAt = null, includeNsfw = null } = {}) {
        if (this.directorSlots.outfitLocked) {
            toast('服装槽已锁定，跳过随机换装。', 'info');
            return;
        }
        const ui = this.uiState();
        const validPools = ['closet', 'outfits', 'combos', 'normal', 'gufeng', 'mixed'];
        const poolKind = validPools.includes(pool) ? pool : (validPools.includes(ui.outfitRandomPool) ? ui.outfitRandomPool : 'closet');
        const n = Math.max(1, Math.min(12, Number.isFinite(Number(count)) && count !== null ? Number(count) : Number(ui.outfitRandomCount) || 1));
        const isClosetPool = ['closet', 'outfits', 'combos'].includes(poolKind);
        const writeAsAt = isClosetPool && (useAt === null ? ui.outfitRandomUseAt !== false : Boolean(useAt));
        const allowNsfw = includeNsfw === null ? ui.outfitRandomIncludeNsfw === true : Boolean(includeNsfw);
        const style = this.directorStyle();
        let picked = [];
        if (isClosetPool) {
            const sourceCount = poolKind === 'outfits' ? (this.outfits || []).length
                : poolKind === 'combos' ? (this.outfitCombos || []).length
                    : (this.outfits || []).length + (this.outfitCombos || []).length;
            if (!sourceCount) {
                toast('衣柜与服装搭配库都还没有预设，请先添加或提取服装，或切换到标签库池抽取。', 'info');
                return;
            }
            const records = pickRandomOutfits({
                outfits: this.outfits || [],
                outfitCombos: this.outfitCombos || [],
                style,
                pool: poolKind,
                count: n,
                includeNsfw: allowNsfw,
                rawRecords: true,
            });
            picked = records.map((item) => {
                if (writeAsAt) return this.presetAtToken(item, outfitPromptText(item));
                const raw = String(item.prompt || '').trim();
                return style === 'moss' ? normalizeMossOutfitText(stripOutfitWearingText(raw)) : stripOutfitWearingText(raw);
            }).filter(Boolean);
        } else {
            picked = pickRandomOutfitFromTags(this.tags || [], this.categories || [], { style, pool: poolKind, count: n });
            if (!picked.length) {
                const label = poolKind === 'gufeng' ? '汉服' : poolKind === 'mixed' ? '服饰 / 汉服' : '服饰';
                toast(`标签库中未找到「${label}」分类标签，请先导入词库或切换抽取池。`, 'info');
                return;
            }
        }
        if (!picked.length) {
            toast(allowNsfw ? '没有抽到可用服装，请检查衣柜或标签库。' : '没有抽到可用服装（当前已排除 NSFW / 情趣 分类，可勾选「含 NSFW / 情趣」后重试）。', 'info');
            return;
        }
        this.pushDirectorUndoSnapshot();
        const text = picked.join(', ');
        const poolLabel = poolKind === 'closet' ? '衣柜与搭配' : poolKind === 'outfits' ? '服装单品' : poolKind === 'combos' ? '服装搭配' : poolKind === 'gufeng' ? '汉服 Tag' : poolKind === 'mixed' ? '混合 Tag' : '服饰 Tag';
        this.applyRandomOutfitText(text, [`随机换装 · ${poolLabel} ×${picked.length}`]);
        this.renderAtHitBar?.();
        this.renderQuickWorkbench?.();
        toast(`已从${poolLabel}随机抽取 ${picked.length} 项服装：${truncateText(text, 64)}`, 'success');
    },

    directorRandomOutfitFromTagsFlow(gufeng = false, count = null, poolKind = '') {
        const pool = poolKind || (gufeng ? 'gufeng' : 'normal');
        this.directorRandomOutfitUnifiedFlow({ pool, count });
    },

    directorRandomSceneFromPoolFlow() {
        if (this.directorSlots.sceneLocked) {
            toast('剧情槽已锁定，跳过随机场景。', 'info');
            return;
        }
        const ui = this.uiState();
        const count = Math.max(1, Math.min(10, Number(ui.sceneRandomCount) || 4));
        const allowedGroups = Array.isArray(ui.sceneRandomCats) && ui.sceneRandomCats.length ? ui.sceneRandomCats : null;
        const picked = pickRandomSceneFromTags(this.tags || [], this.categories || [], {
            style: this.directorStyle(),
            count,
            allowMagic: Boolean(ui.sceneRandomMagic),
            allowNsfw: Boolean(ui.sceneRandomNsfw),
            allowedGroups,
        });
        if (!picked.length) {
            this.directorRandomSceneFlow();
            return;
        }
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = picked.join(', ');
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已定向随机场景（${picked.length} 项）：${truncateText(picked.join(', '), 64)}`, 'success');
    },

    directorRandomSceneFlow() {
        if (this.directorSlots.sceneLocked) {
            toast('剧情槽已锁定，跳过随机场景。', 'info');
            return;
        }
        const picks = [...DIRECTOR_TWEAKS].sort(() => Math.random() - 0.5).slice(0, 2);
        const style = this.directorStyle();
        this.pushDirectorUndoSnapshot();
        this.directorSlots.activeTweaks = picks.map((p) => p.id);
        this.directorSlots.scene = joinPromptFragments(picks.map((p) => getDirectorTweakText(p.id, style)));
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已随机生成镜头与氛围：${picks.map((p) => p.label).join(' + ')}`, 'success');
    },

    directorRandomPoseAndSceneFromLibraryFlow({ mode = 'library', poseCount = null, sceneCount = null, includeNsfw = null, matchActor = null } = {}) {
        if (this.directorSlots.sceneLocked) {
            toast('剧情槽已锁定，跳过随机动作与场景。', 'info');
            return;
        }
        const ui = this.uiState();
        const style = this.directorStyle();
        const useAt = typeof this.useWardrobeAtWrite === 'function' ? this.useWardrobeAtWrite() : true;
        const nsfwAllowed = includeNsfw === null ? ui.sceneRandomIncludeNsfw === true : Boolean(includeNsfw);
        const matchScope = matchActor === null ? ui.sceneRandomMatchActor !== false : Boolean(matchActor);
        let pCount = Math.max(0, Math.min(3, Number.isFinite(Number(poseCount)) && poseCount !== null ? Number(poseCount) : Number(ui.sceneRandomPoseCount ?? 1)));
        let sCount = Math.max(0, Math.min(2, Number.isFinite(Number(sceneCount)) && sceneCount !== null ? Number(sceneCount) : Number(ui.sceneRandomSceneCount ?? 1)));
        if (mode === 'pose') sCount = 0;
        else if (mode === 'scene') pCount = 0;
        if (pCount + sCount <= 0) {
            toast('请至少选择 1 个动作预设或 1 个场景预设。', 'info');
            return;
        }
        const poses = (this.posePresets || []).filter((p) => p && String(p.prompt || '').trim() && (nsfwAllowed || String(p.category || '').toLowerCase() !== 'nsfw'));
        const scenes = (this.scenePresets || []).filter((s) => s && String(s.prompt || s.scene || '').trim());
        const tokens = [];
        const pickedLabels = [];
        const shuffle = (list) => [...list].sort(() => Math.random() - 0.5);
        if (pCount > 0 && poses.length) {
            let pool = poses.slice();
            if (matchScope) {
                const actorCount = Array.isArray(this.directorSlots.actors)
                    ? this.directorSlots.actors.filter((a) => String(a?.character || '').trim()).length
                    : 0;
                const charTokens = String(this.directorSlots.character || '').match(/@(?:[^\s,，;；、@]+(?:\s(?!and\b|alongside\b|together\b)[A-Za-z][^\s,，;；、@]*)*)/gi) || [];
                const targetScope = (actorCount >= 2 || charTokens.length >= 2) ? 'multi' : 'solo';
                const preferred = pool.filter((p) => (p.actorScope === 'solo' || p.actorScope === 'multi' ? p.actorScope : inferPoseActorScope(p)) === targetScope);
                if (preferred.length) pool = preferred;
            }
            for (const preset of shuffle(pool).slice(0, pCount)) {
                const raw = String(preset.prompt || '').trim();
                tokens.push(useAt ? this.presetAtToken(preset, raw) : raw);
                pickedLabels.push(preset.name || '表情动作');
            }
        }
        if (sCount > 0 && scenes.length) {
            for (const preset of shuffle(scenes).slice(0, sCount)) {
                const raw = String(preset.prompt || preset.scene || '').trim();
                tokens.push(useAt ? this.presetAtToken(preset, raw) : raw);
                pickedLabels.push(preset.name || '场景');
            }
        }
        if (!tokens.length) {
            if (!poses.length && !scenes.length) {
                toast('预设库里还没有可用的表情动作或场景预设，请先到衣柜添加，或切换到「标签库散词」随机。', 'info');
            } else {
                toast(nsfwAllowed ? '没有抽到符合条件的动作或场景预设。' : '没有抽到可用预设（已排除 NSFW 动作，可勾选「含 NSFW」后重试）。', 'info');
            }
            return;
        }
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = tokens.join(', ');
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        this.renderAtHitBar?.();
        this.renderQuickWorkbench?.();
        toast(`已从预设库随机抽取 ${tokens.length} 项（${pickedLabels.join(' + ')}）并写入剧情槽。`, 'success');
    },

    /* ---- Random count / pool popovers (v1.6) ---- */

    openRandomOutfitPopover(anchorEl) {
        const ui = this.uiState();
        const count = Math.max(1, Math.min(12, Number(ui.outfitRandomCount) || 1));
        const validPools = ['closet', 'outfits', 'combos', 'normal', 'gufeng', 'mixed'];
        const pool = validPools.includes(ui.outfitRandomPool) ? ui.outfitRandomPool : 'closet';
        const useAt = ui.outfitRandomUseAt !== false;
        const includeNsfw = ui.outfitRandomIncludeNsfw === true;
        const isClosetPool = (value) => ['closet', 'outfits', 'combos'].includes(value);
        const pools = [
            { id: 'closet', label: '衣柜（单品 + 搭配）', hint: '从服装单品与服装搭配预设库随机抽（默认以 @主别名 写入）' },
            { id: 'outfits', label: '仅服装单品', hint: '只从衣柜单品随机抽（默认以 @主别名 写入）' },
            { id: 'combos', label: '仅服装搭配', hint: '只从服装搭配预设随机抽（默认以 @主别名 写入）' },
            { id: 'normal', label: '普通服饰池', hint: '标签库「服饰 / 服装」分类' },
            { id: 'gufeng', label: '古风汉服池', hint: '标签库「汉服 / 古装」分类' },
            { id: 'mixed', label: '服饰 + 汉服混合池', hint: '合并抽取普通服饰与古风汉服' },
        ];
        const pop = this.openDirectorPopover('rand-outfit', anchorEl, `
            <div class="cps-rand-pop">
                <div class="cps-rand-pop-title"><b>🎲 随机抽服饰</b><span class="cps-meta">数量 1~12 · 自动记住</span></div>
                <div class="cps-rand-count-row">
                    <div class="cps-rand-caps" role="group" aria-label="快捷数量">
                        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="cps-rand-cap ${n === count ? 'is-active' : ''}" data-rof-count="${n}">${n}</button>`).join('')}
                    </div>
                    <div class="cps-rand-stepper">
                        <button type="button" class="cps-rand-step" data-rof-step="-1" aria-label="减少数量">−</button>
                        <input type="number" id="cps-rof-count" class="cps-input cps-rand-num" min="1" max="12" step="1" value="${count}" aria-label="抽取数量">
                        <button type="button" class="cps-rand-step" data-rof-step="1" aria-label="增加数量">+</button>
                    </div>
                </div>
                <div class="cps-rand-pools" role="radiogroup" aria-label="抽取池">
                    ${pools.map((item) => `<button type="button" class="cps-rand-pool ${item.id === pool ? 'is-active' : ''}" data-rof-pool="${item.id}" role="radio" aria-checked="${item.id === pool ? 'true' : 'false'}">
                        <b>${item.label}</b><span>${item.hint}</span>
                    </button>`).join('')}
                </div>
                <div class="cps-rand-checks">
                    <label class="cps-check cps-check-compact" title="仅对衣柜 / 单品 / 搭配池生效；标签库池仍以普通 Tag 写入"><input type="checkbox" id="cps-rof-use-at" ${useAt ? 'checked' : ''} ${isClosetPool(pool) ? '' : 'disabled'}><span>衣柜以 @主别名 写入</span></label>
                    <label class="cps-check cps-check-compact" title="默认关闭：排除 NSFW / 情趣 分类的服装单品与服装搭配"><input type="checkbox" id="cps-rof-nsfw" ${includeNsfw ? 'checked' : ''}><span>含 NSFW / 情趣</span></label>
                </div>
                <div class="cps-rand-pop-foot">
                    <span class="cps-meta" id="cps-rof-hint">将抽取 ${count} 项 · ${pools.find((p) => p.id === pool)?.label || ''}</span>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-rof-go>抽取并写入服装槽</button>
                </div>
            </div>`, { wide: true });
        if (!pop) return;
        let currentCount = count;
        let currentPool = pool;
        let currentUseAt = useAt;
        let currentNsfw = includeNsfw;
        const sync = () => {
            pop.querySelectorAll('[data-rof-count]').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.rofCount) === currentCount));
            const input = pop.querySelector('#cps-rof-count');
            if (input) input.value = String(currentCount);
            pop.querySelectorAll('[data-rof-pool]').forEach((b) => {
                const on = b.dataset.rofPool === currentPool;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-checked', on ? 'true' : 'false');
            });
            const atCheck = pop.querySelector('#cps-rof-use-at');
            if (atCheck) {
                atCheck.disabled = !isClosetPool(currentPool);
                currentUseAt = atCheck.checked;
            }
            const nsfwCheck = pop.querySelector('#cps-rof-nsfw');
            if (nsfwCheck) currentNsfw = nsfwCheck.checked;
            const hint = pop.querySelector('#cps-rof-hint');
            if (hint) hint.textContent = `将抽取 ${currentCount} 项 · ${pools.find((p) => p.id === currentPool)?.label || ''}${isClosetPool(currentPool) && currentUseAt ? ' (@主别名)' : ''}${currentNsfw ? ' · 含 NSFW / 情趣' : ''}`;
            this.saveUi({ outfitRandomCount: currentCount, outfitRandomPool: currentPool, outfitRandomUseAt: currentUseAt, outfitRandomIncludeNsfw: currentNsfw });
        };
        const clampCount = (value) => Math.max(1, Math.min(12, Math.round(Number(value) || 1)));
        pop.addEventListener('click', (e) => {
            const cap = e.target.closest?.('[data-rof-count]');
            if (cap) {
                currentCount = clampCount(cap.dataset.rofCount);
                sync();
                return;
            }
            const step = e.target.closest?.('[data-rof-step]');
            if (step) {
                currentCount = clampCount(currentCount + Number(step.dataset.rofStep));
                sync();
                return;
            }
            const poolBtn = e.target.closest?.('[data-rof-pool]');
            if (poolBtn) {
                currentPool = poolBtn.dataset.rofPool;
                sync();
                return;
            }
            if (e.target.closest?.('[data-rof-go]')) {
                const value = clampCount(pop.querySelector('#cps-rof-count')?.value ?? currentCount);
                currentCount = value;
                const atCheck = pop.querySelector('#cps-rof-use-at');
                if (atCheck) currentUseAt = atCheck.checked;
                const nsfwCheck = pop.querySelector('#cps-rof-nsfw');
                if (nsfwCheck) currentNsfw = nsfwCheck.checked;
                this.saveUi({ outfitRandomCount: currentCount, outfitRandomPool: currentPool, outfitRandomUseAt: currentUseAt, outfitRandomIncludeNsfw: currentNsfw });
                this.closeDirectorPopover();
                this.directorRandomOutfitUnifiedFlow({ pool: currentPool, count: currentCount, useAt: currentUseAt, includeNsfw: currentNsfw });
            }
        });
        pop.addEventListener('change', (e) => {
            if (e.target?.id === 'cps-rof-count') {
                currentCount = clampCount(e.target.value);
                sync();
            } else if (e.target?.id === 'cps-rof-use-at') {
                currentUseAt = e.target.checked;
                sync();
            } else if (e.target?.id === 'cps-rof-nsfw') {
                currentNsfw = e.target.checked;
                sync();
            }
        });
    },

    openRandomScenePopover(anchorEl) {
        const ui = this.uiState();
        const validModes = ['library', 'pose', 'scene', 'tags'];
        const initialMode = validModes.includes(ui.sceneRandomMode) ? ui.sceneRandomMode : 'library';
        const count = Math.max(1, Math.min(10, Number(ui.sceneRandomCount) || 4));
        const magic = Boolean(ui.sceneRandomMagic);
        const nsfw = Boolean(ui.sceneRandomNsfw);
        const initialPoseCount = Math.max(0, Math.min(3, Number(ui.sceneRandomPoseCount ?? 1)));
        const initialSceneCount = Math.max(0, Math.min(2, Number(ui.sceneRandomSceneCount ?? 1)));
        const initialIncludeNsfw = ui.sceneRandomIncludeNsfw === true;
        const initialMatchActor = ui.sceneRandomMatchActor !== false;
        const cats = Array.isArray(ui.sceneRandomCats) && ui.sceneRandomCats.length ? new Set(ui.sceneRandomCats) : new Set(SCENE_RANDOM_GROUPS.map((g) => g.id));
        const modeDefs = [
            ['library', '预设库（动作 + 场景）', '优先从表情动作与场景预设库抽取'],
            ['pose', '仅动作预设', '只从表情动作预设库抽取'],
            ['scene', '仅场景预设', '只从场景预设库抽取'],
            ['tags', '标签库散词', '从标签库场景分类随机抽词'],
        ];
        const pop = this.openDirectorPopover('rand-scene', anchorEl, `
            <div class="cps-rand-pop">
                <div class="cps-rand-pop-title"><b>🎲 随机动作与场景</b><span class="cps-meta">预设库 / 标签库 · 自动记住</span></div>
                <div class="cps-rand-pools" role="radiogroup" aria-label="随机池模式">
                    ${modeDefs.map(([id, label, hint]) => `<button type="button" class="cps-rand-pool ${id === initialMode ? 'is-active' : ''}" data-rs-mode="${id}" role="radio" aria-checked="${id === initialMode ? 'true' : 'false'}"><b>${label}</b><span>${hint}</span></button>`).join('')}
                </div>
                <div class="cps-rs-library" id="cps-rs-library" ${initialMode === 'tags' ? 'hidden' : ''}>
                    <div class="cps-rand-count-row cps-rs-lib-counts">
                        <div class="cps-rand-caps" role="group" aria-label="动作数量 0~3">
                            <span class="cps-meta">动作</span>
                            ${[0, 1, 2, 3].map((n) => `<button type="button" class="cps-rand-cap ${n === initialPoseCount ? 'is-active' : ''}" data-rs-pose-count="${n}">${n}</button>`).join('')}
                        </div>
                        <div class="cps-rand-caps" role="group" aria-label="场景数量 0~2">
                            <span class="cps-meta">场景</span>
                            ${[0, 1, 2].map((n) => `<button type="button" class="cps-rand-cap ${n === initialSceneCount ? 'is-active' : ''}" data-rs-scene-count="${n}">${n}</button>`).join('')}
                        </div>
                    </div>
                    <div class="cps-rand-checks">
                        <label class="cps-check cps-check-compact"><input type="checkbox" id="cps-rs-include-nsfw" ${initialIncludeNsfw ? 'checked' : ''}><span>含 NSFW 动作</span></label>
                        <label class="cps-check cps-check-compact" title="当前角色槽为多人时优先匹配 multi 动作，否则优先 solo"><input type="checkbox" id="cps-rs-match-actor" ${initialMatchActor ? 'checked' : ''}><span>按人数匹配 solo / multi</span></label>
                    </div>
                </div>
                <div class="cps-rs-tags" id="cps-rs-tags" ${initialMode !== 'tags' ? 'hidden' : ''}>
                    <div class="cps-rand-count-row">
                        <div class="cps-rand-caps" role="group" aria-label="快捷数量">
                            ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="cps-rand-cap ${n === count ? 'is-active' : ''}" data-rs-count="${n}">${n}</button>`).join('')}
                        </div>
                        <div class="cps-rand-stepper">
                            <button type="button" class="cps-rand-step" data-rs-step="-1" aria-label="减少数量">−</button>
                            <input type="number" id="cps-rs-count" class="cps-input cps-rand-num" min="1" max="10" step="1" value="${count}" aria-label="抽取数量">
                            <button type="button" class="cps-rand-step" data-rs-step="1" aria-label="增加数量">+</button>
                        </div>
                    </div>
                    <div class="cps-rand-checks">
                        <label class="cps-check cps-check-compact"><input type="checkbox" id="cps-rs-magic" ${magic ? 'checked' : ''}><span>含魔法系</span></label>
                        <label class="cps-check cps-check-compact"><input type="checkbox" id="cps-rs-nsfw" ${nsfw ? 'checked' : ''}><span>含 NSFW</span></label>
                    </div>
                    <div class="cps-rand-cats" role="group" aria-label="基础场景分类">
                        ${SCENE_RANDOM_GROUPS.map((g) => `<button type="button" class="cps-rand-cat ${cats.has(g.id) ? 'is-active' : ''}" data-rs-cat="${g.id}" aria-pressed="${cats.has(g.id) ? 'true' : 'false'}">${g.label}</button>`).join('')}
                    </div>
                </div>
                <div class="cps-rand-pop-foot">
                    <span class="cps-meta" id="cps-rs-hint"></span>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-rs-go>抽取并写入剧情槽</button>
                </div>
            </div>`, { wide: true });
        if (!pop) return;
        let currentMode = initialMode;
        let currentCount = count;
        let currentPoseCount = initialPoseCount;
        let currentSceneCount = initialSceneCount;
        let currentIncludeNsfw = initialIncludeNsfw;
        let currentMatchActor = initialMatchActor;
        let currentCats = new Set(cats);
        const sync = () => {
            pop.querySelectorAll('[data-rs-mode]').forEach((b) => {
                const on = b.dataset.rsMode === currentMode;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-checked', on ? 'true' : 'false');
            });
            const libBox = pop.querySelector('#cps-rs-library');
            const tagsBox = pop.querySelector('#cps-rs-tags');
            if (libBox) libBox.hidden = currentMode === 'tags';
            if (tagsBox) tagsBox.hidden = currentMode !== 'tags';
            pop.querySelectorAll('[data-rs-pose-count]').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.rsPoseCount) === currentPoseCount));
            pop.querySelectorAll('[data-rs-scene-count]').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.rsSceneCount) === currentSceneCount));
            pop.querySelectorAll('[data-rs-count]').forEach((b) => b.classList.toggle('is-active', Number(b.dataset.rsCount) === currentCount));
            const input = pop.querySelector('#cps-rs-count');
            if (input) input.value = String(currentCount);
            pop.querySelectorAll('[data-rs-cat]').forEach((b) => {
                const on = currentCats.has(b.dataset.rsCat);
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            const magicEl = pop.querySelector('#cps-rs-magic');
            const nsfwEl = pop.querySelector('#cps-rs-nsfw');
            const includeNsfwEl = pop.querySelector('#cps-rs-include-nsfw');
            const matchActorEl = pop.querySelector('#cps-rs-match-actor');
            if (includeNsfwEl) currentIncludeNsfw = includeNsfwEl.checked;
            if (matchActorEl) currentMatchActor = matchActorEl.checked;
            const hint = pop.querySelector('#cps-rs-hint');
            if (hint) {
                if (currentMode === 'tags') {
                    hint.textContent = `将抽取 ${currentCount} 项 · ${currentCats.size} 类${magicEl?.checked ? ' · 含魔法系' : ''}${nsfwEl?.checked ? ' · 含 NSFW' : ''}`;
                } else {
                    const modeLabel = modeDefs.find((m) => m[0] === currentMode)?.[1] || '';
                    const useAt = typeof this.useWardrobeAtWrite === 'function' ? this.useWardrobeAtWrite() : true;
                    hint.textContent = `${modeLabel}：动作 ${currentPoseCount} + 场景 ${currentSceneCount}${currentIncludeNsfw ? ' · 含 NSFW' : ''}${currentMatchActor ? ' · 按人数匹配' : ''}${useAt ? ' · @主别名' : ''}`;
                }
            }
            this.saveUi({
                sceneRandomMode: currentMode,
                sceneRandomCount: currentCount,
                sceneRandomMagic: Boolean(magicEl?.checked),
                sceneRandomNsfw: Boolean(nsfwEl?.checked),
                sceneRandomCats: currentCats.size === SCENE_RANDOM_GROUPS.length ? [] : [...currentCats],
                sceneRandomPoseCount: currentPoseCount,
                sceneRandomSceneCount: currentSceneCount,
                sceneRandomIncludeNsfw: currentIncludeNsfw,
                sceneRandomMatchActor: currentMatchActor,
            });
        };
        const clampCount = (value) => Math.max(1, Math.min(10, Math.round(Number(value) || 1)));
        pop.addEventListener('click', (e) => {
            const modeBtn = e.target.closest?.('[data-rs-mode]');
            if (modeBtn) {
                currentMode = validModes.includes(modeBtn.dataset.rsMode) ? modeBtn.dataset.rsMode : 'library';
                sync();
                return;
            }
            const poseCap = e.target.closest?.('[data-rs-pose-count]');
            if (poseCap) {
                currentPoseCount = Math.max(0, Math.min(3, Math.round(Number(poseCap.dataset.rsPoseCount) || 0)));
                sync();
                return;
            }
            const sceneCap = e.target.closest?.('[data-rs-scene-count]');
            if (sceneCap) {
                currentSceneCount = Math.max(0, Math.min(2, Math.round(Number(sceneCap.dataset.rsSceneCount) || 0)));
                sync();
                return;
            }
            const cap = e.target.closest?.('[data-rs-count]');
            if (cap) {
                currentCount = clampCount(cap.dataset.rsCount);
                sync();
                return;
            }
            const step = e.target.closest?.('[data-rs-step]');
            if (step) {
                currentCount = clampCount(currentCount + Number(step.dataset.rsStep));
                sync();
                return;
            }
            const catBtn = e.target.closest?.('[data-rs-cat]');
            if (catBtn) {
                const id = catBtn.dataset.rsCat;
                if (currentCats.has(id)) currentCats.delete(id);
                else currentCats.add(id);
                if (!currentCats.size) currentCats = new Set(SCENE_RANDOM_GROUPS.map((g) => g.id));
                sync();
                return;
            }
            if (e.target.closest?.('[data-rs-go]')) {
                currentCount = clampCount(pop.querySelector('#cps-rs-count')?.value ?? currentCount);
                sync();
                this.closeDirectorPopover();
                if (currentMode === 'tags') {
                    this.directorRandomSceneFromPoolFlow();
                } else {
                    this.directorRandomPoseAndSceneFromLibraryFlow({
                        mode: currentMode,
                        poseCount: currentPoseCount,
                        sceneCount: currentSceneCount,
                        includeNsfw: currentIncludeNsfw,
                        matchActor: currentMatchActor,
                    });
                }
            }
        });
        pop.addEventListener('change', (e) => {
            if (e.target?.id === 'cps-rs-count') {
                currentCount = clampCount(e.target.value);
                sync();
            } else if (e.target?.id === 'cps-rs-magic' || e.target?.id === 'cps-rs-nsfw' || e.target?.id === 'cps-rs-include-nsfw' || e.target?.id === 'cps-rs-match-actor') {
                sync();
            }
        });
        sync();
    },

    /* ---- Scene Presets / Outfit Combos / Full Combos (v1.6) ---- */

    async reloadComboPresets() {
        try {
            const [outfitCombos, posePresets, scenePresets, fullCombos] = await Promise.all([
                getOutfitCombos(),
                getPosePresets(),
                getScenePresets(),
                getFullCombos(),
            ]);
            this.outfitCombos = outfitCombos;
            this.posePresets = posePresets;
            this.scenePresets = scenePresets;
            this.fullCombos = fullCombos;
            this.invalidateAtIndex?.();
            this._wardrobeDirty = true;
        } catch (error) {
            console.warn('[CPS] reload combo presets failed', error);
        }
    },

    async directorSaveScenePresetFlow(type = 'scene') {
        const scene = String(this.directorSlots.scene || '').trim();
        if (!scene) {
            toast('剧情/动作/场景槽为空，先填写内容再存为场景预设。', 'info');
            return;
        }
        const typeLabels = { scene: '完整场景', action: '动作与表情', lighting: '光影镜头', combo: '场景搭配' };
        const name = await promptDialog({
            title: `存为场景预设（${typeLabels[type] || '完整场景'}）`,
            message: '保存当前剧情槽文本、槽间连接词与微调胶囊，方便一键切换不同场景/动作搭配。',
            placeholder: '例如：雨夜车站回眸',
            confirmText: '保存场景预设',
        });
        if (!name || !name.trim()) return;
        const saved = await saveScenePreset({
            name: name.trim(),
            type: ['scene', 'action', 'lighting', 'combo'].includes(type) ? type : 'scene',
            scene,
            prompt: scene,
            connectorScene: this.directorSlots.connectorScene || ', ',
            tweaks: [...(this.directorSlots.activeTweaks || [])],
        });
        await this.reloadComboPresets();
        toast(`已保存场景预设「${saved.name}」。`, 'success');
    },

    async directorPickScenePresetFlow(anchorEl) {
        const [poses, scenes, fullCombos] = await Promise.all([
            getPosePresets().catch(() => []),
            getScenePresets().catch(() => []),
            getFullCombos().catch(() => []),
        ]);
        this.posePresets = Array.isArray(poses) ? poses : [];
        this.scenePresets = Array.isArray(scenes) ? scenes : [];
        this.fullCombos = Array.isArray(fullCombos) ? fullCombos : [];
        this._wardrobeDirty = true;

        const buildAllEntries = () => [
            ...this.posePresets.map((p) => ({
                kind: 'pose',
                id: p.id,
                name: p.name || '未命名动作',
                badge: '表情动作',
                text: String(p.prompt || '').trim(),
                haystack: `${p.name || ''} ${(p.aliases || []).join(' ')} ${p.prompt || ''}`.toLowerCase(),
                raw: p,
            })),
            ...this.scenePresets.map((s) => ({
                kind: 'scene',
                id: s.id,
                name: s.name || '未命名场景',
                badge: '完整场景',
                text: String(s.prompt || s.scene || '').trim(),
                haystack: `${s.name || ''} ${(s.aliases || []).join(' ')} ${s.prompt || s.scene || ''}`.toLowerCase(),
                raw: s,
            })),
            ...this.fullCombos.map((f) => {
                const preview = String(f.prompt || [f.outfitSlot?.text, f.poseSlot?.text, f.sceneSlot?.text].filter(Boolean).join(', ')).trim();
                return {
                    kind: 'full_combo',
                    id: f.id,
                    name: f.name || '未命名搭配',
                    badge: '完整搭配',
                    text: preview,
                    haystack: `${f.name || ''} ${(f.aliases || []).join(' ')} ${preview}`.toLowerCase(),
                    raw: f,
                };
            }),
        ];

        let activeFilter = 'all';
        let searchQuery = '';

        const renderListHtml = () => {
            const all = buildAllEntries();
            const q = searchQuery.trim().toLowerCase();
            const filtered = all.filter((item) => {
                if (activeFilter !== 'all' && item.kind !== activeFilter) return false;
                if (q && !item.haystack.includes(q)) return false;
                return true;
            });
            if (!filtered.length) {
                return '<div class="cps-dir-pick-empty">没有匹配的表情动作 / 完整场景 / 完整搭配预设。</div>';
            }
            return filtered.map((item) => `
                <div class="cps-dir-pick-row" data-scene-pick-kind="${htmlValue(item.kind)}" data-scene-preset-id="${htmlValue(item.id)}">
                    <div class="cps-dir-pick-meta">
                        <b>${htmlValue(item.name)} <em class="cps-dir-type-badge is-${htmlValue(item.kind)}">${htmlValue(item.badge)}</em></b>
                        <span>${htmlValue(truncateText(item.text, 56))}</span>
                    </div>
                    <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-scene-preset-del="${htmlValue(item.id)}" data-scene-del-kind="${htmlValue(item.kind)}" title="删除预设">×</button>
                </div>`).join('');
        };

        const pop = this.openDirectorPopover('scene-preset', anchorEl, `
            <div class="cps-dir-picker-head"><b>🎬 场景 / 动作 / 完整搭配预设</b><button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-scene-preset-manage>管理全部</button></div>
            <div class="cps-dir-picker-filters" role="tablist" aria-label="筛选预设类型">
                <button type="button" class="cps-filter-chip is-active" data-sp-filter="all">全部 (${this.posePresets.length + this.scenePresets.length + this.fullCombos.length})</button>
                <button type="button" class="cps-filter-chip" data-sp-filter="pose">表情动作 (${this.posePresets.length})</button>
                <button type="button" class="cps-filter-chip" data-sp-filter="scene">完整场景 (${this.scenePresets.length})</button>
                <button type="button" class="cps-filter-chip" data-sp-filter="full_combo">完整搭配 (${this.fullCombos.length})</button>
                <button type="button" class="cps-filter-chip" data-sp-filter="playlib">⚡ 状态栏玩法库</button>
            </div>
            <div class="cps-dir-picker-search"><input id="cps-dir-scene-search" type="search" class="cps-input cps-input-sm" placeholder="搜索名称 / 别名 / 提示词…" autocomplete="off"></div>
            <div class="cps-dir-picker-list" id="cps-dir-scene-pick-list">${renderListHtml()}</div>
            <div class="cps-dir-playlib-wrap" id="cps-dir-playlib-wrap" hidden></div>`, { wide: true });
        if (!pop) return;

        const refreshListOnly = () => {
            const listEl = pop.querySelector('#cps-dir-scene-pick-list');
            const wrapEl = pop.querySelector('#cps-dir-playlib-wrap');
            const searchEl = pop.querySelector('.cps-dir-picker-search');
            const isPlay = activeFilter === 'playlib';
            if (listEl) {
                listEl.hidden = isPlay;
                if (!isPlay) listEl.innerHTML = renderListHtml();
            }
            if (searchEl) searchEl.hidden = isPlay;
            if (wrapEl) {
                wrapEl.hidden = !isPlay;
                if (isPlay) {
                    if (!wrapEl.dataset.cpsPlayBound) {
                        wrapEl.dataset.cpsPlayBound = '1';
                        wrapEl.innerHTML = '<div class="cps-playlib-empty-s"><i class="fa-solid fa-spinner fa-spin"></i>正在读取状态栏玩法库…</div>';
                        this.bindPlayLibraryPanel?.(wrapEl, {
                            onFill: (prompt, play, entry) => {
                                this.closeDirectorPopover();
                                this.applyPlayPromptToScene?.(prompt);
                            },
                        }).catch((err) => {
                            wrapEl.innerHTML = `<div class="cps-playlib-empty-s">读取状态栏玩法库失败：${htmlValue(String(err?.message || err))}</div>`;
                        });
                    }
                }
            }
        };
        const searchInput = pop.querySelector('#cps-dir-scene-search');
        if (searchInput) {
            let searchTimer = 0;
            searchInput.addEventListener('input', () => {
                searchQuery = searchInput.value || '';
                clearTimeout(searchTimer);
                searchTimer = setTimeout(refreshListOnly, 160);
            });
        }
        pop.addEventListener('click', async (e) => {
            const filterBtn = e.target.closest?.('[data-sp-filter]');
            if (filterBtn) {
                activeFilter = filterBtn.dataset.spFilter || 'all';
                pop.querySelectorAll('[data-sp-filter]').forEach((b) => b.classList.toggle('is-active', b === filterBtn));
                refreshListOnly();
                return;
            }
            if (e.target.closest?.('[data-scene-preset-manage]')) {
                this.closeDirectorPopover();
                this.openWardrobeSceneManager?.();
                return;
            }
            const delBtn = e.target.closest?.('[data-scene-preset-del]');
            if (delBtn) {
                e.stopPropagation();
                const delId = delBtn.dataset.scenePresetDel;
                const delKind = delBtn.dataset.sceneDelKind || 'scene';
                if (delKind === 'pose') {
                    await deletePosePreset(delId).catch(() => {});
                    this.posePresets = this.posePresets.filter((p) => p.id !== delId);
                } else if (delKind === 'full_combo') {
                    await deleteFullCombo(delId).catch(() => {});
                    this.fullCombos = this.fullCombos.filter((f) => f.id !== delId);
                } else {
                    await deleteScenePreset(delId).catch(() => {});
                    this.scenePresets = this.scenePresets.filter((s) => s.id !== delId);
                }
                await this.reloadComboPresets();
                refreshListOnly();
                toast('已删除预设。', 'info');
                return;
            }
            const row = e.target.closest?.('[data-scene-preset-id]');
            if (!row) return;
            const pickId = row.dataset.scenePresetId;
            const pickKind = row.dataset.scenePickKind || 'scene';
            this.closeDirectorPopover();
            if (pickKind === 'full_combo') {
                const combo = this.fullCombos.find((f) => f.id === pickId);
                if (!combo) return;
                if (typeof this.applyFullCombo === 'function') {
                    this.applyFullCombo(combo, { mode: 'replace' });
                } else {
                    toast('当前环境不支持套用完整搭配。', 'warning');
                }
                return;
            }
            if (this.directorSlots.sceneLocked) {
                toast('剧情槽已锁定，请先解锁再写入预设。', 'warning');
                return;
            }
            const preset = pickKind === 'pose'
                ? this.posePresets.find((p) => p.id === pickId)
                : this.scenePresets.find((s) => s.id === pickId);
            if (!preset) return;
            this.pushDirectorUndoSnapshot();
            const rawText = String(preset.prompt || preset.scene || '').trim();
            const text = typeof this.presetAtToken === 'function' ? this.presetAtToken(preset, rawText) : rawText;
            if (pickKind === 'pose') {
                this.directorSlots.scene = joinPromptFragments([this.directorSlots.scene, text]);
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                this.syncAutoClassifyFromPrompt?.();
                this.renderAtHitBar?.();
                toast(`已写入表情动作：${text}`, 'success');
            } else {
                this.directorSlots.scene = text;
                this.directorSlots.connectorScene = preset.connectorScene || ', ';
                this.directorSlots.activeTweaks = [...(preset.tweaks || [])];
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                this.syncAutoClassifyFromPrompt?.();
                this.renderAtHitBar?.();
                toast(`已切换场景预设：${text}`, 'success');
            }
        });
    },

    directorMenuSaveOutfit(anchorEl) {
        const pop = this.openDirectorPopover('save-outfit', anchorEl, `
            <button type="button" class="cps-dir-menu-item" data-so-act="outfit">
                <i class="fa-solid fa-shirt"></i>
                <div><b>存为单品衣柜</b><span>清洗 wearing / 句号并执行衣柜防重后入库</span></div>
            </button>
            <button type="button" class="cps-dir-menu-item" data-so-act="combo">
                <i class="fa-solid fa-suitcase-rolling"></i>
                <div><b>存为服装搭配</b><span>保存到「服装搭配预设」，可在换装浮层一键选入</span></div>
            </button>`);
        if (!pop) return;
        pop.addEventListener('click', (e) => {
            const act = e.target.closest?.('[data-so-act]')?.dataset.soAct;
            if (!act) return;
            this.closeDirectorPopover();
            if (act === 'outfit') this.directorSaveOutfitFlow().catch((err) => this.reportError(err, '存为衣柜失败'));
            else if (act === 'combo') this.directorSaveOutfitComboFlow().catch((err) => this.reportError(err, '存为服装搭配失败'));
        });
    },

    directorMenuSaveScene(anchorEl) {
        const pop = this.openDirectorPopover('save-scene', anchorEl, `
            <button type="button" class="cps-dir-menu-item" data-ss-act="pose">
                <i class="fa-solid fa-person-running"></i>
                <div><b>存为表情动作预设</b><span>保存当前剧情槽到「表情动作预设」库</span></div>
            </button>
            <button type="button" class="cps-dir-menu-item" data-ss-act="scene">
                <i class="fa-solid fa-clapperboard"></i>
                <div><b>存为场景预设</b><span>保存当前剧情槽、连接词与微调胶囊到「场景预设」库</span></div>
            </button>
            <button type="button" class="cps-dir-menu-item" data-ss-act="full">
                <i class="fa-solid fa-layer-group"></i>
                <div><b>存为完整搭配（不含角色）</b><span>仅保存服装槽 + 剧情槽 + 连接词，套用时不改动角色槽</span></div>
            </button>`);
        if (!pop) return;
        pop.addEventListener('click', (e) => {
            const act = e.target.closest?.('[data-ss-act]')?.dataset.ssAct;
            if (!act) return;
            this.closeDirectorPopover();
            if (act === 'pose') this.directorSavePosePresetFlow().catch((err) => this.reportError(err, '存为表情动作预设失败'));
            else if (act === 'scene') this.directorSaveScenePresetFlow('scene').catch((err) => this.reportError(err, '存为场景预设失败'));
            else if (act === 'full') this.directorSaveFullComboFlow().catch((err) => this.reportError(err, '存为完整搭配失败'));
        });
    },

    async directorSavePosePresetFlow() {
        const prompt = String(this.directorSlots.scene || '').trim();
        if (!prompt) {
            toast('剧情/动作/场景槽为空，先填写内容再存为表情动作预设。', 'info');
            return;
        }
        const name = await promptDialog({
            title: '存为表情动作预设',
            message: '保存当前剧情槽为可复用的表情动作预设，自动支持 @名称 调用。',
            placeholder: '例如：害羞回眸 / 托腮浅笑',
            confirmText: '保存动作预设',
        });
        if (!name || !name.trim()) return;
        const saved = await savePosePreset({
            name: name.trim(),
            category: 'daily',
            style: this.directorStyle(),
            prompt,
        });
        await this.reloadComboPresets();
        toast(`已保存表情动作预设「${saved.name}」。`, 'success');
    },

    directorMenuScratchMove(anchorEl) {
        const pop = this.openDirectorPopover('scratch-move', anchorEl, `
            <button type="button" class="cps-dir-menu-item" data-sm-act="scene"><i class="fa-solid fa-clapperboard"></i><div><b>全部移入剧情槽</b><span>忽略分类，全部暂存 Tag 写入剧情 / 动作 / 场景槽</span></div></button>
            <button type="button" class="cps-dir-menu-item" data-sm-act="outfit"><i class="fa-solid fa-shirt"></i><div><b>全部移入服装槽</b><span>忽略分类，全部暂存 Tag 写入服装槽</span></div></button>
            <button type="button" class="cps-dir-menu-item" data-sm-act="merge"><i class="fa-solid fa-wand-sparkles"></i><div><b>移入剧情槽并直接 AI 融句为 MOSS</b><span>合并暂存与现有剧情槽，调用 AI 融成流畅画面句</span></div></button>`);
        if (!pop) return;
        pop.addEventListener('click', (e) => {
            const act = e.target.closest?.('[data-sm-act]')?.dataset.smAct;
            if (!act) return;
            this.closeDirectorPopover();
            if (act === 'scene') this.moveScratchToSlots({ target: 'scene' });
            else if (act === 'outfit') this.moveScratchToSlots({ target: 'outfit' });
            else if (act === 'merge') this.directorMoveScratchAndMergeScene().catch((err) => this.reportError(err, '暂存移入并融句失败'));
        });
    },

    async directorSaveOutfitComboFlow() {
        const rawOutfit = String(this.directorSlots.outfit || '').trim();
        if (!rawOutfit) {
            toast('服装槽是空的，先填写服装描述再存为服装搭配。', 'info');
            return;
        }
        const cleaned = normalizeMossOutfitText(stripOutfitWearingText(rawOutfit));
        const name = await promptDialog({
            title: '存为服装搭配预设',
            message: '保存当前服装槽为可复用的服装搭配（支持在换装浮层与服装预设管理中一键选入）。',
            placeholder: '例如：红毯酒会礼服',
            confirmText: '保存服装搭配',
        });
        if (!name || !name.trim()) return;
        const charId = (this.pendingClassifyCharacterIds || [])[0] || '';
        const char = charId ? this.activeCharacter?.(charId) : null;
        const saved = await saveOutfitCombo({
            name: name.trim(),
            style: this.directorStyle(),
            prompt: cleaned,
            items: [{ kind: 'text', text: cleaned }],
            sourceCharacterId: char?.id || '',
            sourceCharacterName: char?.name || '',
        });
        await this.reloadComboPresets();
        this.renderSidebar?.();
        toast(`已保存服装搭配「${saved.name}」。`, 'success');
    },

    async directorSaveFullComboFlow() {
        const s = this.directorSlots;
        if (!String(s.outfit || '').trim() && !String(s.scene || '').trim()) {
            toast('服装槽与剧情槽都是空的，先填写内容再存为完整搭配。', 'info');
            return;
        }
        const name = await promptDialog({
            title: '存为完整搭配预设（不含角色）',
            message: '仅保存当前服装槽、剧情/动作/场景槽与槽间连接词，方便套用到任意角色而不改动角色槽。',
            placeholder: '例如：雨夜车站回眸',
            confirmText: '保存完整搭配',
        });
        if (!name || !name.trim()) return;
        const profile = this.currentProfile?.();
        const saved = await saveFullCombo({
            name: name.trim(),
            style: this.directorStyle(),
            outfitSlot: {
                outfitIds: [],
                outfitComboIds: [],
                names: [...(s.outfitNames || [])],
                text: String(s.outfit || ''),
            },
            poseSlot: {
                posePresetIds: [],
                names: [],
                text: '',
            },
            sceneSlot: {
                text: String(s.scene || ''),
                tweaks: [...(s.activeTweaks || [])],
            },
            connectors: {
                outfit: s.connectorOutfit || ', wearing ',
                scene: s.connectorScene || ', ',
            },
            profileId: profile?.id || '',
        });
        await this.reloadComboPresets();
        this.renderSidebar?.();
        this.renderWardrobe?.();
        toast(`已保存完整搭配「${saved.name}」（纯通用搭配，不含角色外貌）。`, 'success');
    },

    clearOutfitSlotForFullCombo() {
        const s = this.directorSlots;
        if (!s) return;
        if (Array.isArray(s.actors) && s.actors.length >= 2) {
            const idx = Math.max(0, Math.min(s.actors.length - 1, Number(s.activeActorIndex) || 0));
            if (s.actors[idx]) s.actors[idx].outfit = '';
        }
        s.outfit = '';
        s.outfitNames = [];
    },

    applyFullComboTokenToSlots(combo, fcToken, mode = 'replace') {
        const s = this.directorSlots;
        if (!s || !fcToken) return;
        const isAppend = mode === 'append';
        const ss = combo?.sceneSlot || {};
        if (!s.sceneLocked) {
            if (isAppend) {
                const cur = String(s.scene || '').trim();
                s.scene = cur ? joinPromptFragments([cur, fcToken]) : fcToken;
            } else {
                s.scene = fcToken;
            }
            const mergedTweaks = [...(s.activeTweaks || []), ...(Array.isArray(ss.tweaks) ? ss.tweaks : [])];
            s.activeTweaks = Array.from(new Set(mergedTweaks.filter(Boolean)));
        }
        if (!isAppend && !s.outfitLocked && !s.sceneLocked) {
            this.clearOutfitSlotForFullCombo();
        }
    },

    async applyFullCombo(combo, { mode = 'replace' } = {}) {
        if (!combo) return;
        const isAppend = mode === 'append';
        this.pushDirectorUndoSnapshot();
        const style = normalizeDirectorStyle(combo.style || 'moss', 'moss');
        this.saveUi({ directorStyle: style, storyPromptStyle: style, ...(style === 'moss' ? { editorMode: 'blocks' } : {}) });
        const s = this.directorSlots;
        const os = combo.outfitSlot || {};
        const ps = combo.poseSlot || {};
        const ss = combo.sceneSlot || {};
        // Strictly character-free: NEVER modify s.character, s.characterLocked, s.characterNames, s.actors, or pendingClassifyCharacterIds.
        const useAt = typeof this.useWardrobeAtWrite === 'function' ? this.useWardrobeAtWrite() : false;
        const resolveRefText = (rawText, ids, list) => {
            const trimmed = String(rawText || '').trim();
            if (!useAt || !trimmed || trimmed.includes('@')) return trimmed;
            if (Array.isArray(ids) && ids.length && Array.isArray(list)) {
                const toks = ids.map((rid) => list.find((x) => x.id === rid)).filter(Boolean).map((rec) => this.presetAtToken(rec, '')).filter(Boolean);
                if (toks.length) return joinPromptFragments(toks);
            }
            return trimmed;
        };
        const fcToken = useAt && typeof this.presetAtToken === 'function' ? this.presetAtToken(combo, '') : '';
        const hasSplitIds = Boolean(
            (Array.isArray(os.outfitIds) && os.outfitIds.length)
            || (Array.isArray(os.outfitComboIds) && os.outfitComboIds.length)
            || os.outfitComboId
            || (Array.isArray(ps.posePresetIds) && ps.posePresetIds.length)
            || (Array.isArray(ss.scenePresetIds) && ss.scenePresetIds.length),
        );
        const useAtShortcut = Boolean(useAt && fcToken && fcToken.startsWith('@') && !hasSplitIds);
        if (useAtShortcut) {
            // Write the concise @full-combo alias into the scene slot; the outfit
            // slot must not keep conflicting raw text in replace mode.
            this.applyFullComboTokenToSlots(combo, fcToken, mode);
        } else {
            if (!s.outfitLocked) {
                const rawOutfit = String(os.text || '').trim();
                let nextOutfit = resolveRefText(rawOutfit, os.outfitIds, this.outfits);
                if (nextOutfit === rawOutfit && (os.outfitComboIds?.length || os.outfitComboId)) {
                    const cIds = os.outfitComboIds?.length ? os.outfitComboIds : [os.outfitComboId];
                    nextOutfit = resolveRefText(rawOutfit, cIds, this.outfitCombos);
                }
                const osNames = Array.isArray(os.names) ? os.names.filter(Boolean) : [];
                if (isAppend) {
                    if (nextOutfit) {
                        this.writeOutfitTextToDirectorSlot(nextOutfit, osNames, 'append');
                    } else if (osNames.length) {
                        const mergedNames = [...(s.outfitNames || []), ...osNames];
                        s.outfitNames = Array.from(new Set(mergedNames.filter(Boolean)));
                    }
                    if (!s.connectorOutfit) s.connectorOutfit = combo.connectors?.outfit || ', wearing ';
                } else {
                    if (nextOutfit) {
                        this.writeOutfitTextToDirectorSlot(nextOutfit, osNames, 'replace');
                    } else {
                        this.clearOutfitSlotForFullCombo();
                    }
                    s.connectorOutfit = combo.connectors?.outfit || ', wearing ';
                }
            }
            if (!s.sceneLocked) {
                const posePart = resolveRefText(ps.text, ps.posePresetIds, this.posePresets);
                const scenePart = resolveRefText(ss.text, ss.scenePresetIds, this.scenePresets);
                const combinedScene = [posePart, scenePart].filter(Boolean).join(', ');
                if (isAppend) {
                    if (combinedScene) {
                        const cur = String(s.scene || '').trim();
                        s.scene = cur ? joinPromptFragments([cur, combinedScene]) : combinedScene;
                    }
                    const mergedTweaks = [...(s.activeTweaks || []), ...(Array.isArray(ss.tweaks) ? ss.tweaks : [])];
                    s.activeTweaks = Array.from(new Set(mergedTweaks.filter(Boolean)));
                    if (!s.connectorScene) s.connectorScene = combo.connectors?.scene || ', ';
                } else {
                    s.scene = combinedScene;
                    s.activeTweaks = Array.isArray(ss.tweaks) ? [...ss.tweaks] : [];
                    s.connectorScene = combo.connectors?.scene || ', ';
                }
            }
        }
        this._directorSyncing = true;
        try {
            this.setEditorText('', { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        this.syncAutoClassifyFromPrompt?.();
        this.renderDirectorHeaderControls?.();
        this.applyEditorMode?.();
        this.renderAtHitBar?.();
        this.renderQuickWorkbench?.();
        this.updateEditorMeta?.();
        if (this.isMobileViewport() && this.mobileSidebarOpen) {
            this.mobileSidebarOpen = false;
            this.applyShellState?.();
        }
        toast(`${isAppend ? '已追加' : '已套用'}完整搭配「${combo.name}」（服装 + 动作/场景，已保留当前角色槽）。`, 'success');
    },

    openAtMenu(anchorEl) {
        const enabled = this.uiState().atReplaceEnabled !== false;
        const raw = this.editorText || '';
        const expanded = this.resolveEditorPromptWithAt(raw);
        const hits = Array.isArray(expanded?.hits) ? expanded.hits : [];
        const hitsHtml = hits.length
            ? `<div class="cps-dir-menu-sep"></div>
               <div class="cps-at-menu-hits-title">当前命中的 @ 关键词（${hits.length}）</div>
               ${hits.map((h) => `<button type="button" class="cps-dir-menu-item" data-at-menu-hit="${htmlValue(h.alias)}">
                   <i class="fa-solid fa-at"></i>
                   <div><b>@${htmlValue(h.alias)}</b><span>${htmlValue(truncateText(h.value || '', 48))}</span></div>
               </button>`).join('')}`
            : '';
        const pop = this.openDirectorPopover('at', anchorEl, `
            <button type="button" class="cps-dir-menu-item" data-at-menu-act="toggle">
                <i class="fa-solid fa-at"></i>
                <div><b>@ 自动替换：${enabled ? '已开启' : '已暂停'}</b><span>点击切换出图/预览时是否静默展开 @名字 与 @快捷词</span></div>
            </button>
            <button type="button" class="cps-dir-menu-item" data-at-menu-act="keywords">
                <i class="fa-solid fa-tags"></i>
                <div><b>打开 @词库管理</b><span>管理自定义 @快捷词与角色/服装别名</span></div>
            </button>
            ${hitsHtml}`);
        if (!pop) return;
        pop.addEventListener('click', (e) => {
            const hitBtn = e.target.closest?.('[data-at-menu-hit]');
            if (hitBtn) {
                const alias = hitBtn.dataset.atMenuHit;
                this.closeDirectorPopover();
                if (alias) this.openAtHitPopover(alias, anchorEl);
                return;
            }
            const act = e.target.closest?.('[data-at-menu-act]')?.dataset.atMenuAct;
            if (!act) return;
            this.closeDirectorPopover();
            if (act === 'toggle') {
                this.saveUi({ atReplaceEnabled: this.uiState().atReplaceEnabled === false });
                this.renderAtHitBar();
                toast(this.uiState().atReplaceEnabled !== false ? '已开启 @关键词后台自动展开。' : '已暂停 @关键词后台展开。', 'info');
            } else if (act === 'keywords') {
                this.openAtKeywordsModal(anchorEl);
            }
        });
    },

    /* ---- @Keyword Hit Bar, Edit Popover & Manager Modal ---- */

    invalidateAtIndex() {
        this._atIndexCache = null;
        this._atIndexCardKey = '';
    },

    getAtIndex() {
        const cardKey = this.currentStCardKey?.() || '';
        if (this._atIndexCache && this._atIndexCardKey === cardKey) {
            return this._atIndexCache;
        }
        const entries = collectAtEntries({
            characters: this.characters || [],
            outfits: this.outfits || [],
            outfitCombos: this.outfitCombos || [],
            posePresets: this.posePresets || [],
            scenePresets: this.scenePresets || [],
            fullCombos: this.fullCombos || [],
            customKeywords: [...getCustomKeywords(), ...(this.getPlayLibraryAtKeywords?.() || [])],
            currentCardKey: cardKey,
        });
        this._atIndexCache = buildAtIndex(entries);
        this._atIndexCardKey = cardKey;
        return this._atIndexCache;
    },

    getAtEntries() {
        return this.getAtIndex().entries;
    },

    resolveEditorPromptWithAt(rawText, extraOptions = {}) {
        const enabled = this.uiState().atReplaceEnabled !== false;
        const index = this.getAtIndex();
        const maxDepth = getEngineRules().atMaxDepth || 2;
        const tempOverrides = extraOptions?.tempOverrides
            ? { ...(this.atTempOverrides || {}), ...extraOptions.tempOverrides }
            : (this.atTempOverrides || {});
        return expandAtKeywords(rawText, index, {
            enabled,
            tempOverrides,
            maxDepth,
        });
    },

    getAtHitMatches() {
        const combinedAtSource = [
            this.editorText,
            this.directorSlots?.character,
            this.directorSlots?.outfit,
            this.directorSlots?.scene,
            ...((Array.isArray(this.directorSlots?.actors) ? this.directorSlots.actors : []).flatMap((a) => [a?.character, a?.outfit])),
        ].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
        const matches = findAtMatches(combinedAtSource, this.getAtEntries());
        const seen = new Set();
        const unique = [];
        for (const m of matches) {
            if (seen.has(m.entry.aliasLower)) continue;
            seen.add(m.entry.aliasLower);
            unique.push(m);
        }
        return unique;
    },

    renderAtHitBar() {
        const bar = this.root?.querySelector('#cps-at-hit-bar');
        const enabled = this.uiState().atReplaceEnabled !== false;
        const toggleBtn = this.root?.querySelector('#cps-at-replace-toggle');
        if (toggleBtn) {
            toggleBtn.classList.toggle('is-active', enabled);
            toggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        }
        const unique = this.getAtHitMatches();
        if (bar) {
            if (!unique.length) {
                bar.hidden = true;
                bar.innerHTML = '';
            } else {
                bar.hidden = false;
                bar.innerHTML = `
                    <span class="cps-meta">${enabled ? '后台自动展开' : '已暂停展开'}：</span>
                    ${unique.map((m) => {
                        if (m.entry.missingAppearance && this.atTempOverrides?.[m.entry.aliasLower] === undefined) {
                            return `<button type="button" class="cps-at-chip is-warning" data-action="at-hit-edit-char" data-char-id="${htmlValue(m.entry.id)}" title="该角色尚无英文外貌，点击编辑补充">
                                <span>⚠️ @${htmlValue(m.entry.alias)}</span>
                                <span class="cps-meta">→ 该角色尚无英文外貌，点击编辑补充</span>
                            </button>`;
                        }
                        const ov = this.atTempOverrides?.[m.entry.aliasLower] !== undefined;
                        return `<button type="button" class="cps-at-chip ${ov ? 'is-overridden' : ''}" data-action="at-hit-popover" data-at-alias="${htmlValue(m.entry.alias)}" title="点击查看或编辑替换内容">
                            <span>🔗 @${htmlValue(m.entry.alias)}</span>
                            <span class="cps-meta">→ ${htmlValue(m.entry.categoryLabel)}${ov ? ' (临时覆盖)' : ''}</span>
                        </button>`;
                    }).join('')}`;
            }
        }
        this.renderQuickAtBar?.();
    },

    renderQuickAtBar() {
        const bar = this.root?.querySelector('#cps-quick-at-bar');
        if (!bar) return;
        const matches = this.getAtHitMatches();
        const tweakLabels = (Array.isArray(this.directorSlots?.activeTweaks) ? this.directorSlots.activeTweaks : [])
            .map((id) => DIRECTOR_TWEAKS.find((item) => item.id === id)?.label)
            .filter(Boolean);
        if (!matches.length && !tweakLabels.length) {
            bar.hidden = true;
            bar.innerHTML = '';
            return;
        }
        const enabled = this.uiState().atReplaceEnabled !== false;
        const chips = matches.map((m) => {
            if (m.entry.missingAppearance && this.atTempOverrides?.[m.entry.aliasLower] === undefined) {
                return `<button type="button" class="cps-at-chip is-warning" data-action="at-hit-edit-char" data-char-id="${htmlValue(m.entry.id)}" title="该角色尚无英文外貌，点击编辑补充"><span>⚠️ @${htmlValue(m.entry.alias)}</span></button>`;
            }
            const ov = this.atTempOverrides?.[m.entry.aliasLower] !== undefined;
            return `<button type="button" class="cps-at-chip ${ov ? 'is-overridden' : ''}" data-action="at-hit-popover" data-at-alias="${htmlValue(m.entry.alias)}" title="点击查看或编辑替换内容"><span>🔗 @${htmlValue(m.entry.alias)}</span></button>`;
        }).join('');
        const tweakHtml = tweakLabels.length
            ? `<span class="cps-at-tweak-tag" title="已启用的导演微调胶囊">✨ ${htmlValue(tweakLabels.join(' · '))}</span>`
            : '';
        bar.hidden = false;
        bar.innerHTML = `${matches.length ? `<span class="cps-meta">${enabled ? '命中' : '已暂停'}：</span>${chips}` : ''}${tweakHtml}`;
    },

    openAtHitPopover(alias, anchorEl) {
        const entries = this.getAtEntries();
        const entry = entries.find((e) => e.aliasLower === String(alias || '').toLowerCase());
        if (!entry) return;
        const currentVal = this.atTempOverrides?.[entry.aliasLower] ?? entry.value ?? entry.replacement ?? '';
        const pop = this.openDirectorPopover(`at-${entry.aliasLower}`, anchorEl, `
            <div class="cps-dir-picker-head"><b>@${htmlValue(entry.alias)}</b><span class="cps-meta">${htmlValue(entry.categoryLabel)}</span></div>
            <textarea class="cps-input" id="cps-at-pop-val" rows="3">${htmlValue(currentVal)}</textarea>
            <div class="cps-btn-row cps-btn-row-wrap" style="margin-top:8px">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-at-act="temp">本次临时覆盖</button>
                <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-at-act="save">写回词库</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-at-act="expand">展开为完整词</button>
            </div>`, { wide: true });
        if (!pop) return;
        pop.addEventListener('click', async (e) => {
            const act = e.target.closest?.('[data-at-act]')?.dataset.atAct;
            if (!act) return;
            const val = String(pop.querySelector('#cps-at-pop-val')?.value || '').trim();
            if (act === 'save') {
                if (!val) {
                    toast('替换内容不能为空，无法写回词库。', 'warning');
                    return;
                }
                this.closeDirectorPopover();
                if (entry.kind === 'full_combo') {
                    toast('「完整搭配」由多槽复合组成，请前往「完整搭配」页编辑，或改用「本次临时覆盖」。', 'info');
                    return;
                }
                const updatedAt = new Date().toISOString();
                let saved = false;
                if (entry.kind === 'character') {
                    const found = (this.characters || []).find((c) => c.id === entry.id);
                    if (found) {
                        await saveCharacter(normalizeCharacter({ ...found, appearance: val, updatedAt }));
                        await this.reloadWardrobeData?.();
                        saved = true;
                    }
                } else if (entry.kind === 'outfit') {
                    const found = (this.outfits || []).find((o) => o.id === entry.id);
                    if (found) {
                        await saveOutfit(normalizeOutfit({ ...found, prompt: val, updatedAt }));
                        await this.reloadWardrobeData?.();
                        saved = true;
                    }
                } else if (entry.kind === 'outfit_combo') {
                    const found = (this.outfitCombos || []).find((oc) => oc.id === entry.id);
                    if (found) {
                        await saveOutfitCombo({ ...found, prompt: val, updatedAt });
                        await this.reloadComboPresets?.();
                        saved = true;
                    }
                } else if (entry.kind === 'pose') {
                    const found = (this.posePresets || []).find((p) => p.id === entry.id);
                    if (found) {
                        await savePosePreset({ ...found, prompt: val, updatedAt });
                        await this.reloadComboPresets?.();
                        saved = true;
                    }
                } else if (entry.kind === 'scene') {
                    const found = (this.scenePresets || []).find((s) => s.id === entry.id);
                    if (found) {
                        await saveScenePreset({ ...found, prompt: val, scene: val, updatedAt });
                        await this.reloadComboPresets?.();
                        saved = true;
                    }
                } else if (entry.kind === 'custom') {
                    const list = getCustomKeywords();
                    let matched = false;
                    const nextList = list.map((k) => {
                        const kAlias = String(k.alias || k.name || '').trim().toLowerCase();
                        if ((entry.id && k.id === entry.id) || kAlias === entry.aliasLower) {
                            matched = true;
                            return { ...k, replacement: val, value: val };
                        }
                        return k;
                    });
                    if (matched) {
                        saveCustomKeywords(nextList);
                        saved = true;
                    }
                }
                if (!saved) {
                    toast(`未在词库中找到 @${entry.alias} 对应的记录，未能写回。`, 'warning');
                    return;
                }
                delete this.atTempOverrides[entry.aliasLower];
                this.invalidateAtIndex?.();
                this.renderAtHitBar();
                this.updateEditorMeta?.();
                toast(`已将 @${entry.alias} 写回词库。`, 'success');
                return;
            }
            this.closeDirectorPopover();
            if (act === 'temp') {
                this.atTempOverrides[entry.aliasLower] = val;
                this.renderAtHitBar();
                this.updateEditorMeta?.();
                toast(`已设置 @${entry.alias} 本次临时覆盖。`, 'success');
            } else if (act === 'expand') {
                this.pushDirectorUndoSnapshot();
                const opts = { enabled: true, tempOverrides: { [entry.aliasLower]: val } };
                if (this.effectiveEditorMode?.() === 'blocks' && this.directorSlots) {
                    const expandOne = (txt) => expandAtKeywords(String(txt || ''), [entry], opts).text;
                    this.directorSlots.character = expandOne(this.directorSlots.character);
                    this.directorSlots.outfit = expandOne(this.directorSlots.outfit);
                    this.directorSlots.scene = expandOne(this.directorSlots.scene);
                    if (Array.isArray(this.directorSlots.actors)) {
                        for (const actor of this.directorSlots.actors) {
                            if (!actor) continue;
                            actor.character = expandOne(actor.character);
                            actor.outfit = expandOne(actor.outfit);
                        }
                    }
                    this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                } else {
                    const exp = expandAtKeywords(this.editorText || '', [entry], opts);
                    this.setEditorText(exp.text, { skipUndo: true });
                    this.renderDirectorBlocks();
                }
                this.renderAtHitBar();
                this.updateEditorMeta?.();
                toast(`已将 @${entry.alias} 展开为完整提示词。`, 'success');
            }
        });
    },

    openAtKeywordsModal() {
        const PAGE_SIZE = 50;
        let filterGroup = 'all';
        let searchQuery = '';
        let page = 1;
        let showBulk = false;
        const modal = this.openAppDialog({
            title: '@ 词库管理（支持 5000+ 词条分桶检索）',
            subtitle: '角色 / 服装 / 服装搭配 / 表情动作 / 场景 / 完整搭配预设均自动注册为 @词条，支持 2 层安全嵌套展开；自定义词条支持分类、批量导入与独立 JSON 导入导出。',
            wide: true,
            extraClass: 'cps-at-manager-dialog',
            body: '<div id="cps-at-mgr-root"></div>',
        });
        const root = modal.body.querySelector('#cps-at-mgr-root');
        root.innerHTML = `
            <div class="cps-at-kw-manager">
                <div class="cps-at-mgr-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-kw-toggle-bulk><i class="fa-solid fa-file-lines"></i>批量导入（每行一条）</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-kw-export-json><i class="fa-solid fa-file-export"></i>导出自定义 JSON</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-kw-import-json><i class="fa-solid fa-file-import"></i>导入自定义 JSON</button>
                    <span class="cps-meta" id="cps-at-mgr-count"></span>
                </div>
                <div class="cps-settings-grid cps-settings-grid-3">
                    <label class="cps-field"><span>快捷词名称（无需 @）</span><input id="cps-at-new-alias" class="cps-input" type="text" placeholder="例如：胶片感 / Gu Caiwei"></label>
                    <label class="cps-field"><span>分类</span><select id="cps-at-new-cat" class="cps-input cps-select">${CUSTOM_KEYWORD_CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}</select></label>
                    <label class="cps-field"><span>展开提示词</span><input id="cps-at-new-val" class="cps-input" type="text" placeholder="例如：35mm film grain, kodak portra 400"></label>
                </div>
                <div class="cps-form-actions cps-form-actions-left" style="margin:8px 0 10px">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-kw-add><i class="fa-solid fa-plus"></i>添加自定义快捷词</button>
                </div>
                <div id="cps-at-bulk-slot"></div>
                <div class="cps-at-mgr-filters">
                    <div class="cps-filter-chips">
                        ${AT_CATEGORY_FILTERS.map((cat) => `<button type="button" class="cps-filter-chip ${filterGroup === cat.id ? 'is-active' : ''}" data-kw-filter="${cat.id}">${htmlValue(cat.label)}</button>`).join('')}
                    </div>
                    <div class="cps-searchbox cps-searchbox-sm"><i class="fa-solid fa-magnifying-glass"></i><input id="cps-at-mgr-search" class="cps-input" type="search" value="${htmlValue(searchQuery)}" placeholder="搜索 @名称 / 分类 / 提示词" autocomplete="off"></div>
                </div>
                <div class="cps-at-kw-list"></div>
                <div id="cps-at-mgr-pager"></div>
            </div>`;
        const renderBulk = () => {
            const toggleBtn = root.querySelector('[data-kw-toggle-bulk]');
            if (toggleBtn) toggleBtn.innerHTML = `<i class="fa-solid fa-file-lines"></i>${showBulk ? '收起批量导入' : '批量导入（每行一条）'}`;
            const bulkSlot = root.querySelector('#cps-at-bulk-slot');
            if (!bulkSlot) return;
            bulkSlot.innerHTML = showBulk ? `
                <div class="cps-at-bulk-box">
                    <label class="cps-field">
                        <span>批量导入自定义 @ 词条（每行格式：<code>名称|分类|英文提示词</code> 或 <code>名称|英文提示词</code>）</span>
                        <textarea id="cps-at-bulk-text" class="cps-input" rows="5" spellcheck="false" placeholder="胶片感|画质|35mm film grain, kodak portra 400&#10;仰拍广角|镜头|low angle wide shot, dramatic perspective"></textarea>
                    </label>
                    <div class="cps-form-actions cps-form-actions-left">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-kw-bulk-apply><i class="fa-solid fa-check"></i>解析并批量导入</button>
                    </div>
                </div>` : '';
        };
        const renderList = () => {
            const allEntries = this.getAtEntries();
            const q = searchQuery.trim().toLowerCase();
            const filtered = allEntries.filter((e) => {
                if (filterGroup !== 'all') {
                    if (filterGroup === 'outfit' && e.kind !== 'outfit' && e.kind !== 'outfit_combo') return false;
                    else if (filterGroup === 'combo' && e.kind !== 'full_combo' && e.kind !== 'outfit_combo') return false;
                    else if (filterGroup !== 'outfit' && filterGroup !== 'combo' && e.filterGroup !== filterGroup && e.kind !== filterGroup) return false;
                }
                if (!q) return true;
                return (e.searchHaystack || e.aliasLower).includes(q) || String(e.value || '').toLowerCase().includes(q);
            });
            const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
            if (page > totalPages) page = totalPages;
            const start = (page - 1) * PAGE_SIZE;
            const slice = filtered.slice(start, start + PAGE_SIZE);

            const rowsHtml = slice.length
                ? slice.map((item) => `
                    <div class="cps-at-kw-row" data-kw-id="${htmlValue(item.id)}">
                        <div class="cps-at-kw-main">
                            <b>@${htmlValue(item.alias)}</b>
                            <span class="cps-badge cps-badge-part">${htmlValue(item.categoryLabel || item.category || item.kind)}</span>
                        </div>
                        <span class="cps-meta cps-at-kw-val">${htmlValue(truncateText(item.value || '', 84))}</span>
                        ${item.kind === 'custom'
                            ? `<button type="button" class="cps-icon-btn cps-icon-btn-sm" data-kw-del="${htmlValue(item.id)}" title="删除自定义快捷词">×</button>`
                            : '<span class="cps-meta" title="来自预设库自动注册">自动</span>'}
                    </div>`).join('')
                : '<div class="cps-inline-empty cps-inline-empty-sm">当前筛选下没有匹配的 @ 词条。</div>';

            const countEl = root.querySelector('#cps-at-mgr-count');
            if (countEl) countEl.textContent = `索引总计 ${allEntries.length} 条 · 当前命中 ${filtered.length} 条`;
            const listEl = root.querySelector('.cps-at-kw-list');
            if (listEl) listEl.innerHTML = rowsHtml;
            const pagerEl = root.querySelector('#cps-at-mgr-pager');
            if (pagerEl) {
                pagerEl.innerHTML = totalPages > 1 ? `
                    <div class="cps-pager">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-kw-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>上一页</button>
                        <span class="cps-meta">第 ${page} / ${totalPages} 页（每页 ${PAGE_SIZE} 条）</span>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-kw-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>下一页</button>
                    </div>` : '';
            }
        };
        root.addEventListener('click', async (e) => {
            const fBtn = e.target.closest?.('[data-kw-filter]');
            if (fBtn) {
                filterGroup = fBtn.dataset.kwFilter || 'all';
                page = 1;
                root.querySelectorAll('[data-kw-filter]').forEach((b) => {
                    b.classList.toggle('is-active', b.dataset.kwFilter === filterGroup);
                });
                renderList();
                return;
            }
            const pBtn = e.target.closest?.('[data-kw-page]');
            if (pBtn && !pBtn.disabled) {
                page = Math.max(1, Number(pBtn.dataset.kwPage) || 1);
                renderList();
                return;
            }
            if (e.target.closest?.('[data-kw-toggle-bulk]')) {
                showBulk = !showBulk;
                renderBulk();
                return;
            }
            if (e.target.closest?.('[data-kw-export-json]')) {
                this.openModuleExportDialog?.('atKeywords');
                return;
            }
            if (e.target.closest?.('[data-kw-import-json]')) {
                await this.openModuleImportDialog?.('atKeywords');
                this.invalidateAtIndex();
                renderList();
                return;
            }
            if (e.target.closest?.('[data-kw-add]')) {
                const aliasInput = root.querySelector('#cps-at-new-alias');
                const valInput = root.querySelector('#cps-at-new-val');
                const alias = String(aliasInput?.value || '').trim();
                const category = String(root.querySelector('#cps-at-new-cat')?.value || '其他').trim() || '其他';
                const replacement = String(valInput?.value || '').trim();
                if (!alias || !replacement) {
                    toast('请填写快捷词名称与展开内容。', 'warning');
                    return;
                }
                const next = [...getCustomKeywords(), { id: makeId('kw'), alias, category, replacement }];
                saveCustomKeywords(next);
                if (aliasInput) aliasInput.value = '';
                if (valInput) valInput.value = '';
                this.invalidateAtIndex();
                renderList();
                this.renderAtHitBar();
                toast(`已添加 @${alias.replace(/^@+/, '')}（${category}）。`, 'success');
                return;
            }
            if (e.target.closest?.('[data-kw-bulk-apply]')) {
                const raw = String(root.querySelector('#cps-at-bulk-text')?.value || '');
                const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                if (!lines.length) {
                    toast('请先粘贴要导入的词条行。', 'warning');
                    return;
                }
                const existing = getCustomKeywords();
                const seen = new Set(existing.map((k) => String(k.alias || '').toLowerCase()));
                const added = [];
                let skipped = 0;
                for (const line of lines) {
                    const parts = line.split('|').map((p) => p.trim());
                    let alias = '';
                    let category = '其他';
                    let replacement = '';
                    if (parts.length >= 3) {
                        alias = parts[0].replace(/^@+/, '').trim();
                        category = parts[1] || '其他';
                        replacement = parts.slice(2).join('|').trim();
                    } else if (parts.length === 2) {
                        alias = parts[0].replace(/^@+/, '').trim();
                        replacement = parts[1];
                    }
                    if (!alias || !replacement || seen.has(alias.toLowerCase())) {
                        skipped += 1;
                        continue;
                    }
                    seen.add(alias.toLowerCase());
                    added.push({ id: makeId('kw'), alias, category, replacement });
                }
                if (added.length) {
                    saveCustomKeywords([...existing, ...added]);
                    this.invalidateAtIndex();
                    this.renderAtHitBar();
                }
                showBulk = false;
                renderBulk();
                renderList();
                toast(`批量导入完成：新增 ${added.length} 条、跳过重复/无效 ${skipped} 条。`, added.length ? 'success' : 'info');
                return;
            }
            const del = e.target.closest?.('[data-kw-del]');
            if (del) {
                const next = getCustomKeywords().filter((k) => k.id !== del.dataset.kwDel);
                saveCustomKeywords(next);
                this.invalidateAtIndex();
                renderList();
                this.renderAtHitBar();
                toast('已删除自定义快捷词。', 'info');
            }
        });
        let atSearchTimer = 0;
        root.addEventListener('input', (e) => {
            if (e.target?.id === 'cps-at-mgr-search') {
                searchQuery = e.target.value || '';
                page = 1;
                clearTimeout(atSearchTimer);
                atSearchTimer = setTimeout(renderList, 160);
            }
        });
        renderBulk();
        renderList();
    },

    /* ---- Save Back to Character / Wardrobe (反哺入库) ---- */

    async directorSaveCharacterFlow() {
        const appearance = String(this.directorSlots.character || '').trim();
        if (!appearance) {
            toast('角色槽是空的，先填写外貌描述再存为角色。', 'info');
            return;
        }
        const name = await promptDialog({
            title: '将角色槽存为角色预设',
            message: '自动绑定到当前酒馆角色卡，若已有同名角色会先提示防重。',
            placeholder: '例如：顾采薇',
            confirmText: '保存角色',
        });
        if (!name || !name.trim()) return;
        const cleanName = name.trim();
        const existing = this.characters.find((c) => String(c.name || '').trim().toLowerCase() === cleanName.toLowerCase());
        if (existing) {
            const overwrite = await confirmDialog({
                title: '发现同名角色',
                message: `角色库中已有「${existing.name}」，是否用当前角色槽的外貌覆盖更新？`,
                confirmText: '覆盖更新',
            });
            if (!overwrite) return;
            const updated = normalizeCharacter({ ...existing, appearance, style: this.directorStyle(), updatedAt: Date.now() });
            await saveCharacter(updated);
            await this.reloadWardrobeData();
            this.directorSlots.characterNames = [updated.name];
            this.addPendingClassifyCharacter?.(updated.id);
            this.renderDirectorBlocks();
            this.renderDirectorClassifyBar();
            toast(`已更新角色「${updated.name}」。`, 'success');
            return;
        }
        const card = this.activeStCard || getActiveStCardInfo();
        const record = normalizeCharacter({
            id: makeWardrobeId('char'),
            name: cleanName,
            style: this.directorStyle(),
            appearance,
            sourceType: 'manual',
            sourceName: card?.cardName ? `工作台反哺 · ${card.cardName}` : '工作台反哺',
            boundCardKey: card?.cardKey || '',
            boundCardName: card?.cardKey ? card.cardName : '',
        });
        await saveCharacter(record);
        await this.reloadWardrobeData();
        this.directorSlots.characterNames = [record.name];
        this.addPendingClassifyCharacter?.(record.id);
        this.renderDirectorBlocks();
        this.renderDirectorClassifyBar();
        toast(`已新建角色「${record.name}」并归类。`, 'success');
    },

    async directorSaveOutfitFlow() {
        const rawOutfit = String(this.directorSlots.outfit || '').trim();
        if (!rawOutfit) {
            toast('服装槽是空的，先填写服装描述再存为衣柜。', 'info');
            return;
        }
        // Auto-clean wearing / leading capitalization / trailing period
        const cleaned = normalizeMossOutfitText(stripOutfitWearingText(rawOutfit));
        const name = await promptDialog({
            title: '将服装槽存为衣柜预设',
            message: '已自动清洗 wearing / 首字母大写 / 句号，并执行衣柜防重检测。',
            placeholder: '例如：黑色百褶裙套装',
            confirmText: '存入衣柜',
        });
        if (!name || !name.trim()) return;
        const cleanName = name.trim();
        const category = classifyOutfitPart(cleaned) || 'set';
        const candidate = { name: cleanName, prompt: cleaned, category };
        const dup = findOutfitDuplicate(candidate, this.outfits || []);
        if (dup?.outfit) {
            const overwrite = await confirmDialog({
                title: '检测到疑似重复服装',
                message: `与衣柜中的「${dup.outfit.name}」高度相似（匹配度 ${Math.round((dup.score || 0) * 100)}%）。是否覆盖更新原服装？点取消则放弃入库。`,
                confirmText: '覆盖更新',
            });
            if (!overwrite) return;
            const updated = normalizeOutfit({
                ...dup.outfit,
                name: cleanName,
                category,
                prompt: cleaned,
                style: this.directorStyle(),
                updatedAt: Date.now(),
            });
            await saveOutfit(updated);
            await this.reloadWardrobeData();
            this.directorSlots.outfit = cleaned;
            this.directorSlots.outfitNames = [updated.name];
            this.renderDirectorBlocks();
            toast(`已覆盖更新衣柜服装「${updated.name}」。`, 'success');
            return;
        }
        const record = normalizeOutfit({
            id: makeWardrobeId('outfit'),
            name: cleanName,
            category,
            style: this.directorStyle(),
            prompt: cleaned,
            sourceType: 'manual',
            sourceName: '工作台反哺',
        });
        await saveOutfit(record);
        await this.reloadWardrobeData();
        this.directorSlots.outfit = cleaned;
        this.directorSlots.outfitNames = [record.name];
        this.renderDirectorBlocks();
        toast(`已存入衣柜「${record.name}」。`, 'success');
    },

    /* ---- Final Assembled Prompt Preview Modal ---- */

    openFinalPromptPreview() {
        const fixed = this.currentFixed?.() || {};
        const fullPositive = this.buildFinalPositivePrompt();
        const negative = String(fixed.negative || '').trim();
        const atDisabled = this.uiState().atReplaceEnabled === false;
        const editorHasAt = /@/.test(String(this.editorText || ''));
        const showAtReminder = atDisabled && editorHasAt;
        const modal = this.openAppDialog({
            title: '最终组装词预览',
            subtitle: '与「参与出图 / tokens」统计口径一致：包含固定前置词、当前编辑区、@ 展开、单人锁锚点（若已开启）与固定后置词。',
            wide: true,
            body: `
                ${showAtReminder ? `<div class="cps-at-disabled-notice" data-at-preview-notice>
                    <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                    <span>检测到编辑区含 @ 关键词，但「@ 关键词自动展开」当前处于关闭状态，最终组装词里不会展开这些 @。</span>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-at-preview-enable>一键开启 @ 自动替换</button>
                </div>` : ''}
                <div class="cps-field">
                    <label>最终正面提示词</label>
                    <textarea class="cps-input cps-code-editor" rows="6" readonly>${htmlValue(fullPositive || '（空）')}</textarea>
                </div>
                <div class="cps-field" style="margin-top:10px;">
                    <label>负面提示词</label>
                    <textarea class="cps-input cps-code-editor" rows="3" readonly>${htmlValue(negative || '（无负面词）')}</textarea>
                </div>`,
        });
        if (showAtReminder) {
            const notice = modal.body.querySelector('[data-at-preview-notice]');
            notice?.querySelector('[data-at-preview-enable]')?.addEventListener('click', () => {
                this.saveUi({ atReplaceEnabled: true });
                this.invalidateAtIndex?.();
                this.renderAtHitBar?.();
                const nextPositive = this.buildFinalPositivePrompt();
                const ta = modal.body.querySelector('textarea');
                if (ta) ta.value = nextPositive || '（空）';
                notice.remove();
                toast('已开启 @ 关键词自动展开，最终组装词已刷新。', 'success');
            });
        }
        const footer = document.createElement('div');
        footer.className = 'cps-form-actions';
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'cps-btn cps-btn-ghost';
        copyBtn.textContent = '复制正面词';
        copyBtn.addEventListener('click', async () => {
            const ok = await copyText(fullPositive);
            toast(ok ? '已复制最终正面提示词。' : '复制失败。', ok ? 'success' : 'error');
        });
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'cps-btn cps-btn-primary';
        closeBtn.textContent = '关闭';
        closeBtn.addEventListener('click', () => modal.close());
        footer.append(copyBtn, closeBtn);
        modal.footer.appendChild(footer);
        modal.footer.hidden = false;
    },

    /* ---- Floating Popovers & Dropdown Menus ---- */

    openDirectorSlotMenu(slot, anchorEl) {
        const key = ['character', 'outfit', 'scene'].includes(slot) ? slot : 'character';
        const item = (act, label, hint, extra = '') => `<button type="button" class="cps-dir-menu-item" data-slot-menu-act="${act}" ${extra}><div><b>${label}</b><span>${hint}</span></div></button>`;
        let html = '';
        if (key === 'character') {
            html = `${item('director-save-character', '存为角色', '把当前角色槽写入角色预设库')}
                ${item('director-clear-slot', '清空角色槽', '清空角色外貌与已选角色', 'data-slot="character"')}`;
        } else if (key === 'outfit') {
            html = `${item('director-save-outfit', '存为衣柜', '把当前服装槽保存为一件衣柜服装')}
                ${item('director-menu-save-outfit', '存为服装搭配', '保存为服装搭配预设或单品')}
                ${item('director-clear-slot', '清空服装槽', '清空服装与配饰描述', 'data-slot="outfit"')}`;
        } else {
            html = `${item('director-toggle-tweaks', '微调胶囊', '展开 / 收起导演风格化微调胶囊')}
                ${item('director-menu-save-scene', '存为场景 / 完整搭配', '保存场景动作预设或打包完整搭配')}
                ${item('director-clear-slot', '清空剧情槽', '清空剧情、动作与场景描述', 'data-slot="scene"')}`;
        }
        const pop = this.openDirectorPopover(`slot-${key}`, anchorEl, html);
        if (!pop) return;
        pop.addEventListener('click', async (ev) => {
            const btn = ev.target.closest?.('[data-slot-menu-act]');
            if (!btn) return;
            ev.preventDefault();
            ev.stopPropagation();
            const act = btn.dataset.slotMenuAct;
            const fake = document.createElement('button');
            fake.dataset.action = act;
            if (btn.dataset.slot) fake.dataset.slot = btn.dataset.slot;
            this.closeDirectorPopover();
            await this.executeAction?.(act, fake, ev);
        });
    },

    closeDirectorPopover() {
        if (this._directorOutsideHandler) {
            document.removeEventListener('click', this._directorOutsideHandler, true);
            this._directorOutsideHandler = null;
        }
        if (this._directorScrollHandler) {
            window.removeEventListener('scroll', this._directorScrollHandler, true);
            this._directorScrollHandler = null;
        }
        if (this._directorResizeHandler) {
            window.removeEventListener('resize', this._directorResizeHandler);
            this._directorResizeHandler = null;
        }
        if (this.directorPopoverEl) {
            this.directorPopoverEl.remove();
            this.directorPopoverEl = null;
        }
        this.directorPopoverKind = '';
        this.directorPopoverAnchor = null;
        this.directorPopoverWide = false;
        this.directorPopoverOpenedAt = 0;
        document.body.classList.remove('cps-sheet-open');
    },

    directorPopoverTitle(kind) {
        const key = String(kind || '');
        if (key === 'story') return '剧情生词';
        if (key === 'style-ai') return '风格转换 / 润色';
        if (key === 'random') return '随机灵感';
        if (key === 'more') return '更多';
        if (key === 'pick-char') return '选择出场角色';
        if (key === 'pick-outfit') return '换装 / 搭配';
        if (key === 'scene-preset') return '场景 / 动作 / 光影搭配预设';
        if (key === 'rand-outfit') return '随机抽服饰';
        if (key === 'rand-scene') return '随机场景 / 动作';
        if (key === 'at') return '@ 替换';
        if (key === 'at-keywords') return '@ 关键词与快捷词管理';
        if (key === 'save-outfit') return '存为';
        if (key === 'save-scene') return '存为';
        if (key === 'scratch-move') return '移入积木';
        if (key === 'slot-character') return '角色槽操作';
        if (key === 'slot-outfit') return '服装槽操作';
        if (key === 'slot-scene') return '剧情槽操作';
        if (key === 'library-manage') return '标签库管理';
        if (key === 'seed-manager') return '种子管理与收藏夹';
        if (key.startsWith('conn-')) return '槽间连接词';
        if (key.startsWith('at-')) return '@ 替换内容';
        return '菜单';
    },

    positionDirectorPopoverEl(pop, anchorEl, wide = false) {
        if (!pop || !anchorEl || this.isMobileViewport()) return;
        const rect = anchorEl.getBoundingClientRect();
        const pw = pop.offsetWidth || (wide ? 360 : 232);
        const ph = pop.offsetHeight || 240;
        const margin = 12;
        const left = Math.max(margin, Math.min(window.innerWidth - pw - margin, rect.left));
        const spaceBelow = window.innerHeight - rect.bottom - margin - 6;
        const spaceAbove = rect.top - margin - 6;
        let top;
        let maxHeight;
        if (spaceBelow >= Math.min(ph, 220) || spaceBelow >= spaceAbove) {
            top = Math.min(window.innerHeight - 60, rect.bottom + 6);
            maxHeight = Math.max(140, Math.min(480, window.innerHeight - top - margin));
        } else {
            maxHeight = Math.max(140, Math.min(480, spaceAbove));
            const h = Math.min(ph, maxHeight);
            top = Math.max(margin, rect.top - 6 - h);
        }
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
        pop.style.maxHeight = `${Math.round(maxHeight)}px`;
    },

    repositionDirectorPopover() {
        if (!this.directorPopoverEl) return;
        const pop = this.directorPopoverEl.querySelector?.('.cps-dir-popover:not(.is-sheet)') || (this.directorPopoverEl.classList?.contains('cps-dir-popover') ? this.directorPopoverEl : null);
        if (pop) this.positionDirectorPopoverEl(pop, this.directorPopoverAnchor, this.directorPopoverWide);
    },

    openDirectorPopover(kind, anchorEl, html, { wide = false } = {}) {
        try {
            if (this.directorPopoverKind === kind && this.directorPopoverEl) {
                const alive = this.directorPopoverEl.isConnected
                    && this.directorPopoverEl.getBoundingClientRect().height > 20;
                this.closeDirectorPopover();
                if (alive) return null;
            } else {
                this.closeDirectorPopover();
            }
            document.querySelectorAll('.cps-dir-popover, .cps-sheet-wrap').forEach((el) => { if (el !== this.directorPopoverEl) el.remove(); });
            const active = document.activeElement;
            if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && typeof active.blur === 'function') {
                try { active.blur(); } catch { /* ignore */ }
            }
            const themeClass = this.uiState().theme === 'light' ? 'is-light' : '';
            const mobile = this.isMobileViewport()
                || Boolean(window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth <= 900);
            const openedAt = Date.now();
            this.directorPopoverOpenedAt = openedAt;
            let pop;
            if (mobile) {
                const wrap = document.createElement('div');
                wrap.className = `cps-sheet-wrap ${themeClass}`;
                wrap.dataset.kind = kind;
                wrap.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;width:100vw;height:100dvh;max-height:100dvh;z-index:2147483000;display:flex;flex-direction:column;justify-content:flex-end;align-items:stretch;visibility:visible;opacity:1;pointer-events:auto;';
                const scrim = document.createElement('div');
                scrim.className = 'cps-sheet-scrim';
                scrim.style.cssText = 'position:absolute;top:0;left:0;right:0;bottom:0;z-index:0;background:rgba(4,7,14,0.62);pointer-events:auto;';
                const sheet = document.createElement('div');
                sheet.className = `cps-dir-popover is-sheet ${wide ? 'is-wide' : ''} ${themeClass}`;
                sheet.dataset.kind = kind;
                sheet.style.zIndex = '1';
                sheet.style.opacity = '1';
                sheet.style.visibility = 'visible';
                sheet.setAttribute('role', 'dialog');
                sheet.setAttribute('aria-modal', 'true');
                sheet.addEventListener('click', (e) => e.stopPropagation());
                sheet.addEventListener('pointerdown', (e) => e.stopPropagation());
                const head = document.createElement('div');
                head.className = 'cps-sheet-head';
                head.innerHTML = `<span class="cps-sheet-grip" aria-hidden="true"></span><b class="cps-sheet-title">${htmlValue(this.directorPopoverTitle(kind))}</b><button type="button" class="cps-sheet-close" data-sheet-close aria-label="关闭菜单" title="关闭">×</button>`;
                head.querySelector('[data-sheet-close]')?.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.closeDirectorPopover();
                });
                pop = document.createElement('div');
                pop.className = 'cps-sheet-body';
                pop.innerHTML = html;
                sheet.append(head, pop);
                wrap.append(scrim, sheet);
                const host = this.root && this.root.isConnected ? this.root : document.body;
                host.appendChild(wrap);
                document.body.classList.add('cps-sheet-open');
                this.directorPopoverEl = wrap;
                requestAnimationFrame(() => {
                    if (this.directorPopoverEl !== wrap) return;
                    scrim.addEventListener('click', (e) => {
                        if (Date.now() - openedAt < 360) return;
                        e.stopPropagation();
                        this.closeDirectorPopover();
                    });
                });
            } else {
                pop = document.createElement('div');
                pop.className = `cps-dir-popover ${wide ? 'is-wide' : ''} ${themeClass}`;
                pop.dataset.kind = kind;
                pop.innerHTML = html;
                document.body.appendChild(pop);
                this.directorPopoverEl = pop;
                const onOutside = (e) => {
                    if (Date.now() - openedAt < 120) return;
                    if (!this.directorPopoverEl || this.directorPopoverEl !== pop) return;
                    const tgt = e.target instanceof Node ? e.target : null;
                    if (tgt && pop.contains(tgt)) return;
                    if (anchorEl && tgt && anchorEl.contains?.(tgt)) return;
                    this.closeDirectorPopover();
                };
                const onScroll = (e) => {
                    if (!this.directorPopoverEl || this.directorPopoverEl !== pop) return;
                    const tgt = e.target instanceof Node ? e.target : null;
                    if (tgt && pop.contains(tgt)) return;
                    if (!anchorEl || !anchorEl.isConnected) {
                        this.closeDirectorPopover();
                        return;
                    }
                    const rect = anchorEl.getBoundingClientRect();
                    if (rect.bottom < 48 || rect.top > window.innerHeight - 36) {
                        this.closeDirectorPopover();
                    } else {
                        this.repositionDirectorPopover();
                    }
                };
                const onResize = () => {
                    if (!this.directorPopoverEl || this.directorPopoverEl !== pop) return;
                    if (!anchorEl || !anchorEl.isConnected) {
                        this.closeDirectorPopover();
                        return;
                    }
                    this.repositionDirectorPopover();
                };
                requestAnimationFrame(() => {
                    if (this.directorPopoverEl !== pop) return;
                    this._directorOutsideHandler = onOutside;
                    this._directorScrollHandler = onScroll;
                    this._directorResizeHandler = onResize;
                    document.addEventListener('click', onOutside, true);
                    window.addEventListener('scroll', onScroll, true);
                    window.addEventListener('resize', onResize);
                });
            }
            this.directorPopoverKind = kind;
            this.directorPopoverAnchor = anchorEl || null;
            this.directorPopoverWide = Boolean(wide);
            if (!mobile) {
                this.positionDirectorPopoverEl(pop, anchorEl, wide);
            }
            return pop;
        } catch (err) {
            this.reportError?.(err, '打开菜单失败');
            return null;
        }
    },

    openDirectorMenu(kind, anchorEl) {
        try {
        if (kind === 'story') {
            const pop = this.openDirectorPopover('story', anchorEl, `
                <button type="button" class="cps-dir-menu-item" data-menu-act="story-full">
                    <i class="fa-solid fa-book-open"></i>
                    <div><b>全剧情生成（自动配人配衣）</b><span>打开剧情生词面板，按聊天自动选人穿搭</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="story-scene-only">
                    <i class="fa-solid fa-clapperboard"></i>
                    <div><b>只补动作与场景（保留角色与服装）</b><span>保留当前角色槽与服装槽，仅补充剧情画面</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="story-config">
                    <i class="fa-solid fa-sliders"></i>
                    <div><b>打开完整配置</b><span>调整读取条数、角色匹配范围与自动入库选项</span></div>
                </button>`);
            if (!pop) return;
            pop.addEventListener('click', (e) => {
                const act = e.target.closest?.('[data-menu-act]')?.dataset.menuAct;
                if (!act) return;
                this.closeDirectorPopover();
                if (act === 'story-full' || act === 'story-config') this.openStoryPromptDialog();
                else if (act === 'story-scene-only') this.directorStorySceneOnlyFlow().catch((err) => this.reportError(err, '只补动作与场景失败'));
            });
            return;
        }

        if (kind === 'style-ai') {
            const cur = this.directorStyle();
            const styleItems = DIRECTOR_STYLES.map((st) => `
                <button type="button" class="cps-dir-menu-item ${st.id === cur ? 'is-current' : ''}" data-menu-act="convert" data-target="${st.id}">
                    <i class="fa-solid fa-repeat"></i>
                    <div><b>转为 ${st.label} 风格</b><span>走全局 AI 完整保留人物与服装细节</span></div>
                </button>`).join('');
            const pop = this.openDirectorPopover('style-ai', anchorEl, `
                <button type="button" class="cps-dir-menu-item" data-menu-act="polish">
                    <i class="fa-solid fa-wand-magic-sparkles"></i>
                    <div><b>一键润色增强细节</b><span>强化光影/材质/氛围，不改动当前人设与服装</span></div>
                </button>
                <div class="cps-dir-menu-sep"></div>
                ${styleItems}`);
            if (!pop) return;
            pop.addEventListener('click', (e) => {
                const btn = e.target.closest?.('[data-menu-act]');
                if (!btn) return;
                this.closeDirectorPopover();
                if (btn.dataset.menuAct === 'polish') {
                    this.directorStyleConvertOrPolish({ mode: 'polish' }).catch((err) => this.reportError(err, 'AI 润色失败'));
                } else if (btn.dataset.menuAct === 'convert') {
                    this.directorStyleConvertOrPolish({ targetStyle: btn.dataset.target, mode: 'convert' }).catch((err) => this.reportError(err, '风格转换失败'));
                }
            });
            return;
        }

        if (kind === 'random') {
            const rMode = templateModeOf(getRandomRules());
            const pop = this.openDirectorPopover('random', anchorEl, `
                <button type="button" class="cps-dir-menu-item" data-menu-act="rand-outfit">
                    <i class="fa-solid fa-shirt"></i>
                    <div><b>随机换穿搭（不动角色槽）</b><span>从服装单品 / 服装搭配预设库随机抽取并写入服装槽</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="rand-scene">
                    <i class="fa-solid fa-clapperboard"></i>
                    <div><b>随机动作与场景（不动角色与服装）</b><span>优先从表情动作 + 场景预设库抽取 @主别名 并写入剧情槽</span></div>
                </button>
                <div class="cps-dir-menu-sep"></div>
                <button type="button" class="cps-dir-menu-item" data-menu-act="rand-tag">
                    <i class="fa-solid fa-shuffle"></i>
                    <div><b>传统随机 Tag（按规则）</b><span>按当前随机规则从标签库抽词</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="rand-mode">
                    <i class="fa-solid fa-arrows-rotate"></i>
                    <div><b>写入模式：${rMode === 'append' ? '追加编辑区' : '替换编辑区'}</b><span>点击切换替换 / 追加模式</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="rand-rules">
                    <i class="fa-solid fa-sliders"></i>
                    <div><b>设置随机规则</b><span>打开随机规则模板与分类数量配置</span></div>
                </button>`);
            if (!pop) return;
            pop.addEventListener('click', (e) => {
                const act = e.target.closest?.('[data-menu-act]')?.dataset.menuAct;
                if (!act) return;
                this.closeDirectorPopover();
                if (act === 'rand-outfit') this.directorRandomOutfitFlow();
                else if (act === 'rand-scene') this.directorRandomPoseAndSceneFromLibraryFlow();
                else if (act === 'rand-tag') this.handleAction('random-tag', anchorEl);
                else if (act === 'rand-mode') this.handleAction('random-mode-toggle', anchorEl);
                else if (act === 'rand-rules') this.handleAction('random-rules', anchorEl);
            });
            return;
        }

        if (kind === 'more') {
            const ui = this.uiState();
            const pop = this.openDirectorPopover('more', anchorEl, `
                <button type="button" class="cps-dir-menu-item is-danger" data-menu-act="clear-all">
                    <i class="fa-solid fa-trash-can"></i>
                    <div><b>清空编辑区（可撤销）</b><span>清空全部槽位与编辑区内容，支持撤销恢复</span></div>
                </button>
                <div class="cps-dir-menu-sep"></div>
                <button type="button" class="cps-dir-menu-item" data-menu-act="clear-disabled">
                    <i class="fa-solid fa-eraser"></i>
                    <div><b>清空禁用 Tag</b><span>移除所有权重为 0 的禁用标签</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="toggle-delete">
                    <i class="fa-solid fa-eye-slash"></i>
                    <div><b>${ui.showTagDelete ? '隐藏胶囊删除按钮' : '显示胶囊删除按钮'}</b><span>胶囊视图下显示/隐藏 × 按钮</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="toggle-automatch">
                    <i class="fa-solid fa-bolt"></i>
                    <div><b>输入自动匹配：${ui.autoMatch ? '已开启' : '已关闭'}</b><span>输入提示词时实时联想标签库</span></div>
                </button>`);
            if (!pop) return;
            pop.addEventListener('click', (e) => {
                const act = e.target.closest?.('[data-menu-act]')?.dataset.menuAct;
                if (!act) return;
                this.closeDirectorPopover();
                if (act === 'clear-all') this.handleAction('clear-all', anchorEl);
                else if (act === 'clear-disabled') this.handleAction('clear-disabled', anchorEl);
                else if (act === 'toggle-delete') this.handleAction('toggle-cap-delete', anchorEl);
                else if (act === 'toggle-automatch') {
                    this.saveUi({ autoMatch: !this.uiState().autoMatch });
                    this.updateEditorToolbarState();
                }
            });
        }
        } catch (err) {
            this.reportError?.(err, '打开菜单失败');
        }
    },

    openDirectorCharacterPicker(anchorEl) {
        try {
        const info = this.activeStCard || getActiveStCardInfo();
        let scope = info?.cardKey ? 'current' : 'all';
        if (scope === 'current' && (this.characters || []).length > 0) {
            const currentCardList = filterCharacters(this.characters || [], { cardKey: info.cardKey });
            if (!currentCardList.length) scope = 'all';
        }
        let query = '';
        const selected = new Set(this.pendingClassifyCharacterIds || []);

        const pop = this.openDirectorPopover('pick-char', anchorEl, '<div class="cps-dir-picker"></div>', { wide: true });
        if (!pop) return;

        pop.innerHTML = `
            <div class="cps-dir-picker-head">
                <b>选择出场角色</b>
                <div class="cps-dir-picker-tabs">
                    <button type="button" class="${scope === 'current' ? 'is-active' : ''}" data-scope="current" ${info?.cardKey ? '' : 'disabled'}>当前卡</button>
                    <button type="button" class="${scope === 'all' ? 'is-active' : ''}" data-scope="all">全部角色</button>
                </div>
            </div>
            <input type="search" class="cps-input cps-dir-picker-search" placeholder="搜索角色名或外貌…" value="${htmlValue(query)}" autocomplete="off">
            <div class="cps-dir-picker-list"></div>
            <div class="cps-dir-picker-foot">
                <span class="cps-meta cps-dir-pick-count"></span>
                <div>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pick-act="cancel">取消</button>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-pick-act="apply">写入角色槽</button>
                </div>
            </div>`;

        const renderList = () => {
            const list = filterCharacters(this.characters || [], {
                cardKey: scope === 'current' && info?.cardKey ? info.cardKey : '',
                query,
            });
            const itemsHtml = list.length
                ? list.map((c) => {
                    const isSel = selected.has(c.id);
                    return `<button type="button" class="cps-dir-pick-row ${isSel ? 'is-selected' : ''}" data-pick-id="${htmlValue(c.id)}">
                        <span class="cps-dir-pick-check">${isSel ? '✓' : ''}</span>
                        <div class="cps-dir-pick-meta">
                            <b>${htmlValue(c.name)}</b>
                            <span>${htmlValue(truncateText(c.appearance || c.summary || '暂无外貌词', 52))}</span>
                        </div>
                    </button>`;
                }).join('')
                : '<div class="cps-dir-pick-empty">当前筛选下没有角色，可切换「全部角色」或前往角色与衣柜新建。</div>';

            pop.querySelectorAll('.cps-dir-picker-tabs button[data-scope]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.scope === scope);
            });
            const listEl = pop.querySelector('.cps-dir-picker-list');
            if (listEl) listEl.innerHTML = itemsHtml;
            const countEl = pop.querySelector('.cps-dir-pick-count');
            if (countEl) countEl.textContent = `已选 ${selected.size} 人（支持多人合照）`;
            this.repositionDirectorPopover();
        };

        renderList();
        let charPickTimer = 0;
        pop.addEventListener('input', (e) => {
            if (e.target.classList.contains('cps-dir-picker-search')) {
                query = e.target.value;
                clearTimeout(charPickTimer);
                charPickTimer = setTimeout(renderList, 160);
            }
        });
        pop.addEventListener('click', (e) => {
            const scopeBtn = e.target.closest?.('[data-scope]');
            if (scopeBtn) {
                scope = scopeBtn.dataset.scope;
                renderList();
                return;
            }
            const row = e.target.closest?.('[data-pick-id]');
            if (row) {
                const id = row.dataset.pickId;
                if (selected.has(id)) selected.delete(id);
                else selected.add(id);
                renderList();
                return;
            }
            const act = e.target.closest?.('[data-pick-act]')?.dataset.pickAct;
            if (act === 'cancel') {
                this.closeDirectorPopover();
                return;
            }
            if (act === 'apply') {
                const pickedChars = [...selected]
                    .map((id) => this.activeCharacter?.(id))
                    .filter(Boolean);
                this.closeDirectorPopover();
                if (!pickedChars.length) {
                    toast('未选中任何角色。', 'info');
                    return;
                }
                if (this.directorSlots.characterLocked) {
                    toast('角色槽已锁定，请先解锁后再换人。', 'warning');
                    return;
                }
                this.pushDirectorUndoSnapshot();
                // v1.12+: 换人默认写入 @主别名（与衣柜写入同一引擎规则），
                // 这样删掉 @角色名 就能同步撤销归类，而不是留下一段无法追踪的纯外貌文本。
                const useAt = typeof this.useWardrobeAtWrite === 'function' ? this.useWardrobeAtWrite() : false;
                const charToken = (c) => {
                    const base = composeCharacterVisualPrompt(c);
                    if (!base) return '';
                    return useAt ? (this.presetAtToken?.(c, base) || base) : base;
                };
                this.directorSlots.character = joinPromptFragments(pickedChars.map(charToken).filter(Boolean));
                this.directorSlots.characterNames = pickedChars.map((c) => c.name);
                this.directorSlots.primaryCharacterId = (!useAt && pickedChars.length === 1) ? pickedChars[0].id : '';
                this.pendingClassifyCharacterIds = pickedChars.map((c) => c.id);
                // 换人写入的角色记入 autoClassify（随 @角色 文本增删自动出现/消失），
                // 不再占用 manualClassify，避免「删掉 @角色 后归类芯片仍残留」或反向误删手动添加项。
                this.autoClassifyCharacterIds = new Set(pickedChars.map((c) => c.id));
                if (pickedChars.length >= 2) {
                    const prevMap = new Map((this.directorSlots.actors || []).map((a) => [a.characterId, a]));
                    this.directorSlots.actors = pickedChars.map((c) => ({
                        characterId: c.id,
                        name: c.name,
                        character: charToken(c),
                        outfit: prevMap.get(c.id)?.outfit || '',
                    }));
                    this.directorSlots.activeActorIndex = 0;
                } else {
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                }
                // Append bound LoRA trigger words if enabled.
                // When writing @主别名 tokens, generate() already auto-mounts the character's bound LoRAs
                // and their trigger words, so skip the plain-text duplication (keeps single / multi-actor consistent).
                if (!useAt) {
                    const triggers = [];
                    for (const c of pickedChars) {
                        if (c.autoApplyBoundLoras) {
                            for (const lora of c.boundLoras || []) {
                                if (lora?.triggerWords) triggers.push(lora.triggerWords);
                            }
                        }
                    }
                    if (triggers.length) {
                        this.directorSlots.character = joinPromptFragments([this.directorSlots.character, ...triggers]);
                    }
                }
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                this.renderDirectorClassifyBar();
                this.renderQuickClassify?.();
                toast(`已写入角色：${pickedChars.map((c) => c.name).join('、')}${pickedChars.length >= 2 ? '（已启用分身防串衣）' : ''}`, 'success');
            }
        });
        } catch (err) {
            this.reportError?.(err, '打开菜单失败');
        }
    },

    openDirectorOutfitPicker(anchorEl) {
        try {
        let part = 'all';
        let query = '';
        const selected = new Set();
        const activeCharIds = (this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id)));
        const primaryChar = activeCharIds.length ? this.activeCharacter(activeCharIds[0]) : null;
        const recSet = new Set(primaryChar ? recommendedOutfitsFor(primaryChar, this.outfits || []).map((o) => o.id) : []);

        const pop = this.openDirectorPopover('pick-outfit', anchorEl, '<div class="cps-dir-picker"></div>', { wide: true });
        if (!pop) return;

        const partsHtml = `<button type="button" class="${part === 'all' ? 'is-active' : ''}" data-part="all">全部</button>` +
            OUTFIT_PARTS.map((p) => `<button type="button" class="${part === p.id ? 'is-active' : ''}" data-part="${p.id}">${htmlValue(p.label)}</button>`).join('');
        const combos = Array.isArray(this.outfitCombos) ? this.outfitCombos : [];
        const combosHtml = `
            <div class="cps-dir-combo-strip">
                <div class="cps-dir-combo-head">
                    <b>👗 服装搭配预设</b>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pick-combo-manage>管理搭配</button>
                </div>
                ${combos.length
                    ? `<div class="cps-dir-combo-chips">${combos.map((c) => `<button type="button" class="cps-dir-combo-chip" data-pick-combo-id="${htmlValue(c.id)}" title="${htmlValue(c.prompt || c.name)}"><b>${htmlValue(c.name)}</b><span>${htmlValue(truncateText(c.prompt || '', 36))}</span></button>`).join('')}</div>`
                    : '<div class="cps-dir-pick-empty cps-dir-pick-empty-sm">还没有服装搭配预设，可在「角色与衣柜 → 服装预设 → 服装搭配」或服装槽「存为 ▾」创建。</div>'}
            </div>`;
        pop.innerHTML = `
            <div class="cps-dir-picker-head">
                <b>换装 / 搭配${primaryChar ? ` · ${htmlValue(primaryChar.name)}` : ''}</b>
            </div>
            ${combosHtml}
            <div class="cps-dir-picker-parts">${partsHtml}</div>
            <input type="search" class="cps-input cps-dir-picker-search" placeholder="搜索服装名或描述…" value="${htmlValue(query)}" autocomplete="off">
            <div class="cps-dir-picker-list"></div>
            <div class="cps-dir-picker-foot">
                <span class="cps-meta cps-dir-pick-count"></span>
                <div>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pick-act="cancel">取消</button>
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-pick-act="apply">写入服装槽</button>
                </div>
            </div>`;

        const renderList = () => {
            const filtered = filterOutfits(this.outfits || [], { category: part, query });
            const sorted = [...filtered].sort((a, b) => (recSet.has(b.id) ? 1 : 0) - (recSet.has(a.id) ? 1 : 0));
            const itemsHtml = sorted.length
                ? sorted.map((o) => {
                    const isSel = selected.has(o.id);
                    const isRec = recSet.has(o.id);
                    return `<button type="button" class="cps-dir-pick-row ${isSel ? 'is-selected' : ''}" data-pick-id="${htmlValue(o.id)}">
                        <span class="cps-dir-pick-check">${isSel ? '✓' : ''}</span>
                        <div class="cps-dir-pick-meta">
                            <b>${htmlValue(o.name)}${isRec ? ' <em class="cps-dir-rec-tag">推荐</em>' : ''}</b>
                            <span>${htmlValue(outfitPartLabel(o.category))} · ${htmlValue(truncateText(outfitPromptText(o), 44))}</span>
                        </div>
                    </button>`;
                }).join('')
                : '<div class="cps-dir-pick-empty">衣柜暂无匹配服装，可前往「角色与衣柜」提取或新建。</div>';

            pop.querySelectorAll('.cps-dir-picker-parts button[data-part]').forEach((btn) => {
                btn.classList.toggle('is-active', btn.dataset.part === part);
            });
            const listEl = pop.querySelector('.cps-dir-picker-list');
            if (listEl) listEl.innerHTML = itemsHtml;
            const countEl = pop.querySelector('.cps-dir-pick-count');
            if (countEl) countEl.textContent = `已选 ${selected.size} 件（支持单选套装或多件混搭）`;
            this.repositionDirectorPopover();
        };

        renderList();
        let outfitPickTimer = 0;
        pop.addEventListener('input', (e) => {
            if (e.target.classList.contains('cps-dir-picker-search')) {
                query = e.target.value;
                clearTimeout(outfitPickTimer);
                outfitPickTimer = setTimeout(renderList, 160);
            }
        });
        pop.addEventListener('click', (e) => {
            if (e.target.closest?.('[data-pick-combo-manage]')) {
                this.closeDirectorPopover();
                this.openWardrobeOutfitComboManager?.();
                return;
            }
            const comboBtn = e.target.closest?.('[data-pick-combo-id]');
            if (comboBtn) {
                const combo = (this.outfitCombos || []).find((c) => c.id === comboBtn.dataset.pickComboId);
                if (!combo) return;
                this.closeDirectorPopover();
                if (this.directorSlots.outfitLocked) {
                    toast('服装槽已锁定，请先解锁再换装。', 'warning');
                    return;
                }
                this.pushDirectorUndoSnapshot();
                const rawPrompt = String(combo.prompt || '').trim();
                const composed = this.directorStyle() === 'moss'
                    ? normalizeMossOutfitText(stripOutfitWearingText(rawPrompt))
                    : stripOutfitWearingText(rawPrompt);
                const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
                const useAt = typeof this.useWardrobeAtWrite === 'function' ? this.useWardrobeAtWrite() : false;
                const comboWrite = useAt ? (this.presetAtToken(combo, composed) || composed) : composed;
                if (multiActor) {
                    const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
                    this.directorSlots.actors[idx].outfit = comboWrite;
                } else {
                    this.directorSlots.outfit = comboWrite;
                }
                this.directorSlots.outfitNames = [combo.name];
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                toast(`已选入服装搭配：${combo.name}`, 'success');
                return;
            }
            const partBtn = e.target.closest?.('[data-part]');
            if (partBtn) {
                part = partBtn.dataset.part;
                renderList();
                return;
            }
            const row = e.target.closest?.('[data-pick-id]');
            if (row) {
                const id = row.dataset.pickId;
                if (selected.has(id)) selected.delete(id);
                else selected.add(id);
                renderList();
                return;
            }
            const act = e.target.closest?.('[data-pick-act]')?.dataset.pickAct;
            if (act === 'cancel') {
                this.closeDirectorPopover();
                return;
            }
            if (act === 'apply') {
                const picked = [...selected]
                    .map((id) => (this.outfits || []).find((o) => o.id === id))
                    .filter(Boolean);
                this.closeDirectorPopover();
                if (!picked.length) {
                    toast('未选中任何服装。', 'info');
                    return;
                }
                if (this.directorSlots.outfitLocked) {
                    toast('服装槽已锁定，请先解锁再换装。', 'warning');
                    return;
                }
                this.pushDirectorUndoSnapshot();
                const moss = this.directorStyle() === 'moss';
                const composed = stripOutfitWearingText(composePureOutfitPrompt(picked, { moss }));
                const useAt = typeof this.useWardrobeAtWrite === 'function' ? this.useWardrobeAtWrite() : false;
                const pickedWrite = useAt
                    ? joinPromptFragments(picked.map((o) => this.presetAtToken(o, outfitPromptText(o))).filter(Boolean))
                    : '';
                const finalComposed = pickedWrite || composed;
                const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
                if (multiActor) {
                    const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
                    this.directorSlots.actors[idx].outfit = finalComposed;
                } else {
                    this.directorSlots.outfit = finalComposed;
                }
                this.directorSlots.outfitNames = picked.map((o) => o.name);
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                toast(`已写入服装槽：${picked.map((o) => o.name).join(' + ')}`, 'success');
            }
        });
        } catch (err) {
            this.reportError?.(err, '打开菜单失败');
        }
    },

    /* ---- Director Action Dispatcher ---- */

    async handleDirectorAction(action, el, event) {
        switch (action) {
            case 'director-style':
                this.setDirectorStyle(el.dataset.style || 'moss');
                return true;
            case 'director-menu-story':
                this.openDirectorMenu('story', el);
                return true;
            case 'director-menu-style-ai':
                this.openDirectorMenu('style-ai', el);
                return true;
            case 'director-menu-random':
                this.openDirectorMenu('random', el);
                return true;
            case 'director-menu-more':
                this.openDirectorMenu('more', el);
                return true;
            case 'director-slot-menu':
                this.openDirectorSlotMenu(el.dataset.slot || 'character', el);
                return true;
            case 'director-menu-at':
                this.openAtMenu(el);
                return true;
            case 'director-menu-random-outfit':
                this.openRandomOutfitPopover(el);
                return true;
            case 'director-menu-random-scene':
                this.openRandomScenePopover(el);
                return true;
            case 'director-menu-save-outfit':
                this.directorMenuSaveOutfit(el);
                return true;
            case 'director-menu-save-scene':
                this.directorMenuSaveScene(el);
                return true;
            case 'director-menu-scratch-move':
                this.directorMenuScratchMove(el);
                return true;
            case 'director-move-scratch':
                this.moveScratchToSlots({ target: 'auto' });
                return true;
            case 'director-scratch-mode': {
                const next = this.uiState().scratchMoveMode === 'replace' ? 'append' : 'replace';
                this.saveUi({ scratchMoveMode: next });
                this.renderScratchZone();
                toast(`暂存移入方式：${next === 'replace' ? '替换目标槽' : '追加到目标槽'}`, 'info');
                return true;
            }
            case 'director-scratch-remove': {
                const idx = Number(el.dataset.index);
                const list = this.scratchTags();
                if (Number.isInteger(idx) && idx >= 0 && idx < list.length) {
                    list.splice(idx, 1);
                    this.saveScratchTags(list);
                    this.updateEditorMeta();
                }
                return true;
            }
            case 'director-clear-scratch':
                this.saveScratchTags([]);
                this.updateEditorMeta();
                toast('已清空暂存 Tag 池。', 'info');
                return true;
            case 'director-bilingual-toggle':
                await this.directorBilingualToggle();
                return true;
            case 'director-bilingual-refresh':
                await this.directorBilingualTranslateFlow();
                return true;
            case 'director-bilingual-close':
                this.directorBilingualOpen = false;
                this.renderDirectorBilingual();
                return true;
            case 'director-save-full-combo':
                await this.directorSaveFullComboFlow();
                return true;
            case 'director-pick-character':
                this.openDirectorCharacterPicker(el);
                return true;
            case 'director-pick-outfit':
                this.openDirectorOutfitPicker(el);
                return true;
            case 'director-undo':
                this.directorUndo();
                return true;
            case 'director-redo':
                this.directorRedo();
                return true;
            case 'director-toggle-slot': {
                if (event?.target?.closest?.('button:not(.cps-dir-slot-title), .cps-slot-btn, .cps-connector-pill, .cps-connector-chip, input, select')) {
                    return true;
                }
                const slot = el.dataset.slot;
                if (slot && Object.prototype.hasOwnProperty.call(this.directorSlotsCollapsed, slot)) {
                    this.directorSlotsCollapsed[slot] = !this.directorSlotsCollapsed[slot];
                    this.renderDirectorBlocks();
                }
                return true;
            }
            case 'director-lock-char':
            case 'director-lock-slot': {
                const slot = el.dataset.slot || 'character';
                const key = slot === 'outfit' ? 'outfitLocked' : slot === 'scene' ? 'sceneLocked' : 'characterLocked';
                const label = slot === 'outfit' ? '服装槽' : slot === 'scene' ? '剧情槽' : '角色槽';
                this.directorSlots[key] = !this.directorSlots[key];
                this.renderDirectorBlocks();
                toast(this.directorSlots[key] ? `${label}已锁定。` : `${label}已解锁。`, 'info');
                return true;
            }
            case 'director-select-actor': {
                const idx = Number(el.dataset.actorIndex) || 0;
                this.directorSlots.activeActorIndex = idx;
                this.renderDirectorBlocks();
                return true;
            }
            case 'director-remove-actor': {
                const idx = Number(el.dataset.actorIndex);
                if (!Array.isArray(this.directorSlots.actors) || !Number.isInteger(idx) || idx < 0 || idx >= this.directorSlots.actors.length) return true;
                this.pushDirectorUndoSnapshot();
                const removed = this.directorSlots.actors[idx];
                const nextActors = this.directorSlots.actors.filter((_, i) => i !== idx);
                if (removed?.characterId) {
                    this.manualClassifyCharacterIds?.delete(String(removed.characterId));
                    this.autoClassifyCharacterIds?.delete(String(removed.characterId));
                }
                if (nextActors.length === 1) {
                    const sole = nextActors[0];
                    this.directorSlots.character = sole.character || '';
                    this.directorSlots.outfit = sole.outfit || '';
                    this.directorSlots.characterNames = sole.name ? [sole.name] : [];
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                } else if (nextActors.length === 0) {
                    this.directorSlots.character = '';
                    this.directorSlots.outfit = '';
                    this.directorSlots.characterNames = [];
                    this.directorSlots.outfitNames = [];
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                } else {
                    this.directorSlots.actors = nextActors;
                    this.directorSlots.activeActorIndex = Math.min(Number(this.directorSlots.activeActorIndex) || 0, nextActors.length - 1);
                    this.directorSlots.characterNames = nextActors.map((a) => a.name).filter(Boolean);
                }
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                return true;
            }
            case 'at-hit-edit-char': {
                const charId = String(el.dataset.charId || '').trim();
                if (charId && typeof this.openCharacterDialog === 'function') {
                    this.openCharacterDialog(charId);
                }
                return true;
            }
            case 'director-connector-menu': {
                const kind = ['character', 'scene', 'outfit'].includes(el.dataset.connector) ? el.dataset.connector : 'outfit';
                const list = kind === 'character' ? CHARACTER_CONNECTORS : (kind === 'scene' ? SCENE_CONNECTORS : OUTFIT_CONNECTORS);
                const cur = kind === 'character'
                    ? (this.directorSlots.connectorCharacter || ' and ')
                    : (kind === 'scene' ? (this.directorSlots.connectorScene || ', ') : (this.directorSlots.connectorOutfit || ', wearing '));
                const pop = this.openDirectorPopover(`conn-${kind}`, el, `
                    ${list.map((c) => `<button type="button" class="cps-dir-menu-item ${c.value === cur ? 'is-current' : ''}" data-conn-val="${htmlValue(c.value)}"><div><b>${htmlValue(c.label)}</b></div></button>`).join('')}
                    ${kind === 'scene' ? '<button type="button" class="cps-dir-menu-item" data-conn-custom><div><b>自定义连接短语…</b></div></button>' : ''}`);
                if (!pop) return true;
                pop.addEventListener('click', async (ev) => {
                    const customBtn = ev.target.closest?.('[data-conn-custom]');
                    if (customBtn) {
                        this.closeDirectorPopover();
                        const val = await promptDialog({ title: '自定义槽间连接词', placeholder: '例如：, leaning against ', confirmText: '应用' });
                        if (val !== null) {
                            this.directorSlots.connectorScene = val || ', ';
                            this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                        }
                        return;
                    }
                    const btn = ev.target.closest?.('[data-conn-val]');
                    if (!btn) return;
                    this.closeDirectorPopover();
                    if (kind === 'character') this.directorSlots.connectorCharacter = btn.dataset.connVal;
                    else if (kind === 'scene') this.directorSlots.connectorScene = btn.dataset.connVal;
                    else this.directorSlots.connectorOutfit = btn.dataset.connVal;
                    this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                });
                return true;
            }
            case 'director-clear-slot': {
                const slot = el.dataset.slot;
                if (!['character', 'outfit', 'scene'].includes(slot)) return true;
                if ((slot === 'character' && this.directorSlots.characterLocked)
                    || (slot === 'outfit' && this.directorSlots.outfitLocked)
                    || (slot === 'scene' && this.directorSlots.sceneLocked)) {
                    toast('该槽位已锁定，请先解锁再清空。', 'warning');
                    return true;
                }
                this.pushDirectorUndoSnapshot();
                const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
                if (slot === 'character') {
                    this.directorSlots.character = '';
                    this.directorSlots.characterNames = [];
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                    this.manualClassifyCharacterIds = new Set();
                } else if (slot === 'outfit') {
                    if (multiActor) {
                        const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
                        this.directorSlots.actors[idx].outfit = '';
                    }
                    this.directorSlots.outfit = '';
                    this.directorSlots.outfitNames = [];
                } else if (slot === 'scene') {
                    this.directorSlots.scene = '';
                    this.directorSlots.activeTweaks = [];
                }
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                return true;
            }
            case 'director-toggle-tweaks':
                this.directorTweaksOpen = !this.directorTweaksOpen;
                this.renderDirectorBlocks();
                return true;
            case 'director-toggle-tweak':
                this.toggleDirectorTweak(el.dataset.tweak);
                return true;
            case 'director-ai-split':
                await this.directorAiSplit();
                return true;
            case 'director-merge-scene':
                await this.directorMergeSceneFlow();
                return true;
            case 'director-random-outfit':
                this.directorRandomOutfitFlow();
                return true;
            case 'director-random-outfit-tag': {
                const pop = this.openDirectorPopover('rand-outfit-tag', el, `
                    <button type="button" class="cps-dir-menu-item" data-rot="normal"><div><b>普通服饰池（服饰分类）</b><span>从标签库服饰分类随机抽 2 个</span></div></button>
                    <button type="button" class="cps-dir-menu-item" data-rot="gufeng"><div><b>古风汉服池（汉服分类）</b><span>从标签库汉服分类随机抽 2 个</span></div></button>`);
                if (pop) {
                    pop.addEventListener('click', (ev) => {
                        const btn = ev.target.closest?.('[data-rot]');
                        if (!btn) return;
                        this.closeDirectorPopover();
                        this.directorRandomOutfitFromTagsFlow(btn.dataset.rot === 'gufeng');
                    });
                }
                return true;
            }
            case 'director-random-scene-pool':
                this.directorRandomSceneFromPoolFlow();
                return true;
            case 'director-save-scene-preset':
                await this.directorSaveScenePresetFlow();
                return true;
            case 'director-pick-scene-preset':
                await this.directorPickScenePresetFlow(el);
                return true;
            case 'toggle-at-replace':
                if (this.isMobileViewport() && el?.closest?.('.cps-director-toolbar')) {
                    this.openAtMenu(el);
                    return true;
                }
                this.saveUi({ atReplaceEnabled: this.uiState().atReplaceEnabled === false });
                this.renderAtHitBar();
                toast(this.uiState().atReplaceEnabled !== false ? '已开启 @关键词后台自动展开。' : '已暂停 @关键词后台展开。', 'info');
                return true;
            case 'open-at-keywords':
                this.openAtKeywordsModal(el);
                return true;
            case 'at-hit-popover':
                this.openAtHitPopover(el.dataset.atAlias, el);
                return true;
            case 'director-save-character':
                await this.directorSaveCharacterFlow();
                return true;
            case 'director-save-outfit':
                await this.directorSaveOutfitFlow();
                return true;
            case 'director-input-mode':
                this.saveUi({ directorInputMode: el.dataset.mode === 'rewrite' ? 'rewrite' : 'translate' });
                this.updateDirectorInputModeUI();
                return true;
            case 'director-input-mode-cycle': {
                const next = this.uiState().directorInputMode === 'rewrite' ? 'translate' : 'rewrite';
                this.saveUi({ directorInputMode: next });
                this.updateDirectorInputModeUI();
                return true;
            }
            case 'director-zh-overview':
                await this.directorZhOverviewFlow();
                return true;
            case 'director-close-overview':
                this.directorZhOverviewOpen = false;
                this.renderDirectorSmartFooter();
                return true;
            case 'director-toggle-solo':
                this.saveUi({ directorSoloLock: !this.uiState().directorSoloLock });
                this.renderDirectorSmartFooter();
                toast(this.uiState().directorSoloLock ? '已开启单人锁 (Solo)：出图组装时自动注入单人锚点。' : '已关闭单人锁。', 'info');
                return true;
            case 'director-preview-final':
                this.openFinalPromptPreview();
                return true;
            default:
                return false;
        }
    },

    async bookmarkSeedFlow({ seed, profileName = '', size = '', label = '' } = {}) {
        const clean = normalizeFixedSeed(seed);
        if (!clean) {
            toast('没有有效的非负整数种子可收藏。', 'warning');
            return null;
        }
        let note = String(label || '').trim();
        if (!note) {
            const entered = await promptDialog({
                title: '收藏种子',
                message: `为种子 ${clean} 填写一个简短备注（可选，例如：清透日系光影）。`,
                placeholder: `种子 ${clean.slice(0, 8)}`,
                defaultValue: '',
                confirmText: '收藏',
            });
            if (entered === null) return null;
            note = String(entered || '').trim();
        }
        const activeProf = this.currentProfile?.();
        const profName = profileName || activeProf?.name || '';
        const sizeStr = size || (activeProf?.gen?.width && activeProf?.gen?.height ? `${activeProf.gen.width}×${activeProf.gen.height}` : '');
        const entry = addSeedBookmark({ seed: clean, label: note, profileName: profName, size: sizeStr });
        if (entry) {
            this.renderQuickParamsBar?.();
            toast(`已收藏种子 ${clean}${entry.label ? `（${entry.label}）` : ''}。`, 'success');
        }
        return entry;
    },

    openSeedPopover(anchorEl) {
        const renderContent = () => {
            const ui = this.uiState();
            const mode = normalizeSeedMode(ui.seedMode, Boolean(ui.lockLastSeed));
            const lastSeed = Number.isInteger(Number(ui.lastSeed)) && Number(ui.lastSeed) >= 0 ? String(ui.lastSeed) : '';
            const fixedSeed = normalizeFixedSeed(ui.fixedSeed);
            const bookmarks = getSeedBookmarks();
            return `
                <div class="cps-seed-pop">
                    <div class="cps-seed-pop-head">
                        <b>种子管理与收藏夹</b>
                        <span class="cps-meta">${lastSeed ? `上次：${htmlValue(lastSeed)}` : '尚无上次出图种子'}</span>
                    </div>
                    <div class="cps-seed-mode-seg" role="tablist" aria-label="种子模式">
                        <button type="button" class="cps-seed-mode-btn ${mode === 'random' ? 'is-active' : ''}" data-seed-mode="random">🎲 随机 (-1)</button>
                        <button type="button" class="cps-seed-mode-btn ${mode === 'lock_last' ? 'is-active' : ''}" data-seed-mode="lock_last">🔒 锁定上次</button>
                        <button type="button" class="cps-seed-mode-btn ${mode === 'fixed' ? 'is-active' : ''}" data-seed-mode="fixed">📌 固定种子</button>
                    </div>
                    <div class="cps-seed-input-row">
                        <input type="text" inputmode="numeric" class="cps-input cps-input-sm" data-seed-input value="${htmlValue(fixedSeed)}" placeholder="输入非负整数固定种子...">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-seed-step="-1" title="种子减 1">−1</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-seed-step="1" title="种子加 1">+1</button>
                    </div>
                    <div class="cps-seed-quick-row">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-seed-act="fill-last" ${lastSeed ? '' : 'disabled'}>填入上次</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-seed-act="copy"><i class="fa-solid fa-copy"></i>复制</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-seed-act="bookmark"><i class="fa-solid fa-star"></i>收藏此种子</button>
                    </div>
                    <div class="cps-seed-bookmarks-wrap">
                        <div class="cps-seed-bookmarks-head">
                            <span>种子收藏夹（${bookmarks.length}/100）</span>
                        </div>
                        ${bookmarks.length ? `<div class="cps-seed-bookmarks-list">${bookmarks.map((bm) => `
                            <div class="cps-seed-bm-item" data-bm-id="${htmlValue(bm.id)}">
                                <div class="cps-seed-bm-info">
                                    <b>${htmlValue(bm.label || `种子 ${bm.seed.slice(0, 8)}`)}</b>
                                    <span class="cps-meta"><code>${htmlValue(bm.seed)}</code>${bm.profileName ? ` · ${htmlValue(bm.profileName)}` : ''}${bm.size ? ` · ${htmlValue(bm.size)}` : ''}</span>
                                </div>
                                <div class="cps-seed-bm-ops">
                                    <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-bm-act="use" data-bm-id="${htmlValue(bm.id)}" title="固定使用此种子">📌 使用</button>
                                    <button type="button" class="cps-icon-btn cps-icon-btn-xs" data-bm-act="copy" data-bm-id="${htmlValue(bm.id)}" title="复制种子"><i class="fa-solid fa-copy"></i></button>
                                    <button type="button" class="cps-icon-btn cps-icon-btn-xs" data-bm-act="rename" data-bm-id="${htmlValue(bm.id)}" title="重命名"><i class="fa-solid fa-pen"></i></button>
                                    <button type="button" class="cps-icon-btn cps-icon-btn-xs" data-bm-act="delete" data-bm-id="${htmlValue(bm.id)}" title="删除"><i class="fa-solid fa-trash"></i></button>
                                </div>
                            </div>`).join('')}</div>` : '<div class="cps-meta cps-seed-bm-empty">还没有收藏种子。遇到满意的光影或构图时点「★ 收藏」即可收入这里。</div>'}
                    </div>
                </div>`;
        };
        const pop = this.openDirectorPopover('seed-manager', anchorEl, renderContent(), { wide: true });
        if (!pop) return;
        const refresh = () => {
            pop.innerHTML = renderContent();
            this.renderQuickParamsBar?.();
        };
        const getEffectiveInputSeed = () => {
            const inp = pop.querySelector('[data-seed-input]');
            const typed = normalizeFixedSeed(inp?.value);
            if (typed) return typed;
            const ui = this.uiState();
            return normalizeFixedSeed(ui.fixedSeed) || (Number.isInteger(Number(ui.lastSeed)) && Number(ui.lastSeed) >= 0 ? String(ui.lastSeed) : '');
        };
        pop.addEventListener('input', (ev) => {
            const inp = ev.target?.closest?.('[data-seed-input]');
            if (!inp) return;
            const clean = normalizeFixedSeed(inp.value);
            if (clean) {
                this.saveUi({ fixedSeed: clean, seedMode: 'fixed', lockLastSeed: false });
                this.renderQuickParamsBar?.();
            } else if (!String(inp.value || '').trim()) {
                this.saveUi({ fixedSeed: '' });
                this.renderQuickParamsBar?.();
            }
        });
        pop.addEventListener('click', async (ev) => {
            const modeBtn = ev.target?.closest?.('[data-seed-mode]');
            if (modeBtn) {
                const nextMode = normalizeSeedMode(modeBtn.dataset.seedMode, false);
                this.saveUi({ seedMode: nextMode, lockLastSeed: nextMode === 'lock_last' });
                refresh();
                return;
            }
            const stepBtn = ev.target?.closest?.('[data-seed-step]');
            if (stepBtn) {
                const delta = Number(stepBtn.dataset.seedStep) || 0;
                const cur = getEffectiveInputSeed();
                const base = cur ? Number(cur) : 0;
                const next = Math.max(0, base + delta);
                this.saveUi({ fixedSeed: String(next), seedMode: 'fixed', lockLastSeed: false });
                refresh();
                return;
            }
            const actBtn = ev.target?.closest?.('[data-seed-act]');
            if (actBtn) {
                const act = actBtn.dataset.seedAct;
                if (act === 'fill-last') {
                    const last = this.uiState().lastSeed;
                    if (Number.isInteger(Number(last)) && Number(last) >= 0) {
                        this.saveUi({ fixedSeed: String(last), seedMode: 'fixed', lockLastSeed: false });
                        refresh();
                    }
                } else if (act === 'copy') {
                    const s = getEffectiveInputSeed();
                    if (!s) { toast('当前没有可复制的种子。', 'info'); return; }
                    await copyText(s);
                    toast(`已复制种子 ${s}。`, 'success');
                } else if (act === 'bookmark') {
                    const s = getEffectiveInputSeed();
                    if (!s) { toast('请先输入一个有效种子或先出图一次。', 'info'); return; }
                    await this.bookmarkSeedFlow({ seed: s });
                    refresh();
                }
                return;
            }
            const bmBtn = ev.target?.closest?.('[data-bm-act]');
            if (bmBtn) {
                const act = bmBtn.dataset.bmAct;
                const id = bmBtn.dataset.bmId;
                const bm = getSeedBookmarks().find((item) => item.id === id);
                if (!bm) return;
                if (act === 'use') {
                    this.saveUi({ seedMode: 'fixed', fixedSeed: bm.seed, lockLastSeed: false });
                    this.renderQuickParamsBar?.();
                    this.closeDirectorPopover();
                    toast(`已固定种子 ${bm.seed}（${bm.label}）。`, 'success');
                } else if (act === 'copy') {
                    await copyText(bm.seed);
                    toast(`已复制种子 ${bm.seed}。`, 'success');
                } else if (act === 'rename') {
                    const nextLabel = await promptDialog({
                        title: '重命名种子收藏',
                        message: `修改种子 ${bm.seed} 的备注名称：`,
                        defaultValue: bm.label || '',
                        confirmText: '保存',
                    });
                    if (nextLabel !== null) {
                        renameSeedBookmark(id, nextLabel);
                        refresh();
                    }
                } else if (act === 'delete') {
                    removeSeedBookmark(id);
                    refresh();
                }
            }
        });
    },
};
