import { ColorSwatch } from '@heroui/react';

/** The colour of a filament. Files and printers may name none, or something that is no colour. */
export function ColorDot({ color }: { color?: string | null }) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return null;
  return <ColorSwatch color={color} size="xs" data-cy="printers-color" />;
}
