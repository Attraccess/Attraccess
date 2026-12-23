import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  SHARED_WIRING_ENV,
  durationSeconds,
  matterSidecarProblems,
  sharedWiringProblems,
  sidecarComposeExamples,
} from './matter-sidecar-manifests.mjs';

const good = () => ({
  attraccess: {
    environment: { MATTER_SIDECAR_URL: 'https://host.docker.internal:8581', MATTER_SIDECAR_AUTH_TOKEN: '' },
    extra_hosts: ['host.docker.internal=host-gateway'],
    depends_on: { postgres: { condition: 'service_healthy' } },
  },
  'matter-sidecar': {
    network_mode: 'host',
    environment: { MATTER_SIDECAR_AUTH_TOKEN: '' },
    healthcheck: { test: ['CMD', 'node', '/app/healthcheck.js'] },
    stop_grace_period: '15s',
    mem_limit: '536870912',
    restart: 'unless-stopped',
  },
});

describe('matterSidecarProblems', () => {
  it('accepts the shipped shape', () => {
    assert.deepEqual(matterSidecarProblems(good()), []);
  });

  it('accepts balena, where the setup service provides the token and depends_on is a list', () => {
    const services = good();
    delete services['matter-sidecar'].environment.MATTER_SIDECAR_AUTH_TOKEN;
    services.attraccess.extra_hosts = ['host.docker.internal:host-gateway'];
    services.attraccess.depends_on = ['postgres'];
    services['matter-sidecar'].depends_on = ['setup'];
    services['matter-sidecar'].volumes = ['service-secrets:/service-secrets:ro'];
    assert.deepEqual(matterSidecarProblems(services, { tokenFromDeployment: true }), []);
  });

  it('reports a missing sidecar service', () => {
    assert.deepEqual(matterSidecarProblems({ attraccess: {} }), ['has no matter-sidecar service']);
  });

  it('reports every broken rule', () => {
    const services = good();
    Object.assign(services['matter-sidecar'], {
      network_mode: undefined,
      healthcheck: { test: ['CMD', 'curl', 'http://127.0.0.1:8581/health/ready'] },
      stop_grace_period: '5s',
      mem_limit: undefined,
      restart: 'always',
      ports: ['8581:8581'],
      volumes: ['data:/data'],
      depends_on: ['attraccess'],
      environment: { MATTER_SIDECAR_AUTH_TOKEN: 'literal-default-token-0123456789abcdef' },
    });
    Object.assign(services.attraccess, {
      extra_hosts: [],
      environment: { MATTER_SIDECAR_URL: 'http://matter-sidecar:8581', MATTER_SIDECAR_AUTH_TOKEN: 'x' },
      depends_on: ['matter-sidecar'],
    });
    const problems = matterSidecarProblems(services).join('\n');
    for (const expected of [
      'network_mode: host',
      'node /app/healthcheck.js',
      'never /health/ready',
      'stop_grace_period longer than 5s',
      'memory limit',
      'unless-stopped',
      'must not publish ports',
      'must not mount volumes',
      'must not depend',
      'matter-sidecar has a literal',
      'extra_hosts',
      'MATTER_SIDECAR_URL=https',
      'attraccess has a literal',
      'must not wait',
    ])
      assert.ok(problems.includes(expected), `expected a problem containing "${expected}" in:\n${problems}`);
  });

  it('accepts a deploy.resources memory limit and requires the token by name', () => {
    const services = good();
    delete services['matter-sidecar'].mem_limit;
    services['matter-sidecar'].deploy = { resources: { limits: { memory: '512M' } } };
    assert.deepEqual(matterSidecarProblems(services), []);
    delete services['matter-sidecar'].environment.MATTER_SIDECAR_AUTH_TOKEN;
    assert.match(matterSidecarProblems(services).join(), /must pass MATTER_SIDECAR_AUTH_TOKEN/);
    services['matter-sidecar'].environment.MATTER_SIDECAR_AUTH_TOKEN = '';
    assert.match(matterSidecarProblems(services, { tokenFromDeployment: true }).join(), /setup service/);
  });

  it('reports a missing attraccess service', () => {
    const services = good();
    delete services.attraccess;
    assert.deepEqual(matterSidecarProblems(services), ['has no attraccess service']);
  });
});

describe('durationSeconds', () => {
  it('reads compose durations', () => {
    assert.equal(durationSeconds('15s'), 15);
    assert.equal(durationSeconds('1m30s'), 90);
    assert.equal(durationSeconds('500ms'), 0.5);
    assert.equal(durationSeconds(15_000_000_000), 15);
    assert.equal(durationSeconds(20), 20);
    assert.ok(Number.isNaN(durationSeconds('soon')));
    assert.ok(Number.isNaN(durationSeconds(null)));
  });
});

describe('sidecarComposeExamples', () => {
  it('returns only the yaml blocks that define the sidecar', () => {
    const markdown = [
      '```yaml\nservices:\n  attraccess:\n    image: a\n```',
      '```bash\necho\n```',
      '```yaml\nservices:\n  matter-sidecar:\n    image: b\n```',
    ].join('\n\n');
    assert.deepEqual(sidecarComposeExamples(markdown), ['services:\n  matter-sidecar:\n    image: b\n']);
  });
});

describe('sharedWiringProblems', () => {
  const token = SHARED_WIRING_ENV.MATTER_SIDECAR_AUTH_TOKEN;
  const port = SHARED_WIRING_ENV.MATTER_SIDECAR_PORT;
  const wired = () => ({
    attraccess: {
      environment: { MATTER_SIDECAR_URL: `https://host.docker.internal:${port}`, MATTER_SIDECAR_AUTH_TOKEN: token },
    },
    'matter-sidecar': {
      environment: {
        MATTER_SIDECAR_AUTH_TOKEN: token,
        MATTER_SIDECAR_PORT: port,
        MATTER_SIDECAR_ALLOWED_HOSTS: 'host.docker.internal',
      },
    },
  });

  it('accepts both services reading the same token and port', () => {
    assert.deepEqual(sharedWiringProblems(wired()), []);
  });

  it('accepts Coolify, where both services read the generated variable', () => {
    const services = wired();
    const coolify = SHARED_WIRING_ENV.SERVICE_PASSWORD_64_MATTERSIDECAR;
    services.attraccess.environment.MATTER_SIDECAR_AUTH_TOKEN = coolify;
    services['matter-sidecar'].environment.MATTER_SIDECAR_AUTH_TOKEN = coolify;
    assert.deepEqual(sharedWiringProblems(services), []);
  });

  it('refuses a token the API does not receive, or reads from another variable', () => {
    const mixed = wired();
    mixed.attraccess.environment.MATTER_SIDECAR_AUTH_TOKEN = SHARED_WIRING_ENV.SERVICE_PASSWORD_64_MATTERSIDECAR;
    assert.match(sharedWiringProblems(mixed).join(), /same variable/);
    const missing = wired();
    delete missing.attraccess.environment.MATTER_SIDECAR_AUTH_TOKEN;
    assert.match(sharedWiringProblems(missing).join(), /same variable/);
    const other = wired();
    other['matter-sidecar'].environment.MATTER_SIDECAR_AUTH_TOKEN = '';
    assert.match(sharedWiringProblems(other).join(), /same variable/);
  });

  it('refuses a URL port that does not follow MATTER_SIDECAR_PORT', () => {
    const services = wired();
    services.attraccess.environment.MATTER_SIDECAR_URL = 'https://host.docker.internal:8581';
    assert.match(sharedWiringProblems(services).join(), /MATTER_SIDECAR_PORT/);
  });

  it('refuses allowed hosts without the host name in the URL', () => {
    const services = wired();
    services['matter-sidecar'].environment.MATTER_SIDECAR_ALLOWED_HOSTS = 'matter.lan';
    assert.match(sharedWiringProblems(services).join(), /ALLOWED_HOSTS/);
    services.attraccess.environment.MATTER_SIDECAR_URL = `https://matter.lan:${port}`;
    assert.deepEqual(sharedWiringProblems(services), []);
  });
});
