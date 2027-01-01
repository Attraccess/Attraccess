import { CC100_PICTURE } from '../../../backend/devices/cc100-picture';

/** The CC100, decorative: the text next to it names the controller. */
export function ControllerPicture({ className }: { className?: string }) {
  return <img alt="" className={`wg:rounded-xl ${className ?? ''}`} src={`data:image/webp;base64,${CC100_PICTURE}`} />;
}
