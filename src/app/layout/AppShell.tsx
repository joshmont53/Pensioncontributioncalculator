import { Outlet } from 'react-router';
import { TopBar } from './TopBar';

/** Every page sits under the one top bar (FAT-151); the page scrolls beneath it. */
export default function AppShell() {
  return (
    <div className="flex h-full flex-col bg-surface">
      <TopBar />
      <div className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </div>
    </div>
  );
}
