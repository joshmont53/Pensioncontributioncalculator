// Form helpers for the cash flow screens (no components, so Vite can hot-reload).

/** aria props for a control inside <Field>. */
export const invalid = (id: string, error?: string) => ({
  'aria-invalid': Boolean(error),
  'aria-describedby': error ? `${id}-error` : undefined,
});

/** Field errors from a Zod-style issue list, first message per top-level field. */
export function fieldErrors<K extends string>(issues: { path: PropertyKey[]; message: string }[]): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const i of issues) {
    const k = String(i.path[0]) as K;
    out[k] ??= i.message;
  }
  return out;
}
