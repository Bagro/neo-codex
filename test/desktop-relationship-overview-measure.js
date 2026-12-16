export async function measureRelationshipOverview(evaluate) {
  const results = await evaluate(`(async () => {
    const { createRelationshipOverview } = await import('codex://app/workspace-relationship-overview.js');
    const routing = await import('codex://app/relationship-overview-routing.js').catch(() => null);
    const { layoutRelationshipOverview } = await import('codex://app/relationship-overview-layout.js');
    const { relationshipEntityTypes: types } = await import('codex://app/relationship-graph.js');
    const labels = await (await fetch('codex://app/locales/en.json')).json();
    const t = (key, values = {}) => labels[key].replace(/\\{(\\w+)\\}/g, (_, field) => values[field]);
    const node = (tag, text, className) => {
      const element = document.createElement(tag);
      element.textContent = text;
      if (className) element.className = className;
      return element;
    };
    const button = (text, action, className) => {
      const element = node('button', text, className);
      element.addEventListener('click', action);
      return element;
    };
    const collides = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;
    const pairs = boxes => boxes.reduce((sum, a, i) => sum + boxes.slice(i + 1).filter(b => collides(a, b)).length, 0);
    const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const intersects = ([a, b], [c, d]) => cross(a, b, c) * cross(a, b, d) < 0 &&
      cross(c, d, a) * cross(c, d, b) < 0;
    const through = (segment, box) => {
      const corners = [{ x: box.left, y: box.top }, { x: box.right, y: box.top },
        { x: box.right, y: box.bottom }, { x: box.left, y: box.bottom }];
      return segment.some(p => p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom) ||
        corners.some((point, i) => intersects(segment, [point, corners[(i + 1) % 4]]));
    };
    // Two segments on one line for more than 20 px read as a single connector.
    const shares = ([a, b], [c, d]) => {
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (!length || Math.abs(cross(a, b, c)) / length > 0.5 || Math.abs(cross(a, b, d)) / length > 0.5) return false;
      const at = p => ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length;
      return Math.min(length, Math.max(at(c), at(d))) - Math.max(0, Math.min(at(c), at(d))) > 20;
    };
    function routeMetrics(host, cards, labels, relationships) {
      const svg = host.querySelector('svg.relationship-map-lines');
      const origin = svg.getBoundingClientRect();
      const space = svg.viewBox.baseVal;
      const bounds = element => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return { left: left - origin.left + space.x, right: right - origin.left + space.x,
          top: top - origin.top + space.y, bottom: bottom - origin.top + space.y };
      };
      const endpoints = new Map(relationships.map(edge => [edge.id, edge.entityIds]));
      const routes = [...svg.querySelectorAll('path')].map(path => {
        const id = path.dataset.relationshipId;
        const d = path.getAttribute('d');
        const coordinates = d.match(/-?\\d+(?:\\.\\d+)?/g).map(Number);
        const length = path.getTotalLength();
        const points = d.includes('Q') ? Array.from({ length: 17 }, (_, i) => path.getPointAtLength(length * i / 16))
          : coordinates.filter((_, i) => i % 2 === 0).map((x, i) => ({ x, y: coordinates[2 * i + 1] }));
        return { id, endpoints: endpoints.get(id), segments: points.slice(1).map((point, i) => [points[i], point]) };
      });
      const boxes = cards.map(card => [card.dataset.entityId, bounds(card)]);
      const labelBounds = labels.map(label => [label.dataset.relationshipId, bounds(label)]);
      let crossings = 0;
      let sharedPairs = 0;
      let edgeCardPairs = 0;
      let edgeLabelPairs = 0;
      for (const [i, route] of routes.entries()) {
        for (const other of routes.slice(i + 1)) {
          if (route.endpoints.some(id => other.endpoints.includes(id))) continue;
          if (route.segments.some(segment => other.segments.some(otherSegment => intersects(segment, otherSegment)))) crossings++;
          if (route.segments.some(segment => other.segments.some(otherSegment => shares(segment, otherSegment)))) sharedPairs++;
        }
        edgeCardPairs += boxes.filter(([id, box]) => !route.endpoints.includes(id) &&
          route.segments.some(segment => through(segment, box))).length;
        edgeLabelPairs += labelBounds.filter(([id, box]) => id !== route.id &&
          route.segments.some(segment => through(segment, box))).length;
      }
      return { crossings, sharedPairs, edgeCardPairs, edgeLabelPairs };
    }
    const results = [];
    for (const [count, groupSize, density] of [[30, 11, 1], [100, 24, 2], [300, 41, 3], [100, 92, 0]]) {
      const entities = Array.from({ length: count }, (_, i) => ({
        id: 'node-' + String(i).padStart(3, '0'), aliases: [], type: types[i % types.length], bookIds: [],
        name: i % 23 === 7 ? 'Å'.repeat(360) : 'Entry ' + (i + 1) +
          (i % 5 === 0 ? ' at the eastern edge of the old trading district' : '')
      }));
      const relationships = [];
      const connect = (a, b) => {
        if (a === b) return;
        const id = 'edge-' + String(relationships.length).padStart(4, '0');
        const index = relationships.length;
        const start = entities[a].id;
        const end = entities[b].id;
        relationships.push({ id, entityIds: [start, end], descriptions: {
          [start]: index % 8 === 0 ? 'Reconstructed the route using the coastal survey. '.repeat(9).trim()
            : index % 7 === 0 ? '' : 'Travelled with',
          [end]: index % 3 === 0 ? 'Shared the crossing on the return expedition' : index % 3 === 1 ? 'Guide' : ''
        } });
      };
      for (let first = 0; first < count; first += groupSize) {
        const last = Math.min(count, first + groupSize) - 1;
        for (let i = first + 1; i < last; i++) {
          connect(density === 0 ? first : first + Math.floor((i - first - 1) / 2), i);
          if (density >= 2 && i % 2 === 0) connect(i - 1, i);
          if (density >= 3 && i > first + 4) connect(first + (i * 13 + 7) % (i - first), i);
          if (i % 13 === 1) connect(i - 1, i);
        }
      }
      const catalog = { entities, relationships, problems: [] };
      const host = node('div', '', 'codex-panel');
      Object.assign(host.style, { position: 'fixed', inset: '0' });
      document.body.append(host);
      const durations = [];
      let measurement;
      for (let trial = 0; trial < 13; trial++) {
        const start = performance.now();
        const overview = createRelationshipOverview({ node, button, t, lang: () => 'en',
          foldText: value => value.toLowerCase(), persist() {}, pick() {},
          preferences: { types, descriptions: true, showIsolated: true } });
        overview.draw(host, catalog, false);
        const viewport = host.querySelector('.relationship-map-viewport');
        const scene = host.querySelector('.relationship-map-scene');
        const cards = [...host.querySelectorAll('.relationship-map-card')];
        const labels = [...host.querySelectorAll('.relationship-map-edge-label')];
        // Read rendered boxes before stopping the timer, as the real layout needs the browser's measurements.
        for (const el of [...cards, ...labels]) el.getBoundingClientRect();
        const elapsed = performance.now() - start;
        if (trial >= 3) durations.push(elapsed);
        if (trial === 12) {
          const fit = Number(scene.style.zoom);
          scene.style.zoom = '1';
          const cardBoxes = cards.map(el => el.getBoundingClientRect());
          const labelBoxes = labels.map(el => el.getBoundingClientRect());
          measurement = {
            fixture: density === 0 ? 'high-degree' : 'grouped',
            ...routeMetrics(host, cards, labels, relationships),
            viewport: [viewport.clientWidth, viewport.clientHeight], nodes: count,
            edges: relationships.length, labels: labels.length, fit,
            cardPairs: pairs(cardBoxes), labelPairs: pairs(labelBoxes),
            labelCardPairs: labelBoxes.reduce((sum, label) => sum + cardBoxes.filter(card => collides(label, card)).length, 0)
          };
          if (routing) {
            const nodeSizes = cards.map(card => ({ id: card.dataset.entityId, w: card.offsetWidth, h: card.offsetHeight }));
            const labelsByEdge = new Map(relationships.map(edge => [edge.id, new Map()]));
            for (const label of labels) labelsByEdge.get(label.dataset.relationshipId)
              .set(label.dataset.endpointId, { w: label.offsetWidth, h: label.offsetHeight });
            const edgeSizes = relationships.map(edge => {
              const [start, end] = edge.entityIds.toSorted();
              return { id: edge.id, start, end, labels: [start, end].map(id => labelsByEdge.get(edge.id).get(id) || null) };
            });
            const layout = layoutRelationshipOverview(nodeSizes, edgeSizes);
            const hub = entities[0].id;
            const previous = new Map(layout.edges.map(edge => [edge.id, edge]));
            const previewTimes = [];
            for (let i = 0; i < 16; i++) {
              const moved = layout.cards.map(card => card.id === hub
                ? { ...card, x: card.x + 10 * i, y: card.y + ((i % 5) - 2) * 47 } : card);
              const begin = performance.now();
              routing.routeOverview(moved, edgeSizes, previous, hub);
              if (i >= 3) previewTimes.push(performance.now() - begin);
            }
            previewTimes.sort((a, b) => a - b);
            measurement.previewMedianMs = previewTimes[6];
            measurement.previewMaxMs = previewTimes.at(-1);
          }
        }
        overview.capture();
        host.replaceChildren();
      }
      host.remove();
      durations.sort((a, b) => a - b);
      results.push({ ...measurement, medianMs: (durations[4] + durations[5]) / 2, maxMs: durations.at(-1) });
    }
    return results;
  })()`);
  for (const result of results) console.log('Relationship overview measurement', JSON.stringify(result));
}
