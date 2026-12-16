export const svgNs = 'http://www.w3.org/2000/svg';

export function endpointName(item, t) {
  return item.entity?.name ?? t(item.unavailable ? 'unresolvedReference' : 'mapMissingRecord', { id: item.id });
}

export function relationshipText(edge, startName, endName, t) {
  const [nearStart, nearEnd] = edge.labels;
  if (!nearStart && !nearEnd) {
    return t('mapUnlabeledBetween', { start: startName, end: endName });
  }
  const from = (source, target, description) => t('mapDescriptionFrom', { source, target, description });
  return [
    nearEnd && from(startName, endName, nearEnd),
    nearStart && from(endName, startName, nearStart)
  ].filter(Boolean).join(' ');
}

export function describeNode(node, target, parent, id, sentences) {
  if (!sentences.length) return;
  const description = node('span', sentences.join(' '));
  description.id = id;
  description.hidden = true;
  target.setAttribute('aria-describedby', id);
  parent.append(description);
}

export function edgeLabels(node, edge, prefix) {
  return edge.labels.map((text, index) => {
    if (!text) return null;
    const label = node('span', text, 'relationship-map-edge-label');
    label.setAttribute('aria-hidden', 'true');
    label.dataset.relationshipId = edge.id;
    label.dataset.endpointId = index === 0 ? edge.start : edge.end;
    if (prefix) label.dataset.neighborId = prefix;
    label.title = text;
    return label;
  });
}

export function measureGraphElement(el) {
  return el ? { w: el.offsetWidth, h: el.offsetHeight } : null;
}

export function sizeGraph(scene, lines, { width, height }) {
  scene.style.width = width + 'px';
  scene.style.height = height + 'px';
  lines.setAttribute('viewBox', `0 0 ${width} ${height}`);
  lines.setAttribute('width', String(width));
  lines.setAttribute('height', String(height));
}

export function positionCard(card, { left, top }) {
  card.style.left = left + 'px';
  card.style.top = top + 'px';
}

export function drawGraphEdge(id, geometry, elements, path = document.createElementNS(svgNs, 'path')) {
  const { start, end, control, points, labels } = geometry;
  const coordinates = ({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  const segment = control ? `Q ${coordinates(control)}` : 'L';
  path.classList.add('relationship-map-edge-line');
  path.dataset.relationshipId = id;
  path.setAttribute('d', points ? 'M ' + points.map(coordinates).join(' L ')
    : `M ${coordinates(start)} ${segment} ${coordinates(end)}`);
  elements.forEach((element, index) => {
    if (!element) return;
    element.style.left = labels[index].x.toFixed(1) + 'px';
    element.style.top = labels[index].y.toFixed(1) + 'px';
  });
  return path;
}

export function highlightHoveredRelationship(scene) {
  function highlight(event) {
    const label = event.target.closest('.relationship-map-edge-label');
    if (!label) return;
    if (event.type === 'pointerout' && label.contains(event.relatedTarget)) return;
    const id = CSS.escape(label.dataset.relationshipId);
    for (const element of scene.querySelectorAll(`[data-relationship-id="${id}"]`)) {
      element.classList.toggle('is-hovered', event.type === 'pointerover');
    }
  }
  scene.addEventListener('pointerover', highlight);
  scene.addEventListener('pointerout', highlight);
}

export function resetIcon() {
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M2.5 5.5V2.5H5.5', 'M10.5 2.5H13.5V5.5', 'M13.5 10.5V13.5H10.5', 'M5.5 13.5H2.5V10.5']) {
    const path = document.createElementNS(svgNs, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}
