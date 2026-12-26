// Every way a template or an If can reach the result of an earlier step has to be seen: one that is missed would read
// something else after a device was replaced.
import { dataReadsOf } from './data-reads';

const whole = { name: null, field: null };
const result = { name: 'press', field: null };
const data = { name: 'press', field: 'data' };

describe('what a template reads', () => {
  it.each([
    ['{{press.data.payload}}', [data]],
    ['{{{press.data}}}', [data]],
    ['{{press.[data].payload}}', [data]],
    ['{{[press].data.payload}}', [data]],
    ['{{press/data/payload}}', [data]],
    ['{{this.press.data}} {{./press.data}} {{@root.press.data}}', [data, data, data]],
    ['{{lookup press "data"}}', [data]],
    ['{{#with press}}{{event}}{{/with}}', [result, { name: 'event', field: null }]],
    ['{{#each variables.list}}{{../press.data}}{{this}}{{@index}}{{/each}}', [data]],
    ['{{json press}}', [result]],
    ['{{json this}}', [whole]],
    ['{{json @root}}', [whole]],
    ['{{json .}}', [whole]],
    ['{{#each this}}x{{/each}}', [whole]],
    ['{{#each variables.list}}{{json this}}{{else}}{{json this}}{{/each}}', [whole]],
    ['{{#each variables.list}}{{#if x}}a{{else}}{{json this}}{{/if}}{{/each}}', []],
    ['{{#each variables.list}}a{{/each}}{{json this}}', [whole]],
    ['{{render "{{press.data}}"}}', [data]],
    ['{{#if press.data}}press.data{{/if}}', [data]],
    ['press.data and {{! press.data }}', []],
    ['{{mapValue variables.x "press.data"}}', []],
  ])('%s', (text, expected) => {
    const reads = dataReadsOf('output.log', { text });
    for (const read of expected) expect(reads).toContainEqual(read);
    const ofPress = (all: object[]) => all.filter((read) => 'name' in read && (read.name === 'press' || !read.name));
    expect(ofPress(reads)).toEqual(ofPress(expected));
  });

  it('looks into every setting', () => {
    expect(dataReadsOf('x', { headers: { a: ['{{press.event}}'] } })).toEqual([{ name: 'press', field: 'event' }]);
    expect(dataReadsOf('x', null)).toEqual([]);
  });
});

describe('what an If compares', () => {
  it('is a path, in brackets or not', () => {
    const paths = (more: object) => dataReadsOf('processing.if', more);
    expect(paths({ path: 'press["data"].payload' })).toEqual([data]);
    expect(paths({ path: 'press.data', comparisonValue: 'press.event', comparisonValueIsPath: true })).toEqual([
      data,
      { name: 'press', field: 'event' },
    ]);
    expect(paths({ path: 'x', comparisonValue: 'press.event' })).toEqual([{ name: 'x', field: null }]);
    expect(dataReadsOf('output.log', { path: 'press.data' })).toEqual([]);
  });
});
