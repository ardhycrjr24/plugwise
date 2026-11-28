import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Announce, AnnouncePoliteness } from '@/app/hooks/use-persistence-announcements';
import { AnnouncerContext } from '@/hooks/use-announcer';

/** How long an announced message stays in its region before it is removed. */
const ANNOUNCEMENT_LIFETIME_MS = 5000;

interface AnnouncementItem {
  readonly id: number;
  readonly text: string;
}

export interface LiveAnnouncerProps {
  children?: ReactNode;
}

/**
 * Mounts one polite and one assertive live region at startup (they must exist before their content
 * changes, 33.8). Each `announce` call adds its own keyed element in the next animation frame, so
 * the same text twice in a row is announced twice. The regions are not focusable, so announcing
 * never moves focus (design §11.5).
 */
export function LiveAnnouncer({ children }: LiveAnnouncerProps) {
  const [polite, setPolite] = useState<readonly AnnouncementItem[]>([]);
  const [assertive, setAssertive] = useState<readonly AnnouncementItem[]>([]);
  const nextId = useRef(0);
  const cleanups = useRef(new Set<() => void>());

  const announce = useCallback<Announce>((message: string, politeness: AnnouncePoliteness) => {
    const setItems = politeness === 'assertive' ? setAssertive : setPolite;
    nextId.current += 1;
    const item: AnnouncementItem = { id: nextId.current, text: message };
    let timeoutId: number | undefined;
    const frameId = window.requestAnimationFrame(() => {
      setItems((items) => [...items, item]);
      timeoutId = window.setTimeout(() => {
        setItems((items) => items.filter((existing) => existing.id !== item.id));
      }, ANNOUNCEMENT_LIFETIME_MS);
    });
    cleanups.current.add(() => {
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timeoutId);
    });
  }, []);

  useEffect(() => {
    const pending = cleanups.current;
    return () => {
      pending.forEach((cleanup) => {
        cleanup();
      });
      pending.clear();
    };
  }, []);

  const value = useMemo(() => announce, [announce]);

  return (
    <AnnouncerContext.Provider value={value}>
      {children}
      <div className="sr-only">
        <div role="status" aria-live="polite" aria-atomic="false" data-testid="live-polite">
          {polite.map((item) => (
            <p key={item.id}>{item.text}</p>
          ))}
        </div>
        <div role="alert" aria-live="assertive" aria-atomic="false" data-testid="live-assertive">
          {assertive.map((item) => (
            <p key={item.id}>{item.text}</p>
          ))}
        </div>
      </div>
    </AnnouncerContext.Provider>
  );
}
