import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutRelationshipMap } from '../src/ui/relationship-map-layout.js';

const hub = { w: 150, h: 58 };
const wide = { w: 1000, h: 650 };
const narrow = { w: 360, h: 360 };
const neighbors = count => Array.from({ length: count }, (_, index) => ({
  w: index % 4 === 0 ? 196 : 112 + index % 81,
  h: index % 9 === 0 ? 253 : index % 4 === 0 ? 85 : 48,
  labels: (index % 11 === 0 ? [{ w: 178, h: 51 }, { w: 125, h: 29 }, null]
    : [index % 5 === 0 ? null : { w: 73 + index % 106, h: index % 3 === 0 ? 51 : 20 }]).map(label => [null, label])
}));

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const labelRect = ({ x, y, w, h }) => ({
  left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2
});

test('empty map and a single relationship fit without changing the responsive pair orientation', () => {
  const empty = layoutRelationshipMap(hub, [], wide);
  assert.equal(empty.cards.length, 1);
  assert.equal(empty.edges.length, 0);
  assert.equal(empty.fitZoom, 1);

  const neighbor = { w: 196, h: 85, labels: [[{ w: 178, h: 51 }, { w: 178, h: 51 }]] };
  for (const viewport of [wide, narrow]) {
    const { cards, edges, narrow: stacked } = layoutRelationshipMap(hub, [neighbor], viewport);
    const [center, other] = cards;
    const [{ start, end, control, labels }] = edges;
    assert.equal(control, null);
    if (stacked) {
      assert.equal(start.x, end.x);
      assert.equal(start.y, center.bottom);
      assert.equal(end.y, other.top);
    } else {
      assert.equal(start.y, end.y);
      assert.equal(start.x, center.right);
      assert.equal(end.x, other.left);
    }
    assert.ok(cards.every(card => labels.every(label => !overlaps(card, labelRect(label)))));
    for (const [index, endpoint] of [start, end].entries()) {
      const opposite = index === 0 ? end : start;
      const label = labels[index];
      const distance = point => Math.hypot(label.x - point.x, label.y - point.y);
      assert.ok(distance(endpoint) < distance(opposite));
    }
  }
});

test('parallel links preserve distinct bends, labels and the unlabeled connector', () => {
  const input = {
    w: 196, h: 85, labels: [[null, { w: 178, h: 49 }], [null, { w: 96, h: 20 }], [null, null]]
  };
  const { cards, edges } = layoutRelationshipMap(hub, [input], wide);
  assert.deepEqual(edges.map(edge => edge.edgeIndex), [0, 1, 2]);
  assert.equal(new Set(edges.map(edge => edge.control.y)).size, 3);
  assert.deepEqual(edges[2].labels, [null, null]);
  const boxes = edges.slice(0, 2).map(edge => labelRect(edge.labels[1]));
  assert.equal(overlaps(...boxes), false);
  assert.ok(boxes.every(box => cards.every(card => !overlaps(box, card))));
});

test('radial layout is deterministic and keeps measured cards separated in representative neighborhoods', () => {
  for (const count of [4, 30, 100, 160]) {
    const input = neighbors(count);
    const saved = structuredClone(input);
    const first = layoutRelationshipMap(hub, input, wide);
    const compact = layoutRelationshipMap(hub, input, narrow);
    assert.deepEqual(layoutRelationshipMap(hub, input, wide), first);
    assert.deepEqual(layoutRelationshipMap(hub, input, narrow), compact);
    assert.deepEqual(input, saved);

    for (const result of [first, compact]) {
      const { cards, edges, width, height, fitZoom } = result;
      assert.equal(cards.length, count + 1);
      assert.equal(edges.length, input.reduce((count, item) => count + item.labels.length, 0));
      assert.ok(fitZoom >= 0.72 && fitZoom <= 1);
      const labels = edges.flatMap(edge => edge.labels.filter(Boolean).map(labelRect));
      for (const { left, top, right, bottom } of [...cards, ...labels]) {
        assert.ok(left >= 0 && top >= 0 && right <= width && bottom <= height);
      }
      assert.ok(cards.every((a, i) => cards.slice(i + 1).every(b => !overlaps(a, b))),
        `${count} neighbors, ${result.narrow ? 'narrow' : 'wide'} viewport`);
      if (count === 4) {
        assert.ok(labels.every((a, i) => cards.every(b => !overlaps(a, b)) &&
          labels.slice(i + 1).every(b => !overlaps(a, b))));
      }
    }
  }
});
