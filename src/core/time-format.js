const AUTO_CHAT_NAME_RE = /\d{4}-\d{1,2}-\d{1,2}\s*@\s*\d{1,2}h\s*\d{1,2}m(?:\s*\d{1,2}s(?:\s*\d+ms)?)?/i;
const FILENAME_STAMP_RE = /(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m(?:\s*(\d{1,2})s)?/i;
const LEGACY_EN_MONTHS = {
  january: 0, jan: 0,
  february: 1, feb: 1,
  march: 2, mar: 2,
  april: 3, apr: 3,
  may: 4,
  june: 5, jun: 5,
  july: 6, jul: 6,
  august: 7, aug: 7,
  september: 8, sep: 8, sept: 8,
  october: 9, oct: 9,
  november: 10, nov: 10,
  december: 11, dec: 11,
};
const LEGACY_EN_DATE_RE = /^([a-z]+)\s+(\d{1,2}),?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i;

export function stripJsonlExt(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/\.jsonl$/i, '');
}

export function isAutoChatFilename(fileName) {
  const bare = stripJsonlExt(fileName).trim();
  if (!bare) return false;
  return AUTO_CHAT_NAME_RE.test(bare);
}

/**
 * 解析 SillyTavern 多样时间格式（毫秒/秒时间戳、ISO8601、英文人类时间、文件名时间戳）。
 * 解析失败时返回 null，绝不捏造当前时间。
 */
export function parseStTimestamp(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw < 1e12 ? raw * 1000 : raw;
  }
  const text = String(raw).trim();
  if (!text) return null;

  if (/^\d{10,13}$/.test(text)) {
    const num = Number(text);
    return text.length === 10 ? num * 1000 : num;
  }

  const fileMatch = text.match(FILENAME_STAMP_RE);
  if (fileMatch) {
    const [, y, m, d, hh, mm, ss] = fileMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss || 0));
    const ms = dt.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  const legacyMatch = text.match(LEGACY_EN_DATE_RE);
  if (legacyMatch) {
    const month = LEGACY_EN_MONTHS[legacyMatch[1].toLowerCase()];
    if (month !== undefined) {
      let hours = Number(legacyMatch[4] || 0);
      const mins = Number(legacyMatch[5] || 0);
      const secs = Number(legacyMatch[6] || 0);
      const ampm = legacyMatch[7]?.toLowerCase();
      if (ampm === 'pm' && hours < 12) hours += 12;
      if (ampm === 'am' && hours === 12) hours = 0;
      const dt = new Date(Number(legacyMatch[3]), month, Number(legacyMatch[2]), hours, mins, secs);
      const ms = dt.getTime();
      return Number.isFinite(ms) ? ms : null;
    }
  }

  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Discord 风格的简体中文相对时间（用于私信列表右侧）。
 */
export function formatRelativeZh(ms, nowMs = Date.now()) {
  if (!Number.isFinite(ms)) return null;
  const diff = nowMs - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86_400_000) {
    const now = new Date(nowMs);
    const dt = new Date(ms);
    if (now.toDateString() === dt.toDateString()) {
      return `${Math.floor(diff / 3_600_000)}小时前`;
    }
    return '昨天';
  }
  const days = Math.floor(diff / 86_400_000);
  if (days === 1) return '昨天';
  if (days < 30) return `${days}天前`;
  if (days < 365) return `${Math.floor(days / 30)}个月前`;
  return `${Math.floor(days / 365)}年前`;
}

/**
 * 居中日期分隔线格式：2026年2月12日（还原 Discord 实拍）
 */
export function formatDateDividerZh(ms) {
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  return `${dt.getFullYear()}年${dt.getMonth() + 1}月${dt.getDate()}日`;
}

/**
 * 消息头时间戳格式：今天 00:19 / 昨天 21:30 / 2026/02/12 00:19
 */
export function formatMessageTimeZh(ms, nowMs = Date.now()) {
  if (!Number.isFinite(ms)) return null;
  const dt = new Date(ms);
  const now = new Date(nowMs);
  const hhmm = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const dayDiff = Math.round((startToday - startDay) / 86_400_000);

  if (dayDiff === 0) return `今天 ${hhmm}`;
  if (dayDiff === 1) return `昨天 ${hhmm}`;
  return `${dt.getFullYear()}/${pad2(dt.getMonth() + 1)}/${pad2(dt.getDate())} ${hhmm}`;
}

/**
 * 格式化存档频道显示名：
 * - 用户自定义命名的存档直接显示原名
 * - 酒馆自动日期存档精简为「M月D日 HH:mm」便于阅读，完整文件名保留在 title
 */
export function formatChannelLabel(fileName, characterName = null) {
  const bare = stripJsonlExt(fileName).trim();
  if (!bare) return '未命名存档';
  const stampMatch = bare.match(FILENAME_STAMP_RE);
  if (stampMatch) {
    const prefix = bare.slice(0, stampMatch.index).replace(/[-–—_\s]+$/g, '').trim();
    const compactDate = `${Number(stampMatch[2])}月${Number(stampMatch[3])}日 ${pad2(Number(stampMatch[4]))}:${pad2(Number(stampMatch[5]))}`;
    if (prefix && (!characterName || prefix.toLowerCase() !== characterName.trim().toLowerCase())) {
      return `${prefix} · ${compactDate}`;
    }
    return `存档 ${compactDate}`;
  }
  return bare;
}

const BRANCH_PATTERNS = [
  /^(?:branch|checkpoint)\s*#\d+\s*[-–—:]\s*(.+)$/i,
  /^(.+?)\s*[-–—]\s*(?:branch|checkpoint)\s*#?\d*$/i,
  /^(.+?)\s*\((?:branch|checkpoint|分支|检查点)[^)]*\)$/i,
];

/**
 * 将平铺的聊天存档列表整理为 Discord 频道 + └ 子串分支树。
 * 识别规则：
 *   1. 若存档对象显式携带 main_chat（酒馆检查点/分支元数据），直接挂到对应父存档下
 *   2. 否则识别名称中的 Branch #N / Checkpoint #N 前后缀并尝试关联已有父存档
 */
export function buildChatBranchTree(chats) {
  if (!Array.isArray(chats) || chats.length === 0) return [];
  const normalized = chats.map((item) => {
    const bare = stripJsonlExt(item.file_name ?? item.file ?? '');
    return {
      ...item,
      bareName: bare,
      children: [],
    };
  });

  const byBare = new Map();
  for (const node of normalized) {
    byBare.set(node.bareName.toLowerCase(), node);
  }

  const roots = [];
  for (const node of normalized) {
    let parent = null;
    if (typeof node.main_chat === 'string' && node.main_chat.trim()) {
      const targetKey = stripJsonlExt(node.main_chat).trim().toLowerCase();
      if (targetKey !== node.bareName.toLowerCase()) {
        parent = byBare.get(targetKey) || null;
      }
    }
    if (!parent) {
      for (const re of BRANCH_PATTERNS) {
        const match = node.bareName.match(re);
        if (match && match[1]) {
          const candidate = byBare.get(match[1].trim().toLowerCase());
          if (candidate && candidate !== node) {
            parent = candidate;
            break;
          }
        }
      }
    }

    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}
