/**
 * 模块：首页推广视频屏蔽
 * 作用范围：仅 B 站首页（www.bilibili.com/ 或 /index.html），不影响视频页与搜索页。
 * 双保险：
 *   1. 接口层：拦截首页推荐接口 /x/web-interface/index/top/feed/rcmd 响应，剔除推广条目；
 *   2. 页面层：首屏原生 CSS 预隐藏（防闪烁）+ DOM 特征识别隐藏外层 .feed-card 格子（自动补位不留空白），
 *      停用模块时完整恢复原 display 与 DOM 属性，不破坏 Vue 虚拟 DOM 结构（不 remove 节点）。
 */

export const HIDDEN_ATTR = "data-bili-tool-hidden";
export const HIDDEN_VALUE = "promoted";
export const STYLE_ID = "bili-toolkit-promoted-style";

const AD_MARKER_SELECTOR = ".bili-video-card__info--ad, .ad-feedback-entry, .ad-report, [data-ad-report]";
const CANDIDATE_SELECTOR = ".feed-card, .bili-feed-card, .bili-video-card";
const NO_INTEREST_SELECTOR = ".bili-video-card__no-interest";

const HARD_AD_BADGES = ["广告"];
const CREATIVE_BADGES = ["推广", "创作推广", "商业推广"];

function parseHostname(u) {
  try { return new URL(u, 'https://www.bilibili.com/').hostname.toLowerCase(); } catch (e) { return ''; }
}

/** 商业推广专用跳转/落地域名（cm.bilibili.com、gaoneng.bilibili.com）。 */
export function isAdLandingHost(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const h = parseHostname(urlStr);
  return h === "cm.bilibili.com" || h === "gaoneng.bilibili.com" || h.endsWith(".gaoneng.bilibili.com");
}

/** 是否为 B 站官方站内链接（视频页、UP主空间、相对路径、b23.tv）；广告落地域与外部域均返回 false。 */
export function isOfficialBiliLink(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed) return false;
  if (!/^https?:\/\//i.test(trimmed)) return trimmed.charAt(0) === '/';
  if (isAdLandingHost(trimmed)) return false;
  const h = parseHostname(trimmed);
  if (!h) return false;
  return h === "bilibili.com" || h.endsWith(".bilibili.com") || h === "b23.tv";
}

/** 推荐接口匹配：同时兼容旧路径 /x/web-interface/index/top/feed/rcmd 与新 WBI 路径 /x/web-interface/wbi/index/top/feed/rcmd。 */
export function isRcmdApiUrl(url) {
  if (!url || typeof url !== 'string') return false;
  return url.indexOf('/index/top/feed/rcmd') !== -1 && (url.indexOf('api.bilibili.com') !== -1 || url.charAt(0) === '/');
}
/** 是否处于 B 站首页路径。 */
export function isHomepageLocation(loc) {
  if (!loc) return false;
  const host = String(loc.hostname || '').toLowerCase();
  if (host !== "www.bilibili.com" && host !== "bilibili.com") return false;
  const p = String(loc.pathname || '/');
  return p === "/" || p === "" || p === "/index.html";
}

/** 接口返回的单条推荐数据是否为推广/广告。 */
export function isPromotedFeedItem(it, opts) {
  if (!it || typeof it !== 'object') return false;
  const includeCreative = !opts || opts.includeCreative !== false;

  if (typeof it.goto === "string" && /^(ad|cm|sub_ad|ad_av|promo)$/i.test(it.goto)) return true;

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

  if (!it.bvid && typeof it.uri === 'string' && /^https?:\/\//i.test(it.uri) && (!isOfficialBiliLink(it.uri) || isAdLandingHost(it.uri))) {
    return true;
  }
  return false;
}

/** 过滤推荐接口 JSON：浅拷贝返回新对象，不改动原响应数据。 */
export function filterFeedResponseJson(json, opts) {
  if (!json || json.code !== 0 || !json.data || !Array.isArray(json.data.item)) {
    return { data: json, removed: 0, total: 0 };
  }
  const list = json.data.item;
  const kept = [];
  let removed = 0;
  for (const it of list) {
    if (isPromotedFeedItem(it, opts)) removed++;
    else kept.push(it);
  }
  if (removed === 0) return { data: json, removed: 0, total: list.length };
  return {
    data: Object.assign({}, json, { data: Object.assign({}, json.data, { item: kept }) }),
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
export function findPromotedReasonInCard(card, opts) {
  if (!card || typeof card.querySelectorAll !== 'function') return null;
  const includeCreative = !opts || opts.includeCreative !== false;

  if (typeof card.querySelector === 'function' && card.querySelector(AD_MARKER_SELECTOR)) {
    return 'ad-marker';
  }

  // 卡片自身或子元素携带外部商业跳转地址
  const selfTarget = typeof card.getAttribute === 'function' ? card.getAttribute('data-target-url') : null;
  if (selfTarget && /^https?:\/\//i.test(selfTarget) && !isOfficialBiliLink(selfTarget)) return 'external-target';

  const links = card.querySelectorAll('a[href]') || [];
  for (let i = 0; i < links.length; i++) {
    const a = links[i];
    const href = (typeof a.getAttribute === 'function' && a.getAttribute('href')) || '';
    if (isAdLandingHost(href)) return 'cm-link';
    if (/^https?:\/\//i.test(href) && !isOfficialBiliLink(href)) return 'external-link';
    const dt = typeof a.getAttribute === 'function' ? a.getAttribute('data-target-url') : null;
    if (dt && /^https?:\/\//i.test(dt) && (!isOfficialBiliLink(dt) || isAdLandingHost(dt))) return 'external-target';
  }

  const targets = card.querySelectorAll('[data-target-url]') || [];
  for (let i = 0; i < targets.length; i++) {
    const dt = typeof targets[i].getAttribute === 'function' ? targets[i].getAttribute('data-target-url') : null;
    if (dt && /^https?:\/\//i.test(dt) && (!isOfficialBiliLink(dt) || isAdLandingHost(dt))) return 'external-target';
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

function defaultOptions() {
  return { apiFilter: true, includeCreative: true };
}

function normalizeOptions(raw) {
  const def = defaultOptions();
  return {
    apiFilter: raw && typeof raw.apiFilter === 'boolean' ? raw.apiFilter : def.apiFilter,
    includeCreative: raw && typeof raw.includeCreative === 'boolean' ? raw.includeCreative : def.includeCreative,
  };
}

const PREHIDE_CSS = [
  '.feed-card:has(.bili-video-card__info--ad), .bili-feed-card:has(.bili-video-card__info--ad), .bili-video-card:has(.bili-video-card__info--ad),',
  '.feed-card:has(.ad-feedback-entry), .bili-feed-card:has(.ad-feedback-entry), .bili-video-card:has(.ad-feedback-entry),',
  '.feed-card:has(a[href*="cm.bilibili.com"]), .bili-feed-card:has(a[href*="cm.bilibili.com"]) { display: none !important; }',
].join('\n');

const MARKER_CSS = '[data-bili-tool-hidden="promoted"] { display: none !important; }';

export function createBlockPromotedDefinition() {
  return {
    id: "block-promoted",
    name: "首页推广屏蔽",
    description: "屏蔽 B 站首页推荐流里的推广/广告视频（接口过滤 + 卡片隐藏自动补位，只在首页生效）",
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
        const pre = ctx.isEnabled() && isHomepageLocation(env.location) ? PREHIDE_CSS + '\n' : '';
        styleEl.textContent = pre + MARKER_CSS;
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

      function unhideAll() {
        for (const entry of Array.from(hiddenMap.entries())) {
          const node = entry[0];
          const prev = entry[1];
          if (!node) continue;
          if (typeof node.removeAttribute === 'function') node.removeAttribute(HIDDEN_ATTR);
          if (node.style) {
            if (typeof node.style.removeProperty === 'function') node.style.removeProperty('display');
            if (prev && typeof node.style.setProperty === 'function') node.style.setProperty('display', prev, '');
          }
        }
        hiddenMap.clear();
        stats.currentlyHidden = 0;
      }

      function scanDom() {
        if (isFrame || !ctx.isEnabled() || !isHomepageLocation(env.location)) {
          stats.currentlyHidden = hiddenMap.size;
          return 0;
        }
        // 清理已被 Vue 移除的旧节点引用，避免泄漏
        for (const node of Array.from(hiddenMap.keys())) {
          if (!node || node.isConnected === false) hiddenMap.delete(node);
        }
        let added = 0;
        if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
        const candidates = doc.querySelectorAll(CANDIDATE_SELECTOR) || [];
        const seenSlots = new Set();
        for (let i = 0; i < candidates.length; i++) {
          const el = candidates[i];
          if (!el) continue;
          if (hiddenMap.has(el)) continue;
          const slot = findSlot(el);
          if (hiddenMap.has(slot) || seenSlots.has(slot)) continue;
          const reason = findPromotedReasonInCard(el, ctx.getOptions());
          if (reason) {
            seenSlots.add(slot);
            let titleText = '';
            try {
              const t = typeof el.querySelector === 'function' ? el.querySelector('.bili-video-card__info--tit') : null;
              if (t && t.textContent) titleText = String(t.textContent).trim().slice(0, 40);
            } catch (e) { /* 忽略 */ }
            if (applyHide(slot, reason, titleText)) added++;
          }
        }
        stats.currentlyHidden = hiddenMap.size;
        return added;
      }

      function installFetchHook() {
        if (isFrame || origFetch || typeof win.fetch !== 'function') return;
        origFetch = win.fetch;
        const self = this;
        win.fetch = function (input, init) {
          let url = '';
          if (typeof input === 'string') url = input;
          else if (input && typeof input.url === 'string') url = input.url;
          else if (input) { try { url = String(input); } catch (e) { url = ''; } }

          return origFetch.apply(this, arguments).then(function (resp) {
            const shouldFilter = ctx.isEnabled() && ctx.getOptions().apiFilter && isRcmdApiUrl(url);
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
          if (ctx.isEnabled()) scanDom();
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
              observer = new MO(function () { if (ctx.isEnabled()) scheduleScan(); });
              observer.observe(doc.documentElement, { childList: true, subtree: true });
            } catch (e) { observer = null; }
          }
          const setI = env.setInterval || win.setInterval || (typeof setInterval === 'function' ? setInterval : null);
          if (setI) {
            timerId = setI(function () {
              if (ctx.isEnabled()) {
                if (isHomepageLocation(env.location)) scanDom();
              }
              syncStyle();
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
          const clearI = env.clearInterval || win.clearInterval || (typeof clearInterval === 'function' ? clearInterval : null);
          if (timerId !== null && clearI) clearI(timerId);
          if (styleEl && styleEl.parentNode && typeof styleEl.parentNode.removeChild === 'function') styleEl.parentNode.removeChild(styleEl);
          if (origFetch && win.fetch !== origFetch) win.fetch = origFetch;
        },
        scanNow() {
          syncStyle();
          return scanDom();
        },
        getPanelModel() {
          const opts = ctx.getOptions();
          const onHome = isHomepageLocation(env.location);
          return {
            statsText: (ctx.isEnabled() ? '' : '模块已停用 · ') + (onHome ? '' : '（当前非首页，回到首页自动生效）') + '本页隐藏 ' + stats.currentlyHidden + ' 个推广卡片 · 接口剔除 ' + stats.apiRemoved + ' 条',
            toggles: [
              { key: 'apiFilter', label: '接口过滤', desc: '推荐接口返回时直接剔除推广数据（减少加载与闪烁）', value: opts.apiFilter === true },
              { key: 'includeCreative', label: '创作推广', desc: '同时屏蔽带“推广 / 创作推广”标签的 UP 主推广视频', value: opts.includeCreative === true },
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
