// PUBLIC, WORTHLESS, ACCEPTED ONLY BY DEVELOPMENT BUILDS.
//
// The private half (Ed25519 seed, base64url) of the TEST license key pair. It is committed on purpose: anyone may sign
// keys with it. Only a development build of the API (`api:build:development`, which `pnpm serve` runs) accepts such
// keys (apps/api/src/license/test-licenses.gate.ts). Released images and packages never do, and
// scripts/checks/verify-server-image.mjs fails the image build when this value or the public key is in it.
//
// Used by `pnpm serve --license=...` / `pnpm dev:license` (scripts/dev/dev-license.mts). It lives outside apps/api/src,
// so no API bundle can ever include it. Never use it for anything but development and QA of development builds.
export const TEST_ONLY_WORTHLESS_LICENSE_SEED = 'Q2EyaifTGZyNtj2l7rBEr89A5u1taJpBw9zIYtA_wbE';
