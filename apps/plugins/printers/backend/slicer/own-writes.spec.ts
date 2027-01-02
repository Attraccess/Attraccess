// An editor telling its own writes from somebody else's, after requests that got no answer.
import { isOwnWrite, uploadStamp } from '../../shared/slicer/revision';

it('takes what it saw and what it saved itself as its own', () => {
  expect(isOwnWrite('a', 'a', [], [])).toBe(true);
  expect(isOwnWrite(null, null, [], [])).toBe(true);
  expect(isOwnWrite('s1', 'a', ['s1'], [])).toBe(true);
  expect(isOwnWrite('other', 'a', ['s1'], [])).toBe(false);
  expect(isOwnWrite(null, 'a', ['s1'], [])).toBe(false);
});

it('follows its own uploads back to what they were added to', () => {
  const first = uploadStamp('u1', 'a', 'a');
  const second = uploadStamp('u2', first, 'a');
  expect(isOwnWrite(first, 'a', [], ['u1'])).toBe(true);
  expect(isOwnWrite(second, 'a', [], ['u1', 'u2'])).toBe(true);
  expect(isOwnWrite(second, 'a', [], ['u2'])).toBe(false);
  expect(isOwnWrite(uploadStamp('u1', 's1', 'a'), 'a', ['s1'], ['u1'])).toBe(true);
  expect(isOwnWrite(uploadStamp('u1', 'other', 'a'), 'a', [], ['u1'])).toBe(false);
  expect(isOwnWrite(uploadStamp('u1', null, 'a'), null, [], ['u1'])).toBe(true);
  expect(isOwnWrite(uploadStamp('u1', null, 'a'), 'a', [], ['u1'])).toBe(false);
});
