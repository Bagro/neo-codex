const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

export function mentionMatcher(names) {
  const aliases = [...new Set(names.map(name => name.trim().normalize('NFC').replace(/\s+/gu, ' ')))]
    .filter(Boolean).sort((a, b) => b.length - a.length)
    .map(name => name.split(' ').map(escape).join('\\s+'));
  if (!aliases.length) return () => [];
  // Prefer the longest matching name at a given start. A passage is counted once
  // when a shorter alias overlaps a match already found.
  const pattern = new RegExp(`(?<!${word})(?:${aliases.join('|')})(?!${word})`, 'giu');
  return original => {
    const text = original.normalize('NFC');
    const offsets = text === original ? null : [];
    if (offsets) {
      let normalizedOffset = 0;
      for (const { index, segment } of graphemes.segment(original)) {
        const length = segment.normalize('NFC').length;
        for (let cursor = 0; cursor < length; cursor++) {
          offsets[normalizedOffset++] = [index, index + segment.length];
        }
      }
    }
    return Array.from(text.matchAll(pattern), match => {
      const first = match.index;
      const last = first + match[0].length;
      return { start: offsets?.[first][0] ?? first, end: offsets?.[last - 1][1] ?? last };
    });
  };
}

export function excerpt(text, { start, end }, length = 55) {
  const leading = Array.from(text.slice(Math.max(0, start - length * 2), start)).slice(-length).join('');
  const trailing = Array.from(text.slice(end, end + length * 2)).slice(0, length).join('');
  return {
    before: (start > leading.length ? '…' : '') + leading.trimStart(),
    match: text.slice(start, end),
    after: trailing.trimEnd() + (end + trailing.length < text.length ? '…' : '')
  };
}
