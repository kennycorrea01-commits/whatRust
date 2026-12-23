// Collapsible chat list: shrinks WhatsApp's left column to a strip of profile
// pictures. Toggled with Cmd/Ctrl+Shift+L, the small handle on the column's
// edge, or (Windows) the window menu. Off until the user turns it on.
//
// WhatsApp's class names change often, so this relies only on #side /
// #pane-side and on measured geometry. Rows are not restyled: they keep their
// normal width and the narrow column clips everything after the picture.
(function () {
  "use strict";
  if (window.location.origin !== "https://web.whatsapp.com") return;
  if (window.__whatrustChatList) return;
  var KEY = "whatrust.chatlist.v1", COL = "data-wr-chatcol", UNREAD = "data-wr-unread", REL = "data-wr-rel";
  var ROWS = "[role='listitem'],[role='row']", DEFAULT_WIDTH = 76;
  // Archived and locked chats open in a drawer over the column. These drawers
  // hold a chat list, so they shrink too; every other drawer keeps its width.
  var LISTS = "[data-testid='archived-chatlist'],[data-testid='locked-chatlist']", DRAWER = "[data-testid='drawer-left']";
  function L(pt, en) { return window.__WR_LANG === "en" ? en : pt; }

  var collapsed = false, width = 0, col = null, pane = null, drawer = null, host, handle, rowObserver, resizeObserver, scanTimer = 0;
  try { collapsed = localStorage.getItem(KEY) === "1"; } catch (e) {}

  var C = "html[data-wr-chatlist='collapsed'] ", R = C + "[" + COL + "]", HAS = ":has(" + LISTS + ")", D = C + DRAWER + HAS;
  var CSS = [
    R + "{flex:0 0 var(--wr-chatlist-width)!important;width:var(--wr-chatlist-width)!important;min-width:0!important;max-width:var(--wr-chatlist-width)!important;overflow:hidden!important}",
    // Header, search box and filters do not fit: hide whatever is beside the
    // path that leads from the column down to the list.
    R + ">:not(#pane-side):not(:has(#pane-side))," + R + " :has(#pane-side)>:not(#pane-side):not(:has(#pane-side)){display:none!important}",
    R + " :has(#pane-side){min-width:0!important}",
    // No scrollbar: it would cover the pictures. The wheel still scrolls.
    R + " #pane-side{overflow-x:hidden!important;scrollbar-width:none!important}",
    R + " #pane-side::-webkit-scrollbar{display:none!important}",
    R + " #pane-side>*{min-width:320px!important}",
    // WhatsApp's empty drawer layer keeps a divider where the full column ended.
    "html[data-wr-chatlist='collapsed'] :has(>[data-testid='drawer-left']):not(:has(>[data-testid='drawer-left'] span>*))>[data-testid='drawer-middle']{border-color:transparent!important}",
    D + "{flex:0 0 var(--wr-chatlist-width)!important;width:var(--wr-chatlist-width)!important;min-width:0!important;max-width:var(--wr-chatlist-width)!important}",
    // The drawer's header stays, for its back button; its title does not fit.
    D + " [data-testid='drawer-title-body']{visibility:hidden!important}",
    D + " [data-testid$='-drawer']>" + HAS + "{overflow-x:hidden!important;scrollbar-width:none!important}",
    D + " [data-testid$='-drawer']>" + HAS + "::-webkit-scrollbar{display:none!important}",
    // Hide the explanation above the list, but not a button placed there.
    D + " [data-testid$='-drawer']>* " + HAS + ">:not(" + LISTS + "):not(" + HAS + "):not(button,[role='button']):not(:has(button,[role='button'])){display:none!important}",
    D + " :is(" + LISTS + "){min-width:320px!important}",
    C + "[" + REL + "]{position:relative!important}",
    C + "[" + UNREAD + "]::after{content:attr(" + UNREAD + ");position:absolute;z-index:2;top:6px;inset-inline-start:calc(var(--wr-chatlist-width) - 34px);min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;background:#21c063;color:#0a0a0a;font:600 11px/18px system-ui;text-align:center;pointer-events:none}"
  ].join("\n");

  // Drawers that open over the list (Calls, for one) hold a list of their own
  // with the same ids, so getElementById can return the wrong one.
  function findPane() {
    return Array.from(document.querySelectorAll("[id='pane-side']")).find(function (p) { return !p.closest("[data-testid^='drawer-']"); }) || null;
  }
  // The column is the highest ancestor of the list that is still only as wide
  // as the list; the next one up also holds the conversation.
  function findColumn(p) {
    var e = p.closest("#side") || p;
    var w = e.getBoundingClientRect().width;
    if (!w) return null;
    while (e.parentElement && e.parentElement !== document.body && e.parentElement.getBoundingClientRect().width <= w + 8) e = e.parentElement;
    // No conversation area beside it (or an unknown layout): leave it alone.
    if (e.querySelector("#main") || w > window.innerWidth * 0.8) return null;
    return e;
  }
  function rows() {
    return [pane, drawer].reduce(function (all, list) {
      return list ? all.concat(Array.from(list.querySelectorAll(ROWS)).filter(function (r) { return !r.parentElement.closest(ROWS); })) : all;
    }, []);
  }
  // Strip width = the picture plus the same margin on both sides, or less when
  // the chat's name starts before that.
  function measure() {
    var row = rows()[0]; if (!row) return 0;
    var c = col.getBoundingClientRect(), rtl = getComputedStyle(col).direction === "rtl", best = null;
    Array.from(row.querySelectorAll("*")).forEach(function (n) {
      var b = n.getBoundingClientRect();
      if (b.width >= 36 && b.width <= 64 && Math.abs(b.width - b.height) < 2 && (!best || b.width > best.width)) best = b;
    });
    if (!best) return 0;
    var gap = rtl ? c.right - best.right : best.left - c.left;
    var full = best.width + 2 * gap, name = row.querySelector("span[title]"), n = name && name.getBoundingClientRect();
    if (n && n.width) full = Math.min(full, (rtl ? c.right - n.right : n.left - c.left) - 1);
    return Math.round(Math.min(110, Math.max(60, full)));
  }
  // The unread badge sits at the far end of the row, which is clipped, so its
  // number is repeated over the picture. The badge is the labelled element
  // whose whole text is a number; that holds in every interface language.
  function scan() {
    scanTimer = 0;
    rows().forEach(function (row) {
      var badge = collapsed && Array.from(row.querySelectorAll("[aria-label]")).find(function (n) { return /^\p{Nd}+\+?$/u.test(n.textContent.trim()); });
      var text = badge ? badge.textContent.trim() : null;
      if (text === row.getAttribute(UNREAD)) return;
      if (text === null) { row.removeAttribute(UNREAD); row.removeAttribute(REL); return; }
      // WhatsApp positions rows itself; only an unpositioned one needs help.
      if (getComputedStyle(row).position === "static") row.setAttribute(REL, "");
      row.setAttribute(UNREAD, text);
    });
  }
  function scheduleScan() { if (!scanTimer) scanTimer = setTimeout(scan, 100); }

  function place() {
    if (!host) return;
    var b = col && col.getBoundingClientRect();
    host.style.display = "none";
    if (!b || !b.width || window.__WHATRUST_NO_OVERLAY) return;
    var rtl = getComputedStyle(col).direction === "rtl";
    // Stay out of the way while a photo, dialog or drawer covers the list.
    var hit = document.elementFromPoint(rtl ? b.left + 14 : b.right - 14, b.top + b.height / 2);
    if (hit && !col.contains(hit) && !(drawer && drawer.closest(DRAWER).contains(hit))) return;
    host.style.display = "block";
    host.style.left = Math.round((rtl ? b.left : b.right) - 8) + "px";
    host.style.top = Math.round(b.top + b.height / 2 - 24) + "px";
    var text = (collapsed ? L("Expandir lista de conversas", "Expand chat list") : L("Recolher lista de conversas", "Collapse chat list")) + " (" + (/Mac/.test(navigator.platform) ? "⌘⇧L" : "Ctrl+Shift+L") + ")";
    handle.title = text; handle.setAttribute("aria-label", text);
    handle.setAttribute("aria-expanded", String(!collapsed));
    handle.textContent = collapsed !== rtl ? "›" : "‹";
  }
  function apply() {
    var root = document.documentElement;
    root.style.setProperty("--wr-chatlist-width", (width || DEFAULT_WIDTH) + "px");
    root.setAttribute("data-wr-chatlist", collapsed ? "collapsed" : "full");
    if (pane) pane.scrollLeft = 0;
    scan(); place();
  }
  // WhatsApp builds the list after login and may replace it later.
  function sync() {
    var p = findPane(), d = document.querySelector(LISTS);
    if (d && !d.closest(DRAWER)) d = null;
    if (d !== drawer) {
      drawer = d;
      if (d) rowObserver.observe(d, { childList: true, characterData: true, subtree: true });
      scheduleScan();
    }
    if (!p || p !== pane || !col || !col.isConnected || !col.contains(p)) {
      if (col) col.removeAttribute(COL);
      rowObserver.disconnect(); if (resizeObserver) resizeObserver.disconnect();
      col = p && findColumn(p); pane = col ? p : null; width = 0;
      if (col) {
        col.setAttribute(COL, "");
        rowObserver.observe(pane, { childList: true, characterData: true, subtree: true });
        if (resizeObserver) resizeObserver.observe(col);
      }
      if (drawer) rowObserver.observe(drawer, { childList: true, characterData: true, subtree: true });
      apply();
    }
    if (col && !width && (width = measure())) apply();
    place();
  }
  function toggle() {
    collapsed = !collapsed;
    try { localStorage.setItem(KEY, collapsed ? "1" : "0"); } catch (e) {}
    sync(); apply();
    // Lets WhatsApp and the header controls (integration.js) re-lay out now.
    window.dispatchEvent(new Event("resize"));
  }
  window.__whatrustChatList = { toggle: toggle };

  function init() {
    var style = document.createElement("style"); style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
    host = document.createElement("div"); host.id = "__whatrust_chatlist";
    host.style.cssText = "position:fixed;z-index:500;width:16px;height:48px;display:none";
    var root = host.attachShadow({ mode: "open" }), s = document.createElement("style");
    s.textContent = "button{all:unset;box-sizing:border-box;width:16px;height:48px;border-radius:8px;cursor:pointer;text-align:center;font:16px/46px system-ui;background:#232626;color:#fafafa;border:1px solid #8886;opacity:.35;transition:opacity .12s}button:hover,button:focus-visible{opacity:1}button:focus-visible{outline:2px solid #21c063}";
    handle = document.createElement("button"); handle.type = "button";
    handle.addEventListener("click", toggle);
    root.append(s, handle); document.documentElement.appendChild(host);
    rowObserver = new MutationObserver(scheduleScan);
    if (window.ResizeObserver) resizeObserver = new ResizeObserver(place);
    window.addEventListener("resize", place);
    // Keyboard focus can scroll a clipped row sideways; keep pictures in view.
    document.addEventListener("scroll", function (e) { var t = e.target; if (collapsed && t.scrollLeft && (t === pane || (drawer && t.contains(drawer)))) t.scrollLeft = 0; }, true);
    // Names are clipped, so show the chat's name as the tooltip.
    document.addEventListener("mouseover", function (e) {
      if (!e.target.closest || !((pane && pane.contains(e.target)) || (drawer && drawer.contains(e.target)))) return;
      var row = e.target.closest(ROWS); if (!row) return;
      var name = collapsed && row.querySelector("span[title]");
      if (name) row.title = name.title; else row.removeAttribute("title");
    }, true);
    sync(); setInterval(sync, 1000);
  }
  window.addEventListener("keydown", function (e) {
    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey || e.code !== "KeyL") return;
    e.preventDefault(); e.stopPropagation();
    if (!e.repeat && host) toggle();
  }, true);
  // WebView2 can run this before <html> exists (see privacy.js).
  if (document.body) init(); else document.addEventListener("DOMContentLoaded", init, { once: true });
})();
