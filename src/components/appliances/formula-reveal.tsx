/** Energy formula of criterion 9.1. */
export const ENERGY_FORMULA_TEXT =
  'Energy (kWh) = (Power (W) × Hours per day × Days × Quantity) / 1000';
/** Cost formula of criterion 10.1. */
export const COST_FORMULA_TEXT = 'Estimated cost = Energy (kWh) × Tariff per kWh';

/** Keyboard-operable reveal of both formulas without leaving the page (5.4). */
export function FormulaReveal() {
  return (
    <details className="card">
      <summary className="min-h-10 cursor-pointer py-2 font-medium">
        How these estimates are calculated
      </summary>
      <div className="mt-3 flex flex-col gap-2 text-ink-muted">
        <p>{ENERGY_FORMULA_TEXT}</p>
        <p>{COST_FORMULA_TEXT}</p>
      </div>
    </details>
  );
}
