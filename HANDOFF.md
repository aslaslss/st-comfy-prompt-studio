# HANDOFF：ComfyUI 全能提示词工作台

- 更新时间：2026-12-18（第十七次更新，**v1.5.0**：五大核心模块升级——① 分功能独立 AI 路由与指数退避重试（`src/defaultData.js` `DEFAULT_AI_ROUTING`、`src/profileManager.js` `normalizeAiRouting/getAiRoutingSettings/saveAiRoutingSettings`、`src/stIntegration.js` `AI_FEATURES/resolveFeatureAiRoute` 与 `requestAiCompletion` 重试循环、`src/ui/settings.js` 分功能面板，以及 `ui.js`/`director.js`/`extractWizard.js`/`wardrobe.js` 全量 AI 调用点接入 `featureKey`）；② 导演积木台增强（`src/directorEngine.js` + `src/ui/director.js`：三槽独立锁、MOSS 衔接胶囊、13 类定向随机（禁人物随机、屏蔽 `>3000` 大词库、`_` 转空格）、`✨ 散词融句`、标签库「按分类智能进槽」、`src/db.js` 升级 `DB_VERSION = 5` 新增 `scenePresets` 片场预设并纳入全量备份恢复、多角色分身防串衣子标签）；③ `@名字` 关键词绑定与后台替换（新建 `src/atKeywordEngine.js` 最长优先字典匹配支持 `@Gu Caiwei` 与单次无递归展开、`wardrobe.js` 角色/服装新增 `aliases`、`profileManager.js` 新增 `customKeywords`、`autocomplete.js` 接入 `@` 补全、`director.js` 命中胶囊条/临时覆盖/`@词库` 弹窗、`ui.js` 出图静默展开并联动归类与 LoRA）；④ 全场景统一图片操作、直设封面与底栏快捷参数栏（新建 `src/imageActions.js` 全屏灯箱/450ms 长按与右键快捷修改抽屉/直设人物与服装封面/极速 `×` 删图全链同步+5 秒撤销 Toast，`history` 记录保存 `workbenchSnapshot`，`ui.js`/`history.js`/`wardrobe.js` 接入且外层 3:4 卡片不叠双 `×`，底栏新增 `[档案 ▾]·[画幅 ▾]·[随机/锁上次种子]`）；⑤ 酒馆聊天自然段落插图（新建 `src/chatIllustration.js`，顶栏总开关灯默认关且零占用、支持手动画笔/自动 `MESSAGE_RECEIVED`、零篡改 `chat.mes` 存 `extra.cpsImages`、单次分镜严格保留 DB 角色 `appearance`、段落内嵌/文末画廊、骨架屏、折叠策略、可编辑模板与最新消息试跑分镜）；`style.css` 追加全套暗/亮高对比与 `<=768px` 响应式样式；`manifest.json` 升级 `1.4.0 → 1.5.0`；验证：36 个 `.js` 全部通过 `node --check`，`node .research\cps-core.test.mjs` 全部通过（含 v1.5 新增单测），无头 Chrome 套件需在本地终端运行。）
- 上一轮（第十六次更新，**v1.4.0**：标签工作台「提示词编辑」升级为「导演排戏操作台」+ 桌面 Liquid-Glass 视觉重塑与新 Logo——新增纯逻辑模块 `src/directorEngine.js`（`DIRECTOR_STYLES`、`DIRECTOR_TWEAKS` 8 枚风格化微调胶囊、`composeDirectorPrompt` MOSS `, wearing ` 无损拼接、`splitPromptToDirectorSlots` 零延迟启发式拆槽、`shouldShowNaturalLanguageBar`、`applySoloShield` 最终组装单人锚点、`buildDirectorWarnings`、`createUndoStack(15)` 及全部 AI 提示词构造器）与 UI 模块 `src/ui/director.js`（`directorMethods` 混入 `PromptStudioApp.prototype`）；`src/ui/shellTemplate.js` 升级顶栏风格胶囊、归类角色徽章条、`积木 | 文本 | 胶囊` 三视图、收口工具栏与胶囊辅条、中文导演指令栏（`译入/追加`｜`AI 局部改写`）、三段积木容器、智能自然语言助手条与 `最终组装词 / 存为预设`，并替换左上角为极简几何星芒 SVG；`src/profileManager.js` `ui` 新增 `directorStyle / directorSoloLock / directorInputMode / editorModeUserPicked`（`editorMode` 默认 `'blocks'`）；`src/ui.js` 接入 `directorMethods`、15 步撤销/重做（含 `Ctrl+Z` / `Ctrl+Shift+Z`）、`generate()` 最终组装阶段挂载 `applySoloShield`（不污染 `editorText`）、保留所有既有 DOM ID 与胶囊/衣柜/剧情生词联动；`style.css` 追加 Liquid-Glass 双主题视觉系统（暗色冷黑曜石玻璃 + 亮色冷白磨砂玻璃，保留移动端零模糊防发热）与导演操作台全套响应式样式；`manifest.json` / `index.js` 升级 `1.3.0 → 1.4.0`；注：当前环境禁止执行终端命令，未运行 `node --check` 与无头浏览器测试，需在本地环境执行验证。）
- 上一轮（第十四次更新，2026-12-17：提取向导三模式 + 列胶囊 + 附加正文 + 双层防重、角色/衣柜批量删除、桌面暖奶油咖色布局与手机端深度适配——`src/extractPrompts.js` 新增 `EXTRACT_MODES` / `normalizeExtractMode` / `extractModeRule`、`OUTFIT_DUP_THRESHOLD = 0.66`、`normalizeOutfitName` / `outfitNameCore` / `outfitNameSimilarity`、`outfitPromptTokens` / `outfitPromptSimilarity` / `outfitSimilarity`、`findOutfitDuplicate`（显式 `matchedOutfitId` 命中 `reason: 'matchedId', score: 1`）、`matchOutfitsAgainstWardrobe`、`buildOutfitCatalog(outfits, { preferredNames, limit = 120 })`；`buildExtractSystemPrompt({ style, splitSetParts, mode, existingOutfits })` 注入 `## 现有衣柜目录（防重参考，共 N 件，已列出 M 件）`（`- id: X | name: Y | category: Z | source: S | prompt: P`）与 `## 服装防重硬规则（必须遵守）`，`buildExtractUserPrompt({ rows, mode, recentMessages })` 追加 `## 附加最近正文（聊天记录，仅作补充参考）` / `### 正文 N（speaker）`，`normalizeExtractionResult(data, { mode })` 按模式清空角色或服装（仅服装模式顶层 `outfits` 排前、角色自带 outfits 展平），`normalizeExtractedOutfit` 保留 `matchedOutfitId`；`src/loreDatabaseAdapter.js` 新增 `columnOverrideKey(table, header)` / `resolveColumnState(table, header, { excludeLongText, columnOverrides })` / `buildExtractionRows({ ..., columnOverrides })`；`src/profileManager.js` 的 `normalizeExtractPrefs` 新增 `mode` / `attachRecent` / `attachCount`（0..20 默认 3）/ `shujuku.columnOverrides`（仅 `'include'|'exclude'`）；`src/stIntegration.js` 新增 `getRecentChatExcerpt(count, { maxChars = 9000 })`；`src/combobox.js` `position()` 按 `window.visualViewport` 自动翻转限高；`src/ui.js` 提取向导升级（列胶囊 `.cps-col-pill.is-included|is-excluded[data-xaction="toggle-column"]`、模式分段 `.cps-extract-mode-btn[data-xaction="extract-mode"]`、附加正文 `.cps-attach-chip` + `[data-xfield="attach-count"]`、`extractStatsText` 实时统计、`findExistingCharacter` / `extractOutfitCatalog` / `runExtractPreview` 注入衣柜目录并本地匹配 `dup`、`outfitStrategySelectHtml` / `outfitDupBadgeHtml` / `outfitDupDiffHtml`、角色 `已存在` 徽章与 `char-strategy`（`skip|overwrite|append`，默认 `skip`）、服装 `疑似与「…」重复` 可展开新旧提示词对比与 `outfit-strategy`（`skip|overwrite|import`，默认 `skip`）、批量 `preview-batch-skip/update/outfit-skip`、`applyExtractionResult` 按模式过滤 / 跳过计数 / `overwrite` 原地更新保留 `id/createdAt/sourceCharacterId`、toast 汇总跳过数）；角色页 `character-clear` + `clearCharactersFlow`、服装页 `outfit-delete-selected` / `outfit-clear-all` + `removeOutfitsByIds` / `deleteSelectedOutfitsFlow` / `clearOutfitsFlow`；`renderWardrobe` 顶栏合并为单行 `.cps-wardrobe-head-row`、`characterListHtml` 空态改为单一居中空状态卡、服装卡操作栏三键单行 27px 不裁切；`shellTemplate` 工具栏分组 + 分隔线 + 全宽 `.cps-quick-translate` 独立条 + 标签库 `尺寸` 内联；快捷工作台 `mobileQuickExpanded` 移动端默认折叠为吸底栏；`style.css` 桌面暖奶油咖色块（约 L9624 起）与 `@media (max-width: 768px)` 深度适配块（约 L10522 起：工具栏单行横滑优先项、对照栏 `max-height: 88px`、全宽翻译条、分类横滑、底部操作栏吸底、衣柜 52px 单行顶栏、3:4 两列、快捷工作台折叠吸底、提取弹窗真全屏三段式 + 目标风格 2×2 + 预览卡片上下分层、其余弹窗 `calc(100vw - 24px)` / `90dvh`）；`manifest.json` `1.1.0 → 1.2.0`；`node --check` 全部 JS、`cps-core.test.mjs` → `CORE TESTS PASS`、`cps-browser-test.mjs` → **73/73**（新增 5 步与截图 66–83）
- 上一轮（第十三次更新，2026-12-17：移动端 `390×844` 六项交互与排版修复——新增通用可搜索下拉组件 `src/combobox.js`（`comboControlHtml` / `createComboboxManager` / `closeGlobalCombobox`，body 挂载 `#cps-combo-popover` `z-index: 99999`，`pointerdown` 选中避免 blur 抢跑，首次点击输入框或箭头立即展示全部候选并高亮当前值，实际键入才过滤，选项 `min-height: 40px`），全面替换原生 `<datalist>`（设置页模型 / 采样器 / 调度器 / VAE / CLIP / 添加 LoRA、触发器 LoRA、工作流可视化检查器全部资产字段与 rgthree 槽位）；`src/workflowVisualizer.js` 移动端真全屏三段式弹窗（`position: fixed; inset: 0; height: 100dvh`，顶栏标题 + 占位符状态 + 关闭 `×`、中间自适应内容区、底栏 `取消 / 应用修改`）+ `节点列表`（默认首屏，节点卡片 + 占位符徽标）/ `画布视图`（全宽 SVG ≥ 320px，单指拖拽 + 双指缩放 + 缩放按钮）/ `节点属性` 三视图切换，点节点自动切入属性；`src/ui.js` 移动端侧栏默认收起为覆盖式抽屉（`.cps-sidebar-scrim` 遮罩 + 抽屉右上 `×`，载入预设 / 切换页签 / 跨断点自动收起）、`comboListFor()`（`source: 'viz'` 取 `getVisualizerCapabilities()`）与工作流可视化传入 `capabilities`；`style.css` 修复 `.cps-ai-url-row` / `.cps-style-options-4` 在纵向 Flex 中 `flex-basis: 320px` 被当作高度导致「副 API 地址」下方约 200px 空白（现间距约 12px）、角色与衣柜顶栏两行紧凑重排（`display: contents`，统计胶囊 `white-space: nowrap`，顶栏约 80~110px）、标签工作台工具栏换行不溢出；`manifest.json` 版本 `1.0.0 → 1.1.0`；浏览器测试 **68/68**（新增第 68 步 `390×844` 专项与截图 59–65））
- 上一轮（第十二次更新，2026-12-17：角色与衣柜卡片极限瘦身 + 角色库绑定酒馆角色卡与自动切换 + 剧情生词闭环——`characters` 表新增 `boundCardKey`（单人 `card:${avatar || name}` / 群聊 `group:${groupId}` / 空串未绑定）与 `boundCardName`，`outfits` 始终全局共享；`wardrobe.js` 新增 `normalizeStCardKey` / `buildStCardKey` / `characterBoundCardKey` / `countUnboundCharacters`、`CHARACTER_SOURCE_TYPES` 增 `story`（剧情生成）、`filterCharacters` 支持 `cardKey`（`__unbound__`）；`stIntegration.js` 新增 `getActiveStCardInfo()` / `subscribeStCardChanges()`（监听 `CHAT_CHANGED` 兼容 `CHARACTER_SELECTED`）与 `generateStoryPrompt()`（走 `requestAiCompletion`）；`extractPrompts.js` 新增 `STORY_PROMPT_MARKER` / `STORY_PROMPT_INPUT_MARKER` / `STORY_OUTFIT_CATEGORIES` / `buildStoryPromptSystemPrompt` / `buildStoryPromptUserPrompt` / `normalizeStoryPromptResult` / `parseStoryPromptResponse`；`ui.js` 服装卡与外层角色卡极限瘦身（单行底栏、编辑/删除移至右上角圆形图标、底部仅「写入 / 替换 / 预览」三按钮不折行）、角色库分段胶囊「当前角色卡 / 全部角色」与未绑定旧角色提示条一键归入当前卡、角色资料与新建角色弹窗新增「所属角色卡」、`openStoryPromptDialog()` + `applyStoryPromptResult()` 剧情生词弹窗（库内外貌原文直取、新角色自动入库并绑定当前卡、新服装可选入库、自动归类 `characterIds` 与绑定 LoRA 联动、替换/追加/写入并直接出图三按钮）；`profileManager.js` `ui` 新增 `characterCardScope` / `storyPromptStyle` / `storyPromptAutoCharacter` / `storyPromptAutoOutfit` / `storyPromptMatchScope`；`style.css` 追加瘦身网格与剧情生词双主题样式；浏览器测试 **67/67**）
- 上一轮（第十一次更新，2026-12-16：角色与衣柜 MOSS 联动升级与提示词预览补全——`extractPrompts.js` 新增导出 `MOSS_EXTRACTION_RULES` 6 条规则（单短语无句号、去网文虚词转客观视觉词、颜色+材质+版型+结构细节、服装字段绝对纯净可双用、禁画风/构图/背景光影、同角色同类服装去重合并）并注入 MOSS 提取系统提示词；`wardrobe.js` 新增 MOSS 归一化与智能拼接（`normalizeMossSegment/Outfit/Appearance`、`stripOutfitWearingText`、`endsWithWearing`、`composePureOutfitPrompt`、`composeWardrobeWritePrompt`：外貌+单件 `, wearing {outfit}`、多件自然语言列举、追加自动 `, wearing ` 衔接、去重、不写回原 `prompt`）与纯服装平铺模板 `OUTFIT_ONLY_MOSS_TEMPLATE` / `buildOutfitOnlyMossPrompt` / `buildOutfitOnlyPrompt({ promptOverride })`；`ui.js` 写入分派 MOSS 拼接、衣柜混搭区 `#cps-mix-preview` 实时预览与一键复制、服装卡片 `title` + 原地 `预览` 展开、编辑服装弹窗 `#cps-outfit-pure-prompt-panel` 纯服装提示词联动/微调/恢复/提交 override、提取弹窗 `#cps-extract-prompt-entry` 显眼入口与切风格/拆分实时刷新；修复 `#cps-outfit-pure-prompt` 重复 id；浏览器测试 **66/66**）
- 第十次更新（2026-12-16）：修复「角色详情 → 所有服装（衣柜混搭）」搜索框与侧栏「提示词预设」搜索框在纵向 Flex 容器中被撑成 180px 高的排版 Bug——`.cps-searchbox` 基础规则 `flex: 1 1 180px` 在 `flex-direction: column` 容器里把 flex-basis 当作高度，导致 `<input>` 贴顶、绝对定位的放大镜落到输入框下方、下方留大片空白；现改为 `flex: 0 1 auto; height: auto`，仅在横向搜索行内伸展，角色详情混搭搜索框改写为 `.cps-searchbox-row.cps-detail-mix-search` 并新增实时计数 `#cps-detail-outfit-count`（当时浏览器测试 65/65）
- 第九次更新（2026-12-16）：① 出图设置分区重构——顶部可折叠「全局服务（全档案共用）」聚合区（嵌套 ComfyUI 连接与全局 AI，实时摘要 `#cps-global-summary`），其下「配置档案」分组说明 + 显式「保存当前档案」按钮 +「有未保存修改」小圆点，逐项核验切换档案时工作流/固定词与触发器/模型采样调度器 VAE CLIP/宽高步数 CFG 种子/LoRA 与两个兼容开关全量隔离；② 修复提取向导数据库列表勾选/展开行滚动条跳回顶部（重绘前后保存恢复 `scrollTop`）并把提取选择持久化到 `extensionSettings.extractPrefs`，修复衣柜混搭搜索框图标独占空白行；③ 「角色与衣柜」升级为 3:4 画廊（角色/服装卡片、三级封面兜底、Canvas 缩略图 `thumbBlob`）、角色专属详情页（资料与外观 / 角色与衣柜 / 角色图库灯箱 + 绑定 LoRA）、服装详情弹窗（图库选图 / 本地上传 / 一键生成无人物纯服装预览图并自动设为封面、换种子重生成）、历史记录 `characterIds/outfitIds` 多角色归类与总历史「按角色筛选」胶囊；④ 衣柜页底部内嵌可折叠「快捷出图工作台」（与主工作台共享草稿、待归类角色徽章、一键生成/中止/参数摘要/微型预览）；IndexedDB 升级 v4；浏览器测试 65 步）
- 项目根目录：`D:\DSH-Workspace\st-comfy-prompt-studio`
- 目标宿主：SillyTavern 1.18.0+（纯前端 UI Extension；手机端遮挡修复针对 1.19.0 移动端层级）
- 当前结论：**代码主体已写完；语法检查（20 个 ES Module）、纯逻辑单测、manifest 校验通过；已用本地酒馆桩 + mock ComfyUI + mock OpenAI 兼容端点 + headless Chrome 跑通 73 步 UI 联调（73/73 通过，含 390×844 移动端专项，截图在 `.research/shots/`）。仍未在真实 SillyTavern 1.18.0 / 1.19.0（含真实手机端） / 真实 ComfyUI / 真实 shujuku / 真实第三方 AI 服务上验收，不能宣称“安装到真实酒馆即可用”。**
- 第十四次更新（2026-12-17）改动：
  - **一、提取向导升级**：
    - `src/extractPrompts.js`：新增 `EXTRACT_MODES = [{ id: 'both', label: '人物 + 服装' }, { id: 'characters', label: '仅提取人物' }, { id: 'outfits', label: '仅提取服装' }]`、`normalizeExtractMode(value)`、`extractModeRule(mode)`（`characters` 追加「仅提取人物」模式硬规则：只输出角色并清空 `outfits`；`outfits` 追加「仅提取服装」模式硬规则：`characters: []`、只输出独立服装）；`buildExtractSystemPrompt({ style, splitSetParts, mode, existingOutfits })` 在非 `characters` 模式注入 `## 现有衣柜目录（防重参考，共 N 件，已列出 M 件）`（行格式 `- id: X | name: Y | category: Z | source: S | prompt: P`）与 `## 服装防重硬规则（必须遵守）`（要求原样复制 `matchedOutfitId`、严禁改名重复输出）；`buildExtractUserPrompt({ rows, mode, recentMessages })` 追加 `## 附加最近正文（聊天记录，仅作补充参考）` 与 `### 正文 N（speaker）` 区块；`normalizeExtractionResult(data, { mode })` 按模式清空 `characters` 或 `outfits`（`outfits` 模式顶层 `outfits` 排前，角色自带 outfits 展平并补 `sourceCharacterName`）；`normalizeExtractedOutfit` 保留 `matchedOutfitId`。
    - `src/loreDatabaseAdapter.js`：新增导出 `columnOverrideKey(table, header)`（`${table.name || table.id}::${header}`）、`resolveColumnState(table, header, { excludeLongText, columnOverrides })`（返回 `{ kept, longStory, overridden }`，手动覆盖优先于全局「排除超长纯剧情字段」）、`buildExtractionRows({ ..., columnOverrides })` 传递列级覆盖。
    - `src/profileManager.js`：`normalizeExtractPrefs` 新增 `mode`（`both|characters|outfits`）、`attachRecent`（布尔，默认 `false`）、`attachCount`（0..20 默认 3）、`shujuku.columnOverrides`（仅保留 `'include'|'exclude'`）；`getExtractPrefs()` / `saveExtractPrefs(patch)` 读写。
    - `src/stIntegration.js`：新增导出 `getRecentChatExcerpt(count = 6, { maxChars = 9000 })`——从 `ctx.chat` 末尾倒序取非空非 `is_system` 消息（`stripHtml`、单条截断 1400 字、`maxChars` 截断），返回 `{ excerpt, messages: [{ speaker, text, isUser }], characterName, chatLength }`。
    - `src/ui.js` 提取向导：`openExtractWizard` state 新增 `mode / attachRecent / attachCount / columnOverrides`；`persistExtractPrefs` 写 `shujuku.columnOverrides`；`extractRecentMessages` / `extractRecentChars` / `findExistingCharacter` / `extractOutfitCatalog(preferredNames, mode)`（`characters` 模式返回 `[]`）/ `extractStatsText`（`将发送 N 条资料 · 约 X 字符[ · 附加正文 N 条（约 X 字符）][ · 已按性别跳过 N 行]`）；`computeExtractRows` 返回 `recent` 并把正文字符计入 `totalChars`；`extractTableListHtml` 行内 `库中已有` 徽章 + 展开表底部 `.cps-extract-cols.cps-extract-dropped` 列胶囊 `button.cps-col-pill.is-included|is-excluded[data-xaction="toggle-column"][data-table][data-header][aria-pressed]`（文案 `✓ header` / `× header(已排除)`）；`extractConfigHtml` 顶部 `.cps-extract-mode-row`（三段 `.cps-extract-mode-btn[data-xaction="extract-mode"][data-value="both|characters|outfits"]` + `.cps-extract-mode-hint`）、`.cps-extract-controls-row`（性别 chips + `.cps-extract-attach-group`：`input[data-xcheck="attach-recent"]`、`.cps-attach-chip[data-xaction="attach-count"][data-value="0|3|5|10"]` 文案 `不附带`/`3条`/`5条`/`10条`、数字输入 `[data-xfield="attach-count"]`）、`.cps-extract-stats-row`（`#cps-x-stats` + `.cps-extract-recent-note` 说明「正文仅作补充参考，与表格/世界书冲突时以最新正文为准」）、`.cps-extract-style-row`（4 列 `.cps-style-options-4` + `.cps-style-option`）；弹窗头 `span.cps-extract-head-route#cps-x-head-route` 路由简标；三源按钮含 `.cps-source-tab-text` / `.cps-source-tab-short`（移动端 `世界书`/`数据库`/`JSON`）；footer `#cps-x-footer-hint` + `[data-xfooter="close|run|apply"]`。事件：`extract-mode`（重置 `systemPromptOverride` 与旧预览）、`attach-count`、`toggle-column`（写 `state.columnOverrides[key] = current.kept ? 'exclude' : 'include'` 并重绘重算统计）、`attach-recent`、`char-strategy`（`skip|overwrite|append`）、`outfit-strategy`（`data-kind` `co|part|so` + `data-ci/data-oi/data-pi`）、`preview-batch-skip/update/outfit-skip`、`toggle-outfit-diff`。
  - **二、强力防重（人物 + 服装双层）**：
    - `src/extractPrompts.js`：新增 `OUTFIT_DUP_THRESHOLD = 0.66`、`normalizeOutfitName(name)`（小写、去空白与标点）、`outfitNameCore(name)`（去除颜色/材质/款式修饰词后的核心衣物词）、`outfitNameSimilarity(a, b)`（规范化相等 1；核心词包含或重合 Jaccard；否则字符二元组 Dice）、`outfitPromptTokens(prompt)` / `outfitPromptSimilarity(a, b)`（英文实词 Jaccard，去停用词与穿戴/画风词）、`outfitSimilarity(a, b)`（名称相似度 0.55 + 提示词相似度 0.45，同 `category` +0.06、同 `sourceCharacterName` +0.04，封顶 1）、`findOutfitDuplicate(outfit, wardrobe)`（`matchedOutfitId` 直接命中 `reason: 'matchedId', score: 1`；否则遍历取最高分 ≥ 阈值返回 `{ outfit, score, reason }`）、`matchOutfitsAgainstWardrobe`、`buildOutfitCatalog(outfits, { preferredNames, limit = 120 })`（优先列出与本次待提取角色同来源的服装）。
    - `src/ui.js`：预览阶段 `runExtractPreview` 构建 `catalog = extractOutfitCatalog(...)` 传给系统提示词；解析后 `markOutfit` 计算本地 `dup: { id, name, prompt, score, reason } | null`，命中时默认 `strategy = 'skip'`，否则 `'import'`；`outfitDupBadgeHtml` 渲染可点击 `button.cps-badge.cps-badge-dup[data-xaction="toggle-outfit-diff"][aria-expanded]` 文案 `疑似与「现有服装名」重复`，`outfitDupDiffHtml` 展开两列新旧英文提示词与 `匹配度 N% · reasonLabel`（`matchedId` → `AI 命中旧服装 ID`）；角色卡命中角色库时 `.is-existing.is-skip` + `span.cps-badge.cps-badge-warn.cps-badge-exists`「已存在」+ `select[data-xcheck="char-strategy"][data-index]`（`不管（跳过）` 默认 / `更新覆盖外貌与资料` / `保留外貌，仅追加新服装`，仅含服装提取时显示）；预览顶部 `.cps-extract-preview-bar` 批量按钮 `老人物全部跳过` / `老人物全部更新` / `疑似重复服装全部跳过`；`applyExtractionResult` 按 `mode` 过滤（`characters` 模式不处理服装；`outfits` 模式不处理角色），`checkedChars = checked !== false && strategy !== 'skip'`，`skippedStandaloneCount` 统计被跳过的疑似重复服装，`applyOutfit` 的 `overwrite` 分支命中 `dup.id || matchedOutfitId` 时原地更新（保留 `id/createdAt/sourceCharacterId/sourceCharacterName`，更新 `name/category/prompt/updatedAt`，`updatedOutfitCount++`），否则新增；角色 `overwrite/append` 走 `mergeCharacterWithExisting`；toast `已入库：新增 X 个角色、更新 Y 个角色、新增 Z 件服装[、覆盖更新 N 件服装][、跳过 K 件重复服装]。`
  - **三、角色预设页 & 服装预设页批量删除**：
    - `src/ui.js`：`clearCharactersFlow()`（标题 `清空当前卡（N 个角色）` / `清空全部角色（N 个角色）`，危险确认按钮 `确认清空 N 个角色`，正文强调「仅删除角色预设，不会删除全局衣柜服装与总图库原图」）；角色工具栏 `button.cps-btn-danger-soft[data-action="character-clear"]` 文案 `清空当前卡` / `清空全部角色`，无角色时 `disabled`；`removeOutfitsByIds(ids)`、`deleteSelectedOutfitsFlow()`（标题 `删除选中的 N 件服装`、确认 `确认删除 N 件`、正文含「不会影响只读的「标签库服饰」」）、`clearOutfitsFlow()`（标题 `一键清空衣柜（N 件）`、确认 `确认清空 N 件`、正文含「全部 N 件」与「不会影响只读的「标签库服饰」」）；`handleAction` 新增 `character-clear` / `outfit-delete-selected` / `outfit-clear-all`；服装页 `.cps-outfit-toolbar` 的 `button.cps-outfit-delete-selected` 文案 `删除选中 (N)`（勾选 0 件置灰，≥ 1 件高亮启用）与 `一键清空衣柜`。
  - **四、桌面端全界面暖奶油咖色布局与按钮美化**：
    - `src/ui.js`：`renderWardrobe` 顶栏合并为 `section.cps-card.cps-wardrobe-head > div.cps-wardrobe-head-row`（`.cps-wardrobe-seg` 两枚 `button.cps-wardrobe-tab[data-action="wardrobe-tab"]` 带 `span.cps-seg-count` `(N)` + `#cps-wardrobe-meta` + `button.cps-wardrobe-extract-btn` 含 `.cps-extract-btn-text`「从世界书 / 数据库提取」/ `.cps-extract-btn-short`「提取」）；`characterListHtml()` 无角色时只返回单个 `div.cps-inline-empty.cps-empty-card.cps-wardrobe-empty-single`（标题「还没有角色预设」+ `character-new` / `extract-open` 按钮），删除第二个空状态长条；衣柜纠错文案改为「左上角勾选框」；`outfitCardHtml` 三键均匀单行（`.cps-outfit-card-actions` 高 ≤ 38px，桌面按钮 27px、隐藏图标、`text-overflow: clip` 不裁切）；`shellTemplate` 工具栏拆为 `.cps-tool-group.cps-tool-group-main`（`story-prompt-open` 剧情生词、`random-tag`、`translate-tags`、`#cps-random-mode-badge.cps-mode-pill`、`random-rules`）与 `span.cps-tool-divider` + `.cps-tool-group.cps-tool-group-clean`（`clear-disabled` / `clear-all` / `toggle-cap-delete` / `label.cps-check.cps-ac-toggle`），`.cps-quick-translate` 移出为工具栏与编辑区之间的独立全宽条，标签库 `.cps-inline-field.cps-tag-size-field` 文案「尺寸」内联；`quickSummaryText()` / `quickWorkbenchHtml` 新增 `.cps-quick-head-actions`（移动折叠态 `一键生成` + `quick-toggle`）与 `#cps-quick-status`「队列空闲」`white-space: nowrap`；`quick-toggle` 在移动端翻转 `mobileQuickExpanded`。
    - `style.css`：桌面块（约 L9624 起）重写衣柜单行顶栏（约 50px）、分段胶囊、工具栏按钮 30px、危险软按钮 `.cps-btn-danger-soft`、单一空状态卡、服装卡 26px 勾选/圆钮/27px 操作栏、快捷工作台柔和边框与 62px textarea、工具栏 30px 暖咖色胶囊 + `.cps-tool-divider`、全宽 `.cps-quick-translate`（重置基础 `flex: 1 1 280px; max-width: 390px` 为 `max-width: none; min-width: 0; flex: 0 0 auto`）、`.cps-library-tools > *` 与 `.cps-inline-field .cps-select` 30px、`.cps-library-tools .cps-inline-field { flex: 0 0 auto; flex-wrap: nowrap }`、提取弹窗模式分段/控制行/附加正文/统计行/4 列 56px 风格卡/28px 列胶囊/防重徽章与新旧对比/预览批量条；桌面隐藏 `.cps-extract-head-route` 与 `.cps-source-tab-short`。
  - **五、手机端全页面深度适配（`<= 768px`，重点 `390×844` / `360×800`）**：
    - `style.css` `@media (max-width: 768px)` 块（约 L10522 起）：`#cps-root.cps-overlay` / `.cps-overlay .cps-shell` `100vw × 100dvh; overflow: hidden` + safe-area；`input/textarea/select` 15px；`.cps-btn:not(.cps-btn-xs)` `min-height: 36px`；`.cps-icon-btn` 34px；`.cps-header` 固定 50px；`.cps-editor-toolbar` 单行横滑（`flex-wrap: nowrap; overflow-x: auto`、`.cps-tool-group { display: contents }`、按钮 34px、`order` 优先 `剧情生词` / `随机 Tag` / `翻译 Tag` / `清空禁用` / `清空所有`）；`.cps-quick-translate` 全宽单行；`.cps-glossary-list { max-height: 88px; overflow-y: auto }`；`.cps-category-nav` 单行横滑；`.cps-library-tools` flex-wrap 两行、控件 36px；`.cps-actionbar { position: sticky; bottom: 0 }`；衣柜 `.cps-wardrobe-head-row` 52px 单行（`.cps-wardrobe-seg { order: 0; flex: 1 1 auto }`、隐藏统计文本、页签 34px、提取按钮 36px 只显示「提取」）、筛选单行横滑、工具栏纵向分行、3:4 卡片 2 列、服装卡勾选/圆钮 28px、overlay 30px、操作栏按钮 34px 隐藏图标；快捷工作台 `.cps-quick-workbench.is-mobile` `position: sticky; bottom: 0` 折叠 `.cps-card-head` 52px、展开 `position: relative` + `.cps-quick-body { max-height: min(62dvh, 520px); overflow-y: auto }`、textarea 76px；其它弹窗 `.cps-dialog:not(.cps-extract-dialog)` `width: calc(100vw - 24px); max-height: 90dvh` 三段 flex；提取弹窗 `.cps-dialog-overlay:has(> .cps-extract-dialog) { padding: 0 }`、`.cps-dialog.cps-extract-dialog { position: fixed; inset: 0; width: 100vw; height: 100dvh; border-radius: 0; display: flex; flex-direction: column }`、body `flex: 1 1 auto; min-height: 0; overflow-y: auto`、底栏 `.cps-extract-actions` 3 列网格、源页签 3 等分（只显示短标签）、列表 `max-height: 38vh`、列胶囊 30px、模式分段 36px、`.cps-extract-style-row .cps-style-options-4 { grid-template-columns: repeat(2, minmax(0, 1fr)) !important }` + 50px 风格卡、预览卡头分层（徽章在策略选择器上方）、`.cps-outfit-diff` 单列；`@media (max-width: 480px)` 网格 2 列等。
  - **六、版本、测试与文档**：
    - `manifest.json`：`version` `1.1.0 → 1.2.0`（`minimum_client_version` 保持 `1.18.0`）。
    - `.research/cps-harness-server.mjs` 与 `.research/cps-harness-stub.js`：提取 mock 过滤衣柜目录行（`rowsText` 剔除 `- id:` 行，避免目录 `source:` 名污染按角色名判断）、识别「仅提取人物」/「仅提取服装」模式、追加改名重复 `酒红色丝绸睡袍`（`matchedOutfitId: ''`）与直接命中 `真丝睡袍`（`matchedOutfitId: catalogId`）、仅服装模式追加 `林夏·夏日晚风连衣裙`、仅人物模式追加 `白露`。
    - `.research/cps-core.test.mjs`：追加 Turn 15 单测块（模式/附加正文/衣柜目录/`matchedOutfitId`/名称与提示词相似度/`findOutfitDuplicate`/`matchOutfitsAgainstWardrobe`/`buildOutfitCatalog`/列级覆盖与 `normalizeExtractPrefs`/`getRecentChatExcerpt`）→ `CORE TESTS PASS`。
    - `.research/cps-browser-test.mjs`：新增 5 步（提取向导升级、服装防重、桌面几何、移动 390 几何、角色/衣柜批量删除，详见 14.3），旧断言适配防重（shujuku 入库 `新增 9 件服装、跳过 4 件重复服装` 等）；`node --check` 通过、`cps-browser-test.mjs` → **73/73**（`EXIT=0`）。
    - 同步更新 `README.md` 与本文件。
- 第十三次更新（2026-12-17）改动：
  - **一、通用可搜索下拉组件（替换全部原生 `<datalist>`）**：
    - 新增 `src/combobox.js`（纯前端零依赖）：导出 `comboControlHtml({ inputId, value, placeholder, list, source, inputAttrs, inputClass, toggleTitle, extraClass })`、`createComboboxManager({ getList })`、`closeGlobalCombobox()`；控件结构 `.cps-combo-control > input[data-combo-input][data-combo-list][data-combo-source?] + button.cps-combo-clear[data-combo-clear] + button.cps-combo-toggle[data-combo-toggle]`；唯一浮层 `#cps-combo-popover.cps-search-combo-menu` 挂在 `document.body`（`position: fixed; z-index: 99999 !important`），不受父卡片 `overflow: hidden` 裁切；`getList(key, input)` 由 `ui.js` 的 `comboListFor()` 提供（`rule-loras` → `ruleLoraOptions`；`source === 'viz'` → 当前可视化实例的 `caps[key]`；其余取 `capabilities()[key]`）；`rawOptions()` 会把当前输入值并入候选并去重；事件全部在 `document` 捕获阶段委托（`pointerdown` / `click` / `focusin` / `focusout` / `input` / `keydown` + `window scroll` 捕获 / `resize`）；`pointerdown` 在选项上 `preventDefault()` 后立即选中，避免移动端 blur 先关列表；`suppressFocusOpen` + `lastTogglePointerAt / lastClearPointerAt / lastPointerSelectAt`（500ms）防止 toggle/clear 后 focusin 重开与 pointerdown/click 双触发；`focusin` / 点击输入框或箭头 → `open(input, { filter: false })` 展示全部候选并把当前值标记 `.is-selected` 滚动居中；只有实际键入（`input` 事件）才 `filtering = true` 过滤；选中 / 清除后派发冒泡 `input` + `change`，沿用现有 `data-bind` 与检查器监听；键盘 `ArrowUp/Down/Enter/Escape/Tab` 支持（Escape 用 `stopImmediatePropagation()` 防止误关弹窗）；浮层按 `getBoundingClientRect` 定位，下方空间不足时向上翻转，`maxHeight = min(300, innerHeight * 0.46)`；`×` 清除按钮仅在输入非空时显示；`destroy()` 移除浮层与全部监听。
    - `src/ui.js`：import `comboControlHtml, createComboboxManager`；构造器 `combobox` / `mobileSidebarOpen` / `wasMobileViewport` / `ruleLoraOptions`；`mount()` 创建并 `attach()` 管理器，`onWindowResize` 调 `syncMobileViewport()` + `combobox.position()`；`destroy()` 调 `combobox.destroy()`；`renderSettings()` 开头 `combobox.close()`；删除 `datalistsHtml()` / `datalistOptions()`；「模型与采样覆盖」5 个字段（`#cps-model / #cps-sampler / #cps-scheduler / #cps-vae / #cps-clip`）与「添加 LoRA」`#cps-lora-search`、触发器编辑器 `#cps-rule-lora` 全部改用 `comboControlHtml()`。
    - `src/workflowVisualizer.js`：检查器资产字段（`lora_name / ckpt_name / unet_name / vae_name / clip_name* / sampler_name / scheduler`）与 rgthree LoRA 槽位改用 `comboControlHtml({ source: 'viz', ... })`，删除 `list` / `datalist` 生成；新增导出 `getVisualizerCapabilities()`（当前可视化实例的 `caps` 快照），`ui.js` 的 `comboListFor()` 对 `source: 'viz'` 优先使用它，保证独立调用 `openWorkflowVisualizer(..., { capabilities })` 时候选列表与检查器渲染一致；`close()` 调 `closeGlobalCombobox()`；`index.js` 的 `removeEntryPoints()` 增加 `#cps-combo-popover` 清理。
  - **二、移动端全屏工作流可视化**：
    - `src/workflowVisualizer.js`：`isMobileViewport()`（`matchMedia('(max-width: 768px)')`）；弹窗结构新增 `.cps-viz-head-meta`（节点/连线计数 `.cps-viz-count` + 占位符状态 `.cps-viz-head-status`，文案 `占位符 N 项` / `占位符 N 项 · 缺 %prompt%` / `未使用占位符`，`.is-warning`）、`.cps-viz-zoom-tools`、`.cps-viz-close[data-viz-action="close"]`、`.cps-viz-mobile-tabs`（`[data-viz-mobile-tab="list|canvas|inspector"]`）、`.cps-viz-nodelist`，`.cps-viz-body` / `.cps-viz` 带 `data-mobile-view`；`mobileTab` 在移动端初始为 `'list'`（桌面 `'canvas'`）；新增 `setMobileTab(tab)`（canvas 时 `requestAnimationFrame(fitToView)`）、`renderNodeList()`（按节点编号排序的 `button.cps-viz-node-card[data-viz-node-id]`：标题 `#id · title`、`class_type`、前 2 个参数、占位符 `.cps-pill` 徽标）、`updateNodeListSelection()`；`selectNode()` 末尾在移动端且当前非 `inspector` 时自动 `setMobileTab('inspector')`；`renderGraph()` 更新顶栏占位符状态并重绘节点列表；指针逻辑改为 `activePointers` Map + `pinchState`：仅从 `.cps-viz-stage`（非节点）开始拖动，双指按距离比 `zoomAt()` 缩放并平移，单指平移；新增 `resizeHandler`（canvas 视图下 `fitToView`）并在 `close()` 解绑。
    - `style.css` `@media (max-width: 768px)`：`.cps-modal-overlay.cps-viz-overlay { padding: 0; align-items: stretch; justify-content: stretch }`；`.cps-viz-overlay .cps-viz { position: fixed; inset: 0; width: 100vw; max-width: none; height: 100vh; height: 100dvh; max-height: 100dvh; flex-direction: column; border-radius: 0; opacity: 1 !important; transform: none !important }`；`.cps-viz-head` / `.cps-viz-mobile-tabs` / `.cps-viz-foot` 固定不收缩（`flex: 0 0 auto` + safe-area padding）；`.cps-viz-body { position: relative; display: block; flex: 1 1 auto; min-height: 0; overflow: hidden }`；三个面板默认 `display: none !important`，按 `data-mobile-view` 仅显示其一并 `position: absolute; inset: 0`；canvas 时 `.cps-viz-stage { display: block !important; min-height: 320px }` 且显示缩放工具；节点卡片 `flex: 0 0 auto; min-height: 56px`、列表独立纵向滚动；分段标签 `.is-active` 使用 accent 配色。
  - **三、「副 API 地址」下方异常空白修复**：
    - 根因：`@media (max-width: 480px)` 中 `.cps-ai-url-row` 改为 `flex-direction: column`，但子项 `.cps-ai-url-row .cps-field-grow { flex: 1 1 320px }`（以及 `.cps-field > .cps-style-options-4 { flex: 1 1 320px }` 在纵向 `.cps-field` 内）把 `flex-basis: 320px` 当作**高度**，把字段撑到 320px 高，预览行下方出现约 200px 空白；与第十次更新 `.cps-searchbox` 是同类坑。
    - `style.css`：`.cps-field > .cps-style-options, .cps-field > .cps-style-options-4 { flex: 0 0 auto }`；`@media (max-width: 480px)` 下 `.cps-ai-url-row { flex-direction: column; align-items: stretch; gap: 12px }`、`.cps-ai-url-row .cps-field-grow { flex: 0 0 auto }`、`.cps-ai-url-row .cps-ai-path-mode-field { flex: 0 0 auto }`；390px 实测预览文字底部到「路径模式」标签顶部 12px（修复前约 200px+）。
  - **四、「角色与衣柜」顶栏移动端紧凑重排**：
    - `style.css` `@media (max-width: 768px)`：`.cps-wardrobe-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 11px 11px 10px }`、`.cps-wardrobe-head .cps-card-head { display: contents }`；标题行 `order: 1; flex: 1 1 100%`（标题 13px 单行 + `#cps-wardrobe-meta` 11px `white-space: nowrap; flex: 0 0 auto`）；第二行子页签 `order: 2`（`min-height: 30px; font-size: 11px; padding: 5px 10px`）与 `从世界书 / 数据库提取` 按钮 `order: 3; margin-left: auto`（同尺寸紧凑按钮）并排；390px 实测顶栏约 80px（有数据时仍 ≤ 130px），统计单行 15px，无重叠。
  - **五、手机端「标签工作台」侧栏默认收起 + 覆盖式抽屉**：
    - `src/ui.js`：新增 `isMobileViewport()` / `syncMobileViewport()`（跨越 768px 断点时重置 `mobileSidebarOpen = false` 并 `applyShellState()`）；`open()`、`switchTab()`、`loadEditorPreset()` 在移动端重置/关闭抽屉；`applyShellState()` 中 `sidebarCollapsed = mobile ? !mobileSidebarOpen : ui.sidebarCollapsed`，shell 切换 `is-mobile-viewport` / `is-sidebar-collapsed` / `is-sidebar-drawer-open`，切换按钮 title 按移动端改为「展开/收起提示词预设抽屉」；`handleAction('toggle-sidebar')` 在移动端翻转 `mobileSidebarOpen`，新增 `close-sidebar-drawer`（遮罩与抽屉右上 `×` 共用）；`shellTemplate()` 新增 `.cps-sidebar-scrim[data-action="close-sidebar-drawer"]` 与 `.cps-side-head-actions` 内的 `.cps-sidebar-close`。
    - `style.css` `@media (max-width: 768px)`：`.cps-body { position: relative }`；`.cps-shell .cps-sidebar { position: absolute; top: 0; bottom: 0; left: 0; z-index: 40; width: min(300px, 84vw); transform: translateX(0); transition: transform 200ms, opacity 160ms }`；收起态 `transform: translateX(-104%); opacity: 0; pointer-events: none`；`.cps-sidebar-scrim` 绝对铺满 `.cps-body`（`z-index: 35; background: rgba(4, 6, 10, 0.58)`），仅 `is-sidebar-drawer-open` 时显示；主内容始终占满 100% 宽度不被挤压；移动端 `.cps-editor-toolbar` / `.cps-tool-group` 紧凑换行、`.cps-tool { white-space: nowrap }`，390px 下工具栏 `scrollWidth === clientWidth` 无横向溢出。
  - **六、版本、测试与文档**：
    - `manifest.json`：`version` `1.0.0 → 1.1.0`（`minimum_client_version` 保持 `1.18.0`）。
    - `.research/cps-browser-test.mjs`：旧断言适配（连接刷新步骤改为校验 `app.combobox.optionsFor()` 候选数与 `document.querySelectorAll('datalist').length === 0`；可视化检查器步骤改为读取 `app.combobox.optionsFor(input)` 代替 `input.list.options`）；新增第 68 步「移动端 390×844 专项：自定义下拉 / 全屏可视化 / 副 API 间距 / 角色顶栏 / 标签工作台抽屉」（用 CDP `Input.dispatchMouseEvent` 真实点按输入框 / 箭头 / 选项 / 节点卡片，详见 13.3）；全部 JS 与测试脚本 `node --check` 通过，`cps-core.test.mjs` → `CORE TESTS PASS`，`cps-browser-test.mjs` → **68/68**（`EXIT=0`）。
    - 同步更新 `README.md` 与本文件。
- 第十二次更新（2026-12-17）改动：
  - **一、角色与衣柜卡片极限瘦身**：
    - `src/ui.js`：`outfitCardHtml()` 重写——卡片 `article` 与封面按钮带完整 `title`（`[名称, 部位标签, 来源徽章, 完整英文提示词].join(' · ')`）；画面内 `.cps-gallery-overlay.cps-outfit-overlay` 只保留单行服装名 `.cps-outfit-overlay-name`（`white-space: nowrap; overflow: hidden; text-overflow: ellipsis`），移除画面内部位徽章、来源角色徽章与两行英文提示词片段；`编辑` / `删除` 移至封面右上角 `.cps-outfit-cover-actions` 内两个圆形小图标按钮（`cps-icon-btn cps-icon-btn-sm cps-outfit-cover-btn`）；多选勾选框 `.cps-outfit-select` 保留在封面内左上角；底部 `.cps-outfit-card-actions` 只保留 `写入`（追加）/ `替换` / `预览` 三个紧凑小按钮；原地展开的 `.cps-outfit-prompt-full[data-prompt-panel]` 保留。`characterListHtml()` 外层角色卡：无图占位卡面只保留 `.cps-gallery-initial` 首字圆标（移除 `.cps-gallery-summary` 简介，避免与信息栏重复）；底部 `.cps-gallery-overlay` 只保留两行——第一行 `.cps-character-title`（角色名单行省略 + 性别 `.cps-badge-gender` + 风格 `.cps-badge-style` 短标签），第二行 `.cps-gallery-stats`（`👕 X · 🖼️ Y`）；「全部角色」视图下卡片左上角显示 `.cps-card-owner` 归属卡片名（`character.boundCardName || '已绑定角色卡'` / `未绑定全局`）；`article` 带 `data-bound-card` 与完整 `title`（含简介）。
    - `style.css`（文件末尾「Turn 13」块）：角色网格 `grid-template-columns: repeat(auto-fill, minmax(132px, 156px)) !important; gap: 11px; justify-content: start`（移动端 `minmax(116px, 1fr)` gap 8）；服装网格 `repeat(auto-fill, minmax(118px, 138px)) !important; gap: 9px`（含 `#cps-outfit-closet-list`、`.cps-gallery-grid-sm`；移动端 `minmax(104px, 1fr)`）；`.cps-gallery-placeholder-char` 缩小（首字圆标 38×38 / 17px）；`.cps-character-card .cps-gallery-overlay` 高度 `26%`、紧凑两行（标题 12px 省略、徽章 9px、统计 10px）、`overflow: hidden`，右上角图标按钮 22×22 圆形；`.cps-outfit-card .cps-gallery-overlay.cps-outfit-overlay` 固定高 `28px` 单行（名称 11px 白字省略）；`.cps-outfit-cover-actions` 绝对定位 `top:5px; right:5px`，`.cps-outfit-cover-btn` 22×22 `border-radius: 50%`；`.cps-outfit-card-actions { flex-wrap: nowrap; gap: 3px; padding: 5px 6px 6px }`，按钮 `flex: 1 1 0; padding: 3px 5px; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis`。
  - **二、角色库绑定酒馆角色卡 & 自动切换（衣柜全局共享不绑定）**：
    - `src/wardrobe.js`：`CHARACTER_SOURCE_TYPES` 新增 `{ id: 'story', label: '剧情生成' }`；新增导出 `normalizeStCardKey(value)`（空 → `''`，已带 `card:`/`group:` 原样，否则补 `card:`）、`buildStCardKey({ avatar, name, groupId })`（`groupId` 优先 `group:${gid}`，否则 `card:${avatar || name}`，都空 → `''`）、`characterBoundCardKey(character)`、`countUnboundCharacters(characters)`；`normalizeCharacter` 返回新增 `boundCardKey`（规范化）与 `boundCardName`（未绑定时清空）；`filterCharacters(characters, { gender, style, query, cardKey })` 的 `cardKey`：空 / `'all'` 不过滤、`'__unbound__'` 只匹配空绑定、否则精确匹配 `boundCardKey`，搜索 haystack 增加 `boundCardName`；`mergeCharacterWithExisting` overwrite 分支 `boundCardKey: patch.boundCardKey || base.boundCardKey`、`boundCardName: patch.boundCardKey ? patch.boundCardName : base.boundCardName`（提取不丢已有绑定）。
    - `src/stIntegration.js`：新增导出 `getActiveStCardInfo()`——群聊 `group:${gid}`（名称取 `ctx.groups` 匹配项，回退「群聊」，`kind: 'group'`）；单人取 `ctx.characters[characterId]` 的 `avatar`/`name`（回退 `ctx.name2`），`keyPart = avatar || charName || fallbackName` → `card:${keyPart}`，`kind: 'card'`；无 ctx 或都空 → `{ cardKey: '', cardName: '', kind: 'none', avatar: '' }`。**不使用易变的 `characterId` 下标**。新增导出 `subscribeStCardChanges(handler)`：在 `ctx.eventSource` 上监听 `event_types.CHAT_CHANGED` 与 `event_types.CHARACTER_SELECTED`，回调 `handler(getActiveStCardInfo(), args)`，返回解绑函数（`off` / `removeListener`）。
    - `src/ui.js`：import `getActiveStCardInfo, subscribeStCardChanges, generateStoryPrompt` 与 `characterBoundCardKey, countUnboundCharacters`；构造器新增 `activeStCard`、`unbindStCardEvents`、`storyPromptState`；`boot()` 初始化 `activeStCard = getActiveStCardInfo()`；`open()` 在 `ensureTopLayer()` 后 `refreshActiveStCard({ silent: true })`（每次打开工作台主动校准）；`mount()` 订阅 `subscribeStCardChanges(() => this.handleStCardChanged())`，`destroy()` 解绑；新增 `refreshActiveStCard({ silent })`、`handleStCardChanged(nextInfo, { silent })`（卡变化且当前详情角色绑定卡 ≠ 新卡时清空 `activeCharacterId` / `mixOutfitIds` 等返回新卡画廊；非 silent 且衣柜页可见则 `renderWardrobe()`）、`characterScopeState()`（`currentKey` / `requested` / `scope`（无卡时 `current` 回落 `all`）/ `currentCount` / `allCount` / `unboundCount`）、`bindAllUnboundCharactersFlow()`（把空绑定角色全部写入当前卡并 toast `已将 N 个未绑定旧角色归入当前卡「…」`）。
    - `src/ui.js` 角色库视图：`characterPageHtml()` 在 `.cps-wardrobe-filters` 最左侧插入 `characterScopeSegmentHtml()`（`#cps-character-card-scope.cps-card-scope-seg`，两枚 `.cps-scope-btn[data-action="character-card-scope"][data-scope="current|all"]`，文案 `当前卡：${cardLabel} · ${currentCount}` / `全部角色 · ${allCount}`，默认 `ui.characterCardScope = 'current'`，有打开聊天时默认选中），toolbar 后插入 `unboundBannerHtml()`（`#cps-unbound-banner.cps-unbound-banner`：「库中有 N 个未绑定旧角色」+ `全部归入当前卡` + `切到全部角色`，仅 current 视图且 `unboundCount > 0` 显示）；空态文案随视图变化。`handleAction` 新增 `character-card-scope`、`character-bind-all-unbound`。
    - `src/ui.js` 绑定管理：新增 `characterBoundCardOptionsHtml(character)`（`__current__` 绑定当前卡 / `""` 设为未绑定全局 / 保持原绑定）与 `resolveBoundCardSelection(value, existing)`；`characterDetailHtml()` 资料区在「来源」后新增 `所属角色卡` 下拉 `#cps-char-detail-bound-card`，`characterProfileSaveFlow()` 写入 `boundCardKey` / `boundCardName`；`openCharacterDialog()` 新建 draft 默认绑定当前活跃卡、新增 `#cps-char-bound-card` 下拉，保存时经 `resolveBoundCardSelection`；`applyExtractionResult()` 新建角色自动写入当前 `activeStCard`（已有角色保持原绑定，`overwrite` 时 merge 保留）。
    - `src/profileManager.js`：`buildDefaultSettings().ui` 与 `uiDefaults()` 新增 `characterCardScope: 'current'`、`storyPromptStyle: 'moss'`、`storyPromptAutoCharacter: true`、`storyPromptAutoOutfit: false`、`storyPromptMatchScope: 'card-first'`。
  - **三、「按当前酒馆剧情生成提示词」剧情生词**：
    - `src/extractPrompts.js`：新增导出 `STORY_PROMPT_MARKER = '[CPS_STORY_PROMPT]'`、`STORY_PROMPT_INPUT_MARKER = '[CPS_STORY_PROMPT_INPUT]'`、`STORY_OUTFIT_CATEGORIES = ['set','top','bottom','dress','outerwear','underwear','footwear','accessory']`、`buildStoryPromptSystemPrompt({ style, allowAllCharacters })`（严格 JSON：`{ sceneSummary, characters: [{ matchedCharacterId, name, gender, summary, appearance, matchedOutfitId, clothingPrompt, newOutfitName, newOutfitCategory }], scenePrompt }`，MOSS 规则复用，`clothingPrompt` 纯服装短语禁人称与 `wearing`）、`buildStoryPromptUserPrompt({ excerpt, characters, outfits, extra, characterName, style })`（`## 角色库索引（优先复用这些 id 与已保存外貌）`、`## 推荐服装索引`、`## 最近聊天剧情`、`额外画面补充`）、`normalizeStoryPromptResult(data)`、`parseStoryPromptResponse(raw)`（`clothingPrompt` 经 `stripOutfitWearingText` 去人称与尾标点，`newOutfitCategory` 非法时用 `classifyOutfitPart` 兜底再 `normalizeOutfitPart(..., 'set')`）。
    - `src/stIntegration.js`：新增导出 `generateStoryPrompt({ chatCount, style, characters, outfits, extra, allowAllCharacters, config, hooks })`：`getRecentChatExcerpt(chatCount)` 为空时抛 `IntegrationError('当前聊天没有可用消息，无法读取剧情。', { code: 'no-chat' })`；统一走 `requestAiCompletion({ systemPrompt, userPrompt, temperature: 0.4, maxTokens: 1800, taskName: '按剧情生成提示词', config, responseLength: 1500, quietName: 'Comfy Prompt Studio Story Prompt', hooks })`；返回 `{ ...parseStoryPromptResponse(raw), raw, messages, excerpt, characterName }`。
    - `src/ui.js`：入口——编辑器工具栏 `translate-tags` 后新增 `[data-action="story-prompt-open"]`「剧情生词」（`.cps-tool.cps-tool-story`），快捷工作台 `.cps-quick-tool-left` 新增主按钮 `[data-action="story-prompt-open"]`「剧情生词」；`handleAction` 新增 `story-prompt-open` → `openStoryPromptDialog()`。弹窗 `#cps-story-dialog`（标题「剧情生词 · 按当前剧情生成提示词」）：顶部 `.cps-ai-route-row`（`aiRouteBadgeHtml()` + 路由说明 + 当前卡名与绑定人数）；配置区 `.cps-story-config`：`#cps-story-count`（默认复用 `recentChatCount`）+ 快捷 `3 / 5 / 10 条`、`#cps-story-style`（`moss / tag / anima / nai`）、`#cps-story-extra`、`#cps-story-auto-char`（默认勾）、`#cps-story-auto-outfit`（默认不勾）、`#cps-story-match-scope`（`card-first` 当前卡优先 / `card-only` 仅当前卡）；`details` 聊天预览 `#cps-story-excerpt`；结果区 `#cps-story-results`；footer `关闭` + `生成剧情提示词`。点击生成：校验 AI 路由 → `setUiState({ aiChatCount, storyPromptStyle, storyPromptAutoCharacter, storyPromptAutoOutfit, storyPromptMatchScope })` → 构建角色索引（`card-only` 仅当前卡；`card-first` 当前卡优先再全部，≤200 条）与服装索引（角色推荐服装优先，至多 80 条）→ `generateStoryPrompt(...)` → `applyStoryPromptResult(...)` → `renderStoryResult(state)`：徽章 `#cps-story-badges`（`.cps-story-badge.is-library` 绿色「✓ 库内直取：名」、`button.cps-story-badge.is-created[data-action="story-open-character"]` 蓝色「+ 新建入库：名」可点击打开编辑、`.is-inline`「+ 新角色（未入库）」）、`.cps-story-scene-summary`、`.cps-story-classify-meta`（「本次出图自动归类角色：…」）、可微调 `#cps-story-final-prompt` textarea、三按钮 `story-write[data-mode="replace|append|generate"]`（`写入编辑区（替换）` / `写入编辑区（追加）` / `写入并直接出图`）；append 时若已含则跳过，否则 `existing, text`；写入后 `pendingClassifyCharacterIds = state.characterIds`（过滤存在）→ `renderQuickClassify()` + `syncQuickEditorText()`；`generate` 模式关闭弹窗并 `generate({ mode: 'quick', characterIds: [...pending] })`，其余 toast `已写入编辑区，并自动归类 N 位出场角色。`。
    - `src/ui.js`：新增 `async applyStoryPromptResult({ data, style, autoChar, autoOutfit, scopeMode, info })`：深拷贝 `workingCharacters/workingOutfits`；`findByName`（`card-only` 仅当前卡，`card-first` 当前卡优先再全库，忽略大小写）；`findLibraryCharacter`（`matchedCharacterId` 精确优先再姓名）；`findLibraryOutfit`（`matchedOutfitId` 或规范化提示词相等）；库内命中 → **强制取 IndexedDB 原始 `appearance` 原文**（忽略 AI 改写）、`badges.push({ type: 'library', name, id })`；未命中且 `autoChar` → `normalizeCharacter({ id: makeWardrobeId('char'), name, gender, style, appearance, summary, sourceType: 'story', sourceName: '剧情生成 · ' + cardName, boundCardKey: currentKey, boundCardName: currentKey ? cardName : '' })` 写入 `characters` 并收集 `id`、`badges.push({ type: 'created' })`；未命中且不自动入库 → `source: 'inline'` 临时对象 + `.is-inline` 徽章；服装命中库内则取库内提示词，未命中且 `autoOutfit` 且 `clothingPrompt` 非空 → `normalizeOutfit({ ..., category: item.newOutfitCategory || classifyOutfitPart(...), style, sourceType: 'story', sourceName, sourceCharacterId, sourceCharacterName })` 写入 `outfits`（不绑卡）；MOSS 拼接 `composed = appearance && cleanClothing ? `${appearance}, wearing ${cleanClothing}` : appearance || cleanClothing`，非 MOSS 用 `joinPromptFragments([appearance, clothingPrompt])`；`scenePrompt` 在 MOSS 下经 `normalizeMossAppearanceText`；`finalPrompt = joinPromptFragments([...composed, scenePrompt])`；涉及角色 `autoApplyBoundLoras` 时追加 `triggerWords`；`saveCharacters(createdCharacters)`、`saveOutfits(createdOutfits)` → `reloadWardrobeData()` → 衣柜页可见时 `renderWardrobe()`；返回 `{ sceneSummary, scenePrompt, finalPrompt, characters, characterIds, badges, createdCount, createdOutfitCount }`。
    - `style.css`：新增 `.cps-card-scope-seg` / `.cps-scope-btn(.is-active)`、`.cps-unbound-banner*`、`.cps-tool.cps-tool-story`、`.cps-story-dialog` / `.cps-story-config*`（`.cps-story-config-row .cps-inline-field { flex-wrap: nowrap; white-space: nowrap }` 防标签折行）/ `.cps-story-count-quick` / `.cps-story-checks` / `.cps-story-scope-field` / `.cps-story-excerpt-wrap` / `.cps-story-results` / `.cps-story-summary` / `.cps-story-badges` / `.cps-story-badge.is-library`（暗：`#173a26` 底 `#9be6ad` 字；亮：`#e3f3e7` 底 `#175c2c` 字）/ `.is-created`（暗：`#15304d` / `#a3ceff`；亮：`#e4effb` / `#154a7a`）/ `.is-inline` / `.cps-story-final-field` / `.cps-story-result-actions`；亮色 `.cps-story-summary .cps-meta` 等次级文字 `#3a4352`；`@media (max-width: 768px)` 角色/服装网格与按钮字号、scope 胶囊 `flex: 1 1 100%`。
  - **测试与文档**：
    - `.research/cps-harness-stub.js`：`ctx.characters[0]` 增 `avatar: 'A.png'`；`eventTypes` 增 `CHAT_CHANGED: 'chat_changed'`、`CHARACTER_SELECTED: 'character_selected'`；新增 `mockStoryPromptResult(prompt)`（解析 `## 角色库索引` 与 `## 最近聊天剧情`：命中库内角色返回 `matchedCharacterId` + 故意错误 `appearance: 'WRONG AI APPEARANCE that must be ignored'` + 服装短语；未收录候选 `林晓`/`苏晚` 返回新角色外貌/简介/服装/`newOutfitCategory: 'set'`；`sceneSummary`/`scenePrompt`），`mockQuietPrompt` 增 `[CPS_STORY_PROMPT]` 分支；`.research/cps-harness-server.mjs` 同步新增 `mockOpenAiStoryResult(prompt)` 与 `/chat/completions` 分支。
    - `.research/cps-core.test.mjs`：追加 `normalizeCharacter` 绑定字段与旧数据空串、`normalizeStCardKey` / `buildStCardKey` / `countUnboundCharacters` / `filterCharacters` `cardKey`（精确 / `__unbound__` / 空 / `all`）、`mergeCharacterWithExisting` overwrite 保留绑定、`story` 来源类型、`buildStoryPromptSystemPrompt` / `buildStoryPromptUserPrompt` 断言、`parseStoryPromptResponse`（去 `She wears` / `wearing … on her body`、非法分类兜底、空数组）、fake `SillyTavern.getContext` 测试 `getActiveStCardInfo`（avatar / 无 avatar 回退 name / 群聊 `group:42` / null ctx）与 `subscribeStCardChanges`（`chat_changed`、`character_selected`、解绑后不再触发）。
    - `.research/cps-browser-test.mjs`：第 23 步（角色预设）与第 44 步（3:4 画廊）断言适配瘦身后的卡片结构（简介改为 `title` 悬停、占位卡面无 `.cps-gallery-summary`、无 `.cps-gallery-sub`；角色卡宽 ≤ 165 / 服装卡宽 ≤ 150、遮罩比 0.2~0.3、服装遮罩高 ≤ 36 且仅单行名称、底部按钮高 ≤ 38、3 按钮不折行、右上角 2 圆形图标按钮）；第 66 步服装卡片 `title` 断言改为含部位标签（手动新建服装无来源角色）；新增第 67 步「卡片瘦身几何 + 角色卡绑定自动切换 + 剧情生词闭环」（详见 12.3）。
    - 同步更新 `README.md` 与 `HANDOFF.md`。
- 第十一次更新（2026-12-16）改动：
  - `src/extractPrompts.js`：新增导出 `MOSS_EXTRACTION_RULES`（6 条：单短语无句号格式、外貌去网文虚词转客观视觉词 30~55 词以 `a slender teenage girl with ...` 开头、服装单品 10~25 词/套装 20~45 词按颜色+材质纹理+版型剪裁+结构细节、服装字段绝对纯净禁 `She wears`/`wearing`/`dressed in`/`a girl in`/`on her body`、禁画风/构图/人数/背景/光影词与下划线/`(tag:1.2)`、同角色同类服装去重合并）；`buildExtractSystemPrompt()` 在 `spec.id === 'moss'` 时注入「MOSS 自然语言人物与衣柜提取规范（必须逐条遵守）」区块，JSON 输出结构与解析契约不变，Tag/Anima/NAI 提示词不注入该区块；`EXTRACT_STYLES` 的 moss `description` / `rules` 同步改为单短语无句号口径。
  - `src/wardrobe.js`：新增导出 `OUTFIT_ONLY_MOSS_TEMPLATE`（`Commercial e-commerce flat-lay product photography of {outfit_prompt}, neatly laid flat on a clean matte light-beige linen backdrop, empty garment only, strictly no person, no human model, no mannequin, no body parts, soft even overhead studio lighting, sharp fabric texture and stitching details, centered top-down view`）、`stripOutfitWearingText`、`normalizeMossSegment` / `normalizeMossOutfitText` / `normalizeMossAppearanceText`、`sanitizeOutfitPromptForPure`、`buildOutfitOnlyMossPrompt`、`endsWithWearing`、`composePureOutfitPrompt`、`composeWardrobeWritePrompt`；`buildOutfitOnlyPrompt(outfit, { style, template, promptOverride })` 的 moss 分支改用新模板（包装前清洗 `{outfit_prompt}`），`promptOverride` 非空时优先提交手改提示词；`composeWardrobePrompt` 旧逗号逻辑保持不动（Tag/Anima/NAI 与旧单测兼容）。
  - `src/ui.js`：import 新函数；`isMossComposition(character, outfits)`、`writeMossWardrobePrompt`、`writeMossPlainPrompt`；`writeCharacterAppearance` / `writeCharacterRecommended` / `writeOutfitFlow` / `writeMixedOutfitsFlow` 在 MOSS 下走 `composeWardrobeWritePrompt` 智能拼接（动态拼 `wearing`，不写回原 `prompt`），其余风格保持旧 `composeWardrobePrompt` / `addTagsToEditor`；新增 `mixPreviewHtml({ character })` / `copyMixPreview(scope)` / `toggleOutfitPromptPreview(id)` / `copyOutfitPromptText(id)`，在角色详情 `#cps-outfit-closet-list` 上方与服装预设页 `#cps-outfit-closet-list` 上方插入可折叠 `#cps-mix-preview`（`wardrobe-preview-toggle` / `wardrobe-preview-copy`）；服装卡片 `outfitCardHtml` 描述加 `title`、操作栏加 `预览` 按钮、展开时插入 `.cps-outfit-prompt-full[data-prompt-panel]`（`outfit-prompt-copy` / `outfit-prompt-preview`），`onRootClick` 拦截点击 `.cps-outfit-card .cps-outfit-prompt` 切换原地预览（不打开编辑弹窗）；`openOutfitDialog` 在 `.cps-outfit-preview-actions` 下方插入 `#cps-outfit-pure-prompt-panel`（textarea `#cps-outfit-pure-prompt`、`pure-prompt-toggle`、`pure-prompt-reset`），`refreshPurePrompt({ force })` 随 `#cps-outfit-prompt` 输入与 `#cps-outfit-style` 变更联动，`purePromptDirty` 保护手改内容，`generate` 读取 textarea 作为 `promptOverride` 传给 `generatePureOutfitPreview`；`extractConfigHtml` 将旧折叠区改为配置区下方的显眼 `#cps-extract-prompt-entry`（标题 + `#cps-extract-prompt-meta` 当前风格/拆分状态 + `toggle-advanced` + `#cps-x-prompt` + `reset-prompt`），`handleExtractCheck` 的 `style` / `split-parts` 分支清空 `systemPromptOverride` 并重绘以实时刷新内置提示词。
  - `style.css`：新增 `.cps-prompt-preview*`、`.cps-outfit-prompt-full*`、`.cps-outfit-pure-prompt*`、`.cps-extract-prompt-entry*` 样式与亮色覆盖（代码块/文本框 `background: var(--cps-bg-raised); color: var(--cps-ink)`，亮色 `#f3efe7` / `#1d222b`，次级说明文字亮色改 `#3a4352` 保证 ≥ 4.5），`<=768px` 预览头/入口换行调整。
  - `.research/cps-core.test.mjs`：`buildOutfitOnlyPrompt` 旧模板断言更新为新平铺模板；追加 `MOSS_EXTRACTION_RULES` 与 MOSS 提示词关键词断言（Tag/Anima/NAI 不含 MOSS 规则）、`normalizeMossSegment/Outfit/Appearance`、`stripOutfitWearingText`、`endsWithWearing`、`composePureOutfitPrompt`、`composeWardrobeWritePrompt`（外貌+单件/两件/三件、纯服装替换/追加、空编辑区、末尾已 `wearing`、去重、已有外貌、无关既有文本、Tag 逗号回退、原 `outfit.prompt` 不被修改）、`buildOutfitOnlyMossPrompt` 模板占位符与 `promptOverride`。
  - `.research/cps-browser-test.mjs`：11j 纯服装断言改为新模板 + `sanitizeOutfitPromptForPure` 比对；11j 角色详情搜索框断言改为校验搜索行后紧跟折叠态 `#cps-mix-preview`（高度 ≤ 46、行到预览面板间距 ≤ 14、到网格总间距 ≤ 72），并把 `guToken` 比对改为大小写不敏感（MOSS 外貌写入会把 `A ` 归一化为 `a `）；新增第 66 步「MOSS 提取规则 + 智能拼接写入 + 纯服装模板 + 三处提示词预览 + 双主题对比度」（旧版大写/句号/`She wears` 服装、纯服装与最终写入预览、一键复制（stub `navigator.clipboard` 校验复制文本）、单件/多件/追加/末尾 `wearing`/去重/推荐装/仅外貌 MOSS 写入且原 `prompt` 不变、卡片 `title` + `预览` 展开/复制/收起/点击描述不弹编辑框、编辑服装弹窗纯服装提示词联动/折叠/手改/恢复/提交 override 且不覆盖描述、提取弹窗显眼入口/展开/MOSS 规则/拆分开关刷新/切风格刷新/恢复默认、亮暗对比度与截图 `48`~`52`）。
  - 同步更新 `README.md`。
- 第九次更新（2026-12-16）改动：
  - **一、出图设置分区重构**：
    - `src/ui.js`：`renderSettings()` 在 `cps-settings-head` 后先渲染 `globalServicesSectionHtml(tr)`（`data-section="global-services"`，可折叠，标题「全局服务（全档案共用）」，`#cps-global-summary` 实时摘要，说明条「以下连接配置所有配置档案共用；切换配置档案不会改变这里的 ComfyUI 地址与全局 AI 服务。」），内部嵌套原 `connectionSectionHtml()`（`data-section="connection"`，`#cps-api-url` / `connection-refresh` / 并发 / 超时 / 已缓存能力）与 `aiSettingsSectionHtml(tr)`（`data-section="ai"`，含 `#cps-api-profile-bar`），再渲染 `.cps-profile-group-note`（「以下模块均随当前配置档案独立保存与切换」）与 `profileSectionHtml(...)` 及其余分区；折叠状态存入 `ui.globalServiceCollapsed`；`updateConnectionStatusUI()` / `updateAiRouteBadges()` 末尾调用 `updateGlobalServiceSummary()` 刷新摘要（格式 `ComfyUI 已连 · N 模型 | 副 API 就绪` / `副 API 未配置` / `酒馆 LLM 就绪`，异常时 `ComfyUI 连接异常`）；
    - 「当前配置档案」操作行新增显式按钮 `[data-action="profile-save"]`「保存当前档案」、`#cps-profile-dirty`（`.cps-profile-dirty.is-dirty` 红点 +「有未保存修改」）与 `#cps-profile-updated`（`上次保存：…`）；`markProfileDirty()` 在 `applyDataBinding` 的 `profile.*` / `fixed.*`、`handleSelectAction` 的 `workflow-select` / `fixed-select` / `size-preset-apply`、`updateLora` 等档案专属写入后调用；`saveCurrentProfileFlow()` 调 `profileManager.saveActiveProfileNow()` 立即写 `updatedAt` + `saveSettingsSoon()` + `notifySettingsChange('profile-save')`，清除 dirty、更新 `#cps-profile-updated` 并 Toast「已保存配置档案「…」。」；自动防抖落盘仍保留；`newProfileFlow` / `duplicateProfileFlow` / `switchProfile` 切换时 `clearProfileDirty()`；
    - `src/profileManager.js`：`normalizeProfile` 保留 `updatedAt`；新增导出 `saveActiveProfileNow()`（立即落盘并触发设置同步回调，返回当前档案）；
  - **二、两个高频交互 Bug**：
    - 提取向导（`src/ui.js`）：新增 `captureExtractScroll()` / `restoreExtractScroll()`（记录并恢复 `#cps-x-shujuku-tables`、`#cps-x-wi-list`、`modal.body` 的 `scrollTop`），`renderExtractModal` 同源重绘前后恢复、`renderExtractTableList` / `renderExtractWorldList` 各自保存恢复；`persistExtractPrefs(state)` 在每次勾选/取消表、展开/收起表、勾选人物行、切换世界书条目、`wi-select-all` / `wi-select-none` / `shujuku-reselect` / 性别过滤 / 风格 / 拆散件 / 排除超长字段时调用 `saveExtractPrefs()`；`applyShujukuPrefs(state)` 在打开弹窗/载入数据库时按表名恢复 `selectedTables`、按 `表名::行号` 恢复 `uncheckedRows`、恢复 `expandedTableIds`（首个选中表），无匹配时才走 `selectTablesSmart` 启发式预选；`extractLoadWorld` 同世界书且 `hasSelection` 时恢复 `selectedUids`；`shujuku-reselect` 才主动重算智能预选并清空 `uncheckedRows`；
    - `src/profileManager.js`：新增导出 `normalizeExtractPrefs(input)`（默认 `{ source: 'worldbook', shujuku: { selectedTables: [], uncheckedRows: [], hasSelection: false }, worldbook: { selectedWorld: '', selectedUids: [], hasSelection: false }, genderFilter: 'all', style: 'moss', splitSetParts: false, excludeLongText: true }`，去重并过滤非法枚举）、`getExtractPrefs()`、`saveExtractPrefs(patch)`（深合并 `shujuku` / `worldbook` 后 `saveSettingsSoon()`）；`buildDefaultSettings()` 增 `extractPrefs`，`initSettings` / `replaceSettings` 规范化并补齐旧设置；
    - 衣柜混搭搜索框（`style.css`）：`.cps-wardrobe-search-row { align-items: center }`、`.cps-searchbox { position: relative; display: block; min-height: 0 }`、`.cps-searchbox > i { position: absolute !important; left: 10px; top: 50%; transform: translateY(-50%); width: auto; height: auto; margin: 0; line-height: 1; z-index: 1 }`、`.cps-searchbox > .cps-input { padding-left: 29px; width: 100% }`，放大镜图标内嵌左侧不再独占空白行；
  - **三、角色与衣柜 3:4 画廊 + 5 项增强**：
    - `src/wardrobe.js`：新增导出 `normalizeOutfitStyle`、`normalizeBoundLora`（`{ name, strengthModel, strengthClip, triggerWords }`，强度 clamp 0–10，`triggerWords` 支持数组/字符串，兼容 `trigger` / `strength_model` / `strength_clip`）、`normalizeBoundLoras`（按小写名去重）、`buildOutfitOnlyPrompt(outfit, { style })`（`moss` 与 `tag/anima/nai` 两套精确正负面提示词）、`THUMBNAIL_SPEC = { maxWidth: 320, quality: 0.78 }`；`normalizeCharacter` 保留 `boundLoras` / `autoApplyBoundLoras` / `coverHistoryId` / `coverBlob` / `coverThumbBlob`；`normalizeOutfit` 保留 `style` / `previewHistoryId` / `previewBlob` / `previewThumbBlob`；
    - `src/uiKit.js`：新增导出 `createImageThumbnail(blob, { maxWidth = 320, quality = 0.78, mime = 'image/webp' })`（原生 Canvas 缩放，失败回退 JPEG/原图）与 `blobToDataUrl`；
    - `src/db.js`：`DB_VERSION = 4`；`history` 新增 `characterIds` / `outfitIds`（`multiEntry` 索引，新建与幂等补建）；`addHistory` 规范化 `characterIds` / `outfitIds`（数组、去重、字符串），配额回退依次去掉 `thumbBlob` 与 `blob`；`serializeBlobFields` / `restoreBlobFields` 覆盖角色 `coverBlob/coverThumbBlob`、服装 `previewBlob/previewThumbBlob`、历史 `images[].blob/thumbBlob`；`buildDatabaseBackup` / `restoreDatabaseBackup` 纳入 `characterIds` / `outfitIds` 与全部缩略图字段，恢复时经 `normalizeCharacter` / `normalizeOutfit`；顶部 import `wardrobe.js`；
    - `src/ui.js` 构造器新增 `historyRecords = []`、`wardrobeRenderUrls = []`、`pendingClassifyCharacterIds = []`、`profileDirty = false`、`historyFilter = 'all'`；`reloadWardrobeData()` 同时加载 `getHistory()`；
    - `src/ui.js` `generate(options = {})`：支持 `options.mode = 'outfit-only'`（纯服装）：`assembled = { positive: buildOutfitOnlyPrompt(...).positive, negative: joinPromptFragments([fixedSnapshot.negative, built.negative]) }`，**跳过**编辑器提示词、角色外貌、角色绑定 LoRA、触发器与固定前置/后置提示词，仅保留当前档案的模型/采样/调度器/VAE/CLIP/宽高/步数/CFG/种子；标准模式新增「待归类角色绑定 LoRA 自动启用」（`autoApplyBoundLoras` 角色 → `enabledLoris` 覆盖强度并启用 + 触发器启用 + `planLoraApplication`）；每张图生成 `thumbBlob = await createImageThumbnail(blob)`；`record` 新增 `mode: 'outfit-only' | 'standard'`、`outfitId`、`characterIds`（纯服装恒为 `[]`）、`outfitIds`（纯服装为 `[outfitId]`，标准为 `[]`）、`images[].thumbBlob`；`job.promise.then(...).catch(...)` 改走 `onGenerationSuccess(result, options)` / `onGenerationError(error, options)`；`onGenerationSuccess` 纯服装模式不改主预览区、不关预览折叠、清 `pendingClassifyCharacterIds`，仅刷新历史缓存、`reloadWardrobeData()` + `renderWardrobe()`（衣柜页）或 `renderQuickWorkbench()`，最后调用 `options.onSuccess(result)`；`onGenerationError` 先调用 `options.onError(error)`；
    - 3:4 画廊：`style.css` 新增 `.cps-gallery-grid`（`grid-template-columns: repeat(auto-fill, minmax(max(176px, calc((100% - 48px) / 5)), 1fr))`，桌面 3–5 列；`<=768px` 固定 2 列）、`.cps-gallery-card`、`.cps-gallery-cover-wrap` / `.cps-gallery-cover { aspect-ratio: 3 / 4 }`、`.cps-gallery-img { position: absolute; inset: 0; object-fit: cover; object-position: top center }`、`.cps-gallery-placeholder(-char/-outfit)` / `.cps-gallery-initial` / `.cps-gallery-summary`、`.cps-gallery-overlay`（深色渐变底 `background-color: rgba(8,11,16,0.72)` + `linear-gradient`，白字）、`.cps-gallery-stats`、`.cps-gallery-sub`、`.cps-outfit-select`、`.cps-outfit-card-actions`；角色卡片底部叠角色名、性别徽章、风格标签、统计 `👕 N · 🖼️ M`，封面三级兜底（手动封面 `coverBlob/coverThumbBlob` → `coverHistoryId` / 最新归类生图 → 渐变占位首字与简介）；服装卡片叠服装名、部位徽章、来源角色徽章（套装必显）、`.cps-outfit-prompt`，无图时部位图标占位；外层卡片一律 `characterCoverInfo()` / `outfitPreviewInfo()` 返回的缩略图，`characterCoverZoom()` / 灯箱 / 下载 / 发送聊天用 `originalBlob`；
    - 角色详情页：`#cps-character-detail`（顶部 `[data-action="character-back"]`「← 返回全部角色」、3 个 `.cps-detail-subnav-btn` 子页签 `profile` / `mix` / `gallery`，持久化 `ui.activeCharacterTab`）：① 资料与外观（3:4 大图、`character-cover-zoom` / `character-cover-upload` / `character-cover-latest`、`character-profile-save` 保存名称/性别/简介/外貌/风格、`character-style-convert`、`characterBoundLorasHtml()` 可增删的 `boundLoras` 行 + `#cps-char-auto-lora` 开关「写入该角色时自动启用绑定 LoRA」）；② 角色与衣柜（置顶推荐服装 `character-write-recommended`、修好的搜索框 `#cps-outfit-search`、部位筛选、多选混搭 `outfit-mix-toggle` / `outfit-mix-write` / `outfit-mix-clear`、`character-write-appearance` 追加/替换）；③ 角色图库（`#cps-role-gallery` 网格，`character-gallery-open` 打开 `openImageLightbox()`，支持设为封面 / 设为服装预览图 / 查看提示词种子参数 / 复现参数 / 发送聊天 / 下载原图 / 从此角色移出归类）；
    - 服装详情弹窗：`openOutfitDialog(id)`（`#cps-outfit-detail`，标题「编辑服装」/「新建服装」）：名称/部位/来源角色/风格/描述；预览图三合一：`outfit-gallery-picker`（`pick-toggle` 展开，`picker-source` 切换「当前角色图库 / 全部历史图库」，`pick-history` 点选即设为预览图）、`[data-outfit-action="upload"]` 本地上传、`[data-outfit-action="generate"]`「生成纯服装预览图（无人物）」→ `generatePureOutfitPreview()`（调用 `generate({ mode: 'outfit-only', outfit, outfitId, prompt, characterIds: [], onSuccess, onError })`，完成后 `#cps-outfit-generate-result` 展示结果、写 `previewBlob/previewThumbBlob` 与 `previewHistoryId`、历史 `outfitIds: [outfit.id]` / `characterIds: []`），并提供 `[data-regenerate="1"]`「不满意，换种子重生成」（`regenerate: true` 将 seed 置 `-1`）；
    - 总历史与归类：`openHistory()` 重写，顶部 `.cps-history-toolbar` + `#cps-history-filter-bar`（`.cps-history-filter-chip[data-history-filter]`：`all` 全部 / 各角色 `char:<id>` / `outfit` 服装静物 / `unclassified` 未归类，状态存 `ui.historyCharacterFilter`）；卡片缩略图用 `thumbBlob || blob`，显示 `.cps-history-tags` 归类胶囊；`openHistoryDetail(record, { contextCharacterId, onChanged })` 重写为 async，新增 `data-history-action="classify"`「归类到角色」（多选弹窗写 `characterIds`）、`set-character-cover`（写 `character.coverHistoryId`、清 `coverBlob/coverThumbBlob`，并把角色并入 `record.characterIds`）、`set-outfit-preview`（写 `outfit.previewHistoryId`、清 `previewBlob/previewThumbBlob`）、`remove-from-character`（仅移出该角色归类并清其 `coverHistoryId`，不删原图），保留复现参数 / 发送聊天 / 下载 / 删除；
    - 保留「标签库服饰」独立只读页签（`outfit-source-tab` 与提取衣柜隔离，不写入 `outfits`）；
  - **四、「角色与衣柜」底部内嵌「快捷出图工作台」**（`#cps-quick-workbench`，`quickWorkbenchHtml()` / `renderQuickWorkbench()` / `syncQuickEditorText()`）：
    - 可折叠（`ui.wardrobeQuickCollapsed`，`[data-action="quick-toggle"]`），与主工作台共享同一份 `editorText` / `editorTags` 草稿（`#cps-quick-editor-text` 输入回写 `editorText` 并同步胶囊/对照栏/主编辑区，主编辑区变化时 `syncQuickEditorText()` 回填）；实时显示组合后的完整提示词；
    - 操作条：`quick-clear` 清空、`quick-open-main` 切到主工作台细调、`#cps-quick-classify` 待归类角色徽章栏（`.cps-classify-chip` 带 `×` `quick-remove-character` 与 `+` `quick-add-character` 弹窗 `openQuickClassifyDialog()`；绑定 LoRA 时显示 `.cps-quick-lora-note`「已联动角色绑定 LoRA」）；
    - 运行行：`[data-action="quick-generate"]`「一键生成」（`generate({ characterIds: pendingClassifyCharacterIds })`）、`[data-action="quick-abort"]`「中止生成」、`#cps-quick-params` 精简参数摘要（档案名 · 宽×高 · 步数 · CFG + 队列进度条 `.cps-progress-track/.cps-progress-fill`，点击 `quick-open-settings` 跳设置页）；`updateQuickWorkbenchStatus()` 由 `updateProgressUI()` 调用实时刷新；
    - 微型预览 `#cps-quick-preview`：`quick-preview-zoom` 放大灯箱、`quick-send-chat` 发送到当前聊天、`quick-set-character-cover` 设为当前角色封面（`quickSetCharacterCover()`）、`quick-regenerate` 重新生成、`quick-download` 下载；生图完成后图片已自动进入角色图库与总图库；
    - 写入角色外貌（`character-write-appearance[data-mode="replace"|"append"]`）时 `addPendingClassifyCharacter()` 累积待归类角色（多人合照 `归类到：顾采薇 × 何曦恩 × + 添加`），`onGenerationSuccess` 完成后清空；
  - `style.css`：追加 Turn 10 整块样式（全局服务区 / 档案保存行 / 3:4 画廊与占位卡 / 角色详情 / 服装详情 / 快捷工作台 / 历史筛选与归类胶囊 / 搜索框修复 / 亮色覆盖 / 防压扁守卫 / `<=768px` 2 列与单列详情）；亮色下 `.cps-gallery-overlay` 内徽章强制白字 + 半透明白底（修复亮色对比度 2.49），活动子页签与历史筛选胶囊使用 `#8f4f21` 底 + `#fff8ee` 字；
  - `.research/cps-core.test.mjs`：追加 `buildOutfitOnlyPrompt`（moss 与 tag/anima/nai 精确正负面、默认风格）、`THUMBNAIL_SPEC`、`normalizeBoundLora(s)` 去重与字段规范化、`normalizeCharacter` / `normalizeOutfit` 新字段保留、`normalizeExtractPrefs(null)` 默认值、`saveExtractPrefs` 深合并读写、`saveActiveProfileNow()` 更新时间戳、`档案 B` 隔离（模型/采样/调度器/VAE/CLIP/宽高/步数/CFG/种子/两个 LoRA 兼容开关）与 `replaceSettings` 迁移 `extractPrefs` 并保留 `profiles[].gen/updatedAt`；
  - `.research/cps-browser-test.mjs`：在生命周期前新增 3 步（当时共 **65 步**，第十一次更新后为 66 步）：① 11h 出图设置分区（`global-services` 为首个分区、含嵌套 `connection` 与 `ai`、标题/说明/摘要、折叠后摘要仍可见；用 `profileManager` 建 `专项档案A/B`、`专项固定词A/B`、`专项工作流A/B` 后经 UI 切档、绑定工作流/固定词、改模型/采样/调度器/VAE/CLIP/宽高/步数/CFG/种子、添加 LoRA 并改强度、切换两个兼容开关，断言 dirty 显示 → 点「保存当前档案」Toast + dirty 清除 + `updatedAt` + `上次保存：`，B 档独立配置后再切回 A/B 逐项断言 DOM 与 `extensionSettings` 全量隔离且 `connection.apiUrl` 不变）；② 11i 提取向导（mock 19 张 shujuku 表，滚到底部勾选最后一张表、展开最后一张表、取消首行，断言 `scrollTop` 不跳 0；切性别/风格/拆散件后关闭重开，断言勾选数量、最后表选中、首行仍未勾选、风格/性别/拆散件与页脚提示一致；点「智能预选」后断言 `uncheckedRows` 清空；断言衣柜混搭 `.cps-searchbox` 图标 `position: absolute`、在框内、行高/输入框高度正常且无多余空白行）；③ 11j 3:4 画廊与详情（角色/服装网格列数 3–5、3:4 比例、徽章/统计/占位/封面；进入角色详情三分区、添加绑定 LoRA 并保存、参数摘要跳设置、服装详情三合一预览；纯服装生成断言 mock ComfyUI 收到的正面含 `Commercial studio product photography of clothing only` / `strictly no person...`、负面含 `person, human, woman`，不含角色外貌 token 与角色绑定 LoRA，自动写入 `previewBlob/previewThumbBlob` 与 `previewHistoryId`，历史 `characterIds: []` / `outfitIds: [id]` / `mode: 'outfit-only'`；换种子重生成断言两次 seed 不同；双人写入后快捷工作台徽章两人且显示 LoRA 联动提示，`quick-generate` 后同一条历史 `characterIds` 含两人、两人角色图库均出现、总历史仅 1 条、微型预览与 4 个快捷按钮存在；总历史筛选胶囊 `全部 / 顾采薇 / 第二角色 / 服装静物 / 未归类` 各自数量与卡片标签正确，历史详情含归类/设封面/设服装预览图按钮；亮色画廊 overlay 对比度 ≥ 4.5 截图 `44-wardrobe-gallery-light.png`，暗色 `43-wardrobe-gallery-dark.png`，390px 移动端 2 列截图 `45-wardrobe-gallery-mobile-390.png`）；
  - 同步更新 `README.md` 与 `HANDOFF.md`。
- 上一轮（第八次更新，仍有效）改动：
  - `src/defaultData.js`：新增导出 `DEFAULT_API_PROFILE`（`id: 'api_default'`、`name: '默认 API 配置'`、`provider`、`apiUrl`、`pathMode`、`detectedPathMode`、`apiKey`、`model`、`cachedModels`、`maxTokens`、`temperature`、`timeoutSec`、`recentChatCount`、`systemPrompt`、`fallbackToStLlm` 共 15 字段）；
  - `src/profileManager.js`：`buildDefaultSettings()` 新增 `apiProfiles: { api_default: … }` 与 `activeApiProfileId: 'api_default'`；新增并导出 `normalizeApiProfile(input, fallbackName)`（别名映射 `cachedModels↔models`、`detectedPathMode↔apiPathStyle`、`recentChatCount↔aiChatCount`、`fallbackToStLlm↔fallbackToLLM`，clamp `maxTokens 64–8192`、`temperature 0–2`、`timeoutSec 5–600`、`pathMode ∈ auto|none|v1`）、`buildApiProfileFromLive()`、`applyApiProfileToSettings()`、`syncProfileFromLive()`、`ensureApiProfiles(settings, current, { seedFromTranslation })`（旧设置无 `apiProfiles` 时把当前 `translation` + `ui.aiChatCount` 迁移为首套「默认 API 配置」，不丢旧 Key / URL / 模型缓存 / 路径记忆）、`syncActiveApiProfile()`、`getApiProfiles()`、`getActiveApiProfile()`、`setActiveApiProfile(id)`、`saveActiveApiProfile()`、`createApiProfile(name, { sourceId, activate })`、`renameApiProfile(id, name)`（同名报错）、`deleteApiProfile(id)`（至少保留 1 个；删除激活项自动切换并应用首个）、`exportApiProfileBundle({ profileId, all })`（单配置 `type: 'st-comfy-prompt-studio-api-profile'` / 全部 `type: 'st-comfy-prompt-studio-api-profiles'` 含 `activeApiProfileId` 与 `profiles` 数组）、`importApiProfileBundle(input, { activate })`（兼容 `profiles` 数组 / `profile` 对象 / 裸对象；生成新 id、名称自动去重追加序号、校验后合并、返回 `{ profiles, active }`；缺 profile 抛错）；`saveTranslationSettings(patch)` 与 `setUiState({ aiChatCount })` 自动同步激活 profile；`initSettings()`（无 ctx 与有 ctx 两分支）与 `replaceSettings()` 均调用 `ensureApiProfiles()`（旧全量备份无 `apiProfiles` 同样迁移保留旧 Key）；
  - `src/ui.js`：
    - 顶层 Portal 与移动端：`mount()` 仍 `document.body.appendChild(root)`；`open(tab)` 在 `await this.boot()` 后调用 `ensureTopLayer()`，并在 `root.hidden = false` 的 `requestAnimationFrame` 中若 `root.parentNode !== document.body || document.body.lastElementChild !== root` 则重新 `document.body.appendChild(this.root)`；新增 `ensureTopLayer()`（重挂载 root 到 `document.body` 末尾 + `closeHostExtensionMenu()`）与 `closeHostExtensionMenu()`（jQuery `stop(true,true)` + `fadeOut(120)`，再强制 `display:none`、移除 `open`/`show` class、`aria-hidden=true`、`#extensionsMenuButton` `aria-expanded=false`）；`ensureAutocompletePopup()` 改为 `document.body.appendChild(el)`（不再挂在 `#cps-root` 内）；`destroy()` 中同时 `this.ac.el?.remove()`；
    - 设置页重排：`renderSettings()` 在 `cps-settings-head` 后先插入 `${this.aiSettingsSectionHtml(tr)}`，原 `settingsSection('ai', …)` 整块删除；新增 `aiSettingsSectionHtml(tr)`（内容与原 AI 卡片字段/ID 完全一致，仅 body 首块插入 `${this.apiProfileBarHtml()}`）；新增 `apiProfileBarHtml()`（`#cps-api-profile-bar`：`#cps-api-profile-select[data-select-action="api-profile-select"]` + 按钮 `api-profile-save` 保存配置 / `api-profile-save-as` 另存为 / `api-profile-rename` 重命名 / `api-profile-delete` 删除 / `api-profile-export` 导出配置文件 (.json) / `api-profile-export-all` 导出全部配置 (.json) / `api-profile-import` 导入配置文件 (.json) + `.cps-api-profile-note` 明文 Key 提醒）；
    - 交互：`handleSelectAction` 新增 `api-profile-select`（`setActiveApiProfile` → 清空 `aiModelMenuOpen` / `aiModelQuery` → 重渲染 → toast `已切换到 API 配置「…」。`）；`handleAction` 新增 7 个 `api-profile-*` 分支；`applyDataBinding` 在 `translation.*` 或 `ui.aiChatCount` 变更后调用 `syncActiveApiProfile()`；`actionErrorTitle` 新增保存/另存/重命名/删除/导出/导入 API 配置失败标题；
    - 新增流程：`saveApiProfileFlow()`（`saveActiveApiProfile()` → 重渲染 → toast `已保存 API 配置「…」。`）、`saveApiProfileAsFlow()`（`promptDialog` 默认 `${current.name} 副本`、confirmText `另存并切换` → `saveActiveApiProfile()` → `createApiProfile(name, { sourceId, activate: true })` → 重渲染 → toast `已另存为「…」并切换生效。`）、`renameApiProfileFlow()`、`deleteApiProfileFlow()`（至少一个检查 + `confirmDialog` 标题 `删除 API 配置`）、`exportApiProfileFile(all)`（先保存当前；`downloadJson('ComfyPromptStudio_api-profile_<name>_<date>.json' | 'ComfyPromptStudio_api-profiles_all_<date>.json', data)`；toast `已导出 API 配置` / `已导出全部 N 个 API 配置`）、`importApiProfileFile()`（`pickFile({ accept: '.json,application/json' })` → `JSON.parse` → `importApiProfileBundle(data, { activate: true })` → 重渲染 → toast `已导入 API 配置「…」并切换生效。`）；
  - `index.js`：`removeEntryPoints()` 在移除 `.cps-toast-stack` 后新增移除 `document.querySelector('.cps-ac-popup')`（浮层已 Portal 到 body，`onClean` 不能漏）；
  - `style.css`：
    - 变量/盒模型/配色作用域块加入 `.cps-ac-popup`，新增亮色覆盖 `body.cps-light-theme .cps-ac-popup …`（含 `.cps-ac-row.is-active` / `.cps-ac-close`），`color-scheme` 增加 `.cps-ac-popup`（dark）与 `.cps-light-theme .cps-ac-popup`（light）；
    - `z-index` 层级：`#cps-root.cps-overlay` 与 `.cps-overlay` `position: fixed; inset: 0; z-index: 99990 !important; isolation: isolate;`；`.cps-dialog-overlay`、`.cps-modal-overlay` `z-index: 99995 !important;`；`.cps-toast-stack`、`.cps-ac-popup`、`.cps-combo-menu` `z-index: 99999 !important;`；
    - `@media (max-width: 768px)`：`#cps-root.cps-overlay` / `.cps-overlay` 与 `.cps-overlay .cps-shell` 改为 `position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh;`（`vh` 兜底）、`padding-top: env(safe-area-inset-top, 0px)` / `padding-bottom: env(safe-area-inset-bottom, 0px)`、`overscroll-behavior: contain`、`min-height: 0`；`.cps-dialog-overlay .cps-dialog` / `.cps-modal-overlay .cps-viz` 高度 `100dvh` + safe-area；`.cps-api-profile-bar .cps-btn-row` 移动端自适应换行；
    - 列表防压扁守卫（末尾追加，高优先级选择器 + `!important`）：`.cps-combo-menu > .cps-combo-item`（`flex: 0 0 auto !important; flex-shrink: 0 !important; display: block; width: 100%; min-height: 34px !important; height: auto !important; padding: 8px 9px; line-height: 1.4; box-sizing: border-box;`，含 `html body .cps-overlay` / `html body .cps-dialog-overlay` 前缀）、`.cps-combo-empty`、`.cps-ac-list > .cps-ac-row`（`min-height: 30px !important`）、`.cps-extract-table-list > .cps-extract-table`（`min-height: 42px !important; flex: 0 0 auto !important`）、`.cps-extract-table-head`（`min-height: 42px !important`）、`.cps-extract-table > .cps-extract-rows` / `.cps-extract-rows > .cps-extract-row-item` / `.cps-extract-list > .cps-extract-check-row`（`flex: 0 0 auto !important`；行 `min-height: 28px` / 勾选行 `38px`）、`.cps-preset-list > .cps-preset-item`（40）/ `.cps-packs-list > .cps-pack-row`（44）/ `.cps-outfit-list > .cps-outfit-card`（44）/ `.cps-outfit-mini-list > .cps-outfit-mini`（40）/ `.cps-char-rec-list > .cps-char-rec-item`（26）/ `.cps-trigger-rule-list > .cps-trigger-rule`（38）/ `.cps-lora-list > .cps-lora-row` / `.cps-character-list > .cps-character-card` / `.cps-glossary-list > .cps-glossary-chip` / `… > .cps-inline-empty` 等 `flex: 0 0 auto; flex-shrink: 0; box-sizing: border-box` + `min-height`；`.cps-tag-grid, .cps-picker-grid, .cps-random-rule-list, .cps-result-images { align-content: start; grid-auto-rows: max-content; }`；`.cps-dialog-body > *, .cps-viz-inspector > *, .cps-wardrobe-scroll > * { flex-shrink: 0; }`；滚动容器 `overscroll-behavior: contain`；
  - `.research/cps-core.test.mjs`：追加 API 配置档案单测（默认 `api_default` 与 15 字段、`normalizeApiProfile` 别名与 clamp、旧设置迁移保留 `sk-old-key` 等、保存同步、`createApiProfile('备用接口', { activate: true })`、切换、重命名与同名报错、单/全量导出、单/全量导入（新 id、名称去重 `默认 API 配置 2` / `默认 API 配置 3`、字段恢复、active 映射、写入 live translation）、空对象抛 `/缺少 profile/`、删除 active 回退、`replaceSettings` 保留 profiles 与旧备份迁移）；
  - `.research/cps-browser-test.mjs`：在生命周期前新增 3 步（共 **62 步**）：① 移动端 Portal 顶层（390×844、动态插入 `#sheld` z-index 30000 / `#top-bar` 30001 / `#host-decoy` 30002 / `#extensionsMenu` 并故意把 `#cps-root` append 进 `#sheld` → 断言打开后 root 父为 body 且为末尾子节点、z 99990 / fixed / isolate、shell fixed 贴合视口、`overscroll-behavior: contain`、`elementFromPoint(195,100)` 命中工作台、`#extensionsMenu` 收起、toast 与 `#cps-ac-popup` 父为 body 且 z 99999；子弹窗 `.cps-dialog-overlay` 父为 body、z 99995、fixed、`elementFromPoint(195,300)` 命中弹窗；截图 `39-mobile-occlusion-fixed.png`、`39b-mobile-dialog-fixed.png`）；② AI 置顶 + API 配置档案（首个 `.cps-settings-section` 为 `ai`、第二为 `profile`、`#cps-api-profile-bar` 为 AI body 首块、7 按钮齐全；配置 A 保存断言含自动探测 `detectedPathMode: 'v1'` 与 `cachedModels`/`recentChatCount`/`fallbackToStLlm`；另存为 `Gemini 备用`、修改保存、切回 `api_default` UI 全字段恢复；导出单配置写出 `shots/api-profile-export.json` 并断言字段；导出全部断言 2 项与 active；`pickFile` 导入单配置断言总数 3、名称 `默认 API 配置 2`、字段与 UI 恢复；重命名、删除回退；亮色对比度 ≥ 4.5；截图 `40-api-profiles-light.png`）；③ 列表防压扁（临时把 mock 模型改为 36 个 `model-01…model-36` 拉取 → 断言 36 项、每项 `minHeight >= 32`、`scrollHeight > clientHeight`、`overflowY: auto`、`elementFromPoint` 命中、菜单 z 99999，亮色截图 `41-model-combo-36-light.png`；monkeypatch `AutoCardUpdaterAPI.exportTableAsJson` 返回 19 张 `sheet_表格NN` 表 → 提取向导 shujuku 来源断言 19 张卡片、卡片/表头 `minHeight >= 36`、可滚动、可命中，展开最后一张表断言行高 `>= 24`、卡片高 `>= 60` 且仍可滚动，亮色截图 `42-shujuku-tables-19-light.png`；恢复 mock 模型与 `exportTableAsJson`）；
  - 同步更新 `README.md` 与 `HANDOFF.md`。
- 上一轮（第七次更新，仍有效）改动：
  - `src/defaultData.js`：`DEFAULT_TRANSLATION` 追加 `pathMode: 'auto'`、`apiPathStyle: ''`、`fallbackToLLM: false`、`maxTokens: 2048`、`temperature: 0.3`、`timeoutSec: 60`、`models: []`、`modelsFetchedAt: 0`；
  - `src/profileManager.js`：新增并导出 `normalizeTranslationSettings(input)`（保留 `...raw` 未知键与旧 `provider/apiUrl/apiKey/model/systemPrompt`；`provider` 仅 `'api' | 'llm'`；`pathMode ∈ ['auto','none','v1']`；`apiPathStyle ∈ ['none','v1'] | ''`；`fallbackToLLM === true`；`maxTokens` clamp 64–8192 默认 2048；`temperature` 0–2 默认 0.3；`timeoutSec` 5–600 默认 60；`models` 去重字符串数组；`modelsFetchedAt` 数值）；`saveTranslationSettings(patch)`、`initSettings()`、`replaceSettings()` 均经它规范化，旧设置不丢 Key；
  - `src/stIntegration.js`（重写 AI 部分）：
    - URL 规范化：`AI_PATH_MODES`、`resolveApiEndpoints({ apiUrl, pathMode, preferredStyle })`（末尾 `/chat/completions` 保留并推导同级 `/models`；末尾 `/models` 保留并推导 `/chat/completions`；路径已含版本段 `/v1`、`/v1beta` 等直接追加；`none` 直接拼接；`v1` 强制补 `/v1`；`auto` 生成候选顺序 `preferredStyle === 'none' ? ['none','v1'] : ['v1','none']`，404 时回退另一候选）、`formatApiEndpointsPreview(resolved)`（`模型接口：… ｜ 对话接口：…`）；
    - 模型列表：`normalizeModelListPayload(payload)`（数组 / `{data}` / `{models}` / `{result}` / `{list}`，元素可为字符串或 `{id|name|model|value|slug|display_name}`，按小写去重 + `localeCompare(b,'en',{numeric:true,sensitivity:'base'})` 排序）、`fetchModelList({ apiUrl, apiKey, pathMode, preferredStyle, timeoutMs, fetchImpl })`（依次尝试候选 `modelsUrl`，`path-not-found` 且有下一候选时回退；成功返回 `{ok, models, style, modelsUrl, chatUrl, attempts, autoResolved}`）；
    - 错误分类：`classifySecondaryApiHttpError(status, text, url)`（401/403 → `auth`「副 API 鉴权失败（HTTP 401）：Key 无效或无权限。」；404 或文本命中路径不存在 → `path-not-found`「404 路径不匹配：…（建议切换路径模式）」）、`classifySecondaryApiNetworkError(error, url, action)`（`AbortError` → `timeout`；否则 `network`「连接副 API 失败（跨域 CORS / 网络不通）：…」）；
    - 统一调度：导出 `requestAiCompletion({ systemPrompt, userPrompt, temperature, maxTokens, timeoutMs, taskName, config, responseLength, quietName, allowFallback, hooks })`——`provider === 'api'` 只走副 API（校验 URL 与模型名、body `{ model, messages, temperature, max_tokens }`、候选回退、成功且自动探测规则变化时 `hooks.onPathResolved(style)`）；失败时仅当 `allowFallback && cfg.fallbackToLLM === true` 才 `hooks.onFallback(...)` 并回退 `generateWithSTLLM()`，否则抛错，**绝不静默绕回酒馆主 LLM**；`provider === 'llm'` 走 `generateWithSTLLM`（`generateQuietPrompt`）；
    - 全部调用点改走统一入口：`generateWithTranslationApi` / `generateWithConfiguredLLM` 委托 `requestAiCompletion`；`translateTextToTags` / `translateTagList` / `aiComposeTags` / `testAiConnection` 全部改走它；删除旧 `buildChatCompletionsUrl` / `translateThroughProvider`；`describeAiRoute(config)` 返回 `{ provider, model, short, text }`（`当前 AI：副 API · gemini-2.5-flash` / `当前 AI：酒馆当前 LLM`）；
    - `testAiConnection({ config, hooks })` → `{ ok, provider, model, elapsedMs, text, label: '连接成功 · ${model} · ${秒}s' }`，`allowFallback: false`；
  - `src/ui.js`：
    - 设置面板 AI 卡片重写为「全局 AI / 副 API 设置」（副标题说明所有 AI 功能统一优先使用此处配置）：`AI 服务模式`（`副 API（OpenAI 兼容接口）` / `酒馆当前 LLM`）、`AI 读取最近聊天条数`、`副 API 地址（Base URL）` + `#cps-api-url-preview` 实时预览 + `路径模式` 3 档 + `#cps-ai-path-hint`、可搜索模型下拉（`#cps-ai-model-combo` / `#cps-translation-model` / `#cps-ai-model-toggle` / `#cps-ai-model-menu`）+「拉取模型」按钮 + 缓存 meta、`API Key`（眼睛）、紧凑一行高级参数（`#cps-translation-max-tokens` 2048 / `#cps-translation-temperature` 0.3 / `#cps-translation-timeout` 60）、`#cps-translation-fallback` 回退开关（默认关）、隐私说明、`翻译系统提示词`、`测试连接` / `测试翻译` + `#cps-ai-test-result`、`#cps-ai-route-badge` 路由徽章；
    - 新增方法：`aiHooks()`（`onFallback` toast warning；`onPathResolved(style)` 持久化 `apiPathStyle` 并刷新预览）、`aiRouteBadgeHtml()` / `updateAiRouteBadges()`、`aiModelsMetaText()`、`updateAiUrlPreview()`、`aiModelOptions()` / `updateAiModelMenu()` / `pickAiModel()`、`updateAiModelsButton()`、`updateAiTestButtons()`、`fetchAiModelsFlow()`（`try...finally` 复位加载态）、`testAiConnectionFlow()`（`try...finally` 复位按钮，成功/失败写 `#cps-ai-test-result`）、`testTranslation()` 重入保护；
    - 交互：模型输入框 `onRootInput` 实时过滤菜单、`onRootKeyDown` 支持 `Escape`/`ArrowDown`/`Enter`、点击外部关闭菜单；`afterDataBinding` 处理 `translation.provider` / `apiUrl` / `pathMode`（清 `apiPathStyle`）/ `model` / `apiKey`；`handleAction` 新增 `ai-test-connection`、`ai-models-fetch`、`ai-model-toggle`、`ai-model-pick`；`actionErrorTitle` 新增对应标题；
    - 所有 AI 弹窗顶部显示 `.cps-ai-route-row` 路由徽章：AI 辅助组词、提取向导（`#cps-x-route-row`，`renderExtractModal` / `renderExtractPreview` 末尾刷新）、角色详情风格转换；`openAiDialog` 仅在 `route.provider === 'llm' && !features.hasQuietPrompt` 时阻止运行；
    - `translateEditorTags` / `translateQuick` / `translateFixedField` / `testTranslation` / `openStyleConvertDialog` / `runExtractPreview` / `openAiDialog` 全部传入 `config: getTranslationSettings()` 与 `hooks: this.aiHooks()`；提取请求 `maxTokens` 至少 2048；
  - `style.css`：新增 `.cps-ai-route-row` / `.cps-ai-route-badge`、`.cps-ai-api-fields[hidden]`、`.cps-ai-url-row` / `.cps-field-grow` / `.cps-ai-path-mode-field`、`.cps-api-preview`、`.cps-ai-combo*` / `.cps-combo-menu` / `.cps-combo-item` / `.cps-combo-empty`、`.cps-ai-model-row`、`.cps-ai-advanced-row`（3 列 grid）、`.cps-ai-fallback-row`、`.cps-ai-actions-row`、`.cps-ai-test-result`、`.cps-extract-route-row`、响应式 760/480、`prefers-reduced-motion`；亮色覆盖 `.cps-overlay.cps-theme-light .cps-ai-route-badge` / `html body.cps-light-theme .cps-dialog-overlay .cps-ai-route-badge`（`#1f5a54` 字 / `#2f756d` 边）、`.cps-combo-item.is-active`（`#f0e2d2` / `#7a4219`）、`.cps-ai-test-result.is-ok/.is-error`、`.cps-api-preview`、`.cps-ai-api-fields .cps-help`（`#4a5364`，修复亮色路径提示 4.46 对比度不足）；
  - `.research/cps-harness-server.mjs`：新增 mock OpenAI 兼容端点（`/v1/models`、`/models`、`/v1/chat/completions`、`/chat/completions`）与控制路由 `/__harness/openai/config`（`mode: 'v1' | 'none' | 'any'`、`failAuth`、`delayMs`、`modelsShape: 'data' | 'models' | 'array'`）、`/__harness/openai/reset`、`/__harness/openai/log`；记录每次请求（method/path/auth/model/temperature/max_tokens/messages）；按 `mode` 对错误路径返回 404 JSON；`failAuth` 返回 401；chat 按系统/用户提示词返回握手 `OK`、翻译、组词（只返回库内标签 + 一个库外标签用于过滤断言）、`[CPS_EXTRACT]` JSON、`[CPS_STYLE_CONVERT]` JSON 等 mock 回复；新增无 CORS 响应头的 `corsLessServer`（18189）用于验证跨域错误分类；
  - `.research/cps-core.test.mjs`：追加「Global AI / secondary API」段（URL 规范化多输入/多模式/非法输入、`formatApiEndpointsPreview`、`normalizeModelListPayload` 多形态、`describeAiRoute`、`normalizeTranslationSettings` / `mergeDefaults` 旧设置迁移、fake fetch 验证副 API 模式不调 quiet、LLM 模式只调 quiet、401 关闭回退抛 `Key 无效`、开启回退调 ST 并触发 `onFallback`、auto 404 回退并 `onPathResolved('none')`、`fetchModelList` 404 回退 / 去重排序 / `autoResolved`、401 与 CORS 分类、`testAiConnection` label）；
  - `.research/cps-browser-test.mjs`：新增 2 个步骤（全局 AI 设置面板 / 路径预览 / 拉取模型自动探测回退并记住 / 可搜索下拉 / 双主题对比度与截图 `35`、`36`；统一 AI 调度：副 API 接管翻译、AI 组词、提取、风格转换并断言 `generateQuietPrompt` 未调用，路由徽章双主题截图 `37`、`38`，测试连接 loading / 成功 / 401 / CORS 报错且按钮恢复，拉取模型 401 与 404 报错，回退开关关闭与开启，切回酒馆 LLM 后全部恢复 `generateQuietPrompt` 且 mock 副 API 无请求），总计 **59 步**；
  - 同步更新 `README.md` 与 `HANDOFF.md`。
- 上一轮（第六次更新，仍有效）改动：
  - 新增 `src/editorGlossary.js`（纯函数）：`buildTagLookup(index)`、`resolveGlossaryTag(tag, index, lookup)`（剥离权重括号、空格/下划线兼容、识别权重 0 禁用、LoRA、未收录原文，返回 `weightLabel: '×1.2' | '禁用' | 'LoRA' | ''`）、`buildGlossaryItems(tags, index, lookup)`、`summarizeGlossary(items)`；
  - 新增 `src/wardrobe.js`（纯函数）：`OUTFIT_PARTS` 8 部位、`CHARACTER_GENDERS/STYLES/SOURCE_TYPES`、`classifyOutfitPart`、`normalizeCharacter/normalizeOutfit`、`composeWardrobePrompt`、`recommendedOutfitsFor`、`filterCharacters/filterOutfits`、`buildOutfitSourceBadge`、`combineOutfitsToSet`、`mergeCharacterWithExisting(existing, incoming, 'append'|'overwrite', outfitIds)`、`collectLibraryOutfitBuckets(tags, categories)`（只读映射，不复制进 `outfits`）；
  - 新增 `src/extractPrompts.js`（纯函数）：`EXTRACTION_MARKER` / `STYLE_CONVERT_MARKER` 用于桩与测试识别；`buildExtractSystemPrompt({ style, splitSetParts })` 4 种风格规则（MOSS 不用下划线和权重括号 / Danbooru Tag / Anima 禁 `score_*` / NAI 不用 SD 权重括号）+ 严格 JSON + 宁缺毋滥 + 人衣严格分离 + 套装 `category:"set"` 与 `sourceCharacterName` + 可选拆散件；`buildExtractUserPrompt({ rows })`；`normalizeExtractionResult` / `extractJsonObject` / `parseExtractionResponse`（容错代码块、前后说明、尾逗号）；`buildStyleConversionSystemPrompt/UserPrompt` / `parseStyleConversionResponse`；
  - 新增 `src/loreDatabaseAdapter.js`（纯函数）：`collectWorldInfoNames(ctx)`（角色绑定 / 聊天绑定 / 全局启用，按来源标注）、`normalizeWorldInfoEntries`、`loadWorldInfoEntries(name, { ctx, fetchImpl })`（优先宿主 `loadWorldInfo`，回退 `POST /api/worldinfo/get` + `getRequestHeaders()`，HTTP 非 2xx 抛错）、`buildWorldInfoExtractionRows`；shujuku 三层只读：`getShujukuApi(win)`（`AutoCardUpdaterAPI` / `AutoCardUpdaterV2API`）、`readShujukuViaApi`、`readShujukuFromChat(ctx, { maxMessages: 12 })`（`TavernDB_ACU_*`）、`loadShujukuTables({ ctx, win })`、`parseShujukuPayload` / `importShujukuJsonText`（`sheet_*` 的 `content: [[表头],[行...]]` 与 `rows`/`headers` 变体）；`selectTablesSmart`（正向表名/列命中且非空，跳过 `empty` / `non-character` / `no-character-signal`，不勾 `日记/纪要/备忘录/地图/技能/检定/杂表`）、`tableMetaLabel`（`2行·10列`）、`rowPreviewInfo`（前 40 字预览）、`filterColumnsForExtraction` / `isLongStoryHeader`（`过往经历`、`最近亲密互动`、`恋爱日记` 等）、`buildExtractionRows`（性别过滤、长剧情列排除、行子集 `${tableId}::${rowIndex}`、单行字数预算截断 `budget = Math.max(120, maxCharsPerRow)`）；
  - `src/db.js`：`DB_VERSION = 3`，`STORE_NAMES` 增 `characters` / `outfits`，`onupgradeneeded` 幂等创建（characters keyPath `id` + `name` 索引；outfits keyPath `id` + `category` / `sourceCharacterId` 索引），新增 `getCharacters/saveCharacter/saveCharacters/deleteCharacter/getOutfits/saveOutfit/saveOutfits/deleteOutfit`；`buildDatabaseBackup()` 增 `characters` / `outfits`；`restoreDatabaseBackup()` 校验并清空写回并返回计数（旧备份缺字段按空数组）；`wipeDatabase()` 遍历 `Object.values(STORE_NAMES)`；
  - `src/stIntegration.js`：`generateWithTranslationApi` 支持 `options.systemPrompt` / `options.maxTokens`；新增 `generateWithConfiguredLLM({ systemPrompt, userPrompt, responseLength, config, quietName })`（`provider === 'api'` 走 OpenAI 兼容接口，否则走酒馆 `generateQuietPrompt`）；
  - `src/profileManager.js`：`ui` 默认值追加 `glossaryCollapsed / wardrobeTab / outfitSourceTab / activeCharacterId / characterGenderFilter / characterStyleFilter / activeOutfitPart`；
  - `src/ui.js`：主标签页第三个「角色与衣柜」（`applyShellState/switchTab/renderAll` 三分支 + `renderWardrobe()`）；编辑区下方 `#cps-editor-glossary` 对照栏（`renderGlossary()` 由 `updateEditorMeta()` 与 `rebuildTagIndex()` 触发，`applyShellState()` 处理折叠）；衣柜（角色/服装子页签、角色卡片与详情、推荐服装、混搭、`writeWardrobePrompt`、`openCharacterDialog`（服装词校验 + 同名拦截）、`openStyleConvertDialog`（结果服装词拦截）、`openOutfitDialog`、`deleteOutfitFlow`（同步清理角色推荐关联）、`combineOutfitsToSet` 另存套装、标签库服饰只读页签与穿搭槽）；提取向导（`openExtractWizard`、`extractLoadWorld`、`extractLoadShujuku`、`extractPickFile`、`runExtractPreview`、`applyExtractionResult`、`handleExtractClick/Check/Select/FieldInput`，多表可同时展开 `expandedTableIds: Set`）；
  - `style.css`：对照栏 `.cps-glossary-*`、衣柜 `.cps-wardrobe-* / .cps-character-* / .cps-detail-* / .cps-outfit-* / .cps-mix-* / .cps-library-outfit-*`、向导 `.cps-extract-* / .cps-style-option*`、响应式 1000/760/480、`prefers-reduced-motion`、亮色覆盖（活动胶囊 `#8f4f21` + `#fff8ee`、`html body.cps-light-theme .cps-dialog-overlay` 内的活动页签/主按钮同样使用深色强调以保证 ≥ 4.5 对比度）；
  - `.research/cps-harness-stub.js`：新增世界书 `雨夜学园`（4 条，其中 1 条禁用）、`buildShujukuPayload()`（3 张表：`sheet_主角信息表` 7 列含 `过往经历`、`sheet_恋爱对象表` 9 列含 `最近亲密互动/恋爱日记`、`sheet_纪要表`）、`window.AutoCardUpdaterAPI.exportTableAsJson()`、`ctx.loadWorldInfo`、`mockExtractResult` / `[CPS_STYLE_CONVERT]` 分支；
  - `.research/cps-core.test.mjs` 追加 4 个新模块单测；`.research/cps-browser-test.mjs` 新增 8 个步骤（对照栏 / 角色预设 / 服装衣柜 / 世界书提取 / shujuku 提取 / shujuku 回退 / 角色详情 / 备份恢复 + 亮色对比度，截图 `27`~`34`），总计 **57 步**；
  - 同步更新 `README.md` 与 `HANDOFF.md`（含与 `AlbusKen/shujuku` 只读接口对接说明）。
- 更早轮次（2026-12-15 第五次更新，仍有效）：随机 Tag 规则全面升级（语义识别/模板/NSFW/兜底/替换与追加）+ 提示词输入自动匹配；浏览器测试 49 步。
- 更早轮次（第一至四次更新，仍有效）：亮色主题表单控件高优先级覆盖；新增 `src/tagImport.js`（TXT/CSV/JSON/WeiLin JSON/`.sql`）与 `src/packManager.js` + `packs/` 词库包可选下载；`db.js` 升级 v2（`packId` 索引与按包删除）；标签库增量渲染；≤480px 头部压缩；`.research/` 增加 SQL/JSON/词库包/亮色对比度/备份端到端测试。

---

## 1. 已完成的功能模块及关键文件路径

### 1.1 入口、清单与宿主生命周期

| 内容 | 关键文件 | 状态 |
| --- | --- | --- |
| 扩展清单、版本、最低客户端版本、hooks 声明 | `manifest.json` | 已写，已通过 manifest 校验器（0 错误 / 0 警告） |
| `#extensionsMenu` 入口「ComfyUI 全能提示词工作台」 | `index.js` | 已写，未在真实酒馆验证 |
| `#extensions_settings` 状态卡片（当前档案、连接状态、打开按钮） | `index.js` | 已写，未在真实酒馆验证 |
| `onActivate` / `onDisable` / `onClean` | `index.js` | 已写；`onDisable` 销毁 UI 保留数据；`onClean` 已改为先 `destroyStudio()` 再清 IndexedDB 并 `closeDatabase()`（浏览器桩验证通过），真实宿主行为待验收 |
| 全局调试入口 `window.ComfyPromptStudio` | `index.js` | 已写（`open` / `close` / `app` / `boot` / `version`） |
| 暗黑/亮色、响应式、胶囊、标签库、弹窗、可视化样式 | `style.css` | 已写；亮色表单控件高优先级覆盖、词库包/导入进度/增量网格/已中止样式、≤480px 头部布局、忙碌指示器（仅 `.is-loading` 播放 `cps-busy-spin`）、可视化检查器快捷按钮/资产标签/空缓存提示/槽位样式；本轮新增随机规则对话框双列网格/模板栏/模式行/汇总/防雷词（`.cps-rr-*`、`.cps-mode-pill`）、自动匹配弹窗双栏/高亮/圆角关闭按钮（`.cps-ac-*`）及亮色高亮覆盖、≤640px 单列回退；已做桌面 1600×1000、亮/暗主题、390×844 移动端截图检查（见 `.research/shots/`）；第七次更新新增全局 AI 设置面板（URL 预览 / 路径模式 / 可搜索模型下拉 / 高级参数 / 回退开关 / 测试结果）、弹窗路由徽章样式与亮色对比度覆盖；第八次更新新增顶层 z-index（99990 / 99995 / 99999 `!important` + `isolation: isolate`）、`@media (max-width:768px)` 全屏 `100vw × 100dvh` + safe-area + `overscroll-behavior: contain`、API 配置条样式、纵向 Flex 滚动列表防压扁守卫与 `body.cps-light-theme .cps-ac-popup` 亮色覆盖；第十三次更新新增 `.cps-combo-control` / `.cps-combo-toggle` / `.cps-combo-clear` 与 body 挂载 `.cps-search-combo-menu`（`z-index: 99999 !important`，亮色 `body.cps-light-theme` 覆盖，移动端选项 `min-height: 40px`）、移动端全屏可视化三段式与节点卡片/分段标签/缩放工具、侧栏覆盖式抽屉与遮罩（`.cps-sidebar-scrim` / `.cps-sidebar-close`）、角色顶栏 `display: contents` 两行紧凑重排、`.cps-ai-url-row` / `.cps-style-options-4` 纵向 Flex 高度修复与移动端工具栏换行；第十四次更新新增桌面暖奶油咖色布局块（衣柜单行顶栏、工具栏分组与分隔线、全宽快捷翻译条、标签库 30px 控件、服装卡 27px 操作栏、提取弹窗模式分段/列胶囊/附加正文/防重徽章与对比）与 `@media (max-width:768px)` 深度适配块（工具栏单行横滑、对照栏 88px、衣柜 52px 单行顶栏、快捷工作台折叠吸底、提取弹窗真全屏三段式与 2×2 风格卡、其它弹窗 `calc(100vw - 24px)` / `90dvh`） |
| 安装/导入/占位符/CORS/存储/词库包说明 | `README.md` | 已更新：删除「固定提示词与触发器」里的空白表格；补充 `.sql`、WeiLin JSON、词库包与镜像说明；可视化检查器下拉与占位符快捷按钮说明；补充随机规则升级与输入自动匹配；第六次更新补充中文匹配对照栏、角色预设与衣柜（含混搭/标签库只读映射）、世界书 / 龙血玄黄·数据库提取向导（含与 `AlbusKen/shujuku` 只读接口对接说明）、IndexedDB v3 与备份范围；第七次更新把「AI 组词与翻译」改写为「全局 AI / 副 API 设置」（统一调度、路径模式、拉取模型、测试连接、回退开关、路由徽章、配置字段与迁移），「开发验证」更新为 59 步真实结果；第八次更新补充手机端防遮挡说明、全局 AI 设置置顶与 API 配置档案保存/独立 `.json` 导出导入、列表防压扁说明，「开发验证」更新为 62 步；第九次更新补充出图设置分区与档案显式保存、提取选择持久化与搜索框修复、3:4 画廊 / 角色与服装详情 / 纯服装生成 / 快捷出图工作台 / 历史筛选、IndexedDB v4 与 `extractPrefs`，「开发验证」更新为 65 步；第十一次更新补充 MOSS 提取规范（单短语无句号/去虚词/服装字段纯净/去重合并）、MOSS 智能拼接写入（归一化、`, wearing ` 衔接、不写回原 `prompt`）、纯服装平铺模板与手改 override、衣柜混搭预览面板 / 卡片完整提示词预览 / 编辑服装弹窗纯服装提示词预览 / 提取弹窗内置提示词入口，「开发验证」更新为 66 步；第十三次更新补充版本 `1.1.0`、通用可搜索下拉组件与移动端全屏可视化/覆盖式抽屉说明，；第十四次更新补充版本 `1.2.0`、列胶囊与持久化、附加最近正文、三种提取模式、人物/服装双层防重与预览策略、角色/衣柜批量删除与确认弹窗、衣柜单行顶栏与单一空态、桌面工具栏分组/全宽翻译条/标签尺寸内联、手机端快捷工作台折叠吸底与提取弹窗全屏 2×2，「开发验证」更新为 73 步 |

### 1.2 存储与配置管理

| 能力 | 关键文件 | 说明 |
| --- | --- | --- |
| IndexedDB 封装 | `src/db.js` | 库名 `st-comfy-prompt-studio`，版本 **4**；stores：`categories`、`tags`、`promptPresets`、`history`、`meta`、`characters`、`outfits`；`tags.categoryId` / `tags.packId` / `categories.packId` / `history.createdAt` / `history.characterIds`（multiEntry）/ `history.outfitIds`（multiEntry）/ `characters.name` / `outfits.category` / `outfits.sourceCharacterId` 索引 |
| 标签分类/标签导入导出与批量操作 | `src/db.js` | 支持保存、批量保存、删除分类时级联删标签、全量备份恢复；新增 `bulkPutChunked(store, values, {chunkSize,onProgress})`（分批事务 + 让出事件循环）、`deleteTagsByPack(packId)`、`getPackTagCounts()`、`deleteCategoriesByIds(ids)` |
| 编辑区提示词预设 | `src/db.js` | `promptPresets` store |
| 生图历史与图片 Blob 缓存 | `src/db.js` | 历史保留上限 200 条；记录含 `characterIds` / `outfitIds` 归类数组、`mode` / `outfitId`（纯服装）、`images[].thumbBlob` 缩略图（宽约 320px、质量 0.78）；IndexedDB 配额不足时降级为保存参数、先丢弃 `thumbBlob` 再丢弃原图 `blob` |
| 全量 JSON 备份 | `src/db.js` + `src/ui.js` | 设置与 IndexedDB 数据合并导出；图片可转 Base64；导入时可选择是否包含历史 |
| 扩展设置命名空间 | `src/profileManager.js` | `extensionSettings['st-comfy-prompt-studio']`，调用 `saveSettingsDebounced()` |
| 配置档案 CRUD | `src/profileManager.js` | 新建、复制、重命名、删除、切换、单个档案导入/导出 |
| 工作流预设 CRUD | `src/profileManager.js` | 仅保留用户导入的 API Format JSON 预设；不再自动创建示例工作流 |
| 固定提示词预设 CRUD | `src/profileManager.js` | 前置/后置/负面固定词与触发器随预设保存 |
| 尺寸预设、随机规则、全局 AI / 副 API 设置 | `src/profileManager.js` | 尺寸预设增删；随机规则与 AI 配置持久化；`randomRules` 统一经 `normalizeRandomRules()` 规范化（v2 模板结构 + 旧配置迁移为 `legacy_custom`），`initSettings` / `saveRandomRules` / `replaceSettings` 均兼容旧数据；`ui.autoMatch` 默认 `true`；`translation`（全局 AI / 副 API 设置）统一经 `normalizeTranslationSettings()` 规范化，保留旧 `provider/apiUrl/apiKey/model/systemPrompt` 与未知键不丢 Key，新增 `pathMode/apiPathStyle/fallbackToLLM/maxTokens/temperature/timeoutSec/models/modelsFetchedAt`；`getTranslationSettings()` / `saveTranslationSettings(patch)` 读写；随全量备份导出/恢复；第八次更新新增 `apiProfiles`（对象，key 为 profile id，值含 `id/name/provider/apiUrl/pathMode/detectedPathMode/apiKey/model/cachedModels/maxTokens/temperature/timeoutSec/recentChatCount/systemPrompt/fallbackToStLlm`）与 `activeApiProfileId`，经 `normalizeApiProfile()` 规范化、`ensureApiProfiles()` 从旧 `translation` 迁移首套「默认 API 配置」，随全量备份导出/恢复（`replaceSettings()` 保留 profiles，旧备份自动迁移） |
| 模型能力缓存 | `src/profileManager.js` | `/object_info` 解析结果缓存到 `capabilities` |
| 固定提示词、LoRA 栈、UI 偏好设置 | `src/profileManager.js` | 生成参数、LoRA、兼容开关、主题、标签尺寸等；第九次更新新增 `extractPrefs`（提取向导持久化）、`profiles[id].updatedAt`、`ui.globalServiceCollapsed / globalServiceTab / wardrobeQuickCollapsed / historyCharacterFilter / activeCharacterTab` |
| 词库包下载源设置 | `src/profileManager.js` | `settings.packs = { mirror: 'raw' \| 'jsdelivr' \| 'custom', customPrefix: '' }`；`getPackSettings()` / `savePackSettings(patch)`（同时 `saveSettingsSoon()`） |

### 1.2b 标签导入解析与词库包（本轮新增）

| 能力 | 关键文件 | 说明 |
| --- | --- | --- |
| 导入格式识别与解析 | `src/tagImport.js` | `detectImportFormat` / `parseImportText` 输出统一行结构 `{ en, zh, categoryName, subgroup, image }`；支持 TXT（`中文,english_tag`）、CSV（表头 `zh,en,categoryId,image` 等）、JSON 数组、WeiLin JSON（`{name,tags}` 包装、`tag_*` 文件、嵌套分类树、`{en:zh}` 字典、DB dump 键 `tag_groups/tag_subgroups/tag_tags/danbooru_tag`）、SQL；导出 `hasCjk`、`tokenizeSql`、`parseSqlStatements`、`interpretTables`、`parseSqlDump`、`parseTagJson`、`parseCsvLine` |
| `.sql` 解析细节 | `src/tagImport.js` | 单行/多行 `INSERT`、反引号/双引号/无引号标识符、`''` 与 `\'` 转义、`--` 与 `/* */` 注释；`tag_groups` / `tag_subgroups` / `tag_tags` 同时兼容数字 `group_id`/`subgroup_id` 关联与仅 `p_uuid`/`g_uuid` 关联；`danbooru_tag` 解析为无分类行（导入时落入对话框默认分类或词库包 `category`）；其他 `*_tags` 通用表与位置插入兜底 |
| 中英文列判定 | `src/tagImport.js` + `src/ui.js` | 含 CJK 的一列作为 `zh`，另一列作为 `en`；两边都含 CJK 或英文侧为空的行判为无效并计入 `skippedInvalid`，不会把中文写成英文标签 |
| 去重统计与分批写入 | `src/ui.js` `importTagsFromText()` | 以 `normalizeTagKey(en)`（小写、`_`→空格、去括号标点）与现有库及本次内容去重；`onProgress(written,total)` 驱动进度条；返回 `{format, imported, duplicates, skippedInvalid, skipped, categoriesCreated, createdCategoryNames}`；全部重复时抛出带统计的错误 |
| 词库包清单与 URL | `src/packManager.js` + `packs/index.json` | 本地包 `packs/tags_2025_03_31.sql`（id `local-tags-2025-03-31`）、`packs/weilin_NSFW词库_2025_04_01_001.sql`（id `local-weilin-nsfw-2025-04-01`）；远程 25 个 Danbooru 分卷（id `remote:danbooru/2025_04_01/danbooru_2025_04_01_001.sql … _025.sql`，`category: 'Danbooru'`）；`PACKS_BASE_URL = new URL('../packs/', import.meta.url).href` |
| 镜像与云端列表 | `src/packManager.js` | `buildRemotePackUrl`：raw → `https://raw.githubusercontent.com/<repo>/<branch>/<encoded>`；jsdelivr → `https://cdn.jsdelivr.net/gh/<repo>@<branch>/<encoded>`；custom → `<prefix>/<encoded>`；`fetchRemotePackList` 调 `https://api.github.com/repos/weilin9999/WeiLin-Comfyui-Tools-Prompt/git/trees/master?recursive=1`，403/429 转为限流 `PackError`；`mergePackLists` 本地同名（按 basename）优先；`fetchPackText` 返回 `{text, from:'local'|'remote', url}`；`describePackError` 按当前镜像给出换源建议（raw 404 → 建议 jsDelivr；custom 失败 → 提示检查镜像前缀） |

### 1.3 提示词解析与随机规则

关键文件：`src/promptParser.js`

已实现：

- 顶层逗号/换行拆分，尊重括号、方括号和 `<lora:...>`；
- `(tag:1.2)`、嵌套括号权重解析与序列化；
- 权重 0 表示“禁用”：仍保留在编辑区原文中，但不进入最终提示词；
- 胶囊单击启用/禁用、权重增减、删除、拖拽排序所需的数据操作；
- 中文/英文标签搜索、双语导入行解析；
- Token 数估算（明确是估算，不等于具体 CLIP tokenizer）；
- 随机规则引擎：按分类抽取数量、每分类“必选至少 1 个”、全局必选标签、排除词、避免重复编辑区已有标签；
- 本轮扩展：`randomPickTags(libraryTags, rules, options)` 支持 `rules.allowNsfw` 与 `options.nsfwCategoryIds`（关闭时跳过 NSFW 分类），`options.avoidTags` 供追加模式跳过已有标签（替换模式不传）。

### 1.3b 随机规则模板与自动语义识别（本轮新增）

关键文件：`src/randomRules.js`（纯函数，无 DOM / 无存储依赖）

- `classifyCategory(category, tagCount)` → `subject`（人物/角色/外貌/发型）、`outfit`（服饰/服装/穿搭）、`expression`（表情/动作/姿势）、`picture`（画面/画质）、`scene`（场景/背景）、`environment`（环境/光影）、`lens`（镜头/构图）、`item`（物品/道具）、`hanfu`（汉服/古风）、`fantasy`（魔法/奇幻）、`mecha`（机甲）、`cyber`（赛博）、`nsfw`（NSFW/R18/成人）、`bulk`（名称含 `Danbooru/全量/总库` 或标签数 > 3000）、`other`；
- 内置模板 `BUILTIN_RANDOM_TEMPLATES`：`builtin_daily` 日常人像（人物 2/服饰 2/表情动作 1/画面 1/场景 1/环境 1/镜头 1）、`builtin_minimal` 轻度极简（人物 1/服饰 1/表情动作 1/场景 1/镜头 1，适配 MOSS）、`builtin_hanfu` 古风汉服（人物 2/汉服 2/表情动作 1/场景 1/环境 1/镜头 1，普通服饰 0）、`builtin_fantasy` 奇幻魔法（人物 2/服饰 1/魔法系 2/表情动作 1/画面 1/环境 1/镜头 1）；
- `buildSmartCategories(semantic, categories, tagCounts, { allowNsfw })` 动态适配 IndexedDB 真实分类名（不写死分类 ID），同名语义分类均分数量，跳过空分类 / bulk / nsfw / other；NSFW 开启时 `buildNsfwCategories()` 给单个 NSFW 分类分配 2 个、多个各 1 个；
- `normalizeRandomRules(raw)` 产出 `{ version: 2, mode, allowNsfw, activeTemplateId, templates: [{ id, name, builtin, semantic, customized, categories, mandatory, exclude, mode }], categories, mandatory, exclude }`（后三者与当前模板镜像同步）；旧 `{ categories, mandatory, exclude }` 迁移为 `legacy_custom` 模板并保留为当前模板；
- `prepareRandomRules(rawRules, categories, tagCounts, { allowNsfw })`：未定制内置模板按当前真实分类重新智能计算；NSFW 关闭时剥离 NSFW 分类规则；返回 `{ rules, changed }`；
- 模板 CRUD：`upsertTemplate` / `selectTemplate` / `renameTemplate` / `deleteTemplate`（内置抛错）/ `createBlankTemplate` / `createTemplateCopy` / `setTemplateCategory` / `clearTemplateCategories` / `assignNsfwToTemplate` / `stripNsfwFromTemplate` / `fillCommonExcludeWords`（追加去重 `monochrome, greyscale, comic, watermark, text, signature`）/ `templateModeOf` / `templateHasAnyRule` / `inferSemanticFromName` / `getActiveTemplate` / `summarizeTemplate`。

### 1.3c 提示词输入自动匹配（本轮新增）

关键文件：`src/tagAutocomplete.js`（纯函数）

- `buildTagSearchIndex(tags, categories)` → 轻量内存索引 `{ id, en, enLower, enSpaced, zh, zhLower, isBulkCategory, categoryId }`；只在 boot / `reloadLibrary()` / 导入备份后重建，按键检索不访问 IndexedDB；
- `analyzeCompletion(text, caret)` → `{ active, query, rawQuery, replaceStart, replaceEnd, segmentStart, segmentEnd, caret }`；按 `,`、`，`、`\r`、`\n` 切分，剥离前导权重括号 `([{`（保留用户括号结构），≥1 个非空字符才触发；
- `searchTags(index, query, { limit = 40 })`：英文兼容 `_` 与空格互换，排序优先级 前缀匹配 > 单词边界匹配 > 子串包含；中文命中释义（前缀 > 分隔符后 > 子串）；同级优先非 bulk 分类、短词、`localeCompare`、`id`；
- `applyCompletion(text, caret, entry)`：仅替换当前词段为选中英文 Tag；后方无逗号/换行/闭合括号时自动补 `, `，光标置于插入文本末尾；保留原前导括号与权重结构。

### 1.4 工作流引擎与占位符

关键文件：`src/workflowEngine.js`

已实现：

- 工作流 JSON 规范化与校验，提示 ComfyUI 界面格式（`nodes`/`links`）不能直接提交；
- 13 个占位符：
  `%prompt%`、`%negative_prompt%`、`%model%`、`%vae%`、`%clip%`、`%sampler%`、`%scheduler%`、`%width%`、`%height%`、`%steps%`、`%cfg%`、`%seed%`、`%loras%`；
- 递归替换时保持字符串/数字类型，不替换对象键（节点 ID 不会被破坏）；
- 常规节点扫描（`CLIPTextEncode`、`KSampler`、`EmptyLatentImage`、`CheckpointLoaderSimple`、`UNETLoader`、`VAELoader`、`CLIPLoader`、`DualCLIPLoader`、`LoraLoader` 等）；
- `简易修改` 映射数据、自动识别并绑定正负面文本节点、采样器、VAE、模型等；
- 触发器求值：
  - 来源：`chat_latest`（最新非系统消息）、`editor`、`character`；
  - 模式：关键词包含（`|` 分隔）、正则；
  - 动作：追加前置、追加后置、追加负面、替换编辑区命中词、自动启用指定 LoRA；
- 最终提示词组装顺序与分段信息；
- LoRA 计划与注入：
  - 优先 rgthree Power Lora Loader 风格槽位；
  - 其次 `LoraLoader` / `LoraLoaderModelOnly` 节点；
  - 节点不够时按开关把 `<lora:name:strength>` 拼入提示词或 `%loras%`；
  - 语法修复（缺省强度补 `:1`）；
  - 未消费 LoRA 且两条回退都关闭时报错，避免“假启用”；
- 种子随机化（`-1` 生成 15 位正整数）和非负种子校验。

**已知设计限制：**

- DualCLIPLoader 需要两个不同 CLIP 文件时，单个 `%clip%` 只能填一个值，另一个需手动写在 JSON 中；
- 简易映射窗口里 LoraLoader 行是只读提示，由 LoRA 栈自动填充，不是下拉绑定项；
- `%loras%` 只接收未被 LoRA 节点消费的 LoRA 语法串，避免与节点注入重复。

### 1.5 ComfyUI 客户端、队列与进度

关键文件：`src/comfyApi.js`

已实现：

- API 地址规范化、WebSocket 地址转换；
- `GET /object_info` 能力解析：
  - Checkpoint 显示 `Checkpoint: 文件名`；
  - UNet 显示 `UNet: 文件名`；
  - 采样器、调度器、VAE、CLIP、LoRA；
  - 兼容 `clip_name1/2/3` 与含 LoRA 的字段；
- `POST /prompt`、`GET /history/{prompt_id}`、`GET /view`、`POST /interrupt`、`POST /queue`（删除指定排队 prompt）；
- 前端 `TaskQueue`：并发上限 1–10、排队/执行统计、取消全部排队、取消活动任务；
- 单次任务超时（默认 1800 秒）、AbortSignal 取消；
- 每个任务独立 WebSocket 监听进度，同时始终轮询 `/history` 兜底；
- WebSocket 失败自动回调降级提示；无 `prompt_id` 的旧版进度事件做保护；
- 网络失败时识别 `TypeError` 并附带 `--enable-cors-header "*"` 指引；
- 节点校验错误格式化。

已在浏览器桩 + mock ComfyUI 验证：WebSocket 进度消息、WS 失败降级 `/history` 轮询、`/interrupt` 与 `/queue` 调用、`/view` 图片读取、并发队列排队。  
未验证：真实 ComfyUI 的 WebSocket 消息时序、多任务并发时的真实进度显示、真实 `/view` 跨域读取、rgthree 槽位真实格式。

### 1.6 原生 SVG 工作流可视化

关键文件：`src/workflowVisualizer.js`

已实现：

- 根据 `[nodeId, outputIndex]` 链接画边；
- 分层自动布局；
- 滚轮缩放、拖拽平移、适配视图、重置 100%；
- 点击节点高亮上游/下游并压暗无关节点和连线；
- 右侧检查器：查看、编辑基础参数（字符串、数字、布尔、JSON 复杂值）；
- 资产字段可搜索下拉（`input + datalist`，仍可手输）：
  - `lora_name` 与 rgthree Power Lora Loader 槽位（`lora_\d+` 对象，含 `on` 开关、`lora` 下拉、`strength` 等数值）→ `capabilities.loras`；
  - `ckpt_name` → `capabilities.checkpoints`（Checkpoint）、`unet_name` → `capabilities.unets`（UNet），显示/编辑/写回 JSON 均去掉 `Checkpoint: `/`UNet: ` 前缀；
  - `vae_name` → `vaes`、`clip_name*` → `clips`、`sampler_name` → `samplers`、`scheduler` → `schedulers`；
  - 缓存为空时字段下方显示轻量提示（引导去「出图设置 → ComfyUI 连接」刷新或手输），当前原始值仍保留为默认选项；
- 占位符一键绑定：
  - 提示词字段（`CLIPTextEncode.text`、`TextGenerate*/TextGenerateV2.prompt` 等）提供 `设为 %prompt%`、`设为 %negative_prompt%`、`追加 %loras%`（已包含不重复追加）、`恢复原值`；
  - `ckpt_name`/`unet_name`/`vae_name`/`clip_name*`/`sampler_name`/`scheduler`/`width`/`height`/`steps`/`cfg`/`seed`/`noise_seed` 等提供对应 `设为 %xxx%` 与 `恢复原值`；
  - 「恢复原值」恢复为打开可视化时的初始快照；数值字段写入占位符时按字符串保存，恢复数字时保持 `number` 类型；
- 任何修改立即刷新 SVG 画布占位符徽标、顶部缺少 `%prompt%` / `%negative_prompt%` 警告、检查器占位符徽标与按钮禁用状态；
- 应用修改回工作流 JSON 文本框（写回前统一清理模型字段前缀）；可取消关闭。

已在浏览器桩验证：9 节点 11 连线与 11 节点资产工作流的渲染、点击节点高亮、缩放/适配、检查器编辑 `filename_prefix` 并写回 JSON；`LoraLoaderModelOnly` / `UNETLoader` / `CheckpointLoaderSimple` 从 `/object_info` 缓存下拉选择并断言写入值无前缀；rgthree 槽位开关与 LoRA 下拉；`CLIPTextEncode` 文本 `设为 %prompt%` → 徽标/警告实时更新 → `恢复原值` → 再设 `%prompt%` → 应用写回 JSON；`width`/`seed` 占位符字符串与恢复数字类型；空缓存提示；亮色下新增控件对比度。  
未验证：大工作流性能、SVG 节点拖拽平移在触摸设备上的表现、真实高分辨率下的视觉细节、真实 ComfyUI 大列表下的 datalist 表现。

### 1.7 酒馆联动

关键文件：`src/stIntegration.js`

已实现：

- 读取当前聊天、最新消息、最近 N 条聊天摘要、角色/群聊名；
- 调用 `getContext().generateQuietPrompt({...})`（依据 ST 1.18.0 源码核验的对象签名）；
- 翻译/组词（第七次更新起统一经 `requestAiCompletion()` 调度，详见 1.7b）：
  - 默认走酒馆当前 LLM（`generateQuietPrompt`）；
  - 可选副 API（OpenAI 兼容 `/chat/completions` 接口），选中后插件内所有 AI 功能只调用副 API，绝不回退酒馆主 LLM；
  - 中文标签批量翻译（编号输入、按编号映射）；
  - AI 辅助组词：只从已有标签库选词，过滤库外候选；
- 发送图片到当前聊天：
  - 自己调用 `/api/images/upload` 上传（使用 `getRequestHeaders()`）；
  - 按 ST 1.18.0 的 `extra.media` 消息形态插入；
  - 触发 `MESSAGE_RECEIVED` / `CHARACTER_MESSAGE_RENDERED` 并调用 `saveChat`；
  - 插入失败时回滚未插入的消息；
- 宿主能力探测（`hasQuietPrompt` / `hasImageUpload` / `hasAddMessage` 等）。

已在酒馆桩验证：`generateQuietPrompt` 对象参数调用、翻译与 AI 组词（只选库内标签）、`/api/images/upload` 请求（含 CSRF 头）、`extra.media`/`media_display: gallery` 消息插入、`addOneMessage` 与 `saveChat` 调用；副 API 模式（mock OpenAI 兼容端点）下翻译、AI 组词、提取、风格转换、测试连接全部命中副 API 且未调用 `generateQuietPrompt`，切回酒馆 LLM 后全部恢复 `generateQuietPrompt`；401 / 404 / 无 CORS 报错与回退开关均在浏览器桩验证。  
未验证：真实 LLM 的 `generateQuietPrompt` 返回格式、真实 `/api/images/upload` 路径和权限、真实聊天媒体消息渲染与持久化、群聊命名/系统消息表现、真实第三方 AI 服务的响应格式/模型列表形态/浏览器 CORS 路径。

### 1.7b 全局 AI 调度层与副 API（第七次更新）

关键文件：`src/stIntegration.js`、`src/profileManager.js`、`src/defaultData.js`

- **统一入口** `requestAiCompletion({ systemPrompt, userPrompt, temperature, maxTokens, timeoutMs, taskName='AI', config=null, responseLength=null, quietName='Comfy Prompt Studio', allowFallback=true, hooks=null })`：
  - 读取 `config || getTranslationSettings()`；`provider === 'api'` 时调用内部 `callSecondaryApi()`：`resolveApiEndpoints()` 校验 URL → 校验模型名非空 → `POST` 候选 `chatUrl`（`Authorization: Bearer <key>`、`Content-Type: application/json`，body `{ model, messages: [system?, user], temperature: clamp(temperature ?? cfg.temperature, 0.3), max_tokens: resolveMaxTokens(maxTokens ?? cfg.maxTokens, 2048) }`）→ 404 路径不存在且还有候选时自动回退重试；成功后若 `mode === 'auto'`、有多个候选且命中的 `style` 与已记住的 `apiPathStyle` 不同，则回调 `hooks.onPathResolved(style)` 记忆规则；
  - 副 API 失败时：仅当 `allowFallback && cfg.fallbackToLLM === true` 才回调 `hooks.onFallback({ error, taskName, provider, model })` 并回退 `generateWithSTLLM()`；否则直接抛出（`IntegrationError`，`code` 为 `auth` / `path-not-found` / `network` / `timeout` / `api-http` / `bad-json` / `empty-response` / `config` 等）。**默认开关关闭，且关闭时绝不静默回退酒馆主 LLM**；
  - `provider === 'llm'` 时拼接 `[systemPrompt, userPrompt]` 走 `generateWithSTLLM()` → `getContext().generateQuietPrompt({ quietPrompt, quietName, responseLength, ... })`；
  - `hooks` 由 `ui.js` 的 `aiHooks()` 提供：`onFallback` 弹 warning Toast「副 API 调用失败，已回退到酒馆当前 LLM（taskName · model）：…」；`onPathResolved(style)` 调用 `saveTranslationSettings({ apiPathStyle: style })` 并刷新预览。
- **全部 AI 调用点**（`src/*.js` 中只有 `stIntegration.js` 内部调用 `generateWithSTLLM` / `generateQuietPrompt`）：`translateTextToTags`、`translateTagList`、`aiComposeTags`、`testAiConnection`、`generateWithTranslationApi`、`generateWithConfiguredLLM` 全部委托 `requestAiCompletion`；`ui.js` 的快捷中文翻译、编辑区 Tag 一键翻译、固定提示词一键翻译、AI 辅助组词、提取向导预览、角色风格转换、测试连接、测试翻译全部走该入口。
- **URL 规范化** `resolveApiEndpoints({ apiUrl, pathMode = 'auto', preferredStyle = '' })`：
  - 末尾为 `/chat/completions`：保留完整路径并推导同级 `/models`（`fullPath: 'chat'`）；末尾为 `/models`：保留并推导同级 `/chat/completions`（`fullPath: 'models'`）；
  - 路径含版本段（`/v1`、`/v1beta`、`/v2` 等，`VERSION_SEGMENT_RE = /\/v\d+(?:\.\d+)?(?:beta|alpha)?\d*(?:\/|$)/i`）：直接追加 `models` / `chat/completions`（`style: 'explicit'`），不会重复拼 `/v1`；
  - `mode === 'none'`：`{base}/models`、`{base}/chat/completions`；`mode === 'v1'`：`{base}/v1/...`；`mode === 'auto'`：候选顺序 `preferredStyle === 'none' ? ['none','v1'] : ['v1','none']`；
  - 非法/空地址返回 `{ ok: false, error, hint }`；成功返回 `{ ok, input, baseUrl, basePath, mode, preferredStyle, candidates: [{ style, modelsUrl, chatUrl }], style, modelsUrl, chatUrl, fullPath, explicitVersion }`；
  - `formatApiEndpointsPreview(resolved)` → `模型接口：… ｜ 对话接口：…`（自动探测多候选时追加「（自动探测：404 时自动回退另一种路径）」）。
- **模型列表**：
  - `fetchModelList({ apiUrl, apiKey, pathMode, preferredStyle, timeoutMs = 20000, fetchImpl })`：`GET` 候选 `modelsUrl`（`Accept: application/json`、`Authorization: Bearer`），`path-not-found` 且还有候选则重试；成功返回 `{ ok: true, models, style, modelsUrl, chatUrl, attempts, autoResolved }`；失败按 `IntegrationError` 分类（`bad-json` / `empty-models` / `timeout` / `auth` / `path-not-found` / `network`）；
  - `normalizeModelListPayload(payload)`：支持字符串数组、`{ data: [...] }`、`{ models: [...] }`、`{ result: [...] }`、`{ list: [...] }`，元素为字符串或 `{ id | name | model | value | slug | display_name }`，按小写去重并以 `localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })` 排序；
  - 错误分类：`classifySecondaryApiHttpError(status, text, url)`：401/403 → `code: 'auth'`，消息「副 API 鉴权失败（HTTP 401）：Key 无效或无权限。」；404 或文本命中 `PATH_NOT_FOUND_RE` → `code: 'path-not-found'`，消息「404 路径不匹配：<url>（建议切换路径模式）」；其它 → `api-http`；`classifySecondaryApiNetworkError(error, url, action)`：`AbortError` → `code: 'timeout'`；否则 `code: 'network'`，消息「连接副 API 失败（跨域 CORS / 网络不通）：…」；
  - 缓存：成功拉取后 `saveTranslationSettings({ models, modelsFetchedAt, ...(autoResolved && ['none','v1'].includes(style) ? { apiPathStyle: style } : {}) })`，随 `extensionSettings` 跨刷新保留并进入全量备份。
- **路由描述** `describeAiRoute(config)` → `{ provider, model, short, text }`；`text` 为 `当前 AI：副 API · <model || '未填写模型'>` 或 `当前 AI：酒馆当前 LLM`，用于设置面板与所有 AI 弹窗顶部的 `.cps-ai-route-badge`。
- **测试连接** `testAiConnection({ config, hooks })`：经 `requestAiCompletion` 发 `systemPrompt: 'You are a connectivity test. Reply with OK only.'`、`userPrompt: 'ping'`、`temperature: 0`、`maxTokens: 32`、`timeoutMs: min(60000, max(5000, timeoutSec*1000))`、`allowFallback: false`，返回 `{ ok: true, provider, model, elapsedMs, text, label: '连接成功 · ${model} · ${seconds}s' }`（酒馆 LLM 模式 `model` 为 `'酒馆当前 LLM'`）。

### 1.8 主 UI、设置页与所有交互

关键文件：`src/ui.js`、`src/uiKit.js`

已实现：

- 大尺寸居中弹窗、移动端全屏、左侧预设栏可收起；`#cps-root` 与 `.cps-dialog-overlay` / `.cps-modal-overlay` / `.cps-toast-stack` / `.cps-ac-popup` / `.cps-combo-menu` 全部直接挂在 `document.body` 下（`open()` 时 `ensureTopLayer()` 重挂到 body 末尾并收起 `#extensionsMenu`）；`z-index` 99990 / 99995 / 99999 `!important` + `isolation: isolate`，压过宿主 `#sheld` / `#top-bar` / `#extensionsMenu` 等移动端层级；`<= 768px` 固定全屏 `100vw × 100dvh`（`100vh` 兜底）+ safe-area 内边距 + `overscroll-behavior: contain`；
- 双标签页：标签工作台 / 出图设置；
- 暗黑/亮色主题（主题同时作用于 dialog / toast）；
- 编辑区：
  - 文本/胶囊双向同步；
  - 权重、禁用、删除、拖拽排序；
  - Token 估算和标签计数；
  - 清空禁用、清空所有、隐藏删除按钮；
  - 随机 Tag / 随机规则对话框：工具条模式徽标 `#cps-random-mode-badge` 显示当前「替换编辑区」/「追加编辑区」并可点击切换；对话框内模板下拉 + 快捷标签栏、`+ 新建模板` / `保存修改` / `另存为新模板` / `重命名` / `删除`（内置可「恢复智能默认」）/ `按当前分类智能填充` / `全部清零`，替换/追加模式切换，`允许 NSFW` 独立开关，实时汇总「预计每次抽取：X 个标签（已启用 N 个分类）」，分类双列紧凑网格（已启用排前，数量 0 与超大词库排后，移动端单列），排除词旁「填入常用防雷词」；空规则点随机时自动按当前标签库执行「日常人像」智能匹配并 Toast 提示；
  - 提示词输入自动匹配：主提示词编辑区与固定正面（前置/后置）/固定负面文本框输入时在光标下方弹出双栏联想弹窗（左英文右中文，最多 40 条，`↑/↓` 切换、`Enter/Tab` 上屏、`Esc`/`×`/点外部关闭、鼠标悬停与单击上屏、IME 组合输入兼容），上屏只替换当前词段并同步胶囊/Token/草稿；工具条 `输入自动匹配` 勾选开关（`ui.autoMatch`，默认开启）；
  - 一键翻译编辑区中文 Tag、快捷中文翻译输入框；
- 标签库：
  - 分类导航、中英文搜索、尺寸（小/中/大）；
  - 显示示意图开关（仅在标签数据带 `image` 时显示）；
  - 编辑模式、单标签编辑/删除、批量选择/删除；
  - 批量导入（TXT / CSV / JSON 数组 / WeiLin JSON / `.sql`，可自动创建“导入标签”分类；对话框内含格式识别提示、分批进度条与去重统计 toast）；
  - 「词库包 / 可选下载」：清单/本地/远程徽标与安装状态、镜像选择与自定义前缀保存、刷新云端列表、安装/重新安装/卸载、行内进度；
  - 增量网格：默认渲染前 120 个，底部「已显示 X / Y 个」+「加载更多（剩余 N 个）」，搜索/切分类重置分页；
  - 新增分类、管理分类（重命名/删除）；
  - 批量分享（复制/下载 txt）；
  - “搜索的Tag自动加到提示词”：勾选后，在搜索框按回车把第一个匹配标签加入编辑区；
- 预设栏：
  - 搜索、按时间/名称排序、新建、载入、覆盖更新、重命名、删除；
  - 全量导出/导入入口；
- 设置页：
  - 配置档案管理；
  - ComfyUI 连接（API 地址、超时、并发滑杆+数字、连接刷新、缓存状态、CORS 提示）；
  - 模型/采样覆盖（可搜索 datalist + 手动输入）；
  - 生成参数（尺寸预设、宽高互换、步数、CFG、种子、自定义尺寸）；
  - 固定提示词与触发器（总开关、计数徽章、规则编辑对话框、三块固定词、一键翻译、标签库插入）；
  - LoRA 堆叠（搜索添加、启用、模型/CLIP 权重、触发词、移除、两个兼容开关）；
  - 工作流（只导入 API JSON，不再“新建默认工作流”；JSON 编辑、校验提示、格式化、简易修改、可视化、保存、重命名、删除）；
  - 全局 AI / 副 API 设置（**第八次更新起为「出图设置」第一个面板**，`aiSettingsSectionHtml()` 在 `cps-settings-head` 后渲染，紧接 `profile` 卡片；卡片顶部为 API 配置操作条 `#cps-api-profile-bar`：`已保存配置` 下拉 `#cps-api-profile-select`（切换即加载并刷新地址预览与模型缓存）、`保存配置`、`另存为`、`重命名`、`删除`、`导出配置文件 (.json)`、`导出全部配置 (.json)`、`导入配置文件 (.json)` + 明文 Key 提醒；其下为 `AI 服务模式` 副 API / 酒馆当前 LLM、`AI 读取最近聊天条数`、`副 API 地址（Base URL）` + 实时接口预览 + `路径模式` 3 档 + 已记住路径提示、可搜索模型下拉 + `拉取模型` + 缓存 meta、`API Key`（眼睛）、紧凑一行高级参数 `最大输出 Token` / `温度` / `请求超时（秒）`、`副 API 失败时自动回退到酒馆当前 LLM` 开关、隐私说明、`翻译系统提示词`、`测试连接` / `测试翻译` + 结果行、路由徽章）；旧 `translation` 配置经 `normalizeTranslationSettings()` 兼容迁移，并自动迁移为首套 API 配置「默认 API 配置」；
  - 数据与备份（导出/导入、清空历史、存储说明）；
- 出图：
  - 一键生成加入队列；
  - 进度条/状态、队列统计；
  - 中止生成（清空前端等待队列、删排队 prompt、`/interrupt`）；`liveProgress.aborted` 标记让状态胶囊、实时进度条、右侧 meta 统一显示「已中止」（`cps-status-aborted` / `.is-aborted`），不再出现「已请求中止」与「最近一次已出图」并存；
  - 最近出图预览、多图、发送到当前聊天、查看最终提示词、重新生成、下载；
- 历史：
  - 缩略图列表、详情、复现参数、发送聊天、下载、删除单条、清空；
- AI 组词对话框、提示词触发器编辑器、随机规则对话框、简易映射对话框、标签选择器、标签编辑/添加、批量导入、词库包对话框、分类管理、尺寸预设对话框；
- 亮色主题：`style.css` 末尾用 `html body.cps-light-theme … !important` 覆盖弹窗/模态/工作台内所有 `input`（排除 checkbox/radio/range/color）、`textarea`、`select`、`option`、`::placeholder`、`:focus`、`input[type=search]` 取消按钮与代码编辑器；`.cps-overlay`/`.cps-dialog-overlay`/`.cps-modal-overlay`/`.cps-toast-stack`/`.cps-ac-popup` 设置 `color-scheme`；`.cps-ac-popup` 已 Portal 到 `document.body`，亮色覆盖改用 `body.cps-light-theme .cps-ac-popup …`；
- 纵向滚动列表防压扁（第八次更新）：所有 `overflow-y: auto` 纵向 Flex 滚动容器的直接子项统一 `flex: 0 0 auto !important; flex-shrink: 0 !important;` + `min-height` + `line-height` + `box-sizing: border-box`（模型下拉 `.cps-combo-item` `min-height: 34px`、数据库表格卡片/表头 `.cps-extract-table` / `.cps-extract-table-head` `min-height: 42px`、自动匹配行 `30px`、预设/服装/词库包/角色/触发器/行项等分别设下限），网格容器 `align-content: start; grid-auto-rows: max-content`，滚动容器 `overscroll-behavior: contain`，并用 `html body .cps-overlay …` / `!important` 提高优先级防止宿主样式覆盖；
- `uiKit.js`：对话框、确认/输入框、Toast、文件选择、下载、复制、格式化时间、防抖等原生工具。

已在浏览器桩验证：主弹窗与双标签页渲染、编辑区/胶囊全部交互、标签库导入（含 SQL / WeiLin JSON 与去重统计）与分类管理、词库包本地/远程/镜像/重装/卸载、预设 CRUD、随机规则（含模板 CRUD、语义识别、超大词库屏蔽、NSFW 联动、替换/追加、空规则兜底）、提示词输入自动匹配（英文/中文/下划线、键盘与鼠标上屏、固定词框、IME、开关、双主题对比度）、翻译、设置页各区块与 `data-bind` 绑定、全局 AI / 副 API 设置（面板重命名、路径模式与实时预览、拉取模型自动探测 404 回退并记住规则、可搜索模型下拉与手动输入、双主题对比度、测试连接/测试翻译 loading 与成功/401/404/CORS 报错及按钮复位、回退开关、路由徽章）、工作流导入/简易修改/可视化、固定词、触发器编辑、LoRA 栈、一键生成/队列/中止/预览、发送聊天、历史列表/详情/复现、AI 组词（副 API 与酒馆 LLM 两种路由）、亮/暗主题（含亮色弹窗表单与联想弹窗计算样式对比度断言）、390px 移动端布局（头部按钮 `elementFromPoint` 命中）、刷新持久化、全量备份导出/导入端到端、`onDisable/onActivate/onClean` 生命周期；第八次更新追加：390×844 手机视口下高 z-index 宿主（`#sheld` 30000 / `#top-bar` 30001 / `#host-decoy` 30002 / `#extensionsMenu`）不遮挡工作台（root 重挂 body 末尾、`elementFromPoint` 命中、扩展菜单收起、toast 与自动匹配浮层父为 body 且 z 99999、子弹窗 z 99995 且命中）、AI 卡片为出图设置第一个面板、API 配置档案保存/另存为/切换/重命名/删除/导出单与全部/导入自动切换生效、36 模型下拉与 19 张 shujuku 表卡片高度与滚动、亮色对比度。
未验证：真实宿主 DOM/CSS 冲突（SillyTavern 1.19.0 真实移动端 `#sheld` / `#top-bar` / 侧边抽屉 / 第三方悬浮球层级与安全区、全局 `.text_pole` / `select` / `textarea` 规则是否还有未覆盖的选择器）、IndexedDB 配额不足降级、极窄屏（<360px）与触摸滚动细节、真实外网下载词库包、真实浏览器输入法（IME）各平台组合事件差异、真实第三方副 API 的模型列表形态与 CORS 行为。

### 1.9 当前验证证据（已完成）

| 检查 | 命令/位置 | 结果 |
| --- | --- | --- |
| 20 个 JS 文件语法检查 | `node --check <file>`（`index.js` 与 `src/*.js`，另含 `.research/*.mjs` 测试脚本） | 全部通过 |
| 核心逻辑单测 | `node .research/cps-core.test.mjs`（工作区 `D:\DSH-Workspace`） | `CORE TESTS PASS` |
| manifest 校验 | TavernWeave 的 `validate-extension-manifest.mjs` | `pass: true`，0 errors / 0 warnings |
| UI 方法静态扫描 | `node .research/check-ui-methods.mjs` | 未发现真正缺失的 `this.xxx()`；4 个“疑似缺失”为构造函数注入的 3 个 debounce 属性与多行签名的 `importTagsFromText`（脚本按行匹配所致，已放宽参数正则）；残留标记 `(none)` |
| 浏览器 UI 联调（酒馆桩 + mock ComfyUI + mock OpenAI 兼容端点 + CDP 网络拦截） | `node .research/cps-browser-test.mjs` | **73/73 步骤通过**（含 390×844 移动端专项与 Turn 15 桌面/手机端几何），截图在 `.research/shots/` |

`.research/cps-core.test.mjs` 覆盖：

- 提示词解析/权重/禁用/序列化/双语行/随机抽取；
- 工作流校验、自动绑定、占位符类型保持、触发器、提示词组装、LoRA 计划/语法；
- `/object_info` 解析；
- `TaskQueue` 并发上限；
- `profileManager` 初始为空工作流、导入工作流后绑定；
- **第三次更新新增**：`tagImport.js` 格式识别（txt/csv/json/sql）；真实 `tags_2025_03_31.sql`（3926 行、10 分类、131 子类，`st._gloriana's_military_uniform` → 圣葛罗莉安娜军装，`hatsune miku` 归人物/二次元角色）；NSFW 词库（161 行、全部 `NSFW（WeiLin专属）`/`R18词`，`tentacle` → 触手）；`danbooru_001.sql`（2000 行，行 0 `1girl/一个女孩`）；合成 SQL 的多行 INSERT / 反引号 / `''` 与 `\'` 转义 / 注释 / 中英文写反 / 通用表 / 位置插入；WeiLin JSON 的字典、`{en,zh}` 互换、数组、嵌套树、map、DB dump、`{name,tags}` 包装；旧 TXT/CSV 兼容；`packManager.js` 三种镜像 URL、`remotePacksFromTree`、`mergePackLists`、`packs/index.json` 清单校验、`getPackSettings().mirror === 'raw'`；
- **本轮（第五次）新增**：`randomRules.js` 分类语义识别（含 `bulk` 名称/`>3000` 条判定、`nsfw` 名称正则）、4 个内置模板配比、同名语义分类均分、无对应分类时 `hanfu/fantasy` 模板总数（6/9）与有对应分类时（8/9）、NSFW 开启 1~2 个及两个 NSFW 分类各 1 个、默认 4 模板、旧配置迁移 `legacy_custom`、模板 CRUD/重命名/复制/删除内置抛错、`prepareRandomRules` 未定制自动填充与定制保留、NSFW 关闭剥离、常用防雷词去重、模板模式；`randomPickTags` NSFW 门控、`avoidTags`、替换模式；`profileManager.saveRandomRules` 旧配置迁移与 `ui.autoMatch === true`；`tagAutocomplete.js` 索引 bulk 判断、`analyzeCompletion` 词段边界与前导括号、`searchTags` 空格/下划线/单词边界/子串/中文/bulk 排序/`limit 40`、`applyCompletion` 替换/自动补逗号/保留括号与换行不误加逗号；
- **第七次更新新增（Global AI / secondary API）**：`stIntegration.js` URL 规范化（`https://gcli.ggchan.dev/` → `/v1/models` 与 `/v1/chat/completions` 候选；`https://x.com/v1`、`https://x.com/v1/chat/completions` 不重复拼 `/v1`；`/v1/models` 推导同级 `/chat/completions`；`none` / `v1` 模式；`/v1beta/openai` 等版本段；`preferredStyle: 'none'` 候选顺序；空/非法输入报错）、`formatApiEndpointsPreview`、`normalizeModelListPayload`（字符串数组 / `{data}` / `{models}` / `{result}` / 字符串与对象元素 / 去重排序）、`describeAiRoute`、`normalizeTranslationSettings` 与 `mergeDefaults` 旧设置迁移（旧 `sk-old` / `old-model` / `old prompt` 保留、新默认值补齐）、fake `fetch` + fake `SillyTavern` 验证：副 API 模式只发 `/chat/completions` 不调 `generateQuietPrompt`、body 字段（`model` / `messages` / `temperature` / `max_tokens`）与 Bearer 头；LLM 模式只调 `generateQuietPrompt`；401 且回退关闭时抛出含 `Key 无效` 且不调 ST；回退开启时调用 ST 并触发 `onFallback`；`auto` 模式 404 回退另一候选并触发 `onPathResolved('none')`；`fetchModelList` 404 回退、去重排序与 `autoResolved`；401 与 CORS 网络错误分类；`testAiConnection` 的 `label` 格式。

- **第八次更新新增（API 配置档案）**：`buildDefaultSettings()` 默认 `apiProfiles` 1 项 `api_default` 且 15 字段齐全；`normalizeApiProfile` 别名映射（`models→cachedModels`、`apiPathStyle→detectedPathMode`、`aiChatCount→recentChatCount`、`fallbackToLLM→fallbackToStLlm`）与 clamp（`maxTokens 8192`、`temperature 2`、`timeoutSec 5`、非法 `pathMode → auto`）；旧设置（无 `apiProfiles` / `activeApiProfileId`，`translation` 带 `apiKey: 'sk-old-key'` 等）经 `initSettings({ force: true })` 迁移为 `api_default` 且保留旧字段；`saveTranslationSettings` + `saveActiveApiProfile` 同步；`createApiProfile('备用接口', { activate: true })` 复制并切换、`setActiveApiProfile('api_default')` 恢复；`renameApiProfile` 与同名报错；`exportApiProfileBundle()` 单配置 / 全部（2 profiles、active `api_default`）；`importApiProfileBundle(singleBundle, { activate: true })` 生成新 id、名称去重 `默认 API 配置 2`、全字段恢复并激活、写入 live translation；全量导入 2 项、active 映射为 `默认 API 配置 3`；`importApiProfileBundle({})` 抛 `/缺少 profile/`；删除 active 后回退；`replaceSettings(backup)` 保留 profiles、`replaceSettings(oldBackup 无 apiProfiles)` 迁移 `api_default` 并保留 `sk-backup-old` / `backup-model`。

- **第九次更新新增（纯服装提示词 / 绑定 LoRA / 提取偏好 / 档案隔离）**：`wardrobe.buildOutfitOnlyPrompt` 的 `moss` 精确正负面（正面含 `Commercial studio product photography of clothing only, strictly no person, no human, no model, no mannequin, no face, no hands, no skin.` 与 `full outfit visible: <prompt>`，负面为 `person, human, woman, man, girl, boy, model, mannequin, face, head, body, hands, arms, legs, skin, wearing`）与 `tag/anima/nai` 精确正负面（正面含 `no humans, clothes only, outfit showcase, flat lay, garment product photography, clean simple white background, centered, high detail fabric, <prompt>`，负面为 `1girl, 1boy, solo, person, human, mannequin, face, body, hands, legs, skin`）、缺省风格回落 `moss`；`THUMBNAIL_SPEC` 为 `{ maxWidth: 320, quality: 0.78 }`；`normalizeBoundLora` 字段别名（`trigger` / `strength_model` / `strength_clip`）、强度 clamp 0–10、`triggerWords` 字符串/数组归一；`normalizeBoundLoras` 按小写名去重；`normalizeCharacter` 保留 `boundLoras / autoApplyBoundLoras / coverHistoryId / coverBlob`；`normalizeOutfit` 保留 `style / previewHistoryId / previewThumbBlob`；`normalizeExtractPrefs(null)` 默认值与非法枚举过滤；`saveExtractPrefs` 深合并 `shujuku` / `worldbook` 并写回 `extensionSettings`；`saveActiveProfileNow()` 写入 `updatedAt`；新建 `档案 B` 后断言 `model/sampler/scheduler/vae/clip/width/height/steps/cfg/seed/fixLoraSyntax/fallbackPromptLoras` 互相隔离；`replaceSettings({ ...extractPrefs: undefined })` 迁移出默认 `extractPrefs` 且保留 `profiles[].gen` 与 `updatedAt`。

`.research/cps-browser-test.mjs` 覆盖（共 73 步；第六次更新新增的 8 步详见「第六次更新详情」6.4，第七次更新新增的 2 步详见「第七次更新详情」7.4，第八次更新新增的 3 步详见「第八次更新详情」8.4，第九次更新新增的 3 步详见「第九次更新详情」9.6，第十一次更新新增的第 66 步详见「第十一次更新详情」11.3，第十二次更新新增的第 67 步详见「第十二次更新详情」12.3，第十三次更新新增的第 68 步详见「第十三次更新详情」13.3，第十四次更新新增的第 69–73 步详见「第十四次更新详情」14.3）：

- 入口注入（菜单/设置卡片）、空库启动（无标签/工作流/预设）、弹窗打开与空状态；
- 批量导入 `中文,english_tag` 文本（修复后英文/中文不再互换）、分类新增/管理；
- 标签卡片 → 胶囊：禁用/权重 `+/-`/滚轮/拖拽排序/删除、文本↔胶囊双向同步、清空禁用/清空所有、Token 估算；
- 编辑区预设保存/载入/重命名/搜索、翻译（酒馆 LLM 桩的 `generateQuietPrompt`）、随机规则与随机 Tag；
- 连接死端口时提示 `--enable-cors-header`；`/object_info` 填充模型（`Checkpoint:`/`UNet:` 前缀）/采样器/调度器/VAE/CLIP/LoRA；
- **顶栏忙碌指示器**（本轮新增）：空闲时 `#cps-busy-chip` `hidden` / `display:none` / 无 `.is-loading` / 图标 `animationName === 'none'`、不再硬编码 `fa-spin`、`title` 说明空闲状态，且扫描 `#cps-root` 所有图标无持续动画；调用真实 `app.withBusy('回归测试任务', …)` 期间断言图标动画为 `cps-busy-spin`、`aria-busy="true"`、标题/文案含任务名，任务完成后恢复隐藏、动画停止、`busyCount === 0`；
- 模型与采样覆盖、尺寸预设、宽高互换、种子 `-1` 随机、CFG 小数、并发与超时；
- 工作流导入绑定、`简易修改`（7 个可映射节点/11 个下拉/1 行只读 LoRA 提示）、`可视化`（9 节点 11 连线、选中高亮、编辑 `filename_prefix` 写回并保存）；
- **可视化增强**（本轮新增）：导入 11 节点资产工作流（`CheckpointLoaderSimple` 初始值带 `Checkpoint: ` 前缀、`LoraLoaderModelOnly`、`UNETLoader`、rgthree `Power Lora Loader` 槽位 `lora_1`、固定文本 `CLIPTextEncode`）→ 断言 LoRA/UNet/Checkpoint 字段绑定对应缓存列表（3 / 2 / 2 个 datalist 选项、资产标签计数）、从列表选择并写回、手输 `UNet: ` 前缀被剥离、初始前缀显示已规范化、rgthree 槽位开关与数值控件；`CLIPTextEncode` 多行文本框点击 `设为 %prompt%` → 画布节点徽标实时出现 `%prompt%`、顶部警告不再报缺 `%prompt%` 但仍报缺 `%negative_prompt%`、`恢复原值` 后徽标消失/文本还原/警告恢复；再设 `%prompt%` 并验证 `width`/`seed` 占位符字符串与恢复 `number` 类型；点击「应用修改」断言 JSON 中 `text='%prompt%'`、LoRA/UNet/Checkpoint/槽位值正确且无 `Checkpoint: `/`UNet: ` 前缀、数值保持 `number`、`workflowDirty === true`；另以无 `capabilities` 直接打开可视化断言 `[data-viz-empty-caps]` 提示与当前值保留；截图 `06d-visualizer-enhancements.png`、`06e-visualizer-applied.png`、`06f-visualizer-empty-caps.png`；
- 缺少 `%prompt%` 的静态工作流：生成时弹窗 →「打开简易修改」→ 自动识别并绑定 11 个占位符 → 应用到 JSON → 保存；
- 固定提示词三块、触发器编辑（新增规则命中最新聊天消息、非法正则拦截、计数徽章 `2/2`）、LoRA 堆叠（添加/权重/触发词/重复拦截）；
- 一键生成：提交工作流校验（`UNet:` 前缀剥离、`%width%`/`%height%`/`%seed%`/`%steps%`/`%cfg%` 保持数值类型、LoRA 注入 `LoraLoader` 节点、触发器 `append_post` 追加、禁用标签不入词、固定前后置顺序）、WebSocket 进度、`/history` 轮询、`/view` 预览、历史 Blob 入库；
- 最终提示词对话框、`发送到当前聊天`（`/api/images/upload` + CSRF 头 + `extra.media`/`media_display: gallery` 消息 + 图片可访问）、历史缩略图/详情/「复现参数」、AI 组词（只选库内标签、过滤库外候选、加入编辑区）；
- 节点校验失败错误格式化、并发 1 时排队统计、`中止生成`（清队列 + `/queue` + `/interrupt`；断言 `liveProgress.stage === '已中止'`、状态胶囊「已中止」且带 `cps-status-aborted`、实时进度条可见并含「已中止」、toast 不再出现「已请求中止」）、WebSocket 关闭时自动降级轮询并成功出图；
- 亮/暗主题；
- **亮色主题表单控件对比度**（本轮增强）：切到亮色后打开「批量导入 Tag」/「简易修改」/工作流可视化检查器，逐个读取 `select`/`textarea`/`input[data-edit-field]` 的计算样式，断言背景亮度 > 0.55、文字对比度 ≥ 4.5、`color-scheme: light`，并校验占位符对比度 ≥ 3、`option` 浅底深字；本轮追加选中 `CheckpointLoaderSimple` 校验新增控件（`input[data-edit-field="ckpt_name"]`、`.cps-viz-quick-btn:not(:disabled)`、`.cps-viz-asset-tag`）以及无缓存可视化里的 `.cps-viz-field-hint`；截图 `15-light-import-dialog.png`、`16-light-simple-map.png`、`17-light-visualizer.png`；
- **SQL 粘贴导入**（本轮新增）：WeiLin 三表结构 + 多行 INSERT + 注释 + 重复行 + 中英文写反，断言 toast「新增 3 条、跳过重复 1 条、创建分类 1 个」、`SQL测试分类`/`子类A` 归属、`english_later` 的 zh 为「中文在前」、库内无中文英文标签；截图 `18-sql-import.png`；
- **WeiLin JSON 粘贴导入**（本轮新增）：`{name:'JSON测试词库', tags:[…]}` 包装 + 子分类，断言「新增 2 条、跳过重复 1 条、创建分类 2 个」、嵌套分类路径 `JSON测试词库 / JSON子类`；
- **词库包（本地）**（本轮新增）：27 行清单（2 本地 + 25 远程）、默认镜像 raw；安装 `local-tags-2025-03-31` → 新增 3632、跳过重复 293、创建分类 9、无效 1（3926 行，12 条与已有库重叠、`场景` 分类已存在）、来源「本地 packs/」、标签/分类带 `packId`、行显示「已安装 3632 条」与重新安装/卸载按钮；网格 120 → 加载更多 240、`已显示 240 / 3653 个`；安装 NSFW 词库（161 行 → 新增 145、重复 16、创建分类 1）；重新安装确认后仍为 145 条且总数 3798；卸载只删本包 145 条与专属分类，总数回到 3653；截图 `19-packs-dialog.png`、`20-tags-incremental.png`；
- **词库包（云端 / 镜像）**（本轮新增）：CDP `Fetch` 拦截 `api.github.com`/`raw.githubusercontent.com`/`cdn.jsdelivr.net`；刷新云端列表 → 5 行（2 本地 + 3 远程，本地同名优先，状态「已从 GitHub 获取 4 个云端词库文件…优先读取本地」），截图 `21-packs-remote-list.png`；切 jsDelivr 并即时持久化，安装 `remote:danbooru/2025_04_01/danbooru_2025_04_01_002.sql`（mock 返回 `danbooru_001.sql` 内容）→ 新增 921、跳过重复 1078、创建分类 1、无效 1、来源「远程下载」，校验 CDN URL 与 `Danbooru` 分类 / `pink_hair` 标签的 `packId`，截图 `22-packs-remote-installed.png`；卸载后回到 3653 标签/14 分类；自定义镜像 `servers.origin + '/__mock/weilin'` 安装成功；卸载后指向 `/fail` 前缀 → toast「安装词库包失败」+ `HTTP 502` + 镜像提示，标签库不变；raw 404 → 提示建议 jsDelivr；API 403 → toast「刷新云端列表失败」+ 状态「已回退到内置清单」+ 27 行；
- **全量备份端到端**（本轮新增）：monkeypatch `URL.createObjectURL` 与 `HTMLAnchorElement.prototype.click` 捕获导出 Blob，断言备份类型、设置、3653 标签、14 分类、1 预设、历史（含 `data:image/png` Base64）并写出 `shots/backup-e2e.json`；随后修改模型为 `UNet: sd3.5_large.safetensors`、清空历史；通过 `import-data` → CDP `DOM.setFileInputFiles` 选中备份 → 确认「覆盖并恢复」，断言标签/分类/预设/历史（含图片 Blob）/模型/工作流绑定全部还原，截图 `23-backup-restored.png`；
- **随机规则升级（语义识别 / 超大词库屏蔽 / NSFW 联动 / 实时汇总 / 双列网格）**（第五次新增）：注入 `test_rr_nsfw`（NSFW 名称、2 条）、`test_rr_bulk`（名称含「总库」、2 条）、`test_rr_huge`（3001 条）与人物分类下 `adorable_girl/adorable/girl` 共 8 条（合计 6661 标签 / 17 分类）后重置规则并 `reloadLibrary`；断言对话框 4 模板/4 快捷标签/两种模式/NSFW 默认关/实时汇总 `预计每次抽取：9 个标签（已启用 7 个分类）`、已启用分类排在前面、`bulk` 语义分类数量为 0、`test_rr_huge` 判为 `bulk` 且 0、NSFW 分类判为 `nsfw` 且禁用；开启 NSFW → 汇总 11 / 已启用 8 / NSFW 数量 1~2 且启用；关闭恢复 9 / 0 / 禁用；点「填入常用防雷词」两次断言追加与去重；改人物数量 3 → 汇总 10 → 点「保存修改」断言 Toast `模板「日常人像」已保存`、`customized === true`、持久化 count 3 与 exclude 含 `monochrome`；截图 `24-random-rules-dialog.png`；点「恢复智能默认」断言恢复 2 / `customized === false` / 汇总 9；390px 视口断言单列后恢复 1600×1000；
- **随机规则模板 CRUD + 替换/追加模式 + 空规则兜底**（第五次新增）：另存为新模板「我的自定义」→ 重命名为「自定义改名」→ 修改并保存；新建空白模板断言汇总 `0 个标签（已启用 0 个分类）` → 删除（confirm）；内置模板删除按钮 disabled；编辑后恢复默认；切 `[data-rr-mode="append"]` 保存后工具条徽标显示「追加编辑区」，文本模式输入 `long hair` 后点随机断言保留原标签且共 10 个不重复；徽标切回替换后随机替换为 9 个；规则全部清零保存后点随机断言 Toast 含「日常人像」且仍抽出 9 个（空规则兜底）；
- **提示词输入自动匹配**（第五次新增）：输入 `1girl, adorable` 断言首行 `adorable`/`可爱的`、第二行 `adorable_girl`、双栏布局、弹窗在视口内、圆角 `×` 关闭按钮、条数 ≤ 40；`ArrowDown` + `Enter` 上屏断言文本 `1girl, adorable_girl, `、胶囊 2、Token 与草稿同步；输入 `1girl, 可爱` 断言行含英文 + 中文释义、存在 `adorable`/`可爱的` 与 `adorable_girl`/`可爱的女孩` 且精选分类在 bulk 前，鼠标点击 `adorable_girl` 行上屏；输入 `adorable g` 首行 `adorable_girl`（空格/下划线互换）；`Escape` 关闭弹窗但工作台与文本保留；`×` 按钮关闭；IME `compositionstart` 期间不弹、`compositionend` 后弹出；取消勾选 `输入自动匹配` 后不弹、重新勾选恢复；设置页 `#cps-fixed-pre` 输入 `masterpiece, adorable` 弹窗并 `ArrowDown`+`Enter` 上屏，断言值含 `masterpiece, adorable_girl, ` 且固定词已持久化；暗色截图 `25-autocomplete-dark.png` 并断言弹窗亮度 < 0.3、活动行与英文/中文对比度 ≥ 4.5；亮色截图 `26-autocomplete-light.png` 并断言弹窗亮度 > 0.55、活动行/英文/中文对比度 ≥ 4.5、`colorScheme` 含 `light`；清理测试标签与分类后断言 3653 标签 / 14 分类 / 索引 3653。
- **全局 AI / 副 API 设置**（第七次新增）：面板更名与描述、默认 `2048` / `0.3` / `60` / 回退关、三种 URL 实时预览、`拉取模型`（`auto` 模式先 `/v1/models` 404 后 `/models` 成功并记住 `apiPathStyle: 'none'`、Bearer 头、loading 旋转与按钮复位、缓存持久化到 `localStorage`、toast、meta、菜单 3 项）、输入 `gemini` 过滤并点选、手动输入模型名生效、暗/亮主题截图 `35`、`36` 与亮色对比度（标题/预览/模型输入/拉取按钮/路由徽章/活动项/普通项/回退标签/路径提示 ≥ 4.5）；详见 7.4；
- **统一 AI 调度**（第七次新增）：副 API 模式下 `测试翻译`、`AI 辅助组词`、`提取向导`、`风格转换`、`测试连接` 全部命中 mock 副 API 且 `generateQuietPrompt` 计数不变；AI 弹窗路由徽章（暗/亮截图 `37`、`38`）；测试连接 loading / 成功 label / 401 / CORS 报错与按钮复位；拉取模型 401 与 404 提示；回退开关关闭抛错、开启回退并 Toast；切回酒馆 LLM 后全部恢复 `generateQuietPrompt` 且 mock 副 API 无请求；详见 7.4；
- 侧栏折叠、390×844 移动端（无横向溢出、头部不横向滚动，`open-ai/open-history/toggle-theme/toggle-sidebar/close-main` 均在视口内且中心点 `elementFromPoint` 命中自身）、刷新后设置与 IndexedDB 持久化（3653 标签/14 分类/分页 120/镜像设置 raw）、`onDisable` → `onActivate` → `onClean` 生命周期；
- **移动端 Portal 顶层 / 防遮挡**（第八次新增）：见 8.4 第 1 条，截图 `39-mobile-occlusion-fixed.png`、`39b-mobile-dialog-fixed.png`；
- **全局 AI 设置置顶 + API 配置档案**（第八次新增）：见 8.4 第 2 条，截图 `40-api-profiles-light.png`、导出样例 `shots/api-profile-export.json`；
- **列表防压扁**（第八次新增）：见 8.4 第 3 条，截图 `41-model-combo-36-light.png`、`42-shujuku-tables-19-light.png`。
- **出图设置分区 + 档案显式保存**（第九次新增）：见 9.6 11h，断言 `global-services` 首分区 / 嵌套 `connection` 与 `ai` / 实时摘要 / 折叠后摘要可见；`专项档案A/B` 各自绑定工作流与固定词、改全部生成参数与 LoRA 强度、切换两个兼容开关后点「保存当前档案」断言 Toast、dirty 清除、`updatedAt` 与 `上次保存：`，切档再切回逐项断言 DOM 与 `extensionSettings` 隔离且 ComfyUI 地址不变；
- **提取向导滚动保持 + 选择持久化 + 搜索框布局**（第九次新增）：见 9.6 11i，19 张表滚到底部勾选/展开/取消行断言 `scrollTop` 不跳 0；关闭重开恢复勾选数量、未勾选行、性别/风格/拆散件/页脚提示；「智能预选」清空 `uncheckedRows`；衣柜混搭 `.cps-searchbox` 图标绝对定位内嵌、行高与输入框高度正常；
- **3:4 画廊 + 角色/服装详情 + 纯服装生成 + 快捷工作台双人归类 + 历史筛选**（第九次新增）：见 9.6 11j，角色/服装网格 3–5 列与 3:4 比例、封面三级兜底与统计角标；角色详情三分区、绑定 LoRA 保存、参数摘要跳设置；服装详情三合一预览，纯服装生成断言 mock ComfyUI 正面含无人物关键词、不含角色外貌与角色绑定 LoRA，自动写入 `previewBlob/previewThumbBlob/previewHistoryId` 与历史 `characterIds: []` / `outfitIds: [id]`，换种子两次 seed 不同；双人角色经快捷工作台一键生成后同一条历史进入两位角色图库且总历史仅 1 条；总历史筛选胶囊 `全部 / 各角色 / 服装静物 / 未归类` 数量与标签正确，详情含归类/设封面/设服装预览图按钮；截图 `43-wardrobe-gallery-dark.png`、`44-wardrobe-gallery-light.png`、`45-wardrobe-gallery-mobile-390.png`；
- **MOSS 提取规则 + 智能拼接写入 + 纯服装模板 + 三处提示词预览 + 双主题对比度**（第十一次新增）：见 11.3，断言 `MOSS_EXTRACTION_RULES` 注入与 6 条规则关键词、服装预设页与角色详情 `#cps-mix-preview` 折叠/自动展开/纯服装与最终写入预览/一键复制、MOSS 替换/追加（含 `, wearing ` 自动衔接、已以 `wearing` 结尾不重复、去重、推荐装与仅外貌写入、原 `prompt` 不变）、服装卡片 `title` + 眼睛按钮原地展开与一键复制、编辑服装弹窗 `#cps-outfit-pure-prompt` 联动/手改优先/恢复默认并提交手改提示词、提取弹窗 `#cps-extract-prompt-entry` 展开/切风格/切拆散件/微调/恢复默认、暗/亮主题对比度 ≥ 4.5；截图 `48-wardrobe-mix-preview-dark.png`、`49-wardrobe-mix-preview-light.png`、`50-outfit-pure-prompt-dialog.png`、`51-extract-prompt-entry-dark.png`、`52-extract-prompt-entry-light.png`；

- **提取向导升级：列胶囊 / 附加正文 / 仅人物与仅服装模式**（第十四次更新第 69 步）：路由简标、3 个模式按钮默认 `both`、`库中已有` 徽章、4 个附加正文胶囊默认 `不附带`、桌面风格 4 列 48~64px；点 `.cps-col-pill[data-header="过往经历"]` 由 `× 过往经历(已排除)` → `✓ 过往经历`、`aria-pressed` true、`#cps-x-stats` 字符数增长、`extractPrefs.shujuku.columnOverrides` 含 `'include'`；关闭重开数据库来源后胶囊仍 `is-included`；点 `3条` 后开关/胶囊/数字输入/统计含 `附加正文 3 条`/说明含 `补充参考`/字符计入；both 模式运行后副 API 请求体含 `## 附加最近正文` 与 3 条最近聊天正文（`slice(0, 16)`）、恢复的 `孤儿院` 列内容、`## 现有衣柜目录`、`酒红真丝睡袍`；`characters` 模式预览 `data-extract-mode="characters"`、无服装卡/无 `.cps-extract-suboutfits`/无独立服装、含林夏与白露、老人物默认 `skip`、提示词含 `「仅提取人物」模式` 且不含目录，入库后角色 +2、outfits 不变、林夏/白露无服装；`outfits` 模式预览无角色卡、含 `林夏·水手服`/`林夏·夏日晚风连衣裙`、重复 ≥ 2、新服装默认 `import`、提示词含 `「仅提取服装」模式`，入库后角色不变、outfits +2；截图 `66-extract-turn15-config.png`、`67-extract-characters-mode.png`、`68-extract-outfits-mode.png`；
- **服装防重：目录注入 / 本地兜底 / 对比展开 / 批量跳过 / 覆盖更新原地生效**（第十四次更新第 70 步）：提示词含 `- id: <robeId> | name: 酒红真丝睡袍`、`matchedOutfitId`、`服装防重硬规则`；`酒红色丝绸睡袍` 与 `真丝睡袍` 均 `.cps-badge-dup` + `.is-dup.is-skip` + 默认 `skip`、徽章文本含 `疑似与「酒红真丝睡袍」重复`；批量按钮含 `疑似重复服装全部跳过` / `老人物全部跳过` / `老人物全部更新`；老人物 ≥ 4 个 `已存在` 徽章默认 `skip`；点徽章展开 `.cps-outfit-diff`（两列、旧名/旧 prompt/新 prompt/`匹配度`、`aria-expanded="true"`），`真丝睡袍` 对比 meta 含 `AI 命中旧服装 ID`；改名件改 `import` 后点批量跳过复位 `skip`；改名件改 `overwrite` 入库后 outfits 总数不变、角色不变、原 id 保留、name 更新为 `酒红色丝绸睡袍`、prompt 更新为新值、`createdAt`/`sourceCharacterId` 不变、仅 1 件、toast 含 `覆盖更新 1 件服装` 与 `跳过 1 件重复服装`；截图 `69-extract-dedupe-preview-dark.png`、`70-extract-dedupe-applied.png`；
- **桌面端几何：单行衣柜顶栏 / 单一空状态 / 队列空闲不折行 / 标签尺寸对齐 / 双主题**（第十四次更新第 71 步）：工具栏 2 组 + 分隔线可见 + 控件高 28~32px；翻译条位于工具栏与编辑区之间、宽度 ≈ 编辑区（±2）、输入高 28~36、按钮 `译入`；标签库 `尺寸` 文案、select 高 28~32、label/按钮与 select 中心偏差 ≤ 6、按钮高 28~32；亮色截图与 `.cps-mode-pill` 亮色对比度 ≥ 4.5；衣柜顶栏高 40~64、seg.right ≤ extract.left、桌面 extract 文本含 `从世界书 / 数据库提取`、页签含 `角色预设` 与 `(N)`；快捷工作台边框 ≤ 1.5px、桌面默认展开、`#cps-quick-status` 文本 `队列空闲` / nowrap / 高 ≤ 26 / 不溢出、textarea 高 56~90 且 rows=3；服装卡 `.cps-outfit-card-actions` 高 ≤ 38、3 按钮单行、高 24~30、不裁切、`.cps-outfit-select` 26×26、封面圆钮 26px、不重叠、overlay 高 24~34px、mix-hint 含 `左上角` 不含 `右上角`；截图 `71-workbench-toolbar-dark.png`、`72-workbench-toolbar-light.png`、`73-wardrobe-desktop-t15-light.png`、`74-wardrobe-outfits-t15-light.png`；
- **移动端 390×844：无横向溢出 / 合并顶栏 / 快捷工作台折叠与展开 / 提取弹窗全屏 2×2**（第十四次更新第 72 步）：工作台 `#cps-root` 宽 389~391、root/shell/pane/scroll 无横向溢出、工具栏 nowrap+auto、`#cps-glossary-list` `max-height: 88px` + `overflow-y: auto`、`.cps-actionbar` sticky、翻译条宽 ≥ 360、输入字体 ≥ 15、`.cps-header` 高 44~54；衣柜角色页无溢出、顶栏 ≤ 64、seg.right ≤ extract.left、extract.right ≤ 390、文本含 `角色预设` / `服装预设` / `提取`；快捷工作台 `is-collapsed is-mobile`、高 ≤ 72、sticky、底边贴近视口底、摘要单行 ≤ 22、toggle 含 `展开微调` 高 ≥ 34、`一键生成` 可见、body `display: none`；点击展开后 `position: relative`、body `overflow-y: auto`、textarea 高 ≥ 60 且在视口内、字体 ≥ 15、生成/中止按钮高 ≥ 34 且在视口内、toggle 含 `收起`、无横向溢出；服装页无溢出、网格 2 列、卡宽 150~190、3 按钮单行高 32~38 不截断、工具栏 3 按钮高 ≥ 34 且不溢出、勾选框 ≥ 26 不与封面圆钮重叠；提取弹窗 `position: fixed`、宽 389~391、高 843~845、top/left 0、圆角 0px、flex column、head 顶 0 底 ≤ 80、body 在 head/foot 之间且 `overflow-y: auto` 无横向溢出、foot 底 ≤ 视口、apply/run 高 ≥ 38 且在视口内、hint 宽 > 100、路由芯片显示、风格 2 列且卡高 44~58、3 个源页签高 ≥ 32 宽 105~135 且显示短标签隐藏长标签、列胶囊 ≥ 6 个高 28~40 换行 ≥ 2 行、附加正文胶囊高 30~38、输入字体 ≥ 15；运行后预览无横向溢出、重复卡 ≥ 1、徽章含 `疑似与「`、默认 `skip`、徽章在策略 select 上方且均在视口内、select 高 ≥ 34、底栏仍可见；截图 `75-mobile-workbench-turn15.png`、`76-mobile-wardrobe-collapsed-quick.png`、`77-mobile-wardrobe-quick-expanded.png`、`78-mobile-outfits-turn15.png`、`79-mobile-extract-config.png`、`80-mobile-extract-preview.png`；
- **角色与衣柜批量删除：清空角色 / 删除选中服装 / 一键清空衣柜 + 二次确认**（第十四次更新第 73 步）：切 `character-card-scope all` 后 `character-clear` 文本 `清空全部角色` 启用；确认弹窗含 `N 个角色`、`仅删除角色预设，不会删除全局衣柜服装与总图库原图`、danger 按钮 `确认清空 N 个角色`、ghost `取消`；取消后角色不变；确认后角色/角色库 0、outfits 与 storeOutfits 不变、tags 与 history 不变、`#cps-wardrobe-body .cps-inline-empty` 计数 1、`.cps-wardrobe-empty-card` 0、文本含 `还没有角色预设`、按钮含 `character-new` 与 `extract-open`、clear 按钮 disabled、无角色卡、toast 含 `已清空 N 个角色预设`；服装页 `outfit-delete-selected` 初始 disabled 文本 `删除选中 (0)`，勾选 2 件后文本 `删除选中 (2)` 启用；确认弹窗含 `删除选中的 2 件服装`、`不会影响只读的「标签库服饰」`、danger `确认删除 2 件`；取消不变；确认后 outfits -2、被删 id 不存在、`mixOutfitIds.size === 0`、按钮恢复 `删除选中 (0)` disabled、toast 含 `已删除 2 件服装`；`outfit-clear-all` 确认弹窗含 `一键清空衣柜（N 件）`、`全部 N 件`、`不会影响只读的「标签库服饰」`、danger `确认清空 N 件`；确认后 outfits/storeOutfits 0、tags/storeTags 不变、空态含 `衣柜还是空的`、clear-all 与 delete-selected disabled、toast 含 `已清空衣柜 N 件服装`；切 `library` 子页签只读服饰仍列出、note 含 `只读映射`；截图 `81-character-clear-confirm.png`、`82-wardrobe-empty-single.png`、`83-wardrobe-clear-confirm.png`。

**仍未覆盖（需真实环境）：** 真实 SillyTavern 1.18.0 / 1.19.0 的 GitHub 安装与 hooks 行为、**真实 SillyTavern 1.19.0 手机端（真实 `#sheld` / `#top-bar` / `#form_sheld` / 侧边抽屉 / 第三方悬浮球的层级与安全区、真实触摸滚动与软键盘弹出时的 `100dvh` 表现）**、`settings.json` 落盘、真实宿主 CSS 对亮色表单控件/联想弹窗的额外覆盖、真实 LLM、真实第三方副 API（真实模型列表响应形态、鉴权方式是否仅 Bearer、浏览器 CORS 行为、超时/限流）、真实 `/api/images/upload` 与聊天媒体渲染/持久化、真实 ComfyUI 的 WS 消息时序与并发、真实 `/view` 跨域读取、真实外网访问 GitHub API / raw / jsDelivr 下载词库包、真实扩展目录下 `packs/` 相对 URL 读取、IndexedDB 配额不足降级分支（只做了代码审查，未在浏览器模拟 QuotaExceeded）、真实操作系统输入法（IME）组合事件时序、真实手机端触摸手势与 3:4 画廊长列表滚动性能、真实 IndexedDB 存储配额下缩略图降级、真实酒馆设置面板中嵌套折叠分区的视觉表现。

本轮联调顺带发现并修复的产品 bug：

1. **顶栏忙碌指示器空闲仍旋转**（`src/ui.js` / `style.css`）：`#cps-busy-chip` 图标硬编码 `fa-spin` 且基础样式 `display: inline-flex` 覆盖 `[hidden]`，即使空闲也保留旋转类；已改为移除 `fa-spin`、基础 `display:none`、仅 `.is-loading` 播放 `cps-busy-spin`、`[hidden]` 与 `:not(.is-loading)` 强制无动画，由 `updateBusyIndicator()` 统一维护 `hidden`/`aria-busy`/`title`/文案；另修复 `openHistory()` 的 `catch` 与 `finally` 重复 `setBusy(false)` 导致 busy 计数多减的问题。
2. **可视化模型字段前缀处理**（`src/workflowVisualizer.js`）：`/object_info` 缓存里的模型选项带 `Checkpoint: `/`UNet: ` 前缀，已对输入框显示、手输编辑与「应用修改」写回统一 `stripModelPrefix()`，避免把前缀写进工作流 JSON。
3. **rgthree LoRA 槽位与开关样式**（`src/workflowVisualizer.js`）：`renderLoraSlotField()` 生成的 `.cps-viz-field` 未带 `data-field`，导致检查器定位/测试失败，已补 `data-field="<key>"`；布尔字段与槽位开关的滑块 `<span>` 补 `.cps-switch-track` 类，使已有开关样式生效。
4. **亮色主题弹窗表单“黑框黑字”**（`style.css`）：原高优先级规则写成 `html body .cps-light-theme .cps-dialog-overlay …`，但 `.cps-light-theme` 加在 `body` 自身上，后代选择器永远不匹配，弹窗内 `select`/`input`/`option` 回退到宿主的暗色控件。已全部改为 `html body.cps-light-theme .cps-dialog-overlay …`（共 29 处）。
5. **中止生成文案分裂**（`src/ui.js`）：`abortGeneration()` 只改 `stage` 为「已请求中止」，状态胶囊仍显示「最近一次已出图」。新增 `liveProgress.aborted`，统一渲染为「已中止」。
6. **≤480px 头部按钮需横向滚动**（`style.css`）：新增 `@media (max-width: 480px)` 压缩品牌与按钮（28px）、`overflow-x: visible`，并隐藏品牌副标题，390px 下 5 个右侧按钮全部可点。
7. **旧轮次已修**：无表头 CSV 中英文互换、默认示例触发器 `'rain, 雨'`、`onClean` 未销毁 UI、空工作流过期提示。
8. **随机规则分类未按「已启用排前」排序**（`src/ui.js` `renderGrid`）：行对象漏了 `group` 字段（`bulk ? 2 : enabled ? 0 : 1`），`a.group - b.group` 为 `NaN` 导致排序无效。已补 `group`。
9. **英文匹配排序被后续候选覆盖**（`src/tagAutocomplete.js` `scoreEnglish`）：原实现只在 `best === null` 时写入子串 rank 2，导致先遇到的子串候选覆盖后遇到的单词边界 rank 1。已改为 `best = best === null ? rank : Math.min(best, rank)`。
10. **自动匹配在换行后误加逗号**（`src/tagAutocomplete.js` `applyCompletion`）：`after.replace(/^\s+/, '')` 把换行当空白，导致词段后是换行时也补 `, `；已改为只跳过行内空白 `/^[ \t]+/`。
11. **亮色主题联想弹窗高亮行对比度不足**（`style.css`）：亮色下活动行原背景偏浅，白字对比度低于 4.5；已新增 `.cps-overlay.cps-theme-light .cps-ac-row.is-active` 覆盖为 `var(--cps-accent-strong)` 背景 + `var(--cps-accent-ink)` 文字并加深边框，浏览器断言通过。
12. **亮色主题 AI 设置路径提示对比度略低**（`style.css`）：`#cps-ai-path-hint` 使用 `.cps-help`（亮色 `--cps-muted: #687284`），在设置面板浅底上实测对比度 4.46 < 4.5；已追加 `.cps-overlay.cps-theme-light .cps-ai-api-fields .cps-help { color: #4a5364 }`，重跑 59/59 通过。

### 1.10 当前项目文件清单

```text
st-comfy-prompt-studio/
├── manifest.json
├── index.js
├── style.css
├── README.md
├── LICENSE
├── HANDOFF.md              # 本文件
├── packs/                  # 可选词库包（启动不写入，只有点「安装」才导入）
│   ├── index.json          # 2 个本地包 + 25 个远程 Danbooru 分卷清单
│   ├── tags_2025_03_31.sql
│   └── weilin_NSFW词库_2025_04_01_001.sql
└── src/
    ├── defaultData.js
    ├── db.js               # DB_VERSION = 4（characters / outfits / history 归类索引与缩略图）
    ├── profileManager.js      # 档案 / 全局 AI / 配置档案 / 提取偏好（第十四次更新：列级覆盖 / 模式 / 附加正文）
    ├── comfyApi.js
    ├── workflowEngine.js
    ├── workflowVisualizer.js
    ├── combobox.js         # 第十三次更新新增：通用可搜索下拉组件（#cps-combo-popover / pointerdown 选中 / 首次点击展示全部候选）
    ├── promptParser.js
    ├── tagImport.js        # 第三次更新新增
    ├── packManager.js      # 第三次更新新增
    ├── randomRules.js      # 第五次更新新增：随机规则语义识别 / 模板 CRUD / 迁移 / NSFW 联动
    ├── tagAutocomplete.js  # 第五次更新新增：输入自动匹配索引 / 词段分析 / 排序 / 回填
    ├── editorGlossary.js   # 第六次更新新增：编辑区中文对照反查
    ├── wardrobe.js         # 第六次更新新增：角色/服装纯逻辑、部位分类、只读映射
    ├── extractPrompts.js   # 第六次更新新增：内置提取/风格转换提示词与解析；第十四次更新：提取模式 / 附加正文 / 衣柜目录 / 服装防重相似度与匹配
    ├── loreDatabaseAdapter.js # 第六次更新新增：世界书 + shujuku 只读适配；第十四次更新：列级覆盖 columnOverrides
    ├── stIntegration.js     # 第七次更新重写 AI 部分：requestAiCompletion 统一调度 / URL 规范化 / 拉取模型 / 测试连接 / 错误分类；第十四次更新：getRecentChatExcerpt
    ├── uiKit.js
    └── ui.js               # 三个主标签页：工作台 / 角色与衣柜 / 出图设置；第十四次更新：提取向导升级 / 双层防重 / 批量删除 / 布局重构
```

项目内没有 `package.json`、`node_modules`、构建配置、测试文件；测试与联调脚本在工作区的 `.research/`，不在扩展发布目录内。`packs/` 属于扩展运行时静态资源，需要随仓库上传（否则本地词库包清单会 404；远程词库包仍可从内置清单回退使用）。

工作区 `.research/` 联调资产（**不属于扩展仓库**）：

```text
D:\DSH-Workspace\.research\
├── cps-harness.html          # 最小酒馆 DOM（#extensionsMenu / #extensions_settings / #chat）+ 加载桩脚本 + 离线 FA 字形占位
├── cps-harness-stub.js       # window.SillyTavern.getContext() 桩（extensionSettings、聊天、generateQuietPrompt、addOneMessage、saveChat、上传 CSRF 头）
├── cps-mock-comfy.mjs        # mock ComfyUI：/object_info、/prompt、/history/:id、/view（真实 PNG）、/interrupt、/queue、WS /ws 进度；控制路由 /__mock/*
├── cps-harness-server.mjs    # 静态服务（18080）+ /api/images/upload 桩 + 启动 mock ComfyUI（18188）+ /__mock/weilin/* 自定义镜像样例（/fail 返回 502）+ mock OpenAI 兼容端点（/v1 与无 /v1 的 /models、/chat/completions，控制路由 /__harness/openai/*）+ 无 CORS 服务器（18189）
├── cps-browser-test.mjs      # headless Chrome + CDP 测试驱动（73 步）、Fetch 网络拦截 mock（GitHub API / raw / jsDelivr）与截图输出
├── samples/                  # 真实 WeiLin 仓库样本：tags_2025_03_31.sql、weilin_NSFW_2025_04_01_001.sql、danbooru_001.sql
├── shots/                    # 联调截图（01-workbench-empty.png … 52-extract-prompt-entry-light.png，另含 06d–06f 可视化增强/空缓存、15–17 亮色弹窗、18 SQL、19–22 词库包、23 备份恢复、24 随机规则对话框、25–26 联想弹窗、27–29 中文对照栏、30–31 衣柜、32 提取向导、33–34 亮色衣柜/向导、35–36 全局 AI 设置暗/亮、37–38 路由徽章暗/亮、39/39b 手机端防遮挡与子弹窗、40 亮色 API 配置档案、41 36 模型下拉、42 19 张 shujuku 表卡片、43–45 3:4 画廊暗/亮/390px、46–47 搜索框修复、48–49 衣柜混搭提示词预览暗/亮、50 编辑服装纯服装提示词框、51–52 提取弹窗内置提示词入口暗/亮、53–58 卡片瘦身/角色卡绑定/剧情生词暗亮、59 移动端自定义下拉、60–61 移动端全屏可视化节点列表/画布、62 移动端副 API 间距、63 移动端角色顶栏、64–65 移动端标签工作台默认与抽屉、66 提取向导升级配置、67 仅人物模式预览、68 仅服装模式预览、69 防重预览暗色、70 防重覆盖入库、71–72 桌面标签工作台工具栏暗/亮、73–74 衣柜角色/服装桌面亮色、75 移动端工作台、76–77 移动端衣柜快捷工作台折叠/展开、78 移动端服装页、79–80 移动端提取弹窗配置/预览、81 角色清空确认、82 单一空状态、83 一键清空衣柜确认，以及导出样例 api-profile-export.json）
├── cps-core.test.mjs         # 纯逻辑单测（含 tagImport / packManager / randomRules / tagAutocomplete / editorGlossary / wardrobe / extractPrompts / loreDatabaseAdapter / 全局 AI 调度与副 API / API 配置档案）
├── check-ui-methods.mjs      # UI 方法与残留标记静态扫描
└── st/                       # ST 1.18.0 源码快照（只读参考）
```

---

## 2. 当前卡点、未完成任务清单与下一步具体修改点

### 2.1 当前卡点

1. **代码层面的硬阻塞：没有。** 模块齐全、语法通过，纯逻辑单测通过，浏览器桩联调 73/73 通过。
2. **已解决的历史遗留：**
   - `README.md` 的 `gateway?` 残留行、空白表格、过期表述均已修正；
   - `src/ui.js` 残留标记 `//__CPS_UI_PART6__` 已删除；
   - `index.js` 的 `onClean()` 已先调用 `destroyStudio()` 再清数据，并 `closeDatabase()`；
   - `db.js` 的 `seedDatabase()` 已补注释，明确“未被 UI 调用、不在启动路径，不要接回 boot()”；
   - 亮色主题弹窗表单控件、中止生成文案、≤480px 头部按钮横向滚动均在本轮修复并有测试覆盖。
3. **联调中发现并已修复的运行时 bug：**
   - `importTagsFromText()`：粘贴 `中文,english_tag` 被识别为无表头 CSV 时中英文互换（`en=中文`）。已按 CJK 自动判定并交换；
   - `defaultData.js` 默认示例触发器 `pattern: 'rain, 雨'` 在 `contains` 模式下永不命中（该模式用 `|` 分隔），已改为 `'rain|雨'`；
   - 亮色主题规则选择器前缀 `html body .cps-light-theme` 不匹配（类在 `body` 上），已改为 `html body.cps-light-theme`；
   - 中止生成后状态胶囊与进度条文案不一致，已用 `aborted` 标记统一。
4. **真正的阻塞仍是真实宿主验收：** 还没在真实 SillyTavern 1.18.0 + 真实 ComfyUI + 真实第三方副 API 上走完 安装 → 拉取模型 → 生成 → 发送聊天，也没在真实外网下拉取过词库包；mock 通过不等于真实验收通过。
5. **用户硬约束仍生效：** 不启用默认标签库、不启用默认工作流；首次启动是空库。`packs/` 只是可选词库包，任何启动路径都不会写入标签库。默认档案、默认固定提示词、默认尺寸预设仍然保留（用户未要求去掉）。
6. **已知但未改的小观察（真实宿主验收时一起看）：**
   - 词库包远程列表使用 GitHub 未认证 API（约 60 次/小时/IP），频繁刷新会触发 403/429 并回退到内置清单（已有 toast 与状态提示）；
   - 词库包安装/重装/卸载的进度与确认基于当前 `app.tags` 内存计数，超大词库（数万条）在低端设备上的分批写入耗时未实测；
   - 亮色主题高优先级规则覆盖的是扩展自身弹窗/工作台/模态；若真实酒馆还有更高优先级的全局规则（如 `!important` 的 `.text_pole`），需按真实宿主截图再补选择器。
   - 副 API 的「拉取模型」依赖目标服务开放 `GET /models` 且允许浏览器跨域（带 `Authorization` 会触发预检）；部分中转服务只支持 `/chat/completions` 而不提供 `/models`，此时仍可手动输入模型名正常使用；
   - 副 API 401/403 一律提示「Key 无效或无权限」，但某些中转在额度耗尽/模型不存在时也会返回 403/404，真实服务上的错误文案可能需要按供应商微调；
   - 自动探测只区分「补 `/v1`」与「不补 `/v1`」两种拼接；若 Base URL 需要别的版本段（如 `/api/v2`），请在地址里直接写完整版本段（`resolveApiEndpoints` 会识别为显式版本段直接追加）；
   - 手机端防遮挡已在 390×844 视口 + 桩内高 z-index `#sheld`（30000）/ `#top-bar` / `#extensionsMenu` 下验证，但**未在真实 SillyTavern 1.19.0 手机浏览器上实测**；若真实宿主有更高 `z-index`（如 > 99990）或使用了 `top-layer`（`<dialog>` / `popover`）的悬浮层，需要按真实设备截图再调 `style.css` 末尾的层级常量；
   - 导出的单配置 / 全部配置 `.json` 包含明文 `apiKey`（已在操作条下方提示），导入时按新 id 合并、不覆盖现有配置；若用户误把导出文件当公开备份分享，需自行脱敏。

### 2.2 未完成任务清单

本轮（浏览器桩 + 收尾清理）已完成项：

- [x] 建立浏览器 UI 冒烟测试（无真实酒馆）：静态服务器 + `SillyTavern.getContext()` 桩 + mock ComfyUI + headless Chrome CDP。
- [x] 验证 IndexedDB 实际读写：分类/标签/预设/历史、Blob 图片存储、刷新后持久化。
- [x] 验证 mock ComfyUI 全流程：`/object_info`、`/prompt`（占位符与数值类型）、`/history` 轮询、`/view` PNG、`/queue` + `/interrupt`、WS 进度与 WS 失败降级。
- [x] 验证工作流工具：简易映射（扫描/自动绑定/应用/保存）、可视化（缩放/选中高亮/参数编辑/应用）、缺 `%prompt%` 提示与跳转、LoRA 节点注入。
- [x] 验证触发器：UI 新增规则、`chat_latest` 命中并 `append_post`、非法正则拦截、计数徽章；其余动作/来源由 `cps-core.test.mjs` 纯逻辑覆盖。
- [x] 验证 AI/翻译（桩路径）：酒馆 LLM `generateQuietPrompt` 的翻译与 AI 组词（只选库内标签、过滤库外候选）；第七次更新起副 API（OpenAI 兼容）路径也已用本地 mock 端点端到端验证（拉取模型 / 翻译 / 组词 / 提取 / 风格转换 / 测试连接 / 401 / 404 / CORS / 回退开关），真实第三方服务仍未实测。
- [x] 修复测试中发现的运行时 bug（CSV 导入互换、默认触发器 pattern、空状态文案）。
- [x] 清理 `README.md` 错误行并更新“开发验证”为真实证据；删除 `ui.js` 残留标记；`onClean` 调用 `destroyStudio()`；`seedDatabase` 补注释。
- [x] 亮色主题表单控件高优先级覆盖 + 计算样式对比度断言与截图（`15/16/17-light-*.png`）。
- [x] `.sql`（WeiLin 两种关联写法 / Danbooru）与 WeiLin JSON 解析、导入、去重统计、分批写入进度、增量网格。
- [x] 词库包：本地 `packs/` 清单与安装/重装/卸载、GitHub API 刷新与内置清单回退、三种镜像与失败提示、`packId` 归属（DB v2）。
- [x] 全量备份导出/导入浏览器端到端（`23-backup-restored.png`、`backup-e2e.json`）。
- [x] ≤480px 头部布局与中止文案收尾；`README.md` 空白表格与文档更新。
- [x] 第五次更新：`randomRules.js` 语义识别/内置模板/CRUD/迁移/NSFW 联动/防雷词；随机规则对话框重写（模板栏、模式、NSFW、实时汇总、双列网格、空规则兜底）；`tagAutocomplete.js` 与输入自动匹配弹窗（双栏、键盘/鼠标、中文/下划线、IME、固定词框、开关、双主题对比度）；核心单测与 49 步浏览器回归；文档与截图同步。
- [x] 第六次更新：`editorGlossary.js` 中文匹配对照栏；`wardrobe.js` + 第三主标签页「角色与衣柜」（角色预设、服装预设 8 部位、混搭合成/另存套装、标签库服饰只读映射）；`extractPrompts.js` 内置提取/风格转换；`loreDatabaseAdapter.js` 世界书 + shujuku 三层只读、智能选表/选行、长剧情列排除；`db.js` v3；`ui.js` 提取向导与预览入库；`style.css` 双主题覆盖；核心单测与 57 步浏览器回归；README/HANDOFF 与截图同步。
- [x] 第七次更新：`stIntegration.js` 统一 AI 调度层 `requestAiCompletion`（副 API 绝不回退酒馆主 LLM、可选回退开关、`onFallback` / `onPathResolved` hooks）；URL 规范化 `resolveApiEndpoints`（3 档路径模式、显式版本段、完整路径保留、404 回退并记忆）、实时预览 `formatApiEndpointsPreview`；`fetchModelList` + `normalizeModelListPayload`（Bearer、多形态、去重排序、401/404/CORS 分类）；`describeAiRoute`；`testAiConnection`；`profileManager.normalizeTranslationSettings` 旧设置迁移；`ui.js` 设置面板「全局 AI / 副 API 设置」重写（路径模式、预览、可搜索模型下拉、拉取模型、高级参数、回退开关、测试连接/测试翻译、结果行、路由徽章）与全部 AI 调用点接入、AI 弹窗路由徽章；`style.css` 双主题样式；mock OpenAI 端点 + 无 CORS 服务器；核心单测与 59 步浏览器回归（截图 `35`~`38`）；README/HANDOFF 同步。
- [x] 第八次更新：手机端防遮挡（`#cps-root` / 子弹窗 / Toast / 自动补全浮层全部 Portal 到 `document.body`，`open()` `ensureTopLayer()` 重挂 body 末尾 + `closeHostExtensionMenu()` 收起 `#extensionsMenu`，`z-index` 99990 / 99995 / 99999 `!important` + `isolation: isolate`，`<=768px` 全屏 `100vw × 100dvh` + safe-area + `overscroll-behavior: contain`，`index.js` 清理 `.cps-ac-popup`）；「全局 AI / 副 API 设置」卡片置顶为出图设置第一个面板（`aiSettingsSectionHtml()`，主标签页结构不变）；API 配置档案 `apiProfiles` / `activeApiProfileId`（`DEFAULT_API_PROFILE`、`normalizeApiProfile`、旧 `translation` 自动迁移「默认 API 配置」、保存/另存为/重命名/删除/切换、单配置与全部配置独立 `.json` 导出/导入并自动切换、全量备份兼容）；纵向 Flex 滚动列表防压扁 CSS 守卫（模型下拉 34px / 表卡片与表头 42px 等）；核心单测追加 API 配置档案段；浏览器测试 3 步新增（62/62，截图 `39`、`39b`、`40`、`41`、`42`）；README/HANDOFF 同步。
- [x] 第九次更新（2026-12-16）：出图设置分区重构（可折叠「全局服务（全档案共用）」聚合区嵌套 ComfyUI 连接与全局 AI + `#cps-global-summary` 实时摘要；「配置档案」分组说明 + 显式「保存当前档案」按钮 +「有未保存修改」小圆点 + `updatedAt` 时间戳；逐项核验切换档案时工作流 / 固定词与触发器 / 模型采样调度器 VAE CLIP / 宽高步数 CFG 种子 / LoRA 与两个兼容开关全量隔离）；提取向导滚动位置保持与 `extensionSettings.extractPrefs` 选择持久化；衣柜混搭搜索框图标内嵌修复；「角色与衣柜」3:4 画廊（角色/服装卡片、三级封面兜底、Canvas 缩略图 `thumbBlob`、保留标签库服饰只读页签）；角色详情页（资料与外观 / 角色与衣柜 / 角色图库灯箱、`boundLoras` + `autoApplyBoundLoras`）；服装详情弹窗（图库选图 / 本地上传 / 一键生成无人物纯服装预览图并自动设为封面、换种子重生成）；历史 `characterIds/outfitIds` 多角色归类、总历史按角色筛选胶囊、历史详情归类 / 设角色封面 / 设服装预览图；衣柜页底部内嵌可折叠快捷出图工作台（共享草稿、待归类角色徽章、一键生成 / 中止 / 参数摘要 / 微型预览）；IndexedDB v4；核心单测与 3 步浏览器专项测试（65/65，截图 `43`、`44`、`45`）；README/HANDOFF 同步。

- [x] 第十次更新（2026-12-16）：修复搜索框在纵向 Flex 容器中被撑成 180px 高的布局 Bug（`.cps-searchbox` 基础规则 `flex: 1 1 180px` 的 flex-basis 在 `.cps-detail-block` / `.cps-side-tools` 中变成高度，放大镜落到输入框下方并产生大块空白）；改为 `flex: 0 1 auto; height: auto`、仅在横向搜索行伸展，角色详情混搭搜索框改写为 `.cps-searchbox-row.cps-detail-mix-search` + 实时计数 `#cps-detail-outfit-count`；11i/11j 追加侧栏与角色详情搜索框布局断言及截图 `46`、`47`；当时 65/65 通过；README/HANDOFF 同步。

- [x] 第十一次更新（2026-12-16）：角色与衣柜 MOSS 联动升级与提示词预览补全——`extractPrompts.js` 新增 `MOSS_EXTRACTION_RULES` 6 条规范并仅注入 MOSS 提取系统提示词（JSON 契约不变）；`wardrobe.js` 新增 MOSS 归一化与智能拼接（`composeWardrobeWritePrompt` / `composePureOutfitPrompt` / `normalizeMoss*` / `stripOutfitWearingText` / `endsWithWearing`，外貌 + 单件 `, wearing {outfit}`、多件自然语言列举、追加自动 `, wearing ` 衔接、去重、绝不写回原 `prompt`）、纯服装平铺模板 `OUTFIT_ONLY_MOSS_TEMPLATE` 与 `buildOutfitOnlyPrompt({ promptOverride })`；`ui.js` 写入分派 MOSS 拼接、混搭区 `#cps-mix-preview` 实时预览与一键复制、服装卡片 `title` + 原地 `预览` 展开/复制、编辑服装弹窗 `#cps-outfit-pure-prompt-panel` 联动/手改优先/恢复默认、提取弹窗 `#cps-extract-prompt-entry` 显眼入口与切风格/拆分实时刷新；`style.css` 双主题高对比度样式；核心单测与第 66 步浏览器专项测试（**66/66**，截图 `48`~`52`）；README/HANDOFF 同步。

仍未完成（需要真实环境或用户参与）：

- [ ] **真实 SillyTavern 1.19.0 手机端验收（第八次更新）：** 手机浏览器/WebView 打开工作台，确认不被 `#sheld` / `#top-bar` / `#form_sheld` / 侧边抽屉 / 第三方悬浮球遮挡；软键盘弹出时 `100dvh` 与 safe-area 表现；子弹窗、下拉浮层、Toast、自动补全浮层层级与可点击性。
- [ ] **真实 SillyTavern 1.18.0 安装验收：**
  - GitHub URL 或本地目录安装（需确认 `packs/` 随仓库上传）；
  - 菜单入口、设置卡片；
  - 启用/禁用/重新启用/清理（hooks 行为）；
  - 设置跨刷新持久化到 `settings.json`（含 `packs.mirror` / `packs.customPrefix`）；
  - 真实宿主 CSS 下亮色主题弹窗表单是否还有“黑框黑字”。
- [ ] **真实词库包验收：**
  - 真实外网 `api.github.com` 刷新云端列表、`raw.githubusercontent.com` 与 `cdn.jsdelivr.net` 下载；
  - 真实 SillyTavern 扩展目录下 `packs/index.json` 与 `packs/*.sql` 可读取；
  - 自定义镜像（如有）实际可用性与跨域头。
- [ ] **真实聊天插图验收：**
  - `/api/images/upload` 真实返回值；
  - `extra.media` 消息渲染、保存、刷新后仍在；
  - 群聊场景。
- [ ] **真实 ComfyUI 验收：**
  - 真实 `/object_info`（含 rgthree Power Lora Loader 动态槽位、GGUF 节点）；
  - 真实 WS 消息时序、多任务并发进度、`/queue` 删除行为、`/view` 跨域读取；
  - 真实模型/LoRA 文件名注入后能否出图。
- [ ] 真实 LLM 的 `generateQuietPrompt` 返回格式；真实第三方副 API 的响应格式、模型列表形态、鉴权方式、限流/超时与浏览器 CORS 路径（mock 已验证请求/解析/错误分类，但真实服务未实测）。
- [ ] IndexedDB 配额不足降级分支（`QuotaExceededError`）——目前仅代码审查，未在浏览器模拟。
- [ ] 最终整理 GitHub 仓库（当前环境没有可用 `git` 命令，需要用户或环境提供 Git）；上传时不要带 `HANDOFF.md` 与 `.workbuddy-ai/`。
- [ ] 如要上架官方内容索引，补充作者真实信息、`homePage`、许可证/README 审核要求；当前 `manifest.json` 没有 `homePage`。

### 2.3 下一步具体修改点（按优先级）

**P0（已完成，保留说明）：浏览器桩 + mock ComfyUI 联调。**
脚本已落在 `D:\DSH-Workspace\.research\`（见 1.10）；复跑命令见 3.3。修改扩展代码后先跑 `node .research/cps-browser-test.mjs` 回归（要求 73/73 通过、无未捕获异常）。

**P1：进真实 SillyTavern 1.18.0 + 真实 ComfyUI 验收。**
按 2.2 的未完成清单执行；重点观察：

- `index.js` 的 `onActivate/onDisable/onClean` 在真实扩展管理器里的触发时机与 `destroyStudio()` 后的重新启用；
- `stIntegration.js` 的 `generateQuietPrompt` 真实返回格式、`/api/images/upload` 响应字段、`extra.media` 在聊天里的实际渲染；
- `comfyApi.js` 的 WS 消息与真实 ComfyUI 版本差异；
- 若真实 rgthree 槽位格式与 mock 不同，需按真实 `/object_info` 调整；
- 真实宿主 CSS 下亮色弹窗控件与 `packs/` 静态资源读取、真实外网词库包下载。

**P2：发布整理。**

- 用 Git 初始化/推送仓库，确认 `manifest.json` 在根目录且不包含 `HANDOFF.md` 与 `.research/` 联调脚本；**要上传 `packs/`**（`packs/index.json` + 两份 SQL），否则本地词库包不可用；
- 补作者真实信息、`homePage`（如需上架官方索引）；
- 视真实宿主验收结果决定是否继续打磨 2.1 第 6 条的小观察。

---

## 3. 本地启动/构建命令、依赖状态及环境变量要求

### 3.1 构建与运行方式

- **没有构建步骤。** 不需要 `npm install`、`npm run build`、Vite、Webpack、TypeScript、Tailwind。
- 扩展运行时只依赖：
  - SillyTavern 提供的 `SillyTavern.getContext()`（全局对象）；
  - 浏览器原生 DOM / ES Modules / IndexedDB / WebSocket / Fetch；
  - Font Awesome 图标类名（由酒馆页面提供，缺失时图标不显示但不影响逻辑）。
- 安装方式：
  - 把整个 `st-comfy-prompt-studio` 目录放到酒馆的 `data/<用户>/extensions/` 或 `public/scripts/extensions/third-party/` 下并刷新；
  - 或推送到 GitHub 后用酒馆扩展面板的 GitHub URL 安装（`manifest.json` 必须在仓库根目录）。
- 目标宿主最低版本：`1.18.0`（`manifest.json` 中 `minimum_client_version`）。
- 酒馆不需要重启；安装/改动后刷新页面。
- 本地调试 JS 时，Node 仅用于语法/逻辑测试，不是扩展运行依赖。

### 3.2 ComfyUI 启动

```powershell
# 本机默认方式
python main.py --enable-cors-header "*"

# 允许局域网访问时
python main.py --listen 0.0.0.0 --enable-cors-header "*"
```

或只放行酒馆来源（更安全）：

```powershell
python main.py --enable-cors-header "http://127.0.0.1:8000"
```

扩展设置里的 API 地址默认 `http://127.0.0.1:8188`。  
如果酒馆与 ComfyUI 不同源，**CORS 参数必须加**，否则刷新模型和读取图片都会出现 `Failed to fetch`。WebSocket 失败时扩展会降级到 `/history` 轮询。

### 3.3 当前开发/测试命令（在 `D:\DSH-Workspace` 下执行）

```powershell
# 单文件语法检查（逐个执行）
node --check st-comfy-prompt-studio/index.js
node --check st-comfy-prompt-studio/src/comfyApi.js
# ...其余 src/*.js 同理

# 纯逻辑单测（依赖 .research 下的测试脚本）
node .research/cps-core.test.mjs

# manifest 校验（TavernWeave 随包校验器）
node "C:\Users\vv\.dsh\profiles\desktop\node_modules\liarmttt-tavernweave-dsh\skills\sillytavern-extension-dev\scripts\validate-extension-manifest.mjs" --root "D:\DSH-Workspace\st-comfy-prompt-studio"

# UI 方法与标记静态扫描（分析脚本，不属于发布物）
node .research/check-ui-methods.mjs

# 浏览器联调：启动桩页面(18080) + mock ComfyUI(18188) + mock OpenAI 兼容端点(18080) + 无 CORS 服务器(18189) + headless Chrome，跑 73 步 UI 测试
# 需要 Node 22+（全局 WebSocket）与本机 Chrome/Edge；可用环境变量 CHROME_PATH 指定浏览器
node .research/cps-browser-test.mjs

# 只启动服务，手动打开 http://127.0.0.1:18080/cps-harness.html 调试
node .research/cps-harness-server.mjs
```

注意：

- 当前测试/联调脚本都在工作区 `.research/`，不会随扩展仓库发布；
- `.research/` 里还留有 ST 1.18.0 源码快照与本次测试文件，仅作开发参考；
- 浏览器测试会在 `.research/shots/` 生成截图与 `backup-e2e.json`；`.research/.chrome-profile-*` 为临时 Chrome 配置目录，脚本结束会清理；
- 词库包远程/镜像步骤通过 CDP `Fetch` 域拦截 `https://api.github.com/*`、`https://raw.githubusercontent.com/*`、`https://cdn.jsdelivr.net/*`，全程离线；自定义镜像走 `.research/cps-harness-server.mjs` 的 `/__mock/weilin/*`（`/fail` 前缀返回 502）；
- 全局 AI / 副 API 步骤全程离线：mock OpenAI 兼容端点挂在 `http://127.0.0.1:18080`（同时提供 `/v1/models`、`/models`、`/v1/chat/completions`、`/chat/completions`，用 `/__harness/openai/config` 切换 `mode: 'v1' | 'none' | 'any'`、`failAuth`、`delayMs`、`modelsShape`，`/__harness/openai/log` 读取请求日志）；跨域错误用无 CORS 响应头的 `http://127.0.0.1:18189` 触发；这些失败步骤会在浏览器 `console.error` 里留下 `[CPS] 测试连接失败` / `[CPS] 测试翻译失败` / `[CPS] 拉取模型失败`，最后一步已按预期过滤；
- 没有 `npm start`：扩展本身零构建，联调服务用上面的 `node` 命令直接启动。

### 3.4 依赖与环境变量

| 项 | 状态 |
| --- | --- |
| Node.js | 本机实测 `v22.23.4`（仅开发/测试用；浏览器联调脚本需要全局 `fetch` 与 `WebSocket`，Node 22+） |
| npm / pnpm | 项目不需要，也没有 `package.json` / lockfile |
| Git | 当前 PATH 中 **不可用**（`git --version` 曾报找不到命令） |
| 浏览器 | Chrome 与 Edge 已安装；`cps-browser-test.mjs` 已用 headless Chrome 跑通 73 步（可用 `CHROME_PATH` 覆盖） |
| 运行环境 | SillyTavern 1.18.0+、可访问的 ComfyUI 服务器、浏览器 |
| 可选 LLM | 酒馆当前 LLM；或用户自填 OpenAI 兼容副 API（Base URL / Key / 模型名，可自动拉取模型列表） |
| 扩展必需环境变量 | **没有** |
| ComfyUI 可选环境变量/启动参数 | 非必须；跨域需要 `--enable-cors-header "*"`。不要依赖任何固定 API Key 环境变量。 |
| 副 API Key | 在扩展设置中明文写入酒馆 `settings.json`，也在导出的全量备份中；不是环境变量 |
| 测试环境 | `.research/` 联调：静态桩页面与 mock OpenAI 端点 `127.0.0.1:18080`、mock ComfyUI `127.0.0.1:18188`、无 CORS 服务器 `127.0.0.1:18189`（均绑定 127.0.0.1） |

---

## 4. 已踩过的坑、不可改动的核心接口或架构约定

### 4.1 已踩过的坑（或已确认容易踩的坑）

1. **SillyTavern 是活宿主，API 版本会漂。**
   - `generateQuietPrompt` 必须用对象参数（`{ quietPrompt, quietName, skipWIAN, responseLength, ... }`）；旧的位置参数只作兼容；
   - 插图消息按 1.18.0 的 `extra.media` 形态写，不是 `<img>` 字符串；
   - 因此 `manifest.json` 最低版本设为 `1.18.0`，并声明 `hooks`。不要降版本后仍假装 hooks/媒体消息可用。
2. **不要直接 import 酒馆内部模块。**
   - 只用 `SillyTavern.getContext()` 和浏览器全局能力；宿主内部重构会直接打断相对导入。
3. **空库启动是用户明确要求。**
   - 用户说“不用默认标签库和工作流，我自己导入”。
   - 已删除 `defaultData.js` 里的默认标签库、默认分类、默认工作流、默认编辑预设；
   - `profileManager` 初始 `workflows: {}`、`profile.workflowId: ''`；
   - `ui.js` 启动时不再调用 `seedDatabase()`，只打开空库；
   - `createWorkflow()` 在没有 JSON 时会直接抛错，引导使用「导入 API JSON」；
   - **不要重新加回任何自动种子或示例工作流**，否则违反用户目标。
4. **默认集合不能被 `mergeDefaults` 重新灌回。**
   - 之前修过：`initSettings` 对已有的 `profiles` / `workflows` / `fixedPresets` / `sizePresets` 非空集合必须保留用户集合，只合并各项内部字段；否则用户删掉的默认项会再次出现。
   - 固定词和默认档案仍存在；标签库/工作流不存在默认项。
5. **ComfyUI CORS 不是可绕过的问题。**
   - 浏览器直连必须给 ComfyUI 加 `--enable-cors-header "*"`；
   - 报错时给出明确 hint；不要让助手怀疑代码逻辑而不提示 CORS。
6. **WebSocket 进度不能作为唯一完成依据。**
   - 不同 ComfyUI 版本进度消息可能没有 `prompt_id`；当前实现用每个任务独立 WS + 始终并行轮询 `/history`。
   - 修改时保留轮询兜底，否则旧版本会假死。
7. **并发队列与中止是两件事。**
   - 中止时先清前端等待队列、删除已提交但仍在排队 prompt、再 `POST /interrupt`，然后取消前端活动任务；
   - `/interrupt` 只停当前正在执行的图；仅靠它不能停掉已经提交到 ComfyUI 队列的其它任务。
8. **LoRA 不能“节点 + 提示词”双份注入。**
   - `%loras%` 只处理未被节点消费的 LoRA；
   - 工作流有节点时优先节点；节点不够才按开关回退到提示词；
   - 节点不够、回退关闭且没有 `%loras%` 时直接报错，避免静默丢失。
9. **提示词禁用状态写入文本格式。**
   - 用 `(tag:0)` 持久化禁用，不另设隐藏状态；所以文本编辑框和胶囊视图能双向同步；
   - 组装最终提示词时过滤掉权重 0 的 Tag。
10. **DualCLIPLoader 的一个占位符限制。**
    - `%clip%` 只能填一个字段；两个不同 CLIP 文件名必须手写。不要为了“自动填”把两个字段填成同一个文件。
11. **历史图片 Blob 与备份体积。**
    - 历史图片在 IndexedDB 中以 Blob 存；导出全量备份转 Base64，可能很大；
    - IndexedDB 配额不足时保留参数、丢弃图片并提示；备份可以选择不含历史/图片。
12. **Token 数是估算。** 不能把它当作具体模型 CLIP tokenizer 的精确值。
13. **`ui.js` 里的 debounce 属性不是缺失方法。**
    - 静态扫描会把 `this.saveDraftDebounced` / `this.refreshCapsulesDebounced` / `this.validateWorkflowDebounced` 报成缺失；它们在构造函数里通过 `debounce()` 注入。不要为这个“修”出问题。
14. **先浏览器验证再动大重构。**
    - `ui.js` 约 12000 行；现在已有 `.research/` 浏览器联调基线（73 步），改 `ui.js` 后先跑 `node .research/cps-browser-test.mjs` 回归，再考虑拆文件/重构。
15. **README 曾有过期/错误描述（已修，别再回退）。**
    - 原第 301 行曾声称做过 mock 联调（当时并未做）、第 254 行有 `gateway?` 占位行、第 300 行“单测会在交付前运行”措辞过期；本轮已按真实结果重写。今后 README 的「开发验证」只写实际跑过的命令与结果，mock/桩结果必须与真实酒馆验收分开表述。
16. **无表头 CSV / 文本导入必须按 CJK 判定中英文侧。**
    - `importTagsFromText()` 会把含逗号的文本识别为 CSV；无表头分支若直接 `en=cells[0]`，粘贴 `中文,english_tag` 会把中文存成英文 Tag。已改为“首列 CJK 且次列非 CJK 时交换”，改这里要保留该行为并跑浏览器测试的批量导入步骤。
17. **触发器 `contains` 模式的关键词分隔符是 `|`（或换行），不是逗号。**
    - `defaultData.js` 默认示例规则曾写成 `'rain, 雨'` 导致永不命中，已改 `'rain|雨'`；新增默认规则/示例时注意。
18. **`onClean()` 必须先销毁 UI 实例再清数据。**
    - 顺序：`removeEntryPoints()` → `destroyStudio()` → `wipeDatabase()` → `closeDatabase()` → `clearSettings()` → `saveSettingsDebounced()`。浏览器测试最后一步会断言 `#cps-root` 已被移除。
19. **亮色主题高优先级选择器必须写 `html body.cps-light-theme …`。**
    - `.cps-light-theme` 加在 `document.body` 上（`applyTheme()` 同时切换 root 的 `.cps-theme-light`）；写成 `html body .cps-light-theme .cps-dialog-overlay` 会要求 body 之下还有一个带该类的元素，永远不匹配，弹窗会回退到宿主暗色控件。
    - `.cps-overlay.cps-theme-light …` 只覆盖工作台内部（root 是 `.cps-overlay`），dialog / modal / toast 挂在 `body` 上，必须靠 `body.cps-light-theme` 前缀。改这段 CSS 后跑浏览器测试的亮色对比度步骤（`15/16/17-light-*.png`）。
20. **词库包不改变“空库启动”。**
    - `packs/` 只是静态清单 + SQL 文件；任何 boot 路径都不得读取并写入标签库。只有用户在「词库包 / 可选下载」点「安装」才调用 `importTagsFromText()`。
    - 本地文件优先：`mergePackLists` 按 basename 让 `packs/` 同名文件覆盖远程条目；`fetchPackText` 对本地包只读 `PACKS_BASE_URL`，不访问网络。
21. **`.sql` 解析不要只认一种关联方式。**
    - `tags_2025_03_31.sql` 用数字 `group_id` / `subgroup_id`（`p_uuid` 是分类自身 id、`g_uuid` 是子类自身 id）；`weilin_NSFW词库_2025_04_01_001.sql` 没有数字 id，`tag_subgroups.p_uuid` 指父分类、`g_uuid` 是子类自身 id、`tag_tags.g_uuid` 指子类。`interpretTables()` 需要与 INSERT 顺序无关地解析两种写法。
    - 解析后仍要在导入阶段做 CJK 校验与 en/zh 交换保护，避免把中文写入 `en`。
22. **大词库必须分批写入。**
    - `bulkPutChunked()` 每批 400 条（分类 200）独立事务，并在批次间 `setTimeout(0)` 让出事件循环，`onProgress` 驱动进度条；不要改回单个大事务或逐条写入。
23. **IndexedDB 升级只做加法。**
    - v1 → v2 只在 `onupgradeneeded` 里为已有 `tags` / `categories` 补建 `packId` 索引（通过 `upgradeTx.objectStore(name)` 判断 `indexNames`），不删数据、不改 store 名；旧标签没有 `packId`，卸载词库包不会动它们。
24. **测试驱动自身的坑（`.research/cps-browser-test.mjs`）。**
    - `toastLog` 按 toast 元素（`WeakSet`）记录，不能按文本去重，否则「重新安装」「自定义镜像安装」这类重复文案不会被再次记录；
    - 注入页面的正则（如 `rgba?(...)`）写在模板字符串里要多退一层转义，否则 `parse()` 返回 null；
    - 等待异步状态文案要等最终文案（如「已从 GitHub 获取」），不要等中间态子串（如「GitHub API」）；
    - 词库包断言的数量依赖此前已导入的 21 条标签（3632/293/9、145/16/1、921/1078/1、最终 3653 标签 / 14 分类），改动前面步骤的导入内容后要同步重算；
    - 随机规则两个新步骤会临时注入 3008 条测试标签（合计 6661 标签 / 17 分类），自动匹配步骤结束时必须清理这些测试标签与分类并断言回到 3653 标签 / 14 分类 / 索引 3653，否则后续 `生命周期` 步骤的 3653 断言会连锁失败；
    - `promptDialog`/`confirmDialog` 是嵌套 modal，关闭后 overlay 延迟约 120ms 才移除；操作后要等回到随机规则对话框（`__t.lastDialog().querySelector("#cps-rr-template-select")`）再继续，且 Node 侧断言页面状态必须包在 `evaluate(...)` 字符串里（不能直接引用 `__t`）；
    - 自动匹配有 80ms 防抖，`setEditorText()` 后旧的弹窗状态可能仍在；测试里先调用 `ComfyPromptStudio.app.closeAutocomplete()` 并等首行文本等于期望值再断言。
25. **顶栏忙碌指示器的动画只能由 `.is-loading` 驱动。**
    - `#cps-busy-chip` 不要写死 `fa-spin`，也不要用 `display: inline-flex` 覆盖 `[hidden]`；当前基础 `display:none`、`.cps-busy-chip[hidden] { display:none !important }`、`.cps-busy-chip.is-loading { display:inline-flex }`、`.cps-busy-chip.is-loading i { animation: cps-busy-spin … }`，并由 `setBusy()` / `updateBusyIndicator()` 统一更新 `hidden`/`.is-loading`/`aria-busy`/`title`/文案；
    - 所有异步流程必须用 `withBusy()` 或 `try...finally` 成对调用 `setBusy(true/false)`，不要在 `catch` 与 `finally` 里重复调用（否则 `busyCount` 会多减）；新增异步入口时在浏览器测试里断言任务结束后 `busyCount === 0` 且图标 `animationName === 'none'`。
26. **可视化检查器下拉/占位符的约定。**
    - `openWorkflowVisualizer(workflow, { title, onApply, onNotify, capabilities })`：`capabilities` 保持可选，缺省时按空列表处理，不能抛错；`ui.js` 通过 `this.capabilities()` 传入缓存；
    - 资产下拉已改用 `src/combobox.js` 的可搜索下拉（第十三次更新：`comboControlHtml({ ..., source: 'viz' })` + body 挂载 `#cps-combo-popover`，保留手输能力），不再使用 `input + datalist`（原生 `<datalist>` 在移动端 Chrome 不可靠）；选项列表来自 `ui.js` 的 `comboListFor()`，其中 `source === 'viz'` 时取 `getVisualizerCapabilities()`（当前可视化实例打开时的 `capabilities` 快照），不要退回读取全局缓存；模型字段（`ckpt_name`/`unet_name`）显示、编辑、写回 JSON 前都调用 `stripModelPrefix()`，缓存列表里的 `Checkpoint: `/`UNet: ` 前缀只用于设置页的模型下拉；
    - 每个字段容器必须有 `data-field="<key>"`（包括 rgthree 槽位）；快捷按钮用 `data-viz-set` / `data-viz-append` / `data-viz-restore`，数值字段占位符按字符串存储，恢复数字时保持 `number`；「恢复原值」依赖打开时的 `initialInputs` 快照，不要改成实时读取当前值；
    - 新增控件样式在 `style.css` 使用 `--cps-*` 变量，亮色下会被 `html body.cps-light-theme .cps-modal-overlay input/textarea/select` 高优先级规则覆盖；改样式后跑亮色对比度步骤（含 `input` / `.cps-viz-quick-btn:not(:disabled)` / `.cps-viz-asset-tag` / `.cps-viz-field-hint`）。
27. **随机规则模板与分类语义的约定（第五次更新）。**
    - 分类语义必须动态识别真实分类名与标签数，不写死分类 ID；`BULK_NAME_RE = /(danbooru|全量|总库)/i` 与单分类标签数 `> 3000` 都判为 `bulk`，默认抽取数量 0 并排在网格末尾；
    - `NSFW_NAME_RE = /(nsfw|r-?18|r18|成人|色情|18\+)/i` 判为 `nsfw`；NSFW 关闭时 `prepareRandomRules()` 与 `randomPickTags()` 双重剥离/跳过，开启时由 `buildNsfwCategories()` 分配 1~2 个；
    - 模板结构必须保持 `version: 2` 且 `templates[].categories` 为 `{ [categoryId]: { count, mandatory } }`；`normalizeRandomRules()` 必须兼容旧 `{ categories, mandatory, exclude }` 并迁移为 `legacy_custom`，不得丢弃用户旧规则；
    - 只有 `customized === true` 的内置模板才保留用户修改，其余内置模板在打开对话框/随机时按当前真实分类重新智能计算；切换模板立即生效并持久化；
    - 空规则点「一键随机Tag」时走「日常人像」智能匹配兜底并 Toast 提示，不能静默失败；替换模式用 `picked.map(createTag)` 覆盖编辑区，追加模式传 `avoidTags` 跳过已有标签。
28. **输入自动匹配的性能与交互约定（第五次更新）。**
    - 严禁按键查 IndexedDB；检索只用 `this.tagIndex`（`rebuildTagIndex()` 仅在 boot / `reloadLibrary()` / 导入备份后重建，增删改标签与安装/卸载词库包走 `reloadLibrary()` 路径），`input` 80ms 防抖，单次最多渲染 40 条；
    - `analyzeCompletion()` 按 `,`、`，`、`\r`、`\n` 切词段并剥离前导 `([{`；`applyCompletion()` 只替换当前词段、后方不是 `,`/`，`/换行/`)`/`]`/`}` 时补 `, `，不得破坏用户括号结构与其它词段；
    - 弹窗挂在 `this.root` 内的 `#cps-ac-popup`（fixed 定位 + 镜像 div 测量光标位置），双栏 `.cps-ac-en`/`.cps-ac-zh`，高亮 `.is-active`；亮色下必须靠 `.cps-overlay.cps-theme-light .cps-ac-row.is-active` 覆盖保证对比度 ≥ 4.5；
    - 编辑区上屏必须同步 `editorTags`/`editorText`/胶囊/Token/草稿；固定词框上屏走 `applyDataBinding(target)` 并持久化；`ui.autoMatch === false` 时不弹且 `Escape`/`×`/外部点击关闭不得关闭工作台；IME 组合期间（`isComposing`/`compositionstart`）忽略按键与触发。
29. **全局 AI 调度的路由约定（第七次更新）。**
   - **新增任何 AI 功能必须调用 `requestAiCompletion()`，不要在 `ui.js` 里直接调 `generateWithSTLLM` / `generateQuietPrompt` / `fetch(chat/completions)`**；`src/*.js` 中只有 `stIntegration.js` 内部允许调用宿主 LLM；
   - `provider === 'api'` 时**绝不静默回退**酒馆主 LLM；只有 `cfg.fallbackToLLM === true` 且调用方 `allowFallback !== false` 时才回退，并且必须经过 `hooks.onFallback` 弹出 Toast 告知用户；`testAiConnection` 固定 `allowFallback: false`；
   - 所有 AI 弹窗（AI 辅助组词 / 提取向导 / 风格转换）顶部必须有 `.cps-ai-route-row` 路由徽章，动态更新用 `this.updateAiRouteBadges()`；弹窗打开时用 `this.aiHooks()` 传入 `onFallback` / `onPathResolved`；
   - `openAiDialog` 只在 `route.provider === 'llm' && !features.hasQuietPrompt` 时阻止运行，不要因为宿主没有 `generateQuietPrompt` 就拦掉副 API 模式；
   - 提取类请求 `maxTokens` 至少 2048（`Math.max(2048, Number(cfg.maxTokens) || 2048)`），防止长 JSON 被截断；`generateWithConfiguredLLM` 仍保留为兼容包装，内部委托 `requestAiCompletion`。
30. **副 API URL / 模型列表 / 测试驱动的约定（第七次更新）。**
   - URL 规范化只认两种拼接（`none` / `v1`），显式版本段（`/v1`、`/v1beta`、`/v2` 等）与完整路径（末尾 `/chat/completions` 或 `/models`）必须保留并推导同级接口，不得重复拼 `/v1`；自动探测 `404`/`path-not-found` 才回退下一候选，401/403 不回退（直接报 Key 无效）；
   - 自动探测成功记住的规则存在 `translation.apiPathStyle`（`'none' | 'v1' | ''`），只在 `mode === 'auto'` 且命中规则与已记住不同时通过 `hooks.onPathResolved` 写回；用户切换 `pathMode` 时清空 `apiPathStyle` 重新探测；
   - 拉取模型必须带 `Authorization: Bearer <key>`（有 Key 时）、解析多形态并去重排序后写回 `translation.models` / `modelsFetchedAt`；模型输入框保持可手动输入（`role="combobox"` + 自绘 `.cps-combo-menu`，不是 `select`/`datalist`）；
   - 拉取模型 / 测试连接 / 测试翻译按钮的加载态必须在 `try...finally` 中复位（`updateAiModelsButton()` / `updateAiTestButtons()`），并在浏览器测试里断言失败后按钮不 disabled、无 `cps-spin`；
   - 测试驱动：mock OpenAI 端点在 18080，`servers.openai.mode` 控制 `/v1` 与无 `/v1` 路径是否 404；`servers.openai.log` 记录每次请求（含 `auth`/`model`/`temperature`/`max_tokens`/`messages`）；跨域错误用 `servers.corsLessUrl`（18189，无 CORS 头）；`__t.set()` 同时触发 `input` 与 `change`，设置 `provider` / `pathMode` 后要等一帧再读预览/可见性；这些失败步骤的 `console.error` 已在最后一步按预期前缀过滤，新增失败步骤时记得同步 `intentional` 与 `unexpected` 正则。

31. **顶层 Portal 与移动端防遮挡约定（第八次更新）。**
   - `#cps-root` 必须直接挂在 `document.body` 下，绝不嵌套进 `#sheld`、`#extensions_settings` 或任何可能形成局部 Stacking Context / `transform` / `overflow` 的宿主容器；`open()` 必须调用 `ensureTopLayer()` 把 root 重新 `appendChild` 到 `document.body` 末尾并收起宿主 `#extensionsMenu`（否则 ST 1.19 移动端 `#sheld` / `#top-bar` 会盖住工作台，且扩展菜单浮层会压在其上）；
   - 二级弹窗 `.cps-dialog-overlay` / `.cps-modal-overlay`、Toast `.cps-toast-stack`、自动补全 `.cps-ac-popup`、模型下拉 `.cps-combo-menu` 均由 `uiKit` / `ensureAutocompletePopup()` 直接 `document.body.appendChild(...)`，不要挂回 `#cps-root` 内部；`index.js` 的 `removeEntryPoints()` 需一并移除 `.cps-toast-stack` 与 `.cps-ac-popup`；
   - 层级常量：`#cps-root.cps-overlay` / `.cps-overlay` `z-index: 99990 !important; isolation: isolate; position: fixed; inset: 0;`；二级弹窗 `99995 !important`；Toast / 自动补全 / 模型下拉 `99999 !important`；不要随意降低或去掉 `!important`（宿主 1.19 移动端有 30000+ 层级与内联样式）；
   - `<= 768px` 视口：`#cps-root.cps-overlay` 与 `.cps-shell` 必须 `position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh;`（`vh` 在前兜底）、`padding-top/bottom: env(safe-area-inset-*)`、`overscroll-behavior: contain`；子弹窗 / 可视化同样 `100dvh` + safe-area；
   - `.cps-ac-popup` 在 `body` 下不再有 `.cps-overlay.cps-theme-light` 祖先，亮色变量与活动行高亮必须由 `body.cps-light-theme .cps-ac-popup …` 提供，`color-scheme` 需同时声明 `.cps-ac-popup`（dark）与 `.cps-light-theme .cps-ac-popup`（light）；
   - 测试驱动：桩页面本身没有 `#sheld`，移动端遮挡步骤是动态插入 `#sheld` / `#top-bar` / `#host-decoy` / `#extensionsMenu` 并故意把 `#cps-root` append 进 `#sheld` 再点菜单入口，断言 `root.parentNode === document.body`、`body.lastElementChild === root`、`elementFromPoint` 命中 root / dialog、`#extensionsMenu` `display === 'none'`。
32. **纵向 Flex 滚动列表防压扁约定（第八次更新）。**
   - 根因：`display: flex; flex-direction: column; overflow-y: auto` 的滚动容器内直接子项默认 `flex-shrink: 1`，子项多到超出高度时会被压缩到内容最小高度以下（模型下拉几十项被压成细横条、19 张表卡片被压成细线）；子项若又设了固定 `height` 或 `min-height: 0` / `overflow: hidden` 会更严重；
   - 约定：所有 `overflow-y: auto` / `max-height` 的纵向 Flex 滚动容器，其直接子项必须 `flex: 0 0 auto; flex-shrink: 0;` 并给明确 `min-height`（模型选项 `34px`、数据库表格卡片与表头 `42px`、自动匹配行 `30px`、勾选行 `38px`、行项 `28px`、预设项 `40px`、词库包/服装卡片 `44px`、迷你服装/角色推荐/触发器分别 `40/26/38px`）+ `line-height` + `padding` + `box-sizing: border-box`；或改用 `display: grid; align-content: start; grid-auto-rows: max-content;` / `display: block`；
   - 新列表样式必须追加到 `style.css` 末尾的「滚动列表防压扁守卫」区，并用 `html body .cps-overlay …` / `html body .cps-dialog-overlay …` 前缀 + `!important` 提高优先级，防止宿主 `.cps-*` 或全局 `li/div/button` 规则覆盖；`.cps-dialog-body > *`、`.cps-viz-inspector > *`、`.cps-wardrobe-scroll > *` 需 `flex-shrink: 0`；滚动容器统一 `overscroll-behavior: contain`；
    - 回归断言：36 模型下拉每项 `getBoundingClientRect().height >= 32` 且 `menu.scrollHeight > menu.clientHeight`；19 张 shujuku 表每张卡片 / 表头 `>= 36px` 且列表可滚动、展开行后卡片 `>= 60px`、行 `>= 24px`。

33. **`node --check` 对 ESM 的假阴性（第九次更新）。**
    - 对含 `import` 的 `.js` 直接 `node --check file.js` 可能按 CJS 预检而漏报语法错误（本次 `src/ui.js` 有 `SyntaxError: Unexpected token '{'` 仍返回 OK）；校验时必须先复制为 `.mjs` 再 `node --check /tmp/chk.mjs`，或统一用 `for f in index.js src/*.js; do cp "$f" /tmp/chk.mjs; node --check /tmp/chk.mjs || echo FAIL $f; done`；
    - 浏览器测试启动阶段 `harness stub activated` 超时，优先在 diag 中查看 `window.__harness.errors` 的 `boot` 记录（测试第 0 步已带 `boot diag`），常见原因就是 `ui.js` 语法错误或模块顶层抛错。

34. **类方法重复定义会静默覆盖（第九次更新）。**
    - 重构大方法时若旧定义残留在新定义之后，JS 类允许重复方法名且后者覆盖前者，新逻辑完全不生效且 `node --check` 不报错；改 `openOutfitDialog` / `openHistory` 等大方法后先 `grep -n "方法名("` 确认只有一个定义，并跑浏览器断言验证新 DOM。

35. **亮色主题深色叠层与徽章对比度（第九次更新）。**
    - `.cps-gallery-overlay` 这类深色渐变信息栏必须同时设置不透明/半透明的 `background-color`（如 `rgba(8, 11, 16, 0.72)`）再叠加渐变，否则测试的 `effectiveBg`（向上找第一个 `alpha > 0.5` 的背景）会穿透到浅色卡片底，白字对比度不达标；
    - 亮色主题已有的 `.cps-badge-gender` / `.cps-badge-style` / `.cps-badge-part` 深色字规则会覆盖到深色叠层上，必须在 `html body .cps-overlay.cps-theme-light .cps-gallery-overlay …` 与 `html body.cps-light-theme .cps-dialog-overlay .cps-gallery-overlay …` 下强制白字 + 半透明白底。

36. **嵌套设置分区与滚动命中测试（第九次更新）。**
    - 全局服务区把 `connection` 与 `ai` 嵌套进 `global-services`，`querySelectorAll('.cps-settings-section')` 会同时返回嵌套项，顺序断言用 `ids[0] === 'global-services'`、`ids.indexOf('profile') > ids.indexOf('ai')`，不要断言 `ids[1] === 'profile'`；
    - 位于设置滚动容器下方的下拉/浮层做 `elementFromPoint` 命中测试前，先 `scrollIntoView({ block: 'center' })` 让触发元素进入视口；
    - 测试里直接用 `profileManager` 模块函数创建档案/固定词/工作流不会刷新设置页 DOM，需要随后调用 `app.renderSettings({ preserveScroll: true })` 才能通过 `#cps-profile-select` 切换。

37. **全局摘要文案格式（第九次更新）。**
    - `#cps-global-summary` 由 `globalServiceSummary()` 生成：`ComfyUI 已连 · N模型 | 副 API 就绪`（或 `副 API 未配置` / `酒馆 LLM 就绪`，连接失败为 `ComfyUI 连接异常`）；测试正则需允许 ` · N模型` 可选段，摘要随 `updateConnectionStatusUI()` / `updateAiRouteBadges()` / `renderSettings()` 刷新。

38. **提取向导偏好键与滚动保持（第九次更新）。**
    - 偏好以表名（`selectedTables`）与 `表名::行号`（`uncheckedRows`）为键，不要用表格索引；`renderExtractTableList` / `renderExtractWorldList` 内部自行保存恢复各自 `scrollTop`，整弹窗重绘走 `captureExtractScroll` / `restoreExtractScroll`；
    - 只有首次无偏好记录或用户点「智能预选」（`shujuku-reselect`）才调用 `selectTablesSmart` 并清空 `uncheckedRows`；其他路径一律以 `applyShujukuPrefs` 恢复结果为准。

39. **搜索框 flex-basis 在纵向 Flex 容器里变成高度（第十次更新）。**
    - `.cps-searchbox` 基础规则**禁止**写 `flex: 1 1 180px`：当它是 `display:flex; flex-direction:column` 容器的直接子项（`.cps-detail-block` 角色详情混搭区、`.cps-side-tools` 侧栏提示词预设）时，flex-basis 作用在主轴（高度）上，搜索框容器被撑成 180px 高，`<input>` 停在顶部，绝对定位 `top:50%` 的放大镜落到 90px 处（看起来跑到输入框下方），并给下方卡片造成约 140px 空白；
    - 基础规则必须为 `position: relative; display: block; flex: 0 1 auto; min-width: 0; min-height: 0; height: auto;`，仅在横向搜索行里伸展：`.cps-library-searchbar > .cps-searchbox`、`.cps-extract-row > .cps-searchbox`、`.cps-searchbox-row > .cps-searchbox`（角色详情混搭搜索行 `.cps-detail-mix-search` 与服装预设 `.cps-wardrobe-search-row` 同结构）；
    - 纵向容器子项加 `flex: 0 0 auto; align-self: stretch; width: 100%; max-width: none; height: auto`；新增搜索框一律放进横向 `.cps-searchbox-row`（左侧搜索框 + 右侧计数/按钮），不要在纵向 `.cps-detail-block` / `.cps-side-tools` 里直接塞 `.cps-searchbox`。

40. **MOSS 写入会归一化首词大小写，测试里的 token 比对不能区分大小写（第十一次更新）。**
    - `normalizeMossSegment()` 会把服装/外貌段首非专名的大写 `A ` / `An ` / `The ` 转小写（`A slender young woman...` → `a slender young woman...`），因此旧的 `guToken`（如 `Aslend`）在编辑区/快捷工作台里会变成小写；断言同步用 `toLowerCase()` 比对；
    - 归一化只作用于拼接/写入结果，**不要**回写 `characters.appearance` / `outfits.prompt` 原字段（数据库里仍保留原始大小写与标点，方便用户查看和旧数据兼容）。

41. **`character-select` 会清空 `mixOutfitIds`（第十一次更新）。**
    - 进入角色详情时 `handleAction('character-select')` 主动 `mixOutfitIds.clear()`（避免上一页的勾选串到新角色），同时重置 `mixPreviewCollapsed` / `mixPreviewForcedOpen`；浏览器测试里不要在服装预设页勾选后期望自动带入角色详情，应在详情衣柜内重新勾选。

42. **角色详情插入折叠态 `#cps-mix-preview` 会改变搜索行到网格的间距（第十一次更新）。**
    - 角色详情 `#cps-outfit-search` 所在 `.cps-searchbox-row` 之后紧跟 `#cps-mix-preview`（未选时折叠条高度约 30–40px），再到 `#cps-outfit-closet-list`；11j 的布局断言改为校验「搜索行下一个兄弟就是 `#cps-mix-preview`、行到预览条间距 ≤ 14、预览条高度 ≤ 46、行到网格总间距 ≤ 72」，仍保证紧凑无大片空白；若再往两者之间插元素需同步调整该断言。

43. **MOSS 写入时绑定 LoRA 触发词会追加在末尾（第十一次更新）。**
    - `writeMixedOutfitsFlow` / `writeCharacterRecommended` 在角色 `autoApplyBoundLoras` 开启时会把 `triggerWords` 以 `, trigger` 追加到写入文本末尾（如 `…skirt, testtrigger`），预览面板只显示「外貌 + 服装」部分（不含触发词）；测试期望值需按 `autoLora && trigger` 拼接。

44. **亮色主题 `--cps-muted` 在浅底上对比度只有 4.11（第十一次更新）。**
    - 亮色变量 `--cps-muted: #687284` 在 `--cps-panel-2: #f0ece2` 上仅 4.112，未达 4.5；新增的预览说明 `.cps-prompt-preview-note` / `.cps-prompt-preview-empty` / `.cps-prompt-preview-toggle .cps-meta` / `.cps-outfit-pure-prompt-body .cps-meta` / `.cps-extract-prompt-entry .cps-meta` 必须在 `html body .cps-overlay.cps-theme-light …` 与 `html body.cps-light-theme .cps-dialog-overlay …` 双前缀下覆盖为 `#3a4352`；新增任何次级说明文字都要一并检查亮色对比度。

45. **同页不要给外层容器与内部控件用同一个 id（第十一次更新）。**
    - 编辑服装弹窗的纯服装提示词区最初外层 div 与内部 `<textarea>` 都叫 `#cps-outfit-pure-prompt`，导致 `querySelector('#cps-outfit-pure-prompt').value` 取到外层 div（`undefined`）；已把外层改为 `#cps-outfit-pure-prompt-panel`，textarea 保持 `#cps-outfit-pure-prompt`。

46. **纵向 Flex 子项不要再写 `flex: 1 1 <像素值>`（第十三次更新）。**
    - 与第十次 `.cps-searchbox` 同类坑：`@media (max-width: 480px)` 下 `.cps-ai-url-row` 为 `flex-direction: column`，子项 `.cps-field-grow { flex: 1 1 320px }` 的 `flex-basis` 被当作高度，把「副 API 地址」字段撑到 320px，预览行下方出现约 200px 空白；已改为 `flex: 0 0 auto`（并补 `.cps-field > .cps-style-options-4 { flex: 0 0 auto }`）。今后在纵向 Flex 容器内新增子项，横向伸缩一律只写 `flex: 0 0 auto` / `flex: 0 1 auto` 并用 `width` 控制宽度；改移动端设置间距后跑第 68 步的 `preview-to-path-mode gap <= 40px` 断言（实测 12px）。

47. **自定义下拉（`src/combobox.js`）的移动端时序与焦点约定（第十三次更新）。**
    - 原生 `<datalist>` 在移动端不可靠且输入框已有值时只匹配当前值，已全面替换为 `#cps-combo-popover`（挂 `document.body`，`z-index: 99999 !important`）；不要把它挂回 `#cps-root` 或卡片内部，否则会被 `overflow: hidden` 裁切；
    - 选中必须在 `pointerdown` 阶段 `preventDefault()` 后执行（`onPopoverPointerDown`），`click` 仅作 500ms 去重兜底；不要改成只监听 `click`，移动端会先触发输入框 blur → `focusout` 把列表关掉导致点不中；
    - 首次打开（`focusin` / 点击输入框 / 点击箭头）必须 `open(input, { filter: false })` 展示全部候选并高亮当前值，只有真实 `input` 事件才置 `filtering = true`；不要用输入框当前值预先过滤；
    - `toggleFor()` / `clearFor()` / `select()` 内调用 `focus()` 时用 `suppressFocusOpen` 抑制重开；`lastTogglePointerAt` / `lastClearPointerAt` / `lastPointerSelectAt` 防止 pointerdown 与 click 双触发；`Escape` 关闭时 `stopImmediatePropagation()`，避免连带关掉外层弹窗；
    - 选中/清除必须派发冒泡的 `input` + `change`，否则 `data-bind` 与可视化检查器的 `change` 委托收不到；`getList(key, input)` 由 `ui.js` 的 `comboListFor()` 提供，`source: 'viz'` 取 `getVisualizerCapabilities()`；
    - 移动端浏览器测试不能用 `element.focus()` 验证弹层：后台 headless 标签页里程序化 `focus()` 只改 `activeElement` 不派发 `focusin`；第 68 步改用 CDP `Input.dispatchMouseEvent`（`mousePressed` + `mouseReleased`）真实点按输入框 / 箭头 / 选项 / 节点卡片。

48. **移动端布局与抽屉约定（第十三次更新）。**
    - `<= 768px` 侧栏 `sidebarCollapsed` 一律由内存态 `this.mobileSidebarOpen` 决定（默认 `false`），**不读也不写** `ui.sidebarCollapsed`；`open()` / `switchTab()` / `loadEditorPreset()` 与跨越断点的 `syncMobileViewport()` 都要把 `mobileSidebarOpen` 复位为 `false`；抽屉打开时 `is-sidebar-drawer-open` 控制 `.cps-sidebar` 滑出与 `.cps-sidebar-scrim` 显示，主内容宽度不被挤压；
    - 移动端工作流可视化 `<= 768px` 必须保持 `.cps-viz` 真全屏 `position: fixed; inset: 0; height: 100dvh` 三段式，`.cps-viz-body` 为 `flex: 1 1 auto; min-height: 0; overflow: hidden`，三个面板（`.cps-viz-stage` / `.cps-viz-nodelist` / `.cps-viz-inspector`）由 `.cps-viz-body[data-mobile-view]` 只显示其一（`display: none !important` + 激活面板 `position: absolute; inset: 0`）；桌面端 `> 768px` 保持左画布 + 右检查器双栏，不要用 `data-mobile-view` 影响桌面布局；
    - 移动端 `selectNode()` 在非 `inspector` 视图会自动切到 `inspector`；节点列表默认首屏；画布视图需保持 `.cps-viz-stage` 实际高度 ≥ 320px 并显示 `.cps-viz-zoom-tools`；
    - 角色与衣柜顶栏移动端用 `.cps-wardrobe-head .cps-card-head { display: contents }` + `order` 重排，统计胶囊 `#cps-wardrobe-meta` 必须 `white-space: nowrap; flex: 0 0 auto`；改动顶栏结构后跑第 68 步的「统计单行 ≤ 28px / 无矩形重叠 / 顶栏 ≤ 150px」断言。

49. **衣柜目录行会污染按角色名判断的 mock / 解析（第十四次更新）。**
    - 系统提示词 `## 现有衣柜目录` 每行带 `source: 角色名`，任何用 `prompt.includes('顾采薇')` 判断「本次要提取该角色」的 mock 都会被目录行误触发（表现为多提取出人物或 preview 断言超时）；`.research/cps-harness-server.mjs` 与 `.research/cps-harness-stub.js` 的提取 mock 必须先用 `rowsText` 过滤掉 `- id:` 开头的目录行再匹配角色名；真实 LLM 也可能把目录行误当资料，用户提示词已用 `## 附加最近正文` / 资料行分隔明确区块，改提示词结构时同步检查两处 mock 与核心单测。
50. **基础规则的 `flex / max-width` 会压过桌面美化块（第十四次更新）。**
    - `.cps-quick-translate` 基础规则为 `flex: 1 1 280px; max-width: 390px; margin-left: auto; min-width: 250px`，桌面块必须显式写 `max-width: none; min-width: 0; flex: 0 0 auto; margin: 0` 才能成为全宽单行条；`.cps-library-tools .cps-inline-field` 作为 flex 子项会被压缩到 select 宽度导致「尺寸」标签与下拉换行（中心偏差 27px），必须 `flex: 0 0 auto; flex-wrap: nowrap`。同类问题优先检查基础块与 `<= 768px` / `<= 480px` 旧规则的覆盖顺序。
51. **移动端顶栏旧 `order` 规则残留（第十四次更新）。**
    - `@media (max-width: 768px)` 旧版 `.cps-wardrobe-head .cps-wardrobe-tabs { order: 2 }` 仍会匹配新的 `.cps-wardrobe-tabs.cps-wardrobe-seg`，使「提取」按钮（order 0）跑到分段胶囊左侧；新移动规则必须写 `.cps-wardrobe-tabs.cps-wardrobe-seg { order: 0; flex: 1 1 auto; min-width: 0 }`（特异性 0,3,0 覆盖 0,2,0）。改动衣柜顶栏后跑第 71/72 步的 `seg.right <= extract.left`、`headHeight <= 64` 断言。
52. **服装卡三键单行不能带图标（第十四次更新）。**
    - 服装卡最小宽度 118px 时三键各约 32px，图标 10px + gap 4 + 两字 23px + padding 12px 会溢出并触发 `scrollWidth > clientWidth`；桌面与移动端均隐藏 `.cps-outfit-card-actions .cps-btn i`，桌面按钮 `height: 27px; padding: 0 3px; gap: 0; font-size: 11px`，操作栏 padding `4px 6px 5px`，总高 ≤ 38px 且不裁切。
53. **弹窗关闭有 120ms 延迟，测试清理不要同步 while 循环（第十四次更新）。**
    - `uiKit.openModal` 的 `close()` 用 `setTimeout(..., 120)` 才移除 overlay，测试里 `while (__t.lastDialog()) __t.closeLastDialog()` 会在同一帧死循环卡死 CDP（表现为测试进程长时间无日志）；应使用 `__t.closeAllDialogs()`（点关闭后若同一 overlay 仍在则同步 `remove()`，带 guard 上限）。
54. **被中止的测试会残留同 PID 的 Chrome profile（第十四次更新）。**
    - 被强杀的测试来不及清理 `.chrome-profile-<pid>`，Windows 之后可能复用同一 PID，新测试若复用该目录会加载旧 `localStorage` / IndexedDB（表现为第 2 步「空库启动」就有 5 个工作流和 16 条标签）；`main()` 启动 Chrome 前必须 `await fsp.rm(PROFILE_DIR, { recursive: true, force: true })`，强杀测试后也顺手结束其残留 Chrome 进程。
55. **被跳过的重复服装要计入 toast（第十四次更新）。**
    - `applyExtractionResult` 原先把 `strategy === 'skip'` 的独立服装在 `checkedStandalone` 过滤阶段就剔除，`skippedOutfitCount` 恒为 0；现在先算 `skippedStandaloneCount = allStandalone.filter(checked !== false && strategy === 'skip').length` 并作为 `skippedOutfitCount` 初值，toast 才会追加「跳过 K 件重复服装」。

### 4.2 不可改动的核心接口 / 架构约定

除非同步迁移所有调用点并重新验证，否则以下约定应保持不变：

1. **无构建约束**
   - 必须继续使用原生 ES Modules + HTML/CSS/JS；
   - 不引入 React/Vue/Vite/Tailwind/Webpack/TS 运行时；
   - `manifest.json` 必须在仓库根目录，入口 `index.js`，样式 `style.css`；
   - 模块间只用相对路径 import。

2. **清单与生命周期契约**
   - `manifest.json` 的 `minimum_client_version` 当前为 `1.18.0`；
   - `hooks`：`activate → onActivate`、`disable → onDisable`、`clean → onClean`；
   - `index.js` 必须导出 `onActivate` / `onDisable` / `onClean`；
   - `index.js` 不引入酒馆内部模块；菜单/设置卡片的 DOM ID：
     - `cps-menu-entry`、`cps-menu-container`、`cps-menu-status`
     - `cps-settings-card`、`cps-open-button`、`cps-settings-profile`、`cps-settings-connection`、`cps-settings-connection-dot`
   - `ui.js` 依赖这些 ID 更新状态，改名需同步两端。

3. **设置命名空间与数据结构**
   - `MODULE_NAME = 'st-comfy-prompt-studio'`；
   - `extensionSettings['st-comfy-prompt-studio']` 结构：
     - `connection`: `{ apiUrl, timeoutSec, concurrency }`
     - `activeProfileId`
     - `profiles`: 对象，profile 含 `workflowId`、`fixedPresetId`、`gen`、`loras` 等
     - `workflows`: 对象，每项含 `id/name/json`
     - `fixedPresets`: 对象
     - `sizePresets`、`randomRules`、`translation`、`capabilities`、`ui`、`draft`
     - `translation`（全局 AI / 副 API 设置，第七次更新）：`{ provider: 'api' | 'llm', apiUrl, apiKey, model, systemPrompt, pathMode: 'auto' | 'none' | 'v1', apiPathStyle: '' | 'none' | 'v1', fallbackToLLM: boolean, maxTokens: 2048, temperature: 0.3, timeoutSec: 60, models: string[], modelsFetchedAt: number }`；所有读写必须经 `getTranslationSettings()` / `saveTranslationSettings(patch)`（内部走 `normalizeTranslationSettings()`），旧配置缺字段自动补默认值、旧 `apiKey` / `model` / `systemPrompt` 不得丢失；
     - `apiProfiles`（第八次更新）：对象，key 为 profile id（默认 `api_default`），每项 `{ id, name, provider, apiUrl, pathMode, detectedPathMode, apiKey, model, cachedModels, maxTokens, temperature, timeoutSec, recentChatCount, systemPrompt, fallbackToStLlm }`；`activeApiProfileId` 为当前激活配置 id；所有读写必须经 `getApiProfiles()` / `getActiveApiProfile()` / `setActiveApiProfile()` / `saveActiveApiProfile()` / `createApiProfile()` / `renameApiProfile()` / `deleteApiProfile()` / `exportApiProfileBundle()` / `importApiProfileBundle()`（内部走 `normalizeApiProfile()`），并与 `translation` 双向同步（`saveTranslationSettings()` / `setUiState({ aiChatCount })` → 激活 profile；切换/导入 profile → `applyApiProfileToSettings()` 写入 `translation` 与 `ui.aiChatCount`）；`initSettings()` / `replaceSettings()` 必须调用 `ensureApiProfiles()`，旧设置无 `apiProfiles` 时把旧 `translation` 迁移为首套「默认 API 配置」，不得丢失旧 `apiKey` / `model` / `cachedModels` / 路径记忆；
     - `randomRules` 为 v2 结构：`{ version: 2, mode: 'replace' | 'append', allowNsfw, activeTemplateId, templates: [{ id, name, builtin, semantic, customized, categories, mandatory, exclude, mode }], categories, mandatory, exclude }`（后三项与当前模板镜像同步；旧配置经 `normalizeRandomRules()` 迁移为 `legacy_custom` 模板）；`ui.autoMatch` 默认 `true`；
     - `packs`: `{ mirror: 'raw' | 'jsdelivr' | 'custom', customPrefix: '' }`（第三次更新新增，默认 `raw` / 空）
   - 新增字段必须通过 `mergeDefaults()` 兼容旧设置，不能直接覆盖用户已有数据；
   - 读设置用 `getSettings()`，写后调用 `saveSettingsSoon()`（内部走 `saveSettingsDebounced()`）；词库包设置用 `getPackSettings()` / `savePackSettings(patch)`；
   - 不要改成 `saveSettings()` 或直接操作宿主内部对象。

4. **IndexedDB 约定**
   - 库名 `st-comfy-prompt-studio`，版本 **3**；
   - stores 名：`categories`、`tags`、`promptPresets`、`history`、`meta`、`characters`、`outfits`；
   - keys：分类/标签/预设/历史/角色/服装均 `id`；meta 为 `key`；
   - 索引：`tags.categoryId`、`tags.packId`、`categories.packId`、`history.createdAt`、`characters.name`、`outfits.category`、`outfits.sourceCharacterId`；
   - 修改 store 名/版本必须写迁移或 `onupgradeneeded` 升级代码；v2 新增 `packId` 索引，v3 新增 `characters` / `outfits` store，v4 为 `history` 新增 `characterIds` / `outfitIds` multiEntry 索引与 `mode` / `outfitId` / `images[].thumbBlob`、为角色/服装保留封面与预览图缩略图字段，均只做加法，不要回退版本号或删除旧数据。

5. **占位符语义**
   - 13 个占位符名称不得擅自改名；
   - 替换规则：
     - 值完全等于占位符时保留数字类型（`%width%`、`%height%`、`%steps%`、`%cfg%`、`%seed%` 等）；
     - 嵌在字符串中时按字符串插值；
     - 不替换对象键/节点 ID；
   - `%prompt%` 必须包含：固定前置 + 触发器前置 + 编辑区动态 Tag（含权重）+ 启用的 LoRA 触发词 + 触发后置 + 固定后置；
   - `%negative_prompt%` = 固定负面 + 触发器负面；
   - `%loras%` 和 LoRA 节点规则见 4.1 第 8 条。

6. **触发器契约**
   - `source`: `chat_latest` | `editor` | `character`；
   - `mode`: `contains` | `regex`；
   - `action`: `append_pre` | `append_post` | `append_negative` | `replace` | `enable_lora`；
   - 规则字段：`id/name/enabled/source/mode/pattern/action/value/loraName`；
   - 只在生成时求值，不修改聊天或用户编辑区原文。

7. **ComfyUI 接口契约**
   - 端点：`/object_info`、`/prompt`、`/history/{id}`、`/view`、`/interrupt`、`/queue`、`/ws`；
   - 模型显示前缀 `Checkpoint: ` / `UNet: `，注入前去掉；
   - 队列并发范围 1–10，前端队列统计与超时逻辑不可删；
   - 任务取消必须同时清排队、删远端排队 prompt、调用 interrupt、取消本地等待；
   - WebSocket 进度必须始终有 `/history` 轮询兜底。

8. **酒馆插图消息契约**
   - 上传走自身 `fetch('/api/images/upload')` + `ctx.getRequestHeaders()`；
   - 消息形态以 ST 1.18 的 `extra.media` + `media_display: 'gallery'` 为准；
   - 修改消息结构前需在目标 ST 版本测试；不要退回 `<img>` 字符串注入。

9. **UI ↔ 逻辑的 DOM/action 约定**
   - 所有主弹窗 ID 以 `cps-` 开头；
   - 交互通过 `data-action="..."` / `data-bind="..."` / `data-select-action="..."` / `data-lora-field="..."` / `data-pack-action="..."` 代理；
   - 本轮新增的关键 DOM / action：`open-packs`（工具行按钮）、`load-more-tags`（网格底部）、`#cps-packs` / `#cps-packs-status` / `#cps-pack-mirror` / `#cps-pack-custom-prefix`、`.cps-pack-row[data-pack-id]`、`[data-pack-action="save-mirror"|"refresh-remote"|"install"|"uninstall"]`、`[data-pack-progress]` / `[data-progress-label]` / `[data-progress-count]` / `[data-progress-fill]`；导入弹窗 `#cps-import-text` / `#cps-import-category` / `#cps-import-file` / `#cps-import-file-hint` / `#cps-import-progress` / `#cps-import-progress-label` / `#cps-import-progress-count` / `#cps-import-progress-fill`；网格底部 `.cps-grid-more`；中止状态 `.cps-status-aborted`、`.cps-progress-fill.is-aborted`；
   - 第五次更新新增：工具条 `[data-action="random-mode-toggle"]` / `#cps-random-mode-badge`（`.cps-mode-pill`）、`[data-bind="ui.autoMatch"]`（`.cps-ac-toggle`）；随机规则对话框 `#cps-rr-root` / `#cps-rr-top` / `#cps-rr-template-select` / `.cps-rr-chip[data-rr-template]` / `[data-rr-action="new"|"save"|"save-as"|"rename"|"delete"|"restore"|"smart-fill"|"zero"|"fill-exclude"]` / `[data-rr-mode="replace"|"append"]` / `#cps-rr-allow-nsfw` / `#cps-rr-summary` / `#cps-rr-grid`（`.cps-random-rule-row[data-category][data-semantic]`、`[data-random-count]`、`[data-random-must]`、`.cps-rr-tag`、`.cps-rr-bulk-note`）/ `#cps-random-mandatory` / `#cps-random-exclude`；自动匹配弹窗 `#cps-ac-popup`（`.cps-ac-close[data-ac-close]`、`.cps-ac-list`、`.cps-ac-row[data-ac-index]`、`.cps-ac-en`、`.cps-ac-zh`）；
   - 主题切换同时设置 root `.cps-theme-light` 和 `document.body.cps-light-theme`，否则 dialog/toast 不会跟随主题；亮色表单覆盖选择器必须用 `html body.cps-light-theme …`（见 4.1 第 19 条）；
   - 第七次更新新增：设置面板 `#cps-translation-provider` / `#cps-ai-chat-count` / `#cps-translation-api-fields`（`.cps-ai-api-fields`）/ `#cps-translation-url` / `#cps-api-url-preview` / `#cps-translation-path-mode` / `#cps-ai-path-hint` / `#cps-ai-model-combo` / `#cps-translation-model` / `#cps-ai-model-toggle` / `#cps-ai-model-menu` / `#cps-ai-models-fetch` / `#cps-ai-models-meta` / `#cps-translation-key` / `#cps-translation-max-tokens` / `#cps-translation-temperature` / `#cps-translation-timeout` / `#cps-translation-fallback` / `#cps-translation-system` / `[data-action="ai-test-connection"]` / `[data-action="translation-test"]` / `#cps-ai-test-result` / `#cps-ai-route-badge`；actions：`ai-test-connection`、`ai-models-fetch`、`ai-model-toggle`、`ai-model-pick`（`data-model`）；弹窗路由徽章：`.cps-ai-route-row` / `[data-ai-route-badge]` / `#cps-x-route-row`；
  - 第八次更新新增：AI 配置操作条 `#cps-api-profile-bar` / `#cps-api-profile-select`（`data-select-action="api-profile-select"`）/ `.cps-api-profile-note`；actions：`api-profile-save`、`api-profile-save-as`、`api-profile-rename`、`api-profile-delete`、`api-profile-export`、`api-profile-export-all`、`api-profile-import`；导出文件名 `ComfyPromptStudio_api-profile_<name>_<date>.json` / `ComfyPromptStudio_api-profiles_all_<date>.json`；设置页 `#cps-settings-root` 内第一个 `.cps-settings-section` 固定为 `data-section="ai"`（`aiSettingsSectionHtml()`），第二个为 `data-section="profile"`；
   - 修改 action 名称必须同步更新 `handleAction()` 和对应模板；
   - 工作流 dirty 状态由 `ui.js` 管理，切换档案/工作流/关闭时先确认是否丢弃。

10. **空库起点（用户直接要求）**
    - 不自动播种默认标签库；
    - 不自动创建默认工作流；
    - 当前 `defaultData.js` 只保留尺寸、固定词、默认档案参数、随机规则、翻译配置骨架；
    - `seedDatabase()` 仍在 `db.js` 但未被调用；不要因为“方便测试”重新接回默认数据；
    - `packs/` 里的 SQL 只在用户点击「安装」时通过 `importTagsFromText()` 导入；不要在任何启动/激活路径自动读取或写入。

11. **文档/交付边界**
    - 当前没有 `git`、没有 GitHub 仓库、未完成真实酒馆/ComfyUI 验收；
    - 不要把静态检查或 mock 测试结果当作真实宿主验收；
    - “已按用户要求从空库启动”与“真实安装验证完成”是两件事，状态要分开报告。

12. **全局 AI / 副 API 调度契约（第七次更新）**
    - 插件内所有 AI 功能只通过 `stIntegration.requestAiCompletion()` 调用；`provider === 'api'` 只走副 API，**不得回退酒馆主 LLM**（除非用户显式开启 `translation.fallbackToLLM`，且回退必须通过 `hooks.onFallback` 提示）；
    - `provider === 'llm'` 只走 `generateQuietPrompt`；`src/*.js` 中只有 `stIntegration.js` 允许直接调用 `generateWithSTLLM` / `generateQuietPrompt`；
    - 副 API 的 URL 解析、模型列表拉取、错误分类、测试连接均在 `stIntegration.js` 导出纯函数（`resolveApiEndpoints` / `formatApiEndpointsPreview` / `fetchModelList` / `normalizeModelListPayload` / `describeAiRoute` / `testAiConnection`），`ui.js` 只负责展示与持久化，不要在 UI 层另写一套 URL 拼接或错误判断；
    - `translation` 配置只能通过 `profileManager.normalizeTranslationSettings()` 规范化读写，旧设置不丢 Key，且随全量备份导出/恢复。

13. **顶层 Portal、z-index 与滚动列表契约（第八次更新）**
    - `#cps-root`、`.cps-dialog-overlay`、`.cps-modal-overlay`、`.cps-toast-stack`、`.cps-ac-popup`、`.cps-combo-menu` 必须直接挂 `document.body`；不要为了“看起来整洁”把弹窗/浮层挂回 `#cps-root` 或宿主容器；`open()` 必须 `ensureTopLayer()`（重挂 body 末尾 + 收起 `#extensionsMenu`）；
    - `z-index` 常量不得降低：`#cps-root` / `.cps-overlay` 99990 `!important` + `isolation: isolate`；子弹窗 99995 `!important`；Toast / 自动补全 / 模型下拉 99999 `!important`；移动端 `<=768px` 必须保持 `position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; height: 100dvh;` + safe-area + `overscroll-behavior: contain`；
    - 新增任何纵向 Flex 滚动列表必须给直接子项 `flex: 0 0 auto; flex-shrink: 0;` + `min-height` + `line-height` + `box-sizing: border-box`，或改用 grid/block，并放进 `style.css` 末尾防压扁守卫区（见 4.1 第 32 条）；不要用固定 `height` 压子项；
    - 新设置/弹窗若在亮色下会被 `.cps-ac-popup` 或 `.cps-dialog-overlay` 内使用，必须同时在 `body.cps-light-theme` 前缀下写亮色覆盖并跑亮色对比度断言。

14. **第九次更新的数据与交互契约（2026-12-16）**
    - **全局服务 vs 配置档案**：`connection.*`（ComfyUI 地址/超时/并发）与 `translation.*` / `apiProfiles` 属于全局服务，切换配置档案不得改变它们；`profiles[id]` 只保存 `name`、`workflowId`、`fixedPresetId`、`gen.*`、`loras`、`fixLoraSyntax`、`fallbackPromptLoras`、`updatedAt`；新增档案专属字段必须写入 `profiles[id]` 并在 `renderSettings()` 时从当前档案重绘，修改后调用 `markProfileDirty()`，显式保存走 `saveActiveProfileNow()`；
    - **提取偏好**：只能通过 `profileManager.normalizeExtractPrefs / getExtractPrefs / saveExtractPrefs` 读写 `extensionSettings.extractPrefs`；表格/世界书偏好按表名与 `表名::行号` 存储；不得在重绘时把 `scrollTop` 归零；
    - **历史归类单一数据源**：`history.characterIds` / `outfitIds` 是归类的唯一来源，角色封面 `coverHistoryId` 与服装预览图 `previewHistoryId` 只是指针；原图 `blob` 与缩略图 `thumbBlob` 只存一份，禁止把图片复制进角色/服装记录（本地手动上传的 `coverBlob/coverThumbBlob`、`previewBlob/previewThumbBlob` 除外）；`addHistory` 必须保留 `characterIds / outfitIds / mode / outfitId / images[].thumbBlob`；
    - **纯服装生成防串味**：`mode: 'outfit-only'` 时只使用 `buildOutfitOnlyPrompt()` 的正面词 + 固定负面词 + 服装负面词，**不得**混入编辑器提示词、角色外貌、角色 `boundLoras`、触发器、固定 `pre/post`；仍使用当前档案的模型/采样/调度器/VAE/CLIP/宽高/步数/CFG/种子；历史记录必须 `characterIds: []`、`outfitIds: [outfitId]`、`mode: 'outfit-only'`；「换种子重生成」必须把 seed 置 `-1`；
    - **缩略图规范**：新增图片写入历史或设置角色/服装封面时统一经 `uiKit.createImageThumbnail(blob)`（宽约 320px、WebP 质量 0.78，失败回退 JPEG）；外层卡片与列表只加载缩略图，灯箱 / 下载 / 发送聊天 / 复现使用原图 `blob`；
    - **快捷工作台**：与主工作台共享同一份 `editorText` / `editorTags` 草稿（不另存副本），待归类角色存于 `pendingClassifyCharacterIds`，`generate({ characterIds })` 成功后清空；快捷生成不得绕过 `onGenerationSuccess` 的历史/图库刷新流程；
    - **新增 DOM / action 命名**：设置 `data-section="global-services"`、`#cps-global-summary`、`data-action="profile-save"`、`#cps-profile-dirty`、`#cps-profile-updated`；衣柜 `#cps-character-detail`、`character-back` / `character-detail-tab` / `character-profile-save` / `character-bound-lora-add` / `character-write-appearance[data-mode]`、`outfit-detail-open`、`#cps-outfit-detail`、`data-outfit-action="generate" | "upload" | "pick-toggle" | "picker-source" | "pick-history"`、`#cps-quick-workbench`、`quick-generate` / `quick-abort` / `quick-clear` / `quick-open-main` / `quick-open-settings` / `quick-add-character` / `quick-remove-character` / `quick-send-chat` / `quick-set-character-cover` / `quick-regenerate` / `quick-download`；历史 `#cps-history-filter-bar`、`data-history-filter="all | outfit | unclassified | char:<id>"`、`data-history-action="classify | set-character-cover | set-outfit-preview | remove-from-character"`。

---

## 第六次更新详情（2026-12-15）：中文对照栏 / 角色与衣柜 / 提取引擎 / 双数据源适配

### 6.1 架构与数据流

- **中文匹配对照栏**：`editorGlossary.js`（纯函数）← `this.editorTags` + `this.tagIndex` + `this.tagLookup`（`rebuildTagIndex()` 生成）→ `renderGlossary()` 写入 `#cps-glossary-list`；`renderGlossary()` 挂在 `updateEditorMeta()` 末尾与 `rebuildTagIndex()` 中，所以输入、胶囊增删、权重/禁用切换、预设载入、备份恢复都会刷新；点击芯片走 `data-action="glossary-chip-toggle"` → `toggleTag(tag)` → `syncEditorFromTags()`。
- **角色与衣柜**：`wardrobe.js` 负责归一化、部位分类、混搭拼接、推荐服装、同名合并与标签库只读映射；`ui.js` 第三主标签页 `#cps-pane-wardrobe` 由 `renderWardrobe()` 整体渲染（保留 `scrollTop`），子页签状态存 `ui.wardrobeTab` / `ui.outfitSourceTab` / `ui.activeCharacterId` 等；角色详情内的混搭选择保存在 `this.mixOutfitIds`（Set），标签库穿搭槽保存在 `this.libraryOutfitSlot`（数组，不落库）。
- **IndexedDB v3**：`DB_VERSION = 3`；`onupgradeneeded` 对 `characters`（keyPath `id`，索引 `name`）与 `outfits`（keyPath `id`，索引 `category`、`sourceCharacterId`）做幂等创建，旧 v2 库原地升级不丢数据；`buildDatabaseBackup()` 输出 `data.characters` / `data.outfits`，`restoreDatabaseBackup()` 校验 id 后清空写回，返回计数含 `characters` / `outfits`（旧备份缺字段按空数组，不清空意外数据）；`wipeDatabase()` 遍历 `Object.values(STORE_NAMES)`，`onClean` 自动覆盖新表。
- **提取引擎与向导**：`extractPrompts.js` 生成系统/用户提示词并解析归一化；`loreDatabaseAdapter.js` 负责世界书与 shujuku 双数据源只读读取；`stIntegration.generateWithConfiguredLLM()` 在酒馆 `generateQuietPrompt` 与扩展设置 OpenAI 兼容接口间分发；向导状态集中在 `this.extractState`（`source / wiNames / wiSelectedWorld / wiEntries / wiSelectedUids / wiQuery / tables / shujukuInfo / expandedTableIds / selectedTableIds / selectedRows / fileName / genderFilter / style / splitSetParts / excludeLongText / systemPromptOverride / preview`），任何来源/配置变更都会清空 `preview`，必须重新「生成预览」才能入库；`applyExtractionResult()` 入库前再跑一次 `appearanceHasClothing()` 校验，同名角色按 `mergeMode` 走 `mergeCharacterWithExisting`（append 保留原外貌/风格/来源，只追加新套装；overwrite 覆盖外貌/简介/风格/来源并合并推荐服装）。

### 6.2 本轮新增的关键 DOM / action 约定

- 对照栏：`#cps-editor-glossary`、`#cps-glossary-summary`、`#cps-glossary-toggle` / `#cps-glossary-toggle-label`、`#cps-glossary-list`、`.cps-glossary-chip[data-action="glossary-chip-toggle"][data-index]`（`.is-unknown` / `.is-disabled` / `.is-lora`）、`.cps-glossary-text`、`.cps-glossary-weight`。
- 衣柜：`.cps-tabs .cps-tab[data-action="switch-tab"][data-tab="wardrobe"]`、`#cps-pane-wardrobe`、`#cps-wardrobe-root`、`#cps-wardrobe-meta`、`[data-action="wardrobe-tab"][data-tab="characters|outfits"]`、`[data-action="outfit-source-tab"][data-tab="closet|library"]`、`#cps-character-list`、`.cps-character-card[data-character-id]`、`#cps-character-detail`（`.cps-appearance-text`、`.cps-detail-recommended`、`.cps-outfit-mini`、`.cps-detail-mix`、`.cps-part-chips`）、`.cps-outfit-card[data-outfit-id]`、`#cps-mix-tray`、`#cps-outfit-closet-list`、`.cps-library-outfit-note`、`#cps-library-outfit-search`、`#cps-library-outfit-count`、`#cps-library-slot`、`#cps-library-outfit-list .cps-lib-outfit-item`；actions：`character-new/-edit/-delete/-select/-write-appearance/-write-recommended/-style-convert`、`character-gender-filter`、`character-style-filter`、`outfit-new/-edit/-delete/-write/-mix-toggle/-mix-clear/-combine-write/-save-set`、`outfit-part-filter`、`library-outfit-part/-add/-write/-slot-remove/-slot-clear/-slot-write/-more`。
- 提取向导：`[data-action="extract-open"]`；弹窗内 `[data-xaction="source"][data-source="worldbook|shujuku|file"]`、`[data-xaction="wi-select-all|wi-select-none|table-expand|shujuku-load|shujuku-reselect|file-pick|gender-filter|toggle-advanced|reset-prompt"]`、`#cps-x-wi-list`（`input[data-xcheck="wi-entry"]`）、`#cps-x-prompt`、`#cps-x-shujuku-tables .cps-extract-table`（`input[data-xcheck="table"]`、`.cps-extract-row-item` 内 `input[data-xcheck="row"]`、`.cps-extract-dropped`）、`#cps-x-preview .cps-extract-preview-card`（`input[data-xfield^="char:"][data-xfield$=":name"]`、`textarea[data-xfield="char:ci:appearance"]`、`select[data-xfield="co:ci:oi:category"]`、`input[data-xcheck="char"]`、`input[data-xcheck="merge"]`、`.cps-extract-part-row`）、`[data-xfooter="run|apply|close"]`、`#cps-x-footer-hint`。

### 6.3 本轮踩过的坑（已修）

1. **亮色主题弹窗内活动胶囊对比度不足**：`.cps-overlay.cps-theme-light .cps-source-tab.is-active` 只匹配带 `cps-theme-light` 类的 overlay，而应用弹窗是 `.cps-dialog-overlay`（亮色由 `body.cps-light-theme` 控制），导致弹窗里的活动页签回退到 `--cps-accent`（`#b56a32`）配白字，对比度仅 3.93。已在 `style.css` 追加 `html body.cps-light-theme .cps-dialog-overlay .cps-source-tab.is-active / .cps-wardrobe-tab.is-active / .cps-filter-chip.is-active / .cps-tab.is-active / .cps-btn-primary { background:#8f4f21; border-color:#8f4f21; color:#fff8ee }`。
2. **测试桩 `PAGE_HELPERS` 内正则转义**：`PAGE_HELPERS` 是模板字符串，`parseColor` 里写 `/rgba?\(([^)]+)\)/` 会被模板字面量吃掉反斜杠变成 `/rgba?(([^)]+))/`，导致第一通道 `parseFloat('(69')` 为 `NaN`，对比度变成 `NaN` 再被 CDP 序列化为 `null`。必须写 `\\(` / `\\)`（与同文件已有 `/\\s+/g` 一致）。
3. **提取向导表格展开改为多表可同时展开**：原 `expandedTableId` 单值只能展开一张表，勾选跨表人物行不便；已改为 `expandedTableIds: Set`，切换按钮做增删。
4. **自动匹配/对照栏的索引复用**：`this.tagLookup` 必须在 `rebuildTagIndex()` 中与 `tagIndex` 一起重建；不要在任何渲染/输入路径重新查 IndexedDB。
5. **角色选中点击语义**：再次点击当前已展开的角色卡片会收起详情（`activeCharacterId` 置空并清空混搭）；测试或脚本中切换角色前先判断 `activeCharacterId`，避免误收起。
6. **标签库服饰只读映射的分类命中**：词库包导入后真实分类名是 `服饰`（1245 条）与 `汉服`（147 条），不是包内的子类；测试搜索应使用这两类里真实存在的标签（如 `meiji_schoolgirl_uniform` / `明治女学生制服`），不要用早期手工导入的 `校服` 标签（它在 `导入标签` 分类，不参与映射）。

### 6.4 本轮验证结果

- `node --check`：`index.js` + `src/*.js` 共 19 个 ES Module 全部通过。
- `node .research/cps-core.test.mjs`：`CORE TESTS PASS`（新增 `editorGlossary` / `wardrobe` / `extractPrompts` / `loreDatabaseAdapter` 单测）。
- `node .research/cps-browser-test.mjs`：**57/57 步骤通过**，无未捕获异常（唯一捕获的 `console.error` 是「连接失败提示」步骤故意访问死端口产生的 `ERR_CONNECTION_REFUSED`，为既有基线）。
- 新增截图：`27-glossary-text-mode.png`、`28-glossary-dark.png`、`29-glossary-light.png`、`30-wardrobe-outfits-dark.png`、`31-wardrobe-dark.png`、`32-extract-dark.png`、`33-wardrobe-light.png`、`34-extract-light.png`。

---

## 第七次更新详情（2026-12-15）：全局副 API / 统一 AI 调度 / 模型列表拉取

### 7.1 架构与数据流

- **设置读取**：`ui.js` 不再直接读 `this.settings.translation` 发起请求，所有 AI 功能调用 `requestAiCompletion({ systemPrompt, userPrompt, temperature, maxTokens, timeoutMs, taskName, config: getTranslationSettings(), hooks: this.aiHooks(), ... })`；`stIntegration.js` 内部再按 `config.provider` 分发到 `callSecondaryApi()` 或 `generateWithSTLLM()`。
- **副 API 调用链**：`resolveApiEndpoints()` 生成 1~2 个候选 `{ style, modelsUrl, chatUrl }` → 按 `pathMode` / `apiPathStyle` 排序 → `POST chatUrl`（Bearer、`{ model, messages, temperature, max_tokens }`）→ 404 且还有候选则回退下一候选 → 成功且 `mode === 'auto'` 命中规则变化时 `hooks.onPathResolved(style)` → `ui.js` 写回 `translation.apiPathStyle` 并刷新预览。失败时按 `classifySecondaryApiHttpError` / `classifySecondaryApiNetworkError` 转为带 `code` 的 `IntegrationError`；仅当 `fallbackToLLM === true` 且 `allowFallback !== false` 时回退 `generateQuietPrompt` 并经 `hooks.onFallback` 弹 warning Toast。
- **模型列表**：`fetchAiModelsFlow()` 读取当前 URL 输入框（尚未保存也可拉取）→ `fetchModelList()` 依次尝试候选 `/models` → `normalizeModelListPayload()` 去重排序 → `saveTranslationSettings({ models, modelsFetchedAt, apiPathStyle? })` → 打开下拉菜单并 Toast「已拉取 N 个模型（自动探测命中 … 路径并已记住）」；失败走 `reportError(error, '拉取模型失败')`，`finally` 复位按钮加载态。模型输入框保持可手动输入，`aiModelQuery` 过滤菜单项，点击 `ai-model-pick` 或 `Enter` 调用 `pickAiModel()` 持久化 `translation.model`。
- **路由徽章**：`describeAiRoute()` 由 `aiRouteBadgeHtml()` 渲染，设置面板（`#cps-ai-route-badge`）、AI 辅助组词弹窗、提取向导（`#cps-x-route-row`）、风格转换弹窗（`.cps-ai-route-row`）共用；`updateAiRouteBadges()` 在 `afterDataBinding('translation.model'/'provider')`、`updateTranslationFieldsVisibility()`、`renderExtractModal` / `renderExtractPreview` 末尾刷新。
- **配置与迁移**：`defaultData.js` 的 `DEFAULT_TRANSLATION` 补全默认值；`profileManager.initSettings()` / `replaceSettings()` / `saveTranslationSettings()` 统一经 `normalizeTranslationSettings()`，旧 `extensionSettings['st-comfy-prompt-studio'].translation`（`provider` / `apiUrl` / `apiKey` / `model` / `systemPrompt` / `chatCount` 等）全部保留并补齐新字段；全量备份导出/恢复走同一规范化入口。
- **样式**：新增 AI 设置与徽章样式约 290 行（`style.css` 末尾），亮色覆盖使用 `.cps-overlay.cps-theme-light …`（设置面板/主界面）与 `html body.cps-light-theme .cps-dialog-overlay …`（应用弹窗）两套前缀；所有新增文字/控件在亮暗双主题下均通过 ≥ 4.5 对比度断言。

### 7.2 本轮新增的关键 DOM / action / 设置字段

- 设置字段：`translation.pathMode`（`'auto' | 'none' | 'v1'`，默认 `'auto'`）、`translation.apiPathStyle`（自动探测成功后记忆的规则，`'' | 'none' | 'v1'`）、`translation.fallbackToLLM`（默认 `false`）、`translation.maxTokens`（默认 `2048`，clamp 64–8192）、`translation.temperature`（默认 `0.3`，0–2）、`translation.timeoutSec`（默认 `60`，5–600）、`translation.models`（字符串数组，去重排序缓存）、`translation.modelsFetchedAt`（毫秒时间戳）。
- 设置面板 DOM：`#cps-translation-provider`（`副 API（OpenAI 兼容接口）` / `酒馆当前 LLM`）、`#cps-ai-chat-count`、`#cps-translation-api-fields`、`#cps-translation-url`、`#cps-api-url-preview`、`#cps-translation-path-mode`、`#cps-ai-path-hint`、`#cps-ai-model-combo`、`#cps-translation-model`（`role="combobox"`）、`#cps-ai-model-toggle`、`#cps-ai-model-menu`（`role="listbox"`，条目 `.cps-combo-item[data-action="ai-model-pick"][data-model]`，空态 `.cps-combo-empty`）、`#cps-ai-models-fetch`、`#cps-ai-models-meta`、`#cps-translation-key`、`#cps-translation-max-tokens`、`#cps-translation-temperature`、`#cps-translation-timeout`、`#cps-translation-fallback`、`#cps-translation-system`、`[data-action="ai-test-connection"]`、`[data-action="translation-test"]`、`#cps-ai-test-result`（`.is-ok` / `.is-error`）、`#cps-ai-route-badge`。
- 弹窗路由徽章：`.cps-ai-route-row`、`[data-ai-route-badge]`、`#cps-x-route-row`（提取向导）。
- actions：`ai-test-connection`、`ai-models-fetch`、`ai-model-toggle`、`ai-model-pick`；`actionErrorTitle` 新增 `translation-test` / `ai-test-connection` / `ai-models-fetch`。
- `stIntegration.js` 新增导出：`AI_PATH_MODES`、`resolveApiEndpoints`、`formatApiEndpointsPreview`、`describeAiRoute`、`normalizeModelListPayload`、`classifySecondaryApiHttpError`、`classifySecondaryApiNetworkError`、`fetchModelList`、`requestAiCompletion`、`testAiConnection`；移除 `buildChatCompletionsUrl` / `translateThroughProvider`。

### 7.3 本轮踩过的坑（已修）

1. **亮色主题路径提示对比度 4.46**：`#cps-ai-path-hint` 用 `.cps-help`（亮色 `--cps-muted: #687284`），在 AI 设置浅底上低于 4.5；已追加 `.cps-overlay.cps-theme-light .cps-ai-api-fields .cps-help { color: #4a5364 }`。
2. **副 API 模式被宿主能力检查误拦**：`openAiDialog()` 原先在 `!features.hasQuietPrompt` 时直接拒绝运行，会导致没有 `generateQuietPrompt` 的宿主即使配了副 API 也无法组词；已改为仅 `route.provider === 'llm'` 时才检查宿主能力。
3. **提取请求 max_tokens 过小会截断 JSON**：`runExtractPreview()` 改为 `maxTokens: Math.max(2048, Number(cfg.maxTokens) || 2048)`，即使高级参数填得很小也保证提取 JSON 完整。
4. **`renderExtractModal` 与 `renderExtractPreview` 尾部代码相同**：批量替换 `updateExtractFooter(state);` 时需两处都补 `this.updateAiRouteBadges()`，避免预览刷新后徽章不更新。
5. **核心单测变量名冲突**：`cps-core.test.mjs` 追加段原先声明 `const pm`，与既有 `profileManager` 导入冲突；已改名 `const profMgr`（今后追加段落注意先查重名）。
6. **测试驱动的预期 `console.error`**：401 / 404 / CORS 失败步骤会触发 `reportError()` 打印 `[CPS] 测试连接失败` / `[CPS] 测试翻译失败` / `[CPS] 拉取模型失败`，最后一步的 `intentional` 数组与 `unexpected` 正则需同步放行，否则「无未捕获异常」步骤会失败。

### 7.4 本轮验证结果

- `node --check`：`index.js` + `src/*.js` 共 19 个 ES Module，以及 `.research/cps-harness-server.mjs` / `cps-core.test.mjs` / `cps-browser-test.mjs` 全部通过。
- `node .research/cps-core.test.mjs`：`CORE TESTS PASS`（新增「Global AI / secondary API」段：URL 规范化、预览、模型列表解析、路由描述、旧设置迁移、fake fetch 验证副 API/LLM 路由、401 回退关闭/开启、auto 404 回退与 `onPathResolved`、`fetchModelList` 404 回退/去重排序/`autoResolved`、401 与 CORS 分类、`testAiConnection` label）。
- `node .research/cps-browser-test.mjs`：**59/59 步骤通过**，无未捕获异常（唯一捕获的 `console.error` 是「连接失败提示」步骤故意访问死端口产生的 `ERR_CONNECTION_REFUSED`，为既有基线；AI 失败步骤的 `[CPS] …失败` 已按预期过滤）。
- 新增 2 个浏览器步骤：
  1. **全局 AI 设置：面板重命名 / 路径预览 / 拉取模型（自动探测回退并记住） / 可搜索模型下拉** —— 断言卡片标题「全局 AI / 副 API 设置」与描述、`AI 服务模式` 两个选项、`副 API 地址（Base URL）`、路径模式 3 档、高级参数默认 `2048` / `0.3` / `60`、回退开关默认关、`尚未缓存模型列表`、默认 URL 预览、`provider='api'` 后 API 字段显示；三种 URL（`http://127.0.0.1:18080/`、`/v1`、`/v1/chat/completions`）实时预览；mock OpenAI 设为 `mode: 'none'`、`delayMs: 150`，填 URL / Key `sk-test-key`、`pathMode: auto` 后点击「拉取模型」立即断言按钮 disabled + `cps-spin`，等 Toast「已拉取 3 个模型」后断言 `models === ['claude-3-5-sonnet','gemini-2.5-flash','gpt-4o-mini']`、`apiPathStyle === 'none'`、`modelsFetchedAt > 0`、菜单 3 项、meta、预览变为 `/models` 与 `/chat/completions`、路径提示「已记住路径」、按钮复位、`localStorage` 持久化；请求日志为 `GET /v1/models`（404）→ `GET /models`（200）且带 `Bearer sk-test-key`；输入 `gemini` 过滤出 `gemini-2.5-flash` 并点击选中（菜单关闭、输入值、面板徽章 `当前 AI：副 API · gemini-2.5-flash`），手动输入 `manual-model-x` 生效后恢复；暗/亮主题截图 `35-ai-settings-dark.png`、`36-ai-settings-light.png` 并断言亮色下标题/预览/模型输入/拉取按钮/路由徽章/活动项/普通项/回退标签/路径提示对比度均 ≥ 4.5。
  2. **统一 AI 调度：副 API 接管全部 AI 功能 / 路由徽章 / 测试连接与错误提示 / 回退 / 切回酒馆 LLM** —— 配置 `provider: 'api'`、`http://127.0.0.1:18080/v1`、`pathMode: 'v1'`、`gemini-2.5-flash`、`sk-test-key`，记录 `generateQuietPrompt` 初始调用次数：①「测试翻译」命中 mock `/v1/chat/completions` 1 次（Bearer、model、body 含 `Text: 一个女孩在雨中`），quiet 未增；② 打开 AI 辅助组词，断言徽章 `当前 AI：副 API · gemini-2.5-flash`，选词后 mock POST +1（body 含 `Allowed tag library:`），quiet 未增；截图 `37-ai-route-badge-dark.png`，切亮色断言弹窗徽章对比度 ≥ 4.5 并截图 `38-ai-route-badge-light.png`；③ 提取向导断言 `#cps-x-route-row .cps-ai-route-badge`，生成预览成功（2 个角色），POST +1（body 含 `[CPS_EXTRACT]` 与 `顾采薇`、`max_tokens >= 2048`），quiet 未增；④ 角色「顾采薇」详情打开风格转换，断言徽章，选 `tag` 转换后 POST +1（body 含 `[CPS_STYLE_CONVERT]`），quiet 未增；⑤ 设置页「测试连接」：`delayMs: 180` 时断言按钮 disabled + spin，等 Toast `连接成功 · gemini-2.5-flash · Xs`（秒数 > 0），`#cps-ai-test-result` 为 `is-ok`，最后一条 POST 含 `ping` 且 `max_tokens === 32`，按钮复位；亮色下结果行与面板徽章对比度 ≥ 4.5；`failAuth: true` 再点 → Toast 含 `Key 无效`、结果行 `is-error` 含 `401` / `Key 无效`、按钮不 disabled 无 spin；`failAuth: false`，URL 改为无 CORS 服务器 → Toast 含 `跨域 CORS` 或 `网络不通`、结果行 `is-error` 含 `跨域 CORS`、按钮复位；⑥ 拉取模型失败：`failAuth: true` → Toast `拉取模型失败` 且含 `Key 无效`/`401`、按钮复位；`failAuth: false`，URL 改为无 `/v1` + `pathMode: 'none'` → Toast 含 `404 路径不匹配` 与 `建议切换路径模式`、按钮复位；恢复 URL `/v1` 与 `pathMode: 'v1'`；⑦ `failAuth: true` 且回退关闭：「测试翻译」→ Toast 含 `Key 无效`、quiet 计数未变、无「翻译测试成功」；⑧ 勾选回退开关后再「测试翻译」→ Toast 含 `已回退到酒馆当前 LLM` 与 `翻译测试成功`、quiet +1；`failAuth: false` 并关闭回退；⑨ `servers.openai.log` 清空后切 `provider: 'llm'`（API 字段隐藏）→ 依次「测试翻译」、AI 辅助组词（徽章 `当前 AI：酒馆当前 LLM`）、提取向导（徽章 llm）、风格转换（徽章 llm）全部只调用 `generateQuietPrompt`（quiet 依次 +1，共 +4），且 mock 副 API 日志为空。
- 新增截图：`35-ai-settings-dark.png`、`36-ai-settings-light.png`、`37-ai-route-badge-dark.png`、`38-ai-route-badge-light.png`。

---

## 第八次更新详情（2026-12-15）：手机端防遮挡 / 全局 AI 设置置顶 + API 配置档案 / 滚动列表防压扁

### 8.1 手机端遮挡原因与修复数据流

- **定位到的原因**：
  1. 旧版 `.cps-overlay` 的 `z-index: 19000` 低于 SillyTavern 1.19.0 移动端 `#sheld` / `#top-bar` / `#top-settings-holder` / `#form_sheld` 及侧边抽屉的层级（实测常见 30000+，且带内联样式或局部 Stacking Context）；
  2. `open()` 只改 `root.hidden = false`，若宿主在移动端重排/重建 DOM 或把 root 挪进带 `transform`/`overflow` 的容器，root 会被限制在局部层叠上下文内，即使 z-index 再高也出不来；
  3. 宿主 `#extensionsMenu` 在移动端以固定浮层展开时盖在工作台上方，旧代码没有主动收起；
  4. 移动端缺少 `100dvh`、safe-area 内边距与 `overscroll-behavior: contain`，地址栏/软键盘会截断底部，滚动会穿透到聊天区；
  5. 自动补全浮层 `#cps-ac-popup` 原先挂在 `#cps-root` 内，受 root 的 `overflow`/层级限制。
- **修复后的数据流**：`mount()` → `document.body.appendChild(root)`；`open(tab)` → `await boot()` → `ensureTopLayer()`（`document.body.appendChild(this.root)` + `closeHostExtensionMenu()`）→ `root.hidden = false` → `requestAnimationFrame` 中再次确认 root 是 `document.body` 末尾子节点；`uiKit` 的 dialog/modal/toast 与 `ensureAutocompletePopup()` 全部直接 `document.body.appendChild(...)`；`destroy()` / `index.js removeEntryPoints()` 负责移除 `.cps-ac-popup` 与 `.cps-toast-stack`。
- **CSS 层级**：`.cps-overlay` / `#cps-root.cps-overlay` `position: fixed; inset: 0; z-index: 99990 !important; isolation: isolate;`；`.cps-dialog-overlay` / `.cps-modal-overlay` `99995 !important`；`.cps-toast-stack` / `.cps-ac-popup` / `.cps-combo-menu` `99999 !important`；`@media (max-width: 768px)` 下 root 与 `.cps-shell` 固定全屏 `100vw × 100dvh` + safe-area + `overscroll-behavior: contain`，子弹窗与可视化 `100dvh`。

### 8.2 全局 AI 设置置顶与 API 配置档案

- **设置页顺序**：`renderSettings()` 在 `cps-settings-head` 后先渲染 `aiSettingsSectionHtml(tr)`（`data-section="ai"`），其后依次 `profile`、`connection`、`model`、`gen`、`fixed`、`loras`、`workflow`、`data`；主弹窗顶栏三个主标签页（标签工作台 / 角色与衣柜 / 出图设置）结构不变，副 API 没有独立成主标签页。
- **API 配置档案**：`defaultData.js` `DEFAULT_API_PROFILE` → `profileManager.buildDefaultSettings()` 生成 `apiProfiles: { api_default }` 与 `activeApiProfileId: 'api_default'`；`normalizeApiProfile()` 做字段别名映射与 clamp；`ensureApiProfiles()` 在 `initSettings()`（无 ctx / 有 ctx）与 `replaceSettings()` 中把旧 `translation` + `ui.aiChatCount` 迁移为「默认 API 配置」（`seedFromTranslation: !current?.apiProfiles || !Object.keys(current.apiProfiles).length`）。
- **双向同步**：用户改设置字段 → `applyDataBinding()` 写 `translation.*` / `ui.aiChatCount` → `saveTranslationSettings()` / `setUiState()` → `syncActiveApiProfile()` 更新当前激活 profile；切换/导入 profile → `setActiveApiProfile()` / `importApiProfileBundle()` → `applyApiProfileToSettings()` 把 profile 字段写回 `translation` 与 `ui.aiChatCount` → `renderSettings({ preserveScroll: true })` 刷新地址预览与模型下拉缓存。
- **导出/导入**：单配置导出 `{ type: 'st-comfy-prompt-studio-api-profile', version, exportedAt, profile }`；全部导出 `{ type: 'st-comfy-prompt-studio-api-profiles', version, exportedAt, activeApiProfileId, profiles: [...] }`；导入兼容 `profiles` 数组 / `profile` 对象 / 裸 profile 对象，生成新 `id`、名称重复自动追加 ` 2`/` 3`，校验后合并并默认 `activate: true` 切换生效；缺 profile 抛 `缺少 profile 数据` 类错误；导出文件含明文 `apiKey`（操作条下方有提示）。

### 8.3 滚动列表被压扁的根因与修复

- **根因**：`.cps-combo-menu`、`.cps-extract-table-list` 等纵向 Flex 滚动容器（`display: flex; flex-direction: column; overflow-y: auto; max-height: …`）内直接子项默认 `flex-shrink: 1` 且没有 `min-height`，子项总高超过容器时被等比压缩到内容最小高度（几十个模型项被压成细横条，19 张表卡片被压成细线框）；部分子项还有固定高度或 `overflow: hidden` 加剧压缩。
- **修复**：`style.css` 末尾「滚动列表防压扁守卫」区统一给所有纵向滚动容器的直接子项 `flex: 0 0 auto !important; flex-shrink: 0 !important; box-sizing: border-box;` + `min-height` + `line-height` + `padding`（`.cps-combo-item` 34px、`.cps-extract-table` / `.cps-extract-table-head` 42px、`.cps-ac-row` 30px、`.cps-extract-check-row` 38px、`.cps-extract-row-item` 28px、`.cps-preset-item` 40px、`.cps-pack-row` / `.cps-outfit-card` 44px、`.cps-outfit-mini` 40px、`.cps-char-rec-item` 26px、`.cps-trigger-rule` 38px 等）；网格容器 `align-content: start; grid-auto-rows: max-content;`；`.cps-dialog-body > *` / `.cps-viz-inspector > *` / `.cps-wardrobe-scroll > *` `flex-shrink: 0`；滚动容器 `overscroll-behavior: contain`；选择器用 `html body .cps-overlay …` / `html body .cps-dialog-overlay …` + `!important` 压过宿主样式。

### 8.4 本轮验证结果

- `node --check`：`index.js` + `src/*.js` 共 19 个 ES Module，以及 `.research/cps-browser-test.mjs` 全部通过。
- `node .research/cps-core.test.mjs`：`CORE TESTS PASS`（新增 API 配置档案单测，见 1.9）。
- `node .research/cps-browser-test.mjs`：**65/65 步骤通过**，无未捕获异常（唯一捕获的 `console.error` 是「连接失败提示」步骤故意访问死端口产生的 `ERR_CONNECTION_REFUSED`，为既有基线；AI 失败步骤的 `[CPS] …失败` 已按预期过滤）。
- 新增 3 个浏览器步骤：
  1. **移动端 Portal 顶层：高 z-index 宿主 `#sheld` 不遮挡工作台 / 收起扩展菜单 / 100dvh 视口** —— 关闭工作台 → 390×844 视口 → 动态插入 `#sheld`（`position: fixed; inset: 0; z-index: 30000; background: #1b1e26; pointer-events: auto`）、`#top-bar`（z 30001）、`#host-decoy`（z 30002）、`#extensionsMenu`（`display: block; position: fixed; z-index: 30002`），并故意把 `#cps-root` append 进 `#sheld` → 断言打开前 `elementFromPoint(195,100)` 不命中 `#cps-root` → 点 `#cps-menu-entry` → 断言 `root.parentNode === document.body`、`document.body.lastElementChild === root`、`root z-index === '99990'`、`position === 'fixed'`、`isolation === 'isolate'`、`.cps-shell` `position === 'fixed'`、root/shell 尺寸贴合 390×844 视口、`top/left === 0px`、`overscroll-behavior` 含 `contain`、`elementFromPoint(195,100)` 命中 `#cps-root` 内、`#extensionsMenu` `display === 'none'`、`.cps-toast-stack` z 99999 且父为 body、`#cps-ac-popup` z 99999 且父为 body → 折叠侧栏、清 toast → 截图 `39-mobile-occlusion-fixed.png` → 打开 AI 弹窗断言 `.cps-dialog-overlay` 父为 body、z `99995`、fixed、`elementFromPoint(195,300)` 命中 dialog、尺寸不超视口 → 截图 `39b-mobile-dialog-fixed.png` → 关闭弹窗、移除 `#sheld`/`#host-decoy`/菜单内联样式、恢复 1600×1000。
  2. **全局 AI 设置置顶 + API 配置档案保存 / 切换 / 导出导入 / 重命名删除** —— 断言 `#cps-settings-root .cps-settings-section` 第一个 `data-section === 'ai'`、第二个 `'profile'`、AI 卡片 top < profile top、`#cps-api-profile-bar` 为 AI body 首块、7 个按钮齐全、含 `导出配置文件 (.json)` / `导入配置文件 (.json)` / 明文 Key 提示、默认选项含 `默认 API 配置`；配置 A（`http://127.0.0.1:18080`、`sk-profile-a`、`pathMode: 'auto'`、`maxTokens: 512`、`temperature: 0.9`、`timeoutSec: 33`、`aiChatCount: 11`、回退开、拉取 3 模型、`model: 'gemini-2.5-flash'`）→ 保存 → 断言激活 profile 的 `apiKey` / `model` / `cachedModels` / `maxTokens` / `temperature` / `timeoutSec` / `recentChatCount` / `fallbackToStLlm` / `detectedPathMode === 'v1'`（自动探测记录）；另存为 `Gemini 备用` → 修改 B 保存 → 切回 `api_default` 断言 UI 全字段恢复（url / key / model / pathMode `auto` / maxTokens 512 / temperature 0.9 / timeout 33 / chatCount 11 / fallback true / `已缓存 3 个模型`）；导出单配置（捕获 blob 写出 `shots/api-profile-export.json`）断言 `type`、`apiKey`、`model`、`cachedModels`、`recentChatCount`、`fallbackToStLlm`；导出全部断言 `type: 'st-comfy-prompt-studio-api-profiles'`、2 项、active `api_default`；`pickFile` 导入导出的单配置文件 → 断言总数 3、名称 `默认 API 配置 2`、全字段与 live / UI 恢复、select 选中、models meta；重命名 → 删除（active 回退 `默认 API 配置`、live / UI key `sk-profile-a`、select 2 项）；亮色下 `#cps-api-profile-select` / `.cps-api-profile-note` / AI 标题对比度 ≥ 4.5 → 截图 `40-api-profiles-light.png`。
  3. **列表防压扁：36 个模型下拉 + 19 张 shujuku 表均保持可读高度并可滚动** —— 临时替换 mock 模型为 36 个 `model-01…model-36` 并拉取 → 断言 36 项、每项 `minHeight >= 32`、菜单 `scrollHeight > clientHeight`、`overflowY === 'auto'`、`elementFromPoint` 命中选项、菜单 z `99999`；切亮色重新展开菜单 → 截图 `41-model-combo-36-light.png` → 切回暗色；monkeypatch `window.AutoCardUpdaterAPI.exportTableAsJson` 返回 19 张 `sheet_表格NN` 表 → 提取向导 shujuku 来源 → 断言 19 张卡片、每张卡片与表头 `minHeight >= 36`、列表 `scrollHeight > clientHeight`、`overflowY === 'auto'`、卡片可命中；展开最后一张表（首张已智能预选展开）→ 断言卡片高 `>= 60`、行高 `>= 24`、仍可滚动；切亮色 → 截图 `42-shujuku-tables-19-light.png` → 切回暗色；关闭向导、恢复 `exportTableAsJson` 与 mock 模型、切回工作台。
- 新增截图：`39-mobile-occlusion-fixed.png`、`39b-mobile-dialog-fixed.png`、`40-api-profiles-light.png`、`41-model-combo-36-light.png`、`42-shujuku-tables-19-light.png`，以及导出样例 `api-profile-export.json`。
- 本轮踩过的坑：① `#cps-ac-popup` 改为 body 子节点后失去 `.cps-overlay.cps-theme-light` 祖先，亮色 `color-scheme` / 变量 / 活动行高亮全部失效，已补 `body.cps-light-theme .cps-ac-popup …` 覆盖；② 自动探测只在 `pathMode === 'auto'` 且多候选时记录 `detectedPathMode`，测试配置 A 需用 `pathMode: 'auto'` 而非 `'v1'`；③ shujuku 表清单默认智能预选会展开首表，测试展开最后一张表避免点首表反而收起；④ 切主题点击会关闭模型下拉，截图前需重新点 `#cps-ai-model-toggle` 展开；⑤ 截图前需清 toast 与折叠移动端侧栏。

---

## 第九次更新详情（2026-12-16）：设置分区重构 / 提取与搜索框修复 / 3:4 画廊与详情 / 快捷出图工作台 / 历史筛选

### 9.1 数据结构升级点（IndexedDB v4 与 `extensionSettings` 迁移）

- **IndexedDB `DB_VERSION = 4`**（`src/db.js`，`onupgradeneeded` 幂等升级，旧库不丢数据）：
  - `history`：新增 `characterIds: []`、`outfitIds: []`（`addHistory` 规范化去重字符串数组；新建 `multiEntry` 索引 `characterIds` / `outfitIds`，旧库打开时 `ensureIndex` 幂等补建）；新增 `mode: 'standard' | 'outfit-only'`、`outfitId: ''`、`images[].thumbBlob: Blob | null`；原图 `blob` 与 `thumbBlob` 只存一份，总图库与角色图库共享同一条记录（按 `characterIds` 索引 / 过滤）；配额不足回退依次去掉 `thumbBlob` 与 `blob`；
  - `characters`：新增 `boundLoras: [{ name, strengthModel, strengthClip, triggerWords }]`、`autoApplyBoundLoras: boolean`、`coverHistoryId: string`、`coverBlob: Blob | null`、`coverThumbBlob: Blob | null`（`normalizeCharacter` 保留并经 `normalizeBoundLoras` 去重与 clamp）；
  - `outfits`：新增 `style: 'moss' | 'tag' | 'anima' | 'nai'`、`previewHistoryId: string`、`previewBlob: Blob | null`、`previewThumbBlob: Blob | null`（`normalizeOutfit` 保留）；
  - 全量备份 `buildDatabaseBackup()` / `restoreDatabaseBackup()` 纳入上述全部字段与缩略图 Base64（`coverBlob/coverThumbBlob`、`previewBlob/previewThumbBlob`、`images[].blob/thumbBlob`）及 `characterIds/outfitIds/mode/outfitId`；恢复时经 `normalizeCharacter/normalizeOutfit`；
- **`extensionSettings['st-comfy-prompt-studio']` 新增与迁移**（`src/profileManager.js`）：
  - `extractPrefs`（提取向导持久化，`normalizeExtractPrefs` 补齐并过滤非法枚举）：`{ source, shujuku: { selectedTables: [表名], uncheckedRows: ['表名::行号'], hasSelection }, worldbook: { selectedWorld, selectedUids: [uid], hasSelection }, genderFilter, style, splitSetParts, excludeLongText }`；旧设置无该字段时在 `initSettings` / `replaceSettings` 自动补默认值；
  - `profiles[id].updatedAt`：显式保存与自动落盘时写入时间戳（`normalizeProfile` 保留）；
  - `ui` 新增：`globalServiceCollapsed`、`globalServiceTab`（`'ai'`）、`wardrobeQuickCollapsed`、`historyCharacterFilter`（`'all'`）、`activeCharacterTab`（`'profile'`）；旧设置缺字段由 `uiDefaults()` / `mergeDefaults()` 补齐；
  - 不新增顶层设置键（除 `extractPrefs`），不改变现有 `connection` / `profiles` / `workflows` / `fixedPresets` / `sizePresets` / `randomRules` / `translation` / `apiProfiles` / `packs` 结构。

### 9.2 设置分区与档案显式保存

- 顺序：`cps-settings-head` → `global-services`（嵌套 `connection` + `ai`）→ `.cps-profile-group-note` → `profile` → `model` → `gen` → `fixed` → `loras` → `workflow` → `data`。
- `#cps-global-summary` 由 `globalServiceSummary()` 生成，`updateConnectionStatusUI()` / `updateAiRouteBadges()` 与 `renderSettings()` 同步刷新；折叠只隐藏 `.cps-settings-section-body`，摘要始终可见。
- 配置档案专属字段（`workflowId` 及 JSON 编辑框、`gen.*`、`fixedPresetId` 及前置/后置/负面词与触发器、`loras`、`fixLoraSyntax`、`fallbackPromptLoras`）在 `switchProfile()` → `renderSettings({ preserveScroll: true })` 时整体重绘；`connection.*` 与 `translation.*` 属于全局服务，不随档案切换变化。
- 注意：`#cps-settings-root .cps-settings-section` 的 `querySelectorAll` 顺序包含嵌套的 `connection` / `ai`，测试断言用 `ids[0] === 'global-services'` 与 `ids.indexOf('profile') > ids.indexOf('ai')`。

### 9.3 提取向导滚动保持与偏好持久化

- 数据流：打开 `openExtractWizard()` → `getExtractPrefs()` → 载入数据库 `applyShujukuPrefs(state)`（匹配到已存表名则恢复选中 + 未勾选行 + 展开首个选中表；无记录才 `selectTablesSmart`）→ 任意勾选/展开/切换操作 → 局部重绘前后 `captureExtractScroll` / `restoreExtractScroll` 或 `renderExtractTableList` / `renderExtractWorldList` 内部保存恢复 `scrollTop` → `persistExtractPrefs(state)` → `saveExtractPrefs()` 深合并落盘。
- 表格用表名而非索引作为持久化键（`selectedTables` 存表名数组，`uncheckedRows` 存 `表名::行号`），表格顺序变化也能恢复。
- 「智能预选」按钮（`shujuku-reselect`）是唯一会覆盖用户勾选并清空 `uncheckedRows` 的入口；「全选 / 全不选」同样写回偏好。

### 9.4 3:4 画廊、角色/服装详情、纯服装生成、快捷工作台与历史筛选

- 封面解析：`characterCoverInfo(character)` / `outfitPreviewInfo(outfit)` 返回 `{ blob: 缩略图 || 原图, originalBlob: 原图 || 缩略图, kind, record? }`；外层卡片只读缩略图，灯箱 / 下载 / 发送 / 复现使用 `originalBlob`（经 `reloadWardrobeData()` 加载 `characters` / `outfits` / `history` 后按 `coverHistoryId` / `previewHistoryId` 定位历史图片）。
- 纯服装生成：`generatePureOutfitPreview(outfitId)` 组装 `buildOutfitOnlyPrompt(outfit, { style })`，调用 `generate({ mode: 'outfit-only', outfitId, outfit, prompt, characterIds: [], regenerate, onSuccess, onError })`；`generate()` 在 `isOutfitOnly` 分支绕过 `evaluateTriggers`、角色外貌、`boundLoras` 与固定 `pre/post`，仅把固定 `negative` 与服装负面词拼接；成功后 `onSuccess` 写 `previewBlob/previewThumbBlob/previewHistoryId` 并重绘列表，同时 `addHistory` 记录 `mode: 'outfit-only'`、`outfitIds: [id]`、`characterIds: []`。
- 快捷工作台与主工作台共享 `editorText` / `editorTags`：主编辑区 `onRootInput` / 写入流程 / 清空后调用 `syncQuickEditorText()`；快捷框输入走 `syncQuickEditorText` 反向写回并 `rebuildTagIndex()` / `renderEditor()`。
- 历史筛选：`this.historyFilter` 与 `ui.historyCharacterFilter` 双写；`openHistory()` 内 `matchesFilter(record, filter)` 规则：`all` 全部、`outfit` `outfitIds.length > 0`、`unclassified` 两者均空、`char:<id>` `characterIds.includes(id)`；`openHistoryDetail` 的归类/封面/预览图/移出操作经 `persistRecord` → `addHistory(record)` → `afterMutate()` 刷新缓存、衣柜与筛选栏。

### 9.5 本轮踩过的坑（已修）

1. **`node --check` 对含 `import` 的 `.js` 会假阴性**：`src/ui.js` 出现 `SyntaxError: Unexpected token '{'`（`connectionSectionHtml()` 结尾误写 ``</div>`)}``）时 `node --check src/ui.js` 仍返回 OK，导致浏览器首跑 FATAL `harness stub activated` 超时；改为复制为 `.mjs` 再 `node --check /tmp/chk.mjs` 才定位到真实行号。今后语法校验一律先复制为 `.mjs`。
2. **重复类方法静默覆盖**：重构时旧 `openOutfitDialog` 残留在新定义之后，类方法重复定义合法但后者覆盖前者，导致新服装详情弹窗逻辑不生效；用脚本删除旧块后恢复。改大方法时务必搜索确认只有一个定义。
3. **亮色画廊卡片文字对比度**：`.cps-gallery-overlay` 最初只有半透明渐变（`backgroundColor` 透明），测试的 `effectiveBg` 穿透到浅色卡片底，白字对比度仅 1.29；改为同时设置 `background-color: rgba(8,11,16,0.72)` + 渐变；随后亮色主题原有的 `.cps-badge-gender` 深青字规则又把 overlay 内徽章压到 2.49，追加 `html body .cps-overlay.cps-theme-light .cps-gallery-overlay .cps-badge*` 与 `html body.cps-light-theme .cps-dialog-overlay .cps-gallery-overlay .cps-badge*` 强制白字 + 半透明白底后通过。
4. **嵌套设置分区影响旧断言**：全局服务区把 `connection` 与 `ai` 嵌套进 `global-services`，`querySelectorAll('.cps-settings-section')` 不再只有顶层分区；旧「AI 置顶」断言改为检查首分区为 `global-services`、包含 `connection`/`ai`、`profile` 在 `ai` 之后。
5. **模型下拉命中测试需先滚动到视口内**：AI 卡片移到全局服务区后位于 ComfyUI 连接下方，36 项模型下拉打开时位于滚动容器视口外，`elementFromPoint` 命不中选项；测试在打开后对 `#cps-translation-model` 执行 `scrollIntoView({ block: 'center' })` 再断言。
6. **直接调用 `profileManager` 建档案后需重渲染**：测试里通过模块直接 `createProfile` / `createFixedPreset` / `importWorkflow` 不会刷新设置页，`<select>` 里没有新选项，`__t.set('#cps-profile-select', id)` 设值无效；setup 末尾补 `app.renderSettings({ preserveScroll: true })`。
7. **摘要文案含模型数量**：实时摘要实际格式为 `ComfyUI 已连 · 4模型 | 副 API 就绪`，测试正则需允许可选的 ` · N模型` 段。
8. **搜索框在纵向 Flex 容器中被撑成 180px 高（第十次更新）**：`.cps-searchbox { flex: 1 1 180px }` 在 `.cps-detail-block`（角色详情混搭区）与 `.cps-side-tools`（侧栏提示词预设）中把 flex-basis 当高度，放大镜（`top:50%`）落到输入框下方并产生大块空白；改为 `flex: 0 1 auto; height: auto` 并只在横向搜索行伸展；角色详情混搭搜索框包进 `.cps-searchbox-row.cps-detail-mix-search` 并加计数 `#cps-detail-outfit-count`，`renderOutfitClosetList()` 同步刷新计数；11i 追加侧栏 `#cps-preset-search` 断言，11j 追加角色详情 `#cps-outfit-search` 断言（容器高 ≤46、与 input 高差 ≤4、图标在 input 内且垂直居中偏差 ≤2、`gapToGrid` 0~14px、实时过滤/清空/计数、无 stray icon）。

### 9.6 本轮验证结果

- 语法检查：`index.js` + `src/*.js` 共 19 个 ES Module 与 `.research/cps-browser-test.mjs`（复制为 `.mjs` 后 `node --check`）全部通过。
- `node .research/cps-core.test.mjs`：`CORE TESTS PASS`（新增 9.1 所列单测）。
- `node .research/cps-browser-test.mjs`：**65/65 步骤通过**，无未捕获异常（`console.error` 仅剩既有的死端口 `ERR_CONNECTION_REFUSED` 与测试预期的 `[CPS] …失败` 前缀）。
- 新增 3 个浏览器步骤：11h 设置分区 + 档案显式保存与全量隔离；11i 提取向导滚动保持 / 选择持久化 / 衣柜搜索框布局；11j 3:4 画廊 + 角色与服装详情 + 纯服装生成（断言 mock ComfyUI 收到无人物提示词、不含角色外貌与角色绑定 LoRA、自动成为服装封面、换种子 seed 不同）+ 快捷工作台双人归类（同一条历史进两位角色图库且总历史仅一条）+ 总历史按角色筛选 + 亮色 overlay 对比度 + 390px 移动端 2 列。
- 新增截图：`43-wardrobe-gallery-dark.png`、`44-wardrobe-gallery-light.png`、`45-wardrobe-gallery-mobile-390.png`。

---

## 第十次更新详情（2026-12-16）：搜索框在纵向 Flex 容器中的高度 Bug 修复

### 10.1 真实原因（代码定位）

- `style.css` 中 `.cps-searchbox` 基础规则原本带有 `flex: 1 1 180px; min-width: 120px;`（为横向搜索条准备的伸展规则）。
- 角色详情页「所有服装（衣柜混搭）」的搜索框 `#cps-outfit-search` 直接放在 `.cps-detail-mix`（`display:flex; flex-direction:column`）里；侧栏「提示词预设」的 `#cps-preset-search` 直接放在 `.cps-side-tools`（同为纵向 flex）里。纵向 flex 容器中 `flex-basis: 180px` 作用在主轴高度上，`.cps-searchbox` 容器被撑成 **180px 高**，`<input>` 仍按自身高度停在顶部，放大镜图标 `position:absolute; top:50%; transform:translateY(-50%)` 落到 90px 处（视觉上「跑到输入框下方」），并给下方服装卡片网格造成约 140px 空白。
- 其余搜索框（角色列表 `#cps-character-search`、服装预设 `#cps-outfit-search`、标签库 `#cps-library-search` / `#cps-library-outfit-search`、提取向导 `#cps-x-wi-search` / `#cps-x-shujuku-search`、选择器 `#cps-picker-search`）都位于横向 flex 容器（`.cps-wardrobe-toolbar-right`、`.cps-wardrobe-search-row`、`.cps-library-searchbar`、`.cps-extract-row`），flex-basis 是宽度，所以显示正常。

### 10.2 修改内容

- `style.css`：`.cps-searchbox` 基础规则改为 `position: relative; display: block; flex: 0 1 auto; min-width: 0; min-height: 0; height: auto;`；`> i` 增加 `width:auto; height:auto; margin:0; padding:0; line-height:1; pointer-events:none`；`> .cps-input` 增加 `width:100%; margin:0; box-sizing:border-box; padding-left:29px`；仅在 `.cps-library-searchbar > .cps-searchbox`、`.cps-extract-row > .cps-searchbox`、`.cps-searchbox-row > .cps-searchbox` 保留 `flex: 1 1 180px/240px`；末尾防御块新增 `.cps-searchbox-row`（横向 flex、`gap:8px 10px`、`align-items:center`、子搜索框 `flex:1 1 240px; max-width:none`），并对 `.cps-side-tools > .cps-searchbox, .cps-detail-block > .cps-searchbox` 强制 `flex: 0 0 auto; align-self: stretch; width: 100%; max-width: none; height: auto`。
- `src/ui.js`：`characterDetailHtml()` 中混搭区搜索框改写为与服装预设同套结构 `<div class="cps-searchbox-row cps-detail-mix-search"><div class="cps-searchbox cps-searchbox-sm">…<input id="cps-outfit-search">…</div><span class="cps-meta" id="cps-detail-outfit-count">N / M 件</span></div>`，并用 `filterOutfits(this.outfits, { category: partFilter, query: this.outfitQuery })` 渲染列表；`renderOutfitClosetList()` 在重绘后同步 `#cps-detail-outfit-count` 文本。
- `.research/cps-browser-test.mjs`：11i 末尾新增侧栏 `#cps-preset-search` 布局断言与截图 `47-sidebar-preset-search-fixed.png`；11j 角色详情打开后新增 `#cps-outfit-search` 布局断言（图标 `position:absolute` 且落在 input 内左侧 6~16px、垂直居中偏差 ≤2px、容器高 ≤46 且与 input 高差 ≤4、搜索行高 ≤48、到卡片网格间距 0~14px、无 stray icon、input `paddingLeft>=24`、计数 `/^\d+ \/ \d+ 件$/`、输入不存在关键词后 0 卡片 + 空提示 + `0 / N 件` 且布局仍紧凑、清空后恢复）与截图 `46-outfit-mix-search-fixed.png`。
- 已知说明：随机规则 CRUD 步骤在首轮回归中偶发失败一次（`append mode adds 9 smart daily tags (expected 10, got 11)`），与本次搜索框改动无关，已在该断言处加入临时诊断（仅失败时抛出状态详情）；带诊断重跑 **65/65 通过**，诊断未触发。

### 10.3 验证结果

- 全部 JS（19 个 ES Module + 测试脚本，复制为 `.mjs` 后 `node --check`）通过；`node .research/cps-core.test.mjs` → `CORE TESTS PASS`；`node .research/cps-browser-test.mjs` → **65/65 步骤通过**。
- 截图目视核对：`46-outfit-mix-search-fixed.png`（放大镜在输入框内左侧、搜索框紧凑、计数 `19 / 19 件`、下方紧接服装卡片网格无空白）、`47-sidebar-preset-search-fixed.png`（侧栏搜索框紧凑、图标内嵌、紧接排序下拉框）。

---

## 第十一次更新详情（2026-12-16）：角色与衣柜 MOSS 联动升级与提示词预览补全

### 11.1 修改内容

- **`src/extractPrompts.js`**：保留 JSON 输出结构与 `parseExtractionResponse` / `normalizeExtractionResult` 契约不变；`EXTRACT_STYLES` 的 moss 条目 `description` / `rules` 改为单短语无句号口径；新增导出 `MOSS_EXTRACTION_RULES`（6 条：`【单短语无句号格式】`、`【外貌：去网文虚词转客观视觉词】`、`【服装：颜色 + 材质纹理 + 版型剪裁 + 关键结构细节】`、`【服装字段绝对纯净可双用】`、`【禁写画风 / 构图 / 人数 / 背景 / 光影】`、`【同角色同类服装去重合并】`）；`buildExtractSystemPrompt({ style, splitSetParts })` 仅在 `spec.id === 'moss'` 时追加「## MOSS 自然语言人物与衣柜提取规范（必须逐条遵守）」区块，Tag / Anima / NAI 提示词不受影响。
- **`src/wardrobe.js`**：新增导出 `OUTFIT_ONLY_MOSS_TEMPLATE`、`stripOutfitWearingText()`（剥离 `She/He/They wears|wearing|dressed in|clad in`、`wearing`、`a girl/woman/boy/man/lady/character/person in|wearing` 前缀与 `on her|his|their body`）、`normalizeMossSegment(text, { stripWearing })`、`normalizeMossOutfitText()`、`normalizeMossAppearanceText()`、`sanitizeOutfitPromptForPure()`、`buildOutfitOnlyMossPrompt()`、`endsWithWearing()`、`composePureOutfitPrompt(outfits, { moss })`、`composeWardrobeWritePrompt({ character, outfits, includeAppearance, moss, existingText, mode })`；`buildOutfitOnlyPrompt(outfit, { style, template, promptOverride })` 的 moss 分支改为 `override || buildOutfitOnlyMossPrompt(cleanPrompt, { template })`，负面词保持 `person, human, woman, man, girl, boy, model, mannequin, face, head, body, hands, arms, legs, skin, wearing`；`composeWardrobePrompt` 旧逗号逻辑保持不动。
- **`src/ui.js`**：
  - 写入：`isMossComposition(character, outfits)` 判断是否 MOSS 拼接；`writeMossWardrobePrompt()` / `writeMossPlainPrompt()`；`writeCharacterAppearance`（MOSS 外貌先 `normalizeMossAppearanceText`）、`writeCharacterRecommended`、`writeOutfitFlow`、`writeMixedOutfitsFlow` 在 MOSS 下走 `composeWardrobeWritePrompt`（替换模式 `{appearance}, wearing {outfit1} and {outfit2}` / `…, {outfit2}, and {outfit3}`；追加模式已有外貌只追加服装、已有非 `wearing` 结尾文本自动 `, wearing ` 衔接、末尾已是 `wearing` 则不重复、已存在服装去重；角色 `autoApplyBoundLoras` 触发词照旧追加）；Tag / Anima / NAI 走旧逻辑。
  - 预览：构造器新增 `mixPreviewCollapsed` / `mixPreviewForcedOpen` / `expandedOutfitPromptIds`；新增 `mixPreviewHtml({ character })`（`#cps-mix-preview`，头部 `.cps-prompt-preview-toggle[data-action="wardrobe-preview-toggle"]` + `.cps-prompt-preview-actions` 内 `wardrobe-preview-copy[data-preview-scope="pure|final"]`，正文 `.cps-prompt-preview-row` 展示 `#cps-mix-preview-pure`（纯服装拼接）与角色页的 `#cps-mix-preview-final`（外貌 + 服装最终写入））、`copyMixPreview(scope)`、`toggleOutfitPromptPreview(id)`、`copyOutfitPromptText(id)`；选中 ≥ 1 件自动展开、未选时折叠条（点击可临时展开空态提示）；`characterDetailHtml()` 与 `outfitClosetPageHtml()` 分别在 `#cps-outfit-closet-list` 上方插入该面板；`character-select` / `outfit-mix-toggle` / `outfit-mix-clear` / `character-back` 重置折叠状态。
  - 服装卡片：`outfitCardHtml()` 描述 `<span class="cps-outfit-prompt" title="{完整提示词}">`，操作栏新增 `[data-action="outfit-prompt-preview"]`（眼睛图标 `预览` / `收起`，`aria-expanded`），展开时在卡片内插入 `.cps-outfit-prompt-full[data-prompt-panel="{id}"]`（`.cps-outfit-prompt-full-text` + `outfit-prompt-copy` / `outfit-prompt-preview`）；`onRootClick` 点击 `.cps-outfit-card .cps-outfit-prompt` 直接切换原地预览、不打开编辑弹窗。
  - 编辑服装弹窗：`state.purePromptOpen / purePromptDirty`；在 `.cps-outfit-preview-actions` 下方插入 `#cps-outfit-pure-prompt-panel`（`pure-prompt-toggle` 折叠头、`pure-prompt-reset`「恢复默认模板」、`#cps-outfit-pure-prompt` textarea、`#cps-outfit-pure-prompt-note` 提示「随「服装描述」与「风格」实时更新」/「已手动修改」）；`refreshPurePrompt({ force })` 随 `#cps-outfit-prompt` 输入与 `#cps-outfit-style` 切换刷新，手改后不被联动覆盖；点击生成时读取 textarea 作为 `promptOverride` 传给 `generatePureOutfitPreview()`，`buildOutfitOnlyPrompt(outfit, { style, promptOverride })` 优先使用手改提示词；不写回 `outfit.prompt`。
  - 提取弹窗：`extractConfigHtml()` 把原 `.cps-extract-advanced` 改为配置区 `.cps-extract-switches` 下方的显眼 `#cps-extract-prompt-entry`（`查看 / 编辑内置提取提示词（含人物与衣柜规则）` + `#cps-extract-prompt-meta`「当前：{风格} · {拆分状态}」+ `toggle-advanced` 展开/收起 + 展开后 `#cps-x-prompt` 与 `reset-prompt`「恢复内置默认」）；`handleExtractCheck` 切换 `style` 或 `split-parts` 时清空 `systemPromptOverride` 并重绘，使内置提示词预览实时同步。
- **`style.css`**：在移动端媒体查询前新增 `.cps-prompt-preview*`（面板/折叠头/复制按钮/预览代码块 `background: var(--cps-bg-raised); color: var(--cps-ink); font-family: var(--cps-mono)`）、`.cps-outfit-prompt-full*`、`.cps-outfit-card.is-prompt-open`、`.cps-outfit-pure-prompt*`、`.cps-extract-prompt-entry*` 样式；亮色双前缀覆盖（代码块/文本框 `#f3efe7` / `#1d222b` / `#d3cbbb`，次级文字 `#3a4352`）；`<=768px` 下预览头/入口按钮换行不溢出。
- **测试**：`.research/cps-core.test.mjs` 追加 `MOSS_EXTRACTION_RULES`、MOSS 系统提示词关键词与 Tag/Anima/NAI 隔离、`normalizeMossSegment/Outfit/Appearance`、`stripOutfitWearingText`、`sanitizeOutfitPromptForPure`、`endsWithWearing`、`composePureOutfitPrompt`、`composeWardrobeWritePrompt` 全场景、`buildOutfitOnlyMossPrompt` 与 `promptOverride`、原 `outfit.prompt` 不被修改；`.research/cps-browser-test.mjs` 更新 11j 纯服装断言与 `guToken` 大小写、搜索框到网格间距断言，并新增第 66 步（详见 11.3）。

### 11.2 本轮踩到的坑（已修）

1. **11j 搜索行到网格间距断言过严**：插入折叠态 `#cps-mix-preview` 后 `gapToGrid` 由 ~8px 变为 ~50px，原 0~14px 断言失败；改为校验 `row.nextElementSibling.id === 'cps-mix-preview'`、行到预览条 ≤ 14、预览条高 ≤ 46、行到网格 ≤ 72。
2. **`character-select` 清空 `mixOutfitIds`**：测试原以为服装预设页勾选的 2 件会带入角色详情，实际为 0；改为断言进入详情后为空、再在详情衣柜勾选 2 件。
3. **`guToken` 大小写敏感**：MOSS 外貌写入归一化把 `A slender…` 变 `a slender…`，快捷工作台同步与 `quickPosCompact` 比对改为 `toLowerCase()`。
4. **绑定 LoRA 触发词追加**：顾采薇 `autoApplyBoundLoras` 开启，混合写入实际末尾多 `, testtrigger`；期望值按 `autoLora && trigger` 拼接，预览面板仍只显示外貌 + 服装。
5. **亮色 `--cps-muted` 对比度 4.112**：新增 `.cps-meta` / 说明文字在亮色浅底上不足 4.5，亮色覆盖追加 `#3a4352`。
6. **重复 id**：纯服装提示词区外层 div 与 textarea 同名 `#cps-outfit-pure-prompt`，外层改为 `#cps-outfit-pure-prompt-panel`。
7. **`wardrobe.js` 小修**：`appendPureOutfits` 中 `endsWithWearing(base)` 分支简化为 `` `${base} ${missing.join(', ')}` ``。

### 11.3 验证结果与截图

- 语法检查：`index.js` + `src/*.js` 共 19 个 ES Module 与 `.research/cps-core.test.mjs` / `.research/cps-browser-test.mjs`（复制为 `.mjs` 后 `node --check`）全部通过。
- `node .research/cps-core.test.mjs` → `CORE TESTS PASS`。
- `node .research/cps-browser-test.mjs` → **66/66 步骤通过**，无未捕获异常（`console.error` 仅既有的死端口 `ERR_CONNECTION_REFUSED` 与测试预期的 `[CPS] …失败` 前缀）。
- 第 66 步「MOSS 提取规则 + 智能拼接写入 + 纯服装模板 + 三处提示词预览 + 双主题对比度」覆盖：
  - 服装预设页 `#cps-mix-preview` 初始折叠条（无 body、复制禁用、位于混搭槽之后与 `#cps-outfit-closet-list` 之前、头部含「提示词预览」「已选 0 件」）、未选展开空态提示；新建旧格式服装 `酒红真丝睡袍`（`A wine-red silk robe with lace trim.`）与 `白色百褶裙`（`She wears a white pleated skirt;`），勾选 1 件自动展开、纯服装预览为 `a wine-red silk robe with lace trim`（无 final 行、头部 `已选 1 件 · MOSS 自然语言拼接`、note 含 `, wearing `）；勾选 2 件纯预览 `a wine-red silk robe with lace trim, a white pleated skirt`；一键复制 toast「已复制提示词预览」且剪贴板文本一致；折叠/再展开。
  - 角色详情（顾采薇 `style: 'moss'`）：详情衣柜勾选两件后 `#cps-mix-preview` 自动展开并紧邻 `#cps-outfit-closet-list`，`#cps-mix-preview-pure` 与 `#cps-mix-preview-final` 精确等于 `{normalized appearance}, wearing a wine-red silk robe with lace trim and a white pleated skirt`，两行标签 `纯服装拼接` / `外貌 + 服装最终写入`，复制 final 校验剪贴板；暗色对比度（代码块/标签/标题/说明 ≥ 4.5），截图 `48-wardrobe-mix-preview-dark.png`。
  - MOSS 写入：混合替换 `outfit-combine-write[data-mode="replace"][data-with-character="1"]` → 编辑区等于最终预览（+ 触发词），两件服装原 `prompt` 未变；既有文本 `a young woman standing by the window.` 追加单件 → `…, wearing a wine-red silk robe with lace trim`，再追加第二件 → 末尾 `, wearing a white pleated skirt`；`1girl, wearing` 追加不重复 `wearing`；重复追加提示「已经在编辑区里了」且文本不变；推荐装替换按 `recommendedOutfitsFor` 期望值精确相等且原 `prompt` 不变；仅外貌替换为归一化外貌（小写开头、无句号）+ 可选触发词。
  - 服装卡片：描述 `title` 为完整提示词、眼睛按钮含「预览」且 `aria-expanded="false"`、默认无 `[data-prompt-panel]`；点击展开 `.cps-outfit-prompt-full-text` 等于完整提示词、卡片 `is-prompt-open`、`aria-expanded="true"`、暗色对比度；`outfit-prompt-copy` toast「已复制服装」且剪贴板一致；点击描述区域同样原地展开且不打开编辑弹窗（`lastDialog()` 为 false）；再点收起。
  - 编辑服装弹窗：`#cps-outfit-pure-prompt` 为 TEXTAREA、默认值等于 `buildOutfitOnlyPrompt({ prompt: 'A wine-red silk robe with lace trim.' }, { style: 'moss' }).positive`（以 `Commercial e-commerce flat-lay product photography of a wine-red silk robe with lace trim, neatly laid flat on a clean matte light-beige linen backdrop` 开头、以 `centered top-down view` 结尾、不含 `she wears|wearing`）；面板 `#cps-outfit-pure-prompt-panel` 为 `is-open`、紧跟在 `.cps-outfit-preview-actions` 之后、有「恢复默认模板」与联动说明；改描述为 `She wears a black velvet evening dress.` → textarea 联动并剥离 `She wears`；折叠/展开；手改 textarea 后 note 含「已手动修改」、再改描述不覆盖；点「恢复默认模板」toast「已恢复默认纯服装生图提示词模板」且重新同步；再手改 `hand edited flat lay prompt for wine-red robe` 后点「生成纯服装预览图（无人物）」，断言 mock ComfyUI 正面精确等于手改提示词、负面含 `person, human, woman`、原 `prompt` 不变、`previewHistoryId` 更新；截图 `50-outfit-pure-prompt-dialog.png`。
  - 提取弹窗：`#cps-extract-prompt-entry` 位于 `.cps-extract-config` 内、紧跟 `.cps-extract-switches` 之后，标题含「查看 / 编辑内置提取提示词（含人物与衣柜规则）」与 `#cps-extract-prompt-meta`「当前：…」；展开后 `#cps-x-prompt` 出现；切 `style=moss` 实时含「MOSS 自然语言人物与衣柜提取规范」及单短语/去虚词/纯服装/禁画风/去重合并关键词，切 `split-parts` 同步「用户已开启「拆分套装为散件」」/「用户未开启套装拆分」与 meta，临时微调 `【临时微调】` 后切 `style=tag` 自动刷新为 Tag 提示词（不含 MOSS 区块与微调内容），切回 moss 微调后点「恢复内置默认」清除微调；暗/亮对比度（标题/textarea/按钮/meta ≥ 4.5），截图 `51-extract-prompt-entry-dark.png`、`52-extract-prompt-entry-light.png`。
  - 亮色主题：角色详情预览面板仍展开且 final 正确、亮色对比度（代码块/标签/标题/说明）、截图 `49-wardrobe-mix-preview-light.png`；亮色下服装卡片原地预览与编辑服装弹窗纯服装提示词框对比度均 ≥ 4.5。
- 新增截图：`48-wardrobe-mix-preview-dark.png`、`49-wardrobe-mix-preview-light.png`、`50-outfit-pure-prompt-dialog.png`、`51-extract-prompt-entry-dark.png`、`52-extract-prompt-entry-light.png`。

---

## 第十二次更新详情（2026-12-17）：卡片极限瘦身 + 角色卡绑定与自动切换 + 剧情生词闭环

### 12.1 数据结构改动点

- `characters` 表（IndexedDB，`normalizeCharacter` 归一化，无需升版本号）：新增 `boundCardKey: string`（单人 `card:${avatar || name}`，无 avatar 回退 `card:${name}`；群聊 `group:${groupId}`；`""` = 未绑定 / 全局通用；**绝不用 `characterId` 数组下标**）与 `boundCardName: string`（角色卡显示名）。旧数据缺字段时按 `""` 平滑兼容；随全量 JSON 备份导出/导入与 `onClean` 清理。
- `outfits` 表：**不新增绑定字段**，始终全局共享（跨角色卡可见、可混搭）。
- `CHARACTER_SOURCE_TYPES`：新增 `{ id: 'story', label: '剧情生成' }`，用于剧情生词自动入库的新角色。
- `extensionSettings['st-comfy-prompt-studio'].ui`（`buildDefaultSettings()` 与 `uiDefaults()` 同步）：新增 `characterCardScope: 'current'`、`storyPromptStyle: 'moss'`、`storyPromptAutoCharacter: true`、`storyPromptAutoOutfit: false`、`storyPromptMatchScope: 'card-first'`。
- 角色卡切换事件：`stIntegration.getActiveStCardInfo()` 读取 `SillyTavern.getContext()`（群聊 `groupId` / `groups`；单人 `characters[characterId]` 的 `avatar` / `name` 回退 `name2`）；`subscribeStCardChanges()` 监听 `ctx.eventTypes.CHAT_CHANGED` 与 `CHARACTER_SELECTED`，并在 `ui.open()` 时主动校准一次。

### 12.2 修改文件清单

- `src/wardrobe.js`：`CHARACTER_SOURCE_TYPES` 增 `story`；新增 `normalizeStCardKey` / `buildStCardKey` / `characterBoundCardKey` / `countUnboundCharacters`；`normalizeCharacter` 保留 `boundCardKey` / `boundCardName`；`filterCharacters` 支持 `cardKey`（`__unbound__`）；`mergeCharacterWithExisting` overwrite 保留绑定。
- `src/extractPrompts.js`：新增 `STORY_PROMPT_MARKER` / `STORY_PROMPT_INPUT_MARKER` / `STORY_OUTFIT_CATEGORIES` / `buildStoryPromptSystemPrompt` / `buildStoryPromptUserPrompt` / `normalizeStoryPromptResult` / `parseStoryPromptResponse`。
- `src/stIntegration.js`：新增 `getActiveStCardInfo` / `subscribeStCardChanges` / `generateStoryPrompt`（统一走 `requestAiCompletion`）。
- `src/profileManager.js`：`ui` 默认值新增 5 个字段。
- `src/ui.js`：服装卡 / 角色卡瘦身 DOM、`characterScopeSegmentHtml` / `unboundBannerHtml` / `bindAllUnboundCharactersFlow`、`characterBoundCardOptionsHtml` / `resolveBoundCardSelection`、角色详情与新建弹窗「所属角色卡」、`openStoryPromptDialog` / `applyStoryPromptResult` / `renderStoryResult`、`refreshActiveStCard` / `handleStCardChanged` / `characterScopeState`、工具栏与快捷工作台「剧情生词」入口、`applyExtractionResult` 新建角色自动绑定当前卡。
- `style.css`：末尾追加「Turn 13」整块（角色 / 服装紧凑网格、单行遮罩、右上角圆形图标按钮、不折行底部按钮、scope 分段胶囊、未绑定提示条、剧情生词弹窗与双主题徽章对比度、移动端适配）。
- `.research/cps-harness-stub.js` / `.research/cps-harness-server.mjs`：`avatar: 'A.png'`、`CHAT_CHANGED` / `CHARACTER_SELECTED` 事件、`mockStoryPromptResult` / `mockOpenAiStoryResult` 与 `[CPS_STORY_PROMPT]` 分支。
- `.research/cps-core.test.mjs` / `.research/cps-browser-test.mjs`：单测与第 67 步端到端断言（详见 12.3）。
- `README.md`、`HANDOFF.md`。

### 12.3 验证结果与截图

- 语法检查：`index.js` + `src/*.js` 共 19 个 ES Module 全部通过（复制为 `.mjs` 后 `node --check`）。
- `node .research/cps-core.test.mjs` → `CORE TESTS PASS`。
- `node .research/cps-browser-test.mjs` → **67/67 步骤通过**，无未捕获异常。
- 第 67 步「卡片瘦身几何 + 角色卡绑定自动切换 + 剧情生词闭环」覆盖：
  - **卡片瘦身几何**：外层角色卡宽 ≤ 165px、网格间距 8~14px、3:4 比例、遮罩高度占卡片 20%~30%、占位卡面无 `.cps-gallery-summary`、遮罩不含简介、仅 2 行信息、右上角 2 个圆形图标按钮；服装卡（服装预设外层与角色详情 `#cps-outfit-closet-list`）宽 ≤ 150px、遮罩高 ≤ 36px 且仅 1 个单行名称子元素、不含 `来源：` / 部位徽章、`title` 含名称 + 部位标签 + 完整英文提示词、底部按钮区高 ≤ 38px、恰好 3 个按钮（`写入` / `替换` / `预览`）且不折行、编辑/删除位于封面右上角圆形按钮、勾选框保留；暗 / 亮截图 `53-compact-cards-dark.png`、`54-compact-cards-light.png`。
  - **角色卡绑定与自动切换**：模拟 `ctx.characters = [{ name: '都市物语', avatar: 'A.png' }, { name: '学园日常', avatar: 'B.png' }]` 并 `emit('chat_changed')`；直接写入未绑定旧角色 `legacy_unbound_1`（`boundCardKey: ''`）与 B 卡角色 `card_b_char_1`（`card:B.png`）后刷新，断言当前视图仅显示 A 卡角色（顾采薇等）、分段胶囊文案 `当前卡：都市物语 · 3` / `全部角色 · 5`、未绑定提示条「库中有 1 个未绑定旧角色」、legacy 角色不出现（截图 `55-card-scope-unbound-dark.png`）；点击「全部归入当前卡」后断言 legacy 角色 `boundCardKey === 'card:A.png'` / `boundCardName === '都市物语'`、提示条消失、角色出现在当前视图；打开顾采薇详情后切到 B 卡（`characterId = 1` + `emit('chat_changed')`），断言 `activeStCard.cardKey === 'card:B.png'`、角色详情自动关闭返回新卡画廊、列表显示 `B卡角色·林晓` 且不含顾采薇、`outfits` 数量不变（全局共享）；切到「全部角色」断言同时包含两卡角色与未绑定角色、每张卡显示 `.cps-card-owner` 归属标签（截图 `56-card-scope-all-dark.png`）；切回 A 卡与当前视图。
  - **剧情生词闭环**：重置聊天为含顾采薇 + 林晓 + 1 条 `is_system` 系统块；配置副 API 后从快捷工作台打开「剧情生词」弹窗，断言顶部路由徽章含 `副 API`、默认勾选「新角色自动入库」、默认不勾「新服装入库」、4 种目标风格、快捷条数 `3 / 5 / 10 条`、默认 `card-first`、编辑器工具栏也存在剧情生词入口；选 5 条并填额外补充 `近景特写` 后点击生成，断言结果徽章同时出现绿色「库内直取：顾采薇」与蓝色「新建入库：林晓」、最终提示词精确使用 IndexedDB 中顾采薇原始 `appearance`（**不含 AI 篡改的 `WRONG AI APPEARANCE`**）、含库内汉服服装短语与新角色外貌 `a petite teenage girl with short black bob hair, bright amber eyes and fair skin`、`, wearing a cream knit cardigan and navy pleated skirt`、场景描述与补充；聊天预览不含系统块；副 API 请求体含 `[CPS_STORY_PROMPT]` 与 `顾采薇`；断言新角色已写入 `characters` 表（`boundCardKey: 'card:A.png'`、`boundCardName: '都市物语'`、`sourceType: 'story'`、`style: 'moss'`、ID 与徽章 `data-id` 一致）、`outfits` 数量不变、角色画廊 +1；暗 / 亮主题下绿色 / 蓝色徽章、归类说明、最终提示词框与配置勾选项对比度均 ≥ 4.5，截图 `57-story-prompt-dark.png`、`58-story-prompt-light.png`；点击「写入编辑区（替换）」断言编辑区与快捷工作台文本同步、`pendingClassifyCharacterIds` 同时包含顾采薇与新角色、快捷工作台出现 2 个归类徽章；随后点击「写入并直接出图」，断言新生成记录 `characterIds` 同时包含两位角色 ID、总历史仅 1 条、两位角色图库均出现该图、`positive` 含穿着短语、出图后待归类清空。
- 新增截图：`53-compact-cards-dark.png`、`54-compact-cards-light.png`、`55-card-scope-unbound-dark.png`、`56-card-scope-all-dark.png`、`57-story-prompt-dark.png`、`58-story-prompt-light.png`。
- 本轮踩坑（已修）：① `page()` 辅助函数自身已包裹 `(async () => { ... })()`，测试里再套一层 IIFE 会让内层 Promise 未被等待而返回空；② 第 66 步服装卡片 `title` 断言原以为手动新建服装有来源角色，实际 `buildOutfitSourceBadge` 对非 `set` 且无 `sourceCharacterId` 的手动服装返回空，改为断言部位标签；③ 第 67 步「写入并直接出图」后 `waitFor` 原只等 `previewResult.record.characterIds.length === 2`，会命中上一轮双人记录，改为等待记录 `id` 变化。

## 第十三次更新详情（2026-12-17）：移动端 390×844 六项交互与排版修复

### 13.1 数据结构 / 版本变化

- IndexedDB 保持 **v4**，无 store / 索引变化；`extensionSettings` 无新增字段、无迁移。
- `manifest.json`：`version` `1.0.0 → 1.1.0`（`minimum_client_version` 仍为 `1.18.0`）。
- 新增运行期状态（不持久化）：`ui.js` 的 `combobox`（`createComboboxManager` 实例）、`mobileSidebarOpen`（移动端抽屉开关，默认 `false`）、`wasMobileViewport`（断点变化检测）、`ruleLoraOptions`（触发器编辑器打开时写入的 LoRA 候选）；`workflowVisualizer.js` 的 `mobileTab`（`list | canvas | inspector`）、`activePointers` / `pinchState`（双指缩放）。

### 13.2 修改文件清单

- **新增** `src/combobox.js`：`comboControlHtml` / `createComboboxManager` / `closeGlobalCombobox`；`#cps-combo-popover` 浮层、`pointerdown` 选中、首次打开展示全部候选、键入过滤、清除 `×`、键盘导航、`position()` 上下翻转、亮/暗主题样式类。
- **修改** `src/ui.js`：引入并挂载 combobox；删除 `datalistsHtml()` / `datalistOptions()`；设置页 6 个字段与触发器 LoRA 字段改用 `comboControlHtml()`；新增 `isMobileViewport()` / `syncMobileViewport()` / `comboListFor()`；`applyShellState()` 移动端侧栏抽屉逻辑；`shellTemplate()` 新增 `.cps-sidebar-scrim` 与 `.cps-sidebar-close`；`handleAction` 新增 `close-sidebar-drawer` 并调整 `toggle-sidebar`；`open()` / `switchTab()` / `loadEditorPreset()` 复位抽屉；`renderSettings()` 开头关闭浮层。
- **修改** `src/workflowVisualizer.js`：移动端全屏结构（`.cps-viz-head-meta` / `.cps-viz-head-status` / `.cps-viz-zoom-tools` / `.cps-viz-close` / `.cps-viz-mobile-tabs` / `.cps-viz-nodelist` / `data-mobile-view`）；`setMobileTab()` / `renderNodeList()` / `updateNodeListSelection()`；`selectNode()` 自动切属性；双指缩放与 `resizeHandler`；资产字段与 rgthree 槽位改用 combobox；导出 `getVisualizerCapabilities()`；`close()` 关闭浮层。
- **修改** `src/workflowVisualizer.js` 的 `controller` 增加 `caps` 供 `getVisualizerCapabilities()` 返回（`close()` 时随 `activeVisualizer = null` 清空）。
- **修改** `style.css`：文件末尾追加「Turn 14」块（combobox 控件与浮层 + 亮色覆盖、`.cps-lora-add-row`、可视化桌面辅助隐藏、设置间距修复 `.cps-ai-url-row` / `.cps-style-options-4`、侧栏抽屉基础与 `@media (max-width: 768px)` 抽屉/遮罩/关闭按钮/工具栏换行/角色顶栏紧凑重排/全屏可视化三段式与三视图/节点卡片/分段标签/缩放工具）。
- **修改** `index.js`：`removeEntryPoints()` 增加 `#cps-combo-popover` 清理。
- **修改** `manifest.json`：`version: "1.1.0"`。
- **修改** `.research/cps-browser-test.mjs`：旧断言适配（datalist → combobox、`app.combobox.optionsFor()`、`datalist` 数量为 0）；新增第 68 步 `390×844` 专项（含 `tapSelector` / `expandSection` 辅助与 7 张截图 `59`–`65`）。
- **同步文档** `README.md`、`HANDOFF.md`。
- 未改动：`src/db.js`、`src/profileManager.js`、`src/comfyApi.js`、`src/workflowEngine.js`、`src/wardrobe.js`、`src/extractPrompts.js`、`src/stIntegration.js`、`src/packManager.js`、`src/tagImport.js`、`src/randomRules.js`、`src/tagAutocomplete.js`、`src/editorGlossary.js`、`src/loreDatabaseAdapter.js`、`src/uiKit.js`、`src/defaultData.js`、`src/promptParser.js`。

### 13.3 验证结果与截图

- 语法检查：`index.js` + `src/*.js` 共 **20 个 ES Module** 与 `.research/cps-browser-test.mjs`（复制为 `.mjs` 后 `node --check`）全部通过。
- `node .research/cps-core.test.mjs` → `CORE TESTS PASS`。
- `node .research/cps-browser-test.mjs` → **68/68 步骤通过**（`EXIT=0`），无未捕获异常。
- 第 68 步「移动端 390×844 专项：自定义下拉 / 全屏可视化 / 副 API 间距 / 角色顶栏 / 标签工作台抽屉」覆盖：
  - **自定义下拉**：CDP 真实点按 `#cps-lora-search` → `#cps-combo-popover` `display: flex`、`zIndex 99999`、`position: fixed`、3 个候选、首项高度 ≥ 40px、浮层完全在视口内、`aria-expanded=true`，截图 `59-mobile-combobox.png`；点按 `detail_tweaker.safetensors` 后输入值更新、浮层 `hidden` 且 `display: none`、`aria-expanded=false`、清除按钮出现；`#cps-vae` 预填 `sdxl_vae.safetensors` 后点按箭头仍展示全部候选（`> 1`，含 `Automatic` 与当前值）且当前项 `.is-selected` 高亮，点按 `Automatic` 选中并关闭；可视化检查器内 `lora_name` 输入框同样点按弹出 3 个 LoRA 并选中关闭。
  - **全屏工作流可视化**：`.cps-viz` 为 390×844（与视口一致）、`position: fixed`、`flex-direction: column`、`top/left = 0`；顶栏与底栏都在视口内；内容区高度 ≥ 300 且 `overflow: hidden`；关闭按钮可见；标题「工作流可视化」；顶栏占位符状态非空；分段标签 `display: flex`；默认 `data-mobile-view="list"` 且 11 张节点卡片，截图 `60-mobile-viz-list.png`；点按 `#9` 卡片自动切到 `inspector` 并显示 `LoraLoaderModelOnly` 参数（含 combobox 资产字段）；切到 `canvas` 后 `.cps-viz-stage` 高度 ≥ 320px、宽 ≥ 380px、缩放工具可见、11 节点 + 连线，截图 `61-mobile-viz-canvas.png`；画布点选节点 `#1` 自动切回 `inspector` 并显示 `CheckpointLoaderSimple` 的 `ckpt_name`；点顶栏关闭 `×` 后浮层与下拉一起关闭。
  - **副 API 间距**：`#cps-api-url-preview` 底部到 `label[for="cps-translation-path-mode"]` 顶部 `gap = 12px`（≤ 40px），`.cps-ai-url-row` 纵向排列，`.cps-field-grow` 高 98px、路径模式字段高 82px（修复前被 `flex-basis: 320px` 撑到 320px），截图 `62-mobile-api-spacing.png`。
  - **角色顶栏**：`.cps-wardrobe-head` 高 80px（≤ 150px）、`#cps-wardrobe-meta` 高 15px 单行且 `white-space: nowrap`、与「从世界书 / 数据库提取」按钮、标题、子页签均无矩形重叠，按钮在视口内，截图 `63-mobile-wardrobe-head.png`。
  - **标签工作台默认视图与抽屉**：进入工作台默认 `is-sidebar-collapsed`、无 `is-sidebar-drawer-open`、侧栏 `pointer-events: none` 且右边界 ≤ 1（实测 -12），`.cps-editor-surface` 宽 366px（≥ 320），工具栏 `scrollWidth === clientWidth`、工作台无横向溢出、工具按钮全部在视口内，截图 `64-mobile-workbench-default.png`；点侧栏切换按钮后 `is-sidebar-drawer-open`、侧栏 300px 从左侧覆盖、`opacity: 1`、遮罩 `display: block` 且 `rgba(4, 6, 10, 0.58)`、抽屉右上关闭按钮可见，截图 `65-mobile-workbench-drawer.png`；点遮罩与点抽屉 `×` 均可收起（`is-sidebar-collapsed`、遮罩 `display: none`）。
- 旧步骤适配：第 12 步（连接刷新数据）改为断言 `app.combobox.optionsFor()` 候选数（模型 4 / LoRA 3 / CLIP 3）与页面内 `datalist` 数量为 0；第 15 步（可视化增强）改为用 `app.combobox.optionsFor(input)` 读取 LoRA / UNet / Checkpoint / rgthree 槽位与空能力兜底候选（1 条当前值）；第 42 步与 11e 移动端 Portal 在「移动端默认收起侧栏」下继续通过（`13-mobile.png` 为收起态、`13b-mobile-sidebar-collapsed.png` 为抽屉打开态、`39-mobile-occlusion-fixed.png` 无遮挡）。
- 本轮踩坑（已修）：① 后台 headless 标签页里程序化 `input.focus()` 只设置 `activeElement`、不派发 `focusin`，首次运行第 68 步时下拉未弹出；改用 CDP `Input.dispatchMouseEvent` 真实点按后通过，并验证 `pointerdown` 选中不会因 blur 丢失；② 移动端工作台默认处于「胶囊」编辑模式，`#cps-editor-text` 为 `display:none` 宽 0，宽度断言改测可见的 `.cps-editor-surface`；③ 切到角色与衣柜时滚动容器保留了之前测试的 `scrollTop`，截图 63 看不到顶栏，断言前先把 `#cps-wardrobe-root.scrollTop` 归零。

---

## 第十四次更新详情（2026-12-17）：提取向导升级 / 双层防重 / 批量删除 / 暖奶油咖色桌面与手机端深度适配

### 14.1 数据结构 / 算法 / 版本变化

- IndexedDB 保持 **v4**，无 store / 索引变化；`extensionSettings.extractPrefs` 新增字段（全部向后兼容，旧数据缺省补默认值）：
  - `mode`：`'both' | 'characters' | 'outfits'`，默认 `'both'`；
  - `attachRecent`：布尔，默认 `false`；`attachCount`：`0..20` 整数，默认 `3`；
  - `shujuku.columnOverrides`：对象 `{ "表名::列名": "include" | "exclude" }`，手动覆盖优先于全局 `excludeLongText`。
- `manifest.json`：`version` `1.1.0 → 1.2.0`（`minimum_client_version` 仍为 `1.18.0`）。
- **服装本地相似度防重算法**（`src/extractPrompts.js`）：
  1. 名称归一化 `normalizeOutfitName`（去空白/标点、转小写）与核心衣物词 `outfitNameCore`（剥离颜色词如 `酒红/酒红色/黑色/白色/淡青`、材质词如 `真丝/丝绸/棉/麻/雪纺/针织/皮革/蕾丝/缎面`、版型虚词如 `长款/短款/修身/宽松/新款` 等修饰，剩余核心词如 `睡袍`、`连衣裙`、`校服`）；
  2. 名称相似度 `outfitNameSimilarity`：规范化全等 = 1；核心词相等或一方包含另一方 = 0.86~0.92；核心词按字符二元组 Dice / 词集合 Jaccard 计算；否则整名二元组 Dice；
  3. 提示词相似度 `outfitPromptSimilarity`：英文 `prompt` 小写分词、去停用词与穿戴/画风词（`a/an/the/wearing/with/and/of/in/on/…`、`she/he/girl/woman/anime/realistic/…`），取实词集合 Jaccard；
  4. 综合分 `outfitSimilarity = 0.55 * 名称相似度 + 0.45 * 提示词相似度`，同 `category` 加 0.06、同 `sourceCharacterName` 加 0.04，封顶 1.0；
  5. 决策 `findOutfitDuplicate(outfit, wardrobe)`：若 AI 返回的 `matchedOutfitId` 命中衣柜现有 id，直接判定重复（`score: 1, reason: 'matchedId'`）；否则取综合分最高且 ≥ `OUTFIT_DUP_THRESHOLD = 0.66` 的现有服装；`matchOutfitsAgainstWardrobe` 对预览列表逐条计算 `dup`；`buildOutfitCatalog(outfits, { preferredNames, limit = 120 })` 生成注入提示词的衣柜目录（与待提取角色同来源的优先列出，最多 120 件）。
- **人物防重**：预览阶段按 `normalizeOutfitName`（姓名同口径）匹配角色库，命中即 `exists: true` 且默认 `strategy: 'skip'`；可选 `overwrite`（`mergeCharacterWithExisting` 覆盖外貌与资料）或 `append`（保留原外貌仅追加新服装到 `recommendedOutfitIds`）。
- **入库语义**：`characters` 模式不处理任何服装；`outfits` 模式不处理角色；`outfits` 模式顶层 `outfits` 在前、角色自带 outfits 展平在后；`overwrite` 原地更新保留原 `id/createdAt/sourceCharacterId/sourceCharacterName`，不产生重复件；toast 追加「覆盖更新 N 件服装」「跳过 K 件重复服装」。

### 14.2 修改文件清单

- **修改** `src/extractPrompts.js`：提取模式 / 附加正文 / 衣柜目录与硬规则 / 相似度与重复匹配 / 模式归一化（见 14.1）。
- **修改** `src/loreDatabaseAdapter.js`：列级覆盖 `columnOverrideKey` / `resolveColumnState` / `buildExtractionRows({ columnOverrides })`。
- **修改** `src/profileManager.js`：`normalizeExtractPrefs` 新增 `mode / attachRecent / attachCount / shujuku.columnOverrides`。
- **修改** `src/stIntegration.js`：`getRecentChatExcerpt(count, { maxChars })`。
- **修改** `src/combobox.js`：`position()` 基于 `window.visualViewport` 计算剩余空间翻转与限高。
- **修改** `src/ui.js`：提取向导三模式 / 列胶囊 / 附加正文 / 双层防重预览与批量策略 / 入库原地覆盖；角色 `清空当前卡` / `清空全部角色`、服装 `删除选中 (N)` / `一键清空衣柜` 及二次确认；衣柜单行顶栏、单一空状态卡、服装卡三键；工具栏分组 / 全宽翻译条 / 标签库 `尺寸` 内联；快捷工作台移动折叠吸底。
- **修改** `style.css`：桌面暖奶油咖色块（约 L9624 起）+ `@media (max-width: 768px)` 深度适配块（约 L10522 起）+ `@media (max-width: 480px)` 收尾。
- **修改** `manifest.json`：`version: "1.2.0"`。
- **修改** `.research/cps-harness-server.mjs`、`.research/cps-harness-stub.js`：提取 mock 过滤目录行 + 新角色/新服装/改名重复样例。
- **修改** `.research/cps-core.test.mjs`：Turn 15 单测块。
- **修改** `.research/cps-browser-test.mjs`：新增第 69–73 步 + 旧断言适配（防重后 shujuku 入库 `新增 9 件服装、跳过 4 件重复服装` 等）+ `closeAllDialogs` + 启动清空 profile。
- **同步文档** `README.md`、`HANDOFF.md`。

### 14.3 验证结果与截图

- 语法检查：`index.js` + `src/*.js` 共 **20 个 ES Module** 与 `.research/*.mjs` 全部通过 `node --check`。
- `node .research/cps-core.test.mjs` → `CORE TESTS PASS`。
- `node .research/cps-browser-test.mjs` → **73/73 步骤通过**（`EXIT=0`），无未捕获异常。
- 新增第 69–73 步覆盖见 1.9 对应条目；截图 `66-extract-turn15-config.png`、`67-extract-characters-mode.png`、`68-extract-outfits-mode.png`、`69-extract-dedupe-preview-dark.png`、`70-extract-dedupe-applied.png`、`71-workbench-toolbar-dark.png`、`72-workbench-toolbar-light.png`、`73-wardrobe-desktop-t15-light.png`、`74-wardrobe-outfits-t15-light.png`、`75-mobile-workbench-turn15.png`、`76-mobile-wardrobe-collapsed-quick.png`、`77-mobile-wardrobe-quick-expanded.png`、`78-mobile-outfits-turn15.png`、`79-mobile-extract-config.png`、`80-mobile-extract-preview.png`、`81-character-clear-confirm.png`、`82-wardrobe-empty-single.png`、`83-wardrobe-clear-confirm.png`。
- 本轮踩坑（已修）：① 测试读取提取提示词误取酒馆 `generateQuietPrompt`（此时 AI 路由为副 API，应读 `servers.openai.log` 的 `/chat/completions` 请求体）；② 测试同步 `while (lastDialog()) closeLastDialog()` 死循环（见 4.1 第 53 条）；③ 被强杀测试残留同 PID profile 导致旧 localStorage 复活（见 4.1 第 54 条）；④ 独立重复服装跳过未计数（见 4.1 第 55 条）；⑤ 标签库 `尺寸` 字段被压缩换行（见 4.1 第 50 条）；⑥ 移动端顶栏 `order` 残留（见 4.1 第 51 条）；⑦ 服装卡按钮图标导致裁切（见 4.1 第 52 条）。

---

## 交接摘要

- **现在能做的下一步**：到真实 SillyTavern 1.18.0 / 1.19.0（含真实手机端）+ 真实 ComfyUI + 真实 `AlbusKen/shujuku` + 真实第三方副 API 上按 2.2 的未完成清单验收（安装、hooks、设置落盘、真实 LLM 提取 JSON 稳定性、真实副 API 的 `/models` 形态/鉴权/CORS/限流与超时、真实上传/聊天媒体、真实 WS 时序与 rgthree 槽位、真实宿主 CSS 下亮色表单与弹窗、真实外网词库包下载与 `packs/` 路径、真实世界书 `/api/worldinfo/get` 与 `AutoCardUpdaterAPI`；**重点补验真实 ST 1.19.0 手机端遮挡修复与 `100dvh`/安全区表现**；第九次更新后另需重点补验真实宿主中设置页嵌套折叠分区、3:4 画廊缩略图清晰度与真实 IndexedDB 配额、纯服装生成在真实工作流（含 rgthree 槽位 / 固定负面词）下的提示词、真实手机端 2 列画廊与快捷工作台软键盘表现；第十一次更新后另需重点补验真实 LLM 在 MOSS 提取规范下的 JSON 稳定性与服装字段纯净度、真实 MOSS 无负面词工作流对平铺包装提示词（`Commercial e-commerce flat-lay product photography of … centered top-down view`）的出图效果、真实旧衣柜数据（大写/句号/`She wears`）经 MOSS 拼接写入后的可读性）。
- **改代码后的回归**：`node .research/cps-browser-test.mjs` 应保持 73/73 通过且无未捕获异常；`node .research/cps-core.test.mjs` 应输出 `CORE TESTS PASS`；全部 JS（20 个 ES Module）通过 `node --check`。
- **不要做的下一步**：不要重新加默认标签库/工作流；不要把 mock/桩联调结果当成真实宿主验收；不要回退本轮已修的 CSV 中英文判定、默认触发器 `|` 分隔符、`onClean` 销毁顺序、亮色选择器前缀、词库包本地优先与 `packId` 归属、随机规则旧配置迁移与 NSFW 门控、自动匹配内存索引（按键不查 IndexedDB）、对照栏内存反查（不查 IndexedDB / 不调 LLM）、标签库服饰只读映射（不复制进 `outfits`）、人衣分离校验（角色外貌含服装词拒绝保存/入库）、统一 AI 调度（新增 AI 功能必须走 `requestAiCompletion()`；副 API 模式不得静默回退酒馆主 LLM；回退必须经 `hooks.onFallback` 提示）、URL 规范化（显式版本段与完整路径不重复拼 `/v1`）、`translation` 配置规范化迁移（不丢旧 Key）、顶层 Portal 与 z-index 层级（`#cps-root` 与弹窗/Toast/浮层必须挂 `document.body`，`open()` 必须 `ensureTopLayer()`）、AI 配置档案迁移与双向同步（`ensureApiProfiles()` 不丢旧配置）、纵向滚动列表子项 `flex-shrink: 0` + `min-height` 防压扁、全局服务（`connection.*` / `translation.*`）随配置档案切换被改写、提取向导重绘后 `scrollTop` 归零或用表格索引持久化偏好、历史图片被复制进角色/服装记录（必须只存一份 `blob` + `thumbBlob`）、纯服装生成混入角色外貌 / `boundLoras` / 固定前置词、外层 3:4 卡片直接加载原图 `blob`、亮色深色叠层缺 `background-color` 或徽章被亮色深字规则压暗、把 `wearing` 写回 `outfits.prompt` 原字段（只能在写入/预览时动态拼接）、让手改纯服装生图提示词覆盖 `outfit.prompt` 服装描述、把 `MOSS_EXTRACTION_RULES` 注入 Tag/Anima/NAI 提示词（仅 `spec.id === 'moss'`）、在服装字段提示词里允许人称代词/穿戴动词/画风构图背景词、给同页外层容器与内部控件复用同一 id、把 `outfits` 绑定到角色卡（服装衣柜必须全局共享）、用易变的 `characterId` 下标当 `boundCardKey`（必须 `card:${avatar || name}` / `group:${groupId}`）、在剧情生词里让 AI 改写库内已有角色的 `appearance`（必须本地强制取 IndexedDB 原文）、跳过 `requestAiCompletion()` 直接请求副 API、在服装卡片画面内重新堆叠部位/来源徽章或让底部三按钮折行、在外层角色卡占位卡面与底部信息栏重复显示同一段简介。
- **最可能需要修改的文件**：`src/stIntegration.js`（真实宿主调用差异 / 真实副 API 响应与错误差异 / 提取 LLM 返回）、`src/comfyApi.js`（真实 WS/queue 行为）、`style.css`（真实宿主 CSS 对亮色控件的额外覆盖、真实手机端层级/安全区、真实宿主列表样式冲突）、`src/packManager.js`（真实镜像/仓库路径变化）、`src/loreDatabaseAdapter.js`（真实 shujuku API 字段差异）、`src/ui.js`（真实宿主中发现的交互问题；第九次更新后重点在 `generate()` 的 `outfit-only` 分支、`openHistory/openHistoryDetail`、衣柜画廊与快捷工作台、提取向导的滚动保持与偏好恢复）。
- **真实宿主验收时优先观察**：`onActivate/onDisable/onClean` 的实际触发时机；真实 ST 1.19.0 手机端 `#sheld` / `#top-bar` / 侧边抽屉 / 第三方悬浮球层级与软键盘 `100dvh`；`generateQuietPrompt` 返回格式；真实副 API 的 `/models` 返回结构、Bearer 鉴权、预检与 CORS、超时/限流错误；`/api/images/upload` 响应字段与 `extra.media` 渲染；真实 `/object_info` 中 rgthree Power Lora Loader 槽位格式；亮色主题弹窗表单与弹窗内活动页签/主按钮；`packs/` 相对 URL；GitHub API / raw / jsDelivr 真实请求；世界书 `/api/worldinfo/get` 响应与 `loadWorldInfo` 可用性；`AutoCardUpdaterAPI.exportTableAsJson()` 返回结构与 `TavernDB_ACU_*` 快照字段；第九次更新后另需观察真实工作流下纯服装生成的提示词是否被工作流节点改写、真实图片缩略图生成耗时与内存、真实手机上 3:4 画廊滚动与快捷工作台输入体验、真实宿主里 `extensionSettings.extractPrefs` 是否随设置落盘；第十二次更新后另需观察真实酒馆切换角色卡 / 群聊时 `CHAT_CHANGED` / `CHARACTER_SELECTED` 的实际触发与 `getContext()` 中 `characters[characterId].avatar` / `name2` / `groupId` / `groups` 字段形态、真实聊天记录中 `is_system` / 系统消息字段差异、真实 LLM 对剧情生词 JSON 的稳定性（`matchedCharacterId` 是否稳定命中、`clothingPrompt` 是否保持纯服装短语）、真实角色卡名含特殊字符时 `boundCardKey` / `boundCardName` 的展示与旧数据（无绑定字段）在真实 IndexedDB 中的兼容；第十三次更新后另需观察真实手机浏览器（安卓 Chrome / iOS Safari）软键盘弹出时 `#cps-combo-popover` 的定位与遮挡、`100dvh` 全屏可视化随地址栏/键盘收缩的表现、触屏 `pointerdown` 选中选项与滚动列表（`touch-action` / `overscroll-behavior`）、双指缩放与单指拖拽手势、真实宿主抽屉/顶栏与侧栏覆盖式抽屉的层叠关系、亮色主题下 `#cps-combo-popover` 与移动端节点卡片/分段标签的对比度。第十四次更新后另需观察真实 LLM 是否稳定返回 `matchedOutfitId` 并在改名时仍输出旧 id、真实衣柜目录较长时（接近 120 件）系统提示词长度与 token 消耗、真实聊天消息含图片/表情/HTML 时「附加最近正文」的剥离效果、真实手机浏览器 390×844 与 360×800 下吸底快捷工作台与软键盘的相互遮挡、真机全屏提取弹窗 `100dvh` 随地址栏收缩与内部滚动惯性、触屏点击列胶囊/附加正文胶囊/批量按钮的命中区域与反馈。
