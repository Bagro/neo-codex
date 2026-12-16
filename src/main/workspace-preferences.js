import { bindingUuid, uuid } from './records.js';
import { firstMinute, lastMinute } from '../ui/timeline-axis.js';
import { mainTimeline } from '../ui/timeline-membership.js';
import { timelineTypes } from '../ui/timeline.js';

const entityTypes = ['character', 'location', 'object', 'event'];
const views = [...entityTypes, 'relationships', 'timeline', 'documentation', 'books'];
const values = (items, valid) => Array.isArray(items) ? [...new Set(items.filter(valid))] : [];
const sectionKey = value => typeof value === 'string' && value.length <= 512;
const documentModes = ['edit', 'preview', 'split'];
const timelineId = value => value === mainTimeline || uuid(value);
const scroll = value => Number.isFinite(value) && value >= 0 ? value : 0;

export function workspacePreferences(input) {
  const entities = {};
  for (const type of entityTypes) {
    const view = input?.entities?.[type];
    if (!view || typeof view !== 'object') continue;
    const selected = uuid(view.selected) ? view.selected : undefined;
    entities[type] = {
      selected,
      query: typeof view.query === 'string' ? view.query : '',
      bookFilter: bindingUuid(view.bookFilter) ? view.bookFilter : '',
      categoryFilter: view.categoryFilter === '' || uuid(view.categoryFilter) ? view.categoryFilter : 'all',
      listScroll: scroll(view.listScroll),
      detailScroll: selected ? scroll(view.detailScroll) : 0,
      mentionsExpanded: !!selected && view.mentionsExpanded === true,
      expandedBooks: selected ? values(view.expandedBooks, bindingUuid) : [],
      expandedChapters: selected ? values(view.expandedChapters, sectionKey) : [],
      expandedScenes: selected ? values(view.expandedScenes, sectionKey) : []
    };
  }
  const timeline = input?.timeline;
  const relationships = input?.relationships;
  const view = relationships?.view;
  const documentation = input?.documentation;
  return {
    activeView: views.includes(input?.activeView) ? input.activeView : 'character',
    entities,
    relationships: {
      types: Array.isArray(relationships?.types) ? values(relationships.types, type => entityTypes.includes(type))
        : [...entityTypes],
      descriptions: relationships?.descriptions !== false,
      showIsolated: relationships?.showIsolated === true,
      ...(view && Number.isFinite(view.zoom) && Number.isFinite(view.x) && Number.isFinite(view.y) ?
        { view: { zoom: Math.min(1.6, Math.max(0.035, view.zoom)), x: view.x, y: view.y } } : {})
    },
    documentation: {
      selected: uuid(documentation?.selected) ? documentation.selected : undefined,
      query: typeof documentation?.query === 'string' ? documentation.query : '',
      bookFilter: bindingUuid(documentation?.bookFilter) ? documentation.bookFilter : '',
      mode: documentModes.includes(documentation?.mode) ? documentation.mode : 'edit',
      listScroll: scroll(documentation?.listScroll),
      editorScroll: scroll(documentation?.editorScroll),
      previewScroll: scroll(documentation?.previewScroll)
    },
    timeline: {
      bookIds: values(timeline?.bookIds, bindingUuid),
      kinds: values(timeline?.kinds, kind => timelineTypes.includes(kind)),
      entities: Object.fromEntries(entityTypes.slice(0, 3).map(type => [type, values(timeline?.entities?.[type], uuid)])),
      undated: timeline?.undated === true,
      ageCharacterIds: values(timeline?.ageCharacterIds, uuid),
      selected: timelineId(timeline?.selected) ? timeline.selected : mainTimeline,
      parallel: timeline?.parallel === true,
      tracks: values(timeline?.tracks, timelineId),
      undatedTracks: values(timeline?.undatedTracks, timelineId),
      start: Number.isFinite(timeline?.start) ? timeline.start : undefined,
      span: Number.isFinite(timeline?.span) && timeline.span > 0 ? timeline.span : undefined,
      anchor: Number.isFinite(timeline?.anchor) && timeline.anchor >= firstMinute && timeline.anchor < lastMinute
        ? timeline.anchor : undefined,
      trackScroll: scroll(timeline?.trackScroll),
      scroll: Object.fromEntries(Object.entries(timeline?.scroll ?? {})
        .filter(([id]) => timelineId(id) || id === 'parallel').map(([id, value]) => [id, scroll(value)]))
    }
  };
}
