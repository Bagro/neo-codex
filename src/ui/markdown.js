import MarkdownIt from './markdown-it.js';

// Raw HTML stays disabled and the output is built node by node from parser tokens.
// Nothing in a document becomes markup, a navigable link or a loaded resource.
const parser = new MarkdownIt({ html: false, linkify: false, typographer: false });
// Link targets are only ever shown as text, so every destination is kept readable.
parser.validateLink = () => true;

const blocks = { paragraph_open: 'p', bullet_list_open: 'ul', ordered_list_open: 'ol', list_item_open: 'li',
  blockquote_open: 'blockquote', table_open: 'table', thead_open: 'thead', tbody_open: 'tbody', tr_open: 'tr',
  th_open: 'th', td_open: 'td', em_open: 'em', strong_open: 'strong', s_open: 's' };

export function renderMarkdown(source, { node, t }) {
  const root = node('div', '', 'markdown-body');
  const stack = [root];
  const open = element => {
    stack.at(-1).append(element);
    stack.push(element);
  };
  const add = content => stack.at(-1).append(content);
  const address = value => node('span', ' (' + value + ')', 'markdown-address');

  function walk(tokens) {
    for (const token of tokens) {
      const { type } = token;
      if (token.hidden) continue; // paragraphs of a tight list
      if (type === 'inline') walk(token.children);
      else if (type === 'heading_open') open(node(/^h[1-6]$/u.test(token.tag) ? token.tag : 'h6'));
      else if (type === 'link_open') {
        const link = node('span', '', 'markdown-link');
        link.dataset.href = token.attrGet('href') ?? '';
        link.title = link.dataset.href;
        open(link);
      } else if (type === 'link_close') {
        const link = stack.pop();
        const href = link.dataset.href;
        if (href && href !== link.textContent) add(address(href));
      } else if (Object.hasOwn(blocks, type)) {
        const element = node(blocks[type]);
        if (type === 'ordered_list_open' && token.attrGet('start')) element.start = Number(token.attrGet('start'));
        const align = /^text-align:(center|right)$/u.exec(token.attrGet('style') ?? '');
        if (align) element.className = 'align-' + align[1];
        open(element);
      } else if (token.nesting === -1) {
        if (stack.length > 1) stack.pop();
      } else if (type === 'fence' || type === 'code_block') {
        const pre = node('pre');
        pre.tabIndex = 0;
        pre.append(node('code', token.content));
        add(pre);
      } else if (type === 'code_inline') add(node('code', token.content));
      else if (type === 'hr') add(node('hr'));
      else if (type === 'softbreak') add('\n');
      else if (type === 'hardbreak') add(node('br'));
      else if (type === 'image') {
        const image = node('span', '', 'markdown-image');
        image.append(t('markdownImage', { text: token.content }), address(token.attrGet('src') ?? ''));
        add(image);
      } else if (token.content) add(token.content);
    }
  }
  walk(parser.parse(source, {}));
  // Wide tables scroll on their own.
  for (const table of root.querySelectorAll('table')) {
    const frame = node('div', '', 'markdown-table');
    frame.tabIndex = 0;
    table.replaceWith(frame);
    frame.append(table);
  }
  return root;
}
