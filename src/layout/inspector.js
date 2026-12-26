import { svgIcon } from '../core/icons.js?v=0.9.0';
import { createAvatarElement } from './shell.js?v=0.9.0';

/**
 * 右侧角色资料栏（桌机） & 底部抽屉资料卡（手机 1:1 对齐实拍图 4）。
 * 支持查看角色/群聊简介、快捷进入存档频道、跳转原生角色卡编辑、以及实时读写酒馆「作者注释 (Author's Note)」。
 */
export function mountInspector({
  container,
  backdrop,
  doc = globalThis.document,
  store,
  bridge,
  onClose,
  onOpenChannelView,
  onOpenSettings,
}) {
  let overrideTarget = null; // { kind: 'character' | 'group', entity }
  let activeTab = 'about'; // 'about' | 'chat'

  // 手机端底部抽屉下拉手势
  let dragStartY = null;
  let dragDeltaY = 0;

  function resolveTarget() {
    if (overrideTarget) return overrideTarget;
    const active = bridge.getActiveEntity();
    if (!active) return null;
    return {
      kind: active.kind,
      entity: active.kind === 'group' ? active.group : active.character,
      activeMeta: active,
    };
  }

  function readAuthorsNoteValue() {
    const textarea = doc.getElementById('extension_floating_prompt');
    if (textarea) return { available: true, value: textarea.value };
    return { available: false, value: '' };
  }

  function writeAuthorsNoteValue(nextVal) {
    const textarea = doc.getElementById('extension_floating_prompt');
    if (!textarea) return false;
    textarea.value = nextVal;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function openNativeCharacterEditor(entity, kind) {
    onClose?.();
    if (kind === 'character') {
      onOpenSettings?.('character');
      return;
    }
    onOpenSettings?.('character');
  }

  function render() {
    const isMobile = store.get('resolvedLayout') === 'mobile';
    const isOpen = isMobile
      ? store.get('mobilePane') === 'inspector'
      : Boolean(store.get('inspectorOpen'));

    const target = resolveTarget();
    const hasTarget = Boolean(target?.entity);
    const desktopVisible = !isMobile && isOpen && hasTarget;
    if (doc.documentElement) {
      doc.documentElement.dataset.stdcInspectorActive = desktopVisible ? 'on' : 'off';
    }
    backdrop.hidden = !(isMobile && isOpen);
    container.setAttribute('aria-hidden', (isMobile ? isOpen : desktopVisible) ? 'false' : 'true');

    container.textContent = '';

    if (!hasTarget) {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = '请先选择一个角色或群聊以查看资料卡';
      container.appendChild(empty);
      return;
    }

    const { kind, entity } = target;
    const name = entity.name || '未命名角色';
    const avatarUrl = kind === 'group' ? (entity.avatar_url || null) : bridge.getAvatarUrl(entity.avatar);
    const tags = bridge.getEntityTags(kind === 'group' ? String(entity.id) : entity.avatar);
    const creator = entity.data?.creator || entity.creator || null;
    const version = entity.data?.character_version || null;
    const description = kind === 'group'
      ? (entity.description || null)
      : (entity.description || entity.data?.description || null);
    const personality = kind === 'group' ? null : (entity.personality || entity.data?.personality || null);
    const scenario = kind === 'group' ? null : (entity.scenario || entity.data?.scenario || null);
    const creatorNotes = kind === 'group' ? null : (entity.data?.creator_notes || entity.creatorcomment || null);

    const sheet = doc.createElement('div');
    sheet.className = 'stdc-profile-sheet';

    // 1. 手机端顶部拖拽把手（对齐实拍图 4）
    if (isMobile) {
      const grabberWrap = doc.createElement('div');
      grabberWrap.className = 'stdc-sheet-grabber-wrap';
      const grabber = doc.createElement('span');
      grabber.className = 'stdc-sheet-grabber';
      grabberWrap.appendChild(grabber);
      sheet.appendChild(grabberWrap);
    }

    // 2. 顶部横幅 + 悬浮圆形操作按钮（编辑 / 关闭）
    const banner = doc.createElement('div');
    banner.className = 'stdc-profile-banner';
    const hue = Array.from(name).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 360, 210);
    banner.style.setProperty('--banner-hue', String(hue));

    const bannerActions = doc.createElement('div');
    bannerActions.className = 'stdc-profile-banner-actions';

    const editBtn = doc.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'stdc-banner-circle-btn';
    editBtn.title = kind === 'group' ? '管理群聊设置' : '编辑角色卡';
    editBtn.setAttribute('aria-label', kind === 'group' ? '管理群聊设置' : '编辑角色卡');
    editBtn.innerHTML = svgIcon('edit', 'stdc-ico stdc-ico--sm');
    editBtn.addEventListener('click', () => openNativeCharacterEditor(entity, kind));

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'stdc-banner-circle-btn';
    closeBtn.title = '关闭资料栏';
    closeBtn.setAttribute('aria-label', '关闭资料栏');
    closeBtn.innerHTML = svgIcon('close', 'stdc-ico stdc-ico--sm');
    closeBtn.addEventListener('click', () => onClose?.());

    bannerActions.append(editBtn, closeBtn);
    banner.appendChild(bannerActions);
    sheet.appendChild(banner);

    // 3. 叠压头像区 + 名称与徽章（对齐实拍图 4）
    const identity = doc.createElement('div');
    identity.className = 'stdc-profile-identity';

    const avWrap = doc.createElement('div');
    avWrap.className = 'stdc-profile-avatar-ring';
    avWrap.appendChild(createAvatarElement(doc, { url: avatarUrl, name, size: 78 }));
    const statusDot = doc.createElement('span');
    statusDot.className = 'stdc-status-dot is-online';
    avWrap.appendChild(statusDot);

    const h3 = doc.createElement('h3');
    h3.className = 'stdc-profile-name';
    h3.textContent = name;

    const handleRow = doc.createElement('div');
    handleRow.className = 'stdc-profile-handle';
    const metaParts = [];
    if (kind === 'group') {
      metaParts.push(`群聊 · ${entity.members?.length || 0} 位成员`);
    } else {
      metaParts.push(creator ? `作者：${creator}` : '角色卡');
      if (version) metaParts.push(`v${version}`);
    }
    handleRow.textContent = metaParts.join(' · ');

    identity.append(avWrap, h3, handleRow);

    if (tags.length > 0) {
      const tagRow = doc.createElement('div');
      tagRow.className = 'stdc-profile-tags';
      for (const t of tags.slice(0, 6)) {
        const chip = doc.createElement('span');
        chip.className = 'stdc-tag-chip';
        if (t.color) chip.style.setProperty('--chip-accent', t.color);
        chip.textContent = t.name;
        tagRow.appendChild(chip);
      }
      identity.appendChild(tagRow);
    }

    // 4. 双等宽主操作按钮（对齐实拍图 4：私信/存档频道 + 编辑角色卡）
    const ctaRow = doc.createElement('div');
    ctaRow.className = 'stdc-profile-cta-row';

    const chanBtn = doc.createElement('button');
    chanBtn.type = 'button';
    chanBtn.className = 'stdc-profile-cta';
    chanBtn.innerHTML = `${svgIcon('hash', 'stdc-ico stdc-ico--sm')}<span>全部存档频道</span>`;
    chanBtn.addEventListener('click', () => {
      const key = kind === 'group' ? `group:${entity.id}` : `char:${entity.avatar}`;
      onOpenChannelView?.(key);
    });

    const cardBtn = doc.createElement('button');
    cardBtn.type = 'button';
    cardBtn.className = 'stdc-profile-cta';
    cardBtn.innerHTML = `${svgIcon('edit', 'stdc-ico stdc-ico--sm')}<span>${kind === 'group' ? '管理群聊' : '编辑角色卡'}</span>`;
    cardBtn.addEventListener('click', () => openNativeCharacterEditor(entity, kind));

    ctaRow.append(chanBtn, cardBtn);
    identity.appendChild(ctaRow);
    sheet.appendChild(identity);

    // 5. 双 Tab 切换栏（角色设定 / 对话笔记，对齐实拍图 4）
    const tabBar = doc.createElement('div');
    tabBar.className = 'stdc-profile-tabs';
    const tabs = [
      ['about', kind === 'group' ? '群聊概览' : '角色设定'],
      ['chat', '对话与注释'],
    ];
    for (const [id, label] of tabs) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-profile-tab ${activeTab === id ? 'is-active' : ''}`.trim();
      btn.textContent = label;
      btn.addEventListener('click', () => {
        activeTab = id;
        render();
      });
      tabBar.appendChild(btn);
    }
    sheet.appendChild(tabBar);

    // 6. Tab 内容滚动区
    const body = doc.createElement('div');
    body.className = 'stdc-profile-scroll';

    if (activeTab === 'about') {
      if (creatorNotes) {
        body.appendChild(createProfileCard(doc, '作者说明', creatorNotes));
      }
      if (description) {
        body.appendChild(createProfileCard(doc, kind === 'group' ? '群聊简介' : '角色设定简介', description, 380));
      }
      if (personality) {
        body.appendChild(createProfileCard(doc, '性格摘要', personality, 220));
      }
      if (scenario) {
        body.appendChild(createProfileCard(doc, '场景设定', scenario, 220));
      }
      if (kind === 'group' && Array.isArray(entity.members) && entity.members.length > 0) {
        const memCard = doc.createElement('div');
        memCard.className = 'stdc-profile-card';
        const heading = doc.createElement('div');
        heading.className = 'stdc-profile-card-title';
        heading.textContent = `群聊成员 (${entity.members.length})`;
        memCard.appendChild(heading);

        const chars = bridge.getCharacters();
        for (const avKey of entity.members) {
          const mem = chars.find((c) => c.avatar === avKey);
          if (!mem) continue;
          const mBtn = doc.createElement('button');
          mBtn.type = 'button';
          mBtn.className = 'stdc-member-mini';
          mBtn.appendChild(createAvatarElement(doc, {
            url: bridge.getAvatarUrl(mem.avatar),
            name: mem.name,
            size: 26,
          }));
          const s = doc.createElement('span');
          s.textContent = mem.name;
          mBtn.appendChild(s);
          mBtn.addEventListener('click', () => {
            overrideTarget = { kind: 'character', entity: mem };
            render();
          });
          memCard.appendChild(mBtn);
        }
        body.appendChild(memCard);
      }
      if (!creatorNotes && !description && !personality && !scenario && kind !== 'group') {
        const emptyCard = createProfileCard(doc, '角色设定', '该角色卡暂未填写简介或设定说明。');
        body.appendChild(emptyCard);
      }
    } else {
      // 对话与作者注释（对齐实拍图 4 底部的 Notes 卡片）
      const an = readAuthorsNoteValue();
      const noteCard = doc.createElement('div');
      noteCard.className = 'stdc-profile-card';

      const head = doc.createElement('div');
      head.className = 'stdc-profile-card-head';
      head.innerHTML = `<span class="stdc-profile-card-title" title="Author's Note">作者注释</span>`;
      const openAnBtn = doc.createElement('button');
      openAnBtn.type = 'button';
      openAnBtn.className = 'stdc-link-btn';
      openAnBtn.textContent = '高级深度设置';
      openAnBtn.addEventListener('click', () => {
        bridge.triggerNativeClick('#option_toggle_AN');
      });
      head.appendChild(openAnBtn);
      noteCard.appendChild(head);

      if (an.available) {
        const ta = doc.createElement('textarea');
        ta.className = 'stdc-note-textarea';
        ta.rows = 5;
        ta.placeholder = '输入需要注入当前对话上下文的剧情备忘、人设补充或写作指令…';
        ta.value = an.value;
        ta.addEventListener('input', () => {
          writeAuthorsNoteValue(ta.value);
        });
        noteCard.appendChild(ta);
      } else {
        const tip = doc.createElement('p');
        tip.className = 'stdc-profile-card-text';
        tip.textContent = '当前未检测到原生作者注释输入框，点击右上角「高级深度设置」打开。';
        noteCard.appendChild(tip);
      }

      body.appendChild(noteCard);

      // 当前会话统计卡片
      const ctx = bridge.getContext();
      const msgCount = Array.isArray(ctx?.chat) ? ctx.chat.length : 0;
      const modelLabel = bridge.getCurrentModelLabel() || '未连接模型';
      const statsCard = createProfileCard(
        doc,
        '当前对话状态',
        `消息楼层：${msgCount} 条\n当前模型：${modelLabel}\n当前存档：${ctx?.getCurrentChatId?.() || '无'}`,
      );
      body.appendChild(statsCard);
    }

    sheet.appendChild(body);
    container.appendChild(sheet);
  }

  function createProfileCard(docRef, title, text, maxLen = 0) {
    const card = docRef.createElement('div');
    card.className = 'stdc-profile-card';
    const h = docRef.createElement('div');
    h.className = 'stdc-profile-card-title';
    h.textContent = title;
    const p = docRef.createElement('p');
    p.className = 'stdc-profile-card-text';
    const str = String(text).trim();
    p.textContent = maxLen > 0 && str.length > maxLen ? `${str.slice(0, maxLen)}…` : str;
    card.append(h, p);
    return card;
  }

  // 手机端背景遮罩点击 & 下拉关闭
  backdrop.addEventListener('click', () => onClose?.());

  container.addEventListener('touchstart', (e) => {
    if (store.get('resolvedLayout') !== 'mobile') return;
    const scrollEl = container.querySelector('.stdc-profile-scroll');
    if (scrollEl && scrollEl.scrollTop > 0) return;
    dragStartY = e.touches[0]?.clientY ?? null;
    dragDeltaY = 0;
  }, { passive: true });

  container.addEventListener('touchmove', (e) => {
    if (dragStartY === null) return;
    const y = e.touches[0]?.clientY ?? dragStartY;
    dragDeltaY = Math.max(0, y - dragStartY);
    if (dragDeltaY > 4) {
      container.style.transform = `translate3d(0, ${dragDeltaY}px, 0)`;
    }
  }, { passive: true });

  container.addEventListener('touchend', () => {
    if (dragStartY === null) return;
    container.style.transform = '';
    if (dragDeltaY > 90) onClose?.();
    dragStartY = null;
    dragDeltaY = 0;
  });

  render();
  return {
    render,
    inspectEntity(entity, kind) {
      overrideTarget = entity ? { kind, entity } : null;
      render();
    },
    clearOverride() {
      overrideTarget = null;
      render();
    },
    destroy() {
      if (doc.documentElement) {
        delete doc.documentElement.dataset.stdcInspectorActive;
      }
    },
  };
}
