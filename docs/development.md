# 开发与测试

2026-12-04 新增[SQLite 主键比较与同步](development/sqlite-indexes-20261101.md#sqlite-主键比较同步)：单表和多表结构比较可对照行内或表级主键，按目标字段映射复合顺序、排序规则、冲突策略、自增和名称，沿现有表重建预览提交新增、替换或删除。来源声明无法完整解析时保留只读差异。相关单测、严格类型检查和生产构建通过，Electron、Windows 和安装包另验，暂不发布。

2026-12-04 新增[SQLite 外键比较与同步](development/sqlite-indexes-20261101.md#sqlite-外键比较同步)：单表和多表结构比较按声明序号对照外键，支持复合映射、自引用、删除／更新动作、延迟策略及新增、替换和删除。复杂旧语法保留只读差异，沿表重建事务核对目标原声明。相关单测、严格类型检查和生产构建通过，Electron、Windows 和安装包另验，暂不发布。

2026-12-04 接续[SQLite 异名父表外键映射](development/sqlite-indexes-20261101.md#sqlite-外键比较同步)：多表比较沿已确认的表配对映射来源父表到目标父表，复核目标目录后再进入统一重建预览。定向测试和类型检查通过，Electron、Windows 和安装包另验，暂不发布。

2026-12-04 接续[SQLite 单表外键父表选择](development/sqlite-indexes-20261101.md#sqlite-外键比较同步)：单表比较可选择目标父表以完成异名外键映射，沿现有外键重建预览提交。结构比较定向测试、严格类型检查和生产构建通过，Electron、Windows 和安装包另验，暂不发布。

2026-11-05 接续[SQLite多页草稿分组恢复](development/sqlite-draft-groups-20261105.md)：第二版文件保留变更原页、页长与活动分组；Main在同一只读核验中为各组签独立新能力，全部来源按原窗口归属登记与清理。恢复后零读取切组、各组独立撤销／放弃、再次保存及统一事务已接通；Mac真实两owner正常应用重启、后组原值冲突拒绝和一次提交通过。第一版继续兼容；Windows、安装包和完整会话恢复继续，暂不发布。

2026-11-05 接续[MySQL／MariaDB多页草稿文件分组恢复](development/table-draft-groups-20261105.md)：新版文件保留有修改的原页号、页长及活动分组，旧版格式兼容；正式Main文件IO与原行独立只读核验保持，恢复后分组本地切换、独立编辑／撤销／放弃和再次保存，仍须统一预览并明确一次提交。关闭原表标签后新建表页的五基线Mac窗口验收及完整证据见报告；Windows、新安装、应用冷重启及完整会话恢复另验，暂不发布。

2026-11-05 新增[MySQL／MariaDB多页草稿工作区](development/table-edit-workspace-20261105.md)：同表同查询保留最多16个原页，各页独立历史，缓存返回零读取；干净页也可聚合后台修改，沿原Main预览与一次事务提交。逐页放弃、全组草稿保存及未知结果整组保护已接入，取消干净页批量窗口仍保持后台退出保护；完整证据及平台限制见报告，暂不发布。

2026-11-05 新增[MySQL／MariaDB提交结果核对](development/table-apply-recovery-20261105.md)：投递前占用一次机会，异常只按严格同批独立回执恢复终态，未知或已提交的旧草稿须实际重读才恢复编辑。父组件覆盖旧回调／连接修订／迟到ACK，实库窗口验证四类异常，完整证据和平台限制见专项报告，暂不发布。

2026-11-05 新增[MySQL／MariaDB勾选逐条批量表单](development/record-batch-edit-20261105.md)：独立窗口RAM、准确完整页／勾选来源、原RecordFormPanel和useRecordViews复用、一次发布及原DraftHistory。最终相关22文件757项、严格类型／构建及Mac原五兼容基线真实窗口通过；最终完整1304文件27157项通过／10既有平台条件跳过，完整范围见报告，暂不发布。

2026-11-05 新增[SQLite勾选记录逐条批量表单](development/sqlite-record-batch-20261105.md)：原完整记录编辑器复用、纯内存逐行缓冲、来源与旧回调保护、差异整批验证后一次发布。相关7文件222项通过，离线窗口入口 node scripts/sqlite-workspace-ci.mjs record-batch；最终完整27060项通过／10既有平台跳过，严格类型／构建及Mac新批量表单与原统一填充两项原生通过，详见报告。Windows／安装另验，暂不发布。

2026-11-05 新增[SQLite多页草稿文件保存与显式恢复](development/sqlite-table-draft-files-20261105.md)：全部已暂存变化／完整旧行和定位保存，正常重启后明确选择、独立只读核验再恢复为新草稿，仍须预览及明确提交。保int64／动态类型／空BLOB／DEFAULT、目的地库与日志保护；最终完整27020通过／10既有条件跳过、340项相关及Mac两项原生通过，D04／R02仍部分，暂不发布。

2026-11-05 接续[SQLite草稿逐页放弃](development/sqlite-workspace-page-discard-20261105.md)：确认后仅移除准确原页，后台页零读取，当前页只重读同一偏移，其它页草稿与undo／redo保持；读取失败回到其它有效原页。16页满额可明确释放一个槽，输入／预览／busy及unknown不允许拆组。248项相关、类型／构建、完整26970项通过／10既有平台跳过及Mac真实窗口通过；Windows／安装另验，暂不发布。

2026-11-05 接通[SQLite跨页草稿工作区](development/sqlite-multipage-workspace-20261105.md)：最多16份原页保留草稿／撤销历史，缓存返回不重读，干净页也可发起全部修改统一预览和一次提交，回滚留全组、unknown锁全组。391项相关、类型／构建、完整26958项通过／10既有条件跳过及Mac三项原生通过；Windows／安装另验，D04／R02继续部分，暂不发布。

2026-11-05 新增[SQLite多页统一事务底层](development/sqlite-multipage-edit-core-20261105.md)：原预览协议可组合最多16个同表原页，整批预算保持，Main逐页签发与撤权，原一次BEGIN／COMMIT逐行冲突检查覆盖全部页。240项相关、类型／构建及Mac真实Main→Runtime→worker协议专项通过；完整回归26936项通过／10既有条件跳过。跨页草稿UI尚未接通，旧脏稿翻页保护保持，暂不发布。

2026-11-05 新增[查询结果记录树与完整JSON](development/query-readonly-record-20261104.md)：原详情覆盖当前结果、整理视图和固定快照，保留唯一键／同名列、协议原文和SQLite逐格类型；提取共用只读呈现层，原SQLite表页独立模型保持。342项相关、类型／构建及Mac完整工作区／原只读／原可写树通过；完整单元26889通过／10既有条件跳过，Windows／安装另验，暂不发布。

2026-11-04 新增[SQLite只读记录树与完整JSON](development/sqlite-readonly-record-20261104.md)：准确原页及存储类型事实绑定，纯Renderer展示、完整2MiB双预算，隐藏节点编辑控件；144项相关、完整26861项及类型／构建通过，Mac新只读／原浏览／原可写树三项窗口通过。离线入口node scripts/sqlite-workspace-ci.mjs readonly-record；Windows／安装另验，暂不发布。

2026-11-04 新增[SQLite记录树与节点编辑](development/sqlite-record-tree-20261104.md)：抽取共享有界JsonLexicalTreeView，复用原词法跨度操作及最小泛型编辑器；SQLite父窗口绑定准确值数组和节点独占token，不新增IPC。368项相关、严格类型／构建及Mac新树／原整行JSON／原关联三项窗口通过；离线入口node scripts/sqlite-workspace-ci.mjs record-tree，保持原期限、零自动重试与owner退出账本，暂不发布。

2026-11-04 新增[SQLite整行JSON编辑](development/sqlite-record-json-20261104.md)：纯Renderer严格typed整行编译，现有词法预检识别重复成员、2MiB双预算及同步票据守卫；复用原字段窗口、Editor和集中提交。136项相关、严格类型／构建及Mac新JSON与原关联编辑两项窗口通过；离线入口node scripts/sqlite-workspace-ci.mjs record-json，保持原owner／期限／零自动重试，暂不发布。

2026-11-04 新增[SQLite关联独立表页](development/sqlite-related-table-20261104.md)：严格relation合同及统一谓词编译，Main逐快照核双端元数据，固定关联贯穿派生读取与私有编辑快照；Renderer内存来源和reserved标签失效保护。15份相关文件319项通过，Mac关联表页及既有关系图整例通过；离线入口为node scripts/sqlite-workspace-ci.mjs related-tables，保持120秒、1worker、0重试及原owner退出账本，暂不发布。

2026-11-04 已建立[Mac 完整单元回归基线](development/macos-unit-baseline-20261104.md)：Node 24.17.0、1,269 套件／26,525 项通过、10 项原 Windows 条件跳过，严格类型及构建通过。开发 Node 要求为 24.17.0 或更高的 24.x，新增 `pnpm check:runtime` 与测试前原生 API 预检；旧运行时失败、夹具修复及未验平台分别留证。

SQL 编辑新增[语句导航](development/statement-navigation-20261103.md)：复用原执行扫描器的纯模块及独占Worker，保持原引擎导出、20MiB和当前语句限制；固定线程预算及永久来源失效，不新增数据库或IPC写协议。原执行扫描、Worker、命令和Windows真实窗口分别验收，Mac／安装继续独立记录。

新增[查询脚本本地语法检查](development/sql-syntax-check-20261103.md)，固定范围问题、UTF16映射、独占Worker及过期标记清除。139项相关、严格类型、同2GiB构建及Windows真实菜单／模型整例通过；完整MariaDB／SQLite方言、Mac和安装另验，暂不发布。

新增[查询中查看对象结构](development/object-definition-20261103.md)：类型化 IPC、独立语义分析、原会话读取与取消收尾；保持 SQLite 原业务单值预算。源码、实际窗口及 MySQL 只读实库证据分别记录，Mac／安装及完整版本矩阵另验，暂不发布。

声明定位已[去除冗余补全候选计算](development/definition-work-cost-20261103.md)，保留完整 AST、语法和作用域校验。后续核对准确 d066 的 Mac Intel／arm64 字段概况原整例通过；Windows 种子超时、Intel Worker 超时及 arm64 引用退出未确认分别保留，不泛化为三平台通过，暂不发布。

数据浏览新增[SQLite 全筛选字段概况](development/sqlite-statistics-20261103.md)：实际存储类型、NULL／非空、类型内不同值和准确极值，独立只读聚合，不拉取全表或改草稿。277 项相关与后续 37 项定向分轮、类型、同 2 GiB 构建及 Windows 原完整窗口通过；原 ER 真实 Main／MySQL 8.4 另已[验收并精确清理](development/relationship-diagram-live-20261103.md)。Mac／安装及完整剖析／模型仍待验，暂不发布。

SQL 高频编辑新增[本文别名／CTE F2 重命名](development/local-rename-20261103.md)：完整绑定组、原模型版本、线程及中文拒绝提示，不执行 SQL。482 项相关、严格类型、同 2 GiB 构建及 Windows 双方言原完整窗口通过；四次真实修改及整组撤销／重做、冲突零改、资源核清。新 Mac／安装另验，O05 保持部分，暂不发布。

SQL 编辑新增[SQLite 本文关系引用](development/sqlite-local-references-20261103.md)：复用本地方言作用域、ASCII 折叠与准确 UTF16 范围，独立线程无数据库端口；原函数误跳及共享补全竞态已修复。395 项相关、严格类型、同 2 GiB 堆构建及 Windows 双驱动原完整用例通过，资源核清；旧 ARM 构建失败保留，新三平台／安装另验，O05 仍部分，暂不发布。

SQL 编辑新增[MySQL／MariaDB 本文关系引用](development/local-references-20261103.md)：沿原声明语义索引作用域、CTE 链及派生别名，独占线程并核会话代次；Monaco 树关闭取消已局部修复，非取消错误仍上报。203 项相关、严格类型／构建及 Windows 原工作区四次真实引用跳转通过，原客户端 exit0、资源核清；Mac／安装及完整语义另验，暂不发布。

表数据统计新增[全表数值分布](development/table-histogram-20261103.md)：原独立只读事务、精确量化区间、binary浮点极值、数量／范围／来源核对及取消双终态。322项相关、严格类型／构建及六端点2880次只读语义通过；准确 ae5 的 Windows／两种 Mac 架构组件各两例及六份原件已核。物理表实库 UI／安装另验，暂不发布。

SQLite 物理表页新增[只读关系图](development/sqlite-relationships-20261103.md)：严格独立IPC、原页摘要和窗口发布门，所选表共用只读结构快照；隐式父主键按声明序号解析，问题引用保留提示，不读取业务行。110项相关及70项离线CI／父页保护、类型／构建、Windows 正式客户端已验；准确3215三平台源码各1例及原件已核，安装另验，暂不发布。

表页新增[只读关系图](development/relationship-diagram-20261103.md)：复用目录与独立元数据任务，串行、双终态取消及原来源撤销；复合／自引用／跨库未读目标分明，确定性布局避免连线穿过第三张表。准确 c1 的 Windows／两种 Mac 架构专项与六份明暗原件已核；另备实库读取门，含原回归 81 项、类型及默认隔离通过，实际实库未跑。实库／安装与完整 ER 建模另验，暂不发布。

查询编辑新增[常用函数参数提示](development/sql-signatures-20261103.md)：固定方言签名、有界词法参数定位、Monaco 原提示及模型／会话守卫；无会话零 IPC，已有 MySQL 会话仅读模式缓存。198 项相关、类型／构建与 Windows 三方言原工作区整例通过，失败原件分别保留；Mac／安装及完整语义辅助另验，暂不发布。

SQLite 全表不同值新增[次数排序](development/sqlite-value-frequency-20261103.md)：严格可选枚举、完整分组先排序后限量、64位计数校验及原取消门。81 项相关、类型／构建、表／视图真实 worker 与 Windows 正式客户端通过；Mac／安装另验，暂不发布。

结果不同值选择新增[本地次数排序](development/query-result-value-frequency-20261103.md)，完整匹配候选排序后分页，保留原编号与勾选，不增加查询。184 项相关、类型／构建及 Windows 明暗真实组件通过；完整驱动工作区、Mac／安装另验，暂不发布。

表页新增[服务器不同值按次数排序](development/table-value-frequency-20261103.md)，复用原只读任务及筛选合并，旧缺省报文保持。265 项相关、六端点 450 次只读派生查询及 Windows 明暗组件另证；后续 [MySQL 8.4 物理表窗口](development/table-value-frequency-live-20261103.md)已通过并核清准确库，Mac／安装另验，暂不发布。

JOIN 的准确 `0d3759b4` 已通过[三平台原十二例及 arm64 显示恢复](development/foreign-key-join-display-lease-20261103.md#0d3759b4-三平台实测闭合)，原窗口门、时限及业务断言保持；全部几何、退出回执、报告摘要与上传原件已核。仅源码组件，不代替实库、安装及后续功能验收，暂不发布。

MySQL／MariaDB 高频编辑新增[本文声明跳转](development/mysql-definition-20261103.md)：复用原 AST、会话模式缓存及有界 Worker，通用渲染 provider 同时保持 SQLite 导航。187 项相关、84 项最终定向分轮通过，严格类型／构建与 Windows 三次 F12、一次 Ctrl 点击通过，原资源核清；Mac／安装另验，暂不发布。

JOIN 三平台组件验收已定位并修复[运行入口的 NODE_PATH 注入](development/foreign-key-join-ci-env-20261102.md)：保留原守卫及十二例，改用固定清洗运行器。260 项相关、严格类型／YAML 和本机注入环境后的十二窗口单轮通过；三份原失败分别保留，新头远端结果继续回读，暂不发布。

SQLite 查询新增[字段悬停说明](development/sqlite-field-hover-20261102.md)：准确声明与 main／temp 来源、局部输出未知类型、最近层解析及原串行生命周期保护。235 项相关、52 项最终定向及 4 项独立 SQLite 裁决分轮通过，类型／构建及 Windows 原整例四次真实悬停通过，原资源核清。Mac／安装与远端 CI 另验，暂不发布。

外键 JOIN 新增[明细完整输出去重](development/table-foreign-key-join-distinct-20261102.md)：DISTINCT、投影内排序校验及模式草稿保留。373 项相关、严格类型／构建、六端点 360 次零写入派生表 SELECT 与 Windows 十二例组件通过；新增三平台独立组件 CI，远端实际结果另验，Mac／安装未验，暂不发布。

外键 JOIN 新增[HAVING 聚合后筛选](development/table-foreign-key-join-having-20261102.md)：13 运算符、嵌套组、启停、按稳定输出身份跟随改名并防同名重建接管，WHERE／HAVING 独立。354 项相关、严格类型／构建、六端点最终 2130 次严格模式 SELECT 及 Windows 十例组件通过，准确资源核零；Mac／安装另验，暂不发布。

外键 JOIN 新增[分组与聚合查询](development/table-foreign-key-join-summary-20261102.md)：独立明细／聚合草稿、GROUP BY、七种函数、自定义别名与指标排序，原 WHERE 先行且不自动执行。321 项相关、严格类型／构建、六端点 1320 次严格分组模式 SELECT 和 Windows 八例组件通过，准确资源核零；HAVING、Mac／安装继续，暂不发布。

外键 JOIN 新增[嵌套条件组](development/table-foreign-key-join-groups-20261102.md)：混合 AND／OR、最多 16 组／8 层、局部草稿、稳定重编号及键盘／IME 路由。286 项相关、严格类型／构建、六端点真实表 840 次 SELECT 和 Windows 六例原生组件通过；六隔离库及窗口资源已核零，Mac／安装另验，暂不发布。

“按外键生成 JOIN 查询”新增[双方 WHERE 条件筛选](development/table-foreign-key-join-filter-20261102.md)：13 种运算符、AND／OR、集合／区间、NULL 及启停，复用精确值与原意图保护。213 项相关、类型／构建、六端点真实外键表 600 次 SELECT 及 Windows 四个原生组件通过，准确隔离资源已核零；派生表及首轮窗口失败保留，Mac／安装另验，暂不发布。

“按外键生成 JOIN 查询”新增[双侧多列排序与行数上限](development/table-foreign-key-join-order-20261102.md)，含 NULL 位置、优先级、未输出字段和原来源保护。107 项相关、严格构建／类型、六端点 48 份只读合成 SELECT，以及 Windows 明暗原生组件两例通过；组件与实库证据分开记录，物理表完整 GUI、Mac／安装另验，暂不发布。

SQLite 已有字段新增[显式 NOT NULL 编辑](development/sqlite-not-null-20261102.md)：严格布尔补丁、准确声明跨度、主键隐含规则、独立预览计数及草稿保护，复用原事务和完整数据比较。31 份相关测试分轮共 1,013 项、严格构建及 Windows 十二模式单轮通过，真实拒绝／回滚、明暗截图、旧预览与资源已核；Mac／安装另验，暂不发布。

SQLite 已有 CHECK 已接入[原表重建编辑区](development/sqlite-check-ui-20261102.md)：完整原文、增改删、多行表达式及四类约束共同预览，准确原文与独立风险确认，完整草稿和来源保护。952 项相关、严格构建及 Windows 十模式分轮验收通过；真实最终 CHECK 拒绝／回滚、明暗截图、旧预览及资源核清。Mac／安装另验，暂不发布。

SQLite 已有 CHECK 已接入[受限预览与独立事务](development/sqlite-check-engine-20261102.md)：Main／Runtime 独立重算、原名 CREATE 与最终显式复制、完整 CHECK 定义、四次 worker 比较及检查开启状态保护。919 项相关回归、类型／构建及原八个 Windows 窗口整例通过，晚期真实回滚、旧预览及资源已核；编辑区、Mac 及安装继续，不计完整可用 CHECK 或发行，暂不发布。

SQLite CHECK 新增[限定引用私有定义与原名重建证明](development/sqlite-check-qualified-copy-20261102.md)：只在真实 CHECK 表达式内迁移本表字段，最终原名表达式保持，四种布局和原表删除后的真实回滚已有 native 内存证明。31 项新专项、858 项相关、类型／构建和原八个窗口整例通过，旧预览及资源核清；Main／Runtime 与编辑区仍须接入，未开放新写入口，暂不发布。

SQLite 源码验收新增[管理专项按职责分片](development/sqlite-ci-management-shards-20261102.md)：原管理作业确认超过 20 分钟上限，现按结构管理／表重建／记录操作拆分，原 27 专项每平台各一次，所有时限、断言及资源门保持。61 项配置守卫、严格类型和独立 YAML 对照通过；远端三平台新轮另验，旧取消保留，暂不发布。

SQLite 已有 CHECK 新增[准确声明模型与编译](development/sqlite-checks-plan-20261102.md)：原跨度及序号绑定、行内／表级、受限表达式隔离、增改删及四类约束名称交换，旧兼容冲突子句只读记录。65 项新增、830 项相关、类型／构建及原八个窗口整例通过；限定引用在私有重建中的问题已由 native 确认，独立事务和编辑区仍须完成，尚无新写入口，暂不发布。

SQLite 已有 UNIQUE 管理已接入[原表重建编辑区](development/sqlite-unique-ui-20261102.md)：原文查看、增改删、有序复合／生成字段、排序规则、冲突策略及主外键共同预览，完整草稿和独立风险确认。765 项相关、类型／构建及 Windows 八个窗口用例分两轮通过；首轮定位失败／worker 收尾超时和原目录保留，明暗截图、能力及通过用例资源已核清。Mac／安装另验，暂不发布。

SQLite 已有 UNIQUE 约束已接入[组合计划与独立事务](development/sqlite-unique-engine-20261102.md)：Main／Runtime 独立重算，准确计数和补丁绑定，与主外键／字段／实际顺序组合；完整复制、父键及 WR 派生索引方向均核验。738 项最终相关回归、严格类型／构建及原 Windows 六个窗口整例通过，七份旧预览保持、能力和资源核清；编辑区仍待接入，不计完整可用 UNIQUE 功能或发行，暂不发布。

SQLite 已有 UNIQUE 约束新增[准确声明模型与增改删编译](development/sqlite-unique-plan-20261102.md)：按原序号和完整 SQL 定位，支持行内／表级、复合字段、生成字段、排序规则及冲突策略，区分重复声明与自动索引合并。50 项新增原生语义和 711 项相关回归、类型／构建通过；本阶段尚无 UNIQUE 写入口，独立事务和编辑区继续，不增加完整 R02 或发行计数。

SQLite 已有主键管理已接入[原表重建编辑区](development/sqlite-primary-key-ui-20261102.md)：查看、增改删、复合字段、排序规则、冲突策略、自增及准确原文确认，与字段／顺序／外键共同预览；局部草稿、关闭／重读、忙态及来源失效保护保持。661 项相关、最终 111 项定向复核、类型／构建及 Windows 六个原生整例通过，明暗主题最小窗口截图与资源已核验。Mac 两架构和安装另验，不计完整 R02 或正式发行，暂不发布。

SQLite 已有主键管理已接入[组合计划与独立事务](development/sqlite-primary-key-engine-20261102.md)：主外键、类型／默认值及列顺序可同批编译；两级重算、新整数行身份、WR 主键顺序、自增启停／换列和最终父键检查已贯通原能力链。638 项相关、严格类型／构建及原窗口四例通过；五份原预览保持，能力与资源核清。主键编辑区尚未接入，不计完整可用功能，暂不发布。

SQLite 已有主键管理推进至[声明读取与增改删编译](development/sqlite-primary-key-plan-20261102.md)：准确区分行内／表级、复合顺序、排序规则、冲突动作和自增，保留未改原文及表选项。新增 54 项原生内存语义测试；595 项相关、严格类型／构建及原窗口四例通过，五份原预览保持。尚未开放主键写入口；真实身份转换、自增及父键迁移、Main／Runtime 和界面继续，暂不发布。

SQLite 已有外键管理已接入[原表重建编辑区](development/sqlite-foreign-keys-ui-20261102.md)：查看、新增／修改／移除、有序复合映射、暂存及关闭保护，与字段／顺序共同预览并额外确认；整批回滚显示不含业务值的检查类别。541 项相关、最终 88 项定向复核、类型／构建和 Windows 原生四例通过，能力及资源核清。Mac 两架构与安装另验，R02 仍部分完成，暂不发布。

SQLite 已有外键管理已[贯通 Main 与独立 writer](development/sqlite-foreign-keys-engine-20261102.md)：结构化预览、两级重算、完整候选及外键语义／具体违规核对，支持增改删与类型／顺序组合。516 项相关、类型／构建及原 Windows 重建两整例通过；新编辑区、诊断和 GUI 接续，尚不计完整可用功能，暂不发布。

SQLite 已有外键管理推进至[声明定位与增改删编译](development/sqlite-foreign-keys-plan-20261102.md)：结构模型、准确原文／位置、复合字段和真实 SQLite 动作核对已完成，Main／事务／界面接续。488 项相关、类型／构建及原重建两整例通过；尚无新用户入口，不计可用功能，暂不发布。

SQLite 查询结果新增[固定结果对比](development/sqlite-result-comparison-20261102.md)：明确原类型匹配键、四类差异、同显示值类型变化及明细；不重查。1779 项相关、类型／构建及 Windows 原工作区真实滚动专项通过；Mac／安装另验，暂不发布。

SQLite 查询结果新增[列统计](development/sqlite-result-statistics-20261102.md)：筛选后／勾选范围、精确数值、混合类型计数与原字节极值，不重查；1752 项相关、类型／构建及 Windows 原工作区整例通过。Mac／安装另验，暂不发布。

SQLite 查询结果新增[临时整理](development/sqlite-result-memory-20261102.md)：本标签暂存完整配置，重新查询后明确应用，保留类型条件、多列排序和整步撤销；失败／无列结果仍可主动丢弃。类型／构建、1728 项相关及 Windows 原工作区专项通过；Mac 与安装继续，暂不发布。

SQLite 字段重建验收[补齐本机列布局读取](development/sqlite-rebuild-observer-20261102.md)：原 Mac 失败准确记录总白名单漏掉 `sqlite.tableLayout.get`，原字段／目标限制和全部断言保持。Windows 成功／回滚两整例、381 项相关及类型检查通过，cap 与 worker 核验完成；Mac 仍待本提交实际 CI，暂不发布。

SQLite 原生验收新增[观察端口回传调整](development/sqlite-native-observation-20261102.md)：逐边界仍执行原 Main 检查，完整业务断言继续读全量回执。原 288 个断言及退出门保留，Windows 同产品只读整例从上轮约 109 秒到本轮 37.8 秒，分页请求与原值完整一致；Mac 实测继续，暂不发布。

SQLite 表格新增[筛选展开后的可操作高度修复](development/sqlite-table-height-20261102.md)：筛选区内部滚动、网格保留数据行、窄窗口底栏完整换行。Windows 最小窗口原编辑整例及原只读表页整例通过，类型／构建及 113 项相关通过；Mac 超时与重建失败仍独立跟进，暂不发布。

SQLite 查询结果新增[命名整理方案](development/sqlite-result-presets-20261102.md)：保存／覆盖／改名／删除、类型预览、共同应用筛选排序及重启读回；本机配置与原 CAS 共用，不重查。类型、59 份 1719 项相关、构建及 Windows 原工作区整例通过；Mac／安装与既有表格、重建失败独立跟进，暂不发布。

SQLite 查询结果新增[不同值勾选](development/sqlite-result-value-options-20261102.md)：原返回全行、类型与计数、搜索／分页、包含／排除及草稿审阅，不重查。类型、59 份 1714 项相关、构建和 Windows 原工作区整例通过；上一提交两种 Mac 查询首例通过、后续表页超时独立记录，暂不发布。

SQLite 查询结果新增[原格与勾选值快捷条件](development/sqlite-result-shortcuts-20261102.md)：保留实际存储类型，排除当前格仍保留其它非 NULL 类型，混合勾选生成类型化 OR／IN 草稿；不重查。类型、58 份 1671 项相关、构建及 Windows 原工作区整例通过；不同值候选与 Mac／安装继续，暂不发布。

SQLite 查询结果新增[显式类型筛选](development/sqlite-result-filter-20261102.md)：文本、整数、实数、BLOB 与 NULL、范围／列表及嵌套条件，共用原多列排序、清除与整理历史，不新增数据库请求。类型、976 项相关、构建及 Windows 原工作区整例通过；候选值／单格快捷条件与 Mac／安装继续，暂不发布。

SQLite 查询结果新增[本地多列排序](development/sqlite-result-sort-20261102.md)：原存储类型、精确数值与固定 UTF-8／字节序，支持列头、独立草稿、优先级及撤销重做，不重发 SQL。类型、23 份 732 项相关、构建和 Windows 原工作区整例通过；完整 typed 筛选入口继续开发，暂不发布。

SQLite 工具栏迁移后的[测试导航修正](development/sqlite-test-navigation-20261102.md)恢复两个父级夹具，并通过真实滚轮观察虚拟行；原编辑断言、期限和资源保护完整保留。Windows 最小窗口原生整例通过，macOS 复验继续，暂不发布。

SQLite 查询结果新增[逐格类型与版本 2 快照](development/sqlite-result-storage-20261102.md)：实际回包保留动态存储类型，保存后新进程离线重开不丢 int64、TEXT、NULL 或 BLOB；旧快照兼容。本机类型、732 项相关及原工作区源码专项通过，完整本地筛选排序入口继续开发，暂不发布。

SQLite 表格新增[自适应操作栏](development/sqlite-table-toolbar-20261102.md)：完整按钮按空间进入“更多”，修复固定单行撑开根容器的路径；原业务处理器及菜单失效保护保持，三平台验收继续，暂不发布。

分组菜单新增[聚焦与背景滚动修正](development/action-menu-focus-20261102.md)：程序聚焦不滚动工作区，键盘只滚动本层菜单；来源、权限及外部关闭保护保持。Windows 源码原导航、表页和索引验证通过，三平台专项继续，暂不发布。

SQLite 原字节读取已[接入实际 worker](development/sqlite-native-runtime-20261102.md)：查询结果保留原存储类型，坏 TEXT 明确失败；固定资源构建、摘要校验和私有调用隔离已接线。Windows 源码工作区及相关测试通过，Mac 与打包范围另行验收，暂不发布。此前[语句适配器](development/sqlite-raw-statement-20261102.md)与[有界批次](development/sqlite-raw-frames-20261102.md)记录保留为接入前的独立证据。

SQLite 表／视图新增[只读表页原TEXT字节保护](development/sqlite-page-text-20261102.md)：坏编码拒绝整页，有效NUL／BOM／真实替代字符保留；原分页、排序及其它存储类型保持；任意 SQL 结果现已接入原字节 worker，见上方接入记录，暂不发布。

SQLite 表／视图新增[全表不同值勾选筛选](development/sqlite-value-options-20261102.md)：独立只读候选、全表搜索、原类型与NULL勾选、计数和取消，先加入草稿再明确应用；分页、导出、生成查询及命名方案共用，暂不发布。

SQLite 表／视图新增[文本首尾与排除筛选](development/sqlite-text-filter-20261102.md)：不包含、开头是／不是、结尾是／不是，按TEXT原文保留大小写、NUL与通配字符；分页、完整导出、生成查询及保存方案共用，暂不发布。

SQLite 表／视图新增[列布局](development/sqlite-table-layout-20261102.md)：显示／隐藏、顺序、宽度和冻结可保存并自动恢复，复制及矩形粘贴沿可见顺序映射原字段，保留数据草稿；仅写本机配置，暂不发布。

SQLite 表／视图新增[本机筛选／排序方案](development/sqlite-table-presets-20261102.md)：命名保存、明确覆盖、删除及重启恢复；载入只填写条件表单，点击应用才读取，未提交行草稿保持。包含筛选原值，仅存本机。暂不发布。

SQLite 表／视图新增[列表筛选](development/sqlite-list-filter-20261101.md)：属于／不属于列表支持同类型的文本、精确整数、实数和BLOB，逐项编辑且点击应用后读取；分页、完整导出和生成查询共用语义，原绑定参数及值预算保护保持。暂不发布。

SQLite 表／视图新增[范围筛选](development/sqlite-range-filter-20261101.md)：介于／不介于支持两个同类型边界，保留整数和日期时间文本精度，点击应用后读取；分页、完整导出和生成查询共用范围语义，停用及未提交修改保护保持。暂不发布。

SQLite 表／视图新增[按当前单元格筛选](development/sqlite-table-cell-filter-20261101.md)：在“更多”中将原格等值或排除条件加入草稿，明确应用后读取全表；按真实存储类型保留整数、文本、实数、NULL 和二进制，读写／只读共用，旧页及改值格拒绝。暂不发布。

SQLite 表／视图新增[筛选条件启停](development/sqlite-filter-enabled-20261101.md)：单条与全部启停保留原值，明确“应用”后生效；分页、生成查询和完整导出共享启用子集，全部停用不附带 WHERE。未提交修改保留原确认流程，暂不发布。

SQLite 高频查询新增[从已应用筛选生成 SELECT](development/sqlite-filtered-select-20261101.md)：表／视图及只读连接、字段选择与顺序、原typed条件与多列排序，默认不带当前页分页，可明确LIMIT；只开原连接独立草稿，不自动执行且保留父数据修改。验证与未支持名称边界见专项记录，暂不发布。

SQLite 高频编辑新增[勾选记录多字段填充](development/sqlite-table-fill-20261101.md)：当前页准确勾选、多字段显式typed输入、单次原子暂存及一步撤销；生成列排除，DEFAULT仅全新增草稿可选，最终仍须原SQL预览和集中提交。验证与未验范围见专项记录，暂不发布。

SQLite 高频查询新增[元数据补全](development/sqlite-completion-20261101.md)：独立 SQLite 分析 Worker、表／视图／字段与别名、明确输出的 CTE／派生表，原物理会话临时命名空间及未提交 DDL 保持。新 IPC 仅传标识符，取消不回滚用户事务；验证及未支持语法见专项记录，Mac／安装另验，暂不发布。

W02新增[系统对象链接入口](development/external-object-uris-20261027.md)：有界单实例队列、真实文档及连接修订租约、受限IPC、模态等待与原工作区导航；Windows安装脚本和macOS包声明分别接线。WIN11-TEST类型、123项定向、构建及1个正式事件/真实副实例离线整例通过，原失败与边界见[验收记录](../tests/integration/acceptance-external-object-uris-20261027.md)；系统注册、冷启动及实库成功导航须另取原生证据，暂不发布。

本批表格草稿文件通过独立受限文件能力保存，`table.draftVerify` 在原独立只读会话复核完整旧值，恢复仍由原预览／集中提交链处理。变更不代表已发布；[实现与逐轮验证](development/table-draft-files-20261027.md)分别记录相关单元、构建、原全量失败及实库收尾问题。实库需双门 `DBARK_INTEGRATION_ENABLED=1`、`DBARK_TABLE_DRAFT_TEST=1`；源码窗口将后一个换为 `DBARK_TABLE_DRAFT_UI=1`，默认和列表模式不启用真实资源。凭据及预期实例身份仅从受限本地配置注入，不能写到命令行、日志或源码；须取得本轮随机测试库的创建与精确清理授权后才运行。后续实库、窗口及平台结果按固定快照和原件补录，暂不发布。

常用文件任务新增[CSV／JSON可靠匹配键与冲突策略](development/file-import-conflict-20261027.md)，含跨进程目录校验、事务回执和严格TLS关闭回归。最终验证全部优先在WIN11-TEST执行；原失败、六实例分批证据、严格TLS源码窗口及未验范围见专项。本批暂不发布。

查询工作区新增[显式警告详情](development/query-warnings-20261027.md)：默认不插入诊断 SQL，显式开启才按原语句取得有界报告并可离线查看，参数消息隐藏；开启影响 ROW_COUNT 的说明直接可见。最终类型、839 项相关、完整18154通过／1平台跳过、构建、六实例整例及Windows正式源码窗口通过；两轮14准确库及74登记线程／事务独立核零，原失败与未验范围分开记录，暂不发布。

查询脚本新增[遇错继续](development/query-continue-on-error-20261027.md)，记录默认首错停止、显式继续、原命令终态、模式恢复、失败片段与显示预算语义。

查询事务设置新增[本会话事务默认设置](development/query-transaction-settings-20261027.md)，说明固定SESSION命令、真实协议状态、活动事务及来源失效保护、失败重读和验证边界。

开发源码的[本会话自动提交开关](development/query-autocommit-20261029.md)提供独立固定 SET、活动事务提交确认及原 ACK 事实保留。六组合真实Engine及Windows源码正式窗口两例已验，原件、截图与准确资源核零已独审；安装、macOS及真实取消／ACK丢失另验，暂不发布。

跨页删除的[MariaDB备份锁兼容研究](development/table-filtered-delete-mariadb-guard-20261027.md)已取得两个专用实例的正常锁证据及保护丢失后级联反例，父子原值回滚恢复、32个登记线程及准确库／事务集合独立核零。两连接候选不能满足原删除范围保护，未接入产品或放开版本，原失败与研究／产品验收分开记录；不增加功能或发行计数。

宽表与查询结果新增[冻结列前缀](development/frozen-columns-20261027.md)：表偏好和结果列管理按精确身份设置边界，方案／暂存可复用，隐藏边界解除且不重排数据。最终类型、1612项相关及构建通过；Windows源码实库复合例通过横向坐标、冻结列实际编辑提交、重复别名与客户端排序保持、方案恢复及JSON保序，原库和已记录线程独立核零。原完整回归17685通过／1平台跳过／1旧夹具失败及窄修分开留证；其它平台、安装另验，暂不发布。

SQL实际分析新增[计划文件保存与离线重开](development/analyze-snapshots-20261027.md)：MySQL TREE／MariaDB JSON 独立格式，原入口打开与精确另存，保留旧估算v1。类型、548项相关及构建通过；两实例四项Windows源码窗口通过，全新空连接零数据库请求，每组合三份文件字节一致，两隔离库及已记录线程独立核零。完整回归、安装与macOS另验，暂不发布。

SQL工作区新增[实际执行分析](development/query-analyze-20261027.md)：独立确认、MySQL/MariaDB实测计划、固定会话/真实默认库及错误后同会话纠正、取消零重发与实际命令历史。类型、466项相关及构建通过；六端口18项Engine与12项Windows源码窗口通过，5.7为明确拒绝路径，41产品连接、18+12隔离库和原失败资源独立核零。完整回归原失败、厂商DML差异及测试修正分别保留；安装和其他平台另验，暂不发布。

高频浏览编辑正在补齐[删除服务器全部筛选行](development/table-filtered-delete-20261026.md)：完整原筛选和排序、流式旧值快照、准确行数确认、可靠键与全部旧值校验、独立整批事务及外键范围保护。仅开放已验MySQL 8.0.46／8.4.11；旧版跨页删除方案未完成，当前明确拒绝。类型与1052项相关通过；产品及原构建未变，原完整17353通过／1条件跳过与后续测试夹具复验分开记录。六实例18整例及Windows源码窗口通过：147原产品连接、21快照释放，61行提交、第31行冲突整批回滚、两表20／81行独立读回与精确清理闭合，暂不发布。

高频浏览编辑新增[当前筛选的跨页批量修改](development/table-filtered-update-20261024.md)：完整原条件与排序、流式旧值快照、准确行数及有限 SQL 样本、单次确认和整批事务。无索引普通字段可用，冲突整批回滚，新增匹配行不混入旧快照；类型／741项相关／完整17065通过加1条件跳过／构建、六实例12整例及Windows源码窗口通过，132原产品连接和36快照释放、窗口61行提交及第31行冲突整批回滚、81行独立读回与精确清理闭合。原失败、严格物理关闭分类及未验范围分开保留，暂不发布。

高频浏览编辑新增[二进制字段文件载入与原字节另存](development/binary-cell-files-20261024.md)：原始字节进入 Hex 缓冲，仍须暂存／SQL 预览／明确提交；完整另存支持只读 SQL 结果，空文件不变 NULL。类型、914 项相关、完整16881通过／1条件跳过、构建通过；两处 GUI 夹具修正后新类型和106项通过，产品／其它输入／原构建逐字保持，Windows源码实库整例正常退出、两个文件和三行独立核对及精确清理通过。原失败保留，安装／macOS／系统文件输入另验，暂不发布。

常用文件工作流新增[CSV／JSON导入提交方式](development/file-import-transaction-20261024.md)：默认每500行，另可整文件单事务提交，流式读取、实际事务位／MDL核验，提交与回滚未知不重放。类型／构建、550项相关、完整16774通过／1条件跳过及六实例54场景通过；独立读回排序修正后产品／配置／其它测试／原构建逐字不变，新类型和114项相关通过，Windows源码窗口0／500／2行及精确清理通过。原失败及统计边界分开保留；安装／macOS与真实ACK丢失另验，暂不发布。

常用文件工作流新增[保存并复用CSV／JSON导入配置](development/file-import-presets-20261024.md)：只存输入解释及完整字段映射，显式应用后新读元数据和文件；具名列重排、整份不兼容拒绝、持久CAS和取消选择保原映射。Windows本机类型、313项相关、16661项完整通过／1条件跳过、构建及1项真实源码窗口通过；独立核对两行导入、修订4的SQLite配置及资源清理。原失败保留；安装包、macOS、GUI重启及系统文件选择输入未验，暂不发布。

CSV 导入新增[首行字段名选项与无标题文件](development/csv-import-header-20261024.md)：默认保持有标题行为，无标题按列位置手动映射并保留首条数据；切换配置撤销旧预览和映射。类型／构建、548项相关、完整16561项通过／1平台跳过、六实例78组与3150行读回、Windows源码窗口准确两行导入和精确清理通过。普通与严格关闭、API文件选择与系统输入、安装／macOS等范围分别记录，暂不发布。

高频结果工作流新增[将已返回结果写入已有表](development/query-result-insert-20261024.md)：当前筛选排序全部行或勾选行冻结、字段映射、全量预检及独立整批事务；准确目标确认、一次性令牌、取消与未知结果不重放。类型／构建、307项定向、完整16457项通过／1平台跳过、六实例24行及60个原产品连接收尾通过；Windows源码窗口完成取消4行预览零写入、确认2行精确追加、父查询保持、正常退出与清理。原失败及输入等价证明另记；触发器等支持边界、安装／macOS及未验范围详见文档，暂不发布。

高频筛选工作流新增[从当前筛选生成 SELECT](development/table-filtered-select-20261024.md)：完整已应用条件树、停用状态、多列排序和自选字段顺序生成独立查询草稿；不带当前页OFFSET，打开不自动执行，父页及草稿保持。类型／构建、504项专项、完整16319项通过／1平台跳过、六实例384组及Windows正式源码窗口81行精确对照通过；原prepared的LIKE版本差异及原失败记录见专项文档。安装／macOS等未验范围分开记录，暂不发布。

Q03新增[执行历史预览与批量清理](development/history-delete-20261023.md)：单条、跨批次最多100条及已应用筛选全集，准确数量预览后一次性确认；坏索引／原文、修订变化及写盘失败整批拒绝或回滚。最终类型、423项相关、19项原失败复验及构建通过，完整16212项通过／1平台跳过；Windows正式源码窗口完成83条合成历史的取消、单删1、跨页3及全集37，最终42条原文独立读回、保存查询／片段保持并正常退出。原失败保留，安装／macOS及其它异常组合另验，暂不发布。

高频筛选工作流新增[导出全部服务器筛选行](development/table-filtered-export-20261023.md)：保留已应用完整分组、停用条件及多列排序，一次流式导出CSV／JSON／基本表INSERT SQL／XLSX；视图支持CSV／JSON／XLSX，父草稿保留，数据库严格关闭后原子发布。完整16101项通过／1平台跳过、六实例四格式各1105行及60个原非观察连接收尾通过；Windows正式源码窗口完成50行页上的1105行全量和Alpha筛选369行，实际JSON独立读回、正常退出及精确清理。原失败保留；安装、macOS、系统文件选择输入、SQL再导入、自然异常及百万行另验，暂不发布。

D01新增[从服务器不同值筛选](development/table-value-options-20261023.md)：按原服务器列分组与精确计数，500组／50分页、全范围LIKE搜索、包含／排除完整NULL补集，保留原OR／嵌套／停用条件及多列排序。准确a37b16aa的[完整单元／六实例／Windows源码窗口](../tests/integration/acceptance-table-value-options-20261023.md)通过15978项／1条件跳过、360个原非观察连接收尾、540组与首批之外10组搜索，711生产文件逐个绑定最终Git树。原失败及清理保留；完整测试退出0，外层新增验收Markdown差异另有独立等价证明。确认使用一次性Electron API回答适配器，系统按钮输入／安装／macOS等另验；完整D01和发行计数不增，暂不发布。

删除数据库的[实现及验收入口](development/database-drop-20261023.md)：专用类型化IPC、六类目录和完整定义重核、四项风险确认及原名校验、库级结构互斥和工作区保护。实库专项为 `tests/integration/database-drop.test.ts`，双门 `DBARK_INTEGRATION_ENABLED=1`、`DBARK_DATABASE_DROP_TEST=1`；源码窗口为 `tests/e2e/database-drop.spec.ts`，另用 `DBARK_DATABASE_DROP_UI=1` 和独占输出目录。默认／列表不加载凭据或桌面。[本轮验收](../tests/integration/acceptance-database-drop-20261023.md)包含完整15740项／1平台跳过、六实例12次删除及94d272fd的Windows源码窗口；原生成功、失败和清理证据独立记账。安装、macOS和真实取消／部分失败组合另验，暂不发布。

结果筛选新增[从原不同值勾选](development/query-result-value-options-20261023.md)：次数、搜索及50项分页，完整NULL补集、只写条件草稿及原分组／启停保护。b283173a的[Windows源码实库窗口](../tests/integration/acceptance-query-value-options-b283173a-20261023.md)通过66原行／65种值、50+15分页、4／64／63行结果、两级排序／撤销重做和精确CSV／JSON独立读回；一次常量SQL、正常退出及原流关闭。完整15577通过／1平台跳过后仅补长值完整查看，最终328项／类型／新构建通过；两批字节范围分开，安装与macOS另验，暂不发布。

同库普通表[重命名旧版兼容](development/table-rename-compat-20261023.md)补齐MySQL5.7.44、MariaDB10.11.19及11.4.13；完整有界视图关系证明、原物理身份及确认代次保护保持。7f14cee4的[六实例及三个Windows源码窗口验收](../tests/integration/acceptance-table-rename-compat-7f14cee4-20261023.md)通过12成功／6真实MDL取消DDL、三窗口各一次往返、共6条成功RENAME及精确清理。完整15427通过／1平台跳过、构建和最终193项针对性检查通过；提交前候选、Git行尾规范化及未验范围分开记录，暂不发布。

索引设计器新增[参与查询优化器状态](development/index-optimizer-20261023.md)：MySQL可见性、MariaDB忽略状态独立预览与恢复，原生聚簇主键保护。类型、621项相关、完整15218通过／1条件跳过、构建与六实例实际Engine通过；准确347ab3a6的[Windows正式源码窗口](../tests/integration/acceptance-index-optimizer-347ab3a6-20261023.md)完成隐藏／恢复、原定义与全行保持和精确清理，暂不发布。

字段设计器新增[已有整数列自增启用与取消](development/column-auto-increment-20261023.md)：单项差异预览、保留零值的独立结构会话、COPY／排他锁和原属性后核；含生成列的表明确只读。类型、949项定向、完整15120项通过／1平台跳过、构建及实际Engine六实例通过；准确ccb7c42d的[Windows源码正式窗口](../tests/integration/acceptance-column-auto-increment-ccb7c42d-20261023.md)已通过启用／取消、原定义和全行保持／精确清理，暂不发布。

表数据页新增[按勾选原值筛选／排除](development/table-selected-filter-20261023.md)：完整NULL补集与原OR整体AND，预览后一次服务器分页，保留多列排序。准确源码及本机Windows实库范围见[fbc9e471验收](../tests/integration/acceptance-table-selected-filter-fbc9e471-20261023.md)。

表页SQL模板的[选列、字段顺序和宽表精简](development/table-query-template-columns-20261022.md)复用已有参数执行工作流；准确源码及本机Windows实库范围见[04891962验收](../tests/integration/acceptance-table-query-template-columns-04891962-20261022.md)。

查询结果新增[命名整理方案](development/query-result-presets-20261022.md)：完整筛选与多列排序按连接持久化，支持新建、覆盖、仅重命名、删除、预览与手动应用；字段及来源不匹配时整份拒绝，失败要求显式刷新。完整11921通过／1平台跳过，最后名称校验另有352项及构建通过；准确edd7bd57的[本机Windows实库窗口与独立导出读回](../tests/integration/acceptance-query-result-presets-edd7bd57-20261022.md)已通过，客户端重启／安装／macOS另验，暂不发布。

后继准确3270ebbb新增[Windows源码真实双客户端重启验收](../tests/integration/acceptance-query-result-presets-restart-3270ebbb-20261022.md)：第二代从原配置读出完整方案，通过真实UI应用与撤销重做；每代一次常量SQL、临时密码不落盘、两代正常退出。124项准备及类型通过，14封存／2143输入不变；产品源码和原编译字节保持，安装／macOS继续，暂不发布。

筛选应用／清除新增[完整排序联动](development/query-result-filter-preserve-sort-20261022.md)：保留多列优先级、NULL 和大小写，新筛选与原排序共同试算，失败不部分发布。类型／构建及两个Windows实库整例、独立导出读回通过；完整CI发现的复制旧行序断言已补准确矩阵，后继七文件383项通过。原失败与新完整CI分别记录，暂不发布。

所有占用电脑的测试优先在独立WIN11-TEST的“dbark测试”会话串行执行。用户已授权连接不稳定时在本机接续；先确认原测试未启动或已结束，记录实际平台与未验范围。当前[高频查询工作流整合](development/query-result-snippet-integration-20261020.md)接入七种文本筛选和片段JSON候选；各独立候选的通过不自动视为整合通过，固定整合提交仍须单独验证，暂不发布。

结果新增[暂存整理／应用暂存](development/query-result-memory-20261022.md)：标签内存保存完整筛选和多列排序，新查询后手动应用，完整元数据与预算核验后一次发布并接通原整理撤销。该临时槽独立于后续命名持久化方案，暂不发布。

日常改动优先使用 [本地定向检查](development/local-checks.md)：`pnpm check:local -- tests/unit/具体文件.test.ts`；需要普通构建时增加 `--build`。类型检查只执行一次，原生、实库和发行验收继续沿各自入口执行。

类型检查、普通构建和原生CI现在共用固定的[编译器堆预算](development/typecheck-heap-20261022.md)：仅给TypeScript子进程显式4GiB，避免部分macOS运行时默认约2GiB导致编译中止。失败仍停止后续步骤，不改原生时限、重试或显示租约；命令名称保持。

当前以开发为主，发行暂缓。查询结果已接入[复制（含列名）](development/query-result-header-copy-20261020.md)、[多列精确排序](query-result-sort.md)和[本地条件筛选](query-result-filter.md)。本轮[整合与操作说明](development/query-result-multisort-filter-20261020.md)记录本地证据，原生与安装验收分别记录。

Windows 源码客户端的[实库结果整理验收](../tests/integration/acceptance-query-result-organize-20261020.md)已补齐，包含实际发现并修复的连续导出筛选丢失；新窗口与 CSV/JSON 通过，旧失败现场保持。安装与其他平台范围继续单列。

后续[SQL 片段 JSON 导入导出](snippet-transfer-0.29.md)开发候选已接入差异预览、明确整批确认及原子文件发布，取消失败/退出等待缺口已修补。四条桌面用例 `tests/e2e/snippet-transfer.spec.ts` 已在VM运行、结果见下，只替换系统文件选择框回答；实际原生选择框和应用重启另列验收。新的 Windows 检查和桌面验收统一交 WIN11-TEST，候选推送不代表该虚拟机或安装包通过。

原导出终态后迟到取消的代次失效修复固定为 `f173f41`；VM已在16366df取得四项预期失败，修后同一断言／68项定向及类型／构建通过，完整576文件／10929通过／1平台跳过。桌面1通过／3失败，已定位外层与实际差异区域同名，整合分支修正区域名称后待原断言复验。[交接说明](development/snippet-transfer-vm-handoff-20261020.md)区分固定 SHA 和真实原生边界。

0.16 开发源码将配置库升级到 schema5，以保存查询默认库的已知、无库和未知状态。升级前退出所有实例并备份完整用户配置目录；旧客户端会拒读新版库，回退必须使用升级前的备份，不得手动修改版本号。第三检查点证据见[查询上下文验收](../tests/integration/acceptance-q03-query-context-20261015.md)。

## 目录

- `src/renderer`：工作台、连接、查询、表格、设计器及导入导出界面。
- `src/main`：窗口、受控 IPC、SQLite 存储、凭据和文件对话框。
- `src/engine`：数据库协议、SQL 脚本、元数据、查询和文件任务。
- `src/shared`：跨进程接口和参数校验。
- `tests/unit`、`tests/integration`、`tests/e2e`：不同边界的验证。

## 完整流式结果测试

`tests/integration/engine-query-stream.integration.test.ts` 验证同会话单次执行、事务/临时表/诊断、多结果编号、精度、文件保护、取消、断线及真正关闭引擎。`DBARK_TEST_MILLION=1` 启用逐行核对百万行；默认仅明确跳过该扩展，100001 行基础用例仍实际验证超过显示上限的完整文件。SSH 使用已验证的 `DBARK_TEST_SSH_*` 配置，严格 TLS 使用已验证 CA，不能因直连通过外推传输。

`tests/e2e/query-stream-export.spec.ts` 使用真实 Electron、SQL 和文件，包括双击、模态、参数隐私、浮点选择、读/写期取消、准备期真实路径 gate、实际 utility 结束和正常退出。受控路径 gate 仅调用本测试目录的真实 realpath 后暂停，未替换 IPC、SQL 或返回数据。运行前统一构建并核对源码/dist 版本；本机 NSIS、原生 CI 和公开归档各自使用对应实际文件，不能混用未来用例。

`query-stream-file`、`query-stream-protocol`、`engine-query-stream`、`main-preparing-tasks` 和 `task-privacy` 单元分别覆盖真实磁盘短写/取消/替换边界、有界事件消费、清理异常后事务状态、生产分派准备退出竞态及持久化脱敏。注入故障的测试不是自然 UI 行为或真实 ENOSPC 证明。实际各轮结果和失败诊断见 [Q05 记录](../tests/integration/acceptance-q05-query-stream-20261014.md)。

## 测试环境约束

不在开发电脑运行 Docker。真实测试库只能使用 `deve-server.yinzon.com` 对应的 200 服务器；任何 Docker 操作前先通过 SSH 核对主机名和实际地址。测试使用专门的空数据库和测试账号，不对已有业务库执行破坏性操作。

运行集成测试前设置以下环境变量。测试账号必须可以创建及删除独立的 `dbark_test_*` 测试库；套件每次使用随机库名并在结束时清理。密码通过本地环境设置，不写进脚本或公共日志。

```powershell
$env:DBARK_INTEGRATION_ENABLED = '1'
$env:DBARK_TEST_HOST = '已核对的测试数据库地址'
$env:DBARK_TEST_PORT = '3306'
$env:DBARK_TEST_USER = '专用测试账号'
# DBARK_TEST_PASSWORD 通过本地安全方式设置。
pnpm test:integration
```

TLS 测试可设置 `DBARK_TEST_TLS=1` 和 `DBARK_TEST_CA=CA文件绝对路径`。未提供连接时，集成测试会跳过并在结果中标记，不能把跳过视为兼容性通过。测试失败后先核对残留数据库，不在业务库中手工清理。

完整的 SSH、严格 TLS、权限/断线和百万行开关见 [集成测试说明](../tests/integration/README.md)，本次真实结果见 [数据库验收记录](../tests/integration/acceptance-20261013.md)。真实数据库界面工作流及安装后执行方式见 [桌面测试说明](../tests/e2e/README.md)。

首版后的筛选、精确定位及已有表差异已在五个基线上执行，见 [2026-10-14 增量记录](../tests/integration/acceptance-20261014.md)。桌面实库已扩展到对象设计、各类定义、固定结果、筛选保护和百万行 UI，启用范围与资源清理说明见桌面测试文档。

## 验证策略

单元测试覆盖 SQL 分隔符、注释和字符串、精度、标识符、DDL、乐观锁定位、凭据隔离及配置迁移。端到端测试启动真正的 Electron，使用独立临时用户目录验证窗口、preload、IPC 和数据库执行进程。

0.3.0 已发布 SQL 片段与类型参数；旧 0.2.0 安装包不包含这些功能。`tests/unit/snippets.test.ts` 覆盖独立持久化、同名副本与按 ID 更新、schema 1→2 保留旧记录、迁移/保存/删除写盘失败回退、字段及 UTF-8 总预算和普通文本插入编辑。单元结果不能代替实际界面验收。`tests/e2e/snippets.spec.ts` 使用端口 1 的离线连接和真实 Electron/Monaco，设计验证分组搜索、编辑复制、删除确认、未保存修改保护、重启恢复、全选区及光标插入、撤销、模态快捷键和深浅主题；它还核对未建立 SQL 执行任务、历史或保存查询。

类型参数对应 `tests/unit/query-parameters.test.ts` 和 `tests/integration/engine-parameters.integration.test.ts`。需要对 MySQL/MariaDB 基线实际验收九种类型、重复名、注释/引号/可执行版本注释、精确数值与日期边界、`NO_BACKSLASH_ESCAPES`/`ANSI_QUOTES` 切换、静态预校验及动态脚本已提交部分保留、累计展开预算、会话事务、临时表、取消和断线，并检查模板历史/任务不保存实际值。已建立会话的 `ROW_COUNT()`、`FOUND_ROWS()` 和 `SHOW WARNINGS` 必须在参数识别和逐条执行前后实测，不能仅凭协议缓存实现推断通过。参数 UI 还应验证识别期间关闭/重试、慢响应、双击执行、识别失败后的再次执行以及后台查询互斥，确认没有重复发送 SQL 或提前丢失已有结果。

本批真实环境及验收进展单独记在 [Q06 验收记录](../tests/integration/acceptance-p0-parameters-20261014.md)，以记录中完成的测试为准；创建测试环境、只读连接检查、单元通过或增加测试文件都不等同于功能实库验收。统一构建后的离线片段 UI 可用 `pnpm exec playwright test tests/e2e/snippets.spec.ts` 定向运行，前提是构建产物与当前源码一致。

SQL 片段迁移写入 schema 2 后，旧 0.2.0 拒绝读取。开发与回退测试先退出所有使用该目录的应用实例，备份完整用户配置目录；每个测试使用独立临时目录，不删除用户新库或修改 `user_version` 来适配旧客户端。回退必须使用升级前完整备份，并单独保留升级后的目录。

外键相关边界由 `references`、`engine-references`、`reference-metadata`、`connection-abort`、`bit-changes` 与 `ui-reference-changes` 单元套件覆盖。实库 `engine-references.integration.test.ts` 需要五个基线及 SSH/TLS 分别启用；23 项包含真实锁等待取消、低权限源定义、BIT 位宽、FLOAT 相邻键及 CSV/JSON/SQL 往返，不用 mock 结果替代。真实桌面 `references.spec.ts` 五项包含草稿/父行变化、复合键整组提交、模态快捷键、真实线程释放和低权清空。首轮失败和最终复验分别记录在 [D05 记录](../tests/integration/acceptance-p0-references-20261014.md)，全平台和安装证据必须独立提供。

百万行场景需要记录页大小、结果上限、内存占用、查询取消及导出完成情况。SSH/TLS、连接中断和低权限账号都必须使用真实服务验证，不能由单元测试代替。

## 索引与主键差异验证

`tests/integration/engine-index-patches.integration.test.ts` 使用真实产品命令，验证复合列序、前缀单位、DESC 能力、注释、原生改名、DROP/ADD、主键、自增/FK、外部依赖漂移、事务/临时表隔离、元数据锁取消及特殊旧键保留。My8 的表达式/不可见索引和 GIPK 用例在其它版本明确跳过。SSH 下连续四次结构修改的单个用例有 120 秒总限，生产连接和取消超时保持原值，不能用总限掩盖资源释放失败。

最小权限与字段共用 `engine-column-permissions.integration.test.ts` 的随机 `dbark_colperm_*` / `cp_*` 夹具，仅在已获授权的隔离实例运行；仅对 `subject` 表授予约定权限，密码只在内存。真实权限不足、无 LOCK TABLES、目录 partial、约束保留和清理分别断言，不为测试失败追加授权。

`tests/e2e/table-index-patches.spec.ts` 验证双入口、实际表单、只读预览、双击、复合前缀、数据/结构草稿、取消、约束删除后可靠键刷新及退出保护；禁用含密码追踪，仅替换原生对话框回答。纯解析/目录/依赖/计划/后核验、引擎和主进程用途隔离均有独立单元。当前结果与首轮失败见 [索引验收](../tests/integration/acceptance-o01-indexes-20261014.md)。

## 外键差异开发者验收

以下命令在仓库根目录运行，直接使用已安装的本地测试工具。每轮使用新的报告名，保留首次失败及后续复验，不覆盖旧证据；命令清单本身不代表已经通过验收。纯单元与类型检查不访问数据库，实库及真实 Electron 需要分别启用和记录。

### 单元与类型检查

PowerShell 用文件通配符枚举外键单元文件，再传给 Vitest，避免把未展开的星号误当作测试名称过滤器。该组包含定义解析、目录交叉核对、名称空间证据及分页读取、纯计划、结构读取、任务令牌、IPC 和界面模型；共享的执行互斥及取消生命周期仍需随全量单元回归。

```powershell
$foreignKeyRun = Get-Date -Format 'yyyyMMdd-HHmmss'
$foreignKeyUnitFiles = @(Get-ChildItem -LiteralPath tests/unit -Filter '*foreign-key*.test.ts' | ForEach-Object { $_.FullName })
if ($foreignKeyUnitFiles.Count -eq 0) { throw '未找到外键单元测试文件' }
node node_modules/vitest/vitest.mjs run @foreignKeyUnitFiles --reporter=json --outputFile=".cache/foreign-key-unit-$foreignKeyRun.json"
node node_modules/typescript/bin/tsc --noEmit
```

排查单个边界时可只运行相应脚本，例如任务生命周期或界面草稿模型：

```powershell
node node_modules/vitest/vitest.mjs run tests/unit/table-foreign-key-tasks.test.ts
node node_modules/vitest/vitest.mjs run tests/unit/foreign-key-patches-ui.test.ts
```

检查报告中的实际测试总数、通过数、失败数和命令退出码。零测试、模块加载失败或全部跳过不能登记为单元通过；异步 mock 回归也不替代真实元数据锁、权限或窗口操作证据。

### 引擎实库与真实桌面

只使用已经核对身份的 `deve-server.yinzon.com` 对应 200 服务器隔离实例，不在开发电脑运行 Docker；每次 Docker 操作前重新核对实际连接的服务器。运行前在本机安全环境提供 `DBARK_TEST_HOST`、`DBARK_TEST_PORT`、`DBARK_TEST_USER` 和 `DBARK_TEST_PASSWORD`，确认端口对应本轮已授权的精确基线。本文不记录实际秘密、证书内容或临时用户密码。SSH、严格 TLS 需另用已经授权并核对的环境配置单独运行，不能从直连结果推断通过。

`tests/integration/engine-foreign-key-patches.integration.test.ts` 通过真实 Engine 命令验证非空名称空间、复合有序映射、跨库父表、自引用、异名替换、引用动作、孤儿错误、父表及名称空间漂移、单次令牌、元数据锁取消与其他查询会话的事务/临时表保留。它使用 `DBARK_TEST_PORT`，每轮创建自己的 `dbark_fkpatch_*` 隔离库。

```powershell
$env:DBARK_INTEGRATION_ENABLED = '1'
$foreignKeyRun = Get-Date -Format 'yyyyMMdd-HHmmss'
node node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts tests/integration/engine-foreign-key-patches.integration.test.ts --reporter=json --outputFile=".cache/foreign-key-engine-$foreignKeyRun.json"
```

`tests/e2e/table-foreign-key-patches.spec.ts` 启动真实 Electron，验证对象树/表页双入口、表单与固定 SQL、双击单次应用、跨库父表弃稿确认、有序映射、父子表数据草稿保护、迟到响应令牌释放、真实锁等待取消及自引用。迟到响应 gate 在真实 IPC 已完成后暂缓交付，用于验证取消竞态，不伪造数据库结果；它与自然锁等待分别记录。套件关闭含密码的追踪，不应通过启动参数重新开启。

桌面运行前先统一构建，并核对 `dist` 与待验源码一致；验证安装产物时通过 `DBARK_EXECUTABLE_PATH` 选择该次实际安装的可执行文件，不能用当前源码结果代替安装包。`DBARK_FOREIGN_KEY_TEST_PORT` 优先于 `DBARK_TEST_PORT`，应显式设置，避免落入默认端口。当前桌面脚本只接受 200 服务器的五个普通基线端口 `13357`、`13380`、`13384`、`13310`、`13311`；不以改环境变量扩大到其他服务器或传输实例。

```powershell
$env:DBARK_INTEGRATION_ENABLED = '1'
# DBARK_TEST_PORT 已在本轮核对并授权，桌面测试显式使用同一实例。
if (-not $env:DBARK_TEST_PORT) { throw '请先设置已核对并授权的测试端口' }
$env:DBARK_FOREIGN_KEY_TEST_PORT = $env:DBARK_TEST_PORT
$foreignKeyRun = Get-Date -Format 'yyyyMMdd-HHmmss'
node node_modules/@playwright/test/cli.js test tests/e2e/table-foreign-key-patches.spec.ts --workers=1 --output=".cache/foreign-key-ui-$foreignKeyRun"
```

每轮结束先等待本轮引擎、Electron 及其 utility 进程实际关闭，再逐一清理本轮登记的随机库和连接。桌面库前缀为 `dbark_e2e_fk_*`，跨库父目标也属于本例登记范围。清理必须按精确名称和已记录线程核对，不能按前缀批量删除其他轮次资源；异常中断后先确认所有者，再处理残留。保存脱敏失败诊断及清理结果，不以重跑掩盖未释放资源。未启用实库开关或缺少环境而跳过的测试不计为兼容性通过。

### 外键最小权限边界

外键权限测试复用 `tests/integration/engine-column-permissions.integration.test.ts`。它会创建临时用户并授予表级权限，必须取得独立的权限测试授权；普通集成开关、单元授权或能连接数据库均不构成授权。当前授权范围仅限该夹具生成的 `cp_*` 用户，以及对应 `dbark_colperm_*.subject` 表上的 `SELECT`，或 `SELECT ALTER CREATE INSERT` 四项权限。不得追加 `PROCESS`、`REFERENCES`、`LOCK TABLES`、全库/全局权限、可转授权，也不得为让预览成功而扩大权限。

获授权后按 describe 名称只筛选外键边界：

```powershell
$env:DBARK_INTEGRATION_ENABLED = '1'
$foreignKeyRun = Get-Date -Format 'yyyyMMdd-HHmmss'
node node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts tests/integration/engine-column-permissions.integration.test.ts -t '真实外键差异最小权限边界' --reporter=json --outputFile=".cache/foreign-key-permissions-$foreignKeyRun.json"
```

当前筛选执行两个外键用例：自引用快照可读，但名称和入向目录不完整时新增预览应拒绝，任务事实应为未投递 DDL，原定义、数据和实际授权均保持。原有两个字段、两个索引用例因名称过滤显示跳过，这四项不算失败，也不算本轮已验收；若外键两个用例也因环境开关跳过，则本轮没有实库权限验收结果。

夹具为每个用例创建独立随机库、账号和内存密码，结束时先关闭引擎和低权连接，再精确删除本例账号及其授权、删除本例数据库，核对库、用户及已采样线程无残留。不要打印创建用户 SQL、认证哈希或密码；失败后只保留脱敏编号和精确清理状态，不能把临时账号扩权后再次冒充同一最小权限用例。

### 普通记录表单（0.11）

`recordViews.ts` 提供只读原因、行身份、稀疏输入、离开守卫和固定页面提交快照；`useRecordViews` 只持有输入及交互状态，`TableTab` 仍拥有唯一 `DraftRow[]`。`RecordFormPanel` 与旧单元格弹窗复用 `RecordValueEditor`。不要新增逐字段自动写接口、复制整页作为第二份真值，或在冲突后自动更新旧值重试。

`tests/unit/record-views.test.ts` 验证目标/代次/修订、原型同名列、精度与模式、预算和防重入。真实桌面套件 `tests/e2e/table-record-views.spec.ts` 使用既有隔离库，不新建权限用户，关闭含凭据的追踪；`DBARK_RECORD_VIEWS_TEST_PORT` 优先于 `DBARK_TEST_PORT`，只允许 200 的五个普通基线端口。先核服务器身份和当前构建，再显式设置实库开关运行：

```powershell
$env:DBARK_INTEGRATION_ENABLED = '1'
if (-not $env:DBARK_TEST_PORT) { throw '请先设置已核对并授权的测试端口' }
$env:DBARK_RECORD_VIEWS_TEST_PORT = $env:DBARK_TEST_PORT
$recordRun = Get-Date -Format 'yyyyMMdd-HHmmss'
node node_modules/@playwright/test/cli.js test tests/e2e/table-record-views.spec.ts --workers=1 --retries=0 --output=".cache/record-ui-$recordRun"
```

采集真实 IPC 时不伪造返回数据；原型同名键需要先在被观察进程 JSON 编码、Node 再解析，避免测试工具自身对象反序列化丢失 `__proto__`。原失败和修正后完整轮次分别保留。键盘 reported 组合标志不能替代实体输入法、自动 locator 不能替代人工辅助技术验收。当前状态见 [D04 普通表单验收](../tests/integration/acceptance-d04-record-forms-20261014.md)。

### 只读记录投影（0.12）

`jsonLexicalTree.ts`只生成完整有界词法树，数字保留原文范围，对象成员保存在有序数组；不把整个JSON交给`JSON.parse`再重建。`recordProjections.ts`负责实际单元格类型、身份、活动行缓存和最终转义字节预检；它的显示格式没有写回解码器。`recordProjectionView.ts`将已验证节点限制为32字段/480结构条目的窗口，`RecordReadonlyProjection`在身份变化、加载和失效时撤下缓存，不能持有旧页文本冒充新记录。

正式Vitest配置同时收集`.test.ts`和`.test.tsx`。三个新增单元文件覆盖词法、类型化/预算及真实React静态输出，不能由SSR通过推断浏览器交互。`table-record-projections.spec.ts`的七项真实界面和`table-record-projection-lifecycle.spec.ts`的两项生命周期分别运行；后者的门控在真实分页返回完成后只延迟交付，检查忙碌期间旧投影撤下，不替换数据。两套共九项均沿用五个普通隔离基线及关闭追踪要求，没有新增权限用户。见[计划](plans/record-projections.md)与[实际验收](../tests/integration/acceptance-d04-record-projections-20261014.md)。

### 整行输入（0.13）

`recordInputDocument.ts`只在显式打开整行编辑时构建完整输入格式，先按缩进及JSON转义后的字节预检，再序列化；`parseRecordInputDocumentTree`使用独立固定策略，不放宽原单JSON字段解析。完成词法重复成员检查后才解码封闭结构，验证完整字段集合及锁定占位，再交给原`stageRecordDraft`。输入模式和单字段解析语义保持一致，不新增IPC或数据库提交路径。

`useRecordViews`的字段Map和整行原文是互斥variant，dirty、离开、退出及暂存均使用同一同步引用。整行捕获额外包含行对象身份，删除撤销和原值引用变化不能恢复旧输入；只读展示之间保留字段Map，避免丢失展开状态。正式单元含完整格式、预算及行身份，九项真实界面通过五个普通隔离基线；原始夹具失败与实际展开回归分别保留。完整回归及发布阶段见[计划](plans/record-input.md)和[实际记录](../tests/integration/acceptance-d04-record-input-20261014.md)。

## 构建

0.6.0 的表偏好由 `tests/unit/table-preferences.test.ts` 验证精确复合键、原型名称、实际 SQLite 满额和 UTF-8 聚合预算、保存/删除/目标变更失败回退，以及 schema2 旧七表全部字段保持。`ui-page-find-replace`、`ui-table-column-preferences` 验证完整原值、Unicode 位置、字面替换、快照和预算、调和及可见列模型。`table-preferences.spec.ts` 的四项离线实际 IPC 与 `table-grid-preferences.spec.ts` 的六项实库 UI 分别运行，编写或列出测试不算实测通过；本批结果见 [D06 验收记录](../tests/integration/acceptance-p0-grid-preferences-20261014.md)。旧 reader 的独立结构探针使用冻结 0.5 源码和真实 SQLite 副本，不属于真实安装或系统加密验证。

Electron 主进程、preload 与数据库进程独立打包为 CommonJS；React 由 Vite 打包，运行时依赖和 SQLite WASM 随安装包分发。Windows 使用 NSIS，macOS 分别产出 arm64/x64 DMG 和 ZIP。

当前使用 JavaScript 驱动与 SQLite WASM，关闭安装包的原生依赖重建；ssh2 的可选 CPU/加密加速模块使用 JavaScript 回退，不依赖开发电脑生成的平台二进制。引入新的必需原生模块时须重新核对两种 macOS 架构和 Electron ABI。

界面文案集中在 `src/renderer/locales` 的简体中文模块，主语言包为 `zh-CN.ts`，SQL 文件文案为 `queryFiles.zh-CN.ts`，类型参数文案为 `queryParameters.zh-CN.ts`；新增文案应按模块管理，不能散落在组件中。关键实现保留中文注释。普通数据库错误保留服务器详细内容；参数查询的错误详情可能包含实际值，采用保护消息或安全错误代码，历史与任务记录不保存这些详情。

`pnpm exec install-electron` 下载锁定的 Electron 运行时。若网络下载失败，应修复官方源连接或使用同一官方产物并验证 npm 包内记录的 SHA256，不能跳过完整性检查。

SQLite 原生构建从 Node.js 固定版本获取头文件，Windows 使用固定的 Zig 0.15.2。下载失败会尝试备用来源，日志写明文件及对应主机。文件通过预先固定的大小和 SHA-256 校验后才写入项目缓存，Windows 编译器在独占目录完成解包后再发布。损坏的现有缓存会保留供检查。[Zig 官方摘要](https://ziglang.org/download/index.json) · [Bazel 镜像记录](https://github.com/bazelbuild/bazel/issues/29000)

当前 macOS 使用 ad-hoc 签名保持应用完整性，没有 Developer ID 身份及公证，仍标记为未发行签名的开发预览；发行证书接入后设置构建机密，并完成对应平台签名、公证和安装测试。长期保留的密钥、证书按项目要求备份至 `E:\BaiduSyncdisk\codex重要文件备份\DBArk`，附用途、有效期和恢复说明。签名行为参见 [electron-builder 26 官方说明](https://www.electron.build/v26/docs/features/code-signing/code-signing-mac/)。

GitHub Actions 分别使用 Windows x64、macOS arm64 和 macOS Intel 构建机，完成源码回归后构建对应原生架构，再执行 `pnpm test:packaged` 验证随包的实际应用。架构标签依据 [GitHub 托管运行器说明](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)。

## 发布

0.8 字段服务的单元覆盖定义解析、严格补丁预算、短连接与令牌、默认值保真边界、目录别名及真实传输退出。独立集成文件为 `engine-column-patches.integration.test.ts` 和 `engine-column-permissions.integration.test.ts`；后者会创建临时数据库用户并修改测试表级权限，必须有明确的测试资源授权，不能当作普通只读测试。现有夹具限定 200 专用实例，执行前核服务器身份，密码只在内存，每轮精确收尾并检查残留。

桌面字段流程为 `tests/e2e/table-column-patches.spec.ts`，须先完成当前运行源码构建，显式启用实库并用 `DBARK_COLUMN_PATCH_TEST_PORT` 选择五个普通基线。使用真实 IPC、SQL 与独立观察连接，不替换服务返回；原生确认框仅用于回答本例交互。截图、结果和实际构建摘要分别保留，禁止覆盖失败记录或用未来源码验收旧安装包。完整当前证据见 [O01 产品验收](../tests/integration/acceptance-o01-columns-20261014.md)。

普通提交只构建并上传附件。发布前更新 `package.json`、版本记录和 `docs/releases/v版本号.md`，核对实际验证记录，再推送同版本 `v*` 标签。工作流须通过类型检查、单元测试、三个原生平台的桌面及安装包验收，才会创建 GitHub 开发预览 Release。

仅修改 Markdown/文档的分支推送不会重新构建全部客户端；代码、测试及工作流变化仍运行检查，版本标签推送始终执行完整发布验收。路径筛选行为见 [GitHub 官方工作流说明](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushpull_requestpull_request_targetpathspaths-ignore)。

发布任务从经过检查的提交生成源码 ZIP，仅归档 Git 跟踪文件；汇总三个平台的安装包并生成 `SHA256SUMS.txt`。它使用该次工作流的短期 GitHub 凭据，没有新增长期发布密钥。发行签名、公证及自动更新需独立配置。

CI生成开发预览后，仍须独立下载全部资产并核GitHub摘要和SHA清单，源码逐Git blob核对固定标签；公开安装验收使用归档自身配置及原用例，不能借未来工作区替代。发标签前同步已验功能的指南版本标题；发布后仅向主分支文档和Release正文补记证据，不移动标签或替换原资产。

公开大资产传输异常时，保留原失败日志和诊断，只对同一发布标识的资产续传；完成后仍核完整GitHub摘要及独立SHA清单。HTTP范围成功或文件长度相符不能代替整文件摘要、源码逐blob或实际安装验收。

## 0.15 结构操作独立验收

1801正式单元、五数据库新增界面50次及Windows源码/本机NSIS/公开NSIS原完整各126项分别通过。主分支38596266062和固定标签38600087759三平台原生源码/真实安装各22离线通过、104私网跳过，不外推macOS私网。12资产和544源码blob核对一致，公开测试使用归档自身配置及原用例，通过相同锁祖先解析依赖，禁止为方便而创建或修改归档依赖链接。

每轮保留独立源/构建摘要、正式JSON、原日志和生命周期记录；原始失败或工具检查修正单列。公开安装实际加密、迁移、卸载、注册和六实例清理完成后才补发布正文，固定标签与资产不替换。具体范围与失败说明见[结构验收](../tests/integration/acceptance-d04-record-structure-input-20261015.md)。后续优先SQL语义与跨对象补全，保持原查询会话、词法模式和元数据身份隔离。


SQLite离线增量：父候选、字面搜索、确认复读及外键整组草稿暂存，见[2026-11-04 SQLite外键选择验证](development/sqlite-reference-choice-20261104.md)。`sqliteReferenceChoice`保留原typed值，正式父入口绑定Editor.generation，读取租约归还后才允许单次save；最终仍使用原SQLite预览／apply。原生`relationships`专项保留原关系图和只读父浏览，扩展准确可写profile、草稿／撤销／清空／父键删除／预览取消和一次正式提交；不代表跨平台安装验收。

SQLite反向关联增量：独立`sqlite.incomingPage`严格合同、有界反向目录、父列比较语义及已保存值来源保护，见[2026-11-04 SQLite关联子记录验证](development/sqlite-incoming-20261104.md)。沿原只读worker、Main晚发布门及准确取消ACK账本，不修改编辑器草稿或查询事务；原生`relationships`整例同时覆盖父／子两个方向。

SQLite连续关联浏览：纯Renderer的SqliteRelationNavigator复用原父／子读取合同，按精确只读页原值建立本地历史，受同一根来源及busy租约保护；返回后重建reader并保留父hash锚点。见[2026-11-04 连续关联浏览验证](development/sqlite-relations-20261104.md)。
