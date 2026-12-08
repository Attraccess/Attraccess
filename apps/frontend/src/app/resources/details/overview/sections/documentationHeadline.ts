/** What a markdown document says at a glance: the length of its first numbered list, and its first heading. */
export function documentationHeadline(markdown: string): { steps: number; heading?: string } {
  let steps = 0;
  let heading: string | undefined;
  let listEnded = false;
  for (const line of markdown.split('\n')) {
    heading ??= /^#{1,6}\s+(.+)$/.exec(line)?.[1].trim();
    if (/^\d+[.)]\s/.test(line)) {
      if (!listEnded) steps += 1;
    } else if (steps && line.trim() && !/^\s/.test(line)) {
      listEnded = true;
    }
  }
  return { steps, heading };
}
