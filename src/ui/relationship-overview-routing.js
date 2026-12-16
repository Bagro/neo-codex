import { cardRect, edgeEndpoints, overlapArea, rectFromCenter } from './relationship-geometry.js';
import { overviewCorridors } from './relationship-overview-corridors.js';

export const cardClearance = 9;
const laneGap = 8;
const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const samePoint = (a, b) => a.x === b.x && a.y === b.y;
const segmentBox = (a, b) => ({
  left: Math.min(a.x, b.x), right: Math.max(a.x, b.x),
  top: Math.min(a.y, b.y), bottom: Math.max(a.y, b.y)
});

// Clip against the open rectangle. Travelling along its padded boundary is allowed.
export function crossesBox(a, b, box) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && (a.x <= box.left || a.x >= box.right) || !dy && (a.y <= box.top || a.y >= box.bottom)) return false;
  const x = dx ? (box.left - a.x) / dx : -Infinity;
  const xEnd = dx ? (box.right - a.x) / dx : Infinity;
  const y = dy ? (box.top - a.y) / dy : -Infinity;
  const yEnd = dy ? (box.bottom - a.y) / dy : Infinity;
  return Math.max(0, Math.min(x, xEnd), Math.min(y, yEnd)) <
    Math.min(1, Math.max(x, xEnd), Math.max(y, yEnd));
}

function intersects(a, b, { start: c, end: d }) {
  const turn = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

// Two axis-aligned segments drawn close enough and long enough to read as one connector.
function sharesLine(a, b, { start: c, end: d }) {
  return ['x', 'y'].some(axis => {
    const along = axis === 'x' ? 'y' : 'x';
    return a[axis] === b[axis] && c[axis] === d[axis] && Math.abs(a[axis] - c[axis]) < laneGap / 2 &&
      Math.min(Math.max(a[along], b[along]), Math.max(c[along], d[along])) -
      Math.max(Math.min(a[along], b[along]), Math.min(c[along], d[along])) > laneGap;
  });
}

function eachSegment(points, visit) {
  for (let i = 1; i < points.length; i++) {
    if (visit(points[i - 1], points[i])) return true;
  }
  return false;
}

function spatialIndex() {
  const buckets = new Map();
  const wide = [];
  const all = [];
  const keys = ({ left, top, right, bottom }, visit) => {
    const [x0, x1, y0, y1] = [left, right, top, bottom].map(n => Math.floor(n / 192));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 48) return false;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) visit(x + ':' + y);
    }
    return true;
  };
  return {
    add(item) {
      all.push(item);
      if (!keys(item, key => {
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(item);
      })) wide.push(item);
    },
    near(box) {
      const result = new Set(wide);
      return keys(box, key => {
        for (const item of buckets.get(key) ?? []) result.add(item);
      }) ? result : all;
    }
  };
}

function compact(points) {
  const result = [];
  for (const point of points) {
    const b = result.at(-1);
    const a = result.at(-2);
    if (b && samePoint(b, point)) continue;
    if (a && ((a.x === b.x && b.x === point.x && (b.y - a.y) * (point.y - b.y) >= 0) ||
      (a.y === b.y && b.y === point.y && (b.x - a.x) * (point.x - b.x) >= 0))) result.pop();
    result.push(point);
  }
  return result;
}

function shorten(points, clear) {
  if (points.length < 3) return points;
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    if (!clear(result.at(-1), points[i + 1])) result.push(points[i]);
  }
  result.push(points.at(-1));
  return result;
}

function ports(card, spread) {
  return directions.map(([dx, dy], side) => {
    const offset = spread * (dx ? card.h : card.w) * 0.4;
    const border = { x: card.x + dx * card.w / 2 + Math.abs(dy) * offset,
      y: card.y + dy * card.h / 2 + Math.abs(dx) * offset };
    return { side, border, outer: { x: border.x + dx * cardClearance, y: border.y + dy * cardClearance } };
  });
}

function edgeRoute(a, b, spread, cardIndex, lineIndex, detour) {
  const { start, end } = edgeEndpoints(a, b);
  const hits = (p, q, ignored) => {
    const found = [];
    for (const box of cardIndex.near(segmentBox(p, q))) {
      if (box.id !== ignored && crossesBox(p, q, box)) found.push(box);
    }
    return found;
  };
  const clear = (p, q, ignored) => {
    for (const box of cardIndex.near(segmentBox(p, q))) {
      if (box.id !== ignored && crossesBox(p, q, box)) return false;
    }
    return true;
  };
  if (!spread && !overlapArea(cardRect(a), cardRect(b)) &&
    !hits(start, end, a.id).some(box => box.id !== b.id)) return [start, end];

  const starts = ports(a, spread).filter(port => clear(port.border, port.outer, a.id));
  const ends = ports(b, spread).filter(port => clear(port.border, port.outer, b.id));
  const pairs = starts.flatMap(s => ends.map(e => ({ s, e, length: distance(s.outer, e.outer) })))
    .sort((a, b) => a.length - b.length);
  let best;
  let score = Infinity;
  const unrelated = line => line.a !== a.id && line.b !== a.id && line.a !== b.id && line.b !== b.id;
  const occupied = (p, q) => [...lineIndex.near(segmentBox(p, q))].some(line => unrelated(line) && sharesLine(p, q, line));
  function consider(s, e, middle) {
    if (eachSegment(middle, (p, q) => !clear(p, q))) return;
    const points = compact([s.border, ...middle, e.border]);
    let cost = (points.length - 2) * 22;
    eachSegment(points, (p, q) => { cost += distance(p, q); });
    if (cost >= score) return;
    eachSegment(points, (p, q) => {
      for (const line of lineIndex.near(segmentBox(p, q))) {
        if (!unrelated(line)) continue;
        if (intersects(p, q, line)) cost += 100;
        else if (sharesLine(p, q, line)) cost += 100;
      }
    });
    if (cost < score) {
      best = points;
      score = cost;
    }
  }
  for (const { s, e, length } of pairs) {
    if (length + cardClearance * 2 >= score) break;
    const p = s.outer;
    const q = e.outer;
    consider(s, e, [p, q]);
    consider(s, e, [p, { x: p.x, y: q.y }, q]);
    consider(s, e, [p, { x: q.x, y: p.y }, q]);
  }
  // Cards in a column or row can share an outside lane. Follow the outer edge
  // of intervening obstacles before searching all free corridors.
  for (const { s, e } of pairs) {
    if (s.side !== e.side) continue;
    const axis = s.side % 2 ? 'y' : 'x';
    const positive = s.side < 2;
    const limit = ['right', 'bottom', 'left', 'top'][s.side];
    const outside = positive ? Math.max : Math.min;
    const p = s.outer;
    const q = e.outer;
    let lane = outside(p[axis], q[axis]);
    for (let step = 0; step < 5; step++) {
      const first = { ...p, [axis]: lane };
      const last = { ...q, [axis]: lane };
      const blocked = hits(first, last);
      if (!blocked.length) {
        // Step further out while another connector already uses this lane.
        for (let track = 0; track < 4; track++) {
          const offset = lane + (positive ? laneGap : -laneGap) * track;
          const from = { ...p, [axis]: offset };
          const to = { ...q, [axis]: offset };
          consider(s, e, [p, from, to, q]);
          if (!occupied(from, to)) break;
        }
        break;
      }
      lane = outside(...blocked.map(box => box[limit]));
    }
  }
  if (best) return best;
  const points = detour(a, b, starts, ends);
  if (!points) return;
  // The corridor graph finds a clear path. Where a straight segment is also
  // clear, remove bends left by following the corridors from column to column.
  return shorten(points, (p, q) => {
    for (const box of cardIndex.near(segmentBox(p, q))) {
      if (crossesBox(p, q, box.id === a.id || box.id === b.id ? box.card : box)) return false;
    }
    return true;
  });
}

function labelPosition(size, card, points, edge, cardIndex, labelIndex, lineIndex, crowded) {
  const halfWidth = (card.w + size.w) / 2;
  const halfHeight = (card.h + size.h) / 2;
  const gap = ({ x, y }) => Math.hypot(Math.max(0, Math.abs(x - card.x) - halfWidth),
    Math.max(0, Math.abs(y - card.y) - halfHeight));
  const segments = [];
  let length = 0;
  eachSegment(points, (a, b) => {
    const span = distance(a, b);
    if (span) segments.push({ a, b, at: length, span });
    length += span;
  });
  let best;
  function consider(point, along, offset) {
    const rect = rectFromCenter(point.x, point.y, size.w, size.h, 2);
    let score = Math.abs(gap(point) - 10) + Math.abs(offset) * 0.55 + along * 0.025;
    for (const box of cardIndex.near(rect)) {
      score += overlapArea(rect, box.card) * 8;
    }
    if (gap(point) < 4) score += 60;
    for (const box of labelIndex.near(rect)) score += overlapArea(rect, box) * 2;
    for (const line of lineIndex.near(rect)) {
      if (line.id !== edge.id && crossesBox(line.start, line.end, rect)) score += 24;
    }
    if (!best || score < best.score) best = { point, score };
  }
  for (const { a, b, at, span } of segments) {
    const available = Math.min(span, length * 0.49 - at);
    if (available < 0) break;
    const dx = (b.x - a.x) / span;
    const dy = (b.y - a.y) / span;
    const flank = Math.abs(dy) * halfWidth + Math.abs(dx) * halfHeight + 10;
    for (const offset of [0, 16, -16, 34, -34, flank, -flank]) {
      const point = d => ({ x: a.x + dx * d - dy * offset, y: a.y + dy * d + dx * offset });
      if (best && Math.abs(offset) * 0.55 >= best.score) continue;
      for (const target of crowded ? [10, 26, 52, 104, 196] : [10, 26, 52]) {
        let low = 0;
        let high = available;
        if (gap(point(0)) >= target) high = 0;
        else if (gap(point(high)) >= target) {
          for (let i = 0; i < 10; i++) {
            const mid = (low + high) / 2;
            if (gap(point(mid)) < target) low = mid;
            else high = mid;
          }
        }
        consider(point(high), at + high, offset);
        if (high === available || best.score < 5 || best.score < target - 3) break;
      }
    }
    if (best?.score < 5) break;
  }
  const point = best?.point ?? { x: card.x + halfWidth + 10, y: card.y };
  return { ...size, ...point };
}

export function routeOverview(cards, edgeSizes, previous, moved) {
  const byId = new Map(cards.map(card => [card.id, card]));
  const cardIndex = spatialIndex();
  const lineIndex = spatialIndex();
  const labelIndex = spatialIndex();
  const obstacles = cards.map(card => ({ ...cardRect(card, cardClearance), card: cardRect(card), id: card.id }));
  obstacles.forEach(box => cardIndex.add(box));
  let corridors;
  function detour(a, b, starts, ends) {
    if (starts.length && ends.length) {
      corridors ??= overviewCorridors(obstacles);
      const points = corridors.betweenPorts(starts, ends);
      if (points) return compact(points);
    }
    // The usual ports can be blocked even though some of the actual card border
    // is reachable. Reduce only the two endpoint boxes to their real sizes.
    const first = cardRect(a);
    const last = cardRect(b);
    const boxes = obstacles.map(box => box.id === a.id ? first : box.id === b.id ? last : box);
    const points = overviewCorridors(boxes).betweenCards(first, last);
    if (points) return compact(points);
  }
  const groups = new Map();
  const degree = new Map();
  for (const edge of edgeSizes) {
    for (const id of [edge.start, edge.end]) degree.set(id, (degree.get(id) ?? 0) + 1);
    const key = edge.start + ':' + edge.end;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(edge);
  }
  const changed = new Set();
  const movedBox = moved && cardRect(byId.get(moved), cardClearance + 2);
  const routes = [];
  for (const group of groups.values()) {
    for (const [index, edge] of group.entries()) {
      const old = previous?.get(edge.id);
      const incident = edge.start === moved || edge.end === moved;
      const needsRoute = !old || old.blocked || incident || eachSegment(old.points, (a, b) => crossesBox(a, b, movedBox));
      const spread = group.length === 1 ? 0 : 2 * index / (group.length - 1) - 1;
      const a = byId.get(edge.start);
      const b = byId.get(edge.end);
      let points = needsRoute ? edgeRoute(a, b, spread, cardIndex, lineIndex, detour) : old.points;
      const blocked = !points;
      if (blocked) {
        const { start, end } = edgeEndpoints(a, b);
        points = [start, end];
      }
      if (needsRoute || old.labels.some(label => label &&
        overlapArea(movedBox, rectFromCenter(label.x, label.y, label.w, label.h)))) changed.add(edge.id);
      eachSegment(points, (start, end) => {
        lineIndex.add({ ...segmentBox(start, end), start, end, id: edge.id, a: edge.start, b: edge.end });
      });
      routes.push({ edge, points, old, blocked });
    }
  }
  const addLabel = label => { if (label) labelIndex.add(rectFromCenter(label.x, label.y, label.w, label.h, 2)); };
  for (const { edge, old } of routes) {
    if (!changed.has(edge.id)) old.labels.forEach(addLabel);
  }
  return routes.map(({ edge, points, old, blocked }) => {
    if (!changed.has(edge.id)) return old;
    const labels = edge.labels.map((size, i) => {
      if (!size) return null;
      const endpoint = i ? edge.end : edge.start;
      const label = labelPosition(size, byId.get(endpoint), i ? points.toReversed() : points,
        edge, cardIndex, labelIndex, lineIndex, degree.get(endpoint) > 10);
      addLabel(label);
      return label;
    });
    return { id: edge.id, points, start: points[0], end: points.at(-1), labels, blocked };
  });
}
