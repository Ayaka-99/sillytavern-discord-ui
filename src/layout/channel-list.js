import { svgIcon } from '../core/icons.js?v=0.9.2';
import {
  buildChatBranchTree,
  formatChannelLabel,
  formatRelativeZh,
  parseStTimestamp,
  stripJsonlExt,
} from '../core/time-format.js?v=0.9.2';
import { stripMarkup } from '../core/search-utils.js?v=0.9.2';
import { createAvatarElement } from './shell.js?v=0.9.2';

export function dedupeRecentByEntity(items) {
  const byEntity = new Map();
  const order = [];
  for (const item of items || []) {
    const key = item.kind === 'group' ? `group:${item.group}` : `char:${item.avatar}`;
    const existing = byEntity.get(key);
    if (!existing) {
      const entry = { ...item, saveCount: 1 };
      byEntity.set(key, entry);
      order.push(entry);
    } else {
      existing.saveCount += 1;
      if (item.pinned && !existing.pinned) existing.pinned = true;
    }
  }
  return order;
}

export function mountChannelList({
  container,
  doc = globalThis.document,
  store,
  bridge,
  onSelectRail,
  onOpenChat,
  onOpenInspector,
  onOpenCreateMenu,
  onOpenCharacterManager,
  onRecentLoaded,
}) {
  let recentCache = { ok: true, error: null, items: [], loaded: false };
  let channelCache = { key: null, ok: true, error: null, items: [], loading: false };
  let searchQuery = '';
  let searchExpanded = false;
  let searchState = { loading: false, error: null, items: [] };
  let searchDebounce = null;
  let searchAbort = null;
  let pendingDeleteKey = null;
  let pendingDeleteTimer = null;
  const collapsedCategories = new Set();

  function clearPendingDelete() {
    pendingDeleteKey = null;
    if (pendingDeleteTimer) {
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = null;
    }
  }

  function createDeleteSaveButton({ isGroup, entity, fileName, listEl }) {
    const bare = stripJsonlExt(fileName);
    const delKey = `${isGroup ? `group:${entity.id}` : `char:${entity.avatar}`}:${bare}`;
    const isConfirming = pendingDeleteKey === delKey;

    const delBtn = doc.createElement('button');
    delBtn.type = 'button';
    delBtn.className = `stdc-mini-icon-btn stdc-mini-icon-btn--danger ${isConfirming ? 'is-confirming' : ''}`.trim();
    delBtn.dataset.deleteSave = bare;
    delBtn.title = isConfirming ? '再次点击确认删除该存档' : '删除此存档';
    delBtn.setAttribute('aria-label', isConfirming ? '确认删除此存档' : '删除此存档');
    delBtn.innerHTML = isConfirming
      ? '<span>确认删</span>'
      : svgIcon('trash', 'stdc-ico stdc-ico--xs');

    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (pendingDeleteKey !== delKey) {
        clearPendingDelete();
        pendingDeleteKey = delKey;
        pendingDeleteTimer = setTimeout(() => {
          pendingDeleteKey = null;
          pendingDeleteTimer = null;
          renderChannelListBody(listEl, entity, isGroup);
        }, 4000);
        renderChannelListBody(listEl, entity, isGroup);
        return;
      }

      clearPendingDelete();
      delBtn.disabled = true;
      const res = await bridge.deleteChatSave({
        kind: isGroup ? 'group' : 'character',
        avatar: isGroup ? '' : entity.avatar,
        group: isGroup ? String(entity.id) : '',
        file: bare,
      });
      if (!res.ok) {
        delBtn.disabled = false;
        return;
      }
      await Promise.all([
        refreshChannels(store.get('railSelection')),
        refreshRecent(),
      ]);
    });
    return delBtn;
  }

  async function refreshRecent() {
    const result = await bridge.fetchRecentChats(60);
    recentCache = { ...result, loaded: true };
    if (result.ok && Array.isArray(result.items)) {
      const avatars = [];
      const saveCounts = new Map();
      for (const item of result.items) {
        if (item.kind === 'character' && item.avatar) {
          const prev = saveCounts.get(item.avatar) || 0;
          if (prev === 0) avatars.push(item.avatar);
          saveCounts.set(item.avatar, prev + 1);
        }
      }
      onRecentLoaded?.({ avatars, saveCounts });
    }
    if (store.get('railSelection') === 'dm') render();
  }

  async function refreshChannels(selectionKey) {
    if (!selectionKey || selectionKey === 'dm' || selectionKey.startsWith('tag:')) return;
    channelCache = { key: selectionKey, ok: true, error: null, items: [], loading: true };
    render();

    let result;
    if (selectionKey.startsWith('char:')) {
      const avatar = selectionKey.slice('char:'.length);
      result = await bridge.fetchCharacterChats(avatar);
    } else if (selectionKey.startsWith('group:')) {
      const groupId = selectionKey.slice('group:'.length);
      const group = bridge.getGroups().find((g) => String(g.id) === groupId);
      result = group
        ? await bridge.fetchGroupChats(group)
        : { ok: false, error: '找不到该群聊', items: [] };
    } else {
      return;
    }

    if (store.get('railSelection') !== selectionKey) return;
    channelCache = { key: selectionKey, ...result, loading: false };
    render();
  }

  function triggerFullTextSearch(query) {
    if (searchDebounce) clearTimeout(searchDebounce);
    if (searchAbort) {
      searchAbort.abort();
      searchAbort = null;
    }
    const trimmed = query.trim();
    if (!trimmed) {
      searchState = { loading: false, error: null, items: [] };
      renderListOnly();
      return;
    }
    // 1. 先立即做本地名称/预览过滤，2. 320ms 后发起酒馆全文聊天记录搜索
    renderListOnly();
    searchDebounce = setTimeout(async () => {
      const ac = new AbortController();
      searchAbort = ac;
      searchState = { loading: true, error: null, items: [] };
      renderListOnly();

      const res = await bridge.searchAllChats(trimmed, { signal: ac.signal });
      if (ac.signal.aborted) return;
      searchState = { loading: false, error: res.error, items: res.items };
      renderListOnly();
    }, 320);
  }

  function createDmRow({
    avatarUrl,
    name,
    preview,
    timeMs,
    tags = [],
    isGroup = false,
    isActive = false,
    isPinned = false,
    onOpen,
    onOpenChannels,
    onTogglePin,
    snippet = null,
    twinsCount = 1,
    saveCount = 1,
  }) {
    const row = doc.createElement('div');
    row.className = `stdc-dm-row ${isActive ? 'is-active' : ''}`.trim();
    row.setAttribute('role', 'button');
    row.tabIndex = 0;

    const avWrap = doc.createElement('div');
    avWrap.className = 'stdc-dm-avatar-wrap';
    avWrap.appendChild(createAvatarElement(doc, { url: avatarUrl, name, size: 40 }));

    const status = doc.createElement('span');
    status.className = `stdc-status-dot ${isActive ? 'is-online' : 'is-offline'}`;
    avWrap.appendChild(status);

    const body = doc.createElement('div');
    body.className = 'stdc-dm-body';

    const top = doc.createElement('div');
    top.className = 'stdc-dm-top';

    const nameEl = doc.createElement('span');
    nameEl.className = 'stdc-dm-name';
    nameEl.textContent = name;
    top.appendChild(nameEl);

    if (isGroup) {
      const badge = doc.createElement('span');
      badge.className = 'stdc-tag-chip stdc-tag-chip--group';
      badge.textContent = '群聊';
      top.appendChild(badge);
    } else if (tags.length > 0) {
      const firstTag = tags[0];
      const chip = doc.createElement('span');
      chip.className = 'stdc-tag-chip';
      if (firstTag.color) chip.style.setProperty('--chip-accent', firstTag.color);
      chip.textContent = firstTag.name;
      top.appendChild(chip);
    }

    if (saveCount > 1) {
      const countBadge = doc.createElement('button');
      countBadge.type = 'button';
      countBadge.className = 'stdc-save-count-pill';
      countBadge.textContent = `${saveCount}存档`;
      countBadge.title = `点击查看该角色的 ${saveCount} 个存档频道`;
      if (onOpenChannels) {
        countBadge.addEventListener('click', (e) => {
          e.stopPropagation();
          onOpenChannels();
        });
      }
      top.appendChild(countBadge);
    }

    const rel = formatRelativeZh(timeMs);
    if (rel) {
      const timeEl = doc.createElement('span');
      timeEl.className = 'stdc-dm-time';
      timeEl.textContent = rel;
      top.appendChild(timeEl);
    }

    const sub = doc.createElement('div');
    sub.className = 'stdc-dm-preview';
    if (snippet) {
      const pre = doc.createTextNode(snippet.pre);
      const mark = doc.createElement('mark');
      mark.className = 'stdc-search-hit';
      mark.textContent = snippet.hit;
      const post = doc.createTextNode(snippet.post);
      sub.append(pre, mark, post);
      if (twinsCount > 1) {
        const twinPill = doc.createElement('span');
        twinPill.className = 'stdc-twin-pill';
        twinPill.textContent = `+${twinsCount - 1}分支`;
        sub.appendChild(twinPill);
      }
    } else {
      const clean = preview ? stripMarkup(preview) : null;
      sub.textContent = clean || '暂无对话预览';
      if (!clean) sub.classList.add('is-empty');
    }

    body.append(top, sub);
    row.append(avWrap, body);

    const actions = doc.createElement('div');
    actions.className = 'stdc-dm-actions';

    if (onOpenChannels) {
      const chBtn = doc.createElement('button');
      chBtn.type = 'button';
      chBtn.className = 'stdc-mini-icon-btn';
      chBtn.title = '查看该角色的所有存档频道';
      chBtn.setAttribute('aria-label', `查看 ${name} 的存档频道`);
      chBtn.innerHTML = svgIcon('hash', 'stdc-ico stdc-ico--xs');
      chBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onOpenChannels();
      });
      actions.appendChild(chBtn);
    }

    if (onTogglePin) {
      const pinBtn = doc.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `stdc-mini-icon-btn ${isPinned ? 'is-pinned' : ''}`.trim();
      pinBtn.title = isPinned ? '取消置顶' : '置顶对话';
      pinBtn.setAttribute('aria-label', isPinned ? '取消置顶' : '置顶对话');
      pinBtn.innerHTML = svgIcon('pin', 'stdc-ico stdc-ico--xs');
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onTogglePin();
      });
      actions.appendChild(pinBtn);
    }

    if (actions.childNodes.length > 0) row.appendChild(actions);

    const handleActivate = () => onOpen?.();
    row.addEventListener('click', handleActivate);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleActivate();
      }
    });
    return row;
  }

  function renderDmListInto(listEl) {
    listEl.textContent = '';
    const active = bridge.getActiveEntity();
    const tab = store.get('dmTab') || 'recent';
    const q = searchQuery.trim().toLowerCase();

    if (q) {
      // 搜索模式：先显示本地角色/群聊命中，再显示全文存档搜索命中
      const chars = bridge.getCharacters().filter((c) => c.name?.toLowerCase().includes(q));
      const groups = bridge.getGroups().filter((g) => g.name?.toLowerCase().includes(q));

      if (chars.length > 0 || groups.length > 0) {
        const heading = doc.createElement('div');
        heading.className = 'stdc-list-section-title';
        heading.textContent = `角色与群聊 (${chars.length + groups.length})`;
        listEl.appendChild(heading);

        for (const group of groups) {
          listEl.appendChild(
            createDmRow({
              avatarUrl: group.avatar_url || null,
              name: group.name,
              preview: group.description || `${group.members?.length || 0} 位群成员`,
              timeMs: group.date_last_chat || null,
              isGroup: true,
              isActive: active?.kind === 'group' && active.id === String(group.id),
              onOpen: () => onOpenChat({ kind: 'group', group: String(group.id) }),
              onOpenChannels: () => onSelectRail(`group:${group.id}`),
            }),
          );
        }

        for (const char of chars) {
          listEl.appendChild(
            createDmRow({
              avatarUrl: bridge.getAvatarUrl(char.avatar),
              name: char.name,
              preview: char.first_mes || char.data?.creator_notes || null,
              timeMs: char.date_last_chat || null,
              tags: bridge.getEntityTags(char.avatar),
              isActive: active?.kind === 'character' && active.avatar === char.avatar,
              onOpen: () => onOpenChat({ kind: 'character', avatar: char.avatar }),
              onOpenChannels: () => onSelectRail(`char:${char.avatar}`),
            }),
          );
        }
      }

      const contentHeading = doc.createElement('div');
      contentHeading.className = 'stdc-list-section-title';
      contentHeading.textContent = searchState.loading
        ? '正在检索全部存档记录…'
        : `聊天记录命中 (${searchState.items.length})`;
      listEl.appendChild(contentHeading);

      if (searchState.error) {
        const err = doc.createElement('div');
        err.className = 'stdc-empty-state is-error';
        err.textContent = searchState.error;
        listEl.appendChild(err);
      } else if (!searchState.loading && searchState.items.length === 0 && chars.length === 0 && groups.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'stdc-empty-state';
        empty.textContent = `未找到包含「${searchQuery.trim()}」的角色或聊天记录`;
        listEl.appendChild(empty);
      } else {
        for (const hit of searchState.items) {
          listEl.appendChild(
            createDmRow({
              avatarUrl: hit.avatarUrl,
              name: hit.name,
              timeMs: hit.lastMs,
              isGroup: hit.kind === 'group',
              snippet: hit.snippet,
              twinsCount: hit.twins?.length || 1,
              onOpen: () => onOpenChat(
                hit.kind === 'group'
                  ? { kind: 'group', group: hit.group, file: hit.file }
                  : { kind: 'character', avatar: hit.avatar, file: hit.file },
              ),
            }),
          );
        }
      }
      return;
    }

    // 非搜索模式：近期对话 / 全部角色 / 已收藏
    if (tab === 'recent') {
      if (!recentCache.loaded) {
        const loading = doc.createElement('div');
        loading.className = 'stdc-empty-state';
        loading.textContent = '正在加载近期对话…';
        listEl.appendChild(loading);
        return;
      }
      if (!recentCache.ok) {
        const err = doc.createElement('div');
        err.className = 'stdc-empty-state is-error';
        err.textContent = recentCache.error || '近期对话加载失败';
        listEl.appendChild(err);
        return;
      }
      if (recentCache.items.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'stdc-empty-state';
        empty.textContent = '还没有近期对话，点击上方「全部角色」或「+」开始新聊天。';
        listEl.appendChild(empty);
        return;
      }

      const groupedRecent = dedupeRecentByEntity(recentCache.items);
      for (const item of groupedRecent) {
        const isActive = item.kind === 'group'
          ? (active?.kind === 'group' && active.id === item.group)
          : (active?.kind === 'character' && active.avatar === item.avatar);

        listEl.appendChild(
          createDmRow({
            avatarUrl: item.avatarUrl,
            name: item.name,
            preview: item.preview,
            timeMs: item.lastMs,
            tags: item.tags,
            isGroup: item.kind === 'group',
            isActive,
            isPinned: item.pinned,
            saveCount: item.saveCount,
            onOpen: () => onOpenChat(
              item.kind === 'group'
                ? { kind: 'group', group: item.group, file: item.file }
                : { kind: 'character', avatar: item.avatar, file: item.file },
            ),
            onOpenChannels: () => onSelectRail(
              item.kind === 'group' ? `group:${item.group}` : `char:${item.avatar}`,
            ),
            onTogglePin: () => {
              bridge.togglePinnedChat(item);
              void refreshRecent();
            },
          }),
        );
      }
      return;
    }

    const chars = bridge.getCharacters();
    const filtered = tab === 'fav' ? chars.filter((c) => bridge.isFavCharacter(c)) : chars;
    if (filtered.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = tab === 'fav' ? '还没有收藏角色卡' : '酒馆中暂无角色卡';
      listEl.appendChild(empty);
      return;
    }

    const sorted = [...filtered].sort((a, b) => (b.date_last_chat || 0) - (a.date_last_chat || 0));
    for (const char of sorted) {
      const isActive = active?.kind === 'character' && active.avatar === char.avatar;
      listEl.appendChild(
        createDmRow({
          avatarUrl: bridge.getAvatarUrl(char.avatar),
          name: char.name,
          preview: char.data?.creator_notes || char.first_mes || null,
          timeMs: char.date_last_chat || null,
          tags: bridge.getEntityTags(char.avatar),
          isActive,
          onOpen: () => onOpenChat({ kind: 'character', avatar: char.avatar }),
          onOpenChannels: () => onSelectRail(`char:${char.avatar}`),
        }),
      );
    }
  }

  function renderChannelView(selection) {
    const isGroup = selection.startsWith('group:');
    const targetId = isGroup ? selection.slice('group:'.length) : selection.slice('char:'.length);
    const entity = isGroup
      ? bridge.getGroups().find((g) => String(g.id) === targetId)
      : bridge.getCharacters().find((c) => c.avatar === targetId);

    if (!entity) {
      const missing = doc.createElement('div');
      missing.className = 'stdc-empty-state is-error';
      missing.textContent = '找不到对应的角色或群聊，请返回私信列表。';
      container.appendChild(missing);
      return;
    }

    // 顶部服务器式标题栏（对齐实拍图 3：返回消息圆钮 + 大号名称 + >）
    const header = doc.createElement('div');
    header.className = 'stdc-sidebar-header stdc-sidebar-header--server';

    const backDmBtn = doc.createElement('button');
    backDmBtn.type = 'button';
    backDmBtn.className = 'stdc-circle-btn stdc-circle-btn--sm';
    backDmBtn.title = '返回消息列表';
    backDmBtn.setAttribute('aria-label', '返回消息列表');
    backDmBtn.innerHTML = svgIcon('arrowLeft', 'stdc-ico stdc-ico--sm');
    backDmBtn.addEventListener('click', () => onSelectRail('dm'));

    const titleBtn = doc.createElement('button');
    titleBtn.type = 'button';
    titleBtn.className = 'stdc-server-title-btn';
    titleBtn.innerHTML = `<span class="stdc-server-title-text"></span>${svgIcon('chevronRight', 'stdc-ico stdc-ico--sm')}`;
    titleBtn.querySelector('.stdc-server-title-text').textContent = entity.name;
    titleBtn.addEventListener('click', () => onOpenInspector?.(entity, isGroup ? 'group' : 'character'));
    header.append(backDmBtn, titleBtn);

    // 搜索胶囊 + 两个圆形快捷按钮（对齐实拍图 3）
    const toolbar = doc.createElement('div');
    toolbar.className = 'stdc-server-toolbar';

    const searchWrap = doc.createElement('label');
    searchWrap.className = 'stdc-pill-search';
    searchWrap.innerHTML = svgIcon('search', 'stdc-ico stdc-ico--sm');
    const searchInput = doc.createElement('input');
    searchInput.type = 'search';
    searchInput.placeholder = '搜索存档频道';
    searchInput.value = searchQuery;
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      renderChannelListBody(listEl, entity, isGroup);
    });
    searchWrap.appendChild(searchInput);

    const newChatBtn = doc.createElement('button');
    newChatBtn.type = 'button';
    newChatBtn.className = 'stdc-circle-btn';
    newChatBtn.title = '新建存档频道';
    newChatBtn.setAttribute('aria-label', '新建存档频道');
    newChatBtn.innerHTML = svgIcon('plus', 'stdc-ico stdc-ico--sm');
    newChatBtn.addEventListener('click', async () => {
      await onOpenChat(
        isGroup ? { kind: 'group', group: String(entity.id) } : { kind: 'character', avatar: entity.avatar },
        { stayInHub: false },
      );
      bridge.startNewChat();
    });

    const profileBtn = doc.createElement('button');
    profileBtn.type = 'button';
    profileBtn.className = 'stdc-circle-btn';
    profileBtn.title = '查看角色资料卡';
    profileBtn.setAttribute('aria-label', '查看角色资料卡');
    profileBtn.innerHTML = svgIcon('user', 'stdc-ico stdc-ico--sm');
    profileBtn.addEventListener('click', () => onOpenInspector?.(entity, isGroup ? 'group' : 'character'));

    toolbar.append(searchWrap, newChatBtn, profileBtn);

    const listEl = doc.createElement('div');
    listEl.className = 'stdc-sidebar-scroll';
    listEl.dataset.role = 'channel-scroll';

    container.append(header, toolbar, listEl);
    renderChannelListBody(listEl, entity, isGroup);
  }

  function renderChannelListBody(listEl, entity, isGroup) {
    listEl.textContent = '';
    const active = bridge.getActiveEntity();
    const activeChatId = (
      isGroup
        ? active?.kind === 'group' && active.id === String(entity.id)
        : active?.kind === 'character' && active.avatar === entity.avatar
    ) ? active.chatId : null;

    if (channelCache.loading) {
      const loading = doc.createElement('div');
      loading.className = 'stdc-empty-state';
      loading.textContent = '正在读取存档频道…';
      listEl.appendChild(loading);
      return;
    }

    if (!channelCache.ok) {
      const err = doc.createElement('div');
      err.className = 'stdc-empty-state is-error';
      err.textContent = channelCache.error || '读取存档失败';
      listEl.appendChild(err);
      return;
    }

    const q = searchQuery.trim().toLowerCase();
    const rawItems = q
      ? channelCache.items.filter((item) => {
          const label = formatChannelLabel(item.file_name, entity.name).toLowerCase();
          const mes = String(item.mes || '').toLowerCase();
          return label.includes(q) || item.file.toLowerCase().includes(q) || mes.includes(q);
        })
      : channelCache.items;

    const tree = buildChatBranchTree(rawItems);
    const pinnedRoots = tree.filter((node) => node.pinned);
    const normalRoots = tree.filter((node) => !node.pinned);

    function renderCategory(catKey, label, nodes) {
      if (nodes.length === 0) return;
      const isCollapsed = collapsedCategories.has(catKey);
      const catBtn = doc.createElement('button');
      catBtn.type = 'button';
      catBtn.className = `stdc-cat-header ${isCollapsed ? 'is-collapsed' : ''}`.trim();
      catBtn.innerHTML = `<span></span>${svgIcon(isCollapsed ? 'chevronRight' : 'chevronDown', 'stdc-ico stdc-ico--xs')}`;
      catBtn.querySelector('span').textContent = `${label} · ${nodes.length}`;
      catBtn.addEventListener('click', () => {
        if (collapsedCategories.has(catKey)) collapsedCategories.delete(catKey);
        else collapsedCategories.add(catKey);
        renderChannelListBody(listEl, entity, isGroup);
      });
      listEl.appendChild(catBtn);

      if (isCollapsed) return;

      for (const node of nodes) {
        const bare = stripJsonlExt(node.file_name);
        const isCurrent = activeChatId === bare;

        const row = doc.createElement('div');
        row.className = `stdc-channel-row ${isCurrent ? 'is-active' : ''}`.trim();
        row.setAttribute('role', 'button');
        row.tabIndex = 0;
        row.title = node.file_name;

        const topRow = doc.createElement('div');
        topRow.className = 'stdc-channel-row-top';

        const iconSpan = doc.createElement('span');
        iconSpan.className = 'stdc-channel-hash';
        iconSpan.innerHTML = svgIcon('hash', 'stdc-ico stdc-ico--sm');

        const textSpan = doc.createElement('span');
        textSpan.className = 'stdc-channel-name';
        textSpan.textContent = formatChannelLabel(node.file_name, entity.name);

        topRow.append(iconSpan, textSpan);

        const relTime = formatRelativeZh(parseStTimestamp(node.last_mes));
        if (relTime) {
          const timeSpan = doc.createElement('span');
          timeSpan.className = 'stdc-channel-time';
          timeSpan.textContent = relTime;
          topRow.appendChild(timeSpan);
        }

        if (Number.isFinite(node.chat_items) && node.chat_items > 0) {
          const countPill = doc.createElement('span');
          countPill.className = 'stdc-channel-count';
          countPill.textContent = String(node.chat_items);
          topRow.appendChild(countPill);
        }

        const pinBtn = doc.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = `stdc-mini-icon-btn ${node.pinned ? 'is-pinned' : ''}`.trim();
        pinBtn.title = node.pinned ? '取消置顶' : '置顶此存档';
        pinBtn.innerHTML = svgIcon('pin', 'stdc-ico stdc-ico--xs');
        pinBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          bridge.togglePinnedChat({
            group: isGroup ? String(entity.id) : '',
            avatar: isGroup ? '' : entity.avatar,
            file_name: node.file_name,
          });
          void refreshChannels(store.get('railSelection'));
        });
        topRow.appendChild(pinBtn);
        topRow.appendChild(createDeleteSaveButton({ isGroup, entity, fileName: node.file_name, listEl }));

        const previewEl = doc.createElement('div');
        previewEl.className = 'stdc-channel-preview';
        const cleanPreview = node.mes ? stripMarkup(node.mes) : '';
        if (cleanPreview) {
          previewEl.textContent = cleanPreview;
        } else {
          previewEl.textContent = '暂无最近消息';
          previewEl.classList.add('is-empty');
        }

        row.append(topRow, previewEl);

        const openNode = () => onOpenChat(
          isGroup
            ? { kind: 'group', group: String(entity.id), file: bare }
            : { kind: 'character', avatar: entity.avatar, file: bare },
        );
        row.addEventListener('click', openNode);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openNode();
          }
        });
        listEl.appendChild(row);

        // └ 子串/分支节点渲染（对齐实拍图 3 左侧树形连接线 + 最近消息预览）
        if (Array.isArray(node.children) && node.children.length > 0) {
          const branchWrap = doc.createElement('div');
          branchWrap.className = 'stdc-branch-list';
          for (const child of node.children) {
            const childBare = stripJsonlExt(child.file_name);
            const childActive = activeChatId === childBare;
            const bRow = doc.createElement('div');
            bRow.setAttribute('role', 'button');
            bRow.tabIndex = 0;
            bRow.className = `stdc-branch-row ${childActive ? 'is-active' : ''}`.trim();
            bRow.title = child.file_name;

            const connector = doc.createElement('span');
            connector.className = 'stdc-branch-spine';
            connector.setAttribute('aria-hidden', 'true');

            const bBody = doc.createElement('div');
            bBody.className = 'stdc-branch-body';

            const bHead = doc.createElement('div');
            bHead.className = 'stdc-branch-head';
            const bName = doc.createElement('span');
            bName.className = 'stdc-branch-name';
            bName.textContent = formatChannelLabel(child.file_name, entity.name);
            bHead.appendChild(bName);

            const childRel = formatRelativeZh(parseStTimestamp(child.last_mes));
            if (childRel) {
              const cTime = doc.createElement('span');
              cTime.className = 'stdc-channel-time';
              cTime.textContent = childRel;
              bHead.appendChild(cTime);
            }
            if (Number.isFinite(child.chat_items) && child.chat_items > 0) {
              const cCount = doc.createElement('span');
              cCount.className = 'stdc-channel-count';
              cCount.textContent = String(child.chat_items);
              bHead.appendChild(cCount);
            }
            bHead.appendChild(createDeleteSaveButton({ isGroup, entity, fileName: child.file_name, listEl }));
            bBody.appendChild(bHead);

            const childPreview = child.mes ? stripMarkup(child.mes) : '';
            if (childPreview) {
              const bSub = doc.createElement('div');
              bSub.className = 'stdc-branch-preview';
              bSub.textContent = childPreview;
              bBody.appendChild(bSub);
            }

            bRow.append(connector, bBody);
            const openBranch = () => onOpenChat(
              isGroup
                ? { kind: 'group', group: String(entity.id), file: childBare }
                : { kind: 'character', avatar: entity.avatar, file: childBare },
            );
            bRow.addEventListener('click', openBranch);
            bRow.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openBranch();
              }
            });
            branchWrap.appendChild(bRow);
          }
          listEl.appendChild(branchWrap);
        }
      }
    }

    if (tree.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = q ? `未找到匹配「${searchQuery.trim()}」的存档` : '该角色暂无存档频道，点击右上角「+」新建对话';
      listEl.appendChild(empty);
    } else {
      renderCategory('pinned', '置顶存档', pinnedRoots);
      renderCategory('channels', '对话存档', normalRoots);
    }

    // 群聊时附带成员快捷列表
    if (isGroup && Array.isArray(entity.members) && entity.members.length > 0) {
      const chars = bridge.getCharacters();
      const memHeader = doc.createElement('div');
      memHeader.className = 'stdc-list-section-title';
      memHeader.textContent = `群聊成员 · ${entity.members.length}`;
      listEl.appendChild(memHeader);

      for (const avKey of entity.members) {
        const mem = chars.find((c) => c.avatar === avKey);
        if (!mem) continue;
        const mRow = doc.createElement('button');
        mRow.type = 'button';
        mRow.className = 'stdc-member-mini';
        mRow.appendChild(createAvatarElement(doc, {
          url: bridge.getAvatarUrl(mem.avatar),
          name: mem.name,
          size: 28,
        }));
        const mName = doc.createElement('span');
        mName.textContent = mem.name;
        mRow.appendChild(mName);
        mRow.addEventListener('click', () => onOpenInspector?.(mem, 'character'));
        listEl.appendChild(mRow);
      }
    }
  }

  function renderTagView(selection) {
    const tagId = selection.slice('tag:'.length);
    const tag = bridge.getTags().find((t) => String(t.id) === tagId);
    const tagMap = bridge.getTagMap();

    const header = doc.createElement('div');
    header.className = 'stdc-sidebar-header';
    const h2 = doc.createElement('h2');
    h2.className = 'stdc-sidebar-title';
    h2.textContent = tag ? `# ${tag.name}` : '标签文件夹';
    header.appendChild(h2);

    const listEl = doc.createElement('div');
    listEl.className = 'stdc-sidebar-scroll';

    const matchedKeys = new Set(
      Object.entries(tagMap)
        .filter(([, ids]) => Array.isArray(ids) && ids.map(String).includes(tagId))
        .map(([k]) => k),
    );

    const active = bridge.getActiveEntity();
    const chars = bridge.getCharacters().filter((c) => matchedKeys.has(c.avatar));
    const groups = bridge.getGroups().filter((g) => matchedKeys.has(String(g.id)));

    if (chars.length === 0 && groups.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = '该标签下暂无角色或群聊';
      listEl.appendChild(empty);
    } else {
      for (const group of groups) {
        listEl.appendChild(
          createDmRow({
            avatarUrl: group.avatar_url || null,
            name: group.name,
            preview: group.description || null,
            timeMs: group.date_last_chat || null,
            isGroup: true,
            isActive: active?.kind === 'group' && active.id === String(group.id),
            onOpen: () => onOpenChat({ kind: 'group', group: String(group.id) }),
            onOpenChannels: () => onSelectRail(`group:${group.id}`),
          }),
        );
      }
      for (const char of chars) {
        listEl.appendChild(
          createDmRow({
            avatarUrl: bridge.getAvatarUrl(char.avatar),
            name: char.name,
            preview: char.data?.creator_notes || char.first_mes || null,
            timeMs: char.date_last_chat || null,
            tags: bridge.getEntityTags(char.avatar),
            isActive: active?.kind === 'character' && active.avatar === char.avatar,
            onOpen: () => onOpenChat({ kind: 'character', avatar: char.avatar }),
            onOpenChannels: () => onSelectRail(`char:${char.avatar}`),
          }),
        );
      }
    }

    container.append(header, listEl);
  }

  function renderListOnly() {
    const listEl = container.querySelector('[data-role="dm-scroll"]');
    if (listEl) renderDmListInto(listEl);
  }

  function render() {
    const rawSelection = store.get('railSelection') || 'dm';
    const selection = rawSelection.startsWith('tag:') ? 'dm' : rawSelection;
    container.textContent = '';

    if (selection.startsWith('char:') || selection.startsWith('group:')) {
      renderChannelView(selection);
      return;
    }

    // 默认 DM 视图（1:1 对齐手机端实拍图 1 + 桌机 Discord DM 栏）
    const header = doc.createElement('div');
    header.className = 'stdc-sidebar-header';
    const title = doc.createElement('h2');
    title.className = 'stdc-sidebar-title';
    title.textContent = '消息';
    header.appendChild(title);

    const actionsBar = doc.createElement('div');
    actionsBar.className = 'stdc-dm-toolbar';

    const searchToggle = doc.createElement('button');
    searchToggle.type = 'button';
    searchToggle.className = `stdc-circle-btn ${searchExpanded || searchQuery ? 'is-active' : ''}`.trim();
    searchToggle.title = '搜索角色或全文聊天记录';
    searchToggle.setAttribute('aria-label', '搜索角色或全文聊天记录');
    searchToggle.innerHTML = svgIcon('search', 'stdc-ico stdc-ico--sm');
    searchToggle.addEventListener('click', () => {
      searchExpanded = !searchExpanded;
      if (!searchExpanded && searchQuery) {
        searchQuery = '';
        searchState = { loading: false, error: null, items: [] };
      }
      render();
      if (searchExpanded) {
        container.querySelector('.stdc-dm-search-input')?.focus();
      }
    });

    const manageCharBtn = doc.createElement('button');
    manageCharBtn.type = 'button';
    manageCharBtn.className = 'stdc-pill-cta';
    manageCharBtn.title = '打开完整角色卡与群聊管理（编辑 / 导入 / 导出 / 批量删除）';
    manageCharBtn.setAttribute('aria-label', '管理角色卡');
    manageCharBtn.innerHTML = `${svgIcon('users', 'stdc-ico stdc-ico--sm')}<span>管理角色卡</span>`;
    manageCharBtn.addEventListener('click', () => onOpenCharacterManager?.());

    const createBtn = doc.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'stdc-brand-square-btn';
    createBtn.title = '新建或导入角色卡、群聊';
    createBtn.setAttribute('aria-label', '新建或导入角色卡');
    createBtn.innerHTML = svgIcon('plus', 'stdc-ico stdc-ico--sm');
    createBtn.addEventListener('click', (e) => onOpenCreateMenu?.(e.currentTarget));

    actionsBar.append(searchToggle, manageCharBtn, createBtn);

    container.append(header, actionsBar);

    if (searchExpanded || searchQuery || store.get('resolvedLayout') === 'pc') {
      const searchBox = doc.createElement('div');
      searchBox.className = 'stdc-dm-search-box';
      const input = doc.createElement('input');
      input.type = 'search';
      input.className = 'stdc-dm-search-input';
      input.placeholder = '搜索角色、群聊或历史对话…';
      input.value = searchQuery;
      input.addEventListener('input', () => {
        searchQuery = input.value;
        triggerFullTextSearch(searchQuery);
      });
      searchBox.appendChild(input);
      container.appendChild(searchBox);
    }

    // 视图切换标签（近期对话 / 全部角色 / 已收藏）
    const tabs = doc.createElement('div');
    tabs.className = 'stdc-dm-tabs';
    tabs.setAttribute('role', 'tablist');
    const curTab = store.get('dmTab') || 'recent';
    const tabDefs = [
      ['recent', '近期对话'],
      ['all', '全部角色'],
      ['fav', '已收藏'],
    ];
    for (const [id, label] of tabDefs) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `stdc-dm-tab ${curTab === id ? 'is-active' : ''}`.trim();
      btn.setAttribute('aria-selected', curTab === id ? 'true' : 'false');
      btn.textContent = label;
      btn.addEventListener('click', () => {
        store.set({ dmTab: id });
        render();
      });
      tabs.appendChild(btn);
    }
    container.appendChild(tabs);

    const listEl = doc.createElement('div');
    listEl.className = 'stdc-sidebar-scroll';
    listEl.dataset.role = 'dm-scroll';
    container.appendChild(listEl);

    renderDmListInto(listEl);
  }

  function handleSelectionChange(nextSelection) {
    searchQuery = '';
    searchState = { loading: false, error: null, items: [] };
    if (nextSelection === 'dm') {
      render();
      void refreshRecent();
    } else if (nextSelection.startsWith('char:') || nextSelection.startsWith('group:')) {
      void refreshChannels(nextSelection);
    } else {
      render();
    }
  }

  render();
  void refreshRecent();

  return {
    render,
    refreshRecent,
    refreshChannels,
    handleSelectionChange,
    destroy() {
      if (searchDebounce) clearTimeout(searchDebounce);
      if (searchAbort) searchAbort.abort();
    },
  };
}
