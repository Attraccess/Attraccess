/** The lines of a text file without turning all of it into one string. */
export function* linesOf(data: Buffer): Generator<string> {
  let start = 0;
  while (start < data.length) {
    let end = data.indexOf(10, start);
    if (end < 0) end = data.length;
    yield data.toString('utf8', start, end).trim();
    start = end + 1;
  }
}
