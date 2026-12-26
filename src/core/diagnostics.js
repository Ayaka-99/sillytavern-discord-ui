import { STORAGE_PREFIX } from './state.js?v=0.9.1';

export const DEFAULT_REPO_URL = 'https://github.com/Ayaka-99/sillytavern-discord-ui';
const LAST_CRASH_KEY = `${STORAGE_PREFIX}lastCrash`;
const MAX_LAST_CRASH_CHARS = 3500;

function generateSessionId() {
  const t = Date.now().toString(36).slice(-4);
  const r = Math.random().toString(36).slice(2, 6);
  return `stdc-${t}-${r}`;
}

function redactUrlToken(rawUrl) {
  let core = rawUrl;
  let trailing = '';
  const punctMatch = core.match(/([),.;\]'"]+)+$/);
  if (punctMatch) {
    trailing = punctMatch[0];
    core = core.slice(0, -trailing.length);
  }
  let lineSuffix = '';
  const lineMatch = core.match(/(:\d+(?::\d+)?)$/);
  if (lineMatch) {
    lineSuffix = lineMatch[1];
    core = core.slice(0, -lineSuffix.length);
  }
  try {
    const parsed = new URL(core);
    const vParam = parsed.searchParams.get('v');
    const safeQuery = vParam && /^[0-9A-Za-z._-]{1,24}$/.test(vParam) ? `?v=${vParam}` : '';
    return `<origin>${parsed.pathname}${safeQuery}${lineSuffix}${trailing}`;
  } catch {
    return `<redacted-url>${lineSuffix}${trailing}`;
  }
}

export function sanitizeText(input, maxLen = 1200) {
  if (input === null || input === undefined) return '';
  let text = '';
  if (input instanceof Error) {
    text = input.message || input.name || 'Error';
  } else if (typeof input === 'string') {
    text = input;
  } else {
    try {
      text = JSON.stringify(input);
    } catch {
      text = String(input);
    }
  }

  // 1. 遮罩 URL 主机/端口/凭据及敏感 query（仅保留安全路径与 ?v= 版本号）
  text = text.replace(/(?:https?|wss?):\/\/[^\s"'<>]+/gi, (match) => redactUrlToken(match));

  // 2. 遮罩 Bearer / Basic 授权头
  text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 <redacted>');

  // 3. 遮罩常见 API Key 与 JWT
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, '<redacted-jwt>');
  text = text.replace(/\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9._-]{12,}\b/g, '<redacted-key>');
  text = text.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '<redacted-key>');
  text = text.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, '<redacted-key>');
  text = text.replace(/\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g, '<redacted-key>');

  // 4. 遮罩键值形态敏感字段
  text = text.replace(
    /((?:api[_-]?key|apikey|access[_-]?token|auth[_-]?token|token|secret|password|passwd|authorization|cookie)\s*[:=]\s*)(["']?)[^\s,;'"&)}\]]+\2/gi,
    '$1<redacted>',
  );

  // 5. 遮罩本机与手机用户目录路径
  text = text.replace(/\/data\/data\/com\.termux\/files\/home\//g, '<termux-home>/');
  text = text.replace(/\/(?:home|Users)\/[^/\s"'<>)\]]+\//g, '<local-home>/');
  text = text.replace(/[A-Za-z]:[/\\]Users[/\\][^/\\\s"'<>)\]]+[/\\]/g, '<win-home>/');

  // 6. 遮罩裸 IPv4（内网 / Tailscale 等）
  text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, '<redacted-ip>');

  if (text.length > maxLen) {
    return `${text.slice(0, maxLen)}…[truncated]`;
  }
  return text;
}

export function classifyOrigin(message = '', stack = '') {
  const combined = `${message}\n${stack}`;
  if (/\[ST-DC\]|sillytavern-discord-ui|\/third-party\/st-dc\/|stdc-/i.test(combined)) {
    return 'st-dc';
  }
  if (/\/scripts\/extensions\/third-party\//i.test(combined)) {
    return 'third-party';
  }
  if (/\/scripts\/|\/script\.js|\/lib\//i.test(combined)) {
    return 'sillytavern';
  }
  return 'unknown';
}

function serializeConsoleArgs(args) {
  const parts = [];
  let stack = null;
  for (const arg of args) {
    if (arg instanceof Error) {
      parts.push(`${arg.name || 'Error'}: ${arg.message || ''}`);
      if (!stack && arg.stack) stack = arg.stack;
    } else if (typeof arg === 'string') {
      parts.push(arg);
    } else if (arg && typeof arg === 'object') {
      try {
        parts.push(JSON.stringify(arg));
      } catch {
        parts.push(String(arg));
      }
    } else {
      parts.push(String(arg));
    }
  }
  return {
    message: parts.join(' ').trim(),
    stack,
  };
}

function readStoredCrash(storage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LAST_CRASH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredCrash(storage, payload) {
  if (!storage) return;
  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length <= MAX_LAST_CRASH_CHARS) {
      storage.setItem(LAST_CRASH_KEY, serialized);
      return;
    }
    const trimmed = {
      ...payload,
      stack: payload.stack ? `${String(payload.stack).slice(0, 900)}…[truncated]` : null,
    };
    storage.setItem(LAST_CRASH_KEY, JSON.stringify(trimmed));
  } catch {
    // 无痕模式或配额满时忽略持久化
  }
}

function extractExtensionFolder(urlStr) {
  if (typeof urlStr !== 'string') return null;
  const match = urlStr.match(/\/scripts\/extensions\/((?:third-party\/)?[^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : null;
}

function collectExtensions(win, doc, safety) {
  const ctx = win?.SillyTavern?.getContext?.() || null;
  const disabledRaw = ctx?.extensionSettings?.disabledExtensions;
  const disabled = Array.isArray(disabledRaw)
    ? Array.from(new Set(disabledRaw.filter((x) => typeof x === 'string'))).sort()
    : [];
  const disabledSet = new Set(disabled);

  const discovered = new Set();
  if (doc?.querySelectorAll) {
    try {
      const nodes = doc.querySelectorAll('script[src*="/scripts/extensions/"], link[href*="/scripts/extensions/"]');
      for (const node of nodes) {
        const name = extractExtensionFolder(node.getAttribute('src') || node.getAttribute('href') || '');
        if (name) discovered.add(name);
      }
    } catch {
      // 忽略最小 DOM 环境查询异常
    }
  }

  try {
    const perfEntries = win?.performance?.getEntriesByType?.('resource');
    if (Array.isArray(perfEntries)) {
      for (const entry of perfEntries) {
        const name = extractExtensionFolder(entry?.name || '');
        if (name) discovered.add(name);
      }
    }
  } catch {
    // 忽略 performance API 限制
  }

  const enabled = Array.from(discovered)
    .filter((name) => !disabledSet.has(name))
    .sort();

  const claudeWebConflict = Boolean(
    safety?.hasConflict?.()
    || win?.__claudeSafety?.state?.enabled === true
    || doc?.documentElement?.hasAttribute?.('data-cw-v4')
    || doc?.documentElement?.dataset?.claudeEnabled === 'on',
  );

  return { enabled, disabled, claudeWebConflict };
}

function collectStVersion(doc) {
  if (!doc?.getElementById) return null;
  const el = doc.getElementById('version_display') || doc.getElementById('version_display_welcome');
  const txt = el?.textContent?.trim();
  return txt ? sanitizeText(txt, 120) : null;
}

function collectDomHealth(win, doc, domMover) {
  if (!doc?.getElementById) {
    return { mounted: false, activeMoves: null, stylesheets: [], anchors: {}, welcomePanelVisible: null };
  }

  const anchors = {};
  const ids = [
    'stdc-app',
    'sheld',
    'chat',
    'form_sheld',
    'send_form',
    'top-settings-holder',
    'stdc-chat-header',
    'stdc-user-dock',
  ];
  for (const id of ids) {
    const el = doc.getElementById(id);
    if (!el) {
      anchors[`#${id}`] = 'missing';
      continue;
    }
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      const x = Math.round(r.left);
      const y = Math.round(r.top);
      anchors[`#${id}`] = (w === 0 && h === 0) ? 'hidden (0x0)' : `${w}x${h} @ ${x},${y}`;
    } else {
      anchors[`#${id}`] = 'present';
    }
  }

  const stylesheets = [];
  if (typeof doc.querySelectorAll === 'function') {
    for (const link of doc.querySelectorAll('link[data-stdc-style]')) {
      stylesheets.push({
        file: link.dataset.stdcStyle || 'unknown',
        loaded: Boolean(link.sheet),
      });
    }
  }

  let welcomePanelVisible = null;
  const welcomePanel = doc.querySelector?.('#chat > .welcomePanel');
  if (welcomePanel && typeof win?.getComputedStyle === 'function') {
    const cs = win.getComputedStyle(welcomePanel);
    welcomePanelVisible = cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  return {
    mounted: Boolean(doc.getElementById('stdc-app')),
    activeMoves: typeof domMover?.count === 'function' ? domMover.count() : null,
    stylesheets,
    anchors,
    welcomePanelVisible,
  };
}

function collectLayoutState(doc, store) {
  if (store && typeof store.snapshot === 'function') {
    const s = store.snapshot();
    const ds = doc?.documentElement?.dataset || {};
    return {
      enabled: s.enabled,
      layout: s.layout,
      resolvedLayout: s.resolvedLayout,
      theme: s.theme,
      resolvedTheme: s.resolvedTheme,
      chatStyle: s.chatStyle,
      chatWidth: s.chatWidth,
      chatFont: s.chatFont,
      textTone: s.textTone,
      quoteColor: s.quoteColor,
      fontScale: s.fontScale,
      lineHeight: s.lineHeight,
      compactGrouping: s.compactGrouping,
      showRoleBadge: s.showRoleBadge,
      showTimestamps: s.showTimestamps,
      settingsOpen: s.settingsOpen,
      settingsTab: s.settingsTab,
      mobilePane: s.mobilePane,
      inspectorOpen: s.inspectorOpen,
      hasActive: ds.stdcHasActive || null,
      inspectorActive: ds.stdcInspectorActive || null,
    };
  }
  const ds = doc?.documentElement?.dataset || {};
  return {
    enabled: ds.stdcEnabled || 'off',
    resolvedLayout: ds.stdcLayout || null,
    resolvedTheme: ds.stdcTheme || null,
    chatStyle: ds.stdcChatStyle || null,
    chatWidth: ds.stdcChatWidth || null,
    chatFont: ds.stdcChatFont || null,
    textTone: ds.stdcTextTone || null,
    quoteColor: ds.stdcQuoteColor || null,
    settingsOpen: ds.stdcSettings === 'open',
    hasActive: ds.stdcHasActive || null,
    inspectorActive: ds.stdcInspectorActive || null,
  };
}

export function createDiagnostics({
  version = '0.9.1',
  win = globalThis.window,
  doc = win?.document || null,
  storage = null,
  maxEntries = 100,
  maxBreadcrumbs = 30,
  autoInstall = true,
} = {}) {
  const effectiveStorage = storage || (() => {
    try {
      return win?.localStorage || null;
    } catch {
      return null;
    }
  })();

  const sessionId = generateSessionId();
  let seq = 0;
  let crumbSeq = 0;
  const entries = [];
  const breadcrumbs = [];
  let lastCrash = readStoredCrash(effectiveStorage);
  const listeners = new Set();

  let boundStore = null;
  let boundDomMover = null;
  let boundSafety = null;
  let reentrant = false;

  let installed = false;
  let origConsoleError = null;
  let origConsoleWarn = null;
  let onWindowError = null;
  let onUnhandledRejection = null;

  function notify() {
    for (const fn of listeners) {
      try {
        fn();
      } catch {
        // 避免监听者异常造成递归错误
      }
    }
  }

  function record({
    level = 'info',
    event = 'log',
    message = '',
    stack = null,
    origin = null,
    entryPoint = 'runtime',
    meta = null,
  } = {}) {
    const cleanMsg = sanitizeText(message, 600);
    const cleanStack = stack ? sanitizeText(stack, 1200) : null;
    const resolvedOrigin = origin || classifyOrigin(cleanMsg, cleanStack || '');
    const entry = {
      seq: ++seq,
      ts: new Date().toISOString(),
      level,
      origin: resolvedOrigin,
      entryPoint,
      event: sanitizeText(event, 60),
      message: cleanMsg || '(empty)',
      stack: cleanStack,
      meta: meta && typeof meta === 'object' ? meta : null,
    };
    entries.push(entry);
    if (entries.length > maxEntries) {
      entries.splice(0, entries.length - maxEntries);
    }
    notify();
    return entry;
  }

  function recordApiError({ endpoint = 'unknown', status = null, message = '' } = {}) {
    const safeEndpoint = sanitizeText(String(endpoint), 120);
    const statusLabel = status !== null && status !== undefined ? `HTTP ${status}` : 'network_error';
    const msg = `${safeEndpoint} (${statusLabel})${message ? `: ${sanitizeText(message, 240)}` : ''}`;
    return record({
      level: 'error',
      event: 'api_error',
      origin: 'st-dc',
      entryPoint: 'bridge',
      message: msg,
      meta: { endpoint: safeEndpoint, status },
    });
  }

  function recordCrash(error, { entryPoint = 'runtime' } = {}) {
    const isErr = error instanceof Error;
    const msg = sanitizeText(isErr ? `${error.name || 'Error'}: ${error.message || ''}` : String(error), 600);
    const stack = isErr && error.stack ? sanitizeText(error.stack, 1200) : null;
    const entry = record({
      level: 'error',
      event: 'fatal_error',
      origin: 'st-dc',
      entryPoint,
      message: msg,
      stack,
    });
    lastCrash = {
      ts: entry.ts,
      sessionId,
      version,
      entryPoint,
      message: entry.message,
      stack: entry.stack,
    };
    writeStoredCrash(effectiveStorage, lastCrash);
    notify();
    return lastCrash;
  }

  function breadcrumb(action, detail = '') {
    const item = {
      seq: ++crumbSeq,
      ts: new Date().toISOString(),
      action: sanitizeText(action, 60),
      detail: detail ? sanitizeText(detail, 140) : '',
    };
    breadcrumbs.push(item);
    if (breadcrumbs.length > maxBreadcrumbs) {
      breadcrumbs.splice(0, breadcrumbs.length - maxBreadcrumbs);
    }
    notify();
    return item;
  }

  function install() {
    if (installed || !win) return;
    installed = true;

    onWindowError = (event) => {
      const msg = event?.message || (event?.error instanceof Error ? event.error.message : 'Script error');
      if (/ResizeObserver loop/i.test(String(msg))) return;
      const loc = event?.filename ? `${event.filename}:${event.lineno || 0}:${event.colno || 0}` : '';
      const rawStack = event?.error?.stack || loc || null;
      record({
        level: 'error',
        event: 'window_error',
        entryPoint: 'window',
        message: msg,
        stack: rawStack,
      });
    };

    onUnhandledRejection = (event) => {
      const reason = event?.reason;
      const isErr = reason instanceof Error;
      record({
        level: 'error',
        event: 'unhandled_rejection',
        entryPoint: 'window',
        message: isErr ? `${reason.name || 'Error'}: ${reason.message || ''}` : String(reason ?? 'Unhandled promise rejection'),
        stack: isErr ? reason.stack : null,
      });
    };

    win.addEventListener?.('error', onWindowError);
    win.addEventListener?.('unhandledrejection', onUnhandledRejection);

    if (win.console && typeof win.console.error === 'function') {
      origConsoleError = win.console.error;
      win.console.error = function stdcWrappedConsoleError(...args) {
        if (!reentrant) {
          reentrant = true;
          try {
            const { message, stack } = serializeConsoleArgs(args);
            record({
              level: 'error',
              event: 'console_error',
              entryPoint: 'console',
              message,
              stack,
            });
          } finally {
            reentrant = false;
          }
        }
        return origConsoleError.apply(this, args);
      };
    }

    if (win.console && typeof win.console.warn === 'function') {
      origConsoleWarn = win.console.warn;
      win.console.warn = function stdcWrappedConsoleWarn(...args) {
        if (!reentrant) {
          reentrant = true;
          try {
            const { message, stack } = serializeConsoleArgs(args);
            if (classifyOrigin(message, stack || '') === 'st-dc') {
              record({
                level: 'warn',
                event: 'console_warn',
                entryPoint: 'console',
                origin: 'st-dc',
                message,
                stack,
              });
            }
          } finally {
            reentrant = false;
          }
        }
        return origConsoleWarn.apply(this, args);
      };
    }
  }

  function destroy() {
    if (!installed || !win) return;
    installed = false;
    if (onWindowError) win.removeEventListener?.('error', onWindowError);
    if (onUnhandledRejection) win.removeEventListener?.('unhandledrejection', onUnhandledRejection);
    if (origConsoleError && win.console) win.console.error = origConsoleError;
    if (origConsoleWarn && win.console) win.console.warn = origConsoleWarn;
    onWindowError = null;
    onUnhandledRejection = null;
    origConsoleError = null;
    origConsoleWarn = null;
    listeners.clear();
  }

  function getSummary() {
    let errors = 0;
    let warnings = 0;
    let stDcErrors = 0;
    for (const e of entries) {
      if (e.level === 'error') {
        errors++;
        if (e.origin === 'st-dc') stDcErrors++;
      } else if (e.level === 'warn') {
        warnings++;
      }
    }
    return {
      total: entries.length,
      errors,
      warnings,
      stDcErrors,
      hasLastCrash: Boolean(lastCrash),
    };
  }

  function collectReport() {
    const vv = win?.visualViewport;
    const nav = win?.navigator || {};
    return {
      generatedAt: new Date().toISOString(),
      sessionId,
      version,
      stVersion: collectStVersion(doc),
      environment: {
        userAgent: sanitizeText(nav.userAgent || 'unknown', 220),
        platform: sanitizeText(nav.platform || 'unknown', 60),
        language: sanitizeText(nav.language || 'unknown', 30),
        touchPoints: Number.isFinite(nav.maxTouchPoints) ? nav.maxTouchPoints : null,
        viewport: {
          innerWidth: win?.innerWidth ?? null,
          innerHeight: win?.innerHeight ?? null,
          dpr: win?.devicePixelRatio ?? null,
          visualViewport: vv
            ? {
                width: Math.round(vv.width),
                height: Math.round(vv.height),
                scale: Number(vv.scale?.toFixed?.(2) ?? 1),
                offsetTop: Math.round(vv.offsetTop || 0),
              }
            : null,
        },
      },
      layoutState: collectLayoutState(doc, boundStore),
      extensions: collectExtensions(win, doc, boundSafety),
      domHealth: collectDomHealth(win, doc, boundDomMover),
      lastCrash,
      summary: getSummary(),
      entries: [...entries],
      breadcrumbs: [...breadcrumbs],
    };
  }

  async function copyReport({ targetDoc = doc, targetWin = win } = {}) {
    const text = formatDiagnosticsMarkdown(collectReport());
    if (targetWin?.navigator?.clipboard?.writeText) {
      try {
        await targetWin.navigator.clipboard.writeText(text);
        return { ok: true, method: 'clipboard', error: null, length: text.length, text };
      } catch {
        // 局域网 HTTP 环境或权限受限时降级至 execCommand
      }
    }
    if (targetDoc?.body && typeof targetDoc.execCommand === 'function') {
      const ta = targetDoc.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none;';
      targetDoc.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        ta.setSelectionRange?.(0, text.length);
        const copied = targetDoc.execCommand('copy');
        if (copied) {
          return { ok: true, method: 'execCommand', error: null, length: text.length, text };
        }
      } catch (err) {
        return { ok: false, method: null, error: err instanceof Error ? err.message : String(err), length: text.length, text };
      } finally {
        ta.remove();
      }
    }
    return { ok: false, method: null, error: '当前浏览器环境不支持自动复制，请改用「下载日志 (.txt)」', length: text.length, text };
  }

  function downloadReport({ targetDoc = doc, targetWin = win } = {}) {
    if (!targetDoc?.body || typeof Blob === 'undefined' || !targetWin?.URL?.createObjectURL) {
      return { ok: false, filename: null, error: '当前环境不支持文件下载' };
    }
    const report = collectReport();
    const text = formatDiagnosticsMarkdown(report);
    const pad = (n) => String(n).padStart(2, '0');
    const now = new Date();
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const filename = `st-dc-diagnostics-v${version}-${stamp}.txt`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = targetWin.URL.createObjectURL(blob);
    const a = targetDoc.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    targetDoc.body.appendChild(a);
    try {
      a.click();
      return { ok: true, filename, error: null };
    } catch (err) {
      return { ok: false, filename: null, error: err instanceof Error ? err.message : String(err) };
    } finally {
      a.remove();
      setTimeout(() => targetWin.URL.revokeObjectURL(url), 1500);
    }
  }

  function clear() {
    entries.length = 0;
    breadcrumbs.length = 0;
    lastCrash = null;
    try {
      effectiveStorage?.removeItem?.(LAST_CRASH_KEY);
    } catch {
      // 忽略存储异常
    }
    notify();
  }

  if (autoInstall) install();

  return {
    sessionId,
    version,
    install,
    destroy,
    bindRuntime({ store = null, domMover = null, safety = null } = {}) {
      boundStore = store;
      boundDomMover = domMover;
      if (safety) boundSafety = safety;
    },
    bindSafety(safety) {
      boundSafety = safety;
    },
    unbindRuntime() {
      boundStore = null;
      boundDomMover = null;
    },
    record,
    recordApiError,
    recordCrash,
    breadcrumb,
    getEntries: () => [...entries],
    getBreadcrumbs: () => [...breadcrumbs],
    getLastCrash: () => (lastCrash ? { ...lastCrash } : null),
    getSummary,
    collectReport,
    formatMarkdown: () => formatDiagnosticsMarkdown(collectReport()),
    buildIssueUrl: (repoUrl = DEFAULT_REPO_URL) => buildGithubIssueUrl(collectReport(), { repoUrl }),
    copyReport,
    downloadReport,
    clear,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function formatDiagnosticsMarkdown(report) {
  const vp = report.environment?.viewport || {};
  const vv = vp.visualViewport;
  const vpText = `${vp.innerWidth ?? '?'}x${vp.innerHeight ?? '?'} (DPR ${vp.dpr ?? '?'})${
    vv ? ` · visualViewport ${vv.width}x${vv.height} @${vv.scale}x` : ''
  }`;
  const ls = report.layoutState || {};
  const ext = report.extensions || { enabled: [], disabled: [], claudeWebConflict: false };
  const dom = report.domHealth || { mounted: false, activeMoves: null, stylesheets: [], anchors: {} };
  const summary = report.summary || { total: 0, errors: 0, warnings: 0, stDcErrors: 0 };

  const lines = [
    `### ST-DC 诊断报告 (v${report.version})`,
    `- **生成时间**: ${report.generatedAt}`,
    `- **会话 ID**: \`${report.sessionId}\``,
    `- **酒馆版本**: ${report.stVersion || '未检测到'}`,
    `- **客户端**: ${report.environment?.userAgent || 'unknown'}`,
    `- **视口尺寸**: ${vpText}`,
    `- **界面状态**: enabled=\`${ls.enabled ?? '?'}\` | layout=\`${ls.resolvedLayout ?? '?'}\` (pref=\`${ls.layout ?? '?'}\`) | theme=\`${ls.resolvedTheme ?? '?'}\` | chatStyle=\`${ls.chatStyle ?? '?'}\` | width=\`${ls.chatWidth ?? '?'}\` | font=\`${ls.chatFont ?? '?'}\` | hasActive=\`${ls.hasActive ?? 'unknown'}\``,
    `- **异常统计**: 共 ${summary.total} 条（错误 ${summary.errors}，其中 ST-DC ${summary.stDcErrors}；警告 ${summary.warnings}）`,
    `- **已加载扩展 (${ext.enabled.length})**: ${ext.enabled.length > 0 ? ext.enabled.join(', ') : '未检测到'}`,
    `- **已禁用扩展 (${ext.disabled.length})**: ${ext.disabled.length > 0 ? ext.disabled.join(', ') : '无'}`,
    `- **Claude Web 冲突**: ${ext.claudeWebConflict ? '是（已触发退让）' : '否'}`,
    '',
    '#### DOM 与样式健康检查',
    `- 主壳挂载: ${dom.mounted ? '正常 (#stdc-app)' : '未挂载'} | 活跃 DOM 搬运数: ${dom.activeMoves ?? '未连接'} | 欢迎面板可见: ${dom.welcomePanelVisible === null ? '无节点' : (dom.welcomePanelVisible ? '可见(异常)' : '已隐藏')}`,
  ];

  if (Array.isArray(dom.stylesheets) && dom.stylesheets.length > 0) {
    const cssStatus = dom.stylesheets.map((s) => `${s.file}:${s.loaded ? 'ok' : 'FAILED'}`).join(', ');
    lines.push(`- 样式表状态: ${cssStatus}`);
  }
  const anchorEntries = Object.entries(dom.anchors || {});
  if (anchorEntries.length > 0) {
    lines.push(`- 关键节点坐标: ${anchorEntries.map(([k, v]) => `${k}=${v}`).join(' | ')}`);
  }

  if (report.lastCrash) {
    lines.push(
      '',
      '#### 上次崩溃记录（已跨刷新保留）',
      `- 时间: ${report.lastCrash.ts} | 入口: \`${report.lastCrash.entryPoint}\` | 版本: v${report.lastCrash.version}`,
      '```text',
      report.lastCrash.message,
      ...(report.lastCrash.stack ? [report.lastCrash.stack] : []),
      '```',
    );
  }

  const recentBreadcrumbs = (report.breadcrumbs || []).slice(-20);
  if (recentBreadcrumbs.length > 0) {
    lines.push('', `#### 最近操作轨迹 (${recentBreadcrumbs.length})`);
    lines.push('```text');
    for (const b of recentBreadcrumbs) {
      const t = b.ts.slice(11, 23);
      lines.push(`[${t}] ${b.action}${b.detail ? ` (${b.detail})` : ''}`);
    }
    lines.push('```');
  }

  const recentEntries = (report.entries || []).slice(-40);
  lines.push('', `#### 捕获日志 (${recentEntries.length})`);
  if (recentEntries.length === 0) {
    lines.push('_当前会话未捕获到异常日志。_');
  } else {
    lines.push('```text');
    for (const e of recentEntries) {
      const t = e.ts.slice(11, 23);
      lines.push(`[${t}] [${e.level.toUpperCase()}] [${e.origin}/${e.entryPoint}] ${e.event}: ${e.message}`);
      if (e.stack) {
        const stackLines = String(e.stack).split('\n').slice(0, 6).map((l) => `  ${l.trim()}`);
        lines.push(...stackLines);
      }
    }
    lines.push('```');
  }

  lines.push('', '> 本报告由 ST-DC 自动脱敏生成，已屏蔽域名/IP/密钥且不含聊天与角色卡内容。');
  return lines.join('\n');
}

export function buildGithubIssueUrl(report, { repoUrl = DEFAULT_REPO_URL } = {}) {
  const base = `${repoUrl.replace(/\/$/, '')}/issues/new`;
  const url = new URL(base);
  const ls = report.layoutState || {};
  const vp = report.environment?.viewport || {};
  const firstErr = (report.entries || []).find((e) => e.level === 'error' && e.origin === 'st-dc')
    || (report.entries || []).find((e) => e.level === 'error')
    || report.lastCrash;

  const titleHint = firstErr
    ? `[Bug] v${report.version}: ${sanitizeText(firstErr.message, 60)}`
    : `[Bug] v${report.version} (${ls.resolvedLayout || 'unknown'} / ${ls.resolvedTheme || 'unknown'}): `;

  url.searchParams.set('template', 'bug_report.yml');
  url.searchParams.set('title', titleHint);
  url.searchParams.set(
    'version',
    `ST-DC v${report.version} | ${report.stVersion || 'ST 未知版本'} | ${ls.resolvedLayout || '?'} ${vp.innerWidth ?? '?'}x${vp.innerHeight ?? '?'}`,
  );
  return url.toString();
}
