import React, { useEffect, useState } from 'react';
import { Modal, Group, Button, Alert, Stack, Text } from '@mantine/core';

/**
 * Modal that edits a list item's `params` with the item type's own Editor
 * (see ./registry.js). Save sends `{params: draft}`, Clear sends
 * `{params: null}`; both go through the row's `onUpdate`, which resolves to
 * `{ok, error}` from the Lists folder's mutation runner. A rejected or
 * `ok:false` save keeps the modal open and shows the error inline.
 *
 * A host may add `sections` ([{key, title, render}]), rendered below the
 * type's editor; `render({item})` draws the section, which saves on its own.
 * With sections but no parameter type the modal shows the sections and Done.
 */
export default function ItemParamsModal({
  opened, onClose, paramsType, item, itemLabel, onUpdate, log, sections = [],
}) {
  const [draft, setDraft] = useState(() => structuredClone(item.params || {}));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Start every opening from the stored params.
  useEffect(() => {
    if (!opened) return;
    setDraft(structuredClone(item.params || {}));
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const send = async (kind, updates) => {
    const context = { index: item.index, type: paramsType?.id };
    log?.info(`lists.item.params.${kind}`, context);
    setSaving(true);
    setError(null);
    let result;
    try {
      result = await onUpdate(updates);
    } catch (err) {
      result = { ok: false, error: err };
    }
    setSaving(false);
    if (result && result.ok === false) {
      // ok:false with no error means the folder refused the write because
      // another change was still in flight (ListsFolder mutate guard).
      const message = result.error
        ? (result.error.message || 'Could not save parameters')
        : 'Another change is still saving — try again';
      log?.warn(`lists.item.params.${kind}.failed`, { ...context, message });
      setError(message);
      return;
    }
    onClose();
  };

  const hasParams = item.params != null;
  const title = paramsType ? `${paramsType.label} · ${itemLabel}` : itemLabel;
  const footer = paramsType ? (
    <Group justify="flex-end" gap="xs">
      {hasParams && (
        <Button
          variant="subtle"
          color="red"
          size="xs"
          disabled={saving}
          onClick={() => send('clear', { params: null })}
        >
          Clear
        </Button>
      )}
      <Button variant="default" size="xs" disabled={saving} onClick={onClose}>Cancel</Button>
      <Button size="xs" loading={saving} onClick={() => send('save', { params: draft })}>Save</Button>
    </Group>
  ) : (
    <Group justify="flex-end" gap="xs">
      <Button variant="default" size="xs" onClick={onClose}>Done</Button>
    </Group>
  );

  return (
    <Modal opened={opened} onClose={onClose} size="lg" title={title}>
      <Stack gap="sm">
        {opened && paramsType && <paramsType.Editor value={draft} onChange={setDraft} />}
        {opened && sections.map(section => (
          <Stack key={section.key} gap={4} component="section" aria-label={section.title}>
            <Text size="sm" fw={600}>{section.title}</Text>
            {section.render({ item })}
          </Stack>
        ))}
        {error && <Alert color="red" variant="light" role="alert">{error}</Alert>}
        {footer}
      </Stack>
    </Modal>
  );
}
