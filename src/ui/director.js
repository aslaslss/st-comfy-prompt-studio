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
    makeId,
} from '../profileManager.js';
import {
    saveCharacter,
    saveOutfit,
    getScenePresets,
    saveScenePreset,
    deleteScenePreset,
} from '../db.js';
import {
    collectAtEntries,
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
import { findOutfitDuplicate, extractJsonObject } from '../extractPrompts.js';
import { toast, confirmDialog, promptDialog, copyText } from '../uiKit.js';
import { htmlValue, truncateText, isCjk } from './helpers.js';
import {
    DIRECTOR_STYLES,
    DIRECTOR_TWEAKS,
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
    pickRandomOutfitFromTags,
    pickRandomSceneFromTags,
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
        this.directorUndoStack = createUndoStack(15);
        this.directorSlots = {
            character: '',
            outfit: '',
            scene: '',
            characterLocked: false,
            outfitLocked: false,
            sceneLocked: false,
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
        this.directorPopoverEl = null;
        this.directorPopoverKind = '';
        this._directorSyncing = false;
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
                connectorOutfit: String(this.directorSlots.connectorOutfit || ', wearing '),
                connectorScene: String(this.directorSlots.connectorScene || ', '),
                characterNames: [...(this.directorSlots.characterNames || [])],
                outfitNames: [...(this.directorSlots.outfitNames || [])],
                activeTweaks: [...(this.directorSlots.activeTweaks || [])],
                actors: (this.directorSlots.actors || []).map((a) => ({ ...a })),
                activeActorIndex: Number(this.directorSlots.activeActorIndex) || 0,
            },
            classifyIds: [...(this.pendingClassifyCharacterIds || [])],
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
            connectorOutfit: String(snapshot.slots?.connectorOutfit || ', wearing '),
            connectorScene: String(snapshot.slots?.connectorScene || ', '),
            characterNames: [...(snapshot.slots?.characterNames || [])],
            outfitNames: [...(snapshot.slots?.outfitNames || [])],
            activeTweaks: [...(snapshot.slots?.activeTweaks || [])],
            actors: (snapshot.slots?.actors || []).map((a) => ({ ...a })),
            activeActorIndex: Number(snapshot.slots?.activeActorIndex) || 0,
        };
        this.pendingClassifyCharacterIds = [...(snapshot.classifyIds || [])];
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

    syncDirectorSlotsFromText(text, { force = false } = {}) {
        if (this._directorSyncing) return;
        const split = splitPromptToDirectorSlots(text, { style: this.directorStyle() });
        if (!this.directorSlots.characterLocked || force) {
            this.directorSlots.character = split.character;
        }
        this.directorSlots.outfit = split.outfit;
        this.directorSlots.scene = split.scene;
    },

    syncEditorFromDirectorSlots({ pushUndo = false, renderBlocks = false } = {}) {
        if (pushUndo) this.pushDirectorUndoSnapshot();
        const actors = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2
            ? this.directorSlots.actors
            : null;
        const composed = composeDirectorPrompt({
            character: this.directorSlots.character,
            outfit: this.directorSlots.outfit,
            scene: this.directorSlots.scene,
            style: this.directorStyle(),
            activeTweaks: this.directorSlots.activeTweaks,
            connectorOutfit: this.directorSlots.connectorOutfit || ', wearing ',
            connectorScene: this.directorSlots.connectorScene || ', ',
            actors,
        });
        this._directorSyncing = true;
        try {
            this.setEditorText(composed, { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        if (renderBlocks) this.renderDirectorBlocks();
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
        const ui = this.uiState();

        const multiActor = Array.isArray(s.actors) && s.actors.length >= 2;
        const activeIdx = multiActor ? Math.max(0, Math.min(s.actors.length - 1, Number(s.activeActorIndex) || 0)) : 0;
        const currentActor = multiActor ? s.actors[activeIdx] : null;
        const displayChar = multiActor ? (currentActor?.character || '') : (s.character || '');
        const displayOutfit = multiActor ? (currentActor?.outfit || '') : (s.outfit || '');

        const actorTabsHtml = multiActor
            ? `<div class="cps-dir-actor-tabs" role="tablist" aria-label="多人分身防串衣">
                ${s.actors.map((a, idx) => `<button type="button" class="cps-dir-actor-tab ${idx === activeIdx ? 'is-active' : ''}" data-action="director-select-actor" data-actor-index="${idx}">${htmlValue(a.name || `人物 ${idx + 1}`)}</button>`).join('')}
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
        const connOutfitVal = s.connectorOutfit || ', wearing ';
        const connSceneVal = s.connectorScene || ', ';
        const connOutfitLabel = OUTFIT_CONNECTORS.find((c) => c.value === connOutfitVal)?.label || connOutfitVal;
        const connSceneLabel = SCENE_CONNECTORS.find((c) => c.value === connSceneVal)?.label || connSceneVal;

        const connOutfitHtml = isMoss ? `
            <div class="cps-slot-connector ${hasChar && hasOutfit ? '' : 'is-dim'}">
                <button type="button" class="cps-connector-pill" data-action="director-connector-menu" data-connector="outfit" title="MOSS 槽间连接词（不污染输入框原文）">
                    <span>${htmlValue(connOutfitLabel)}</span><i class="fa-solid fa-caret-down"></i>
                </button>
            </div>` : '';

        const connSceneHtml = isMoss ? `
            <div class="cps-slot-connector ${(hasChar || hasOutfit) && hasScene ? '' : 'is-dim'}">
                <button type="button" class="cps-connector-pill" data-action="director-connector-menu" data-connector="scene" title="MOSS 槽间连接词（不污染输入框原文）">
                    <span>${htmlValue(connSceneLabel)}</span><i class="fa-solid fa-caret-down"></i>
                </button>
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
                        <b>${multiActor ? `角色槽 · ${htmlValue(currentActor?.name || '')}` : '角色槽'}</b>
                        <span class="cps-slot-badges">${charBadges}</span>
                    </button>
                    <div class="cps-dir-slot-actions">
                        <button type="button" class="cps-slot-btn ${s.characterLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="character" title="${s.characterLocked ? '已锁定：随机/换装/只补场景不会修改角色槽' : '锁定角色槽'}">
                            <i class="fa-solid ${s.characterLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>${s.characterLocked ? '已锁' : '锁定'}
                        </button>
                        <button type="button" class="cps-slot-btn" data-action="director-pick-character">换人</button>
                        <button type="button" class="cps-slot-btn" data-action="director-save-character">存为角色</button>
                        <button type="button" class="cps-slot-btn" data-action="director-clear-slot" data-slot="character">清空</button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.character ? 'hidden' : ''}>
                    <textarea id="cps-slot-character" class="cps-input cps-slot-textarea" rows="2" placeholder="人物外貌、发型、瞳色、气质，或输入 @角色名 自动联想" ${s.characterLocked ? 'readonly' : ''}>${htmlValue(displayChar)}</textarea>
                </div>
            </div>
            ${connOutfitHtml}

            <div class="cps-dir-slot cps-dir-slot-outfit ${s.outfitLocked ? 'is-locked' : ''} ${col.outfit ? 'is-collapsed' : ''}" data-slot="outfit">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="outfit">
                        <i class="fa-solid fa-shirt" aria-hidden="true"></i>
                        <b>${multiActor ? `服装槽 · ${htmlValue(currentActor?.name || '')}` : '服装槽'}</b>
                        <span class="cps-slot-badges">${outfitBadges}</span>
                    </button>
                    <div class="cps-dir-slot-actions">
                        <button type="button" class="cps-slot-btn ${s.outfitLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="outfit" title="锁定服装槽（随机时跳过）">
                            <i class="fa-solid ${s.outfitLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>${s.outfitLocked ? '已锁' : '锁定'}
                        </button>
                        <button type="button" class="cps-slot-btn" data-action="director-pick-outfit">换装</button>
                        <button type="button" class="cps-slot-btn" data-action="director-random-outfit">随机换装</button>
                        <button type="button" class="cps-slot-btn" data-action="director-random-outfit-tag" title="从标签库「服饰 / 汉服」分类抽取随机穿搭">Tag抽服饰</button>
                        <button type="button" class="cps-slot-btn" data-action="director-save-outfit">存为衣柜</button>
                        <button type="button" class="cps-slot-btn" data-action="director-clear-slot" data-slot="outfit">清空</button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.outfit ? 'hidden' : ''}>
                    <textarea id="cps-slot-outfit" class="cps-input cps-slot-textarea" rows="2" placeholder="纯服装与配饰描述，不需要写 wearing（拼接 MOSS 时会自动衔接）" ${s.outfitLocked ? 'readonly' : ''}>${htmlValue(displayOutfit)}</textarea>
                </div>
            </div>
            ${connSceneHtml}

            <div class="cps-dir-slot cps-dir-slot-scene ${s.sceneLocked ? 'is-locked' : ''} ${col.scene ? 'is-collapsed' : ''}" data-slot="scene">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="scene">
                        <i class="fa-solid fa-clapperboard" aria-hidden="true"></i>
                        <b>剧情 / 动作 / 场景槽</b>
                        <span class="cps-slot-hint">支持定向随机、散词融句与片场预设</span>
                    </button>
                    <div class="cps-dir-slot-actions">
                        <button type="button" class="cps-slot-btn ${s.sceneLocked ? 'is-active' : ''}" data-action="director-lock-slot" data-slot="scene" title="锁定剧情槽（随机时跳过）">
                            <i class="fa-solid ${s.sceneLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>${s.sceneLocked ? '已锁' : '锁定'}
                        </button>
                        <button type="button" class="cps-slot-btn" data-action="director-random-scene-pool" title="仅从表情动作/画面/环境/场景/物品/镜头 6 类随机抽取（屏蔽人物与大词库）">🎲 随机场景</button>
                        <button type="button" class="cps-slot-btn" data-action="director-merge-scene" title="用 AI 将剧情槽散词融合为流畅 MOSS 画面句（不动角色与服装）">✨ 散词融句</button>
                        <button type="button" class="cps-slot-btn" data-action="director-pick-scene-preset">换片场</button>
                        <button type="button" class="cps-slot-btn" data-action="director-save-scene-preset">存为片场</button>
                        <button type="button" class="cps-slot-btn ${this.directorTweaksOpen ? 'is-active' : ''}" data-action="director-toggle-tweaks">
                            <i class="fa-solid fa-sliders" aria-hidden="true"></i>微调${activeTweakSet.size ? ` (${activeTweakSet.size})` : ''}
                        </button>
                        <button type="button" class="cps-slot-btn" data-action="director-clear-slot" data-slot="scene">清空</button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.scene ? 'hidden' : ''}>
                    <div class="cps-dir-scene-rand-opts">
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-bind="ui.sceneRandomMagic" data-bind-type="boolean" ${ui.sceneRandomMagic ? 'checked' : ''}><span>含魔法系</span></label>
                        <label class="cps-check cps-check-compact"><input type="checkbox" data-bind="ui.sceneRandomNsfw" data-bind-type="boolean" ${ui.sceneRandomNsfw ? 'checked' : ''}><span>含 NSFW</span></label>
                    </div>
                    <div class="cps-dir-tweaks-bar" ${this.directorTweaksOpen ? '' : 'hidden'}>${tweaksHtml}</div>
                    <textarea id="cps-slot-scene" class="cps-input cps-slot-textarea" rows="2" placeholder="姿势、表情、剧情动作、构图景别、光影与环境背景（支持 @快捷词）" ${s.sceneLocked ? 'readonly' : ''}>${htmlValue(s.scene)}</textarea>
                </div>
            </div>`;
    },

    onDirectorSlotInput(slot, value) {
        if (!['character', 'outfit', 'scene'].includes(slot)) return;
        if (slot === 'character' && this.directorSlots.characterLocked) return;
        if (slot === 'outfit' && this.directorSlots.outfitLocked) return;
        if (slot === 'scene' && this.directorSlots.sceneLocked) return;
        const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
        if (multiActor && (slot === 'character' || slot === 'outfit')) {
            const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            this.directorSlots.actors[idx][slot] = value;
        } else {
            this.directorSlots[slot] = value;
            if (slot === 'character' && !value.trim()) this.directorSlots.characterNames = [];
            if (slot === 'outfit' && !value.trim()) this.directorSlots.outfitNames = [];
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
        if (!nlBar) return;

        if (glossarySummary) this._lastGlossarySummary = glossarySummary;
        const summary = glossarySummary || this._lastGlossarySummary || null;

        const useNl = shouldShowNaturalLanguageBar({
            text: this.editorText,
            style: this.directorStyle(),
            glossarySummary: summary,
        });
        if (glossary) glossary.hidden = useNl;
        nlBar.hidden = !useNl;
        if (!useNl) return;

        const ui = this.uiState();
        const charCount = (this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))).length;
        const isMulti = charCount >= 2;
        const soloOn = Boolean(ui.directorSoloLock) && !isMulti;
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

        const overviewHtml = this.directorZhOverviewOpen && this.directorZhOverview
            ? `<div class="cps-nl-overview">
                <div class="cps-nl-overview-head">
                    <span><i class="fa-solid fa-globe" aria-hidden="true"></i>中文画面速览</span>
                    <button type="button" class="cps-slot-btn" data-action="director-close-overview">收起</button>
                </div>
                <p>${htmlValue(this.directorZhOverview)}</p>
            </div>`
            : '';

        nlBar.innerHTML = `
            <div class="cps-nl-row">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="director-zh-overview" title="调用全局 AI 将当前英文提示词翻译为简洁中文速览">
                    <i class="fa-solid fa-globe" aria-hidden="true"></i>一键中文速览
                </button>
                ${isMulti
                    ? `<span class="cps-nl-solo-pill is-multi" title="已选 ${charCount} 位角色，自动暂免单人锁"><i class="fa-solid fa-users" aria-hidden="true"></i>多人模式 (${charCount}人)</span>`
                    : `<button type="button" class="cps-nl-solo-pill ${soloOn ? 'is-active' : ''}" data-action="director-toggle-solo" aria-pressed="${soloOn ? 'true' : 'false'}" title="针对无负面词工作流：出图最终组装时自动补充单人锚点，不污染编辑区">
                        <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>单人锁 (Solo)${soloOn ? ' · 已开' : ''}
                    </button>`}
                ${warningHtml}
            </div>
            ${overviewHtml}`;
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
        const prompts = buildDirectorSplitPrompts({ text, style: this.directorStyle() });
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
        const result = await this.withBusy('读取剧情补充动作与场景', () => generateStoryPrompt({
            chatCount,
            style,
            characters: this.characters.slice(0, 40),
            outfits: this.outfits.slice(0, 40),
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

    directorRandomOutfitFlow() {
        if (this.directorSlots.outfitLocked) {
            toast('服装槽已锁定，跳过随机换装。', 'info');
            return;
        }
        if (!this.outfits.length) {
            toast('衣柜还没有服装预设，请先添加或提取服装。', 'info');
            return;
        }
        const pick = this.outfits[Math.floor(Math.random() * this.outfits.length)];
        this.pushDirectorUndoSnapshot();
        const text = stripOutfitWearingText(outfitPromptText(pick));
        const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
        if (multiActor) {
            const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            this.directorSlots.actors[idx].outfit = text;
        } else {
            this.directorSlots.outfit = text;
        }
        this.directorSlots.outfitNames = [pick.name || '随机服装'];
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已随机换装：${pick.name}（未动角色槽）`, 'success');
    },

    directorRandomOutfitFromTagsFlow(gufeng = false) {
        if (this.directorSlots.outfitLocked) {
            toast('服装槽已锁定，跳过随机抽服饰。', 'info');
            return;
        }
        const picked = pickRandomOutfitFromTags(this.tags || [], this.categories || [], {
            style: this.directorStyle(),
            gufeng,
            count: 2,
        });
        if (!picked.length) {
            toast(`标签库中未找到「${gufeng ? '汉服' : '服饰'}」分类标签，请先导入词库。`, 'info');
            return;
        }
        this.pushDirectorUndoSnapshot();
        const text = picked.join(', ');
        const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
        if (multiActor) {
            const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
            this.directorSlots.actors[idx].outfit = text;
        } else {
            this.directorSlots.outfit = text;
        }
        this.directorSlots.outfitNames = [gufeng ? '随机汉服 Tag' : '随机服饰 Tag'];
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已从 Tag 池抽取服饰：${text}`, 'success');
    },

    directorRandomSceneFromPoolFlow() {
        if (this.directorSlots.sceneLocked) {
            toast('剧情槽已锁定，跳过随机场景。', 'info');
            return;
        }
        const ui = this.uiState();
        const picked = pickRandomSceneFromTags(this.tags || [], this.categories || [], {
            style: this.directorStyle(),
            count: 4,
            allowMagic: Boolean(ui.sceneRandomMagic),
            allowNsfw: Boolean(ui.sceneRandomNsfw),
        });
        if (!picked.length) {
            this.directorRandomSceneFlow();
            return;
        }
        this.pushDirectorUndoSnapshot();
        this.directorSlots.scene = picked.join(', ');
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已定向随机场景（6 类安全池）：${picked.join(', ')}`, 'success');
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

    /* ---- Scene Presets (片场预设) ---- */

    async directorSaveScenePresetFlow() {
        const scene = String(this.directorSlots.scene || '').trim();
        if (!scene) {
            toast('剧情/动作/场景槽为空，先填写内容再存为片场。', 'info');
            return;
        }
        const name = await promptDialog({
            title: '存为片场预设',
            message: '保存当前剧情槽文本、槽间连接词与微调胶囊，方便一键切换不同片场。',
            placeholder: '例如：雨夜车站回眸',
            confirmText: '保存片场',
        });
        if (!name || !name.trim()) return;
        const saved = await saveScenePreset({
            name: name.trim(),
            scene,
            connectorScene: this.directorSlots.connectorScene || ', ',
            tweaks: [...(this.directorSlots.activeTweaks || [])],
        });
        toast(`已保存片场预设「${saved.name}」。`, 'success');
    },

    async directorPickScenePresetFlow(anchorEl) {
        const list = await getScenePresets().catch(() => []);
        const itemsHtml = list.length
            ? list.map((p) => `
                <div class="cps-dir-pick-row" data-scene-preset-id="${htmlValue(p.id)}">
                    <div class="cps-dir-pick-meta">
                        <b>${htmlValue(p.name)}</b>
                        <span>${htmlValue(truncateText(p.scene, 56))}</span>
                    </div>
                    <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-scene-preset-del="${htmlValue(p.id)}" title="删除片场">×</button>
                </div>`).join('')
            : '<div class="cps-dir-pick-empty">还没有保存过片场预设，点击「存为片场」创建。</div>';
        const pop = this.openDirectorPopover('scene-preset', anchorEl, `
            <div class="cps-dir-picker-head"><b>切换片场预设</b></div>
            <div class="cps-dir-picker-list">${itemsHtml}</div>`, { wide: true });
        if (!pop) return;
        pop.addEventListener('click', async (e) => {
            const delBtn = e.target.closest?.('[data-scene-preset-del]');
            if (delBtn) {
                e.stopPropagation();
                await deleteScenePreset(delBtn.dataset.scenePresetDel).catch(() => {});
                this.closeDirectorPopover();
                toast('已删除片场预设。', 'info');
                return;
            }
            const row = e.target.closest?.('[data-scene-preset-id]');
            if (!row) return;
            const preset = list.find((p) => p.id === row.dataset.scenePresetId);
            if (!preset) return;
            this.closeDirectorPopover();
            if (this.directorSlots.sceneLocked) {
                toast('剧情槽已锁定，请先解锁再切换片场。', 'warning');
                return;
            }
            this.pushDirectorUndoSnapshot();
            this.directorSlots.scene = preset.scene || '';
            this.directorSlots.connectorScene = preset.connectorScene || ', ';
            this.directorSlots.activeTweaks = [...(preset.tweaks || [])];
            this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
            toast(`已切换片场：${preset.name}`, 'success');
        });
    },

    /* ---- @Keyword Hit Bar, Edit Popover & Manager Modal ---- */

    getAtEntries() {
        return collectAtEntries({
            characters: this.characters || [],
            outfits: this.outfits || [],
            customKeywords: getCustomKeywords(),
            currentCardKey: this.currentStCardKey?.() || '',
        });
    },

    resolveEditorPromptWithAt(rawText) {
        const enabled = this.uiState().atReplaceEnabled !== false;
        const entries = this.getAtEntries();
        return expandAtKeywords(rawText, entries, {
            enabled,
            tempOverrides: this.atTempOverrides || {},
        });
    },

    renderAtHitBar() {
        const bar = this.root?.querySelector('#cps-at-hit-bar');
        if (!bar) return;
        const enabled = this.uiState().atReplaceEnabled !== false;
        const toggleBtn = this.root?.querySelector('#cps-at-replace-toggle');
        if (toggleBtn) {
            toggleBtn.classList.toggle('is-active', enabled);
            toggleBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        }
        const matches = findAtMatches(this.editorText || '', this.getAtEntries());
        if (!matches.length) {
            bar.hidden = true;
            bar.innerHTML = '';
            return;
        }
        const seen = new Set();
        const unique = [];
        for (const m of matches) {
            if (seen.has(m.entry.aliasLower)) continue;
            seen.add(m.entry.aliasLower);
            unique.push(m);
        }
        bar.hidden = false;
        bar.innerHTML = `
            <span class="cps-meta">${enabled ? '后台自动展开' : '已暂停展开'}：</span>
            ${unique.map((m) => {
                const ov = this.atTempOverrides?.[m.entry.aliasLower] !== undefined;
                return `<button type="button" class="cps-at-chip ${ov ? 'is-overridden' : ''}" data-action="at-hit-popover" data-at-alias="${htmlValue(m.entry.alias)}" title="点击查看或编辑替换内容">
                    <span>🔗 @${htmlValue(m.entry.alias)}</span>
                    <span class="cps-meta">→ ${htmlValue(m.entry.categoryLabel)}${ov ? ' (临时覆盖)' : ''}</span>
                </button>`;
            }).join('')}`;
    },

    openAtHitPopover(alias, anchorEl) {
        const entries = this.getAtEntries();
        const entry = entries.find((e) => e.aliasLower === String(alias || '').toLowerCase());
        if (!entry) return;
        const currentVal = this.atTempOverrides?.[entry.aliasLower] ?? entry.replacement;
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
            this.closeDirectorPopover();
            if (act === 'temp') {
                this.atTempOverrides[entry.aliasLower] = val;
                this.renderAtHitBar();
                toast(`已设置 @${entry.alias} 本次临时覆盖。`, 'success');
            } else if (act === 'save') {
                delete this.atTempOverrides[entry.aliasLower];
                if (entry.kind === 'character' && entry.sourceObj) {
                    await saveCharacter(normalizeCharacter({ ...entry.sourceObj, appearance: val, updatedAt: new Date().toISOString() }));
                    await this.reloadWardrobeData?.();
                } else if (entry.kind === 'outfit' && entry.sourceObj) {
                    await saveOutfit(normalizeOutfit({ ...entry.sourceObj, prompt: val, updatedAt: new Date().toISOString() }));
                    await this.reloadWardrobeData?.();
                } else if (entry.kind === 'custom') {
                    const list = getCustomKeywords().map((k) => (k.alias.toLowerCase() === entry.aliasLower ? { ...k, replacement: val } : k));
                    saveCustomKeywords(list);
                }
                this.renderAtHitBar();
                toast(`已将 @${entry.alias} 写回词库。`, 'success');
            } else if (act === 'expand') {
                this.pushDirectorUndoSnapshot();
                const exp = expandAtKeywords(this.editorText || '', [entry], { enabled: true, tempOverrides: { [entry.aliasLower]: val } });
                this.setEditorText(exp.text, { skipUndo: true });
                this.renderDirectorBlocks();
                this.renderAtHitBar();
                toast(`已将 @${entry.alias} 展开为完整提示词。`, 'success');
            }
        });
    },

    openAtKeywordsModal() {
        const renderBody = () => {
            const list = getCustomKeywords();
            const rows = list.length
                ? list.map((k) => `
                    <div class="cps-at-kw-row" data-kw-id="${htmlValue(k.id)}">
                        <b>@${htmlValue(k.alias)}</b>
                        <span class="cps-meta">${htmlValue(truncateText(k.replacement, 60))}</span>
                        <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-kw-del="${htmlValue(k.id)}" title="删除">×</button>
                    </div>`).join('')
                : '<div class="cps-inline-empty cps-inline-empty-sm">还没有自定义 @快捷词（角色与服装名称/别名已自动生效）。</div>';
            return `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-at-new-alias">快捷词名称（无需输入 @，支持含空格英文名）</label>
                        <input id="cps-at-new-alias" class="cps-input" type="text" placeholder="例如：胶片感 / Gu Caiwei">
                    </div>
                    <div class="cps-field">
                        <label for="cps-at-new-val">展开后的英文提示词</label>
                        <input id="cps-at-new-val" class="cps-input" type="text" placeholder="例如：35mm film grain, kodak portra 400, soft halation">
                    </div>
                </div>
                <div class="cps-form-actions cps-form-actions-left" style="margin:8px 0 12px">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-kw-add><i class="fa-solid fa-plus"></i>添加快捷词</button>
                </div>
                <div class="cps-at-kw-list">${rows}</div>`;
        };
        const modal = this.openAppDialog({
            title: '@ 关键词与快捷词管理',
            subtitle: '角色库与衣柜的所有名称及别名会自动注册为 @关键词；这里可添加画风/镜头/光影等自定义快捷词。',
            wide: true,
            body: renderBody(),
        });
        modal.body.addEventListener('click', (e) => {
            if (e.target.closest?.('[data-kw-add]')) {
                const alias = String(modal.body.querySelector('#cps-at-new-alias')?.value || '').trim();
                const replacement = String(modal.body.querySelector('#cps-at-new-val')?.value || '').trim();
                if (!alias || !replacement) {
                    toast('请填写快捷词名称与展开内容。', 'warning');
                    return;
                }
                const next = [...getCustomKeywords(), { id: makeId('kw'), alias, replacement }];
                saveCustomKeywords(next);
                modal.body.innerHTML = renderBody();
                this.renderAtHitBar();
                toast(`已添加 @${alias.replace(/^@+/, '')}。`, 'success');
                return;
            }
            const del = e.target.closest?.('[data-kw-del]');
            if (del) {
                const next = getCustomKeywords().filter((k) => k.id !== del.dataset.kwDel);
                saveCustomKeywords(next);
                modal.body.innerHTML = renderBody();
                this.renderAtHitBar();
                toast('已删除自定义快捷词。', 'info');
            }
        });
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
        const rawPositive = serializeTagsForPrompt(this.editorTags);
        const expanded = this.resolveEditorPromptWithAt(rawPositive);
        const charCount = new Set([
            ...(this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))),
            ...(expanded.matchedCharacterIds || []),
        ]).size;
        const withSolo = applySoloShield(expanded.text, {
            enabled: Boolean(this.uiState().directorSoloLock),
            style: this.directorStyle(),
            characterCount: charCount,
        });
        const fullPositive = joinPromptFragments([fixed.pre || '', withSolo, fixed.post || '']);
        const negative = String(fixed.negative || '').trim();
        const modal = this.openAppDialog({
            title: '最终组装词预览',
            subtitle: '包含固定前置词、当前编辑区、单人锁锚点（若已开启）与固定后置词。',
            wide: true,
            body: `
                <div class="cps-field">
                    <label>最终正面提示词</label>
                    <textarea class="cps-input cps-code-editor" rows="6" readonly>${htmlValue(fullPositive || '（空）')}</textarea>
                </div>
                <div class="cps-field" style="margin-top:10px;">
                    <label>负面提示词</label>
                    <textarea class="cps-input cps-code-editor" rows="3" readonly>${htmlValue(negative || '（无负面词）')}</textarea>
                </div>`,
        });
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

    closeDirectorPopover() {
        if (this.directorPopoverEl) {
            this.directorPopoverEl.remove();
            this.directorPopoverEl = null;
        }
        this.directorPopoverKind = '';
    },

    openDirectorPopover(kind, anchorEl, html, { wide = false } = {}) {
        if (this.directorPopoverKind === kind && this.directorPopoverEl) {
            this.closeDirectorPopover();
            return null;
        }
        this.closeDirectorPopover();
        const pop = document.createElement('div');
        pop.className = `cps-dir-popover ${wide ? 'is-wide' : ''} ${this.uiState().theme === 'light' ? 'is-light' : ''}`;
        pop.dataset.kind = kind;
        pop.innerHTML = html;
        document.body.appendChild(pop);
        this.directorPopoverEl = pop;
        this.directorPopoverKind = kind;

        const mobile = this.isMobileViewport();
        if (!mobile && anchorEl) {
            const rect = anchorEl.getBoundingClientRect();
            const pw = pop.offsetWidth || (wide ? 360 : 230);
            const left = Math.max(12, Math.min(window.innerWidth - pw - 12, rect.left));
            const top = Math.min(window.innerHeight - 60, rect.bottom + 6);
            pop.style.left = `${left}px`;
            pop.style.top = `${top}px`;
            const availH = Math.max(180, window.innerHeight - top - 16);
            pop.style.maxHeight = `${Math.min(480, availH)}px`;
        }
        return pop;
    },

    openDirectorMenu(kind, anchorEl) {
        if (kind === 'story') {
            const pop = this.openDirectorPopover('story', anchorEl, `
                <button type="button" class="cps-dir-menu-item" data-menu-act="story-full">
                    <i class="fa-solid fa-book-open"></i>
                    <div><b>全剧情生成（自动配人配衣）</b><span>打开剧情生词面板，按聊天自动选人穿搭</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="story-scene-only">
                    <i class="fa-solid fa-clapperboard"></i>
                    <div><b>只补动作与场景</b><span>保留当前角色槽与服装槽，仅补充剧情画面</span></div>
                </button>`);
            if (!pop) return;
            pop.addEventListener('click', (e) => {
                const act = e.target.closest?.('[data-menu-act]')?.dataset.menuAct;
                if (!act) return;
                this.closeDirectorPopover();
                if (act === 'story-full') this.openStoryPromptDialog();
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
                    <div><b>随机换穿搭（不动角色槽）</b><span>从衣柜随机抽取一套服装写入服装槽</span></div>
                </button>
                <button type="button" class="cps-dir-menu-item" data-menu-act="rand-scene">
                    <i class="fa-solid fa-clapperboard"></i>
                    <div><b>随机动作与场景（不动角色与服装）</b><span>随机组合镜头与光影氛围注入剧情槽</span></div>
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
                else if (act === 'rand-scene') this.directorRandomSceneFlow();
                else if (act === 'rand-tag') this.handleAction('random-tag', anchorEl);
                else if (act === 'rand-mode') this.handleAction('random-mode-toggle', anchorEl);
                else if (act === 'rand-rules') this.handleAction('random-rules', anchorEl);
            });
            return;
        }

        if (kind === 'more') {
            const ui = this.uiState();
            const pop = this.openDirectorPopover('more', anchorEl, `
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
                if (act === 'clear-disabled') this.handleAction('clear-disabled', anchorEl);
                else if (act === 'toggle-delete') this.handleAction('toggle-cap-delete', anchorEl);
                else if (act === 'toggle-automatch') {
                    this.saveUi({ autoMatch: !this.uiState().autoMatch });
                    this.updateEditorToolbarState();
                }
            });
        }
    },

    openDirectorCharacterPicker(anchorEl) {
        const info = this.activeStCard || getActiveStCardInfo();
        let scope = info?.cardKey ? 'current' : 'all';
        let query = '';
        const selected = new Set(this.pendingClassifyCharacterIds || []);

        const pop = this.openDirectorPopover('pick-char', anchorEl, '<div class="cps-dir-picker"></div>', { wide: true });
        if (!pop) return;

        const render = () => {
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

            pop.innerHTML = `
                <div class="cps-dir-picker-head">
                    <b>选择出场角色</b>
                    <div class="cps-dir-picker-tabs">
                        <button type="button" class="${scope === 'current' ? 'is-active' : ''}" data-scope="current" ${info?.cardKey ? '' : 'disabled'}>当前卡</button>
                        <button type="button" class="${scope === 'all' ? 'is-active' : ''}" data-scope="all">全部角色</button>
                    </div>
                </div>
                <input type="search" class="cps-input cps-dir-picker-search" placeholder="搜索角色名或外貌…" value="${htmlValue(query)}">
                <div class="cps-dir-picker-list">${itemsHtml}</div>
                <div class="cps-dir-picker-foot">
                    <span class="cps-meta">已选 ${selected.size} 人（支持多人合照）</span>
                    <div>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pick-act="cancel">取消</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-pick-act="apply">写入角色槽</button>
                    </div>
                </div>`;
        };

        render();
        pop.addEventListener('input', (e) => {
            if (e.target.classList.contains('cps-dir-picker-search')) {
                query = e.target.value;
                render();
                const inp = pop.querySelector('.cps-dir-picker-search');
                if (inp) {
                    inp.focus();
                    inp.setSelectionRange(query.length, query.length);
                }
            }
        });
        pop.addEventListener('click', (e) => {
            const scopeBtn = e.target.closest?.('[data-scope]');
            if (scopeBtn) {
                scope = scopeBtn.dataset.scope;
                render();
                return;
            }
            const row = e.target.closest?.('[data-pick-id]');
            if (row) {
                const id = row.dataset.pickId;
                if (selected.has(id)) selected.delete(id);
                else selected.add(id);
                render();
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
                this.directorSlots.character = joinPromptFragments(pickedChars.map((c) => c.appearance).filter(Boolean));
                this.directorSlots.characterNames = pickedChars.map((c) => c.name);
                this.pendingClassifyCharacterIds = pickedChars.map((c) => c.id);
                if (pickedChars.length >= 2) {
                    const prevMap = new Map((this.directorSlots.actors || []).map((a) => [a.characterId, a]));
                    this.directorSlots.actors = pickedChars.map((c) => ({
                        characterId: c.id,
                        name: c.name,
                        character: c.appearance || '',
                        outfit: prevMap.get(c.id)?.outfit || '',
                    }));
                    this.directorSlots.activeActorIndex = 0;
                } else {
                    this.directorSlots.actors = [];
                    this.directorSlots.activeActorIndex = 0;
                }
                // Append bound LoRA trigger words if enabled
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
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                this.renderDirectorClassifyBar();
                this.renderQuickClassify?.();
                toast(`已写入角色：${pickedChars.map((c) => c.name).join('、')}${pickedChars.length >= 2 ? '（已启用分身防串衣）' : ''}`, 'success');
            }
        });
    },

    openDirectorOutfitPicker(anchorEl) {
        let part = 'all';
        let query = '';
        const selected = new Set();
        const activeCharIds = (this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id)));
        const primaryChar = activeCharIds.length ? this.activeCharacter(activeCharIds[0]) : null;
        const recSet = new Set(primaryChar ? recommendedOutfitsFor(primaryChar, this.outfits || []).map((o) => o.id) : []);

        const pop = this.openDirectorPopover('pick-outfit', anchorEl, '<div class="cps-dir-picker"></div>', { wide: true });
        if (!pop) return;

        const render = () => {
            const filtered = filterOutfits(this.outfits || [], { category: part, query });
            const sorted = [...filtered].sort((a, b) => (recSet.has(b.id) ? 1 : 0) - (recSet.has(a.id) ? 1 : 0));
            const partsHtml = `<button type="button" class="${part === 'all' ? 'is-active' : ''}" data-part="all">全部</button>` +
                OUTFIT_PARTS.map((p) => `<button type="button" class="${part === p.id ? 'is-active' : ''}" data-part="${p.id}">${htmlValue(p.label)}</button>`).join('');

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

            pop.innerHTML = `
                <div class="cps-dir-picker-head">
                    <b>换穿搭${primaryChar ? ` · ${htmlValue(primaryChar.name)}` : ''}</b>
                </div>
                <div class="cps-dir-picker-parts">${partsHtml}</div>
                <input type="search" class="cps-input cps-dir-picker-search" placeholder="搜索服装名或描述…" value="${htmlValue(query)}">
                <div class="cps-dir-picker-list">${itemsHtml}</div>
                <div class="cps-dir-picker-foot">
                    <span class="cps-meta">已选 ${selected.size} 件（支持单选套装或多件混搭）</span>
                    <div>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-pick-act="cancel">取消</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-pick-act="apply">写入服装槽</button>
                    </div>
                </div>`;
        };

        render();
        pop.addEventListener('input', (e) => {
            if (e.target.classList.contains('cps-dir-picker-search')) {
                query = e.target.value;
                render();
                const inp = pop.querySelector('.cps-dir-picker-search');
                if (inp) {
                    inp.focus();
                    inp.setSelectionRange(query.length, query.length);
                }
            }
        });
        pop.addEventListener('click', (e) => {
            const partBtn = e.target.closest?.('[data-part]');
            if (partBtn) {
                part = partBtn.dataset.part;
                render();
                return;
            }
            const row = e.target.closest?.('[data-pick-id]');
            if (row) {
                const id = row.dataset.pickId;
                if (selected.has(id)) selected.delete(id);
                else selected.add(id);
                render();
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
                const multiActor = Array.isArray(this.directorSlots.actors) && this.directorSlots.actors.length >= 2;
                if (multiActor) {
                    const idx = Math.max(0, Math.min(this.directorSlots.actors.length - 1, Number(this.directorSlots.activeActorIndex) || 0));
                    this.directorSlots.actors[idx].outfit = composed;
                } else {
                    this.directorSlots.outfit = composed;
                }
                this.directorSlots.outfitNames = picked.map((o) => o.name);
                this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
                toast(`已写入服装槽：${picked.map((o) => o.name).join(' + ')}`, 'success');
            }
        });
    },

    /* ---- Director Action Dispatcher ---- */

    async handleDirectorAction(action, el) {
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
            case 'director-connector-menu': {
                const kind = el.dataset.connector === 'scene' ? 'scene' : 'outfit';
                const list = kind === 'scene' ? SCENE_CONNECTORS : OUTFIT_CONNECTORS;
                const cur = kind === 'scene' ? (this.directorSlots.connectorScene || ', ') : (this.directorSlots.connectorOutfit || ', wearing ');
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
                    if (kind === 'scene') this.directorSlots.connectorScene = btn.dataset.connVal;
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
                this.directorSlots[slot] = '';
                if (slot === 'character') {
                    this.directorSlots.characterNames = [];
                    this.directorSlots.actors = [];
                }
                if (slot === 'outfit') this.directorSlots.outfitNames = [];
                if (slot === 'scene') this.directorSlots.activeTweaks = [];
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
                this.saveUi({ atReplaceEnabled: this.uiState().atReplaceEnabled === false });
                this.renderAtHitBar();
                toast(this.uiState().atReplaceEnabled !== false ? '已开启 @关键词后台自动展开。' : '已暂停 @关键词后台展开。', 'info');
                return true;
            case 'open-at-keywords':
                this.openAtKeywordsModal();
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
};
