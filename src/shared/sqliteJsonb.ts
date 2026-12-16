import { z } from 'zod';
import { binaryCellFileBytes, binaryCellFileLimits, textCellFileBytes } from './binaryCellFiles';
import { sqliteTableEditLimits } from './sqliteTableEdit';

export const sqliteJsonbLimits = {
  bytes: binaryCellFileLimits.saveBytes,
  documentBytes: 4 * 1024 * 1024,
  inputBytes: 128 * 1024,
} as const;
export const sqliteJsonbErrors = {
  invalid: '请输入标准 JSON 文档。',
  limit: '编码后的 JSONB 超过 SQLite 单元格编辑上限。',
} as const;

export const sqliteJsonbConvertSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('decode'), base64: z.string().min(4).max(Math.ceil(sqliteJsonbLimits.bytes / 3) * 4)
    .refine(value => {
      try { return binaryCellFileBytes(value) > 0; }
      catch { return false; }
    }, 'SQLite JSONB 字节无效或超出查看上限') }).strict(),
  z.object({ action: z.literal('encode'), text: z.string().min(1).max(sqliteJsonbLimits.inputBytes)
    .refine(value => {
      try { return !value.includes('\0') && textCellFileBytes(value) <= sqliteJsonbLimits.inputBytes; }
      catch { return false; }
    }, sqliteJsonbErrors.invalid) }).strict(),
]);
export const sqliteJsonbConvertOutputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('decode'), text: z.string().min(1).max(sqliteJsonbLimits.documentBytes) }).strict(),
  z.object({ action: z.literal('encode'), hex: z.string().min(2).max(sqliteTableEditLimits.valueUnits).regex(/^(?:[0-9a-f]{2})+$/) }).strict(),
]);
export type SqliteJsonbConvertInput = z.infer<typeof sqliteJsonbConvertSchema>;
export type SqliteJsonbConvertOutput = z.infer<typeof sqliteJsonbConvertOutputSchema>;
