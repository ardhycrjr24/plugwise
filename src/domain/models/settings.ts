export interface ElectricitySettings {
  readonly tariffPerKwh: number;
  readonly currency: 'IDR';
  readonly billingPeriodDays: number;
  readonly isExampleTariff: boolean;
}

export interface SettingsDraft {
  tariffPerKwh: string;
  currency: string;
  billingPeriodDays: string;
}
