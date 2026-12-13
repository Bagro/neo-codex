import assert from 'node:assert/strict';
import test from 'node:test';
import { cardRect, layoutEdgePair, overlapArea } from '../src/ui/relationship-geometry.js';

const entity = (x, y, w = 132, h = 56) => ({ x, y, w, h });
const boxGap = (a, b) => Math.hypot(
  Math.max(0, b.left - a.right, a.left - b.right),
  Math.max(0, b.top - a.bottom, a.top - b.bottom)
);
const nearEndpoint = (label, own, other) =>
  Math.hypot(label.x - own.x, label.y - own.y) < Math.hypot(label.x - other.x, label.y - other.y);

test('unobstructed directional labels keep the same box gap across edge lengths and directions', () => {
  const size = { w: 172, h: 51 };
  const a = entity(0, 0);
  for (const [x, y] of [[420, 0], [1250, 0], [0, 245], [0, -820], [420, 245], [-1250, 705], [310, -410]]) {
    const b = entity(x, y, 184, 83);
    const cards = [cardRect(a), cardRect(b)];
    const [{ labels }] = layoutEdgePair(a, b, [[size, size]], cards, []);
    labels.forEach((label, index) => {
      const gap = boxGap(cardRect(label), cards[index]);
      assert.ok(gap >= 9.9 && gap <= 10.1, `gap ${gap} for endpoint ${index} at (${x}, ${y})`);
    });
  }
});

test('labels on a parallel curve stay close to their respective cards and follow their connector', () => {
  const a = entity(0, 0);
  const b = entity(840, 420, 184, 83);
  const size = { w: 128, h: 36 };
  const cards = [cardRect(a), cardRect(b)];
  for (const pairs of [[[size, size], [null, null]], [[null, null], [size, size]]]) {
    const edge = layoutEdgePair(a, b, pairs, cards, []).find(({ labels }) => labels[0]);
    const { start, control, end, labels } = edge;
    const axis = { x: end.x - start.x, y: end.y - start.y };
    for (const [i, label] of labels.entries()) {
      const t = ((label.x - start.x) * axis.x + (label.y - start.y) * axis.y) / (axis.x ** 2 + axis.y ** 2);
      const curveCoordinate = key => (1 - t) ** 2 * start[key] + 2 * t * (1 - t) * control[key] + t ** 2 * end[key];
      assert.ok(Math.hypot(label.x - curveCoordinate('x'), label.y - curveCoordinate('y')) < 0.1);
      const gap = boxGap(cardRect(label), cards[i]);
      assert.ok(gap >= 9.9 && gap <= 10.1);
      assert.ok(nearEndpoint(label, [start, end][i], [end, start][i]));
    }
  }
});

test('collision avoidance moves long labels away from obstacles without swapping endpoints', () => {
  const size = { w: 172, h: 51 };
  const a = entity(0, 0, 132, 210);
  const b = entity(412, 0, 132, 210);
  const obstacle = cardRect(entity(130, 0, 50, 36));
  const cards = [cardRect(a), cardRect(b)];
  const edges = layoutEdgePair(a, b, [[size, size], [size, size]], [...cards, obstacle], []);
  const boxes = edges.flatMap(({ labels }) => labels.map(label => cardRect(label)));
  assert.ok(boxes.every(box => [...cards, obstacle].every(card => !overlapArea(box, card))));
  assert.ok(boxes.every((box, index) => boxes.slice(index + 1).every(other => !overlapArea(box, other))));
  for (const { start, end, labels } of edges) {
    assert.ok(nearEndpoint(labels[0], start, end));
    assert.ok(nearEndpoint(labels[1], end, start));
  }
});
