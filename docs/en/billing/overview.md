# Billing

<!-- llms-description: How paying for machines works: balance and prices, topping up with SumUp, what administrators do, and the permissions needed. -->

With billing, people pay for what they use, for example for electricity, material and wear. Everyone has a balance in Attraccess: people top it up, and each session takes its price from it.

> [!NOTE]
> Billing needs the **Billing** module (`billing`) in your license. While it is missing or [switched off](settings/overview.md#modules), nothing is charged and no prices or balances are shown.

![Your balance and your transactions](../../_media/app/en/billing-own.webp)

```mermaid
flowchart LR
  accTitle: From topping up to paying
  topup[Top up balance] --> balance[Your balance]
  balance --> session[Use a machine]
  session --> charge[Price is deducted at the end]
```

> [!NOTE]
> Billing is a licensed module. Without it, there is no **Billing** in the sidebar. See [License](settings/overview.md#license).

## For everyone

- **See the balance:** click **Billing** in the sidebar. Your payments are listed below it; click one to see [how it is made up](billing/transactions.md).
- **See the price of a machine:** look at the **Prices** tile on the page of the machine.
- **Start:** your balance must cover the fee per usage and one minute. Otherwise the start is refused, and you have to top up first.
- **While a session runs**, the balance can go below zero. Top up before you start the next one.

### Top up your balance

![The top-up card with card reader and amount](../../_media/app/en/billing-top-up.webp)

1. Click **Billing** in the sidebar.
2. Choose the card reader you are standing at, and the amount.
3. Click **Topup**. The amount appears on the card reader.
4. Pay there with your bank card. It can take up to a minute until the money is on your balance.

A top-up that nobody finishes at the card reader is marked **Failed** after about a day. If SumUp reports the payment later, the money is still added to your balance.

You can also [top up at an Attractap reader](attractap/using-the-reader.md#top-up-your-balance). If the page says **Top-up unavailable**, no card reader is set up; ask an administrator.

## For administrators

| You want to                                   | Where                                                    |
| --------------------------------------------- | -------------------------------------------------------- |
| Set what a machine costs                      | [Prices of a machine](billing/configuration.md)          |
| Add cash to somebody's balance, or correct it | [Change a balance by hand](#change-a-balance-by-hand)    |
| Give somebody a discount                      | [Discounts and free use](#discounts-and-free-use)        |
| Refund a session or a top-up                  | [Refund](billing/transactions.md#refund-a-transaction)   |
| Accept card payments                          | [Card payments with SumUp](#card-payments-with-sumup)    |
| Get a list of all payments                    | [Export](billing/transactions.md#all-payments-as-a-list) |

Except for prices and the list, you do this under **Billing → Administration**. Choose the person at the top first.

![The billing administration with a person chosen](../../_media/app/en/billing-administration.webp)

### Change a balance by hand

1. Open **Billing → Administration** and choose the person.
2. Under **Manual Transactions**, enter the **Amount**. A minus deducts money.
3. Click **Create Transaction**.

You cannot deduct more than the person has.

### Discounts and free use

The **Billing Factor** says how many percent of the price a person pays: 100 is the full price, 50 is half, 0 is free. Change it and click **Update**. It counts from the next session on.

### Card payments with SumUp

You need a SumUp account and a SumUp card reader.

1. Open **Billing → Administration** and click **SumUp**.
2. Under **Credentials**, paste the **API Key** from the SumUp console and click **Save**.
3. Under **Configuration**, choose the **Currency** and click **Save**.
4. Click **Pair Reader**, enter the pairing code shown on the card reader, and give it a name people recognize, for example "Front desk".

> [!WARNING]
> SumUp reports back over the internet when a payment is done. Under [Settings → General](settings/overview.md#application-settings), the **Public Internet URL** must therefore be an address that starts with `https://` and can be reached from outside.

If you pay back a card payment at SumUp, the balance in Attraccess does not change. Also [refund the top-up in Attraccess](billing/transactions.md#refund-a-transaction), with the same amount. Until then the person keeps the credit.

## Required Permission

| Permission         | What it allows                                                               |
| ------------------ | ---------------------------------------------------------------------------- |
| none               | See your own balance and transactions, top up                                |
| **Manage Billing** | See and change prices, balances, discounts, refunds and SumUp                |
| **Read Billing**   | Together with **Export Resource Reports**: export the payments of all people |

The role **Billing Manager** has both. See [Permissions](user-management/permissions.md).

## See Also

- [Prices of a machine](billing/configuration.md)
- [Transactions](billing/transactions.md)
- [Usage Tracking](resources/usage-tracking.md)
