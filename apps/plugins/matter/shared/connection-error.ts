/**
 * Why the connection to the Matter sidecar failed, as a stable key the page translates (`lastError.cause`). The English
 * `message` beside it stays for logs; `detail` is the technical part worth showing under the translation. `sidecar`: the
 * sidecar sent a contract error, which the page translates by its code.
 */
export const CONNECTION_ERROR_CAUSES = [
  'unreachable',
  'tls',
  'timeout',
  'stream_contract',
  'stream_cut_off',
  'stream_closed',
  'stream_silent',
  'http_unauthorized',
  'http_forbidden',
  'http_not_sidecar',
  'http_status',
  'url_invalid',
  'url_protocol',
  'response_too_large',
  'response_not_json',
  'response_contract',
  'credential_unreadable',
  'deployment_settings',
  'host_version_unavailable',
  'unsupported_combination',
  'unexpected',
  'sidecar',
] as const;
export type ConnectionErrorCause = (typeof CONNECTION_ERROR_CAUSES)[number];
