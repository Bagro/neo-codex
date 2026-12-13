export const relationshipEntityTypes = ['character', 'location', 'object', 'event'];

function endpoints(catalog) {
  const problems = new Set(catalog.problems.map(({ file }) => file));
  const nodes = new Map(catalog.entities.map(entity => [entity.id, { id: entity.id, entity }]));
  return {
    nodes,
    get(id) {
      if (!nodes.has(id)) nodes.set(id, {
        id, entity: undefined,
        unavailable: problems.has('entities') || problems.has('entities/' + id + '.json')
      });
      return nodes.get(id);
    }
  };
}

// A stored description is voiced by its key and displayed at the other endpoint.
function edgeBetween(relationship, start, end) {
  return {
    id: relationship.id, start, end,
    labels: [relationship.descriptions[end]?.trim() || '', relationship.descriptions[start]?.trim() || '']
  };
}

export function directRelationships(catalog, id, language) {
  const index = endpoints(catalog);
  const center = index.nodes.get(id)?.entity;
  if (!center) return { center, neighbors: [] };
  const neighbors = new Map();
  for (const relationship of catalog.relationships) {
    if (!relationship.entityIds.includes(id)) continue;
    const other = relationship.entityIds.find(endpoint => endpoint !== id);
    if (!neighbors.has(other)) neighbors.set(other, { ...index.get(other), relationships: [] });
    neighbors.get(other).relationships.push(edgeBetween(relationship, id, other));
  }
  const byName = new Intl.Collator(language);
  return { center, neighbors: [...neighbors.values()].sort((a, b) =>
    Number(!a.entity) - Number(!b.entity) ||
    byName.compare(a.entity?.name ?? '', b.entity?.name ?? '') || a.id.localeCompare(b.id, 'en')) };
}

// The input is the main-process catalog for one Codex, with ownership already resolved.
export function codexRelationshipGraph(catalog) {
  const index = endpoints(catalog);
  const connected = new Set();
  const edges = catalog.relationships.map(record => {
    const [start, end] = [...record.entityIds].sort();
    for (const id of [start, end]) {
      index.get(id);
      connected.add(id);
    }
    return edgeBetween(record, start, end);
  });
  const byId = (a, b) => a.id.localeCompare(b.id, 'en');
  const nodes = [...index.nodes.values()].sort(byId).map(item => ({ ...item, isolated: !connected.has(item.id) }));
  return { nodes, edges: edges.sort(byId) };
}

export function filterRelationshipGraph(graph, types, showIsolated) {
  const visible = new Set(graph.nodes.filter(({ entity, isolated }) =>
    entity && types.has(entity.type) && (showIsolated || !isolated)).map(({ id }) => id));
  const unresolved = new Set(graph.nodes.filter(({ entity }) => !entity).map(({ id }) => id));
  const edges = graph.edges.filter(({ start, end }) => {
    if (visible.has(start)) return visible.has(end) || unresolved.has(end);
    return unresolved.has(start) && visible.has(end) ||
      unresolved.has(start) && unresolved.has(end) && types.size === relationshipEntityTypes.length;
  });
  const connected = new Set(edges.flatMap(({ start, end }) => [start, end]));
  return {
    nodes: graph.nodes.filter(({ id }) => visible.has(id) || unresolved.has(id) && connected.has(id)),
    edges
  };
}
