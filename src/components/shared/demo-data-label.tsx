export const DEMO_DATA_LABEL_TEXT =
  'These are sample appliances to help you explore PlugWise. You can edit or delete them anytime.';

/** Shown while `isDemoData` is true (13.13, 26.9). The caller decides when to render it. */
export function DemoDataLabel() {
  return <p className="text-ink-muted text-sm">{DEMO_DATA_LABEL_TEXT}</p>;
}
