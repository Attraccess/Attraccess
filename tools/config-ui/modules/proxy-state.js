'use strict';

const fs = require('fs');
const path = require('path');
const { writeAtomicFile } = require('./atomic-file');

// What this device has already set up in Nginx Proxy Manager. Whatever is listed here is never created again, so a
// host the operator changed or deleted stays that way.
//   hosts:        domain -> { status: 'pending' | 'created' | 'existing', id, payload, certificateId }
//   accessList:   { status: 'pending' | 'created', id, passwordHash }
//   certificates: base domain -> { attempts: [ISO time], id, lastError }
const stateFile = () => path.join(process.env.PROXY_DATA_DIR || '/data', 'proxy.json');

function loadState() {
  let content;
  try {
    content = fs.readFileSync(stateFile(), 'utf-8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { hosts: {}, accessList: null, certificates: {} };
  }
  try {
    const state = JSON.parse(content);
    return { hosts: state.hosts || {}, accessList: state.accessList || null, certificates: state.certificates || {} };
  } catch {
    // Starting over would bring back hosts the operator deleted.
    throw new Error(`${stateFile()} is damaged. Delete it to let config-ui set up the missing proxy hosts again.`);
  }
}

function saveState(state) {
  writeAtomicFile(stateFile(), `${JSON.stringify(state, null, 2)}\n`, 0o600);
}

module.exports = { loadState, saveState };
