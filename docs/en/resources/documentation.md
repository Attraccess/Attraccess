# Documentation

<!-- llms-description: How to add instructions or a link to a manual to a resource, and how to write them so they also work on a reader. -->

Printed manuals disappear, and then people guess. Give every machine its own instructions: written directly in Attraccess, or as a link to a manual you already have. People find them on the page of the machine under **Before you start** and at the Touch reader.

![The documentation editor with the type and the text of the instructions](../../_media/app/en/resources-documentation.webp)

## Adding or Changing Documentation

You need the **Update Resources** permission.

1. Open the resource.
2. In the **Settings** tile, choose **Documentation**.
3. Choose the type:
   - **Markdown** if you want to write the text here
   - **URL** if you want to link to a page or PDF
4. Enter the text or the address. **Preview** shows how your text will look.
5. Click **Save**.

## Writing Text

Markdown is plain text with a few signs for formatting:

| You type                                        | You get                      |
| ----------------------------------------------- | ---------------------------- |
| `# Safety`                                      | A heading                    |
| `**never**`                                     | **never** in bold            |
| `- Wear safety goggles`                         | An item in a list            |
| `[Manual](https://example.com/manual)`          | A link                       |
| `![Red button](https://example.com/button.jpg)` | A picture with a description |

> [!TIP]
> Start with the safety notes. People without an introduction can open them with **Read the safety rules first**.

## Linking to a Manual

- The address must start with `https://` or `http://`. If you open Attraccess with `https://`, use an `https://` address here, too. Browsers do not show `http://` pages inside it.
- Make sure that everybody who needs the page can open it.

## On the Touch Reader

People can also [read the text on an Attractap Touch reader](attractap/using-the-reader.md#read-the-documentation). It works best like this:

- **Headings** become chapters.
- **Pictures** must be JPEG, PNG or WebP with up to 8 MB and be reachable on the public internet. For all others, the reader shows only the description, so always write one.
- **Tables** should have no more than four columns.
- The reader shows about 60 KB of text and offers the rest on the phone.
- A **URL** is shown as a QR code for the phone. This needs the **Application URL** in the [settings](settings/overview.md).

## See Also

- [The page of a resource](resources/resource-details.md)
- [Introductions](resources/introductions.md)
