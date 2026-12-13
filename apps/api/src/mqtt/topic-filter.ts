const SHARED = '$share/';

/** Whether a topic passes an MQTT topic filter with `+` (one level) and `#` (this level and all below it). */
export function matchesTopicFilter(filter: string, topic: string): boolean {
  return filter === topic || (hasWildcards(filter) && levelsMatch(filter.split('/'), topic.split('/')));
}

/** The same for a filter and a topic that are split into their levels already. */
export function levelsMatch(wanted: readonly string[], given: readonly string[]): boolean {
  // Brokers keep their own topics (`$SYS/…`) out of filters that start with a wildcard.
  if (given[0].startsWith('$') && (wanted[0] === '+' || wanted[0] === '#')) return false;
  for (let level = 0; level < wanted.length; level += 1) {
    const part = wanted[level];
    if (part === '#') return level === wanted.length - 1;
    if (level >= given.length || (part !== '+' && part !== given[level])) return false;
  }
  return wanted.length === given.length;
}

export const hasWildcards = (filter: string): boolean => /[+#]/.test(filter);

/**
 * Whether another filter passes every topic a filter does. Not for shared subscriptions (`$share/…`): the broker spreads
 * their messages over several clients.
 */
export function coversTopicFilter(cover: string, filter: string): boolean {
  if (cover === filter || !hasWildcards(cover) || cover.startsWith(SHARED) || filter.startsWith(SHARED)) return false;
  const [wanted, given] = [cover.split('/'), filter.split('/')];
  // `#` of the filter needs a `#` there, `+` a wildcard; as names of a level only these pass.
  const depth = given.indexOf('#');
  if (depth >= 0 && !wanted.slice(0, depth + 1).includes('#')) return false;
  return levelsMatch(wanted, given);
}

/** A filter a broker accepts: `+` and `#` only as whole levels, `#` only as the last one. */
export function isTopicFilter(filter: string): boolean {
  if (filter === '' || filter.includes('\0')) return false;
  const levels = filter.split('/');
  return levels.every((level, index) => {
    if (level === '+') return true;
    if (level === '#') return index === levels.length - 1;
    return !/[+#]/.test(level);
  });
}

/** A topic a message can be sent to: no wildcards. */
export const isPublishTopic = (topic: string): boolean => topic !== '' && !/[+#\0]/.test(topic);
