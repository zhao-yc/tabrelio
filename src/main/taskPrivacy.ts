import { sqliteObjectsTaskMessage } from '../shared/sqliteObjectsFact';
import { sqliteTableMaintenanceTaskMessage } from '../shared/sqliteTableMaintenanceFact';
import { sqliteTableRenameTaskMessage } from '../shared/sqliteTableRenameFact';
import { sqliteTableRebuildTaskMessage } from '../shared/sqliteTableRebuildFact';
import { sqliteColumnsTaskMessage } from '../shared/sqliteColumnsFact';
import { sqliteImportTaskMessage } from '../shared/sqliteTableImportFact';
import { sqliteIndexesTaskMessage } from '../shared/sqliteIndexesFact';
import type { Command, TaskEvent } from '../shared/contracts';
import { sqliteTableCreateMessages } from '../shared/sqliteTableCreate';
import { sqliteTableExportMessages } from '../shared/sqliteTableExport';
import { sqliteTableEditMessages } from '../shared/sqliteTableEdit';

/** 服务端错误可能展开参数值；概要记录仅保存进度，不将错误原文写入本地库。 */
export function persistedTaskMessage(command: string, event: TaskEvent): string {
  if (command === 'postgres.roles.read') return event.status === 'completed' ? 'PostgreSQL 角色目录读取完成' :
    event.status === 'running' ? '正在读取 PostgreSQL 角色目录' : event.status === 'cancelled' ? '角色目录读取已取消' : '角色目录读取未完成';
  if (command === 'mysql.workbookExport') return event.status === 'completed' ? 'MySQL 或 MariaDB 工作簿已保存。' :
    event.status === 'cancelled' ? '工作簿导出已取消。' :
    event.status === 'running' ? '正在导出 MySQL 或 MariaDB 工作簿。' : '工作簿导出未完成。';
  if (command === 'postgres.workbookExport') return event.status === 'completed' ? 'PostgreSQL 工作簿已保存。' :
    event.status === 'cancelled' ? 'PostgreSQL 工作簿导出已取消。' :
    event.status === 'running' ? '正在导出 PostgreSQL 工作簿。' : 'PostgreSQL 工作簿导出未完成。';
  if (command === 'postgres.backup.database') return event.status === 'completed' ? 'PostgreSQL 数据库备份文件已保存。' :
    event.status === 'cancelled' ? 'PostgreSQL 数据库备份已取消。' :
    event.status === 'running' ? '正在生成 PostgreSQL 数据库备份。' : 'PostgreSQL 数据库备份未完成。';
  if (command === 'postgres.sqlFile.execute') return event.status === 'completed' ? 'PostgreSQL 文件事务已确认提交。' :
    event.status === 'running' ? '正在流式执行 PostgreSQL SQL 文件。' : 'PostgreSQL 文件未确认提交，请在原窗口核对回执。';
  if (command === 'postgres.table.import') return event.status === 'completed' ? 'PostgreSQL 已确认导入提交。' :
    event.status === 'running' ? '正在导入 PostgreSQL CSV。' : 'PostgreSQL 导入未确认提交，请在原窗口核对回执。';
  if (command === 'query.objectDefinition') return event.status === 'completed' ? '对象结构读取完成；定义正文和错误原文未保存。' : event.status === 'running' ? '正在读取对象结构；定义只留在当前窗口。' : '对象结构读取未完成；定义正文和错误原文未保存。';
  if (command === 'sqlite.incomingPage') return event.status === 'completed' ? 'SQLite关联子记录浏览完成；父键、子记录和错误原文未保存。' : event.status === 'running' ? '正在只读浏览SQLite关联子记录；关联值仅留在当前窗口。' : 'SQLite关联子记录浏览未完成；父键、子记录和错误原文未保存，请在原窗口核对。';
  if (command === 'sqlite.referencePage') return event.status === 'completed' ? 'SQLite外键浏览完成；关联值、父记录和错误原文未保存。' : event.status === 'running' ? '正在只读浏览SQLite父记录；关联值仅留在当前窗口。' : 'SQLite外键浏览未完成；关联值、父记录和错误原文未保存，请在原窗口核对。';
  if (command === 'sqlite.statistics') return event.status === 'completed' ? 'SQLite字段概况完成；筛选、极值和统计结果未保存。' : event.status === 'running' ? '正在统计SQLite字段；原值仅留在当前窗口。' : 'SQLite字段概况未完成；筛选、极值及错误原文未保存。';
  if (command === 'sqlite.calendar') return event.status === 'completed' ? 'SQLite日期分布完成。' : event.status === 'running' ? '正在统计SQLite日期分布。' : 'SQLite日期分布未完成。';
  if (command === 'sqlite.countRows') return event.status === 'completed' ? 'SQLite匹配行数统计完成。' : event.status === 'running' ? '正在统计SQLite匹配行数。' : 'SQLite匹配行数统计未完成。';
  if (command === 'sqlite.valueOptions') return event.status === 'completed' ? 'SQLite不同值读取完成；条件、搜索和候选值未保存。' : event.status === 'running' ? '正在读取SQLite不同值；原值仅留在当前窗口。' : 'SQLite不同值读取未完成；条件、搜索、候选值及错误原文未保存。';
  if (command.startsWith('sqlite.objects.')) return sqliteObjectsTaskMessage(command, event.status);
  if (command.startsWith('sqlite.tableMaintenance.')) return sqliteTableMaintenanceTaskMessage(command, event.status);
  if (command.startsWith('sqlite.tableRename.')) return sqliteTableRenameTaskMessage(command, event.status);
  if (command.startsWith('sqlite.tableRebuild.')) return sqliteTableRebuildTaskMessage(command, event.status);
  if (command.startsWith('sqlite.columns.')) return sqliteColumnsTaskMessage(command, event.status);
  if (command.startsWith('sqlite.indexes.')) return sqliteIndexesTaskMessage(command, event.status);
  if (command.startsWith('sqlite.tableImport.') || command.startsWith('sqlite.importSource.')) return sqliteImportTaskMessage(command, event.status);
  if (command === 'sqlite.tableCreate.apply') return event.status === 'completed' ? sqliteTableCreateMessages.committed : event.status === 'running' ? sqliteTableCreateMessages.running : sqliteTableCreateMessages.unknown;
  if (command === 'sqlite.tableCreate.preview') return event.status === 'completed' ? 'SQLite建表预览已生成，尚未写入；设计、SQL和默认值未保存。' : 'SQLite建表预览未交付；设计、SQL和默认值未保存。';
  if (command === 'sqlite.tableEdit.apply') return event.status === 'completed' ? sqliteTableEditMessages.committed : event.status === 'running' ? sqliteTableEditMessages.running : sqliteTableEditMessages.unknown;
  if (command === 'sqlite.tableEdit.preview') return event.status === 'completed' ? 'SQLite修改预览已生成，尚未提交；原值和SQL未保存到任务概要。' : 'SQLite修改预览未提交；原值和SQL未保存到任务概要。';
  if (command === 'sqlite.syntaxCheck') return event.status === 'completed' ? 'SQLite 语法检查结束，正文和诊断细节未保存。'
    : event.status === 'running' ? '正在准备 SQLite 语句进行检查。' : 'SQLite 语法检查未完成，正文和诊断细节未保存。';
  if (command === 'sqlite.tableExport' || command === 'sqlite.queryExport' || command === 'sqlite.workbookExport') return event.status === 'completed' ? sqliteTableExportMessages.completed : event.status === 'running' ? sqliteTableExportMessages.running : sqliteTableExportMessages.failed;
  if (command === 'files.preflight') return event.status === 'completed' ? '整文件导入预检已结束；未写入数据库，报告仅在当前窗口保留，字段名、字段值、文件路径和错误原文未保存。' : event.status === 'running' ? '正在只读预检导入文件；字段名、字段值、文件路径和错误原文未保存。' : '整文件导入预检未正常完成；未写入数据库，字段名、字段值、文件路径和错误原文未保存，请在当前窗口核对。';
  if (command.startsWith('table.filteredDelete.')) {
    const progress = event.tableFilteredDelete;
    if (progress?.commitAcknowledged) return '全部筛选行删除事务已确认提交；条件、旧值、SQL和快照路径未保存，请勿重复删除。';
    if (progress?.commitMayHaveBeenSent || progress?.outcome === 'unknown') return '全部筛选行删除结果未知，请核对准确目标；未自动重放，旧值和错误原文未保存。';
    if (progress?.rollbackAcknowledged && progress.transactionProtected) return '全部筛选行删除已确认整批回滚；条件、旧值及错误原文未保存。';
    return event.status === 'completed' ? '全部筛选行删除预览完成；尚未提交删除，完整旧值仅留在有界临时快照。' : '全部筛选行删除尚未确认提交；条件、旧值、SQL、快照路径和错误原文未保存。';
  }
  if (command.startsWith('table.filteredUpdate.')) return event.tableFilteredUpdate?.commitAcknowledged ? '全部筛选行填充事务已确认提交；筛选、原值、赋值、SQL和快照路径未保存，不要重复执行。' : event.tableFilteredUpdate?.commitMayHaveBeenSent || event.tableFilteredUpdate?.outcome === 'unknown' ? '全部筛选行填充结果未知，请核对服务器；未自动重放，原值和错误原文未保存。' : event.tableFilteredUpdate?.rollbackAcknowledged ? '全部筛选行填充已确认整批回滚；原值、赋值及错误原文未保存。' : event.status === 'completed' ? '全部筛选行填充预览完成；尚未提交修改，完整旧值仅留在有界临时快照。' : '全部筛选行填充尚未确认提交；筛选、原值、赋值、SQL、快照路径和错误原文未保存。';
  if (command.startsWith('result.insert')) return event.resultInsert?.commitAcknowledged ? '结果写入事务已收到提交成功响应；行值、映射SQL和错误原文未保存，请勿重复插入。' : event.resultInsert?.outcome === 'unknown' || event.resultInsert?.commitMayHaveBeenSent ? '结果写入状态未知，请核对目标表；未自动重试，行值和错误原文未保存。' : event.resultInsert?.rollbackAcknowledged ? '结果写入整批回滚已确认；行值和错误原文未保存。' : event.status === 'completed' ? '结果写入预览完成；数据仅存临时内存，未执行插入。' : '结果写入任务尚未确认提交；行值、映射SQL和错误原文未保存，请在原窗口核对。';
  if (command === 'table.exportFiltered') return event.status === 'completed' ? '服务器全部筛选行导出已完成；条件、原值、文件路径和错误原文未保存。' : event.status === 'running' ? '正在导出服务器全部筛选行；条件、原值、文件路径和错误原文未保存。' : '服务器全部筛选行导出未正常完成；请在原窗口核对文件状态，条件和错误原文未保存。';
  if (command === 'table.valueOptions') return event.status === 'completed' ? '服务器不同值读取已完成；筛选值、搜索模式、候选和错误原文未保存。' : event.status === 'running' ? '正在读取服务器不同值；筛选值、搜索模式和候选仅在当前窗口保留。' : '服务器不同值读取未完成；筛选值、搜索模式、候选和错误原文未保存，请在当前窗口核对。';
  if (command === 'table.statistics') return event.status === 'completed' ? '表数据统计已完成；筛选值、聚合结果和错误原文未保存。' : event.status === 'running' ? '正在统计服务器数据；筛选值和聚合结果仅在当前窗口保留。' : '表数据统计未完成；筛选值、聚合结果和错误原文未保存，请在当前窗口核对。';
  if (command === 'table.incomingReferences' || command === 'table.childReferencePage') return event.status === 'completed' ? '子记录只读任务已完成；关联值、记录和错误原文未保存。' : event.status === 'running' ? '正在读取子记录；关联值和记录仅在当前窗口保留。' : '子记录读取未完成；关联值、记录和错误原文未保存，请在当前窗口核对。';
  if (command === 'mysql.queryRelation' || command === 'table.referencePage') return event.status === 'completed' ? '关联只读任务已完成。' : event.status === 'running' ? '正在读取关联记录。' : '关联读取未完成，请在原窗口核对。';
  if (command === 'mysql.resultOriginOpen') return event.status === 'completed' ? '结果列来源核对已完成。' : event.status === 'running' ? '正在核对结果列来源。' : '结果列来源核对未完成。';
  if (command === 'mysql.queryRowSql' || command === 'sqlite.queryRowSql') return event.status === 'completed' ? '查询记录 SQL 已生成。' : event.status === 'running' ? '正在核对查询记录的原表来源。' : '查询记录 SQL 未生成。';
  if (command === 'mysql.queryRecordEdit' || command === 'mysql.queryBatchEdit' || command === 'mysql.queryReplaceColumns') return event.status === 'completed' ? '查询原记录核对已完成。' : event.status === 'running' ? '正在核对查询原记录。' : '查询原记录核对未完成。';
  if (command.startsWith('queryFileSources.')) return event.queryFileSource?.wrote === 'unknown' ? 'SQL文件替换结果不确定，请核对原文件；不自动重试，正文与路径未保存。' : event.queryFileSource?.wrote === 'yes' && event.status !== 'completed' ? 'SQL文件已写入，但附加处理未完成，请核对文件与来源状态，不要自动重试。' : event.status === 'completed' ? 'SQL文件任务已完成，正文与路径未写入任务概要。' : event.status === 'running' ? '正在处理SQL文件，正文与路径未写入任务概要。' : 'SQL文件任务未写入即已结束，输入保持；正文与路径未写入任务概要。';
  if (command === 'serverMonitor.read') return event.status === 'completed' ? '服务器监控快照读取完成；会话SQL、账号和错误原文未保存。' : event.status === 'running' ? '正在读取只读服务器监控；快照只留在当前窗口。' : '服务器监控读取未正常完成；会话SQL、账号和错误原文未保存，请在当前窗口核对。';
  if (command === 'serverMonitor.signal') return event.status === 'completed' ? '服务器已接受会话信号，请在原窗口核对观测结果。' : event.status === 'running' ? '正在处理服务器会话操作。' : '未确认服务器接受会话信号，请在原窗口核对回执。';
  if (command.startsWith('schema.tableCopyData.')) {
    const progress = event.tableCopyData;
    return progress?.dataCompleted ? '复制数据事务已收到提交成功响应；源行、确认文字及错误原文未保存。' : progress?.ddlCompleted ? '目标表已创建，数据未确认提交；保留目标，请人工核对，不重放或补DROP。' : progress?.ddlSubmitted ? '建表结果未知，保留目标，请人工核对，不自动重放。' : '结构及数据复制尚未确认发送DDL；行内容与错误原文未保存。';
  }
  if (command === 'table.apply') return event.status === 'completed' ? '数据提交任务已结束；确切提交结果请查看提交记录，SQL、字段值和错误原文未保存。' : event.status === 'running' ? '正在提交数据；SQL及字段值不写入任务概要。' : '数据提交任务未正常完成；请查看提交记录核对已确认或未知结果，不要重复执行原批次。';
  if (command.startsWith('excel.')) return event.status === 'completed' ? 'Excel 文件任务已完成；文件内容与字段值未保存到任务摘要。' : event.status === 'running' ? '正在处理 Excel 文件；进度与详细信息请在当前窗口核对。' : 'Excel 文件任务未完成；已提交批次与错误详情请在当前窗口核对，字段值和错误原文未保存。';
  if(command.startsWith('mysql.dataTransfer.'))return '数据传输记录不包含来源数据与服务器错误原文。';
  if(command==='schema.compareApply'||command==='schema.compareBatchApply')return '结构同步回执不含原定义、字段值或 SQL；执行如有中断，请核对目标定义。';
  if(command.startsWith('schema.compare'))return '结构比较仅供只读审查，尚未同步；原定义、默认值、注释和错误原文未保存。';
  if(command.startsWith('search.savedQueries'))return event.status==='completed'?'本地保存查询搜索批次已结束；搜索文字、正文、命中和错误原文未保存。':event.status==='running'?'正在搜索本地保存查询；正文及命中只在当前窗口保留。':'本地保存查询搜索未完成；搜索文字、正文、命中和错误原文未保存，请在当前窗口核对。';
  if(command.startsWith('search.structure'))return event.status==='completed'?'结构搜索批次已结束。':event.status==='running'?'正在只读搜索结构。':'结构搜索未完成，请在原窗口核对。';
  if(command==='search.recordRead')return event.status==='completed'?'记录定位已结束；键、字段值与错误原文未保存。':event.status==='running'?'正在只读定位记录；键与字段值只在当前窗口保留。':'记录定位未完成；键、字段值与错误原文未保存，请在当前窗口核对。';
  if(command.startsWith('search.data'))return event.status==='completed'?'数据搜索已结束；范围完成情况请在搜索窗口核对，搜索值、命中和错误原文未保存。':event.status==='running'?'正在搜索数据；搜索值及命中只在当前窗口保留。':'数据搜索未完成；搜索值、命中和错误原文未保存，请在搜索窗口核对。';
  if(command.startsWith('search.'))return event.status==='completed'?'结构搜索批次已完成；搜索文字、命中和错误原文未保存。':event.status==='running'?'正在搜索结构；搜索文字及命中只在当前窗口保留。':'结构搜索未完成；搜索文字、命中和错误原文未保存，请在搜索窗口核对。';
  if (command.startsWith('schema.tableCreate.') || command.startsWith('schema.tableCopyStructure.') || command.startsWith('schema.databaseDefaultEncoding.') || command.startsWith('schema.databaseDrop.') || command.startsWith('schema.databaseCreate.') || command.startsWith('schema.tableRename.') || command.startsWith('schema.tableAutoIncrement.') || command.startsWith('schema.tableDefaultEncoding.') || command.startsWith('schema.tableDrop.') || command.startsWith('schema.tableTruncate.') || command.startsWith('schema.tableComment.') || command.startsWith('schema.columns.') || command.startsWith('schema.indexes.') || command.startsWith('schema.foreignKeys.')) {
    const progress = command.startsWith('schema.tableCreate.') ? event.tableCreate : command.startsWith('schema.tableCopyStructure.') ? event.tableCopyStructure : command.startsWith('schema.databaseDefaultEncoding.') ? event.databaseDefaultEncoding : command.startsWith('schema.databaseDrop.') ? event.databaseDrop : command.startsWith('schema.databaseCreate.') ? event.databaseCreate : command.startsWith('schema.tableRename.') ? event.tableRename : command.startsWith('schema.tableAutoIncrement.') ? event.tableAutoIncrement : command.startsWith('schema.tableDefaultEncoding.') ? event.tableDefaultEncoding : command.startsWith('schema.tableDrop.') ? event.tableDrop : command.startsWith('schema.tableTruncate.') ? event.tableTruncate : command.startsWith('schema.tableComment.') ? event.tableComment : command.startsWith('schema.foreignKeys.') ? event.foreignKeyPatch : command.startsWith('schema.indexes.') ? event.indexPatch : event.columnPatch;
    return progress?.ddlCompleted ? '结构变更已收到成功响应，请核对最新定义；默认值、注释与错误原文未保存。' : progress?.ddlSubmitted ? '结构变更可能已执行，请核对服务器定义；未自动重放，错误原文未保存。' : '结构任务尚未确认发送 DDL；字段内容与错误原文未保存。';
  }
  if (event.status !== 'failed' && event.status !== 'cancelled') return event.message;
  if (command === 'query.executeParameterized') return '参数查询未完成，请在当前标签核对已执行语句和事务状态；参数值未写入任务记录。';
  if (command === 'query.exportStream') {
    const progress = event.queryExport;
    return `完整导出未完成，已完成 ${progress?.statementsCompleted ?? 0} 条 SQL、写入 ${progress?.rowsWritten ?? 0} 行；${progress?.fileCommitted ? '文件已经保存。' : '文件未确认保存。'}请核对数据库状态，错误原文及参数值未写入任务记录。`;
  }
  return event.message;
}

/** 执行历史保存模板；新执行导出同样隐藏可能含真实参数的错误原文。 */
export function persistedQueryError(command: Command, message: string): string {
  if (command === 'query.objectDefinition') return '对象结构读取未完成，细节仅在当前窗口显示；定义正文未保存。';
  if (command === 'query.executeParameterized') return '参数查询失败，细节仅在当前标签显示；参数值未保存。';
  return command === 'query.exportStream' ? '执行未完成，细节仅在当前标签显示；错误原文及参数值未保存。' : message;
}
