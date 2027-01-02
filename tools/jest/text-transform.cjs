/** Imports a file as the text it holds, as the plugins' bundler does for `.sh` files. */
module.exports = {
  process: (source) => ({ code: `module.exports = { __esModule: true, default: ${JSON.stringify(source)} };` }),
};
