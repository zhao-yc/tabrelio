# M02 两表结构比较接线与 SQL 预览

日期：2026-10-15。基线：`712e511b86e768eb2fd81cc963e783978dfb8ef5`。复用只读模块提交：`267ffa89d58250ac0364b72ae12b82dbf1fd716d`。本切片可以通过真实工具栏使用，但仍是部分 M02，未发布，不能视为实际同步已完成。

## 实际入口与方向

工作区工具栏点击“结构比较”，选择源、目标连接后可分别读取数据库目录和 InnoDB 普通表目录，选择准确库名和表名，再点“比较结构”。已保存的默认库会自动填入，数据库和表名也可手填。切换连接或数据库时会清除该侧旧表名和旧表目录，较早请求的结果不会回填。支持同一连接或不同连接的两张已有基本表。源 → 目标；“新增”表示目标缺少，“删除”表示目标多出。交换方向或编辑任意目标输入立即撤销旧结果和预览。

字段、主键/索引、出向外键和触发器按名称精确配对。名称大小写不确定、目录缺失、权限不足和未知定义显示为不可可靠比较。原始片段、表尾和未覆盖范围可以展开查看。缺表核对和补建通过多表比较的表目录差异入口处理。

### 配对异名字段并重命名

MySQL 8.0／8.4 和 MariaDB 10.11／11.4 的普通 InnoDB 目标表可在单表比较或多表的逐表明细中使用「配对异名字段」。选择来源独有字段和目标已有字段，点击「添加字段配对」。可一并同步已核对的类型、默认值、可空性和注释。同一目标表的配对合并成一条 ALTER。

类型同步支持相同有效字符集及排序规则下的 `VARCHAR`、`VARBINARY` 长度调整，以及整数和 `DECIMAL` 的精确数值转换。两端类型不同时，先选择「类型」才能同步来源默认值。只选类型会保留能无损转换的目标默认值。缩容及数值转换会在目标写锁内检查原默认值和存量记录，避免截断或舍入。

改名并同步类型使用 `ALGORITHM=COPY, LOCK=SHARED`。配对涉及外键字段时可先单独改名，再核对类型变更。单独同步默认值、可空性及注释的配对使用 `ALGORITHM=INPLACE`。完成后回读目标列顺序、类型、编码、所选属性、索引和出向外键。[MySQL InnoDB 在线 DDL](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)

MySQL 的配对涉及外键字段时，先单独改名，再比较并同步属性。同一 ALTER 混用外键列改名和列重述时，MySQL 8.4 实测曾出现目录已更新但子表仍接收无匹配父键的记录。MySQL 改名并同步属性需要在比较窗口确认执行，预览和执行前都核对外键依赖，执行前的核对在目标写锁内完成。

执行前重新读取来源字段，再在目标表写锁内核对原预览。涉及未能确认的表达式依赖或目标定义变化时停止执行。视图、触发器和例程中使用旧列名的引用需要事先核对。 [MySQL 字段改名](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)

在同一批次内，可先改名父键字段，再同步引用该字段的子表。预览按改名后的支持索引编排已有和新增外键。父表改名提交后，应用核对服务器是否准确更新子表引用，再执行子表自己的变更。每张表的 ALTER 分别提交，检测到额外的目标变化时停止后续操作。

已有外键互相引用的表可以同批改名。预览会标明哪些子表需要在后续父表改名后重新回读。若回读发现引用或其他表定义与预期不符，该子表标为需核对，停止后续同步。新增外键仍需等待本批计划建立的支持父键。

多表清单可以把每对已有表的异名字段配对和已勾选的附带属性保存在「结构比较方案」中。从逐表明细或单表详情设置后，返回清单即可另存或更新方案。载入或交换方向时先核对两侧字段名称，重新比较后再依据当前定义恢复属性。已经相同的属性会跳过。如有属性无法恢复，将提示核对相应表的明细，并保留本轮批次选择。

载入后先重新比较。在单表详情中可核对恢复的配对，也可按表名缩小明细范围，点击「将筛选内的字段配对加入批次」。现有预览及执行确认需要重新生成。已在本轮核验成功的改名会从当前清单清除，可更新方案保存剩余配对。

2026-12-15 在 macOS arm64 源码桌面通过 MySQL 8.4.11 与 MariaDB 11.4.13 的跨系列双向测试。覆盖所选属性回读、目标原有记录与索引、预览后的来源属性变化、目标存量 NULL，以及批次内父键改名和子表外键更新。MySQL 测试另核对了已有外键与预览后新增外键的拦截，拦截后子表仍会拒绝无匹配父键的记录。Windows、安装包、MySQL 8.0 和 MariaDB 10.11 尚未执行该轮实测。

### 比较已有表的触发器

在单表报告或批量比较的逐表报告中筛选「触发器」，可查看两侧独有的触发器、同名定义差异和实际执行顺序。展开定义可查看保存的 SQL 模式、定义者及字符集和排序规则。可识别的库内表引用按实际库名与已配对表名对照。跨库正文的引用无法可靠对照时，该项显示为「不可可靠比较」。

完整核对需要对正在比较的表拥有直接 `TRIGGER` 权限。读取时用 `SHOW CREATE TRIGGER` 复核目录，权限不足或读取期间观察到定义变化时，触发器差异标为不可可靠比较，字段等其它报告仍可审阅。

在单表比较中可以单独预览新增目标缺少的触发器、替换同名变更和移除目标独有项。安装触发器前，来源字段须在目标中具备一致定义。可识别的同库依赖沿用表配对或同名目标表。已有触发器作为执行顺序的锚点，目标组内顺序无法与来源对齐时会停止预览。替换沿用旧定义者，要求它与目标连接账号一致。仅定义者不同的差异供审阅。

确认后先复核来源定义，再锁定目标触发表和依赖表。核对目标定义、权限、依赖和正文后，逐项同步并回读最终顺序。MariaDB 使用原生 `CREATE OR REPLACE TRIGGER`。MySQL 在同一组锁内分别删除旧定义和安装新定义，两条 DDL 各自提交。如果创建失败，连接与锁仍有效且名称已确认空缺时会尝试恢复旧定义。按回执核对已确认的变更、恢复情况和实际执行顺序。[MySQL 隐式提交](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html) · [MariaDB 触发器定义和顺序](https://mariadb.com/docs/server/server-usage/triggers-events/triggers/create-trigger)

macOS Electron 已在 MySQL 8.4.11 与 MariaDB 11.4.13 之间双向验证触发器比较和同步。用例覆盖按序新增、替换并换位、移除目标独有项、后续审计写入、定义变化拦截和自增值变化。独占实例验证了 MariaDB 拒绝无效替换后旧定义仍在，以及 MySQL 删除和重建之间竞争会话仍受表锁限制。单测覆盖 MySQL 创建失败后仅在名称空缺时发送恢复定义。两种方向均复验批量数据传输与结构补建。见 `schema-compare-triggers-native.spec.ts`、`mysql-transfer-dependencies-native.spec.ts` 和 `schema-compare-create-with-data-native.spec.ts`。

勾选差异后点击“生成 SQL 预览”，在窗口核对 SQL、阻止原因和风险说明。“保存 SQL 预览”通过原生保存对话框保存 UTF-8 `.sql` 文件，复用已有原子文件写入与路径令牌；不会执行 SQL。导出内容含明确双方身份、快照有效时间、方向和人工核验说明。

2026-11-30 在 macOS arm64 源码 Electron 中，分别连接 Server-200 上的 MySQL 和 MariaDB 双实例，验证两侧目录选表、跨实例多表传输、仅结构传输、目标定义变化拦截和结构同步回读。内存 ReactDOM 专项另覆盖换库后旧目录晚到及手填撤销旧快照。Windows 和安装包待验。

## 另存同步 SQL

单表预览出现「执行结构同步」后，点「另存同步 SQL」。在多表比较的「表差异明细」勾选表结构变更，再点「生成批量预览」和「另存同步 SQL」。批量文件按已确认的父键依赖顺序保存，包含完整的 ALTER，包括同名外键替换所需的两步语句。含触发器的批次在比较窗口确认执行。单表的「保存 SQL 预览」仍可用于保留审查稿和阻止原因。

文件使用 UTF-8 编码。脚本会选择预览中的目标库，并按目标方言设置 SQL 模式、字符集及约束检查。跨系列、跨版本或涉及行格式的脚本会检查当前会话已经开启 InnoDB 严格模式。执行时请在预期目标实例新开连接，核对目标结构和存量数据，选择遇错即停。MySQL 和 MariaDB 的 DDL 会隐式提交，后续 ALTER 失败时，先前已完成的 ALTER 可能保留。需要锁内数据核对、目录重读和执行回执时，在客户端内执行结构同步。

macOS arm64 源码 Electron 在 MySQL 8.4.11 和 MariaDB 11.4.13 隔离双实例上通过单表、批量和双向跨系列实测。用普通账号核对取消保存、文件内容、同名外键两步执行，以及后续 ALTER 出错时保留已提交变更。MariaDB 关闭 InnoDB 严格模式后，脚本在首条 ALTER 前停止，原表定义保留。系统文件选择结果由测试夹具提供。Windows 和安装包待验。

## 同系列跨主次版本同步现有表

MySQL 8.0 与 8.4、MariaDB 10.11 与 11.4 可双向比较并同步已配对的普通 InnoDB 表。应用按目标服务器生成已核对的普通字段、生成列、主键、二级索引、出向外键、表级 CHECK 和表选项。预览提示超出范围的定义。可按目标库配对源库内的同名父表，自引用指向已选目标表，执行后回读实际引用。

表默认编码和普通文本列排序规则都以目标目录为准。MySQL 两个版本均支持的原生 0900 排序规则可直接采用。目标缺少所选排序规则时，从同字符集的已核对候选中明确选择替代项。跨 MySQL 与 MariaDB 时，0900 同名规则仍须明确确认目标原生规则。[MySQL Unicode 字符集](https://dev.mysql.com/doc/refman/8.4/en/charset-unicode-sets.html) · [MariaDB 排序规则](https://mariadb.com/docs/server/reference/data-types/string-data-types/character-sets/supported-character-sets-and-collations)

macOS 源码桌面在 MySQL 8.0.46 与 8.4.11、MariaDB 10.11.19 与 11.4.13 的四个方向实测通过。实测覆盖字段类型、默认值、可空性、删列、字段顺序、普通和唯一二级索引，以及编码与 CHECK、外键在同一批次执行。缺少目标父记录时服务器拒绝整条 ALTER。补齐父记录后，约束按目标库回读，文本及空值保持。用例见 `schema-compare-cross-family-native.spec.ts`。

同一组版本也双向验证了生成列及索引重建、生成表达式重算、InnoDB 行格式和压缩块切换，以及超出目标索引或行容量时保留原定义和数据。用例见 `schema-compare-generated-native.spec.ts` 和 `schema-compare-row-format-native.spec.ts`。Windows 和安装包待验。

## MySQL 与 MariaDB 同步现有表

在「结构比较与同步」分别选定 MySQL 8.0／8.4 与 MariaDB 10.11／11.4 的已有普通 InnoDB 表。比较会识别兼容字段、生成列、普通 BTREE 索引、出向外键和命名表级 CHECK，整数的显示宽度差异不会误报。复杂字段及其它未核对的定义继续展示原文及原因。

当补丁版本省略的外键动作尚未记录时，比较会用当前子表的规则和字段目录，以及 `SHOW CREATE TABLE` 核对实际动作、父表和有序字段。目录吻合时可比较这些外键，并按所选差异移除目标独有约束。同步前重新核对目录，提交后回读目标。新增或替换外键仍须核验目标库的外键名称可用性。

可勾选目标缺少的兼容字段、普通或唯一二级索引，以及表备注。新增非空字段须有固定默认值。文本字段须使用两端已核对的 `utf8mb4_bin` 或 `ascii_bin`，应用显式生成列编码；目标表也可以使用其它默认编码。索引引用的字段须已配对并使用相容定义，或在本批一并新增。应用按目标 SQL 模式生成默认值及备注字面量，保留精确小数和索引键顺序。

两端同名字段的类型、实际编码和顺序相容时，也可同步现有普通字段的可空性、默认值和备注。可设置固定默认值或 `NULL`，也可移除原有默认值。只改默认值时使用 `ALTER COLUMN`，涉及可空性或备注时在目标原定义上替换相应属性。目标字段保留原有记录、显示宽度、位置及索引。

跨系列字段类型同步支持 `VARCHAR`、`VARBINARY`、整数和有符号 `DECIMAL` 的容量变化，支持已核对的整数和定点数转换，以及 `ENUM` 和 `SET` 成员变更。缩容、数值转换和成员变更在目标表写锁内核对存量值。应用检查字符或字节长度、精确数值范围与小数位，以及仍在使用的候选成员。缩容后原索引前缀不再适用时，可同时选中普通或唯一 BTREE 二级索引差异。发出 ALTER 前按目标页大小、字段定义和编码核对最终键长度。[MySQL 精确数值运算](https://dev.mysql.com/doc/refman/8.4/en/precision-math-expressions.html) · [MariaDB DECIMAL](https://mariadb.com/docs/server/reference/data-types/numeric-data-types/decimal)

跨系列收紧为 `NOT NULL` 时，应用在目标表写锁内核对存量记录并执行。目标连接账号需要 `LOCK TABLES` 和表的读写权限。发现 `NULL` 会指出对应字段并在发送 ALTER 前停止整批同步。已有主键列须保持非空，使用 `SET NULL` 动作的出向外键字段须保持可空。[MySQL 外键引用动作](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html#foreign-key-referential-actions) · [MariaDB 外键约束](https://mariadb.com/docs/server/ha-and-performance/optimization-and-tuning/optimization-and-indexes/foreign-keys#constraints)

确认后复核目标定义及所选索引的依赖，合并为一条 `ALTER TABLE`。服务器因键值重复拒绝添加唯一索引时，同批其它所选变更也会被拒绝。执行成功后重新读取所选定义、字段顺序和未选目标定义。可独立移除目标多出的普通或唯一 BTREE 二级索引，也可随[目标多余字段](#删除目标多余字段)一起移除或重建相关索引。[MySQL ALTER TABLE](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)

勾选 `PRIMARY` 可在已有表上新增、更换或移除主键。复合键按来源字段顺序和排序方向生成。目标最终主键字段须为完整普通的 `NOT NULL` 字段，可同批选择所需的字段变化。更换主键和放宽原键字段的可空性可合入同一条 ALTER。执行前检查目标的自增和外键支持索引，添加主键且收紧字段时在目标表写锁内核对 `NULL`。移除主键后从目标索引目录核对结果。[MySQL InnoDB 主键操作](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)

可新增、移除或替换选中的出向外键。引用源库其它表时，预览配对到目标库的同名父表。源表自引用会指向已选目标表，包括目标表改名的情况。源库之外的显式父表保留库名和表名。应用显示最终引用，核对目标库约束名及子表支持索引，保持外键检查开启，由目标服务器验证实际父表支持键及存量行。批次已有配对的父表使用目标库身份编排父键。引用语义不明或配对会将其它表误指向目标子表自身时，预览会指出原因。[MySQL 外键](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html) · [MariaDB 外键](https://mariadb.com/docs/server/ha-and-performance/optimization-and-tuning/optimization-and-indexes/foreign-keys)

同名替换沿用两步 ALTER，锁定目标子表及原有和新父表，先以临时名称验证记录并切换约束，再恢复原名。第一条因存量孤儿记录被拒绝时，原外键及本批所选列均保留。恢复原名中断时，回执保留已生效的临时名称供核对。

可新增、替换或移除选中的命名表级 CHECK。新增和替换引用的字段须在目标表已有相容定义，或随本批调整到相容定义。支持已识别的公共函数和运算符。含文本字面量时，支持使用 `utf8mb4_bin` 或 `ascii_bin` 的字段与可确认的普通字符串直接比较相等或不等。应用按目标 SQL 模式重建字符串，并在 ALTER 返回后交叉核对 `SHOW CREATE TABLE` 和约束目录。[MySQL CHECK 约束](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html) · [MariaDB CHECK 约束](https://mariadb.com/docs/server/reference/sql-statements/data-definition/constraint#check-constraints)

MySQL 目标可启用原来未生效的 CHECK。源端 CHECK 为 `NOT ENFORCED` 且目标为 MariaDB 时，预览会阻止写入。新增和替换生效约束时，目标服务器会检查存量记录。服务器因记录违反约束而拒绝一条 ALTER 时，该语句内的字段和约束变更一并拒绝。

跨系列可新增 `VIRTUAL`、`STORED` 生成列，并同步已有生成列的公式、备注或顺序。应用使用目标 SQL 模式生成定义，并核对两端的输入类型、编码、生成链和求值模式。可一并同步依赖列和普通或唯一二级索引。含字符串字面量、方言专有函数或依赖会话除法精度的公式留在比较结果中供核对。已有生成列保留原存储方式、类型、编码和可空性。应用用目标表原有数据重算结果，发现唯一索引冲突或 CHECK 违规时，服务器拒绝整条 ALTER。[MySQL 生成列 ALTER](https://dev.mysql.com/doc/refman/8.4/en/alter-table-generated-columns.html) · [MariaDB 生成列](https://mariadb.com/docs/server/reference/sql-statements/data-definition/create/generated-columns)

在「表选项」勾选 `DEFAULT CHARACTER SET` 可跨系列同步表默认字符集和排序规则。应用读取目标的编译目录，并在执行前重新核对所用配对。目标缺少源排序规则，或源规则属于可能被 MariaDB 解释为 UCA 14 的 MySQL 0900 名称时，从同字符集的目标原生规则中明确选择替代项。改变选择会撤销原预览，回读按本次确认的目标规则核对。表默认编码用于后续新增字段，现有列和数据继续使用自身编码。同批新增或重述字段会显式写出该列的实际配对。[MySQL ALTER TABLE](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html) · [MariaDB 字符集和排序规则](https://mariadb.com/docs/server/reference/data-types/string-data-types/character-sets/supported-character-sets-and-collations)

在「字段」可同步已有普通 `CHAR`、`VARCHAR`、`TEXT` 系列字段的字符集或排序规则。目标支持源配对时可直接同步，需替代时选择目标目录中同字符集的规则。操作在目标表写锁内核对字符往返、文本容量、索引键长度和外键依赖。可同批调整受影响的索引前缀。转换无法保留文本或存量数据违反唯一键与 CHECK 时，应用会停止该条变更。回读核对选定列的实际编码及其他对象的原定义。[MySQL 列字符集转换](https://dev.mysql.com/doc/refman/8.4/en/charset-conversion.html) · [MariaDB 字符集和排序规则](https://mariadb.com/docs/server/reference/data-types/string-data-types/character-sets/setting-character-sets-and-collations)

在「表选项」可跨系列同步 InnoDB 的 `DYNAMIC`、`COMPACT`、`REDUNDANT` 和 `COMPRESSED`。应用采用源端实际行格式，压缩时同时采用已核对的块大小。切换到非压缩格式会清除旧压缩块设置。转入压缩格式前核对目标页大小、独立表空间设置和原生目录读取权限，并检查 MariaDB 压缩表写入状态。可与兼容的索引、字段和表默认编码合并提交。[MySQL 创建压缩表](https://dev.mysql.com/doc/refman/8.4/en/innodb-compression-usage.html) · [MariaDB 压缩行格式](https://mariadb.com/docs/server/server-usage/storage-engines/innodb/innodb-row-formats/innodb-compressed-row-format)

macOS 源码 Electron 实测通过 MySQL 8.0.46 与 MariaDB 10.11.19、MySQL 8.4.11 与 MariaDB 11.4.13 的双向同步。覆盖收紧和放宽可空性、预览后写入 `NULL` 的整批拦截及 `SET NULL` 外键冲突。回归同时核对了预览后目标备注变化拦截、唯一键冲突整条拒绝、旧记录原值、新记录的精确小数和 `NULL` 默认值、移除必填字段默认值后的写入校验，以及字段宽度和反斜杠备注保留。用例见 `schema-compare-cross-family-native.spec.ts`。Windows 和安装包待验收。

同一组双向实库用例也核对了字段扩缩容、整数与定点数互转和候选成员调整。预览后写入的超长文本、超精度小数和将移除的成员会阻止整批 ALTER。有效数据同步后，核对了文本和二进制字节、整数边界、高精度小数、`NULL`、枚举标签及索引前缀。

主键用例在上述两组版本的四个方向上验证了新增、更换和移除。覆盖复合键列序及原键列同时恢复可空、重复键导致整条拒绝、预览后写入 `NULL` 时停止、移除主键后继续执行未选外键，以及丧失入向外键或自增支持索引时的拦截。用例见 `schema-compare-primary-key-native.spec.ts`。

外键用例在相同的四个方向验证了不同库名下的父表配对、约束名称占用拦截、同一条 ALTER 内的外键增删、同名替换拒绝孤儿记录及保留原表定义、恢复原名后的级联更新和删除置空，以及异名目标表的自引用。用例见 `schema-compare-cross-family-foreign-key-native.spec.ts`。

表级 CHECK 用例也通过上述两个版本组合的双向实库验证。覆盖新增字段与约束同批执行、同名替换和移除、存量不合规时保留原表和记录，以及含中文及反斜杠字面量的实际写入检查。MySQL 目标验收了启用约束前的存量检查，MariaDB 目标验收了 `NOT ENFORCED` 的预览拦截。用例见 `schema-compare-cross-family-check-native.spec.ts`。

生成列用例在上述四个方向验证了依赖列、生成链及索引同批新增，公式修改后下游重算，生成列移位及含中文和反斜杠的备注回读。目标定义漂移会阻止执行，计算结果重复时服务器拒绝整条 ALTER。修复重复值后回读验证生成列、普通列字节及 MariaDB 原有整数显示宽度。用例见 `schema-compare-generated-native.spec.ts`。

## 多表结构比较

从“结构比较”进入“多表比较”，读取源库和目标库的 InnoDB 表目录。可以筛选后添加名称完全相同的表对，也可以从两侧目录分别选表。每侧的表在同一批次中最多配对一次，一批最多 32 对。超过上限的添加整批拒绝。切换连接或数据库会清空目录、配对和结果。

比较按表对串行执行，每对仅保留差异计数或读取失败信息，原始快照在下一对开始前释放。停止会取消当前比较，已完成的结果继续显示。批次汇总反映逐对读取时的状态。从任意配对进入单表窗口时固定原配对，重新比较后可以预览和确认同步。返回时保留其它表的结果，尝试同步过的表对提示重新比较。

macOS arm64 源码 Electron 分别通过 MySQL 和 MariaDB 双实例验收。清单区分有差异与已覆盖范围内相同的表对，进入单表后验证目标漂移拦截和同步回读，返回清单后重新比较可看到差异消失。超量配对、串行释放与停止后丢弃晚到结果通过组件专项验证。

### 导出单表结构差异报告

在 SQLite、PostgreSQL、MySQL 或 MariaDB 的单表结构比较结果中，选择「导出结构差异报告」，将当前结果保存为 UTF-8 JSON。报告包含两端的连接显示名称、数据库、表名、差异类别、状态和已读取的定义。MySQL／MariaDB 还记录版本、可比较性及忽略内容。PostgreSQL 记录受阻原因及关联约束、分区或触发器依赖。SQLite 保存当前比较类别，并附已读取的两侧建表和触发器定义。

报告使用当前已读取的结果，保留全部差异及无法核对的条目。可在勾选同步项和生成预览前导出。报告大小上限为 20 MiB，连接参数和同步令牌留在当前应用中。

2026-12-15 在 macOS arm64 源码窗口读取了 SQLite、PostgreSQL 18.4 和 MySQL／MariaDB 双向导出的 JSON，并独立查询确认保存报告时未改动目标结构。SQLite 另验证取消保存后未产生文件。Windows 和安装包专项待验。

Server-200 的 MariaDB 10.11.19 → MySQL 8.0.46 和 MariaDB 11.4.13 → MySQL 8.4.11 完整同步用例通过。两组反向用例通过了报告的保存及读回，后续索引替换在发送 ALTER 前被外键目录校验拦截。使用 8.0.46 和 10.11.19 在主线基线 `2128228d` 复现了相同拦截。

后续核对确认，MariaDB 全局外键规则中的父表名可以返回 `NULL`。改为由有序字段目录和 InnoDB 原生目录共同确认后，MySQL 8.0.46／MariaDB 10.11.19 和 MySQL 8.4.11／MariaDB 11.4.13 两组双向用例全部通过。索引替换回读核对了目标索引前缀及字段原值，删除仍被跨库外键引用的字段继续在发送 ALTER 前拦截。macOS arm64 的类型检查、生产构建和 629 项定向测试通过。Server-200 的独占容器已回收，Windows 和安装包专项待验。

### 导出多对象结构差异报告

在多表结构比较清单完成比较后，点「导出多对象结构差异报告」可保存一份 UTF-8 JSON。报告沿用当前配对顺序和已读取的结果。MySQL／MariaDB 记录表对的差异定义，结果明细超出缓存时保留计数。PostgreSQL 同时保留已比较的视图定义、输出列及排序规则、视图选项和备注。SQLite 导出当前勾选表对的字段、约束、索引和触发器差异，并附两侧字段顺序与建表文本是否变化。

报告保留清单中比较失败及尚未比较的对象状态。MySQL／MariaDB 将待重新比较的表对标为已失效。导出使用已有结果，保存后仍可沿用原清单生成同步计划。报告上限为 20 MiB。

2026-12-15 在 macOS arm64 通过类型检查、生产构建、84 项定向测试和五组 Electron 实库用例。SQLite 读回了字段顺序和类型差异。PostgreSQL 18.4 读回了含失败表对的清单，以及两张表和两个视图的混合报告，核对了视图输出列排序规则。Server-200 的 MySQL 8.4.11 与 MariaDB 11.4.13 双向读回了触发器差异及无差异表的摘要。保存后继续执行原同步验证，Server-200 独占容器已回收。Windows 和安装包专项待验。

### 保存和载入结构比较方案

配对后展开「结构比较方案」，可在本机保存、更新或删除命名方案。方案保留两侧连接和数据库，以及表和视图各自的配对顺序。可只保存表、只保存视图，也可一起保存。载入时核对所选方案的修订和连接绑定，重新读取两侧目录，按原名称和对象类型恢复配对。若对象已删除、改名、不可见或变成其它类型，窗口保留原配置和结果，并指出无法载入的配对。

「交换源库与目标库」同时交换表与视图的配对方向，保留各自顺序。载入成功或换向会清除旧结果并释放已暂存的同步快照。载入后在「表目录差异」展开「来源视图配对」，可重新比较所选视图。方案保存连接标识、连接配置摘要、数据库名和对象配对。

macOS 源码 Electron 在 MySQL 8.4 和 MariaDB 11.4 上验证了异名表配对、页面重开后恢复顺序、缺表拦截、换向清除旧同步清单及重新比较结果。Windows 和安装包待验收。

2026-12-11 在 macOS arm64 通过类型检查、生产构建和 70 项定向单测。MySQL 8.4.11 与 MariaDB 11.4.13 各通过 2 项 Electron 实库用例。用例覆盖纯视图和混合方案、重开页面后恢复异名配对顺序、换向清除暂存计划，以及同名表替换视图时保留原配置和比较结果。首轮测试脚本在取消勾选后仍使用原行号，修正定位后复跑通过。临时容器和数据卷已回收。Windows 和安装包专项待验。

### 批量同步现有表

在「表差异明细」可按两侧表名筛选，再按字段、索引、外键或约束等类别批量勾选和取消。批选默认跳过目标独有的差异，范围外的勾选会保留。若单表超过 100 项或整批超过 8 张目标表，批选会保留原清单。要修改已生成预览的表，先从同步清单移出，再重新勾选。

一次可比较最多 32 对表。在「表差异明细」展开需要同步的表，勾选差异，可为所选表或字段选择目标排序规则。点击「生成批量预览」后，应用重新读取所选两端，核对原比较的定义、目录及连接修订。摘要忽略写入数据带来的表级自增计数变化。定义或目录变化时提示重新比较该表对，已核对但本轮未暂存的快照会释放。再次比较时，摘要一致的表对保留选择。批量明细达到容量上限时，仍会显示各表差异计数，可打开单表查看完整结果。

批量预览支持同一目标连接和数据库的 2 至 8 张表。也可从单表窗口勾选差异、生成可执行预览，再点「加入批量同步」。清单展示执行顺序、实际 DDL 和逐表风险。改变选择或清单后须重新预览。预览沿用两分钟的快照有效期，以最早过期的表为准。移除配对、刷新目录或关闭窗口会释放不再使用的快照。

在「表差异明细」按「触发器」筛选，可批量选择新增、替换及移除。每张表单独选择表结构或触发器变更，不同表的两类变更可纳入同批。执行前复核所有计划，先完成表结构，再重新获取触发表和依赖表的锁，复核后逐表同步触发器。触发器依赖表同批存在字段、索引或约束等定义变化时，清单会要求先同步该表结构再重新比较。回执列出每张表已核对的变更数和未发送的操作。[MySQL 表锁文档](https://dev.mysql.com/doc/refman/8.4/en/lock-tables.html) · [MariaDB 表锁文档](https://mariadb.com/docs/server/reference/sql-statements/transactions/lock-tables)

macOS Electron 在 MySQL 8.4.11 与 MariaDB 11.4.13 之间双向验证了表注释与触发器的混合批次、纯触发器移除批次，以及共享依赖或后续目标表在预览后变化时整批拦截。实库回读核对了目标表注释、触发器和实际审计记录。见 `schema-compare-batch-triggers-native.spec.ts`。

### 配对已有外键父表

先在多表清单把来源父表和目标库中的实际父表配对，名称可以不同。比较子表时会按该配对判断外键差异。从批量结果或清单打开的单表详情生成预览时，SQL 使用配对后的目标库和父表名。调整配对会撤销原结果及预览。

如果目标父索引也需要同步，把该索引和子表外键一起勾选。预览会把需要补建支持索引的父表排在子表前。如果目标父表已具有支持索引，可只同步子表。执行整批之前会核对配对父表实际存在且为 InnoDB 基本表，并对无需同批变更的父表核对完整支持索引。发送子表 ALTER 前再核对实际索引，执行后回读外键引用。对子表记录的外键检查仍由服务器执行。

新增外键依赖同批父表新建支持索引时，预览会将父表排到子表之前。已有合适父键时保留原顺序。缺少已选父键或形成循环时，批量预览停止并提示先处理父键。MySQL 8.4 的排序使用完整唯一键或主键，MariaDB 和 MySQL 8.0 使用已解析的 BTREE 完整前导字段。[MySQL 8.4 外键规则](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html) · [MySQL 8.0 外键规则](https://dev.mysql.com/doc/refman/8.0/en/create-table-foreign-keys.html) · [MariaDB 外键规则](https://mariadb.com/docs/server/ha-and-performance/optimization-and-tuning/optimization-and-indexes/foreign-keys)

2026-12-12 在 macOS arm64 通过类型检查、生产构建、223 项定向单测和 8 项 Electron 实库用例。MySQL 8.4.11 与 MariaDB 11.4.13 的两个同系列组合及跨系列双向均通过。验证了清单详情与批量预览使用异名父表，未选父索引且目标缺键时整批零 ALTER，同批新建父索引后按顺序执行。独立连接回读实际外键和级联更新，核对旧父表、目标库中与来源同名的表以及来源记录。八个独占容器和对应数据卷、转发均已回收。Windows 和安装包专项待验。

核对清单后输入准确目标库名并确认。引擎复核执行顺序，随后一次消费本窗口的全部令牌，保留所有目标表的应用内操作锁，先复核全部目标定义和外键名称，再在每条 ALTER 前重核。每条 ALTER 单独提交和回读。发送失败、回读未确认、过期或目标变化时停止后续操作，逐表回执区分已回读验证、执行待核对和未发送；已经确认的操作保留。整库其它对象依赖待做。

MySQL 和 MariaDB 双实例通过 macOS 源码 Electron 验收。第二张表在预览后发生变更时，两张表均未发送 ALTER。重新生成预览后两张表均同步并独立回读。源码引擎另验证第二张表新增唯一索引因现有重复数据失败时，第一张表已确认结果保留，第二张表待核对，第三张表未发送。其它文档使用令牌以及已消费令牌重放均被拒绝。Windows 和安装包待验。

MySQL 8.4 和 MariaDB 11.4 的双实例引擎进一步验证了子表先暂存的场景。目录预览将新增父索引排在前面，错误顺序拒绝后目标索引保持未创建，按预览顺序执行后获得两张表的已验证回执，新外键会拒绝找不到父记录的插入。桌面流程验证了先预览再确认的入口，组件专项核对了画面顺序、执行请求和移除计划后的确认失效。

2026-12-12 在 macOS arm64 通过类型检查、生产构建和 221 项定向单测。MySQL 8.4.11 和 MariaDB 11.4.13 最终构建各通过 2 项 Electron 实库用例。两库均验证从多表结果勾选后直接预览，第二张目标表注释变化时拒绝旧选择，重比保留未变化表的选择，来源自增计数变化后仍可预览。执行后回读两张目标表，核对未选列、目标注释和来源记录。取消预览的组件测试检查了晚到快照释放。隔离容器、数据卷及转发已回收。Windows 和安装包专项待验。

### 表目录差异与目标补建

在 MySQL 或 MariaDB 的「表目录差异」中，可以勾选当前筛选命中的待补建表和视图，也可以在视图配对目录批量建立同名配对并保留已有的异名配对。批量操作覆盖所有筛选页。取消选择时仅移除筛选内的对象。超过对象数量上限时保留原清单。名称冲突仍需填写空闲目标名，再打开补建预览。

读取两侧表目录后，可展开“表目录差异”查看只在一侧可见的 InnoDB 表，以及由同名视图、其它引擎表或大小写差异引起的名称冲突。手动配对的表会退出对应侧的目录差异。目录使用独立只读会话，受当前账号权限限制，单库最多读取 10000 个对象。权限不足和准确库名不存在时报告读取失败。

从“目标目录未见”选择最多 32 张表，可以进入“补建目标表”。该窗口固定源库、目标库和所选表，默认仅复制结构。可逐表选择「仅结构」「结构及数据」或沿用批次默认方式。对复制数据的表可配置源条件。预览列出预计读取行数，确认时复核所选记录的原值。已有异名父表可沿用当前比较中的配对，显式父表映射优先。预览会核对目标父键并在 SQL 中显示实际引用。

在「待补建对象」中可为表或视图指定目标名。从「名称冲突」选中对象时，需改用空闲名称。新视图引用同批异名表时，应用按目标名绑定。将待补建对象和已有表、视图配对一同保存到「结构比较方案」后，重新载入会核对来源类型和目标占名。名称被占用时，当前比较清单继续保留。整批创建核验成功后，新目标名加入原比较清单，重新读取目录即可复比。

预览及执行前复核目标占名，已有同名对象时停止建表。输入准确的目标库名并确认后，应用先建表，再写入数据。MySQL 和 MariaDB 的 CREATE 会单独提交，后续写入失败时已创建的表可能保留，可查看逐表回执。补建尝试后重新读取目录可保留仍有效的表对，原统计需要重新比较。

MySQL 与 MariaDB 之间缺失的普通表可沿用此入口，建表条件和排序规则范围与数据传输一致。[跨系列建表](mysql-data-transfer-catalogue-cancel-20261128.md#mysql-与-mariadb-之间建表并传输数据)

macOS arm64 源码 Electron 双实例验收覆盖 MySQL 和 MariaDB。既有同名视图进入冲突列表，预览后创建的同名视图阻止整个补建批次。刷新目录后再次预览，已确认的目标表结构正常创建，源表记录未复制，重新读目录可看到该差异消失。Windows 和安装包待验。

2026-12-14 在 macOS arm64 通过 MySQL 8.4.11 与 MariaDB 11.4.13 双向桌面实测。切换为「结构及数据」会清除上一次的确认。独立查询核对了筛选后的记录、二进制内容及异名父表引用。用例见 `schema-compare-create-with-data-native.spec.ts`。Windows 和安装包尚未覆盖本次增量。

异名补建方案随后在同两种引擎和 macOS arm64 源码桌面双向复验通过。实测核对了载入时拦截临时占名、保留当前清单、按别名创建表和视图、只复制命中记录，以及刷新目录后的新配对。独立连接核对视图读到了异名新表，原同名视图及父表保留原数据。类型检查、构建和 261 项相关单测通过。

#### 递归补选依赖对象

在「表目录差异」勾选待补建的表或视图后，点击「补选依赖对象」。窗口重读两侧目录，并逐层补入同一源库中缺失的外键父表、视图底表和父视图。现有表与视图沿用同名匹配或原清单的异名配对。目标名称被其他对象或配对占用时，补入对象的目标名称留空，填写空闲名称后方可打开补建窗口。库外依赖在补建窗口填写目标映射。

在「待补建对象」勾选「一并迁移所选表的触发器」后，补选也会递归加入触发器引用的缺失同库 InnoDB 表。打开补建窗口时会重读所选表的触发器引用，为已有依赖沿用比较清单的异名配对，或填入可用的同名表。库外依赖可在窗口中指定目标表。触发器选项可随结构比较方案保存，预览和执行仍会核对依赖及触发器定义。

补选期间可停止读取并保留原清单。补建预览只在实际引用时显示底表和父视图配对。执行前复核配对对象类型和列，异名引用按目标名重写。补建清单和已有配对可一起保存到结构比较方案。

macOS Electron 已通过 MySQL 8.4.11 与 MariaDB 11.4.13 的双向实库回归。用例覆盖多层补选、目标占用时编辑别名、从方案恢复配对和触发器选项、执行前拦截同名表替代父视图，以及补建后回读已筛选的记录和视图查询。新记录沿触发器链写入已补建的异名审计表和清单配对的已有表。见 `schema-compare-create-with-data-native.spec.ts`。

### 比较与同步已有视图

在目录差异选择「来源视图配对」，勾选视图后点「比较所选视图」。同名视图默认配对。点击选中行的目标，可改为已有的异名视图，多个来源须选择不同的目标。比较页显示对应目标的当前定义以及同步后的定义。定义相同的视图只显示比较结果。

源视图所在库内的引用会换成目标库。若引用的视图也加入本批，引用会随配对使用其目标名称，执行先处理被引用的视图。引用其它源库时，先[配对目标实例已有的依赖](mysql-data-transfer-catalogue-cancel-20261128.md#配对跨库视图依赖)，再比较两份定义。

同步使用 `ALTER VIEW`，保留目标已有定义者。支持同步查询、算法、安全模式、检查选项和在现有输出末尾新增字段。依赖对象必须可核对，原有输出列名、顺序、类型及编码必须保留。影响原有输出列时保留两份定义供查看，当前批次无法确认。[MySQL ALTER VIEW](https://dev.mysql.com/doc/refman/8.4/en/alter-view.html) · [MariaDB ALTER VIEW](https://mariadb.com/docs/server/server-usage/views/alter-view)

在同系列不同主次版本间同步时，应用在发送 `ALTER VIEW` 前由目标服务器编译迁移后的查询，核对输出列元数据。较旧目标遇到新版本函数或无法确认的输出类型时会停止同步。

MySQL 与 MariaDB 之间也可同步已配对的兼容视图。若首次预览列出待映射规则，先在同字符集的目标规则中选择，再重新预览。同步保留原有输出列的名称、顺序、类型和排序规则。若所选映射会改变目标原有输出，当前批次无法确认。

macOS 源码客户端在 MySQL 8.4.11 与 MariaDB 11.4.13、MySQL 8.0.46 与 MariaDB 10.11.19 上各通过双向同步。实库用例核对新增输出后的查询、目标定义者、下游视图、重复预览的相同结果及删除原有输出列时的拦截。

输入目标库名后，应用在发送前复核来源、目标和依赖。多项变更依次独立提交，依赖的视图优先执行；有失败或回读未确认时停止后续视图。两种引擎均拒绝在显式表锁内执行 `ALTER VIEW`，所以最后一次复核与服务器获取 DDL 元数据锁之间存在外部变更窗口。同步期间应避免从其他会话变更这些目标视图。

macOS 源码 Electron 在 MySQL 8.4 和 MariaDB 11.4 验证了已有定义变化拦截、删除原列拦截、源目标库名重定位、目标定义者保留，以及增加输出列后下游视图仍可查询。同步后再次比较可确认结构相同。用例见 `mysql-transfer-views-native.spec.ts`。Windows 和安装包待验收。

2026-12-11 的异名配对增量通过 macOS arm64 类型检查、生产构建、55 项定向单测和 6 项 Electron 实库用例。MySQL 8.4.11 与 MariaDB 11.4.13 验证了两个同系列组合和跨系列双向。目录入口验证了重复目标拦截及异名依赖排序，独立连接核对目标查询、定义者、未选同名表和来源定义。跨系列用例验证排序规则选择、已有输出列保护及目标下游视图。8 套临时容器和数据卷均已清理。Windows 和安装包待验。

#### 沿用视图底表的配对

视图引用已有异名底表时，先在同一个「多表比较」窗口配对源表与实际目标表。补建视图和比较已有视图都会沿用该配对。源视图确实引用的配对会列在预览的「视图引用的表配对」中，SQL 使用目标表名。结构比较方案可保存并恢复表与视图的配对。

预览和执行前都会核对配对对象的类型和完整列目录。目标表改成视图或字段与来源不兼容时会拦截。如果底表也在本批补建，视图会引用本批将建立的表，并在建表之后安装。

2026-12-12 在 macOS arm64 通过类型检查、生产构建、78 项定向单测和 10 项 Electron 实库用例。MySQL 8.4.11 与 MariaDB 11.4.13 的两个同系列组合和跨系列双向均通过。实测从保存的结构方案恢复异名底表配对，核对补建视图及多级已有视图的查询结果。目标底表在预览后改成同名视图时，原目标视图定义保持原样。恢复底表并同步后，再次比较结果相同。八个隔离容器及数据卷和转发已回收。Windows 和安装包专项待验。

## 任务与资源边界

- 正式公开命令为 `schema.compare`、`schema.comparePreview`、`schema.compareRelease`、`schema.compareApply`、`schema.compareBatchPlan` 和 `schema.compareBatchApply`；取消复用 `query.cancel`。共享严格校验拒绝客户端凭据、SQL、配置修订和未知字段。
- 两侧选表复用 `mysql.compareData.catalogue`，由用户主动读取当前连接的数据库，或当前库中的 InnoDB 普通表。目录读取使用独立连接，保留服务器返回的名称，选择后再由正式比较核对实际对象。
- 主进程分别从存储解析两侧可信配置，在投递前检查两侧配置锁并注入修订。引擎同时登记两侧配置使用期，源侧正在读取时也不能替换目标的地址或认证配置。
- 一个公共比较任务串行读取并关闭源、目标独立短会话，不借用查询标签的事务、临时表或 SQL 模式。每侧 SHOW CREATE/目录双读并核对完整定义；两侧不构成跨服务器事务快照。
- 最多 2 个活动比较，8 个短期快照，缓存合计 32 MiB。每侧原定义最多 2 MiB、结构项最多 4608，报告最多 12 MiB，单次预览最多选择 100 项。读取并发每个比较为 1，全局最多 2。
- 快照有效期 2 分钟。配置修订变化、断连、主动释放或退出后，旧快照不能生成新预览。预览仍仅代表读取时的定义，执行前目标及父表再次检查和可靠失败状态属于后续同步前提。
- 任意一侧关闭会取消整个公共任务。取消必须等待 KILL 后原命令真实终态和严格关闭，取消控制失败保持失败事实；不会把 KILL ACK 当成任务结束。任务记录只保存固定只读概要，不落盘默认值、注释、定义、SQL 或原始错误。

## SQL 预览支持范围

通用原始片段路径以同方言、同主次版本、相同 SQL 模式及相同实际字符集为基础。[跨系列路径](#mysql-与-mariadb-同步现有表)对已核对的属性独立生成目标 SQL。新增外键需交叉核对目标服务器的 InnoDB 原生目录与逻辑目录，再按该版本的规则比较名称。目录有权限缺口、超过预算或发现名称冲突时，整批停止生成。默认值及微秒值保留精确定义。

新增字段必须有已存在或已确认生成的前置字段，索引必须引用最终可用字段，外键必须有明确支撑索引。当前可生成项按删除旧外键、字段、索引的依赖顺序排列。任一所选项存在冲突、不支持或未确认时，整批 SQL 全部撤回；不会保留排在前面的删除语句。被阻止的新增项不能成为后续 SQL 的依赖。跨系列父表规则见[同步现有表](#mysql-与-mariadb-同步现有表)。

字段删除、类型、可空性及索引重建等受控操作见下文各对应章节。跨库父引用搬运、未知表选项以及其它未支持的跨系列变更仍会标为未生成。删除外键标为破坏性操作。预览提醒 ALTER 的隐式提交、锁表和重建表风险。

## 出向外键同步验证（2026-11-30）

macOS arm64 使用 Node.js 24.17.0 运行源码引擎，在 Server-200 上分别使用两个独占 MySQL 8.4.11 实例和两个独占 MariaDB 11.4.13 实例验证。预览之后由另一张表占用外键名称时，执行前拒绝并保留原外键。删除及新增各自返回已核验状态，独立客户端回读目标目录，确认目标原行和源外键保持。即使服务器默认关闭外键检查，目标有孤儿记录时仍拒绝新增外键。测试实例和临时隧道均已清理。Windows 及安装包专项待验。

## 首切片验证（2026-10-15）

全部命令只在指定普通克隆执行，使用其独立锁文件依赖与 Electron 运行时。没有本机 Docker、业务库读取或生产部署。

```powershell
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run schema-compare main-column-patches validation engine-structure-late-cancel
node scripts/build.mjs
node node_modules/@playwright/test/cli.js test tests/e2e/schema-compare.spec.ts
```

专项及关联回归：12 文件、95 项通过；完整单元回归：120 文件、2274 项通过；类型检查通过；源码构建通过（现有依赖纯注释和大包体积警告）。离线 Electron 3 项通过，使用回环临时端口的 MySQL 文本协议夹具，生产 preload、主进程校验、引擎路由、mysql2 驱动、比较、SQL 预览和原子保存均实际运行；只替换协议服务端与原生保存路径回答。另验读取中关闭、真实驱动连接释放及取消权限不足保持失败状态，截图在本克隆 `test-results`，未提交。

首次全量回归的临时目录原子重命名受 Windows 沙箱 EPERM 限制；沙箱外重新运行完整回归后 2274/2274 通过。离线协议夹具不验证服务器 DDL 语义。原模块历史实库记录也不算本轮接线版本已验。

## 由统筹安排的实库验收

需要 200 服务器上的授权隔离 MySQL 5.7、8.0、8.4，MariaDB 10.11、11.4 实例；另建议 MySQL 8.4 严格 TLS。每轮仅需一对随机隔离数据库、两张子表、一张父表与受限测试用户，不需要业务库权限。已有集成测试负责清理随机库。连接配置、密码及 TLS 文件仅由统筹注入，不复制主目录秘密。

```powershell
$env:DBARK_INTEGRATION_ENABLED = '1'
# 由统筹从授权测试配置设置本轮实例环境；不把凭据写到命令或日志。
node node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts tests/integration/schema-compare-read.integration.test.ts
```

该命令只覆盖历史读取矩阵。新接线的实库界面还需逐项核对：两连接同表配对、大小写、权限不足、读取中 DDL、元数据锁取消、任意一侧断连/配置保存、目标原定义不变和旧查询事务不受干扰。SQL 审查稿需在每个对应隔离内核中人工复核并单独执行验证；本轮不提供执行接口。最终安装包由统筹统一验收。

## 公共文件改动

`src/shared/contracts.ts`、`commands.ts`、`validation.ts` 增加三条公开命令；`src/main/index.ts` 增加两侧可信配置/修订接线；`src/main/taskPrivacy.ts` 增加固定任务概要；`src/engine/index.ts` 增加路由、复合任务取消和关闭接线，内部独立读取支持静默子任务事件；`src/renderer/App.tsx` 仅增加工具栏按钮和对话框挂载。未改覆盖表、全局版本、发行说明、CI 或依赖锁。

## 方言依据

- [MySQL 8.4 外键约束](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html)：外键的有序映射及索引依赖。
- [MySQL 隐式提交语句](https://dev.mysql.com/doc/refman/8.4/en/implicit-commit.html)：ALTER TABLE 的事务边界。
- [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)：字段、索引与外键相关语法。涉及版本差异仍需本轮对应内核验收，不能仅凭文档当作执行通过。

## 2026-10-16：命名空间复审修复

复现旧提交 2fceb2b 的三组 SQL：同连接同库跨表复制外键名称、字段 ID/id、索引 I/i；其中混合选择会出现先 DROP FOREIGN KEY 再执行确定冲突的 ADD。本次保留原始差异配对、名称及 unknown 展示，只在 SQL 生成层拒绝冲突，并在任一所选项未能生成时撤回整批脚本，逐项保留原因。窗口不会允许保存空语句批次。

字段、索引及 InnoDB 外键名按不区分大小写的命名空间检查，不受 lower_case_table_names=0/1/2 对库名/表名的规则替代。本轮支持的 MySQL 5.7/8.0/8.4、MariaDB 10.11/11.4 外键名都是库级唯一；MariaDB 12.1 起改为表级，但不在本轮支持范围。不会自动映射或重命名冲突对象。

每侧双读结束后通过同一可取消短会话执行一条固定 SELECT，校验连接编号并采集实际表名大小写规则。私有服务器摘要使用 MySQL UUID，或 MariaDB 的 hostname/port/server_id，排除账号及保存连接编号；摘要和原始服务器信息不进入公开报告。因此不同保存连接、不同账号指向同一实例时不能绕过已知源外键占名检查。MariaDB 元数据摘要采用保守识别，非全局唯一名称证明；旧快照无法证明身份时保留未确认项。

当前复用外键编辑器的全局目录核验，最多读取 1000 个外键头、32000 条字段映射，目录合计最多 4 MiB。仅对受支持服务器规则及受控名称核验最多 100 个候选。比较快照只保留候选判定。发送新增外键前再次核验所选名称，并在独立执行连接启用外键检查，由服务器检查父键和已有记录。

明确选中的出向外键删除可通过原目标确认流程随单条 `ALTER TABLE` 执行。确认区会提示将解除引用完整性约束。执行后从完整目标定义核对外键已移除，回读失败或定义仍保留该约束时显示待核对状态。

MySQL 8.0／8.4 和 MariaDB 10.11／11.4 支持在同一批选择中删除旧外键并新增不同名称的外键。SQL 审查稿、保存的 SQL 和执行确认使用同一条 `ALTER TABLE`，显式采用 `ALGORITHM=COPY, LOCK=SHARED`，执行连接保持外键检查开启。复制可能重建表并阻止并发写入。同名外键见[同步同名外键](#同步同名外键)。

Server-200 上的 MySQL 8.4.11 和 MariaDB 11.4.13 源码引擎验收均通过。批次包含一项旧外键删除、一项新外键新增、一项字段新增和一项索引新增。名称在预览后被占用时未发送 ALTER。目标服务器默认关闭外键检查且已有记录找不到新父键时，执行连接开启检查，服务器拒绝整个批次，目标原定义和数据保持。补齐父记录后重做比较，四项全部回读通过。两种服务器的同名重建探测均被拒绝并保留原定义。Windows 和安装包本轮待验。

本次只修改 M02 读取器、独立命名空间模块、预览生成器及其测试、说明，没有修改共享契约或主进程/引擎生命周期，没有合入统筹分支。

验证命令：

```powershell
node node_modules/vitest/vitest.mjs run schema-compare --reporter=dot
node node_modules/typescript/bin/tsc --noEmit
node scripts/build.mjs
node node_modules/vitest/vitest.mjs run --reporter=dot
node node_modules/@playwright/test/cli.js test tests/e2e/schema-compare.spec.ts
```

专项 8 文件、97 项通过；完整单元 121 文件、2307 项通过；类型检查和源码构建通过；离线 Electron 6 项通过。新增窗口流程实际选择冲突新增项与目标外键删除，确认原始差异仍在、整批无 ALTER 语句且保存禁用。单元覆盖五类目标版本、仅选新增/混合删除、同库不同表、跨库、双连接别名及不同账号、未知身份、三种表名大小写模式、字段/索引大小写和无冲突独立操作。

仍未在 200 隔离实库执行本次新增查询或 DDL，未验证真实内核命名冲突、不同操作系统/Unicode 名称比较、SSH/TLS 与最终安装包；不以离线版本参数化用例声称实库矩阵通过。

规则依据：[MySQL 外键名称](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html)、[MySQL 标识符大小写](https://dev.mysql.com/doc/refman/8.4/en/identifier-case-sensitivity.html)、[MariaDB 外键名称范围](https://mariadb.com/docs/server/ha-and-performance/optimization-and-tuning/optimization-and-indexes/foreign-keys)、[MariaDB 标识符大小写](https://mariadb.com/docs/server/reference/sql-structure/sql-language-structure/identifier-case-sensitivity)。

## 同步字段可空性

在「结构比较」勾选普通 InnoDB 字段的「可空性」差异，生成 SQL 预览并输入目标「库名.表名」确认。可以将字段设为允许 NULL 或改为 NOT NULL，同行的默认值和注释也可按来源定义同步。字段类型、顺序、编码及其他属性有额外差异时停止，最终主键中的字段保持非空。

改为 NOT NULL 时，执行连接先检查目标原有记录。发现 NULL 会指出对应字段，并停止发送 ALTER。预览和执行使用一条 `ALTER TABLE`，指定 `ALGORITHM=COPY, LOCK=SHARED`。任务连接保留原会话模式，并为复制启用严格模式、零值自增保护及外键检查。服务器在锁定复制时复核存量记录，预检之后新增的 NULL 也会使整条 ALTER 失败。完成后回读所选定义和约束。 [MySQL InnoDB DDL](https://dev.mysql.com/doc/refman/8.0/en/innodb-online-ddl-operations.html) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 分别通过整条操作链路，覆盖存量 NULL 拦截且两项差异均未生效、重新比较后的双向修改、原有自增零值和二进制数据、新记录的默认值和可空性。独立内核探针还确认了锁定复制自身会拒绝存量 NULL，并保留预设的下一自增值。用例见 `mysql-transfer-structure-sync-native.spec.ts`。MySQL 8.0、MariaDB 10.11、Windows 和安装包尚无本轮实测。

## 同步字段扩容

结构比较可以按来源定义扩大目标字段容量。支持增加 `VARCHAR` 或 `VARBINARY` 的长度、扩大同符号整数的存储位宽，以及扩大 `DECIMAL` 的精度。十进制数的整数位与小数位均须容纳原值。增加小数位时，回读可带额外的尾随零。字符集、排序规则和字段顺序仍按原定义核对。

执行前按目标实例和表的实际页大小、行格式及字段字符集，计算受影响的 BTREE 完整索引与各键部分的长度。索引超出上限或所需元数据不明确时，停止发送 ALTER。MariaDB 11.4.13 的实库探针观察到，直接扩大超限字段可使普通 BTREE 变成前缀索引，或使唯一 BTREE 改用 HASH。执行连接采用锁定复制、严格模式、零值自增保护、外键检查和唯一性检查，执行后回读原有索引定义。关联外键列不兼容时由服务器拒绝。 [MySQL InnoDB 限制](https://dev.mysql.com/doc/refman/8.0/en/innodb-limits.html) · [MariaDB InnoDB 行格式](https://mariadb.com/docs/server/server-usage/storage-engines/innodb/innodb-row-formats/innodb-row-formats-overview)

MySQL 8.4.11 和 MariaDB 11.4.13 的 macOS 源码桌面实测覆盖四种字段扩容、原有文本和二进制字节、无符号上界、高精度小数、扩大后新增记录、复合索引与唯一索引保留，以及索引超长时保持目标原定义。用例见 `mysql-transfer-structure-sync-native.spec.ts`。Windows、安装包和其它数据库版本尚无本轮实测。

## 同步字段缩容

勾选字段的类型差异，可按来源缩小目标 `VARCHAR` 的字符数、`VARBINARY` 的字节数、同符号整数的位宽，或 `DECIMAL` 的整数位数和小数位数。应用在目标表锁内用数据库原生表达式扫描存量值，只接收一个失败字段的标记。超长文本、超长二进制、超出整数值域或需要舍入的小数都会在发送 ALTER 前拦截。 [MySQL VARCHAR 尾随空格](https://dev.mysql.com/doc/refman/8.4/en/char.html) · [MySQL 精确数值计算](https://dev.mysql.com/doc/refman/8.4/en/precision-math-expressions.html) · [MariaDB DECIMAL](https://mariadb.com/docs/server/reference/data-types/numeric-data-types/decimal)

执行前按变更后的字段与索引校验键长度。现有索引的前缀超过新字段长度时，可一并勾选兼容的索引变更。缩容可能改变未选生成列的求值时停止预览。服务器以严格模式执行一条复制 ALTER，完成后回读所选定义和未选对象。保存的 SQL 审查稿需要在执行前另行核对存量值。

macOS 源码客户端在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了预览后写入的超界值拦截、原表定义和数据保留，以及缩容成功后的字符字节、整数边界、高精度小数、NULL 与索引回读。用例见 `schema-compare-column-reduction-native.spec.ts`。Windows、安装包及其他数据库版本待验。

## 同步精确数值类型

可同步普通字段的有符号属性，也可在整数与 `DECIMAL` 之间转换。应用持有目标表锁时，使用数据库的定点数比较实际值与新类型的上下界。减少小数位或转为整数时，还会检查必需保留的小数位。检查覆盖 `BIGINT UNSIGNED` 上界及超过 JavaScript 安全整数范围的值。 [MySQL 精确数值计算](https://dev.mysql.com/doc/refman/8.4/en/precision-math-expressions.html) · [MariaDB 比较类型转换](https://mariadb.com/docs/server/reference/sql-functions/string-functions/type-conversion)

有超界值或需要舍入时，应用会指出字段并停止该表的 ALTER。执行前按最终字段类型复核索引长度，转换后回读类型、索引和未选定义。存在可能改变求值的未选生成列时停止预览。

MySQL 把有符号 DECIMAL 转为 BIGINT UNSIGNED 时，复制步骤先使用有符号 64 位整数，因此单条 ALTER 的无损上限为 `9223372036854775807`。MySQL 由无符号 DECIMAL 转换时，以及 MariaDB 11.4.13 的同类转换，均可使用完整无符号范围。MySQL 添加 `DECIMAL UNSIGNED` 会返回弃用警告，应用精确核对这条警告，再按实际定义报告同步结果。 [MySQL 字段复制](https://github.com/mysql/mysql-server/blob/mysql-8.0.46/sql/field_conv.cc#L316-L320) · [MySQL DECIMAL 转整数](https://github.com/mysql/mysql-server/blob/mysql-8.4.11/sql/field.cc#L2838-L2844) · [MySQL 数值类型语法](https://dev.mysql.com/doc/refman/8.4/en/numeric-type-syntax.html)

MySQL 8.4.11 和 MariaDB 11.4.13 的 macOS 源码桌面通过了实库验收，覆盖符号与整数边界、小数位拦截、无符号上界、NULL 保留、索引回读以及 MySQL 弃用提示。用例见 `schema-compare-column-reduction-native.spec.ts`。Windows、安装包及其它数据库版本待验。

## 同步枚举与集合候选值

在「结构比较」勾选普通 `ENUM` 或 `SET` 字段的类型变化，可按来源新增、移除或调整候选值顺序。两侧使用相同的字段字符集和排序规则。应用锁定目标表，按旧枚举序号或集合位图扫描被移除的候选值，目标仍在使用时会停止该表的 ALTER。应用分别识别明确声明的 ENUM 空字符串和序号为 0 的历史无效值。 [MySQL ENUM](https://dev.mysql.com/doc/refman/8.0/en/enum.html) · [MySQL SET](https://dev.mysql.com/doc/refman/8.4/en/set.html) · [MariaDB ENUM](https://mariadb.com/docs/server/reference/data-types/string-data-types/enum)

调整顺序会改变 ENUM 的序号及排序、SET 的位图及文本顺序。复制 ALTER 按候选标签保留记录，执行前核对最终索引所需的字节数，完成后回读字段和未选结构。可能影响未选生成列求值时会阻止预览。 [MySQL 类型存储大小](https://dev.mysql.com/doc/refman/8.4/en/storage-requirements.html) · [MariaDB 类型存储大小](https://mariadb.com/docs/server/reference/data-types/data-type-storage-requirements)

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 上验证了候选标签重排、大小写等价旧值拦截、空字符串、NULL、SET 第 64 位、历史无效值与索引回读。用例见 `schema-compare-column-members-native.spec.ts`。Windows、安装包及其他数据库版本待验。

## 同步字段字符集与排序规则

在「字段」勾选字符集或排序规则存在差异的普通 `CHAR`、`VARCHAR` 或 `TEXT` 列。可以单独执行，也可与受支持的字段属性合并。列定义写明有效字符集和排序规则，执行前由目标编译目录复核配对。只勾选字段时，目标表默认设置和其他字段保持原样。

执行连接锁定目标表，核对入向及出向外键，并使用一条严格复制的 ALTER。跨字符集变更时，服务器在表锁内逐行检查转为新字符集再转回能否恢复原字节，同时检查目标类型的字符数或字节上限。应用只读取预检结果。按最终字段及索引定义核对键长度，可同时选择适用的前缀索引变更。存在不可转换值、超长文本或索引超限时，整条 ALTER 不会发送。[MySQL 字符集转换](https://dev.mysql.com/doc/refman/8.4/en/cast-functions.html) · [MariaDB CONVERT](https://mariadb.com/docs/server/reference/sql-functions/string-functions/convert)

目标按新规则重建受影响的主键、普通及唯一 BTREE 索引，并重算依赖的生成列。新规则造成唯一键碰撞或违反 CHECK 时，服务器拒绝整条 ALTER。回读核对实际列编码、索引、字段顺序及未选定义。

macOS 源码 Electron 在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了 `utf8mb4` 和 `latin1` 同字符集内同步、文本尾随空格及原始字节保留、复合唯一键和前缀索引、生成列重算、目标定义漂移、CHECK 拒绝及跨库入向外键拦截。用例见 `schema-compare-column-collation-native.spec.ts`。

同一用例也在 MySQL 8.0.46 与 MariaDB 10.11.19、MySQL 8.4.11 与 MariaDB 11.4.13 双向通过。覆盖 Latin-1 与 UTF-8 的文本往返、三字节 UTF-8 升级、TEXT 编码后容量、同批更新索引前缀，以及显式选择 MySQL 0900 或 MariaDB UCA 14 并核对最终列编码。失败场景保留目标原定义和记录。

同一用例还验证了 `latin1` 与 `utf8mb4` 双向转换，以及 `utf8mb3` 升级为 `utf8mb4`。覆盖预览后写入不可表示字符、`TINYTEXT` 转码后超限、缩短索引前缀后合并提交，以及转换后的默认值、尾随空格、NULL 和原有二进制列。Windows 与安装包尚待验收。

## 同步字段顺序

结构比较按双方共有字段的相对顺序识别变化，单侧缺列及多出的字段各自列为新增或删除。勾选要移动的字段及需要补建的列后，展开 SQL 预览中的「同步后的目标字段顺序」核对结果。

按来源顺序安排所选字段，锚定目标已有或本批新增的最近来源前置字段。没有可用前置字段时放在首位。未选的目标字段之间保持原有相对顺序。仅移动且整批不会造成实际顺序变化时，窗口会提示同时选择相关前置字段。

既有字段移位可和新增字段合并为一条锁定复制的 ALTER。纯移位复用目标字段的原定义，执行连接启用严格模式、零值自增保护、外键及唯一性检查。完成后核对预览中的整表字段序列和未选对象的定义。

MySQL 与 MariaDB 也可双向同步已核对字段的顺序。普通字段可在同一条 ALTER 内移动，同时同步受支持的类型、默认值、可空性或备注。应用锁定目标表后复核现有定义，执行后回读字段顺序及其它对象。目标账号需要 `LOCK TABLES` 权限。[MySQL ALTER TABLE](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html#alter-table-redefine-column) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table#modify-column)

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 通过 `mysql-transfer-structure-sync-native.spec.ts`。验证了部分选择、跳过未选的缺列、预览与实际序列一致、原文本和二进制值、复合索引、自增值 0 及预设的下一自增值 900。Windows、安装包及其它版本未纳入本轮实测。

跨系列实测覆盖 MySQL 8.0.46 与 MariaDB 10.11.19、MySQL 8.4.11 与 MariaDB 11.4.13 的双向同步。核对了预览后目标定义变化的拦截、独立移动自增列、移动同时同步默认值和补建字段、预览顺序回读，以及原有空值、二进制和下一自增值。用例见 `schema-compare-cross-family-native.spec.ts`。

## 同步生成列

在「字段」选择要补建的虚拟列或存储列，也可勾选已有生成列的表达式、备注或顺序差异。同步已有生成列时保留其存储方式、字段类型、编码及可空性。预览沿生成链核对依赖，目标缺少依赖列或同名生成列的公式不同会提示一并选择。可将依赖字段、生成列和关联索引合并进一条 ALTER。

应用会用独立字段目录核对源表达式与存储方式，锁定目标后再次核对定义。修改公式前还会检查被重算的字段及下游生成列是否参与已有外键。服务器以目标自己的记录计算新值并重建索引，发现重复键值或 CHECK 违规时拒绝整条 ALTER。应用随后回读生成列表达式、索引、最终字段顺序及未选定义。

macOS 源码 Electron 在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了缺失依赖拦截、JSON 表达式、链式列及索引同批新增、已有虚拟列和存储列重算、目标定义漂移及唯一键冲突拒绝。独立连接核对了旧字段、二进制值和下游生成结果。用例见 `schema-compare-generated-native.spec.ts`。

## 重建和移除二级索引

「结构比较」可勾选同名普通或唯一 BTREE 索引的定义差异，按来源重建目标索引，也可明确勾选目标额外的二级索引进行移除。变更使用同一条锁定复制的 ALTER，预览显示所选的移除和重建内容，并提示可能改变唯一性约束。

执行前按最终索引集合核对自增字段、入向与出向外键以及重建索引的键长度。入向目录核验覆盖跨库引用，要求目标账号及服务器能读取完整的原生和逻辑目录。会导致已有外键或自增字段失去支持索引时停止。新增外键的批量编排也核对父表最终保留的索引。

当新索引可能覆盖同一出向外键的未选支持索引时，系统会拦截操作，避免数据库自动移除未选的索引。将旧索引一起明确选为移除、且最终集合仍能支撑外键时，可以继续。 [MySQL 外键约束](https://dev.mysql.com/doc/refman/8.4/en/create-table-foreign-keys.html) · [MariaDB 外键约束](https://mariadb.com/docs/server/architecture/server-constraints/foreign-key-constraints)

执行会话启用外键和唯一性检查。将普通索引改为唯一索引时，目标已有重复值会由服务器拒绝整条 ALTER，回执会提示重复键值。提交后回读所选索引及未选对象的定义。

MySQL 8.4.11 和 MariaDB 11.4.13 的 macOS 源码桌面实测覆盖同名复合索引及父键索引重建、移除额外索引、自增零值保留、最后一个父键索引拦截、自动外键索引的显式选择，以及唯一索引遇重复值时的明确拒绝和原值回读。用例见 `mysql-transfer-structure-sync-native.spec.ts`。Windows、安装包及其它版本未纳入本轮实测。

macOS arm64 原生 MySQL 8.4.13（`macos15`）与 MariaDB 11.4.14（`osx10.23`）在 `lower_case_table_names=2` 下可执行索引、主键、字段移除及字段排序规则同步。执行前按服务器大小写规则匹配跨库入向外键，依赖列或支持索引仍被引用时停止。若同一条 ALTER 包含 CHECK 变更，应用同时核对原名的逻辑约束和小写的 InnoDB 原生表编号。两种原生库的双向桌面用例覆盖了大小写别名、预览后新增的外部引用、解除依赖后的混合变更和存量数据回读。[MySQL 大小写规则](https://dev.mysql.com/doc/refman/8.4/en/identifier-case-sensitivity.html) · [MariaDB 大小写规则](https://mariadb.com/docs/server/reference/sql-structure/sql-language-structure/identifier-case-sensitivity)

## 同步主键

在「结构比较」的「主键 / 索引」内勾选 `PRIMARY`，可为已有 InnoDB 表新增、更换或移除主键。更换主键时在同一条 ALTER 中移除旧键并新增来源主键，保留复合键的字段顺序。目标最终键必须使用完整普通的 `NOT NULL` 字段。若目标字段当前可空，可同时勾选该字段的非空变更。 [MySQL InnoDB ALTER 操作](https://dev.mysql.com/doc/refman/8.4/en/innodb-online-ddl-operations.html) · [MariaDB 主键约束](https://mariadb.com/docs/server/architecture/server-constraints/primary-key-constraints)

同批设置非空并新增或更换主键时，应用锁定目标后核对存量 NULL。执行前按最终键定义核对键长度及相关外键、自增支持索引。MySQL 会话启用 `sql_require_primary_key` 时会拦截移除主键。服务器检测到重复键值时拒绝整条 ALTER。成功后回读主键及未选对象。 [MySQL 主键策略](https://dev.mysql.com/doc/refman/8.4/en/server-system-variables.html#sysvar_sql_require_primary_key)

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 分别通过主键增删、复合主键更换、重复键与 NULL 拒绝、跨库外键及自增字段依赖拦截的实库验收。用例见 `schema-compare-primary-key-native.spec.ts`。Windows、安装包及其他版本的实库验收待补。

## 同步表备注

普通表备注以「表备注」类别下的 `COMMENT` 差异出现。可单独选中，也可与受支持的字段和索引差异一起预览并执行。来源没有备注时，选中差异会清空目标备注。只选字段或索引时，目标保留已有备注，普通备注差异自身不会阻止这些结构变更。

应用前交叉核对目标 `SHOW CREATE TABLE` 与 `information_schema.TABLES` 中的备注，并按实际字符编码和长度校验新文本。含引擎参数的注释继续保留原定义。执行后回读字面值、未选择的对象及其它表选项。单独同步备注时，可保留与来源不同的目标行格式等已知选项。

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了只同步字段时保留目标旧备注、备注与字段同批提交、中文引号和反斜杠及换行的精确回读，以及清空备注后保留目标数据和原行格式。用例见 `mysql-transfer-structure-sync-native.spec.ts`。Windows、安装包及其它版本未纳入本轮实测。

## 同步表默认字符集与排序规则

在「表选项」勾选 `DEFAULT CHARACTER SET`，可将来源的默认字符集与排序规则同步到目标。预览列出完整配对，执行前会核对 `SHOW CREATE TABLE`、目标当前目录及目标支持的排序规则。该选项影响以后未显式指定编码的新字段，已有字段继续使用各自实际的编码。

可单独同步，也可与表备注、受支持的新增或修改字段一起提交。只变更表级设置时使用 `ALGORITHM=INPLACE, LOCK=NONE`。同批新增或重述字段时，SQL 显式写出该字段的实际字符集及排序规则。提交后回读表默认编码、所选对象和未选字段定义。[MySQL ALTER TABLE](https://dev.mysql.com/doc/refman/8.4/en/alter-table.html) · [MariaDB ALTER TABLE](https://mariadb.com/docs/server/reference/sql-statements/data-definition/alter/alter-table)

macOS 源码 Electron 在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了字符集切换、同字符集下切换排序规则、预览后目标变化时拒绝执行，以及字段、备注与默认编码同条提交。独立连接核对原文本和二进制字节、原列编码、未选表选项及后续新增字段继承情况。用例见 `schema-compare-default-encoding-native.spec.ts`。Windows 和安装包尚待验收。

同一用例在 MySQL 8.0.46 与 MariaDB 10.11.19、MySQL 8.4.11 与 MariaDB 11.4.13 双向通过。验证了同名配对、MySQL 0900 与 MariaDB UCA 14 规则的显式替代、更换替代项后撤销旧预览，以及目标表和后续新字段回读采用所选原生规则。

## 同步 InnoDB 行格式

在「表选项」勾选 `ROW_FORMAT`，可同步 `DYNAMIC`、`COMPACT`、`REDUNDANT` 与 `COMPRESSED` 的实际行格式。比较读取表目录中的有效格式，压缩表还从 InnoDB 原生目录读取实际块大小。压缩目标需具备可用的独立表空间和兼容的页大小。取消压缩时同时清除旧的压缩块设置。[MySQL 压缩表](https://dev.mysql.com/doc/refman/8.4/en/innodb-compression-usage.html) · [MariaDB 压缩行格式](https://mariadb.com/docs/server/server-usage/storage-engines/innodb/innodb-row-formats/innodb-compressed-row-format)

可单独执行，也可与受支持的列、索引及表默认编码合并。应用锁定目标并核对最终索引，在严格模式下执行一条复制 ALTER。目标索引超出新格式上限时停止发送。服务器发现目标记录无法放入新格式时会拒绝整条 ALTER。执行后回读实际行格式、压缩块和未选结构。[MySQL InnoDB 限制](https://dev.mysql.com/doc/refman/8.4/en/innodb-limits.html)

InnoDB 有时会在重建后把原块大小显示为索引上的 `KEY_BLOCK_SIZE` 提示。比较依据表的实际压缩块，并继续核对索引键列、前缀、方法和其他属性。[MySQL 压缩选项](https://dev.mysql.com/doc/refman/8.4/en/innodb-compression-usage.html) · [MariaDB 建表选项](https://mariadb.com/docs/server/server-usage/tables/create-table)

macOS 源码 Electron 在 MySQL 8.4.11 和 MariaDB 11.4.13 验证四种行格式、隐含的实际格式、调整及清除压缩块、目标定义漂移、索引超限拦截、联合重建前缀索引和存量行过大拒绝。另核对了原文本、二进制值、编号 0、自增计数及未选备注。用例见 `schema-compare-row-format-native.spec.ts`。

同一用例也在 MySQL 8.0.46 与 MariaDB 10.11.19、MySQL 8.4.11 与 MariaDB 11.4.13 双向验证。压缩前精确核对目标表的原生目录名称，压缩后按目录回读真实块大小。实库确认目标缺少目录权限或 MariaDB 禁止写入压缩表时会在提交前停止，原表定义和记录均保留。

## 同步表级 CHECK

「检查约束」类别按准确名称列出表级 CHECK 的表达式和生效状态差异。可选中新增、重建或移除，也可与受支持的字段、索引等差异合并为同一条 ALTER。MySQL 可单独同步生效状态。列内检查和无法准确定位的约束保留原定义供查看。

应用前按真实目标目录核对约束名称、原表达式及生效状态。MySQL 的 CHECK 名称使用库级命名空间，同实例同库的源名已占用时拦截直接新增。MariaDB 的执行连接会开启检查约束。服务器校验现有数据，校验失败时拒绝整条 ALTER，回执显示约束冲突。执行后回读目录中的 CHECK 和未选对象定义。

MySQL 8.4.11 和 MariaDB 11.4.13 的 macOS 源码桌面实测覆盖存量违规时原定义和数据保留、修正后同批重建、新增及移除检查约束、补建字段、自增零值、NULL 和后续写入检查。MySQL 还验证了目录中的停用状态及停用后的写入。用例见 `mysql-transfer-structure-sync-native.spec.ts`。Windows、安装包及其它版本未纳入本轮实测。

## 删除目标多余字段

在「结构比较」勾选目标多出的字段，查看 `DROP COLUMN` 和同步后的字段顺序，输入准确的「库名.表名」确认。同步将永久删除选定字段的存量值，支持同一条 ALTER 补建新字段，并按明确选择移除或重建受支持的关联索引及约束。该操作也适用于受支持的 MySQL 与 MariaDB 双向结构同步。

预览按最终结构检查索引、生成列、默认表达式和 CHECK。仍依赖该字段的对象会阻止整批生成 SQL。执行连接通过 `LOCK TABLES ... WRITE` 锁定目标表，复核目标定义、跨库入向及出向外键和触发器目录。账号需要锁表及完整读取依赖目录的权限。目标表有触发器时停止提交。视图和存储程序等表外引用需在确认前核对。

单次提交使用 `ALGORITHM=COPY, LOCK=SHARED`、严格 SQL 模式、零值自增保护、外键和唯一性检查。执行后回读删除结果、目标字段顺序和未选对象定义。

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了未选索引和 CHECK 依赖的预览拦截、跨库入向外键拦截、预览后新增触发器拦截，以及清理依赖后合并删除字段和补建新字段。回读确认原自增零值、二进制值和未选索引均保留。用例见 `mysql-transfer-structure-sync-native.spec.ts`。Windows、安装包及其它版本尚待验收。

跨系列验收覆盖 MySQL 8.0.46 与 MariaDB 10.11.19、MySQL 8.4.11 与 MariaDB 11.4.13 的双向同步。每个方向验证了独立删索引、保留依赖时拒绝删列、清除依赖后同批删列及重建索引，以及空值、字节、自增零值和下一自增值的实际回读。用例见 `schema-compare-cross-family-native.spec.ts`。

## 同步同名外键

勾选「外键」类别中的同名定义变化，可同步子字段、引用的父表与父字段、删除动作及更新动作。MySQL 8.0／8.4 和 MariaDB 10.11／11.4 的预览会列出两条 ALTER。名称、支撑索引及引用映射须可核验，批量同步按新的父键依赖确定顺序。

1. 锁定目标和涉及的父表，复核定义及名称目录。第一条 ALTER 保持外键检查开启，在同一条语句中移除旧约束、以临时名称新增目标约束，同时提交其它已选变更。存量记录违反新约束时，服务器拒绝这一整条 ALTER。
2. 回读临时约束的字段顺序、引用和动作，确认原名称可用。第二条 ALTER 以原名创建相同的新约束并移除临时名称，完成后回读选中的变更和其它对象。

两条 ALTER 分别提交。第一条成功而恢复原名未能确认时，回执列出临时外键名。重新比较目标后，如果临时外键仍是实际有效的约束，可明确选择新增原名外键和移除临时外键，在同一条 ALTER 中完成恢复。两步使用独立结构会话，保持外键与唯一性检查开启，目标表和涉及的父表在执行期间暂停写入。

macOS 源码桌面在 MySQL 8.4.11 和 MariaDB 11.4.13 验证了复合外键改指向、存量孤儿记录拦截、第一条失败后原定义及数据保留、批量先补建父键后同步子表，以及原名恢复后对级联更新、删除置空和无父记录写入的约束效果。内核探针验证第一条成功后父子表的并发写入仍被阻止。单元测试覆盖恢复原名失败后的回执及临时外键保留。Windows、安装包及其它版本尚待验收。

macOS arm64 原生 MySQL 8.4.13（`macos15`）和 MariaDB 11.4.14（`osx10.23`）在 `lower_case_table_names=2` 下也可核对结构同步的外键占名。逻辑目录保留库表拼写。MariaDB 的 InnoDB 头和 ID 使用小写子库名，头中的子表名同样为小写。应用按服务器规则定位目标库，再比较约束名。四套目录必须完整吻合，库、表、列和约束名须符合已验证的 ASCII 范围。两种原生数据库的双向桌面测试覆盖不同大小写的占名冲突、添加和同名替换、存量孤儿拦截、SQL 另存及外键动作回读。[MySQL 大小写规则](https://dev.mysql.com/doc/refman/8.4/en/identifier-case-sensitivity.html) · [MariaDB 大小写规则](https://mariadb.com/docs/server/reference/sql-structure/sql-language-structure/identifier-case-sensitivity)
