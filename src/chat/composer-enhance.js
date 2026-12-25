import { formatChannelLabel } from '../core/time-format.js?v=0.3.0';

export function mountComposerEnhance({ doc = globalThis.document, bridge }) {
  const textarea = doc.getElementById('send_textarea');
  const originalPlaceholder = textarea ? textarea.getAttribute('placeholder') : null;
  const originalRows = textarea ? textarea.getAttribute('rows') : null;

  function updatePlaceholder() {
    if (!textarea) return;
    const active = bridge.getActiveEntity();
    if (!active) {
      textarea.setAttribute('placeholder', '先从左侧选择一个角色或群聊…');
      return;
    }
    if (active.kind === 'group') {
      const ch = active.chatId ? formatChannelLabel(active.chatId, active.name) : active.name;
      textarea.setAttribute('placeholder', `在 #${ch} 中发送消息`);
    } else {
      textarea.setAttribute('placeholder', `发送消息给 ${active.name}`);
    }
  }

  function autoResize() {
    if (!textarea) return;
    textarea.style.height = '0px';
    const measured = textarea.scrollHeight;
    const next = Math.min(180, Math.max(36, measured));
    textarea.style.height = `${next}px`;
    textarea.style.overflowY = measured > 180 ? 'auto' : 'hidden';
  }

  if (textarea) {
    textarea.setAttribute('rows', '1');
    textarea.addEventListener('input', autoResize);
    updatePlaceholder();
    autoResize();
  }

  return {
    sync() {
      updatePlaceholder();
      autoResize();
    },
    destroy() {
      if (!textarea) return;
      textarea.removeEventListener('input', autoResize);
      textarea.style.height = '';
      textarea.style.overflowY = '';
      if (originalRows !== null) textarea.setAttribute('rows', originalRows);
      else textarea.removeAttribute('rows');
      if (originalPlaceholder !== null) {
        textarea.setAttribute('placeholder', originalPlaceholder);
      } else {
        textarea.removeAttribute('placeholder');
      }
    },
  };
}
