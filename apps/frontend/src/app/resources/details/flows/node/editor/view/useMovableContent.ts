import { useCallback, useState, type ReactNode, type ReactPortal } from 'react';
import { createPortal } from 'react-dom';

/**
 * Content that keeps its React state while its place on the page changes, as when the node dialog crosses 1024px
 * (used by NodeEditorContent). Render `portal` at one fixed position of the tree, after the element whose `ref` is
 * `host` (the place the content belongs in now): the content's DOM moves there, but React never unmounts it.
 */
export function useMovableContent(content: ReactNode): {
  portal: ReactPortal;
  host: (element: HTMLElement | null) => void;
} {
  const [container] = useState(() => {
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });
  const host = useCallback(
    (element: HTMLElement | null) => {
      if (element && container.parentElement !== element) element.appendChild(container);
    },
    [container],
  );
  return { portal: createPortal(content, container), host };
}
