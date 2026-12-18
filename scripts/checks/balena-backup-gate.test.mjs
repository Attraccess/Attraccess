import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backupGateProblems, imageStartCommand, mountsBackupStatus, serviceSource } from './balena-backup-gate.mjs';

const dockerfile =
  'FROM node:24-slim\nENTRYPOINT ["/old.sh"]\nENTRYPOINT ["/entrypoint.sh"]\nCMD ["node", "main.js"]\n';
const start = 'until [ -s /backup-status/status ]; do sleep 2 & wait; done;\nexec /entrypoint.sh node main.js\n';
const indented = start.trimEnd().replaceAll('\n', '\n        ');
const code = `services:\n  attraccess:\n    command:\n      - >\n        ${indented}\n\n  backup:\n    image: backup\n`;

/** A gate as docker-compose.balena.yml sets it up; `change` edits the parsed services. */
function gate(change = () => {}) {
  const services = {
    attraccess: {
      command: [start],
      depends_on: ['backup', 'postgres'],
      volumes: ['attraccess-storage:/app/storage', 'backup-status:/backup-status:ro'],
    },
    backup: { volumes: ['backup-status:/var/lib/backup-status'] },
    'node-exporter': {
      command: ['--collector.textfile.directory=/backup-status'],
      volumes: [{ source: 'backup-status', target: '/backup-status' }],
    },
  };
  change(services);
  return services;
}

test('a complete gate has no problems', () => {
  assert.deepEqual(backupGateProblems({ services: gate(), code, dockerfile }), []);
});

test('every missing piece of the gate is named', () => {
  const services = gate((s) => {
    s.backup.volumes = [];
    s.attraccess.volumes = ['backup-status:/backup-statusX:ro'];
    s.attraccess.depends_on = ['postgres'];
    s.attraccess.command = ['exec node main.js'];
    delete s['node-exporter'];
  });
  assert.deepEqual(backupGateProblems({ services, code, dockerfile }), [
    'the backup service must mount the backup-status volume at /var/lib/backup-status',
    'the attraccess service must mount the backup-status volume at /backup-status (its start waits for it)',
    'node-exporter must mount the backup-status volume at /backup-status (backup metrics)',
    'the attraccess service must depend on backup',
    'the attraccess start command must end with: exec /entrypoint.sh node main.js',
    'node-exporter must read the backup metrics with --collector.textfile.directory=/backup-status',
  ]);
});

test('a $ anywhere in the attraccess source is refused, also when the parser filled it in', () => {
  const withDollar = code.replace('sleep 2', 'sleep $DELAY');
  assert.deepEqual(backupGateProblems({ services: gate(), code: withDollar, dockerfile }), [
    'the attraccess service must not contain $ (balena does not interpolate)',
  ]);
  // A $ in another service is not the gate's business.
  const otherService = `${code}    command: echo $HOME\n`;
  assert.deepEqual(backupGateProblems({ services: gate(), code: otherService, dockerfile }), []);
});

test('a service without attraccess has no command and no dependencies to check against', () => {
  const problems = backupGateProblems({ services: {}, code: '', dockerfile: '' });
  assert.ok(problems.includes('the attraccess start command must end with: exec '));
  assert.ok(problems.includes('the attraccess service must depend on backup'));
});

test('mountsBackupStatus matches the target exactly, with or without options', () => {
  assert.equal(mountsBackupStatus({ volumes: ['backup-status:/backup-status'] }, '/backup-status'), true);
  assert.equal(mountsBackupStatus({ volumes: ['backup-status:/backup-status:ro'] }, '/backup-status'), true);
  assert.equal(mountsBackupStatus({ volumes: ['backup-status:/backup-status2'] }, '/backup-status'), false);
  assert.equal(mountsBackupStatus({ volumes: ['other:/backup-status'] }, '/backup-status'), false);
  assert.equal(mountsBackupStatus(undefined, '/backup-status'), false);
});

test('imageStartCommand uses the last ENTRYPOINT and CMD', () => {
  assert.equal(imageStartCommand(dockerfile), 'exec /entrypoint.sh node main.js');
  assert.equal(imageStartCommand('FROM scratch\n'), 'exec ');
});

test('serviceSource returns only the lines of that service', () => {
  assert.match(serviceSource(code, 'attraccess'), /exec \/entrypoint\.sh/);
  assert.doesNotMatch(serviceSource(code, 'attraccess'), /image: backup/);
  assert.equal(serviceSource(code, 'missing'), '');
});
