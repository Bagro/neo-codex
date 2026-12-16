import { randomUUID } from 'node:crypto';
import { bindingUuid, parseVersioned, uuid } from './records.js';
import { fail } from './paths.js';

const languages = new Set(['en', 'sv']);
const map = (value, key, item) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(value).every(([id, entry]) => key(id) && item(entry));
export const storyName = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 512 && !/[\r\n\x00]/u.test(value);
const sorted = value => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : Number(a > b)));
export const emptyOwnership = () => ({ codices: {}, books: {}, legacy: {} });

export function coverData(cover) {
  if (!cover || !uuid(cover.imageId) || typeof cover.showName !== 'boolean' ||
    typeof cover.showIcon !== 'boolean' || Object.keys(cover).length !== 3) throw fail('malformed');
  return { imageId: cover.imageId, showName: cover.showName, showIcon: cover.showIcon };
}

export function libraryData(raw) {
  const value = parseVersioned(raw, 3);
  if (!uuid(value.id) || !Array.isArray(value.sources) || !value.sources.every(uuid) ||
    new Set(value.sources).size !== value.sources.length) throw fail('malformed');
  if (value.version === 1) {
    if (Object.keys(value).length !== 3) throw fail('malformed');
    return value;
  }
  if (value.version === 3) {
    if (Object.keys(value).length !== 4 || !map(value.books, bindingUuid, item =>
      item && uuid(item.owner) && typeof item.active === 'boolean' && Object.keys(item).length === 2)) {
      throw fail('malformed');
    }
    return value;
  }
  const { codices, books, legacy } = value;
  const owner = id => uuid(id) && Object.hasOwn(codices, id);
  if (Object.keys(value).length !== 6 || !map(codices, uuid, item => item &&
    storyName(item.name) && (item.language === undefined || languages.has(item.language)) &&
    (item.deleted === undefined || item.deleted === true) &&
    Object.keys(item).every(key => ['name', 'language', 'deleted', 'cover'].includes(key))) ||
    !map(books, bindingUuid, item => item && owner(item.owner) &&
      typeof item.active === 'boolean' && Object.keys(item).length === 2) ||
    !map(legacy, uuid, owner)) throw fail('malformed');
  for (const item of Object.values(codices)) {
    if (Object.hasOwn(item, 'cover')) coverData(item.cover);
  }
  return value;
}

export function libraryBytes({ version, id, sources, codices, books, legacy }) {
  const data = { version: version === 3 ? 3 : codices ? 2 : 1, id, sources: [...sources].sort() };
  if (data.version === 2) {
    data.codices = sorted(Object.fromEntries(Object.entries(codices).map(([id, { name, language, deleted, cover }]) =>
      [id, { name, ...(language ? { language } : {}), ...(deleted ? { deleted } : {}), ...(cover ? { cover: coverData(cover) } : {}) }])));
  }
  if (data.version >= 2) data.books = sorted(Object.fromEntries(Object.entries(books).map(([id, { owner, active }]) =>
    [id, { owner, active }])));
  if (data.version === 2) data.legacy = sorted(legacy);
  return Buffer.from(JSON.stringify(data, null, 2) + '\n');
}

export function codexData(raw, id) {
  const { version, id: storedId, ...fields } = parseVersioned(raw);
  const { name, language, deleted, cover } = fields;
  if (version !== 1 || storedId !== id || !uuid(id) || !storyName(name) ||
    (language !== undefined && !languages.has(language)) || (deleted !== undefined && deleted !== true) ||
    Object.keys(fields).some(key => !['name', 'language', 'deleted', 'cover'].includes(key))) throw fail('malformed');
  if (cover !== undefined) coverData(cover);
  return fields;
}

export function codexBytes(id, { name, language, deleted, cover }) {
  return Buffer.from(JSON.stringify({ version: 1, id, name, ...(language ? { language } : {}),
    ...(deleted ? { deleted } : {}), ...(cover ? { cover: coverData(cover) } : {}) }, null, 2) + '\n');
}

export function migrationOwnership(state, catalog, plan) {
  if (!Array.isArray(plan?.names) || !plan.names.length || !Array.from(plan.names).every(storyName)) throw fail('malformed');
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
  const assign = (record, links, ownerOf, errorCode) => {
    const known = links.map(id => [id, ownerOf(id)]).filter(([, owner]) => owner);
    const owner = choice(plan.records, record.id) || known[0]?.[1];
    if (!owner) throw fail('migrationAssignment');
    const conflict = known.find(([, linkedOwner]) => linkedOwner !== owner);
    if (conflict) throw Object.assign(fail(errorCode), { details: { record: record.id, linked: conflict[0] } });
    result.legacy[record.id] = owner;
  };
  const bookOwner = id => result.books[id]?.owner;
  const recordOwner = id => result.legacy[id];
  for (const { record } of catalog.manuscript) {
    assign(record, [record.target.bookId], bookOwner, 'migrationManuscriptBook');
  }
  for (const { record } of catalog.entities) assign(record, record.bookIds, bookOwner, 'migrationEntityBooks');
  for (const { record } of catalog.categories) assign(record, catalog.entities
    .filter(item => item.record.categoryId === record.id).map(item => item.record.id), recordOwner, 'migrationBoundary');
  for (const { record } of catalog.relationships) {
    assign(record, record.entityIds, recordOwner, 'migrationRelationship');
  }
  for (const { record } of catalog.entities) {
    const linked = [record.categoryId, ...(record.manuscriptIds || [])].find(id =>
      recordOwner(id) && recordOwner(id) !== recordOwner(record.id));
    if (linked) throw Object.assign(fail('migrationBoundary'), { details: { record: record.id, linked } });
  }
  return result;
}
