import type { EnumValue, PropertyViewProps } from '../ScalarPropertyInputs';
import { ColorPropertyInput } from './ColorPropertyInput';
import { ColorTemperaturePropertyInput } from './ColorTemperaturePropertyInput';
import { DurationPropertyInput } from './DurationPropertyInput';
import { GenericSliderPropertyInput } from './GenericSliderPropertyInput';
import { ModeSelectPropertyInput } from './ModeSelectPropertyInput';
import { NoticePropertyInput } from './NoticePropertyInput';
import { PositionPropertyInput } from './PositionPropertyInput';

/** Renders the widget a property's `controlKind` asks for; call only when `supportsControlKind` holds. */
export function ControlKindPropertyInput<TValue>(
  props: PropertyViewProps<TValue> & { enumLabel: (item: EnumValue) => string },
) {
  switch (props.schema.controlKind) {
    case 'slider':
      return <GenericSliderPropertyInput {...props} />;
    case 'position':
      return <PositionPropertyInput {...props} />;
    case 'colorTemperature':
      return <ColorTemperaturePropertyInput {...props} />;
    case 'color':
      return <ColorPropertyInput {...props} />;
    case 'modeSelect':
      return <ModeSelectPropertyInput {...props} />;
    case 'duration':
      return <DurationPropertyInput {...props} />;
    case 'notice':
      return <NoticePropertyInput {...props} />;
    default:
      return null;
  }
}
