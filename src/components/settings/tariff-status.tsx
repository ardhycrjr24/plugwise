import { BadgeCheck, FlaskConical } from 'lucide-react';
import { DisplayValue } from '@/components/shared/display-value';
import { VisuallyHidden } from '@/components/shared/visually-hidden';
import { formatCost } from '@/domain/formatting/format';
import type { ElectricitySettings } from '@/domain/models/settings';
import { EXAMPLE_TARIFF_STATUS, USER_TARIFF_STATUS } from '@/pages/settings-messages';

export interface TariffStatusProps {
  /** The stored settings, never the unsaved form values (7.9). */
  settings: ElectricitySettings;
}

/** 7.11: "Example tariff" or "Your tariff", with the stored tariff and billing period. */
export function TariffStatus({ settings }: TariffStatusProps) {
  const { tariffPerKwh, billingPeriodDays, isExampleTariff } = settings;
  const Icon = isExampleTariff ? FlaskConical : BadgeCheck;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-ink inline-flex items-center gap-1 font-semibold">
        <Icon size={16} aria-hidden="true" />
        {isExampleTariff ? EXAMPLE_TARIFF_STATUS : USER_TARIFF_STATUS}
      </span>
      <span>
        <VisuallyHidden>Saved tariff: </VisuallyHidden>
        <DisplayValue value={formatCost(tariffPerKwh)} /> per kWh
      </span>
      <span>
        Saved billing period: {billingPeriodDays} {billingPeriodDays === 1 ? 'day' : 'days'}
      </span>
    </span>
  );
}
