import { useCallback, useRef } from 'react';
import { useSettings, useSettingsService } from '@/app/hooks';
import { ExampleTariffNotice } from '@/components/shared/example-tariff-notice';
import { PageHeading } from '@/components/shared/page-heading';
import { DataManagement } from '@/components/settings/data-management';
import { SettingsForm } from '@/components/settings/settings-form';
import { StorageNotice } from '@/components/settings/storage-notice';
import type { SettingsDraft } from '@/domain/models/settings';
import { useAnnouncer } from '@/hooks/use-announcer';
import { useDocumentTitle } from '@/hooks/use-document-title';
import { fieldsNeedAttentionMessage } from './appliances-messages';
import {
  SETTINGS_PAGE_TITLE,
  SETTINGS_SAVED_MESSAGE,
  TARIFF_CONFIRMED_MESSAGE,
  billingPeriodTooShortMessage,
} from './settings-messages';

export function SettingsPage() {
  useDocumentTitle(`${SETTINGS_PAGE_TITLE} — PlugWise`);
  const settings = useSettings();
  const service = useSettingsService();
  const announce = useAnnouncer();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const handleSubmit = (draft: SettingsDraft) => {
    const result = service.saveSettings(draft);
    if (result.ok) {
      announce(SETTINGS_SAVED_MESSAGE, 'polite');
    } else if (result.reason === 'validation') {
      announce(fieldsNeedAttentionMessage(Object.keys(result.errors).length), 'assertive');
    } else if (result.reason === 'billingPeriodTooShort') {
      announce(billingPeriodTooShortMessage(result.affected), 'assertive');
    }
    return result;
  };

  const handleConfirmTariff = (): void => {
    service.confirmExampleTariff();
    announce(TARIFF_CONFIRMED_MESSAGE, 'polite');
    // The "Confirm tariff" control disappears, so focus would otherwise fall back to the page.
    headingRef.current?.focus();
  };

  const handleResetCompleted = useCallback((): void => {
    headingRef.current?.focus();
  }, []);
  return (
    <div className="flex flex-col gap-6">
      <PageHeading ref={headingRef} title={SETTINGS_PAGE_TITLE} />
      {settings.isExampleTariff && <ExampleTariffNotice onConfirm={handleConfirmTariff} />}
      <SettingsForm settings={settings} onSubmit={handleSubmit} />
      <DataManagement onResetCompleted={handleResetCompleted} />
      <StorageNotice />
    </div>
  );
}
