// The node dialog: Input | Settings | Output, the run data views and the view-only mode.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FlowTestStateDto, ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NodeEditor } from '../index';
import { NodeRunDataContext } from '../../../editSession/nodeRunDataContext';
import { createNodeRunDataStore } from '../../../editSession/nodeRunDataStore';
import type { NodeRunData } from '../../../editSession/nodeRunData';
import { FlowEditSessionContext, type FlowEditSessionContextType } from '../../../editSession/flowEditSessionContext';
import { TEMPLATE_PATH_MIME } from '../../../insertValue/templatePathDrag';

const mocks = vi.hoisted(() => ({
  // Stable: the editor re-initialises its form whenever the node data or the schema resolver changes.
  current: { data: {} },
  resolve: { mutateAsync: () => Promise.reject(new Error('not dynamic')) },
  flow: {
    updateNodeData: vi.fn(),
    loadInputFor: vi.fn(() => Promise.resolve()),
    resourceId: 1,
    owner: { kind: 'resource', resourceId: 1, flowId: 3 },
    readOnly: false,
  },
  // The real modal, to check what names the dialog; the stand-in keeps the other tests free of its focus handling.
  realModal: false,
}));
vi.mock('../../../../../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('@xyflow/react', () => ({ useNodeId: () => 'node', useNodesData: () => mocks.current }));
vi.mock('../../../context/flowContext', () => ({ useFlowContext: () => mocks.flow }));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceFlowNodeType: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceFlowNodeType,
  useGetBillingConfiguration: () => ({ data: { minorUnit: 2 } }),
  useResolveGlobalFlowNodeSchema: () => mocks.resolve,
  useResolveNodeSchema: () => mocks.resolve,
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>();
  return {
    ...actual,
    StandardModal: (props: React.ComponentProps<typeof actual.StandardModal>) =>
      mocks.realModal ? (
        <actual.StandardModal {...props} />
      ) : props.isOpen ? (
        <div>{props.children as React.ReactNode}</div>
      ) : null,
  };
});

const schema = (isInput = false, allowsTemplate = false) =>
  ({
    type: 'plugin.example.node',
    isInput,
    configSchema: { properties: { name: { type: 'string', title: 'Name', allowsTemplate } } },
  }) as unknown as ResourceFlowNodeSchemaDto;

const AT = '2026-12-20T14:05:00';

const widthListeners = new Set<() => void>();

function setWide(wide: boolean) {
  window.matchMedia = vi.fn().mockImplementation((media: string) => ({
    matches: wide,
    media,
    addEventListener: (_type: string, listener: () => void) => widthListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => widthListeners.delete(listener),
  })) as unknown as typeof window.matchMedia;
}

/** The window crosses 1024px while the dialog is open. */
function resizeTo(wide: boolean) {
  setWide(wide);
  act(() => widthListeners.forEach((listener) => listener()));
}

const cancelTest = vi.fn(() => Promise.resolve());

async function open(
  options: {
    runData?: NodeRunData;
    isInput?: boolean;
    test?: Partial<FlowTestStateDto>;
    isStartingTest?: boolean;
    /** The "Name" setting takes expressions. */
    allowsTemplate?: boolean;
  } = {},
) {
  const user = userEvent.setup();
  const session = {
    test: options.test ? (options.test as FlowTestStateDto) : null,
    isStartingTest: options.isStartingTest ?? false,
    cancelTest,
  } as unknown as FlowEditSessionContextType;
  const byNode = createNodeRunDataStore({
    test: new Map(options.runData ? [['node', options.runData]] : []),
    recorded: new Map(),
  });
  render(
    <FlowEditSessionContext.Provider value={session}>
      <NodeRunDataContext.Provider value={byNode}>
        <NodeEditor schema={schema(options.isInput, options.allowsTemplate)} tNodeTranslations={(key) => key}>
          {(onOpen) => <button onClick={onOpen}>Open</button>}
        </NodeEditor>
      </NodeRunDataContext.Provider>
    </FlowEditSessionContext.Provider>,
  );
  await user.click(screen.getByRole('button', { name: 'Open' }));
  return user;
}

const inputColumn = () => screen.getByRole('region', { name: 'Input' });
const outputColumn = () => screen.getByRole('region', { name: 'Output' });
const settingsCard = () => document.querySelector<HTMLElement>('[data-cy="node-editor-settings"]') as HTMLElement;

beforeEach(() => {
  setWide(true);
  mocks.realModal = false;
  mocks.flow.readOnly = false;
  mocks.flow.loadInputFor.mockClear();
  cancelTest.mockClear();
});
afterEach(() => {
  cleanup();
  widthListeners.clear();
});

describe('node dialog layout', () => {
  it('shows the data zones beside a raised settings card that holds the title and buttons from 1024px', async () => {
    await open();
    const card = settingsCard();
    expect(card).toContainElement(screen.getByRole('textbox', { name: 'Name' }));
    expect(card).toContainElement(screen.getByRole('heading', { name: 'plugin.example.node' }));
    expect(card).toContainElement(screen.getByRole('button', { name: 'Apply' }));
    expect(card).toContainElement(screen.getByRole('button', { name: 'Cancel' }));
    expect(within(inputColumn()).getByRole('heading', { name: 'Input' })).toBeInTheDocument();
    expect(within(outputColumn()).getByRole('heading', { name: 'Output' })).toBeInTheDocument();
    expect(card).not.toContainElement(inputColumn());
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('heads the settings card with the icon of the step, not a generic one', async () => {
    await open();
    const icon = settingsCard().querySelector('[data-cy="node-editor-icon"]');
    // The test step is a plugin node: the catalog shows plugin nodes with the puzzle icon.
    expect(icon).toHaveClass('lucide-puzzle');
  });

  it('shows tabs below 1024px with Settings selected first', async () => {
    setWide(false);
    const user = await open();
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Input' }));
    expect(screen.getByText('No data for this step yet.')).toBeInTheDocument();
  });

  it('tells that a trigger has no input and shows no Input zone', async () => {
    await open({ isInput: true });
    expect(within(settingsCard()).getByText('A trigger has no input.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Input' })).not.toBeInTheDocument();
    expect(outputColumn()).toBeInTheDocument();
  });

  it('hides the settings on the Input and Output tabs below 1024px but keeps the form mounted', async () => {
    setWide(false);
    const user = await open();
    await user.click(screen.getByRole('tab', { name: 'Output' }));
    expect(screen.getByRole('textbox', { name: 'Name', hidden: true })).not.toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Input' }));
    expect(screen.getByRole('textbox', { name: 'Name', hidden: true })).not.toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeVisible();
  });

  it('shows no Input tab for a trigger below 1024px', async () => {
    setWide(false);
    await open({ isInput: true });
    expect(screen.queryByRole('tab', { name: 'Input' })).not.toBeInTheDocument();
    expect(screen.getByText('A trigger has no input.')).toBeInTheDocument();
  });

  it('opens on the Settings tab again after it was closed on another tab', async () => {
    setWide(false);
    const user = await open();
    await user.click(screen.getByRole('tab', { name: 'Output' }));
    expect(screen.getByRole('tab', { name: 'Output' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeVisible();
  });

  it('keeps the settings form mounted when the width crosses 1024px while the dialog is open', async () => {
    const user = await open();
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.type(name, 'Lamp');

    resizeTo(false);
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name);
    expect(settingsCard()).toContainElement(name);

    resizeTo(true);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name);
    expect(settingsCard()).toContainElement(name);
    expect(name).toHaveValue('Lamp');
  });

  it.each([
    ['from 1024px', true],
    ['below 1024px', false],
  ])('is named by the title of the step %s', async (_width, wide) => {
    setWide(wide);
    mocks.realModal = true;
    await open();
    const dialog = await screen.findByRole('dialog', { name: 'plugin.example.node' });
    expect(dialog).not.toHaveAttribute('aria-label');
    expect(within(dialog).getByRole('heading', { name: 'plugin.example.node' })).toBeInTheDocument();
  });

  it('orders the columns Input, Settings, Output, with the Output beside the settings card', async () => {
    await open({ runData: { source: 'test', status: 'completed', at: AT, input: { a: 1 }, output: { b: 2 } } });
    const following = (node: Node, reference: Node) =>
      (reference.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(following(settingsCard(), inputColumn())).toBe(true);
    expect(following(outputColumn(), settingsCard())).toBe(true);
    expect(settingsCard()).not.toContainElement(outputColumn());
    expect(settingsCard()).not.toContainElement(inputColumn());
  });

  it('keeps the buttons outside the settings card below 1024px and names data tabs only by the tab', async () => {
    setWide(false);
    const user = await open();
    expect(settingsCard()).not.toContainElement(screen.getByRole('button', { name: 'Apply' }));
    await user.click(screen.getByRole('tab', { name: 'Output' }));
    expect(screen.getByText('Shown after a test.')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Output' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Input' }));
    expect(screen.getByText('No data for this step yet.')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Input' })).not.toBeInTheDocument();
  });

  it('shows the Tree/JSON toggle at the right above the data of the Input tab below 1024px', async () => {
    setWide(false);
    const user = await open({
      runData: { source: 'test', status: 'completed', at: AT, input: { payload: { count: 2 } } },
    });
    await user.click(screen.getByRole('tab', { name: 'Input' }));
    const panel = screen.getByRole('tabpanel', { name: 'Input' });
    expect(within(panel).queryByRole('heading', { name: 'Input' })).not.toBeInTheDocument();
    const json = within(panel).getByRole('radio', { name: 'JSON' });
    expect(json.closest('.self-end')).not.toBeNull();
    expect(within(panel).getByText('count')).toBeInTheDocument();
    await user.click(json);
    expect(within(panel).getByText(/"count": 2/)).toBeInTheDocument();
    expect(within(panel).queryByText('count')).not.toBeInTheDocument();
  });
});

describe('empty run data', () => {
  it('offers "Load input data" and tells what the output shows', async () => {
    const user = await open();
    expect(within(inputColumn()).getByText('No data for this step yet.')).toBeInTheDocument();
    expect(
      within(inputColumn()).getByText(/You can also type values such as \{\{resource\.name\}\} by hand/),
    ).toBeVisible();
    await user.click(within(inputColumn()).getByRole('button', { name: 'Load input data' }));
    expect(mocks.flow.loadInputFor).toHaveBeenCalledWith('node');
    expect(within(outputColumn()).getByText('Shown after a test.')).toBeInTheDocument();
  });

  const waitingForThisStep = {
    targetNodeId: 'node',
    claimedAt: null,
    finishedAt: null,
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  } as unknown as FlowTestStateDto;

  it('shows "Load input data" pending while a test for this step waits, with its warning, countdown and stop', async () => {
    const user = await open({ test: waitingForThisStep });
    const button = within(inputColumn()).getByRole('button', { name: /Load input data/ });
    expect(button).toHaveAttribute('data-pending', 'true');
    expect(within(inputColumn()).getByText('Waiting for an event to load the input of this step')).toBeInTheDocument();
    expect(within(inputColumn()).getByText(/A test really runs every step/)).toBeInTheDocument();
    expect(within(inputColumn()).getByRole('timer')).toHaveTextContent(/Waits 0[45]:\d\d more/);
    await user.click(within(inputColumn()).getByRole('button', { name: 'Stop test' }));
    expect(cancelTest).toHaveBeenCalledOnce();
  });

  it('does not show "Load input data" pending while a test of another step or the whole flow starts', async () => {
    await open({ isStartingTest: true, test: { ...waitingForThisStep, targetNodeId: 'other' } });
    const button = within(inputColumn()).getByRole('button', { name: 'Load input data' });
    expect(button).not.toHaveAttribute('data-pending', 'true');
    expect(within(inputColumn()).queryByRole('button', { name: 'Stop test' })).toBeNull();
  });
});

describe('run data', () => {
  const runData: NodeRunData = {
    source: 'test',
    status: 'completed',
    at: AT,
    input: { payload: { 'my key': 'value', count: 2 } },
    output: { done: true },
  };

  it('names the test the data comes from and switches between tree and JSON', async () => {
    const user = await open({ runData });
    expect(within(inputColumn()).getByText('From the test at 14:05')).toBeInTheDocument();
    expect(within(outputColumn()).getByText('Ran in the test at 14:05')).toBeInTheDocument();
    expect(within(inputColumn()).getByText('my key')).toBeInTheDocument();
    expect(within(inputColumn()).queryByText(/"my key": "value"/)).not.toBeInTheDocument();
    await user.click(within(inputColumn()).getByRole('radio', { name: 'JSON' }));
    expect(within(inputColumn()).getByText(/"my key": "value"/)).toBeInTheDocument();
    expect(within(inputColumn()).queryByText('my key')).not.toBeInTheDocument();
    expect(screen.getByText('Drag a value into a field or use “Insert value”.')).toBeInTheDocument();
  });

  it('reloads the input from the button next to its source line', async () => {
    const user = await open({ runData });
    await user.click(within(inputColumn()).getByRole('button', { name: 'Reload input data' }));
    expect(mocks.flow.loadInputFor).toHaveBeenCalledWith('node');
  });

  it('puts the value path of a dragged key on the drag', async () => {
    await open({ runData });
    const setData = vi.fn();
    const dataTransfer = { setData, effectAllowed: 'none' };
    fireEvent.dragStart(within(inputColumn()).getByText('my key'), { dataTransfer });
    expect(setData).toHaveBeenCalledWith(TEMPLATE_PATH_MIME, 'payload.[my key]');
    expect(setData).toHaveBeenCalledWith('text/plain', '{{payload.[my key]}}');
  });

  it('shows cut-short data only as JSON, without draggable keys', async () => {
    await open({ runData: { ...runData, inputTruncated: true } });
    expect(within(inputColumn()).getByText('The data was too large and was cut short.')).toBeInTheDocument();
    expect(within(inputColumn()).queryByRole('radio', { name: 'Tree' })).not.toBeInTheDocument();
    expect(within(inputColumn()).getByText(/"my key": "value"/)).toBeInTheDocument();
    expect(document.querySelector('[draggable="true"]')).toBeNull();
  });

  it('shows the text of a recorded payload up to the cut', async () => {
    await open({ runData: { source: 'recorded', at: AT, inputTruncated: true, inputText: '{"big":"aaa' } });
    expect(within(inputColumn()).getByText('The data was too large and was cut short.')).toBeInTheDocument();
    expect(within(inputColumn()).getByText('{"big":"aaa…')).toBeInTheDocument();
  });

  it('shows why a step failed and where a recorded run comes from', async () => {
    await open({
      runData: { source: 'recorded', status: 'failed', at: AT, input: {}, output: { error: 'Device offline' } },
    });
    expect(within(outputColumn()).getByRole('alert')).toHaveTextContent('Failed: Device offline');
    expect(within(outputColumn()).getByText('From the recorded run at 14:05')).toBeInTheDocument();
  });

  it('leaves the API error code out of the failure message', async () => {
    await open({
      runData: {
        source: 'test',
        status: 'failed',
        at: AT,
        input: {},
        output: { error: 'FLOW_EXECUTION_ERROR: Deliberate failure' },
      },
    });
    expect(within(outputColumn()).getByRole('alert')).toHaveTextContent(/^Failed: Deliberate failure$/);
  });
});

describe('tree of large data', () => {
  it('renders the keys below a collapsed key only once it is opened', async () => {
    const user = await open({
      runData: { source: 'test', at: AT, input: { payload: { device: { name: 'Lamp' } } } },
    });
    expect(within(inputColumn()).getByText('payload')).toBeInTheDocument();
    expect(within(inputColumn()).getByText('device')).toBeInTheDocument();
    expect(within(inputColumn()).queryByText('name')).not.toBeInTheDocument();

    await user.click(within(inputColumn()).getByText('device'));
    expect(await within(inputColumn()).findByText('name')).toBeInTheDocument();
  });

  it('shows the first 100 items of a level and counts the rest', async () => {
    const items = Array.from({ length: 250 }, (_, index) => `item ${index}`);
    await open({ runData: { source: 'test', at: AT, input: { items } } });
    expect(within(inputColumn()).getByText('"item 99"')).toBeInTheDocument();
    expect(within(inputColumn()).queryByText('"item 100"')).not.toBeInTheDocument();
    expect(within(inputColumn()).getByText('… 150 more')).toBeInTheDocument();
  });
});

describe('view only', () => {
  it('shows the settings disabled, no "Load input data", no drag hint and only Close', async () => {
    mocks.flow.readOnly = true;
    await open({ runData: { source: 'test', status: 'completed', at: AT, input: { a: 1 } } });
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload input data' })).not.toBeInTheDocument();
    expect(screen.queryByText('Drag a value into a field or use “Insert value”.')).not.toBeInTheDocument();
    expect(document.querySelector('[draggable="true"]')).toBeNull();
    cleanup();
    await open();
    expect(screen.queryByRole('button', { name: 'Load input data' })).not.toBeInTheDocument();
    expect(screen.queryByText(/by hand/)).not.toBeInTheDocument();
  });

  it('shows the value of a field taking expressions without "Insert value"', async () => {
    mocks.flow.readOnly = true;
    await open({ allowsTemplate: true });
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Insert value/ })).not.toBeInTheDocument();
    cleanup();
    mocks.flow.readOnly = false;
    await open({ allowsTemplate: true });
    expect(screen.getByRole('button', { name: 'Insert value: Name' })).toBeInTheDocument();
  });
});
