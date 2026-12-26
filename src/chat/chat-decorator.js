import { svgIcon } from '../core/icons.js?v=0.9.0';
import {
  formatChannelLabel,
  formatDateDividerZh,
  formatMessageTimeZh,
  parseStTimestamp,
} from '../core/time-format.js?v=0.9.0';
import { createAvatarElement } from '../layout/shell.js?v=0.9.0';

const GROUP_WINDOW_MS = 7 * 60_000;

export function mountChatDecorator({
  doc = globalThis.document,
  store,
  bridge,
  onOpenInspector,
  onStartNewChat,
  onOpenCharacterManager,
  onOpenSettings,
}) {
  let observer = null;
  let rafId = 0;
  let jumpBottomBtn = null;
  let scrollListenerBound = null;
  let extraDismissBound = null;
  let activeMoreMenu = null;
  let activeMoreAnchor = null;
  const movedMetaNodes = new Map();

  const EXTRA_MENU_MAP = [
    ['mes_create_branch', 'branch', '创建分支'],
    ['mes_create_bookmark', 'pin', '创建检查点'],
    ['mes_bookmark', 'pin', '打开检查点'],
    ['mes_hide', 'eyeOff', '对 AI 隐藏'],
    ['mes_unhide', 'eye', '恢复对 AI 可见'],
    ['mes_swipe_picker', 'layers', '全部候选回复'],
    ['mes_prompt', 'note', '查看提示词'],
    ['mes_embed', 'image', '附加图片 / 文件'],
    ['mes_translate', 'sparkles', '翻译消息'],
    ['sd_message_gen', 'palette', '生成配图'],
    ['mes_narrate', 'bell', '语音朗读'],
  ];

  // 这些原生按钮已在底部操作列中直接呈现，绝不在「⋯」菜单中重复出现
  const EXTRA_SKIP_CLASSES = [
    'mes_copy',
    'mes_edit',
    'extraMesButtonsHint',
    'mes_media_gallery',
    'mes_media_list',
  ];

  function closeMoreMenu() {
    if (activeMoreMenu) {
      activeMoreMenu.remove();
      activeMoreMenu = null;
    }
    if (activeMoreAnchor) {
      activeMoreAnchor.classList.remove('is-open');
      activeMoreAnchor = null;
    }
  }

  function ensureExtraDismissListener() {
    if (extraDismissBound) return;
    const onPointerDown = (event) => {
      const target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('.stdc-more-menu') || target.closest('.stdc-mes-act-more')) return;
      closeMoreMenu();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeMoreMenu();
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown);
    extraDismissBound = () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }

  function collectMoreActions(mesEl) {
    const win = doc.defaultView;
    const buttonsRoot = mesEl.querySelector('.mes_buttons');
    if (!buttonsRoot) return [];

    const candidates = [
      ...Array.from(buttonsRoot.querySelectorAll('.extraMesButtons > *')),
      ...Array.from(buttonsRoot.querySelectorAll(':scope > .mes_bookmark')),
    ];

    const seen = new Set();
    const mapped = [];
    const custom = [];

    for (const el of candidates) {
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (EXTRA_SKIP_CLASSES.some((cls) => el.classList.contains(cls))) continue;
      if (el.style?.display === 'none') continue;
      const cs = win?.getComputedStyle?.(el);
      if (cs && cs.display === 'none') continue;

      const knownIdx = EXTRA_MENU_MAP.findIndex(([cls]) => el.classList.contains(cls));
      if (knownIdx >= 0) {
        const [, icon, label] = EXTRA_MENU_MAP[knownIdx];
        mapped.push({ order: knownIdx, icon, label, el });
      } else {
        const fallbackLabel = (
          el.getAttribute('title')
          || el.getAttribute('aria-label')
          || el.getAttribute('data-tooltip')
          || el.textContent
          || ''
        ).trim().split('\n')[0];
        if (fallbackLabel) {
          custom.push({ order: 100, icon: 'puzzle', label: fallbackLabel, el });
        }
      }
    }

    mapped.sort((a, b) => a.order - b.order);
    return [...mapped, ...custom];
  }

  function toggleMoreMenu(mesEl, anchorBtn) {
    if (activeMoreAnchor === anchorBtn && activeMoreMenu) {
      closeMoreMenu();
      return;
    }
    closeMoreMenu();

    const items = collectMoreActions(mesEl);
    if (items.length === 0) return;

    const win = doc.defaultView;
    const host = doc.getElementById('stdc-popover-layer') || doc.body;
    const menu = doc.createElement('div');
    menu.className = 'stdc-more-menu';
    menu.setAttribute('role', 'menu');

    for (const item of items) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'stdc-more-item';
      btn.setAttribute('role', 'menuitem');
      btn.innerHTML = `${svgIcon(item.icon, 'stdc-ico stdc-ico--xs')}<span></span>`;
      btn.querySelector('span').textContent = item.label;
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        closeMoreMenu();
        item.el.click();
      });
      menu.appendChild(btn);
    }

    host.appendChild(menu);
    activeMoreMenu = menu;
    activeMoreAnchor = anchorBtn;
    anchorBtn.classList.add('is-open');

    const anchorRect = anchorBtn.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const vw = win?.innerWidth || 390;
    const vh = win?.innerHeight || 844;
    const left = Math.min(Math.max(10, anchorRect.right - menuRect.width), vw - menuRect.width - 10);
    const aboveTop = anchorRect.top - menuRect.height - 8;
    const top = aboveTop >= 58 ? aboveTop : Math.min(anchorRect.bottom + 8, vh - menuRect.height - 10);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(Math.max(10, top))}px`;
  }

  function readSwipeState(mesEl, chatArray) {
    const mesId = Number(mesEl.getAttribute('mesid'));
    const entry = Number.isInteger(mesId) && Array.isArray(chatArray) ? chatArray[mesId] : null;
    if (entry && Array.isArray(entry.swipes) && entry.swipes.length > 0) {
      const curIdx = Number.isInteger(entry.swipe_id) ? entry.swipe_id : 0;
      return {
        current: Math.min(entry.swipes.length, curIdx + 1),
        total: entry.swipes.length,
      };
    }
    const counterText = mesEl.querySelector('.swipes-counter')?.textContent?.trim() || '';
    const match = counterText.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (match) {
      return { current: Number(match[1]), total: Number(match[2]) };
    }
    return null;
  }

  function buildActionButton({ icon, label, title, className = '', onClick }) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `stdc-mes-act-btn ${className}`.trim();
    btn.title = title || label || '';
    btn.setAttribute('aria-label', title || label || '');
    btn.innerHTML = label
      ? `${svgIcon(icon, 'stdc-ico stdc-ico--xs')}<span>${label}</span>`
      : svgIcon(icon, 'stdc-ico stdc-ico--xs');
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick(btn);
    });
    return btn;
  }

  function cleanupStaleMetaNodes() {
    for (const [node, marker] of movedMetaNodes.entries()) {
      if (!node.isConnected) {
        marker.remove();
        movedMetaNodes.delete(node);
      }
    }
  }

  function restoreMovedMetaNodes() {
    for (const [node, marker] of movedMetaNodes.entries()) {
      if (node.isConnected && marker.parentNode) {
        marker.parentNode.insertBefore(node, marker);
      }
      marker.remove();
    }
    movedMetaNodes.clear();
  }

  function syncMessageMeta(mesEl, { isUser, isSystem }) {
    if (isSystem) {
      mesEl.querySelector(':scope > .stdc-mes-meta')?.remove();
      return;
    }

    const selectors = ['.mesIDDisplay', '.mes_timer', '.tokenCounterDisplay'];
    const nodes = selectors
      .map((sel) => mesEl.querySelector(sel))
      .filter(Boolean);
    if (nodes.length === 0) return;

    let metaRow = mesEl.querySelector(':scope > .stdc-mes-meta');
    if (!metaRow) {
      metaRow = doc.createElement('div');
      metaRow.className = 'stdc-mes-meta';
      const actionBar = mesEl.querySelector(':scope > .stdc-mes-actions');
      if (actionBar) {
        actionBar.before(metaRow);
      } else {
        mesEl.appendChild(metaRow);
      }
    }
    metaRow.classList.toggle('is-user', isUser);

    for (const node of nodes) {
      if (!movedMetaNodes.has(node) && !metaRow.contains(node)) {
        const marker = doc.createComment('stdc-meta-return');
        node.before(marker);
        movedMetaNodes.set(node, marker);
      }
    }

    const sameOrder = metaRow.children.length === nodes.length
      && nodes.every((node, idx) => metaRow.children[idx] === node);
    if (!sameOrder) {
      for (const node of nodes) {
        metaRow.appendChild(node);
      }
    }
  }

  function syncMessageActions(mesEl, { isUser, isSystem, isLastAi, isLastMes, chatArray }) {
    const swipe = isLastAi ? readSwipeState(mesEl, chatArray) : null;
    const hasNativeSwipe = isLastAi && Boolean(mesEl.querySelector('.swipe_right'));
    const sig = `${isUser ? 'u' : isSystem ? 's' : 'a'}:${isLastAi ? 1 : 0}:${isLastMes ? 1 : 0}:${swipe ? `${swipe.current}/${swipe.total}` : '0'}:${hasNativeSwipe ? 1 : 0}`;
    let bar = mesEl.querySelector(':scope > .stdc-mes-actions');
    if (bar && bar.dataset.actSig === sig) return;

    if (!bar) {
      bar = doc.createElement('div');
      bar.className = 'stdc-mes-actions';
      mesEl.appendChild(bar);
    }
    bar.dataset.actSig = sig;
    bar.classList.toggle('is-user', isUser);
    bar.classList.toggle('is-latest', isLastAi || isLastMes);
    bar.textContent = '';

    const leftGroup = doc.createElement('div');
    leftGroup.className = 'stdc-mes-act-group';
    const rightGroup = doc.createElement('div');
    rightGroup.className = 'stdc-mes-act-group';

    if (!isUser && !isSystem && isLastAi) {
      leftGroup.appendChild(buildActionButton({
        icon: 'refresh',
        title: '重新生成',
        className: 'is-regen',
        onClick: () => {
          closeMoreMenu();
          bridge.regenerateLastMessage?.();
        },
      }));

      if (swipe || hasNativeSwipe) {
        const swipePill = doc.createElement('div');
        swipePill.className = 'stdc-swipe-pill';

        const prevBtn = buildActionButton({
          icon: 'chevronLeft',
          title: '上一条候选回复',
          className: 'is-swipe',
          onClick: () => {
            mesEl.querySelector('.swipe_left')?.click();
          },
        });
        const countSpan = doc.createElement('span');
        countSpan.className = 'stdc-swipe-count';
        countSpan.textContent = swipe ? `${swipe.current}/${swipe.total}` : '1/1';
        const nextBtn = buildActionButton({
          icon: 'chevronRight',
          title: '下一条 / 生成新候选',
          className: 'is-swipe',
          onClick: () => {
            mesEl.querySelector('.swipe_right')?.click();
          },
        });
        swipePill.append(prevBtn, countSpan, nextBtn);
        leftGroup.appendChild(swipePill);
      }
    }

    rightGroup.appendChild(buildActionButton({
      icon: 'edit',
      title: '编辑消息',
      onClick: () => {
        closeMoreMenu();
        mesEl.querySelector('.mes_edit')?.click();
      },
    }));

    if (!isUser) {
      rightGroup.appendChild(buildActionButton({
        icon: 'copy',
        title: '复制正文',
        onClick: (btn) => {
          const nativeCopy = mesEl.querySelector('.mes_copy');
          if (nativeCopy) {
            nativeCopy.click();
          } else {
            const text = mesEl.querySelector('.mes_text')?.textContent || '';
            doc.defaultView?.navigator?.clipboard?.writeText?.(text).catch(() => {});
          }
          btn.innerHTML = svgIcon('check', 'stdc-ico stdc-ico--xs');
          setTimeout(() => {
            btn.innerHTML = svgIcon('copy', 'stdc-ico stdc-ico--xs');
          }, 1200);
        },
      }));
    }

    rightGroup.appendChild(buildActionButton({
      icon: 'trash',
      title: isUser ? '删除我的消息' : '删除此条消息',
      className: 'is-danger',
      onClick: () => {
        closeMoreMenu();
        const mesId = mesEl.getAttribute('mesid');
        void bridge.deleteMessageById?.(mesId, mesEl);
      },
    }));

    rightGroup.appendChild(buildActionButton({
      icon: 'dots',
      title: '更多操作',
      className: 'stdc-mes-act-more',
      onClick: (btn) => {
        toggleMoreMenu(mesEl, btn);
      },
    }));

    if (leftGroup.childElementCount > 0) {
      bar.append(leftGroup, rightGroup);
    } else {
      bar.append(rightGroup);
    }
  }

  function getMessageTimestampMs(mesEl, chatArray) {
    const mesIdRaw = mesEl.getAttribute('mesid');
    const mesId = mesIdRaw !== null ? Number(mesIdRaw) : NaN;
    if (Number.isInteger(mesId) && Array.isArray(chatArray) && chatArray[mesId]) {
      const fromData = parseStTimestamp(chatArray[mesId].send_date);
      if (fromData !== null) return fromData;
    }
    const tsEl = mesEl.querySelector('.timestamp');
    if (tsEl) {
      const fromText = parseStTimestamp(tsEl.getAttribute('title') || tsEl.textContent);
      if (fromText !== null) return fromText;
    }
    return null;
  }

  function ensureHeroAndEmptyState(chatEl) {
    const active = bridge.getActiveEntity();
    let hero = chatEl.querySelector(':scope > #stdc-chat-hero');

    if (!active) {
      if (hero && hero.dataset.heroSig === 'empty') {
        if (chatEl.firstElementChild !== hero) chatEl.prepend(hero);
        return;
      }
      if (!hero) {
        hero = doc.createElement('div');
        hero.id = 'stdc-chat-hero';
      }
      hero.className = 'stdc-chat-hero stdc-chat-hero--empty';
      hero.dataset.heroSig = 'empty';
      hero.textContent = '';

      const iconBox = doc.createElement('div');
      iconBox.className = 'stdc-hero-empty-icon';
      iconBox.innerHTML = svgIcon('dm', 'stdc-ico stdc-ico--lg');

      const title = doc.createElement('h2');
      title.className = 'stdc-hero-title';
      title.textContent = '欢迎来到 Discord 风格酒馆';

      const desc = doc.createElement('p');
      desc.className = 'stdc-hero-desc';
      desc.textContent = '从左侧选择任意角色、群聊或存档频道开始对话，也可一键管理角色卡或配置 API。';

      const actions = doc.createElement('div');
      actions.className = 'stdc-hero-actions';

      const manageBtn = doc.createElement('button');
      manageBtn.type = 'button';
      manageBtn.className = 'stdc-btn stdc-btn--subtle';
      manageBtn.innerHTML = `${svgIcon('users', 'stdc-ico stdc-ico--sm')}<span>管理角色卡</span>`;
      manageBtn.addEventListener('click', () => onOpenCharacterManager?.());

      const apiBtn = doc.createElement('button');
      apiBtn.type = 'button';
      apiBtn.className = 'stdc-btn stdc-btn--subtle';
      apiBtn.innerHTML = `${svgIcon('plug', 'stdc-ico stdc-ico--sm')}<span>API 与模型设置</span>`;
      apiBtn.addEventListener('click', () => onOpenSettings?.('api'));

      actions.append(manageBtn, apiBtn);
      hero.append(iconBox, title, desc, actions);
      if (chatEl.firstElementChild !== hero) chatEl.prepend(hero);
      return;
    }

    const sig = `${active.kind}:${active.avatar || active.id}:${active.chatId || ''}:${active.name}`;
    if (hero && hero.dataset.heroSig === sig) {
      if (chatEl.firstElementChild !== hero) chatEl.prepend(hero);
      return;
    }

    if (!hero) {
      hero = doc.createElement('div');
      hero.id = 'stdc-chat-hero';
    }
    hero.className = 'stdc-chat-hero';
    hero.dataset.heroSig = sig;
    hero.textContent = '';

    hero.appendChild(createAvatarElement(doc, {
      url: active.avatarUrl,
      name: active.name,
      size: 80,
      className: 'stdc-hero-avatar',
    }));

    const title = doc.createElement('h2');
    title.className = 'stdc-hero-title';
    title.textContent = active.name;

    const desc = doc.createElement('p');
    desc.className = 'stdc-hero-desc';
    const chanLabel = active.chatId ? formatChannelLabel(active.chatId, active.name) : null;
    desc.textContent = active.kind === 'group'
      ? `这是群聊「${active.name}」的对话起点${chanLabel ? ` · 当前频道：#${chanLabel}` : ''}。`
      : `这是你与 ${active.name} 私聊记录的起点${chanLabel ? ` · 当前存档：#${chanLabel}` : ''}。`;

    const actions = doc.createElement('div');
    actions.className = 'stdc-hero-actions';

    const profileBtn = doc.createElement('button');
    profileBtn.type = 'button';
    profileBtn.className = 'stdc-btn stdc-btn--subtle';
    profileBtn.textContent = active.kind === 'group' ? '查看群聊资料' : '查看角色资料';
    profileBtn.addEventListener('click', () => onOpenInspector?.());

    const newBtn = doc.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'stdc-btn stdc-btn--subtle';
    newBtn.textContent = '开启新存档';
    newBtn.addEventListener('click', () => onStartNewChat?.());

    actions.append(profileBtn, newBtn);
    hero.append(title, desc, actions);

    if (chatEl.firstElementChild !== hero) chatEl.prepend(hero);
  }

  function syncMessages() {
    const chatEl = doc.getElementById('chat');
    if (!chatEl) return;

    const active = bridge.getActiveEntity();
    if (doc.documentElement) {
      doc.documentElement.dataset.stdcHasActive = active ? 'on' : 'off';
    }

    cleanupStaleMetaNodes();
    ensureHeroAndEmptyState(chatEl);

    const ctx = bridge.getContext();
    const chatArray = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const groupingEnabled = store.get('compactGrouping') !== false;
    const nowMs = Date.now();

    // 先移除旧的日期分隔线，再基于真实消息流重算（O(N)，不触碰用户消息 DOM 内容）
    for (const oldDiv of chatEl.querySelectorAll(':scope > .stdc-date-divider')) {
      oldDiv.remove();
    }

    const mesList = Array.from(chatEl.querySelectorAll(':scope > .mes')).filter((el) => {
      const msgType = el.getAttribute('type');
      if (msgType === 'welcome_prompt') return false;
      if (!active && msgType === 'assistant_message') return false;
      return true;
    });
    let lastAiIndex = -1;
    for (let i = mesList.length - 1; i >= 0; i -= 1) {
      if (mesList[i].getAttribute('is_user') !== 'true' && mesList[i].getAttribute('is_system') !== 'true') {
        lastAiIndex = i;
        break;
      }
    }

    let prevSenderKey = null;
    let prevDayKey = null;
    let prevMs = null;

    for (let idx = 0; idx < mesList.length; idx += 1) {
      const mesEl = mesList[idx];
      const isUser = mesEl.getAttribute('is_user') === 'true';
      const isSystem = mesEl.getAttribute('is_system') === 'true';
      const chName = mesEl.getAttribute('ch_name') || mesEl.querySelector('.name_text')?.textContent?.trim() || '';
      const senderKey = `${isUser ? 'u' : 'c'}:${isSystem ? 'sys' : 'msg'}:${chName}`;
      const tsMs = getMessageTimestampMs(mesEl, chatArray);
      const dayKey = tsMs !== null ? formatDateDividerZh(tsMs) : null;

      // 1. 居中日期分隔线（对齐实拍图 2：2026年2月12日）
      if (dayKey && dayKey !== prevDayKey) {
        const divider = doc.createElement('div');
        divider.className = 'stdc-date-divider';
        divider.setAttribute('role', 'separator');
        const pill = doc.createElement('span');
        pill.textContent = dayKey;
        divider.appendChild(pill);
        chatEl.insertBefore(divider, mesEl);
      }

      // 2. Discord 连续消息自动归组（Cozy Mode）
      const withinWindow = tsMs === null || prevMs === null
        ? true
        : Math.abs(tsMs - prevMs) <= GROUP_WINDOW_MS;
      const sameDay = !dayKey || dayKey === prevDayKey;
      const shouldGroup = groupingEnabled
        && !isSystem
        && prevSenderKey !== null
        && senderKey === prevSenderKey
        && sameDay
        && withinWindow;

      mesEl.classList.toggle('stdc-mes-grouped', shouldGroup);

      // 3. 在 .name_text 旁补充 Discord 角色标识与简体中文时间格式（不破坏 ST 原生节点）
      const nameBlock = mesEl.querySelector('.ch_name .flex-container.alignItemsBaseline')
        || mesEl.querySelector('.ch_name');
      if (nameBlock) {
        let badge = nameBlock.querySelector(':scope > .stdc-role-badge');
        if (!isUser && !isSystem) {
          if (!badge) {
            badge = doc.createElement('span');
            badge.className = 'stdc-role-badge';
            badge.textContent = '角色';
            const nameText = nameBlock.querySelector('.name_text');
            if (nameText && nameText.parentNode === nameBlock) {
              nameText.after(badge);
            } else {
              nameBlock.appendChild(badge);
            }
          }
        } else if (badge) {
          badge.remove();
        }

        const formattedTime = tsMs !== null ? formatMessageTimeZh(tsMs, nowMs) : null;
        let timeBadge = nameBlock.querySelector(':scope > .stdc-time-badge');
        if (formattedTime) {
          if (!timeBadge) {
            timeBadge = doc.createElement('span');
            timeBadge.className = 'stdc-time-badge';
            nameBlock.appendChild(timeBadge);
          }
          if (timeBadge.textContent !== formattedTime) {
            timeBadge.textContent = formattedTime;
          }
        } else if (timeBadge) {
          timeBadge.remove();
        }
      }

      // 4. 挂载原生消息元信息（楼层号 / 生成计时器 / 符元数，保留原节点实时流式更新）
      syncMessageMeta(mesEl, { isUser, isSystem });

      // 5. 挂载一键操作栏（重生 / Swipe / 编辑 / 复制 / 删除 / 更多）
      syncMessageActions(mesEl, {
        isUser,
        isSystem,
        isLastAi: idx === lastAiIndex,
        isLastMes: idx === mesList.length - 1,
        chatArray,
      });

      prevSenderKey = isSystem ? null : senderKey;
      if (dayKey) prevDayKey = dayKey;
      if (tsMs !== null) prevMs = tsMs;
    }

    updateJumpBottomVisibility(chatEl);
  }

  function scheduleSync() {
    if (rafId) return;
    rafId = doc.defaultView.requestAnimationFrame(() => {
      rafId = 0;
      syncMessages();
    });
  }

  function updateJumpBottomVisibility(chatEl) {
    if (!jumpBottomBtn || !chatEl) return;
    if (!bridge.getActiveEntity()) {
      jumpBottomBtn.hidden = true;
      return;
    }
    const distance = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
    jumpBottomBtn.hidden = distance < 240;
  }

  function mountJumpBottomButton() {
    const sheld = doc.getElementById('sheld');
    const chatEl = doc.getElementById('chat');
    if (!sheld || !chatEl) return;

    if (!jumpBottomBtn) {
      jumpBottomBtn = doc.createElement('button');
      jumpBottomBtn.id = 'stdc-jump-bottom';
      jumpBottomBtn.type = 'button';
      jumpBottomBtn.className = 'stdc-jump-bottom';
      jumpBottomBtn.hidden = true;
      jumpBottomBtn.innerHTML = `${svgIcon('arrowDown', 'stdc-ico stdc-ico--xs')}<span>回到底部</span>`;
      jumpBottomBtn.addEventListener('click', () => {
        chatEl.scrollTo({ top: chatEl.scrollHeight, behavior: 'smooth' });
      });
      sheld.appendChild(jumpBottomBtn);
    }

    if (!scrollListenerBound) {
      const onScroll = () => updateJumpBottomVisibility(chatEl);
      chatEl.addEventListener('scroll', onScroll, { passive: true });
      scrollListenerBound = () => chatEl.removeEventListener('scroll', onScroll);
    }
  }

  function start() {
    const chatEl = doc.getElementById('chat');
    if (!chatEl) return;
    ensureExtraDismissListener();
    mountJumpBottomButton();
    syncMessages();

    observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((m) => {
        if (m.type !== 'childList') return false;
        for (const node of [...m.addedNodes, ...m.removedNodes]) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains('stdc-date-divider')) continue;
          if (node.id === 'stdc-chat-hero') continue;
          return true;
        }
        return false;
      });
      if (relevant) scheduleSync();
    });
    observer.observe(chatEl, { childList: true });
  }

  function destroy() {
    if (rafId) {
      doc.defaultView.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (scrollListenerBound) {
      scrollListenerBound();
      scrollListenerBound = null;
    }
    if (extraDismissBound) {
      extraDismissBound();
      extraDismissBound = null;
    }
    closeMoreMenu();
    restoreMovedMetaNodes();
    if (doc.documentElement) {
      delete doc.documentElement.dataset.stdcHasActive;
    }
    if (jumpBottomBtn) {
      jumpBottomBtn.remove();
      jumpBottomBtn = null;
    }
    const chatEl = doc.getElementById('chat');
    if (chatEl) {
      chatEl.querySelector(':scope > #stdc-chat-hero')?.remove();
      for (const el of chatEl.querySelectorAll('.stdc-date-divider, .stdc-role-badge, .stdc-time-badge, .stdc-mes-meta, .stdc-mes-actions')) {
        el.remove();
      }
      for (const mes of chatEl.querySelectorAll('.mes.stdc-mes-grouped, .mes.stdc-extra-open')) {
        mes.classList.remove('stdc-mes-grouped', 'stdc-extra-open');
      }
    }
  }

  start();
  return {
    sync: scheduleSync,
    destroy,
  };
}
