import { z } from 'zod';

afterEach(() => {
  delete z.config().jitless;
});

it('turns on jitless through the global configuration object zod reads (public/zod-jitless.js)', async () => {
  // The start script can only reach zod through this global: zod must use it as its own configuration.
  expect(z.config()).toBe((globalThis as { __zod_globalConfig?: object }).__zod_globalConfig);
  await import('../public/zod-jitless.js');
  expect(z.config().jitless).toBe(true);
});
