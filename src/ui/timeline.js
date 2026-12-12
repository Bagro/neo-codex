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

const compare = (a, b) => Number(a > b) - Number(a < b);

function orderDated(entries) {
  const chapters = new Map();
  for (const entry of entries) {
    if (!entry.chapter) continue;
    if (!chapters.has(entry.chapter)) chapters.set(entry.chapter, new Map());
    const days = chapters.get(entry.chapter);
    const { date } = entry.moment;
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(entry);
  }

  // These anchors only position untimed rows in the day. The displayed moments stay intact.
  const anchors = new Map();
  for (const days of chapters.values()) {
    for (const day of days.values()) {
      const times = day.filter(entry => entry.kind === 'scene' && entry.moment.time)
        .map(entry => entry.moment.time);
      if (!times.length) continue;
      const earliest = times.reduce((a, b) => a < b ? a : b);
      let preceding = times[0];
      for (const entry of day) {
        if (entry.moment.time) {
          if (entry.kind === 'scene') preceding = entry.moment.time;
        } else {
          anchors.set(entry, entry.kind === 'chapter' ? earliest : preceding);
        }
      }
    }
  }

  const timeForSort = entry => entry.moment.time || anchors.get(entry) || '\uffff';
  return entries.sort((a, b) => compare(a.moment.date, b.moment.date) ||
    compare(timeForSort(a), timeForSort(b)));
}

function matchesEntity(entry, entity, find = entityMentionMatcher(entity)) {
  if (entry.kind === 'event') return entry.related?.has(entity.id);
  if (entry.kind === 'birth') return entry.entity.id === entity.id;
  return entry.bookIds.some(id => entity.bookIds.includes(id)) && entry.blocks?.some(block => find(block).length);
}

export function filterTimeline(entries, { bookIds, kinds = new Set(), entities = [] }) {
  const matchers = new Map();
  for (const entity of entities) {
    if (!matchers.has(entity.type)) matchers.set(entity.type, []);
    matchers.get(entity.type).push([entity, entityMentionMatcher(entity)]);
  }
  function matches(entry) {
    if (kinds.size && !kinds.has(entry.kind)) return false;
    if (bookIds.size && !entry.bookIds.some(id => bookIds.has(id))) return false;
    return [...matchers.values()].every(group => group.some(([entity, find]) => matchesEntity(entry, entity, find)));
  }
  return {
    dated: orderDated(entries.filter(entry => entry.moment)).filter(matches),
    undated: entries.filter(entry => !entry.moment && matches(entry))
  };
}

export function agesForEntry(entry, characters, selected = []) {
  if (!entry.moment || entry.kind === 'birth') return [];
  let people;
  if (entry.kind === 'event') {
    people = (selected.length ? selected : characters).filter(entity => entry.related?.has(entity.id));
  } else {
    people = selected.filter(entity => matchesEntity(entry, entity));
  }
  return people.flatMap(entity => {
    const { date } = entry.moment;
    const age = ageAt(entity.birthDate, date);
    if (age === null) return [];
    return [{ entity, age, birthday: age > 0 && date === birthdayInYear(entity.birthDate, date.slice(0, 4)) }];
  });
}
