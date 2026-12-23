// Stands in for psql, pg_dump and htpasswd in the tests of the setup. The database is the JSON file FAKE_DATABASE: its
// password as PostgreSQL stores it, and what the setup asks about its tables.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { scramVerifier } from '../lib/postgres.mjs';

const [command, ...args] = process.argv.slice(2);
const input = command === 'pg_dump' ? '' : readFileSync(0, 'utf8');
const load = () => JSON.parse(readFileSync(process.env.FAKE_DATABASE, 'utf8'));
const save = (database) => writeFileSync(process.env.FAKE_DATABASE, JSON.stringify(database));
const flag = (value) => (value ? 't' : 'f');

function logIn() {
  const database = load();
  const password = process.env.PGPASSWORD;
  // A new database takes the password it is started with.
  database.verifier ??= scramVerifier(password);
  save(database);
  const [, iterations, salt] = /^SCRAM-SHA-256\$(\d+):([^$]+)\$/.exec(database.verifier);
  if (scramVerifier(password, Buffer.from(salt, 'base64'), Number(iterations)) === database.verifier) return database;
  console.error('psql: error: FATAL:  password authentication failed for user "attraccess"');
  process.exit(2);
}

/** The first pattern that matches the statement answers it. */
const answers = [
  [/^SELECT 1$/, () => '1'],
  [/^ALTER ROLE "attraccess" WITH PASSWORD '([^']+)';$/, (database, [, verifier]) => save({ ...database, verifier })],
  [/to_regclass\('setting'\)/, (database) => flag(database.converted !== undefined)],
  [/NOT EXISTS .*main_secret_check/, (database) => flag(!database.converted)],
  [/to_regclass\('mqtt_server'\)/, (database) => flag(database.servers)],
  [
    /FROM "mqtt_server" WHERE "username" = '([^']+)'/,
    (database, [, user]) => JSON.stringify(database.servers.filter(({ username }) => username === user)),
  ],
  [
    /^UPDATE "mqtt_server" SET "password" = '([^']+)' WHERE "id" = (\d+) AND "password" = '([^']+)';$/,
    (database, [, next, id, previous]) => {
      const server = database.servers.find((row) => row.id === Number(id) && row.password === previous);
      if (server) server.password = next;
      save(database);
    },
  ],
];

const commands = {
  psql() {
    const database = logIn();
    const [pattern, answer] = answers.find(([candidate]) => candidate.test(input));
    console.log(answer(database, pattern.exec(input)) ?? '');
  },
  pg_dump() {
    const { verifier, dumpFails } = logIn();
    if (dumpFails) {
      console.error('pg_dump: error: No space left on device');
      process.exit(1);
    }
    writeFileSync(args.find((arg) => arg.startsWith('--file=')).slice('--file='.length), verifier);
  },
  htpasswd() {
    const line = `x:$2y$${createHash('sha256').update(input).digest('hex')}`;
    if (args[0] !== '-vi') console.log(line);
    else if (readFileSync(args[1], 'utf8').trim() !== line) process.exit(3);
  },
};
commands[command]();
