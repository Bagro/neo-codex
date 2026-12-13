const LABEL_CLEARANCE = 3;
const END_FRACTIONS = [0.24, 0.18, 0.31, 0.12, 0.38, 0.44];
const LABEL_OFFSETS = [0, 14, -14, 28, -28, 48, -48, 70, -70];

function borderPoint(cx, cy, w, h, tx, ty) {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = 1 / Math.max(Math.abs(dx) / (w / 2), Math.abs(dy) / (h / 2));
  return { x: cx + dx * s, y: cy + dy * s };
}

export function rectFromCenter(cx, cy, w, h, pad = 0) {
  return {
    left: cx - w / 2 - pad,
    top: cy - h / 2 - pad,
    right: cx + w / 2 + pad,
    bottom: cy + h / 2 + pad
  };
}

export function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (w <= 0) return 0;
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return h > 0 ? w * h : 0;
}

export function cardRect(card, pad = 0) {
  return rectFromCenter(card.x, card.y, card.w, card.h, pad);
}

export function edgeEndpoints(hub, item) {
  return {
    start: borderPoint(hub.x, hub.y, hub.w, hub.h, item.x, item.y),
    end: borderPoint(item.x, item.y, item.w, item.h, hub.x, hub.y)
  };
}

export function midpoint(start, end) {
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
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
      if (cardHit === 0 && labelHit === 0) break;
    }
    if (best.score < 5) break;
  }
  labelRects.push(best.rect);
  return { x: best.x, y: best.y, w: label.w, h: label.h };
}

// Each entry has a label measurement at each endpoint, in start/end order.
export function layoutEdgePair(a, b, pairs, cardRects, labelRects) {
  const { start, end } = edgeEndpoints(a, b);
  const middle = midpoint(start, end);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  const normal = { x: -dy / length, y: dx / length };
  const spread = Math.max(32, ...pairs.flat().map(label => (label?.h ?? 0) + 12));

  return pairs.map((pair, index) => {
    const bend = (index - (pairs.length - 1) / 2) * spread * 2;
    const control = pairs.length > 1 ? { x: middle.x + normal.x * bend, y: middle.y + normal.y * bend } : null;
    const pointAt = fraction => {
      const curve = 2 * (1 - fraction) * fraction * bend;
      return { x: start.x + dx * fraction + normal.x * curve,
        y: start.y + dy * fraction + normal.y * curve };
    };
    const labels = pair.map((size, endpoint) => {
      if (!size) return null;
      const fractions = endpoint === 0 ? END_FRACTIONS : END_FRACTIONS.map(fraction => 1 - fraction);
      return placeLabel(size, pointAt, normal, fractions, LABEL_OFFSETS, cardRects, labelRects);
    });
    return { start, end, control, labels };
  });
}

export function graphBounds(cards, edges, margin = 36) {
  if (!cards.length) return { width: 0, height: 0, shift: point => point };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const bends = edges.filter(edge => edge.control).flatMap(({ start, control, end }) =>
    ['x', 'y'].map(axis => {
      const divisor = start[axis] - 2 * control[axis] + end[axis];
      const t = divisor ? Math.max(0, Math.min(1, (start[axis] - control[axis]) / divisor)) : 0;
      const coordinate = key => (1 - t) ** 2 * start[key] + 2 * t * (1 - t) * control[key] + t ** 2 * end[key];
      return { x: coordinate('x'), y: coordinate('y'), w: 0, h: 0 };
    }));
  for (const box of [...cards, ...bends, ...edges.flatMap(edge => edge.labels).filter(Boolean)]) {
    const { left, top, right, bottom } = cardRect(box);
    minX = Math.min(minX, left);
    minY = Math.min(minY, top);
    maxX = Math.max(maxX, right);
    maxY = Math.max(maxY, bottom);
  }
  return {
    shift: ({ x, y }) => ({ x: x - minX + margin, y: y - minY + margin }),
    width: Math.ceil(maxX - minX + 2 * margin),
    height: Math.ceil(maxY - minY + 2 * margin)
  };
}

export function shiftEdge({ start, end, control, labels, ...fields }, shift) {
  return { ...fields, start: shift(start), end: shift(end), control: control && shift(control),
    labels: labels.map(label => label && { ...label, ...shift(label) }) };
}
