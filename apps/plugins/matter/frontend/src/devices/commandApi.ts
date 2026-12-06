// Direct commands and safe reads (backend/commands/controller.ts). Failures keep the backend's `code` (a refusal
// reason) for the UI to translate.
import { matterRequest } from '../matterApi';
import type { CommandArgs, CommandOutcomeView, ProfileKey } from '../../../shared/profiles';
import type { EndpointStateResponse } from './api';

export interface CommandRequestBody {
  commandId: string;
  profileKey: ProfileKey;
  command: string;
  args?: CommandArgs;
  confirm?: boolean;
}

export const executeCommand = (endpointRef: string, body: CommandRequestBody) =>
  matterRequest<CommandOutcomeView>('POST', `/endpoints/${encodeURIComponent(endpointRef)}/commands`, body);

export const getCommand = (commandId: string) =>
  matterRequest<CommandOutcomeView>('GET', `/commands/${encodeURIComponent(commandId)}`);

export const readEndpoint = (endpointRef: string) =>
  matterRequest<EndpointStateResponse>('POST', `/endpoints/${encodeURIComponent(endpointRef)}/read`, {});
