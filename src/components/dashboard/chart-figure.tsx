import { useId, type ReactNode } from 'react';
import { DisplayValue } from '@/components/shared/display-value';
import { EmptyState } from '@/components/shared/empty-state';
import type { FormattedValue } from '@/domain/formatting/format';

export const NO_APPLIANCES_CHART_MESSAGE = 'No appliances are registered.';

/**
 * Vertical scrolling for large datasets (design §8.5): `max-h-96` is 24rem, so a chart of up to
 * ten rows keeps its natural height and larger ones scroll inside the graphic area. This is a plain
 * container, not a focusable `ScrollRegion`: the graphic is `aria-hidden`, so it must not be a tab
 * stop (`tabIndex={-1}` also stops browsers from making the scroller keyboard-focusable). The data
 * table below it is the keyboard and screen-reader alternative.
 */
export const CHART_GRAPHIC_SCROLL_CLASSES = 'max-h-96 overflow-y-auto overflow-x-hidden';

/** One row of the text alternative: the data point's label and its formatted values. */
export interface ChartTableRow {
  readonly key: string;
  readonly label: string;
  readonly values: readonly FormattedValue[];
}

export interface ChartFigureProps {
  /** Visible title with the Estimate_Label and the unit (14.7). */
  title: string;
  /** Header of the first table column: "Appliance" or "Category". */
  labelHeader: string;
  /** Headers of the value columns, one per entry of `ChartTableRow.values`. */
  valueHeaders: readonly string[];
  /** Every data point of the chart in display order (14.6). */
  rows: readonly ChartTableRow[];
  /** Limit messages for points left out of the graphic (DP-27). */
  notices: readonly string[];
  /** The graphic. It is hidden from assistive technology; the table replaces it (14.6). */
  children: ReactNode;
}

/**
 * A chart with its text alternative (design §8.5): `<figure>` named by a visible `<figcaption>`, an
 * `aria-hidden` graphic and a visually hidden data table. With no rows the empty-state message
 * replaces graphic and table (14.5).
 */
export function ChartFigure({
  title,
  labelHeader,
  valueHeaders,
  rows,
  notices,
  children,
}: ChartFigureProps) {
  const captionId = useId();
  if (rows.length === 0) {
    return (
      <section aria-labelledby={captionId} className="flex flex-col gap-2">
        <h3 id={captionId} className="text-base font-semibold">
          {title}
        </h3>
        <EmptyState hasGhost={false} title={NO_APPLIANCES_CHART_MESSAGE} />
      </section>
    );
  }
  // `relative overflow-hidden` contains the absolutely positioned `sr-only` table below: a table
  // ignores the 1px width of `sr-only`, and its content width otherwise widened the document's
  // scrollable area to 515 px at a 320 px viewport (34.1).
  return (
    <figure
      aria-labelledby={captionId}
      className="card relative m-0 flex flex-col gap-3 overflow-hidden"
    >
      <figcaption id={captionId} className="text-base font-semibold">
        {title}
      </figcaption>
      {notices.map((notice) => (
        <p key={notice} className="text-ink-muted text-sm">
          {notice}
        </p>
      ))}
      <div
        aria-hidden="true"
        tabIndex={-1}
        data-chart-graphic=""
        className={`text-ink-muted text-sm ${CHART_GRAPHIC_SCROLL_CLASSES}`}
      >
        {children}
      </div>
      <table className="sr-only">
        <caption>{`Data table: ${title}`}</caption>
        <thead>
          <tr>
            <th scope="col">{labelHeader}</th>
            {valueHeaders.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.label}</th>
              {row.values.map((value, index) => (
                <td key={valueHeaders[index] ?? index}>
                  <DisplayValue value={value} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
