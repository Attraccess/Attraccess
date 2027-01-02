// What a definition must fulfil beyond its format, so that nobody saves a device that can never work: the part that
// HTTP devices and MQTT devices have in common. Each kind has its own check (`http-definition-check.ts`,
// `mqtt-definition-check.ts`).
import type { CustomDeviceArgument, CustomDeviceSetState } from '@attraccess/application-models';
import { argumentsIn } from './action-arguments';
import type { DefinitionIssue } from './definition-issue';
import { pathSteps } from './value-path';

export type Place = (string | number)[];

const BAD_PATH = 'Enter a place such as ENERGY.Power or sensors[0].value.';

/** Collects the issues of one definition. */
export class Check {
  readonly issues: DefinitionIssue[] = [];

  add(path: Place, message: string): void {
    this.issues.push({ path, message });
  }

  require(holds: boolean, path: Place, message: string): void {
    if (!holds) this.add(path, message);
  }

  valuePath(path: string | null, at: Place): void {
    this.require(pathSteps(path ?? '') !== null, at, BAD_PATH);
  }

  /** A state needs its choices when it is an `enum`. */
  enumOptions({ type, options }: { type: string; options: readonly unknown[] }, at: Place): void {
    this.require(type !== 'enum' || options.length > 0, [...at, 'options'], 'Enter at least one choice.');
  }

  /** A `choice` argument that has a default has to default to one of its choices. */
  argumentDefaults(declared: readonly CustomDeviceArgument[], at: Place): void {
    declared.forEach((argument, index) => {
      if (argument.type !== 'choice' || argument.default === null) return;
      const isChoice = argument.options.some(({ value }) => value === argument.default);
      this.require(isChoice, [...at, 'arguments', index, 'default'], 'This is none of the choices.');
    });
  }

  /** What an action sets has to fit the state it names, if the device reports that state. */
  setStates(
    {
      sets = [],
      arguments: declared,
    }: { sets?: readonly CustomDeviceSetState[]; arguments: readonly { key: string }[] },
    states: readonly { key: string; type: string; options: readonly { value?: string }[] }[],
    at: Place,
  ): void {
    sets.forEach(({ state: key, value, argument }, index) => {
      const place = [...at, 'sets', index];
      this.require(sets.findIndex(({ state }) => state === key) === index, [...place, 'state'], 'This is set twice.');
      if (argument !== null) {
        const isDeclared = declared.some((one) => one.key === argument);
        this.require(isDeclared, [...place, 'argument'], `The action has no argument "${argument}".`);
        return;
      }
      const state = states.find((one) => one.key === key);
      if (!state) return;
      const fits =
        state.type === 'enum'
          ? state.options.some((option) => option.value === value)
          : typeof value === (state.type === 'boolean' || state.type === 'number' ? state.type : 'string');
      this.require(fits, [...place, 'value'], 'This is no value of the state.');
    });
  }
}

/** Reports an argument that a text of an action uses and the action does not declare. */
export function usesOnlyDeclared(
  check: Check,
  declared: readonly Pick<CustomDeviceArgument, 'key'>[],
  at: Place,
): (text: string | null, field: Place) => void {
  const known = new Set(declared.map(({ key }) => key));
  return (text, field) => {
    const unknown = argumentsIn(text ?? '').find((key) => !known.has(key));
    if (unknown !== undefined) check.add([...at, ...field], `The action has no argument "${unknown}".`);
  };
}
