// The fake repository wraps every method in vi.fn; in the browser a plain
// pass-through is enough.
export const vi = { fn: <T>(impl: T) => impl };
