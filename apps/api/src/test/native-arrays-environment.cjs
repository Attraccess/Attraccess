// A Jest environment whose typed arrays are the ones of the main realm. Native addons (onnxruntime-node) hand back
// arrays of the main realm, and their JavaScript side checks results with `instanceof` against its own realm's
// constructors, which are the sandbox's: without this, a model's output fails that check.
const { TestEnvironment } = require('jest-environment-node');

module.exports = class NativeArraysEnvironment extends TestEnvironment {
  constructor(config, context) {
    super(config, context);
    for (const name of ['Float32Array', 'Float64Array', 'Int32Array', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'BigInt64Array', 'BigUint64Array', 'ArrayBuffer']) {
      this.global[name] = globalThis[name];
    }
  }
};
