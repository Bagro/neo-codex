const COMPACT_NODE_HEIGHT = 130;
const CARD_CLEARANCE = 6;
const LABEL_CLEARANCE = 3;
const NEIGHBOR_GAP = { x: 28, y: 26 };
const HUB_GAP = 24;
const MIN_PARALLEL_SPREAD = 32;
const MAX_RELAXATION_STEPS = 300;
const COLLISION_TOLERANCE = 0.01;
const SCENE_MARGIN = 36;
const FIT_PADDING = 16;
const MIN_FIT_ZOOM = 0.72;
const NARROW_VIEWPORT = 560;
const INNER_LABEL_FRACTIONS = [0.5, 0.58, 0.42, 0.66, 0.34, 0.74, 0.26, 0.82];
const OUTER_LABEL_FRACTIONS = [0.72, 0.64, 0.78, 0.56, 0.84, 0.48, 0.38, 0.28];
const PARALLEL_LABEL_OFFSETS = [0, 14, -14];
const SINGLE_LABEL_OFFSETS = [...PARALLEL_LABEL_OFFSETS, 28, -28];

function borderPoint(cx, cy, w, h, tx, ty) {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = 1 / Math.max(Math.abs(dx) / (w / 2), Math.abs(dy) / (h / 2));
  return { x: cx + dx * s, y: cy + dy * s };
}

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

function rectFromCenter(cx, cy, w, h, pad = 0) {
  return {
    left: cx - w / 2 - pad,
    top: cy - h / 2 - pad,
    right: cx + w / 2 + pad,
    bottom: cy + h / 2 + pad
  };
}

function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (w <= 0) return 0;
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return h > 0 ? w * h : 0;
}

function placePair(hub, neighbor, narrow) {
  if (narrow) {
    const labelsHeight = neighbor.labels.reduce((total, label) => total + (label?.h ?? 0), 0);
    const gap = Math.max(68, labelsHeight + 40);
    neighbor.y = ((hub.h + neighbor.h) / 2 + gap) / 2;
    hub.y = -neighbor.y;
  } else {
    const widestLabel = Math.max(0, ...neighbor.labels.map(label => label?.w ?? 0));
    const gap = Math.max(92, widestLabel + 52);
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

function cardRect(card, pad = 0) {
  return rectFromCenter(card.x, card.y, card.w, card.h, pad);
}

function edgeEndpoints(hub, item) {
  return {
    start: borderPoint(hub.x, hub.y, hub.w, hub.h, item.x, item.y),
    end: borderPoint(item.x, item.y, item.w, item.h, hub.x, hub.y)
  };
}

function midpoint(start, end) {
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}

function pushOut(item, amount) {
  const distance = Math.hypot(item.x, item.y) || 1;
  item.x += (item.x / distance) * amount;
  item.y += (item.y / distance) * amount;
}

function separateCards(hub, neighbors) {
  const hubRect = cardRect(hub, CARD_CLEARANCE);
  const innerLabels = neighbors.map(item => {
    const labels = item.labels.filter(Boolean);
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

function placeLabel(label, pointAt, normal, fractions, offsets, cardRects, labelRects) {
  let best;
  for (const offset of offsets) {
    for (const [index, fraction] of fractions.entries()) {
      const point = pointAt(fraction);
      const x = point.x + normal.x * offset;
      const y = point.y + normal.y * offset;
      const rect = rectFromCenter(x, y, label.w, label.h, LABEL_CLEARANCE);
      let cardHit = 0;
      for (const card of cardRects) cardHit += overlapArea(rect, card);
      let labelHit = 0;
      for (const other of labelRects) labelHit += overlapArea(rect, other);
      const score = cardHit * 20 + labelHit * 10 + index * 0.5 + (offset === 0 ? 0 : 12);
      if (!best || score < best.score) best = { x, y, rect, score };
      if (offset === 0 && cardHit === 0 && labelHit === 0) break;
    }
    if (best.score < 5) break;
  }
  labelRects.push(best.rect);
  return { x: best.x, y: best.y, w: label.w, h: label.h };
}

function placeEdges(hub, neighbors, cards) {
  const cardRects = cards.map(card => cardRect(card, CARD_CLEARANCE));
  const labelRects = [];
  const edges = [];
  for (const item of [...neighbors].sort((a, b) => a.ring - b.ring)) {
    const { start, end } = edgeEndpoints(hub, item);
    const middle = midpoint(start, end);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy) || 1;
    const normal = { x: -dy / length, y: dx / length };
    const parallel = item.labels.length > 1;
    const spread = Math.max(MIN_PARALLEL_SPREAD, ...item.labels.map(label => (label?.h ?? 0) + 12));
    const fractions = item.ring === 0 ? INNER_LABEL_FRACTIONS : OUTER_LABEL_FRACTIONS;
    const offsets = parallel ? PARALLEL_LABEL_OFFSETS : SINGLE_LABEL_OFFSETS;

    item.labels.forEach((size, edgeIndex) => {
      const bend = (edgeIndex - (item.labels.length - 1) / 2) * spread * 2;
      const control = parallel ? { x: middle.x + normal.x * bend, y: middle.y + normal.y * bend } : null;
      const pointAt = fraction => {
        const curve = 2 * (1 - fraction) * fraction * bend;
        return { x: start.x + dx * fraction + normal.x * curve,
          y: start.y + dy * fraction + normal.y * curve };
      };
      const label = size ? placeLabel(size, pointAt, normal, fractions, offsets, cardRects, labelRects) : null;
      edges.push({ neighborIndex: item.index, edgeIndex, start, end, control, label });
    });
  }
  return edges;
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
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const box of [...cards, ...edges.map(edge => edge.label).filter(Boolean)]) {
    const { left, top, right, bottom } = cardRect(box);
    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, right);
    maxY = Math.max(maxY, bottom);
  }
  const shift = ({ x, y }) => ({ x: x - minX + SCENE_MARGIN, y: y - minY + SCENE_MARGIN });
  const width = Math.ceil(maxX - minX + 2 * SCENE_MARGIN);
  const height = Math.ceil(maxY - minY + 2 * SCENE_MARGIN);
  const rawFit = Math.min((viewport.w - FIT_PADDING) / width, (viewport.h - FIT_PADDING) / height);

  return {
    width, height, narrow,
    fitZoom: neighbors.length ? Math.max(MIN_FIT_ZOOM, Math.min(1, Number(rawFit.toFixed(2)))) : 1,
    hubAnchor: shift(hub),
    cards: cards.map(card => cardRect({ ...card, ...shift(card) })),
    edges: edges.map(({ start, end, control, label, ...indices }) => ({
      ...indices, start: shift(start), end: shift(end), control: control && shift(control),
      label: label && { ...label, ...shift(label) }
    }))
  };
}
