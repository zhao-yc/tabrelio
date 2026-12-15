# O09 索引与主键差异：原生取证及验收边界

状态：2026-10-14，已完成两轮独立原生研究、有限公开结构夹具及本地纯依赖/前端模型验证。**新索引差异产品 API、真实 UI、任务生命周期和发布验收尚未由本记录证明通过。** 第一轮覆盖基本索引语法与目录规范化，第二轮覆盖 InnoDB 外键目录名称映射和复合列序；原始失败、忽略、截短及探针假设不成立均保留。

## 研究隔离与记录规则

每轮先核对已授权专用服务器的实际身份，静默读取既有私有环境；只创建带随机后缀的自主研究库及最小表。没有业务对象、账户/GRANT、Docker、全局配置或关闭约束检查的操作。每个 DDL 单次执行，不在失败后自动换语法重放；DDL 后立即读 SHOW WARNINGS，再读其他目录，保留实际错误与诊断级别。

原始输入、输出和执行器副本在忽略目录 `.cache/o09-index-native-evidence/`，以新增方式保存。公开文件只保留自主结构、必要目录语义、软件版本/会话模式和 SHA，不复制凭据、服务器身份、行值或随机库名。每轮 finally 结束研究连接，再以独立观察连接精确删除本轮库，并查询库目录、库线程及已记录原连接 ID。目录已查零与等待连接结束分别记录，不用其中一项推测另一项。

## run01：五版索引语法和真实目录

各基线一个隔离库、23 个独立表和单次 ALTER 变体，共 **5 库、115 表、115 个变体：69 接受、46 真实拒绝、0 采集错误**。接受并不表示请求属性全部原样兑现：5.7 忽略 DESC，两版 MariaDB 有 4 个接受后截短/自动补前缀的分支。全部原行保持；46 个拒绝的前后定义文本相同，没有为使测试通过而自动改数据或改 SQL。

实际条件为 InnoDB、DYNAMIC、16 KiB 页、`innodb_strict_mode=1`，会话 `STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION`、`utf8mb4 / utf8mb4_bin`、`sql_quote_show_create=1`。5.7 另记录 `innodb_large_prefix=ON / innodb_file_format=Barracuda`。原模式也保存在私有报告；没有修改全局设置，不能将本轮键长结果外推至其他页大小、行格式、字符集或非严格模式。

| 实际版本 | 接受 / 拒绝 | UTC 开始—结束 | report.json SHA-256 |
| --- | --- | --- | --- |
| MySQL 5.7.44 | 13 / 10 | 02:39:07.840–02:39:11.751 | `21b973ad52898f8ef3969ae3643ea0e9a3e3a98b4ff76c3b78d42ff90a613dec` |
| MySQL 8.0.46 | 13 / 10 | 02:39:33.324–02:39:38.656 | `c2ca749e7a0d24a2a0b0d3da56de12053700cb0398bc9fee571229cbcf15ce7a` |
| MySQL 8.4.11 | 13 / 10 | 02:39:39.079–02:39:43.553 | `e4ea591aa7f5dd1ce99d5e9a9dfb67e9b7b10c80fc1174d8fe729e477a00c97a` |
| MariaDB 10.11.19-MariaDB-ubu2204 | 15 / 8 | 02:39:43.974–02:39:47.498 | `dfd918e3f80be4a4c65abf355f8a88cdacdbb4b8f9409acea44181c7aacc6632` |
| MariaDB 11.4.13-MariaDB-ubu2404 | 15 / 8 | 02:39:47.914–02:39:51.350 | `cf913b90517f9393b50a9c0a8596dc576b2dd5699a92168ab92deb20868039da` |

### 观察到的能力及拒绝

| 范围 | 实际结果 | 不能推导的结论 |
| --- | --- | --- |
| 普通、唯一、主键复合 BTREE | 五版均新增成功；方法、唯一属性、列序与目录一致 | 未证明主键任意替换、nullable 自动转换、自增或外键依赖安全 |
| 单条 DROP+ADD 改普通复合列序 | 五版从 `(a,b)` 变为 `(b,a)` | 未证明外键已绑定的支持索引可用等价替代安全重建 |
| 普通、唯一原生 RENAME INDEX | 五版均成功，实际名称改变而列序、BTREE、唯一性、注释保持 | PRIMARY 改名不支持：五版均 1280 拒绝 |
| 普通/唯一/主键 ASC/DESC | 5.7 接受且无警告，但定义删 DESC、STATISTICS 全 A；其他四版保留 DESC 和对应 D | 未验证 EXPLAIN、物理扫描顺序或性能；语法接受不是实际降序能力 |
| 索引 COMMENT | 五版保持中文、单引号、反斜线与换行；1025 ASCII 字符均 1688 拒绝 | 未测 1024 边界、多字节计长极限及引擎含义注释 |
| 字符/二进制前缀单位 | 同组两字符、四 UTF-8 字节的不同值：字符前缀 1 唯一碰撞、2 成功；二进制前缀 3 碰撞、4 成功，五版一致 | 没有用 JavaScript 排重或数值转换；未覆盖 BIT/BINARY/latin1 等其他类型 |
| TEXT/BLOB 明确前缀 8 | 五版成功，目录 SUB_PART=8 | 不证明省略前缀等同于全列键 |
| 普通 TEXT 不指定前缀 | 三版 MySQL 1170 拒绝；两版 MariaDB 接受并 Note 1071，实际变成 768 | MariaDB 接受不表示用户要求被原样保留 |
| 普通 utf8mb4 前缀 768 / 769 | 768 五版成功；769 三版 MySQL 1071 拒绝，两版 MariaDB 接受并 Note 1071、实际截成 768 | 产品需要预检及后核验，不能默认任何成功都符合请求 |
| 唯一 utf8mb4 前缀 769 | 五版 1071 拒绝 | 不能以普通键截短行为代替唯一键规则 |
| 数字前缀、VARCHAR10 前缀11、VARBINARY1000 前缀1001 | 五版均 1089 拒绝 | 不能扩大可前缀类型白名单 |

230 份前后 SHOW CREATE 字段分别保存解码文本和 mysql2 原协议 Buffer，逐份复算 SHA/HEX 并比对文本，均有效 UTF-8 且往返一致。这只证明本轮自主结构的显示字节，不覆盖 O01 已证的 MariaDB Unicode 默认值或 VARBINARY 重述损坏，也不代表任意结构重放语义保真。

原件目录为 `.cache/o09-index-native-evidence/run01-*`；每例含输入 DDL、before/after SHOW 文本和 `.raw.bin`、完整 STATISTICS、实际错误/警告与结构观察。五份执行器副本 SHA 为 `9c5c9c8aebbbdce04666a74ce9a2e1d20b4e7f1696aeb1caa023b46d12b1f6f5`。派生报告 `run01-report.md` SHA 为 `816ed49079aa6923c2e7230b910c76394ee065b2b73376737ec98f906b84cc02`，`run01-summary.json` 为 `a8ec96a4c482deb614e2fff658349e8792be67ca6e119e64050a49811875ed0f`。

五轮均为 `schemas=0 / schemaThreads=0 / originalConnections=0 / clean=true`，5 库及 115 表已清理。清理仅覆盖本轮目标，不声称任意系统线程或其他任务资源归零。

## run02：全局 InnoDB 外键目录与目标名称

五版各两个新隔离库、6 组父子表，共 **10 库、60 表、30 个二列外键，其中 15 个跨库**。名称覆盖 ASCII 混合大小写、Unicode、空格、@、反引号及组合。约束均一次 ALTER 成功、即时警告为空，`foreign_key_checks` 前后均为 1；没有插入行来冒称已验证 DML 约束行为。

实际读取完整有界 InnoDB TABLES、FOREIGN、FOREIGN_COLS：TABLES/头多读至 1001 行、列多读至 4001 行，超过 1000/4000 则拒绝证明完整；本轮均未超预算。读取不按目标库预过滤，每次建表用 TABLE_ID 集合的唯一增量确认该已知目标的真实目录名称，每次建外键用完整 ID 集合唯一增量定位头，再按原 ID 等值连接 COLS。**不拆 ID，不预猜库名加斜线与表名，也不将这个创建增量研究方法用于产品读取既有表。**

| 版本 | 实际目录系列 | COLS.POS | 特殊名 FOR/REF 与 TABLES.NAME |
| --- | --- | --- | --- |
| MySQL 5.7.44 | INNODB_SYS_FOREIGN / INNODB_SYS_FOREIGN_COLS | 0、1 | 均采用文件名编码，本轮相等 |
| MySQL 8.0.46 / 8.4.11 | INNODB_FOREIGN / INNODB_FOREIGN_COLS | 1、2 | FOREIGN 保留原特殊字符，TABLES 仍编码，本轮不相等 |
| MariaDB 10.11.19 / 11.4.13 | INNODB_SYS_FOREIGN / INNODB_SYS_FOREIGN_COLS | 0、1 | 均采用文件名编码，本轮相等 |

有限编码观察包括：空格为 `@0020`、@ 为 `@0040`、反引号为 `@0060`、部分汉字采用对应编码。SYS 头 ID 中的约束名却保留原 Unicode/空格/@/反引号，不能用 ID 的表示规则推导 FOR/REF。MySQL 8 的 ASCII 名称可以直接等值，特殊名称不能；因此不存在本轮已证的五版统一目录名称相等连接。

原探针的 `columnOrderMatches` 包含统一零基 POS 假设，MySQL 8 两版的 12 个原布尔值因此是 **false**，原报告未修改。按实际 POS 排序后，全部 30 组 COLS 列元组与 KCU 按 ORDINAL_POSITION 排序完全一致；新摘要单独记录这个比较，不抹去原假设错误。字段物理声明顺序特意不同于外键顺序，避免同序夹具掩盖错误。

五版实际 `lower_case_table_names=0`。25 个含 ASCII 大写的父表以错误小写名称做只读 SHOW CREATE，均 1146 拒绝，原名成功；纯 Unicode 的 5 组未做此对照。不外推到大小写模式 1/2、Windows 服务器、其他文件系统或未测名称。

### 公开样例与未证明范围

`tests/fixtures/table-index-definitions/foreign-catalog-examples.json` 只保留每版 ASCII 与组合特殊名两种代表例，原随机库名前缀替换为 ASCII 占位库名。每个变化名称均记录输入原 UTF-8 SHA、脱敏 SHA和具体替换说明，后缀不改；不是原字节未改的宣称。内部 ID、用户、服务器身份和原始报告未公开。

本轮只有具备目录读取权限的既有测试连接成功读取全局目录；未测受限权限过滤/拒绝、超预算、目录并发变更、未知目录、特殊库名、补充平面字符、历史特殊名称或通用 Unicode 编码器。有限创建增量归属证明不能替代产品对任意既有表的精确映射；当完整性或映射无法证明时，删除/重建可能受依赖的旧索引应保守拒绝，不能以空 KCU/RC 猜没有入向外键。

原件目录为 `.cache/o09-index-native-evidence/run02-*`，120 份父子表前后 SHOW 文本/原协议与 330 个目录原字段经过本地 SHA/UTF-8 往返核对。全局非本轮行只保存完整读取计数与内容哈希，具体原件限定本轮增量。派生 `run02-report.md` SHA 为 `b38f8500fbd4c39e85b92a12ce104c2e132eb06b43f4d5a139473a684c573bca`，`run02-summary.json` 为 `4936eac4af8d0396046e661cd4308a531ef6733c573ee9cb30ae9fd4b38eb558`。

| 版本 | run02 report.json SHA-256 |
| --- | --- |
| 5.7.44 | `f462317ee931771a0b901ade3a5740f8e65054fe931c458bea404386e5e82e15` |
| 8.0.46 | `f8170fb43a878a67c6b4840a6a2cd0b0705ddb4146007990a3e0adf416051274` |
| 8.4.11 | `aa30f1ff3fff2a4759bdb224e2e6b8531a44473d2323fbd9bf1d1f8cf5374f00` |
| 10.11.19 | `2e82da4c8302706c7c8f8b7db6aa6493f4da7fb2246e6d8356f26e1e4f570a93` |
| 11.4.13 | `fac8202bf0de6f80c15d4984657239a964c464229b8676b2b99076b727809d71` |

五轮先结束研究连接，再独立观察连接按子库、父库顺序精确删除；不用关闭 foreign_key_checks。均为 `schemas=0 / schemaThreads=0 / originalConnections=0 / clean=true`，10 库及 60 表已清理，既有测试实例保持。

## 有限公开夹具与后续产品验收

公开目录包含 32 份 SHOW CREATE 原字节和 32 份白名单 STATISTICS 投影；每版普通/唯一/主键/方向均有输入，另选复合重排、原生改名、字符/二进制/LOB 前缀及 MariaDB 截短案例。DDL 不含库名或环境字段，无需改名，manifest 的输入原 SHA 与公开 SHA 相同；STATISTICS 是显式投影，记录输入统计数组规范 JSON 摘要和重新序列化的公开 SHA，不声称整结果无改动。

此处没有新产品测试通过数量。仍需独立验证：可信 get/preview/apply 和 token 所有权、全局入向/出向依赖证明、自增支持键、分区唯一约束、自动外键索引副作用、隐藏依赖、保留不透明索引、并发定义变化、真实取消/断连与 DDL 已完成证据、同表草稿保护、跨表和 SQL 会话隔离、UI 和真实安装包。原生接受、纯结构读取和依赖规则单测都不能替代这些验收。

## 独立纯依赖模块与阶段记录

`src/engine/tableIndexDependencies.ts` 只读取可信共享快照、最终索引集合、结构操作及实际 checks 投影；没有数据库、网络、SQL 执行或 GUI。使用 Map 和精确引用，不按展示名称或对象原型查找，也不在 JavaScript 中验证数据库行唯一性。

验证范围包括：两项检查必须为 1；部分入向/出向目录不能证明旧支持键可删除；外键要求有序完整前导列且采用可信父键规则；已知支持键即使同批补等价新键也拒绝重建；self 的父/子元组分别检查；自增列依赖整个最终集合；分区唯一键、自动外键索引副作用、只读未知索引及隐藏依赖保护。未知定义可以在独立安全新增时保持原片段，但不能被猜作已知支撑键。结果只有固定中文说明及稳定引用，不串入 SQL、行值或目录原错误。

阶段原件均保留在 `.cache/o09-index-native-evidence/`：

| 本地阶段 | 实际结果 | 边界 |
| --- | --- | --- |
| 第一次沙箱运行 | node_modules realpath EPERM，未收集测试 | 不是测试失败或通过；未改生产代码规避权限 |
| dependencies-unit-run01 | 依赖 31 + SQL 计划器 20，共 51/51 | 授权原源码本地运行，无远端操作 |
| index-unit-final01 | 依赖31、计划器20、读取器48、校验6，共 105/105 | 包含32份真实结构夹具的本地解析，不是产品实库通过 |
| dependencies-unit-run02 | 依赖32 + 计划器20，共 52/52 | 按后续明确契约修正空 hidden refs 语义；旧105阶段不覆盖 |

空 `hiddenDependencies.indexRefs` 现表示未证明的隐式聚簇/表级唯一键选择：阻止主键/唯一键集合变化，不封禁普通新增或已证明只改名称的操作。具体不透明、隐藏或生成索引必须由读取器提供准确 refs。第一阶段将空 refs 泛化为全部修改禁用的旧预期已经修正，不能把旧105阶段结果当作当前全部语义的验证。两轮原码 `tsc --noEmit` 均通过，日志分别保存，未构建产物。

## 独立索引界面源码与纯模型

新增 `IndexPatchDialog.tsx`、`indexPatches.ts`、`indexPatchServices.ts`、独立样式及中文文案。组件编辑结构化复合字段引用、顺序、前缀、方向、种类、名称及注释；PRIMARY 名称固定，未知能力只读，恢复原值消除补丁。预览与执行按钮是独立稳定节点；生产适配器只调用真实 `schema.indexes.*`、`query.cancel` 和 `TaskEvent.indexPatch`，不执行客户端 SQL。

本地 `ui-unit-run01` 为 **21/21**：属性差异、前缀 optional 删除、复合顺序、精确引用、预算、只读/主键/方向边界、固定四 ACK、TTL、请求代次/同步锁/取消等待、结果事实和同目标数据草稿保护。异步围栏测试只控制本地 Promise，不是实际数据库取消或服务器资源释放证明。原码类型检查通过；本阶段没有启动界面、访问数据库或生成安装包。

尚须真实界面证明：两个产品入口、实际控件定位与键盘、原生退出草稿确认、迟到 get/preview 响应 release、释放失败后的待清理集合、真实 IPC 取消终态、DDL OK 后核验/释放失败、预览零 DDL/最终仅一次 apply、同目标页安全刷新及跨会话隔离。当前不能把纯模型21项称为 UI/Electron 通过。

### 第二次界面冻结：整批草稿的可达性

后续静态复核确认 `indexViews.access` 来自单补丁试算，若界面始终把该布尔值当成所有批次的永久禁用条件，会令“先新增替代自增支持键，再删除旧键”的已支持组合无法形成。新增纯函数 `indexDraftPermission`：只有真实快照可写、能力存在、完整普通定义存在且 `unsupportedReasons` 为空，才可形成受控草稿；单项依赖拒绝仅在**其他索引的 add/alter 草稿**存在时允许整批送审。当前索引自身的 alter、其他 drop 不会放开自己；撤销其他增改草稿后，前置校验恢复原单项限制。

列表入口、编辑器属性、保存草稿及生成预览使用同一判断；具体单项拒绝原因仍显示，并增加“集中预览会重新验证整批依赖，形成草稿不代表可以执行”的说明。只有实际引擎生成的全批令牌能够进入执行。未理解、不透明、隐藏和生成索引不解锁；主键转普通键属于显式重建，名称输入不能误用 PRIMARY 原生改名限制。注释 1024 UTF-8 字节是本版保守预算，界面不将它描述为已证明的服务器多字节极限。

第一次冻结清单 `ui-and-dependencies-freeze01.json` 及原21项结果保留。后续 `ui-verification-run02`、`ui-verification-final02` 均为45/45（界面25、后核验20）；阶段类型检查曾发现新验证用例对 readonly 数组使用 `push`，已改为新数组赋值，原错误日志保留。最后追加主键转普通键反例，`ui-verification-final03.{log,json}` 为 **46/46（界面26、后核验20）**，实际起始本地时间2026-10-14 11:48:53、耗时1.10秒；`ui-typecheck-final04.log` 为原码类型检查 exit0。第二次文件 SHA/mtime 清单另存 `ui-and-dependencies-freeze02.json`，不覆盖第一次冻结。这一阶段没有 GUI、数据库请求、产品构建或安装验收。

### 生产后核验器的独立纯反例

新增 `tests/unit/table-index-verification.test.ts` 直接调用生产读取器纯解析、SQL 计划器和 `verifyIndexAfter`，不 mock getter、不调用数据库。首轮及 `verification-unit-final01` 各16/16，覆盖：索引展示顺序可变而键部分顺序不能变，方向/前缀/注释/唯一性精确匹配，原列/FK/CHECK/表尾和可信目录保持，服务器额外删除旧键或补键拒绝，不透明索引仅可原片段保持，合法新增导致候选支持键集合扩大不会误拒。

静态审查另发现：原入向外键 ref 仅标识目录 ID，未投影外侧表身份、外侧有序列及 FOREIGN.TYPE；因此目标自身 SHOW CREATE 不变时，外侧语义变化可能被后核验忽略。目录读取器已由其 owner 补语义 ref，候选支持索引不纳入该 ref（允许合法新增扩大候选）。本文件追加4项受信任入向 ref 变化反例，保持目标 SQL、目标列及支持规则不变，生产后核验器必须拒绝完整核验，总数20项。**这4项只证明后核验器使用 ref；目录实际字段形成 ref 的正确性由生产 reader 的独立测试负责，不以手工纯快照冒称目录实测。**

上述纯验证不证明入向目录在所有权限和版本下完整，也不证明 DDL/取消/断线资源行为或真实安装 UI；后续产品证据必须另记实际运行轮次，不用本节数量替代。

## macOS 原生 BTREE 编辑

索引差异窗口支持 `lower_case_table_names=2` 的 MySQL 8.4.13 `macos15` 与 MariaDB 11.4.14 `osx10.23` 构建。普通、唯一和主键 BTREE 继续核对 InnoDB/DYNAMIC/16 KiB 及字段、前缀、有序列和索引注释。读取完整外键依赖需要 `PROCESS` 及可核对 SQL 外键目录的权限。[MySQL 外键目录](https://dev.mysql.com/doc/refman/8.4/en/information-schema-innodb-foreign-table.html) · [MariaDB 外键目录](https://mariadb.com/docs/server/reference/system-tables/information-schema/information-schema-tables/information-schema-innodb-tables/information-schema-innodb_sys_foreign-table)

InnoDB 和 SQL 目录完整闭合后，按实际对象匹配父库和父表的 ASCII 大小写别名。引用所在侧、两侧字段顺序和外键动作绑定到索引快照。执行前再次读取，支持关系不明或已发生变化时拦截对应操作。执行后如服务器仅归一了父表拼写，仍核对同一父表的有序引用列、动作及其余定义。

2026-12-15 在 macOS arm64 的源码 Electron 上，用两套 macOS 原生库及 Server-200 隔离的 MySQL 8.4.11、MariaDB 11.4.13 完成 4 项桌面实库回归。窗口执行索引改名，正式 IPC 核对复合前缀、升降序、注释重建、删除和主键替换。独立查询确认跨库引用、子表支持键、自引用和原行均得到保留，预览后新增引用使旧计划被拦截。Windows 与本轮安装包待验。[实库用例](../../tests/e2e/table-index-editor-native.spec.ts)

同一构建在上述四套数据库通过 4 项外键编辑回归。1637 项定向单测、严格类型检查和生产构建通过。隔离库进程和容器均已释放。[外键实库回归](../../tests/e2e/table-foreign-key-editor-native.spec.ts)
