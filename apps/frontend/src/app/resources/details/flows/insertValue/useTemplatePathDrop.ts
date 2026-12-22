import { useState, type DragEvent } from 'react';
import { carriesTemplatePath, TEMPLATE_PATH_MIME } from './templatePathDrag';

/** Dashed outline of a field while a value is dragged over it. */
export const DROP_TARGET_CLASS = 'rounded-md outline-2 outline-dashed outline-offset-2 outline-accent';

/** Makes an element take value paths dropped on it (`TEMPLATE_PATH_MIME`); other drags pass through. */
export function useTemplatePathDrop(onDropPath: (path: string) => void) {
  const [isDropTarget, setIsDropTarget] = useState(false);

  const accept = (event: DragEvent) => {
    if (!carriesTemplatePath(event.dataTransfer)) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    return true;
  };

  const dropProps = {
    onDragEnter: (event: DragEvent) => {
      if (accept(event)) setIsDropTarget(true);
    },
    onDragOver: (event: DragEvent) => {
      if (accept(event)) setIsDropTarget(true);
    },
    onDragLeave: (event: DragEvent) => {
      // Moving onto a child of the field is no leaving.
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDropTarget(false);
    },
    onDrop: (event: DragEvent) => {
      if (!accept(event)) return;
      setIsDropTarget(false);
      const path = event.dataTransfer.getData(TEMPLATE_PATH_MIME);
      if (path) onDropPath(path);
    },
  };
  return { isDropTarget, dropProps };
}
