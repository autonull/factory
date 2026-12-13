export type FailureKind =
  | 'auth' | 'rate_limit' | 'provider_outage' | 'model_unavailable' | 'network' | 'coding';

export function classifyError(message: string): FailureKind {
  const value = message.toLowerCase();
  if (/401|403|unauthor|authenticat|api key/.test(value)) return 'auth';
  if (/429|rate.?limit|quota|too many/.test(value)) return 'rate_limit';
  if (/404|model.*(not found|unavailable|unknown)/.test(value)) return 'model_unavailable';
  if (/econnrefused|enotfound|etimedout|eai_again|network|socket hang up|timed? ?out/.test(value)) {
    return 'network';
  }
  if (/\b5\d\d\b|bad gateway|service unavailable|overloaded/.test(value)) return 'provider_outage';
  return 'coding';
}
