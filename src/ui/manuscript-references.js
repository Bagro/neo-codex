import { parseProse } from './prose.js';

async function fingerprint(blocks) {
  if (!blocks.length) return undefined;
  const text = JSON.stringify(blocks.map(block => block.normalize('NFC')));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function readStructure(invoke, libraryId, bookId) {
  const index = { bookId, chapters: [], incomplete: false };
  try {
    index.sourceBook = await invoke('boundBook', libraryId, bookId);
  } catch (error) {
    return { ...index, incomplete: true, error: error.message };
  }
  for (const chapter of index.sourceBook.chapters) {
    if (!chapter.id) {
      index.incomplete = true;
      continue;
    }
    const item = { chapter, target: { bookId, chapterId: chapter.id }, scenes: [] };
    index.chapters.push(item);
    try {
      const raw = await invoke('boundChapter', libraryId, bookId, chapter.id);
      if (raw.story !== chapter.story) throw new Error('incompleteManuscript');
      const prose = parseProse(raw.html, raw.sections, raw.story);
      item.blocks = prose.flatMap(scene => scene.blocks);
      if (raw.story) {
        item.scenes = await Promise.all(prose.map(async (scene, position) => {
          const hash = await fingerprint(scene.blocks);
          const target = { ...item.target };
          if (scene.sectionIds.length === 1) target.scene = { sectionId: scene.sectionIds[0] };
          else if (!scene.sectionIds.length && hash) target.scene = { fingerprint: hash };
          return { ...scene, fingerprint: hash, position, target: target.scene ? target : undefined };
        }));
      }
    } catch (error) {
      item.error = error.message;
      if (chapter.story) index.incomplete = true;
    }
  }
  try {
    const current = await invoke('boundBook', libraryId, bookId);
    if (JSON.stringify(current.chapters) !== JSON.stringify(index.sourceBook.chapters)) {
      return { bookId, chapters: [], incomplete: true, error: 'incompleteManuscript' };
    }
  } catch (error) {
    return { bookId, chapters: [], incomplete: true, error: error.message };
  }
  return indexScenes(index);
}

export function indexScenes(index) {
  index.sectionMatches = new Map();
  index.fingerprintMatches = new Map();
  const add = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };
  for (const chapter of index.chapters) {
    for (const scene of chapter.scenes) {
      const match = { chapter, scene };
      for (const id of scene.sectionIds) add(index.sectionMatches, id, match);
      if (scene.fingerprint) add(index.fingerprintMatches, scene.fingerprint, match);
    }
  }
  return index;
}

export function resolveReference(target, index) {
  if (!index || index.error || index.bookId !== target.bookId) return { status: 'unavailable' };
  const chapter = index.chapters.find(item => item.chapter.id === target.chapterId);
  if (!target.scene) return chapter ? { status: 'resolved', chapter }
    : { status: index.incomplete ? 'unavailable' : 'missing' };

  const { sectionId, fingerprint: hash } = target.scene;
  const matches = sectionId ? index.sectionMatches : index.fingerprintMatches;
  const candidates = matches?.get(sectionId || hash) || [];
  if (candidates.length > 1 || candidates[0]?.scene.sectionIds.length > 1) return { status: 'ambiguous' };
  if (index.incomplete) return { status: 'unavailable' };
  if (!candidates.length) return { status: 'missing' };
  return { status: 'resolved', ...candidates[0] };
}

// Multiple portable records can converge on the same live target after a Git merge.
export function indexReferences(records, indexes) {
  const byId = new Map();
  const byTarget = new Map();
  for (const record of records) {
    const result = resolveReference(record.target, indexes.get(record.target.bookId));
    byId.set(record.id, result);
    if (result.status !== 'resolved') continue;
    const target = result.scene || result.chapter;
    if (!byTarget.has(target)) byTarget.set(target, []);
    byTarget.get(target).push(record);
  }
  for (const matches of byTarget.values()) {
    if (matches.length < 2) continue;
    for (const record of matches) byId.set(record.id, { status: 'ambiguous' });
  }
  return { byId, byTarget };
}

export function persistentSceneTarget(record, resolved, index) {
  if (!record?.target.scene?.fingerprint || resolved?.status !== 'resolved') return;
  const { chapter, scene } = resolved;
  if (chapter.chapter.id !== record.target.chapterId || scene?.sectionIds.length !== 1) return;
  const target = { ...record.target, scene: { sectionId: scene.sectionIds[0] } };
  const persistent = resolveReference(target, index);
  if (persistent.status === 'resolved' && persistent.chapter === chapter && persistent.scene === scene) return target;
}
