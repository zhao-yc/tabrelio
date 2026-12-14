import { expect, it } from 'vitest';
import { orderPostgresTransferTables } from '../../src/engine/postgres/tableTransferOrder';

it('目标父表必须早于子表，允许无冲突的表沿用清单顺序', () => {
  expect(orderPostgresTransferTables(5, [{ child: 0, parent: 2 }, { child: 2, parent: 4 }])).toEqual({
    order: [1, 3, 4, 2, 0], cycles: [],
  });
  expect(orderPostgresTransferTables(2, [{ child: 0, parent: 0 }])).toEqual({ order: [0, 1], cycles: [] });
});

it('外键环沿用清单内部顺序，并在环外维持依赖关系', () => {
  expect(orderPostgresTransferTables(5, [
    { child: 0, parent: 3 }, { child: 3, parent: 1 }, { child: 1, parent: 2 },
    { child: 2, parent: 3 }, { child: 2, parent: 4 },
  ])).toEqual({ order: [4, 1, 2, 3, 0], cycles: [[1, 2, 3]] });
});
