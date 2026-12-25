/**
 * 移动端视口守护与手势导航：
 * 1. 通过 visualViewport 精确写入 --stdc-vvh 与 --stdc-kbd-offset，防止手机软键盘顶乱布局或吞掉输入框
 * 2. 在手机聊天视口支持左边缘右滑返回 Hub（模拟原生 Discord Mobile 手势）
 * 3. 监测酒馆原生弹窗 / 浮动面板打开，自动为第三方扩展弹窗让路
 */
export function mountViewportGuard({
  win = globalThis.window,
  doc = globalThis.document,
  store,
  onSwipeBackToHub,
}) {
  const root = doc.documentElement;
  const vv = win.visualViewport;
  const disposers = [];

  function syncViewport() {
    if (!root || store.get('enabled') !== 'on') return;
    const isScaled = Boolean(vv && typeof vv.scale === 'number' && Math.abs(vv.scale - 1) > 0.05);
    const height = vv && !isScaled ? Math.round(vv.height) : win.innerHeight;
    const keyboardGap = vv && !isScaled
      ? Math.max(0, Math.round(win.innerHeight - vv.height - vv.offsetTop))
      : 0;
    root.style.setProperty('--stdc-vvh', `${height}px`);
    root.style.setProperty('--stdc-kbd-offset', `${keyboardGap}px`);
  }

  syncViewport();

  if (vv) {
    vv.addEventListener('resize', syncViewport, { passive: true });
    vv.addEventListener('scroll', syncViewport, { passive: true });
    disposers.push(() => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    });
  } else {
    win.addEventListener('resize', syncViewport, { passive: true });
    disposers.push(() => win.removeEventListener('resize', syncViewport));
  }

  // 左边缘右滑返回 Hub（仅在 mobile + chat 窗格且设置未打开时触发）
  let touchStartX = null;
  let touchStartY = null;

  const onTouchStart = (e) => {
    if (store.get('resolvedLayout') !== 'mobile') return;
    if (store.get('mobilePane') !== 'chat' || store.get('settingsOpen')) return;
    const touch = e.touches[0];
    if (!touch || touch.clientX > 28) return;
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
  };

  const onTouchEnd = (e) => {
    if (touchStartX === null) return;
    const touch = e.changedTouches[0];
    const dx = touch ? touch.clientX - touchStartX : 0;
    const dy = touch ? Math.abs(touch.clientY - touchStartY) : 0;
    touchStartX = null;
    touchStartY = null;
    if (dx > 72 && dx > dy * 1.5) {
      onSwipeBackToHub?.();
    }
  };

  doc.addEventListener('touchstart', onTouchStart, { passive: true });
  doc.addEventListener('touchend', onTouchEnd, { passive: true });
  disposers.push(() => {
    doc.removeEventListener('touchstart', onTouchStart);
    doc.removeEventListener('touchend', onTouchEnd);
  });

  // 监测原生全局弹窗（如角色导入弹窗、确认对话框）
  const checkNativeModals = () => {
    if (store.get('enabled') !== 'on') return;
    const hasModal = Boolean(
      doc.querySelector('dialog.popup[open], #shadow_popup[style*="display: block"], #dialogue_popup[style*="display: block"]'),
    );
    if (hasModal) root.dataset.stdcModalYield = 'on';
    else delete root.dataset.stdcModalYield;
  };

  const modalObserver = new MutationObserver(checkNativeModals);
  if (doc.body) {
    modalObserver.observe(doc.body, {
      childList: true,
      subtree: false,
      attributes: true,
      attributeFilter: ['open', 'style', 'class'],
    });
    disposers.push(() => modalObserver.disconnect());
  }

  return {
    syncViewport,
    destroy() {
      for (const dispose of disposers) dispose();
      delete root.dataset.stdcModalYield;
    },
  };
}
