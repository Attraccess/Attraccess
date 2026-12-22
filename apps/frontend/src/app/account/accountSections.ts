/** The parts of the account page other pages link to, with their row in the settings directory. */
export const ACCOUNT_SECTIONS = {
  profile: 'identity:profile',
  password: 'access:password',
  passkeys: 'access:passkeys',
} as const;

export type AccountSection = keyof typeof ACCOUNT_SECTIONS;

/** The account page with one part already open. */
export function accountSectionPath(section: AccountSection): string {
  return `/account?section=${section}`;
}

/** The settings directory row a `section` query parameter asks for. */
export function accountSectionRow(section: string | null): string | undefined {
  return section !== null && Object.hasOwn(ACCOUNT_SECTIONS, section)
    ? ACCOUNT_SECTIONS[section as AccountSection]
    : undefined;
}
