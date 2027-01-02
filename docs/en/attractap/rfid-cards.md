# RFID Cards

<!-- llms-description: Register, activate, deactivate and delete RFID cards, which card types work, the risk of UID-only cards and which readers may write cards. -->

Your RFID card is your key for the readers. This page shows how to register a card, what to do when it is lost, and which cards work.

![The list of your RFID cards with their status](../../_media/app/en/attractap-cards.webp)

## Register a card

You need the card and a reader with a screen that is switched on.

1. Open **RFID Cards** in the sidebar.
2. Click **Enroll RFID Card**.
3. Choose the reader you are standing at, and click **Enroll**.
4. Hold the card against the reader and keep it still until the reader says it is done.

![Choosing the reader for a new card](../../_media/app/en/attractap-enroll-card.webp)

> [!TIP]
> If you take the card away too early, nothing is broken. Start again with the same card.

## A card is lost

1. Open **RFID Cards**.
2. Open the **⋮** menu of the card and choose **Deactivate**.

From then on the readers refuse the card. If you find it again, choose **Activate**.

> [!NOTE]
> Only **one** card per person is active at a time. Activating one switches off your others.

## Delete a card

Deleting empties the card, so that somebody else can use it. You need the card itself and a reader.

1. Open the **⋮** menu of the card and choose **Delete**.
2. Choose the reader and confirm.
3. Hold the card against the reader until it says it is done.

This cannot be undone. If you no longer have the card, use **Deactivate**. A [UID-only card](#uid-only-cards-insecure) is deleted without a reader.

## Cards of other people

With the permission **Manage User RFID Cards**: open **Users**, choose the person and click **Open** next to **RFID cards** (on a narrow screen, the **RFID cards** tile). Everything works as with your own cards. The [audit log](settings/audit-log.md) records who did it.

## Card types

| Card                                                                          | Works?                                                                    |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **NTAG 424 DNA**                                                              | Yes, protected against copying                                            |
| **MIFARE DESFire EV2 and EV3**                                                | Yes, protected against copying                                            |
| MIFARE DESFire EV1, MIFARE Classic, Ultralight, NTAG213–216                   | Only as a [UID-only card](#uid-only-cards-insecure), can be copied easily |
| Cards that show a new number every time, for example many phones and ID cards | No                                                                        |

A DESFire card that already opens other doors can be used here as well. Attraccess adds its own area and does not touch the rest.

### Why secure cards can't be copied

```mermaid
sequenceDiagram
  accTitle: How a secure card proves that it is genuine
  participant K as Card
  participant R as Reader
  participant S as Attraccess
  K->>R: My number
  R->>S: This card is here
  S->>K: Solve this with your secret key
  K->>S: Solution
  S-->>R: Genuine, signed in
```

Knowing the number of the card is not enough. The secret key stays on the card and on the server; the reader only passes messages on.

## UID-only cards (insecure)

Many people already carry a simple card, and simple cards are cheap. But they have no secret key, only a number, the UID, and that can be copied. [When they are good enough](best-practices/security.md#which-cards)

An administrator can allow them:

1. Open **Settings** > **RFID card enrollment**.
2. Switch on **Allow UID-only cards (insecure)** and confirm.

> [!WARNING]
> **Anybody can copy such a card with cheap tools** and then start machines and open doors in its owner's name. Only allow them if you accept this.

- The switch applies to the whole installation, at once, and is off by default.
- A card that can do better is always registered as a secure card.
- When you switch it off, these cards stay in the list as **UID only, disabled**, and the readers refuse them. When you switch it on again, they work again.

## Which readers may enroll and reset cards

While a new card is being written, the reader could learn its secret key. If somebody has tampered with that reader, they can copy the card. So it is best to register cards only at a reader somebody always sees, for example at the front desk. Normal use of a card is not affected.

At first, every reader with a screen may write cards. You can limit this under **Settings** > **RFID card enrollment**:

![The setting for the readers that may write cards](../../_media/app/en/attractap-card-enrollment.webp)

- **All Attractaps**
- **Selected Attractaps:** only the ones you choose
- **Only secured Attractaps:** only readers that are currently [secured](attractap/reader-security.md#secure-a-reader)

People can still sign in with their cards at every reader.

You need the permission **Manage System Settings** for both settings.
