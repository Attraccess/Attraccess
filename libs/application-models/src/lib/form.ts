import type { ListSort } from './list-sort';

export enum FormFieldType {
  TEXT = 'text',
  NUMBER = 'number',
  BOOLEAN = 'boolean',
  SELECT = 'select',
  IMAGE = 'image',
}

export enum ResourceFormAction {
  START = 'start',
  TAKEOVER = 'takeover',
  END = 'end',
  /** Required when the owner splits a running session: usage from now on is booked to another project. */
  PROJECT_SWITCH = 'project-switch',
  /** Required when the owner moves the whole running session to another project. */
  PROJECT_REASSIGN = 'project-reassign',
}

/** Where a form applies: one resource, every resource of a resource group, or every resource. */
export type FormScope = 'resource' | 'group' | 'global';

export const FORM_SCOPES: readonly FormScope[] = ['resource', 'group', 'global'];

/** Fields the form list can be sorted by; without one it lists by name. */
export const FORM_SORT_FIELDS = ['name', 'scope'] as const;
export type FormSortField = (typeof FORM_SORT_FIELDS)[number];
export type FormListSort = ListSort<FormSortField>;

/** Fields the submissions of a form can be sorted by; without one they list newest first. */
export const FORM_SUBMISSION_SORT_FIELDS = ['createdAt', 'action'] as const;
export type FormSubmissionSortField = (typeof FORM_SUBMISSION_SORT_FIELDS)[number];
export type FormSubmissionListSort = ListSort<FormSubmissionSortField>;
