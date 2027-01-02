import { open } from 'node:fs/promises';

/** A 751-9402 FW31 block as dumped from the controller: 22 descriptors, coprocessor ready and granting the lock. */
export function block(
  options: { owner?: number; version?: number; lockGrant?: number; fault?: boolean; hostState?: number } = {},
): Buffer {
  const memory = Buffer.alloc(4096);
  const word = (offset: number, value: number) => memory.writeUInt32LE(value >>> 0, offset);
  word(0x00, 0x1012);
  word(0x08, 0x1012);
  word(0x10, options.version ?? 3);
  word(0x14, 0x584);
  word(0x18, options.owner ?? 0);
  word(0x1c, 22);
  word(0x20, 4);
  word(0x24, options.hostState ?? 4);
  word(0x28, options.lockGrant ?? 4);
  word(0x2c, 1);
  const descriptor = (index: number, kindA: number, kindB: number, chA: number, chB: number, status: number) => {
    const base = 0xb4 + index * 56;
    memory.writeUInt16LE(kindA, base);
    memory.writeUInt16LE(kindB, base + 4);
    memory.writeUInt16LE(chA, base + 8);
    memory.writeUInt16LE(chB, base + 10);
    word(base + 0x0c, 1);
    word(base + 0x14, status);
  };
  // X12 DI1..DI8, then X5 DIO1..DIO8 (input 1..8 / output 9..16). The fake coprocessor has acknowledged everything.
  for (let i = 0; i < 8; i++) descriptor(i, 0x64, 0x64, 21 + i, 0, 1);
  for (let i = 0; i < 8; i++) descriptor(8 + i, 0x64, 0x65, 1 + i, 9 + i, options.fault && i === 0 ? 6 : 3);
  for (let i = 16; i < 22; i++) descriptor(i, 0xa0, 0, 13 + i, 0, 3);
  return memory;
}

export const descriptorWord = (memory: Buffer, index: number, offset: number) =>
  memory.readUInt32LE(0xb4 + index * 56 + offset);

/** Changes one word of a block a helper has mapped, as the coprocessor does. */
export async function setWord(path: string, offset: number, value: number): Promise<void> {
  const word = Buffer.alloc(4);
  word.writeUInt32LE(value);
  const file = await open(path, 'r+');
  try {
    await file.write(word, 0, 4, offset);
  } finally {
    await file.close();
  }
}

/** Offsets of the lock grant (4 = granted) and the lock request (1 = released). */
export const LOCK_GRANT = 0x28;
export const LOCK_REQUEST = 0x2c;

/** Descriptor index of X5 DIO1, which configuration-v1 DO1 drives, and the offset of its status word. */
export const DO1 = 8;
export const DO1_STATUS = 0xb4 + DO1 * 56 + 0x14;
