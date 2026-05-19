"""Market-insight generator.

Researches what's actually in demand in the user's target job market — skills,
companies hiring, layoff signals, locations heating up — by combining two
inputs:

1. **Keyword frequency** from jobs already pulled by the pipeline (titles +
   snippets across Indeed/Seek/LinkedIn/etc). This is a free, deterministic
   signal of what employers are posting *right now* in the user's filter.

2. **Live web search** via Claude's ``web_search_20250305`` server tool, which
   pulls fresh articles, news, and trend pieces. Anchored to the user's
   ``RoleTargets`` (titles, location bias) so the output is personal — not
   "top tech trends globally" boilerplate.

The output is a structured :class:`MarketInsight` (cards, not free-form), so
the UI can render sections independently and the user can scan for the one
fact they need (e.g. "is .NET hiring in Melbourne?").

Gracefully degrades when ``ANTHROPIC_API_KEY`` is unset — returns an
insight with just the local keyword-frequency component, so the UI never
breaks for users without a key.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from datetime import date, datetime, timezone
from typing import Any

import structlog
from pydantic import BaseModel, Field

from jobbird.config import Settings, get_settings
from jobbird.llm import credential_for, is_configured, resolve_feature
from jobbird.models import JobPosting
from jobbird.runtime_config import FeatureName, RuntimeConfig

log = structlog.get_logger(__name__)


# ── Models ─────────────────────────────────────────────────────────────────────


class InsightItem(BaseModel):
    """One bullet inside a section card.

    ``sources`` are URLs Claude cited via web_search — surfaced so the user
    can verify the claim rather than trust the LLM blind.
    """

    title: str
    detail: str
    sources: list[str] = Field(default_factory=list)


class MarketInsight(BaseModel):
    target_date: date
    generated_at: datetime
    role_focus: str
    location_focus: str
    summary: str
    in_demand_skills: list[InsightItem] = Field(default_factory=list)
    hot_companies: list[InsightItem] = Field(default_factory=list)
    layoff_watch: list[InsightItem] = Field(default_factory=list)
    learn_next: list[InsightItem] = Field(default_factory=list)
    locations_trending: list[InsightItem] = Field(default_factory=list)
    job_keyword_frequency: dict[str, int] = Field(default_factory=dict)
    sources_cited: list[str] = Field(default_factory=list)
    notes: str = ""  # populated when the API key is missing or web search failed


class AskResponse(BaseModel):
    question: str
    answer: str
    sources: list[str] = Field(default_factory=list)
    asked_at: datetime


# ── Keyword frequency ──────────────────────────────────────────────────────────

# Tech terms we explicitly look for in job titles + snippets. Bucketed by kind
# so the LLM can be prompted with a clean "what's appearing in postings" list
# rather than raw n-gram noise.
_TECH_VOCAB = {
    # Languages
    "python", "java", "javascript", "typescript", "c#", ".net", "dotnet",
    "go", "golang", "rust", "ruby", "php", "kotlin", "swift", "scala",
    "c++", "sql",
    # Frameworks / libs
    "react", "next.js", "nextjs", "vue", "angular", "svelte", "node.js",
    "nodejs", "django", "flask", "fastapi", "spring", "rails", "laravel",
    "express", ".net core", "asp.net", "tailwind",
    # Cloud / infra
    "aws", "azure", "gcp", "google cloud", "kubernetes", "docker",
    "terraform", "ansible", "linux",
    # Data / AI
    "tensorflow", "pytorch", "pandas", "spark", "hadoop", "airflow",
    "snowflake", "databricks", "llm", "openai", "anthropic", "claude",
    "rag", "langchain",
    # DBs
    "postgres", "postgresql", "mysql", "mongodb", "redis", "dynamodb",
    "elasticsearch", "kafka",
    # Practices
    "devops", "ci/cd", "microservices", "graphql", "rest", "grpc",
    "agile", "scrum",
}

_WORD_RE = re.compile(r"[a-zA-Z0-9.+#/-]+")


def _normalize_token(token: str) -> str | None:
    t = token.lower().strip(".,;:!?()[]{}\"'")
    if not t or len(t) > 30:
        return None
    return t


def compute_keyword_frequency(jobs: list[JobPosting], top_n: int = 25) -> dict[str, int]:
    """Tally tech-keyword mentions across job titles + snippets.

    Only counts terms in :data:`_TECH_VOCAB` — generic English words would
    drown the signal. Returns the top ``top_n`` by count.
    """
    counter: Counter[str] = Counter()
    for job in jobs:
        haystack = f"{job.title} {job.snippet}".lower()
        # Multi-word terms need a substring check (split would miss "next.js")
        for term in _TECH_VOCAB:
            if " " in term or "." in term or "/" in term or "#" in term or "+" in term:
                if term in haystack:
                    counter[term] += 1
        # Single-word terms via tokenization (cheaper, avoids accidental hits)
        for raw in _WORD_RE.findall(haystack):
            tok = _normalize_token(raw)
            if tok and tok in _TECH_VOCAB:
                counter[tok] += 1
    return dict(counter.most_common(top_n))


# ── Prompts ────────────────────────────────────────────────────────────────────

SYSTEM_INSIGHT = (
    "You are a job-market research assistant. The user has set up automated "
    "job scraping with specific role targets and a location bias. Your job is "
    "to use web_search to find concrete, recent signals about what's hiring, "
    "what skills are in demand, who is laying off, and what the user should "
    "study next — anchored to *their* role and location, not generic tech "
    "news.\n\n"
    "Rules:\n"
    "- Search for recent (last 3-6 months) news, articles, layoff reports, "
    "  Reddit/HN discussions, and salary surveys relevant to the user's role "
    "  and location. Issue 4-8 targeted searches.\n"
    "- Be specific and concrete. 'AI is in demand' is useless. '.NET roles "
    "  are unusually common in Australian government and enterprise — Telstra, "
    "  ANZ, and federal departments posted N roles last month' is useful.\n"
    "- When you cite a fact, include the source URL.\n"
    "- If you can't find evidence for a section, leave it empty rather than "
    "  inventing filler.\n"
    "- The user's pipeline already counted which tech keywords appear in their "
    "  scraped job postings — use that frequency table as ground truth for what "
    "  employers are actually asking for, then cross-reference with news.\n\n"
    "When you have enough information, call the submit_insight tool exactly "
    "once with the structured payload. Do not output prose — only tool calls."
)

ASK_SYSTEM = (
    "You are answering a focused follow-up question about the user's job "
    "market. Use web_search to find a concrete answer. Be direct: 2-4 "
    "sentences, cite source URLs inline. If the answer is 'no data' or "
    "'I don't know', say so."
)


def _format_role_focus(config: RuntimeConfig) -> str:
    titles = config.role_targets.job_titles[:4]
    return ", ".join(titles) or "software engineer"


def _format_location_focus(config: RuntimeConfig) -> str:
    """Best-effort description of where the user is searching.

    The pipeline doesn't have an explicit location field; we infer from
    filter_rules (Melbourne is the implied allowed city since other capitals
    are blocked) and the include_remote_hackathons flag.
    """
    blocked = {b.lower() for b in config.filter_rules.blocked_locations}
    # The blocklist names every capital except Melbourne, so Melbourne is
    # implicitly the home city. Hard-code the inference rather than parse it.
    home = "Melbourne, Australia" if "sydney" in blocked and "melbourne" not in blocked else "Australia"
    if config.role_targets.include_remote_hackathons:
        return f"{home} (open to remote)"
    return home


# ── Generator ──────────────────────────────────────────────────────────────────


def _submit_insight_tool() -> dict[str, Any]:
    """Client tool Claude calls to deliver the structured payload."""

    item_schema = {
        "type": "object",
        "properties": {
            "title": {"type": "string", "description": "Short label (≤8 words)"},
            "detail": {
                "type": "string",
                "description": "One concrete sentence with specifics — numbers, "
                "company names, dates where possible.",
            },
            "sources": {
                "type": "array",
                "items": {"type": "string"},
                "description": "URLs supporting the claim (from web_search results).",
            },
        },
        "required": ["title", "detail"],
    }
    return {
        "name": "submit_insight",
        "description": (
            "Submit the final structured market insight. Call this exactly once "
            "after you've gathered evidence via web_search."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "summary": {
                    "type": "string",
                    "description": "1-2 sentence overall read of the market for this user.",
                },
                "in_demand_skills": {
                    "type": "array",
                    "items": item_schema,
                    "description": "Languages, frameworks, or tools showing strong demand.",
                },
                "hot_companies": {
                    "type": "array",
                    "items": item_schema,
                    "description": "Companies actively hiring or expanding teams that fit the user.",
                },
                "layoff_watch": {
                    "type": "array",
                    "items": item_schema,
                    "description": "Recent layoffs / hiring freezes the user should know about.",
                },
                "learn_next": {
                    "type": "array",
                    "items": item_schema,
                    "description": "Specific, actionable things the user should study based on the gap "
                    "between their profile and what's in demand.",
                },
                "locations_trending": {
                    "type": "array",
                    "items": item_schema,
                    "description": "Cities, regions, or remote-friendly companies trending in this role.",
                },
            },
            "required": ["summary"],
        },
    }


def _items(raw: Any) -> list[InsightItem]:
    if not isinstance(raw, list):
        return []
    out: list[InsightItem] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        try:
            out.append(InsightItem.model_validate(entry))
        except Exception as exc:  # noqa: BLE001 — drop malformed items
            log.warning("market_insight.item_parse_failed", error=str(exc), entry=entry)
    return out


def _collect_search_urls(content: list[Any]) -> list[str]:
    """Pull cited URLs out of web_search_tool_result blocks in the response."""
    urls: list[str] = []
    for block in content:
        if getattr(block, "type", "") != "web_search_tool_result":
            continue
        results = getattr(block, "content", None) or []
        for r in results:
            url = getattr(r, "url", None)
            if url and url not in urls:
                urls.append(url)
    return urls


def _empty_insight(
    target_date: date,
    config: RuntimeConfig,
    frequency: dict[str, int],
    note: str,
) -> MarketInsight:
    return MarketInsight(
        target_date=target_date,
        generated_at=datetime.now(timezone.utc),
        role_focus=_format_role_focus(config),
        location_focus=_format_location_focus(config),
        summary="",
        job_keyword_frequency=frequency,
        notes=note,
    )


def _build_insight_prompt(config: RuntimeConfig, frequency: dict[str, int]) -> str:
    role_focus = _format_role_focus(config)
    location_focus = _format_location_focus(config)
    freq_lines = (
        "\n".join(f"- {term}: {count}" for term, count in frequency.items())
        or "(no jobs collected)"
    )
    return (
        f"USER ROLE TARGETS: {role_focus}\n"
        f"USER STUDENT AVAILABILITY: {config.student_availability.value}\n"
        f"USER LOCATION FOCUS: {location_focus}\n\n"
        f"KEYWORD FREQUENCY FROM TODAY'S SCRAPED POSTINGS "
        f"(count of postings mentioning each term):\n{freq_lines}\n\n"
        "Research the market for this user using web search where available. Cover: "
        "which skills/tools are most in demand in their location for their role, "
        "which companies are hiring or expanding (especially ones that take "
        "international graduates / visa-sponsored hires if applicable), any recent "
        "layoffs or hiring freezes, what they should focus on studying, and which "
        "locations or remote-friendly employers are trending."
    )


def _payload_to_insight(
    payload: dict[str, Any],
    *,
    target_date: date,
    config: RuntimeConfig,
    frequency: dict[str, int],
    sources: list[str],
) -> MarketInsight:
    return MarketInsight(
        target_date=target_date,
        generated_at=datetime.now(timezone.utc),
        role_focus=_format_role_focus(config),
        location_focus=_format_location_focus(config),
        summary=str(payload.get("summary", "")).strip(),
        in_demand_skills=_items(payload.get("in_demand_skills")),
        hot_companies=_items(payload.get("hot_companies")),
        layoff_watch=_items(payload.get("layoff_watch")),
        learn_next=_items(payload.get("learn_next")),
        locations_trending=_items(payload.get("locations_trending")),
        job_keyword_frequency=frequency,
        sources_cited=sources,
    )


# ── Per-provider runners ───────────────────────────────────────────────────────


def _run_anthropic_insight(
    user_prompt: str, model: str, key: str, max_searches: int
) -> tuple[dict[str, Any] | None, list[str], str]:
    """Returns (payload, source URLs, error_message)."""
    from anthropic import Anthropic

    client = Anthropic(api_key=key)
    response = client.messages.create(
        model=model,
        max_tokens=4096,
        system=SYSTEM_INSIGHT,
        tools=[
            {"type": "web_search_20250305", "name": "web_search", "max_uses": max_searches},
            _submit_insight_tool(),
        ],
        messages=[{"role": "user", "content": user_prompt}],
    )
    payload: dict[str, Any] | None = None
    for block in response.content:
        if (
            getattr(block, "type", "") == "tool_use"
            and getattr(block, "name", "") == "submit_insight"
        ):
            raw = getattr(block, "input", None)
            if isinstance(raw, dict):
                payload = raw
            break
    sources = _collect_search_urls(list(response.content))
    err = (
        f"Claude finished without submitting structured output. Stop reason: {response.stop_reason}."
        if payload is None
        else ""
    )
    return payload, sources, err


def _run_openai_insight(
    user_prompt: str, model: str, key: str, max_searches: int
) -> tuple[dict[str, Any] | None, list[str], str]:
    """OpenAI Responses API supports both web_search and structured output."""
    from openai import OpenAI

    client = OpenAI(api_key=key)
    schema = _submit_insight_tool()["input_schema"]
    try:
        resp = client.responses.create(
            model=model,
            input=[
                {"role": "system", "content": SYSTEM_INSIGHT},
                {"role": "user", "content": user_prompt},
            ],
            tools=[{"type": "web_search"}],
            text={
                "format": {
                    "type": "json_schema",
                    "name": "market_insight",
                    "schema": _schema_with_additional_props(schema),
                    "strict": False,
                }
            },
            max_output_tokens=4096,
        )
    except Exception as exc:  # noqa: BLE001
        return None, [], f"OpenAI API error: {exc}"

    text = getattr(resp, "output_text", "") or ""
    sources: list[str] = []
    for item in getattr(resp, "output", []) or []:
        # web_search_call items carry citations; message items carry url_citation annotations.
        for c in getattr(item, "content", []) or []:
            for ann in getattr(c, "annotations", []) or []:
                url = getattr(ann, "url", None)
                if url and url not in sources:
                    sources.append(url)

    if not text.strip():
        return None, sources, "OpenAI returned no structured output."
    try:
        return json.loads(text), sources, ""
    except json.JSONDecodeError as exc:
        return None, sources, f"Couldn't parse OpenAI structured output: {exc}"


def _run_gemini_insight(
    user_prompt: str, model: str, key: str, max_searches: int
) -> tuple[dict[str, Any] | None, list[str], str]:
    """Gemini supports google_search grounding and JSON response_schema —
    but not at the same time (search disables structured output). So we do
    two passes: research with grounding, then a no-tools structured pass.
    """
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=key)
    research_prompt = (
        user_prompt
        + "\n\nDo the research now: gather concrete facts, numbers, company "
        "names, dates, and source URLs. Present findings as plain text grouped "
        "by section. We'll structure it in a follow-up step."
    )
    research_text = ""
    sources: list[str] = []
    try:
        research = client.models.generate_content(
            model=model,
            contents=research_prompt,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_INSIGHT,
                tools=[types.Tool(google_search=types.GoogleSearch())],
                max_output_tokens=4096,
            ),
        )
        research_text = research.text or ""
        for cand in research.candidates or []:
            gm = getattr(cand, "grounding_metadata", None)
            chunks = getattr(gm, "grounding_chunks", None) if gm is not None else None
            for ch in chunks or []:
                web = getattr(ch, "web", None)
                url = getattr(web, "uri", None) if web is not None else None
                if url and url not in sources:
                    sources.append(url)
    except Exception as exc:  # noqa: BLE001
        return None, [], f"Gemini search call failed: {exc}"

    if not research_text.strip():
        return None, sources, "Gemini grounded research returned no text."

    structure_prompt = (
        "Convert the following research notes into the structured insight schema.\n\n"
        f"RESEARCH NOTES:\n{research_text}\n\n"
        "Include source URLs inside each item's 'sources' array when the note "
        "references a specific page."
    )
    try:
        structured = client.models.generate_content(
            model=model,
            contents=structure_prompt,
            config=types.GenerateContentConfig(
                system_instruction="You produce strict JSON matching the requested schema.",
                response_mime_type="application/json",
                response_schema=_gemini_response_schema(),
                max_output_tokens=4096,
            ),
        )
    except Exception as exc:  # noqa: BLE001
        return None, sources, f"Gemini structuring call failed: {exc}"

    raw = (structured.text or "").strip()
    if not raw:
        return None, sources, "Gemini structuring returned no JSON."
    try:
        return json.loads(raw), sources, ""
    except json.JSONDecodeError as exc:
        return None, sources, f"Couldn't parse Gemini JSON: {exc}"


def _run_ollama_insight(
    user_prompt: str, model: str, host: str
) -> tuple[dict[str, Any] | None, list[str], str]:
    """Ollama has no web search — we ask the local model to produce structured
    JSON from the keyword-frequency context alone. Less useful than the cloud
    providers but at least the schema is consistent.
    """
    from ollama import Client

    client = Client(host=host or "http://localhost:11434")
    schema = _submit_insight_tool()["input_schema"]
    prompt = (
        user_prompt
        + "\n\nReturn a JSON object matching this schema exactly (no extra keys):\n"
        + json.dumps(schema)
        + "\n\nNo prose. JSON only."
    )
    try:
        resp = client.chat(
            model=model,
            messages=[
                {"role": "system", "content": SYSTEM_INSIGHT},
                {"role": "user", "content": prompt},
            ],
            format="json",
        )
    except Exception as exc:  # noqa: BLE001
        return None, [], f"Ollama call failed: {exc}"
    text = (resp.get("message", {}).get("content") or "").strip()
    if not text:
        return None, [], "Ollama returned no content."
    try:
        return json.loads(text), [], ""
    except json.JSONDecodeError as exc:
        return None, [], f"Couldn't parse Ollama JSON: {exc}"


def _schema_with_additional_props(schema: dict[str, Any]) -> dict[str, Any]:
    """OpenAI strict mode rejects schemas without explicit ``additionalProperties``.
    We don't use strict, but this keeps the surface clean.
    """
    # Just pass through; OpenAI's non-strict json_schema accepts our shape.
    return schema


def _gemini_response_schema():
    """Gemini's Schema type for the structured pass. Built from raw fields so we
    don't need to keep two schemas in sync.
    """
    from google.genai import types

    item = types.Schema(
        type=types.Type.OBJECT,
        properties={
            "title": types.Schema(type=types.Type.STRING),
            "detail": types.Schema(type=types.Type.STRING),
            "sources": types.Schema(
                type=types.Type.ARRAY,
                items=types.Schema(type=types.Type.STRING),
            ),
        },
        required=["title", "detail"],
    )
    array_of_items = types.Schema(type=types.Type.ARRAY, items=item)
    return types.Schema(
        type=types.Type.OBJECT,
        properties={
            "summary": types.Schema(type=types.Type.STRING),
            "in_demand_skills": array_of_items,
            "hot_companies": array_of_items,
            "layoff_watch": array_of_items,
            "learn_next": array_of_items,
            "locations_trending": array_of_items,
        },
        required=["summary"],
    )


def generate_market_insight(
    *,
    target_date: date,
    jobs_for_frequency: list[JobPosting],
    config: RuntimeConfig | None = None,
    settings: Settings | None = None,
    max_searches: int = 8,
) -> MarketInsight:
    """Build a fresh :class:`MarketInsight` for ``target_date``.

    Dispatches to the provider chosen for the ``market_insight`` feature in
    the runtime config. Each provider uses its native web-search facility:
    Anthropic web_search_20250305, OpenAI Responses ``web_search`` tool,
    Gemini ``google_search`` grounding. Ollama runs without search.

    Does not persist — caller writes via :mod:`jobbird.store`.
    """
    config = config or RuntimeConfig.load()
    settings = settings or get_settings()  # kept for backwards-compat callers
    frequency = compute_keyword_frequency(jobs_for_frequency)

    provider, model, llm_conf = resolve_feature(FeatureName.market_insight, config=config)
    if not is_configured(llm_conf, provider):
        return _empty_insight(
            target_date,
            config,
            frequency,
            f"{provider} is not configured — set the credentials in the Settings page. "
            "Local keyword frequency is shown below.",
        )

    user_prompt = _build_insight_prompt(config, frequency)

    try:
        if provider == "anthropic":
            payload, sources, err = _run_anthropic_insight(
                user_prompt, model, credential_for(llm_conf, "anthropic"), max_searches
            )
        elif provider == "openai":
            payload, sources, err = _run_openai_insight(
                user_prompt, model, credential_for(llm_conf, "openai"), max_searches
            )
        elif provider == "gemini":
            payload, sources, err = _run_gemini_insight(
                user_prompt, model, credential_for(llm_conf, "gemini"), max_searches
            )
        elif provider == "ollama":
            payload, sources, err = _run_ollama_insight(
                user_prompt, model, credential_for(llm_conf, "ollama")
            )
        else:
            return _empty_insight(target_date, config, frequency, f"Unknown provider: {provider}")
    except Exception as exc:  # noqa: BLE001
        log.error("market_insight.api_failed", provider=provider, error=str(exc))
        return _empty_insight(target_date, config, frequency, f"API error: {exc}")

    if payload is None:
        log.warning("market_insight.no_payload", provider=provider, err=err)
        return _empty_insight(target_date, config, frequency, err or "No structured output.").model_copy(
            update={"sources_cited": sources}
        )

    return _payload_to_insight(
        payload,
        target_date=target_date,
        config=config,
        frequency=frequency,
        sources=sources,
    )


# ── Ad-hoc follow-up question ──────────────────────────────────────────────────


def ask_market(
    question: str,
    *,
    context: MarketInsight | None = None,
    config: RuntimeConfig | None = None,
    settings: Settings | None = None,
    max_searches: int = 4,
) -> AskResponse:
    """Run one focused query (with web search where the provider supports it)
    and return a short answer.

    Used by the /insights page's "ask a follow-up" box. Stateless — every
    call is independent, with the latest snapshot passed in as context so
    the model knows what the user has already seen.
    """
    config = config or RuntimeConfig.load()

    provider, model, llm_conf = resolve_feature(FeatureName.market_insight, config=config)
    if not is_configured(llm_conf, provider):
        return AskResponse(
            question=question,
            answer=f"{provider} is not configured — set the credentials in the Settings page.",
            asked_at=datetime.now(timezone.utc),
        )

    role_focus = _format_role_focus(config)
    location_focus = _format_location_focus(config)
    ctx_block = (
        f"\n\nLATEST INSIGHT SUMMARY (so don't repeat it):\n{context.summary}"
        if context is not None and context.summary
        else ""
    )
    user_prompt = (
        f"USER ROLE: {role_focus}\nLOCATION: {location_focus}{ctx_block}\n\n"
        f"QUESTION: {question}"
    )

    try:
        if provider == "anthropic":
            answer, sources = _ask_anthropic(
                user_prompt, model, credential_for(llm_conf, "anthropic"), max_searches
            )
        elif provider == "openai":
            answer, sources = _ask_openai(
                user_prompt, model, credential_for(llm_conf, "openai")
            )
        elif provider == "gemini":
            answer, sources = _ask_gemini(
                user_prompt, model, credential_for(llm_conf, "gemini")
            )
        elif provider == "ollama":
            answer, sources = _ask_ollama(
                user_prompt, model, credential_for(llm_conf, "ollama")
            )
        else:
            answer, sources = (f"Unknown provider: {provider}", [])
    except Exception as exc:  # noqa: BLE001
        log.error("market_insight.ask_failed", provider=provider, error=str(exc))
        return AskResponse(
            question=question,
            answer=f"Search failed: {exc}",
            asked_at=datetime.now(timezone.utc),
        )

    return AskResponse(
        question=question,
        answer=answer.strip() or "(no answer)",
        sources=sources,
        asked_at=datetime.now(timezone.utc),
    )


def _ask_anthropic(prompt: str, model: str, key: str, max_searches: int) -> tuple[str, list[str]]:
    from anthropic import Anthropic

    client = Anthropic(api_key=key)
    response = client.messages.create(
        model=model,
        max_tokens=1024,
        system=ASK_SYSTEM,
        tools=[{"type": "web_search_20250305", "name": "web_search", "max_uses": max_searches}],
        messages=[{"role": "user", "content": prompt}],
    )
    answer = "".join(
        b.text for b in response.content if getattr(b, "type", "") == "text"
    )
    return answer, _collect_search_urls(list(response.content))


def _ask_openai(prompt: str, model: str, key: str) -> tuple[str, list[str]]:
    from openai import OpenAI

    client = OpenAI(api_key=key)
    resp = client.responses.create(
        model=model,
        input=[
            {"role": "system", "content": ASK_SYSTEM},
            {"role": "user", "content": prompt},
        ],
        tools=[{"type": "web_search"}],
        max_output_tokens=1024,
    )
    sources: list[str] = []
    for item in getattr(resp, "output", []) or []:
        for c in getattr(item, "content", []) or []:
            for ann in getattr(c, "annotations", []) or []:
                url = getattr(ann, "url", None)
                if url and url not in sources:
                    sources.append(url)
    return getattr(resp, "output_text", "") or "", sources


def _ask_gemini(prompt: str, model: str, key: str) -> tuple[str, list[str]]:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=key)
    resp = client.models.generate_content(
        model=model,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=ASK_SYSTEM,
            tools=[types.Tool(google_search=types.GoogleSearch())],
            max_output_tokens=1024,
        ),
    )
    sources: list[str] = []
    for cand in resp.candidates or []:
        gm = getattr(cand, "grounding_metadata", None)
        chunks = getattr(gm, "grounding_chunks", None) if gm is not None else None
        for ch in chunks or []:
            web = getattr(ch, "web", None)
            url = getattr(web, "uri", None) if web is not None else None
            if url and url not in sources:
                sources.append(url)
    return resp.text or "", sources


def _ask_ollama(prompt: str, model: str, host: str) -> tuple[str, list[str]]:
    from ollama import Client

    client = Client(host=host or "http://localhost:11434")
    resp = client.chat(
        model=model,
        messages=[
            {"role": "system", "content": ASK_SYSTEM + " (Note: no web search available — answer from training data and say so.)"},
            {"role": "user", "content": prompt},
        ],
    )
    return resp.get("message", {}).get("content") or "", []


__all__ = [
    "AskResponse",
    "InsightItem",
    "MarketInsight",
    "ask_market",
    "compute_keyword_frequency",
    "generate_market_insight",
]
