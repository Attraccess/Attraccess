import { useEffect, useEffectEvent } from 'react';
import { useToastMessage } from '../../../../../components/toastProvider';
import { usePluginsTranslations } from '../usePluginsTranslations';
import { type PluginRemovalNote, takePluginRemoval } from './removalNotice';

/**
 * Shows the toasts of a removal that reloaded the page (see {@link takePluginRemoval}): its success, and a warning
 * when the data could not be deleted completely.
 */
export function useRemovalNotice() {
  const { t } = usePluginsTranslations();
  const toast = useToastMessage();
  const reportRemoval = useEffectEvent((note: PluginRemovalNote) => {
    toast.success({ title: t('success.delete.title'), description: t('success.delete.description') });
    if (note.dataDeletionIncomplete.length > 0) {
      toast.warning({
        title: t('deleteConfirmation.dataIncomplete'),
        description: t('deleteConfirmation.dataIncompleteDescription', {
          plugins: note.dataDeletionIncomplete.join(', '),
        }),
      });
    }
  });
  // Once per page load: reading the note clears it.
  useEffect(() => {
    const note = takePluginRemoval();
    if (note) reportRemoval(note);
  }, []);
}
