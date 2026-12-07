import { describe, expect, it } from 'vitest';
import { postgresIdentityStartAfter, type StructureIdentity } from '../../src/engine/postgres/structureIdentity';

const exact: StructureIdentity['settings'] = { type: '20', start: '9007199254740993', increment: '7',
  minimum: '1', maximum: '9223372036854775807', cache: '1', cycle: false };

describe('为已有记录启用 PostgreSQL 标识序列', () => {
  it('精确保留升序步长，并严格越过最大已有值', () => {
    expect(postgresIdentityStartAfter(exact, null)).toBe(exact.start);
    expect(postgresIdentityStartAfter(exact, '9007199254740992')).toBe(exact.start);
    expect(postgresIdentityStartAfter(exact, '9007199254741000')).toBe('9007199254741007');
  });

  it('降序越过最小已有值，即使启用了循环也不能回绕覆盖原编号', () => {
    const descending = { ...exact, start: '-9007199254740993', increment: '-7',
      minimum: '-9007199254741007', maximum: '-1', cycle: true };
    expect(postgresIdentityStartAfter(descending, '-9007199254741000')).toBe('-9007199254741007');
    expect(() => postgresIdentityStartAfter(descending, '-9007199254741007')).toThrow('没有可避开');
  });
});
