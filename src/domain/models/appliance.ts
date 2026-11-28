export const APPLIANCE_CATEGORIES = [
  'Cooling',
  'Computing',
  'Lighting',
  'Kitchen',
  'Entertainment',
  'Other',
] as const;

export type ApplianceCategory = (typeof APPLIANCE_CATEGORIES)[number];

export type ApplianceId = string;

export interface Appliance {
  readonly id: ApplianceId;
  readonly name: string;
  readonly category: ApplianceCategory;
  readonly powerWatts: number;
  readonly hoursPerDay: number;
  readonly daysPerPeriod: number;
  readonly quantity: number;
  readonly description?: string;
}

/** Raw form state: every field is the text the user typed. */
export interface ApplianceDraft {
  name: string;
  category: string;
  powerWatts: string;
  hoursPerDay: string;
  daysPerPeriod: string;
  quantity: string;
  description: string;
}
