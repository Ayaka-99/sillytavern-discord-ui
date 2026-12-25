export function createAvatarElement(doc, { url, name, size = 40, shape = 'circle', className = '' } = {}) {
  const wrap = doc.createElement('span');
  wrap.className = `stdc-avatar stdc-avatar--${shape} ${className}`.trim();
  wrap.style.setProperty('--av-size', `${size}px`);

  const label = (name || '?').trim();
  const initial = Array.from(label)[0]?.toUpperCase() || '?';
  const hue = Array.from(label).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 360, 210);
  wrap.style.setProperty('--av-hue', String(hue));

  const fallback = doc.createElement('span');
  fallback.className = 'stdc-avatar-fallback';
  fallback.textContent = initial;
  wrap.appendChild(fallback);

  if (url) {
    const img = doc.createElement('img');
    img.className = 'stdc-avatar-img';
    img.src = url;
    img.alt = label;
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('error', () => {
      img.remove();
      wrap.classList.add('is-fallback');
    }, { once: true });
    wrap.appendChild(img);
  } else {
    wrap.classList.add('is-fallback');
  }

  return wrap;
}

export function createShell(doc = globalThis.document) {
  const existing = doc.getElementById('stdc-app');
  if (existing) existing.remove();

  const root = doc.createElement('div');
  root.id = 'stdc-app';
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'ST-DC Discord 风格酒馆界面');

  const rail = doc.createElement('nav');
  rail.id = 'stdc-rail';
  rail.className = 'stdc-rail';
  rail.setAttribute('aria-label', '服务器与角色导航栏');

  const sidebar = doc.createElement('aside');
  sidebar.id = 'stdc-sidebar';
  sidebar.className = 'stdc-sidebar';
  sidebar.setAttribute('aria-label', '私信与存档频道列表');

  const chatHeader = doc.createElement('header');
  chatHeader.id = 'stdc-chat-header';
  chatHeader.className = 'stdc-chat-header';

  const inspectorBackdrop = doc.createElement('div');
  inspectorBackdrop.id = 'stdc-inspector-backdrop';
  inspectorBackdrop.className = 'stdc-inspector-backdrop';
  inspectorBackdrop.hidden = true;

  const inspector = doc.createElement('aside');
  inspector.id = 'stdc-inspector';
  inspector.className = 'stdc-inspector';
  inspector.setAttribute('aria-label', '角色资料与对话信息');

  const userDock = doc.createElement('footer');
  userDock.id = 'stdc-user-dock';
  userDock.className = 'stdc-user-dock';
  userDock.setAttribute('aria-label', '当前人设与全局控制栏');

  const settingsLayer = doc.createElement('section');
  settingsLayer.id = 'stdc-settings-layer';
  settingsLayer.className = 'stdc-settings-layer';
  settingsLayer.setAttribute('role', 'dialog');
  settingsLayer.setAttribute('aria-modal', 'true');
  settingsLayer.setAttribute('aria-label', '用户设置');
  settingsLayer.hidden = true;

  const popoverLayer = doc.createElement('div');
  popoverLayer.id = 'stdc-popover-layer';
  popoverLayer.className = 'stdc-popover-layer';

  root.append(
    rail,
    sidebar,
    chatHeader,
    inspectorBackdrop,
    inspector,
    userDock,
    settingsLayer,
    popoverLayer,
  );
  doc.body.appendChild(root);

  return {
    root,
    rail,
    sidebar,
    chatHeader,
    inspectorBackdrop,
    inspector,
    userDock,
    settingsLayer,
    popoverLayer,
    destroy() {
      root.remove();
    },
  };
}
