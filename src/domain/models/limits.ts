/** Numeric and size limits (requirement 39.1, D-14, D-15). */

export const MAX_APPLIANCES = 200;
export const MAX_SCENARIOS = 50;

/** Counted in Unicode code points. */
export const MAX_NAME_LENGTH = 100;
export const MAX_DESCRIPTION_LENGTH = 500;

export const MIN_POWER_WATTS = 0.1;
export const MAX_POWER_WATTS = 50_000;

export const MIN_HOURS_PER_DAY = 0.01;
export const MAX_HOURS_PER_DAY = 24;

export const MAX_FRACTION_DIGITS_POWER = 2;
export const MAX_FRACTION_DIGITS_HOURS = 2;
export const MAX_FRACTION_DIGITS_TARIFF = 2;

export const MIN_QUANTITY = 1;
export const MAX_QUANTITY = 100;

export const MIN_BILLING_PERIOD_DAYS = 1;
export const MAX_BILLING_PERIOD_DAYS = 366;

export const MIN_TARIFF_PER_KWH = 0;
export const MAX_TARIFF_PER_KWH = 100_000;

/** Derived: 0.1 × 0.01 × 1 × 1 / 1000. */
export const MIN_APPLIANCE_ENERGY_KWH = 0.000001;

export const MAX_ENERGY_KWH = 1_000_000_000;
export const MAX_COST_IDR = 1_000_000_000_000;

/** Derived: 50,000 × 24 × 366 × 100 / 1000. */
export const MAX_APPLIANCE_ENERGY_KWH = 43_920_000;

/** 5 MiB. */
export const MAX_IMPORT_FILE_BYTES = 5_242_880;

export const SCHEMA_VERSION = '1.0' as const;
export const SUPPORTED_CURRENCY = 'IDR' as const;
