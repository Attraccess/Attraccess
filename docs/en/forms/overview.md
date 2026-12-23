# Forms

<!-- llms-description: Forms ask people for information or a confirmation when they start or end a session, for one machine, a group or all machines. -->

With forms you ask people something at the right moment: a safety check before they start, the amount of material when they finish, a photo when something is broken.

![A form that appears before the session starts, with a list, a switch and a number](../../_media/app/en/forms-fill-in.webp)

You set up a form once and choose where it applies. [Creating Forms](forms/creating-forms.md) shows how.

## Where a Form Applies

```mermaid
flowchart TD
  accTitle: Global, group and resource forms
  G[Global form] --> L[Laser]
  G --> P1[Printer 1]
  G --> P2[Printer 2]
  Q[Group form: 3D printers] --> P1
  Q --> P2
  R[Resource form: laser] --> L
```

| Scope        | The form applies to                                                              |
| ------------ | -------------------------------------------------------------------------------- |
| **Resource** | One resource                                                                     |
| **Group**    | All resources in a [group](resources/resource-groups.md), also those added later |
| **Global**   | All resources                                                                    |

If several forms apply, people fill them in one after the other: global forms first, then group forms, then the machine's own. The same form is never asked twice.

Doors do not show forms.

## When a Form Is Asked

| Moment                             | Example                                                                                                                 |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Session start**                  | "Are you wearing safety goggles?"                                                                                       |
| **Takeover**                       | "In what condition did you find the machine?"                                                                           |
| **Session end**                    | "How much material did you use?"                                                                                        |
| **Project switch (split)**         | Somebody [splits their session](resources/usage-tracking.md#changing-the-project-of-a-running-session) between projects |
| **Project change (whole session)** | Somebody moves the whole session to another project                                                                     |

A form without any of these moments never appears. When a session [ends by itself](resources/usage-tracking.md#automatic-stop-and-extending-a-session), the form for the end is skipped.

You can switch a form off or change its moments [for a single machine](forms/creating-forms.md#exceptions-for-one-machine).

## Field Types

| Type              | Good for                                                                       |
| ----------------- | ------------------------------------------------------------------------------ |
| **Text**          | Short notes or longer descriptions                                             |
| **Number**        | Weight, length, quantity                                                       |
| **Yes / No**      | Confirmations. If the field is required, people can only continue with **Yes** |
| **Single choice** | One entry from a list, for example the material                                |
| **Image**         | Photos, for example of damage                                                  |

## Answers

The answers belong to the session. You see them in the [usage history](resources/usage-tracking.md#usage-history) of the machine and, for all machines together, on the **Submissions** tab of the form. If you change the form later, old answers stay as they were.

[Flows](flows/overview.md) can use the answers too, for example to charge for the material.

## On Attractap Readers

Touch readers show the same forms. For photos, the reader shows a QR code, and people take the picture with their phone. Readers with older firmware cannot do this; a form with a required photo must then be filled in in the web app.

## See Also

- [Creating Forms](forms/creating-forms.md)
- [Usage tracking](resources/usage-tracking.md)
