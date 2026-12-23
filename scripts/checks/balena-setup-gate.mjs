// Every service of the balena stack that needs a password waits for the setup service (docker/setup/README.md): its
// start command hashes the device variables it depends on. The setup hashes the same names (SERVICE_VARIABLES), so a
// name that is only in one of the two places would keep the service waiting forever.
import { readFileSync } from 'node:fs';
import { SERVICE_VARIABLES } from '../../docker/setup/lib/values.mjs';
import { serviceSource } from './balena-backup-gate.mjs';

const GATE =
  /env \| grep -E '\^\(([A-Z_|0-9]+)\)=\.' \| LC_ALL=C sort \| sha256sum \| cmp -s - \/service-secrets\/([a-z0-9-]+)\/inputs/g;

/** Services whose own image waits (this script hashes the same way), and services that read another one's values. */
export const WAITS_IN_IMAGE = { backup: 'docker/backup/lib.sh', 'config-ui': 'tools/config-ui/entrypoint.sh' };
const READS_FROM = { 'grafana-contactpoints-cleanup': 'grafana' };

const dependencies = (service) => [service?.depends_on ?? []].flat();
const mountsSecrets = (service) =>
  (service?.volumes ?? []).some((volume) =>
    (typeof volume === 'string' ? volume : `${volume.source}:${volume.target}`).startsWith(
      'service-secrets:/service-secrets',
    ),
  );
const sorted = (names) => [...names].sort().join('|');

/** `services` is the parsed composition (balena's parser), `code` the compose source without comment lines. */
export function setupGateProblems({ services, code }) {
  const problems = [];
  if (!services.setup) return ['has no setup service'];
  if (dependencies(services.setup).length > 0) problems.push('setup must not depend on other services');
  if (services.setup.restart !== 'unless-stopped') problems.push('setup must use restart: unless-stopped');
  for (const name of [...Object.keys(SERVICE_VARIABLES), ...Object.keys(READS_FROM)]) {
    const service = services[name];
    if (!service) {
      problems.push(`has no ${name} service`);
      continue;
    }
    if (!mountsSecrets(service)) problems.push(`${name} must mount service-secrets at /service-secrets`);
    if (!dependencies(service).includes('setup')) problems.push(`${name} must depend on setup`);
    if (name in WAITS_IN_IMAGE) problems.push(...scriptProblems(name));
    else problems.push(...commandProblems(name, serviceSource(code, name)));
  }
  if (code.includes('$')) problems.push('must not contain $ (balena fills it in on the machine that pushes)');
  return problems;
}

/** The list of variables in the script of an image. */
export function scriptProblems(name, script = readFileSync(new URL(`../../${WAITS_IN_IMAGE[name]}`, import.meta.url))) {
  const [, names] = /'\^\(([A-Z_|0-9]+)\)=\.'/.exec(String(script)) ?? [];
  if (names && sorted(names.split('|')) === sorted(SERVICE_VARIABLES[name])) return [];
  return [`${WAITS_IN_IMAGE[name]} must hash exactly the variables of SERVICE_VARIABLES.${name}`];
}

function commandProblems(name, source) {
  const folder = READS_FROM[name] ?? name;
  const gates = [...source.matchAll(GATE)];
  if (gates.length === 0) return [`${name} must wait for /service-secrets/${folder}/inputs before it starts`];
  const problems = gates
    .filter(([, names, from]) => from !== folder || sorted(names.split('|')) !== sorted(SERVICE_VARIABLES[folder]))
    .map(() => `${name} must hash exactly the variables of SERVICE_VARIABLES.${folder} (docker/setup/lib/values.mjs)`);
  if (!source.includes(`. /service-secrets/${folder}/env;`)) {
    problems.push(`${name} must read /service-secrets/${folder}/env before it starts`);
  }
  return problems;
}
