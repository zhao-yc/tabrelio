import { expect, it } from 'vitest';
import { commonRenameNames, planRenameReuse, renameChoices, renameExamples, renameSources, setRename, validRenames,
  type RenameEdits, type RenameTable } from '../../src/renderer/structureBatchRenames';

const first: RenameTable = {
  source: 'orders', target: '订单存档', sources: ['code', 'marker'], targets: ['old_code', 'old_marker'], remaining: 2,
};
const second: RenameTable = { ...first, source: 'items', target: '商品', targets: ['legacy_code', 'old_marker'] };
const empty: RenameEdits = new Map();

it('按准确拼写分组，每张表只计一次，带点、引号、原型同名列和大小写均保留', () => {
  const count = commonRenameNames([['Code', 'code', 'a."b', 'code'], ['code', '__proto__', 'a."b']]);
  expect(new Map(count)).toEqual(new Map([['code', 2], ['Code', 1], ['a."b', 2], ['__proto__', 1]]));
  expect(count.map(([, n]) => n)).toEqual([2, 2, 1, 1]);
  expect(renameSources([first, second, { ...first, blocked: 'unavailable' }])).toEqual([['code', 2], ['marker', 2]]);
});

it('逐表例外独立，切换新列排除旧名占用，撤销后释放且保留其他表', () => {
  const one = setRename(empty, first.source, 'code', 'old_code');
  const two = setRename(one, second.source, 'code', 'legacy_code');
  expect(renameChoices(first, 'code', two).current).toBe('old_code');
  expect(renameChoices(first, 'marker', two).targets).toEqual(['old_marker']);
  expect(renameChoices(second, 'code', two).current).toBe('legacy_code');
  expect(validRenames([first, second], two)).toBe(true);
  const other = setRename(two, first.source, 'code', 'old_marker');
  expect(renameChoices(first, 'marker', other).targets).toEqual(['old_code']);
  const undo = setRename(other, first.source, 'code', '');
  expect(undo.has(first.source)).toBe(false);
  expect(renameChoices(first, 'marker', undo).targets).toEqual(first.targets);
  expect(undo.get(second.source)).toEqual(two.get(second.source));
  expect(two.get(first.source)).toEqual(one.get(first.source));
});

it.each(['unavailable', 'selected', 'saved', 'staged'] as const)('%s 的表不能加入，整批拒绝且保留其余配对', blocked => {
  const one = setRename(empty, first.source, 'code', 'old_code');
  const two = setRename(one, second.source, 'code', 'legacy_code');
  const locked = { ...second, blocked };
  expect(renameChoices(locked, 'code', empty)).toMatchObject({ problem: blocked, targets: [] });
  expect(validRenames([first, locked], two)).toBe(false);
  expect(validRenames([first, locked], one)).toBe(true);
});

it('保留原有配对及其名额，达到上限后只允许修改本次已填项', () => {
  const table = { ...first, paired: [{ source: 'marker', target: 'old_marker' }], remaining: 1 };
  const one = setRename(empty, table.source, 'code', 'old_code');
  expect(renameSources([table])).toEqual([['code', 1]]);
  expect(renameChoices(table, 'marker', empty).problem).toBe('paired');
  expect(renameChoices(table, 'marker', one).problem).toBe('limit');
  expect(renameChoices(table, 'code', one).targets).toEqual(['old_code']);
  expect(validRenames([table], one)).toBe(true);
  expect(validRenames([{ ...table, remaining: 0 }], one)).toBe(false);
  expect(validRenames([table], setRename(one, table.source, 'code', 'old_marker'))).toBe(false);
});

it('清单中任一表不再唯一、字段已缺失或同一旧名配给多列时不接受部分结果', () => {
  const one = setRename(empty, first.source, 'code', 'old_code');
  expect(validRenames([first], empty)).toBe(false);
  expect(validRenames([first, first], one)).toBe(false);
  expect(validRenames([second], one)).toBe(false);
  expect(validRenames([{ ...first, targets: ['old_marker'] }], one)).toBe(false);
  expect(validRenames([first], setRename(one, first.source, 'marker', 'old_code'))).toBe(false);
  expect(validRenames([first], setRename(one, first.source, 'marker', 'old_marker'))).toBe(true);
});

it('从原配对和新草稿组成范例，不复制属性，缺列或已有手工例外的表不补入部分字段', () => {
  const paired = [{ source: 'code', target: 'old_code', attributes: ['nullable'] }];
  const template = { ...first, source: '模板', paired };
  const edits = setRename(empty, template.source, 'marker', 'old_marker');
  const [example] = renameExamples([template, first, second], edits);
  expect(example.pairs).toEqual([{ source: 'code', target: 'old_code' }, { source: 'marker', target: 'old_marker' }]);
  expect(planRenameReuse(first, example.pairs, edits)).toEqual(example.pairs);
  expect(planRenameReuse({ ...first, paired }, example.pairs, edits)).toEqual([example.pairs[1]]);
  expect(planRenameReuse(template, example.pairs, edits)).toBe('matched');
  expect(planRenameReuse({ ...first, remaining: 1 }, example.pairs, edits)).toBe('limit');
  expect(planRenameReuse(second, example.pairs, edits)).toBe('incomplete');
  expect(planRenameReuse(second, example.pairs, setRename(edits, second.source, 'code', 'legacy_code'))).toBe('conflict');
  expect(planRenameReuse(first, example.pairs, setRename(edits, first.source, 'marker', 'old_code'))).toBe('conflict');
});
