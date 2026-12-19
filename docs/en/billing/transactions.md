# Billing Transactions

<!-- llms-description: How to view, filter and inspect credit transactions in the billing dashboard and which permission is required. -->

The Billing dashboard shows all credit transactions across the system. Use it to track charges, monitor resource usage costs and review individual user activity.

## Viewing Transactions

1. Click **Billing** in the sidebar
2. The transaction list is displayed in chronological order (newest first)

<!-- TODO: Screenshot of billing transactions dashboard -->

## Transaction Details

Each transaction contains the following information:

| Field         | Description                   |
| ------------- | ----------------------------- |
| **User**      | The user who was charged      |
| **Resource**  | The resource that was used    |
| **Credits**   | Number of credits charged     |
| **Timestamp** | When the transaction occurred |

For new usage sessions, completed duration charges retain the measured duration, rounded minutes and the rate saved at session start. Changing prices, billing factors or operating history later does not recalculate completed transactions.

A session without any charge (no Credits per Usage, no Credits per Minute or per Operating Minute, and no priced item) creates no transaction: its pending entry disappears when the session ends. A session whose charges add up to 0 credits (for example a negative billing item from a flow against the Credits per Usage) or whose charge a billing factor reduces to 0 credits still gets a transaction, and so does a session whose priced meter reading is still pending when it ends, because the later meter charge is booked against it. When upgrading to the version with this behaviour, existing 0-credit usage transactions without any priced item are removed once; transactions with a refund or correction are kept.

For nonzero totals, the default email receipt shows separate session and operating-duration calculations and the saved billing factor. A zero-total transaction does not send a billing email. Customized email templates are preserved when the default receipt is upgraded; administrators can reset the template to its default to adopt the updated layout. Historical transactions are not rewritten.

### Shared sessions

On a machine with parallel sessions, meter and running-time lines of a shared session show the person's share against the total (for example "0.8 — your share of 2.4") and their credits with a **Shared** marker. A shared running-time line shows no rate ("—"). A breakdown lists each segment the person was in: time range, number of people, the segment's total quantity and credits, and the person's share. It appears in the transaction details, the session receipt email and the live session billing view. If a meter reading failed when someone stopped, their meter line says "Pending: your share is charged separately once the meter can be read again." until the merged segment closes; the share is then charged as a correction transaction on the original charge, without an email. See [Meters on shared machines](flows/energy-metering.md#meters-on-shared-machines).

## Filtering Transactions

You can filter the transaction list to find specific entries:

- Filter by **user** to see a specific person's charges
- Filter by **resource** to see how much a resource has been used
- Filter by **date range** to review a specific time period

> [!TIP]
> Use the transaction list to verify that billing is configured correctly for your resources. Start a test session and check whether the expected credits were charged.

## Required Permission

Viewing all transactions requires the **Manage Billing** permission. Regular users can view their own transaction history on their account page.

## See Also

- [Billing Overview](billing/overview.md) -- How billing works
- [Billing Configuration](billing/configuration.md) -- Set up billing for resources
- [Usage Tracking](resources/usage-tracking.md) -- Session tracking
- [Permissions](user-management/permissions.md) -- System permissions
