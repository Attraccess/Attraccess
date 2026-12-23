import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SERVICE_VARIABLES } from '../../docker/setup/lib/values.mjs';
import { scriptProblems, setupGateProblems } from './balena-setup-gate.mjs';

const code = readFileSync(new URL('../../docker-compose.balena.yml', import.meta.url), 'utf8')
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('#'))
  .join('\n');

function composition(change = () => {}) {
  const names = [...Object.keys(SERVICE_VARIABLES), 'grafana-contactpoints-cleanup'];
  const services = Object.fromEntries(
    names.map((name) => [name, { depends_on: ['setup'], volumes: ['service-secrets:/service-secrets:ro'] }]),
  );
  services.setup = { restart: 'unless-stopped' };
  change(services);
  return services;
}

test('the start commands of the stack hash the variables the setup hashes', () => {
  assert.deepEqual(setupGateProblems({ services: composition(), code }), []);
});

test('names what is missing', () => {
  const services = composition((s) => {
    s.grafana = { depends_on: ['monitoring-init'] };
    s.setup = { restart: 'no', depends_on: ['postgres'] };
    delete s.backup;
  });
  assert.deepEqual(setupGateProblems({ services, code }), [
    'setup must not depend on other services',
    'setup must use restart: unless-stopped',
    'has no backup service',
    'grafana must mount service-secrets at /service-secrets',
    'grafana must depend on setup',
  ]);
  assert.deepEqual(setupGateProblems({ services: {}, code }), ['has no setup service']);
});

test('refuses another list of variables, a missing wait and a $', () => {
  const changed = code
    .replace("'^(RABBITMQ_DEFAULT_PASS)=.'", "'^(RABBITMQ_DEFAULT_USER)=.'")
    .replace('/service-secrets/postgres/inputs', '/service-secrets/postgres/input')
    .replace('exec /run.sh', 'echo $HOME; exec /run.sh');
  assert.deepEqual(setupGateProblems({ services: composition(), code: changed }), [
    'postgres must wait for /service-secrets/postgres/inputs before it starts',
    'rabbitmq must hash exactly the variables of SERVICE_VARIABLES.rabbitmq (docker/setup/lib/values.mjs)',
    'must not contain $ (balena fills it in on the machine that pushes)',
  ]);
});

test('the start scripts inside the images hash the variables the setup hashes', () => {
  for (const name of ['backup', 'config-ui']) {
    assert.deepEqual(scriptProblems(name), []);
    assert.equal(scriptProblems(name, "grep -E '^(OTHER)=.'").length, 1);
  }
});
