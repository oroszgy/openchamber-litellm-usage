/**
 * Why a LiteLLM candidate is not a usable target. Shared by the service (which
 * logs the reasons and puts them in the card error) and the picker page (which
 * lists excluded providers muted).
 */
export type ExclusionCode =
  | 'disabled'
  | 'no_key'
  | 'unauthorized'
  | 'unsupported_proxy'
  | 'provider_unreachable'
  | 'upstream_error';

const REASONS: Record<ExclusionCode, string> = {
  disabled: 'disabled in OpenCode',
  no_key: 'no API key',
  unauthorized: 'key rejected',
  unsupported_proxy: 'not a LiteLLM proxy',
  provider_unreachable: 'could not be reached',
  upstream_error: 'returned an error',
};

export function describeExclusion(code: ExclusionCode): string {
  return REASONS[code];
}
