/** The Matter terms the plugin explains, each under `glossary.<term>` (name, question, short, more) in en/de.json. */
export const GLOSSARY_TERMS = [
  'commissioning',
  'setupCode',
  'sharingCode',
  'attestation',
  'fabric',
  'sidecar',
  'endpoint',
  'sharing',
] as const;
export type GlossaryTerm = (typeof GLOSSARY_TERMS)[number];
