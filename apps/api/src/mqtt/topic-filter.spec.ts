import { coversTopicFilter, isPublishTopic, isTopicFilter, matchesTopicFilter } from './topic-filter';

describe('topic filters', () => {
  it.each([
    ['a/b', 'a/b', true],
    ['a/b', 'a/c', false],
    ['a/b', 'a/b/c', false],
    ['a/b/c', 'a/b', false],
    ['a/+/c', 'a/b/c', true],
    ['a/+/c', 'a//c', true],
    ['a/+', 'a/b/c', false],
    ['a/+', 'a', false],
    ['a/#', 'a/b/c', true],
    ['a/#', 'a', true],
    ['a/#', 'ab', false],
    ['#', 'a/b', true],
    ['+/+', 'a/b', true],
    ['#', '$SYS/uptime', false],
    ['$SYS/#', '$SYS/uptime', true],
    ['a.b/+', 'axb/c', false],
  ])('%s and %s: %s', (filter, topic, matches) => {
    expect(matchesTopicFilter(filter, topic)).toBe(matches);
  });

  it.each([
    ['a/#', 'a/b', true],
    ['a/#', 'a', true],
    ['a/#', 'a/+/#', true],
    ['a/#', 'a/b/#', true],
    ['a/b/#', 'a/#', false],
    ['a/+', 'a/b', true],
    ['a/+', 'a/#', false],
    ['a/+', 'a/b/c', false],
    ['a/+', 'a', false],
    ['+/b', 'a/b', true],
    ['+/b', 'a/+', false],
    ['plug/+/state', 'plug/a/+', false],
    ['+/+', '+/b', true],
    ['#', 'a/b', true],
    ['#', '+/#', true],
    ['+/#', '#', false],
    ['#', '$SYS/uptime', false],
    ['+/uptime', '$SYS/uptime', false],
    ['$SYS/#', '$SYS/uptime', true],
    ['#', '$share/group/a', false],
    ['$share/group/#', '$share/group/a', false],
    ['$share/+/a', '$share/group/a', false],
    ['a/b', 'a/b', false],
    ['a/#', 'a/#', false],
  ])('%s covers %s: %s', (cover, filter, covers) => {
    expect(coversTopicFilter(cover, filter)).toBe(covers);
  });

  it('accepts wildcards only as whole levels', () => {
    for (const filter of ['a/b', '#', '+/a/#', 'a/+/b']) expect(isTopicFilter(filter)).toBe(true);
    for (const filter of ['', 'a/#/b', 'a+/b', 'a#']) expect(isTopicFilter(filter)).toBe(false);
  });

  it('sends only to topics without wildcards', () => {
    expect(isPublishTopic('a/b')).toBe(true);
    for (const topic of ['', 'a/+', 'a/#']) expect(isPublishTopic(topic)).toBe(false);
  });
});
