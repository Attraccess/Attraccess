/** The header that comes first in the document, or null when there is none. */
export const firstInDocument = (headers: HTMLElement[]) =>
  headers.reduce<HTMLElement | null>(
    (first, header) =>
      !first || first.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_PRECEDING ? header : first,
    null,
  );
