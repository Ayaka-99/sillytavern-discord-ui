import { svgIcon } from '../core/icons.js?v=0.9.1';
import { formatChannelLabel } from '../core/time-format.js?v=0.9.1';
import { createAvatarElement } from './shell.js?v=0.9.1';

export function mountChatHeader({
  container,
  popoverLayer,
  doc = globalThis.document,
  store,
  bridge,
  onBackToHub,
  onToggleInspector,
  onOpenSettings,
}) {
  let jumpPopoverEl = null;

  function closeJumpPopover() {
    if (jumpPopoverEl) {
      jumpPopoverEl.remove();
      jumpPopoverEl = null;
    }
  }

  function openFloorJumpPopover(anchorBtn) {
    if (jumpPopoverEl) {
      closeJumpPopover();
      return;
    }

    const chatEl = doc.getElementById('chat');
    const active = bridge.getActiveEntity();
    const mesNodes = chatEl
      ? Array.from(chatEl.querySelectorAll(':scope > .mes')).filter((el) => {
        const msgType = el.getAttribute('type');
        if (msgType === 'welcome_prompt') return false;
        if (!active && msgType === 'assistant_message') return false;
        return true;
      })
      : [];
    const total = mesNodes.length;

    const pop = doc.createElement('div');
    pop.className = 'stdc-popover stdc-jump-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '快速跳转楼层');

    const head = doc.createElement('div');
    head.className = 'stdc-popover-header';
    head.innerHTML = `<span>楼层导航 · 共 ${total} 楼</span>`;
    pop.appendChild(head);

    const body = doc.createElement('div');
    body.className = 'stdc-jump-body';

    const form = doc.createElement('form');
    form.className = 'stdc-jump-form';

    const input = doc.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = String(Math.max(1, total));
    input.placeholder = total > 0 ? `输入楼层号 (1 - ${total})` : '当前暂无消息';
    input.disabled = total === 0;

    const goBtn = doc.createElement('button');
    goBtn.type = 'submit';
    goBtn.className = 'stdc-btn stdc-btn--brand';
    goBtn.textContent = '跳转';
    goBtn.disabled = total === 0;

    form.append(input, goBtn);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const floor = Number(input.value);
      if (!Number.isInteger(floor) || floor < 1 || floor > total) return;
      const target = mesNodes[floor - 1];
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.classList.add('stdc-mes-flash');
      setTimeout(() => target?.classList.remove('stdc-mes-flash'), 1200);
      closeJumpPopover();
    });

    const quickRow = doc.createElement('div');
    quickRow.className = 'stdc-jump-quick';

    const topBtn = doc.createElement('button');
    topBtn.type = 'button';
    topBtn.className = 'stdc-btn stdc-btn--subtle';
    topBtn.textContent = '回到首楼';
    topBtn.disabled = total === 0;
    topBtn.addEventListener('click', () => {
      if (chatEl) chatEl.scrollTo({ top: 0, behavior: 'smooth' });
      closeJumpPopover();
    });

    const botBtn = doc.createElement('button');
    botBtn.type = 'button';
    botBtn.className = 'stdc-btn stdc-btn--subtle';
    botBtn.textContent = '跳至最新';
    botBtn.disabled = total === 0;
    botBtn.addEventListener('click', () => {
      if (chatEl) chatEl.scrollTo({ top: chatEl.scrollHeight, behavior: 'smooth' });
      closeJumpPopover();
    });

    quickRow.append(topBtn, botBtn);
    body.append(form, quickRow);
    pop.appendChild(body);
    popoverLayer.appendChild(pop);
    jumpPopoverEl = pop;

    const rect = anchorBtn.getBoundingClientRect();
    pop.style.top = `${rect.bottom + 8}px`;
    pop.style.right = `${Math.max(10, doc.defaultView.innerWidth - rect.right)}px`;
    if (total > 0) input.focus();

    const onOutside = (event) => {
      if (!pop.contains(event.target) && !anchorBtn.contains(event.target)) {
        closeJumpPopover();
        doc.removeEventListener('pointerdown', onOutside, true);
      }
    };
    setTimeout(() => doc.addEventListener('pointerdown', onOutside, true), 0);
  }

  function render() {
    const active = bridge.getActiveEntity();
    const isMobile = store.get('resolvedLayout') === 'mobile';
    const inspectorOpen = store.get('inspectorOpen');
    const modelLabel = bridge.getCurrentModelLabel();

    container.textContent = '';

    const left = doc.createElement('div');
    left.className = 'stdc-chat-header-left';

    if (isMobile) {
      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'stdc-header-icon-btn stdc-mobile-back';
      backBtn.title = '返回消息与频道列表';
      backBtn.setAttribute('aria-label', '返回列表');
      backBtn.innerHTML = svgIcon('arrowLeft', 'stdc-ico');
      backBtn.addEventListener('click', () => onBackToHub?.());
      left.appendChild(backBtn);
    }

    const identityBtn = doc.createElement('button');
    identityBtn.type = 'button';
    identityBtn.className = 'stdc-header-identity';
    identityBtn.title = active ? `查看 ${active.name} 的角色资料` : '暂未选择对话';

    if (active) {
      if (isMobile) {
        const avWrap = doc.createElement('span');
        avWrap.className = 'stdc-header-avatar-wrap';
        avWrap.appendChild(createAvatarElement(doc, {
          url: active.avatarUrl,
          name: active.name,
          size: 32,
        }));
        const dot = doc.createElement('span');
        dot.className = 'stdc-status-dot is-online';
        avWrap.appendChild(dot);
        identityBtn.appendChild(avWrap);
      } else {
        const prefix = doc.createElement('span');
        prefix.className = 'stdc-header-prefix';
        prefix.innerHTML = svgIcon(active.kind === 'group' ? 'hash' : 'at', 'stdc-ico stdc-ico--sm');
        identityBtn.appendChild(prefix);
      }

      const textGroup = doc.createElement('span');
      textGroup.className = 'stdc-header-titles';

      const titleRow = doc.createElement('span');
      titleRow.className = 'stdc-header-name-row';

      const nameEl = doc.createElement('span');
      nameEl.className = 'stdc-header-name';
      nameEl.textContent = active.name;
      titleRow.appendChild(nameEl);

      if (isMobile) {
        const chev = doc.createElement('span');
        chev.className = 'stdc-header-chev';
        chev.innerHTML = svgIcon('chevronRight', 'stdc-ico stdc-ico--xs');
        titleRow.appendChild(chev);
      }

      textGroup.appendChild(titleRow);

      const channelName = active.chatId ? formatChannelLabel(active.chatId, active.name) : null;
      const subText = isMobile
        ? (channelName || modelLabel)
        : (channelName ? `# ${channelName}` : null);
      if (subText) {
        const subEl = doc.createElement('span');
        subEl.className = 'stdc-header-sub';
        subEl.textContent = subText;
        textGroup.appendChild(subEl);
      }

      identityBtn.appendChild(textGroup);
      identityBtn.addEventListener('click', () => onToggleInspector?.());
    } else {
      const placeholder = doc.createElement('span');
      placeholder.className = 'stdc-header-name';
      placeholder.textContent = '未选择对话';
      identityBtn.appendChild(placeholder);
      identityBtn.disabled = true;
    }

    left.appendChild(identityBtn);

    if (!isMobile && modelLabel) {
      const modelChip = doc.createElement('button');
      modelChip.type = 'button';
      modelChip.className = 'stdc-model-chip';
      modelChip.title = '点击打开 API 连接与模型设置';
      modelChip.textContent = modelLabel;
      modelChip.addEventListener('click', () => onOpenSettings?.('api'));
      left.appendChild(modelChip);
    }

    const right = doc.createElement('div');
    right.className = 'stdc-chat-header-right';

    const floorBtn = doc.createElement('button');
    floorBtn.type = 'button';
    floorBtn.className = 'stdc-header-icon-btn';
    floorBtn.title = '楼层跳转';
    floorBtn.setAttribute('aria-label', '楼层跳转');
    floorBtn.innerHTML = svgIcon('layers', 'stdc-ico stdc-ico--sm');
    floorBtn.addEventListener('click', () => openFloorJumpPopover(floorBtn));

    const inspectorActive = Boolean(active) && Boolean(inspectorOpen);
    const inspectorBtn = doc.createElement('button');
    inspectorBtn.type = 'button';
    inspectorBtn.className = `stdc-header-icon-btn ${inspectorActive ? 'is-active' : ''}`.trim();
    inspectorBtn.title = inspectorActive ? '收起角色资料栏' : '展开角色资料栏';
    inspectorBtn.setAttribute('aria-label', '切换角色资料栏');
    inspectorBtn.innerHTML = svgIcon('panelRight', 'stdc-ico stdc-ico--sm');
    inspectorBtn.disabled = !active;
    inspectorBtn.addEventListener('click', () => onToggleInspector?.());

    const settingsBtn = doc.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'stdc-header-icon-btn';
    settingsBtn.title = '用户设置';
    settingsBtn.setAttribute('aria-label', '打开用户设置');
    settingsBtn.innerHTML = svgIcon('gear', 'stdc-ico stdc-ico--sm');
    settingsBtn.addEventListener('click', () => onOpenSettings?.('appearance'));

    right.append(floorBtn, inspectorBtn, settingsBtn);
    container.append(left, right);
  }

  render();
  return {
    render,
    closeJumpPopover,
    destroy() {
      closeJumpPopover();
    },
  };
}
