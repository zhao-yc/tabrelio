# Navicat 全功能覆盖目标

表数据页的「删除服务器全部筛选行」支持 macOS 原生 MySQL 8.4.13。在 `lower_case_table_names=2` 下会识别指向同一父表的 ASCII 大小写别名，限制性外键冲突会整批回滚，预览后新增的跨库级联引用会在实际删行前被拦截。[筛选删除及实库验收](development/table-filtered-delete-20261026.md)

SQLite、PostgreSQL、MySQL 和 MariaDB 的多表结构比较可按当前配对顺序统一导出 JSON。报告保留可审阅差异、失败与未比较状态。PostgreSQL 可随表对导出已比较的视图。[多对象结构差异报告](development/schema-compare-connected-preview.md#导出多对象结构差异报告)

SQLite、PostgreSQL、MySQL 和 MariaDB 的单表结构比较可在生成同步计划前保存 UTF-8 JSON 报告，记录两侧对象、差异定义及无法核对的项目。[结构差异报告](development/schema-compare-connected-preview.md#导出单表结构差异报告)

SQLite、PostgreSQL、MySQL 和 MariaDB 的单表与多表数据同步均可在任务中心查看目标连接、逐表增删改数及事务结果。回执随近期任务存放在本机。[同步回执](development/data-compare-batch-20261108.md#核对同步回执)

SQLite、PostgreSQL、MySQL 和 MariaDB 的多表数据比较可按每对表的映射和筛选重新读取，将全部成功读取的差异原值和失败表对保存为一份 JSON。[多表报告](development/data-compare-batch-20261108.md#导出多表差异报告)

SQLite、PostgreSQL、MySQL 和 MariaDB 的单表数据比较可将当前筛选的全部分页或全部已选记录导出为 UTF-8 JSON。报告包含键、两侧字段映射和原值。2026-12-15 在 macOS arm64 的四组 Electron 实库中读回了异名字段报告、超出首屏的筛选结果及已选记录报告。[使用说明](user-guide.md) · [实库用例](../tests/e2e/data-compare-batch-filter-native.spec.ts)

SQLite、PostgreSQL、MySQL 和 MariaDB 的单表数据比较可组合按差异类型和完整记录键查找，选中本页或全部匹配项，并集中核对被筛选隐藏的已选记录。2026-12-15 在 macOS arm64 的四组 Electron 实库验收中，从 2,001 条差异中定位末段记录，核对并取消单条勾选后，独立查询确认仅写入保留勾选的 10 条。[使用说明](user-guide.md) · [实库用例](../tests/e2e/data-compare-batch-filter-native.spec.ts)

SQLite、PostgreSQL、MySQL 和 MariaDB 的多表数据同步支持按段加载超过单份预览预算的候选差异，也可按目标表、操作和记录键在全部候选中查找。换段和查找均会重新核对两侧，只提交当前预览里明确选中的记录。[多表同步分段预览](development/data-compare-batch-large-preview-20261108.md) · [全范围查找](development/data-compare-batch-preview-filters-20261108.md)

MySQL 和 MariaDB 多表数据同步可在同一个目标事务内按外键顺序新增父记录、改绑子记录及删除旧父记录。跨库入向外键参与检查，可能改写未选记录的级联操作会在写入前拦截。[MySQL／MariaDB 多表事务同步](development/mysql-multi-table-sync-20261108.md)

SQLite 数据同步可在同一事务内按外键顺序写入父子表、改绑引用和删除旧记录。约束失败时整批回滚，可能改写未选记录的级联操作会在写入前拦截。[SQLite 多表事务同步](development/sqlite-multi-table-sync-20261108.md)

SQLite、PostgreSQL、MySQL 和 MariaDB 的多表数据同步预览在每侧复用一个读取快照。同侧表对之间发生并发提交时，整批使用原读取视图。[多表数据比较与同步预览](development/data-compare-batch-20261108.md)

PostgreSQL 多表数据同步可在同一事务内按外键顺序写入父子表、改绑引用和删除原记录。批内可延迟的外键在提交前统一核对，可能改写未选记录的级联操作会被拦截。[PostgreSQL 多表事务同步](development/postgres-multi-table-sync-20261108.md)

PostgreSQL 数据比较可将所选差异同步到本地声明式分区父表、中间分区或叶分区。单表和批量同步均核对真实叶分区及行版本，支持文本筛选和异名业务键映射。本地分区树或记录在预览后发生变化时，应用会拦截写入。[按所选差异同步](development/postgres-data-sync-20261107.md)

PostgreSQL 结构比较可在同一计划内同步所需的父表字段、补建缺失分区，并复制所选叶分区的历史记录。新分区按来源核对实际默认值，已有上级分区保留未选的本地设置。[补建缺失的子分区](development/postgres-structure-compare-20261202.md#补建缺失的子分区)

PostgreSQL 结构比较可新增、替换或移除已有中间分区和叶分区的独立索引，也可同步备注。批量计划支持同批重建父表索引，并按实际挂接范围核对各级附属索引，保留定义相同的独立索引。[同步已有子分区的独立索引](development/postgres-structure-compare-20261202.md#同步已有子分区的独立索引)

PostgreSQL 结构比较可同步已有中间分区和叶分区的独立 CHECK，支持新增、替换、移除、修改备注及原位验证。在同一批次选择父表和子分区时，逐级核对各约束的实际继承范围。[同步已有子分区的独立 CHECK](development/postgres-structure-compare-20261202.md#同步已有子分区的独立-check)

PostgreSQL 结构比较可分别同步已有中间分区和叶分区的字段默认值、表备注和字段备注。批量计划协调父表字段转换及各层级的本地设置，应用后逐级核对默认值和备注。[同步已有子分区的默认值和备注](development/postgres-structure-compare-20261202.md#同步已有子分区的默认值和备注)

PostgreSQL 批量结构比较可同时同步同一触发链的父表定义，以及选定中间分区、叶分区的启停状态和备注。应用核对两端的克隆归属，按先父级后局部属性的顺序执行，并为同批补建的分区应用目标父级的最终模式。[同步普通触发器](development/postgres-structure-compare-20261202.md#同步普通触发器)

PostgreSQL 结构比较可直接同步已有中间分区和叶分区的独立普通触发器，也可单独同步同定义派生触发器的启停状态与备注。父表、子树和叶分区的独立变更可进入同一批预览。[同步普通触发器](development/postgres-structure-compare-20261202.md#同步普通触发器)

PostgreSQL 结构比较向已有树补建分区时，可以在复制历史行后安装新分区的独立普通触发器，恢复其克隆的模式和备注。同批修改父表触发器时，新克隆随目标父级的最终模式更新。预览核对与目标父级克隆的同名冲突。[补建缺失的子分区](development/postgres-structure-compare-20261202.md#补建缺失的子分区)

PostgreSQL 新建传输、结构补建和同库复制可随整棵分区树迁移各层的独立普通触发器，也可恢复派生触发器的局部启停状态和备注。历史数据写入后再安装触发器，并核对每级克隆的直属父触发器。[随表迁移触发器](development/postgres-table-transfer-20261202.md#随表迁移触发器)

PostgreSQL 结构比较可向已有树补建含行级策略的中间分区和叶分区，支持仅补建结构或同批复制叶分区记录、安装外键及补建视图。新分区策略在记录写入后重放，已有父表和相邻分区的策略保留。[补建缺失的子分区](development/postgres-structure-compare-20261202.md#补建缺失的子分区)

PostgreSQL 新建传输、结构补建和同库复制可随整棵分区树保留父表、中间分区和叶分区各自的行级策略。历史数据先于策略写入，提交前核对策略、启用和强制状态，以及目标角色绑定。[迁移行级安全设置](development/postgres-table-transfer-20261202.md#随表迁移行级安全策略)

PostgreSQL 结构比较可分别同步分区父表、中间分区及叶分区的行级策略和强制状态，或将多个层级加入同一批次。同步使用目标库的角色，保留未选关系的策略及状态。比较界面说明从父表和直接从子分区访问时的策略作用范围。[同步行级安全策略](development/postgres-structure-compare-20261202.md#同步行级安全策略)

PostgreSQL 结构比较可新增、替换、移除分区父表的普通触发器，或同步其启停状态。应用逐级核对行级触发器的克隆关系，保留分区本地模式和备注，并在同名独立触发器冲突时停止预览。[同步普通触发器](development/postgres-structure-compare-20261202.md#同步普通触发器)

PostgreSQL 17 及以上的结构同步可更新分区父表的标识模式及共享序列，或在整棵分区树新增、启用和移除标识列。补号容量和新序列起点由各叶分区的实际存量记录决定，批量同步在同一事务内核对后提交。[同步标识列](development/postgres-structure-compare-20261202.md#同步标识列)

PostgreSQL 批量数据传输可按目标 schema 递归补选缺失的外键父表、底表和依赖视图。引用缺失子分区时可补选整棵分区树，迁移时外键及视图会绑定到对应的目标子分区。可以沿用已有父表及视图配对，也可单独迁移视图。M01 继续为部分覆盖。[补选依赖对象](development/postgres-table-transfer-20261202.md#补选依赖对象)

PostgreSQL 结构比较可在目录补选整棵分区树，并在同批补建、复制数据和同步已有表时，将外键和视图绑定到对应的目标子分区。已有行违反新外键时整批回滚。M02 继续为部分覆盖。[同批补建和同步已有表](development/postgres-structure-compare-20261202.md#同批补建和同步已有表)

SQLite 多表结构比较可为待补建的表和视图递归补选依赖。目录核对索引占名，补选沿用已配置的目标名及已有表配对，并可进入同批补建和已有表同步。M02 继续为部分覆盖。[递归补选依赖对象](development/sqlite-indexes-20261101.md#递归补选依赖对象)

SQLite 批量数据传输可为新建表和视图递归补选依赖，沿用目标文件已有父表，或给名称冲突的依赖指定新名称。已有父表配对可随方案复用。M01 继续为部分覆盖。[补选依赖对象](development/sqlite-cross-file-table-copy-20261106.md#补选依赖对象)

MySQL 和 MariaDB 结构比较目录可为待补建对象递归补选外键父表、底表、视图及触发器引用的同库依赖。已有异名表及视图配对可带入补建预览，名称冲突的依赖可指定空闲目标名。M02 继续为部分覆盖。[递归补选依赖对象](development/schema-compare-connected-preview.md#递归补选依赖对象)

MySQL 与 MariaDB 可在单表及批量结构比较中对照已有表的触发器定义、顺序和保存设置。可单表或批量新增、替换同名及移除目标独有的触发器。混合批次先执行表结构，再锁定触发表和依赖表并预检，执行后逐表回读。M02 继续为部分覆盖。[批量同步现有表](development/schema-compare-connected-preview.md#批量同步现有表)

MySQL 和 MariaDB 批量数据传输可递归补选新表、普通视图及随新表迁移的触发器所需的同库依赖。仅由触发器引用补入的表默认迁移结构，已有同名依赖表会填入触发器配对供预览核对，库外引用可手动配对。M01 继续为部分覆盖。[补选依赖对象](development/mysql-data-transfer-catalogue-cancel-20261128.md#补选依赖对象)

SQLite 可同批同步多张表的 CHECK、UNIQUE、主键和外键，包括各约束需要的新增字段。已有子表可引用同批新增的父键或待补建的异名父表。所有变化就位后核对最终外键关系，失败时整批回滚。M02 继续为部分覆盖。[同批新增字段和约束](development/sqlite-indexes-20261101.md#同批新增字段和约束)

MySQL 和 MariaDB 补建或同步视图时可沿用多表清单中的异名底表配对。预览列出实际绑定，写入前复核目标依赖的类型和列。M02 继续为部分覆盖。[沿用视图底表的配对](development/schema-compare-connected-preview.md#沿用视图底表的配对)

MySQL 和 MariaDB 多表结构同步支持将外键绑定到清单中已配对的异名目标父表。在同批新增父索引或重命名父键字段时按依赖排序，父键改名后核对已有外键的引用，再同步子表变更及新增外键。M02 继续为部分覆盖。[配对已有外键父表](development/schema-compare-connected-preview.md#配对已有外键父表) · [配对异名字段并重命名](development/schema-compare-connected-preview.md#配对异名字段并重命名)

MySQL 和 MariaDB 可从多表比较结果展开表差异，直接选择需要同步的变更。生成批量预览前会重读所选表对，定义或目录变化时保留仍有效的选择并提示重新比较。M02 继续为部分覆盖。[批量同步现有表](development/schema-compare-connected-preview.md#批量同步现有表)

PostgreSQL 可以一轮比较已配对的表和普通视图，直接从同一结果区勾选差异并生成批量预览。重新比较时按对象核对摘要并保留仍有效的选择。M02 继续为部分覆盖。[多表结构比较](development/postgres-structure-compare-20261202.md#多表结构比较)

PostgreSQL 多表结构比较提供表和普通视图的统一目录差异。可跨类别勾选同名对象和源侧独有对象并加入清单，按准确限定名区分类型冲突与序列等名称占用。M02 继续为部分覆盖。[对象目录差异](development/postgres-structure-compare-20261202.md#对象目录差异)

PostgreSQL 结构比较可在指定的两侧 schema 中按短名批量配对表和普通视图，按实际限定名标记占用，并把缺失对象指向选定的目标 schema。目录可按外键和视图依赖递归补选，已配对的现有视图可作为异名依赖直接引用。可从选中的缺表打开补建配置，带入其目标位置、逐表选择复制方式及筛选，再加入原同步清单。结构比较方案可复用 schema 匹配范围、表和视图配对及补建目标。M01、M02 继续为部分覆盖。[对象目录差异](development/postgres-structure-compare-20261202.md#对象目录差异)

MySQL 和 MariaDB 的结构比较方案可保存纯视图或表与视图的组合配对。载入时核对对象类型和连接绑定，换向时一并交换表与视图。M02 继续为部分覆盖。[保存和载入结构比较方案](development/schema-compare-connected-preview.md#保存和载入结构比较方案)

MySQL 和 MariaDB 的已有视图结构同步可手动配对异名目标。批内依赖按配对更新，先同步被引用的视图，并保留各目标定义者及已有输出列。M02 继续为部分覆盖。[比较与同步已有视图](development/schema-compare-connected-preview.md#比较与同步已有视图)

SQLite 批量视图同步可手动配对异名目标及补建新名称，并重绑批内视图依赖。替换保留目标附属触发器，冲突配对在预览时拦截。M02 继续为部分覆盖。[批量同步异名视图](development/sqlite-indexes-20261101.md#批量同步异名视图)

SQLite 多表结构同步可在同一事务内修改或重建已有表，并补建缺失表和依赖视图。失败时撤销已有表和新对象的结构变更，任务回执记录所选视图。M02 继续为部分覆盖。[同批同步已有表和补建视图](development/sqlite-indexes-20261101.md#同批同步已有表和补建视图)

SQLite 多表结构同步可同批补建缺表和普通视图。视图沿用当前表及批内视图配对，SQLite 在提交前核对输出列。待补建视图及目标名可保存到结构比较方案。M02 继续为部分覆盖。[同批补建缺表和普通视图](development/sqlite-indexes-20261101.md#同批补建缺表和普通视图)

MySQL／MariaDB 批量传输可在同批写入已有 InnoDB 表和迁移普通视图，并按已有表及父视图的配对更新依赖。先独立提交并核对视图，再在写入事务内重新锁定和核对目标。M01 继续为部分覆盖。[写入已有表时迁移视图](development/mysql-data-transfer-catalogue-cancel-20261128.md#写入已有表时迁移视图)

SQLite 批量数据传输可同批创建普通视图、新建表和写入已有表。视图按本批对象配对重绑依赖，原生核对定义和输出列，失败时整批回滚。M01 继续为部分覆盖。[随批迁移普通视图](development/sqlite-cross-file-table-copy-20261106.md#随批迁移普通视图)

MySQL／MariaDB 批量传输可同批新建缺失表和写入已有 InnoDB 表。新表外键支持绑定同批配对的已有父表，结构提交与数据事务分别回执。M01 继续为部分覆盖。[同批新建并写入已有表](development/mysql-data-transfer-catalogue-cancel-20261128.md#同批新建并写入已有表)

SQLite 批量数据传输可同批补建缺失表和写入已有表，支持重绑新表外键和核对已有表指向新表的外键，整批共用一个目标事务。M01 继续为部分覆盖。[同批新建并写入已有表](development/sqlite-cross-file-table-copy-20261106.md#同批新建并写入已有表)

SQLite 批量传输可逐表组合向已有表追加、按键合并、仅更新、仅补入和替换。含替换的批次要求专用确认文字，并在同一事务中使用父表写入后的实际键值。M01 继续为部分覆盖。[逐表选择写入方式](development/sqlite-cross-file-table-copy-20261106.md#逐表选择写入方式)

PostgreSQL 批量数据传输可同批新建缺失表、写入已有表并创建依赖视图。新表的外键和随批视图使用配对后的目标表名，整批共用一个目标事务。M01 继续为部分覆盖。[同批新建并写入已有表](development/postgres-table-transfer-20261202.md#同批新建并写入已有表)

MySQL／MariaDB 批量传输可逐表指定写入已有 InnoDB 表的方式，预览及方案保留各表选项，同一事务核对替换范围和保留子行的外键。M01 继续为部分覆盖。[逐表选择写入方式](development/mysql-data-transfer-catalogue-cancel-20261128.md#逐表选择写入方式)

PostgreSQL 批量数据传输可逐表指定写入已有表的方式，同一目标事务可组合追加、合并、仅更新、仅补入和替换。批量方案保存各表选项。M01 继续为部分覆盖。[批量写入已有表](development/postgres-table-transfer-20261202.md#批量写入已有表)

PostgreSQL 结构同步可原位验证普通表及分区父表的同定义 CHECK 和外键，保留约束身份及外键绑定。M02 继续为部分覆盖。[原位验证已有 CHECK 和外键](development/postgres-structure-compare-20261202.md#原位验证已有-check-和外键)

PostgreSQL 普通表结构同步可配对异名字段，并在同一事务内执行原位改名和所选默认值、可空性及备注变更。M02 继续为部分覆盖。[配对异名字段并重命名](development/postgres-structure-compare-20261202.md#配对异名字段并重命名)

PostgreSQL 结构同步可增删和替换已有分区父表的主键、唯一键与外键，按表配对绑定自引用和跨表外键，并在提交前核对各级分区的实际约束。M02 继续为部分覆盖。[同步分区父表的主键、唯一键和外键](development/postgres-structure-compare-20261202.md#同步分区父表的主键唯一键和外键)

PostgreSQL 结构同步可更新已有分区父表的独立索引，按层建立附属索引并保留同定义的本地索引。M02 继续为部分覆盖。[同步分区父表的索引](development/postgres-structure-compare-20261202.md#同步分区父表的索引)

PostgreSQL 结构同步支持已有分区父表上非分区键字段的兼容文本和精确数值类型转换，检查各叶分区存量值及需要保留的默认值。M02 继续为部分覆盖。[同步字段缩容和精确数值类型](development/postgres-structure-compare-20261202.md#同步字段缩容和精确数值类型)

PostgreSQL 结构同步可向已有分区父表新增字段和生成列，同步可空性、父表默认值、备注及 CHECK，并验证目标分区树。M02 继续为部分覆盖。[同步分区父表的字段和约束](development/postgres-structure-compare-20261202.md#同步分区父表的字段和约束)

PostgreSQL 结构比较按层级和边界配对已有分区，可为目标父表补建缺失分区，按叶分区复制来源记录，并在同一事务内核对数据与直接引用新子分区的外键或视图。M01、M02 继续为部分覆盖。[补建缺失的子分区](development/postgres-structure-compare-20261202.md#补建缺失的子分区)

PostgreSQL 同库「复制表」支持声明式分区父表，可重建整棵树或同时复制数据，并按选项复制外键、触发器和行级安全策略。M01 继续为部分覆盖。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

PostgreSQL 单表、批量新建和缺表结构同步可重建声明式分区树，保留分区策略、边界、继承约束、子分区备注，以及可移植的本地默认值、CHECK 和独立索引。M01 和 M02 继续为部分覆盖。[迁移声明式分区树](development/postgres-table-transfer-20261202.md#迁移声明式分区树)

PostgreSQL 已有表传输支持本地声明式分区父表，可跨分区追加、按键写入和筛选替换。执行时复核目标分区树，目标无匹配分区时整批回滚。M01 继续为部分覆盖。[已有分区表传输](development/postgres-table-transfer-20261202.md#向已有分区表传输或从分区表取数)

MySQL 和 MariaDB 可在统一入口从暂存记录新建 InnoDB 表。独占临时表先核对字段和记录，确认后发布正式名称。同名冲突保留原表和暂存。M01 继续为部分覆盖。[从暂存记录新建 MySQL 或 MariaDB 表](development/query-network-record-transfer-20261106.md#从暂存记录新建-mysql-或-mariadb-表)

PostgreSQL 普通表和本地分区表可与 MySQL 或 MariaDB 已有 InnoDB 表双向批量追加。支持字段映射、来源筛选、来源快照复核、外键顺序以及同一事务回读与回滚。MySQL 或 MariaDB 的无符号大整数可追加到 PostgreSQL `numeric`，TIMESTAMP 可追加到带时区时间戳。M01 继续为部分覆盖。[跨引擎批量传输](user-guide.md)

SQLite 普通表可按整表或筛选范围向已有 PostgreSQL 表直接传输，支持字段映射、追加和按可用匹配键补入、更新或合并。确认后重新核对原生存储值和来源摘要，目标事务回读实际写入值。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/sqlite-postgres-table-import-native.spec.ts)

PostgreSQL 新建表可直接选择 SQLite 普通表，按所选字段及主键建表，并可复制整表或筛选数据。混合存储保留类型标记和精确值。确认时复核来源，目标同一事务检查结构、主键和全部复制行。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/sqlite-postgres-create-native.spec.ts)

SQLite 普通表也可按整表或筛选范围直传已有 MySQL／MariaDB InnoDB 表。支持字段映射、追加、合并、仅更新和仅补入。执行时复核来源指纹，在同一目标事务内写入并回读。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/sqlite-mysql-transfer-native.spec.ts)

MySQL／MariaDB 新建表可选 SQLite 普通表来源，按所选字段及主键建表，可同时复制整表或筛选记录。核对中间 InnoDB 表后原子发布正式名称，任务中心保留回执。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/sqlite-mysql-create-native.spec.ts)

Linux MySQL 8.0.46 和 8.4.11 的 `lower_case_table_names=1` 模式支持按键传输及结构同步所用的完整外键目录核验。库表按服务器小写规则匹配，跨库外键的有序字段及动作继续与原生目录交叉核对。M01 和 M02 继续为部分覆盖。[数据传输实库用例](../tests/e2e/sqlite-mysql-transfer-native.spec.ts) · [结构同步实库用例](../tests/e2e/schema-compare-primary-key-native.spec.ts)

已有 SQLite 普通表也可直接接收 PostgreSQL 整表或筛选数据，保留大整数、定点数原文与字节数组。预检和提交复核 PostgreSQL 快照，SQLite 在同一事务内核对实际存储值。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/postgres-sqlite-table-transfer-native.spec.ts)

已有 SQLite 普通表可直接接收 MySQL／MariaDB InnoDB 整表或筛选数据，支持字段映射、追加、合并、仅更新和仅补入。保留二进制值、精确定点数及无符号大整数。确认后复核来源，SQLite 在同一事务内回读。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/mysql-sqlite-table-transfer-native.spec.ts)

PostgreSQL、MySQL 和 MariaDB 直传已有 SQLite 表可复用命名方案，保留来源筛选、字段转换和匹配键。支持另存方案文件并重新绑定连接。载入后重新检查有效目录与类型，仍须预检和确认。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/postgres-sqlite-table-transfer-native.spec.ts)

SQLite 直传已有 PostgreSQL、MySQL 和 MariaDB 表也可保存命名方案并通过文件迁移配置。载入保留来源筛选类型、有序匹配键和异名字段映射，重新读取目录后可预览并确认。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/sqlite-mysql-transfer-native.spec.ts)

SQLite 新建表可直接选择 PostgreSQL 或 MySQL／MariaDB 来源。支持仅建结构或按整表、筛选范围复制记录，字段可选、可重命名并可指定主键。SQLite 在同一事务中建表、写入和核对整表值，失败时一并回滚。M01 继续为部分覆盖。[使用指南](user-guide.md) · [实库用例](../tests/e2e/network-sqlite-create-native.spec.ts)

MySQL／MariaDB 向已有 PostgreSQL 表批量传输时，每张表可选追加、按主键或非空唯一键合并、仅更新或仅补入。预览按表核对匹配范围，写入时复核源数据和目标行版本，并回读实际写入值。M01 继续为部分覆盖。[跨引擎按键传输](user-guide.md)

PostgreSQL 向已有 MySQL／MariaDB 表批量传输时，也可逐表混用追加、按键合并、仅更新和仅补入。匹配与判重使用目标唯一键的类型及排序规则，更新保留目标原键和表内其他记录。M01 继续为部分覆盖。[跨引擎按键传输](user-guide.md)

跨库传输清单支持逐表修改写入方式，或批量设置已有表和待建表。沿用字段映射，重新生成预览。切换到替换需逐表明确目标范围，引用父表改写入时需重新核对可写字段。M01 继续为部分覆盖。[跨引擎数据传输](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的双向传输与核对可复用本机命名方案，也可通过方案文件迁移。方案保存两端库、表配对、字段映射、写入方式、传输匹配键、核对复合键及两端筛选。恢复时重新绑定连接和目录，载入后可重新核对或生成传输预览。M01、M03 继续为部分覆盖。[跨库传输方案](user-guide.md)

跨库传输清单支持只读核对 PostgreSQL 与 MySQL／MariaDB 两端已有表。按方向转换已映射字段，沿用来源筛选和已设置的替换目标筛选。整行核对保留重复次数，按匹配键核对支持自定义复合键，展示同键值不同的记录及两端字段值。可分页查看本次快照中的全部差异，展开完整字段值，并按整批、单表、当前搜索结果或跨表勾选范围导出 JSON。按键核对的差异可跨页搜索完整匹配键并补选命中的记录。M03 继续为部分覆盖。[跨库数据核对](user-guide.md)

跨库传输清单可只读比较 PostgreSQL 与 MySQL／MariaDB 已有表的结构。沿用字段配对，按当前方向投影类型，比较可空性、顺序、备注、生成及自增标记，以及主键和唯一索引键列。M02 继续为部分覆盖。[跨库结构比较](user-guide.md)

数据库工具提供 PostgreSQL 与 MySQL／MariaDB 双向结构比较入口，可配对已有表及待补建表，并保存、导入和导出结构比较方案。载入时复核两端目录及补建名称，比较后可按所选差异预览和确认同步。M02 继续为部分覆盖。[跨库结构比较](user-guide.md)

跨库数据传输和结构比较可按 PostgreSQL 任一端的 schema 批量配对同名表。指定后在数据库端限制目录范围，向 PostgreSQL 补建时复核目标 schema 的建表权限和名称占用。M01、M02 继续为部分覆盖。[同名批量配对](user-guide.md)

跨库结构比较结果可双向选择并同步缺失的普通字段。支持无默认值的可空字段，以及带可精确转换常量默认值的可空和非空字段。预览显示目标 DDL，执行前锁定目标并复核两端目录，执行后回读并补入原传输映射。M02 继续为部分覆盖。[跨库补列](user-guide.md)

MySQL／MariaDB 到 PostgreSQL 的结构同步可单独勾选或按删除类别批选目标独有普通字段。删除要求额外确认，执行前复核依赖，目标事务内回读。删列 SQL 可另存为审阅稿。M02 继续为部分覆盖。[删除目标独有字段](user-guide.md)

PostgreSQL 到 MySQL／MariaDB 的结构同步也支持单表及批量即时删除目标独有普通字段。每张 InnoDB 表的所选字段合用一条原生语句，执行前核对依赖，执行后保留原生表编号并回读其余定义。M02 继续为部分覆盖。[删除目标独有字段](user-guide.md)

PostgreSQL 到 MySQL／MariaDB 的结构同步可单表或批量对齐已配对字段的顺序。异名字段沿用映射，目标独有字段保留原位。应用持锁复核表及依赖，执行后回读实际顺序和保留定义。M02 继续为部分覆盖。[同步字段顺序](user-guide.md)

跨库数据核对可从当前清单选择任意已有表配对或直接核对单表。核对预算只计入所选表，换向和差异报告沿用实际核对范围。M03 继续为部分覆盖。[核对目标数据](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的双向数据核对可按原范围刷新。应用核对表定义、操作类别和完整映射值，保留仍一致的勾选，取消已变化或失效的项目。刷新后需重新预览同步。M03 继续为部分覆盖。[刷新数据核对](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的数据比较提供独立入口。所选表、异名字段、核对键和双侧筛选可保存为比较方案，也可另存方案文件并在本机重新绑定。结果沿用反向比较、差异报告与按键同步。M03 继续为部分覆盖。[跨库数据比较](user-guide.md)

跨库数据比较可按目标主键或普通唯一索引一键选择完整核对键，也可按当前范围为未配置表批量补选主键。核对时重新验证目标索引，完整的目标键才可进入同步预览。自定义核对键可用于只读比较。M03 继续为部分覆盖。[跨库核对匹配键](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的双向数据比较、差异同步和传输替换可在来源与目标侧使用嵌套条件分组。方案保存原始分组，反向核对时随各表交换，实际执行与回读沿用同一筛选范围。M01、M03 继续为部分覆盖。[跨库筛选分组](user-guide.md)

跨库差异同步在任务中心记录原方向、逐表配对、增删改计数与事务状态。确认结果按原预览校验，重启仍可看到已保存的回执。M03 继续为部分覆盖。[跨库数据同步回执](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的双向数据同步预览可另存所选差异的 SQL 审阅稿。文件记录实际方向、逐表 SQL 及转换后的输入，按目标依赖展示删除和写入顺序。M03 继续为部分覆盖。[跨库数据同步 SQL 审阅稿](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 之间，可从独立的结构比较沿用已配置的库、表和异名字段去预览数据传输。传输清单中的「新建表并复制数据」也可先独立比较和补建结构，建成空表后沿用配对继续写入。M01、M02 继续为部分覆盖。[跨库结构比较和数据传输](user-guide.md)

双向跨库结构比较和传输方案可确认沿用已建成的同名目标。载入时复核原字段映射，混合批次保留仍缺失的对象，原先带数据的建表配对需选择已有表写入方式。M01、M02 继续为部分覆盖。[跨库方案复用](user-guide.md)

双向跨库建表传输完成后，可直接按原配对和来源筛选核对已建表，也可保存这份核对方案。已核验的仅结构表继续留在清单，已明确回滚的数据写入仍可沿用原映射重试。M01、M03 继续为部分覆盖。[传输后核对](user-guide.md)

MySQL／MariaDB 到 PostgreSQL 的结构同步可为已配对的异名字段同步来源名称。同批其它结构变更执行完后原位改名，回读字段编号、索引、外键和其它目录依赖，更新当前传输清单及筛选。M01、M02 继续为部分覆盖。[同步字段名](user-guide.md)

PostgreSQL 到 MySQL／MariaDB 的结构同步也可原位改名已配对的 InnoDB 字段。同表改名合用一条 ALTER，视图和触发器依赖在执行前拦截，完成后回读原生表编号、索引与入向和出向外键。M01、M02 继续为部分覆盖。[InnoDB 字段改名](user-guide.md)

跨库结构比较可双向设置或清除已配对字段的常量默认值。支持异名字段配对，和同一表的补列一起预览与执行。MySQL／MariaDB 执行前核对文本默认值的目标字符集，执行后回读已修改的列定义。M02 继续为部分覆盖。[同步已有字段默认值](user-guide.md)

跨库结构比较可双向同步普通字段的可空性，与补列和默认值分别选择。收紧为非空前，在目标表锁内检查存量 NULL。PostgreSQL 在原事务内回读，MySQL／MariaDB 保留列声明并以严格模式执行 InnoDB 变更。M02 继续为部分覆盖。[同步已有字段的可空性](user-guide.md)

跨库结构比较可对已配对的普通 `VARCHAR`、有符号整数和精确小数双向扩容。同步保留目标字段其余属性，InnoDB 在目标写锁内复核受影响的索引键长度后复制表。M02 继续为部分覆盖。[跨库字段扩容](user-guide.md)

跨库结构比较可双向更新或清除表备注与已配对字段的备注。可单项执行，也可和兼容的字段差异一起预览确认并回读。M02 继续为部分覆盖。[跨库备注同步](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的跨库结构比较可双向补建缺失的主键和普通唯一键。沿用异名键列配对，可自动携带所需补列或扩容。目标表锁内检查主键列存量 NULL、按原生索引规则校验重复值，并回读键列顺序。M02 继续为部分覆盖。[跨库缺失键同步](user-guide.md)

跨库结构比较可双向补建普通 B-tree 索引或重建同名普通索引。键列沿用字段配对并核对升降序，可随补列或扩容一并预览应用。目标保留约束支持索引及含专有属性的索引定义。M02 继续为部分覆盖。[跨库普通索引同步](user-guide.md)

跨库结构比较可双向删除目标独有的无依赖普通 B-tree 索引。单表和批量同步均须单独确认，执行前持锁复核依赖，执行后回读保留的键与外键。另存的删除 SQL 用于审阅。M02 继续为部分覆盖。[删除目标独有索引](user-guide.md)

跨库结构比较可双向补建缺失的出向外键，沿用清单内异名父子表、复合列配对和自引用。应用在目标表锁内复核父键定义，由数据库核验存量记录，并回读外键引用和动作。M02 继续为部分覆盖。[跨库缺失外键同步](user-guide.md)

PostgreSQL 到 MySQL／MariaDB 可同步已有映射外键的更新和删除动作。应用持锁检查存量引用，核对临时外键后恢复目标原名，并回读保留的索引及其它约束。单表和多表同步均可预览并另存 SQL 审阅稿。M02 继续为部分覆盖。[跨库外键动作同步](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 双向结构同步可为同名外键改换已配对的父表或有序键列。确认时持锁核对原、新父表及子表，并验证存量记录。MySQL／MariaDB 可一并补建支持索引，应用回读新定义及原约束名。M02 继续为部分覆盖。[改换外键引用](user-guide.md)

跨库结构比较可双向删除已确认的目标独有出向外键及表级 CHECK。删除从专用类别批选并单独确认，持锁复核后执行，回读检查保留约束和支持索引。M02 继续为部分覆盖。[删除目标独有约束](user-guide.md)

跨库结构比较保留各表勾选，可按清单集中预览并另存 PostgreSQL 与 MySQL／MariaDB 双向结构同步 SQL。原生另存后复核所选表和外键父表，过期计划保留原文件。M02 继续为部分覆盖。[跨库结构同步 SQL](user-guide.md)

跨库结构比较可按字段、索引、约束或外键引用的表名跨表搜索可同步项，并与表配对筛选及变更类别组合。批选或取消仅针对命中项，仍核对字段和待补建父表依赖；界面也显示搜索范围外的已选项。M02 继续为部分覆盖。[跨库结构比较](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 双向结构比较可在结果中刷新当前配对，保留计划及依赖仍一致的勾选，并提示已取消的项数。刷新后重新预览 SQL，失败时仍可查看旧差异。M02 继续为部分覆盖。[刷新结构比较](user-guide.md)

SQLite、PostgreSQL 和 MySQL／MariaDB 的多表结构比较可组合表名、差异类别和差异名称筛选并批选。批选默认跳过目标独有差异，预览纳入筛选范围外保留的勾选。M02 继续为部分覆盖。[结构比较与同步](user-guide.md)

跨库结构比较可在多表预览中直接确认所选变更。整批复核通过后，PostgreSQL 在一个事务内执行并回读，MySQL／MariaDB 保留已核验表并在首个未确认结果处停止。任务中心保留原批次及逐表回执。M02 继续为部分覆盖。[跨库多表结构同步](user-guide.md)

MySQL／MariaDB → PostgreSQL 结构比较可在同一清单补建缺表并同步已有表。按显式配对和字段映射重绑外键，核对待补建父表的勾选，支持集中预览、另存 SQL 及在同一目标事务内执行和回读。M02 继续为部分覆盖。[跨库补建缺表及同步](user-guide.md)

PostgreSQL → MySQL／MariaDB 同一清单可比较、预览并另存缺表补建及已有表同步 SQL。直接执行时先核验并原子发布所选空 InnoDB 表，再锁表复核并逐表变更已有表。可绑定异名的新表和已有父表，后续变更失败时保留已发布和已核验的逐表结果。M02 继续为部分覆盖。[向 InnoDB 补建缺表及同步](user-guide.md)

跨库按键核对可独立筛选两端，并跨页、跨表勾选差异后预览新增、更新和删除。PostgreSQL 与 MySQL／MariaDB 双向使用核对快照的来源值和目标原生唯一键。预览和执行均检查筛选范围外的同键冲突。删除需要输入目标库名称，并拦截可能级联改动的入向外键。写入前复核目标身份和筛选范围原值，提交前回读目标范围，越界写入整批回滚。核对后可交换方向重读，沿用表和字段配对、核对键及两侧筛选，并按新结果确认同步目标。M03 继续为部分覆盖。[跨库数据比较与同步](user-guide.md)

筛选后的跨库差异可同步到超出核对预算的大表。MySQL／MariaDB 目标使用本批选中键读取和验证写入记录，两种来源均可在数据库端缩小待删键候选，再按转换后的精确值复核。差异明细可按当前表和类别跨页补选，沿用每批 100 条和 1 MiB 的同步预算。可集中审阅所有勾选记录，按目标库确认删除，并在提交后沿原方向及筛选核对剩余差异。M03 继续为部分覆盖。[跨库数据比较与同步](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 的多表核对支持按表配对名、差异类别和匹配键跨表勾选与取消。批选共用同步预算，待删除差异单独勾选，预览和确认沿用原目标校验。M03 继续为部分覆盖。[跨库数据比较与同步](user-guide.md)

MySQL／MariaDB 到 PostgreSQL 的批量传输支持逐表替换整表或按条件替换目标记录。预览列出预计删除数，输入目标库名称确认后复核来源与目标记录，在一个目标事务内按外键顺序删除和写入，并检查写入记录符合所选范围。替换范围可随跨库方案保存。[跨库数据传输](user-guide.md)

PostgreSQL 到 MySQL／MariaDB 的已有 InnoDB 表传输也支持整表和按目标条件替换。在外键检查启用的目标事务内锁定并复核旧记录，回读替换范围后再提交。预览会拦截无法完整核对的入向外键及会级联改写其它记录的删除动作。[跨库数据传输](user-guide.md)

MySQL 或 MariaDB 到 PostgreSQL 的批次可逐表新建结构、建表并复制数据或追加到已有表。预览展示字段及约束转换、目标外键配对和实际建表语句。目标表、索引、外键及记录同批验证，在一个事务内提交或回滚。M01 继续为部分覆盖。[跨引擎新建 PostgreSQL 表](user-guide.md)

PostgreSQL 到 MySQL 或 MariaDB 的批次可混合复制到缺表及已有表，可按显式映射绑定目标父键。混合批次先原子发布空的新 InnoDB 表，再在同一事务中按外键顺序写入各表、回读并提交记录。数据回滚时回执保留已发布的表结构。纯新建批次仍在中间表核对记录后再发布正式名称。M01 继续为部分覆盖。[跨引擎数据传输](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 双向同名批量配对可一次加入已有表和缺表，缺表可仅建结构或同时复制数据。反向配对以所选目标 schema 为范围。添加前复核待建名称的占用状态。M01 和 M02 继续为部分覆盖。[跨引擎批量配对](user-guide.md)

PostgreSQL 与 MySQL／MariaDB 双向新建子表可单独引用目标库已有父表。外键沿用显式配对的异名表和键列，传输前复核父表目录，现有父表记录保持原样。M01 继续为部分覆盖。[跨引擎引用已有父表](user-guide.md)

跨引擎传输可从待建表递归补选外键父表。缺失父表继承子表的结构或数据复制方式，已有同名父表加入仅引用配对，手工配置的异名映射继续优先使用。M01 和 M02 继续为部分覆盖。[跨引擎补选外键父表](user-guide.md)

「数据库工具 → 传输暂存记录」统一选择 PostgreSQL、SQLite、MySQL 和 MariaDB 目标。MySQL 和 MariaDB 选择已有 InnoDB 表后进入锁定目标的字段映射流程。M04 继续为部分覆盖。[跨库记录传输](development/query-network-record-transfer-20261106.md)

跨引擎暂存记录可新建 PostgreSQL 表。确认后在同一事务创建、写入并核对，支持精确数字、二进制及 SQLite 混合存储类型。M01 继续为部分覆盖。[从暂存记录新建 PostgreSQL 表](development/postgres-record-transfer-20261106.md#从暂存记录新建-postgresql-表)

跨引擎暂存记录可直接新建 SQLite 表。按本批值推断字段类型，在同一事务内创建、写入并回读，核对原值和原生存储类型。M01 继续为部分覆盖。[从暂存记录新建 SQLite 表](development/postgres-sqlite-record-transfer-20261106.md#从暂存记录新建-sqlite-表)

PostgreSQL 同库整表复制可选保留行级安全策略和强制状态。复制受保护表的数据须选中策略并由当前账号读取全表。提交前核对策略角色及同库对象依赖。M01 继续为部分覆盖。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

PostgreSQL 同库整表复制可选保留普通触发器的原函数绑定、参数、条件、模式和备注。数据模式先写入历史记录，再安装触发器。M01 继续为部分覆盖。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

PostgreSQL 同库整表复制可选保留普通外键。自引用绑定到副本，其他外键保留原父表，支持延迟约束和未验证状态。M01 继续为部分覆盖。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

PostgreSQL 同库整表复制支持执行中取消。等待来源锁或写入副本时请求取消，会等待服务器确认目标事务回滚。M01 继续为部分覆盖。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

PostgreSQL 同库整表复制支持为传统 `serial` 字段重建独立序列。普通默认值和序列备注随副本复制，数据模式按副本的实际值继续取号。M01 继续为部分覆盖。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

PostgreSQL 结构同步支持同类型的传统自增列与标识列互转。应用保留现有记录，并用目标数据和原序列分配边界计算新序列的首个编号。M02 继续为部分覆盖。[同步标识列](development/postgres-structure-compare-20261202.md#同步标识列)

PostgreSQL 结构同步支持补建 `serial` 字段、为同类型普通整数列设置自增默认值，以及原位同步已绑定的自增序列参数。原位同步保留目标绑定和已分配的编号。M02 继续为部分覆盖。[同步自增字段](development/postgres-structure-compare-20261202.md#同步自增字段)

PostgreSQL 结构同步支持为已有表补建枚举和枚举数组字段，并可同批同步引用这些字段的检查约束和部分索引。已有兼容枚举字段可同步默认值，已有表、待建表和普通视图可在同批引用同一个新枚举。M02 继续为部分覆盖。[补建枚举字段](development/postgres-structure-compare-20261202.md#补建枚举字段)

PostgreSQL 新建表传输和结构同步补建支持枚举及枚举数组，同批共享类型只创建一次。写入已有表支持兼容枚举和满足要求的枚举匹配键。真实数据库验证了成员顺序、数组原值、旧预览失效及后续视图失败时的回滚。M01 和 M02 继续为部分覆盖。[迁移枚举与枚举数组](development/postgres-table-transfer-20261202.md#迁移枚举与枚举数组)

PostgreSQL 新建表传输和结构同步补建可迁移行级安全策略、启用和强制状态。实库验证了同名目标角色绑定、来源读取范围拦截、保留原值并继续分配编号，以及提交后的租户权限。M01 和 M02 继续为部分覆盖。[随表迁移行级安全策略](development/postgres-table-transfer-20261202.md#随表迁移行级安全策略)

PostgreSQL 新建表传输和结构同步补建支持一同创建普通触发器。应用复核目标已有同名函数的定义，在历史数据写完后才安装触发器。原生实库验证了历史原值保留、后续写入触发，以及预览后函数变化时拦截。M01 和 M02 继续为部分覆盖。[随表迁移触发器](development/postgres-table-transfer-20261202.md#随表迁移触发器)

PostgreSQL 批量数据传输支持在同一目标事务新建表、迁移数据并创建普通视图。同批底表和父视图的改名或 schema 变化会更新引用。原生实库验证了方案恢复、依赖回读和最后一个视图失败时整批回滚。M01 继续为部分覆盖。[随表迁移视图](development/postgres-table-transfer-20261202.md#随表迁移视图)

PostgreSQL 单表与批量数据传输可把本次未复制的外键父表配对到目标库的已有表。原生实库验证了列级引用权限、方案复用、同名父表替换后旧预览失效，以及外键验证失败时整批回滚。M01 继续为部分覆盖。[配对已有外键父表](development/postgres-table-transfer-20261202.md#配对已有外键父表)

PostgreSQL 结构比较支持普通整数列与标识列互转、补建缺失标识列，以及同步现有标识列的生成模式和序列参数。原生实库核对了原编号保留、后续编号分配、预览后编号被占用时拒绝提交，以及移除时检查序列依赖。M02 继续为部分覆盖。[标识列同步实测](development/postgres-structure-compare-20261202.md#同步标识列)

工作区「数据库工具」可直接选择暂存记录的 PostgreSQL 或 SQLite 目标，并打开该表的字段映射。双向跨页记录在原生窗口验证了选表、取消后重开、确认前无写入及独立读回。M04 继续为部分覆盖。[选表传输实测](development/postgres-record-transfer-20261106.md#从数据库工具选择目标)

PostgreSQL 结构比较支持同步行级策略，并可独立同步启用与所有者强制状态。已有策略可原位更新或按 PostgreSQL 的要求重建。双实例专项验证了不同 OID 的同名角色绑定、同批补列及提交后实际读写权限。M02 继续为部分覆盖。[行级策略同步实测](development/postgres-structure-compare-20261202.md#同步行级安全策略)

PostgreSQL 结构比较支持同步普通触发器。可在目标表新增、替换及移除触发器，或同步触发模式和备注。双实例原生专项已验证函数定义复核、同批补建引用字段及提交后的实际触发行为。M02 继续为部分覆盖。[触发器同步实测](development/postgres-structure-compare-20261202.md#同步普通触发器)

工作区「数据库工具」可直接将暂存记录追加到已有 MySQL 或 MariaDB InnoDB 表。窗口内选择目标连接、数据库和表，再完成字段映射、预览与确认。PostgreSQL 和 SQLite 的跨页收集分别写入 MySQL、MariaDB 的四组原生实库验收通过。M04 继续为部分覆盖。[实库验证](development/query-network-record-transfer-20261106.md#验收)

PostgreSQL、MySQL、MariaDB 和 SQLite 表页的跨页勾选记录向已有 PostgreSQL 表追加已通过原生窗口与实库回归。四种来源均验证手动字段映射、预览后按页序追加和唯一键冲突整批回滚。PostgreSQL 映射窗口显示准确的来源引擎。M04 继续为部分覆盖。[实库验证](development/postgres-record-transfer-20261106.md#验证记录)

四种数据库的表页可将跨页收集的勾选记录暂存到现有跨库传输入口，保留各页的可见列和原值。SQLite 普通表同时保留逐格存储类型。PostgreSQL、MySQL 和 MariaDB 到 SQLite 已通过跨页暂存、预览、提交和独立读回复验。M04 继续为部分覆盖。[实库验证](development/network-checked-export-20261108.md#验证)

MySQL 和 MariaDB 表页支持将已收集的跨页勾选记录复制到已有 MySQL 或 MariaDB InnoDB 表，保留各页的可见字段、页序和原值。MySQL 8.4.11 与 MariaDB 11.4.13 的同引擎跨库及跨引擎双向追加均已通过实库回归，覆盖权限不足拒绝预览和冲突整批回滚。M04 继续为部分覆盖。[实库验证](development/table-row-transfer-20261031.md#验证)

2026-12-05 源码增量。SQLite 普通表页勾选记录可保留可见列和逐格存储类，暂存后沿现有字段映射及新增草稿链路复制到 PostgreSQL、MySQL 或 MariaDB 目标表。M04 继续为部分覆盖。[SQLite 到 PostgreSQL 的记录复制](development/sqlite-postgres-record-transfer-20261106.md)

2026-12-04 源码增量。MySQL／MariaDB 表页勾选快照可暂存为带协议类型的跨库记录来源，沿现有字段映射和草稿链路写入 PostgreSQL、SQLite 或网络表目标。M04 继续为部分覆盖。[MySQL／MariaDB 到 SQLite 的记录复制](development/mysql-sqlite-record-transfer-20261106.md)

2026-12-04 源码增量。PostgreSQL 表页勾选快照可沿 SQLite 既有逐格存储类型、亲和性校验和新增草稿链路复制到可写 SQLite 表。M04 继续为部分覆盖。[PostgreSQL 到 SQLite 的记录复制](development/postgres-sqlite-record-transfer-20261106.md)

2026-12-04 源码增量。PostgreSQL 表页勾选记录可沿现有 typed 快照、字段映射、完整预检和事务追加链路写入 MySQL／MariaDB InnoDB 目标表。来源页使用已冻结的当前页和可见字段，提交成功后才消费暂存。M04 继续为部分覆盖。[查询结果复制到 MySQL／MariaDB](development/query-network-record-transfer-20261106.md)

2026-12-04 源码增量。MySQL 8.4.11 的表结构及数据复制支持已核验的数值 VIRTUAL／STORED 生成列，数据阶段只传普通可写列并由目标按复制后的输入重新计算。MariaDB 及复杂生成依赖继续保持只读。M01 继续为部分覆盖。[MySQL 跨库整表复制](development/mysql-cross-database-table-copy-20261106.md)

2026-12-04 源码增量。MySQL 和 MariaDB 查询结果可沿现有暂存、目标结构核对、预览和事务追加链路写入 MySQL／MariaDB InnoDB 表。浮点结果中的负零、无穷大和 NaN 仍只允许映射到明确的字符型目标。M04 继续为部分覆盖。[查询结果复制到 MySQL／MariaDB](development/query-network-record-transfer-20261106.md)

2026-12-04 源码增量。SQLite 单表和多表结构比较新增主键范围，支持行内或表级声明、复合字段顺序、排序规则、冲突策略、自增及约束名称的新增、替换和删除。来源字段按目标名称映射，沿表重建预览和同一目标事务执行，无法完整解析的声明只读展示。M02 继续为部分覆盖。[SQLite 主键比较同步](development/sqlite-indexes-20261101.md#sqlite-主键比较同步)

2026-12-04 源码增量。SQLite 单表和多表结构比较新增外键范围，按声明序号配对并支持新增、替换和删除，保留复合字段、父表、父字段、删除／更新动作及延迟策略。自引用按目标表绑定，含 MATCH 或旧 ON INSERT 的复杂声明保留为只读差异，沿表重建预览和同一目标事务执行。M02 继续为部分覆盖。[SQLite 外键比较同步](development/sqlite-indexes-20261101.md#sqlite-外键比较同步)

2026-12-04 源码增量。SQLite 多表结构比较的外键同步会沿已确认的表配对映射异名父表，提交前复核目标父表、父字段和外键定义。M02 继续为部分覆盖。[SQLite 外键比较同步](development/sqlite-indexes-20261101.md#sqlite-外键比较同步)

2026-12-04 源码增量。SQLite 单表结构比较的外键同步可为来源中不存在于目标的父表选择目标父表，再沿统一重建预览提交。M02 继续为部分覆盖。[SQLite 外键比较同步](development/sqlite-indexes-20261101.md#sqlite-外键比较同步)

2026-12-04 源码增量。SQLite 单表和多表结构比较新增 UNIQUE 约束范围，支持具名按名称配对、匿名按声明序号配对、行内或表级字段集合、排序规则、冲突策略，以及新增、替换和删除。沿现有表重建预览、目标原声明绑定和整批回滚链路执行。M02 继续为部分覆盖。[SQLite UNIQUE 约束比较同步](development/sqlite-indexes-20261101.md#sqlite-unique-约束比较同步)

2026-12-04 源码增量。SQLite 单表和多表结构比较新增 CHECK 约束范围，支持具名按名称配对、匿名按声明序号配对，以及新增、替换和删除。沿现有表重建预览、原声明绑定和整批回滚链路执行，复杂旧冲突子句保留为只读差异。M02 继续为部分覆盖。[SQLite CHECK 约束比较同步](development/sqlite-indexes-20261101.md#sqlite-check-约束比较同步)

2026-12-04 源码增量。SQLite 结构比较支持把来源同名普通列转换为目标普通定义，完整同步声明类型、可空性、默认值和排序规则，并保留目标原生成值，后续写入不再自动重算。M02 继续为部分覆盖。[来源普通列转换目标生成列](development/sqlite-indexes-20261101.md#来源普通列转换目标生成列)

2026-12-03 源码增量。SQLite 单表和多表结构比较可补建目标缺失的虚拟和存储生成列，并和普通字段变更及所选索引在同一个事务内提交。SQLite 按目标记录计算生成值，公式依赖缺失或存量数据违反生成列约束时整批回滚。M02 继续为部分覆盖。[补建目标缺失的生成列](development/sqlite-indexes-20261101.md#补建目标缺失的生成列)

2026-12-03 源码增量。SQLite 单表和多表结构比较可同步已有生成列的公式、虚拟／存储方式、声明类型、非空约束及受支持排序规则。重建首次核对跳过该列的旧计算值，候选和验证表仍完整核对，目标存量按新公式重算，失败时整批回滚。M02 继续为部分覆盖。[修改已有生成列](development/sqlite-indexes-20261101.md#修改已有生成列)

2026-12-04 源码增量。SQLite 结构比较可把来源已有生成列转换到目标同名普通列，按来源公式重新计算目标存量并保留原子重建和逐值核对。旧普通值不写入新生成列，转换失败时整批回滚。M02 继续为部分覆盖。[来源生成列转换目标普通列](development/sqlite-indexes-20261101.md#来源生成列转换目标普通列)

2026-12-03 源码增量。SQLite 单表和多表结构比较可在同一事务重建字段并删除选中的目标多余普通字段，也可联合索引、触发器及空表补建。含删列的计划要求输入删除确认，提交前核对行数、视图输出和最终依赖。M02 继续为部分覆盖。[多表同步普通字段](development/sqlite-indexes-20261101.md#多表同步普通字段)

2026-12-03 源码增量。SQLite 多表结构比较可在同一次预览和目标事务内重建已有表字段、变更显式索引及触发器，并补建选中的空表。新子表可引用本批为已有表建立的父键。来源目录变化或最终父键核验失败时整批回滚。M02 继续为部分覆盖。[同批补建和同步已有表](development/sqlite-indexes-20261101.md#同批补建和同步已有表)

2026-12-03 源码增量。SQLite 多表结构比较可在同一事务内重建字段，并同步所选显式索引及触发器。新触发器可监听本批新增字段。提交前编译最终触发器事件，正文依赖缺失时原数据及结构一起恢复。M02 继续为部分覆盖。[联合结构同步](development/sqlite-indexes-20261101.md#联合同步字段索引和触发器)

2026-12-03 源码增量。SQLite 多表结构比较可在一个事务内重建字段并新增、替换、删除或跨表迁移所选显式索引。索引可依赖本批新增字段。提交前核对索引归属和最终外键，唯一键冲突时整批回滚。M02 继续为部分覆盖。[同步字段与显式索引](development/sqlite-indexes-20261101.md#同步字段与显式索引)

2026-12-03 源码增量。SQLite 多表结构比较可在一个目标事务内同步普通字段的新增、类型、默认值及可空性。批次需要重建时，写入前核对全部原目录，逐表证明存量数据无损，任一表失败时整批回滚。M02 继续为部分覆盖。[多表同步普通字段](development/sqlite-indexes-20261101.md#多表同步普通字段)

2026-12-03 源码增量。SQLite 单表字段比较可同批新增普通字段并同步已有字段的类型、默认值和可空性。新增字段可用时钟默认值填充已有记录，遇到有损转换或约束失败整批回滚。M02 继续为部分覆盖。[比较与同步字段](development/sqlite-indexes-20261101.md#比较与同步字段)

2026-12-03 源码增量。SQLite 同批数据传输可沿多级外键关系复用上一层的目标键。当明细的业务唯一键含转换后的订单 ID，下一层记录可按复合业务键找到正确的目标明细。M01 继续为部分覆盖。[用已有父记录转换子表外键](development/sqlite-cross-file-table-copy-20261106.md#用已有父记录转换子表外键)

2026-12-03 源码增量。SQLite 向已有表传输时，可在同批写入父表和子表，子表按业务键引用已存在或本批生成的目标父键。父记录缺失、来源身份折叠或子表匹配范围变化时整批回滚。M01 继续为部分覆盖。[用已有父记录转换子表外键](development/sqlite-cross-file-table-copy-20261106.md#用已有父记录转换子表外键)

2026-12-03 源码增量。SQLite 向已有表传输可按目标父表业务唯一键转换子表外键，支持复合来源外键、异名业务字段和方案复用。确认时复核父键匹配，缺父记录、身份折叠或配对变化时阻止写入。M01 继续为部分覆盖。[用已有父记录转换子表外键](development/sqlite-cross-file-table-copy-20261106.md#用已有父记录转换子表外键)

2026-12-03 源码增量。SQLite 批量数据传输可逐表按目标条件替换记录，来源与目标可独立筛选，且可在同一批次使用整表替换。确认时复核实际删除范围，新增越界或外键级联修改范围外记录时整批回滚。M01 继续为部分覆盖。[按条件替换目标记录](development/sqlite-cross-file-table-copy-20261106.md#按条件替换目标记录)

2026-12-03 源码增量。SQLite 数据传输的合并、仅更新和仅补入可逐表采用业务唯一键。支持复合索引的排序规则、异名字段映射和方案复用，更新保留目标主键，确认前复核来源值、匹配范围与目标原值。M01 继续为部分覆盖。[使用业务唯一键匹配](development/sqlite-cross-file-table-copy-20261106.md#使用业务唯一键匹配)

2026-12-03 源码增量。SQLite 批量数据传输可按主键仅更新已有记录或仅补入缺失记录，支持复合主键、字段映射、来源筛选和方案复用。提交前按记录复核匹配范围，范围变化时整批回滚。M01 继续为部分覆盖。[按主键单向传输](development/sqlite-cross-file-table-copy-20261106.md#按主键仅更新已有记录或补入缺失记录)

2026-12-03 源码增量。SQLite 批量视图同步可在同一事务补建缺失视图和替换已有视图。全部定义就位后恢复目标原有附属触发器，逐一核对所选视图的依赖、输出列和触发器编译结果。M02 继续为部分覆盖。[比较与同步视图](development/sqlite-indexes-20261101.md#比较与同步视图)

2026-12-03 源码增量。SQLite 视图比较可向同一目标库批量补建相互依赖的同名视图。提交前逐个核对依赖与输出列，一处失败整批回滚。M02 继续为部分覆盖。[比较与同步视图](development/sqlite-indexes-20261101.md#比较与同步视图)

2026-12-03 源码增量。SQLite 多表结构比较可在同一个目标事务内补建缺表并同步已选的普通字段、显式索引或触发器差异。新子表可引用同批创建的父表唯一键，目标约束或依赖校验失败时整批回滚。M02 继续为部分覆盖。[同批补建和同步已有表](development/sqlite-indexes-20261101.md#同批补建和同步已有表)

2026-12-03 源码增量。SQLite 多表结构比较可为缺表指定新的目标名称，同批父子表的外键以及显式索引和触发器绑定到对应的新表。比较方案可保存新表名，补建完成后目录按实际名称配对。M02 继续为部分覆盖。[多表结构比较与批量补建](development/sqlite-indexes-20261101.md#多表结构比较与批量补建)

2026-12-03 源码增量。SQLite 多表比较可在同一事务内同步任意两类或三类已选字段、显式索引及普通表触发器。旧触发器在字段变更前移除，新触发器在最终目录上安装并编译。任一变更失败时整批回滚。M02 继续为部分覆盖。[联合结构同步](development/sqlite-indexes-20261101.md#联合同步字段索引和触发器)

2026-12-03 源码增量。SQLite 多表比较可在一个事务同步所选普通字段和显式索引。先删所选旧索引，再改字段，最后创建含新字段的索引。提交前核对列、索引归属和外键，任一步失败时整批回滚。M02 继续为部分覆盖。[同步字段与显式索引](development/sqlite-indexes-20261101.md#同步字段与显式索引)

2026-12-03 源码增量。SQLite 单表及多表结构比较可删除选中的目标独有普通字段。执行前确认删除范围，提交前核对视图输出、触发器编译、外键及非目标定义。删除预览可保存为 SQL 审阅稿。M02 继续为部分覆盖。[删除仅目标存在的字段](development/sqlite-indexes-20261101.md#删除仅目标存在的字段)

2026-12-03 源码增量。SQLite 批量数据传输可在一个事务内替换已有表记录。预览逐表显示删除量及写入量，确认时复核来源选中值和完整目标原记录。关联副作用、写入值或约束校验失败时整批回滚。M01 继续为部分覆盖。[替换现有表数据](development/sqlite-cross-file-table-copy-20261106.md#替换现有表数据)

2026-12-03 源码增量。SQLite 多表结构比较可批量新增、替换或删除普通表触发器。一次事务核对归属、定义和目标事件编译。失败时整批回滚，预览可另存 SQL。M02 继续为部分覆盖。[多表同步触发器](development/sqlite-indexes-20261101.md#多表同步触发器)

2026-12-03 源码增量。SQLite 单表、多表和视图的结构同步预览可另存 UTF-8 SQL，普通预览保留语句及事务顺序，重建生成注释审阅稿。保存时复核原预览和目的地。M02 继续为部分覆盖。[另存同步 SQL](development/sqlite-indexes-20261101.md#另存同步-sql)

2026-12-03 源码增量。SQLite 多表结构比较可逐表选取普通字段新增或可空性差异，在同一个目标事务应用。提交前核对实际字段、未选目录及外键，已有记录违反新约束时整批回滚。M02 继续为部分覆盖。[多表同步普通字段](development/sqlite-indexes-20261101.md#多表同步普通字段)

2026-12-03 源码增量。SQLite 多表结构比较可保存并载入两端连接、已选配对、待补建表及未选父表映射。载入重新核对连接及目录，成功后重新比较或预览。M02 继续为部分覆盖。[保存和复用多表结构比较方案](development/sqlite-indexes-20261101.md#保存和复用多表结构比较方案)

2026-12-03 源码增量。SQLite 多表结构比较可逐表勾选显式索引差异，在一个目标事务中新增、重建、删除或跨表迁移索引。预览和提交核对目标目录、未选定义及外键。M02 继续为部分覆盖。[多表同步显式索引](development/sqlite-indexes-20261101.md#多表同步显式索引)

2026-12-03 源码增量。SQLite 多表比较补建缺表时，可把外键绑定到已配对的同名或异名目标父表。预览及执行核对父键、亲和性与排序规则，补建后由 SQLite 编译并检查实际外键。M02 继续为部分覆盖。[多表结构比较与批量补建](development/sqlite-indexes-20261101.md#多表结构比较与批量补建)

2026-12-03 源码增量。SQLite 多表结构比较支持同名自动配对、异名手动配对和字段、索引、触发器差异汇总。可从配对进入单表同步，也可跨文件在一个事务补建选中的缺表及显式索引。M02 继续为部分覆盖。[多表结构比较与批量补建](development/sqlite-indexes-20261101.md#多表结构比较与批量补建)

2026-12-03 源码增量。SQLite 批量数据传输可保存和复用本机方案，保留连接、方式、表顺序、配对、字段映射和类型筛选。载入核对两端绑定和目录，须重新预览后确认。M01 继续为部分覆盖。[保存和复用传输方案](development/sqlite-cross-file-table-copy-20261106.md#保存和复用传输方案)

2026-12-03 源码增量。SQLite 批量数据传输可逐表按来源字段和存储类型筛选记录，支持建表复制、追加及主键合并。预览显示筛选行数，变更范围后重新确认，合并仅匹配筛选命中的主键。M01 继续为部分覆盖。[筛选来源记录](development/sqlite-cross-file-table-copy-20261106.md#筛选来源记录)

2026-12-03 源码增量。SQLite 数据传输可按目标单列或复合主键批量更新已有记录、插入缺失记录。匹配沿用目标主键排序规则，核对原生写入值与外键后整批提交。M01 继续为部分覆盖。[按主键合并](development/sqlite-cross-file-table-copy-20261106.md#按主键合并)

2026-12-03 源码增量。SQLite 数据传输可向另外一个文件的已有普通表批量追加记录，支持手动匹配异名字段。整批核对原生写入值及外键后提交。M01 继续为部分覆盖。[追加到已有表](development/sqlite-cross-file-table-copy-20261106.md#追加到已有表)

2026-12-03 源码增量。SQLite 结构比较增加视图定义及输出列对照，支持补建、替换及删除选定视图。替换回读准确输出列，并保留、编译目标附属触发器。M02 继续为部分覆盖。[比较与同步视图](development/sqlite-indexes-20261101.md#比较与同步视图)

2026-12-03 源码增量。SQLite 结构比较可同步选定普通表触发器，支持新增、替换及删除。预览绑定目标表，提交前核对归属、定义及目标事件编译结果。M02 继续为部分覆盖。[比较与同步触发器](development/sqlite-indexes-20261101.md#比较与同步触发器)

2026-12-03 源码增量。SQLite 结构比较支持同步同名普通字段的声明类型、默认值和可空性。类型或默认值变更会重建目标表，核对目标依赖与存量数据后才提交。M02 继续为部分覆盖。[比较与同步字段](development/sqlite-indexes-20261101.md#比较与同步字段)

2026-12-02 源码增量。SQLite 结构比较支持补建目标缺失的普通字段，并可同步同名字段的可空性。逐字段预览，选定变更在一个目标事务提交。M02 继续为部分覆盖。[比较与同步字段](development/sqlite-indexes-20261101.md#比较与同步字段)

2026-12-02 源码增量。SQLite 支持同文件或跨文件对照两张普通表的建表与触发器定义。可选择显式索引新增、重建和删除，在一个目标事务中执行。M02 继续为部分覆盖。[SQLite 结构比较与同步](development/sqlite-indexes-20261101.md#比较两张-sqlite-表)

2026-12-02 源码增量。SQLite 可向另一文件批量新建 2–16 张普通表，可逐表改名并选择仅结构或同时复制数据。同批外键随目标表名重绑，全部写入通过一个目标事务提交。M01 继续为部分覆盖。[SQLite 批量数据传输](development/sqlite-cross-file-table-copy-20261106.md#批量传输)

2026-12-02 源码增量。MySQL 和 MariaDB 可将单表同步计划或已按父键依赖排序的批量计划另存为 UTF-8 SQL。脚本保存完整 ALTER 和目标会话设置，可用于审阅或在目标实例执行。M02 继续为部分覆盖。[另存同步 SQL](development/schema-compare-connected-preview.md#另存同步-sql)

2026-12-02 源码增量。PostgreSQL 结构同步预览可按原顺序另存为 UTF-8 SQL，覆盖单表、混合批次、单视图和批量补建视图。脚本先核对目标数据库名，再在一个事务内执行。M02 继续为部分覆盖。[另存同步 SQL](development/postgres-structure-compare-20261202.md#另存同步-sql)

2026-12-02 源码增量。PostgreSQL 批量结构同步中的普通视图可按显式配对引用异名或跨 schema 的目标表与视图。预览列出配对，提交前核对编译后的查询和实际依赖。M02 继续为部分覆盖。[同批同步表和普通视图](development/postgres-structure-compare-20261202.md#同批同步表和普通视图)

2026-12-02 源码增量。PostgreSQL 批量结构同步可把普通视图创建和已有视图变更与表结构合并提交。先完成表结构，再按依赖顺序处理视图并核对实际引用。M02 继续为部分覆盖。[同批同步表和普通视图](development/postgres-structure-compare-20261202.md#同批同步表和普通视图)

PostgreSQL 批量结构同步可在同一个目标事务内应用已有表的差异、为缺表复制筛选后的数据，并安装两类表相互依赖的外键。结构比较方案可复用待补建的表名和筛选。M01、M02 继续为部分覆盖。[同批补建和同步已有表](development/postgres-structure-compare-20261202.md#同批补建和同步已有表)

2026-12-02 源码增量。PostgreSQL 多表结构比较可一次补建多张缺表，外键可同时引用同批新表及已配对的目标父表。成功后把新表加入现有目录并自动配对。M02 继续为部分覆盖。[批量补建目标缺表](development/postgres-structure-compare-20261202.md#批量补建目标缺表)

2026-12-02 源码增量。PostgreSQL 数据传输可批量写入已有表，支持追加、按键合并、更新、补入及替换。可逐表配对、设置映射及筛选并调整执行顺序。整批共用来源快照和目标事务。M01 继续为部分覆盖。[批量写入已有表](development/postgres-table-transfer-20261202.md#批量写入已有表)

2026-12-02 源码增量。PostgreSQL 普通视图可按依赖顺序批量补建，为每个视图指定目标 schema 和名称。全批在一个事务提交，改名后回读实际绑定。M02 继续为部分覆盖。[批量补建普通视图](development/postgres-structure-compare-20261202.md#批量补建普通视图)

2026-12-02 源码增量。PostgreSQL 结构比较可对照普通视图，并按所选项同步定义、备注或选项，也可补建目标视图。预览核对目标依赖，提交前回读视图。M02 继续为部分覆盖。[普通视图比较与同步](development/postgres-structure-compare-20261202.md#普通视图比较与同步)

2026-12-02 源码增量。PostgreSQL 批量新建传输可保存和复用逐表目标与筛选。载入核对两端目录，换目标后保留表清单并重新确认。M01 继续为部分覆盖。[保存和复用批量传输方案](development/postgres-table-transfer-20261202.md#保存和复用批量传输方案)

2026-12-02 源码增量。PostgreSQL 数据传输可批量新建目标表，逐表选择目标 schema、表名及来源筛选。全批在一个目标事务内提交，同批外键可按新表名重新绑定。M01 继续为部分覆盖。[批量新建目标表](development/postgres-table-transfer-20261202.md#批量新建目标表)

2026-12-02 源码增量。PostgreSQL 多表结构比较可保存和复用源库、目标库及表配对，也可交换比较方向。载入时核对两端目录，换向和成功载入后重新比较。M02 继续为部分覆盖。[结构比较方案和换向](development/postgres-structure-compare-20261202.md#结构比较方案和换向)

2026-11-30 源码增量。「结构比较与同步」新增出向外键时交叉核对目标原生和逻辑目录，并在发送前复核名称、启用外键检查。支持明确选中的出向外键删除及执行后回读。跨平台安装及整库结构同步仍待做，M02 继续为部分覆盖。

2026-11-24 源码增量。「MySQL／MariaDB 数据传输」支持选定多表跨实例复制及仅结构模式。「结构比较与同步」增加受支持的 InnoDB 字段和索引变更执行。macOS 源码 Electron 分别在两套 MySQL 8.4.11 和两套 MariaDB 11.4.13 完成实际建表、精确值回读、同名拒绝、目标漂移拦截及同步结果回读。M01、M02 继续为部分覆盖。

2026-11-24 源码增量。执行计划对比可按当前查找、类型筛选和左右方向导出 UTF-8 JSON 差异报告，保留预览上限外的完整字段。macOS 源码 Electron 已读回 PostgreSQL 当前计划反向报告和 MySQL 8.4／MariaDB 11.4 双快照离线报告，SQLite 计划对比通过原生回归。Q07 继续为部分覆盖。

2026-11-24 源码增量。标签内执行计划基准可另存为快照，也可从同类快照载入供后续比较。载入取消、文件校验失败或标签归属变化时保留原基准。macOS 源码 Electron 已验证四种数据库的载入与比较，SQLite 另验当前计划改变后仍按字节另存旧基准。Q07 继续为部分覆盖。

2026-11-24 源码增量。执行计划可固定为本查询标签的内存基准，后续生成计划时可直接比较、替换或清除。估算与实测各保留一份，确认切换数据库或连接配置后清除。macOS 源码 Electron 已验证 SQLite 跨重跑和标签隔离，PostgreSQL 估算与实测分开固定，MySQL 8.4／MariaDB 11.4 当前估算计划的固定与对比。Q07 继续为部分覆盖。

2026-11-24 源码增量。执行计划对比支持按新增、移除、变化与一致筛选，并可交换比较方向。交换保留路径和搜索，将新增与移除反向显示。macOS 源码 Electron 已验证 SQLite 离线双快照与当前计划，以及 PostgreSQL、MySQL 和 MariaDB 的当前计划字段对照。Q07 继续为部分覆盖。

2026-11-24 源码增量。「查找结果集」可按当前筛选和排序复制跨页回执摘要为制表符文本。摘要只含来源、类型、序号、已记录耗时、行数和截断标记。macOS 源码 Electron 已读回 SQLite 的 44 条跨页记录、空结果和固定快照，以及 PostgreSQL 的执行状态与失败回执。Q02 继续为部分覆盖。

2026-11-24 源码增量。「查找结果集」可从成功回执直接定位编辑器中的原语句，保留当前网格。macOS 源码 Electron 已核验 SQLite 和 PostgreSQL 恢复仅显示结果的编辑区、SQLite 保留固定快照、PostgreSQL 精确选择重复 SQL，以及 MySQL 8.4／MariaDB 11.4 的 `CALL` 多结果定位。Q02 继续为部分覆盖。

2026-11-24 源码增量。「查找结果集」支持按表格结果、执行状态和执行错误筛选，并按回执记录的耗时降序排列。macOS 源码 Electron 已核验 SQLite 的 44 条回执跨页排序、空表格和固定快照，PostgreSQL 的执行状态筛选和错误原文定位，以及 MySQL 8.4／MariaDB 11.4 的 `CALL` 多结果分类。Q02 继续为部分覆盖。

2026-11-24 源码增量。「查找结果集」和「结果来源 SQL」可将已核验的完整原语句另存为 UTF-8 SQL。macOS 源码 Electron 已在四种数据库读回实际文件，SQLite 另验超长 SQL 和切换回执后拒绝迟到选择，PostgreSQL 另验失败回执保留参数模板。查询历史与原文件绑定保持。Q02、Q03 继续为部分覆盖。

2026-11-24 源码增量。「查找结果集」和「结果来源 SQL」可复制已核验的完整原语句。macOS 源码 Electron 验证四种数据库的单组结果、SQLite 超长回执和改稿失效，以及 PostgreSQL 失败回执保留参数模板。复制事件在测试页捕获，查询历史、实际会话和原网格保持。Q02、Q03 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查询工具菜单新增「执行当前语句并跳到下一条」。macOS 源码 Electron 已核对四种数据库的原生菜单、单语句执行、失败留在原位及末尾不回绕，MySQL／MariaDB 另验 `DELIMITER`。PostgreSQL 已额外验证执行期间移开并还原光标后不跳转，以及取消后保持光标。Q02 继续为部分覆盖。

2026-11-24 源码增量。SQLite 完整查询选择 JSON 后可勾选结果名称和列定义，将最多 200 条只读查询按顺序写入同一 `DBArk-query-results` 文件。默认仍为单查询对象数组。macOS 源码 Electron 验证方案恢复、UTF-16LE 文件读回、重名列和空结果，SQLite 子进程验证共享 WAL 快照和失败或取消时保留原目标。PostgreSQL 完整 JSON 及相关格式通过实库回归。Q05 继续为部分覆盖。

2026-11-24 源码增量。SQLite 完整查询可将最多 200 条只读查询按序导出为 CSV ZIP。清单保留 `NAME:`、列映射及计数，导出方案可保存编码和分隔符。macOS 源码 Electron 已验证原生菜单、三组结果、UTF-16LE、参数和原库字节，系统解包通过。真实 SQLite 子进程验证同一 WAL 快照、取消及后续查询失败时保留旧文件。普通 JSON 与 Excel 通过回归。Q05 继续为部分覆盖。

2026-11-24 源码增量。PostgreSQL 完整查询可导出 CSV ZIP，同一只读快照内最多 200 组结果按序写入独立 CSV，清单保留 `NAME:`、列映射及计数，导出方案可保存编码和分隔符。macOS 源码 Electron 在 PostgreSQL 18.6 已验证四组结果读回、系统解包、UTF-16LE、分号、精确值、共享快照及失败或取消时保留原文件。Q05、R01 继续为部分覆盖。

2026-11-24 源码增量。PostgreSQL 完整 JSON 导出支持 1 至 200 条查询，多条查询共用独立只读会话的同一可重复读快照。macOS 源码 Electron 已在 PostgreSQL 18.6 保存并读回，核对异构结果、空结果、语句名称、参数复用和并发提交隔离。后续语句触发只读错误、字符串模式改变或用户取消时保留原文件。单查询 JSON、CSV 和工作簿通过回归。Q05、R01 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB 和 PostgreSQL 的完整查询 JSON 将本次语句头的 `NAME:` 作为行结果的 `label`。MySQL 和 MariaDB 的 CSV ZIP 清单保留同一字段，ZIP 成员名继续按结果序号生成。macOS 源码 Electron 已通过保存和读回，核对名称、精确数值及 MySQL／MariaDB 的空结果和无名结果。SQLite 的工作簿导出通过回归。Q05 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的完整查询 Excel 工作簿沿用本次语句头的 `NAME:` 结果名称，按 Excel 规则清理及去重。macOS 源码 Electron 已在四种数据库保存并读回，核对工作表顺序、非法字符、大小写重名、空结果列标题和精确数值。Q05 继续为部分覆盖。[Navicat 结果命名语法](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html)

2026-11-24 源码增量。MySQL、MariaDB 和 PostgreSQL 查询页新增「实际分析当前语句」，可从原生菜单、查询操作或编辑器右键打开整句确认。macOS 源码 Electron 已验证部分选区、重复语句、取消零执行、确认仅执行命中语句和结果定位，MySQL／MariaDB 同验客户端分隔符。SQLite 原估算计划通过回归。Q02、Q07 继续为部分覆盖。

2026-11-24 源码增量。实际执行计划及离线快照新增「行数对照」，按实测减估算的绝对差降序排列，可筛选差异并返回节点。MySQL 与 PostgreSQL 对照输出行数，MariaDB 仅对照口径明确的过滤前枚举行数。macOS 源码 Electron 已在 MySQL 8.4、MariaDB 11.4 和 PostgreSQL 18 验证对照及节点跳转，MariaDB 新版 `r_index_rows` 口径由单测验证。Q07 继续为部分覆盖。[MariaDB 行数口径](https://mariadb.com/docs/server/reference/sql-statements/administrative-sql-statements/analyze-and-explain-statements/analyze-interpreting-rows-and-filtered-members)

2026-11-24 源码增量。实际执行计划与离线快照的节点详情可展开「节点原始数据」。MySQL 保留本节点的 TREE 行和指标续行，MariaDB 与 PostgreSQL 展示对应的 JSON 对象并保留精确数值文本。macOS 源码 Electron 已验证三种实库的命中节点展开，离线快照切换节点和零额外 IPC 由单测验证。Q07 继续为部分覆盖。

2026-11-24 源码增量。实际执行计划及离线实际计划快照支持按节点名称、指标名和精确显示值、原始路径查找。键盘可循环跳转，保留查找焦点，只展开命中的祖先。macOS 源码 Electron 已在 MySQL、MariaDB 和 PostgreSQL 独立实例复验，离线打开与查找无额外 IPC 已由单测验证。Q07 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB 和 PostgreSQL 的实际执行计划新增「定位计划原语句」。macOS 源码 Electron 已在三个独立实例核对重复语句、选区或光标、改稿及还原后失效，定位期间无新增查询历史。SQLite 原估算计划通过回归。Q07 继续为部分覆盖。

2026-11-24 源码增量。执行计划工具栏新增「复制计划输出」。JSON 和文本计划保留原文，SQLite 和 MySQL／MariaDB 的表格计划按返回列序复制带列名的 TSV，截断的回包不可复制。macOS 源码 Electron 已验证四种数据库的估算计划，单测覆盖离线实际分析和计划换代。Q07 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB 和 PostgreSQL 的估算计划新增「定位计划原语句」，按本次提交的 UTF-16 范围在原编辑器选中 SQL。MySQL／MariaDB 文本计划沿用原模型租约。macOS 源码 Electron 已在三个独立实例核对定位、改稿后拒绝和还原正文后的持续失效，SQLite 原计划流程通过回归。Q07 继续为部分覆盖。

2026-11-24 源码增量。四种关系型数据库查询页可从原生菜单或编辑器右键查看光标所在整句的执行计划。MySQL 和 MariaDB 沿实际会话模式解析 `DELIMITER`，手动文本计划复用原脚本和光标。macOS 源码 Electron 已在四种数据库验证原生菜单、含相邻语句的脚本、局部选区和执行历史，MySQL／MariaDB 另验改稿后获取原句文本计划。Q07 继续为部分覆盖。[Navicat 查询编辑说明](https://www.navicat.com/en/products/query-editing?product=navicat-premium)

2026-11-24 源码增量。矩形选区的右键菜单新增「另存选区为 PNG」，复用原图片生成器和选区导出窗口的保存流程。macOS 源码 Electron 已核对 SQLite 查询结果及表页草稿、MySQL／MariaDB／PostgreSQL 表页和零连接离线快照，确认图片可解码、选区变化后原目标不被替换。主进程回归覆盖保存位置的一次消费与主文档切换。D02、Q05 继续为部分覆盖。[Navicat 数据编辑器说明](https://www.navicat.com/en/products/data-editor-for-rdbms?product=navicat-premium)

2026-11-24 源码增量。矩形选区的右键菜单可直接打开 TXT 保存对话框，按可见列顺序写入 UTF-8 制表符文本和列名。macOS 源码 Electron 已核对 SQLite 查询结果和草稿、MySQL／MariaDB／PostgreSQL 表页及零连接离线快照，涵盖精确值、BLOB、NULL、空文本及选择目标期间原选区改变时拒绝写盘。D02、Q05 继续为部分覆盖。[Navicat 数据编辑器说明](https://www.navicat.com/en/products/data-editor-for-rdbms?product=navicat-premium)

2026-11-24 源码增量。「文件」和 SQL 编辑器右键菜单新增「另存 SQL 选区」，按单一连续选区原文导出独立 UTF-8 文件。macOS 源码 Electron 已在 MySQL、MariaDB、PostgreSQL 和 SQLite 离线草稿中核对反向跨行选区、文件字节、空选区与多选区门禁，以及选区改变或切换标签后的拒绝写入。Q03 继续为部分覆盖。

2026-11-24 源码增量。表页和查询结果可从单个数据格复制命中的整行，支持带列名的制表符文本，并保留应用内粘贴的类型信息。macOS 源码 Electron 已核对 SQLite 临时数据库及 Server-200 上的 MySQL、MariaDB 和 PostgreSQL 独立实例，包括多行勾选、重复列名、大整数、BLOB 和 NULL。D02 继续为部分覆盖。

2026-11-24 源码增量。「文件」和 SQL 编辑器右键菜单新增「另存当前语句」，按原脚本边界写入独立 UTF-8 文件。macOS 源码 Electron 已在 MySQL、MariaDB、PostgreSQL 和 SQLite 的离线草稿中核对两处菜单、文件字节、取消后重试，以及光标变化时拒绝写入。Q01 继续为部分覆盖。

2026-11-24 源码增量。可排序列的单格菜单可升序、降序或移除该列排序。macOS 源码 Electron 已核对 SQLite 可编辑与只读表页分页、离线快照精确整数顺序，以及 MySQL、MariaDB、PostgreSQL 查询结果的本地降序和恢复。D01 增加单格入口。

2026-11-24 源码增量。查询结果、固定结果和离线快照的单格菜单新增「行详情」，使用被点击的行及完整原字段。macOS 源码 Electron 已核对 MySQL、MariaDB 和 PostgreSQL 实库查询结果、SQLite 磁盘重开的固定结果，以及零连接离线快照排序后的命中行和焦点归还。D04 继续为部分覆盖。

2026-11-24 源码增量。记录导航可按已选摘要字段搜索，查询结果的行详情可直接打开本次结果导航。macOS 源码 Electron 已核对 SQLite 可编辑表单的输入保护、只读页跨组搜索，以及当前查询结果和重开的固定快照。D04 继续为部分覆盖。[Navicat 记录导航说明](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-24 源码增量。「导出选区」可保存带列名的 PNG。macOS 源码 Electron 已核对 SQLite 查询结果和表页草稿的实际图片、列名与数据顺序，并确认导出期间无新增数据库任务。D02、Q05 继续为部分覆盖。[Navicat 数据编辑器说明](https://www.navicat.com/en/products/data-editor-for-rdbms?product=navicat-for-oracle)

2026-11-24 源码增量。应用编辑菜单和 SQL 编辑器右键菜单新增「复制当前语句」。沿用各方言的语句边界，MySQL 和 MariaDB 保留必要的客户端分隔符。macOS 源码 Electron 已在 MySQL、MariaDB、PostgreSQL 和 SQLite 离线草稿中核对菜单、文本、确认及失效拒绝。Q01 继续为部分覆盖。

2026-11-24 源码增量。可编辑表页可一次还原矩形选区中的已改字段。macOS 源码 Electron 已核对 MySQL、MariaDB、PostgreSQL 和 SQLite 的两行选区还原、撤销、重做及选区外草稿保留。D02 继续为部分覆盖。

2026-11-24 源码增量。四种关系型数据库表页的单格菜单可还原当前字段的原值。macOS 源码 Electron 已核对 MySQL、MariaDB、PostgreSQL 和 SQLite 的单格还原、撤销及重做，同一行其他字段及其他行草稿保留，集中提交后回读核对了目标字段原值。D02 继续为部分覆盖。

2026-11-24 源码增量。四种关系型数据库的可写查询结果可直接对单格使用置 NULL、置空字符串及生成 UUID，复用原行回查和预览事务。macOS 源码 Electron 已核对四种数据库预览前后只有命中格写入 SQL NULL，并在 MySQL、MariaDB 和 PostgreSQL 验证空字符串及 UUID 预览和计算列的菜单门禁。D02 继续为部分覆盖。

2026-11-24 源码增量。四种关系型数据库的可编辑表页和可写查询结果可从网格菜单为矩形选区逐格生成 UUID v4。整组选区先核对字段类型及写入范围，沿用表页撤销和查询结果预览。macOS 源码 Electron 已验四种数据库表页的一步撤销，以及查询确认前后的数据库读回。D02 继续为部分覆盖。[Navicat 表格编辑说明](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可编辑网格可将矩形选区设为空字符串。沿用单格文本类型规则，表页整批暂存，可写查询结果先预览。macOS 源码 Electron 已验四种数据库的查询结果入口。MySQL、MariaDB 和 PostgreSQL 的预览标明空字符串，独立连接核对预览和取消期间记录不变，确认后仅目标字段写入空文本。D02 继续为部分覆盖。[Navicat 表格编辑说明](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-24 源码增量。四种关系型数据库的查询编辑器在原生「编辑 → 行操作」和右键菜单提供增减缩进，沿用当前缩进偏好、选区和撤销行为。Q01 继续为部分覆盖。[Navicat 编辑器快捷键](https://www.navicat.com/manual/online_manual/en/navicat_18/mac_manual/hot_keys.html)

2026-11-24 源码增量。四种关系型数据库的查询编辑器可通过原生菜单和右键按光标折叠或展开最近一层，也可折叠或展开全部块。沿用 SQL 语句范围及缩进回退。Q01 继续为部分覆盖。[Navicat 查询编辑说明](https://www.navicat.com/en/products/query-editing?product=navicat-premium)

2026-11-24 源码增量。四种关系型数据库查询页可从光标位置打开单条 SQL 的带引号复制预览，支持 JavaScript／TypeScript、Python 和 Java。Q01 继续为部分覆盖。[Navicat 查询编辑说明](https://www.navicat.com/en/products/query-editing?product=navicat-premium)

2026-11-24 源码增量。四种关系型数据库查询页可格式化光标所在语句，沿用原语句目录、当前排版偏好和全文词法校验，改动可一次撤销。Q01 继续为部分覆盖。

2026-11-24 源码增量。执行历史可对比原活动查询的完整草稿，确认后将核验过的历史正文恢复到同一编辑器，支持一次撤销。恢复前再次核对历史摘要和原模型。Q03 继续为部分覆盖。

2026-11-24 源码增量。执行历史可跨批勾选两条记录并离线对比 SQL。按记录摘要核对完整正文，支持交换左右、查看差异区间及分段查找两侧原文。Q03 继续为部分覆盖。

2026-11-24 源码增量。类型参数表单支持按名称筛选，提交时仍校验并使用完整参数组。名称或值校验失败时定位出错字段，必要时解除筛选。Q06 继续为部分覆盖。

2026-11-24 源码增量。结果导航可从本次的成功结果或失败回执打开单条原 SQL 草稿。用户可按语句序号搜索后选择目标连接和数据库，无需先切换原结果组。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的首错回执及遇错继续摘要可将已核验的单条失败语句打开为独立查询草稿。保留原命名参数占位符，用户选择目标连接和数据库后决定何时执行。Q02 继续为部分覆盖。

2026-11-24 源码增量。查询结果、固定基准和离线快照支持交换对比两侧。列配对及匹配键映射到新方向，用户再次开始后计算差异。Q02 继续为部分覆盖。

2026-11-24 源码增量。查询结果和离线快照的差异明细可返回左右两侧原结果并定位对应行。定位按原行身份映射到当前显示范围，筛选隐藏目标行时保留筛选并提示。Q02 继续为部分覆盖。

2026-11-24 源码增量。查询结果与离线快照对比支持在左右列定义一致时恢复最近一次成功对比的列配对和匹配键。恢复仅填写当前对比设置，用户明确开始后核对本次数据。Q02 继续为部分覆盖。

2026-11-24 源码增量。查询结果与离线快照对比可将当前筛选范围的全部分页导出为 JSON、CSV 或 Excel 工作簿。保留左右原行号、匹配键和字段原值，Excel 沿用结果导出的精度及字符预检。Q05 继续为部分覆盖。

2026-11-24 源码增量。查询结果与离线快照对比支持按左右匹配键原值和发生变化的列筛选。筛选可与差异类别叠加，JSON 差异报告覆盖当前范围的全部分页。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 可将同一查询标签中的固定结果作为基准，与本次执行返回的一组原结果比较。新增、移除和修改按从基准到本次结果的方向计算。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 可直接选择本次执行的两组已返回结果进行只读对比。沿用明确匹配键、列配对、差异明细和 JSON 差异报告，行号对应原返回顺序。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的「批量导出已返回结果」支持单个 UTF-8 JSON 文件，保留原结果序号、名称、列描述、行数与截断状态。原始和整理后两种范围沿用原文件授权、取消和原子提交。Q05 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 可将多组已返回结果按各组的可见列顺序、条件筛选、关键字及排序批量导出为 CSV ZIP 或 Excel 工作簿。原始范围仍可选，两个范围均使用已返回数据。Q05 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询页可在切回同一组结果或固定快照时，通过重新打开查找栏恢复查找词、列范围和选项。命中按当前网格重新计算，主动关闭可清除该组查找记录。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询页为每组结果和固定快照保留已提交的关键字。切回时按原返回行及对应可见列重新匹配，继续叠加本地条件和排序。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询页在切回原结果或固定快照时恢复已应用的本地条件筛选和排序。视图从原返回行重建，连接修订变化及新结果开启独立配置。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询页为每组返回结果与固定快照保留独立列布局。切回原结果恢复显隐、列顺序、冻结、列宽和行高，新结果使用默认布局。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 支持用原生菜单或 `Ctrl／⌘+Shift+PageUp／PageDown` 循环切换本次执行的全部返回结果，包括存储过程的多个行集和执行状态。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 支持在当前查询页从原生菜单或 `Ctrl／⌘+Shift+F8` 打开执行回执查找，直接包含本次错误，并在混合列表中保留当前结果的初始高亮。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查找结果集可包含本次执行的失败回执，按语句序号或错误文本查找，并沿用原模型定位。原文失效时仍可查看本次失败详情。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查找结果集窗口显示本次执行已确认的语句序号。`@序号` 查找该语句的全部结果，支持失败后留下的序号间隔和 MySQL 系 `CALL` 的多组回包。`#序号` 继续定位返回结果次序。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询页可用原生菜单或快捷键循环跳到本次执行错误，与「遇错继续」摘要同步当前位置。单一失败也可跳转，仅结果布局会恢复编辑区。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询页可在原草稿显示本次失败位置和有界回执。没有精确位置时标记失败语句的起始行，范围未知时保留摘要。旧执行标记随原模型和连接租约清除。Q02 继续为部分覆盖。

2026-11-24 源码增量。多语句「遇错继续」摘要可在可定位的失败处循环跳转，优先使用精确字符或报错行，仍支持逐条选择整句。当前条目随实际跳转更新，四种关系型数据库查询页共用此操作。Q02 继续为部分覆盖。

2026-11-24 源码增量。MySQL／MariaDB 可从已核对的原生语法报错定位原稿行。普通执行、参数执行、警告采集和遇错继续均使用实际发送的语句核对，定位回包只带原稿范围。Q02 继续为部分覆盖。 [MySQL 错误响应](https://dev.mysql.com/doc/dev/mysql-server/latest/page_protocol_basic_err_packet.html) · [MariaDB 错误响应](https://mariadb.com/docs/server/reference/clientserver-protocol/4-server-response-packets/err_packet)

2026-11-24 源码增量。SQLite 查询和语法检查可按原生编译错误的 UTF-8 偏移跳到原草稿字符，命名模板改写后仍可定位。全文、选区、当前语句及遇错继续沿用原执行和事务边界。Q01、Q02、R02 继续为部分覆盖。 [SQLite 原生错误位置](https://sqlite.org/c3ref/errcode.html)

2026-11-24 源码增量。PostgreSQL 查询页可根据服务器返回的位置跳到原草稿中的出错字符、参数模板或语句末尾。支持全文、选区、当前语句、参数执行和遇错继续，仍可独立选中整个失败语句。Q02、R01 继续为部分覆盖。 [PostgreSQL 错误字段](https://www.postgresql.org/docs/18/protocol-error-fields.html)

2026-11-24 源码增量。PostgreSQL 编辑器在时区转换、会话时区和日期截断时区参数中补全命名时区，按连接读取实际目录并悬停展示查询时的偏移和夏令时信息。候选替换完整时区文本，离线使用本机时区库。Q01、R01 继续为部分覆盖。 [时区目录](https://www.postgresql.org/docs/18/view-pg-timezone-names.html)

2026-11-24 源码增量。PostgreSQL 的 `COLLATE` 在查询、列与索引定义中按原会话搜索路径、schema 和数据库编码补全排序规则，并支持悬停查看目录属性。离线提供标准内置候选。Q01、R01 继续为部分覆盖。 [PostgreSQL 排序规则](https://www.postgresql.org/docs/18/collation.html)

2026-11-24 源码增量。PostgreSQL 递归 CTE 的 `SEARCH` 和 `CYCLE` 可按原投影补全键列，生成列可显式引用并支持已确认的声明跳转和改名。通配键沿用原会话列目录，生成列按实际查询层级参与星号展开。Q01、R01 继续为部分覆盖。 [PostgreSQL 递归查询](https://www.postgresql.org/docs/18/queries-with.html)

2026-11-24 源码增量。PostgreSQL `TABLESAMPLE` 按原会话搜索路径或显式 schema 建议实际抽样方法，离线提供内置方法。抽样来源保留字段和别名导航，实参及 `REPEATABLE` 种子遵循原查询作用域。Q01、R01 继续为部分覆盖。 [PostgreSQL TABLESAMPLE](https://www.postgresql.org/docs/18/sql-select.html#SQL-FROM)

2026-11-24 源码增量。PostgreSQL 行锁补全覆盖四种锁定模式、`OF`、`NOWAIT` 和 `SKIP LOCKED`，原有短语后缀和注释可保留。等待策略按 `OF` 清单及 `FETCH … WITH TIES` 的语法筛选，离线可用。Q01、R01 继续为部分覆盖。 [PostgreSQL 行锁子句](https://www.postgresql.org/docs/18/sql-select.html#SQL-FOR-UPDATE-SHARE)

2026-11-24 源码增量。PostgreSQL 行锁 `OF` 可离线补全查询块的真实范围表名称，排除 CTE、表函数、连接别名和外连接补空侧。保留目标原文范围、别名导航及整组改名，接受候选只修改草稿。Q01、R01 继续为部分覆盖。 [PostgreSQL 行锁子句](https://www.postgresql.org/docs/18/sql-select.html#SQL-FOR-UPDATE-SHARE)

2026-11-24 源码增量。PostgreSQL 从查询创建表、普通视图、递归视图和物化视图时，语义补全和导航限于查询正文。递归自引用使用声明及锚点列，显式 schema 仍解析物理对象。也覆盖 `EXPLAIN` 中的建表和物化视图查询。Q01、R01 继续为部分覆盖。 [建表](https://www.postgresql.org/docs/18/sql-createtableas.html) · [视图](https://www.postgresql.org/docs/18/sql-createview.html) · [物化视图](https://www.postgresql.org/docs/18/sql-creatematerializedview.html)

2026-11-24 源码增量。PostgreSQL 查询编辑器在执行计划、预处理语句、游标声明和查询导出正文中沿用查询补全和原文导航。计划选项、参数类型与导出目标和正文作用域隔离。Q01、R01 继续为部分覆盖。 [EXPLAIN](https://www.postgresql.org/docs/18/sql-explain.html) · [PREPARE](https://www.postgresql.org/docs/18/sql-prepare.html) · [DECLARE](https://www.postgresql.org/docs/18/sql-declare.html) · [COPY](https://www.postgresql.org/docs/18/sql-copy.html)

2026-11-24 源码增量。PostgreSQL MERGE 的 ON、分支条件和值表达式按实际可见来源和 SELECT 权限补全。更新和插入按各自的目标列权限筛选，动作表达式保留来源 JOIN 的合并键。Q01、R01 继续为部分覆盖。 [PostgreSQL MERGE](https://www.postgresql.org/docs/18/sql-merge.html)

2026-11-24 源码增量。PostgreSQL 的 UPDATE 和 DELETE 条件按 SELECT 权限补全目标和连接来源，支持相关子查询并区分 `CURRENT OF` 游标位置。写入语句的返回列、新旧行别名及 CTE 星号继承读取权限。Q01、R01 继续为部分覆盖。 [PostgreSQL UPDATE](https://www.postgresql.org/docs/18/sql-update.html) · [PostgreSQL DELETE](https://www.postgresql.org/docs/18/sql-delete.html)

2026-11-24 源码增量。PostgreSQL 普通 `UPDATE SET` 区分赋值目标和读取表达式，覆盖元组、数组下标、`FROM` 连接输出及相关子查询，目录分别按 UPDATE 和 SELECT 权限筛选。Q01、R01 继续为部分覆盖。 [PostgreSQL UPDATE](https://www.postgresql.org/docs/18/sql-update.html)

2026-11-24 源码增量。PostgreSQL 的完整冲突目标位置可补全部分唯一索引、表达式唯一索引及混合键，读取目标表实际键组和谓词后一次写入草稿。目录按依赖列的 SELECT 权限筛选，手写谓词继续保留。Q01、R01 继续为部分覆盖。 [PostgreSQL ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT)

2026-11-24 源码增量。PostgreSQL 的 `ON CONFLICT` 可补全无谓词的普通列主键和唯一键、补齐复合键及引用可用约束名。候选遵守原会话的表可见性、SELECT 列权限、可延迟索引及排斥约束的动作限制。Q01、R01 继续为部分覆盖。 [PostgreSQL ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT)

2026-11-24 源码增量。PostgreSQL 的 `INSERT … SELECT` 来源补全复用普通查询作用域，支持 CTE、集合查询分支和 `TABLE`，排除写入目标。目标列清单只在基础列位置按 `INSERT` 列权限补全。Q01、R01 继续为部分覆盖。 [PostgreSQL INSERT](https://www.postgresql.org/docs/18/sql-insert.html)

2026-11-24 源码增量。PostgreSQL 冲突更新分别按 `UPDATE` 列权限补全赋值目标、按 `SELECT` 列权限补全既有行和 `excluded` 待插入行。动作谓词和相关子查询沿用各自可见范围，`RETURNING` 保持独立作用域。Q01、R01 继续为部分覆盖。 [PostgreSQL ON CONFLICT](https://www.postgresql.org/docs/18/sql-insert.html#SQL-ON-CONFLICT)

2026-11-24 源码增量。PostgreSQL 的 `INSERT`、`UPDATE`、`DELETE` 支持 `RETURNING` 中的新旧行字段补全。显式行别名遵循实际限定名，`UPDATE FROM` 和 `DELETE USING` 可补全可见来源，返回列和星号可传到外层 CTE。Q01、R01 继续为部分覆盖。 [PostgreSQL RETURNING](https://www.postgresql.org/docs/18/dml-returning.html)

2026-11-24 源码增量。PostgreSQL 的 `JOIN … ON` 字段补全遵循当前连接作用域，覆盖括号连接、相关子查询、`UPDATE FROM` 和 `DELETE USING`。后续条件可补全前序连接的合并键，目录请求限定在实际输入。Q01、R01 继续为部分覆盖。 [PostgreSQL 连接作用域](https://www.postgresql.org/docs/18/queries-table-expressions.html#QUERIES-JOIN)

2026-11-24 源码增量。PostgreSQL 普通查询支持整体 JOIN 别名、`USING AS` 别名的离线导航、引用查找和整组改名。采用实际 JOIN 作用域，保留同名列及内部绑定，明确的整体 JOIN 输出列清单可重命名。Q01、O05 继续为部分覆盖。 [PostgreSQL SELECT](https://www.postgresql.org/docs/18/sql-select.html)

2026-11-24 源码增量。PostgreSQL 查询补全保留连接输出的列顺序和合并键，可经星号、CTE 与派生表传到外层及后续 JOIN。区分整体 JOIN 别名和 `USING (...) AS alias` 的可见列，重名的非合并列需要可用限定名。Q01、R01 继续为部分覆盖。 [PostgreSQL 连接表](https://www.postgresql.org/docs/18/queries-table-expressions.html)

2026-11-24 源码增量。PostgreSQL 的 `JOIN USING` 补全按实际左右操作数推荐共有列，跳过已写入的键和单侧歧义。支持嵌套连接、已知 CTE／派生表、位置列别名与原会话的真实目录。Q01、R01 继续为部分覆盖。 [PostgreSQL 连接表](https://www.postgresql.org/docs/18/queries-table-expressions.html)

2026-11-24 源码增量。PostgreSQL 查询编辑器支持离线补全命名窗口、定位声明、查看引用和整组改名。按查询块处理裸 `OVER`、括号复制及 `WINDOW` 列表继承，区分内外层、集合查询分支与同名字段。Q01、O05 继续为部分覆盖。 [PostgreSQL WINDOW 子句](https://www.postgresql.org/docs/18/sql-select.html#SQL-WINDOW)

2026-11-24 源码增量。PostgreSQL 查询编辑器内置 PostgreSQL 18 语法解析器，无需连接即可检查整份草稿，点击首处诊断可定位原文。支持命名参数模板、嵌套注释和 SQL 例程体，编辑后清除过期诊断。Q01、O05 继续为部分覆盖。 [PostgreSQL 解析阶段](https://www.postgresql.org/docs/18/parser-stage.html)

2026-11-24 源码增量。PostgreSQL 查询编辑器支持在 `GROUP BY`、`GROUPING SETS`、`ROLLUP`、`CUBE` 及 `DISTINCT ON` 中定位已确认的投影列、查看引用和整组改名。同名时，`GROUP BY` 优先当前查询的输入列，`DISTINCT ON` 与 `ORDER BY` 优先输出别名。Q01 继续为部分覆盖。 [PostgreSQL SELECT 名称规则](https://www.postgresql.org/docs/18/sql-select.html)

2026-11-24 源码增量。PostgreSQL 查询编辑器支持用 F2 给当前语句的显式投影别名及 CTE、派生表列清单整组改名，更新已确认的透传引用。交付修改前会重新核对名称及引用关系，保留其它作用域和物理字段。可离线操作，一次撤销恢复原稿。Q01 继续为部分覆盖。 [Navicat 编辑器重构](https://www3.navicat.com/en/navicat-18-highlights)

2026-11-24 源码增量。PostgreSQL 查询编辑器支持对作用域已确认的 CTE、派生表和 SELECT 输出列使用 F12、Shift+F12 和引用高亮。识别显式列清单、原名透传、递归首分支及集合查询的 ORDER BY，保留内外层同名列各自的声明。可离线操作。Q01 继续为部分覆盖。 [Navicat 编辑器 Code Insight](https://www3.navicat.com/en/navicat-18-highlights)

2026-11-24 源码增量。PostgreSQL 查询编辑器可在确认物理字段来源时悬停查看模式、表、数据类型、目录可空性、默认值或生成表达式及备注。原会话的搜索路径、临时对象和精确引号规则参与解析。同一未限定字段命中多个来源时提示加限定名。Q01、R01 继续为部分覆盖。 [Navicat 编辑器 Hover Info](https://pgsql.navicat.com/en/navicat-18-highlights)

2026-11-24 源码增量。PostgreSQL 查询页可从光标处查看物理表或视图的只读目录定义。未限定名称先按实际会话的 `search_path` 和临时对象规则解析，再核对目录 OID。查看不会运行当前草稿，活动事务期间会提示稍后查看。Q01、O05、R01 继续为部分覆盖。 [Navicat SQL 编辑器](https://www.navicat.com/en/products/navicat-premium-release-note.html)

2026-11-24 源码增量。PostgreSQL 查询编辑器输入 `[$` 后可复用草稿已有的命名值参数，按大小写过滤并优先显示本语句使用的名称。接受建议时补齐完整模板，悬停可查看本语句及整份草稿的引用次数。这两项操作均可离线完成。Q01、Q06 继续为部分覆盖。 [PostgreSQL 词法结构](https://www.postgresql.org/docs/current/sql-syntax-lexical.html)

2026-11-24 源码增量。PostgreSQL 查询编辑器支持对 `[$name]` 按大小写跨语句高亮、查找引用及 F2 整组改名，一次撤销恢复原草稿。模板识别使用参数执行词法，排除注释、字符串、引用标识符和 `$1` 等位置参数。目标名称已被其它参数使用或离线字符串规则存在歧义时，整组改名会被拒绝。Q01、Q06 继续为部分覆盖。 [PostgreSQL 词法结构](https://www.postgresql.org/docs/current/sql-syntax-lexical.html)

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 编辑器可独立折叠长 CTE、子查询与其它多行括号块，保留闭括号所在行及同行后续代码。折叠沿用原 SQL 分段、方言词法与会话模式。Q01 继续为部分覆盖。 [Navicat SQL 编辑器手册](https://www.navicat.com/manual/pdf_manual/en/navicat/win_manual/navicat_en.pdf)

2026-11-24 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 共用的计划对比窗口支持按节点、路径、变化字段及两侧显示值查找，可用键盘循环定位并高亮匹配字段。查找适用于当前计划对照基准和离线双快照。Q07 继续为部分覆盖。

2026-11-24 源码增量。MySQL 和 MariaDB 的 JSON 估算计划、MySQL TREE 实测计划及 MariaDB JSON 实测计划支持同引擎的快照离线对比，以及当前查询结果直接对照已保存的基准。JSON 按字段路径对齐，TREE 按同级位置对齐。Q07 继续为部分覆盖。 [MySQL EXPLAIN](https://dev.mysql.com/doc/refman/8.4/en/explain.html) · [MariaDB ANALYZE FORMAT=JSON](https://mariadb.com/docs/server/reference/sql-statements/administrative-sql-statements/analyze-and-explain-statements/analyze-format-json)

2026-11-24 源码增量。PostgreSQL 查询标签可将当前估算或实测 JSON 计划直接与同类基准快照对比，并排显示路径和字段变化，保留服务器返回的指标精度。Q07 继续为部分覆盖。 [PostgreSQL EXPLAIN](https://www.postgresql.org/docs/current/sql-explain.html)

2026-11-24 源码增量。SQLite 查询标签可将当前计划直接与保存的基准快照对比，按树位置显示节点变化，关闭后恢复原计划阅读。Q07 继续为部分覆盖。 [SQLite 执行计划](https://www.sqlite.org/eqp.html)

2026-11-24 源码增量。SQLite 优化器计划可保存为 `.dbark-plan.json`，离线打开后从原始四列重建树、表格和节点查找，并可另存副本。两份完整快照可按关系树位置对照原始节点说明，查看新增、移除和变化。Q07 继续为部分覆盖。 [SQLite 执行计划](https://www.sqlite.org/eqp.html)

2026-11-24 源码增量。SQLite 可在完整执行计划中查找表、索引、原生节点说明和编号，跨折叠分支循环定位，原文和表格可随时返回树形命中位置。查找复用原计划回包。Q07 继续为部分覆盖。 [SQLite 执行计划](https://www.sqlite.org/eqp.html)

2026-11-24 源码增量。SQLite `:name` 支持跨语句引用查找、高亮和 F2 整体重命名，沿用编辑器的一次撤销。大小写不同的参数拥有独立绑定，目标名称冲突时保留草稿。Q01 继续为部分覆盖。 [SQLite 参数](https://www.sqlite.org/lang_expr.html#parameters)

2026-11-24 源码增量。SQLite 函数实参提示在已有查询会话中可补充实际内置函数的重载与变参，并标出光标所在参数。常用函数仍可离线查看签名。Q01 继续为部分覆盖。 [SQLite 函数目录](https://www.sqlite.org/pragma.html#pragma_function_list)

2026-11-24 源码增量。SQLite 查询编辑器按当前草稿补全 `:name` 命名参数，区分大小写并优先建议本语句中使用的名称，悬停可查看引用次数。参数名称补全和悬停由编辑器本地处理。Q01 继续为部分覆盖。 [SQLite 参数](https://www.sqlite.org/lang_expr.html#parameters)

2026-11-24 源码增量。SQLite 的 VALUES CTE 和派生表可补全及悬停隐式输出名，支持显式列清单、首分支投影、星号和 `USING`。匿名来源按可见查询块的同名列消歧。Q01 继续为部分覆盖。 [SQLite VALUES](https://www.sqlite.org/lang_select.html#values)

2026-11-24 源码增量。SQLite UPSERT 编辑器按实际主键、rowid 及唯一索引提供完整冲突目标候选，支持复合键补齐、排序规则、表达式和部分索引谓词。Q01 继续为部分覆盖。 [SQLite UPSERT](https://www.sqlite.org/lang_upsert.html)

2026-11-24 源码增量。SQLite 查询来源支持表值 PRAGMA 名称、对象名和库名参数补全与悬停。模块签名来自原生隐藏参数，区分函数命名空间和对象所在库，同名表、视图与 CTE 可遮蔽模块。Q01 继续为部分覆盖。 [SQLite PRAGMA 函数](https://www.sqlite.org/pragma.html#pragfunc)

2026-11-23 源码增量。SQLite 查询编辑器支持只读 `PRAGMA` 名称、库限定以及表、索引、外键与完整性检查的对象参数补全和悬停。目录遵循各命令的库内查找与同名规则。Q01 继续为部分覆盖。 [SQLite PRAGMA](https://www.sqlite.org/pragma.html)

2026-11-23 源码增量。SQLite `ANALYZE` 和 `REINDEX` 提供维护目标的补全与悬停。具体对象带库限定插入，当前语句的裸名称按 SQLite 对数据库、排序规则、表或索引的查找顺序解析。Q01 继续为部分覆盖。 [SQLite ANALYZE](https://www.sqlite.org/lang_analyze.html) · [SQLite REINDEX](https://www.sqlite.org/lang_reindex.html)

2026-11-23 源码增量。SQLite 的表、视图、索引及触发器删除语句支持对象候选、悬停和完整只读定义。目录按原语句类型、显式库及当前会话的同名对象查找规则解析。Q01、O05 继续为部分覆盖。 [SQLite 对象查找规则](https://www.sqlite.org/lang_naming.html)

2026-11-23 源码增量。SQLite 触发器的 `ON` 目标、`WHEN` 子查询和动作表支持查看完整定义，区分永久触发器所属库与临时触发器的原会话查找规则。Q01、O05 继续为部分覆盖。 [SQLite 触发器](https://www.sqlite.org/lang_createtrigger.html)

2026-11-23 源码增量。SQLite 触发体复用普通 SQL 的表和字段补全，按实际触发器归属处理永久与临时库。同名 `NEW` 或 `OLD` 优先匹配真实来源字段，缺列时回退到触发行。Q01 继续为部分覆盖。 [SQLite 触发器](https://www.sqlite.org/lang_createtrigger.html)

2026-11-23 源码增量。SQLite 触发器编辑支持目标表或视图、`UPDATE OF` 列和 `NEW`／`OLD` 行字段补全及悬停。按实际触发事件和目标命名空间读取目录。Q01 继续为部分覆盖。 [SQLite 触发器](https://www.sqlite.org/lang_createtrigger.html)

2026-11-23 源码增量。SQLite 外键补全对现有父表按子键列数、已选父列和默认排序规则筛选主键及完整唯一索引，支持复合键反序。Q01 继续为部分覆盖。 [SQLite 父键规则](https://www.sqlite.org/foreignkeys.html#fk_indexes)

2026-11-23 源码增量。SQLite 建表和加列支持外键父表、父列补全及悬停。表级外键子列和自引用从建表声明取候选，父表目录限定为子表所在的 `main` 或 `temp`。Q01 继续为部分覆盖。 [SQLite 外键](https://www.sqlite.org/foreignkeys.html)

2026-11-23 源码增量。SQLite 编辑器为建表和加列定义提供类型补全和悬停。普通表提示类型亲和性，`STRICT` 表限定为六种合法类型。加列读取当前会话实际目标表的模式。Q01 继续为部分覆盖。 [SQLite STRICT 表](https://www.sqlite.org/stricttables.html) · [类型亲和性](https://www.sqlite.org/datatype3.html#affname)

2026-11-23 源码增量。SQLite `ALTER TABLE` 支持目标表、重命名和删列源字段、SQLite 3.53 的空值约束字段补全与悬停。对象定位遵循原连接命名空间，删列候选筛选可直接确认的结构限制。Q01 继续为部分覆盖。 [SQLite ALTER TABLE](https://www.sqlite.org/lang_altertable.html)

2026-11-23 源码增量。SQLite `CREATE INDEX` 支持目标普通表、索引键和部分索引谓词补全。目标库由索引名或原会话遮蔽确定，表达式可补全目标表的生成列及确定性标量函数，`ON` 表名支持对象定义定位。Q01 继续为部分覆盖。 [SQLite 建索引](https://www.sqlite.org/lang_createindex.html) · [部分索引](https://www.sqlite.org/partialindex.html)

2026-11-23 源码增量。SQLite `CREATE VIEW … AS` 和 `CREATE TABLE … AS` 的查询体支持候选、悬停和对象定义定位。永久视图固定使用 `main`，临时视图和查询建表遵循原会话的同名临时对象规则。Q01 继续为部分覆盖。 [SQLite CREATE VIEW](https://www.sqlite.org/lang_createview.html) · [SQLite CREATE TABLE AS](https://www.sqlite.org/lang_createtable.html#createtabas)

2026-11-23 源码增量。SQLite 编辑器支持 `COLLATE` 的原生规则候选和悬停，覆盖比较、普通及复合排序、窗口、UPSERT 冲突目标、建表列和索引表达式。Q01 继续为部分覆盖。 [SQLite 排序规则](https://www.sqlite.org/datatype3.html#collation)

2026-11-23 源码增量。SQLite 编辑器按实际运行时目录建议内置标量、聚合和窗口函数，支持参数位置、现有调用的名称替换，以及固定或可变参数悬停。函数候选按查询子句和写入表达式作用域过滤。Q01 继续为部分覆盖。 [SQLite 函数目录](https://www.sqlite.org/pragma.html#pragma_function_list)

2026-11-23 源码增量。SQLite 支持实际表的 `INDEXED BY` 候选和索引悬停。`EXPLAIN` 和 `EXPLAIN QUERY PLAN` 内的语句沿用原字段、对象和索引作用域。索引目录遵循当前会话的临时对象和显式命名空间。Q01 继续为部分覆盖。 [SQLite INDEXED BY](https://www.sqlite.org/lang_indexedby.html)

2026-11-23 源码增量。SQLite `UPDATE … FROM` 区分可写列组、来源表连接条件及目标过滤；`UPDATE` 和 `DELETE` 的 `RETURNING` 可用实际表名补全和悬停目标列，相关子查询沿用实际作用域。Q01 与 O05 继续为部分覆盖。 [SQLite UPDATE](https://www.sqlite.org/lang_update.html#update_from) · [SQLite RETURNING](https://www.sqlite.org/lang_returning.html)

2026-11-23 源码增量。SQLite 查询编辑器支持 UPSERT 冲突目标、赋值列、`excluded` 待插入行及写入结果的作用域。写入列清单排除生成及隐藏列，INSERT SELECT 输入和 RETURNING 按各自的位置提供候选。Q01 与 O05 继续为部分覆盖。 [SQLite UPSERT](https://www.sqlite.org/lang_upsert.html)

2026-11-23 源码增量。SQLite `JOIN … ON` 支持补全和悬停当前查询块的标量输出别名。外连接字段候选、定义跳转和相关子查询遵循连接输入边界，未限定名称按原目录消歧。Q01 与 O05 继续为部分覆盖。[SQLite JOIN 语义](https://www.sqlite.org/lang_select.html#fromclause)

2026-11-23 源码增量。SQLite 支持命名窗口的补全、定义跳转、引用查询和局部重命名。补全保留声明引号，并按裸引用与括号继承的语义筛选窗口。Q01 与 O05 继续为部分覆盖。[SQLite 窗口继承](https://www.sqlite.org/windowfunctions.html#window_chaining)

2026-11-23 源码增量。SQLite 普通查询支持在排序、分组和过滤中补全及悬停输出别名。独立排序名称优先使用别名，排序表达式、分组和过滤按查询层级处理与来源列的同名冲突。Q01 继续为部分覆盖。[SQLite SELECT](https://www.sqlite.org/lang_select.html#orderby) · [SQLite 名称解析源码](https://github.com/sqlite/sqlite/blob/version-3.53.0/src/resolve.c#L628)

2026-11-23 源码增量。SQLite CTE 和派生表通过星号产生的输出可参与外层 `USING`、复合 `ORDER BY` 和连接组限定字段补全。重名后缀沿用实际投影顺序，同一次补全共享原来源列目录。Q01 继续为部分覆盖。[SQLite 查询规则](https://www.sqlite.org/lang_select.html)

2026-11-23 源码增量。SQLite 的 CTE 和派生表现在可通过多层星号投影提供字段补全和悬停，包括确定的重名列。解析沿声明作用域只读真实来源目录，显式列清单仍优先。Q01 继续为部分覆盖。[SQLite WITH](https://www.sqlite.org/lang_with.html)

2026-11-23 源码增量。SQLite 复合查询末尾 `ORDER BY` 可补入嵌套连接通过裸星号或成员限定星号产生的输出列，包括确定的重名后缀。补全按 SQLite 规则省略裸星号中的合并副本，并复用同一来源的列目录。Q01 继续为部分覆盖。[SQLite 复合排序规则](https://www.sqlite.org/lang_select.html#orderby)

2026-11-23 源码增量。SQLite 查询编辑器支持括号连接的组别名及其输出列补全、字段悬停，包括确定的重名列。组别名与成员同名时遵循 SQLite 字段解析顺序，读取范围限定在命中组的成员目录。Q01 继续为部分覆盖。[SQLite 名称解析源码](https://github.com/sqlite/sqlite/blob/version-3.53.0/src/resolve.c#L335)

2026-11-23 源码增量。SQLite 外层 `JOIN … USING` 可补全嵌套组两侧的共有列，包括确定的重名后缀。补全按原会话只读列目录计算，保留已填项，并处理 `RIGHT`、`FULL JOIN` 的星号歧义。Q01 继续为部分覆盖。[SQLite 3.53 连接解析源码](https://github.com/sqlite/sqlite/blob/version-3.53.0/src/select.c#L514)

2026-11-23 源码增量。SQLite 查询编辑器支持括号连接的成员字段补全、悬停、内部 USING 和可展开首组的复合排序星号。组内和组外分别按 SQLite 来源作用域保留别名，嵌套投影省略隐藏列。Q01 继续为部分覆盖。[SQLite 来源语法](https://www.sqlite.org/syntax/table-or-subquery.html)

2026-11-23 源码增量。SQLite 查询编辑器按原会话的列目录补全和悬停表值函数返回列，支持 JSON、PRAGMA 等 SQLite 已注册模块和已声明的虚拟表。复合排序星号及 USING 均复用该目录。补全只读取结构，实参留在编辑器。Q01 继续为部分覆盖。[SQLite 表值函数说明](https://www.sqlite.org/lang_select.html#tabfunc1)

2026-11-23 源码增量。SQLite 查询编辑器可在 `JOIN … USING` 中补全当前连接两侧共有列，排除清单已有项，保留 CTE 和派生表已知列，并按 SQLite 规则处理含 `RIGHT` 或 `FULL JOIN` 的查询块中的左侧同名列。Q01 继续为部分覆盖。[SQLite JOIN 文档](https://www.sqlite.org/lang_select.html#fromclause)

2026-11-23 源码增量。SQLite 复合 `ORDER BY` 补全可展开 `*` 和 `别名.*`，仅查询投影实际引用的表或视图目录。候选包含生成列，排除虚拟表隐藏列。明确的 CTE 和派生表输出直接纳入，无法确定的星号显示部分候选。Q01 继续为部分覆盖。[SQLite SELECT 文档](https://www.sqlite.org/lang_select.html#resultset)

2026-11-23 源码增量。SQLite 查询编辑器可在 `UNION`、`UNION ALL`、`INTERSECT` 和 `EXCEPT` 中按光标所在分支补全及悬停字段。复合查询末尾的 `ORDER BY` 可补全各分支中明确的输出名称，包括后一分支的别名，且无需读取表目录。Q01 继续为部分覆盖。[SQLite SELECT 文档](https://www.sqlite.org/lang_select.html#orderby)

2026-11-23 源码增量。PostgreSQL 查询编辑器在 `SELECT` 的排序与分页位置补全 `NULLS FIRST/LAST`、`FETCH FIRST/NEXT`、`ROW/ROWS` 和 `ONLY`。当前查询块有 `ORDER BY` 且未使用 `SKIP LOCKED` 时也可补全 `WITH TIES`。已输入短语的第一个词时只补后续词，子查询和集合查询按各自范围给出候选。Q01 继续为部分覆盖。

2026-11-23 源码增量。SQLite 查询补全增加窗口函数、窗口帧和聚合筛选常用关键字，包括 `WINDOW`、`OVER`、`FILTER`、`PARTITION BY`、`ROWS`、`RANGE` 及边界关键字。候选仍沿用原光标范围、引用名过滤和 256 项预算。Q01 继续为部分覆盖。

2026-11-23 源码增量。PostgreSQL 查询补全同步增加窗口函数、窗口帧和聚合筛选常用关键字，编辑器 provider 层直接复用原光标范围和取消保护。Q01 继续为部分覆盖。

2026-11-12 源码增量。表页、查询结果和离线快照可就地查看当前已载入的完整单元格值。长文本支持分段查找和原文复制，二进制值复用只读查看，区分 SQL NULL、未填写和空字符串。D02、Q05 增加完整值查看入口。[Navicat 查询结果手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#result-tab-toolbar)

2026-11-12 源码增量。表页、查询结果和离线快照支持 Ctrl／⌘ 点击数据格切换行勾选，Shift 点击复选框可勾选或取消连续范围。范围起点只属于原页及原勾选，翻页、重排和批量调整会撤销。D02、Q05 增加网格行勾选操作。[Navicat 网格选取手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#copy-data-from-grid-view)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可写表网格可用快捷键新增和删除当前记录。单格右键可暂存删除命中的记录，草稿仍使用原撤销和集中提交。D02 增加网格记录操作。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#grid-view)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可写空数据网格接收粘贴，按原格式带入新增窗口，核对后再暂存。只读视图保持普通空状态。D02 增加空网格粘贴入口。[Navicat 网格粘贴手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#paste-data-into-grid-view)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可写表页支持末页从活动单元格粘贴时整批覆盖并追加超出的行。按可见列映射，未映射字段使用原默认值规则。覆盖和新增共用本地历史与集中提交。D02 增加末页混合粘贴。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#paste-data-into-grid-view)

2026-11-12 源码增量。MySQL、MariaDB 和 SQLite 的记录表单与 SQLite 只读表页支持直达本页首末记录，沿用现有草稿保护。四库查询结果行详情可直达当前显示范围的首末行。D04、Q05 增加记录边界导航。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#use-navigation-bar)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表页及可写查询结果支持在矩形选区直接键入统一值，或按 F2 打开填充面板。表页确认后暂存，查询结果进入现有更新预览。定位键、生成列及不可写字段继续由整组选区校验。D02、Q05 增加键盘批量填充入口。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#grid-view)

2026-11-12 源码增量。四种数据库的查询结果整理方案可保存完整列顺序、显隐、冻结、列宽和行高，重新执行后可连同筛选排序一起恢复。新方案核对原始字段键、名称和类型，旧方案保留原有可见列匹配行为。Q05、D06 增加结果布局复用。[Navicat 表方案手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#save-table-profile)

2026-11-12 源码增量。四种数据库的对象 ER 图及表关系图支持手形拖动平移、指针位置滚轮缩放、键盘恢复比例和 F5 刷新图中表。E01 增加宽图导航与原范围刷新。[Navicat ER 图快捷键](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/hot_keys.html#er-diagram-view)

2026-11-12 源码增量。四种数据库的表数据和查询结果，以及离线快照，可从列标题单独冻结所选字段。字段移到左侧冻结区末尾，其余列保持相对顺序，恢复显示的隐藏列仍可滚动。D06 增加单列冻结操作。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#format-data-view)

2026-11-12 源码增量。四种关系数据库的对象浏览 ER 图与表关系图可导出整张 PNG。图片沿用当前字段显示、主题和节点选择，覆盖滚动范围，保留箭头与虚线未读目标。E01 增加 PNG 导出。[Navicat 对象页 ER 图](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#er-diagram-view-available-only-in-enterprise-and-standard-edition)

2026-11-12 源码增量。四种关系数据库的新建表设计器及已有表的字段列表支持查找字段名、定位命中和循环查看。支持 Ctrl／⌘＋F、F3 和 Shift＋F3，保留设计草稿和当前字段顺序。O01 增加设计器字段查找。[Navicat 表设计器快捷键](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/hot_keys.html#table--collection-designer)

2026-11-12 源码增量。表格和查询结果可通过快捷键跳到当前行的首列或末列、当前列的首行或末行。加 Shift 可从原活动格扩选矩形，使用当前页或已载入结果的可见顺序。D01、D02、Q05 增加网格边缘定位及扩选。[Navicat 数据编辑器快捷键](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/hot_keys.html#data-editor)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的手动 JOIN 构建器支持在各步骤搜索字段，拖放或依次选中左右字段添加等号比较。已有表别名、ON 分组、条件表单和 SQL 预览沿用原设计。O04 增加可视化字段关联。[Navicat 可视化查询构建器](https://www.navicat.com/en/products/query-editing?product=navicat-premium)

2026-11-12 源码增量。对象浏览的表分类新增 ER 图。MySQL、MariaDB、PostgreSQL 和 SQLite 可按名称筛选表，查看外键、复合字段映射和未读目标，并从图中打开已读表的结构入口。W02 增加目录 ER 图入口，E01 增加四种数据库的关系查看。[Navicat 对象页 ER 图](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#er-diagram-view-available-only-in-enterprise-and-standard-edition)

2026-11-12 源码增量。信息窗格可新建 SQL 片段，并把自定义片段或内置模板拖到查询编辑器的实际落点。模板保留 Tab 字段，原选中文字保持，目录或查询变化会撤销迟到的拖放。Q01、W02 增加片段新建和拖放。[Navicat SQL 片段说明](https://www.navicat.com/en/company/aboutus/blog/693-using-navicat-code-snippets.html)

2026-11-12 源码增量。对象信息窗格可搜索、按分组浏览和预览 SQL 片段。双击或按插入按钮将原文写入活动查询选区，内置模板沿用对应方言和 Tab 字段。片段库修改后窗格自动刷新。Q01、W02 增加就地片段浏览和插入。[Navicat 信息窗格](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#information-pane)

2026-11-12 源码增量。对象信息窗格的表、视图和字段标识符可双击、用键盘按钮插入当前查询选区，或拖放到编辑器的实际落点。沿用原方言引用和编辑器撤销，拖放中的目录或查询变化会撤销原操作。W02 增加窗格到查询编辑器的标识符插入。[Navicat 查询编辑器手册](https://www.navicat.com/manual/pdf_manual/en/navicat_17/win_manual/navicat_en.pdf)

2026-11-12 源码增量。对象信息窗格新增「标识符」。在选中数据库中搜索表和视图并打开原数据页，在选中表或视图中查找字段。支持按方言复制 SQL 名称，长目录在窗格内分页。W02 增加标识符目录。[Navicat 信息窗格](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#information-pane)

2026-11-12 源码增量。对象信息窗格可拖动或用键盘调整宽度，正常宽度随本机设置恢复。可一键展开整个窗格，恢复时保留原宽度、信息页和只读定义。W02 增加信息窗格尺寸控制。[Navicat 信息窗格](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#expand-and-collapse-pane)

2026-11-12 源码增量。对象信息窗格可直接预览依赖目录项的只读定义，返回时恢复原列表、页码和焦点。PostgreSQL 的定义读取核对目录 OID 及关系类型。W02 增加依赖对象定义的就地查看。[Navicat 信息窗格](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#information-pane)

2026-11-12 源码增量。对象信息窗格增加双向依赖。四种数据库支持表和视图，MySQL、MariaDB 和 SQLite 的表展示已声明的外键，MySQL 和 MariaDB 的入向外键可翻页。PostgreSQL 还支持例程和序列的目录依赖。W02 增加依赖读取及原对象切换保护。[Navicat 信息窗格](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#information-pane)

2026-11-12 源码增量。工作区增加对象信息窗格，跟随对象树或对象列表的选择，提供常规信息、表结构和受支持对象的只读 DDL。W02 增加信息窗格入口及对象切换保护。[Navicat 信息窗格](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#information-pane)

2026-11-12 源码增量。资源管理器按连接名、分组名、库名和已读对象名过滤，并临时展开匹配路径。清除搜索恢复手动展开的连接及数据库。W02 增加树搜索自动展开。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#filter-navigation-pane)

2026-11-12 源码增量。对象树可仅显示应用已确认打开的连接，结合类型及星标筛选。主进程从成功的连接打开、查询会话和数据页读取跟踪状态。折叠保留打开状态，断开、目标替换和网络引擎退出时撤销相关确认。W02 增加打开状态筛选。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#filter-navigation-pane)

2026-11-12 源码增量。对象树可按数据库类型和星标连接筛选、隐藏分组并折叠全部连接。星标及分组显示保存在本机，折叠可撤销待处理的目录展开。W02 增加连接筛选和树视图控制。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#filter-navigation-pane)

2026-11-12 源码增量。资源管理器可按当前表、视图、对象浏览或查询标签展开必要目录并定位，表和视图按原连接、库及关系名匹配。W02 增加活动标签到对象树的定位。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#navigation-pane)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的字段节点支持右键或 F2 进入改名输入，从新目录重新确认原字段，沿用对应引擎的草稿、SQL 预览和确认提交。W02 增加从树重命名字段。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#navigation-pane)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的对象树字段、索引可定位原表设计器，前三种引擎也可定位命名外键。新目录按原名确认唯一匹配，缺失时提示刷新。W02 增加结构子节点设计器入口。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#navigation-pane)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 可从左侧表节点按需展开字段、索引及外键，核对生成列、主键与复合外键映射。原命名方案使用独立按钮。W02 增加表结构子节点。[Navicat 导航面板](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#navigation-pane)

2026-11-12 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的对象浏览表分类可切换详情模式、配置属性列并按列排序。估算行数来自目录统计，未知值与零分开。详情模式保留搜索、打开及右键操作。W02 增加四种数据库的表详情视图。[Navicat 对象详情视图](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/main_window.html#detail-view)

2026-11-12 源码增量。PostgreSQL 可编辑网格和记录表单按目录顺序选择标量 ENUM 与基于 ENUM 的域成员，区分空标签、文字 NULL 和 SQL NULL，沿用草稿预览与事务提交。D02、D04 增加枚举字段选值。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#edit-records-with-special-handling) · [PostgreSQL 枚举目录](https://www.postgresql.org/docs/18/catalog-pg-enum.html)

2026-11-11 源码增量。MySQL 和 MariaDB 的表及视图支持从对象树直接打开本机命名方案。独立标签首屏应用保存的筛选、排序和可选列布局，工作区恢复时重新核对方案。D06 增加两种数据库的对象树方案入口。[Navicat 表方案手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#save-table-profile)

2026-11-11 源码增量。SQLite 表和视图的本机方案可从对象树直接打开独立标签，按保存的筛选、排序、页长与可选列布局读取首屏，普通表页保持原状态。工作区恢复时重新核对方案。D06 增加 SQLite 对象树方案入口。[Navicat 表方案手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#save-table-profile)

2026-11-11 源码增量。PostgreSQL 和 SQLite 表页支持暂停、恢复已应用的筛选，保留原条件和启停状态，沿用已应用的排序与页长，从第一页重读。D01 增加两种数据库的暂时停用与恢复操作。[Navicat 筛选记录手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#filter-records)

2026-11-11 源码增量。四种数据库的表页可放弃当前记录草稿，已有行恢复读取时的原值及删除状态，本地新增行从草稿移除。操作沿用本地撤销和重做，保留其它记录及保留页草稿。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#use-navigation-bar)

2026-11-11 源码增量。MySQL 和 MariaDB 的「参数执行当前语句」使用原会话的词法模式和客户端分隔符识别光标所在语句，只显示该句所需参数，发送前重新核对范围及参数。结果和历史保留原模板。Q02、Q06 仍为部分覆盖。[Navicat 查询结果手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#execution-options)

2026-11-11 源码增量。PostgreSQL 参数执行支持多语句及光标当前语句。脚本同名值共用一组输入，逐条原生绑定，结果和失败范围保留原模板。Q02、Q06 仍为部分覆盖。[Navicat 查询参数手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#query-parameters)

2026-11-11 源码增量。数据网格、完整单元格值面板、文本字段及严格解码的二进制值可在隔离框中静态预览 HTML，支持常见排版和内嵌图片。字段写入沿用原草稿与集中提交。D07 仍为部分覆盖。[Navicat 单元格编辑器](https://www.navicat.com/manual/pdf_manual/en/navicat_17/win_manual/navicat_en.pdf)

2026-11-11 源码增量。四种查询方言的 SQL 片段库及名称补全支持结果命名和运行时命名参数模板。内置模板可用 Tab 和 Shift+Tab 逐项填写，重复字段联动，用户片段按原文插入。Q06 仍为部分覆盖。[Navicat 内置片段示例](https://www.navicat.com/en/company/aboutus/blog/2834-query-customization-using-navicat-only-syntax)

2026-11-11 源码增量。SQLite 参数执行、当前语句及完整查询导出可显式识别 `[$name]`，与 `:name` 共用同名绑定。默认保留 SQLite 方括号标识符语义，定位和历史使用原模板。Q05 和 Q06 仍为部分覆盖。[Navicat 查询参数手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#query-parameters) [SQLite 标识符引号](https://www.sqlite.org/lang_keywords.html)

2026-11-11 源码增量。MySQL 和 MariaDB 的参数执行与完整流式导出支持 `[$name]`，可与 `:name` 共享同名值。MariaDB 的 MSSQL 会话模式保留方括号标识符语义。Q05 和 Q06 仍为部分覆盖。[Navicat 查询参数手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#query-parameters)

2026-11-11 源码增量。PostgreSQL 查询执行与完整查询导出识别 `[$name]` 值参数，重复名称在查询及多工作表导出中共享一次输入。执行通过原生协议绑定，结果定位保留原模板。Q06、Q05 仍为部分覆盖。[Navicat 查询参数手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#query-parameters)

2026-11-11 源码增量。SQLite 和 PostgreSQL 表页的字段概况支持在已应用筛选和排序后，从第一页起算取前 N 条。SQLite 字段概况及日期分布、PostgreSQL 字段概况及数值和日期分布均显示实际样本行数。D09 增加 SQLite 和 PostgreSQL 表页抽样。[Navicat 数据剖析手册](https://www.navicat.com/manual/pdf_manual/en/navicat_17/win_manual/navicat_en.pdf)

2026-11-11 源码增量。MySQL 和 MariaDB 的表数据统计支持在已应用筛选和表页排序后取前 N 条，适用于字段概况、不同值计数、日期分布及具备非空唯一键的 InnoDB 表数值分布。D09 增加 MySQL 和 MariaDB 表页抽样。[Navicat 数据剖析手册](https://www.navicat.com/manual/pdf_manual/en/navicat_17/win_manual/navicat_en.pdf)

2026-11-11 源码增量。MySQL 和 MariaDB 表页在不同值筛选中增加类别分布。总计与各组次数来自同一条只读聚合，保留原排序规则及精确原值，勾选后可与原筛选取交集。D09 增加 MySQL 和 MariaDB 表级类别分布。

2026-11-11 源码增量。SQLite 和 PostgreSQL 表页可在不同值筛选中显示类别分布。每个候选同时显示次数、占比和条形，并汇总未返回分组。当前筛选和窗口搜索共同限定统计范围，原值可继续加入筛选草稿。D09 增加 SQLite 和 PostgreSQL 表级类别分布。

2026-11-11 源码增量。PostgreSQL 表和视图的「字段概况」支持全筛选日期分布，按日、月或年聚合 DATE 和 TIMESTAMP，保留公元前日期、扩展年份及带时区时间戳的会话日历语义。D09 增加 PostgreSQL 表级日期分布。

2026-11-11 源码增量。MySQL／MariaDB 表和视图的「表数据统计」支持全筛选日期分布，服务器按日、月或年聚合 DATE、DATETIME 和 TIMESTAMP。单列显示 NULL 和无法归组的日期，TIMESTAMP 显示分组时区。D09 增加 MySQL／MariaDB 表级日期分布。

2026-11-11 源码增量。SQLite 表和视图的「字段概况」支持已应用筛选范围的日期分布。独立只读快照在数据库内按日、月或年聚合，保留原存储类型和日期语义。D09 增加表级日期分布。

2026-11-11 源码增量。查询结果和固定快照的列统计可按日、月、年查看日历分布，沿用当前筛选及勾选范围。MySQL、MariaDB、PostgreSQL 日期和时间戳以及 SQLite 的 ISO 日期文本参与分组，NULL 与无法归组的值单独计数。D09 增加结果日期分布。[Navicat 数据剖析](https://help.navicat.com/hc/en-us/articles/46711325532697-How-to-use-the-Data-Profiling-feature-to-analyze-data)

2026-11-11 源码增量。MySQL 和 MariaDB 查询页可按实际执行的命令查看 Performance Schema 阶段与耗时。通过独立连接核对物理线程及当前语句事件，不改动服务器采集配置。Q02 增加服务端阶段诊断。[Navicat 查询结果](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html#show-query-profiling-and-status)

2026-11-11 源码增量。MySQL 和 MariaDB 的查询取消或异常拒绝后保留执行状态，通过有界临时任务事件交付。已完成前缀与被中断命令按各自回执显示，新执行清除旧状态。Q02 的取消诊断范围增加。

2026-11-11 源码增量。MySQL 和 MariaDB 查询页可显式采集逐条命令的客户端耗时和协议收发字节。覆盖首错停止、遇错继续与参数执行，独立于警告和结果行保留上限。Q02 的执行诊断范围增加。[Navicat 查询结果](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/query_results.html)

2026-11-11 源码增量。固定结果支持重命名、按原名称或新名称搜索，并展示执行耗时和 SQL 摘要。重命名保留原快照与网格状态，显式另存时保留新名称。Q04 的固定结果管理范围增加。

2026-11-11 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的结果导航同时搜索本次执行和当前查询内的固定快照，可按来源过滤。固定快照保留原结果名称，重跑后可按名称、字段或附带的 SQL 预览找回。Q02 仍为部分覆盖，Q04 的导航范围增加。

2026-11-11 源码增量。PostgreSQL `XMLTABLE` 支持声明列及位置别名补全，表别名可高亮、跳转和重命名。命名空间 URI、行和列 XPath、文档及默认值表达式沿用前序来源作用域。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL `JSON_TABLE` 的显式列、嵌套列和序号列可离线补全，来源别名支持高亮、跳转和重命名。文档及 PASSING 值沿用前序来源作用域。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 表函数和 `ROWS FROM` 使用位置列别名时，字段补全保留显式别名，并用返回列顺序确认仍可使用的原列名和序号列。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 表函数的返回列可通过只读目录补全，覆盖 `RETURNS TABLE`、复合返回类型和确定的标量列名。遇到重载仅显示各候选共有的唯一列，显式列定义仍可离线使用。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL MERGE 提示目标关系、USING 来源表与 CTE，并支持 JOIN／ROWS FROM 的表函数及表达式函数签名。目标目录过滤确定不支持的关系类型和规则。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL MERGE 字段补全覆盖来源 JOIN、ON、WHEN 条件、写入动作和 RETURNING。局部投影可离线补全，物理目标列继续使用只读目录。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 表函数字段补全直接使用显式列定义、位置别名和序号列，支持 `ROWS FROM`、派生表、CTE 及 UPDATE FROM／DELETE USING。只含本地声明的限定字段补全可离线使用。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 局部引用编辑支持带类型列定义的表函数和 `ROWS FROM`，识别 `WITH ORDINALITY`、函数默认关系名和外层别名，覆盖 SELECT、写入语句的读取来源及 MERGE。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL MERGE 的局部引用编辑扩展到 JOIN 和常用表函数来源，识别 JOIN 内部条件、整体别名、USING 合并列别名及 LATERAL 关联。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 查询编辑器支持单表和子查询来源的 MERGE 局部引用高亮、跳转与重命名，按 ON、各 WHEN 分支和 RETURNING 的作用域识别别名与 CTE。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 局部引用高亮、跳转和重命名覆盖 INSERT，区分来源查询、ON CONFLICT 的索引与更新表达式、RETURNING，并保护隐式 excluded 关系。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 局部引用高亮、导航和重命名扩展到 UPDATE 与 DELETE，识别目标别名、FROM／USING 来源、写入 CTE 及 RETURNING 的显式 OLD／NEW 别名。SET 左侧的复合字段保持独立。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 查询编辑器支持 F2 重命名 SELECT 的局部别名和 CTE。同名的已确认独立绑定分别处理，名称冲突或未确认的同名词会阻止修改。一次撤销可恢复整组修改。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 查询编辑器支持用 F12 跳转到 SELECT 局部别名或 CTE 的声明，并用 Shift+F12 查看同一绑定的引用。导航可离线使用。Q01 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 查询编辑器接入局部 SQL 引用高亮，覆盖 SELECT 中的关系别名和 CTE，按查询块、LATERAL、JOIN 及集合分支解析。离线时仅标记两种字符串模式均确认的绑定。Q01 仍为部分覆盖。

2026-11-11 源码增量。MySQL、MariaDB 和 SQLite 查询编辑器可开启局部 SQL 引用高亮，按作用域区分同名别名，分别标出声明和引用。设置默认关闭，不修改 SQL。Q01 仍为部分覆盖。

2026-11-11 源码增量。SQLite 查询页的片段库和名称补全使用专属内置模板，双引号标识符及 `EXPLAIN QUERY PLAN`；用户片段正文保持原样。Q01、Q03 仍为部分覆盖。

2026-11-11 源码增量。多结果查询可按结果附带的 SQL 预览搜索，列表显示有界语句摘要；明确预览可能截断，保留名称、字段和序号导航。Q02 仍为部分覆盖。

2026-11-11 源码增量。查询结果 SQL 查看器可在原执行范围仍有效时展开完整原语句，分段并查找全文。来源失效时继续使用已有回执预览。Q02 仍为部分覆盖。

2026-11-11 源码增量。查询结果可从可核验的原编辑器范围提取完整语句，选择目标连接和库后打开为独立草稿。参数保留模板，MySQL 系例程保留客户端分隔边界。Q02 和 Q03 仍为部分覆盖。

2026-11-11 源码增量。保存查询库和本地全文搜索可沿已应用筛选跳过空批，停在下一批匹配或失败明细。列表保持跨批勾选，全文搜索继续累积原有命中。Q03 仍为部分覆盖。

2026-11-11 源码增量。执行历史可沿已应用的筛选跳过空批，停在下一批匹配或失败明细。保留逐批读取、跨批勾选及连续读取上限。Q03 仍为部分覆盖。

2026-11-11 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的多结果查询支持按序号、结果名和输出字段查找，直接切换本次已返回的结果集。Q02 仍为部分覆盖。

2026-11-11 源码增量。四种数据库表页、查询结果和离线快照可从列标题打开该列统计。表页在显式开始后统计已应用筛选范围，结果与快照沿用本地统计和已勾选范围。

2026-11-11 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表页可从列标题打开不同值筛选，预选该列并沿用已应用的查询范围。只有明确读取才加载候选。D01 仍按实际验收范围记录。

2026-11-11 源码增量。执行历史支持一键应用今天、昨天、最近 1 小时和最近 24 小时，和当前来源、状态、耗时及正文条件组合。续页与刷新沿用已选时间端点。Q03 仍为部分覆盖。

2026-11-11 源码增量。保存查询对比可明确将保存版本载入原标签，应用前核对草稿、保存摘要和来源上下文，并保留正文撤销。Q03 仍为部分覆盖。

2026-11-11 源码增量。查询库可对比保存正文与已打开草稿，使用原记录摘要核对正文，并可继续独立打开保存版本。Q03 仍为部分覆盖。

2026-11-11 源码增量。保存查询的全文搜索可直接切回已有草稿，与查询库列表共用标签和连接身份复核。新开标签仍可按命中位置导航。Q03 仍为部分覆盖。

2026-11-11 源码增量。保存查询卡片可直接切回已有的查询标签，按原记录身份和选定连接匹配，保留草稿、结果和会话。Q03 仍为部分覆盖。

2026-11-11 源码增量。MySQL 和 MariaDB 可从查询结果定位到原编辑器中的实际语句，补齐 PostgreSQL 和 SQLite 已有的工作流。多结果 CALL 按原调用范围定位，参数只使用原模板位置。Q02 仍为部分覆盖。

2026-11-11 源码增量。表页及支持本地排序的结果网格可从列标题一次清除全部排序，包含隐藏列。表页继续使用已应用的筛选，结果网格在本地恢复原行顺序。[使用手册](user-guide.md#从列标题排序)

2026-11-11 源码增量。表页可从列标题直接为当前列新建筛选条件草稿，保留原筛选、记录和未完成输入。D01 已验范围增加。[使用手册](user-guide.md#清除表页筛选)

2026-11-11 源码增量。表页单行筛选输入支持 Enter 提交。PostgreSQL 快速筛选可清空输入后直接恢复无筛选状态，SQLite 沿用原筛选排序应用与记录草稿保护。D01 已验范围增加。[使用手册](user-guide.md#用键盘应用表格筛选和排序)

2026-11-11 源码增量。四种数据库的表页可从工具栏清除筛选并重新读取第一页，保留已应用的排序和页长，沿用记录草稿保护。D01 已验范围增加。[使用手册](user-guide.md#清除表页筛选)

2026-11-11 源码增量。四种数据库的表格视图提供列显隐侧栏，可搜索字段、逐列勾选或恢复全部列。变更沿用表布局草稿和保存入口，保留行勾选及原数据。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#edit-records)

2026-11-11 源码增量。四种数据库在表页底部提供可开关的 SQL 历史面板，查看时仍可浏览数据。历史记录成功分页及随页计数、未完成读取已经尝试投递的模板，以及集中提交尝试投递的参数化 SQL、事务控制语句和回执状态。历史省略参数值和错误原文并只在当前表页内存保留。D08 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html#view-history)

2026-11-11 源码增量。四种数据库的表页记录表单可选择摘要字段并从本页列表直接跳到某条记录。SQLite 只读行详情也可使用。页内切换沿用各数据库的原输入保护与暂存流程。D04 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。四种数据库的表页、查询结果和离线快照支持从数据列标题独立缩放网格，调整字号与虚拟行高，保留列宽和原数据状态。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。四种数据库的查询标签支持按 `F6` 或从「查看」在 SQL 编辑器与当前结果间切换焦点。仅结果布局返回编辑器时恢复原分栏，保留 SQL 选区和当前结果。Q02 仍为部分覆盖。

2026-11-11 源码增量。四库查询结果和离线快照的查找栏可搜索可见字段名或别名，支持空结果、重名标题、高亮及按可见位置跳转。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。四库表页、查询结果和离线快照的查找面板支持增量和手动模式切换，查询结果在输入法组词期间暂停扫描。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。表页、查询结果和离线快照统一支持拖动数据列标题重排，以及通过标题菜单左移或右移。重排按原列身份保留宽度及有效的查询结果整理规则。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。表页、查询结果及离线快照可从列标题隐藏当前列或恢复显示全部列，保留布局顺序和宽度并保护最后一列。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。表页、查询结果及离线快照可从行、列标题复制纯数据或含列名的数据。复用已加载网格、行勾选和内部类型化粘贴格式。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。四种数据库的表页和已有原行 SQL 能力的 PostgreSQL 查询结果新增列标题复制 INSERT 或 UPDATE。按勾选行或当前网格全部已显示行生成整行 SQL，空结果不显示这两项。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-11 源码增量。四种数据库的表页及已有原行 SQL 能力的 PostgreSQL 查询结果可从数据格菜单复制 INSERT 或 UPDATE。单格使用所在行，矩形选区使用覆盖的整行，范围独立于行勾选。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。四种数据库的表页可从行标题复制 INSERT 或 UPDATE SQL。点中已勾选行时使用当前勾选，未勾选行只复制该行。已有原行 SQL 能力的 PostgreSQL 查询结果沿用同一入口。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。SQLite 普通表可在网格切换真实 ROWID 的只读末列。值随同一分页快照读取并保留 64 位精度，独立于声明字段、编辑及导出。D06、R02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。表页的列标题菜单可切换四种数据库的字段类型，以及 MySQL、MariaDB 和 PostgreSQL 的字段注释。开关与工具栏共用，SQLite 只读视图也可切换类型。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。表页、查询结果和离线快照可从行侧勾选格或 SQLite 行号菜单直接设置当前网格的精确行高，保留勾选和列宽。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。表页、查询结果和离线快照的列布局支持精确设置网格行高，保留三档快捷预设，表页沿用对象布局保存。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。表页、查询结果和离线快照可从列标题菜单为当前列输入精确像素宽度，同名列按各自原列键区分。沿用既有布局和保存流程。D06 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。表页、查询结果和离线快照可在数据格按 Ctrl+A／⌘A 切换全部可见单元格选区，或从数据格菜单选中。当前页虚拟滚动的行纳入选区，保留行勾选与活动格。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。四种数据库的表页、查询结果和离线快照可从矩形菜单仅复制选区列名，按可见列顺序保留重复及空名称。对应 Navicat 数据编辑器的选中单元格仅复制字段名操作。D02 仍为部分覆盖。[Navicat 数据编辑器手册](https://www.navicat.com/manual/online_manual/en/navicat_18/win_manual/data_rdbms.html)

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查询构建器可为分组字段单独设置输出别名。原字段继续用于 GROUP BY、HAVING 和排序。别名随设计保存，并进入查询及视图输出。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查询构建器新增不同值合计与平均（SUM DISTINCT、AVG DISTINCT），可与普通聚合并列使用，支持 HAVING、汇总排序、保存设计及视图。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查询构建器可直接复制完整预览 SQL，或保存为绑定原连接及数据库的本地查询并选填分组。保存前复核来源，完成后继续留在原设计。O04 与 Q03 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的手动查询构建器支持在任一步配置 CROSS JOIN，与普通 JOIN 混用。交叉连接无需 ON；切换时确认清除已有条件。保存设计、预览及生成视图沿用同一连接语义。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL 与 MariaDB 的单表和 JOIN 构建器可跨来源调整明细输出顺序并设置列别名。筛选、排序和 JOIN 仍绑定原字段。输出设计随本地方案保存，预览、独立查询及视图沿用同一投影。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可视化查询构建器可设置行偏移，兼容明细、汇总、单表与关联设计。偏移随本地设计保存，预览、独立查询和视图沿用同一 SQL。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 单表和 JOIN 查询构建器支持各自独立的嵌套 WHERE 与 HAVING，沿用存储类型、条件启停和 32 条上限。分组随本地设计保存，预览、独立查询及视图使用同一 SQL。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 与 PostgreSQL 查询构建器的明细输出可重排列顺序并设置列别名。预览、独立查询和视图使用同一投影；筛选和排序继续绑定原字段。单表和 JOIN 设计均可保存并恢复投影。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 与 PostgreSQL 的可视化 JOIN 可读取待加入表与已有别名之间的双向外键，将有序复合字段填入可编辑的 ON 比较。多条候选须明确选择，选中后再次复核。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 查询构建器可在 `main` 中对表或视图配置多表 JOIN，支持四种连接、重复来源、嵌套 ON、按存储类型筛选、本地设计、预览、查询计划及生成视图。打开查询、预览及创建视图前在同一只读快照核对各来源。O04 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL 多表查询构建器可为每步 JOIN 单独配置嵌套 ON，组合 AND、OR 及字段比较。条件增删保留已有分组关系，取消分组不修改预览，保存和恢复沿用原设计入口。O04 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL 多表 JOIN 设计可按名保存在本机，并按原连接、数据库和起始来源恢复。恢复在同一只读事务中重新读取全部来源，保留关联顺序及明细和汇总配置，字段缺失时保留当前草稿。O04 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL 构建器可在同库按顺序加入最多八张表或视图，支持跨 schema、重复来源、内外连接和多字段 ON 比较。已加入来源可参与筛选、分组、聚合、排序和数据／计划预览，独立查询及视图创建沿用原入口。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 和 PostgreSQL 的单表查询设计可按名保存在本机，恢复时重读来源结构。保存包含明细和汇总模式，旧版 MySQL／MariaDB 设计仍从原存储读取。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 和 PostgreSQL 单表构建器可将明细或汇总查询直接带入普通视图编辑器，保留 HAVING、排序和行数上限。打开编辑器及提交前复核来源，关闭后返回原设计。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 和 PostgreSQL 单表构建器支持对分组字段及聚合结果应用 HAVING，SQLite 保留按存储类型的条件，PostgreSQL 支持嵌套组合。聚合改名时沿用原条件，移除输出后要求重选或删除条件。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 和 PostgreSQL 单表构建器支持 GROUP BY、全体汇总、七种聚合、别名与汇总排序。WHERE、只读数据预览、执行计划和独立草稿沿用各引擎原流程，切回明细恢复独立设计。O04 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL 的「新建查询 → 可视化构建查询」可按 schema 搜索表或视图，配置投影、嵌套筛选、多列排序及 NULL 位置、DISTINCT 和 LIMIT。独立只读事务提供数据预览与估算计划，打开草稿前重新核对来源结构。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite 的「新建查询 → 可视化构建查询」可直接选取 `main` 的表或视图，配置投影、按存储类型筛选、多列排序、DISTINCT 和 LIMIT。独立只读连接提供数据预览与 SQLite 查询计划，打开独立草稿前重新核对来源结构。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 的单表和 JOIN 构建器可将当前设计直接带入起始库的视图编辑器。先复核相关表结构，视图定义保留排序和 LIMIT，取消编辑可返回原查询设计。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 的单表查询设计可按名保存在本机，并按同一连接和起始表恢复、覆盖或删除。恢复重新核对表结构。单表与手动 JOIN 的设计分开保存，旧 JOIN 设计仍可读取。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 的「新建查询 → 可视化构建查询」支持单表模式。可选列、组合 WHERE、多列排序、DISTINCT、分组聚合和 HAVING，预览数据与估算计划，打开前重新核对真实表结构。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 的「新建查询」可按所选数据库读取普通表目录，从起始表直接进入可视化 JOIN 构建器，无需先打开数据页。构建完成后独立打开绑定起始库的查询草稿。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB JOIN 构建器支持在独立只读连接查看当前设计的估算执行计划。引擎重核目录并使用 `EXPLAIN`，支持树形、原始输出和文本计划。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB JOIN 构建器可在独立只读连接预览最多 100 行。引擎重核所有表结构并编译当前设计，修改草稿后旧结果失效。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 手动 JOIN 的各步骤可独立选择 AND、OR 或嵌套 ON 分组，随本地设计保存。外连接的仅未匹配筛选兼容 OR 分支。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 多表 JOIN 的同一 ON 可组合来自多张已加入表的字段比较。旧本地设计继续按原步骤来源恢复。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 手动多表 JOIN 可按名保存、恢复、覆盖和删除本地设计。恢复按原连接和起始表定位，重读全部表结构后恢复可编辑配置。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 多表 JOIN 的追加表字段可用于 WHERE、ORDER BY、GROUP BY、聚合及 HAVING。字段按表别名绑定，换表前先解除已有引用。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 手动 JOIN 可在同一连接按顺序关联最多八张普通表，追加步骤可指向任一先前别名，支持跨库、同表复用和独立选列。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 手动两表 JOIN 可为每对字段选择六种比较符，组合有效期、区间或阈值条件。外连接可筛选仅未匹配行。O04 仍为部分覆盖。

2026-11-10 源码增量。SQLite、MySQL／MariaDB、PostgreSQL 可从查询选区或当前语句打开同库普通视图设计。沿用各数据库的创建确认，并保留原查询。

2026-11-10 源码增量。MySQL／MariaDB 可在当前表和同连接的任意普通表之间手动配置两表 JOIN。支持跨库、等值字段对、现有选列／过滤／排序／聚合和独立查询草稿。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 表关系图可从外键详情配置 JOIN。沿图上所选边核对实际子表和父表，固定复合映射后进入现有构建器。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 可从父表的入向外键目录进入 JOIN 构建器。支持可见目录分页，无需选中记录，默认保留父表行，打开草稿前复核真实子表外键及双方结构。O04 仍为部分覆盖。

2026-11-10 源码增量。MySQL／MariaDB 外键 JOIN 可保留父表全部行，LEFT 和 RIGHT 可仅保留未匹配行。按完整复合外键判断匹配，已有 WHERE 条件继续应用。O04 仍为部分覆盖。

2026-11-10 源码增量。左侧对象树可拖放到当前查询正文，按鼠标落点插入 SQL 限定名。保留原选中文字，支持一步撤销，原行或原查询失效时取消拖放。Q01 仍为部分覆盖。

2026-11-10 源码增量。左侧对象树可将 SQL 限定名直接插入当前查询的原选区或光标处，四种方言共用一次可撤销的编辑。原查询和对象上下文变化时作废，PostgreSQL 限于同库。Q01 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的左侧对象树及中央对象列表可复制对象原名与 SQL 限定名。按右键目标及方言逐段引用，PostgreSQL 使用对象 schema，例程复制调用名称。W02 仍为部分覆盖。

2026-11-10 源码增量。查询结果、固定结果和离线快照可从列标题进入本地单列查找。列重排后继续按原列身份定位，同名列分别匹配，切列沿用当前查找条件。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页可从列标题菜单在此列查找，沿用本页查找面板和原查找词，并按当前可见列精确定位。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的筛选 SELECT 预览可直接复制完整 SQL，并继续调整字段或打开独立草稿。复制时复核原表页与预览，使用已应用条件。D01 的新行为进入源码验收。

2026-11-10 源码增量。表数据、查询结果和离线快照可从列标题菜单复制单列原名，来源方言明确时可复制相应 SQL 引用。复用网格菜单的列身份与剪贴板保护。D02 仍为部分覆盖。

2026-11-10 源码增量。「查找已打开标签」可按标签栏顺序或最近使用排序。排序与全文条件组合，未访问标签保留相对顺序，排序切换保留已选目标。W01 的新行为进入源码验收。

2026-11-10 源码增量。工作台支持快捷键和「窗口」菜单切回上次使用的标签。查询、表数据和对象浏览共用本次运行的访问顺序，重排不改变记录，关闭或换绑会撤销原标签身份。W01 的新行为进入源码验收。

2026-11-10 源码增量。「窗口」菜单可从任意页面关闭所有未固定标签，包括查询、表数据和对象浏览。按原顺序逐项处理草稿和未提交修改，取消、失败或遇到活动作业时停止。W01 的新行为进入源码验收。

2026-11-10 源码增量。常用查询标签可固定在原位置，固定状态随工作台恢复。直接关闭和按范围批量关闭均保护已固定查询，取消固定后恢复常规关闭流程。Q03、W01 仍为部分覆盖。

2026-11-10 源码增量。查询标签可通过标签菜单或原生「窗口」菜单重命名。名称随工作台保存，并参与已打开标签搜索。Q03、W01 仍为部分覆盖。

2026-11-10 源码增量。「窗口」菜单可查看本次运行中保留的查询草稿，核对连接、默认库及正文摘要后任选一份重开。原快捷键继续重开最近一份。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询库可直接导入 SQL ZIP，按条目名创建独立查询，可统一选择分组、连接和默认库。先校验整包条目、大小、校验码和编码，再一次写入。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询可将当前已应用筛选的全部匹配脚本归档为 SQL ZIP，支持层级分组和子组范围、收藏、默认库以及现有排序。Q03 仍为部分覆盖。

2026-11-10 源码增量。执行历史可将当前已应用筛选的全部匹配记录按浏览顺序打包为 SQL ZIP，保存前显示准确条数。保留完整正文及选定编码，来源变化、损坏或超限时停止。Q03 仍为部分覆盖。

2026-11-10 源码增量。执行历史可按执行时记录的默认库筛选，与来源、时间、耗时和正文条件组合。清理当前筛选时沿用同一条件，并在预览中列出执行库范围。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询库可按原默认库上下文筛选，区分准确库名、明确无库、未知和旧版未核实记录，并沿用分组、来源和全文条件分页。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询库可按最近打开浏览最近使用的脚本，覆盖查询库单条与批量打开以及全文搜索打开。记录在标签发布后保存，支持跨页筛选与客户端重启。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询库可收藏常用脚本，并组合「仅显示收藏」、分组、来源和全文条件分页。收藏绑定原查询编号，标记独立保存，删除查询时一并清理。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询支持跨页勾选后批量复制，逐条命名并沿用各自原分组或选择统一目标。副本全部落盘后自动选中，便于继续改绑。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询支持跨页勾选并批量更改连接和默认库，也可明确设为未绑定。原记录摘要与连接修订同事务核对，保留正文及分组。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询库导入 SQL 文件时可为整批选择已有连接和明确的默认数据库。连接上下文、正文与可选分组同事务写入，配置变化时停止导入。Q03 仍为部分覆盖。

2026-11-10 源码增量。空工作区和对象页可从原生「文件」菜单浏览、移除最近 SQL 文件记录，并在选定连接和数据库后重开原文件。Q03 仍为部分覆盖。

2026-11-10 源码增量。已有连接配置时，空工作区和对象页可从原生「文件」菜单直接打开 SQL 文件，先明确选择查询目标与编码。读取完成后一次发布正文和文件关联，取消不留下空标签。Q03 仍为部分覆盖。

2026-11-10 源码增量。保存查询库批量导入 SQL 文件时可直接选择目标分组。原文和分组成员同事务写入，目标过期时拒绝整批导入。Q03 仍为部分覆盖。

2026-11-10 源码增量。查询编辑器可从「编辑」或右键菜单在精确选区内查找与替换，支持增量匹配、部分跨行选区、多行字面查找、正则、整词、多行替换和一步撤销。打开后可直接输入，用 Enter 或 Shift+Enter 循环导航，预览突出当前及附近匹配并标记零宽命中。可将全部可独立表示的命中交回查询编辑器进行多光标编辑。单处替换后保留面板并从当前位置之后继续，到末尾等待用户决定是否回到前面的匹配。原选区失效时清除匹配。Q01 仍为部分覆盖。

2026-11-10 源码增量。查询编辑器可带选项格式化原选区或全文，支持仅本次应用或同步保存全局偏好。Q01 仍为部分覆盖。

2026-11-10 源码增量。SQL 格式化偏好可从查询菜单直达，并可调整括号内表达式的单行宽度。MySQL、MariaDB、PostgreSQL 和 SQLite 共用宽度，保存设置后在下次格式化时生效。Q01 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询编辑器可压缩选区或全文，保留方言敏感词法和单次撤销。Q01 仍为部分覆盖。[压缩 SQL](user-guide.md#压缩-sql)

2026-11-10 源码增量。保存查询的外部编辑可跨窗口恢复和客户端重启继续。重新读取后才能写回，已写回的记录只恢复副本清理。Q03 仍为部分覆盖。[外部编辑恢复](user-guide.md#在外部编辑器修改保存查询)

2026-11-10 源码增量。保存查询列表可将原记录交给配置的外部编辑器，预览改动后按原记录和文件摘要写回，只替换 SQL 正文。Q03 的查询库工作流已扩展。[在外部编辑器修改保存查询](user-guide.md#在外部编辑器修改保存查询)

2026-11-10 源码增量。可在本机选择外部 SQL 编辑器，重启后从已关联查询标签将磁盘文件交给该应用。Q03 的外部文件工作流已扩展。[外部编辑器使用说明](user-guide.md#配置外部-sql-编辑器)

2026-11-10 源码增量。关联 SQL 文件可在系统默认应用中打开磁盘版本，也可在文件管理器中定位。主进程核对文件身份，保留标签草稿和现有保存流程。Q03 仍为部分覆盖。[用默认应用打开或定位关联文件](user-guide.md#用默认应用打开或定位关联文件)

2026-11-10 源码增量。查询编辑器支持独立字号缩放和重置，同窗口各标签互相隔离，正文及撤销保留。Q01 的编辑流程已扩展。

2026-11-10 源码增量。查询编辑器提供带引号复制，支持 JavaScript／TypeScript、Python 和 Java 字符串预览，按原选区复核后复制。Q01 的编辑流程已扩展。

2026-11-10 源码增量。查询编辑器支持本次运行的 SQL 剪贴板栈，提供最近复制和剪切的文本预览、原选区粘贴及一步撤销。Q01 的编辑流程已扩展。

2026-11-10 源码增量。执行历史可跨批勾选，逐条确认目标连接并一次打开独立查询草稿。沿用原连接时保留执行上下文，替代连接要求重新确认默认库。Q03 的历史复用流程已扩展。

2026-11-10 源码增量。保存查询支持跨页勾选并批量打开独立查询标签，逐条选择连接、核对原文摘要及默认库状态，统一发布标签。Q03 的保存查询复用流程已扩展。

2026-11-10 源码增量。执行历史可跨批勾选并一次保存为多条命名查询，统一选分组，逐条保留可用的原执行上下文。全部记录和分组成员同事务保存。Q03 的历史复用流程已扩展。

2026-11-10 源码增量。查询固定结果及离线快照支持手动配对异名或重名列，按各侧内部键保持一对一和类型校验。差异明细及报告保留双方字段身份。Q04 的对比工作流已扩展。

2026-11-10 源码增量。查询固定结果和全局离线快照可按两侧唯一同名列对齐后比较，支持不同列顺序、内部键和列数。仅共同列参与差异，默认仍按完整列定义严格比较。Q04 的对比工作流已扩展。

2026-11-10 源码增量。查询结果与全局离线快照可按当前显示的行、可见列及顺序另存独立结果快照，保留来源 SQL 和原格式，继续提供原范围保存。Q04 的文件工作流已扩展。

2026-11-10 源码增量。查询结果与全局离线快照可直接临时显示或隐藏勾选行，沿用已有排序、筛选与可见结果导出，可恢复原显示范围。D06 仍为部分覆盖。

2026-11-10 源码增量。普通查询结果及全局离线快照可限定勾选行查找、定位和高亮，支持在勾选范围内生成匹配视图。D06 仍为部分覆盖。

2026-11-10 源码增量。SQLite 表页可限定本页勾选行查找、定位和替换预览，只读表和视图也可限定勾选行查找。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB 和 PostgreSQL 表页可将查找、定位与替换预览限定在本页勾选行，继续沿用本页草稿和原提交入口。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可编辑查询结果支持仅在勾选行中查找和替换。更改勾选会撤销旧预览。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可编辑查询结果可按开头或结尾预览替换，沿原字段校验与事务提交。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果与全局离线快照可将单列字面查找、SQL NULL 和空字符串带入本地筛选草稿，保留已有条件。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果与全局离线快照可从非空文本格直接生成开头、结尾及对应的否定筛选草稿。条件保留原文和换行，应用范围为已返回的行。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果与全局离线快照支持开头、结尾字面查找，可定位、批量勾选及只显示匹配行。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页查找及替换预览支持开头和结尾匹配。单列字面前后缀可带入全表筛选草稿。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页可将单列查找带入全表筛选草稿，支持字面包含、整格文本、空文本和 SQL NULL。D06 仍为部分覆盖。

2026-11-10 源码修复。SQLite 表和视图在紧凑窗口中按行高为数据网格保留空间，分页栏固定在底部。筛选和工具条可滚动，展开筛选时仍能从原格继续添加条件。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 表页可从文本原格或筛选编辑器创建字面开头、结尾及否定条件，按全表范围筛选。D06 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL `UUID`、`INET` 和 `CIDR` 可用于查询结果和离线快照的本地比较，表页可从原格及勾选记录生成区间条件。D06 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL `INTERVAL` 的四种输出格式可用于查询结果及离线快照的精确比较。表页支持从时长原格或两条勾选记录生成全表筛选条件。D06 仍为部分覆盖。

2026-11-10 源码增量。PostgreSQL 查询结果和离线快照支持 ISO 日期时间的本地排序、条件筛选和区间端点，按微秒和明确偏移比较。表页区间快捷入口也可排序带时区端点。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 可编辑表页支持用指定文字替换单处或本页全部可写空文本，沿用原草稿及明确提交。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 表页支持独立查找空字符串，可定位、高亮或勾选匹配行，与 SQL NULL、空白文字和空二进制区分。D06 仍为部分覆盖。

2026-11-10 源码增量。SQLite 只读表和视图可按当前页可见字段查找、定位和高亮，并可批量勾选或取消本页匹配行。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 可在表页查找完成后批量勾选或取消本页匹配行，保留其它勾选。SQLite 沿用可编辑页查找范围，PostgreSQL 字段名查找没有行操作。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页可从本页勾选的两条记录取活动列原值，生成区间内或区间外全表筛选条件；两条记录可不相邻。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页可从同列两格生成区间内或区间外全表筛选条件，先核对上下界再应用。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果和离线快照可从同列两格或两条勾选行生成双端区间草稿，按原类型确定上下界并保留精度。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页可从未修改的有序原格生成严格或含端点的全表筛选条件，复用分页及导出的已有类型和精度规则。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果与离线快照可从可比较的数值和日期时间格生成严格或含端点的本地筛选边界，原值精度及 SQLite 类型保持。D06 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照支持按当前显示行号、可见列名或序号定位，保留勾选，模态内定位不会传给背景工作区。D06 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照支持调整列显隐、顺序、冻结、列宽和行高。网格及数据文件导出采用可见列，完整快照与已有筛选排序保持。D06 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照支持只读行详情、字段搜索、记录树和整行 JSON。可按当前显示范围翻行并保留同名列和原值。D04 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照支持撤销和重做已应用的排序与筛选，保留查找匹配范围；另存和重开保持原始快照。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的表页可从非空文本格生成字面包含及不包含条件，确认后查询全表范围。已有分页和导出沿用相同条件编译。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果和全局离线快照可从非空文本格生成字面包含或不包含条件，先审阅草稿再本地应用。D06 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照支持从原单元格生成筛选草稿，并对显示或勾选范围进行列统计、常见值分析及派生筛选。D06 与 D09 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照可从网格菜单导出当前矩形，冻结排序及筛选后的可见行列，使用既有数据文件导出流程。Q05 仍为部分覆盖。

2026-11-10 源码增量。全局离线快照支持单列选区原值的包含或排除筛选，可从右键或键盘进入草稿。应用后保留排序，另存仍保留原快照。D06 仍为部分覆盖。

2026-11-10 源码增量。在线查询结果和全局离线快照可从当前列的勾选行生成包含或排除原值的本地筛选草稿。应用时与既有条件组合，快照另存仍保留完整原结果。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果支持从单列选区排除原值，未选 NULL 和 SQLite 的其它存储类型仍可保留，沿用本地筛选草稿及整理撤销。D06 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 表页可用单列选区原值生成包含或排除条件，明确应用后读取服务器匹配范围。D06 仍为部分覆盖。

2026-11-10 源码增量。查询结果可从单列选区直接提取原值并追加到筛选草稿，保留排序、原值类型和整理撤销。D06 仍为部分覆盖。

2026-11-10 源码增量。四种数据库的可编辑表页与查询结果支持仅用常量填充选区中的 SQL NULL，保留非空值和草稿 DEFAULT，沿用一步撤销及查询预览确认。D02 仍为部分覆盖。

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可编辑表页及查询结果可对单列填充整数序列，按显示顺序计算起始值与步长，保留 64 位精度并检查目标字段范围。表页可一步撤销，查询结果沿用预览和事务提交。D02 仍为部分覆盖。

2026-11-10 源码修复。PostgreSQL 表页在紧凑窗口保留可操作的数据网格，批量工具和草稿区空间不足时可滚动，避免遮挡数据格和勾选框。D02 仍为部分覆盖。

2026-11-10 源码增量。表页和查询结果可从列标题或数据格菜单选中整列或整行的单元格。范围按当前页、查询结果的显示行和可见列计算，保留原行勾选，接入已有复制与导出。D02 仍为部分覆盖。

2026-11-10 源码增量。可编辑表页和查询结果的选区右键菜单可按所选行列直接向四个方向填充，多行选区支持 Ctrl+D／⌘D 向下填充。表页沿用一步暂存与撤销，查询结果沿用修改预览和事务提交。D02 仍为部分覆盖。

2026-11-09 源码增量。查询结果可暂时只显示完整查找的匹配行，保留原排序和筛选顺序及 SQLite 存储类型，导出按当前视图取值。D06、Q05 仍为部分覆盖。

2026-11-09 源码增量。查找完成后可批量勾选或取消匹配行，保留其它勾选，沿用已返回结果的复制及导出。D06、Q05 仍为部分覆盖。

2026-11-09 源码增量。已返回的查询结果可按列用正则查找。独立线程分批匹配完整标量，超时终止并清除本次命中。D06 仍为部分覆盖。

2026-11-09 源码增量。查询结果查找支持整格匹配、SQL NULL 和空字符串，沿用可见列范围、高亮及虚拟网格定位。D06 仍为部分覆盖。

2026-11-09 源码增量。查询结果查找可限定在一个可见列，同名列按位置区分，高亮及跳转保留当前布局的真实坐标。D06 仍为部分覆盖。

2026-11-09 源码增量。语句目录可把勾选语句按原序分别打开为独立查询，整批核对容量后才建立标签。Q01、Q03 仍为部分覆盖。

2026-11-09 源码增量。语句目录可跨页全选或取消当前搜索命中，并显示筛选之外仍被勾选的条数。Q01、Q03 仍为部分覆盖。

2026-11-09 源码增量。四种数据库的查询编辑器可切换明确选中的 SQL 块注释，支持菜单、右键、快捷键及一次撤销，保护会提前闭合的标记和 MySQL／MariaDB 指令。Q01 仍为部分覆盖。

2026-11-09 源码增量。PostgreSQL 查询编辑器右键菜单可切换行注释、转换选区大小写，以及复制、移动和删除整行。编辑可逐次撤销。Q01 仍为部分覆盖。

2026-11-09 源码增量。从查询编辑器、语句目录或执行历史新建命名查询时，可直接选定已有的层级分组。新条目与分组关系一起落盘，旧分组选择会拒绝保存。Q03 仍为部分覆盖。

2026-11-09 源码增量。语句导航可将勾选语句按原序保存为查询库中的独立命名查询，保留原连接和已确定的数据库。Q01、Q03 仍为部分覆盖。

2026-11-09 源码增量。语句导航可将勾选的语句按原序另存为 SQL 文件，支持 UTF-8、UTF-16LE 和 GB18030。Q01、Q03 仍为部分覆盖。

2026-11-09 源码增量。语句导航在搜索和翻页后保留勾选，可按原顺序复制纯文本或打开独立查询草稿。Q01、Q03 仍为部分覆盖。

2026-11-09 源码增量。查询页可从光标位置解析当前语句并打开独立草稿，覆盖 MySQL、MariaDB、SQLite 和 PostgreSQL。保留原库上下文与所需客户端分隔符。Q01、Q03 仍为部分覆盖。

2026-11-09 源码增量。可编辑表页可用选区最左列向右填充，或用最右列向左填充。每行独立取值，整步暂存与撤销。D02 仍为部分覆盖。

2026-11-09 源码增量。可编辑表页可按 Delete、Backspace 或从右键菜单把整个矩形设为 SQL NULL，使用原批量校验及一步撤销。D02 仍为部分覆盖。

2026-11-09 源码增量。可编辑表页支持用选区首行向下填充、用末行向上填充，按列保留来源行的原值或草稿，整步暂存和撤销。D02 仍为部分覆盖。

2026-11-09 源码增量。表页及查询结果可从矩形选区菜单直接复制 CSV 或 JSON，沿用原字段映射、草稿值和剪贴板上限。D02、Q05 仍为部分覆盖。

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表页及查询结果支持把矩形选区生成 INSERT SQL，可预览、复制或保存文件。SQLite 根据原始逐格存储类型生成字面量。D02、Q05 仍为部分覆盖。

2026-11-09 源码增量。表页和查询结果可直接导出矩形选区，按打开时可见行列冻结文件快照。D02、Q05 仍为部分覆盖。

2026-11-09 源码增量。表页和查询结果的矩形选区支持右键复制，含列名模式只在外部文本加表头。D02 仍为部分覆盖。

2026-11-09 源码增量。可编辑表页可从矩形左上角粘贴等尺寸数据或单格铺满。尺寸不符时整块拒绝，SQLite 保留粘贴预览。D02 仍为部分覆盖。

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可编辑表页支持用同一个值填充矩形选区，整批进入草稿。D02 仍为部分覆盖。

2026-11-09 源码增量。查询结果和表页的矩形选区可用鼠标拖选，靠近边缘时连续滚动，松开后可按完整范围复制。D02 仍为部分覆盖。

2026-11-09 源码增量。表格和查询结果支持用 Shift+方向键或 Shift+点击选择矩形单元格并复制，保留可见列顺序和内部类型。D02 仍为部分覆盖。

2026-11-11 源码增量。SQLite 可编辑表页的外键单元格可从右键或 Ctrl／⌘+Enter 进入父键候选，按命中列限定声明，并沿用整组复读暂存。D05 仍为部分覆盖。

2026-11-11 源码增量。MySQL 和 MariaDB 可编辑表页也支持从命中的外键单元格右键或 Ctrl／⌘+Enter 选择父键。按字段限定可编辑约束，保留复合键复读、整组暂存及独立预览提交。D05 仍为部分覆盖。

2026-11-11 源码增量。PostgreSQL 可编辑表页从外键单元格右键或 Ctrl／⌘+Enter 选择父键，复用原候选搜索和分页。按命中列限定约束，复合键按一个操作暂存，保留该行其它字段草稿。D05 仍为部分覆盖。

2026-11-11 源码增量。MySQL、MariaDB、SQLite 和 PostgreSQL 的选值窗口支持双击父记录，沿用各自的复核和暂存流程。PostgreSQL 记录表单中的双击先填表单。D05 仍为部分覆盖。

2026-11-11 源码增量。SQLite 从外键单元格进入选值时自动读取目录和首屏候选，切换约束时更新候选。仍由原流程复读所选键并暂存，工具栏选值和只读浏览继续显式读取。D05 仍为部分覆盖。

2026-11-11 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的外键选值窗口可逐列显隐说明字段或只保留完整键字段，搜索与翻页保留当前约束的显示设置。D05 仍为部分覆盖。

2026-11-11 源码增量。SQLite 和 PostgreSQL 外键选值窗口可按字段升降序读取全部匹配候选的分页，搜索与续页保留顺序。改序回到首屏，复合键补足并列顺序。MySQL 和 MariaDB 沿用原候选排序。D05 仍为部分覆盖。

2026-11-11 源码增量。MySQL 和 MariaDB 外键选值窗口支持跨候选字段的字面搜索，与高级条件整体取交集。四库均可在候选搜索框按 Enter 应用或清空关键词，输入法组词时不触发搜索。D05 仍为部分覆盖。

2026-11-11 源码增量。四库外键选值窗口支持从搜索框按 ↓ 进入首条候选，方向键移动及 Enter 采用。加载时保留搜索框焦点，暂存和提交沿用原流程。D05 仍为部分覆盖。

2026-11-11 源码增量。四种数据库的可编辑表页增加日期时间控件，改动单一分量时保留原微秒及适用的时区偏移。MySQL 和 MariaDB 保留有符号 TIME 时长，SQLite 保留实际存储类。D02 仍为部分覆盖。

2026-11-11 源码增量。MySQL 和 MariaDB 表页的单元格及记录表单可以按真实目录选择 ENUM 或勾选 SET 成员。保留空标签、NULL、原有文本编辑和暂存提交链路。D02 仍为部分覆盖。

2026-11-11 源码增量。四种数据库的表页及查询结果可按网格开启 BLOB 缩略图。复用单元格查看器的静态 PNG、JPEG、WebP 格式与尺寸校验，原值复制和草稿沿原入口。D02 仍为部分覆盖。

2026-11-11 源码增量。MySQL、MariaDB 和 SQLite 的表数据查找栏增加字段名模式，按可见列顺序匹配标题，支持手动搜索和高亮。SQLite 可编辑表及空只读视图共用该入口。PostgreSQL 已有字段名模式。D06 仍为部分覆盖。

2026-11-09 源码增量。MySQL、MariaDB 和 SQLite 表页可高亮当前页查找命中的可见单元格，活动命中单独标记。复用原查找线程的结果和预算，D06 仍为部分覆盖。

2026-11-09 源码增量。查询结果查找可高亮所有已找到的匹配单元格，活动命中单独标记，虚拟滚动保留标记。范围及命中预算沿用当前结果查找，D06 仍为部分覆盖。

2026-11-09 源码增量。当前表页和查询结果的查找可从查找栏或数据格按 F3 和 Shift+F3 循环定位。MySQL、MariaDB、SQLite 表页和查询结果新增这一操作，PostgreSQL 表页已有支持。D06 仍为部分覆盖。

2026-11-09 源码增量。表格与查询结果支持显式全选当前网格范围，数据格可用 Ctrl/⌘+Shift+空格，包含未渲染行并跳过待删除草稿。D02 仍为部分覆盖。

2026-11-09 源码增量。实体表可按已加载的当前记录或本页勾选打开独立 INSERT 草稿，支持满足原值校验的无主键表。D02、Q02 仍为部分覆盖。

2026-11-09 源码增量。实体表可按当前记录或本页勾选生成独立 UPDATE 和 DELETE 草稿，沿用原连接、数据库及完整主键校验。D02、Q02 仍为部分覆盖。

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 实体表可按原主键复制当前记录或勾选行的 DELETE SQL。D02 仍为部分覆盖。

2026-11-09 源码增量。表格和查询结果可直接复制当前记录或勾选行的 CSV，沿用可见列和文件 CSV 表示。D02、Q05 仍为部分覆盖。

2026-11-09 源码增量。执行历史可按执行时间或耗时双向排序，排序覆盖全部匹配记录并稳定续页。Q03 仍为部分覆盖。

2026-11-09 源码增量。保存查询可按更新顺序或名称排序，所有分页沿同一排序键续读。Q03 仍为部分覆盖。

2026-11-09 源码增量。保存查询单文件另存和批量 ZIP 可选 UTF-8、带 BOM 的 UTF-16LE 或 GB18030。Q03 仍为部分覆盖。

2026-11-09 源码增量。执行历史和保存查询的只读 SQL 预览可按原文循环查找，支持跨正文分段定位。Q03 仍为部分覆盖。

2026-11-09 源码增量。执行历史和保存查询卡片可直接复制完整 SQL，主进程按原摘要核对正文。Q03 仍为部分覆盖。

2026-11-09 源码增量。执行历史可将跨批次勾选的完整 SQL 打包为 ZIP，支持三种编码，原记录失效时整批拒绝。Q03 仍为部分覆盖。

2026-11-09 源码增量。执行历史可按原记录直接保存为本地命名查询，保留原连接和执行库上下文，或保存为未绑定查询。Q03 仍为部分覆盖。

2026-11-09 源码增量。执行历史可按记录另存完整 SQL，支持 UTF-8、UTF-16LE 和 GB18030。来源失效时仍可离线导出，写入前核对原记录摘要。

2026-11-09 源码增量。MySQL 已保存的视图可在同库预览并确认改名。执行使用独立会话和写锁，复核原定义、目标及可见引用。

2026-11-09 源码增量。PostgreSQL 可从结构窗口复制普通及物化视图定义，在同库选 schema 并经预览确认创建。普通视图保留原选项，物化视图可选填充。

2026-11-09 源码增量。SQLite 对象菜单可从 main 视图的已保存定义新建同库副本，沿用目录、SQL 预览和事务确认。

2026-11-09 源码增量。MySQL 和 MariaDB 已有视图可将当前草稿另存为同库新视图，预览后确认创建并保留原草稿。

2026-11-09 源码增量。PostgreSQL 双向依赖列表可打开可读表、视图和物化视图的只读定义，字段行定位所属关系，同名重建需刷新依赖。

2026-11-09 源码增量。MySQL、MariaDB 和 SQLite 的视图依赖行可打开相关表或视图的只读定义，保留当前编辑草稿。

2026-11-09 源码增量。SQLite 替换或删除已有视图时可读取 main 的直接上下游关系，按 SQLite 的 CTE 作用域识别引用并标出解析缺口。

2026-11-09 源码增量。MySQL 和 MariaDB 可在已有视图编辑器查看账号可见的直接上游和下游关系，包含跨库引用。

2026-11-09 源码增量。PostgreSQL 现有物化视图可通过结构窗口事务内重命名输出列，保留原对象、存储、索引与依赖。

2026-11-09 源码增量。SQLite 新建及替换视图支持手工设置、从预览填入及清空显式输出列名，沿用原事务与依赖确认。

2026-11-09 源码增量。PostgreSQL 新建普通和物化视图可指定输出列名，编辑普通视图可在原事务内重命名列并更新定义，支持从数据预览填入名称。

2026-11-09 源码增量。MySQL 和 MariaDB 视图设计器可从当前数据预览填入输出列名，逐列编辑并应用为显式列清单，也可恢复沿用查询列名。

2026-11-09 源码增量。MySQL 和 MariaDB 视图设计器可设置处理算法、安全模式和写入检查范围，并与原 SQL 草稿同步。

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的视图定义编辑器可按所选编码另存 SQL 草稿，再通过现有入口重新载入。

2026-11-09 源码增量。MySQL 和 MariaDB 的新建视图和定义编辑支持数据采样与估算计划，保留原查询排序和显式列名，检查与保存独立执行。

2026-11-09 源码增量。SQLite 新建及替换视图可预览草稿数据和查询计划，数据采用只读文件连接，保留显式列名，实际对象变更仍走原确认流程。

2026-11-09 源码增量。PostgreSQL 普通与物化视图的新建、普通视图定义编辑支持草稿数据采样和估算执行计划。只读检查和写入确认分别执行。

2026-11-09 源码增量。MySQL 和 MariaDB 可从本机 SQL 文件载入单条 SELECT，在现有对象编辑器中新建视图或更新定义。已有视图的目标、算法、定义者、安全模式和检查选项保留在草稿中。

2026-11-09 源码增量。PostgreSQL 新建普通及物化视图、编辑普通视图，以及 SQLite 新建和替换视图，可以将本机 SQL 文件载入当前定义草稿。既有预览及明确确认仍适用。

2026-11-09 源码增量。工作区可以通过 Windows 的 `Ctrl+Tab` 与 `Ctrl+Shift+Tab`、macOS 的 `⌘⇧]` 与 `⌘⇧[`，在已打开的标签之间按当前顺序双向循环。

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表和视图可以从对象树、对象列表或数据页生成独立 SELECT 草稿。草稿绑定原连接和库，保留原标签，手动执行。Q02 仍为部分覆盖。[对象查询草稿](user-guide.md)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询编辑器可以把单一选区原文带入独立草稿，保留原连接和已确认的默认库。Q02 与 Q03 仍为部分覆盖。[从选区打开新查询](development/query-selection-draft-20261108.md)

2026-11-08 源码增量。MySQL 与 MariaDB 查询及带方言标识的 SQL 预览支持方言着色。空闲查询可按原会话的 `ANSI_QUOTES` 与 `NO_BACKSLASH_ESCAPES` 调整引号和转义规则。Q01 仍为部分覆盖。[MySQL 与 MariaDB SQL 着色](development/mysql-editor-highlighting-20261108.md)

2026-11-08 源码增量。SQLite 查询与带方言标识的 SQL 预览使用 SQLite 着色，区分标识符、BLOB、绑定参数及注释。Q01 仍为部分覆盖。[SQLite SQL 着色](development/sqlite-editor-highlighting-20261108.md)

2026-11-08 源码增量。PostgreSQL 查询与 SQL 预览使用方言着色，识别跨行 dollar 引号、嵌套注释、位置参数及会话字符串模式。Q01 仍为部分覆盖。[PostgreSQL SQL 着色](development/postgres-editor-highlighting-20261108.md)

2026-11-08 源码增量。PostgreSQL 查询支持选区或全文格式化，沿用编辑器缩进并支持单次撤销。Q01 仍为部分覆盖。[PostgreSQL 选区格式化](development/postgres-query-format-selection-20261108.md)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表页可按当前行或本页勾选行直接打开原主键查询草稿。新标签沿用原连接和数据库，由用户决定是否执行。D02 仍为部分覆盖。[表页原主键查询草稿](development/primary-key-query-draft-20261108.md)

2026-11-08 源码增量。MySQL 和 MariaDB 的表页可从当前行或勾选行复制原主键查询 SQL，保留精确数值、二进制和 TIMESTAMP 原时刻。D02 仍为部分覆盖。[MySQL 和 MariaDB 原主键查询复制](development/mysql-primary-key-query-20261108.md)

2026-11-08 源码增量。SQLite 有主键的普通表可把当前行或勾选行复制为原主键查询 SQL，沿实际主键索引的顺序和排序规则比较。D02 和 R02 仍为部分覆盖。[SQLite 原主键查询复制](development/sqlite-primary-key-query-20261108.md)

2026-11-08 源码增量。PostgreSQL 有主键的普通表和分区表可把当前行或勾选行复制为原主键查询 SQL，复合主键按记录组合。D02 和 R01 仍为部分覆盖。[PostgreSQL 原主键查询复制](development/postgres-primary-key-query-20261108.md)

2026-11-08 源码增量。SQLite 普通表页可从当前行或勾选的原始行复制 INSERT SQL，按实际存储类型生成字面量。D02 和 R02 仍为部分覆盖。[SQLite 表页复制 INSERT](development/sqlite-copy-insert-sql-20261108.md)

2026-11-08 源码增量。PostgreSQL 表页可从当前行或勾选的原始行复制 INSERT SQL，保留精确值和标识列，跳过计算生成列。D02 和 R01 仍为部分覆盖。[PostgreSQL 表页复制 INSERT](development/postgres-copy-insert-sql-20261108.md)

2026-11-08 源码增量。PostgreSQL 可逐页收集更新目标，在同一窗口为各条记录设置不同值，按原版本整批暂存、撤销和提交。D02、D04 和 R01 仍为部分覆盖。[PostgreSQL 跨页逐条编辑](development/postgres-checked-edit-20261108.md)

2026-11-08 源码增量。SQLite 可在同一窗口逐条编辑各保留页的勾选记录，按来源页暂存和撤销，并通过原快照统一预览提交。D02、D04 和 R02 仍为部分覆盖。[SQLite 跨页逐条编辑](development/sqlite-workspace-checked-record-edit-20261108.md)

2026-11-08 源码增量。MySQL 和 MariaDB 可在同一批量表单逐条编辑各保留页的勾选记录，整组暂存、逐页撤销和统一提交。D02 和 D04 仍为部分覆盖。[跨页逐条编辑](development/workspace-checked-record-edit-20261108.md)

2026-11-08 源码增量。PostgreSQL 可跨页收集勾选记录，分别编辑副本后集中暂存、撤销和提交。D02、D04 和 R01 仍为部分覆盖。[PostgreSQL 跨页勾选复制](development/postgres-checked-duplicate-20261108.md)

2026-11-08 源码增量。SQLite 可跨保留页将勾选已有记录复制为新增草稿，按来源页撤销并统一提交。D02、D04 和 R02 仍为部分覆盖。[SQLite 跨页勾选复制](development/sqlite-workspace-checked-duplicate-20261108.md)

2026-11-08 源码增量。MySQL 和 MariaDB 的可编辑表可将多页勾选记录复制为新增草稿，按来源页撤销，核对键后统一事务提交。D02 和 D04 仍为部分覆盖。[跨页勾选复制](development/workspace-checked-duplicate-20261108.md)

2026-11-08 源码增量。PostgreSQL 可逐页收集勾选填充目标，为多个字段设置统一值，保留各页首次记录版本并整批撤销和提交。D02、D04 和 R01 仍为部分覆盖。[PostgreSQL 跨页勾选填充](development/postgres-checked-fill-20261108.md)

2026-11-08 源码增量。SQLite 可编辑表支持保留页勾选、跨页多字段填充、逐页撤销和统一事务提交。D02、D04 和 R02 仍为部分覆盖。[SQLite 跨页勾选填充](development/sqlite-workspace-checked-fill-20261108.md)

2026-11-08 源码增量。MySQL 和 MariaDB 的可编辑表支持跨保留页勾选已有记录、为多个字段设置统一值、逐页撤销和集中事务提交。D02 和 D04 仍为部分覆盖。[跨页勾选填充](development/workspace-checked-fill-20261108.md)

2026-11-08 源码增量。PostgreSQL 表页可逐页收集勾选删除目标，保留原页令牌，跨页核对原主键后整批暂存、撤销和提交。D02、D04 和 R01 仍为部分覆盖。[PostgreSQL 跨页勾选删除](development/postgres-checked-delete-20261108.md)

2026-11-08 源码增量。SQLite 可编辑表支持保留页勾选、跨页删除暂存、逐页撤销及集中事务提交。D02、D04 和 R02 仍为部分覆盖。[SQLite 跨页勾选删除](development/sqlite-workspace-checked-delete-20261108.md)

2026-11-08 源码增量。MySQL 和 MariaDB 可从保留页的勾选生成跨页删除草稿，逐页撤销或合并预览后一次提交。D02 和 D04 仍为部分覆盖。[跨页勾选删除](development/workspace-checked-delete-20261108.md)

2026-11-08 源码增量。MySQL、MariaDB 和 PostgreSQL 表页可跨页收集勾选记录，并按页序导出已收集的可见字段与原值。D02、F01、R01 仍为部分覆盖。[网络数据库跨页勾选导出](development/network-checked-export-20261108.md)

2026-11-08 源码增量。SQLite 表和视图可按页收集勾选记录，更新或移除已收集的单页，并按页序导出原值。D02、F01、R02 仍为部分覆盖。[SQLite 跨页勾选导出](development/sqlite-checked-export-20261108.md)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表格与查询结果可反选或清空当前网格的勾选，包含虚拟滚动尚未渲染的行。D02、D04、Q05、R01、R02 仍为部分覆盖。[本页勾选操作](development/grid-row-selection-20261108.md)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询结果可按可见列的关键字缩小已返回行，和已有条件、排序及结果导出一起使用。D06、Q05、R01、R02 仍为部分覆盖。[查询结果关键字筛选](user-guide.md#查询结果关键字筛选)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表格和查询结果可将当前记录或勾选记录直接复制为 JSON，沿用可见列、精确数值及重名映射。D02、R01、R02 仍为部分覆盖。[复制记录为 JSON](user-guide.md#复制记录为-json)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表格和查询结果可单独复制当前可见列名，保留显示顺序、重复及空列名，并支持零行结果。D02、D06、R01、R02 仍为部分覆盖。[仅复制列名](user-guide.md#仅复制列名)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表格与查询结果可按可见列名或序号横向定位，支持同名列、虚拟滚动和空结果表头。D06、R01、R02 仍为部分覆盖。[跳到列](user-guide.md#跳到列)

2026-11-08 源码增量。MySQL／MariaDB 命名筛选排序方案可附带当前列布局，读取第一页成功后恢复布局，替换未保存布局前需要确认。旧方案继续兼容。D06 仍为部分覆盖。[表页使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 表和视图的命名方案可同时保存筛选、排序与列布局。载入先填写草稿，应用并成功读取第一页后恢复布局，表的默认布局仍由单独保存操作维护。D06、R02 仍为部分覆盖。[SQLite 表页使用说明](user-guide.md)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表格及查询结果可从活动格直接另存文本或二进制原值。D02、D07、Q05、R01、R02 仍为部分覆盖。[另存当前单元格](user-guide.md#另存当前单元格)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 表格可切换表头字段类型，前三者还可独立显示目录注释。D06、R01、R02 仍为部分覆盖。[表头字段信息](user-guide.md#在表头显示字段类型和注释)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的可写表格可把活动格快速暂存为 NULL 或空字符串，沿用原撤销和提交。D02、R01、R02 仍为部分覆盖。[活动格快速赋值](user-guide.md#将活动格设为-null-或空字符串)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 表格可在适用文本列为活动格生成 UUID v4。MariaDB 与 PostgreSQL 也支持原生 UUID 列。D02、R01、R02 仍为部分覆盖。[活动格快速赋值](user-guide.md#将活动格设为-null-或空字符串)

2026-11-09 源码增量。四种数据库的表格支持通过右键或 Shift+F10 打开单元格操作，沿用快速赋值和单格另存。PostgreSQL 保留原值筛选，普通查询结果提供另存。D02、D06、D07、Q05、R01、R02 仍为部分覆盖。[单元格菜单](user-guide.md#将活动格设为-null-或空字符串)

同轮修复快速切换 SQLite 标签时，已取消读取反复发布停止状态导致的渲染错误。取消仍等待原读取终态，旧响应不能显示到新标签。

2026-11-09 源码增量。MySQL、MariaDB、SQLite 表格及普通查询结果增加右键等值和排除条件入口，按目标格原值生成可审阅草稿。D06、Q05、R01、R02 仍为部分覆盖。[单元格菜单](user-guide.md#将活动格设为-null-或空字符串)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表格和查询结果可从右键菜单复制命中的单元格，保留其他勾选行及网格已有剪贴板格式。D02、Q05、R01、R02 仍为部分覆盖。[右键复制当前单元格](user-guide.md#右键复制当前单元格)

2026-11-09 源码增量。查询结果的列统计增加数据质量摘要，可按当前显示或勾选范围核对 NULL 占比、空字符串和重复值。适用于 MySQL、MariaDB、PostgreSQL 与 SQLite 的现有列统计入口。覆盖已返回结果的单列质量指标，数据剖析仍为部分覆盖。[查询结果列统计](user-guide.md#查询结果列统计) · [Navicat 数据剖析](https://help.navicat.com/hc/en-us/articles/46711325532697-How-to-use-the-Data-Profiling-feature-to-analyze-data)

2026-11-09 源码增量。查询结果列统计增加总体标准差，按当前显示或勾选范围读取有限数值，保留精确整数和十进制原值并标出舍入。D09 仍为部分覆盖。[查询结果列统计](user-guide.md#查询结果列统计)

2026-11-09 源码增量。查询结果列统计增加数值直方图，可选 5、10 或 20 个目标区间，按当前显示或勾选行计算。NULL、非有限值和 SQLite 混合列中的非数值分别计数。D09 仍为部分覆盖。[查询结果列统计](user-guide.md#查询结果列统计)

2026-11-09 源码增量。查询结果的多列概览按可见列顺序展示当前范围的数据质量，可区分同名列并下钻到单列统计。D09 仍为部分覆盖。[查询结果列统计](user-guide.md#查询结果列统计)

2026-11-09 源码增量。查询结果可从数据质量直接生成 NULL 或空文本条件，也可把多个分布值作为 OR 组加入当前筛选草稿。应用后只整理已返回行。D06、D09 仍为部分覆盖。[查询结果列统计](user-guide.md#查询结果列统计)

2026-11-09 源码增量。可将一次查询已返回的多个结果集选入同一个 CSV ZIP，清单保留原序号、行数和截断状态。Q05 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。批量导出已返回结果增加多工作表 XLSX，清单保留原结果与工作表名称的映射及截断状态。Q05 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。PostgreSQL 查询结果支持按原始列序号查看协议列来源，通过独立目录读取定位到模式、对象和字段，并打开普通来源对象。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。PostgreSQL 查询结果可从直接单表 SELECT 的选中行打开原记录表单。使用完整主键定位，核对已返回字段，沿用单行草稿、SQL 预览和显式确认提交。同一范围支持结果网格双击或 F2 就地编辑单个非二进制字段，经预览后确认提交。 查询网格也支持按当前可见行列粘贴矩形，预览后在同一事务中提交。 矩形选区支持统一填充文本或 SQL NULL，以及按显示边缘双向复制行或列。 有删除权限时可按勾选的完整主键预览并整批删除，沿用原行版本核对和事务回滚。单表查询可以包含只读计算列，协议来源明确且完整主键在已返回行中唯一时，仍可修改原记录。有新增权限时可从勾选的查询原行生成副本，逐条编辑后预览并整批新增。 单表查询可向已核验的来源表新增一条记录，覆盖空结果、缺少主键投影及无主键表。来源与唯一主键可核验的普通表 INNER JOIN 和 LEFT JOIN 支持更新首张表，连接表字段保持只读。可编辑结果支持仅替换已返回行的可写原表文本字段，使用正则和捕获组，按原字段去重并整批提交。可从已核验来源的查询结果复制 INSERT、UPDATE、DELETE 和原主键 SELECT，或打开查询草稿。其他连接及分组等复杂查询结果编辑仍待实现。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 查询结果的单格、勾选行、矩形和当前列复制附带原生类型，可在 SQLite 表与查询结果间按原存储类粘贴。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 可编辑查询结果支持从当前数据格或矩形选区粘贴，复用类型转换、新旧值对照和整批事务提交。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。PostgreSQL 当前查询结果可从所选原行查看双向外键关联，支持只读连接、复合外键及独立关联表页。查询网格按原执行定位，子记录搜索随关联页打开。D05、R01 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 当前单表查询结果可核验所选原行，打开双向关联浏览器。只读连接可逐层查看父子记录、返回已读位置，以及按固定外键范围打开独立子表页。D05、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 查询结果可从核验后的 InnoDB 单表原行查看引用记录与子记录，支持只读账号、跨库复合外键以及窗口内筛选和分页。D05 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 查询结果可按结果集及原列序号查看服务器报告的库、表和字段，覆盖跨库连接、重名别名和计算列。当前目录能核对的来源可直接打开。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 的 InnoDB 单表查询可用完整主键打开所选原行的编辑表单，也可双击或按 F2 就地编辑一个非二进制字段。同名结果列按原序号定位，单格写入范围限定为该字段。预览 SQL 后显式确认，提交在独立事务中锁定原行并重验完整原值。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 可编辑查询结果支持矩形粘贴、单值铺满、文本和 SQL NULL 填充以及四向复制。预览显示原字段和逐格差异，按完整主键锁定和核对选区后在一个事务中提交。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 单表查询可按勾选记录预览完整主键和 DELETE SQL。引擎独立核对删除权限，锁定并重验所选原行后整批提交，约束拒绝时回滚。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 单表查询可把勾选原行复制为新增草稿。可逐条编辑键值和普通字段，自增列、生成列及不可新增的字段由数据库处理。来源按完整值重验，确认后整批新增。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 查询可直接向核验后的 InnoDB 来源表新增一条记录，覆盖空结果、缺少主键投影及无主键表。预览后确认提交，写入前重验结构和权限。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 普通表 INNER JOIN 和 LEFT JOIN 可在主表完整主键唯一时编辑首张 InnoDB 表，覆盖表单、原位和选区编辑。连接表字段只读，自连接、截断及重复主键结果保持只读。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 可编辑的单表和 JOIN 查询可同时返回常见标量计算列。计算列及连接表字段只读，直接返回的完整唯一主键继续用于原行定位。含聚合、窗口函数或子查询的结果保持只读。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 可编辑的单表和 JOIN 查询支持可见结果文本替换，覆盖单处或全部、正则和捕获组。按原字段权限与来源筛选写入目标，重复投影去重，核对完整原值后整批事务提交。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。MySQL／MariaDB 查询结果可按当前行或勾选行生成 InnoDB 原表 INSERT、UPDATE、DELETE 和按主键 SELECT。可预览并复制 SQL 或打开独立查询草稿，沿用精确复合主键与模式无关的文字量。D02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 查询结果可按当前网格顺序对矩形选区批量填充，原记录统一核验后集中预览、确认与提交。D02、R02 仍为部分覆盖，复杂查询与其它方言的编辑待实现。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 可定位原记录的查询网格增加单元格内编辑入口，沿用类型化草稿、预览与确认提交。D02、R02 仍为部分覆盖，复杂查询及其它方言的查询结果编辑待实现。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 无活动事务的单条单表查询可用完整主键定位已返回的原行，核对原字段后沿用行编辑、SQL 预览和确认提交。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 单条直接投影查询可按当前行或勾选行生成主库原表 SQL，支持 INSERT、UPDATE、DELETE 和按主键 SELECT。值按实际存储类保留精度，支持只读连接预览、复制和打开查询草稿。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 可编辑单表查询可同时返回常见标量计算列。计算列仅供显示，原行编辑与 SQL 草稿按直接返回的原字段定位或赋值。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 主库普通表 INNER JOIN 和 LEFT JOIN 可编辑首张表的原记录，并从同一结果生成主表 SQL 草稿。主表完整主键须直接返回且唯一，连接表字段、计算列和无法核验的结果保持只读。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。SQLite 可编辑单表和 JOIN 查询支持删除勾选的原记录。按当前显示行号核对预览后确认提交，整批执行原行校验、触发器和外键规则。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。SQLite 单表查询可向已核验的主库普通表新增一条记录，支持空结果、无主键表及数据库默认值。预览和提交沿用原表编辑事务。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。SQLite 可编辑单表和 JOIN 主表查询可将勾选的原记录复制为可逐条修改的副本，保留未投影字段及原存储类，在确认后整批新增。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。SQLite 单表和 JOIN 主表结果支持可见范围内的原生 TEXT 替换、匹配预览及事务提交。计算列、生成列和连接表字段仍可查找。D02、Q05、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查询页按焦点将原生菜单及快捷键派发至结果替换或 SQL 编辑器，并保留已打开的结果替换输入和预览。D06、Q01、Q05 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。四种数据库的原生「查找」菜单可按焦点打开结果网格的查找栏或 SQL 编辑器的查找。只读结果与仅显示结果布局可用，再次调用保留查找条件和命中。D06、Q01 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。全局离线结果快照可在查看器内查找、用 F3 循环定位并只显示匹配行。恢复原范围和另存完整快照均保留原始文件数据。D06 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。全局离线快照可将当前显示行或勾选行导出为 CSV、JSON、Excel 等数据文件。导出冻结打开时的范围，独立于原快照另存，不访问数据库。Q05 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。全局离线快照支持列头排序和多列排序，保留匹配范围及 SQLite 逐格存储类型。数据导出沿用当前顺序，完整快照另存保留原序。D01、Q04 的离线范围已扩展。[使用说明](user-guide.md)

2026-11-10 源码增量。全局离线快照支持带分组的本地条件筛选，与已有多列排序和查找匹配视图叠加。导出沿用当前范围，完整另存保留原始行。D01、Q04 的离线范围已扩展。[使用说明](user-guide.md)

2026-11-10 源码增量。全局离线快照可选第二份同格式文件，按明确匹配键比较原始行并查看精确差异。对比独立于当前筛选排序，无需连接或查询标签。Q04 的离线范围已扩展。[使用说明](user-guide.md)

2026-11-10 源码增量。离线快照和固定结果对比可按当前差异分类导出完整 JSON 报告，保留原值、行号、匹配键和截断信息。Q04、Q05 的对比交付范围已扩展。[使用说明](user-guide.md)

2026-11-10 源码增量。MySQL 和 MariaDB 的可编辑 INNER JOIN、LEFT JOIN 结果可批量删除勾选的主表原记录，沿用原行、权限和事务回执校验。D02、Q05 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-10 源码增量。PostgreSQL 普通表的可核验 INNER JOIN、LEFT JOIN 结果支持按显示行号和完整主键预览并删除勾选的主表原记录。截断结果不开放该操作。D02、Q05、R01 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。SQLite 查询结果可按原位置查看驱动报告的库、表、字段，并打开 `main` 中的来源表。D02、R02 仍为部分覆盖。[使用说明](user-guide.md)

2026-11-09 源码增量。双击表格或查询结果的表头分隔线，可按列头和已载入记录采样调整命中列宽，复用原布局规则。D06、Q05、R01、R02 仍为部分覆盖。[列宽设置](user-guide.md#设置列宽和布局)

2026-11-09 源码增量。可排序列标题支持右键或 Shift+F10 直接选择升序、降序和取消本列排序。保留其他排序规则及优先级，查询结果仅整理已返回行。D06、Q05、R01、R02 仍为部分覆盖。[从列标题排序](user-guide.md#从列标题排序)

2026-11-09 源码增量。表格和查询结果的列标题菜单可冻结可见列前缀或取消全部冻结，同一批原行的勾选保持。D06、Q05、R01、R02 仍为部分覆盖。[从列标题冻结列](user-guide.md#从列标题冻结列)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 查询结果可按明确目标映射预览并复制完整 INSERT 脚本，支持已返回及勾选快照。D02、Q05、R01、R02 仍为部分覆盖。[复制查询结果为 INSERT SQL](user-guide.md#复制查询结果为-insert-sql)

2026-11-09 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的查询可将当前完整正文复制到明确选定连接和数据库的独立标签，原会话和来源保持。Q02、Q03、R01、R02 仍为部分覆盖。[在指定连接打开查询副本](user-guide.md#在指定连接打开查询副本)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 实体表可为当前记录或本页勾选行生成 UPDATE SQL，WHERE 使用完整原主键，SET 使用已加载的普通非键原值。D02、R01、R02 仍为部分覆盖。[复制记录为 UPDATE SQL](user-guide.md#复制记录为-update-sql)

2026-11-08 源码增量。PostgreSQL 单文件原生 CSV 可在导入前完整检查编码、引号和列数，并保留列映射。写入沿已核对的字节范围并核对记录数。F01、R01 仍为部分覆盖。[原生 CSV 整文件检查](development/postgres-copy-csv-preflight-20261108.md)

2026-11-08 源码增量。MySQL、MariaDB、PostgreSQL 和 SQLite 的表和视图全量导出可保存并应用格式与字段顺序。应用时核对当前目录，沿用已应用的筛选及排序，并重新选择保存文件。F01、F02、F03、R01、R02 仍为部分覆盖。[表和视图全量导出方案](development/table-export-profiles-20261108.md)

2026-11-07 源码增量。查询快照、完整查询和表／视图全量数据支持位置映射 XML，以及 Navicat 导出向导所示的列名标签和记录属性布局。Q05、F01、F03、R01、R02 仍为部分覆盖。[XML 数据导出](development/data-xml-export-20261107.md) · [XML 记录布局](development/xml-record-layouts-20261107.md)

2026-11-07 源码增量。SQLite、PostgreSQL、MySQL 和 MariaDB 的表页全量导出支持 HTML，沿用当前筛选、排序和所选字段，普通视图也可直接导出。F01、R01、R02 仍为部分覆盖。[表和视图 HTML 导出](development/table-html-export-20261107.md)

2026-11-07 源码增量。已返回和勾选结果、SQLite 与 PostgreSQL 完整查询、MySQL／MariaDB 同会话完整导出可生成 HTML 网页。Q05、R01、R02 仍为部分覆盖。[查询结果 HTML 导出](development/query-html-export-20261107.md)

2026-11-08 源码增量。MySQL、MariaDB、SQLite 和 PostgreSQL 的完整查询导出支持命名方案，可复用 CSV 分隔符、文本编码、Excel 格式和 INSERT 目标映射。MySQL／MariaDB 还可复用指定行结果集序号，应用后须重新选择文件并确认执行。Q05、R01、R02 仍为部分覆盖。[完整查询导出方案](development/full-query-export-profiles-20261107.md)

2026-11-07 源码增量。PostgreSQL 完整查询可通过独立只读游标流式导出 INSERT SQL，支持显式 schema、表和列映射。Q05、R01 仍为部分覆盖。[PostgreSQL 完整查询 INSERT SQL](development/postgres-full-query-sql-20261107.md)

2026-11-07 源码增量。SQLite 完整查询可按光标或选区流式导出 INSERT SQL，按原列序采用结果列名或显式映射目标字段。Q05、R02 仍为部分覆盖。[SQLite 完整查询 INSERT SQL](development/sqlite-full-query-sql-20261107.md)

2026-11-07 源码增量。SQLite 已返回结果与勾选行可按显式目标映射导出 INSERT SQL，按逐格原生存储类型生成字面量。Q05、R02 仍为部分覆盖。[SQLite 查询结果 INSERT SQL](development/sqlite-result-sql-20261107.md)

2026-11-07 源码增量。SQLite 和 PostgreSQL 可按光标从脚本截取单条查询，预览后流式导出完整 CSV、JSON 或 Excel。Q05、R01、R02 仍为部分覆盖。[当前语句完整导出](development/current-query-export-20261107.md)

2026-11-07 源码增量。SQLite 可从多语句脚本按光标生成单条优化器计划，并从计划返回原 SQL。Q02、Q07、R02 仍为部分覆盖。[SQLite 当前语句执行计划](development/sqlite-explain-current-20261107.md)

2026-11-07 源码增量。SQLite 查询可按光标识别并执行单条语句的类型参数，沿用原会话和原文定位，历史只保留本条模板。Q02、Q06、R02 仍为部分覆盖。[SQLite 参数执行当前语句](development/sqlite-current-parameters-20261107.md)

2026-11-07 源码增量。SQLite 查询标签支持每条语句原生超时，超时保留完整前序结果及真实事务状态。Q02、R02 仍为部分覆盖。[SQLite 查询标签语句超时](development/sqlite-statement-timeout-20261107.md)

2026-11-07 源码增量。SQLite 查询页新增原会话原生语法检查，支持全文逐句准备、问题原文定位和临时对象上下文。Q01、R02 仍为部分覆盖。[SQLite 原生语法检查](development/sqlite-syntax-check-20261107.md)

2026-11-07 源码增量。SQLite 脚本可在当前标签显式启用遇错继续，保留原会话、完整结果、原语句序号和多错定位。Q02、Q06、R02 仍为部分覆盖。[SQLite 脚本遇错继续](development/sqlite-continue-on-error-20261107.md)

2026-11-07 源码增量。SQLite 和 PostgreSQL 完整查询导出新增 XLSX，按原列序和批次落盘，保留精确数值文本、NULL 和字节。Q05、R01、R02 仍为部分覆盖。[完整查询 Excel 导出](development/full-query-xlsx-20261107.md)

2026-11-07 源码增量。SQLite 查询可从单个选区或全文捕获一条 SELECT／WITH，使用独立只读连接流式导出 CSV／JSON，支持 `:name` 原生绑定。Q05、R02 仍为部分覆盖。[SQLite 完整查询导出](development/sqlite-query-export-20261107.md)

2026-11-07 源码增量。SQLite 当前语句回执可按原生语句范围定位原编辑器。成功回执和首错定位各自保留范围，支持全文、选区、当前语句和参数模板。Q02、R02 仍为部分覆盖。[SQLite 结果定位](development/sqlite-result-source-20261107.md)

2026-11-07 源码增量。SQLite 当前查询可区分每条语句的客户端耗时、原生产生行数、已保留行数和连接行变更计数。首错停止后完整前序仍附回执。Q02、R02 仍为部分覆盖。[SQLite 查询回执](development/sqlite-query-receipts-20261107.md)

2026-11-07 源码增量。SQLite 普通脚本首错后可定位原语句并查看完整前序结果。准备失败仅在原尝试起点的语句边界明确时提供定位。Q02、R02 仍为部分覆盖。[SQLite 脚本失败定位](development/sqlite-script-failure-source-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询标签可分别设置原会话语句超时和锁等待超时，读回实际毫秒值或恢复会话默认值。Q02、R01 仍为部分覆盖。[PostgreSQL 会话查询超时](development/postgres-query-timeouts-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询标签可查看并修改原会话搜索路径，从可用 schema 追加名称，并读回实际查找顺序或恢复会话默认路径。Q02、R01 仍为部分覆盖。[PostgreSQL 会话搜索路径](development/postgres-search-path-20261107.md)

2026-11-07 源码增量。PostgreSQL 当前回执可直接查看实际结果 SQL，也可按执行时的范围定位原语句。草稿变化后仍能查看旧 SQL，旧范围停止定位。Q02、R01 仍为部分覆盖。[PostgreSQL 结果来源](development/postgres-result-source-20261107.md)

2026-11-07 源码增量。PostgreSQL 多语句结果保留原执行序号，查询页显示当前语句的服务器回执、服务端计数、接收行数和客户端耗时。Q02、R01 仍为部分覆盖。[PostgreSQL 查询回执](development/postgres-query-receipts-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询结果可查看、搜索并定位本次执行的服务端消息，保留失败前消息，限制数量及字节，位置参数执行隐藏正文。Q02、R01 仍为部分覆盖。[PostgreSQL 查询服务端消息](development/postgres-query-notices-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询可读取并设置原会话后续事务的默认隔离级别、只读及 DEFERRABLE，保留原结果和历史，活动事务只读查看，修改前复核原值和物理身份。Q02、R01 仍为部分覆盖。[本会话事务默认设置](development/postgres-transaction-settings-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询可显式启用遇错继续，按实际协议状态记录多错和完整结果，并逐项定位。失败事务由用户脚本显式处理，取消及硬错误停止。Q02、R01 仍为部分覆盖。[PostgreSQL 遇错继续](development/postgres-continue-on-error-20261107.md)

2026-11-07 源码增量。PostgreSQL 首错停止后可定位原脚本、选区、当前语句及位置参数模板中的未完成语句，保留此前完整结果及实际事务状态。Q02、R01 仍为部分覆盖。[未完成语句定位](development/postgres-failure-source-20261107.md)

2026-11-07 源码增量。PostgreSQL 参数执行可显式在本标签内存暂存成功的一组类型参数，重新打开后需明确填入及执行，来源变化即时失效。Q06、R01 仍为部分覆盖。[本标签参数暂存](development/postgres-parameter-reuse-20261107.md)

2026-11-07 源码增量。PostgreSQL 完整查询导出可通过现有类型参数表单绑定连续位置参数，保留精确数字、NULL 和字节。Q05、Q06、R01 仍为部分覆盖。[参数查询完整导出](development/postgres-export-parameters-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询页可在独立只读会话执行单条 SELECT／WITH 查询，以游标分批保存完整 CSV 或 JSON，支持取数取消及原子文件发布。Q05、R01 仍为部分覆盖。[完整查询导出](development/postgres-query-export-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询结果支持按实际执行语句的 `NAME:` 注释命名，单组、多组及固定结果均可辨认名称。R01 仍为部分覆盖。[PostgreSQL 命名结果](development/postgres-result-names-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询页支持结果在下方、右侧和仅显示结果，分隔条支持拖动及键盘，位置与尺寸按标签保存；窄窗临时回退，原草稿与结果保持。W02、R01 仍为部分覆盖。[PostgreSQL 查询布局](development/postgres-query-layout-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询编辑器可按名称前缀插入用户片段及方言内置模板，采用执行扫描器和原会话字符串模式缓存，保留普通文本及单次撤销。Q06、R01 仍为部分覆盖。[PostgreSQL 片段名称补全](development/postgres-snippet-completion-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询页可使用本地 SQL 片段库，并从原生菜单或右键将选区保存为片段。内置模板按 PostgreSQL 引号规则显示，插入保留原选区及单次撤销。Q06、R01 仍为部分覆盖。[PostgreSQL 片段库](development/postgres-snippets-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询页支持将当前完整 SQL 和明确数据库上下文复制成独立草稿。原结果、活动事务及保存来源保留在原标签。Q03、R01 仍为部分覆盖。[PostgreSQL 复制查询](development/postgres-query-duplicate-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询结果可按明确 schema、表和列映射导出 UTF-8 INSERT 文件。预览和文件共享生成器，沿用原结果快照及一次性文件授权。Q05、R01 仍为部分覆盖。[PostgreSQL 查询结果 SQL 导出](development/postgres-result-sql-export-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询页支持按语句折叠多行 SQL。折叠沿用原语句分段和可用的会话字符串模式缓存，并保留带有相邻语句的末行。Q01、R01 仍为部分覆盖。[PostgreSQL 语句折叠](development/postgres-statement-folding-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询支持按正文筛选语句目录、跳转、选中当前和相邻导航。连接后沿用原会话的字符串模式，离线拒绝有歧义的边界。Q01、Q02、R01 仍为部分覆盖。[PostgreSQL 语句导航](development/postgres-statement-navigation-20261107.md)

2026-11-07 源码增量。PostgreSQL 查询页接入原生菜单的本地编辑、保存及查询执行命令，区分选区、当前语句和全部。Q01、Q02、Q03、R01 继续按部分覆盖记录。[PostgreSQL 查询菜单](development/postgres-query-menu-commands-20261107.md)

2026-11-07 源码增量。PostgreSQL 支持跳转本地保存查询的正文命中，并可从全文搜索或保存列表把完整 SQL 插入活动查询的原选区。Q03、R01、W03 继续按部分覆盖记录。[PostgreSQL 保存查询导航与插入](development/postgres-saved-query-navigation-20261107.md)

2026-11-06 源码增量。MariaDB 11.4.13 普通 InnoDB 表可在同一连接内复制结构或结构及数据，支持目标同库或跨库。采用 MariaDB 原生表状态和实例标识核对，沿用准确目标确认及分阶段回执。M01 为部分覆盖，暂不发布。[MariaDB 整表复制](development/mariadb-table-copy-20261106.md)

2026-11-06 源码增量。MySQL 的「复制表结构」和「复制表结构及数据」可选择同一连接下的另一个现有数据库。预览绑定目标库，提交前复核其目录选项和新表占用。M01 为部分覆盖，暂不发布。[MySQL 跨库整表复制](development/mysql-cross-database-table-copy-20261106.md)

2026-11-06 源码增量。SQLite 普通表可向另一个已保存的可写 SQLite 连接复制结构或完整数据，来源以只读方式打开。M01 为部分覆盖，暂不发布。[SQLite 跨文件整表复制](development/sqlite-cross-file-table-copy-20261106.md)

2026-11-06 源码增量。SQLite 普通表支持在同一文件中复制结构或结构和数据。复用只读预览和可取消的建表事务，复制显式索引并重新绑定自引用外键。M01 为部分覆盖，暂不发布。[SQLite 整表复制](development/sqlite-table-copy-20261106.md)

2026-11-06 源码增量。PostgreSQL 普通表可在同一数据库的可写 schema 中复制结构或结构及数据。复制经 SQL 预览和明确确认，使用事务创建新表并生成独立标识序列。M01 为部分覆盖，暂不发布。[PostgreSQL 整表复制](development/postgres-table-copy-20261106.md)

2026-11-06 源码增量。PostgreSQL 和 SQLite 的勾选查询结果可在 MySQL／MariaDB 的 InnoDB 目标表中映射和事务追加。沿用完整数据预检与确认提交。M04 为部分覆盖，暂不发布。[查询结果复制到 MySQL／MariaDB](development/query-network-record-transfer-20261106.md)

2026-11-06 源码增量。SQLite 勾选查询结果支持跨文件复制为新增草稿。逐格保留存储类型，目标列须能保留混合类型及负零。M04 为部分覆盖，暂不发布。[SQLite 跨文件记录复制](development/sqlite-sqlite-record-transfer-20261106.md)

2026-11-06 源码增量。MySQL 和 MariaDB 的勾选查询结果可直接映射为 SQLite 新增草稿，超出有符号 64 位范围的整数列与定点数以原文保存。M04 为部分覆盖，暂不发布。[MySQL 和 MariaDB 到 SQLite 的记录复制](development/mysql-sqlite-record-transfer-20261106.md)

2026-11-06 源码增量。PostgreSQL 查询结果可把勾选行映射成 SQLite 新增草稿。预先检查目标亲和性，防止精确小数文本被隐式转为 REAL。M04 为部分覆盖，暂不发布。[PostgreSQL 到 SQLite 的记录复制](development/postgres-sqlite-record-transfer-20261106.md)

2026-11-06 源码增量。MySQL 和 MariaDB 查询结果可暂存勾选行并生成 PostgreSQL 新增草稿。映射以协议原值判断二进制，并保留大整数和定点数原文。M04 为部分覆盖，暂不发布。[MySQL／MariaDB 到 PostgreSQL 记录复制](development/mysql-postgres-record-transfer-20261106.md)

2026-11-06 源码增量。SQLite 查询结果可暂存勾选行，在 PostgreSQL 目标表按逐格存储类型生成新增草稿。M04 为部分覆盖，暂不发布。[SQLite 到 PostgreSQL 记录复制](development/sqlite-postgres-record-transfer-20261106.md)

2026-11-06 源码增量。PostgreSQL 当前查询结果支持将勾选行映射为另一张表的新增草稿。同名重复别名按列位置确认，源 SQL 不重跑。M04 为部分覆盖，暂不发布。[PostgreSQL 查询结果跨库复制](development/postgres-query-record-transfer-20261106.md)

2026-11-06 源码增量。PostgreSQL 源表或视图可暂存勾选行的原值，在另一张 PostgreSQL 表核对目标和字段映射并生成新增草稿。M04 为部分覆盖，暂不发布。[PostgreSQL 跨库复制记录](development/postgres-record-transfer-20261106.md)

2026-11-06 源码增量。PostgreSQL 可写普通表支持按已应用筛选跨页删除，预览列出目标表、条件及准确行数，提交时复核完整匹配集合和行版本。D02 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 按筛选批量删除](development/postgres-filtered-delete-20261106.md)

2026-11-06 源码增量。PostgreSQL 可写普通表支持跨页更新已应用筛选的全部匹配记录。预览显示准确行数，提交前重新核对匹配集合及行版本。D02 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 按筛选批量更新](development/postgres-filtered-update-20261106.md)

2026-11-06 源码增量。PostgreSQL 记录表单支持 BYTEA 原字节查看、图片预览和另存，支持从文件载入十六进制赋值并沿原事务提交。D02、D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL BYTEA 文件操作](development/postgres-bytea-files-20261106.md)

2026-11-06 源码增量。PostgreSQL 可写记录表单与弹窗支持 JSON 节点替换、对象成员和数组结构操作，沿用当前字段赋值及既有事务。D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL JSON 节点与结构编辑](development/postgres-record-json-tree-20261106.md)

2026-11-06 源码增量。PostgreSQL 可在可写记录表单及记录弹窗编辑整行 JSON。输入与字段表单互换，沿原暂存、SQL 预览及事务提交。D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 整行 JSON 编辑](development/postgres-record-json-edit-20261106.md)

2026-11-06 源码增量。PostgreSQL 表和视图的记录表单支持原值记录树和整行 JSON。跨页沿原记录导航，表单输入和草稿与数据库原值分开保留。D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 原值记录视图](development/postgres-record-projections-20261106.md)

2026-11-06 源码增量。PostgreSQL 字段概况支持当前筛选范围的数值直方图。整数及 numeric 保留精确边界，NULL 与非有限值独立计数。D09 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 数值直方图](development/postgres-table-histogram-20261106.md)

2026-11-06 源码增量。PostgreSQL 不同值筛选支持最多及最少次数优先。全范围分组排序后限量，明确重读前保留勾选。D09 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 不同值次数排序](development/postgres-value-frequency-20261106.md)

2026-11-06 源码增量。PostgreSQL 可从表页已应用的筛选和排序生成独立 SELECT，沿用条件树、NULL 排序、主键补序及查询结果上限。R01 仍为部分覆盖，暂不发布。[PostgreSQL 当前筛选 SELECT](development/postgres-filtered-select-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页可按目录选列生成 SELECT、INSERT、UPDATE 和 DELETE 草稿。写模板保留位置参数，UPDATE 和 DELETE 使用完整主键并限定原表。D02 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 表页 SQL 模板](development/postgres-table-sql-templates-20261106.md)

2026-11-06 源码增量。PostgreSQL 可在草稿列表中直接编辑已暂存的新增记录，跨页保留原归属、操作顺序和整批预算。修改支持撤销重做，写库沿原事务。D02、D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 编辑新增草稿](development/postgres-edit-insert-drafts-20261106.md)

2026-11-06 源码增量。PostgreSQL 网格直接显示已暂存字段值、DEFAULT 和待删除行，复制使用当前显示的完整值。跨页、撤销和重做按原记录身份匹配。D02、D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 网格草稿值](development/postgres-grid-draft-values-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页可显式保存和恢复跨页草稿文件，保留已暂存的增删改、活动页及浏览条件。只读核验全部原行后一次恢复，写入继续使用原预览和事务。D02、D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 跨页草稿文件](development/postgres-draft-files-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页新增跨页草稿撤销与重做，覆盖单格、表单和批量暂存。重做保留原行快照，写入前沿用原事务复核。D02、D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 草稿撤销与重做](development/postgres-draft-history-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页可按字段保存本机记录模板，保留精确数值、字节和 NULL。应用时生成一组新增草稿，可单独撤销，再沿原预览与事务提交。D02、D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 记录模板](development/postgres-record-templates-20261106.md)

2026-11-06 源码增量。PostgreSQL 独立关联页可编辑选中的现有记录，沿用普通表单、暂存、SQL 预览和事务确认。目标行、源记录及外键在提交前复核。D02、D04、D05 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 编辑关联记录](development/postgres-related-edit-20261106.md)

2026-11-06 源码增量。PostgreSQL 父子记录弹窗可打开独立关联表页，继续按原外键范围读取。子记录页保留已应用的搜索，并支持分页及查看字段原值。D05 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 独立关联表页](development/postgres-related-table-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页可以从父记录查看入向外键关联的子记录，按约束搜索、翻页和展开原值。查询受列权限和行级策略约束。D05 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 查看子记录](development/postgres-browse-children-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页可从网格或记录表单只读查看当前行引用的父记录，支持复合键、只读账号、分区表及原值展开。D05 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 查看引用记录](development/postgres-browse-parent-20261106.md)

2026-11-06 源码增量。PostgreSQL 表页确认整批回滚后保留有效的跨页草稿，可修正并生成新的单次提交预览。提交结果待核对时保持编辑锁定。D04 和 R01 仍为部分覆盖，暂不发布。[PostgreSQL 回滚后修正草稿](development/postgres-rollback-recovery-20261106.md)

2026-11-06 源码增量：[PostgreSQL 复制勾选记录](development/postgres-batch-duplicate-20261106.md)支持按原页批量生成独立副本、逐条复核、整批暂存与撤销，沿用预览和原事务。D02、D04 和 R01 仍为部分覆盖，暂不发布。

2026-11-06 源码增量：[PostgreSQL 复制当前记录](development/postgres-record-duplicate-20261106.md)从网格或记录表单复制原值及已暂存值，按目录省略生成列和序列默认列，沿原新增草稿及事务提交。D02、D04 和 R01 仍为部分覆盖，暂不发布。

2026-11-06 源码增量：[PostgreSQL 逐条编辑勾选记录](development/postgres-batch-edit-20261106.md)支持当前页记录独立输入、原字段草稿撤回、整批暂存及撤销，沿用原行版本和单事务。D02、D04 和 R01 仍为部分覆盖，暂不发布。

2026-11-06 源码增量：[PostgreSQL 删除勾选记录](development/postgres-batch-delete-20261106.md)支持当前页多行勾选、原主键确认、整批暂存及撤销恢复更新草稿，沿用原行核对与单事务。D02 和 R01 仍为部分覆盖，暂不发布。

2026-11-06 源码增量：[PostgreSQL 批量填充字段](development/postgres-batch-fill-20261106.md)支持当前页勾选、统一多字段赋值、整批暂存与撤销，沿用原版本核对及事务提交。D02 和 R01 仍为部分覆盖，暂不发布。

2026-11-06 源码增量：[PostgreSQL 字段概况](development/postgres-column-statistics-20261106.md)沿已应用筛选统计总数、NULL、空字符串、不同值、极值及有限数值聚合。D09 和 R01 仍为部分覆盖，暂不发布。

2026-11-06 源码增量：[PostgreSQL 按不同值筛选](development/postgres-table-value-options-20261106.md)沿已应用条件对全范围分组，支持字面搜索、精确次数、包含及排除，并在明确应用前只加入高级筛选草稿。R01 仍为部分覆盖，暂不发布。

2026-11-05 接续[SQLite多页草稿分组恢复](development/sqlite-draft-groups-20261105.md)：第二版文件保留变更原页、页长与活动分组；Main在同一只读核验中为各组签独立新能力，全部来源按原窗口归属登记与清理。恢复后零读取切组、各组独立撤销／放弃、再次保存及统一事务已接通；Mac真实两owner正常应用重启、后组原值冲突拒绝和一次提交通过。第一版继续兼容；Windows、安装包和完整会话恢复继续，暂不发布。

2026-11-05 接续[MySQL／MariaDB多页草稿文件分组恢复](development/table-draft-groups-20261105.md)：新版文件保留有修改的原页号、页长及活动分组，旧版格式兼容；正式Main文件IO与原行独立只读核验保持，恢复后分组本地切换、独立编辑／撤销／放弃和再次保存，仍须统一预览并明确一次提交。关闭原表标签后新建表页的五基线Mac窗口验收及完整证据见报告；Windows、新安装、应用冷重启及完整会话恢复另验，暂不发布。

2026-11-05 源码增量：[MySQL／MariaDB多页草稿工作区](development/table-edit-workspace-20261105.md)补齐最多16个原页保留、各页独立撤销、缓存返回零读取、表单暂存跨页、干净页统一预览与一次事务。逐页放弃、全组已暂存变化保存及未知结果整组锁定同步接入；恢复仍是独立草稿视图，完整持久工作区／关联树及其它驱动继续。D04仍部分，不增加完整工作包或发行计数，暂不发布。

2026-11-05 源码增量：[MySQL／MariaDB提交结果核对](development/table-apply-recovery-20261105.md)补齐同批独立回执终态匹配、异常后旧草稿只读、禁止重新预览重放，以及用户核对后仅重新读取。已提交但刷新失败保留草稿，已确认回滚／未发送仍可修正；跨页工作区继续推进，D04保持部分，不增加完整工作包或发行计数，暂不发布。

2026-11-05 源码增量：[MySQL／MariaDB勾选逐条批量表单](development/record-batch-edit-20261105.md)补齐当前页各条不同值、完整表单／整行输入／树共用、窗口缓冲与整组一次暂存。Mac原五兼容基线明确两条UPDATE、取消零写入、单步undo／redo和准确清库通过；跨页选择、其它驱动与完整恢复继续，D04仍部分，不增加完整工作包或发行计数，暂不发布。

2026-11-05 源码增量：[SQLite勾选记录逐条批量表单](development/sqlite-record-batch-20261105.md)补齐当前页各勾选记录不同值、表单／JSON／树共用、取消不落稿及整组单步撤销；仍须原预览和明确集中提交。其它驱动、跨页选择与完整持久恢复继续，D04／R02保持部分，不增加完整工作包或发行计数，暂不发布。

2026-11-05 源码增量：[SQLite多页草稿文件及显式恢复](development/sqlite-table-draft-files-20261105.md)从准确私有原页保存，独立物理只读核验完整旧值及隐藏rowid／复合键，正常重启后明确恢复、再预览并一次确认提交。340项相关及Mac窗口范围见报告；完整崩溃恢复、未暂存输入和原撤销栈仍未实现，不增加完整工作包或发行计数，D04／R02保持部分。

2026-11-05 源码增量：[SQLite草稿逐页放弃](development/sqlite-workspace-page-discard-20261105.md)补齐16页工作区的单页移除与槽位释放，确认绑定准确来源，旧按钮／版本ABA不能移除新页；其它页原值及历史保持。保留整组事务及unknown锁定，不增加完整工作包或发行计数，暂不发布。

2026-11-05 源码增量：[SQLite跨页草稿工作区](development/sqlite-multipage-workspace-20261105.md)接通最多16个原页的草稿／撤销保持、缓存零重读、干净页统一预览和一次事务；晚期冲突回滚后全部草稿保持，unknown锁全组。391项相关、完整26958项与Mac三项原生通过，10既有平台跳过；其它驱动／批量／完整持久恢复及Windows／安装另验，不增加完整工作包或发行计数，D04／R02仍部分。

2026-11-05 底层增量：[SQLite多页统一事务](development/sqlite-multipage-edit-core-20261105.md)为跨页草稿补齐准确来源组合、单次原子提交、次页冲突／trigger回滚和整组ACK／撤权；Main／真实worker与Mac正式Electron协议链已验。跨页草稿保留／导航／统一预览UI仍需接通，不增加完整工作包或发行计数，D04／R02仍部分，暂不发布。

2026-11-05 源码增量：[任意查询结果的只读记录树与完整JSON](development/query-readonly-record-20261104.md)复用准确结果来源，覆盖当前／筛选排序／固定副本，SQLite有事实时保逐格存储类型，其它返回保协议原文；同名列、隐藏列、int64及Base64保持。Mac当前查询与磁盘快照完整整例和原SQLite两项回归通过，MySQL本增量实库、Windows及安装另验；跨页草稿／批量／持久恢复继续，D04／R02仍部分，暂不发布。

2026-11-04 源码增量：[SQLite只读表／视图记录树与完整JSON](development/sqlite-readonly-record-20261104.md)补齐原详情中的三种展示方式，真实类型、完整字段、显式TEXT词法树及只读JSON；共享树在只读状态隐藏编辑动作。Mac物理表和视图核零新增读取／零写入及文件哈希保持，原浏览与可写树回归通过；Windows、安装、任意SQL结果新树及持久恢复继续，D04／R02仍部分，暂不发布。

2026-11-04 源码增量：[SQLite记录树及节点编辑](development/sqlite-record-tree-20261104.md)复用原词法节点／结构模型与共享有界树，支持可写记录的明确TEXT解析、节点值及对象／数组结构操作，独占缓冲与旧来源保护，仍经原SQL预览及明确提交。Mac正式窗口核七类动作、取消及逐字精度；共享MySQL模型单元回归，跨驱动实机与Windows／安装另验，D04／R02继续部分，暂不发布。

2026-11-04 源码增量：[SQLite整行JSON编辑](development/sqlite-record-json-20261104.md)补齐可写记录整行typed输入与字段表单互换，保持原草稿、撤销／重做及集中提交；不新增数据库任务或持久化行值。136项相关、类型／构建及Mac两项完整窗口通过，完整树／节点结构编辑和跨平台安装另推进，D04／R02继续部分，暂不发布。

2026-11-04 源码增量：[SQLite关联独立表页](development/sqlite-related-table-20261104.md)接续反向及连续关联浏览，固定父键范围后复用表页筛选、分页、编辑、统计和完整导出；来源只在内存，重载后失效保护，原草稿保持。Mac两项真实窗口与Main／worker范围测试通过；Windows、安装包及完整关联树另推进，D05／R02继续部分，暂不发布。

2026-11-04 源码增量：[SQLite外键父记录只读浏览](development/sqlite-reference-20261104.md)从准确当前行／已暂存草稿明确读目录，再读父记录；复合／隐式父键、父亲和性和collation保持，父结构变化与来源ABA撤权，不写表或借用查询事务。完整单元26708通过／10既有条件跳过，131项相关、类型／构建及Mac原关系图与只读父记录窗口通过，Windows／安装及可写源页实机另验，D05／R02继续部分，暂不发布。

2026-11-04 源码增量：[SQLite二进制字段及文件](development/sqlite-binary-fields-20261104.md)接入Hex／文本／图片、文件载入缓冲和完整原字节另存，只读表页也可另存；原SQLite32768字节编辑预算、明确暂存／预览／提交保持。完整单元26668通过／10既有条件跳过，189项相关、类型／构建与Mac原SQLite编辑完整窗口通过，Windows及安装另验，D07／R02继续部分，暂不发布。

2026-11-04 源码增量：[SQLite只读表及视图行详情跨页](development/sqlite-row-detail-pages-20261104.md)在真实页边界沿已应用筛选／排序一次读取并打开新页首末行；页内仍零查询，来源变化、停止、空页和失败撤销自动打开。完整单元26650通过／10既有条件跳过，130项相关、类型／构建及Mac原SQLite表浏览完整窗口通过，Windows本增量及安装另验，D04／R02继续部分，暂不发布。

2026-11-04 源码增量：[SQLite可编辑记录表单跨页](development/sqlite-record-cross-page-20261104.md)沿原已应用筛选／排序读相邻页并选择首末行；任何表单输入或整页草稿均保留并阻止跨页。复用原Browser／Editor和集中提交，Mac真实窗口已覆盖迟到回包停止、空页、读失败和重启不复活，应用零写入；完整单元26621通过／10既有条件跳过，相关91项通过。Windows及安装另验，D04／R02继续部分，暂不发布。

2026-11-04 后续[记录模板原五基线实库验收](development/record-templates-live-20261104.md)：Mac arm64真实窗口分别验证MySQL 5.7／8.0／8.4、MariaDB 10.11／11.4，五项完整整例通过，原两行保持、明确新增三行、配置落盘与原生退出闭合，全部随机库精确清理。107项相关测试与严格类型检查通过，首轮菜单定位失败原件及快照保留；Windows本增量、安装包、SSH／TLS及冷重启窗口另验，D04仍部分，暂不发布。

2026-11-04 源码增量：[记录模板](development/record-templates-20261104.md)支持 MySQL／MariaDB 和 SQLite 按本机原连接／库／表保存明确选择的记录字段，显式预览后整批生成新增草稿，保留一步撤销与原集中提交。Mac arm64 的真实 SQLite 窗口验证了保存、精确值、零提前写入、明确提交和重启恢复；完整单元26562通过／10条件跳过，MySQL父页组件及本机持久化已测；MySQL／MariaDB 实库、Windows 本增量及安装包仍需验收。D04 继续部分覆盖，暂不发布。

2026-11-04 Mac 接续完成[列名搜索与单列内容适宽](development/grid-column-focus-20261104.md)：搜索只过滤设置列表，单列适宽保留隐藏尺寸、同名列身份与其它草稿。111 项相关单元、严格类型／构建和 Mac arm64 两项真实窗口通过；Windows 本增量、Intel、实库及安装另验，不增加完整工作包或发行计数，暂不发布。

查询页可直接查看当前标签所属连接的执行历史，初始范围由标签决定，允许在窗口中更改。全局历史仍显示全部来源。96 项相关测试、类型检查、构建及 12 个 Windows 离线窗口用例通过。新增用例验证左树选中另一连接、跨批读取、切换查询标签和全局入口，零数据库请求。Server-200 实库、macOS 与安装包另验。

执行历史可在卡片中分段查看完整 SQL，来源连接已删除时仍可查看。读取仅接受记录编号和原摘要，旧摘要不可打开变更后的正文。96 项相关测试、类型检查、构建及 Windows 的 7 个历史窗口用例通过。新增用例核对 CRLF 和代理对跨段保真、一次本地正文读取、零数据库请求及不改变工作区。macOS 和安装包另验。

查询页及原生工具菜单新增「仅执行选区」。没有单个非空白选区时拒绝执行，准备期间选区或模型变化也会撤销投递；原选区优先快捷键、当前语句和整段执行保持。266 项相关测试、类型检查和构建通过。Windows 真实 SQLite 整例核对空选区禁用、准确单次选区请求、前后写入哨兵零行、原事务与重启行为，以及两个临时窗口正常退出。MySQL／MariaDB 实库窗口、macOS 原生和安装包另验。

当前查询结果可逐个查看随附 SQL，共用固定结果的只读查看器，并提示长语句截断和参数模板。260 项相关测试、类型检查、构建及 Windows 三个窗口用例通过。真实 SQLite 当前结果在改写草稿后仍显示原 SQL，查看未增加执行请求。离线快照保存、重开及原 SQL 查看通过，零数据库请求，成功轮资源已核清。首轮旧测试夹具和快照菜单状态白名单失败原件已保留，修正后按原断言复验。macOS 原生、安装包及 MySQL／MariaDB 实库窗口另验。

查询结果与 SQLite 只读行详情新增字段名搜索，覆盖隐藏列，保留同名列和原序号。切换记录保留搜索，关闭侧栏清空。174 项相关测试、类型检查、构建及 Windows 真实 SQLite 整例通过，核对零额外读取及 34 条合成行保持原样。首轮内存测试的标题定位失败已保留，修正定位后原断言通过。macOS 原生及安装包另验。

SQLite 只读表及视图新增当前页行详情，展示隐藏字段和实际存储类型，支持按页内行号跳转。Windows 真实 SQLite 浏览整例验证了整数与同文本文字、int64、NULL、BLOB、排序撤下旧侧栏及打开和跳转时零额外读取，34 条合成行保持原样。173 项相关测试、类型检查和构建通过。首轮内存夹具缺 Monaco 端口、首轮窗口菜单受重绘影响的失败记录均保留，修正后按原门槛复验通过。D04／R02 仍为部分覆盖，macOS 原生及安装包另验。

SQLite 可编辑表的整行表单支持在当前页已有记录间前后切换，跳过待删除行。修改后可暂存并切换，校验失败会留在原表单。Windows 真实 SQLite 表格整例验证了双向切换、跳过待删除行、非法输入保留、暂存后返回及切换不读页、不写库；原集中提交和冲突回滚通过，两次正常退出及临时目录清理已复核。124 项相关测试、类型检查及构建通过。D04／R02 仍为部分覆盖，macOS 原生及安装包另验。

SQL 编辑器新增整行复制、上移、下移和删除，收在原生「编辑 → 行操作」和编辑器右键菜单。Windows 的 MySQL／SQLite 离线窗口验证了跨两行复制、移动、右键删除、逐步撤销、仅结果模式禁用及零 SQL 执行，原进程和临时配置均已清理。164 项相关单元、类型检查和构建通过。macOS 原生及安装包另验。

SQL 编辑器可从原生「编辑」菜单、右键菜单或 Ctrl／⌘＋/ 切换行注释。Windows 的 MySQL／SQLite 离线窗口验证了原生菜单、快捷键、双负号的方言差异、撤销及零 SQL 执行。164 项相关单元、类型检查和构建通过。macOS 原生及安装包另验。

SQL 编辑器可从原生「编辑」菜单、右键或 Ctrl＋G 跳到行列，从结果专注模式调用会恢复原编辑器。Windows 的 MySQL／SQLite 离线窗口验证了原生菜单、精确定位、取消回位及原正文和撤销栈保持。162 项相关单元、类型检查和构建通过。macOS 原生及安装包另验。

查询关闭时可明确保留草稿，再从「窗口」菜单重开独立标签。原 SQL、数据库上下文和布局可恢复，记录仅存在本次运行内存。Windows 的 MySQL／SQLite 离线窗口验证了保留、重开、明确放弃及零 SQL 执行。162 项相关单元、类型检查和构建通过。macOS 原生及安装包另验。

查询结果在右侧时支持拖动分隔条和键盘调整宽度，独立保存各查询标签的宽度。Windows SQLite 原生整例验证了键盘和拖动、窄窗暂时压缩、拉宽与重启后的恢复，以及原有排序和 SQL 执行次数。相关 255 项单元、类型和构建通过。macOS 原生及安装包另验。

SQL 工作区新增下方、右侧和仅结果三种布局。下方与右侧按查询标签保存，窄窗临时回退，结果专注模式随重启结束。Windows SQLite 原生整例通过，核对了分栏位置、窄窗回退、编辑器和网格实例、两级排序、重启恢复及原四次 SQL。相关 240 项单元、类型检查和构建通过。macOS 原生与安装包另验。

SQL 编辑器支持从原生「编辑」菜单或右键菜单将选区转为大写或小写。Windows 的 MySQL 和 SQLite 离线窗口均验证了只改选区、保留原模型、每次转换单独撤销，以及零 SQL 执行。类型和构建通过。修复内存夹具的 Monaco 初始化后，原 78 项格式化断言全部通过，相关 12 份套件共 170 项通过。macOS 及安装包另验。转换入口参照 Navicat 查询编辑器。[Navicat 编辑器说明](https://www.navicat.com/en/products/query-editing?product=navicat-premium)

SQL 查询支持在语句头使用 `NAME` 注释命名结果标签，复用本次执行语句与结果序号；无有效名称时沿用序号。该语法参照 Navicat 17。[官方查询结果手册](https://www.navicat.com/manual/pdf_manual/en/navicat_17/linux_manual/navicat_en.pdf)

相关 15 份单元共 509 项、严格类型和构建通过。Windows SQLite 原工作区整例通过，覆盖两种命名写法、未执行草稿隔离、重启后明确执行及原四次 SQL 边界。首轮 SQLite 原用例超时已保留，按原时限复验通过。MySQL／MariaDB 已核真实脚本分段模板，本轮未验其数据库窗口；macOS 与安装包另验。

查询结果新增常见值分布，按已返回范围内的完整原值排名，精确区分数值低位、SQLite 文本／字节和 NULL。可从分布项打开本地筛选草稿，应用或撤销均沿用原结果整理流程。D09 保持部分覆盖。[常见值分布](development/query-result-frequency-20261103.md)

SQL 高频编辑新增[语句导航](development/statement-navigation-20261103.md)：长脚本按完整正文搜索、分页、跳转与选中，复用原MySQL／MariaDB／SQLite分段规则，不执行SQL。O05保持部分，Mac两架构及安装另验，不增加完整工作包或发行计数，暂不发布。

SQL 高频编辑新增[本地语法检查](development/sql-syntax-check-20261103.md)：整份脚本、DELIMITER、问题定位和独立标记，不执行SQL。139项相关、类型／构建及Windows原窗口通过；MySQL本地grammar提示不代表服务器接受，MariaDB扩展／SQLite／Mac／安装另验，O05仍部分，不增加完整工作包或发行计数。

SQL 高频导航新增[查询中查看对象结构](development/object-definition-20261103.md)：物理表／视图完整只读 DDL、原查询会话及 SQLite TEMP 身份保持。本文声明导航和结构读取分开，完整语义与跨库依赖未完成；O05 仍部分，不增加完整工作包或发行计数，暂不发布。

SQL 声明定位后续[去除冗余候选计算并核对原 CI](development/definition-work-cost-20261103.md)，794 项相关、严格类型／同 2 GiB 构建及 Windows 双方言原完整窗口通过。准确 d066 的 Mac 两架构字段概况原件已核；原 Worker 超时和 arm64 引用退出未确认独立保留，不以专项代替全量或安装验收，暂不发布。

数据浏览新增[SQLite 全筛选字段概况](development/sqlite-statistics-20261103.md)，有界只读聚合、实际存储类型、NULL／不同值及准确极值，原页／草稿保持；277 项相关与 37 项定向分轮、类型／构建和 Windows 原完整窗口通过。另补[MySQL 8.4 关系图真实 Main／实库原例](development/relationship-diagram-live-20261103.md)，复合／自引用／跨库目标、完整定义保持及两准确库清理已核。D09／R02／E01 仍部分，不增加完整工作包或发行计数，暂不发布。

SQL 高频编辑新增[本文别名／CTE 重命名](development/local-rename-20261103.md)：F2、准确绑定组、名称冲突提示及整组撤销／重做，不执行 SQL。482 项相关、严格类型、同 2 GiB 构建及 Windows 双方言原完整窗口通过，准确资源核清；新 Mac／安装及字段／跨作用域／全局重构继续，O05 保持部分，不增加完整工作包或发行计数。

SQL 编辑新增[SQLite 本文关系引用](development/sqlite-local-references-20261103.md)：本地方言、嵌套 CTE、ASCII 折叠和原词导航，不执行 SQL；原函数误跳及共享补全竞态已修复。395 项相关、类型、同 2 GiB 堆构建及 Windows 双驱动原完整用例通过；旧 ARM 构建失败保留，新 Mac／安装继续独立验收，O05 仍部分，不增加完整工作包或发行计数。

SQL 编辑新增[MySQL／MariaDB 本文关系引用](development/local-references-20261103.md)：别名、CTE 链、派生及作用域隔离，Shift+F12 与原词选中跳转，不执行 SQL。203 项相关、类型／构建和 Windows 四次真实导航、正常 exit0 及资源核清通过；Mac／安装、SQLite 引用和完整语义另验，O05 仍部分，不增加完整工作包或发行计数。

高频数据剖析新增[全表数值直方图](development/table-histogram-20261103.md)：沿原筛选、独立只读事务，精确数值边界和近似浮点分明，NULL单列。322项相关、类型／构建及六端点2880次只读派生聚合通过；准确 ae5 三平台组件各两例、六份明暗原件已核。完整物理表实库 UI／安装待验，D09保持部分，不增加完整工作包或发行计数。

日常看表新增[只读关系图](development/relationship-diagram-20261103.md)：MySQL／MariaDB 选表、主外键、复合映射、自引用、未读目标、缩放及刷新，不修改数据库。准确 c1 的三平台各两例、平台／报告／退出及六份截图原件已核；另备实库读取门，连同原回归 81 项和类型通过，但尚未运行实库。实库／安装和完整 ER 正反向工程继续，E01 部分，不增加完整已验工作包或发行计数，暂不发布。

高频 SQL 编辑新增[常用函数参数提示](development/sql-signatures-20261103.md)：MySQL／MariaDB 与 SQLite 的固定签名、参数高亮、嵌套及快捷键，不执行 SQL。198 项相关、类型／构建和 Windows 三方言完整客户端通过，模型／源文件保持、资源核清；Mac／安装及完整语义辅助另验，O05 保持部分，不增加完整工作包或发行计数，暂不发布。

SQLite 高频数据筛选补齐[全表分组次数排序](development/sqlite-value-frequency-20261103.md)：全部匹配组排序后限量，既有勾选先确认丢弃、再明确读取。81 项相关、类型／构建、表／视图 worker 与 Windows 完整客户端通过，原数据及资源核清；Mac／安装另验，R02 仍部分，暂不发布。

高频结果筛选补齐[不同值按次数整理](development/query-result-value-frequency-20261103.md)：对已返回全部匹配候选排序，保留搜索、跨页勾选与原值身份；SQLite 同显示类型独立。184 项相关、类型／构建及 Windows 明暗组件通过；完整驱动工作区、Mac／安装另验，不增加完整工作包或发行计数，暂不发布。

跨平台门槛已补齐一项：准确 `0d3759b4` 的 [JOIN 原十二例](development/foreign-key-join-display-lease-20261103.md#0d3759b4-三平台实测闭合)在 Windows、Mac arm64／Intel 各通过，原几何、退出、arm64 模式恢复及上传原件均核对。仅该源码组件，后续功能、实库与安装仍分别验证，O04 保持部分，暂不发布。

高频筛选新增[服务器不同值次数排序](development/table-value-frequency-20261103.md)：定位常见／少见值，全部分组先排序后限量；265 项相关、六端点 450 次只读派生查询及 Windows 明暗组件另证。后续 [MySQL 8.4 真实物理表窗口](development/table-value-frequency-live-20261103.md)已通过 633 行／525 组、热门值跨 500 组、整页虚拟滚动、NULL／空文本／LIKE 及丢稿确认，准确库核清；Mac／安装及完整剖析继续，不增加完整工作包或发行计数。

MySQL／MariaDB 高频编辑补齐[本文声明导航](development/mysql-definition-20261103.md)：别名、CTE／派生、WHERE／ON、作用域遮蔽及明确库限定。187 项相关、84 项最终定向分轮通过，类型／构建与 Windows 三次 F12、一次 Ctrl 点击通过、资源已核；Mac／安装及完整语义辅助继续，不增加完整工作包或发行计数，暂不发布。

SQLite 高频编辑新增[本文声明导航](development/sqlite-definition-20261102.md)：准确别名、CTE／派生、遮蔽及复合分支，原模型范围、取消及零目录读取。268 项相关、47 项定向、类型／构建及 Windows 原整例通过，四次真实导航和资源已核；Mac／安装及完整语义辅助继续，不增加完整工作包或发行计数，暂不发布。

跨平台验收跟进：[JOIN 原生入口修复](development/foreign-key-join-ci-env-20261102.md)。原 e212 三平台均因 NODE_PATH 隔离守卫失败，尚无窗口业务通过；新增固定环境清洗运行器，保留原断言和门槛。260 项相关／类型／YAML 与 Windows 原十二例通过，新头远端及安装另验，不增加功能、完整工作包或发行计数，暂不发布。

SQLite 高频编辑补齐[字段悬停](development/sqlite-field-hover-20261102.md)：准确声明、main／temp、局部输出及最近查询层来源，复用原目录与串行生命周期。235 项相关、52 项定向及 4 项独立 SQLite 裁决分轮通过，类型／构建与 Windows 原工作区整例通过，原资源核清；Mac／安装及完整语义代码辅助继续，不增加完整工作包或发行计数，暂不发布。

外键 JOIN 新增[完整输出去重](development/table-foreign-key-join-distinct-20261102.md)：明细 DISTINCT、对应侧投影内排序、NULL 与模式草稿保留。373 项相关、类型／构建、六端点 360 次只读派生表查询和 Windows 十二例组件通过；新增三平台组件 CI，实际远端结果另验。物理表完整 GUI／Mac／安装及完整 O04 继续，不增加完整工作包或发行计数，暂不发布。

外键 JOIN 新增[HAVING 聚合后筛选](development/table-foreign-key-join-having-20261102.md)：13 运算符、独立嵌套组和稳定输出身份，改名跟随、同名重建不接管。354 项相关、类型／构建、六端点最终 2130 次严格模式查询及 Windows 十例组件通过，准确资源核零；任意多表、高级聚合及 Mac／安装继续，O04 部分，暂不发布。

前序[分组聚合](development/table-foreign-key-join-summary-20261102.md)记录保留：七种函数、有序 GROUP BY、别名与指标排序，保明细草稿和原 WHERE；321 项相关、类型／构建、六端点 1320 次查询和 Windows 八例组件通过。当前 HAVING 见上方新记录，O04 仍部分，暂不发布。

外键 JOIN 源码新增[双侧 WHERE 嵌套条件组](development/table-foreign-key-join-groups-20261102.md)：13 运算符、混合 AND／OR、16 组／8 层、局部应用／取消及稳定重编号；286 项相关、类型／构建、六端点真实外键表 840 次 SELECT、Windows 六例原生组件通过，准确资源核零。Mac／安装另验，O04 仍部分，暂不发布。

前序外键 JOIN [双侧多列排序与查询上限](development/table-foreign-key-join-order-20261102.md)记录保留：107 项相关、严格构建／类型、六端点 48 份合成 SELECT 与 Windows 明暗原生组件两例通过；当前 WHERE、聚合及 HAVING 见上方新记录。O04 保持部分，任意多表和高级聚合继续，暂不发布。

SQLite 开发源码新增[已有字段显式 NOT NULL 编辑](development/sqlite-not-null-20261102.md)：添加／保留／移除、原显式声明与 native 标记区分、STRICT／WITHOUT ROWID／INTEGER 主键规则、整批预览及原值回滚保护。31 份相关测试分轮共 1,013 项、严格构建及 Windows 十二模式单轮通过，明暗截图、旧预览和资源核清；Mac／安装及其余 R02 能力仍待验，保持部分，不增加完整工作包或发行计数。

SQLite 开发源码新增[已有 CHECK 编辑](development/sqlite-check-ui-20261102.md)：原表达式查看、增改删、行内／表级、生成字段附着与多行输入，同字段及主外键／UNIQUE 统一预览；局部草稿、原文及风险确认保持。952 项相关、严格构建与 Windows 十模式分轮验收通过，晚期真实回滚、明暗截图、SQL 及资源已核；Mac／安装及其它 R02 能力继续，不增加完整工作包或发行计数，暂不发布。

SQLite CHECK 推进至[Main／Runtime 独立事务](development/sqlite-check-engine-20261102.md)：有界补丁及准确计数、最终原名复制、完整字段／定义与四次比较，保持父键、行身份、序列及资源保护；实际检查状态只读核验，不能关闭检查。919 项相关、类型／构建及原八个 Windows 窗口整例通过，晚期真实回滚、九份旧预览和资源已核；编辑区与平台／安装继续，不增加完整 R02 或发行计数，暂不发布。

SQLite CHECK 推进至[限定引用私有定义及原名重建证明](development/sqlite-check-qualified-copy-20261102.md)：四种布局的完整依赖、精度和晚期真实回滚证明通过，最终表达式原文保持。31 项新专项、858 项相关、类型／构建及原八窗口整例通过，九份旧 SQL 预览和资源核清；Main／Runtime 写协议、编辑区、Mac 与安装继续，不计完整可用 CHECK 或发行，暂不发布。

SQLite 源码 CI 新增[管理职责分片](development/sqlite-ci-management-shards-20261102.md)：解决原管理作业超时造成后续专项无法执行的排布问题，保留 27 项完整清单、原时限和资源门，三平台各四组独立构建验收。61 项守卫、严格类型及独立 YAML 对照通过，远端实际结果待回读；不作为新增用户功能，不增加完整工作包或发行计数，暂不发布。

SQLite 已有 CHECK 推进至[准确声明模型与编译](development/sqlite-checks-plan-20261102.md)：原序号／SQL、有界表达式、增改删、NULL／冲突真实语义及四类约束名称交换。65 项新增、830 项相关、类型／构建及原八个窗口整例通过，九份旧预览保持且本轮资源核清；限定自引用私有重建、独立事务及编辑区仍待完成，未开放新 CHECK 写入口，不增加完整 R02 或发行计数，暂不发布。

SQLite 已有 UNIQUE 管理新增[原表重建编辑区](development/sqlite-unique-ui-20261102.md)：准确原文和增改删、有序复合／生成字段、冲突策略、局部草稿保护与主外键全批预览及单独风险确认。765 项相关、类型／构建及 Windows 八个窗口整例分轮通过；首轮定位失败及收尾超时、原目录保留，明暗截图和通过用例资源已核清。Mac／安装及 CHECK 等继续，不增加完整 R02 或发行计数，暂不发布。

SQLite 已有 UNIQUE 约束推进至[组合计划与独立事务](development/sqlite-unique-engine-20261102.md)：准确原补丁、Main／Runtime 重算、完整复制及四次比较、最终全部父键检查、自动索引合并和 WR 辅助方向证明。738 项相关回归、类型／构建及原 Windows 六个窗口整例通过，七份旧预览与资源核清，原失败保留；编辑区仍继续，不增加完整 R02 或发行计数，暂不发布。

SQLite 已有 UNIQUE 约束新增[准确声明模型与增改删编译](development/sqlite-unique-plan-20261102.md)：行内／表级、有序复合字段、生成字段、排序规则和冲突策略，原声明按序号／完整 SQL 绑定，未改主外键及原文保持。50 项新增原生语义及 711 项相关回归、类型／构建通过；尚无新写入口，独立事务与编辑区继续，不增加完整 R02 或发行计数，暂不发布。

SQLite 开发源码新增[已有主键编辑](development/sqlite-primary-key-ui-20261102.md)：原主键查看与增改删、有序复合字段、行内／表级位置、排序规则、冲突和自增设置，原文确认、局部草稿保护及整批 SQL／行身份／序列风险预览。661 项相关、最终 111 项定向复核、严格类型／构建及 Windows 六个原生整例通过；新原生重点验证复合主键与停用自增提交、重复键整批回滚，明暗主题、47 worker／12 App 退出和六个准确目录已核清。Mac／安装及其他约束设计继续，不增加完整 R02 或发行计数，暂不发布。

SQLite 已有主键管理推进至[Main／Runtime 与独立事务](development/sqlite-primary-key-engine-20261102.md)：原声明绑定的组合计划、整数ROWID身份迁移、WR复合换序、自增启停与换列、最终可靠父键／完整外键检查。新增真实 Main→worker 成功／回滚及异常保护，638 项相关、类型／构建及原四个窗口回归通过，能力和资源核清；主键编辑区继续，不增加完整 R02 或发行计数。

SQLite 已有约束设计新增[主键声明模型与编译](development/sqlite-primary-key-plan-20261102.md)：准确原 SQL 绑定、行内／表级、有序复合字段、排序规则、显式冲突和自增，支持独立增改删并保留其他声明。54 项新增原生语义、595 项相关、类型／构建及四个既有窗口回归通过；尚无主键写入口，身份／序列／父键迁移及界面继续，不增加完整 R02 或发行计数。

SQLite 开发源码新增[已有外键编辑](development/sqlite-foreign-keys-ui-20261102.md)：原声明查看与增改删、有序复合映射、局部草稿保护、同批 SQL 预览和额外风险确认；独立事务核对真实父键及具体违规，失败整批回滚并提供固定检查说明。541 项相关、最终 88 项定向复核、严格类型／构建与 Windows 四个原生整例通过；32 个受观察 worker、8 次 App 退出及四个准确目录核清。Mac／安装另验，主键修改等约束设计继续，不增加完整 R02 或发行计数，暂不发布。

SQLite 已有外键管理推进至[Main／独立事务链](development/sqlite-foreign-keys-engine-20261102.md)：原能力链接受结构化补丁，完整候选声明及具体外键违规均须核验；真实 Main→worker 成功／回滚、516 项相关及原窗口回归通过。新编辑区与 GUI 接续，不增加完整 R02 或发行计数。

SQLite 已有约束设计推进至[外键声明编译](development/sqlite-foreign-keys-plan-20261102.md)：准确区分行内／表级、重名／重复声明，生成结构化增改删并保留未改片段。488 项相关、类型／构建及原重建成功／回滚通过；Main／新外键事务／界面继续，不能算已可用 R02 外键管理或完整工作包。

SQLite 高频查询补齐[固定结果对比](development/sqlite-result-comparison-20261102.md)：明确键、完整类型帧、四类差异和原类型明细；同原文的类型变化也识别。Windows 原整例与相关回归通过；完整库表比较同步及 Mac／安装继续，不增加完整工作包或发行计数。

SQLite 高频查询补齐[列统计](development/sqlite-result-statistics-20261102.md)：当前结果和勾选范围的原类型计数、不同值、极值与精确数值聚合；不重查且明确混合值语义。Windows 原整例与相关回归通过，Mac／安装另验，不增加完整工作包或发行计数。

SQLite 高频查询补齐[临时整理](development/sqlite-result-memory-20261102.md)：当前标签保存、明确应用和丢弃筛选排序配置，沿新原行与逐格类型处理，不重发 SQL；Windows 专项与相关回归通过。Mac／安装另验，不增加完整工作包或发行计数。

验收跟进：[SQLite 字段重建本机布局读取](development/sqlite-rebuild-observer-20261102.md)修正测试总白名单漏项，保持原 293 个断言、准确目标与事务／退出保护。Windows 真实提交及回滚两例通过；原 Mac 失败仍待新提交复验，不增加功能、完整工作包或发行计数。

验收跟进：[SQLite 原生观察端口回传](development/sqlite-native-observation-20261102.md)减少被丢弃的历史传输，保留所有业务断言、身份检查和原期限。Windows 原只读整例通过且完整分页请求／原值与上轮相同；不算新功能或完整工作包，Mac 超时仍等实际 CI 核验。

SQLite 高频表格操作修复[展开筛选时原格被底栏挡住](development/sqlite-table-height-20261102.md)：最小窗口保留可点击数据行和完整修改计数／按钮；原编辑、冲突回滚及只读表页整例通过。Mac／安装和原失败继续跟进，不增加完整工作包或发行计数。

SQLite 高频查询新增[命名整理方案](development/sqlite-result-presets-20261102.md)：类型条件、多列排序、冻结边界、本机保存与新进程读回，先核完整字段再共同应用；Windows 实测没有增加数据库命令。Mac／安装和既有 CI 失败继续，不增加完整工作包或发行计数。

SQLite 高频查询新增[不同值勾选](development/sqlite-result-value-options-20261102.md)：类型化完整候选、搜索计数、分页、包含／排除、先写草稿后应用；Windows 实测没有增加数据库请求。Mac／安装与命名方案继续，既有 Mac 表页超时单列，不增加完整工作包或发行计数。

SQLite 高频查询新增[原格与勾选值快捷条件](development/sqlite-result-shortcuts-20261102.md)：当前格等值／排除、按存储类型分组的勾选列表、草稿审阅及整理历史；Windows 实测保持原四次 SQL 和数据库命令序列。不同值候选与 Mac／安装继续，不增加完整工作包或发行计数。

SQLite 高频查询新增[结果显式类型筛选](development/sqlite-result-filter-20261102.md)：手工 typed 条件、范围／列表／通配、嵌套组合、NULL 和清除，保原多列排序及整理历史；Windows 原工作区实测数据库命令序列不增加。不同值候选、单格快捷条件与 Mac／安装继续，不增加完整工作包或发行计数。

SQLite 高频查询新增[结果本地多列排序](development/sqlite-result-sort-20261102.md)：真实存储类型、int64／REAL 精确比较、固定 UTF-8 与原字节、列头追加优先级、独立草稿及撤销重做；不重发 SQL。Windows 原工作区整例及相关测试通过，Mac／安装和完整 typed 结果筛选另行推进，不增加 R02 完整工作包或发行计数。

SQLite 原字节读取已[接入实际 worker](development/sqlite-native-runtime-20261102.md)，任意查询严格校验 TEXT 编码，保留原类型、预算、ACK、取消及写入事实；Windows 源码工作区和 3783 项相关测试通过，Mac 与打包另验。此前[批次](development/sqlite-raw-frames-20261102.md)及[语句适配器](development/sqlite-raw-statement-20261102.md)保留为接入前实证，不增加 R02 完整工作包或发行计数。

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

R02 开发源码新增[SQLite 当前页勾选批量删除](development/sqlite-table-remove-selected-20261101.md)：准确冻结勾选行／原页／修订、菜单数量、确认后一次标记旧行并移除新增草稿、一步撤销重做及最终累计预算；临时禁用恢复签新凭据，旧回调不复活。Windows16文件374项、严格类型／构建、新批删及原复制／粘贴／编辑四例单轮通过；完整两行删除及首DELETE执行后并发冲突回滚、八正常退出／四目录清理与44个受观察worker关闭ACK已独审，旧单行入口及原断言保持。Mac／安装及本增量完整单元另验，不增加完整工作包或发行计数，暂不发布。

R02 开发源码新增[SQLite 当前记录复制为新增草稿](development/sqlite-table-duplicate-20261101.md)：更多→数据编辑的独立输入、原typed值及PK保留、生成列省略、取消零新增、确认单步暂存／撤销，准确源／唯一模态／旧回调与整批预算保护；正式预览后才写入。Windows专项12文件261项、严格类型／构建、新复制及原编辑／粘贴三例单轮通过，新增一行全部值和生成列、UPDATE＋首条INSERT执行后重复键整批回滚、六正常退出／三准确目录清理已独审；29个受观察worker关闭ACK核对，原夹具及独审脚本错误保留。Mac／安装及本增量完整单元另验，不增加完整工作包或发行计数，暂不发布。

R02 开发源码新增[SQLite 列头即时服务端排序](development/sqlite-header-sort-20261101.md)：读写／只读／视图共享准确页映射，点击循环方向和Ctrl／⌘多列优先级，从第一页沿已应用筛选读取；保留未应用筛选草稿，脏页沿原确认并核来源墓碑。Windows专项14文件195项、严格类型／构建、两份扩展原生及原查找三例均单轮通过，完整30次只读分页回包已独立重放逐格核对，六正常退出／三目录清理；原失败保留，本增量Mac／安装及全量单元另验，不增加完整工作包或发行计数，暂不发布。

R02 开发源码新增[SQLite 可写当前页查找替换](development/sqlite-table-find-20261101.md)：typed文字／NULL／DEFAULT、准确导航、显式正则／捕获组、单处或全部预览、TEXT原子暂存及单步撤销，原值／源代次／旧计划与线程硬门保持；只读沿原结果查找。Windows13文件263项专项、严格类型／构建及最终三个真实窗口单轮通过，Main提交和首条执行后冲突整批回滚、6正常退出／3目录清理已核；30个受观察数据库worker正常关闭、19个浏览器Worker真实terminate、自然1500ms超时与已post后停止均有原件。原菜单失败及临时库保留，新入口归更多→显示与导航，未改旧断言或时限。完整1,129文件23,242项通过／1平台条件跳过；Mac／安装／系统输入另验，R02仍部分完成，暂不发布。

R02 开发源码新增[SQLite 实际列顺序调整](development/sqlite-table-reorder-20261101.md)：完整准确排列、原声明跨度移动、纯重排或与类型／默认值组合，SQL预览及位置依赖独立确认后整批重建，按列名核全部原值和真实行身份。Windows专项16文件438项、严格类型／构建、新重排两例及原重建／区域粘贴共五例真实窗口单次通过；49个受观察worker、十正常App退出和五座准确目录清理已独审。新增真实横向滚轮导航并以1024px复验，保旧断言／时限／资源门；前一8a提交Windows／Mac arm64区域粘贴缺少横向导航的CI失败原件保留，不追认为通过。完整1,123文件23,105项通过／1平台条件跳过；新能力Mac／安装另验，R02仍部分完成，暂不发布。

R02 开发源码新增[SQLite 当前单元格区域粘贴](development/sqlite-table-range-paste-20261101.md)：准确格起点、按位置整矩形覆盖、typed预览和一次暂存／撤销；已有行拒绝DEFAULT，新草稿允许省略，不自动新增或跳过生成列。Windows专项287项、类型／构建与区域／原新增两个真实窗口通过；30个受观察worker、四正常App退出及两座准确目录清理已独审。完整回归23,038项通过、1项5秒超时及1平台跳过，原超时独立29项通过但不追认整轮全绿；系统剪贴板、Mac及安装另验，R02仍部分完成，暂不发布。上一准确dbf提交三平台六组SQLite CI仅核API success，不代替本增量或附件独审。

R02 开发源码新增[SQLite 单元格／勾选记录复制与粘贴新增草稿](development/sqlite-table-clipboard-20261101.md)：准确 typed 三格式、原生来源列名防生成列串位、显式字段／类型映射、有界预览、单次整批暂存及一步撤销／重做，继续使用原集中提交事务。Windows 专项169项、类型／构建及完整1,115文件22,900项通过／1 POSIX条件跳过；新旧两例真实窗口单次通过，真实More菜单与脏页标签往返、int64／BLOB／NULL、提交／冲突回滚、15个受观察worker及四正常App退出／两座准确临时目录清理已独审。系统剪贴板未操作，不用合成事件冒称OS通过；覆盖已有多格区域见后续专项，Mac／安装另验，R02仍部分完成。上一准确7b的Intel CI因20分钟取消，现按平台分两组保完整19项和原时限，未追认旧跳过，暂不发布。

R02 开发源码新增[SQLite 已有字段类型与默认值编辑](development/sqlite-table-rebuild-20261101.md)：树／对象列表右键及表页入口、累计 typed 修改、完整 SQL 预览、准确原表确认和独立整批事务。全部原值、生成列、真实行身份及精度四次核对，恢复约束／索引／触发器／序列并复核外键；WR 违规按具体主键匹配，未知不重放。最终 Windows 专项 13 文件359项、严格类型及构建通过，完整 1,109 文件22,747项通过／1 POSIX 条件跳过；两例真实窗口单次通过，17 个受观察 worker、4 正常 App 退出与两座准确临时目录清理已独审。中间失败及旧候选分别保留；Mac／安装另验，列重排与主外键约束设计继续，R02 仍部分完成，暂不发布。

R02 表重建继续补[私有连接与全量核对基础](development/sqlite-rebuild-driver-20261101.md)：独立固定保护模式、全列及真实 rowid／WR 编号逐值核对、逐列转换授权、进度取消和恢复关闭；真实 child worker 编译至提交及原盘回读通过。Windows 六文件204项专项、完整1,100文件22,563项通过／1平台条件跳过，严格类型及构建通过；百万逻辑游标不冒充实库性能。Main 业务能力、界面及移除编号后的上层门槛继续实施，不增加可用功能或三平台／发行计数。

R02 类型与默认值编辑推进至[SQLite 表重建声明编译基础](development/sqlite-table-rebuild-plan-20261101.md)：按原 SQL 跨度保留既有约束，核对生成列映射及候选名称，100 项核心及 35 项相关契约通过。尚未接入事务和界面，不增加可用功能计数；全量值精度核对、依赖恢复与原生交互继续实施，暂不发布。

R02 开发源码新增[SQLite 视图与触发器管理](development/sqlite-objects-20261101.md)：从库／对象右键及视图页明确创建、原文定义替换和删除，完整目录与风险确认、独立事务及真实 ACK；视图替换原样重建附属触发器，未知不重放。修复真实编辑器只读误判及连续正文丢失，SQL 与 CRLF 原文保持。最终 Windows 严格类型／构建、完整 1,096 文件／22,382 项通过、1 平台条件跳过；新增 3 例及 14 相关原生回归通过，33 对象 worker、6 提交／3 回滚、34 正常应用退出及 17 准确目录清理已独审。两轮原生失败和中间轮记录保留，Mac 新增量／安装另验，R02 仍部分完成，暂不发布。

R02 开发源码本轮新增[SQLite 表清空与删除](development/sqlite-table-maintenance-20261101.md)：完整有界目录／外键、观察行数与固定 SQL 预览，准确原名及逐风险确认后清空执行时全部当前数据或删除原表；自增重置明确选择，独立事务及真实 ACK，不关闭外键保护、不自动删其他定义。原表及同连接 main 表页的数据／布局草稿和任务保护；原查询不改，未知不重放。最终 Windows 严格类型／构建通过，完整 1,087 文件／22,171 项通过、1 平台跳过；新增 4 原生例及 10 相关回归单次通过，28 次正常退出与 14 个准确目录核清。后续准确 56c 三平台 SQLite 源码 CI 各 16 报告／24 例成功已独审，安装另验；字段类型／默认值及约束重建设计继续，R02 仍部分完成，暂不发布。

R02 开发源码本轮新增[SQLite 已有普通表重命名](development/sqlite-table-rename-20261101.md)：目录、依赖及单条SQL预览、准确原名确认、独立原生事务及真实提交／回滚／未知事实；同表往返与交错改名使用会话内已确认结构证明，外部同名重建不继承身份。原／新名的数据和布局草稿、旧请求及活动任务保持保护，查询SQL不改写。最终 Windows 严格类型及构建通过，完整 1,079 文件／22,002 项通过、1 平台跳过，10 个真实窗口单次通过、20 次正常退出及准确清理已核；准确9a三平台SQLite源码CI各15报告／20例成功已独审，安装继续独立验收。已有表类型／默认值、约束重建及完整生命周期继续，不增加完整R02计数，暂不发布。

R02 开发源码本轮新增[SQLite 已有表字段管理](development/sqlite-columns-20261101.md)：原生新增、重命名、删除及按实际版本开放可空性修改，完整目录与依赖预览、独立整批事务及准确提交／回滚事实。已有字段类型／默认值、列重排与主外键重建继续，不将原生ALTER增量计为完整R02。最终Windows严格类型和构建通过；完整1,071文件／21,849项通过、1平台专项跳过，11个真实窗口用例各单次通过，22次正常退出和11个准确临时目录核清；INTEGER/BLOB/非BMP常量、依赖重写、失败整批回滚、旧页及来源隔离有原件。首轮旧补全Worker原5秒超时及4项夹具失败保留，未改阈值；同一候选定向和完整复核通过，不追认旧轮。上一b8三平台SQLite各13报告／15例成功已独审；准确0f字段三平台源码CI各14报告／17例通过已独审，安装仍待验，暂不发布。

R02 开发源码本轮新增[SQLite 已有普通表索引管理](development/sqlite-indexes-20261101.md)：查看、创建、原子替换和删除，支持字段／表达式键、ASC／DESC、实际排序规则及部分索引 WHERE；自动主键／UNIQUE 约束索引只读。准确原表草稿保护、独立 DDL 事务、最小提交回执及原页安全刷新同步接入；提交未知后须明确刷新，切换标签不会自动解锁。修复导入／索引响应中断及清理期间晚到 ACK 的终态、原页通知和取消边界。最终 Windows 严格类型及构建通过，完整 1,063 文件／21,713 项通过、1 平台专项跳过；最终构建 9 个原生用例各单次通过，18 次正常退出和 9 个准确目录清理已核，导出四格式独立读回及真实事务帧另有原件。首轮 7 项 AST 夹具失败、早期类型／select 夹具错误及旧 178 两个 Mac 失败分别保留；未追认旧轮，不声明本增量 Mac／安装已验。R02 仍部分完成，暂不发布。

R02／F01 开发源码新增[SQLite CSV／JSON 导入为新表](development/sqlite-import-new-table-20261101.md)：完整来源检查后人工选择字段，复用正式 SQLite 设计器；真实建表回执及结构核验后明确继续，再进行整文件映射、预检和独立数据提交。两次事务分别展示，失败保留已建表，不自动删除或重试。补齐表页原生工具菜单导入及对象列表入口；预检跨自然 TTL 后明确撤权的组合边界同步加固。最终 Windows 严格类型、构建及完整 21,554 项通过／1 平台跳过；新表导入两例及四个原生回归单次通过，十二次正常退出和六座临时目录清理已核。首轮测试预期、旧定位及跨 TTL 撤权竞态分别修复并保留原件；Mac／安装和系统菜单输入范围见专项记录，R02／F01 仍部分完成，暂不发布。

R02／F01 开发源码新增[SQLite 现有表 CSV／JSON 导入](development/sqlite-table-import-20261101.md)：文件／编码、显式类型映射、完整预检及有界失败记录，准确目标确认后单次整文件事务。默认值、生成列、NULL／空串、64位整数／BLOB 和原查询事务独立；显式 OR ABORT 防止约束默认跳过／替换，保最小事务回执。同步修复共享 UTF-16LE／GB18030 读取的跨块非 BMP 丢字，原字符集映射及旧容错保持。最终 Windows 严格类型、构建、完整 21,450 项通过／1 平台跳过；导入、原工作区及原建表三窗口单次通过，Root 核原始帧、四条磁盘精确值、冲突回滚、源变化零写、六正常退出及准确清理。初期类型／夹具、编码原失败及中间候选分别保留。新功能 Mac／安装、原生工具菜单接线和后续导入模式另验，R02／F01 仍部分完成，暂不发布。上一 `fcd2c486` 三平台十项 SQLite 源码专项共 30 份原件已核，详见[后续复验](development/sqlite-table-create-20261101.md#后续跨平台源码复验)，不代替本增量验收。

R02 开发源码新增[SQLite 可视化新建表](development/sqlite-table-create-20261101.md)：字段及类型化默认值、主键／自增、复合索引／外键、STRICT 和 WITHOUT ROWID，先预览再准确确认，独立事务原子创建。Main 绑定原文档及连接代次，保存提交／回滚事实；任务中心显示目标及 DDL 语句数，不保存设计或默认值。最终 Windows 类型、构建及完整 21,269 项通过／1 平台跳过；真实建表和原工作区两项单次通过，Root 核原帧、两份真实任务回执、冲突零 DDL 回滚、四正常退出和准确清理。原夹具／类型失败及中间候选单独保留。已有表重建设计、导入和本增量 Mac／安装仍待验，R02仍为部分完成，暂不发布。上一 `03d8d5a9` 的三平台九项 SQLite 源码专项已绿，详见其后续记录，不代替本增量验收。

R02 开发源码新增[SQLite 新建数据库文件](development/sqlite-create-20261101.md)：原连接表单可创建并重新授权使用本机空库，拒绝覆盖既有文件及同名日志；仅返回准确文档／连接的令牌，不自动保存或连接。真实私有 utility 初始化、正常关闭和退出后才独占写入，失败保留目标事实，退出纳入原资源账本。Windows 新建及原工作区两项窗口单次通过，Root 核原帧、精度、零隐式用户工作、四正常退出及准确清理；完整 21,154 项通过／1平台跳过，类型与构建通过。Main 夹具首轮缺依赖失败保留，新建 Mac／安装待验，R02仍为部分完成，暂不发布。上一参数提交 `9b07a9bd` 的三平台八项 SQLite 源码专项已绿，详见其后续记录，不代替本增量验收。

R02 开发源码新增[SQLite 类型参数脚本](development/sqlite-parameters-20261101.md)：原表单九类型、全篇名称／整组值预校验、原生命名绑定、同会话多语句及原模板历史；小数和日期时间以 TEXT 绑定并明确亲和性，保有符号 64 位、NUL／BLOB 和原文精度，不借 MySQL 字面量。Windows 首轮新窗口及原工作区／当前语句／计划三回归均单次通过，Root 核六次参数请求、七类 UI 拒绝、配置隐私、事务／部分成功与八正常退出／目录清理；完整 1,030 文件 21,119 项通过／1平台跳过，严格类型及构建通过。原夹具统计接口失败保留；上一 a5 的 Windows／Mac arm64 七项 SQLite 已绿，Mac x64 原观察器收尾失败候选只修原子 pending 检查，不追认旧轮。新参数 Mac／安装待验，SQLite 结构设计和导入继续，不增加完整 R02 或发行计数，暂不发布。

R02 开发源码新增[SQLite 原会话执行计划](development/sqlite-explain-20261101.md)：单条查询及 DML 仅提交 EQP 包装，保原临时表／事务上下文、权限、取消与准确任务；四列原值构建有界树，表／原文切换不发请求，不推测 MySQL 指标。Windows 新计划及原当前语句／工作区三窗口单次通过，Root 核原始请求／driver 帧、零写及回滚、六正常退出和准确目录删除；完整 1,023 文件 21,017 项通过／1平台跳过，构建通过。原类型、列头定位和配置保存观察前置失败分别保留。上一 b606 的 Mac x64 六项 SQLite 通过，Windows／Mac arm64 当前语句原失败和新候选复验分开登记；当前新计划 macOS／安装待验，不增加完整 R02 或发行计数，暂不发布。

R02 开发源码新增[SQLite 执行当前语句](development/sqlite-current-statement-20261101.md)：原模型全文及 UTF-16 光标定位、完整触发器、原会话事务及失败原文范围；不预执行其它语句，原生单语句复核在 step 前完成。Windows 真实菜单／快捷键专项通过，8 次当前语句及 1 次普通执行、前后哨兵零写、原事务回滚、两次正常退出和同配置重启零重放均核对；完整 1,019 文件 20,957 项通过／1平台跳过，构建通过。原观察白名单失败单独保留；当前候选 macOS 两架构及安装另验，不增加完整 R02 或发行计数，暂不发布。前轮 `7dce0736` 的 SQLite 五专项已在 Windows、Mac arm64／x64 全部完成，API 步骤成功与原始报告独审范围分开登记。

R02 开发源码新增[SQLite SQL 结构与数据导出](development/sqlite-schema-export-20261101.md)：表／视图仅结构、表结构及全部筛选数据，恢复原 CREATE、显式索引、触发器及准确 AUTOINCREMENT 高水位；触发器在数据之后创建，旧 INSERT-only 默认保持。Windows 三文件独立回放核定义／精度／外键、37 行源保持、筛选 28 行、高水位 9000→9001 与触发器时序，正常双退出和重启通过，原四项窗口各单次回归通过。完整 1,018 文件 20,851 项通过／1平台跳过，构建和最终独立类型检查退出0。保留末尾行注释的必要换行与旧失败；同时实证并修复 Windows 8.3 路径身份误拒，不放宽原值或文件保护。上一 `28c18800` 的 Mac 两架构 SQLite 已绿，Windows 原编辑拒写失败保留；新候选跨平台及安装另验，不增加完整 R02 或发行计数，暂不发布。

R02 开发源码新增[SQLite 表格草稿与集中提交](development/sqlite-table-edit-20261101.md)：读写文件连接的可靠行定位、typed 增删改、默认值省略、撤销／重做、SQL 预览及独立整批事务；逐条完整原值保护，旧来源及未知提交不重放，最小提交事实重启恢复。Windows 编辑窗口的三项混合提交、第二行冲突整批回滚、独立磁盘及任务库核验、正常双退出和重启通过；原查询／分页／四格式导出窗口各单次回归通过。完整 1,017 文件 20,814 项通过／1平台跳过；随后仅编辑终态展示异常的反例修复及最终 53 项相关、严格类型与构建通过，旧失败原件保留。新候选 Mac 两架构及安装另验，结构设计和导入仍待接入，不增加完整 R02 或发行计数，暂不发布。

R02 开发源码新增[SQLite 全部筛选行流式导出](development/sqlite-table-export-20261031.md)：从已应用条件和多列排序读取单一只读快照，选择／重排字段，完整输出 CSV、JSON、SQLite INSERT SQL 或 XLSX；原 DB 正常退出确认后才原子替换文件。实际超过32MiB文件、1,000,001行及三种源编码／NUL／BOM／非法TEXT拒绝通过；Windows第二页导出四格式各1353行、独立读回及SQL类型回放、源1537行保持和两次正常退出通过，原查询／分页窗口回归保持。完整1007文件20722项通过／1平台跳过，构建及最终严格类型检查退出0；新候选Mac仍待CI。首轮chooser、文本损坏、XLSX读取器及完整回归重复扫描超时原件分别保留，不增加完整R02或发行计数，暂不发布。

R02 开发源码新增[SQLite只读表浏览与服务端筛选／多列排序](development/sqlite-table-browse-20261031.md)：原表标签、独立只读快照、typed条件、LIMIT+1分页、16MiB原生／对象预算、准确取消及退出确认；不进入用户SQL历史或借用事务。核心66项、相关45项、搜索回归22项及构建通过；最终完整1001文件20627项通过／1平台跳过，最终严格类型检查退出0。Windows原查询单次及新表页单次均完成正常双退出、同profile重启、独立磁盘保持和成功目录清理。旧离线搜索5项原例通过／1实库跳过；首轮ABA、FTS白名单、窗口数据夹具与持久态等待失败分别保留。Mac两架构的规范路径测试预期已修，新候选仍待CI。表格编辑等仍待做，不增加完整工作包或发行计数，暂不发布。

R02 开发源码现已接入[SQLite 原连接与查询工作区](development/sqlite-workspace-20261031.md)：选择现存文件、main对象树、原查询编辑器、精度结果和事务控制。完整单元复核20567项通过／1平台跳过，后续最终相关569项及Broker22项通过，类型／构建通过；Windows正式窗口单次通过四次明确SQL、独立磁盘回读、正常双退出和同配置重启，零剪贴板操作。未确认资源阻新建、失效事务保持未知、旧库上下文不偷换均补有回归。Mac两架构新增独立源码CI，尚待实际终态；表格编辑等仍待接入，R02仅为部分，不增加完整工作包或发行计数，暂不发布。以下保留前序基础阶段记录。

R02 继续补齐[SQLite 原查询会话合同适配](development/sqlite-query-session-20261031.md)：复用原TaskEvent／QueryOutcome形状，脚本总行预算、200结果上限、冻结的完整前序事实、真实事务和准确任务取消；所有连接拒绝未授权ATTACH／DETACH及VACUUM INTO。终态通知异常不覆盖提交、前序失败或取消事实，禁止新写入但保留显式回滚。四文件34项SQLite单元分轮、最终类型／构建及Windows真实Electron utility的DELETE／WAL查询适配探针通过。尚未注册到broker或开放连接表单，R02仍待做，不增加客户端完整功能或发行计数。

R02 新增[SQLite 原生驱动基础](development/sqlite-native-driver-20261031.md)：现存磁盘文件、有符号64位及动态类型、原生触发器分句、结果ACK背压、真实事务与准确utility进程取消。修复 PRAGMA 在 prepare 阶段提前改变会话设置的问题，首版仅开放明确只读PRAGMA。WIN11-TEST不可达，授权回退本机Windows，最新10文件106项相关单元、最终类型／构建及真实Electron utility的DELETE／WAL精度、外键保护、中断恢复和账本清零通过。未接连接表单、IPC、查询页和退出流程，R02保持待做；macOS及安装未验，不增加完整功能或发行计数。

同步[迁移菜单重整后的旧回归入口](development/menu-regression-migration-20261031.md)：保持原业务断言和门槛，Windows临时窗口30个不同离线用例分两轮通过，两个系统剪贴板用例未在本机执行。原三平台CI各31失败及本机首轮4失败原件继续保留，不以专项通过替代全量或Mac验收，暂不发布。

M04 开发源码新增[表页勾选记录复制到已有表](development/table-row-transfer-20261031.md)：当前页／可见列的 typed 快照，显式目标连接、库表、映射、解释时区、SQL 预览及原独立事务确认；源选择、原页和草稿保持，旧来源／busy 世代保护与取消 ACK／令牌释放复用原链路。WIN11-TEST 不可达，授权回退本机 Windows 的 40 文件 621 项唯一相关用例分轮、最终类型及构建通过；原生默认 1 skip／list 1 声明通过。首次隔离资源创建拒绝保留；用户明确增补两准确库授权后，Windows／MySQL8.4.11实库窗口单次通过，取消零写、两行跨库精确提交、第二行冲突整批回滚、源三行保持及正常退出，独立逐行／owner／无依赖和零占用后精确清库核零。macOS、安装及自动跨时区传输未验，不增加完整 M04 或发行计数，暂不发布。

Mac arm64托管镜像更新另经[原字节审阅](testing/macos-image-renewal-20261027.md)登记准确 `20261026.0455.2`；50项镜像／清理租约单元、49项纯策略通过，原尺寸、租约和恢复门保持，新Mac原生流程仍待CI。上一提交Windows旧回归84通过／1失败，剩余专注模式退出旧名称已迁移，含剪贴板的整例未在本机重跑，不宣称全量CI通过。

Q03 开发源码新增[复制已保存查询](development/saved-query-duplicate-20261031.md)：从列表明确命名独立副本，保留完整 SQL、来源库状态及原分组，原文摘要和组织代次在同一本地事务复核，失败不产生半完成副本。同步修复“查询 → 已保存查询”未传初始分类的导航接线。WIN11-TEST 不可达，按既有授权回退本机 Windows：最终类型、10 文件 152 项相关单元、构建及真实窗口专项单次通过，包含取消零新增、精度、原记录及分组保持、两次正常退出、同配置重启和独立 SQLite 读回。沙箱启动、测试类型和首轮窗口失败分别保留；macOS、安装、活动草稿／事务组合及全量回归未验，完整 Q03 和发行计数不增加，暂不发布。

Q02开发源码新增[本会话自动提交开关](development/query-autocommit-20261029.md)：查询“事务设置”的独立入口、完整会话快照校验、活动事务开启前明确确认、同值零SET、原ACK事实保留及中断不重放。WIN11-TEST最终类型、两变更测试48项及首次构建通过，另11份未变测试391项原绿保留；默认门2项与窗口默认2skip／list2通过。Root独审原件、2923源图／109dist及c20候选113项。修正测试行键及外层TLS流绑定后，MySQL5.7／8.0／8.4、MariaDB10.11／11.4及严格TLS六组合各原整例通过；Root另核七准确库／45原线程事务为0。正式Windows源码窗口两例单次通过，原正文／结果／排序／历史、明确提交与双标签隔离通过，108项原件／五JSON／四原图已独审，窗口两准确库／七登记线程事务另核零；Main PID及底层关闭字段未单独采集，保原fixture证据边界。安装、macOS及真实取消／ACK丢失未验，所有原失败保留，见[分层实证](../tests/integration/acceptance-query-autocommit-20261029.md)，不增加完整工作包或发行计数，暂不发布。

D02开发源码新增[当前页勾选记录的多字段填充](development/table-selected-multi-fill-20261029.md)：多个独立typed字段整组校验、一次发布本地草稿及一步撤销／重做，仍需原表页明确预览与集中提交。保留原可靠键、完整来源和旧值保护；整组扇出必超预算时提前停止解析。WIN11-TEST最终类型、domain53／UI19项及构建通过，默认4skip／list4保持；Windows／MySQL8.4.11正式窗口四例单次通过，原单字段保持，四字段精确提交及第二行旁列冲突整组回滚、控制行保护与原App／observer关闭、精确清库闭合。Root独审原件、2918源图／6dd113App及两图／四JSON附件，独立核四库／原线程零残留。原UI同轮ABA禁用显示的3红、修正后的原断言复验和首次传输失败分开保留。安装、macOS、其它组合及SQLite持久化另验，不增加完整工作包或发行计数，暂不发布，见[分层实证](../tests/integration/acceptance-table-selected-multi-fill-20261029.md)。

F01／O01开发源码新增[CSV／JSON导入为新表](development/import-new-table-20261029.md)：库级入口、完整扫描及有限样本、可编辑设计、正式DDL确认／释放后显式进入原映射／预检／导入，完整原字节指纹绑定及唯一COMMIT前核验。产品相关33文件695项分轮单元及构建通过；六实例真实Engine各五例通过（合计6024行精度、12次COMMIT／18组拒绝回滚、连接／文件／库核零，含13484严格TLS）。后续WIN11-TEST全图类型、115项定向及默认／list关闭门通过，复用原113项App完成MySQL8.4正式CSV两例回归和独立JSON31行窗口：大整数原文、NULL／空串、样本外末条、原DDL释放、显式继续、Task／SQLite及正常退出闭合。Root独审185项原件并独立核全行／HEX后精确删除两库，见[实证](../tests/integration/acceptance-import-new-table-20261029.md)。原oracle／PID／悬停／封存器误报、私有监控／清理和只读准备失败分别保留；旧VM六文件已私有封存后精确删除。复杂设计、JSON缺失字段／复杂映射、窗口其它组合、安装及macOS待验，不增加完整工作包或发行计数，暂不发布。

D01／D03开发源码新增[全部筛选行的多字段统一赋值](development/table-filtered-update-multi-20261029.md)：真实表单增删独立字段，完整有序集合与值摘要绑定预览／确认／回执，每行一条多字段UPDATE、整批一个事务，保留完整旧值冲突保护及原单字段流程。同时修复Main释放失败身份／资源槽丢失及表单漏报父级清理错误。最终类型、16文件416项相关单元及构建通过；后续WIN11-TEST六实例原Engine复合例分别通过，每例61行单次提交、新增行隔离、末行冲突整批回滚、非法后字段零DML及原连接／spool／库核零，含13484严格TLS，见[六实例实证](../tests/integration/acceptance-table-filtered-update-multi-20261029.md)。后续Windows源码单字段回归及多字段正式窗口通过：61行整组NULL／精确金额／原字节／文本提交，跨页冲突前30行整批回滚，筛选外20行保留，Main完整集合／确认及原连接闭合；Root独审原件／截图、两库各81行及原DDL，准确清理后库／线程核零，见[窗口实证](../tests/integration/acceptance-table-filtered-update-multi-ui-20261029.md)。原类型／沙箱／表单失败、MariaDB11.4首次连接超时及首轮窗口匹配器失败／协调器异常退出分开保留，不重放旧写入。长任务取消／COMMIT未知、其它组合窗口、安装包和macOS仍待验，不增加完整工作包或发行计数，暂不发布。

Q02／C04开发源码新增[查询标签内切换默认数据库](development/query-database-switch-20261029.md)：真实目录选择和明确确认，在原物理会话锁内单次切换，缺库名报告时仅在明确ACK后固定确认；保持原正文／结果任务与已应用筛选排序，先持久化未知恢复上下文，不自动重放。WIN11-TEST全图类型、50文件1351项相关单元、默认／list关闭门及109项构建通过，Root已核229项原件与113项新候选。交叉检查的驱动OK回调／保留字别名已修正；Source01传输预检失败未应用源码。新双库及最小SELECT账户补权待人类回复，六实例、正式窗口、安装包和macOS均未验；不增加完整工作包或发行计数，暂不发布。

Q06开发源码新增[本标签参数显式内存复用](development/query-parameter-reuse-20261029.md)：默认不暂存；明确勾选后仅完整成功且同会话、同来源、同默认库确认才保留一组，重新打开仍须显式填入，忘记不清当前输入。九类型、动态手动项及精度沿原校验，旧来源／晚回／失败不能发布，值不进入工作区、历史或文件。WIN11-TEST全图产品类型、最终变更测试类型闭包、跨候选1070项相关接续回归及109项构建通过，Root已核原件；新增3项脚本恢复回归通过；最终Windows／13384正式窗口单次通过，两次原session参数SELECT、显式复用／忘记／Undo失效、正常App及原observer退出、独立SQLite隐私读回均闭合。两轮原生脚本失败与修正分别保留，不能追认旧轮正常收尾。完整Q06、安装／macOS及发行计数保持，暂不发布。

D01开发源码新增[表浏览每列NULL位置](development/table-sort-nulls-20261029.md)：多列排序可独立选择NULL置前／置后，列头改方向保留设置，分页／生成SELECT／四格式完整导出共用排序，范围预览及命名方案保留位置。WIN11-TEST最终类型、21文件434项相关单元及109项构建通过，Root已核原件；两轮新增测试夹具失败和封包器错误保留。新增隔离库实库授权尚待确认，六实例和正式GUI均未执行；不增加完整工作包或发行计数，暂不发布。

Q03开发源码新增[保存查询跨页批量删除](development/saved-query-delete-selected-20261029.md)：完整列出最多100条所选记录，按原摘要在单个本地事务核对并删除；任一条变化整批拒绝，保留打开草稿、组定义和磁盘SQL文件。用户单次授权本机CLI，类型、222项相关及109项构建通过；独立Windows虚拟机正式窗口单次通过，含真实25＋2分页、取消零删、精确批删两条、两草稿保持、两正常退出及同profile重启、独立SQLite9读回。Root已核原件和本例夹具清理，无在途任务。沙箱原子重命名EPERM原件及原断言复验分别保留，安装、macOS及128MiB预算实际样本另验，不增加完整工作包或发行计数，暂不发布。

Q03开发源码新增[保存查询列表直接重命名](development/saved-query-rename-20261029.md)：明确名称编辑、原记录摘要CAS和原子本地落盘，保留SQL、来源上下文及分组，改名不执行SQL；旧来源覆盖保存拒绝。最终类型、153项相关及构建通过，Windows正式窗口单次通过，两个owner正常退出、同profile重启、独立SQLite9读回及原夹具清理闭合，Root已核原件。两轮CLI夹具／类型和启动控制器路径语法错误分别保留；未单独采集实际App路径／PID，安装、macOS及系统输入法另验，不增加完整工作包或发行计数，暂不发布。

F01开发源码新增[全部筛选行导出的字段选择与顺序](development/table-filtered-export-fields-20261028.md)：CSV／JSON／INSERT SQL／XLSX 明确选择输出列并上下调序，未输出字段继续参与原筛选和排序，字段变化撤销原文件选择。WIN11-TEST 类型、165项相关单元、补充22项SQL审计及构建通过；增强六实例实库复合例全部通过，各格式1,105行投影及原全字段流程保持。正式Windows窗口单次通过，独立二进制后核逐行核对三个JSON并精确清理；原文本协议比较器失败与恢复分开保留。安装、macOS及百万行性能另验，不增加完整工作包或发行计数，暂不发布。

查询工作区修复[结果操作栏换行与原生分栏准备](development/query-result-toolbar-20261028.md)：保留按钮并横向浏览，Windows真实操作栏高35像素；分数DPI单次有界补偿及Windows临时目录收尾不降低原尺寸、`>410`或120秒门。本轮授权的本机类型／148项相关单元通过，WIN11-TEST最终原生1项单次通过，含真实模型历史、SQLite9重启、双owner正常退出及准确目录删除。旧尺寸／外框校准／EBUSY失败保留；新macOS、安装及横向按钮逐项可达性另验，不增加完整工作包或发行计数，暂不发布。

F01开发候选新增[CSV／JSON整文件导入预检](development/file-import-preflight-20261028.md)：流式检查完整来源、继续统计超出前200条的错误明细，显式导出JSON报告；预检零DML、不建立事务，正式导入仍单独确认。类型及60项预检定向、六实例18项真实Engine专项、Source07完整19612通过／1平台跳过及构建通过，Root已回读原件并核18个owner库／84登记线程／36文件流收尾；Source14正式Windows／13384窗口1项通过，原子更新／新增各1条、独立后核资源清零；旧排序套件初始化失败保留，新完整回归中的排序233项已通过，见[分层验收](testing/file-import-preflight-20261028.md)。当前不计为完整验收，不增加工作包或发行计数，暂不发布。

W01开发候选新增[关闭左侧／右侧查询](development/query-close-sides-20261028.md)：使用任一查询锚点，不切换活动标签，保留表页，沿原保存／放弃／取消及会话关闭链路逐项处理。新来源、重排和模态撤销旧菜单。Source13类型、177项相关单元及构建通过，Root已独立回读原件；Source14正式Windows离线窗口2项通过、零跳过／重试，两个owner正常退出并清理；默认3项跳过另记，原语法错误及非法RAM表身份失败保留，见[分层验收](testing/query-close-sides-20261028.md)。不增加完整工作包或发行计数，暂不发布。

W01开发源码新增[工作台标签重排](development/tab-order-20261028.md)：真实鼠标前／后投放，Ctrl／⌘＋Shift＋左右／Home／End 调序，保活动标签和最新原对象，顺序沿原设置持久化。WIN11-TEST 类型、16 文件 244 项定向及正式四文件窗口 11 通过／2 实库条件跳过，原模型在移动中保持、两组键盘 Undo／Redo 和同 profile 两个 owned 正常退出／重启恢复通过；虚拟机完整回归失败及原件单列保留；按已授权的连接不稳回退，本机类型／291项相关及正常权限完整19552通过／1平台跳过，仅同步旧行详情RAM测试基线，产品和原生脚本保持。首次类型、旧 RAM 夹具、投放微任务时序和错误单次撤销假设的原失败分别保留，见[验收记录](../tests/integration/acceptance-tab-order-20261028.md)。混合表页真实窗口、拖动中并发操作、实际文件绑定、活动会话／结果／事务、macOS 和安装另验，完整工作包及发行计数不增加，暂不发布。

Q03整合回归修复：`845b2d32` 的[三平台 CI 40631066083](https://github.com/zhao-yc/DBArk/actions/runs/40631066083)原有四条保存查询分页／矮窗／全文／正则取消用例真实失败，因插入目标说明产生第二个 `role=status`；改为普通 `aria-live` 段落并补实际 `null`／有效目标反例。新 Windows 四文件回归已通过原四例，未改原断言／期限；旧 CI 不追认成功，新的 macOS／安装结果另验，详见[原验收追加记录](../tests/integration/acceptance-saved-query-insertion-20261028.md)。

Q03开发源码新增[已保存查询插入原选区](development/saved-query-insertion-20261028.md)：保存列表与全文搜索两个入口重新核验完整正文，单次编辑／撤销，原连接、默认库和来源绑定保持，不执行SQL、不新建标签。WIN11-TEST类型、12文件143项专项、完整19490通过／1平台跳过及构建通过；正式Main＋Monaco两入口复合例一次通过，真实迟到回包按Escape后不改变模型／Undo栈，原owned正常退出。只读探测／控制器包装错误单列；实际文件绑定、重启、实库活动状态、macOS及安装另验，见[验收记录](../tests/integration/acceptance-saved-query-insertion-20261028.md)。完整工作包及发行计数不增加，暂不发布。

Q01补验[当前源码macOS关键字重启专项](development/sql-keyword-current-20261028.md)：8c85cdd3的新run40622537303在macOS26.6.2 arm64上，原upper／lower均单次通过，四owner正常退出及两目录清理，原5秒／120秒、Undo／迟到撤销／SQLite9／重启身份门保持。WIN11-TEST Node／类型及46项运行器预检通过；Root独立回读新旧ZIP、原报告及113运行文件清单。产品未修改，未证明旧失败根因，不追认旧bf候选；安装、系统Cmd+S和Intel未验，不增加完整工作包或发行计数，暂不发布。

O01开发源码新增[新建表 CHECK 设计](development/table-create-checks-20261028.md)：原新表设计器中命名表级约束增删改／重排、生效意图、实际能力读取和第三／第四确认，真实单条CREATE与SHOW／TC／CC交叉后核；普通、前缀、字段编码、生成列四路线保持原限制，MariaDB JSON隐式检查单独证明后再投影给原索引／外键核验。WIN11-TEST类型、20文件645项专项、完整19414通过／1平台跳过、构建和默认／list关闭门通过；Root已回读原件及冻结字节，见[验收记录](../tests/integration/acceptance-table-create-checks-20261028.md)。实库新增资源及事务探针仍待授权，原生窗口、安装和macOS未验，不增加完整工作包或发行计数，暂不发布。

O01开发源码新增[已有表 CHECK 约束管理](development/table-checks-20261028.md)：普通表双入口、真实目录与完整定义交叉读取、单项增删改及 MySQL 逐条启停、固定 SQL 和准确库表确认，单次能力及完整结构后核验。WIN11-TEST类型、分轮257／317项相关单元、完整19326项通过／1平台跳过、构建及默认／list关闭门通过。旧测试夹具缺依赖和一次测试进程通道中断均保留原失败；修后完整源码及原始日志已回读，见[验收记录](../tests/integration/acceptance-table-checks-20261028.md)。实库新增隔离资源等待单独授权，真实DDL／原生窗口、安装及macOS未验；不增加完整工作包或发行计数，暂不发布。

W01高频子能力新增[查找已打开标签](development/open-tab-search-20261028.md)：工具栏和Ctrl／⌘＋Shift＋A，按标题、连接、库表及类型本地AND搜索，键鼠切换准确原标签并滚到可见，保留正文及绑定。WIN11-TEST类型／构建、100＋25项单元分轮及独立正式24查询窗口流程通过；两处产品焦点／目标代次问题和末尾测试辅助错误的原失败均保留，新例严格正常退出闭合。表数据／活动事务、原生IME、安装／macOS及重启恢复另验，不增加完整工作包或发行计数，暂不发布。上一例程提交cfb3c6c2的三平台CI已终态success（Linux19077通过／10跳过），真实例程调用仍待新增隔离资源授权。

O02／Q06开发源码新增[例程调用草稿](development/routine-invocation-20261028.md)：侧栏实际入口、独立可取消参数目录和双读指纹、IN／OUT／INOUT及函数／零参脚本，打开前重新核验，衔接原九类型参数执行。WIN11-TEST完整类型、八文件170项相关单元、构建及默认／list关闭门通过；新隔离库预置因自动审批的授权范围限制尚未执行，实库／真实调用／清理及平台矩阵继续，不以SQL草稿入口计为完整可视化例程执行或工作包完成，不增加完整工作包及发行计数，暂不发布。

高频Q04新增[查询结果快照文件](development/query-result-snapshot-20261028.md)：当前已返回／固定结果真实保存，离线打开复用原网格、整理、比较与源SQL查看，精确值、二进制、NULL及负零保真。类型／构建、269项相关及100项旧查询回归分轮通过；WIN11-TEST两新进程完成真实Main文件IO保存／重开，原查询保持、准备／文件流程零数据库请求及精确临时文件清理闭合。原类型／RAM选择器／launcher身份与控制脚本失败分别保留；活动事务、安装、macOS及新提交CI另验，不增加完整工作包或发行计数，暂不发布。

后续补齐主工具栏“查看结果快照”，真实零连接／零标签可只读查看及完整另存；Windows五文件75项相关单元分轮覆盖、构建及两新进程真实文件流程通过，原名称／精确值／BLOB内层关闭／配置保持和精确清理闭合，见[全局入口验收](../tests/integration/acceptance-query-result-snapshot-global-20261028.md)。上一查询页提交ee36a9c8的三平台CI已完成success；全局提交f2857901的三平台CI已完成success（Linux18946通过／10跳过），本功能macOS窗口／安装版另验，不增加完整工作包或发行计数，暂不发布。

Q01／O04新增[按真实外键生成 JOIN 查询草稿](development/table-foreign-key-join-20261028.md)：单条出向关系、复合映射、LEFT／INNER及双方精简选列，打开前重核结构，原数据页草稿保留。最终类型、55项JOIN专项及构建通过；WIN11-TEST在MySQL8.4正式窗口完成唯一LEFT执行、精确BIGINT／DECIMAL／NULL及8个元数据任务收尾，INNER和自关联仅验预览／打开。原类型、控制器关闭、命令包装层环境及清理预检失败分开保留，准确测试库已独立清理；其它版本／跨库／权限／安装及macOS另验。完整构建器仍待后续，不增加完整工作包或发行计数，暂不发布。

高频 D02／D04 新增[表格草稿文件保存与显式恢复](development/table-draft-files-20261027.md)：有界无损文件、原连接配置绑定、原行只读核验和独立恢复视图，保存及恢复都不自动写入数据库，仍须预览并集中提交。开发头 1174b898 已推送，WIN11-TEST 380 项相关及后续 168 项定向分别通过；最新完整 CI 18,629 通过／10 跳过、类型和构建通过，三平台源码及安装应用通用回归各 82 通过／374 条件跳过，前一固定头的原件包另有独立校验。Windows 源码离线正式 Main 文件 IPC 整例通过，原值／字节及换端点拒读闭合，零数据库请求；首轮测试 API 类型失败保留。原完整单元及实库收尾失败保留，中转副本已核备份后清理，数据库操作仍因命名范围授权待补而暂停，本功能实库／表格窗口另验。完整工作包和发行计数不增加，暂不发布。

F01新增[CSV／JSON按可靠匹配键处理冲突](development/file-import-conflict-20261027.md)：默认新增之外显式选择跳过已有、新增或更新、仅更新已有，按服务器排序规则和可靠键逐条匹配，分别报告已确认处理／提交。补齐严格TLS排空后本地回收，保留真实close、错误及迟到回调门。WIN11-TEST最终类型、14项关闭回归、560项相关、完整18411通过／1平台跳过和构建通过；六实例30复合例闭合（MariaDB 11.4的2+3分批及原连接超时单列），严格TLS Windows源码窗口三轮通过、准确资源独立核零。保留旧失败及未登记连接未知事实；安装、macOS等另验，完整工作包和发行计数不增加，暂不发布。

F01 新增[SQL文件失败位置与真实回执](development/sql-file-import-20261027.md)：复用原扫描器显示解码后UTF16行列，区分执行／模式刷新／文件及收尾阶段，原ACK确认回滚、取消及严格连接关闭，影响计数不冒充提交行数。最终类型／1554相关／完整18276通过及1平台跳过／构建，六实例6复合例及Windows源码三轮操作整例通过，9准确库107登记线程及事务独立核零。保留参数拒绝回归、SLEEP正常ACK研究失败和GUI观察夹具失败；产品／单元／原构建在后续夹具修正期间逐字不变。真实故障、系统文件输入、安装及macOS另验；完整工作包及发行计数不增加，暂不发布。

前批查询选项布局在固定c9557490的四个CI job全绿，Mac x64源码／安装分栏原件各1通过，实际1400×942视口下最大值485满足原>410；旧403失败保留，详见[原件闭合](testing/query-warning-layout-20261027.md#mac-x64-原件闭合)。该证据不代替本批SQL导入的Mac功能验收。

前批查询执行选项的[工具栏空间回归](testing/query-warning-layout-20261027.md)：开关移至已有上下文行避免中文竖排。类型／1169相关／完整18210通过及1平台跳过／构建、Windows源码正式窗口通过，准确库及登记线程／事务独立核零；Mac后续闭合见上。旧连接迁移增加有界阶段诊断，原两例通过但旧超时根因未确认。[SQL导入实施前盘点](development/sql-file-import-next-20261027.md)保留为历史，当前实现见本批记录；不增加完整工作包或发行计数，暂不发布。

Q02新增[显式采集查询警告详情](development/query-warnings-20261027.md)：默认关闭、可见ROW_COUNT影响说明，逐原语句／CALL整体报告及离线查看，参数消息隐藏、服务端少存与独立采集预算明确；采集上限不停止原SQL。修复真实EOF警告计数的有符号读取。最终类型、839项相关、完整18154通过／1平台跳过、构建、六实例6整例及Windows正式窗口1整例通过；两轮14准确库、74登记线程及事务独立核零。保留首轮真实告知失败及夹具／统筹脚本修正；安装、macOS与既有CI退出失败分开记录，不增加完整工作包或发行计数，暂不发布。

Q02新增[查询脚本遇错继续](development/query-continue-on-error-20261027.md)：默认首错停止，显式开启才继续后续原SQL；逐错报告／定位、失败CALL片段丢弃、实际模式恢复、参数错误脱敏和100失败上限。修复真实MariaDB ANSI_QUOTES下的EOF有符号读取，不放宽协议门；完整18052通过／1平台跳过、最终类型／839相关／构建、六实例整例与Windows正式窗口通过。13个准确库和63个登记线程／事务独立核零；旧失败、观察器窄修及安装／macOS等未验范围分开记录，不增加完整工作包或发行计数，暂不发布。

Q02新增[本会话事务默认设置](development/query-transaction-settings-20261027.md)：查询工具栏读取和修改原会话默认隔离及只读属性，活动事务拒改，完整预期快照防止过期应用，SET后异常明确提示重新核对；已有正文、结果及历史保持。类型、372项相关、完整17888通过／1平台跳过及构建通过，六实例6整例与Windows正式窗口1整例通过；7个准确库和40个登记线程／事务独立核零。原失败、macOS／安装包等未验范围见专项，不增加完整工作包或发行计数，暂不发布。

D01／D02旧版本兼容新增[MariaDB备份锁研究结论](development/table-filtered-delete-mariadb-guard-20261027.md)：两实例验证正常DDL阻塞，也复现保护连接失效后原写事务受新增CASCADE影响；明确回滚并独立核零。该候选未采用，MariaDB／MySQL5.7跨页删除仍未完成，不放开版本限制，不增加实现／完整工作包／发行计数。

D06／Q01新增[冻结标识列](development/frozen-columns-20261027.md)：表与当前查询／固定结果按可见列前缀冻结，精确内部身份区分重复别名；表偏好、暂存及命名整理方案保存边界。最终类型、1612项相关和构建通过，Windows源码实库复合例核真实横滚、冻结列编辑提交、排序保持、方案恢复和JSON保序，准确资源独立核零；原完整回归1项旧夹具失败、窄修及未验范围分开保留。完整工作包、安装／macOS及发行计数不增加，暂不发布。

Q07新增[实际计划快照](development/analyze-snapshots-20261027.md)：正式实际分析结果保存，原工作台入口离线打开和另存，兼容旧估算v1；原文保真且不保存活动状态。类型、548项相关及构建通过；MySQL8.4／MariaDB11.4四项Windows源码窗口通过，离线零数据库请求，每组合三文件字节一致、两隔离库及已记录线程独立核零。完整工作包、安装／macOS和发行计数不增加，暂不发布。

Q07新增[SQL实际执行分析](development/query-analyze-20261027.md)：按真实版本处理MySQL TREE及MariaDB JSON，冻结原语句/连接/真实默认库后明确确认，保留原事务、取消及实际命令历史；错误后受限读取实际上下文，同会话纠正，不重发失败SQL。类型、466项相关单元及构建通过，六端口18项Engine和12项正式Windows源码窗口通过，5.7为明确拒绝路径；41个Engine产品连接、18个Engine库及12个窗口库释放清理，准确资源最终核零。原完整回归夹具失败、MySQL/Maria DML语义差异和后续测试修正分别留证；Q07仍为部分，不增加完整工作包或发行计数，暂不发布。

高频 D01／D02 新增[删除服务器全部筛选行](development/table-filtered-delete-20261026.md)的实现入口：完整筛选树和排序、准确行数预览、一次性确认、逐行旧值保护、整批事务及反向外键检查。仅开放已验MySQL 8.0.46／8.4.11，旧版方案未完成且明确拒绝。类型与1052项相关、六实例18整例及Windows源码窗口通过；147原产品连接和21快照释放，61行提交、第31行冲突整批回滚、20／81行独立读回与清理闭合。产品及原构建未变，原完整17353通过／1条件跳过与后续测试夹具复验分开记录；原失败及未验范围分开保留，完整工作包和发行计数不增加，暂不发布。

高频 D01／D03 新增[全部筛选行的跨页批量修改](development/table-filtered-update-20261024.md)：保留原筛选树和排序，全量流式旧值快照与准确行数确认，普通无索引字段的整批事务、并发冲突回滚及取消。类型／741项相关／完整17065通过加1条件跳过／构建、六实例12整例及Windows源码窗口通过；132原产品连接和36快照释放，61行提交、第31行冲突整批回滚、81行独立读回及精确清理闭合。原失败和收尾分类分别保留；安装／macOS及异常组合另验，完整工作包和发行计数不增加，暂不发布。

高频 D01／D03／F01 新增[二进制字段文件载入与原字节另存](development/binary-cell-files-20261024.md)：载入仅改字段缓冲，保留暂存／预览／明确提交；完整原字节另存覆盖只读结果，零字节与 NULL 区分，严格预算和来源失效保护。完整16881通过／1条件跳过、类型及构建通过；两处 GUI 夹具修正后产品及原构建逐字不变，新类型／106项及 Windows源码整例通过，两个文件及三行独立核对、正常退出和隔离库清理闭合。原失败及范围见专项，完整工作包和发行计数不增加，安装／macOS等另验，暂不发布。

F01新增[CSV／JSON导入提交方式](development/file-import-transaction-20261024.md)：默认每500行，另可整文件单事务提交，流式读取、实际事务位／MDL核验，提交与回滚未知不重放。类型／构建、550项相关、完整16774通过／1条件跳过及六实例54场景通过；独立读回排序修正后产品／配置／其它测试／原构建逐字不变，新类型和114项相关通过，Windows源码窗口0／500／2行及精确清理通过。原失败及统计边界分开保留；安装／macOS与真实ACK丢失另验，暂不发布，不增加完整工作包计数。

常用文件工作流新增[保存并复用CSV／JSON导入配置](development/file-import-presets-20261024.md)：只存输入解释及完整字段映射，显式应用后新读元数据和文件；具名列重排、整份不兼容拒绝、持久CAS和取消选择保原映射。Windows本机类型、313项相关、16661项完整通过／1条件跳过、构建及1项真实源码窗口通过；独立核对两行导入、修订4的SQLite配置及资源清理。原失败保留；安装包、macOS、GUI重启及系统文件选择输入未验，暂不发布，不增加完整工作包计数。

CSV 导入新增[首行字段名选项与无标题文件](development/csv-import-header-20261024.md)：默认保持有标题行为，无标题按列位置手动映射并保留首条数据；切换配置撤销旧预览和映射。类型／构建、548项相关、完整16561项通过／1平台跳过、六实例78组与3150行读回、Windows源码窗口准确两行导入和精确清理通过。普通与严格关闭、API文件选择与系统输入、安装／macOS等范围分别记录；暂不发布，不增加完整工作包计数。

Q01／D07新增[已返回结果写入已有表](development/query-result-insert-20261024.md)：当前筛选排序全部或勾选行的完整typed快照、字段映射、准确目标确认和整批一次事务；保留原查询、单次令牌、取消/未知状态不重放。类型／构建、307项定向、完整16457项通过／1平台跳过、六实例24行与60个原产品连接收尾，以及Windows源码窗口取消4行预览零写入、确认2行精确追加和正常退出清理通过。原失败保留；触发器等边界及安装／macOS另验，完整工作包与发行计数不增加，暂不发布。

D01／Q01补齐[从当前筛选生成 SELECT](development/table-filtered-select-20261024.md)：完整已应用嵌套条件、停用状态和多列排序，字段选择与顺序、本地预览、独立未执行查询，父页及待提交草稿保留。类型／构建、504项专项、完整16319项通过／1平台跳过、六实例384组及Windows源码窗口81行逐值对照通过，420个原产品连接释放及精确清理；原prepared的LIKE版本差异与失败另记。完整工作包及发行计数不增加，安装／macOS等另验，暂不发布。

Q03新增[执行历史预览与批量清理](development/history-delete-20261023.md)：单条、跨批次选择及已应用筛选全集，完整核索引与原文、准确数量后确认、事务与原子保存、取消保页和来源失效保护。完整16212项通过／1平台跳过、最终类型与构建通过；Windows源码窗口完成83条合成历史的取消、1／3／37条删除，最终42条逐条读回、保存查询／片段保持及正常退出。原夹具和超时失败保留，安装／macOS、运行中异常组合另验；完整Q03和发行计数不增加，暂不发布。

高频D01／D07／F01工作流补齐[当前筛选的完整流式导出](development/table-filtered-export-20261023.md)：完整条件树、停用和多列排序沿用，CSV／JSON／基本表INSERT SQL／XLSX不套当前页或1000行样本；父草稿保留、原连接严格收尾后原子保存。完整16101项通过／1平台跳过，六实例四格式1105行、60个原非观察连接收尾，以及Windows源码窗口50行页上的1105／369行导出与独立真实文件核对通过。视图不生成不可证明可写的INSERT；SQL不是备份，重新执行及跨时区恢复未验。系统保存输入、安装、macOS、自然异常和百万行另验，完整工作包及发行计数不增加，暂不发布。

D01新增[从服务器不同值筛选](development/table-value-options-20261023.md)：按原服务器列分组与精确计数，500组／50分页、全范围LIKE搜索、包含／排除完整NULL补集，保留原OR／嵌套／停用条件及多列排序。准确a37b16aa的[完整单元／六实例／Windows源码窗口](../tests/integration/acceptance-table-value-options-20261023.md)通过15978项／1条件跳过、360个原非观察连接收尾、540组与首批之外10组搜索，711生产文件逐个绑定最终Git树。原失败及清理保留；完整测试退出0，外层新增验收Markdown差异另有独立等价证明。确认使用一次性Electron API回答适配器，系统按钮输入／安装／macOS等另验；完整D01和发行计数不增，暂不发布。

O01新增[专用删除数据库](development/database-drop-20261023.md)：六类目录及完整定义重核、精确库名与四风险确认、单次DROP、库级结构互斥、草稿／事务保护和旧库链接退役。[本轮源码与实库验收](../tests/integration/acceptance-database-drop-20261023.md)通过完整15740项／1平台跳过、类型／构建、六实例12条删除及94d272fd的Windows正式源码窗口；18个矩阵随机库与原线程收尾，窗口原SQL保留／正常退出／无剪贴板。真实视图NULL、事件时间及退出观察原失败保留并精确清理；安装、macOS、权限不足与真实取消／部分失败组合另验，完整O01及发行计数不增加，暂不发布。

高频结果筛选新增[按不同值勾选](development/query-result-value-options-20261023.md)：原已返回全部候选、次数／搜索／分页、包含／排除的完整NULL补集和独立条件草稿，保留分组、启停和多列排序。b283173a的[Windows源码窗口](../tests/integration/acceptance-query-value-options-b283173a-20261023.md)通过66行／65种、50+15分页、4／64／63行组合及两格式精确读回；一次常量SQL、正常退出／原流关闭。完整15577通过／1平台跳过后仅补长值完整查看，最终328项／类型／构建通过；原失败和两批字节范围保留，安装与macOS另验，完整工作包及发行计数不增，暂不发布。

O01补齐[普通表重命名旧版兼容](development/table-rename-compat-20261023.md)：MySQL5.7.44及MariaDB10.11.19／11.4.13，完整有界视图关系证明、单条原生RENAME、原物理身份和三确认保护。7f14cee4的[六实例与三个Windows源码窗口](../tests/integration/acceptance-table-rename-compat-7f14cee4-20261023.md)通过12成功／6真实MDL取消DDL及三个窗口各一次往返、共6条成功RENAME，原行／完整定义／目录保持、正常退出和精确清理。完整15427通过／1平台跳过、构建及最终193项针对性检查通过；候选与提交仅声明的行尾差异另记。原失败保留，无回调取消分支仅RAM／源码补证；安装、macOS及其它版本／属性另验，完整O01及发行计数不增加，暂不发布。

O01新增[已有字符列跨字符集转换](development/column-encoding-20261023.md)：真实配对、整列及默认值字节预检、实际MAXLEN索引预算、独立COPY／排他锁与完整目录后核；受控时间默认及自增旁列保持。类型、1095项相关、完整15337通过／1平台跳过、构建及六实例实际Engine通过，共36成功／6预期唯一碰撞拒绝DDL；准确5d859ac7的[Windows正式源码窗口](../tests/integration/acceptance-column-encoding-5d859ac7-20261023.md)完成真实转换／恢复、原字节／定义／索引保持、正常退出及精确清理。旧夹具、丢稿重入、沙箱权限和utf8mb3弃用警告失败均保留；窄升级不忽略任何warning。安装、macOS及实际故障组合另验，完整O01与发行计数不增加，暂不发布。

O01新增[索引参与优化器切换](development/index-optimizer-20261023.md)：MySQL可见性与MariaDB忽略状态，单索引单属性预览／恢复，真实聚簇主键只读，旧删除／重建权限不放宽。类型、621项相关、完整15218通过／1平台跳过、构建和六实例实际Engine通过，共40组往返／80条原生DDL，5.7零DDL拒绝；准确347ab3a6的[Windows正式源码窗口](../tests/integration/acceptance-index-optimizer-347ab3a6-20261023.md)完成隐藏／恢复、原定义／目录／全行保持及精确清理。安装、macOS和实际故障组合另验，完整O01与发行计数不增加，暂不发布。

## 当前开发安排（2026-10-23）

O01新增[已有整数列自增启用／取消](development/column-auto-increment-20261023.md)：支持既有首列普通非唯一及复合BTREE索引，单字段单属性SQL预览和三项确认；独立短会话保留零值，COPY／排他锁并完整核对未改定义与目录。类型、949项定向、完整15120项通过／1条件跳过、构建和实际Engine六实例通过，旧确认回调及生成列重算反例保留。准确ccb7c42d的[Windows正式源码窗口](../tests/integration/acceptance-column-auto-increment-ccb7c42d-20261023.md)启用／取消与原定义、全行保持、正常退出、精确清理通过。整表生成列、未知依赖／实体／权限等明确只读；安装／macOS及其它故障组合继续，完整O01与发行计数不增加，暂不发布。

高频表页新增[按勾选原值筛选／排除](development/table-selected-filter-20261023.md)：完整NULL补集、旧OR／嵌套／停用状态整体AND，预览不查询，明确应用从第一页读取并保留多列排序；原值、200集合和全部条件预算保持。准确fbc9e471的[Windows源码实库窗口](../tests/integration/acceptance-table-selected-filter-fbc9e471-20261023.md)通过121原行／82旧筛选／第二页32行取值及42→22→0结果、预览取消保草稿和精确清理；类型、549项相关、完整15012项通过／1条件跳过、构建通过。原条件同步反例先红后绿及旧VM夹具失败保留，完整产品／单元字节与最终定义来源分开核验；其它实例、安装／macOS继续，完整工作包及发行计数不增加，暂不发布。

高频表页SQL模板新增[选列与字段顺序](development/table-query-template-columns-20261022.md)：SELECT投影、INSERT／UPDATE写入字段及顺序、搜索和50项分页、宽表精简；完整可靠键和200参数预算保持，默认四模板兼容。准确04891962的[Windows源码实库窗口](../tests/integration/acceptance-table-query-template-columns-04891962-20261022.md)通过三字段61行／精度／空串、两组参数、205列精简、父草稿和原库完整保持／精确清理；类型／599项相关／完整14950项通过、1条件跳过／构建通过。首轮沙箱权限失败封存，正常权限原断言复验；其它实例、实际写入、macOS／安装另验，完整工作包及发行计数不增加，暂不发布。

D09补充[按需非NULL不同值计数](development/table-statistics-distinct-20261022.md)：原列COUNT(DISTINCT)、同条聚合及原服务器排序规则语义；勾选零查询，显式执行、精确数量和回执类别校验。准确d63的[六实例与Windows正式窗口](../tests/integration/acceptance-table-statistics-distinct-d63c687a-20261022.md)通过ci／UINT64／BIT／NULL／字节及空集，120原非observer连接收尾；完整14919项通过／1条件跳过、类型／构建通过，首轮新错误阶段断言失败保留。分布／抽样、真实故障组合、macOS／安装继续，完整D09与发行计数不增加，暂不发布。

D01新增[服务器全部筛选行统计](development/table-statistics-20261022.md)：表／视图0～12列显式统计，计数／NULL、极值、精确SUM／AVG及近似标识，独立只读事务不包含父草稿。准确同一生产树的[六实例与Windows正式窗口](../tests/integration/acceptance-table-statistics-cc43008a-20261022.md)通过50页行／123全量、视图62行、UINT64相邻边界及未提交行隔离；108非observer原连接收尾，完整14780项通过／1平台跳过、类型／构建通过。首次5.7转换警告及GUI默认页大小失败保留，安全范围无符号整型定型修复不放宽警告门；取消等真实故障、macOS／安装另验。完整D01与发行计数不增加，暂不发布。

D05新增[父记录查看子记录](development/incoming-references-20261022.md)：真实入向外键目录有界续页，完整复合值和关系摘要约束只读子页，独立筛选／分组／多列排序，父草稿保留及取消／迟到围栏。准确同一生产树的[六实例与Windows正式窗口](../tests/integration/acceptance-incoming-references-0a1f5dbb-20261022.md)通过61项实际关系、13384目录50+1、55原非observer线程及精确清库；完整14604项通过／1平台跳过、类型／构建保持。首次夹具及GUI观察SQL失败原件保留；macOS／安装、GUI大目录与真实故障组合另验，完整D05与发行计数不增加，暂不发布。

O01新增[新建表字段编码](development/table-create-column-encoding-20261022.md)：真实目录读取及准备快照释放、逐列明确配对／继承、重排及确认回执；普通／生成共存／前缀三路径后核，前缀按列MAXLEN计算。准确`160cf86f`的[六实例与Windows源码表单](../tests/integration/acceptance-table-create-column-encoding-160cf86f-20261022.md)通过8次单条CREATE、真实大小写／精确字节、38任务线程及隔离库收尾；完整14477项通过／1平台跳过、类型与构建同字节绑定、Linux候选CI成功。两轮失败保留；五阶段来源及正常退出通过，Main逐条IPC、macOS及安装组合另验。完整O01与发行计数不增加，暂不发布。

O01新增[新建表数值生成列](development/table-create-generated-20261022.md)：实际新表表单支持多列VIRTUAL/STORED、前序草稿引用、普通属性恢复、三确认及完整CREATE后核；普通PK/index/FK保留。准确`8dda6963`的[六实例与Windows源码表单](../tests/integration/acceptance-table-create-generated-8dda6963-20261022.md)通过8次单条CREATE、16个生成字段、精确值及随机库收尾；最终类型／构建及完整14255项通过、1平台跳过，候选Linux CI成功。两轮5.7失败与精确清理保留；Windows表单尚缺内部来源清单及逐条IPC审计，macOS／安装组合另验。完整表达式、生成键及生成链继续，O01与发行计数不增加，暂不发布。

O01补齐[已有数值生成表达式修改](development/generated-expression-edit-20261022.md)：专属单列／单属性入口、旧新预览、四确认及强制COPY；MySQL VIRTUAL另WITH VALIDATION核旧行。准确`c99cf166`的[六实例与Windows正式界面](../tests/integration/acceptance-generated-expression-c99cf166-20261022.md)通过12次VIRTUAL／STORED修改、90条原连接严格关闭和随机库清理，MySQL四实例越界精确错误码通过；原数值、字节及NULL保持。Windows类型／368项相关／完整14041通过和1平台跳过／构建通过，Linux候选CI检查成功；正式窗口仅13384明文VIRTUAL，原一次提交／正常退出闭合。转换、完整表达式／依赖、新表／分区、macOS及新安装继续；旧macOS原生失败保留，完整O01及发行计数不增加，暂不发布。

O01新增[数值生成列设计入口](development/generated-column-add-20261022.md)：已有表单独追加VIRTUAL／STORED整数或DECIMAL生成列，实际候选与有界加减乘表达式、SQL预览／确认、完整目录和原生表身份重核。准确`f7348692`的[六实例与Windows正式界面](../tests/integration/acceptance-generated-column-f7348692-20261022.md)通过12次单条ADD、66条原连接严格关闭及随机库精确清理；包含严格TLS、一元正号规范化、原精度／字节保持、后续计算及旧计划拒绝。最终Windows完整13855通过／1平台跳过、类型与构建通过，Linux CI13846通过／10条件跳过；首轮夹具／观察SQL／本机并发失败原件保留。既有生成列修改／转换、完整表达式、新表／分区、macOS及新安装等继续，完整O01及发行计数不增加，暂不发布。

Q03新增[保存查询层级分组](development/saved-query-organization-20261022.md)：父子组管理、按组全文搜索、跨页100条有界选择／预览移动及整子树解散；独立组织元数据保留原SQL和来源摘要，全局CAS及原子写盘保护。最终类型／构建、完整13673项通过／1平台跳过；准确`05f4f33c`的[Windows正式窗口及独立SQLite](../tests/integration/acceptance-saved-query-organization-05f4f33c-20261022.md)首次通过58条资料、跨页27条、原绑定保存及两次正常启动，8次组织操作、零SQL任务／历史／秘密，2292输入和27封存保持。旧类型／夹具失败保留；macOS／安装版／窄窗及原生并发等另验，完整Q03及发行计数不增加，暂不发布。

Q02新增[定位未完成SQL](development/query-failure-source-20261022.md)：执行调度返回原模板UTF16范围，原编辑器只选择／滚动／聚焦；支持全文、选区、当前语句及参数模板，模型／正文／连接变化使旧定位永久失效。准确`2f8536a5`的[六实例与Windows窗口](../tests/integration/acceptance-query-failure-source-2f8536a5-20261022.md)通过，真实按钮与光标移动复定位保持原模型版本及单次查询，独立导出／SQLite及资源收尾闭合；完整13553项通过／1平台跳过、类型及构建通过。原生只实测全文及光标移动，其它模式与失效边界由单元／React接线验证；macOS／安装版另验，完整Q02及发行计数不增加，暂不发布。

Q02新增[脚本失败保留完整前序结果](development/query-partial-outcome-20261022.md)：普通／类型参数查询首错停止，保留前序完整结果及原筛选、多列排序、固定与导出，失败语句部分流丢弃，任务／历史仍失败。类型、最终构建及完整13354项通过／1平台跳过；[六实例及Windows正式窗口／独立原件](../tests/integration/acceptance-query-partial-a39363ee-20261022.md)通过，含严格TLS、真实CALL中途失败、用户回滚、两份精度导出及正常退出。准确`161098c1`六实例与`a39363ee`窗口间只有提示CSS差异；原失败保留且精确收尾。macOS／安装版／实库取消另验，完整Q02和发行计数不增加，暂不发布。

Q03补充[执行历史耗时范围](development/history-duration-filter-20261022.md)：整数毫秒含两端、零值／相等／单端限制，与时间、来源、结果及全文共同筛选；沿原工作线程和有界分页，不重发SQL。最终类型／构建及完整13315项通过、1平台跳过；准确`d469569e`的[Windows正式窗口与独立SQLite读回](../tests/integration/acceptance-history-duration-d469569e-20261022.md)首次通过58条合成历史、26条真实分页事件、非法输入保页及正常退出，87封存与2256输入不变。离线样本不代替实库测量，macOS／新安装另验；完整Q03及发行计数不增加，暂不发布。

O01新增[数据库默认编码编辑](development/database-default-encoding-20261022.md)：真实目录与原定义约束读取／SQL预览／明确确认，独立短会话只改数据库默认值，现有表列与数据保持。最终类型／构建及完整13180项通过、1平台跳过；[六实例及Windows正式界面](../tests/integration/acceptance-database-default-encoding-c1402756-20261022.md)通过单次变更、精度保持、新表继承及正常退出，含严格TLS。三次验收器失败保留，已精确清理原资源；29封存、32份矩阵摘要及2246输入不变。macOS／新安装／限权等组合另验，完整O01与发行计数不增加，暂不发布。

Q07新增[执行计划文件快照](development/explain-snapshots-20261022.md)：JSON／文本计划保存为有界文件，独立无连接窗口只读打开、查找与精确另存；原快照另存不受新诊断预算影响。最终类型／构建及完整12938项通过、1平台跳过；准确 `3898ad9f` 的[Windows实库保存／零连接重开／独立读回](../tests/integration/acceptance-explain-snapshots-3898ad9f-20261022.md)通过，两App正常退出、四文件原始／另存字节一致。首个Python跨API身份断言失败保留，修正独立reader后只重读原文件；58封存及2226输入不变。完整 Q07、macOS／新安装及发行计数不增加，暂不发布。

Q07继续补[查询分支包装层](development/explain-query-branches-20261022.md)：六类已知查询数组保留真实项层、原标志与路径，提供按JSON位置的分支标题及完整标题查找；合法多键包装不再误标未知，非法项和未知扩展仍告警。最终类型／新构建及完整12799项通过／1平台跳过；准确 `cb537597` 的[Windows旧离线组件／MySQL8.4正式实库及独立读回](../tests/integration/acceptance-explain-query-branches-cb537597-20261022.md)通过，原一次EXPLAIN／正常退出、分支完整可视、44封存及2212输入不变。上轮Windows／Mac arm CI旧status定位失败已窄修，本机复验通过，新矩阵另验；完整工作包与发行计数不增加，暂不发布。

Q07新增[执行计划属性与节点查找](development/explain-properties-20261022.md)：保留服务器原布尔／条件／索引字段、明确截断，从收起分支查找并展开聚焦；不额外执行SQL，原数值精度与包含关系保持。最终类型／新构建及完整12766项通过／1平台跳过；准确 `4b418bc1` 的[Windows MySQL8.4实库整例及独立读回](../tests/integration/acceptance-explain-properties-4b418bc1-20261022.md)通过原一次EXPLAIN／一个会话、属性真假原值及完整可视／正常退出，30封存及2209输入不变；首轮草稿等待失败保留。Q07全矩阵、新安装及macOS另验，暂不发布。

高频连接管理新增[批量整理分组与颜色](development/connection-organization-20261022.md)：分页选择与完整预览、严格元数据补丁、一次SQLite事务及全局CAS，不解密或改写凭据、不委派引擎；侧栏换组保留原节点及在途加载。最终类型／新构建及完整单元12684项通过／1平台跳过；准确 `01f9146f` 的[本机 Windows 离线窗口及独立 SQLite 读回](../tests/integration/acceptance-connection-organization-01f9146f-20261022.md)通过三连接隐藏选择、预览、应用及正常退出，秘密／历史均为零，25封存及2203输入不变；首轮测试分组定位失败保留。C01 完整工作包、安装／macOS矩阵及发行计数不增加，暂不发布。

高频结果导出新增[已返回快照 XLSX](development/result-excel-20261022.md)：正常导出窗口选择 Excel，沿当前行列及勾选范围，数值时间文本、NULL／空串／字节按原 DBArk 协议保留；完整预检后复用原流式背压／取消／原子文件路径，不重发 SQL。完整单元 12606 项通过／1 平台跳过、最终类型／构建通过；准确 `452dda7e` 的[本机 Windows 实库整例及独立 Python 原件读回](../tests/integration/acceptance-result-excel-452dda7e-20261022.md)首次通过原一条 SQL／两个文件、两行六列精确协议及正常退出。F02 完整工作包、安装／macOS矩阵及发行计数不增加，暂不发布。

查询工作区新增[两份固定结果只读对比](development/query-result-comparison-20261022.md)：明确选择匹配键，完整显示四类计数、差异分页及左右字段原值；保留精确数值、NULL、空串及字节，分批可取消，不执行 SQL 或同步。完整单元 12496 项通过／1 平台跳过、最终类型与构建通过；准确 `891a4cb8` 的[本机 Windows 实库窗口](../tests/integration/acceptance-query-result-comparison-891a4cb8-20261022.md)通过四类各一行、精确原值及正常退出，保持两条 SELECT 白名单与剪贴板零调用。四次原生准备失败保留，安装／macOS另验。完整 M03 库表比较同步仍待做，不增加完整工作包或发行计数，暂不发布。另补[离线控制台诊断](development/page-find-fixture-diagnostics-20261022.md)，保留旧 CI 的不同阶段失败，不将本机通过当作根因已清除。

查询结果新增[列统计](development/query-result-statistics-20261022.md)：当前列或可见列、已筛选全部行或打开时勾选行的计数、非 NULL 不同值、极值及精确数值合计／平均值；分批可取消，不执行 SQL，截断范围明确提示。完整 12343 项通过／1 平台跳过、类型与新构建通过；准确 c071f4d1 的[本机 Windows 实库单例及独立文件读回](../tests/integration/acceptance-query-result-statistics-c071f4d1-20261022.md)通过，含 21 位有限平均值、范围切换、原一次 SQL／两格式导出与正常退出。截断／取消及预算为 RAM 证据；旧基线 Windows CI 失败保留，安装／macOS等组合另验，不增加完整工作包或发行计数，暂不发布。

表数据新增[嵌套 AND／OR 筛选](development/table-filter-groups-20261022.md)：组合现有条件、先审阅再应用，服务器分页、复制来源与外键范围传递完整树，保留多列排序、命名方案及丢稿保护。最终完整 12218 项通过／1 平台跳过、类型与新构建通过；准确5dc77a25的[Windows实库单例](../tests/integration/acceptance-table-filter-groups-5dc77a25-20261022.md)完成81行跨页、精确末位、排序及方案恢复，成功轮正常退出和自建库清理通过。首轮102项夹具失败、首次原生方案定位失败及旧现场保持；安装、macOS及其它数据库组合另验，未增加完整工作包或发行计数，暂不发布。

查询结果新增[勾选值加入筛选](development/query-result-selected-filter-20261022.md)：当前列的已勾选原值生成完整 IN／NULL 草稿，与旧完整表达式按 AND 组合；先审阅再应用，保留多列排序并记一次整理历史。初次相关十文件 489 项、最终完整 12112 项通过／1 平台跳过、类型和新构建通过；准确8a2b8145的[Windows实库单例及独立文件读回](../tests/integration/acceptance-query-result-selected-filter-8a2b8145-20261022.md)通过，保持原一次SQL、两格式导出与正常退出；混合NULL、预算与旧回调仍为RAM证据。安装、macOS及极限规模界面耗时待验，不增加完整工作包或发行计数，暂不发布。

结果命名方案补足[Windows源码真实客户端重启](../tests/integration/acceptance-query-result-presets-restart-3270ebbb-20261022.md)：准确3270ebbb的同一配置两代各一次常量SQL，原完整嵌套筛选／停用原文／多列选项在第二代实际预览应用，并可一步撤销重做；临时密码不落盘、两代正常退出及目录清理通过，14封存／2143输入不变。产品树仍为原211de735；新安装／macOS另验，不增加完整工作包计数，暂不发布。

查询结果新增[命名整理方案](development/query-result-presets-20261022.md)：按连接在本机保存完整嵌套筛选、多列优先级、NULL及大小写，支持预览、新建、明确覆盖、仅重命名、删除和手动应用。元数据、连接来源、原文档、修订与结果租约分别复核，完整试算成功才一次发布并接通撤销。完整11921通过／1平台跳过、最终352项及构建通过；准确edd7bd57的[本机Windows实库窗口及独立读回](../tests/integration/acceptance-query-result-presets-edd7bd57-20261022.md)已通过原一次SQL、8次方案IPC、两格式导出和正常退出。跨标签为React证据、重开为SQLite证据，客户端重启／安装／macOS另验，不增加完整工作包计数，暂不发布。

查询结果[筛选与完整排序联动](development/query-result-filter-preserve-sort-20261022.md)：应用／清除筛选保持原多列优先级、NULL 和大小写；扩大结果导致非法排序值或预算失败时整份拒绝，保留原视图及历史。类型／构建及准确9469ed2a的[Windows两个实库整例及两组独立导出读回](../tests/integration/acceptance-filter-preserve-sort-9469ed2a-20261022.md)通过，原单条SQL与正常关闭保持。完整Linux的复制旧行序断言失败已记录，修正完整矩阵后七文件383项通过，新完整CI另验；失败原子性为RAM证据，安装／macOS另验，不增加完整工作包计数，暂不发布。

查询结果新增[暂存整理／应用暂存](development/query-result-memory-20261022.md)：同一标签内存保留完整筛选与多列排序，由用户明确应用到字段和可见列一致的新结果；完整试算成功才发布，可一次撤销。类型／六文件357项／构建及准确6e365406的[本机Windows实库整例与独立读回](../tests/integration/acceptance-query-result-memory-6e365406-20261022.md)通过：原单条SQL、两列NULL／大小写、暂存／恢复、原4行CSV／JSON及正常关闭。新查询复用为React RAM证据，安装／macOS另验；暂无命名、跨标签或跨启动方案，不增加完整工作包计数，暂不发布。

安装验收的墙钟回退误拒绝已转为[原TestInfo单调期限](development/native-original-monotonic-deadline-20261022.md)：沿原起点与120秒，不以当前时间补签；仍拒绝缺失／漂移、单调回退和超时。eb0ea00c的Windows源码正式首次模型四例、八正常owner和113原字节复核通过，后继合法负时间域另有305项RAM检查。旧741安装失败、后继安装及macOS结果分别保留，不增加功能／发行计数，暂不发布。

查询结果新增[多列排序面板](development/query-result-sort-panel-20261022.md)：独立草稿集中设置完整优先级、NULL及大小写，分页保留全部规则；一次应用保持筛选并接通整理撤销，预算拒绝保持原视图及草稿。原精确比较与旧视图保护保持，Linux完整11682通过／10跳过；首次VM及62诊断的应用前失败继续保留。[小数底边读取修正](../tests/integration/acceptance-query-sort-grid-fractional-20261022.md)有22项定向及独立1.75缩放实验；741仅克隆TLS失败，GUI未启动。后继准确2cdf5a6d的[本机Windows实库整例与独立导出读回](../tests/integration/acceptance-query-sort-history-2cdf5a6-20261022.md)已通过全部面板及原流程，原App／观察流正常关闭；本机整数视口、VM小数几何、安装和macOS分别记录，暂不发布。

结果筛选补充[键盘事件保护](development/query-result-filter-keyboard-20261022.md)：子控件已消费的事件及带修饰键Esc不误应用或关闭草稿，保持原筛选与整理历史。两项新增回归先失败，修正后类型、四文件171项及构建通过；准确2cdf5a6d的本机Windows实库整例已通过实际文本框Shift+Esc、原精确端点及原导出流程，其它消费／修饰情形仍为RAM证据，安装和macOS另验，不增加完整工作包计数，暂不发布。

结果网格新增[整理撤销／重做快捷键](development/query-result-history-keyboard-20261022.md)：Ctrl／⌘+Z、Ctrl／⌘+Shift+Z及Windows Ctrl+Y沿原完整历史，不抢输入框或编辑器撤销，旧租约和长按拒绝。类型、四文件200项及构建通过；准确2cdf5a6d的本机Windows实库整例已通过原单元格Ctrl+Z／Ctrl+Y、原按钮恢复及CSV／JSON独立读回，27封存和2113输入核对通过。其它组合及安装／macOS另验，旧失败与范围保留，暂不发布。

高频对象设计补齐[结构化JSON字段创建与识别](development/table-column-json-20261021.md)：共享严格类型、表单、预览及后核验，MariaDB只认完整本列JSON_VALID与实际固定编码；原依赖和默认值限制保持。类型／9文件208项／构建及[六组合真实Engine](../tests/integration/acceptance-column-json-six-20261021.md)通过，12个表场景、78条原连接真实关闭、六随机库精确清理。准确9d713bb8的[WIN11-TEST窗口](../tests/integration/acceptance-column-json-ui-9d713bb-20261022.md)单例通过真实新增／零DDL预览／一次应用／类型重读／原行及正常退出，四辅助关闭及随机库精确清理；新安装／macOS另验；O01及完整工作包计数不增，暂不发布。

新建连接新增[从MySQL／MariaDB URI填入](development/connection-uri-20261021.md)：明确用户、一次百分号解码、IDN／IPv6及端口，拒绝不认识的查询／TLS参数；只填表、清除URI输入、密码默认仅会话，复制来源传输及秘密不带往新目标。完整本机11664项／1平台跳过、最终类型／63定向及构建通过；准确491f81e3的[本机Windows实库整例](../tests/integration/acceptance-connection-uri-491f81e-20261021.md)通过URI拒绝参数／填入及明确保存，并继续原字段悬停／模板／查询／参数／草稿恢复、正常退出与数据定义保持／精确清库。安装／macOS及其它版本另验，C01／C03仍部分，暂不发布。

准确b4a22208的[完整CI回归](development/main-ci-regression-39617503113-20261021.md)发现Linux光标RAM测试15项缺失新增闭包依赖，Windows固定C#编译预检失败。提取正式作用域门并保持原断言后48项光标及19项Worker通过；Windows本机原／诊断版编译均通过，但原runner根因未证，新增固定阶段证据不降低60秒和签名／关闭门。完整单元首轮本机五项Worker构建超时保留，两worker完整复验11664通过／1平台跳过，修正提交b0a3aa0d的CI39621803878已通过Linux类型／609文件11616通过（10跳过）／构建，[三平台源码／安装及原件核对](../tests/integration/acceptance-main-b0a3aa0-ci-20261022.md)现已通过本轮离线范围：各阶段80通过／321跳过，六专项和12正常owner；原失败根因不倒推，后继URI／JSON及私网实库分别验收，暂不发布。

高频查询结果新增[整理撤销／重做](development/query-result-history-20261021.md)：按整步恢复筛选和多列排序、NULL位置及大小写，独立完整试算后原子发布，不执行SQL；新结果／列布局／连接变代撤销历史，旧回调不重放。类型、6文件343项及构建通过，含真实QueryTab RAM端口、空结果、精度、20步与文本预算、复制和导出后继续撤销；准确b4a22208的[本机Windows实库整例及独立CSV／JSON读回](../tests/integration/acceptance-query-result-history-b4a2220-20261021.md)已通过多列优先级与空结果往返及全部原流程，一次查询、两个2行文件、正常App及原观察流关闭。VM准备策略拒绝且未启动，按授权回退本机；安装／macOS另验，暂不发布，完整工作包计数保持。

高频SQL编辑新增[字段悬停](development/sql-field-hover-20261021.md)：真实类型／NULL／默认值／属性／备注，按作用域及物理会话定位；歧义不猜、计算别名不套型、临时遮蔽与ALTER保护保持，纯文本不可变成HTML或命令。类型、138项／构建及另122项真实Worker bundle回归通过；准确7f926c41的[本机Windows源码实库整例](../tests/integration/acceptance-sql-field-hover-7f926c4-20261021.md)通过精确字段悬停、安全DOM及原模板／查询／参数／草稿恢复、正常退出和数据定义保持／精确清库。VM明确未启动策略拒绝回合，按授权回退，不借旧622或c54外推。安装／macOS及其它组合继续，O05及完整工作包计数不增，暂不发布。

高频表数据筛选新增[逐条与全部启停](development/table-filter-enabled-20261021.md)：保留精确值、组合、排序和命名方案，活动规则才进入SQL与参数；全停用不生成WHERE，外键强制范围及全条件预算保持，编辑不隐式启用。类型、7文件111项及构建通过，含真实SQLite重启及草稿／旧回调保护。准确62224ddc的[本机Windows源码实库单例](../tests/integration/acceptance-table-filter-template-62224dd-20261021.md)现已通过16次分页、启停／任一模式与原排序、121行／定义保持及正常退出后精确清库；VM确认未启动超时派发回合，未重复。安装／macOS及其它组合继续，暂不发布，完整工作包计数保持。

表数据页新增[多列排序编辑](development/table-sort-panel-20261021.md)：独立草稿支持字段、方向、优先级和清空，显式应用才保留筛选从第一页读取；复用原未提交数据确认与可靠键补足，列头及命名方案保持同一排序。类型、3文件50项（含41项原SQL引擎回归）及最终构建通过，覆盖第三页返回第一页、零预览请求、取消／拒绝／确认、连接ABA与控件身份。准确14f174d4的[本机Windows源码实库单例](../tests/integration/acceptance-table-sort-panel-14f174d-20261021.md)已通过：7次分页、原筛选、优先级、草稿取消及恢复、正常退出和121行／定义未改后精确清库；零产品写入。独立新回合不接续原c54模板GUI，安装／macOS及其它组合继续，暂不发布，完整工作包计数保持。

新增[从表结构生成四类查询SQL](development/table-query-template-20261021.md)：只读预览后打开同连接／明确库的独立查询，原表草稿保留；SELECT带当前上限，INSERT排除自增／生成列，UPDATE／DELETE要求可靠非空键及参数定位。生成和打开零正文执行，沿原类型参数工作流。本机类型、30项定向与构建通过。原3264a96类型失败保留；c54b0f29在WIN11-TEST准备12项及构建通过，但GUI在SELECT61行后因观察器把内部列键当显示名而失败，后续未到达、App退出未知且库保留。按Engine.columns修正观察器并通过3个实际声明RAM反例与最终类型后，准确62224ddc的[本机Windows源码实库整例](../tests/integration/acceptance-table-filter-template-62224dd-20261021.md)通过四类预览、SELECT61行／空串、UPDATE4参数、草稿保持／恢复及正常退出／精确清库；原断言和预算不变，旧c54失败及资源保持，不追认旧轮。安装／macOS另验，暂不发布。

表页补齐[当前页及本页勾选快照导出](development/table-page-export-20261021.md)入口，按当前行列顺序冻结可见列，空勾选不回退全页，复用CSV／JSON／INSERT SQL文件任务；不重查、不带未提交数据。类型、29项定向（含原INSERT真实文件链路）及构建通过；首次沙箱6项Temp原子替换EPERM保留，正常文件权限下原断言全部通过。准确5505af7的[本机Windows源码实库及JSON验收](../tests/integration/acceptance-table-page-export-5505af7-20261021.md)通过整页50行预览／取消、勾选两行实写与两处独立读回、零重查及成功轮精确清理；未外推50行整份实写或其它格式原生通过。VM间歇失联按授权回退，安装、macOS及其它组合另验，暂不发布，不增加完整工作包计数。

高频表数据浏览补齐[按当前单元格原值筛选全表](development/table-cell-filter-20261021.md)：可审阅的等值／排除草稿，添加后沿当前全部／任一规则参数化读取，从第一页开始并保留排序；精确原文、空串与NULL分开，二进制／脏稿／旧回调拒绝。类型、61项定向及构建通过，准确7f37925的[本机Windows源码实库整例](../tests/integration/acceptance-table-cell-filter-7f37925-20261021.md)通过跨第61行、空结果、NULL、零产品写入及成功轮精确清库。首轮默认页大小准备失败和保留资源单列，不追认退出；安装、macOS和其它版本另验，暂不发布，完整工作包计数保持。

既有“关闭其他查询”CI失败已作[有界准备修正及本机复验](development/query-close-others-ready-20261021.md)：准确1ca76d4仅在键盘输入前核准确标签及正式正文桥可交互，产品源码、原断言／120秒／零重试保持。类型、5门测试及两个原生流程通过，正常退出与目录移除复核；旧失败保留，偶发根因不追认，不扩展测试工具工程。后续继续优先完整高频功能，暂不发布。

高频结果筛选新增[已有条件跨组移动](development/query-result-filter-move-20261021.md)，保留原值、启用状态与焦点，草稿取消及空组校验保持。准确21c164f已通过[Root本机Windows实库整例及独立导出读回](../tests/integration/acceptance-filter-move-ui-21c164f-20261021.md)：多列排序、单条／批量启停、移入／移出／取消、四行CSV／JSON及严格退出通过，39次网格读取最小客户区96；另有类型、164项定向及构建证据。VM不可达按已授权回退执行，旧300失败和旧9139未验不追认。安装版、macOS及其它驱动另验，完整工作包计数保持，暂不发布。以下保留此前检查点。

INSERT SET补全准确bd74859已取得[Root本机Windows实库界面](../tests/integration/acceptance-insert-set-ui-bd74859-20261021.md)：一个真实整例含VALUES／普通SET／嵌套SET，建议、接受、Undo／Redo和任务历史保持通过；真实服务器仅三次PREPARE、正文零执行，空表及随机库精确清理、辅助连接、2054输入和21封存终核通过。远程不稳按已授权回退执行，不是VM／安装／macOS证据；批量筛选9139派发独立保持未知，不重复本机运行该轮。Q01及完整工作包计数保持，暂不发布。

批量启停首次真实窗口发现[滚动条空间遗漏](development/query-result-filter-scrollbar-20261021.md)：原外高96.857而客户区89，原96门拒绝，后续分组／导出未到达。修正按实际滚动条与边框差额预留、观察本网格，父版本两反例失败／修后156项、类型及构建通过；原spec／读取器／期待均不改，待新GUI。原300的251封存与关闭unknown保持；准确b61三平台CI日志成功和后继300离线启动失败[分层记录](../tests/integration/acceptance-bulk-enabled-ci-20261021.md)，不互相覆盖。

高频SQL补全新增[INSERT SET新行别名](development/q01-insert-set-row-alias-20261021.md)：复用既有目标字段和MySQL版本能力，保留原替换范围、默认库及局部名边界。类型／10文件342项／构建通过；实库、原生及安装另验，Q01仍部分，不增加完整工作包或发行计数。

单条筛选启停准确c449的[Windows实库GUI及独立读回](../tests/integration/acceptance-query-result-filter-enabled-c449506-20261021.md)已完成：原一整例、62网格附件、两文件读回及严格资源终核通过，249封存终核通过。只修外层控制加载，不改产品或原断言；后继批量按钮另在准确3005511串行验收，不混记。当前操作说明见[排序筛选速查](query-results-guide.md)，暂不发布，完整工作包计数保持。

筛选草稿补充[全部启用／全部停用](development/query-result-filter-bulk-enabled-20261021.md)：递归保留分组、原值和稳定ID，仅改变启用位，显式应用后生效，取消／输入法／旧回调保护保持。类型、三文件143项及构建通过，当前为源码／RAM组件／构建证据；批量按钮真实GUI及安装另验，不混入固定c449的单条启停续验，不增加完整工作包或发行计数，暂不发布。

Q01普通窗口帧关键字及同块命名窗口继承已取得[准确0a4的Windows实库证据](../tests/integration/acceptance-q01-window-frame-0a4b23f-20261021.md)：原单项GUI七场景、真实接受／Undo／Redo／任务历史不变及原模型执行通过，严格收尾和91份封存终核通过；另有同产品Windows699项准备及Linux11460单元通过。c449已整合main并完成[三平台CI原件核对](../tests/integration/acceptance-main-c449506-ci-20261021.md)：Linux11478通过／10跳过，各平台源码／同次安装legacy80通过／317条件跳过，六专项与四ZIP一致。原RANGE解析和控制脚本失败不追认，凭据误输出事件仍单独保留未知范围。本能力安装／macOS私网及其它版本继续，完整工作包及发行计数不增，暂不发布。

高频结果筛选新增[逐条启用／停用](development/query-result-filter-enabled-20261021.md)：保留条件草稿，停用叶及仅含停用叶的组不参与AND／OR，全部停用恢复准确原结果；重新启用校验原值，活动键漂移保护保持。类型及9文件391项、修复本机冻结依赖后的普通构建和23项Monaco补丁检查通过；首次构建补丁门失败原件保留。准确12c的[三平台CI及原件核对](../tests/integration/acceptance-main-12c08ad-ci-20261021.md)已闭合：Linux11398通过／10跳过，三平台source／同次安装legacy均各80通过／317条件跳过，六专项与四ZIP一致、ARM退出前恢复通过。该离线安装范围不替代启停功能的专用GUI；c449整合版准备／实库／读回新回合已接收，结果待验，完整工作包及发行计数不增，暂不发布。

排序／筛选后继按main交付源码：每列文本大小写、复制条件及小数简写的产品树保持585875a1，与准确338实际验收一致。Windows类型／363定向／新构建、独立GUI1项、39读回器合成20通过／1原权限跳过、原四行CSV／JSON独立读回，以及完整591文件11389通过／1POSIX跳过均通过，最终文件／图／Git、旧封存和进程身份终核通过。连接恢复后续读原回合completed终态，209份最终封存逐项SHA校验通过，原报告及20角色记录的路径／摘要已返回，见[本批准确记录](../tests/integration/acceptance-query-result-sort-case-338a06b-20261021.md)。main准确3eb4e9f的[三平台原生CI及原件核对](../tests/integration/acceptance-main-3eb4e9f-ci-20261021.md)已闭合：Linux类型／591文件11380通过、10平台跳过／构建成功；Windows及两种macOS架构源码／同次实际安装legacy均各80通过、317条件跳过，六专项原report与四ZIP长度／SHA／CRC一致，ARM独立显示租约实测及退出前恢复通过。该离线安装范围不外推为新排序筛选的macOS私网GUI。原7f高度、1f8排序规则及首次Python身份比较失败均保留，不回填旧unknown；后继Q01另留开发分支。暂不发布，不增加完整工作包计数。以下保留前期检查点。

main准确c40a97e的[三平台原生CI及原件独立核对](../tests/integration/acceptance-main-c40a97e-ci-20261021.md)已闭合：Linux类型／587文件11275通过、10平台跳过／构建成功；Windows x64、macOS arm64及x64的源码／同次实际安装legacy均各80通过、316条件跳过。每个平台每阶段六专项、12正常owner及原report／accepted／四文件proof已逐份核对，四ZIP长度／SHA／CRC一致；ARM两代显示租约的实测几何和退出前恢复通过，原receipt缺失／false字段不回填。本轮仅离线源码及CI安装范围，不转作新NULL／快捷键的macOS或安装版私网GUI，后继1f8失败另线保留；不增加完整工作包或发行计数，暂不发布。

多列NULL位置与结果筛选快捷键组合已按main交付源码。固定3fedb46通过Linux类型／587文件11275通过、10平台跳过／构建，Windows类型／301定向／新构建、1项实库整例、Python独立CSV／JSON读回及完整587文件11284通过／1项POSIX跳过均通过；574源码／109构建、Git、原进程及30份封存终核通过，见[本批准确验收](../tests/integration/acceptance-query-result-sort-filter-3fedb46-20261021.md)。独立基线ab27fb1运行与测试输入一致，不混入后继文本排序大小写或复制条件；旧失败和元数据缺失保留。新安装、macOS及系统输入未验，不增加完整工作包或发行计数，暂不发布。下方保留NULL候选的历史检查点。

开发分支新增[复制结果筛选条件](development/query-result-filter-duplicate-20261021.md)：同组插入独立副本，保留区间、候选值及大小写选项；输入法、旧草稿和32条总上限保护保持。b8112a6、f30afd9及后继1f8fc19均通过独立Linux类型／589文件11310单元（10平台跳过）／构建，6项新增用例含在总计内。Windows类型／189定向／构建退出0，纯PID终核失败及离线身份补证另记；首次组合窗口在query.execute失败回包时停链，独立原常量SELECT诊断证实UNION排序规则冲突1271，排序／筛选断言未到达。夹具修正另验，不将原3fed核心或本轮c40离线成功转作后继证据。暂不合入main或发布，不增加完整工作包计数。

新增[每列NULL排序位置开发候选](development/query-result-null-order-20261021.md)：多列优先级可逐列选择默认／NULL在前／NULL在后，显式位置独立于方向，双NULL继续比较下一列，精度、原行及旧回调保护保持。e251a0c的Linux类型通过，11247单元通过／2个新RAM控件断言失败／10平台跳过，原日志保留。已定位测试文件的单选互斥端口缺失，4dff1f9修端口后原控件及复制／导出已通过，完整11249通过／1新增端口用例收尾失败／10平台跳过；3394d07仅补该用例正常准备，保留原期待及产品树，后继Linux类型／586文件11250项／构建全部通过，10平台跳过，见[准确范围](../tests/integration/acceptance-query-result-null-order-3394d07-20261021.md)。通配源码已按main交付；本候选窗口用例fcc8530另通过Linux类型／586文件11250单元／构建，10平台跳过，Windows类型／276定向／新构建通过；首轮窗口止于活动草稿联合预检、尚未执行App查询，原因待只读诊断，读回和完整回归未启动，见[本轮准确记录](../tests/integration/acceptance-query-result-nulls-fcc8530-20261021.md)；新窗口、安装及macOS未验，尚未合入main，暂不发布，不增加完整工作包计数。

main准确f505f6b的[原生CI及独立原件核对](../tests/integration/acceptance-main-f505f6b-ci-20261021.md)已闭合：Linux类型／586文件11246通过、10平台跳过／构建成功；Windows x64、macOS arm64及x64的源码／同次真实安装legacy均各80通过、315条件跳过。三平台每阶段六专项及12正常owner的原report／accepted已独立核对，ARM两代显示租约的实测几何及退出前恢复另已核实。仅覆盖本轮离线范围，不含后继NULL排序／筛选快捷键组合、私网驱动或系统输入；旧4dae140安装失败保留，具体根因未被本次成功倒推。组合候选及WIN11-TEST原队列继续，不增加完整工作包或公开发行计数，暂不发布。

新增[已返回结果文本通配筛选](development/query-result-wildcard-filter-20261021.md)：独立正反通配方式，固定%／_及反斜杠转义，Unicode码点匹配和有界状态机，原字面比较、NULL、精度及投影租约保持。63fb0f6通过Linux类型／585文件11229项／构建，10平台跳过；Windows类型／89项接线／构建、13384独立后继GUI1/1、Python独立文件读回及完整585文件11238通过／1项POSIX跳过均通过。原复制选择、首次EEXIST、跨API时间戳及读回脚本准备失败保留，原断言不变，见[准确记录](../tests/integration/acceptance-query-result-wildcard-63fb0f6-20261021.md)。Git及574源码／109构建哈希和原进程身份终核通过，原旧profile仍保留；按main交付源码。新安装、macOS和系统输入未验，不混入后继NULL排序候选，暂不发布，不增加完整工作包计数。


新增[SQL源文件外改检查与当前草稿重载](development/query-file-reload-integration-20261020.md)：显式预览和替换确认，取消保留草稿；Main回包丢失不先覆盖唯一持久草稿，原Monaco保留正文／换行及普通撤销历史。关闭文档释放重载状态，同ID重建拒绝旧预览。603dc5a的Linux类型／584文件11203项／构建通过，10平台跳过；Windows类型／65项相关／构建、真实文件GUI1/1及完整11212项通过／1项POSIX跳过，573源码与109构建哈希不变，原owner及进程终核通过，见[准确记录](../tests/integration/acceptance-query-file-reload-603dc5a-20261021.md)。首次外部数字PID预检失败和补证顺序偏差保留，后续只读对照完整；远端失联期间未重复原队列。按main交付源码，安装、macOS及系统输入未验，不增加完整工作包或发行计数，暂不发布。

新增[从当前单元格追加筛选条件](development/query-result-cell-filter-20261020.md)：原值预填到现有草稿，显式应用才生效；现有OR整组保留，再与新条件AND组合。按唯一键、原位置及标量精度捕获，NULL与空文本分离，漂移撤销旧动作，不执行SQL。固定57f62a4的Linux类型／580文件11144通过、10平台跳过／构建，以及WIN11-TEST类型／368项／新构建、单次原实库GUI、Python独立文件读回与完整11153通过、1平台跳过均通过。恢复SSH255由离线对照定位测试子进程缺少PROGRAMDATA，修正后严格身份探针通过，原失败保留；准确本轮进程、Git及构建终核通过，见[准确本批验收](../tests/integration/acceptance-query-result-cell-57f62a4-20261020.md)。按main交付已验源码，安装、macOS实库等范围不外推，不增加完整工作包计数，暂不发布。

新增[文本筛选大小写选项与短窗口布局修复](development/query-result-filter-case-20261020.md)：默认保持敏感，每条文本条件可显式采用Unicode小写映射，支持分组及多值，保留原文及排序规则。原窗口揭示96像素结果区被内部工具条挤为28，固定74c59bf改为按实际工具条额外留空间；原2反例修前失败／修后同断言转绿。Linux类型／579文件11116通过、10平台跳过／构建，Windows类型／301项／新构建、原实库整例、Python文件读回及完整11125通过、1平台跳过均通过，原几何网格96／client88、五点命中表头，见[本批验收](../tests/integration/acceptance-query-result-case-74c59bf-20261020.md)。按main交付源码，旧失败及未确认收尾保留，不外推新安装、macOS或系统输入；暂不发布，不增加完整工作包计数。

继续定位[Intel执行计划点击超时](development/explain-native-stability-20261020.md)：旧ZIP已独立核对，只有runner trace，尚不能确认原生窗口或帧状态。复用现有有界记录器补真实context及自身窗口观察，不改原断言、点击、期限或产品。固定4917d0a通过Linux11083项／类型／构建，Windows78定向／新构建／原GUI及完整11092通过、1平台跳过；独立正向采集含127个真实浏览器帧，见[准确验收](../tests/integration/acceptance-explain-diagnostics-4917d0a-20261020.md)。原生CI的ARM与Intel源码／安装legacy均各80通过、314跳过，Windows停于既有helper检查，整轮失败；已按main交付诊断，不将诊断有效写成旧偶发根因已修复，暂不发布。

常规Mac arm64 CI已接入[现有显示租约](development/macos-main-display-lease-20261020.md)。固定8e41972在候选原生CI中源码／同次DMG安装各六项及24正常owner通过，两阶段原实际几何与模式恢复已独立核对原ZIP，见[准确范围](../tests/integration/acceptance-macos-main-display-8e41972-20261020.md)。Windows job成功；整轮仍因Intel执行计划离线组件点击超时失败，原因与trace待读回，不追认旧Mac失败或全平台完成，不增加发行计数。

新增[嵌套分组条件](development/query-result-filter-groups-20261020.md)：独立AND／OR、空子组拒绝、稳定节点草稿和全部叶条件预算。固定ceb607a的Windows类型／329定向／新构建、分组后复制和两格式导出的1项实库整例、独立读回、严格收尾及完整11061通过／1平台跳过均通过；独立Linux类型／577文件／11052通过／10条件跳过／构建成功，见[准确本批验收](../tests/integration/acceptance-query-result-groups-ceb607a-20261020.md)。按main交付源码，不外推日期时间分组GUI、安装或macOS，不增加完整工作包或公开发行计数，暂不发布。

新增[结果多值匹配](development/query-result-members-filter-20261020.md)：逐项填写文本／精确数值／时间成员，正反列表均排除NULL，成员冻结与总比较预算保持。固定9b06ef1的独立Linux CI类型、576文件／11036通过／10条件跳过及构建成功；运行输入相同的ac629f3随后在WIN11-TEST通过类型／313定向／新构建、1项扩展实库窗口、独立CSV／JSON读回、严格收尾及完整11045通过／1平台跳过，见[准确增量验收](../tests/integration/acceptance-query-result-members-ac629f3-20261020.md)。按main交付源码；日期时间成员GUI、安装包及macOS不外推，不增加完整工作包或公开发行计数，暂不发布。

后继[新建查询目录生命周期修复](development/new-query-directory-lifetime-20261020.md)固定3a85b58，保留首次执行前补全事实并阻止关闭后追加目录；Linux首次CI类型、576文件／11012通过／10条件跳过及构建成功。WIN11-TEST随后通过289项定向／新构建、多列排序与文本及精确区间的1项实库复合窗口、CSV／JSON独立读回、严格退出及完整11021通过／1平台跳过，见[准确源码验收](../tests/integration/acceptance-query-result-organize-3a85b58-20261020.md)。已验源码按main交付，旧两轮失败保留；安装、macOS、系统输入及日期时间区间GUI未外推，不增加完整工作包或公开交付计数，暂不发布。

已建立[高频查询工作流整合分支](development/query-result-snippet-integration-20261020.md)：接入结果文本筛选七条件、既有多列排序及片段JSON候选。固定88d5d46在WIN11-TEST类型／270项定向／构建通过，原四条Electron用例2通过／2失败，完整集合未运行；通过取消／无效文件及并发修改，另两条在保存连接准备步骤失败，原区域歧义未再出现。后续[本地连接保存按需启动](development/connection-save-lazy-engine-20261020.md)固定b45383a，修前3项反例失败，修后同断言转绿、206项定向／类型／构建通过，原四条桌面全部通过、零重试；完整576文件／10972通过／1平台跳过、退出0，资源正常收尾。旧失败及被动观察保留，不据此确认原偶发超时根因。另增[精确区间筛选候选](development/query-result-range-filter-20261020.md)5b1c468，类型／235项定向／构建与Windows完整11005通过、1平台跳过；同提交Linux CI检查成功，桌面及发布job跳过，GUI／实库未验。独立候选与整合证据分开记录，按最新规则验后交付main；暂不发布、不增加完整工作包计数。

新增 [Q06 用户片段 JSON 导入导出开发候选](snippet-transfer-0.29.md)：固定 ID 差异预览、同名保留、明确新增/替换/跳过、修订校验整批入库及原子导出。测试迁移前的本地历史结果为类型/构建通过、64 项定向及 10925 项完整回归通过（1 平台条件跳过），含 4 项真实 SQLite/临时文件测试，不能代替后续VM验证。新增四条真实 Electron/IPC/文件用例已在VM运行、终态见下，只替换系统文件选择框回答，未计为原生文件框或应用重启证据。后续所有 Windows 类型/单元/构建和桌面测试交 WIN11-TEST，本机仅开发和静态审阅；候选及测试机消息送达均不等于验收完成，不增加公开交付计数。

Q06 后续修补原导出终态被迟到取消回包覆盖的时序，固定候选 `f173f41`。WIN11-TEST已复现修前四项预期失败，修后同一断言及68项定向／类型／构建通过，完整576文件／10929通过／1平台跳过。桌面1通过／3失败，外层与实际差异区域同名已转整合分支修复，原spec保持不变、待复验。仍不增加完整工作包或公开交付计数。

用户已明确暂缓发行、优先开发，不再以 0.28 的发行 A/B 选择阻塞后续功能。保持原冻结候选和已知失败，串行接入高频功能。本开发线已接入[查询结果复制（含列名）](development/query-result-header-copy-20261020.md)、[多列精确排序](query-result-sort.md)及[本地条件筛选](query-result-filter.md)：筛选先于排序，复制、详情、查找及导出共享同一视图，BIGINT/DECIMAL 不转浮点数，空筛选结果不回退全集。首次整合的本地证据见[整合记录](development/query-result-multisort-filter-20261020.md)。后续 Windows 源码、MySQL8.4/13384 实库界面发现并修复导出模态清空筛选，固定 `72e3035` 新窗口完整案例、连续 CSV/JSON 与 Python 独立读回通过，原失败现场保留；完整回归 570 文件全部通过、10869 项通过、1 平台条件跳过，见[实际验收](../tests/integration/acceptance-query-result-organize-20261020.md)。系统剪贴板、安装包、其他基线及 macOS 尚未验证。不据此增加公开交付或完整工作包计数；片段传输继续单独接入验证。

## 上一轮统筹检查点（2026-10-20，仅文档收口）

[最后阻断表与发行A/B方案](releases/v0.28.0-final-decision-20261020.md)、[四层功能交付复核](releases/v0.28.0-feature-delivery-audit-20261020.md)已备。80工作包/195子ID保持；D06.4命名表筛选/排序方案实际已在bf，误分C现纠正为B（A51/B30/C114），旧局部合同证据不等于专用GUI/实库通过。封存0.29的查询结果新增排序/筛选与它不是同一能力。本轮不全仓重审或运行验收。

80个唯一工作包已按实际入口、限制与证据整理为[195条A/B/C子功能](releases/v0.28.0-feature-status.md)，包含AI01至AI04；A类25个代码入口已核存在于公开0.21标签，不以测试数当完成功能比例。[可审资产、发行说明及发布后计划](releases/v0.28.0-release-review.md)已齐备。Mac新关键字在重启后再次格式化失败、Windows安装系统CtrlS窗口绑定失败、Root输入0次、Intel空间与Mac系统输入仍缺，0.28不能认定完成或可发行；完整Linux固定02e69为563文件/10680通过/10跳过、类型及构建成功。建议有条件审阅两平台预览A，需明确接受已知失败/未验及平台排除；否则保持完整三平台B。两方案尚未批准，最终源码/全量SHA及发行路线均未落地。今晚文档提交后停止，0.29仍封存。

Windows冻结0.28测试头`4a2bcd4`已完成源码和真实NSIS安装各6项专项，共24个正常owner；legacy各76通过/313条件跳过，包含组件层。原run39244695054的候选/证据经新只读回读39250949911核ZIP字节、SHA及全部CRC，安装器与同次封存输入一致。legacy内关键字条件跳过保持；新增独立关键字源码/安装各2项已通过，安装系统保存仍未验，不增加完整工作包或公开发行计数，详见[Windows闭环](../tests/integration/acceptance-v028-windows-success-20261019.md)。Mac arm64也已核3fd真实DMG安装六项/12正常owner、恢复/清理、legacy76/313及候选/证据ZIP完整字节/CRC，见[Mac闭环](../tests/integration/acceptance-v028-macos-arm64-20261019.md)；源码普通legacy也已闭合，x64仍环境阻断。本轮只修改验收脚本/证据，不加入0.29能力。

## 历史检查点（以下为各自当时状态）

最新人工安排为Root串行收口冻结0.28并在版本完成后暂停，五员工已封存，0.29不继续开发。产品仍为`bf08645`，原生/实际安装/发行门保持。Windows源码系统Ctrl+S、原字节/来源/SQLite9/独立重启及两正常owner通过；`4d41e1b`完整Linux561文件/10643通过/10条件跳过，类型与构建成功，桌面/安装/发行跳过。Mac arm64固定`689b352`的run39240838841已完成源码缩进/分栏和首次文件模型四例，Root回读39242022204核原报告、12正常owner、原模式恢复及归档摘要；不算安装或Mac系统CmdS。Windows专用run39242374243缩进通过、分栏在新增居中操作后实际1008×655未达原1400宽度，安装未执行；修正已限定居中仅Mac，182项及类型通过，新实际验收待运行。见[当前有效范围与矩阵](development/v028-serial-closeout-20261019.md)及[Windows系统保存](development/v028-windows-system-source-20261019.md)。下列记录保留历史来源，不代表并行计划仍执行。

最新整合`8b6bdea`完整Linux首次运行39206282767已成功：560文件、10590通过／10条件跳过，类型与构建成功；原0f失败保持，桌面及安装不外推。Mac独立只读枚举确认当前1024×768／scale1、visibleFrame1024×674，并支持1600×1200等模式；未切换，后续仍实测原布局目标，见[完整CI终态](../tests/integration/acceptance-query-file-first-model-root-20261019.md)和[Mac枚举准确来源](testing/macos-display-probe-root-20261019.md)。

首次文件模型及格式化历史产品`f27c85a`已完成Root280项／类型、新109文件构建及113封存；固定`0f655b3`的Windows源码四例`run1924`单次全部通过，覆盖LF／CRLF×按钮／快捷键、普通编辑与格式化Undo clean、Redo选区、SQLite9及独立重启，8个原owner正常收尾。原`run1918`的Redo失败及现场保持，见[准确实际证据](../tests/integration/acceptance-query-file-first-model-root-20261019.md)。本能力安装及macOS仍待验，Q01／Q03和公开发行计数保持。

三夹具及分栏整合`1bb0f9f`的完整Linux首次运行39202556896成功：554文件／10431通过／10条件跳过，类型与构建成功。随后`0f655b3`完整Linux39203597956为554文件通过／1失败，10438通过／1失败／10跳过，类型通过、构建跳过。复制结构只读定义失败已构造可控时钟反例并补齐textarea内存端口；与新三平台四例CI接线整合`29f342e`后Root342项及类型通过，新完整CI仍待终态，见[原失败与整合范围](../tests/integration/acceptance-query-file-first-model-root-20261019.md)。

新单次Ctrl+S诊断`run1929`记录唯一启用保存菜单及`CmdOrCtrl+S`，页面keydown出现，但未收集到符合过滤条件的Main S输入、公开菜单／保存任务通知；原保存断言仍失败，退出未知及现场保留。没有增加DOM保存兜底，继续核原输入通道，见[准确分层观察](../tests/integration/acceptance-query-file-shortcut-observation-root-20261019.md)。

旧产品`e0fa1dd`的R9 Windows源码／真实安装缩进及分栏四份原专项已由Root独立下载原报告复核，8个owner正常收尾；该整轮仍因Linux和两个macOS失败而失败。该Windows范围不转给新产品，也不是Root独立下载安装器验收，见[固定R9 Windows实证](../tests/integration/acceptance-native-r9-windows-root-20261019.md)。以下记录保留各原检查点的当时范围。

声明依赖修正`701ba17`的新完整Linux检查已成功：551文件、10296项通过、10条件跳过，类型和构建成功；桌面／安装／发行均条件跳过，见[固定检查范围](development/sql-workspace-linux-ci-20261019.md)。后续`91194d5`仅新增快捷键观测准备，本地56项及类型通过；单次Windows实际Ctrl+S收到页面keydown，但未观测到preload菜单／保存任务通知，保存断言失败，旧源文件原62字节与身份保持。根因和正常退出仍未确认，见[原始失败观察](../tests/integration/acceptance-query-file-shortcut-observation-root-20261019.md)。不据此增加完整工作包或发行计数。

0.28 已整合文件捕获原换行保留、格式化准入和严格源码／安装原生CI接线；固定 `e0fa1dd` 本地24文件／459项、类型及新109文件构建成功。同一产品的最近SQL及来源保存两项Windows源码流程已分别取得实际通过，四个owner正常收尾、成功目录删除；首例所在整轮仍退出1，第二例独立运行绿色，按钮保存不含原生快捷键，见[正式文件验收](../tests/integration/acceptance-query-files-root-20261019.md)。本版原生CI `39189445206` 的Linux检查成功，三桌面任务失败、安装未执行；安装／macOS与保存菜单快捷键仍待对应验证。不新增完整工作包或公开发行计数，原失败均保留，见[当前证据与边界](development/query-files-native-root-20261018.md)。

同一 `e0fa1dd` 产品的首次格式化按钮／快捷键两例Windows源码已完整绿色：真实文件／Main LF、模型CRLF、触发前零编辑，一次Undo及Redo／Undo、SQLite9独立重启和四owner正常收尾完成。仅恢复模型正文；按当前原摘要规则回传CRLF后相对磁盘LF仍dirty，不冒称磁盘clean体验已解决。见[准确格式化实证](../tests/integration/acceptance-query-format-eol-root-20261019.md)。R8完整Linux为549文件／10253通过／10跳过，类型与构建成功；原生及安装失败边界保持，Q01／Q03仍为“部分”。

R8之后的旧文件任务／来源／恢复窗口／schema合同校正与真实窗口尺寸完成门，已整合至`c221d98`，Root的7文件59项窄RAM及类型通过，产品及受保护运行器不变。原arm64的226不因增加观测而改判通过，三平台源码和安装仍须新的checkpoint验证，见[本次测试整合边界](testing/v028-legacy-layout-integration-20261019.md)。

上述修正的新R9已一次推送启动：[39194270038](https://github.com/zhao-yc/DBArk/actions/runs/39194270038)，固定`95e6863`、首次运行，产品仍为`e0fa1dd`源码。三平台源码专项和Linux完整检查已开始；这是启动快照，未取得原生／安装终态，完整工作包和发行状态保持。

R9后续确认arm64原生内容窗口始终1400×645，未满足1400×1000前提，尚未创建查询即失败；源码缩进通过。Linux为550文件通过／1失败、10291项通过／5失败／10跳过：声明夹具遗漏新纯几何模块，Root已精确修正并补测8文件67项及类型通过，仍需新完整检查。macOS x64源码聚合失败待其原报告定位，Windows继续原legacy回归；没有本批安装通过或发行结论。准确原件、失败及后续修正分开保存在[本次测试整合边界](testing/v028-legacy-layout-integration-20261019.md)。

上一个完整 Linux 检查点 `6c86986` 已通过：542 文件、10119 项通过、10 条件跳过，类型与构建成功；该轮桌面／安装／预览发布均条件跳过，详见[准确 CI 范围](development/sql-workspace-linux-ci-20261018.md)。同一产品构建 `5c29ce2` 的 Windows／MySQL8.4 正式 INSERT 发布和等待确认取消两例已通过，成功随机库、目录及原观察线程外部后核释放；旧表单失败根因未确认、现场保留，见[实际实证](../tests/integration/acceptance-query-insert-ui-root-20261018.md)。

0.23 独立分支 R7 已完成三平台源码／实际安装缩进和分栏共12份专项、24 owner正常退出及目录收尾，六轮真实系统加密／重启解密通过，见[固定来源](https://github.com/zhao-yc/DBArk/blob/ba534193acd6364622bc99edd1553f84a58b1c84/tests/integration/acceptance-native-r7-root-20261018.md)。其证据不能转写为0.28通过。当前继续补齐0.28严格原生CI接线及最近SQL／来源文件保存的两例真实验收，不新增完整工作包或公开发行计数。

## 分版本进度记录

以下段落保留各固定提交当时的实现与验收状态；其中“最新”“未验”仅相对于对应检查点。评估当前交付优先读取上面的统筹检查点及其实际证据，不把旧通过叠加或外推给新产品。

0.28 完整CSV／ZIP分隔符固定 `b40d9ec` 的真实后台18组合已通过：2格式×3编码×3分隔符、每例301行及源查询一次；独立后核18成功库／目录、54原线程释放，含首批共60精确ID缺席。原ZIP类型期待失败和现场保留，GUI／安装／其它版本／百万行继续，Q05／F01仍部分，见[实际分层范围](../tests/integration/acceptance-query-csv-delimiter-root-20261018.md)。0.27独立分支的两项Windows窗口也已完成，见[固定源码验收](https://github.com/zhao-yc/DBArk/blob/9dc13991c719bc22fc05502c2ad15a4a71360a64/tests/integration/acceptance-v027-native-root-20261018.md)，不转写为0.28安装结论。

0.28 固定 `41282a0` 的 Windows 源码关键字偏好两条正式身份已零重试通过：保持／大写／小写、一次 Undo、迟到原模块回包拒绝、SQLite9 和独立重启活动 pane，四 owner 正常退出及成功目录清理完成。首轮定位失败与原目录保留，安装和 macOS 本能力仍待验，Q01 仍为部分，见[实际分层证据](../tests/integration/acceptance-sql-keyword-case-native-root-20261018.md)。

0.28 完整单 CSV／CSV ZIP 分隔符增补 `3553750` 已整合：逗号默认保持，新增分号／Tab，标题／数据／ZIP 清单一致，原配置失效后重新选文件确认。Root 402 项／类型／新构建及独审 30 项通过；固定 `5b697a8` 完整 CI 39114937435 为 532 文件／9862 通过／10 条件跳过，类型及构建成功。新增量原生及实库仍待验，前批六项 INSERT 实库不能外推这次改动，见[准确记录](development/sql-workspace-root-20261018.md)。

当前页批量填充固定 `d20bde2` 的两项 Windows 源码窗口／准确 MySQL 8.4.11 专项已单次通过：暂存／撤销重做／集中提交、并发冲突整批回滚／草稿保留／禁止重放，精确旁列和 fixture 退出／限定清理路径均核。报告未记录原库名／PID供另行外部审计；安装、macOS 及其它版本仍待验，未新增公开发行，见[实际分层证据](../tests/integration/acceptance-table-batch-fill-20261018.md)。以下历史未验段落保留其当时范围。

0.28 最新完整 CI 39112284431 成功：530 文件／9790 通过／10 条件跳过，类型及构建成功。完整流式 INSERT 在 Windows 后台 Engine／准确 MySQL 8.4.11 的六个实库场景单次通过，三编码 301 行双模式回放、等待确认取消／关会话及多结果拒绝均已核，独立后核本轮八库／29 原线程无残留。原失败保留；这不增加原生、安装、跨版本或百万行通过计数，也没有新增公开发行，Q05 仍为部分，见[分层实证](../tests/integration/acceptance-query-insert-stream-root-20261018.md)。下列段落保留各检查点当时状态。

0.28 流式首批完整 CI 为 9721 通过／5 项旧 VM 缺 INSERT 依赖失败／10 跳过；原失败保留，真实 helper 接线修后原断言保持。另整合 Monaco 三处高亮延时取消修复，Root 24 文件／311 项、类型及新 109 文件构建通过，实库准备另有 37 项护栏／类型通过，真实执行仍为 0。新完整检查继续，未增加原生／安装／公开发行计数，见[准确分层记录](development/sql-workspace-root-20261018.md)。

0.28 后续已整合完整流式 INSERT 首片及暂存归属修复 `6ab4652`：一次新执行、真实样例及完整统计、确认只发布同一文件，首片限制一个行结果集。原两条真实文件误删反例修后保留外来文件并报告清理未确认；Root 三组独立对照、19 文件／265 项及类型通过，新完整 CI 继续。此增量尚无实库、百万行或原生安装验收，不能继承前批 9669 项结论，Q05 仍为“部分”，见[当前整合](development/sql-workspace-root-20261018.md)及[使用说明](query-stream-insert-sql.md)。

0.28 前批增补关键字小写及表／快照 CSV 导出的分号、Tab。组合 31 文件／448 项及类型通过，旧选择失败反馈污染已原例转绿；旧合同的 1 项冲突已修正，固定 `9d0cef1` 完整 CI 为 521 文件／9669 通过／10 跳过，类型和构建成功。本版原生／安装／实库继续，该完整检查不含后续流式 INSERT。Q01、Q05、F01 保持“部分”，见[当前记录](development/sql-workspace-root-20261018.md)。

0.28 开发候选新增显式关键字大小写偏好及已返回／勾选结果 INSERT SQL 导出。组合 261 项／类型、本地 109 产物及动态块核对通过；原夹具漏引用的 1 项失败已修复，固定 `4236db0` 完整 CI 为 517 文件／9551 通过／10 跳过，类型与构建成功。INSERT 需明确映射并先预览，只写快照文件、不执行 SQL；完整查询流式 SQL 导出仍未开放。本版三平台原生／安装和实库继续，Q01、Q05 仍为“部分”，公开预览仍为 0.21，见[整合记录](development/sql-workspace-root-20261018.md)及[候选说明](releases/v0.28.0.md)。

0.27 开发候选整合 CSV 导入分隔符（逗号／分号／Tab）与新建表受控自动更新时间。固定产品头 `50626ec` 的完整 CI 为 508 文件／9439 通过／10 跳过，类型、构建及本地 108 产物成功，Windows 未签名候选已生成。新表原前缀组合、非法目录标记两项反例已修复并独立原样复验；本版原生、安装和实库尚未完成。O01、F01 仍为“部分”，不继承 0.26 安装候选或 0.23 原生结果，见[整合记录](development/daily-workflow-root-20261018.md)及[候选说明](releases/v0.27.0.md)。公开预览仍为 0.21，格式化关键字大写仍在独立开发。

0.26开发候选新增工具栏／文件菜单的最近SQL文件入口、最多20条Main私有记录及显式重开。已修可选历史影响普通来源提交的问题，Root98项相关／类型／源码构建及独立窄复验通过，Windows未签名候选已生成；实际界面、安装与macOS本版本验收继续，Q03仍为部分，见[整合范围](development/recent-query-files-root-20261018.md)。公开版本仍为0.21，不把本地候选视为发行完成。

该版首次完整CI为9322通过／1失败／10跳过；旧schema7夹具错误保留了新增空缓存表，现已修正并保持原11表保护断言，原文件7项通过。修后 `e7eebfc` 的[完整CI](https://github.com/zhao-yc/DBArk/actions/runs/39098712643)已成功：504文件／9323通过／10跳过，类型及构建成功。桌面与发行步骤跳过，原红和平台未验边界保持。

0.25列头定位窄修后的完整CI `39094873058` 已成功：502文件／9297通过／10跳过，类型及构建成功；该头不包含0.26新增源码，修后两条批量填充真实用例仍待窗口恢复后执行，原失败和隔离现场保留。

0.25修后固定74102c8完整CI已成功：499文件/9247通过/10条件跳过，类型及构建成功。批量字段填充的原生/实库/安装继续，桌面与发行job跳过；不将该CI计为全部产品验收，原失败见[整合记录](../tests/integration/acceptance-table-batch-fill-20261018.md)。当前公开仍为0.21，Navicat全功能目标继续。

0.25首次完整CI为9243通过/4失败/10条件跳过、类型通过。原失败集中于命名方案旧夹具漏引用，补齐后原文件17项通过，修后完整CI继续；不将首轮红例改写为完整通过。

0.25开发分支新增当前页勾选记录的批量字段填充，暂存为一次可撤销草稿并沿原预览/集中提交。修后完整CI为499文件／9247通过／10跳过，类型及构建成功；Windows未签名候选已打包。首次13384真实界面在暂存后因测试列头定位超时，尚未提交，第二例未跑，原失败与隔离资源保留，见[候选与实跑边界](../tests/integration/acceptance-v025-package-and-first-live-20261018.md)和[原整合记录](../tests/integration/acceptance-table-batch-fill-20261018.md)。D02仍为“部分”，当前公开仍为0.21。

0.24修后固定48064b4完整CI已成功：497文件、9187通过、10条件跳过，类型及构建成功，Linux真实文件普通mode单例通过。该轮桌面/发行job跳过；SQL文件原生操作、安装、macOS及元数据边界继续，原9红及修正证据见[整合记录](../tests/integration/acceptance-sql-file-sources-20261018.md)。当前公开仍为0.21，不将完整单元套件计作全部产品验收。

0.24开发分支已整合SQL文件来源绑定、原文件保存、重启授权、编码/换行保持与可取消任务；外改先拒绝，重读为新草稿时原SQL在持久化层也保留。Root首轮247项及后续38项相关检查分别通过，两个固定头类型、最终源码构建通过；存在重叠且不是完整套件。原忙状态、普通权限、重读持久化问题的原红及修复分别保留；原生文件/安装与平台元数据继续，见[本版检查点](../tests/integration/acceptance-sql-file-sources-20261018.md)。0.24未公开，Navicat全功能目标继续。

后续0.23独立分支已实现逐查询标签的编辑区高度恢复、可取消指针/键盘分隔条及配置库8迁移。固定4576920完整CI为483文件/9022通过/10条件跳过，类型及构建成功。随后固定1ebf0d9的Windows源码分栏专项单次通过：双标签真实鼠标/键盘、取消/默认、缩窗不改偏好、模型/正文/Undo、SQLite8及独立重启，两次正常退出及PID/目录清理完成，SQL/剪贴板操作为0。当前头完整CI、安装包和macOS专项仍待验，不能沿用0.22或0.21统计，见[整合及原生检查点](../tests/integration/acceptance-query-layout-source-20261018.md)。当前公开仍为0.21，0.22候选及本0.23均未新增发行。

当前公开为 [0.21.0 开发预览](releases/v0.21.0.md)：固定 5bb8409 标签的源码及三平台运行全部成功，各源码/实际安装阶段 76 通过／291 条件跳过、0 重试；三个主安装包、源码和摘要清单已独立下载，1805 个源码文件逐项一致，见[公开发行实证](../tests/integration/acceptance-v021-published-20261018.md)。76 含组件层次，不是 76 个安装产品路径。后续0.22进度见下段；单列排序规则及勾选多行复制草稿的专用实库/GUI仍待完成，新资源测试授权待确认，Navicat全功能目标继续。

后续高频源码已整合按表隔离的命名筛选/排序方案与 SQL 编辑器全局缩进。固定 `0724e25` 的完整CI已通过：469文件、8824通过、10条件跳过，类型及构建成功。原863c70c的7红及39个未处理拒绝在补齐旧夹具真实依赖后消除，279处原断言保持，原失败日志仍保留；命名方案此前两项迟到发布问题也由原审查者复核。固定91e3c0c的三平台源码及实际安装阶段分别76通过/292条件跳过/0重试，Windows候选独立下载核验通过；组件统计不等于安装产品路径，专用GUI及私网实库仍待验，0.22尚未公开，见[候选原生实证](../tests/integration/acceptance-v022-native-checkpoint-20261018.md)及[本批整合实证](../tests/integration/acceptance-p0-presets-indent-20261018.md)。

固定303fa92的Windows源码缩进专项已单次通过：真实编辑器两种样式、Tab/撤销/重做、选区、SQLite7及独立重启，两个owner正常退出、PID/目录清理完成，SQL及剪贴板操作为0。安装包和macOS该专项仍待验；批量草稿与命名方案专用实库/GUI未扩大。原失败和严格滚动观察见[专项实证](../tests/integration/acceptance-p0-native-preparation-20261018.md)。固定0f23b96另有475文件/8959通过/10条件跳过的完整CI，类型和构建成功，不能外推到后续测试增量。

<details><summary>历史整合与验收记录（版本状态仅指记录当时）</summary>

查询工作区产品 `8c067f2` 的完整 CI 为 441 文件／8173 通过／10 条件跳过。同源 Windows 新 NSIS 另有只读整行详情实库一项、关闭其它查询离线两项分别零重试／零跳过通过；原输入失败与新独立身份补验分开保留。原 e436 六个路径门失败、后续 b084／6de 完整终态、c256 三平台及独立安装包下载摘要见[准确证据](../tests/integration/acceptance-query-workspace-frequency-20261018.md)。本机实库不外推其它平台，没有新增公开发行。

固定 `8200537` 的修后完整 CI 已成功：436 文件／8109 项通过／10 条件跳过，类型及构建通过。固定原生 `a04a61d` 的 Windows x64、macOS arm64／x64 三个桌面 job 均已成功，各源码及真实安装阶段分别 74 通过／290 条件跳过，包含查询复制与编辑器偏好恢复。原 d0b337e 完整 CI 及 a04a61d 的 Linux job 仍保留旧提取夹具遗漏 ref 的失败，原生运行整体仍为红；产品／E2E／构建路径已独立比对相同，见[准确分层终态](../tests/integration/acceptance-query-duplicate-native-20261018.md)。没有新增公开发行。

同一 `8200537` 的真实 Engine 补全目录正常收尾已在 MySQL 5.7.44／8.0.46／8.4.11、MariaDB 10.11.19／11.4.13 及严格 TLS MySQL8.4.11 六组合分别单次通过：三列完整目录、原命令／流关闭、原服务器线程消失及本例零行库清理均确认。只覆盖正常目录，不扩大实际取消或其它平台界面，见[六实例收尾](../tests/integration/acceptance-completion-close-matrix-20261018.md)。

后续Root `36d0562` 已修补全目录严格收尾，目录相关37项、合并类型／构建通过；Windows准确MySQL8.4.11的原点号自动补全、三列真实建议及精确插入正式无旁观一项单次通过，原红及诊断保持，原库／线程／配置目录清理完成，见[正式复验](../tests/integration/acceptance-upsert-completion-20261018.md)。“复制为新查询”及草稿基线保护另有53项相关通过，固定 `c17ad63` 的Windows正式离线原生一项已核原始正文／换行、保存来源、副本独立、实际Undo基线及正常退出／PID／目录清理；新三平台源码／安装门已配置，见[复制原生实证](../tests/integration/acceptance-query-duplicate-native-20261018.md)。本源码增量不继承旧安装或完整CI计数。

固定 `b378dd2` 的完整CI已成功：432文件／8078通过／10跳过，类型与构建通过；不覆盖随后复制和严格收尾源码。未增加公开发行，当前公开仍为0.20.0。

后续高频整合 `da157e0`／`f838e2e` 新增受版本及厂商门保护的UPSERT VALUES新行别名字段补全，并修正SELECT投影／CAST的AS误识别；Root283项相关／类型／构建和独审窄复核通过，真实界面继续，见[补全边界](development/q01-insert-row-alias-20261018.md)。固定 `4576d73` 的新Windows同包另有三个高频实库身份分批通过（表字段CSV、查询选行JSON／CSV），原定位／精度期待红及修正分别保留，服务器／进程核零、规范卸载完成，见[安装实库补验](../tests/integration/acceptance-native-installed-frequency-20261018.md)。不跨产品或分层累加，不计作公开发行。

固定 `cbb46f4`（含私有源会话）的完整CI已成功：429文件／8017通过／10跳过，类型及构建通过，见[源会话检查点](../tests/integration/acceptance-backup-source-session-20261018.md)。后续Root `eac6de8` 另整合MySQL8.4.11私有锁观察／受许可释放原语，13项专项／类型及5组独审RAM通过；尚未申请真实FTWRL、不放开lockCapability，见[锁原语边界](development/database-backup-mysql-lock.md)。这些不增加完整备份、安装或发行计数。

后续私有备份源会话已整合，8项相关回归及类型通过；准确MySQL8.4.11的默认连接反例与规范专属连接正例各完成24条真实读取、九对象七类别定义及精确清理。规范连接下七类可见性proven，程序依赖及持锁仍正确阻断，尚非完整备份产品入口，见[源会话实证](../tests/integration/acceptance-backup-source-session-20261018.md)。本源码增量不继承此前完整套件或原生通过数。

新原生 `4576d73` 的Windows x64／macOS arm64／x64三个桌面job均成功：源码和实际安装阶段各73通过／289条件跳过，包含字号与换行组合及独立重启；Windows helper安装资源摘要一致。运行总体仍因旧Linux夹具显示失败，修正头 `85db959` 的完整CI另为8009通过／10跳过；相关产品文件已逐路径核为相同。Windows新附件已独立下载核SHA，本机新安装实库继续，见[增量原生终态](../tests/integration/acceptance-native-increment-20261018.md)。公开预览仍为0.20.0，本批未发布。

整合夹具修正头 `85db959` 的完整 CI 已通过：428文件／8009通过／10跳过，类型与构建通过。产品源码、E2E、构建脚本、包配置及锁文件与 `5d22044` 相同；旧完整失败保持原证据，新原生 `4576d73` 的各产品阶段继续独立核验，见[整合CI终态](../tests/integration/acceptance-backup-windows-files-20261017.md)。公开预览仍为0.20.0，后续增量未发布。

字号专用原生头 `1d7cb55` 已在 Windows x64、macOS arm64／x64 的源码和实际安装阶段各73通过／289跳过，Linux完整422文件／7927通过／10跳过，详见[字号三平台终态](../tests/integration/acceptance-editor-font-native-20261017.md)。该头不含后续换行／备份端口增量。新整合 `5d22044` 的完整 CI 8003通过／1失败／10跳过：失败为安装脚本VM夹具遗漏新资源依赖，后续已补该夹具及五种资源拒绝场景，9项相关及类型通过；原失败保留，新完整及新原生增量验收继续。

自动换行偏好已整合，并修复损坏单项设置引起工作区草稿覆盖的恢复路径。Root 8 项相关回归／类型／构建通过，Windows 长行绘制、字号共存、撤销、SQLite 及独立重启一项单次通过，见[换行实证](../tests/integration/acceptance-editor-wrap-native-20261018.md)。备份私有中继另完成准确 MySQL 8.4.11 上的正常 QUIT 与取消两场景，服务器身份／自有线程及终态逐项核对，见[中继实证](../tests/integration/acceptance-backup-relay-20261018.md)；仍未计作完整备份。新安装与完整源检查／持锁／dump／恢复继续。

备份 Windows 文件运行端已补真实实证：固定原句柄／完整 ACL／合成选项写入、两官方客户端读取及原文件清理通过，Root 75 项相关回归及类型通过；新增固定 C# 编译和安装资源摘要检查门。尚无真实密码、dump、服务器持锁或完整产品入口，详见[文件运行端](../tests/integration/acceptance-backup-windows-files-20261017.md)，不计作完整备份已完成。

后续高频开发已整合 SQL 编辑器字号设置及取消时旧回调保护：Root 12 项相关专项、类型与构建通过；Windows 真实 Monaco 热更新、撤销基线、SQLite 独立读回及同配置独立重启一项通过，两次正常退出及临时目录清理完成，系统剪贴板和数据库执行均为 0。新增用例已配置未来三平台源码／安装 CI，当前新安装和 macOS 尚未验收，见[字号实际检查点](../tests/integration/acceptance-editor-font-native-20261017.md)。前一备份开发头 `0f59758` 的完整 CI 为 420 文件／7915 通过／10 跳过，类型及构建通过；不外推字号或完整备份通过。

最新未发布检查点：查询结果列布局和有界本地查找已整合，连续跳转、原勾选保持、合成复制及CSV／JSON实际内容在准确MySQL 8.4.11的Windows开发Electron通过，资源前后核对通过，系统剪贴板操作为0。固定 `42e4be4` 的完整CI为418文件、7860通过、10条件跳过，类型和构建通过；其三平台原生固定头 `f93100f` 源码与安装阶段均各72通过、289条件跳过，Windows附件已独立下载核SHA，见[运行端及原生终态](development/database-backup-runtime-checkpoint-20261017.md)。后续备份原生进程和有界读取已整合，真实版本探测及两种元数据读取端口通过；真实权限文件／持锁／dump／恢复仍待接通，不计作完整备份能力。旧失败按原始来源保留；公开版仍为0.20.0。

后续未发布检查点：正式服务器监控入口及资源恢复固定`2aa8d15`的完整Linux CI为7384通过、10平台跳过，类型和构建成功，见[监控入口与边界](development/server-monitor-integration-20261017.md)。新建表前缀另固定`b840102`完成三项严格元数据补修及父租约保护，16文件613项、类型和隔离源码构建通过，见[新表整合证据](development/table-create-prefix-indexes.md)。两批均未增加真实原生、安装或已发布计数；结构比较筛选仍有独审P2在修，未整合该片。

后续未发布检查点：共同测试屏障修复头`369c5b1`的完整Linux CI为7240通过、10平台条件跳过，类型与构建成功；原失败保留，见[就绪屏障证据](development/definition-navigation-verification-20261017.md)。前缀索引三场景及JSON/CSV勾选导出仅补关闭态准备，59项纯检查、另8项包装器与列表通过，实际执行仍为0，见[准备整合边界](development/query-selected-results-export-20261017.md)。这些不增加已发布版本、真实安装通过数或大包完成状态。

后续未发布索引规范化：满列前缀在可信完整成本一致时规范为整字段，修正服务器SHOW/SUB_PART规范化导致的后核误报；旧全字段同值不误重建，真正短前缀仍严格核对。固定`28d5e4e`的12个相关文件420项、类型及独立源码构建通过，另9项独审通过；MAX边界和原红保留，真实矩阵仍待执行，见[规范化及整合证据](development/index-full-prefix-normalization-20261017.md)。上一`afecff5`完整Linux CI7228通过、10跳过及构建另属其原头，不外推本次完整或原生验收。

后续未发布完整检查：原cbf的Linux CI暴露三个旧查询端口遗漏新依赖，22项失败及原日志保留。Root修复为`515d152`后，Windows完整7169项/类型通过，同头Linux CI7159通过、10平台条件跳过及构建成功；后续零DDL勾选导出夹具`10d60ca`另有82项定向、类型及四种关闭态列表通过，真实入口仍未执行，见[后续核验](../tests/integration/verification-query-entry-ci-root-20261017.md)。不与此前定向计数相加，不外推原生、安装或公开发行。

后续未发布检查点：已有表补CHAR/BINARY普通索引前缀，查询结果新增勾选行固定快照导出，并修复目录空白声明长度核对和父级拒绝勾选回调时的范围不一致。固定`cbf935b`的29个相关单元文件608项、类型、三个默认关闭入口列表及独立源码构建通过；索引和选择回执的原红保留。新默认值/定义定位正式夹具已补，实际界面及索引矩阵仍待统一安排，见[本批源码验证与剩余边界](../tests/integration/verification-p0-selected-index-root-20261017.md)。不计入固定R93安装或已公开版本。

后续未发布检查点：表设计器已整合显式空串默认值、已有表目标/连接修订及迟到预览保护，并修正Maria目录字符集NULL时的完整SHOW补证。原整合头aef完整6977及type通过；最终cbf在收紧三项独审反例后489项相关/type和独立源码构建通过，108份旧活动产物未覆盖。真实10.11原阶段通过，11.4原成功ACK/后核失败及保留现场如实列出，修复后真实UI尚待执行，见[本批整合和剩余边界](../tests/integration/acceptance-schema-default-maria-root-20261017.md)。

后续未发布检查点：同库复制结构及数据已完成准确MySQL8.4.11的空表与精度表两个正式Windows源码界面身份，前后六资源零，来源567的208项定向/type与0fb完整6859基线分开记录；1351整批仍因后续Maria前置失败不接纳，见[Data完整阶段实证](../tests/integration/acceptance-table-copy-data-root-20261017.md)。取消/断线、更多类型、安装及其它平台继续。

后续未发布检查点：两条临时限权账号的真实表单已明确取消密码保存；`649b317` 的 19 项定向、类型及列表通过，生产和构建逐摘要与已验基线相同。Windows/MySQL 8.4.11 两个源码权限界面身份单次通过，六实例相关临时库、用户和线程核零，见[权限源码实证](../tests/integration/acceptance-limited-account-ram-root-20261017.md)。固定 R93 安装并集不增加。

后续未发布检查点：表页当前行、勾选行复制为有界 INSERT SQL 已整合，含严格原值、草稿拒绝及整批字节上限。固定 `39e8701` 完整 6546 项、类型及构建通过，独立假端口反例通过；后续790源码的100项定向/type通过，六个准确隔离组合各两项真实Engine回放全部通过并核资源零，逐条INSERT零警告且源值不变，见[12项回放实证](../tests/integration/acceptance-copy-insert-replay-root-20261017.md)。原生复制按钮、新安装及其它平台尚未接纳；[实现边界](copy-insert-sql.md)保持。

后续未发布检查点：准确 MySQL 5.7.44 普通新建表已增加真实会话、InnoDB 和字符集能力证明。固定 `509a57b` 的完整 6480 项、类型及构建通过；Root 保留编码配对合并冲突并新增三项组合回归，Windows 正式开发 Electron 一个准确 5.7.44 界面身份单次通过、前后六资源零，见[5.7 实证](../tests/integration/acceptance-table-create-mysql57-root-20261017.md)。不外推完整 5.7 类型/FK、安装或 macOS，也不新增新表 tableID 归属保证。

后续未发布检查点：普通数值生成列 VIRTUAL/STORED 空表结构复制、新建表实际字符集与排序规则配对已整合。固定 `9d2fd9c` 的完整 6390 项、类型及构建通过，Windows 正式开发 Electron 在准确 MySQL 8.4.11 的三个界面身份单次通过，前后六资源零；原目标漂移及通知失败反例与追加修复分别保留，见[本批源码实证](../tests/integration/acceptance-generated-encoding-root-20261017.md)。生成列复杂表达式及其它版本、安装、macOS 和完整对象能力继续，不计入固定 0.21 安装候选。

后续未发布新建表已完成复合外键首个正式 Windows/准确 MySQL 8.4.11 界面身份，包含 SHOW/RC/KCU 完整后核和树刷新；首轮标签定位失败及测试修正分别保留。固定生产整合 739e 的完整 6182 项、类型和构建通过，最终测试头另有 80 项定向和类型，前后六资源零，见[外键实证](../tests/integration/acceptance-table-create-fk-root-20261017.md)。其他版本、数据级联、安装及完整矩阵继续。

后续未发布新建表已补准确 MySQL 8.0.46 入口：固定 `1dd59a6` 的 221 项定向回归、类型和构建通过，Windows 正式开发 Electron 一项实际界面单次通过并核前后六实例零资源，见[准确组合实证](../tests/integration/acceptance-table-create-mysql80-20261017.md)。不外推其他版本、安装包或外键创建。

后续未发布新建表首片已整合五项审查修复，固定 6afb 生产源码完整 5957 单元、类型及构建通过；Windows 正式开发 Electron 在准确 MySQL 8.4.11 完成一次最终界面验收，覆盖预览零创建、准确确认、唯一任务、精确默认/索引及已展开目录刷新，前后资源核零。首轮目录前置失败保留，见[本批实证](../tests/integration/acceptance-table-create-root-20261017.md)。不计入 0.21 安装或完整外键等未验范围。

后续未发布普通整合分支已开放准确 MySQL 8.0.46 的普通/含自增列表结构复制：固定 e8db 源码完整 5860 单元、类型和构建通过，Windows 正式开发 Electron 两个实库身份单次通过，前后六实例资源核零，见[本批实证](../tests/integration/acceptance-table-copy-mysql80-20261017.md)。不继承 0.21 安装、macOS 或直接 SQL 首次插入结果，也不外推其他版本和复杂依赖。

0.21.0 固定 `93f33ec` 候选的原三平台原生CI已成功；Windows本机后续记录浏览与编辑14批56项全部单次通过，规范卸载并核前后资源零。完整批并集由159增加为 **215/340**，原无系统剪贴板变更清单剩余 **125**：通用安装98、C02专用3、开发组件21、安装宿主源码组件3。8条路径会只读剪贴板并仅在RAM比较，不能称零读取；两项合成DOM不算原生复制。旧B015失败和诊断均保留，13个原生组件及补充CI的macOS x64打包失败分别记录。尚未发布，见[本批56项实证](../tests/integration/acceptance-v021-record-installed-20261017.md)、[原三项补全](../tests/integration/acceptance-v021-alias-installed-20261017.md)及[候选说明](releases/v0.21.0.md)。此计数不代表Navicat功能完成比例，也不继承后续源码通过数。

最新未发布检查点：复制空表结构（含自增）与单表清空已合入当前任务分支。固定功能来源 b995 完整5780单元、类型及构建通过；Windows正式开发Electron的清空一项、普通/自增复制两项均单次通过，六实例资源核零。当前目录逐段解决正文桥接/格式化冲突，104项定向与类型通过，108构建产物与已验来源逐字一致，见[本批验收与范围](../tests/integration/acceptance-table-copy-truncate-20261017.md)。复制生成列/依赖及非8.4范围仍未完成；新安装包和macOS私网不由本批接纳。以下检查点保留原始来源，不跨版本累计。

后续高频产品3ad已完成5606项完整单元、类型和构建，CSV选列及单表删除两个正式Windows源码界面身份已分别单次通过并核资源清零，见[整合与实库检查点](../tests/integration/acceptance-frequency-csv-drop-20261017.md)。DROP旧超时、Root一次定位错误及修正链均保留；最终测试头ef8仅改正式测试，不把旧失败改成通过。新功能及三格式取消修复尚未进入公开0.20标签，安装/macOS及取消MDL服务器逐ID终态继续。

当前公开开发预览为[0.20](https://github.com/zhao-yc/DBArk/releases/tag/v0.20.0)：12附件、11独立SHA、1264源码blob已核对，公开Windows NSIS六项真实安装回归通过并完成卸载、六实例资源核零，见[公开后验收](../tests/integration/acceptance-v020-public-20261017.md)。表导出取消提交窗口已知问题保留，后续修复不计入本标签；下方旧发行状态均保留其历史来源。

后续历史时间范围固定390d已完成49项相关回归、类型和构建及一项正式Windows界面，见[时间筛选实证](../tests/integration/acceptance-history-time-ui-20261017.md)。新功能、CSV修复的完整整合回归及实库继续，不以旧测试或纯检查代替。

后续高频产品7e59、正式测试头032390b已通过ON UPDATE六个真实界面身份在六实例的36次正向执行，0跳过/重试；独立采集核对源码、构建、完整身份及前后资源，见[六实例实证](../tests/integration/acceptance-on-update-ui-20261017.md)。这批是Windows开发Electron，尚未进入0.20发布标签，不代替安装、macOS或取消/MDL逐ID终态。

同一来源的新建库专用真实窗口另有一项通过，覆盖编码配对、预览零DDL、准确名称确认、单次创建和树刷新；原控制文件身份错误已保留，按真实定义重采既有结果且未重放写入，见[新建库实证](../tests/integration/acceptance-database-create-ui-20261017.md)。另已复现原CSV表导出在sync期间取消后仍替换原文件的提交窗口，后续修复中，不能把普通取消测试当作该窗口已验。

最新0.20候选产品686已修正文监听就绪及条件性布局恢复，5124项完整单元、类型和构建通过；新Windows包SQL补全/命名窗口/CALL共13项真实安装专项已通过并清理，见[新候选实证](../tests/integration/acceptance-v020-editor-readiness-20261017.md)。普通CI三平台各安装阶段72通过，实际分为58产品路径、12开发组件和2安装宿主源码组件；另13个开发组件专项在三平台各单次通过，见[分层校准](../tests/integration/acceptance-v020-native-layers-20261017.md)。新候选309项已全部通过，累计335个唯一身份（安装产品298、开发组件34、安装宿主源码组件3），卸载和六实例资源核零，见[完整分层检查点](../tests/integration/acceptance-v020-editor-full-20261017.md)。下方335项属于旧5ab候选，不能跨产品累加；公开发行继续。后续高频分支7e59已整合专用删除表与新建库编码，5468项完整单元、类型和构建通过，Windows真实格式化四项单次通过，见[新检查点](../tests/integration/acceptance-frequency-objects-format-20261017.md)；数据库写入及安装仍待验。

0.20准备版产品固定5ab：5073项单元、类型与构建通过；同一Windows候选累计接纳335个不同验收身份，其中安装产品298、开发组件34、安装宿主源码组件3。查询/导出/CALL14项准备修复复验已通过并完成卸载、资源核零，剩余4项原生复制等待本轮剪贴板许可；这不是Navicat功能覆盖百分比。测试头586的Windows原生CI仍有正文同步失败，单独排查并保留原失败，详见[最新分层实证](../tests/integration/acceptance-v020-installed-progress-20261017.md)。尚未公开发行，当前公开版仍0.19；以下旧检查点保持各自来源，不重复累计。
<details><summary>开发分支原始检查点（保留其当时来源）</summary>

最新未发布检查点：功能产品3ad完整5606单元/type/build通过，CSV选列正式UI一项及DROP最终测试ef8一项单次通过、资源核零；两个旧DROP失败与更正均保留。后续5e只集中17条渲染文案，Root原10回归/type/build通过，main产物不变，见[整合与实际验收](../tests/integration/acceptance-frequency-csv-drop-20261017.md)。不混称同一头完整大套或安装结果；新包和macOS私网及取消MDL逐ID终态继续。

当前公开开发预览为[0.20](https://github.com/zhao-yc/DBArk/releases/tag/v0.20.0)。后续高频分支的ON UPDATE六身份在六实例共36次实际通过，新建库专用一项通过；历史时间范围固定390d的49项相关回归、类型和构建，以及正式Windows界面一项通过。各自证据见[自动时间](../tests/integration/acceptance-on-update-ui-20261017.md)、[新建库](../tests/integration/acceptance-database-create-ui-20261017.md)和[历史筛选](../tests/integration/acceptance-history-time-ui-20261017.md)。这些是未进入0.20标签的开发Electron能力，不代替新安装或macOS实库。

CSV字段选择与顺序已在本分支源码整合；已复现的文件sync期间取消窗口正在补齐三种表导出格式，正式CSV界面及完整整合回归继续。公开0.20已经明确记录该已知问题，没有把后续修复算作该版已修。下方旧检查点保持其原始来源与统计。

后续产品7e59已整合专用单表删除、新建库编码及相关接线，5468项完整单元、类型和构建通过；Windows正式App格式化四项实际单次通过，见[对象与格式化检查点](../tests/integration/acceptance-frequency-objects-format-20261017.md)。这不接纳数据库写入、安装或其它平台，实库用例的归属追加继续；下面源码5335和旧候选均保留历史来源。

本分支后续高频源码已固定f9dfa3c：ON UPDATE、选区/全文与快捷格式化、单表清空、正文桥接及严格退出验收整合后，5335项完整单元、类型和构建通过，见[源码整合实证](../tests/integration/acceptance-frequency-source-20261017.md)。内部版本未改，原生/实库/安装未由本次源码结果接纳；下文旧候选保留其历史来源，当前公开版仍0.19。

0.20准备版固定5ab：5073项单元、类型与构建通过；三平台源码/真实安装离线各72通过、265条件跳过，另原12个开发组件各平台12单次通过。本机候选常用六项真实安装/13384实库及卸载、资源核零已完成，见[分层实证](../tests/integration/acceptance-v020-ci-and-smoke-20261017.md)；[完整安装差异](development/v020-windows-acceptance-delta-20261017.md)继续，未公开发行，当前公开版仍0.19。以下旧检查点保持各自来源，不相加为同一候选通过数。
</details>

</details>

用户于 2026-10-13 要求持续开发至覆盖 Navicat 全部功能，高频优先。本清单固定本轮需求基准，后续新增能力作为明确变更记录，不用“全功能”代替可验收要求。

行为研究参考本机 Premium 17.0.8 x64；能力目录参考 2026-10-13 阅读的 [Navicat 官方矩阵](https://www.navicat.com/en/products/navicat-premium-feature-matrix)。官网已含新版本能力，不能说在本机 17.0.8 都已验证；旧 17.3 PDF 本轮返回错误页，不用搜索摘要代替原文。下面是自主工作包和验收要求，不复制第三方程序、素材或私有格式。

优先级由典型开发流程推断，尚无实际频率统计。状态“已验”只覆盖对应版本说明、[验证记录](validation.md)及具体实库/平台记录明列的组合，不能外推未验驱动或平台；最新公开证据见[0.21公开验收](../tests/integration/acceptance-v021-published-20261018.md)：12附件与摘要清单核对，三个主安装包和源码独立下载，1805个源码文件逐项一致。此前[0.19公开验收](../tests/integration/acceptance-v019-public-20261016.md)及历史各检查点保留其当时来源，旧文案不代表当前发行状态。“部分”有缺项，“在做”未发布，“待做”未实现。工作包内全部子能力均需验收，不以 SQL 入口替代专用功能。

## P0：日常流程

<details><summary>0.18—0.19历史验收（不累加为当前候选统计）</summary>

0.18 开发验收补充：[SQL 补全 22 项](../tests/integration/acceptance-v018-caret-input-20261016.md)、[数据表与记录视图补充](../tests/integration/acceptance-v018-grid-install-20261016.md)及[两项原生复制](../tests/integration/acceptance-v018-native-copy-20261016.md)已使用同一 Windows 候选实际执行并核对清理。另 [12 个开发组件](../tests/integration/acceptance-v018-native-components-20261016.md)在三平台临时原生 CI 各自实际通过并下载逐例核对，原 281 身份计划现已补全：246 个安装产品和 35 个组件；Mac 同身份不重复累加。这些计数不是功能覆盖比例。0.18现已公开：12附件/1075源码blob独立核对，公开Windows六项常用完整批及两端口各四场景SSH通过，实际EXE/ASAR与原候选相同；原计划未全套重跑，见[公开验收](../tests/integration/acceptance-v018-public-20261016.md)。

0.19前期31项检查点仍保持[原来源](../tests/integration/acceptance-v019-common-source-20261016.md)。完整源值补取的选择令牌误失效已窄修，固定31在MySQL8.4/13384六批36身份正式界面全过；Maria OFF布尔格式另在固定ad修正后六组合各三项自增UI全过，未改服务器设置或原期待，资源核零。固定dbd1新Windows候选已真实安装八批42身份通过，见[安装检查点](../tests/integration/acceptance-v019-windows-candidate-20261016.md)。Engine夹具永久清理门、诊断及观察别名原失败分别保留；固定8b在明文13384和严格TLS13484各七项核心全部通过，包含自然五分钟TTL、精度/并发/物理身份/预算及限权隔离，两轮资源核零，MDL仍未验，见[核心实证](../tests/integration/acceptance-d02-copy-source-actual-20261016.md)。同候选剩余本地261/65批及本轮两项原生复制均已实际通过，累计305个不同身份：282安装产品、20开发Electron组件、3安装宿主源码组件，六实例/卸载资源核零。百万行ZIP安装产品实际1000001行、独立Python逐行/CRC通过。固定8b三平台源码/安装离线各72通过、245条件跳过；原Windows输入准备失败保留，不据后续通过推断已修根因。后续[原生开发组件补验](../tests/integration/acceptance-v019-native-components-20261016.md)在CI38910633307三平台各12项单次通过、0跳过/重试，run977已独立下载核摘要/CRC/完整caseKey及恢复附件；原317计划补全为282安装产品、32开发Electron组件、3安装宿主源码组件，三平台重复不计36个功能。恢复仅证明CI当前1个原始空壳/0个可读条目，不外推本机或非空剪贴板。正式标签、公开附件及其它平台私网继续，见[安装实证](../tests/integration/acceptance-v019-windows-candidate-20261016.md)，0.19尚未发布。

后续高频开发批的配置替换、可选类型颜色及粘贴新增已完成Windows源码8项正式界面；4777项串行单元、类型与构建通过，开发分支三平台源码/实际安装离线各72通过、253条件跳过，原失败及全部范围见[本批实证](../tests/integration/acceptance-p0-workflows-20261016.md)。本批与公开0.19分别存证，安装完整计划和其他组合继续。

</details>

| 编号 | 工作包 | 状态 | 验收要求 |
| --- | --- | --- | --- |
| C01 | 连接配置/分组/搜索/颜色/布局 | 部分 | 基础配置与布局恢复已验；0.16修正USE后布局库、无库/未知和schema5保护，Windows源码、本机及公开NSIS147项含实际重启通过。0.18修复侧栏迟到响应、重复加载及修改后旧关闭屏障，3361单元/类型/构建、5项受控App时序和8次实库表属性界面通过，见[侧栏实证](../tests/integration/acceptance-sidebar-async-20261016.md)。0.18已公开，macOS实库及完整连接生命周期继续 |
| C02 | SSH/TLS 与安全凭据 | 部分 | SSH密码/私钥口令及基本双向TLS已有基础实现。0.18开发源码新增加密客户端私钥口令与独立秘密槽，拒绝孤立UTF16并保留有效Unicode/1024字节边界；严格CA/IP SAN、REQUIRE X509和缺/错/正确口令已验。主目录Windows正式表单/utility/原生safeStorage/真实重启恢复/仅清TLS及不记住回退两项真实GUI通过，无回调核心复验通过，3267单元与类型通过、相关资源核零，见[TLS正式实证](../tests/integration/acceptance-c02-mtls-ui-20261016.md)。既有未加密私钥SSH在13384/严格TLS13484各1正式UI复合用例通过，含错指纹拒绝、utility、真实退出及无补填重启，原密钥摘要不变、资源核零；3422完整单元与类型通过，见[SSH实证](../tests/integration/acceptance-c02-ssh-ui-20261016.md)。密码SSH/加密私钥口令已补隔离OpenSSH两端口四项核心和公开Windows两端口各四场景，含原生加密/真实重启/仅清SSH及仅会话，资源核零，见[隔离SSH实证](../tests/integration/acceptance-c02-isolated-openssh-20261016.md)。系统加密不可用、macOS私网及其它组合继续；0.18已公开 |
| C03 | 配置导入导出/复制 | 部分 | 0.7.0 首批白名单复制、所选概要 JSON 导出及不可变预览新增/跳过；不带秘密或生效认证路径，pendingFiles/schema4 阻止误连。418单元、本机完整56项、三平台源码/实际安装各22离线项及公开12资产/209源码blob通过，公开Windows完整56项通过；后续开发头407已加入已有ID的明确受控替换，211项相关纯验证及独审通过；Windows源码正式3项验证目标/风险、合成会话凭据清除、ABA及CAS，见[高频工作流](../tests/integration/acceptance-p0-workflows-20261016.md)。尚未独立发布，真实持久加密/认证文件、会话任务及其它格式/macOS组合继续 |
| C04 | 连接资源生命周期 | 部分 | 原取消、断线、改目标不重放已验；0.16未知库显式确认重连、真实KILL后零自动写入、发送前落盘及准备取消均通过Windows源码、本机及公开NSIS147项，终态资源清零。macOS实库矩阵待验 |
| Q01 | SQL 高亮/补全/格式化/搜索替换 | 部分 | 0.16已有语义Worker、真实上下文、会话临时对象/遮蔽/实际读取、视图确认及隐藏字段部分状态，新增普通ORDER/GROUP/HAVING输出别名、字符串引用及UNION首输出。2089单元、六实例四套后端275通过13条件跳过，Windows源码147分两轮完整覆盖、本机及公开NSIS各原147完整通过，注册/资源核零。固定b366cae标签三平台源码/实际安装各24离线通过123私网跳过，12公开资产/608源码文件一致。完整窗口/LATERAL/例程及其它边界继续，原失败保留，见[补全计划](plans/sql-semantic-completion.md)与[发行验收](../tests/integration/acceptance-q01-release-candidate-20261015.md) ；后续30fc6af新增当前查询块裸OVER窗口名候选及版本能力隔离，已纳入903f953的5020单元/类型/构建，新命名窗口两项实库界面仍待执行，见[实现边界](development/q01-named-window-scope-20261016.md) ；5abf435修复原离线字段门回归并增加CALL过程名补全，5073单元/类型/构建通过，0.20候选内容核对完成；新安装/实库及CI终态继续，见[准备记录](../tests/integration/acceptance-v020-preparation-20261017.md) |
| Q02 | 选区/脚本/多结果/取消/事务 | 部分 | DELIMITER、临时表、隔离、回滚与释放已有公开验收；CALL模式/状态矛盾已在0.4.0修复并通过五库及公开Windows安装回归。0.19准备候选新增当前语句按钮及Ctrl/Cmd+Shift+Enter，Windows源码在MySQL8.4五项真实界面通过，含原选区/全部、真实片段历史、过程体、拒绝输入及事务状态，见[常用操作实证](../tests/integration/acceptance-v019-common-source-20261016.md)。0.19已公开且核对安装包来源，该能力的Windows同一候选实装已纳入原317身份计划；macOS私网及其它驱动/版本继续 |
| Q03 | 历史/保存查询/SQL 文件编辑 | 部分 | 三编码打开/另存随0.3.0公开；0.16修正历史执行前库、保存当前库、重开/重启的无库与未知，Windows源码、本机及公开NSIS147项通过，标签三平台离线通过。0.17开发中保存查询浏览改为复合键概要分页、完整文字筛选和摘要保护打开/删除，2210单元及Windows源码/真实NSIS各39项通过，含原上下文3项，资源核零，见[分页验收](../tests/integration/acceptance-query-pages-20261015.md)。执行历史后续见下方新增检查点，关联编辑/另存后续已有[来源绑定](q03-query-binding.md)及第二/第三批实证；开发头73c8196新增保存后关闭三选及迟到草稿/作业保护，独审176项相关测试与6项对抗通过，ROOT整合4827单元/类型/构建通过；后续3192开发头的Windows源码四项完整界面已通过，含原失败修正与资源核零，见[关闭及撤销验收](../tests/integration/acceptance-query-close-undo-20261017.md)；新安装仍待验，本能力未进入公开0.19，详见[开发边界](development/q03-save-close-20261016.md)。后续高频切片新增“执行历史插入当前查询选区”：完整摘要读取、原模型/导航失效保护及单次撤销，不切连接或执行SQL；WIN11-TEST类型、165项相关单元及构建通过，原历史五例与新Monaco复合例分轮通过，测试注册/定位原失败保留。macOS、实装及实库活动事务另验，暂不发布，见[历史插入验收](../tests/integration/acceptance-history-insertion-20261028.md)。其它工作流与macOS私网继续，前期依据见[第三检查点](../tests/integration/acceptance-q03-query-context-20261015.md) |
| Q04 | 固定结果 | 已验 | 0.2.0 Windows 实库/实装：原 SQL、精度、截断标记、释放；只保留已返回数据。后续开发源码新增有界结果快照保存及离线重开；Windows两新进程真实文件流程通过；新增全局无连接入口也通过零连接／零标签另存及新进程重开，未公开，新安装／macOS另验，见[快照验收](../tests/integration/acceptance-query-result-snapshot-20261028.md)及[全局入口](../tests/integration/acceptance-query-result-snapshot-global-20261028.md) |
| Q05 | 结果集导出 | 部分 | 已返回结果/固定快照及同会话明确新执行、JSON全结果/CSV指定行集、背压、取消断线与退出已有公开检查点。0.16源码、本机及公开NSIS的CSV/JSON各逐行验证100万行，精度/顺序/Unicode正确，待写峰值1行73字节、预览200；原完整147项及资源核验见[发行验收](../tests/integration/acceptance-q01-release-candidate-20261015.md)。0.17同次新执行的多CSV ZIP64具备顺序流式写出、位置映射/状态清单、10GiB/200结果及原子替换；六组合核心各20通过/1百万行条件跳过、MySQL8.4真实界面9项通过，实际系统tar小包及4297328968字节真实ZIP64独立校验通过。后续MySQL8.4引擎层真实百万行ZIP、取消及失败保护复合验收通过，1000001行/5协议结果/136780886字节，独立Python逐行/CRC校验，待写峰值1行148字节、资源核零；不改变先前六条件跳过统计。0.18 Windows源码正式GUI百万行ZIP补充1项已通过，实际1000001行/136780880字节、队列峰值1行148字节，独立Python逐行/CRC及一次执行核对通过，见[正式UI实证](../tests/integration/acceptance-q05-million-archive-ui-20261016.md)；公开安装包百万行ZIP、强杀恢复及macOS等仍待验，见[第四批验收](../tests/integration/acceptance-parallel-fourth-20261016.md)、[百万行入口](development/q05-million-csv-archive-manual.md)与[容器边界](development/query-multi-csv-archive.md)。MySQL 和 MariaDB 查询窗口支持[一次新执行将全部行结果导出到同一本 Excel](development/query-stream-xlsx-20261108.md)，每个行结果独占一张工作表，空结果保留标题。 PostgreSQL 支持[多查询 Excel 工作簿](development/postgres-query-export-20261107.md#多查询-excel-工作簿)，各查询共用只读快照并按顺序写入工作表。 SQLite 的[多查询 Excel 工作簿](development/sqlite-query-export-20261107.md#多查询-excel-工作簿)按查询顺序写入多个页签，共用固定的主库只读快照。 |
| Q06 | 片段/参数查询 | 部分 | 0.3.0 独立片段库、九类型 :name、动态模式、部分提交与隐私已有五库核心、Windows 实库和公开安装验收；三平台原生离线通过，macOS 实库未验 |
| Q07 | 可视化执行计划 | 部分 | 0.17开发中已有原会话JSON树、服务器包含关系、估算指标/原文及明确文本回退；保存/来源更新/另存/CAS期间状态保持通过六组合界面分轮验收及Windows同一候选实装，见[第三批验收](../tests/integration/acceptance-parallel-third-20261016.md)。复杂节点语义、权限/取消组合及新macOS安装等仍待补齐，不能把估计成本当耗时 |
| D01 | 分页/虚拟表格/筛选排序 | 已验 | 0.2.0 五基线筛选、Windows 实库/实装百万行滚动跳页；变化数据不保证快照分页。PostgreSQL 可[按当前页勾选行取值筛选](development/postgres-selected-value-filter-20261108.md)，包含或排除条件先进入高级筛选草稿。 |
| D02 | 网格编辑/复制粘贴/集中提交 | 部分 | 基础草稿预览、可靠键、完整旧值冲突检测已有公开检查点；后续发现0.17源码在MySQL5.7的UINT64最大键重复谓词可能误报冲突。0.18源码已去重并保留文本键字节及非键原值保护，六组合36真实Engine/12正式D06界面通过，3337单元、类型与构建通过，见[原行实证](../tests/integration/acceptance-d06-current-and-key-guards-20261016.md)。修复已随0.18公开，安装产品与原候选字节相同。后续开发头407新增有界粘贴为新增草稿，保留typed NULL/字节/JSON和DEFAULT，明确预览/暂存，零自动写入；行预算反例已独立父红新绿，Windows源码3项正式界面通过，见[高频工作流](../tests/integration/acceptance-p0-workflows-20261016.md)。本轮粘贴为手工输入及合成paste；后续3192开发头已提供有界按操作撤销/重做，修复无blur卸载占门，4894单元/类型/构建及Windows源码原两项界面通过，见[关闭及撤销验收](../tests/integration/acceptance-query-close-undo-20261017.md)。原生粘贴、新安装与完整其它平台矩阵继续，本批尚未独立发布 |
| D03 | 文本/JSON/NULL/二进制精度 | 已验 | 整数金额、时间微秒、JSON 大数及原型同名列 |
| D04 | 表单/树/JSON 记录视图 | 部分 | 0.11普通表单、0.12投影、0.13整行、0.14节点值及0.15结构操作分别公开。0.15正式1801单元、五基线新增界面50次、Windows源码/本机及公开NSIS原完整各126项通过；两轮三平台源码/真实安装各22离线通过、104私网跳过，12资产/544源码blob一致，见[结构验收](../tests/integration/acceptance-d04-record-structure-input-20261015.md)。0.17已接通保留原词法及有序身份的对象成员移动，MySQL8.4三个真实界面用例通过，见[第四批验收](../tests/integration/acceptance-parallel-fourth-20261016.md)。记录模板新增草稿见[2026-11-04 验证](development/record-templates-20261104.md)；后续源码已有可编辑表单跨页及[SQLite只读表／视图详情跨页](development/sqlite-row-detail-pages-20261104.md)，SQLite及MySQL／MariaDB内存多页编辑草稿已补齐，已暂存变化可沿各自显式文件保存恢复，SQLite与MySQL／MariaDB新版文件均保留变更原页分组和活动组；SQLite和MySQL／MariaDB当前页勾选逐条批量表单已补；其它驱动、新安装、关联树、跨页选择及完整持久恢复仍待完成 |
| D05 | 外键值选择/关联导航 | 部分 | 0.4.0复合外键、NULL、跨库、权限、取消及草稿保护五库核心及公开Windows完整实装已验，三平台原生离线安装通过。0.18获增补授权，MySQL8.4源码正式界面补跑父表拒读/可空复合键清空草稿及预览后提交1项通过，临时用户、库和线程核零，见[限权补充](../tests/integration/acceptance-d05-permission-supplement-20261016.md)；不回填0.17安装245项历史。后续源码新增[SQLite父记录只读浏览](development/sqlite-reference-20261104.md)及[SQLite外键候选选择写回](development/sqlite-reference-choice-20261104.md)，可编辑行支持复合父键候选搜索、分页、整组暂存、清空可空外键、撤销及预览提交；macOS实库、无可靠非空唯一键父表及本例新安装/其它组合继续 |
| D06 | 网格查找替换/表偏好 | 部分 | 0.6页内查找/草稿及列偏好、0.17有界Worker正则/零宽已有公开检查点；0.18补单处前进、键盘及ABA/组合/选择守卫，既有六组合12次正式UI及36原行核心见[前期实证](../tests/integration/acceptance-d06-current-and-key-guards-20261016.md)。默认关闭的捕获组展开及分配前完整预算已接入，3478完整单元、最终类型与新构建通过；六组合18次捕获产品UI及加强交付时钟后的8项真实组件通过，SQL显示辅助不单独证明WHERE语义，见[捕获实证](../tests/integration/acceptance-d06-capture-and-late-20261016.md)。新安装、实体输入法、macOS实库及更多驱动/类型继续；0.18已公开 PostgreSQL 表页已接入[正则、零宽和可选捕获组替换](development/postgres-table-find-replace-20261106.md#正则与捕获组)。 |
| D07 | 图像/Hex/Web/BFile 编辑查看 | 部分 | 0.17开发中已有有界图像/Hex查看及可靠表草稿暂存，任意SQL结果始终只读、按真实字节包装区分TEXT/LONGTEXT和空字节，重复列名按唯一键定位。六组合类型界面及Windows同一候选实装通过，见[第三批验收](../tests/integration/acceptance-parallel-third-20261016.md)；后续源码补齐[SQLite二进制字段／文件](development/sqlite-binary-fields-20261104.md)，沿原字段预算和集中提交；Web/BFile、其它驱动/格式和平台实库等仍待做 |
| D08 | 类型颜色/编辑会话历史 | 部分 | 后续开发头407已有可选类型颜色，默认关闭、可靠类型/歧义降级、偏好持久化及原值保持；147项相关纯验证及独审、Windows源码2项正式界面通过，含亮暗设置/真实重启/重置及表与SQL结果，见[高频工作流](../tests/integration/acceptance-p0-workflows-20261016.md)。后续903f953已接入独立持久提交回执、单次预览绑定及可靠取消阶段；5020单元/类型/构建、Windows源码两项离线与两项13384真实CUD/重启/冲突回滚界面通过，资源核零，见[回执实证](../tests/integration/acceptance-table-apply-receipts-20261017.md)。真实ACK丢失/写盘失败、完整类型/高对比/缩放、新安装与其它平台继续，本批尚未独立发布 |
| O01 | 数据库/表设计 | 部分 | 0.8字段、0.9 BTREE/主键、0.9.1取消保护、0.10外键及0.17受控FULLTEXT/SPATIAL均已有公开检查点，原证据分别保留。0.18开发源码新增普通表备注和表默认字符集/排序规则专用编辑，两切片六组合核心分别各24项通过；Windows正式Electron四项在六组合共24次通过，含180px窄栏、严格TLS、预览零DDL和原列/数据保持，主目录3239单元、类型及构建通过，旧失败与核零见[表属性实证](../tests/integration/acceptance-o01-table-properties-20261016.md)。0.18另增同库表重命名，MySQL8.0.30以上的8.0分支及8.4可写，5.7/Maria在该历史切片只读；后继已补齐指定旧版本，见[兼容验收](../tests/integration/acceptance-table-rename-compat-7f14cee4-20261023.md)；六组合核心18通过/18条件跳过、正式UI12通过/6条件跳过，3571完整单元、类型及新构建通过，未知两端URI及刷新保护见[重命名实证](../tests/integration/acceptance-o01-rename-root-20261016.md)。0.18另增受控下一自增值，仅上调已有整数自增列；六组合核心18通过/18条件跳过、Windows正式UI15通过/3条件跳过，三个可写实例实际观察MDL后取消且不重放；完整3763及新增MDL20项、类型与新构建通过，见[自增与导航实证](../tests/integration/acceptance-o01-auto-w03-root-20261016.md)。0.18已公开，旧版本写能力、完整列转换、其它表属性、复杂特殊属性、新安装与macOS实库仍待验；前期见[外键](../tests/integration/acceptance-o01-foreign-keys-20261014.md)及[第四批](../tests/integration/acceptance-parallel-fourth-20261016.md) PostgreSQL「管理表」支持[重命名及普通表 RESTRICT 删除](development/postgres-table-manage-20261108.md)，确认后复核原关系身份。 [清空数据](development/postgres-table-manage-20261108.md#清空数据)支持分区范围预览、RESTRICT 及序列策略。 [跨 schema 移动](development/postgres-table-manage-20261108.md#移动到其他-schema)支持随迁对象预览、命名冲突检查和提交前后身份核对。 [表和字段注释](development/postgres-table-manage-20261108.md#编辑表和字段注释)支持载入原文、批量修改或清空，以及锁后并发复核。 [标识列管理](development/postgres-table-manage-20261108.md#管理标识列)支持启用、生成模式、重启、移除和精确序列回读。 [字段默认值](development/postgres-default-presets-20261108.md)覆盖建表、新增字段及已有字段的日期、时间戳和 UUID 预设，支持清除和事务内回读。 [生成列](development/postgres-generated-columns-20261108.md)支持建表和新增存储／虚拟生成列、改表达式及保留存储值转为普通列。 [表触发器](development/postgres-table-triggers-20261108.md)支持目录查看和普通表创建、改名、触发模式切换与受限删除，支持原位替换定义和过渡表。 [行级安全策略](development/postgres-rls-policies-20261108.md)支持普通表和分区表策略维护及启用、禁用和强制执行。 [Schema 管理](development/postgres-schema-management-20261108.md)支持目录、创建、改名、注释、转移所有者及受限删除。 [数据库管理](development/postgres-database-management-20261108.md)支持选模板建库、编辑注释和连接设置、转移所有者及改名。 [扩展管理](development/postgres-extension-management-20261108.md)支持目录、选版本安装、升级、迁移 Schema 和受限卸载。 [分区建表](development/postgres-partition-table-design-20261108.md)支持 RANGE、LIST、HASH 及同批创建初始子分区。 [子分区维护](development/postgres-partition-management-20261108.md)支持目录、新建、挂接已有表与保留数据分离。 [日常关系维护](development/postgres-relation-maintenance-20261108.md)支持 ANALYZE、普通 VACUUM、VACUUM 并分析及 REINDEX TABLE。 [空间分析](development/postgres-storage-report-20261108.md)支持可见物理关系、Schema 汇总、筛选分页及索引空间和使用统计。 |
| O02 | 视图/过程/函数/触发器/事件 | 已验 | 0.2.0 Windows 实库/实装逐类读取编辑执行刷新，实际结果断言；其它驱动尚未实现；后续源码扩展例程调用草稿（含OUT／INOUT），170项相关单元／类型／构建通过，真实调用等待本轮隔离资源授权，见[例程调用](development/routine-invocation-20261028.md)，不据此扩大全可视化执行验收 |
| O03 | 结构 SQL 预览 | 已验 | 预览后执行，隐式提交及失败说明 |
| F01 | CSV/JSON/SQL 文件任务 | 部分 | MySQL／MariaDB 现有 InnoDB 表支持 2 至 16 个同结构文件共用映射及冲突策略，逐份预检后在同一个事务内新增或按可靠键处理。PostgreSQL 现有表支持同批追加及匹配键处理，包含原生 CSV 和 tabrelio CSV。SQLite 现有普通表支持批次共用类型映射及冲突策略，逐份核验后整批写入。[多文件导入](development/multi-file-import-20261107.md) · CSV 可指定字段名和首末数据记录，PostgreSQL 原生 COPY 与 tabrelio CSV 均可使用。[CSV 记录范围](development/csv-import-row-range-20261107.md) · 常规映射、显式可靠匹配键冲突策略、编码、进度、取消、错误与恢复已验；0.7 及更早含结构 SQL 对部分 Maria 表达式默认及旧版二进制文字默认存在已证保真缺口。0.8 已公开保护拒绝不可靠结构并保原文件，纯数据和视图路径分别验证。PostgreSQL 支持 CSV／JSON 新表导入和现有表追加，并支持使用可靠匹配键处理现有表冲突。[PostgreSQL 按键导入](development/postgres-import-conflict-20261107.md) · [PostgreSQL CSV／JSON 新表](development/postgres-csv-json-new-table-20261107.md) · [PostgreSQL 现有表 JSON](development/postgres-table-json-import-20261107.md) 四种数据库的文件导入支持按同名、按位置批量映射与清空，映射变动后按各入口复核。[批量字段映射](development/import-mapping-shortcuts-20261107.md) PostgreSQL 现有表可为 CSV、JSON、TXT、XML 和 XLSX 保存并套用读取与映射配置。[PostgreSQL 导入配置](development/postgres-import-presets-20261107.md) SQLite 现有表的命名配置同时保存显式转换类型，应用后需重新检查及整文件预检。[SQLite 导入配置](development/sqlite-import-presets-20261107.md) MySQL、MariaDB 支持先应用文本导入配置，兼容文件选定后直接恢复映射。[先应用导入配置](development/import-preset-before-file-20261107.md) JSON 配置可保存完整源字段，套用时重新扫描以识别样本之后的结构变化。[JSON 完整字段核验](development/json-import-complete-columns-20261107.md) PostgreSQL 现有表支持原生 UTF-8 CSV 和 tabrelio 多编码 CSV，配置区分两种读取约定。[PostgreSQL CSV 多编码](development/postgres-csv-encoding-20261107.md) 其它格式和驱动仍有缺项。 |
| W01 | 快捷键/主题/标签/退出 | 已验 | 各平台，原生确认及保存失败保护 |
| W02 | 收藏/虚拟分组/专注/对象 URI | 部分 | 0.17开发中已接入收藏/虚拟分组/专注/对象URI、连接辨识及最新导航意图，前期依据见[首批集成](../tests/integration/acceptance-parallel-integration-20261016.md)。第四批新查询接管迟到表/定义/错误已通过6个受控回包App用例及1个MySQL8.4真实双连接用例；明确会话回填落盘后保留旧标签完整快照断言，见[第四批验收](../tests/integration/acceptance-parallel-fourth-20261016.md)。本轮系统URI接入单实例、受限IPC和安装配置；274项定向、构建、正式事件/真实副实例离线整例及Windows实际同版升级/卸载通过。380提交完整CI四个主要job通过，18745单元通过/10跳过，三平台源码及安装legacy各82通过/375跳过；新增WIN11-TEST实库例在MySQL8.4.11正式Main事件打开真实只读系统表通过。原失败与未验范围见[系统入口验收](../tests/integration/acceptance-external-object-uris-20261027.md)。OS冷热/Shell、macOS协议行为、其它实库组合及公开发行仍未完成 |
| W03 | 全库搜索 | 部分 | 0.17开发中已有结构名称、定义正文、分页数据搜索、权限降级、首批只读记录定位及本地查询全文/概要浏览。当前2210单元、Windows源码/真实NSIS各39项通过，新增最小原生窗口正常点击和错误明细可见性修复，冻结归档一致、六实例及本机资源核零，见[分页及布局验收](../tests/integration/acceptance-query-pages-20261015.md)。本地正则/光标见[本地全文验收](../tests/integration/acceptance-w03-saved-query-search-20261015.md)；旧定义六实例66/名称54及导航276见[定义](../tests/integration/acceptance-w03-definition-search-20261015.md)和[导航](../tests/integration/acceptance-w03-record-navigation-20261015.md)，身份仍限明示Linux/ASCII/非分区InnoDB及目录权限。0.18本地保存查询正文增加最多200处高亮/前后导航和Unicode零宽，绑定摘要/连接修订/实际模型，CRLF不能无损定位时整组明确降级；Windows新4项及原5项离线搜索9通过/1原实库条件跳过，400ms保存观测原失败及窄修保留，见[本批实证](../tests/integration/acceptance-o01-auto-w03-root-20261016.md)。其它对象/权限、可编辑导航、定义内行列与多处高亮、执行历史分页、SSH、完整桌面及本批macOS私网/公开发行继续，见[搜索计划](plans/database-search.md)。PostgreSQL 已支持[跨数据库结构名称搜索](development/postgres-structure-search-20261107.md)和命中详情定位，并支持表、视图和例程的[定义正文搜索](development/postgres-definition-search-20261107.md)。已支持[跨库数据搜索和命中记录只读定位](development/postgres-data-search-20261107.md)，普通表支持[从命中记录编辑原行](development/postgres-search-record-edit-20261107.md)。MySQL 和 MariaDB 支持[从具备完整原行证据的命中进入单行编辑](development/mysql-search-record-edit-20261107.md)，并支持[定义正文服务器正则的非空命中定位](development/mysql-definition-navigation-20261107.md)，完整平台验收待做。 SQLite 已支持[main 目录名称与定义正文搜索](development/sqlite-structure-search-20261107.md)。SQLite 也已支持[main 表数据搜索和只读记录定位](development/sqlite-data-search-20261107.md)。 SQLite 读写连接支持[从命中记录进入单行编辑、预览和提交](development/sqlite-search-record-edit-20261107.md)。 PostgreSQL 与 SQLite 支持[定义正文正则的非空命中定位](development/postgres-sqlite-definition-navigation-20261107.md)。 |

0.17后续Q03执行历史已接入独立概要分页、来源/执行结果/完整SQL或错误筛选、按摘要打开和明确替代连接；完整2226单元通过，Windows源码43个不同用例分两轮覆盖且保留原失败，新历史实际安装及macOS仍待统一验收，见[历史验收](../tests/integration/acceptance-history-pages-20261015.md)。保存查询关联编辑/另存、其它历史工作流与全目标继续。

## P1：常用扩展、迁移与运维

| 编号 | 工作包 | 状态 | 验收要求 |
| --- | --- | --- | --- |
| R01 | PostgreSQL | 部分 | [查询工作区](development/postgres-workspace-20261105.md)、[表页与记录事务](development/postgres-table-20261105.md)、[关系结构查看](development/postgres-structure-20261105.md)、[图形化建表](development/postgres-create-table-20261105.md)和[查询补全](development/postgres-completion-20261105.md)覆盖连接、查询、表记录、结构查看、建表和基础目录补全。[跨页记录草稿](development/postgres-table-multipage-20261106.md)支持翻页继续编辑并按原记录版本提交整批事务。[单元格就地编辑](development/postgres-inline-cell-edit-20261106.md)支持鼠标、键盘、文本／NULL／DEFAULT，并将同一行的字段合并到整批预览。[网格粘贴](development/postgres-grid-paste-20261106.md)支持从当前格矩形覆盖及单独粘贴新增，暂存后整批预览。[表页查找与替换](development/postgres-table-find-replace-20261106.md)接入当前可见列、数据及字段定位、单处与整批文字替换。[记录表单视图](development/postgres-record-form-view-20261106.md)支持逐条跨页、字段导航、完整原值和本行暂存。[外键选值](development/postgres-reference-picker-20261106.md)接入可写表单、候选分页搜索和复合键整组填入。[表页分页](development/postgres-table-pagination-20261106.md)支持精确匹配计数、直接跳页和同一快照末页。表页的[高级筛选](development/postgres-table-filters-20261106.md)支持类型比较、区间、集合和条件分组，并应用于翻页和全量导出。[按单元格值筛选](development/postgres-table-cell-filter-20261106.md)通过右键或键盘带入等值和排除条件，审阅后应用到服务器分页。「[多列排序](development/postgres-table-sort-20261106.md)」可独立设置各列的优先级、升降序和 NULL 位置。应用后保留筛选并从首页读取，整表导出沿用同一顺序。「[命名方案](development/postgres-table-presets-20261106.md)」可在同一表或视图重新应用已保存的筛选和排序。「[列布局](development/postgres-table-layout-20261106.md)」可保存显示、顺序、列宽、冻结和行高。[命名方案可选包含当前列布局](development/postgres-table-preset-layout-20261106.md)，应用成功时一并恢复筛选、排序和显示。在 PostgreSQL [对象树中展开表或视图即可打开命名方案](development/postgres-preset-tree-20261106.md)，方案使用独立表页。[查询作用域](development/postgres-completion-scope-20261105.md)扩展 CTE、派生表与常见子查询字段补全。[查询会话补全](development/postgres-completion-session-20261105.md)接入空闲原会话的角色、搜索路径和临时表。[函数与过程补全](development/postgres-routine-completion-20261106.md)提供重载参数、返回类型、调用括号和 `CALL` 候选。[调用参数提示](development/postgres-signature-help-20261106.md)按位置或命名参数高亮当前实参。[函数和过程目录](development/postgres-routine-browser-20261106.md)支持按重载浏览、读取 DDL 和打开原数据库草稿。[图形化新建例程](development/postgres-create-routine-20261106.md)接入函数、过程、参数类型、SQL 预览和事务回读。[例程重命名和受限删除](development/postgres-manage-routine-20261106.md)按完整输入签名执行并复核对象身份，保留其他重载。[已有例程正文编辑](development/postgres-edit-routine-20261106.md)支持 SQL 和 PL/pgSQL 字符串正文预填、预览、按重载更新和依赖复核。[例程属性编辑](development/postgres-routine-properties-20261106.md)支持执行身份、注释、易变性、并行级别、NULL 策略和成本及行数估算。[例程调用草稿](development/postgres-routine-invocation-20261106.md)按选中重载生成类型明确的 SELECT 或 CALL，通过查询窗口原生绑定值并回读结果。[估算执行计划](development/postgres-explain-20261105.md)支持当前语句及选区、可视化树、原始 JSON 和位置参数通用计划。[实际执行分析](development/postgres-analyze-20261105.md)接入单条原语句确认、实际指标树、取消和执行历史。[计划快照与比较](development/postgres-plan-snapshot-20261105.md)支持估算及实测计划的本地保存、离线查看与同类 JSON 按路径比较。[已有表字段编辑](development/postgres-column-edit-20261105.md)接入新增与重命名、结构防漂移和整批提交。[已有字段属性与删除](development/postgres-column-alter-20261105.md)补充内置类型、默认值、空值约束、注释和受依赖保护的删除。[已有表索引编辑](development/postgres-index-edit-20261105.md)支持六种内置方法的列索引、重命名、受限删除和事务回读。[主键与唯一约束编辑](development/postgres-key-edit-20261105.md)支持有序键列、检查时机、唯一 NULL 策略、改名和受保护的删除。[外键编辑](development/postgres-foreign-edit-20261105.md)支持跨 schema 和自引用映射、引用动作、NOT VALID 与单独验证。[CHECK 约束编辑](development/postgres-check-edit-20261105.md)支持创建、保留注释的表达式替换、改名、验证及删除。[表页全量导出](development/postgres-table-export-20261105.md)支持按筛选及排序流式输出 CSV、JSON、XLSX。[SQL 数据脚本](development/postgres-sql-export-20261105.md)接入表页筛选和列投影，实库回放核对数据及整批失败回滚。[原生 COPY CSV 导出](development/postgres-copy-export-20261105.md)接入表页筛选、排序和列投影，按原生字节流落盘并经 COPY FROM 往返核对。[表页 CSV 导入](development/postgres-copy-import-20261105.md)接入表头和手动列映射、原生 COPY FROM 事务追加及文件和结构复核。[CSV 样本和无表头模式](development/postgres-copy-preview-20261105.md)支持只读样本、按位置映射及首条数据写入。[查询结果导出](development/postgres-query-result-export-20261105.md)接入当前结果集的已返回或勾选行及 CSV、JSON、Excel 文件。[查询结果排序](development/postgres-query-result-sort-20261105.md)支持原值比较、多列优先级、NULL 位置和按当前显示顺序导出。[查询结果筛选](development/postgres-query-result-filter-20261105.md)支持精确比较、条件分组、不同值及与排序和导出联动。[查询结果快捷筛选](development/postgres-query-shortcut-filter-20261105.md)接入单元格等值、排除以及勾选候选值草稿。[查询结果列管理](development/postgres-query-result-columns-20261105.md)接入显隐、重排、冻结和网格尺寸，复制及导出沿用当前列投影。[查询结果行详情](development/postgres-query-row-details-20261105.md)接入完整字段、记录树及只读 JSON，按当前筛选和排序翻行。[查询结果列统计](development/postgres-query-result-statistics-20261105.md)接入精确数值摘要、勾选范围、分布和原值回填筛选。[查询结果整理历史](development/postgres-query-result-history-20261105.md)接入筛选排序整体撤销、重做和网格快捷键。[查询结果整理方案](development/postgres-query-result-presets-20261105.md)接入按连接保存、预览、管理与显式应用的命名方案。[固定查询结果](development/postgres-query-result-pins-20261105.md)接入查询标签内的原结果快照、切换、SQL 查看和导出。[固定结果对比](development/postgres-query-result-comparison-20261105.md)接入精确匹配键、差异分类和两侧原值。[结果快照文件](development/postgres-query-result-snapshot-20261105.md)接入第三版快照、本机保存和离线重开固定结果。[图形化创建视图](development/postgres-create-view-20261105.md)接入目标 schema、定义和注释编辑、SQL 预览、事务创建及记录页。[编辑视图定义](development/postgres-view-edit-20261105.md)预填服务器定义，保留原关系及选项，确认后刷新结构和已打开的记录页。[重命名和受限删除普通视图](development/postgres-view-manage-20261105.md)接入 SQL 预览、原身份复核、依赖保护与记录页更新。[物化视图刷新](development/postgres-materialized-refresh-20261105.md)接入填充状态、普通与并发刷新、确认清除和记录页联动。[新建物化视图](development/postgres-materialized-create-20261105.md)接入定义、注释、两种填充方式、SQL 预览及真实目录回读。[物化视图索引](development/postgres-materialized-index-20261105.md)接入创建、改名和受限删除，提交后重新判定并发刷新资格。[物化视图管理](development/postgres-materialized-manage-20261105.md)接入同 schema 改名、依赖保护下的删除、索引和填充状态复核。[序列浏览和创建](development/postgres-sequences-20261105.md)接入对象树、目录详情、标识列归属、64 位精确参数和图形化创建。[序列管理](development/postgres-sequence-manage-20261105.md)支持参数编辑、事务内重启、重命名和受限删除。[序列归属管理](development/postgres-sequence-ownership-20261106.md)支持搜索并绑定所属字段、解除绑定及转移所有者角色。[对象依赖](development/postgres-object-dependencies-20261106.md)接入表、视图及序列的双向直接依赖和序列删除窗口。[例程依赖](development/postgres-routine-dependencies-20261106.md)按重载显示函数与过程的双向直接依赖，并接入删除窗口。[例程所有者转移](development/postgres-routine-owner-20261106.md)接入可用角色搜索、重载转移、授权回读和目录刷新。已验 PostgreSQL 18 实库及 Mac 源码窗口，连接另验独立 SSH／TLS 回环。继续验收 Windows、安装包、客户端证书及 SSH／TLS 联用，并推进结构编辑、类型、聚合定义及例程参数、更多配置和 SQL 标准正文编辑、其他导入及 COPY 格式。 |
| R02 | SQLite | 部分 | 开发源码已接入[原连接与查询工作区](development/sqlite-workspace-20261031.md)、[新建数据库文件](development/sqlite-create-20261101.md)、[可视化新建表](development/sqlite-table-create-20261101.md)、[已有普通表索引管理](development/sqlite-indexes-20261101.md)、[原生字段管理](development/sqlite-columns-20261101.md)、[CSV／JSON 整文件导入](development/sqlite-table-import-20261101.md)及[导入为新表](development/sqlite-import-new-table-20261101.md)，另有[当前语句](development/sqlite-current-statement-20261101.md)、[类型参数](development/sqlite-parameters-20261101.md)、[执行计划](development/sqlite-explain-20261101.md)、分页／typed 筛选和多列排序、[完整四格式导出](development/sqlite-table-export-20261031.md)、[表格增删改](development/sqlite-table-edit-20261101.md)、[复制与粘贴新增草稿](development/sqlite-table-clipboard-20261101.md)、[当前位置矩形覆盖](development/sqlite-table-range-paste-20261101.md)、[当前可写页查找替换](development/sqlite-table-find-20261101.md)及[SQL 结构数据导出](development/sqlite-schema-export-20261101.md)。默认只读、main 元数据与原会话事务保持；复制／连接导入仍需重新选择文件。已接原生字段新增／重命名／删除及受实际版本支持的可空性；已有字段另支持[类型／默认值修改](development/sqlite-table-rebuild-20261101.md)，完整预览后独立重建并逐值核对；另有[实际列重排](development/sqlite-table-reorder-20261101.md)，含独立位置依赖确认；已有主外键编辑见[主键](development/sqlite-primary-key-ui-20261102.md)和[外键](development/sqlite-foreign-keys-ui-20261102.md)，UNIQUE 已接[编辑区](development/sqlite-unique-ui-20261102.md)，CHECK 及其它导入格式／模式继续开发；各增量按实际平台独立验收，原失败不追认，不增加完整工作包或发行计数 本轮补入[已有 CHECK 编辑](development/sqlite-check-ui-20261102.md)，窗口与回滚证据独立记录，Mac／安装及其它缺项仍待验，状态保持部分。 另增[显式 NOT NULL 编辑](development/sqlite-not-null-20261102.md)，主键隐含规则与原值保护保持；本轮 Windows 十二模式通过，Mac／安装另验。 |
| M01 | 同类/跨类型传输 | 部分 | [PostgreSQL 数据传输](development/postgres-table-transfer-20261202.md)支持跨数据库或跨已保存连接新建仅结构或结构和数据的普通表，也可向已有表追加、按主键或非空业务唯一键合并、仅更新已有行或仅补入缺失行。新建模式复核结构与写入，支持独立序列、自引用外键和目标同限定名父表。可替换整表或满足目标条件的记录，预览删除与写入量，执行时复核所选范围的行版本。可按条件选取来源记录、手工配对异名字段，提交前核对实际写入的原值。可保存和复用含两端、写入方式、映射和筛选的本机传输方案，载入后重新预览。批量传输按已有目标表的外键安排写入和反向删除顺序。MySQL／MariaDB「数据传输」支持同系列两端选择、多张 InnoDB 表和仅结构或结构及数据。[跨版本建表并传输数据](development/mysql-data-transfer-catalogue-cancel-20261128.md#跨版本建表并传输数据)会核对目标编码及父键，保留建表和数据两阶段回读。[跨版本写入现有表](development/mysql-data-transfer-catalogue-cancel-20261128.md#跨版本写入现有表)支持已验证的 MySQL 8.0 与 8.4 及 MariaDB 10.11 与 11.4 双向写入。[MySQL 与 MariaDB 互传](development/mysql-data-transfer-catalogue-cancel-20261128.md#mysql-与-mariadb-之间写入现有表)支持兼容字段写入已有表，也可[创建缺失的普通表并写入数据](development/mysql-data-transfer-catalogue-cancel-20261128.md#mysql-与-mariadb-之间建表并传输数据)。全批预检、同名拦截、建表回读、数据事务及逐表回执已接入。[流式传输](development/mysql-data-transfer-catalogue-cancel-20261128.md#批量传输数据)逐行读取、分块加密暂存，单批最多 10 万行和 256 MiB 编码数据。[源记录筛选](development/mysql-data-transfer-catalogue-cancel-20261128.md#按条件传输源表记录)支持每表独立条件、实际行数预览及执行前记录复核，适用于新建、追加和整表替换的数据模式。[传输方案](development/mysql-data-transfer-catalogue-cancel-20261128.md#保存和载入传输方案)可保存两端和选表，载入时复核连接及目录并重新预览。[向现有表追加数据](development/mysql-data-transfer-catalogue-cancel-20261128.md#向现有表追加数据)在事务中核对原值与源记录后提交，键冲突整批回滚。[按主键合并](development/mysql-data-transfer-catalogue-cancel-20261128.md#按主键合并到现有表)预览匹配及新增行数，更新映射字段并保留目标独有记录。[按主键更新或补入](development/mysql-data-transfer-catalogue-cancel-20261128.md#按主键更新已有记录与补入缺失记录)可只更新已有记录或只补齐缺失记录，预览显示跳过行数。[使用业务唯一键匹配](development/mysql-data-transfer-catalogue-cancel-20261128.md#使用业务唯一键匹配)支持两端主键不同的表，更新时保留目标主键。[替换现有表数据](development/mysql-data-transfer-catalogue-cancel-20261128.md#替换现有表数据)逐表预览删除和写入量、复核两端内容并在同一事务提交，批次外入向外键会阻止执行。[按条件替换目标记录](development/mysql-data-transfer-catalogue-cancel-20261128.md#按条件替换目标记录)可逐表限定删除范围，并在提交前确认写入数据及保留记录的外键。[现有表字段映射](development/mysql-data-transfer-catalogue-cancel-20261128.md#映射字段到现有表)支持按同名字段匹配、手动指定改名和跳过，以及按目标表默认规则处理多出的字段。[目标表名映射](development/mysql-data-transfer-catalogue-cancel-20261128.md#映射目标表名)支持跨库或同库不同名配对，创建时批内引用随目标表名迁移。[含外键的父子表](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输含外键的表)可按依赖顺序建表和写入，也能使用目标库中已有的兼容父表，批内外键引用指向目标库。[跨库父表映射](development/mysql-data-transfer-catalogue-cancel-20261128.md#配对跨库外键父表)可指定目标实例的已有父库和父表，执行前复核限定的父键及物理身份。[循环引用迁移](development/mysql-data-transfer-catalogue-cancel-20261128.md#迁移循环引用及数据)在建表后补齐约束，循环数据写入后核对本批全部外键再提交。原有单表复制覆盖 [MySQL 同连接跨库](development/mysql-cross-database-table-copy-20261106.md)、[MariaDB](development/mariadb-table-copy-20261106.md)、[PostgreSQL 同库跨 schema](development/postgres-table-copy-20261106.md)及 [SQLite 跨文件](development/sqlite-cross-file-table-copy-20261106.md)。[BIT 和 JSON](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输-bit-和-json-字段)支持创建、追加及替换时保留 BIT64 和可通过文本保真的 JSON 值。[FLOAT 和 DOUBLE](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输-float-和-double-字段)使用二进制协议精确保留原浮点值，并在替换时校验预览后变化。[生成列](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输生成列)保留生成表达式及索引，目标按定义生成，参与映射的结果提交前回读核对。[CHECK 约束](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输-check-约束)随表迁移并回读表达式及启用状态，写入违反目标约束时整批回滚。[自增计数](development/mysql-data-transfer-catalogue-cancel-20261128.md#保留自增计数)随新表迁移并按精确十进制回读。[InnoDB 行格式](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输-innodb-行格式)保留实际格式及压缩块，建表前核对目标较小页大小的索引容量。[视图传输](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输视图)按依赖顺序创建，可随表一同迁移并应用目标对象名映射。同系列跨主次版本及 MySQL／MariaDB 之间的迁移复核目标编译输出，跨系列时可映射视图连接和正文的排序规则。[跨库视图依赖](development/mysql-data-transfer-catalogue-cancel-20261128.md#配对跨库视图依赖)可配对到目标实例已有的表或视图，确认后再次核对类型和列目录。[触发器迁移](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输触发器)支持受控正文、原执行顺序及表名映射，批次外依赖可配对到[目标已有的库和表](development/mysql-data-transfer-catalogue-cancel-20261128.md#配对批次外触发器依赖)，历史数据提交后安装。同系列跨版本和 MySQL／MariaDB 之间迁移时复核保存的 SQL 模式及正文预编译，跨系列时支持映射保存的连接、库及显式排序规则。跨系列建表支持选择同字符集的目标排序规则，复核已有父表和唯一键冲突回滚。更多跨系列对象类型、其它引擎间传输及多库联合建表待做。 |
| M02 | 结构比较同步 | 部分 | [PostgreSQL 结构比较与同步](development/postgres-structure-compare-20261202.md)支持同库、跨库和跨连接逐项比较，也可按两端目录批量配对最多 32 对表。支持逐表选择差异后集中预览并在同一目标事务同步，先建立支持唯一键再建立同批外键。外键可按配对引用跨 schema 或异名目标父表，按配对复比。来源目录独有表可直接补建结构或筛选后的数据，沿用父表配对，成功后返回原清单。现有普通目标表可同步所选增列、可空性、默认值、备注、无损文本缩容、精确数值类型转换、外键等约束和索引。可修改存储和虚拟生成列公式，核对依赖及计算结果，也可保留现有值转为普通字段。可预览并删除目标表多余字段，须一并选择本表依赖差异，预览会列出所属序列并拦截范围外依赖。执行锁内核对、事务回读和取消。MySQL／MariaDB 支持从两侧目录选取数据库及 InnoDB 普通表，按同名或手动配对批量比较，逐表进入预览。[同系列跨主次版本同步](development/schema-compare-connected-preview.md#同系列跨主次版本同步现有表)支持 MySQL 8.0／8.4 及 MariaDB 10.11／11.4 双向应用已有表的兼容差异。[结构比较方案](development/schema-compare-connected-preview.md#保存和载入结构比较方案)可保存两侧范围和有序配对，载入前核对目录，并支持整批换向。目录差异可查看一侧缺失及名称冲突，为待补建对象设置目标名并随方案保存，成功后自动记录比较配对。可补建选中的表及[视图](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输视图)。补建表时可选装配其[触发器](development/mysql-data-transfer-catalogue-cancel-20261128.md#传输触发器)。[已有视图同步](development/schema-compare-connected-preview.md#比较与同步已有视图)可跨同系列主次版本或 MySQL／MariaDB 比较同名或异名配对的视图并原地更新，编译后核对输出，保留目标定义者及已有输出列，也可配对库外依赖。可预览并应用受支持的新增字段、默认值或注释修改、新增索引、已核验名称的出向外键新增及明确选中的出向外键删除。[字段可空性同步](development/schema-compare-connected-preview.md#同步字段可空性)可以双向修改普通字段，改为 NOT NULL 前核对目标存量记录。[字段扩容](development/schema-compare-connected-preview.md#同步字段扩容)支持加宽变长文本和二进制、扩大同符号整数及 DECIMAL 容量，执行前复核受影响索引的键长度。[字段缩容](development/schema-compare-connected-preview.md#同步字段缩容)支持变长文本、二进制、同符号整数及 DECIMAL，在目标表锁内核对长度、数值范围与精度。[精确数值类型同步](development/schema-compare-connected-preview.md#同步精确数值类型)支持更改符号属性及在整数和 DECIMAL 间无损转换。[ENUM／SET 候选值](development/schema-compare-connected-preview.md#同步枚举与集合候选值)支持新增、移除和调整顺序，锁内检查已用成员并保留存量业务值。[字段字符集与排序规则同步](development/schema-compare-connected-preview.md#同步字段字符集与排序规则)支持普通文本列跨字符集转换，表锁内检查存量值往返与容量，并复核最终索引。[字段顺序同步](development/schema-compare-connected-preview.md#同步字段顺序)支持 MySQL／MariaDB 双向同步，可预览移动与新增所选字段后的完整序列，并按目标定义回读。[生成列同步](development/schema-compare-connected-preview.md#同步生成列)可补建虚拟列和存储列、同步已有公式并重新计算目标数据，支持一并选择依赖字段和索引。[删除目标多余字段](development/schema-compare-connected-preview.md#删除目标多余字段)支持 MySQL／MariaDB 双向同步，可合并所选索引及约束变更，并在锁表后核对跨库外键和触发器。[二级索引重建和移除](development/schema-compare-connected-preview.md#重建和移除二级索引)支持同名普通或唯一 BTREE 定义变化，并核对最终索引对外键和自增字段的支持。[主键同步](development/schema-compare-connected-preview.md#同步主键)支持已有表新增、更换和移除主键，核对目标非空字段及键依赖。[表备注同步](development/schema-compare-connected-preview.md#同步表备注)可选中修改或清空，并可与所选结构差异合并。[表默认字符集与排序规则](development/schema-compare-connected-preview.md#同步表默认字符集与排序规则)可独立同步或与受支持的字段、备注一起提交，保留未选字段的编码。[InnoDB 行格式同步](development/schema-compare-connected-preview.md#同步-innodb-行格式)按实际格式和压缩块比较，基于最终索引校验目标容量。[表级 CHECK 同步](development/schema-compare-connected-preview.md#同步表级-check)支持按名称新增、替换或删除，MySQL 也可单独同步生效状态。MySQL 8.4 和 MariaDB 11.4 可在同一条 ALTER 中执行不同名称的外键增删。[同名外键同步](development/schema-compare-connected-preview.md#同步同名外键)在开启检查时验证存量记录，按两条原子 ALTER 切换约束并恢复原名。同一目标库可暂存 2 至 8 张现有表的单表预览，按父键依赖排序，确认后逐表执行并回读，遇未确认结果停止并保留逐表回执。[MySQL 与 MariaDB 同步已有表](development/schema-compare-connected-preview.md#mysql-与-mariadb-同步现有表)可跨系列比较兼容定义并同步缺列、普通或唯一二级索引、已有字段的类型、可空性和默认值、命名表级 CHECK、兼容的虚拟和存储生成列、表默认编码、已有文本列编码、InnoDB 行格式及压缩块，以及字段或表备注。锁内验证缩容、精确数值转换和候选成员变化，可新增、更换或移除主键，并可随字段变更重建已选二级索引。支持新增、移除及替换出向外键，按两端选择映射库内父表和自引用。字段复杂差异、整库其它对象与依赖编排待做。[SQLite 结构同步](development/sqlite-indexes-20261101.md#沿用异名底表配对)支持单视图和批量视图按异名底表配对同步，可从多表比较沿用已配好的底表名称。[SQLite 字段顺序同步](development/sqlite-indexes-20261101.md#同步字段顺序)可在单表及批量比较中按来源顺序排列共有字段和已选新增字段。[SQLite 普通字段排序规则](development/sqlite-indexes-20261101.md#同步普通字段排序规则)可同步已有非主键字段的 BINARY、NOCASE 和 RTRIM，并在写事务中核对唯一性和外键。[SQLite 异名字段配对](development/sqlite-indexes-20261101.md#配对异名字段并重命名)可在单表或多表比较中按来源字段名重命名目标已有字段，保留存量记录和原字段属性，并在同一目标事务内核对跨表外键。异名字段配对可以随结构比较方案保存，载入时重新核对两端字段。 |
| M03 | 数据比较同步 | 部分 | [SQLite 同文件及跨文件表数据比较](development/sqlite-data-compare-20261106.md)支持按主键、两侧筛选、差异分页和逐列对照。[SQLite 按所选差异同步](development/sqlite-data-sync-20261107.md)支持右侧增删改、整批冲突回滚和大表的筛选同步。在原快照内分批核对两侧任一方命中的键。[PostgreSQL 表数据比较](development/postgres-data-compare-20261107.md)支持同库快照、跨库及跨连接比较。[PostgreSQL 按所选差异同步](development/postgres-data-sync-20261107.md)支持右侧增删改、原行版本校验和整批事务，大表筛选同步在原快照中按键分批核对两侧记录。[MySQL／MariaDB 表数据比较](development/mysql-data-compare-20261107.md)支持同连接快照和跨连接核对。[MySQL／MariaDB 按所选差异同步](development/mysql-data-sync-20261107.md)支持右侧增删改、锁内原值校验和整批事务，可在原快照中分批核对任一侧命中的键并同步大表筛选差异。[比较方案和左右互换](development/data-compare-profiles-20261108.md)覆盖 SQLite、PostgreSQL 和 MySQL／MariaDB。[多表映射和逐对只读比较](development/data-compare-batch-20261108.md)支持同名建议、手工映射、逐表筛选、批次取消及带筛选的单对回查。筛选同步预览会核对两侧同键记录，超出预算时停止生成。[多表方案与换向](development/data-compare-batch-profiles-20261108.md)支持复用表对筛选、目录校验和整批换向。[自定义键与字段映射](development/data-compare-column-mapping-20261108.md)支持单表只读比较和方案复用。[批次级键与字段映射](development/data-compare-batch-column-mapping-20261108.md)支持逐对配置、方案持久化及单表回查。[SQLite 多表事务同步](development/sqlite-multi-table-sync-20261108.md)支持单一右侧文件、默认主键、精确操作预览和整批回滚。[PostgreSQL 多表事务同步](development/postgres-multi-table-sync-20261108.md)支持单一右侧数据库、固定锁序与整批事务。[MySQL／MariaDB 多表事务同步](development/mysql-multi-table-sync-20261108.md)支持单一右侧库、InnoDB 与跨引擎双向同步。[SQLite 自定义键与字段映射同步](development/sqlite-mapped-data-sync-20261108.md)支持无显式主键、单表按差异同步及混合规则的多表事务。[PostgreSQL 自定义键与字段映射同步](development/postgres-mapped-data-sync-20261108.md)支持无主键普通表、原行版本与锁内业务键复核。[MySQL／MariaDB 自定义键与字段映射同步](development/mysql-mapped-data-sync-20261108.md)支持无主键 InnoDB 目标、跨引擎双向写入和锁内业务键校验。[多表同步预览逐表与逐行选择](development/data-compare-batch-row-selection-20261108.md)覆盖四种引擎、左右原值和实选目标确认。[多表同步大批差异分页预览](development/data-compare-batch-large-preview-20261108.md)分离候选与写入预算并支持跨页选择。[预览筛选](development/data-compare-batch-preview-filters-20261108.md)支持按表、操作和记录键查找，并保留隐藏的选择。[核对已选差异](development/data-compare-batch-selection-review-20261108.md)按目标表统计增删改，并可分页检查全部已选记录及字段原值。其它驱动待做。 |
| M04 | 跨库记录复制 | 部分 | PostgreSQL 可从[表页](development/postgres-record-transfer-20261106.md)或[当前查询结果](development/postgres-query-record-transfer-20261106.md)暂存勾选行，映射到另一张 PostgreSQL 表的新增草稿。MySQL／MariaDB 表页和查询结果可到 PostgreSQL、SQLite 或网络表目标。SQLite 普通表页及[查询结果](development/sqlite-postgres-record-transfer-20261106.md)可到 PostgreSQL、MySQL 或 MariaDB，也可到 SQLite 目标表并按逐格存储类保真。另支持 [PostgreSQL](development/postgres-sqlite-record-transfer-20261106.md)、[MySQL／MariaDB](development/mysql-sqlite-record-transfer-20261106.md) 和 [SQLite](development/sqlite-sqlite-record-transfer-20261106.md) 查询结果到 SQLite。[PostgreSQL、SQLite、MySQL／MariaDB 到 MySQL／MariaDB](development/query-network-record-transfer-20261106.md)支持暂存查询或表页快照到当前 InnoDB 表，预检并确认后整批追加。整表传输见 M01。 |
| B01 | 常用数据库备份恢复 | 部分 | [SQLite 整库备份与恢复](development/sqlite-database-backup-20261106.md)支持在线快照及恢复到新文件。PostgreSQL 支持[整表 SQL 备份与恢复](development/postgres-table-sql-backup-20261107.md)和[同库选定多表快照与跨库回放](development/postgres-multi-table-backup-20261107.md)，覆盖普通持久表及双向外键。MySQL 和 MariaDB 支持归档检查、原始 SQL 导出、[脚本对象核对](development/backup-archive-sql-inventory-20261107.md)及[只读恢复目标检查](development/backup-restore-target-audit-20261107.md)。PostgreSQL 支持[生成整库纯文本备份](development/postgres-database-backup-20261107.md)并[恢复到新库](development/postgres-restore-new-database-20261107.md)，也可备份 PGDMP 归档并[直接恢复到目标库](development/postgres-archive-direct-restore-20261107.md)。[恢复目标预检](development/postgres-restore-target-20261108.md)展示实际连接与对象样本，回放前拦截只读、同名冲突和身份变化。 [按 Schema 备份](development/postgres-schema-backup-20261108.md)支持多个 Schema 及结构／数据范围。[原生指定对象备份](development/postgres-native-object-backup-20261108.md)支持跨 Schema 的表及关系，输出 SQL 或自定义归档。[按归档条目恢复](development/postgres-archive-entries-20261108.md)可勾选所需的定义、数据及依赖，并按归档顺序回放。[MySQL／MariaDB 原生整库 SQL 转储恢复](development/mysql-sql-file-20261107.md)支持由脚本建库或回放到已有库。[MySQL／MariaDB 指定 InnoDB 表备份](development/mysql-selected-table-backup-20261108.md)支持按范围输出结构、数据或完整 SQL，并回放到所选目标库。[指定表 ZIP 归档](development/mysql-selected-table-archive-20261108.md)支持校验与恢复到所选现有库。[在已有库中恢复缺失表](development/mysql-archive-restore-missing-tables-20261108.md)会预检同名表类对象和触发器并在执行前复查。[MySQL／MariaDB 原生整库 SQL 备份](development/mysql-native-database-backup-20261107.md)可从直连或[SSH InnoDB 来源](development/mysql-ssh-database-backup-20261107.md)生成并回放整库 SQL。[MySQL／MariaDB 整库 ZIP 归档](development/mysql-zip-backup-20261107.md)支持生成、校验、导出 SQL，以及[直接恢复到同名空库或新库](development/mysql-zip-direct-restore-20261107.md)。[SSH 备份严格 TLS](development/mysql-backup-ssh-tls-identity-20261107.md)支持验证非回环数据库域名或 IP。Redis 整库备份恢复继续。 |
| B02 | 备份转 SQL/SQL 与 Redis 文件 | 部分 | [MySQL／MariaDB 归档检查与原始 SQL 导出](development/database-backup-archive-sql-20261106.md)和[脚本对象核对](development/backup-archive-sql-inventory-20261107.md)可离线使用。[PostgreSQL SQL 文件流式执行](development/postgres-sql-file-20261107.md)可在独立事务中回放单表或多表备份，并支持[带内联 COPY 的 pg_dump 纯文本备份](development/postgres-copy-script-restore-20261107.md)。[PostgreSQL 自定义归档](development/postgres-custom-archive-20261107.md)支持离线目录、完整及[按勾选条目导出 SQL](development/postgres-archive-entries-20261108.md)。[恢复文件离线检查](development/postgres-restore-file-inspection-20261108.md)覆盖纯 SQL 与按范围转换后的自定义归档。[MySQL／MariaDB SQL 文件流式执行](development/mysql-sql-file-20261107.md)覆盖原生转储及单独导出的 SQL。[MySQL／MariaDB SQL 离线检查](development/mysql-restore-file-inspection-20261108.md)可按参考引擎和版本核对显式库操作。Redis 命令及文件任务继续。 |
| S01 | 用户/角色/授权撤销 | 部分 | [PostgreSQL 角色与权限](development/postgres-role-browser-20261108.md)提供目录搜索、双向直接成员关系及数据库、schema、表的有效权限核对。PostgreSQL 16+ 支持[直接角色成员授权和 RESTRICT 撤销](development/postgres-role-browser-20261108.md#授予或撤销直接成员关系)，含授权者确认、角色身份复核及事务回执。[新建角色](development/postgres-role-browser-20261108.md#新建角色)支持 NOLOGIN、SCRAM 和外部认证角色。[当前登录密码轮换](development/postgres-role-browser-20261108.md#轮换当前登录密码)支持脱敏预览、SCRAM 提交和显式更新原连接配置。 [表和视图直接权限](development/postgres-role-browser-20261108.md#管理表和视图的直接权限)支持批量授予、撤销和转授选项，预览撤销对列权限的影响。 [数据库与 Schema](development/postgres-role-browser-20261108.md#管理数据库与-schema-的直接权限)支持直接授予、撤销和转授选项。 [列级权限](development/postgres-role-browser-20261108.md#查看与管理列权限)支持有效与直接权限分页，以及所选列批量变更。 [序列权限](development/postgres-role-browser-20261108.md#查看与管理序列权限)支持有效权限及直接授予、撤销和转授选项。 [例程执行权限](development/postgres-role-browser-20261108.md#查看与管理例程执行权限)按准确重载管理角色与 PUBLIC 的 EXECUTE。 [数据库和 Schema 的 PUBLIC 权限](development/postgres-role-browser-20261108.md#管理数据库和-schema-的-public-权限)支持默认 ACL、独立确认和管理连接保护。 [表、视图、列和序列的 PUBLIC 权限](development/postgres-role-browser-20261108.md#管理表视图列和序列的-public-权限)支持独立授权和表级撤销的列影响预览。 [现有角色属性编辑](development/postgres-role-browser-20261108.md#编辑现有角色属性)支持启停登录、连接上限、密码有效期和受权标志。 [角色重命名](development/postgres-role-browser-20261108.md#重命名角色)保留原 OID 并明确提示用户名和 MD5 密码影响。 [管理员重置角色密码](development/postgres-role-browser-20261108.md#管理员重置角色密码)支持 SCRAM、原角色复核和事务回执。 |
| S02 | 服务器/会话/命令监控 | 部分 | MySQL／MariaDB 支持概要、全局状态、有限会话快照和[取消查询及断开所选会话](development/mysql-monitor-session-actions-20261107.md)。[PostgreSQL](development/postgres-server-monitor-20261107.md)支持当前数据库统计、有限会话、等待事件、SQL 摘要和取消原读取，并提供[会话操作](development/postgres-monitor-session-actions-20261107.md)。命令级历史统计、Windows 原生和安装包验收待完成。 |
| F02 | Excel | 部分 | 0.17开发中已有XLSX有界读取、工作表/字段映射及流式导出；MySQL8.4实际1201行往返及六实例文件精度/真实警告批次回滚已验，后者174项包含XLSX/CSV/JSON，见[第二批验收](../tests/integration/acceptance-parallel-second-20261016.md)。MySQL、MariaDB、PostgreSQL 和 SQLite 的现有表与新表均可选择工作表、指定首末数据行或按无标题列位置导入，预览与提交复用所选范围并核验文件指纹。[XLSX 工作簿导入](development/xlsx-table-import-20261107.md) MySQL、MariaDB 和 PostgreSQL 的现有表入口可以复用 XLSX 行范围和字段映射配置，SQLite 配置同时记录转换类型。[Excel 导入配置](development/mysql-excel-import-presets-20261107.md) MySQL、MariaDB、PostgreSQL 和 SQLite 的现有表可批量选择 XLSX 文件，每本单独选工作表，共用范围、文本协议和一次提交。SQLite 另核全批动态类型映射。[多文件导入](development/multi-file-import-20261107.md) SQLite 主库对象列表可将多个表和视图从同一只读快照导出到同一本 XLSX，各对象单独成页。[SQLite 多表 Excel 导出](development/sqlite-workbook-export-20261108.md) PostgreSQL 支持同库跨 schema 的多表和视图，按完整限定名读同一可重复读快照。[PostgreSQL 多表 Excel 导出](development/postgres-workbook-export-20261108.md) MySQL 和 MariaDB 支持同库 InnoDB 表和视图分别写入一个工作簿的多张表，InnoDB 数据共用只读快照。[MySQL 和 MariaDB 多表 Excel 导出](development/mysql-workbook-export-20261108.md) 公式及其它工作簿类型、完整平台验收仍待做 |
| D09 | 数据概况/剖析 | 部分 | 已有全筛选计数／NULL／极值／聚合及不同值计数。[SQLite 字段概况](development/sqlite-statistics-20261103.md)保留实际存储类型与原精度极值，Windows 原窗口核验全部 640 行及筛选 100 行。另有[次数排序](development/table-value-frequency-20261103.md)和[物理表数值分布](development/table-histogram-20261103.md)，后者通过 322 项定向测试、六端点 2880 次只读语义验证及 Windows 源码组件验证。查询结果、固定快照及 SQLite／MySQL／MariaDB／PostgreSQL 表和视图支持日期分布。四种引擎的不同值窗口均提供类别次数、占比、剩余分组及筛选，表页均支持前 N 条匹配行抽样。待补实库界面、权限／取消故障和安装包的剩余验收。未发行 |

## P2：专业数据库与工作流

| 编号 | 工作包 | 状态 | 验收要求 |
| --- | --- | --- | --- |
| R03 | SQL Server | 待做 | schema、身份列、批次、程序与驱动矩阵 |
| R04 | Oracle | 待做 | 服务名/TNS、序列、包、类型、LOB 与精度 |
| R05 | MongoDB | 待做 | 集合、索引、BSON、树/JSON、查找与聚合 |
| R06 | Redis/Cluster/Sentinel | 待做 | 键、TTL、扫描、命令、重定向与取消 |
| O04 | 可视化查询/视图/查找/聚合构建 | 部分 | 已有单外键与手动两表 LEFT／RIGHT／INNER、外连接未匹配筛选、复合映射、选列、多列排序／上限、嵌套WHERE、GROUP BY及九种聚合；前期实库边界见[专项验收](../tests/integration/acceptance-table-foreign-key-join-20261028.md)。后续[嵌套HAVING](development/table-foreign-key-join-having-20261102.md)与六端点2130次严格查询另证；准确0d的[三平台十二组件例与arm64显示恢复](development/foreign-key-join-display-lease-20261103.md)已核。MySQL／MariaDB、PostgreSQL 和 SQLite 已有手动多表 JOIN、嵌套 ON 及本地设计，支持明细输出重排、列别名和行偏移。高级聚合、更多视图选项及跨平台安装包验收继续，未公开发行 |
| O05 | 重构/语义代码辅助 | 部分 | MySQL 已有[字段悬停](../tests/integration/acceptance-sql-field-hover-7f926c4-20261021.md)、[本文声明导航](development/mysql-definition-20261103.md)及[本文关系引用](development/local-references-20261103.md)，SQLite 已有[字段悬停](development/sqlite-field-hover-20261102.md)、[本文声明导航](development/sqlite-definition-20261102.md)及[本文关系引用](development/sqlite-local-references-20261103.md)；双方言另有[本文别名／CTE重命名](development/local-rename-20261103.md)。另有[对象结构读取](development/object-definition-20261103.md)和[本地语法检查](development/sql-syntax-check-20261103.md)，后者首批使用MySQL grammar；完整字段／变量引用、方言诊断、跨作用域／全局重命名和完整平台组合继续，不以单项能力代替完整代码辅助 |
| E01 | ER 关系查看 | 部分 | 已有[MySQL／MariaDB图](development/relationship-diagram-20261103.md)和[SQLite独立快照图](development/sqlite-relationships-20261103.md)，主外键、复合／自引用及未确认声明分明。准确c1的MySQL合成目录组件各两例、准确3215的SQLite真实Main／worker三平台各一例及原件已核。Windows／MySQL 8.4 已有[真实 Main 与实库原例](development/relationship-diagram-live-20261103.md)，含复合、自引用和跨库未读目标，准确资源核零；其它版本／限权、Mac 实库、完整模型和安装继续，不以单项图代替完整ER |
| A01 | 编排/本地计划任务 | 待做 | 跨连接依赖、失败策略、进度、重复运行控制 |
| A02 | 通知/导出附件 | 待做 | 用户配置后发送，秘密隔离及实际结果 |
| G01 | 数据生成 | 待做 | 约束、分布、参照完整性、预览及取消 |
| G02 | 数据脱敏 | 待做 | 一致性、关系、复制目标、预览与恢复边界 |
| G03 | 数据字典 | 待做 | 库/模型、注释、模板、PDF 输出和任务 |
| N01 | MongoDB 管道/结构分析 | 待做 | 编辑运行、抽样推断、索引和结构差异 |
| N02 | Redis Pub/Sub | 待做 | 专用连接、订阅、消息上限与退出释放 |

## P3：低频及高级范围

| 编号 | 工作包 | 状态 | 验收要求 |
| --- | --- | --- | --- |
| R07 | Snowflake | 待做 | 账号/仓库/角色、认证、元数据、查询及任务 |
| R08 | 兼容厂商 | 待做 | OceanBase/TiDB/Fujitsu/Dameng/KingbaseES/IvorySQL/Garnet/openGauss/GaussDB 逐项能力及证据 |
| R09 | 托管数据库 | 部分 | AWS/Azure/Google/Oracle/Atlas/Redis Cloud/阿里/腾讯/华为适用认证与限制；现仅普通 MySQL 协议 |
| C05 | HTTP 隧道 | 待做 | 自主协议、权限、TLS、超时及并发 |
| C06 | PAM/LDAP/Kerberos/Windows AD | 待做 | 分驱动平台验证，不可用组合明示 |
| F03 | TXT/XML | 部分 | TXT 分隔文本与固定宽度导入支持指定字段名记录和首末数据记录，配置可复用。[TXT 记录范围](development/txt-import-20261107.md) · XML 导出支持三种布局及流式写入。MySQL／MariaDB、SQLite、PostgreSQL 现有表支持扁平 XML 记录导入、自定义行标签及属性字段。MySQL／MariaDB、SQLite 与 PostgreSQL 支持从 XML 新建表，MySQL／MariaDB 支持现有表冲突处理。[MySQL／MariaDB 新表](development/network-xml-new-table-20261107.md) · [SQLite](development/sqlite-xml-import-20261107.md) · [PostgreSQL](development/postgres-xml-import-20261107.md) · [PostgreSQL 新表](development/postgres-xml-new-table-20261107.md) PostgreSQL 现有表支持 XML 按键处理。四种数据库均支持分隔及固定宽度 TXT 导入现有表、从 TXT 新建表。[TXT 文件导入](development/txt-import-20261107.md) 四种数据库的查询快照、完整查询和表数据支持可配置分隔文本导出。[TXT 数据导出](development/txt-data-export-20261107.md) 位置映射 XML 文档可按结果序号回读。[XML 文档导入](development/positional-xml-import-20261107.md) |
| F04 | ODBC/Access/DBF/Parquet | 待做 | 系统适用性、类型映射、文件往返 |
| B03 | MongoDump/Restore | 待做 | 工具版本、参数、任务、实际恢复及权限 |
| B04 | Oracle Data Pump | 待做 | 服务端目录/权限/版本、任务及恢复 |
| B05 | SQL Server 原生备份 | 待做 | 服务端路径、完整/差异/日志、版本与恢复 |
| O06 | PL/SQL、PL/pgSQL 调试 | 待做 | 断点/步进/局部值、权限及释放 |
| L01 | 概念/逻辑/物理/混合模型 | 待做 | 自主格式，关系/维度/Data Vault 方法、属性验证 |
| L02 | 图形及批量模型编辑 | 待做 | 关系、图形、字段、命名/词汇、布局、撤销 |
| L03 | 库/SQL 反向工程 | 待做 | 方言解析、对象选择、同步差异、解析失败提示 |
| L04 | 正向工程 | 待做 | 数据库/文件输出、同步预览、依赖与错误 |
| L05 | 模型比较/转换/输出 | 待做 | 工作区差异、驱动映射、PDF/图片及字典 |
| I01 | BI 数据源/计算字段 | 待做 | 实库、权限、刷新、缓存、指标与数据范围 |
| I02 | BI 图表 | 待做 | 20 多种图表逐种配置及真实数据验证 |
| I03 | BI 多页仪表板 | 待做 | 布局对齐、全局参数、交互、刷新及演示 |
| H01 | 项目/成员协作 | 待做 | 自主服务、身份权限、审计、冲突、离线 |
| H02 | 连接/查询/片段/分组/偏好同步 | 待做 | 同步范围、秘密、冲突、恢复 |
| H03 | BI/模型/管道工作区同步 | 待做 | 版本、访问控制、冲突、大小限制 |
| AI01 | 对话/模型提供方 | 待做 | 自有密钥、结构附件、模型比较、多对话及分支 |
| AI02 | 代码到编辑器/快捷动作 | 待做 | 先审阅再执行，自定义/固定动作、权限及错误 |
| AI03 | SQL 解释/优化/格式化/转换/修错 | 待做 | 上下文、驱动测试，禁止泄露秘密和自动执行 |
| AI04 | 表/模型设计、注释及填充 | 待做 | 先预览，生成变更走可靠提交路径 |
| P01 | Linux 客户端 | 待做 | 官方平台能力纳入后续；现 Windows/macOS 桌面 |
| P02 | 发行签名/公证 | 待做 | 合法证书及原生验证；现预览明确无发行签名 |

## 组合验收与结束条件

2026-10-16 五路并行集成检查点：D06 单处/正则、Q07 JSON 树、W02 收藏/虚拟分组/链接、F02 XLSX、M02 两表比较已接入独立统筹分支。最终2544单元通过，离线专项25通过/1私网跳过，200/MySQL8.4的14个实库界面用例分两轮完整覆盖；结构比较六实例24项及BIT64参数六实例12项通过，相关资源清零。定标浮点/导入警告专项、统一安装和新原生CI继续；Q03关联保存与D07二进制查看第二批切片在独立任务分支，不计作已公开能力。各工作包状态保持“部分”，详细已验组合、原失败及未验边界见[并行集成验收](../tests/integration/acceptance-parallel-integration-20261016.md)。不将普通克隆的作者测试、旧提交CI或部分子能力当作全功能完成。

新增驱动至少验收安全连接、会话、元数据、查询/取消、事务、编辑定位、精度、对象和文件任务及专用功能。官方最低历史版本不能由一个新版本通过外推；版本/厂商兼容性要另建实际可执行矩阵。Windows x64、macOS arm64/x64 分别构建及随包验收；Linux 后续独立交付。

第二批统筹检查点：Q03关联保存/另存、D07查看/Hex暂存、Q01普通窗口作用域已集成，2610单元与25项离线专项通过（3私网跳过）；MySQL8.4十个不同界面用例分轮覆盖，含同名SQL列按唯一键查看，六实例文件精度及真实警告回滚共174项通过。首批CI三平台源码和构建通过，但安装步骤均失败，新的安装验证继续；另有已复现的整行JSON/节点原生输入截断P1正在修复，不能计为已交付。各包继续按实际子能力标“部分”，见[第二批验收](../tests/integration/acceptance-parallel-second-20261016.md)。

第二批后续补验：整行JSON/节点截断P1已修复，作者组件10项及独立原生粘贴9项/模型4项通过，统筹完整2627单元通过。首个Windows真实NSIS专项25通过/3失败；定位并修复TEXT/LONGTEXT被wire BLOB类型误判后，新候选定向7项全过，分别保留两候选与原失败，不能称为同一候选完整28项通过。实际ASAR一致、卸载及六实例/根进程核零。任意SQL结果文本的只读类型呈现、新三平台CI、完整旧桌面回归及公开版本继续，详见同一[第二批验收](../tests/integration/acceptance-parallel-second-20261016.md)。

第三批统筹检查点：Q07保存/另存/CAS期间计划状态保持、D07任意SQL结果TEXT与实际字节区分、Q01有界LATERAL及版本能力事实已集成。完整2760单元、类型和构建通过；LATERAL六实例核心30通过/30条件跳过，六组合真实Monaco分别通过，结果类型/计划保存两个UI用例在六组合分轮覆盖。Windows同一未签名候选14项安装专项通过（10实库产品UI、3离线Monaco、1源码组件/安装宿主），严格TLS再验3个实际产品UI，ASAR一致、卸载及相关资源核零。旧8744484的Windows原生源码/安装各68通过，两个Mac源码仍有窗口失败且未进入打包；新光标核对已验Windows，新的Mac原生、完整旧桌面及公开发行继续。各包完整能力仍保持部分，原产品及夹具失败、实际候选哈希和矩阵见[第三批验收](../tests/integration/acceptance-parallel-third-20261016.md)。

第四批原检查点完整2992单元、类型及构建通过，Windows32个不同界面用例分轮覆盖（26实库、6受控回包），六组合特殊索引42项、多CSV核心120项通过/6百万行条件跳过，真实4GiB ZIP64文件边界另层通过。后续旧Delete守卫已修复，完整3025单元、类型、新构建及6个二进制实库UI通过；独立run567候选四次真实安装共245项通过（218安装产品、24开发Electron、3源码组件），正式246项精确缺1个未授权额外权限用例，原失败保留。归档/身份/执行输入/公共脚本一致、卸载及六实例/本机资源核零；c712和82e分别三平台离线源码及安装成功，新82e各阶段68通过/178条件跳过。公开发行另验，见[第四批](../tests/integration/acceptance-parallel-fourth-20261016.md)、[原生CI](../tests/integration/acceptance-parallel-native-ci-20261016.md)及[上一候选](../tests/integration/acceptance-parallel-full-20261016.md)，分轮和夹具不冒充完整全功能。

所有工作包子能力完成、声明的驱动/平台矩阵验收，源码、中文文档和安装包公开分发校验后，才完成全功能目标。缺少验收账号、专用认证服务器或证书时记录条件并继续其它工作，不删除要求或冒充通过。服务器网页版仍不属于桌面运行目标，协作服务不能冒充 Web 客户端。

0.17公开检查点已完成：12附件、890源码文件独立下载和摘要/逐blob核对；公开Windows自有60个spec四批245项通过（218安装产品、24开发Electron、3安装宿主源码组件），0失败/跳过/重试，正式246身份唯一增补权限缺项保留。四批实装/卸载、记录内输入冻结、原脚本保护及六实例/本机资源核零；补证时间边界和macOS私网限制见[公开验收](../tests/integration/acceptance-v017-public-20261016.md)。0.18现已公开TLS口令、表属性及编辑保护等能力，公开安装和SSH新组合见[0.18实证](../tests/integration/acceptance-v018-public-20261016.md)。各固定检查点与平台未验边界分别保留；0.19常用流程继续集成验收，不改变全功能目标。

0.28后续完整INSERT在固定6c86986通过Windows／MySQL8.4源码正式发布与等待确认取消两例，原会话一次新执行、两行精确值／JSON大整数、原文件对象、背景结果及正常退出收尾均实际核验，Root只读后核成功资源释放。旧保存表单失败根因未确认且现场保留，范围见[正式实证](../tests/integration/acceptance-query-insert-ui-root-20261018.md)。不增加完整工作包或安装／macOS／百万行／公开发行通过数。
