# Creating Forms

<!-- llms-description: How to create, change and delete a form, set up its fields, make exceptions for one machine and read the answers. -->

A form asks people the right questions at the start or end of a session. That way a safety check isn't forgotten, and you learn how much material was used. Ask as little as possible: [our advice](best-practices/machines.md#forms).

You need the **Update Resources** permission.

![The form editor with the moments, the scope and a live preview of the fields](../../_media/app/en/forms-editor.webp)

## Creating a New Form

1. Open **Devices** → **Forms** in the sidebar.
2. Click **New form**.
3. Enter a **Form name**. People see it above the questions.
4. Under **Defaults: when this form is required**, turn on the moments at which it should appear.
5. Under **Scope**, choose [where the form applies](forms/overview.md#where-a-form-applies).
6. Click **Add field** for every question and check the **Live preview**.
7. Click **Save form**.

You can also start on a machine: **Settings** → **Forms** → **New form**. The form then applies to this machine.

## Setting Up Fields

Every field has a **Label** (your question), a **Type** and, if you like, a **Description** that helps people answer. With **Required**, people cannot continue without an answer. Drag a field by its handle to move it.

| Type              | Settings                                                                              |
| ----------------- | ------------------------------------------------------------------------------------- |
| **Text**          | **Placeholder text**, and **Allow multiline input** for longer answers                |
| **Number**        | **Minimum value**, **Maximum value** and **Step size**                                |
| **Yes / No**      | None. The label stands next to the switch, for example "I have read the safety rules" |
| **Single choice** | **Add option** for every entry in the list                                            |
| **Image**         | **Max. images**, from 1 to 10                                                         |

A number below the **Minimum value** or above the **Maximum value** is not accepted, neither in the web app nor on a reader. The web app and readers with firmware 2.32.0 or newer tell the person which numbers are allowed, for example "Enter a number from 1 to 10". The two values themselves are allowed. The **Step size** is only a help for typing.

> [!TIP]
> Do people have to confirm something? Use a **Yes / No** field and make it **Required**. They can only continue when they answer **Yes**.

## Photos

In the web app, people tap **Take photo** or **Upload**. On a Touch reader, they scan a QR code and take the photo with their phone, without signing in. The code works for up to 15 minutes, and only while the form is open on the reader.

> [!WARNING]
> Photos can show people. Only the person who sent the photo and people with **Update Resources** can see it. Attraccess removes hidden data such as the place where the photo was taken, but not what is in the picture.

- The phone needs to reach the **Application URL** from your [settings](settings/overview.md).
- Photos need space on your server and belong in your [backup](installation/backup-restore.md). They are kept as long as the answers.

## Changing a Form

Open **Devices** → **Forms** and click the form. Your changes apply everywhere the form is used, also on the readers. Answers already given do not change.

![The list of forms with their scope and the number of machines](../../_media/app/en/forms-list.webp)

- **Another scope:** you can change the scope at any time, for example from one machine to a group. The answers are kept. [Exceptions](#exceptions-for-one-machine) for machines that no longer belong to it are removed.
- **Deleting a field:** **Delete field** removes it without asking. It is final when you click **Save form**. Old answers are kept.

## Exceptions for One Machine

A machine can use a form differently from the others:

1. Open the machine, then **Settings** → **Forms**.
2. Use the switch to turn the form off for this machine.
3. Or choose for each moment: **Inherit** (as set in the form), **Required** or **Not required**.

![The forms of a machine with a switch and a choice for every moment](../../_media/app/en/forms-resource.webp)

## Reading the Answers

Open the form and its **Submissions** tab. Click a row to see the answers and photos. **Previous** and **Next** lead through the list, and a filter shows only one resource.

## Deleting a Form

1. Open the form.
2. Open the **⋮** menu and choose **Delete**.
3. Confirm.

The form no longer applies to any machine. The answers are kept and stay visible in the usage history.

> [!NOTE]
> Deleting a [group](resources/resource-groups.md) also deletes the forms of this group. Their answers are kept, too.

## See Also

- [What forms can do](forms/overview.md)
- [Using answers in flows](flows/overview.md)
