import type { DeviceValueDto } from '@attraccess/react-query-client';

/** The part most devices consist of. It is the device itself, so nobody is told about it. */
export const MAIN_PART = 'main';

/** The name of a value, with its part when the device has several. */
export function deviceValueName(
  { part, partName, name }: Pick<DeviceValueDto, 'part' | 'partName' | 'name'>,
  language: 'en' | 'de',
): string {
  const [partText, text] = [partName[language], name[language]];
  return part === MAIN_PART || partText === text ? text : `${partText}, ${text}`;
}
