import assert from 'node:assert/strict';
import test from 'node:test';
import { workspacePreferences } from '../src/main/workspace-preferences.js';
import { codexRelationshipGraph, filterRelationshipGraph, relationshipEntityTypes } from '../src/ui/relationship-graph.js';
import { layoutRelationshipOverview } from '../src/ui/relationship-overview-layout.js';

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
    assert.ok(result.cards.every((a, i) => result.cards.slice(i + 1).every(b => !overlaps(a, b))));
    for (const bounds of [...result.cards, ...result.edges.flatMap(edge => edge.labels.filter(Boolean)).map(labelRect)]) {
      assert.ok(bounds.left >= 0 && bounds.top >= 0 && bounds.right <= result.width && bounds.bottom <= result.height);
    }
    if (count > 2) {
      const parallel = result.edges.filter(edge => ['0', 'parallel'].includes(edge.id));
      assert.notDeepEqual(parallel[0].control, parallel[1].control);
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
