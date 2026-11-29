import { ResourceFormAction, type FormFieldType, type FormScope } from './form';

export interface FormFieldRecord {
  id: number;
  formId: number;
  name: string;
  type: FormFieldType;
  isRequired: boolean;
  description: string | null;
  position: number;
  options: Record<string, unknown> | string[] | null;
}

/**
 * A form with its fields. `scope` says where it applies: `resource` (then `resourceId` is set), `group` (then `groupId`
 * is set) or `global` (neither). The three required flags are defaults that a resource can override.
 */
export interface FormRecord {
  id: number;
  createdAt: Date;
  updatedAt: Date;
  name: string;
  scope: FormScope;
  isRequiredOnResourceUsageStart: boolean;
  isRequiredOnResourceUsageTakeOver: boolean;
  isRequiredOnResourceUsageEnd: boolean;
  isRequiredOnResourceUsageProjectSwitch: boolean;
  isRequiredOnResourceUsageProjectReassign: boolean;
  resourceId: number | null;
  groupId: number | null;
  /** Set when the form was deleted; deleted forms only stay for the history of their submissions. */
  deletedAt: Date | null;
  fields: FormFieldRecord[];
}

/** The required flags a form or an override carries, one per usage action. */
export interface FormRequiredFlags {
  isRequiredOnResourceUsageStart: boolean;
  isRequiredOnResourceUsageTakeOver: boolean;
  isRequiredOnResourceUsageEnd: boolean;
  isRequiredOnResourceUsageProjectSwitch: boolean;
  isRequiredOnResourceUsageProjectReassign: boolean;
}

/** One required flag of a form or an override. */
export type FormRequiredFlag = keyof FormRequiredFlags;

/** The required flag of each usage action. */
export const RESOURCE_FORM_REQUIRED_FLAG = {
  [ResourceFormAction.START]: 'isRequiredOnResourceUsageStart',
  [ResourceFormAction.TAKEOVER]: 'isRequiredOnResourceUsageTakeOver',
  [ResourceFormAction.END]: 'isRequiredOnResourceUsageEnd',
  [ResourceFormAction.PROJECT_SWITCH]: 'isRequiredOnResourceUsageProjectSwitch',
  [ResourceFormAction.PROJECT_REASSIGN]: 'isRequiredOnResourceUsageProjectReassign',
} as const satisfies Record<ResourceFormAction, FormRequiredFlag>;

/** Every required flag, one per usage action. */
export const RESOURCE_FORM_REQUIRED_FLAGS: readonly FormRequiredFlag[] = Object.values(RESOURCE_FORM_REQUIRED_FLAG);

/** One value per required flag, as `value` gives it. */
export function formFlagValues<T>(value: (flag: FormRequiredFlag) => T): Record<FormRequiredFlag, T> {
  return Object.fromEntries(RESOURCE_FORM_REQUIRED_FLAGS.map((flag) => [flag, value(flag)])) as Record<
    FormRequiredFlag,
    T
  >;
}

/** How one resource deviates from a form that applies to it. A `null` flag inherits the form's default. */
export interface FormResourceOverrideRecord {
  id: number;
  formId: number;
  resourceId: number;
  disabled: boolean;
  isRequiredOnResourceUsageStart: boolean | null;
  isRequiredOnResourceUsageTakeOver: boolean | null;
  isRequiredOnResourceUsageEnd: boolean | null;
  isRequiredOnResourceUsageProjectSwitch: boolean | null;
  isRequiredOnResourceUsageProjectReassign: boolean | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A form as it applies to one resource: where it comes from, the override and the resulting flags. */
export interface ApplicableFormRecord {
  form: FormRecord;
  /** The name of the group the form comes from, for group forms. */
  groupName: string | null;
  override: FormResourceOverrideRecord | null;
  disabled: boolean;
  effective: FormRequiredFlags;
}

/** A submission of a form with the resource it was given for. */
export interface FormSubmissionListRecord {
  id: number;
  createdAt: Date;
  formId: number;
  action: ResourceFormAction;
  user: { id: number; username: string; firstName: string | null; lastName: string | null } | null;
  resource: { id: number; name: string } | null;
  data: Record<string, { value: string; fieldDefinition: FormFieldRecord }>;
}

/** The override's flag where it sets one, the form's default otherwise. */
export function effectiveFormFlags(
  form: FormRequiredFlags,
  override: Pick<FormResourceOverrideRecord, FormRequiredFlag> | null,
): FormRequiredFlags {
  return formFlagValues((flag) => override?.[flag] ?? form[flag]);
}
