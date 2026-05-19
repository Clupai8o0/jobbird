// Thin client for the FastAPI backend. The server returns data already in the
// shapes declared in ./types, so this layer is just fetch + light shaping for
// the two endpoints whose wire format differs slightly from the UI types.

import type {
  Application,
  ApplicationStatus,
  Brief,
  BriefListItem,
  Config,
  FilterRules,
  HealthStatus,
  HistoryEntry,
  InsightAskResponse,
  IntegrityReport,
  MarketInsight,
  RoleTargets,
  RoleTargetsResponse,
  RunRequest,
  RunStatus,
  ScoringWeights,
  SourceOptions,
  Sources,
  StudentAvailability,
  TargetEmployers,
  TrackerData,
  TrackJobInput,
} from './types'

const BASE = '/api'

// ─── Chat API ────────────────────────────────────────────────────────────────

export interface ChatRequest {
  message: string
  session_id?: string
}

export interface ChatResponse {
  response: string
  session_id: string
  tool_calls_used: number
  tool_calls_remaining: number
}

export async function sendChatMessage(req: ChatRequest): Promise<ChatResponse> {
  return fetchJSON<ChatResponse>('/chat', {
    method: 'POST',
    body: JSON.stringify(req),
  })
}

// ─── Market insight ──────────────────────────────────────────────────────────

export async function getLatestMarketInsight(): Promise<MarketInsight | null> {
  // Distinguish "no snapshot yet" (404) from network errors so the UI can show
  // a first-time empty state instead of an error banner.
  const res = await fetch(`${BASE}/market-insight/latest`, {
    headers: { 'Content-Type': 'application/json' },
  })
  if (res.status === 404) return null
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${await res.text()}`)
  }
  return res.json() as Promise<MarketInsight>
}

export function refreshMarketInsight(): Promise<MarketInsight> {
  return fetchJSON<MarketInsight>('/market-insight/refresh', { method: 'POST' })
}

export function askMarketInsight(question: string): Promise<InsightAskResponse> {
  return fetchJSON<InsightAskResponse>('/market-insight/ask', {
    method: 'POST',
    body: JSON.stringify({ question }),
  })
}

async function fetchJSON<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`API error ${res.status}: ${text}`)
  }
  return res.json() as Promise<T>
}

async function patchJSON<T>(path: string, body: unknown): Promise<T> {
  return fetchJSON<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
}

// ─── Health & briefs ──────────────────────────────────────────────────────────

export function getHealth(): Promise<HealthStatus> {
  return fetchJSON<HealthStatus>('/health')
}

export function getLatestBrief(): Promise<Brief> {
  return fetchJSON<Brief>('/brief/latest')
}

export function getBriefByDate(date: string): Promise<Brief> {
  return fetchJSON<Brief>(`/brief/${date}`)
}

export function getBriefList(): Promise<BriefListItem[]> {
  return fetchJSON<BriefListItem[]>('/brief/list')
}

export function getHistory(): Promise<HistoryEntry[]> {
  return fetchJSON<HistoryEntry[]>('/history')
}

// ─── Runtime config ───────────────────────────────────────────────────────────

interface RawConfig {
  env: { vault_path: string; profile_path: string | null; claude_model: string; log_level: string }
  llm: import('./types').LLMConfig
  sources_enabled: Record<string, boolean>
  scoring_weights: ScoringWeights
  filter_rules: FilterRules
  role_targets: RoleTargets
  student_availability: StudentAvailability
}

export async function getConfig(): Promise<Config> {
  const raw = await fetchJSON<RawConfig>('/config')
  return {
    vault_path: raw.env.vault_path,
    profile_path: raw.env.profile_path ?? null,
    claude_model: raw.env.claude_model,
    log_level: raw.env.log_level,
    sources_enabled: raw.sources_enabled,
    scoring_weights: raw.scoring_weights,
    filter_rules: raw.filter_rules,
    role_targets: raw.role_targets,
    student_availability: raw.student_availability,
    llm: raw.llm,
  }
}

// Partial LLM patch. Credentials use ``null``/undefined to mean
// "leave unchanged" so the form doesn't accidentally wipe a key while the
// user is editing other fields. Empty string = explicit clear.
export interface LLMPatch {
  default_provider?: import('./types').ProviderName
  default_model?: string
  ollama_host?: string
  anthropic_api_key?: string | null
  openai_api_key?: string | null
  gemini_api_key?: string | null
  feature_overrides?: Record<string, import('./types').FeatureOverride>
}

export async function updateConfig(
  data: Partial<Omit<Config, 'llm'>> & { llm?: LLMPatch }
): Promise<Config> {
  // Env keys are written to .env (UPPERCASE); the rest go to runtime_config.json.
  const payload: Record<string, unknown> = {}
  if (data.vault_path !== undefined) payload.VAULT_PATH = data.vault_path
  if (data.profile_path !== undefined) payload.PROFILE_PATH = data.profile_path ?? ''
  if (data.log_level !== undefined) payload.LOG_LEVEL = data.log_level
  if (data.sources_enabled !== undefined) payload.sources_enabled = data.sources_enabled
  if (data.scoring_weights !== undefined) payload.scoring_weights = data.scoring_weights
  if (data.filter_rules !== undefined) payload.filter_rules = data.filter_rules
  if (data.role_targets !== undefined) payload.role_targets = data.role_targets
  if (data.student_availability !== undefined)
    payload.student_availability = data.student_availability
  if (data.llm !== undefined) payload.llm = data.llm
  await patchJSON<{ ok: boolean }>('/config', payload)
  return getConfig()
}

export function getRoleTargets(): Promise<RoleTargetsResponse> {
  return fetchJSON<RoleTargetsResponse>('/role-targets')
}

export function updateRoleTargets(
  data: { role_targets?: Partial<RoleTargets>; student_availability?: StudentAvailability; top_roles_count?: number }
): Promise<RoleTargetsResponse> {
  return patchJSON<RoleTargetsResponse>('/role-targets', data)
}

export function getSources(): Promise<Sources> {
  return fetchJSON<Sources>('/sources')
}

export function updateSources(data: Partial<Sources>): Promise<Sources> {
  return patchJSON<Sources>('/sources', data)
}

export function getSourceOptions(): Promise<SourceOptions> {
  return fetchJSON<SourceOptions>('/source-options')
}

// Deep-merged server-side: pass only the keys you're changing, e.g.
// `{ deakin_talent: { scrape_internships: false } }`.
type SourceOptionsPatch = {
  [K in keyof SourceOptions]?: Partial<SourceOptions[K]>
}

export function updateSourceOptions(data: SourceOptionsPatch): Promise<SourceOptions> {
  return patchJSON<SourceOptions>('/source-options', data)
}

export function getScoring(): Promise<ScoringWeights> {
  return fetchJSON<ScoringWeights>('/scoring')
}

export function updateScoring(data: Partial<ScoringWeights>): Promise<ScoringWeights> {
  return patchJSON<ScoringWeights>('/scoring', data)
}

export function getFilters(): Promise<FilterRules> {
  return fetchJSON<FilterRules>('/filters')
}

export function updateFilters(data: Partial<FilterRules>): Promise<FilterRules> {
  return patchJSON<FilterRules>('/filters', data)
}

export function getTargetEmployers(): Promise<TargetEmployers> {
  return fetchJSON<TargetEmployers>('/target-employers')
}

export function updateTargetEmployers(
  data: Partial<TargetEmployers>
): Promise<TargetEmployers> {
  return patchJSON<TargetEmployers>('/target-employers', data)
}

// ─── Application tracker ──────────────────────────────────────────────────────

export function getTracker(): Promise<TrackerData> {
  return fetchJSON<TrackerData>('/tracker')
}

export function trackJob(
  job: TrackJobInput
): Promise<{ created: boolean; application: Application }> {
  return fetchJSON<{ created: boolean; application: Application }>('/tracker', {
    method: 'POST',
    body: JSON.stringify(job),
  })
}

export function updateApplication(
  id: string,
  data: { status?: ApplicationStatus; notes?: string; note?: string }
): Promise<Application> {
  return patchJSON<Application>(`/tracker/${id}`, data)
}

export function deleteApplication(id: string): Promise<{ ok: boolean }> {
  return fetchJSON<{ ok: boolean }>(`/tracker/${id}`, { method: 'DELETE' })
}

export function runTrackerIntegrity(): Promise<IntegrityReport> {
  return fetchJSON<IntegrityReport>('/tracker/integrity', { method: 'POST' })
}

// ─── Run control ──────────────────────────────────────────────────────────────

export function stopRun(): Promise<{ message: string }> {
  return fetchJSON<{ message: string }>('/run', { method: 'DELETE' })
}

export function startRun(data: RunRequest): Promise<{ message: string }> {
  const payload: Record<string, unknown> = { ...data }
  if (Array.isArray(data.sources)) payload.sources = data.sources.join(',')
  return fetchJSON<{ message: string }>('/run', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

interface RawRunStatus {
  running: boolean
  started_at?: string
  exit_code?: number | null
  log_lines: string[]
}

export async function getRunStatus(): Promise<RunStatus> {
  const raw = await fetchJSON<RawRunStatus>('/run/status')
  return {
    running: raw.running,
    started_at: raw.started_at ?? undefined,
    log: raw.log_lines ?? [],
    exit_code: raw.exit_code ?? undefined,
  }
}
