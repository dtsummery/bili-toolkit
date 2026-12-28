# B站小工具

模块化 B 站油猴工具箱（Tampermonkey / 篡改猴脚本），版本 `2.3.0`。由原「B站快捷键禁用」重做而来：完整保留原快捷键防误触功能并独立为一个模块，同时提供推广视频屏蔽模块（覆盖首页推荐流与视频详情页右侧）。

- 脚本名称：**B站小工具**
- 成品文件：`bili-toolkit.user.js`（单文件、零外部运行时依赖）
- 运行方式：`@grant none` 主环境运行、`@run-at document-start` 尽早注入、覆盖 `player.bilibili.com` 等 iframe，保证拦截稳定

## 功能模块

| 模块 ID | 名称 | 默认状态 | 作用范围 | 功能简介 |
|---|---|---|---|---|
| `shortcut-blocker` | 快捷键防误触 | 开启 | 所有 `*.bilibili.com` 页面及播放器 iframe | 完整保留原 v1.5.0 功能：拦截播放器除方向键与 Esc 外的快捷键，防误触点赞投币三连关注，输入框内照常打字 |
| `block-promoted` | 推广视频屏蔽 | 开启 | **B 站首页**（`/` 或 `/index.html`）+ **视频详情页右侧**（`/video/...`） | 屏蔽首页推荐流与详情页右侧的推广/广告视频、游戏推广卡、站外商业推广卡与运营推荐位（接口过滤 + 卡片隐藏自动补位） |
| `block-short-video` | 短视频屏蔽 | **关闭** | **B 站首页** + **视频详情页右侧** | 隐藏时长 ≤ N 分钟的视频（默认 3 分钟，面板可调 0.5–120 分钟），与推广模块独立互不干扰 |

各模块可在设置面板里**独立开关**、互不影响。

### 模块 1：快捷键防误触（原功能完整保留）

| 拦截类别 | 开关字段 | 覆盖的 B 站功能 |
|---|---|---|
| 字母 `letters` | 默认开 | Q 点赞 · W 投币 · E 收藏 · R 三连 · G 关注 · F 全屏 · M 静音 · D 弹幕 |
| 数字 `digits` | 默认开 | Shift+1 / Shift+2 / Shift+3… 倍速 |
| 符号 `symbols` | 默认开 | `[` 多P 上一个 · `]` 多P 下一个 |
| 空格 `space` | 默认开 | 播放 / 暂停 |
| 回车 `enter` | 默认开 | 发弹幕 |
| 媒体键 `media` | 默认开 | 键盘上的 play/pause 等 |

**放行规则（任一命中即不拦截）**：
- 方向键 `← ↑ → ↓`、`Esc`、`Tab`、`Home`/`End`/`PageUp`/`PageDown` 等导航键、`F1`–`F12`
- 带 `Ctrl` / `Alt` / `Meta` 的组合键（`Ctrl+C`、`Ctrl+W` 等照常）
- 输入法组合输入中（中文打字不打断）
- 焦点在输入框 / 弹幕框 / 搜索框 / `contenteditable` 可编辑区
- 模块被关闭或对应类别被取消勾选

**双层拦截（与原 v1.5.0 一致）**：
1. 捕获阶段截停：`window` / `document` 捕获阶段监听 `keydown`、`keyup`，命中后 `preventDefault` + `stopImmediatePropagation`；
2. 短路站方 handler：包装 `window` / `document` 的 `addEventListener`，站方注册 `keydown`/`keyup`/`keypress` 时套上前置判断，命中拦截规则就不执行站方 handler，不再依赖监听注册顺序。

旧版 `localStorage["qwerg-disabled-v3"]` 里保存的 6 类开关会自动迁移到新配置，老用户的自定义习惯不会丢。

### 模块 2：推广视频屏蔽（首页推荐流 + 视频详情页右侧）

双保险两层同时工作（均可独立微调）：

1. **接口层过滤（选项 `apiFilter`，默认开）**：
   - 包装 `window.fetch`，拦截首页推荐接口（兼容 `/x/web-interface/index/top/feed/rcmd` 与 `/x/web-interface/wbi/index/top/feed/rcmd`）和详情页相关推荐接口（`/x/web-interface/archive/related`，其 `data` 为数组格式，兼容解析）；
   - 精准剔除推广条目（`goto` 或 `ai_rcmd.goto` 为 `ad`/`cm` 等广告类型、`is_ad` 为真、`business_info` 非空含 `ad_desc` 等商业字段、非空 `ad_info`、外部非 B 站跳转地址、`创作推广` 标签数据）；
   - 只读取 `resp.clone()`，某批没有推广时**原样交还原 `Response` 实例**；有推广时剔除后重建 JSON，并剔除 `content-length` / `content-encoding` 头防止长度或解压错乱。
2. **页面 DOM 层兜底**：
   - 首屏 `document-start` 即注入原生 CSS 预隐藏规则，减少可见闪烁；`MutationObserver` + 定时巡检 + `popstate` 监听持续跟随 B 站 SPA 无刷新切页（从首页点进视频或切换视频都会自动切换作用域并还原上一页隐藏卡片）；
   - **首页推荐流**：隐藏外层 `.feed-card` 格子（网格自动补位不留空白），识别广告专属元素（`.bili-video-card__info--ad`、`.bili-video-card__info--creative-ad`、`.ad-feedback-entry`、`.ad-report`）、`cm.bilibili.com` / `gaoneng.bilibili.com` 商业跳转、外部推广链接、叶子节点精确「广告 / 推广 / 创作推广」文案；
   - **视频详情页右侧（只扫 `.right-container`）**：
     - 隐藏右侧顶部轮播广告（`#slide_ad` / `.slide-ad-exp`）、推荐列表底部横幅广告（`.right-bottom-banner` / `.ad-floor-exp`）；
     - 隐藏推荐列表里强插的游戏推广卡（`.video-page-game-card-small`）与站外商业推广卡（`.video-page-special-card-small` 指向站外链接时；若链接指向 B 站站内专题页则保留）；
     - 隐藏列表顶部强插的「运营推荐」视频卡（`.video-page-operator-card-small`，`spm_id_from=...playrecommendByOp`，独立子开关控制）；
     - 普通相关推荐小卡（`.video-page-card-small`）只在带有明确广告标识（广告标签、`ad-report`、`cm.bilibili.com` 或外部商业链接）时才隐藏；
   - **统一安全规则**：只用 `display: none !important` + 标记属性隐藏，**不使用 `remove()` 删除节点**，不破坏 Vue 渲染；停用模块、关闭子开关或切到非目标页面时，完整恢复原 inline `display` 并移除标记。

**防误伤与边界**：
- 不读取视频标题文本做匹配（标题里含「广告」「推广」字样的正常视频不会被误杀）；
- 「不感兴趣」反馈菜单内部文字不作为推广标签；
- 详情页显式排除 UP 主信息面板（`.up-panel-container`）、弹幕列表（`#danmukuBox` / `.danmaku-box`）和合集选集（`.video-pod`），普通算法推荐视频正常保留；
- 只在首页与视频详情页（`/video/...`）做页面卡片隐藏，搜索页、动态页、番剧播放页不生效；
- 首页顶部轮播大图、首页右下角浮动弹窗小广告不属于首页推荐流视频卡片，首页下默认不隐藏。

子选项：
- `接口过滤`（`apiFilter`）：默认开启；
- `创作推广`（`includeCreative`）：默认开启，同时屏蔽带「推广 / 创作推广」标签的 UP 主推广视频；关闭后只拦截明确标「广告」及商业链接的推广，已隐藏的创作推广卡会立即恢复；
- `详情页右侧推广`（`detailPage`）：默认开启，控制详情页右侧的游戏推广卡、站外商业推广卡、带广告标小卡、顶部轮播与底部横幅；
- `运营推荐视频位`（`includeOperator`）：默认开启，独立控制详情页右侧强插的运营推荐视频卡（想保留官方运营推荐视频只需关这一项）。

### 模块 3：短视频屏蔽（按时长过滤短视频）

- **开关**：模块最上方的「短视频屏蔽」复选框即总开关，**默认关闭**（避免一升级就把你想看的短视频突然隐藏），需要时手动勾选开启；
- **阈值**：面板里的 `屏蔽多少分钟以内` 数字框，默认 **3 分钟**（即可调范围 `0.5`–`120` 分钟，支持小数如 `1.5`），判定规则为**时长 ≤ 设定分钟数**的视频隐藏；改完数字点别处失焦（或按回车）立即生效，已隐藏但不再符合条件的卡片会立即恢复；
- **作用范围与防误伤**：首页推荐流与视频详情页右侧推荐列表；读取卡片专用时长元素（首页 `.bili-video-card__stats__duration`、详情页 `.duration`），不读标题（标题含 `03:25` 之类文字不会误判）、不隐藏无时长/直播中/`00:00` 占位的卡片、不动合集选集（`.video-pod`）与 UP 主面板；
- **独立隔离实现**：只给命中的外层卡片打 `data-bili-tool-short="1"` 属性并用独立样式表 `display: none !important` 隐藏（不 remove 节点、不改内联 `style.display`、不包装 `fetch`），因此和「推广视频屏蔽」同时开、单独关其中一个时完全互不干扰；停用模块或切到非目标页面立即还原。

## 安装方法

> **重要：先关掉旧脚本！**
> 旧版脚本「B站快捷键禁用」（`bilibili-qwerg-blocker.user.js`）如果还在篡改猴里启用，会和本工具箱的快捷键模块同时拦截按键，导致你在新面板里关掉快捷键模块也仍然被旧脚本拦截。请到篡改猴管理面板把旧脚本**停用或删除**后再启用本脚本。

### 方式一：在线一键安装（推荐）

确保浏览器已装篡改猴（Tampermonkey），点击下面任一链接即可进入油猴安装页：

```text
https://cdn.jsdelivr.net/gh/dtsummery/bili-toolkit@main/bili-toolkit.user.js
```

国内镜像备用（jsDelivr 主站打不开时依次尝试）：

```text
https://gcore.jsdelivr.net/gh/dtsummery/bili-toolkit@main/bili-toolkit.user.js
https://testingcf.jsdelivr.net/gh/dtsummery/bili-toolkit@main/bili-toolkit.user.js
https://gh-proxy.com/https://raw.githubusercontent.com/dtsummery/bili-toolkit/main/bili-toolkit.user.js
```

> jsDelivr 对分支有缓存，刚推送后可能要等几分钟才同步最新代码；想立即装最新版可用下方的 raw 链接。

> **关于「检查更新」**：脚本已内置 `@updateURL` / `@downloadURL`（指向 GitHub raw 源站，推送后立即可查新，不走 jsDelivr 最长 12 小时的分支缓存）。建议从下方 GitHub Raw 链接安装一次以绑定更新地址；之后直接在篡改猴点「检查更新」即可升级（手动复制粘贴代码安装的脚本没有更新地址，不支持一键检查更新）。

GitHub Raw 直连（更新最快，需能访问 GitHub）：

```text
https://raw.githubusercontent.com/dtsummery/bili-toolkit/main/bili-toolkit.user.js
```

### 方式二：本地手动安装

1. 打开篡改猴（Tampermonkey）→ **管理面板** → **添加新脚本**；
2. 删除默认模板，把 `bili-toolkit.user.js` 全文复制粘贴进去，`Ctrl + S` 保存。

### 安装后

回到 B 站页面按 **`Ctrl + Shift + R` 强制刷新**（脚本在 `document-start` 注入，已打开的页面需强刷才会运行）。

## 使用设置面板

页面右上角附近会显示一枚淡蓝色半透明小胶囊 **「B站小工具 1/3」**（数字表示当前已开启模块数 / 模块总数）（鼠标移上去变实，平时不挡视线），点击即可展开设置面板：

- **自由拖动位置**：按住右侧悬浮小胶囊拖动即可把它放到任意位置；展开面板后按住标题栏（「B站小工具」那一行）拖动也能移动整个面板。位置按**距屏幕右上角（右边缘、上边缘）的像素偏移**自动保存，刷新页面或打开其它 B 站页面都会回到你放好的位置（窗口缩放导致超出屏幕时只做视觉收窄，不会覆盖你保存的位置）；
- **点击与拖拽互不干扰**：移动不到 4px 视为点击（小胶囊正常打开面板、标题栏正常折叠），拖动超过 4px 松手后不会误触弹窗、误折叠或误关面板；`✕` 关闭按钮不参与拖拽；
- 勾选/取消模块最上方的复选框：一键启用或停用整个模块；
- 展开模块内部小开关：细调 6 类按键、`接口过滤`、`创作推广`、`详情页右侧推广`、`运营推荐视频位`；
- `全部拦截` / `全部放行`：一键调整快捷键模块所有类别；
- `恢复默认配置`：三个模块都恢复默认开关状态与默认选项；
- `隐藏悬浮入口`：收起小胶囊（隐藏后可在控制台输入 `__biliTools.panel()` 重新唤出面板并恢复入口）；
- 面板右上角 `✕`：只收起面板，小胶囊保留。

面板使用 Shadow DOM 隔离样式，自动跟随系统深色/浅色模式，不会被 B 站页面样式污染。

## 控制台 API

控制台可直接使用 `__biliTools` 或 `B站小工具`（两者是同一个对象）：

```js
__biliTools.modules()                                  // 查看全部模块状态与统计
__biliTools.panel()                                    // 打开设置面板
__biliTools.disable('shortcut-blocker')                // 关闭快捷键防误触模块
__biliTools.enable('shortcut-blocker')                 // 开启快捷键防误触模块
__biliTools.disable('block-promoted')                  // 关闭推广视频屏蔽（立即恢复被隐藏的卡片）
__biliTools.setOption('shortcut-blocker', 'letters', false) // 只放行字母键
__biliTools.setOption('block-promoted', 'includeCreative', false) // 不屏蔽创作推广
__biliTools.setOption('block-promoted', 'includeOperator', false) // 保留详情页右侧运营推荐视频卡
__biliTools.enable('block-short-video')                         // 开启短视频屏蔽
__biliTools.setOption('block-short-video', 'minutes', 5)        // 屏蔽 ≤5 分钟的视频
__biliTools.shortVideo.stats()                                  // 查看短视频屏蔽统计
__biliTools.promoted.stats()                           // 查看推广屏蔽统计（隐藏数/接口剔除数）
__biliTools.promoted.scan()                            // 立即手动扫描一次推广卡片
__biliTools.keys.probe('q')                            // 查 q 键当前会不会被拦截
__biliTools.keys.diag()                                // 打印快捷键模块诊断表
__biliTools.keys.reset()                               // 快捷键模块恢复全部拦截并清旧配置
```

兼容旧控制台习惯：当页面没有检测到旧版脚本运行时，会自动提供 `__qwerg` 别名（支持 `__qwerg.panel()`、`diag()`、`probe()`、`set()`、`reset()` 等）。

配置保存在 `localStorage["bili-toolkit:config:v1"]`，刷新页面后保留（悬浮入口位置也保存在这里的 `ui.position` 中）。

## 目录结构与二次开发

```text
bili-toolkit/
├── bili-toolkit.user.js        # 构建产物：单文件油猴脚本（安装/分发用它）
├── package.json                # 零运行时/零开发依赖，scripts: build / test
├── README.md
├── scripts/
│   └── build.mjs               # 零依赖打包器：把 src/ 下的 ES 模块打包成单文件 IIFE
├── src/
│   ├── metadata.txt            # 油猴 ==UserScript== 元信息头
│   ├── core/
│   │   ├── store.js            # localStorage 统一存储与旧键迁移读取
│   │   └── registry.js         # 模块注册表、生命周期、选项持久化、开关调度
│   ├── modules/
│   │   ├── shortcut-blocker.js # 模块 1：快捷键防误触
│   │   ├── block-promoted.js   # 模块 2：推广视频屏蔽（首页 + 视频详情页右侧）
│   │   └── block-short-video.js # 模块 3：短视频屏蔽（按分钟数阈值过滤时长）
│   ├── ui/
│   │   └── panel.js            # 「B站小工具」Shadow DOM 设置面板
│   └── main.js                 # 入口装配与 window 控制台 API
└── test/
    ├── helpers.mjs             # 轻量 DOM / 事件 / localStorage mock
    ├── shortcut-blocker.test.mjs
    ├── block-promoted.test.mjs
    ├── short-video.test.mjs
    └── bundle.test.mjs         # 打包产物在 VM 模拟浏览器中的端到端测试
```

修改 `src/` 下的源码后重新生成单文件（**不要直接手改 `bili-toolkit.user.js`**，下次构建会覆盖）：

```bash
node scripts/build.mjs
```

运行测试（Node 18+，使用 Node 内置测试运行器，无需 `npm install`）：

```bash
node --test test/*.test.mjs
# 或
npm test
```

## 来源与许可

- 快捷键防误触模块功能源自上游开源项目 **[cgy141514/bilibili-qwerg-blocker](https://github.com/cgy141514/bilibili-qwerg-blocker)**（v1.5.0 改进版），原作者：cgy141514；
- 本次重做为模块化「B站小工具」并新增推广视频屏蔽模块（首页推荐流 + 视频详情页右侧）；
- 许可：MIT。
