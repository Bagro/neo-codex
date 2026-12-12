export function entityFields({ type, name, aliases, description, bookIds, categoryId }) {
  const fields = {
    type, name: name.trim(), aliases: [...new Set(aliases)].sort(),
    description: description.replace(/\r\n?/gu, '\n'), bookIds: [...new Set(bookIds)].sort()
  };
  if (type === 'object' && categoryId) fields.categoryId = categoryId;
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
  for (const key of ['name', 'description', 'categoryId']) {
    if (local[key] !== base[key]) merged[key] = local[key];
  }
  for (const key of ['aliases', 'bookIds']) {
    merged[key] = applyMembershipChanges(base[key], local[key], latest[key]);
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
