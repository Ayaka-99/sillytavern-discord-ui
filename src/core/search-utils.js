import { isAutoChatFilename, parseStTimestamp, stripJsonlExt } from './time-format.js?v=0.8.0';

export function stripMarkup(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/[*_`#>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeQuery(query) {
  if (typeof query !== 'string') return [];
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * 从聊天消息列表中定位首个命中全部关键词的片段。
 */
export function extractHitSnippet(messages, queryTokens, { contextBefore = 8, contextAfter = 64 } = {}) {
  if (!Array.isArray(messages) || !Array.isArray(queryTokens) || queryTokens.length === 0) {
    return null;
  }
  let partialFallback = null;
  for (const msg of messages) {
    if (!msg || typeof msg.mes !== 'string') continue;
    const plain = stripMarkup(msg.mes);
    if (!plain) continue;
    const lower = plain.toLowerCase();
    const firstIndex = lower.indexOf(queryTokens[0]);
    if (firstIndex < 0) continue;

    const start = Math.max(0, firstIndex - contextBefore);
    const end = firstIndex + queryTokens[0].length;
    const snippet = {
      pre: (start > 0 ? '…' : '') + plain.slice(start, firstIndex),
      hit: plain.slice(firstIndex, end),
      post: plain.slice(end, end + contextAfter) + (plain.length > end + contextAfter ? '…' : ''),
    };

    if (queryTokens.every((token) => lower.includes(token))) {
      return snippet;
    }
    if (!partialFallback) partialFallback = snippet;
  }
  return partialFallback;
}

/**
 * 合并同一实体下命中句完全相同的分支结果（标注 twins 数量），并丢弃仅因自动日期文件名命中的噪音项。
 */
export function groupSearchResults(items, queryTokens) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const grouped = new Map();
  const output = [];

  for (const item of items) {
    const file = stripJsonlExt(item.file || item.file_name || '');
    const customNameMatch = !isAutoChatFilename(file)
      && queryTokens.every((t) => file.toLowerCase().includes(t));
    if (item.checked && !item.snippet && !customNameMatch) {
      continue;
    }

    const entityKey = item.group ? `g:${item.group}` : `c:${item.avatar || item.name || ''}`;
    const snippetText = item.snippet
      ? `${item.snippet.pre}${item.snippet.hit}${item.snippet.post}`
      : `file:${file}`;
    const dedupKey = `${entityKey}|${snippetText}`;

    const existing = grouped.get(dedupKey);
    const lastMs = parseStTimestamp(item.last ?? item.last_mes) ?? 0;

    if (existing) {
      existing.twins.push(file);
      if (lastMs > existing.lastMs) {
        existing.file = file;
        existing.lastMs = lastMs;
      }
    } else {
      const entry = {
        ...item,
        file,
        lastMs,
        twins: [file],
      };
      grouped.set(dedupKey, entry);
      output.push(entry);
    }
  }

  output.sort((a, b) => b.lastMs - a.lastMs);
  return output;
}
