import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it("declares React Flow's layer after Tailwind's utilities, before any import can fix another order", () => {
  const css = readFileSync(resolve(__dirname, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css.trimStart()).toMatch(/^@layer theme, base, components, utilities, xyflow;/);
});
