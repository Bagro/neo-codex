import { associationKey, orderedPeriod, sortAssociations } from '../ui/document-chronology.js';
import { isStoryMoment } from '../ui/story-date.js';
import { fail } from './paths.js';
import { bindingUuid, uuid } from './records.js';

export const bodyLimit = 1_000_000;
export const fileLimit = 4 * 1024 * 1024;
const listLimit = 256;
const headerKeys = ['version', 'id', 'codexId', 'title', 'bookIds', 'chronology'];

const list = (value, accepts) => Array.isArray(value) && value.length <= listLimit && value.every(accepts);
const keys = (value, expected) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
const moment = value => {
  if (!isStoryMoment(value)) throw fail('malformed');
  return value.time ? { date: value.date, time: value.time } : { date: value.date };
};
const ids = (value, accepts) => {
  if (!list(value, accepts)) throw fail('malformed');
  return [...new Set(value)].sort();
};

function association(value) {
  if (value?.kind === 'event') {
    if (!keys(value, ['kind', 'eventId']) || !uuid(value.eventId)) throw fail('malformed');
    return { kind: 'event', eventId: value.eventId };
  }
  if (value?.kind === 'moment') {
    if (!keys(value, ['kind', 'moment', 'timelineIds'])) throw fail('malformed');
    return { kind: 'moment', moment: moment(value.moment), timelineIds: ids(value.timelineIds, uuid) };
  }
  if (value?.kind !== 'period' || !keys(value, ['kind', 'start', 'end', 'timelineIds'])) throw fail('malformed');
  const period = { kind: 'period', start: moment(value.start), end: moment(value.end),
    timelineIds: ids(value.timelineIds, uuid) };
  if (!orderedPeriod(period)) throw fail('malformed');
  return period;
}

// The authored fields of one document, normalized into their stored order.
export function documentFields(fields) {
  if (!keys(fields, ['title', 'body', 'bookIds', 'chronology']) || typeof fields.title !== 'string' ||
    fields.title.length > 512 || /[\r\n\x00]/u.test(fields.title) || typeof fields.body !== 'string' ||
    !list(fields.chronology, Boolean)) throw fail('malformed');
  const body = fields.body.replace(/\r\n?/gu, '\n');
  if (body.length > bodyLimit) throw fail('documentTooLarge');
  // Repeating the same date or period adds its timelines to the existing association.
  const unique = new Map();
  for (const item of fields.chronology.map(association)) {
    const key = associationKey(item);
    const previous = unique.get(key);
    if (previous?.timelineIds) {
      previous.timelineIds = ids([...previous.timelineIds, ...item.timelineIds], uuid);
    } else unique.set(key, item);
  }
  return { title: fields.title.trim(), body, bookIds: ids(fields.bookIds, bindingUuid),
    chronology: sortAssociations([...unique.values()]) };
}

export function documentBytes(id, codexId, fields) {
  const { title, body, bookIds, chronology } = documentFields(fields);
  const header = JSON.stringify({ version: 1, id, codexId, title, bookIds, chronology }, null, 2);
  const bytes = Buffer.from('---\n' + header + '\n---\n\n' + body + '\n');
  if (bytes.length > fileLimit) throw fail('documentTooLarge');
  return bytes;
}

export function readDocument(raw, id, codexId) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw).replace(/\r\n/gu, '\n');
  } catch {
    throw fail('malformed');
  }
  let header;
  // An editor may drop the final line feed after the closing line.
  const complete = text.endsWith('\n---') ? text + '\n' : text;
  const end = complete.indexOf('\n---\n', 3);
  try {
    if (!text.startsWith('---\n') || end === -1) throw fail('malformed');
    header = JSON.parse(text.slice(4, end));
  } catch {
    const conflicted = /^<<<<<<< /mu.test(text) && /^=======$/mu.test(text) && /^>>>>>>> /mu.test(text);
    throw fail(conflicted ? 'recordConflict' : 'malformed');
  }
  if (Number.isInteger(header?.version) && header.version > 1) throw fail('newer');
  if (!keys(header, headerKeys) || header.version !== 1 || header.id !== id) throw fail('malformed');
  if (header.codexId !== codexId) throw fail('recordReference');
  let body = complete.slice(end + 5);
  if (body.startsWith('\n')) body = body.slice(1);
  if (body.endsWith('\n')) body = body.slice(0, -1);
  const { title, bookIds, chronology } = header;
  try {
    return { id, ...documentFields({ title, body, bookIds, chronology }) };
  } catch (error) {
    // An oversized file is kept as it is.
    throw error.code === 'documentTooLarge' ? fail('malformed') : error;
  }
}
