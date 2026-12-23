// The made-up workshop shown in the manual. Shared by seed.mjs (fills an empty instance), capture.mjs (signs in) and
// reader.mjs (reader displays).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

/** Address of the development web app; it forwards /api to the API. */
export const APP_URL = process.env.DOCS_APP_URL ?? 'http://localhost:4200';

/** Only for the throwaway demo instance. */
export const DEMO_PASSWORD = 'correct-Horse-battery-42';

export const PEOPLE = {
  admin: { username: 'anna.berger', firstName: 'Anna', lastName: 'Berger' },
  member: { username: 'ben.schulz', firstName: 'Ben', lastName: 'Schulz' },
  introducer: { username: 'clara.vogt', firstName: 'Clara', lastName: 'Vogt' },
  colleague: { username: 'david.kern', firstName: 'David', lastName: 'Kern' },
  newcomer: { username: 'elif.aydin', firstName: 'Elif', lastName: 'Aydin' },
};

/** A plain picture for a machine, as SVG: a white line icon (lucide, ISC license) on a colour. */
export function machinePicture(icon, color) {
  const source = fs.readFileSync(
    path.join(path.dirname(require.resolve('lucide-react')), '..', 'esm', 'icons', `${icon}.mjs`),
    'utf8',
  );
  const nodes = [...source.matchAll(/\[\s*"(path|circle|rect|line|ellipse|polyline)",\s*(\{[^}]*\})\s*\]/g)].map(
    ([, tag, attributes]) =>
      `<${tag} ${[...attributes.matchAll(/(\w+):\s*"([^"]*)"/g)]
        .filter(([, key]) => key !== 'key')
        .map(([, key, value]) => `${key}="${value}"`)
        .join(' ')}/>`,
  );
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="640" height="640">
    <rect width="48" height="48" fill="${color}"/><circle cx="24" cy="24" r="17" fill="#fff" fill-opacity=".14"/>
    <g transform="translate(12 12)" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${nodes.join('')}</g></svg>`);
}
