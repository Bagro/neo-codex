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

const MIN_FIT_ZOOM = 0.72;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 1.6;
const ZOOM_STEP = 0.2;

function borderPoint(cx, cy, w, h, tx, ty) {
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const s = 1 / Math.max(Math.abs(dx) / (w / 2), Math.abs(dy) / (h / 2));
  return { x: cx + dx * s, y: cy + dy * s };
}

function splitRings(items) {
  if (items.length <= 10) return [items];
  const compact = items.filter(item => item.h <= 130);
  const tall = items.filter(item => item.h > 130);
  const ordered = [...compact, ...tall];
  if (ordered.length <= 18) {
    const innerCount = Math.min(9, Math.max(6, Math.ceil(ordered.length / 2)));
    return [ordered.slice(0, innerCount), ordered.slice(innerCount)];
  }
  const innerCount = 9;
  const remaining = ordered.length - innerCount;
  if (ordered.length <= 21) return [ordered.slice(0, innerCount), ordered.slice(innerCount)];
  const midCount = Math.min(11, Math.ceil(remaining * 0.48));
  return [
    ordered.slice(0, innerCount),
    ordered.slice(innerCount, innerCount + midCount),
    ordered.slice(innerCount + midCount)
  ];
}

function ringAngles(rings, ringIndex, totalNeighbors, narrow) {
  const count = rings[ringIndex].length;
  if (totalNeighbors === 2) return narrow ? [-Math.PI / 2, Math.PI / 2] : [Math.PI, 0];
  if (totalNeighbors === 3) return [-3 * Math.PI / 4, -Math.PI / 4, Math.PI / 2];
  if (totalNeighbors === 4) return [-3 * Math.PI / 4, -Math.PI / 4, Math.PI / 4, 3 * Math.PI / 4];
  const baseStart = -3 * Math.PI / 4;
  if (ringIndex === 0) {
    return Array.from({ length: count }, (_, index) => baseStart + (2 * Math.PI * index) / count);
  }
  const innerCount = rings[0].length;
  if (ringIndex === 1 && count <= innerCount) {
    // Aim ring-1 rays down the angular midpoints between ring-0 neighbors.
    return Array.from({ length: count }, (_, index) => {
      const slot = Math.floor((index * innerCount) / count);
      return baseStart + ((slot + 0.5) * 2 * Math.PI) / innerCount;
    });
  }
  const offset = ringIndex === 1 ? Math.PI / innerCount : Math.PI / (innerCount * 2);
  return Array.from({ length: count }, (_, index) => baseStart + offset + (2 * Math.PI * index) / count);
}

function rectFromCenter(cx, cy, w, h, pad = 0) {
  return {
    left: cx - w / 2 - pad,
    top: cy - h / 2 - pad,
    right: cx + w / 2 + pad,
    bottom: cy + h / 2 + pad
  };
}

function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (w <= 0) return 0;
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return h > 0 ? w * h : 0;
}

function resetIcon(ns) {
  const svg = document.createElementNS(ns, 'svg');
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
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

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
  const svgNs = 'http://www.w3.org/2000/svg';
  const lines = document.createElementNS(svgNs, 'svg');
  lines.classList.add('relationship-map-lines');
  lines.setAttribute('aria-hidden', 'true');
  viewport.append(scene);

  const controls = node('footer', '', 'relationship-map-controls');
  const zoomOut = button('−', () => changeZoom(-1), 'btn-quiet relationship-map-ctrl');
  const zoomIn = button('+', () => changeZoom(1), 'btn-quiet relationship-map-ctrl');
  const reset = button('', resetView, 'btn-quiet relationship-map-ctrl relationship-map-reset');
  reset.append(resetIcon(svgNs));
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
    const vw = viewport.clientWidth || 640;
    const vh = viewport.clientHeight || 480;
    const narrow = vw < 560;
    const wide = vw >= 560;
    scene.classList.toggle('is-narrow', narrow);

    const hubBox = { w: hubNode.el.offsetWidth || 160, h: hubNode.el.offsetHeight || 56 };
    const items = graphNodes.map(item => ({
      ...item,
      w: item.el.offsetWidth || 140,
      h: item.el.offsetHeight || 50,
      labels: item.edges.map(edge => ({
        ...edge,
        w: edge.labelEl ? edge.labelEl.offsetWidth : 0,
        h: edge.labelEl ? edge.labelEl.offsetHeight : 0
      }))
    }));

    const positions = new Map();
    positions.set(hubNode, { x: 0, y: 0 });

    if (items.length === 1) {
      const only = items[0];
      const maxLabelW = Math.max(0, ...only.labels.map(edge => edge.w));
      const sumLabelH = only.labels.reduce((total, edge) => total + edge.h, 0);
      if (wide) {
        const gap = Math.max(92, maxLabelW + 52);
        const dx = (hubBox.w + only.w) / 2 + gap;
        positions.set(hubNode, { x: -dx / 2, y: 0 });
        positions.set(only, { x: dx / 2, y: 0 });
      } else {
        const gap = Math.max(68, sumLabelH + 40);
        const dy = (hubBox.h + only.h) / 2 + gap;
        positions.set(hubNode, { x: 0, y: -dy / 2 });
        positions.set(only, { x: 0, y: dy / 2 });
      }
    } else if (items.length >= 2) {
      const rings = splitRings(items);
      const itemRing = new Map();
      const aspectX = wide ? 1.24 : 0.92;
      const aspectY = wide ? 0.92 : 1.06;
      let previousRadius = Math.max(hubBox.w, hubBox.h) / 2;

      for (const [ringIndex, ring] of rings.entries()) {
        const angles = ringAngles(rings, ringIndex, items.length, narrow);
        const spanSum = ring.reduce((sum, item) => sum + Math.hypot(item.w * 0.65, Math.min(item.h, 130) * 0.65) + 38, 0);
        const minCircumferenceRadius = spanSum / (2 * Math.PI);
        const baseRadius = ringIndex === 0
          ? Math.max(Math.max(hubBox.w, hubBox.h) / 2 + 138, items.length <= 4 ? 205 : 235, minCircumferenceRadius)
          : Math.max(previousRadius + 215, minCircumferenceRadius);
        previousRadius = baseRadius;
        ring.forEach((item, index) => {
          itemRing.set(item, ringIndex);
          const angle = angles[index];
          const tallOffset = item.h > 130 ? (item.h - 70) * 0.55 : 0;
          positions.set(item, {
            x: Math.cos(angle) * (baseRadius + tallOffset) * aspectX,
            y: Math.sin(angle) * (baseRadius + tallOffset) * aspectY
          });
        });
      }

      // Deterministic collision relaxation keeps compact nodes and edge labels separated.
      const padX = 28;
      const padY = 26;
      const hubRect = rectFromCenter(0, 0, hubBox.w, hubBox.h, 6);
      for (let step = 0; step < 300; step++) {
        let moved = false;
        for (const item of items) {
          const p = positions.get(item);
          const ox = (hubBox.w + item.w) / 2 + 24 - Math.abs(p.x);
          const oy = (hubBox.h + item.h) / 2 + 24 - Math.abs(p.y);
          if (ox > 0 && oy > 0) {
            const dist = Math.hypot(p.x, p.y) || 1;
            const push = Math.min(ox, oy) + 4;
            p.x += (p.x / dist) * push;
            p.y += (p.y / dist) * push;
            moved = true;
          }
          if ((itemRing.get(item) ?? 0) === 0) {
            const labeled = item.labels.filter(edge => edge.w > 0);
            if (labeled.length) {
              const p1 = borderPoint(0, 0, hubBox.w, hubBox.h, p.x, p.y);
              const p2 = borderPoint(p.x, p.y, item.w, item.h, 0, 0);
              const mw = Math.max(...labeled.map(edge => edge.w));
              const mh = labeled.reduce((sum, edge) => sum + edge.h + 8, -8);
              const midRect = rectFromCenter((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, mw, mh, 5);
              const itemRect = rectFromCenter(p.x, p.y, item.w, item.h, 6);
              if (overlapArea(midRect, hubRect) > 0 || overlapArea(midRect, itemRect) > 0) {
                const dist = Math.hypot(p.x, p.y) || 1;
                p.x += (p.x / dist) * 14;
                p.y += (p.y / dist) * 14;
                moved = true;
              }
            }
          }
        }
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            const a = items[i];
            const b = items[j];
            const pa = positions.get(a);
            const pb = positions.get(b);
            const dx = pb.x - pa.x;
            const dy = pb.y - pa.y;
            const ox = (a.w + b.w) / 2 + padX - Math.abs(dx);
            const oy = (a.h + b.h) / 2 + padY - Math.abs(dy);
            if (ox > 0 && oy > 0) {
              const aOuter = Math.hypot(pa.x, pa.y) > Math.hypot(pb.x, pb.y);
              const shareA = aOuter ? 0.72 : 0.28;
              const shareB = 1 - shareA;
              if (ox < oy) {
                const dir = dx === 0 ? (i % 2 ? 1 : -1) : Math.sign(dx);
                pa.x -= dir * ox * shareA;
                pb.x += dir * ox * shareB;
              } else {
                const dir = dy === 0 ? (j % 2 ? 1 : -1) : Math.sign(dy);
                pa.y -= dir * oy * shareA;
                pb.y += dir * oy * shareB;
              }
              moved = true;
            }
          }
        }
        if (!moved) break;
      }
      items._itemRing = itemRing;
    }

    const placed = [
      { item: hubNode, w: hubBox.w, h: hubBox.h, pos: positions.get(hubNode) },
      ...items.map(item => ({ item, w: item.w, h: item.h, pos: positions.get(item) }))
    ];
    const margin = 36;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const { w, h, pos } of placed) {
      minX = Math.min(minX, pos.x - w / 2);
      minY = Math.min(minY, pos.y - h / 2);
      maxX = Math.max(maxX, pos.x + w / 2);
      maxY = Math.max(maxY, pos.y + h / 2);
    }
    let shiftX = -minX + margin;
    let shiftY = -minY + margin;
    let sceneW = Math.ceil(maxX - minX + margin * 2);
    let sceneH = Math.ceil(maxY - minY + margin * 2);

    const hx0 = positions.get(hubNode).x + shiftX;
    const hy0 = positions.get(hubNode).y + shiftY;
    const cardRects = placed.map(({ w, h, pos }) =>
      rectFromCenter(pos.x + shiftX, pos.y + shiftY, w, h, 6));
    const placedLabelRects = [];
    const edgePlacements = [];

    const itemRing = items._itemRing ?? new Map();
    const edgeItems = items
      .map(item => ({ item, ring: itemRing.get(item) ?? 0 }))
      .sort((a, b) => a.ring - b.ring);

    for (const { item, ring } of edgeItems) {
      const nPos = positions.get(item);
      const nx = nPos.x + shiftX;
      const ny = nPos.y + shiftY;
      const p1 = borderPoint(hx0, hy0, hubBox.w, hubBox.h, nx, ny);
      const p2 = borderPoint(nx, ny, item.w, item.h, hx0, hy0);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = -dy / len;
      const uy = dx / len;
      const edgeCount = item.labels.length;
      const spread = Math.max(32, ...item.labels.map(edge => edge.h + 12));
      const tCandidates = ring === 0
        ? [0.5, 0.58, 0.42, 0.66, 0.34, 0.74, 0.26, 0.82]
        : [0.72, 0.64, 0.78, 0.56, 0.84, 0.48, 0.38, 0.28];
      const perpOffsets = edgeCount === 1 ? [0, 14, -14, 28, -28] : [0, 14, -14];

      item.labels.forEach((edge, index) => {
        const offset = edgeCount === 1 ? 0 : (index - (edgeCount - 1) / 2) * spread;
        const qx = (p1.x + p2.x) / 2 + ux * offset * 2;
        const qy = (p1.y + p2.y) / 2 + uy * offset * 2;
        const pointAt = t => {
          if (edgeCount === 1) return { x: p1.x + dx * t, y: p1.y + dy * t };
          const mt = 1 - t;
          return {
            x: mt * mt * p1.x + 2 * mt * t * qx + t * t * p2.x,
            y: mt * mt * p1.y + 2 * mt * t * qy + t * t * p2.y
          };
        };

        let best = { x: pointAt(tCandidates[0]).x, y: pointAt(tCandidates[0]).y, score: Infinity, rect: null };
        if (edge.labelEl && edge.w > 0) {
          for (const perp of perpOffsets) {
            for (const [ti, t] of tCandidates.entries()) {
              const base = pointAt(t);
              const cx = base.x + ux * perp;
              const cy = base.y + uy * perp;
              const rect = rectFromCenter(cx, cy, edge.w, edge.h, 3);
              let cardHit = 0;
              for (const cardRect of cardRects) cardHit += overlapArea(rect, cardRect);
              let labelHit = 0;
              for (const prev of placedLabelRects) labelHit += overlapArea(rect, prev);
              const score = cardHit * 20 + labelHit * 10 + ti * 0.5 + (perp === 0 ? 0 : 12);
              if (score < best.score) {
                best = { x: cx, y: cy, score, rect };
                if (cardHit === 0 && labelHit === 0 && perp === 0) break;
              }
            }
            if (best.score < 5) break;
          }
          if (best.rect) placedLabelRects.push(best.rect);
          minX = Math.min(minX, best.x - shiftX - edge.w / 2);
          minY = Math.min(minY, best.y - shiftY - edge.h / 2);
          maxX = Math.max(maxX, best.x - shiftX + edge.w / 2);
          maxY = Math.max(maxY, best.y - shiftY + edge.h / 2);
        }
        edgePlacements.push({
          edge,
          edgeCount,
          p1x: p1.x - shiftX,
          p1y: p1.y - shiftY,
          p2x: p2.x - shiftX,
          p2y: p2.y - shiftY,
          qx: qx - shiftX,
          qy: qy - shiftY,
          labelX: best.x - shiftX,
          labelY: best.y - shiftY
        });
      });
    }

    shiftX = -minX + margin;
    shiftY = -minY + margin;
    sceneW = Math.ceil(maxX - minX + margin * 2);
    sceneH = Math.ceil(maxY - minY + margin * 2);

    scene.style.width = sceneW + 'px';
    scene.style.height = sceneH + 'px';
    lines.setAttribute('viewBox', `0 0 ${sceneW} ${sceneH}`);
    lines.setAttribute('width', String(sceneW));
    lines.setAttribute('height', String(sceneH));

    const hubPos = positions.get(hubNode);
    const hx = hubPos.x + shiftX;
    const hy = hubPos.y + shiftY;
    hubAnchor = { x: hx, y: hy };

    for (const { item, w, h, pos } of placed) {
      const cx = pos.x + shiftX;
      const cy = pos.y + shiftY;
      item.el.style.left = (cx - w / 2) + 'px';
      item.el.style.top = (cy - h / 2) + 'px';
    }

    const paths = [];
    for (const entry of edgePlacements) {
      const path = document.createElementNS(svgNs, 'path');
      path.classList.add('relationship-map-edge-line');
      path.dataset.relationshipId = entry.edge.id;
      const p1x = entry.p1x + shiftX;
      const p1y = entry.p1y + shiftY;
      const p2x = entry.p2x + shiftX;
      const p2y = entry.p2y + shiftY;
      if (entry.edgeCount === 1) {
        path.setAttribute('d', `M ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)}`);
      } else {
        const qx = entry.qx + shiftX;
        const qy = entry.qy + shiftY;
        path.setAttribute('d',
          `M ${p1x.toFixed(1)} ${p1y.toFixed(1)} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`);
      }
      paths.push(path);
      if (entry.edge.labelEl) {
        entry.edge.labelEl.style.left = (entry.labelX + shiftX).toFixed(1) + 'px';
        entry.edge.labelEl.style.top = (entry.labelY + shiftY).toFixed(1) + 'px';
      }
    }
    lines.replaceChildren(...paths);

    const rawFit = Math.min((vw - 16) / sceneW, (vh - 16) / sceneH);
    fitZoom = items.length ? Math.max(MIN_FIT_ZOOM, Math.min(1, Number(rawFit.toFixed(2)))) : 1;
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
    const currentName = cardContent(center?.name ?? t('unresolvedReference', { id: current }), center);
    currentName.id = 'relationship-map-current';
    hub.setAttribute('aria-labelledby', currentName.id);
    hub.append(currentName);
    if (!neighbors.length && center) hub.append(node('p', t('noRelationships'), 'relationship-map-empty'));

    hubNode = { el: hub, edges: [] };
    graphNodes = [];
    const edgeLabels = [];

    for (const { id: neighborId, entity, unavailable, relationships } of neighbors) {
      const tile = node('article', '', 'relationship-map-card relationship-map-neighbor');
      tile.dataset.neighborId = neighborId;
      if (entity) tile.dataset.entityType = entity.type;
      else tile.dataset.entityStatus = unavailable ? 'unavailable' : 'missing';
      const name = entity?.name ?? t(unavailable ? 'unresolvedReference' : 'mapMissingRecord', { id: neighborId });
      tile.append(cardContent(name, entity, entity && (() => {
        if (openingDetails) return;
        history.push(current);
        visit(neighborId);
      })));
      const edges = [];
      for (const { id: relationshipId, description } of relationships) {
        let labelEl;
        if (description) {
          labelEl = node('span', description, 'relationship-map-edge-label');
          labelEl.dataset.relationshipId = relationshipId;
          labelEl.dataset.neighborId = neighborId;
          labelEl.title = description;
          edgeLabels.push(labelEl);
        } else {
          const srOnly = node('span', '', 'sr-only relationship-map-edge-empty');
          srOnly.dataset.relationshipId = relationshipId;
          srOnly.dataset.neighborId = neighborId;
          srOnly.setAttribute('aria-label', t('mapUnlabeledRelationship'));
          tile.append(srOnly);
        }
        edges.push({ id: relationshipId, description, labelEl });
      }
      graphNodes.push({ el: tile, edges });
    }

    scene.replaceChildren(lines, ...edgeLabels, hub, ...graphNodes.map(item => item.el));
    scene.classList.toggle('is-empty', !neighbors.length);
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
