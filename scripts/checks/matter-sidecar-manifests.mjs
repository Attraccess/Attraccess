// The rules every shipped deployment manifest must follow for the Matter sidecar (ATT-1000): Docker Compose (the docs
// examples), Coolify (coolify.docker-compose.yml) and balena (docker-compose.balena.yml). They take the services as
// `docker compose config --format json` or balena's own parser renders them, so a typo or a dropped line fails CI.

const SIDECAR = 'matter-sidecar';
/** The sidecar's own shutdown grace (MATTER_SIDECAR_SHUTDOWN_GRACE_MS default); the container stop must outlast it. */
const SIDECAR_SHUTDOWN_GRACE_SECONDS = 5;

/** `15s`, `1m30s` or a number of nanoseconds/seconds as compose renders it, in seconds; NaN when unreadable. */
export function durationSeconds(value) {
  if (typeof value === 'number') return value > 1e6 ? value / 1e9 : value;
  if (typeof value !== 'string') return Number.NaN;
  const parts = [...value.matchAll(/(\d+(?:\.\d+)?)(h|ms|m|s)/g)];
  if (parts.length === 0 || parts.map((part) => part[0]).join('') !== value) return Number.NaN;
  const unit = { h: 3600, m: 60, s: 1, ms: 0.001 };
  return parts.reduce((total, [, amount, suffix]) => total + Number(amount) * unit[suffix], 0);
}

const dependencies = (service) =>
  Array.isArray(service?.depends_on) ? service.depends_on : Object.keys(service?.depends_on ?? {});

/** `host.docker.internal:host-gateway` (balena) or `host.docker.internal=host-gateway` (docker compose). */
const mapsHostGateway = (service) =>
  (service?.extra_hosts ?? []).some((entry) => /^host\.docker\.internal[:=]host-gateway$/.test(String(entry)));

/**
 * The problems of one rendered manifest. `tokenFromDeployment`: the manifest takes the token from the deployment
 * (a device variable on balena), so the sidecar service must not set it at all.
 */
export function matterSidecarProblems(services, { tokenFromDeployment = false } = {}) {
  const problems = [];
  const sidecar = services?.[SIDECAR];
  const attraccess = services?.attraccess;
  if (!sidecar) return [`has no ${SIDECAR} service`];
  if (sidecar.network_mode !== 'host')
    problems.push(`${SIDECAR} must use network_mode: host (Matter needs mDNS and IPv6)`);
  const health = (sidecar.healthcheck?.test ?? []).join(' ');
  if (!health.includes('/app/healthcheck.js'))
    problems.push(`${SIDECAR} needs the healthcheck node /app/healthcheck.js`);
  if (/ready/.test(health)) problems.push(`${SIDECAR} healthcheck must check liveness, never /health/ready`);
  if (!(durationSeconds(sidecar.stop_grace_period) > SIDECAR_SHUTDOWN_GRACE_SECONDS)) {
    problems.push(`${SIDECAR} needs a stop_grace_period longer than ${SIDECAR_SHUTDOWN_GRACE_SECONDS}s`);
  }
  if (!sidecar.mem_limit && !sidecar.deploy?.resources?.limits?.memory)
    problems.push(`${SIDECAR} needs a memory limit`);
  if (sidecar.restart !== 'unless-stopped') problems.push(`${SIDECAR} must use restart: unless-stopped`);
  if ((sidecar.ports ?? []).length > 0) problems.push(`${SIDECAR} must not publish ports (it uses the host network)`);
  if ((sidecar.volumes ?? []).length > 0) problems.push(`${SIDECAR} is stateless and must not mount volumes`);
  if (dependencies(sidecar).length > 0) problems.push(`${SIDECAR} must not depend on other services`);
  const token = sidecar.environment?.MATTER_SIDECAR_AUTH_TOKEN;
  if (tokenFromDeployment ? token !== undefined : token === undefined) {
    problems.push(
      tokenFromDeployment
        ? `${SIDECAR} must take MATTER_SIDECAR_AUTH_TOKEN from the device variables, not set it`
        : `${SIDECAR} must pass MATTER_SIDECAR_AUTH_TOKEN`,
    );
  } else if (token) {
    problems.push(`${SIDECAR} has a literal MATTER_SIDECAR_AUTH_TOKEN default; a token must never ship in a manifest`);
  }
  if (!attraccess) return [...problems, 'has no attraccess service'];
  if (!mapsHostGateway(attraccess)) problems.push('attraccess needs extra_hosts host.docker.internal:host-gateway');
  if (!/^https:\/\/host\.docker\.internal:\d+$/.test(attraccess.environment?.MATTER_SIDECAR_URL ?? '')) {
    problems.push('attraccess needs MATTER_SIDECAR_URL=https://host.docker.internal:<port>');
  }
  if (attraccess.environment?.MATTER_SIDECAR_AUTH_TOKEN) {
    problems.push('attraccess has a literal MATTER_SIDECAR_AUTH_TOKEN default; a token must never ship in a manifest');
  }
  if (dependencies(attraccess).includes(SIDECAR)) problems.push(`attraccess must not wait for ${SIDECAR}`);
  return problems;
}

/** The ```yaml blocks of a Markdown file that define the Matter sidecar. */
export function sidecarComposeExamples(markdown) {
  return [...markdown.matchAll(/```ya?ml\n([\s\S]*?)```/g)]
    .map((match) => match[1])
    .filter((block) => /^ {2}matter-sidecar:/m.test(block));
}
