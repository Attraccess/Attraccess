import { resourcePictureUrl } from './defaultResourcePicture';

interface ResourceImageProps {
  imageFilename?: string | null;
  name: string;
  /** Tailwind classes applied to the img */
  className?: string;
}

/** The resource's picture, or the default picture where it has none. */
export function ResourceImage({ imageFilename, name, className = 'w-12 h-12' }: Readonly<ResourceImageProps>) {
  return <img src={resourcePictureUrl(imageFilename)} alt={name} className={`${className} object-cover`} />;
}
