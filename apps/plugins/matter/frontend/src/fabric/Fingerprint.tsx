import { Button } from '@attraccess/plugins-frontend-ui';
import { useState } from 'react';
import { useMatterTranslations } from '../i18n';

const SHORT_LENGTH = 16;

/** A certificate fingerprint, shortened until asked for in full. */
export function Fingerprint({ value }: Readonly<{ value: string }>) {
  const { t } = useMatterTranslations();
  const [full, setFull] = useState(false);
  return (
    <>
      <span className="mt:block mt:break-all mt:font-mono" data-cy="matter-fabric-fingerprint">
        {full ? value : `${value.slice(0, SHORT_LENGTH)}…`}
      </span>
      <Button size="sm" variant="tertiary" onPress={() => setFull(!full)} data-cy="matter-fabric-fingerprint-toggle">
        {t(full ? 'fabric.fingerprintShowShort' : 'fabric.fingerprintShowFull')}
      </Button>
    </>
  );
}
