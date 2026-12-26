import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { definesSlicer, SLICER_ENV, slicerProblems, withoutSlicerProblems } from './slicer-sidecar-manifests.mjs';

const token = SLICER_ENV.SLICER_SIDECAR_AUTH_TOKEN;
const good = () => ({
  services: {
    attraccess: {
      environment: { SLICER_SIDECAR_URL: SLICER_ENV.SLICER_SIDECAR_URL, SLICER_SIDECAR_AUTH_TOKEN: token },
      networks: { default: null, slicer: null },
    },
    postgres: { networks: { default: null } },
    'slicer-sidecar': {
      environment: { SLICER_SIDECAR_AUTH_TOKEN: token },
      mem_limit: '4294967296',
      pids_limit: 512,
      read_only: true,
      tmpfs: ['/tmp:exec,size=2g'],
      cap_drop: ['ALL'],
      security_opt: ['no-new-privileges:true'],
      networks: { slicer: null },
    },
  },
  networks: { default: {}, slicer: { internal: true } },
});

describe('slicerProblems', () => {
  it('accepts the shipped shape', () => {
    assert.deepEqual(slicerProblems(good(), { ownNetwork: true }), []);
  });

  it('accepts Coolify, where both services read the generated variable and the networks are not ours', () => {
    const config = good();
    const generated = SLICER_ENV.SERVICE_PASSWORD_64_SLICERSIDECAR;
    config.services.attraccess.environment.SLICER_SIDECAR_AUTH_TOKEN = generated;
    config.services['slicer-sidecar'].environment.SLICER_SIDECAR_AUTH_TOKEN = generated;
    config.services['slicer-sidecar'].networks = { default: null };
    assert.deepEqual(slicerProblems(config), []);
  });

  it('reports a missing service', () => {
    assert.match(slicerProblems({ services: { attraccess: {} } }).join(), /has no slicer-sidecar service/);
  });

  for (const [field, value, expected] of [
    ['mem_limit', undefined, /mem_limit/],
    ['pids_limit', undefined, /pids_limit/],
    ['read_only', undefined, /read_only/],
    ['tmpfs', undefined, /tmpfs/],
    ['volumes', [{ type: 'volume', source: 'data', target: '/data' }], /volumes/],
    ['ports', [{ target: 8582, published: '8582' }], /publish ports/],
    ['cap_drop', ['NET_RAW'], /capabilities/],
    ['security_opt', undefined, /no-new-privileges/],
    ['environment', { SLICER_SIDECAR_AUTH_TOKEN: '' }, /same variable/],
  ])
    it(`reports a wrong ${field}`, () => {
      const config = good();
      config.services['slicer-sidecar'][field] = value;
      const problems = slicerProblems(config, { ownNetwork: true });
      assert.equal(problems.length, 1, problems.join('\n'));
      assert.match(problems[0], expected);
    });

  it('reports services that read different variables, and an address that is not passed on', () => {
    const config = good();
    config.services.attraccess.environment = {
      SLICER_SIDECAR_AUTH_TOKEN: SLICER_ENV.SERVICE_PASSWORD_64_SLICERSIDECAR,
    };
    const problems = slicerProblems(config).join();
    assert.match(problems, /same variable/);
    assert.match(problems, /SLICER_SIDECAR_URL/);
  });

  it('wants an internal network that only attraccess shares', () => {
    const open = good();
    open.networks.slicer.internal = false;
    assert.match(slicerProblems(open, { ownNetwork: true }).join(), /internal: true/);
    const second = good();
    second.services['slicer-sidecar'].networks.default = null;
    assert.match(slicerProblems(second, { ownNetwork: true }).join(), /one network only/);
    const shared = good();
    shared.services.postgres.networks.slicer = null;
    assert.match(slicerProblems(shared, { ownNetwork: true }).join(), /only attraccess may share/);
    const apart = good();
    delete apart.services.attraccess.networks.slicer;
    assert.match(slicerProblems(apart, { ownNetwork: true }).join(), /only attraccess may share/);
  });
});

describe('withoutSlicerProblems', () => {
  it('accepts a stack without the slicer and reports what is left of it', () => {
    const environment = { SLICER_SIDECAR_URL: '', SLICER_SIDECAR_AUTH_TOKEN: '' };
    assert.deepEqual(withoutSlicerProblems({ services: { attraccess: { environment } } }), []);
    const problems = withoutSlicerProblems(good());
    assert.equal(problems.length, 3, problems.join('\n'));
  });
});

describe('definesSlicer', () => {
  it('sees the service, not a mention of it', () => {
    assert.ok(definesSlicer('services:\n  slicer-sidecar:\n    image: a\n'));
    assert.ok(!definesSlicer('services:\n  attraccess:\n    # slicer-sidecar:\n'));
  });
});
