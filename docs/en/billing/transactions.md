# Billing Transactions

<!-- llms-description: How to read your payments, what a transaction consists of, how refunds work, and how to export all payments as a list. -->

Every payment is a transaction: a session, a top-up, a refund or a correction. This page shows where to find them and what is in them.

## Your payments

1. Click **Billing** in the sidebar. Your transactions are in the **Summary**, newest first.
2. Click one to see what it is made of.

![Details of a transaction with its items](../../_media/app/en/billing-transaction.webp)

After each paid session, you also get a receipt by email.

| Type                 | What it is                                                    |
| -------------------- | ------------------------------------------------------------- |
| **Resource usage**   | The price of a session                                        |
| **SumUp top-up**     | Money you paid in at a card reader                            |
| **Manual**           | An administrator added or deducted money                      |
| **Refund**           | Reverses all or part of an earlier transaction                |
| **Meter correction** | A meter could not be read at the end; its price follows later |

## Life of a transaction

```mermaid
flowchart LR
  accTitle: States of a transaction
  start[Session starts, top-up begins] --> pending[Pending]
  pending -- Session ended, paid --> completed[Completed]
  pending -- Payment failed or not finished --> failed[Failed]
  completed -- Refunded --> refund[Refund as a new transaction]
```

- The prices are fixed when the session starts. If they change later, transactions that exist stay as they are.
- A session that costs nothing leaves no transaction. If the price only comes to 0 through a discount, there is one, but no email.

## Shared sessions

If several people use a machine at the same time, they share what its meters and the running machine cost. Such an item is marked **Shared** and shows your share of the total, for example "0.8 — your share of 2.4". Below it you see for each period how many people were there and what your part was.

If a meter could not be read when you stopped, the item says **Pending**. Your share is charged later as a **Meter correction**, without another email. More about this: [Meters on shared machines](flows/energy-metering.md#meters-on-shared-machines).

## Transactions of another person

1. Go to **Billing → Administration**.
2. Choose the person. Their balance and transactions appear below.

### Refund a transaction

You can only refund transactions with the status **Completed**. Once everything is refunded, the action is no longer shown.

1. Open the actions menu of the transaction and choose **Refund transaction**.
2. Check the amount. It suggests what is still left to refund. You can also refund only a part, but never more than that.
3. Click **Refund**. The balance changes at once.

A refund works in the opposite direction of the original transaction. What a session took off is added back. What a top-up added is taken off. If the person has already spent the top-up, the balance can go below zero.

A refund changes the balance in Attraccess. It does not send money back to a bank card. Paying money back at SumUp does not change the balance either: if you pay back a card payment there, also refund the top-up here, with the same amount. Until then the person keeps the credit.

## All payments as a list

1. Open **Statistics** and click **CSV export** at the top of the page.
2. Choose the time, for example **Last month**.
3. At **Billing Transactions**, click **Configure & Export**.

The file contains the payments, refunds and states of all people.

## Required Permission

| You want to                           | Permission                                       |
| ------------------------------------- | ------------------------------------------------ |
| See your own transactions             | none                                             |
| See transactions of others and refund | **Manage Billing**                               |
| Export all payments                   | **Export Resource Reports** and **Read Billing** |

> [!TIP]
> Set up new prices? Run a short test session and look at its transaction.

## See Also

- [Billing Overview](billing/overview.md)
- [Prices of a machine](billing/configuration.md)
- [Usage Tracking](resources/usage-tracking.md)
