const excluded = 'script, style, iframe, object, embed, template, noscript, svg, math, audio, video, .fn, .ghost, .ph-mark, [hidden]';
const breaks = new Set(['P', 'DIV', 'BLOCKQUOTE', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE']);

function visibleText(root) {
  const chunks = [];
  const nodes = [root];
  while (nodes.length) {
    const node = nodes.pop();
    if (typeof node === 'string') chunks.push(node);
    else if (node.nodeType === 3) chunks.push(node.data);
    else if (node.nodeType === 1 && !node.matches(excluded)) {
      if (node.tagName === 'BR' || breaks.has(node.tagName)) {
        chunks.push('\n');
        nodes.push('\n');
      }
      for (let child = node.lastChild; child; child = child.previousSibling) nodes.push(child);
    }
  }
  return chunks.join('').replaceAll('\u200b', '').trim();
}

export function parseProse(html, sectionIds, story = true) {
  // Template content stays in an inert document. Only strings leave this function.
  const inert = new DOMParser().parseFromString('', 'text/html');
  const template = inert.createElement('template');
  template.innerHTML = html;
  const known = new Set(sectionIds);
  const claimed = new Set();
  const scenes = [];
  let scene = { sectionId: null, blocks: [] };
  for (const node of template.content.childNodes) {
    const text = visibleText(node);
    if (story && node.nodeType === 1 && node.matches('p.scene-break') && text === '***') {
      scenes.push(scene);
      scene = { sectionId: null, blocks: [] };
      continue;
    }
    if (!text) continue;
    const id = node.nodeType === 1 ? node.getAttribute('data-sec-id') : null;
    if (story && !scene.sectionId && known.has(id) && !claimed.has(id)) {
      scene.sectionId = id;
      claimed.add(id);
    }
    scene.blocks.push(text);
  }
  scenes.push(scene);
  return scenes;
}
