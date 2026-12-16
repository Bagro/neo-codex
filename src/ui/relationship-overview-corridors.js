// Rectangles have open interiors. A route may use a padded boundary, including the
// line between two boxes that leave exactly the required clearance.
function freeSpans(boxes) {
  const spans = [];
  let bottom = -Infinity;
  for (const box of boxes) {
    if (box.top >= bottom) spans.push({ top: bottom, bottom: box.top });
    bottom = Math.max(bottom, box.bottom);
  }
  spans.push({ top: bottom, bottom: Infinity });
  return spans;
}

const contains = ({ top, bottom }, y) => top <= y && y <= bottom;
const clamp = (y, { top, bottom }) => Math.max(top, Math.min(bottom, y));

export function overviewCorridors(boxes) {
  // The free vertical spans can change only at a box's left or right side. Keep
  // the spans on those columns and join them wherever the intervening strip is
  // clear. This includes turns away from the destination and enclosed pockets.
  const byTop = boxes.toSorted((a, b) => a.top - b.top);
  const coordinates = [...new Set(boxes.flatMap(box => [box.left, box.right]))].sort((a, b) => a - b);
  const columns = [];
  for (const x of coordinates) {
    const spans = freeSpans(byTop.filter(box => box.left < x && x < box.right))
      .map(span => ({ ...span, x, links: [] }));
    const previous = columns.at(-1);
    if (previous) {
      const gates = freeSpans(byTop.filter(box => box.left < x && previous.x < box.right));
      let left = 0;
      let right = 0;
      for (const gate of gates) {
        while (previous.spans[left].bottom < gate.bottom) left++;
        while (spans[right].bottom < gate.bottom) right++;
        const from = previous.spans[left];
        const to = spans[right];
        from.links.push({ to, gate });
        to.links.push({ to: from, gate });
        gate.from = from;
        gate.to = to;
      }
      previous.gates = gates;
    }
    columns.push({ x, spans });
  }

  function attach({ border, outer }) {
    const column = columns.findIndex(({ x }) => x >= outer.x);
    if (columns[column]?.x === outer.x) {
      const span = columns[column].spans.find(span => contains(span, outer.y));
      return span ? [{ span, points: [border, outer] }] : [];
    }
    const gate = columns[column - 1]?.gates?.find(span => contains(span, outer.y));
    if (!gate) return [];
    return [gate.from, gate.to].map(span => ({ span, points: [border, outer, { x: span.x, y: outer.y }] }));
  }

  function perimeter(box) {
    const ports = [];
    const center = (box.top + box.bottom) / 2;
    for (const { x, spans } of columns) {
      if (x < box.left || x > box.right) continue;
      for (const span of spans) {
        if (x === box.left || x === box.right) {
          const top = Math.max(span.top, box.top);
          const bottom = Math.min(span.bottom, box.bottom);
          if (top <= bottom) ports.push({ span, points: [{ x, y: clamp(center, { top, bottom }) }] });
        } else {
          for (const y of [box.top, box.bottom]) {
            if (contains(span, y)) ports.push({ span, points: [{ x, y }] });
          }
        }
      }
    }
    return ports;
  }

  function connect(starts, ends) {
    if (!starts.length || !ends.length) return;
    const targets = new Map(ends.toReversed().map(port => [port.span, port]));
    const visited = new Map();
    const queue = [];
    for (const port of starts) {
      if (visited.has(port.span)) continue;
      visited.set(port.span, port);
      queue.push(port.span);
    }
    for (let i = 0; i < queue.length; i++) {
      let span = queue[i];
      const target = targets.get(span);
      if (target) {
        const points = target.points.toReversed();
        let step = visited.get(span);
        while (step.gate) {
          const y = clamp(points.at(-1).y, step.gate);
          points.push({ x: span.x, y }, { x: step.from.x, y });
          span = step.from;
          step = visited.get(span);
        }
        return points.concat(step.points.toReversed()).reverse();
      }
      for (const { to, gate } of span.links) {
        if (visited.has(to)) continue;
        visited.set(to, { from: span, gate });
        queue.push(to);
      }
    }
  }

  return {
    betweenPorts: (starts, ends) => connect(starts.flatMap(attach), ends.flatMap(attach)),
    betweenCards: (first, last) => connect(perimeter(first), perimeter(last))
  };
}
