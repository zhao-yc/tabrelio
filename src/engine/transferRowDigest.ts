import { createHmac } from 'node:crypto';

export function transferRowFingerprint(key: Buffer, values: readonly unknown[]): string {
  return createHmac('sha256', key).update(JSON.stringify(values)).digest('hex');
}

/** 同一投影的来源与目标使用相同编码。模加保留重复记录的次数，与读取顺序无关。 */
export function addTransferRowDigest(sum: bigint, key: Buffer, values: readonly unknown[]): bigint {
  return BigInt.asUintN(256, sum + BigInt('0x' + transferRowFingerprint(key, values)));
}
