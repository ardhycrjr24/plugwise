import { MAIN_CONTENT_ID } from '@/app/router';

/**
 * First focusable element: "Skip to main content" (33.10). It moves focus to `main` itself instead
 * of following the `#main-content` fragment, because the fragment would change the hash route.
 */
export function SkipLink() {
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={(event) => {
        event.preventDefault();
        document.getElementById(MAIN_CONTENT_ID)?.focus();
      }}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:font-semibold focus:text-on-primary"
    >
      Skip to main content
    </a>
  );
}
