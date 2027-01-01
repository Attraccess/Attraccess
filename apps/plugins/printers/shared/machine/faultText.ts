/** What a fault is called. The printers number theirs, so only the word before the number has to be translated. */
export const faultText = (lang: string, text: string): string =>
  lang.startsWith('de') ? text.replace(/^Print error (?=[0-9A-F]{4}-)/, 'Druckfehler ') : text;
