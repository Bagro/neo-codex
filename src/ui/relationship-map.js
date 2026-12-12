import { openWorkspaceModal } from './workspace-modal.js';

export function directRelationships(catalog, id, language) {
  const entities = new Map(catalog.entities.map(entity => [entity.id, entity]));
  const center = entities.get(id);
  if (!center) return { center, neighbors: [] };

  const neighbors = new Map();
  const problems = new Set(catalog.problems.map(({ file }) => file));
  for (const relationship of catalog.relationships) {
    if (!relationship.entityIds.includes(id)) continue;
    const other = relationship.entityIds.find(endpoint => endpoint !== id);
    if (!neighbors.has(other)) {
      const entity = entities.get(other);
      neighbors.set(other, {
        id: other, entity, relationships: [],
        unavailable: !entity && (problems.has('entities') || problems.has('entities/' + other + '.json'))
      });
    }
    neighbors.get(other).relationships.push({
      id: relationship.id, description: relationship.descriptions[id] || ''
    });
  }
  const byName = new Intl.Collator(language);
  return { center, neighbors: [...neighbors.values()].sort((a, b) =>
    Number(!a.entity) - Number(!b.entity) ||
    byName.compare(a.entity?.name ?? '', b.entity?.name ?? '') || a.id.localeCompare(b.id, 'en')) };
}

export function openRelationshipMap({ id, node, button, t, catalog, language, openDetails, fallbackFocus, onClose }) {
  const history = [];
  let previousCatalog;
  let previousLanguage;
  let current = id;
  let zoom = 1;
  let drag;
  let openingDetails = false;
  const { modal, heading, close } = openWorkspaceModal(node, t('relationshipMap'), {
    fallbackFocus, canClose: () => !openingDetails,
    onClose() { resize.disconnect(); onClose(); }
  });
  modal.classList.add('relationship-map');
  const header = node('header', '', 'relationship-map-header');
  const back = button('', () => {
    if (!openingDetails) visit(history.pop());
  }, 'btn-quiet');
  const details = button('', async () => {
    if (openingDetails) return;
    openingDetails = true;
    try {
      await openDetails(current, () => {
        openingDetails = false;
        close();
      });
    } finally { openingDetails = false; }
  }, 'btn-quiet');
  const dismiss = button('', () => close(), 'btn-quiet');
  header.append(heading, back, details, dismiss);
  const viewport = node('div', '', 'relationship-map-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  const scene = node('div', '', 'relationship-map-scene');
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lines.classList.add('relationship-map-lines');
  lines.setAttribute('aria-hidden', 'true');
  viewport.append(scene);
  const controls = node('footer', '', 'relationship-map-controls');
  const zoomOut = button('−', () => changeZoom(-1), 'btn-quiet');
  const zoomIn = button('+', () => changeZoom(1), 'btn-quiet');
  const reset = button('', resetView, 'btn-quiet');
  controls.append(zoomOut, zoomIn, reset);
  modal.append(header, viewport, controls);

  function sizeScene() {
    scene.style.width = viewport.clientWidth + 'px';
    scene.classList.toggle('is-narrow', viewport.clientWidth < 700);
  }

  function drawLines() {
    const bounds = scene.getBoundingClientRect();
    const relative = element => {
      const box = element.getBoundingClientRect();
      return {
        left: (box.left - bounds.left) / zoom, right: (box.right - bounds.left) / zoom,
        top: (box.top - bounds.top) / zoom, middle: (box.top + box.height / 2 - bounds.top) / zoom
      };
    };
    const hub = relative(scene.querySelector('.relationship-map-center'));
    const narrow = scene.classList.contains('is-narrow');
    const paths = [];
    function path(d, className) {
      const line = document.createElementNS(lines.namespaceURI, 'path');
      line.setAttribute('d', d);
      line.setAttribute('class', className);
      paths.push(line);
    }
    const [leftColumn, rightColumn] = scene.querySelectorAll('.relationship-map-column');
    const sides = narrow ? [[false, [...leftColumn.children, ...rightColumn.children]]]
      : [[true, leftColumn.children], [false, rightColumn.children]];
    for (const [left, cards] of sides) {
      if (!cards.length) continue;
      const start = left || narrow ? hub.left : hub.right;
      const first = relative(cards[0]);
      const rail = narrow ? first.left - 14 : (start + (left ? first.right : first.left)) / 2;
      let top = hub.middle;
      let bottom = hub.middle;
      for (const card of cards) {
        const bounds = relative(card);
        const end = left ? bounds.right : bounds.left;
        for (const marker of card.querySelectorAll('.relationship-map-edge')) {
          const y = relative(marker).middle;
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          path(`M ${rail} ${y} H ${end}`, 'relationship-map-edge-line');
        }
      }
      path(`M ${start} ${hub.middle} H ${rail} M ${rail} ${top} V ${bottom}`,
        'relationship-map-rail');
    }
    lines.replaceChildren(...paths);
    scene.classList.toggle('can-pan',
      viewport.scrollHeight > viewport.clientHeight || viewport.scrollWidth > viewport.clientWidth);
  }

  const resize = new ResizeObserver(() => {
    sizeScene();
    drawLines();
  });
  resize.observe(viewport);
  resize.observe(scene);

  function card(name, entity, action) {
    const title = action ? button(name, action, 'relationship-map-name')
      : node('strong', name, 'relationship-map-name');
    if (entity) title.append(node('span', t(entity.type), 'relationship-map-kind'));
    return title;
  }

  function render() {
    const { center, neighbors } = directRelationships(catalog(), current, language());
    heading.textContent = t('relationshipMap');
    back.textContent = '‹ ' + t('back');
    back.hidden = !history.length;
    details.textContent = t('mapOpenDetails');
    details.disabled = !center;
    dismiss.textContent = t('close');
    zoomIn.setAttribute('aria-label', t('mapZoomIn'));
    zoomOut.setAttribute('aria-label', t('mapZoomOut'));
    reset.textContent = t('mapResetView');
    controls.hidden = !neighbors.length;
    viewport.setAttribute('aria-label', t('relationshipMap'));

    const hub = node('div', '', 'relationship-map-center relationship-map-card');
    hub.tabIndex = -1;
    hub.setAttribute('role', 'group');
    const currentName = card(center?.name ?? t('unresolvedReference', { id: current }), center);
    currentName.id = 'relationship-map-current';
    hub.setAttribute('aria-labelledby', currentName.id);
    hub.append(currentName);
    const columns = ['left', 'right'].map(side => node('div', '', 'relationship-map-column is-' + side));
    neighbors.forEach(({ id, entity, unavailable, relationships }, index) => {
      const tile = node('article', '', 'relationship-map-card');
      const name = entity?.name ?? t(unavailable ? 'unresolvedReference' : 'mapMissingRecord', { id });
      tile.append(card(name, entity, entity && (() => {
        if (openingDetails) return;
        history.push(current);
        visit(id);
      })));
      const edges = node('ul', '', 'relationship-map-edges');
      for (const { id, description } of relationships) {
        const edge = node('li', description, 'relationship-map-edge');
        edge.dataset.relationshipId = id;
        if (!description) edge.setAttribute('aria-label', t('mapUnlabeledRelationship'));
        edges.append(edge);
      }
      tile.append(edges);
      columns[index < Math.ceil(neighbors.length / 2) ? 0 : 1].append(tile);
    });
    scene.replaceChildren(lines, hub, ...columns);
    if (!neighbors.length && center) hub.append(node('p', t('noRelationships')));
    scene.classList.toggle('is-empty', !neighbors.length);
    sizeScene();
    drawLines();
    return hub;
  }

  function setZoom(value) {
    zoom = value;
    scene.style.zoom = zoom;
    zoomIn.disabled = zoom >= 1.6;
    zoomOut.disabled = zoom <= .8;
    drawLines();
  }

  function changeZoom(direction) {
    const next = Math.max(.8, Math.min(1.6, Math.round(zoom * 5 + direction) / 5));
    const ratio = next / zoom;
    const x = viewport.clientWidth / 2;
    const y = viewport.clientHeight / 2;
    const left = (viewport.scrollLeft + x) * ratio - x;
    const top = (viewport.scrollTop + y) * ratio - y;
    setZoom(next);
    viewport.scrollTo(left, top);
  }

  function resetView() {
    setZoom(1);
    const hub = scene.querySelector('.relationship-map-center').getBoundingClientRect();
    const top = hub.top - scene.getBoundingClientRect().top + (hub.height - viewport.clientHeight) / 2;
    viewport.scrollTo(0, scene.classList.contains('is-narrow') ? 0 : top);
  }

  function visit(next) {
    if (!next) return;
    current = next;
    render().focus({ preventScroll: true });
    resetView();
  }

  viewport.addEventListener('keydown', event => {
    if (event.target !== viewport) return;
    const offset = { ArrowLeft: [-48, 0], ArrowRight: [48, 0], ArrowUp: [0, -48], ArrowDown: [0, 48] }[event.key];
    if (!offset) return;
    event.preventDefault();
    viewport.scrollBy(...offset);
  });
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.relationship-map-card') || !scene.classList.contains('can-pan')) return;
    // Leave native scrollbar interactions and touch scrolling to the browser.
    if (event.pointerType === 'touch' || event.target === viewport) return;
    drag = { x: event.clientX + viewport.scrollLeft, y: event.clientY + viewport.scrollTop };
    viewport.setPointerCapture(event.pointerId);
    scene.classList.add('is-panning');
  });
  viewport.addEventListener('pointermove', event => {
    if (drag) viewport.scrollTo(drag.x - event.clientX, drag.y - event.clientY);
  });
  viewport.addEventListener('lostpointercapture', () => {
    drag = undefined;
    scene.classList.remove('is-panning');
  });

  function refresh() {
    if (catalog() === previousCatalog && language() === previousLanguage) return;
    previousCatalog = catalog();
    previousLanguage = language();
    const active = scene.contains(document.activeElement);
    const hub = render();
    if (active) hub.focus({ preventScroll: true });
  }
  refresh();
  resetView();
  return { close, refresh };
}
