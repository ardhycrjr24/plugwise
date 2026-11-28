import { useId, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import {
  useApplianceService,
  useAppliances,
  useBaselineSummary,
  useIsDemoData,
  useSettings,
  type ActionResult,
} from '@/app/hooks';
import { ApplianceFormDialog } from '@/components/appliances/appliance-form-dialog';
import { CategoryDistribution } from '@/components/dashboard/category-distribution';
import { ConsumptionRanking } from '@/components/dashboard/consumption-ranking';
import { DashboardCharts } from '@/components/dashboard/dashboard-charts';
import { QuickSimulationLink } from '@/components/dashboard/quick-simulation-link';
import { hrefForRoute } from '@/components/dashboard/route-links';
import { SummaryCards } from '@/components/dashboard/summary-cards';
import { Button } from '@/components/shared/button';
import { DemoDataLabel } from '@/components/shared/demo-data-label';
import { DisplayValue } from '@/components/shared/display-value';
import { Disclaimer } from '@/components/shared/disclaimer';
import { ExampleTariffNotice } from '@/components/shared/example-tariff-notice';
import { PageHeading } from '@/components/shared/page-heading';
import { formatCost } from '@/domain/formatting/format';
import type { ApplianceDraft } from '@/domain/models/appliance';
import {
  ADD_APPLIANCE_LABEL,
  CATEGORY_HEADING,
  CHARTS_HEADING,
  DASHBOARD_PAGE_TITLE,
  RANKING_HEADING,
  SETTINGS_IN_USE_HEADING,
  SUMMARY_HEADING,
  SUMMARY_UNAVAILABLE_MESSAGE,
  TARIFF_SETTINGS_LINK_LABEL,
} from './dashboard-messages';
import { useAnnouncer } from '@/hooks/use-announcer';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { APPLIANCE_ADDED_MESSAGE, fieldsNeedAttentionMessage } from './appliances-messages';

interface DashboardSectionProps {
  title: string;
  children: ReactNode;
}

function DashboardSection({ title, children }: DashboardSectionProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Baseline overview: totals, ranking, categories and charts (Requirements 13, 14). */
export function DashboardPage() {
  useDocumentTitle(`${DASHBOARD_PAGE_TITLE} — PlugWise`);
  const appliances = useAppliances();
  const settings = useSettings();
  const isDemoData = useIsDemoData();
  const outcome = useBaselineSummary();
  const service = useApplianceService();
  const announce = useAnnouncer();
  const [isAddOpen, setIsAddOpen] = useState(false);
  const isEmpty = appliances.length === 0;
  const billingPeriodDays = settings.billingPeriodDays;

  // Same add flow as the Appliances page. The dialog guards against a second submit itself.
  const handleAddSubmit = (draft: ApplianceDraft): ActionResult => {
    const result = service.addAppliance(draft);
    if (result.ok) {
      announce(APPLIANCE_ADDED_MESSAGE, 'polite');
      setIsAddOpen(false);
    } else if (result.reason === 'validation') {
      announce(fieldsNeedAttentionMessage(Object.keys(result.errors).length), 'assertive');
    } else if (result.reason === 'limit') {
      announce(result.message, 'assertive');
    }
    return result;
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeading title={DASHBOARD_PAGE_TITLE} />
        <div className="flex flex-wrap items-center gap-3">
          {isEmpty && (
            <Button
              variant="primary"
              onClick={() => {
                setIsAddOpen(true);
              }}
            >
              <Plus size={16} aria-hidden="true" />
              {ADD_APPLIANCE_LABEL}
            </Button>
          )}
          <QuickSimulationLink />
        </div>
      </div>
      {isDemoData && <DemoDataLabel />}
      {settings.isExampleTariff && (
        <ExampleTariffNotice>
          <a href={hrefForRoute('settings')} className="text-accent underline">
            {TARIFF_SETTINGS_LINK_LABEL}
          </a>
        </ExampleTariffNotice>
      )}
      <Disclaimer />
      <DashboardSection title={SUMMARY_HEADING}>
        {outcome.ok ? (
          <SummaryCards summary={outcome.value} billingPeriodDays={billingPeriodDays} />
        ) : (
          <p className="text-ink-muted">{SUMMARY_UNAVAILABLE_MESSAGE}</p>
        )}
      </DashboardSection>
      <DashboardSection title={SETTINGS_IN_USE_HEADING}>
        <p>
          Tariff: <DisplayValue value={formatCost(settings.tariffPerKwh)} /> per kWh. Billing
          period: {billingPeriodDays} {billingPeriodDays === 1 ? 'day' : 'days'}.
        </p>
      </DashboardSection>
      {outcome.ok && (
        <>
          <DashboardSection title={RANKING_HEADING}>
            <ConsumptionRanking ranking={outcome.value.ranking} />
          </DashboardSection>
          <DashboardSection title={CATEGORY_HEADING}>
            <CategoryDistribution categories={outcome.value.categories} />
          </DashboardSection>
        </>
      )}
      <DashboardSection title={CHARTS_HEADING}>
        <DashboardCharts />
      </DashboardSection>
      {isAddOpen && (
        <ApplianceFormDialog
          appliance={null}
          billingPeriodDays={billingPeriodDays}
          onSubmit={handleAddSubmit}
          onCancel={() => {
            setIsAddOpen(false);
          }}
        />
      )}
    </div>
  );
}
