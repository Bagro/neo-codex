const excluded = 'script, style, iframe, object, embed, template, noscript, svg, math, audio, video, .fn, .ghost, .ph-mark, [hidden]';
const breaks = new Set(['P', 'DIV', 'BLOCKQUOTE', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE']);

function visibleText(root) {
  const chunks = [];
  const nodes = [root];
  while (nodes.length) {
    const node = nodes.pop();
    if (typeof node === 'string') chunks.push(node);
    else if (node.nodeType === 3) chunks.push(node.data.replace(/[\t\n\f\r ]+/gu, ' '));
    else if (node.nodeType === 1 && !node.matches(excluded)) {
      if (node.tagName === 'BR' || breaks.has(node.tagName)) {
        chunks.push('\n');
        nodes.push('\n');
      }
      for (let child = node.lastChild; child; child = child.previousSibling) nodes.push(child);
    }
  }
  return chunks.join('').replaceAll('\u200b', '');
}

export function parseProse(html, sectionIds, story = true) {
  // Template content stays in an inert document. Only strings leave this function.
  const inert = new DOMParser().parseFromString('', 'text/html');
  const template = inert.createElement('template');
  template.innerHTML = html;
  const known = new Set(sectionIds);
  const claimed = new Set();
  const scenes = [];
  let scene = { sectionId: null, sectionIds: [], blocks: [] };
  let pending = '';
  function flush() {
    for (const line of pending.split('\n')) {
      const text = line.trim();
      if (text) scene.blocks.push(text);
    }
    pending = '';
  }
  for (const node of template.content.childNodes) {
    const text = visibleText(node);
    if (story && node.nodeType === 1 && node.matches('p.scene-break') && text.trim() === '***') {
      flush();
      scenes.push(scene);
      scene = { sectionId: null, sectionIds: [], blocks: [] };
      continue;
    }
    if (!text.trim() && node.nodeType === 1 && node.tagName !== 'BR' && !breaks.has(node.tagName)) continue;
    const id = node.nodeType === 1 ? node.getAttribute('data-sec-id') : null;
    if (story && known.has(id)) {
      if (!scene.sectionIds.includes(id)) scene.sectionIds.push(id);
      if (!scene.sectionId && !claimed.has(id)) {
        scene.sectionId = id;
        claimed.add(id);
      }
    }
    if (node.nodeType === 1 && breaks.has(node.tagName)) {
      flush();
      pending = text;
      flush();
    } else {
      pending += text;
    }
  }
  flush();
  scenes.push(scene);
  return scenes;
}
