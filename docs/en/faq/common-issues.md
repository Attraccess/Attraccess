# Common Issues

<!-- llms-description: Quick help when a machine is missing or won't start, a card or password doesn't work, emails don't arrive, SSO fails or the server won't start. -->

Find your problem in the headings. The first part is for everybody, the second for administrators.

## I see no machines

At first the list shows only machines you are already introduced to. If it says **You are not introduced to any machine yet**, select **Show all machines**. Otherwise, on **Resources**, select the filter button next to the search field and switch off **I am already introduced / authorized**.

If it still says **Nothing here yet**, your workshop shows machines only after an introduction. Ask your workshop staff.

## I cannot start a machine

The page of the machine says why:

| It says …                                | What to do                                                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **You need an introduction first**       | Select **Ask …** and arrange an introduction. See [Using Resources](end-user/using-resources.md#get-introduced) |
| **Access blocked - retraining required** | Let an introducer show you the machine again                                                                    |
| **In Maintenance**                       | Wait until the machine is released again                                                                        |
| **In Use**                               | Wait, or write to the person with **Contact current user**                                                      |
| **Machine is full**                      | All places are taken. Wait until somebody finishes                                                              |
| **Session already active**               | You already have a session on this machine. End it first                                                        |
| **Insufficient Balance**                 | Top up your balance, or ask your workshop staff                                                                 |
| **Supervisor required**                  | Choose an introducer who is with you. They have to agree within 30 seconds                                      |

## Stop ends nothing

**No session of your own** means: somebody else is working at the machine, not you. **End Session** only ever ends your own session on shared machines. Introducers, maintainers and resource managers end the session of another person in the list of active sessions.

## I cannot sign in

- **Forgot your password?** Select **Forgot password?** on the sign-in page. See [Signing In](end-user/login.md#forgot-your-password)
- **No phone for the code?** Use a [recovery code](end-user/login.md#sign-in-with-a-recovery-code)
- **Email address not verified?** Open the link in the email from Attraccess, or select **Resend verification email**
- **Too many attempts?** Wait a few minutes and try again, or ask an administrator to unlock your account

If nothing helps, an administrator can set a new password for you.

## My card is not recognized

1. Open **RFID Cards** in the sidebar, on a phone under **More**
2. Is the card in the list? If not, add it with **Enroll RFID Card**
3. Is it switched off? Select **Activate**. Only one of your cards works at a time

If it still doesn't work, the reader may have no connection, or the card is damaged or of the wrong kind. Ask your workshop staff. See [RFID Cards](attractap/rfid-cards.md).

## I get no notifications

Look in your [account](end-user/messages.md#choose-what-reaches-you) whether they are switched on. Push has to be allowed on every device, and on an iPhone it only works from the home screen.

## Emails do not arrive

_For administrators._ To check, request a password email for yourself with **Forgot password?** on the sign-in page.

| Cause                           | Solution                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No mail server set up           | Enter it under [Email / SMTP](setup/smtp-email.md)                                                                                                                                                                  |
| Wrong access data               | Check host, port, username and password                                                                                                                                                                             |
| Blocked by a firewall           | The server must reach the mail server, usually on port 587 or 465                                                                                                                                                   |
| In the spam folder              | Ask the person to look there                                                                                                                                                                                        |
| Asked too often                 | After 5 emails in an hour (10 in 24 hours) to one address, Attraccess pauses password and verification emails. The newest link stays valid. See [Security](settings/security.md#limits-on-requests-that-send-email) |
| The person signs in with SSO    | They get no password email. They change the password at their organization                                                                                                                                          |
| The sign-in service was deleted | [Disconnect the person](user-management/sso-overview.md#disconnect-a-person). They then get an email with a link to set a password                                                                                  |

> [!NOTE]
> If the only administrator forgets the password, email has to work. Set it up early, or have a second administrator.

## SSO sign-in fails

_For administrators._ The person comes back from the company sign-in and is not signed in, or sees an error. The sign-in page then says that the sign-in was not completed, is not available or did not work. The server log names the reason.

| Cause                              | Solution                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| No HTTPS                           | SSO needs it. See [SSL Setup](installation/ssl-setup.md)                                 |
| Wrong callback URL                 | The address entered at the identity provider must match the one Attraccess shows exactly |
| Clock is wrong                     | Synchronize the clock of the server (NTP)                                                |
| The wrong page opens after sign-in | The provider must return the `state` value unchanged                                     |

More in [OIDC Setup](user-management/sso-oidc.md) and [SAML Setup](user-management/sso-saml.md).

## Attraccess does not start

_For administrators._

| Cause                           | Solution                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| No access to the storage folder | The `storage/` folder or Docker volume must be readable and writable                                         |
| Disk is full                    | Make room for the database and the storage volume                                                            |
| Database is damaged             | Restore a [backup](installation/backup-restore.md)                                                           |
| The license has expired         | Attraccess then refuses to start. Please contact us: [contact@attraccess.com](mailto:contact@attraccess.com) |

## See also

- [Glossary](faq/glossary.md)
- [End User Guide](end-user/overview.md)
