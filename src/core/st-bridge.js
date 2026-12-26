import { parseStTimestamp, stripJsonlExt } from './time-format.js?v=0.9.2';
import { extractHitSnippet, groupSearchResults, tokenizeQuery } from './search-utils.js?v=0.9.2';

const PINNED_CHATS_KEY = 'pinnedChats';

function readPinnedMap(ctx, win) {
  try {
    const raw = ctx?.accountStorage?.getItem?.(PINNED_CHATS_KEY)
      ?? win?.localStorage?.getItem?.(PINNED_CHATS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writePinnedMap(ctx, win, map) {
  const serialized = JSON.stringify(map);
  if (ctx?.accountStorage?.setItem) {
    ctx.accountStorage.setItem(PINNED_CHATS_KEY, serialized);
    return true;
  }
  try {
    win?.localStorage?.setItem?.(PINNED_CHATS_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function pinnedChatKey(record) {
  const groupPart = record.group ? `group_${record.group}` : '';
  const charPart = record.avatar ? `char_${record.avatar}` : '';
  const filePart = record.file_name || (record.file ? `${stripJsonlExt(record.file)}.jsonl` : '');
  return `${groupPart}${charPart}_${filePart}`;
}

export function createStBridge(win = globalThis.window, { diagnostics = null } = {}) {
  let groupModulePromise = null;
  let personaModulePromise = null;
  let scriptModulePromise = null;

  function getContext() {
    return win?.SillyTavern?.getContext?.() || null;
  }

  function resolveModuleUrl(relPath) {
    return new URL(relPath, win.document?.baseURI || win.location.href).href;
  }

  async function loadGroupModule() {
    if (!groupModulePromise) {
      groupModulePromise = import(resolveModuleUrl('/scripts/group-chats.js')).catch((error) => {
        console.warn('[ST-DC] 无法导入 /scripts/group-chats.js:', error);
        return null;
      });
    }
    return groupModulePromise;
  }

  async function loadPersonaModule() {
    if (!personaModulePromise) {
      personaModulePromise = import(resolveModuleUrl('/scripts/personas.js')).catch((error) => {
        console.warn('[ST-DC] 无法导入 /scripts/personas.js:', error);
        return null;
      });
    }
    return personaModulePromise;
  }

  function getHeaders() {
    const ctx = getContext();
    if (typeof ctx?.getRequestHeaders === 'function') {
      return ctx.getRequestHeaders();
    }
    return { 'Content-Type': 'application/json' };
  }

  function getAvatarUrl(avatar) {
    if (!avatar) return null;
    const ctx = getContext();
    if (typeof ctx?.getThumbnailUrl === 'function') {
      return ctx.getThumbnailUrl('avatar', avatar);
    }
    return `/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}`;
  }

  function getPersonaAvatarUrl(avatar) {
    if (!avatar) return null;
    const ctx = getContext();
    if (typeof ctx?.getThumbnailUrl === 'function') {
      return ctx.getThumbnailUrl('persona', avatar);
    }
    return `/User Avatars/${encodeURIComponent(avatar)}`;
  }

  function getCharacters() {
    const ctx = getContext();
    return Array.isArray(ctx?.characters) ? ctx.characters : [];
  }

  function getGroups() {
    const ctx = getContext();
    return Array.isArray(ctx?.groups) ? ctx.groups : [];
  }

  function getTags() {
    const ctx = getContext();
    return Array.isArray(ctx?.tags) ? ctx.tags : [];
  }

  function getTagMap() {
    const ctx = getContext();
    return ctx?.tagMap && typeof ctx.tagMap === 'object' ? ctx.tagMap : {};
  }

  function getEntityTags(entityKey) {
    if (!entityKey) return [];
    const tagMap = getTagMap();
    const ids = Array.isArray(tagMap[entityKey]) ? tagMap[entityKey] : [];
    if (ids.length === 0) return [];
    const byId = new Map(getTags().map((t) => [String(t.id), t]));
    return ids.map((id) => byId.get(String(id))).filter(Boolean);
  }

  function isFavCharacter(char) {
    return char?.fav === true || char?.fav === 'true';
  }

  function getCurrentModelLabel() {
    const ctx = getContext();
    if (!ctx) return null;
    try {
      if (typeof ctx.getChatCompletionModel === 'function') {
        const model = ctx.getChatCompletionModel();
        if (model) return String(model);
      }
    } catch {
      // 某些非 Chat Completion 接口可能抛错，走降级读取
    }
    if (ctx.onlineStatus && ctx.onlineStatus !== 'no_connection') {
      return String(ctx.onlineStatus);
    }
    return null;
  }

  function getActiveEntity() {
    const ctx = getContext();
    if (!ctx) return null;
    const groupId = ctx.groupId;
    if (groupId) {
      const group = getGroups().find((g) => String(g.id) === String(groupId));
      if (!group) return null;
      return {
        kind: 'group',
        id: String(group.id),
        name: group.name,
        avatarUrl: group.avatar_url || null,
        chatId: stripJsonlExt(ctx.getCurrentChatId?.() || group.chat_id || ''),
        group,
        members: (Array.isArray(group.members) ? group.members : [])
          .map((av) => getCharacters().find((c) => c.avatar === av))
          .filter(Boolean),
        tags: getEntityTags(String(group.id)),
      };
    }

    const chid = Number(ctx.characterId);
    const char = Number.isInteger(chid) && chid >= 0 ? getCharacters()[chid] : null;
    if (!char) return null;
    return {
      kind: 'character',
      id: chid,
      avatar: char.avatar,
      name: char.name,
      avatarUrl: getAvatarUrl(char.avatar),
      chatId: stripJsonlExt(ctx.getCurrentChatId?.() || char.chat || ''),
      character: char,
      tags: getEntityTags(char.avatar),
    };
  }

  async function fetchRecentChats(max = 50) {
    const ctx = getContext();
    if (!ctx) return { ok: false, error: '酒馆上下文尚未就绪', items: [] };
    const pinned = readPinnedMap(ctx, win);
    try {
      const response = await win.fetch('/api/chats/recent', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ max, pinned }),
        cache: 'no-cache',
      });
      if (!response.ok) {
        diagnostics?.recordApiError({ endpoint: 'POST /api/chats/recent', status: response.status, message: '获取近期对话失败' });
        return { ok: false, error: `获取近期对话失败 (HTTP ${response.status})`, items: [] };
      }
      const raw = await response.json();
      if (!Array.isArray(raw)) {
        return { ok: false, error: '近期对话返回格式异常', items: [] };
      }
      const chars = getCharacters();
      const groups = getGroups();
      const items = raw
        .map((row) => {
          const character = row.avatar ? chars.find((c) => c.avatar === row.avatar) : null;
          const group = row.group ? groups.find((g) => String(g.id) === String(row.group)) : null;
          if (!character && !group) return null;
          const isGroup = Boolean(group);
          const key = pinnedChatKey(row);
          return {
            kind: isGroup ? 'group' : 'character',
            avatar: row.avatar || null,
            group: row.group ? String(row.group) : null,
            file_name: row.file_name,
            file: stripJsonlExt(row.file_name),
            name: isGroup ? group.name : character.name,
            avatarUrl: isGroup ? (group.avatar_url || null) : getAvatarUrl(character.avatar),
            preview: typeof row.mes === 'string' ? row.mes : null,
            lastMs: parseStTimestamp(row.last_mes),
            pinned: Object.prototype.hasOwnProperty.call(pinned, key),
            tags: getEntityTags(isGroup ? String(group.id) : character.avatar),
            fav: isGroup ? Boolean(group.fav) : isFavCharacter(character),
          };
        })
        .filter(Boolean)
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.lastMs ?? 0) - (a.lastMs ?? 0);
        });
      return { ok: true, error: null, items };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      diagnostics?.recordApiError({ endpoint: 'POST /api/chats/recent', status: null, message: msg });
      return { ok: false, error: msg, items: [] };
    }
  }

  async function fetchCharacterChats(avatarUrl) {
    if (!avatarUrl) return { ok: false, error: '缺少角色头像标识', items: [] };
    try {
      const response = await win.fetch('/api/characters/chats', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ avatar_url: avatarUrl }),
      });
      if (!response.ok) {
        diagnostics?.recordApiError({ endpoint: 'POST /api/characters/chats', status: response.status, message: '获取角色存档失败' });
        return { ok: false, error: `获取角色存档失败 (HTTP ${response.status})`, items: [] };
      }
      const data = await response.json();
      if (data && data.error === true) {
        return { ok: false, error: '角色存档读取失败', items: [] };
      }
      const ctx = getContext();
      const pinned = readPinnedMap(ctx, win);
      const list = Object.values(data || {})
        .filter((entry) => entry && typeof entry.file_name === 'string')
        .map((entry) => {
          const record = { avatar: avatarUrl, group: '', file_name: entry.file_name };
          return {
            ...entry,
            file: stripJsonlExt(entry.file_name),
            lastMs: parseStTimestamp(entry.last_mes),
            pinned: Object.prototype.hasOwnProperty.call(pinned, pinnedChatKey(record)),
          };
        })
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return (b.lastMs ?? 0) - (a.lastMs ?? 0);
        });
      return { ok: true, error: null, items: list };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      diagnostics?.recordApiError({ endpoint: 'POST /api/characters/chats', status: null, message: msg });
      return { ok: false, error: msg, items: [] };
    }
  }

  async function fetchGroupChats(group) {
    if (!group || !Array.isArray(group.chats)) {
      return { ok: false, error: '缺少群聊存档信息', items: [] };
    }
    const ctx = getContext();
    const pinned = readPinnedMap(ctx, win);
    const ids = [...group.chats];
    const items = [];
    let cursor = 0;

    async function worker() {
      while (cursor < ids.length) {
        const chatId = ids[cursor++];
        try {
          const response = await win.fetch('/api/chats/group/info', {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify({ id: chatId }),
          });
          if (!response.ok) continue;
          const info = await response.json();
          const fileName = info.file_name || `${chatId}.jsonl`;
          const record = { avatar: '', group: String(group.id), file_name: fileName };
          items.push({
            ...info,
            file_name: fileName,
            file: stripJsonlExt(fileName),
            lastMs: parseStTimestamp(info.last_mes),
            pinned: Object.prototype.hasOwnProperty.call(pinned, pinnedChatKey(record)),
          });
        } catch {
          // 单个损坏群存档不阻塞其余列表
        }
      }
    }

    const workers = Array.from({ length: Math.min(4, ids.length) }, () => worker());
    await Promise.all(workers);

    items.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return (b.lastMs ?? 0) - (a.lastMs ?? 0);
    });
    return { ok: true, error: null, items };
  }

  async function searchAllChats(query, { signal, maxInspect = 24 } = {}) {
    const tokens = tokenizeQuery(query);
    if (tokens.length === 0) return { ok: true, error: null, items: [] };
    const ctx = getContext();
    if (!ctx) return { ok: false, error: '酒馆上下文尚未就绪', items: [] };

    const chars = getCharacters();
    const groups = getGroups();
    const targets = [
      ...chars.map((c) => ({ kind: 'character', avatar: c.avatar, name: c.name, avatarUrl: getAvatarUrl(c.avatar) })),
      ...groups.map((g) => ({ kind: 'group', group: String(g.id), name: g.name, avatarUrl: g.avatar_url || null })),
    ];

    const rawHits = [];
    let cursor = 0;

    async function searchWorker() {
      while (cursor < targets.length) {
        if (signal?.aborted) return;
        const target = targets[cursor++];
        try {
          const body = target.kind === 'group'
            ? { query, group_id: target.group }
            : { query, avatar_url: target.avatar };
          const res = await win.fetch('/api/chats/search', {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify(body),
            signal,
          });
          if (!res.ok) continue;
          const rows = await res.json();
          if (!Array.isArray(rows)) continue;
          for (const row of rows) {
            rawHits.push({
              kind: target.kind,
              avatar: target.avatar || null,
              group: target.group || null,
              name: target.name,
              avatarUrl: target.avatarUrl,
              file: stripJsonlExt(row.file_name || row.file || ''),
              file_name: row.file_name || row.file || '',
              last: row.last_mes,
              preview: row.mes || null,
              checked: false,
              snippet: null,
            });
          }
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => searchWorker()));
    if (signal?.aborted) return { ok: false, aborted: true, error: null, items: [] };

    rawHits.sort((a, b) => (parseStTimestamp(b.last) ?? 0) - (parseStTimestamp(a.last) ?? 0));
    const topHits = rawHits.slice(0, maxInspect);
    let snippetCursor = 0;

    async function snippetWorker() {
      while (snippetCursor < topHits.length) {
        if (signal?.aborted) return;
        const hit = topHits[snippetCursor++];
        try {
          const endpoint = hit.kind === 'group' ? '/api/chats/group/get' : '/api/chats/get';
          const payload = hit.kind === 'group'
            ? { id: hit.file }
            : { ch_name: hit.name, file_name: hit.file, avatar_url: hit.avatar };
          const res = await win.fetch(endpoint, {
            method: 'POST',
            headers: getHeaders(),
            body: JSON.stringify(payload),
            signal,
          });
          if (res.ok) {
            const messages = await res.json();
            hit.snippet = extractHitSnippet(messages, tokens);
            hit.checked = true;
          }
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
    }

    await Promise.all(Array.from({ length: Math.min(4, topHits.length) }, () => snippetWorker()));
    if (signal?.aborted) return { ok: false, aborted: true, error: null, items: [] };

    return { ok: true, error: null, items: groupSearchResults(topHits, tokens) };
  }

  async function openCharacterChat(avatar, fileName = null) {
    const ctx = getContext();
    if (!ctx) throw new Error('酒馆上下文未就绪');
    const id = getCharacters().findIndex((c) => c.avatar === avatar);
    if (id < 0) throw new Error('找不到对应的角色卡');
    await ctx.selectCharacterById(id);
    if (fileName) {
      const target = stripJsonlExt(fileName);
      if (stripJsonlExt(ctx.getCurrentChatId?.() || '') !== target) {
        await ctx.openCharacterChat(target);
      }
    }
  }

  async function openGroupChat(groupId, chatId = null) {
    const ctx = getContext();
    if (!ctx) throw new Error('酒馆上下文未就绪');
    const mod = await loadGroupModule();
    if (!mod?.openGroupById) throw new Error('宿主缺少群聊打开接口');
    const opened = await mod.openGroupById(groupId);
    if (opened === false) return;
    if (chatId) {
      const target = stripJsonlExt(chatId);
      if (stripJsonlExt(ctx.getCurrentChatId?.() || '') !== target) {
        await (mod.openGroupChat || ctx.openGroupChat)(groupId, target);
      }
    }
  }

  function startNewChat() {
    const btn = win.document?.getElementById('option_start_new_chat');
    if (btn) {
      btn.click();
      return true;
    }
    return false;
  }

  function togglePinnedChat(record) {
    const ctx = getContext();
    const map = readPinnedMap(ctx, win);
    const key = pinnedChatKey(record);
    if (Object.prototype.hasOwnProperty.call(map, key)) {
      delete map[key];
      writePinnedMap(ctx, win, map);
      return false;
    }
    map[key] = {
      group: record.group || '',
      avatar: record.avatar || '',
      file_name: record.file_name || `${stripJsonlExt(record.file)}.jsonl`,
    };
    writePinnedMap(ctx, win, map);
    return true;
  }

  function getPersonas() {
    const ctx = getContext();
    const pu = ctx?.powerUserSettings;
    const map = pu?.personas && typeof pu.personas === 'object' ? pu.personas : {};
    const descriptions = pu?.persona_descriptions && typeof pu.persona_descriptions === 'object'
      ? pu.persona_descriptions
      : {};
    const activeAvatar = win.document?.querySelector?.('.avatar-container.selected')?.getAttribute('data-avatar-id')
      || pu?.default_persona
      || null;
    const currentName = ctx?.name1 || null;

    const list = Object.entries(map).map(([avatarKey, displayName]) => ({
      avatarKey,
      name: String(displayName),
      avatarUrl: getPersonaAvatarUrl(avatarKey),
      title: descriptions[avatarKey]?.title || null,
      description: descriptions[avatarKey]?.description || null,
      isCurrent: activeAvatar
        ? avatarKey === activeAvatar
        : (currentName !== null && String(displayName) === String(currentName)),
    }));

    return {
      currentName,
      currentAvatarUrl: (() => {
        const cur = list.find((p) => p.isCurrent);
        if (cur) return cur.avatarUrl;
        const domImg = win.document?.querySelector?.('#user_avatar_block .avatar-container.selected img')?.src;
        return domImg || null;
      })(),
      currentTitle: list.find((p) => p.isCurrent)?.title || null,
      list,
    };
  }

  async function deleteChatSave({ kind, avatar, group, file }) {
    const bare = stripJsonlExt(file || '');
    if (!bare) return { ok: false, error: '无效的存档文件名' };
    try {
      if (kind === 'group') {
        try {
          const mod = await import('/scripts/group-chats.js');
          if (typeof mod?.deleteGroupChat === 'function') {
            await mod.deleteGroupChat(String(group), bare, { jumpToNewChat: true });
            return { ok: true, error: null };
          }
        } catch {
          // 非标准模块环境（如测试桩）降级直调后端 API
        }
        const res = await win.fetch('/api/chats/group/delete', {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({ id: bare }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true, error: null };
      }

      if (!avatar) return { ok: false, error: '缺少角色标识' };
      const ctx = getContext();
      const chid = Array.isArray(ctx?.characters)
        ? ctx.characters.findIndex((c) => c?.avatar === avatar)
        : -1;
      if (chid >= 0) {
        try {
          const mod = await import('/script.js');
          if (typeof mod?.deleteCharacterChatByName === 'function') {
            await mod.deleteCharacterChatByName(String(chid), bare);
            return { ok: true, error: null };
          }
        } catch {
          // 降级直调后端 API
        }
      }

      const res = await win.fetch('/api/chats/delete', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ chatfile: `${bare}.jsonl`, avatar_url: avatar }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { ok: true, error: null };
    } catch (err) {
      reportApiError('deleteChatSave', err);
      return { ok: false, error: err?.message || '删除存档失败' };
    }
  }

  async function switchPersona(avatarKey) {
    const mod = await loadPersonaModule();
    if (typeof mod?.setUserAvatar === 'function') {
      await mod.setUserAvatar(avatarKey, { toastPersonaNameChange: false });
      return true;
    }
    const fallbackEl = win.document?.querySelector?.(`.avatar-container[data-avatar-id="${CSS.escape(avatarKey)}"]`);
    if (fallbackEl) {
      fallbackEl.click();
      return true;
    }
    throw new Error('当前酒馆版本不支持直接切换人设');
  }

  async function loadScriptModule() {
    if (!scriptModulePromise) {
      scriptModulePromise = import(resolveModuleUrl('/script.js')).catch((error) => {
        console.warn('[ST-DC] 无法导入 /script.js:', error);
        return null;
      });
    }
    return scriptModulePromise;
  }

  async function deleteMessageById(mesId, mesEl = null) {
    const numericId = Number(mesId);
    const ctx = getContext();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const message = Number.isInteger(numericId) ? chat[numericId] : null;
    const mod = await loadScriptModule();
    if (typeof mod?.deleteMessage === 'function' && Number.isInteger(numericId)) {
      const swipes = Array.isArray(message?.swipes) ? message.swipes : [];
      const selectedSwipe = message?.swipe_id ?? undefined;
      const canDeleteSwipe = !message?.is_user
        && swipes.length > 1
        && numericId === chat.length - 1
        && selectedSwipe !== undefined;
      const askConfirm = ctx?.powerUserSettings?.confirm_message_delete !== false;
      await mod.deleteMessage(numericId, canDeleteSwipe ? selectedSwipe : undefined, askConfirm);
      return true;
    }
    const editBtn = mesEl?.querySelector?.('.mes_edit');
    const delBtn = mesEl?.querySelector?.('.mes_edit_delete');
    if (editBtn && delBtn) {
      editBtn.click();
      await new Promise((r) => setTimeout(r, 0));
      delBtn.click();
      return true;
    }
    return false;
  }

  function regenerateLastMessage() {
    const regenEl = win.document?.getElementById?.('option_regenerate');
    if (regenEl) {
      regenEl.click();
      return true;
    }
    const ctx = getContext();
    if (typeof ctx?.generate === 'function') {
      void ctx.generate('regenerate');
      return true;
    }
    return false;
  }

  function triggerNativeClick(selector) {
    const el = win.document?.querySelector?.(selector);
    if (!el) return false;
    el.click();
    return true;
  }

  function subscribeEvents(callback) {
    const ctx = getContext();
    const es = ctx?.eventSource;
    const types = ctx?.eventTypes;
    if (!es || !types) return () => {};

    const watched = [
      types.CHAT_CHANGED,
      types.CHAT_LOADED,
      types.MESSAGE_SENT,
      types.MESSAGE_RECEIVED,
      types.MESSAGE_EDITED,
      types.MESSAGE_DELETED,
      types.MESSAGE_SWIPED,
      types.CHARACTER_EDITED,
      types.CHARACTER_DELETED,
      types.CHARACTER_RENAMED,
      types.GROUP_UPDATED,
      types.GROUP_CHAT_CREATED,
      types.GROUP_CHAT_DELETED,
      types.CHAT_CREATED,
      types.CHAT_DELETED,
      types.CHAT_RENAMED,
      types.PERSONA_CHANGED,
      types.PERSONA_UPDATED,
      types.PERSONA_CREATED,
      types.PERSONA_DELETED,
      types.GENERATION_STARTED,
      types.GENERATION_ENDED,
      types.GENERATION_STOPPED,
      types.ONLINE_STATUS_CHANGED,
      types.CHATCOMPLETION_MODEL_CHANGED,
      types.MAIN_API_CHANGED,
    ].filter(Boolean);

    const unsubs = [];
    for (const eventName of watched) {
      const listener = (...args) => callback(eventName, args);
      es.on(eventName, listener);
      unsubs.push(() => {
        if (typeof es.removeListener === 'function') es.removeListener(eventName, listener);
        else if (typeof es.off === 'function') es.off(eventName, listener);
      });
    }

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }

  return {
    getContext,
    getAvatarUrl,
    getPersonaAvatarUrl,
    getCharacters,
    getGroups,
    getTags,
    getTagMap,
    getEntityTags,
    isFavCharacter,
    getCurrentModelLabel,
    getActiveEntity,
    fetchRecentChats,
    fetchCharacterChats,
    fetchGroupChats,
    searchAllChats,
    openCharacterChat,
    openGroupChat,
    startNewChat,
    deleteChatSave,
    togglePinnedChat,
    getPersonas,
    switchPersona,
    deleteMessageById,
    regenerateLastMessage,
    triggerNativeClick,
    subscribeEvents,
  };
}
