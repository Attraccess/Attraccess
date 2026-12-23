# Documentation

<!-- llms-description: How to attach documentation to a resource so users can operate it safely, including documentation types and viewing them. -->

Each resource in Attraccess can have documentation attached to help users understand how to operate it safely and correctly.

## Documentation Types

There are two ways to add documentation to a resource:

| Type         | Description                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Markdown** | Write documentation directly in Attraccess using the built-in Markdown editor. Supports headings, lists, images, and formatted text. |
| **URL**      | Link to an external documentation source (e.g. a manufacturer's manual, a wiki page, or a shared document).                          |

## Adding Documentation

You need the **Manage Resources** permission to add or edit documentation.

1. Open the [detail page](resources/resource-details.md) of the resource
2. Click **Documentation** in the action bar
3. Choose the documentation type:

### Markdown Documentation

1. Select **Markdown** as the type
2. Use the built-in editor to write your documentation
3. Click **Save**

<!-- TODO: Screenshot of Markdown editor -->

> [!TIP]
> The Markdown editor supports common formatting like headings, bold text, lists, links, and images. You can use it to write operating instructions, safety guidelines, or maintenance procedures.

### URL Documentation

1. Select **URL** as the type
2. Enter the full URL to the external documentation. It must start with `http://` or `https://`; internal addresses such as `http://wiki/manual` work too. If Attraccess itself runs over HTTPS, use an `https://` address: browsers do not show `http://` pages inside an HTTPS page
3. Click **Save**

<!-- TODO: Screenshot of URL documentation form -->

> [!NOTE]
> When using URL documentation, users will be directed to the external link when they view the resource documentation. Make sure the URL is accessible to all users who need it.

## Viewing Documentation

Any user can view the documentation of a resource by opening its [detail page](resources/resource-details.md) and clicking **Documentation** in the action bar.

### At an Attractap Touch reader

Touch readers with firmware 2.22.0 or later offer the documentation in the details of a resource, see [Read the documentation](attractap/using-the-reader.md#read-the-documentation). A few things make a Markdown text work well on the small screen:

- **Headings** become chapters. Start with the safety notes.
- **Pictures** (JPEG, PNG, WebP) are fetched by your server and scaled down, up to 8 MB and 40 megapixels each. The server fetches them only from public internet addresses; a picture on your internal network, an SVG or an animation shows up as its description, so always write one.
- **Tables** with up to four columns stay tables; wider ones are shown row by row.
- About **60 KB** of text are shown. After that, the reader offers the rest on the phone.
- **URL** documentation is offered as a QR code; the reader shows no web pages or PDFs.

The QR codes need the **Application URL** from the [settings](settings/overview.md).

## See Also

- [Detail Page](resources/resource-details.md)
- [Creating Resources](resources/creating-resources.md)
- [Introductions](resources/introductions.md)
