// PUBLIC, WORTHLESS, ACCEPTED ONLY BY DEVELOPMENT BUILDS.
//
// The public half (raw Ed25519 key, base64url) of the TEST license key pair; its private seed is committed in
// scripts/dev/test-license/test-only-worthless-license-seed.mjs, so anyone can sign keys that verify against it.
//
// Never import this module: only test-licenses.gate.ts may `require` it, inside its build-time gated branch, so that
// webpack drops it from every build but `api:build:development`. A static import would put it into released bundles
// (scripts/checks/verify-server-image.mjs fails the image build if it gets there). Specs may import it.
export const TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY = 'RyudBAghCeF_A7M5Lx40iRq3sEuQ5R4CnDOLUMhbedY';
