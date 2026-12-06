import { z } from 'zod';

export const createFabricSchema = z.strictObject({ label: z.string().trim().min(1).max(32).optional() });
