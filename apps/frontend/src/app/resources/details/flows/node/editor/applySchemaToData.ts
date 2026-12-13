import type { Property } from './property-input/index';
import { dropWithdrawnChoices, initializeValue, isValueValid } from './property-input/schema-values';

type Data = Record<string, unknown>;
type Properties = Record<string, Property<unknown>>;

interface Options {
  schema: Property<unknown>;
  /** What the schema before offered. */
  previous: Properties;
  data: Data;
  /** Values of fields that went away while the editor is open. */
  dropped: Data;
}

/** Values that come back with their field, e.g. the arguments of an action that is chosen again. */
function restored(properties: Properties, data: Data, dropped: Data): Data {
  return Object.fromEntries(
    Object.entries(properties).flatMap(([name, property]) => {
      const value = dropped[name];
      return data[name] === undefined && value !== undefined && !property.hidden && isValueValid(property, value)
        ? [[name, value]]
        : [];
    }),
  );
}

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Fits the node's settings to a newly resolved schema: fields it no longer has are dropped (and remembered), fields that
 * are back get their value back, defaults fill the rest. `refresh`: a value the schema depends on changed, so the schema
 * has to be resolved once more.
 */
export function applySchemaToData({ schema, previous, data, dropped }: Options): {
  data: Data;
  dropped: Data;
  refresh: boolean;
} {
  const properties = schema.properties ?? {};
  const entries = Object.entries(data);
  const retained = Object.fromEntries(entries.filter(([name]) => Object.hasOwn(properties, name)));
  const gone = Object.fromEntries(entries.filter(([name]) => !Object.hasOwn(properties, name)));
  const returned = restored(properties, retained, dropped);
  const offered = dropWithdrawnChoices(previous, properties, { ...returned, ...retained });
  const next = initializeValue(schema, offered.data, true) as Data;
  const isOverridden = Object.entries(properties).some(
    ([name, property]) => property.hidden && retained[name] !== undefined && !isSame(retained[name], next[name]),
  );
  const hasReturnedChoice = Object.keys(returned).some((name) => properties[name].refreshesSchema);
  return {
    data: next,
    dropped: { ...dropped, ...gone },
    refresh: offered.refresh || isOverridden || hasReturnedChoice,
  };
}
