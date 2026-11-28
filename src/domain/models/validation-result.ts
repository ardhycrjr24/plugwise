export type FieldErrors = Readonly<Record<string, string>>;

/** `isValid` is true exactly when `errors` is empty (6.14). */
export type ValidationResult<T> =
  | { readonly isValid: true; readonly value: T; readonly errors: Readonly<Record<string, never>> }
  | { readonly isValid: false; readonly errors: FieldErrors };
