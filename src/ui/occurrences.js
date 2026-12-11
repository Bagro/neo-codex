const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

export function entityMentionMatcher({ type, name, aliases }) {
  const names = [name, ...aliases];
  if (type === 'character') names.push(name.trim().split(/\s+/u, 1)[0]);
  return mentionMatcher(names);
}

export function mentionMatcher(names) {
  const terms = [...new Set(names.map(name => name.trim().normalize('NFC').replace(/\s+/gu, ' ')))]
    .filter(Boolean).sort((a, b) => b.length - a.length)
    .map(name => name.split(' ').map(escape).join('\\s+'));
  if (!terms.length) return () => [];
  // Accept apostrophe-s, a trailing apostrophe after s/x/z, or a bare genitive s.
  const possessive = "(?:['’]s|(?<=[sxz])['’]|(?<![sxz])s)?";
  // Look ahead so a longer term can win even when it starts inside another match.
  const pattern = new RegExp(
    `(?<!${word})(?=((?:${terms.join('|')})${possessive})(?!${word}|['’]${word}))`, 'giu');
  return original => {
    const text = original.normalize('NFC');
    const candidates = Array.from(text.matchAll(pattern), ({ index, 1: match }) =>
      ({ start: index, end: index + match.length }));
    const hits = [];
    if (!candidates.length) return hits;
    const occupied = new Uint8Array(text.length);
    candidates.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    for (const hit of candidates) {
      const { start, end } = hit;
      if (occupied.subarray(start, end).includes(1)) continue;
      occupied.fill(1, start, end);
      hits.push(hit);
    }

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
    return hits.sort((a, b) => a.start - b.start).map(({ start, end }) =>
      ({ start: offsets?.[start][0] ?? start, end: offsets?.[end - 1][1] ?? end }));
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
