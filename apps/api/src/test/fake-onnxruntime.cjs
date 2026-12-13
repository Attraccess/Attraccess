// Stands in for onnxruntime-node in the FocusDetector specs, on the model's thread. `workerData.fake.runMs` makes a run
// block its thread that long, as the native call does; the map marks the middle quarter of the picture.
const { workerData } = require('node:worker_threads');

class Tensor {
  constructor(type, data, dims) {
    Object.assign(this, { type, data, dims });
  }
}

const InferenceSession = {
  async create() {
    return {
      inputNames: ['input'],
      outputNames: ['map'],
      async run(feeds) {
        const until = Date.now() + ((workerData.fake && workerData.fake.runMs) || 0);
        while (Date.now() < until);
        const side = feeds.input.dims[2];
        const map = new Float32Array(side * side);
        for (let y = side / 4; y < (3 * side) / 4; y++) map.fill(1, y * side + side / 4, y * side + (3 * side) / 4);
        return { map: { data: map } };
      },
    };
  },
};

module.exports = { Tensor, InferenceSession };
