import { svgIcon } from '../core/icons.js?v=0.9.2';
import { createAvatarElement } from './shell.js?v=0.9.2';

export const RAIL_WORKSPACES = Object.freeze([
  { tabId: 'character', title: '角色卡与群聊管理', icon: 'users' },
  { tabId: 'api', title: 'API 连接与模型', icon: 'plug' },
  { tabId: 'presets', title: 'AI 预设与采样', icon: 'sliders' },
  { tabId: 'worldinfo', title: '世界书 (World Info)', icon: 'book' },
  { tabId: 'extensions', title: '扩展管理', icon: 'puzzle' },
]);

export function mountGuildRail({
  container,
  doc = globalThis.document,
  store,
  bridge,
  onSelectRail,
  onOpenSettingsTab,
  onOpenCreateMenu,
}) {
  let recentSaveCounts = new Map();

  function setRecentMeta({ saveCounts = null } = {}) {
    recentSaveCounts = saveCounts instanceof Map ? saveCounts : new Map();
    render();
  }
  function createRailItem({
    key,
    title,
    selected,
    unread = false,
    badge = null,
    contentEl,
    extraClass = '',
    onClick,
  }) {
    const row = doc.createElement('div');
    row.className = `stdc-rail-item ${selected ? 'is-active' : ''} ${unread ? 'is-unread' : ''} ${extraClass}`.trim();

    const pill = doc.createElement('span');
    pill.className = 'stdc-rail-pill';
    pill.setAttribute('aria-hidden', 'true');

    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'stdc-rail-btn';
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.setAttribute('aria-current', selected ? 'page' : 'false');
    btn.dataset.railKey = key;
    btn.appendChild(contentEl);
    btn.addEventListener('click', onClick);

    row.append(pill, btn);

    if (badge !== null && badge !== undefined && badge !== '') {
      const badgeEl = doc.createElement('span');
      badgeEl.className = 'stdc-rail-badge';
      badgeEl.textContent = String(badge);
      row.appendChild(badgeEl);
    }

    return row;
  }

  function render() {
    const rawSelection = store.get('railSelection') || 'dm';
    const selection = rawSelection.startsWith('tag:') ? 'dm' : rawSelection;
    const settingsOpen = Boolean(store.get('settingsOpen'));
    const activeSettingsTab = store.get('settingsTab') || 'appearance';
    const characters = bridge.getCharacters();
    const groups = bridge.getGroups();
    const activeEntity = bridge.getActiveEntity();

    container.textContent = '';

    const scroll = doc.createElement('div');
    scroll.className = 'stdc-rail-scroll';

    // 1. 顶部私信/全部角色入口（Blurple 圆角方块，对应 Discord 左上角蓝紫图标）
    const dmIcon = doc.createElement('span');
    dmIcon.className = 'stdc-rail-glyph';
    dmIcon.innerHTML = svgIcon('dm', 'stdc-ico stdc-ico--lg');

    scroll.appendChild(
      createRailItem({
        key: 'dm',
        title: '消息与全部角色',
        selected: !settingsOpen && selection === 'dm',
        contentEl: dmIcon,
        extraClass: 'stdc-rail-item--dm',
        onClick: () => onSelectRail('dm'),
      }),
    );

    // 2. 仅常驻「已收藏角色」与「群聊服务器」（不镜像右侧近期对话，彻底消除双栏重复）
    const favChars = characters.filter((c) => bridge.isFavCharacter(c));
    if (favChars.length > 0 || groups.length > 0) {
      const dividerFav = doc.createElement('div');
      dividerFav.className = 'stdc-rail-sep';
      scroll.appendChild(dividerFav);
    }

    for (const char of favChars) {
      const key = `char:${char.avatar}`;
      const isActiveChat = activeEntity?.kind === 'character' && activeEntity.avatar === char.avatar;
      const saveCount = recentSaveCounts.get(char.avatar) || 0;
      const av = createAvatarElement(doc, {
        url: bridge.getAvatarUrl(char.avatar),
        name: char.name,
        size: 48,
        shape: 'rail',
      });
      scroll.appendChild(
        createRailItem({
          key,
          title: saveCount > 1 ? `已收藏 · ${char.name} (${saveCount} 个近期存档)` : `已收藏 · ${char.name}`,
          selected: !settingsOpen && selection === key,
          unread: isActiveChat && selection !== key,
          badge: saveCount > 1 ? saveCount : null,
          contentEl: av,
          onClick: () => onSelectRail(key),
        }),
      );
    }

    for (const group of groups) {
      const key = `group:${group.id}`;
      const isActiveChat = activeEntity?.kind === 'group' && activeEntity.id === String(group.id);
      const memberCount = Array.isArray(group.members) ? group.members.length : 0;
      const av = createAvatarElement(doc, {
        url: group.avatar_url || null,
        name: group.name,
        size: 48,
        shape: 'rail',
        className: 'stdc-avatar--group',
      });
      scroll.appendChild(
        createRailItem({
          key,
          title: `群聊 · ${group.name} (${memberCount} 位成员)`,
          selected: !settingsOpen && selection === key,
          unread: isActiveChat && selection !== key,
          badge: memberCount > 0 ? memberCount : null,
          contentEl: av,
          onClick: () => onSelectRail(key),
        }),
      );
    }

    // 3. 酒馆核心独立工作区快捷入口（一键直达 API / 预设 / 世界书 / 扩展，替代原生顶栏）
    const sepTools = doc.createElement('div');
    sepTools.className = 'stdc-rail-sep';
    scroll.appendChild(sepTools);

    for (const tool of RAIL_WORKSPACES) {
      const glyph = doc.createElement('span');
      glyph.className = 'stdc-rail-glyph';
      glyph.innerHTML = svgIcon(tool.icon, 'stdc-ico stdc-ico--md');
      scroll.appendChild(
        createRailItem({
          key: `tool:${tool.tabId}`,
          title: tool.title,
          selected: settingsOpen && activeSettingsTab === tool.tabId,
          contentEl: glyph,
          extraClass: 'stdc-rail-item--tool',
          onClick: () => onOpenSettingsTab?.(tool.tabId),
        }),
      );
    }

    // 4. 底部快速新建/导入角色卡按钮
    const sepBottom = doc.createElement('div');
    sepBottom.className = 'stdc-rail-sep';
    scroll.appendChild(sepBottom);

    const plusIcon = doc.createElement('span');
    plusIcon.className = 'stdc-rail-glyph';
    plusIcon.innerHTML = svgIcon('plus', 'stdc-ico stdc-ico--lg');

    scroll.appendChild(
      createRailItem({
        key: '__create__',
        title: '创建或导入角色卡 / 群聊',
        selected: false,
        contentEl: plusIcon,
        extraClass: 'stdc-rail-item--action',
        onClick: (event) => onOpenCreateMenu?.(event.currentTarget),
      }),
    );

    container.appendChild(scroll);
  }

  render();
  return { render, setRecentMeta };
}
