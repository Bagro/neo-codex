import { cardRect, overlapArea, rectFromCenter } from './relationship-geometry.js';
import { routeOverview } from './relationship-overview-routing.js';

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

// Compare normalized ranks across layers. Same-layer neighbors get a smaller
// pull so connectors within a column can use shorter outside lanes.
function sweep(layers, adjacency) {
  const ranks = new Map();
  function record(layer, depth) {
    layer.forEach((id, rank) => ranks.set(id, { depth, rank: (rank + 0.5) / layer.length }));
  }
  layers.forEach(record);
  for (const order of [layers, layers.toReversed(), layers, layers.toReversed()]) {
    for (const layer of order) {
      const depth = ranks.get(layer[0]).depth;
      const scores = new Map(layer.map(id => {
        let total = ranks.get(id).rank;
        let weight = 1;
        for (const neighbor of adjacency.get(id)) {
          const other = ranks.get(neighbor);
          const influence = other.depth === depth ? 1.5 : 2;
          total += other.rank * influence;
          weight += influence;
        }
        return [id, total / weight];
      }));
      layer.sort((a, b) => scores.get(a) - scores.get(b));
      record(layer, depth);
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
  const folded = columns.length > MAX_COLUMNS;
  const stride = folded ? Math.max(...columns.map(column => column.w)) + COLUMN_GAP : 0;
  // Fold deep components into alternating bands so long chains do not form one wide strip.
  for (let i = 0; i < columns.length; i += MAX_COLUMNS) {
    const band = columns.slice(i, i + MAX_COLUMNS);
    const height = Math.max(...band.map(column => column.h));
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

// Visit boxes from the top so that one pass finds the first free slot below. Each box is tested
// once, which bounds the work, and whole-unit tops keep fractional positions from rounding back.
function moveBelow(card, boxes) {
  const { left, right } = cardRect(card);
  let top = card.y - card.h / 2;
  for (const box of boxes.toSorted((a, b) => a.top - b.top)) {
    if (box.right > left && box.left < right && box.bottom > top && box.top < top + card.h) {
      top = Math.ceil(box.bottom);
    }
  }
  card.y = top + card.h / 2;
}

// Input order is stable (the projection sorts node and edge IDs). Sizes are unscaled CSS pixels.
function placeOverviewCards(nodeSizes, edgeSizes, positions = {}) {
  const sizes = new Map(nodeSizes.map(card => [card.id, card]));
  const adjacency = new Map(nodeSizes.map(({ id }) => [id, new Set()]));
  for (const { start, end } of edgeSizes) {
    adjacency.get(start).add(end);
    adjacency.get(end).add(start);
  }

  const roots = [...sizes.keys()].sort((a, b) => adjacency.get(b).size - adjacency.get(a).size);
  const remaining = new Set(roots);
  const components = [];
  for (const root of roots) {
    if (!remaining.has(root)) continue;
    const layers = layersFrom(root, adjacency, remaining);
    sweep(layers, adjacency);
    const cards = placeLayers(layers, sizes);
    const bounds = overviewBounds(cards, []);
    components.push({ cards, ...bounds });
  }

  if (!components.length) return [];
  const maxWidth = Math.max(...components.map(component => component.width));
  const area = components.reduce((sum, { width, height }) =>
    sum + (width + COMPONENT_GAP) * (height + COMPONENT_GAP), 0);
  const shelfWidth = Math.max(maxWidth, Math.sqrt(area * 1.4));
  const cards = [];
  let left = 0;
  let top = 0;
  let rowHeight = 0;
  for (const component of components) {
    if (left && left + component.width > shelfWidth) {
      left = 0;
      top += rowHeight + COMPONENT_GAP;
      rowHeight = 0;
    }
    for (const card of component.cards) {
      cards.push({ ...card, x: card.x + left - component.left, y: card.y + top - component.top });
    }
    rowHeight = Math.max(rowHeight, component.height);
    left += component.width + COMPONENT_GAP;
  }

  const fixed = [];
  for (const card of cards) {
    if (!Object.hasOwn(positions, card.id)) continue;
    const { x, y } = positions[card.id];
    card.x = x;
    card.y = y;
    fixed.push(cardRect(card, 14));
  }
  if (!fixed.length) return cards;

  // Keep the nominal automatic slots except where manual positions occupy them.
  const occupied = [...fixed];
  const displaced = [];
  for (const card of cards) {
    if (Object.hasOwn(positions, card.id)) continue;
    const rect = cardRect(card);
    if (fixed.some(box => overlapArea(box, rect))) displaced.push(card);
    else occupied.push(cardRect(card, 14));
  }
  for (const card of displaced) {
    moveBelow(card, occupied);
    occupied.push(cardRect(card, 14));
  }
  return cards;
}

export function overviewBounds(cards, edges) {
  if (!cards.length) return { left: 0, top: 0, width: 0, height: 0 };
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  function include(box) {
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.right);
    bottom = Math.max(bottom, box.bottom);
  }
  for (const card of cards) include(cardRect(card));
  for (const { points, labels } of edges) {
    for (const { x, y } of points) include({ left: x, right: x, top: y, bottom: y });
    for (const label of labels) {
      if (label) include(rectFromCenter(label.x, label.y, label.w, label.h));
    }
  }
  return { left: left - 30, top: top - 30, width: right - left + 60, height: bottom - top + 60 };
}

export function layoutRelationshipOverview(nodeSizes, edgeSizes, positions = {}) {
  const cards = placeOverviewCards(nodeSizes, edgeSizes, positions);
  const edges = routeOverview(cards, edgeSizes);
  return { cards, edges, ...overviewBounds(cards, edges) };
}
