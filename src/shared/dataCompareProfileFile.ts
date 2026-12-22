import { z } from 'zod';
import { dataCompareProfileDialects, dataCompareProfileReadSchema, dataCompareProfileSchema, dataCompareProfileScope, matchesDataCompareProfileScope,
  type DataCompareProfileConfiguration } from './dataCompareProfiles';
import { profileFileConnectionNamesSchema, profileFileSlots, type ProfileFileEnd } from './profileFile';

export const compareProfileFileIdentity = { format: 'tabrelio-comparison-profile', version: 1 } as const;
export const compareProfileFileSchema = z.object({ format: z.literal(compareProfileFileIdentity.format),
  version: z.literal(compareProfileFileIdentity.version), connectionNames: profileFileConnectionNamesSchema,
  scope: dataCompareProfileScope, profile: dataCompareProfileSchema,
}).strict().refine(({ scope, profile: { configuration } }) =>
  configuration.source.connectionId === profileFileSlots[0] && configuration.target.connectionId === profileFileSlots[1] &&
  matchesDataCompareProfileScope(scope, configuration));
export type CompareProfileFile = z.infer<typeof compareProfileFileSchema>;
export const compareProfileFileExportSchema = z.object({ scope: dataCompareProfileScope, selected: dataCompareProfileReadSchema.shape.selected }).strict();
export const compareProfileFileInspectSchema = z.object({ scope: dataCompareProfileScope }).strict();

/** 保留数据筛选、结构配对及对象名，只替换两端连接身份。 */
export function bindCompareProfileFile(configuration: DataCompareProfileConfiguration, [sourceId, targetId]: readonly [string, string]) {
  return { ...configuration, source: { ...configuration.source, connectionId: sourceId }, target: { ...configuration.target, connectionId: targetId } };
}

export function compareProfileFileEnds(file: CompareProfileFile): [ProfileFileEnd, ProfileFileEnd] {
  const { source, target } = file.profile.configuration;
  const [sourceDialect, targetDialect] = dataCompareProfileDialects(file.profile.configuration);
  const location = (end: { database: string; table?: string }) => end.table ? end.database + '.' + end.table : end.database;
  return [{ name: file.connectionNames[0], location: location(source), dialect: sourceDialect },
    { name: file.connectionNames[1], location: location(target), dialect: targetDialect }];
}

export const compareProfileFileZh = {
  export: '另存比较方案文件', import: '导入比较方案文件', defaultName: '比较方案.json',
  exported: (name: string) => '已另存比较方案 ' + name,
  imported: (name: string) => '已导入比较方案 ' + name,
  review: '绑定比较方案中的连接', source: '本机左侧连接', target: '本机右侧连接',
  choose: '请选择已保存的连接', name: '导入后的比较方案名称', save: '保存为本机比较方案', cancel: '取消导入',
  hint: '保存后可从比较方案列表载入。应用会重读两侧目录，之后可重新比较并选择需要同步的差异。',
};

export const sqliteNetworkCompareProfileFileZh = {
  ...compareProfileFileZh,
  hint: '载入时会复核两侧字段，恢复筛选条件、启停状态和核对方式。请重新比较，原有差异选择和同步确认不会恢复。',
};
