#!/usr/bin/env node
'use strict';

// Prints the passwords of this device for the person at the terminal. Nothing else may call it: its output must not
// end up in a log or behind an HTTP route.
const fs = require('fs');
const path = require('path');

// A balena terminal does not see the variables the entrypoint loads, so everything comes from the files.
const secretsDir = process.env.SERVICE_SECRETS_DIR || '/service-secrets';
const mainSecretDir = process.env.MAIN_SECRET_DIR || '/main-secret';

function read(file) {
  try {
    return fs.readFileSync(file, 'utf-8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function describeLogin(login) {
  const lines = [
    login.name,
    `  URL:       ${login.url || '(no address, ATTRACCESS_BASE_DOMAIN is not set)'}`,
    `  User:      ${login.user}`,
    `  Password:  ${login.password || '(not known here)'}`,
  ];
  if (login.source === 'variable') lines.push(`  Set by the device variable ${login.variable}`);
  if (login.note) lines.push(`  ${login.note}`);
  return lines.join('\n');
}

function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('attraccess-passwords shows passwords, so it only runs in an interactive terminal.');
    return 1;
  }
  const content = read(path.join(secretsDir, 'config-ui', 'logins.json'));
  const mainSecret = read(path.join(mainSecretDir, 'main-secret'))?.split('\n')[0].trim();
  if (!content || !mainSecret) {
    console.error('There are no passwords yet. Check the logs of the setup service.');
    return 1;
  }
  const { logins = [], backupPassword } = JSON.parse(content);
  console.log(
    [
      ...logins.map(describeLogin),
      `Main secret\n  ${mainSecret}`,
      `Last used backup password (BACKUP_PASSWORD)\n  ${backupPassword || '(none, backups have not been set up)'}`,
      'Keep the main secret and the backup password in a password manager, not only on this device: a restore on a new device needs them.',
    ].join('\n\n'),
  );
  return 0;
}

process.exitCode = main();
