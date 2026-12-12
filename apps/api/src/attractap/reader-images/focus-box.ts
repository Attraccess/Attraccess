import type { FocusBox } from './crop';

/** Side of the square the model sees; U²-Netp was trained on 320 px pictures. */
export const FOCUS_MODEL_SIZE = 320;
/** Share of the strongest response a pixel needs to count as part of the main object. */
export const FOCUS_THRESHOLD = 0.5;

/**
 * The bounding box of what the saliency map marks, as fractions of the picture. The map is scaled to 0..1 first, so a
 * weak map still has its strongest part. Null for an empty or flat map: nothing stands out.
 */
export function focusBoxFromMap(map: ArrayLike<number>, side = FOCUS_MODEL_SIZE): FocusBox | null {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < map.length; i++) {
    const value = map[i];
    if (value < low) low = value;
    if (value > high) high = value;
  }
  if (!(high > low)) return null;
  const range = high - low;
  let x0 = side;
  let y0 = side;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if ((map[y * side + x] - low) / range > FOCUS_THRESHOLD) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x0: x0 / side, y0: y0 / side, x1: (x1 + 1) / side, y1: (y1 + 1) / side };
}

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** Planar float input of the model from 8 bit RGB pixels of {@link FOCUS_MODEL_SIZE} squared, ImageNet normalised. */
export function modelInput(rgb: Uint8Array, side = FOCUS_MODEL_SIZE): Float32Array {
  const pixels = side * side;
  const input = new Float32Array(3 * pixels);
  for (let i = 0; i < pixels; i++) {
    for (let channel = 0; channel < 3; channel++) {
      input[channel * pixels + i] = (rgb[i * 3 + channel] / 255 - MEAN[channel]) / STD[channel];
    }
  }
  return input;
}
