import { randomUUID } from 'node:crypto';
import { bindingUuid, parseVersioned, uuid } from './records.js';
import { fail } from './paths.js';

const map = (value, key, item) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([id, entry]) => key(id) && item(entry));
export const storyName = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 512 && !/[\r\n\x00]/u.test(value);
const sorted = value => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : Number(a > b)));
export const emptyOwnership = () => ({ codices: {}, books: {}, legacy: {} });

export function libraryData(raw) {
  const value = parseVersioned(raw, 2);
  if (!uuid(value.id) || !Array.isArray(value.sources) || !value.sources.every(uuid) ||
    new Set(value.sources).size !== value.sources.length) throw fail('malformed');
  if (value.version === 1) {
    if (Object.keys(value).length !== 3) throw fail('malformed');
    return value;
  }
  const { codices, books, legacy } = value;
  const owner = id => uuid(id) && Object.hasOwn(codices, id);
  if (Object.keys(value).length !== 6 || !map(codices, uuid, item => item &&
    storyName(item.name) && (item.deleted === undefined || item.deleted === true) &&
    Object.keys(item).every(key => ['name', 'deleted'].includes(key))) ||
    !map(books, bindingUuid, item => item && owner(item.owner) &&
      typeof item.active === 'boolean' && Object.keys(item).length === 2) ||
    !map(legacy, uuid, owner)) throw fail('malformed');
  return value;
}

export function libraryBytes({ id, sources, codices, books, legacy }) {
  const data = { version: codices ? 2 : 1, id, sources: [...sources].sort() };
  if (codices) {
    data.codices = sorted(Object.fromEntries(Object.entries(codices).map(([id, { name, deleted }]) =>
      [id, deleted ? { name, deleted } : { name }])));
    data.books = sorted(Object.fromEntries(Object.entries(books).map(([id, { owner, active }]) =>
      [id, { owner, active }])));
    data.legacy = sorted(legacy);
  }
  return Buffer.from(JSON.stringify(data, null, 2) + '\n');
}

export function migrationOwnership(state, catalog, plan) {
  if (!Array.isArray(plan?.names) || !plan.names.length || !plan.names.every(storyName)) throw fail('malformed');
  const ids = plan.names.map(() => randomUUID());
  const result = emptyOwnership();
  ids.forEach((id, index) => { result.codices[id] = { name: plan.names[index].trim() }; });
  const choice = (assignments, id) => {
    if (ids.length === 1) return ids[0];
    const index = assignments?.[id];
    if (index === undefined) return;
    if (!Number.isInteger(index) || index < 0 || index >= ids.length) throw fail('malformed');
    return ids[index];
  };
  for (const { binding } of state.bindings) {
    const owner = choice(plan.books, binding.id);
    if (!owner) throw fail('migrationAssignment');
    result.books[binding.id] = { owner, active: true };
  }
  const assign = (record, hints = []) => {
    const suggested = [...new Set(hints)];
    const owner = choice(plan.records, record.id) || (suggested.length === 1 ? suggested[0] : undefined);
    if (!owner) throw fail('migrationAssignment');
    result.legacy[record.id] = owner;
  };
  const bookOwners = ids => ids.map(id => result.books[id]?.owner);
  for (const { record } of catalog.manuscript) assign(record, bookOwners([record.target.bookId]));
  for (const { record } of catalog.entities) assign(record, bookOwners(record.bookIds));
  for (const { record } of catalog.categories) assign(record, catalog.entities
    .filter(item => item.record.categoryId === record.id).map(item => result.legacy[item.record.id]));
  for (const { record } of catalog.relationships) assign(record, record.entityIds.map(id => result.legacy[id]));
  const sharesOwner = (record, ids) => ids.every(id => !result.legacy[id] || result.legacy[id] === result.legacy[record.id]);
  for (const { record } of catalog.entities) {
    if (!sharesOwner(record, [record.categoryId, ...(record.manuscriptIds || [])])) throw fail('migrationBoundary');
  }
  for (const { record } of catalog.relationships) {
    if (!sharesOwner(record, record.entityIds)) throw fail('migrationBoundary');
  }
  return result;
}
