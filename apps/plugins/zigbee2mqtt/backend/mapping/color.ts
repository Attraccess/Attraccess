// Whether a color a light reports is the one that was sent. Zigbee2MQTT computes the coordinates it sends in this way.
import { finite, record } from '../z2m/json';

const XY_TOLERANCE = 0.03;
const HUE_TOLERANCE = 10;
const SATURATION_TOLERANCE = 10;

const channels = (hex: string): number[] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

const linear = (value: number): number => (value > 0.04045 ? ((value + 0.055) / 1.055) ** 2.4 : value / 12.92);

/** CIE 1931 coordinates of `#rrggbb`; null for black, which has none. */
function xyOf(hex: string): { x: number; y: number } | null {
  const [red, green, blue] = channels(hex).map(linear);
  const x = red * 0.664511 + green * 0.154324 + blue * 0.162028;
  const y = red * 0.283881 + green * 0.668433 + blue * 0.047685;
  const z = red * 0.000088 + green * 0.07231 + blue * 0.986039;
  const sum = x + y + z;
  return sum === 0 ? null : { x: x / sum, y: y / sum };
}

/** Hue in degrees and saturation in percent. */
function hueOf(hex: string): { hue: number; saturation: number } {
  const [red, green, blue] = channels(hex);
  const max = Math.max(red, green, blue);
  const range = max - Math.min(red, green, blue);
  if (range === 0) return { hue: 0, saturation: 0 };
  const sector =
    max === red ? (green - blue) / range : max === green ? 2 + (blue - red) / range : 4 + (red - green) / range;
  return { hue: (sector * 60 + 360) % 360, saturation: (range / max) * 100 };
}

export function nearColor(hex: string, raw: unknown): boolean {
  const reported = record(raw);
  const [x, y] = [finite(reported?.['x']), finite(reported?.['y'])];
  if (x !== null && y !== null) {
    const sent = xyOf(hex);
    return sent !== null && Math.hypot(sent.x - x, sent.y - y) <= XY_TOLERANCE;
  }
  const [hue, saturation] = [finite(reported?.['hue']), finite(reported?.['saturation'])];
  if (hue === null || saturation === null) return false;
  const sent = hueOf(hex);
  const apart = Math.abs(sent.hue - hue) % 360;
  // White has every hue.
  const sameHue = sent.saturation < SATURATION_TOLERANCE || Math.min(apart, 360 - apart) <= HUE_TOLERANCE;
  return sameHue && Math.abs(sent.saturation - saturation) <= SATURATION_TOLERANCE;
}
