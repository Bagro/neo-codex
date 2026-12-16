export async function measureTimeline(evaluate) {
  const results = await evaluate(`(async () => {
    const { renderParallelTimeline } = await import('codex://app/workspace-parallel-timeline.js');
    const { storyMinute } = await import('codex://app/timeline-axis.js');
    const labels = await (await fetch('codex://app/locales/en.json')).json();
    const t = (key, values = {}) => labels[key].replace(/\\{(\\w+)\\}/g, (_, field) => values[field]);
    const node = (tag, text, className) => {
      const element = document.createElement(tag);
      if (text) element.textContent = text;
      if (className) element.className = className;
      return element;
    };
    const button = (text, action, className) => {
      const element = node('button', text, className);
      element.type = 'button';
      element.addEventListener('click', action);
      return element;
    };
    const renderFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    const measure = times => {
      times.sort((a, b) => a - b);
      return { median: Math.round(times[Math.floor(times.length / 2)] * 10) / 10, max: Math.round(times.at(-1) * 10) / 10 };
    };
    const results = [];
    for (const [count, trackCount, range] of [[36, 3, 'day'], [3000, 8, 'historical'], [10000, 8, 'dense']]) {
      const host = node('div', '', 'codex-panel');
      Object.assign(host.style, { position: 'fixed', inset: '0' });
      document.body.append(host);
      const choices = Array.from({ length: trackCount }, (_, i) => [String(i), 'Track ' + (i + 1)]);
      const entries = Array.from({ length: count }, (_, i) => {
        let date = '1924-10-28';
        let time;
        if (range === 'historical') date = String(150 + Math.floor(8500 * i / count)).padStart(4, '0') + '-02-01';
        if (range === 'day') time = String(Math.floor(i / 3)).padStart(2, '0') + ':' + String((i % 3) * 20).padStart(2, '0');
        if (range === 'dense') time = i < 9800 ? '03:00' : i < 9950 ? '04:00' : '05:00';
        return { kind: 'event', entity: { id: String(i), name: 'Entry ' + i + (i % 43 ? '' : ' Å'.repeat(100)) },
          moment: i % 53 ? { date, ...(time ? { time } : {}) } : undefined };
      });
      const tracks = choices.map((_, j) => entries.filter((_, i) => i % trackCount === j || i % 11 === 0));
      const opening = [];
      const interaction = [];
      let visible;
      for (let trial = 0; trial < 8; trial++) {
        await renderFrame();
        const start = performance.now();
        const view = renderParallelTimeline({ node, button, t, lang: () => 'en', choices,
          state: { tracks: choices.map(([id]) => id), undatedTracks: [] }, entriesFor: id => tracks[Number(id)],
          entryTitle: entry => entry.entity.name, openEntry() {}, showAge() {}, renderFilters() {}, redraw() {}, persist() {} });
        host.replaceChildren(view.panel);
        await renderFrame();
        visible = view.panel.querySelectorAll('.parallel-marker').length;
        view.viewport.getBoundingClientRect();
        const elapsed = performance.now() - start;
        view.panel.querySelector('[data-story-focus="parallel-in"]').click();
        await renderFrame();
        const startPan = performance.now();
        view.viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
        await renderFrame();
        view.viewport.getBoundingClientRect();
        if (trial >= 3) {
          opening.push(elapsed);
          interaction.push(performance.now() - startPan);
        }
      }
      host.remove();
      results.push({ entries: count, tracks: trackCount, range, markers: visible,
        openingMs: measure(opening), panMs: measure(interaction) });
    }
    return results;
  })()`);
  for (const result of results) console.log('Parallel timeline measurement', JSON.stringify(result));
}
