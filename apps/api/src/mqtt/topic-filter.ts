/** Whether a topic passes an MQTT topic filter with `+` (one level) and `#` (this level and all below it). */
export function matchesTopicFilter(filter: string, topic: string): boolean {
  if (filter === topic) return true;
  const [wanted, given] = [filter.split('/'), topic.split('/')];
  // Brokers keep their own topics (`$SYS/…`) out of filters that start with a wildcard.
  if (topic.startsWith('$') && (wanted[0] === '+' || wanted[0] === '#')) return false;
  for (const [level, part] of wanted.entries()) {
    if (part === '#') return level === wanted.length - 1;
    if (level >= given.length || (part !== '+' && part !== given[level])) return false;
  }
  return wanted.length === given.length;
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
