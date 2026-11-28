import type { PersistedData } from './data-set';

/** Demo_Data (26.3, D-4). Fixed ids keep E2E selectors and reference tests stable (DP-10). */
export const DEMO_DATA: PersistedData = {
  appliances: [
    {
      id: 'demo-ac',
      name: 'AC',
      category: 'Cooling',
      powerWatts: 500,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    },
    {
      id: 'demo-laptop',
      name: 'Laptop',
      category: 'Computing',
      powerWatts: 65,
      hoursPerDay: 8,
      daysPerPeriod: 30,
      quantity: 1,
    },
    {
      id: 'demo-led-lamp',
      name: 'LED lamp',
      category: 'Lighting',
      powerWatts: 10,
      hoursPerDay: 10,
      daysPerPeriod: 30,
      quantity: 1,
    },
  ],
  settings: { tariffPerKwh: 1500, currency: 'IDR', billingPeriodDays: 30, isExampleTariff: true },
  scenarios: [],
  isDemoData: true,
};
