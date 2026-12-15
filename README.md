# ComfyUI 全能提示词工作台

SillyTavern 纯前端 UI 扩展，不执行 `npm install`，不需要 Webpack / Vite / React。把仓库文件放进扩展目录或用 GitHub URL 安装后，刷新酒馆即可使用。

> **当前版本从空库启动。** 不内置默认标签库，也不内置示例工作流。你需要自己导入：
>
> 1. 从 ComfyUI 导出的 **API Format** 工作流 JSON；
> 2. 自己的标签库（文本 / JSON / CSV / `.sql`，在「词库包 / 可选下载」里按需安装，或导入本扩展导出的全量备份）。
>
> 默认档案、固定提示词面板、尺寸预设会保留，方便导入后马上出图。仓库自带的 `packs/` 只存放可选词库包，**不会**在启动时写入标签库。



---

## 安装

### 方式 A：GitHub URL（推荐）

1. 把本目录完整上传到一个 GitHub 仓库（`manifest.json` 必须在仓库根目录）。
2. 打开 SillyTavern → **Extensions / 扩展** → **Install extension / 安装扩展**。
3. 粘贴仓库 URL（例如 `https://github.com/你的用户名/st-comfy-prompt-studio`），确认安装。
4. 刷新酒馆页面。

### 方式 B：本地目录

把整个 `st-comfy-prompt-studio` 文件夹放到：

- 用户作用域：`data/<你的用户名>/extensions/st-comfy-prompt-studio/`
- 或全局作用域：`public/scripts/extensions/third-party/st-comfy-prompt-studio/`

然后刷新页面。HTTP 路径都会被映射为 `/scripts/extensions/third-party/st-comfy-prompt-studio/`，扩展内部的 `./src/*.js` 相对导入不依赖该路径。

### 版本要求

`manifest.json` 声明最低客户端版本 **SillyTavern 1.18.0**，并使用 `hooks.activate / disable / clean`。这是当前版本依赖的两项宿主能力：

- `SillyTavern.getContext()`（上下文、设置、LLM、图片上传、聊天数组）；
- 扩展生命周期 hooks（1.17 引入，1.18 用于 `clean` 和内置扩展的 `activate` 迁移）。

本扩展不导入酒馆内部模块，也不依赖 Server Plugin、Extras 或 Tavern Helper。

---

## 首次使用流程

### 1. 导入 ComfyUI 工作流

在 ComfyUI 中把工作流导出成 **API Format**：

- 旧版 ComfyUI：菜单里的 `Save (API Format)`；
- 新版 ComfyUI：菜单里的 `Export (API)`。

得到的是节点 ID 为键、每个节点包含 `class_type` 与 `inputs` 的 JSON。  
**不要**导入带 `nodes` / `links` 数组的界面保存格式，那个不能直接提交。

SillyTavern 里打开工作台 →「出图设置」→「工作流」→ 点「导入 API JSON」。  
导入后，工作流会绑定到当前配置档案。

### 2. 连接 ComfyUI 并拉取模型

「出图设置」→「ComfyUI 连接」：

- API 地址：`http://127.0.0.1:8188`（同机）；其他机器填局域网 IP。
- 点「连接刷新数据」。

成功后会通过 `GET /object_info` 拉取：

- `CheckpointLoaderSimple.ckpt_name` → 显示为 `Checkpoint: 文件名`
- `UNETLoader` / GGUF 等 `unet_name` → 显示为 `UNet: 文件名`
- 采样器、调度器、VAE、CLIP、LoRA（`lora_name` 与含 LoRA 的字段）

这些值填充到可搜索下拉框，也可手动输入。模型带前缀显示，注入工作流时会自动去掉前缀。

### 3. 导入标签库

「标签工作台」→ 标签库工具行 →「批量导入 Tag」：

- **逐行文本**：`中文,english_tag`
  ```text
  长发,long hair
  微笑,smile
  ```
- **JSON 数组**：
  ```json
  [
    {"zh":"长发","en":"long hair"},
    {"zh":"微笑","en":"smile","categoryId":"导入标签"}
  ]
  ```
- **CSV**：表头支持 `zh,en,categoryId,image`（`chinese` / `english` 也可）。
- **WeiLin 词库 JSON**：兼容 `{ "name": "分类名", "tags": [...] }` 包装、`tags.json` / `tag_NSFW001.json` 这类 `tag_*` 文件、嵌套分类树（`children` / `subcategories` / `groups`）、`{ "english": "中文" }` 字典、`{ "en"/"tag"/"text", "zh"/"translate"/"cn" }` 对象数组，以及带 `tag_groups` / `tag_subgroups` / `tag_tags` / `danbooru_tag` 键的数据库导出 JSON。分类路径会拼成 `父分类 / 子分类`。
- **`.sql` 词库（SQLite / MySQL 导出的 `INSERT` 语句）**：
  - 支持单行与多行 `INSERT`、反引号 / 双引号 / 无引号标识符、`''` 与 `\'` 转义、`--` 与 `/* */` 注释，忽略 `CREATE TABLE` 等非插入语句；
  - 自动识别 WeiLin 的 `tag_groups`（分类）/ `tag_subgroups`（子类）/ `tag_tags`（标签）三张表，兼容两种关联写法（数字 `group_id` / `subgroup_id`，或仅用 `p_uuid` / `g_uuid` 关联），以及 Danbooru 的 `danbooru_tag(id_index, tag, translate, …)`；
  - 自动判断 `en` / `zh` 列；如果中文和英文写反了会自动交换；仍把中文当英文标签的行会被判为无效并跳过，不会污染标签库；
  - 词库自带的分类名会自动创建；没有分类信息的行（如 Danbooru 分卷）归入对话框里选中的默认分类。

**去重与大批量导入**：导入会与现有标签库及本次内容内部去重（忽略大小写、`_` 与空格、括号标点差异）。完成后提示「新增 X 条、跳过重复 Y 条、创建分类 Z 个」，并附「识别格式：TXT / CSV / JSON / SQL」。上万条的大词库会按 400 条一批异步写入 IndexedDB，对话框内显示进度条与 `已写入 / 总数`；标签库网格默认只渲染前 120 个，底部显示「已显示 X / Y 个」和「加载更多」按钮，搜索或切换分类会重置分页。

如果当前还没有分类，导入对话框会自动创建一个名为「导入标签」的分类作为容器，稍后可以在「管理分类」里重命名。

也可以从「数据与备份」导入本扩展导出的**全量 JSON 备份**，它会同时恢复设置、标签库、编辑区预设、历史与图片。

#### 词库包 / 可选下载

标签库工具行的「词库包 / 可选下载」提供按需安装的词库包，**启动时不会自动写入任何数据**，只有点了「安装」才会导入当前浏览器：

- **本地词库包**：放在仓库 `packs/` 目录，清单为 `packs/index.json`。当前自带两份 WeiLin SQL 词库（通用 Tag 词库、NSFW 词库），安装时直接读取扩展目录下的 `packs/*.sql`，不依赖网络。
- **远程词库包**：清单来自 `weilin9999/WeiLin-Comfyui-Tools-Prompt`（默认分支 `master`），内置清单列出 Danbooru 的 25 个分卷（`danbooru/2025_04_01/danbooru_2025_04_01_001.sql … _025.sql`），安装时按当前下载源拉取。点「刷新云端列表」会通过 GitHub API 读取仓库 `git/trees/master?recursive=1`，自动发现 `tags/*.sql`、`danbooru/**/*.sql` 新文件；与 `packs/` 同名的文件优先使用本地文件。API 限流或失败时自动回退到内置清单并提示原因。
- **下载源（镜像）**：`GitHub Raw 直连`（`raw.githubusercontent.com`）、`jsDelivr CDN`（`cdn.jsdelivr.net/gh/…`）、`自定义镜像前缀`（例如 `https://your-mirror.example/weilin`，实际请求为 `<前缀>/<仓库内路径>`）。切换后点「保存镜像」立即生效并写入酒馆设置；安装失败时会给出 HTTP 状态与换源建议。
- **安装 / 重新安装 / 卸载**：每行显示来源（本地 / 远程）、格式、是否已安装及条数。重新安装会先移除该 `packId` 之前导入的标签再重新导入；卸载只删除该词库包导入的标签以及仅由它创建且已空的分类，不影响你手动添加或其他来源导入的数据。标签与分类都记录 `packId`（IndexedDB v2 索引）。

### 4. 选择模型与参数

「出图设置」→「模型与采样覆盖」：

- 模型文件（`%model%`）
- 采样方法（`%sampler%`）
- 调度器（`%scheduler%`）
- VAE（`%vae%`）
- CLIP（`%clip%`）

「生成参数」设置尺寸、步数、CFG、种子。种子为 `-1` 时每次生成随机 15 位正整数；否则锁定。

### 5. 出图

- 点标签库 Tag 加入编辑区；也可在胶囊上单击禁用、滚轮/`+`/`-` 调权重、拖拽排序、点 `×` 删除。
- 点右下角「一键生成」。
- 结果会显示在「最近出图」，并自动进入「历史」。
- 可「发送到当前聊天」：通过 `/api/images/upload` 上传，并按 1.18 的 `extra.media` 消息形态插入当前聊天。

---

## 跨域（CORS）配置

浏览器直连 ComfyUI 时，SillyTavern 与 ComfyUI 通常不同源。**必须**让 ComfyUI 允许该来源的请求，否则会看到 `Failed to fetch` 或刷新模型失败。

推荐启动方式（按你的实际安装路径调整）：

```bash
python main.py --enable-cors-header "*"
```

监听局域网时：

```bash
python main.py --listen 0.0.0.0 --enable-cors-header "*"
```

Windows PowerShell 下引号按 shell 规则转义：

```powershell
python main.py --listen 0.0.0.0 --enable-cors-header "*"
```

只允许特定来源更安全，例如：

```bash
python main.py --enable-cors-header "http://127.0.0.1:8000"
```

改完后重启 ComfyUI，再在扩展里点「连接刷新数据」。  
WebSocket 不经过普通 CORS 预检，但如果 `ws://.../ws` 失败，扩展会自动降级为 `GET /history/{prompt_id}` 轮询，不影响出图本身。

---

## 占位符清单

工作流 JSON 的字符串字段里可以使用这些占位符；生成时会深度遍历替换，保持数字/字符串类型。

| 占位符                    | 注入内容                                                             |
| ---------------------- | ---------------------------------------------------------------- |
| `%prompt%`             | 前置固定词 + 触发器命中词 + 编辑区动态 Tag（含权重）+ LoRA 触发词 + 后置固定词                |
| `%negative_prompt%`    | 固定负面词 + 触发器追加的负面词                                                |
| `%model%`              | 模型文件名；兼容 Checkpoint 与 UNETLoader，自动去掉 `Checkpoint:` / `UNet:` 前缀 |
| `%vae%`                | VAE 文件名                                                          |
| `%clip%`               | CLIP 文件名（DualCLIPLoader 的不同文件请在工作流里单独填，单个 `%clip%` 只能给一个值）       |
| `%sampler%`            | 采样方法                                                             |
| `%scheduler%`          | 调度器                                                              |
| `%width%` / `%height%` | 宽度 / 高度（数字）                                                      |
| `%steps%`              | 步数（数字）                                                           |
| `%cfg%`                | CFG（数字，可带小数）                                                     |
| `%seed%`               | 本次实际种子（数字；`-1` 时已替换为随机 15 位）                                     |
| `%loras%`              | 未被 LoRA 节点消费的 LoRA 语法串，例如 `<lora:styleA:0.8>, <lora:styleB:1>`   |

### 一键绑定

- `简易修改` 会扫描常见的 `CLIPTextEncode`、`KSampler`、`EmptyLatentImage`、`CheckpointLoaderSimple`、`UNETLoader`、`VAELoader`、`CLIPLoader`、`LoraLoader` 等节点字段，并提供下拉绑定。
- `自动识别并绑定` 会按 KSampler 的 `positive` / `negative` 上下游尽量找到对应的文本编码节点。
- `可视化` 使用原生 SVG 自动排布节点与连线，支持缩放、拖拽、点击节点高亮上下游、在右侧修改基础参数。
- 检测到缺少 `%prompt%` 时，工作台会主动提示并引导打开「简易修改」。

### LoRA 注入规则

1. 启用的 LoRA 优先填入现有 `LoraLoader` / `LoraLoaderModelOnly` 节点（按节点顺序，一个节点一个 LoRA）。
2. 工作流有 rgthree `Power Lora Loader` 风格的动态槽位时，会被优先使用并可扩展槽位。
3. 节点数量不够时：
   - 打开「节点不够时拼入提示词」→ 把多余的 `<lora:...>` 拼到提示词后面；
   - 若工作流含 `%loras%` 字段 → 多余的 LoRA 语法注入该字段；
   - 两者都关闭且还有未消费 LoRA → 生成前直接报错，避免“看起来启用了其实没生效”。
4. 「修复 LoRA 语法」开启时，`<lora:name>` 这种缺省强度写法会规范为 `<lora:name:1>`；不开启则保留用户原始文本。
5. 触发词只对**启用**的 LoRA 拼接；触发词已存在时不重复添加。

---

## 固定提示词与触发器

「固定提示词与触发器」里的预设会随配置档案切换，内容即时保存在酒馆设置中，并提供「保存整套」按钮确认更新时间。

触发器匹配来源：

- 当前酒馆**最新一条非系统聊天消息**
- 当前编辑区提示词
- 当前角色名 / 群聊名

匹配模式：

- 关键词包含（不区分大小写，多个词用 `|` 分隔；也兼容逗号分隔的文本匹配）
- 正则表达式（直接写 `/pattern/i` 或普通 pattern；保存前会校验语法）

动作：

- 追加到前置正面词
- 追加到后置正面词
- 追加到负面词
- 替换编辑区命中词（把同样的匹配内容换成指定文本）
- 自动启用当前档案中指定名称的 LoRA

规则只在**生成时**求值，不会修改聊天内容，也不会自动改写编辑区原文。替换动作只影响本次组装。

---

## 存储分层

| 数据                                                 | 位置                                                                                                 | 说明                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ |
| 当前档案、多套档案结构、工作流预设、固定提示词与触发器、连接/生成参数、尺寸预设、翻译配置、界面偏好、词库包下载源 | `SillyTavern.getContext().extensionSettings['st-comfy-prompt-studio']` + `saveSettingsDebounced()` | 随酒馆设置保存，跨设备取决于酒馆设置同步           |
| 分类、标签、编辑区提示词预设、生图历史、图片 Blob                        | 当前浏览器 IndexedDB（库名 `st-comfy-prompt-studio`，v2 起标签与分类带 `packId` 索引）                                                       | 支持全量 JSON 导出/恢复；历史最多自动保留 200 条；词库包按 `packId` 卸载 |

- 「导出数据」默认包含历史与图片 Base64，可能很大；可取消勾选。
- 导入全量备份会覆盖当前扩展设置和 IndexedDB 数据。若备份刻意不含历史，导入时保留现有本地历史。
- 词库包下载源（`packs.mirror`：`raw` / `jsdelivr` / `custom`，以及 `packs.customPrefix`）同样保存在酒馆设置中，刷新后保留。
- **注意：** 翻译 API Key 会以明文进入酒馆 `settings.json` 和备份 JSON，共享实例请勿填写敏感 Key。
- 卸载/禁用不会自动删除数据；在扩展管理器点「Clean extension data」会执行 `onClean`，清空本扩展的 IndexedDB 和设置命名空间。

---

## AI 组词与翻译

- **AI 辅助组词**：读取最近 N 条聊天 → 调用酒馆当前 LLM 的 `generateQuietPrompt` → 只允许从已有标签库中挑选 10–20 个 Tag。超出标签库的候选会被丢弃。
- **一键翻译 Tag / 中文输入**：默认使用酒馆当前 LLM；也可在设置里填 OpenAI 兼容的 `/chat/completions` 接口。
- 使用外部翻译接口时，聊天片段或标签文本会发送到该服务，隐私和费用由使用者自行承担。
- Token 数是**估算值**（按字符/词长近似），不等同某个具体 CLIP tokenizer 的精确计数。

---

## 架构

```text
st-comfy-prompt-studio/
├── manifest.json              # 根目录 manifest（GitHub 安装必需）
├── index.js                   # 生命周期 hooks、菜单与设置卡片入口
├── style.css                  # 暗黑/亮色（含高优先级表单控件覆盖）、响应式、弹窗、胶囊、节点可视化
├── README.md
├── LICENSE
├── packs/                     # 可选词库包（不会自动导入）
│   ├── index.json             # 本地 + 远程词库包清单（含仓库/分支/镜像所需路径）
│   ├── tags_2025_03_31.sql
│   └── weilin_NSFW词库_2025_04_01_001.sql
└── src/
    ├── defaultData.js         # 仅默认脚手架，不含标签库/工作流
    ├── db.js                  # IndexedDB（分类/标签/预设/历史/备份，v2 packId 索引、分批写入）
    ├── profileManager.js      # extensionSettings 中的档案/工作流/固定词/词库包下载源 CRUD
    ├── comfyApi.js            # REST/WS、/object_info、队列、超时、中断、轮询
    ├── workflowEngine.js      # 占位符、触发词、LoRA 注入、映射与校验
    ├── workflowVisualizer.js  # 原生 SVG 节点拓扑与参数编辑
    ├── promptParser.js        # 文本/胶囊双向解析、权重、随机规则
    ├── tagImport.js           # 文本/CSV/JSON/WeiLin JSON/SQL 词库解析与格式识别
    ├── packManager.js         # 词库包清单、镜像 URL、GitHub 树拉取与错误提示
    ├── stIntegration.js       # 聊天读取、generateQuietPrompt、翻译、插图
    ├── uiKit.js               # 对话框/Toast/文件下载等原生 DOM 小工具
    └── ui.js                  # 主弹窗、两个标签页、全部事件与生成流程
```

没有服务端组件、没有构建步骤、没有 npm 依赖。

---

## 已知边界与未验证项

- 宿主 API 依据 SillyTavern **1.18.0** 的公开源码核验：`getContext().generateQuietPrompt({...})`、`getRequestHeaders`、`/api/images/upload`、`addOneMessage`、`extra.media` 媒体消息形态。UI 与主流程已在本地浏览器桩 + mock ComfyUI 联调通过（见下方「开发验证」），但**尚未在真实 1.18 实例完成联调**；安装后请先做一次真实导入 + 出图 + 插图验收。
- `DualCLIPLoader` 需要两个不同 CLIP 文件时，一个 `%clip%` 只能填一个字段，另一个请在 JSON 里手写。
- 历史图片保存在 IndexedDB，浏览器配额不足时会保存参数但省略图片，并给出提示。
- ComfyUI 未开启 CORS 时模型刷新、出图图片读取都会失败；这是浏览器安全边界，不是扩展可以绕过的问题。
- WebSocket 进度因 ComfyUI 版本可能缺失 `prompt_id` 字段；扩展对首个匹配的执行开始做保护，始终保留历史轮询兜底。
- `rgthree Power Lora Loader` 的动态槽位格式随节点版本可能不同；如注入后 ComfyUI 报参数错误，请关闭该兼容路径并在工作流里手动保留 LoRA 节点，或把 `%loras%` 拼到文本节点。
- 「刷新云端列表」走 GitHub 未认证 API（每 IP 每小时约 60 次），超限时扩展会提示并回退到内置清单；内置的 Danbooru 分卷清单不依赖该接口。jsDelivr CDN 对刚推送的文件可能有缓存延迟，此时可切回 GitHub Raw 或稍后重试。
- 词库包安装后的标签/分类归属依赖 `packId`（IndexedDB v2）。从 v1 升级的旧库不会丢数据，但升级前手动导入的标签没有 `packId`，不会被任何词库包的「卸载」删除。
- 从本地目录安装时，词库包地址按 `import.meta.url` 解析为 `<扩展目录>/packs/…`；已在桩环境验证，仍建议在真实 SillyTavern 扩展目录下点一次「安装」确认静态资源可读。

---

## 常见问题

**刷新时报「Failed to fetch / TypeError」**  
先确认 `http://127.0.0.1:8188` 能在浏览器直接打开；再给 ComfyUI 加 `--enable-cors-header "*"` 重启。

**提示缺少 `%prompt%`**  
点「简易修改」，把正面 `CLIPTextEncode.text` 绑定到 `%prompt%`。也可以查看「可视化」里的节点参数，确认绑定状态。

**出图成功但没有图片**  
工作流最后需要有 `SaveImage` 节点；确认 `/history/{prompt_id}` 的 outputs 里有 `images`。

**LoRA 节点报错 / 没生效**  
检查 LoRA 文件名是否来自刷新列表；开启「修复 LoRA 语法」；按上面「LoRA 注入规则」确认节点数量或开启提示词拼接。

**发送到聊天失败**  
确认是同一 SillyTavern 实例、服务端 `data/` 可写、没有被反向代理的 CSRF 规则拦截；失败时图片仍可下载。

**导入备份后设置异常**  
先导出当前备份再导入；刷新页面；确认最低客户端版本 ≥ 1.18.0。

---

## 开发验证（当前交付证据）

以下结果均为实际运行记录；联调脚本放在工作区 `.research/`（不属于扩展仓库，不会随 GitHub 安装下发）。

- **语法检查**：`index.js` 与 `src/*.js` 共 13 个 ES Module 全部通过 `node --check`。
- **纯逻辑单测**：`node .research/cps-core.test.mjs` → `CORE TESTS PASS`（提示词解析/权重/禁用/序列化、工作流校验与自动绑定、占位符类型保持、触发器、LoRA 计划、`/object_info` 解析、`TaskQueue` 并发上限、`profileManager` 空工作流起点；以及新增的 `tagImport` 格式识别与解析：真实 WeiLin `tags_2025_03_31.sql` 3926 行 / 10 分类、NSFW 词库 161 行、Danbooru 分卷 2000 行，多行 `INSERT` / 反引号 / 转义 / 注释 / 中英文写反保护 / 通用表与位置插入，WeiLin JSON 包装、嵌套分类树、字典、DB dump；`packManager` 的三种镜像 URL 拼接、GitHub 树解析、本地优先合并与清单校验）。
- **manifest 校验**：`validate-extension-manifest.mjs` → `pass: true`，0 错误 / 0 警告。
- **浏览器 UI 联调（SillyTavern 桩 + mock ComfyUI）**：`node .research/cps-browser-test.mjs` 驱动 headless Chrome 跑完 44 个步骤，全部通过（截图在 `.research/shots/`）：
  - 空库启动（无默认标签库/工作流/预设）、入口注入、弹窗打开；
  - 批量导入 `中文,english_tag`、分类管理、标签卡片 → 胶囊（禁用/权重/滚轮/拖拽/删除）、文本与胶囊双向同步；
  - 编辑区预设增删改查、翻译（酒馆 LLM 桩）、随机规则与随机 Tag；
  - `/object_info` 连接刷新（Checkpoint/UNet 前缀、采样器、调度器、VAE、CLIP、LoRA）、死端口时的 CORS 指引提示；
  - 模型/采样覆盖、尺寸预设、宽高互换、种子 `-1` 随机、CFG 小数、并发与超时输入；
  - 工作流导入、`简易修改`（扫描与自动绑定、缺 `%prompt%` 引导修复并保存）、SVG `可视化`（节点/连线、选中高亮、参数编辑写回 JSON）；
  - 固定提示词、触发器编辑（含非法正则拦截）、LoRA 堆叠（权重/触发词/去重）；
  - 一键生成：占位符替换与数值类型保持、LoRA 注入节点、触发器追加、WebSocket 进度、`/history` 轮询、`/view` 预览、历史 Blob 入库；
  - 最终提示词对话框、`发送到当前聊天`（`/api/images/upload` + `extra.media` 消息）、历史详情与复现参数、AI 组词只选库内标签；
  - 节点校验失败提示、并发队列排队、`中止生成`（清队列 + `/queue` + `/interrupt`，进度条与状态统一显示「已中止」）、WebSocket 失败自动降级轮询；
  - **亮色主题表单控件**：导入弹窗、简易修改对话框、可视化检查器里的 `select` / `textarea` / `input` 计算样式断言（背景亮度 > 0.55、文字对比度 ≥ 4.5、`color-scheme: light`，占位符对比度 ≥ 3、`option` 浅底深字）；
  - **SQL / WeiLin JSON 导入**：粘贴 WeiLin 表结构 SQL（多行 `INSERT`、注释、重复行、中英文写反）与 `{name,tags}` 包装 JSON（嵌套分类），校验「新增 / 跳过重复 / 创建分类」统计、分类与子类归属、库内不出现中文英文标签；
  - **词库包**：27 条内置清单（2 本地 + 25 远程）、本地安装 WeiLin 通用词库（3926 行 → 3632 条新标签、跳过重复 293、创建分类 9、无效 1）、标签网格增量渲染（120 → 加载更多 → 240，`已显示 240 / 3653 个`）、重新安装确认与不重复计数、按 `packId` 卸载只删本包数据；GitHub API mock 刷新云端列表（本地同名优先合并、发现新分卷）、jsDelivr 安装 Danbooru 分卷（校验 CDN URL 与 `Danbooru` 分类归属）、自定义镜像成功与 HTTP 502 失败提示、GitHub Raw 404 时建议切换 jsDelivr、API 403 时回退内置清单；
  - **全量备份端到端**：导出（捕获 Blob，校验类型/设置/3653 标签/14 分类/预设/历史图片 Base64）→ 修改模型并清空历史 → 通过真实文件选择与确认框导入恢复（数据、模型、工作流绑定、历史图片 Blob 全部还原）；
  - 明暗主题、侧栏折叠、390px 移动端布局（头部无横向滚动，右侧 AI / 历史 / 主题 / 侧栏 / 关闭按钮均在视口内且 `elementFromPoint` 命中测试可点）、刷新后设置与 IndexedDB 持久化、`onDisable/onActivate/onClean` 生命周期。
- **仍然未验证（需真实环境验收）**：真实 SillyTavern 1.18.0 的 GitHub URL 安装、扩展启用/禁用/清理行为、设置跨刷新持久化到 `settings.json`、真实 LLM 的 `generateQuietPrompt` 返回格式、真实 `/api/images/upload` 与聊天媒体消息渲染/保存、真实 ComfyUI 的 WebSocket 时序与多任务并发、真实图片 `/view` 跨域读取、真实外网访问 GitHub API / raw.githubusercontent.com / jsDelivr 下载词库包、真实 SillyTavern 下 `packs/` 静态资源路径。**mock ComfyUI、酒馆桩与 CDP 网络拦截不等于真实宿主验收。**

### 本地复跑联调（开发用）

```bash
# 在 D:\DSH-Workspace 下执行（需要本机 Chrome 或 Edge，Node 22+）
node .research/cps-browser-test.mjs          # 启动桩页面 + mock ComfyUI + headless Chrome，跑全部步骤
node .research/cps-harness-server.mjs        # 仅启动服务，手动在浏览器打开 http://127.0.0.1:18080/cps-harness.html
```

联调脚本：`cps-harness.html`（最小酒馆 DOM + 上下文桩，含离线 Font Awesome 字形占位以便图标按钮在截图中可见）、`cps-mock-comfy.mjs`（REST + WebSocket mock）、`cps-harness-server.mjs`（静态服务 + `/api/images/upload` 桩 + `/__mock/weilin/*` 自定义镜像样例与 `/fail` 故障路径）、`cps-browser-test.mjs`（CDP 驱动，使用 `Fetch` 域拦截 `api.github.com` / `raw.githubusercontent.com` / `cdn.jsdelivr.net` 以离线模拟云端词库包）。关键截图：`15-light-import-dialog.png`、`16-light-simple-map.png`、`17-light-visualizer.png`、`18-sql-import.png`、`19-packs-dialog.png`、`20-tags-incremental.png`、`21-packs-remote-list.png`、`22-packs-remote-installed.png`、`23-backup-restored.png`、`13-mobile.png`。
