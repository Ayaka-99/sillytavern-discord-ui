/**
 * 可逆 DOM 搬运器：
 * 每次将酒馆原生节点临时挂载到 Discord 容器时，在原位留下带全局递增序号的 Comment Marker，
 * 归还时严格按全局倒序替换回原位，保证多层嵌套搬运后 100% 恢复原父节点与兄弟顺序。
 */
export function createDomMover(doc = globalThis.document) {
  let seq = 0;
  /** @type {Map<string, Array<{ node: Node, marker: Comment, seq: number }>>} */
  const groups = new Map();

  function getGroupList(groupName) {
    let list = groups.get(groupName);
    if (!list) {
      list = [];
      groups.set(groupName, list);
    }
    return list;
  }

  /**
   * 将 node 移动到 target（若提供 before 则插入到 before 之前）。
   * 自动附带 Select2 伴生容器（避免下拉框失去挂载）。
   */
  function move(node, target, { group = 'default', before = null } = {}) {
    if (!node || !target || node === target) return false;
    if (typeof node.contains === 'function' && node.contains(target)) return false;

    const companion = node.matches?.('select.select2-hidden-accessible')
      && node.nextElementSibling?.matches?.('.select2-container')
      ? node.nextElementSibling
      : null;

    const list = getGroupList(group);
    if (node.parentNode) {
      const id = ++seq;
      const marker = doc.createComment(`st-dc-return:${group}:${id}`);
      node.parentNode.insertBefore(marker, node);
      list.push({ node, marker, seq: id });
    }

    if (before && before.parentNode === target) {
      target.insertBefore(node, before);
    } else {
      target.appendChild(node);
    }

    if (companion) {
      move(companion, target, { group, before });
    }
    return true;
  }

  function restoreRecords(records) {
    const sorted = [...records].sort((a, b) => b.seq - a.seq);
    for (const record of sorted) {
      if (record.marker.parentNode) {
        record.marker.parentNode.replaceChild(record.node, record.marker);
      }
    }
  }

  function restoreGroup(groupName) {
    const list = groups.get(groupName);
    if (!list || list.length === 0) return 0;
    const restoredCount = list.length;
    restoreRecords(list);
    groups.delete(groupName);
    return restoredCount;
  }

  function restoreAll() {
    const all = [];
    for (const list of groups.values()) {
      all.push(...list);
    }
    const restoredCount = all.length;
    restoreRecords(all);
    groups.clear();
    return restoredCount;
  }

  function count(groupName = null) {
    if (groupName !== null) {
      return groups.get(groupName)?.length || 0;
    }
    let total = 0;
    for (const list of groups.values()) total += list.length;
    return total;
  }

  return {
    move,
    restoreGroup,
    restoreAll,
    count,
  };
}
