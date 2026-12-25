import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore,
  parseEscapeParams,
  resolveLayoutMode,
  resolveThemeVariant,
} from '../../src/core/state.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] ?? null,
  };
}

test('parseEscapeParams extracts valid flags and ignores unknown/invalid values', () => {
  assert.deepEqual(parseEscapeParams('?st_dc=off&st_dc_layout=mobile&st_dc_theme=onyx&foo=bar'), {
    enabled: 'off',
    layout: 'mobile',
    theme: 'onyx',
  });
  assert.deepEqual(parseEscapeParams('?st_dc=invalid&st_dc_layout=tablet&st_dc_theme=neon'), {});
  assert.deepEqual(parseEscapeParams(''), {});
});

test('resolveLayoutMode obeys manual locks and 768px breakpoint', () => {
  assert.equal(resolveLayoutMode('pc', 375), 'pc');
  assert.equal(resolveLayoutMode('mobile', 1440), 'mobile');
  assert.equal(resolveLayoutMode('auto', 768), 'mobile');
  assert.equal(resolveLayoutMode('auto', 769), 'pc');
  assert.equal(resolveLayoutMode('auto', 375), 'mobile');
});

test('resolveThemeVariant defaults to onyx on mobile and dark on desktop', () => {
  assert.equal(resolveThemeVariant('auto', 'mobile'), 'onyx');
  assert.equal(resolveThemeVariant('auto', 'pc'), 'dark');
  assert.equal(resolveThemeVariant('dark', 'mobile'), 'dark');
  assert.equal(resolveThemeVariant('onyx', 'pc'), 'onyx');
  assert.equal(resolveThemeVariant('light', 'pc'), 'light');
});

test('createStore persists preferences, clamps numeric ranges, and updates derived attributes', () => {
  const storage = createMemoryStorage();
  const fakeRoot = {
    dataset: {},
    style: {
      vars: new Map(),
      setProperty(k, v) { this.vars.set(k, v); },
      removeProperty(k) { this.vars.delete(k); },
    },
  };
  const fakeWin = { innerWidth: 390, document: { documentElement: fakeRoot } };
  const store = createStore({ storage, win: fakeWin });

  assert.equal(store.get('resolvedLayout'), 'mobile');
  assert.equal(store.get('resolvedTheme'), 'onyx');
  assert.equal(store.get('fontScale'), 1);
  assert.equal(store.get('lineHeight'), 1.62);
  assert.equal(store.get('chatWidth'), 'cozy');
  assert.equal(store.get('chatFont'), 'sans');

  let updates = 0;
  store.subscribe(() => { updates++; });

  store.set({ theme: 'light', fontScale: 99, lineHeight: 0.1, layout: 'pc', chatWidth: 'wide', chatFont: 'wenkai' });
  assert.equal(updates, 1);
  assert.equal(store.get('fontScale'), 1.4);
  assert.equal(store.get('lineHeight'), 1.2);
  assert.equal(store.get('resolvedLayout'), 'pc');
  assert.equal(store.get('resolvedTheme'), 'light');
  assert.equal(store.get('chatWidth'), 'wide');
  assert.equal(store.get('chatFont'), 'wenkai');
  assert.equal(storage.getItem('st-dc:theme'), 'light');
  assert.equal(storage.getItem('st-dc:chatFont'), 'wenkai');

  store.applyHtmlAttrs(fakeRoot);
  assert.equal(fakeRoot.dataset.stdcEnabled, 'on');
  assert.equal(fakeRoot.dataset.stdcTheme, 'light');
  assert.equal(fakeRoot.dataset.stdcLayout, 'pc');
  assert.equal(fakeRoot.dataset.stdcChatWidth, 'wide');
  assert.equal(fakeRoot.dataset.stdcChatFont, 'wenkai');
  assert.equal(fakeRoot.style.vars.get('--stdc-font-scale'), '1.4');

  store.set({ enabled: 'off' });
  store.applyHtmlAttrs(fakeRoot);
  assert.equal(fakeRoot.dataset.stdcEnabled, undefined);
  assert.equal(fakeRoot.style.vars.has('--stdc-font-scale'), false);
});
