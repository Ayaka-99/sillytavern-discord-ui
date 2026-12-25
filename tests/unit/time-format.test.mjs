import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatBranchTree,
  formatChannelLabel,
  formatDateDividerZh,
  formatMessageTimeZh,
  formatRelativeZh,
  isAutoChatFilename,
  parseStTimestamp,
} from '../../src/core/time-format.js';

test('parseStTimestamp handles epoch ms/sec, ISO, legacy EN, and ST filename timestamps', () => {
  assert.equal(parseStTimestamp(1700000000), 1700000000000);
  assert.equal(parseStTimestamp(1700000000123), 1700000000123);
  assert.ok(Number.isFinite(parseStTimestamp('2026-02-12T00:19:00Z')));
  assert.ok(Number.isFinite(parseStTimestamp('February 12, 2026 12:19am')));
  assert.ok(Number.isFinite(parseStTimestamp('Atlas - 2026-2-12@00h19m05s.jsonl')));
  assert.equal(parseStTimestamp(''), null);
  assert.equal(parseStTimestamp(null), null);
  assert.equal(parseStTimestamp('not-a-date'), null);
});

test('formatRelativeZh formats Simplified Chinese Discord relative times', () => {
  const now = new Date(2026, 5, 15, 18, 0, 0).getTime();
  assert.equal(formatRelativeZh(now - 20_000, now), '刚刚');
  assert.equal(formatRelativeZh(now - 5 * 60_000, now), '5分钟前');
  assert.equal(formatRelativeZh(now - 3 * 3_600_000, now), '3小时前');
  assert.equal(formatRelativeZh(now - 26 * 3_600_000, now), '昨天');
  assert.equal(formatRelativeZh(now - 4 * 86_400_000, now), '4天前');
  assert.equal(formatRelativeZh(now - 70 * 86_400_000, now), '2个月前');
  assert.equal(formatRelativeZh(now - 400 * 86_400_000, now), '1年前');
  assert.equal(formatRelativeZh(NaN, now), null);
});

test('formatDateDividerZh and formatMessageTimeZh match Discord screenshot conventions', () => {
  const dt = new Date(2026, 1, 12, 0, 19, 0).getTime();
  const later = new Date(2026, 5, 15, 18, 0, 0).getTime();
  assert.equal(formatDateDividerZh(dt), '2026年2月12日');
  assert.equal(formatMessageTimeZh(dt, later), '2026/02/12 00:19');
  assert.equal(formatMessageTimeZh(dt, dt + 60_000), '今天 00:19');
});

test('isAutoChatFilename & formatChannelLabel distinguish custom names from auto stamps', () => {
  assert.equal(isAutoChatFilename('Atlas - 2026-2-12@00h19m05s.jsonl'), true);
  assert.equal(isAutoChatFilename('主线-雨夜重逢.jsonl'), false);
  assert.equal(formatChannelLabel('Atlas - 2026-2-12@00h19m05s.jsonl', 'Atlas'), '存档 2月12日 00:19');
  assert.equal(formatChannelLabel('主线-雨夜重逢.jsonl', 'Atlas'), '主线-雨夜重逢');
});

test('buildChatBranchTree nests checkpoints and branches under parent chat', () => {
  const chats = [
    { file_name: '一般.jsonl' },
    { file_name: 'Branch #1 - 一般.jsonl' },
    { file_name: '德州扑克-508桌.jsonl', main_chat: '一般' },
    { file_name: '独立存档.jsonl' },
  ];
  const tree = buildChatBranchTree(chats);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].bareName, '一般');
  assert.deepEqual(tree[0].children.map((c) => c.bareName), ['Branch #1 - 一般', '德州扑克-508桌']);
  assert.equal(tree[1].bareName, '独立存档');
});
