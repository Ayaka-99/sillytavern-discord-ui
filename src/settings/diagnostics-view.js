import { svgIcon } from '../core/icons.js?v=0.9.0';
import { DEFAULT_REPO_URL, formatDiagnosticsMarkdown } from '../core/diagnostics.js?v=0.9.0';

const ORIGIN_LABELS = Object.freeze({
  'st-dc': 'ST-DC',
  'third-party': '第三方扩展',
  sillytavern: '酒馆原生',
  unknown: '其他',
});

const LEVEL_LABELS = Object.freeze({
  error: 'ERROR',
  warn: 'WARN',
  info: 'INFO',
});

function formatShortTime(iso) {
  if (!iso || typeof iso !== 'string') return '--:--:--';
  return iso.length >= 23 ? iso.slice(11, 23) : iso;
}

export function mountDiagnosticsPanel({
  stage,
  doc = globalThis.document,
  win = globalThis.window,
  diagnostics,
}) {
  if (!diagnostics) {
    const empty = doc.createElement('div');
    empty.className = 'stdc-empty-state is-error';
    empty.textContent = '诊断日志模块尚未初始化，请刷新页面后重试。';
    stage.appendChild(empty);
    return () => {};
  }

  let activeFilter = 'all'; // 'all' | 'errors' | 'stdc' | 'breadcrumbs'
  let feedbackTimer = null;
  let lastActionFeedback = null; // { tone: 'ok' | 'error', text: string }
  let previewExpanded = false;

  const root = doc.createElement('div');
  root.className = 'stdc-settings-form stdc-diag-root';
  stage.appendChild(root);

  function setFeedback(tone, text) {
    lastActionFeedback = { tone, text };
    if (feedbackTimer) clearTimeout(feedbackTimer);
    render();
    feedbackTimer = setTimeout(() => {
      feedbackTimer = null;
      lastActionFeedback = null;
      render();
    }, 4500);
  }

  function render() {
    const report = diagnostics.collectReport();
    const { summary, layoutState, environment, extensions, domHealth, lastCrash, entries, breadcrumbs } = report;
    const prevListScroll = root.querySelector('.stdc-diag-log-list')?.scrollTop || 0;

    root.textContent = '';

    // 1. 状态总览与一键回传操作卡
    const heroCard = doc.createElement('section');
    heroCard.className = 'stdc-settings-block stdc-diag-hero';

    const statusHead = doc.createElement('div');
    statusHead.className = 'stdc-diag-status-head';

    const statusTone = summary.stDcErrors > 0 || summary.errors > 0
      ? 'error'
      : (summary.hasLastCrash ? 'warn' : 'ok');
    const statusText = summary.errors > 0
      ? `检测到 ${summary.errors} 条异常（ST-DC ${summary.stDcErrors} 条）`
      : (summary.hasLastCrash ? '包含上次崩溃残留记录' : '运行正常 · 未捕获异常');

    const pill = doc.createElement('span');
    pill.className = `stdc-diag-status-pill is-${statusTone}`;
    pill.innerHTML = `<span class="stdc-diag-dot"></span><span></span>`;
    pill.querySelector('span:last-child').textContent = statusText;

    const metaBadge = doc.createElement('span');
    metaBadge.className = 'stdc-diag-session-tag';
    metaBadge.textContent = `v${report.version} · ${report.sessionId}`;

    statusHead.append(pill, metaBadge);

    const envChips = doc.createElement('div');
    envChips.className = 'stdc-diag-env-chips';
    const vp = environment.viewport || {};
    const chipItems = [
      `布局：${layoutState.resolvedLayout === 'mobile' ? '手机端' : (layoutState.resolvedLayout === 'pc' ? '桌机端' : '未知')}`,
      `主题：${layoutState.resolvedTheme || '未知'}`,
      `视口：${vp.innerWidth ?? '?'}×${vp.innerHeight ?? '?'}`,
      `扩展：${extensions.enabled.length} 启用 / ${extensions.disabled.length} 禁用`,
      report.stVersion ? report.stVersion : '酒馆版本：未检测到',
    ];
    for (const text of chipItems) {
      const chip = doc.createElement('span');
      chip.className = 'stdc-diag-chip';
      chip.textContent = text;
      envChips.appendChild(chip);
    }

    const privacyNote = doc.createElement('p');
    privacyNote.className = 'stdc-diag-privacy';
    privacyNote.innerHTML = `${svgIcon('shieldCheck', 'stdc-ico stdc-ico--xs')}<span>导出的诊断报告会自动屏蔽网址域名、内网 IP 与 API 密钥，且<strong>绝不包含</strong>任何聊天记录、角色卡或人设内容。</span>`;

    const actionRow = doc.createElement('div');
    actionRow.className = 'stdc-diag-actions';

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'stdc-btn stdc-btn--brand';
    copyBtn.dataset.diagAction = 'copy';
    copyBtn.innerHTML = `${svgIcon('copy', 'stdc-ico stdc-ico--sm')}<span>一键复制诊断报告</span>`;
    copyBtn.addEventListener('click', async () => {
      const result = await diagnostics.copyReport({ targetDoc: doc, targetWin: win });
      if (result.ok) {
        setFeedback('ok', `已复制脱敏诊断报告（${result.length} 字符），可直接粘贴至社群或 GitHub 反馈`);
      } else {
        setFeedback('error', result.error || '复制失败，请点击「下载日志 (.txt)」');
      }
    });

    const downloadBtn = doc.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.className = 'stdc-btn stdc-btn--subtle';
    downloadBtn.dataset.diagAction = 'download';
    downloadBtn.innerHTML = `${svgIcon('download', 'stdc-ico stdc-ico--sm')}<span>下载日志 (.txt)</span>`;
    downloadBtn.addEventListener('click', () => {
      const result = diagnostics.downloadReport({ targetDoc: doc, targetWin: win });
      if (result.ok) {
        setFeedback('ok', `已生成并下载日志文件：${result.filename}`);
      } else {
        setFeedback('error', result.error || '下载失败');
      }
    });

    const issueBtn = doc.createElement('button');
    issueBtn.type = 'button';
    issueBtn.className = 'stdc-btn stdc-btn--subtle';
    issueBtn.dataset.diagAction = 'github';
    issueBtn.innerHTML = `${svgIcon('externalLink', 'stdc-ico stdc-ico--sm')}<span>前往 GitHub 反馈</span>`;
    issueBtn.addEventListener('click', async () => {
      const copyRes = await diagnostics.copyReport({ targetDoc: doc, targetWin: win });
      const url = diagnostics.buildIssueUrl(DEFAULT_REPO_URL);
      const opened = win.open?.(url, '_blank', 'noopener,noreferrer');
      if (copyRes.ok) {
        setFeedback('ok', opened
          ? '已自动复制诊断报告并打开 GitHub 反馈页，在表单内直接粘贴即可'
          : '已复制诊断报告（浏览器拦截了新标签页，请允许弹窗或手动访问 GitHub）');
      } else {
        setFeedback('error', '已尝试打开 GitHub，但自动复制失败，请先点击「下载日志 (.txt)」');
      }
    });

    actionRow.append(copyBtn, downloadBtn, issueBtn);
    heroCard.append(statusHead, envChips, privacyNote, actionRow);

    if (lastActionFeedback) {
      const fb = doc.createElement('div');
      fb.className = `stdc-diag-feedback is-${lastActionFeedback.tone}`;
      fb.setAttribute('role', 'status');
      fb.textContent = lastActionFeedback.text;
      heroCard.appendChild(fb);
    }

    // 2. 上次崩溃残留提醒卡（跨刷新保留）
    if (lastCrash) {
      const crashCard = doc.createElement('section');
      crashCard.className = 'stdc-settings-block stdc-diag-crash-card';
      crashCard.innerHTML = `
        <div class="stdc-diag-section-head">
          <h4>上次崩溃残留记录（跨刷新已保存）</h4>
          <span class="stdc-diag-origin-tag is-st-dc">${lastCrash.entryPoint || 'runtime'} · v${lastCrash.version}</span>
        </div>
        <p class="stdc-settings-desc">即使你刚通过 <code>?st_dc=off</code> 或刷新页面恢复界面，本次致命错误仍保留在本地，方便直接复制上报。</p>
      `;
      const pre = doc.createElement('pre');
      pre.className = 'stdc-diag-stack';
      pre.textContent = [
        `[${formatShortTime(lastCrash.ts)}] ${lastCrash.message}`,
        lastCrash.stack || '',
      ].filter(Boolean).join('\n');
      crashCard.appendChild(pre);
      root.appendChild(heroCard);
      root.appendChild(crashCard);
    } else {
      root.appendChild(heroCard);
    }

    // 3. 实时事件与日志流
    const logCard = doc.createElement('section');
    logCard.className = 'stdc-settings-block stdc-diag-log-card';

    const logHead = doc.createElement('div');
    logHead.className = 'stdc-diag-section-head';
    logHead.innerHTML = '<h4>实时捕获日志与操作轨迹</h4>';

    const headTools = doc.createElement('div');
    headTools.className = 'stdc-diag-mini-actions';

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'stdc-diag-mini-btn';
    refreshBtn.textContent = '刷新快照';
    refreshBtn.addEventListener('click', () => render());

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'stdc-diag-mini-btn is-danger';
    clearBtn.dataset.diagAction = 'clear';
    clearBtn.textContent = '清空日志';
    clearBtn.addEventListener('click', () => {
      diagnostics.clear();
      setFeedback('ok', '已清空当前会话日志与崩溃缓存');
    });

    headTools.append(refreshBtn, clearBtn);
    logHead.appendChild(headTools);

    const errCount = entries.filter((e) => e.level === 'error').length;
    const stdcCount = entries.filter((e) => e.origin === 'st-dc').length;

    const filterBar = doc.createElement('div');
    filterBar.className = 'stdc-seg-group stdc-diag-filters';
    const filters = [
      ['all', `全部日志 (${entries.length})`],
      ['errors', `仅异常 (${errCount})`],
      ['stdc', `仅 ST-DC (${stdcCount})`],
      ['breadcrumbs', `操作轨迹 (${breadcrumbs.length})`],
    ];
    for (const [id, label] of filters) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = `stdc-seg-btn ${activeFilter === id ? 'is-selected' : ''}`.trim();
      btn.dataset.diagFilter = id;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        activeFilter = id;
        render();
      });
      filterBar.appendChild(btn);
    }

    const logList = doc.createElement('div');
    logList.className = 'stdc-diag-log-list';

    if (activeFilter === 'breadcrumbs') {
      const reversedCrumbs = [...breadcrumbs].reverse();
      if (reversedCrumbs.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'stdc-diag-empty';
        empty.textContent = '暂无操作轨迹记录。';
        logList.appendChild(empty);
      } else {
        for (const item of reversedCrumbs) {
          const row = doc.createElement('div');
          row.className = 'stdc-diag-row is-info';
          row.innerHTML = `
            <div class="stdc-diag-row-meta">
              <span class="stdc-diag-time">${formatShortTime(item.ts)}</span>
              <span class="stdc-diag-level is-info">STEP</span>
              <span class="stdc-diag-event"></span>
            </div>
            <div class="stdc-diag-row-msg"></div>
          `;
          row.querySelector('.stdc-diag-event').textContent = item.action;
          row.querySelector('.stdc-diag-row-msg').textContent = item.detail || '—';
          logList.appendChild(row);
        }
      }
    } else {
      const filtered = entries.filter((e) => {
        if (activeFilter === 'errors') return e.level === 'error';
        if (activeFilter === 'stdc') return e.origin === 'st-dc';
        return true;
      }).reverse();

      if (filtered.length === 0) {
        const empty = doc.createElement('div');
        empty.className = 'stdc-diag-empty';
        empty.textContent = activeFilter === 'errors'
          ? '当前会话尚未捕获到任何错误日志。'
          : '暂无符合筛选条件的日志记录。';
        logList.appendChild(empty);
      } else {
        for (const item of filtered) {
          const row = doc.createElement('div');
          row.className = `stdc-diag-row is-${item.level}`;

          const meta = doc.createElement('div');
          meta.className = 'stdc-diag-row-meta';

          const timeEl = doc.createElement('span');
          timeEl.className = 'stdc-diag-time';
          timeEl.textContent = formatShortTime(item.ts);

          const lvlEl = doc.createElement('span');
          lvlEl.className = `stdc-diag-level is-${item.level}`;
          lvlEl.textContent = LEVEL_LABELS[item.level] || String(item.level).toUpperCase();

          const originEl = doc.createElement('span');
          originEl.className = `stdc-diag-origin-tag is-${item.origin}`;
          originEl.textContent = ORIGIN_LABELS[item.origin] || item.origin;

          const evtEl = doc.createElement('span');
          evtEl.className = 'stdc-diag-event';
          evtEl.textContent = item.event;

          meta.append(timeEl, lvlEl, originEl, evtEl);

          const msgEl = doc.createElement('div');
          msgEl.className = 'stdc-diag-row-msg';
          msgEl.textContent = item.message;

          row.append(meta, msgEl);

          if (item.stack) {
            const det = doc.createElement('details');
            det.className = 'stdc-diag-stack-details';
            const sum = doc.createElement('summary');
            sum.textContent = '展开错误堆栈';
            const pre = doc.createElement('pre');
            pre.className = 'stdc-diag-stack';
            pre.textContent = item.stack;
            det.append(sum, pre);
            row.appendChild(det);
          }

          logList.appendChild(row);
        }
      }
    }

    logCard.append(logHead, filterBar, logList);

    // 4. 可透明审查的 DOM 自检与完整报告预览
    const inspectCard = doc.createElement('section');
    inspectCard.className = 'stdc-settings-block stdc-diag-inspect-card';

    const domSummary = doc.createElement('div');
    domSummary.className = 'stdc-diag-dom-grid';
    const cssOk = domHealth.stylesheets.filter((s) => s.loaded).length;
    const cssTotal = domHealth.stylesheets.length;
    const healthRows = [
      ['主壳挂载', domHealth.mounted ? '正常 (#stdc-app)' : '未挂载'],
      ['样式表加载', cssTotal > 0 ? `${cssOk} / ${cssTotal} 已加载` : '未检测到'],
      ['活跃 DOM 搬运', domHealth.activeMoves !== null ? `${domHealth.activeMoves} 个节点` : '未连接'],
      ['欢迎面板隔离', domHealth.welcomePanelVisible === null ? '无节点' : (domHealth.welcomePanelVisible ? '异常可见' : '已隔离')],
      ['Claude Web 冲突', extensions.claudeWebConflict ? '已触发退让' : '无冲突'],
    ];
    for (const [k, v] of healthRows) {
      const cell = doc.createElement('div');
      cell.className = 'stdc-diag-dom-cell';
      const label = doc.createElement('span');
      label.textContent = k;
      const val = doc.createElement('strong');
      val.textContent = v;
      cell.append(label, val);
      domSummary.appendChild(cell);
    }

    const previewDetails = doc.createElement('details');
    previewDetails.className = 'stdc-diag-preview-details';
    previewDetails.open = previewExpanded;
    previewDetails.addEventListener('toggle', () => {
      previewExpanded = previewDetails.open;
    });
    const previewSum = doc.createElement('summary');
    previewSum.textContent = '查看将要复制的完整脱敏报告原文';
    const previewPre = doc.createElement('pre');
    previewPre.className = 'stdc-diag-report-pre';
    previewPre.textContent = formatDiagnosticsMarkdown(report);
    previewDetails.append(previewSum, previewPre);

    inspectCard.innerHTML = '<h4>环境与 DOM 健康自检</h4><p class="stdc-settings-desc">提交反馈前可随时展开核对全文，确认不含任何敏感信息。</p>';
    inspectCard.append(domSummary, previewDetails);

    root.append(logCard, inspectCard);

    if (prevListScroll > 0) {
      logList.scrollTop = prevListScroll;
    }
  }

  let renderScheduled = false;
  let rafId = null;

  function scheduleRender() {
    if (renderScheduled || !root.isConnected) return;
    renderScheduled = true;
    const run = () => {
      renderScheduled = false;
      rafId = null;
      if (root.isConnected) render();
    };
    if (typeof win.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(run);
    } else {
      rafId = setTimeout(run, 40);
    }
  }

  render();
  const unsub = diagnostics.subscribe(() => {
    scheduleRender();
  });

  return () => {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    if (rafId !== null) {
      if (typeof win.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(rafId);
      } else {
        clearTimeout(rafId);
      }
    }
    unsub();
    root.remove();
  };
}
