import { ModalBody, ModalFooter, ModalHeader, ModalHeading } from '@heroui/react';
import { Button, DataTable, DataTableColumn, StandardModal, useTranslations } from '@attraccess/plugins-frontend-ui';
import en from '../en.json';
import de from '../de.json';

export interface PolicyDiffRow {
  field: string;
  label: string;
  before: string;
  after: string;
}

interface PolicyDiffModalProps {
  isOpen: boolean;
  onClose: () => void;
  policyDiff: PolicyDiffRow[];
  isSaving: boolean;
  onConfirm: () => void;
}

export function PolicyDiffModal({ isOpen, onClose, policyDiff, isSaving, onConfirm }: PolicyDiffModalProps) {
  const { t } = useTranslations({ en, de });
  const columns: DataTableColumn<PolicyDiffRow>[] = [
    { id: 'field', header: t('diff.field'), isRowHeader: true, cellClassName: 'font-medium', cell: (row) => row.label },
    { id: 'before', header: t('diff.before'), cell: (row) => <code className="text-muted">{row.before}</code> },
    { id: 'after', header: t('diff.after'), cell: (row) => <code className="text-foreground">{row.after}</code> },
  ];
  return (
    <StandardModal isOpen={isOpen} onOpenChange={(open) => !open && onClose()} size="lg">
      {({ close }) => (
        <>
          <ModalHeader className="flex flex-col gap-1">
            <ModalHeading>{t('diff.title')}</ModalHeading>
            <span className="text-sm font-normal text-muted">{t('diff.subtitle')}</span>
          </ModalHeader>
          <ModalBody>
            {/* Field order follows the policy form, so the diff is not sortable. */}
            <div data-testid="policy-diff-table">
              <DataTable<PolicyDiffRow>
                aria-label={t('diff.title')}
                columns={columns}
                rows={policyDiff}
                getRowId={(row) => row.field}
              />
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onPress={close} isDisabled={isSaving}>
              {t('diff.cancel')}
            </Button>
            <Button variant="primary" onPress={onConfirm} isPending={isSaving} data-testid="policy-diff-confirm">
              {t('diff.confirm')}
            </Button>
          </ModalFooter>
        </>
      )}
    </StandardModal>
  );
}
