// The rules of the shipped Compose manifests for the slicer sidecar: an optional service (profile `slicer`) that reads
// uploaded models, so it gets nothing but its token. They take the configuration as
// `docker compose config --format json` renders it; check-matter-compose.mjs runs them.

export const SLICER_SERVICE = 'slicer-sidecar';

const TOKEN = 'slicer-sidecar-check-sentinel-token-0123456789';
/** Another value for Coolify's generated variable, so a manifest whose services read different variables fails. */
const COOLIFY_TOKEN = 'slicer-sidecar-check-sentinel-coolify-0123456789';
const ADDRESS = `https://${SLICER_SERVICE}:8582`;

/** Renders a manifest with the slicer switched on, the way the docs say. */
export const SLICER_ENV = {
  COMPOSE_PROFILES: 'slicer',
  SLICER_SIDECAR_URL: ADDRESS,
  SLICER_SIDECAR_AUTH_TOKEN: TOKEN,
  SERVICE_PASSWORD_64_SLICERSIDECAR: COOLIFY_TOKEN,
};
/** Renders it without the slicer; empty values also win over a `.env` next to the manifest. */
export const NO_SLICER_ENV = Object.fromEntries(Object.keys(SLICER_ENV).map((name) => [name, '']));

const networksOf = (service) => Object.keys(service?.networks ?? {});

/** The sidecar's only network is internal and has nobody but attraccess in it. */
function networkProblems({ services, networks }) {
  const names = networksOf(services[SLICER_SERVICE]);
  if (names.length !== 1 || networks?.[names[0]]?.internal !== true)
    return [`${SLICER_SERVICE} must be in one network only, with internal: true`];
  const others = Object.keys(services).filter((name) => networksOf(services[name]).includes(names[0]));
  return others.sort().join() === ['attraccess', SLICER_SERVICE].sort().join()
    ? []
    : [`only attraccess may share the network ${names[0]} with ${SLICER_SERVICE}`];
}

/**
 * The problems of a manifest rendered with `SLICER_ENV`. `ownNetwork`: the manifest manages its networks itself
 * (Coolify does that for its stacks).
 */
export function slicerProblems(config, { ownNetwork = false } = {}) {
  const slicer = config.services?.[SLICER_SERVICE];
  if (!slicer) return [`has no ${SLICER_SERVICE} service with the profile slicer`];
  const attraccess = config.services.attraccess?.environment ?? {};
  const token = slicer.environment?.SLICER_SIDECAR_AUTH_TOKEN;
  const rules = [
    [
      [TOKEN, COOLIFY_TOKEN].includes(token) && attraccess.SLICER_SIDECAR_AUTH_TOKEN === token,
      `attraccess and ${SLICER_SERVICE} must read SLICER_SIDECAR_AUTH_TOKEN from the same variable`,
    ],
    [attraccess.SLICER_SIDECAR_URL === ADDRESS, 'attraccess must take SLICER_SIDECAR_URL from the environment'],
    [Number(slicer.mem_limit) > 0, `${SLICER_SERVICE} needs a mem_limit`],
    [Number(slicer.pids_limit) > 0, `${SLICER_SERVICE} needs a pids_limit`],
    [slicer.read_only === true, `${SLICER_SERVICE} must be read_only`],
    [
      (slicer.tmpfs ?? []).some((entry) => String(entry).startsWith('/tmp')),
      `${SLICER_SERVICE} needs a tmpfs for /tmp`,
    ],
    [(slicer.volumes ?? []).length === 0, `${SLICER_SERVICE} is stateless and must not mount volumes`],
    [(slicer.ports ?? []).length === 0, `${SLICER_SERVICE} must not publish ports`],
    [(slicer.cap_drop ?? []).includes('ALL'), `${SLICER_SERVICE} must drop all capabilities`],
    [
      (slicer.security_opt ?? []).includes('no-new-privileges:true'),
      `${SLICER_SERVICE} needs security_opt no-new-privileges:true`,
    ],
  ];
  return [
    ...rules.filter(([kept]) => !kept).map(([, problem]) => problem),
    ...(ownNetwork ? networkProblems(config) : []),
  ];
}

/** The problems of a manifest rendered with `NO_SLICER_ENV`: an installation without the slicer gets nothing of it. */
export function withoutSlicerProblems({ services }) {
  const problems = [];
  if (services?.[SLICER_SERVICE]) problems.push(`${SLICER_SERVICE} must only start with the profile slicer`);
  if (services?.attraccess?.environment?.SLICER_SIDECAR_URL)
    problems.push('SLICER_SIDECAR_URL must be empty unless it is set');
  if (services?.attraccess?.environment?.SLICER_SIDECAR_AUTH_TOKEN)
    problems.push('attraccess has a literal SLICER_SIDECAR_AUTH_TOKEN default; a token must never ship in a manifest');
  return problems;
}

/** Whether a Compose example defines the slicer. */
export const definesSlicer = (compose) => new RegExp(`^ {2}${SLICER_SERVICE}:`, 'm').test(compose);
