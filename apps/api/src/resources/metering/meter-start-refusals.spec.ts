import { ResourceFlowNodeType } from '@attraccess/application-models';
import { meterStartRefusal } from './meter-start-refusals';
import { meterDefinitionFromFlow } from './metering-definition';

type Flow = Parameters<typeof meterDefinitionFromFlow>[1];

/** A metered start/collect setup; `flowEnabled` says whether the flow holding it is switched on. */
function flow(flowEnabled: boolean): Flow {
  const node = (id: string, type: ResourceFlowNodeType) => ({ id, type, data: { meterId: 1 }, flowEnabled });
  return {
    allNodes: [
      node('s', ResourceFlowNodeType.INPUT_METERING_START),
      node('r', ResourceFlowNodeType.OUTPUT_METERING_READY),
      node('c', ResourceFlowNodeType.INPUT_METERING_COLLECT),
      node('p', ResourceFlowNodeType.OUTPUT_METERING_REPORT),
    ],
    edges: [
      { source: 's', target: 'r' },
      { source: 'c', target: 'p' },
    ],
  } as unknown as Flow;
}

const billed = { meterId: 1, name: 'Energy', creditsPerUnit: 2 };

describe('meterStartRefusal', () => {
  it('lets a billed meter start when its flows run', () => {
    expect(meterStartRefusal(billed, meterDefinitionFromFlow(1, flow(true)))).toBeNull();
  });

  it('refuses a billed meter whose connected flow is switched off, as a start would never be acknowledged', () => {
    expect(meterStartRefusal(billed, meterDefinitionFromFlow(1, flow(false)))).toEqual({
      code: 'METER_NOT_CONFIGURED',
      meterId: 1,
      meterName: 'Energy',
      problems: ['start-switched-off'],
    });
  });

  it('only tracks a meter without a rate, whatever its flows do', () => {
    expect(meterStartRefusal({ ...billed, creditsPerUnit: 0 }, meterDefinitionFromFlow(1, flow(false)))).toBeNull();
  });

  it('names the setup problems of a meter that is not connected at all', () => {
    expect(meterStartRefusal(billed, meterDefinitionFromFlow(1, { allNodes: [], edges: [] }))?.problems).toEqual([
      'start-trigger-missing',
      'collect-trigger-missing',
    ]);
  });
});
