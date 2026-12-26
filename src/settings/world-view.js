// ST-DC 世界书独立前端看板：紧凑总览 + 批量管理（批量启用/停用全局、批量删除）+ 单击编辑。
import { svgIcon } from '../core/icons.js?v=0.9.1';

export function mountWorldDashboard({ stage, doc, win, bridge }) {
  const dash = doc.createElement('div');
  dash.className = 'stdc-wi-dash';

  let filterText = '';
  let batchMode = false;
  let confirmDeletePending = false;
  let busy = false;
  let statusNotice = null;
  const selectedNames = new Set();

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

  function fireNativeChange(el) {
    if (!el) return;
    if (win.jQuery) {
      win.jQuery(el).trigger('change');
    } else {
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  function selectBook(value) {
    const sel = doc.getElementById('world_editor_select');
    if (!sel) return;
    sel.value = String(value);
    fireNativeChange(sel);
    render();
    // 仅在设置页内部滚动容器内平滑滚到编辑器工具栏，绝不调用 scrollIntoView 以防移动浏览器滚动根视口
    const stageScroll = stage.closest('.stdc-settings-stage');
    const popupEl = doc.getElementById('world_popup') || doc.getElementById('WorldInfo');
    if (stageScroll && popupEl) {
      const stageRect = stageScroll.getBoundingClientRect();
      const targetRect = popupEl.getBoundingClientRect();
      const nextTop = Math.max(0, stageScroll.scrollTop + (targetRect.top - stageRect.top) - 8);
      stageScroll.scrollTo({ top: nextTop, behavior: 'smooth' });
    }
  }

  function setBatchGlobalActive(enable) {
    const sel = doc.getElementById('world_info');
    if (!sel || selectedNames.size === 0) return;
    let changed = 0;
    for (const opt of Array.from(sel.options || [])) {
      const name = (opt.textContent || '').trim();
      if (!selectedNames.has(name)) continue;
      if (opt.selected !== enable) {
        opt.selected = enable;
        changed += 1;
      }
    }
    fireNativeChange(sel);
    confirmDeletePending = false;
    statusNotice = {
      kind: 'ok',
      text: enable
        ? `已将 ${selectedNames.size} 本世界书设为全局启用（变更 ${changed} 项）`
        : `已将 ${selectedNames.size} 本世界书取消全局启用（变更 ${changed} 项）`,
    };
    render();
  }

  async function batchDeleteSelected() {
    const targets = Array.from(selectedNames);
    if (targets.length === 0 || busy) return;
    busy = true;
    confirmDeletePending = false;
    statusNotice = { kind: 'info', text: `正在删除 ${targets.length} 本世界书…` };
    render();

    const ctx = win?.SillyTavern?.getContext?.();
    const headers = typeof ctx?.getRequestHeaders === 'function'
      ? ctx.getRequestHeaders()
      : { 'Content-Type': 'application/json' };

    const deleted = [];
    const failed = [];

    for (const name of targets) {
      try {
        const res = await win.fetch('/api/worldinfo/delete', {
          method: 'POST',
          headers,
          body: JSON.stringify({ name }),
        });
        if (res.ok) {
          deleted.push(name);
          selectedNames.delete(name);
        } else {
          failed.push(`${name}(${res.status})`);
        }
      } catch {
        failed.push(name);
      }
    }

    if (deleted.length > 0) {
      const deletedSet = new Set(deleted);
      const worldSel = doc.getElementById('world_info');
      const editorSel = doc.getElementById('world_editor_select');
      for (const sel of [worldSel, editorSel]) {
        if (!sel) continue;
        for (const opt of Array.from(sel.options || [])) {
          if (deletedSet.has((opt.textContent || '').trim())) {
            opt.remove();
          }
        }
        fireNativeChange(sel);
      }
      // 同步刷新酒馆内部世界书列表缓存
      doc.getElementById('world_refresh')?.click();
    }

    busy = false;
    if (failed.length === 0) {
      statusNotice = { kind: 'ok', text: `已删除 ${deleted.length} 本世界书` };
      if (selectedNames.size === 0) batchMode = false;
    } else {
      statusNotice = {
        kind: 'error',
        text: `已删除 ${deleted.length} 本，失败 ${failed.length} 本：${failed.slice(0, 3).join('、')}`,
      };
    }
    render();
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

  function renderCompactScopes(parent, scopes) {
    const strip = doc.createElement('div');
    strip.className = 'stdc-wi-scope-strip';

    const items = [
      { label: '全局', list: scopes.globalList },
      { label: scopes.charName ? `角色` : '角色', list: scopes.charList },
      { label: '聊天', list: scopes.chatList },
    ];

    let hasAny = false;
    for (const item of items) {
      for (const name of item.list) {
        hasAny = true;
        const pill = doc.createElement('span');
        pill.className = 'stdc-wi-pill';
        pill.title = `${item.label}绑定：${name}`;
        pill.textContent = `${item.label} · ${name}`;
        strip.appendChild(pill);
      }
    }

    if (!hasAny) {
      const empty = doc.createElement('span');
      empty.className = 'stdc-wi-pill is-empty';
      empty.textContent = '当前未启用全局 / 角色 / 聊天世界书';
      strip.appendChild(empty);
    }

    parent.appendChild(strip);
  }

  function render() {
    const scopes = readActiveScopes();
    const books = readAllBooks();
    const existingSet = new Set(books.map((b) => b.name));
    for (const name of [...selectedNames]) {
      if (!existingSet.has(name)) selectedNames.delete(name);
    }

    const globalSet = new Set(scopes.globalList);
    const activeValue = readSelectedBookValue();
    const q = filterText.trim().toLowerCase();
    const filteredBooks = q
      ? books.filter((b) => b.name.toLowerCase().includes(q))
      : books;

    dash.textContent = '';

    const card = doc.createElement('section');
    card.className = 'stdc-wi-card';

    // 顶栏：全部世界书计数 + 批量管理切换 + 新建
    const head = doc.createElement('div');
    head.className = 'stdc-wi-card-head';

    const title = doc.createElement('h4');
    title.className = 'stdc-wi-card-title';
    title.textContent = `全部世界书 (${books.length})`;

    const headActions = doc.createElement('div');
    headActions.className = 'stdc-wi-head-actions';

    if (books.length > 0) {
      const batchBtn = doc.createElement('button');
      batchBtn.type = 'button';
      batchBtn.className = `stdc-btn stdc-wi-compact-btn ${batchMode ? 'stdc-btn--brand' : 'stdc-btn--subtle'}`;
      batchBtn.textContent = batchMode ? '完成批量' : '批量管理';
      batchBtn.disabled = busy;
      batchBtn.addEventListener('click', () => {
        batchMode = !batchMode;
        confirmDeletePending = false;
        if (!batchMode) selectedNames.clear();
        render();
      });
      headActions.appendChild(batchBtn);
    }

    const newBtn = doc.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'stdc-btn stdc-btn--brand stdc-wi-compact-btn';
    newBtn.innerHTML = `${svgIcon('plus', 'stdc-ico stdc-ico--xs')} <span>新建</span>`;
    newBtn.title = '新建世界书';
    newBtn.addEventListener('click', () => {
      const createBtn = doc.getElementById('world_create_button') || doc.getElementById('world_popup_new');
      createBtn?.click();
    });
    headActions.appendChild(newBtn);

    head.append(title, headActions);
    card.appendChild(head);

    // 紧凑单行生效范围标签条
    renderCompactScopes(card, scopes);

    // 批量管理操作条
    if (batchMode && books.length > 0) {
      const bar = doc.createElement('div');
      bar.className = 'stdc-wi-batch-bar';

      const selectAllBtn = doc.createElement('button');
      selectAllBtn.type = 'button';
      selectAllBtn.className = 'stdc-wi-batch-btn';
      const allFilteredSelected = filteredBooks.length > 0
        && filteredBooks.every((b) => selectedNames.has(b.name));
      selectAllBtn.textContent = allFilteredSelected ? '取消全选' : `全选 (${filteredBooks.length})`;
      selectAllBtn.disabled = busy;
      selectAllBtn.addEventListener('click', () => {
        confirmDeletePending = false;
        if (allFilteredSelected) {
          for (const b of filteredBooks) selectedNames.delete(b.name);
        } else {
          for (const b of filteredBooks) selectedNames.add(b.name);
        }
        render();
      });

      const enableBtn = doc.createElement('button');
      enableBtn.type = 'button';
      enableBtn.className = 'stdc-wi-batch-btn';
      enableBtn.textContent = '启用全局';
      enableBtn.disabled = busy || selectedNames.size === 0;
      enableBtn.addEventListener('click', () => setBatchGlobalActive(true));

      const disableBtn = doc.createElement('button');
      disableBtn.type = 'button';
      disableBtn.className = 'stdc-wi-batch-btn';
      disableBtn.textContent = '取消全局';
      disableBtn.disabled = busy || selectedNames.size === 0;
      disableBtn.addEventListener('click', () => setBatchGlobalActive(false));

      bar.append(selectAllBtn, enableBtn, disableBtn);

      if (confirmDeletePending) {
        const confirmBtn = doc.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'stdc-wi-batch-btn is-danger is-confirm';
        confirmBtn.textContent = `确认删除 ${selectedNames.size} 本`;
        confirmBtn.disabled = busy;
        confirmBtn.addEventListener('click', () => {
          void batchDeleteSelected();
        });

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'stdc-wi-batch-btn';
        cancelBtn.textContent = '取消';
        cancelBtn.disabled = busy;
        cancelBtn.addEventListener('click', () => {
          confirmDeletePending = false;
          render();
        });
        bar.append(confirmBtn, cancelBtn);
      } else {
        const delBtn = doc.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'stdc-wi-batch-btn is-danger';
        delBtn.textContent = selectedNames.size > 0 ? `删除 (${selectedNames.size})` : '批量删除';
        delBtn.disabled = busy || selectedNames.size === 0;
        delBtn.addEventListener('click', () => {
          confirmDeletePending = true;
          render();
        });
        bar.appendChild(delBtn);
      }

      card.appendChild(bar);
    }

    if (statusNotice) {
      const notice = doc.createElement('div');
      notice.className = `stdc-wi-notice is-${statusNotice.kind}`;
      notice.textContent = statusNotice.text;
      card.appendChild(notice);
    }

    if (books.length > 0) {
      const toolbar = doc.createElement('div');
      toolbar.className = 'stdc-wi-book-toolbar';
      const search = doc.createElement('input');
      search.type = 'search';
      search.className = 'stdc-wi-search';
      search.placeholder = '筛选世界书名称…';
      search.value = filterText;
      search.addEventListener('input', () => {
        filterText = search.value;
        renderBookGrid(grid, books, globalSet, activeValue);
      });
      toolbar.appendChild(search);
      card.appendChild(toolbar);

      const grid = doc.createElement('div');
      grid.className = 'stdc-wi-book-grid';
      renderBookGrid(grid, filteredBooks, globalSet, activeValue);
      card.appendChild(grid);
    } else {
      const empty = doc.createElement('div');
      empty.className = 'stdc-empty-state';
      empty.textContent = '当前尚未创建世界书，点击右上角「新建」即可开始。';
      card.appendChild(empty);
    }

    dash.appendChild(card);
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
      const isSelected = selectedNames.has(book.name);
      const isEditing = book.value === activeValue;
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-wi-book-btn ${batchMode ? (isSelected ? 'is-checked' : '') : (isEditing ? 'is-active' : '')}`.trim();
      btn.title = book.name;
      btn.dataset.wiBook = book.name;

      if (batchMode) {
        const box = doc.createElement('span');
        box.className = `stdc-wi-check ${isSelected ? 'is-checked' : ''}`.trim();
        box.setAttribute('aria-hidden', 'true');
        box.textContent = isSelected ? '✓' : '';
        btn.appendChild(box);
      }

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

      btn.addEventListener('click', () => {
        if (batchMode) {
          confirmDeletePending = false;
          if (selectedNames.has(book.name)) selectedNames.delete(book.name);
          else selectedNames.add(book.name);
          render();
        } else {
          selectBook(book.value);
        }
      });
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
