import { codexRelationshipGraph, filterRelationshipGraph, relationshipEntityTypes } from './relationship-graph.js';
import { layoutRelationshipOverview, overviewBounds } from './relationship-overview-layout.js';
import { describeNode, drawGraphEdge, edgeLabels, endpointName, highlightHoveredRelationship, measureGraphElement, resetIcon,
  relationshipText, svgNs } from './relationship-map-elements.js';

import { routeOverview } from './relationship-overview-routing.js';

const MIN_ZOOM = 0.035;
const MAX_ZOOM = 1.6;

export function createRelationshipOverview({ node, button, t, lang, foldText, preferences, persist, pick, savePositions, readPositions }) {
  const types = new Set(preferences.types);
  let descriptions = preferences.descriptions;
  let showIsolated = preferences.showIsolated;
  let selected;
  let query = '';
  let view = preferences.view;
  let savedLayout;
  let saving;
  let layoutMessage;
  let previousCatalog;
  let previousLanguage;
  let mounted;

  function capture() {
    mounted?.capture();
  }

  function draw(parent, catalog, busy) {
    if (catalog !== previousCatalog || lang() !== previousLanguage) {
      mounted?.dispose();
      if (catalog !== previousCatalog) {
        savedLayout = catalog.relationshipLayout ?? { revision: null, positions: {} };
        layoutMessage = savedLayout.error ? 'mapLayoutUnavailable' : undefined;
      }
      previousCatalog = catalog;
      previousLanguage = lang();
      mounted = build(codexRelationshipGraph(catalog));
    }
    mounted.panel.inert = busy;
    parent.append(mounted.panel);
    mounted.restore();
  }

  async function saveMove(move) {
    if (saving || savedLayout.error || !savePositions) return;
    layoutMessage = undefined;
    const job = savePositions(savedLayout.revision, move);
    saving = job;
    mounted?.updateLayoutControls();
    try {
      savedLayout = await job;
    } catch (error) {
      layoutMessage = error.message === 'conflict' ? 'mapLayoutConflict' : 'mapLayoutSaveError';
      if (error.message === 'conflict') {
        try {
          savedLayout = await readPositions();
        } catch {
          savedLayout = { ...savedLayout, error: 'unreadable' };
          layoutMessage = 'mapLayoutUnavailable';
        }
      }
    } finally {
      saving = undefined;
      mounted?.relayout();
      mounted?.updateLayoutControls();
    }
  }

  function build(graph) {
    let visible;
    let layout;
    let cards;
    let renderedEdges;
    let nodeSizes;
    let edgeSizes;
    let cardDrag;
    let frame;
    let suppressClick = false;
    let viewTimer;
    let matches = [];
    let zoom = 1;
    let fitted = true;
    let drag;
    let panned = false;
    let opening = false;
    const panel = node('section', '', 'relationship-overview');
    const filters = node('div', '', 'story-filters overview-filters');
    const menu = node('details', '', 'story-filter');
    const summary = node('summary');
    const filterLabel = node('span', '', 'story-filter-label');
    const caret = node('span', '▾', 'story-filter-caret');
    caret.setAttribute('aria-hidden', 'true');
    summary.append(filterLabel, caret);
    const choices = node('div', '', 'story-filter-choices');
    menu.append(summary, choices);
    menu.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !menu.open) return;
      event.stopPropagation();
      menu.open = false;
      summary.focus();
    });
    menu.addEventListener('focusout', event => {
      // A label press can blur the summary without a new focus target.
      if (event.relatedTarget && !menu.contains(event.relatedTarget)) menu.open = false;
    });

    function checkbox(parent, label, changed) {
      const row = node('label', '', 'overview-check');
      const input = node('input');
      input.type = 'checkbox';
      input.addEventListener('change', () => changed(input.checked));
      row.append(input, node('span', label));
      parent.append(row);
      return input;
    }

    const typeChecks = new Map(relationshipEntityTypes.map(type => [
      type, checkbox(choices, t(type + 's'), checked => {
        if (checked) types.add(type);
        else types.delete(type);
        filterChanged();
      })
    ]));
    filters.append(menu);
    const descriptionCheck = checkbox(filters, t('mapShowDescriptions'), checked => {
      descriptions = checked;
      updateFilters();
      persist();
    });
    const isolatedCheck = checkbox(filters, t('mapShowIsolated'), checked => {
      showIsolated = checked;
      filterChanged();
    });

    const searchBox = node('div', '', 'overview-search');
    const search = node('input', '', 'inline-text-input');
    const results = node('div', '', 'story-filter-choices align-end overview-results');
    search.type = 'search';
    search.value = query;
    search.placeholder = t('searchEntities');
    search.setAttribute('aria-label', t('searchEntities'));
    results.setAttribute('role', 'group');
    results.setAttribute('aria-label', t('mapSearchResults'));
    results.hidden = true;
    searchBox.append(search, results);
    searchBox.addEventListener('focusout', event => {
      if (event.relatedTarget && !searchBox.contains(event.relatedTarget)) results.hidden = true;
    });
    search.addEventListener('focus', () => { results.hidden = !foldText(query); });
    search.addEventListener('input', () => {
      query = search.value;
      updateSearch();
      updateFilters();
      updateHighlight();
    });
    searchBox.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && !results.hidden) {
        event.stopPropagation();
        search.focus();
        results.hidden = true;
      } else if (event.target === search && event.key === 'ArrowDown' && matches.length) {
        event.preventDefault();
        results.hidden = false;
        results.querySelector('button').focus();
      } else if (event.target === search && event.key === 'Enter' && matches.length) {
        event.preventDefault();
        locate(matches[0].id);
      }
    });
    const resetFilters = button(t('resetTimelineFilters'), () => {
      types.clear();
      for (const type of relationshipEntityTypes) types.add(type);
      descriptions = true;
      showIsolated = false;
      query = search.value = '';
      filterChanged();
      search.focus({ preventScroll: true });
    }, 'section-action story-filter-reset');
    filters.append(searchBox, resetFilters);

    const empty = node('p', '', 'story-empty overview-empty');
    empty.setAttribute('role', 'status');
    const viewport = node('div', '', 'relationship-map-viewport');
    viewport.tabIndex = 0;
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', t('relationships'));
    const stage = node('div', '', 'overview-stage');
    const scene = node('div', '', 'relationship-map-scene');
    const lines = document.createElementNS(svgNs, 'svg');
    lines.classList.add('relationship-map-lines');
    lines.setAttribute('aria-hidden', 'true');
    stage.append(scene);
    viewport.append(stage);
    highlightHoveredRelationship(scene);
    const controls = node('footer', '', 'relationship-map-controls overview-controls');
    const open = button(t('mapOpenDetails'), () => { void openDetails(selected); }, 'btn-quiet overview-open');
    const clear = button(t('mapClearSelection'), () => {
      select(undefined);
      viewport.focus({ preventScroll: true });
    }, 'btn-quiet overview-clear');
    function mapControl(text, key, action) {
      const control = button(text, action, 'btn-quiet relationship-map-ctrl');
      control.setAttribute('aria-label', t(key));
      control.title = t(key);
      return control;
    }
    const zoomOut = mapControl('−', 'mapZoomOut', () => changeZoom(1 / 1.25));
    const zoomIn = mapControl('+', 'mapZoomIn', () => changeZoom(1.25));
    const resetView = mapControl('', 'mapResetView', () => { fit(); persist(); });
    resetView.append(resetIcon());
    const resetLayout = button(t('mapResetLayout'), () => { void saveMove(null); }, 'btn-quiet overview-reset-layout');
    resetLayout.hidden = !savePositions;
    const layoutStatus = node('span', '', 'story-secondary overview-layout-status');
    layoutStatus.setAttribute('role', 'status');
    controls.append(open, clear, zoomOut, zoomIn, resetView, resetLayout, layoutStatus);
    panel.append(filters, empty, viewport, controls);

    function updateLayoutControls() {
      const writable = savePositions && !savedLayout.error && !saving;
      resetLayout.disabled = !writable || !Object.keys(savedLayout.positions ?? {}).length;
      scene.classList.toggle('can-move-cards', Boolean(writable));
      layoutStatus.textContent = layoutMessage ? t(layoutMessage) : '';
      // Keep reset reachable when every entity is hidden or every saved position is stale.
      controls.hidden = !cards?.size && (resetLayout.hidden || resetLayout.disabled) && !layoutMessage;
      for (const control of [zoomOut, zoomIn, resetView]) control.hidden = !cards?.size;
    }

    function updateFilters() {
      const total = types.size;
      const all = total === relationshipEntityTypes.length;
      filterLabel.textContent = t('entryType') + (all ? '' : ' · ' + new Intl.NumberFormat(lang()).format(total));
      menu.classList.toggle('is-filtered', !all);
      for (const [type, check] of typeChecks) check.checked = types.has(type);
      descriptionCheck.checked = descriptions;
      isolatedCheck.checked = showIsolated;
      resetFilters.disabled = all && descriptions && !showIsolated && !query;
      scene.classList.toggle('hide-edge-labels', !descriptions);
    }

    function updateSearch() {
      const needle = foldText(query);
      matches = needle ? visible.nodes.map(item => item.entity).filter(entity => entity &&
        [entity.name, ...entity.aliases].some(value => foldText(value).includes(needle))) : [];
      matches.sort((a, b) => a.name.localeCompare(b.name, lang()));
      results.replaceChildren(...matches.map(entity => button(
        entity.name + ' · ' + t(entity.type), () => locate(entity.id), 'story-filter-all')));
      if (needle && !matches.length) results.append(node('p', t('mapNoSearchResults'), 'story-secondary'));
      results.hidden = !needle || !searchBox.contains(document.activeElement);
    }

    function updateHighlight() {
      const active = cards.has(selected);
      const near = new Set();
      for (const edge of renderedEdges) {
        const incident = edge.start === selected || edge.end === selected;
        if (incident) {
          near.add(edge.start);
          near.add(edge.end);
        }
        for (const el of [edge.path, ...edge.elements.filter(Boolean)]) {
          el.classList.toggle('is-muted', active && !incident);
          el.classList.toggle('is-incident', incident);
        }
      }
      const found = new Set(matches.map(entity => entity.id));
      for (const [id, { card, title, entity }] of cards) {
        card.classList.toggle('is-muted', active && !near.has(id) && selected !== id && !found.has(id));
        card.classList.toggle('is-selected', id === selected);
        card.classList.toggle('is-match', found.has(id));
        if (entity) title.setAttribute('aria-pressed', String(id === selected));
      }
      open.hidden = clear.hidden = !active;
    }

    function select(id) {
      selected = id;
      updateHighlight();
    }

    async function openDetails(id) {
      const entity = cards.get(id)?.entity;
      if (!entity || opening) return;
      opening = true;
      try {
        await pick(entity);
      } finally {
        opening = false;
      }
    }

    function render() {
      cancelCardDrag();
      visible = filterRelationshipGraph(graph, types, showIsolated);
      cards = new Map();
      const names = new Map(visible.nodes.map(item => [item.id, endpointName(item, t)]));
      const adjacency = new Map(visible.nodes.map(({ id }) => [id, []]));
      renderedEdges = visible.edges.map(edge => {
        const text = relationshipText(edge, names.get(edge.start), names.get(edge.end), t);
        adjacency.get(edge.start).push(text);
        adjacency.get(edge.end).push(text);
        return { ...edge, elements: edgeLabels(node, edge) };
      });
      const elements = [];
      for (const { id, entity, unavailable, isolated } of visible.nodes) {
        const card = node('article', '', 'relationship-map-card relationship-map-neighbor');
        card.dataset.entityId = id;
        const name = names.get(id);
        const title = entity ? button(name, () => select(id), 'relationship-map-name')
          : node('strong', name, 'relationship-map-name');
        if (entity) {
          card.dataset.entityType = entity.type;
          title.append(node('span', t(entity.type), 'relationship-map-kind'));
          title.addEventListener('dblclick', () => {
            select(id);
            void openDetails(id);
          });
          title.addEventListener('keydown', event => {
            if (event.key !== 'Enter' || event.repeat || selected !== id) return;
            event.preventDefault();
            void openDetails(id);
          });
        } else {
          card.dataset.entityStatus = unavailable ? 'unavailable' : 'missing';
          title.id = 'overview-name-' + id;
          card.setAttribute('role', 'group');
          card.setAttribute('aria-labelledby', title.id);
        }
        const detail = adjacency.get(id);
        if (!detail.length) {
          const status = t(isolated ? 'mapIsolatedEntity' : 'mapConnectionsFiltered');
          title.append(node('span', status, 'relationship-map-kind overview-card-status'));
        }
        card.append(title);
        describeNode(node, entity ? title : card, card, 'overview-relationships-' + id, detail);
        cards.set(id, { card, title, entity });
        elements.push(card);
      }
      viewport.hidden = !cards.size;
      empty.hidden = Boolean(cards.size);
      empty.textContent = t(graph.nodes.length ? 'mapNoVisibleEntities' : 'mapEmptyCodex');
      lines.replaceChildren();
      scene.replaceChildren(lines, ...renderedEdges.flatMap(edge => edge.elements.filter(Boolean)), ...elements);
      scene.style.zoom = '1';
      nodeSizes = [...cards].map(([id, { card }]) => ({ id, ...measureGraphElement(card) }));
      edgeSizes = renderedEdges.map(edge => ({ ...edge, labels: edge.elements.map(measureGraphElement) }));
      layout = layoutRelationshipOverview(nodeSizes, edgeSizes, visiblePositions());
      applyLayout(layout);
      updateFilters();
      updateSearch();
      updateHighlight();
      updateLayoutControls();
    }

    function visiblePositions() {
      return Object.fromEntries([...cards].filter(([id, { entity }]) =>
        entity && Object.hasOwn(savedLayout.positions ?? {}, id)).map(([id]) => [id, savedLayout.positions[id]]));
    }

    function applyLayout(next, previous, moved) {
      scene.style.width = next.width + 'px';
      scene.style.height = next.height + 'px';
      scene.style.setProperty('--overview-origin-x', -next.left + 'px');
      scene.style.setProperty('--overview-origin-y', -next.top + 'px');
      lines.setAttribute('viewBox', `${next.left} ${next.top} ${next.width} ${next.height}`);
      lines.setAttribute('width', String(next.width));
      lines.setAttribute('height', String(next.height));
      for (const card of next.cards) {
        if (moved && card.id !== moved) continue;
        const element = cards.get(card.id).card;
        element.style.left = card.x + 'px';
        element.style.top = card.y + 'px';
      }
      const byId = new Map(next.edges.map(edge => [edge.id, edge]));
      for (const edge of renderedEdges) {
        const geometry = byId.get(edge.id);
        if (previous?.get(edge.id) === geometry) continue;
        const path = drawGraphEdge(edge.id, geometry, edge.elements, edge.path);
        if (!edge.path) lines.append(path);
        edge.path = path;
      }
    }

    function relayout() {
      if (!nodeSizes) return;
      const center = viewport.isConnected && !viewport.hidden && !fitted ? readView() : undefined;
      layout = layoutRelationshipOverview(nodeSizes, edgeSizes, visiblePositions());
      applyLayout(layout);
      if (center) restoreView(center);
      else if (viewport.isConnected) fit();
    }

    function filterChanged() {
      const center = fitted || viewport.hidden ? undefined : readView();
      render();
      if (center && !viewport.hidden) restoreView(center);
      else fit();
      rememberView();
      persist();
    }

    function setZoom(value) {
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, value));
      scene.style.zoom = String(zoom);
      stage.style.padding = fitted ? '0' : `${viewport.offsetHeight / 2}px ${viewport.offsetWidth / 2}px`;
      zoomOut.disabled = zoom <= MIN_ZOOM;
      zoomIn.disabled = zoom >= MAX_ZOOM;
      scene.classList.toggle('can-pan', viewport.scrollWidth > viewport.clientWidth + 1 ||
        viewport.scrollHeight > viewport.clientHeight + 1);
    }

    function fit() {
      fitted = true;
      view = undefined;
      const scale = layout?.width ? Math.min((viewport.clientWidth - 8) / layout.width,
        (viewport.clientHeight - 8) / layout.height, 1) : 1;
      setZoom(scale);
      viewport.scrollTo((viewport.scrollWidth - viewport.clientWidth) / 2,
        (viewport.scrollHeight - viewport.clientHeight) / 2);
    }

    function viewportCenter() {
      const bounds = viewport.getBoundingClientRect();
      return { x: bounds.left + viewport.clientWidth / 2, y: bounds.top + viewport.clientHeight / 2 };
    }

    function changeZoom(factor) {
      const center = viewportCenter();
      const bounds = scene.getBoundingClientRect();
      const point = { x: (center.x - bounds.left) / zoom, y: (center.y - bounds.top) / zoom };
      fitted = false;
      setZoom(zoom * factor);
      const next = scene.getBoundingClientRect();
      viewport.scrollBy(next.left + point.x * zoom - center.x, next.top + point.y * zoom - center.y);
      rememberView();
      persist();
    }

    function locate(id) {
      results.hidden = true;
      select(id);
      const { card, title } = cards.get(id);
      fitted = false;
      setZoom(Math.max(zoom, 0.9));
      const center = viewportCenter();
      const bounds = card.getBoundingClientRect();
      viewport.scrollBy(bounds.left + bounds.width / 2 - center.x, bounds.top + bounds.height / 2 - center.y);
      title.focus({ preventScroll: true });
      rememberView();
      persist();
    }

    function readView(bounds = layout) {
      const center = viewportCenter();
      const box = scene.getBoundingClientRect();
      return { zoom, x: (center.x - box.left) / zoom + bounds.left, y: (center.y - box.top) / zoom + bounds.top };
    }

    function rememberView() {
      if (layout && !viewport.hidden && viewport.isConnected && !cardDrag?.active) {
        view = fitted ? undefined : readView();
      }
    }

    function restoreView(target, bounds = layout) {
      fitted = false;
      setZoom(target.zoom);
      const center = viewportCenter();
      const box = scene.getBoundingClientRect();
      viewport.scrollBy(box.left + (target.x - bounds.left) * zoom - center.x,
        box.top + (target.y - bounds.top) * zoom - center.y);
    }

    function previewCardDrag() {
      frame = undefined;
      const { id, point, origin, center, routes } = cardDrag;
      const moved = { ...origin, x: Math.max(-250000, Math.min(250000, origin.x + (point.x - cardDrag.x) / zoom)),
        y: Math.max(-250000, Math.min(250000, origin.y + (point.y - cardDrag.y) / zoom)) };
      if (cardDrag.moved?.x === moved.x && cardDrag.moved.y === moved.y) return;
      cardDrag.moved = moved;
      const positions = layout.cards.map(card => card.id === id ? moved : card);
      const edges = routeOverview(positions, edgeSizes, routes, id);
      const bounds = overviewBounds(positions, edges);
      cardDrag.geometry = { cards: positions, edges, ...bounds };
      applyLayout(cardDrag.geometry, cardDrag.preview, id);
      cardDrag.preview = new Map(edges.map(edge => [edge.id, edge]));
      restoreView(center, bounds);
    }

    function cancelCardDrag() {
      if (!cardDrag) return;
      const old = cardDrag;
      cardDrag = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      scene.classList.remove('is-moving-card');
      cards.get(old.id)?.card.classList.remove('is-moving');
      if (viewport.hasPointerCapture(old.pointer)) viewport.releasePointerCapture(old.pointer);
      if (old.active) {
        applyLayout(layout, undefined, old.id);
        if (old.fitted) fit();
        else restoreView(old.center);
      }
    }

    function dismissOutside(event) {
      if (!menu.contains(event.target)) menu.open = false;
      if (!searchBox.contains(event.target)) results.hidden = true;
    }
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape' && cardDrag) {
        suppressClick = true;
        cancelCardDrag();
        return;
      }
      if (event.key === 'Escape' && cards.has(selected)) {
        select(undefined);
        return;
      }
      if (event.target !== viewport) return;
      const delta = { ArrowLeft: [-48, 0], ArrowRight: [48, 0], ArrowUp: [0, -48], ArrowDown: [0, 48] }[event.key];
      if (!delta) return;
      event.preventDefault();
      fitted = false;
      viewport.scrollBy(...delta);
      rememberView();
      persist();
    });
    viewport.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary || cardDrag) return;
      suppressClick = false;
      const card = event.target.closest('.relationship-map-card');
      if (card && savePositions && !saving && !savedLayout.error && cards.get(card.dataset.entityId)?.entity) {
        cardDrag = { id: card.dataset.entityId, pointer: event.pointerId, x: event.clientX, y: event.clientY };
        return;
      }
      if (event.pointerType === 'touch' || card || event.target.closest('.relationship-map-edge-label')) return;
      panned = false;
      if (!scene.classList.contains('can-pan')) return;
      const bounds = viewport.getBoundingClientRect();
      if (event.clientX >= bounds.left + viewport.clientWidth || event.clientY >= bounds.top + viewport.clientHeight) return;
      drag = { x: event.clientX + viewport.scrollLeft, y: event.clientY + viewport.scrollTop };
      viewport.setPointerCapture(event.pointerId);
      scene.classList.add('is-panning');
    });
    viewport.addEventListener('pointermove', event => {
      if (cardDrag?.pointer === event.pointerId) {
        if (!cardDrag.active) {
          if (Math.hypot(event.clientX - cardDrag.x, event.clientY - cardDrag.y) < 5) return;
          const { id } = cardDrag;
          cardDrag.active = true;
          cardDrag.origin = layout.cards.find(card => card.id === id);
          cardDrag.center = readView();
          cardDrag.fitted = fitted;
          cardDrag.routes = new Map(layout.edges.map(edge => [edge.id, edge]));
          cardDrag.preview = cardDrag.routes;
          viewport.setPointerCapture(event.pointerId);
          scene.classList.add('is-moving-card');
          cards.get(id).card.classList.add('is-moving');
        }
        cardDrag.point = { x: event.clientX, y: event.clientY };
        if (frame === undefined) frame = requestAnimationFrame(previewCardDrag);
        return;
      }
      if (!drag) return;
      if (Math.abs(drag.x - event.clientX - viewport.scrollLeft) + Math.abs(drag.y - event.clientY - viewport.scrollTop) < 3) return;
      fitted = false;
      panned = true;
      viewport.scrollTo(drag.x - event.clientX, drag.y - event.clientY);
    });
    function endCardDrag(event) {
      if (cardDrag?.pointer !== event.pointerId) return;
      const current = cardDrag;
      if (!current.active) {
        cardDrag = undefined;
        return;
      }
      suppressClick = true;
      if (frame !== undefined) cancelAnimationFrame(frame);
      current.point = { x: event.clientX, y: event.clientY };
      previewCardDrag();
      cardDrag = undefined;
      scene.classList.remove('is-moving-card');
      cards.get(current.id).card.classList.remove('is-moving');
      const { id, x, y } = current.moved;
      layout = current.geometry;
      rememberView();
      void saveMove({ id, x, y });
      persist();
    }

    viewport.addEventListener('pointerleave', () => { if (!cardDrag?.active) cardDrag = undefined; });
    viewport.addEventListener('pointercancel', cancelCardDrag);
    viewport.addEventListener('lostpointercapture', event => {
      if (cardDrag?.pointer === event.pointerId) cancelCardDrag();
      drag = undefined;
      scene.classList.remove('is-panning');
      if (panned) {
        rememberView();
        persist();
      }
    });
    viewport.addEventListener('click', event => {
      if (suppressClick && event.detail) {
        event.stopPropagation();
        suppressClick = false;
      }
    }, true);
    viewport.addEventListener('click', event => {
      if (!panned && !event.target.closest('.relationship-map-card, .relationship-map-edge-label')) select(undefined);
      panned = false;
    });
    viewport.addEventListener('wheel', event => {
      if (cardDrag?.active) {
        event.preventDefault();
        return;
      }
      fitted = false;
      clearTimeout(viewTimer);
      viewTimer = setTimeout(() => { rememberView(); persist(); }, 180);
    });

    const resize = new ResizeObserver(() => {
      if (!viewport.isConnected || viewport.hidden || drag) return;
      if (cardDrag?.active) restoreView(cardDrag.center, cardDrag.geometry ?? layout);
      else if (fitted) fit();
      else restoreView(view ?? readView());
    });

    function detach() {
      document.removeEventListener('click', dismissOutside, true);
      document.removeEventListener('pointerup', endCardDrag, true);
      clearTimeout(viewTimer);
      resize.disconnect();
      cancelCardDrag();
    }

    return {
      panel, relayout, updateLayoutControls, rememberView,
      capture() {
        detach();
        rememberView();
      },
      restore() {
        document.addEventListener('click', dismissOutside, true);
        document.addEventListener('pointerup', endCardDrag, true);
        resize.observe(viewport, { box: 'border-box' });
        if (!layout) render();
        if (view) restoreView(view);
        else fit();
      },
      dispose: detach
    };
  }

  return {
    draw, capture,
    preferences() {
      mounted?.rememberView();
      return { types: [...types], descriptions, showIsolated, ...(view ? { view } : {}) };
    }
  };
}
