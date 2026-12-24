# Writing the docs

How the pages in `docs/en` and `docs/de` are written. Both languages always change together and say the same.

## Who reads them

| Area                                                                 | Reader                                     | Style                                                      |
| -------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------- |
| User guide, resources, projects, forms, billing, readers, plugins, … | People who use or run a workshop           | A simple manual. No code, protocols, database or API terms |
| Installation, environment variables, monitoring, SSO                 | Someone who can follow a command line      | Step by step, every command ready to copy                  |
| **For developers** in the sidebar                                    | Developers of plugins, clients, Attraccess | As technical as needed, but explained simply first         |

## How a page is built

1. One to three sentences: which problem does this solve, and for whom? Only then what it is. Never start with a permission, a menu path or a key to create.
2. If it is optional and costs something (money, effort, comfort, or it can't be undone): say **who should not use it** and what the downsides are, before the first step. This also goes for optional sections further down a page.
3. A picture: a screenshot of the page, or a diagram of how it works.
4. The most common task as numbered steps. One action per step, with the button names exactly as on screen in **bold**.
5. Everything else in order of how many people need it. Rare details and limits go to the end, under a heading of their own.

- Short sentences and everyday words. Explain a term the first time or link the [glossary](../en/faq/glossary.md).
- Say what the reader sees and does, not how it is built. Leave out what they can't notice or don't need.
- One fact lives on one page; other pages link to it.
- Advice that compares features ("which protection for which workshop") lives in [Best Practices](../en/best-practices/overview.md). The page of the feature links there.
- Say what is true now. No history ("since 2.0", "no longer"), except in the updating guide.
- Never say whether something was tested, on which hardware or by whom, and no ticket numbers or internal plans.
- German: formal **Sie**, the words of the German web app, and no word-by-word translation.

## Pictures

**Screenshots** of the web app come from a script, so they can be taken again after a change:

- Shots are listed in `scripts/docs/screenshots/shots/<area>.mjs`; `capture.mjs` in the same folder explains how to take them. They land in `docs/_media/app/<language>/<name>.webp`.
- Use one where it saves words: show the page or the dialog the step is about, and cut it to that part.
- The text next to it doesn't repeat what the picture already shows. The alt text says what is to be seen.

**Reader display pictures** (`docs/_media/attractap/<language>/<name>.webp`) are the firmware's own screens, drawn on your computer with made-up data. No reader is needed. This command takes all of them again, in both languages:

```bash
node scripts/docs/screenshots/reader.mjs
```

- With names behind it, it takes only those: `node scripts/docs/screenshots/reader.mjs manage top-up`.
- It builds the desktop reader first and needs its [prerequisites](https://github.com/Attraccess/Attraccess/tree/main/apps/attractap/desktop#readme).
- What each picture shows is in `apps/attractap/desktop/tests/docs_pictures.cpp`. A new picture is a function there and a line in its list. Machine names have to be short enough for a row of the list.
- Look at every picture before you commit it.

**Diagrams** are written in the page as a `mermaid` code block, for how something works, who does what, or which way to choose:

````md
```mermaid
flowchart LR
  accTitle: From card to running machine
  card[Hold up card] --> check{Allowed?}
  check -- Yes --> on[Machine on]
  check -- No --> off[Stays off]
```
````

- At most about nine boxes with a few plain words each. Two small diagrams are better than one big one.
- `accTitle` is what a screen reader says. Don't set colours: the docs site colours diagrams for light and dark mode.
- `flowchart LR` for up to four boxes in a row, else `flowchart TD`. `sequenceDiagram` when several parties take turns.

## Rules for links and lists

- Links to pages start at the language folder: `resources/overview.md`, not `../resources/overview.md`. Pictures are relative to the page.
- Every page in a sidebar has `<!-- llms-description: … -->` below its title, in the language of the page. After changing one, or a sidebar, run `node scripts/docs/generate-llms-txt.mjs`.
- Check with `node --test scripts/docs/*.test.mjs` and `pnpm format`.
