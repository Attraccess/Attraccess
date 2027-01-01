import { useSearchParams } from 'react-router-dom';
import type { TileScreen } from '../../../shared/machine/canHandle';

const PARAM = 'printerScreen';

export const screenPath = (resourceId: number, screen: TileScreen): string =>
  `/resources/${resourceId}?${PARAM}=${screen}`;

/**
 * The chosen screen of the printer tile, kept in the URL: the machine page builds its cards anew when it changes
 * between the phone and the desktop layout. A screen that is not offered now falls back to the first one.
 */
export function useTileScreen(offered: TileScreen[]): [TileScreen, (screen: TileScreen) => void] {
  const [params, setParams] = useSearchParams();
  const wanted = params.get(PARAM);
  const screen = offered.find((item) => item === wanted) ?? offered[0];
  const show = (next: TileScreen) =>
    setParams(
      (before) => {
        const after = new URLSearchParams(before);
        if (next === offered[0]) after.delete(PARAM);
        else after.set(PARAM, next);
        return after;
      },
      { replace: true, preventScrollReset: true },
    );
  return [screen, show];
}
