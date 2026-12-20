import { useTranslations } from '@attraccess/plugins-frontend-ui';
import en from '../translations/editor/en.json';
import de from '../translations/editor/de.json';

/** The texts of the MQTT server editor: the cards, the status chip, the test and the create wizard. */
export const useEditorTranslations = () => useTranslations({ en, de });
