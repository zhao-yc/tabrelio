import { describe, expect, it } from 'vitest';
import { postgresStructureGenerationChange } from '../../src/engine/postgres/structureGeneration';
import type { PostgresStructureResult } from '../../src/shared/postgresStructure';

const column = (generation: '' | 's' | 'v'): PostgresStructureResult['columns'][number] => ({
  name: '合计', position: 1, type: 'integer', nullable: true, defaultExpression: null,
  generationExpression: generation ? '(数量 * 2)' : null, generation, identity: '', collation: null, comment: null,
});

describe('PostgreSQL 原位同步生成列', () => {
  it('为补列、修改公式和存储列转普通列保留各自的服务器门槛', () => {
    const stored = column('s'), virtual = column('v'), plain = column('');
    expect(postgresStructureGenerationChange(stored, undefined)).toEqual({ mode: 's', operation: 'add', minVersion: 120000 });
    expect(postgresStructureGenerationChange(virtual, undefined)).toEqual({ mode: 'v', operation: 'add', minVersion: 180000 });
    expect(postgresStructureGenerationChange(stored, stored)).toEqual({ mode: 's', operation: 'replace', minVersion: 170000 });
    expect(postgresStructureGenerationChange(virtual, virtual)).toEqual({ mode: 'v', operation: 'replace', minVersion: 180000 });
    expect(postgresStructureGenerationChange(plain, stored)).toEqual({ mode: 's', operation: 'detach', minVersion: 130000 });
  });

  it('将依赖重建或字段形状变化留在比较结果中', () => {
    const stored = column('s'), virtual = column('v'), plain = column('');
    expect(postgresStructureGenerationChange(plain, virtual)).toBeUndefined();
    expect(postgresStructureGenerationChange(virtual, stored)).toBeUndefined();
    expect(postgresStructureGenerationChange(stored, plain)).toBeUndefined();
    expect(postgresStructureGenerationChange({ ...stored, type: 'bigint' }, stored)).toBeUndefined();
    expect(postgresStructureGenerationChange({ ...stored, generationExpression: null }, stored)).toBeUndefined();
    expect(postgresStructureGenerationChange({ ...plain, identity: 'a' }, stored)).toBeUndefined();
  });
});
