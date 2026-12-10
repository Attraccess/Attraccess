import { ResourceFlowNodeType } from '@attraccess/application-models';
import { findMeterStartRefusals, meterStartRefusal } from './meter-start-refusals';
import type { MeteringStore } from './metering-store.port';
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

describe('findMeterStartRefusals', () => {
  const meterRow = (id: number, creditsPerUnit: number) => ({
    id,
    name: `Meter ${id}`,
    creditsPerUnit,
    allocation: 'own',
  });
  const storeWith = (...meters: ReturnType<typeof meterRow>[]) =>
    ({
      listMeters: jest.fn().mockResolvedValue(meters),
      findDefinitionFlow: jest.fn().mockResolvedValue(flow(false)),
    }) as unknown as MeteringStore & { findDefinitionFlow: jest.Mock };

  it('never loads the flow for meters without a rate', async () => {
    const store = storeWith(meterRow(1, 0), meterRow(2, 0));
    expect(await findMeterStartRefusals(store, 7)).toEqual([]);
    expect(store.findDefinitionFlow).not.toHaveBeenCalled();
  });

  it('loads the flow once for all billed meters and skips the unpriced ones', async () => {
    const store = storeWith(meterRow(1, 2), meterRow(2, 0), meterRow(3, 3));
    const refusals = await findMeterStartRefusals(store, 7);
    expect(refusals.map((refusal) => refusal.meterName)).toEqual(['Meter 1', 'Meter 3']);
    expect(store.findDefinitionFlow).toHaveBeenCalledTimes(1);
    expect(store.findDefinitionFlow).toHaveBeenCalledWith(7);
  });
});
