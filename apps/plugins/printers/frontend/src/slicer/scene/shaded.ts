import { Color, SRGBColorSpace } from 'three';

/** Pure white and black leave no room for light and shade: neither the shape of a part nor its lines could be seen. */
export function shaded(color: string, darkest = 0.17): Color {
  const { h, s, l } = new Color(color).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  return new Color().setHSL(h, s, Math.min(0.92, Math.max(darkest, l)), SRGBColorSpace);
}
