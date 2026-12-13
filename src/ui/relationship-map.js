import { layoutRelationshipMap } from './relationship-map-layout.js';
import { openWorkspaceModal } from './workspace-modal.js';

import { directRelationships } from './relationship-graph.js';
import { describeNode, drawGraphEdge, edgeLabels, endpointName, highlightHoveredRelationship, measureGraphElement, positionCard, resetIcon,
  relationshipText, sizeGraph, svgNs } from './relationship-map-elements.js';

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.6;
const ZOOM_STEP = 0.2;

export function openRelationshipMap({ id, node, button, t, catalog, language, openDetails, fallbackFocus, onClose }) {
  const history = [];
  let previousCatalog;
  let previousLanguage;
  let current = id;
  let zoom = 1;
  let fitZoom = 1;
  let hubAnchor = { x: 0, y: 0 };
  let lastViewportSize = { w: 0, h: 0 };
  let graphNodes = [];
  let hubNode;
  let measurements;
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
  }, 'btn-quiet relationship-map-header-btn');
  const details = button('', async () => {
    if (openingDetails) return;
    openingDetails = true;
    try {
      await openDetails(current, () => {
        openingDetails = false;
        close();
      });
    } finally { openingDetails = false; }
  }, 'btn-quiet relationship-map-header-btn');
  const dismiss = button('×', () => close(), 'btn-quiet relationship-map-close');
  header.append(heading, back, details, dismiss);

  const viewport = node('div', '', 'relationship-map-viewport');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  const scene = node('div', '', 'relationship-map-scene');
  const lines = document.createElementNS(svgNs, 'svg');
  lines.classList.add('relationship-map-lines');
  lines.setAttribute('aria-hidden', 'true');
  viewport.append(scene);
  highlightHoveredRelationship(scene);

  const controls = node('footer', '', 'relationship-map-controls');
  const zoomOut = button('−', () => changeZoom(-1), 'btn-quiet relationship-map-ctrl');
  const zoomIn = button('+', () => changeZoom(1), 'btn-quiet relationship-map-ctrl');
  const reset = button('', resetView, 'btn-quiet relationship-map-ctrl relationship-map-reset');
  reset.append(resetIcon());
  controls.append(zoomOut, zoomIn, reset);
  modal.append(header, viewport, controls);

  function cardContent(name, entity, action) {
    const title = action ? button(name, action, 'relationship-map-name')
      : node('strong', name, 'relationship-map-name');
    if (entity) title.append(node('span', t(entity.type), 'relationship-map-kind'));
    return title;
  }

  function layoutGraph() {
    if (!hubNode) return;
    const layout = layoutRelationshipMap(measurements.hub, measurements.neighbors,
      { w: viewport.clientWidth, h: viewport.clientHeight });

    scene.classList.toggle('is-narrow', layout.narrow);
    sizeGraph(scene, lines, layout);
    hubAnchor = layout.hubAnchor;
    fitZoom = layout.fitZoom;

    const cards = [hubNode, ...graphNodes.map(({ el }) => el)];
    layout.cards.forEach((position, index) => positionCard(cards[index], position));
    lines.replaceChildren(...layout.edges.map(edge => {
      const { id, labels } = graphNodes[edge.neighborIndex].edges[edge.edgeIndex];
      return drawGraphEdge(id, edge, labels);
    }));
    updatePanState();
  }

  function updatePanState() {
    scene.classList.toggle('can-pan',
      viewport.scrollHeight > viewport.clientHeight + 1 || viewport.scrollWidth > viewport.clientWidth + 1);
  }

  const resize = new ResizeObserver(() => {
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    if (w === lastViewportSize.w && h === lastViewportSize.h) return;
    const wasFit = Math.abs(zoom - fitZoom) < 0.01;
    lastViewportSize = { w, h };
    layoutGraph();
    if (wasFit) resetView();
    else updatePanState();
  });
  resize.observe(viewport);

  function render() {
    const { center, neighbors } = directRelationships(catalog(), current, language());
    heading.textContent = t('relationshipMap');
    back.textContent = '‹ ' + t('back');
    back.hidden = !history.length;
    details.textContent = t('mapOpenDetails');
    details.disabled = !center;
    dismiss.setAttribute('aria-label', t('close'));
    dismiss.title = t('close');
    zoomIn.setAttribute('aria-label', t('mapZoomIn'));
    zoomIn.title = t('mapZoomIn');
    zoomOut.setAttribute('aria-label', t('mapZoomOut'));
    zoomOut.title = t('mapZoomOut');
    reset.setAttribute('aria-label', t('mapResetView'));
    reset.title = t('mapResetView');
    controls.hidden = !neighbors.length;
    viewport.setAttribute('aria-label', t('relationshipMap'));

    const hub = node('div', '', 'relationship-map-center relationship-map-card');
    hub.tabIndex = -1;
    hub.setAttribute('role', 'group');
    if (center) hub.dataset.entityType = center.type;
    else hub.dataset.entityStatus = 'missing';
    const centerName = center?.name ?? t('unresolvedReference', { id: current });
    const currentName = cardContent(centerName, center);
    currentName.id = 'relationship-map-current';
    const selected = node('span', t('mapSelectedEntity'));
    selected.id = 'relationship-map-selected';
    selected.hidden = true;
    hub.setAttribute('aria-labelledby', selected.id + ' ' + currentName.id);
    hub.append(selected, currentName);
    if (!neighbors.length && center) hub.append(node('p', t('noRelationships'), 'relationship-map-empty'));

    hubNode = hub;
    graphNodes = [];
    const visualLabels = [];
    const hubDescriptions = [];

    for (const [index, { id: neighborId, entity, unavailable, relationships }] of neighbors.entries()) {
      const tile = node('article', '', 'relationship-map-card relationship-map-neighbor');
      tile.dataset.neighborId = neighborId;
      if (entity) tile.dataset.entityType = entity.type;
      else tile.dataset.entityStatus = unavailable ? 'unavailable' : 'missing';
      const name = endpointName({ id: neighborId, entity, unavailable }, t);
      const title = cardContent(name, entity, entity && (() => {
        if (openingDetails) return;
        history.push(current);
        visit(neighborId);
      }));
      tile.append(title);
      if (!entity) {
        title.id = 'relationship-map-neighbor-' + index;
        tile.setAttribute('role', 'group');
        tile.setAttribute('aria-labelledby', title.id);
      }

      const sentences = relationships.map(edge => relationshipText(edge, centerName, name, t));
      hubDescriptions.push(...sentences);
      const edges = relationships.map(edge => {
        const labels = edgeLabels(node, edge, neighborId);
        visualLabels.push(...labels.filter(Boolean));
        return { id: edge.id, labels };
      });
      describeNode(node, entity ? title : tile, tile, 'relationship-map-description-' + index, sentences);
      graphNodes.push({ el: tile, edges });
    }

    describeNode(node, hub, hub, 'relationship-map-hub-description', hubDescriptions);
    scene.replaceChildren(lines, ...visualLabels, hub, ...graphNodes.map(item => item.el));
    scene.classList.toggle('is-empty', !neighbors.length);
    // Measure intrinsic sizes in one zoom-independent pass for this graph.
    scene.style.zoom = '1';
    measurements = {
      hub: measureGraphElement(hub),
      neighbors: graphNodes.map(({ el, edges }) => ({
        ...measureGraphElement(el),
        labels: edges.map(({ labels }) => labels.map(measureGraphElement))
      }))
    };
    scene.style.zoom = String(zoom);
    lastViewportSize = { w: viewport.clientWidth, h: viewport.clientHeight };
    layoutGraph();
    return hub;
  }

  function setZoom(value) {
    zoom = value;
    scene.style.zoom = String(zoom);
    zoomIn.disabled = zoom >= MAX_ZOOM;
    zoomOut.disabled = zoom <= MIN_ZOOM;
    updatePanState();
  }

  function changeZoom(direction) {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round((zoom + direction * ZOOM_STEP) * 100) / 100));
    const ratio = next / zoom;
    const x = viewport.clientWidth / 2;
    const y = viewport.clientHeight / 2;
    const left = (viewport.scrollLeft + x) * ratio - x;
    const top = (viewport.scrollTop + y) * ratio - y;
    setZoom(next);
    viewport.scrollTo(left, top);
  }

  function centerOnHub() {
    const left = Math.max(0, hubAnchor.x * zoom - viewport.clientWidth / 2);
    const top = Math.max(0, hubAnchor.y * zoom - viewport.clientHeight / 2);
    viewport.scrollTo(left, top);
  }

  function resetView() {
    setZoom(fitZoom);
    centerOnHub();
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
    if (event.button !== 0 || event.target.closest('.relationship-map-card, .relationship-map-edge-label') ||
      !scene.classList.contains('can-pan')) return;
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
