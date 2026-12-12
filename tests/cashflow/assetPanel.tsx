import type { ReactElement } from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

// FAT-188: helpers for the Assets page's record panel and the asset forms on their own.

/** The open record panel. */
export const dialog = () => within(screen.getByRole('dialog'));
/** Opens a record from the list, e.g. "Open Halifax, Ann". */
export const openAsset = async (name: string | RegExp) => fireEvent.click(await screen.findByRole('button', { name }));
/** Clicks a pill in the panel's group (a ChoiceField or a sub-card's scenario pills). */
export const pick = (group: string, option: string | RegExp) => fireEvent.click(within(screen.getAllByRole('group', { name: group })[0]).getByRole('button', { name: option }));
/** The pill pressed in a group. */
export const pressed = (group: string) => within(screen.getAllByRole('group', { name: group })[0]).getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent ?? null;
/** The pills in a group. */
export const pills = (group: string) => within(screen.getAllByRole('group', { name: group })[0]).getAllByRole('button').map((b) => b.textContent);
/** Types into a box. */
export const set = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Opens every "More detail" section on screen. */
export const moreDetail = () => screen.queryAllByRole('button', { name: 'More detail ▾' }).forEach((b) => fireEvent.click(b));
/** A sub-card under the record, by its title. */
export const card = (title: string | RegExp) => within(screen.getByRole('region', { name: title }));
/** The record panel's Save. */
export const saveChanges = () => fireEvent.click(dialog().getByRole('button', { name: 'Save changes' }));

/**
 * An asset form on its own, as the Add asset page holds it: a Save button outside submits it by its id. Returns the
 * values saved.
 */
export function renderAssetForm(form: (p: { formId: string; onSave: (v: never) => Promise<void>; onDone: () => void }) => ReactElement) {
  const onSave = vi.fn(async (_v: never) => {});
  const onDone = vi.fn();
  render(<>{form({ formId: 'asset-form', onSave, onDone })}<button type="submit" form="asset-form">Save asset</button></>);
  return {
    onSave,
    onDone,
    save: () => fireEvent.click(screen.getByRole('button', { name: 'Save asset' })),
    /** The values of the last save. */
    saved: <T,>() => onSave.mock.calls.at(-1)?.[0] as T,
  };
}
