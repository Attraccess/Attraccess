# CSV Export

<!-- llms-description: Download usage, hours and payments as a CSV file: choose period and columns, save templates, and what the figures mean. -->

Do you need the numbers outside Attraccess, for example for an invoice, a funding report or your yearly statistics? Download your usage and billing data as a CSV file and open it in Excel, LibreOffice or your accounting software. You choose the period and the columns.

![The CSV Export page with the choice of the period and the export types](../../_media/app/en/resources-csv-export.webp)

## Exporting Data

1. Open **Statistics** and click **CSV export** at the top of the page.
2. Choose the period, for example **Last month**, or **Custom**.
3. Click **Configure & Export** on the export you need.
4. Check the preview. If you like, change the [columns](#choosing-columns) or pick a [template](#templates).
5. Click **Download CSV**.

| Export                     | Contains                                                   | Permission                                                                                |
| -------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **Resource Usage**         | One row per session: who, when, how long, notes            | **Export Resource Reports**                                                               |
| **Resource Hours Summary** | One row per machine: sessions, person hours, machine hours | **Export Resource Reports**                                                               |
| **Billing Transactions**   | One row per payment, charge or refund                      | **Export Resource Reports** and **Read Billing**, plus the billing module in your license |

Rows of deleted accounts stay in the usage and billing files with a placeholder name such as `deleted-user-12-…`, and deleted machines keep their name.

> [!WARNING]
> The files can contain names, email addresses and notes. Treat them as personal data.

## Choosing Columns

![The column settings of an export: field, header and buttons to move or remove a column](../../_media/app/en/resources-csv-columns.webp)

- **Add field column** adds data, for example the user's email address.
- **Add constant column** writes the same value into every row, for example a cost center.
- **Header** is the title of the column in the file. Leave it empty to use the standard title.
- The arrows move a column, the bin removes it.

### Group by User and Resource

With this option, **Resource Usage** contains one row per person and machine instead of one row per session. The times are added up, and **Sessions** shows how many there were. Columns that belong to a single session, such as notes, stay empty.

## Templates

A template saves your columns, so the next export takes only a few clicks.

- **Save as new template** saves the current columns under a name.
- **Active template** loads a template. **Save changes** overwrites it, **Delete template** removes it.

> [!NOTE]
> Everybody who may use the export shares the templates. Changes and deletions affect everybody.

A template can contain a field that no row has at the moment. It is marked **Not available in current data** and stays empty in the file.

## What the Figures Mean

[Machine hours and person hours](resources/usage-tracking.md#machine-hours-and-person-hours) explains the difference between the two.

> [!WARNING]
> The totals of the two resource exports are not the same, because they treat the period differently:
>
> - **Resource Usage** contains every session that **starts** in the period, with its full length.
> - **Resource Hours Summary** counts only the time **inside** the period.
>
> Example: a session from 23:00 on 31 March to 02:00 on 1 April counts 3 hours in the usage export for March, but only 1 hour in the summary.

### Resource Usage

Besides names, times and notes, you can add these fields:

| Field                                 | Meaning                                                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **User Email**, **User External ID**  | Email address, and the ID from your sign-in provider                                                        |
| **Supervisor Name**                   | Who [supervised](resources/introductions.md#supervision-mode) the session                                   |
| **Operating Duration (ms, session)**  | How long the machine was really running, in milliseconds                                                    |
| **Continued from Session ID (split)** | The earlier part of a session that was [split between projects](resources/usage-tracking.md#split-from-now) |
| **Resource metadata: …**              | Your own [metadata](resources/creating-resources.md#changing-the-settings) of the machine                   |

### Resource Hours Summary

Every machine with at least one session or recorded running time in the period gets a row, also if it was deleted since.

| Field                                 | Meaning                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------ |
| **Sessions**                          | Number of sessions. A split session counts once                                      |
| **Person Hours**                      | All sessions added up                                                                |
| **Machine Hours with a Session**      | Time in which at least one session was running                                       |
| **Machine Running Time (Hours)**      | Time the machine was really running. Empty if no flow reports it                     |
| **Running Outside a Session (Hours)** | The part of it without a session. You can add this column                            |
| **Operating Data Status**             | **Provisional** if the period is not over yet, **Unavailable** without running times |

### Billing Transactions

The file contains amount, person, who triggered the transaction, status, the machine and the items. **Refund of** and **Correction of** show the ID of the original transaction. More about this under [Billing transactions](billing/transactions.md).

## Opening the File

The columns are separated by semicolons. Excel, LibreOffice Calc and Google Sheets open the file directly.

> [!WARNING]
> Notes and names are typed in by users. A spreadsheet could read such a text as a formula. Do not allow external content or macros when you open the file.

## See Also

- [Usage tracking](resources/usage-tracking.md)
- [Billing](billing/overview.md)
