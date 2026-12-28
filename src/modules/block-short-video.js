/**
 * 模块：短视频屏蔽（按时长过滤短视频）
 * 作用范围：首页推荐流（www.bilibili.com/）与视频详情页右侧推荐列表（/video/...，仅 .right-container 内）。
 * 判定规则：时长 ≤ N 分钟（默认 3 分钟，可配置 0.5–120 分钟，支持小数如 1.5）即隐藏；无时长或 00:00 占位的卡片不动。
 * 隔离设计：用独立属性 data-bili-tool-short="1" + 独立 <style> 隐藏，不改内联 style.display，
 *           因此与推广屏蔽等模块同时开启、分别关闭时都互不干扰，关闭本模块完整还原。
 * 首页网格对齐：B站首页按 :nth-child 写死子项 margin-top 与容器 grid-template-rows，display:none 补位后序号与视觉行错位；
 *           用 :has() 在存在隐藏格子时接管首页网格行高与行距，隐藏清零/关闭开关后自动还原原生样式。此模块不碰内联 display 与 fetch。
 */

import { isHomepageLocation, isVideoDetailLocation } from './block-promoted.js';

export const SHORT_HIDDEN_ATTR = "data-bili-tool-short";
export const SHORT_HIDDEN_VALUE = "1";
export const SHORT_STYLE_ID = "bili-toolkit-short-style";

const HOME_CANDIDATE_SELECTOR = ".feed-card, .bili-feed-card, .bili-video-card";
const DETAIL_ROOT_SELECTOR = ".right-container";
const DETAIL_CANDIDATE_SELECTOR = ".video-page-card-small, .video-page-operator-card-small, .bili-video-card";
const DETAIL_EXCLUDE_ANCESTOR_SELECTOR = ".up-panel-container, .video-pod, .danmaku-box";
const DURATION_SELECTOR = ".bili-video-card__stats__duration, .duration";
export const SHORT_GRID_ALIGN_CSS = [
  '.bili-feed4 .container.is-version8:has([data-bili-tool-short="1"]) { grid-template-rows: none !important; grid-auto-rows: auto !important; row-gap: 24px !important; }',
  '.bili-feed4 .container.is-version8:has([data-bili-tool-short="1"]) > * { margin-top: 0 !important; }',
].join('\n');
const SHORT_STYLE_CSS = '[data-bili-tool-short="1"] { display: none !important; }\n' + SHORT_GRID_ALIGN_CSS;

/** 解析 "mm:ss" 或 "h:mm:ss" 为秒数；非法、空、00:00 返回 null。 */
export function parseDurationSeconds(text) {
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
export function isShortDurationText(text, minutes) {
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

export function createBlockShortVideoDefinition() {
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
