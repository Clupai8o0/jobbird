// Shapes returned by the FastAPI backend (jobbird/server.py). The server now
// emits these directly from the structured Brief sidecar, so no client-side
// normalization of the brief payload is needed.

export type VisaStatus =
  | 'accepts_485'
  | 'international_supported'
  | 'citizen_pr_required'
  | 'unclear'

export interface Job {
  rank: number
  company: string
  title: string
  score: number
  url: string
  source: string
  location?: string
  posted_date?: string
  salary?: string
  remote_friendly: boolean
  visa_status: VisaStatus
  why?: string
}

export interface Event {
  title: string
  organizer?: string
  date?: string
  time?: string
  location?: string
  url?: string
  description?: string
}

export interface Hackathon {
  title: string
  organizer?: string
  start_date?: string
  end_date?: string
  location?: string
  url?: string
  description?: string
}

export interface Brief {
  date: string
  generated_at: string
  sources_run: string[]
  sources_failed: string[]
  roles_found: number
  roles_after_filter: number
  runtime_seconds: number
  top_roles: Job[]
  all_roles: Job[]
  events: Event[]
  hackathons: Hackathon[]
  today_action: string
  linkedin_search: string
}

export interface BriefListItem {
  date: string
  filename: string
}

export interface HistoryEntry {
  date: string
  generated_at: string
  sources_ok: string[]
  sources_failed: string[]
  roles_found: number
  roles_after_filter: number
  top_score: number
  runtime_seconds: number
}

export interface Config {
  vault_path: string
  profile_path: string | null
  claude_model: string
  log_level: string
  sources_enabled: Record<string, boolean>
  scoring_weights: ScoringWeights
  filter_rules: FilterRules
  role_targets: RoleTargets
  student_availability: StudentAvailability
  llm: LLMConfig
}

// ─── LLM provider configuration ──────────────────────────────────────────────
// Mirrors jobbird.runtime_config.LLMConfig. Users pick a default provider+model
// for every dashboard feature (one-liners, market insight, chat) and can
// override per feature.

export type ProviderName = 'anthropic' | 'openai' | 'gemini' | 'ollama'

export const PROVIDERS: ProviderName[] = ['anthropic', 'openai', 'gemini', 'ollama']

export const PROVIDER_LABELS: Record<ProviderName, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI (GPT)',
  gemini: 'Google Gemini',
  ollama: 'Ollama (local)',
}

export type LLMFeature = 'summary' | 'market_insight' | 'chat'

export const LLM_FEATURES: LLMFeature[] = ['summary', 'market_insight', 'chat']

export const LLM_FEATURE_LABELS: Record<LLMFeature, string> = {
  summary: 'Role one-liners & today’s action',
  market_insight: 'Market insight (web search)',
  chat: 'Tracker chat',
}

export interface ProviderCredentialStatus {
  configured: boolean
  length: number
  source: 'env' | 'runtime_config' | 'none'
}

export interface FeatureOverride {
  provider?: ProviderName
  model?: string
}

export interface LLMConfig {
  default_provider: ProviderName
  default_model: string
  default_models: Record<ProviderName, string>
  ollama_host: string
  credentials: Record<ProviderName, ProviderCredentialStatus>
  feature_overrides: Partial<Record<LLMFeature, FeatureOverride>>
}

export type StudentAvailability = 'in_study' | 'on_break' | 'graduated'

export const STUDENT_AVAILABILITY_OPTIONS: StudentAvailability[] = [
  'in_study',
  'on_break',
  'graduated',
]

export interface RoleTargets {
  job_titles: string[]
  internship_titles: string[]
  event_keywords: string[]
  hackathon_keywords: string[]
  include_remote_hackathons: boolean
  allow_unpaid_internships: boolean
}

export interface RoleTargetsResponse {
  role_targets: RoleTargets
  student_availability: StudentAvailability
  availability_options: StudentAvailability[]
  top_roles_count: number
}

export interface FilterRules {
  blocked_titles: string[]
  blocked_locations: string[]
  visa_block_patterns: string[]
}

export interface Sources {
  indeed: boolean
  seek: boolean
  deakin_talent: boolean
  employer_pages: boolean
  gradconnection: boolean
  meetup: boolean
  eventbrite: boolean
  luma: boolean
  devpost: boolean
  linkedin: boolean
}

// ─── Per-source options ──────────────────────────────────────────────────────
// `sources_enabled` is the source-level on/off; `SourceOptions` are the
// fine-grained knobs that only apply when the source itself is enabled.

export interface DeakinTalentOptions {
  scrape_jobs: boolean
  scrape_internships: boolean
  scrape_student_jobs: boolean
  jobs_query: string
  internships_query: string
  student_jobs_query: string
}

export interface SourceOptions {
  deakin_talent: DeakinTalentOptions
}

export interface ScoringWeights {
  target_employer: number
  recency_1day: number
  visa_support: number
  grad_title: number
  remote_friendly: number
  unclear_visa_penalty: number
  internship_boost_on_break: number
}

export interface TargetEmployers {
  employers: string[]
  raw: string
}

export interface RunRequest {
  dry_run?: boolean
  sources?: string[]
  date?: string
}

export interface RunStatus {
  running: boolean
  started_at?: string
  log: string[]
  exit_code?: number
}

export interface HealthStatus {
  status: string
  version?: string
}

// ─── Application tracker ──────────────────────────────────────────────────────

export type ApplicationStatus =
  | 'saved'
  | 'applied'
  | 'interview'
  | 'offer'
  | 'rejected'
  | 'withdrawn'

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  'saved',
  'applied',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
]

export interface StatusChange {
  status: ApplicationStatus
  at: string
  note: string
}

export interface Application {
  id: string
  company: string
  title: string
  url: string
  location?: string | null
  source?: string | null
  score: number
  status: ApplicationStatus
  notes: string
  created_at: string
  updated_at: string
  history: StatusChange[]
}

export interface TrackerData {
  applications: Application[]
  counts: Record<string, number>
}

/** Minimal shape needed to push a role into the tracker. */
export interface TrackJobInput {
  company: string
  title: string
  url: string
  location?: string
  source?: string
  score?: number
  visa_status?: VisaStatus
  status?: ApplicationStatus
}

export interface IntegrityReport {
  total_before: number
  total_after: number
  duplicates_merged: number
  statuses_normalized: number
  unrepairable_skipped: number
}

// ─── Market insight ──────────────────────────────────────────────────────────
// Mirrors jobbird/market_insight.py — kept in sync with that module's
// MarketInsight and InsightItem Pydantic models.

export interface InsightItem {
  title: string
  detail: string
  sources: string[]
}

export interface MarketInsight {
  target_date: string
  generated_at: string
  role_focus: string
  location_focus: string
  summary: string
  in_demand_skills: InsightItem[]
  hot_companies: InsightItem[]
  layoff_watch: InsightItem[]
  learn_next: InsightItem[]
  locations_trending: InsightItem[]
  job_keyword_frequency: Record<string, number>
  sources_cited: string[]
  notes: string
}

export interface InsightAskResponse {
  question: string
  answer: string
  sources: string[]
  asked_at: string
}
