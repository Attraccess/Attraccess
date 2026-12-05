import { optionalUserDisplayName } from '@attraccess/shared';
import {
  FormFieldType,
  parseFormImageIds,
  type ProjectRecord,
  type UsageFormSubmissionDraft,
  type UsageSession,
} from '@attraccess/application-models';

/**
 * A user as a flow payload carries it: the name and the display name, which templates cannot compute (ATT-1449).
 * Flows forward their input to webhooks, MQTT and plugins, so no e-mail, balance, billing factor, account state or
 * secret is ever copied. Door events add the external identifier for door systems themselves.
 */
export interface FlowUser {
  id: number;
  username?: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
}

/** The flow user of an account, field by field. A session whose user was not read only has its ID. */
export function flowUser(user: {
  id: number;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): FlowUser {
  return {
    id: user.id,
    username: user.username ?? undefined,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    displayName: optionalUserDisplayName(user) ?? '',
  };
}

function flowUserRelation(user: Parameters<typeof flowUser>[0] | null | undefined): FlowUser | null | undefined {
  if (user === undefined) return undefined;
  return user && flowUser(user);
}

/** A project as a flow payload carries it: its owner is a flow user too. */
export function flowProject(project: ProjectRecord | null | undefined) {
  if (!project) return project;
  const { owner, ...rest } = project;
  return owner === undefined ? rest : { ...rest, owner: flowUser(owner) };
}

/**
 * The usage session as flows see it: answered forms by form id, flow users and no resource documentation. An image
 * answer is the list of image ids, never a URL: flows get no access to the images. The bill and the session's
 * billing factor are not part of it (ATT-1449): flows forward their input, and billing data stays in billing.
 */
export function usageFlowPayload(resourceUsage: UsageSession, formSubmissions?: UsageFormSubmissionDraft[]) {
  const normalizedFormSubmissions = formSubmissions ?? [];
  const mappedFormSubmissions: {
    [key: string]: { formName: string; answers: { [key: number]: { value: string | string[]; name: string } } };
  } = {};

  normalizedFormSubmissions.forEach((submission) => {
    mappedFormSubmissions[submission.form.id] = {
      formName: submission.form.name,
      answers: Object.fromEntries(
        Object.values(submission.data).map((field) => [
          field.fieldDefinition.id,
          {
            value: field.fieldDefinition.type === FormFieldType.IMAGE ? parseFormImageIds(field.value) : field.value,
            name: field.fieldDefinition.name,
          },
        ]),
      ),
    };
  });

  const usageUser = resourceUsage.user ?? (resourceUsage.userId != null ? { id: resourceUsage.userId } : undefined);

  // The bill and the billing factor are left out; every user and project owner is reduced to a flow user.
  const session: Partial<UsageSession> = { ...resourceUsage };
  delete session.billingTransaction;
  delete session.billingFactor;

  const resource = { ...resourceUsage.resource };
  // The resource's own sessions and introductions would carry other users unmapped.
  delete resource.usages;
  delete resource.introductions;

  const flowPayload = {
    ...session,
    resource: {
      ...resource,
      documentationMarkdown: undefined,
      documentationUrl: undefined,
      documentationType: undefined,
      metadata: resourceUsage.resource?.metadata ?? null,
    },
    user: usageUser && flowUser(usageUser),
    supervisorUser: flowUserRelation(resourceUsage.supervisorUser),
    project: flowProject(resourceUsage.project),
    formSubmissions: mappedFormSubmissions,
  };

  return flowPayload;
}
