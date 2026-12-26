import { parseEscapeParams, STORAGE_PREFIX } from './state.js?v=0.9.1';
import { createDiagnostics } from './diagnostics.js?v=0.9.1';

export function detectClaudeWebConflict(win = globalThis.window) {
  const doc = win?.document;
  const root = doc?.documentElement;
  if (!win || !root) return false;
  if (win.__claudeSafety?.state?.enabled === true) return true;
  if (root.hasAttribute('data-cw-v4')) return true;
  if (root.dataset.claudeEnabled === 'on') return true;
  return false;
}

export async function installSafety({ version = '0.1.0', win = globalThis.window } = {}) {
  if (win.__stdcSafety) return win.__stdcSafety;

  const doc = win.document;
  const storage = (() => {
    try {
      return win.localStorage;
    } catch {
      return null;
    }
  })();

  // 1. 优先应用 URL 逃生口参数，确保在读取启用状态前生效
  const escapeOverrides = parseEscapeParams(win.location?.search || '');
  for (const [key, value] of Object.entries(escapeOverrides)) {
    try {
      storage?.setItem(STORAGE_PREFIX + key, value);
    } catch {
      // 无痕模式或存储满时忽略，仍在本次会话内存中生效
    }
  }

  // 清理 URL 中的一次性控制参数，避免用户分享链接误触发
  if (Object.keys(escapeOverrides).length > 0 && win.history?.replaceState) {
    try {
      const cleaned = new URL(win.location.href);
      cleaned.searchParams.delete('st_dc');
      cleaned.searchParams.delete('st_dc_layout');
      cleaned.searchParams.delete('st_dc_theme');
      win.history.replaceState(win.history.state, '', cleaned.href);
    } catch {
      // 忽略 history 限制
    }
  }

  let enabled = escapeOverrides.enabled
    ? escapeOverrides.enabled === 'on'
    : (() => {
        try {
          return storage?.getItem(STORAGE_PREFIX + 'enabled') !== 'off';
        } catch {
          return true;
        }
      })();

  let conflictDetected = detectClaudeWebConflict(win);
  let runtime = null;
  let lastError = null;
  let shadowRoot = null;
  let hostEl = null;
  let diagStatusText = '';

  const diagnostics = createDiagnostics({ version, win, doc, storage });
  win.__stdcDiagnostics = diagnostics;
  diagnostics.breadcrumb('safety_init', `enabled=${enabled ? 'on' : 'off'},conflict=${conflictDetected ? 'yes' : 'no'}`);
  if (conflictDetected) {
    diagnostics.record({
      level: 'warn',
      event: 'claude_web_conflict',
      origin: 'st-dc',
      entryPoint: 'safety',
      message: '检测到同时启用了 Claude Web 美化，ST-DC 已自动暂停接管',
    });
  }

  function renderPanel() {
    if (!shadowRoot) return;
    const statusText = shadowRoot.getElementById('stdc-safety-status');
    const toggleBtn = shadowRoot.getElementById('stdc-safety-toggle');
    const conflictBox = shadowRoot.getElementById('stdc-safety-conflict');
    const errorBox = shadowRoot.getElementById('stdc-safety-error');
    const diagBadge = shadowRoot.getElementById('stdc-safety-diag-badge');
    const diagFeedback = shadowRoot.getElementById('stdc-safety-diag-msg');

    if (statusText) {
      if (conflictDetected) {
        statusText.textContent = '已自动暂停接管：检测到当前同时启用了 Claude Web 美化扩展';
        statusText.dataset.tone = 'warn';
      } else if (!enabled) {
        statusText.textContent = '当前状态：已停用（正在使用酒馆原生界面）';
        statusText.dataset.tone = 'muted';
      } else {
        statusText.textContent = `当前状态：已启用 Discord 风格前端 · v${version}`;
        statusText.dataset.tone = 'ok';
      }
    }

    if (toggleBtn) {
      toggleBtn.textContent = enabled ? '停用 Discord 前端并恢复原生' : '重新启用 Discord 前端';
      toggleBtn.dataset.kind = enabled ? 'danger' : 'primary';
    }

    if (conflictBox) {
      conflictBox.hidden = !conflictDetected;
    }

    const summary = diagnostics.getSummary();
    const persistedCrash = diagnostics.getLastCrash();
    if (errorBox) {
      const displayErr = lastError
        ? `运行异常：${lastError instanceof Error ? lastError.message : String(lastError)}`
        : (persistedCrash ? `上次崩溃残留 (${persistedCrash.entryPoint})：${persistedCrash.message}` : '');
      errorBox.hidden = !displayErr;
      if (displayErr) {
        errorBox.textContent = displayErr;
      }
    }

    if (diagBadge) {
      if (summary.errors > 0 || summary.hasLastCrash) {
        diagBadge.hidden = false;
        diagBadge.textContent = summary.errors > 0 ? `${summary.errors} 条异常` : '含崩溃记录';
      } else {
        diagBadge.hidden = true;
      }
    }

    if (diagFeedback) {
      diagFeedback.hidden = !diagStatusText;
      diagFeedback.textContent = diagStatusText;
    }
  }

  function setEnabled(nextEnabled, reload = true) {
    enabled = Boolean(nextEnabled);
    try {
      storage?.setItem(STORAGE_PREFIX + 'enabled', enabled ? 'on' : 'off');
    } catch {
      // 忽略存储限制
    }
    if (!enabled && runtime) {
      try {
        runtime.destroy();
      } catch (err) {
        console.error('[ST-DC] 卸载主界面时发生异常:', err);
      }
      runtime = null;
    }
    renderPanel();
    if (reload) {
      const nextUrl = new URL(win.location.href);
      nextUrl.searchParams.set('st_dc', enabled ? 'on' : 'off');
      win.location.assign(nextUrl.href);
    }
  }

  function resetAllSettings() {
    if (storage) {
      try {
        const toRemove = [];
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i);
          if (k && k.startsWith(STORAGE_PREFIX) && k !== `${STORAGE_PREFIX}enabled`) {
            toRemove.push(k);
          }
        }
        for (const k of toRemove) storage.removeItem(k);
      } catch {
        // 忽略存储异常
      }
    }
    win.location.reload();
  }

  function mountSafetyPanel() {
    if (!doc?.body) return;
    if (!hostEl) {
      hostEl = doc.createElement('div');
      hostEl.id = 'stdc-safety-host';
      hostEl.style.cssText = 'display:block;width:100%;margin:8px 0;box-sizing:border-box;';
      shadowRoot = hostEl.attachShadow({ mode: 'open' });
      shadowRoot.innerHTML = `
        <style>
          :host { display: block; font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
          .card {
            background: #1e1f22;
            color: #f2f3f5;
            border: 1px solid rgba(255,255,255,0.1);
            border-radius: 10px;
            padding: 12px 14px;
            box-sizing: border-box;
          }
          .head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            margin-bottom: 6px;
          }
          .title { font-size: 14px; font-weight: 700; color: #f2f3f5; }
          .head-badges { display: inline-flex; align-items: center; gap: 6px; }
          .badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: #5865f2; color: #fff; font-weight: 600; }
          .badge-err { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: rgba(242, 63, 66, 0.2); color: #ff9a9c; border: 1px solid rgba(242, 63, 66, 0.45); font-weight: 600; }
          .diag-msg { margin: 8px 0 0; font-size: 12px; color: #82d8ae; line-height: 1.45; }
          .status { font-size: 12px; color: #b5bac1; margin: 0 0 10px; line-height: 1.5; }
          .status[data-tone="ok"] { color: #57f287; }
          .status[data-tone="warn"] { color: #f0b232; }
          .alert {
            margin: 0 0 10px;
            padding: 8px 10px;
            border-radius: 8px;
            font-size: 12px;
            line-height: 1.5;
            background: rgba(240, 178, 50, 0.14);
            border: 1px solid rgba(240, 178, 50, 0.45);
            color: #fde6b0;
          }
          .error {
            margin: 0 0 10px;
            padding: 8px 10px;
            border-radius: 8px;
            font-size: 12px;
            background: rgba(242, 63, 66, 0.16);
            border: 1px solid rgba(242, 63, 66, 0.5);
            color: #ffb8b9;
          }
          .actions { display: flex; flex-wrap: wrap; gap: 8px; }
          button {
            appearance: none;
            border: none;
            border-radius: 6px;
            padding: 7px 12px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: opacity 0.15s ease;
          }
          button:hover { opacity: 0.9; }
          button[data-kind="primary"] { background: #5865f2; color: #fff; }
          button[data-kind="danger"] { background: #da373c; color: #fff; }
          button.secondary { background: #2b2d31; color: #dbdee1; border: 1px solid rgba(255,255,255,0.12); }
          .hint { margin: 8px 0 0; font-size: 11px; color: #949ba4; }
          code { background: rgba(255,255,255,0.08); padding: 1px 4px; border-radius: 4px; color: #dbdee1; }
        </style>
        <div class="card">
          <div class="head">
            <span class="title">Discord 风格前端 (ST-DC)</span>
            <span class="head-badges">
              <span id="stdc-safety-diag-badge" class="badge-err" hidden></span>
              <span class="badge">安全控制</span>
            </span>
          </div>
          <p id="stdc-safety-status" class="status"></p>
          <div id="stdc-safety-conflict" class="alert" hidden>
            检测到同时启用了 <strong>Claude Web</strong> 美化。两个独立前端会争夺酒馆页面布局，ST-DC 已自动暂停接管以保护你的界面。请先在「扩展管理」停用其中一个后刷新页面。
          </div>
          <div id="stdc-safety-error" class="error" hidden></div>
          <div class="actions">
            <button id="stdc-safety-toggle" type="button"></button>
            <button id="stdc-safety-reset" type="button" class="secondary">重置外观与布局设置</button>
            <button id="stdc-safety-copy-diag" type="button" class="secondary">复制诊断报告</button>
            <button id="stdc-safety-download-diag" type="button" class="secondary">下载日志 (.txt)</button>
          </div>
          <p id="stdc-safety-diag-msg" class="diag-msg" hidden></p>
          <p class="hint">网址逃生口：在酒馆网址后附加 <code>?st_dc=off</code> 可随时停用，<code>?st_dc_layout=pc</code> 或 <code>mobile</code> 可切换布局。</p>
        </div>
      `;

      shadowRoot.getElementById('stdc-safety-toggle')?.addEventListener('click', () => {
        setEnabled(!enabled, true);
      });
      shadowRoot.getElementById('stdc-safety-reset')?.addEventListener('click', () => {
        resetAllSettings();
      });
      shadowRoot.getElementById('stdc-safety-copy-diag')?.addEventListener('click', async () => {
        const res = await diagnostics.copyReport({ targetDoc: doc, targetWin: win });
        diagStatusText = res.ok
          ? `已复制脱敏诊断报告（${res.length} 字符），可直接粘贴反馈`
          : (res.error || '复制失败，请改用「下载日志 (.txt)」');
        renderPanel();
      });
      shadowRoot.getElementById('stdc-safety-download-diag')?.addEventListener('click', () => {
        const res = diagnostics.downloadReport({ targetDoc: doc, targetWin: win });
        diagStatusText = res.ok ? `已下载：${res.filename}` : (res.error || '下载失败');
        renderPanel();
      });
    }

    const parent = doc.getElementById('extensions_settings2') || doc.getElementById('extensions_settings');
    if (parent && hostEl.parentElement !== parent) {
      parent.prepend(hostEl);
    } else if (!parent && conflictDetected && hostEl.parentElement !== doc.body) {
      hostEl.style.cssText = 'position:fixed;right:14px;bottom:14px;width:min(400px,calc(100vw - 28px));z-index:2147483647;';
      doc.body.append(hostEl);
    }

    if (conflictDetected && !doc.getElementById('stdc-conflict-toast')) {
      const toast = doc.createElement('div');
      toast.id = 'stdc-conflict-toast';
      toast.setAttribute('role', 'alert');
      toast.style.cssText = [
        'position:fixed',
        'right:14px',
        'bottom:14px',
        'width:min(380px,calc(100vw - 28px))',
        'padding:12px 14px',
        'border-radius:10px',
        'background:#1e1f22',
        'color:#f2f3f5',
        'border:1px solid #f0b232',
        'box-shadow:0 10px 28px rgba(0,0,0,0.55)',
        'font:13px/1.5 system-ui,-apple-system,"PingFang SC",sans-serif',
        'z-index:2147483646',
      ].join(';');
      toast.innerHTML = '<strong style="display:block;color:#f0b232;margin-bottom:4px;">ST-DC 已自动暂停接管</strong><div style="color:#dbdee1;">检测到当前同时启用了 Claude Web 美化，已退让以避免界面冲突。请前往「扩展管理」仅保留其中一个。</div>';
      const closeBtn = doc.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '我知道了';
      closeBtn.style.cssText = 'margin-top:8px;padding:4px 10px;border:none;border-radius:6px;background:#2b2d31;color:#f2f3f5;cursor:pointer;font-size:12px;';
      closeBtn.addEventListener('click', () => toast.remove());
      toast.appendChild(closeBtn);
      doc.body.appendChild(toast);
    }

    renderPanel();
  }

  // 监测动态出现的 #extensions_settings2 以及后加载的 claude-web 冲突标记
  if (doc?.documentElement) {
    const attrObserver = new MutationObserver(() => {
      if (!conflictDetected && detectClaudeWebConflict(win)) {
        conflictDetected = true;
        if (runtime) {
          try {
            runtime.destroy();
          } catch (err) {
            console.error('[ST-DC] 冲突自动退让失败:', err);
          }
          runtime = null;
        }
        mountSafetyPanel();
      }
    });
    attrObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['data-cw-v4', 'data-claude-enabled'],
    });
  }

  const startMountWatch = () => {
    mountSafetyPanel();
    if (!doc?.body) return;
    const domObserver = new MutationObserver(() => {
      const parent = doc.getElementById('extensions_settings2') || doc.getElementById('extensions_settings');
      if (parent && hostEl && hostEl.parentElement !== parent) {
        hostEl.style.cssText = 'display:block;width:100%;margin:8px 0;box-sizing:border-box;';
        parent.prepend(hostEl);
        renderPanel();
      }
    });
    domObserver.observe(doc.body, { childList: true, subtree: true });
  };

  if (doc?.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', startMountWatch, { once: true });
  } else {
    startMountWatch();
  }

  const api = {
    version,
    diagnostics,
    shouldStart() {
      conflictDetected = detectClaudeWebConflict(win);
      renderPanel();
      return enabled && !conflictDetected;
    },
    isEnabled() {
      return enabled;
    },
    hasConflict() {
      return conflictDetected;
    },
    bindRuntime(instance) {
      runtime = instance;
      renderPanel();
    },
    disable(reload = true) {
      setEnabled(false, reload);
    },
    enable(reload = true) {
      setEnabled(true, reload);
    },
    resetAllSettings,
    reportError(error, entryPoint = 'runtime') {
      lastError = error;
      diagnostics.recordCrash(error, { entryPoint });
      mountSafetyPanel();
      renderPanel();
    },
  };

  diagnostics.bindSafety(api);
  diagnostics.subscribe(() => renderPanel());
  win.__stdcSafety = api;
  return api;
}
