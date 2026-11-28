import { useHashRoute, type RouteMatch } from '@/app/router';
import { PageErrorBoundary, type ErrorBoundaryLogger } from '@/components/shared/error-boundary';
import { AppliancesPage } from '@/pages/appliances-page';
import { DashboardPage } from '@/pages/dashboard-page';
import { NotFoundPage } from '@/pages/not-found-page';
import { ScenariosPage } from '@/pages/scenarios-page';
import { SettingsPage } from '@/pages/settings-page';
import { SimulatorPage } from '@/pages/simulator-page';
export interface RouteOutletProps {
  /** Receives the context and error of a page that failed to render; wired to `logError` at the root. */
  onError: ErrorBoundaryLogger;
}
/** Constant key of the not-found state, so no URL text becomes part of any key. */
const NOT_FOUND_KEY = 'notFound';
function routeKey(match: RouteMatch): string {
  return match.kind === 'page' ? match.route : NOT_FOUND_KEY;
}
function renderPage(match: RouteMatch) {
  if (match.kind === 'redirectToDashboard') return null; // transient: the router replaces the hash (27.8)
  if (match.kind === 'notFound') return <NotFoundPage />;
  switch (match.route) {
    case 'dashboard':
      return <DashboardPage />;
    case 'appliances':
      return <AppliancesPage />;
    case 'simulator':
      return <SimulatorPage />;
    case 'scenarios':
      return <ScenariosPage />;
    case 'settings':
      return <SettingsPage />;
  }
}
/**
 * Maps the current hash route to its page. A page that throws is replaced by the fallback while
 * the shell and navigation stay mounted; changing the route clears the fallback (28.1, 28.4).
 * Leaving the Simulator clears the Working_Scenario in the shell (design §9.1), not here.
 */
export function RouteOutlet({ onError }: RouteOutletProps) {
  const match = useHashRoute();
  return (
    <PageErrorBoundary resetKey={routeKey(match)} onError={onError}>
      {renderPage(match)}
    </PageErrorBoundary>
  );
}
