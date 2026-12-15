import { dataCompareProfileLimits, type DataCompareProfileScope } from '../shared/dataCompareProfiles';
import { bindCompareProfileFile, compareProfileFileEnds, compareProfileFileExportSchema,
  compareProfileFileIdentity, compareProfileFileSchema, type CompareProfileFile } from '../shared/dataCompareProfileFile';
import { profileFileSlots } from '../shared/profileFile';
import { ProfileFiles } from './profileFiles';
import type { LocalStore } from './storage';

type CompareStore = Pick<LocalStore, 'readDataCompareProfile' | 'mutateDataCompareProfiles' | 'connections' | 'connectionRevision'>;

export class DataCompareProfileFiles extends ProfileFiles<DataCompareProfileScope, CompareProfileFile> {
  constructor(store: CompareStore, now = Date.now) {
    super(store, {
      maxBytes: dataCompareProfileLimits.bytes,
      mismatch: '方案文件与当前比较入口或数据库类型不匹配，请在对应的比较窗口导入',
      exportRequest: raw => compareProfileFileExportSchema.parse(raw),
      read(scope, selected) {
        const configuration = store.readDataCompareProfile({ ...scope, selected }), connections = store.connections();
        const connectionNames = [configuration.source, configuration.target].map(end => connections.find(connection => connection.id === end.connectionId)?.name);
        return compareProfileFileSchema.parse({ ...compareProfileFileIdentity, scope, connectionNames,
          profile: { name: selected.name, configuration: bindCompareProfileFile(configuration, profileFileSlots) } });
      },
      parse: raw => compareProfileFileSchema.parse(raw),
      matches: (scope, file) => scope.family === file.scope.family && scope.area === file.scope.area,
      ends: compareProfileFileEnds,
      save: (file, name, ids) => store.mutateDataCompareProfiles({ ...file.scope, kind: 'add', profile: { name,
        configuration: bindCompareProfileFile(file.profile.configuration, ids) } }),
    }, now);
  }
}
