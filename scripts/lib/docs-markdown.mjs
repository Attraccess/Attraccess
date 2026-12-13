// Reads docs/<lang>/ markdown the way the docs site (docsify 4.13.1) does. Shared by the link test and the
// static site build, so both agree on heading ids.

/** Lines outside fenced code blocks, with their 1-based numbers. A fence closes only with its own bare marker. */
export function proseLines(text) {
  let fence = null;
  const lines = [];
  text.split('\n').forEach((line, index) => {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      const bare = /^\s*(`{3,}|~{3,})\s*$/.test(line);
      if (bare && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
    } else if (marker) {
      fence = marker;
    } else {
      lines.push({ line, number: index + 1 });
    }
  });
  return lines;
}

const escapeHtml = (text) =>
  text
    .replace(/&(?!#?\w+;)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Rough marked inline rendering of a heading: escaped text, markup turned into tags. */
export function headingHtml(heading) {
  const parts = heading.split(/(`[^`]*`)/);
  return parts
    .map((part) => {
      if (/^`[^`]*`$/.test(part)) return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      return escapeHtml(part.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'))
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|\W)__(.+?)__(?!\w)/g, '$1<strong>$2</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/(^|\W)_(.+?)_(?!\w)/g, '$1<em>$2</em>');
    })
    .join('');
}

/** docsify 4.13.1 slugify: lowercases A-Z only, strips tags and ASCII punctuation, "_" before a leading digit. */
export function slugify(html) {
  let text = html.trim().replace(/[A-Z]+/g, (s) => s.toLowerCase());
  // Strip tags until nothing changes, so a removal can never assemble a new tag.
  for (let previous = ''; previous !== text;) {
    previous = text;
    text = text.replace(/<[^>]+>/g, '');
  }
  return text
    .replace(/[\u2000-\u206F\u2E00-\u2E7F\\'!"#$%&()*+,./:;<=>?@[\]^`{|}~]/g, '')
    .replace(/\s/g, '-')
    .replace(/-+/g, '-')
    .replace(/^(\d)/, '_$1');
}

/** A heading without docsify's `:id=` and `docsify-ignore` markers, and the explicit id if it has one. */
export function parseHeading(heading) {
  return {
    explicitId: heading.match(/:id=([\w%-]+)/)?.[1],
    source: heading
      .replace(/:id=[\w%-]+/, '')
      .replace(/<!-- \{docsify-ignore(-all)?\} -->|\{docsify-ignore(-all)?\}/g, ''),
  };
}

/** Returns a function that gives every heading of one page its id; repeated slugs get "-1", "-2", … like docsify. */
export function createHeadingIds() {
  const counts = new Map();
  return (heading) => {
    const { explicitId, source } = parseHeading(heading);
    const slug = slugify(explicitId ?? headingHtml(source));
    const count = counts.has(slug) ? counts.get(slug) + 1 : 0;
    counts.set(slug, count);
    return count ? `${slug}-${count}` : slug;
  };
}

/** Heading ids of one page in order. */
export function headingIds(text) {
  const nextId = createHeadingIds();
  return proseLines(text)
    .map(({ line }) => line.match(/^#{1,6}\s+(.*?)\s*#*\s*$/)?.[1])
    .filter((heading) => heading !== undefined)
    .map(nextId);
}
