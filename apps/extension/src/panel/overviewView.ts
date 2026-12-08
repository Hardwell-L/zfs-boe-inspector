import type { BillWorkflowOverview, BoeInspectionSnapshot } from '@zfs-boe-inspector/shared-types';
import { record } from './inspectionView';

const PAGE_MODES: Readonly<Record<string, string>> = {
  init: '填单初始化', edit: '填单编辑', approval: '财务初审', audit: '业务审批', view: '只读查看', print: '打印',
};
const ACTIVE_NODE_STATES = new Set(['Created', 'Ready', 'Reserved', 'InProgress']);

function text(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function unavailable(value: unknown): boolean {
  const row = record(value);
  return Boolean(row.__truncated__) || ['truncated', 'circular', 'unreadable'].includes(String(row.__kind));
}

function legacyWorkflow(value: unknown): BillWorkflowOverview | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows = value.map(record).filter((node) => node.needDelete !== 'Y');
  if (!rows.length || rows.some((node) => !Object.keys(node).length || unavailable(node) || unavailable(node.state))) return undefined;
  const current = rows.find(({ state }) => !state || record(state).__kind === 'undefined' || ACTIVE_NODE_STATES.has(String(state)));
  if (!current) return rows.some(({ state }) => state === 'End') ? { ended: true } : undefined;

  const workflow: BillWorkflowOverview = {};
  const name = text(current.nodeName);
  if (name) workflow.currentNodeName = name;
  if (current.isFssc === 'Y' || current.isFssc === 'N') workflow.isFsscNode = current.isFssc === 'Y';
  const tasks = Array.isArray(current.hisTaskVList) ? current.hisTaskVList : [];
  const assignees = tasks.flatMap((task) => {
    const list = record(task).assigneeList;
    return Array.isArray(list) ? list.map((item) => text(record(item).assigneeName)).filter(Boolean) as string[] : [];
  });
  if (!assignees.length && typeof current.assigneeName === 'string') {
    for (const item of current.assigneeName.split(';')) {
      const slash = item.indexOf('/');
      const assignee = text(slash < 0 ? item : item.slice(slash + 1));
      if (assignee) assignees.push(assignee);
    }
  }
  if (assignees.length) workflow.currentAssignees = [...new Set(assignees)];
  // 历史行数不等于整个流程的节点总数。
  return Object.keys(workflow).length ? workflow : undefined;
}

type OverviewTone = 'error' | 'warning' | 'success';
interface OverviewRow { label: string; value: string; tone?: OverviewTone }

function presentRows(rows: Array<[label: string, value: string | undefined, tone?: OverviewTone | undefined]>): OverviewRow[] {
  return rows.flatMap(([label, value, tone]) => value ? [{ label, value, ...(tone ? { tone } : {}) }] : []);
}

function joinDisplay(first?: string, second?: string): string | undefined {
  return first && second && first !== second ? `${first} · ${second}` : first ?? second;
}

function exactArrayLength(value: unknown): number | undefined {
  return Array.isArray(value) && !value.some(unavailable) ? value.length : undefined;
}

function countLabel(value: number | undefined, unit = '个'): string | undefined {
  return value !== undefined ? `${value} ${unit}` : undefined;
}

const SUBMIT_HINT = {
  success: { text: '正常', tone: 'success' },
  warning: { text: '警告提示', tone: 'warning' },
  danger: { text: '阻断提示', tone: 'error' },
} as const;

export function buildOverviewModel(snapshot: BoeInspectionSnapshot, fieldCount: number, issueCount: number) {
  const raw = record(snapshot.runtime.rawBillData);
  const main = record(Array.isArray(raw.boeHeader) ? raw.boeHeader[0] : undefined);
  const overview = snapshot.overview;
  const legacyMode = text(snapshot.meta.boeStatus);
  const mode = text(overview?.pageStatus) ?? (legacyMode && Object.hasOwn(PAGE_MODES, legacyMode) ? legacyMode : undefined);
  const pageStatusText = mode && Object.hasOwn(PAGE_MODES, mode) ? PAGE_MODES[mode] : mode;
  const statusCode = text(overview?.businessStatus) ?? text(main.boeStatus);
  const statusName = text(overview?.businessStatusName) ?? text(main.boeStatusName);
  const businessStatusText = statusName && statusCode && statusName !== statusCode ? `${statusName} · ${statusCode}` : statusName ?? statusCode;
  const boeNo = text(overview?.boeNo) ?? text(main.boeNo);
  const boeTypeCode = text(snapshot.meta.boeTypeCode) ?? text(main.boeTypeCode);
  const boeTypeName = text(overview?.boeTypeName) ?? text(main.boeTypeName);
  const boeDate = (text(overview?.boeDate) ?? text(main.boeDate))?.replace(/^(\d{4}-\d{2}-\d{2})[T ].*$/, '$1');
  const collectedWorkflow = overview?.workflow;
  const hasCollectedNode = collectedWorkflow && (collectedWorkflow.currentNodeName !== undefined
    || collectedWorkflow.currentNodeIndex !== undefined || collectedWorkflow.ended === true);
  const workflow = hasCollectedNode ? collectedWorkflow : { ...legacyWorkflow(raw.wfHisTaskVDTOs), ...collectedWorkflow };
  const currentNode = workflow?.ended === true ? '流程已结束' : text(workflow?.currentNodeName);
  const index = workflow?.currentNodeIndex;
  const total = workflow?.totalNodes;
  const nodePosition = currentNode && workflow?.ended !== true && typeof index === 'number' && typeof total === 'number'
    && index >= 0 && index < total ? `${index + 1} / ${total}` : undefined;

  const context = overview?.context;
  const amounts = (context?.summaryAmounts ?? []).flatMap(({ code, label, value }): Array<[string, string]> => {
    const amount = text(value);
    return amount === undefined ? [] : [[text(label) ?? code, amount]];
  });
  const amountRows: Array<[string, string | undefined]> = amounts.length ? amounts : [
    ['申请金额', text(main.applyAmount)], ['支付金额', text(main.paymentAmount)],
  ];
  const operationTypeCode = text(snapshot.meta.operationTypeCode) ?? text(main.operationTypeCode);
  const employeeName = text(context?.employeeName) ?? text(main.employeeName);
  const deptName = text(context?.deptName) ?? text(main.employeeDeptName) ?? text(main.deptName);
  const contextRows = presentRows([
    ['报账人 / 部门', joinDisplay(employeeName, deptName)],
    ['核算主体', joinDisplay(text(context?.leName) ?? text(main.leName), text(context?.leCode) ?? text(main.leCode))],
    ['业务类型', joinDisplay(text(context?.operationTypeName) ?? text(main.operationTypeName), operationTypeCode)],
    ['报账币种', text(context?.currency) ?? text(main.paymentCurrency)],
    ...amountRows,
  ]);

  const health = overview?.health;
  const hint = health?.submitStatus ? SUBMIT_HINT[health.submitStatus] : undefined;
  const healthRows = presentRows([
    ['页面提交提示', hint?.text, hint?.tone],
    ['单据合规异常字段', countLabel(health?.complianceFieldCount), health?.complianceFieldCount ? 'warning' : undefined],
    ['智审风险字段', countLabel(health?.riskFieldCount), health?.riskFieldCount ? 'warning' : undefined],
    ['配置的操作', text(health?.buttons?.join('、'))],
  ]);
  const counts = overview?.counts;
  const areaCount = counts?.areaCount ?? (snapshot.meta.compatibility?.collection?.status === 'unavailable' ? undefined : exactArrayLength(snapshot.config.template));
  const invoiceCount = counts?.invoiceCount ?? exactArrayLength(raw.invoiceDTOS);
  const files = Array.isArray(raw.fileList) || unavailable(raw.fileList) ? raw.fileList : raw.zfsAttachmentDtos;
  const attachmentCount = counts?.attachmentCount ?? exactArrayLength(files);

  return {
    header: { title: boeTypeName ?? boeTypeCode ?? '单据', boeTypeCode, boeNo, businessStatusText, pageStatusText, shareNode: overview?.shareNode },
    metrics: [
      { label: '业务状态', value: businessStatusText ?? '未采集' },
      { label: '当前节点', value: currentNode ?? '未采集' },
      { label: '页面模式', value: pageStatusText ?? '未采集' },
      { label: '字段数量', value: String(fieldCount) },
    ],
    issueCount,
    contextRows,
    healthRows,
    workflowRows: presentRows([
      ['流程模板', text(workflow?.templateName)],
      ['当前节点', currentNode],
      ['节点序号（已采集）', nodePosition],
      ['节点处理人', workflow?.currentAssignees?.join('、')],
      ['节点类型', workflow?.isFsscNode === true ? '财务审核节点' : undefined],
      ['共享节点', overview?.shareNode === undefined ? undefined : overview.shareNode ? '是' : '否'],
    ]),
    identityRows: presentRows([
      ['模板编码', text(overview?.boeTemplateCode) ?? text(main.boeTemplateCode)],
      ['单据日期', boeDate],
      ['单据 ID', text(overview?.boeId) ?? text(main.boeId) ?? text(main.id) ?? text(main.billId)],
      ['来源系统编码', text(snapshot.meta.sourceSystemCode) ?? text(main.sourceSystemCode)],
      ['页面编辑状态', overview?.editable === undefined ? undefined : overview.editable ? '可编辑' : '不可编辑'],
      ['页面路径', text(overview?.routePath)],
      ['区域数', countLabel(areaCount)],
      ['发票数', countLabel(invoiceCount, '张')],
      ['附件数', countLabel(attachmentCount, '份')],
    ]),
  };
}
