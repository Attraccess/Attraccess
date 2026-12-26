/** Attraccess's own kinds first, then the plugins it ships with; others follow by name. */
const ORDER = ['http', 'mqtt', 'companion', 'matter', 'shelly', 'printers', 'wago', 'cesentry'];

const rank = (provider: string) => {
  const index = ORDER.indexOf(provider);
  return index === -1 ? ORDER.length : index;
};

interface OrderedProvider {
  provider: string;
  name: string;
}

/** Sorts kinds of device the same everywhere, whichever plugin happens to load first. */
export function compareProviders(a: OrderedProvider, b: OrderedProvider): number {
  return rank(a.provider) - rank(b.provider) || a.name.localeCompare(b.name);
}
