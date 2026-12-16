import { associationKey } from './document-chronology.js';
import { entityMentionMatcher } from './occurrences.js';

export const mainTimeline = 'main';

export function timelineFields({ name, mode, entityId, entryIds, order }) {
  return { name, mode, ...(mode === 'entity' ? { entityId } : {}), entryIds, order };
}

// A UUID suffix gives independently authored timelines distinct positions even after a Git merge.
function position(timeline) {
  const identity = BigInt('0x' + timeline.id.replaceAll('-', '')).toString().padStart(39, '0');
  return timeline.order + identity + '1';
}

export function orderedTimelines(timelines) {
  return timelines.map(timeline => ({ timeline, key: position(timeline) }))
    .sort((a, b) => a.key < b.key ? -1 : Number(a.key > b.key)).map(({ timeline }) => timeline);
}

// Choose the shortest decimal prefix whose entire interval fits between the two neighbors.
export function timelineOrderBetween(before, after) {
  const lower = before ? position(before) : '0';
  const upper = after ? position(after) : undefined;
  const precision = Math.max(lower.length, upper?.length ?? 0) + 1;
  let unit = 10n ** BigInt(precision);
  const low = BigInt(lower.padEnd(precision, '0'));
  const high = upper ? BigInt(upper.padEnd(precision, '0')) : unit;
  for (let digits = 1; digits <= precision; digits++) {
    unit /= 10n;
    const first = low / unit + 1n;
    const last = high / unit - 1n;
    if (first <= last) return String((first + last) / 2n).padStart(digits, '0');
  }
}

export function movedTimelineOrder(timelines, id, direction) {
  const index = timelines.findIndex(item => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= timelines.length) return;
  const others = timelines.filter(item => item.id !== id);
  return timelineOrderBetween(others[target - 1], others[target]);
}

export function chronologyKey(entry) {
  if (entry.document) return 'document:' + entry.document.id + ':' + associationKey(entry.association);
  if (entry.entity) return entry.kind + ':' + entry.entity.id;
  if (entry.record) return 'manuscript:' + entry.record.id;
  if (entry.chapter) return JSON.stringify([entry.kind, entry.bookIds[0], entry.chapter.chapter.id, entry.scene?.position]);
  return 'missing:' + entry.missingId;
}

export function projectTimeline(timeline, entries, entities) {
  const basis = timeline.mode === 'entity' && entities.find(entity => entity.id === timeline.entityId &&
    ['character', 'location', 'object'].includes(entity.type));
  const find = basis && entityMentionMatcher(basis);
  const explicit = new Set(timeline.entryIds);
  const membership = new Map();
  for (const entry of entries) {
    // Documents join a custom timeline only where their author chose it.
    if (entry.kind === 'document') {
      if (entry.association.timelineIds.includes(timeline.id)) membership.set(entry, { manual: true, automatic: false });
      continue;
    }
    const id = entry.record?.id || entry.entity?.id;
    const manual = explicit.delete(id);
    const automatic = Boolean(basis && (entry.kind === 'event'
      ? entry.related?.has(basis.id)
      : entry.blocks?.some(block => find(block).length)));
    if (manual || automatic) membership.set(entry, { manual, automatic });
  }
  for (const missingId of explicit) {
    membership.set({ kind: 'missing', missingId, bookIds: [] }, { manual: true, automatic: false });
  }
  return { membership, unresolved: timeline.mode === 'entity' && !basis };
}
