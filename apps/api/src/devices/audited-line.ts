import { cutText } from './custom/cut-text';

/** The audit log takes one line of at most 256 characters. */
export const auditedLine = (text: string): string => {
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/[\x00-\x1f]+/g, ' ');
  return plain.length <= 256 ? plain : `${cutText(plain, 253)}...`;
};
