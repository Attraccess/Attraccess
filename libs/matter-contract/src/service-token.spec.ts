import { SERVICE_TOKEN_PATTERN as shared } from '@attraccess/sidecar-transport';
import { SERVICE_TOKEN_PATTERN } from './headers';

// The contract keeps its own copy: its index is also read by the plugin's frontend specs, which do without
// sidecar-transport and its Node modules.
it('takes the same service tokens as the sidecars', () => {
  expect(SERVICE_TOKEN_PATTERN).toEqual(shared);
});
