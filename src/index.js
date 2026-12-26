import { createStore } from './core/state.js?v=0.9.2';
import { createDomMover } from './core/dom-mover.js?v=0.9.2';
import { createStBridge } from './core/st-bridge.js?v=0.9.2';
import { svgIcon } from './core/icons.js?v=0.9.2';
import { createShell } from './layout/shell.js?v=0.9.2';
import { mountGuildRail } from './layout/rail.js?v=0.9.2';
import { mountChannelList } from './layout/channel-list.js?v=0.9.2';
import { mountUserDock } from './layout/user-dock.js?v=0.9.2';
import { mountChatHeader } from './layout/chat-header.js?v=0.9.2';
import { mountInspector } from './layout/inspector.js?v=0.9.2';
import { mountChatDecorator } from './chat/chat-decorator.js?v=0.9.2';
import { mountComposerEnhance } from './chat/composer-enhance.js?v=0.9.2';
import { mountSettingsOverlay } from './settings/settings-overlay.js?v=0.9.2';
import { mountViewportGuard } from './mobile/viewport-guard.js?v=0.9.2';

const STYLE_FILES = [
  '../styles/tokens.css',
  '../styles/shell.css',
  '../styles/chat.css',
  '../styles/settings.css',
];

function injectStyles(doc, version, diagnostics = null) {
  const links = [];
  for (const rel of STYLE_FILES) {
    const href = new URL(`${rel}?v=${version}`, import.meta.url).href;
    const existing = doc.querySelector(`link[data-stdc-style="${rel}"]`);
    if (existing) {
      links.push(existing);
      continue;
    }
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.stdcStyle = rel;
    link.addEventListener('error', () => {
      diagnostics?.record({
        level: 'error',
        event: 'stylesheet_load_failed',
        origin: 'st-dc',
        entryPoint: 'runtime',
        message: `样式表加载失败：${rel}`,
      });
    });
    doc.head.appendChild(link);
    links.push(link);
  }
  return links;
}

export async function startStDiscord({ version = '0.9.1', safety, win = globalThis.window } = {}) {
  const doc = win.document;
  if (!doc?.body) {
    await new Promise((resolve) => doc.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }

  const storage = (() => {
    try {
      return win.localStorage;
    } catch {
      return null;
    }
  })();

  const diagnostics = safety?.diagnostics || null;
  const store = createStore({ storage, win });
  if (String(store.get('railSelection') || '').startsWith('tag:')) {
    store.set({ railSelection: 'dm' });
  }
  const domMover = createDomMover(doc);
  const bridge = createStBridge(win, { diagnostics });
  const styleLinks = injectStyles(doc, version, diagnostics);
  diagnostics?.bindRuntime({ store, domMover, safety });
  diagnostics?.breadcrumb('runtime_start', `layout=${store.get('resolvedLayout')},theme=${store.get('resolvedTheme')}`);

  // 初始化移动端首屏窗格：若酒馆已有打开的角色/群聊，桌机直接可见，手机默认先展示 Hub（对齐微信/Discord 手机习惯）
  store.applyHtmlAttrs(doc.documentElement);

  const shell = createShell(doc);

  let createMenuPopover = null;
  function closeCreateMenu() {
    if (createMenuPopover) {
      createMenuPopover.remove();
      createMenuPopover = null;
    }
  }

  function openCharacterManager({ mode = 'list' } = {}) {
    settingsOverlay.open('character', { directDetail: true });
    rail.render();
    setTimeout(() => {
      if (!store.get('settingsOpen') || store.get('settingsTab') !== 'character') return;
      if (mode === 'list') {
        const listBlock = doc.getElementById('rm_characters_block');
        if (listBlock && win.getComputedStyle(listBlock).display === 'none') {
          bridge.triggerNativeClick('#rm_button_characters');
        }
      } else if (mode === 'edit') {
        const editBlock = doc.getElementById('rm_ch_create_block');
        if (editBlock && win.getComputedStyle(editBlock).display === 'none' && bridge.getActiveEntity()) {
          bridge.triggerNativeClick('#rm_button_selected_ch');
        }
      }
    }, 40);
  }

  function openCreateMenu(anchorEl) {
    if (createMenuPopover) {
      closeCreateMenu();
      return;
    }
    const pop = doc.createElement('div');
    pop.className = 'stdc-popover stdc-create-popover';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', '创建与导入菜单');

    const head = doc.createElement('div');
    head.className = 'stdc-popover-header';
    head.innerHTML = '<span>创建与导入</span>';
    pop.appendChild(head);

    const list = doc.createElement('div');
    list.className = 'stdc-popover-list';

    const items = [
      {
        icon: 'userPlus',
        title: '新建角色卡',
        desc: '打开酒馆原生角色编辑器',
        action: () => {
          settingsOverlay.open('character', { directDetail: true });
          setTimeout(() => bridge.triggerNativeClick('#rm_button_create'), 50);
        },
      },
      {
        icon: 'plus',
        title: '导入角色卡',
        desc: '支持 PNG / JSON / CHARX',
        action: () => {
          if (!bridge.triggerNativeClick('#character_import_button')) {
            settingsOverlay.open('character', { directDetail: true });
          }
        },
      },
      {
        icon: 'users',
        title: '新建群聊服务器',
        desc: '将多位角色拉入同一群聊频道',
        action: () => {
          settingsOverlay.open('character', { directDetail: true });
          setTimeout(() => bridge.triggerNativeClick('#rm_button_group_chats'), 50);
        },
      },
      {
        icon: 'edit',
        title: '管理全部角色卡',
        desc: '编辑、导出、标签分类与批量删除',
        action: () => openCharacterManager({ mode: 'list' }),
      },
    ];

    for (const def of items) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'stdc-popover-item';
      btn.innerHTML = `
        ${svgIcon(def.icon, 'stdc-ico stdc-ico--sm')}
        <span class="stdc-popover-item-text">
          <strong>${def.title}</strong>
          <small>${def.desc}</small>
        </span>
      `;
      btn.addEventListener('click', () => {
        closeCreateMenu();
        def.action();
      });
      list.appendChild(btn);
    }

    pop.appendChild(list);
    shell.popoverLayer.appendChild(pop);
    createMenuPopover = pop;

    const rect = anchorEl.getBoundingClientRect();
    const left = Math.min(Math.max(10, rect.left), win.innerWidth - 286);
    const top = Math.min(rect.bottom + 8, win.innerHeight - 210);
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(10, top)}px`;

    const onOutside = (e) => {
      if (!pop.contains(e.target) && !anchorEl.contains(e.target)) {
        closeCreateMenu();
        doc.removeEventListener('pointerdown', onOutside, true);
      }
    };
    setTimeout(() => doc.addEventListener('pointerdown', onOutside, true), 0);
  }

  function handleSelectRail(key) {
    const railKind = key === 'dm' ? 'dm' : (String(key).startsWith('group:') ? 'group' : 'char');
    diagnostics?.breadcrumb('switch_rail', `kind=${railKind}`);
    store.set({ railSelection: key });
    rail.render();
    channelList.handleSelectionChange(key);
    if (store.get('resolvedLayout') === 'mobile') {
      store.set({ mobilePane: 'hub' });
    }
  }

  async function handleOpenChat(target, { stayInHub = false } = {}) {
    try {
      diagnostics?.breadcrumb('open_chat', `kind=${target.kind || 'character'},hasFile=${Boolean(target.file)}`);
      if (target.kind === 'group') {
        await bridge.openGroupChat(target.group, target.file || null);
      } else {
        await bridge.openCharacterChat(target.avatar, target.file || null);
      }
      inspector.clearOverride();
      if (!stayInHub && store.get('resolvedLayout') === 'mobile') {
        store.set({ mobilePane: 'chat' });
      }
      syncAllViews();
    } catch (error) {
      console.error('[ST-DC] 切换对话失败:', error);
      safety?.reportError?.(error, 'open_chat');
    }
  }

  function handleToggleInspector(entity = null, kind = null) {
    if (entity && kind) {
      inspector.inspectEntity(entity, kind);
      if (store.get('resolvedLayout') === 'mobile') {
        store.set({ mobilePane: 'inspector' });
      } else {
        store.set({ inspectorOpen: true });
      }
      return;
    }

    inspector.clearOverride();
    if (store.get('resolvedLayout') === 'mobile') {
      const next = store.get('mobilePane') === 'inspector' ? 'chat' : 'inspector';
      store.set({ mobilePane: next });
    } else {
      store.set({ inspectorOpen: !store.get('inspectorOpen') });
    }
  }

  function handleCloseInspector() {
    if (store.get('resolvedLayout') === 'mobile') {
      store.set({ mobilePane: 'chat' });
    } else {
      store.set({ inspectorOpen: false });
    }
  }

  const settingsOverlay = mountSettingsOverlay({
    container: shell.settingsLayer,
    doc,
    win,
    store,
    bridge,
    domMover,
    safety,
    diagnostics,
    onClose: () => syncAllViews(),
    onEnterChat: () => {
      store.set({ mobilePane: 'chat' });
      syncAllViews();
    },
  });

  const rail = mountGuildRail({
    container: shell.rail,
    doc,
    store,
    bridge,
    onSelectRail: handleSelectRail,
    onOpenSettingsTab: (tabId) => {
      if (tabId === 'character') {
        openCharacterManager({ mode: 'list' });
        return;
      }
      settingsOverlay.open(tabId, { directDetail: true });
      rail.render();
    },
    onOpenCreateMenu: openCreateMenu,
  });

  const channelList = mountChannelList({
    container: shell.sidebar,
    doc,
    store,
    bridge,
    onSelectRail: handleSelectRail,
    onOpenChat: handleOpenChat,
    onOpenInspector: (entity, kind) => handleToggleInspector(entity, kind),
    onOpenCreateMenu: openCreateMenu,
    onOpenCharacterManager: () => openCharacterManager({ mode: 'list' }),
    onRecentLoaded: (meta) => rail.setRecentMeta(meta),
  });

  const userDock = mountUserDock({
    container: shell.userDock,
    popoverLayer: shell.popoverLayer,
    doc,
    store,
    bridge,
    onOpenSettings: (tab) => settingsOverlay.open(tab, { directDetail: tab !== 'appearance' }),
  });

  const chatHeader = mountChatHeader({
    container: shell.chatHeader,
    popoverLayer: shell.popoverLayer,
    doc,
    store,
    bridge,
    onBackToHub: () => store.set({ mobilePane: 'hub' }),
    onToggleInspector: () => handleToggleInspector(),
    onOpenSettings: (tab) => settingsOverlay.open(tab, { directDetail: true }),
  });

  const inspector = mountInspector({
    container: shell.inspector,
    backdrop: shell.inspectorBackdrop,
    doc,
    store,
    bridge,
    onClose: handleCloseInspector,
    onOpenChannelView: (key) => {
      handleCloseInspector();
      handleSelectRail(key);
    },
    onOpenSettings: (tab) => {
      if (tab === 'character') {
        openCharacterManager({ mode: 'edit' });
        return;
      }
      settingsOverlay.open(tab, { directDetail: true });
    },
  });

  const chatDecorator = mountChatDecorator({
    doc,
    store,
    bridge,
    onOpenInspector: () => handleToggleInspector(),
    onStartNewChat: () => bridge.startNewChat(),
    onOpenCharacterManager: () => openCharacterManager({ mode: 'list' }),
    onOpenSettings: (tab) => settingsOverlay.open(tab, { directDetail: true }),
  });

  const composerEnhance = mountComposerEnhance({ doc, bridge });

  const viewportGuard = mountViewportGuard({
    win,
    doc,
    store,
    onSwipeBackToHub: () => store.set({ mobilePane: 'hub' }),
  });

  function syncAllViews() {
    rail.render();
    channelList.render();
    userDock.render();
    chatHeader.render();
    inspector.render();
    settingsOverlay.syncHeaderCta?.();
    chatDecorator.sync();
    composerEnhance.sync();
  }

  // 按需懒加载中文字体 CSS（默认黑体零外部请求；仅选中霞鹜文楷/思源宋体/圆体时注入，离线静默降级至系统字体）
  const WEBFONT_URLS = {
    wenkai: 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css',
    serif: 'https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@400;600;700&display=swap',
    rounded: 'https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@400;600;700&display=swap',
  };
  const loadedWebfonts = new Map();

  function ensureChatWebfont(fontKey) {
    const href = WEBFONT_URLS[fontKey];
    if (!href || loadedWebfonts.has(fontKey)) return;
    const id = `stdc-webfont-${fontKey}`;
    const existing = doc.getElementById(id);
    if (existing) {
      loadedWebfonts.set(fontKey, existing);
      return;
    }
    const link = doc.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    link.crossOrigin = 'anonymous';
    doc.head.appendChild(link);
    loadedWebfonts.set(fontKey, link);
  }
  ensureChatWebfont(store.get('chatFont'));

  const unsubStore = store.subscribe((_state, changedKeys) => {
    store.applyHtmlAttrs(doc.documentElement);
    const trackedPrefs = ['layout', 'theme', 'chatStyle', 'chatWidth', 'chatFont', 'textTone', 'quoteColor'];
    const changedPrefs = changedKeys.filter((k) => trackedPrefs.includes(k));
    if (changedPrefs.length > 0) {
      diagnostics?.breadcrumb('pref_change', changedPrefs.map((k) => `${k}=${store.get(k)}`).join(','));
    }
    if (changedKeys.includes('chatFont')) {
      ensureChatWebfont(store.get('chatFont'));
    }
    if (changedKeys.includes('resolvedLayout') || changedKeys.includes('resolvedTheme')) {
      syncAllViews();
      if (store.get('settingsOpen') && changedKeys.includes('resolvedLayout')) {
        settingsOverlay.render();
      }
    } else if (changedKeys.includes('inspectorOpen') || changedKeys.includes('mobilePane')) {
      chatHeader.render();
      inspector.render();
    } else if (changedKeys.includes('compactGrouping') || changedKeys.includes('showRoleBadge') || changedKeys.includes('showTimestamps')) {
      chatDecorator.sync();
    }
  });

  let refreshTimer = null;
  const unsubEvents = bridge.subscribeEvents((eventName) => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      syncAllViews();
      const sel = store.get('railSelection') || 'dm';
      if (sel === 'dm') {
        void channelList.refreshRecent();
      } else if (sel.startsWith('char:') || sel.startsWith('group:')) {
        void channelList.refreshChannels(sel);
      }
    }, eventName === 'message_received' ? 120 : 60);
  });

  // 延迟一次初始化同步，确保在 SillyTavern 异步加载完角色列表后立即刷出真实数据
  const bootSyncTimer = setTimeout(() => {
    syncAllViews();
    void channelList.refreshRecent();
  }, 450);

  return {
    store,
    bridge,
    domMover,
    openSettings: (tab) => settingsOverlay.open(tab),
    destroy() {
      diagnostics?.breadcrumb('runtime_destroy');
      diagnostics?.unbindRuntime();
      clearTimeout(bootSyncTimer);
      if (refreshTimer) clearTimeout(refreshTimer);
      closeCreateMenu();
      unsubStore();
      unsubEvents();
      settingsOverlay.destroy();
      domMover.restoreAll();
      viewportGuard.destroy();
      composerEnhance.destroy();
      chatDecorator.destroy();
      inspector.destroy?.();
      chatHeader.destroy();
      userDock.destroy();
      channelList.destroy();
      shell.destroy();
      store.clearHtmlAttrs(doc.documentElement);
      store.destroy();
      for (const link of styleLinks) link.remove();
      for (const wfLink of loadedWebfonts.values()) wfLink.remove();
      loadedWebfonts.clear();
    },
  };
}
