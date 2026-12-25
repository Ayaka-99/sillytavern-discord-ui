import test from 'node:test';
import assert from 'node:assert/strict';
import { createDomMover } from '../../src/core/dom-mover.js';

// 轻量纯 JS DOM 节点模拟，验证可逆搬运与嵌套倒序归还
class MockNode {
  constructor(tag) {
    this.tag = tag;
    this.parentNode = null;
    this.childNodes = [];
  }
  appendChild(child) {
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (child.parentNode) {
      const idx = child.parentNode.childNodes.indexOf(child);
      if (idx >= 0) child.parentNode.childNodes.splice(idx, 1);
    }
    const refIdx = ref ? this.childNodes.indexOf(ref) : -1;
    child.parentNode = this;
    if (refIdx >= 0) this.childNodes.splice(refIdx, 0, child);
    else this.childNodes.push(child);
    return child;
  }
  replaceChild(nextChild, oldChild) {
    const idx = this.childNodes.indexOf(oldChild);
    assert.ok(idx >= 0, 'oldChild must be in parent');
    if (nextChild.parentNode) {
      const oldIdx = nextChild.parentNode.childNodes.indexOf(nextChild);
      if (oldIdx >= 0) nextChild.parentNode.childNodes.splice(oldIdx, 1);
    }
    oldChild.parentNode = null;
    nextChild.parentNode = this;
    this.childNodes[idx] = nextChild;
    return oldChild;
  }
  contains(target) {
    let cur = target;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
}

const mockDoc = {
  createComment: (text) => new MockNode(`#comment:${text}`),
};

test('createDomMover restores single and nested moves in exact reverse sequence', () => {
  const origin = new MockNode('origin');
  const a = new MockNode('a');
  const b = new MockNode('b');
  const c = new MockNode('c');
  origin.appendChild(a);
  origin.appendChild(b);
  origin.appendChild(c);

  const stage1 = new MockNode('stage1');
  const stage2 = new MockNode('stage2');

  const mover = createDomMover(mockDoc);
  assert.equal(mover.move(b, stage1, { group: 'g1' }), true);
  assert.equal(mover.move(b, stage2, { group: 'g2' }), true);
  assert.equal(mover.count(), 2);
  assert.deepEqual(stage2.childNodes, [b]);

  // restoreAll 按倒序先从 stage2 回到 stage1，再回到 origin 原位
  const restored = mover.restoreAll();
  assert.equal(restored, 2);
  assert.equal(mover.count(), 0);
  assert.deepEqual(origin.childNodes, [a, b, c]);
  assert.deepEqual(stage1.childNodes, []);
  assert.deepEqual(stage2.childNodes, []);
});

test('createDomMover refuses moving an ancestor into its own descendant', () => {
  const parent = new MockNode('parent');
  const child = new MockNode('child');
  parent.appendChild(child);

  const mover = createDomMover(mockDoc);
  assert.equal(mover.move(parent, child), false);
  assert.equal(mover.count(), 0);
});
