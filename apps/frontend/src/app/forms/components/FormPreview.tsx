import { LabeledSwitch, useTranslations } from '@attraccess/plugins-frontend-ui';
import { Input, TextArea } from '@heroui/react';
import { DEFAULT_FORM_IMAGES, isValidFormImageLimit } from '@attraccess/application-models';
import { Select } from '../../../components/select';
import { FormFieldType } from '@attraccess/react-query-client';
import en from '../en.json';
import de from '../de.json';
import {
  EditableFormField,
  TextFieldOptions,
  NumberFieldOptions,
  SelectFieldOptions,
  ImageFieldOptions,
} from '../types';
import { ImageCount } from '../images/ImageCount';
import { ImagePickerButtons } from '../images/ImagePickerButtons';

interface FormPreviewProps {
  fields: EditableFormField[];
}

export function FormPreview({ fields }: Readonly<FormPreviewProps>) {
  const { t } = useTranslations({ en, de });
  if (!fields.length) {
    return (
      <div className="rounded-lg border border-dashed border-default-200 p-6 text-center">
        <p className="text-sm font-medium text-default-500">{t('preview.empty')}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {fields.map((field, index) => (
        <div
          key={field.id ?? field.name}
          className="flex flex-col gap-2 pt-6 border-t border-default-200 first:pt-0 first:border-t-0"
          data-cy={`form-preview-field-${index}`}
        >
          <div className="flex flex-col items-start gap-1">
            <p className="text-base font-semibold text-default-700">
              {field.name}
              {field.isRequired && <span className="text-danger-500 ml-1">*</span>}
            </p>
            {field.description && <p className="text-sm text-default-500">{field.description}</p>}
          </div>
          {renderPreviewField(field, t)}
        </div>
      ))}
    </div>
  );
}

function renderPreviewField(field: EditableFormField, t: (key: string, vars?: Record<string, unknown>) => string) {
  switch (field.type) {
    case FormFieldType.TEXT:
      return renderPreviewText(field.options as TextFieldOptions);
    case FormFieldType.NUMBER:
      return renderPreviewNumber(field.options as NumberFieldOptions);
    case FormFieldType.SELECT:
      return renderPreviewSelect(field.options as SelectFieldOptions, t, field.name);
    case FormFieldType.BOOLEAN:
      return renderPreviewBoolean(t);
    case FormFieldType.IMAGE:
      return renderPreviewImage(field.options as ImageFieldOptions, field.name);
    default:
      return <Input placeholder="…" />;
  }
}

function renderPreviewText(options: TextFieldOptions) {
  if (options.multiline) {
    return <TextArea placeholder={options.placeholder ?? '…'} />;
  }

  return <Input placeholder={options.placeholder ?? '…'} />;
}

function renderPreviewNumber(options: NumberFieldOptions) {
  const min = typeof options.min === 'number' ? options.min : undefined;
  const max = typeof options.max === 'number' ? options.max : undefined;
  const step = typeof options.step === 'number' ? options.step : undefined;

  return <Input type="number" placeholder="0" min={min} max={max} step={step} />;
}

function renderPreviewSelect(options: SelectFieldOptions, t: (key: string) => string, fieldName: string) {
  const items = options.options ?? [];
  return (
    <Select
      placeholder={t('preview.selectPlaceholder')}
      aria-label={fieldName}
      // Keyed by position: options may be empty or repeated while they are being edited.
      items={items.map((option, index) => ({ key: String(index), label: option }))}
    />
  );
}

function renderPreviewBoolean(t: (key: string) => string) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-default-500">{t('preview.booleanNo')}</span>
      <LabeledSwitch aria-label={t('preview.booleanLabel')} />
      <span className="text-xs text-default-500">{t('preview.booleanYes')}</span>
    </div>
  );
}

function renderPreviewImage(options: ImageFieldOptions, fieldName: string) {
  const max = isValidFormImageLimit(options.maxImages) ? options.maxImages : DEFAULT_FORM_IMAGES;
  return (
    <div className="flex flex-col gap-3">
      <ImagePickerButtons label={fieldName} multiple={max > 1} isDisabled onFiles={() => undefined} />
      <ImageCount added={0} max={max} />
    </div>
  );
}
