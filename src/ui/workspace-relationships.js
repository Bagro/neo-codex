import { entityCombobox } from './workspace-combobox.js';

export function createRelationships({
  node, button, t, foldText, missing, sortBy, catalog: getCatalog, isWriting, redraw,
  confirmModal, openMenuAt, changeOther, pick, showMap
}) {
  let relationshipComposer = false;
  let relationshipDraft = { other: '', label: '' };
  let editingRelationship;

  function render(entity) {
    const catalog = getCatalog();
    const group = node('section', '', 'entry-section');
    const head = node('div', '', 'section-head');
    head.append(node('h3', t('relationships')));
    const actions = node('div', '', 'relationship-section-actions');
    actions.append(button(t('openRelationshipMap'), () => showMap(entity), 'section-action relationship-map-open'));
    const otherEntities = sortBy(catalog.entities.filter(item => item.id !== entity.id), item => item.name);
    if (otherEntities.length && !relationshipComposer) {
      actions.append(button('+ ' + t('add'), () => {
        relationshipComposer = true;
        relationshipDraft = { other: '', label: '' };
        redraw();
      }, 'section-action'));
    }
    head.append(actions);
    group.append(head);

    const existing = catalog.relationships.filter(item => item.entityIds.includes(entity.id));
    if (!existing.length && !relationshipComposer) {
      group.append(node('p', t('noRelationships'), 'section-empty'));
      return group;
    }

    const list = node('div', '', 'relation-list');
    for (const relationship of existing) {
      const description = relationship.descriptions[entity.id] || '';
      const otherId = relationship.entityIds.find(id => id !== entity.id);
      const related = catalog.entities.find(item => item.id === otherId);
      const row = node('div', '', 'relation-row');

      if (editingRelationship?.id === relationship.id) {
        const editWrap = node('div', '', 'relation-inline-edit');
        editWrap.append(node('span', related ? related.name : missing(otherId), 'relation-target'));
        const labelInput = node('input', '', 'inline-text-input');
        labelInput.value = editingRelationship.label;
        labelInput.maxLength = 512;
        labelInput.setAttribute('aria-label', t('relationshipLabel'));
        labelInput.addEventListener('input', () => { editingRelationship.label = labelInput.value; });
        const commitEdit = async () => {
          await changeOther('relationships', relationship, {
            entityIds: relationship.entityIds,
            descriptions: { ...relationship.descriptions, [entity.id]: editingRelationship.label }
          }, () => { editingRelationship = undefined; });
        };
        labelInput.addEventListener('keydown', event => {
          if (event.key === 'Enter') { event.preventDefault(); void commitEdit(); }
          if (event.key === 'Escape') { event.stopPropagation(); editingRelationship = undefined; redraw(); }
        });
        editWrap.append(
          labelInput,
          button(t('saveRecord'), () => { void commitEdit(); }, 'btn-gold compact'),
          button(t('cancel'), () => { editingRelationship = undefined; redraw(); }, 'btn-quiet')
        );
        row.append(editWrap);
        setTimeout(() => { labelInput.focus(); labelInput.select(); }, 0);
      } else {
        const main = node('div', '', 'relation-main');
        if (related) {
          main.append(button(related.name, () => { void pick(related); }, 'relation-target'));
        } else {
          main.append(node('span', missing(otherId), 'relation-missing'));
        }
        if (description) main.append(node('span', '—', 'relation-sep'), node('span', description, 'relation-label'));

        const actions = node('div', '', 'row-actions');
        const removeRel = async () => {
          const confirmed = await confirmModal({
            title: t('removeRelationship'),
            message: t('confirmRelationshipDelete'),
            confirmLabel: t('delete'),
            danger: true
          });
          if (!confirmed) return;
          await changeOther('relationships', relationship, null, () => {
            if (editingRelationship?.id === relationship.id) editingRelationship = undefined;
          });
        };
        actions.append(
          button(t('editRecord'), () => {
            editingRelationship = { id: relationship.id, label: description };
            redraw();
          }, 'row-action-btn'),
          button(t('delete'), () => { void removeRel(); }, 'row-action-btn danger')
        );
        row.addEventListener('contextmenu', async event => {
          const chosen = await openMenuAt(event, [
            { label: t('editRecord'), value: 'edit' },
            { label: t('removeRelationship'), value: 'remove', danger: true }
          ], related?.name || '');
          if (chosen === 'edit') {
            editingRelationship = { id: relationship.id, label: description };
            redraw();
          } else if (chosen === 'remove') {
            await removeRel();
          }
        });
        row.append(main, actions);
      }
      list.append(row);
    }
    group.append(list);

    if (relationshipComposer) {
      const composer = node('form', '', 'relation-composer');
      const picker = entityCombobox({
        node, button, t, foldText, choices: otherEntities, selected: () => relationshipDraft.other,
        onSelect(id) {
          relationshipDraft.other = id;
          addBtn.disabled = isWriting() || !relationshipDraft.other;
        }
      });
      const labelInput = node('input', '', 'inline-text-input');
      labelInput.value = relationshipDraft.label;
      labelInput.placeholder = t('relationshipLabel');
      labelInput.maxLength = 512;
      labelInput.setAttribute('aria-label', t('relationshipLabel'));
      const addBtn = button(t('add'), () => {}, 'btn-gold compact');
      addBtn.type = 'submit';
      addBtn.disabled = isWriting() || !relationshipDraft.other;
      labelInput.addEventListener('input', () => {
        relationshipDraft.label = labelInput.value;
        addBtn.disabled = isWriting() || !relationshipDraft.other;
      });
      composer.addEventListener('submit', event => {
        event.preventDefault();
        if (!relationshipDraft.other || isWriting()) return;
        void changeOther('relationships', null, {
          entityIds: [entity.id, relationshipDraft.other],
          descriptions: { [entity.id]: relationshipDraft.label }
        }, () => {
          relationshipComposer = false;
          relationshipDraft = { other: '', label: '' };
        });
      });
      composer.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          relationshipComposer = false;
          redraw();
        }
      });
      composer.append(picker, labelInput, addBtn, button(t('cancel'), () => {
        relationshipComposer = false;
        redraw();
      }, 'btn-quiet'));
      group.append(composer);
    }

    return group;
  }

  return {
    render,
    reset() {
      relationshipComposer = false;
      relationshipDraft = { other: '', label: '' };
      editingRelationship = undefined;
    }
  };
}
