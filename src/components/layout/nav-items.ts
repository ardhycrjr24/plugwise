import { Layers, LayoutDashboard, Plug, Settings, SlidersHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { RouteId } from '@/app/router';

export interface NavItem {
  readonly route: RouteId;
  readonly label: string;
  readonly href: string;
  readonly Icon: LucideIcon;
}

/** The five primary pages in navigation order (27.1); shared by the full and the compact nav. */
export const NAV_ITEMS = [
  { route: 'dashboard', label: 'Dashboard', href: '#/dashboard', Icon: LayoutDashboard },
  { route: 'appliances', label: 'Appliances', href: '#/appliances', Icon: Plug },
  { route: 'simulator', label: 'Simulator', href: '#/simulator', Icon: SlidersHorizontal },
  { route: 'scenarios', label: 'Scenarios', href: '#/scenarios', Icon: Layers },
  { route: 'settings', label: 'Settings', href: '#/settings', Icon: Settings },
] as const satisfies readonly NavItem[];
