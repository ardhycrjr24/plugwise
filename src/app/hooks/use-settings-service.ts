import { useCallback, useMemo } from 'react';
import { checkBillingPeriodReduction } from '@/domain/calculations';
import type { SettingsDraft } from '@/domain/models/settings';
import { validateSettingsDraft } from '@/domain/validation';
import { OK, type SaveSettingsResult } from './service-types';
import { useAppDispatch } from './use-app-dispatch';
import { useAppliances } from './use-appliances';
import { useLatest } from './use-latest';
import { useScenarios } from './use-scenarios';
import { useSettings } from './use-settings';

/** Settings commands (design §6.3, §6.4). */
export interface SettingsService {
  /** 7.3, 8.5, 8.6. Never touches Appliances or Overrides (7.10). */
  saveSettings(draft: SettingsDraft): SaveSettingsResult;
  /** 7.13 */
  confirmExampleTariff(): void;
}

export function useSettingsService(): SettingsService {
  const appliances = useAppliances();
  const scenarios = useScenarios();
  const settings = useSettings();
  const dispatch = useAppDispatch();
  const latest = useLatest({ appliances, scenarios, settings });

  const saveSettings = useCallback(
    (draft: SettingsDraft): SaveSettingsResult => {
      const current = latest.current;
      const checked = validateSettingsDraft(draft);
      if (!checked.isValid) return { ok: false, reason: 'validation', errors: checked.errors };
      const affected = checkBillingPeriodReduction(current, checked.value.billingPeriodDays);
      if (affected !== null) return { ok: false, reason: 'billingPeriodTooShort', affected };
      // Parsed numbers are compared, not text (7.7, design §6.4).
      const isExampleTariff =
        current.settings.isExampleTariff &&
        checked.value.tariffPerKwh === current.settings.tariffPerKwh;
      dispatch({ type: 'settingsSaved', settings: { ...checked.value, isExampleTariff } });
      return OK;
    },
    [dispatch, latest]
  );

  const confirmExampleTariff = useCallback((): void => {
    dispatch({ type: 'exampleTariffConfirmed' });
  }, [dispatch]);

  return useMemo(
    () => ({ saveSettings, confirmExampleTariff }),
    [saveSettings, confirmExampleTariff]
  );
}
