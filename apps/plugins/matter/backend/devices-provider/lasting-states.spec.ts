import { PROFILE_CATALOGUE } from '../../shared/profiles';
import { lastingStates } from './lasting-states';

const commands = PROFILE_CATALOGUE.flatMap((profile) => profile.commands.map(({ id }) => `${profile.key}.${id}`));
const lasting = commands.filter((key) => lastingStates(key).sets);

describe('what Attraccess may tell a Matter device again after an interruption', () => {
  it('is on and off, the level, the color and the fan, and nothing that moves, opens, unlocks or toggles', () => {
    expect([...lasting].sort()).toEqual([
      'colorLight.moveToColor',
      'colorLight.moveToColorTemperature',
      'colorLight.moveToHueAndSaturation',
      'dimmable.moveToLevelWithOnOff',
      'fan.setMode',
      'fan.setSpeed',
      'onOff.off',
      'onOff.on',
    ]);
    const others = commands.filter((key) => !lasting.includes(key));
    expect(others).toEqual(expect.arrayContaining(['onOff.toggle']));
    expect(others.filter((key) => /lock|cover|valve|identify/i.test(key)).length).toBeGreaterThan(3);
  });
});
