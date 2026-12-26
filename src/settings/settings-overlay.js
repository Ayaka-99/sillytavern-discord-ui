import { svgIcon } from '../core/icons.js?v=0.9.2';
import { mountWorldDashboard } from './world-view.js?v=0.9.2';
import { mountDiagnosticsPanel } from './diagnostics-view.js?v=0.9.2';

export const SETTINGS_SECTIONS = Object.freeze([
  {
    group: 'ST-DC 界面与外观',
    items: [
      { id: 'appearance', label: '外观与布局', icon: 'palette', nativeId: null },
      { id: 'diagnostics', label: '诊断与反馈', icon: 'activity', nativeId: null },
    ],
  },
  {
    group: '酒馆核心设置',
    items: [
      { id: 'api', label: 'API 连接与模型', icon: 'plug', nativeId: 'rm_api_block' },
      { id: 'presets', label: 'AI 预设与采样', icon: 'sliders', nativeId: 'left-nav-panel' },
      { id: 'formatting', label: '高级格式化', icon: 'sparkles', nativeId: 'AdvancedFormatting' },
      { id: 'worldinfo', label: '世界书 (World Info)', icon: 'book', nativeId: 'WorldInfo' },
      { id: 'persona', label: '人设管理', icon: 'user', nativeId: 'PersonaManagement' },
      { id: 'character', label: '角色卡与群聊管理', icon: 'users', nativeId: 'right-nav-panel' },
      { id: 'user', label: '酒馆通用设置', icon: 'gear', nativeId: 'user-settings-block' },
      { id: 'backgrounds', label: '背景图库', icon: 'image', nativeId: 'Backgrounds' },
      { id: 'extensions', label: '扩展管理', icon: 'puzzle', nativeId: 'rm_extensions_block' },
    ],
  },
]);

function findSectionItem(tabId) {
  for (const sec of SETTINGS_SECTIONS) {
    const found = sec.items.find((item) => item.id === tabId);
    if (found) return found;
  }
  return SETTINGS_SECTIONS[0].items[0];
}

export function mountSettingsOverlay({
  container,
  doc = globalThis.document,
  win = globalThis.window,
  store,
  bridge,
  domMover,
  safety,
  diagnostics,
  onClose,
  onEnterChat,
}) {
  let mobileView = 'menu'; // 'menu' | 'detail'
  let mountedNativeEl = null;
  let mountedHadClosed = false;
  let customDashCleanup = null;

  function releaseNativeDrawer() {
    if (customDashCleanup) {
      customDashCleanup();
      customDashCleanup = null;
    }
    if (mountedNativeEl) {
      mountedNativeEl.classList.remove('stdc-hosted-drawer');
      if (mountedHadClosed) {
        mountedNativeEl.classList.remove('openDrawer');
        mountedNativeEl.classList.add('closedDrawer');
      }
      mountedNativeEl = null;
      mountedHadClosed = false;
    }
    domMover.restoreGroup('settings-panel');
  }

  function close() {
    releaseNativeDrawer();
    container.hidden = true;
    store.set({ settingsOpen: false });
    onClose?.();
  }

  function open(tabId = 'appearance', { directDetail = false } = {}) {
    const item = findSectionItem(tabId);
    mobileView = (store.get('resolvedLayout') === 'mobile' && !directDetail && tabId === 'appearance')
      ? 'menu'
      : 'detail';
    diagnostics?.breadcrumb('open_settings', `tab=${item.id}`);
    store.set({ settingsOpen: true, settingsTab: item.id });
    container.hidden = false;
    render();
  }

  function renderAppearancePanel(stage) {
    const curTheme = store.get('theme');
    const curLayout = store.get('layout');
    const curChatStyle = store.get('chatStyle') || 'bubble';
    const curChatWidth = store.get('chatWidth') || 'cozy';
    const curChatFont = store.get('chatFont') || 'sans';
    const curTextTone = store.get('textTone') || 'soft';
    const curQuoteColor = store.get('quoteColor') || 'gold';
    const fontScale = store.get('fontScale');
    const lineHeight = store.get('lineHeight');
    const grouping = store.get('compactGrouping');
    const roleBadge = store.get('showRoleBadge');
    const timestamps = store.get('showTimestamps');

    const wrap = doc.createElement('div');
    wrap.className = 'stdc-settings-form';

    function selectInGroup(groupEl, activeEl) {
      for (const child of groupEl.children) {
        child.classList.toggle('is-selected', child === activeEl);
      }
    }

    // 1. 主题色板选择
    const themeBlock = doc.createElement('section');
    themeBlock.className = 'stdc-settings-block';
    themeBlock.innerHTML = '<h4>主题配色</h4><p class="stdc-settings-desc">仅采用 Discord 官方三套核心色板，保证全站视觉与对比度一致。</p>';

    const themeGrid = doc.createElement('div');
    themeGrid.className = 'stdc-theme-grid';
    const themes = [
      { id: 'auto', label: '自动适配', desc: '手机纯黑 · 桌机暗夜', swatch: 'auto' },
      { id: 'dark', label: '暗夜深灰 (Dark)', desc: '经典桌面舒适护眼', swatch: 'dark' },
      { id: 'onyx', label: '纯黑护眼 (Onyx)', desc: 'OLED 纯黑高对比', swatch: 'onyx' },
      { id: 'light', label: '日间浅色 (Light)', desc: '明亮清晰阅读模式', swatch: 'light' },
    ];
    for (const t of themes) {
      const card = doc.createElement('button');
      card.type = 'button';
      card.className = `stdc-choice-card ${curTheme === t.id ? 'is-selected' : ''}`.trim();
      card.innerHTML = `
        <span class="stdc-swatch stdc-swatch--${t.swatch}"></span>
        <span class="stdc-choice-meta">
          <strong>${t.label}</strong>
          <small>${t.desc}</small>
        </span>
      `;
      card.addEventListener('click', () => {
        selectInGroup(themeGrid, card);
        store.set({ theme: t.id });
      });
      themeGrid.appendChild(card);
    }
    themeBlock.appendChild(themeGrid);

    // 2. 响应式布局锁定
    const layoutBlock = doc.createElement('section');
    layoutBlock.className = 'stdc-settings-block';
    layoutBlock.innerHTML = '<h4>界面布局模式</h4><p class="stdc-settings-desc">默认按视口宽度 768px 自动切换桌机三栏与手机双窗格，也可手动锁定。</p>';

    const layoutRow = doc.createElement('div');
    layoutRow.className = 'stdc-seg-group';
    const layouts = [
      ['auto', '自动响应'],
      ['pc', '锁定桌机'],
      ['mobile', '锁定手机'],
    ];
    for (const [id, label] of layouts) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-seg-btn ${curLayout === id ? 'is-selected' : ''}`.trim();
      btn.textContent = label;
      btn.addEventListener('click', () => {
        selectInGroup(layoutRow, btn);
        store.set({ layout: id });
      });
      layoutRow.appendChild(btn);
    }
    layoutBlock.appendChild(layoutRow);

    // 3. 阅读排版滑块与对话排布模式
    const typoBlock = doc.createElement('section');
    typoBlock.className = 'stdc-settings-block';
    typoBlock.innerHTML = '<h4>对话排版与字体</h4><p class="stdc-settings-desc">自由切换气泡方向、左右留白栏宽、多款中文字体与台词配色，让长剧情阅读更舒展。</p>';

    const chatStyleRow = doc.createElement('div');
    chatStyleRow.className = 'stdc-seg-group';
    const chatStyles = [
      ['bubble', '一问一答（我右他左）'],
      ['cozy', '经典全左'],
    ];
    for (const [id, label] of chatStyles) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-seg-btn ${curChatStyle === id ? 'is-selected' : ''}`.trim();
      btn.textContent = label;
      btn.addEventListener('click', () => {
        selectInGroup(chatStyleRow, btn);
        store.set({ chatStyle: id });
      });
      chatStyleRow.appendChild(btn);
    }

    const widthLabel = doc.createElement('div');
    widthLabel.className = 'stdc-settings-subhead';
    widthLabel.textContent = '正文阅读栏宽（控制左右留白与信息密度）';

    const widthRow = doc.createElement('div');
    widthRow.className = 'stdc-seg-group';
    const widthModes = [
      ['cozy', '舒适窄版'],
      ['standard', '标准'],
      ['wide', '宽幅满版'],
    ];
    for (const [id, label] of widthModes) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-seg-btn ${curChatWidth === id ? 'is-selected' : ''}`.trim();
      btn.textContent = label;
      btn.addEventListener('click', () => {
        selectInGroup(widthRow, btn);
        store.set({ chatWidth: id });
      });
      widthRow.appendChild(btn);
    }

    const fontLabel = doc.createElement('div');
    fontLabel.className = 'stdc-settings-subhead';
    fontLabel.textContent = '聊天正文字体（附实时字形预览）';

    const fontGrid = doc.createElement('div');
    fontGrid.className = 'stdc-font-grid';
    const fontPresets = [
      ['sans', '系统现代黑体', '清晰利落 · 默认首选'],
      ['serif', '思源文学宋体', '长篇小说 · 报刊典雅'],
      ['wenkai', '霞鹜文楷', '国风温润 · 仙侠人气'],
      ['kai', '古典楷体', '笔锋舒展 · 手书质感'],
      ['fangsong', '纸书仿宋', '古籍排印 · 清瘦雅致'],
      ['rounded', '柔和圆体', '轻松日常 · 现代可爱'],
      ['mono', '终端等宽', '科幻机能 · 极客叙事'],
    ];
    for (const [id, label, desc] of fontPresets) {
      const card = doc.createElement('button');
      card.type = 'button';
      card.className = `stdc-font-card ${curChatFont === id ? 'is-selected' : ''}`.trim();
      card.dataset.fontPreset = id;
      card.innerHTML = `
        <span class="stdc-font-card-name">${label}</span>
        <span class="stdc-font-card-sample">“风起青萍之末，剑意凛然。”</span>
        <span class="stdc-font-card-desc">${desc}</span>
      `;
      card.addEventListener('click', () => {
        selectInGroup(fontGrid, card);
        store.set({ chatFont: id });
      });
      fontGrid.appendChild(card);
    }

    const toneLabel = doc.createElement('div');
    toneLabel.className = 'stdc-settings-subhead';
    toneLabel.textContent = '聊天正文亮度（缓解 OLED 刺眼感）';

    const toneRow = doc.createElement('div');
    toneRow.className = 'stdc-seg-group';
    const toneModes = [
      ['soft', '柔和护眼'],
      ['standard', '标准'],
      ['bright', '高亮'],
    ];
    for (const [id, label] of toneModes) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-seg-btn ${curTextTone === id ? 'is-selected' : ''}`.trim();
      btn.textContent = label;
      btn.addEventListener('click', () => {
        selectInGroup(toneRow, btn);
        store.set({ textTone: id });
      });
      toneRow.appendChild(btn);
    }

    const quoteLabel = doc.createElement('div');
    quoteLabel.className = 'stdc-settings-subhead';
    quoteLabel.textContent = '角色台词高亮颜色（“...” / 「...」）';

    const quoteRow = doc.createElement('div');
    quoteRow.className = 'stdc-quote-swatches';
    const quotePresets = [
      ['gold', '暖金', '#e2be84'],
      ['blurple', '浅蓝紫', '#a4b2f5'],
      ['mint', '清透薄荷', '#82d8ae'],
      ['rose', '柔粉雾', '#eba8bd'],
      ['inherit', '跟随正文', '#b5bac1'],
    ];
    for (const [id, label, hex] of quotePresets) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-quote-chip ${curQuoteColor === id ? 'is-selected' : ''}`.trim();
      btn.dataset.quotePreset = id;
      btn.innerHTML = `<span class="stdc-quote-dot" style="background:${hex}"></span><span>${label}</span>`;
      btn.addEventListener('click', () => {
        selectInGroup(quoteRow, btn);
        store.set({ quoteColor: id });
      });
      quoteRow.appendChild(btn);
    }

    const scaleRow = createRangeRow(doc, {
      label: '正文字号缩放',
      valueText: `${Math.round(fontScale * 100)}%`,
      min: 0.85,
      max: 1.4,
      step: 0.05,
      value: fontScale,
      onInput: (val, valueEl) => {
        valueEl.textContent = `${Math.round(val * 100)}%`;
        store.set({ fontScale: val });
      },
    });

    const lhRow = createRangeRow(doc, {
      label: '段落行高',
      valueText: lineHeight.toFixed(2),
      min: 1.2,
      max: 2.0,
      step: 0.04,
      value: lineHeight,
      onInput: (val, valueEl) => {
        valueEl.textContent = val.toFixed(2);
        store.set({ lineHeight: val });
      },
    });

    const groupToggle = createToggleRow(doc, {
      label: '连续消息自动归组 (Cozy Mode)',
      desc: '7 分钟内同一角色或用户连续发送的消息自动合并头像与标题行',
      checked: grouping,
      onChange: (checked) => store.set({ compactGrouping: checked }),
    });

    const badgeToggle = createToggleRow(doc, {
      label: '显示「角色」蓝紫徽章',
      desc: '在角色消息昵称旁展示 Discord 风格标识',
      checked: roleBadge,
      onChange: (checked) => store.set({ showRoleBadge: checked }),
    });

    const tsToggle = createToggleRow(doc, {
      label: '显示简体中文时间戳',
      desc: '按「今天 HH:mm / 2026/02/12 00:19」格式展示每条消息时间',
      checked: timestamps,
      onChange: (checked) => store.set({ showTimestamps: checked }),
    });

    typoBlock.append(chatStyleRow, widthLabel, widthRow, fontLabel, fontGrid, toneLabel, toneRow, quoteLabel, quoteRow, scaleRow, lhRow, groupToggle, badgeToggle, tsToggle);

    // 4. 安全与退回原生界面
    const safeBlock = doc.createElement('section');
    safeBlock.className = 'stdc-settings-block stdc-settings-block--danger';
    safeBlock.innerHTML = `
      <h4>安全与界面切换</h4>
      <p class="stdc-settings-desc">随时可无损切回 SillyTavern 原生前端，也可在网址末尾附加 <code>?st_dc=off</code> 紧急停用。</p>
    `;
    const btnRow = doc.createElement('div');
    btnRow.className = 'stdc-settings-danger-actions';

    const resetBtn = doc.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'stdc-btn stdc-btn--subtle';
    resetBtn.textContent = '重置外观与排版设置';
    resetBtn.addEventListener('click', () => {
      store.resetPreferences();
      render();
    });

    const disableBtn = doc.createElement('button');
    disableBtn.type = 'button';
    disableBtn.className = 'stdc-btn stdc-btn--danger';
    disableBtn.textContent = '停用 Discord 前端并恢复原生界面';
    disableBtn.addEventListener('click', () => {
      close();
      safety?.disable?.(true);
    });

    btnRow.append(resetBtn, disableBtn);
    safeBlock.appendChild(btnRow);

    wrap.append(themeBlock, layoutBlock, typoBlock, safeBlock);
    stage.appendChild(wrap);
  }

  function renderNativePanel(stage, item) {
    const nativeEl = doc.getElementById(item.nativeId);
    if (!nativeEl) {
      diagnostics?.record({
        level: 'warn',
        event: 'native_drawer_missing',
        origin: 'st-dc',
        entryPoint: 'settings',
        message: `未在页面找到原生设置面板 #${item.nativeId}`,
      });
      const missing = doc.createElement('div');
      missing.className = 'stdc-empty-state is-error';
      missing.textContent = `未在当前酒馆页面找到原生面板 #${item.nativeId}，可能已被其他扩展移除或当前版本结构不同。`;
      stage.appendChild(missing);
      return;
    }

    const hostBox = doc.createElement('div');
    hostBox.className = 'stdc-settings-native-stage';
    stage.appendChild(hostBox);

    if (item.id === 'worldinfo') {
      customDashCleanup = mountWorldDashboard({ stage: hostBox, doc, win, bridge });
    }

    mountedHadClosed = nativeEl.classList.contains('closedDrawer');
    domMover.move(nativeEl, hostBox, { group: 'settings-panel' });
    nativeEl.classList.remove('closedDrawer');
    nativeEl.classList.add('openDrawer', 'stdc-hosted-drawer');
    mountedNativeEl = nativeEl;

    // 触发一次 resize 以便原生面板内的编辑器与下拉框重新计算尺寸
    win.requestAnimationFrame(() => {
      win.dispatchEvent(new Event('resize'));
    });
  }

  let lastRenderedTab = null;
  let lastRenderedMobileView = null;

  function render() {
    if (!store.get('settingsOpen')) {
      container.hidden = true;
      lastRenderedTab = null;
      lastRenderedMobileView = null;
      return;
    }

    const isMobile = store.get('resolvedLayout') === 'mobile';
    const activeTab = store.get('settingsTab') || 'appearance';
    const activeItem = findSectionItem(activeTab);

    // 同一标签页内重绘时保留右侧舞台与左侧导航的滚动位置，绝不强制跳回顶部
    const sameContext = lastRenderedTab === activeTab && lastRenderedMobileView === mobileView;
    const prevStageScroll = sameContext ? (container.querySelector('.stdc-settings-stage')?.scrollTop || 0) : 0;
    const prevNavScroll = container.querySelector('.stdc-settings-nav-scroll')?.scrollTop || 0;

    releaseNativeDrawer();
    container.textContent = '';

    const frame = doc.createElement('div');
    frame.className = `stdc-settings-frame ${isMobile ? `is-mobile-${mobileView}` : ''}`.trim();

    // 左侧导航栏
    const nav = doc.createElement('nav');
    nav.className = 'stdc-settings-nav';
    nav.setAttribute('aria-label', '用户设置分类');

    const navHead = doc.createElement('div');
    navHead.className = 'stdc-settings-nav-head';
    navHead.innerHTML = '<span>用户设置</span>';
    if (isMobile) {
      const closeNavBtn = doc.createElement('button');
      closeNavBtn.type = 'button';
      closeNavBtn.className = 'stdc-header-icon-btn';
      closeNavBtn.setAttribute('aria-label', '关闭设置');
      closeNavBtn.innerHTML = svgIcon('close', 'stdc-ico');
      closeNavBtn.addEventListener('click', close);
      navHead.appendChild(closeNavBtn);
    }
    nav.appendChild(navHead);

    const navScroll = doc.createElement('div');
    navScroll.className = 'stdc-settings-nav-scroll';

    for (const sec of SETTINGS_SECTIONS) {
      const groupTitle = doc.createElement('div');
      groupTitle.className = 'stdc-settings-group-title';
      groupTitle.textContent = sec.group;
      navScroll.appendChild(groupTitle);

      for (const item of sec.items) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `stdc-settings-nav-item ${activeItem.id === item.id ? 'is-active' : ''}`.trim();
        btn.dataset.settingsTab = item.id;
        btn.innerHTML = `${svgIcon(item.icon, 'stdc-ico stdc-ico--sm')}<span class="stdc-settings-nav-label"></span>`;
        btn.querySelector('.stdc-settings-nav-label').textContent = item.label;
        if (item.id === 'diagnostics' && diagnostics) {
          const summary = diagnostics.getSummary();
          if (summary.errors > 0 || summary.hasLastCrash) {
            const badge = doc.createElement('span');
            badge.className = 'stdc-settings-nav-badge';
            badge.textContent = summary.errors > 0 ? String(Math.min(summary.errors, 99)) : '!';
            btn.appendChild(badge);
          }
        }
        btn.addEventListener('click', () => {
          mobileView = 'detail';
          diagnostics?.breadcrumb('open_settings', `tab=${item.id}`);
          store.set({ settingsTab: item.id });
          render();
        });
        navScroll.appendChild(btn);
      }
    }

    nav.appendChild(navScroll);

    // 右侧内容主区
    const content = doc.createElement('div');
    content.className = 'stdc-settings-content';

    const contentHead = doc.createElement('div');
    contentHead.className = 'stdc-settings-content-head';

    if (isMobile) {
      const backBtn = doc.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'stdc-header-icon-btn';
      backBtn.setAttribute('aria-label', '返回设置分类');
      backBtn.innerHTML = svgIcon('arrowLeft', 'stdc-ico');
      backBtn.addEventListener('click', () => {
        mobileView = 'menu';
        render();
      });
      contentHead.appendChild(backBtn);
    }

    const title = doc.createElement('h3');
    title.className = 'stdc-settings-content-title';
    title.textContent = activeItem.label;
    contentHead.appendChild(title);

    if (activeItem.id === 'character') {
      const startChatBtn = doc.createElement('button');
      startChatBtn.type = 'button';
      startChatBtn.className = 'stdc-settings-cta-btn';
      startChatBtn.dataset.settingsStartChat = '1';
      startChatBtn.innerHTML = `${svgIcon('message', 'stdc-ico stdc-ico--xs')}<span>开始聊天</span>`;
      const activeEntity = bridge.getActiveEntity();
      startChatBtn.hidden = !activeEntity;
      if (activeEntity?.name) {
        startChatBtn.title = `进入「${activeEntity.name}」的聊天室`;
      }
      startChatBtn.addEventListener('click', () => {
        close();
        onEnterChat?.();
      });
      contentHead.appendChild(startChatBtn);
    }

    const escWrap = doc.createElement('button');
    escWrap.type = 'button';
    escWrap.className = 'stdc-settings-esc';
    escWrap.title = '关闭用户设置 (ESC)';
    escWrap.setAttribute('aria-label', '关闭用户设置');
    escWrap.innerHTML = `<span class="stdc-settings-esc-circle">${svgIcon('close', 'stdc-ico stdc-ico--sm')}</span><span class="stdc-settings-esc-label">ESC</span>`;
    escWrap.addEventListener('click', close);
    contentHead.appendChild(escWrap);

    const stage = doc.createElement('div');
    stage.className = 'stdc-settings-stage';

    if (!isMobile || mobileView === 'detail') {
      if (activeItem.nativeId) {
        renderNativePanel(stage, activeItem);
      } else if (activeItem.id === 'diagnostics') {
        customDashCleanup = mountDiagnosticsPanel({ stage, doc, win, diagnostics });
      } else {
        renderAppearancePanel(stage);
      }
    }

    content.append(contentHead, stage);
    frame.append(nav, content);
    container.appendChild(frame);

    lastRenderedTab = activeTab;
    lastRenderedMobileView = mobileView;
    if (prevStageScroll > 0) stage.scrollTop = prevStageScroll;
    if (prevNavScroll > 0) navScroll.scrollTop = prevNavScroll;
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && store.get('settingsOpen')) {
      // 如果酒馆原生有更顶层的确认弹窗打开，则把 ESC 让给原生弹窗
      if (doc.querySelector('dialog.popup[open], .popup_background:not([hidden])')) return;
      e.preventDefault();
      close();
    }
  }

  win.addEventListener('keydown', onKeyDown);

  function syncHeaderCta() {
    if (!store.get('settingsOpen')) return;
    const btn = container.querySelector('[data-settings-start-chat]');
    if (!btn) return;
    const activeEntity = bridge.getActiveEntity();
    btn.hidden = !activeEntity;
    if (activeEntity?.name) {
      btn.title = `进入「${activeEntity.name}」的聊天室`;
    }
  }

  return {
    open,
    close,
    render,
    syncHeaderCta,
    destroy() {
      win.removeEventListener('keydown', onKeyDown);
      releaseNativeDrawer();
      container.hidden = true;
      container.textContent = '';
    },
  };
}

function createRangeRow(doc, { label, valueText, min, max, step, value, onInput }) {
  const row = doc.createElement('label');
  row.className = 'stdc-setting-range';
  const head = doc.createElement('div');
  head.className = 'stdc-setting-range-head';
  const span = doc.createElement('span');
  span.textContent = label;
  const valEl = doc.createElement('strong');
  valEl.textContent = valueText;
  head.append(span, valEl);

  const input = doc.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.addEventListener('input', () => onInput(Number(input.value), valEl));

  row.append(head, input);
  return row;
}

function createToggleRow(doc, { label, desc, checked, onChange }) {
  const row = doc.createElement('label');
  row.className = 'stdc-setting-toggle';

  const info = doc.createElement('span');
  info.className = 'stdc-setting-toggle-info';
  const title = doc.createElement('strong');
  title.textContent = label;
  const sub = doc.createElement('small');
  sub.textContent = desc;
  info.append(title, sub);

  const input = doc.createElement('input');
  input.type = 'checkbox';
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input.checked));

  const switchTrack = doc.createElement('span');
  switchTrack.className = 'stdc-switch-track';

  row.append(info, input, switchTrack);
  return row;
}
