interface EnteredPassword {
  currentPassword?: string;
  twoFactorCode?: string;
}

/** Whether the entered proof can be sent. A partial code would only use up one of the attempts before the lockout. */
export function isCurrentPasswordComplete(entered: EnteredPassword, twoFactorCodeRequired: boolean): boolean {
  return Boolean(entered.currentPassword) && (!twoFactorCodeRequired || /^\d{6}$/.test(entered.twoFactorCode ?? ''));
}
