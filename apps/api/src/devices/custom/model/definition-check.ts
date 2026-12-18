// What a definition must fulfil beyond its format, so that nobody saves a device that can never work: the part that
// HTTP devices and MQTT devices have in common. Each kind has its own check (`http-definition-check.ts`,
// `mqtt-definition-check.ts`).
import type { CustomDeviceArgument } from '@attraccess/application-models';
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
