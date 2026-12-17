import {
  cc100IdentityOutput,
  fw28Revisions,
  fw31IdentityOutput,
  fw31Model,
  fw31OsRelease,
  fw31Revisions,
} from '../fixtures/fw31-identity';
import { controllerSupport, WAGO_9402_REFUSAL } from './controller-support';

describe('controller support for delivery', () => {
  it.each(['751-9301', '751-9401', '751-9403'] as const)('accepts a %s on 04.09.01(31)', (model) =>
    expect(controllerSupport(cc100IdentityOutput(model), '31')).toEqual({
      supported: true,
      reason: 'supported',
      variant: model,
      firmware: '04.09.01(31)',
    }),
  );

  it('names found and required firmware with the variant (the original 751-9402 report on FW28 is refused by model)', () => {
    expect(controllerSupport(cc100IdentityOutput('751-9403', fw28Revisions), '31')).toEqual({
      supported: false,
      reason: 'unsupported-firmware',
      variant: '751-9403',
      firmware: '04.06.03(28)',
      message:
        'Firmware 04.06.03(28) found on this 751-9403; 04.09.01(31) is required. Update the controller firmware, restart it, and start a new commissioning session.',
    });
    expect(controllerSupport(cc100IdentityOutput('751-9402', fw28Revisions), '31')).toMatchObject({
      reason: 'unsupported-model',
      variant: '751-9402',
      firmware: '04.06.03(28)',
      message: WAGO_9402_REFUSAL,
    });
  });

  it('refuses the 751-9402 on FW31 too, with the coprocessor reason', () =>
    expect(controllerSupport(cc100IdentityOutput('751-9402'), '31')).toMatchObject({
      supported: false,
      reason: 'unsupported-model',
      message:
        'WAGO 751-9402 detected. Its onboard I/O is run by a coprocessor whose interface Attraccess cannot use yet; commissioning is not supported for this model.',
    }));

  it('quotes an unrecognised model and compatible entry', () =>
    expect(controllerSupport(fw31IdentityOutput(fw31OsRelease, fw31Revisions, 'CC100-751-9999\0'), '31')).toMatchObject(
      {
        reason: 'unrecognised-model',
        variant: null,
        message:
          "Controller model could not be recognised (model 'CC100-751-9999', compatible 'wago,stm32mp151-cc100-751_9301-1011'). Attraccess commissions WAGO CC100 751-9301, 751-9401 and 751-9403 only.",
      },
    ));

  it('says when the identity could not be read at all', () =>
    expect(controllerSupport('garbage', '31')).toMatchObject({ reason: 'unreadable', variant: null }));

  it('refuses a misconfigured server baseline', () =>
    expect(controllerSupport(fw31IdentityOutput(), '30')).toMatchObject({ reason: 'baseline', variant: '751-9301' }));

  it('flags FW31 revisions on a non-FW31 system release', () =>
    expect(
      controllerSupport(
        fw31IdentityOutput(fw31OsRelease.replace('2024.12.0', '2023.10.0'), fw31Revisions, fw31Model),
        '31',
      ),
    ).toMatchObject({
      reason: 'unsupported-firmware',
      message: expect.stringContaining('reports firmware 04.09.01(31), but its system release does not match'),
    }));

  it('never quotes identity bytes that are not printable', () =>
    expect(
      controllerSupport(fw31IdentityOutput(fw31OsRelease, fw31Revisions, 'CC100-\x1b[31m\0'), '31'),
    ).toMatchObject({ message: expect.stringContaining("model 'unreadable'") }));
});
