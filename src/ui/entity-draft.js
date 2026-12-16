export function entityFields({ type, name, aliases, description, bookIds, categoryId, birthDate, moment, manuscriptIds }) {
  const fields = {
    type, name: name.trim(), aliases: [...new Set(aliases)].sort(),
    description: description.replace(/\r\n?/gu, '\n'), bookIds: [...new Set(bookIds)].sort()
  };
  if (type === 'object' && categoryId) fields.categoryId = categoryId;
  if (type === 'character' && birthDate) fields.birthDate = birthDate;
  if (type === 'event') {
    if (moment) fields.moment = moment.time ? { date: moment.date, time: moment.time } : { date: moment.date };
    fields.manuscriptIds = [...new Set(manuscriptIds)].sort();
  }
  return fields;
}

export function sameEntityFields(first, second) {
  return JSON.stringify(first) === JSON.stringify(second);
}

// Preserve independently added or removed aliases and book associations.
function applyMembershipChanges(base, local, latest) {
  const previous = new Set(base);
  const edited = new Set(local);
  const retained = latest.filter(value => !previous.has(value) || edited.has(value));
  return [...retained, ...local.filter(value => !previous.has(value))];
}

export function applyEntityEdits(base, local, latest) {
  const merged = { ...latest };
  for (const key of ['name', 'description', 'categoryId', 'birthDate', 'moment']) {
    if (JSON.stringify(local[key]) !== JSON.stringify(base[key])) merged[key] = local[key];
  }
  for (const key of ['aliases', 'bookIds']) {
    merged[key] = applyMembershipChanges(base[key], local[key], latest[key]);
  }
  if (local.type === 'event') {
    merged.manuscriptIds = applyMembershipChanges(base.manuscriptIds, local.manuscriptIds, latest.manuscriptIds);
  }
  return entityFields(merged);
}

export function createSaveQueue() {
  let pending = Promise.resolve();
  return {
    run(operation) {
      const result = pending.then(operation);
      pending = result.catch(() => {});
      return result;
    },
    idle: () => pending
  };
}

export function unreadableEntity(catalog, id) {
  const directory = 'codices/' + catalog.libraryId + '/entities';
  return catalog.problems.some(({ file }) =>
    file === directory || file.toLowerCase() === directory + '/' + id + '.json');
}
