import { chronologyPosition } from './timeline-axis.js';

const kinds = ['event', 'moment', 'period'];
const momentKey = value => value.date + ' ' + (value.time || '');
const compare = (a, b) => Number(a > b) - Number(a < b);

// Identity of an association, independent of the timelines chosen for it.
export function associationKey(item) {
  if (item.kind === 'event') return 'event ' + item.eventId;
  if (item.kind === 'moment') return 'moment ' + momentKey(item.moment);
  return 'period ' + momentKey(item.start) + ' ' + momentKey(item.end);
}

export function sortAssociations(items) {
  return [...items].sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
    compare(associationKey(a), associationKey(b)));
}

// Minutes covered by a date or period. A date without a time covers its whole day.
export function associationSpan(item) {
  const first = chronologyPosition(item.kind === 'period' ? item.start : item.moment);
  const last = item.kind === 'period' ? chronologyPosition(item.end) : first;
  return { start: first.start, end: last.end };
}

// A date-only end includes its whole day, so it must not precede the start day.
export function orderedPeriod(item) {
  const span = associationSpan(item);
  return item.end.time ? span.end >= span.start : span.end > span.start;
}

export function documentEntries(documents) {
  return documents.flatMap(document => document.chronology.filter(item => item.kind !== 'event')
    .map(association => ({
      kind: 'document', document, association, bookIds: document.bookIds,
      moment: association.kind === 'period' ? association.start : association.moment,
      ...(association.kind === 'period' ? { periodEnd: association.end } : {})
    })));
}

export function eventDocuments(documents) {
  const result = new Map();
  for (const document of documents) {
    for (const item of document.chronology) {
      if (item.kind !== 'event') continue;
      if (!result.has(item.eventId)) result.set(item.eventId, []);
      result.get(item.eventId).push(document);
    }
  }
  return result;
}
