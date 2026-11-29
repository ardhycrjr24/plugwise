import { useState } from 'react';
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
import { PAGE_STACK_CLASSES } from '@/components/layout/page-container';
import { PageHeader } from '@/components/layout/page-header';
import { PageSection } from '@/components/layout/page-section';
import { Button } from '@/components/shared/button';
import { DemoDataLabel } from '@/components/shared/demo-data-label';
import { DisplayValue } from '@/components/shared/display-value';
import { Disclaimer } from '@/components/shared/disclaimer';
import { ExampleTariffNotice } from '@/components/shared/example-tariff-notice';
import { NoticePanel } from '@/components/shared/notice-panel';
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
    <div className={PAGE_STACK_CLASSES}>
      <PageHeader
        title={DASHBOARD_PAGE_TITLE}
        actions={
          <>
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
          </>
        }
      />
      <NoticePanel>
        {isDemoData && <DemoDataLabel />}
        {settings.isExampleTariff && (
          <ExampleTariffNotice>
            <a href={hrefForRoute('settings')} className="text-accent underline">
              {TARIFF_SETTINGS_LINK_LABEL}
            </a>
          </ExampleTariffNotice>
        )}
        <Disclaimer />
      </NoticePanel>
      <PageSection title={SUMMARY_HEADING}>
        {outcome.ok ? (
          <SummaryCards summary={outcome.value} billingPeriodDays={billingPeriodDays} />
        ) : (
          <p className="text-ink-muted">{SUMMARY_UNAVAILABLE_MESSAGE}</p>
        )}
      </PageSection>
      <PageSection title={SETTINGS_IN_USE_HEADING}>
        <p className="panel px-4 py-3">
          Tariff: <DisplayValue value={formatCost(settings.tariffPerKwh)} /> per kWh. Billing
          period: {billingPeriodDays} {billingPeriodDays === 1 ? 'day' : 'days'}.
        </p>
      </PageSection>
      {outcome.ok && (
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
          <PageSection title={RANKING_HEADING}>
            <ConsumptionRanking ranking={outcome.value.ranking} />
          </PageSection>
          <PageSection title={CATEGORY_HEADING}>
            <CategoryDistribution categories={outcome.value.categories} />
          </PageSection>
        </div>
      )}
      <PageSection title={CHARTS_HEADING}>
        <DashboardCharts />
      </PageSection>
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
