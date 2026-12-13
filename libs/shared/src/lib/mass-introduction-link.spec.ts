import { massIntroductionPath } from './mass-introduction-link';

describe('massIntroductionPath', () => {
  it('points at the resource, or at the overview for a group', () => {
    expect(massIntroductionPath(7, 'pub-1')).toBe('/resources/7?massIntroduction=pub-1');
    expect(massIntroductionPath(null, 'a/b')).toBe('/resources?massIntroduction=a%2Fb');
  });
});
