import type { ProjectOption } from './ProjectOption';

export interface ProjectListItem {
  key: string;
  label: string;
}

interface ProjectListItemsParams {
  isOpen: boolean;
  /** The loaded (and searched) projects. */
  projects: ReadonlyArray<ProjectOption>;
  /** The selected project as the field shows it, if it has a name. */
  selected?: ProjectListItem;
  /** The "unassigned" option, when it is offered right now. */
  unassigned?: ProjectListItem;
}

/**
 * The options of the picker. While closed only the selection is held, so the field shows it as chosen and keys pressed
 * on the closed field cannot step to some other project of the loaded pages.
 */
export function projectListItems({
  isOpen,
  projects,
  selected,
  unassigned,
}: ProjectListItemsParams): ProjectListItem[] {
  let items: ProjectListItem[] = [];
  if (isOpen) {
    items = projects.map((project) => ({ key: project.id.toString(), label: project.name }));
  } else if (selected) {
    items = [selected];
  }
  return unassigned ? [unassigned, ...items.filter((item) => item.key !== unassigned.key)] : items;
}
