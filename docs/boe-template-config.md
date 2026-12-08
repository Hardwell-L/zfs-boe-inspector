# ZFS 单据模板配置查询参考

本文将 `boe-template-config` Skill 转换为可供插件检索的独立 Markdown 知识文档，覆盖配置属性、数据源、字段联动、校验规则、设计器入口、数据库结构及排查案例。

- 转换日期：2026-10-30。
- 来源：`/Users/mac/Documents/work/project/公共/boe-template-config`。
- 来源入口版本：`SKILL.md` 同时记录 `2.10.0` 与 `18`，保留此事实，不合并为新版本。
- 内容范围：入口工作流经过文档化整理，8 份知识与参考文件的技术正文合并收录；移除 Skill 自我维护指令，统一标题层级和文内引用。
- 适用边界：这是配置查询知识文档，不是插件配置文件或已接入插件的证明。原资料中的“实证”“当前”“线上”均指原文所列环境和日期，本次转换未连接数据库、运行接口或重新验证历史源码。
- 使用方式：插件支持 Markdown 知识文件时，可将本文件作为检索资料；具体导入入口、分块和索引配置以目标插件能力为准。

## 查询索引

| 查询问题 / 关键词 | 对应章节 |
|---|---|
| fieldCode、areaCode、dataSource、prev、trans、nextField、ajax、requestUrl | [配置术语与属性速查](#terms) |
| zip、JSON、template、sysBoePageTemplateDTO、最新版本 | [模板 JSON 结构与解析](#structure) |
| 前置字段、级联清空、联动赋值、默认值、show、computed、calculate、extendConfig | [字段联动、默认值与持久化](#linkage) |
| CHECK_CONTENT、controlType、controlNodeType、validateRules、DATEDIF | [校验规则配置](#validation) |
| 单据设计、保存发布、属性面板、LOV 配置、查询条件、弹窗结果列 | [单据设计器配置入口](#designer) |
| spareField、spareSN、sys_boe_field、GROUP_ID、uniqueKey、父模板、delta | [数据库配置与父子模板](#database) |
| 字段丢值、校验误报、字典显示码值、默认值回填、付款账号未更新 | [问题排查与历史案例](#troubleshooting) |
| 字段清单、区域基础属性、区域高级属性、存储方案 | [字段及区域配置设计稿规范](#field-document) |

## 数据源查询配置速查

| 配置项 | 查询时的含义与检查点 |
|---|---|
| `dataSource` / `dataSourceId` | 数据源配置及标识；配置可能为 JSON 字符串，先识别类型再解析。 |
| `requestUrl` / `ajax` | 原资料记录了不同消费链路，不能视为可互换；默认值回填尤其要检查 `requestUrl`。 |
| `config` / LOV 配置 | 查询弹窗的查询条件与结果展示列；以实际模板和设计器导出内容为准。 |
| `prev` | 请求参数名映射到单据字段路径，例如 `{ "empId": "boeHeader.employeeId" }`；参数名必须由实际接口支持。 |
| `static` | 静态过滤条件；`^` 多值等含义须结合接口实现确认。 |
| `fieldSet` / `rowKey` / `labelCode` | 取值映射、行主键、显示名字段；显示名缺失可能导致查看态显示原始码值。 |
| `trans` / `nextField` | 查询结果向当前行转换赋值，以及当前行字段向目标区域传值。 |
| `tabs` / `extendConfig` | 多页签可各有独立查询配置；扩展配置可能覆盖顶层配置。 |
| `fastCode` / `lovKey` | 字典编码或 LOV 查询标识；不要将字典级联过滤与普通接口过滤混为一谈。 |

## 资料冲突与查询边界

下列条目在来源中存在矛盾或环境差异。相关章节保留原记录供追溯，插件检索命中时应同时参考本表，不能直接当作通用实施规则。

| 主题 | 来源差异 | 查询与实施边界 |
|---|---|---|
| “存入缓存”与 `extendMap` | 早期案例描述“存入缓存不落 MongoDB”；后续持久化分析要求 `fieldClassification=extendMap` 保存扩展值。 | 必须核对目标版本提交、保存、显示、校验四条链路，不能仅凭界面名称判断持久化。 |
| 同字段记录跨区域绑定 | 联动知识要求每区新建记录、禁止共享 field_id；2026-10-26 落库参考记录唯一约束，并要求复用预置记录、允许跨区共享。 | 先核对目标库唯一约束及模板导入/合并实现；两种记录不得混用为统一建字段规则。 |
| 备用字段启用及占用 | 联动知识以 FIELD_TYPE 为空或禁用判定未占用；落库参考末尾将 FIELD_TYPE 为空且 VALIDITY_FLAG=0 写为占用判定。 | 该描述有歧义；结合字段类型、状态、引用及实际物理列重新核查。历史空闲数量不能直接复用。 |
| 备用字段范围 | 联动知识限制 S1~100；落库参考记录行表有 S1~150。 | 按目标区域、物理表和系统版本确认范围。 |
| boeBlock 映射 | JSON 参考示例将 BB002 写作附加区；联动及落库资料使用 BB002 行表、BB008 附加区。 | 按目标集团字段定义和实体表映射核对，不根据冲突示例分配字段。 |
| 设计器属性对应 | UI 参考将“扩展配置”指向 extendMap、单据规则指向 checkRule；其他资料分别使用 extendConfig、sysBoeCheckRuleEntities / boeHeader.validateRules。 | UI 记录用于找入口；准确 JSON 键以目标导出结构及消费代码为准。 |
| 区域名称 | 术语表称区域对象无 areaName；结构参考说明部分模板有此属性。 | 检查实际对象，缺失时再按 id 关联 sysBoePageList.boeBlockViewName。 |
| DATEDIF 修复范围 | 历史案例断言配置侧无法绕过。 | 该结论只保留为案例记录；目标版本是否支持直接日期比较或其他表达式需单独验证。 |

原文中的数据库地址、集团编号、源码行号、Windows 路径、memory 名称和 `tmp_cssc*` 脚本均为历史环境线索，不表示当前环境可用或已授权执行。本文描述的发布、写库与导入流程仅供查阅。

## 模板查询与问题定位流程

1. 确认单据类型 `boeTypeCode`、集团 `groupId`、模板版本，以及区域和字段编码。
2. 读取 zip / JSON，处理 BOM 和内嵌 JSON 字符串。直接查库时，区分完整导出包与 template 区域数组。
3. 列出全部同名区域/字段实例，结合 `areaType`、`uniqueKey`、条件和扩展配置确定实际生效项。
4. 按问题分别追踪数据源入参、`trans`、`nextField`、默认值、公式、校验及持久化链路。
5. 输出确切位置（区域 + fieldCode + uniqueKey（有则提供）+ 属性）、证据、待验证项及修复建议。

原 Skill 提供可选解析脚本，位于来源目录 `scripts/boe_template_parser.py`。脚本未嵌入本文，以下命令需在原 Skill 目录执行；单独导入本文不会获得脚本运行能力：

```sh
python scripts/boe_template_parser.py <zip或json路径> [--field 字段码] [--area 区域码] [--search 关键词]
```

以下章节保留原技术资料中的日期、环境、案例及限制。各节的“来源文件”用于追溯，不要求插件访问这些原文件才能阅读正文。

<a id="terms"></a>

## 配置术语与属性速查

> 来源文件：`knowledge/terminology.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

### 核心词汇

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| areaCode | 区域编码 | 如 boeHeader/boeHeaderChild/zfsBoePayments |
| areaName | 区域名称 | 模板区域对象无此属性，中文名在 sysBoePageList.boeBlockViewName，按 id 关联 |
| areaFields | 区域下的字段集合 | 字段对象约 100 个属性，多数可望文生义 |
| dataSource | 数据源配置 | JSON 字符串，含 requestUrl 查询接口、fieldSet 取值映射、config 弹窗展示列/查询条件、prev 入参、static 静态过滤条件、trans |
| ajax | 数据源请求地址（级联/select 选项链路） | 与 requestUrl 是**两条不同消费链路**：field.ajax 被级联重查（billPrevField.js:211）、select 选项（initOptions.js:70）、selection.js 消费；**默认值回填 defaultData.js:335 只认 field.requestUrl**，缺失时 fallback `base/lov/findDatas`——配了 ajax 不覆盖默认值回填（DSFYBXD 岗位字段案例） |
| prev | 前置字段 | 本字段查询数据源时的入参来自哪些区域哪些字段，如 {"deptId": "boeHeader.employeeDeptId"} |
| trans | 字段转换 | 把数据源接口查询到的字段（from）转换赋值给当前单据行的字段（to），如 {"from":"unitedCode","to":"bankUnitedCode"} |
| nextField | 后置字段 | 把当前单据行的字段值赋值给某个区域的某个字段（跨区域联动）；值可为字符串（单目标）或数组（多目标），如 {"vendorId": ["zfsBoePayments.vendorId","boeHeader.vendorId"]} |
| prevField | 前置字段属性 | 字段级属性，prev 的反向声明 |
| tabs | 多页签字段 | 一个字段多个 tab（如收款方分"员工/供应商"页签），每 tab 独立配置 static/requestUrl/trans |
| calculate | 计算公式 | condition 条件 + formula 赋值 AST，如按核算主体带出默认付款账户 |
| fastCode | 数据字典编码 | select 类字段用 |
| lovKey | LOV 弹窗 key | |
| rowKey | 数据源行主键 | |
| isClear | 输入框可清空按钮（clearable） | billField.vue `:clearable="field.isClear !== false"`；用户点清空触发 change，级联清空由 prevObj 机制随之触发，isClear 本身不是级联开关 |
| fieldClassification | 字段分类 | extendMap 扩展字段 / spareField 备用字段 |

### 2026-08-24 用户教授 + 实证补充词汇

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| show | 动态显示公式（字段级/区域级） | 结构 `{method:"every", action:"="/"<>", conditions:[{code:"区域.字段", value}]}`，value 可引用变量如 `${cost.useCurrencyCode}`；区域级 show 控制整个区域显隐 |
| computed | 计算公式表达式 | 字符串模板，如 `"${cost.useCurrencyAmount}*${cost.rateValue}"`，与 calculate（condition+formula AST）是两种计算配置 |
| areaType | 区域类型 | `temp`=模板区（前端写死逻辑，如发票区、汇总区）、`form`=表单区（配置驱动）。两个 cost 区域靠它区分，不能只按 areaCode |
| uniqueKey | 字段/区域唯一键 | 同区域同 fieldCode 多条配置靠 uniqueKey 区分，是精确定位字段的键 |
| summaryConfig | 汇总区配置 | 区域级属性，`["areaCode.fieldCode", ...]` 维度串；空或 ≤1 条时走前端默认汇总 |
| systemBoeFieldMap / boeFieldMap | 导入导出 ID 翻译字典 | k:导出环境 fieldId，v:`fieldCode^boeBlock`（^ 即 DELIMITER_ANGLE）；systemBoeFieldMap=GP00 系统字段，boeFieldMap=集团自定义字段。liquibase 导入（InsertBoeConfigImpl）据此把 fieldId 翻译成目标环境 sys_boe_field.id，再对 template 字符串整体 replace |
| onAccountFlag | 是否挂账 | 支付区字段，切换收款账户两组配置（=0 / <>0） |
| DETAILS_FILLING | 报账模式-明细填报 | boeHeader.reimbursementMode 的值，切换发票区/费用明细两个 cost 区域 |
| extendConfig | 扩展配置（配置覆盖） | 字段级属性，JSON 字符串/对象。**渲染时其中配置的内容覆盖字段同名配置**（设计器定义为"字段个性化配置, 可覆盖默认配置"）。GX14 中用于覆盖 tabs（含 requestUrl/prev/static）和 labelCode；也是自定义 KV 扩展位（search 搜索开关、chooseType 选择历史、CLBTType 交通类型标记、treeFlag 树形开关、trans 追加转换） |

### 2026-08-25 用户教授 + 源码溯源补充词汇

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| calculate | 计算公式 | 规则数组 `[{condition, formula:{ast}}]`，条件按序判断，**首个满足的规则生效**；前后端都有实现（前端 getComputeResult.js/getCalculateValue，后端 BoeCalculateProcessor.calculate）。优先级高于 computed |
| computed | 拓展公式 | 纯前端字符串表达式。语法：`${area.field}` 行值（同区域当前行/跨区域第 0 行）、`${area.field:分组}`/`${area.field.001}` 分组汇总、`${area}` 区域汇总；算术解析器求值（getComputeResult.js getComputedValue） |
| ignoreCalculate | 不再计算 | 字段勾选后按行存 zfs_boe_field_formula（boe/zfsBoeFieldFormula/saveDTOList），该行此字段不再被公式重算（人工改值保护） |
| linkage | 联动赋值 | 字段编码数组，如 `["ccId","standardCurrency"]`。本字段触发 trans 时，数组内字段用 trans 得到的值调各自数据源，触发各自的 trans/nextField。设计器限制：只有 trans 目标含同区域其他字段时才可被选为联动赋值 |
| requireSet / edit / show | 动态必填/动态编辑/动态展示 | 三套同构条件公式（method/action/conditions），经 NANDgate 求值 |
| defaultInit | 默认值 | 普通字段直接赋值；日期字段配合 defaultOptionConfig='custom' 时作为自定义日期 |
| defaultLabel | 显示名默认值 | 赋给 labelCode 字段 |
| defaultOption | 默认选项值 | select 直接赋值；table 类型配合 defaultOptionConfig='custom'，经数据源接口回填 |
| defaultOptionConfig | 默认值类型 | `variable` 变量 / `custom` 自定义 / `now` 当前日期（日期字段） |
| defaultValueOptions | 变量默认值选择 | defaultOptionConfig='variable' 时生效：CREATEBY 制单人/EMPLOYEE 申请人/POST 岗位/VENDORS 客商/CC 成本中心/operationTypeId 业务类型等，取自 boeHeader（defaultData.js parseVariableValue） |
| editLineByNotItself / delLineByNotItself | 行权限 | 是否允许编辑/删除**非本人创建的行** |
| isGenVoucher（三级） | 凭证生成开关 | 单据类型级=该单是否生成凭证（=0 是，是区域级生效的前提）；区域级=该区域是否生成凭证；字段级=历史遗留，已无用 |
| voucherServiceName | 凭证生成 bean | 空=用凭证通用抽象生成类；非空=该单有特殊凭证生成类 |
| static 的 ^ 与 _EQ | 过滤操作符 | `^` 拼接多个值 -> 数据源 SQL 里 IN 查询；`_EQ` 精确查询 |

### 2026-08-25 追加词汇（校验取数链路排查）

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| 存入缓存 | 字段级勾选配置 | 勾选后字段值不落 MongoDB，页面回显为空（JOEONE64 纳税人识别号案例：MongoDB 空、页面显示"无"）；但校验规则/计算公式经"单据信息查询方法"源头直查，仍能取到值，造成"页面为空却校验报错"的错位 |

### 2026-08-26 追加词汇（校验规则函数计算引擎，源自 DATEDIF 案例）

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| 校验规则 | 单据设计-表单属性里的规则配置 | 结构：优先级 + 触发条件（如"申请明细-接待项目包含商务招待"）+ 校验内容（函数表达式，如 `DATEDIF(申请明细-接待日期,主表区-申请日期,"d")≤0`）+ 控制方式（禁止/警告）+ 控制节点（提交/同意/驳回）+ 提示语 |
| 函数计算引擎 | 校验内容/计算公式中函数表达式的后端求值体系 | 链路：BoeCheckRuleProcessor（校验规则处理）→ BoeExpressionFormulaService（表达式求值）→ `*CallService.java` 系列函数实现（均 extends AbstractCallExpressionService）。源自需求 story=1282678【AI报销】支持读取计算公式 |
| DATEDIF | 日期差值函数 | `DATEDIF(开始时间,结束时间,单位)`，单位 y/M/d/h/m/s；**当前实现取绝对值**（DateDifCallService `Math.abs(endDate.getTime()-startDate.getTime())`），差值永不为负 → 不能用于"不得早于/不得晚于"方向性校验；其他函数：YEAR/MINDATE/MAXDATE 等 |
| DateDifCallService | DATEDIF 的后端实现类 | zfs-cloud 源码；需求文档只举正例未定义负差值取值，开发自选了绝对值语义（案例 3 根因） |

### 2026-08-26 追加词汇（审批必填校验 + extendMap 持久化机制，源自案例 4）

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| 审批必填校验 | 审批同意时的后端必填拦截 | 链路：approvalApproved/submitApprovalBoe(action=101, checkRule=Y) → checkRule() → fieldRequiredStateCheck()；报错文案 key=abstractBoeFormCoreServiceImpl.fieldRequiredStateCheck.01（"必填字段未填：{0}，请进入单据详情页补充"），字段名=区域名+字段名无分隔符拼接 |
| 组件权限必填（requiredState） | FMC 流程审批节点上配置的字段级必填 | getAuthInfoByNodeName 按节点名+taskId 返回字段清单，requiredState=1 即必填；与模板 isRequire/requireSet 无关且优先——审批"必填字段未填"报错要查流程节点组件权限配置，不是模板 |
| fieldClassification（存入缓存/存入备用/存入主表） | 字段值持久化路由开关 | 前端提交 getSubObject 只把 extendMap/spareField 分类的字段归组；无分类字段留 JSON 顶层，后端 DTO 反序列化（DisableFieldSmartMatch）**静默丢弃**。无关系列的扩展字段（如 eKind/email/titleType/autoInvoicingFlag）必须配 extendMap 否则值永不持久化 |
| extendMap 三级取值 | 校验/计算引擎的统一取值次序 | FetchBoeDataUtils.getFieldValueByLineData：顶层 fieldCode → extendMap.fieldCode → spareField.fieldCode |
| 显示链路 vs 校验链路 | 审批页两套取数 | 审批页显示：fsc/fscboebase/getBoeDetailById → op 的 opboeheader/getBoeInfo（op 侧 doPreview）；审批校验：boe-core checkRule → doPreview 重建（boe 侧关系表+boe MongoDB extendMap）。两库不同源，可分叉 |
| SAP 外推取值 | 开票单推 SAP 的字段来源 | BillingApplicationOutpushService 从 boeHeader.extendMap 读 eKind/autoInvoicingFlag，缺失时兜底 eKind="00"/autoInvoicingFlag="0" 静默推默认值 |

### 2026-08-26 追加词汇（liquibase 配套脚本类，模板改造配套）

| 术语 | 含义 | 备注/示例 |
|---|---|---|
| InsertDictImpl | 系统编码初始化脚本类 | `cn.ztessc.liquibase.custom.modules.base.InsertDictImpl`；数据源类型为 fastCode 的须先跑 |
| InsertDataSourceImpl | 数据源初始化脚本类 | `cn.ztessc.liquibase.custom.modules.base.InsertDataSourceImpl`；须在字段脚本之前（选择类字段要绑数据源） |
| InsertSysBoeFieldImpl | 单据字段初始化脚本类 | `cn.ztessc.liquibase.custom.modules.base.InsertSysBoeFieldImpl`；新增/修改 boe 字段 |
| 配套脚本顺序 | dict → dataSource → boeField → template | 模板导入前目标环境缺字段/数据源时按此顺序先落库，再导模板 zip |
| 字段编码规则（critical） | 新增字段无 fieldCode 时 | 配置文档未明确字段编码→必须用户提供，AI 不得编造；所给编码在单据相关表不存在→必须问用户"表新建字段 or 存入缓存(extendMap)" |
| InsertBoeConfigImpl | 模板导入脚本类 | cn.ztessc.liquibase.InsertBoeConfigImpl；按 zip 里 sysBoeTypeDTO.id（非空=UPDATE，会逻辑删基准的 page/field 并删校验/控制规则）+ boeTypeCode 匹配目标环境回填 id，决定新增还是覆盖 |
| boeTypeId | 单据类型主键（sys_boe_type.id） | 新模板必须改掉基准模板的 boeTypeId（置空或换新值），否则导入走 UPDATE 分支把基准模板整体覆盖摧毁 |
| 多语言 id/pid | sys_boe_type_language 行的 id 和 pid | 新模板语言行沿用基准的 id/pid 会指向/冲突基准记录，须换新值 |

### 其他可望文生义的字段属性（速查）

isShow/isEdit/isRequire（显示/编辑/必填）、appShow/appEdit/appDisabled（移动端）、isApproveShow/isApproveEdit（审批节点可见可改）、isAuditEdit、importCode/importHidden/importType（Excel 导入）、formRequire/formShow、linkage（联动）、relateAssignment/relateScheme、default/defaultOption/defaultValueOptions（默认值）、maxLength/max/min/maxDate/minDate、placeholder、colspan、fieldType（table/select/text/amount/tabs）、labelCode（显示名对应字段）。

<a id="structure"></a>

## 模板 JSON 结构与解析

> 来源文件：`reference/json-structure.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

### 文件形态

- 导出 zip 内是**单个无扩展名文件**，文件名 = 单据类型码（如 DGRCFYBZ = 对公日常费用报销单）。
- 文件本体是 **UTF-8 JSON**（可能有 BOM）。
- 也可能直接拿到 .json 文件，处理方式相同。

### 顶层结构（9 大块）

| 键 | 含义 |
|---|---|
| sysBoeTypeDTO | 单据类型定义（约 44 个属性：boeTypeCode/boeCode/boeCategory/boeClassify/isBudgetControl/isCreateLdg/voucherServiceName/fromSystem/languages 单据类型多语名称等） |
| sysBoePageList | 页面区块列表（boeBlock 区域编码 + boeBlockViewName 区域名称，id 与 template 区域关联） |
| sysBoePageFieldList | 页面字段配置平铺列表（含 extendParams 计算公式、fieldClassification、orderNumber 等） |
| sysBoeCheckRuleEntities | 校验规则。字段：priority（优先级/行号）、checkContent 与 remindTitle（均为 `{content 展示文本, code 模板串, ast}`，AST 与 calculate 同引擎：RelationalExpression/fieldLiteral/StringLiteral 等节点）、controlType 001阻断/002提示、triggerCondition `{form: or>and>条件元素, content}`（operator：isNotNull/contains 等，compareValue 多值 ^ 拼接）、controlNodeType（01提交^02同意^03驳回，默认 01^02）、version。**发布时同时冗余序列化进模板 boeHeader.validateRules** |
| sysBoeFieldControlRuleEntities | 字段联动控制规则。结构：controlField（控制字段对象数组，含 fieldCode/fieldName/dataSourceId 等）-> affectField（数组，每项 `{condition: {form 条件组}, tableData: [{areaCode, areaName, areaFields: [{fieldCode, fieldName, isShow, isEdit, isRequire}]}]}`，isXxx 取值 **1=开启 / 2=关闭**）-> allAffectField（受控字段拼接清单，^ 分隔）。**发布时编译进受控字段的 formShow/formEdit/formRequire 属性**（`[{condition, code, flag}]`，flag 1/2） |
| sysBoeVerifyEntities | 核销校验规则（可能为空） |
| sysBoePageTemplateDTO | 模板主体（template 内嵌区域结构、templateVersion、version、创建人） |
| dataSourceMap | 数据源清单（id → 名称） |
| boeFieldMap / systemBoeFieldMap | 导入导出 ID 翻译字典（fieldUniqId -> fieldCode^BBxxx，BBxxx 为区块编号）。systemBoeFieldMap=GP00 系统字段，boeFieldMap=集团字段。仅供 liquibase 单据配置导入（InsertBoeConfigImpl）跨环境翻译 fieldId/dataSourceId，与运行时渲染无关 |

### 模板区域结构（sysBoePageTemplateDTO.template）

template 是区域数组（典型 12 个），每个区域对象：

- `areaCode`：区域编码
- `areaName`：区域名称（部分模板有；若无则中文名在 sysBoePageList.boeBlockViewName，按 id 关联）
- `areaType`：区域类型 `temp`=模板区（前端写死逻辑，如发票区、汇总区）/ `form`=表单区（配置驱动）。**同 areaCode 多个区域（如两个 cost）靠 areaType + uniqueKey/id 区分**
- `uniqueKey`：区域唯一键
- `show`：区域级动态显示公式，控制整个区域显隐，结构与字段级 show 相同
- `areaFields`：该区域下的字段集合
- `summaryConfig`：汇总区（operationSummary）专用，`["areaCode.fieldCode", ...]` 汇总维度列表
- `validateRules`：区域内校验规则（主表区通常挂模板级校验）
- 区域级属性：isRequire/isExcelImport/controlBudget/isCopyLine/isDefault/writeOff/appShow/editLineByNotItself/delLineByNotItself
- **区域对象可能无 areaName**（部分模板有），无则中文名在 sysBoePageList.boeBlockViewName，按 id 关联

常见区域编码：boeHeader(主表区)、boeHeaderChild(附加区)、cost(发票区/费用明细)、operationSummary(汇总区)、mileage(里程明细区)、apportion(费用归属)、costSharing(费用分摊区)、zfsBoePayments(支付区)、billOfExchange(汇票区)、boeExpenseCavDTOs(核销区)、cav_withholding(冲销明细)。

### 字段对象属性全集（约 100 个）

ajax, appDisabled, appEdit, appShow, applyBoeConfig, beforeFieldRelation, boeFieldSchemeRelationType, calculate, chooseType, colspan, config, contractConfig, dataMappingSchemeId, dataRange, dataRangeIds, dataRangeName, dataSource, dataSourceId, dataSourceName, dataSourceRange, dataSourceType, dateFormat, default, defaultIndex, defaultInit, defaultLabel, defaultOption, defaultOptionConfig, defaultOptionName, defaultValueOptions, deleteFlag, dialog, edit, extendConfig, fastCode, fieldClassification, fieldCode, fieldId, fieldName, fieldSet, fieldType, formEdit, formRequire, formShow, formatCheck, id, ignoreCalculate, importCode, importDescription, importHidden, importType, isApproveEdit, isApproveShow, isAuditEdit, isCascade, isClear, isDataMappingDefault, isEdit, isPreview, isPrint, isRequire, isSecret, isShow, isSummary, isTimeHint, labelCode, link, linkParams, linkType, linkage, lovKey, mainDataConfig, max, maxDate, maxDateCode, maxLength, minDate, minDateCode, negative, nextField, optionProps, orderNumber, placeholder, popSetting, prev, prevField, refArea, refresh, relateAssignment, relateScheme, requestUrl, requireSet, rowKey, search, service, show, standard, static, tabs, trans, uniqueKey

### 解析流程

1. zip → Python zipfile 解出内部文件（中文文件名需 cp437→gbk 转码）；json/无扩展名 → 直接读。
2. 处理 BOM，json.loads；template 可能是字符串需二次 json.loads。
3. 用配套脚本 `scripts/boe_template_parser.py` 输出概况并定位字段。

### 源码检索辅助（理解配置含义时）

- 工作目录（如 F:\ai_workspace\zfs-cloud）检索代码。
- E-SafeNet 加密：.java 源文件磁盘上是密文，但 target/classes 下 .class 未加密。用 IDEA FernFlower 反编译 class，反编译产物会被 DLP 延迟加密，Bash/Read 读是密文，**Grep 工具能解密读取**，所以反编译后用 Grep 提取内容。
- 查方法调用方：`grep -rla "方法名" --include="*.class" */*/target/classes` 扫 class 常量池。

### 产品库直查模板（2026-10-23 CSSC 产品环境实证）

- 表：`sys_boe_type`（boe_type_code/group_id/version）、`sys_boe_page`（boe_block/boe_block_view_name）、`sys_boe_page_field`（boe_page_id+field_id）、`sys_boe_page_template`（template CLOB=**区域数组** JSON，非完整导出包）、`sys_boe_field`（field_code/field_name/field_type/boe_block 全局字段库）。
- **sys_boe_page_field 是历史累积表**（发布不清除旧记录，某模板可累积上万条）；**当前生效配置必须以 sys_boe_page_template 最新 version 的 template JSON 为准**，不要按 page_field 统计。
- 多集团：同 boe_type_code 每个 group_id 一条记录（GP00=标准环境实际业务，GP_SIMPLE/COPY-*=模板库及集团复制版，按 group_id 条件过滤）。
- 字段复用反查：`sys_boe_field` 按 field_name LIKE 模糊查可判断客户字段是否系统已有（block=BB001主表/BB002附加/BB003支付/BB011交通…）；再经 page_field→page→type 反查哪些单据在用。
- 国际差旅单 TEMPLATE_INTERNATIONAL_TRAVEL_BOE（GP00）有独立明细区：travel 城市间交通费(34字段)/stay 住宿费(28)/subsidy 补贴(20)/other 其他费用(19)，含 caacDevelopmentFund 民航发展基金、fuelSurcharge、refundTicketAmount、changeAmount 等；国内差旅单（TEMPLATE_NEW_DOMESTIC_TRAVEL_BOE）无独立交通/住宿/补贴区（交通信息混在 cost 区+日历区）。

### Pitfalls

- zip 内文件名中文乱码：zipfile 默认 cp437，需按 GBK 重解码（检查 flag_bits 0x800）。
- remindTitle 等字段可能是嵌套引号的非法 JSON 字符串，json.loads 需 try/except 兜底返回原文。
- dataSource/trans/nextField 可能是 JSON 字符串而非对象，先判类型再解析。
- 同名字段（如 vendorId）在同一区域可能出现多次（不同 fieldId/fieldType，如隐藏中转字段 + tabs 弹窗字段），排查时须全部列出对比。根因通常是**多场景多套配置**（动态展示/动态必填/不同数据源/不同计算公式），靠 show 条件互斥切换，逐条 diff 才能判断哪条生效。
- 大 JSON 终端输出会截断，脚本输出要精简。
- Windows cmd 向 Python 传中文路径参数会乱码（GBK/UTF-8 冲突致 FileNotFoundError）：目标文件路径含中文时，先复制/解压到 ASCII 路径的工作目录再传参。

<a id="linkage"></a>

## 字段联动、默认值与持久化

> 来源文件：`knowledge/linkage-logic.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

### 区域→数据库表映射规则（2026-10-23 用户教授，critical，决定字段分类归属）

判断某字段值落到哪张物理表，按区域：

1. **有专属实体表的区域**（表定义在 zfs-boe 模块的 scheme）：单据主表区、附加区（boeHeaderChild）、旧发票区 invoiceDTOS、支付区（zfsBoePayments）、核销区（boeExpenseCavDTOs）——各自有对应实体表。
2. **其他区域一律视为行表区**：数据统一落单据行表 `ZFS_BOE_LINES`，`LINE_TYPE = 区域编码`（如 travel/stay/subsidy/other/自定义明细区都存这里）。
3. **判断表有没有某实体字段要双查（2026-10-23 用户教授）**：①查数据库物理列（`all_tab_columns`）；②查该表所属的 **Entity 和 DTO 类**里有没有该字段——部分字段是根据 db 某个字段翻译带出来的（DTO 有字段不代表表有物理列；表有列但 DTO/Entity 没有则接口和前端取不到）。物理列 + Entity/DTO 都确认才算"有实体字段"。

由此得出的字段分类决策规则（用户教授）：
- **新增字段**：优先使用各区域的备用字段作为 fieldCode，字段归类 fieldClassification=spareField（存入备用字段，值落备用实体列，无需 DDL）。编码只在 `spareS1~100` 内分配（四张实体 spare 表物理列均含 S1~100；spareS101+ 头表/支付表无物理列，spareS2025x/992/10086xx 是死号，均不选用）；分配前必须按目标集团（GP00）口径核查占用，方法与实测见文末「备用字段绑定禁忌与编码核查」小节。
- **复用系统字段表（sys_boe_field）现有字段**：必须先核查**目标单据区域对应的数据库表**是否有该字段实体列；**没有 → 字段归类存入缓存（fieldClassification=extendMap）**，否则值不持久化。
- 区域编码可自定义（新区域）。

### 基础联动规则（2026-08 用户教授）

1. **字段变化触发 trans 和 nextField**：某字段变化的时候，会触发该字段的 trans（把数据源接口查询到的字段转换赋值给当前单据行）和 nextField（把当前单据行的字段值赋值给某个区域的某个字段）。

2. **前置字段级联清空**：假如 A 字段是 B 字段的前置字段（B 的 prev 引用 A），A 字段变化的时候，会清空 B 字段的值，B 字段的 trans 和 nextField 写入的相关值也会一并清空（避免脏数据，用户须重选 B）。

3. **tabs 字段**：一个字段多页签，每 tab 独立 static（静态过滤，如 vendorType 001=员工、002^005=供应商）、requestUrl、trans；选中后按当前 tab 的 trans 赋值。

### 实例理解（对公日常费用报销单 DGRCFYBZD）

- 主表区"部门"(employeeDeptId) 是"岗位"的前置字段：部门变 → 岗位及其关联值全清空。
- 主表区"核算主体"(leId) 变化 → 通过 nextField 推送到支付区/费用归属等区域的币种、主体字段，同时作为附加区"客商"的前置字段会清空客商及下游支付区收款方信息。
- 附加区"客商"(vendorId) 选中 → trans 取回 unitedCode/bankAccount 等 → nextField 推给支付区 bankUnitedCode/bankAccountNum 等。
- 附加区"关联合同"(contractId) 选中 → nextField 把合同上的收款方信息整批推给支付区。

### 同区域同 fieldCode 多条配置 = 多场景多套配置（2026-08-24 用户教授 + GX14 实证）

同一区域出现多条相同 fieldCode，是因为该字段配置了**动态展示、动态必填、不同数据源、不同计算公式**等，不同场景各配一套，靠 `show` 条件互斥切换；多条配置总有不同之处，排查时必须逐条 diff（appShow/appEdit/isRequire/dataSourceId/show/computed/orderNumber）。

GX14 实例：
- 发票区 `inputTransferAmount`/`transferTaxCostAmount` 各 2 条：按 `cost.inputTransferFlag = Y / <> Y`（是否进项转出）互斥显示。
- 费用明细 `expenseAmount` 2 条：按 `boeHeader.paymentCurrency = / <> ${cost.useCurrencyCode}`（报账币种与发生币种是否一致）切换；不一致的那条带 `computed = "${cost.useCurrencyAmount}*${cost.rateValue}"` 且不可编辑。
- 发票区 `operationSubTypeId` 2 条：不同数据源（“是否进项转出”版/普通版），一条必填一条非必填，一条含移动端展示一条不含。

### 区域级动态切换（2026-08-24 用户教授 + 实证）

区域对象也有 `show` 动态显示公式。GX14 的两个 cost 区域按单据头 `boeHeader.reimbursementMode` 切换：发票区（areaType=temp）在 `<> DETAILS_FILLING` 显示，费用明细（areaType=form）在 `= DETAILS_FILLING`（明细填报模式）显示。两个区域 areaCode 相同，靠 areaType + uniqueKey 区分。

### 联动控制优先级（2026-08-24 用户教授）

字段联动控制规则（sysBoeFieldControlRuleEntities，模板级 controlField -> affectField）与字段属性级（show/isRequire/isEdit 等）都能控制字段动作，**模板级规则优先级 > 字段属性**。

### 支付区收款方多套 tabs 配置（2026-08-24 用户教授 + 实证）

GX14 支付区 vendorId 出现 4 条：2 条“收款账户”（appShow=true，按 `onAccountFlag <> 0 / = 0` 即是否挂账切换）+ 2 条“收款方”（appShow=false，未勾选移动端展示，仅 PC 端使用）。tabs 的 static 过滤：`vendorType 001`=员工（可加 isMainPost=0 主岗）、`002^005`=供应商、`009`=客商。

### 汇总区机制（前端代码实证：zfs-boe-core/src/template/summaryArea.vue）

- `operationSummary` 是 areaType=temp 的模板区，渲染逻辑前端写死（SummaryArea 组件），**不需要配置 areaFields**。
- 区域级 `summaryConfig`（`["areaCode.fieldCode", ...]` 维度列表）为空或 ≤1 条时走默认：普通单据按 `cost.operationSubTypeId`（业务小类）汇总 `expenseAmount`；工资/五险一金报账单（TEMPLATE_NEW_SALARY_*）按 `salaryDetail` 的核算主体 + 业务类型汇总。
- 汇总取数区域 summaryCodes = `['cost', 'zfsBoeCalendarDTOS', 'salaryDetail']`；SALARY_BOE 只取 salaryDetail。
- 维度字段必须勾选 isShow 或 appShow 才参与汇总（matchfieldByCode 过滤）。
- 汇总组件 emit summary-data -> billTemplate.getSummaryData，用于展示“合计金额”。

### boeFieldMap/systemBoeFieldMap 的真实用途（后端代码实证：InsertBoeConfigImpl.java）

用于 **liquibase 单据配置导入导出**（跨环境迁移），与运行时表单渲染无关：导出时记录 k:本环境 fieldId -> v:`fieldCode^boeBlock`（稳定键，^ 即 DELIMITER_ANGLE）；导入时按稳定键查目标环境 sys_boe_field 得新 id，同时对 template 字符串做整体 replace（dataSourceId 同理：id -> dataSourceMap 得名称 -> 按名称查目标环境 -> 新 id）。发布时模板存 sys_boe_page_template 且 version 自增。

### extendConfig 扩展配置覆盖机制（2026-08-24 用户教授 + GX14 实证）

- 作用：**配置覆盖**——extendConfig 中配置的内容在单据渲染时覆盖字段的同名配置（设计器"扩展配置"项 tips："字段个性化配置, 可覆盖默认配置"，高级配置，JSON 字符串）。
- GX14 支付区 vendorId 4 条中，"收款账户[1]"（onAccountFlag=0 分支）和"收款方[3]"（uniqueKey=8ee3d671...）带 extendConfig，分别覆盖 `tabs`（含 requestUrl/prev/static 全套弹窗配置）和 `labelCode`（改为 vendorAccountName）；另两条无 extendConfig。
- 除覆盖外，extendConfig 也充当自定义 KV 扩展位，前端按 key 消费（已实证）：`extendConfig.search`（移动端弹窗搜索开关，billField.vue/fieldPopver.vue）、`extendConfig.chooseType`（选择历史，tablePopup.vue）、`extendConfig.CLBTType`（差旅交通类型标记，travelInfo.js）、`extendConfig.treeFlag`（树形开关）、`extendConfig.trans`（设计器合并追加 trans）。
- GX14 全模板共 9 个区域约 26 个字段带 extendConfig（boeHeader/cost/mileage/apportion/costSharing/zfsBoePayments/boeExpenseCavDTOs/cav_withholding）。
- 排查提示：字段多条配置行为不一致时，除 diff 常规属性外必须 diff extendConfig；渲染行为与顶层配置"对不上"时优先查 extendConfig 是否覆盖。
- 未定位点：PC 端"渲染时统一合并 extendConfig"的前端代码点未找到（zfs-boe-core 运行时无统一 merge），已确认的均为按 key 消费；统一覆盖可能发生在模板下发处理或字段渲染组件内部。

### calculate 与 computed 计算体系（2026-08-25 用户教授 + 源码溯源）

- **calculate（计算公式）**：规则数组，条件按序判断、首个满足的规则生效（全不满足则不计算，前端抛"不满足条件"）。前端实现 `zfs-boe-core/src/utils/getComputeResult.js#getCalculateValue` + DoCalculate 处理 formula AST（支持 SUM 等函数、跨区域取值）；后端实现 `zfs-boe-develop/zfs-boe-core/.../calculate/BoeCalculateProcessor.java#calculate`（区域顺序：明细->附加->主表，逐行执行，条件用 judgeOrConditionGroup，公式 AST 求值后回写 boeFormDto）。
- **computed（拓展公式）**：纯前端，无后端实现。语法 `${area.field}`（同区域取当前行、跨区域取第 0 行）、`${area.field:分组}`/`${area.field.001}`（分组汇总）、`${area}`（区域汇总），替换后交算术解析器求值。
- **优先级：calculate > computed**（billCompute.js 明确注释），同时配置时只走 calculate。
- **触发时机**：失焦触发计算（用户教授）；依赖字段变化时经 `fieldConfig.computeObj` 依赖映射触发 `triggerComputeMixin` 重算（reCalculate/reComputed）。字段动态不展示时跳过计算；区域动态不展示时整个区域不计算。
- **ignoreCalculate（不再计算）**：行级保护，人工改过的公式字段存 zfs_boe_field_formula，之后不再被重算。
- 重算范围：头表区字段变化/公式含 SUM 求和/触发条件跨区变化 -> 重算区域所有行；否则只算当前行（reCalculate 的 isSumOrCondiChange 判断）。

### 动态配置完整优先级链（源码实证：zfs-boe-core/src/utils/fieldDynamicConfig.js#getDynamicConfig）

show/edit/require 三套动态控制的统一优先级：

**组件权限（审核 audit 环节） > 字段控制规则（formShow/formEdit/formRequire，模板级） > 动态控制（show/edit/requireSet，字段级） > 单据设计静态勾选（isShow/appShow、isEdit/appEdit、isRequire）**

- 动态必填 requireSet 非空时**直接覆盖**静态 isRequire 生效，不需要静态必填为前提（回答了"动态必填和静态必填谁优先"）。
- 384 版本变更：动态展示不再依赖"填单展示"勾选，单独配置即生效。
- 查看态（billStatus=view）：require/edit 一律 false。
- 审核环节组件权限：编辑需组件权限勾选**且**字段勾选 isAuditEdit；展示/必填只需组件权限勾选。
- 字段控制规则返回非 0 结果时直接生效（`_showFlag/_editFlag/_requireFlag` 标记来源，out.dynamicConfig 记录命中的配置层）。

### linkage 联动赋值（2026-08-25 用户教授）

字段属性 linkage 是**字段编码数组**（如费用归属 expenseDeptId 的 `linkage:["ccId","standardCurrency"]`）：本字段触发 trans 时，数组内字段拿到 trans 赋给它们的值后，各自调自己的数据源接口，触发各自的 trans 和 nextField。设计器限制：一个字段只有 trans 目标是同区域其他字段时，才能被选为联动赋值目标。后端 BoeCalculateProcessor 也有对应 executeLinkageByField。

### 默认值体系（源码实证：zfs-boe-core/src/mixins/billArea/defaultData.js）

- 普通字段：`defaultInit` -> fieldCode 默认值；`defaultLabel` -> labelCode 默认显示名。
- select：`defaultOption` 直接赋值。
- table/table-search/multi-table：由 `defaultOptionConfig` 分流——`variable`（按 `defaultValueOptions` 变量从 boeHeader 取值，再调数据源接口回填默认选项）或 `custom`（用 `defaultOption` 经数据源接口回填）。
- date/month/datetime：`defaultOptionConfig='now'` 取当前日期（按 dateFormat），`='custom'` 用 `defaultInit` 作为自定义日期。
- 变量清单（parseVariableValue）：CREATEBY 制单人、EMPLOYEE 申请人、POST 申请人岗位、VENDORS 申请人客商、CC 申请人成本中心、operationTypeId 业务类型等。

### 校验规则机制（2026-08-25 用户指路 + BoeCheckRuleProcessor/validateRules.js/真实模板实证）

**后端确有二次校验**（入口 `zfs-boe-core/.../calculate/BoeCheckRuleProcessor.java#checkRule`，前端拦截只是第一道）：
- 规则按 priority 降序执行；**已有禁止类错误时跳过警告类规则**（禁止优先于警告）。
- triggerCondition 为空默认放行（return true）；不为空时按区域判断：校验式含同区域字段->当前行满足即触发；跨区域字段->所有行均满足才触发；校验式无单据字段->全部行条件校验。
- checkContent 的 AST 经 boeExpressionFormulaService.calcBoeExpression 求值，**结果必须非空、Boolean 类型且为 true 才算通过**；不通过按 controlType（FORBIDDEN/WARNING）把 remindTitle 收集进 forbidError/warnError，响应 isAllBlank + 两类错误信息。

**前端**（zfs-boe-core/src/template/mixins/validateRules.js）：
- 提交('01')/同意('02')/驳回('03')时 beforeValidateRules(node) 按 controlNodeType 过滤后逐条校验。
- controlType 002（警告）弹黄色 confirm 可取消继续；001（禁止）红色无取消直接中断。
- 数据变化（bill.data.change）/行变化后对**已报错的规则重新校验**并更新合规信息（controlMode CM001 警告/CM002 禁止）。
- remindTitle 的 AST 支持 ${area.field} 插值，不满足字段渲染成可点击链接，点击 gotoRowPos 定位到具体行字段；解析失败的规则视为无效跳过；草稿(10)/驳回(11)不加载合规规则。
- checkContent AST 与 calculate 同引擎（RelationalExpression ≠/>/<、fieldLiteral、StringLiteral、ArithmeticExpression），即校验式支持公式编辑器的全部运算与函数；code 模板串格式 `${area.field#名称#fieldLiteral#fieldType#labelCode#}`。

### 字段控制规则编译与运行（真实模板实证 + fieldLogic 源码）

- 数据链：`sys_boe_field_control_rule`（controlField -> affectField[{condition, tableData}] -> allAffectField）--发布时 combinFieldConfig 按 areaCode+fieldCode 匹配受控字段，编译成字段的 `formShow/formEdit/formRequire = [{condition, code, flag}]`。
- 运行时 fieldLogic（NANDgate.js）逐条匹配 condition（JSON.parse，385 版本格式变更走 transNewRule 兼容），**返回 0=不做控制（落到下一层）/ 1=显示、编辑、必填 / 2=否**；多条件数组 findIndex 首个匹配规则的 flag 生效。
- 同区域控制字段：被控字段同行满足条件即可；跨区域：控制字段每一行都满足才生效。
- 排查提示：模板 JSON 里看到字段带 formShow/formEdit/formRequire = 该字段受字段控制规则控制；原始规则在 sysBoeFieldControlRuleEntities（条件+受控结果 isXxx 1开/2关）。
- 实例：申请人 contains "陈燕丹,测试飞鼠2" -> boeHeader.cancelLoadAmount（显示/编辑/必填全开）+ zfsBoePayments.billNums（显示开、编辑关、必填开）。

### 级联实现全链路（2026-08-25 源码溯源）

“级联”实际是三个不同机制：

#### 1. 前置字段级联清空（billPrevField.js，即“前置字段变化清空下游”）

- 依赖映射 prevObj 由 getBillConfigMap.js#getPrevMap 构建：每个字段的 `prev`（数据源入参前置）+ **tabs 各 tab 的 prev 合并** + 级联前置字段（getCascadePrevFields）取并集，反转成“前置字段 -> [依赖它的字段列表]”。
- 字段变化触发 `handlePrevFieldsMixin`，对每个依赖字段：
  - **trans 保护**：前置字段的 trans（tabs 则合并各 tab trans）目标包含该字段时不清空（防清掉刚带出的值）。
  - **同区域自动带出保护**：本次更新 keys 已含该字段且有值且同区域 -> 不清空，走 handlePrevToAjax 重新请求。
  - `handlePrevToTrans`：清空字段值 + labelCode + **全部 trans 目标字段**；select 类型清空 optionProps 非 label/value 键；**同区域只清当前行、跨区域清所有行**；“空值变空值”跳过。
  - `handlePrevToAjax`：有 ajax 配置的字段重新请求接口并按 optionProps/trans 回填；select 发 `field.initOptions` 重取下拉数据；级联-数据映射的 table/select/table-search 发 `field.cascadePrevChange` 重设过滤范围。
  - 历史：曾有“ajax 接口只返回一条数据自动回填”逻辑，已删除（业务小类自动带出改特殊逻辑实现）。

#### 2. 级联取数（fieldCascade.js，isCascade + boeFieldSchemeRelationType）

- 两种级联配置：
  - **字段关联**（boeFieldSchemeRelationType 非 DATA_MAPPING_SCHEME 或空）：`prevField`（前置字段编码数组）+ `relateScheme`（方案编码），接口 `base/fieldrelation/listByFieldAndBoeBlock`。
  - **数据映射方案**（DATA_MAPPING_SCHEME）：`beforeFieldRelation`（[{relationField, mappingSchemeDetailId}]）+ `dataMappingSchemeId`，接口 `base/mappingscheme/sysDataMappingRelation/findByBeforeDataSource`。
- 请求参数：schemeCode/fieldSchemeFrontCodes/fieldSchemeFrontBoeBlocks（行区域标记 line）/fieldSchemeFrontIds/frontFieldValueCodes，多值一律 `^` 拼接；请求结果有 Map 缓存（按参数串）。
- 用途：下拉/弹窗选项按前置字段值过滤（级联选择）。
- **自动带出默认值**：级联 + 数据映射方案 + isDataMappingDefault='0' 时，前置字段全有值则调 getFieldCascadeData，结果唯一（或 isDefault='0'）自动回填默认值并触发 trans（billCompute.js triggerDataMapDefault）；配了 calculate/computed 的字段不触发。

#### 3. isClear

只是输入框 clearable（清空按钮），非级联开关；点清空触发 change 后级联清空由机制 1 接管。

### 校验规则取数链路 ≠ 页面显示/存储链路（2026-08-25 用户教授，JOEONE64 bug 实证）

- 字段若勾选**"存入缓存"**，其值不落 MongoDB，页面回显也是空。
- 但校验规则（checkContent AST）/计算公式执行时所需的单据信息来自**"单据信息查询方法"**（按 fieldCode 源头直查，如购方纳税人识别号取自供应商配置的税号），**不走 MongoDB/页面缓存**。
- 由此产生"页面为空但校验报错"的错位现象：JOEONE64 开票申请单（销项）提交/审批报"购方纳税人识别号不允许为0"，页面字段显示"无"（存入缓存 → MongoDB 空），而校验链路源头直查到供应商配置的税号恰好是 0，校验不通过（关联需求：【成都轨道】一键审批/批量审批校验 task=1301621——校验内容所需的单据信息即来自单据信息查询方法）。
- 排查要点：**页面显示值与校验报错"对不上"时，先分辨两套取数链路**——显示/存储链路（受"存入缓存"配置影响，读 MongoDB）vs 校验引擎链路（单据信息查询方法，源头直查主数据/配置），再直查源头数据确认实际值。表面"为空不该校验"很可能是误判，真实值藏在源头。

### 数据映射方案模型（2026-08-25 用户指路 + zfs-base 源码实证）

配置界面后端：`/mappingscheme/sysDataMappingScheme`（zfs-base-bus-core，controller/mappingscheme/SysDataMappingSchemeController），三层结构：

1. **SysDataMappingScheme（数据映射方案表）**：schemeName/schemeCode + **关联数据源**（dataSourceType：快速编码/维度管理/主数据，dataSourceCode 按类型存 fastCode/flexValueSetCode/dataTemplateCode）+ detailList（前置数据源列表）。
2. **SysDataMappingSchemeDetail（方案详情）**：方案的前置数据源定义，每个前置字段对应一个 detail（字段 beforeFieldRelation 里的 mappingSchemeDetailId 即指向它）。
3. **SysDataMappingRelation（关联方案表，记录关联数据所选值）**：mappingSchemeId + value/valueName（关联数据源的值：主数据存 ID、其他存 CODE）+ beforeRelationList（**前置字段值列表**）+ isDefault（0=默认）。

即：**数据映射方案 = "前置数据源(可多个) × 关联数据源"的值映射矩阵**，每条 Relation 记录"前置字段取某些值时，关联数据源的可用值/默认值"。支持 Excel 导入导出（exportTemplate/importList）、启用/停用。

单据字段侧消费闭环：字段勾选级联 + boeFieldSchemeRelationType=DATA_MAPPING_SCHEME -> dataMappingSchemeId 指向方案，beforeFieldRelation 声明前置字段与 detail 对应关系 -> getFieldCascadeData 调 findByBeforeDataSource 传前置字段值 -> 返回 value/valueName/isDefault 列表（级联过滤选项 + isDefault='0' 自动带出）。

排查提示：级联数据映射"选项不对/默认没带出"时，检查链路：字段 isCascade + dataMappingSchemeId + beforeFieldRelation -> 方案 detail（前置数据源）-> Relation 数据（前置值->关联值 + isDefault）；注意主数据 value 存 ID、快速编码/维度存 CODE。

### 模板导入与配套 liquibase 脚本（2026-08-26 用户教授）

修改/新增模板中涉及**字段和数据源**时，配套 liquibase 脚本由自定义实现类处理，**脚本顺序有严格依赖**：

```
系统编码(dict) → 数据源(dataSource) → 字段(boeField) → 模板(template) → 业务规则配置(business rule)
```

1. **InsertDictImpl**（`cn.ztessc.liquibase.custom.modules.base.InsertDictImpl`）：数据源类型为系统编码 fastCode 的，须先新增/修改系统编码。
2. **InsertDataSourceImpl**（`cn.ztessc.liquibase.custom.modules.base.InsertDataSourceImpl`）：新增/修改数据源。**必须在字段脚本之前**——选择类字段（select/弹窗类）需要绑定数据源。
3. **InsertSysBoeFieldImpl**（`cn.ztessc.liquibase.custom.modules.base.InsertSysBoeFieldImpl`）：新增/修改单据字段。
4. **InsertSysRuleConfigImpl（业务规则配置初始化）**（`cn.ztessc.liquibase.custom.modules.base.InsertSysRuleConfigImpl`）：业务规则配置是**单据模板与规则引擎（URule）之间的桥梁**，与校验规则/字段控制规则无关。它绑定模板的 boe_type_id 等标识，**初始化脚本必须在单据模板初始化脚本之后**（2026-09-11 用户教授，critical），先落模板再落规则，否则规则关联不到模板。

即：模板 zip 里 fieldId/dataSourceId 走 boeFieldMap 翻译之外，目标环境缺字段/数据源时靠这三类脚本先落库，模板再导入；新增模板时业务规则配置脚本按上述第 4 条排在模板脚本之后。

### 字段编码强制规则（2026-08-26 用户教授，critical）

1. **配置文档没有明确字段编码时，必须由用户提供 fieldCode，AI 不得自行编造**。
2. 用户提供的字段编码在单据相关表（boe 关系列）**不存在**时，必须向用户提问二选一，不得擅自决定：
   - **在表新建字段**（落关系表/扩展表）；
   - **存入缓存**（字段归类 fieldClassification=extendMap，值不落关系列，随 boe MongoDB extendMap 持久化——参考案例4：无关系列扩展字段必须配 extendMap 否则后端静默丢弃）。

### 新建单据模板规则（2026-08-26 用户教授，critical）

1. **必须有基准模板**：新建模板配置时，须由用户提供一个相似的基准模板（zip 导出包），直接基于基准模板改造配置，不从零搭建。
2. **模板编码/名称缺失必须停下来问**：用户未提供新模板的 boeTypeCode（单据类型编码）和名称时，必须停下来让用户提供，AI 不得自行编造。
3. **新模板版本号从 1 开始**：sysBoePageTemplateDTO 的 version（及 templateVersion 相关字段）初始化为 1，不继承基准模板的版本号。
4. **多语言**：模板名称等需支持多语言——sysBoeTypeDTO.languages 存单据类型多语名称，改造时各语种都要更新，不能只写中文。
5. **必须改掉基准模板的 boeTypeId（critical，2026-08-26 用户教授 + 源码实证）**：导入用 `cn.ztessc.liquibase.InsertBoeConfigImpl`，`saveSysBoeType` 直接取 zip 里 sysBoeTypeDTO 的 id 判定更新/新增（InsertBoeConfigImpl.java:324-341），且 `setValueSysBoeTypeBasic`(:1538-1564) 还会按 boeTypeCode 匹配目标环境回填 id。新模板若沿用基准的 boeTypeId（或 boeTypeCode），导入走 UPDATE 分支：更新 sys_boe_type 同一条记录 + 将基准模板的 sys_boe_page/sys_boe_page_field 逻辑删除 + delete SYS_BOE_CHECK_RULE/SYS_BOE_FIELD_CONTROL_RULE by 基准 boe_type_id，**基准模板被整体覆盖摧毁**。改法：新模板 boeTypeId 置空或换新值（配合第 2 条的新 boeTypeCode），走 INSERT 分支。
6. **多语言行的 id 和 pid 必须一并改（critical，2026-08-26 用户教授）**：sysBoeTypeDTO.languages 各语种行沿用基准模板的 id/pid 会指向/冲突基准模板的语言记录（updateLanguageList 按 b_id 删后插入，行 id 非空则复用，InsertBoeConfigImpl.java:770-787），新模板的语言行 id/pid 须换新值。
7. **交付物必须是可直接导入执行的压缩包（2026-08-26 用户教授，critical）**：改造/新建模板的最终输出必须是保持原导出包结构、可直接被 InsertBoeConfigImpl 执行导入的 zip 包，不能只输出散装 JSON。命名格式：`boe_template_config_yyyyMMddHHmm`，时间戳为**年月日时分**（如 boe_template_config_202608261530），取打包时刻当前时间。
8. **新增模板必须绑定业务规则配置（2026-09-11 用户教授，critical）**：新增单据模板时，模板必须同时绑定业务规则配置。业务规则配置是**单据模板与规则引擎（URule）之间的桥梁**，与校验规则/字段控制规则无关（boe-check-rule 校验规则、boe-calculate-formula 计算公式是独立机制，不要混淆）。不能只建模板不绑定规则。

### fastCode 系统编码字段按前置字段值过滤可选范围（2026-09-09 源码实证）

场景：系统编码（fastCode）select 字段，根据别的字段不同值，可选不同范围的值。三种可行机制：

**A. 数据映射方案（推荐，交集过滤）**：fastCode 字段勾 isCascade + boeFieldSchemeRelationType=DATA_MAPPING_SCHEME + dataMappingSchemeId + beforeFieldRelation。
- 链路：initOptions.js:51 `field.isCascade` → `handleCascadeReq` → fieldCascade.js `getFieldCascadeData` 调 `base/mappingscheme/sysDataMappingRelation/findByBeforeDataSource`，入参 `frontFieldValueCodes`=前置字段当前值 `^` 拼接。
- 数据映射方案关联数据源 type 选"快速编码"（dataSourceType：快速编码/维度管理/主数据），SysDataMappingRelation 存快速编码 **CODE**。
- 关键行为：数据映射分支 `needSelfReq` 默认仍为 true → **仍会请求 fastCode 字典全量**（`common/select/list/{fastCode}`），级联结果只写入 `field.cascadeIncludes`（白名单，initOptions.js:196）；billField.vue options computed（L1173-1178）`result = result.filter(e => cascadeIncludes.includes(e.value))` → **最终下拉 = fastCode 全集 ∩ 级联白名单**。
- `isDataMappingDefault='0'` 且返回唯一/有 isDefault 标记时自动带出默认值（initOptions.js:177-192）。
- 前置字段变化 → billPrevField.js handlePrevToAjax 重发 `field.initOptions` → 白名单更新，可选范围随之变化。

**B. 字段关联级联（整体替换，非交集）**：isCascade + relateScheme + prevField（boeFieldSchemeRelationType 非 DATA_MAPPING_SCHEME 或空）。走 `base/fieldrelation/listByFieldAndBoeBlock`，返回 `mainFieldValueCode/mainFieldValueName` 直接作 options，`needSelfReq=false`（initOptions.js:162-175）→ **不请求 fastCode**。适合候选集完全由关系数据决定，此时字段不配 fastCode。

**C. 多套配置 + show 互斥（非级联）**：同 fieldCode 多条，按别的字段值条件各绑不同 fastCode 数据源（GX14 operationSubTypeId 模式）。值是离散几套，非连续过滤，配置量大。

注意：fastCode 字段**不配 isCascade 时**选项固定为字典全量，无法按别的字段过滤；普通 ajax 弹窗（table-search）字段的过滤走 prev+static 另一链路（数据源接口需自行支持按前置字段过滤）。

### 备用字段绑定禁忌与编码核查（2026-10-23 用户教授 + 产品库实测，critical）

数据隔离层面"不同区域可用相同编码 spareSXX"成立（行表按 LINE_TYPE 存行），**但配置层模板绑定的是 sys_boe_field 的字段 id**：
- **严禁两个区域绑定同一条字段记录**（field_id 唯一绑定一个区域），尤其两区域字段含义或数据源不同时——模板导入时同 field_id 出现在多区域可能异常。
- 实施做法：每个新字段在 sys_boe_field 新建一条记录（field_id 全局唯一，group_id=目标集团）。同 field_code 不同记录允许（产品库现行做法）。
- **编码范围**：只考虑 spareS1~100——`ZFS_BOE_HEADER_SPARE_FIELD` / `ZFS_BOE_HEADER_CHILD_SPARE_FIELD` / `ZFS_BOE_PAYMENTS_SPARE_FIELD` 物理列仅 SPARE_S1~100，`ZFS_BOE_LINES_SPARE_FIELD` 为 S1~150；spareS101+（头表/支付表无物理列）与 spareS2025x/992/10086xx（死号）均不选用。
- **占用核查必须按目标集团口径（critical，踩过坑）**：产品库 30 个 group_id 共库，sys_boe_field 每集团各一套 spareS1~100 记录；统计必须加 `group_id='GP00'`——跨集团聚合会把其他集团的占用误判为本集团占满（曾据此误判"BB001 全占用、头表新字段只能存缓存"，实际 GP00 几乎全空）。
- **占用判定权威口径（2026-10-23 用户教授）**：`FIELD_TYPE`（字段类型）为空 或 启用状态禁用 → 该备用字段未被占用。**`VALIDITY_FLAG` 取值：0=启用，1=禁用**。GP00 实测：BB001/BB002/BB008 spareS1~100 全部 VALIDITY_FLAG='1'（禁用→全空闲，FIELD_TYPE 也全空）；BB003 仅 spareS3 FIELD_TYPE='table'（九恒星，但其 VALIDITY_FLAG='1' 同为禁用，谨慎起见避开）。注意：ENABLED_FLAG 是另一列（GP00 spareS 记录全 '0'），启用状态看 VALIDITY_FLAG 勿混用。辅助谨慎口径：field_name 有语义名、或 sys_boe_page_field 引用数 refs>0（`SELECT COUNT(*) FROM sys_boe_page_field pf WHERE pf.field_id=f.id`）的编码，即使按权威口径未占用也建议避开。
- GP00 实测（2026-10-23）：BB001/BB002 spareS1~100 全空闲（预置占位 field_name="备用字段N"、refs=0）；BB003 仅 spareS3（票据详情-九恒星）语义占用（refs=0 废弃定义仍避开）；BB008 仅 spareS50（refs=18）被模板引用。
- 行区各 LINE_TYPE（travel/stay/…）数据按行隔离，各区可从 spareS1 起独立编号（各用各的新记录，不共绑）。
- block 全景：BB001 主表/BB002 行表/BB003 支付/BB008 附加区（boeHeaderChild）等；以 `sys_boe_field.boe_block + group_id` 实测为准；另有 LDG_*/JD_* 为台账类 block（非报账单）。
- sys_boe_field 表结构：主键是 **ID 列**（无 FIELD_ID 列；FIELD_CLASSIFICATION 列在 sys_boe_page_field 表，sys_boe_field 上是 STROAGE_TYPE）。

<a id="validation"></a>

## 校验规则配置

> 来源文件：`knowledge/check-rule.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

来源：2026-10-23 CSSC 差旅单配置任务中分析前端代码与产品库实证。配置入口是**单据设计器 → 表单属性 → 校验规则**（用户称"表达属性"）。

### 存储链路

1. 配置界面：`zfs-boe-core/src/config/boeDesign/form-attributes/validate-rules/index.vue`，API `/base/boecheckrule`（GET page / POST / PUT / DELETE / PUT enable|disable）
2. 存储表：**SYS_BOE_CHECK_RULE**（BOE_TYPE_ID 关联 sys_boe_type.id；GROUP_ID 多集团；集团复制版 ID 形如 `原ID-5Hze4410`）
3. 模板发布：规则同步进模板 JSON **boeHeader 区域的 validateRules** 属性（数组）；模板里无此键/为空 = 该单据从未配置规则（v221 差旅单即空）
4. 填单端执行：`zfs-boe-core/src/template/mixins/validateRules.js` → `beforeValidateRules(node)` → `validateRuleByDoCalculate`（DoCalculate 解析 checkContent.ast）；数据变化时 `$listen('bill.data.change')` 实时重校验

### 规则字段（SYS_BOE_CHECK_RULE）

| 列 | 说明 |
|---|---|
| PRIORITY | 优先级 1-99（=前端 lineNum） |
| TRIGGER_CONDITION | 触发条件，可空。`{content, form:[[AND组…],…OR组]}`；条件对象：fieldUniq(`区域-区域.fieldCode`)/operator(isNotNull 等)/areaCode/boeBlock/type/dataSourcePack(字段快照)。作用：条件成立才校验，并确定明细区参与比较的行下标交集 |
| CHECK_CONTENT | 校验内容（必填）。`{content, code, ast}` |
| CONTROL_TYPE | **001=禁止**（阻断提交/审批）、**002=警告**（弹窗可继续）。快照码 BOE_RULE_CONTROL_TYPE |
| CONTROL_NODE_TYPE | 控制节点：**01=提交、02=同意（审核）、03=驳回**，多值 `^` 连接（如 `01^02`）。快照码 Control_Node_Type。缺省 `01^02` |
| REMIND_TITLE | 提示语（必填）：纯文本（历史兼容）或表达式 JSON `{content, code, ast}`；字段引用渲染为可点击下划线（gotoRowPos 跳转定位） |
| ENABLED_FLAG / VALIDITY_FLAG | 启用/有效 |

### 表达式语法（CHECK_CONTENT.code）

- 字段：`${区域.fieldCode#显示名#fieldLiteral#类型#}`；table 型带显示列 `${boeHeader.employeeId#主表区-申请人#fieldLiteral#table#employeeName#}`
- 变量：`${NOW#提单日期#variableLiteral#date#}`。日期变量：NOW/MONTH/YEAR/CUR_DATE/CUR_TIME；组织变量：DEPARTMENT/COMPANY/LE/CC
- 比较：`= ≠ > < ≥ ≤`（Unicode）；集合：`${in#包含#Operator#}`、`${nin#不包含#Operator#}`
- 关系函数：`AND(...)` / `OR(...)`；操作符标记类型：fieldLiteral/variableLiteral/Operator/StringLiteral；ast 节点：RelationalExpression/ArithmeticExpression/StringLiteral/fieldLiteral
- 数学函数：SUM/SUMIF/COUNT/COUNTIF/COUNTGROUP/ROUND/ROUNDUP/RAND/INT/MAXAMT/MINAMT
- 日期函数：DATE/DATES/DAY/MONTH/YEAR/DATEDIF/MINDATE/MAXDATE；转换函数：FOREX
- 字符串字面量必须英文双引号，拼接用 `+`；明细区字段按行比较（触发条件筛行），主表区字段取单值
- ast 含 loc(start/end) 对应 code 串位置；表达式编辑器源码：`zfs-ui/packages/expression-dialog/src/`（常量在 expression-constant.js）

### 触发条件行筛选机制（getCompareAreaObj）

触发条件的 areaCode 为明细区时遍历该区行，满足条件的行下标取交集作为校验范围；主表区/附加区（boeHeader/boeHeaderChild）字段取单值。校验式执行失败（无效配置）静默跳过不报错。

### 排查要点

- 单据"配置了规则但不生效"：①ENABLED_FLAG/VALIDITY_FLAG ②GROUP_ID 集团复制版 ID 后缀匹配 ③模板 boeHeader.validateRules 是否同步（旧模板发布于配置规则之前需重新发布）④控制节点是否包含当前动作（01/02/03）⑤触发条件是否永不成立
- 产品库差旅单（TEMPLATE_NEW_DOMESTIC_TRAVEL_BOE / TEMPLATE_INTERNATIONAL_TRAVEL_BOE）当前**无任何校验规则**（2026-10-23 实证），需参考其他单据规则或全新配置

<a id="designer"></a>

## 单据设计器配置入口

> 来源文件：`reference/designer-ui.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

> 来源：autolearn 对配置平台（192.168.3.161 财务云测试环境）单据设计器的实测探索（2026-10-29/30）。
> 定位：本文件是**界面侧**参考——配置项在哪个入口、什么交互、点击后什么效果；JSON 侧属性全集见 [模板 JSON 结构与解析](#structure)。
> 适用：人工界面配置指导、自动化（autolearn/浏览器）配置、排查"界面上配了为什么 JSON 里没有"类问题。

### 1. 入口与版本状态（关键陷阱）

| 入口 | URL | 模式 |
|---|---|---|
| 配置平台 → 表单配置 → **单据配置** → 行内「单据设计」 | `/boe/#/boeDesign?id=…&boeTypeCode=…` | **可编辑**（有保存/发布模板/历史版本工具栏 + 代码 tab） |
| 配置平台 → 表单配置 → 单据模板 → 行内「单据查看」 | `/boe/#/boeView?…` | **只读**（前端 sortable 全部 disabled，无法拖拽/编辑） |

保存/发布流程（实测确认）：

```
设计器修改 → 点「保存」→ 出现「模板保存中...」遮罩（耗时较长，期间勿切页面）
    ↓ 保存完成 ≠ 生效！
点「发布模板」→ 静默完成（无确认弹窗、无成功提示）
    ↓ 发布成功后
「查看单据」才读得到新配置（单据编号版本 +1）
```

- 保存未发布时打开查看单据 = 旧模板（排查"界面改了但单据没生效"先查是否发布）
- 设计器未保存修改刷新后丢失（草稿仅同会话恢复）
- SPA hash 路由 back 无法返回设计器，需直接开 URL

### 2. 设计器布局与组件体系

三栏：左侧组件面板 → 中间画布（区域网格）→ 右侧属性面板（选中字段自动弹出）。

#### 组件面板 → 字段类型 → 字段池过滤（实测）

| 组件 | 字段类型(技术值) | 特有配置 | 默认差异 |
|---|---|---|---|
| 单行文本 | 文本输入框 | 最大长度 200、格式校验 | 占位 1 |
| 多行文本 | textarea | 最大长度 500 | 占位 4 |
| 金额 | 金额输入框 | 金额从/至（千分位，默认 ±9,999,999,999,999.99，可改） | 默认值 0.00 |
| 数字 | 数字输入框 | 金额从/至（无千分位 ±9999999999999.99） | — |
| 单选 | 单选/下拉选择框 | +数据源 tab | 占位 1 |
| 日期 | 日期选择框 | 样式类型、日期从/至、默认日期 | — |
| 多选 | 多选类 | +数据源 tab | 占位 4 |
| 城市 | 选择类 | +数据源 tab、最大长度 200 | 占位 1 |
| 表行区（区域） | — | 区域编码*/显示名称*/区域类型(表单/行表)+新增行/删除行等 | areaCode/新增区域1 |
| 附加区（区域） | — | 单据自带 boeHeaderChild，类型=表单，仅默认加载/预算控制 | — |

**字段池按组件字段类型过滤**（绑定字段弹窗只列匹配类型的字段）：
- 金额组件 → 金额类字段（invoiceAmount 发票含税金额、invoiceTaxDeductible 可抵扣税额…）
- 单选/下拉 → 选择类字段（invoiceCurrencyCode 发票币种、amortizeByInvoice…）
- 单行文本 → 文本类字段（travelerPostId、buySellVatCode、excelUrl…）
- 弹窗列：字段名称/字段编码/所属区域(主表区/发票区/费用区/附加区)/最大长度/来源标识(系统/集团)/收藏

### 3. 属性面板配置全集

#### 基本 tab
- **绑定字段***：点开字段池弹窗选行提交；⚠️ 提交后**显示名称被自动覆盖为字段名**，需重填
- 显示名称 / 字段编码 / 字段类型（锁定不可改）/ 最大长度（文本类）/ 金额从至（金额数字类）
- **默认选项**：自定义（无附加）；**选择变量** → 下方新增变量下拉：制单人/申请人/申请时间/申请人部门/申请人公司/申请人所属核算主体（填单时自动预填）
- 占位 / 填写说明 / 默认值 / 格式校验（文本类）
- **公共配置**：必填（勾选后画布字段标签**立即出现红星**）/ 预览 / 清空 / 审批编辑
- **PC端配置**：填单显示 / 编辑

#### 高级 tab
| 配置项 | 交互方式 |
|---|---|
| 动态编辑/动态展示/动态必填 | textarea 直接写表达式 |
| 校验规则/警告规则 | input 直接写表达式 |
| 字段归类 | 下拉：**存入缓存 / 存入备用字段**（无即时 UI 反馈，决定字段值存储位置，与 12-data-model"备用字段与存入缓存"对应） |
| 跳转模式 | 内链（跳转链接=普通 input）/ 外链（跳转链接变「未设置」按钮 → **链接规则弹窗**：左侧字段树 主表区›/附加区› 选字段作 URL 参数，右侧已选规则区） |
| 默认值 / 拓展公式 / 链接参数 | input |
| 扩展配置 | JSON textarea（实例如 `{"refresh":true}`、`{"search":true,"chooseType":"DEPARTMENT"}`）→ 对应 JSON 的 extendMap |
| 联动赋值字段 | 下拉（选项动态依赖画布其他字段）→ 对应 trans/nextField 联动 |
| 变色规则 | 「未设置」按钮 → 构建器：当[字段][属于][值] → 颜色变为[色块]；数据源不全时报「无法获取数据，请在字段配置中绑定全部数据源」 |
| 字段说明 | 「未设置」按钮 → 中/繁/En 三语 textarea |
| 计算公式 | 「未设置」按钮 → 触发条件(可⊕追加) → 计算结果 [字段](编码)=值；+新增规则；开关「计算结果是否允许手动修改，若勾选则修改后不再触发计算公式」 |

#### 数据源 tab（选择类字段专属，LOV）
- 显示编码（如 paymentCurrencyName）；lovKey×2；服务名（如 base）；**LOV接口**（如 `base/initBoe/currency`）；**LOV配置 JSON**（`{"autoQuery":"Y","field":[{"code":"currencyName",…}]}`，同时定义查询条件与结果列）；静态参数
- **前置字段/后置字段**：点「点击查看结构化数据」→ key-value 映射编辑器（key=sobId ↔ value=boeHeader.sobId；可拖拽排序；右侧结果 JSON 实时预览；保存/校验）——选中后回填单据其他字段
- **测试**按钮 → 按 LOV配置 field 生成查询弹窗，可验证接口联通性（测试环境可能返回空数据）

#### 表单属性（顶部 tab，单据级）
子页签：**校验规则**（优先级/校验内容/控制方式/控制节点/提示语/状态 + 新增/删除/启用/禁用）、**字段控制规则**。对应 JSON 的 checkRule 数组。

### 4. 「代码」tab

模板 JSON 直接编辑器 + 「新增区域」按钮。UI 配置与 JSON 属性的双向对照以 [模板 JSON 结构与解析](#structure) 为准。

### 5. 自动化操作要点（autolearn 实测）

- 拖拽加字段：drag 面板组件 → 画布（dx≈+400 dy≈+70 落第一行），自动生成「新增字段N」并弹属性面板
- 表行区拖入时画布重建**可能白屏**（刷新恢复）；选中区域后左侧面板自动收起
- 下拉（el-select）：容器/选项均可被感知编号；**is-disabled 下拉（字段类型/数据源类型）创建后锁定不可改**
- ⚠️ 下拉选项与画布字段标签重名时（如「申请人」），文本点击会命中画布字段切走属性面板——**下拉选项必须用编号点击**
- checkbox：点击旁边文字即可切换（如点「必填」二字）

<a id="database"></a>

## 数据库配置与父子模板

> 来源文件：`reference/db-build.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

适用于：基于 GP00 母版模板为某集团配置子单据，直接写开发/产品库（非页面操作、非 liquibase 导入）。连接方式见 memory `cssc-prod-oracle-direct`（192.168.2.78:1521/ORCL，zfs_sys）。

### 字段承载选型（核心纪律）

给单据新增字段时的决策顺序，**禁止直接 INSERT 语义码记录**：

```
1. 查实体物理列（owner='ZFS_BOE'，不是 ZFS_SYS！）
   ZFS_BOE_HEADER / ZFS_BOE_LINES / ZFS_BOE_PAYMENTS / ZFS_BOE_HEADER_CHILD
   ├─ 物理列存在 → 建语义码 sys_boe_field 记录（唯一例外：值必须写真实列，
   │   改用 spare 会导致实体列永远为空、报表/差旅标准取不到数）
   └─ 物理列不存在 ↓
2. 查 GP00 / 本集团是否已有同 field_code 记录（field_code 全库可跨集团共享 id 引用）
   ├─ 有 → 复用其 id（模板 fieldId 指过去，不自建）
   └─ 无 → 启用备用字段 spareSN（UPDATE 预置行，见下节）
```

- 备用字段优先是**用户明确要求**：spare 是系统预置，启用不算"新增字段"；INSERT 语义码会在字段管理里多出新字段。
- 注意 owner 口径：BOE 实体主表在 `ZFS_BOE` schema；spare 值不在主表列，在独立的 `ZFS_BOE_*_SPARE_FIELD` 表（S1~100/150 列）。查物理列查错 schema 会误判"无实体列"。

### 备用字段（spareSN）机制

- **spareSN 记录是每集团预置行**（`field_name='备用字段N'`、`field_type=NULL`、`usage_system='BOE'`），启用 = **UPDATE 预置行**回填 field_name/field_type/data_source 等，**不是 INSERT**。
- 唯一约束 `IDX_SYS_BOE_FIELD_UK=(GROUP_ID,BOE_BLOCK,FIELD_CODE,USAGE_SYSTEM,OWNER_TABLE)`：同集团同 block 同编码只能一条。INSERT 撞 UK 是最高频翻车点。
- 同 block 同 field_code 只能一条定义记录，**多区同名字段跨区共享同一 field_id**（展示差异放 page_field/模板 delta 层）；但多个行区若各需独立 spare 槽，编码段必须互不重叠。
- page_field 层：`field_classification='spareField'`；模板字段 fieldCode 同步改为 spareSN（平台按 fieldCode 匹配定义）。
- XY 集团槽位现状（2026-10-26）：BB001 空闲 65（S19、S37~S100 段零散）、BB002 空闲 119（S35~S150）、BB003 空闲 89（S21~）、BB008 空闲 47。BB002 六行区已分配段：travel S1~S8、stay S9~S13、carFee S14~S21、other S22~S23、subsidy S24~S32、vendorSettlement S33~S34。

### 数据源绑定

绑定要**双写**：模板字段对象 `dataSource`（JSON 字符串）+ `dataSourceId`，以及 `sys_boe_page_field.extend_params` 里同步 `dataSource`/`dataSourceId`。

三种绑定形态（模板字段层）：

| 形态 | dataSource JSON | dataSourceId |
|---|---|---|
| 字典下拉 | `{"fastCode":"XXX","labelCode":"<fieldCode>Name"}` | 对应 SYSDICT_BASE 数据源行 id |
| 接口弹出 table | `{"requestUrl":"...","fieldSet":{id,code,name},"labelCode":"...","trans":[...]}` | 可为 null（纯 requestUrl 即可） |
| lovKey 弹出 | `{"lovKey":"xxx.findYyy","fieldSet":{...},"labelCode":"..."}` | 数据源行 id |

- 绑定前**先查集团现成数据源复用**（`sys_data_source` 按 group_id + data_source_name/fastCode）。例：XY 已有「国际差旅-费用区-税种」（lovKey=internationalTravelBoe.findTax）、「是否国内行程」（fastCode=YES_OR_NO 通用复用）；YES_OR_NO 字典 XY 已有。
- **fastCode 撞码检查**：新字典前先查 `(group_id, dict_code)` 是否已存在且语义不同——同名会二义（运行时按 fastCode 解析 SYS_DICT），语义不同必须改码（如 CAR_TYPE 办公车撞接送机用车 → `INTL_CAR_TYPE`），并同步改 ds JSON 与 sys_boe_field.data_source 里的 fastCode。
- 字典结构：`SYS_DICT` 树（父行 pid='0'，dict_code=大类码，**父行自身也有 sys_dict_language 行**，删空壳要连 language 一起删）；子行 pid=父 id，名称在 `SYS_DICT_LANGUAGE`（language='zh-CN'）。

### 子单据三层结构与 delta 形态

- 必须三层全建：`sys_boe_page`（区行，version 通常 NULL）+ `sys_boe_page_field`（字段行）+ `sys_boe_page_template`（template JSON，version 从 1 起、template_version=父模板当前版）。
- 模板 JSON 精简 delta：区域级仅 `{areaCode, uniqueKey, id, areaFields}`（父有属性自动继承），新增区才带完整属性；字段级 `{fieldCode, uniqueKey, id, fieldType, fieldId}` + 覆盖属性。fieldId 指向 `sys_boe_field.id`，跨集团引用 GP00 共享记录是惯例（主键直查）。
- **uniqueKey 必须沿用父模板值**（combineTemplate 按 uk 匹配继承父属性）：线上子单据实测区域 uk 11/11、同区同名字段 uk 28/30 与父一致。生成时给字段新造 uuid 是错的——全部匹配不上。回填规则：按 (areaCode, fieldCode) **严格同区**查父模板（跨区同码字段如 operationSubTypeName 三区 uk 各不同，不可跨区兜底）；父没有的字段（新区/新字段）才自生成。uk 落两处：`sys_boe_page_field.unique_key` 列 + 模板 JSON 字段对象，同步改；UNIQUE_KEY 无唯一索引，沿用父值不撞。

### 构建链路（脚本模式）

`tmp_cssc80/` 模式可复用（build_spec.py 规格常量 → build_gen.py 生成 build_plan.json → build_exec.py check/run/verify）：

- 分诊顺序：is_spare / is_extend 优先于 reuse 判断（说明文字含"复用"会误判）。
- Excel 斜杠合并行通用拆分：名称段数=编码段数才拆。
- 执行器：单事务 commit/rollback；写前备份到 rollback.json（inserts 清单 + updates 原值快照 FOR UPDATE 读取）；VARCHAR2 按 `all_tab_columns` data_length 做 UTF-8 字节截断（REMARK 64 字节坑）；300KB+ template 用 CLOB 绑定（`setinputsizes(oracledb.DB_TYPE_CLOB)`）。
- 写后验证：表行数核对 + **合并验证**（父模板 + 子 delta 模拟 combineTemplate 合并，核对区域继承/新增数、每区字段数 vs Excel、fieldId 全部可解析）。
- 同一字段多行区引用要防 plan 内部重复（同 (block, code) 只建一条）。

### 坑位清单（实测踩过）

- `sys_boe_type` 无 delete_flag 列；`SYS_BOE_TYPE_LANGUAGE` 列是 LANGUAGE/BOE_TYPE_NAME/B_ID；`SYS_DICT_LANGUAGE` 无 SORT 列；`sys_data_source` 无 FAST_CODE 列（fastCode 在 JSON 里）。
- oracledb 占位符 `:n` 同名出现两次须传两次参数（DPY-4009）；日期列绑 datetime 对象不是字符串（ORA-01843）；DBMS_LOB.SUBSTR 4000 字符含多字节会 ORA-06502（大 JSON 拉回 python 端过滤）。
- 80 库 30+ 集团共库：一切占用/查重口径必须 `group_id=目标集团`，跨集团聚合会得出完全错误的结论（如备用槽位"全占用"）。
- FIELD_TYPE 为空 + VALIDITY_FLAG='0'（启用）= spare 槽占用判定权威口径；0=启用 1=禁用。

<a id="troubleshooting"></a>

## 问题排查与历史案例

> 来源文件：`reference/troubleshooting.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

> 排查模板配置类生产问题的通用方法论 + 历史案例。

### 排查流程（通用）

**场景 A：某字段 X 有值但字段 Y 为空（赋值路径缺失）**

1. 在 template 中全量搜索写入 Y 的所有路径：`trans[].to`、`nextField` 的目标值、`calculate` 公式目标、`sysBoePageFieldList[].extendParams`。
2. 搜索写入 X 的所有路径，做**路径差集**——X 的赋值路径多于 Y 的那条路径就是嫌疑路径。
3. 检查嫌疑路径的 nextField/trans 是否漏配 Y 的映射。
4. 备选根因：
   - 数据源返回的 from 字段本身为空（主数据缺失，如供应商银行账户 united_code 为 null）；
   - 级联清空后未回填（前置字段变化清空下游，后续路径只回填部分字段）。
5. 数据验证：查单据表数据区分"配置缺失"（源头有值、目标无值）与"主数据缺失"（源头也无值）。

**场景 B：字段联动异常（该清没清 / 该带没带）**

1. 检查 prev 前置字段配置（入参来源）是否正确。
2. 检查 isClear 配置与级联清空范围。
3. 检查 sysBoeFieldControlRuleEntities 显式联动规则是否覆盖该场景。
4. 同名字段多次出现时（如隐藏中转字段 + tabs 弹窗字段），逐一核对各实例的配置。

**场景 C：页面为空却校验报错（校验取数与页面显示链路分离）**

1. 先查字段是否勾选"存入缓存"——勾选后 MongoDB 无值、页面回显为空，但校验规则/计算公式走"单据信息查询方法"**源头直查**，仍能取到值。
2. 沿校验链路查源头数据（如购方纳税人识别号 ← 供应商配置的税号），确认源头实际值（可能恰为 0 等特殊值触发"不允许为0"类校验）。
3. 结论输出时明确指出两套链路的分叉点（显示/存储链路读 MongoDB，校验引擎链路源头直查）和源头实际值；"为空不该校验"很可能是误判。

**场景 D：校验规则配置"无误"却误报（表达式语义与函数实现不匹配）**

1. 先按表达式字面语义核对配置意图是否正确（如 DATEDIF(开始,结束,单位) 差值=结束−开始）。意图正确仍误报 → 转向**函数计算引擎实现**排查，别只盯配置界面。
2. 定位函数实现源码：校验规则表达式由 BoeCheckRuleProcessor 处理、经 BoeExpressionFormulaService 求值，各计算函数是 `*CallService.java` 系列（如 DateDifCallService，均 extends AbstractCallExpressionService）。重点核对函数的**取值语义**：差值有无符号（Math.abs？）、空值处理、单位换算、舍入方式。
3. 再对照函数需求文档：需求只举正例、未定义负数/边界行为时，开发自选的实现语义（如取绝对值）可能与实施配置预期冲突。
4. 结论要判断"配置侧能否绕过"：如绝对值语义下 `DATEDIF(a,b)≤0` 仅 a=b 成立，方向性约束（不得早于/不得晚于）**两个方向全部失效**，配置侧无解，必须改代码。

**场景 E：查看/审批页 select 字典字段显示原始码值（编辑态正常、重新打开露馅）**

1. 先确认字段形态：模板中该字段 `fieldType=select` + `dataSourceType=003`（数据字典）+ dataSource JSON 内含 `fastCode`/`labelCode`。labelCode（如 `xxxName`）是查看态显示的关键——前端查看态直接读 `data[labelCode]`。
2. 前端显示链路（PC）：`areaRow.vue` `v-model:label="data[field.labelCode || field.fieldCode]"` → `billField.vue` 查看分支 `showFieldValue = currentLabel || currentValue`。label 为空 → 回退显示码值。
3. name 的两条写入链路，缺一即露馅：
   - **编辑态**：`initOptions.js` `checkValueInOptions` 把 dictName 写入 `data[labelCode]`——但触发前提是 `billEdit`（`billField.vue` created 中 `if (!this.billEdit) return;`，`areaRow.vue` created 仅 billEdit 时绑定 `field.initOptions` 事件）。查看态（billStatus=view）**不执行**。
   - **后端查询**：`boe/core/editDraftBoe` 返回时靠 DTO 字段上的 `@BaseDataTranslate` 注解（dataType=SYSDICT_BASE, method=findByCodeAndParentCode, params="'字典parentCode',字段code,groupId", showCol="xxxName=name"）自动回填 xxxName——**name 不落库**，entity 无对应列，保存时被丢弃。
4. 差集定位：同页面其它字典字段正常、仅新字段异常 → 对比正常字段与异常字段在 `ZfsBoeHeaderDTO`（或对应区 DTO）上的注解差异，异常字段必缺 `@BaseDataTranslate` + xxxName 属性。
5. 新增主表区字典字段的**完整性清单**（缺一即埋雷）：①entity 列 ②DTO 属性 + `@BaseDataTranslate` 注解 + xxxName 回显属性（DTO 无 Lombok，**须手写 getter/setter**，参照同文件既有字段的风格，一般追加在文件尾部同名字段 get/set 附近） ③`insert_boe_field` CSV 字段配置（dataSource JSON 含 labelCode/fastCode/optionProps） ④字典数据（sys_dict 中 parentCode=fastCode 值）。

**结论输出要求**

- 根因 + 可验证判据（SQL 或数据检查点）+ 修复建议（模板补齐 nextField/trans 映射，或后端保存时兜底补值）。
- 配置缺失类结论必须指出确切位置（区域 + fieldCode + 属性名）。

### 案例库

#### 案例 1：对公日常费用报销单（DGRCFYBZD）支付区 bankUnitedCode 为空

- **现象**：提单时支付区 vendorId 有值，bankUnitedCode 无值。
- **分析**：全模板写入 bankUnitedCode 的路径 3 条（附加区客商 nextField、支付区收款方 tabs trans、支付区收款账户 trans），写入 vendorId 的路径 4 条——多出的是附加区"关联合同"(contractId) 的 nextField（contractVendorId→zfsBoePayments.vendorId 等 8 项），其中漏配 contractUnitedCode→zfsBoePayments.bankUnitedCode（但 contractId 的 trans 里有 unitedCode→contractUnitedCode，说明数据可得）。
- **根因**：收款方经"关联合同"带入时联行号丢失——nextField 配置缺失。
- **验证 SQL 思路**：查 boe_header_child 的 contract_id/contract_united_code 与支付区行的 bank_account_num；若 contract_united_code 有值而 bankUnitedCode 空 → 配置缺失实锤。
- **修复**：模板中附加区 contractId 的 nextField 补 contractUnitedCode→zfsBoePayments.bankUnitedCode，或后端提单保存时按 contractUnitedCode 兜底。

#### 案例 2：开票申请单（销项）JOEONE64 报"购方纳税人识别号不允许为0"（页面显示为空）

- **现象**：单据 JOEONE-BX2608240157 提交/审批弹"购方纳税人识别号不允许为0"（禁止类，控制节点=提交+同意，优先级 94，校验内容"购方信息区-纳税人识别号#0"），但购方信息区-纳税人识别号页面显示"无"（TAPD bug 1161646934001445450，状态 resolved/fixed）。
- **分析**（用户在 TAPD 解决流转评论中记录）：纳税人识别号字段配置了**存入缓存**，所以 MongoDB 的数据是空、页面呈现也是空；而计算公式/校验规则所需的单据信息来自**单据信息查询方法**（关联需求【成都轨道】一键审批/批量审批校验 task=1301621），不走 MongoDB；纳税人识别号来自**供应商配置的税号**，该税号恰好是 0，故"不允许为0"校验不通过。
- **根因**：显示/存储链路（存入缓存 → MongoDB 空 → 页面空）与校验引擎链路（单据信息查询方法 → 供应商税号=0）取数分叉，"为空不该校验"是页面视角误判。
- **验证判据**：直查供应商主数据的税号字段确认为 0；模板中确认该字段勾选存入缓存。
- **排查启示**：同类"后台校验报错但页面无异常值"问题，先区分两套取数链路再下结论。另注意关联 bug（片仔癀招待费日期校验 1161646934001445219）表面同类，实际是计算函数 DATEDIF 取绝对值的问题——"后台报错"未必同根因，详见案例 3。

#### 案例 3：招待事前申请单（片仔癀）"接待日期不得早于申请日期"校验误报（DATEDIF 取绝对值）

- **现象**：单据 PZHHR-BX2608240021，实际接待日期**晚于**申请日期（属正常），部门负责人审批时仍弹"接待日期不得早于申请日期"（禁止类），审批卡死。单据设计处校验规则配置界面核对"无误"（TAPD bug 1161646934001445219）。
- **配置**（单据设计-表单属性-校验规则，优先级 99）：触发条件 `(申请明细-接待项目包含商务招待)`；校验内容 `DATEDIF(申请明细-接待日期, 主表区-申请日期, "d")≤0`；控制方式=禁止；控制节点=提交+同意；提示语="接待日期不得早于申请日期"。
- **定位过程**（2026-08-24 用户在 TAPD 评论记录）：
  1. 表达式语义核对：DATEDIF(开始,结束,单位) 差值=结束−开始，即"申请日期−接待日期≤0"＝接待≥申请——**配置意图正确**，排除配置错误。
  2. 测试评论反馈"后台报错" → 转后台函数计算引擎排查。
  3. 源码实证：`DateDifCallService.call()` 第 92 行 `long diffMillis = Math.abs(endDate.getTime() - startDate.getTime());`（注释"计算差值绝对值"）——**差值恒为绝对值，永不为负**。
  4. 对照需求文档（story 1282678 【AI报销】支持读取计算公式，--user=雷杰）：DATEDIF 条目只举正例（下单 9:00→付款 10:30=1.5h），未定义"第二个参数早于第一个参数"时怎么取值，开发实现时选了绝对值。
- **根因**：DATEDIF 函数实现取绝对值，而校验配置依赖**有符号差值**判断方向，二者语义不匹配。接待日期晚于申请日期时，真实差值为负、取绝对值后>0，`≤0` 判定失败 → 误报。本质：绝对值语义下 `DATEDIF(a,b)≤0` 仅 a=b 成立，"不得早于/不得晚于"类方向性校验两个方向全部失效（接待日期真的早于申请日期时同样报错，且永远报错）。
- **修复方向**：配置侧无法绕过；需向需求方确认"第二个参数比第一个参数小时如何取值"后，改 DateDifCallService 返回带符号差值（或新增有符号差值函数），实施配置不变。
- **排查启示**：校验规则"配置无误但误报"时，下一步是核对表达式里计算函数的**实现语义**（`*CallService.java` 系列），而非继续在配置界面打转；需求文档只举正例的函数，负数/边界行为必须在实现前向需求确认。

#### 案例 4：开票申请单（销项）审批报"必填字段未填/特殊税种标识需选择不动产经营租赁"但页面有值（双链路取数 + extendMap 持久化缺失）

- **现象**（TAPD bug 1161646934001446057，九牧王，两张单两类报错，均在审批同意时弹出）：
  - 单 1（JOEONE-BX2608250338，JOEONE64 手工创建）：弹校验规则"商品名称为租赁相关，基本信息区特殊税种标识需选择不动产经营租赁"，但页面特殊税种标识已是"不动产经营租赁"。
  - 单 2（0000026938，JOEONE78 SAP 接口推送版）：弹"必填字段未填：主表区是否自动开票，附加区收票方邮箱，附加区抬头类型，附加区购买方，请进入单据详情页补充"，但页面是否自动开票=是、收票人邮箱、抬头类型均有值。
- **代码链路实证（2026-08-26）**：
  1. 两类报错同源：审批同意（action=101 且 checkRule=Y，批量审批 batchAgree.js 固定传 Y）→ `AbstractBoeFormCoreServiceImpl.checkRule()` → `doPreview()` **重建** boeFormDto（zfs-boe 关系表 + boe 自己的 MongoDB extendMap 集合）→ ①`fieldRequiredStateCheck()`（必填清单来自 **FMC 审批节点组件权限** `getAuthInfoByNodeName` 返回的 requiredState=1，与模板 isRequire/requireSet 无关，文案模板 key=`abstractBoeFormCoreServiceImpl.fieldRequiredStateCheck.01`，字段名拼接无分隔符"区域名+字段名"）；②`BoeCheckRuleProcessor` 校验规则求值。取值统一走 `FetchBoeDataUtils.getFieldValueByLineData` 三级查找：顶层 fieldCode → extendMap.fieldCode → spareField.fieldCode。
  2. 审批页面（billStatus=approval）数据走 **fsc→op 链路**（`fsc/fscboebase/getBoeDetailById` → op 的 `opboeheader/getBoeInfo` → op 侧 doPreview 重建+flatten），显示与校验**两条链路取数不同源**。
  3. 关键事实：eKind/autoInvoicingFlag（主表区）、email/titleType（附加区）都**不是 ZfsBoeHeaderDTO/ZfsBoeHeaderChildDTO 的属性**（无关系列），唯一持久化途径是 extendMap；而前端提交 `getSubObject`（boe-h5/src/utils/boeUtils.js，PC 端同款逻辑在 billTemplate.vue dataFormat）**只把模板 areaFields 中带 fieldClassification=extendMap/spareField 的字段归入 extendMap/spareField**，无 fieldClassification 的字段留在 JSON 顶层，后端 `JSON.parseObject(..., DisableFieldSmartMatch)` 反序列化时被**静默丢弃**——值从未持久化。
  4. 模板对比实锤：JOEONE78 模板中 eKind/autoInvoicingFlag/email/titleType 四个字段**全部没有 fieldClassification**；JOEONE64 的 eKind 两条配置都有 fieldClassification=extendMap（其 autoInvoicingFlag/email/titleType 同样没配，属同源隐患）。SAP 外推服务 `BillingApplicationOutpushService` 明确从 `boeHeader.extendMap.get("eKind")/get("autoInvoicingFlag")` 取值（带兜底 eKind→"00"、autoInvoicingFlag→"0"），证明这些字段设计上就是 extendMap 字段——没配分类等于值既进不了审批校验，也会让 SAP 外推**静默推默认值**。
- **根因**：①必填报错（单 2）：模板字段缺失 fieldClassification=extendMap（配置缺陷）→ 值不落 extendMap → 校验重建读不到；叠加组件权限 requiredState=1 不评估模板动态 show/requireSet（附加区购买方在抬头类型=企业时被动态隐藏仍报必填）。②校验规则报错（单 1）：机制同源——boe 侧重建的 extendMap 里 eKind 缺失或非"06"，而页面显示走 op 侧数据；eKind 在 JOEONE64 模板已配 extendMap，该单具体丢失点需按验证判据查数（创建路径/前置字段 collectionMethod 级联清空/模板演进）。
- **验证判据**：①查 zfs-boe 库 MongoDB 头表/子表 extendMap 集合（COLLECT_BOE_HEADER/COLLECT_BOE_CHILD，按 boeId）对比 op 库同名集合——显示有值、boe 缺失即双链路分叉实锤；②查 FMC 审批节点组件权限确认四字段 requiredState=1；③按 JOEONE78 新建单填全字段提交再审——因模板没配分类，必然复现。
- **修复**：①JOEONE78 模板给 eKind/autoInvoicingFlag/email/titleType 补 fieldClassification=extendMap（与 JOEONE64 的 eKind 对齐，存量单需数据修复：按 MongoDB 原始表单 JSON 回填 extendMap）；②代码侧可选增强：fieldRequiredStateCheck 叠加模板动态 show/requireSet 判断，与前端审批页行为一致。
- **排查启示**：审批"必填字段未填"清单**不是模板必填配置**，是 FMC 节点组件权限，模板里翻 isRequire 找不到原因；"页面有值但校验为空"先分辨显示链路（fsc→op）与校验链路（boe 重建），再查字段是否 extendMap 字段且模板有没有配 fieldClassification——没配分类的 extend 字段值在后端反序列化时无声丢失。

#### 案例 5：DSFYBXD 费用报销单初始化即调 base/lov/findDatas 报错（page=1&limit=1&empId=…）

- **现象**：单据加载时 `base/lov/findDatas` 报错，入参恰好 `page=1&limit=1&empId=<申请人ID>`，无其他业务参数。
- **定位方法**（模板 JSON 里 grep `findDatas` 为 0 → 接口非模板直配，需反推发起方）：
  1. 入参形态 `page:1, limit:1` 是 defaultData.js `getRequestDefaultData` 的固定形态（table 字段 limit=1，非 multi-table）→ 锁定**默认值回填**链路；
  2. 筛选条件：`defaultOptionConfig` 非空（会发回填请求）+ `prev` 含 empId + dataSource **无 requestUrl**（`getDataReqConfig` 只读 `field.requestUrl`，缺失 fallback `base/lov/findDatas`，defaultData.js:335）；
  3. 全模板唯一命中：**主表区 boeHeader.postId（岗位，order 47）**。
- **根因**：postId 配了默认值 `defaultOptionConfig='variable'` + `defaultValueOptions='DEPARTMENT'`；dataSource 只配了 `ajax: "base/initBoe/post"`（该键只被级联重查 billPrevField.js:211 / select 选项 initOptions.js:70 / selection.js:75 消费），**没配 requestUrl** → 默认值回填请求打到 LOV 通用接口；`prev={empId: boeHeader.employeeId}` 成为唯一业务入参（无 fieldSet→默认值变量不进参数、无 lovKey→qs 丢弃），请求体恰为 `page=1&limit=1&empId=xxx`。后端 findDatas 无 lovKey 定位查询配置而报错；前端 getRequestDefaultData 有空 catch 静默，页面无感知。
- **判据**：入参逐字匹配（table 字段 limit=1 + 唯一参数 empId）；请求时点在单据初始化（非用户交互）。
- **修复**：①配置侧：postId 的 dataSource 增加 `requestUrl: "base/initBoe/post"`（保留 ajax 供级联/select 链路）；②代码侧（更通用）：defaultData.js:335 fallback 链补 ajax——`field.requestUrl || field.ajax || service/lov/findDatas`。
- **排查启示**：模板外的接口报错，先用**入参形态反推发起代码**（page/limit=1 → 默认值回填；pageSize=5 → table-search 弹窗）；dataSource 的 `ajax` 与 `requestUrl` 是两条不同消费链路，配了 ajax 不等于默认值回填能用。

#### 案例 6：日常费用报账单-多币种报销"是否多币种报销"提单后查看显示 N（DTO 漏配字典翻译注解）

- **现象**（TAPD bug 1167410840001452651）：日常费用报账单提单后在查看页（`/boe/#/bill/view`，billStatus=view），基本信息区"是否多币种报销"显示原始码值 `N`，期望"否"；同页"报账模式""纸质附件"等字典字段显示正常。
- **字段形态**：story 1356299 多币种报销改造新增的主表区 select 字典字段——`multiCurrencyReimbursement`，字典"是否Y/N"（fastCode=YOrN），labelCode=`multiCurrencyReimbursementName`，defaultOption=N。字段配置 CSV（`insert_boe_field_yinbangxiong_20260909.csv`）与模板 JSON 配置本身无误。
- **链路实证**：
  1. 前端查看态：`areaRow.vue:109` `v-model:label="data[field.labelCode]"` → `billField.vue` `showFieldValue = currentLabel || currentValue`；查看态不执行字典初始化（`billField.vue` created `if (!this.billEdit) return;`、`areaRow.vue` created 仅 billEdit 绑定事件）→ `data[labelCode]` 为空 → 显示码值 N。
  2. 后端查询：`boe/core/editDraftBoe` → `doEditQuery`，返回 `cn.ztessc.dto.boe.ZfsBoeHeaderDTO`；同 DTO 中报账模式（:702 REIMBURSEMENT_MODE）、纸质附件（:382 PAPER_ACCESSORIES）、instructionIsPreGeneratedFlag（:1549 'YOrN'）、qcFlag（:2921 'YOrN'）等均带 `@BaseDataTranslate(dataType=SYSDICT_BASE, method=findByCodeAndParentCode, params="'字典码',字段,groupId", showCol="xxxName=name")` 查询时回填 name——正常显示。
  3. 差集：`multiCurrencyReimbursement`（:453）**只加了字段本身，漏配注解和 `multiCurrencyReimbursementName` 属性** → 返回无 name。
  4. 为何"提单后"才暴露：编辑态当场 initOptions 会把 dictName 写入 `data[labelCode]` 显示正常，但 name 不落库（entity/表无此列，保存时丢弃），重新打开查看页即露馅。
- **根因**：后端 DTO 新增字典字段时未按既有模式补 `@BaseDataTranslate` 注解 + xxxName 回显属性，查看态前端又无兜底翻译，码值直接漏出。
- **修复**（2026-09-16，评论 1167410840002045995）：`ZfsBoeHeaderDTO.multiCurrencyReimbursement` 补注解 `params="'YOrN',multiCurrencyReimbursement,groupId", showCol="multiCurrencyReimbursementName=name"` + 新增 `multiCurrencyReimbursementName` 属性。纯查询时翻译，不改表、无需数据修复，存量单据生效；日常/差旅 4 个模板共用 boeHeader DTO，一处修复全覆盖；前端零改动。
- **排查启示**：主表区新增 select 字典字段是"配置+后端注解"双要件，只发字段配置 CSV 不发 DTO 注解必踩此坑；"编辑态正常、查看态显示码值"先查 DTO 有无 `@BaseDataTranslate`/xxxName，再查前端 billEdit 分支——两条件是"或"关系，编辑态的显示正确会掩盖后端缺配。

#### 案例 7：ZNYSD01 差旅申请单 AI智报默认值带出错的人（出行人=郭斌斌 而非申请人，TAPD 1161646934001461452）

- **现象**：AI 智报会话提单（"帮我提交一份明天公干去广州的出差申请单"），AI 预览中出行人=郭斌斌（同部门 empNo 最大的员工），而模板配置出行人默认值=选择变量-申请人。PC 端页面配置（defaultData.js 默认值回填）正常，仅 AI 智报链路出错。
- **模板配置**（正确，非配置问题）：申请明细区 other.travelerEmpId（出行人员，fieldId=e3d8cdbe-2851-6864-e053-3d9c12ac3177），sys_boe_page_field.extend_params 高级属性：defaultOptionConfig=variable + defaultValueOptions=EMPLOYEE + dataSourceType=002（预设数据源），dataSource.requestUrl=boe/initBoe/travelEmpForApply，prev={deptId: boeHeader.employeeDeptId}，trans=[{from: employeeId, to: travelerEmpId}, {from: employeeName, to: travelerEmpName}, ...]，数据源名"差旅申请单-人员（带出主岗部门成本中心）"。注意 template 串里的字段对象不含 default*，默认值属性在 extendParams，靠 findTemplateMergeByBoeTypeCode 合并。
- **根因链**（aiag 默认值链路 + DS 过滤参数名不匹配）：
  1. BoeFieldsAnalyzeNodeNew.getFields:1210 → DefaultValueParseUtils.initDefaultValue → handleDefaultValue：variable EMPLOYEE → getDefaultValueByOptionValue 取 boeHeader.employeeId（申请人，正确）→ aiAgId=申请人id；
  2. handleDatasourceDefaultValue → findByDs（Feign 到 zfs-boe /ai/findByDs）→ AiDsFactory → 002 预设数据源 AiPreDsService → AiBaseDsService.findByRequestUrl：handlePrev 传 deptId=申请人部门；handleAiAgCondition 用 getIdKey 定过滤参数名，AiPreDsService.getIdKey=getParamKeyFromTrans(fieldCode, trans)——**取 trans 中 to=travelerEmpId 的 from，即参数名 employeeId**（无 _IN/_EQ 后缀）；
  3. InitBoeFormDataService.findEmpForApply（zfs-boe-release:1292）**只转译 employeeId_IN→id_IN**（单据同步批量校验场景加的），裸 employeeId 原样透传；下游 SysEmpService.findCompanyByEmp（zfs-public:4941）查 SysEmpVEntity，主键列是 id（employeeId 不是视图列）→ ConditionUtils.splicingCondition 静默丢弃该过滤 → 查询退化为"申请人部门全员"，排序 empNo DESC；
  4. aiag handleDatasourceDefaultValue **无条件取 dataSourceDTOS.get(0)** → 部门内 empNo 最大者（郭斌斌）回填 travelerEmpId/travelerEmpName。
- **验证判据**：①对比调用：travelEmpForApply 传 employeeId=<id> 返回部门全员（第一行非本人），传 employeeId_IN=<同一id> 只返回本人（已有转译），即可实锤；②aiag 日志确认 handleAiAgCondition 发出的参数名是 employeeId；③SQL 验证郭斌斌与测试账号同部门且 empNo DESC 第一行。
- **修复**：①（推荐，最小对称）findEmpForApply 的 AI_GENERATED 转译块补 employeeId / employeeId_EQ → id_EQ；②（aiag 通用兜底，可选）handleDatasourceDefaultValue 回填前校验 DS 第一行 aiagId 与字段 aiAgId 一致，不一致不回填（需评估"本就想取第一行"的场景）。
- **排查启示**：预设数据源(002)的 AI 过滤参数名不是 fieldSet.id，而是 **trans.from**（getParamKeyFromTrans）；数据源接口新增"AI 默认值/批量校验"类过滤参数时必须显式支持并转译（下游 JPA 视图列名与 boe 字段名不一致时会被 splicingCondition 静默忽略，表现为"过滤失效+取第一行"错值，而非报错）。

#### 案例 8：DIDA030 国际差旅报销单驳回改报销公司重提后付款账号不更新（TAPD 1161646934001465080，道旅 DIDA-BX2610150028）

- **现象**：单据被报销公司会计驳回后修改了报销公司（报账主体 leId），发起人重新提交，支付区付款账号仍是旧主体的账户 → 推送司库的付款申请单付款主体错误、支付指令付款主体错误、凭证错误。
- **模板配置**（DIDA030 v70，非缺数据源）：支付区 paymentAccountId（付款账号，fieldType=table）dataSource=`base/companybank/page`，static collectionTypes=RP0002,RP0003，**prev 只有 `{groupId: boeHeader.groupId, currencyCode: boeHeader.paymentCurrency}`，没配 leId**；trans=[id→paymentAccountId, bankAccountNum→paymentAccount, bankAccountName→paymentAccountName]；无 ajax、无 defaultOptionConfig。对比同区 vendorId（收款方）prev 配了 leId——付款账号漏配。主表区 leId（报销公司，"主表区-核算主体-可编辑"）trans 含 currencyCode→paymentCurrency，nextField 推 standardCurrency 系列到支付区但不含付款账号字段。
- **根因链**（配置缺陷 + 后端跳过重查，注释自证）：
  1. 前端级联断链：改报销公司 A→B 时，paymentAccountId 的 prev 不含 leId → 不级联清空；仅当 leId 的 trans 把 paymentCurrency 改成不同值（A/B 本位币不同）才间接触发清空——同本位币主体间切换完全不断链，旧账号原样保留。
  2. 后端只在空值时查找：URule"校验付款银行账号"方法 `BoeFormValidateCoreMethods.validataBoeCompanyBank`（zfs-rule-core:1866，:1992-1996，ByBoeType 版 :2124-2126 同构）仅当 `StrUtil.isBlank(paymentAccountId)` 时按账户分配配置 getBankNumV2（入参 leId+currencyCode+vendorId+boeTypeId+bizId）自动查找；**源码注释原文 `// ID为空表示是新增的行，驳回zfsBoePaymentsDTO.getPaymentAccount()有值`**——驳回重提时账号有值直接沿用，且不校验账号所属主体（sys_company_bank.fu_id）与单据当前 leId 一致性。
  3. 影响链：旧主体付款账号随支付行保存 → 司库付款申请/指令付款主体错 → 凭证错。
- **验证判据**：①`SELECT h.le_id, p.payment_account_id FROM zfs_boe_header h JOIN zfs_boe_payments p ON p.boe_id=h.id WHERE h.boe_code='DIDA-BX2610150028'`；②base 库 `SELECT fu_id FROM sys_company_bank WHERE id='<payment_account_id>'`——fu_id≠le_id 且单据已重新提交即实锤；③复现：提单（主体A）→驳回→改报销公司为主体B（与 A 同本位币）→重提→查库付款账号仍是 A 的。
- **修复**：①模板级：DIDA030 支付区 paymentAccountId 的 dataSource.prev 补 `"fuId": "boeHeader.leId"`（注意 key 必须是 fuId——companybank/page 接口按 fuId 过滤核算主体 `and t1.FU_ID=:fuId`，SysCompanyBankVService.queryPageBySql:155，不识别 leId；前端 billField.vue prev computed 的 key 即请求参数名）——改报销公司即级联清空付款账号（trans 目标 paymentAccount/paymentAccountId/paymentAccountName 一并清）+ 弹窗按当前主体过滤，重提时后端因空值自动按新主体重查（现有机制闭环，模板导入走 InsertBoeConfigImpl）；②代码级（兜底，治本）：validataBoeCompanyBank 对非空 paymentAccountId 增加账号所属主体（fu_id）≠单据 leId 时重查/拦截，需按单据模板白名单豁免票据调拨等付款主体≠报销主体的特殊单据（参照 AbstractBoeFormCoreServiceImpl.copyBoePaymentsDTOs:6989 isNotNewFundAllocationBoeFlag 先例）；③存量数据：排查已驳回/草稿且付款账号 fu_id≠le_id 的单据，清空支付行 paymentAccountId/paymentAccount/paymentAccountName/payer/paymentBank/payerBankUnitedCode 让重提自动重查。
- **排查启示**：**"驳回重提后字段没刷新"类问题先看两处：模板里该字段 prev 是否包含被修改的前置字段；后端提单规则方法是不是"仅空值才查找"（`StrUtil.isBlank` 守卫）**。付款账号/收款账号这类后端自动填充字段，模板 prev 缺前置字段 + 后端空值守卫 = 双保险全失效；trans 里"代码→币种"的同值写入（同本位币主体切换）不会触发级联，是隐蔽的断链场景。
- **补充（2026-10-28，评论反馈后溯源）：平台已有字典 IS_CLEAR_PAYMENT_ACCOUNT 控制驳回清空付款账号**：
  - 报账参数 `IS_CLEAR_PAYMENT_ACCOUNT`（zfs-script-deploy V3.9.1 insert_boe_zfs_params.csv，语义"单据撤回/驳回至开始节点是否清空付款账号 Y/N"，源自湖北联投需求 1130507308001223556——他们反过来要求驳回**不**清空才加的开关）。
  - 消费点：`AbstractBoeFormCoreServiceImpl.clearPaymentAccountInfo`(:5261-5285)，审批回调 action∈{驳回102/撤回203/会签否决999} 且**单据回到起草节点（bizCode=QCJD，updateBoeStatus 回传的目标节点编码）**时触发；资金调拨单永不清理；**只有参数存在且值为 N 才跳过清空——Y 或参数不存在都清空（默认清）**。
  - 清空实现：`ZfsBoePaymentsDao.clearPaymentAccountInfo` JPQL 置 null zfs_boe_payments 的 paymentAccountId/payer/paymentBank/paymentAccount/payerBankUnitedCode（**不含 paymentAccountName**）；编辑页支付行经 doEditQuery→doPreview→loadBoeFormDto→getBoePaymentsDto 纯关系表读取，清空后重开页面付款账号为空，重提时后端空值自动按新主体重查——机制闭环。
  - **该机制失效的排查方向**（道旅字典 Y 仍复现 bug）：①道旅环境 zfs-boe 服务版本 < V3.9.1（参数行可能被实施先行插入，参数存在≠代码存在）；②驳回目标节点非起草节点（FMC"驳回到指定节点"驳到中间节点时 bizCode≠QCJD 不清空，查流转记录 targetBizCode）；③复现验证：造单→驳回回起草→查 zfs_boe_payments 五字段是否被置空。

<a id="field-document"></a>

## 字段及区域配置设计稿规范

> 来源文件：`knowledge/field-area-doc-format.md`。历史结论适用范围及冲突说明见本文“资料冲突与查询边界”。

来源：用户要求参照 `F:/ai_workspace/saas/doc/example/供应商协同—预付、报账单据字段及区域.xlsx`（WPS 生成）输出字段配置设计稿。首次应用于 CSSC 境内差旅费报销单（2026-10-23，产物 `F:/ai_workspace/saas/doc/cssc/3.CSSC-境内差旅费报销单-单据字段及区域.xlsx`，生成脚本 `F:/ai_workspace/saas/tmp_cssc/gen_xlsx.py`）。

### 文件结构：每单据 3 个 sheet

1. **通用单据字段**：Sheet 顶部先有**「单据信息」段**（合并单元格标题 + 说明行，2026-10-23 用户要求新增）：单据模板编码 boeTemplateCode（注明基准模板集团 GP00）、单据类型编码 boeTypeCode（新单据未定则写建议值并注明待确认）、集团编码 groupId（新建子单据所属集团，亦为备用字段/数据源核查口径）。其后按区域分段。每段结构 = 段落标题行（合并单元格，如"主表区字段说明"）+ 独立表头行 + 字段行。段落命名：`XX字段说明（区域编码，新增区域/复用模板…）`。区域间可用说明行（如"系统隐藏字段沿用基准模板"）补充。
2. **区域基础属性**：每区域一行。
3. **区域高级属性**：每区域一行。

### Sheet1 字段表表头（样例 19 列；实际使用时在"字段名"后插入"字段编码""字段归类"两列成 21 列）

```
字段名|字段编码|字段归类|字段类型|必填|编辑|预览|打印|清空|填单显示|审核显示|审核编辑|审批显示|审批编辑|移动端展示|移动端只读|最大长度|默认值|前置字段|数据来源及隔离规则|说明
```

#### 字段归类列（2026-10-23 用户要求新增）
- **空**：该字段有数据库实体列（复用实体列，或复用模板既有字段的存储方式）；
- **【存入缓存】**：新字段 fieldClassification=extendMap（MongoDB 扩展），字段编码列写**语义编码**（camelCase）；
- **【存入备用字段】**：新字段 fieldClassification=spareField，字段编码列**必须写明确 spareS 物理编码**（如 spareS51），语义编码在"数据来源及隔离规则"或"说明"列注明（格式：`spareS51（语义编码 goDate）`）——实施时接口/公式引用语义编码，物理落库看 spareS 编码，两者都不可丢。

#### 字段类型标准用语
文本展示 / 文本输入框 / 文本域输入框 / 数字输入框 / 金额输入框 / 日期选择框 / 日期时间选择框 / 下拉选择框 / 弹出选择框 / 输入弹出框 / 预设数据源。多页签引用写"弹出选择框（多页签）"。

#### 取值习惯（从样例归纳）
- 必填/编辑 等：是/否；动态条件写"动态必填"/"动态"，并在说明列写条件
- 填单人不可改但财务可改 → 编辑=否、审核编辑=是
- 头表区字段的新增行/删除行等行操作列填 `\`（区域基础属性表中头表区/附加区同样填 `\`）

#### 前置字段
写依赖/触发联动的字段，跨区域用 `区域-字段` 格式（如"货款结算明细区-总金额"），本区域直接写字段名。

#### 数据来源及隔离规则列
用全角冒号标签拼接，一行内可多个：
```
【数据来源】：xxx
【隔离规则】：xxx（可选）
```
**设计稿需额外标注存储方案**（本项目要求）：追加 `【存储】：复用实体列（ZFS_BOE_LINES.XXX）` / `新字段 spareS51（语义编码 goDate），存入备用字段（BB008）` / `新字段 goDate（语义编码），存入缓存` / `复用模板已有字段`。注意：不使用 extendS 列；备用字段编码分配前必须做物理槽核查（见 [字段联动、默认值与持久化](#linkage) 的区域→表映射与备用字段物理槽约束小节）。

### Sheet2 区域基础属性（11 列）

```
区域名|区域编码|区域类型|新增行|删除行|编辑非本人创建的行|删除非本人创建的行|新增并复制|移动端展示|必填|默认数据
```
区域类型用语：表单（form）/ 模版（temp）/ 表格（table）。

### Sheet3 区域高级属性（15 列）

```
区域名|初审编辑|空行展示|显示汇总|填单导入|初审导出|生成凭证|显示借款余额|查看发票|跨核算主体|核销类型|冲销类型|动态展示|动态名称|目标公式
```
不适用列填 `\`；目标公式列写汇总/联动公式说明。

### 读取样例的坑

样例是 WPS 生成的 xlsx，openpyxl 加载报 `TypeError: Fill() takes no arguments`——用 `F:/ai_workspace/saas/tmp_cssc/read_xlsx_raw.py`（zipfile+ElementTree 轻量解析，`read_xlsx(path)` 返回 `{sheet: {row: {col: value}}}`）读取。生成新 xlsx 用 openpyxl 无此问题。

