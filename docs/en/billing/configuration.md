# Billing Configuration

<!-- llms-description: How to set what a machine costs: fee per usage, price per minute, per operating minute and per meter, shared machines and split sessions. -->

Every machine can have its own prices. You choose what counts: each use, the time, the time the machine is really running, or what a meter measures.

## Setting Up Billing for a Resource

1. Open the page of the machine.
2. In the area **Running this machine**, open the tile **Prices** and click **Edit billing**.
3. Enter the prices. 0 means: this does not cost anything.
4. Click **Save**.

![The dialog for the prices of a machine](../../_media/app/en/billing-prices.webp)

New prices count for sessions that start from now on. Running sessions keep their old prices.

## What makes up the price

```mermaid
flowchart TD
  accTitle: How the price of a session is made up
  usage[Fee per usage] --> sum[Sum]
  minutes[Minutes × price] --> sum
  operating[Operating minutes × price] --> sum
  meter[Measured amount × price] --> sum
  sum --> factor[× billing factor of the person]
  factor --> total[Price of the session]
```

The field names start with your currency, for example **EUR per usage**.

| Price                    | What counts                                                                                                     | Good for                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **per usage**            | Once for each session                                                                                           | A fixed fee, wear               |
| **per minute**           | Every started minute of the session                                                                             | 3D printers, workstations       |
| **per operating minute** | Every started minute in which the machine was really running. A [flow](flows/node-types.md) has to detect that. | Laser cutters, milling machines |
| **per measured value**   | What a [meter](flows/energy-metering.md) measured during the session, for example electricity                   | Power, material, gas            |

You can combine them all. **Example:** 0.50 € per usage, 0.10 € per minute and 0.20 € per operating minute. The session takes 30 minutes, and the machine runs for 10 of them:

| Item                          |      Price |
| ----------------------------- | ---------: |
| 1 usage                       |     0.50 € |
| 30 minutes × 0.10 €           |     3.00 € |
| 10 operating minutes × 0.20 € |     2.00 € |
| **Total**                     | **5.50 €** |
| With a billing factor of 50   | **2.75 €** |

The **Prices** tile has an example calculation, so everyone can see beforehand what a session of a certain length costs.

Flows can add items of their own to the bill. If somebody takes over a running session, such an item belongs in the flow for [Usage Takeover](flows/node-types.md#resource-usage-takeover), because the flow for the end of the session does not run then.

## Shared machines

If a machine allows several sessions at the same time, each meter has the setting **Allocation**:

| Option                   | What happens                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| **Shared and split**     | The people who are active at the same time share the measured amount equally. This is the default. |
| **Measured per session** | Every session has a measuring point of its own. Nothing is split.                                  |

- Operating minutes are always split equally between the people who are active at the same time.
- The fee per usage and the minutes of the session are never split.
- A meter that only reports increases can be used by one session at a time, unless you choose **Measured per session**.

Examples and details: [Meters on shared machines](flows/energy-metering.md#meters-on-shared-machines).

## Charging when a session is split between projects

People can [change the project](resources/usage-tracking.md#changing-the-project-of-a-running-session) while a session runs. If they move the whole session, the price stays the same. If they choose **Split from now**, each part becomes a transaction of its own. How it is charged is decided by the setting **Charging when a session is split between projects**:

| Option                             | Fee per usage | Minutes                                              | Balance is checked |
| ---------------------------------- | ------------- | ---------------------------------------------------- | ------------------ |
| **Continue the session** (default) | Once          | All parts together cost as much as without a split   | No                 |
| **Continue, round each part**      | Once          | Each part rounds up: up to one more minute per split | No                 |
| **Treat as a new session**         | For each part | Each part rounds up                                  | Yes, at each split |

**Example:** 1.00 € per usage, 0.20 € per minute, 4 minutes, split after 2½ minutes. With **Continue the session**, the first part costs 1.00 € + 3 × 0.20 €, the second 1 × 0.20 €. Together that is 1.80 €, exactly as without the split.

Meters and items from flows count for the part in which they occur. On shared machines, a split can change the shares by a rounding step.

### What the user sees

- **At the split** nothing pops up; the session goes on. The first part is in the payment history and in an email receipt.
- **While the session runs**, the page shows the time and the estimated bill since the last split.
- **At the end**, the **Session billing summary** shows what all parts cost together.

> [!NOTE]
> If you edited the email template of the receipt, it still says that the session has ended, even for the first part. **Reset to Default** under [Email Templates](setup/email-templates.md) brings the new text.

## Required Permission

You need **Manage Billing**. See [Permissions](user-management/permissions.md).

## See Also

- [Billing Overview](billing/overview.md)
- [Transactions](billing/transactions.md)
- [Meters](flows/energy-metering.md)
- [Resource Details](resources/resource-details.md)
