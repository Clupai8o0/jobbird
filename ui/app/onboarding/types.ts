import type {
  Config,
  FilterRules,
  RoleTargets,
  ScoringWeights,
  StudentAvailability,
  ProviderName,
} from '@/lib/types'

export interface OnboardingDraft {
  availability: StudentAvailability
  top_roles_count: number
  role_targets: RoleTargets
  scoring: ScoringWeights
  filters: FilterRules
  llm: {
    default_provider: ProviderName
    default_model: string
    anthropic_api_key: string | null
    openai_api_key: string | null
    gemini_api_key: string | null
    ollama_host: string
  }
  paths: {
    vault_path: string
    profile_path: string | null
    log_level: string
  }
}

export function draftFromConfig(
  config: Config,
  topRolesCount: number,
): OnboardingDraft {
  return {
    availability: config.student_availability,
    top_roles_count: topRolesCount,
    role_targets: { ...config.role_targets },
    scoring: { ...config.scoring_weights },
    filters: { ...config.filter_rules },
    llm: {
      default_provider: config.llm.default_provider,
      default_model: config.llm.default_model,
      anthropic_api_key: null,
      openai_api_key: null,
      gemini_api_key: null,
      ollama_host: config.llm.ollama_host,
    },
    paths: {
      vault_path: config.vault_path,
      profile_path: config.profile_path,
      log_level: config.log_level,
    },
  }
}

export const ONBOARDING_COMPLETE_KEY = 'jobbird-onboarding-completed-v1'
