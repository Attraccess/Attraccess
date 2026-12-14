// Jest test sequencer for CI sharding (`jest --shard=i/n`). Jest's own sharding splits test files by a hash of their
// path, which can put several of the longest suites on one runner. This one deals the files out by duration instead:
// longest first, each to the shard with the least work so far. Durations come from test-durations.json (seconds, keyed
// by the workspace-relative path, from CI logs); a file not listed there counts as a short one. The table only steers
// the balance: every shard computes the same split, so each test file still runs on exactly one shard.
const path = require('node:path');
const Sequencer = require('@jest/test-sequencer').default;
const durations = require('./test-durations.json');

const workspace = path.resolve(__dirname, '../..');
/** Jest prints a suite's duration only above its 5 s slow threshold; an unlisted suite is assumed below it. */
const UNLISTED_SECONDS = 2;

function balancedShard(paths, shardIndex, shardCount) {
  const weighted = paths
    .map((file) => ({ file, seconds: durations[path.relative(workspace, file)] ?? UNLISTED_SECONDS }))
    .sort((a, b) => b.seconds - a.seconds || a.file.localeCompare(b.file));
  const shards = Array.from({ length: shardCount }, () => ({ seconds: 0, files: new Set() }));
  for (const { file, seconds } of weighted) {
    const lightest = shards.reduce((min, shard) => (shard.seconds < min.seconds ? shard : min));
    lightest.seconds += seconds;
    lightest.files.add(file);
  }
  return shards[shardIndex - 1].files;
}

class DurationSequencer extends Sequencer {
  shard(tests, { shardIndex, shardCount }) {
    const files = balancedShard(
      tests.map((test) => test.path),
      shardIndex,
      shardCount,
    );
    return tests.filter((test) => files.has(test.path));
  }
}

module.exports = DurationSequencer;
module.exports.balancedShard = balancedShard;
