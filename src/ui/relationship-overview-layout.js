import { cardRect, graphBounds, layoutEdgePair, shiftEdge } from './relationship-geometry.js';

const COLUMN_GAP = 260;
const ROW_GAP = 68;
const COMPONENT_GAP = 54;
const MAX_COLUMNS = 8;

function layersFrom(root, adjacency, remaining) {
  const layers = [[root]];
  remaining.delete(root);
  for (let depth = 0; depth < layers.length; depth++) {
    const next = [];
    for (const id of layers[depth]) {
      for (const neighbor of adjacency.get(id)) {
        if (remaining.delete(neighbor)) next.push(neighbor);
      }
    }
    if (next.length) layers.push(next);
  }
  return layers;
}

// Order each layer by the average position of its neighbors in the adjacent layer.
function sweep(layers, adjacency) {
  const orders = [layers, layers.toReversed()];
  for (const order of orders) {
    for (let i = 1; i < order.length; i++) {
      const previous = new Map(order[i - 1].map((id, rank) => [id, rank]));
      const ranks = new Map(order[i].map((id, index) => {
        const adjacent = [...adjacency.get(id)].filter(neighbor => previous.has(neighbor));
        const score = adjacent.length ? adjacent.reduce((sum, neighbor) => sum + previous.get(neighbor), 0) /
          adjacent.length : index;
        return [id, score];
      }));
      order[i].sort((a, b) => ranks.get(a) - ranks.get(b));
    }
  }
}

function placeLayers(layers, sizes) {
  const columns = layers.map(layer => {
    const cards = layer.map(id => sizes.get(id));
    return {
      cards, w: Math.max(...cards.map(card => card.w)),
      h: cards.reduce((sum, card) => sum + card.h + ROW_GAP, -ROW_GAP)
    };
  });
  const result = [];
  let top = 0;
  // Fold deep components into alternating bands so long chains do not form one wide strip.
  for (let i = 0; i < columns.length; i += MAX_COLUMNS) {
    const band = columns.slice(i, i + MAX_COLUMNS);
    const height = Math.max(...band.map(column => column.h));
    const folded = columns.length > MAX_COLUMNS;
    const stride = folded ? Math.max(...columns.map(column => column.w)) + COLUMN_GAP : 0;
    let left = 0;
    band.forEach(({ cards, w, h }, index) => {
      const reversed = (i / MAX_COLUMNS) % 2 === 1;
      const x = folded ? (reversed ? MAX_COLUMNS - 1 - index : index) * stride + stride / 2 : left + w / 2;
      let y = top + (height - h) / 2;
      for (const card of cards) {
        result.push({ ...card, x, y: y + card.h / 2 });
        y += card.h + ROW_GAP;
      }
      left += w + COLUMN_GAP;
    });
    top += height + 144;
  }
  return result;
}

function layoutComponent(layers, adjacency, sizes, outgoing) {
  sweep(layers, adjacency);
  const cards = placeLayers(layers, sizes);
  const byId = new Map(cards.map(card => [card.id, card]));
  const obstacles = cards.map(card => cardRect(card, 6));
  const labels = [];
  const edges = [];
  for (const card of cards) {
    for (const [end, group] of outgoing.get(card.id)) {
      const placed = layoutEdgePair(card, byId.get(end), group.map(edge => edge.labels), obstacles, labels);
      edges.push(...placed.map((edge, index) => ({ ...edge, id: group[index].id })));
    }
  }
  const bounds = graphBounds(cards, edges, 10);
  return { cards, edges, ...bounds };
}

// Input order is stable (the projection sorts node and edge IDs). Sizes are unscaled CSS pixels.
export function layoutRelationshipOverview(nodeSizes, edgeSizes) {
  const sizes = new Map(nodeSizes.map(card => [card.id, card]));
  const adjacency = new Map(nodeSizes.map(({ id }) => [id, new Set()]));
  const outgoing = new Map(nodeSizes.map(({ id }) => [id, new Map()]));
  for (const edge of edgeSizes) {
    const { start, end } = edge;
    adjacency.get(start).add(end);
    adjacency.get(end).add(start);
    const groups = outgoing.get(start);
    if (!groups.has(end)) groups.set(end, []);
    groups.get(end).push(edge);
  }

  const roots = [...sizes.keys()].sort((a, b) => adjacency.get(b).size - adjacency.get(a).size);
  const remaining = new Set(roots);
  const components = [];
  for (const root of roots) {
    if (!remaining.has(root)) continue;
    const layers = layersFrom(root, adjacency, remaining);
    components.push(layoutComponent(layers, adjacency, sizes, outgoing));
  }

  if (!components.length) return { cards: [], edges: [], width: 0, height: 0 };
  const maxWidth = Math.max(...components.map(component => component.width));
  const area = components.reduce((sum, { width, height }) =>
    sum + (width + COMPONENT_GAP) * (height + COMPONENT_GAP), 0);
  const shelfWidth = Math.max(maxWidth, Math.sqrt(area * 1.4));
  const cards = [];
  const edges = [];
  const margin = 30;
  let left = 0;
  let top = 0;
  let rowHeight = 0;
  let width = 0;
  for (const component of components) {
    if (left && left + component.width > shelfWidth) {
      left = 0;
      top += rowHeight + COMPONENT_GAP;
      rowHeight = 0;
    }
    const shift = point => {
      const { x, y } = component.shift(point);
      return { x: x + left + margin, y: y + top + margin };
    };
    cards.push(...component.cards.map(card => ({ id: card.id, ...cardRect({ ...card, ...shift(card) }) })));
    edges.push(...component.edges.map(edge => shiftEdge(edge, shift)));
    width = Math.max(width, left + component.width);
    rowHeight = Math.max(rowHeight, component.height);
    left += component.width + COMPONENT_GAP;
  }
  return { cards, edges, width: width + margin * 2, height: top + rowHeight + margin * 2 };
}
