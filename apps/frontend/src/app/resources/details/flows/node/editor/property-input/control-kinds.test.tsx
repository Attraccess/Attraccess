import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { PropertyInput, type Property } from './index';
import { initializeValue, isValueValid } from './schema-values';

vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
}));
vi.mock('../../../../../../../components/mqttServerSelect', () => ({ MqttServerSelect: () => null }));
vi.mock('../../../../../../../components/companionDeviceSelect', () => ({ CompanionDeviceSelect: () => null }));
vi.mock('../../../../../../mqtt/servers/CreateMqttServerForm', () => ({ CreateMqttServerForm: () => null }));
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
});

function Editor({
  schema,
  initial,
  isRequired = false,
}: {
  schema: Property<unknown>;
  initial: unknown;
  isRequired?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <PropertyInput
        nodeType="plugin.matter.set"
        name="value"
        schema={schema}
        value={value}
        onChange={setValue}
        tNodeTranslations={(key) => key}
        isRequired={isRequired}
      />
      <output aria-label="Saved value">{JSON.stringify(value) ?? 'undefined'}</output>
    </>
  );
}

const saved = () => screen.getByLabelText('Saved value');

describe('control kinds', () => {
  it('renders a slider with its unit and changes the value in steps of multipleOf', async () => {
    const user = userEvent.setup();
    render(
      <Editor
        schema={{
          type: 'number',
          title: 'Brightness',
          controlKind: 'slider',
          minimum: 0,
          maximum: 100,
          multipleOf: 5,
          unit: '%',
        }}
        initial={50}
      />,
    );
    expect(screen.getByText('50 %')).toBeInTheDocument();
    const slider = screen.getByRole('slider');
    await user.click(slider);
    await user.keyboard('{ArrowRight}');
    expect(saved()).toHaveTextContent('55');
    expect(screen.getByText('55 %')).toBeInTheDocument();
  });

  it('renders a position as a 0–100 % slider', async () => {
    const user = userEvent.setup();
    render(<Editor schema={{ type: 'number', title: 'Lift', controlKind: 'position' }} initial={undefined} />);
    expect(screen.getByText('0 %')).toBeInTheDocument();
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('max', '100');
    await user.click(slider);
    await user.keyboard('{End}');
    expect(saved()).toHaveTextContent('100');
  });

  it('renders a colour temperature in kelvin with default bounds', async () => {
    const user = userEvent.setup();
    render(
      <Editor
        schema={{ type: 'integer', title: 'Colour temperature', controlKind: 'colorTemperature' }}
        initial={4000}
      />,
    );
    expect(screen.getByText('4000 K')).toBeInTheDocument();
    const slider = screen.getByRole('slider');
    expect(slider).toHaveAttribute('min', '2000');
    expect(slider).toHaveAttribute('max', '6500');
    expect(screen.getByText('nodes.genericConfig.colorTemperature.warm')).toBeInTheDocument();
    await user.click(slider);
    await user.keyboard('{Home}');
    expect(saved()).toHaveTextContent('2000');
  });

  it('edits a colour as lower-case hex', async () => {
    const user = userEvent.setup();
    render(<Editor schema={{ type: 'string', title: 'Colour', controlKind: 'color' }} initial="#ff0000" />);
    expect(screen.getByRole('button', { name: 'nodes.genericConfig.color.pick' })).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: 'Colour' });
    expect(field).toHaveValue('#FF0000');
    await user.clear(field);
    await user.type(field, '00FF00');
    await user.tab();
    expect(saved()).toHaveTextContent('"#00ff00"');
  });

  it('shows oneOf choices of a mode select as radio buttons and keeps the const type', async () => {
    const user = userEvent.setup();
    render(
      <Editor
        schema={{
          type: 'integer',
          title: 'Mode',
          controlKind: 'modeSelect',
          oneOf: [
            { const: 0, title: 'Off' },
            { const: 3, title: 'Heat' },
          ],
        }}
        initial={0}
      />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Mode' });
    expect(within(group).getByRole('radio', { name: 'Off' })).toBeChecked();
    expect(screen.queryByRole('button', { name: /Mode/ })).not.toBeInTheDocument();
    await user.click(within(group).getByRole('radio', { name: 'Heat' }));
    expect(saved()).toHaveTextContent(/^3$/);
  });

  it('converts a duration to seconds for the chosen unit', async () => {
    const user = userEvent.setup();
    render(<Editor schema={{ type: 'integer', title: 'Duration', controlKind: 'duration' }} initial={120} />);
    const field = screen.getByRole('textbox', { name: 'Duration' });
    expect(field).toHaveValue('2');
    await user.clear(field);
    await user.type(field, '5');
    await user.tab();
    expect(saved()).toHaveTextContent(/^300$/);

    await user.click(screen.getByRole('button', { name: /nodes.genericConfig.duration.unit/ }));
    await user.click(await screen.findByRole('option', { name: 'nodes.genericConfig.duration.hours' }));
    expect(saved()).toHaveTextContent(/^18000$/);
    expect(field).toHaveValue('5');
  });

  it('keeps a duration within its limits when the unit changes', async () => {
    const user = userEvent.setup();
    const schema = { type: 'integer', title: 'Timeout', controlKind: 'duration', minimum: 1, maximum: 86_400 } as const;
    render(<Editor schema={schema} initial={30} />);
    await user.click(screen.getByRole('button', { name: /nodes.genericConfig.duration.unit/ }));
    await user.click(await screen.findByRole('option', { name: 'nodes.genericConfig.duration.hours' }));
    expect(saved()).toHaveTextContent(/^86400$/);
    expect(screen.getByRole('textbox', { name: 'Timeout' })).toHaveValue('24');
  });

  it('renders a notice as an alert that holds no value and never blocks saving', () => {
    const schema: Property<unknown> = {
      type: 'string',
      readOnly: true,
      title: 'Battery device',
      description: 'Changes reach the lock on its next check-in.',
      controlKind: 'notice',
      noticeStatus: 'warning',
    };
    render(<Editor schema={schema} initial={undefined} />);
    const notice = screen.getByRole('note', { name: 'Battery device' });
    expect(notice).toHaveAttribute('data-slot', 'alert-root');
    expect(within(notice).getByText('Changes reach the lock on its next check-in.')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    const config: Property<unknown> = { type: 'object', properties: { notice: schema }, required: ['notice'] };
    const initial = initializeValue(config, {}, true);
    expect(initial).toEqual({});
    expect(isValueValid(config, initial, true)).toBe(true);
  });

  it('uses the translations of the UI language for titles and oneOf titles', () => {
    useTranslationState.setState({ language: 'de' });
    render(
      <Editor
        schema={{
          type: 'string',
          title: 'Mode',
          description: 'How the device runs',
          translations: { de: { title: 'Modus', description: 'Wie das Gerät läuft' } },
          controlKind: 'modeSelect',
          oneOf: [{ const: 'auto', title: 'Automatic', translations: { de: { title: 'Automatisch' } } }],
        }}
        initial="auto"
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Modus' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Automatisch' })).toBeInTheDocument();
    expect(screen.getByText('Wie das Gerät läuft')).toBeInTheDocument();
  });

  it('translates plain fields too and falls back to title in other languages', () => {
    const schema: Property<unknown> = { type: 'string', title: 'Name', translations: { de: { title: 'Name (DE)' } } };
    const { unmount } = render(<Editor schema={schema} initial="x" />);
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    unmount();
    useTranslationState.setState({ language: 'de' });
    render(<Editor schema={schema} initial="x" />);
    expect(screen.getByRole('textbox', { name: 'Name (DE)' })).toBeInTheDocument();
  });

  it('renders the old inputs for schemas without hints or with a hint that does not fit the type', () => {
    render(
      <>
        <Editor schema={{ type: 'number', title: 'Plain number', minimum: 0, maximum: 100 }} initial={5} />
        <Editor schema={{ type: 'string', title: 'Wrong kind', controlKind: 'slider' }} initial="a" />
        <Editor schema={{ type: 'string', title: 'Read only', readOnly: true }} initial="b" />
      </>,
    );
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Plain number/ })).toHaveValue('5');
    expect(screen.getByRole('textbox', { name: 'Wrong kind' })).toHaveValue('a');
    expect(screen.getByRole('textbox', { name: 'Read only' })).toHaveValue('b');
  });
});
