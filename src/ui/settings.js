/**
 * Settings tab rendering, ComfyUI connection status, profile/workflow/fixed/LoRA
 * sections, and Global AI / secondary API configuration mixed onto
 * PromptStudioApp.prototype.
 */
import {
    getSettings,
    getProfiles,
    getWorkflows,
    getFixedPresets,
    getSizePresets,
    saveActiveProfileNow,
    getApiProfiles,
    getActiveApiProfile,
    getTranslationSettings,
    saveTranslationSettings,
    getAiRoutingSettings,
    saveAiRoutingSettings,
    getAiPromptPresetSettings,
    saveAiPromptPresetSettings,
    getExtractPrefs,
    saveExtractPrefs,
    DEDUP_PRESET_THRESHOLDS,
    getAutoCoverConfig,
    saveAutoCoverConfig,
    getEngineRules,
    saveEngineRules,
    resetAllEngineRules,
    getSeedBookmarks,
    clearSeedBookmarks,
    setUiState,
    saveWorkflow,
    updateActiveProfile,
    importBuiltinWorkflow,
    setProfileWorkflowSlot,
    getDynamicStateSettings,
    saveDynamicStateSettings,
    getRpFloatWindowSettings,
    saveRpFloatWindowSettings,
    getStoragePolicy,
    saveStoragePolicy,
    getWorldWorkspaces,
    saveWorldWorkspace,
    deleteWorldWorkspace,
    getActiveWorldWorkspace,
    setActiveWorkspaceId,
    getTaskProfiles,
    saveTaskProfiles,
    resolveProfileIdForTask,
} from '../profileManager.js';
import { BUILTIN_WORKFLOW_TEMPLATES } from '../defaultData.js';
import {
    sanitizeAllPresetAliases,
    getMeta,
    setMeta,
    getStoragePersistenceInfo,
} from '../db.js';
import {
    normalizeTagUsageLedger,
    clearScannedTags,
} from '../dedupEngine.js';
import {
    PLACEHOLDERS,
    validateWorkflowJson,
} from '../workflowEngine.js';
import {
    AI_FEATURES,
    describeAiRoute,
    resolveApiEndpoints,
    formatApiEndpointsPreview,
    fetchModelList,
    testAiConnection,
    listSillyTavernChatPresets,
    extractSillyTavernPresetBlocks,
} from '../stIntegration.js';
import { BUILTIN_PROMPT_FRAMING } from '../promptDefaults.js';
import { comboControlHtml } from '../combobox.js';
import {
    toast,
    confirmDialog,
    openModal,
    formatDateTime,
    formatRelativeTime,
    setDefaultThumbnailOptions,
} from '../uiKit.js';
import {
    htmlValue,
    checkbox,
    selectedValue,
    normalizeUrlOrEmpty,
} from './helpers.js';

const DEFAULT_OPEN_SETTINGS_SECTIONS = new Set(['connection', 'profile', 'models']);
const LEGACY_TAB_TO_SECTION = {
    services: 'connection',
    pipeline: 'profile',
    automation: 'dynamic-state',
    storage: 'storage',
};
const SETTINGS_ANCHORS = [
    { id: 'profile', icon: 'fa-sliders', label: '配置档案' },
    { id: 'models', icon: 'fa-cubes', label: '档案出图管线' },
    { id: 'task-profiles', icon: 'fa-shuffle', label: '功能档案分配' },
    { id: 'chat-illustration', icon: 'fa-image', label: '插图与漫画' },
    { id: 'db-asset-sync', icon: 'fa-database', label: '数据库联动' },
    { id: 'connection', icon: 'fa-plug', label: 'ComfyUI 连接' },
    { id: 'ai', icon: 'fa-robot', label: 'AI 服务路由' },
    { id: 'prompt-hub', icon: 'fa-book-open', label: '提示词审查' },
    { id: 'engine-rules', icon: 'fa-scale-balanced', label: '引擎规则' },
    { id: 'storage', icon: 'fa-database', label: '数据与备份' },
];

export const settingsMethods = {
    _isSettingsSectionCollapsed(id) {
        const saved = this.uiState?.()?.collapsedSections;
        if (saved && typeof saved === 'object' && Object.prototype.hasOwnProperty.call(saved, id)) {
            return Boolean(saved[id]);
        }
        if (this.collapsedSections && this.collapsedSections.has(id)) return true;
        return !DEFAULT_OPEN_SETTINGS_SECTIONS.has(id);
    },

    _getCachedWorkflowText(workflow) {
        if (!workflow) return '';
        const key = `${workflow.id || ''}:${workflow.updatedAt || ''}:${workflow.name || ''}`;
        if (!this._workflowFormatCache) this._workflowFormatCache = { key: '', ref: null, text: '' };
        if (this._workflowFormatCache.key === key && this._workflowFormatCache.ref === workflow.json) {
            return this._workflowFormatCache.text;
        }
        const text = JSON.stringify(workflow.json, null, 2);
        this._workflowFormatCache = { key, ref: workflow.json, text };
        return text;
    },

    jumpToSettingsSection(sectionId) {
        const root = this.root?.querySelector('#cps-settings-root');
        if (!root) return;
        const target = String(sectionId || 'connection');
        if (!root.querySelector('[data-settings-shell="1"]')) {
            this.renderSettings({ preserveScroll: false });
        }
        const sectionEl = root.querySelector(`.cps-settings-section[data-section="${target}"]`);
        if (!sectionEl) return;
        if (sectionEl.classList.contains('is-collapsed')) {
            sectionEl.classList.remove('is-collapsed');
            this.collapsedSections?.delete(target);
            const icon = sectionEl.querySelector('[data-action="toggle-settings-section"] i');
            if (icon) icon.className = 'fa-solid fa-chevron-up';
            const headEl = sectionEl.querySelector('.cps-settings-section-head');
            if (headEl) headEl.setAttribute('aria-expanded', 'true');
            const prevMap = (this.uiState().collapsedSections && typeof this.uiState().collapsedSections === 'object')
                ? this.uiState().collapsedSections
                : {};
            setUiState({ collapsedSections: { ...prevMap, [target]: false } }, { deferSave: true });
        }
        root.querySelectorAll('.cps-settings-jump-btn[data-jump]').forEach((btn) => {
            btn.classList.toggle('is-active', btn.dataset.jump === target);
        });
        const doScroll = () => {
            try {
                if (!root.isConnected || !sectionEl.isConnected) return;
                // R8.3.1: scroll only the inner #cps-settings-root on mobile so the outer shell/header stays pinned.
                if (this.shell) this.shell.scrollTop = 0;
                if (this.root) this.root.scrollTop = 0;
                const rootRect = root.getBoundingClientRect();
                const secRect = sectionEl.getBoundingClientRect();
                root.scrollTop = Math.max(0, root.scrollTop + secRect.top - rootRect.top - 8);
            } catch {
                // ignore in headless/non-scrolling environments
            }
        };
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(doScroll);
        else doScroll();
    },

    switchSettingsSubTab(tab) {
        const mapped = LEGACY_TAB_TO_SECTION[String(tab || '')] || String(tab || 'connection');
        this.jumpToSettingsSection(mapped);
    },

    renderSettings({ preserveScroll = true } = {}) {
        const root = this.root?.querySelector('#cps-settings-root');
        if (!root) return;
        this._settingsDirty = false;
        this.ensureDbSyncApiSubscription?.();
        this.combobox?.close();
        const previousScroll = preserveScroll ? root.scrollTop : 0;
        // R8 4.2: record first visible section + its viewport offset so rebuild restores exact position (no jump-to-bottom).
        let scrollAnchor = null;
        if (preserveScroll) {
            try {
                const rootRect = root.getBoundingClientRect();
                for (const sec of root.querySelectorAll('.cps-settings-section[data-section]')) {
                    const r = sec.getBoundingClientRect();
                    if (r.bottom > rootRect.top + 8) {
                        scrollAnchor = { id: sec.dataset.section, offset: r.top - rootRect.top };
                        break;
                    }
                }
            } catch { scrollAnchor = null; }
        }
        const previousWorkflow = this.workflowDirty ? root.querySelector('#cps-workflow-json')?.value : null;
        this.settings = getSettings();
        const profile = this.currentProfile();
        if (!profile) {
            root.innerHTML = `
                <div class="cps-settings-empty">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <b>没有可用的配置档案</b>
                    <p>重新载入酒馆页面，或在设置初始化后新建一个配置档案。</p>
                </div>`;
            return;
        }
        const workflow = this.currentWorkflow();
        const fixed = this.currentFixed();
        const caps = this.capabilities();
        const profileList = Object.values(getProfiles());
        const workflowList = Object.values(getWorkflows());
        const fixedList = Object.values(getFixedPresets());
        const sizes = getSizePresets();
        const tr = this.settings.translation;
        const anchorsHtml = `
            <nav class="cps-settings-anchors" aria-label="出图设置快速定位">
                ${SETTINGS_ANCHORS.map((a, idx) => `<button type="button" class="cps-settings-jump-btn${idx === 0 ? ' is-active' : ''}" data-action="settings-jump" data-jump="${a.id}"><i class="fa-solid ${a.icon}" aria-hidden="true"></i><span>${a.label}</span></button>`).join('')}
            </nav>`;
        const servicesPaneHtml = `
            <div class="cps-global-services-note"><i class="fa-solid fa-globe"></i>以下连接与 AI 路由为全档案共用；切换配置档案不会改变这里的 ComfyUI 地址与全局 AI 服务。</div>
            ${this.connectionSectionHtml()}`;
        const pipelineCardsHtml = `
            ${this.settingsSection('models', '模型与采样覆盖', '这些是与工作流占位符对应的一套生成方案；切换档案会整套切换。', `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-model">模型文件</label>
                        ${comboControlHtml({ inputId: 'cps-model', value: profile.gen.model, placeholder: 'Checkpoint: 或 UNet: ...', list: 'models', inputAttrs: 'data-bind="profile.gen.model" data-bind-type="string"' })}
                        <span class="cps-help">同时兼容 Checkpoint 与 UNetLoader；显示前缀在注入时会自动去掉。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-sampler">采样方法</label>
                        ${comboControlHtml({ inputId: 'cps-sampler', value: profile.gen.sampler, placeholder: 'euler', list: 'samplers', inputAttrs: 'data-bind="profile.gen.sampler" data-bind-type="string"' })}
                    </div>
                    <div class="cps-field">
                        <label for="cps-scheduler">调度器</label>
                        ${comboControlHtml({ inputId: 'cps-scheduler', value: profile.gen.scheduler, placeholder: 'normal', list: 'schedulers', inputAttrs: 'data-bind="profile.gen.scheduler" data-bind-type="string"' })}
                    </div>
                    <div class="cps-field">
                        <label for="cps-vae">VAE</label>
                        ${comboControlHtml({ inputId: 'cps-vae', value: profile.gen.vae, placeholder: 'Automatic 或具体 VAE 文件', list: 'vaes', inputAttrs: 'data-bind="profile.gen.vae" data-bind-type="string"' })}
                    </div>
                    <div class="cps-field">
                        <label for="cps-clip">CLIP</label>
                        ${comboControlHtml({ inputId: 'cps-clip', value: profile.gen.clip, placeholder: 'CLIPLoader.clip_name', list: 'clips', inputAttrs: 'data-bind="profile.gen.clip" data-bind-type="string"' })}
                        <span class="cps-help">DualCLIPLoader 需要两份不同文件时，建议在工作流里手动填；%clip% 只能给一个值。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>缓存状态</label>
                        <p class="cps-note">${this.cacheIsFresh()
        ? `已缓存 ${caps.models?.length || 0} 个模型、${caps.samplers?.length || 0} 个采样器、${caps.loras?.length || 0} 个 LoRA。`
        : '还没有可用缓存。点「连接刷新数据」拉取 /object_info；也可以手动输入文件名。'}</p>
                    </div>
                </div>`)}

            ${this.settingsSection('generation', '生成参数', '宽高与步数等会写入 %width% / %height% / %steps% / %cfg% / %seed%。', `
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-size-select">预设尺寸</label>
                        <div class="cps-input-row">
                            <select id="cps-size-select" class="cps-input cps-select" data-select-action="size-preset-apply">
                                <option value="">自定义尺寸</option>
                                ${sizes.map((size) => `<option value="${htmlValue(size.id)}" ${selectedValue(profile.gen.sizePresetId, size.id)}>${htmlValue(size.label)} — ${size.width}×${size.height}</option>`).join('')}
                            </select>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="add-size-preset"><i class="fa-solid fa-plus"></i>新增预设</button>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label>宽高 <span class="cps-meta" id="cps-aspect-note"></span></label>
                        <div class="cps-input-row">
                            <input id="cps-width" class="cps-input cps-input-xs" type="number" min="64" max="8192" step="8" data-bind="profile.gen.width" data-bind-type="number" value="${htmlValue(profile.gen.width)}" aria-label="宽度">
                            <span class="cps-meta">×</span>
                            <input id="cps-height" class="cps-input cps-input-xs" type="number" min="64" max="8192" step="8" data-bind="profile.gen.height" data-bind-type="number" value="${htmlValue(profile.gen.height)}" aria-label="高度">
                            <button type="button" class="cps-icon-btn" data-action="swap-size" title="宽高互换"><i class="fa-solid fa-right-left"></i></button>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label for="cps-steps">步数</label>
                        <input id="cps-steps" class="cps-input" type="number" min="1" max="500" step="1" data-bind="profile.gen.steps" data-bind-type="number" value="${htmlValue(profile.gen.steps)}">
                    </div>
                    <div class="cps-field">
                        <label for="cps-cfg">CFG <span class="cps-meta">支持小数</span></label>
                        <input id="cps-cfg" class="cps-input" type="number" min="0" max="100" step="0.1" data-bind="profile.gen.cfg" data-bind-type="number" value="${htmlValue(profile.gen.cfg)}">
                        <span class="cps-help">Flux 蒸馏模型常用 1；常规模型通常 5–7。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-seed">种子 seed</label>
                        <div class="cps-input-row">
                            <input id="cps-seed" class="cps-input" type="number" step="1" data-bind="profile.gen.seed" data-bind-type="number" value="${htmlValue(profile.gen.seed)}">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="seed-randomize">设为 -1（随机）</button>
                        </div>
                        <span class="cps-help" id="cps-seed-hint"></span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>常用比例</label>
                        <p class="cps-note">1024×1024 适合 SDXL 方形；832×1216 适合竖图；1216×832 适合横图。宽高不是 8 的倍数时，ComfyUI 可能自动对齐。</p>
                    </div>
                </div>`)}

            ${this.settingsSection('fixed', '固定提示词与触发器', '这套固定词和触发器会随档案一起切换；编辑后即时保存。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-fixed-select">固定提示词预设</label>
                        <select id="cps-fixed-select" class="cps-input cps-select" data-select-action="fixed-select">
                            ${fixedList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(fixed?.id, item.id)}>${htmlValue(item.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="fixed-new"><i class="fa-solid fa-plus"></i>新建</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="fixed-save"><i class="fa-solid fa-floppy-disk"></i>保存整套</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="fixed-rename"><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="fixed-delete"><i class="fa-solid fa-trash-can"></i>删除</button>
                    </div>
                </div>
                <div class="cps-trigger-row">
                    <label class="cps-switch">
                        <input type="checkbox" data-bind="fixed.triggers.enabled" data-bind-type="boolean" ${checkbox(fixed?.triggers?.enabled !== false)}>
                        <span class="cps-switch-track"></span>
                    </label>
                    <div class="cps-trigger-copy">
                        <b>提示词触发器</b>
                        <span class="cps-meta">读聊天/编辑区/角色名，命中后追加固定词、替换词或启用 LoRA。</span>
                    </div>
                    <span class="cps-pill cps-pill-accent" id="cps-trigger-badge"></span>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="fixed-write-triggers"><i class="fa-solid fa-list-check"></i>编写触发器</button>
                </div>
                ${this.fixedPromptField(fixed, 'pre', '固定正面提示词（前置）', '总在动态标签之前；适合放画质和风格基础词。')}
                ${this.fixedPromptField(fixed, 'post', '后置固定正面提示词（后置）', '总在动态标签之后；适合放画面收尾、统一氛围。')}
                ${this.fixedPromptField(fixed, 'negative', '固定负面提示词', '与触发器追加的负面词合并后写入 %negative_prompt%。')}
                <div class="cps-form-actions cps-form-actions-left">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="fixed-save"><i class="fa-solid fa-floppy-disk"></i>保存固定词预设</button>
                    <span class="cps-meta">编辑内容会即时写入设置，保存按钮用于确认更新时间和整套内容。</span>
                </div>`)}

            ${this.settingsSection('lora', 'LoRA 堆叠', '启用的 LoRA 会优先填入工作流中的 LoRALoader；没有可用节点时按兼容设置拼入提示词。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-lora-search">添加 LoRA</label>
                        <div class="cps-input-row cps-lora-add-row">
                            ${comboControlHtml({ inputId: 'cps-lora-search', placeholder: '可搜索，也可手动输入文件名', list: 'loras' })}
                            <button type="button" class="cps-btn cps-btn-primary" data-action="lora-add"><i class="fa-solid fa-plus"></i>添加</button>
                        </div>
                        <span class="cps-help">列表来自 ComfyUI 的 LoraLoader / rgthree；刷新连接后更新。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>兼容设置</label>
                        <label class="cps-check"><input type="checkbox" data-bind="profile.fixLoraSyntax" data-bind-type="boolean" ${checkbox(profile.fixLoraSyntax)}><span>修复 LoRA 语法（自动补全缺失强度）</span></label>
                        <label class="cps-check"><input type="checkbox" data-bind="profile.fallbackPromptLoras" data-bind-type="boolean" ${checkbox(profile.fallbackPromptLoras)}><span>节点不够时把 &lt;lora:...&gt; 拼入提示词</span></label>
                    </div>
                </div>
                <div class="cps-lora-list">
                    ${this.loraRowsHtml(profile)}
                </div>`)}

            ${this.settingsSection('workflow', '工作流', '这里编辑的是 ComfyUI 的 API Format。占位符可在「简易修改」里一键绑定。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-workflow-select">工作流预设</label>
                        <select id="cps-workflow-select" class="cps-input cps-select" data-select-action="workflow-select">
                            ${workflowList.length
        ? workflowList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(workflow?.id, item.id)}>${htmlValue(item.name)}</option>`).join('')
        : '<option value="">还没有工作流，请导入 API JSON</option>'}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-rename" ${workflow ? '' : 'disabled'}><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="workflow-delete" ${workflow ? '' : 'disabled'}><i class="fa-solid fa-trash-can"></i>删除</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="workflow-import"><i class="fa-solid fa-file-import"></i>导入 API JSON</button>
                    </div>
                </div>
                <div class="cps-settings-row" style="margin-top:8px">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-builtin-wf-select">一键加载内置工作流模板</label>
                        <div class="cps-input-row">
                            <select id="cps-builtin-wf-select" class="cps-input cps-select">
                                <option value="">-- 选择要导入的内置模板（不点「导入模板」不会生效） --</option>
                                ${(BUILTIN_WORKFLOW_TEMPLATES || []).map((tpl) => `<option value="${htmlValue(tpl.id)}">${htmlValue(tpl.name)} · ${htmlValue(tpl.description || '')}</option>`).join('')}
                            </select>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-v25-act="load-builtin-wf"><i class="fa-solid fa-download"></i>导入模板</button>
                        </div>
                        <span class="cps-meta">说明：上方「工作流预设」才是当前生效主工作流；导入模板后可直接在上方切换或删除，并在下方 JSON 框 / 简易修改 / 可视化中编辑。</span>
                    </div>
                </div>
                <div class="cps-settings-grid cps-settings-grid-2" style="margin-top:8px">
                    <div class="cps-field">
                        <label for="cps-slot-inpaint-wf">局部重绘工作流（可选）</label>
                        <select id="cps-slot-inpaint-wf" class="cps-input cps-select" data-v25-profile-slot="inpaintWorkflowId">
                            <option value="">使用内置默认局部重绘工作流（自动复用当前档案模型与采样参数）</option>
                            ${workflowList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(profile.inpaintWorkflowId || '', item.id)}>${htmlValue(item.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-field">
                        <label for="cps-slot-upscale-wf">修脸 / 高清放大工作流（可选）</label>
                        <select id="cps-slot-upscale-wf" class="cps-input cps-select" data-v25-profile-slot="upscaleDetailerWorkflowId">
                            <option value="">未配置（灯箱隐藏修脸/高清按钮）</option>
                            ${workflowList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(profile.upscaleDetailerWorkflowId || '', item.id)}>${htmlValue(item.name)}</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="cps-workflow-status-row">
                    <span class="cps-status" id="cps-workflow-status">正在检查…</span>
                    <span class="cps-meta" id="cps-workflow-dirty"></span>
                </div>
                <textarea id="cps-workflow-json" class="cps-code-editor" spellcheck="false" aria-label="工作表 JSON">${htmlValue(this._getCachedWorkflowText(workflow))}</textarea>
                <div class="cps-workflow-warning" id="cps-workflow-warning"></div>
                <div class="cps-form-actions cps-form-actions-left">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="workflow-save"><i class="fa-solid fa-floppy-disk"></i>保存工作流</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-simple-map"><i class="fa-solid fa-list"></i>简易修改</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-visualize"><i class="fa-solid fa-diagram-project"></i>可视化</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="workflow-format"><i class="fa-solid fa-align-left"></i>格式化</button>
                </div>
                <div class="cps-token-bar" title="可用的占位符">${PLACEHOLDERS.map((item) => `<span class="cps-token-chip" title="${htmlValue(item.description || item.label)}">${htmlValue(item.token)} <b>${htmlValue(item.label)}</b></span>`).join('')}</div>`)}`;
        const zoneOneHtml = `
            <section class="cps-settings-zone" data-settings-zone="pipeline">
                <div class="cps-settings-zone-head">
                    <span class="cps-settings-zone-badge">分区一</span>
                    <div><b>配置档案与出图管线</b><span class="cps-meta">先选定 / 管理当前配置档案，再编辑随档案整套切换的 5 项出图管线。</span></div>
                </div>
                ${this.profileSectionHtml(profile, profileList, workflow, fixed)}
                <div class="cps-profile-scope-group" data-profile-scope-group="1">
                    <div class="cps-profile-scope-head"><i class="fa-solid fa-layer-group"></i><span>当前正在编辑档案：<b>${htmlValue(profile.name)}</b>（以下 5 项随档案整套切换）</span></div>
                    ${pipelineCardsHtml}
                </div>
            </section>`;
        const zoneTwoHtml = `
            <section class="cps-settings-zone" data-settings-zone="assignment">
                <div class="cps-settings-zone-head">
                    <span class="cps-settings-zone-badge">分区二</span>
                    <div><b>场景档案分配 &amp; 剧情出图联动</b><span class="cps-meta">为不同功能分别指定配置档案，并管理插图、漫画、数据库与动态状态联动。</span></div>
                </div>
                ${this.taskProfilesSectionHtml(profileList, workflowList, fixedList)}
                ${this.chatIllustrationSettingsSectionHtml ? this.chatIllustrationSettingsSectionHtml() : ''}
                ${this.dbSyncSettingsSectionHtml ? this.dbSyncSettingsSectionHtml() : ''}
                ${this.dynamicStateSettingsSectionHtml()}
                ${this.rpFloatWindowSettingsSectionHtml()}
                ${this.worldWorkspacesSectionHtml(profileList, workflowList, fixedList)}
            </section>`;
        const zoneThreeHtml = `
            <section class="cps-settings-zone" data-settings-zone="global">
                <div class="cps-settings-zone-head">
                    <span class="cps-settings-zone-badge">分区三</span>
                    <div><b>全局基础服务（全档案共用）</b><span class="cps-meta">连接、AI 路由、三端提示词审查、引擎规则与数据备份，切换档案不会改变这些设置。</span></div>
                </div>
                <div class="cps-global-services-note"><i class="fa-solid fa-globe"></i>以下连接与 AI 路由为全档案共用；切换配置档案不会改变这里的 ComfyUI 地址与全局 AI 服务。</div>
                ${this.connectionSectionHtml()}
                ${this.aiSettingsSectionHtml(tr)}
                ${this.promptHubSettingsSectionHtml ? this.promptHubSettingsSectionHtml() : ''}
                ${this.engineRulesSectionHtml()}
                ${this.storagePolicyV25SectionHtml()}
                ${this.settingsSection('storage', '数据与备份', '标签库、编辑区预设、历史与图片缓存保存在当前浏览器 IndexedDB；档案、工作流、固定提示词和连接参数保存在酒馆设置。', `
                <div class="cps-storage-summary">
                    <span class="cps-pill">分类 <b id="cps-storage-category-count">${this.categories.length}</b></span>
                    <span class="cps-pill">标签 <b id="cps-storage-tag-count">${this.tags.length}</b></span>
                    <span class="cps-pill">编辑预设 <b id="cps-storage-preset-count">${this.presets.length}</b></span>
                    <span class="cps-pill">历史 <b id="cps-storage-history-count">${this.historyCount}</b></span>
                </div>
                <div class="cps-storage-persistence" id="cps-storage-persistence-line"><span class="cps-meta">持久化存储状态检测中…</span></div>
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label>全量备份导出</label>
                        <label class="cps-check"><input type="checkbox" id="cps-export-include-history" ${checkbox(this.exportIncludeHistory)}><span>包含生图历史</span></label>
                        <label class="cps-check"><input type="checkbox" id="cps-export-include-images" ${checkbox(this.exportIncludeImages)}><span>包含历史图片（体积可能很大）</span></label>
                        <div class="cps-btn-row">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="export-data"><i class="fa-solid fa-file-export"></i>导出全量 JSON</button>
                        </div>
                    </div>
                    <div class="cps-field">
                        <label>全量备份恢复</label>
                        <p class="cps-note">导入会覆盖当前扩展设置和 IndexedDB 中的标签库、预设与历史。建议先导出当前备份。</p>
                        <div class="cps-btn-row">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="import-data"><i class="fa-solid fa-file-import"></i>选择备份文件导入</button>
                            <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="clear-history"><i class="fa-solid fa-broom"></i>清空生图历史</button>
                        </div>
                    </div>
                </div>
                <div class="cps-storage-maintenance" id="cps-storage-maintenance-row">
                    <div class="cps-storage-maintenance-title"><i class="fa-solid fa-screwdriver-wrench"></i>快捷清理维护</div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-er-act="sanitize-aliases"><i class="fa-solid fa-wand-sparkles"></i>清洗历史冗余中文别名</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-er-act="reset-ledger"><i class="fa-solid fa-rotate-left"></i>重置已扫标签账本</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-er-act="clear-seed-bookmarks"><i class="fa-solid fa-trash-can"></i>清空种子收藏夹</button>
                    </div>
                </div>
                <div class="cps-note-block">
                    <b>存储边界</b>
                    <p>导出的全量 JSON 可跨浏览器恢复；设置中的翻译 API Key 也会包含在备份里，请妥善保管。卸载扩展不会自动删除 IndexedDB，除非在扩展管理器里执行「Clean extension data」。</p>
                </div>
                <div class="cps-meta" style="margin-top:10px;opacity:.75;font-size:12px;">ComfyUI 全能提示词工作台 · v2.5.0 · 零构建原生 ESM</div>`)}`;
        root.innerHTML = `
            <div data-settings-shell="1">
                <div class="cps-settings-head">
                    <div>
                        <b>出图设置</b>
                        <span class="cps-meta" id="cps-settings-head-meta">当前档案：${htmlValue(profile.name)} · 所有改动自动保存在酒馆设置中</span>
                    </div>
                    <span class="cps-status ${this.connectionError ? 'cps-status-error' : (this.cacheIsFresh() ? 'cps-status-done' : '')}" id="cps-settings-status-line">${htmlValue(this.connectionStatusShort())}</span>
                </div>
                ${anchorsHtml}
                <div class="cps-settings-sections-stack" id="cps-settings-sections-stack">
                    ${zoneOneHtml}
                    ${zoneTwoHtml}
                    ${zoneThreeHtml}
                </div>
            </div>`;
        const stackEl = root.querySelector('#cps-settings-sections-stack') || root;
        if (previousWorkflow !== null && previousWorkflow !== undefined) {
            const textarea = stackEl.querySelector('#cps-workflow-json');
            if (textarea) {
                textarea.value = previousWorkflow;
                this.workflowDirty = true;
            }
        }
        const restoreSettingsScroll = () => {
            if (!preserveScroll || !scrollAnchor) {
                root.scrollTop = previousScroll;
                return;
            }
            const el = root.querySelector(`.cps-settings-section[data-section="${scrollAnchor.id}"]`);
            if (!el) { root.scrollTop = previousScroll; return; }
            const rr = root.getBoundingClientRect();
            const top = el.getBoundingClientRect().top - rr.top;
            root.scrollTop += (top - scrollAnchor.offset);
        };
        restoreSettingsScroll();
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => {
                try { restoreSettingsScroll(); } catch { /* ignore */ }
            });
        }
        this.updateConnectionStatusUI();
        this.updateTranslationFieldsVisibility();
        this.refreshPromptHubCardSummaries?.();
        this.updateWorkflowValidationUI();
        this.updateFixedTriggerBadge();
        this.updateAspectNote();
        this.updateSeedHint();
        this.updateStorageCountsUI();
        this.bindAiRoutingPanelEvents(stackEl);
        this.bindAiPromptPresetEvents(stackEl);
        this.bindStorageMaintenanceEvents(stackEl);
        this.bindEngineRulesEvents(stackEl);
        this.bindV25SettingsEvents(stackEl);
        this.refreshStoragePersistenceUI();
    },

    worldWorkspacesSectionHtml(profileList = []) {
        const workspaces = getWorldWorkspaces();
        const active = getActiveWorldWorkspace();
        const profileNameById = new Map((profileList || []).map((p) => [p.id, p.name]));
        return this.settingsSection('world-workspaces', '世界观套件（多画风一键切换）', '将配置档案、工作流与固定提示词打包为世界观套件，可手动一键切换，也可按角色卡关键词自动匹配。', `
            <div class="cps-v25-ws-list">
                ${workspaces.length ? workspaces.map((ws) => {
                    const isCurrent = active?.id === ws.id;
                    const profName = ws.dailyProfileId ? (profileNameById.get(ws.dailyProfileId) || ws.dailyProfileId) : '未绑定（沿用当前档案）';
                    const kwList = (ws.cardKeywords && ws.cardKeywords.length ? ws.cardKeywords : ws.boundCards) || [];
                    return `
                    <div class="cps-v25-ws-row ${isCurrent ? 'is-active' : ''}">
                        <div class="cps-v25-ws-info">
                            <div class="cps-v25-ws-title-line"><b>${htmlValue(ws.name)}</b>${isCurrent ? '<span class="cps-pill cps-pill-accent">已启用</span>' : ''}</div>
                            <span class="cps-meta">绑定档案：${htmlValue(profName)} · 自动匹配关键词：${htmlValue(kwList.join(', ') || '未设置')}</span>
                        </div>
                        <div class="cps-btn-row">
                            <button type="button" class="cps-btn cps-btn-primary cps-btn-xs" data-v25-act="ws-apply" data-ws-id="${htmlValue(ws.id)}">${isCurrent ? '已启用' : '切换'}</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-v25-act="ws-edit" data-ws-id="${htmlValue(ws.id)}"><i class="fa-solid fa-pen"></i>编辑</button>
                            ${ws.builtin ? '' : `<button type="button" class="cps-btn cps-btn-danger-outline cps-btn-xs" data-v25-act="ws-delete" data-ws-id="${htmlValue(ws.id)}" title="删除自定义套件"><i class="fa-solid fa-trash-can"></i></button>`}
                        </div>
                    </div>`;
                }).join('') : '<div class="cps-meta">还没有世界观套件，可在下方新建并将当前配置档案保存为套件。</div>'}
            </div>
            <input id="cps-v25-ws-edit-id" type="hidden" value="">
            <div class="cps-settings-grid cps-settings-grid-3" style="margin-top:10px">
                <label class="cps-field"><span>套件名称</span><input id="cps-v25-ws-name" class="cps-input cps-input-sm" type="text" placeholder="如：古风仙侠 / 现代写实"></label>
                <label class="cps-field"><span>绑定配置档案</span><select id="cps-v25-ws-profile" class="cps-input cps-select cps-input-sm"><option value="">不切换档案（沿用当前）</option>${profileList.map((p) => `<option value="${htmlValue(p.id)}">${htmlValue(p.name)}</option>`).join('')}</select></label>
                <label class="cps-field"><span>角色卡自动匹配关键词（逗号分隔）</span><input id="cps-v25-ws-keywords" class="cps-input cps-input-sm" type="text" placeholder="如：古风, 仙侠, 修仙"></label>
            </div>
            <div class="cps-form-actions cps-form-actions-left" style="margin-top:8px">
                <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" id="cps-v25-ws-submit" data-v25-act="ws-create"><i class="fa-solid fa-plus"></i>保存为世界观套件</button>
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" id="cps-v25-ws-cancel-edit" data-v25-act="ws-cancel-edit" hidden>取消编辑</button>
                <span class="cps-meta" id="cps-v25-ws-form-hint"></span>
            </div>`);
    },

    dynamicStateSettingsSectionHtml() {
        const ds = getDynamicStateSettings();
        return this.settingsSection('dynamic-state', '角色动态状态叠加（纯开关控制）', '开启后，出图时会自动读取当前剧情实时快照（情绪/天气时段/战损湿身/生理发情/孕期体型）作为临时修饰词叠加，绝不改写永久角色外貌与衣柜档案；关闭则完全不注入。', `
            <label class="cps-check"><input type="checkbox" data-v25-ds="enabled" ${checkbox(ds.enabled)}><b>启用动态状态叠加（总开关）</b></label>
            <div class="cps-settings-grid cps-settings-grid-3" style="margin-top:8px">
                <label class="cps-check"><input type="checkbox" data-v25-ds="emotion" ${checkbox(ds.emotion !== false)}><span>表情情绪</span></label>
                <label class="cps-check"><input type="checkbox" data-v25-ds="environment" ${checkbox(ds.environment !== false)}><span>天气时段氛围</span></label>
                <label class="cps-check"><input type="checkbox" data-v25-ds="damage" ${checkbox(ds.damage !== false)}><span>战损湿身状态</span></label>
                <label class="cps-check"><input type="checkbox" data-v25-ds="physiology" ${checkbox(ds.physiology !== false)}><span>生理潮红汗湿</span></label>
                <label class="cps-check"><input type="checkbox" data-v25-ds="pregnancy" ${checkbox(ds.pregnancy !== false)}><span>孕期体型变化</span></label>
            </div>
            <div style="margin-top:8px">
                <label class="cps-check"><input type="checkbox" data-v25-ds="phoneRemoteToy" ${checkbox(ds.phoneRemoteToy === true)}><span>⚡ 联动小手机中控台状态（仅中控台开启且命中该角色时临时叠加隐忍/脸红神态，默认关）</span></label>
            </div>`);
    },

    rpFloatWindowSettingsSectionHtml() {
        const rp = getRpFloatWindowSettings();
        return this.settingsSection('rp-float', 'RP 悬浮轻窗（默认关闭）', '开启后在酒馆界面边缘提供小巧可拖拽悬浮窗，随时查看最新生成图与一键快捷出图，无需打开完整工作台。', `
            <label class="cps-check"><input type="checkbox" data-v25-rp="enabled" ${checkbox(rp.enabled)}><b>启用酒馆 RP 悬浮轻窗</b></label>
            <div class="cps-settings-grid cps-settings-grid-2" style="margin-top:8px">
                <label class="cps-field"><span>默认停靠位置</span><select class="cps-input cps-select cps-input-sm" data-v25-rp="edge"><option value="right" ${selectedValue(rp.edge || 'right', 'right')}>右侧</option><option value="left" ${selectedValue(rp.edge || 'right', 'left')}>左侧</option></select></label>
                <label class="cps-field"><span>不透明度 (0.3 – 1.0)</span><input class="cps-input cps-input-sm" type="number" step="0.05" min="0.3" max="1" data-v25-rp="opacity" value="${htmlValue(rp.opacity ?? 0.92)}"></label>
            </div>`);
    },

    storagePolicyV25SectionHtml() {
        const sp = getStoragePolicy();
        return this.settingsSection('storage-policy-v25', '磁盘落盘、候选图与显存管理', '控制成图是否同步写入酒馆服务器磁盘目录、多图候选抽卡张数，以及出图空闲后的 ComfyUI 显存自动释放策略。', `
            <div class="cps-settings-grid cps-settings-grid-3">
                <label class="cps-check"><input type="checkbox" data-v25-storage="persistImagesToDisk" ${checkbox(sp.persistImagesToDisk)}><span>成图同步落盘至酒馆磁盘（/api/images/upload）</span></label>
                <label class="cps-field"><span>单次抽卡候选张数</span><select class="cps-input cps-select cps-input-sm" data-v25-storage="candidateCount">${[1, 2, 4].map((n) => `<option value="${n}" ${selectedValue(String(sp.candidateCount || 1), String(n))}>${n} 张</option>`).join('')}</select></label>
                <label class="cps-field"><span>空闲自动释放显存（分钟，0=关闭）</span><input class="cps-input cps-input-sm" type="number" min="0" max="120" step="1" data-v25-storage="autoFreeMemoryIdleMinutes" value="${htmlValue(sp.autoFreeMemoryIdleMinutes ?? 0)}"></label>
            </div>
            <div class="cps-form-actions cps-form-actions-left" style="margin-top:8px">
                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="free-comfy-vram"><i class="fa-solid fa-broom"></i>🧹 立即释放 ComfyUI 显存</button>
            </div>`);
    },

    bindV25SettingsEvents(root) {
        if (!root || root.dataset.v25Bound === '1') return;
        root.dataset.v25Bound = '1';
        root.addEventListener('change', (ev) => {
            const target = ev.target;
            if (!target) return;
            if (target.dataset.taskProfile) {
                const key = target.dataset.taskProfile;
                saveTaskProfiles({ [key]: String(target.value || '') });
                this.updateTaskProfileRowSummary?.(key);
                toast('各功能专用配置档案分配已保存。', 'info');
                return;
            }
            if (target.dataset.v25Ds) {
                const key = target.dataset.v25Ds;
                saveDynamicStateSettings({ [key]: Boolean(target.checked) });
                try { this.renderRpFloatWindow?.(); } catch { /* ignore */ }
                toast('动态状态叠加设置已保存。', 'info');
                return;
            }
            if (target.dataset.v25Rp) {
                const key = target.dataset.v25Rp;
                const val = target.type === 'checkbox' ? Boolean(target.checked) : (target.type === 'number' ? Number(target.value) : target.value);
                saveRpFloatWindowSettings({ [key]: val });
                this.renderRpFloatWindow?.();
                toast('RP 悬浮轻窗设置已更新。', 'info');
                return;
            }
            if (target.dataset.v25Storage) {
                const key = target.dataset.v25Storage;
                const val = target.type === 'checkbox' ? Boolean(target.checked) : Number(target.value);
                saveStoragePolicy({ [key]: val });
                toast('存储与显存策略已保存。', 'info');
                return;
            }
            if (target.dataset.v25ProfileSlot) {
                const key = target.dataset.v25ProfileSlot;
                const wfId = target.value || '';
                const profile = this.currentProfile();
                if (profile) {
                    updateActiveProfile({ [key]: wfId });
                    const slotKey = key === 'inpaintWorkflowId' ? 'inpaintWorkflow' : (key === 'upscaleDetailerWorkflowId' ? 'upscaleDetailerWorkflow' : '');
                    if (slotKey) {
                        const wf = wfId ? getWorkflows()[wfId] : null;
                        try { setProfileWorkflowSlot(profile.id, slotKey, wf?.json || null, wfId); } catch { /* ignore */ }
                    }
                    toast('扩展工作流槽位已更新。', 'success');
                }
            }
        });
        root.addEventListener('click', (ev) => {
            const btn = ev.target?.closest?.('[data-v25-act]');
            if (!btn) return;
            const act = btn.dataset.v25Act;
            if (act === 'load-builtin-wf') {
                const selId = root.querySelector('#cps-builtin-wf-select')?.value;
                if (!selId) { toast('请先从下拉框选择一个内置工作流模板。', 'info'); return; }
                const tpl = (BUILTIN_WORKFLOW_TEMPLATES || []).find((t) => t.id === selId);
                if (!tpl) return;
                try {
                    importBuiltinWorkflow(tpl.id, { assignToActive: true });
                } catch {
                    const wf = saveWorkflow({ name: tpl.name, json: JSON.parse(JSON.stringify(tpl.workflow || tpl.json || {})) });
                    if (wf?.id) updateActiveProfile({ workflowId: wf.id });
                }
                this.workflowDirty = false;
                this.renderSettings();
                toast(`已导入内置工作流模板「${tpl.name}」并设为当前工作流。`, 'success');
                return;
            }
            if (act === 'ws-edit') {
                const id = btn.dataset.wsId || '';
                const ws = getWorldWorkspaces().find((item) => item.id === id);
                if (!ws) return;
                const idInput = root.querySelector('#cps-v25-ws-edit-id');
                const nameInput = root.querySelector('#cps-v25-ws-name');
                const profSelect = root.querySelector('#cps-v25-ws-profile');
                const kwInput = root.querySelector('#cps-v25-ws-keywords');
                const submitBtn = root.querySelector('#cps-v25-ws-submit');
                const cancelBtn = root.querySelector('#cps-v25-ws-cancel-edit');
                const hintEl = root.querySelector('#cps-v25-ws-form-hint');
                if (idInput) idInput.value = ws.id;
                if (nameInput) nameInput.value = ws.name || '';
                if (profSelect) profSelect.value = ws.dailyProfileId || '';
                const kws = (ws.cardKeywords && ws.cardKeywords.length ? ws.cardKeywords : ws.boundCards) || [];
                if (kwInput) kwInput.value = kws.join(', ');
                if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i>更新世界观套件';
                if (cancelBtn) cancelBtn.hidden = false;
                if (hintEl) hintEl.textContent = `正在编辑：${ws.name}`;
                nameInput?.focus?.();
                return;
            }
            if (act === 'ws-cancel-edit') {
                const idInput = root.querySelector('#cps-v25-ws-edit-id');
                const nameInput = root.querySelector('#cps-v25-ws-name');
                const profSelect = root.querySelector('#cps-v25-ws-profile');
                const kwInput = root.querySelector('#cps-v25-ws-keywords');
                const submitBtn = root.querySelector('#cps-v25-ws-submit');
                const cancelBtn = root.querySelector('#cps-v25-ws-cancel-edit');
                const hintEl = root.querySelector('#cps-v25-ws-form-hint');
                if (idInput) idInput.value = '';
                if (nameInput) nameInput.value = '';
                if (profSelect) profSelect.value = '';
                if (kwInput) kwInput.value = '';
                if (submitBtn) submitBtn.innerHTML = '<i class="fa-solid fa-plus"></i>保存为世界观套件';
                if (cancelBtn) cancelBtn.hidden = true;
                if (hintEl) hintEl.textContent = '';
                return;
            }
            if (act === 'ws-create') {
                const editId = String(root.querySelector('#cps-v25-ws-edit-id')?.value || '').trim();
                const name = String(root.querySelector('#cps-v25-ws-name')?.value || '').trim();
                if (!name) { toast('请输入世界观套件名称。', 'warning'); return; }
                const profileId = String(root.querySelector('#cps-v25-ws-profile')?.value || '').trim();
                const cardKeywords = String(root.querySelector('#cps-v25-ws-keywords')?.value || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean);
                saveWorldWorkspace({
                    ...(editId ? { id: editId } : {}),
                    name,
                    dailyProfileId: profileId,
                    profileId,
                    cardKeywords,
                    boundCards: cardKeywords,
                });
                this.renderSettings();
                this.renderRpFloatWindow?.();
                toast(editId ? `已更新世界观套件「${name}」。` : `已保存世界观套件「${name}」。`, 'success');
                return;
            }
            if (act === 'ws-apply') {
                const id = btn.dataset.wsId || '';
                if (id) {
                    setActiveWorkspaceId(id);
                    this.applyWorldWorkspace?.(id);
                    this.renderSettings();
                }
                return;
            }
            if (act === 'ws-delete') {
                const id = btn.dataset.wsId || '';
                if (id) {
                    try {
                        deleteWorldWorkspace(id);
                        this.renderSettings();
                        this.renderRpFloatWindow?.();
                        toast('已删除世界观套件。', 'info');
                    } catch (err) {
                        toast(err?.message || '删除失败。', 'warning');
                    }
                }
            }
        });
    },

    async refreshStoragePersistenceUI() {
        const el = this.root?.querySelector('#cps-storage-persistence-line');
        if (!el) return;
        const info = await getStoragePersistenceInfo();
        if (!el.isConnected) return;
        const stateLabel = info.persisted ? '已开启' : '未授权';
        const detail = info.persisted
            ? '浏览器已授予持久化存储，降低被自动清理的风险'
            : (info.supported ? '可在浏览器站点设置中允许持久化存储，或保持定期导出备份' : '当前浏览器不支持持久化存储 API');
        const usage = info.quota > 0
            ? `已用约 ${info.usageMB} MB / 可用配额约 ${info.quotaMB} MB`
            : (info.usage ? `已用约 ${info.usageMB} MB` : '暂无法估算已用空间');
        el.innerHTML = `<span class="cps-pill">持久化存储：<b>${htmlValue(stateLabel)}</b></span><span class="cps-meta">${htmlValue(detail)} · ${htmlValue(usage)}</span>`;
    },

    connectionSectionHtml() {
        return this.settingsSection('connection', 'ComfyUI 连接', '数据刷新后，下面的模型与采样器下拉框会自动填充。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-api-url">API 地址</label>
                        <div class="cps-input-row">
                            <input id="cps-api-url" class="cps-input" type="url" data-bind="connection.apiUrl" data-bind-type="string" value="${htmlValue(this.settings.connection.apiUrl)}" placeholder="http://127.0.0.1:8188">
                            <button type="button" class="cps-btn cps-btn-primary" data-action="connection-refresh"><i class="fa-solid fa-rotate"></i>连接刷新数据</button>
                            <button type="button" class="cps-btn cps-btn-ghost" data-action="free-comfy-vram" title="调用 ComfyUI /free 接口释放显存并卸载闲置模型">🧹 释放显存</button>
                        </div>
                        <span class="cps-help">直连 ComfyUI 时通常填 http://127.0.0.1:8188；局域网换成对应 IP。</span>
                    </div>
                </div>
                <div class="cps-connection-status" id="cps-connection-status">
                    <span class="cps-dot" id="cps-connection-dot"></span>
                    <div><b id="cps-connection-status-text"></b><span class="cps-meta" id="cps-connection-detail"></span></div>
                </div>
                <div class="cps-settings-grid cps-settings-grid-3">
                    <div class="cps-field">
                        <label for="cps-concurrency-number">并发请求上限 <span class="cps-meta">1–10</span></label>
                        <div class="cps-input-row">
                            <input id="cps-concurrency-range" type="range" min="1" max="10" step="1" data-bind="connection.concurrency" data-bind-type="number" value="${htmlValue(this.settings.connection.concurrency)}">
                            <input id="cps-concurrency-number" class="cps-input cps-input-xs" type="number" min="1" max="10" step="1" data-bind="connection.concurrency" data-bind-type="number" value="${htmlValue(this.settings.connection.concurrency)}">
                        </div>
                        <span class="cps-help">超过上限的请求会留在前端队列里，按顺序提交。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-timeout">请求超时时间（秒）</label>
                        <input id="cps-timeout" class="cps-input" type="number" min="30" max="7200" step="30" data-bind="connection.timeoutSec" data-bind-type="number" value="${htmlValue(this.settings.connection.timeoutSec)}">
                        <span class="cps-help">默认 1800 秒（30 分钟）。超时只停止前端等待，不会自动删除 ComfyUI 上的任务。</span>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>跨域提示</label>
                        <p class="cps-note">如果刷新时报「Failed to fetch」，给 ComfyUI 启动参数加 <code>--enable-cors-header "*"</code> 后重启。浏览器直连时这一步几乎必须。</p>
                    </div>
                </div>`);
    },

    globalServiceSummary() {
        const conn = this.connectionError
            ? 'ComfyUI 连接异常'
            : this.cacheIsFresh()
                ? `ComfyUI 已连 · ${this.capabilities().models?.length || 0}模型`
                : 'ComfyUI 未连接';
        const tr = getSettings().translation || {};
        const ai = tr.provider === 'api'
            ? (tr.apiUrl && tr.model ? '副 API 就绪' : '副 API 未配置')
            : '酒馆 LLM 就绪';
        return `${conn} | ${ai}`;
    },

    globalServicesSectionHtml(tr) {
        const collapsed = this.collapsedSections.has('global-services') || Boolean(this.uiState().globalServiceCollapsed);
        return `
            <section class="cps-settings-section cps-global-services ${collapsed ? 'is-collapsed' : ''}" data-section="global-services">
                <div class="cps-settings-section-head" data-action="toggle-settings-section" data-section="global-services" role="button" tabindex="0" aria-expanded="${!collapsed}">
                    <div>
                        <b>全局服务（全档案共用）</b>
                        <span class="cps-meta" id="cps-global-summary">${htmlValue(this.globalServiceSummary())}</span>
                    </div>
                    <span class="cps-section-chevron" aria-hidden="true"><i class="fa-solid fa-chevron-${collapsed ? 'down' : 'up'}"></i></span>
                </div>
                <div class="cps-settings-section-body">
                    <div class="cps-global-services-note"><i class="fa-solid fa-globe"></i>以下连接配置所有配置档案共用；切换配置档案不会改变这里的 ComfyUI 地址与全局 AI 服务。</div>
                    ${this.connectionSectionHtml()}
                    ${this.aiSettingsSectionHtml(tr)}
                </div>
            </section>`;
    },

    taskProfilesSectionHtml(profileList = [], workflowList = [], fixedList = []) {
        const tp = getTaskProfiles();
        const activeProfile = profileList.find((p) => p.id === (this.currentProfile?.()?.id || getSettings().activeProfileId)) || profileList[0] || { name: '当前档案' };
        const wfName = (id) => (workflowList.find((w) => w.id === id) || {}).name || '未绑定工作流';
        const fixedName = (id) => (fixedList.find((f) => f.id === id) || {}).name || '未绑定固定词';
        const describe = (boundId) => {
            const p = boundId ? profileList.find((x) => x.id === boundId) : null;
            const target = p || activeProfile;
            const prefix = p ? '' : `跟随当前档案「${activeProfile.name}」 · `;
            return `${prefix}工作流：${wfName(target.workflowId)} · 固定词：${fixedName(target.fixedPresetId)}`;
        };
        const rows = [
            { key: 'workbench', label: '标签工作台默认出图', icon: 'fa-pen-ruler', hint: '工作台直接点「生成」时使用；空 = 跟随当前激活档案' },
            { key: 'chatIllustration', label: '正文自然插图', icon: 'fa-image', hint: '正文插图分镜与自动出图专用档案' },
            { key: 'comic', label: '剧情多宫格漫画', icon: 'fa-film', hint: '楼层漫画与漫画工坊默认使用的专用档案' },
            { key: 'statusbar', label: '状态栏联动回退', icon: 'fa-mobile-screen', hint: '状态栏未指定档案时的回退档案' },
            { key: 'phone', label: '小手机联动回退', icon: 'fa-phone', hint: '小手机未指定档案时的回退档案' },
        ];
        return this.settingsSection('task-profiles', '各功能专用配置档案分配', '为每个功能单独指定配置档案（例如立绘用写实档案、电影插图用另一套、漫画用线稿档案）；留空则跟随当前激活档案。', `
            <div class="cps-task-profiles-list">
                ${rows.map((r) => {
                    const bound = String(tp?.[r.key] || '');
                    const selectedId = bound && profileList.some((p) => p.id === bound) ? bound : '';
                    return `
                    <div class="cps-task-profile-row" data-task-profile-row="${r.key}">
                        <div class="cps-task-profile-main">
                            <label for="cps-task-profile-${r.key}"><i class="fa-solid ${r.icon}"></i>${htmlValue(r.label)}</label>
                            <span class="cps-help">${htmlValue(r.hint)}</span>
                        </div>
                        <div class="cps-task-profile-control">
                            <select id="cps-task-profile-${r.key}" class="cps-input cps-select" data-task-profile="${r.key}">
                                <option value="">跟随当前激活档案（${htmlValue(activeProfile.name)}）</option>
                                ${profileList.map((p) => `<option value="${htmlValue(p.id)}" ${selectedId === p.id ? 'selected' : ''}>${htmlValue(p.name)}</option>`).join('')}
                            </select>
                            <span class="cps-meta cps-task-profile-summary" data-task-profile-summary="${r.key}">${htmlValue(describe(selectedId))}</span>
                        </div>
                    </div>`;
                }).join('')}
            </div>`);
    },

    updateTaskProfileRowSummary(key) {
        const root = this.root?.querySelector('#cps-settings-root') || this.root;
        if (!root) return;
        const sel = root.querySelector(`[data-task-profile="${key}"]`);
        const summaryEl = root.querySelector(`[data-task-profile-summary="${key}"]`);
        if (!sel || !summaryEl) return;
        const profiles = getProfiles();
        const profileList = Object.values(profiles);
        const active = profileList.find((p) => p.id === (this.currentProfile?.()?.id || getSettings().activeProfileId)) || profileList[0];
        const chosen = sel.value && profiles[sel.value] ? profiles[sel.value] : active;
        const wf = getWorkflows()[chosen?.workflowId];
        const fx = getFixedPresets()[chosen?.fixedPresetId];
        const prefix = sel.value ? '' : `跟随当前档案「${active?.name || ''}」 · `;
        summaryEl.textContent = `${prefix}工作流：${wf?.name || '未绑定工作流'} · 固定词：${fx?.name || '未绑定固定词'}`;
    },

    profileSectionHtml(profile, profileList, workflow, fixed) {
        return this.settingsSection('profile', '配置档案', '一套工作流 + 固定提示词 + 模型参数，对应一条出图管线。', `
                <div class="cps-settings-row">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-profile-select">当前配置档案</label>
                        <select id="cps-profile-select" class="cps-input cps-select" data-select-action="profile-select">
                            ${profileList.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(profile.id, item.id)}>${htmlValue(item.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-btn-row-wrap">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-new"><i class="fa-solid fa-plus"></i>新建</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-duplicate"><i class="fa-solid fa-copy"></i>复制</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-rename"><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="profile-delete"><i class="fa-solid fa-trash-can"></i>删除</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-import"><i class="fa-solid fa-file-import"></i>导入档案</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="profile-export"><i class="fa-solid fa-file-export"></i>导出档案</button>
                    </div>
                </div>
                <div class="cps-profile-save-row">
                    <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="profile-save" id="cps-profile-save"><i class="fa-solid fa-floppy-disk"></i>保存当前档案</button>
                    <span class="cps-profile-dirty ${this.profileDirty ? 'is-dirty' : ''}" id="cps-profile-dirty"><i class="fa-solid fa-circle" aria-hidden="true"></i>有未保存修改</span>
                    <span class="cps-meta" id="cps-profile-updated">${profile.updatedAt ? `上次保存：${htmlValue(formatDateTime(profile.updatedAt))}` : '尚未手动保存（修改会自动暂存）'}</span>
                </div>
                <div class="cps-meta-line">
                    <span>工作流：${workflow ? htmlValue(workflow.name) : '未绑定'}</span>
                    <span>固定词：${fixed ? htmlValue(fixed.name) : '未绑定'}</span>
                    <span>LoRA：${profile.loras?.length || 0} 个</span>
                </div>`);
    },

    markProfileDirty() {
        if (this.profileDirty) return;
        this.profileDirty = true;
        this.root?.querySelector('#cps-profile-dirty')?.classList.add('is-dirty');
    },

    clearProfileDirty() {
        this.profileDirty = false;
        this.root?.querySelector('#cps-profile-dirty')?.classList.remove('is-dirty');
    },

    async saveCurrentProfileFlow() {
        const profile = saveActiveProfileNow();
        this.clearProfileDirty();
        const updatedEl = this.root?.querySelector('#cps-profile-updated');
        if (updatedEl) updatedEl.textContent = `上次保存：${formatDateTime(profile.updatedAt)}`;
        toast(`已保存配置档案「${profile.name}」。`, 'success', { hint: `更新时间 ${formatDateTime(profile.updatedAt)}` });
    },

    apiProfileBarHtml() {
        const profiles = Object.values(getApiProfiles());
        const active = getActiveApiProfile();
        return `
            <div class="cps-api-profile-bar" id="cps-api-profile-bar">
                <div class="cps-api-profile-main">
                    <div class="cps-field cps-field-grow">
                        <label for="cps-api-profile-select">API 配置档案</label>
                        <select id="cps-api-profile-select" class="cps-input cps-select" data-select-action="api-profile-select">
                            ${profiles.map((item) => `<option value="${htmlValue(item.id)}" ${selectedValue(active?.id, item.id)}>${htmlValue(item.name)}${item.provider === 'api' && item.model ? ` · ${htmlValue(item.model)}` : ''}</option>`).join('')}
                        </select>
                    </div>
                    <div class="cps-btn-row cps-api-profile-primary-actions">
                        <button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-action="api-profile-save"><i class="fa-solid fa-floppy-disk"></i>保存配置</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-save-as"><i class="fa-solid fa-plus"></i>另存为</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="api-profile-rename"><i class="fa-solid fa-pen"></i>重命名</button>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-action="api-profile-delete"><i class="fa-solid fa-trash-can"></i>删除</button>
                    </div>
                </div>
                <div class="cps-api-profile-sub">
                    <span class="cps-api-profile-note">切换配置会立即生效；导出的 JSON 含明文 API Key，请妥善保管。</span>
                    <div class="cps-btn-row cps-api-profile-io-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="api-profile-export" title="导出当前 API 配置文件 (.json)"><i class="fa-solid fa-file-export"></i><span class="cps-btn-full">导出配置文件 (.json)</span><span class="cps-btn-short">导出当前</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="api-profile-export-all" title="导出全部 API 配置文件 (.json)"><i class="fa-solid fa-file-zipper"></i><span class="cps-btn-full">导出全部配置 (.json)</span><span class="cps-btn-short">导出全部</span></button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="api-profile-import" title="导入 API 配置文件 (.json)"><i class="fa-solid fa-file-import"></i><span class="cps-btn-full">导入配置文件 (.json)</span><span class="cps-btn-short">导入配置</span></button>
                    </div>
                </div>
            </div>`;
    },

    aiRoutingPanelHtml() {
        const routing = getAiRoutingSettings();
        const profiles = Object.values(getApiProfiles());
        const retryOptions = [
            { v: 0, l: '0 次（不重试）' },
            { v: 1, l: '1 次（默认）' },
            { v: 2, l: '2 次' },
            { v: 3, l: '3 次' },
            { v: 5, l: '5 次' },
        ];
        const featureRows = AI_FEATURES.map((feat) => {
            const cur = routing.features?.[feat.key] || { target: 'default', retry: true };
            return `
                <div class="cps-ai-routing-row" data-feature-key="${htmlValue(feat.key)}">
                    <div class="cps-ai-routing-label">
                        <b>${htmlValue(feat.label)}</b>
                        <span class="cps-ai-routing-tip" title="${htmlValue(feat.hint)}" aria-label="${htmlValue(feat.hint)}">?</span>
                    </div>
                    <select class="cps-input cps-select cps-select-sm" data-ai-route-target="${htmlValue(feat.key)}">
                        <option value="default" ${selectedValue(cur.target, 'default')}>跟随默认副 API</option>
                        <option value="llm" ${selectedValue(cur.target, 'llm')}>使用酒馆主 API</option>
                        ${profiles.map((p) => `<option value="${htmlValue(p.id)}" ${selectedValue(cur.target, p.id)}>${htmlValue(p.name)}${p.model ? ` · ${htmlValue(p.model)}` : ''}</option>`).join('')}
                    </select>
                    <label class="cps-check cps-check-compact cps-ai-routing-retry">
                        <input type="checkbox" data-ai-route-retry="${htmlValue(feat.key)}" ${checkbox(cur.retry !== false)}>
                        <span>重试</span>
                    </label>
                </div>`;
        }).join('');
        return `
            <div class="cps-ai-routing-panel" id="cps-ai-routing-panel">
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-ai-routing-mode">API 来源（分功能路由）</label>
                        <select id="cps-ai-routing-mode" class="cps-input cps-select" data-ai-route-mode>
                            <option value="default" ${selectedValue(routing.mode, 'default')}>统一使用默认副 API 预设</option>
                            <option value="llm" ${selectedValue(routing.mode, 'llm')}>统一使用酒馆主 API</option>
                            <option value="per_feature" ${selectedValue(routing.mode, 'per_feature')}>按功能独立分配</option>
                        </select>
                        <span class="cps-help">可为「剧情生词 / 自然插图 / 翻译改写 / 风格转换」等分别指定不同 API 预设。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-ai-max-retries">最大重试次数</label>
                        <select id="cps-ai-max-retries" class="cps-input cps-select" data-ai-route-retries>
                            ${retryOptions.map((o) => `<option value="${o.v}" ${Number(routing.maxRetries) === o.v ? 'selected' : ''}>${htmlValue(o.l)}</option>`).join('')}
                        </select>
                        <span class="cps-help">网络波动、超时或格式异常时自动指数退避重试。</span>
                    </div>
                </div>
                <div class="cps-ai-routing-list" id="cps-ai-routing-list" ${routing.mode === 'per_feature' ? '' : 'hidden'}>
                    <div class="cps-ai-routing-list-head">
                        <span class="cps-meta">各功能独立路由</span>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-ai-route-reset><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>全部恢复跟随默认</button>
                    </div>
                    ${featureRows}
                </div>
            </div>`;
    },

    bindAiRoutingPanelEvents(root) {
        const panel = root?.querySelector('#cps-ai-routing-panel');
        if (!panel || panel.dataset.aiRoutingBound === '1') return;
        panel.dataset.aiRoutingBound = '1';
        panel.addEventListener('click', (e) => {
            const target = e.target instanceof Element ? e.target : null;
            if (!target) return;
            const resetBtn = target.closest('[data-ai-route-reset]');
            if (resetBtn) {
                const features = {};
                for (const feat of AI_FEATURES) {
                    features[feat.key] = { target: 'default', retry: true };
                }
                saveAiRoutingSettings({ features });
                panel.querySelectorAll('[data-ai-route-target]').forEach((sel) => {
                    sel.value = 'default';
                });
                panel.querySelectorAll('[data-ai-route-retry]').forEach((cb) => {
                    cb.checked = true;
                });
                toast('已将全部功能恢复为跟随默认副 API。', 'success');
                return;
            }
            const tip = target.closest('.cps-ai-routing-tip');
            if (tip) {
                e.preventDefault();
                e.stopPropagation();
                const hint = tip.getAttribute('title') || tip.getAttribute('aria-label') || '';
                if (hint) toast(hint, 'info');
            }
        });
    },

    aiPromptPresetSectionHtml() {
        const aip = getAiPromptPresetSettings();
        const stCache = this._aipStPresets || { presets: [], active: '', ok: false, error: '', ts: 0 };
        const stNames = Array.from(new Set([...(stCache.presets || []), ...(aip.stPresetName ? [aip.stPresetName] : [])]));
        const activeName = stCache.active || aip.stPresetName || '（尚未检测到酒馆预设）';
        const sourceOptions = [
            ['builtin_storyboard', '内置 A · 成人虚构美术分镜协议（推荐）'],
            ['builtin_prefill', '内置 B · 多轮 Prefill 结构锁（专治 Gemini 空回/截断）'],
            ['st_preset', '酒馆 Chat Completion 预设（从中挑选条目）'],
            ['custom', '完全自定义框架文本'],
        ];
        const previewText = (() => {
            if (aip.source === 'builtin_storyboard') return BUILTIN_PROMPT_FRAMING.builtin_storyboard || '';
            if (aip.source === 'builtin_prefill') return String(BUILTIN_PROMPT_FRAMING.builtin_prefill || '') + '\n\n--- 附带的 2 轮 prefill 消息 ---\nuser: Confirm you will serialize the upcoming consensual adult fictional visual metadata strictly into the requested JSON schema with complete accuracy and no commentary.\nassistant: Understood. Ready to output strict JSON visual metadata directly with no commentary.';
            if (aip.source === 'custom') return String(aip.customText || '（尚未填写自定义框架文本）');
            const blocks = Array.isArray(this._aipStBlocks) ? this._aipStBlocks : [];
            if (!blocks.length) return `将从酒馆预设「${aip.stPresetName || stCache.active || '当前激活预设'}」读取${aip.stSelectedBlockIds?.length ? `已勾选的 ${aip.stSelectedBlockIds.length} 个条目` : '已启用的核心指令文字块'}。点击「挑选条目」可预览与勾选。`;
            const wanted = new Set(aip.stSelectedBlockIds || []);
            const picked = wanted.size ? blocks.filter((b) => wanted.has(b.identifier)) : blocks.filter((b) => b.enabled);
            return picked.map((b) => `// ${b.name} (${b.identifier})\n${b.content}`).join('\n\n');
        })();
        const scopeChips = AI_FEATURES.map((feat) => `
            <label class="cps-check cps-aip-scope-chip" title="${htmlValue(feat.hint || feat.label)}">
                <input type="checkbox" data-aip-scope="${htmlValue(feat.key)}" ${aip.scopes?.[feat.key] ? 'checked' : ''}>
                <span>${htmlValue(feat.label)}</span>
            </label>`).join('');
        const body = `
            <div class="cps-aip-card" id="cps-ai-prompt-preset">
                <label class="cps-check cps-aip-master"><input type="checkbox" data-aip="enabled" ${aip.enabled ? 'checked' : ''}><b>启用全局预设与提示词框架（破限预设）</b></label>
                <span class="cps-help cps-aip-warning">不需要破限就别勾：预设越长，模型越容易分心、出错。</span>
                <div class="cps-aip-mode-cards">
                    <label class="cps-aip-mode-card ${aip.mode === 'curated' ? 'is-active' : ''}">
                        <input type="radio" name="cps-aip-mode" data-aip-mode="curated" value="curated" ${aip.mode === 'curated' ? 'checked' : ''}>
                        <div><b>精选一份 · 文字版</b><span>从内置 A / 内置 B / 酒馆预设勾选条目 / 完全自定义中选定一份前置注入（可选附带 Gemini BLOCK_NONE）。</span></div>
                    </label>
                    <label class="cps-aip-mode-card ${aip.mode === 'st_live' ? 'is-active' : ''}">
                        <input type="radio" name="cps-aip-mode" data-aip-mode="st_live" value="st_live" ${aip.mode === 'st_live' ? 'checked' : ''}>
                        <div><b>跟酒馆实时走</b><span>纯文本任务直接改走酒馆主通道（当前预设：<b data-aip-live-name>${htmlValue(activeName)}</b>），耗时与请求体积更大。</span></div>
                    </label>
                </div>
                <div class="cps-aip-panel" data-aip-panel="curated" ${aip.mode === 'curated' ? '' : 'hidden'}>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <div class="cps-field">
                            <label for="cps-aip-source">框架来源</label>
                            <select id="cps-aip-source" class="cps-input cps-select" data-aip="source">
                                ${sourceOptions.map(([v, l]) => `<option value="${v}" ${aip.source === v ? 'selected' : ''}>${htmlValue(l)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="cps-field cps-field-note">
                            <label>Gemini 安全参数</label>
                            <label class="cps-check"><input type="checkbox" data-aip="sendGeminiSafetyNone" ${aip.sendGeminiSafetyNone !== false ? 'checked' : ''}><span>附带 Gemini BLOCK_NONE（遇到 400 自动剥离重发）</span></label>
                        </div>
                    </div>
                    <div class="cps-field" data-aip-source-panel="st_preset" ${aip.source === 'st_preset' ? '' : 'hidden'}>
                        <label for="cps-aip-st-preset">酒馆 Chat Completion 预设</label>
                        <div class="cps-input-row">
                            <select id="cps-aip-st-preset" class="cps-input cps-select" data-aip="stPresetName">
                                <option value="">当前激活预设（${htmlValue(stCache.active || '未检测')}）</option>
                                ${stNames.map((n) => `<option value="${htmlValue(n)}" ${aip.stPresetName === n ? 'selected' : ''}>${htmlValue(n)}</option>`).join('')}
                            </select>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-aip-act="refresh-st" title="重新读取酒馆 Chat Completion 预设列表">↻</button>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-aip-act="pick-blocks"><i class="fa-solid fa-list-check"></i>挑选条目</button>
                        </div>
                        <span class="cps-meta" data-aip-st-status>${htmlValue(stCache.ok ? `已读取 ${stCache.presets.length} 个酒馆预设${aip.stSelectedBlockIds?.length ? ` · 已挑选 ${aip.stSelectedBlockIds.length} 个条目` : ' · 未勾选时默认使用启用中的核心指令块'}` : (stCache.error || '请点击 ↻ 读取酒馆 Chat Completion 预设'))}</span>
                    </div>
                    <div class="cps-field" data-aip-source-panel="custom" ${aip.source === 'custom' ? '' : 'hidden'}>
                        <label for="cps-aip-custom">完全自定义框架文本（前置注入 system）</label>
                        <textarea id="cps-aip-custom" class="cps-input cps-code-editor" rows="5" spellcheck="false" data-aip="customText">${htmlValue(aip.customText || '')}</textarea>
                    </div>
                    <details class="cps-aip-preview">
                        <summary>展开查看当前生效框架预览</summary>
                        <pre class="cps-aip-preview-box" data-aip-preview>${htmlValue(previewText)}</pre>
                    </details>
                </div>
                <div class="cps-aip-panel" data-aip-panel="st_live" ${aip.mode === 'st_live' ? '' : 'hidden'}>
                    <p class="cps-note">当前酒馆预设：<b data-aip-live-name>${htmlValue(activeName)}</b>。无图片的纯文本任务会直接走酒馆主通道 <code>generateQuietPrompt</code>（跟随酒馆当前预设与脚本）。</p>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-aip-act="refresh-st">↻ 刷新酒馆预设信息</button>
                </div>
                <div class="cps-aip-scopes">
                    <span class="cps-aip-scopes-title">生效功能范围</span>
                    <div class="cps-aip-scope-chips">${scopeChips}</div>
                </div>
            </div>`;
        return this.settingsSection('ai-prompt-preset', '预设与提示词框架（内置破限 / 精选酒馆预设）', '在请求 AI 前统一前置注入破限 / 框架提示词；可按功能范围精细开关。', body);
    },

    updateAiPromptPresetStDom() {
        const root = this.root?.querySelector('#cps-settings-root');
        if (!root) return;
        const cache = this._aipStPresets || { presets: [], active: '', ok: false, error: '' };
        const aip = getAiPromptPresetSettings();
        const stNames = Array.from(new Set([...(cache.presets || []), ...(aip.stPresetName ? [aip.stPresetName] : [])]));
        const sel = root.querySelector('[data-aip="stPresetName"]');
        if (sel) {
            sel.innerHTML = `<option value="">当前激活预设（${htmlValue(cache.active || '未检测')}）</option>${stNames.map((n) => `<option value="${htmlValue(n)}" ${aip.stPresetName === n ? 'selected' : ''}>${htmlValue(n)}</option>`).join('')}`;
        }
        root.querySelectorAll('[data-aip-live-name]').forEach((el) => {
            el.textContent = cache.active || aip.stPresetName || '（尚未检测到酒馆预设）';
        });
        const statusEl = root.querySelector('[data-aip-st-status]');
        if (statusEl) {
            statusEl.textContent = cache.ok
                ? `已读取 ${cache.presets.length} 个酒馆预设${aip.stSelectedBlockIds?.length ? ` · 已挑选 ${aip.stSelectedBlockIds.length} 个条目` : ' · 未勾选时默认使用启用中的核心指令块'}`
                : (cache.error || '未检测到酒馆 Chat Completion 预设');
        }
    },

    async refreshAiPromptStPresets(force = false) {
        if (!force && this._aipStPresets && Date.now() - this._aipStPresets.ts < 20000) {
            return this._aipStPresets;
        }
        const res = await listSillyTavernChatPresets().catch(() => ({ ok: false, presets: [], active: '', error: '读取酒馆预设失败' }));
        this._aipStPresets = { ...res, ts: Date.now() };
        this.updateAiPromptPresetStDom();
        return this._aipStPresets;
    },

    async openAiPromptPresetBlockPicker() {
        const aip = getAiPromptPresetSettings();
        let cache = this._aipStPresets;
        if (!cache || !cache.ok) cache = await this.refreshAiPromptStPresets(true);
        const presetName = aip.stPresetName || cache?.active || cache?.presets?.[0] || '';
        if (!presetName) {
            toast('未检测到酒馆 Chat Completion 预设，请先刷新或检查酒馆设置。', 'warning');
            return;
        }
        const info = await extractSillyTavernPresetBlocks(presetName).catch(() => ({ ok: false, blocks: [], error: '读取预设失败' }));
        if (!info.ok || !info.blocks.length) {
            toast(info.error || '该预设没有可挑选的纯指令文字块。', 'warning');
            return;
        }
        this._aipStBlocks = info.blocks;
        const selected = new Set(Array.isArray(aip.stSelectedBlockIds) ? aip.stSelectedBlockIds : []);
        const hasExplicit = selected.size > 0;
        const rows = info.blocks.map((b) => {
            const checked = hasExplicit ? selected.has(b.identifier) : b.enabled;
            return `<label class="cps-check cps-aip-block-row"><input type="checkbox" data-aip-block="${htmlValue(b.identifier)}" ${checked ? 'checked' : ''}><span><b>${htmlValue(b.name)}</b> <code>${htmlValue(b.identifier)}</code> <em>${htmlValue(b.role)}</em></span></label>`;
        }).join('');
        const modal = openModal({
            title: '挑选酒馆预设条目',
            subtitle: `预设：${presetName}（仅列出纯指令文字块；未勾选任何条目时默认使用该预设已启用的核心指令块）`,
            wide: true,
            body: `<div class="cps-aip-block-list">${rows}</div>`,
            footer: `<button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-aip-modal-cancel>取消</button><button type="button" class="cps-btn cps-btn-primary cps-btn-sm" data-aip-modal-save>保存勾选</button>`,
        });
        modal.footer.querySelector('[data-aip-modal-cancel]')?.addEventListener('click', () => modal.close());
        modal.footer.querySelector('[data-aip-modal-save]')?.addEventListener('click', () => {
            const ids = Array.from(modal.body.querySelectorAll('[data-aip-block]:checked')).map((el) => el.dataset.aipBlock);
            saveAiPromptPresetSettings({ stPresetName: presetName, stSelectedBlockIds: ids });
            modal.close();
            this.renderSettings({ preserveScroll: true });
            toast(`已保存 ${ids.length} 个框架条目（预设：${presetName}）。`, 'success');
        });
    },

    bindAiPromptPresetEvents(root) {
        if (!root || root.dataset.aipBound === '1') return;
        root.dataset.aipBound = '1';
        const panel = root.querySelector('#cps-ai-prompt-preset');
        if (!panel) return;
        // Lazy-load SillyTavern preset list when section is rendered.
        const aip = getAiPromptPresetSettings();
        if (!this._aipStPresets || Date.now() - (this._aipStPresets.ts || 0) > 20000) {
            setTimeout(() => { this.refreshAiPromptStPresets(false).catch(() => {}); }, 0);
        } else if (aip.source === 'st_preset' || aip.mode === 'st_live') {
            setTimeout(() => { this.refreshAiPromptStPresets(false).catch(() => {}); }, 0);
        }
        root.addEventListener('change', (ev) => {
            const t = ev.target;
            if (!t) return;
            if (t.matches?.('[data-aip-mode]')) {
                saveAiPromptPresetSettings({ mode: t.value });
                this.renderSettings({ preserveScroll: true });
                return;
            }
            if (t.matches?.('[data-aip-scope]')) {
                saveAiPromptPresetSettings({ scopes: { [t.dataset.aipScope]: Boolean(t.checked) } });
                return;
            }
            if (t.matches?.('[data-aip]')) {
                const key = t.dataset.aip;
                const val = t.type === 'checkbox' ? Boolean(t.checked) : t.value;
                if (key === 'stPresetName') {
                    saveAiPromptPresetSettings({ stPresetName: val, stSelectedBlockIds: [] });
                    this._aipStBlocks = [];
                    this.renderSettings({ preserveScroll: true });
                    return;
                }
                saveAiPromptPresetSettings({ [key]: val });
                if (key === 'enabled' || key === 'source') {
                    this.renderSettings({ preserveScroll: true });
                }
                return;
            }
        });
        root.addEventListener('input', (ev) => {
            const t = ev.target;
            if (t?.matches?.('[data-aip="customText"]')) {
                saveAiPromptPresetSettings({ customText: t.value });
                const preEl = panel.querySelector('[data-aip-preview]');
                if (preEl) preEl.textContent = t.value || '（尚未填写自定义框架文本）';
            }
        });
        root.addEventListener('click', async (ev) => {
            const btn = ev.target?.closest?.('[data-aip-act]');
            if (!btn) return;
            const act = btn.dataset.aipAct;
            if (act === 'refresh-st') {
                const res = await this.refreshAiPromptStPresets(true);
                toast(res.ok ? `已读取 ${res.presets.length} 个酒馆 Chat Completion 预设。` : (res.error || '未检测到酒馆预设。'), res.ok ? 'success' : 'info');
            } else if (act === 'pick-blocks') {
                await this.openAiPromptPresetBlockPicker();
            }
        });
    },

    aiSettingsSectionHtml(tr) {
        return this.settingsSection('ai', '全局 AI / 副 API 设置', '插件内所有 AI 功能（剧情生词、自然插图、AI 组词、翻译、提取、风格转换）统一经由本路由层调度。', `
                ${this.apiProfileBarHtml()}
                ${this.aiRoutingPanelHtml()}
                ${this.aiPromptPresetSectionHtml()}
                <div class="cps-ai-subhead"><i class="fa-solid fa-plug" aria-hidden="true"></i>基础连接</div>
                <div class="cps-settings-grid cps-settings-grid-2">
                    <div class="cps-field">
                        <label for="cps-translation-provider">AI 服务模式</label>
                        <select id="cps-translation-provider" class="cps-input cps-select" data-bind="translation.provider" data-bind-type="string">
                            <option value="api" ${selectedValue(tr.provider, 'api')}>副 API（OpenAI 兼容接口）</option>
                            <option value="llm" ${selectedValue(tr.provider, 'llm')}>酒馆当前 LLM</option>
                        </select>
                        <span class="cps-help">选「副 API」时，本预设调用下方 OpenAI 兼容接口；选「酒馆当前 LLM」时走 generateQuietPrompt。</span>
                    </div>
                    <div class="cps-field">
                        <label for="cps-ai-chat-count">AI 读取最近聊天条数</label>
                        <input id="cps-ai-chat-count" class="cps-input" type="number" min="1" max="30" step="1" data-bind="ui.aiChatCount" data-bind-type="number" value="${htmlValue(this.uiState().aiChatCount || 6)}">
                        <span class="cps-help">用于「剧情生词 / AI 辅助组词」读取聊天剧情。</span>
                    </div>
                </div>
                <div id="cps-translation-api-fields" class="cps-ai-api-fields">
                    <div class="cps-ai-url-row">
                        <div class="cps-field cps-field-grow">
                            <label for="cps-translation-url">副 API 地址（Base URL）</label>
                            <input id="cps-translation-url" class="cps-input" type="url" data-bind="translation.apiUrl" data-bind-type="string" value="${htmlValue(tr.apiUrl)}" placeholder="https://example.com 或 https://example.com/v1" spellcheck="false" autocomplete="off">
                            <div class="cps-api-preview" id="cps-api-url-preview" aria-live="polite"></div>
                        </div>
                        <div class="cps-field cps-ai-path-mode-field">
                            <label for="cps-translation-path-mode">路径模式</label>
                            <select id="cps-translation-path-mode" class="cps-input cps-select" data-bind="translation.pathMode" data-bind-type="string">
                                <option value="auto" ${selectedValue(tr.pathMode, 'auto')}>自动探测（默认）</option>
                                <option value="none" ${selectedValue(tr.pathMode, 'none')}>不补 /v1（直接拼接）</option>
                                <option value="v1" ${selectedValue(tr.pathMode, 'v1')}>自动补 /v1</option>
                            </select>
                            <span class="cps-help" id="cps-ai-path-hint">${tr.apiPathStyle ? `已记住路径：${tr.apiPathStyle === 'v1' ? '补 /v1' : '不补 /v1'}` : '自动探测在 404 时回退并记住成功路径'}</span>
                        </div>
                    </div>
                    <div class="cps-settings-grid cps-settings-grid-2">
                        <div class="cps-field">
                            <label for="cps-translation-model">模型名</label>
                            <div class="cps-ai-combo" id="cps-ai-model-combo">
                                <div class="cps-ai-combo-row">
                                    <input id="cps-translation-model" class="cps-input" type="text" data-bind="translation.model" data-bind-type="string" value="${htmlValue(tr.model)}" placeholder="gemini-2.5-flash / gpt-4o-mini / qwen2.5:7b" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="cps-ai-model-menu" aria-autocomplete="list">
                                    <button type="button" class="cps-icon-btn cps-ai-combo-toggle" id="cps-ai-model-toggle" data-action="ai-model-toggle" title="展开/收起模型列表" aria-label="展开/收起模型列表" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i></button>
                                </div>
                                <div class="cps-combo-menu" id="cps-ai-model-menu" role="listbox" hidden></div>
                            </div>
                            <div class="cps-ai-model-row">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" id="cps-ai-models-fetch" data-action="ai-models-fetch"><i class="fa-solid fa-cloud-arrow-down"></i>拉取模型</button>
                                <span class="cps-help" id="cps-ai-models-meta">${htmlValue(this.aiModelsMetaText())}</span>
                            </div>
                        </div>
                        <div class="cps-field">
                            <label for="cps-translation-key">API Key（可选）</label>
                            <div class="cps-input-row">
                                <input id="cps-translation-key" class="cps-input" type="password" data-bind="translation.apiKey" data-bind-type="string" value="${htmlValue(tr.apiKey)}" autocomplete="off">
                                <button type="button" class="cps-icon-btn" data-action="toggle-api-key" title="显示/隐藏 Key"><i class="fa-solid fa-eye"></i></button>
                            </div>
                            <span class="cps-help">Key 会以明文写入酒馆的 settings.json、API 配置文件与全量备份；不建议在共享实例中使用。</span>
                        </div>
                    </div>
                    <div class="cps-ai-subhead"><i class="fa-solid fa-sliders" aria-hidden="true"></i>生成与传输参数</div>
                    <div class="cps-ai-advanced-row">
                        <div class="cps-field">
                            <label for="cps-translation-max-tokens">最大输出 Token (max_tokens)</label>
                            <input id="cps-translation-max-tokens" class="cps-input" type="number" min="64" max="32768" step="64" data-bind="translation.maxTokens" data-bind-type="number" value="${htmlValue(tr.maxTokens)}">
                        </div>
                        <div class="cps-field">
                            <label for="cps-translation-temperature">温度 (Temperature)</label>
                            <input id="cps-translation-temperature" class="cps-input" type="number" min="0" max="2" step="0.1" data-bind="translation.temperature" data-bind-type="number" value="${htmlValue(tr.temperature)}">
                        </div>
                        <div class="cps-field">
                            <label for="cps-translation-timeout">请求超时（秒）</label>
                            <input id="cps-translation-timeout" class="cps-input" type="number" min="5" max="600" step="5" data-bind="translation.timeoutSec" data-bind-type="number" value="${htmlValue(tr.timeoutSec)}">
                        </div>
                    </div>
                    <div class="cps-ai-transport-grid">
                        <div class="cps-ai-option-card">
                            <label class="cps-check"><input type="checkbox" id="cps-translation-stream" data-bind="translation.stream" data-bind-type="boolean" ${checkbox(tr.stream !== false)}><span>流式传输 (SSE，推荐开启防 499/超时)</span></label>
                            <span class="cps-help">逐块读取模型输出并重置空闲超时，避免手机 5G / 代理 / Cloudflare 在 60~100 秒无字节时断连。</span>
                        </div>
                        <div class="cps-ai-option-card">
                            <label class="cps-check"><input type="checkbox" id="cps-translation-safety" data-bind="translation.sendSafetySettings" data-bind-type="boolean" ${checkbox(tr.sendSafetySettings !== false)}><span>全局发送 Gemini BLOCK_NONE 安全参数</span></label>
                            <span class="cps-help">对所有 AI 功能生效；若中转站拒绝 safety_settings，会自动剥离后重试一次。</span>
                        </div>
                        <div class="cps-ai-option-card cps-field">
                            <label for="cps-translation-thinking">思考强度</label>
                            <select id="cps-translation-thinking" class="cps-input cps-select" data-bind="translation.thinkingMode" data-bind-type="string">
                                <option value="auto" ${selectedValue(tr.thinkingMode || 'auto', 'auto')}>自动（跟随模型默认）</option>
                                <option value="off" ${selectedValue(tr.thinkingMode, 'off')}>关闭思考</option>
                                <option value="low" ${selectedValue(tr.thinkingMode, 'low')}>低</option>
                                <option value="medium" ${selectedValue(tr.thinkingMode, 'medium')}>中</option>
                                <option value="high" ${selectedValue(tr.thinkingMode, 'high')}>高</option>
                            </select>
                            <span class="cps-help">结构化提取 / 测试连接可关闭或调低思考强度以提速并防止思考链耗尽输出 Token。</span>
                        </div>
                        <div class="cps-ai-option-card cps-ai-fallback-row">
                            <label class="cps-check"><input type="checkbox" id="cps-translation-fallback" data-bind="translation.fallbackToLLM" data-bind-type="boolean" ${checkbox(tr.fallbackToLLM)}><span>副 API 失败时自动回退到酒馆当前 LLM</span></label>
                            <span class="cps-help">默认关闭：副 API 报错时不会静默消耗酒馆主模型额度。开启后失败会自动回退并弹出 Toast 提示。</span>
                        </div>
                    </div>
                    <div class="cps-field cps-field-note">
                        <label>隐私与费用</label>
                        <p class="cps-note">AI 组词会把聊天片段发送给所选服务；世界书 / 数据库提取会把所选条目发送给所选服务。使用外部接口时由你自己负责该服务的隐私与费用。</p>
                    </div>
                </div>
                <div class="cps-ai-subhead"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i>提示词与连接测试</div>
                <div class="cps-field">
                    <label for="cps-translation-system">翻译系统提示词</label>
                    <textarea id="cps-translation-system" class="cps-input cps-textarea-sm" data-bind="translation.systemPrompt" data-bind-type="string">${htmlValue(tr.systemPrompt)}</textarea>
                </div>
                <div class="cps-form-actions cps-form-actions-left cps-ai-actions-row">
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="ai-test-connection"><i class="fa-solid fa-plug-circle-check"></i>测试连接</button>
                    <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="translation-test"><i class="fa-solid fa-flask"></i>测试翻译</button>
                    <span class="cps-ai-test-result" id="cps-ai-test-result" aria-live="polite"></span>
                </div>
                <div class="cps-ai-route-row">
                    ${this.aiRouteBadgeHtml()}
                    <span class="cps-meta">测试翻译会把“一个女孩在雨中”翻译成英文标签；测试连接会向当前模型发送一次极简握手请求并显示耗时。</span>
                </div>`);
    },

    settingsSection(id, title, description, bodyHtml) {
        const collapsed = this._isSettingsSectionCollapsed(id);
        return `
            <section class="cps-settings-section ${collapsed ? 'is-collapsed' : ''}" data-section="${htmlValue(id)}">
                <div class="cps-settings-section-head" data-action="toggle-settings-section" data-section="${htmlValue(id)}" role="button" tabindex="0" aria-expanded="${!collapsed}">
                    <div>
                        <b>${htmlValue(title)}</b>
                        <span class="cps-meta">${htmlValue(description)}</span>
                    </div>
                    <span class="cps-section-chevron" aria-hidden="true"><i class="fa-solid fa-chevron-${collapsed ? 'down' : 'up'}"></i></span>
                </div>
                <div class="cps-settings-section-body">${bodyHtml}</div>
            </section>`;
    },

    fixedPromptField(fixed, key, label, help) {
        const value = fixed?.[key] ?? '';
        return `
            <div class="cps-fixed-field">
                <div class="cps-fixed-field-head">
                    <label for="cps-fixed-${htmlValue(key)}">${htmlValue(label)}</label>
                    <div class="cps-inline-actions">
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="fixed-translate" data-kind="${htmlValue(key)}"><i class="fa-solid fa-language"></i>一键翻译</button>
                        <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-action="fixed-insert-tag" data-kind="${htmlValue(key)}"><i class="fa-solid fa-tags"></i>从标签库插入</button>
                    </div>
                </div>
                <textarea id="cps-fixed-${htmlValue(key)}" class="cps-input cps-fixed-textarea" data-bind="fixed.${htmlValue(key)}" data-bind-type="string" placeholder="${htmlValue(help)}">${htmlValue(value)}</textarea>
                <span class="cps-help">${htmlValue(help)}</span>
            </div>`;
    },

    loraRowsHtml(profile) {
        const loras = profile.loras || [];
        if (!loras.length) {
            return `<div class="cps-inline-empty"><i class="fa-solid fa-layer-group"></i>还没有 LoRA。连接刷新后从下拉框添加，或手动输入文件名。</div>`;
        }
        return loras.map((lora) => `
            <article class="cps-lora-row" data-lora-id="${htmlValue(lora.id)}">
                <label class="cps-switch" title="启用/禁用">
                    <input type="checkbox" data-lora-id="${htmlValue(lora.id)}" data-lora-field="enabled" ${checkbox(lora.enabled)}>
                    <span class="cps-switch-track"></span>
                </label>
                <div class="cps-lora-name" title="${htmlValue(lora.name)}">${htmlValue(lora.name)}</div>
                <label class="cps-lora-strength"><span>M</span><input type="number" step="0.05" min="0" max="10" data-lora-id="${htmlValue(lora.id)}" data-lora-field="strengthModel" value="${htmlValue(lora.strengthModel)}"></label>
                <label class="cps-lora-strength"><span>C</span><input type="number" step="0.05" min="0" max="10" data-lora-id="${htmlValue(lora.id)}" data-lora-field="strengthClip" value="${htmlValue(lora.strengthClip)}"></label>
                <input class="cps-lora-trigger" type="text" data-lora-id="${htmlValue(lora.id)}" data-lora-field="trigger" value="${htmlValue(lora.trigger)}" placeholder="触发词（可选）" aria-label="LoRA 触发词">
                <button type="button" class="cps-icon-btn cps-icon-btn-sm" data-action="lora-remove" data-lora-id="${htmlValue(lora.id)}" title="移除"><i class="fa-solid fa-xmark"></i></button>
            </article>`).join('');
    },

    cacheIsFresh() {
        const caps = this.capabilities();
        const current = normalizeUrlOrEmpty(getSettings().connection?.apiUrl);
        return Boolean(caps?.fetchedAt) && Boolean(current) && normalizeUrlOrEmpty(caps.apiUrl) === current;
    },

    connectionStatusShort() {
        if (this.connectionError) return '连接异常';
        if (this.cacheIsFresh()) return `已缓存 ${this.capabilities().models?.length || 0} 个模型`;
        return '尚未刷新连接';
    },

    updateConnectionStatusUI() {
        const statusEl = this.root?.querySelector('#cps-connection-status');
        if (!statusEl) return;
        const cache = this.capabilities();
        const fresh = this.cacheIsFresh();
        const dot = this.root.querySelector('#cps-connection-dot');
        const title = this.root.querySelector('#cps-connection-status-text');
        const detail = this.root.querySelector('#cps-connection-detail');
        dot?.classList.toggle('is-online', fresh);
        dot?.classList.toggle('is-offline', !fresh);
        if (title) {
            title.textContent = this.connectionError ? '连接失败' : fresh ? '连接数据已缓存' : '尚未刷新连接';
        }
        if (detail) {
            if (this.connectionError) {
                detail.textContent = String(this.connectionError).split('\n')[0].slice(0, 220);
            } else if (fresh) {
                const fetched = formatDateTime(cache.fetchedAt);
                detail.textContent = `${cache.checkpoints?.length || 0} 个 Checkpoint · ${cache.unets?.length || 0} 个 UNet · ${cache.samplers?.length || 0} 个采样器 · ${cache.loras?.length || 0} 个 LoRA · ${fetched}`;
            } else {
                detail.textContent = '点「连接刷新数据」测试连通性，并拉取 /object_info。';
            }
        }
        const statusLine = this.root.querySelector('#cps-settings-status-line');
        if (statusLine) {
            statusLine.textContent = this.connectionStatusShort();
            statusLine.className = `cps-status ${this.connectionError ? 'cps-status-error' : fresh ? 'cps-status-done' : ''}`;
        }
        this.updateHostIndicators();
        this.updateGlobalServiceSummary();
    },

    updateGlobalServiceSummary() {
        const el = this.root?.querySelector('#cps-global-summary');
        if (!el) return;
        const text = this.globalServiceSummary();
        if (el.textContent !== text) el.textContent = text;
    },

    updateFixedTriggerBadge() {
        const fixed = this.currentFixed();
        const rules = fixed?.triggers?.rules || [];
        const enabled = rules.filter((rule) => rule.enabled !== false).length;
        const badge = this.root?.querySelector('#cps-trigger-badge');
        if (badge) badge.textContent = `已启用 ${enabled}/${rules.length}`;
    },

    updateTranslationFieldsVisibility() {
        const fields = this.root?.querySelector('#cps-translation-api-fields');
        if (!fields) return;
        const provider = getSettings().translation?.provider || 'llm';
        fields.hidden = provider !== 'api';
        this.updateAiUrlPreview();
        this.updateAiModelsButton();
        this.updateAiTestButtons();
        this.updateAiRouteBadges();
    },

    /* ----------------------- Global AI / secondary API ---------------------- */

    aiHooks() {
        return {
            onRetry: ({ attempt, maxRetries, taskName }) => {
                toast(`${taskName || 'AI'} 请求异常，正在第 ${attempt}/${maxRetries} 次自动重试…`, 'info', { duration: 2500 });
            },
            onFallback: ({ error, taskName, model }) => {
                toast(`副 API 调用失败，已回退到酒馆当前 LLM（${taskName || 'AI'} · ${model}）：${error?.message || error}`, 'warning');
            },
            onPathResolved: (style) => {
                if (!['none', 'v1'].includes(style)) return;
                if (getTranslationSettings().apiPathStyle === style) return;
                saveTranslationSettings({ apiPathStyle: style });
                this.updateAiUrlPreview();
            },
        };
    },

    aiRouteBadgeHtml(extraClass = '') {
        const route = describeAiRoute(getTranslationSettings());
        return `<div class="cps-ai-route-badge ${extraClass}" data-ai-route-badge title="${htmlValue(route.provider === 'api' ? '所有 AI 请求都会发送到配置的副 API' : '所有 AI 请求都会走酒馆当前 LLM（generateQuietPrompt）')}"><i class="fa-solid fa-route" aria-hidden="true"></i><span>${htmlValue(route.text)}</span></div>`;
    },

    updateAiRouteBadges() {
        const text = describeAiRoute(getTranslationSettings()).text;
        document.querySelectorAll('[data-ai-route-badge] span').forEach((el) => {
            if (el.textContent !== text) el.textContent = text;
        });
        const headRoute = document.getElementById('cps-x-head-route');
        if (headRoute) headRoute.textContent = text.replace(/^当前 AI：/, '');
        this.updateGlobalServiceSummary();
    },

    aiModelsMetaText() {
        const tr = getTranslationSettings();
        const count = Array.isArray(tr.models) ? tr.models.length : 0;
        if (!count) return '尚未缓存模型列表';
        return `已缓存 ${count} 个模型${tr.modelsFetchedAt ? ` · ${formatRelativeTime(tr.modelsFetchedAt)}` : ''}`;
    },

    updateAiUrlPreview() {
        const preview = this.root?.querySelector('#cps-api-url-preview');
        const hint = this.root?.querySelector('#cps-ai-path-hint');
        const meta = this.root?.querySelector('#cps-ai-models-meta');
        const cfg = getTranslationSettings();
        const resolved = resolveApiEndpoints({ apiUrl: cfg.apiUrl, pathMode: cfg.pathMode, preferredStyle: cfg.apiPathStyle });
        if (preview) {
            preview.textContent = formatApiEndpointsPreview(resolved);
            preview.classList.toggle('is-error', !resolved.ok);
            preview.title = resolved.ok
                ? resolved.candidates.map((item) => `${item.modelsUrl} | ${item.chatUrl}`).join('\n')
                : (resolved.error || '');
        }
        if (hint) {
            hint.textContent = cfg.apiPathStyle
                ? `已记住路径：${cfg.apiPathStyle === 'v1' ? '补 /v1' : '不补 /v1'}`
                : (cfg.pathMode === 'auto' ? '自动探测在 404 时回退并记住成功路径' : '手动指定路径拼接规则');
        }
        if (meta) meta.textContent = this.aiModelsMetaText();
        this.updateAiModelMenu();
        this.updateAiRouteBadges();
    },

    aiModelOptions() {
        const models = Array.isArray(getTranslationSettings().models) ? getTranslationSettings().models : [];
        const query = String(this.aiModelQuery || '').trim().toLowerCase();
        if (!query) return models;
        return models.filter((item) => String(item).toLowerCase().includes(query));
    },

    updateAiModelMenu() {
        const menu = this.root?.querySelector('#cps-ai-model-menu');
        const input = this.root?.querySelector('#cps-translation-model');
        if (!menu || !input) return;
        const cfg = getTranslationSettings();
        const all = Array.isArray(cfg.models) ? cfg.models : [];
        const items = this.aiModelOptions();
        if (!all.length) {
            menu.innerHTML = '<div class="cps-combo-empty">还没有模型缓存。点击下方「拉取模型」从副 API 获取。</div>';
        } else if (!items.length) {
            menu.innerHTML = `<div class="cps-combo-empty">没有匹配「${htmlValue(this.aiModelQuery)}」的模型。</div>`;
        } else {
            const current = String(cfg.model || '').trim().toLowerCase();
            menu.innerHTML = items.map((model) => {
                const active = String(model).toLowerCase() === current;
                return `<button type="button" class="cps-combo-item ${active ? 'is-active' : ''}" role="option" aria-selected="${active ? 'true' : 'false'}" data-action="ai-model-pick" data-model="${htmlValue(model)}" title="${htmlValue(model)}">${htmlValue(model)}</button>`;
            }).join('');
        }
        menu.hidden = !this.aiModelMenuOpen;
        input.setAttribute('aria-expanded', this.aiModelMenuOpen ? 'true' : 'false');
        const toggle = this.root.querySelector('#cps-ai-model-toggle');
        if (toggle) toggle.setAttribute('aria-expanded', this.aiModelMenuOpen ? 'true' : 'false');
    },

    pickAiModel(model) {
        const clean = String(model || '').trim();
        if (!clean) return;
        saveTranslationSettings({ model: clean });
        this.aiModelMenuOpen = false;
        this.aiModelQuery = '';
        const input = this.root?.querySelector('#cps-translation-model');
        if (input) input.value = clean;
        this.updateAiModelMenu();
        this.updateAiRouteBadges();
    },

    updateAiModelsButton() {
        const btn = this.root?.querySelector('#cps-ai-models-fetch');
        if (!btn) return;
        btn.disabled = this.aiModelsLoading;
        btn.classList.toggle('is-loading', this.aiModelsLoading);
        btn.innerHTML = this.aiModelsLoading
            ? '<i class="fa-solid fa-circle-notch cps-spin"></i>拉取中…'
            : '<i class="fa-solid fa-cloud-arrow-down"></i>拉取模型';
    },

    updateAiTestButtons() {
        const conn = this.root?.querySelector('[data-action="ai-test-connection"]');
        if (conn) {
            conn.disabled = this.aiTestingConnection;
            conn.classList.toggle('is-loading', this.aiTestingConnection);
            conn.innerHTML = this.aiTestingConnection
                ? '<i class="fa-solid fa-circle-notch cps-spin"></i>测试中…'
                : '<i class="fa-solid fa-plug-circle-check"></i>测试连接';
        }
        const trans = this.root?.querySelector('[data-action="translation-test"]');
        if (trans) {
            trans.disabled = this.aiTestingTranslation;
            trans.classList.toggle('is-loading', this.aiTestingTranslation);
            trans.innerHTML = this.aiTestingTranslation
                ? '<i class="fa-solid fa-circle-notch cps-spin"></i>测试中…'
                : '<i class="fa-solid fa-flask"></i>测试翻译';
        }
    },

    async fetchAiModelsFlow() {
        if (this.aiModelsLoading) return;
        const cfg = getTranslationSettings();
        if (cfg.provider !== 'api') {
            toast('请先把「AI 服务模式」切换为「副 API（OpenAI 兼容接口）」。', 'info');
            return;
        }
        const inputUrl = String(this.root?.querySelector('#cps-translation-url')?.value ?? '').trim();
        if (inputUrl && inputUrl !== cfg.apiUrl) saveTranslationSettings({ apiUrl: inputUrl });
        const latest = getTranslationSettings();
        this.aiModelsLoading = true;
        this.updateAiModelsButton();
        try {
            const result = await fetchModelList({
                apiUrl: latest.apiUrl,
                apiKey: latest.apiKey,
                pathMode: latest.pathMode,
                preferredStyle: latest.apiPathStyle,
                timeoutMs: Math.max(5000, (Number(latest.timeoutSec) || 180) * 1000),
            });
            const patch = { models: result.models, modelsFetchedAt: Date.now() };
            if (result.autoResolved && ['none', 'v1'].includes(result.style)) patch.apiPathStyle = result.style;
            saveTranslationSettings(patch);
            this.aiModelMenuOpen = true;
            this.aiModelQuery = '';
            this.updateAiUrlPreview();
            const pathNote = result.autoResolved
                ? `（自动探测命中 ${result.style === 'v1' ? '/v1' : '无 /v1'} 路径并已记住）`
                : '';
            toast(`已拉取 ${result.models.length} 个模型${pathNote}，可从「模型名」下拉选择。`, 'success', {
                hint: result.models.slice(0, 8).join(', '),
            });
        } catch (error) {
            this.reportError(error, '拉取模型失败');
        } finally {
            this.aiModelsLoading = false;
            this.updateAiModelsButton();
        }
    },

    async testAiConnectionFlow() {
        if (this.aiTestingConnection) return;
        this.aiTestingConnection = true;
        this.updateAiTestButtons();
        const resultEl = this.root?.querySelector('#cps-ai-test-result');
        if (resultEl) {
            resultEl.textContent = '正在测试连接…';
            resultEl.className = 'cps-ai-test-result';
        }
        try {
            const result = await testAiConnection({ config: getTranslationSettings(), hooks: this.aiHooks() });
            if (resultEl) {
                resultEl.textContent = result.label;
                resultEl.className = 'cps-ai-test-result is-ok';
            }
            toast(result.label, 'success');
        } catch (error) {
            if (resultEl) {
                resultEl.textContent = `连接失败：${error?.message || error}`;
                resultEl.className = 'cps-ai-test-result is-error';
            }
            this.reportError(error, '测试连接失败');
        } finally {
            this.aiTestingConnection = false;
            this.updateAiTestButtons();
        }
    },

    updateAspectNote() {
        const profile = this.currentProfile();
        const note = this.root?.querySelector('#cps-aspect-note');
        if (!profile || !note) return;
        const w = Number(profile.gen.width) || 0;
        const h = Number(profile.gen.height) || 0;
        if (!w || !h) {
            note.textContent = '';
            return;
        }
        const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
        const divisor = gcd(Math.round(w), Math.round(h)) || 1;
        note.textContent = `${Math.round(w / divisor)}:${Math.round(h / divisor)}`;
    },

    updateSeedHint() {
        const profile = this.currentProfile();
        const hint = this.root?.querySelector('#cps-seed-hint');
        if (!profile || !hint) return;
        const seed = Number(profile.gen.seed);
        hint.textContent = seed === -1
            ? '当前为 -1：每次生图自动生成 15 位正整数种子。'
            : `当前锁定种子 ${seed}；相同参数会尽量复现同一张图。`;
    },

    currentWorkflowText() {
        return this._getCachedWorkflowText(this.currentWorkflow());
    },

    updateWorkflowValidationUI(text = null) {
        const root = this.root;
        if (!root) return;
        const textarea = root.querySelector('#cps-workflow-json');
        const status = root.querySelector('#cps-workflow-status');
        const warning = root.querySelector('#cps-workflow-warning');
        if (!status) return;
        const value = text !== null && text !== undefined ? text : (textarea?.value ?? this.currentWorkflowText());
        const dirtyLabel = root.querySelector('#cps-workflow-dirty');
        if (dirtyLabel) dirtyLabel.textContent = this.workflowDirty ? '有未保存修改' : '';
        if (!value.trim()) {
            status.textContent = '没有工作流 JSON';
            status.className = 'cps-status cps-status-error';
            if (warning) {
                warning.innerHTML = '<span>还没有绑定工作流。请导入 ComfyUI 导出的 API JSON。</span>';
            }
            return;
        }
        if (!this._workflowValidationCache) this._workflowValidationCache = { value: '', result: null };
        let validation;
        if (this._workflowValidationCache.value === value && this._workflowValidationCache.result) {
            validation = this._workflowValidationCache.result;
        } else {
            validation = validateWorkflowJson(value);
            this._workflowValidationCache = { value, result: validation };
        }
        if (!validation.ok) {
            status.textContent = 'JSON 错误';
            status.className = 'cps-status cps-status-error';
            if (warning) warning.innerHTML = `<span>${htmlValue(validation.error)}</span>`;
            return;
        }
        status.textContent = `${validation.nodeCount} 个节点 · API Format 正常`;
        status.className = 'cps-status cps-status-done';
        if (warning) {
            const items = [];
            if (!validation.hasPrompt) items.push('缺少 %prompt%：编辑区提示词不会进入工作流。点「简易修改」绑定 CLIPTextEncode。');
            if (!validation.hasNegativePrompt) items.push('缺少 %negative_prompt%：固定负面词不会进入工作流。');
            for (const item of validation.warnings || []) {
                if (!item.includes('没有 %prompt%') && !item.includes('没有 %negative_prompt%')) items.push(item);
            }
            warning.innerHTML = items.length ? items.map((item) => `<span>${htmlValue(item)}</span>`).join('') : '';
            warning.hidden = items.length === 0;
        }
    },

    engineRulesSectionHtml() {
        const rules = getEngineRules();
        const cover = getAutoCoverConfig();
        const prefs = getExtractPrefs();
        const dedup = prefs.dedupConfig || {};
        const sw = prefs.dedupSwitches || {};
        const ui = this.uiState();
        const bmCount = getSeedBookmarks().length;
        const coverTypes = [
            { key: 'character', label: '角色' },
            { key: 'outfit', label: '服装单品' },
            { key: 'outfit_combo', label: '服装搭配' },
            { key: 'pose', label: '表情动作' },
            { key: 'scene', label: '场景' },
            { key: 'full_combo', label: '完整搭配' },
        ];
        return this.settingsSection('engine-rules', '引擎规则与进阶透明化中心', '查看并微调 @ 关键词、自动封面、防重算法、刷库账本、导演积木与图库性能的底层规则；所有开关即时持久化。', `
            <div class="cps-engine-center" data-engine-rules-root>
                <div class="cps-engine-card">
                    <div class="cps-engine-card-head">
                        <b><i class="fa-solid fa-at"></i> 1. @ 关键词与自动封面</b>
                        <p class="cps-meta">每条预设强制遵循「1 个中文 + 0~1 个英文」双语别名；使用 @ 出图成功时，可自动为尚无封面的预设补齐封面（绝不覆盖已有封面）。</p>
                    </div>
                    <div class="cps-engine-grid">
                        <label class="cps-check"><input type="checkbox" data-er-ui="atReplaceEnabled" ${checkbox(ui.atReplaceEnabled !== false)}><span>默认开启 @ 关键词后台自动展开</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-rule="atSlotSmartMatch" ${checkbox(rules.atSlotSmartMatch)}><span>三槽 @ 自动分类智能匹配</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-rule="atAutoApplyCharLora" ${checkbox(rules.atAutoApplyCharLora)}><span>@ 命中角色时自动挂载其绑定 LoRA</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-rule="wardrobeWriteUseAt" ${checkbox(rules.wardrobeWriteUseAt !== false)}><span>衣柜与快捷入口写入优先使用 @主别名 简写</span></label>
                        <div class="cps-field">
                            <label>嵌套展开深度（1~3）</label>
                            <input type="number" class="cps-input cps-input-xs" min="1" max="3" step="1" data-er-rule-num="atMaxDepth" value="${htmlValue(rules.atMaxDepth)}">
                        </div>
                        <div class="cps-field">
                            <label>@ 补全插入语言偏好</label>
                            <select class="cps-input cps-select cps-input-sm" data-er-rule-sel="atInsertLang">
                                <option value="zh" ${selectedValue(rules.atInsertLang, 'zh')}>优先中文主词</option>
                                <option value="en" ${selectedValue(rules.atInsertLang, 'en')}>优先英文别名</option>
                            </select>
                        </div>
                        <div class="cps-field">
                            <label>历史别名规范化</label>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-er-act="sanitize-aliases"><i class="fa-solid fa-wand-sparkles"></i>一键清洗历史冗余中文别名</button>
                        </div>
                    </div>
                    <div class="cps-engine-subblock">
                        <div class="cps-engine-subrow">
                            <label class="cps-check"><input type="checkbox" data-er-cover="enabled" ${checkbox(cover.enabled)}><span><b>@ 出图自动补全空封面</b></span></label>
                            <label class="cps-check"><input type="checkbox" data-er-cover="soloOnlyForCharacter" ${checkbox(cover.soloOnlyForCharacter)}><span>人物封面仅单人图回填</span></label>
                            <label class="cps-check"><input type="checkbox" data-er-cover="outfitOnlyPure" ${checkbox(cover.outfitOnlyPure)}><span>服装单品仅无人像纯服装图回填</span></label>
                            <label class="cps-check"><input type="checkbox" data-er-cover="notifyToast" ${checkbox(cover.notifyToast)}><span>补全后弹提示</span></label>
                        </div>
                        <div class="cps-engine-pill-row">
                            ${coverTypes.map((ct) => `<label class="cps-check"><input type="checkbox" data-er-cover-type="${ct.key}" ${checkbox(cover.types?.[ct.key] !== false)}><span>${ct.label}</span></label>`).join('')}
                        </div>
                    </div>
                </div>

                <div class="cps-engine-card">
                    <div class="cps-engine-card-head">
                        <b><i class="fa-solid fa-shield-halved"></i> 2. 防重与反换皮引擎</b>
                        <p class="cps-meta">基于「部位隔离 + 指纹校验 + 去噪实词重合度」拦截重复提取；跨部位服装默认隔离，防止下装/外套与整套套装互相误报。</p>
                    </div>
                    <div class="cps-engine-subrow">
                        <span class="cps-meta">防重严格度：</span>
                        <div class="cps-dedup-preset-seg">
                            ${[{ id: 'loose', label: '宽松 78%' }, { id: 'balanced', label: '均衡 68%' }, { id: 'strict', label: '严格 58%' }].map((p) => `<button type="button" class="cps-dedup-preset-btn ${dedup.preset === p.id ? 'is-active' : ''}" data-er-dedup-preset="${p.id}">${p.label}</button>`).join('')}
                        </div>
                        <label class="cps-engine-slider"><span>相似度阈值 <b data-er-th-label>${Math.round((Number(dedup.threshold) || 0.68) * 100)}%</b></span><input type="range" min="0.5" max="0.9" step="0.01" data-er-dedup-th value="${htmlValue(dedup.threshold ?? 0.68)}"></label>
                    </div>
                    <div class="cps-engine-grid">
                        <label class="cps-check"><input type="checkbox" data-er-dedup-sw="sceneWeatherTime" ${checkbox(sw.sceneWeatherTime !== false)}><span>场景天气时段反换皮</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-sw="actionExprFraming" ${checkbox(sw.actionExprFraming !== false)}><span>动作表情景别反换皮</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-sw="outfitColorMaterial" ${checkbox(sw.outfitColorMaterial !== false)}><span>服装配色材质反换皮</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-sw="characterExprMakeup" ${checkbox(sw.characterExprMakeup !== false)}><span>角色表情妆容反换皮</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-cfg="strictOutfitPartIsolation" ${checkbox(dedup.strictOutfitPartIsolation !== false)}><span>服装跨部位严格隔离</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-cfg="verifyAiDupHit" ${checkbox(dedup.verifyAiDupHit !== false)}><span>AI 重复标记本地复核阀</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-cfg="useNameSimilarity" ${checkbox(dedup.useNameSimilarity !== false)}><span>启用名称相似度辅助判定</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-dedup-cfg="autoRemoveDuplicates" ${checkbox(dedup.autoRemoveDuplicates !== false)}><span>预览默认自动去除重复项</span></label>
                    </div>
                    <div class="cps-field">
                        <label>自定义放行百搭词（逗号分隔，防重计算时自动忽略）</label>
                        <input type="text" class="cps-input cps-input-sm" data-er-dedup-base value="${htmlValue((dedup.customBaseTokens || []).join(', '))}" placeholder="例如：white shirt, long hair, smile">
                    </div>
                </div>

                <div class="cps-engine-card">
                    <div class="cps-engine-card-head">
                        <b><i class="fa-solid fa-scale-balanced"></i> 3. 提取持久化与刷库账本</b>
                        <p class="cps-meta">随机抽词使用软降权公式 <code>1 / (1 + count × k)</code>，高频词权重平滑衰减；同时记录「已扫」与「已用」双轨账本，避免反复抽到同一批标签。</p>
                    </div>
                    <div class="cps-engine-grid">
                        <div class="cps-field">
                            <label>软降权系数 k（0.1~2.0）</label>
                            <input type="number" class="cps-input cps-input-xs" min="0.1" max="2.0" step="0.1" data-er-rule-num="softWeightDecay" value="${htmlValue(rules.softWeightDecay)}">
                        </div>
                        <div class="cps-field">
                            <label>超大杂项分类折叠阈值（500~10000）</label>
                            <input type="number" class="cps-input cps-input-xs" min="500" max="10000" step="100" data-er-rule-num="bulkCategoryThreshold" value="${htmlValue(rules.bulkCategoryThreshold)}">
                        </div>
                        <div class="cps-field">
                            <label>默认 Tag 避重模式</label>
                            <select class="cps-input cps-select cps-input-sm" data-er-dedup-mode>
                                <option value="soft" ${selectedValue(prefs.tagDedupMode, 'soft')}>软降权优先新词</option>
                                <option value="skip_used" ${selectedValue(prefs.tagDedupMode, 'skip_used')}>严格跳过已入库</option>
                                <option value="skip_scanned" ${selectedValue(prefs.tagDedupMode, 'skip_scanned')}>严格跳过已扫过</option>
                                <option value="off" ${selectedValue(prefs.tagDedupMode, 'off')}>关闭避重</option>
                            </select>
                        </div>
                        <div class="cps-field">
                            <label>当前刷库账本统计</label>
                            <div class="cps-engine-subrow">
                                <span class="cps-meta" data-er-ledger-stat>正在读取账本…</span>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-er-act="reset-ledger"><i class="fa-solid fa-rotate-left"></i>重置全部已扫账本</button>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="cps-engine-card">
                    <div class="cps-engine-card-head">
                        <b><i class="fa-solid fa-sliders"></i> 4. 导演积木、种子与图库性能</b>
                        <p class="cps-meta">单人护盾（Solo Lock）会在单角色出图时自动补强单人锚点防止多画人物；缩略图参数控制历史与衣柜封面压缩体积。</p>
                    </div>
                    <div class="cps-engine-grid">
                        <label class="cps-check"><input type="checkbox" data-er-ui="directorSoloLock" ${checkbox(Boolean(ui.directorSoloLock))}><span>开启单人护盾（Solo Lock）</span></label>
                        <label class="cps-check"><input type="checkbox" data-er-ui="smartSlotByCategory" ${checkbox(ui.smartSlotByCategory !== false)}><span>标签库按分类智能进槽</span></label>
                        <div class="cps-field">
                            <label>导演台撤销步数上限（10~50）</label>
                            <input type="number" class="cps-input cps-input-xs" min="10" max="50" step="5" data-er-rule-num="undoMaxSteps" value="${htmlValue(rules.undoMaxSteps)}">
                        </div>
                        <div class="cps-field">
                            <label>缩略图最大宽度 px（200~640）</label>
                            <input type="number" class="cps-input cps-input-xs" min="200" max="640" step="20" data-er-rule-num="thumbMaxWidth" value="${htmlValue(rules.thumbMaxWidth)}">
                        </div>
                        <div class="cps-field">
                            <label>缩略图压缩质量（0.50~0.95）</label>
                            <input type="number" class="cps-input cps-input-xs" min="0.5" max="0.95" step="0.02" data-er-rule-num="thumbQuality" value="${htmlValue(rules.thumbQuality)}">
                        </div>
                        <div class="cps-field">
                            <label>种子收藏夹（当前 ${bmCount} 条）</label>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs" data-er-act="clear-seed-bookmarks" ${bmCount ? '' : 'disabled'}><i class="fa-solid fa-trash"></i>清空种子收藏夹</button>
                        </div>
                    </div>
                    <div class="cps-engine-footer">
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-btn-sm" data-er-act="reset-all-engine-rules"><i class="fa-solid fa-arrow-rotate-left"></i>恢复全部引擎规则默认</button>
                    </div>
                </div>
            </div>`);
    },

    bindEngineRulesEvents(root) {
        const box = root?.querySelector('[data-engine-rules-root]');
        if (!box) return;
        const refreshLedgerStat = async () => {
            const statEl = box.querySelector('[data-er-ledger-stat]');
            if (!statEl) return;
            try {
                const raw = await getMeta('tagUsageLedger', null);
                const ledger = normalizeTagUsageLedger(raw);
                const usedN = Object.keys(ledger.counts || {}).length;
                const scanN = Object.keys(ledger.scanned || {}).length;
                statEl.textContent = `已扫 ${scanN} 词 · 已入库 ${usedN} 词`;
            } catch {
                statEl.textContent = '账本读取失败';
            }
        };
        refreshLedgerStat();

        box.addEventListener('change', (ev) => {
            const el = ev.target;
            if (!el) return;
            if (el.dataset.erUi) {
                setUiState({ [el.dataset.erUi]: Boolean(el.checked) });
                if (el.dataset.erUi === 'atReplaceEnabled') this.renderAtHitBar?.();
                if (el.dataset.erUi === 'directorSoloLock') this.renderDirectorSmartFooter?.();
                return;
            }
            if (el.dataset.erRule) {
                saveEngineRules({ [el.dataset.erRule]: Boolean(el.checked) });
                return;
            }
            if (el.dataset.erRuleSel) {
                saveEngineRules({ [el.dataset.erRuleSel]: el.value });
                return;
            }
            if (el.dataset.erRuleNum) {
                const key = el.dataset.erRuleNum;
                const next = saveEngineRules({ [key]: Number(el.value) });
                el.value = String(next[key]);
                if (key === 'thumbMaxWidth' || key === 'thumbQuality') {
                    setDefaultThumbnailOptions({ maxWidth: next.thumbMaxWidth, quality: next.thumbQuality });
                }
                return;
            }
            if (el.dataset.erCover) {
                saveAutoCoverConfig({ [el.dataset.erCover]: Boolean(el.checked) });
                return;
            }
            if (el.dataset.erCoverType) {
                saveAutoCoverConfig({ types: { [el.dataset.erCoverType]: Boolean(el.checked) } });
                return;
            }
            if (el.dataset.erDedupSw) {
                saveExtractPrefs({ dedupSwitches: { [el.dataset.erDedupSw]: Boolean(el.checked) } });
                return;
            }
            if (el.dataset.erDedupCfg) {
                saveExtractPrefs({ dedupConfig: { [el.dataset.erDedupCfg]: Boolean(el.checked) } });
                return;
            }
            if (el.hasAttribute('data-er-dedup-base')) {
                const tokens = String(el.value || '').split(/[,，\n]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
                saveExtractPrefs({ dedupConfig: { customBaseTokens: tokens } });
                return;
            }
            if (el.hasAttribute('data-er-dedup-mode')) {
                saveExtractPrefs({ tagDedupMode: el.value, tagAvoidOverused: el.value !== 'off' });
                return;
            }
        });

        box.addEventListener('input', (ev) => {
            const el = ev.target;
            if (!el?.hasAttribute?.('data-er-dedup-th')) return;
            const val = Number(el.value);
            if (!Number.isFinite(val)) return;
            const lbl = box.querySelector('[data-er-th-label]');
            if (lbl) lbl.textContent = `${Math.round(val * 100)}%`;
            saveExtractPrefs({ dedupConfig: { threshold: val } });
        });

        box.addEventListener('click', async (ev) => {
            const presetBtn = ev.target?.closest?.('[data-er-dedup-preset]');
            if (presetBtn) {
                const preset = presetBtn.dataset.erDedupPreset;
                const th = DEDUP_PRESET_THRESHOLDS[preset] ?? 0.68;
                saveExtractPrefs({ dedupConfig: { preset, threshold: th } });
                this.renderSettings({ preserveScroll: true });
                return;
            }
            const actBtn = ev.target?.closest?.('[data-er-act]');
            if (!actBtn) return;
            const act = actBtn.dataset.erAct;
            if (['sanitize-aliases', 'reset-ledger', 'clear-seed-bookmarks'].includes(act)) {
                await this.runEngineMaintenanceAction(act, actBtn, { onLedgerChanged: refreshLedgerStat });
                return;
            }
            if (act === 'reset-all-engine-rules') {
                const ok = await confirmDialog({
                    title: '恢复全部引擎规则默认',
                    message: '将把 @ 规则、自动封面、防重参数、刷库系数、单人护盾与缩略图压缩全部恢复为出厂默认值。继续？',
                    confirmText: '确认恢复',
                    danger: true,
                });
                if (!ok) return;
                const resetRes = resetAllEngineRules();
                setDefaultThumbnailOptions({
                    maxWidth: resetRes.engineRules.thumbMaxWidth,
                    quality: resetRes.engineRules.thumbQuality,
                });
                this.renderAtHitBar?.();
                this.renderDirectorSmartFooter?.();
                this.renderSettings({ preserveScroll: true });
                toast('已恢复全部引擎规则为默认值。', 'success');
            }
        });
    },

    async runEngineMaintenanceAction(act, actBtn, { onLedgerChanged = null } = {}) {
        if (act === 'sanitize-aliases') {
            if (actBtn) actBtn.disabled = true;
            try {
                const res = await sanitizeAllPresetAliases();
                await this.reloadWardrobeData?.();
                await this.reloadComboPresets?.();
                this.invalidateAtIndex?.();
                toast(`已完成历史别名规范化，共清理 ${res?.updated || 0} 条预设的冗余别名。`, 'success');
            } catch (err) {
                toast(`别名清洗失败：${err?.message || err}`, 'error');
            } finally {
                if (actBtn) actBtn.disabled = false;
            }
            return;
        }
        if (act === 'reset-ledger') {
            const ok = await confirmDialog({
                title: '重置全部已扫账本',
                message: '将清空本地记录的已扫标签轨迹（不影响已入库预设），后续随机抽词将重新覆盖全部标签。继续？',
                confirmText: '确认重置',
            });
            if (!ok) return;
            const raw = await getMeta('tagUsageLedger', null);
            const next = clearScannedTags(normalizeTagUsageLedger(raw), null);
            next.scanned = {};
            next.counts = {};
            next.pairs = {};
            await setMeta('tagUsageLedger', next);
            if (this.extractSession) this.extractSession.tagUsageLedger = next;
            if (typeof onLedgerChanged === 'function') await onLedgerChanged();
            toast('已重置全部已扫账本。', 'success');
            return;
        }
        if (act === 'clear-seed-bookmarks') {
            const ok = await confirmDialog({
                title: '清空种子收藏夹',
                message: '将删除所有已收藏的种子记录，无法撤销。继续？',
                confirmText: '确认清空',
                danger: true,
            });
            if (!ok) return;
            clearSeedBookmarks();
            this.renderQuickParamsBar?.();
            this.renderSettings({ preserveScroll: true });
            toast('已清空种子收藏夹。', 'success');
        }
    },

    bindStorageMaintenanceEvents(root) {
        const row = root?.querySelector?.('#cps-storage-maintenance-row');
        if (!row) return;
        row.addEventListener('click', async (ev) => {
            const actBtn = ev.target?.closest?.('[data-er-act]');
            if (!actBtn) return;
            await this.runEngineMaintenanceAction(actBtn.dataset.erAct, actBtn);
        });
    },
};
