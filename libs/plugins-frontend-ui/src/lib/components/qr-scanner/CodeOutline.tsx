import { CheckIcon } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { FrameSize, JudgedCode, Point } from './types';

/** How far the brackets stand off the code, and how much of a side each one covers. */
const STAND_OFF = 1.12;
const BRACKET = 0.28;

const between = (from: Point, to: Point, share: number): Point => ({
  x: from.x + (to.x - from.x) * share,
  y: from.y + (to.y - from.y) * share,
});
const at = ({ x, y }: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The frame around one code in the camera picture: green brackets with a check mark, or red ones with the reason. */
export function CodeOutline({
  code,
  frame,
  mirrored,
}: Readonly<{ code: JudgedCode; frame: FrameSize; mirrored: boolean }>) {
  const shown = code.corners.map(({ x, y }) => ({ x: mirrored ? frame.width - x : x, y }));
  const center = {
    x: shown.reduce((sum, { x }) => sum + x, 0) / shown.length,
    y: shown.reduce((sum, { y }) => sum + y, 0) / shown.length,
  };
  const corners = shown.map((corner) => between(center, corner, STAND_OFF));
  const area = `M ${corners.map(at).join(' L ')} Z`;
  const brackets = corners
    .map((corner, index) => {
      const before = between(corner, corners[(index + 3) % 4], BRACKET);
      const after = between(corner, corners[(index + 1) % 4], BRACKET);
      return `M ${at(before)} L ${at(corner)} L ${at(after)}`;
    })
    .join(' ');

  const usable = code.problem === null;
  const percent = (value: number, whole: number) => (value / whole) * 100;
  const bottom = percent(Math.max(...corners.map(({ y }) => y)), frame.height);
  const top = percent(Math.min(...corners.map(({ y }) => y)), frame.height);
  const above = bottom > 82;

  return (
    <div
      className={`absolute inset-0 ${usable ? 'text-success' : 'text-danger'}`}
      data-cy={`qr-scanner-code-${usable ? 'ok' : 'wrong'}`}
    >
      <svg
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        className="absolute inset-0 size-full"
        fill="none"
        aria-hidden="true"
      >
        {[
          { path: area, props: { fill: 'currentColor', fillOpacity: 0.18 } },
          {
            path: brackets,
            props: { stroke: 'currentColor', strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const,
          },
        ].map(({ path, props }, index) => (
          <path
            key={index === 0 ? 'area' : 'brackets'}
            d={path}
            // `d` as a style glides from frame to frame; a browser without it takes the attribute and jumps.
            style={{ d: `path("${path}")` } as CSSProperties}
            vectorEffect="non-scaling-stroke"
            className="transition-[d] duration-100 ease-linear motion-reduce:transition-none"
            {...props}
          />
        ))}
      </svg>
      {usable ? (
        <span
          className="absolute flex size-12 -translate-1/2 items-center justify-center rounded-full bg-success text-success-foreground shadow-lg"
          style={{ left: `${percent(center.x, frame.width)}%`, top: `${percent(center.y, frame.height)}%` }}
        >
          <CheckIcon className="size-7" strokeWidth={3} aria-hidden="true" />
        </span>
      ) : (
        <span
          className={`absolute w-max max-w-[60%] -translate-x-1/2 rounded-lg bg-danger px-2.5 py-1 text-center text-sm font-medium text-danger-foreground shadow-lg ${above ? '-translate-y-full -mt-2' : 'mt-2'}`}
          style={{
            left: `${clamp(percent(center.x, frame.width), 30, 70)}%`,
            top: `${clamp(above ? top : bottom, 12, 88)}%`,
          }}
        >
          {code.problem}
        </span>
      )}
    </div>
  );
}
