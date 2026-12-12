import { entityMentionMatcher } from './occurrences.js';
import { ageAt, birthdayInYear, sceneMoment } from './story-date.js';

export const timelineTypes = ['chapter', 'scene', 'event', 'birth'];

export const eventBookIds = (event, manuscript) => [...new Set([
  ...event.bookIds,
  ...event.manuscriptIds.map(id => manuscript.get(id)?.target.bookId).filter(Boolean)
])];

export function timelineEntries(catalog, indexes, references) {
  const { byId, byTarget } = references;
  const manuscript = new Map(catalog.manuscript.map(record => [record.id, record]));
  const entries = [];
  for (const [bookId, index] of indexes) {
    for (const chapter of index.chapters) {
      const match = byTarget.get(chapter) || [];
      const record = match.length === 1 ? match[0] : undefined;
      entries.push({ kind: 'chapter', bookIds: [bookId], chapter, record, blocks: chapter.blocks,
        moment: record?.moment });
      for (const scene of chapter.scenes) {
        const matches = byTarget.get(scene) || [];
        const linked = matches.length === 1 ? matches[0] : undefined;
        entries.push({ kind: 'scene', bookIds: [bookId], chapter, scene, record: linked,
          blocks: scene.blocks, ...sceneMoment(linked?.moment, record?.moment, linked?.sceneTime) });
      }
    }
  }
  for (const record of catalog.manuscript) {
    const status = byId.get(record.id)?.status;
    if (status !== 'resolved') {
      entries.push({ kind: record.target.scene ? 'scene' : 'chapter', bookIds: [record.target.bookId],
        record, moment: record.moment, status });
    }
  }

  const participants = new Map();
  for (const { entityIds: [a, b] } of catalog.relationships) {
    for (const [from, to] of [[a, b], [b, a]]) {
      if (!participants.has(from)) participants.set(from, new Set());
      participants.get(from).add(to);
    }
  }
  for (const entity of catalog.entities) {
    if (entity.type === 'event') {
      entries.push({ kind: 'event', entity, bookIds: eventBookIds(entity, manuscript),
        moment: entity.moment, related: participants.get(entity.id) });
    } else if (entity.type === 'character' && entity.birthDate) {
      entries.push({ kind: 'birth', entity, bookIds: entity.bookIds, moment: { date: entity.birthDate } });
    }
  }
  return entries;
}

export function filterTimeline(entries, { bookIds, kind, entities = [] }) {
  const matchers = entities.map(entity => [entity, entityMentionMatcher(entity)]);
  const dated = [];
  const undated = [];
  for (const entry of entries) {
    if (kind && kind !== entry.kind) continue;
    if (bookIds.size && !entry.bookIds.some(id => bookIds.has(id))) continue;
    const matches = matchers.every(([entity, find]) => {
      if (entry.kind === 'event') return entry.related?.has(entity.id);
      if (entry.kind === 'birth') return entry.entity.id === entity.id;
      return entry.bookIds.some(id => entity.bookIds.includes(id)) && entry.blocks?.some(block => find(block).length);
    });
    if (!matches) continue;
    (entry.moment ? dated : undated).push(entry);
  }
  // Sorting is stable. Known times are ordered within a day and date-only entries form a separate group.
  const compare = (a, b) => Number(a > b) - Number(a < b);
  dated.sort((a, b) => compare(a.moment.date, b.moment.date) ||
    compare(a.moment.time || '\uffff', b.moment.time || '\uffff'));
  return { dated, undated };
}

export function agesForEntry(entry, characters, selected) {
  if (!entry.moment || entry.kind === 'birth') return [];
  let people;
  if (entry.kind === 'event') {
    people = selected ? [selected].filter(entity => entry.related?.has(entity.id))
      : characters.filter(entity => entry.related?.has(entity.id));
  } else {
    people = selected ? [selected] : [];
  }
  return people.flatMap(entity => {
    const { date } = entry.moment;
    const age = ageAt(entity.birthDate, date);
    if (age === null) return [];
    return [{ entity, age, birthday: age > 0 && date === birthdayInYear(entity.birthDate, date.slice(0, 4)) }];
  });
}
