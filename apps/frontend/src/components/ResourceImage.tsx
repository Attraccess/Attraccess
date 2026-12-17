import { filenameToUrl } from '../api';
import { DEFAULT_RESOURCE_PICTURE } from './defaultResourcePicture';

interface ResourceImageProps {
  imageFilename?: string | null;
  name: string;
  /** Tailwind classes applied to the img */
  className?: string;
}

/** The resource's picture, or the default picture where it has none. */
export function ResourceImage({ imageFilename, name, className = 'w-12 h-12' }: Readonly<ResourceImageProps>) {
  return (
    <img
      src={imageFilename ? filenameToUrl(imageFilename) : DEFAULT_RESOURCE_PICTURE}
      alt={name}
      className={`${className} object-cover`}
    />
  );
}
