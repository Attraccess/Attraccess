import { templateExpression } from './templatePath';

/** Drag data type of a value path, e.g. `user.[first name]`, that a template field inserts as `{{path}}`. */
export const TEMPLATE_PATH_MIME = 'application/x-attraccess-template-path';

/** Puts a value path on a drag; plain text fields elsewhere receive the whole expression. */
export function setTemplatePathDragData(dataTransfer: DataTransfer, path: string): void {
  dataTransfer.setData(TEMPLATE_PATH_MIME, path);
  dataTransfer.setData('text/plain', templateExpression(path));
  dataTransfer.effectAllowed = 'copy';
}

/** Whether a drag carries a value path. Its data can only be read on drop, its types always. */
export function carriesTemplatePath(dataTransfer: DataTransfer | null): boolean {
  return !!dataTransfer && Array.from(dataTransfer.types ?? []).includes(TEMPLATE_PATH_MIME);
}
