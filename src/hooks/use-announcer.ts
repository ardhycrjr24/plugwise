import { createContext, useContext } from 'react';
import type { Announce } from '@/app/hooks/use-persistence-announcements';

export const AnnouncerContext = createContext<Announce | null>(null);

/** Returns `announce(message, politeness)`; throws outside a `LiveAnnouncer`. */
export function useAnnouncer(): Announce {
  const announce = useContext(AnnouncerContext);
  if (announce === null) {
    throw new Error('useAnnouncer must be used inside LiveAnnouncer');
  }
  return announce;
}
