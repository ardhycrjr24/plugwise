import { createContext } from 'react';
import { systemClock, type Clock } from '@/lib/clock';
import { downloadTextFile, type FileDownloader } from '@/services/export-download';

/** What an export needs from the outside: the time and the download mechanism (design §7.7). */
export interface ExportEnvironment {
  readonly now: Clock;
  readonly download: FileDownloader;
}

/** Defaults to the real clock and the browser download; `App` supplies the injected ones. */
export const ExportEnvironmentContext = createContext<ExportEnvironment>({
  now: systemClock,
  download: downloadTextFile,
});
