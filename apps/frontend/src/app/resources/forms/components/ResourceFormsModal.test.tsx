import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FormFieldType, type FormResponseDto } from '@attraccess/react-query-client';
import { ResourceFormsModal } from './ResourceFormsModal';
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({ useTranslations: () => ({ t: (key: string) => key }) }))()),
}));
afterEach(cleanup);
function form(fields: Partial<FormResponseDto['fields'][number]>[]): FormResponseDto {
  return {
    id: 7,
    name: 'Safety',
    fields: fields.map((field, index) => ({
      id: index + 1,
      name: 'Field',
      type: FormFieldType.TEXT,
      isRequired: false,
      ...field,
    })),
  } as FormResponseDto;
}
it('validates required text and booleans, then submits typed answers while omitting optional empty fields', async () => {
  const submit = vi.fn();
  const forms = [
    form([
      { name: 'Description', isRequired: true, options: { placeholder: 'Describe check' } },
      { name: 'Temperature', type: FormFieldType.NUMBER, options: { min: 0, max: 100, step: 0.5 } },
      { name: 'Confirmed', type: FormFieldType.BOOLEAN, isRequired: true },
      { name: 'Optional', options: { multiline: true, placeholder: 'Optional note' } },
    ]),
  ];
  render(
    <ResourceFormsModal resourceId={1} isOpen action="start" forms={forms} onSubmit={submit} onCancel={vi.fn()} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'modal.submit' }));
  expect(await screen.findByText('modal.fieldRequired')).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.change(screen.getByPlaceholderText('Describe check'), { target: { value: 'Checked guards' } });
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '21.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'modal.submit' }));
  expect(await screen.findByText('modal.booleanRequired')).toBeTruthy();
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.click(screen.getByRole('button', { name: 'modal.submit' }));
  expect(submit).toHaveBeenCalledWith([
    {
      formId: 7,
      answers: [
        { fieldId: 1, value: 'Checked guards' },
        { fieldId: 2, value: 21.5 },
        { fieldId: 3, value: true },
      ],
    },
  ]);
});
it('deduplicates select choices and submits the selected option', async () => {
  const submit = vi.fn();
  const forms = [
    form([
      { name: 'Choice', type: FormFieldType.SELECT, isRequired: true, options: [' First ', '', 'First', 'Second'] },
    ]),
  ];
  render(
    <ResourceFormsModal resourceId={1} isOpen action="takeover" forms={forms} onSubmit={submit} onCancel={vi.fn()} />,
  );
  expect(await screen.findByText('modal.title.takeover')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Choice$/ }));
  expect(await screen.findAllByRole('option')).toHaveLength(2);
  fireEvent.click(screen.getByRole('option', { name: 'Second' }));
  fireEvent.click(screen.getByRole('button', { name: 'modal.submit' }));
  expect(submit).toHaveBeenCalledWith([{ formId: 7, answers: [{ fieldId: 1, value: 'Second' }] }]);
});
it('clears values on close and supports cancel and end-session forms', async () => {
  const submit = vi.fn();
  const cancel = vi.fn();
  const forms = [form([{ options: { multiline: true, placeholder: 'End notes' } }])];
  const view = render(
    <ResourceFormsModal resourceId={1} isOpen action="end" forms={forms} onSubmit={submit} onCancel={cancel} />,
  );
  fireEvent.change(await screen.findByPlaceholderText('End notes'), { target: { value: 'Finished' } });
  fireEvent.click(screen.getByRole('button', { name: 'modal.submit' }));
  expect(submit).toHaveBeenCalledWith([{ formId: 7, answers: [{ fieldId: 1, value: 'Finished' }] }]);
  fireEvent.click(screen.getByRole('button', { name: 'modal.cancel' }));
  expect(cancel).toHaveBeenCalledOnce();
  view.rerender(
    <ResourceFormsModal resourceId={1} isOpen={false} action="end" forms={forms} onSubmit={submit} onCancel={cancel} />,
  );
  view.rerender(
    <ResourceFormsModal resourceId={1} isOpen action="end" forms={forms} onSubmit={submit} onCancel={cancel} />,
  );
  await waitFor(() => expect(screen.getByPlaceholderText('End notes')).toHaveValue(''));
});
it('disables empty select lists and includes optional false boolean answers', async () => {
  const submit = vi.fn();
  render(
    <ResourceFormsModal
      resourceId={1}
      isOpen
      action="start"
      forms={[form([{ name: 'Empty', type: FormFieldType.SELECT, options: null }, { type: FormFieldType.BOOLEAN }])]}
      onSubmit={submit}
      onCancel={vi.fn()}
    />,
  );
  expect(await screen.findByRole('button', { name: /Empty$/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'modal.submit' }));
  expect(submit).toHaveBeenCalledWith([{ formId: 7, answers: [{ fieldId: 2, value: false }] }]);
});
it('flags every unanswered required field across several forms at once and scrolls to the first', async () => {
  const submit = vi.fn();
  const scrollIntoView = vi.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  const second = form([{ name: 'Second', isRequired: true }]);
  const forms = [
    { ...form([{ name: 'First', isRequired: true }]), id: 1 },
    { ...second, id: 2, fields: [{ ...second.fields[0], id: 11 }] },
  ];
  render(
    <ResourceFormsModal resourceId={1} isOpen action="start" forms={forms} onSubmit={submit} onCancel={vi.fn()} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'modal.submit' }));
  await waitFor(() => expect(screen.getAllByText('modal.fieldRequired')).toHaveLength(2));
  expect(submit).not.toHaveBeenCalled();
  await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
  expect((scrollIntoView.mock.contexts[0] as HTMLElement).dataset.formFieldId).toBe('1');
});

it('says at an empty required choice that it is missing, until one is chosen', async () => {
  const submit = vi.fn();
  const forms = [form([{ name: 'Choice', type: FormFieldType.SELECT, isRequired: true, options: ['First'] }])];
  render(
    <ResourceFormsModal resourceId={1} isOpen action="start" forms={forms} onSubmit={submit} onCancel={vi.fn()} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'modal.submit' }));
  expect(await screen.findByText('modal.fieldRequired')).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Choice$/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'First' }));
  await waitFor(() => expect(screen.queryByText('modal.fieldRequired')).toBeNull());
});

it.each([
  ['a choice that is not offered any more', ['First'], 'modal.selectInvalid'],
  ['a choice without options', [], 'modal.selectUnavailable'],
])('shows the error of %s', async (_case, options, message) => {
  const forms = [form([{ name: 'Choice', type: FormFieldType.SELECT, options }])];
  render(
    <ResourceFormsModal
      resourceId={1}
      isOpen
      action="start"
      forms={forms}
      initialSubmissions={[{ formId: 7, answers: [{ fieldId: 1, value: 'Gone' }] }]}
      onSubmit={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'modal.submit' }));
  expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
  expect(document.querySelector('[data-slot="field-error"]')?.textContent).toBe(message);
});

it('says of a required choice without options that there are none, not that one is missing', async () => {
  const forms = [form([{ name: 'Choice', type: FormFieldType.SELECT, isRequired: true, options: [] }])];
  render(
    <ResourceFormsModal resourceId={1} isOpen action="start" forms={forms} onSubmit={vi.fn()} onCancel={vi.fn()} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'modal.submit' }));
  await waitFor(() =>
    expect(document.querySelector('[data-slot="field-error"]')?.textContent).toBe('modal.selectUnavailable'),
  );
});
