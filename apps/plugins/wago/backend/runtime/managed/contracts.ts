export type Credentials = {
  sessionId: number;
  host: string;
  hardwareId: string;
  fingerprint: string;
  token: string;
  privateKey: string;
  recoveryPassword: string;
  installerPrivateKey: string;
};
export type LiveHeartbeat = {
  runtimeVersion?: string;
  imageId: string;
  streamId: string;
  timestamp: number;
  receivedAt: number;
  runtimePolicyToken?: string;
};
