import test from "node:test";
import assert from "node:assert/strict";
import { clampFloatingPos, DEFAULT_POSITION } from "../src/ui/panel.js";
import { bootToolkit } from "../src/main.js";
import { createMockEnv } from "./helpers.mjs";

test("clampFloatingPos 边界夹取", () => {
  assert.deepEqual(clampFloatingPos({ right: -50, top: -10 }, { width: 1440, height: 900 }, { width: 120, height: 32 }), { right: 4, top: 4 });
  assert.deepEqual(clampFloatingPos({ right: 99999, top: 99999 }, { width: 1440, height: 900 }, { width: 120, height: 32 }), { right: 1440 - 120 - 4, top: 900 - 32 - 4 });
  assert.deepEqual(clampFloatingPos({ right: 200, top: 300 }, { width: 1440, height: 900 }, { width: 310, height: 440 }), { right: 200, top: 300 });
});

test("默认右上角位置应用到 CSS，未拖动前不污染存储", () => {
  const env = createMockEnv();
  const t = bootToolkit(env);
  const host = env.document.getElementById ? null : t.panel.host;
  assert.ok(host);
  assert.equal(host.style.getPropertyValue("right"), "14px");
  assert.equal(host.style.getPropertyValue("top"), "110px");
  assert.equal(host.style.getPropertyValue("position"), "fixed");
  assert.deepEqual(t.panel.getPosition(), { right: 14, top: 110 });
  const raw = env.localStorage.getItem('bili-toolkit:config:v1');
  if (raw) { const saved = JSON.parse(raw); assert.ok(!saved.ui || saved.ui.position === undefined); }
});

test("小胶囊可拖动：点击与拖拽区分、位置按右上角偏移记忆并在下次打开保持", () => {
  const env = createMockEnv();
  const t = bootToolkit(env);
  const host = t.panel.host;
  const shadow = host.shadowRoot;
  const entryBtn = shadow.querySelector('.entry');
  assert.ok(entryBtn);

  // 1. 先纯点击（无位移） -> 打开面板
  env.firePointer(entryBtn, 'pointerdown', { clientX: 1300, clientY: 120, target: entryBtn });
  env.firePointer(env.window, 'pointerup', { clientX: 1300, clientY: 120, target: entryBtn });
  env.clickEl(entryBtn);
  assert.equal(t.panel.isOpen, true, 'clean click opens panel');
  t.api.closePanel();
  assert.equal(t.panel.isOpen, false);

  // 2. 拖动小胶囊：鼠标向左 200px（right 增加 200）、向下 130px（top 增加 130）
  env.firePointer(entryBtn, 'pointerdown', { clientX: 1300, clientY: 120, target: entryBtn });
  env.firePointer(env.window, 'pointermove', { clientX: 1298, clientY: 122, target: entryBtn });
  // 阈值内移动不应立即触发移动
  assert.equal(host.style.getPropertyValue("right"), "14px", "within threshold stays put");
  env.firePointer(env.window, 'pointermove', { clientX: 1100, clientY: 250, target: entryBtn });
  assert.equal(host.style.getPropertyValue("right"), "214px");
  assert.equal(host.style.getPropertyValue("top"), "240px");
  env.firePointer(env.window, 'pointerup', { clientX: 1100, clientY: 250, target: entryBtn });
  // 拖拽结束后浏览器触发 click，应被吞掉不弹面板
  env.clickEl(entryBtn);
  assert.equal(t.panel.isOpen, false, 'drag release click suppressed (panel stays closed)');

  const saved = JSON.parse(env.localStorage.getItem('bili-toolkit:config:v1'));
  assert.deepEqual(saved.ui.position, { right: 214, top: 240 });

  // 3. 模拟刷新 / 新页面：共享同一个 localStorage，位置自动恢复
  const env2 = createMockEnv();
  env2.localStorage.setItem('bili-toolkit:config:v1', env.localStorage.getItem('bili-toolkit:config:v1'));
  const t2 = bootToolkit(env2);
  assert.equal(t2.panel.host.style.getPropertyValue("right"), "214px");
  assert.equal(t2.panel.host.style.getPropertyValue("top"), "240px");
  assert.deepEqual(t2.panel.getPosition(), { right: 214, top: 240 });
});

test("展开面板后拖动标题栏也能移动并保持打开/不折叠，关闭按钮不可用来拖动", () => {
  const env = createMockEnv();
  const t = bootToolkit(env);
  const host = t.panel.host;
  const shadow = host.shadowRoot;
  t.api.panel();
  assert.equal(t.panel.isOpen, true);
  const hd = shadow.querySelector('.hd');
  const title = hd.querySelector('.title') || hd.children.find(c => c.className === 'title');
  const closeBtn = hd.querySelector('.close') || hd.children.find(c => c.className === 'close');

  // 按住标题文字拖动：向右 80、向上 30
  env.firePointer(hd, 'pointerdown', { clientX: 1300, clientY: 120, target: title });
  env.firePointer(env.window, 'pointermove', { clientX: 1380, clientY: 90, target: title });
  env.firePointer(env.window, 'pointerup', { clientX: 1380, clientY: 90, target: title });
  // right=14 向右移 80 -> 目标 right=-66，被边界夹取到最小 4px；top=110-30=80
  assert.equal(host.style.getPropertyValue("right"), "4px");
  assert.equal(t.panel.isOpen, true, 'panel stays open after drag');
  const savedAfterDrag = JSON.parse(env.localStorage.getItem('bili-toolkit:config:v1'));
  assert.deepEqual(savedAfterDrag.ui.position.right, 4);

  // 在 closeBtn 上按下并移动不应触发拖动
  const beforeRight = host.style.getPropertyValue('right');
  env.firePointer(hd, 'pointerdown', { clientX: 100, clientY: 100, target: closeBtn });
  env.firePointer(env.window, 'pointermove', { clientX: 300, clientY: 300, target: closeBtn });
  env.firePointer(env.window, 'pointerup', { clientX: 300, clientY: 300, target: closeBtn });
  assert.equal(host.style.getPropertyValue('right'), beforeRight, 'no drag from close button');

  // 拖拽标题栏后 click 不应触发折叠
  const bd = hd.parentNode ? hd.parentNode.children.find(c => c.className === 'bd') : null;
  assert.ok(bd);
  assert.notEqual(bd.style.getPropertyValue('display'), 'none');
  assert.notEqual(bd.style.display, 'none');

  // 再向左下拖动一次：dx=-60 (right +60)、dy=+50 (top +50)，验证未触发 clamp 时的精确偏移
  const curRight = parseInt(host.style.getPropertyValue('right'), 10);
  const curTop = parseInt(host.style.getPropertyValue('top'), 10);
  env.firePointer(hd, 'pointerdown', { clientX: 500, clientY: 300, target: title });
  env.firePointer(env.window, 'pointermove', { clientX: 440, clientY: 350, target: title });
  env.firePointer(env.window, 'pointerup', { clientX: 440, clientY: 350, target: title });
  assert.equal(host.style.getPropertyValue("right"), (curRight + 60) + "px");
  assert.equal(host.style.getPropertyValue("top"), (curTop + 50) + "px");
});

test("document-start 时 body 未创建：等 body 出现后挂载，被框架移除后自愈挂回", () => {
  const env = createMockEnv();
  // 模拟 document-start：暂存 body，让文档暂时没有 body
  const realBody = env.document.body;
  env.document.body = null;
  const t = bootToolkit(env);
  assert.equal(t.panel.host, null, 'body 未出现前不建面板');
  // body 出现
  env.document.body = realBody;
  env.runIntervals();
  const host = t.panel.host;
  assert.ok(host, 'body 出现后自动创建面板');
  assert.equal(host.parentNode, realBody, '面板挂在 body 下');
  // 模拟框架移除了面板节点
  realBody.removeChild(host);
  assert.equal(host.parentNode, null);
  env.runIntervals();
  assert.equal(host.parentNode, realBody, '被移除后自愈挂回 body');
});

test("初始挂载时视口瞬态偏小：视觉可临时收窄但不覆盖 localStorage 里记住的目标位置", () => {
  const env1 = createMockEnv();
  const t1 = bootToolkit(env1);
  const entry = t1.panel.host.shadowRoot.querySelector('.entry');
  env1.firePointer(entry, 'pointerdown', { clientX: 1300, clientY: 120 });
  env1.firePointer(env1.window, 'pointermove', { clientX: 1100, clientY: 250 });
  env1.firePointer(env1.window, 'pointerup', { clientX: 1100, clientY: 250 });
  const savedStr = env1.localStorage.getItem('bili-toolkit:config:v1');
  assert.deepEqual(JSON.parse(savedStr).ui.position, { right: 214, top: 240 });

  // 模拟刷新瞬间 innerHeight 只有 280 的小视口
  const env2 = createMockEnv({ viewport: { width: 1440, height: 280 } });
  env2.localStorage.setItem('bili-toolkit:config:v1', savedStr);
  const t2 = bootToolkit(env2);
  assert.equal(JSON.parse(env2.localStorage.getItem('bili-toolkit:config:v1')).ui.position.top, 240, 'localStorage 目标位置未被覆盖');
  assert.ok(t2.panel.host.style.getPropertyValue('top') !== '110px');
  // 视口恢复正常后重新 apply，回到记住的位置
  env2.window.innerHeight = 900;
  t2.panel.refresh();
  t2.panel.open();
  t2.api.closePanel();
  // 打开再关闭过程中逻辑 pos 仍是 240，窗口 resize 触发视觉应用
  env2.window.listeners.filter(l => l.type === 'resize').forEach(l => l.listener());
  assert.equal(t2.panel.host.style.getPropertyValue("top"), "240px");
});
