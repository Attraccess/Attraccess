# Logging In

<!-- llms-description: The ways to log in to Attraccess: password, SSO, two-factor authentication, registration and password reset. -->

This page explains the different ways to log in to Attraccess.

## Login with Email or Username and Password

1. Open Attraccess in your browser
2. Enter your **username or email address**
3. Enter your **password**
4. Click **Log In**

<!-- TODO: Screenshot of login page -->

## Login with SSO

If your organization has configured a Single Sign-On (SSO) provider, you will see additional buttons on the login page for your company or university identity provider (e.g., Microsoft Entra ID or Keycloak).

1. Click the **SSO button** for your provider
2. You will be redirected to your provider's login page
3. Log in with your provider credentials
4. You will be redirected back to Attraccess

<!-- TODO: Screenshot of SSO buttons on login page -->

## Two-Factor Authentication (2FA)

If two-factor authentication is enabled on your account, you will be asked for an additional code after submitting your email or username and password.

1. Enter your email or username and password, then click **Log In**
2. Open your **authenticator app** (e.g., Google Authenticator, Microsoft Authenticator, Authy)
3. Enter the **six-digit code** displayed in the app
4. Click **Verify**

> [!NOTE]
> The code changes every 30 seconds. Make sure to enter the current code. If the code is rejected, wait for the next one and try again.

### Sign In with a Recovery Code

If you cannot use your authenticator app, use one of your recovery codes instead.

1. On the two-factor step, click **Use a recovery code instead**
2. Enter one of your recovery codes (`XXXXX-XXXXX`; case, spaces and hyphens are ignored)
3. Click **Verify code**

Each code works once. You receive a security email that shows how many codes are left. If you have no codes left, ask an administrator to recover your two-factor sign-in. They give you a one-time code in person, which you enter the same way. You are then asked to set up a new authenticator app before you can continue. Finish this in the same session: if it ends first, ask for a new code. Signing in with your old authenticator app or one of your own recovery codes in the meantime cancels the recovery, ends all your sessions and keeps the old app. See [Two-Factor Authentication](user-management/two-factor-auth.md#recovery-codes).

## Register a New Account

If self-registration is enabled, you can create a new account:

1. Click **Create an account** on the login page
2. Fill in your details (username, email, password and its confirmation)
3. Click **Create account**
4. You land on a **Check your email** screen that shows the address you used. Open the activation link in that email, then sign in
   - No email? Click **Resend email**, or check your spam folder
   - Wrong address? Click **Change email address** and enter the correct one. A new link is sent and the old link stops working
   - Tried to sign in before activating? After you enter your password, the error message on the sign-in page offers **Resend verification email** and **Change email address**

> [!NOTE]
> Some organizations disable self-registration. In that case, ask your administrator how to get access.

## Forgot Password

If you have forgotten your password:

1. Click **Forgot Password** on the login page
2. Enter your **email address**
3. Click **Send Reset Link**
4. Check your email for a password reset link
5. Click the link and set a new password

Attraccess always shows the same message, whether or not an account exists for the address. After several requests in a short time no further emails are sent for a while. The newest link you received stays valid for 24 hours, so use that one.

If you sign in through your organization (SSO), you get no reset email. Change your password there instead.

> [!WARNING]
> If you do not receive the email, check your spam folder. If the problem persists, contact your administrator.

## See Also

- [My Account](end-user/account.md) – Manage your account settings
- [Using Resources](end-user/using-resources.md) – Start using machines and tools
- [Two-Factor Authentication](user-management/two-factor-auth.md) – Set up 2FA
