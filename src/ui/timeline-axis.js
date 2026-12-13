import { isStoryDate } from './story-date.js';

export const hour = 60;
export const day = 24 * hour;
const minuteMs = 60_000;

// UTC arithmetic treats Gregorian civil days as equal. No story instant has a time zone.
export function storyMinute(date, time = '00:00') {
  return Date.parse(date + 'T' + time + ':00Z') / minuteMs;
}

export const firstMinute = storyMinute('0001-01-01');
export const lastMinute = storyMinute('9999-12-31') + day;
const minuteDate = minute => new Date(Math.round(minute) * minuteMs);
export const minuteLabel = minute => minuteDate(Math.min(lastMinute - 1, Math.max(firstMinute, minute)))
  .toISOString().slice(0, 10);

export function chronologyPosition(moment) {
  if (!moment) return undefined;
  const start = storyMinute(moment.date, moment.time);
  return { start, end: start + (moment.time ? 0 : day), exact: Boolean(moment.time) };
}

export function timelineDomain(entries) {
  let first = Infinity;
  let last = -Infinity;
  for (const { position } of entries) {
    if (!position) continue;
    first = Math.min(first, position.start);
    last = Math.max(last, position.end);
  }
  if (!Number.isFinite(first)) return { start: storyMinute('2000-01-01'), span: day };
  const padding = Math.max(hour, (last - first) * 0.045);
  const start = Math.max(firstMinute, first - padding);
  return { start, span: Math.min(lastMinute, last + padding) - start };
}

export function timelineViewport(domain, start, span) {
  span = Math.max(hour, Math.min(domain.span, Number.isFinite(span) ? span : domain.span));
  start = Math.max(domain.start, Math.min(domain.start + domain.span - span,
    Number.isFinite(start) ? start : domain.start));
  return { start, span };
}

const fixedTicks = [5, 15, 30, hour, 2 * hour, 4 * hour, 6 * hour, 12 * hour, day, 2 * day, 7 * day, 14 * day];
const calendarTicks = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200, 2400, 6000, 12000, 24000];

export function timelineTicks(view, width, locale) {
  const minimum = view.span / Math.max(1, width / 108);
  const end = view.start + view.span;
  const step = fixedTicks.find(candidate => candidate >= minimum);
  const labels = [];
  if (step) {
    const dates = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
    for (let minute = Math.ceil(view.start / step) * step; minute <= end && minute < lastMinute; minute += step) {
      const date = minuteDate(minute);
      const time = date.toISOString().slice(11, 16);
      labels.push({ minute, label: step < day && minute % day ? time : dates.format(date) });
    }
  } else {
    const months = calendarTicks.find(candidate => candidate * 30 * day >= minimum) ?? 60000;
    const date = minuteDate(view.start);
    const monthIndex = date.getUTCFullYear() * 12 + date.getUTCMonth();
    const formatter = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
    for (let i = Math.floor(monthIndex / months) * months; i < 120000; i += months) {
      const year = Math.floor(i / 12);
      if (year < 1) continue;
      const minute = storyMinute(String(year).padStart(4, '0') + '-' + String(i % 12 + 1).padStart(2, '0') + '-01');
      if (minute > end) break;
      if (minute >= view.start) labels.push({ minute, label: months >= 12 ? String(year) : formatter.format(minuteDate(minute)) });
    }
  }
  return labels;
}

export function seekDate(value) {
  return isStoryDate(value) ? storyMinute(value) : undefined;
}

export function indexedTrack(entries) {
  const dated = [];
  const undated = [];
  for (const item of entries) (item.position ? dated : undated).push(item);
  dated.sort((a, b) => a.position.start - b.position.start);
  return { dated, undated };
}

export function visibleClusters(dated, view, width, gap = 23) {
  const x = minute => (minute - view.start) * width / view.span;
  let low = 0;
  let high = dated.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (dated[middle].position.start < view.start - day) low = middle + 1;
    else high = middle;
  }
  const visible = [];
  for (let i = low; i < dated.length; i++) {
    const item = dated[i];
    const { start, end } = item.position;
    if (start > view.start + view.span) break;
    if (end < view.start) continue;
    const left = Math.max(0, Math.min(width, x(start)));
    const right = Math.max(0, Math.min(width, x(end)));
    const center = (left + right) / 2;
    visible.push({ center, left, right, items: [item] });
  }
  visible.sort((a, b) => a.center - b.center);
  const clusters = [];
  for (const marker of visible) {
    const previous = clusters.at(-1);
    if (previous && marker.center - previous.center < gap) {
      previous.items.push(marker.items[0]);
    } else clusters.push(marker);
  }
  return clusters;
}

export function sharedTimelineMarkers(tracks) {
  const markers = new Map();
  tracks.forEach((clusters, track) => {
    for (const cluster of clusters) {
      if (cluster.items.length !== 1) continue;
      const { key } = cluster.items[0];
      if (!markers.has(key)) markers.set(key, []);
      markers.get(key).push({ track, x: cluster.center });
    }
  });
  return [...markers.values()].filter(matches => matches.length > 1);
}
