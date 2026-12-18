/** Provider segment of a `provider/model` identifier ('opencode' when slash-less). */
export function providerNameOf(identifier: string): string {
  const slash = identifier.indexOf('/');
  return slash === -1 ? 'opencode' : identifier.slice(0, slash);
}
/** Display segment after the last slash (the whole identifier when slash-less). */
export function displayNameOf(identifier: string): string {
  return identifier.slice(identifier.lastIndexOf('/') + 1);
}
type FailureKind =
  | 'auth' | 'rate_limit' | 'provider_outage' | 'model_unavailable' | 'network' | 'coding';

/** Provider refused the prompt for context length (`.8` §2.3 overflow
 * guard): distinct from generic coding failures — retrying the same
 * session can only refuse again, so handlers block with a
 * wrap-up/Fresh remedy instead of looping. */
export function isContextOverflowError(message: string): boolean {
  return /context.{0,40}(length|window|limit|exceed|overflow|full|too|maximum)|maximum context|prompt is too long|input.{0,30}too long|max.*context.*tokens/i
    .test(message);
}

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
