import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Button, Collapse, Group, Select, Stack, Text, TextInput } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { useMediaQuery } from '@mantine/hooks';
import SectionHeader from './SectionHeader.jsx';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import ListsItemRow from './ListsItemRow.jsx';
import ListsItemEditor from './ListsItemEditor.jsx';
import { ListsContext } from './ListsContext.js';
import { columnStateAttributes } from './dateColumns.js';
import { DateCellActions, DateCellContentInfo, DateCellOpenRequest } from './DateCells.jsx';
import './ContentLists.scss';

const actions = ['play','queue','list','display','launch','open'];
function presentation(item, index) {
  const action = actions.find(key => item[key]);
  const payload = item[action];
  const legacy = typeof item.action === 'string' && item.action ? item.action.toLowerCase() : null;
  const shown = action || legacy || 'play';
  return {...item, index, label:item.label || item.title || '', action:shown[0].toUpperCase()+shown.slice(1), input:action === 'open' ? `app:${payload}` : (typeof payload === 'string' ? payload : payload?.contentId) || item.input || ''};
}
function changesFor(item, changes) {
  const result = {...changes};
  delete result.uid; delete result.index;
  if ('label' in result && item.label == null) { result.title = result.label; delete result.label; }
  if ('action' in result || 'input' in result) {
    const original = presentation(item, 0);
    const view = {...original, ...changes};
    if (view.action !== original.action || view.input !== original.input) {
      // update-item merges, so the legacy input/action encoding must be cleared
      // explicitly or the item carries two targets and the server rejects it.
      for (const action of actions) result[action] = undefined;
      result.input = undefined;
      result.action = undefined;
      const selected = view.action.toLowerCase();
      const action = actions.includes(selected) ? selected : 'play';
      const prior = item[action];
      const input = action === 'open' ? view.input.replace(/^app:\s*/, '') : view.input;
      result[action] = action === 'open' ? input : (prior && typeof prior === 'object' ? {...prior, contentId:input} : {contentId:input});
    } else {
      delete result.action;
      delete result.input;
    }
  }
  return result;
}
const NARROW_QUERY = '(max-width: 700px)';

/** All columns, or at narrow width the one in focus (else the current one, else the first). */
function useVisibleColumns(columns, focusColumn) {
  // Read on the first render, so a phone never flashes every column first.
  const narrow = useMediaQuery(NARROW_QUERY, false, { getInitialValueInEffect: false });
  return useMemo(() => {
    if (!columns || !narrow || columns.length <= 1) return columns;
    const focused = columns.find((column) => column.key === focusColumn)
      || columns.find((column) => column.current)
      || columns[0];
    return [focused];
  }, [columns, narrow, focusColumn]);
}

/** The next editable column from `key` in `direction` (1 or -1), or null. */
function editableNeighbor(columns, key, direction) {
  const index = columns.findIndex((column) => column.key === key);
  if (index < 0) return null;
  for (let next = index + direction; next >= 0 && next < columns.length; next += direction) {
    const column = columns[next];
    if (!column.readOnly && !column.skipped) return column.key;
  }
  return null;
}

/**
 * Tab along a row. The actions object is created once, so the date cells that
 * receive it never re-render because of it; the pending open request lives in
 * its own state and is cleared as soon as the target cell has opened.
 */
function useDateCellActions(columns, emit) {
  const [request, setRequest] = useState(null);
  const latest = useRef({ columns, emit });
  latest.current = { columns, emit };
  const counter = useRef(0);
  const actions = useMemo(() => {
    const neighbor = (key, direction) => {
      const current = latest.current.columns;
      return current ? editableNeighbor(current, key, direction) : null;
    };
    return {
      update: (itemUid, column, changes) => latest.current.emit({ type: 'update-cell', itemUid, column, changes }),
      neighbor,
      tabOut: (itemUid, key, direction) => {
        const column = neighbor(key, direction);
        if (!column) return;
        counter.current += 1;
        setRequest({ itemUid, column, nonce: counter.current });
      },
      opened: (nonce) => setRequest((pending) => (pending?.nonce === nonce ? null : pending)),
    };
  }, []);
  return { actions, request };
}

/** The Input heading: one plain heading, or one per date column. */
function InputHeadings({ columns, renderColumnHeader }) {
  if (!columns) {
    return <div className="col-input"><Text size="xs" fw={600} c="dimmed">Input</Text></div>;
  }
  return columns.map((column) => (
    <div
      key={column.key}
      className="col-input"
      data-testid="column-heading"
      data-column-heading={column.key}
      {...columnStateAttributes(column)}
    >
      {renderColumnHeader ? renderColumnHeader(column) : <Text size="xs" fw={600} c="dimmed">{column.label}</Text>}
    </div>
  ));
}

/**
 * Emits UID-addressed list commands; the parent owns all mutations and IDs.
 *
 * Optional date columns: `columns` ([{key, label, current, readOnly, skipped}])
 * repeats the Input column once per column, `cellFor(item, column)` gives each
 * cell's `{value, action, active, filledByRow, marks}` (marks: [{key, text}], the host's
 * wording), and a cell edit is
 * emitted as `{type:'update-cell', itemUid, column, changes}`. Without
 * `columns` the table renders and behaves exactly as an ordinary list.
 * Below 700 px one column shows: `focusColumn`, else the current one.
 *
 * Host additions per row, with or without columns: `indicatorsFor(item)`
 * gives Config-column indicators ([{key, icon, label}]) and
 * `paramSectionsFor(item)` gives parameters-modal sections ([{key, title, render}]).
 */
export default function ListDraftEditor({
  list, onEdit, renderItemSettings, readOnly = false, allowParams = false,
  columns = null, cellFor, renderColumnHeader, focusColumn, indicatorsFor, paramSectionsFor,
}) {
  const visibleColumns = useVisibleColumns(columns, focusColumn);
  const [editing, setEditing] = useState(null);
  const [cache, setCache] = useState(new Map());
  const [collapsed, setCollapsed] = useState(() => new Set());
  const toggle = uid => setCollapsed(old => { const next = new Set(old); next.has(uid) ? next.delete(uid) : next.add(uid); return next; });
  const editingView = useMemo(() => editing?.item ? presentation(editing.item, 0) : null, [editing]);
  const sections = list.sections || [];
  const flatItems = useMemo(() => sections.flatMap((section, sectionIndex) =>
    section.items.map((item, itemIndex) => ({ ...presentation(item, itemIndex), sectionIndex, itemIndex }))
  ), [sections]);
  const setContentInfo = useCallback((id, info) => setCache(old => new Map(old).set(id,info)), []);
  const context = useMemo(() => ({sections,flatItems,contentInfoMap:cache,setContentInfo,inUseImages:new Set()}),[sections,flatItems,cache,setContentInfo]);
  const sensors = useSensors(useSensor(PointerSensor),useSensor(KeyboardSensor,{coordinateGetter:sortableKeyboardCoordinates}));
  const emit = edit => { if (!readOnly) onEdit(edit); };
  const { actions: dateCellActions, request: openRequest } = useDateCellActions(visibleColumns, emit);
  const columnProps = (item) => {
    const host = {
      extraIndicators: indicatorsFor?.(item),
      paramSections: paramSectionsFor?.(item),
    };
    if (!visibleColumns) return host;
    return {
      ...host,
      columns: visibleColumns,
      cells: visibleColumns.map((column) => cellFor?.(item, column) || {}),
    };
  };
  const move = (section,index,direction) => {
    const item=section.items[index];
    if (direction === 'up' && index > 0) emit({type:'move-item',itemUid:item.uid,beforeUid:section.items[index-1].uid});
    if (direction === 'down' && index < section.items.length-1) emit({type:'move-item',itemUid:item.uid,beforeUid:section.items[index+2]?.uid ?? null});
  };
  // The row menu's Reorder actions: to the top, to the bottom, or into another section.
  const moveItemTo = (section, index, item, action, target) => {
    if (action === 'top' && index) {
      emit({type:'move-item',itemUid:item.uid,beforeUid:section.items[0].uid});
    }
    if (action === 'bottom' && index < section.items.length - 1) {
      emit({type:'move-item',itemUid:item.uid,beforeUid:null});
    }
    if (action === 'section') {
      emit({type:'move-item',itemUid:item.uid,toSectionUid:sections[target].uid,beforeUid:null});
    }
  };
  const collisionDetection = args => {
    const kind = String(args.active.id).split(':')[0];
    return closestCenter({...args, droppableContainers:args.droppableContainers.filter(container => String(container.id).startsWith(`${kind}:`) && container.id !== args.active.id)});
  };
  const dragEnd = ({active,over}) => {
    if (readOnly || !over || active.id === over.id) return;
    const parse = id => { const match = String(id).match(/^(row|content):(.*)$/); if (!match) return null; for (let section=0;section<sections.length;section++) { const index=sections[section].items.findIndex(item=>item.uid===match[2]); if (index>=0) return {type:match[1],section,index}; } return null; };
    const a=parse(active.id), b=parse(over.id);
    if (!a || !b || a.type !== b.type) return;
    const first=sections[a.section]?.items[a.index], second=sections[b.section]?.items[b.index];
    if (!first || !second || first.uid === second.uid) return;
    if (a.type === 'content') emit({type:'swap-items',firstUid:first.uid,secondUid:second.uid});
    else emit({type:'move-item',itemUid:first.uid,...(a.section !== b.section ? {toSectionUid:sections[b.section].uid}:{}),beforeUid:a.section === b.section && a.index < b.index ? sections[b.section].items[b.index+1]?.uid ?? null : second.uid});
  };
  const viewClass = columns ? 'lists-view has-columns' : 'lists-view';
  return <ListsContext.Provider value={context}>
    <DateCellActions.Provider value={dateCellActions}>
    <DateCellOpenRequest.Provider value={openRequest}>
    <DateCellContentInfo.Provider value={cache}>
    <Stack className={viewClass} gap="xs">
    {flatItems.length > 0 && <div className="table-header">
      <div className="col-active"></div><div className="col-drag"></div>
      <div className="col-index"><Text size="xs" fw={600} c="dimmed">#</Text></div><div className="col-icon"></div>
      <div className="col-label"><Text size="xs" fw={600} c="dimmed">Label</Text></div><div className="col-divider"></div><div className="col-content-drag"></div>
      <div className="col-action"><Text size="xs" fw={600} c="dimmed">Action</Text></div><div className="col-preview"></div>
      <InputHeadings columns={visibleColumns} renderColumnHeader={renderColumnHeader}/>
      <div className="col-config"><Text size="xs" fw={600} c="dimmed">Config</Text></div><div className="col-menu"></div>
    </div>}<DndContext sensors={sensors} collisionDetection={collisionDetection} onDragEnd={dragEnd}><Stack gap="md">{sections.map((section, si) => <section key={section.uid} className="section-container">
    <div inert={readOnly ? '' : undefined}><SectionHeader showSettings={false} section={section} sectionIndex={si} collapsed={collapsed.has(section.uid)} onToggleCollapse={()=>toggle(section.uid)} onUpdate={(_,updates)=>updates && emit({type:'update-section',sectionUid:section.uid,changes:{title:updates.title || ''}})} onDelete={()=>emit({type:'delete-section',sectionUid:section.uid})} onDuplicate={()=>emit({type:'duplicate-section',sectionUid:section.uid})} onMoveUp={()=>emit({type:'move-section',sectionUid:section.uid,beforeUid:sections[si-1].uid})} onMoveDown={()=>emit({type:'move-section',sectionUid:section.uid,beforeUid:sections[si+2]?.uid ?? null})} isFirst={si===0} isLast={si===sections.length-1} itemCount={section.items.length}/></div>
    {!readOnly && <div className="draft-kbd-actions" aria-label={`Keyboard actions for section ${si+1}`} role="group"><TextInput size="xs" aria-label={`Section ${si+1} title`} value={section.title || ''} onChange={e=>emit({type:'update-section',sectionUid:section.uid,changes:{title:e.currentTarget.value}})}/><Button size="compact-xs" variant="subtle" onClick={()=>emit({type:'delete-section',sectionUid:section.uid})}>Delete section</Button><Button size="compact-xs" variant="subtle" onClick={()=>emit({type:'duplicate-section',sectionUid:section.uid})}>Duplicate section</Button><Button size="compact-xs" variant="subtle" disabled={si===0} onClick={()=>emit({type:'move-section',sectionUid:section.uid,beforeUid:sections[si-1].uid})}>Move section up</Button><Button size="compact-xs" variant="subtle" disabled={si===sections.length-1} onClick={()=>emit({type:'move-section',sectionUid:section.uid,beforeUid:sections[si+2]?.uid ?? null})}>Move section down</Button></div>}
    <Collapse in={!collapsed.has(section.uid)}>
    <SortableContext items={section.items.map(item=>`row:${item.uid}`)} strategy={verticalListSortingStrategy}><div className="items-container">{section.items.map((item,index) => {const view=presentation(item,index), label=view.label || `item ${index+1}`; return <div key={item.uid}>
      <div inert={readOnly ? '' : undefined}><ListsItemRow
        dragId={item.uid}
        allowParams={allowParams}
        {...columnProps(item)}
        allowSublistNavigation={false}
        allowNewSection={false}
        item={view}
        sectionIndex={si}
        sectionCount={sections.length}
        sections={sections}
        itemCount={section.items.length}
        onUpdate={changes=>emit({type:'update-item',itemUid:item.uid,changes:changesFor(item,changes)})}
        onToggleActive={()=>emit({type:'update-item',itemUid:item.uid,changes:{active:item.active === false}})}
        onDelete={()=>emit({type:'delete-item',itemUid:item.uid})}
        onDuplicate={()=>emit({type:'duplicate-item',itemUid:item.uid})}
        onEdit={()=>!readOnly && setEditing({item,sectionUid:section.uid})}
        onMoveItem={(action,target)=>moveItemTo(section,index,item,action,target)}
      /></div>
      {!readOnly && <div className="draft-kbd-actions" role="group" aria-label={`Keyboard actions for ${label}`}><Group gap="xs"><Button size="xs" variant="subtle" disabled={index===0} onClick={()=>move(section,index,'up')}>Move {label} up</Button><Button size="xs" variant="subtle" disabled={index===section.items.length-1} onClick={()=>move(section,index,'down')}>Move {label} down</Button><Button size="xs" variant="subtle" onClick={()=>setEditing({item,sectionUid:section.uid})}>Edit {label}</Button><Button size="xs" variant="subtle" onClick={()=>emit({type:'delete-item',itemUid:item.uid})}>Delete {label}</Button><Select size="xs" w={180} comboboxProps={{withinPortal:false}} aria-label={`Swap ${label} with`} placeholder="Swap with" value={null} data={sections.flatMap(s=>s.items.filter(other=>other.uid!==item.uid).map(other=>({value:other.uid,label:other.label || other.title || other.uid})))} onChange={uid=>uid && emit({type:'swap-items',firstUid:item.uid,secondUid:uid})}/></Group></div>}
      {renderItemSettings?.({item,readOnly})}</div>; })}</div></SortableContext>
    {!readOnly && <Button size="compact-sm" variant="subtle" color="gray" leftSection={<IconPlus size={14}/>} mt={4} onClick={()=>setEditing({item:null,sectionUid:section.uid})}>Add item</Button>}</Collapse></section>)}</Stack></DndContext>
    {!readOnly && <Group><Button size="xs" variant="light" leftSection={<IconPlus size={14}/>} onClick={()=>emit({type:'add-section',section:{title:`Section ${sections.length+1}`,items:[]}})}>Add section</Button></Group>}
    <ListsItemEditor hideSection opened={!!editing && !readOnly} item={editingView} sections={sections} onClose={()=>setEditing(null)} onSave={payload=>{if(editing.item) { emit({type:'update-item',itemUid:editing.item.uid,changes:changesFor(editing.item,payload)}); } else emit({type:'add-item',sectionUid:editing.sectionUid,item:changesFor({},payload)}); setEditing(null);}}/>
    </Stack>
    </DateCellContentInfo.Provider>
    </DateCellOpenRequest.Provider>
    </DateCellActions.Provider>
  </ListsContext.Provider>;
}
