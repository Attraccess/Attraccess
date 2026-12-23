# Team Management

<!-- llms-description: Invite people to a project, accept or decline an invitation, and remove members. -->

Invite others so that you all see the project and can link your sessions to it. Only the owner of a project manages its team.

```mermaid
sequenceDiagram
  accTitle: From invitation to member
  participant O as Owner
  participant A as Attraccess
  participant P as Invited person
  O->>A: Sends an invitation
  A->>P: Notification and email
  P->>A: Accepts on the Projects page
  A->>P: Sees the project
```

## Inviting Somebody

1. Open your project and click **Team members**.
2. Click **Invite member**.
3. Search for the person under **User**. They need an account in Attraccess.
4. Click **Send invitation**.

![The Invite member dialog with the fields User and Role](../../_media/app/en/projects-invite.webp)

Until the person answers, the invitation is listed under **Pending invitations**. You can **Resend** it or use **Cancel invitation**.

![The team page of a project with a pending invitation and the members](../../_media/app/en/projects-team.webp)

> [!NOTE]
> If no emails arrive, check the [email settings](setup/smtp-email.md). The invitation also works without the email. You can send 20 invitations per hour, and one person can receive 5 per hour.

## Accepting an Invitation

1. Open **Projects** in the sidebar.
2. Under **Project invitations**, click **Accept** or **Decline**.

![The Projects page with an invitation and the buttons Accept and Decline](../../_media/app/en/projects-invitation.webp)

## What Members Can Do

Every member has the role **Viewer**: they see the project, its figures and its sessions, and can link their own sessions to it. Changing, archiving and deleting the project, and managing the team, is up to the owner.

## Removing a Member

1. Open the project and click **Team members**.
2. Click **Remove** next to the person and confirm.

The person no longer sees the project. Their sessions stay in it.

## See Also

- [Projects](projects/overview.md)
- [Creating projects](projects/creating-projects.md)
