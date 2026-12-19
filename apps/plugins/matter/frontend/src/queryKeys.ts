/** Every query of the Matter plugin lives under this root, so one prefix addresses (or clears) all of them. */
export const ROOT_KEY = 'matter';

/** The query keys of the plugin's reads. Components that show the same data use the same key and share one request. */
export const queryKeys = {
  nodes: () => [ROOT_KEY, 'nodes'] as const,
  node: (nodeId: string) => [ROOT_KEY, 'node', nodeId] as const,
  overview: () => [ROOT_KEY, 'overview'] as const,
  endpointState: (nodeId: string, endpointId: number) => [ROOT_KEY, 'endpoint-state', nodeId, endpointId] as const,
  history: (nodeId: string) => [ROOT_KEY, 'history', nodeId] as const,
  fabric: () => [ROOT_KEY, 'fabric'] as const,
  readiness: () => [ROOT_KEY, 'readiness'] as const,
  bleReaders: () => [ROOT_KEY, 'ble-readers'] as const,
  batteryLevels: () => [ROOT_KEY, 'battery-levels'] as const,
  connectionStatus: () => [ROOT_KEY, 'connection', 'status'] as const,
  connectionSettings: () => [ROOT_KEY, 'connection', 'settings'] as const,
};
