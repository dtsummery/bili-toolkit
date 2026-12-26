# B站小工具

模块化 B 站油猴工具箱（Tampermonkey / 篡改猴脚本），版本 `2.1.0`。由原「B站快捷键禁用」重做而来：完整保留原快捷键防误触功能并独立为一个模块，同时新增「首页推广视频屏蔽」模块。

- 脚本名称：**B站小工具**
- 成品文件：`bili-toolkit.user.js`（单文件、零外部运行时依赖）
- 运行方式：`@grant none` 主环境运行、`@run-at document-start` 尽早注入、覆盖 `player.bilibili.com` 等 iframe，保证拦截稳定

## 功能模块

| 模块 ID | 名称 | 默认状态 | 作用范围 | 功能简介 |
|---|---|---|---|---|
| `shortcut-blocker` | 快捷键防误触 | 开启 | 所有 `*.bilibili.com` 页面及播放器 iframe | 完整保留原 v1.5.0 功能：拦截播放器除方向键与 Esc 外的快捷键，防误触点赞投币三连关注，输入框内照常打字 |
| `block-promoted` | 首页推广屏蔽 | 开启 | **仅 B 站首页**（`www.bilibili.com/` 或 `/index.html`） | 屏蔽首页推荐流里的推广/广告视频（接口过滤 + 卡片隐藏自动补位） |

两个模块可在设置面板里**独立开关**、互不影响。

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

### 模块 2：首页推广屏蔽

双保险两层同时工作（均可独立微调）：

1. **接口层过滤（选项 `apiFilter`，默认开）**：
   - 包装 `window.fetch`，拦截首页推荐接口响应（同时兼容 `/x/web-interface/index/top/feed/rcmd` 与 B 站现行 `/x/web-interface/wbi/index/top/feed/rcmd`）；
   - 精准剔除推广条目（`goto` 为 `ad`/`cm` 等广告类型、`business_info` 非空含 `ad_desc` 等商业字段、外部非 B 站跳转地址、`创作推广` 标签数据）；
   - 只读取 `resp.clone()`，某批没有推广时原样交还原响应；有推广时剔除后重建 JSON，并剔除 `content-length` / `content-encoding` 头防止长度或解压错乱。
2. **页面 DOM 层兜底**：
   - 首屏 `document-start` 即注入原生 CSS `:has()` 预隐藏规则，减少可见闪烁；
   - 通过 `MutationObserver` + 定时巡检持续扫描首页推荐格子（`.feed-card`），识别以下真实推广特征：广告专属元素（`.bili-video-card__info--ad`、`.ad-feedback-entry`、`.ad-report`）、`cm.bilibili.com` / `gaoneng.bilibili.com` 商业跳转、非 B 站外部推广链接、叶子标签节点上的精确「广告 / 推广 / 创作推广」文案；
   - 隐藏的是外层 `.feed-card` 格子（`display: none !important`），网格自动补位、不留空白；**不使用 `remove()` 删除节点**，不破坏 Vue 虚拟 DOM；
   - 停用模块时完整恢复所有被隐藏卡片的原始 inline `display` 并移除标记，同时关闭接口过滤。

**防误伤与边界**：
- 不读取视频标题文本做匹配（标题里含「广告」「推广」字样的正常科普视频不会被误杀）；
- 「不感兴趣」反馈菜单内部的选项文字不作为推广标签判定；
- 只在首页生效，视频播放页、搜索页、动态页不受影响；
- 作用对象是**首页推荐流里的推广视频**。首页顶部轮播大图、右下角浮动弹窗小广告不属于推荐流视频卡片，本模块默认不隐藏它们。

子选项：
- `接口过滤`（`apiFilter`）：默认开启；
- `创作推广`（`includeCreative`）：默认开启，同时屏蔽带「推广 / 创作推广」标签的 UP 主推广视频；关闭后只拦截明确标「广告」及商业链接的推广。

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

页面右上角附近会显示一枚淡蓝色半透明小胶囊 **「B站小工具 2/2」**（鼠标移上去变实，平时不挡视线），点击即可展开设置面板：

- **自由拖动位置**：按住右侧悬浮小胶囊拖动即可把它放到任意位置；展开面板后按住标题栏（「B站小工具」那一行）拖动也能移动整个面板。位置按**距屏幕右上角（右边缘、上边缘）的像素偏移**自动保存，刷新页面或打开其它 B 站页面都会回到你放好的位置（窗口缩放导致超出屏幕时只做视觉收窄，不会覆盖你保存的位置）；
- **点击与拖拽互不干扰**：移动不到 4px 视为点击（小胶囊正常打开面板、标题栏正常折叠），拖动超过 4px 松手后不会误触弹窗、误折叠或误关面板；`✕` 关闭按钮不参与拖拽；
- 勾选/取消模块最上方的复选框：一键启用或停用整个模块；
- 展开模块内部小开关：细调 6 类按键、`接口过滤`、`创作推广`；
- `全部拦截` / `全部放行`：一键调整快捷键模块所有类别；
- `恢复默认配置`：两个模块都恢复默认开启与默认选项；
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
__biliTools.disable('block-promoted')                  // 关闭首页推广屏蔽（立即恢复被隐藏的卡片）
__biliTools.setOption('shortcut-blocker', 'letters', false) // 只放行字母键
__biliTools.setOption('block-promoted', 'includeCreative', false) // 不屏蔽创作推广
__biliTools.promoted.stats()                           // 查看推广屏蔽统计（隐藏数/接口剔除数）
__biliTools.promoted.scan()                            // 立即手动扫描一次首页卡片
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
│   │   └── block-promoted.js   # 模块 2：首页推广视频屏蔽
│   ├── ui/
│   │   └── panel.js            # 「B站小工具」Shadow DOM 设置面板
│   └── main.js                 # 入口装配与 window 控制台 API
└── test/
    ├── helpers.mjs             # 轻量 DOM / 事件 / localStorage mock
    ├── shortcut-blocker.test.mjs
    ├── block-promoted.test.mjs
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
- 本次重做为模块化「B站小工具」并新增首页推广视频屏蔽模块；
- 许可：MIT。
