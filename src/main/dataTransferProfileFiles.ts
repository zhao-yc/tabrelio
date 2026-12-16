import { dataTransferProfileLimits } from '../shared/dataTransferProfiles';
import { bindTransferProfileFile, transferProfileConnectionIds, transferProfileFileEnds, transferProfileFileExportSchema,
  transferProfileFileIdentity, transferProfileFileSchema, type TransferProfileFile, type TransferProfileKind } from '../shared/dataTransferProfileFile';
import { profileFileSlots } from '../shared/profileFile';
import { ProfileFiles } from './profileFiles';
import type { LocalStore } from './storage';

const stores = {
  mysql: ['readMysqlDataTransferProfile', 'mutateMysqlDataTransferProfiles'],
  postgres: ['readPostgresDataTransferProfile', 'mutatePostgresDataTransferProfiles'],
  postgres_batch: ['readPostgresBatchDataTransferProfile', 'mutatePostgresBatchDataTransferProfiles'],
  cross_engine: ['readCrossEngineTransferProfile', 'mutateCrossEngineTransferProfiles'],
  sqlite: ['readSqliteDataTransferProfile', 'mutateSqliteDataTransferProfiles'],
  sqlite_network: ['readSqliteNetworkImportProfile', 'mutateSqliteNetworkImportProfiles'],
  sqlite_outbound: ['readSqliteOutboundTransferProfile', 'mutateSqliteOutboundTransferProfiles'],
} as const;
type TransferStore = Pick<LocalStore, typeof stores[TransferProfileKind][number] | 'connections' | 'connectionRevision'>;

export class DataTransferProfileFiles extends ProfileFiles<TransferProfileKind, TransferProfileFile> {
  constructor(store: TransferStore, now = Date.now) {
    super(store, {
      maxBytes: dataTransferProfileLimits.bytes,
      mismatch: '方案文件与当前传输入口不匹配，请在对应的传输窗口导入',
      exportRequest(raw) {
        const { kind, selected } = transferProfileFileExportSchema.parse(raw);
        return { scope: kind, selected };
      },
      read(kind, selected) {
        const configuration = store[stores[kind][0]]({ selected }), connections = store.connections();
        const connectionNames = transferProfileConnectionIds(configuration).map(id => connections.find(connection => connection.id === id)?.name);
        return transferProfileFileSchema.parse({ ...transferProfileFileIdentity, kind, connectionNames,
          profile: { name: selected.name, configuration: bindTransferProfileFile(configuration, profileFileSlots) } });
      },
      parse: raw => transferProfileFileSchema.parse(raw),
      matches: (kind, file) => file.kind === kind,
      ends: transferProfileFileEnds,
      save: (file, name, ids) => store[stores[file.kind][1]]({ kind: 'add', profile: { name,
        configuration: bindTransferProfileFile(file.profile.configuration, ids) } }),
    }, now);
  }
}
