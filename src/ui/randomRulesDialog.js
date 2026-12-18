/**
 * Random tag rules & quick random-tag picker mixin for PromptStudioApp.
 *
 * Mixed into PromptStudioApp.prototype via Object.assign.
 */
import {
    getRandomRules,
    saveRandomRules,
    deepClone,
} from '../profileManager.js';
import {
    serializeTags,
    randomPickTags,
    splitRuleTerms,
    cleanTagText,
    createTag,
} from '../promptParser.js';
import {
    normalizeRandomRules,
    prepareRandomRules,
    getActiveTemplate,
    buildSmartCategories,
    assignNsfwToTemplate,
    stripNsfwFromTemplate,
    setTemplateCategory,
    clearTemplateCategories,
    createBlankTemplate,
    createTemplateCopy,
    fillCommonExcludeWords,
    inferSemanticFromName,
    classifyCategory,
    isNsfwCategory,
    SEMANTIC_LABELS,
} from '../randomRules.js';
import { toast, confirmDialog, promptDialog } from '../uiKit.js';
import { htmlValue, checkbox, selectedValue } from './helpers.js';

export const randomRulesMethods = {
    nsfwCategoryIds(categories = this.categories, tagCounts = this.categoryTagCounts()) {
        const ids = new Set();
        for (const category of categories || []) {
            if (!category?.id) continue;
            if (isNsfwCategory(category, Number(tagCounts.get(category.id)) || 0)) ids.add(category.id);
        }
        return ids;
    },

    toggleRandomMode() {
        const rules = normalizeRandomRules(deepClone(getRandomRules()));
        const active = getActiveTemplate(rules);
        const nextMode = active.mode === 'append' ? 'replace' : 'append';
        active.mode = nextMode;
        rules.mode = nextMode;
        saveRandomRules(rules);
        this.updateEditorToolbarState();
        toast(`随机写入模式：${nextMode === 'append' ? '追加到编辑区' : '替换编辑区'}`, 'info');
    },

    addRandomTags() {
        if (!this.tags.length) {
            toast('标签库为空，先导入或添加标签。', 'warning');
            return;
        }
        const tagCounts = this.categoryTagCounts();
        let prepared = prepareRandomRules(getRandomRules(), this.categories, tagCounts);
        let rules = prepared.rules;
        if (prepared.changed) {
            try {
                rules = saveRandomRules(rules);
            } catch (error) {
                console.warn('[CPS] random rules auto-save failed', error);
            }
        }
        const active = getActiveTemplate(rules);
        let categories = (active?.categories || []).filter((entry) => entry && entry.categoryId && (Number(entry.count) > 0 || entry.must));
        const mandatory = active?.mandatory ?? rules.mandatory ?? '';
        const exclude = active?.exclude ?? rules.exclude ?? '';
        const mode = active?.mode === 'append' || rules.mode === 'append' ? 'append' : 'replace';
        const nsfwIds = this.nsfwCategoryIds(this.categories, tagCounts);
        let usedFallback = false;
        if (!categories.length && !splitRuleTerms(mandatory).length) {
            // Empty-rule safety net: never fail silently — run a smart
            // "日常人像" pick against the current library and tell the user.
            usedFallback = true;
            categories = buildSmartCategories('daily', this.categories, tagCounts, { allowNsfw: rules.allowNsfw });
        }
        const pick = (categoryRules, avoidTags) => randomPickTags(this.tags, {
            categories: categoryRules,
            mandatory,
            exclude,
            allowNsfw: rules.allowNsfw,
        }, {
            avoidTags,
            nsfwCategoryIds: nsfwIds,
        });
        const avoidTags = mode === 'append' ? this.editorTags.map((tag) => tag.text) : [];
        let result = pick(categories, avoidTags);
        if (!result.picked.length && usedFallback) {
            const fallbackCategories = this.categories
                .filter((category) => {
                    const count = Number(tagCounts.get(category.id)) || 0;
                    const semantic = classifyCategory(category, count);
                    return count > 0 && semantic !== 'bulk' && semantic !== 'nsfw';
                })
                .slice(0, 6)
                .map((category) => ({ categoryId: category.id, count: 1, must: false }));
            if (fallbackCategories.length) result = pick(fallbackCategories, avoidTags);
        }
        if (!result.picked.length) {
            const hint = usedFallback
                ? '已尝试按「日常人像」智能匹配，但当前分类里没有可抽取的标签。'
                : '检查各分类的抽取数量，或确认分类里已有标签。';
            toast('随机规则没有抽到标签。', 'warning', { hint });
            return;
        }
        let added = 0;
        const blocksMode = this.effectiveEditorMode?.() === 'blocks' && typeof this.addToScratch === 'function';
        if (blocksMode) {
            // v1.6: in blocks view random tags land in the scratch pool so they are
            // never silently out of sync with the three director slots.
            const texts = result.picked.map((tag) => cleanTagText(tag.en)).filter(Boolean);
            if (mode === 'replace') {
                this.pushDirectorUndoSnapshot?.();
                const slots = this.directorSlots;
                if (!slots.characterLocked) {
                    slots.character = '';
                    slots.characterNames = [];
                }
                if (!slots.outfitLocked) {
                    slots.outfit = '';
                    slots.outfitNames = [];
                }
                if (!slots.sceneLocked) {
                    slots.scene = '';
                    slots.activeTweaks = [];
                }
                this.editorTags = [];
                this.editorText = '';
                this.saveScratchTags?.(texts);
                this.syncEditorFromDirectorSlots?.({ pushUndo: false, renderBlocks: true });
                this.updateEditorMeta?.();
                added = texts.length;
            } else {
                added = this.addToScratch(texts, { silent: true });
                this.renderScratchZone?.();
                this.updateEditorMeta?.();
            }
        } else if (mode === 'replace') {
            this.editorTags = result.picked.map((tag) => createTag(cleanTagText(tag.en), 1));
            this.editorText = serializeTags(this.editorTags);
            const textarea = this.root?.querySelector('#cps-editor-text');
            if (textarea) textarea.value = this.editorText;
            this.saveDraftDebounced(this.editorText);
            this.renderCapsules();
            this.updateEditorMeta();
            this.refreshLibrarySelection();
            added = result.picked.length;
        } else {
            added = this.addTagsToEditor(result.picked.map((tag) => tag.en));
        }
        const hints = [];
        if (usedFallback) hints.push('未配置有效抽取数量，已按「日常人像」智能匹配抽取；可在「随机规则」中微调模板。');
        if (result.unresolvedMandatory.length) hints.push(`未找到必选标签：${result.unresolvedMandatory.join('、')}`);
        const message = mode === 'replace'
            ? `已替换编辑区：${added} 个随机标签。`
            : `随机加入 ${added} 个标签。`;
        if (blocksMode) hints.push('随机 Tag 已放入暂存池，可在积木视图上方点击「⬆️ 一键移入积木」按分类入槽。');
        toast(message, 'success', { hint: hints.join(' ') });
    },

    openRandomRulesDialog() {
        const categories = [...this.categories];
        const tagCounts = this.categoryTagCounts();
        const prepared = prepareRandomRules(getRandomRules(), categories, tagCounts);
        let state = deepClone(prepared.rules);
        if (prepared.changed) {
            try {
                state = deepClone(saveRandomRules(state));
            } catch (error) {
                console.warn('[CPS] random rules auto-save failed', error);
            }
        }
        const nsfwIds = this.nsfwCategoryIds(categories, tagCounts);
        const semanticOf = (category) => classifyCategory(category, Number(tagCounts.get(category.id)) || 0);
        const activeTemplate = () => state.templates.find((tpl) => tpl.id === state.activeTemplateId) || state.templates[0];
        let dirty = false;

        const modal = this.openAppDialog({
            title: '随机 Tag 规则',
            subtitle: '按当前分类自动语义匹配；内置模板可改，也能新建/另存/重命名/删除自定义模板。',
            wide: true,
            body: `
                <div class="cps-rr" id="cps-rr-root">
                    <div id="cps-rr-top"></div>
                    <div class="cps-random-rule-list" id="cps-rr-grid"></div>
                    <div class="cps-settings-grid cps-settings-grid-2 cps-rr-fields">
                        <label class="cps-field">
                            <span>必选标签（精确中英文名，逗号/换行分隔）</span>
                            <textarea class="cps-input cps-textarea-sm" id="cps-random-mandatory"></textarea>
                        </label>
                        <div class="cps-field">
                            <div class="cps-rr-field-head">
                                <span>排除词（命中中文或英文时跳过）</span>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="fill-exclude">填入常用防雷词</button>
                            </div>
                            <textarea class="cps-input cps-textarea-sm" id="cps-random-exclude"></textarea>
                        </div>
                    </div>
                    <p class="cps-note" id="cps-rr-note">「替换编辑区」会用抽到的标签覆盖当前编辑区（默认推荐）；「追加到编辑区」会跳过已有标签追加。所有分类数量为 0 且无必选标签时，点击「随机 Tag」会自动按「日常人像」智能匹配兜底。关闭「允许 NSFW」时敏感分类数量归 0；超大词库默认屏蔽。</p>
                </div>`,
        });

        const topEl = modal.body.querySelector('#cps-rr-top');
        const gridEl = modal.body.querySelector('#cps-rr-grid');
        const mandatoryEl = () => modal.body.querySelector('#cps-random-mandatory');
        const excludeEl = () => modal.body.querySelector('#cps-random-exclude');
        const summaryEl = () => modal.body.querySelector('#cps-rr-summary');

        const updateSummary = () => {
            const active = activeTemplate();
            const el = summaryEl();
            if (!active || !el) return;
            const existingIds = new Set(categories.map((category) => category.id));
            let total = 0;
            let enabled = 0;
            for (const entry of active.categories || []) {
                if (!existingIds.has(entry.categoryId)) continue;
                if (nsfwIds.has(entry.categoryId) && !state.allowNsfw) continue;
                const count = Number(entry.count) || 0;
                const must = Boolean(entry.must);
                if (count <= 0 && !must) continue;
                enabled += 1;
                total += must ? Math.max(1, count) : count;
            }
            total += splitRuleTerms(active.mandatory || '').length;
            el.textContent = `预计每次抽取：${total} 个标签（已启用 ${enabled} 个分类）`;
        };

        const renderTop = () => {
            const active = activeTemplate();
            if (!active) return;
            topEl.innerHTML = `
                <div class="cps-rr-template-row">
                    <label class="cps-rr-template-pick">
                        <span>模板</span>
                        <select id="cps-rr-template-select" class="cps-input cps-select">
                            ${state.templates.map((tpl) => `<option value="${htmlValue(tpl.id)}" ${selectedValue(tpl.id, state.activeTemplateId)}>${htmlValue(tpl.name)}${tpl.builtin ? '（内置）' : '（自定义）'}</option>`).join('')}
                        </select>
                    </label>
                    <div class="cps-rr-template-chips">
                        ${state.templates.map((tpl) => `<button type="button" class="cps-rr-chip ${tpl.id === state.activeTemplateId ? 'is-active' : ''}" data-rr-template="${htmlValue(tpl.id)}">${htmlValue(tpl.name)}</button>`).join('')}
                    </div>
                </div>
                <div class="cps-rr-template-actions">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="new">+ 新建模板</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="save">保存修改</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="save-as">另存为新模板</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="rename">重命名</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="delete" ${active.builtin ? 'disabled title="内置模板不能删除，可恢复智能默认"' : ''}>删除</button>
                    ${active.builtin ? '<button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="restore">恢复智能默认</button>' : ''}
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="smart-fill">按当前分类智能填充</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-rr-action="zero">全部清零</button>
                </div>
                <div class="cps-rr-mode-row">
                    <div class="cps-segmented cps-rr-mode" role="group" aria-label="随机写入模式">
                        <button type="button" class="${active.mode === 'append' ? '' : 'is-active'}" data-rr-mode="replace">替换编辑区（推荐）</button>
                        <button type="button" class="${active.mode === 'append' ? 'is-active' : ''}" data-rr-mode="append">追加到编辑区</button>
                    </div>
                    <label class="cps-switch cps-rr-nsfw" title="开启后自动给识别到的 NSFW 分类分配 1~2 个标签；关闭时归 0">
                        <input type="checkbox" id="cps-rr-allow-nsfw" ${checkbox(state.allowNsfw)}>
                        <span class="cps-switch-track"></span>
                        <span class="cps-rr-nsfw-label">允许 NSFW</span>
                    </label>
                    <span class="cps-rr-summary" id="cps-rr-summary"></span>
                </div>`;
        };

        const renderGrid = () => {
            const active = activeTemplate();
            if (!active) return;
            const ruleMap = new Map((active.categories || []).map((entry) => [entry.categoryId, entry]));
            const rows = categories.map((category, index) => {
                const semantic = semanticOf(category);
                const entry = ruleMap.get(category.id) || { count: 0, must: false };
                const isNsfw = semantic === 'nsfw';
                const blocked = isNsfw && !state.allowNsfw;
                const count = blocked ? 0 : (Number(entry.count) || 0);
                const must = blocked ? false : Boolean(entry.must);
                const enabled = count > 0 || must;
                const bulk = semantic === 'bulk';
                const group = bulk ? 2 : (enabled ? 0 : 1);
                return { category, index, semantic, count, must, enabled, bulk, blocked, isNsfw, group };
            });
            rows.sort((a, b) => a.group - b.group || a.index - b.index);
            gridEl.innerHTML = rows.map(({ category, semantic, count, must, enabled, bulk, blocked, isNsfw }) => {
                const tagCount = Number(tagCounts.get(category.id)) || 0;
                const semanticLabel = SEMANTIC_LABELS[semantic] || SEMANTIC_LABELS.other;
                return `
                    <div class="cps-random-rule-row ${enabled ? 'is-enabled' : ''} ${bulk ? 'is-bulk' : ''} ${isNsfw ? 'is-nsfw' : ''}" data-category="${htmlValue(category.id)}" data-semantic="${htmlValue(semantic)}">
                        <div class="cps-rr-cat-main">
                            <b>${htmlValue(category.name)}</b>
                            <span class="cps-meta">${tagCount} 个标签</span>
                            <span class="cps-rr-tag cps-rr-tag-${htmlValue(semantic)}">${htmlValue(semanticLabel)}</span>
                            ${bulk ? '<span class="cps-rr-bulk-note">超大词库默认屏蔽</span>' : ''}
                            ${blocked ? '<span class="cps-rr-bulk-note">NSFW 未开启，已归 0</span>' : ''}
                        </div>
                        <div class="cps-rr-cat-controls">
                            <label class="cps-inline-field"><span>抽取</span><input class="cps-input cps-input-xs" type="number" min="0" max="20" step="1" value="${count}" data-random-count ${blocked ? 'disabled' : ''}></label>
                            <label class="cps-check"><input type="checkbox" data-random-must ${checkbox(must)} ${blocked ? 'disabled' : ''}><span>必选（至少 1 个）</span></label>
                        </div>
                    </div>`;
            }).join('');
            if (!rows.length) {
                gridEl.innerHTML = '<div class="cps-inline-empty"><i class="fa-solid fa-tags"></i>当前标签库还没有分类，先导入或添加标签后再配置随机规则。</div>';
            }
        };

        const renderFields = () => {
            const active = activeTemplate();
            if (!active) return;
            const mandatory = mandatoryEl();
            const exclude = excludeEl();
            if (mandatory && mandatory.value !== active.mandatory) mandatory.value = active.mandatory || '';
            if (exclude && exclude.value !== active.exclude) exclude.value = active.exclude || '';
        };

        const refresh = () => {
            renderTop();
            renderGrid();
            renderFields();
            updateSummary();
        };

        const persistState = ({ toastMessage = '' } = {}) => {
            const saved = saveRandomRules(deepClone(state));
            state = deepClone(saved);
            dirty = false;
            this.updateEditorToolbarState();
            if (toastMessage) toast(toastMessage, 'success');
        };

        const saveCurrent = ({ close = false } = {}) => {
            const active = activeTemplate();
            if (dirty && active?.builtin) active.customized = true;
            const message = close ? '随机 Tag 规则已保存。' : `模板「${active?.name || ''}」已保存。`;
            persistState({});
            if (close) {
                modal.close();
                toast(message, 'success');
            } else {
                refresh();
                toast(message, 'success');
            }
        };

        const switchTemplate = (id) => {
            if (!state.templates.some((tpl) => tpl.id === id)) return;
            state.activeTemplateId = id;
            state.mode = activeTemplate().mode;
            refresh();
        };

        const setAllowNsfw = (checked) => {
            state.allowNsfw = Boolean(checked);
            for (const tpl of state.templates) {
                if (!state.allowNsfw) {
                    tpl.categories = stripNsfwFromTemplate(tpl, categories, tagCounts).categories;
                } else if (tpl.builtin && !tpl.customized) {
                    tpl.categories = buildSmartCategories(tpl.semantic, categories, tagCounts, { allowNsfw: true });
                }
            }
            if (state.allowNsfw) {
                const active = activeTemplate();
                if (active) {
                    const hasNsfw = (active.categories || []).some((entry) => nsfwIds.has(entry.categoryId) && Number(entry.count) > 0);
                    if (!hasNsfw) {
                        active.categories = assignNsfwToTemplate(active, categories, tagCounts).categories;
                        if (active.builtin) active.customized = true;
                    }
                }
            }
            dirty = true;
            renderGrid();
            updateSummary();
        };

        const uniqueTemplateName = (base, excludeId = '') => {
            const clean = String(base || '').trim() || '未命名模板';
            const taken = new Set(state.templates.filter((tpl) => tpl.id !== excludeId).map((tpl) => tpl.name));
            if (!taken.has(clean)) return clean;
            let index = 2;
            while (taken.has(`${clean} ${index}`)) index += 1;
            return `${clean} ${index}`;
        };

        const handleRuleAction = async (action) => {
            const active = activeTemplate();
            if (!active) return;
            if (action === 'save') {
                saveCurrent({ close: false });
                return;
            }
            if (action === 'new') {
                const name = await promptDialog({ title: '新建随机模板', label: '模板名称', value: '新模板' });
                if (!name || !String(name).trim()) return;
                const tpl = createBlankTemplate(String(name), state.templates);
                state.templates.push(tpl);
                state.activeTemplateId = tpl.id;
                state.mode = tpl.mode;
                dirty = true;
                persistState({ toastMessage: `已新建模板：${tpl.name}` });
                refresh();
                return;
            }
            if (action === 'save-as') {
                const name = await promptDialog({ title: '另存为新模板', label: '模板名称', value: `${active.name} 副本` });
                if (!name || !String(name).trim()) return;
                const tpl = createTemplateCopy(active, String(name), state.templates);
                state.templates.push(tpl);
                state.activeTemplateId = tpl.id;
                state.mode = tpl.mode;
                dirty = true;
                persistState({ toastMessage: `已另存为模板：${tpl.name}` });
                refresh();
                return;
            }
            if (action === 'rename') {
                const name = await promptDialog({ title: '重命名模板', label: '新名称', value: active.name });
                if (!name || !String(name).trim()) return;
                active.name = uniqueTemplateName(name, active.id);
                dirty = true;
                persistState({ toastMessage: `模板已重命名为：${active.name}` });
                refresh();
                return;
            }
            if (action === 'delete') {
                if (active.builtin) {
                    toast('内置模板不能删除，只能「恢复智能默认」。', 'info');
                    return;
                }
                const confirmed = await confirmDialog({
                    title: '删除随机模板',
                    message: `确定删除模板「${active.name}」？此操作不会影响标签库。`,
                    confirmText: '删除',
                    danger: true,
                });
                if (!confirmed) return;
                state.templates = state.templates.filter((tpl) => tpl.id !== active.id);
                state.activeTemplateId = 'builtin_daily';
                state.mode = activeTemplate().mode;
                dirty = true;
                persistState({ toastMessage: `已删除模板：${active.name}` });
                refresh();
                return;
            }
            if (action === 'restore') {
                if (!active.builtin) return;
                active.categories = buildSmartCategories(active.semantic, categories, tagCounts, { allowNsfw: state.allowNsfw });
                active.customized = false;
                dirty = true;
                persistState({ toastMessage: `已恢复「${active.name}」的智能默认规则。` });
                refresh();
                return;
            }
            if (action === 'smart-fill') {
                const semantic = active.semantic || inferSemanticFromName(active.name);
                active.categories = buildSmartCategories(semantic, categories, tagCounts, { allowNsfw: state.allowNsfw });
                dirty = true;
                renderGrid();
                updateSummary();
                toast('已按当前分类智能填充，点击「保存修改」生效。', 'info');
                return;
            }
            if (action === 'zero') {
                clearTemplateCategories(active);
                if (active.builtin) active.customized = true;
                dirty = true;
                renderGrid();
                updateSummary();
                toast('已清零当前模板的分类数量，点击「保存修改」生效。', 'info');
                return;
            }
            if (action === 'fill-exclude') {
                const next = fillCommonExcludeWords(active.exclude);
                active.exclude = next;
                const el = excludeEl();
                if (el) el.value = next;
                if (active.builtin) active.customized = true;
                dirty = true;
                toast('已填入常用防雷词（自动去重）。', 'info');
            }
        };

        modal.body.addEventListener('input', (event) => {
            const target = event.target;
            const active = activeTemplate();
            if (!active) return;
            if (target.matches?.('[data-random-count]')) {
                const row = target.closest('.cps-random-rule-row');
                const categoryId = row?.dataset.category;
                if (!categoryId) return;
                setTemplateCategory(active, categoryId, { count: target.value });
                if (active.builtin) active.customized = true;
                dirty = true;
                row.classList.toggle('is-enabled', (Number(target.value) || 0) > 0 || Boolean(row.querySelector('[data-random-must]')?.checked));
                updateSummary();
                return;
            }
            if (target.id === 'cps-random-mandatory') {
                active.mandatory = target.value;
                if (active.builtin) active.customized = true;
                dirty = true;
                updateSummary();
                return;
            }
            if (target.id === 'cps-random-exclude') {
                active.exclude = target.value;
                if (active.builtin) active.customized = true;
                dirty = true;
            }
        });

        modal.body.addEventListener('change', (event) => {
            const target = event.target;
            const active = activeTemplate();
            if (!active) return;
            if (target.matches?.('[data-random-must]')) {
                const row = target.closest('.cps-random-rule-row');
                const categoryId = row?.dataset.category;
                if (!categoryId) return;
                setTemplateCategory(active, categoryId, { must: target.checked });
                if (active.builtin) active.customized = true;
                dirty = true;
                row.classList.toggle('is-enabled', target.checked || (Number(row.querySelector('[data-random-count]')?.value) || 0) > 0);
                updateSummary();
                return;
            }
            if (target.id === 'cps-rr-template-select') {
                switchTemplate(target.value);
                return;
            }
            if (target.id === 'cps-rr-allow-nsfw') {
                setAllowNsfw(target.checked);
            }
        });

        modal.body.addEventListener('click', (event) => {
            const modeBtn = event.target.closest('[data-rr-mode]');
            if (modeBtn) {
                const active = activeTemplate();
                if (!active) return;
                active.mode = modeBtn.dataset.rrMode === 'append' ? 'append' : 'replace';
                if (active.builtin) active.customized = true;
                state.mode = active.mode;
                dirty = true;
                modal.body.querySelectorAll('[data-rr-mode]').forEach((button) => {
                    button.classList.toggle('is-active', button.dataset.rrMode === active.mode);
                });
                updateSummary();
                return;
            }
            const chip = event.target.closest('[data-rr-template]');
            if (chip) {
                switchTemplate(chip.dataset.rrTemplate);
                return;
            }
            const actionEl = event.target.closest('[data-rr-action]');
            if (!actionEl || actionEl.disabled) return;
            void handleRuleAction(actionEl.dataset.rrAction).catch((error) => this.reportError(error, '随机规则操作失败'));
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
        save.textContent = '保存规则';
        save.addEventListener('click', () => saveCurrent({ close: true }));
        actions.append(cancel, save);
        modal.footer.appendChild(actions);
        modal.footer.hidden = false;
        refresh();
    },
};
