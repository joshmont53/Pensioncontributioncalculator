// Database columns are snake_case; the app and engine use camelCase. The
// repository converts at the boundary, here, and nowhere else.

type CamelCase<S extends string> = S extends `${infer Head}_${infer Tail}`
  ? `${Head}${Capitalize<CamelCase<Tail>>}`
  : S;

/** The type of a row with its keys converted to camelCase. */
export type Camelize<T> = { [K in keyof T as K extends string ? CamelCase<K> : K]: T[K] };

const toCamel = (key: string) => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const toSnake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export function camelize<T extends object>(row: T): Camelize<T> {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [toCamel(k), v])) as Camelize<T>;
}

/** camelCase → snake_case keys. Keys whose value is undefined are dropped ("not changing"). */
export function snakeize(obj: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [toSnake(k), v]),
  );
}
