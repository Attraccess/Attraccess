// Direct commands and safe reads (backend/commands/controller.ts). Failures keep the backend's `code` (a refusal
// reason) for the UI to translate.
import { matterRequest } from '../matterApi';
import type { CommandArgs, CommandOutcomeView, ProfileKey } from '../../../shared/profiles';
import { endpointPath, type EndpointStateView } from './api';

export interface CommandRequestBody {
  commandId: string;
  profileKey: ProfileKey;
  command: string;
  args?: CommandArgs;
  confirm?: boolean;
}

export const executeCommand = (nodeId: string, endpointId: number, body: CommandRequestBody) =>
  matterRequest<CommandOutcomeView>('POST', `${endpointPath(nodeId, endpointId)}/commands`, body);

export const getCommand = (commandId: string) =>
  matterRequest<CommandOutcomeView>('GET', `/commands/${encodeURIComponent(commandId)}`);

export const readEndpoint = (nodeId: string, endpointId: number) =>
  matterRequest<EndpointStateView>('POST', `${endpointPath(nodeId, endpointId)}/read`, {});
