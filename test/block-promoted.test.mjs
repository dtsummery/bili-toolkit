import test from "node:test";
import assert from "node:assert/strict";
import {
  isOfficialBiliLink, isAdLandingHost, isHomepageLocation,
  isPromotedFeedItem, filterFeedResponseJson, findPromotedReasonInCard, isRcmdApiUrl,
} from '../src/modules/block-promoted.js';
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

test("非首页路径不隐藏推广卡片（限定只在 B 站首页生效）", () => {
  const env = createMockEnv({ location: { hostname: 'www.bilibili.com', pathname: '/video/BV1abc', href: 'https://www.bilibili.com/video/BV1abc' } });
  const doc = env.document;
  const adCard = makeFeedCard(doc, { badges: ['广告'] });
  doc.body.appendChild(adCard.outer);
  const t = bootToolkit(env);
  assert.equal(adCard.outer.style.getPropertyValue('display'), '', '非首页不隐藏');
  assert.equal(t.promoted.getStats().currentlyHidden, 0);
});
