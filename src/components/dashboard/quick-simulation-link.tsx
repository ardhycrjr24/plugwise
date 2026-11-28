import { SlidersHorizontal } from 'lucide-react';
import { QUICK_SIMULATION_HINT, QUICK_SIMULATION_LABEL } from '@/pages/dashboard-messages';
import { LINK_BUTTON_CLASSES, hrefForRoute } from './route-links';

/** Quick simulation control, shown with and without Appliances (13.9, 13.11). */
export function QuickSimulationLink() {
  return (
    <a
      href={hrefForRoute('simulator')}
      className={LINK_BUTTON_CLASSES}
      title={QUICK_SIMULATION_HINT}
    >
      <SlidersHorizontal size={16} aria-hidden="true" />
      {QUICK_SIMULATION_LABEL}
    </a>
  );
}
