// The backup gate of the balena stack (docker/backup/README.md): attraccess waits for the status file of the backup
// service, and node-exporter publishes the backup metrics next to it. Each piece fails quietly when it goes missing,
// so check-balena-compose checks them all.

const TEXTFILE_FLAG = '--collector.textfile.directory=/backup-status';

const MOUNTS = [
  [
    'backup',
    '/var/lib/backup-status',
    'the backup service must mount the backup-status volume at /var/lib/backup-status',
  ],
  [
    'attraccess',
    '/backup-status',
    'the attraccess service must mount the backup-status volume at /backup-status (its start waits for it)',
  ],
  [
    'node-exporter',
    '/backup-status',
    'node-exporter must mount the backup-status volume at /backup-status (backup metrics)',
  ],
];

const volumeSpec = (volume) => (typeof volume === 'string' ? volume : `${volume.source}:${volume.target}`);

/** True when the parsed service mounts the backup-status volume at `target` (with or without options such as :ro). */
export function mountsBackupStatus(service, target) {
  return (service?.volumes ?? [])
    .map(volumeSpec)
    .some((volume) => volume === `backup-status:${target}` || volume.startsWith(`backup-status:${target}:`));
}

/** `exec` followed by the last ENTRYPOINT and CMD (JSON form) of a Dockerfile: what the attraccess command repeats. */
export function imageStartCommand(dockerfile) {
  const last = (instruction) =>
    JSON.parse([...dockerfile.matchAll(new RegExp(`^${instruction} (\\[.*\\])$`, 'gm'))].at(-1)?.[1] ?? '[]');
  return `exec ${[...last('ENTRYPOINT'), ...last('CMD')].join(' ')}`;
}

/** The lines of one service in compose source whose comment lines are already removed. */
export function serviceSource(code, name) {
  return code.match(new RegExp(`^ {2}${name}:\\n(?: {4}.*\\n|\\s*\\n)*`, 'm'))?.[0] ?? '';
}

/**
 * Problems of the backup gate. `services` is the parsed composition (balena's parser), `code` the compose source
 * without comment lines, `dockerfile` the Attraccess Dockerfile.
 */
export function backupGateProblems({ services, code, dockerfile }) {
  const attraccess = services.attraccess ?? {};
  const command = [attraccess.command ?? []].flat().join(' ');
  const start = imageStartCommand(dockerfile);
  const checks = [
    ...MOUNTS.map(([name, target, problem]) => [mountsBackupStatus(services[name], target), problem]),
    [(attraccess.depends_on ?? []).includes('backup'), 'the attraccess service must depend on backup'],
    // The source, not the parsed command: the parser has already filled in $VAR from this machine's environment.
    [
      !serviceSource(code, 'attraccess').includes('$'),
      'the attraccess service must not contain $ (balena does not interpolate)',
    ],
    // Overriding the entrypoint drops the image's ENTRYPOINT and CMD, so the command repeats them.
    [command.trimEnd().endsWith(start), `the attraccess start command must end with: ${start}`],
    [
      (services['node-exporter']?.command ?? []).includes(TEXTFILE_FLAG),
      `node-exporter must read the backup metrics with ${TEXTFILE_FLAG}`,
    ],
  ];
  return checks.filter(([ok]) => !ok).map(([, problem]) => problem);
}
