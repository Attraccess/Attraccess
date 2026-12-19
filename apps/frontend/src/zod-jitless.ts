import { z } from 'zod';

// Without this, zod probes `new Function` when the first object schema is built, which a script policy without
// 'unsafe-eval' reports; main.tsx imports this module first, before any module that builds a schema.
z.config({ jitless: true });
