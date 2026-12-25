import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractHitSnippet,
  groupSearchResults,
  tokenizeQuery,
} from '../../src/core/search-utils.js';
import { dedupeRecentByEntity } from '../../src/layout/channel-list.js';

test('extractHitSnippet strips markup and prefers messages matching all query tokens', () => {
  const tokens = tokenizeQuery('雨夜 咖啡');
  const messages = [
    { mes: '今天是个**雨夜**，风很大。' },
    { mes: '<p>在这个*雨夜*里，她端来一杯热腾腾的**咖啡**放在桌上。</p>' },
  ];
  const hit = extractHitSnippet(messages, tokens);
  assert.ok(hit);
  assert.equal(hit.hit, '雨夜');
  assert.match(hit.post, /咖啡/);
});

test('groupSearchResults merges duplicate branch snippets and drops auto-filename-only noise', () => {
  const tokens = tokenizeQuery('2026');
  const raw = [
    {
      avatar: 'alice.png',
      name: 'Alice',
      file_name: 'Alice - 2026-02-12@00h19m.jsonl',
      last: 1000,
      checked: true,
      snippet: null,
    },
    {
      avatar: 'alice.png',
      name: 'Alice',
      file_name: '主线A.jsonl',
      last: 2000,
      checked: true,
      snippet: { pre: '那是', hit: '2026', post: '年的冬天' },
    },
    {
      avatar: 'alice.png',
      name: 'Alice',
      file_name: '主线A-分支.jsonl',
      last: 3000,
      checked: true,
      snippet: { pre: '那是', hit: '2026', post: '年的冬天' },
    },
  ];

  const grouped = groupSearchResults(raw, tokens);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].file, '主线A-分支');
  assert.equal(grouped[0].twins.length, 2);
});

test('dedupeRecentByEntity collapses multiple recent saves per character into one row with saveCount', () => {
  const rows = [
    { kind: 'character', avatar: 'a.png', file: 'save1', name: 'A', pinned: false },
    { kind: 'character', avatar: 'a.png', file: 'save2', name: 'A', pinned: true },
    { kind: 'group', group: 'g1', file: 'main', name: 'G', pinned: false },
    { kind: 'character', avatar: 'a.png', file: 'save3', name: 'A', pinned: false },
  ];
  const deduped = dedupeRecentByEntity(rows);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].file, 'save1');
  assert.equal(deduped[0].saveCount, 3);
  assert.equal(deduped[0].pinned, true);
  assert.equal(deduped[1].saveCount, 1);
});
