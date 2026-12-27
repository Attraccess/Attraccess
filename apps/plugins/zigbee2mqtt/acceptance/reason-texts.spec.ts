// The app shows a reason code with the text core has for it; without one the person reads the code itself.
import { knownDeviceReasonText } from '../../../../libs/application-models/src/lib/device-reason-text';
import { REASONS } from '../backend/reasons';

it.each(REASONS)('the app has a text for "%s" in both languages', (code) => {
  const text = knownDeviceReasonText(code);
  expect(text?.en).toBeTruthy();
  expect(text?.de).toBeTruthy();
});
