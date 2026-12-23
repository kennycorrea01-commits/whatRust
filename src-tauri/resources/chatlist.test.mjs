// Run with: node --test src-tauri/resources/chatlist.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';

const source = readFileSync(new URL('./chatlist.js', import.meta.url), 'utf8');

// Minimal DOM. Layout (measuring, clipping) needs a real browser; this covers
// state, the shortcut and startup before and without a chat list.
function node(tag) {
  return {
    tag, children: [], attrs: {}, listeners: {}, textContent: '',
    style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { this.children.push(c); return c; },
    append(...c) { this.children.push(...c); },
    addEventListener(ev, fn) { this.listeners[ev] = fn; },
    attachShadow() { this.shadow = node('#shadow'); return this.shadow; },
  };
}

function harness({ stored = null, panes = [], list = null, origin = 'https://web.whatsapp.com', early = false } = {}) {
  const observed = [], listeners = {}, docListeners = {}, store = new Map(stored === null ? [] : [['whatrust.chatlist.v1', stored]]);
  const html = node('html');
  const document = {
    documentElement: early ? null : html, body: early ? null : node('body'), head: node('head'),
    createElement: node, querySelectorAll: () => panes, querySelector: () => list,
    addEventListener(ev, fn) { docListeners[ev] = fn; },
  };
  const window = {
    location: { origin }, __WR_LANG: 'en',
    addEventListener(ev, fn) { listeners[ev] = fn; }, dispatchEvent() {},
  };
  runInNewContext(source, {
    window, document, navigator: { platform: 'Win32' }, Event: class {},
    MutationObserver: class { observe(n) { observed.push(n); } disconnect() {} },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    setInterval: () => 0, setTimeout: () => 0,
  });
  const press = extra => {
    const e = { code: 'KeyL', ctrlKey: true, shiftKey: true, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...extra };
    listeners.keydown(e); return e.prevented;
  };
  return { window, document, html, docListeners, observed, store, press, state: () => html.attrs['data-wr-chatlist'] };
}

test('the list stays full until the user collapses it', () => {
  assert.equal(harness().state(), 'full');
});

test('toggle collapses, expands and is remembered', () => {
  const h = harness();
  h.window.__whatrustChatList.toggle();
  assert.equal(h.state(), 'collapsed'); assert.equal(h.store.get('whatrust.chatlist.v1'), '1');
  assert.equal(harness({ stored: '1' }).state(), 'collapsed');
  h.window.__whatrustChatList.toggle();
  assert.equal(h.state(), 'full'); assert.equal(h.store.get('whatrust.chatlist.v1'), '0');
});

test('only Ctrl/Cmd+Shift+L toggles, once per press', () => {
  const h = harness();
  assert.equal(h.press({ code: 'KeyK' }), false);
  assert.equal(h.press({ shiftKey: false }), false);
  assert.equal(h.press({ altKey: true }), false);
  assert.equal(h.state(), 'full');
  assert.equal(h.press(), true); assert.equal(h.state(), 'collapsed');
  assert.equal(h.press({ repeat: true }), true); assert.equal(h.state(), 'collapsed');
  h.press({ ctrlKey: false, metaKey: true }); assert.equal(h.state(), 'full');
});

test('starts when the script runs before <html> exists (WebView2)', () => {
  const h = harness({ early: true, stored: '1' });
  h.document.documentElement = h.html; h.document.body = node('body');
  h.docListeners.DOMContentLoaded();
  assert.equal(h.state(), 'collapsed');
});

test('skips the list inside an open drawer, which reuses the pane-side id', () => {
  const asked = [];
  const pane = drawer => ({ closest(sel) { if (sel === '#side') { asked.push(drawer); return null; } return drawer ? {} : null; }, getBoundingClientRect: () => ({ width: 0 }) });
  harness({ panes: [pane(true), pane(false)] });
  assert.deepEqual(asked, [false]);
});

test('follows the archived or locked list only while it is in the left drawer', () => {
  const list = inDrawer => ({ closest: () => (inDrawer ? {} : null), querySelectorAll: () => [] });
  const open = list(true);
  assert.ok(harness({ list: open }).observed.includes(open));
  assert.deepEqual(harness({ list: list(false) }).observed, []);
});

test('does nothing on other sites', () => {
  assert.equal(harness({ origin: 'https://example.com' }).window.__whatrustChatList, undefined);
});
