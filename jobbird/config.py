from __future__ import annotations

from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PROJECT_ROOT = Path(__file__).parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    vault_path: Path = Field(default=Path.home() / "brain")
    profile_path: Path | None = Field(default=None)

    @field_validator("profile_path", mode="before")
    @classmethod
    def _empty_str_is_none(cls, v: object) -> object:
        return None if v == "" else v
    anthropic_api_key: str | None = None
    claude_model: str = "claude-sonnet-4-6"
    log_level: str = "INFO"

    # Keychain identifiers. Renamed from "job-brief-scraper" with the jobbird
    # rename — re-run scripts/refresh_deakin_cookie.py to store the cookie here.
    keychain_service: str = "jobbird"
    deakin_cookie_key: str = "deakin_talent_session"
    linkedin_li_at_key: str = "linkedin_li_at"
    linkedin_jsessionid_key: str = "linkedin_jsessionid"

    # Scraping behaviour
    request_delay_min_seconds: float = 3.0
    request_delay_max_seconds: float = 8.0
    request_timeout_seconds: float = 30.0

    # Project-local artifact directories. Fields (not properties) so tests can
    # point them at a tmp_path; default to the repo root.
    logs_dir: Path = Field(default=_PROJECT_ROOT / "logs")
    data_dir: Path = Field(default=_PROJECT_ROOT / "data")

    @property
    def project_root(self) -> Path:
        return _PROJECT_ROOT

    @property
    def daily_dir(self) -> Path:
        return self.vault_path / "50-journal" / "daily"

    @property
    def employers_target_path(self) -> Path:
        return self.vault_path / "20-areas" / "career" / "employers-target.md"

    @property
    def applications_path(self) -> Path:
        return self.vault_path / "20-areas" / "career" / "applications.md"


_settings: Settings | None = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings
