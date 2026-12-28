import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { build } from "../scripts/build.mjs";
import { createMockEnv } from "./helpers.mjs";
import { TOOLKIT_VERSION } from "../src/main.js";
import fs from "node:fs";

test("打包产物元信息与无残留 import/export", () => {
  const r = build();
  assert.ok(r.code.includes('// @name         B站小工具'));
  const metaVer = (r.code.match(/\/\/ @version\s+(\S+)/) || [])[1];
  assert.equal(metaVer, TOOLKIT_VERSION, 'metadata @version 与 TOOLKIT_VERSION 保持一致');
  assert.ok(r.code.includes('// @grant        none'));
  assert.ok(r.code.includes('// @run-at       document-start'));
  assert.ok(!r.code.includes('// @noframes'), '不能禁止 iframe 注入，否则播放器快捷键漏拦');
  const leftover = r.code.split('\n').filter(l => /^\s*(import|export)\b/.test(l));
  assert.deepEqual(leftover, [], 'bundle 内不应残留 ESM 静态声明');
});

test("打包后的 .user.js 在模拟浏览器沙箱中端到端启动并工作", () => {
  const { code } = build({ write: false });
  const env = createMockEnv();
  const logs = [];
  function FakeEventTarget() {}
  FakeEventTarget.prototype.addEventListener = function (type, listener, options) { this._add(type, listener, options); };

  const sandbox = {
    window: env.window,
    document: env.document,
    localStorage: env.localStorage,
    EventTarget: FakeEventTarget,
    console: { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push('WARN ' + a.join(' ')), error: (...a) => logs.push('ERR ' + a.join(' ')), table: () => {} },
    URL,
    Response,
    Headers,
    setTimeout: env.window.setTimeout,
    setInterval: env.window.setInterval,
    clearInterval: env.window.clearInterval,
    clearTimeout: env.window.clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'bili-toolkit.user.js' });

  const api = env.window.__biliTools;
  assert.ok(api, '__biliTools API exposed');
  assert.equal(env.window['B站小工具'], api, '中文全局名也可用');
  assert.equal(api.version, TOOLKIT_VERSION);
  assert.equal(env.window.__biliToolkitBooted, true);
  const mods = api.modules();
  assert.equal(mods.length, 3);
  assert.ok(mods.filter(m => m.id !== 'block-short-video').every(m => m.enabled), '快捷键与推广模块默认开启');
  assert.equal(mods.find(m => m.id === 'block-short-video').enabled, false, '短视频屏蔽默认关闭，避免误隐藏');
  assert.equal(api.enable('block-short-video'), true);
  assert.equal(api.shortVideo.stats().enabled, true);
  assert.equal(api.disable('block-short-video'), true);
  assert.equal(api.isHomepage(), true);

  // 面板可通过 API 打开（Shadow DOM 挂在 body 下）
  const host = api.panel();
  assert.ok(host);
  assert.equal(host.parentNode, env.document.body);
  assert.ok(host.shadowRoot, 'Shadow DOM 已创建');

  // 快捷键拦截生效
  const eQ = env.fireKey('keydown', { key: 'q', code: 'KeyQ' });
  assert.equal(eQ.defaultPrevented, true);
  assert.equal(api.keys.stats.blocked, 1);

  // 通过 API 关闭快捷键模块后立刻放行
  api.disable('shortcut-blocker');
  assert.equal(env.fireKey('keydown', { key: 'q', code: 'KeyQ' }).defaultPrevented, false);
  api.enable('shortcut-blocker');
  assert.equal(env.fireKey('keydown', { key: 'q', code: 'KeyQ' }).defaultPrevented, true);

  // 兼容旧控制台入口
  assert.ok(env.window.__qwerg);
  assert.equal(env.window.__qwerg.probe('r').归类, 'letters');
  assert.equal(env.document.documentElement.getAttribute('data-bili-toolkit'), TOOLKIT_VERSION);
  assert.ok(logs.some(l => l.includes('B站小工具')));
});
