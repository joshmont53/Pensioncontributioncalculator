// The shared component library (FAT-150). Screens import from here, not from
// components/ui directly, so the look is set in one place.
export { color } from './tokens';
export { Button, buttonStyles, type ButtonProps } from './Button';
export { Badge, badgeStyles } from './Badge';
export { Card, CardHeader, cardClass } from './Card';
export { SegmentedControl, SegmentedLinks, type SegmentLink, type SegmentOption } from './Segmented';
export { ViewSwitch } from './ViewSwitch';
export { PageHeader } from './PageHeader';
export { RecordGroup, RecordRow } from './RecordList';
export { panelSpace, RecordPanel } from './RecordPanel';
export { TypeTiles, type TypeTile } from './TypeTiles';
export { MoreDetail } from './MoreDetail';
export { PanelSection } from './PanelSection';
export { ChoicePills, type ChoicePill } from './ChoicePills';
export { ScenarioTabs } from './ScenarioTabs';
export { SubCard, type SubCardItem } from './SubCard';
export { StepPage, type Step } from './StepPage';
export type { ViewMode } from '@calc/core';
export { TabLinks, TabList, tabIds, type TabItem, type TabLinkItem } from './Tabs';
export { DataTable, Th, Td, Tr } from './Table';
export { KeyFigure } from './KeyFigure';
export { EmptyState, ErrorState, InlineError, LoadingState, Notice } from './States';
export { Field, Input, Label, MoneyInput, NativeSelect, Textarea } from './Field';
export { ConfirmDialog, FormDialog } from './Dialog';
export { InlineForm } from './InlineForm';
export { Switch } from './Switch';
export { Popover, PopoverAnchor, PopoverContent } from '../components/ui/popover';
export { Menu, MenuItem, MenuLink, MenuNote } from './Menu';
