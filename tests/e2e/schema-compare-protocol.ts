import { createServer, type AddressInfo, type Socket } from 'node:net';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import mysql from 'mysql2';
import { parseTableColumnDefinition } from '../../src/engine/tableColumnDefinition';

const fixtureRequire = createRequire(__filename);
const packetDirectory = join(dirname(fixtureRequire.resolve('mysql2')), 'lib', 'packets');
const column = (name: string) => ({ name, columnType: mysql.Types.VAR_STRING, characterSet: 45, columnLength: 4096,
  flags: 0, decimals: 0, catalog: 'def', schema: '', table: '', orgTable: '', orgName: '' });
const Packet: new (sequence: number, buffer: Buffer, start: number, end: number) => unknown = fixtureRequire(join(packetDirectory, 'packet.js'));
const { ColumnDefinition } = fixtureRequire(join(packetDirectory, 'index.js')) as {
  ColumnDefinition: { toPacket(definition: ReturnType<typeof column>, encoding: string): unknown };
};
const triggerColumns = ['name', 'tableName', 'event', 'timing', 'position', 'body', 'sqlMode', 'definer', 'charset', 'collation', 'databaseCollation'];

/** 离线协议夹具只监听回环临时端口；真实驱动/主进程/IPC 执行生产代码，不代表实库验收。 */
export async function comparisonProtocol(options?: { sourceBody: string; targetBody: string }) {
  const sockets = new Map<number, Socket>(), queries: string[] = [];
  let nextId = 100, held: (() => void) | undefined, holdNext = false, denyCancel = false;
  /** 同一份原定义同时用于 SHOW CREATE 与字段目录，协议夹具不能虚构互相矛盾的元数据。 */
  const definition = (source: boolean) => `CREATE TABLE \`${source ? 'source' : 'target'}\` (${source ? options?.sourceBody ?? '`id` int,`extra` decimal(30,8) DEFAULT 1234567890123456789012.12345678,KEY `extra_idx` (`extra`)' : options?.targetBody ?? '`id` int'}) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`;
  const server = createServer(socket => {
    const id = ++nextId; sockets.set(id, socket); socket.on('close', () => sockets.delete(id));
    const connection = mysql.createConnection({ stream: socket, isServer: true, connectTimeout: 0 }) as ReturnType<typeof mysql.createConnection> & {
      _resetSequenceId(): void; writeColumns(columns: unknown[]): void; writeTextRow(row: unknown[]): void; writeEof(): void; writePacket(packet: unknown): void;
    };
    connection.on('error', error => queries.push('夹具协议错误：' + String(error)));
    let quoted = 0, charset = 'utf8mb4', collation = 'utf8mb4_general_ci';
    /** 手工写协议行，避免测试服务器辅助函数改变空值或精度。 */
    const rows = (values: Record<string, unknown>[]) => {
      const names = Object.keys(values[0] ?? { empty: '' });
      connection.writeColumns(names.map(column));
      for (const value of values) connection.writeTextRow(names.map(name => value[name] === null ? null : String(value[name])));
      connection.writeEof(); connection._resetSequenceId();
    };
    const ok = () => { connection.writeOk(); connection._resetSequenceId(); };
    const deny = () => { connection.writeError({ code: 1142, message: '离线夹具拒绝未定义或写入命令' }); connection._resetSequenceId(); };
    const handle = (sql: string) => {
      queries.push(sql);
      if (sql.startsWith('KILL CONNECTION')) {
        if (denyCancel) { connection.writeError({ code: 1227, message: '离线夹具拒绝取消权限' }); connection._resetSequenceId(); return; }
        sockets.get(Number(sql.split(' ').at(-1)))?.destroy(); ok(); return;
      }
      if (sql.startsWith('SELECT VERSION()')) { rows([{ version: '8.4.11', sqlMode: '', currentDatabase: null, identifierCase: '0' }]); return; }
      if (sql.includes('@@hostname')) { rows([{ sqlMode: '', hostname: '离线协议夹具', port: '3306', serverId: '1', currentUser: 'test@localhost', connectionId: String(id), identifierCase: '0', uuid: 'offline-protocol' }]); return; }
      if (sql.includes('AS quoteShowCreate')) { rows([{ sqlMode: '', quoteShowCreate: quoted, charset, collation }]); return; }
      if (sql.includes('@@server_uuid')) { rows([{ uuid: 'offline-protocol' }]); return; }
      if (sql.includes(' AS visible')) { rows([{ visible: '1' }]); return; }
      if (sql === 'SHOW GRANTS') { rows([{ grants: 'GRANT TRIGGER ON `db`.* TO `test`@`localhost`' }]); return; }
      if (sql === 'SELECT @@SESSION.sql_mode AS mode') { rows([{ mode: '' }]); return; }
      if (sql.startsWith('SELECT ROW_FORMAT AS format,') && sql.includes('FROM information_schema.TABLES')) {
        rows([{ format: 'Dynamic', pageSize: '16384', filePerTable: '1' }]); return;
      }
      if (sql.startsWith('SHOW CREATE')) {
        const source = sql.includes('`source`'), name = source ? 'source' : 'target';
        const reply = () => rows([{ Table: name, 'Create Table': definition(source) }]);
        if (holdNext) { holdNext = false; held = reply; } else reply(); return;
      }
      if (sql.includes('FROM information_schema.TABLES')) { rows([{ charset: 'utf8mb4', collation: 'utf8mb4_bin' }]); return; }
      if (sql.includes('FROM information_schema.COLUMNS')) {
        const source = sql.includes(Buffer.from('source').toString('hex'));
        rows(parseTableColumnDefinition(definition(source), { dialect: 'mysql', mode: { ansiQuotes: false, noBackslashEscapes: false } }).columns.map(column => ({ name: column.name, nullable: column.nullable === false ? 'NO' : 'YES', extra: '', charset: null, collation: null }))); return;
      }
      if (sql.startsWith('SET ')) { if (sql.includes('sql_quote_show_create')) quoted = 1; if (sql.startsWith('SET NAMES')) { charset = 'utf8mb4'; collation = 'utf8mb4_bin'; } ok(); return; }
      deny();
    };
    connection.on('query', handle);
    let triggerReadPrepared = false;
    // 仅提供固定的双参数触发器目录读取。空结果也须有真实的预处理参数和结果列头。
    connection.on('stmt_prepare', (sql: string) => {
      if (sql.startsWith('SET ')) { handle(sql); return; }
      queries.push(sql);
      if (!sql.startsWith('SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tableName, ') ||
          !sql.includes('FROM information_schema.TRIGGERS WHERE BINARY EVENT_OBJECT_SCHEMA = BINARY ? AND BINARY EVENT_OBJECT_TABLE IN (BINARY ?)')) {
        deny(); return;
      }
      triggerReadPrepared = true;
      const header = Buffer.alloc(16);
      header.writeUInt32LE(1, 5);
      header.writeUInt16LE(triggerColumns.length, 9);
      header.writeUInt16LE(2, 11);
      connection.writePacket(new Packet(0, header, 0, header.length));
      for (const names of [['database', 'table'], triggerColumns]) {
        for (const name of names) connection.writePacket(ColumnDefinition.toPacket(column(name), 'utf8'));
        connection.writeEof();
      }
      connection._resetSequenceId();
    });
    connection.on('stmt_execute', (statementId: number, _flags: number, _iterations: number, values: unknown[]) => {
      if (!triggerReadPrepared || statementId !== 1 || !Array.isArray(values) || values.length !== 2 ||
          values[0] !== 'db' || values[1] !== 'source' && values[1] !== 'target') { deny(); return; }
      connection.writeColumns(triggerColumns.map(column));
      connection.writeEof();
      connection._resetSequenceId();
    });
    connection.serverHandshake({ protocolVersion: 10, serverVersion: '8.4.11', connectionId: id, statusFlags: 2, characterSet: 45, capabilityFlags: 0x00088200, authCallback(_params: unknown, done: () => void) { done(); connection._resetSequenceId(); } });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { port: (server.address() as AddressInfo).port, queries, hold() { holdNext = true; }, denyCancellation() { denyCancel = true; }, get waiting() { return !!held; }, get active() { return sockets.size; },
    async close() { for (const socket of sockets.values()) socket.destroy(); await new Promise<void>(resolve => server.close(() => resolve())); },
  };
}
