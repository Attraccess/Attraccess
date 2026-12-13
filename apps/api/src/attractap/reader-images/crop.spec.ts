import { cropAround, FOCUS_PADDING, MIN_CROP_SHARE } from './crop';

describe('cropAround', () => {
  const landscape = { width: 2000, height: 1000 };

  it('cuts from the centre without a box', () => {
    expect(cropAround(landscape, 1, null)).toEqual({ left: 500, top: 0, width: 1000, height: 1000 });
    expect(cropAround({ width: 1000, height: 2000 }, 480 / 190, null)).toEqual({
      left: 0,
      top: 802,
      width: 1000,
      height: 396,
    });
  });

  it('holds the box with 8 % padding, centred on it', () => {
    // A box of 400 x 400 px at the left: 400 * 1.16 = 464 px.
    const rect = cropAround(landscape, 1, { x0: 0.1, y0: 0.3, x1: 0.3, y1: 0.7 });
    expect(rect.width).toBe(Math.round(400 * (1 + 2 * FOCUS_PADDING)));
    expect(rect.height).toBe(rect.width);
    expect(rect.left + rect.width / 2).toBeCloseTo(400, -1);
    expect(rect.top + rect.height / 2).toBeCloseTo(500, -1);
  });

  it('widens the rectangle to the shape of the variant when the box is tall', () => {
    // A box of 200 x 600 px in the 480 x 190 banner: its height with padding decides, the width follows the shape.
    const aspect = 480 / 190;
    const rect = cropAround(landscape, aspect, { x0: 0.45, y0: 0.2, x1: 0.55, y1: 0.8 });
    const height = 600 * (1 + 2 * FOCUS_PADDING);
    expect(rect.height).toBe(Math.round(height));
    expect(rect.width).toBe(Math.round(height * aspect));
    expect(rect.left + rect.width / 2).toBeCloseTo(1000, -1);
    expect(rect.top + rect.height / 2).toBeCloseTo(500, -1);
  });

  it('moves the rectangle inside the picture when the box sits at an edge', () => {
    const rect = cropAround(landscape, 1, { x0: 0.9, y0: 0.7, x1: 1, y1: 1 });
    expect(rect.left + rect.width).toBeLessThanOrEqual(2000);
    expect(rect.top + rect.height).toBeLessThanOrEqual(1000);
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.top).toBeGreaterThanOrEqual(0);
    // Still holds the box.
    expect(rect.left).toBeLessThanOrEqual(1800);
    expect(rect.top).toBeLessThanOrEqual(700);
  });

  it('never zooms in further than 35 % of the largest rectangle', () => {
    const rect = cropAround(landscape, 1, { x0: 0.5, y0: 0.5, x1: 0.51, y1: 0.52 });
    expect(rect.width).toBe(Math.round(1000 * MIN_CROP_SHARE));
    expect(rect.height).toBe(rect.width);
  });

  it('is never larger than the largest rectangle of its shape', () => {
    const wide = cropAround(landscape, 480 / 190, { x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(wide.width).toBe(2000);
    expect(wide.height).toBe(Math.round(2000 / (480 / 190)));
    const whole = cropAround(landscape, 1, { x0: 0, y0: 0, x1: 1, y1: 1 });
    expect(whole).toEqual({ left: 500, top: 0, width: 1000, height: 1000 });
  });

  it('keeps the shape of the variant and stays inside the picture for tiny pictures', () => {
    const rect = cropAround({ width: 7, height: 5 }, 480 / 190, { x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.8 });
    expect(rect.left + rect.width).toBeLessThanOrEqual(7);
    expect(rect.top + rect.height).toBeLessThanOrEqual(5);
    expect(rect.width).toBeGreaterThanOrEqual(1);
  });

  it('never leaves a rectangle without area for a picture of a pixel, whatever the box', () => {
    for (const aspect of [1, 136 / 136, 480 / 190, 480 / 480]) {
      for (const box of [null, { x0: 0.99375, y0: 0, x1: 1, y1: 0.00625 }, { x0: 0, y0: 0.99, x1: 0.01, y1: 1 }]) {
        expect(cropAround({ width: 1, height: 1 }, aspect, box)).toEqual({ left: 0, top: 0, width: 1, height: 1 });
      }
    }
    const rect = cropAround({ width: 2, height: 2 }, 480 / 190, { x0: 0.99, y0: 0.99, x1: 1, y1: 1 });
    expect(rect.width).toBeGreaterThanOrEqual(1);
    expect(rect.height).toBeGreaterThanOrEqual(1);
    expect(rect.left + rect.width).toBeLessThanOrEqual(2);
    expect(rect.top + rect.height).toBeLessThanOrEqual(2);
  });
});
