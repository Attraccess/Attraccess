import { deriveResourceStatus } from './resource-status';

describe('deriveResourceStatus', () => {
  const facts = { inMaintenance: false, outOfOrder: false, activeSessionCount: 0 };

  it('is free without sessions, maintenance or health problems', () => {
    expect(deriveResourceStatus(facts)).toBe('free');
  });

  it('is in use while a session runs', () => {
    expect(deriveResourceStatus({ ...facts, activeSessionCount: 2 })).toBe('in_use');
  });

  it('is out of order when unhealthy, also while a session runs', () => {
    expect(deriveResourceStatus({ ...facts, outOfOrder: true })).toBe('out_of_order');
    expect(deriveResourceStatus({ ...facts, outOfOrder: true, activeSessionCount: 1 })).toBe('out_of_order');
  });

  it('ranks maintenance above everything else', () => {
    expect(deriveResourceStatus({ inMaintenance: true, outOfOrder: true, activeSessionCount: 1 })).toBe('maintenance');
    expect(deriveResourceStatus({ ...facts, inMaintenance: true })).toBe('maintenance');
  });
});
