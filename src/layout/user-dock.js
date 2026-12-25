import { svgIcon } from '../core/icons.js?v=0.8.1';
import { createAvatarElement } from './shell.js?v=0.8.1';

const THEME_CYCLE = ['dark', 'onyx', 'light'];
const THEME_META = {
  dark: { label: '暗夜深灰', icon: 'moon' },
  onyx: { label: '纯黑护眼', icon: 'contrast' },
  light: { label: '日间浅色', icon: 'sun' },
};

export function mountUserDock({
  container,
  popoverLayer,
  doc = globalThis.document,
  store,
  bridge,
  onOpenSettings,
}) {
  let personaPopoverEl = null;

  function closePopover() {
    if (personaPopoverEl) {
      personaPopoverEl.remove();
      personaPopoverEl = null;
    }
  }

  function openPersonaPopover(anchorBtn) {
    if (personaPopoverEl) {
      closePopover();
      return;
    }

    const personas = bridge.getPersonas();
    const pop = doc.createElement('div');
    pop.className = 'stdc-popover stdc-persona-popover';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', '快速切换人设');

    const head = doc.createElement('div');
    head.className = 'stdc-popover-header';
    head.innerHTML = '<span>切换当前人设</span>';
    const manageBtn = doc.createElement('button');
    manageBtn.type = 'button';
    manageBtn.className = 'stdc-link-btn';
    manageBtn.textContent = '人设管理';
    manageBtn.addEventListener('click', () => {
      closePopover();
      onOpenSettings?.('persona');
    });
    head.appendChild(manageBtn);
    pop.appendChild(head);

    const list = doc.createElement('div');
    list.className = 'stdc-popover-list';

    if (personas.list.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = '暂无人设预设，点击右上角「人设管理」创建';
      list.appendChild(empty);
    } else {
      for (const item of personas.list) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `stdc-popover-item ${item.isCurrent ? 'is-active' : ''}`.trim();
        btn.appendChild(createAvatarElement(doc, {
          url: item.avatarUrl,
          name: item.name,
          size: 32,
        }));

        const info = doc.createElement('span');
        info.className = 'stdc-popover-item-text';
        const strong = doc.createElement('strong');
        strong.textContent = item.name;
        info.appendChild(strong);
        if (item.title) {
          const sub = doc.createElement('small');
          sub.textContent = item.title;
          info.appendChild(sub);
        }
        btn.appendChild(info);

        if (item.isCurrent) {
          const check = doc.createElement('span');
          check.className = 'stdc-popover-check';
          check.innerHTML = svgIcon('check', 'stdc-ico stdc-ico--sm');
          btn.appendChild(check);
        }

        btn.addEventListener('click', async () => {
          try {
            await bridge.switchPersona(item.avatarKey);
            closePopover();
            render();
          } catch (error) {
            console.error('[ST-DC] 切换人设失败:', error);
          }
        });
        list.appendChild(btn);
      }
    }

    pop.appendChild(list);
    popoverLayer.appendChild(pop);
    personaPopoverEl = pop;

    const rect = anchorBtn.getBoundingClientRect();
    const bottomGap = Math.max(12, doc.defaultView.innerHeight - rect.top + 8);
    pop.style.left = `${Math.max(10, Math.min(rect.left, doc.defaultView.innerWidth - 290))}px`;
    pop.style.bottom = `${bottomGap}px`;

    const onOutside = (event) => {
      if (!pop.contains(event.target) && !anchorBtn.contains(event.target)) {
        closePopover();
        doc.removeEventListener('pointerdown', onOutside, true);
      }
    };
    setTimeout(() => doc.addEventListener('pointerdown', onOutside, true), 0);
  }

  function render() {
    const personas = bridge.getPersonas();
    const modelLabel = bridge.getCurrentModelLabel();
    const resolvedTheme = store.get('resolvedTheme') || 'dark';
    const themeMeta = THEME_META[resolvedTheme] || THEME_META.dark;
    const displayName = personas.currentName || '未设置人设';
    const subtitle = personas.currentTitle || modelLabel || '点击切换人设或打开设置';

    container.textContent = '';

    const profileBtn = doc.createElement('button');
    profileBtn.type = 'button';
    profileBtn.className = 'stdc-dock-profile';
    profileBtn.title = '切换当前人设';
    profileBtn.setAttribute('aria-haspopup', 'menu');

    const avWrap = doc.createElement('span');
    avWrap.className = 'stdc-dock-avatar-wrap';
    avWrap.appendChild(createAvatarElement(doc, {
      url: personas.currentAvatarUrl,
      name: displayName,
      size: 38,
    }));
    const dot = doc.createElement('span');
    dot.className = 'stdc-status-dot is-online';
    avWrap.appendChild(dot);

    const meta = doc.createElement('span');
    meta.className = 'stdc-dock-meta';

    const nameRow = doc.createElement('span');
    nameRow.className = 'stdc-dock-name-row';

    const nameSpan = doc.createElement('span');
    nameSpan.className = 'stdc-dock-name';
    nameSpan.textContent = displayName;
    nameRow.appendChild(nameSpan);

    const chev = doc.createElement('span');
    chev.className = 'stdc-dock-chev';
    chev.innerHTML = svgIcon('chevronDown', 'stdc-ico stdc-ico--xs');
    nameRow.appendChild(chev);

    const subSpan = doc.createElement('span');
    subSpan.className = 'stdc-dock-sub';
    subSpan.textContent = subtitle;

    meta.append(nameRow, subSpan);
    profileBtn.append(avWrap, meta);
    profileBtn.addEventListener('click', () => openPersonaPopover(profileBtn));

    const controls = doc.createElement('div');
    controls.className = 'stdc-dock-controls';

    const themeBtn = doc.createElement('button');
    themeBtn.type = 'button';
    themeBtn.className = 'stdc-dock-icon-btn';
    themeBtn.title = `切换主题（当前：${themeMeta.label}）`;
    themeBtn.setAttribute('aria-label', `切换主题，当前为${themeMeta.label}`);
    themeBtn.innerHTML = svgIcon(themeMeta.icon, 'stdc-ico stdc-ico--sm');
    themeBtn.addEventListener('click', () => {
      const idx = THEME_CYCLE.indexOf(resolvedTheme);
      const next = THEME_CYCLE[(idx + 1) % THEME_CYCLE.length];
      store.set({ theme: next });
      render();
    });

    const settingsBtn = doc.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'stdc-dock-icon-btn';
    settingsBtn.title = '用户设置（酒馆全部原生设置）';
    settingsBtn.setAttribute('aria-label', '打开用户设置');
    settingsBtn.innerHTML = svgIcon('gear', 'stdc-ico stdc-ico--sm');
    settingsBtn.addEventListener('click', () => {
      closePopover();
      onOpenSettings?.('appearance');
    });

    controls.append(themeBtn, settingsBtn);
    container.append(profileBtn, controls);
  }

  render();
  return {
    render,
    closePopover,
    destroy() {
      closePopover();
    },
  };
}
