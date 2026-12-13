import { cardRect, edgeEndpoints, graphBounds, layoutEdgePair, midpoint, overlapArea, rectFromCenter, shiftEdge } from './relationship-geometry.js';

const COMPACT_NODE_HEIGHT = 130;
const CARD_CLEARANCE = 6;
const NEIGHBOR_GAP = { x: 28, y: 26 };
const HUB_GAP = 24;
const MAX_RELAXATION_STEPS = 300;
const COLLISION_TOLERANCE = 0.01;
const FIT_PADDING = 16;
const MIN_FIT_ZOOM = 0.72;
const NARROW_VIEWPORT = 560;

function splitRings(items) {
  if (items.length <= 10) return [items];
  const compact = items.filter(item => item.h <= COMPACT_NODE_HEIGHT);
  const tall = items.filter(item => item.h > COMPACT_NODE_HEIGHT);
  const ordered = [...compact, ...tall];
  if (ordered.length <= 18) {
    const innerCount = Math.max(6, Math.ceil(ordered.length / 2));
    return [ordered.slice(0, innerCount), ordered.slice(innerCount)];
  }
  const innerCount = 9;
  const remaining = ordered.length - innerCount;
  if (ordered.length <= 21) return [ordered.slice(0, innerCount), ordered.slice(innerCount)];
  const midCount = Math.min(11, Math.ceil(remaining * 0.48));
  return [
    ordered.slice(0, innerCount),
    ordered.slice(innerCount, innerCount + midCount),
    ordered.slice(innerCount + midCount)
  ];
}

function ringAngles(rings, ringIndex, totalNeighbors, narrow) {
  const count = rings[ringIndex].length;
  if (totalNeighbors === 2) return narrow ? [-Math.PI / 2, Math.PI / 2] : [Math.PI, 0];
  if (totalNeighbors === 3) return [-3 * Math.PI / 4, -Math.PI / 4, Math.PI / 2];
  if (totalNeighbors === 4) return [-3 * Math.PI / 4, -Math.PI / 4, Math.PI / 4, 3 * Math.PI / 4];
  const baseStart = -3 * Math.PI / 4;
  const innerCount = rings[0].length;
  if (ringIndex === 1 && count <= innerCount) {
    // Aim ring-1 rays down the angular midpoints between ring-0 neighbors.
    return Array.from({ length: count }, (_, index) => {
      const slot = Math.floor((index * innerCount) / count);
      return baseStart + ((slot + 0.5) * 2 * Math.PI) / innerCount;
    });
  }
  const offset = [0, Math.PI / innerCount, Math.PI / (innerCount * 2)][ringIndex];
  return Array.from({ length: count }, (_, index) => baseStart + offset + (2 * Math.PI * index) / count);
}

function placePair(hub, neighbor, narrow) {
  if (narrow) {
    const labelsHeight = neighbor.labels.flat().reduce((total, label) => total + (label?.h ?? 0), 0);
    const gap = Math.max(68, labelsHeight + 40);
    neighbor.y = ((hub.h + neighbor.h) / 2 + gap) / 2;
    hub.y = -neighbor.y;
  } else {
    const widestLabel = Math.max(0, ...neighbor.labels.flat().map(label => label?.w ?? 0));
    const gap = Math.max(92, 2 * widestLabel + 52);
    neighbor.x = ((hub.w + neighbor.w) / 2 + gap) / 2;
    hub.x = -neighbor.x;
  }
}

function placeRings(hub, neighbors, narrow) {
  const rings = splitRings(neighbors);
  const aspect = narrow ? { x: 0.92, y: 1.06 } : { x: 1.24, y: 0.92 };
  let radius = Math.max(hub.w, hub.h) / 2;
  for (const [ringIndex, ring] of rings.entries()) {
    const angles = ringAngles(rings, ringIndex, neighbors.length, narrow);
    const circumference = ring.reduce((sum, item) =>
      sum + 0.65 * Math.hypot(item.w, Math.min(item.h, COMPACT_NODE_HEIGHT)) + 38, 0);
    const minimumRadius = ringIndex === 0 ? Math.max(radius + 138, neighbors.length <= 4 ? 205 : 235)
      : radius + 215;
    radius = Math.max(minimumRadius, circumference / (2 * Math.PI));
    ring.forEach((item, index) => {
      const tallOffset = item.h > COMPACT_NODE_HEIGHT ? (item.h - 70) * 0.55 : 0;
      item.ring = ringIndex;
      item.x = Math.cos(angles[index]) * (radius + tallOffset) * aspect.x;
      item.y = Math.sin(angles[index]) * (radius + tallOffset) * aspect.y;
    });
  }
}

function pushOut(item, amount) {
  const distance = Math.hypot(item.x, item.y) || 1;
  item.x += (item.x / distance) * amount;
  item.y += (item.y / distance) * amount;
}

function separateCards(hub, neighbors) {
  const hubRect = cardRect(hub, CARD_CLEARANCE);
  const innerLabels = neighbors.map(item => {
    const labels = item.labels.flat().filter(Boolean);
    if (item.ring !== 0 || !labels.length) return null;
    return {
      w: Math.max(...labels.map(label => label.w)),
      h: labels.reduce((sum, label) => sum + label.h + 8, -8)
    };
  });

  // Preserve the ring order and nudge only cards competing for space.
  for (let step = 0; step < MAX_RELAXATION_STEPS; step++) {
    let moved = false;
    for (const [index, item] of neighbors.entries()) {
      const ox = (hub.w + item.w) / 2 + HUB_GAP - Math.abs(item.x);
      const oy = (hub.h + item.h) / 2 + HUB_GAP - Math.abs(item.y);
      if (ox > 0 && oy > 0) {
        pushOut(item, Math.min(ox, oy) + 4);
        moved = true;
      }
      const labels = innerLabels[index];
      if (!labels) continue;
      const { start, end } = edgeEndpoints(hub, item);
      const middle = midpoint(start, end);
      const labelRect = rectFromCenter(middle.x, middle.y, labels.w, labels.h, 5);
      if (overlapArea(labelRect, hubRect) || overlapArea(labelRect, cardRect(item, CARD_CLEARANCE))) {
        pushOut(item, 14);
        moved = true;
      }
    }

    for (let i = 0; i < neighbors.length; i++) {
      const a = neighbors[i];
      for (let j = i + 1; j < neighbors.length; j++) {
        const b = neighbors[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = (a.w + b.w) / 2 + NEIGHBOR_GAP.x - Math.abs(dx);
        const oy = (a.h + b.h) / 2 + NEIGHBOR_GAP.y - Math.abs(dy);
        if (Math.min(ox, oy) <= COLLISION_TOLERANCE) continue;
        const shareA = a.x ** 2 + a.y ** 2 > b.x ** 2 + b.y ** 2 ? 0.72 : 0.28;
        const axis = ox < oy ? 'x' : 'y';
        const shift = axis === 'x' ? ox * (Math.sign(dx) || (i % 2 ? 1 : -1))
          : oy * (Math.sign(dy) || (j % 2 ? 1 : -1));
        a[axis] -= shift * shareA;
        b[axis] += shift * (1 - shareA);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function placeEdges(hub, neighbors, cards) {
  const cardRects = cards.map(card => cardRect(card, CARD_CLEARANCE));
  const labelRects = [];
  return [...neighbors].sort((a, b) => a.ring - b.ring).flatMap(item =>
    layoutEdgePair(hub, item, item.labels, cardRects, labelRects).map((edge, edgeIndex) =>
      ({ ...edge, neighborIndex: item.index, edgeIndex })));
}

// Dimensions and coordinates are unscaled CSS pixels. A null label retains its connector.
export function layoutRelationshipMap(hubSize, neighborSizes, viewport) {
  const narrow = viewport.w < NARROW_VIEWPORT;
  const hub = { ...hubSize, x: 0, y: 0 };
  const neighbors = neighborSizes.map((item, index) => ({ ...item, index, ring: 0, x: 0, y: 0 }));
  if (neighbors.length === 1) placePair(hub, neighbors[0], narrow);
  if (neighbors.length > 1) {
    placeRings(hub, neighbors, narrow);
    separateCards(hub, neighbors);
  }
  const cards = [hub, ...neighbors];
  const edges = placeEdges(hub, neighbors, cards);
  const { width, height, shift } = graphBounds(cards, edges);
  const rawFit = Math.min((viewport.w - FIT_PADDING) / width, (viewport.h - FIT_PADDING) / height);

  return {
    width, height, narrow,
    fitZoom: neighbors.length ? Math.max(MIN_FIT_ZOOM, Math.min(1, Number(rawFit.toFixed(2)))) : 1,
    hubAnchor: shift(hub),
    cards: cards.map(card => cardRect({ ...card, ...shift(card) })),
    edges: edges.map(edge => shiftEdge(edge, shift))
  };
}
