export const STORAGE_PREFIX = 'st-dc:';
export const MOBILE_BREAKPOINT = 768;

export const ALLOWED_VALUES = Object.freeze({
  enabled: ['on', 'off'],
  theme: ['auto', 'dark', 'onyx', 'light'],
  layout: ['auto', 'pc', 'mobile'],
  chatStyle: ['bubble', 'cozy'],
  chatWidth: ['cozy', 'standard', 'wide'],
  chatFont: ['sans', 'serif', 'wenkai', 'kai', 'fangsong', 'rounded', 'mono'],
  textTone: ['soft', 'standard', 'bright'],
  quoteColor: ['gold', 'blurple', 'mint', 'rose', 'inherit'],
  dmTab: ['recent', 'all', 'fav'],
  mobilePane: ['hub', 'chat', 'inspector'],
});

export const DEFAULT_PREFS = Object.freeze({
  enabled: 'on',
  theme: 'auto',
  layout: 'auto',
  chatStyle: 'bubble',
  chatWidth: 'cozy',
  chatFont: 'sans',
  textTone: 'soft',
  quoteColor: 'gold',
  fontScale: 1,
  lineHeight: 1.62,
  compactGrouping: true,
  showRoleBadge: true,
  showTimestamps: true,
  dmTab: 'recent',
  inspectorOpen: false,
  railSelection: 'dm',
});

/**
 * 解析 URL 逃生与快捷调试参数：
 *   ?st_dc=off|on
 *   ?st_dc_layout=auto|pc|mobile
 *   ?st_dc_theme=auto|dark|onyx|light
 */
export function parseEscapeParams(searchString) {
  const overrides = {};
  if (typeof searchString !== 'string' || !searchString) return overrides;
  const params = new URLSearchParams(searchString);
  const mapping = [
    ['st_dc', 'enabled', ALLOWED_VALUES.enabled],
    ['st_dc_layout', 'layout', ALLOWED_VALUES.layout],
    ['st_dc_theme', 'theme', ALLOWED_VALUES.theme],
  ];
  for (const [param, key, allowed] of mapping) {
    const raw = params.get(param);
    if (raw && allowed.includes(raw)) {
      overrides[key] = raw;
    }
  }
  return overrides;
}

export function resolveLayoutMode(layoutPref, viewportWidth) {
  if (layoutPref === 'mobile') return 'mobile';
  if (layoutPref === 'pc') return 'pc';
  const width = Number.isFinite(viewportWidth) ? viewportWidth : 1024;
  return width <= MOBILE_BREAKPOINT ? 'mobile' : 'pc';
}

export function resolveThemeVariant(themePref, resolvedLayout) {
  if (themePref === 'dark' || themePref === 'onyx' || themePref === 'light') {
    return themePref;
  }
  return resolvedLayout === 'mobile' ? 'onyx' : 'dark';
}

function clampNumber(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function readStorageRaw(storage, key) {
  if (!storage) return null;
  try {
    return storage.getItem(STORAGE_PREFIX + key);
  } catch {
    return null;
  }
}

function writeStorageRaw(storage, key, value) {
  if (!storage) return false;
  try {
    if (value === undefined || value === null) {
      storage.removeItem(STORAGE_PREFIX + key);
    } else {
      storage.setItem(STORAGE_PREFIX + key, String(value));
    }
    return true;
  } catch {
    return false;
  }
}

export function createStore({ storage = null, win = globalThis.window } = {}) {
  const listeners = new Set();

  function readBoolean(key, fallback) {
    const raw = readStorageRaw(storage, key);
    if (raw === 'true' || raw === '1' || raw === 'on') return true;
    if (raw === 'false' || raw === '0' || raw === 'off') return false;
    return fallback;
  }

  function readEnum(key, allowed, fallback) {
    const raw = readStorageRaw(storage, key);
    return allowed.includes(raw) ? raw : fallback;
  }

  const initialWidth = win?.innerWidth ?? 1024;
  const prefersLightQuery = typeof win?.matchMedia === 'function'
    ? win.matchMedia('(prefers-color-scheme: light)')
    : null;

  const state = {
    enabled: readEnum('enabled', ALLOWED_VALUES.enabled, DEFAULT_PREFS.enabled),
    theme: readEnum('theme', ALLOWED_VALUES.theme, DEFAULT_PREFS.theme),
    layout: readEnum('layout', ALLOWED_VALUES.layout, DEFAULT_PREFS.layout),
    chatStyle: readEnum('chatStyle', ALLOWED_VALUES.chatStyle, DEFAULT_PREFS.chatStyle),
    chatWidth: readEnum('chatWidth', ALLOWED_VALUES.chatWidth, DEFAULT_PREFS.chatWidth),
    chatFont: readEnum('chatFont', ALLOWED_VALUES.chatFont, DEFAULT_PREFS.chatFont),
    textTone: readEnum('textTone', ALLOWED_VALUES.textTone, DEFAULT_PREFS.textTone),
    quoteColor: readEnum('quoteColor', ALLOWED_VALUES.quoteColor, DEFAULT_PREFS.quoteColor),
    fontScale: clampNumber(readStorageRaw(storage, 'fontScale'), 0.85, 1.4, DEFAULT_PREFS.fontScale),
    lineHeight: clampNumber(readStorageRaw(storage, 'lineHeight'), 1.2, 2.0, DEFAULT_PREFS.lineHeight),
    compactGrouping: readBoolean('compactGrouping', DEFAULT_PREFS.compactGrouping),
    showRoleBadge: readBoolean('showRoleBadge', DEFAULT_PREFS.showRoleBadge),
    showTimestamps: readBoolean('showTimestamps', DEFAULT_PREFS.showTimestamps),
    dmTab: readEnum('dmTab', ALLOWED_VALUES.dmTab, DEFAULT_PREFS.dmTab),
    inspectorOpen: readBoolean('inspectorOpen', DEFAULT_PREFS.inspectorOpen),
    railSelection: readStorageRaw(storage, 'railSelection') || DEFAULT_PREFS.railSelection,
    // 运行态（不持久化）
    mobilePane: 'hub',
    settingsOpen: false,
    settingsTab: 'appearance',
    viewportWidth: initialWidth,
    prefersLight: Boolean(prefersLightQuery?.matches),
    resolvedLayout: 'pc',
    resolvedTheme: 'dark',
  };

  function recomputeDerived() {
    state.resolvedLayout = resolveLayoutMode(state.layout, state.viewportWidth);
    state.resolvedTheme = resolveThemeVariant(state.theme, state.resolvedLayout, state.prefersLight);
  }

  recomputeDerived();

  const PERSISTED_KEYS = new Set([
    'enabled',
    'theme',
    'layout',
    'chatStyle',
    'chatWidth',
    'chatFont',
    'textTone',
    'quoteColor',
    'fontScale',
    'lineHeight',
    'compactGrouping',
    'showRoleBadge',
    'showTimestamps',
    'dmTab',
    'inspectorOpen',
    'railSelection',
  ]);

  function emit(changedKeys) {
    for (const fn of [...listeners]) {
      try {
        fn(state, changedKeys);
      } catch (error) {
        console.error('[ST-DC] 状态订阅回调异常:', error);
      }
    }
  }

  function set(patch) {
    const changed = [];
    for (const [key, rawValue] of Object.entries(patch)) {
      let next = rawValue;
      if (key === 'fontScale') next = clampNumber(rawValue, 0.85, 1.4, state.fontScale);
      else if (key === 'lineHeight') next = clampNumber(rawValue, 1.2, 2.0, state.lineHeight);
      else if (ALLOWED_VALUES[key] && !ALLOWED_VALUES[key].includes(rawValue)) continue;

      if (state[key] !== next) {
        state[key] = next;
        changed.push(key);
        if (PERSISTED_KEYS.has(key)) {
          writeStorageRaw(storage, key, next);
        }
      }
    }
    const prevLayout = state.resolvedLayout;
    const prevTheme = state.resolvedTheme;
    recomputeDerived();
    if (state.resolvedLayout !== prevLayout) changed.push('resolvedLayout');
    if (state.resolvedTheme !== prevTheme) changed.push('resolvedTheme');
    if (changed.length > 0) emit(changed);
    return changed;
  }

  function applyHtmlAttrs(root = win?.document?.documentElement) {
    if (!root) return;
    if (state.enabled !== 'on') {
      clearHtmlAttrs(root);
      return;
    }
    root.dataset.stdcEnabled = 'on';
    root.dataset.stdcTheme = state.resolvedTheme;
    root.dataset.stdcLayout = state.resolvedLayout;
    root.dataset.stdcChatStyle = state.chatStyle;
    root.dataset.stdcChatWidth = state.chatWidth;
    root.dataset.stdcChatFont = state.chatFont;
    root.dataset.stdcTextTone = state.textTone;
    root.dataset.stdcQuote = state.quoteColor;
    root.dataset.stdcMobilePane = state.mobilePane;
    root.dataset.stdcInspector = state.inspectorOpen ? 'open' : 'closed';
    root.dataset.stdcSettings = state.settingsOpen ? 'open' : 'closed';
    root.dataset.stdcGrouping = state.compactGrouping ? 'on' : 'off';
    root.dataset.stdcRoleBadge = state.showRoleBadge ? 'on' : 'off';
    root.dataset.stdcTimestamps = state.showTimestamps ? 'on' : 'off';
    root.style.setProperty('--stdc-font-scale', String(state.fontScale));
    root.style.setProperty('--stdc-line-height', String(state.lineHeight));
  }

  function clearHtmlAttrs(root = win?.document?.documentElement) {
    if (!root) return;
    for (const attr of [
      'stdcEnabled',
      'stdcTheme',
      'stdcLayout',
      'stdcChatStyle',
      'stdcChatWidth',
      'stdcChatFont',
      'stdcTextTone',
      'stdcQuote',
      'stdcMobilePane',
      'stdcHasActive',
      'stdcInspector',
      'stdcInspectorActive',
      'stdcSettings',
      'stdcGrouping',
      'stdcRoleBadge',
      'stdcTimestamps',
      'stdcModalYield',
    ]) {
      delete root.dataset[attr];
    }
    root.style.removeProperty('--stdc-font-scale');
    root.style.removeProperty('--stdc-line-height');
    root.style.removeProperty('--stdc-vvh');
    root.style.removeProperty('--stdc-kbd-offset');
  }

  function resetPreferences() {
    for (const key of PERSISTED_KEYS) {
      if (key === 'enabled') continue;
      writeStorageRaw(storage, key, null);
    }
    set({
      theme: DEFAULT_PREFS.theme,
      layout: DEFAULT_PREFS.layout,
      chatStyle: DEFAULT_PREFS.chatStyle,
      chatWidth: DEFAULT_PREFS.chatWidth,
      chatFont: DEFAULT_PREFS.chatFont,
      textTone: DEFAULT_PREFS.textTone,
      quoteColor: DEFAULT_PREFS.quoteColor,
      fontScale: DEFAULT_PREFS.fontScale,
      lineHeight: DEFAULT_PREFS.lineHeight,
      compactGrouping: DEFAULT_PREFS.compactGrouping,
      showRoleBadge: DEFAULT_PREFS.showRoleBadge,
      showTimestamps: DEFAULT_PREFS.showTimestamps,
      dmTab: DEFAULT_PREFS.dmTab,
      inspectorOpen: DEFAULT_PREFS.inspectorOpen,
      railSelection: DEFAULT_PREFS.railSelection,
    });
  }

  const disposers = [];
  if (win && typeof win.addEventListener === 'function') {
    let resizeRaf = 0;
    const handleResize = () => {
      if (resizeRaf) return;
      resizeRaf = win.requestAnimationFrame(() => {
        resizeRaf = 0;
        set({ viewportWidth: win.innerWidth });
      });
    };
    win.addEventListener('resize', handleResize, { passive: true });
    win.addEventListener('orientationchange', handleResize, { passive: true });
    disposers.push(() => {
      if (resizeRaf) win.cancelAnimationFrame(resizeRaf);
      win.removeEventListener('resize', handleResize);
      win.removeEventListener('orientationchange', handleResize);
    });
  }
  if (prefersLightQuery && typeof prefersLightQuery.addEventListener === 'function') {
    const onSchemeChange = (event) => set({ prefersLight: Boolean(event.matches) });
    prefersLightQuery.addEventListener('change', onSchemeChange);
    disposers.push(() => prefersLightQuery.removeEventListener('change', onSchemeChange));
  }

  return {
    get state() {
      return state;
    },
    get(key) {
      return state[key];
    },
    set,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    applyHtmlAttrs,
    clearHtmlAttrs,
    resetPreferences,
    destroy() {
      for (const dispose of disposers) dispose();
      listeners.clear();
    },
  };
}
