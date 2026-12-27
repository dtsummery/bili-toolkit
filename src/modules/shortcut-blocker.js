/**
 * 模块：快捷键防误触（完整保留自 v1.5.0「B站快捷键禁用」）
 * 双层拦截：1) window/document 捕获阶段截停；2) 包装 addEventListener 短路站方 handler。
 * 放行：方向键、Esc、Tab、F1-F12、修饰键、Ctrl/Alt/Meta 组合键、输入法组合中、输入框/可编辑区。
 */

export const SHORTCUT_VERSION_COMPAT = "2.2.0";

export const SHORTCUT_GROUPS = [
  { id: "letters", label: "字母", desc: "Q 点赞 · W 投币 · E 收藏 · R 三连 · G 关注 · F 全屏 · M 静音 · D 弹幕" },
  { id: "digits", label: "数字", desc: "Shift+1/2/3… 倍速" },
  { id: "symbols", label: "符号", desc: "[ ] 多P 上/下一个" },
  { id: "space", label: "空格", desc: "播放 / 暂停" },
  { id: "enter", label: "回车", desc: "发弹幕（输入框内仍可正常回车）" },
  { id: "media", label: "媒体键", desc: "键盘上的 play/pause 等" },
];

export const PASS_KEYS = {};
[
  "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
  "Escape", "Esc",
  "Tab",
  "Control", "Alt", "Shift", "Meta", "CapsLock", "ContextMenu",
  "Home", "End", "PageUp", "PageDown", "Insert", "Delete",
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
].forEach(function (k) { PASS_KEYS[k] = 1; });

const PAGE_KEY_EVENTS = { keydown: 1, keyup: 1, keypress: 1 };

export function isTypingEvent(e) {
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

export function groupOfKey(e) {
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
export function blockReasonFor(e, groups) {
  const group = groupOfKey(e);
  if (!group) return { block: false, group: null, reason: "非受管按键" };
  if (isTypingEvent(e)) return { block: false, group, reason: "焦点在输入框" };
  if (e.isComposing || e.keyCode === 229) return { block: false, group, reason: "输入法组合中" };
  if (e.ctrlKey || e.metaKey || e.altKey) return { block: false, group, reason: "组合键放行" };
  if (PASS_KEYS[e.key]) return { block: false, group, reason: "白名单放行" };
  if (groups && groups[group] === true) return { block: true, group, reason: "已拦截" };
  return { block: false, group, reason: "该类别未启用" };
}

export function shouldBlockKey(e, groups) {
  return blockReasonFor(e, groups).block;
}

export function swallowEvent(e) {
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

export function createShortcutBlockerDefinition() {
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
