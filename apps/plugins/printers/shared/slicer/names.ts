// How the server keeps a name. The editor uses it too, to tell a model it sent by its file.
const MAX_NAME = 200;

/** A name without what cannot be stored: control characters and halves of surrogate pairs. */
export const cleanName = (name: unknown): string =>
  String(name ?? '')
    .slice(0, MAX_NAME)
    .replace(/\p{Cc}|\p{Cs}/gu, '')
    .trim();
