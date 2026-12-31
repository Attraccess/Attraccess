export type TemporarySshCredential = { username: string; password: string };

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/;

/** Only addresses of private networks are ever contacted by the setup. */
export function isPrivateIpv4(host: string): boolean {
  const octets = host.split('.');
  return (
    octets.length === 4 &&
    octets.every((octet) => /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255) &&
    PRIVATE_IPV4.test(host)
  );
}
