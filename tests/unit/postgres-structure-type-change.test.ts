import { describe, expect, it } from 'vitest';
import { isPostgresStructureConstant, postgresStructureTypeChange } from '../../src/engine/postgres/structureTypeChange';

const column = (type: string, collation: string | null = null) => ({ type, collation, generation: '' as const, identity: '' as const });

describe('PostgreSQL 结构同步的无损转换', () => {
  it('对旧默认值仅识别标量常量和内置转换', () => {
    for (const value of [String.raw`(E'尾部\\\n'::text)::character varying(6)`, "('-2000'::smallint)",
      "('NaN'::numeric)", '(1.2500)::numeric(12,6)', 'NULL::pg_catalog.varchar', '-1e-20']) {
      expect(isPostgresStructureConstant(value), value).toBe(true);
    }
    for (const value of ["lower('乙')", "'8'::public.amount", '3 + 4', 'current_date',
      "('甲'::text || '乙'::text)", "3::text /*注释*/", 'NULL::numeric[]', 'a::text']) {
      expect(isPostgresStructureConstant(value), value).toBe(false);
    }
  });

  it('用十进制表示负小数位、纯小数上界和 bigint 边界', () => {
    const numeric = column('numeric'), field = '"报价"';
    expect(postgresStructureTypeChange(column('numeric(1000,-1000)'), numeric)?.invalid?.(field)).toContain('1e2000');
    expect(postgresStructureTypeChange(column('numeric(3,5)'), numeric)?.invalid?.(field)).toContain('1e-2');
    expect(postgresStructureTypeChange(column('bigint'), numeric)?.invalid?.(field)).toContain('9223372036854775807');
    expect(postgresStructureTypeChange(column('numeric(12,4)'), column('numeric(9,3)'))?.invalid).toBeUndefined();
  });

  it('保留类型域可证明的扩容路径，区域排序规则与定长字符独立处理', () => {
    const locale = 'pg_catalog."C"';
    expect(postgresStructureTypeChange(column('text', locale), column('character varying(4)', locale))?.invalid).toBeUndefined();
    expect(postgresStructureTypeChange(column('character varying(4)', locale), column('text', locale))?.invalid?.('"备注"'))
      .toContain('char_length');
    expect(postgresStructureTypeChange(column('bigint'), column('integer'))?.invalid).toBeUndefined();
    expect(postgresStructureTypeChange(column('character(4)', locale), column('text', locale))).toBeUndefined();
    expect(postgresStructureTypeChange(column('text', locale), column('text', 'pg_catalog."default"'))).toBeUndefined();
    expect(postgresStructureTypeChange(column('numeric'), column('double precision'))).toBeUndefined();
  });
});
