// Walks the tags of the XML that 3MF files hold. No entities beyond the five predefined ones are resolved, so there is
// nothing to expand.
export interface Tag {
  name: string;
  attributes: Record<string, string>;
  closing: boolean;
  selfClosing: boolean;
}

const TAG = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function* tags(xml: string): Generator<Tag> {
  const text = xml.replace(/<!--[\s\S]*?-->/g, '');
  for (const match of text.matchAll(TAG)) {
    const attributes: Record<string, string> = {};
    for (const [, key, double, single] of match[3].matchAll(ATTRIBUTE))
      attributes[key] = (double ?? single).replace(/&(lt|gt|amp|quot|apos);/g, (_, entity) => ENTITIES[entity]);
    yield { name: match[2], attributes, closing: match[1] === '/', selfClosing: match[4] === '/' };
  }
}
