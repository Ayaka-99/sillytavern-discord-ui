// ST-DC 零依赖安全启动入口（带版本号文件名以绕过酒馆 express.static max-age=3600 缓存）
const STDC_VERSION = '0.8.5';

function showStartupError(error) {
  const detail = error instanceof Error ? error.message : String(error);
  const message = `ST-DC 加载失败：${detail}。你可以通过访问 ?st_dc=off 立即停用本扩展，或在原生「扩展管理」中重新安装。`;
  console.error('[ST-DC]', message, error);

  const mount = () => {
    if (!document.body || document.getElementById('stdc-startup-error')) return;
    const host = document.createElement('section');
    host.id = 'stdc-startup-error';
    host.setAttribute('role', 'alert');
    host.style.cssText = [
      'display:block!important',
      'box-sizing:border-box!important',
      'padding:14px 16px!important',
      'margin:10px 0!important',
      'border:1px solid #f23f42!important',
      'border-radius:14px!important',
      'background:#1e1f22!important',
      'color:#f2f3f5!important',
      'font:14px/1.5 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif!important',
      'white-space:normal!important',
      'box-shadow:0 8px 24px rgba(0,0,0,0.45)!important',
    ].join(';');

    const title = document.createElement('strong');
    title.textContent = 'Discord 风格前端 (ST-DC) · 启动异常';
    title.style.cssText = 'display:block;margin-bottom:6px;color:#ff8a8c;font-size:15px;';

    const body = document.createElement('p');
    body.textContent = message;
    body.style.cssText = 'margin:0 0 10px;color:#dbdee1;';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';

    const disableBtn = document.createElement('button');
    disableBtn.type = 'button';
    disableBtn.textContent = '停用 ST-DC 并刷新';
    disableBtn.style.cssText = 'padding:7px 14px;border:none;border-radius:9999px;background:#f23f42;color:#fff;cursor:pointer;font-weight:600;';
    disableBtn.addEventListener('click', () => {
      try {
        window.localStorage.setItem('st-dc:enabled', 'off');
      } catch {
        // 忽略无痕模式写入受限，改用 URL 参数逃生
      }
      const next = new URL(window.location.href);
      next.searchParams.set('st_dc', 'off');
      window.location.assign(next.href);
    });

    const reloadBtn = document.createElement('button');
    reloadBtn.type = 'button';
    reloadBtn.textContent = '重新加载酒馆';
    reloadBtn.style.cssText = 'padding:7px 14px;border:1px solid rgba(255,255,255,0.14);border-radius:9999px;background:#2b2d31;color:#f2f3f5;cursor:pointer;';
    reloadBtn.addEventListener('click', () => window.location.reload());

    actions.append(disableBtn, reloadBtn);
    host.append(title, body, actions);

    const place = () => {
      const parent = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
      const target = parent || document.body;
      if (!target) return;
      host.style.position = parent ? '' : 'fixed';
      host.style.bottom = parent ? '' : '14px';
      host.style.right = parent ? '' : '14px';
      host.style.width = parent ? '100%' : 'min(420px, calc(100vw - 28px))';
      host.style.zIndex = parent ? '' : '2147483647';
      if (host.parentElement !== target) target.append(host);
    };
    place();
    new MutationObserver(place).observe(document.body, { subtree: true, childList: true });
  };

  if (document.body) {
    mount();
  } else {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  }
}

try {
  const preload = document.createElement('link');
  preload.rel = 'modulepreload';
  preload.href = new URL(`./src/index.js?v=${STDC_VERSION}`, import.meta.url).href;
  document.head?.append(preload);
} catch {
  // 预加载仅用于优化首屏，失败不影响正常启动
}

void (async () => {
  const { installSafety } = await import(`./src/core/emergency.js?v=${STDC_VERSION}`);
  const safety = await installSafety({ version: STDC_VERSION, win: window });
  if (!safety.shouldStart()) return;

  try {
    const { startStDiscord } = await import(`./src/index.js?v=${STDC_VERSION}`);
    const runtime = await startStDiscord({ version: STDC_VERSION, safety, win: window });
    safety.bindRuntime(runtime);
  } catch (error) {
    console.error('[ST-DC] 主界面启动失败', error);
    safety.reportError(error);
    showStartupError(error);
  }
})().catch(showStartupError);
