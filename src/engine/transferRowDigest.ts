import { createHmac } from 'node:crypto';

/** 同一投影的来源与目标使用相同编码。模加保留重复记录的次数，与读取顺序无关。 */
export function addTransferRowDigest(sum: bigint, key: Buffer, values: readonly unknown[]): bigint {
  const fingerprint = createHmac('sha256', key).update(JSON.stringify(values)).digest('hex');
  return BigInt.asUintN(256, sum + BigInt('0x' + fingerprint));
}
