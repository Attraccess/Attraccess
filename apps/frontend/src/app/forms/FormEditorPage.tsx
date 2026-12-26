import { useParams } from 'react-router-dom';
import { NotFound } from '../not-found';
import { FormEditor } from './editor/FormEditor';
import { StoredFormEditor } from './editor/StoredFormEditor';

/** Creates and edits a form of any scope, shows where it applies and its submissions. */
export function FormEditorPage() {
  const { formId } = useParams<{ formId: string }>();

  if (!formId || formId === 'new') {
    return <FormEditor key="new" />;
  }
  if (!/^\d+$/.test(formId) || Number(formId) <= 0) {
    return <NotFound />;
  }
  // Keyed, so no values, errors or other editor state carry over from one form to another.
  return <StoredFormEditor key={Number(formId)} formId={Number(formId)} />;
}
