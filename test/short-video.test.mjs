import test from "node:test";
import assert from "node:assert/strict";
import { parseDurationSeconds, isShortDurationText, SHORT_HIDDEN_ATTR, SHORT_GRID_ALIGN_CSS, SHORT_STYLE_ID } from '../src/modules/block-short-video.js';
import { STORE_KEY } from '../src/core/store.js';
import { bootToolkit } from '../src/main.js';
import { createMockEnv } from './helpers.mjs';

function el(doc, tag, cls, text = '') {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  n.textContent = text;
  return n;
}

function makeHomeCard(doc, { durText = '10:00', title = '普通标题', badge = '' } = {}) {
  const outer = el(doc, 'div', 'feed-card');
  const card = el(doc, 'div', 'bili-video-card');
  const stats = el(doc, 'div', 'bili-video-card__stats');
  if (durText !== null) stats.appendChild(el(doc, 'span', 'bili-video-card__stats__duration', durText));
  card.appendChild(stats);
  card.appendChild(el(doc, 'h3', 'bili-video-card__info--tit', title));
  if (badge) card.appendChild(el(doc, 'span', 'tag', badge));
  outer.appendChild(card);
  return { outer, card };
}

function makeDetailCard(doc, cls, durText) {
  const card = el(doc, 'div', cls);
  const pic = el(doc, 'div', 'pic');
  if (durText !== null) pic.appendChild(el(doc, 'span', 'duration', durText));
  card.appendChild(pic);
  return card;
}

const isShortMarked = n => n.getAttribute(SHORT_HIDDEN_ATTR) === '1';

test('时长解析与边界判定：mm:ss / h:mm:ss / 00:00 占位 / 非时长文本', () => {
  assert.equal(parseDurationSeconds('03:33'), 213);
  assert.equal(parseDurationSeconds(' 00:22 '), 22);
  assert.equal(parseDurationSeconds('1:02:03'), 3723);
  assert.equal(parseDurationSeconds('123:45'), 7425);
  assert.equal(parseDurationSeconds('00:00'), null);
  assert.equal(parseDurationSeconds('00:60'), null);
  assert.equal(parseDurationSeconds('直播中'), null);
  assert.equal(parseDurationSeconds(''), null);

  assert.equal(isShortDurationText('03:00', 3), true, '≤3分钟含刚好3:00');
  assert.equal(isShortDurationText('03:01', 3), false, '3:01超过3分钟');
  assert.equal(isShortDurationText('00:30', 0.5), true, '小数阈值0.5分钟=30秒');
  assert.equal(isShortDurationText('00:31', 0.5), false);
  assert.equal(isShortDurationText('00:00', 5), false, '00:00不隐藏');
});

test('选项归一化：非法值回默认、越界夹取 0.5–120', () => {
  const env = createMockEnv();
  const t = bootToolkit(env);
  t.api.setOption('block-short-video', 'minutes', -5);
  assert.equal(t.shortVideo.getStats().minutes, 0.5);
  t.api.setOption('block-short-video', 'minutes', 999);
  assert.equal(t.shortVideo.getStats().minutes, 120);
  t.api.setOption('block-short-video', 'minutes', 'abc');
  assert.equal(t.shortVideo.getStats().minutes, 3);
  t.api.setOption('block-short-video', 'minutes', 1.55);
  assert.equal(t.shortVideo.getStats().minutes, 1.6, '保留一位小数');
});

test('首页短视频屏蔽：默认关闭不生效；开启后 ≤N 分钟隐藏且不动内联 display；调小分钟立即还原；不读标题/不藏无时长卡', () => {
  const env = createMockEnv();
  const doc = env.document;
  const c1 = makeHomeCard(doc, { durText: '02:25', title: '短视频' });
  const c2 = makeHomeCard(doc, { durText: '03:00', title: '刚好3分钟' });
  const c3 = makeHomeCard(doc, { durText: '03:01', title: '超1秒' });
  const c4 = makeHomeCard(doc, { durText: null, title: '无时长卡片' });
  const c5 = makeHomeCard(doc, { durText: '00:00', title: '加载中占位' });
  const c6 = makeHomeCard(doc, { durText: '15:00', title: '01:00 开头带时间码的正常长视频' });
  for (const c of [c1, c2, c3, c4, c5, c6]) doc.body.appendChild(c.outer);

  const t = bootToolkit(env);
  assert.equal(t.shortVideo.getStats().enabled, false);
  assert.equal(c1.outer.getAttribute(SHORT_HIDDEN_ATTR), null, '默认关闭不隐藏');

  t.api.enable('block-short-video');
  assert.ok(isShortMarked(c1.outer) && isShortMarked(c2.outer), '2:25 与 3:00 隐藏');
  assert.equal(c1.outer.style.getPropertyValue('display'), '', '本模块不改内联 style.display');
  for (const c of [c3, c4, c5, c6]) assert.equal(isShortMarked(c.outer), false, '不误伤超时/无时长/00:00/标题带时间');
  assert.equal(t.shortVideo.getStats().currentlyHidden, 2);

  // 调小到 2 分钟：02:25 (145s > 120s) 立即恢复，03:00 也恢复
  t.api.setOption('block-short-video', 'minutes', 2);
  assert.equal(isShortMarked(c1.outer), false);
  assert.equal(isShortMarked(c2.outer), false);
  assert.equal(t.shortVideo.getStats().currentlyHidden, 0);
  t.api.setOption('block-short-video', 'minutes', 3);
  assert.equal(t.shortVideo.getStats().currentlyHidden, 2);

  t.api.disable('block-short-video');
  for (const c of [c1, c2, c3, c4, c5, c6]) assert.equal(c.outer.getAttribute(SHORT_HIDDEN_ATTR), null);
  assert.equal(t.shortVideo.getStats().currentlyHidden, 0);
});

test('详情页短视频屏蔽：只作用右侧视频小卡，不动合集 .video-pod、UP面板与非详情路径', () => {
  const env = createMockEnv({ location: { hostname: 'www.bilibili.com', pathname: '/video/BV1abc', href: 'https://www.bilibili.com/video/BV1abc/' } });
  const doc = env.document;
  const right = el(doc, 'div', 'right-container');
  const recList = el(doc, 'div', 'rec-list');
  const d1 = makeDetailCard(doc, 'video-page-card-small', '00:45');
  const d2 = makeDetailCard(doc, 'video-page-card-small', '08:20');
  const opShort = makeDetailCard(doc, 'video-page-operator-card-small', '01:10');
  recList.appendChild(d1); recList.appendChild(d2); recList.appendChild(opShort);
  const pod = el(doc, 'div', 'video-pod');
  const podItem = makeDetailCard(doc, 'video-pod__item', '00:20');
  pod.appendChild(podItem);
  right.appendChild(recList); right.appendChild(pod);
  doc.body.appendChild(right);

  const t = bootToolkit(env);
  t.api.enable('block-short-video');
  assert.ok(isShortMarked(d1) && isShortMarked(opShort));
  assert.equal(isShortMarked(d2), false);
  assert.equal(isShortMarked(podItem), false, '合集选集里再短也不隐藏');
});

test('与推广屏蔽模块共存：双开同一张卡、分别关闭其中一个，另一个仍保持隐藏，全关才完全还原', () => {
  const env = createMockEnv();
  const doc = env.document;
  const both = makeHomeCard(doc, { durText: '01:00', badge: '广告' });
  doc.body.appendChild(both.outer);
  const t = bootToolkit(env);
  t.api.enable('block-short-video');

  assert.equal(both.outer.style.getPropertyValue('display'), 'none', '推广模块内联隐藏');
  assert.ok(isShortMarked(both.outer), '短视频模块属性标记');

  // 关推广模块 -> 内联 display 恢复，但短视频属性仍在（CSS 继续隐藏）
  t.api.disable('block-promoted');
  assert.notEqual(both.outer.style.getPropertyValue('display'), 'none');
  assert.ok(isShortMarked(both.outer), '短视频标记保留');

  // 开推广、关短视频 -> 属性移除，但推广模块内联 display:none 仍在
  t.api.enable('block-promoted');
  t.api.disable('block-short-video');
  assert.equal(both.outer.getAttribute(SHORT_HIDDEN_ATTR), null);
  assert.equal(both.outer.style.getPropertyValue('display'), 'none');

  // 全关 -> 完全还原
  t.api.disable('block-promoted');
  assert.notEqual(both.outer.style.getPropertyValue('display'), 'none');
  assert.equal(both.outer.getAttribute('data-bili-tool-hidden'), null);
  assert.equal(both.outer.getAttribute(SHORT_HIDDEN_ATTR), null);
});

test('持久化与面板数字输入框：改 minutes 即时生效、输入聚焦时不被轮询覆盖、刷新后配置保留', () => {
  const env = createMockEnv();
  const doc = env.document;
  const c1 = makeHomeCard(doc, { durText: '04:00' });
  doc.body.appendChild(c1.outer);
  const t = bootToolkit(env);
  t.api.enable('block-short-video');

  const host = t.panel.open();
  const inputs = host.shadowRoot.querySelectorAll('input');
  const numInp = inputs.find(i => i.getAttribute('data-opt-key') === 'minutes');
  assert.ok(numInp, '面板渲染分钟数字输入框');
  assert.equal(numInp.value, '3');

  // 输入中（聚焦状态）即使调 refresh 也不覆盖用户输入
  numInp.value = '4.5';
  doc.activeElement = numInp;
  t.panel.refresh();
  assert.equal(numInp.value, '4.5');
  assert.equal(t.shortVideo.getStats().minutes, 3, '未触发 change 前不改配置');

  // 失焦触发 change -> 保存 4.5，4:00 视频被隐藏
  doc.activeElement = null;
  numInp.dispatchEvent({ type: 'change' });
  assert.equal(t.shortVideo.getStats().minutes, 4.5);
  assert.ok(isShortMarked(c1.outer));

  // 持久化到 localStorage，重启后恢复
  const savedRaw = env.localStorage.getItem(STORE_KEY);
  assert.ok(savedRaw && savedRaw.includes('block-short-video'));
  const env2 = createMockEnv({ storageSeed: { [STORE_KEY]: savedRaw } });
  doc.body; // 新 env 独立 DOM
  const c2 = makeHomeCard(env2.document, { durText: '04:10' });
  env2.document.body.appendChild(c2.outer);
  const t2 = bootToolkit(env2);
  assert.equal(t2.shortVideo.getStats().enabled, true, '重启后开关状态保留');
  assert.equal(t2.shortVideo.getStats().minutes, 4.5, '重启后分钟数保留');
  assert.ok(isShortMarked(c2.outer));
});

test('首页网格对齐 CSS：仅在存在短视频隐藏标记时通过 :has 生效，且不动内联样式', () => {
  const env = createMockEnv();
  const doc = env.document;
  const t = bootToolkit(env);
  let st = null;
  for (const c of doc.head.children) { if (c.id === SHORT_STYLE_ID) { st = c; break; } }
  assert.ok(st, '短视频模块样式已注入');
  assert.ok(st.textContent.includes('[data-bili-tool-short="1"] { display: none !important; }'));
  assert.ok(SHORT_GRID_ALIGN_CSS.includes(':has([data-bili-tool-short="1"])'), '行高覆盖仅在 :has 匹配时生效');
  assert.ok(SHORT_GRID_ALIGN_CSS.includes('grid-template-rows: none !important') && SHORT_GRID_ALIGN_CSS.includes('margin-top: 0 !important'));
  assert.ok(st.textContent.includes(SHORT_GRID_ALIGN_CSS));
});
