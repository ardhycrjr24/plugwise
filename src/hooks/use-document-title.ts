import { useEffect } from 'react';

/**
 * Sets `document.title` while the calling component is mounted and restores the previous title on
 * unmount or when the title changes (33.10).
 *
 * @param title - the full document title for the current view
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;
    return () => {
      document.title = previousTitle;
    };
  }, [title]);
}
