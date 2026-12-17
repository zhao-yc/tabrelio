import { describe, expect, it } from 'vitest';
import { compareCrossEngineStructurePair } from '../../src/engine/crossEngineStructureCompare';
import { assertCrossEngineCapacityValues, crossEngineCapacityIncrease, crossEngineCapacityPlan } from '../../src/engine/crossEngineStructureCapacity';
import { planCrossEngineChecks, projectCrossEngineCheck } from '../../src/engine/crossEngineStructureChecks';
import { canSyncMysqlColumnComment, canSyncMysqlTableComment } from '../../src/engine/crossEngineStructureComments';
import { canRebindPostgresEnum, postgresCrossEngineKeyNames, postgresEnumRebuildKeys } from '../../src/engine/crossEngineStructureKeys';
import { crossEngineGeneratedNumber, projectCrossEngineGenerated, readCrossEngineGenerated } from '../../src/engine/crossEngineStructureGenerated';
import { planCrossEngineForeignKeys, type CrossEngineForeignPair } from '../../src/engine/crossEngineStructureForeignKeys';
import { projectStructureDefault, readMysqlStructureDefault, readPostgresStructureDefault, sameStructureDefault, structureDefaultSql,
  timestampStructureDefaultSql } from '../../src/engine/crossEngineStructureDefaults';
import { crossEngineMissingParents, crossEngineStructureReviewOnly, crossEngineStructureStatements, type CrossEngineStructurePlan } from '../../src/shared/crossEngineStructureCompare';
import { crossEngineStructureRequestFromDataComparison, crossEngineStructureReverseScope, crossEngineTransferCompareSchema, crossEngineTransferSavedConfigurationSchema,
  reverseCrossEngineStructureRequest } from '../../src/shared/postgresMysqlTransfer';
import { postgresDdlLiteral } from '../../src/shared/postgresCreateTable';
import { validateCommand } from '../../src/shared/validation';

const facts = { position: 1, nullable: false, comment: '', generated: false, identity: false };
const scope = { source: { connectionId: 'pg', database: 'a' }, target: { connectionId: 'my', database: 'b' },
  taskId: '34cb9707-5af6-4f74-a888-c8ce5efe67cf' };

describe('跨库结构比较', () => {
  it('从实际数据核对方向和范围生成结构请求，只保留表与字段配对', () => {
    const actual = crossEngineTransferCompareSchema.parse({ ...scope, direction: 'mysql-to-postgres', source: scope.target, target: scope.source,
      tables: [
        { source: 'net_first', target: '"public"."pg_first"', fields: [{ source: 'net_code', target: 'pg_code' }] },
        { source: 'net_next', target: '"public"."pg_next"', fields: [{ source: 'net_id', target: 'pg_id' }], compareKey: ['pg_id'],
          filter: { mode: 'all', rules: [{ column: 'net_id', operator: '=', value: '7' }] },
          targetFilter: { mode: 'all', rules: [{ column: 'pg_id', operator: '=', value: '3' }] } },
      ] });
    const taskId = '21e2b4de-716f-420b-83f3-93afc5ba53b5';
    const table = { source: 'net_next', target: '"public"."pg_next"', fields: [{ source: 'net_id', target: 'pg_id' }] };
    const expected = { direction: 'mysql-to-postgres', source: scope.target, target: scope.source, taskId, tables: [table] };
    expect(crossEngineStructureRequestFromDataComparison(actual, taskId, 1)).toMatchObject({ success: true, data: expected });
    const batch = crossEngineStructureRequestFromDataComparison(actual, taskId);
    expect(batch.success && batch.data.tables).toEqual([actual.tables[0], table]);
    expect(crossEngineStructureRequestFromDataComparison(actual, taskId, 2).success).toBe(false);
  });

  it('原生枚举比较使用完整有序标签，常量默认值要求精确成员', () => {
    const pair = { source: '"public"."items"', target: 'items_copy' };
    const labels = ['待办', '1', '', '😀'];
    const source = { dialect: 'postgresql' as const, keys: [], comment: '', columns: [
      { ...facts, name: 'state', type: '"public"."state"', enumLabels: labels, defaultValue: { kind: 'text' as const, value: '😀' } },
    ] };
    const target = { dialect: 'mysql' as const, keys: [], comment: '', columns: [
      { ...facts, name: 'state', type: "ENUM('待办','1','','?')", enumLabels: labels, defaultValue: { kind: 'text' as const, value: '1' } },
    ] };
    expect(compareCrossEngineStructurePair(pair, source, target).columns[0].changes).toEqual(['default']);
    const reordered = { ...target, columns: [{ ...target.columns[0], enumLabels: ['1', '待办', '', '😀'] }] };
    expect(compareCrossEngineStructurePair(pair, source, reordered).columns[0].changes).toEqual(['type', 'default']);
    expect(structureDefaultSql({ kind: 'text', value: '1' }, target.columns[0].type, false, false, false, labels)).toBe("'1'");
    expect(structureDefaultSql({ kind: 'text', value: '?' }, target.columns[0].type, false, false, false, labels)).toBeUndefined();
  });

  it('枚举追加先准备新类型并保留目标默认值，InnoDB 复制表前拦截错误序号', async () => {
    const create = `CREATE TYPE "public"."extended" AS ENUM ('旧', '新')`;
    const append = { kind: 'enum-members' as const, id: 'append-enum:1', name: 'state', target: 'state', type: '"public"."extended"',
      clause: 'ALTER COLUMN "state" TYPE "public"."extended" USING ("state"::pg_catalog.text::"public"."extended")',
      members: { before: ['旧'], labels: ['旧', '新'], append: true, sql: [create] },
      replacementDefault: { value: { kind: 'text' as const, value: '旧' }, literal: `'旧'::"public"."extended"`, retain: true as const } };
    const plan: CrossEngineStructurePlan = { stamp: 'stamp', confirmation: 'base.public.x', tableSql: 'ONLY "public"."x"', mysql: false, fields: [append] };
    expect(crossEngineStructureReviewOnly([append.id])).toBe(true);
    expect(crossEngineStructureStatements(plan, [append.id])).toEqual([
      create, 'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "state" DROP DEFAULT',
      'ALTER TABLE ONLY "public"."x"\n  ' + append.clause,
      'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "state" SET DEFAULT ' + append.replacementDefault.literal,
    ]);
    await expect(assertCrossEngineCapacityValues([append], [{ ...facts, name: 'state', type: "enum('旧')" }], 'x', false, async sql => {
      expect(sql).toContain('`state` + 0 IN (0)');
      return [{ c0: '1' }];
    })).rejects.toThrow('目标字段「state」存在无法无损存入新类型的值');
  });

  it('枚举对齐按旧序号和确切标签字节拦截仍在使用的待删成员', async () => {
    const align = { kind: 'enum-members' as const, id: 'enum-members:1', name: 'state', target: 'local"state', type: 'new_enum', clause: '',
      members: { before: ['Ready', '旧', '', "d'été"], labels: ['', 'Ready', '新'], append: false } };
    expect(crossEngineStructureReviewOnly([align.id])).toBe(true);
    const columns = [{ ...facts, name: align.target, type: 'old_enum' }];
    await expect(assertCrossEngineCapacityValues([align], columns, '`x`', false, async sql => {
      expect(sql).toContain('`local"state` + 0 IN (0, 2, 4)');
      return [{ c0: 1 }];
    })).rejects.toThrow('仍含将移除的枚举成员');
    await assertCrossEngineCapacityValues([align], columns, 'ONLY "public"."x"', true, async sql => {
      expect(sql).toContain('pg_catalog.convert_to("local""state"::pg_catalog.text, \'UTF8\')');
      expect(sql).toContain("IN (pg_catalog.decode('e697a7', 'hex'), pg_catalog.decode('6427c3a974c3a9', 'hex'))");
      return [];
    });
  });

  it('PostgreSQL 枚举重绑按原生身份核对普通索引和本表键约束', () => {
    const name = 'state_key';
    const keys = postgresEnumRebuildKeys({
      columns: [{ name: 'state' }],
      indexes: [{ name, method: 'btree', definition: 'CREATE UNIQUE INDEX state_key ON demo (state)',
        unique: true, primary: false, valid: true, ready: true, constraint: name,
        parts: [{ column: 'state', key: true, descending: false, nullsFirst: false }] }],
      constraints: [{ name, kind: 'u', definition: 'UNIQUE (state)', deferrable: false, initiallyDeferred: false, validated: true, inherited: false }],
    }, new Map([[name, '120']]), new Map([[name, '121']]), new Map([[name, true]]), new Map());
    const effects = { required: [{ category: 'constraint' as const, name, oid: '121' }], implicit: [], blocked: [], sequences: [], identities: [] };
    expect(canRebindPostgresEnum(effects, keys)).toBe(true);
    expect(canRebindPostgresEnum({ ...effects, required: [{ category: 'index', name, oid: '120' }] }, keys)).toBe(true);
    expect(canRebindPostgresEnum({ ...effects, required: [{ ...effects.required[0], oid: '120' }] }, keys)).toBe(false);
    expect(canRebindPostgresEnum({ ...effects, blocked: ['外键'] }, keys)).toBe(false);
  });

  it('把部分索引的空值筛选字段计入枚举依赖，拒绝带成员字面量的比较', () => {
    const index = (name: string) => ({ name, method: 'btree', definition: 'CREATE INDEX ON demo (id)',
      unique: false, primary: false, valid: true, ready: true, constraint: null,
      parts: [{ column: 'id', key: true, descending: false, nullsFirst: false }] });
    const keys = postgresEnumRebuildKeys({
      columns: [{ name: 'id' }, { name: 'state' }, { name: 'deleted "at"' }],
      indexes: [index('visible_rows'), index('member_rows'), index('function_rows')], constraints: [],
    }, new Map([['visible_rows', '120'], ['member_rows', '121'], ['function_rows', '122']]), new Map(), new Map(), new Map([
      ['visible_rows', '((state IS NOT NULL) AND ("deleted ""at""" IS NULL))'],
      ['member_rows', "(state = 'open'::demo_state)"],
      ['function_rows', '(state IS NULL OR pg_catalog.length(id::text) IS NOT NULL)'],
    ]));
    expect([...keys.indexes.keys()]).toEqual(['visible_rows']);
    expect(keys.indexes.get('visible_rows')?.columns).toEqual(new Set(['id', 'state', 'deleted "at"']));
  });

  it('跨库存储生成列重绑异名数值字段并保留 PostgreSQL 定点数运算', () => {
    const resolve = (name: string) => name === 'qty' ? { name: 'units', type: crossEngineGeneratedNumber('INT')! } :
      name === 'unit price' ? { name: 'price', type: crossEngineGeneratedNumber('DECIMAL(12,2)')! } : undefined;
    const input = readCrossEngineGenerated('((qty)::numeric * "unit price" + \'0.05\'::numeric)', true)!;
    expect(projectCrossEngineGenerated(input, false, resolve)).toMatchObject({
      expression: '((`units` * `price`) + 0.05)', references: ['units', 'price'],
    });
    expect(projectCrossEngineGenerated(readCrossEngineGenerated('qty + 1', false)!, true, resolve)).toBeUndefined();
    expect(readCrossEngineGenerated('qty::numeric(10,2) + 1', true)).toBeUndefined();
    expect(readCrossEngineGenerated('pg_catalog.abs(qty)', true)).toBeUndefined();
  });

  it('原生 UUID 按同一类型和规范默认值比较，并兼容 MariaDB 上已有的字符映射', () => {
    const value = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
    const pair = { source: '"public"."items"', target: 'items_copy' };
    const pgDefault = readPostgresStructureDefault(`'${value}'::uuid`, 'uuid');
    const nativeDefault = readMysqlStructureDefault({ kind: 'literal', valueType: 'text', value: value.toUpperCase() }, 'UUID');
    expect(pgDefault).toEqual({ kind: 'text', value });
    expect(nativeDefault).toEqual(pgDefault);
    expect(readPostgresStructureDefault('gen_random_uuid()', 'uuid')).toEqual({ kind: 'manual' });
    expect(readMysqlStructureDefault({ kind: 'expression', sql: 'uuid()' }, 'uuid')).toEqual({ kind: 'manual' });
    const source = { dialect: 'postgresql' as const, keys: [], comment: '', columns: [{ ...facts, name: 'id', type: 'uuid',
      projection: { type: 'VARCHAR(36)', addType: 'VARCHAR(36)' }, defaultValue: pgDefault }] };
    const target = { dialect: 'mariadb' as const, keys: [], comment: '', columns: [{ ...facts, name: 'id', type: 'uuid', defaultValue: nativeDefault }] };
    expect(compareCrossEngineStructurePair(pair, source, target).columns[0]).toMatchObject({ expectedType: 'UUID', changes: [] });
    const legacy = { ...target, columns: [{ ...target.columns[0], type: 'varchar(36)' }] };
    expect(compareCrossEngineStructurePair(pair, source, legacy).columns[0]).toMatchObject({ expectedType: 'VARCHAR(36)', changes: [] });
    const literal = { kind: 'text', value } as const;
    const postgresLiteral = `${postgresDdlLiteral(value)}::pg_catalog.uuid`;
    expect(structureDefaultSql(literal, 'uuid', true)).toBe(postgresLiteral);
    expect(readPostgresStructureDefault(postgresLiteral, 'uuid')).toEqual(literal);
    expect(structureDefaultSql(literal, 'UUID', false)).toBe(`'${value}'`);
    expect(structureDefaultSql({ kind: 'text', value: "'拒绝" }, 'UUID', false)).toBeUndefined();
  });

  it('PostgreSQL 缩容前清除不兼容的默认值，改类型后再设置来源默认值', () => {
    const plan: CrossEngineStructurePlan = { stamp: 'stamp', confirmation: 'base.public.x', tableSql: 'ONLY "public"."x"', mysql: false,
      fields: [
        { id: 'narrow:1', name: 'source', target: 'a"b', kind: 'narrow', type: 'varchar(2)',
          clause: 'ALTER COLUMN "a""b" TYPE varchar(2)', replacementDefault: { value: { kind: 'text', value: '雪' }, literal: "'雪'" } },
        { id: 'narrow:2', name: 'count', target: 'count', kind: 'narrow', type: 'smallint',
          clause: 'ALTER COLUMN "count" TYPE smallint', replacementDefault: {} },
        { id: 'narrow:3', name: 'amount', target: 'amount', kind: 'narrow', type: 'numeric(4,2)',
          clause: 'ALTER COLUMN "amount" TYPE numeric(4,2)' },
      ] };
    expect(crossEngineStructureStatements(plan, ['narrow:1', 'narrow:2', 'narrow:3'])).toEqual([
      'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "a""b" DROP DEFAULT,\n  ALTER COLUMN "count" DROP DEFAULT',
      'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "a""b" TYPE varchar(2),\n  ALTER COLUMN "count" TYPE smallint,\n  ALTER COLUMN "amount" TYPE numeric(4,2)',
      'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "a""b" SET DEFAULT \'雪\'',
    ]);
  });

  it('超出原容量的默认值依赖同列扩容，PostgreSQL 在扩容后设置默认值', () => {
    const plan: CrossEngineStructurePlan = { stamp: 'stamp', confirmation: 'base.public.x', tableSql: 'ONLY "public"."x"', mysql: false,
      fields: [
        { id: 'widen:1', name: 'a', target: 'a', kind: 'widen', type: 'bigint', clause: 'ALTER COLUMN "a" TYPE bigint' },
        { id: 'default:1', name: 'a', target: 'a', kind: 'default', value: { kind: 'number', value: '2147483648' },
          clause: 'ALTER COLUMN "a" SET DEFAULT 2147483648', requires: ['widen:1'] },
        { id: 'nullability:1', name: 'a', target: 'a', kind: 'nullability', nullable: false, clause: 'ALTER COLUMN "a" SET NOT NULL' },
      ] };
    expect(() => crossEngineStructureStatements(plan, ['default:1', 'nullability:1'])).toThrow('请一并选择依赖的字段或键变更');
    expect(crossEngineStructureStatements(plan, ['nullability:1'])).toEqual(['ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "a" SET NOT NULL']);
    expect(crossEngineStructureStatements(plan, ['default:1', 'widen:1', 'nullability:1'])).toEqual([
      'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "a" TYPE bigint,\n  ALTER COLUMN "a" SET NOT NULL',
      'ALTER TABLE ONLY "public"."x"\n  ALTER COLUMN "a" SET DEFAULT 2147483648',
    ]);
  });

  it('反向比较已有表时交换异名字段，保留待建表给原比较方向', () => {
    const first = { source: '"public"."orders"', target: 'orders_copy', fields: [{ source: 'price', target: 'total' }] };
    const creation = { source: '"public"."pending"', target: 'pending_copy', create: true as const,
      fields: [{ source: 'id', target: 'id' }] };
    const input = { ...scope, tables: [first, creation] };
    expect(crossEngineStructureReverseScope(input)).toEqual({ indexes: [0], together: true });
    const flipped = reverseCrossEngineStructureRequest(input, scope.taskId);
    expect(flipped).toMatchObject({ success: true, data: {
      direction: 'mysql-to-postgres', source: scope.target, target: scope.source,
      tables: [{ source: 'orders_copy', target: '"public"."orders"', fields: [{ source: 'total', target: 'price' }] }],
    } });
    expect(() => reverseCrossEngineStructureRequest(input, scope.taskId, 1)).toThrow('待补建表');
  });

  it('反向目标重合时只允许逐对换向，MySQL 目标名按比较契约折叠大小写', () => {
    const input = { ...scope, tables: [
      { source: '"public"."items"', target: 'copy_a' }, { source: '"public"."items"', target: 'copy_b' },
    ] };
    expect(crossEngineStructureReverseScope(input)).toEqual({ indexes: [0, 1], together: false });
    expect(() => reverseCrossEngineStructureRequest(input, scope.taskId)).toThrow('请选择一对');
    expect(reverseCrossEngineStructureRequest(input, scope.taskId, 1)).toMatchObject({ success: true, data: {
      tables: [{ source: 'copy_b', target: '"public"."items"' }],
    } });
    const mysql = { ...scope, direction: 'mysql-to-postgres' as const, source: scope.target, target: scope.source, tables: [
      { source: 'Items', target: '"public"."a"' }, { source: 'items', target: '"public"."b"' },
    ] };
    expect(crossEngineStructureReverseScope(mysql)).toEqual({ indexes: [0, 1], together: false });
  });

  it('常量日期和时间使用严格日历和精度，绝对时刻按 UTC 映射', () => {
    const instant = readPostgresStructureDefault("'2028-02-29 01:38:09.654321+00'::timestamp with time zone", 'timestamp(6) with time zone');
    expect(instant).toEqual({ kind: 'temporal', type: 'instant', value: '2028-02-29 01:38:09.654321' });
    if (instant?.kind !== 'temporal') throw Error('时间常量未识别');
    expect(structureDefaultSql(instant, 'timestamp(6) with time zone', true))
      .toBe(postgresDdlLiteral('2028-02-29 01:38:09.654321+00') + '::timestamp with time zone');
    expect(structureDefaultSql(instant, 'timestamptz(6)', true)).toBe(structureDefaultSql(instant, 'timestamp(6) with time zone', true));
    const projected = projectStructureDefault(instant, false);
    if (!projected) throw Error('时间常量无法投影');
    expect(structureDefaultSql(projected, 'DATETIME(6)', false)).toBe("'2028-02-29 01:38:09.654321'");
    expect(structureDefaultSql(projected, 'DATETIME(3)', false)).toBeUndefined();
    expect(sameStructureDefault(instant, projected)).toBe(false);
    const literal = (value: string) => ({ kind: 'literal', valueType: 'text', value } as const);
    expect(readMysqlStructureDefault(literal('2028-02-29 01:38:09.654321'), 'TIMESTAMP(6)')).toEqual(instant);
    expect(readMysqlStructureDefault(literal('2028-02-29 01:38:09.650000'), 'DATETIME(6)'))
      .toEqual({ kind: 'temporal', type: 'local', value: '2028-02-29 01:38:09.65' });
    expect(readMysqlStructureDefault(literal('0000-00-00'), 'DATE')).toEqual({ kind: 'manual' });
    expect(readMysqlStructureDefault(literal('2027-02-29'), 'DATE')).toEqual({ kind: 'manual' });
    expect(readPostgresStructureDefault("'infinity'::date", 'date')).toEqual({ kind: 'manual' });
    expect(structureDefaultSql({ kind: 'temporal', type: 'date', value: '0999-12-31' }, 'DATE', false)).toBeUndefined();
  });

  it('保持时间默认值的时区和小数精度，区分语句与事务时钟', () => {
    const instant = readPostgresStructureDefault('now()', 'timestamp(3) with time zone');
    const projected = projectStructureDefault(instant, false);
    expect(projected).toEqual({ kind: 'timestamp', clock: 'statement', value: 'utc', precision: 3 });
    if (projected?.kind !== 'timestamp') throw Error('时间默认值未识别');
    expect(timestampStructureDefaultSql(projected, 'DATETIME(3)', false)).toBe('(UTC_TIMESTAMP(3))');
    expect(timestampStructureDefaultSql(projected, 'DATETIME(0)', false)).toBeUndefined();
    expect(sameStructureDefault(projected, readMysqlStructureDefault({ kind: 'expression', sql: 'utc_timestamp(3)' }, 'datetime(3)'))).toBe(true);
    const local = readMysqlStructureDefault({ kind: 'expression', sql: '(now(3))' }, 'datetime(3)');
    expect(sameStructureDefault(local, readPostgresStructureDefault('statement_timestamp()', 'timestamp(3) without time zone'))).toBe(true);
    expect(sameStructureDefault(local, readPostgresStructureDefault('LOCALTIMESTAMP(3)', 'timestamp(3) without time zone'))).toBe(false);
    expect(readPostgresStructureDefault('public.now()', 'timestamp(3) with time zone')).toEqual({ kind: 'manual' });
    expect(readMysqlStructureDefault({ kind: 'expression', sql: '(utc_timestamp(3))' }, 'timestamp(3)')).toEqual({ kind: 'manual' });
  });

  const mysql = { dialect: 'mysql', mode: { ansiQuotes: false, noBackslashEscapes: false } } as const;
  const checkColumn = (name: string) => name === 'qty' ? { name: '库存`值', type: 'decimal(20,4)' } : undefined;

  it('按目标标识符重建精确边界、空值条件和布尔组合', () => {
    const expression = projectCrossEngineCheck(`qty BETWEEN -9.5000 AND 10.10 OR qty IS NULL`, mysql, mysql, checkColumn);
    expect(expression).toBe('(((`库存``值` >= -9.5) AND (`库存``值` <= 10.1)) OR (`库存``值` IS NULL))');
    expect(projectCrossEngineCheck(`(((qty >= '-9.5000'::numeric) AND (qty <= 10.10)) OR (qty IS NULL))`,
      'postgresql', mysql, checkColumn)).toBe(expression);
    expect(projectCrossEngineCheck('qty >= -(9.5000) AND qty <= -(-10.1)', mysql, mysql, checkColumn))
      .toBe('((`库存``值` >= -9.5) AND (`库存``值` <= 10.1))');
    expect(projectCrossEngineCheck('qty > -(qty)', mysql, mysql, checkColumn)).toBeUndefined();
  });

  it('统一跨库数值清单、PostgreSQL 常量数组和 NOT IN 的三值逻辑', () => {
    const pg = 'postgresql' as const;
    const netSql = '(`库存``值` IN (-0.25, 9007199254740993, NULL))';
    const pgSql = '("库存`值" NOT IN (-0.25, 9007199254740993, NULL))';
    expect(projectCrossEngineCheck(`qty = ANY (ARRAY['-0.2500'::numeric, 9007199254740993, NULL::numeric, -0.25])`,
      pg, mysql, checkColumn)).toBe(netSql);
    expect(projectCrossEngineCheck(`qty = ANY ('{NULL,9007199254740993,-0.2500}'::numeric[])`, pg, mysql, checkColumn)).toBe(netSql);
    expect(projectCrossEngineCheck('NOT ((qty IN (9007199254740993, NULL, -0.25)))', mysql, pg, checkColumn)).toBe(pgSql);
    expect(projectCrossEngineCheck(`qty <> ALL (ARRAY[9007199254740993, -0.25, NULL]::numeric[])`, pg, pg, checkColumn)).toBe(pgSql);
    expect(projectCrossEngineCheck('qty NOT IN (5,5)', mysql, pg, checkColumn)).toBe('("库存`值" <> 5)');
    expect(projectCrossEngineCheck('qty IN (NULL)', mysql, pg, checkColumn)).toBe('("库存`值" = NULL)');
    expect(projectCrossEngineCheck(`qty = ANY (ARRAY[]::integer[])`, pg, mysql, checkColumn)).toBe('(1 = 0)');
    expect(projectCrossEngineCheck(`qty <> ALL ('{}'::integer[])`, pg, mysql, checkColumn)).toBe('(1 = 1)');
  });

  it('不转换会改变数值、比较类型或求值方式的清单', () => {
    const unsupported = [
      ['qty IN (qty + 1, 2)', mysql], ["qty IN ('1', 2)", mysql], ['qty IN (1e2)', mysql],
      ['NOT qty IN (1,2)', mysql],
      ['qty IN (SELECT n FROM values_table)', mysql], ['qty > ANY (ARRAY[1,2])', 'postgresql'],
      ['qty = ANY (ARRAY[1.5,2]::integer[])', 'postgresql'], ["qty = ANY ('{32768}'::smallint[])", 'postgresql'],
      ['qty = ANY (ARRAY[1::real,2])', 'postgresql'], ['qty = ANY (ARRAY[1,qty])', 'postgresql'],
      ['qty = ANY (ARRAY[1,2]::public.numeric[])', 'postgresql'], ['qty <> ANY (ARRAY[1,2])', 'postgresql'],
    ] as const;
    for (const [sql, source] of unsupported) expect(projectCrossEngineCheck(sql, source, mysql, checkColumn)).toBeUndefined();
    expect(projectCrossEngineCheck('qty IN (1, 2)', mysql, mysql,
      () => ({ name: 'qty', type: 'decimal(10,2)', sourceType: 'double' }))).toBeUndefined();
  });

  it('双向回读文本清单，保留大小写、末尾空格、空字符串和 NULL', () => {
    const exact = { name: '状态', type: 'varchar(40)', checkText: 'exact' } as const;
    const padded = { ...exact, checkText: 'pad-space' } as const;
    const pg = 'postgresql' as const;
    const maria = { ...mysql, dialect: 'mariadb' } as const;
    const check = `((status)::text = ANY ((ARRAY['开'::character varying, ' '::character varying, ''::character varying,
      'O''Reilly'::character varying, NULL::character varying])::text[]))`;
    const bytes = "(CAST(`状态` AS BINARY) IN (NULL, X'', X'20', X'4f275265696c6c79', X'e5bc80'))";
    expect(projectCrossEngineCheck(check, pg, mysql, () => exact)).toBe(bytes);
    expect(projectCrossEngineCheck("cast(`状态` as char charset binary) in (NULL,X'',0x20,0x4f275265696c6c79,0xe5bc80)",
      mysql, mysql, () => padded)).toBe(bytes);
    const paddedSql = `(pg_catalog.convert_to(pg_catalog.rtrim("状态"), 'UTF8') NOT IN (NULL, pg_catalog.decode('', 'hex'), pg_catalog.decode('6f70656e', 'hex')))`;
    expect(projectCrossEngineCheck("NOT (status IN ('open  ', _utf8mb4'open', ' ', NULL))", mysql, pg, () => padded)).toBe(paddedSql);
    expect(projectCrossEngineCheck(`convert_to(rtrim("状态"::text), 'UTF8'::name) <> ALL
      (ARRAY[NULL::bytea, decode(''::text, 'hex'::text), decode('6f70656e'::text, 'hex'::text)])`, pg, pg, () => exact)).toBe(paddedSql);
    expect(projectCrossEngineCheck("status IN (' ', 'open')", maria, { ...maria, oracleText: true }, () => padded)).toBeUndefined();
    expect(projectCrossEngineCheck("status IN ('open', 'closed')", mysql, pg, () => ({ ...exact, checkText: 'unknown' }))).toBeUndefined();
    expect(projectCrossEngineCheck("status IN ('open', 0)", mysql, pg, () => exact)).toBeUndefined();
    expect(projectCrossEngineCheck("status >= 'open'", mysql, pg, () => exact)).toBeUndefined();
    expect(projectCrossEngineCheck("status = 'open'", mysql, pg, () => ({ ...exact, sourceType: 'char(40)' }))).toBeUndefined();
    expect(projectCrossEngineCheck("status IN ('open', 'closed')", mysql, pg, () => ({ ...exact, sourceCheckText: null }))).toBeUndefined();
  });

  it.each(['qty = 1e3', 'qty > abs(0)', 'qty::real > 0', 'qty OPERATOR(other.>) 0',
    'qty > 0; SELECT 1', 'qty > unpaired', 'qty BETWEEN 0 AND 2 COLLATE "C"'])('将陌生 CHECK 留给手工核对 (%s)', sql => {
    expect(projectCrossEngineCheck(sql, 'postgresql', mysql, checkColumn)).toBeUndefined();
  });

  it('按名称保留 CHECK 配对，分别生成补建和替换计划', () => {
    const column = { ...facts, name: 'qty', type: 'integer' };
    const check = (name: string, expression: string, enforced = true) => ({ name, expression, enforced, portable: true });
    const source = { columns: [column], checkDialect: mysql,
      checks: [check('minimum', 'qty > 0'), check('local', 'qty > 1'), check('disabled', 'qty < 100', false)] };
    const target = { columns: [column], checkDialect: 'postgresql' as const, canAddChecks: true,
      checks: [check('local', 'qty > 0')] };
    const plan = planCrossEngineChecks(source, target, name => name,
      [{ source: column, target: column, expectedName: 'qty', expectedType: 'integer', changes: [] }], [], { canRebuild: true });
    expect(plan.diffs.map(diff => diff.status)).toEqual(['source-only', 'different', 'manual']);
    expect(plan.operations.map(operation => [operation.target, operation.action])).toEqual([['minimum', 'add'], ['local', 'replace']]);
  });

  it('按目标方言原位验证或启用同定义 CHECK，并排除 MariaDB 的 DROP 名称歧义', () => {
    const column = { ...facts, name: 'qty', type: 'integer' };
    const check = { name: 'qty_check', expression: 'qty > 0', enforced: true, portable: true };
    const source = { columns: [column], checkDialect: 'postgresql' as const, checks: [check] };
    const columns = [{ source: column, target: column, expectedName: 'qty', expectedType: 'integer', changes: [] }];
    const plan = (checkDialect: 'postgresql' | typeof mysql | { dialect: 'mariadb'; mode: typeof mysql.mode },
      existing: typeof check & { validated?: boolean; range?: number }, names: string[] = []) =>
      planCrossEngineChecks(source, { columns: [column], checkDialect, checks: [existing], constraintNames: names, canAddChecks: true },
        () => 'allocated_name', columns, [], { canRebuild: true });
    expect(plan('postgresql', { ...check, validated: false }).operations).toMatchObject([
      { action: 'validate', target: 'qty_check', clause: 'VALIDATE CONSTRAINT "qty_check"' },
    ]);
    expect(plan(mysql, { ...check, enforced: false, range: 100 }).operations).toMatchObject([
      { action: 'enable', target: 'qty_check', clause: 'ALTER CHECK `qty_check` ENFORCED' },
    ]);
    const ambiguous = plan({ ...mysql, dialect: 'mariadb' }, { ...check, expression: 'qty > 1', range: 100 }, ['qty_check']);
    expect(ambiguous.operations).toHaveLength(0);
    expect(ambiguous.diffs[0]).toMatchObject({ status: 'different', reason: 'name' });
  });

  it('按实际来源类型和新表目标类型共同判定数值比较', () => {
    expect(projectCrossEngineCheck('qty > 19', mysql, 'postgresql', () =>
      ({ name: 'qty', sourceType: 'bigint unsigned', type: 'numeric(20,0)' }))).toBe('("qty" > 19)');
    for (const [sourceType, type] of [['float', 'numeric(10,0)'], ['decimal(10,0)', 'longtext']])
      expect(projectCrossEngineCheck('qty > 19', mysql, 'postgresql', () => ({ name: 'qty', sourceType, type }))).toBeUndefined();
  });

  it('只删除能证明独有的表级 CHECK，来源表达式未知或 MariaDB 名称冲突时保留', () => {
    const column = { ...facts, name: 'qty', type: 'integer' };
    const check = { name: 'target_only', expression: 'qty > 0', enforced: true, portable: true, range: 100 };
    const columns = [{ source: column, target: column, expectedName: 'qty', expectedType: 'integer', changes: [] }];
    const source = { columns: [column], checkDialect: 'postgresql' as const, checksComplete: true, checks: [] as typeof check[] };
    const target = { columns: [column], checkDialect: mysql, checks: [check], canAddChecks: true, constraintNames: [] as string[] };
    const plan = (left = source, right: Omit<typeof target, 'checkDialect'> & { checkDialect: typeof mysql |
      { dialect: 'mariadb'; mode: typeof mysql.mode } } = target) =>
      planCrossEngineChecks(left, right, name => name, columns, [], { canRebuild: true });
    expect(plan().drops).toMatchObject([{ target: check.name, clause: 'DROP CHECK `target_only`' }]);
    expect(plan({ ...source, checksComplete: false }).drops).toEqual([]);
    expect(plan({ ...source, checks: [{ ...check, name: 'opaque', expression: 'qty > abs(0)' }] }).drops).toEqual([]);
    expect(plan(source, { ...target, checkDialect: { ...mysql, dialect: 'mariadb' },
      constraintNames: [check.name] }).drops).toEqual([]);
  });

  it('显式配对优先，保留来源名冲突、未配对列及键列映射', () => {
    const pair = { source: '"public"."orders"', target: 'invoice', fields: [{ source: 'record_id', target: 'id' }] };
    const result = compareCrossEngineStructurePair(pair, {
      dialect: 'postgresql', comment: '订单', keys: [
        { kind: 'primary', name: 'orders_pkey', columns: ['record_id'], portable: true },
        { kind: 'unique', name: 'partial_price', columns: ['price'], portable: false },
      ],
      columns: [
        { ...facts, name: 'record_id', type: 'integer', projection: { type: 'INT' } },
        { ...facts, position: 2, name: 'ID', type: 'integer', projection: { type: 'INT' } },
        { ...facts, position: 3, name: 'price', type: 'numeric(9,2)', projection: { type: 'DECIMAL(9,2)' } },
        { ...facts, position: 4, name: 'pg_note', type: 'interval' },
      ],
    }, {
      dialect: 'mysql', comment: '发票', keys: [
        { kind: 'primary', name: 'PRIMARY', columns: ['ID'], portable: true },
        { kind: 'unique', name: 'uq_price', columns: ['price'], portable: true },
      ],
      columns: [
        { ...facts, name: 'ID', type: 'int(11)' },
        { ...facts, position: 3, name: 'price', type: 'decimal(9,2) unsigned', nullable: true },
        { ...facts, position: 4, name: 'my_note', type: 'text' },
      ],
    });
    expect(result.columns.map(column => [column.source?.name, column.target?.name, column.changes])).toEqual([
      ['record_id', 'ID', ['name']],
      ['ID', undefined, ['name-conflict']],
      ['price', 'price', ['type', 'nullable']],
      ['pg_note', undefined, ['source-only', 'unsupported-type']],
      [undefined, 'my_note', ['target-only']],
    ]);
    expect(result.keys.map(key => [key.status, key.expectedColumns])).toEqual([
      ['same', ['ID']], ['manual', ['price']], ['target-only', undefined],
    ]);
    expect(result).toMatchObject({ sourceComment: '订单', targetComment: '发票' });
    expect(result.columns[0].source).not.toHaveProperty('projection');
  });

  it('比较默认时间精度与完整键列，拒绝结构请求中附带行筛选或写入配置', () => {
    const pair = { source: 'invoice', target: '"public"."orders"' };
    const result = compareCrossEngineStructurePair(pair, {
      dialect: 'mysql', comment: '', keys: [{ kind: 'primary', name: 'PRIMARY', columns: ['start', 'end'], portable: true }],
      columns: [
        { ...facts, name: 'start', type: 'datetime(6)', projection: { type: 'timestamp(6) without time zone' } },
        { ...facts, position: 2, name: 'end', type: 'datetime(6)', projection: { type: 'timestamp(6) without time zone' } },
      ],
    }, {
      dialect: 'postgresql', comment: '', keys: [{ kind: 'primary', name: 'orders_pkey', columns: ['end', 'start'], portable: true }],
      columns: [
        { ...facts, name: 'start', type: 'timestamp without time zone' },
        { ...facts, position: 2, name: 'end', type: 'timestamp(0) without time zone' },
      ],
    });
    expect(result.columns.map(column => column.changes)).toEqual([[], ['type']]);
    expect(result.keys).toMatchObject([{ status: 'different', expectedColumns: ['start', 'end'] }]);
    const request = { ...scope, direction: 'mysql-to-postgres', source: scope.target, target: scope.source, tables: [pair] };
    expect(validateCommand('mysql.dataTransfer.crossCompareStructure', request)).toEqual(request);
    expect(() => validateCommand('mysql.dataTransfer.crossCompareStructure',
      { ...request, tables: [{ ...pair, filter: { mode: 'all', rules: [] } }] })).toThrow();
    expect(() => validateCommand('mysql.dataTransfer.crossCompareStructure',
      { ...request, tables: [{ ...pair, mode: 'replace' }] })).toThrow();
  });

  it('跨库另存 SQL 只接受当前清单内的表位置、签名和不同操作', () => {
    const compare = { ...scope, tables: [{ source: '"public"."orders"', target: 'invoice' }] };
    const selection = { tableIndex: 0, stamp: 'a'.repeat(64), selected: ['add:1', 'foreign:1', 'check:1'] };
    const request = { compare, selections: [selection] };
    const command = 'mysql.dataTransfer.crossExportStructureSql';
    expect(validateCommand(command, request)).toEqual(request);
    expect(() => validateCommand(command, { ...request, path: '同步.sql' })).toThrow();
    expect(() => validateCommand(command, { ...request, selections: [{ ...selection, sql: 'SELECT 1' }] })).toThrow();
    expect(() => validateCommand(command, { ...request, selections: [selection, selection] })).toThrow();
    expect(() => validateCommand(command, { ...request, selections: [{ ...selection, tableIndex: 1 }] })).toThrow();
    expect(() => validateCommand(command, { ...request, selections: [{ ...selection, selected: ['add:1', 'add:1'] }] })).toThrow();
  });

  it('跨库批量确认绑定目标库与各表不同的父表位置', () => {
    const tables = [{ source: '"public"."orders"', target: 'invoice' }, { source: '"public"."parent"', target: 'account' }];
    const selections = [{ tableIndex: 0, stamp: 'a'.repeat(64), selected: ['foreign:1'], references: [1] },
      { tableIndex: 1, stamp: 'b'.repeat(64), selected: ['add:1'], references: [] }];
    const command = 'mysql.dataTransfer.crossApplyStructureBatch';
    const request = { ...scope, tables, selections, confirmation: 'b' };
    expect(validateCommand(command, request)).toEqual(request);
    expect(() => validateCommand(command, { ...request, confirmation: 'a' })).toThrow();
    expect(() => validateCommand(command, { ...request, selections: [selections[0], selections[0]] })).toThrow();
    for (const references of [[0], [1,1], [2]]) {
      expect(() => validateCommand(command, { ...request, selections: [{ ...selections[0], references }, selections[1]] })).toThrow();
    }
  });

  it('PostgreSQL 缺表计划验证映射及所选父表，保留同名不同 schema 的绑定', () => {
    const parent = { source: 'account', target: '"archive"."Account"', fields: [{ source: 'origin', target: 'account_id' }], create: true as const };
    const child = { source: 'invoice', target: '"archive"."Invoice"', fields: [{ source: 'ref', target: 'owner_id' }], create: true as const };
    const reverse = { ...scope, direction: 'mysql-to-postgres', tables: [parent, child] };
    expect(validateCommand('mysql.dataTransfer.crossCompareStructure', reverse)).toEqual(reverse);
    expect(() => validateCommand('mysql.dataTransfer.crossCompareStructure', { ...reverse, tables: [{ ...parent, fields: undefined }] })).toThrow();
    const plan: CrossEngineStructurePlan = { stamp: 'a'.repeat(64), confirmation: 'b.archive.Invoice', tableSql: child.target, mysql: false,
      fields: [{ kind: 'create', id: 'create:0', name: 'Invoice', target: 'Invoice',
        statements: ['CREATE TABLE "archive"."Invoice" ("owner_id" integer)'], foreign: ['ALTER TABLE "archive"."Invoice" ADD FOREIGN KEY ("owner_id") REFERENCES "archive"."Account" ("account_id")'],
        parents: ['"archive"."Account"'] }], references: [parent] };
    expect(crossEngineMissingParents(plan, ['create:0'], new Set(['"public"."Account"']))).toEqual([parent.target]);
    expect(crossEngineMissingParents(plan, ['create:0'], new Set([parent.target]))).toEqual([]);
    expect(crossEngineStructureStatements(plan, ['create:0'])).toHaveLength(2);
  });

  it('InnoDB 缺表只接受结构字段映射，比较按目标表名绑定待补建的父表', () => {
    const parent = { source: '"public"."account"', target: 'Customer', fields: [{ source: 'origin', target: 'account_id' }], create: true as const };
    const child = { source: '"public"."orders"', target: 'invoice', fields: [{ source: 'ref', target: 'owner_id' }] };
    const request = { ...scope, tables: [parent, child] };
    expect(validateCommand('mysql.dataTransfer.crossCompareStructure', request)).toEqual(request);
    expect(() => validateCommand('mysql.dataTransfer.crossCompareStructure', { ...request, tables: [{ ...parent, fields: undefined }, child] })).toThrow();
    expect(() => validateCommand('mysql.dataTransfer.crossCompareStructure', { ...request, tables: [parent, { ...child, target: 'customer' }] })).toThrow();
    const { create: _create, ...settings } = parent;
    const configuration = { source: scope.source, target: scope.target, tables: [{ ...settings, mode: 'create-structure' }, child] };
    expect(crossEngineTransferSavedConfigurationSchema.parse(configuration)).toEqual(configuration);
    expect(validateCommand('mysql.dataTransfer.crossPreview', { ...configuration, taskId: scope.taskId })).toEqual({ ...configuration, taskId: scope.taskId });
    const plan: CrossEngineStructurePlan = { stamp: 'a'.repeat(64), confirmation: 'b.invoice', tableSql: '`b`.`invoice`', mysql: true,
      fields: [{ kind: 'foreign', action: 'add', id: 'foreign:1', name: 'ref', target: 'ref', requires: [], clause: 'ADD CONSTRAINT ref FOREIGN KEY ...',
        definition: { name: 'ref', parent: 'customer', columns: ['owner_id'], parentColumns: ['account_id'], onDelete: 'RESTRICT',
          onUpdate: 'RESTRICT', portable: true } }], references: [parent] };
    expect(crossEngineMissingParents(plan, ['foreign:1'], new Set())).toEqual([parent.target]);
    expect(crossEngineMissingParents(plan, ['foreign:1'], new Set([parent.target]))).toEqual([]);
  });

  it('补列语句按目录顺序合并，确认请求只接受不同的字段名和原计划签名', () => {
    const stamp = 'a'.repeat(64);
    const plan: CrossEngineStructurePlan = { stamp, confirmation: 'b.invoice', tableSql: '`b`.`invoice`', mysql: true,
      combined: { 'default:3+nullability:3': 'MODIFY COLUMN `third` INT NOT NULL' }, fields: [
      { kind: 'add', id: 'add:1', name: 'first', target: 'first', clause: 'ADD COLUMN `first` INT NULL' },
      { kind: 'add', id: 'add:2', name: 'second', target: 'second', clause: 'ADD COLUMN `second` LONGTEXT NULL' },
      { kind: 'default', id: 'default:3', name: 'third', target: 'third', clause: 'ALTER COLUMN `third` DROP DEFAULT' },
      { kind: 'nullability', id: 'nullability:3', name: 'third', target: 'third', nullable: false,
        clause: 'MODIFY COLUMN `third` INT NOT NULL DEFAULT 5' },
      { kind: 'widen', id: 'widen:4', name: 'fourth', target: 'fourth', type: 'BIGINT', clause: 'MODIFY COLUMN `fourth` BIGINT NULL' },
    ] };
    expect(crossEngineStructureStatements(plan, ['add:2', 'add:1'])).toEqual([
      'ALTER TABLE `b`.`invoice`\n  ADD COLUMN `first` INT NULL,\n  ADD COLUMN `second` LONGTEXT NULL,\n  ALGORITHM=INSTANT',
    ]);
    expect(crossEngineStructureStatements(plan, ['default:3', 'add:1'])).toEqual([
      'ALTER TABLE `b`.`invoice`\n  ADD COLUMN `first` INT NULL,\n  ALTER COLUMN `third` DROP DEFAULT,\n  ALGORITHM=INSTANT',
    ]);
    expect(crossEngineStructureStatements(plan, ['nullability:3'])).toEqual([
      'ALTER TABLE `b`.`invoice`\n  MODIFY COLUMN `third` INT NOT NULL DEFAULT 5,\n  ALGORITHM=INPLACE',
    ]);
    expect(crossEngineStructureStatements(plan, ['nullability:3', 'default:3', 'add:1'])).toEqual([
      'ALTER TABLE `b`.`invoice`\n  ADD COLUMN `first` INT NULL,\n  MODIFY COLUMN `third` INT NOT NULL,\n  ALGORITHM=INPLACE',
    ]);
    expect(crossEngineStructureStatements(plan, ['widen:4', 'nullability:3', 'default:3', 'add:1'])).toEqual([
      'ALTER TABLE `b`.`invoice`\n  ADD COLUMN `first` INT NULL,\n  MODIFY COLUMN `third` INT NOT NULL,\n  MODIFY COLUMN `fourth` BIGINT NULL,\n  ALGORITHM=COPY',
    ]);
    expect(() => crossEngineStructureStatements(plan, ['add:1', 'add:1'])).toThrow();
    expect(() => crossEngineStructureStatements(plan, ['missing'])).toThrow();
    const input = { ...scope, stamp, confirmation: 'b.invoice',
      tables: [{ source: '"public"."orders"', target: 'invoice' }], selected: ['add:1'] };
    expect(validateCommand('mysql.dataTransfer.crossApplyStructure', input)).toEqual(input);
    expect(validateCommand('mysql.dataTransfer.crossApplyStructure', { ...input, selected: ['widen:4'] })).toMatchObject({ selected: ['widen:4'] });
    expect(validateCommand('mysql.dataTransfer.crossApplyStructure', { ...input, selected: ['convert:4'] })).toMatchObject({ selected: ['convert:4'] });
    expect(() => validateCommand('mysql.dataTransfer.crossApplyStructure', { ...input, selected: ['add:1', 'add:1'] })).toThrow();
    expect(() => validateCommand('mysql.dataTransfer.crossApplyStructure', { ...input, sql: 'ALTER TABLE a' })).toThrow();
  });

  it('时间精度仅在原生类型内转换，缩减精度预检小数秒', async () => {
    expect(crossEngineCapacityPlan('DATETIME', 'DATETIME(6)')).toMatchObject({ kind: 'widen', type: { precision: 6 } });
    expect(crossEngineCapacityPlan('timestamp with time zone', 'timestamptz(3)')).toMatchObject({ kind: 'narrow', type: { precision: 3 } });
    expect(crossEngineCapacityPlan('timestamp(3) without time zone', 'timestamp(6) with time zone')).toBeUndefined();
    expect(crossEngineCapacityPlan('TIMESTAMP(6)', 'DATETIME(3)')).toBeUndefined();
    for (const pg of [true, false]) {
      const type = pg ? 'timestamp(3) with time zone' : 'DATETIME(3)';
      const oldType = pg ? 'timestamp(6) with time zone' : 'DATETIME(6)';
      const operation = { kind: 'narrow' as const, id: 'narrow:1', name: 'captured', target: 'captured', type, clause: '' };
      const check = assertCrossEngineCapacityValues([operation], [{ ...facts, name: 'captured', type: oldType }], 'records', pg, async sql => {
        expect(sql).toContain(pg ? 'pg_catalog.isfinite("captured")' : 'MICROSECOND(`captured`)');
        expect(sql).toContain(', 1000)');
        return [{ c0: 1 }];
      });
      await expect(check).rejects.toThrow('目标字段「captured」存在无法无损存入新类型的值');
    }
  });

  it('只同步字符容量及整数或定点数声明的无损增量', () => {
    expect(crossEngineCapacityIncrease('character varying(20)', 'VARCHAR(90)')).toEqual({ kind: 'string', type: 'VARCHAR', length: 90 });
    expect(crossEngineCapacityIncrease('int(11)', 'BIGINT')).toEqual({ kind: 'integer', type: 'BIGINT', unsigned: false });
    expect(crossEngineCapacityIncrease('decimal(8,2)', 'numeric(12, 4)')).toEqual({ kind: 'decimal', precision: 12, scale: 4, unsigned: false });
    expect(crossEngineCapacityIncrease('decimal(8,2)', 'numeric(10, 5)')).toBeUndefined();
    expect(crossEngineCapacityIncrease('decimal(8,2)', 'numeric(14, 1)')).toBeUndefined();
    expect(crossEngineCapacityIncrease('int unsigned', 'bigint')).toBeUndefined();
    expect(crossEngineCapacityIncrease('integer', 'numeric(12, 0)')).toBeUndefined();
    expect(crossEngineCapacityIncrease('varchar(90)', 'varchar(20)')).toBeUndefined();
    expect(crossEngineCapacityIncrease('varchar(20)', 'text')).toBeUndefined();
    expect(crossEngineCapacityIncrease('char(20)', 'varchar(90)')).toBeUndefined();
  });

  it('整数和定点数互转须审阅及锁内比较精确值域', async () => {
    expect(crossEngineCapacityPlan('bigint', 'numeric(21,2)')).toMatchObject({ kind: 'convert', type: { kind: 'decimal' } });
    expect(crossEngineCapacityPlan('decimal(24,3)', 'BIGINT')).toMatchObject({ kind: 'convert', type: { kind: 'integer' } });
    expect(crossEngineCapacityPlan('decimal(24,3) unsigned', 'bigint')).toBeUndefined();
    expect(crossEngineCapacityPlan('numeric', 'integer')).toBeUndefined();
    expect(crossEngineStructureReviewOnly(['convert:1'])).toBe(true);
    const operation = { kind: 'convert' as const, id: 'convert:1', name: 'amount', target: 'amount', type: 'bigint', clause: '' };
    await expect(assertCrossEngineCapacityValues([operation], [{ ...facts, name: 'amount', type: 'numeric(24,3)' }],
      'ONLY public.invoice', true, async sql => {
        expect(sql).toContain('"amount" < -9223372036854775808.0 OR "amount" > 9223372036854775807.0');
        expect(sql).toContain('pg_catalog.trunc("amount", 0)');
        expect(sql).not.toContain("<> 'NaN'");
        return [{ c0: 1 }];
      })).rejects.toThrow('目标字段「amount」存在无法无损存入新类型的值');
    await assertCrossEngineCapacityValues([{ ...operation, type: 'DECIMAL(20,2)' }], [{ ...facts, name: 'amount', type: 'BIGINT' }],
      'invoice', false, async sql => {
        expect(sql).toContain('`amount` < -999999999999999999.99 OR `amount` > 999999999999999999.99');
        expect(sql).not.toContain('TRUNCATE');
        return [];
      });
  });

  it('合并同一列的备注和默认值，PostgreSQL 单独改备注时不生成空 ALTER', () => {
    const plan: CrossEngineStructurePlan = { stamp: 'a'.repeat(64), confirmation: 'b.invoice', tableSql: 'invoice', mysql: true,
      combined: { 'column-comment:2+default:2': "MODIFY COLUMN note VARCHAR(8) DEFAULT 'x' COMMENT ''" }, fields: [
        { kind: 'table-comment', id: 'table-comment:0', name: '', target: '', value: '新表备注', clause: "COMMENT = '新表备注'" },
        { kind: 'column-comment', id: 'column-comment:2', name: 'note', target: 'note', value: '', clause: "MODIFY COLUMN note VARCHAR(8) COMMENT ''" },
        { kind: 'default', id: 'default:2', name: 'note', target: 'note', value: { kind: 'text', value: 'x' }, clause: "ALTER COLUMN note SET DEFAULT 'x'" },
      ] };
    expect(crossEngineStructureStatements(plan, ['default:2', 'table-comment:0', 'column-comment:2'])).toEqual([
      "ALTER TABLE invoice\n  COMMENT = '新表备注',\n  MODIFY COLUMN note VARCHAR(8) DEFAULT 'x' COMMENT '',\n  ALGORITHM=INPLACE",
    ]);
    expect(crossEngineStructureStatements({ ...plan, mysql: false, fields: [
      { kind: 'table-comment', id: 'table-comment:0', name: '', target: '', value: '', comment: 'COMMENT ON TABLE invoice IS NULL' },
    ] }, ['table-comment:0'])).toEqual(['COMMENT ON TABLE invoice IS NULL']);
  });

  it('按备注元数据编码限制字符和字节，拦截表备注里的引擎选项', () => {
    const budget = { characters: 4, utf8Bytes: 8, supplementary: false, metadataCharset: 'utf8mb3' };
    expect(canSyncMysqlColumnComment('备注', budget)).toBe(true);
    expect(canSyncMysqlColumnComment('备注字', budget)).toBe(false);
    expect(canSyncMysqlColumnComment('🐱', budget)).toBe(false);
    expect(canSyncMysqlColumnComment('🐱', { ...budget, supplementary: true })).toBe(true);
    expect(canSyncMysqlColumnComment('a\0b', budget)).toBe(false);
    expect(canSyncMysqlTableComment('', budget)).toBe(true);
    expect(canSyncMysqlTableComment('MERGE_THRESHOLD=40', { ...budget, characters: 24, utf8Bytes: 64 })).toBe(false);
  });

  it('新增键必须带上有依赖关系的字段变更，并与同名字段分别生成 SQL', () => {
    const plan: CrossEngineStructurePlan = { stamp: 'a'.repeat(64), confirmation: 'b.invoice', tableSql: '`b`.`invoice`', mysql: true, fields: [
      { kind: 'add', id: 'add:2', name: 'code', target: 'code', clause: 'ADD COLUMN `code` INT NULL' },
      { kind: 'key', id: 'key:1', key: 'unique', name: 'code', target: 'code', columns: ['code'], requires: ['add:2'], checkNotNull: [],
        clause: 'ADD UNIQUE INDEX `code` (`code`)' },
    ] };
    expect(() => crossEngineStructureStatements(plan, ['key:1'])).toThrow('依赖');
    expect(crossEngineStructureStatements(plan, ['key:1', 'add:2'])).toEqual([
      'ALTER TABLE `b`.`invoice`\n  ADD COLUMN `code` INT NULL,\n  ADD UNIQUE INDEX `code` (`code`),\n  ALGORITHM=INPLACE',
    ]);
    expect(postgresCrossEngineKeyNames('invoice', { name: 'PRIMARY', kind: 'primary' })[0]).toBe('invoice_pkey');
    const fallback = postgresCrossEngineKeyNames('invoice', { name: '长'.repeat(32), kind: 'unique' });
    expect(fallback).toEqual([expect.stringMatching(/^tabrelio_[a-f0-9]{24}$/)]);
  });

  it('按异名列比较普通索引方向与目标 NULL 排序，同名定义不同也保留在差异中', () => {
    const pair = { source: '"public"."orders"', target: 'invoice', fields: [{ source: 'priority', target: 'weight' }] };
    const result = compareCrossEngineStructurePair(pair, {
      dialect: 'postgresql', comment: '', columns: [{ ...facts, nullable: true, name: 'priority', type: 'integer', projection: { type: 'INT' } }],
      keys: [{ kind: 'index', name: 'priority_idx', columns: ['priority'], portable: true, order: [{ direction: 'desc', nullsFirst: true }] }],
    }, {
      dialect: 'mysql', comment: '', columns: [{ ...facts, nullable: true, name: 'weight', type: 'int' }],
      keys: [{ kind: 'index', name: 'priority_idx', columns: ['weight'], portable: true, order: [{ direction: 'asc', nullsFirst: true }] },
        { kind: 'index', name: 'another_idx', columns: ['weight'], portable: true, order: [{ direction: 'desc', nullsFirst: false }] }],
    });
    expect(result.keys).toMatchObject([
      { kind: 'index', status: 'different', target: { name: 'priority_idx' }, expectedColumns: ['weight'],
        expectedOrder: [{ direction: 'desc', nullsFirst: false }], nativeNullOrder: true },
      { kind: 'index', status: 'target-only', target: { name: 'another_idx' } },
    ]);
  });

  it('PostgreSQL 按删除旧索引、变更依赖列、创建新索引的顺序生成同批 SQL', () => {
    const plan: CrossEngineStructurePlan = { stamp: 'a'.repeat(64), confirmation: 'b.public.invoice', tableSql: 'ONLY "public"."invoice"', mysql: false,
      fields: [{ kind: 'add', id: 'add:2', name: 'priority', target: 'priority', clause: 'ADD COLUMN "priority" int NULL' },
        { kind: 'key', id: 'key:1', key: 'index', name: 'old', target: 'old', columns: ['priority'], requires: ['add:2'], checkNotNull: [], replace: true,
          dropIndex: 'DROP INDEX "public"."old" RESTRICT', createIndex: 'CREATE INDEX "old" ON "public"."invoice" USING btree ("priority" DESC NULLS LAST)' }] };
    expect(crossEngineStructureStatements(plan, ['key:1', 'add:2'])).toEqual([
      'DROP INDEX "public"."old" RESTRICT',
      'ALTER TABLE ONLY "public"."invoice"\n  ADD COLUMN "priority" int NULL',
      'CREATE INDEX "old" ON "public"."invoice" USING btree ("priority" DESC NULLS LAST)',
    ]);
  });

  it('PostgreSQL 在独立唯一索引重建后安装依赖它的外键', () => {
    const plan: CrossEngineStructurePlan = { stamp: 'a'.repeat(64), confirmation: 'db.public.data', tableSql: 'ONLY "public"."data"', mysql: false,
      fields: [{ kind: 'key', id: 'key:1', name: 'uq', target: 'uq', columns: ['code'], key: 'unique', requires: [], checkNotNull: [],
        replace: true, dropIndex: 'DROP INDEX "public"."uq" RESTRICT', createIndex: 'CREATE UNIQUE INDEX "uq" ON "public"."data" ("code")' },
      { kind: 'foreign', action: 'add', id: 'foreign:1', name: 'fk', target: 'fk', requires: ['key:1'],
        clause: 'ADD CONSTRAINT "fk" FOREIGN KEY ("ref") REFERENCES "public"."data" ("code")', definition: {
          name: 'fk', parent: '"public"."data"', columns: ['ref'], parentColumns: ['code'], onDelete: 'RESTRICT', onUpdate: 'RESTRICT', portable: true,
        } }] };
    expect(crossEngineStructureStatements(plan, ['foreign:1', 'key:1'])).toEqual([
      'DROP INDEX "public"."uq" RESTRICT', 'CREATE UNIQUE INDEX "uq" ON "public"."data" ("code")',
      'ALTER TABLE ONLY "public"."data"\n  ADD CONSTRAINT "fk" FOREIGN KEY ("ref") REFERENCES "public"."data" ("code")',
    ]);
  });

  it('只从唯一配对的父表映射引用列，为 InnoDB 缺失的子索引生成一条原生定义', () => {
    const origin = { ...facts, name: 'origin_id', type: 'integer', projection: { type: 'INT' } };
    const destination = { ...facts, name: 'cloud_id', type: 'int' };
    const child: CrossEngineForeignPair = {
      pair: { source: '"public"."child"', target: 'dest_child' },
      source: { dialect: 'postgresql', columns: [origin], keys: [], foreignKeys: [{ name: 'parent_fk', parent: '"refs"."parent"',
        columns: ['origin_id'], parentColumns: ['origin_id'], onDelete: 'CASCADE', onUpdate: 'RESTRICT', portable: true }] },
      target: { dialect: 'mysql', editable: true, columns: [destination], keys: [], mysqlChildKeys: [] },
      table: { source: '"public"."child"', target: 'dest_child', sourceComment: '', targetComment: '', keys: [],
        columns: [{ source: origin, target: destination, expectedName: 'cloud_id', changes: [] }] },
    };
    const parent: CrossEngineForeignPair = {
      pair: { source: '"refs"."parent"', target: 'dest_parent' },
      source: { dialect: 'postgresql', columns: [origin], keys: [] },
      target: { dialect: 'mysql', editable: true, columns: [destination], keys: [{ kind: 'primary', name: 'PRIMARY', columns: ['cloud_id'], portable: true }] },
      table: { source: '"refs"."parent"', target: 'dest_parent', sourceComment: '', targetComment: '', keys: [],
        columns: [{ source: origin, target: destination, expectedName: 'cloud_id', changes: [] }] },
    };
    expect(planCrossEngineForeignKeys(scope, child, [], []).diffs).toMatchObject([{ reason: 'parent' }]);
    const old = { ...child.source.foreignKeys![0], database: scope.target.database, name: 'old_fk',
      parent: 'possibly_mapped_parent', columns: ['cloud_id'] };
    const unresolved = { ...child, target: { ...child.target, foreignKeys: [old, { ...old, name: 'retired_fk', columns: ['another_id'] }] } };
    expect(planCrossEngineForeignKeys(scope, unresolved, [], []).drops).toMatchObject([
      { target: 'retired_fk', clause: 'DROP FOREIGN KEY `retired_fk`' },
    ]);
    expect(planCrossEngineForeignKeys(scope, child, [parent, { ...parent, pair: { ...parent.pair, target: 'another' } }], []).selected).toEqual([]);
    const result = planCrossEngineForeignKeys(scope, child, [parent], []);
    expect(result.references.map(reference => reference.pair)).toEqual([parent.pair]);
    expect(result.selected).toMatchObject([{ definition: { parent: 'dest_parent', columns: ['cloud_id'], parentColumns: ['cloud_id'] },
      support: { name: expect.stringMatching(/^tabrelio_fk_/), columns: ['cloud_id'] } }]);
    expect(result.selected[0].clause).toContain('REFERENCES `b`.`dest_parent` (`cloud_id`) ON DELETE CASCADE ON UPDATE RESTRICT');
    expect(planCrossEngineForeignKeys(scope, child, [{ ...parent, target: { ...parent.target, keys: [] } }], []).diffs)
      .toMatchObject([{ reason: 'parent-key' }]);
    const equivalent = { ...result.selected[0].definition, database: 'b', name: 'other_fk' };
    const target = { ...child.target, foreignKeys: [equivalent, { ...equivalent, name: 'parent_fk', onDelete: 'RESTRICT' as const }] };
    const conflict = planCrossEngineForeignKeys(scope, { ...child, target }, [parent], []);
    expect(conflict.selected).toEqual([]);
    expect(conflict.diffs).toMatchObject([
      { status: 'different', target: { name: 'parent_fk' } },
      { status: 'target-only', target: { name: 'other_fk' } },
    ]);
    const linked = { ...equivalent, onDelete: 'RESTRICT' as const };
    const existing = { ...child, target: { ...child.target, foreignKeys: [linked], mysqlChildKeys: [linked.columns],
      keys: [{ kind: 'index' as const, name: 'reference_index', columns: ['cloud_id'], portable: true }] } };
    expect(planCrossEngineForeignKeys(scope, existing, [parent], []).selected).toEqual([]);
    const eligible = { ...existing, target: { ...existing.target, mysqlForeignSwapNames: new Map([[linked.name, 'verified_temporary']]) } };
    const { selected } = planCrossEngineForeignKeys(scope, eligible, [parent], []);
    expect(selected).toMatchObject([{ action: 'replace', target: 'other_fk', existingSupport: ['reference_index'] }]);
    const ids = selected.map(field => field.id);
    expect(crossEngineStructureReviewOnly(ids)).toBe(true);
    expect(crossEngineStructureStatements({ mysql: true, tableSql: '`b`.`dest_child`', stamp: 'a'.repeat(64),
      confirmation: 'b.dest_child', fields: selected }, ids)).toEqual([
      'ALTER TABLE `b`.`dest_child`\n  DROP FOREIGN KEY `other_fk`,\n  ADD CONSTRAINT `verified_temporary` FOREIGN KEY (`cloud_id`) ' +
        'REFERENCES `b`.`dest_parent` (`cloud_id`) ON DELETE CASCADE ON UPDATE RESTRICT,\n  ALGORITHM=COPY,\n  LOCK=SHARED',
      'ALTER TABLE `b`.`dest_child`\n  DROP FOREIGN KEY `verified_temporary`,\n  ADD CONSTRAINT `other_fk` FOREIGN KEY (`cloud_id`) ' +
        'REFERENCES `b`.`dest_parent` (`cloud_id`) ON DELETE CASCADE ON UPDATE RESTRICT,\n  ALGORITHM=COPY,\n  LOCK=SHARED',
    ]);
    expect(planCrossEngineForeignKeys(scope, { ...eligible, target: { ...eligible.target, keys: [] } }, [parent], []).selected).toEqual([]);
    const oldKey = { ...linked, name: 'parent_fk', parent: 'previous_parent', columns: ['legacy_id'] };
    const oldParent = { ...parent, pair: { source: '"refs"."legacy_parent"', target: oldKey.parent } };
    const rewire = { ...eligible, target: { ...eligible.target, foreignKeys: [oldKey], mysqlChildKeys: [oldKey.columns], keys: [],
      mysqlForeignSwapNames: new Map([[oldKey.name, 'verified_rewire']]) } };
    const unpaired = planCrossEngineForeignKeys(scope, rewire, [parent], []);
    expect(unpaired.diffs).toMatchObject([{ status: 'different', reason: 'old-parent' }]);
    expect(unpaired.selected).toEqual([]);
    expect(unpaired.drops).toEqual([]);
    const rewired = planCrossEngineForeignKeys(scope, rewire, [parent, oldParent], []);
    expect(rewired.references.map(reference => reference.pair.target)).toEqual(['dest_parent', 'previous_parent']);
    expect(rewired.selected).toMatchObject([{
      id: 'rewire-foreign:1', target: oldKey.name, rewireFrom: oldKey, definition: { parent: 'dest_parent', columns: ['cloud_id'] },
      support: { columns: ['cloud_id'] }, mysqlReplacement: { temporaryName: 'verified_rewire' },
    }]);
    expect(crossEngineStructureReviewOnly(rewired.selected.map(field => field.id))).toBe(true);
  });

  it('只计划验证或替换唯一定位且父子键配对一致的 PostgreSQL 外键', () => {
    const scope = { source: { database: 'a' }, target: { database: 'b' } };
    const source = { name: 'owner_fk', parent: 'parent', columns: ['id'], parentColumns: ['id'], portable: true,
      database: 'a', onDelete: 'CASCADE', onUpdate: 'RESTRICT' } as const;
    const column = { name: 'id', position: 1, type: 'int', nullable: false, comment: '', generated: false, identity: false };
    const child: CrossEngineForeignPair = {
      pair: { source: 'child', target: '"public"."child"' },
      table: { source: 'child', target: '"public"."child"', sourceComment: '', targetComment: '', keys: [],
        columns: [{ source: column, target: column, expectedName: 'id', changes: [] }] },
      source: { dialect: 'mysql', columns: [column], keys: [],
        foreignKeys: [{ ...source, columns: ['id'], parentColumns: ['id'] }] },
      target: { dialect: 'postgresql', editable: true, columns: [column], keys: [] },
    };
    const parent: CrossEngineForeignPair = { ...child, pair: { source: 'parent', target: '"app"."parent"' },
      target: { ...child.target, keys: [{ kind: 'primary', name: 'pk', columns: ['id'], portable: true }] } };
    const target = { ...source, name: 'mapped_owner_fk', parent: '"app"."parent"', columns: ['id'], parentColumns: ['id'],
      database: undefined, validated: false, portable: false, validatable: true as const };
    const plan = (foreignKeys: NonNullable<typeof child.target.foreignKeys>) =>
      planCrossEngineForeignKeys(scope, { ...child, target: { ...child.target, foreignKeys } }, [parent], []);
    const result = plan([target]);
    expect(result.diffs).toMatchObject([{ status: 'different', target: { validated: false, name: target.name } }]);
    expect(result.selected).toMatchObject([{ action: 'validate', target: target.name, clause: 'VALIDATE CONSTRAINT "mapped_owner_fk"' }]);
    expect(result.references).toEqual([parent]);
    expect(plan([{ ...target, name: source.name, onDelete: 'SET NULL' }]).selected).toEqual([]);
    expect(plan([target, { ...target, name: 'duplicated_owner_fk' }]).selected).toEqual([]);
    expect(plan([{ ...target, validatable: undefined, validated: true, portable: true }]).diffs).toMatchObject([{ status: 'same' }]);
    const replacement = { ...target, validated: true, portable: true, validatable: undefined, replaceable: true as const,
      onDelete: 'RESTRICT' as const, comment: "原备注 '\\" };
    const planned = plan([replacement]);
    expect(planned.selected).toMatchObject([{ action: 'replace', target: target.name,
      clause: 'DROP CONSTRAINT "mapped_owner_fk" RESTRICT, ADD CONSTRAINT "mapped_owner_fk" FOREIGN KEY ("id") ' +
        'REFERENCES "app"."parent" ("id") ON DELETE CASCADE ON UPDATE RESTRICT',
      comment: 'COMMENT ON CONSTRAINT "mapped_owner_fk" ON "public"."child" IS ' + postgresDdlLiteral(replacement.comment) }]);
    expect(planned.references).toEqual([parent]);
    expect(plan([{ ...replacement, replaceable: undefined }]).selected).toEqual([]);
    expect(plan([replacement, { ...replacement, name: 'ambiguous' }]).selected).toEqual([]);
    expect(plan([{ ...replacement, name: source.name, parent: '"app"."other"' }]).selected).toEqual([]);
  });

  it('按目标类型核对常量默认值，保留精确数值和文字量边界', () => {
    expect(readMysqlStructureDefault({ kind: 'literal', valueType: 'text', value: '雪🍀', introducer: '_utf8mb4' }, 'varchar(14)'))
      .toEqual({ kind: 'text', value: '雪🍀' });
    expect(readMysqlStructureDefault({ kind: 'literal', valueType: 'text', value: '雪🍀', introducer: '_binary' }, 'varchar(14)'))
      .toEqual({ kind: 'manual' });
    const hexText = { kind: 'literal', valueType: 'binary', value: 'E99BAAF09F8D80', introducer: '0x', encoding: 'hex' } as const;
    expect(readMysqlStructureDefault(hexText, 'varchar(14)', 'utf8mb4')).toEqual({ kind: 'text', value: '雪🍀' });
    expect(readMysqlStructureDefault(hexText, 'varchar(14)', 'latin1')).toEqual({ kind: 'manual' });
    expect(readMysqlStructureDefault({ ...hexText, value: 'F09F' }, 'varchar(14)', 'utf8mb4')).toEqual({ kind: 'manual' });
    const minimum = readPostgresStructureDefault("'-9223372036854775808'::bigint", 'bigint')!;
    expect(structureDefaultSql(minimum, 'BIGINT', false)).toBe('-9223372036854775808');
    expect(structureDefaultSql(minimum, 'integer', true)).toBeUndefined();
    const decimal = readMysqlStructureDefault({ kind: 'literal', valueType: 'text', value: '01234567890123456.123450' }, 'decimal(22,6)')!;
    expect(structureDefaultSql(decimal, 'numeric(22,6)', true)).toBe('1234567890123456.12345');
    expect(structureDefaultSql(decimal, 'numeric(21,6)', true)).toBeUndefined();
    const quoted = readPostgresStructureDefault("E'雪 ''引号'' \\\\ 原文 '::character varying", 'character varying(20)')!;
    expect(quoted).toEqual({ kind: 'text', value: "雪 '引号' \\ 原文 " });
    expect(structureDefaultSql(quoted, 'VARCHAR(20)', false)).toBe("'雪 ''引号'' \\\\ 原文 '");
    expect(structureDefaultSql(quoted, 'VARCHAR(20)', false, true)).toBe("'雪 ''引号'' \\ 原文 '");
    expect(structureDefaultSql({ kind: 'text', value: '' }, 'VARCHAR(20)', false, false, true)).toBeUndefined();
    expect(readPostgresStructureDefault("seed('1')", 'integer')).toEqual({ kind: 'manual' });
    expect(readPostgresStructureDefault('NULL::integer', 'integer')).toBeUndefined();
    expect(readMysqlStructureDefault({ kind: 'expression', sql: '(1+1)' }, 'int')).toEqual({ kind: 'manual' });
  });
});
