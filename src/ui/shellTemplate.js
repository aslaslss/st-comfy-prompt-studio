/**
 * Main workbench overlay shell HTML template for Comfy Prompt Studio.
 */
export function buildShellTemplate() {
    return `
<div class="cps-scrim" data-action="close-main" aria-hidden="true"></div>
<div class="cps-shell" id="cps-shell" role="dialog" aria-modal="true" aria-labelledby="cps-brand-title">
    <header class="cps-header">
        <div class="cps-brand">
            <span class="cps-brand-mark" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                    <rect x="3.25" y="3.25" width="17.5" height="17.5" rx="5.25" stroke="currentColor" stroke-width="1.65" opacity="0.32"/>
                    <path d="M12 5.4C12.75 9.15 14.85 11.25 18.6 12C14.85 12.75 12.75 14.85 12 18.6C11.25 14.85 9.15 12.75 5.4 12C9.15 11.25 11.25 9.15 12 5.4Z" fill="currentColor"/>
                    <circle cx="17.8" cy="6.2" r="1.35" fill="currentColor" opacity="0.88"/>
                </svg>
            </span>
            <div class="cps-brand-copy">
                <b id="cps-brand-title">ComfyUI 全能提示词工作台</b>
                <span class="cps-meta" id="cps-host-badge">正在读取配置…</span>
            </div>
        </div>
        <nav class="cps-tabs" aria-label="主要视图">
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="workbench"><span class="cps-tab-full">标签工作台</span><span class="cps-tab-short">工作台</span></button>
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="comic"><span class="cps-tab-full">漫画工坊</span><span class="cps-tab-short">漫画</span></button>
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="wardrobe"><span class="cps-tab-full">角色与衣柜</span><span class="cps-tab-short">角色衣柜</span></button>
            <button type="button" class="cps-tab" data-action="switch-tab" data-tab="settings"><span class="cps-tab-full">出图设置</span><span class="cps-tab-short">设置</span></button>
        </nav>
        <div class="cps-header-actions">
            <span class="cps-queue-chip" id="cps-queue-badge"><i class="fa-solid fa-circle"></i><span>空闲</span></span>
            <span class="cps-busy-chip" id="cps-busy-chip" hidden role="status" aria-live="polite" aria-busy="false" title="当前没有正在执行的异步任务"><i class="fa-solid fa-circle-notch" aria-hidden="true"></i><span></span></span>
            <button type="button" class="cps-header-btn cps-ci-light-btn" id="cps-chat-illust-toggle" data-action="ci-toggle-master" aria-pressed="false" title="聊天自然插图：已关闭（点击快速开启）">
                <i class="fa-solid fa-paintbrush cps-ci-icon" aria-hidden="true"></i><span class="cps-ci-dot" aria-hidden="true"></span><span class="cps-ci-label">自然插图</span>
            </button>
            <button type="button" class="cps-header-btn cps-aa-trigger-btn" data-action="open-ai-assistant" title="打开插件 AI 助手（全能管家）">
                <i class="fa-solid fa-robot" aria-hidden="true"></i><span>AI 助手</span>
            </button>
            <button type="button" class="cps-header-btn" data-action="open-ai" title="用当前酒馆 LLM 从标签库选词">
                <i class="fa-solid fa-wand-magic-sparkles"></i><span>AI 组词</span>
            </button>
            <button type="button" class="cps-header-btn" data-action="open-history" title="查看生图历史">
                <i class="fa-solid fa-clock-rotate-left"></i><span>历史</span>
            </button>
            <button type="button" class="cps-icon-btn" data-action="toggle-theme" title="切换明暗主题">
                <i class="fa-solid fa-sun" id="cps-theme-icon"></i>
            </button>
            <button type="button" class="cps-icon-btn" data-action="toggle-sidebar" title="收起/展开预设栏" id="cps-sidebar-toggle">
                <i class="fa-solid fa-angles-left"></i>
            </button>
            <button type="button" class="cps-icon-btn" data-action="close-main" title="关闭工作台" aria-label="关闭工作台">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
    </header>
    <div class="cps-body">
        <div class="cps-sidebar-scrim" data-action="close-sidebar-drawer" aria-hidden="true"></div>
        <aside class="cps-sidebar" id="cps-sidebar" aria-label="提示词预设栏">
            <div class="cps-side-head">
                <div class="cps-side-heading"><b>提示词预设</b><span class="cps-meta" id="cps-preset-count"></span></div>
                <div class="cps-side-head-actions">
                    <button type="button" class="cps-icon-btn" data-action="preset-new" title="把当前编辑区保存为新预设">
                        <i class="fa-solid fa-plus"></i>
                    </button>
                    <button type="button" class="cps-icon-btn cps-sidebar-close" data-action="close-sidebar-drawer" title="收起预设栏" aria-label="收起预设栏">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>
            <div class="cps-side-tabs" role="tablist" aria-label="预设类型">
                <button type="button" class="cps-side-tab is-active" data-action="sidebar-preset-tab" data-tab="text">文本预设</button>
                <button type="button" class="cps-side-tab" data-action="sidebar-preset-tab" data-tab="full">完整搭配</button>
            </div>
            <div class="cps-side-tools">
                <div class="cps-searchbox">
                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                    <input id="cps-preset-search" class="cps-input" type="search" placeholder="搜索预设名称或内容" autocomplete="off">
                </div>
                <select id="cps-preset-sort" class="cps-input cps-select" aria-label="预设排序">
                    <option value="updated">时间 后→先</option>
                    <option value="name">名称 A→Z</option>
                </select>
            </div>
            <div class="cps-preset-list" id="cps-preset-list"></div>
            <div class="cps-side-foot">
                <button type="button" class="cps-side-foot-btn" data-action="export-all"><i class="fa-solid fa-file-export"></i>导出数据</button>
                <button type="button" class="cps-side-foot-btn" data-action="import-all"><i class="fa-solid fa-file-import"></i>导入数据</button>
            </div>
        </aside>
        <main class="cps-content">
            <section class="cps-pane cps-pane-workbench" id="cps-pane-workbench">
                <div class="cps-workbench-scroll">
                    <section class="cps-card cps-editor-card">
                        <div class="cps-card-head cps-director-head">
                            <div class="cps-card-heading cps-director-heading">
                                <b>提示词编辑</b>
                                <div class="cps-dir-style-pills" role="group" aria-label="目标提示词风格">
                                    <button type="button" class="cps-dir-style-pill" data-action="director-style" data-style="moss">MOSS</button>
                                    <button type="button" class="cps-dir-style-pill" data-action="director-style" data-style="tag">Tag</button>
                                    <button type="button" class="cps-dir-style-pill" data-action="director-style" data-style="anima">Anima</button>
                                    <button type="button" class="cps-dir-style-pill" data-action="director-style" data-style="nai">NAI</button>
                                </div>
                                <div class="cps-dir-classify" id="cps-director-classify" aria-label="本次出图归类角色"></div>
                                <span class="cps-meta cps-director-meta" id="cps-editor-meta"></span>
                            </div>
                            <div class="cps-segmented" role="group" aria-label="编辑视图">
                                <button type="button" data-action="editor-mode" data-mode="blocks"><i class="fa-solid fa-cubes"></i>积木</button>
                                <button type="button" data-action="editor-mode" data-mode="text"><i class="fa-solid fa-align-left"></i>文本</button>
                                <button type="button" data-action="editor-mode" data-mode="capsule"><i class="fa-solid fa-capsules"></i>胶囊</button>
                            </div>
                        </div>
                        <div class="cps-editor-toolbar cps-director-toolbar">
                            <div class="cps-tool-group cps-tool-group-main">
                                <div class="cps-split-btn">
                                    <button type="button" class="cps-tool cps-tool-story" data-action="story-prompt-open" title="读取最近酒馆剧情，联动角色库生成提示词"><i class="fa-solid fa-book-open"></i>剧情生词<i class="fa-solid fa-caret-down cps-caret-inline cps-m-inline-caret" aria-hidden="true"></i></button>
                                    <button type="button" class="cps-tool cps-tool-story cps-split-caret" data-action="director-menu-story" aria-label="更多剧情生词选项" title="全剧情生成 / 只补动作与场景"><i class="fa-solid fa-caret-down"></i></button>
                                </div>
                                <button type="button" class="cps-tool" data-action="director-pick-character" title="从角色库快速选择出场角色并自动归类"><i class="fa-solid fa-user"></i>选角色</button>
                                <button type="button" class="cps-tool" data-action="director-pick-outfit" title="从衣柜 / 服装搭配预设快速选择套装或多件混搭"><i class="fa-solid fa-shirt"></i>换装/搭配</button>
                                <button type="button" class="cps-tool" data-action="director-menu-random" title="随机换穿搭、随机动作场景、传统随机 Tag 与规则"><i class="fa-solid fa-dice"></i>随机灵感 <i class="fa-solid fa-caret-down cps-caret-inline"></i></button>
                            </div>
                            <span class="cps-tool-divider" aria-hidden="true"></span>
                            <div class="cps-tool-group cps-tool-group-clean cps-director-right-tools">
                                <button type="button" class="cps-tool" data-action="director-menu-style-ai" title="在 MOSS / Tag / Anima / NAI 间互转或一键润色"><i class="fa-solid fa-wand-magic-sparkles"></i><span class="cps-tool-label-full">风格转换 / 润色</span><span class="cps-tool-label-short">风格/润色</span> <i class="fa-solid fa-caret-down cps-caret-inline"></i></button>
                                <div class="cps-split-btn cps-at-split">
                                    <button type="button" class="cps-tool cps-tool-at-toggle is-active" id="cps-at-replace-toggle" data-action="toggle-at-replace" aria-pressed="true" title="出图/预览时静默展开 @名字 与 @快捷词（点击开关）"><i class="fa-solid fa-at"></i>替换<span class="cps-at-dot" aria-hidden="true"></span><i class="fa-solid fa-caret-down cps-caret-inline cps-m-inline-caret" aria-hidden="true"></i></button>
                                    <button type="button" class="cps-tool cps-tool-at-toggle cps-split-caret" data-action="director-menu-at" aria-label="更多 @ 选项" title="@ 替换开关 / @ 快捷词管理"><i class="fa-solid fa-caret-down"></i></button>
                                </div>
                                <button type="button" class="cps-tool cps-tool-combos" data-action="open-full-combos" title="打开完整搭配预设（文本预设 / 完整搭配）"><i class="fa-solid fa-layer-group"></i>搭配预设</button>
                                <button type="button" class="cps-tool cps-tool-icon-only" data-action="open-at-keywords" title="管理自定义 @快捷词与角色/服装别名" aria-label="@ 词库"><i class="fa-solid fa-tags"></i></button>
                                <button type="button" class="cps-tool cps-tool-icon-only" data-action="director-undo" title="撤销 (Ctrl+Z)" aria-label="撤销" disabled><i class="fa-solid fa-rotate-left"></i></button>
                                <button type="button" class="cps-tool cps-tool-icon-only" data-action="director-redo" title="重做 (Ctrl+Shift+Z)" aria-label="重做" disabled><i class="fa-solid fa-rotate-right"></i></button>
                                <button type="button" class="cps-tool cps-tool-icon-only" data-action="clear-all" title="清空编辑区（可撤销）" aria-label="清空"><i class="fa-solid fa-trash-can"></i></button>
                                <button type="button" class="cps-tool cps-tool-icon-only" data-action="director-menu-more" title="更多（清空编辑区、清空禁用、删除按钮、自动匹配）" aria-label="更多"><i class="fa-solid fa-ellipsis"></i></button>
                            </div>
                        </div>
                        <div class="cps-capsule-aux-bar" id="cps-capsule-aux-bar" hidden>
                            <button type="button" class="cps-tool" data-action="random-tag"><i class="fa-solid fa-shuffle"></i>随机 Tag</button>
                            <button type="button" class="cps-mode-pill" data-action="random-mode-toggle" id="cps-random-mode-badge" title="随机写入模式：点击切换 替换编辑区 / 追加到编辑区">替换编辑区</button>
                            <button type="button" class="cps-tool" data-action="clear-disabled"><i class="fa-solid fa-eraser"></i>清空禁用</button>
                            <button type="button" class="cps-tool" data-action="toggle-cap-delete" id="cps-cap-delete-btn"><i class="fa-solid fa-eye-slash"></i><span id="cps-cap-delete-label">隐藏删除</span></button>
                            <label class="cps-check cps-check-compact cps-ac-toggle" title="输入提示词时实时联想标签库（可随时关闭）">
                                <input type="checkbox" data-bind="ui.autoMatch" data-bind-type="boolean" checked>
                                <span>输入自动匹配</span>
                            </label>
                        </div>
                        <div class="cps-quick-translate cps-director-cmdbar">
                            <div class="cps-dir-cmd-toggle cps-d-only" role="group" aria-label="指令栏模式">
                                <button type="button" class="is-active" data-action="director-input-mode" data-mode="translate">译入/追加</button>
                                <button type="button" data-action="director-input-mode" data-mode="rewrite">AI 局部改写</button>
                            </div>
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-dir-cmd-mobile-toggle cps-m-only" data-action="director-input-mode-cycle" aria-label="切换译入或改写模式" title="点击切换：译入 / 改写">译入 ⇄</button>
                            <input id="cps-quick-zh" class="cps-input" type="text" placeholder="输入中文词或画面句，回车本地直查词库或译入剧情槽" autocomplete="off">
                            <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="translate-quick">译入</button>
                        </div>
                        <div class="cps-editor-surface">
                            <div class="cps-director-blocks" id="cps-director-blocks" aria-label="导演积木三槽编辑区"></div>
                            <div class="cps-capsules" id="cps-editor-capsules" aria-label="标签胶囊" hidden></div>
                            <textarea class="cps-editor-text" id="cps-editor-text" spellcheck="false" placeholder="输入英文提示词或 @角色名（MOSS 自然语言或 Danbooru 标签）。也可以切到积木或胶囊视图。" hidden></textarea>
                            <div class="cps-slot-resize-handle cps-text-resize-handle" id="cps-editor-text-resize" data-slot-resize="text" role="separator" aria-orientation="horizontal" aria-label="拖动调整文本编辑区高度" title="拖动调整高度（双击恢复默认）"><span class="cps-resize-grip" aria-hidden="true"></span></div>
                        </div>
                        <div class="cps-at-hit-bar" id="cps-at-hit-bar" aria-label="命中的 @关键词" hidden></div>
                        <div class="cps-scratch-zone" id="cps-scratch-zone" aria-label="暂存 Tag 池与积木联动" hidden></div>
                        <div class="cps-glossary" id="cps-editor-glossary" aria-label="中英对照栏">
                            <div class="cps-glossary-head">
                                <span class="cps-glossary-title"><i class="fa-solid fa-language" aria-hidden="true"></i><span id="cps-glossary-title-text">中文匹配对照</span></span>
                                <span class="cps-meta" id="cps-glossary-summary"></span>
                                <div class="cps-glossary-actions">
                                    <button type="button" class="cps-glossary-toggle" id="cps-glossary-bilingual-btn" data-action="director-bilingual-toggle" title="调用 AI 生成三槽逐句中英对照卡片" aria-expanded="false">
                                        <i class="fa-solid fa-globe" aria-hidden="true"></i><span class="cps-tool-label-full">逐句中英对照</span><span class="cps-tool-label-short">逐句速览</span>
                                    </button>
                                    <span class="cps-glossary-mobile-tools" id="cps-glossary-mobile-tools"></span>
                                    <button type="button" class="cps-glossary-toggle" id="cps-glossary-toggle" data-action="glossary-toggle" aria-expanded="true" title="收起/展开中文对照栏">
                                        <i class="fa-solid fa-chevron-up" aria-hidden="true"></i><span id="cps-glossary-toggle-label">收起</span>
                                    </button>
                                </div>
                            </div>
                            <div class="cps-glossary-list" id="cps-glossary-list" aria-live="polite"></div>
                            <div class="cps-glossary-bilingual" id="cps-glossary-bilingual" hidden></div>
                        </div>
                        <div class="cps-director-nl-bar" id="cps-director-nl-bar" aria-label="MOSS 自然语言助手条" hidden></div>
                        <div class="cps-editor-foot">
                            <div class="cps-editor-foot-stats">
                                <span class="cps-meta" id="cps-editor-count"></span>
                                <span class="cps-token-count" id="cps-token-count">≈ 0 tokens</span>
                            </div>
                            <div class="cps-editor-foot-actions">
                                <button type="button" class="cps-slot-btn" data-action="director-preview-final" title="查看最终组装的完整正负面提示词"><i class="fa-solid fa-eye" aria-hidden="true"></i>最终组装词</button>
                                <button type="button" class="cps-slot-btn" data-action="director-save-full-combo" title="把当前三槽、连接词与归类角色打包为完整搭配预设"><i class="fa-solid fa-layer-group" aria-hidden="true"></i>存为完整搭配</button>
                                <button type="button" class="cps-slot-btn" data-action="preset-new" title="将当前编辑区保存为新预设"><i class="fa-solid fa-bookmark" aria-hidden="true"></i>存为预设</button>
                            </div>
                        </div>
                    </section>

                    <section class="cps-card cps-library-card" id="cps-library-card">
                        <div class="cps-card-head">
                            <div class="cps-card-heading">
                                <b>分类标签库</b>
                                <span class="cps-meta" id="cps-library-total"></span>
                            </div>
                            <div class="cps-card-head-actions">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-lib-mobile-only" data-action="open-packs" title="词库包 / 可选下载"><i class="fa-solid fa-box-open" aria-hidden="true"></i>词库包</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-xs cps-lib-mobile-only" data-action="library-mobile-menu" title="标签库管理：添加 / 导入 / 分享 / 批量删除 / 编辑模式 / 分类 / 显示示意图 / 标签尺寸"><i class="fa-solid fa-sliders" aria-hidden="true"></i>管理 ▾</button>
                                <button type="button" class="cps-icon-btn" data-action="library-refresh" title="从 IndexedDB 重新读取"><i class="fa-solid fa-rotate"></i></button>
                                <button type="button" class="cps-icon-btn" data-action="toggle-library" title="折叠标签库"><i class="fa-solid fa-chevron-up"></i></button>
                            </div>
                        </div>
                        <div id="cps-library-body">
                            <div class="cps-library-tools">
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="open-add-tag"><i class="fa-solid fa-plus"></i>添加Tag</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="share-tags" title="批量分享选中的 Tag"><i class="fa-solid fa-share-nodes"></i>分享Tag</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="batch-delete"><i class="fa-solid fa-trash-can"></i>批量删除</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="batch-import" title="批量导入 Tag"><i class="fa-solid fa-file-arrow-up"></i>导入Tag</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="open-packs" title="词库包 / 可选下载"><i class="fa-solid fa-box-open"></i>词库包</button>
                                <label class="cps-check cps-check-compact">
                                    <input type="checkbox" data-bind="ui.showTagImages" data-bind-type="boolean">
                                    <span>显示示意图</span>
                                </label>
                                <div class="cps-inline-field cps-tag-size-field">
                                    <span>尺寸</span>
                                    <select class="cps-input cps-select cps-select-sm" data-select-action="tag-size-set" aria-label="标签尺寸">
                                        <option value="sm">小</option>
                                        <option value="md">中</option>
                                        <option value="lg">大</option>
                                    </select>
                                </div>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="toggle-edit-mode" id="cps-edit-mode-btn">编辑模式</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="category-add"><i class="fa-solid fa-plus"></i>添加分类</button>
                                <button type="button" class="cps-btn cps-btn-ghost cps-btn-sm" data-action="category-manage">管理分类</button>
                            </div>
                            <div class="cps-library-searchbar">
                                <div class="cps-searchbox">
                                    <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                                    <input id="cps-library-search" class="cps-input" type="search" placeholder="搜索中文或英文 Tag（回车可按设置快速加入）" autocomplete="off">
                                </div>
                                <label class="cps-check cps-check-compact cps-search-auto-toggle" title="搜索时按回车，自动把命中的 Tag 加到提示词/积木暂存区">
                                    <input type="checkbox" data-bind="ui.autoAddSearch" data-bind-type="boolean">
                                    <span>搜索自动加入</span>
                                </label>
                                <label class="cps-check cps-check-compact cps-smart-slot-toggle" title="积木模式下点击标签时，按分类自动写入对应槽位（服饰→服装槽、场景/动作→剧情槽）">
                                    <input type="checkbox" data-bind="ui.smartSlotByCategory" data-bind-type="boolean" checked>
                                    <span>按分类智能进槽</span>
                                </label>
                                <span class="cps-meta" id="cps-library-count"></span>
                            </div>
                            <div class="cps-edit-bar" id="cps-edit-bar" hidden></div>
                            <div class="cps-category-nav" id="cps-category-nav" role="tablist" aria-label="标签分类"></div>
                            <div class="cps-tag-grid cps-tags-md" id="cps-tag-grid"></div>
                            <div class="cps-library-foot">
                                <span class="cps-meta" id="cps-library-footnote"></span>
                                <span class="cps-meta" id="cps-library-selection"></span>
                            </div>
                        </div>
                    </section>

                    <section class="cps-card cps-preview-card" id="cps-preview-card">
                        <div class="cps-card-head">
                            <div class="cps-card-heading">
                                <b>最近出图</b>
                                <span class="cps-status" id="cps-generation-status">空闲</span>
                            </div>
                            <div class="cps-card-head-actions">
                                <button type="button" class="cps-icon-btn" data-action="toggle-preview" title="折叠出图预览"><i class="fa-solid fa-chevron-up"></i></button>
                            </div>
                        </div>
                        <div class="cps-live-progress" id="cps-live-progress"></div>
                        <div class="cps-preview-body" id="cps-preview-body"></div>
                    </section>
                </div>
                <footer class="cps-actionbar">
                    <div class="cps-actionbar-group cps-actionbar-mid" id="cps-queue-detail"></div>
                    <div class="cps-actionbar-group cps-actionbar-right">
                        <div class="cps-quick-params-bar" id="cps-quick-params-bar" aria-label="快捷出图参数"></div>
                        <button type="button" class="cps-btn cps-btn-danger-outline cps-abort-btn" data-action="abort"><i class="fa-solid fa-stop"></i>中止生成</button>
                        <button type="button" class="cps-btn cps-btn-primary cps-generate-btn" data-action="generate" title="一键生成（Ctrl+Enter）"><i class="fa-solid fa-bolt"></i>一键生成</button>
                    </div>
                </footer>
            </section>
            <section class="cps-pane cps-pane-comic" id="cps-pane-comic" hidden>
                <div class="cps-comic-scroll" id="cps-comic-root"></div>
            </section>
            <section class="cps-pane cps-pane-wardrobe" id="cps-pane-wardrobe" hidden>
                <div class="cps-wardrobe-scroll" id="cps-wardrobe-root"></div>
                <div class="cps-wardrobe-quick-dock" id="cps-wardrobe-quick-dock"></div>
            </section>
            <section class="cps-pane cps-pane-settings" id="cps-pane-settings" hidden>
                <div class="cps-settings-scroll" id="cps-settings-root"></div>
            </section>
        </main>
    </div>
</div>`;
}
