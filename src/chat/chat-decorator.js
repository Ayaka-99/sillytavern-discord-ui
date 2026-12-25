import { svgIcon } from '../core/icons.js?v=0.4.0';
import {
  formatChannelLabel,
  formatDateDividerZh,
  formatMessageTimeZh,
  parseStTimestamp,
} from '../core/time-format.js?v=0.4.0';
import { createAvatarElement } from '../layout/shell.js?v=0.4.0';

const GROUP_WINDOW_MS = 7 * 60_000;

export function mountChatDecorator({
  doc = globalThis.document,
  store,
  bridge,
  onOpenInspector,
  onStartNewChat,
}) {
  let observer = null;
  let rafId = 0;
  let jumpBottomBtn = null;
  let scrollListenerBound = null;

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
      if (!hero) {
        hero = doc.createElement('div');
        hero.id = 'stdc-chat-hero';
        hero.className = 'stdc-chat-hero stdc-chat-hero--empty';
      } else {
        hero.className = 'stdc-chat-hero stdc-chat-hero--empty';
        hero.textContent = '';
      }
      hero.innerHTML = `
        <div class="stdc-hero-empty-icon">${svgIcon('dm', 'stdc-ico stdc-ico--lg')}</div>
        <h2 class="stdc-hero-title">欢迎来到 Discord 风格酒馆</h2>
        <p class="stdc-hero-desc">从左侧选择任意角色、群聊或存档频道开始对话，或点击左下角齿轮打开完整酒馆设置。</p>
      `;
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

    ensureHeroAndEmptyState(chatEl);

    const ctx = bridge.getContext();
    const chatArray = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const groupingEnabled = store.get('compactGrouping') !== false;
    const nowMs = Date.now();

    // 先移除旧的日期分隔线，再基于真实消息流重算（O(N)，不触碰用户消息 DOM 内容）
    for (const oldDiv of chatEl.querySelectorAll(':scope > .stdc-date-divider')) {
      oldDiv.remove();
    }

    const mesList = Array.from(chatEl.querySelectorAll(':scope > .mes'));
    let prevSenderKey = null;
    let prevDayKey = null;
    let prevMs = null;

    for (const mesEl of mesList) {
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
    if (jumpBottomBtn) {
      jumpBottomBtn.remove();
      jumpBottomBtn = null;
    }
    const chatEl = doc.getElementById('chat');
    if (chatEl) {
      chatEl.querySelector(':scope > #stdc-chat-hero')?.remove();
      for (const el of chatEl.querySelectorAll('.stdc-date-divider, .stdc-role-badge, .stdc-time-badge')) {
        el.remove();
      }
      for (const mes of chatEl.querySelectorAll('.mes.stdc-mes-grouped')) {
        mes.classList.remove('stdc-mes-grouped');
      }
    }
  }

  start();
  return {
    sync: scheduleSync,
    destroy,
  };
}
