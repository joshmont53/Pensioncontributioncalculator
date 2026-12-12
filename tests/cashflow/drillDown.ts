import { fireEvent, screen, within } from '@testing-library/react';

// The year drill-down's working cards (FAT-190) fold their working away until "Show working" is pressed.

/** Opens a card's working, if it isn't open yet, and gives the card. */
export function openWorking(card: HTMLElement): ReturnType<typeof within> {
  const show = within(card).queryByRole('button', { name: 'Show working ▾' });
  if (show) fireEvent.click(show);
  return within(card);
}

/** The Total tax liability card on Income detail, with its working open. */
export const taxWorking = () => openWorking(screen.getByRole('region', { name: 'Total tax liability' }));
export const findTaxWorking = async () => openWorking(await screen.findByRole('region', { name: 'Total tax liability' }));

/** The Summary's shortfall or surplus card. */
export const surplusCard = () => within(screen.getByRole('region', { name: /^(Shortfall and how it was funded|Surplus and where it went)$/ }));
export const findSurplusCard = async () => within(await screen.findByRole('region', { name: /^(Shortfall and how it was funded|Surplus and where it went)$/ }));
