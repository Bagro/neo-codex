import assert from 'node:assert/strict';
import test from 'node:test';
import { Worker } from 'node:worker_threads';
import { workspacePreferences } from '../src/main/workspace-preferences.js';
import { codexRelationshipGraph, filterRelationshipGraph, relationshipEntityTypes } from '../src/ui/relationship-graph.js';
import { layoutRelationshipOverview } from '../src/ui/relationship-overview-layout.js';
import { cardRect } from '../src/ui/relationship-geometry.js';
import { cardClearance, crossesBox, routeOverview } from '../src/ui/relationship-overview-routing.js';

const entity = (id, type, bookIds = []) => ({ id, name: id, type, bookIds, aliases: [] });
const link = (id, start, end, descriptions = {}) => ({ id, entityIds: [start, end], descriptions });

test('overview projects every scoped record once and distinguishes filtered connections from isolation', () => {
  const catalog = {
    entities: [entity('a', 'character', ['first']), entity('b', 'location', ['second']),
      entity('c', 'object'), entity('d', 'event'), entity('e', 'character'), entity('i', 'location')],
    relationships: [link('1', 'a', 'b', { a: 'Spouse', b: 'Partner' }), link('2', 'b', 'a'),
      link('3', 'b', 'c', { c: '  ', b: 'Keeps' }), link('4', 'c', 'a'), link('5', 'c', 'd'),
      link('6', 'e', 'missing'), link('7', 'b', 'unavailable'), link('8', 'x', 'y')],
    libraryId: 'story',
    problems: [{ file: 'codices/story/entities/unavailable.json' }]
  };
  const graph = codexRelationshipGraph(catalog);
  assert.deepEqual(codexRelationshipGraph({ ...catalog, entities: catalog.entities.toReversed(),
    relationships: catalog.relationships.toReversed() }), graph);
  assert.deepEqual(graph.nodes.filter(node => node.isolated).map(({ id }) => id), ['i']);
  assert.deepEqual(graph.edges.slice(0, 3).map(edge => edge.labels), [['Partner', 'Spouse'], ['', ''], ['', 'Keeps']]);
  assert.equal(graph.nodes.find(node => node.id === 'unavailable').unavailable, true);
  assert.equal(graph.nodes.find(node => node.id === 'missing').unavailable, false);
  assert.equal(filterRelationshipGraph(graph, new Set(relationshipEntityTypes), true).edges.length, 8);
  const filtered = filterRelationshipGraph(graph, new Set(['location']), true);
  assert.deepEqual(filtered.nodes.map(({ id, isolated }) => [id, isolated]),
    [['b', false], ['i', true], ['unavailable', false]]);
  assert.deepEqual(filtered.edges.map(({ id }) => id), ['7']);
  assert.deepEqual(filterRelationshipGraph(graph, new Set(), true), { nodes: [], edges: [] });
  assert.equal(filterRelationshipGraph(graph, new Set(['character']), false).nodes.find(node => node.id === 'a').isolated, false);
});

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const labelRect = ({ x, y, w, h }) => ({
  left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2
});

test('overview component geometry is deterministic for branches, cycles, parallel edges, deep chains and isolated cards', () => {
  for (const count of [2, 30, 100, 300]) {
    const nodes = Array.from({ length: count }, (_, i) => ({ id: String(i), w: 120 + i % 76, h: i % 8 ? 48 : 240 }));
    const edges = Array.from({ length: count - 2 }, (_, index) => {
      const last = index + 1;
      const first = index % 32 === 12 ? index - 4 : index;
      return { id: String(index), start: String(first), end: String(last),
        labels: [{ w: 124, h: 36 }, index % 3 ? null : { w: 174, h: 51 }] };
    });
    if (count > 2) {
      edges.push({ ...edges[0], id: 'parallel' }, { ...edges[0], id: 'cycle', end: '2' });
    }
    const result = layoutRelationshipOverview(nodes, edges);
    assert.deepEqual(layoutRelationshipOverview(nodes, edges), result);
    assert.equal(result.cards.length, count);
    assert.equal(result.edges.length, edges.length);
    const cardBoxes = result.cards.map(card => cardRect(card));
    assert.ok(cardBoxes.every((a, i) => cardBoxes.slice(i + 1).every(b => !overlaps(a, b))));
    for (const bounds of [...cardBoxes, ...result.edges.flatMap(edge => edge.labels.filter(Boolean)).map(labelRect)]) {
      assert.ok(bounds.left >= result.left && bounds.top >= result.top &&
        bounds.right <= result.left + result.width && bounds.bottom <= result.top + result.height);
    }
    if (count > 2) {
      const parallel = result.edges.filter(edge => ['0', 'parallel'].includes(edge.id));
      assert.notDeepEqual(parallel[0].points, parallel[1].points);
      for (const edge of parallel) for (const [index, point] of [edge.start, edge.end].entries()) {
        const label = edge.labels[index];
        const other = index === 0 ? edge.end : edge.start;
        assert.ok(Math.hypot(label.x - point.x, label.y - point.y) < Math.hypot(label.x - other.x, label.y - other.y));
      }
    }
  }
});

test('local workspace preferences distinguish default types from an intentionally empty filter', () => {
  assert.deepEqual(workspacePreferences().relationships,
    { types: relationshipEntityTypes, descriptions: true, showIsolated: false });
  const clean = workspacePreferences({ activeView: 'relationships',
    relationships: { types: ['event', 'invalid', 'event'], descriptions: false, showIsolated: true, graph: {} } });
  assert.equal(clean.activeView, 'relationships');
  assert.deepEqual(clean.relationships, { types: ['event'], descriptions: false, showIsolated: true });
  assert.deepEqual(workspacePreferences({ relationships: { types: [] } }).relationships.types, []);
});

test('overview routes around unrelated cards, including a card dragged across an existing connector', () => {
  const size = { w: 100, h: 48 };
  const nodes = ['a', 'b', 'c', 'd'].map(id => ({ id, ...size }));
  const edges = [{ id: 'ab', start: 'a', end: 'b', labels: [size, size] }];
  const positions = { a: { x: -180, y: 0 }, b: { x: 240, y: 0 }, c: { x: 0, y: 140 }, d: { x: 120, y: 0 },
    stale: { x: 9999, y: 9999 } };
  const initial = layoutRelationshipOverview(nodes, edges, positions);
  const c = { ...initial.cards.find(card => card.id === 'c'), y: 33 };
  const moved = initial.cards.map(card => card.id === c.id ? c : card);
  const preview = routeOverview(moved, edges, new Map(initial.edges.map(edge => [edge.id, edge])), c.id);
  const final = layoutRelationshipOverview(nodes, edges, { ...positions, c });
  for (const [cards, [route]] of [[initial.cards, initial.edges], [moved, preview], [final.cards, final.edges]]) {
    assert.ok(route.points.length > 2);
    for (const obstacle of cards.filter(card => ['c', 'd'].includes(card.id)).map(card => cardRect(card, cardClearance))) {
      assert.ok(route.points.slice(1).every((point, i) => !crossesBox(route.points[i], point, obstacle)));
    }
    for (const [i, label] of route.labels.entries()) {
      assert.ok(cards.every(card => !overlaps(labelRect(label), cardRect(card))));
      const [near, far] = i ? [route.end, route.start] : [route.start, route.end];
      assert.ok(Math.hypot(label.x - near.x, label.y - near.y) < Math.hypot(label.x - far.x, label.y - far.y));
    }
  }
  assert.notDeepEqual(initial.edges[0].points, preview[0].points);
  assert.equal(final.cards.some(card => card.id === 'stale'), false);

  const natural = layoutRelationshipOverview(nodes, edges).cards.find(card => card.id === 'a');
  const withNew = layoutRelationshipOverview([...nodes, { id: 'new', ...size }], edges, { a: natural });
  assert.deepEqual(withNew.cards.find(card => card.id === 'a'), natural);
  const collision = layoutRelationshipOverview(nodes, edges, { b: { x: natural.x, y: natural.y } });
  assert.deepEqual(collision.cards.find(card => card.id === 'b'), { ...natural, id: 'b' });
  assert.ok(collision.cards.every((card, i) =>
    collision.cards.slice(i + 1).every(other => !overlaps(cardRect(card), cardRect(other)))));
});

function assertRouteClear(cards, edge, route) {
  for (const [id, { x, y }] of [[edge.start, route.start], [edge.end, route.end]]) {
    const { left, right, top, bottom } = cardRect(cards.find(card => card.id === id));
    assert.ok(x >= left && x <= right && y >= top && y <= bottom &&
      [x - left, right - x, y - top, bottom - y].some(gap => Math.abs(gap) < 1e-6), `${edge.id} does not end on ${id}`);
  }
  for (const card of cards) {
    const endpoint = card.id === edge.start || card.id === edge.end;
    const box = cardRect(card, endpoint ? 0 : cardClearance);
    assert.ok(route.points.slice(1).every((point, i) => !crossesBox(route.points[i], point, box)),
      `${edge.id} crosses ${card.id}`);
  }
}

function assertLabelSides(cards, edge, route) {
  const away = (label, id) => {
    const { left, right, top, bottom } = cardRect(cards.find(card => card.id === id));
    return Math.hypot(Math.max(left - label.x, 0, label.x - right), Math.max(top - label.y, 0, label.y - bottom));
  };
  for (const [index, size] of edge.labels.entries()) {
    const { w, h } = route.labels[index];
    assert.deepEqual({ w, h }, size);
    const [near, far] = index ? [edge.end, edge.start] : [edge.start, edge.end];
    assert.ok(away(route.labels[index], near) < away(route.labels[index], far), `${edge.id} label is not beside ${near}`);
  }
}

test('overview finds the five-card manual detour during drag and after rebuilding the layout', () => {
  const positions = { a: { x: 210, y: 175 }, b: { x: 957, y: 184 }, c: { x: 212, y: 255 },
    d: { x: 198, y: 107 }, e: { x: 382, y: 191 } };
  const nodes = Object.keys(positions).map(id => ({ id, w: 160, h: 52 }));
  const fromLabel = { w: 50, h: 18 };
  const toLabel = { w: 80, h: 24 };
  const edge = { id: 'ab', start: 'a', end: 'b', labels: [fromLabel, toLabel] };
  const initial = layoutRelationshipOverview(nodes, [edge], { ...positions, e: { x: 382, y: 405 } });
  const cards = initial.cards.map(card => card.id === 'e' ? { ...card, ...positions.e } : card);
  const preview = routeOverview(cards, [edge], new Map([[edge.id, initial.edges[0]]]), 'e');
  const rebuilt = layoutRelationshipOverview(nodes, [edge], positions);
  assert.deepEqual(layoutRelationshipOverview(nodes, [edge], positions), rebuilt);
  assert.deepEqual(Object.fromEntries(rebuilt.cards.map(({ id, x, y }) => [id, { x, y }])), positions);
  for (const route of [preview[0], rebuilt.edges[0]]) {
    assertRouteClear(cards, edge, route);
    assert.ok(route.points.length > 2);
    assertLabelSides(cards, edge, route);
  }
  // Detours in either direction, including a parallel pair, must end on both cards and keep label sides.
  const edges = [{ ...edge, id: 'ba', start: 'b', end: 'a' }, edge, { ...edge, id: 'ab2' }];
  const routes = routeOverview(cards, edges);
  assert.equal(routes.length, edges.length);
  for (const route of routes) {
    const current = edges.find(({ id }) => id === route.id);
    assert.ok(route.points.length > 2);
    assertRouteClear(cards, current, route);
    assertLabelSides(cards, current, route);
  }
});

test('overview keeps both ends and clearance throughout an automatic layout', () => {
  const nodes = Array.from({ length: 30 }, (_, i) => ({ id: String(i), w: i % 5 ? 144 : 204, h: 56 }));
  const edges = nodes.slice(1).flatMap(({ id }, i) => [
    { id: 'tree' + id, start: String(Math.floor(i / 2)), end: id, labels: [null, null] },
    ...(i % 3 ? [] : [{ id: 'cross' + id, start: id, end: String((i * 7 + 11) % 30), labels: [null, null] }])
  ]).filter(edge => edge.start !== edge.end);
  const layout = layoutRelationshipOverview(nodes, edges);
  assert.equal(layout.edges.length, edges.length);
  for (const route of layout.edges) {
    assertRouteClear(layout.cards, edges.find(({ id }) => id === route.id), route);
  }
});

test('overview can attach to an exposed part of a manual card when all four normal ports are blocked', () => {
  const cards = [
    { id: 'a', x: 0, y: 0, w: 100, h: 100 },
    { id: 'b', x: 360, y: 0, w: 100, h: 70 },
    { id: 'top', x: -35, y: -78, w: 180, h: 24 },
    { id: 'bottom', x: -35, y: 78, w: 180, h: 24 },
    { id: 'left', x: -140, y: 0, w: 146, h: 84 },
    { id: 'right', x: 70, y: 0, w: 24, h: 26 }
  ];
  const edge = { id: 'ab', start: 'a', end: 'b', labels: [null, null] };
  const [route] = routeOverview(cards, [edge]);
  assertRouteClear(cards, edge, route);
  assert.ok(Math.abs(route.start.x) === 50 || Math.abs(route.start.y) === 50);
});

test('overview routes long links throughout a jittered manual grid with narrow corridors', () => {
  const cards = Array.from({ length: 48 }, (_, index) => ({
    id: String(index), w: 160, h: 52,
    x: index % 8 * 185 + (index * 23 % 11) - 0.3,
    y: Math.floor(index / 8) * 77 + (index * 17 % 11) + 0.4
  }));
  const edges = Array.from({ length: 24 }, (_, index) => ({
    id: String(index), start: String(index), end: String(24 + (index * 17 % 24)), labels: [null, null]
  }));
  const routes = routeOverview(cards, edges);
  assert.deepEqual(routeOverview(cards, edges), routes);
  routes.forEach(route => assertRouteClear(cards, edges.find(({ id }) => id === route.id), route));
});

test('drag preview retries a blocked connector when a card moves away and opens a detour', () => {
  const cards = [
    { id: 'a', x: 0, y: 0, w: 100, h: 48 },
    { id: 'b', x: 360, y: 0, w: 100, h: 48 },
    { id: 'c', x: 180, y: 0, w: 100, h: 48 },
    { id: 'cover', x: 0, y: 0, w: 140, h: 80 }
  ];
  const edge = { id: 'ab', start: 'a', end: 'b', labels: [null, null] };
  const [blocked] = routeOverview(cards, [edge]);
  assert.equal(blocked.blocked, true);
  const moved = cards.map(card => card.id === 'cover' ? { ...card, y: 200 } : card);
  const [route] = routeOverview(moved, [edge], new Map([[edge.id, blocked]]), 'cover');
  assert.equal(route.blocked, false);
  assertRouteClear(moved, edge, route);
});

test('overview deterministically routes a high-degree component with disconnected pairs and isolates', () => {
  const nodes = Array.from({ length: 76 }, (_, i) => ({ id: String(i), w: 144, h: 56 }));
  const edges = nodes.slice(1, 69).map(({ id }) => ({ id, start: '0', end: id, labels: [null, null] }));
  edges.push({ id: 'separate', start: '70', end: '71', labels: [null, null] });
  const result = layoutRelationshipOverview(nodes, edges);
  assert.deepEqual(layoutRelationshipOverview(nodes, edges), result);
  const byId = new Map(edges.map(edge => [edge.id, edge]));
  for (const route of result.edges) {
    const { start, end } = byId.get(route.id);
    for (const card of result.cards) {
      if (card.id === start || card.id === end) continue;
      assert.ok(route.points.slice(1).every((point, i) =>
        !crossesBox(route.points[i], point, cardRect(card, cardClearance))), `${route.id} behind ${card.id}`);
    }
  }
});

// A regression here loops synchronously, so the layout runs where it can be terminated.
function layoutInWorker(cases) {
  const worker = new Worker(`
    const { parentPort, workerData } = require('node:worker_threads');
    import(workerData.module).then(({ layoutRelationshipOverview }) => parentPort.postMessage(
      workerData.cases.map(([nodes, positions]) => layoutRelationshipOverview(nodes, [], positions).cards)));
  `, { eval: true, workerData: { cases,
    module: new URL('../src/ui/relationship-overview-layout.js', import.meta.url).href } });
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('overview layout did not terminate')), 10_000);
    worker.once('message', resolve);
    worker.once('error', reject);
  }).finally(() => {
    clearTimeout(timer);
    return worker.terminate();
  });
}

test('overview placement terminates and clears pinned cards at fractional coordinates', async () => {
  const cases = [];
  for (const h of [48, 56, 57, 73]) {
    const nodes = ['a', 'b', 'c', 'd'].map(id => ({ id, w: 160, h }));
    const slot = layoutRelationshipOverview(nodes, []).cards.find(card => card.id === 'b');
    for (let tenth = -700; tenth <= 700; tenth++) {
      const a = { x: slot.x, y: Math.round(slot.y * 10 + tenth) / 10 };
      // A second pinned card lower down forces the displaced card past more than one box.
      cases.push([nodes, tenth % 2 ? { a } : { a, c: { x: slot.x + 0.3, y: a.y + h + 20.7 } }]);
    }
  }
  const results = await layoutInWorker(cases);
  for (const [index, cards] of results.entries()) {
    const [, positions] = cases[index];
    for (const [id, { x, y }] of Object.entries(positions)) {
      assert.deepEqual(cards.filter(card => card.id === id).map(card => [card.x, card.y]), [[x, y]]);
    }
    for (const card of cards.filter(item => !positions[item.id])) {
      assert.ok(cards.every(other => other === card || !overlaps(cardRect(card), cardRect(other))),
        `${card.id} overlaps in ${JSON.stringify(positions)}`);
    }
  }
});

test('overview keeps unrelated connectors on separate lines without crossing cards', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(id => ({ id, w: 160, h: 52 }));
  const edges = [['a', 'c'], ['b', 'd']].map(([start, end]) => ({ id: start + end, start, end, labels: [null, null] }));
  const positions = Object.fromEntries(nodes.map(({ id }, i) => [id, { x: 0, y: i * 120 }]));
  const { cards, edges: [first, second] } = layoutRelationshipOverview(nodes, edges, positions);
  const segments = points => points.slice(1).map((point, i) => [points[i], point]);
  for (const [a, b] of segments(first.points)) {
    for (const [c, d] of segments(second.points)) {
      for (const [axis, along] of [['x', 'y'], ['y', 'x']]) {
        if (a[axis] !== b[axis] || c[axis] !== d[axis] || Math.abs(a[axis] - c[axis]) >= 4) continue;
        assert.ok(Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) <=
          Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along])) + 8, 'shared line');
      }
    }
  }
  for (const [index, route] of [first, second].entries()) {
    for (const card of cards.filter(({ id }) => !edges[index].id.includes(id))) {
      assert.ok(segments(route.points).every(([a, b]) => !crossesBox(a, b, cardRect(card, cardClearance))));
    }
  }
});
