import { ApiError } from '../api-error';
import { assertWritable, WRITE_DENIED_CLUSTERS } from './write-guard';

const FAN_CONTROL = 0x0202;
const OPERATIONAL_CREDENTIALS = 0x003e;

function refusal(target: { clusterId: number; attributeId: number }): unknown {
  try {
    assertWritable(target);
    return null;
  } catch (error) {
    return error;
  }
}

describe('assertWritable', () => {
  it('lets the profile attributes through', () => {
    expect(refusal({ clusterId: FAN_CONTROL, attributeId: 0x0000 })).toBeNull();
    expect(refusal({ clusterId: FAN_CONTROL, attributeId: 0x0002 })).toBeNull();
  });

  it.each([...WRITE_DENIED_CLUSTERS].map((clusterId) => [clusterId.toString(16), clusterId]))(
    'refuses every attribute of the security cluster 0x%s',
    (_hex, clusterId) => {
      for (const attributeId of [0x0000, 0x0002, 0x0003]) {
        const error = refusal({ clusterId, attributeId });
        expect(error).toBeInstanceOf(ApiError);
        expect(error).toMatchObject({ code: 'validation_failed' });
      }
    },
  );

  it('refuses the forwarded fabric counts, other clusters and global attributes', () => {
    expect(refusal({ clusterId: OPERATIONAL_CREDENTIALS, attributeId: 0x0003 })).toBeInstanceOf(ApiError);
    expect(refusal({ clusterId: 0x0028, attributeId: 0x0005 })).toBeInstanceOf(ApiError);
    expect(refusal({ clusterId: 0xfc00, attributeId: 0x0000 })).toBeInstanceOf(ApiError);
    expect(refusal({ clusterId: FAN_CONTROL, attributeId: 0xfffc })).toBeInstanceOf(ApiError);
  });
});
