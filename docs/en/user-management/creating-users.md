# Creating Users

<!-- llms-description: The four ways to get an account (invitation, CSV import, self-registration, single sign-on), and what an account can do before its email address is confirmed. -->

There are four ways to get an account. For a few people, invite them one by one. For a whole class, import a list. In an open workshop, let people register themselves. If your organization has its own sign-in service, use that. You can use all of them side by side.

```mermaid
flowchart TD
  accTitle: Four ways to get an account
  A["You invite one person"] --> K["Account with the role User"]
  B["You import a CSV list"] --> K
  C["Person registers on the registration page"] --> K
  D["Person signs in with SSO"] --> K
  K --> R["You add more roles if needed"]
```

Every new account gets the role **User**: it can sign in and see machines, but not manage anything. For more, [give the person a role](user-management/permissions.md#give-a-user-a-role).

## Invite One Person

You need the permission **Create Users**, and [email](setup/smtp-email.md) must be set up.

![Invitation dialog with username, name and email filled in](../../_media/app/en/users-invite.webp)

1. Open **Users** in the sidebar.
2. Click **Invite user**.
3. Enter the username and the email address. First and last name are optional.
4. Click **Invite**.

The person gets an email with a link and chooses a password there. That also confirms the email address.

## Invite Many People from a CSV File

![CSV import with the columns of the file assigned to the fields](../../_media/app/en/users-invite-csv.webp)

1. Click **Invite user** and open the tab **CSV import**.
2. Click **Select file**. The first line of the file must contain the column names.
3. Choose which column holds the email address and which the username. Both are required.
4. Optional: choose the columns for first name, last name and role.
5. Check the preview and click **Invite**.

If a row has a mistake, for example a username that is taken, nobody is invited and a table shows the rows and reasons. Correct the file, or click **Invite skipping failed rows**.

The **role column** holds the key of a role, for example `resource-manager` (see [Roles](user-management/permissions.md#roles-that-come-with-attraccess)). You need the permission **Manage User Roles** for it, and you can only give roles whose permissions you have yourself.

## Let People Register Themselves

![Registration form on the registration page](../../_media/app/en/users-register.webp)

1. The person opens the sign-in page and clicks **Create an account**. You can also send them the registration page directly: the address of your Attraccess followed by `/register`.
2. They fill in the form and click **Create account**.
3. They click the link in the confirmation email. Until then they cannot sign in.

You decide who may register, under **Settings** > **Security** > **Allowed signup domains**:

![Setting for the allowed signup domains](../../_media/app/en/users-signup-domains.webp)

| List                | Who can register                                   |
| ------------------- | -------------------------------------------------- |
| `*` (default)       | Anyone, with any email address                     |
| One or more domains | Only people with an email address at one of them   |
| Empty               | Nobody. Invitations and single sign-on still work. |

## Accounts from Single Sign-On

With [single sign-on](user-management/sso-overview.md), the account is created when the person signs in for the first time. The name comes from your organization's sign-in service and is updated at every sign-in.

## Usernames, Names and Passwords

- **Username:** 3 to 32 letters, digits, underscores, hyphens and dots.
- **First and last name:** optional, at most 100 characters each. Attraccess shows the name instead of the username wherever there is one.
- **Password:** at least 12 characters, not easy to guess, not known from a data leak and not similar to the username or email address. You can change these rules under **Settings** > **Security**.

If your license limits the number of users, you cannot invite anyone once the limit is reached.

## What an Account Can Reach Before Its Email Is Verified

- **Registered with a password:** nothing. The person can only confirm the address, ask for a new email, correct the address or reset the password.
- **Created through single sign-on:** the account works right away, even if the sign-in service reports the address as unconfirmed.
- **Address changed later:** sign-in with password or passkey is refused until the new address is confirmed. Open sessions, API tokens and single sign-on keep working.

## See Also

- [User Management](user-management/overview.md)
- [Roles and Permissions](user-management/permissions.md)
- [Default registration and visibility policy](setup/first-time-setup.md#default-registration-and-visibility-policy)
