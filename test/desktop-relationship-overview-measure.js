export async function measureRelationshipOverview(evaluate) {
  const results = await evaluate(`(async () => {
    const { createRelationshipOverview } = await import('codex://app/workspace-relationship-overview.js');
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
    const results = [];
    for (const [count, groupSize, density] of [[30, 11, 1], [100, 24, 2], [300, 41, 3]]) {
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
          connect(first + Math.floor((i - first - 1) / 2), i);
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
            viewport: [viewport.clientWidth, viewport.clientHeight], nodes: count,
            edges: relationships.length, labels: labels.length, fit,
            cardPairs: pairs(cardBoxes), labelPairs: pairs(labelBoxes),
            labelCardPairs: labelBoxes.reduce((sum, label) => sum + cardBoxes.filter(card => collides(label, card)).length, 0)
          };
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
