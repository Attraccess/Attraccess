/** The one-time state of a session store, in memory and with its expiry. */
export class InMemoryEphemeralState {
  readonly entries = new Map<string, { value: string; expiresAt: number }>();

  async putEphemeralState(key: string, value: string, expiresAt: number): Promise<boolean> {
    if ((await this.getEphemeralState(key)) !== null) return false;
    this.entries.set(key, { value, expiresAt });
    return true;
  }

  async getEphemeralState(key: string): Promise<string | null> {
    const entry = this.entries.get(key);
    return entry && entry.expiresAt > Date.now() ? entry.value : null;
  }

  async takeLogoutState(key: string): Promise<string | null> {
    const value = await this.getEphemeralState(key);
    this.entries.delete(key);
    return value;
  }
}
