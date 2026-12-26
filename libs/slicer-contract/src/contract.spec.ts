import { isCompatibleContract, slicerCaCertificate, SLICER_CONTRACT_VERSION } from './constants';
import { decodeSliceRequest, encodeSliceRequest, frameHeaderBytes, MAX_HEADER_BYTES } from './frame';
import type { SliceHeader } from './types';

const header: SliceHeader = {
  machine: { name: 'm', vendor: 'BBL' },
  process: { name: 'p' },
  filaments: [{ name: 'f' }],
  output: '3mf',
  limits: { timeoutSeconds: 1, maxUnpackedBytes: 2, maxTriangles: 3 },
};

describe('slicer contract', () => {
  it('carries the header and the plate in one body', () => {
    const decoded = decodeSliceRequest(encodeSliceRequest(header, Buffer.from('PK-plate')));
    expect(decoded?.header).toEqual(header);
    expect(decoded?.plate.toString()).toBe('PK-plate');
  });

  it('refuses a body that is not framed', () => {
    for (const body of [Buffer.alloc(0), Buffer.from([0, 0, 0, 9, 1]), Buffer.from([0, 0, 0, 1, 0x7b, 0x50])])
      expect(decodeSliceRequest(body)).toBeNull();
  });

  it('limits the header and needs a plate behind it', () => {
    const prefix = (length: number) => {
      const bytes = Buffer.alloc(4);
      bytes.writeUInt32BE(length);
      return bytes;
    };
    expect(frameHeaderBytes(prefix(10), 15)).toBe(10);
    expect(frameHeaderBytes(prefix(10), 14)).toBeNull();
    expect(frameHeaderBytes(prefix(MAX_HEADER_BYTES), Infinity)).toBe(MAX_HEADER_BYTES);
    expect(frameHeaderBytes(prefix(MAX_HEADER_BYTES + 1), Infinity)).toBeNull();
    expect(frameHeaderBytes(Buffer.alloc(3), 100)).toBeNull();
  });

  it('speaks to the same major version only, and derives its own certificate', () => {
    expect(isCompatibleContract(SLICER_CONTRACT_VERSION)).toBe(true);
    expect(isCompatibleContract('1.7')).toBe(true);
    expect(isCompatibleContract('2.0')).toBe(false);
    expect(slicerCaCertificate('t'.repeat(40))).toContain('BEGIN CERTIFICATE');
  });
});
