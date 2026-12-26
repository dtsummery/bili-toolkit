import test from "node:test";
import assert from "node:assert/strict";
import { groupOfKey, shouldBlockKey, blockReasonFor, createShortcutBlockerDefinition } from "../src/modules/shortcut-blocker.js";
import { bootToolkit } from "../src/main.js";
import { createMockEnv } from "./helpers.mjs";

const ALL_ON = { letters: true, digits: true, symbols: true, space: true, enter: true, media: true };

test("快捷键归类：字母/数字/符号/空格/回车/媒体键与白名单放行", () => {
  assert.equal(groupOfKey({ key: "q", code: "KeyQ" }), "letters");
  assert.equal(groupOfKey({ key: "!", code: "Digit1" }), "digits");
  assert.equal(groupOfKey({ key: "[", code: "BracketLeft" }), "symbols");
  assert.equal(groupOfKey({ key: " ", code: "Space" }), "space");
  assert.equal(groupOfKey({ key: "Enter", code: "NumpadEnter" }), "enter");
  assert.equal(groupOfKey({ key: "MediaPlayPause", code: "" }), "media");
  assert.equal(groupOfKey({ key: "ArrowLeft", code: "ArrowLeft" }), null);

  assert.equal(shouldBlockKey({ key: 'q', code: 'KeyQ' }, ALL_ON), true);
  for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape', 'Tab', 'F5', 'F12']) {
    assert.equal(shouldBlockKey({ key: k, code: k }, ALL_ON), false, k + ' should pass');
  }
});

test("放行条件：输入框、可编辑区、输入法、Ctrl/Alt/Meta 组合键", () => {
  const input = { nodeType: 1, tagName: 'INPUT', isContentEditable: false, closest: () => null };
  const editable = { nodeType: 1, tagName: 'DIV', isContentEditable: true, closest: () => null };
  const ceWrap = { nodeType: 1, tagName: 'DIV', isContentEditable: false, closest: (s) => (s.includes('contenteditable') ? ceWrap : null) };
  for (const node of [input, editable, ceWrap]) {
    assert.equal(shouldBlockKey({ key: 'q', code: 'KeyQ', composedPath: () => [node] }, ALL_ON), false);
  }
  assert.equal(shouldBlockKey({ key: 'q', code: 'KeyQ', ctrlKey: true }, ALL_ON), false);
  assert.equal(shouldBlockKey({ key: 'q', code: 'KeyQ', altKey: true }, ALL_ON), false);
  assert.equal(shouldBlockKey({ key: 'q', code: 'KeyQ', metaKey: true }, ALL_ON), false);
  assert.equal(shouldBlockKey({ key: 'q', code: 'KeyQ', isComposing: true }, ALL_ON), false);
  assert.equal(shouldBlockKey({ key: 'Process', code: 'KeyQ', keyCode: 229 }, ALL_ON), false);
});

test("快捷键模块双层拦截与模块/分类开关即时生效", () => {
  const env = createMockEnv();
  const t = bootToolkit(env);
  let pageBubbleCount = 0;
  let pageCapCount = 0;
  env.window.addEventListener('keydown', () => { pageBubbleCount++; });
  env.window.addEventListener('keydown', () => { pageCapCount++; }, true);

  const e1 = env.fireKey('keydown', { key: 'q', code: 'KeyQ' });
  assert.equal(e1.defaultPrevented, true);
  assert.equal(pageBubbleCount, 0);
  assert.equal(pageCapCount, 0);
  assert.equal(t.shortcut.stats.blocked, 1);

  // 单独验证第二层：直接调用被包装的站方 handler，绕过第 1 层捕获截停，站方 handler 仍被短路
  const wrappedHandlers = env.window.listeners.filter(r => r.type === 'keydown' && r.capture);
  assert.ok(wrappedHandlers.length >= 2, 'page handler wrapped alongside guard');
  const beforeShort = t.shortcut.stats.hardenHits;
  for (const rec of wrappedHandlers) {
    if (rec.listener !== undefined) {
      // 调用非 guard 的包装监听器（guard 本身不走 addEventListener 包装）
      const fakeEvt = { key: 'q', code: 'KeyQ', ctrlKey: false, altKey: false, metaKey: false, target: null, preventDefault() {}, stopImmediatePropagation() {}, stopPropagation() {} };
      rec.listener(fakeEvt);
    }
  }
  assert.ok(t.shortcut.stats.hardenHits > beforeShort, 'harden layer short-circuited page handler');
  assert.equal(pageCapCount, 0);

  // 方向键放行
  const eArrow = env.fireKey('keydown', { key: 'ArrowLeft', code: 'ArrowLeft' });
  assert.equal(eArrow.defaultPrevented, false);
  assert.equal(pageCapCount, 1);

  // 关闭整个快捷键模块 -> 立即完全放行（含站方 handler）
  assert.equal(t.api.disable('shortcut-blocker'), true);
  const eDisabled = env.fireKey('keydown', { key: 'q', code: 'KeyQ' });
  assert.equal(eDisabled.defaultPrevented, false);
  assert.ok(pageBubbleCount >= 1, 'page bubble handler receives key when module disabled');

  // 重新开启模块（关闭期间注册的站方 handler 也一并受管）
  let latePageCount = 0;
  env.window.addEventListener('keydown', () => { latePageCount++; });
  t.api.enable('shortcut-blocker');
  env.fireKey('keydown', { key: 'q', code: 'KeyQ' });
  assert.equal(latePageCount, 0);

  // 仅关闭字母类，保留空格拦截
  t.api.setOption('shortcut-blocker', 'letters', false);
  assert.equal(env.fireKey('keydown', { key: 'q', code: 'KeyQ' }).defaultPrevented, false);
  assert.equal(env.fireKey('keydown', { key: ' ', code: 'Space' }).defaultPrevented, true);

  // 持久化验证
  const saved = JSON.parse(env.localStorage.getItem('bili-toolkit:config:v1'));
  assert.equal(saved.modules['shortcut-blocker'].options.letters, false);
  assert.equal(saved.modules['shortcut-blocker'].options.space, true);
});

test("iframe 内快捷键模块照常拦截，旧配置迁移与 __qwerg 兼容接口可用", () => {
  const env = createMockEnv({
    isFrame: true,
    location: { hostname: 'player.bilibili.com', pathname: '/player.html', href: 'https://player.bilibili.com/player.html' },
    storageSeed: { 'qwerg-disabled-v3': { letters: false, space: true } },
  });
  const t = bootToolkit(env);
  assert.equal(t.shortcut.state.letters, false, 'legacy letters:false migrated');
  assert.equal(t.shortcut.state.space, true, 'legacy space:true migrated');
  assert.equal(env.fireKey('keydown', { key: 'q', code: 'KeyQ' }).defaultPrevented, false);
  assert.equal(env.fireKey('keydown', { key: ' ', code: 'Space' }).defaultPrevented, true);
  assert.equal(t.panel, null, 'iframe 内不创建设置面板');
  assert.ok(env.window.__qwerg, '__qwerg compat object exposed');
  assert.equal(typeof env.window.__qwerg.diag, 'function');
  const probe = env.window.__qwerg.probe('w');
  assert.equal(probe.归类, 'letters');
});
