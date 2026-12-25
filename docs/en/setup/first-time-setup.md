# Setup Wizard

<!-- llms-description: The five steps of the first start (application, email, license, administrator, confirmation) and what to decide about registration and visibility before members join. -->

When you open a new Attraccess for the first time, the setup wizard starts by itself. It takes about ten minutes.

![First step of the setup wizard](../../_media/app/en/setup-wizard-start.webp)

Have ready:

- the address under which people will open Attraccess
- the login data of an email account that Attraccess may send from
- unless you may use Attraccess for [free](getting-started/overview.md#licensing): your license key, if you already have one. You can also request a license during the setup.

## Step 1: Application Settings

| Field                       | What to enter                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| **Application URL**         | The address people type in, for example `https://attraccess.example.com`. Links in emails use it. |
| **Public Internet URL**     | Only if outside services such as SumUp must reach Attraccess under a different address            |
| **Default system language** | English or German                                                                                 |

The address is filled in already: the one that is stored, for example on a balena device, otherwise the one in your browser. If the wizard says that the page is open at another address, that is fine during the setup. Sign in at the Application URL afterwards.

> [!WARNING]
> Passkeys belong to this address. If it changes later, people have to register them again.

Click **Next**.

## Step 2: Email

Attraccess sends confirmations, invitations and password resets by email.

![Email step of the setup wizard](../../_media/app/en/setup-wizard-email.webp)

Fill in the data of your mail server and click **Next**. Which values your provider needs is on the page [Email](setup/smtp-email.md). Attraccess sends a test message to the sender address; if that fails, you see the reason.

## Step 3: License

![License step of the setup wizard](../../_media/app/en/setup-wizard-license.webp)

The wizard asks how you use Attraccess:

- **Private hobby use, or a [small](getting-started/overview.md#size-limit-for-non-profits) non-profit organization with legal proof of its status:** click **Yes, private or small non-profit**, read the short summary of the conditions (the full license is linked) and confirm with **Yes, I qualify**. The free community license is active at once.
- **Any other use, also by a larger non-profit, with a key:** click **No, any other use** and **Yes, enter key**, paste your **License key** and click **Save license**.
- **Any other use, without a key:** click **No, any other use** and **No**. Then request a license:
  1. Click **Write email**. The email already contains your **Instance ID**; add your organization, what you need, and whether you want to buy or to evaluate for 30 days.
  2. Leave the page open or go on. As soon as we have assigned your license, it arrives by itself.

  If the license server is switched off or cannot be reached, the step says so. You then get a key by email and enter it here.

The server may restart for a moment. More about the conditions: [Licensing](getting-started/overview.md#licensing). How a license gets to you: [License server](installation/license-server.md#how-licenses-arrive).

### Without a License

Click **Continue without a license** to finish the setup first. You can create your administrator and sign in. Until a license is there, you cannot add machines, more users or readers, and a notice at the top of every page says so. Administrators can request a license or enter a key from there. The notice disappears by itself when the license is active.

## Step 4: Create Admin User

This is your own account. It may do everything.

![Administrator step of the setup wizard](../../_media/app/en/setup-wizard-admin.webp)

1. Enter username, email address and password. The password needs at least 12 characters and must not be easy to guess.
2. Click **Create admin account**.

## Step 5: You're All Set

1. Open the email from Attraccess and click the link in it.
2. Sign in.

No email? Click **Entered something wrong? Correct your admin details.** and check the address. You can correct the administrator here until the address is confirmed. Everything else you change later under **Settings**.

> [!TIP]
> If Attraccess runs behind a reverse proxy, now set the [trusted proxies](settings/security.md#reverse-proxies-and-the-real-client-ip) under **Settings → Security**, so that it sees the addresses of your visitors.

## Default Registration and Visibility Policy

Decide these two things before you tell people about your Attraccess:

| Question                          | At the start                                                                                 | Where to change it                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Who may create an account?        | **Anyone**, with any email address                                                           | **Settings** > **Security** > **Allowed signup domains**      |
| Who sees which machines you have? | People see only machines they are introduced to, and machines they may use under supervision | **Settings** > **General** > **Who can see the machine list** |

> [!WARNING]
> If anyone may register **and** everyone sees all machines, strangers can read your complete equipment list.

More: [Let people register themselves](user-management/creating-users.md#let-people-register-themselves) and [Machine list visibility](settings/overview.md#machine-list-visibility).

## Next Steps

Not sure what you need? [Best Practices](best-practices/overview.md) shows how to start small and what every workshop should do.

1. [Create your first machine](resources/creating-resources.md)
2. [Invite people](user-management/creating-users.md)
3. [Make a second person administrator](user-management/permissions.md#the-administrator-role)
4. [Set up single sign-on](user-management/sso-overview.md), if your organization has it
