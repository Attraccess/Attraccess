// Renders docs markdown to static HTML for scripts/docs/build-docs-site.mjs. Docsify renders the same page again in the
// browser, so this only has to carry the content, links and heading ids, not Docsify's plugins.
import path from 'node:path';
import { Marked } from 'marked';

const CALLOUTS = {
  en: { NOTE: 'Note', TIP: 'Tip', WARNING: 'Warning', IMPORTANT: 'Important', ATTENTION: 'Attention' },
  de: { NOTE: 'Hinweis', TIP: 'Tipp', WARNING: 'Warnung', IMPORTANT: 'Wichtig', ATTENTION: 'Achtung' },
};

export const escapeHtml = (text) =>
  String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** "/en/flows/overview.md#x" -> "/en/flows/overview#x", "/en/home.md" -> "/en/"; anything else stays. */
export function staticHref(href) {
  const match = /^(\/(?:de|en)\/)([^#?]*)\.md([#?].*)?$/.exec(href);
  if (!match) return href;
  return match[1] + (match[2] === 'home' ? '' : match[2]) + (match[3] ?? '');
}

/**
 * `page` is the path within the language, needed for pictures (relative to the page's folder). `nextId` and
 * `parseHeading` come from docs-markdown.mjs and give headings the ids Docsify uses.
 */
export function renderMarkdown(markdown, { language, page, nextId, parseHeading }) {
  const folder = path.posix.join('/', language, path.posix.dirname(page));
  const labels = CALLOUTS[language];
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth, text }) {
        if (!nextId) return false;
        const { source } = parseHeading(text);
        const content = source === text ? this.parser.parseInline(tokens) : marked.parseInline(source.trim());
        return `<h${depth} id="${escapeHtml(nextId(text))}">${content}</h${depth}>\n`;
      },
      link({ href, tokens }) {
        return `<a href="${escapeHtml(staticHref(href))}">${this.parser.parseInline(tokens)}</a>`;
      },
      image({ href, text }) {
        const src = /^([a-z][a-z0-9+.-]*:|\/)/i.test(href) ? href : path.posix.join(folder, href);
        return `<img src="${escapeHtml(src)}" alt="${escapeHtml(text)}" loading="lazy" />`;
      },
    },
  });
  const callouts = markdown.replace(
    /^([ \t]*>[ \t]*)\[!(NOTE|TIP|WARNING|IMPORTANT|ATTENTION)\][ \t]*$/gm,
    (_, quote, kind) => `${quote}**${labels[kind]}**\n${quote}`,
  );
  return marked.parse(callouts).replace(/<table>[\s\S]*?<\/table>/g, '<div class="table-scroll">$&</div>');
}
