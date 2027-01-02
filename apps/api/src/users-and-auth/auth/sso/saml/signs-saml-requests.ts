/** Whether sign-in requests are signed. Single Logout needs signing, so a logout URL implies it. */
export function signsSamlRequests(config: { signRequest?: boolean | null; logoutURL?: string | null }): boolean {
  return Boolean(config.signRequest || config.logoutURL);
}
