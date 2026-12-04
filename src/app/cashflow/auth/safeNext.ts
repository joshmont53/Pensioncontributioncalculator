export const CASH_FLOW_HOME = '/cash-flow';
export const CASH_FLOW_LOGIN = '/cash-flow/login';

/**
 * Where to send the user after signing in. Only paths inside the cash flow
 * area are allowed, so a crafted link can't bounce someone to another site.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next) return CASH_FLOW_HOME;
  const inArea = next === CASH_FLOW_HOME || next.startsWith(`${CASH_FLOW_HOME}/`) || next.startsWith(`${CASH_FLOW_HOME}?`);
  if (!inArea || next.includes('\\') || next.startsWith(CASH_FLOW_LOGIN)) return CASH_FLOW_HOME;
  return next;
}
