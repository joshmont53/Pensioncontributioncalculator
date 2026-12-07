// Small line icons for the workspace (decorative; buttons carry their own labels).

const svg = { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const MoreIcon = () => (
  <svg {...svg}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>
);
export const SidebarIcon = () => (
  <svg {...svg}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
);
export const NewTabIcon = () => (
  <svg {...svg} width={13} height={13}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);
export const ChevronDownIcon = () => (
  <svg {...svg} width={12} height={12} strokeWidth={2.5}><path d="m6 9 6 6 6-6" /></svg>
);
