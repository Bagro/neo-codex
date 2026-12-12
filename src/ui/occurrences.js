const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

export function entityMentionMatcher({ type, name, aliases }) {
  const firstName = type === 'character' ? name.trim().split(/\s+/u, 1)[0] : '';
  return mentionMatcher([name, ...aliases], firstName);
}

function termPattern(names) {
  const terms = [...new Set(names.map(name => name.trim().normalize('NFC').replace(/\s+/gu, ' ')))]
    .filter(Boolean).sort((a, b) => b.length - a.length)
    .map(name => name.split(' ').map(escape).join('\\s+'));
  if (!terms.length) return null;
  // Accept apostrophe-s, a trailing apostrophe after s/x/z, or a bare genitive s.
  const possessive = "(?:['’]s|(?<=[sxz])['’]|(?<![sxz])s)?";
  // Look ahead so a longer term can win even when it starts inside another match.
  return new RegExp(
    `(?<!${word})(?=((?:${terms.join('|')})${possessive})(?!${word}|['’]${word}))`, 'giu');
}

export function mentionMatcher(names, derivedFirstName = '') {
  const pattern = termPattern(names);
  const derived = termPattern([derivedFirstName]);
  return original => {
    const text = original.normalize('NFC');
    const candidates = [];
    for (const [matcher, requiresUppercase] of [[pattern, false], [derived, true]]) {
      if (!matcher) continue;
      for (const { index, 1: match } of text.matchAll(matcher)) {
        if (!requiresUppercase || /^\p{Lu}/u.test(match)) {
          candidates.push({ start: index, end: index + match.length });
        }
      }
    }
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

export function formatChapterLabel(item, { t, catalogs, language }) {
  if (item.issue) return t(item.issue);
  const title = (item.title || '').trim().normalize('NFC');
  if (item.kind === 'unnumbered' && title) return title;
  const n = item.number ? new Intl.NumberFormat(language).format(item.number) : '';
  const base = t(item.kind, { n });
  if (!title) return base;
  const fold = value => value.normalize('NFC').toLocaleLowerCase(language);
  const foldedTitle = fold(title);
  const foldedBase = fold(base);
  if (item.number && (foldedTitle === fold(String(item.number)) || foldedTitle === foldedBase)) {
    return base;
  }
  const variants = Object.values(catalogs)
    .map(dict => (dict[item.kind] || '').replace(/\{(\w+)\}/g, (_, key) => key === 'n' ? n : '').normalize('NFC'))
    .filter(Boolean)
    .map(fold);
  if (variants.includes(foldedTitle)) return base;
  if (item.number && variants.some(prefix =>
    foldedTitle.startsWith(prefix) && /^[\s:.\-–—·]/u.test(title.slice(prefix.length)))) {
    return title;
  }
  if (item.number) {
    const match = title.match(/^(\d+)\s*[:.\-–—·]\s+(.+)$/u);
    if (match && Number(match[1]) === item.number) {
      return [base, match[2].trim()].join(' · ');
    }
  }
  return [base, title].join(' · ');
}
