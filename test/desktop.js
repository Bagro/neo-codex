import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { fixture, tree } from './fixture.js';
import { openStore } from '../src/main/store.js';
import { workspace } from '../src/main/workspace.js';

const require = createRequire(import.meta.url);
const root = await realpath(await mkdtemp(path.join(tmpdir(), 'neo-codex-desktop-')));
const documents = path.join(root, 'Documents');
const profile = path.join(root, 'profile');
const custom = path.join(root, 'Existing Codex Library');
const migrationLibrary = path.join(root, 'Legacy Codex Library');
const results = [];

async function launch(scenario, localProfile = profile, verify = async () => {}, extraEnv = {}, limit = 25000) {
  console.log(`RUN  ${scenario}`);
  const child = spawn(process.env.NEO_CODEX_TEST_ELECTRON || require('electron'),
    [fileURLToPath(new URL('../', import.meta.url)), '--disable-background-networking'], {
      env: {
        ...process.env,
        NEO_CODEX_DESKTOP_TEST: '1',
        NEO_CODEX_TEST_SCENARIO: scenario,
        NEO_CODEX_TEST_PROFILE: localProfile,
        NEO_CODEX_TEST_DOCUMENTS: documents,
        NEO_CODEX_TEST_CUSTOM: custom,
        NEO_CODEX_TEST_LEGACY: migrationLibrary,
        ...extraEnv
      },
      stdio: 'inherit'
    });
  const timer = setTimeout(() => child.kill('SIGKILL'), limit);
  try {
    const { code, signal } = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    if (code !== 0) throw new Error(`Electron smoke scenario ${scenario} exited with ${signal || code}`);
    await verify();
    results.push(true);
    console.log(`PASS ${scenario}`);
  } catch (error) {
    results.push(false);
    console.error(`FAIL ${scenario}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

try {
  await mkdir(documents);
  const settingsProfile = path.join(root, 'settings-profile');
  const remoteSettingsProfile = path.join(root, 'remote-settings-profile');
  const settingsLibrary = path.join(root, 'Phase 9 Codex Library');
  const mainSource = path.join(root, 'Main Novels');
  const secondSource = path.join(root, 'Side Drafts');
  await fixture(mainSource);
  await mkdir(path.join(secondSource, 'book-side', 'chapters'), { recursive: true });
  await writeFile(path.join(secondSource, 'book-side', 'book.json'), JSON.stringify({
    id: 'book-side', title: 'Side Book', author: 'A. Writer', chapterOrder: ['ch-1']
  }));
  await writeFile(path.join(secondSource, 'book-side', 'chapters', 'ch-1.html'), '<p>Side story prose.</p>');
  const mainSourceBefore = await tree(mainSource);
  const secondSourceBefore = await tree(secondSource);
  await mkdir(settingsProfile);
  await mkdir(remoteSettingsProfile);
  const settingsRun = await workspace(settingsProfile, documents, { standalone: true });
  await settingsRun('chooseCodex', settingsLibrary);
  await settingsRun('language', 'en');
  const englishCodex = await settingsRun('changeCodex', null, 'English Codex', { language: 'en' });
  const legacyCodex = await settingsRun('changeCodex', null, 'Legacy Codex');
  await settingsRun('openStory', englishCodex);
  await settingsRun('selectSource', mainSource);
  await settingsRun('availableBooks');
  await settingsRun('addBook', 'book-night');
  await settingsRun('changeRecord', englishCodex, 'entities', null, null, {
    type: 'character', name: 'Aria Stone', aliases: [], description: 'Detailed notes.\n'.repeat(80), bookIds: []
  });
  await settingsRun('changeRecord', englishCodex, 'entities', null, null, {
    type: 'event', name: 'Harbour Bell', aliases: [], description: '', bookIds: [],
    moment: { date: '1924-10-28' }, manuscriptIds: []
  });
  await settingsRun('closeStory');
  const remoteRun = await workspace(remoteSettingsProfile, documents, { standalone: true });
  await remoteRun('chooseCodex', settingsLibrary);
  await remoteRun('openStory', legacyCodex);
  await remoteRun('selectSource', secondSource);
  await remoteRun('availableBooks');
  await remoteRun('addBook', 'book-side');
  await remoteRun('closeStory');
  for (const scenario of ['phase9-settings', 'phase9-returning']) {
    await launch(scenario, settingsProfile, async () => {
      assert.deepEqual(await tree(mainSource), mainSourceBefore);
      assert.deepEqual(await tree(secondSource), secondSourceBefore);
    }, { NEO_CODEX_TEST_SECOND_SOURCE: secondSource });
  }

  const associationLibrary = path.join(root, 'Association Codex Library');
  const associationProfile = path.join(root, 'association-profile');
  await mkdir(associationProfile);
  const associationRun = () => workspace(associationProfile, documents, { standalone: true });
  let associations = await associationRun();
  await associations('chooseCodex', associationLibrary);
  await associations('language', 'en');
  const story = await associations('changeCodex', null, 'Association story');
  const otherStory = await associations('changeCodex', null, 'Other association story');
  await associations('openStory', otherStory);
  await associations('selectSource', mainSource);
  await associations('availableBooks');
  await associations('addBook', 'book-unshelved');
  await associations('openStory', story);
  await associations('availableBooks');
  await associations('addBook', 'book-night');
  await associations('addBook', 'book-forest');
  const { libraryId: associationId, books: associationBooks } = await associations('records');
  const nightBinding = associationBooks.find(book => book.folderId === 'book-night');
  await associations('removeBook', associationBooks.find(book => book.folderId === 'book-forest').id);
  await associations('changeRecord', associationId, 'entities', null, null, {
    type: 'character', name: 'Existing character', aliases: [], description: '', bookIds: []
  });
  const associationStore = await openStore(associationLibrary, () => []);
  const { entities: existing } = await associationStore.records(story);
  await launch('entity-associations', associationProfile);
  const { entities: beforeJoiningBook } = await associationStore.records(story);
  assert.deepEqual(beforeJoiningBook.filter(entity => entity.id === existing[0].id), existing);

  associations = await associationRun();
  await associations('openStory', story);
  await associations('selectSource', secondSource);
  await associations('availableBooks');
  await associations('addBook', 'book-side');
  await associations('activate', nightBinding.sourceId);
  await launch('entity-associations-returning', associationProfile, async () => {
    const { entities } = await associationStore.records(story);
    assert.deepEqual(entities.filter(entity => entity.type === 'character'), beforeJoiningBook);
    assert.deepEqual(await tree(mainSource), mainSourceBefore);
    assert.deepEqual(await tree(secondSource), secondSourceBefore);
  });

  const imageProfile = path.join(root, 'images-profile');
  const imageLibrary = path.join(root, 'Image Codex Library');
  const imageSource = path.join(root, 'Phase 8 NEO Library');
  await fixture(imageSource);
  const imageSourceBefore = await tree(imageSource);
  await mkdir(imageProfile);
  const imageRun = await workspace(imageProfile, documents, { standalone: true });
  await imageRun('chooseCodex', imageLibrary);
  await imageRun('language', 'en');
  const imageCodex = await imageRun('changeCodex', null, 'Copper Coast');
  await imageRun('changeCodex', null, 'Default Stories');
  await imageRun('changeCodex', null, 'Midnight Archive');
  await imageRun('openStory', imageCodex);
  await imageRun('selectSource', imageSource);
  await imageRun('availableBooks');
  await imageRun('addBook', 'book-night');
  for (const [type, name, description] of [
    ['character', 'Mira Vale', 'Mira charts the coastline from the old signal station. She keeps a journal of tides and writes a weather report before each voyage.'],
    ['location', 'Copper Inlet', 'The inlet opens between two low ridges. At dusk the pilot boats follow the last strip of sunlight into the harbour.'],
    ['object', 'Signal Lantern', 'A brass lantern with a weathered handle. The glass is tinted ochre so its signal stands out from nearby lights.']
  ]) {
    await imageRun('changeRecord', imageCodex, 'entities', null, null,
      { type, name, aliases: [], description, bookIds: [] });
  }
  for (const scenario of ['phase8-images', 'phase8-returning']) {
    await launch(scenario, imageProfile, async () => assert.deepEqual(await tree(imageSource), imageSourceBefore));
  }

  const planningLibrary = path.join(root, 'Planning Codex Library');
  const planningProfile = path.join(root, 'planning-profile');
  const planning = await openStore(planningLibrary, () => []);
  const planningId = await planning.changeCodex(null, 'The Salt Archive');
  const { id: planningLibraryId } = (await planning.load()).data;
  const planned = (name, date, time) => planning.changeRecord(planningLibraryId, 'entities', null, null, {
    type: 'event', name, aliases: [], description: '', bookIds: [], manuscriptIds: [],
    ...(date ? { moment: { date, ...(time ? { time } : {}) } } : {})
  }, { codexId: planningId });
  const authoredTimeline = (name, order, entryIds) => planning.changeRecord(planningLibraryId, 'timelines', null, null,
    { name, mode: 'manual', order, entryIds }, { codexId: planningId });
  for (const [type, name] of [['character', 'Archive keeper'], ['location', 'Salt coast'], ['object', 'Signal lamp']]) {
    await planning.changeRecord(planningLibraryId, 'entities', null, null,
      { type, name, aliases: [], description: '', bookIds: [] }, { codexId: planningId });
  }
  const founding = await planned('First beacon', '0125-01-01');
  const discovery = await planned('Survey reaches the old coast', '1184-02-29');
  const truce = await planned('Treaty of the three shores', '3400-06-07');
  const reconstruction = await planned('The eastern quay is rebuilt', '4800-05-01');
  const last = await planned('Last signal from the salt coast', '8410-05-16');
  await authoredTimeline('Foundations', '2', [founding, truce, discovery]);
  await authoredTimeline('Dynasties', '4', [truce, reconstruction, last]);
  const date = '1924-10-28';
  const dawn = await planned('Harbour lanterns extinguished', date, '06:20');
  const barge = await planned('Barge reaches the quay', date, '09:30');
  const meeting = await planned('Council convenes', date, '13:35');
  const exchange = await planned('Ledger changes hands', date, '19:42');
  const dayOnly = await planned('Storm warning issued', date);
  const undated = await planned('Sign the harbour charter');
  const undatedTwo = await planned('Appoint a keeper for the vault');
  const long = await planned('A letter arrives from the customs house on the eastern edge of the abandoned trading district', date, '21:00');
  const dense = [];
  for (let i = 0; i < 45; i++) dense.push(await planned('Manifest received · pier ' + (i + 1), date, '10:12'));
  await authoredTimeline('Harbour watch', '6', [dawn, barge, meeting, dayOnly, exchange, undated, ...dense]);
  await authoredTimeline('Council and envoys', '8', [meeting, exchange, undatedTwo, long]);
  await mkdir(planningProfile);
  await writeFile(path.join(planningProfile, 'settings.json'), JSON.stringify({
    version: 1, codex: planningLibrary, paths: {}, language: 'en', theme: 'paper'
  }));
  await launch('phase7-planning', planningProfile);
  const planningAfter = await tree(planningLibrary);
  await launch('phase7-returning', planningProfile, async () => assert.deepEqual(await tree(planningLibrary), planningAfter));

  const chronologyProfile = path.join(root, 'chronology-profile');
  const chronologyLibrary = path.join(root, 'Chronology Codex Library');
  const chronologySource = await fixture(path.join(root, 'Chronology Novels'));
  const chronologyMetadata = path.join(chronologySource, 'book-night', 'book.json');
  const chronologyBook = JSON.parse(await readFile(chronologyMetadata));
  await writeFile(chronologyMetadata, JSON.stringify({ ...chronologyBook, chapterOrder: ['ch-a'] }));
  await writeFile(path.join(chronologySource, 'book-night', 'chapters', 'ch-a.html'),
    '<p data-sec-id="sec-one">Lea carried the Lantern back to the Depot.</p>');
  await mkdir(chronologyProfile);
  const chronology = await workspace(chronologyProfile, documents, { standalone: true });
  await chronology('chooseCodex', chronologyLibrary);
  await chronology('language', 'en');
  const chronologyId = await chronology('changeCodex', null, 'Chronology story');
  const otherChronologyId = await chronology('changeCodex', null, 'Other chronology', { language: 'sv' });
  await chronology('openStory', chronologyId);
  await chronology('selectSource', chronologySource);
  await chronology('availableBooks');
  await chronology('addBook', 'book-night');
  await chronology('addBook', 'book-forest');
  const boundBooks = (await chronology('records')).books;
  const chronologyBookA = boundBooks.find(book => book.folderId === 'book-night').id;
  const chronologyBookB = boundBooks.find(book => book.folderId === 'book-forest').id;
  const makeEntity = (codex, type, name, extra = {}) => chronology('changeRecord', codex, 'entities', null, null,
    { type, name, aliases: [], description: '', bookIds: [], ...extra });
  const addChronology = (type, name, extra) => makeEntity(chronologyId, type, name, extra);
  const lea = await addChronology('character', 'Lea', { birthDate: '2000-02-29', bookIds: [chronologyBookA], aliases: ['Lookout'] });
  const early = await addChronology('character', 'Early keeper', { birthDate: '0100-01-01' });
  const siv = await addChronology('character', 'Siv');
  const depot = await addChronology('location', 'Depot', { bookIds: [chronologyBookA] });
  const lantern = await addChronology('object', 'Lantern', { bookIds: [chronologyBookA] });
  const addEvent = (name, bookId, date, time) => addChronology('event', name, {
    manuscriptIds: [], bookIds: [bookId], ...(date ? { moment: { date, ...(time ? { time } : {}) } } : {})
  });
  const arrival = await addEvent('First Bell', chronologyBookA, '2010-03-01', '10:00');
  const secondBell = await addEvent('Second Bell', chronologyBookA, '2010-03-01', '10:00');
  const birth = await addEvent('Lea is born', chronologyBookA, '2000-02-29');
  const letter = await addEvent('Winter Letter', chronologyBookB, '1970-01-01');
  const report = await addEvent('Unsent report', chronologyBookA);
  const unsorted = await addEvent('Unsorted list', chronologyBookA);
  for (const [event, related] of [[arrival, [lea, depot, lantern]], [secondBell, [lea, depot]], [birth, [lea]],
    [report, [lea, depot, lantern]]]) {
    for (const id of related) await chronology('changeRecord', chronologyId, 'relationships', null, null,
      { entityIds: [event, id], descriptions: {} });
  }
  await chronology('changeRecord', chronologyId, 'manuscript', null, null, {
    target: { bookId: chronologyBookA, chapterId: 'ch-a' }, moment: { date: '2004-02-29' }
  });
  const addTrack = (name, order, entryIds) => chronology('changeRecord', chronologyId, 'timelines', null, null,
    { name, mode: 'manual', order, entryIds });
  const watch = await addTrack('Bell watch', '3', [arrival, secondBell, report, unsorted]);
  const history = await addTrack('Earlier history', '6', [birth, letter]);
  const chronologyLibraryId = (await chronology('openStory', chronologyId)).libraryId;
  await chronology('closeStory');
  await chronology('openStory', otherChronologyId);
  const otherLea = await makeEntity(otherChronologyId, 'character', 'Lea', { birthDate: '1997-04-04' });
  await chronology('closeStory');
  const chronologySettings = path.join(chronologyProfile, 'settings.json');
  const savedChronologySettings = JSON.parse(await readFile(chronologySettings));
  savedChronologySettings.theme = 'dark';
  savedChronologySettings.workspaces = { [chronologyLibraryId]: { [chronologyId]: {
    activeView: 'timeline', timeline: { kinds: ['birth'], tracks: ['main', watch, history] }
  } } };
  await writeFile(chronologySettings, JSON.stringify(savedChronologySettings));
  const sourceBefore = await tree(chronologySource);
  const chronologyBefore = await tree(chronologyLibrary);
  const checkChronology = async () => assert.deepEqual(await tree(chronologySource), sourceBefore);
  const checkAgeSelections = async expected => {
    const { workspaces } = JSON.parse(await readFile(chronologySettings));
    const saved = workspaces[chronologyLibraryId];
    assert.deepEqual(saved[chronologyId].timeline.ageCharacterIds.toSorted(), expected.toSorted());
    assert.deepEqual(saved[otherChronologyId].timeline.ageCharacterIds, [otherLea]);
  };
  await launch('phase91-timelines', chronologyProfile, async () => {
    await checkChronology();
    assert.deepEqual(await tree(chronologyLibrary), chronologyBefore);
    await checkAgeSelections([early, lea, siv]);
  });

  await chronology('openStory', chronologyId);
  const altered = (await chronology('records')).entities.find(entity => entity.id === lea);
  await chronology('changeRecord', chronologyId, 'entities', lea, altered.revision,
    { type: altered.type, name: altered.name, aliases: altered.aliases, description: altered.description,
      bookIds: altered.bookIds, birthDate: '2004-02-29' });
  const deleted = (await chronology('records')).entities.find(entity => entity.id === early);
  await chronology('changeRecord', chronologyId, 'entities', early, deleted.revision, null);
  const chronologyAfterEdits = await tree(chronologyLibrary);
  await launch('phase91-timelines-returning', chronologyProfile, async () => {
    await checkChronology();
    assert.deepEqual(await tree(chronologyLibrary), chronologyAfterEdits);
    await checkAgeSelections([lea, siv]);
  });

  const shutdownLibrary = path.join(root, 'Shutdown Codex Library');
  await cp(planningLibrary, shutdownLibrary, { recursive: true });
  for (const scenario of ['shutdown-window', 'shutdown-timeline-writes', 'shutdown-quit']) {
    const shutdownProfile = path.join(root, scenario);
    await mkdir(shutdownProfile);
    await writeFile(path.join(shutdownProfile, 'settings.json'), JSON.stringify({
      version: 1, codex: shutdownLibrary, paths: {}, language: 'en', theme: 'paper'
    }));
    await launch(scenario, shutdownProfile);
  }
  assert.deepEqual(await tree(planningLibrary), planningAfter);

  await launch('standalone', path.join(root, 'standalone-profile'));
  await rm(path.join(documents, 'NEO Codex Library'), { recursive: true });
  await fixture(path.join(documents, 'NEO Library'));
  await launch('first');
  await launch('returning');
  await cp(path.join(documents, 'NEO Codex Library'), custom, { recursive: true });
  const before = await tree(custom);
  await launch('custom', path.join(root, 'second-profile'), async () => {
    assert.deepEqual(await tree(custom), before);
  });
  const brokenProfile = path.join(root, 'broken-profile');
  await mkdir(brokenProfile);
  await writeFile(path.join(brokenProfile, 'settings.json'), '{');
  await launch('recovery', brokenProfile);

  const source = path.join(documents, 'NEO Library');
  const night = path.join(source, 'book-night', 'chapters', 'ch-a.html');
  await writeFile(night, (await readFile(night, 'utf8')) +
    '<p>A&#x30a;<em>sa</em> <strong>Öberg</strong> såg ljuset<span class="fn">Footnote</span>.</p><p>Åsas och Asa.</p>' +
    '<p>North <em>Harbour</em> låg norrut. North Harbour’s light was off. North was on the map.</p>');
  await writeFile(path.join(path.dirname(night), 'ch-p.html'), '');
  await writeFile(path.join(path.dirname(night), 'ch-part.html'), '');
  await writeFile(path.join(path.dirname(night), 'ch-z.html'), '');
  const forest = path.join(source, 'book-forest');
  const metadata = path.join(forest, 'book.json');
  await writeFile(metadata, JSON.stringify({
    ...JSON.parse(await readFile(metadata, 'utf8')), chapterOrder: ['ch-f']
  }));
  await writeFile(path.join(forest, 'chapters', 'ch-f.html'),
    '<p>M\u200bS. <em>LAKE</em> turned. Ms. Lakewood stayed.</p>');
  const portable = path.join(documents, 'NEO Codex Library');
  const original = await tree(portable);
  let updated;
  await launch('phase2', profile, async () => {
    updated = await tree(portable);
    assert.deepEqual(updated.filter(([name]) => name !== 'codices'), original.filter(([name]) => name !== 'codices'));
  });
  await launch('phase2-returning', profile, async () => {
    assert.deepEqual(await tree(portable), updated);
  });
  await launch('phase2-finalization');

  // Use one outlined scene and distinct unoutlined prose for the story workflow.
  await writeFile(night, (await readFile(night, 'utf8')).replace('data-sec-id="sec-one">Nästa', '>Nästa'));
  await writeFile(path.join(path.dirname(night), 'ch-b.html'),
    '<p>Nils Eriksson returned to the harbour.</p>');
  await writeFile(path.join(forest, 'chapters', 'ch-f.html'), '<p>' + 'Long manuscript excerpt. '.repeat(60) + '</p>');
  await launch('phase3');
  const authored = await tree(portable);
  const marker = '<p class="scene-break">***</p>';
  const novelMetadata = path.join(path.dirname(path.dirname(night)), 'book.json');
  const novel = JSON.parse(await readFile(novelMetadata, 'utf8'));
  novel.chapterOrder = ['ch-z', 'ch-b', 'ch-a', 'ch-part', 'ch-p'];
  novel.sectionNotes = { 'ch-b': [{ id: 'sec-one' }] };
  await writeFile(novelMetadata, JSON.stringify(novel));
  await writeFile(night, '<p>Repeated chorus.</p>' + marker + '<p>Nils Eriksson returned to the harbour.</p>');
  await writeFile(path.join(path.dirname(night), 'ch-b.html'),
    '<p>A new opening.</p>' + marker + '<p data-sec-id="sec-one">Moved outlined scene, edited.</p>');
  await writeFile(path.join(path.dirname(night), 'ch-z.html'), '<p>Repeated chorus.</p>');
  await launch('phase3-moved', profile, async () => {
    assert.deepEqual(await tree(portable), authored);
  });
  await launch('isolation');

  novel.sectionNotes['ch-b'].push({ id: 'sec-new' });
  await writeFile(novelMetadata, JSON.stringify(novel));
  await writeFile(night, '<p>Repeated chorus.</p>');
  await writeFile(path.join(path.dirname(night), 'ch-b.html'),
    '<p data-sec-id="sec-new">Nils Eriksson returned to the harbour.</p>' + marker +
    '<p data-sec-id="sec-one">Moved outlined scene, edited.</p>');
  await launch('phase3-promotion');

  const legacy = await openStore(migrationLibrary, () => [], { legacy: true });
  const legacyState = await legacy.load();
  await writeFile(path.join(migrationLibrary, 'library.before-codices.json'), legacyState.metadata);
  const sourceId = await legacy.addSource(legacyState);
  await legacy.syncBindings(await legacy.load(), sourceId, [
    { id: 'book-a', title: 'Book A' }, { id: 'book-b', title: 'Book B' }
  ]);
  const { books, libraryId } = await legacy.records();
  const id = await legacy.changeRecord(libraryId, 'entities', null, null, {
    type: 'character', name: 'Preserved character', aliases: ['Original'], description: '', bookIds: []
  });
  const endpoints = [];
  for (const book of books) {
    endpoints.push(await legacy.changeRecord(libraryId, 'entities', null, null, {
      type: 'character', name: book.lastKnownTitle + ' character', aliases: [], description: '', bookIds: [book.id]
    }));
  }
  await legacy.changeRecord(libraryId, 'relationships', null, null, { entityIds: endpoints, descriptions: {} });
  const migrating = path.join(root, 'migration-profile');
  await mkdir(migrating);
  await writeFile(path.join(migrating, 'settings.json'), JSON.stringify({
    version: 1, codex: migrationLibrary, paths: {}, language: 'en'
  }));
  const record = path.join(migrationLibrary, 'entities', id + '.json');
  const bytes = await readFile(record);
  await launch('migration', migrating, async () => {
    const backups = await readdir(migrating);
    const backup = backups.find(name => name.startsWith('neo-codex-layout-backup-') && !name.endsWith('.json'));
    assert.ok(backups.includes(backup + '.verified.json'));
    assert.deepEqual(await readFile(path.join(migrating, backup, 'entities', id + '.json')), bytes);
    const [codexId] = await readdir(path.join(migrationLibrary, 'codices'));
    const moved = JSON.parse(await readFile(path.join(migrationLibrary, 'codices', codexId, 'entities', id + '.json')));
    assert.deepEqual(moved, { ...JSON.parse(bytes), codexId });
    await assert.rejects(readFile(record), { code: 'ENOENT' });
  });

  const workspaceLibrary = path.join(root, 'Workspace Codex Library');
  const workspaceProfile = path.join(root, 'workspace-profile');
  const workspaces = await openStore(workspaceLibrary, () => []);
  const firstWorkspace = await workspaces.changeCodex(null, 'First workspace');
  const secondWorkspace = await workspaces.changeCodex(null, 'Second workspace');
  const workspaceLibraryId = (await workspaces.load()).data.id;
  const addWorkspaceEntity = (codexId, type, name, extra = {}) => workspaces.changeRecord(
    workspaceLibraryId, 'entities', null, null, { type, name, aliases: [], description: '', bookIds: [], ...extra },
    { codexId }
  );
  for (let index = 1; index <= 36; index++) {
    await addWorkspaceEntity(firstWorkspace, 'character', 'Keeper ' + String(index).padStart(2, '0'),
      index === 1 ? { description: 'A long reference entry.\n'.repeat(90) } : {});
  }
  await addWorkspaceEntity(firstWorkspace, 'location', 'Harbour');
  await addWorkspaceEntity(firstWorkspace, 'event', 'Standalone event', { moment: { date: '1931-03-01' }, manuscriptIds: [] });
  await addWorkspaceEntity(secondWorkspace, 'character', 'Second keeper');
  await mkdir(workspaceProfile);
  await writeFile(path.join(workspaceProfile, 'settings.json'), JSON.stringify({
    version: 1, codex: workspaceLibrary, paths: {}, language: 'en'
  }));
  const workspaceBefore = await tree(workspaceLibrary);
  await launch('preferences-switching', workspaceProfile, async () => {
    assert.deepEqual(await tree(workspaceLibrary), workspaceBefore);
  });
  await launch('preferences-returning', workspaceProfile, async () => {
    assert.deepEqual(await tree(workspaceLibrary), workspaceBefore);
  });
  const selected = (await workspaces.records(firstWorkspace)).entities.find(entity => entity.name === 'Keeper 01');
  await workspaces.changeRecord(workspaceLibraryId, 'entities', selected.id, selected.revision, null,
    { codexId: firstWorkspace });
  const afterDeletion = await tree(workspaceLibrary);
  await launch('preferences-invalid', workspaceProfile, async () => {
    assert.deepEqual(await tree(workspaceLibrary), afterDeletion);
  });

  const mapLibrary = path.join(root, 'Map Codex Library');
  const mapProfile = path.join(root, 'map-profile');
  const graph = await openStore(mapLibrary, () => []);
  const mapCodex = await graph.changeCodex(null, 'Map story');
  const foreignCodex = await graph.changeCodex(null, 'Other map story');
  const { id: mapLibraryId } = (await graph.load()).data;
  const add = (type, name, extra = {}) => graph.changeRecord(mapLibraryId, 'entities', null, null,
    { type, name, aliases: [], description: '', bookIds: [], ...extra }, { codexId: mapCodex });
  const link = (a, b, descriptions = {}) => graph.changeRecord(mapLibraryId, 'relationships', null, null,
    { entityIds: [a, b], descriptions }, { codexId: mapCodex });
  const origin = await add('character', 'Cartographer 01', { description: 'Original notes.\n'.repeat(90) });
  const place = await add('location', 'North Harbour');
  const object = await add('object', 'Å'.repeat(512));
  const event = await add('event', 'Crossing', { manuscriptIds: [] });
  await add('event', 'Unconnected event', { manuscriptIds: [] });
  await link(origin, place, { [origin]: 'Visited', [place]: 'Hosted' });
  await link(origin, place, { [origin]: 'Mapped the shoreline', [place]: 'Was mapped by' });
  await link(origin, place);
  await link(origin, object, { [origin]: 'Recovered ' + 'from the harbour '.repeat(27) + 'intact' });
  await link(origin, event, { [event]: 'Witnessed by' });
  await link(place, event);
  for (let index = 2; index <= 25; index++) {
    const person = await add('character', 'Cartographer ' + String(index).padStart(2, '0'));
    await link(origin, person);
  }
  const missing = await add('character', 'Deleted endpoint');
  const unavailable = await add('object', 'Unreadable endpoint');
  const foreign = await add('location', 'Foreign endpoint');
  for (const id of [missing, unavailable, foreign]) await link(origin, id);
  const entityFile = id => path.join(mapLibrary, 'codices', mapCodex, 'entities', id + '.json');
  await unlink(entityFile(missing));
  await writeFile(entityFile(unavailable), '{');
  const foreignRecord = JSON.parse(await readFile(entityFile(foreign), 'utf8'));
  await mkdir(path.join(mapLibrary, 'codices', foreignCodex, 'entities'));
  await writeFile(path.join(mapLibrary, 'codices', foreignCodex, 'entities', foreign + '.json'),
    JSON.stringify({ ...foreignRecord, codexId: foreignCodex }));
  await unlink(entityFile(foreign));
  await mkdir(mapProfile);
  await writeFile(path.join(mapProfile, 'settings.json'), JSON.stringify({
    version: 1, codex: mapLibrary, paths: {}, language: 'en'
  }));
  const mapBefore = await tree(mapLibrary);
  await launch('relationship-map', mapProfile, async () => {
    assert.deepEqual(await tree(mapLibrary), mapBefore);
    const settings = JSON.parse(await readFile(path.join(mapProfile, 'settings.json'), 'utf8'));
    assert.doesNotMatch(JSON.stringify(settings), /"(?:relationshipMap|zoom|graph)":/u);
  });
  const overviewDocuments = path.join(root, 'Overview Documents');
  const overviewLibrary = path.join(overviewDocuments, 'NEO Codex Library');
  const overviewProfile = path.join(root, 'overview-profile');
  await mkdir(overviewDocuments);
  await mkdir(overviewProfile);
  const overviewRun = await workspace(overviewProfile, overviewDocuments, { standalone: true });
  await overviewRun('setupDefault');
  const overviewId = await overviewRun('changeCodex', null, 'Copper Inlet');
  const outsideId = await overviewRun('changeCodex', null, 'Outside story');
  await overviewRun('changeCodex', null, 'Empty story');
  await overviewRun('openStory', outsideId);
  const overviewEntity = (codex, type, name, extra = {}) => overviewRun('changeRecord', codex, 'entities', null, null,
    { type, name, aliases: [], description: '', bookIds: [], ...extra });
  await overviewEntity(outsideId, 'character', 'Outside this story');
  await overviewRun('openStory', overviewId);
  await overviewRun('selectSource', source);
  await overviewRun('availableBooks');
  await overviewRun('addBook', 'book-night');
  await overviewRun('addBook', 'book-forest');
  const [bookA, bookB] = (await overviewRun('records')).books.map(({ id }) => id);
  const addOverview = (type, name, extra) => overviewEntity(overviewId, type, name, extra);
  const ivo = await addOverview('character', 'Ivo', { bookIds: [bookA] });
  const mira = await addOverview('character', 'Mira', { bookIds: [bookB], aliases: ['Channel Cartographer'] });
  const harbor = await addOverview('location', 'Copper Inlet Harbour');
  const compass = await addOverview('object', 'Brass compass');
  const rescue = await addOverview('event', 'Rescue at dusk', { manuscriptIds: [] });
  const visitor = await addOverview('character', 'Tavi');
  const tower = await addOverview('location', 'Signal tower');
  const notebook = await addOverview('object', 'Signal log');
  await addOverview('event', 'Solitary entry', { manuscriptIds: [] });
  const missingOverview = await addOverview('event', 'Missing event', { manuscriptIds: [] });
  const unavailableOverview = await addOverview('object', 'Unavailable object');
  const relate = (a, b, descriptions = {}) => overviewRun('changeRecord', overviewId, 'relationships', null, null,
    { entityIds: [a, b], descriptions });
  await relate(ivo, mira, { [ivo]: 'Mentor', [mira]: 'Rival' });
  await relate(ivo, mira, { [ivo]: 'Navigator', [mira]: 'Captain' });
  await relate(ivo, mira);
  await relate(ivo, harbor, { [ivo]: 'Home port' });
  await relate(ivo, compass, { [compass]: 'Owner' });
  await relate(mira, rescue, { [rescue]: 'Witness' });
  await relate(harbor, rescue, { [harbor]: 'Scene of the rescue' });
  await relate(visitor, tower, { [visitor]: 'Lookout' });
  await relate(tower, notebook, { [notebook]: 'Stored here' });
  await relate(mira, missingOverview, { [mira]: 'Last sighting' });
  await relate(notebook, unavailableOverview);
  await unlink(path.join(overviewLibrary, 'codices', overviewId, 'entities', missingOverview + '.json'));
  const unavailableFile = path.join(overviewLibrary, 'codices', overviewId, 'entities', unavailableOverview + '.json');
  const validOverviewRecord = await readFile(unavailableFile);
  await writeFile(unavailableFile, '{');
  await overviewRun('language', 'en');
  const overviewBefore = await tree(overviewLibrary);
  const layoutFile = path.join(overviewLibrary, 'codices', overviewId, 'relationship-layout.json');
  let addedFile;
  function remaining(tree, omit) {
    return tree.flatMap(([name, contents]) => name === omit[0]
      ? omit.length > 1 ? [[name, remaining(contents, omit.slice(1))]] : []
      : [[name, contents]]);
  }
  await launch('relationship-overview', overviewProfile, async () => {
    const saved = JSON.parse(await readFile(layoutFile, 'utf8'));
    assert.deepEqual(Object.keys(saved.positions), [ivo]);
    const added = (await overviewRun('records')).entities.find(entity => entity.name === 'New survey station');
    assert.ok(added);
    addedFile = ['codices', overviewId, 'entities', added.id + '.json'];
    const authored = remaining(await tree(overviewLibrary), ['codices', overviewId, 'relationship-layout.json']);
    assert.deepEqual(remaining(authored, addedFile), overviewBefore);
  });
  const settings = JSON.parse(await readFile(path.join(overviewProfile, 'settings.json'), 'utf8'));
  const view = settings.workspaces[(await overviewRun('records')).codexLibraryId][overviewId].relationships.view;
  await launch('relationship-overview-returning', overviewProfile, async () => {
    assert.deepEqual(JSON.parse(await readFile(layoutFile, 'utf8')).positions, {});
    const authored = remaining(await tree(overviewLibrary), ['codices', overviewId, 'relationship-layout.json']);
    assert.deepEqual(remaining(authored, addedFile), overviewBefore);
  }, { NEO_CODEX_TEST_OVERVIEW_VIEW: JSON.stringify(view) });

  await writeFile(unavailableFile, validOverviewRecord);
  const timelineChapter = path.join(path.dirname(night), 'ch-b.html');
  await writeFile(timelineChapter, (await readFile(timelineChapter, 'utf8')) + '<p>The Channel Cartographer’s report reached the harbour.</p>');
  await launch('phase7-manuscript', overviewProfile);
  const timelinesAfter = await tree(overviewLibrary);
  await launch('phase7-manuscript-returning', overviewProfile, async () => {
    assert.deepEqual(await tree(overviewLibrary), timelinesAfter);
  });

  {
    // Documentation scenarios share one synthetic library and profile.
    const documentationLibrary = path.join(root, 'Documentation Codex Library');
    const documentationProfile = path.join(root, 'documentation-profile');
    const documentationSource = path.join(root, 'Documentation Novels');
    await fixture(documentationSource);
    await mkdir(documentationProfile);
    const documentation = await workspace(documentationProfile, documents, { standalone: true });
    await documentation('chooseCodex', documentationLibrary);
    await documentation('language', 'en');
    const storyCodex = await documentation('changeCodex', null, 'Documentation story', { language: 'en' });
    await documentation('openStory', storyCodex);
    await documentation('selectSource', documentationSource);
    await documentation('availableBooks');
    await documentation('addBook', 'book-night');
    const storyRecords = await documentation('records');
    const author = (collection, fields) =>
      documentation('changeRecord', storyRecords.libraryId, collection, null, null, fields);
    const ivo = await author('entities', { name: 'Ivo', type: 'character', aliases: [], description: '', bookIds: [] });
    const fall = await author('entities', { name: 'Fall of the bridge', type: 'event', aliases: [], description: '',
      bookIds: [], manuscriptIds: [], moment: { date: '0412-03-05' } });
    await author('relationships', { entityIds: [ivo, fall], descriptions: {} });
    await author('timelines', { name: 'World history', mode: 'manual', entryIds: [fall], order: '2' });
    await author('timelines', { name: 'Ivo', mode: 'entity', entityId: ivo, entryIds: [], order: '4' });
    const sourceBefore = await tree(documentationSource);
    const documentationEnv = { NEO_CODEX_TEST_DOCUMENTATION: documentationLibrary };
    const documentFiles = () => readdir(path.join(documentationLibrary, 'codices', storyCodex, 'documents'));
    for (const scenario of ['writing', 'preview', 'returning', 'timeline', 'conflicts']) {
      await launch('documentation-' + scenario, documentationProfile, async () => {
        assert.deepEqual(await tree(documentationSource), sourceBefore);
        assert.deepEqual((await documentFiles()).filter(name => !name.endsWith('.md')), []);
      }, documentationEnv);
    }
    await launch('documentation-close', documentationProfile, async () => {
      const saved = await Promise.all((await documentFiles()).map(name =>
        readFile(path.join(documentationLibrary, 'codices', storyCodex, 'documents', name), 'utf8')));
      assert.ok(saved.some(text => text.includes('Saved on close.')));
    }, documentationEnv);
    await launch('documentation-long', documentationProfile, undefined, documentationEnv, 60000);
  }

} finally {
  const passed = results.filter(Boolean).length;
  console.log(`Desktop smoke scenarios executed: ${results.length} | Passed: ${passed} | Failed: ${results.length - passed}`);
  await rm(root, { force: true, recursive: true });
}
