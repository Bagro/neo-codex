import { displayMoment } from './story-date.js';
import { chronologyPosition, day, firstMinute, indexedTrack, lastMinute, minuteLabel, seekDate, sharedTimelineMarkers,
  timelineDomain, timelineTicks, timelineViewport, visibleClusters } from './timeline-axis.js';
import { associationSpan } from './document-chronology.js';
import { chronologyKey } from './timeline-membership.js';

const svgNS = 'http://www.w3.org/2000/svg';

export function renderParallelTimeline({ node, button, t, lang, choices, state, entriesFor, entryTitle, openEntry, showAge, renderFilters, redraw, persist, documentLinks, openDocument }) {
  const panel = node('section', '', 'story-panel parallel-timeline');
  renderFilters(panel);
  const picker = node('details', '', 'parallel-track-picker');
  picker.open = state.trackPicker;
  const pickerSummary = node('summary', t('compareTracks'));
  pickerSummary.dataset.storyFocus = 'parallel-picker';
  picker.append(pickerSummary);
  picker.addEventListener('toggle', () => { if (picker.isConnected) state.trackPicker = picker.open; });
  const selected = state.tracks.filter(id => choices.some(([key]) => key === id));
  const names = new Map(choices);
  const control = (label, action, key, disabled = false) => {
    const element = button(t(label), action, 'section-action');
    element.dataset.storyFocus = key;
    element.disabled = disabled;
    return element;
  };
  function changeTracks(ids) {
    state.tracks = ids;
    delete state.start;
    delete state.span;
    delete state.anchor;
    state.trackPicker = true;
    persist();
    redraw();
  }
  for (const id of [...selected, ...choices.map(([id]) => id).filter(id => !selected.includes(id))]) {
    const row = node('div', '', 'parallel-track-option');
    const label = node('label');
    const check = node('input');
    const index = selected.indexOf(id);
    check.type = 'checkbox';
    check.checked = index !== -1;
    check.dataset.storyFocus = 'track:' + id;
    check.addEventListener('change', () => changeTracks(check.checked ? [...selected, id] : selected.filter(item => item !== id)));
    label.append(check, node('span', names.get(id)));
    row.append(label);
    if (check.checked) {
      for (const [direction, key] of [[-1, 'timelineMoveUp'], [1, 'timelineMoveDown']]) {
        const move = control(key, () => {
          const order = [...selected];
          [order[index], order[index + direction]] = [order[index + direction], order[index]];
          state.tracks = order;
          persist();
          redraw();
        }, key + ':' + id, index + direction < 0 || index + direction >= selected.length);
        move.setAttribute('aria-label', t(key) + ' · ' + names.get(id));
        row.append(move);
      }
    }
    picker.append(row);
  }
  panel.append(picker);
  const age = control('characterAge', () => showAge(undefined, 'character-age'), 'character-age');
  age.setAttribute('aria-haspopup', 'dialog');
  if (!selected.length) {
    panel.append(age);
    panel.append(node('p', t('chooseComparisonTracks'), 'story-secondary'));
    return { panel };
  }

  const tracks = selected.map(id => indexedTrack(entriesFor(id).map(entry => ({
    entry, key: chronologyKey(entry),
    // A period spans its dates in a layer of its own, apart from point markers.
    position: entry.periodEnd ? { ...associationSpan(entry.association), period: true, exact: false }
      : chronologyPosition(entry.moment)
  }))));
  const fit = timelineDomain(tracks.flatMap(track => track.dated));
  const expandedDomain = minute => {
    if (!Number.isFinite(minute)) return fit;
    const start = Math.max(firstMinute, Math.min(fit.start, minute - 4 * day));
    return { start, span: Math.min(lastMinute, Math.max(fit.start + fit.span, minute + 4 * day)) - start };
  };
  let domain = expandedDomain(state.anchor);
  let view = timelineViewport(domain, state.start, state.span);
  const hasDates = tracks.some(track => track.dated.length);
  const details = node('section', '', 'parallel-entry-details');
  details.hidden = true;
  details.setAttribute('aria-label', t('timelineClusterEntries'));
  const detailsList = node('ul');
  const closeDetails = control('close', () => {
    details.hidden = true;
    const source = details.dataset.origin && panel.querySelector('[data-story-focus="' + CSS.escape(details.dataset.origin) + '"]');
    (source || viewport).focus();
  }, 'cluster-close');
  details.append(closeDetails, detailsList);
  details.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeDetails.click();
  });

  const controls = node('div', '', 'parallel-controls');
  const viewport = node('div', '', 'parallel-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', t('parallelChart'));
  viewport.dataset.storyFocus = 'parallel-chart';
  const axis = node('div', '', 'parallel-axis');
  const ruler = node('div', '', 'parallel-ruler');
  const axisYears = node('span', '', 'parallel-track-name');
  axis.append(axisYears, ruler);
  const trackGroup = node('div', '', 'parallel-track-group');
  const connectors = document.createElementNS(svgNS, 'svg');
  connectors.classList.add('parallel-connectors');
  connectors.setAttribute('aria-hidden', 'true');
  trackGroup.append(connectors);
  const strips = selected.map((id, i) => {
    const row = node('section', '', 'parallel-track');
    row.setAttribute('aria-label', names.get(id));
    const label = node('h3', names.get(id), 'parallel-track-name');
    label.title = names.get(id);
    const strip = node('div', '', 'parallel-strip');
    if (!tracks[i].dated.length) strip.classList.add('is-empty');
    row.append(label, strip);
    if (tracks[i].dated.some(item => item.position.period)) {
      row.classList.add('has-periods');
      row.append(node('div', '', 'parallel-periods'));
    }
    trackGroup.append(row);
    return strip;
  });
  viewport.append(axis, trackGroup);

  const slider = node('input', '', 'parallel-pan');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '1';
  slider.step = 'any';
  slider.setAttribute('aria-label', t('timelinePan'));
  slider.dataset.storyFocus = 'parallel-pan';

  let pending;
  function setView(start, span) {
    view = timelineViewport(domain, start, span);
    Object.assign(state, view);
    scheduleDraw();
    if (!pending) pending = requestAnimationFrame(() => { pending = undefined; persist(); });
  }
  const zoom = factor => setView(view.start + view.span * (1 - factor) / 2, view.span * factor);
  const zoomIn = control('timelineZoomIn', () => zoom(0.25), 'parallel-in');
  const zoomOut = control('timelineZoomOut', () => zoom(4), 'parallel-out');
  const reset = control('timelineResetView', () => {
    delete state.anchor;
    domain = fit;
    setView(fit.start, fit.span);
  }, 'parallel-reset');
  const jump = node('form', '', 'parallel-seek');
  const jumpDate = node('input');
  jumpDate.type = 'date';
  jumpDate.min = '0001-01-01';
  jumpDate.max = '9999-12-31';
  jumpDate.required = true;
  jumpDate.setAttribute('aria-label', t('timelineGoToDate'));
  jumpDate.dataset.storyFocus = 'parallel-date';
  const jumpButton = control('timelineGoToDate', () => {}, 'parallel-go');
  jumpButton.type = 'submit';
  jump.append(jumpDate, jumpButton);
  jump.addEventListener('submit', event => {
    event.preventDefault();
    const minute = seekDate(jumpDate.value);
    if (minute === undefined) return;
    state.anchor = minute;
    domain = expandedDomain(minute);
    const span = Math.min(view.span, 7 * day);
    setView(minute - span / 2, span);
  });

  // Search results can reveal an entry on its track or open an undated entry directly.
  const finder = node('details', '', 'parallel-find');
  const findSummary = node('summary', t('timelineFindEntry'));
  const search = node('input');
  search.type = 'search';
  search.setAttribute('aria-label', t('timelineFindEntry'));
  const results = node('ul');
  const resultCount = node('p', '', 'story-secondary');
  resultCount.setAttribute('role', 'status');
  finder.append(findSummary, search, resultCount, results);
  search.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase(lang());
    results.replaceChildren();
    const matches = [];
    if (query) tracks.forEach((track, i) => {
      for (const item of [...track.dated, ...track.undated]) {
        if (entryTitle(item.entry).toLocaleLowerCase(lang()).includes(query)) matches.push({ item, i });
      }
    });
    resultCount.textContent = matches.length > 50 ? t('timelineSearchLimit', { n: matches.length }) :
      query && !matches.length ? t('timelineNoMatches') : '';
    for (const { item, i } of matches.slice(0, 50)) {
      const row = node('li');
      row.append(button(names.get(selected[i]) + ' · ' + describe(item.entry), () => {
        if (!item.position) { void openEntry(item.entry); return; }
        const length = item.position.end - item.position.start;
        const span = item.position.period ? Math.max(7 * day, length * 1.2) : Math.min(view.span, 7 * day);
        const center = (item.position.start + item.position.end) / 2;
        setView(center - span / 2, span);
        showDetails([item]);
        strips[i].parentElement.scrollIntoView({ block: 'nearest' });
      }, 'relation-target'));
      results.append(row);
    }
  });
  if (hasDates) controls.append(zoomIn, zoomOut, reset, jump);
  controls.append(age, finder);
  panel.append(controls);
  if (hasDates) panel.append(viewport, slider);
  else {
    panel.append(node('p', t('timelineComparisonNoDates'), 'story-secondary'));
    for (const [i, track] of tracks.entries()) {
      if (!track.undated.length) {
        panel.append(node('p', names.get(selected[i]) + ' · ' + t('timelineEmptyTrack'), 'story-secondary'));
      }
    }
  }
  panel.append(details);
  const precision = node('p', t('timelineDayPrecision'), 'story-secondary parallel-precision');
  precision.hidden = true;
  if (hasDates) panel.append(precision);

  for (const [i, track] of tracks.entries()) {
    if (!track.undated.length) continue;
    const group = node('details', '', 'story-undated parallel-undated');
    group.open = state.undatedTracks.includes(selected[i]);
    group.addEventListener('toggle', () => {
      if (!group.isConnected) return;
      const next = new Set(state.undatedTracks);
      if (group.open) next.add(selected[i]);
      else next.delete(selected[i]);
      state.undatedTracks = [...next];
      persist();
    });
    group.append(node('summary', names.get(selected[i]) + ' · ' + t('undatedEntries', { n: track.undated.length })));
    group.addEventListener('toggle', () => {
      if (!group.open || group.querySelector('ul')) return;
      const list = node('ul');
      renderDetails(list, track.undated);
      group.append(list);
    });
    panel.append(group);
  }

  function describe(entry) {
    const moment = entry.periodEnd ? displayMoment(entry.moment, lang()) + ' – ' + displayMoment(entry.periodEnd, lang())
      : entry.moment ? displayMoment(entry.moment, lang()) + (entry.moment.time ? '' : ' · ' + t('dateOnly'))
        : t('noStoryDate');
    return [entryTitle(entry), moment, t('timeline_' + entry.kind),
      entry.inherited ? t('inheritedDate') : '', entry.status ? t('reference_' + entry.status) : ''].filter(Boolean).join(' · ');
  }
  function detailRow({ entry }) {
    const row = node('li');
    if (entry.missingId || (!entry.entity && !entry.document && !entry.bookIds.length)) row.textContent = describe(entry);
    else row.append(button(describe(entry), () => { void openEntry(entry); }, 'relation-target'));
    if (entry.moment) {
      const age = button(t('characterAge'), () => showAge(entry.moment.date, 'parallel-chart'), 'section-action parallel-entry-age');
      age.setAttribute('aria-label', t('characterAgeFor', { name: entryTitle(entry) }));
      age.setAttribute('aria-haspopup', 'dialog');
      row.append(age);
    }
    for (const item of documentLinks(entry)) {
      row.append(button('▤ ' + (item.title || t('untitledDocument')), () => { void openDocument(item.id); },
        'section-action parallel-document-link'));
    }
    return row;
  }
  function renderDetails(list, items) {
    list.replaceChildren();
    let count = 0;
    const moreRow = node('li');
    const more = button('', extend, 'section-action parallel-show-more');
    moreRow.append(more);
    function extend() {
      const advance = items.slice(count, count + 40);
      const rows = advance.map(detailRow);
      const refocus = document.activeElement === more;
      moreRow.remove();
      list.append(...rows);
      count += advance.length;
      if (count < items.length) {
        more.textContent = t('timelineShowMore', { n: items.length - count });
        list.append(moreRow);
      }
      if (refocus) {
        const first = rows[0];
        first.tabIndex = -1;
        (first.querySelector('button') || first).focus();
      }
    }
    extend();
  }
  function showDetails(items, origin) {
    renderDetails(detailsList, items);
    details.dataset.origin = origin || '';
    details.hidden = false;
    closeDetails.focus();
    details.scrollIntoView({ block: 'nearest' });
  }

  slider.addEventListener('input', () => setView(domain.start + Number(slider.value) * (domain.span - view.span), view.span));
  viewport.addEventListener('wheel', event => {
    const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (!delta || view.span >= domain.span) return;
    event.preventDefault();
    setView(view.start + delta * view.span / Math.max(100, ruler.clientWidth), view.span);
  }, { passive: false });
  viewport.addEventListener('keydown', event => {
    if (event.target !== viewport || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    setView(view.start + view.span * (event.key === 'ArrowLeft' ? -0.2 : 0.2), view.span);
  });
  viewport.addEventListener('scroll', () => {
    state.trackScroll = viewport.scrollTop;
    persist();
  });

  let frame;
  function scheduleDraw() {
    if (!frame) frame = requestAnimationFrame(() => { frame = undefined; drawAxis(); });
  }

  function drawAxis() {
    if (!viewport.isConnected) return;
    const width = ruler.clientWidth;
    if (!width) return;
    const x = minute => (minute - view.start) * width / view.span;
    const ticks = timelineTicks(view, width, lang());
    const range = minuteLabel(view.start) + ' – ' + minuteLabel(view.start + view.span);
    ruler.setAttribute('aria-label', range);
    ruler.title = range;
    const years = [...new Set([minuteLabel(view.start).slice(0, 4), minuteLabel(view.start + view.span).slice(0, 4)])];
    axisYears.textContent = years.join(' – ');
    axisYears.title = range;
    ruler.replaceChildren(...ticks.map(({ minute, label }) => {
      const tick = node('span', label, 'parallel-tick');
      tick.style.left = Math.max(0, Math.min(width - 1, x(minute))) + 'px';
      tick.classList.toggle('is-right', x(minute) > width - 58);
      return tick;
    }));
    slider.disabled = view.span >= domain.span;
    slider.value = slider.disabled ? '0' : String((view.start - domain.start) / (domain.span - view.span));
    slider.setAttribute('aria-valuetext', range);
    zoomIn.setAttribute('aria-disabled', String(view.span <= 60));
    zoomOut.setAttribute('aria-disabled', String(view.span >= domain.span));

    const focus = viewport.contains(document.activeElement) && document.activeElement.dataset.storyFocus;
    const clusters = tracks.map(track => visibleClusters(track.dated.filter(item => !item.position.period), view, width));
    tracks.forEach((track, i) => drawPeriods(strips[i], track, selected[i], width, x));
    precision.hidden = !clusters.some(markers => markers.some(marker => marker.items.length === 1 && !marker.items[0].position.exact));
    clusters.forEach((markers, i) => {
      const strip = strips[i];
      if (!tracks[i].dated.length) {
        strip.replaceChildren(node('span', t(tracks[i].undated.length ? 'noDatedEntries' : 'timelineEmptyTrack'), 'story-secondary'));
        return;
      }
      const fragment = document.createDocumentFragment();
      markers.forEach((marker, j) => {
        const { center, left, right, items } = marker;
        const item = items[0];
        const exact = items.length === 1 && item.position.exact;
        const key = 'marker:' + selected[i] + ':' + item.key;
        const element = button(items.length > 1 ? String(items.length) : '', () => showDetails(items, key), 'parallel-marker');
        element.dataset.storyFocus = key;
        element.dataset.entryKey = item.key;
        element.dataset.precision = items.length > 1 ? 'cluster' : exact ? 'exact' : 'day';
        element.style.left = center + 'px';
        element.title = items.length > 1 ? t('timelineClusterCount', { n: items.length }) : describe(item.entry);
        element.setAttribute('aria-label', element.title);
        if (!exact && items.length === 1) {
          const band = node('span', '', 'parallel-day-band');
          band.style.left = left + 'px';
          band.style.width = Math.max(3, right - left) + 'px';
          fragment.append(band);
        }
        fragment.append(element);
        const room = Math.min(width, markers[j + 1]?.center ?? width) - center - 12;
        if (room >= 48 && items.length === 1) {
          const label = node('span', entryTitle(item.entry), 'parallel-marker-label');
          label.setAttribute('aria-hidden', 'true');
          label.style.left = center + 10 + 'px';
          label.style.maxWidth = room + 'px';
          fragment.append(label);
        }
      });
      strip.replaceChildren(fragment);
    });
    connectors.replaceChildren(...sharedTimelineMarkers(clusters).map(markers => {
      const line = document.createElementNS(svgNS, 'line');
      const first = markers[0];
      const last = markers.at(-1);
      const y = index => strips[index].parentElement.offsetTop + strips[index].clientHeight / 2;
      for (const [name, value] of Object.entries({ x1: first.x, x2: last.x, y1: y(first.track), y2: y(last.track) })) {
        line.setAttribute(name, value);
      }
      return line;
    }));
    if (focus && focus !== 'parallel-chart') {
      (viewport.querySelector('[data-story-focus="' + CSS.escape(focus) + '"]') || viewport).focus({ preventScroll: true });
    }
  }
  // Overlapping periods stack in lanes. A long list continues behind one button.
  function drawPeriods(strip, track, id, width, x) {
    const layer = strip.parentElement.querySelector('.parallel-periods');
    if (!layer) return;
    const lanes = [];
    const overflow = [];
    const bars = [];
    for (const item of track.dated) {
      const { start, end, period } = item.position;
      if (!period || start >= view.start + view.span || end <= view.start) continue;
      const left = Math.max(0, x(start));
      const right = Math.min(width, x(end));
      let lane = lanes.findIndex(edge => edge + 2 <= left);
      if (lane === -1) lane = lanes.length;
      if (lane >= 4) {
        overflow.push(item);
        continue;
      }
      lanes[lane] = Math.max(right, left + 4);
      const key = 'period:' + id + ':' + item.key;
      const bar = button(entryTitle(item.entry), () => showDetails([item], key), 'parallel-period');
      bar.dataset.storyFocus = key;
      bar.title = describe(item.entry);
      bar.setAttribute('aria-label', bar.title);
      Object.assign(bar.style, { left: left + 'px', width: Math.max(4, right - left) + 'px', top: lane * 20 + 'px' });
      bars.push(bar);
    }
    if (overflow.length) {
      const key = 'periods-more:' + id;
      const more = button(t('timelineShowMore', { n: overflow.length }), () => showDetails(overflow, key), 'section-action');
      more.dataset.storyFocus = key;
      Object.assign(more.style, { position: 'absolute', left: '4px', top: lanes.length * 20 + 'px' });
      bars.push(more);
    }
    layer.replaceChildren(...bars);
    layer.style.height = (lanes.length + (overflow.length ? 1 : 0)) * 20 + 'px';
  }

  if (hasDates) requestAnimationFrame(() => {
    if (!viewport.isConnected) return;
    drawAxis();
    viewport.scrollTop = state.trackScroll;
  });
  return { panel, resize: scheduleDraw, viewport };
}
