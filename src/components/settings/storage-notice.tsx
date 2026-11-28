import { HardDrive } from 'lucide-react';
import { STORAGE_NOTICE_TEXT } from '@/pages/settings-messages';

/** 20.6: states that data stays in this browser and is not backed up remotely. */
export function StorageNotice() {
  return (
    <p className="text-ink-muted flex items-start gap-2 text-sm">
      <HardDrive size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>{STORAGE_NOTICE_TEXT}</span>
    </p>
  );
}
