// ==UserScript==
// @name         B站小工具
// @name:en      Bilibili Toolkit
// @namespace    https://github.com/dtsummery/bili-toolkit
// @updateURL    https://raw.githubusercontent.com/dtsummery/bili-toolkit/main/bili-toolkit.user.js
// @downloadURL  https://raw.githubusercontent.com/dtsummery/bili-toolkit/main/bili-toolkit.user.js
// @version      2.3.1
// @description  B站实用小工具集合：播放器快捷键防误触（保留方向键与 Esc，6 类按键自由开关，双层拦截防误触三连）推广视频屏蔽（首页推荐流 + 视频详情页右侧）与短视频时长过滤（屏蔽 N 分钟以内的视频，阈值可调，独立开关）。
// @description:en Bilibili toolkit: player shortcut blocker (preserves arrow keys & Esc) promoted-video blocker (homepage & video detail sidebar) and short-video duration filter. Modular toggles with a unified settings panel.
// @author       dtsummery
// @license      MIT
// @icon         https://static.hdslb.com/images/favicon.ico
// @match        https://www.bilibili.com/*
// @match        https://player.bilibili.com/*
// @match        https://*.bilibili.com/*
// @match        *://*.bilibili.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

/** 本文件由 scripts/build.mjs 自动生成，请勿直接手改；源码位于 src/ 目录。 */
(function () {
  "use strict";
  const __defs = Object.create(null);
  const __cache = Object.create(null);
  function __define(id, factory) { __defs[id] = factory; }
  function __require(id) {
    if (!(id in __cache)) {
      if (!(id in __defs)) throw new Error("Bundle module missing: " + id);
      const exports = {};
      __cache[id] = exports;
      __defs[id](exports, __require);
    }
    return __cache[id];
  }

  __define("src/core/store.js", function (__exports, __require) {
    const STORE_KEY = "bili-toolkit:config:v1";
    const LEGACY_SHORTCUT_STORE_KEY = "qwerg-disabled-v3";

    /**
     * 统一本地存储：localStorage 键 bili-toolkit:config:v1
     * 结构：{ version: 1, modules: { [id]: { enabled, options } }, ui: { showEntry } }
     * 所有读写都包 try/catch，隐私模式禁用 localStorage 时退化为内存配置。
     */
    function createStore(storage) {
      const mem = { version: 1, modules: {}, ui: {} };

      function readAll() {
        let raw = null;
        try {
          if (storage && typeof storage.getItem === 'function') raw = storage.getItem(STORE_KEY);
        } catch (e) { return mem; }
        if (!raw) return mem;
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object') return mem;
          return {
            version: 1,
            modules: parsed.modules && typeof parsed.modules === 'object' ? parsed.modules : {},
            ui: parsed.ui && typeof parsed.ui === 'object' ? parsed.ui : {},
          };
        } catch (e) {
          return mem;
        }
      }

      function writeAll(state) {
        try {
          if (storage && typeof storage.setItem === 'function') {
            storage.setItem(STORE_KEY, JSON.stringify(state));
          }
        } catch (e) { /* 忽略写入失败 */ }
      }

      return {
        readAll,
        getModuleEntry(id) {
          const all = readAll();
          return all.modules[id] && typeof all.modules[id] === 'object' ? all.modules[id] : null;
        },
        saveModuleEntry(id, entry) {
          const all = readAll();
          all.modules[id] = JSON.parse(JSON.stringify(entry));
          writeAll(all);
        },
        getUi() { return readAll().ui || {}; },
        saveUi(patch) {
          const all = readAll();
          all.ui = Object.assign({}, all.ui, patch);
          writeAll(all);
        },
        readLegacyShortcutOptions() {
          let raw = null;
          try {
            if (storage && typeof storage.getItem === 'function') raw = storage.getItem(LEGACY_SHORTCUT_STORE_KEY);
          } catch (e) { return null; }
          if (!raw) return null;
          try {
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : null;
          } catch (e) { return null; }
        },
      };
    }

    Object.assign(__exports, {"STORE_KEY": STORE_KEY, "LEGACY_SHORTCUT_STORE_KEY": LEGACY_SHORTCUT_STORE_KEY, "createStore": createStore});
  });

  __define("src/core/registry.js", function (__exports, __require) {
    /**
     * 模块注册表：统一管理模块的启用状态、选项持久化、生命周期与面板模型。
     * 模块定义接口（definition）：
     *   id, name, description, defaultEnabled (默认 true), defaults,
     *   normalize(rawOptions),
     *   initialOptions?(env, store) 首次无保存配置时的初始选项（用于旧配置迁移）,
     *   create(ctx) -> instance
     * ctx 提供给实例：
     *   env, isEnabled(), getOptions(), updateOptions(nextRaw), setEnabled(on), notify()
     * instance 可实现：
     *   init(), sync(), dispose(),
     *   getPanelModel() -> { toggles, actions, hint },
     *   runAction(actionId),
     *   getStats() -> object
     */
    function createModuleRegistry(env, store) {
      const entries = new Map();
      const order = [];
      let changeListener = null;

      function persist(entry) {
        store.saveModuleEntry(entry.def.id, {
          enabled: entry.enabled === true,
          options: entry.options,
        });
      }

      const api = {
        onChange(fn) { changeListener = fn; },
        register(def) {
          if (!def || !def.id || typeof def.create !== 'function') {
            throw new Error('Invalid module definition');
          }
          if (entries.has(def.id)) throw new Error('Duplicate module id: ' + def.id);

          const saved = store.getModuleEntry(def.id);
          const defaultEnabled = def.defaultEnabled !== false;
          const enabled = saved && typeof saved.enabled === 'boolean' ? saved.enabled : defaultEnabled;
          const baseOptions = saved && saved.options && typeof saved.options === 'object'
            ? saved.options
            : (typeof def.initialOptions === 'function' ? def.initialOptions(env, store) : def.defaults);
          const options = def.normalize(baseOptions);

          const entry = { def, enabled, options, instance: null };
          entries.set(def.id, entry);
          order.push(def.id);

          const ctx = {
            env,
            isEnabled: () => entry.enabled === true,
            getOptions: () => entry.options,
            updateOptions(nextRaw) {
              entry.options = def.normalize(nextRaw);
              persist(entry);
              if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
              api.notify();
            },
            setEnabled(on) { api.setEnabled(def.id, on); },
            notify() { api.notify(); },
          };
          entry.instance = def.create(ctx) || {};
          return entry;
        },
        startAll() {
          for (const id of order) {
            const entry = entries.get(id);
            if (entry.instance && typeof entry.instance.init === 'function') entry.instance.init();
          }
          api.syncAll();
        },
        syncAll() {
          for (const id of order) {
            const entry = entries.get(id);
            if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
          }
          api.notify();
        },
        notify() {
          if (typeof changeListener === 'function') changeListener();
        },
        getEntry(id) { return entries.get(id) || null; },
        getInstance(id) { const e = entries.get(id); return e ? e.instance : null; },
        setEnabled(id, on) {
          const entry = entries.get(id);
          if (!entry) return false;
          entry.enabled = on === true;
          persist(entry);
          if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
          api.notify();
          return true;
        },
        setOption(id, key, value) {
          const entry = entries.get(id);
          if (!entry) return false;
          entry.options = entry.def.normalize(Object.assign({}, entry.options, { [key]: value }));
          persist(entry);
          if (entry.instance && typeof entry.instance.sync === 'function') entry.instance.sync();
          api.notify();
          return true;
        },
        runAction(id, actionId) {
          const entry = entries.get(id);
          if (!entry || !entry.instance || typeof entry.instance.runAction !== 'function') return false;
          entry.instance.runAction(actionId);
          api.notify();
          return true;
        },
        resetAll() {
          for (const id of order) {
            const entry = entries.get(id);
            entry.enabled = entry.def.defaultEnabled !== false;
            entry.options = entry.def.normalize(entry.def.defaults);
            persist(entry);
          }
          api.syncAll();
          api.notify();
        },
        list() {
          return order.map((id) => {
            const e = entries.get(id);
            return {
              id: e.def.id,
              name: e.def.name,
              description: e.def.description,
              enabled: e.enabled === true,
              options: e.options,
              panel: e.instance && typeof e.instance.getPanelModel === 'function' ? e.instance.getPanelModel() : { toggles: [], numbers: [], actions: [] },
              stats: e.instance && typeof e.instance.getStats === 'function' ? e.instance.getStats() : {},
            };
          });
        },
      };

      return api;
    }

    Object.assign(__exports, {"createModuleRegistry": createModuleRegistry});
  });

  __define("src/modules/shortcut-blocker.js", function (__exports, __require) {
    /**
     * 模块：快捷键防误触（完整保留自 v1.5.0「B站快捷键禁用」）
     * 双层拦截：1) window/document 捕获阶段截停；2) 包装 addEventListener 短路站方 handler。
     * 放行：方向键、Esc、Tab、F1-F12、修饰键、Ctrl/Alt/Meta 组合键、输入法组合中、输入框/可编辑区。
     */

    const SHORTCUT_VERSION_COMPAT = "2.3.1";

    const SHORTCUT_GROUPS = [
      { id: "letters", label: "字母", desc: "Q 点赞 · W 投币 · E 收藏 · R 三连 · G 关注 · F 全屏 · M 静音 · D 弹幕" },
      { id: "digits", label: "数字", desc: "Shift+1/2/3… 倍速" },
      { id: "symbols", label: "符号", desc: "[ ] 多P 上/下一个" },
      { id: "space", label: "空格", desc: "播放 / 暂停" },
      { id: "enter", label: "回车", desc: "发弹幕（输入框内仍可正常回车）" },
      { id: "media", label: "媒体键", desc: "键盘上的 play/pause 等" },
    ];

    const PASS_KEYS = {};
    [
      "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
      "Escape", "Esc",
      "Tab",
      "Control", "Alt", "Shift", "Meta", "CapsLock", "ContextMenu",
      "Home", "End", "PageUp", "PageDown", "Insert", "Delete",
      "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
    ].forEach(function (k) { PASS_KEYS[k] = 1; });

    const PAGE_KEY_EVENTS = { keydown: 1, keyup: 1, keypress: 1 };

    function isTypingEvent(e) {
      let node = null;
      if (e && typeof e.composedPath === "function") {
        const path = e.composedPath();
        if (path && path.length) node = path[0];
      }
      if (!node && e) node = e.target;
      while (node && node.nodeType === 3) node = node.parentNode;
      if (!node || node.nodeType !== 1) return false;
      if (node.isContentEditable) return true;
      if (node.closest && node.closest('[contenteditable=""], [contenteditable="true"]')) return true;
      const tag = node.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    }

    function groupOfKey(e) {
      const code = e && typeof e.code === 'string' ? e.code : '';
      const key = e && typeof e.key === 'string' ? e.key : '';

      if (/^(Media|AudioVolume)/.test(key)) return "media";
      if (code === "Space") return "space";
      if (code === "Enter" || code === "NumpadEnter") return "enter";
      if (/^Key[A-Z]$/.test(code)) return "letters";
      if (/^Digit[0-9]$/.test(code) || /^Numpad[0-9]$/.test(code)) return "digits";
      if (/^Bracket(Left|Right)$/.test(code)) return "symbols";

      if (!code) {
        if (key === " " || key === "Spacebar") return "space";
        if (key === "Enter") return "enter";
        if (/^[a-zA-Z]$/.test(key)) return "letters";
        if (/^[0-9]$/.test(key)) return "digits";
        if (/^[\[\]]$/.test(key)) return "symbols";
      }
      return null;
    }

    /** 判断按键事件：返回 { block, group, reason }，groups 为 6 个类别布尔值映射。 */
    function blockReasonFor(e, groups) {
      const group = groupOfKey(e);
      if (!group) return { block: false, group: null, reason: "非受管按键" };
      if (isTypingEvent(e)) return { block: false, group, reason: "焦点在输入框" };
      if (e.isComposing || e.keyCode === 229) return { block: false, group, reason: "输入法组合中" };
      if (e.ctrlKey || e.metaKey || e.altKey) return { block: false, group, reason: "组合键放行" };
      if (PASS_KEYS[e.key]) return { block: false, group, reason: "白名单放行" };
      if (groups && groups[group] === true) return { block: true, group, reason: "已拦截" };
      return { block: false, group, reason: "该类别未启用" };
    }

    function shouldBlockKey(e, groups) {
      return blockReasonFor(e, groups).block;
    }

    function swallowEvent(e) {
      try { e.preventDefault(); } catch (err) { /* 忽略 */ }
      try { e.returnValue = false; } catch (err) { /* 忽略 */ }
      try { e.stopImmediatePropagation(); } catch (err) { /* 忽略 */ }
      try { e.stopPropagation(); } catch (err) { /* 忽略 */ }
    }

    function defaultGroups() {
      return { letters: true, digits: true, symbols: true, space: true, enter: true, media: true };
    }

    function normalizeGroups(raw) {
      const def = defaultGroups();
      const out = {};
      SHORTCUT_GROUPS.forEach(function (g) {
        out[g.id] = raw && typeof raw[g.id] === 'boolean' ? raw[g.id] : def[g.id];
      });
      return out;
    }

    function createShortcutBlockerDefinition() {
      return {
        id: "shortcut-blocker",
        name: "快捷键防误触",
        description: "拦播放器快捷键（留方向键与 Esc），防误触点赞投币三连关注；输入框内照常打字",
        defaultEnabled: true,
        defaults: defaultGroups(),
        normalize: normalizeGroups,
        initialOptions(env, store) {
          const base = defaultGroups();
          const legacy = store && typeof store.readLegacyShortcutOptions === 'function' ? store.readLegacyShortcutOptions() : null;
          if (legacy) {
            SHORTCUT_GROUPS.forEach(function (g) {
              if (typeof legacy[g.id] === 'boolean') base[g.id] = legacy[g.id];
            });
          }
          return base;
        },
        create(ctx) {
          const env = ctx.env;
          const win = env.window;
          const doc = env.document;
          const isFrame = win.self !== win.top;
          const TAG = "[B站小工具:快捷键]";

          const stats = { seen: 0, blocked: 0, hardenHits: 0, last: null };
          const seenEvents = new WeakSet();

          function onKey(e) {
            if (!ctx.isEnabled()) return;
            const group = groupOfKey(e);
            if (!group) return;
            stats.seen++;
            const r = blockReasonFor(e, ctx.getOptions());
            if (r.block) {
              swallowEvent(e);
              stats.blocked++;
            }
            stats.last = { key: e.key, group: group, type: e.type, blocked: r.block, reason: r.reason, inFrame: isFrame };
          }

          function guard(e) {
            if (!ctx.isEnabled()) return;
            if (seenEvents.has(e)) return;
            seenEvents.add(e);
            onKey(e);
          }

          function hardenTarget(target) {
            if (!target || typeof target.addEventListener !== "function") return;
            if (target.__biliToolkitHarden) return;
            try { Object.defineProperty(target, '__biliToolkitHarden', { value: true, enumerable: false }); } catch (e) { return; }
            const own = target.addEventListener;
            target.addEventListener = function (type, listener, options) {
              if (PAGE_KEY_EVENTS[type] && typeof listener === 'function' && listener !== guard) {
                const wrapped = function (event) {
                  if (ctx.isEnabled() && event && typeof event === 'object' && shouldBlockKey(event, ctx.getOptions())) {
                    stats.hardenHits++;
                    swallowEvent(event);
                    return undefined;
                  }
                  return listener.apply(this, arguments);
                };
                return own.call(this, type, wrapped, options);
              }
              return own.call(this, type, listener, options);
            };
          }

          function enabledCount() {
            const opts = ctx.getOptions();
            return SHORTCUT_GROUPS.filter(function (g) { return opts[g.id] === true; }).length;
          }

          function markDom() {
            try {
              const root = doc.documentElement;
              if (!root) return;
              root.setAttribute('data-qwerg', SHORTCUT_VERSION_COMPAT);
              root.setAttribute('data-qwerg-keys', enabledCount() + '/' + SHORTCUT_GROUPS.length);
              root.setAttribute('data-qwerg-stat',
                'seen=' + stats.seen + ';blocked=' + stats.blocked + ';short=' + stats.hardenHits +
                ';enabled=' + (ctx.isEnabled() ? '1' : '0') +
                ';last=' + (stats.last ? stats.last.key + ':' + (stats.last.blocked ? 'blocked' : stats.last.reason) : '-'));
            } catch (e) { /* 忽略 */ }
          }

          const instance = {
            stats,
            init() {
              const nativeAdd = env.nativeAdd || (win.EventTarget && win.EventTarget.prototype.addEventListener);
              nativeAdd.call(win, 'keydown', guard, true);
              nativeAdd.call(win, 'keyup', guard, true);
              nativeAdd.call(doc, 'keydown', guard, true);
              nativeAdd.call(doc, 'keyup', guard, true);
              hardenTarget(win);
              hardenTarget(doc);
              markDom();
            },
            sync() { markDom(); },
            get state() { return ctx.getOptions(); },
            getPanelModel() {
              const opts = ctx.getOptions();
              return {
                statsText: (ctx.isEnabled() ? '' : '模块已停用 · ') + '拦截类别 ' + enabledCount() + '/' + SHORTCUT_GROUPS.length + ' · 本页拦截 ' + stats.blocked + ' 次',
                toggles: SHORTCUT_GROUPS.map(function (g) {
                  return { key: g.id, label: g.label, desc: g.desc, value: opts[g.id] === true };
                }),
                actions: [
                  { id: 'all-on', label: '全部拦截' },
                  { id: 'all-off', label: '全部放行' },
                ],
              };
            },
            runAction(actionId) {
              if (actionId === 'all-on') {
                const next = {};
                SHORTCUT_GROUPS.forEach(function (g) { next[g.id] = true; });
                ctx.updateOptions(next);
              } else if (actionId === 'all-off') {
                const next = {};
                SHORTCUT_GROUPS.forEach(function (g) { next[g.id] = false; });
                ctx.updateOptions(next);
              }
            },
            getStats() {
              return { enabled: ctx.isEnabled(), seen: stats.seen, blocked: stats.blocked, hardenHits: stats.hardenHits, last: stats.last, groups: ctx.getOptions() };
            },
            setGroup(group, on) {
              if (!Object.prototype.hasOwnProperty.call(ctx.getOptions(), group)) {
                console.warn(TAG, '不是受管的类别：', group);
                return false;
              }
              ctx.updateOptions(Object.assign({}, ctx.getOptions(), { [group]: on === true }));
              return true;
            },
            reset() {
              ctx.updateOptions(defaultGroups());
              if (!ctx.isEnabled()) ctx.setEnabled(true);
              try {
                if (env.localStorage && typeof env.localStorage.removeItem === 'function') env.localStorage.removeItem('qwerg-disabled-v3');
              } catch (e) { /* 忽略 */ }
              console.log(TAG, '已重置为全部拦截');
              return enabledCount();
            },
            probe(key) {
              const fake = { key: String(key), code: '', ctrlKey: false, metaKey: false, altKey: false };
              const group = groupOfKey(fake);
              const opts = ctx.getOptions();
              const out = {
                key: String(key),
                归类: group,
                模块启用: ctx.isEnabled(),
                受管: group !== null,
                会拦截: ctx.isEnabled() && group !== null && opts[group] === true,
                白名单放行: !!PASS_KEYS[fake.key],
              };
              console.log('probe', out);
              return out;
            },
            diag() {
              const opts = ctx.getOptions();
              const table = SHORTCUT_GROUPS.map(function (g) {
                return { 类别: g.label, 已启用拦截: opts[g.id] === true, 覆盖: g.desc };
              });
              const out = {
                version: SHORTCUT_VERSION_COMPAT,
                模块启用: ctx.isEnabled(),
                在iframe里: isFrame,
                已启用类别: enabledCount() + '/' + SHORTCUT_GROUPS.length,
                收到相关按键: stats.seen,
                实际拦截: stats.blocked,
                短路站方handler: stats.hardenHits,
                最近一次: stats.last,
              };
              console.log('B站小工具-快捷键', out);
              if (typeof console.table === 'function') console.table(table);
              return { seen: stats.seen, blocked: stats.blocked, last: stats.last, state: opts, groups: table };
            },
          };
          return instance;
        },
      };
    }

    Object.assign(__exports, {"SHORTCUT_VERSION_COMPAT": SHORTCUT_VERSION_COMPAT, "SHORTCUT_GROUPS": SHORTCUT_GROUPS, "PASS_KEYS": PASS_KEYS, "isTypingEvent": isTypingEvent, "groupOfKey": groupOfKey, "blockReasonFor": blockReasonFor, "shouldBlockKey": shouldBlockKey, "swallowEvent": swallowEvent, "createShortcutBlockerDefinition": createShortcutBlockerDefinition});
  });

  __define("src/modules/block-promoted.js", function (__exports, __require) {
    /**
     * 模块：推广视频屏蔽（首页推荐流 + 视频详情页右侧）
     * 作用范围：
     *   - 首页（www.bilibili.com/ 或 /index.html）：推荐流推广卡片 + 首页推荐接口过滤；
     *   - 视频详情页（www.bilibili.com/video/...）：右侧栏 .right-container 内的推广卡片/广告横幅；
     *     不动 UP 主信息、弹幕列表、合集选集（.video-pod）和无广告特征的普通算法推荐视频。
     * 双保险：
     *   1. 接口层：拦截首页推荐接口 /index/top/feed/rcmd（兼容 wbi 路径）与详情页相关推荐接口 /archive/related，剔除推广条目；
     *   2. 页面层：首屏原生 CSS 预隐藏（防闪烁）+ DOM 特征识别隐藏外层格子（自动补位不留空白），
     *      停用模块时完整恢复原 inline display 与 DOM 属性，不破坏 Vue 虚拟 DOM 结构（不 remove 节点）。
     */

    const HIDDEN_ATTR = "data-bili-tool-hidden";
    const HIDDEN_VALUE = "promoted";
    const STYLE_ID = "bili-toolkit-promoted-style";

    const AD_MARKER_SELECTOR = ".bili-video-card__info--ad, .bili-video-card__info--creative-ad, .ad-feedback-entry, .ad-report, [data-ad-report]";
    const CANDIDATE_SELECTOR = ".feed-card, .bili-feed-card, .bili-video-card";
    const DETAIL_ROOT_SELECTOR = ".right-container";
    const DETAIL_CANDIDATE_SELECTOR = "#slide_ad, .slide-ad-exp, .right-bottom-banner, .ad-floor-exp, .video-page-game-card-small, .video-page-special-card-small, .video-page-operator-card-small, .video-page-card-small, .bili-video-card";
    const DETAIL_EXCLUDE_ANCESTOR_SELECTOR = ".up-panel-container, .video-pod, .danmaku-box";
    const NO_INTEREST_SELECTOR = ".bili-video-card__no-interest";

    const HARD_AD_BADGES = ["广告"];
    const CREATIVE_BADGES = ["推广", "创作推广", "商业推广"];

    function parseHostname(u) {
      try { return new URL(u, 'https://www.bilibili.com/').hostname.toLowerCase(); } catch (e) { return ''; }
    }

    /** 商业推广专用跳转/落地域名（cm.bilibili.com、gaoneng.bilibili.com）。 */
    function isAdLandingHost(urlStr) {
      if (!urlStr || typeof urlStr !== 'string') return false;
      const h = parseHostname(urlStr);
      return h === "cm.bilibili.com" || h === "gaoneng.bilibili.com" || h.endsWith(".gaoneng.bilibili.com");
    }

    /** 是否为 B 站官方站内链接（视频页、UP主空间、相对路径、b23.tv，兼容 // 协议相对地址）；广告落地域与外部域均返回 false。 */
    function isOfficialBiliLink(urlStr) {
      if (!urlStr || typeof urlStr !== 'string') return false;
      let trimmed = urlStr.trim();
      if (!trimmed) return false;
      if (trimmed.indexOf('//') === 0) trimmed = 'https:' + trimmed;
      if (!/^https?:\/\//i.test(trimmed)) return trimmed.charAt(0) === '/';
      if (isAdLandingHost(trimmed)) return false;
      const h = parseHostname(trimmed);
      if (!h) return false;
      return h === "bilibili.com" || h.endsWith(".bilibili.com") || h === "b23.tv";
    }

    function isExternalHttpUrl(u) {
      if (!u || typeof u !== 'string') return false;
      let s = u.trim();
      if (s.indexOf('//') === 0) s = 'https:' + s;
      return /^https?:\/\//i.test(s) && !isOfficialBiliLink(s);
    }

    /** 推荐接口匹配：同时兼容旧路径 /x/web-interface/index/top/feed/rcmd 与新 WBI 路径 /x/web-interface/wbi/index/top/feed/rcmd。 */
    function isRcmdApiUrl(url) {
      if (!url || typeof url !== 'string') return false;
      return url.indexOf('/index/top/feed/rcmd') !== -1 && (url.indexOf('api.bilibili.com') !== -1 || url.charAt(0) === '/');
    }

    /** 视频详情页相关推荐接口匹配：/x/web-interface/archive/related。 */
    function isRelatedApiUrl(url) {
      if (!url || typeof url !== 'string') return false;
      return url.indexOf('/archive/related') !== -1 && (url.indexOf('api.bilibili.com') !== -1 || url.charAt(0) === '/');
    }

    /** 是否处于 B 站首页路径。 */
    function isHomepageLocation(loc) {
      if (!loc) return false;
      const host = String(loc.hostname || '').toLowerCase();
      if (host !== "www.bilibili.com" && host !== "bilibili.com") return false;
      const p = String(loc.pathname || '/');
      return p === "/" || p === "" || p === "/index.html";
    }

    /** 是否处于 B 站视频详情页路径（/video/BV... 或 /video/av...）。 */
    function isVideoDetailLocation(loc) {
      if (!loc) return false;
      const host = String(loc.hostname || '').toLowerCase();
      if (host !== "www.bilibili.com" && host !== "bilibili.com") return false;
      return /^\/video\/(?:BV[0-9A-Za-z]+|av\d+)/i.test(String(loc.pathname || ''));
    }

    /** 接口返回的单条推荐数据是否为推广/广告（兼容首页 item 与详情页 related 条目结构）。 */
    function isPromotedFeedItem(it, opts) {
      if (!it || typeof it !== 'object') return false;
      const includeCreative = !opts || opts.includeCreative !== false;

      if (typeof it.goto === "string" && /^(ad|cm|sub_ad|ad_av|promo)$/i.test(it.goto)) return true;
      if (it.ai_rcmd && typeof it.ai_rcmd === 'object' && typeof it.ai_rcmd.goto === 'string' && /^(ad|cm|sub_ad|ad_av|promo)$/i.test(it.ai_rcmd.goto)) return true;
      if (it.is_ad === 1 || it.is_ad === true) return true;

      const biz = it.business_info;
      if (biz && typeof biz === 'object') {
        if (Object.prototype.hasOwnProperty.call(biz, 'ad_desc')) return true;
        if (biz.is_ad === 1 || biz.ad_mark || biz.ad_extra) return true;
        if (Object.keys(biz).length > 0) return true;
      }

      const adInfo = it.ad_info;
      if (adInfo && typeof adInfo === 'object' && Object.keys(adInfo).length > 0) return true;

      if (includeCreative && typeof it.rcmd_reason === 'string') {
        const r = it.rcmd_reason.trim();
        if (CREATIVE_BADGES.indexOf(r) !== -1) return true;
      }

      if (!it.bvid && isExternalHttpUrl(it.uri)) return true;
      return false;
    }

    /** 过滤推荐/相关接口 JSON：支持 data.item 数组（首页）与 data 直接为数组（archive/related）；浅拷贝返回新对象，不改原响应。 */
    function filterFeedResponseJson(json, opts) {
      if (!json || json.code !== 0 || !json.data) {
        return { data: json, removed: 0, total: 0 };
      }
      const isDataArray = Array.isArray(json.data);
      const list = isDataArray ? json.data : (Array.isArray(json.data.item) ? json.data.item : null);
      if (!list) return { data: json, removed: 0, total: 0 };
      const kept = [];
      let removed = 0;
      for (const it of list) {
        if (isPromotedFeedItem(it, opts)) removed++;
        else kept.push(it);
      }
      if (removed === 0) return { data: json, removed: 0, total: list.length };
      const nextData = isDataArray ? kept : Object.assign({}, json.data, { item: kept });
      return {
        data: Object.assign({}, json, { data: nextData }),
        removed,
        total: list.length,
      };
    }

    function badgeNorm(text) {
      return String(text || '').replace(/[\s·・•|:：\-—_]/g, '');
    }

    /**
     * 识别一个 DOM 卡片是否推广视频；返回原因字符串（推广）或 null（普通内容）。
     * 严格防误伤：不读取标题文本；标签文本只在无子元素的叶子节点上精确匹配；忽略「不感兴趣」菜单内部文本。
     */
    function findPromotedReasonInCard(card, opts) {
      if (!card || typeof card.querySelectorAll !== 'function') return null;
      const includeCreative = !opts || opts.includeCreative !== false;

      if (typeof card.querySelector === 'function' && card.querySelector(AD_MARKER_SELECTOR)) {
        return 'ad-marker';
      }

      const selfTarget = typeof card.getAttribute === 'function' ? card.getAttribute('data-target-url') : null;
      if (isExternalHttpUrl(selfTarget)) return 'external-target';

      const links = card.querySelectorAll('a[href]') || [];
      for (let i = 0; i < links.length; i++) {
        const a = links[i];
        const href = (typeof a.getAttribute === 'function' && a.getAttribute('href')) || '';
        if (isAdLandingHost(href)) return 'cm-link';
        if (isExternalHttpUrl(href)) return 'external-link';
        const dt = typeof a.getAttribute === 'function' ? a.getAttribute('data-target-url') : null;
        if (isExternalHttpUrl(dt)) return 'external-target';
      }

      const targets = card.querySelectorAll('[data-target-url]') || [];
      for (let i = 0; i < targets.length; i++) {
        const dt = typeof targets[i].getAttribute === 'function' ? targets[i].getAttribute('data-target-url') : null;
        if (isExternalHttpUrl(dt)) return 'external-target';
      }

      const textNodes = card.querySelectorAll('span, div') || [];
      for (let i = 0; i < textNodes.length; i++) {
        const el = textNodes[i];
        if (!el) continue;
        if (el.children && el.children.length > 0) continue; // 只看叶子节点，不读容器拼接文本
        const cls = typeof el.className === 'string' ? el.className : '';
        if (/title/i.test(cls)) continue;
        if (typeof el.closest === 'function' && el.closest(NO_INTEREST_SELECTOR)) continue; // 跳过反馈菜单项
        const raw = String(el.textContent || '').trim();
        if (!raw || raw.length > 12) continue;
        const norm = badgeNorm(raw);
        if (HARD_AD_BADGES.indexOf(norm) !== -1) return 'badge:' + norm;
        if (includeCreative && CREATIVE_BADGES.indexOf(norm) !== -1) return 'badge:' + norm;
      }

      return null;
    }

    function hasClassToken(el, token) {
      if (!el || typeof el.className !== 'string' || !el.className) return false;
      return (' ' + el.className.replace(/\s+/g, ' ').trim() + ' ').indexOf(' ' + token + ' ') !== -1;
    }

    /**
     * 视频详情页右侧栏候选元素的推广判定。
     * detailPage 控制：顶部轮播 #slide_ad、底部横幅 .right-bottom-banner、游戏推广卡、站外商业推广卡与带广告标识的卡片；
     * includeOperator 独立控制：列表顶部强插的运营推荐视频卡 .video-page-operator-card-small（playrecommendByOp）。
     */
    function findDetailPromotedReason(el, opts) {
      if (!el || typeof el.getAttribute !== 'function') return null;
      const options = opts || {};
      const detailEnabled = options.detailPage !== false;
      const operatorEnabled = options.includeOperator !== false;
      if (typeof el.closest === 'function' && el.closest(DETAIL_EXCLUDE_ANCESTOR_SELECTOR)) return null;

      if (hasClassToken(el, 'video-page-operator-card-small')) {
        return operatorEnabled ? 'detail-operator-card' : null;
      }
      if (!detailEnabled) return null;
      if (el.getAttribute('id') === 'slide_ad' || hasClassToken(el, 'slide-ad-exp')) return 'detail-slide-ad';
      if (hasClassToken(el, 'right-bottom-banner') || hasClassToken(el, 'ad-floor-exp')) return 'detail-floor-ad';
      if (hasClassToken(el, 'video-page-game-card-small')) return 'detail-game-card';
      return findPromotedReasonInCard(el, options);
    }

    function defaultOptions() {
      return { apiFilter: true, includeCreative: true, detailPage: true, includeOperator: true };
    }

    function normalizeOptions(raw) {
      const def = defaultOptions();
      return {
        apiFilter: raw && typeof raw.apiFilter === 'boolean' ? raw.apiFilter : def.apiFilter,
        includeCreative: raw && typeof raw.includeCreative === 'boolean' ? raw.includeCreative : def.includeCreative,
        detailPage: raw && typeof raw.detailPage === 'boolean' ? raw.detailPage : def.detailPage,
        includeOperator: raw && typeof raw.includeOperator === 'boolean' ? raw.includeOperator : def.includeOperator,
      };
    }

    const PREHIDE_CSS = [
      '.feed-card:has(.bili-video-card__info--ad), .bili-feed-card:has(.bili-video-card__info--ad), .bili-video-card:has(.bili-video-card__info--ad),',
      '.feed-card:has(.bili-video-card__info--creative-ad), .bili-feed-card:has(.bili-video-card__info--creative-ad),',
      '.feed-card:has(.ad-feedback-entry), .bili-feed-card:has(.ad-feedback-entry), .bili-video-card:has(.ad-feedback-entry),',
      '.feed-card:has(a[href*="cm.bilibili.com"]), .bili-feed-card:has(a[href*="cm.bilibili.com"]) { display: none !important; }',
    ].join('\n');

    const DETAIL_PREHIDE_BASE_CSS = [
      '.right-container #slide_ad, .right-container .slide-ad-exp, .right-container .right-bottom-banner, .right-container .ad-floor-exp,',
      '.right-container .video-page-game-card-small, .right-container .ad-report { display: none !important; }',
    ].join('\n');
    const DETAIL_PREHIDE_OPERATOR_CSS = '.right-container .video-page-operator-card-small { display: none !important; }';

    const MARKER_CSS = '[data-bili-tool-hidden="promoted"] { display: none !important; }';

    function createBlockPromotedDefinition() {
      return {
        id: "block-promoted",
        name: "推广视频屏蔽",
        description: "屏蔽首页推荐流与视频详情页右侧的推广/广告视频（接口过滤 + 卡片隐藏自动补位，不影响普通推荐）",
        defaultEnabled: true,
        defaults: defaultOptions(),
        normalize: normalizeOptions,
        create(ctx) {
          const env = ctx.env;
          const win = env.window;
          const doc = env.document;
          const isFrame = win.self !== win.top;

          const stats = { apiRequests: 0, apiRemoved: 0, hiddenTotal: 0, currentlyHidden: 0, lastReason: '', lastTitle: '' };
          const hiddenMap = new Map();
          let styleEl = null;
          let observer = null;
          let timerId = null;
          let debounceId = null;
          let origFetch = null;
          let navHandler = null;
          let lastScope = null;

          function ensureStyle() {
            if (isFrame || !doc || typeof doc.createElement !== 'function') return;
            if (styleEl && styleEl.parentNode) return;
            const parent = doc.head || doc.documentElement;
            if (!parent || typeof parent.appendChild !== 'function') return;
            styleEl = doc.createElement('style');
            styleEl.id = STYLE_ID;
            styleEl.type = 'text/css';
            parent.appendChild(styleEl);
          }

          function syncStyle() {
            if (isFrame) return;
            ensureStyle();
            if (!styleEl) return;
            let pre = '';
            if (ctx.isEnabled()) {
              const opts = ctx.getOptions();
              if (isHomepageLocation(env.location)) {
                pre = PREHIDE_CSS + '\n';
              } else if (isVideoDetailLocation(env.location)) {
                if (opts.detailPage) pre += DETAIL_PREHIDE_BASE_CSS + '\n';
                if (opts.includeOperator) pre += DETAIL_PREHIDE_OPERATOR_CSS + '\n';
              }
            }
            const next = pre + MARKER_CSS;
            // 只在内容变化时写入，避免触发 MutationObserver 自循环
            if (styleEl.textContent !== next) styleEl.textContent = next;
          }

          function findSlot(el) {
            if (el && typeof el.closest === 'function') {
              return el.closest('.feed-card') || el.closest('.bili-feed-card') || el;
            }
            return el;
          }

          function applyHide(slot, reason, titleText) {
            if (!slot || !slot.style) return false;
            if (!hiddenMap.has(slot)) {
              const prev = typeof slot.style.getPropertyValue === 'function' ? slot.style.getPropertyValue('display') : '';
              hiddenMap.set(slot, prev || '');
              stats.hiddenTotal++;
            }
            slot.style.setProperty('display', 'none', 'important');
            if (typeof slot.setAttribute === 'function') slot.setAttribute(HIDDEN_ATTR, HIDDEN_VALUE);
            stats.lastReason = reason || '';
            if (titleText) stats.lastTitle = titleText;
            return true;
          }

          function unhideNode(node) {
            const prev = hiddenMap.get(node);
            hiddenMap.delete(node);
            if (!node) return;
            if (typeof node.removeAttribute === 'function') node.removeAttribute(HIDDEN_ATTR);
            if (node.style) {
              if (typeof node.style.removeProperty === 'function') node.style.removeProperty('display');
              if (prev && typeof node.style.setProperty === 'function') node.style.setProperty('display', prev, '');
            }
          }

          function unhideAll() {
            for (const node of Array.from(hiddenMap.keys())) unhideNode(node);
            hiddenMap.clear();
            stats.currentlyHidden = 0;
            lastScope = null;
          }

          function cleanDisconnected() {
            for (const node of Array.from(hiddenMap.keys())) {
              if (!node || node.isConnected === false) hiddenMap.delete(node);
            }
          }

          function getCardTitle(el) {
            try {
              const t = typeof el.querySelector === 'function' ? el.querySelector('.bili-video-card__info--tit, .title') : null;
              if (t && t.textContent) return String(t.textContent).trim().slice(0, 40);
            } catch (e) { /* 忽略 */ }
            return '';
          }

          function getActiveScope() {
            if (!ctx.isEnabled()) return null;
            if (isHomepageLocation(env.location)) return 'home';
            if (isVideoDetailLocation(env.location)) {
              const opts = ctx.getOptions();
              if (opts.detailPage || opts.includeOperator) return 'detail';
            }
            return null;
          }

          function scanDom() {
            syncStyle();
            if (!ctx.isEnabled()) {
              unhideAll();
              return 0;
            }
            cleanDisconnected();
            const scope = getActiveScope();
            if (scope !== lastScope) {
              if (hiddenMap.size > 0) unhideAll();
              lastScope = scope;
            }
            if (!scope) {
              stats.currentlyHidden = hiddenMap.size;
              return 0;
            }
            if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
            let added = 0;
            const seenSlots = new Set();

            // 已隐藏节点资格复核：选项收窄（如关闭创作推广/详情页推广）时立即单独还原不再命中的卡片
            const optsNow = ctx.getOptions();
            for (const node of Array.from(hiddenMap.keys())) {
              const stillPromoted = scope === 'home'
                ? !!findPromotedReasonInCard(node, optsNow)
                : !!findDetailPromotedReason(node, optsNow);
              if (!stillPromoted) unhideNode(node);
            }
            stats.currentlyHidden = hiddenMap.size;

            if (scope === 'home') {
              const candidates = doc.querySelectorAll(CANDIDATE_SELECTOR) || [];
              for (let i = 0; i < candidates.length; i++) {
                const el = candidates[i];
                if (!el || hiddenMap.has(el)) continue;
                const slot = findSlot(el);
                if (hiddenMap.has(slot) || seenSlots.has(slot)) continue;
                const reason = findPromotedReasonInCard(el, ctx.getOptions());
                if (reason) {
                  seenSlots.add(slot);
                  if (applyHide(slot, reason, getCardTitle(el))) added++;
                }
              }
            } else {
              const roots = doc.querySelectorAll(DETAIL_ROOT_SELECTOR) || [];
              const opts = ctx.getOptions();
              for (let r = 0; r < roots.length; r++) {
                const root = roots[r];
                if (!root || typeof root.querySelectorAll !== 'function') continue;
                const candidates = root.querySelectorAll(DETAIL_CANDIDATE_SELECTOR) || [];
                for (let i = 0; i < candidates.length; i++) {
                  const el = candidates[i];
                  if (!el || hiddenMap.has(el) || seenSlots.has(el)) continue;
                  const reason = findDetailPromotedReason(el, opts);
                  if (reason) {
                    seenSlots.add(el);
                    if (applyHide(el, reason, getCardTitle(el))) added++;
                  }
                }
              }
            }
            stats.currentlyHidden = hiddenMap.size;
            return added;
          }

          function installFetchHook() {
            if (isFrame || origFetch || typeof win.fetch !== 'function') return;
            origFetch = win.fetch;
            win.fetch = function (input, init) {
              let url = '';
              if (typeof input === 'string') url = input;
              else if (input && typeof input.url === 'string') url = input.url;
              else if (input) { try { url = String(input); } catch (e) { url = ''; } }

              return origFetch.apply(this, arguments).then(function (resp) {
                const shouldFilter = ctx.isEnabled() && ctx.getOptions().apiFilter && (isRcmdApiUrl(url) || isRelatedApiUrl(url));
                if (!shouldFilter || !resp || resp.ok === false || typeof resp.clone !== 'function') return resp;
                stats.apiRequests++;
                return resp.clone().json().then(function (json) {
                  const filtered = filterFeedResponseJson(json, ctx.getOptions());
                  if (filtered.removed > 0) {
                    stats.apiRemoved += filtered.removed;
                    ctx.notify();
                  }
                  if (filtered.removed === 0) return resp;

                  const H = win.Headers;
                  const headers = typeof H === 'function' ? new H() : null;
                  if (headers && resp.headers && typeof resp.headers.forEach === 'function') {
                    resp.headers.forEach(function (val, key) {
                      const k = String(key).toLowerCase();
                      if (k === 'content-length' || k === 'content-encoding' || k === 'transfer-encoding' || k === 'connection') return;
                      try { headers.set(key, val); } catch (e) { /* 忽略 */ }
                    });
                  }
                  if (headers) {
                    try { headers.set('content-type', 'application/json; charset=utf-8'); } catch (e) { /* 忽略 */ }
                  }
                  const R = win.Response || (typeof Response !== 'undefined' ? Response : null);
                  if (!R) return resp;
                  return new R(JSON.stringify(filtered.data), { status: resp.status || 200, statusText: resp.statusText || 'OK', headers });
                }).catch(function () {
                  return resp; // 解析失败时原 resp 流未被消费，原样交还页面
                });
              });
            };
          }

          function scheduleScan() {
            if (debounceId !== null) return;
            const setT = env.setTimeout || win.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
            if (!setT) { scanDom(); return; }
            debounceId = setT(function () {
              debounceId = null;
              scanDom();
            }, 120);
          }

          const instance = {
            stats,
            hiddenMap,
            init() {
              if (isFrame) return;
              ensureStyle();
              syncStyle();
              installFetchHook();

              const MO = win.MutationObserver || (env.MutationObserver);
              if (typeof MO === 'function' && doc.documentElement) {
                try {
                  observer = new MO(function () { scheduleScan(); });
                  observer.observe(doc.documentElement, { childList: true, subtree: true });
                } catch (e) { observer = null; }
              }
              navHandler = function () {
                syncStyle();
                if (ctx.isEnabled()) scanDom();
                else unhideAll();
              };
              if (typeof win.addEventListener === 'function') {
                win.addEventListener('popstate', navHandler);
                win.addEventListener('hashchange', navHandler);
              }
              const setI = env.setInterval || win.setInterval || (typeof setInterval === 'function' ? setInterval : null);
              if (setI) {
                timerId = setI(function () {
                  if (ctx.isEnabled()) scanDom();
                  else { syncStyle(); unhideAll(); }
                }, 1500);
              }
            },
            sync() {
              if (isFrame) return;
              syncStyle();
              if (ctx.isEnabled()) scanDom();
              else unhideAll();
            },
            dispose() {
              unhideAll();
              if (observer && typeof observer.disconnect === 'function') observer.disconnect();
              if (navHandler && typeof win.removeEventListener === 'function') {
                win.removeEventListener('popstate', navHandler);
                win.removeEventListener('hashchange', navHandler);
              }
              const clearI = env.clearInterval || win.clearInterval || (typeof clearInterval === 'function' ? clearInterval : null);
              if (timerId !== null && clearI) clearI(timerId);
              if (styleEl && styleEl.parentNode && typeof styleEl.parentNode.removeChild === 'function') styleEl.parentNode.removeChild(styleEl);
              if (origFetch && win.fetch !== origFetch) win.fetch = origFetch;
            },
            scanNow() {
              return scanDom();
            },
            getPanelModel() {
              const opts = ctx.getOptions();
              const onHome = isHomepageLocation(env.location);
              const onDetail = isVideoDetailLocation(env.location);
              let pageText = '';
              if (ctx.isEnabled()) {
                if (onDetail) pageText = (opts.detailPage || opts.includeOperator) ? '详情页右侧推广生效中 · ' : '详情页右侧推广已关闭（子开关未勾选） · ';
                else if (!onHome) pageText = '（当前非首页/视频详情页，页面隐藏不生效）';
              }
              return {
                statsText: (ctx.isEnabled() ? '' : '模块已停用 · ') + pageText + '本页隐藏 ' + stats.currentlyHidden + ' 个推广卡片 · 接口剔除 ' + stats.apiRemoved + ' 条',
                toggles: [
                  { key: 'apiFilter', label: '接口过滤', desc: '首页推荐与详情页相关接口返回时直接剔除推广数据（减少加载与闪烁）', value: opts.apiFilter === true },
                  { key: 'includeCreative', label: '创作推广', desc: '同时屏蔽带“推广 / 创作推广”标签的 UP 主推广视频', value: opts.includeCreative === true },
                  { key: 'detailPage', label: '详情页右侧推广', desc: '视频页右侧隐藏游戏推广卡、站外商业推广卡、带广告标推荐卡及顶部轮播/底部横幅', value: opts.detailPage === true },
                  { key: 'includeOperator', label: '运营推荐视频位', desc: '视频页右侧隐藏列表顶部强插的“运营推荐”视频卡（playrecommendByOp）', value: opts.includeOperator === true },
                ],
                actions: [{ id: 'scan-now', label: '立即扫描一次' }],
              };
            },
            runAction(actionId) {
              if (actionId === 'scan-now') scanDom();
            },
            getStats() {
              return { enabled: ctx.isEnabled(), apiRequests: stats.apiRequests, apiRemoved: stats.apiRemoved, hiddenTotal: stats.hiddenTotal, currentlyHidden: stats.currentlyHidden, lastReason: stats.lastReason, lastTitle: stats.lastTitle };
            },
          };
          return instance;
        },
      };
    }

    Object.assign(__exports, {"HIDDEN_ATTR": HIDDEN_ATTR, "HIDDEN_VALUE": HIDDEN_VALUE, "STYLE_ID": STYLE_ID, "isAdLandingHost": isAdLandingHost, "isOfficialBiliLink": isOfficialBiliLink, "isRcmdApiUrl": isRcmdApiUrl, "isRelatedApiUrl": isRelatedApiUrl, "isHomepageLocation": isHomepageLocation, "isVideoDetailLocation": isVideoDetailLocation, "isPromotedFeedItem": isPromotedFeedItem, "filterFeedResponseJson": filterFeedResponseJson, "findPromotedReasonInCard": findPromotedReasonInCard, "findDetailPromotedReason": findDetailPromotedReason, "createBlockPromotedDefinition": createBlockPromotedDefinition});
  });

  __define("src/modules/block-short-video.js", function (__exports, __require) {
    /**
     * 模块：短视频屏蔽（按时长过滤短视频）
     * 作用范围：首页推荐流（www.bilibili.com/）与视频详情页右侧推荐列表（/video/...，仅 .right-container 内）。
     * 判定规则：时长 ≤ N 分钟（默认 3 分钟，可配置 0.5–120 分钟，支持小数如 1.5）即隐藏；无时长或 00:00 占位的卡片不动。
     * 隔离设计：用独立属性 data-bili-tool-short="1" + 独立 <style> 隐藏，不改内联 style.display，
     *           因此与推广屏蔽等模块同时开启、分别关闭时都互不干扰，关闭本模块完整还原。
     * 首页网格对齐：B站首页按 :nth-child 写死子项 margin-top 与容器 grid-template-rows，display:none 补位后序号与视觉行错位；
     *           用 :has() 在存在隐藏格子时接管首页网格行高与行距，隐藏清零/关闭开关后自动还原原生样式。此模块不碰内联 display 与 fetch。
     */

    const { isHomepageLocation, isVideoDetailLocation } = __require("src/modules/block-promoted.js");

    const SHORT_HIDDEN_ATTR = "data-bili-tool-short";
    const SHORT_HIDDEN_VALUE = "1";
    const SHORT_STYLE_ID = "bili-toolkit-short-style";

    const HOME_CANDIDATE_SELECTOR = ".feed-card, .bili-feed-card, .bili-video-card";
    const DETAIL_ROOT_SELECTOR = ".right-container";
    const DETAIL_CANDIDATE_SELECTOR = ".video-page-card-small, .video-page-operator-card-small, .bili-video-card";
    const DETAIL_EXCLUDE_ANCESTOR_SELECTOR = ".up-panel-container, .video-pod, .danmaku-box";
    const DURATION_SELECTOR = ".bili-video-card__stats__duration, .duration";
    const SHORT_GRID_ALIGN_CSS = [
      '.bili-feed4 .container.is-version8:has([data-bili-tool-short="1"]) { grid-template-rows: none !important; grid-auto-rows: auto !important; row-gap: 24px !important; }',
      '.bili-feed4 .container.is-version8:has([data-bili-tool-short="1"]) > * { margin-top: 0 !important; }',
    ].join('\n');
    const SHORT_STYLE_CSS = '[data-bili-tool-short="1"] { display: none !important; }\n' + SHORT_GRID_ALIGN_CSS;

    /** 解析 "mm:ss" 或 "h:mm:ss" 为秒数；非法、空、00:00 返回 null。 */
    function parseDurationSeconds(text) {
      if (!text || typeof text !== 'string') return null;
      const m = text.trim().match(/^(\d{1,4}):([0-5]?\d)(?::([0-5]?\d))?$/);
      if (!m) return null;
      let h = 0, min = 0, sec = 0;
      if (m[3] !== undefined) { h = Number(m[1]); min = Number(m[2]); sec = Number(m[3]); }
      else { min = Number(m[1]); sec = Number(m[2]); }
      const total = h * 3600 + min * 60 + sec;
      return Number.isFinite(total) && total > 0 ? total : null;
    }

    /** 时长文本是否属于「N 分钟以内」（≤ 阈值）；无法识别时长时返回 false 不误伤。 */
    function isShortDurationText(text, minutes) {
      const sec = parseDurationSeconds(text);
      if (sec === null) return false;
      const limit = typeof minutes === 'number' && Number.isFinite(minutes) ? minutes : 3;
      return sec <= limit * 60;
    }

    function defaultOptions() {
      return { minutes: 3 };
    }

    function normalizeOptions(raw) {
      const def = defaultOptions();
      const n = raw && raw.minutes !== undefined && raw.minutes !== null && raw.minutes !== '' ? Number(raw.minutes) : NaN;
      if (!Number.isFinite(n)) return { minutes: def.minutes };
      const clamped = Math.min(120, Math.max(0.5, n));
      return { minutes: Math.round(clamped * 10) / 10 };
    }

    function findSlot(el) {
      if (el && typeof el.closest === 'function') {
        return el.closest('.feed-card') || el.closest('.bili-feed-card') || el;
      }
      return el;
    }

    function findCardDurationSeconds(card) {
      if (!card || typeof card.querySelectorAll !== 'function') return null;
      const list = card.querySelectorAll(DURATION_SELECTOR) || [];
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (!el) continue;
        const sec = parseDurationSeconds(el.textContent);
        if (sec !== null) return sec;
      }
      return null;
    }

    function createBlockShortVideoDefinition() {
      return {
        id: "block-short-video",
        name: "短视频屏蔽",
        description: "隐藏首页与详情页右侧推荐里时长 ≤ 设定分钟数的视频（默认关，勾选总开关启用）",
        defaultEnabled: false,
        defaults: defaultOptions(),
        normalize: normalizeOptions,
        create(ctx) {
          const env = ctx.env;
          const win = env.window;
          const doc = env.document;
          const isFrame = win.self !== win.top;

          const stats = { hiddenTotal: 0, currentlyHidden: 0, lastDurationSec: 0 };
          const markedSet = new Set();
          let styleEl = null;
          let observer = null;
          let timerId = null;
          let debounceId = null;
          let navHandler = null;

          function ensureStyle() {
            if (isFrame || !doc || typeof doc.createElement !== 'function') return;
            if (styleEl && styleEl.parentNode) return;
            const parent = doc.head || doc.documentElement;
            if (!parent || typeof parent.appendChild !== 'function') return;
            styleEl = doc.createElement('style');
            styleEl.id = SHORT_STYLE_ID;
            styleEl.type = 'text/css';
            styleEl.textContent = SHORT_STYLE_CSS;
            parent.appendChild(styleEl);
          }

          function mark(node) {
            if (!node || typeof node.setAttribute !== 'function') return false;
            if (!markedSet.has(node)) {
              markedSet.add(node);
              stats.hiddenTotal++;
            }
            node.setAttribute(SHORT_HIDDEN_ATTR, SHORT_HIDDEN_VALUE);
            return true;
          }

          function unmark(node) {
            markedSet.delete(node);
            if (node && typeof node.removeAttribute === 'function') node.removeAttribute(SHORT_HIDDEN_ATTR);
          }

          function unmarkAll() {
            for (const node of Array.from(markedSet)) unmark(node);
            markedSet.clear();
            stats.currentlyHidden = 0;
          }

          function isExcludedDetail(node) {
            return typeof node.closest === 'function' && !!node.closest(DETAIL_EXCLUDE_ANCESTOR_SELECTOR);
          }

          function stillMatchesScopeAndDuration(node, scope, minutes) {
            if (!node || node.isConnected === false) return false;
            if (scope === 'home') {
              if (!node.classList || (!node.classList.contains('feed-card') && !node.classList.contains('bili-feed-card') && !node.classList.contains('bili-video-card'))) return false;
              const sec = findCardDurationSeconds(node);
              return sec !== null && sec <= minutes * 60;
            }
            if (scope === 'detail') {
              if (typeof node.closest !== 'function' || !node.closest(DETAIL_ROOT_SELECTOR) || isExcludedDetail(node)) return false;
              const sec = findCardDurationSeconds(node);
              return sec !== null && sec <= minutes * 60;
            }
            return false;
          }

          function getScope() {
            if (!ctx.isEnabled()) return null;
            if (isHomepageLocation(env.location)) return 'home';
            if (isVideoDetailLocation(env.location)) return 'detail';
            return null;
          }

          function scanDom() {
            if (isFrame) return 0;
            ensureStyle();
            const scope = getScope();
            const opts = ctx.getOptions();
            const minutes = opts.minutes;
            if (!scope) {
              if (markedSet.size > 0) unmarkAll();
              stats.currentlyHidden = markedSet.size;
              return 0;
            }

            // 先清理已脱离 DOM 的引用，再复核已标记卡片（调低分钟数时立即还原不再符合的卡片）
            for (const node of Array.from(markedSet)) {
              if (!node || node.isConnected === false) markedSet.delete(node);
            }
            for (const node of Array.from(markedSet)) {
              if (!stillMatchesScopeAndDuration(node, scope, minutes)) unmark(node);
            }

            if (!doc || typeof doc.querySelectorAll !== 'function') {
              stats.currentlyHidden = markedSet.size;
              return 0;
            }
            let added = 0;
            const seen = new Set();

            if (scope === 'home') {
              const candidates = doc.querySelectorAll(HOME_CANDIDATE_SELECTOR) || [];
              for (let i = 0; i < candidates.length; i++) {
                const el = candidates[i];
                if (!el) continue;
                const slot = findSlot(el);
                if (!slot || markedSet.has(slot) || seen.has(slot)) continue;
                const sec = findCardDurationSeconds(slot);
                if (sec !== null && sec <= minutes * 60) {
                  seen.add(slot);
                  if (mark(slot)) { added++; stats.lastDurationSec = sec; }
                }
              }
            } else {
              const roots = doc.querySelectorAll(DETAIL_ROOT_SELECTOR) || [];
              for (let r = 0; r < roots.length; r++) {
                const root = roots[r];
                if (!root || typeof root.querySelectorAll !== 'function') continue;
                const candidates = root.querySelectorAll(DETAIL_CANDIDATE_SELECTOR) || [];
                for (let i = 0; i < candidates.length; i++) {
                  const el = candidates[i];
                  if (!el || markedSet.has(el) || seen.has(el) || isExcludedDetail(el)) continue;
                  const sec = findCardDurationSeconds(el);
                  if (sec !== null && sec <= minutes * 60) {
                    seen.add(el);
                    if (mark(el)) { added++; stats.lastDurationSec = sec; }
                  }
                }
              }
            }
            stats.currentlyHidden = markedSet.size;
            return added;
          }

          function scheduleScan() {
            if (debounceId !== null) return;
            const setT = env.setTimeout || win.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
            if (!setT) { scanDom(); return; }
            debounceId = setT(function () {
              debounceId = null;
              if (ctx.isEnabled()) scanDom();
              else if (markedSet.size > 0) unmarkAll();
            }, 120);
          }

          const instance = {
            stats,
            markedSet,
            init() {
              if (isFrame) return;
              ensureStyle();
              const MO = win.MutationObserver || env.MutationObserver;
              if (typeof MO === 'function' && doc.documentElement) {
                try {
                  observer = new MO(function () { scheduleScan(); });
                  observer.observe(doc.documentElement, { childList: true, characterData: true, subtree: true });
                } catch (e) { observer = null; }
              }
              navHandler = function () { if (ctx.isEnabled()) scanDom(); else unmarkAll(); };
              if (typeof win.addEventListener === 'function') {
                win.addEventListener('popstate', navHandler);
                win.addEventListener('hashchange', navHandler);
              }
              const setI = env.setInterval || win.setInterval || (typeof setInterval === 'function' ? setInterval : null);
              if (setI) {
                timerId = setI(function () {
                  if (ctx.isEnabled()) scanDom();
                  else if (markedSet.size > 0) unmarkAll();
                }, 1200);
              }
            },
            sync() {
              if (isFrame) return;
              if (ctx.isEnabled()) scanDom();
              else unmarkAll();
            },
            dispose() {
              unmarkAll();
              if (observer && typeof observer.disconnect === 'function') observer.disconnect();
              if (navHandler && typeof win.removeEventListener === 'function') {
                win.removeEventListener('popstate', navHandler);
                win.removeEventListener('hashchange', navHandler);
              }
              const clearI = env.clearInterval || win.clearInterval || (typeof clearInterval === 'function' ? clearInterval : null);
              if (timerId !== null && clearI) clearI(timerId);
              if (styleEl && styleEl.parentNode && typeof styleEl.parentNode.removeChild === 'function') styleEl.parentNode.removeChild(styleEl);
            },
            scanNow() {
              return scanDom();
            },
            getPanelModel() {
              const opts = ctx.getOptions();
              const onHome = isHomepageLocation(env.location);
              const onDetail = isVideoDetailLocation(env.location);
              let pageText = '';
              if (ctx.isEnabled() && !onHome && !onDetail) pageText = '（当前非首页/详情页，暂不生效）';
              return {
                statsText: (ctx.isEnabled() ? '' : '模块已停用 · ') + pageText + '已隐藏 ' + stats.currentlyHidden + ' 个 ≤' + opts.minutes + ' 分钟的视频',
                toggles: [],
                numbers: [{ key: 'minutes', label: '屏蔽多少分钟以内', unit: '分钟', min: 0.5, max: 120, step: 0.5, value: opts.minutes, desc: '隐藏时长 ≤ 该数值的视频（0.5–120 分钟，可填小数如 1.5）' }],
                actions: [{ id: 'scan-now', label: '立即扫描一次' }],
              };
            },
            runAction(actionId) {
              if (actionId === 'scan-now') scanDom();
            },
            getStats() {
              return { enabled: ctx.isEnabled(), minutes: ctx.getOptions().minutes, hiddenTotal: stats.hiddenTotal, currentlyHidden: stats.currentlyHidden, lastDurationSec: stats.lastDurationSec };
            },
          };
          return instance;
        },
      };
    }

    Object.assign(__exports, {"SHORT_HIDDEN_ATTR": SHORT_HIDDEN_ATTR, "SHORT_HIDDEN_VALUE": SHORT_HIDDEN_VALUE, "SHORT_STYLE_ID": SHORT_STYLE_ID, "SHORT_GRID_ALIGN_CSS": SHORT_GRID_ALIGN_CSS, "parseDurationSeconds": parseDurationSeconds, "isShortDurationText": isShortDurationText, "createBlockShortVideoDefinition": createBlockShortVideoDefinition});
  });

  __define("src/ui/panel.js", function (__exports, __require) {
    /**
     * 「B站小工具」统一 Shadow DOM 设置面板（支持拖拽移动并记住右上角偏移位置）。
     * 全部用 createElement 构建并持有引用，刷新时原地更新值（不重建 DOM，不抢焦点）。
     * 位置存储在 ui.position = { right, top }（距视口右侧/顶部的像素距离），刷新及跨页面保持。
     */

    const DEFAULT_POSITION = { right: 14, top: 110 };
    const DRAG_THRESHOLD_PX = 4;

    /** 把右上角偏移位置夹在可视区域内（保证不被拖出屏幕）。 */
    function clampFloatingPos(p, viewport, size) {
      const vw = (viewport && Number.isFinite(viewport.width) && viewport.width > 0) ? viewport.width : 1280;
      const vh = (viewport && Number.isFinite(viewport.height) && viewport.height > 0) ? viewport.height : 800;
      const w = (size && Number.isFinite(size.width) && size.width > 0) ? size.width : 120;
      const h = (size && Number.isFinite(size.height) && size.height > 0) ? size.height : 32;
      const maxRight = Math.max(4, vw - w - 4);
      const maxTop = Math.max(4, vh - h - 4);
      const rawR = p && Number.isFinite(p.right) ? p.right : DEFAULT_POSITION.right;
      const rawT = p && Number.isFinite(p.top) ? p.top : DEFAULT_POSITION.top;
      return {
        right: Math.round(Math.min(maxRight, Math.max(4, rawR))),
        top: Math.round(Math.min(maxTop, Math.max(4, rawT))),
      };
    }

    function normalizePosition(raw) {
      if (!raw || typeof raw !== 'object') return { right: DEFAULT_POSITION.right, top: DEFAULT_POSITION.top };
      const r = Number(raw.right);
      const t = Number(raw.top);
      return {
        right: Number.isFinite(r) ? r : DEFAULT_POSITION.right,
        top: Number.isFinite(t) ? t : DEFAULT_POSITION.top,
      };
    }

    const PANEL_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .entry {
      padding: 6px 11px; border-radius: 999px; cursor: grab; user-select: none; touch-action: none;
      background: rgba(0, 174, 236, .92); color: #fff;
      font: 12px/1.4 system-ui, 'Microsoft YaHei', 'PingFang SC', sans-serif;
      box-shadow: 0 4px 14px rgba(0, 0, 0, .2); opacity: .72;
      display: flex; align-items: center; gap: 6px; transition: opacity .2s;
    }
    .entry:hover { opacity: 1; }
    .entry b { font-weight: 600; pointer-events: none; }
    .entry span { font-size: 11px; opacity: .9; pointer-events: none; }
    .entry.dragging { cursor: grabbing; opacity: 1; transition: none; }
    .box {
      --bg: #ffffff; --fg: #18191c; --sub: #61666d; --line: rgba(0,0,0,.12);
      --soft: rgba(0,0,0,.04); --hover: rgba(0,0,0,.07); --accent: #00aeec;
      width: 310px; font: 12px/1.55 system-ui, 'Microsoft YaHei', 'PingFang SC', sans-serif;
      color: var(--fg); background: var(--bg); border: 1px solid var(--line); border-radius: 10px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, .18); overflow: hidden; color-scheme: light;
    }
    .box.dark {
      --bg: #1e2026; --fg: #e7e9ee; --sub: #9aa4b2; --line: rgba(255,255,255,.14);
      --soft: rgba(255,255,255,.06); --hover: rgba(255,255,255,.12);
      box-shadow: 0 10px 28px rgba(0, 0, 0, .5); color-scheme: dark;
    }
    .hd { display: flex; align-items: center; gap: 6px; padding: 9px 11px; cursor: move; background: var(--soft); user-select: none; touch-action: none; }
    .hd.dragging { cursor: grabbing; }
    .fold { width: 10px; color: var(--sub); font-size: 10px; }
    .title { flex: 1; font-weight: 700; font-size: 13px; pointer-events: none; }
    .ver { color: var(--sub); font-size: 11px; pointer-events: none; }
    .sum { color: var(--accent); font-weight: 600; pointer-events: none; }
    .close { color: var(--sub); padding: 0 3px; cursor: pointer; font-size: 13px; }
    .close:hover { color: #ff7a7a; }
    .bd { padding: 6px 8px; max-height: 68vh; overflow-y: auto; }
    .mod { border: 1px solid var(--line); border-radius: 8px; margin-bottom: 7px; padding: 7px 8px; }
    .mod.off { opacity: .72; }
    .mod-hd { display: flex; align-items: flex-start; gap: 7px; cursor: pointer; }
    .mod-hd input { margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
    .mod-meta { flex: 1; }
    .mod-name { font-weight: 600; font-size: 12px; }
    .mod-desc { color: var(--sub); font-size: 11px; margin-top: 1px; line-height: 1.4; }
    .opts { margin-top: 6px; padding-top: 4px; border-top: 1px dashed var(--line); }
    .opt { display: grid; grid-template-columns: 15px 58px 1fr; gap: 0 6px; align-items: start; padding: 3px 2px; border-radius: 4px; cursor: pointer; }
    .opt:hover { background: var(--hover); }
    .opt input { margin: 2px 0 0; accent-color: var(--accent); cursor: pointer; }
    .opt .k { font-weight: 600; white-space: nowrap; }
    .opt .d { color: var(--sub); font-size: 11px; line-height: 1.4; }
    .num-row { display: flex; align-items: center; gap: 6px; padding: 4px 2px; flex-wrap: wrap; }
    .num-row .k { font-weight: 600; white-space: nowrap; }
    .num-row input { width: 64px; padding: 2px 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: var(--fg); font: inherit; }
    .num-row .unit { color: var(--sub); font-size: 11px; }
    .num-row .d { color: var(--sub); font-size: 11px; width: 100%; line-height: 1.4; }
    .acts { display: flex; gap: 6px; margin-top: 6px; flex-wrap: wrap; }
    .btn { flex: 1; min-width: 72px; padding: 4px 6px; text-align: center; border-radius: 5px; cursor: pointer; background: var(--soft); user-select: none; font-size: 11px; }
    .btn:hover { background: var(--hover); }
    .stat { margin-top: 6px; color: var(--sub); font-size: 11px; line-height: 1.4; }
    .ft { display: flex; gap: 6px; padding: 7px 9px 9px; border-top: 1px solid var(--line); }
    `;

    function createToolkitPanel(deps) {
      const env = deps.env;
      const registry = deps.registry;
      const store = deps.store;
      const doc = env.document;
      const win = env.window;

      let host = null;
      let shadow = null;
      let box = null;
      let entryBtn = null;
      let entryBadge = null;
      let sumEl = null;
      let bdEl = null;
      let foldEl = null;
      let closeBtn = null;
      let hdEl = null;
      let isOpen = false;
      let collapsedBody = false;
      let timer = null;

      let pos = { right: DEFAULT_POSITION.right, top: DEFAULT_POSITION.top };
      let suppressNextClick = false;
      let dragState = null;

      const moduleRefs = {};

      function el(tag, className, text) {
        const node = doc.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
      }

      function viewportSize() {
        return {
          width: win.innerWidth || 1280,
          height: win.innerHeight || 800,
        };
      }

      function currentBoxSize() {
        const w = host && typeof host.offsetWidth === 'number' && host.offsetWidth > 0 ? host.offsetWidth : (isOpen ? 310 : 120);
        const h = host && typeof host.offsetHeight === 'number' && host.offsetHeight > 0 ? host.offsetHeight : (isOpen ? 440 : 32);
        return { width: w, height: h };
      }

      /** 把逻辑位置 pos 夹取后应用到 CSS（不改动逻辑 pos，避免瞬时小视口污染记忆位置）。 */
      function applyPosition(saveLogicalPos) {
        if (!host) return;
        const c = clampFloatingPos(pos, viewportSize(), currentBoxSize());
        host.style.setProperty('position', 'fixed');
        host.style.setProperty('left', 'auto');
        host.style.setProperty('right', c.right + 'px');
        host.style.setProperty('top', c.top + 'px');
        if (saveLogicalPos) store.saveUi({ position: { right: pos.right, top: pos.top } });
      }

      function onResize() {
        if (!host) return;
        applyPosition(false);
      }

      function stopDragListeners() {
        if (typeof win.removeEventListener !== 'function') return;
        win.removeEventListener('pointermove', onPointerMove);
        win.removeEventListener('pointerup', onPointerUp);
        win.removeEventListener('pointercancel', onPointerCancel);
        win.removeEventListener('blur', onPointerCancel);
      }

      function onPointerMove(e) {
        if (!dragState) return;
        const dx = (e.clientX || 0) - dragState.startX;
        const dy = (e.clientY || 0) - dragState.startY;
        if (!dragState.moved && Math.abs(dx) < DRAG_THRESHOLD_PX && Math.abs(dy) < DRAG_THRESHOLD_PX) return;
        dragState.moved = true;
        // 鼠标向右移动 dx，距视口右边的距离 right 就减少 dx
        pos = {
          right: dragState.startRight - dx,
          top: dragState.startTop + dy,
        };
        applyPosition(false);
      }

      function finishDrag(cancelled) {
        if (!dragState) return;
        const moved = dragState.moved;
        const sourceEl = dragState.el;
        dragState = null;
        stopDragListeners();
        if (entryBtn && typeof entryBtn.classList !== 'undefined') entryBtn.classList.remove('dragging');
        if (hdEl && typeof hdEl.classList !== 'undefined') hdEl.classList.remove('dragging');
        if (moved) {
          suppressNextClick = true;
          if (!cancelled) {
            const vp = viewportSize();
            if (vp.width >= 320 && vp.height >= 240) {
              pos = clampFloatingPos(pos, vp, currentBoxSize());
            }
            applyPosition(true);
          }
        }
        if (sourceEl) { /* noop */ }
      }

      function onPointerUp(e) {
        finishDrag(false);
      }

      function onPointerCancel(e) {
        finishDrag(true);
      }

      function startDrag(e, targetEl, isHeader) {
        if (!host || dragState) return;
        if (e && typeof e.button === 'number' && e.button !== 0) return;
        if (isHeader && closeBtn && e && (e.target === closeBtn || (e.target && typeof e.target.closest === 'function' && e.target.closest('.close')))) return;
        if (e && typeof e.preventDefault === 'function') {
          try { e.preventDefault(); } catch (err) { /* 忽略 */ }
        }
        pos = clampFloatingPos(pos, viewportSize(), currentBoxSize());
        dragState = {
          startX: e.clientX || 0,
          startY: e.clientY || 0,
          startRight: pos.right,
          startTop: pos.top,
          moved: false,
          el: targetEl,
        };
        if (entryBtn) entryBtn.classList.toggle('dragging', !isHeader);
        if (hdEl) hdEl.classList.toggle('dragging', !!isHeader);
        if (typeof win.addEventListener === 'function') {
          win.addEventListener('pointermove', onPointerMove);
          win.addEventListener('pointerup', onPointerUp);
          win.addEventListener('pointercancel', onPointerCancel);
          win.addEventListener('blur', onPointerCancel);
        }
      }

      function consumeSuppressClick() {
        if (suppressNextClick) {
          suppressNextClick = false;
          return true;
        }
        return false;
      }

      function applyTheme() {
        if (!box) return;
        const dark = !!(win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches);
        box.classList.toggle('dark', dark);
      }

      function isShowEntry() {
        const ui = store.getUi();
        return ui.showEntry !== false;
      }

      function applyVisibility() {
        if (!box || !entryBtn) return;
        box.style.display = isOpen ? '' : 'none';
        entryBtn.style.display = !isOpen && isShowEntry() ? 'flex' : 'none';
        bdEl.style.display = collapsedBody ? 'none' : '';
      }

      function refresh() {
        if (!box || !host) return;
        if (host && doc.body && (host.isConnected === false || !host.parentNode)) {
          doc.body.appendChild(host);
        } else if (host && host.parentNode === doc.documentElement && doc.body) {
          // 从 <html> 游离节点纠正挂回 <body>，防止被页面解析器/Vue 清理
          doc.body.appendChild(host);
        }
        if (!host.parentNode) return;
        const items = registry.list();
        const onCount = items.filter(function (it) { return it.enabled; }).length;
        sumEl.textContent = onCount + '/' + items.length;
        entryBadge.textContent = onCount + '/' + items.length;
        box.classList.toggle('collapsed', collapsedBody);

        for (const item of items) {
          const ref = moduleRefs[item.id];
          if (!ref) continue;
          ref.cb.checked = item.enabled;
          ref.modBox.classList.toggle('off', !item.enabled);
          const hasControls = item.panel.toggles.length > 0 || (item.panel.numbers && item.panel.numbers.length > 0);
          ref.optWrap.style.display = item.enabled && hasControls ? '' : 'none';
          ref.statsEl.textContent = item.panel.statsText || '';
          ref.statsEl.style.display = item.panel.statsText ? '' : 'none';
          for (const t of item.panel.toggles) {
            const tcb = ref.optInputs[t.key];
            if (tcb) tcb.checked = t.value === true;
          }
          for (const n of (item.panel.numbers || [])) {
            const nInp = ref.numInputs[n.key];
            if (nInp && doc.activeElement !== nInp) {
              const nextVal = String(n.value);
              if (nInp.value !== nextVal) nInp.value = nextVal;
            }
          }
        }
        applyVisibility();
      }

      function buildModuleBlock(item) {
        const modBox = el('div', 'mod');
        const hd = el('label', 'mod-hd');
        const cb = el('input');
        cb.type = 'checkbox';
        cb.checked = item.enabled;
        cb.addEventListener('change', function () { registry.setEnabled(item.id, cb.checked); refresh(); });

        const meta = el('div', 'mod-meta');
        meta.appendChild(el('div', 'mod-name', item.name));
        meta.appendChild(el('div', 'mod-desc', item.description));
        hd.appendChild(cb);
        hd.appendChild(meta);
        modBox.appendChild(hd);

        const optWrap = el('div', 'opts');
        const optInputs = {};
        item.panel.toggles.forEach(function (t) {
          const lab = el('label', 'opt');
          const icb = el('input');
          icb.type = 'checkbox';
          icb.checked = t.value === true;
          icb.addEventListener('change', function () { registry.setOption(item.id, t.key, icb.checked); refresh(); });
          lab.appendChild(icb);
          lab.appendChild(el('span', 'k', t.label));
          lab.appendChild(el('span', 'd', t.desc));
          optWrap.appendChild(lab);
          optInputs[t.key] = icb;
        });

        const numInputs = {};
        (item.panel.numbers || []).forEach(function (n) {
          const row = el('div', 'num-row');
          row.appendChild(el('span', 'k', n.label));
          const inp = el('input');
          inp.type = 'number';
          if (n.min !== undefined) inp.setAttribute('min', String(n.min));
          if (n.max !== undefined) inp.setAttribute('max', String(n.max));
          if (n.step !== undefined) inp.setAttribute('step', String(n.step));
          inp.value = String(n.value);
          inp.setAttribute('data-opt-key', n.key);
          inp.addEventListener('change', function () {
            registry.setOption(item.id, n.key, Number(inp.value));
            const entry = registry.getEntry(item.id);
            if (entry && entry.options) inp.value = String(entry.options[n.key]);
            refresh();
          });
          row.appendChild(inp);
          if (n.unit) row.appendChild(el('span', 'unit', n.unit));
          if (n.desc) row.appendChild(el('div', 'd', n.desc));
          optWrap.appendChild(row);
          numInputs[n.key] = inp;
        });

        if (item.panel.actions && item.panel.actions.length) {
          const acts = el('div', 'acts');
          item.panel.actions.forEach(function (a) {
            const btn = el('div', 'btn', a.label);
            btn.addEventListener('click', function (e) {
              if (e && e.stopPropagation) e.stopPropagation();
              registry.runAction(item.id, a.id);
              refresh();
            });
            acts.appendChild(btn);
          });
          optWrap.appendChild(acts);
        }
        modBox.appendChild(optWrap);

        const statsEl = el('div', 'stat', item.panel.statsText || '');
        modBox.appendChild(statsEl);

        moduleRefs[item.id] = { modBox, cb, optWrap, optInputs, numInputs, statsEl };
        return modBox;
      }

      function build() {
        if (host || win.self !== win.top) return;
        const parent = doc.body || doc.documentElement;
        if (!parent) return;

        host = el('div');
        host.id = 'bili-toolkit-root';
        host.setAttribute('data-bili-toolkit-ui', '2.3.1');
        host.style.cssText = 'position:fixed;top:110px;right:14px;left:auto;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;width:auto;height:auto;';

        shadow = host.attachShadow({ mode: 'open' });
        const style = doc.createElement('style');
        style.textContent = PANEL_CSS;
        shadow.appendChild(style);

        // 悬浮入口小胶囊（点击打开；按住拖动移动位置）
        entryBtn = el('div', 'entry');
        entryBtn.title = '点击打开 B站小工具；按住可拖动位置';
        entryBtn.appendChild(el('b', '', 'B站小工具'));
        entryBadge = el('span', '', '3/3');
        entryBtn.appendChild(entryBadge);
        entryBtn.addEventListener('pointerdown', function (e) { startDrag(e, entryBtn, false); });
        entryBtn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          if (consumeSuppressClick()) return;
          isOpen = true;
          applyVisibility();
          applyPosition(false);
          refresh();
        });
        shadow.appendChild(entryBtn);

        // 设置面板主体
        box = el('div', 'box');
        const hd = el('div', 'hd');
        hdEl = hd;
        const fold = el('span', 'fold', '▾');
        foldEl = fold;
        const title = el('span', 'title', 'B站小工具');
        const ver = el('span', 'ver', 'v2.3.1');
        sumEl = el('span', 'sum', '');
        const cbClose = el('span', 'close', '✕');
        closeBtn = cbClose;
        closeBtn.title = '收起面板（小胶囊可随时唤出）';

        hd.title = '按住标题栏可拖动位置；点击折叠/展开';
        hd.appendChild(fold);
        hd.appendChild(title);
        hd.appendChild(ver);
        hd.appendChild(sumEl);
        hd.appendChild(closeBtn);
        box.appendChild(hd);

        hd.addEventListener('pointerdown', function (e) { startDrag(e, hd, true); });
        hd.addEventListener('click', function (e) {
          if (consumeSuppressClick()) return;
          if (e && e.target === closeBtn) return;
          collapsedBody = !collapsedBody;
          fold.textContent = collapsedBody ? '▸' : '▾';
          applyVisibility();
          applyPosition(false);
        });
        closeBtn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          if (suppressNextClick) return;
          isOpen = false;
          applyVisibility();
          applyPosition(false);
        });

        bdEl = el('div', 'bd');
        registry.list().forEach(function (item) { bdEl.appendChild(buildModuleBlock(item)); });
        box.appendChild(bdEl);

        const ft = el('div', 'ft');
        const resetBtn = el('div', 'btn', '恢复默认配置');
        resetBtn.title = '恢复两个模块默认开关与选项（位置保持不动）';
        resetBtn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          registry.resetAll();
          refresh();
        });
        const hideBtn = el('div', 'btn', '隐藏悬浮入口');
        hideBtn.title = '隐藏后可在控制台输入 __biliTools.panel() 或 B站小工具.panel() 重新打开';
        hideBtn.addEventListener('click', function (e) {
          if (e && e.stopPropagation) e.stopPropagation();
          store.saveUi({ showEntry: false });
          isOpen = false;
          applyVisibility();
          applyPosition(false);
        });
        ft.appendChild(resetBtn);
        ft.appendChild(hideBtn);
        box.appendChild(ft);

        shadow.appendChild(box);
        applyTheme();

        const savedUi = store.getUi() || {};
        pos = normalizePosition(savedUi.position);
        parent.appendChild(host);
        applyPosition(false);
        refresh();
      }

      return {
        init() {
          let pollTimer = null;
          let bodyListenerAttached = false;
          const ensureBuilt = () => {
            if (host && host.parentNode) return true;
            if (!doc.body) return false;
            if (!host) build();
            if (host && !host.parentNode) doc.body.appendChild(host);
            applyPosition(false);
            refresh();
            return !!(host && host.parentNode);
          };

          if (!ensureBuilt()) {
            if (typeof doc.addEventListener === 'function' && !bodyListenerAttached) {
              bodyListenerAttached = true;
              const onReady = function () { ensureBuilt(); };
              if (env.nativeAdd) env.nativeAdd.call(doc, 'DOMContentLoaded', onReady, { once: true });
              else doc.addEventListener('DOMContentLoaded', onReady, { once: true });
            }
            const setT = env.setInterval || win.setInterval;
            if (typeof setT === 'function') {
              pollTimer = setT(function () {
                if (ensureBuilt() && pollTimer !== null && env.clearInterval) { env.clearInterval(pollTimer); pollTimer = null; }
              }, 150);
            }
          }

          registry.onChange(function () { refresh(); });
          if (win.matchMedia) {
            const mq = win.matchMedia('(prefers-color-scheme: dark)');
            if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', applyTheme);
          }
          if (typeof win.addEventListener === 'function') {
            win.addEventListener('resize', onResize);
          }
          const setI = env.setInterval || win.setInterval;
          if (typeof setI === 'function') {
            timer = setI(function () { ensureBuilt(); refresh(); }, 1500);
          }
        },
        open() {
          if (!host && doc.body) build();
          if (host && doc.body && !host.parentNode) doc.body.appendChild(host);
          if (!host) return null;
          if (!isShowEntry()) store.saveUi({ showEntry: true });
          isOpen = true;
          collapsedBody = false;
          if (foldEl) foldEl.textContent = '▾';
          refresh();
          applyPosition(false);
          return host;
        },
        close() {
          isOpen = false;
          applyVisibility();
          applyPosition(false);
        },
        getPosition() { return { right: pos.right, top: pos.top }; },
        refresh,
        get host() { return host; },
        get isOpen() { return isOpen; },
      };
    }

    Object.assign(__exports, {"DEFAULT_POSITION": DEFAULT_POSITION, "DRAG_THRESHOLD_PX": DRAG_THRESHOLD_PX, "clampFloatingPos": clampFloatingPos, "normalizePosition": normalizePosition, "createToolkitPanel": createToolkitPanel});
  });

  __define("src/main.js", function (__exports, __require) {
    const { createStore } = __require("src/core/store.js");
    const { createModuleRegistry } = __require("src/core/registry.js");
    const { createShortcutBlockerDefinition } = __require("src/modules/shortcut-blocker.js");
    const { createBlockPromotedDefinition, isHomepageLocation, isVideoDetailLocation } = __require("src/modules/block-promoted.js");
    const { createBlockShortVideoDefinition } = __require("src/modules/block-short-video.js");
    const { createToolkitPanel } = __require("src/ui/panel.js");

    const TOOLKIT_VERSION = "2.3.1";

    /**
     * 组装 B站小工具：core store/registry + 各功能模块 + 设置面板 + 控制台 API。
     * env 可注入（便于测试）；浏览器内由文件底部自动构造。
     */
    function bootToolkit(env) {
      const win = env.window;
      const doc = env.document;
      const isFrame = win.self !== win.top;

      const store = createStore(env.localStorage);
      const registry = createModuleRegistry(env, store);

      registry.register(createShortcutBlockerDefinition());
      registry.register(createBlockPromotedDefinition());
      registry.register(createBlockShortVideoDefinition());
      registry.startAll();

      const panel = isFrame ? null : createToolkitPanel({ env, registry, store });
      if (panel) panel.init();

      function markRoot() {
        try {
          const root = doc.documentElement;
          if (!root) return;
          const mods = registry.list().map(function (m) { return m.id + ':' + (m.enabled ? '1' : '0'); }).join(',');
          root.setAttribute('data-bili-toolkit', TOOLKIT_VERSION);
          root.setAttribute('data-bili-toolkit-modules', mods);
        } catch (e) { /* 忽略 */ }
      }
      registry.onChange(function () { markRoot(); });
      markRoot();

      const shortcut = registry.getInstance('shortcut-blocker');
      const promoted = registry.getInstance('block-promoted');
      const shortVideo = registry.getInstance('block-short-video');

      const api = {
        name: 'B站小工具',
        version: TOOLKIT_VERSION,
        modules: function () { return registry.list(); },
        enable: function (id) { return registry.setEnabled(id, true); },
        disable: function (id) { return registry.setEnabled(id, false); },
        toggle: function (id) {
          const entry = registry.getEntry(id);
          if (!entry) return false;
          return registry.setEnabled(id, !entry.enabled);
        },
        setOption: function (id, key, val) { return registry.setOption(id, key, val); },
        runAction: function (id, actionId) { return registry.runAction(id, actionId); },
        panel: function () { return panel ? panel.open() : null; },
        closePanel: function () { if (panel) panel.close(); },
        reset: function () { registry.resetAll(); },
        isHomepage: function () { return isHomepageLocation(env.location); },
        isVideoDetail: function () { return isVideoDetailLocation(env.location); },
        promoted: {
          stats: function () { return promoted.getStats(); },
          scan: function () { return promoted.scanNow(); },
          unhideAll: function () { registry.setEnabled('block-promoted', false); },
        },
        shortVideo: {
          stats: function () { return shortVideo.getStats(); },
          scan: function () { return shortVideo.scanNow(); },
        },
        keys: {
          get state() { return shortcut.state; },
          stats: shortcut.stats,
          diag: function () { return shortcut.diag(); },
          probe: function (key) { return shortcut.probe(key); },
          set: function (group, on) { return shortcut.setGroup(group, on); },
          reset: function () { return shortcut.reset(); },
        },
      };

      // 兼容旧版控制台习惯：没有检测到旧脚本运行时，把 __qwerg 桥接到新快捷键模块
      const oldQwerg = win.__qwerg;
      if (!oldQwerg) {
        const legacy = {
          get version() { return TOOLKIT_VERSION; },
          inFrame: isFrame,
          get state() { return shortcut.state; },
          get stats() { return shortcut.stats; },
          panel: api.panel,
          toast: function () { console.log('[B站小工具] 快捷键拦截已就绪，详情运行 __qwerg.diag()'); },
          reset: api.keys.reset,
          diag: api.keys.diag,
          probe: api.keys.probe,
          set: api.keys.set,
        };
        win.__qwerg = legacy;
      } else {
        console.warn('[B站小工具] 检测到旧版脚本「B站快捷键禁用」也在页面运行（window.__qwerg），建议在篡改猴中停用旧脚本，避免重复拦截。');
      }

      win.__biliTools = api;
      win['B站小工具'] = api;
      console.log('[B站小工具] v' + TOOLKIT_VERSION + ' 已就绪' + (isFrame ? '（iframe：仅启用快捷键模块）' : '（快捷键防误触、推广视频屏蔽、短视频屏蔽）') + '；点击右侧「B站小工具」小胶囊或控制台输入 __biliTools.panel() 打开设置');
      return { api, registry, store, panel, shortcut, promoted, shortVideo };
    }

    if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__biliToolkitBooted) {
      window.__biliToolkitBooted = true;
      const autoEnv = {
        window,
        document,
        localStorage: (function () { try { return window.localStorage; } catch (e) { return null; } })(),
        location: window.location,
        nativeAdd: EventTarget.prototype.addEventListener,
        setTimeout: window.setTimeout ? window.setTimeout.bind(window) : null,
        setInterval: window.setInterval ? window.setInterval.bind(window) : null,
        clearInterval: window.clearInterval ? window.clearInterval.bind(window) : null,
        MutationObserver: window.MutationObserver,
      };
      bootToolkit(autoEnv);
    }

    Object.assign(__exports, {"TOOLKIT_VERSION": TOOLKIT_VERSION, "bootToolkit": bootToolkit});
  });

  __require("src/main.js");
})();
