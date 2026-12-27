import test from "node:test";
import assert from "node:assert/strict";
import {
  isOfficialBiliLink, isAdLandingHost, isHomepageLocation, isVideoDetailLocation, isRelatedApiUrl,
  isPromotedFeedItem, filterFeedResponseJson, findPromotedReasonInCard, findDetailPromotedReason, isRcmdApiUrl,
} from '../src/modules/block-promoted.js';
import { createMockEvent } from './helpers.mjs';
import { bootToolkit } from "../src/main.js";
import { createMockEnv } from "./helpers.mjs";

function el(doc, tag, cls, text = '') {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  node.textContent = text;
  return node;
}
function linkEl(doc, href, text = '') {
  const a = el(doc, 'a', '', text);
  a.setAttribute('href', href);
  a.setAttribute('target', '_blank');
  return a;
}
function makeFeedCard(doc, { href = 'https://www.bilibili.com/video/BV1xx411c7mD', title = '正常的视频标题', badges = [], adMarker = false, extraLinks = [] } = {}) {
  const outer = el(doc, 'div', 'feed-card');
  const mid = el(doc, 'div', 'bili-feed-card');
  const card = el(doc, 'div', 'bili-video-card is-rcmd');
  const wrap = el(doc, 'div', 'bili-video-card__wrap');
  const coverA = linkEl(doc, href);
  wrap.appendChild(coverA);
  card.appendChild(wrap);
  const info = el(doc, 'div', 'bili-video-card__info');
  const h3 = el(doc, 'h3', 'bili-video-card__info--tit');
  const titleSpan = el(doc, 'span', 'bili-video-card__info--tit-text', title);
  h3.appendChild(titleSpan);
  info.appendChild(h3);
  info.appendChild(linkEl(doc, 'https://space.bilibili.com/123456', '测试UP主'));
  for (const b of badges) {
    info.appendChild(el(doc, 'span', 'bili-video-card__badge', b));
  }
  for (const l of extraLinks) info.appendChild(l);
  if (adMarker) info.appendChild(el(doc, 'div', 'bili-video-card__info--ad', ''));
  card.appendChild(info);
  mid.appendChild(card);
  outer.appendChild(mid);
  return { outer, mid, card, titleSpan };
}

test("链接判定：站内链接、商业落地域、外部广告链接区分", () => {
  assert.equal(isOfficialBiliLink('https://www.bilibili.com/video/BV1xx'), true);
  assert.equal(isOfficialBiliLink('/video/BV1xx'), true);
  assert.equal(isOfficialBiliLink('https://space.bilibili.com/123'), true);
  assert.equal(isOfficialBiliLink('https://b23.tv/abc'), true);
  assert.equal(isOfficialBiliLink('https://cm.bilibili.com/ld'), false);
  assert.equal(isOfficialBiliLink('https://gaoneng.bilibili.com/tetris/page'), false);
  assert.equal(isOfficialBiliLink('https://item.taobao.com/item.htm?id=1'), false);
  assert.equal(isAdLandingHost('https://cm.bilibili.com/a'), true);
  assert.equal(isHomepageLocation({ hostname: 'www.bilibili.com', pathname: '/' }), true);
  assert.equal(isHomepageLocation({ hostname: 'www.bilibili.com', pathname: '/index.html' }), true);
  assert.equal(isHomepageLocation({ hostname: 'www.bilibili.com', pathname: '/video/BV1' }), false);
  assert.equal(isRcmdApiUrl('https://api.bilibili.com/x/web-interface/index/top/feed/rcmd?ps=20'), true);
  assert.equal(isRcmdApiUrl('https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd?web_location=1430650'), true);
  assert.equal(isRcmdApiUrl('https://api.bilibili.com/x/web-interface/nav'), false);
  assert.equal(isRcmdApiUrl('https://data.bilibili.com/log/web?url=/index/top/feed/rcmd'), false);
});

test("接口过滤：剔除推广条目、保留正常视频，不误伤 business_info 为 null 的普通推荐", () => {
  const normal1 = { goto: 'av', bvid: 'BV1a', uri: 'https://www.bilibili.com/video/BV1a', title: '普通视频1', business_info: null, rcmd_reason: null };
  const normal2 = { goto: 'av', bvid: 'BV1b', uri: 'https://www.bilibili.com/video/BV1b', title: '如何投放广告教学', business_info: null, rcmd_reason: '百万播放' };
  const ad1 = { goto: 'av', bvid: 'BV1ad', uri: 'https://www.bilibili.com/video/BV1ad', title: '商业推广视频', business_info: { ad_desc: '广告', mid: 99 } };
  const ad2 = { goto: 'ad', bvid: '', uri: 'https://cm.bilibili.com/landing', title: '跳转广告', business_info: null };
  const creative = { goto: 'av', bvid: 'BV1cr', uri: 'https://www.bilibili.com/video/BV1cr', title: '创作推广示例', business_info: null, rcmd_reason: '创作推广' };
  const json = { code: 0, message: 'OK', data: { item: [normal1, ad1, normal2, ad2, creative] } };

  const r = filterFeedResponseJson(json, { includeCreative: true });
  assert.equal(r.removed, 3);
  assert.equal(r.data.data.item.length, 2);
  assert.deepEqual(r.data.data.item, [normal1, normal2]);
  assert.equal(json.data.item.length, 5, '原响应对象未被修改');

  const rNoCreative = filterFeedResponseJson(json, { includeCreative: false });
  assert.equal(rNoCreative.removed, 2);
  assert.equal(rNoCreative.data.data.item.length, 3);
});

test("DOM 识别：不误伤标题里带“广告/推广”的正常视频，精准识别各类推广卡片", () => {
  const env = createMockEnv();
  const doc = env.document;
  const normalCard = makeFeedCard(doc, { title: '揭秘广告行业：如何做出爆款推广视频' });
  assert.equal(findPromotedReasonInCard(normalCard.card, { includeCreative: true }), null);

  const badgeAd = makeFeedCard(doc, { badges: ['广告'] });
  assert.ok(findPromotedReasonInCard(badgeAd.card));

  const dotAd = makeFeedCard(doc, { badges: ['· 广告'] });
  assert.ok(findPromotedReasonInCard(dotAd.card), '· 广告 normalized');

  const markerAd = makeFeedCard(doc, { adMarker: true });
  assert.ok(findPromotedReasonInCard(markerAd.card));

  const cmAd = makeFeedCard(doc, { extraLinks: [linkEl(doc, 'https://cm.bilibili.com/cm/api/fees/pc/sync/v2?x=1')] });
  assert.ok(findPromotedReasonInCard(cmAd.card));

  const extAd = makeFeedCard(doc, { extraLinks: [linkEl(doc, 'https://www.example-ad.com/lp') ] });
  assert.ok(findPromotedReasonInCard(extAd.card));

  const promo = makeFeedCard(doc, { badges: ['创作推广'] });
  assert.ok(findPromotedReasonInCard(promo.card, { includeCreative: true }));
  assert.equal(findPromotedReasonInCard(promo.card, { includeCreative: false }), null, '关掉创作推广后放行');

  // 「不感兴趣」菜单内即使有含关键词的菜单项也不作为标签误判（只认广告自身标识）
  const menu = el(doc, 'div', 'bili-video-card__no-interest');
  menu.appendChild(el(doc, 'span', '', '推广'));
  normalCard.card.appendChild(menu);
  assert.equal(findPromotedReasonInCard(normalCard.card, { includeCreative: true }), null);
});

test("首页推广屏蔽集成：首屏隐藏自动补位、接口过滤响应、统计不重复、停用完整还原", async () => {
  const env = createMockEnv();
  const doc = env.document;
  const container = el(doc, 'div', 'container');
  const normal = makeFeedCard(doc, { title: '普通正常视频' });
  normal.outer.style.setProperty('display', 'grid', '');
  const adCard = makeFeedCard(doc, { badges: ['广告'] });
  adCard.outer.style.setProperty('display', 'flex', '');
  container.appendChild(normal.outer);
  container.appendChild(adCard.outer);
  doc.body.appendChild(container);

  const feedPayload = {
    code: 0,
    data: {
      item: [
        { goto: 'av', bvid: 'BVok1', title: '正常1', business_info: null },
        { goto: 'av', bvid: 'BVad1', title: '推广1', business_info: { ad_desc: '广告' } },
        { goto: 'av', bvid: 'BVok2', title: '正常2', business_info: null },
      ],
    },
  };
  const rawFetch = (url) => Promise.resolve(new Response(JSON.stringify(feedPayload), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'gzip', 'x-keep': 'yes' },
  }));
  env.window.fetch = rawFetch;
  env.window.Response = Response;
  env.window.Headers = Headers;

  const t = bootToolkit(env);

  // 页面卡片：广告外层 .feed-card 隐藏且不脱离 DOM，普通卡片不动
  assert.equal(adCard.outer.style.getPropertyValue('display'), 'none');
  assert.equal(adCard.outer.style.getPropertyPriority('display'), 'important');
  assert.equal(adCard.outer.getAttribute('data-bili-tool-hidden'), 'promoted');
  assert.equal(adCard.outer.isConnected, true, '节点保留在 DOM 树中（不破坏 Vue diff）');
  assert.equal(normal.outer.style.getPropertyValue('display'), 'grid', '普通视频不受影响');

  const h1 = t.promoted.getStats().hiddenTotal;
  assert.equal(h1, 1);
  t.promoted.scanNow();
  t.promoted.scanNow();
  assert.equal(t.promoted.getStats().hiddenTotal, 1, '重复扫描不重复计数');
  assert.equal(t.promoted.getStats().currentlyHidden, 1);

  // 接口过滤
  const resp = await env.window.fetch('https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd?web_location=1430650&ps=12');
  assert.equal(resp.status, 200);
  assert.equal(resp.headers.get('content-encoding'), null, '剥离 content-encoding 防止解压错乱');
  assert.equal(resp.headers.get('x-keep'), 'yes');
  const bodyJson = await resp.json();
  assert.deepEqual(bodyJson.data.item.map(x => x.bvid), ['BVok1', 'BVok2']);
  assert.equal(t.promoted.getStats().apiRemoved, 1);

  // 非推荐接口原样透传
  const otherResp = await env.window.fetch('https://api.bilibili.com/x/web-interface/nav');
  const otherJson = await otherResp.json();
  assert.equal(otherJson.data.item.length, 3, '非推荐接口不修改响应');

  // 关闭模块 -> DOM 完全恢复 + 接口恢复原响应
  t.api.disable('block-promoted');
  assert.equal(adCard.outer.style.getPropertyValue('display'), 'flex', '恢复原 inline display 值');
  assert.equal(adCard.outer.getAttribute('data-bili-tool-hidden'), null);
  const styleEl = doc.getElementById ? null : (() => { for (const c of doc.head.children) if (c.id === 'bili-toolkit-promoted-style') return c; return null; })();
  assert.ok(styleEl);
  assert.ok(!styleEl.textContent.includes(':has('), '预隐藏 CSS 已移除');

  const afterOff = await (await env.window.fetch('https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd?web_location=1430650')).json();
  assert.equal(afterOff.data.item.length, 3, '关闭接口过滤后返回原始 3 条数据');

  // 重新开启 -> 再次隐藏
  t.api.enable('block-promoted');
  assert.equal(adCard.outer.style.getPropertyValue('display'), 'none');
});

test("协议相对链接判定与详情页路径/接口匹配", () => {
  assert.equal(isOfficialBiliLink('//space.bilibili.com/123'), true);
  assert.equal(isOfficialBiliLink('//cm.bilibili.com/a'), false);
  assert.equal(isOfficialBiliLink('//external-ad.example.com/x'), false);
  assert.equal(isVideoDetailLocation({ hostname: 'www.bilibili.com', pathname: '/video/BV1xx411c7mD' }), true);
  assert.equal(isVideoDetailLocation({ hostname: 'www.bilibili.com', pathname: '/video/BV1xx411c7mD/' }), true);
  assert.equal(isVideoDetailLocation({ hostname: 'www.bilibili.com', pathname: '/video/av170001' }), true);
  assert.equal(isVideoDetailLocation({ hostname: 'www.bilibili.com', pathname: '/' }), false);
  assert.equal(isVideoDetailLocation({ hostname: 'www.bilibili.com', pathname: '/bangumi/play/ep123' }), false);
  assert.equal(isVideoDetailLocation({ hostname: 'search.bilibili.com', pathname: '/video/BV1xx411c7mD' }), false);
  assert.equal(isRelatedApiUrl('https://api.bilibili.com/x/web-interface/archive/related?bvid=BV1xx'), true);
  assert.equal(isRelatedApiUrl('/x/web-interface/archive/related?aid=1'), true);
  assert.equal(isRelatedApiUrl('https://data.bilibili.com/log/web?url=/archive/related'), false);
});

test("archive/related 数组接口过滤：剔除广告字段/广告 goto/创作推广，保留 ai_rcmd.goto=av 的正常视频", () => {
  const n1 = { bvid: 'BV1ok1', title: '普通1', rcmd_reason: '', ai_rcmd: { id: 1, goto: 'av', trackid: 'web_related_0.x', uniq_id: '' }, business_info: undefined };
  const n2 = { bvid: 'BV1ok2', title: '如何投放广告教学', rcmd_reason: '百万播放', ai_rcmd: { goto: 'av' } };
  const adBiz = { bvid: 'BV1ad1', title: '商业', business_info: { ad_desc: '广告' }, ai_rcmd: { goto: 'av' } };
  const adGoto = { bvid: 'BV1ad2', title: '广告goto', ai_rcmd: { goto: 'ad' } };
  const creative = { bvid: 'BV1cr', title: '创作推广', rcmd_reason: '创作推广' };
  const json = { code: 0, data: [n1, adBiz, n2, adGoto, creative] };

  const r = filterFeedResponseJson(json, { includeCreative: true });
  assert.equal(r.removed, 3);
  assert.deepEqual(r.data.data.map(x => x.bvid), ['BV1ok1', 'BV1ok2']);
  assert.ok(Array.isArray(r.data.data), 'data 仍是数组而非 {item}');
  assert.equal(json.data.length, 5, '原响应对象未修改');

  const rNoCreative = filterFeedResponseJson(json, { includeCreative: false });
  assert.equal(rNoCreative.removed, 2);

  const allNormal = { code: 0, data: [n1, n2] };
  const rNone = filterFeedResponseJson(allNormal, {});
  assert.equal(rNone.removed, 0);
  assert.equal(rNone.data, allNormal, '0 剔除时原对象原样返回');
});

function makeDetailCard(doc, cls, { href = '/video/BV1xx411c7mD', title = '普通推荐标题', badges = [] } = {}) {
  const card = el(doc, 'div', cls);
  const box = el(doc, 'div', 'card-box');
  const picBox = el(doc, 'div', 'pic-box');
  picBox.appendChild(linkEl(doc, href));
  box.appendChild(picBox);
  const info = el(doc, 'div', 'info');
  const a = linkEl(doc, href);
  a.appendChild(el(doc, 'p', 'title', title));
  info.appendChild(a);
  const up = el(doc, 'div', 'upname');
  up.appendChild(linkEl(doc, '//space.bilibili.com/123456', '某UP主'));
  info.appendChild(up);
  for (const b of badges) info.appendChild(el(doc, 'span', 'tag', b));
  box.appendChild(info);
  card.appendChild(box);
  return card;
}

function buildDetailFixture(doc) {
  const right = el(doc, 'div', 'right-container');
  const inner = el(doc, 'div', 'right-container-inner');
  const upPanel = el(doc, 'div', 'up-panel-container');
  upPanel.appendChild(linkEl(doc, '//space.bilibili.com/123', 'UP主'));
  inner.appendChild(upPanel);

  const above = el(doc, 'div', 'video-pod-above-modules');
  const danmaku = el(doc, 'div', 'danmaku-box');
  danmaku.setAttribute('id', 'danmukuBox');
  above.appendChild(danmaku);
  const slideAd = el(doc, 'div', 'slide-ad-exp');
  slideAd.setAttribute('id', 'slide_ad');
  slideAd.appendChild(linkEl(doc, '//cm.bilibili.com/cm/api/fees/pc/sync/v2?msg=1', ''));
  above.appendChild(slideAd);
  inner.appendChild(above);

  const rcmdTab = el(doc, 'div', 'rcmd-tab');
  const pod = el(doc, 'div', 'video-pod');
  const podItem = el(doc, 'div', 'video-pod__item');
  podItem.appendChild(el(doc, 'span', 'tag', '广告')); // 合集里即便有“广告”字样也绝不触碰
  pod.appendChild(podItem);
  rcmdTab.appendChild(pod);

  const rl = el(doc, 'div', 'recommend-list-v1');
  const recList = el(doc, 'div', 'rec-list');
  const specialExt = makeDetailCard(doc, 'video-page-special-card-small', { href: 'https://www.huasheng.cn/studio?jumpfrom=xgtj', title: '做视频用花生就够了' });
  const specialInternal = makeDetailCard(doc, 'video-page-special-card-small', { href: 'https://www.bilibili.com/blackboard/era/abc.html', title: '站内专题活动' });
  const gameCard = makeDetailCard(doc, 'video-page-game-card-small', { href: '/game/123', title: '某游戏预约' });
  const opCard = makeDetailCard(doc, 'video-page-operator-card-small', { href: '/video/BV1OpCard1?spm_id_from=333.788.playrecommendByOp.0', title: '运营强推视频' });
  const normal1 = makeDetailCard(doc, 'video-page-card-small', { title: 'CSAA Insurance Group广告原版MV' });
  normal1.style.setProperty('display', 'block', '');
  const normal2 = makeDetailCard(doc, 'video-page-card-small', { title: '普通推荐2' });
  const adSmall = makeDetailCard(doc, 'video-page-card-small', { title: '小卡商业推广', badges: ['广告'] });
  const adCreativeMarker = makeDetailCard(doc, 'video-page-card-small', { title: '创作推广标记' });
  adCreativeMarker.appendChild(el(doc, 'div', 'bili-video-card__info--creative-ad', ''));

  const all = [specialExt, specialInternal, gameCard, opCard, normal1, normal2, adSmall, adCreativeMarker];
  for (const c of all) recList.appendChild(c);
  rl.appendChild(recList);
  rcmdTab.appendChild(rl);

  const banner = el(doc, 'div', 'ad-report ad-floor-exp right-bottom-banner');
  banner.style.setProperty('display', 'flex', '');
  banner.appendChild(linkEl(doc, 'https://live.bilibili.com/721?spm_id_from=333.788.right_bottom.adfloor-3038.click', '横幅活动'));
  rcmdTab.appendChild(banner);

  inner.appendChild(rcmdTab);
  right.appendChild(inner);
  doc.body.appendChild(right);
  return { right, upPanel, danmaku, slideAd, pod, podItem, specialExt, specialInternal, gameCard, opCard, normal1, normal2, adSmall, adCreativeMarker, banner };
}

function assertShown(node, msg) {
  assert.equal(node.getAttribute('data-bili-tool-hidden'), null, (msg || '') + ' 不应有隐藏标记');
  assert.notEqual(node.style.getPropertyValue('display'), 'none', (msg || '') + ' 不应 display:none');
}
function assertHidden(node, msg) {
  assert.equal(node.getAttribute('data-bili-tool-hidden'), 'promoted', (msg || '') + ' 应有隐藏标记');
  assert.equal(node.style.getPropertyValue('display'), 'none');
  assert.equal(node.style.getPropertyPriority('display'), 'important');
  assert.equal(node.isConnected, true, (msg || '') + ' 节点保留不 remove');
}

test("详情页右侧推广屏蔽集成：7 个推广目标隐藏、UP主/弹幕/合集/普通推荐零误伤、子开关独立与停用还原", () => {
  const env = createMockEnv({ location: { hostname: 'www.bilibili.com', pathname: '/video/BV1Detail1', href: 'https://www.bilibili.com/video/BV1Detail1/' } });
  const f = buildDetailFixture(env.document);
  const t = bootToolkit(env);

  for (const n of [f.slideAd, f.specialExt, f.gameCard, f.opCard, f.adSmall, f.adCreativeMarker, f.banner]) assertHidden(n);
  assert.equal(t.promoted.getStats().currentlyHidden, 7, '默认隐藏 7 个目标（banner 类名重复匹配不重复计数）');
  for (const n of [f.upPanel, f.danmaku, f.pod, f.podItem, f.specialInternal, f.normal1, f.normal2]) assertShown(n);
  assert.equal(f.normal1.style.getPropertyValue('display'), 'block', '普通卡原有 inline display 不受影响');

  // 面板模型包含 4 个固定 toggle 键，便于 UI 正常绑定
  const panelModel = t.registry.getEntry('block-promoted').instance.getPanelModel();
  assert.deepEqual(panelModel.toggles.map(x => x.key), ['apiFilter', 'includeCreative', 'detailPage', 'includeOperator']);

  // 关闭 includeOperator -> 运营推荐卡恢复，其余保持隐藏
  t.api.setOption('block-promoted', 'includeOperator', false);
  assertShown(f.opCard, 'includeOperator=false 后运营卡');
  assert.equal(t.promoted.getStats().currentlyHidden, 6);
  assertHidden(f.specialExt);

  // 关闭 detailPage、开启 includeOperator -> 只隐藏运营推荐卡
  t.api.setOption('block-promoted', 'detailPage', false);
  t.api.setOption('block-promoted', 'includeOperator', true);
  assertHidden(f.opCard, '仅开 includeOperator 时运营卡隐藏');
  for (const n of [f.slideAd, f.specialExt, f.gameCard, f.adSmall, f.adCreativeMarker, f.banner]) assertShown(n, 'detailPage=false 时');
  assert.equal(t.promoted.getStats().currentlyHidden, 1);

  // 两个都关 -> 页面隐藏全清
  t.api.setOption('block-promoted', 'includeOperator', false);
  assert.equal(t.promoted.getStats().currentlyHidden, 0);

  // 恢复默认 -> 再整体停用模块完整还原
  t.api.setOption('block-promoted', 'detailPage', true);
  t.api.setOption('block-promoted', 'includeOperator', true);
  assert.equal(t.promoted.getStats().currentlyHidden, 7);
  t.api.disable('block-promoted');
  assert.equal(f.banner.style.getPropertyValue('display'), 'flex', '横幅恢复原始 inline display');
  assert.equal(t.promoted.getStats().currentlyHidden, 0);
  for (const n of [f.slideAd, f.specialExt, f.gameCard, f.opCard, f.adSmall, f.banner]) assertShown(n, '停用模块后');

  let styleEl = null;
  for (const c of env.document.head.children) if (c.id === 'bili-toolkit-promoted-style') styleEl = c;
  assert.ok(styleEl && !styleEl.textContent.includes('.right-container #slide_ad'), '停用后详情页预隐藏 CSS 移除');

  t.api.enable('block-promoted');
  assert.equal(t.promoted.getStats().currentlyHidden, 7, '重新启用后恢复隐藏');
});

test("SPA 页面内跳转（首页 <-> 详情页 <-> 其他页）通过 popstate 自动切换作用域并还原旧页隐藏", () => {
  const env = createMockEnv();
  const doc = env.document;
  const homeAd = makeFeedCard(doc, { badges: ['广告'] });
  doc.body.appendChild(homeAd.outer);
  const t = bootToolkit(env);
  assert.equal(homeAd.outer.getAttribute('data-bili-tool-hidden'), 'promoted');
  assert.equal(t.api.isVideoDetail(), false);

  // 首页 -> 详情页（模拟 pushState 后触发 popstate 或直接扫描）
  env.location.pathname = '/video/BV1abc';
  env.location.href = 'https://www.bilibili.com/video/BV1abc/';
  const f = buildDetailFixture(doc);
  env.window.dispatchEvent(createMockEvent('popstate'));

  assert.equal(homeAd.outer.getAttribute('data-bili-tool-hidden'), null, '离开首页后首页旧卡片恢复显示');
  assertHidden(f.opCard, '进入详情页后运营卡被隐藏');
  assertHidden(f.gameCard, '进入详情页后游戏卡被隐藏');

  // 详情页 -> 搜索/其他路径 -> 不隐藏并全部还原
  env.location.pathname = '/tag/123';
  env.location.href = 'https://www.bilibili.com/tag/123';
  env.window.dispatchEvent(createMockEvent('popstate'));
  assert.equal(f.gameCard.getAttribute('data-bili-tool-hidden'), null, '非目标页不保留隐藏');
  assert.equal(f.opCard.getAttribute('data-bili-tool-hidden'), null);

  // 其他路径下追加详情卡片也不隐藏
  const extra = buildDetailFixture(doc);
  assertShown(extra.gameCard);
  assertShown(extra.opCard);
});

test("fetch 接口过滤同时覆盖 /archive/related（有广告剔除、无广告原样返回原 Response）", async () => {
  const env = createMockEnv({ location: { hostname: 'www.bilibili.com', pathname: '/video/BV1abc' } });
  const payloadAd = { code: 0, data: [
    { bvid: 'BVok', title: '正常', ai_rcmd: { goto: 'av' } },
    { bvid: 'BVad', title: '广告', business_info: { ad_desc: '广告' } },
  ] };
  const payloadOk = { code: 0, data: [{ bvid: 'BVok2', title: '正常2', ai_rcmd: { goto: 'av' } }] };
  let lastPayload = payloadAd;
  let lastRawResp = null;
  env.window.fetch = () => {
    lastRawResp = new Response(JSON.stringify(lastPayload), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-encoding': 'br' },
    });
    return Promise.resolve(lastRawResp);
  };
  env.window.Response = Response;
  env.window.Headers = Headers;

  const t = bootToolkit(env);
  const r1 = await env.window.fetch('https://api.bilibili.com/x/web-interface/archive/related?bvid=BV1abc');
  assert.equal(r1.headers.get('content-encoding'), null);
  const j1 = await r1.json();
  assert.deepEqual(j1.data.map(x => x.bvid), ['BVok']);
  assert.equal(t.promoted.getStats().apiRemoved, 1);

  lastPayload = payloadOk;
  const r2 = await env.window.fetch('https://api.bilibili.com/x/web-interface/archive/related?bvid=BV1abc');
  assert.equal(r2, lastRawResp, '0 剔除时原 Response 实例原样交还');
  const j2 = await r2.json();
  assert.equal(j2.data.length, 1, '无广告相关推荐不减少条目');

  lastPayload = payloadAd;
  t.api.disable('block-promoted');
  const r3 = await env.window.fetch('https://api.bilibili.com/x/web-interface/archive/related?bvid=BV1abc');
  assert.equal(r3, lastRawResp, '关闭模块后原 Response 实例原样交还');
  assert.equal((await r3.json()).data.length, 2, '关闭模块后接口数据不剔除');
});

test("非目标路径（如动态/标签页）不隐藏推广卡片", () => {
  const env = createMockEnv({ location: { hostname: 'www.bilibili.com', pathname: '/tag/123', href: 'https://www.bilibili.com/tag/123' } });
  const doc = env.document;
  const adCard = makeFeedCard(doc, { badges: ['广告'] });
  doc.body.appendChild(adCard.outer);
  const t = bootToolkit(env);
  assert.equal(adCard.outer.style.getPropertyValue('display'), '', '非首页非详情页不隐藏');
  assert.equal(t.promoted.getStats().currentlyHidden, 0);
});

test("首页关闭创作推广子选项时已隐藏的创作推广卡立即单独恢复", () => {
  const env = createMockEnv();
  const doc = env.document;
  const adHard = makeFeedCard(doc, { badges: ['广告'] });
  const creative = makeFeedCard(doc, { badges: ['创作推广'] });
  doc.body.appendChild(adHard.outer);
  doc.body.appendChild(creative.outer);
  const t = bootToolkit(env);
  assert.equal(t.promoted.getStats().currentlyHidden, 2);

  t.api.setOption('block-promoted', 'includeCreative', false);
  assert.equal(creative.outer.getAttribute('data-bili-tool-hidden'), null);
  assert.equal(creative.outer.style.getPropertyValue('display'), '', '创作推广卡恢复 inline display');
  assert.equal(adHard.outer.getAttribute('data-bili-tool-hidden'), 'promoted', '硬广告仍保持隐藏');
  assert.equal(t.promoted.getStats().currentlyHidden, 1);
});
