import { Chip } from '@heroui/react';
import { useMatterTranslations } from '../i18n';
import type { PartDetailsText } from './usePartDetails';

/**
 * What a part is and can do, under its name field in the naming step: the profile chip and one chip per capability,
 * worded as on the device page. Screen readers get the same as one sentence, the field's description, instead of the
 * chips one by one.
 */
export function PartDetails({ chip, capabilities, dataCy }: Readonly<PartDetailsText & { dataCy: string }>) {
  const { t } = useMatterTranslations();
  const sentence = [
    chip,
    capabilities.length > 0
      ? t('commissioning.finish.capabilities', { list: capabilities.map((capability) => capability.label).join(', ') })
      : null,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <>
      <div className="mt:flex mt:flex-wrap mt:gap-1" aria-hidden="true" data-cy={dataCy}>
        {chip && (
          <Chip size="sm" variant="soft" data-cy={`${dataCy}-profile`}>
            {chip}
          </Chip>
        )}
        {capabilities.map((capability) => (
          <Chip key={capability.key} size="sm" variant="soft" data-cy={`${dataCy}-capability`}>
            {capability.label}
          </Chip>
        ))}
      </div>
      <span className="mt:sr-only">{sentence}</span>
    </>
  );
}
