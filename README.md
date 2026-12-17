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

这些值填充到可搜索下拉框，也可手动输入。模型带前缀显示，注入工作流时会自动去掉前缀；「可视化」检查器里的 LoRA / 模型 / 采样参数同样使用这份缓存下拉（写回 JSON 时同样去前缀）。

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

### 4b. 全局服务与配置档案（保存当前档案）

「出图设置」页分成上下两大区域：

- **顶部「全局服务（全档案共用）」聚合区**（可折叠）：标注「以下连接配置所有配置档案共用」，内含：
  - `ComfyUI 连接`：API 地址、连接刷新数据、并发上限、超时时间、已缓存能力统计；
  - `全局 AI / 副 API`：AI 服务模式、副 API 地址/路径模式/模型/Key、多套 API 配置档案与 `.json` 导出/导入。
  - 折叠后标题栏仍显示实时状态摘要，例如 `ComfyUI 已连 · 28模型 | 副 API 就绪`。
- **其下「配置档案」分组**：标注「以下模块均随当前配置档案独立保存与切换」——工作流预设及 JSON 编辑框、模型/采样方法/调度器/VAE/CLIP、宽高/预设尺寸/步数/CFG/种子、固定提示词预设及前置/后置/负面词与触发器、LoRA 堆叠列表与两个 LoRA 兼容开关全部按档案独立保存，切换档案立即刷新。
- 「当前配置档案」操作行新增显式 **`保存当前档案`** 按钮：修改任意档案专属字段后旁边会出现「有未保存修改」红点（仍会自动防抖暂存），点击后立即写入 `extensionSettings`、弹出成功 Toast 并刷新「上次保存：时间」。
- 切换配置档案不会改变顶部全局服务里的 ComfyUI 地址与全局 AI 配置。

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
- 可视化右侧检查器还支持：
  - **资产可搜索下拉**（`input + datalist`，仍可手动输入）：`lora_name` 与 rgthree Power Lora Loader 槽位（`lora_1` 等，含启用开关、LoRA 下拉与权重）使用已缓存的 LoRA 列表；`ckpt_name` / `unet_name` 使用 Checkpoint / UNet 列表；`vae_name`、`clip_name*`、`sampler_name`、`scheduler` 分别使用 VAE / CLIP / 采样器 / 调度器列表。当前原始值始终保留为默认选项，不会被清空；模型字段显示、手输编辑和写回 JSON 时都会去掉 `Checkpoint: ` / `UNet: ` 前缀。若尚未刷新过 ComfyUI 数据，字段下方会给出轻量提示，仍可直接手输。
  - **占位符一键绑定**：提示词字段（`CLIPTextEncode.text`、`TextGenerate*` 等）提供 `设为 %prompt%`、`设为 %negative_prompt%`、`追加 %loras%`（已包含时不重复追加）与 `恢复原值`；模型、VAE、CLIP、采样器、调度器、宽度、高度、步数、CFG、种子（`seed` / `noise_seed`）等字段提供对应的 `设为 %model%`、`设为 %width%`、`设为 %steps%`、`设为 %cfg%`、`设为 %seed%` 等按钮与 `恢复原值`。点击后立即更新画布上的占位符徽标与顶部缺少 `%prompt%` / `%negative_prompt%` 提示；数值字段写入占位符时按字符串保存，恢复数字时保持数字类型；「恢复原值」恢复为打开可视化时的初始值。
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

## 随机 Tag 规则（模板 / 自动语义识别）

编辑区工具条的「随机 Tag」按当前随机规则抽取标签；旁边的模式徽标显示本次写入方式（`替换编辑区` / `追加编辑区`），点击即可切换。

- **随机规则对话框**：
  - **模板**：下拉框 + 快捷标签栏，内置 4 个模板，可随时修改、新建、另存、重命名、删除：
    - `日常人像`（默认）：人物 2、服饰 2、表情动作 1、画面 1、场景 1、环境 1、镜头 1；
    - `轻度极简`（适配 MOSS）：人物 1、服饰 1、表情动作 1、场景 1、镜头 1；
    - `古风汉服`：人物 2、汉服 2、表情动作 1、场景 1、环境 1、镜头 1（普通服饰 0）；
    - `奇幻魔法`：人物 2、服饰 1、魔法系 2、表情动作 1、画面 1、环境 1、镜头 1。
  - **自动语义识别**：按你标签库里的**真实分类名与标签数**动态归类（不写死分类），覆盖主体（人物/角色/外貌/发型）、服饰、动作表情、画面/场景/环境/镜头/物品、汉服/奇幻/机甲/赛博等垂直题材；名称含 `Danbooru` / `全量` / `总库` 或单分类超过 3000 条的**超大杂项库**默认归 0 并排在末尾；内置模板在未手动修改时，会按当前分类自动计算配比（没有对应分类自动跳过，同名语义分类均分数量）。
  - **模板管理**：`+ 新建模板`、`保存修改`（覆盖当前模板）、`另存为新模板`、`重命名`、`删除`（自定义模板可删；内置模板删除按钮禁用，可点 `恢复智能默认` 还原）、`按当前分类智能填充`、`全部清零`；修改任意模板后点「保存修改」生效，切换模板立即生效。模板保存在扩展设置的 `randomRules` 中，旧版随机规则会自动迁移为 `legacy_custom` 模板。
  - **写入模式**：`替换编辑区`（默认推荐，清空编辑区后写入本次结果）或 `追加到编辑区`（保留已有标签，跳过重复追加）。
  - **允许 NSFW**（默认关闭）：独立开关；开启后自动匹配模板给识别到的 NSFW 分类分配 1~2 个标签，关闭时 NSFW 分类归 0 且抽取时被跳过。
  - **实时汇总与布局**：顶部显示 `预计每次抽取：X 个标签（已启用 N 个分类）`；分类卡片为紧凑双列网格（移动端回退单列），已启用分类排前，数量为 0 与超大词库排后。
  - **排除词**：命中的中文或英文词不参与抽取；旁边「填入常用防雷词」可一键追加 `monochrome, greyscale, comic, watermark, text, signature` 等并自动去重。
  - **空规则兜底**：若所有分类数量都是 0 且没有必选标签，点「一键随机 Tag」不会静默失败，而是按当前标签库自动执行一次「日常人像」智能匹配抽词并 Toast 提示，可再回规则里微调。

---

## 提示词输入自动匹配（实时联想补全）

在以下位置输入提示词时，会在光标下方弹出联想补全列表：主提示词编辑区（文本模式）、出图设置中的固定正面（前置/后置）与固定负面文本框。编辑区工具条提供 `输入自动匹配` 勾选开关（默认开启）。

- **弹窗**：每行左右双栏（左英文 Tag、右中文释义），最多显示前 40 条，可垂直滚动；当前高亮项使用主题高亮色，右上角有圆角 `×` 关闭按钮；完整适配暗黑与亮色主题。
- **触发与匹配**：只取光标所在的当前词段（按 `,`、`，`、换行切分），自动剥离前导权重括号如 `(` 并保留你的括号结构；输入至少 1 个非空字符即触发；兼容中文输入法组合过程（组合期间不弹/不响应，结束后再匹配）。
  - 英文：支持 `_` 与空格互换，排序优先级为前缀完全匹配 > 单词边界匹配 > 子串包含匹配；
  - 中文：直接匹配释义，排序同样为前缀 > 分隔符后 > 子串；
  - 同级优先短词与精选分类，超大词库分类靠后。
- **上屏**：`↑` / `↓` 切换高亮（自动滚动）、`Enter` 或 `Tab` 确认、`Esc` / 点 `×` / 点外部关闭；鼠标悬停切换高亮、单击上屏。上屏只替换当前词段为选中英文 Tag，若后方没有逗号会自动补 `, ` 并把光标移到逗号之后；编辑区上屏会立即同步胶囊列表、Token 计数与草稿，固定词框上屏会立即持久化。
- **性能**：检索只使用内存中的轻量索引（仅在启动加载标签库、导入/恢复标签库、安装/卸载词库包后重建），按键不会访问 IndexedDB；输入经过约 80ms 防抖，单次最多渲染 40 条 DOM。

---

## 中文匹配对照栏（编辑区下方）

提示词编辑区（文本模式与胶囊模式都会显示）下方、「编辑区 X 项 / ≈ X tokens」统计栏上方，新增实时「中文匹配对照」栏：

- 复用内存中的标签搜索索引做反向查表（不查 IndexedDB、不调用 LLM），每次编辑区变化（输入、胶囊增删、权重修改、预设载入、备份恢复等）都会同步刷新；
- 每个 Tag 显示为中文芯片，自动剥离权重括号、兼容空格/下划线写法、识别权重 0 的禁用项，并在芯片右侧标出 `×1.2`、`禁用` 或 `LoRA`；
- 禁用项为灰字 + 删除线；未收录的词（角色名、自然语言、LoRA 等）用浅色虚线标签保留原文，不会静默丢失；
- 单击任意中文芯片即可切换对应 Tag 的启用/禁用状态，并立即同步回编辑区与胶囊；
- 默认展开，右侧有「收起 / 展开」小开关，状态保存在界面偏好 `ui.glossaryCollapsed`；摘要行显示 `X 个已对照 · Y 个未收录 · Z 个已禁用`。

---

## 角色预设与服装预设（衣柜）

主弹窗顶栏第三个主标签页「角色与衣柜」，内含「角色预设」与「服装预设」两个子页签；数据保存在 IndexedDB 的 `characters` / `outfits` 两个 objectStore（数据库版本 v4），并纳入全量 JSON 备份导出/导入与 `onClean` 清理。

### 3:4 视觉画廊与缩略图（紧凑卡片）

- 角色页与服装页外层列表均为响应式 `aspect-ratio: 3 / 4` 紧凑卡片网格（角色卡桌面 `repeat(auto-fill, minmax(132px, 156px))`、间距约 10~12px，手机端 `minmax(116px, 1fr)`；服装卡桌面 `repeat(auto-fill, minmax(118px, 138px))`、间距 8~10px，手机端 `minmax(104px, 1fr)`），一屏可容纳更多角色与服装。
- **角色卡片**：封面 `object-fit: cover; object-position: top center` + 底部半透明深色信息栏（高度约占卡片 22%~28%，仅两行紧凑信息：第一行角色名单行省略 + 性别徽章 + 风格短标签；第二行统计角标 `👕 X · 🖼️ Y`）；无图时显示柔和渐变卡面 + 首字圆标（不再与信息栏重复显示简介），完整简介、性别、风格与所属角色卡通过卡片 `title` 悬停查看；封面三级自动兜底：手动设置的封面（图库选定或本地上传）→ 该角色最新归类生图 → 渐变占位卡面。
- **服装卡片**：3:4 预览卡片，画面内底部仅保留 `26px~30px` 极窄半透明深色底栏与单行服装名称（`nowrap` + 省略号），不再堆叠部位徽章、来源角色徽章与英文提示词片段；完整名称、部位、来源与英文描述通过 `title` 悬停、点击 `预览` 或编辑弹窗查看；左上角保留多选勾选框，`编辑`（铅笔）与 `删除`（×）移至预览图右上角紧凑半透明圆形小图标按钮，底部只保留 `写入`、`替换`、`预览` 三个紧凑小按钮且强制同一行不折行。
- **轻量缩略图**：写入历史图片或设置角色/服装封面时用原生 Canvas 生成轻量缩略图（宽约 320px、WebP/JPEG 质量 0.78）存入 `thumbBlob` / `coverThumbBlob` / `previewThumbBlob`；外层卡片一律加载缩略图，灯箱、下载、发送聊天、复现使用原图高清 `blob`。

### 角色卡绑定与自动切换（衣柜全局共享）

- **绑定模型**：`characters` 表新增 `boundCardKey`（单人聊天 `card:${角色卡 avatar}`，无 avatar 回退 `card:${角色卡 name}`，不使用易变的数组下标；群聊 `group:${群组 id}`；空串 `""` 表示未绑定 / 全局通用）与 `boundCardName`（角色卡显示名）。旧数据缺字段时按未绑定兼容，随全量 JSON 备份导出/导入。`outfits` 衣柜**不绑定角色卡**，始终全局共享。
- **自动跟随酒馆角色卡**：扩展监听酒馆的 `CHAT_CHANGED`（兼容 `CHARACTER_SELECTED`）事件，每次打开工作台也会主动校准一次当前角色卡。切换角色卡时：角色库处于「当前角色卡」视图会自动刷新为新卡绑定的角色；若正停留在上一张卡的角色详情页会自动返回新卡画廊，避免跨卡误操作；服装衣柜保持不变。
- **视图切换分段胶囊**（「角色预设」筛选条最左侧）：`当前卡：角色卡名 · N`（有打开聊天时默认选中）| `全部角色 · M`；「全部角色」视图可查看所有角色卡下的全部角色与未绑定角色，卡片左上角以小标签标示归属角色卡名（或「未绑定全局」）。
- **旧角色迁移**：处于「当前角色卡」视图且库中存在 `boundCardKey === ""` 的历史未绑定角色时，列表上方显示紧凑提示条（`库中有 N 个未绑定旧角色`），可一键 `全部归入当前卡` 或 `切到全部角色`。
- **新角色默认绑定**：手动 `+ 新建角色`、「从世界书 / 数据库提取」入库、「按当前剧情生成提示词」自动建档的新角色，均默认绑定当前活跃角色卡；角色资料编辑页与新建弹窗新增 `所属角色卡` 选择项（可改为当前角色卡或设为未绑定全局）。

### 角色预设

- 字段：角色名、性别（女性 / 男性 / 其他）、默认风格（MOSS / Tag / Anima / NAI）、来源类型（世界书 / 龙血玄黄数据库 / 手动 / 剧情生成）、来源名称、所属角色卡（`boundCardKey` / `boundCardName`）、一句话介绍、外貌与身材、推荐服装（角色自带，可多选）、专属绑定 LoRA `boundLoras: [{ name, strengthModel, strengthClip, triggerWords }]` 与「写入该角色时自动启用绑定 LoRA」开关、时间戳；
- **人衣严格分离**：外貌字段只写五官、脸型、发型发色、瞳色、年龄感、身高体型、身材曲线、肤色、身体特征；保存时若检测到裙 / 衣 / 裤 / 鞋 / 袜 / 帽 / 外套 / 内衣 / 配饰等服装词会拒绝保存并提示；
- 支持按性别（全部 / 女性 / 男性）、风格标签、关键词搜索筛选；手动新建、编辑、删除；
- **点进角色卡片 → 角色专属详情页**（顶部 `← 返回全部角色`，三个子页签）：
  1. **角色资料与外观**：左侧 3:4 大图预览（点击放大、本地上传封面、恢复最新生图封面）；右侧编辑角色名、性别、简介、外貌与身材、风格一键转换（MOSS / Tag / Anima / NAI）、绑定专属 LoRA / 触发词与自动启用开关；
  2. **角色与衣柜**：置顶「推荐服装（角色自带）」，下方「所有服装（衣柜混搭）」（搜索框、部位筛选、多选混搭、小图预览），可把「当前角色外貌 + 所选服装」拼接写入编辑区（追加 / 替换）；
  3. **角色图库（历史相册）**：网格展示所有归类到该角色的历史生图，点击进入大图灯箱，支持设为该角色封面、设为某件服装的预览图、查看当时提示词/种子/参数、复现参数、发送到当前酒馆聊天、下载原图、从此角色移出归类（不删总图库原图）。
- **多人合照归类**：把角色外貌写入编辑区时自动加入「待归类角色」徽章（如 `归类到：顾采薇 × 何曦恩 × + 添加`）；生图完成后该图片自动同时出现在两位角色各自的角色图库中，总图库只保留一条记录（`history.characterIds` 数组 + `multiEntry` 索引，图片 `blob` / `thumbBlob` 只存一份）。

### 服装预设（衣柜）

服装子页顶部有两个严格分离的页签：

- **页签 A「提取与自建衣柜」**：读写 IndexedDB 的 `outfits`。精细部位包括 `套装 set`（卡片醒目显示来源角色徽章，如 `来源：顾采薇`）、`上装 top`、`下装 bottom`、`连衣裙/全身装 dress`、`外套 outerwear`、`内衣/贴身 underwear`、`鞋袜/腿饰 footwear`、`配饰/头饰 accessory`；支持单选整套写入，也支持跨部位多选拼装后「合成写入编辑区」或「另存为新套装」。
  - **点进服装卡片 → 服装详情弹窗**：查看/编辑服装名称、精细部位、来源角色、风格与描述文本；预览图三合一：
    1. 从图库选择上身预览图（可切换「当前角色图库 / 全部历史图库」，点选即设为预览图）；
    2. 本地上传预览图；
    3. **一键生成纯服装预览图（无人物）**：直接调用当前 ComfyUI 连接与当前工作流提交一次生图，只使用纯服装专用提示词（按服装当前风格自动拼装：`moss` 使用强正面静物平铺模板 `Commercial e-commerce flat-lay product photography of {outfit_prompt}, neatly laid flat on a clean matte light-beige linen backdrop, empty garment only, strictly no person, no human model, no mannequin, no body parts, soft even overhead studio lighting, sharp fabric texture and stitching details, centered top-down view`（包装前自动剥离 `She wears` / `wearing` / `dressed in` 前缀与末尾句号），负面追加 `person, human, woman, man, girl, boy, model, mannequin, face, head, body, hands, arms, legs, skin, wearing`；`tag/anima/nai` 使用 `no humans, clothes only, outfit showcase, flat lay, garment product photography, clean simple white background, centered, high detail fabric, {outfit.prompt}` 并在负面追加 `1girl, 1boy, solo, person, human, mannequin, face, body, hands, legs, skin`），**临时跳过**角色外貌、角色绑定 LoRA 与可能含人物的固定前置提示词，保留当前档案的模型/采样/步数/CFG/尺寸参数；出图完成后在弹窗内展示结果并自动设为该服装预览图（含轻量缩略图），同时写入总历史（`outfitIds: [outfit.id]`、`characterIds: []`、`mode: 'outfit-only'`，不误归类为角色人像），并提供「不满意，换种子重生成」。
    - 弹窗内「生成纯服装预览图」按钮下方有可折叠的 **`查看 / 微调纯服装生图提示词`** 预览框：随上方「服装描述」输入框与「风格」选择实时联动更新；手动修改后标记为已手动修改（继续改描述不会覆盖手改内容），点击生成时**优先提交手改后的提示词**；点「恢复默认模板」重新同步为内置模板；手改提示词只用于本次生图，不会写回服装描述字段。
- **页签 B「标签库服饰（只读映射）」**：只读扫描本地标签库中名称含「服饰 / 服装 / 汉服 / 鞋 / 配饰 / 内衣 / 穿搭」等分类的标签，按部位关键词分桶（未命中归「其他服饰」），可加入穿搭槽或直接写入编辑区；**不会把标签复制进 `outfits` 数据库**。

### 提示词预览与 MOSS 智能拼接写入

- **衣柜混搭区「提示词预览」面板**：角色详情页「所有服装（衣柜混搭）」与服装预设页的操作栏下方都有紧凑可折叠的 `提示词预览` 区域——选中至少 1 件服装时自动展开，未选时显示轻量折叠条（可手动展开查看提示）；实时展示「纯服装拼接」与（角色详情页）「外貌 + 服装最终写入」两行英文提示词，右侧「一键复制」可在写入前直接拿到最终文本。
- **MOSS 自然语言智能拼接**（仅对 MOSS 风格生效；Tag / Anima / NAI 仍保持逗号分隔逻辑）：
  - 写入前自动归一化：去掉每段末尾多余的 `.` `,` `;`，把服装段首非专名的大写 `A ` / `An ` / `The ` 转为小写，并剥离服装里误残留的 `She wears` / `wearing` / `dressed in` / `a girl in` / `on her body` 等人物词，兼容旧衣柜数据；
  - 自动补穿戴连接词：外貌 + 1 件 → `{appearance}, wearing {outfit1}`；外貌 + 多件 → `{appearance}, wearing {outfit1}, {outfit2}, and {outfit3}`；追加纯服装到已有编辑区且末尾尚未以 `wearing` 结尾时自动用 `, wearing ` 衔接（已以 `wearing` 结尾则直接空格接续，不重复 `wearing`）；编辑区已包含的内容会自动去重；
  - `wearing` 只在写入编辑区或生成预览时动态拼接，**绝不写回 `outfits` 表的原始 `prompt` 字段**；单件「写入 / 替换」、混搭「合成写入 / 替换写入」、角色「外貌 + 混搭写入」与「角色 + 推荐装写入」、仅写入外貌全部适用。
- **服装卡片完整提示词**：每张服装卡片描述文字带完整 `title` 悬停提示，操作栏新增 `预览`（小眼睛）按钮；点击描述文字或 `预览` 按钮即可在卡片内原地展开完整英文提示词（支持一键复制与收起），无需打开编辑弹窗。
- **提取弹窗内置提示词入口**：见下方「从世界书 / 龙血玄黄·数据库提取人物与服装」。

### 快捷出图工作台（衣柜页底部）

「角色与衣柜」页面底部内嵌可折叠的「快捷出图工作台」，与主「标签工作台」编辑区完全双向同步同一份草稿：

- 提示词快捷编辑框实时显示当前组合好的提示词，可直接微调并同步主工作台；下方精简操作条：`清空`、`切到主工作台细调`、`剧情生词`（按当前剧情生成提示词）、待归类角色徽章栏（`×` 取消 / `+` 添加，绑定 LoRA 时显示已联动提示）；
- 提供 `一键生成`、`中止生成` 与精简参数摘要（当前档案名、尺寸、步数、CFG、队列进度条，点击可跳去设置修改）；
- 生图完成后在下方直接展示微型预览（点击放大），附带 `发送到当前聊天`、`设为当前角色封面`、`重新生成`、`下载`，图片自动进入该角色图库与总图库。

### 剧情生词（按当前酒馆剧情生成提示词）

「标签工作台」编辑区工具栏与「角色与衣柜」底部快捷出图工作台均有 `剧情生词` 按钮。所有 AI 请求统一走全局 `requestAiCompletion`（优先副 API），弹窗顶部显示当前 AI 路由徽章。

- **面板配置**：`读取最近聊天条数`（默认复用全局 `recentChatCount`，快捷 `3 / 5 / 10` 条）、`目标输出风格`（MOSS 自然语言 / Tag / Anima / NAI）、`额外画面补充`（可选，如「近景特写」「只画顾采薇」）、`[✓] 剧情中出现的新角色自动生成外貌并加入当前角色卡的角色库`（默认勾选）、`[ ] 剧情中出现的新服装也同步加入衣柜`（默认不勾选）、`角色库匹配范围`（默认当前角色卡优先，未命中再检索全部角色；也可仅匹配当前卡）；下方可展开最近聊天预览。
- **生成流水线**：收集最近 N 条聊天记录（过滤系统块）+ 角色库精简索引（`id / name / gender / summary`）+ 服装索引 → 单次结构化 AI 分析返回严格 JSON（`sceneSummary`、`characters[].matchedCharacterId / name / gender / summary / appearance / matchedOutfitId / clothingPrompt / newOutfitName / newOutfitCategory`、`scenePrompt`）→ **本地强制拿库**：命中库内已有角色（ID 或姓名忽略大小写精准命中）直接取 IndexedDB 保存的 `appearance` 原文，绝不让 AI 篡改已固定的脸；服装命中库内 ID 时同样优先使用库内服装词；未命中的新角色若开启自动入库，立即写入 `characters` 表（`boundCardKey` / `boundCardName` 绑定当前角色卡、`style` 为当前风格、`sourceType: 'story'`、`sourceName: '剧情生成 · 角色卡名'`）并刷新画廊；勾选新服装入库且 `clothingPrompt` 非空未命中时写入 `outfits`（不绑定角色卡，记录 `sourceCharacterName`）→ 复用 MOSS 归一化与 `, wearing ` 拼接（Tag / Anima / NAI 走逗号拼接）与场景描述拼成完整最终提示词；所有出场人物（库内命中 + 自动新建）的 ID 自动写入编辑区 / 快捷工作台的「本次出图自动归类角色」标签栏（`characterIds`），并联动角色绑定 LoRA（若角色开启自动启用绑定 LoRA）。
- **结果面板**：绿色徽章 `✓ 库内直取：顾采薇`、蓝色徽章 `+ 新建入库：林晓`（可点击直接打开编辑弹窗）、未入库临时角色标记、一句话画面摘要、「本次出图自动归类角色：…」、可微调的最终英文提示词预览框；提供 `写入编辑区（替换）`、`写入编辑区（追加）`、`写入并直接出图` 三个按钮；出图后自动归类进对应人物图库与总图库。

### 总历史图库（按角色筛选与补分类）

「历史」弹窗顶部新增「按角色筛选」胶囊条：`全部 | 各角色名 | 服装静物 | 未归类`；每张历史详情新增 `归类到角色`、`设为角色封面`、`设为服装预览图` 按钮，方便给旧图补分类。

---

## 从世界书 / 龙血玄黄·数据库提取人物与服装

角色与衣柜页右上角「从世界书 / 数据库提取」打开提取向导，内置提取提示词（`src/extractPrompts.js`），开箱即用。

- **数据源**：`酒馆世界书` | `龙血玄黄·数据库 (shujuku)` | `导入数据库 JSON 文件`。
- **世界书**：自动收集当前角色绑定、当前聊天绑定与全局启用的世界书，选中某本后列出条目（标题 / 关键词 / 搜索 / 勾选），只把勾选条目的正文送给提取引擎。
- **shujuku**：表清单（表名 + `2行·10列`）、自动智能预选（正向表名/列命中且非空；不勾 `日记/纪要/备忘录/地图/技能/检定/杂表`）；展开可勾选人物行（姓名 / 性别 / 前 40 字外貌预览）；可过滤性别、允许跳过超长剧情列（`过往经历`、`最近亲密互动`、`恋爱日记`），只喂 姓名 / 性别 / 一句话介绍 / 身份 / 外貌特征 / 服装 等字段。
- **配置**：性别过滤（全部 / 仅女性 / 仅男性）；目标风格 4 选 1（MOSS 自然语言英文短语、Danbooru Tag、Anima、NovelAI NAI）；`同时将套装拆分为散件（上装/下装/鞋袜/配饰）`（默认关）；`排除超长纯剧情字段`（默认勾选）；配置区下方显眼展示 **`查看 / 编辑内置提取提示词（含人物与衣柜规则）`** 入口：点击「展开预览 / 微调」可查看并临时微调当前风格的系统提示词（不写入设置），切换目标风格或勾选「拆分套装为散件」时实时同步刷新预览与摘要，并提供「恢复内置默认」。
- **MOSS 提取规范（内置规则）**：统一单短语无句号格式（`appearance` / `outfits[].prompt` / `parts[].prompt` 首字母小写、末尾无标点、禁止 `She is... She has... Her body is...` 多句）；外貌约 30~55 词、以不定冠词主体开头（如 `a slender teenage girl with ...`），禁性格/情绪/气质虚词（`vibrant` / `mischievous` / `affectionate` / `flexible` / `gracefully` 等），把网文修辞转客观视觉英语（`fair smooth skin`、`soft creamy-blonde hair`、`full natural rosy lips`）；服装单品约 10~25 词、套装约 20~45 词，按「颜色 + 材质纹理 + 版型剪裁 + 关键结构细节」组织，禁 `luxurious` / `glamorous` / `elegant` / `delicate` / `stunning` / `sexy` 等空泛评价词；服装字段绝对纯净（禁人称代词、`She wears` / `wearing` / `dressed in` / `a girl in` / `on her body` 等穿戴词与身体词），外貌与服装均禁画风/构图/人数/背景/光影词（`anime` / `realistic` / `solo` / `character sheet` / `white background` / `studio lighting` 等）与下划线、`(tag:1.2)` 权重括号；同角色同类服装去重合并（如「真丝睡袍」与「酒红真丝睡袍」合并为信息最完整的一条）。
- **核心规则**：强制严格 JSON；宁缺毋滥不脑补；人衣严格分离；套装 `category: "set"` + `sourceCharacterName`；勾选拆散件时再拆出各部位。
- **预览与入库**：解析后在弹窗预览里可勾选角色/服装、微调字段、删除拆件；同名角色可选择「覆盖更新外貌」或「保留原外貌、仅追加新套装到推荐服装」；点击「确认入库」后写入 IndexedDB 并显示「新增 X 个角色、更新 Y 个角色、新增 Z 件服装」。预览中若角色外貌混入服装词会阻止入库并提示。
- **滚动位置与选择记忆**：勾选/取消表、展开/收起人物行时列表滚动条保持原位不跳回顶部；提取选择（按数据源分别记录数据库表名集合、取消勾选的人物行 `表名::行号`、世界书勾选条目、性别过滤、目标风格、拆散件、跳过超长字段）持久化到 `extensionSettings.extractPrefs`，关闭再打开自动恢复上次勾选与配置；只有首次无记录或主动点击「智能预选」时才重新按启发式预选。

### 与 `AlbusKen/shujuku` 的只读对接说明

扩展对 `AlbusKen/shujuku`（酒馆数据库 / 龙血玄黄）**只读、无侵入**，不修改它的表、聊天记录或任何全局对象，分三层依次尝试：

1. **宿主 API 层**：检测 `window.AutoCardUpdaterAPI`（兼容 `AutoCardUpdaterV2API`），调用 `exportTableAsJson()` 等导出方法读取当前数据库快照；
2. **聊天快照层**：当宿主 API 不可用时，读取最近聊天记录末尾的 `TavernDB_ACU_*` 快照（消息 `extra` 字段中的表数据）；
3. **JSON 文件层**：用户可自行导出并上传数据库 JSON 文件，复用同一解析器（兼容 `sheet_*` 形态 `{ name, content: [[表头], [行...]] }` 以及 `rows` / `headers` 变体）。

界面会明确标注当前实际使用的来源（`AutoCardUpdaterAPI.exportTableAsJson()` / 聊天记录快照 / 导入文件）；任何浏览与提取操作都不会回写数据库，也不会因为浏览数据而自动写入衣柜。

---

## 存储分层

| 数据                                                 | 位置                                                                                                 | 说明                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------ |
| 当前档案、多套档案结构、工作流预设、固定提示词与触发器、连接/生成参数、尺寸预设、随机规则（含模板）、全局 AI / 副 API 设置（`translation`：服务模式、Base URL、路径模式与自动探测记忆规则、模型列表缓存、Key、系统提示词、max_tokens / 温度 / 超时、回退开关）与 **API 配置档案**（`apiProfiles` / `activeApiProfileId`，每套含 15 个字段，旧 `translation` 自动迁移为首套「默认 API 配置」）、**提取向导偏好**（`extractPrefs`：按数据源的选中表名 / 未勾选人物行 / 世界书勾选条目 / 性别过滤 / 风格 / 拆散件 / 排除超长字段）、界面偏好（含 `ui.autoMatch`、`ui.glossaryCollapsed`、`ui.globalServiceCollapsed`、`ui.wardrobeQuickCollapsed`、`ui.historyCharacterFilter`、`ui.activeCharacterTab`、衣柜子页签/筛选/当前角色）、各档案 `updatedAt`、词库包下载源 | `SillyTavern.getContext().extensionSettings['st-comfy-prompt-studio']` + `saveSettingsDebounced()` | 随酒馆设置保存，跨设备取决于酒馆设置同步 |
| 分类、标签、编辑区提示词预设、角色预设（`characters`，含 `boundLoras` / `autoApplyBoundLoras` / 封面与缩略图）、服装预设（`outfits`，含 `style` / 预览图与缩略图）、生图历史（含 `characterIds` / `outfitIds` 归类、`mode` / `outfitId`、原图 `blob` 与缩略图 `thumbBlob`）、图片 Blob | 当前浏览器 IndexedDB（库名 `st-comfy-prompt-studio`，v2 起标签与分类带 `packId` 索引；v3 新增 `characters` / `outfits`；v4 新增 `history.characterIds` / `history.outfitIds` multiEntry 索引与缩略图字段，`onupgradeneeded` 幂等升级旧库不丢数据） | 支持全量 JSON 导出/恢复（含角色与服装及缩略图）；历史最多自动保留 200 条；词库包按 `packId` 卸载 |

- 「导出数据」默认包含历史与图片 Base64，可能很大；可取消勾选。
- 导入全量备份会覆盖当前扩展设置和 IndexedDB 数据（分类/标签/预设/角色/服装/历史）。若备份刻意不含历史，导入时保留现有本地历史；旧版备份没有 `characters` / `outfits` 字段时按空数组处理。
- 词库包下载源（`packs.mirror`：`raw` / `jsdelivr` / `custom`，以及 `packs.customPrefix`）同样保存在酒馆设置中，刷新后保留。
- **注意：** 副 API Key 会以明文进入酒馆 `settings.json` 和备份 JSON，共享实例请勿填写敏感 Key。
- 卸载/禁用不会自动删除数据；在扩展管理器点「Clean extension data」会执行 `onClean`，清空本扩展的 IndexedDB 和设置命名空间。

---

## 全局 AI / 副 API 设置（统一 AI 服务）

设置页（「出图设置」）顶部第一个区域是「**全局服务（全档案共用）**」聚合区，其中的「**全局 AI / 副 API 设置**」卡片是插件内所有 AI 功能的统一入口：**AI 辅助组词、快捷中文翻译、编辑区 Tag 一键翻译、固定提示词一键翻译、世界书 / 龙血玄黄·数据库提取、角色风格转换、测试连接、测试翻译**全部使用这里的配置，不再各走各的接口。主弹窗顶栏仍只有「标签工作台 / 角色与衣柜 / 出图设置」三个主标签页，副 API 没有独立成主标签。

### AI 服务模式

- **副 API（OpenAI 兼容接口）**：所有 AI 功能只调用下方配置的副 API（`POST /chat/completions`，`Authorization: Bearer <Key>`），**绝不回退酒馆主 LLM**；没有配置或调用失败时直接报错。
- **酒馆当前 LLM**：所有 AI 功能走酒馆的 `generateQuietPrompt`。
- **副 API 失败时自动回退到酒馆当前 LLM**（默认关闭）：开启后，副 API 调用失败会自动改用酒馆当前 LLM 完成本次请求，并弹出 Toast 提示已回退；关闭时失败只报错、不消耗酒馆主 LLM。

### 副 API 地址与路径模式

- 填写 **Base URL**（例如 `https://gcli.ggchan.dev/` 或 `https://x.com/v1`），输入框下方实时显示最终接口预览：`模型接口：…/models ｜ 对话接口：…/chat/completions`。
- **路径模式** 3 档：
  - `自动探测（默认）`：地址里已带版本段（`/v1`、`/v1beta` 等）时直接追加；否则先尝试一种拼接（默认先补 `/v1`），遇到 404 自动回退到另一种拼接（不补 `/v1`）重试一次，并把成功的规则记住（旁边显示「已记住路径：…」，下次优先使用）。
  - `不补 /v1（直接拼接）`：`<Base URL>/models`、`<Base URL>/chat/completions`。
  - `自动补 /v1`：`<Base URL>/v1/models`、`<Base URL>/v1/chat/completions`。
- 如果 Base URL 已经写成完整路径（末尾是 `/chat/completions` 或 `/models`），会原样保留并推导同级接口，不会重复拼 `/v1`。

### 拉取模型列表

- 点模型名旁的「**拉取模型**」：带 `Authorization: Bearer <Key>` 请求 `GET /models`，支持 `{ data: [{ id }] }`、`{ models: [...] }`、纯字符串数组等常见返回形态；去重、按自然顺序排序后缓存到设置里（跨刷新保留，也随全量备份导出），并自动展开可搜索下拉。
- 模型名输入框支持**手动输入**（中转服务不提供 `/models` 时直接填模型名即可）；输入关键字实时过滤下拉，`↑/↓` 选择、`Enter` 确认、`Esc` 关闭。
- 失败提示会区分原因：`401/403` 提示 Key 无效或无权限；`404` 提示路径不匹配并建议切换路径模式；网络错误 / 跨域提示「连接副 API 失败（跨域 CORS / 网络不通）」。

### 高级参数与测试

- 紧凑一行高级参数：`最大输出 Token (max_tokens)` 默认 `2048`、`温度 (Temperature)` 默认 `0.3`、`请求超时（秒）` 默认 `60`。
- 「**测试连接**」：发一次最小握手请求，成功显示如 `连接成功 · gemini-2.5-flash · 1.2s`（酒馆 LLM 模式显示 `连接成功 · 酒馆当前 LLM · …`），失败显示具体原因；按钮测试期间显示加载态并在结束后复位。
- 「**测试翻译**」：用「一个女孩在雨中」做一次真实翻译测试。
- 每个 AI 弹窗（AI 辅助组词、提取向导、风格转换）顶部都会显示路由徽章：`当前 AI：副 API · gemini-2.5-flash` 或 `当前 AI：酒馆当前 LLM`，一眼看出本次请求会发往哪里。

### 配置字段与旧设置迁移

- `translation` 字段：`provider`（`'api' | 'llm'`）、`apiUrl`、`apiKey`、`model`、`systemPrompt`、`pathMode`（`'auto' | 'none' | 'v1'`）、`apiPathStyle`（自动探测成功后记住的规则，`'' | 'none' | 'v1'`）、`fallbackToLLM`（默认 `false`）、`maxTokens`（默认 `2048`）、`temperature`（默认 `0.3`）、`timeoutSec`（默认 `60`）、`models`（缓存数组）、`modelsFetchedAt`。
- 旧版本保存的 `translation`（`provider` / `apiUrl` / `apiKey` / `model` / `systemPrompt` 等）在读取时经 `normalizeTranslationSettings()` 自动补齐新字段，**不会丢失原有 Key 与模型名**；备份导出/恢复同样走该规范化。
- 使用外部副 API 时，聊天片段、标签文本、世界书/数据库条目会发送到该服务，隐私和费用由使用者自行承担。
- Token 数是**估算值**（按字符/词长近似），不等同某个具体 CLIP tokenizer 的精确计数。

### 保存与切换 API 配置档案（独立 `.json` 导出 / 导入）

卡片最上方的操作条可以保存多套 API 配置（例如「默认 API 配置」「Gemini 备用」「本地 Ollama」）：

- **已保存配置下拉**：切换即加载该配置的地址、Key、模型、路径模式、模型缓存、高级参数、回退开关与「AI 读取最近聊天条数」，并同步刷新地址预览与模型下拉缓存。
- **保存配置**：把当前表单覆盖保存到选中的配置；**另存为**：输入名称新建一套并立即切换生效；**重命名**；**删除**（至少保留一套，删除当前配置会自动切到剩余的第一套）。
- **导出配置文件 (.json)**：导出当前配置为独立文件 `ComfyPromptStudio_api-profile_<名称>_<日期>.json`；**导出全部配置 (.json)** 导出 `ComfyPromptStudio_api-profiles_all_<日期>.json`（含全部配置与当前激活 id）。
- **导入配置文件 (.json)**：选择本地文件，校验后合并（新 id、重名自动追加序号）并自动切换到导入的配置；兼容单配置、全部配置与裸配置对象。
- ⚠️ 导出的配置文件**包含明文 `apiKey`**（操作条下方有提醒），请勿当作公开备份分享。
- 每套配置字段：`id`、`name`、`provider`、`apiUrl`、`pathMode`、`detectedPathMode`、`apiKey`、`model`、`cachedModels`、`maxTokens`、`temperature`、`timeoutSec`、`recentChatCount`、`systemPrompt`、`fallbackToStLlm`。
- 旧版本设置里已有的副 API 地址 / Key / 模型 / 缓存会在首次加载时自动迁移为首套「默认 API 配置」（`api_default`），**不会丢失旧 Key**；修改任意 AI 字段会同步写回当前激活配置；全量备份导出/恢复同样包含 `apiProfiles` 与 `activeApiProfileId`。

---

## 手机端显示与滚动列表

- **不再被酒馆界面遮挡**：工作台 `#cps-root`、二级弹窗、Toast、模型下拉与输入自动匹配浮层全部直接挂载在 `document.body` 下；每次打开工作台都会把它重新移到 `body` 末尾并自动收起宿主已展开的扩展菜单（`#extensionsMenu`）。层级为工作台 `99990`、子弹窗 `99995`、Toast / 下拉 / 自动匹配 `99999`，并带 `isolation: isolate`，压过 SillyTavern 移动端 `#sheld` / `#top-bar` 等界面。
- **移动端视口**：屏幕宽度 `<= 768px` 时工作台固定全屏 `100vw × 100dvh`（保留 `100vh` 兜底），自动适配刘海/底部安全区（`env(safe-area-inset-*)`），滚动限制在弹窗内部（`overscroll-behavior: contain`）。
- **列表不再被压扁**：模型下拉（几十个模型）、提取向导的数据库表格卡片（十几张表）、自动匹配结果、预设/服装/词库包/角色等纵向滚动列表的子项都固定了最小高度（模型项 `34px`、表格卡片与表头 `42px`）且不参与 Flex 压缩，内容超出时正常滚动而不是被压成细条。
- 亮色主题下浮层（包括已挂到 `body` 的自动匹配弹窗与 API 配置操作条）仍保持浅底深字，高对比度可读。
- **3:4 画廊移动端**：屏幕宽度 `<= 768px` 时角色与服装画廊固定每行 2 张 3:4 卡片，角色详情与服装详情改为单列，绑定 LoRA 行重排为两行；快捷出图工作台与微型预览自适应窄屏。
- **搜索框结构统一**：所有搜索框使用 `.cps-searchbox`（放大镜绝对定位在输入框左侧内部，`padding-left` 预留位置）；横向搜索行用 `.cps-searchbox-row` / `.cps-wardrobe-search-row` / `.cps-wardrobe-toolbar-right` / `.cps-library-searchbar` / `.cps-extract-row` 包裹，`.cps-searchbox` 基础规则为 `flex: 0 1 auto; height: auto`、只在横向搜索行内伸展。**不要把 `.cps-searchbox` 直接放进纵向 Flex 容器（如 `.cps-detail-block`、`.cps-side-tools`）**，否则旧写法 `flex: 1 1 180px` 会把 flex-basis 当作高度、把搜索框撑成 180px 高（放大镜落到输入框下方并留出大块空白）；「角色详情 → 所有服装（衣柜混搭）」已改写为 `.cps-searchbox-row.cps-detail-mix-search` 并带实时计数 `N / M 件`。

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
    ├── db.js                  # IndexedDB（分类/标签/预设/角色/服装/历史/备份，v4，分批写入，缩略图与归类索引）
    ├── profileManager.js      # extensionSettings 中的档案/工作流/固定词/词库包下载源/全局 AI 配置与 API 配置档案（含旧设置迁移）CRUD
    ├── comfyApi.js            # REST/WS、/object_info、队列、超时、中断、轮询
    ├── workflowEngine.js      # 占位符、触发词、LoRA 注入、映射与校验
    ├── workflowVisualizer.js  # 原生 SVG 节点拓扑与参数编辑
    ├── promptParser.js        # 文本/胶囊双向解析、权重、随机规则
    ├── randomRules.js         # 随机规则语义识别、内置模板、模板 CRUD、旧配置迁移、NSFW 联动
    ├── tagAutocomplete.js     # 输入自动匹配：内存索引、词段分析、匹配排序、回填计算
    ├── editorGlossary.js      # 编辑区中文匹配对照：内存索引反查、权重/禁用/LoRA 识别、摘要
    ├── wardrobe.js            # 角色/服装纯逻辑：部位分类、人衣校验、混搭拼接、合并、绑定 LoRA 规范化、纯服装提示词、缩略图规格、标签库只读映射
    ├── extractPrompts.js      # 内置人物与服装提取 / 风格转换提示词、JSON 解析与归一化
    ├── loreDatabaseAdapter.js # 双数据源适配：世界书探测/回退、shujuku 三层只读、智能选表/选行
    ├── tagImport.js           # 文本/CSV/JSON/WeiLin JSON/SQL 词库解析与格式识别
    ├── packManager.js         # 词库包清单、镜像 URL、GitHub 树拉取与错误提示
    ├── stIntegration.js       # 聊天读取、generateQuietPrompt、插图、统一 AI 调度（requestAiCompletion）、副 API URL 规范化 / 拉取模型 / 错误分类 / 测试连接
    ├── uiKit.js               # 对话框/Toast/文件下载/Canvas 缩略图（createImageThumbnail）等原生 DOM 小工具
    └── ui.js                  # 主弹窗、三个主标签页（工作台 / 角色与衣柜 / 出图设置）、全部事件与生成流程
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
- 随机规则的分类语义按分类名关键词与标签数自动识别；如果你的分类命名非常特殊（既不含「人物/服饰/场景/镜头」等常见词），模板会自动跳过该分类，你可以在对话框里手动为它设置抽取数量，或用「另存为新模板」保存自己的配比。
- 输入自动匹配依赖浏览器 `compositionstart` / `compositionend` 处理中文输入法；已在 Chromium 桩环境用合成事件验证，macOS / Windows 各输入法的真实组合时序仍建议在真实酒馆里体验一次。
- 角色与衣柜：`AlbusKen/shujuku` 的只读接口（`window.AutoCardUpdaterAPI.exportTableAsJson()`、`TavernDB_ACU_*` 聊天快照、JSON 文件）在桩环境用 mock 数据验证；不同版本的 shujuku 若修改了 API 名称或快照字段，可退回「导入数据库 JSON 文件」继续使用。
- 提取向导与所有 AI 功能依赖当前配置的 AI 服务（「全局 AI / 副 API 设置」里的副 API，或酒馆 `generateQuietPrompt`）；不同模型对「严格 JSON」「人衣分离」的遵循程度不同，入库前请在预览里核对并按需微调，外貌含服装词时扩展会阻止入库。
- 副 API 的「拉取模型」依赖目标服务提供 `GET /models` 且允许浏览器跨域（带 `Authorization` 会触发预检）；部分中转只支持 `/chat/completions` 而没有 `/models`，此时可手动输入模型名正常使用，不影响翻译、组词、提取与风格转换。
- 副 API 的 401/403 统一提示「Key 无效或无权限」；个别中转在额度耗尽或模型不存在时也会返回 403/404，具体错误文案可能需按供应商说明核对。
- 路径模式「自动探测」只在「补 `/v1`」与「不补 `/v1`」两种拼接之间回退；如需其他版本段（如 `/api/v2`），请把版本段直接写进 Base URL（会被识别为显式版本段，不再自动补 `/v1`）。
- 自动探测记住的规则保存在 `translation.apiPathStyle`；手动切换路径模式会清空记忆并重新探测。副 API 模式的默认行为是**绝不回退酒馆主 LLM**，只有显式打开「副 API 失败时自动回退到酒馆当前 LLM」才会回退并弹出 Toast。
- 标签库服饰页签是只读映射，命中分类取决于本地标签库的分类命名（服饰 / 服装 / 汉服 / 鞋 / 配饰 / 内衣 / 穿搭 等）；未命中分类的标签不会出现在该页签，也不会被复制进衣柜数据库。
- 手机端防遮挡与 `100dvh`/安全区适配已在 390×844 视口 + 桩内高 z-index `#sheld`（30000）/ `#top-bar` / `#extensionsMenu` 下验证，但**尚未在真实 SillyTavern 1.19.0 手机浏览器上实测**；若真实设备上仍有更高层级或 `top-layer` 悬浮层，请按实际截图反馈调整 `style.css` 末尾的层级常量。
- 导出的 API 配置文件（单配置 / 全部配置 `.json`）包含明文 `apiKey`，导入时按新 id 合并、不覆盖现有配置；分享或上传前请自行脱敏。
- 列表防压扁通过 CSS 最小高度与 `flex-shrink: 0` 保证；若未来新增滚动列表，请沿用 `style.css` 末尾的守卫写法（见 `HANDOFF.md` 4.1 第 32 条）。
- 3:4 画廊缩略图用浏览器原生 Canvas 生成（优先 WebP，失败回退 JPEG/原图）；已在 Chromium 桩环境验证生成与体积小于原图，其他浏览器/移动端的 WebP 编码质量与耗时未逐一实测。IndexedDB 配额不足时 `addHistory` 会先丢弃 `thumbBlob` 再丢弃原图。
- 纯服装预览图在桩环境断言了提交给 mock ComfyUI 的正面/负面提示词含无人物关键词且不含角色外貌与角色绑定 LoRA；真实工作流若在节点里硬编码了人物词或固定 LoRA，需要自行调整工作流，扩展只能保证不改写你工作流里的其它节点。
- 提取向导偏好 `extractPrefs` 以表名（`selectedTables`）和 `表名::行号`（`uncheckedRows`）为键持久化；若同名表结构发生大幅变化，旧的行号取消记录可能不再对应，可点「智能预选」重置。
- 快捷出图工作台与主工作台共享同一份草稿，但生图参数仍取当前配置档案；在衣柜页切档后参数摘要会同步刷新。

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

- **语法检查**：`index.js` 与 `src/*.js` 共 19 个 ES Module 全部通过 `node --check`。
- **纯逻辑单测**：`node .research/cps-core.test.mjs` → `CORE TESTS PASS`（提示词解析/权重/禁用/序列化、工作流校验与自动绑定、占位符类型保持、触发器、LoRA 计划、`/object_info` 解析、`TaskQueue` 并发上限、`profileManager` 空工作流起点；`tagImport` 格式识别与解析：真实 WeiLin `tags_2025_03_31.sql` 3926 行 / 10 分类、NSFW 词库 161 行、Danbooru 分卷 2000 行，多行 `INSERT` / 反引号 / 转义 / 注释 / 中英文写反保护 / 通用表与位置插入，WeiLin JSON 包装、嵌套分类树、字典、DB dump；`packManager` 的三种镜像 URL 拼接、GitHub 树解析、本地优先合并与清单校验；`randomRules` 分类语义识别（含 `bulk` 名称与 >3000 条判定、`nsfw` 名称正则）、4 个内置模板配比、同名语义分类均分、无对应分类跳过、NSFW 开关分配 1~2 个、旧配置迁移 `legacy_custom`、模板 CRUD / 重命名 / 复制 / 删除内置抛错、`prepareRandomRules` 自动填充与定制保留、NSFW 剥离、常用防雷词去重；`randomPickTags` 的 NSFW 门控与 `avoidTags`；`profileManager` 的随机规则迁移与 `ui.autoMatch === true`；`tagAutocomplete` 的索引 bulk 判定、词段分析与前导括号、空格/下划线/单词边界/子串/中文/bulk 排序、`limit 40`、回填替换/自动补逗号/保留括号与换行；以及本轮新增的 `editorGlossary` 反查（权重/禁用/未收录/LoRA 识别与摘要）、`wardrobe`（8 部位分类、人衣校验词表、混搭拼接、推荐服装、筛选、同名合并 append/overwrite、标签库只读映射不修改原数组）、`extractPrompts`（4 种风格提示词特征、拆散件开关、JSON 容错解析与归一化、风格转换提示词与解析）、`loreDatabaseAdapter`（世界书名称收集/条目归一化/host 与 `/api/worldinfo/get` 回退、shujuku 三层只读与错误回退、`sheet_*` 多形态解析、智能选表与跳过原因、行预览、性别过滤/长剧情列排除/行子集/字数预算截断）；以及全局 AI / 副 API 调度：URL 规范化（带/不带 `/v1`、完整 `/v1/chat/completions`、`/models`、`/v1beta/openai`、`none`/`v1` 模式、`preferredStyle` 候选顺序、非法输入）、接口预览文案、模型列表多形态解析与去重排序、路由描述 `describeAiRoute`、`normalizeTranslationSettings` 与 `mergeDefaults` 旧设置迁移不丢 Key、fake fetch 验证副 API 模式不调用 `generateQuietPrompt` 且请求体/鉴权正确、LLM 模式只调用 `generateQuietPrompt`、401 关闭回退抛错 / 开启回退调 ST 并触发 `onFallback`、自动探测 404 回退并触发 `onPathResolved('none')`、`fetchModelList` 404 回退与 `autoResolved`、401 与 CORS 错误分类、`testAiConnection` 的 `label`；以及 API 配置档案：默认 `api_default` 与 15 字段、`normalizeApiProfile` 别名映射与 clamp、旧设置迁移保留旧 Key/模型/缓存、保存同步、新建/切换/重命名/同名报错、单配置与全部配置导出、导入生成新 id 与名称去重并写入 live translation、缺 profile 抛错、删除 active 回退、`replaceSettings` 保留 profiles 与旧备份迁移；第九次更新新增纯服装提示词 `buildOutfitOnlyPrompt`（`moss` 与 `tag/anima/nai` 两套精确正负面）、`THUMBNAIL_SPEC`、`normalizeBoundLora(s)` 去重与字段规范化、`normalizeCharacter` / `normalizeOutfit` 新字段保留、`normalizeExtractPrefs` 默认值与 `saveExtractPrefs` 深合并读写、`saveActiveProfileNow()` 写入 `updatedAt`、档案 A/B 的模型/采样/调度器/VAE/CLIP/宽高/步数/CFG/种子与两个 LoRA 兼容开关隔离、`replaceSettings` 迁移 `extractPrefs` 并保留 `profiles[].gen/updatedAt`；第十一次更新新增 `MOSS_EXTRACTION_RULES`（6 条）与 MOSS 系统提示词关键词及 Tag/Anima/NAI 隔离、`normalizeMossSegment/Outfit/Appearance`、`stripOutfitWearingText`、`sanitizeOutfitPromptForPure`、`endsWithWearing`、`composePureOutfitPrompt`、`composeWardrobeWritePrompt`（外貌 + 单件/两件/三件、纯服装替换/追加、空编辑区、末尾已 `wearing`、去重、已有外貌、无关既有文本、Tag 逗号回退、原 `outfit.prompt` 不被修改）、`buildOutfitOnlyMossPrompt` 与 `promptOverride`，以及 `buildOutfitOnlyPrompt` 新平铺模板断言）。
- **第十二次更新新增单测**：`normalizeCharacter` 保留 `boundCardKey` / `boundCardName` 且旧数据为空串、`normalizeStCardKey` / `buildStCardKey` / `countUnboundCharacters`、`filterCharacters` 按 `cardKey`（精确 / `__unbound__` / 空 / `all`）、`mergeCharacterWithExisting` overwrite 保留绑定、`story` 来源类型、`buildStoryPromptSystemPrompt` / `buildStoryPromptUserPrompt` 关键区块与 JSON 契约、`parseStoryPromptResponse`（去人称 `She wears` / `wearing … on her body`、非法 `newOutfitCategory` 兜底、空数组）、fake `SillyTavern.getContext` 下 `getActiveStCardInfo`（`card:${avatar}` / 无 avatar 回退 `card:${name}` / 群聊 `group:42` / 空上下文）与 `subscribeStCardChanges`（`chat_changed`、`character_selected`、解绑后不再触发）。
- **manifest 校验**：`validate-extension-manifest.mjs` → `pass: true`，0 错误 / 0 警告。
- **浏览器 UI 联调（SillyTavern 桩 + mock ComfyUI + mock OpenAI 兼容端点）**：`node .research/cps-browser-test.mjs` 驱动 headless Chrome 跑完 67 个步骤，全部通过（截图在 `.research/shots/`）：
  - **卡片瘦身几何 + 角色卡绑定自动切换 + 剧情生词闭环**（第十二次更新）：断言外层角色卡宽 ≤ 165px、3:4 比例、遮罩占比 20%~30%、仅两行信息（角色名 + 性别/风格徽章、`👕 X · 🖼️ Y`）、占位卡面无重复简介、右上角 2 个圆形图标按钮；服装卡（服装预设外层与角色详情衣柜）宽 ≤ 150px、遮罩高 ≤ 36px 且仅单行名称、`title` 含名称 + 部位标签 + 完整英文提示词、底部按钮区高 ≤ 38px 且恰好 `写入 / 替换 / 预览` 三按钮不折行、编辑/删除位于封面右上角、勾选框保留，暗 / 亮截图 `53-compact-cards-dark.png`、`54-compact-cards-light.png`；模拟 `ctx.characters` 切换 `card:A.png` → `card:B.png` 并触发 `chat_changed`，断言角色库自动切换、停留在旧卡角色详情时自动返回新卡画廊、`outfits` 数量不变（全局共享）、分段胶囊 `当前卡：都市物语 · 3` / `全部角色 · 5`、未绑定旧角色提示条与「全部归入当前卡」写入 `boundCardKey: 'card:A.png'` / `boundCardName: '都市物语'`、`全部角色` 视图显示全部角色与归属标签，截图 `55-card-scope-unbound-dark.png`、`56-card-scope-all-dark.png`；重置聊天含库内顾采薇 + 新角色林晓 + 系统块，配置副 API 后打开「剧情生词」弹窗断言路由徽章含 `副 API`、默认勾选 / 风格选项 / 快捷条数 / `card-first`、生成结果徽章 `库内直取：顾采薇` 与 `新建入库：林晓`、最终提示词使用 IndexedDB 中顾采薇原始 `appearance`（不含 AI 篡改的 `WRONG AI APPEARANCE`）并含库内汉服服装词、新角色外貌与穿着短语、场景描述、聊天预览不含系统块、副 API 请求体含 `[CPS_STORY_PROMPT]` 与 `顾采薇`；断言新角色写入 `characters` 表且 `boundCardKey: 'card:A.png'` / `boundCardName: '都市物语'` / `sourceType: 'story'` / `style: 'moss'`、`outfits` 不变、角色画廊 +1；亮 / 暗主题下徽章 / 归类说明 / 提示词框 / 勾选项对比度 ≥ 4.5，截图 `57-story-prompt-dark.png`、`58-story-prompt-light.png`；写入编辑区（替换）后快捷工作台同步、待归类徽章同时包含两位角色；「写入并直接出图」后新记录 `characterIds` 含两位角色 ID、总历史仅 1 条、两位角色图库均出现该图、待归类清空；
  - **出图设置分区 + 配置档案显式保存**：断言出图设置第一个分区为可折叠的 `global-services`（含嵌套 `connection` 与 `ai`、标题、共享说明、`#cps-global-summary` 实时摘要，折叠后摘要仍可见）；用 `profileManager` 建 `专项档案A/B`、`专项固定词A/B`、`专项工作流A/B` 后经 UI 切档，分别绑定工作流与固定词、修改模型/采样/调度器/VAE/CLIP/宽高/步数/CFG/种子、添加 LoRA 并改强度、切换两个兼容开关，断言「有未保存修改」红点出现，点击「保存当前档案」后 Toast、红点清除、`updatedAt` 与「上次保存：」出现；切到 B 配置后再切回 A/B，逐项断言工作流 JSON、固定词前置/后置/负面、触发器徽章 `1/1` / `0/0`、全部生成参数、LoRA 列表与强度、兼容开关、`#cps-api-url` 与 `settings.connection.apiUrl` 均准确隔离刷新且 `dirty=false`，并直接断言 `extensionSettings.profiles[id]` 存储；
  - **提取向导滚动保持 + 选择持久化 + 搜索框布局**：mock 19 张 shujuku 表，滚到底部勾选/展开最后一张表并取消首行，断言 `#cps-x-shujuku-tables` 的 `scrollTop` 保持原位不跳 0；切换性别过滤/目标风格/拆散件后关闭再打开，断言勾选数量、最后表选中、首行仍未勾选、风格/性别/拆散件与页脚提示完整恢复；点击「智能预选」后断言 `uncheckedRows` 清空；断言衣柜混搭与侧栏「提示词预设」搜索框 `.cps-searchbox` 图标 `position: absolute` 且位于框内、容器高 ≤ 46px 且贴合输入框、行高正常、无多余空白行（截图 `47-sidebar-preset-search-fixed.png`）；
  - **3:4 画廊 + 角色/服装详情 + 纯服装生成 + 快捷工作台双人归类 + 历史筛选**：断言角色与服装网格桌面 3–5 列、卡片 3:4 比例、性别/风格/部位/来源徽章与统计角标；进入角色详情断言三分区、子页签、封面操作与绑定 LoRA 保存；断言「所有服装（衣柜混搭）」搜索框 `#cps-outfit-search` 容器高 ≤ 46px 且与输入框高差 ≤ 4px、放大镜在输入框内左侧垂直居中（偏差 ≤ 2px）、搜索框后紧跟折叠态 `#cps-mix-preview`（高 ≤ 46px，搜索行到预览条间距 ≤ 14px、到网格总间距 ≤ 72px）、无游离图标、实时过滤/清空与计数 `N / M 件` 正确（截图 `46-outfit-mix-search-fixed.png`）；打开服装详情断言三合一预览，点击「生成纯服装预览图（无人物）」后断言 mock ComfyUI 收到的正面含平铺模板 `Commercial e-commerce flat-lay product photography of` / `empty garment only, strictly no person, no human model, no mannequin, no body parts` / `centered top-down view` 与清洗后的服装提示词、负面含 `person, human, woman`，不含角色外貌与角色绑定 LoRA，自动写入 `previewBlob/previewThumbBlob/previewHistoryId`，历史 `characterIds: []` / `outfitIds: [outfitId]` / `mode: 'outfit-only'`；「换种子重生成」断言两次 seed 不同；写入双人角色后快捷工作台徽章显示两人与 LoRA 联动提示，一键生成后同一条历史 `characterIds` 含两人、两位角色图库均出现、总历史仅 1 条；总历史筛选胶囊 `全部 / 各角色 / 服装静物 / 未归类` 数量与标签正确，历史详情含归类/设封面/设服装预览图按钮；亮色画廊 overlay 对比度 ≥ 4.5，截图 `43-wardrobe-gallery-dark.png`、`44-wardrobe-gallery-light.png`，390px 移动端 2 列截图 `45-wardrobe-gallery-mobile-390.png`；
  - **MOSS 提取规则 + 智能拼接写入 + 纯服装模板 + 三处提示词预览 + 双主题对比度**：服装预设页 `#cps-mix-preview` 初始折叠条（复制禁用、位置在混搭槽之后与 `#cps-outfit-closet-list` 之前、头部含「提示词预览」「已选 0 件」）、未选展开空态提示；新建旧格式服装 `A wine-red silk robe with lace trim.` 与 `She wears a white pleated skirt;`，勾选 1 件自动展开、纯服装预览归一化为 `a wine-red silk robe with lace trim`（无 final 行、头部 `已选 1 件 · MOSS 自然语言拼接`、note 含 `, wearing `），勾选 2 件为 `a wine-red silk robe with lace trim, a white pleated skirt`，一键复制 toast 且剪贴板文本一致，折叠/再展开；角色详情（顾采薇 `style: 'moss'`）勾选两件后 `#cps-mix-preview` 自动展开并紧邻 `#cps-outfit-closet-list`，纯服装与 `外貌 + 服装最终写入` 精确等于 `{归一化外貌}, wearing a wine-red silk robe with lace trim and a white pleated skirt`，两行标签与复制 final 正确；MOSS 混合替换写入等于最终预览（+ 绑定 LoRA 触发词）且两件服装原 `prompt` 未变，既有文本追加单件自动 `, wearing ` 衔接、再追加第二件末尾 `, wearing a white pleated skirt`，`1girl, wearing` 追加不重复 `wearing`，重复追加提示「已经在编辑区里了」且文本不变，推荐装替换与仅外貌替换（小写开头、无句号）正确；服装卡片描述带完整 `title`、眼睛按钮含「预览」且 `aria-expanded="false"`，点击展开 `.cps-outfit-prompt-full-text` 等于完整提示词并支持一键复制，点击描述区域同样原地展开且不打开编辑弹窗；编辑服装弹窗 `#cps-outfit-pure-prompt` 默认等于新平铺模板包装结果（以 `Commercial e-commerce flat-lay product photography of a wine-red silk robe with lace trim, neatly laid flat on a clean matte light-beige linen backdrop` 开头、以 `centered top-down view` 结尾、不含 `she wears|wearing`），面板 `#cps-outfit-pure-prompt-panel` 紧跟 `.cps-outfit-preview-actions`、随描述输入与风格切换联动并剥离 `She wears`，手改后不被联动覆盖、点「恢复默认模板」toast 并重新同步，手改 `hand edited flat lay prompt for wine-red robe` 后生成断言 mock ComfyUI 正面精确等于手改提示词、负面含 `person, human, woman`、原 `prompt` 不变、`previewHistoryId` 更新；提取弹窗 `#cps-extract-prompt-entry` 位于 `.cps-extract-config` 内并紧跟 `.cps-extract-switches`，标题含「查看 / 编辑内置提取提示词（含人物与衣柜规则）」与 `当前：…` 状态，展开后 `#cps-x-prompt` 出现，切 `moss` 实时含「MOSS 自然语言人物与衣柜提取规范」及单短语/去虚词/纯服装/禁画风/去重合并关键词，切 `split-parts` 同步拆分说明与 meta，临时微调后切 `tag` 自动刷新为 Tag 提示词（不含 MOSS 区块与微调），切回 `moss` 微调后「恢复内置默认」清除微调；暗/亮主题下预览面板代码块、标签、标题、说明、服装卡片原地预览、纯服装提示词框、提取入口标题/textarea/按钮/meta 对比度均 ≥ 4.5；截图 `48-wardrobe-mix-preview-dark.png`、`49-wardrobe-mix-preview-light.png`、`50-outfit-pure-prompt-dialog.png`、`51-extract-prompt-entry-dark.png`、`52-extract-prompt-entry-light.png`；
  - **手机端 Portal 顶层 / 防遮挡**：390×844 视口下动态插入高 z-index 宿主 `#sheld`（30000）/ `#top-bar`（30001）/ `#host-decoy`（30002）/ `#extensionsMenu`，并故意把 `#cps-root` 塞进 `#sheld`；点击菜单入口后断言工作台被重新挂到 `document.body` 末尾、`z-index: 99990` + `position: fixed` + `isolation: isolate`、外壳贴合视口且 `overscroll-behavior: contain`、`elementFromPoint(195,100)` 命中工作台、宿主扩展菜单已收起、Toast 与 `#cps-ac-popup` 父为 `body` 且 `z-index: 99999`；打开 AI 弹窗断言 `.cps-dialog-overlay` 父为 `body`、`z-index: 99995`、fixed 且命中、不超视口；截图 `39-mobile-occlusion-fixed.png`、`39b-mobile-dialog-fixed.png`；
  - **全局 AI 设置置顶 + API 配置档案**：断言出图设置第一个面板是 `ai`（第二个是 `profile`）、操作条位于 AI 卡片最上方且 7 个按钮齐全、含「导出配置文件 (.json)」「导入配置文件 (.json)」与明文 Key 提醒；配置 A（自动探测路径并记住 `detectedPathMode: 'v1'`、缓存 3 个模型、修改高级参数与聊天条数、开启回退）保存 → 另存为「Gemini 备用」并修改保存 → 切回「默认 API 配置」断言地址/Key/模型/路径模式/高级参数/聊天条数/回退开关/模型缓存全部恢复；导出单配置（写出 `shots/api-profile-export.json`，校验类型与全部字段）与全部配置（2 项、激活 id）；通过真实文件选择导入单配置 → 总数 3、名称去重「默认 API 配置 2」、字段与界面全部恢复；重命名、删除并回退激活项；亮色对比度 ≥ 4.5；截图 `40-api-profiles-light.png`；
  - **列表防压扁**：临时把 mock 模型改为 36 个并拉取，断言 36 项、每项高度 ≥ 32px、菜单可滚动（`scrollHeight > clientHeight`）、`elementFromPoint` 命中、菜单 `z-index: 99999`，亮色截图 `41-model-combo-36-light.png`；用 mock 的 `AutoCardUpdaterAPI.exportTableAsJson` 返回 19 张表，断言提取向导中 19 张表卡片与表头高度均 ≥ 36px、列表可滚动、卡片可命中，展开最后一张表后卡片高度 ≥ 60px、行高 ≥ 24px 且仍可滚动，亮色截图 `42-shujuku-tables-19-light.png`；
  - **全局 AI / 副 API 设置**：面板更名与描述、`AI 服务模式` 选项、路径模式 3 档、高级参数默认值（`2048` / `0.3` / `60`）、回退开关默认关、三种 Base URL 的实时接口预览；「拉取模型」在自动探测模式下先请求 `/v1/models` 收到 404 后回退 `/models` 成功（带 `Bearer` 头），断言去重排序后的模型缓存、记住的路径规则 `apiPathStyle: 'none'`、缓存时间、菜单展开、接口预览切换为无 `/v1`、按钮加载态复位与 `localStorage` 持久化；输入关键字过滤并点选模型、手动输入模型名生效；暗/亮主题截图 `35-ai-settings-dark.png`、`36-ai-settings-light.png` 与亮色对比度（标题/预览/输入框/按钮/徽章/菜单项/回退标签/路径提示 ≥ 4.5）；
  - **统一 AI 调度**：副 API 模式下依次触发「测试翻译」「AI 辅助组词」「提取向导预览」「角色风格转换」，断言全部命中 mock 副 API（请求体含模型、`Text: 一个女孩在雨中`、`Allowed tag library:`、`[CPS_EXTRACT]`、`[CPS_STYLE_CONVERT]`、`max_tokens` 正确）且 `generateQuietPrompt` 计数不变；三个 AI 弹窗顶部路由徽章显示 `当前 AI：副 API · gemini-2.5-flash`（暗/亮截图 `37-ai-route-badge-dark.png`、`38-ai-route-badge-light.png`，亮色对比度 ≥ 4.5）；「测试连接」加载态 → `连接成功 · gemini-2.5-flash · Xs` → 401 提示 Key 无效 → 无 CORS 服务器提示跨域/网络不通，失败后按钮不卡转圈；「拉取模型」401 与 404 路径不匹配提示（建议切换路径模式）且按钮复位；回退关闭时 401 只报错不调酒馆 LLM，开启回退后提示「已回退到酒馆当前 LLM」并成功；切回「酒馆当前 LLM」后测试翻译、AI 组词、提取、风格转换全部恢复调用 `generateQuietPrompt`（共 +4）且 mock 副 API 无请求；
  - **中文匹配对照栏**：文本/胶囊双模式显示、位于编辑区与统计栏之间、权重 `×1.2` / 禁用删除线 / 未收录原文 / LoRA 徽标与摘要计数；单击芯片切换启用/禁用并同步编辑区；折叠开关与持久化；亮色下各芯片文字对比度 ≥ 4.5；截图 `27-glossary-text-mode.png`、`28-glossary-dark.png`、`29-glossary-light.png`；
  - **角色预设**：第三主标签页与侧栏隐藏、空态、人衣分离校验拒绝服装词、新建/编辑/删除、性别与风格筛选、搜索、IndexedDB 持久化；
  - **服装衣柜**：新建 8 部位服装、部位筛选、单件追加/替换写入、跨部位混搭合成写入、另存为新套装（记录 `partIds`）、标签库服饰只读映射（搜索/加入穿搭槽/直接写入/替换写入，不写入 `outfits` 存储）；截图 `30-wardrobe-outfits-dark.png`；
  - **提取向导（世界书）**：自动加载绑定世界书、已启用条目预选与已禁用条目标记、高级提示词临时微调与重置、4 种风格提示词切换、拆散件默认关 / 排除超长字段默认开、预览生成、服装词拦截、预览微调后入库、`sourceType/sourceName/style` 与推荐服装关联、提示词包含选中条目正文；截图 `32-extract-dark.png`；
  - **提取向导（shujuku）**：`AutoCardUpdaterAPI.exportTableAsJson()` 来源提示、3 张表与 `2行·7列` 元信息、智能预选仅勾选人物表、展开人物行与已排除超长剧情列提示、多表同时展开、勾选行增减与页脚「将发送 N 条资料」、性别过滤跳过提示、Anima + 拆散件 + 排除长字段后预览 4 个角色与拆件数、取消勾选林夏、陆沉覆盖更新 / 顾采薇保留原外貌仅追加新套装、入库统计 Toast「新增 1 个角色、更新 2 个角色、新增 13 件服装」、提示词不含剧情长字段；
  - **shujuku 回退**：删除全局 API 后读取聊天记录 `TavernDB_ACU_*` 快照；导入 JSON 文件复用同一解析器，浏览/提取不写衣柜；
  - **角色详情**：推荐服装与来源徽章、仅写入外貌、角色 + 推荐装追加/替换、混搭多件写入、转换风格（服装词拦截 + MOSS 结果保存）、服装编辑与删除同步清理角色推荐关联；截图 `31-wardrobe-dark.png`；
  - **全量备份 + 亮色对比度**：备份含 3 个角色与全部服装、删除后恢复关系完整；亮色下角色卡片/徽章/筛选芯片/来源徽章/详情文字对比度 ≥ 4.5；提取向导亮色下表格名/配置标签/风格卡片/来源页签/行名对比度 ≥ 4.5；截图 `33-wardrobe-light.png`、`34-extract-light.png`；
  - 空库启动（无默认标签库/工作流/预设）、入口注入、弹窗打开；
  - 批量导入 `中文,english_tag`、分类管理、标签卡片 → 胶囊（禁用/权重/滚轮/拖拽/删除）、文本与胶囊双向同步；
  - 编辑区预设增删改查、翻译（酒馆 LLM 桩）、随机规则与随机 Tag；
  - **随机规则升级**：临时注入 NSFW 命名分类、名称含「总库」分类、3001 条超大分类（验证 >3000 自动屏蔽）后，断言对话框 4 个内置模板与快捷标签、替换/追加模式、NSFW 默认关、实时汇总 `预计每次抽取：9 个标签（已启用 7 个分类）`、已启用分类排在前面、超大/NSFW 分类数量为 0；开启 NSFW 后汇总 11 且 NSFW 分类获得 1~2 个；关闭恢复 9；「填入常用防雷词」追加并去重；修改后「保存修改」Toast 与持久化（`customized === true`）；「恢复智能默认」还原；390px 移动端单列回退；截图 `24-random-rules-dialog.png`；
  - **随机规则模板 CRUD + 模式 + 兜底**：另存为自定义模板、重命名、保存；新建空白模板汇总 0 后删除（内置模板删除按钮禁用）；切换为追加模式后工具条徽标显示「追加编辑区」，随机只追加不覆盖、不重复；切回替换模式后整区替换；规则全部清零后点随机自动触发「日常人像」兜底并 Toast 提示；
  - **提示词输入自动匹配**：英文前缀（`adorable`）双栏弹窗、`ArrowDown` + `Enter` 上屏并同步胶囊/Token/草稿；中文（`可爱`）命中释义并含 `adorable`/`可爱的` 与 `adorable_girl`/`可爱的女孩`、精选分类排在超大库前、鼠标点击上屏；空格/下划线互换；`Escape` 与右上角 `×` 关闭且不关闭工作台；IME `compositionstart` 期间不弹、`compositionend` 后弹出；关闭 `输入自动匹配` 开关后不弹、重新开启恢复；设置页固定正面框输入并上屏后值已持久化；暗色与亮色主题截图（`25-autocomplete-dark.png`、`26-autocomplete-light.png`）并断言弹窗亮度与活动行/英文/中文对比度 ≥ 4.5；
  - `/object_info` 连接刷新（Checkpoint/UNet 前缀、采样器、调度器、VAE、CLIP、LoRA）、死端口时的 CORS 指引提示；
  - **顶栏忙碌指示器**：空闲时指示器隐藏且图标无任何动画（不再常驻 `fa-spin`），执行真实异步任务期间才显示 `cps-busy-spin` 旋转与任务名，完成后恢复隐藏、动画停止且 busy 计数归零；
  - 模型/采样覆盖、尺寸预设、宽高互换、种子 `-1` 随机、CFG 小数、并发与超时输入；
  - 工作流导入、`简易修改`（扫描与自动绑定、缺 `%prompt%` 引导修复并保存）、SVG `可视化`（节点/连线、选中高亮、参数编辑写回 JSON）；
  - **可视化增强**：LoRA / Checkpoint / UNet 字段从 `/object_info` 缓存列表下拉选择并写回（写入值不含 `Checkpoint: ` / `UNet: ` 前缀）、rgthree Power Lora Loader 槽位开关与 LoRA 下拉、`CLIPTextEncode` 多行文本 `设为 %prompt%` → 画布徽标与顶部警告实时刷新 → `恢复原值` → 再设 `%prompt%` 并点击「应用修改」写回 JSON、数值字段占位符与恢复数字类型、无缓存时的轻量提示；
  - 固定提示词、触发器编辑（含非法正则拦截）、LoRA 堆叠（权重/触发词/去重）；
  - 一键生成：占位符替换与数值类型保持、LoRA 注入节点、触发器追加、WebSocket 进度、`/history` 轮询、`/view` 预览、历史 Blob 入库；
  - 最终提示词对话框、`发送到当前聊天`（`/api/images/upload` + `extra.media` 消息）、历史详情与复现参数、AI 组词只选库内标签；
  - 节点校验失败提示、并发队列排队、`中止生成`（清队列 + `/queue` + `/interrupt`，进度条与状态统一显示「已中止」）、WebSocket 失败自动降级轮询；
  - **亮色主题表单控件**：导入弹窗、简易修改对话框、可视化检查器里的 `select` / `textarea` / `input` 计算样式断言（背景亮度 > 0.55、文字对比度 ≥ 4.5、`color-scheme: light`，占位符对比度 ≥ 3、`option` 浅底深字），并覆盖可视化新增控件（资产输入框、快捷占位符按钮、资产标签、空缓存提示）；
  - **SQL / WeiLin JSON 导入**：粘贴 WeiLin 表结构 SQL（多行 `INSERT`、注释、重复行、中英文写反）与 `{name,tags}` 包装 JSON（嵌套分类），校验「新增 / 跳过重复 / 创建分类」统计、分类与子类归属、库内不出现中文英文标签；
  - **词库包**：27 条内置清单（2 本地 + 25 远程）、本地安装 WeiLin 通用词库（3926 行 → 3632 条新标签、跳过重复 293、创建分类 9、无效 1）、标签网格增量渲染（120 → 加载更多 → 240，`已显示 240 / 3653 个`）、重新安装确认与不重复计数、按 `packId` 卸载只删本包数据；GitHub API mock 刷新云端列表（本地同名优先合并、发现新分卷）、jsDelivr 安装 Danbooru 分卷（校验 CDN URL 与 `Danbooru` 分类归属）、自定义镜像成功与 HTTP 502 失败提示、GitHub Raw 404 时建议切换 jsDelivr、API 403 时回退内置清单；
  - **全量备份端到端**：导出（捕获 Blob，校验类型/设置/3653 标签/14 分类/预设/历史图片 Base64）→ 修改模型并清空历史 → 通过真实文件选择与确认框导入恢复（数据、模型、工作流绑定、历史图片 Blob 全部还原）；
  - 明暗主题、侧栏折叠、390px 移动端布局（头部无横向滚动，右侧 AI / 历史 / 主题 / 侧栏 / 关闭按钮均在视口内且 `elementFromPoint` 命中测试可点）、刷新后设置与 IndexedDB 持久化、`onDisable/onActivate/onClean` 生命周期。
- **仍然未验证（需真实环境验收）**：真实 SillyTavern 1.18.0 / 1.19.0 的 GitHub URL 安装、扩展启用/禁用/清理行为、**真实 SillyTavern 1.19.0 手机端（真实 `#sheld` / `#top-bar` / 侧边抽屉 / 第三方悬浮球层级、软键盘弹出时的 `100dvh` 与安全区表现）**、设置跨刷新持久化到 `settings.json`、真实 LLM 的 `generateQuietPrompt` 返回格式与提取 JSON 稳定性、真实第三方副 API 的模型列表形态 / 鉴权方式 / 限流超时 / 浏览器 CORS 行为、真实 `/api/images/upload` 与聊天媒体消息渲染/保存、真实 ComfyUI 的 WebSocket 时序与多任务并发、真实图片 `/view` 跨域读取、真实外网访问 GitHub API / raw.githubusercontent.com / jsDelivr 下载词库包、真实 SillyTavern 下 `packs/` 静态资源路径、真实 `AlbusKen/shujuku` 的 `AutoCardUpdaterAPI` / `TavernDB_ACU_*` 快照字段、真实世界书 `/api/worldinfo/get` 响应结构；第九次更新后另需真实验收：真实酒馆设置面板里嵌套折叠分区与亮/暗主题表现、真实工作流下纯服装预览图提示词与固定负面词、真实浏览器/移动端的 Canvas 缩略图编码质量与 3:4 画廊长列表滚动性能、真实 IndexedDB 配额下的缩略图降级、真实手机端快捷出图工作台与软键盘交互；第十一次更新后另需真实验收：真实 LLM 在 MOSS 提取规范下的 JSON 稳定性与服装字段纯净度（无人称/穿戴动词/画风背景词）、真实无负面词 MOSS 工作流对平铺包装提示词（`Commercial e-commerce flat-lay product photography of … centered top-down view`）的出图效果、真实旧衣柜数据（大写/句号/`She wears`）经 MOSS 拼接写入后的可读性。**mock ComfyUI、酒馆桩、mock 副 API 与 CDP 网络拦截不等于真实宿主验收。**

### 本地复跑联调（开发用）

```bash
# 在 D:\DSH-Workspace 下执行（需要本机 Chrome 或 Edge，Node 22+）
node .research/cps-browser-test.mjs          # 启动桩页面 + mock ComfyUI + mock 副 API + headless Chrome，跑全部步骤
node .research/cps-harness-server.mjs        # 仅启动服务，手动在浏览器打开 http://127.0.0.1:18080/cps-harness.html
```

联调脚本：`cps-harness.html`（最小酒馆 DOM + 上下文桩，含离线 Font Awesome 字形占位以便图标按钮在截图中可见）、`cps-mock-comfy.mjs`（REST + WebSocket mock）、`cps-harness-server.mjs`（静态服务 + `/api/images/upload` 桩 + `/__mock/weilin/*` 自定义镜像样例与 `/fail` 故障路径 + mock OpenAI 兼容端点 `/v1/models`、`/models`、`/v1/chat/completions`、`/chat/completions` 及控制路由 `/__harness/openai/config`、`/__harness/openai/log`、`/__harness/openai/reset` + 无 CORS 服务器 18189）、`cps-browser-test.mjs`（CDP 驱动，使用 `Fetch` 域拦截 `api.github.com` / `raw.githubusercontent.com` / `cdn.jsdelivr.net` 以离线模拟云端词库包）。关键截图：`06-visualizer.png`、`06d-visualizer-enhancements.png`、`06e-visualizer-applied.png`、`06f-visualizer-empty-caps.png`、`15-light-import-dialog.png`、`16-light-simple-map.png`、`17-light-visualizer.png`、`18-sql-import.png`、`19-packs-dialog.png`、`20-tags-incremental.png`、`21-packs-remote-list.png`、`22-packs-remote-installed.png`、`23-backup-restored.png`、`24-random-rules-dialog.png`、`25-autocomplete-dark.png`、`26-autocomplete-light.png`、`27-glossary-text-mode.png`、`28-glossary-dark.png`、`29-glossary-light.png`、`30-wardrobe-outfits-dark.png`、`31-wardrobe-dark.png`、`32-extract-dark.png`、`33-wardrobe-light.png`、`34-extract-light.png`、`35-ai-settings-dark.png`、`36-ai-settings-light.png`、`37-ai-route-badge-dark.png`、`38-ai-route-badge-light.png`、`39-mobile-occlusion-fixed.png`、`39b-mobile-dialog-fixed.png`、`40-api-profiles-light.png`、`41-model-combo-36-light.png`、`42-shujuku-tables-19-light.png`、`43-wardrobe-gallery-dark.png`、`44-wardrobe-gallery-light.png`、`45-wardrobe-gallery-mobile-390.png`、`46-outfit-mix-search-fixed.png`、`47-sidebar-preset-search-fixed.png`、`48-wardrobe-mix-preview-dark.png`、`49-wardrobe-mix-preview-light.png`、`50-outfit-pure-prompt-dialog.png`、`51-extract-prompt-entry-dark.png`、`52-extract-prompt-entry-light.png`、`53-compact-cards-dark.png`、`54-compact-cards-light.png`、`55-card-scope-unbound-dark.png`、`56-card-scope-all-dark.png`、`57-story-prompt-dark.png`、`58-story-prompt-light.png`、`13-mobile.png`。
