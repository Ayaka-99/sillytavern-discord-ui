import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeText,
  classifyOrigin,
  createDiagnostics,
  formatDiagnosticsMarkdown,
  buildGithubIssueUrl,
} from '../../src/core/diagnostics.js';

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

test('sanitizeText redacts origins, LAN IPs, API tokens, query secrets, and OS user paths', () => {
  const raw = [
    'Failed at https://admin:secret@192.168.1.42:8000/scripts/extensions/third-party/st-dc/src/index.js?v=0.9.0&token=abc123456',
    'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig',
    'key=sk-proj-abcdefghijklmnopqrstuvwxyz123456',
    'google=AIzaSyD1234567890abcdefGHIJKLmnop',
    'path=/home/alice/SillyTavern/public/script.js and C:\\Users\\Alice\\st\\app.js',
    'tailscale 100.64.12.99:8000',
  ].join('\n');

  const clean = sanitizeText(raw);

  assert.ok(!clean.includes('192.168.1.42'), 'LAN IP should be redacted');
  assert.ok(!clean.includes('admin:secret'), 'URL credentials should be redacted');
  assert.ok(!clean.includes('abc123456'), 'secret query param should be redacted');
  assert.ok(clean.includes('/scripts/extensions/third-party/st-dc/src/index.js?v=0.9.0'), 'safe module path and ?v should remain readable');
  assert.ok(!clean.includes('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), 'Bearer token should be redacted');
  assert.ok(!clean.includes('sk-proj-abcdefghijklmnopqrstuvwxyz123456'), 'sk- key should be redacted');
  assert.ok(!clean.includes('AIzaSyD1234567890abcdefGHIJKLmnop'), 'AIza key should be redacted');
  assert.ok(!clean.includes('/home/alice/'), 'Linux home path should be redacted');
  assert.ok(!clean.includes('C:\\Users\\Alice\\'), 'Windows user path should be redacted');
  assert.ok(!clean.includes('100.64.12.99'), 'bare IPv4 should be redacted');
});

test('classifyOrigin distinguishes st-dc, third-party extensions, and sillytavern core', () => {
  assert.equal(classifyOrigin('[ST-DC] 切换对话失败', ''), 'st-dc');
  assert.equal(classifyOrigin('TypeError', 'at foo (<origin>/scripts/extensions/third-party/st-dc/src/index.js:42:5)'), 'st-dc');
  assert.equal(classifyOrigin('TypeError', 'at bar (<origin>/scripts/extensions/third-party/sillytavern-discord-ui/src/index.js:12:3)'), 'st-dc');
  assert.equal(classifyOrigin('Boom', 'at baz (<origin>/scripts/extensions/third-party/RUBY/index.js:10:1)'), 'third-party');
  assert.equal(classifyOrigin('Boom', 'at fn (<origin>/scripts/world-info.js:100:2)'), 'sillytavern');
  assert.equal(classifyOrigin('Unknown error', ''), 'unknown');
});

test('createDiagnostics enforces ring buffer caps, persists last crash, and clears cleanly', () => {
  const storage = createMemoryStorage();
  const fakeWin = {
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 3,
    navigator: { userAgent: 'Mozilla/5.0 TestMobile', platform: 'Linux', maxTouchPoints: 5, language: 'zh-CN' },
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
    console: { error() {}, warn() {} },
  };

  const diag = createDiagnostics({ version: '0.9.0', win: fakeWin, storage, maxEntries: 5, maxBreadcrumbs: 3 });

  for (let i = 0; i < 8; i++) {
    diag.record({ level: 'info', event: `evt_${i}`, message: `msg ${i}`, origin: 'st-dc' });
  }
  assert.equal(diag.getEntries().length, 5);
  assert.equal(diag.getEntries()[0].event, 'evt_3');
  assert.equal(diag.getEntries()[4].event, 'evt_7');

  for (let i = 0; i < 5; i++) {
    diag.breadcrumb(`step_${i}`, `detail_${i}`);
  }
  assert.equal(diag.getBreadcrumbs().length, 3);
  assert.equal(diag.getBreadcrumbs()[0].action, 'step_2');

  diag.recordCrash(new Error('Fatal crash at http://192.168.0.8:8000/api?token=secret123'), { entryPoint: 'loader' });
  const persisted = diag.getLastCrash();
  assert.ok(persisted);
  assert.equal(persisted.entryPoint, 'loader');
  assert.ok(!persisted.message.includes('192.168.0.8'));
  assert.ok(!persisted.message.includes('secret123'));

  // Reload simulation: new diagnostics instance should still read persisted lastCrash
  const diagAfterReload = createDiagnostics({ version: '0.9.0', win: fakeWin, storage });
  assert.equal(diagAfterReload.getLastCrash()?.entryPoint, 'loader');

  diagAfterReload.clear();
  assert.equal(diagAfterReload.getEntries().length, 0);
  assert.equal(diagAfterReload.getBreadcrumbs().length, 0);
  assert.equal(diagAfterReload.getLastCrash(), null);
});

test('formatDiagnosticsMarkdown & buildGithubIssueUrl produce privacy-safe, structured reports', () => {
  const report = {
    generatedAt: '2026-12-26T03:30:00.000Z',
    sessionId: 'sess-ab12',
    version: '0.9.0',
    stVersion: "SillyTavern 1.19.0 'release'",
    environment: {
      userAgent: 'Mozilla/5.0 Test',
      platform: 'Linux',
      language: 'zh-CN',
      touchPoints: 5,
      viewport: { innerWidth: 390, innerHeight: 844, dpr: 3, visualViewport: { width: 390, height: 844, scale: 1, offsetTop: 0 } },
    },
    layoutState: {
      enabled: 'on',
      layout: 'auto',
      resolvedLayout: 'mobile',
      theme: 'auto',
      resolvedTheme: 'onyx',
      chatStyle: 'bubble',
      chatWidth: 'cozy',
      chatFont: 'sans',
      textTone: 'soft',
      quoteColor: 'gold',
      settingsOpen: true,
      settingsTab: 'diagnostics',
    },
    extensions: {
      enabled: ['third-party/st-dc', 'third-party/RUBY'],
      disabled: ['third-party/claude-web'],
      claudeWebConflict: false,
    },
    domHealth: {
      mounted: true,
      activeMoves: 1,
      stylesheets: [{ file: '../styles/tokens.css', loaded: true }],
      anchors: { '#sheld': '390x792 @ 0,52' },
    },
    lastCrash: null,
    summary: { total: 1, errors: 1, warnings: 0, stDcErrors: 1 },
    entries: [
      {
        seq: 1,
        ts: '2026-12-26T03:29:59.000Z',
        level: 'error',
        origin: 'st-dc',
        entryPoint: 'runtime',
        event: 'api_error',
        message: 'POST /api/chats/recent failed (HTTP 500)',
        stack: null,
      },
    ],
    breadcrumbs: [
      { seq: 1, ts: '2026-12-26T03:29:50.000Z', action: 'open_settings', detail: 'tab=diagnostics' },
    ],
  };

  const md = formatDiagnosticsMarkdown(report);
  assert.ok(md.includes('ST-DC 诊断报告'));
  assert.ok(md.includes('v0.9.0'));
  assert.ok(md.includes('sess-ab12'));
  assert.ok(md.includes('third-party/RUBY'));
  assert.ok(md.includes('POST /api/chats/recent failed (HTTP 500)'));
  assert.ok(md.includes('open_settings'));

  const issueUrl = buildGithubIssueUrl(report, {
    repoUrl: 'https://github.com/Ayaka-99/sillytavern-discord-ui',
  });
  const parsed = new URL(issueUrl);
  assert.equal(parsed.origin + parsed.pathname, 'https://github.com/Ayaka-99/sillytavern-discord-ui/issues/new');
  assert.equal(parsed.searchParams.get('template'), 'bug_report.yml');
  assert.ok(parsed.searchParams.get('version')?.includes('0.9.0'));
  assert.ok(issueUrl.length < 1800, 'GitHub Issue URL must stay compact for mobile browsers');
});

test('createDiagnostics intercepts window errors, rejections, console.error, and filters non-ST-DC warnings', () => {
  const listeners = new Map();
  const forwardedErrors = [];
  const forwardedWarns = [];
  const origErr = (...a) => forwardedErrors.push(a.join(' '));
  const origWarn = (...a) => forwardedWarns.push(a.join(' '));

  const fakeWin = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 1,
    navigator: { userAgent: 'TestDesktop', platform: 'Linux', language: 'zh-CN', maxTouchPoints: 0 },
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
    console: { error: origErr, warn: origWarn },
  };

  const diag = createDiagnostics({ version: '0.9.0', win: fakeWin, storage: createMemoryStorage() });

  // 1. Third-party console.warn should be ignored (no noise), ST-DC warn should be captured
  fakeWin.console.warn('random third-party warning');
  fakeWin.console.warn('[ST-DC] 无法导入测试模块');
  // 2. Any console.error is captured & forwarded untouched
  fakeWin.console.error('Boom from http://10.0.0.5:8000/scripts/extensions/third-party/RUBY/index.js?token=xyz');
  // 3. Window error & unhandledrejection
  listeners.get('error')?.({
    message: 'Uncaught ReferenceError: foo is not defined',
    filename: 'http://192.168.1.9:8000/scripts/extensions/third-party/st-dc/src/index.js?v=0.9.0',
    lineno: 88,
    colno: 12,
  });
  listeners.get('unhandledrejection')?.({
    reason: new Error('Promise rejected with key sk-test-1234567890abcdef'),
  });

  const entries = diag.getEntries();
  assert.equal(entries.length, 4);
  assert.equal(entries[0].level, 'warn');
  assert.equal(entries[0].origin, 'st-dc');
  assert.equal(entries[1].origin, 'third-party');
  assert.ok(!entries[1].message.includes('10.0.0.5'));
  assert.ok(!entries[1].message.includes('xyz'));
  assert.equal(entries[2].origin, 'st-dc');
  assert.ok(entries[2].stack.includes('/scripts/extensions/third-party/st-dc/src/index.js?v=0.9.0:88:12'));
  assert.ok(!entries[3].message.includes('sk-test-1234567890abcdef'));
  assert.equal(forwardedWarns.length, 2, 'original console.warn must still receive all calls');
  assert.equal(forwardedErrors.length, 1, 'original console.error must still receive all calls');

  diag.destroy();
  assert.equal(fakeWin.console.error, origErr, 'destroy must restore original console.error');
  assert.equal(fakeWin.console.warn, origWarn, 'destroy must restore original console.warn');
  assert.equal(listeners.size, 0, 'destroy must remove global window listeners');
});
