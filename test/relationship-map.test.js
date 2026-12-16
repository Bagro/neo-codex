import assert from 'node:assert/strict';
import test from 'node:test';
import { directRelationships } from '../src/ui/relationship-graph.js';

const entity = (id, name, type) => ({ id, name, type, bookIds: [] });
const relationship = (id, a, b, descriptions = {}) => ({ id, entityIds: [a, b], descriptions });

test('derives only direct relationships, with independent labels and every parallel edge', () => {
  const people = entity('a', 'Alma', 'character');
  const place = entity('b', 'Åsen', 'location');
  const object = entity('c', 'Compass', 'object');
  const event = entity('d', 'Crossing', 'event');
  const unused = entity('e', 'Unconnected', 'event');
  const graph = {
    entities: [people, place, object, event, unused], problems: [],
    relationships: [
      relationship('1', 'a', 'b', { a: 'Visited', b: 'Hosted' }),
      relationship('2', 'a', 'b'),
      relationship('3', 'b', 'c', { c: 'Stored in' }),
      relationship('4', 'c', 'a', { a: 'Carried' }),
      relationship('5', 'd', 'c', { d: 'Recovered' })
    ]
  };
  Object.freeze(graph.entities);
  Object.freeze(graph.relationships);
  const original = JSON.stringify(graph);
  const view = id => directRelationships(graph, id, 'sv');
  assert.equal(view('a').center, people);
  assert.deepEqual(view('a').neighbors.map(node => node.entity), [object, place]);
  assert.deepEqual(view('a').neighbors[1].relationships, [
    { id: '1', start: 'a', end: 'b', labels: ['Hosted', 'Visited'] },
    { id: '2', start: 'a', end: 'b', labels: ['', ''] }
  ]);
  assert.equal(view('b').neighbors.find(node => node.id === 'a').relationships[0].labels[1], 'Hosted');
  assert.deepEqual(view('c').neighbors.map(node => node.entity), [people, event, place]);
  assert.deepEqual(view('d').neighbors.map(node => node.entity), [object]);
  assert.deepEqual(view('e'), { center: unused, neighbors: [] });
  assert.equal(JSON.stringify(graph), original);
});

test('keeps unresolved endpoints separate and handles a large neighborhood', () => {
  const center = entity('a', 'Alma', 'character');
  const related = Array.from({ length: 160 }, (_, index) =>
    entity('other-' + index, String(index).padStart(3, '0') + ' ' + 'Å'.repeat(508), 'location'));
  const catalog = {
    entities: [center, ...related],
    relationships: [
      ...related.toReversed().map(item => relationship(item.id, 'a', item.id)),
      relationship('missing-edge', 'a', 'missing', { a: 'In memory' }),
      relationship('unavailable-edge', 'a', 'unavailable')
    ],
    libraryId: 'story',
    problems: [{ file: 'codices/story/entities/unavailable.json' }]
  };
  const graph = directRelationships(catalog, 'a', 'en');
  assert.deepEqual(graph.neighbors.slice(0, related.length).map(node => node.entity), related);
  assert.deepEqual(graph.neighbors.slice(-2), [
    { id: 'missing', unavailable: false, entity: undefined,
      relationships: [{ id: 'missing-edge', start: 'a', end: 'missing', labels: ['', 'In memory'] }] },
    { id: 'unavailable', unavailable: true, entity: undefined,
      relationships: [{ id: 'unavailable-edge', start: 'a', end: 'unavailable', labels: ['', ''] }] }
  ]);
  assert.deepEqual(directRelationships(catalog, 'missing', 'en'), { center: undefined, neighbors: [] });
});
