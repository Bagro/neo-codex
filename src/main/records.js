import { isStoryDate, isStoryMoment, isStoryTime } from '../ui/story-date.js';
import { component, fail } from './paths.js';

export const collections = ['entities', 'categories', 'relationships', 'manuscript', 'timelines'];
export const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value);
export const bindingUuid = value => uuid(value) ||
  (typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value));

const line = value => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= 512 && !/[\r\n\x00]/u.test(value);
const arrayOf = (value, accepts, limit) => Array.isArray(value) &&
  value.length <= limit && value.every(accepts);
const sortedUnique = values => [...new Set(values)].sort();

function storyMoment(value) {
  if (!isStoryMoment(value)) throw fail('malformed');
  return value.time ? { date: value.date, time: value.time } : { date: value.date };
}

export function parseVersioned(raw, latest = 1) {
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    throw fail('malformed');
  }
  if (Number.isInteger(value?.version) && value.version > latest) throw fail('newer');
  if (!Number.isInteger(value?.version) || value.version < 1) throw fail('malformed');
  return value;
}

// Each schema serializes its fields in a fixed order.
export function recordData(collection, fields, id) {
  if (!collections.includes(collection) || !fields || typeof fields !== 'object' ||
    Array.isArray(fields) || !uuid(id)) throw fail('malformed');
  const base = { version: 1, id };
  let record;
  if (collection === 'entities') {
    const { type, name, aliases, description, bookIds, categoryId, birthDate, moment, manuscriptIds } = fields;
    if (!['character', 'location', 'object', 'event'].includes(type) || !line(name) ||
      !arrayOf(aliases, line, 256) || typeof description !== 'string' || description.length > 250_000 ||
      !arrayOf(bookIds, bindingUuid, 8192) ||
      (Object.hasOwn(fields, 'categoryId') && (type !== 'object' || !uuid(categoryId)))) throw fail('malformed');
    record = { ...base, type, name: name.trim(), aliases: sortedUnique(aliases.map(alias => alias.trim())),
      description: description.replace(/\r\n?/gu, '\n'), bookIds: sortedUnique(bookIds) };
    if (categoryId !== undefined) record.categoryId = categoryId;
    if (type === 'character' && Object.hasOwn(fields, 'birthDate')) {
      if (!isStoryDate(birthDate)) throw fail('malformed');
      record.version = 2;
      record.birthDate = birthDate;
    }
    if (Object.hasOwn(fields, 'imageId')) {
      if (type === 'event' || !uuid(fields.imageId)) throw fail('malformed');
      record.imageId = fields.imageId;
    }
    if (type === 'event') {
      record.version = 2;
      if (Object.hasOwn(fields, 'moment')) record.moment = storyMoment(moment);
      if (!arrayOf(manuscriptIds, uuid, 8192)) throw fail('malformed');
      record.manuscriptIds = sortedUnique(manuscriptIds);
    }
  } else if (collection === 'timelines') {
    const { name, mode, entityId, entryIds, order } = fields;
    if (!line(name) || !['manual', 'entity'].includes(mode) ||
      (mode === 'entity' ? !uuid(entityId) : entityId !== undefined) ||
      !arrayOf(entryIds, uuid, 32768) || (typeof order !== 'string' || !/^[0-9]{1,2048}$/u.test(order))) throw fail('malformed');
    record = { ...base, name: name.trim(), mode, ...(entityId ? { entityId } : {}),
      entryIds: sortedUnique(entryIds), order };
  } else if (collection === 'categories') {
    if (!line(fields.name)) throw fail('malformed');
    record = { ...base, name: fields.name.trim() };
  } else if (collection === 'manuscript') {
    const { target, moment, sceneTime } = fields;
    if (!target || !bindingUuid(target.bookId) || !component(target.chapterId) || target.chapterId.length >= 236 ||
      Object.keys(target).some(key => !['bookId', 'chapterId', 'scene'].includes(key))) throw fail('malformed');
    record = { ...base, target: { bookId: target.bookId, chapterId: target.chapterId } };
    if (Object.hasOwn(target, 'scene')) {
      const scene = target.scene;
      if (!scene || Object.keys(scene).length !== 1) throw fail('malformed');
      const { sectionId, fingerprint } = scene;
      if (line(sectionId)) record.target.scene = { sectionId };
      else if (typeof fingerprint === 'string' && /^[a-f0-9]{64}$/u.test(fingerprint)) {
        record.target.scene = { fingerprint };
      } else throw fail('malformed');
    }
    if (Object.hasOwn(fields, 'moment')) record.moment = storyMoment(moment);
    if (Object.hasOwn(fields, 'sceneTime')) {
      if (!record.target.scene || record.moment || !isStoryTime(sceneTime)) throw fail('malformed');
      record.sceneTime = sceneTime;
    }
  } else {
    const { entityIds, descriptions } = fields;
    if (!arrayOf(entityIds, uuid, 2) || entityIds.length !== 2 ||
      entityIds[0] === entityIds[1] || !descriptions || typeof descriptions !== 'object' ||
      Array.isArray(descriptions) || Object.entries(descriptions).some(([endpoint, description]) =>
        !entityIds.includes(endpoint) || typeof description !== 'string' ||
        (description.trim() !== '' && !line(description)))) throw fail('malformed');
    const endpoints = entityIds.toSorted();
    record = { version: 2, id, entityIds: endpoints, descriptions: Object.fromEntries(endpoints
      .filter(endpoint => descriptions[endpoint]?.trim())
      .map(endpoint => [endpoint, descriptions[endpoint].trim()])) };
  }
  if (Object.keys(fields).some(key => key === 'version' || key === 'id' || !Object.hasOwn(record, key))) {
    throw fail('malformed');
  }
  return record;
}

export function readRecord(collection, raw, id, resolveOwner) {
  let value;
  try {
    value = parseVersioned(raw, ['entities', 'relationships'].includes(collection) ? 2 : 1);
  } catch (error) {
    if (error.code === 'malformed') {
      const text = raw.toString('utf8');
      if (/^<<<<<<< /mu.test(text) && /^=======$/mu.test(text) && /^>>>>>>> /mu.test(text)) {
        throw fail('recordConflict');
      }
    }
    throw error;
  }
  const { version, id: storedId, ...fields } = value;
  if (resolveOwner) {
    resolveOwner(fields.codexId);
    delete fields.codexId;
  }
  if (id !== storedId) throw fail('malformed');
  if (collection === 'relationships' && version === 1) {
    const { entityIds, label } = fields;
    if (Object.keys(fields).length !== 2 || !line(label) || !arrayOf(entityIds, uuid, 2)) throw fail('malformed');
    return recordData(collection, {
      entityIds, descriptions: Object.fromEntries(entityIds.map(endpoint => [endpoint, label]))
    }, id);
  }
  const record = recordData(collection, fields, id);
  if (record.version !== version) throw fail('malformed');
  return record;
}

export function validateReferences(collection, record, previous, catalog, bookIds) {
  const known = (name, id) => catalog[name].some(item => item.record.id === id);
  if (collection === 'entities') {
    if (previous && record.type !== previous.type) throw fail('malformed');
    if (record.bookIds.some(id => !previous?.bookIds.includes(id) && !bookIds.has(id)) ||
      (record.categoryId && record.categoryId !== previous?.categoryId && !known('categories', record.categoryId)) ||
      record.manuscriptIds?.some(id => !previous?.manuscriptIds?.includes(id) && !known('manuscript', id))) {
      throw fail('recordReference');
    }
  } else if (collection === 'timelines') {
    const entities = new Map(catalog.entities.map(({ record }) => [record.id, record.type]));
    const prior = new Set(previous?.entryIds);
    const manuscript = new Set(catalog.manuscript.map(({ record }) => record.id));
    if ((record.entityId && record.entityId !== previous?.entityId &&
      !['character', 'location', 'object'].includes(entities.get(record.entityId))) ||
      record.entryIds.some(id => !prior.has(id) && entities.get(id) !== 'event' && !manuscript.has(id))) {
      throw fail('recordReference');
    }
  } else if (collection === 'manuscript') {
    const { target } = record;
    if (target.bookId !== previous?.target.bookId && !bookIds.has(target.bookId)) throw fail('recordReference');
    const key = ({ bookId, chapterId, scene }) => JSON.stringify([bookId, scene || chapterId]);
    if ((!previous || key(previous.target) !== key(target)) && catalog.manuscript.some(item =>
      item.record.id !== record.id && key(item.record.target) === key(target))) throw fail('conflict');
  } else if (collection === 'relationships' &&
    record.entityIds.some(id => !previous?.entityIds.includes(id) && !known('entities', id))) {
    throw fail('recordReference');
  }
}
