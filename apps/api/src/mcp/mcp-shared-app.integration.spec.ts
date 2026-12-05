import { LOCAL_PUBLIC_URL, McpTestApp, startMcpTestApp } from '../test-utils/mcp-app.test-fixture';
import { describeMcpApiTokenEndpoint } from './mcp-http.suite.test-fixture';
import { describeMcpNetworkRestriction } from './mcp-network-restriction.suite.test-fixture';
import { describeMcpOAuthConsentChoice } from './mcp-oauth-consent-choice.suite.test-fixture';

/**
 * Booting the application costs a test file far more than these suites' tests do, so they share one. Each suite makes
 * its own users and tokens and switches off any restriction it turns on; the other values of a changed setting stay. A
 * suite that needs another deployment (see `mcp-lan.integration.spec.ts`) keeps its own spec file. So does a long one
 * such as `mcp-oauth.integration.spec.ts`: without timings from an earlier run, Jest starts the largest spec files
 * first, and this small file starts last, so every second added here lengthens the end of the run.
 *
 * Run one suite with `-t`, e.g. `npx jest -c apps/api/jest.config.ts mcp-shared-app -t 'network restriction for MCP'`.
 */
describe('MCP on one shared application', () => {
  let t: McpTestApp;

  beforeAll(async () => {
    t = await startMcpTestApp(LOCAL_PUBLIC_URL);
  }, 240_000);

  afterAll(async () => {
    await t?.close();
  });

  const app = () => {
    if (!t) throw new Error('The shared MCP application did not start; see the first error of this file.');
    return t;
  };
  describeMcpApiTokenEndpoint(app);
  describeMcpOAuthConsentChoice(app);
  describeMcpNetworkRestriction(app);
});
