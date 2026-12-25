// ST-DC 世界书独立前端看板：实时读取酒馆原生 #world_info / #world_editor_select / 上下文，零冗余状态。
import { svgIcon } from '../core/icons.js?v=0.6.0';

export function mountWorldDashboard({ stage, doc, win, bridge }) {
  const dash = doc.createElement('div');
  dash.className = 'stdc-wi-dash';

  let filterText = '';

  function readGlobalBooks() {
    const sel = doc.getElementById('world_info');
    if (!sel) return [];
    return Array.from(sel.selectedOptions || [])
      .map((opt) => (opt.textContent || '').trim())
      .filter(Boolean);
  }

  function readAllBooks() {
    const sel = doc.getElementById('world_editor_select');
    if (!sel) return [];
    return Array.from(sel.options || [])
      .filter((opt) => opt.value !== '')
      .map((opt) => ({
        value: opt.value,
        name: (opt.textContent || '').trim(),
      }))
      .filter((item) => item.name.length > 0);
  }

  function readSelectedBookValue() {
    const sel = doc.getElementById('world_editor_select');
    return sel ? String(sel.value || '') : '';
  }

  function selectBook(value) {
    const sel = doc.getElementById('world_editor_select');
    if (!sel) return;
    sel.value = String(value);
    if (win.jQuery) {
      win.jQuery(sel).trigger('change');
    } else {
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    render();
    const nativePanel = doc.getElementById('WorldInfo');
    if (nativePanel && typeof nativePanel.scrollIntoView === 'function') {
      nativePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function readActiveScopes() {
    const ctx = win?.SillyTavern?.getContext?.();
    const active = bridge?.getActiveEntity?.();
    const globalList = readGlobalBooks();
    const charBook = active?.kind === 'character'
      ? String(active.character?.data?.extensions?.world || '').trim()
      : '';
    const chatBook = ctx?.chatMetadata?.world_info
      ? String(ctx.chatMetadata.world_info).trim()
      : '';
    return {
      globalList,
      charName: active?.kind === 'character' ? active.name : null,
      charList: charBook ? [charBook] : [],
      chatList: chatBook ? [chatBook] : [],
    };
  }

  function renderPillList(parent, items, emptyText) {
    const row = doc.createElement('div');
    row.className = 'stdc-wi-pill-row';
    if (items.length === 0) {
      const pill = doc.createElement('span');
      pill.className = 'stdc-wi-pill is-empty';
      pill.textContent = emptyText;
      row.appendChild(pill);
    } else {
      for (const name of items) {
        const pill = doc.createElement('span');
        pill.className = 'stdc-wi-pill';
        pill.textContent = name;
        row.appendChild(pill);
      }
    }
    parent.appendChild(row);
  }

  function render() {
    const scopes = readActiveScopes();
    const books = readAllBooks();
    const globalSet = new Set(scopes.globalList);
    const activeValue = readSelectedBookValue();
    const q = filterText.trim().toLowerCase();
    const filteredBooks = q
      ? books.filter((b) => b.name.toLowerCase().includes(q))
      : books;

    dash.textContent = '';

    // 1. 正在生效的世界书总览卡片
    const scopeCard = doc.createElement('section');
    scopeCard.className = 'stdc-wi-card';
    scopeCard.innerHTML = '<div class="stdc-wi-card-head"><h4 class="stdc-wi-card-title">当前生效范围</h4></div>';

    const scopeGrid = doc.createElement('div');
    scopeGrid.className = 'stdc-wi-scope-list';

    const globalBox = doc.createElement('div');
    globalBox.className = 'stdc-wi-scope-item';
    globalBox.innerHTML = '<span class="stdc-wi-scope-label">全局启用世界书</span>';
    renderPillList(globalBox, scopes.globalList, '未启用全局世界书');

    const charBox = doc.createElement('div');
    charBox.className = 'stdc-wi-scope-item';
    const charLabel = doc.createElement('span');
    charLabel.className = 'stdc-wi-scope-label';
    charLabel.textContent = scopes.charName ? `角色绑定 · ${scopes.charName}` : '当前角色绑定';
    charBox.appendChild(charLabel);
    renderPillList(charBox, scopes.charList, '未绑定角色世界书');

    const chatBox = doc.createElement('div');
    chatBox.className = 'stdc-wi-scope-item';
    chatBox.innerHTML = '<span class="stdc-wi-scope-label">当前聊天绑定</span>';
    renderPillList(chatBox, scopes.chatList, '未绑定聊天世界书');

    scopeGrid.append(globalBox, charBox, chatBox);
    scopeCard.appendChild(scopeGrid);
    dash.appendChild(scopeCard);

    // 2. 全部世界书快速切换卡片
    const booksCard = doc.createElement('section');
    booksCard.className = 'stdc-wi-card';

    const head = doc.createElement('div');
    head.className = 'stdc-wi-card-head';
    const title = doc.createElement('h4');
    title.className = 'stdc-wi-card-title';
    title.textContent = `全部世界书 (${books.length})`;

    const newBtn = doc.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'stdc-btn stdc-btn--brand stdc-wi-new-btn';
    newBtn.innerHTML = `${svgIcon('plus', 'stdc-ico stdc-ico--xs')} <span>新建</span>`;
    newBtn.title = '新建世界书';
    newBtn.addEventListener('click', () => {
      doc.getElementById('world_popup_new')?.click();
    });

    head.append(title, newBtn);
    booksCard.appendChild(head);

    if (books.length > 0) {
      const toolbar = doc.createElement('div');
      toolbar.className = 'stdc-wi-book-toolbar';
      const search = doc.createElement('input');
      search.type = 'search';
      search.className = 'stdc-wi-search';
      search.placeholder = '快速筛选世界书名称…';
      search.value = filterText;
      search.addEventListener('input', () => {
        filterText = search.value;
        renderBookGrid(grid, books, globalSet, activeValue);
      });
      toolbar.appendChild(search);
      booksCard.appendChild(toolbar);

      const grid = doc.createElement('div');
      grid.className = 'stdc-wi-book-grid';
      renderBookGrid(grid, filteredBooks, globalSet, activeValue);
      booksCard.appendChild(grid);
    } else {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = '当前尚未创建世界书，点击右上角「新建世界书」即可开始。';
      booksCard.appendChild(empty);
    }

    dash.appendChild(booksCard);
  }

  function renderBookGrid(grid, list, globalSet, activeValue) {
    grid.textContent = '';
    const q = filterText.trim().toLowerCase();
    const visible = q ? list.filter((b) => b.name.toLowerCase().includes(q)) : list;
    if (visible.length === 0) {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = `未找到包含「${filterText.trim()}」的世界书`;
      grid.appendChild(empty);
      return;
    }
    for (const book of visible) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-wi-book-btn ${book.value === activeValue ? 'is-active' : ''}`.trim();
      btn.title = book.name;

      const nameEl = doc.createElement('span');
      nameEl.className = 'stdc-wi-book-name';
      nameEl.textContent = book.name;
      btn.appendChild(nameEl);

      if (globalSet.has(book.name)) {
        const tag = doc.createElement('span');
        tag.className = 'stdc-wi-book-tag';
        tag.textContent = '全局';
        btn.appendChild(tag);
      }

      btn.addEventListener('click', () => selectBook(book.value));
      grid.appendChild(btn);
    }
  }

  const worldSel = doc.getElementById('world_info');
  const editorSel = doc.getElementById('world_editor_select');
  const onNativeChange = () => render();
  worldSel?.addEventListener('change', onNativeChange);
  editorSel?.addEventListener('change', onNativeChange);

  stage.appendChild(dash);
  render();

  return () => {
    worldSel?.removeEventListener('change', onNativeChange);
    editorSel?.removeEventListener('change', onNativeChange);
    dash.remove();
  };
}
