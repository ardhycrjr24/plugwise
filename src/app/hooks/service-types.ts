import type { BillingPeriodConflict } from '@/domain/calculations';
import type { FieldErrors } from '@/domain/models/validation-result';
import type { Clock } from '@/lib/clock';

/** Result of a service command (design §6.3). Services return values and never throw. */
export type ActionResult =
  | { ok: true }
  | { ok: false; reason: 'validation'; errors: FieldErrors }
  | { ok: false; reason: 'limit'; message: string }
  | { ok: false; reason: 'notFound' };

/** Result of saving the Settings (design §6.3; 7.3, 8.5, 8.6). */
export type SaveSettingsResult =
  ActionResult | { ok: false; reason: 'billingPeriodTooShort'; affected: BillingPeriodConflict };

/** Injected sources of ids and time. Defaults are `createId` and `systemClock`. */
export interface ServiceDeps {
  readonly newId?: () => string;
  readonly now?: Clock;
}

export const OK: ActionResult = { ok: true };
