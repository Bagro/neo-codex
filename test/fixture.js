import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNQjnL6DwADIgG/ofRgsQAAAABJRU5ErkJggg==', 'base64');

export async function jsonFile(location, value) {
  await writeFile(location, JSON.stringify(value));
}

export async function fixture(root) {
  await mkdir(root, { recursive: true });
  await jsonFile(path.join(root, 'library.json'), {
    shelves: [
      { name: 'Sjöar', bookIds: ['book-night', 'book-script', 'book-bound-cover', 'book-night'] },
      { name: 'Forest', bookIds: ['book-forest'] },
      { name: 'Empty shelf', bookIds: [] }
    ]
  });
  const books = {
    'book-night': {
      title: 'Natt över sjön', author: 'Åsa Öberg', chapterOrder: ['ch-p', 'ch-a', 'ch-part', 'ch-b', 'ch-z'],
      chapterKinds: { 'ch-part': 'part' }, chapterTitles: { 'ch-a': 'Ängen' }, prologue: 'ch-p',
      epilogue: 'ch-z', restartNumbering: true, coverMode: 'painted',
      coverArt: { status: 'done', file: 'art-1.png' }, coverImage: 'cover-1.png',
      sectionNotes: { 'ch-a': [{ id: 'sec-one' }] }
    },
    'book-forest': { id: 'book-night', title: 'The Forest', chapterOrder: [], coverImage: 'cover-1.png' },
    'book-script': { title: 'Film', format: 'screenplay', chapterOrder: [] },
    'book-bound-cover': { title: 'Cover', kind: 'cover', chapterOrder: [] },
    'book-unshelved': { title: 'Unshelved', chapterOrder: [], coverSeed: 17 }
  };
  for (const [id, meta] of Object.entries(books)) {
    await mkdir(path.join(root, id, 'chapters'), { recursive: true });
    await jsonFile(path.join(root, id, 'book.json'), meta);
  }
  const night = path.join(root, 'book-night');
  await writeFile(path.join(night, 'art-1.png'), image);
  await writeFile(path.join(root, 'book-forest', 'cover-1.png'), image);
  await writeFile(path.join(night, 'chapters', 'ch-a.html'), [
    '<p data-sec-id="sec-one">Åsa såg <em>sjön</em> &amp; snön<span class="fn" data-note="Footnote">\u200b</span>.</p>',
    '<p class="ghost">Unwritten</p><p><span class="ph-mark">Placeholder</span></p>',
    '<p class="scene-break">***</p>',
    '<p data-sec-id="sec-one">Nästa\u200b scen.</p>',
    '<div><p class="scene-break">***</p></div><p class="scene-break">*** still prose</p>',
    '<iframe src="https://invalid.example/codex-frame"></iframe>',
    '<img src="https://invalid.example/codex-image" onerror="globalThis.codexExecuted=true">',
    '<script>globalThis.codexExecuted=true</script>'
  ].join(''));
  await writeFile(path.join(night, 'chapters', 'ch-b.html'), '');
  await writeFile(path.join(night, 'chapters', 'ch-unused.html'), 'unlisted');
  return root;
}

export async function tree(root, readOnly) {
  const records = [];
  for (const item of (await readdir(root, { withFileTypes: true })).sort((a, b) =>
    a.name < b.name ? -1 : Number(a.name > b.name))) {
    const location = path.join(root, item.name);
    if (readOnly === false) await chmod(location, item.isDirectory() ? 0o700 : 0o600);
    records.push([item.name, item.isDirectory() ? await tree(location, readOnly) : await readFile(location)]);
    if (readOnly === true) await chmod(location, item.isDirectory() ? 0o500 : 0o400);
  }
  return records;
}

export async function savedCodices(root) {
  const directory = path.join(root, 'codices');
  return Promise.all((await readdir(directory)).map(async id =>
    JSON.parse(await readFile(path.join(directory, id, 'codex.json'), 'utf8'))));
}
