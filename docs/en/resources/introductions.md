# Introductions

<!-- llms-description: How people get the right to use a machine: giving and revoking introductions, introducers, mass introductions, supervised use and retraining. -->

An introduction is your confirmation that somebody knows how to use a machine safely. Without one, people cannot start a session.

```mermaid
flowchart TD
  accTitle: From not introduced to may use the machine
  A[Not introduced] -->|asks| B[Introducer explains the machine]
  B -->|gives the introduction| C[May use the machine]
  A -->|works under supervision| D[Enough supervised sessions]
  D -->|automatically| C
  C -->|retraining is due| B
```

## Granting an Introduction

You need to be an introducer of the resource or have the **Manage Resource Access** permission.

1. Open the resource and its **People** tab.
2. Click **Grant introduction**.
3. Choose the **User**. Add a comment if you like, for example "Safety briefing on 15 March".
4. Click **Confirm**. The person is notified.

![The People tab: everybody who may use the machine, with their role and how they were introduced](../../_media/app/en/resources-people.webp)

You can also [give introductions at an Attractap Touch reader](attractap/using-the-reader.md#give-introductions-at-the-reader) with the person's card.

## Introducing a Whole Group of People

After a safety briefing for many people, let them sign themselves in with their phones:

1. On the **People** tab, click **Grant introduction** and choose **Mass introduction (QR code)**.
2. If people should also be able to use their card, turn on the reader option and choose a reader.
3. Click **Start** and show the screen to everybody, for example on a projector.
4. Everybody scans the QR code, signs in and enters the six-digit code. Their names appear in the list.
5. Click **End mass introduction** when everybody has joined.

![A running mass introduction with the QR code, the six-digit code and the remaining time](../../_media/app/en/resources-mass-introduction.webp)

The QR code works for 15 minutes. The six-digit code changes every 15 seconds, so only people in the room can join. You are recorded as the introducer.

## Asking for an Introduction

People without an introduction see **You need an introduction first** on the page of the machine, with the names of the introducers. **Ask …** or **Ask the introducers** opens a conversation with a message that is ready to send. **Read the safety rules first** opens the [documentation](resources/documentation.md).

![The page of a machine for somebody without an introduction, with the button to ask the introducer](../../_media/app/en/resources-introduction-needed.webp)

If there are several introducers, they all share one conversation with that person. Only its members can read it. People can also [ask at a Touch reader](attractap/using-the-reader.md#ask-for-an-introduction).

## Roles

|                                  | Introduced person | Maintainer | Introducer |      Resource Manager      |
| -------------------------------- | :---------------: | :--------: | :--------: | :------------------------: |
| Use the machine                  |        Yes        |    Yes     |    Yes     |            Yes             |
| Put it into maintenance          |                   |    Yes     |    Yes     |            Yes             |
| End another person's session     |                   |    Yes     |    Yes     |            Yes             |
| Give and revoke introductions    |                   |            |    Yes     |            Yes             |
| Supervise others                 |                   |            |    Yes     | Only if also an introducer |
| Name introducers and maintainers |                   |            |            |            Yes             |

Introducers and maintainers are named for one resource or for a [group](resources/resource-groups.md). To name one:

1. Open the **People** tab.
2. Click **Appoint as introducer** or **Appoint as maintainer**.
3. Choose the person and click **Confirm**.

## Introductions for a Group

You can introduce people to a whole [resource group](resources/resource-groups.md), for example all 3D printers. They may then use every resource in it, including those you add later. On the **People** tab of a resource **Introduced via …** marks these people.

> [!NOTE]
> If you take a resource out of the group, people who were introduced only through the group can no longer use it.

### When Somebody Missed One Resource

An introduction to a group always covers the whole group: you cannot take out one resource for one person. Revoking a direct introduction to that resource does not help either, because the group introduction still counts. Do one of these instead:

- **It is one person:** introduce them to the other resources one by one, not to the group. Did they already get the group? Then first grant the single resources and revoke the group introduction afterwards. Resources you add to the group later are not included.
- **It happens often with the same resource:** take that resource out of the group and introduce people to it separately. A dangerous resource is better off this way.

Once the person has caught up, introduce them to the group. You do all of this in one place on the [page of the person](#introductions-of-one-person).

## Introductions of One Person

Under **Users**, open a person. **What may … use?** shows how many resources they are introduced to and lists the [resource groups](resources/resource-groups.md). Each group has a status: **Retraining due**, **Whole group**, **Some resources**, **All resources** (each one on its own) or **None**. Groups with retraining due come first.

- Open a group to see its resources, with the date of the introduction or **Grant** where it is missing.
- **Grant whole group** introduces the person to the group. **Renew** grants a due introduction again; do it after the retraining.
- The **⋮** menu shows the history and revokes or re-grants an introduction.
- **Find a resource** searches resources and group names and says why the person may or may not use each one: introduced directly, through a group, revoked, retraining due, or as introducer or maintainer.
- **Grant introductions** introduces the person to several groups and resources at once.

Someone with the permission **Update Resources** may use every resource without an introduction; the page says so.

## Revoking an Introduction

1. On the **People** tab, open the **⋮** menu in the person's row.
2. Choose **Revoke introduction**, or **Revoke direct introduction** if the person also has one through a group.
3. Add a comment if you like and confirm.

> [!WARNING]
> The person cannot start new sessions from now on. A session that is already running continues.

The same menu has **Re-grant introduction**, **Revoke introducer status** and **Revoke maintainer status**. **View history** shows who gave or revoked the introduction, when, and the comment.

## Supervision Mode

Some machines are too dangerous to use alone, and others are best learned with somebody next to you. For both, you can ask for a second person in the room. Set this under **Settings** → **Supervision**.

![The supervision settings with the three modes and the automatic introduction](../../_media/app/en/resources-supervision.webp)

| Mode                      | Introduced people | Everybody else              |
| ------------------------- | ----------------- | --------------------------- |
| **Introduction required** | May start alone   | Cannot start                |
| **Supervision allowed**   | May start alone   | May start with a supervisor |
| **Supervision required**  | Need a supervisor | Need a supervisor           |

Only an introducer of the resource or its group can supervise. A supervised session starts like this:

```mermaid
sequenceDiagram
  accTitle: How a supervised session starts
  participant P as Person
  participant A as Attraccess
  participant I as Introducer
  P->>A: Starts the machine
  A->>P: Who supervises you?
  P->>A: Chooses an introducer or a reader
  A->>I: Asks for approval
  I->>A: Approves, or taps their card at the reader
  A->>P: Session starts
```

The introducer has 30 seconds to approve. After that, the person can ask again. The history shows who supervised each session.

### Automatic Introduction

After enough supervised sessions, people can be introduced automatically:

1. Open **Settings** → **Supervision**.
2. Enter a number under **Supervised sessions until introduction**. Empty turns this off.
3. Under **Grant introduction for**, choose **This resource** or **A resource group**. For a group, supervised sessions on all its resources count.
4. Click **Save changes**.

## Retraining

People forget what they don't use, and some rules demand regular training. So you can let introductions run out, for example once a year or when somebody has not used the machine for a long time. Open **Settings** → **Retraining**:

![The retraining settings: days since training, days of inactivity and whether access is blocked](../../_media/app/en/resources-retraining.webp)

- **Retrain after (days since training)** counts from the last introduction.
- **Retrain after inactivity (days)** counts from the last use.
- If you fill in both, whichever comes first applies. Leave both empty if introductions should not run out.

When retraining is due, the person gets one email, and the machine shows **Retraining due**. They can still use it, unless you turn on **Block access until retrained**.

After the retraining, an introducer opens the **⋮** menu in the person's row and chooses **Re-grant introduction**. The time then starts again.

Introducers, maintainers and people with **Update Resources** are not blocked. A person who also has a second, still valid introduction is not blocked either. For introductions through a group, the [retraining rule of the group](resources/resource-groups.md#creating-a-group) counts.

## Who Can See the Lists

- The **People** tab is visible to introducers of the resource or its groups and to people with **Update Resources** or **Manage Resource Access**.
- Everybody who can see a resource can also see the names of its introducers and maintainers, so they know whom to ask. Email addresses are not shown.

## See Also

- [Sessions and history](resources/usage-tracking.md)
- [Machine list visibility](settings/overview.md#machine-list-visibility)
