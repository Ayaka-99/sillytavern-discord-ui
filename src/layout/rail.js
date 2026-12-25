import { svgIcon } from '../core/icons.js?v=0.3.0';
import { createAvatarElement } from './shell.js?v=0.3.0';

export function mountGuildRail({
  container,
  doc = globalThis.document,
  store,
  bridge,
  onSelectRail,
  onOpenCreateMenu,
}) {
  let recentAvatarOrder = [];
  let recentSaveCounts = new Map();

  function setRecentMeta({ avatars = [], saveCounts = null } = {}) {
    recentAvatarOrder = Array.isArray(avatars) ? avatars.filter(Boolean) : [];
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
    const characters = bridge.getCharacters();
    const groups = bridge.getGroups();
    const activeEntity = bridge.getActiveEntity();

    container.textContent = '';

    const scroll = doc.createElement('div');
    scroll.className = 'stdc-rail-scroll';

    // 1. 顶部私信/近期对话入口（Blurple 圆角方块，对应 Discord 左上角蓝紫图标）
    const dmIcon = doc.createElement('span');
    dmIcon.className = 'stdc-rail-glyph';
    dmIcon.innerHTML = svgIcon('dm', 'stdc-ico stdc-ico--lg');

    scroll.appendChild(
      createRailItem({
        key: 'dm',
        title: '私信与近期对话',
        selected: selection === 'dm',
        contentEl: dmIcon,
        extraClass: 'stdc-rail-item--dm',
        onClick: () => onSelectRail('dm'),
      }),
    );

    const divider1 = doc.createElement('div');
    divider1.className = 'stdc-rail-sep';
    scroll.appendChild(divider1);

    // 2. 左侧纯角色/群聊头像服务器栏：收藏优先，其次按近期对话顺序与最近聊天时间排列（彻底移除低效占位标签文件夹）
    const favChars = characters.filter((c) => bridge.isFavCharacter(c));
    const favSet = new Set(favChars.map((c) => c.avatar));
    const recentRank = new Map(recentAvatarOrder.map((av, idx) => [av, idx]));
    const recentChars = characters
      .filter((c) => !favSet.has(c.avatar))
      .sort((a, b) => {
        const ra = recentRank.has(a.avatar) ? recentRank.get(a.avatar) : Number.MAX_SAFE_INTEGER;
        const rb = recentRank.has(b.avatar) ? recentRank.get(b.avatar) : Number.MAX_SAFE_INTEGER;
        if (ra !== rb) return ra - rb;
        return (Number(b.date_last_chat) || 0) - (Number(a.date_last_chat) || 0);
      });
    const railChars = [...favChars, ...recentChars].slice(0, 18);

    for (const char of railChars) {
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
          title: saveCount > 1 ? `角色 · ${char.name} (${saveCount} 个近期存档)` : `角色 · ${char.name}`,
          selected: selection === key,
          unread: isActiveChat && selection !== key,
          badge: saveCount > 1 ? saveCount : null,
          contentEl: av,
          onClick: () => onSelectRail(key),
        }),
      );
    }

    // 3. 群聊服务器（Groups）
    if (groups.length > 0 && railChars.length > 0) {
      const sep = doc.createElement('div');
      sep.className = 'stdc-rail-sep';
      scroll.appendChild(sep);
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
          selected: selection === key,
          unread: isActiveChat && selection !== key,
          badge: memberCount > 0 ? memberCount : null,
          contentEl: av,
          onClick: () => onSelectRail(key),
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
