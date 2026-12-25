import { svgIcon } from '../core/icons.js';
import { createAvatarElement } from './shell.js';

export function mountGuildRail({
  container,
  doc = globalThis.document,
  store,
  bridge,
  onSelectRail,
  onOpenCreateMenu,
}) {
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
    const selection = store.get('railSelection') || 'dm';
    const characters = bridge.getCharacters();
    const groups = bridge.getGroups();
    const tags = bridge.getTags();
    const tagMap = bridge.getTagMap();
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

    // 2. 收藏角色（Fav Characters）优先展示在左侧轨道
    const favChars = characters.filter((c) => bridge.isFavCharacter(c));
    for (const char of favChars) {
      const key = `char:${char.avatar}`;
      const isActiveChat = activeEntity?.kind === 'character' && activeEntity.avatar === char.avatar;
      const av = createAvatarElement(doc, {
        url: bridge.getAvatarUrl(char.avatar),
        name: char.name,
        size: 48,
        shape: 'rail',
      });
      scroll.appendChild(
        createRailItem({
          key,
          title: `角色 · ${char.name}`,
          selected: selection === key,
          unread: isActiveChat && selection !== key,
          contentEl: av,
          onClick: () => onSelectRail(key),
        }),
      );
    }

    // 3. 群聊服务器（Groups）
    if (groups.length > 0 && favChars.length > 0) {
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

    // 4. 有成员归属的标签文件夹（Tag Folders）
    const tagCounts = new Map();
    for (const tagIds of Object.values(tagMap)) {
      if (!Array.isArray(tagIds)) continue;
      for (const tid of tagIds) {
        const sid = String(tid);
        tagCounts.set(sid, (tagCounts.get(sid) || 0) + 1);
      }
    }
    const populatedTags = tags.filter((t) => (tagCounts.get(String(t.id)) || 0) > 0).slice(0, 12);

    if (populatedTags.length > 0) {
      const sep = doc.createElement('div');
      sep.className = 'stdc-rail-sep';
      scroll.appendChild(sep);

      for (const tag of populatedTags) {
        const key = `tag:${tag.id}`;
        const count = tagCounts.get(String(tag.id)) || 0;
        const folder = doc.createElement('span');
        folder.className = 'stdc-rail-folder';
        if (tag.color) folder.style.setProperty('--folder-accent', tag.color);
        folder.innerHTML = svgIcon('folder', 'stdc-ico');
        const labelSpan = doc.createElement('span');
        labelSpan.className = 'stdc-rail-folder-char';
        labelSpan.textContent = Array.from(String(tag.name || '#'))[0] || '#';
        folder.appendChild(labelSpan);

        scroll.appendChild(
          createRailItem({
            key,
            title: `标签文件夹 · ${tag.name} (${count})`,
            selected: selection === key,
            badge: count > 1 ? count : null,
            contentEl: folder,
            extraClass: 'stdc-rail-item--folder',
            onClick: () => onSelectRail(key),
          }),
        );
      }
    }

    // 5. 底部快速新建/导入角色卡按钮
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
  return { render };
}
