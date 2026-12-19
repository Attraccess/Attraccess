// zod tests whether it may compile code (`new Function`) when the first object schema is built, which a script policy
// without 'unsafe-eval' reports. `jitless` skips that test. Bundled chunks that build schemas run before any code of
// main.tsx could call z.config(), so the setting goes into zod's global configuration object before modules load.
globalThis.__zod_globalConfig = Object.assign(globalThis.__zod_globalConfig ?? {}, { jitless: true });
