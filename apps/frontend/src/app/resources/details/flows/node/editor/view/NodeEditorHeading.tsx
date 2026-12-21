import { ModalHeading } from '@heroui/react';
import { useTranslations } from '@attraccess/plugins-frontend-ui';
import { getDomainDef, nodeTypeDomain } from '../../../nodeCatalog/domains';
import de from './de.json';
import en from './en.json';

interface Props {
  title: string;
  description: string;
  /** A trigger starts the flow and receives nothing: said below the description. */
  isTrigger: boolean;
  /** Shows the step's icon, the one of its catalog domain, before the title. */
  nodeType?: string;
}

/**
 * The step's title (the dialog's name), its plain description and, for a trigger, that it has no input. Heads the
 * settings card from 1024px and the dialog below.
 */
export function NodeEditorHeading({ title, description, isTrigger, nodeType }: Readonly<Props>) {
  const { t } = useTranslations({ en, de });
  const Icon = nodeType ? getDomainDef(nodeTypeDomain(nodeType)).icon : null;
  return (
    <>
      <div className="flex items-center gap-2">
        {Icon ? (
          <Icon width={18} height={18} className="flex-none text-accent" aria-hidden data-cy="node-editor-icon" />
        ) : null}
        <ModalHeading className="text-lg font-semibold">{title}</ModalHeading>
      </div>
      {description ? <p className="text-sm text-muted">{description}</p> : null}
      {isTrigger ? <p className="text-sm text-muted">{t('nodeEditorView.input.trigger')}</p> : null}
    </>
  );
}
