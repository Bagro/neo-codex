export async function measureRelationshipMaps({ evaluate, resize }) {
  for (const [width, height] of [[1060, 760], [400, 470]]) {
    await resize(width, height);
    // Let the map finish its resize-driven layout before measuring.
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const results = await evaluate(`(async () => {
      const { openRelationshipMap } = await import('codex://app/relationship-map.js');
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
      const intersects = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;
      const countPairs = boxes => boxes.reduce((count, a, i) =>
        count + boxes.slice(i + 1).filter(b => intersects(a, b)).length, 0);
      const results = [];
      for (const count of [0, 1, 4, 30, 100, 160]) {
        const center = { id: 'hub', name: 'Archivist', type: 'character' };
        const types = ['location', 'object', 'event', 'character'];
        const neighbors = Array.from({ length: count }, (_, index) => ({
          id: 'entity-' + index,
          name: index % 13 === 4 ? 'Å'.repeat(360) : 'Entry ' + String(index).padStart(3, '0') +
            (index % 4 === 0 ? ' at the eastern edge of the old trading district' : ''),
          type: types[index % types.length]
        }));
        const relationships = neighbors.flatMap(({ id }, index) => {
          const label = index % 3 === 0 ? 'Reconstructed the route using the coastal survey. '.repeat(8).trim()
            : index % 5 === 0 ? '' : 'Recorded a meeting at ' + (index + 1);
          const edge = (suffix, text) => ({ id: id + suffix, entityIds: [center.id, id], descriptions: { hub: text } });
          return count > 1 && index % 11 === 0
            ? [edge('-a', label), edge('-b', 'Cross-referenced the original expedition notes'), edge('-c', '')]
            : [edge('-a', label)];
        });
        const catalog = { entities: [center, ...neighbors], relationships, problems: [] };
        const options = { id: center.id, node, button, t: key => key, language: () => 'en',
          catalog: () => catalog, onClose() {} };
        const times = [];
        let result;
        for (let trial = 0; trial < 13; trial++) {
          const start = performance.now();
          const map = openRelationshipMap(options);
          try {
            const rects = selector => [...document.querySelectorAll(selector)].map(el => el.getBoundingClientRect());
            const cards = rects('.relationship-map-card');
            const labels = rects('.relationship-map-edge-label');
            const elapsed = performance.now() - start;
            if (trial >= 3) times.push(elapsed);
            if (trial === 12) {
              const viewport = document.querySelector('.relationship-map-viewport');
              result = {
                viewport: [viewport.clientWidth, viewport.clientHeight], neighbors: count,
                edges: relationships.length, labels: labels.length,
                cardPairs: countPairs(cards), labelPairs: countPairs(labels),
                labelCardPairs: labels.reduce((sum, label) => sum + cards.filter(card => intersects(label, card)).length, 0)
              };
            }
          } finally {
            map.close();
          }
        }
        times.sort((a, b) => a - b);
        results.push({ ...result, medianMs: (times[4] + times[5]) / 2, maxMs: times.at(-1) });
      }
      return results;
    })()`);
    for (const result of results) console.log('Relationship map measurement', JSON.stringify(result));
  }
}
