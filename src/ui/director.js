/**
 * Director Console ("导演排戏操作台") UI methods mixed into PromptStudioApp.
 * Handles 3-slot blocks, style pills, floating character/outfit pickers,
 * dropdown menus, 15-step undo/redo, Chinese director command bar,
 * smart natural-language footer & Solo Shield.
 */
import {
    getTranslationSettings,
    getRandomRules,
    saveRandomRules,
    setUiState,
} from '../profileManager.js';
import { saveCharacter, saveOutfit } from '../db.js';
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
            characterNames: [],
            outfitNames: [],
            activeTweaks: [],
        };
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
                characterNames: [...(this.directorSlots.characterNames || [])],
                outfitNames: [...(this.directorSlots.outfitNames || [])],
                activeTweaks: [...(this.directorSlots.activeTweaks || [])],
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
            characterNames: [...(snapshot.slots?.characterNames || [])],
            outfitNames: [...(snapshot.slots?.outfitNames || [])],
            activeTweaks: [...(snapshot.slots?.activeTweaks || [])],
        };
        this.pendingClassifyCharacterIds = [...(snapshot.classifyIds || [])];
        this._directorSyncing = true;
        try {
            this.setEditorText(snapshot.editorText || '', { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        this.renderDirectorBlocks();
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
        const composed = composeDirectorPrompt({
            character: this.directorSlots.character,
            outfit: this.directorSlots.outfit,
            scene: this.directorSlots.scene,
            style: this.directorStyle(),
            activeTweaks: this.directorSlots.activeTweaks,
        });
        this._directorSyncing = true;
        try {
            this.setEditorText(composed, { skipUndo: true, skipSlotSync: true });
        } finally {
            this._directorSyncing = false;
        }
        if (renderBlocks) this.renderDirectorBlocks();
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

        const charBadges = (s.characterNames || []).length
            ? s.characterNames.map((n) => `<span class="cps-slot-badge">${htmlValue(n)}</span>`).join('')
            : '<span class="cps-slot-hint">未选角色</span>';

        const outfitBadges = (s.outfitNames || []).length
            ? s.outfitNames.map((n) => `<span class="cps-slot-badge is-outfit">${htmlValue(n)}</span>`).join('')
            : '<span class="cps-slot-hint">纯服装描述（不含 wearing）</span>';

        const activeTweakSet = new Set(s.activeTweaks || []);
        const tweaksHtml = DIRECTOR_TWEAKS.map((item) => {
            const active = activeTweakSet.has(item.id);
            return `<button type="button" class="cps-tweak-chip ${active ? 'is-active' : ''}" data-action="director-toggle-tweak" data-tweak="${item.id}" aria-pressed="${active ? 'true' : 'false'}" title="${htmlValue(getDirectorTweakText(item.id, style))}">${htmlValue(item.label)}</button>`;
        }).join('');

        root.innerHTML = `
            <div class="cps-dir-blocks-top">
                <span class="cps-meta">三段积木自动按 <b>${htmlValue(style.toUpperCase())}</b> 风格无损拼接</span>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="director-ai-split" title="调用全局 AI 将当前完整提示词精准拆分到三个槽位">
                    <i class="fa-solid fa-wand-sparkles" aria-hidden="true"></i>AI 精准拆槽
                </button>
            </div>

            <div class="cps-dir-slot cps-dir-slot-char ${s.characterLocked ? 'is-locked' : ''} ${col.character ? 'is-collapsed' : ''}" data-slot="character">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="character">
                        <i class="fa-solid fa-user" aria-hidden="true"></i>
                        <b>角色槽</b>
                        <span class="cps-slot-badges">${charBadges}</span>
                    </button>
                    <div class="cps-dir-slot-actions">
                        <button type="button" class="cps-slot-btn ${s.characterLocked ? 'is-active' : ''}" data-action="director-lock-char" title="${s.characterLocked ? '已锁定：换装/随机/只补场景不会修改角色槽' : '锁定角色槽'}">
                            <i class="fa-solid ${s.characterLocked ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i>${s.characterLocked ? '已锁' : '锁定'}
                        </button>
                        <button type="button" class="cps-slot-btn" data-action="director-pick-character">换人</button>
                        <button type="button" class="cps-slot-btn" data-action="director-save-character">存为角色</button>
                        <button type="button" class="cps-slot-btn" data-action="director-clear-slot" data-slot="character">清空</button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.character ? 'hidden' : ''}>
                    <textarea id="cps-slot-character" class="cps-input cps-slot-textarea" rows="2" placeholder="人物外貌、发型、瞳色、气质（如：a slender young woman with long silver hair and amber eyes）" ${s.characterLocked ? 'readonly' : ''}>${htmlValue(s.character)}</textarea>
                </div>
            </div>

            <div class="cps-dir-slot cps-dir-slot-outfit ${col.outfit ? 'is-collapsed' : ''}" data-slot="outfit">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="outfit">
                        <i class="fa-solid fa-shirt" aria-hidden="true"></i>
                        <b>服装槽</b>
                        <span class="cps-slot-badges">${outfitBadges}</span>
                    </button>
                    <div class="cps-dir-slot-actions">
                        <button type="button" class="cps-slot-btn" data-action="director-pick-outfit">换装</button>
                        <button type="button" class="cps-slot-btn" data-action="director-random-outfit">随机换装</button>
                        <button type="button" class="cps-slot-btn" data-action="director-save-outfit">存为衣柜</button>
                        <button type="button" class="cps-slot-btn" data-action="director-clear-slot" data-slot="outfit">清空</button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.outfit ? 'hidden' : ''}>
                    <textarea id="cps-slot-outfit" class="cps-input cps-slot-textarea" rows="2" placeholder="纯服装与配饰描述，不需要写 wearing（拼接 MOSS 时会自动衔接）">${htmlValue(s.outfit)}</textarea>
                </div>
            </div>

            <div class="cps-dir-slot cps-dir-slot-scene ${col.scene ? 'is-collapsed' : ''}" data-slot="scene">
                <div class="cps-dir-slot-head">
                    <button type="button" class="cps-dir-slot-title" data-action="director-toggle-slot" data-slot="scene">
                        <i class="fa-solid fa-clapperboard" aria-hidden="true"></i>
                        <b>剧情 / 动作 / 场景槽</b>
                        <span class="cps-slot-hint">点击下方标签库或导演微调自动注入此处</span>
                    </button>
                    <div class="cps-dir-slot-actions">
                        <button type="button" class="cps-slot-btn ${this.directorTweaksOpen ? 'is-active' : ''}" data-action="director-toggle-tweaks">
                            <i class="fa-solid fa-sliders" aria-hidden="true"></i>微调胶囊${activeTweakSet.size ? ` (${activeTweakSet.size})` : ''}
                        </button>
                        <button type="button" class="cps-slot-btn" data-action="director-clear-slot" data-slot="scene">清空</button>
                    </div>
                </div>
                <div class="cps-dir-slot-body" ${col.scene ? 'hidden' : ''}>
                    <div class="cps-dir-tweaks-bar" ${this.directorTweaksOpen ? '' : 'hidden'}>${tweaksHtml}</div>
                    <textarea id="cps-slot-scene" class="cps-input cps-slot-textarea" rows="2" placeholder="姿势、表情、剧情动作、构图景别、光影与环境背景">${htmlValue(s.scene)}</textarea>
                </div>
            </div>`;
    },

    onDirectorSlotInput(slot, value) {
        if (!['character', 'outfit', 'scene'].includes(slot)) return;
        if (slot === 'character' && this.directorSlots.characterLocked) return;
        this.directorSlots[slot] = value;
        if (slot === 'character' && !value.trim()) this.directorSlots.characterNames = [];
        if (slot === 'outfit' && !value.trim()) this.directorSlots.outfitNames = [];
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
            config: getTranslationSettings(),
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
            config: getTranslationSettings(),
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
            config: getTranslationSettings(),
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
        this.directorSlots.outfit = stripOutfitWearingText(String(parsed.outfit || '').trim());
        this.directorSlots.scene = String(parsed.scene || '').trim();
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast('已完成 AI 精准拆槽。', 'success');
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
            config: getTranslationSettings(),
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
            config: getTranslationSettings(),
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
            config: getTranslationSettings(),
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
        if (!this.outfits.length) {
            toast('衣柜还没有服装预设，请先添加或提取服装。', 'info');
            return;
        }
        const pick = this.outfits[Math.floor(Math.random() * this.outfits.length)];
        this.pushDirectorUndoSnapshot();
        this.directorSlots.outfit = stripOutfitWearingText(outfitPromptText(pick));
        this.directorSlots.outfitNames = [pick.name || '随机服装'];
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已随机换装：${pick.name}（未动角色槽）`, 'success');
    },

    directorRandomSceneFlow() {
        const picks = [...DIRECTOR_TWEAKS].sort(() => Math.random() - 0.5).slice(0, 2);
        const style = this.directorStyle();
        this.pushDirectorUndoSnapshot();
        this.directorSlots.activeTweaks = picks.map((p) => p.id);
        this.directorSlots.scene = joinPromptFragments(picks.map((p) => getDirectorTweakText(p.id, style)));
        this.syncEditorFromDirectorSlots({ pushUndo: false, renderBlocks: true });
        toast(`已随机生成镜头与氛围：${picks.map((p) => p.label).join(' + ')}`, 'success');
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
        const editorPositive = serializeTagsForPrompt(this.editorTags);
        const charCount = (this.pendingClassifyCharacterIds || []).filter((id) => Boolean(this.activeCharacter?.(id))).length;
        const withSolo = applySoloShield(editorPositive, {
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
                toast(`已写入角色：${pickedChars.map((c) => c.name).join('、')}`, 'success');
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
                this.pushDirectorUndoSnapshot();
                const moss = this.directorStyle() === 'moss';
                const composed = composePureOutfitPrompt(picked, { moss });
                this.directorSlots.outfit = stripOutfitWearingText(composed);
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
                this.directorSlots.characterLocked = !this.directorSlots.characterLocked;
                this.renderDirectorBlocks();
                toast(this.directorSlots.characterLocked ? '角色槽已锁定。' : '角色槽已解锁。', 'info');
                return true;
            case 'director-clear-slot': {
                const slot = el.dataset.slot;
                if (!['character', 'outfit', 'scene'].includes(slot)) return true;
                if (slot === 'character' && this.directorSlots.characterLocked) {
                    toast('角色槽已锁定，请先解锁再清空。', 'warning');
                    return true;
                }
                this.pushDirectorUndoSnapshot();
                this.directorSlots[slot] = '';
                if (slot === 'character') this.directorSlots.characterNames = [];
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
            case 'director-random-outfit':
                this.directorRandomOutfitFlow();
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
