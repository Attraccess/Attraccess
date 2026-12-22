'use strict';

const crypto = require('crypto');
const { saveState } = require('./proxy-state');

const NAME = 'Attraccess tools';
const USERNAME = 'admin';

const hash = (password) => crypto.createHash('sha256').update(password).digest('hex');

async function create({ client, state, log }, password) {
  state.accessList = { status: 'pending' };
  saveState(state);
  const { id } = await client.createAccessList({
    name: NAME,
    satisfy_any: false,
    pass_auth: false,
    items: [{ username: USERNAME, password }],
    clients: [],
  });
  state.accessList = { status: 'created', id, passwordHash: hash(password) };
  saveState(state);
  log(`created access list "${NAME}"`);
  return id;
}

async function updatePassword({ client, state, log }, accessList, password) {
  const items = accessList.items || [];
  // An operator who removed this user does not want it back.
  if (items.some((item) => item.username === USERNAME)) {
    // An empty password keeps the current one of a user the operator added.
    const others = items.filter((item) => item.username !== USERNAME);
    await client.updateAccessList(accessList.id, {
      items: [{ username: USERNAME, password }, ...others.map(({ username }) => ({ username, password: '' }))],
    });
    log(`updated the password of access list "${NAME}"`);
  }
  state.accessList = { status: 'created', id: accessList.id, passwordHash: hash(password) };
  saveState(state);
}

async function findOwn({ client, state }) {
  const known = state.accessList;
  if (!known) return undefined;
  if (known.status === 'created') return client.getAccessList(known.id);
  // Created shortly before a crash, so its id was never saved.
  const match = (await client.listAccessLists()).find((list) => list.name === NAME);
  return match && client.getAccessList(match.id);
}

// Returns the id of our access list. Creates it only when a host still needs it.
async function setUpAccessList(context, password, needed) {
  const own = await findOwn(context);
  if (!own) return needed ? create(context, password) : undefined;
  if (context.state.accessList.passwordHash !== hash(password)) await updatePassword(context, own, password);
  return own.id;
}

module.exports = { setUpAccessList };
