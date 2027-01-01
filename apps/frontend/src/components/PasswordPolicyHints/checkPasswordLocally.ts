import { type PublicPasswordPolicy, validatePassword } from '@attraccess/shared';

/** The rules a browser can check. Known and used passwords are left to the server. */
export function checkPasswordLocally(
  password: string,
  policy: PublicPasswordPolicy,
  person: { username: string; email: string },
) {
  return validatePassword(
    password,
    { ...policy, checkHIBP: false, checkCommonPasswords: false, historySize: 0 },
    person,
  );
}
