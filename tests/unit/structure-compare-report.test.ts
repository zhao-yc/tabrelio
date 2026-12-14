import { describe, expect, it } from 'vitest';
import { structureCompareReportFormat, structureCompareReportSchema } from '../../src/shared/structureCompareReport';
import { validateCommand } from '../../src/shared/validation';
import { postgresStructureReportRows, structureReportEndpoint } from '../../src/renderer/structureCompareReport';

describe('结构差异报告合同', () => {
  it('保留无单独名称的差异、未核对项及分区依赖，去除用于同步的标识', () => {
    const differences = postgresStructureReportRows({ stamp: '原比较令牌', differences: [
      { id: '顺序内部标识', category: 'column-order', name: '', source: '乙、甲', target: '甲、乙', blocked: '字段顺序需单独核对' },
      { id: '分区内部标识', category: 'partition', name: '分区目录', blocked: '分区树目录不完整或超过同步预算' },
      { id: '新分区内部标识', category: 'partition', name: '新分区', source: 'FOR VALUES IN (10)',
        partitionFields: [{ id: '列内部标识', name: 'tag', category: 'column' }] },
    ] });
    const profiles = [{ id: 'a', name: '来源', host: '127.0.0.1', password: '合成敏感值' }, { id: 'b', name: '目标' }];
    const report = structureCompareReportSchema.parse({ format: structureCompareReportFormat, version: 1, engine: 'postgresql', scope: 'table', differences,
      source: structureReportEndpoint({ connectionId: 'a', database: 'db', table: 'left' }, profiles),
      target: structureReportEndpoint({ connectionId: 'b', database: 'db', table: 'right' }, profiles) });
    expect(report.differences.map(row => row.status)).toEqual(['changed', 'unknown', 'added']);
    expect(report.differences[2].partitionFields).toEqual([{ name: 'tag', category: 'column' }]);
    expect(JSON.stringify(report)).not.toMatch(/原比较令牌|内部标识|connectionId|password|合成敏感值/);
    expect(() => validateCommand('structureCompare.report.save', { report, path: '/tmp/外部路径.json' })).toThrow();
    expect(() => validateCommand('structureCompare.report.save', { report: { ...report, token: '同步令牌' } })).toThrow();
  });
});
