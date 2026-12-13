/** The first characters of a text. Never half of an emoji: PostgreSQL refuses to store such a text. */
export const cutText = (text: string, length: number): string => text.slice(0, length).replace(/[\uD800-\uDBFF]$/, '');
