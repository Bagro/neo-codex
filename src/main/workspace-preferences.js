import { bindingUuid, uuid } from './records.js';
import { timelineTypes } from '../ui/timeline.js';

const entityTypes = ['character', 'location', 'object', 'event'];
const views = [...entityTypes, 'relationships', 'timeline', 'books'];
const values = (items, valid) => Array.isArray(items) ? [...new Set(items.filter(valid))] : [];
const sectionKey = value => typeof value === 'string' && value.length <= 512;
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
  return {
    activeView: views.includes(input?.activeView) ? input.activeView : 'character',
    entities,
    relationships: {
      types: Array.isArray(relationships?.types) ? values(relationships.types, type => entityTypes.includes(type))
        : [...entityTypes],
      descriptions: relationships?.descriptions !== false,
      showIsolated: relationships?.showIsolated === true
    },
    timeline: {
      bookIds: values(timeline?.bookIds, bindingUuid),
      kinds: values(timeline?.kinds, kind => timelineTypes.includes(kind)),
      entities: Object.fromEntries(entityTypes.slice(0, 3).map(type => [type, values(timeline?.entities?.[type], uuid)])),
      undated: timeline?.undated === true
    }
  };
}
