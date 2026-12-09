import type { RuleDiagnostics } from '@zfs-boe-inspector/core';
import { computed, markRaw, onBeforeUnmount, reactive, watch } from 'vue';
import type { BoeInspectionSnapshot, InspectionSelection, RuleEvaluation, TraceSession } from '@zfs-boe-inspector/shared-types';
import { AI_SYSTEM_PROMPT, buildAiEvidence, createRedactor, scopeIdentity, scopeLabel, type AiEvidence } from './aiContext';
import { prepareAiRequest, defaultAiSettings, loadAiSettings, saveAiSettings, streamAnswer, testAiConnection, validateRequestLimit, type AiRequestBody, type PreparedAiRequest, type AiSettings, type ChatMessage, type StreamResult } from './aiClient';
import { bytes, createTextBatch, recentHistory, sentEvidence } from './aiConversation';
import { scopeIssues } from './aiScopes';
import { deleteAiHistory, historyFromSession, loadAiHistory, saveAiHistory, type AiHistory } from './aiHistory';
import { KNOWLEDGE_LIMITS, knowledgeQuery, type KnowledgeHit } from './knowledge';
import { listKnowledge, searchKnowledge } from './knowledgeStore';
import { knowledgeRevision, useKnowledgeBase } from './useKnowledgeBase';

export interface AiSource { snapshot: BoeInspectionSnapshot; evaluations: RuleEvaluation[]; pageId: string; diagnostics?: RuleDiagnostics }
export type FrozenEvidence = ReturnType<typeof sentEvidence>[number] & Pick<AiEvidence, 'kind' | 'group'> & { selection?: InspectionSelection };
export interface AiAnswer {
  id: number; context: number; sentAt: string; capturedAt: string; question: string; answer: string;
  status: StreamResult['status'] | 'streaming'; error: string; evidence: FrozenEvidence[];
  scopes: string[]; service: Pick<AiSettings, 'model' | 'baseUrl' | 'maxTokens' | 'protocol' | 'addressMode' | 'reasoningEffort' | 'chatTokenMode'>;
  baseMessages: ChatMessage[]; requests: AiRequestBody[]; omitted: number;
}
export interface AiSession {
  id: number; title: string; customTitle: boolean; historyId: string; createdAt: string; binding: string; source: AiSource; draft: string;
  scopes: InspectionSelection[]; eventId: string; trace: TraceSession | undefined; includeFormattedDto: boolean;
  evidence: AiEvidence[]; answers: AiAnswer[]; context: number; basis: string; conditionsChanged: boolean;
  redact: ReturnType<typeof createRedactor>; error: string; note: string; scrollTop: number; followLatest: boolean;
  collapsed: boolean; staleDraft: boolean;
  knowledgeEnabled: boolean; knowledgeHits: KnowledgeHit[]; knowledgeQuery: string; knowledgeKey: string; knowledgeNote: string;
}
interface ActiveRequest { id: number; sessionId: number; phase: 'preparing' | 'generating'; controller: AbortController; flush?: () => void }
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const sourceIdentity = (source: AiSource) => JSON.stringify([source.pageId, source.snapshot.meta.projectCode, source.snapshot.meta.environment, source.snapshot.instanceId,
  // 旧 Adapter 无组件身份时，仍以数据变化保守判断是否换了草稿。
  source.snapshot.instanceId.endsWith(':active') ? source.snapshot.meta.runtimeInstanceKey ?? source.snapshot.runtime.rawBillData : null]);
const evidenceIdentity = (item: AiEvidence) => JSON.stringify([item.path, item.kind, item.selection ? scopeIdentity(item.selection) : '']);
const message = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);
const requestLimitLabel = (bytesValue: number) => `${Math.round(bytesValue / 1000)} KB`;

export function useAiWorkspace(readSource: (session: AiSession) => Promise<AiSource>) {
  const knowledge = useKnowledgeBase();
  const initialState = {
    sessions: [] as AiSession[], activeId: 0, tab: 'conversation' as 'conversation' | 'evidence' | 'settings' | 'history' | 'knowledge',
    source: undefined as AiSource | undefined, request: undefined as ActiveRequest | undefined,
    settings: { ...defaultAiSettings }, settingsReady: false, saving: false, settingsNote: '', settingsError: '',
    test: { status: 'idle' as 'idle' | 'testing' | 'success' | 'warning' | 'error', message: '' },
    closed: undefined as { session: AiSession; index: number } | undefined, pickerSessionId: 0,
    history: [] as AiHistory[], historyReady: false, historySaving: 0, historyError: '', historyDeleting: '',
  };
  // 明确业务状态类型，避免 Vue 对递归 JSON 证据无限展开。
  const state = reactive<object>(initialState) as typeof initialState;
  let sessionSequence = 0;
  let answerSequence = 0;
  let requestSequence = 0;
  let testSequence = 0;
  let disposed = false;
  let activated = false;
  let historyStarted = false;
  let historyLoading = false;
  const historySecrets = new Set<string>();
  const historyTimers = new Map<string, number>();
  const historyWrites = new Map<string, Promise<void>>();
  const failedHistory = reactive(new Map<string, AiHistory>());
  const deletedHistory = reactive(new Set<string>());
  const historyUnsaved = computed(() => failedHistory.size);
  const current = computed(() => state.sessions.find((session) => session.id === state.activeId));
  const busy = computed(() => Boolean(state.request || state.test.status === 'testing' || state.saving || !state.settingsReady || knowledge.state.busy));
  const configured = computed(() => Boolean(state.settings.baseUrl.trim() && state.settings.model.trim() && state.settings.key.trim()));
  const available = (session: AiSession) => Boolean(state.source && sourceIdentity(state.source) === session.binding && !session.staleDraft);
  const mutable = (session: AiSession) => !busy.value && available(session) && !state.pickerSessionId;

  const pendingHistory = new Map<string, AiHistory>();
  function writeHistory(entry: AiHistory) {
    pendingHistory.set(entry.id, entry);
    if (historyWrites.has(entry.id)) return;
    state.historySaving += 1;
    // 慢存储只保留一份最新待写快照，避免积压所有中间回答。
    const pending = Promise.resolve().then(async () => {
      while (pendingHistory.has(entry.id) && !deletedHistory.has(entry.id)) {
        const latest = pendingHistory.get(entry.id)!;
        pendingHistory.delete(entry.id);
        try {
          const saved = await saveAiHistory(latest);
          if (!saved) forgetHistory(entry.id);
          failedHistory.delete(entry.id);
          if (!failedHistory.size) state.historyError = '';
        } catch {
          failedHistory.set(entry.id, latest);
          state.historyError = '问答历史保存失败（可能空间不足），内容暂留当前面板，请重试保存。';
        }
      }
    }).finally(() => { state.historySaving -= 1; historyWrites.delete(entry.id); });
    historyWrites.set(entry.id, pending);
  }

  function persist(session: AiSession) {
    window.clearTimeout(historyTimers.get(session.historyId)); historyTimers.delete(session.historyId);
    if (!session.answers.length || deletedHistory.has(session.historyId) || state.historyDeleting === session.historyId) return;
    const entry = historyFromSession(session, historySecrets);
    const index = state.history.findIndex((item) => item.id === entry.id);
    if (index < 0) state.history.unshift(entry); else state.history.splice(index, 1, entry);
    writeHistory(entry);
  }
  function scheduleHistory(session: AiSession) {
    if (deletedHistory.has(session.historyId) || state.historyDeleting === session.historyId || historyTimers.has(session.historyId)) return;
    historyTimers.set(session.historyId, window.setTimeout(() => persist(session), 1500));
  }
  function retryHistory() {
    if (state.historySaving || state.historyDeleting) return;
    for (const entry of failedHistory.values()) writeHistory(entry);
  }
  function forgetHistory(id: string) {
    deletedHistory.add(id); pendingHistory.delete(id);
    window.clearTimeout(historyTimers.get(id)); historyTimers.delete(id);
    failedHistory.delete(id);
    state.history = state.history.filter((entry) => entry.id !== id);
  }
  const historyDisabled = (session: AiSession) => deletedHistory.has(session.historyId);
  async function deleteHistory(id: string) {
    if (state.historyDeleting || !state.historyReady || !state.history.some((entry) => entry.id === id)) return;
    state.historyDeleting = id;
    window.clearTimeout(historyTimers.get(id)); historyTimers.delete(id);
    try {
      await historyWrites.get(id);
      await deleteAiHistory(id);
      forgetHistory(id);
    } catch {
      state.historyError = '删除问答历史失败，记录已保留，请重新删除。';
      const session = state.sessions.find((item) => item.historyId === id);
      if (session?.answers.length) {
        // 删除期间可能收到新回答；失败时保留最新内容，仍可通过历史页重试保存。
        const entry = historyFromSession(session, historySecrets);
        failedHistory.set(id, entry);
        state.history = state.history.map((item) => item.id === id ? entry : item);
      }
    } finally { state.historyDeleting = ''; }
  }
  async function reloadHistory() {
    if (historyLoading || state.historySaving || state.historyDeleting) return;
    historyLoading = true;
    state.historyReady = false;
    try {
      const saved = await loadAiHistory();
      // 保存失败的本面板记录仍保留，不能被磁盘旧版本覆盖。
      const entries = new Map(saved.map((item) => [item.id, item]));
      for (const entry of failedHistory.values()) entries.set(entry.id, entry);
      for (const local of state.history) {
        const stored = entries.get(local.id);
        if (stored && local.updatedAt >= stored.updatedAt) entries.set(local.id, local);
      }
      state.history = [...entries.values()];
      if (!failedHistory.size) state.historyError = '';
    } catch (reason) { state.historyError = message(reason); }
    finally { state.historyReady = true; historyLoading = false; }
  }

  function rebuild(session: AiSession) {
    const previous = new Map(session.evidence.map((item) => [evidenceIdentity(item), item]));
    const source = session.source;
    const evidence = buildAiEvidence(source.snapshot, session.scopes, source.evaluations, session.trace, { includeFormattedDto: session.includeFormattedDto, ...(source.diagnostics ? { diagnostics: source.diagnostics } : {}) });
    const event = session.trace?.events.find((item) => item.id === session.eventId);
    if (event) {
      const existing = evidence.find((item) => item.path === `trace.events.${event.id}`);
      if (existing) { existing.value = event; existing.automatic = false; existing.title = `所选过程 · ${event.method}`; }
      else evidence.push({ id: `E${evidence.length + 1}`, title: `所选过程 · ${event.method}`, path: `trace.events.${event.id}`, value: event, group: 'trace', kind: 'trace', automatic: false, included: true, original: false });
    }
    for (const item of evidence) {
      const old = previous.get(evidenceIdentity(item));
      if (old) {
        item.included = old.included;
        item.original = old.original && JSON.stringify(old.value) === JSON.stringify(item.value);
      }
    }
    session.evidence = evidence;
  }
  function frozenSource(source: AiSource): AiSource {
    const { diagnostics, ...data } = source;
    return markRaw({ ...clone(data), ...(diagnostics ? { diagnostics } : {}) });
  }
  function activate() {
    activated = true;
    if (!state.sessions.length && state.source) create();
    if (!historyStarted) {
      historyStarted = true;
      void reloadHistory();
      void knowledge.reload().then(() => { if (!state.sessions.length && state.source) create(); });
    }
  }
  function setSource(source: AiSource | undefined) {
    if (!source || (state.source && state.source.pageId !== source.pageId)) {
      // 无业务 ID 的草稿无法在断连/页面变化后证明仍是同一张单据。
      const sessions = state.closed ? [...state.sessions, state.closed.session] : state.sessions;
      for (const session of sessions) if (session.source.snapshot.instanceId.endsWith(':active')) session.staleDraft = true;
    }
    state.source = source ? markRaw(source) : undefined;
    if (state.request) {
      const owner = state.sessions.find((session) => session.id === state.request?.sessionId);
      if (!owner || !available(owner)) stop();
    }
    if (activated && source && !state.sessions.length) create();
  }
  function create(scopes: InspectionSelection[] = [], trace?: TraceSession, eventId = '', source = state.source) {
    if (!source || busy.value || state.pickerSessionId || disposed) return;
    const id = ++sessionSequence;
    state.sessions.push({ id, title: `新会话 ${id}`, customTitle: false, historyId: crypto.randomUUID(), createdAt: new Date().toISOString(), binding: sourceIdentity(source),
      source: frozenSource(source), draft: eventId ? '分析所选报错或过程，说明相关字段、原因、缺失证据及验证方法。' : '',
      scopes: clone(scopes), trace: trace ? clone(trace) : undefined, eventId, includeFormattedDto: false,
      evidence: [], answers: [], context: 0, basis: '', conditionsChanged: false, redact: createRedactor(), error: '', note: '',
      scrollTop: 0, followLatest: true, collapsed: false, staleDraft: false,
      knowledgeEnabled: false, knowledgeHits: [], knowledgeQuery: '', knowledgeKey: '', knowledgeNote: '' });
    const session = state.sessions[state.sessions.length - 1]!;
    rebuild(session); state.activeId = id; state.tab = 'conversation'; return session;
  }
  function select(id: number) {
    if (state.pickerSessionId || !state.sessions.some((session) => session.id === id)) return;
    state.activeId = id; state.tab = 'conversation';
  }
  function rename(id: number, title: string) {
    const session = state.sessions.find((item) => item.id === id);
    const value = title.trim().slice(0, 60);
    if (!session || !value || state.pickerSessionId) return;
    session.title = value; session.customTitle = true; persist(session);
  }
  function stop() {
    const request = state.request;
    if (!request) return;
    request.flush?.();
    request.controller.abort();
    const session = state.sessions.find((item) => item.id === request.sessionId);
    const answer = session?.answers.find((item) => item.status === 'streaming');
    if (answer && session) { answer.status = 'stopped'; persist(session); }
    state.request = undefined;
  }
  function close(id: number) {
    if (state.pickerSessionId || (busy.value && !state.request)) return;
    const index = state.sessions.findIndex((session) => session.id === id);
    const session = state.sessions[index];
    if (!session) return;
    if (state.request?.sessionId === id) stop();
    persist(session);
    state.closed = session.answers.length || session.draft.trim() || session.scopes.length || session.eventId || session.customTitle ? { session, index } : undefined;
    state.sessions.splice(index, 1);
    if (state.activeId === id) state.activeId = state.sessions[Math.max(0, index - 1)]?.id ?? 0;
    if (!state.sessions.length) create([], undefined, '', state.source ?? session.source);
  }
  function undoClose() {
    if (!state.closed || state.pickerSessionId) return;
    const { session, index } = state.closed;
    state.sessions.splice(Math.min(index, state.sessions.length), 0, session);
    state.closed = undefined; select(session.id);
  }
  function setScopes(session: AiSession, scopes: InspectionSelection[], fromPicker = false) {
    if (busy.value || !available(session) || (state.pickerSessionId && (!fromPicker || state.pickerSessionId !== session.id))) return;
    session.scopes = clone(scopes); session.conditionsChanged = true; rebuild(session);
  }
  function addScope(selection: InspectionSelection, sessionId = state.activeId, fromPicker = false) {
    const session = state.sessions.find((item) => item.id === sessionId);
    if (!session || session.scopes.some((item) => scopeIdentity(item) === scopeIdentity(selection))) return;
    setScopes(session, [...session.scopes, selection], fromPicker);
  }
  function changeEvidence(session: AiSession) { session.conditionsChanged = true; }
  function changeKnowledge(session: AiSession) {
    session.conditionsChanged = true;
  }
  function setKnowledgeEnabled(session: AiSession, enabled: boolean) {
    if (!mutable(session)) return;
    session.knowledgeEnabled = enabled; changeKnowledge(session);
  }
  function setKnowledgeQuery(session: AiSession, query: string) {
    if (!mutable(session)) return;
    session.knowledgeQuery = query; changeKnowledge(session);
  }
  function toggleKnowledgeHit(session: AiSession, id: string) {
    if (!mutable(session)) return;
    const hit = session.knowledgeHits.find((item) => item.id === id);
    if (hit) { hit.included = !hit.included; changeKnowledge(session); }
  }
  function knowledgeEvidence(session: AiSession): AiEvidence[] {
    if (!session.knowledgeEnabled) return [];
    const selected = session.knowledgeHits.filter((hit) => hit.included);
    const ids = new Map(selected.map((hit, index) => [hit.id, `K${index + 1}`]));
    return selected.map((hit, index) => ({
      id: `K${index + 1}`, title: `${hit.title} · ${hit.heading}`, path: `knowledge.${hit.id}`,
      value: { source: hit.source, heading: hit.heading, line: hit.line, version: hit.version || '未知', hash: hit.hash, text: hit.text,
        relatedEvidenceIds: (hit.relatedIds ?? []).filter((id) => ids.has(id)).map((id) => ids.get(id)!),
        missingRelatedSections: (hit.relatedIds ?? []).filter((id) => !ids.has(id)).map((id) => session.knowledgeHits.find((item) => item.id === id)?.heading ?? '正文缺失'),
        unresolvedReferences: hit.unresolvedReferences ?? [] },
      kind: 'knowledge', group: 'knowledge', automatic: true, included: true, original: false,
    }));
  }
  function knowledgeBytes(session: AiSession) { return bytes(sentEvidence(knowledgeEvidence(session), session.redact)); }
  function retrievalQuery(session: AiSession) {
    const keys = new Set<string>();
    const visit = (value: unknown, depth = 0) => {
      if (!value || typeof value !== 'object' || depth > 6) return;
      if (Array.isArray(value)) { value.slice(0, 50).forEach((item) => visit(item, depth + 1)); return; }
      for (const [key, item] of Object.entries(value)) {
        if (item !== null && item !== undefined && item !== '' && item !== false) keys.add(key);
        visit(item, depth + 1);
      }
    };
    session.evidence.filter((item) => item.included && item.kind === 'config').forEach((item) => visit(item.value));
    return knowledgeQuery(session.knowledgeQuery.trim() || session.draft, [...keys]);
  }
  function retrievalKey(session: AiSession) {
    return JSON.stringify([retrievalQuery(session), session.source.snapshot.meta.zfsPackages?.['@zfs/boe'] ?? '', knowledge.state.revision]);
  }
  const knowledgeStale = (session: AiSession) => session.knowledgeEnabled && session.knowledgeKey !== retrievalKey(session);
  async function retrieve(session: AiSession, request: ActiveRequest, force = false) {
    const documents = await listKnowledge();
    if (!live(request)) return;
    knowledge.state.documents = documents; knowledge.state.revision = knowledgeRevision(documents); knowledge.state.ready = true;
    const key = retrievalKey(session);
    if (!force && session.knowledgeKey === key) return;
    const result = await searchKnowledge(retrievalQuery(session), session.source.snapshot.meta.zfsPackages?.['@zfs/boe'] ?? '', request.controller.signal);
    if (!live(request)) return;
    // 检索期间若其他面板更新了文档，要求重试，避免混用索引版本。
    if (knowledgeRevision(await listKnowledge()) !== knowledge.state.revision) throw new Error('知识库已变化，请重新检索');
    if (!live(request)) return;
    session.knowledgeHits = result.hits; session.knowledgeKey = key; session.knowledgeNote = result.note;
    let skipped = 0; let selected = 0;
    const texts = new Set<string>();
    for (const hit of session.knowledgeHits.filter((item) => !item.relatedOnly).slice(0, KNOWLEDGE_LIMITS.automaticRoots)) {
      if (texts.has(hit.text)) continue;
      // 正文与已解析的一层关联作为一组预算；不为塞进正文而偷偷丢掉例外章节。
      const bundle = session.knowledgeHits.filter((item) => item.id === hit.id || hit.relatedIds?.includes(item.id));
      const added = bundle.filter((item) => !item.included);
      added.forEach((item) => { item.included = true; });
      if (knowledgeBytes(session) > KNOWLEDGE_LIMITS.requestBytes) { added.forEach((item) => { item.included = false; }); skipped += 1; }
      else { selected += 1; texts.add(hit.text); }
    }
    session.knowledgeNote += `；自动选入 ${selected} 组、共 ${session.knowledgeHits.filter((hit) => hit.included).length} 个章节${skipped ? `，${skipped} 组因预算不足未完整选入（未截断正文）` : ''}`;
    changeKnowledge(session);
  }
  async function findKnowledge(session: AiSession) {
    if (!session.knowledgeEnabled) return;
    const request = acquire(session);
    if (!request) return;
    try { await retrieve(session, request, true); }
    catch (reason) { if (live(request)) session.error = message(reason); }
    finally { release(request); }
  }
  function setDto(session: AiSession, enabled: boolean) {
    if (!mutable(session)) return;
    session.includeFormattedDto = enabled; session.conditionsChanged = true; rebuild(session);
  }
  function clearTrace(session: AiSession) {
    if (!mutable(session)) return;
    session.trace = undefined; session.eventId = ''; session.conditionsChanged = true; rebuild(session);
  }
  const evidenceViews = new WeakMap<AiSession, ReturnType<typeof createEvidenceView>>();
  function createEvidenceView(session: AiSession) {
    return computed(() => {
      const selected = [...session.evidence.filter((item) => item.included), ...knowledgeEvidence(session)];
      const evidence: FrozenEvidence[] = sentEvidence(selected, session.redact).map((item, index) => {
        const original = selected[index]!;
        return { ...item, kind: original.kind, group: original.group, ...(original.selection ? { selection: clone(original.selection) } : {}) };
      });
      return { evidence, serialized: JSON.stringify(evidence.map(({ id, title, path, value }) => ({ id, title, path, value }))) };
    });
  }
  function requestView(session: AiSession, settings: AiSettings = state.settings) {
    let view = evidenceViews.get(session);
    if (!view) { view = createEvidenceView(session); evidenceViews.set(session, view); }
    const { evidence, serialized } = view.value;
    const scopes = session.scopes.map((scope) => String(session.redact(scopeLabel(session.source.snapshot, scope))));
    const question = String(session.redact(session.draft));
    const history = recentHistory(session.conditionsChanged ? [] : session.answers.filter((answer) => answer.context === session.context && answer.status === 'complete')
      .map((answer) => ({ question: String(session.redact(answer.question)), answer: String(session.redact(answer.answer)) })));
    const messages: ChatMessage[] = [{ role: 'system', content: AI_SYSTEM_PROMPT }, ...history.messages,
      { role: 'user', content: `${JSON.stringify({ capturedAt: session.source.snapshot.capturedAt, scopes, question }).slice(0, -1)},"evidence":${serialized}}` }];
    return { evidence, scopes, question, messages, ...prepareAiRequest(settings, messages), omitted: history.omitted };
  }
  function reconcile(session: AiSession, settings: AiSettings) {
    const basis = JSON.stringify([{ ...session.source.snapshot, capturedAt: undefined }, session.scopes, session.trace, session.eventId,
      session.includeFormattedDto, session.evidence.map((item) => [evidenceIdentity(item), item.included, item.original]),
      knowledgeEvidence(session), serviceSettings(settings)]);
    if (session.basis && (session.conditionsChanged || session.basis !== basis)) session.context += 1;
    session.basis = basis; session.conditionsChanged = false;
  }
  function acquire(session: AiSession) {
    if (!mutable(session) || disposed) return;
    const request: ActiveRequest = { id: ++requestSequence, sessionId: session.id, phase: 'preparing', controller: markRaw(new AbortController()) };
    state.request = request; session.error = ''; session.note = ''; return request;
  }
  const live = (request: ActiveRequest) => !disposed && !request.controller.signal.aborted && state.request?.id === request.id;
  function release(request: ActiveRequest) { if (state.request?.id === request.id) state.request = undefined; }
  async function updateSnapshot(session: AiSession, request: ActiveRequest) {
    const source = await readSource(session);
    if (!live(request)) return false;
    if (sourceIdentity(source) !== session.binding || !available(session)) throw new Error('页面或单据已变化，请刷新插件并新建会话');
    session.source = frozenSource(source); state.source = markRaw(source); rebuild(session); return true;
  }
  async function refresh(session: AiSession) {
    const request = acquire(session);
    if (!request) return;
    try { if (await updateSnapshot(session, request)) session.note = '已刷新当前会话的数据'; }
    catch (reason) { if (live(request)) session.error = message(reason); }
    finally { release(request); }
  }
  function serviceSettings(settings: AiSettings): AiAnswer['service'] {
    const { model, baseUrl, maxTokens, protocol, addressMode, reasoningEffort, chatTokenMode } = settings;
    return { model, baseUrl, maxTokens, protocol, addressMode, reasoningEffort, chatTokenMode };
  }
  async function generate(answer: AiAnswer, settings: AiSettings, prepared: PreparedAiRequest, request: ActiveRequest) {
    validateRequestLimit(settings.maxRequestBytes);
    if (prepared.bytes > settings.maxRequestBytes) throw new Error(`请求超过 ${requestLimitLabel(settings.maxRequestBytes)}，请缩小范围`);
    if (!live(request)) return;
    state.request!.phase = 'generating'; answer.status = 'streaming'; answer.error = ''; answer.requests.push(markRaw(prepared.body));
    if (settings.key.trim()) historySecrets.add(settings.key.trim());
    const owner = state.sessions.find((session) => session.id === request.sessionId)!;
    persist(owner);
    const batch = createTextBatch((text) => {
      if (live(request)) { answer.answer += text; scheduleHistory(owner); }
    });
    request.flush = batch.flush;
    try {
      const result = await streamAnswer(settings, prepared, request.controller.signal, (text) => { if (live(request)) batch.push(text); });
      batch.flush();
      if (live(request)) { answer.status = result.status; answer.error = result.error ?? ''; persist(owner); }
    } finally { batch.flush(); delete request.flush; }
  }
  async function deliver(session: AiSession, prepared: ReturnType<typeof requestView>, settings: AiSettings, request: ActiveRequest, capturedAt: string) {
    session.answers.push({ id: ++answerSequence, context: session.context, sentAt: new Date().toISOString(), capturedAt,
      question: prepared.question, answer: '', status: 'streaming', error: '', evidence: clone(prepared.evidence), scopes: prepared.scopes,
      service: serviceSettings(settings), baseMessages: clone(prepared.messages), requests: [], omitted: prepared.omitted });
    if (session.answers.length === 1 && !session.customTitle) session.title = prepared.question.slice(0, 16) || `会话 ${session.id}`;
    session.draft = ''; session.followLatest = true;
    await generate(session.answers[session.answers.length - 1]!, settings, prepared, request);
  }
  async function send(session: AiSession) {
    if (!configured.value || !session.draft.trim() || (!session.scopes.length && !session.eventId)) return;
    const request = acquire(session);
    if (!request) return;
    const settings = { ...state.settings };
    const draft = session.draft;
    try {
      validateRequestLimit(settings.maxRequestBytes);
      if (!await updateSnapshot(session, request)) return;
      const issues = scopeIssues(session.source.snapshot, session.scopes);
      if (issues.length) throw new Error(issues.join('；'));
      if (session.eventId && (session.trace?.instanceId !== session.source.snapshot.instanceId || !session.trace.events.some((event) => event.id === session.eventId))) throw new Error('所选过程已失效，请重新选择');
      if (session.knowledgeEnabled) {
        await retrieve(session, request);
        if (!live(request)) return;
        if (knowledgeBytes(session) > KNOWLEDGE_LIMITS.requestBytes) throw new Error('所选文档超过 20 KB，请在范围与证据中减少章节');
      }
      reconcile(session, settings);
      const prepared = requestView(session, settings);
      if (!prepared.evidence.some((item) => item.kind !== 'knowledge')) throw new Error('请选择至少一项单据证据');
      if (prepared.bytes > settings.maxRequestBytes) throw new Error(`请求超过 ${requestLimitLabel(settings.maxRequestBytes)}，请调整范围后重新发送`);
      await deliver(session, prepared, settings, request, session.source.snapshot.capturedAt);
    } catch (reason) {
      if (live(request)) { session.error = message(reason); session.draft = draft; }
    } finally { release(request); }
  }
  async function continueAnswer(session: AiSession, answer: AiAnswer) {
    if (answer.status !== 'length' || answer.context !== session.context || session.conditionsChanged
      || JSON.stringify(answer.service) !== JSON.stringify(serviceSettings(state.settings))) {
      session.error = '分析条件已变化，请重新提问'; return;
    }
    const request = acquire(session);
    if (!request) return;
    const settings = { ...state.settings, ...answer.service };
    try {
      // 核对页面身份，但续写仍使用原回答的冻结证据。
      const source = await readSource(session);
      if (!live(request)) return;
      if (sourceIdentity(source) !== session.binding) throw new Error('页面或单据已变化，请重新提问');
      await generate(answer, settings, prepareAiRequest(settings, [...clone(answer.baseMessages), { role: 'assistant', content: answer.answer },
        { role: 'user', content: '请从断点继续，不重复已有内容，继续使用原证据编号，完成结论和建议。' }]), request);
    } catch (reason) { if (live(request)) session.error = message(reason); }
    finally { release(request); }
  }
  watch(() => JSON.stringify(serviceSettings(state.settings)), () => {
    for (const session of state.sessions) session.conditionsChanged = true;
    if (state.closed) state.closed.session.conditionsChanged = true;
  }, { flush: 'sync' });
  watch(() => [state.settings.baseUrl, state.settings.model, state.settings.key, state.settings.maxTokens, state.settings.maxRequestBytes, state.settings.idleTimeoutSeconds, state.settings.protocol, state.settings.addressMode, state.settings.reasoningEffort, state.settings.chatTokenMode], () => {
    testSequence += 1; state.test = { status: 'idle', message: '' };
  }, { flush: 'sync' });
  watch(() => knowledge.state.revision, () => {
    for (const session of state.closed ? [...state.sessions, state.closed.session] : state.sessions) {
      session.knowledgeKey = '';
      if (session.knowledgeEnabled) session.conditionsChanged = true;
    }
  }, { flush: 'sync' });
  async function load() {
    try { state.settings = await loadAiSettings(); }
    catch (reason) { if (!disposed) state.settingsError = message(reason); }
    if (disposed) return;
    state.settingsReady = true;
    if (activated && !state.sessions.length && state.source) create();
  }

  async function save(clearKey = false) {
    if (busy.value) return;
    state.saving = true; state.settingsError = ''; state.settingsNote = '';
    try {
      if (clearKey) state.settings.key = '';
      await saveAiSettings({ ...state.settings }); state.settingsNote = clearKey ? '已清除 Key' : '设置已保存';
    } catch (reason) { state.settingsError = message(reason); }
    finally { state.saving = false; }
  }
  async function test() {
    if (busy.value) return;
    const id = ++testSequence;
    const settings = { ...state.settings };
    state.test = { status: 'testing', message: '正在测试模型…' };
    try {
      const result = await testAiConnection(settings);
      if (!disposed && id === testSequence) state.test = result;
    } catch (reason) { if (!disposed && id === testSequence) state.test = { status: 'error', message: `✕ ${message(reason)}` }; }
  }
  onBeforeUnmount(() => {
    // 先提交尚未刷新的文本，再让请求失效。
    stop(); disposed = true; testSequence += 1;
    for (const session of state.sessions) if (historyTimers.has(session.historyId)) persist(session);
  });
  const workspace = { state, current, busy, configured, available, mutable, setSource, activate, create, select, rename, close, undoClose, stop,
    knowledge, changeKnowledge, setKnowledgeEnabled, setKnowledgeQuery, toggleKnowledgeHit,
    findKnowledge, knowledgeBytes, knowledgeStale,
    retryHistory, reloadHistory, historyUnsaved, deleteHistory, historyDisabled,
    setScopes, addScope, changeEvidence, setDto, clearTrace, requestView, refresh, send, continueAnswer, load, save, test };
  return reactive<object>(workspace) as Omit<typeof workspace, 'current' | 'busy' | 'configured' | 'historyUnsaved'>
    & { current: AiSession | undefined; busy: boolean; configured: boolean; historyUnsaved: number };
}
export type AiWorkspace = ReturnType<typeof useAiWorkspace>;
