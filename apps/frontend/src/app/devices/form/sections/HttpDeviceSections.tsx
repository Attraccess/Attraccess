import { ActionsSection } from './ActionsSection';
import { DeviceSection } from './DeviceSection';
import { HttpConnectionSection } from './HttpConnectionSection';
import { StatesSection } from './StatesSection';

/** What an HTTP device is made of: its address, what is read from it and what it can be told to do. */
export function HttpDeviceSections() {
  return (
    <>
      <DeviceSection />
      <HttpConnectionSection />
      <StatesSection />
      <ActionsSection />
    </>
  );
}
