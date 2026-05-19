"""Unified LLM provider abstraction.

The dashboard lets the user switch between Anthropic, OpenAI, Gemini, and
Ollama for every Claude-shaped feature (one-liners, market insight, chat).
This module hides those SDK differences behind three primitives:

* :func:`complete` — single-shot text completion (system + user prompt → text).
* :func:`call_with_tools` — run a tool-calling loop until the model stops.
* :func:`web_search_tool_for` — returns each provider's native search tool spec
  (or ``None`` when the provider has no native search, e.g. Ollama).

Tools are described in **Claude/OpenAI shape**: ``{"name", "description",
"input_schema"}``. The provider adapters translate to/from each vendor's
native shape so callers don't need to care.

Credentials and provider selection come from :class:`LLMConfig` (persisted in
``runtime_config.json``). If a runtime-config key is empty, we fall back to
the matching environment variable so existing single-provider setups keep
working without a manual re-entry through the UI.
"""

from __future__ import annotations

import json
import os
from typing import Any, Awaitable, Callable, Iterable

import structlog

from jobbird.runtime_config import (
    DEFAULT_MODELS,
    FeatureName,
    LLMConfig,
    ProviderName,
    RuntimeConfig,
)

log = structlog.get_logger(__name__)


# ── Errors ─────────────────────────────────────────────────────────────────────


class LLMNotConfigured(RuntimeError):
    """Raised when the active provider has no credentials available."""


class LLMCallFailed(RuntimeError):
    """Raised when the provider SDK errored. Wraps the underlying exception."""


# ── Tool spec types ────────────────────────────────────────────────────────────

# Generic tool spec — same shape callers already use for Claude.
# Keys: name (str), description (str), input_schema (JSON Schema dict).
ToolSpec = dict[str, Any]


# A tool result has:
#   tool_use_id (str)  — identifier the model used to call the tool
#   name        (str)  — name of the tool
#   content     (str)  — JSON-encoded result (or plain text)
class ToolResult(dict):
    pass


# ── Credential resolution ──────────────────────────────────────────────────────

_ENV_FALLBACK = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
    "gemini": "GEMINI_API_KEY",
    "ollama": "OLLAMA_HOST",
}


def _hydrate_env_from_dotenv() -> None:
    """Promote provider keys from .env into os.environ.

    pydantic-settings reads .env into the Settings model but doesn't export to
    os.environ, so a user with ``ANTHROPIC_API_KEY=...`` in .env would
    otherwise look unconfigured to :func:`credential_for`. Done once at import.
    Per-key: never overwrite a value already set in the live environment.
    """
    from pathlib import Path

    env_file = Path(__file__).parent.parent / ".env"
    if not env_file.exists():
        return
    try:
        for line in env_file.read_text().splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            key = key.strip()
            value = value.strip().strip('"').strip("'")
            if key in _ENV_FALLBACK.values() and key not in os.environ and value:
                os.environ[key] = value
    except OSError:
        pass


_hydrate_env_from_dotenv()


def credential_for(llm: LLMConfig, provider: ProviderName) -> str:
    """Persisted key, falling back to env var so existing .env setups still work."""
    value = llm.credential(provider).strip()
    if value:
        return value
    env_key = _ENV_FALLBACK.get(provider, "")
    return os.environ.get(env_key, "").strip()


def is_configured(llm: LLMConfig, provider: ProviderName) -> bool:
    """Ollama doesn't need an API key — host has a default — so it's always 'configured'."""
    if provider == "ollama":
        return True
    return bool(credential_for(llm, provider))


# ── Public entrypoints ─────────────────────────────────────────────────────────


def resolve_feature(
    feature: FeatureName | str,
    *,
    config: RuntimeConfig | None = None,
) -> tuple[ProviderName, str, LLMConfig]:
    """Pick provider+model for ``feature`` from the runtime config."""
    config = config or RuntimeConfig.load()
    provider, model = config.llm.resolve(feature)
    return provider, model, config.llm


def complete(
    *,
    system: str,
    user: str,
    feature: FeatureName | str,
    config: RuntimeConfig | None = None,
    max_tokens: int = 512,
) -> str:
    """Single-shot text completion. Returns the model's text response, or
    an empty string if the provider is unconfigured (logged at WARNING).
    """
    provider, model, llm = resolve_feature(feature, config=config)
    if not is_configured(llm, provider):
        log.warning("llm.no_credentials", provider=provider, feature=str(feature))
        return ""

    try:
        if provider == "anthropic":
            return _complete_anthropic(system, user, model, llm, max_tokens)
        if provider == "openai":
            return _complete_openai(system, user, model, llm, max_tokens)
        if provider == "gemini":
            return _complete_gemini(system, user, model, llm, max_tokens)
        if provider == "ollama":
            return _complete_ollama(system, user, model, llm, max_tokens)
    except Exception as exc:  # noqa: BLE001
        log.warning("llm.complete_failed", provider=provider, error=str(exc))
        return ""
    return ""


async def call_with_tools(
    *,
    messages: list[dict[str, Any]],
    tools: list[ToolSpec],
    tool_handler: Callable[[str, dict[str, Any]], Awaitable[Any]],
    feature: FeatureName | str,
    config: RuntimeConfig | None = None,
    system: str | None = None,
    max_tokens: int = 2048,
    max_iterations: int = 10,
) -> tuple[str, list[dict[str, Any]]]:
    """Run a provider-agnostic tool-calling loop until the model stops.

    ``messages`` is the simple session shape used by :mod:`jobbird.chat`:
    list of ``{"role": "user"|"assistant", "content": <str or json>}``. We
    translate to/from each provider's native message format and return:

      * the final assistant text
      * the updated messages list (with any tool turns appended)
    """
    provider, model, llm = resolve_feature(feature, config=config)
    if not is_configured(llm, provider):
        raise LLMNotConfigured(
            f"{provider} is not configured — set the API key in the Settings page."
        )

    if provider == "anthropic":
        return await _chat_anthropic(messages, tools, tool_handler, system, model, llm, max_tokens, max_iterations)
    if provider == "openai":
        return await _chat_openai(messages, tools, tool_handler, system, model, llm, max_tokens, max_iterations)
    if provider == "gemini":
        return await _chat_gemini(messages, tools, tool_handler, system, model, llm, max_tokens, max_iterations)
    if provider == "ollama":
        return await _chat_ollama(messages, tools, tool_handler, system, model, llm, max_tokens, max_iterations)
    raise LLMCallFailed(f"Unknown provider: {provider}")


def web_search_tool_for(provider: ProviderName, *, max_uses: int = 5) -> dict[str, Any] | None:
    """Return the provider's native web-search tool spec, or None if it has none."""
    if provider == "anthropic":
        return {"type": "web_search_20250305", "name": "web_search", "max_uses": max_uses}
    if provider == "openai":
        # The Responses API accepts {"type": "web_search"}.
        return {"type": "web_search"}
    if provider == "gemini":
        # Sentinel — actually wired as a GenerateContent tool in _generate_gemini_with_search.
        return {"type": "google_search"}
    return None  # ollama


# ─────────────────────────────────────────────────────────────────────────────
# Anthropic
# ─────────────────────────────────────────────────────────────────────────────


def _anthropic_client(llm: LLMConfig):
    from anthropic import Anthropic
    return Anthropic(api_key=credential_for(llm, "anthropic"))


def _complete_anthropic(system: str, user: str, model: str, llm: LLMConfig, max_tokens: int) -> str:
    client = _anthropic_client(llm)
    msg = client.messages.create(
        model=model,
        max_tokens=max_tokens,
        system=system,
        messages=[{"role": "user", "content": user}],
    )
    for block in getattr(msg, "content", []) or []:
        if getattr(block, "type", "") == "text":
            return block.text.strip()
    return ""


def _anthropic_tools(tools: list[ToolSpec]) -> list[dict[str, Any]]:
    return [
        {
            "type": "custom",
            "name": t["name"],
            "description": t["description"],
            "input_schema": t["input_schema"],
        }
        for t in tools
    ]


async def _chat_anthropic(
    messages: list[dict[str, Any]],
    tools: list[ToolSpec],
    tool_handler: Callable[[str, dict[str, Any]], Awaitable[Any]],
    system: str | None,
    model: str,
    llm: LLMConfig,
    max_tokens: int,
    max_iterations: int,
) -> tuple[str, list[dict[str, Any]]]:
    client = _anthropic_client(llm)
    request_kwargs: dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens,
        "tools": _anthropic_tools(tools),
        "messages": _to_anthropic_messages(messages),
    }
    if system:
        request_kwargs["system"] = system

    response = client.messages.create(**request_kwargs)

    iterations = 0
    while response.stop_reason == "tool_use" and iterations < max_iterations:
        iterations += 1
        tool_use_blocks = [b for b in response.content if getattr(b, "type", "") == "tool_use"]

        assistant_content = json.dumps(
            [
                (
                    {
                        "type": "tool_use",
                        "id": b.id,
                        "name": b.name,
                        "input": b.input,
                    }
                    if getattr(b, "type", "") == "tool_use"
                    else {"type": "text", "text": b.text}
                )
                for b in response.content
            ],
            default=str,
        )
        messages.append({"role": "assistant", "content": assistant_content})

        tool_results = []
        for tu in tool_use_blocks:
            try:
                result = await tool_handler(tu.name, tu.input or {})
                result_text = result if isinstance(result, str) else json.dumps(result, default=str)
            except Exception as exc:  # noqa: BLE001
                result_text = f"Error executing {tu.name}: {exc}"
            tool_results.append(
                {"type": "tool_result", "tool_use_id": tu.id, "content": result_text}
            )
        messages.append({"role": "user", "content": json.dumps(tool_results)})

        response = client.messages.create(
            model=model,
            max_tokens=max_tokens,
            tools=_anthropic_tools(tools),
            messages=_to_anthropic_messages(messages),
            **({"system": system} if system else {}),
        )

    final = "".join(getattr(b, "text", "") for b in response.content if hasattr(b, "text"))
    messages.append({"role": "assistant", "content": final})
    return final, messages


def _to_anthropic_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Decode session messages to native Anthropic format.

    Session messages store assistant tool-use turns and user tool-result turns
    as JSON-encoded strings (see chat.py history). Anthropic wants them as
    structured content blocks — decode when we recognise the shape.
    """
    out: list[dict[str, Any]] = []
    for m in messages:
        content = m["content"]
        # Tool-use / tool-result turns are JSON arrays we encoded ourselves.
        if isinstance(content, str) and content.startswith("["):
            try:
                decoded = json.loads(content)
                if isinstance(decoded, list):
                    out.append({"role": m["role"], "content": decoded})
                    continue
            except json.JSONDecodeError:
                pass
        out.append({"role": m["role"], "content": content})
    return out


# ─────────────────────────────────────────────────────────────────────────────
# OpenAI (Chat Completions API)
# ─────────────────────────────────────────────────────────────────────────────


def _openai_client(llm: LLMConfig):
    from openai import OpenAI
    return OpenAI(api_key=credential_for(llm, "openai"))


def _complete_openai(system: str, user: str, model: str, llm: LLMConfig, max_tokens: int) -> str:
    client = _openai_client(llm)
    resp = client.chat.completions.create(
        model=model,
        max_tokens=max_tokens,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
    )
    return (resp.choices[0].message.content or "").strip()


def _openai_tools(tools: list[ToolSpec]) -> list[dict[str, Any]]:
    return [
        {
            "type": "function",
            "function": {
                "name": t["name"],
                "description": t["description"],
                "parameters": t["input_schema"],
            },
        }
        for t in tools
    ]


def _to_openai_messages(
    messages: list[dict[str, Any]], system: str | None
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if system:
        out.append({"role": "system", "content": system})
    for m in messages:
        content = m["content"]
        # Detect our internal encodings.
        if isinstance(content, str) and content.startswith("["):
            try:
                decoded = json.loads(content)
            except json.JSONDecodeError:
                out.append({"role": m["role"], "content": content})
                continue
            if isinstance(decoded, list) and decoded:
                first = decoded[0]
                # Assistant tool-use turn: convert to OpenAI tool_calls.
                if first.get("type") == "tool_use":
                    tool_calls = []
                    text_parts: list[str] = []
                    for b in decoded:
                        if b.get("type") == "tool_use":
                            tool_calls.append(
                                {
                                    "id": b["id"],
                                    "type": "function",
                                    "function": {
                                        "name": b["name"],
                                        "arguments": json.dumps(b.get("input") or {}),
                                    },
                                }
                            )
                        elif b.get("type") == "text":
                            text_parts.append(b.get("text", ""))
                    out.append(
                        {
                            "role": "assistant",
                            "content": "".join(text_parts) or None,
                            "tool_calls": tool_calls,
                        }
                    )
                    continue
                # User turn carrying tool_results: emit one tool message per result.
                if first.get("type") == "tool_result":
                    for r in decoded:
                        out.append(
                            {
                                "role": "tool",
                                "tool_call_id": r["tool_use_id"],
                                "content": r["content"],
                            }
                        )
                    continue
        out.append({"role": m["role"], "content": content})
    return out


async def _chat_openai(
    messages: list[dict[str, Any]],
    tools: list[ToolSpec],
    tool_handler: Callable[[str, dict[str, Any]], Awaitable[Any]],
    system: str | None,
    model: str,
    llm: LLMConfig,
    max_tokens: int,
    max_iterations: int,
) -> tuple[str, list[dict[str, Any]]]:
    client = _openai_client(llm)
    openai_tools = _openai_tools(tools)

    resp = client.chat.completions.create(
        model=model,
        max_tokens=max_tokens,
        tools=openai_tools,
        messages=_to_openai_messages(messages, system),
    )

    iterations = 0
    while resp.choices[0].finish_reason == "tool_calls" and iterations < max_iterations:
        iterations += 1
        choice = resp.choices[0].message
        tool_calls = choice.tool_calls or []

        # Persist the assistant turn in our internal shape so future iterations
        # can reconstruct it.
        encoded_blocks = []
        if choice.content:
            encoded_blocks.append({"type": "text", "text": choice.content})
        for tc in tool_calls:
            try:
                args = json.loads(tc.function.arguments or "{}")
            except json.JSONDecodeError:
                args = {}
            encoded_blocks.append(
                {"type": "tool_use", "id": tc.id, "name": tc.function.name, "input": args}
            )
        messages.append({"role": "assistant", "content": json.dumps(encoded_blocks)})

        # Execute tools.
        tool_results = []
        for tc in tool_calls:
            try:
                args = json.loads(tc.function.arguments or "{}")
            except json.JSONDecodeError:
                args = {}
            try:
                result = await tool_handler(tc.function.name, args)
                result_text = result if isinstance(result, str) else json.dumps(result, default=str)
            except Exception as exc:  # noqa: BLE001
                result_text = f"Error executing {tc.function.name}: {exc}"
            tool_results.append(
                {"type": "tool_result", "tool_use_id": tc.id, "content": result_text}
            )
        messages.append({"role": "user", "content": json.dumps(tool_results)})

        resp = client.chat.completions.create(
            model=model,
            max_tokens=max_tokens,
            tools=openai_tools,
            messages=_to_openai_messages(messages, system),
        )

    final = (resp.choices[0].message.content or "").strip()
    messages.append({"role": "assistant", "content": final})
    return final, messages


# ─────────────────────────────────────────────────────────────────────────────
# Gemini (google-genai)
# ─────────────────────────────────────────────────────────────────────────────


def _gemini_client(llm: LLMConfig):
    from google import genai
    return genai.Client(api_key=credential_for(llm, "gemini"))


def _complete_gemini(system: str, user: str, model: str, llm: LLMConfig, max_tokens: int) -> str:
    from google.genai import types

    client = _gemini_client(llm)
    resp = client.models.generate_content(
        model=model,
        contents=user,
        config=types.GenerateContentConfig(
            system_instruction=system,
            max_output_tokens=max_tokens,
        ),
    )
    return (resp.text or "").strip()


def _gemini_tools(tools: list[ToolSpec]):
    """Translate generic tool spec to Gemini's FunctionDeclaration shape."""
    from google.genai import types

    return [
        types.Tool(
            function_declarations=[
                types.FunctionDeclaration(
                    name=t["name"],
                    description=t["description"],
                    parameters=_clean_schema_for_gemini(t["input_schema"]),
                )
                for t in tools
            ]
        )
    ]


def _clean_schema_for_gemini(schema: dict[str, Any]) -> dict[str, Any]:
    """Gemini is stricter than Claude/OpenAI about schema shape — it rejects
    extra fields like ``default``, ``additionalProperties``, or ``examples``.
    Recursively drop the keys we know it doesn't like.
    """
    if not isinstance(schema, dict):
        return schema
    DROP = {"default", "additionalProperties", "examples", "$schema"}
    cleaned: dict[str, Any] = {}
    for k, v in schema.items():
        if k in DROP:
            continue
        if isinstance(v, dict):
            cleaned[k] = _clean_schema_for_gemini(v)
        elif isinstance(v, list):
            cleaned[k] = [
                _clean_schema_for_gemini(item) if isinstance(item, dict) else item
                for item in v
            ]
        else:
            cleaned[k] = v
    return cleaned


def _to_gemini_contents(messages: list[dict[str, Any]]):
    """Convert our session shape to Gemini's Content/Part list."""
    from google.genai import types

    contents = []
    for m in messages:
        role = "model" if m["role"] == "assistant" else "user"
        content = m["content"]
        if isinstance(content, str) and content.startswith("["):
            try:
                decoded = json.loads(content)
            except json.JSONDecodeError:
                decoded = None
            if isinstance(decoded, list) and decoded:
                first = decoded[0]
                if first.get("type") == "tool_use":
                    parts = []
                    for b in decoded:
                        if b.get("type") == "tool_use":
                            parts.append(
                                types.Part(
                                    function_call=types.FunctionCall(
                                        name=b["name"],
                                        args=b.get("input") or {},
                                    )
                                )
                            )
                        elif b.get("type") == "text" and b.get("text"):
                            parts.append(types.Part(text=b["text"]))
                    contents.append(types.Content(role="model", parts=parts))
                    continue
                if first.get("type") == "tool_result":
                    parts = []
                    for r in decoded:
                        # Gemini wants the tool result as a dict, not a string;
                        # best-effort JSON-decode so structure is preserved.
                        try:
                            payload = json.loads(r["content"])
                        except (json.JSONDecodeError, TypeError):
                            payload = {"result": r["content"]}
                        if not isinstance(payload, dict):
                            payload = {"result": payload}
                        # ``name`` for the function response is the matching tool name.
                        # We don't carry it in our encoding, so reuse tool_use_id —
                        # Gemini accepts it as a string key for correlation, but
                        # strictly needs the function name. Pull from messages if needed.
                        # Simpler: encode under "function" and let user-side prompt explain.
                        parts.append(
                            types.Part(
                                function_response=types.FunctionResponse(
                                    name=_lookup_tool_name_for_id(messages, r["tool_use_id"])
                                    or "tool",
                                    response=payload,
                                )
                            )
                        )
                    contents.append(types.Content(role="user", parts=parts))
                    continue
        contents.append(types.Content(role=role, parts=[types.Part(text=str(content))]))
    return contents


def _lookup_tool_name_for_id(messages: list[dict[str, Any]], tool_use_id: str) -> str | None:
    """Walk backward through messages to find the tool name a tool_use_id refers to."""
    for m in reversed(messages):
        if m["role"] != "assistant":
            continue
        content = m["content"]
        if not (isinstance(content, str) and content.startswith("[")):
            continue
        try:
            decoded = json.loads(content)
        except json.JSONDecodeError:
            continue
        for b in decoded:
            if b.get("type") == "tool_use" and b.get("id") == tool_use_id:
                return b.get("name")
    return None


async def _chat_gemini(
    messages: list[dict[str, Any]],
    tools: list[ToolSpec],
    tool_handler: Callable[[str, dict[str, Any]], Awaitable[Any]],
    system: str | None,
    model: str,
    llm: LLMConfig,
    max_tokens: int,
    max_iterations: int,
) -> tuple[str, list[dict[str, Any]]]:
    from google.genai import types

    client = _gemini_client(llm)
    gemini_tools = _gemini_tools(tools)
    config_kwargs: dict[str, Any] = {
        "max_output_tokens": max_tokens,
        "tools": gemini_tools,
    }
    if system:
        config_kwargs["system_instruction"] = system

    resp = client.models.generate_content(
        model=model,
        contents=_to_gemini_contents(messages),
        config=types.GenerateContentConfig(**config_kwargs),
    )

    iterations = 0
    while _gemini_has_function_call(resp) and iterations < max_iterations:
        iterations += 1
        fcs = _gemini_function_calls(resp)
        text_part = _gemini_text(resp)

        # Synthesise assistant tool-use blocks in our shape.
        encoded_blocks = []
        if text_part:
            encoded_blocks.append({"type": "text", "text": text_part})
        for i, fc in enumerate(fcs):
            encoded_blocks.append(
                {
                    "type": "tool_use",
                    # Gemini doesn't return an id, so synthesise a stable one.
                    "id": f"gemini-{iterations}-{i}",
                    "name": fc.name,
                    "input": dict(fc.args or {}),
                }
            )
        messages.append({"role": "assistant", "content": json.dumps(encoded_blocks)})

        tool_results = []
        for i, fc in enumerate(fcs):
            try:
                result = await tool_handler(fc.name, dict(fc.args or {}))
                result_text = result if isinstance(result, str) else json.dumps(result, default=str)
            except Exception as exc:  # noqa: BLE001
                result_text = f"Error executing {fc.name}: {exc}"
            tool_results.append(
                {
                    "type": "tool_result",
                    "tool_use_id": f"gemini-{iterations}-{i}",
                    "content": result_text,
                }
            )
        messages.append({"role": "user", "content": json.dumps(tool_results)})

        resp = client.models.generate_content(
            model=model,
            contents=_to_gemini_contents(messages),
            config=types.GenerateContentConfig(**config_kwargs),
        )

    final = (resp.text or "").strip()
    messages.append({"role": "assistant", "content": final})
    return final, messages


def _gemini_has_function_call(resp) -> bool:
    try:
        for cand in resp.candidates or []:
            for part in cand.content.parts or []:
                if getattr(part, "function_call", None) is not None:
                    return True
    except AttributeError:
        return False
    return False


def _gemini_function_calls(resp) -> list[Any]:
    out = []
    for cand in resp.candidates or []:
        for part in cand.content.parts or []:
            fc = getattr(part, "function_call", None)
            if fc is not None:
                out.append(fc)
    return out


def _gemini_text(resp) -> str:
    parts = []
    for cand in resp.candidates or []:
        for part in cand.content.parts or []:
            if getattr(part, "text", None):
                parts.append(part.text)
    return "".join(parts)


# ─────────────────────────────────────────────────────────────────────────────
# Ollama (local)
# ─────────────────────────────────────────────────────────────────────────────


def _ollama_client(llm: LLMConfig):
    from ollama import Client
    host = credential_for(llm, "ollama") or "http://localhost:11434"
    return Client(host=host)


def _complete_ollama(system: str, user: str, model: str, llm: LLMConfig, max_tokens: int) -> str:
    client = _ollama_client(llm)
    resp = client.chat(
        model=model,
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        options={"num_predict": max_tokens},
    )
    return (resp["message"]["content"] or "").strip()


def _ollama_tools(tools: list[ToolSpec]) -> list[dict[str, Any]]:
    return [
        {
            "type": "function",
            "function": {
                "name": t["name"],
                "description": t["description"],
                "parameters": t["input_schema"],
            },
        }
        for t in tools
    ]


def _to_ollama_messages(messages: list[dict[str, Any]], system: str | None) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if system:
        out.append({"role": "system", "content": system})
    for m in messages:
        content = m["content"]
        if isinstance(content, str) and content.startswith("["):
            try:
                decoded = json.loads(content)
            except json.JSONDecodeError:
                out.append({"role": m["role"], "content": content})
                continue
            if isinstance(decoded, list) and decoded:
                first = decoded[0]
                if first.get("type") == "tool_use":
                    tool_calls = []
                    text_parts = []
                    for b in decoded:
                        if b.get("type") == "tool_use":
                            tool_calls.append(
                                {
                                    "function": {
                                        "name": b["name"],
                                        "arguments": b.get("input") or {},
                                    }
                                }
                            )
                        elif b.get("type") == "text":
                            text_parts.append(b.get("text", ""))
                    out.append(
                        {
                            "role": "assistant",
                            "content": "".join(text_parts),
                            "tool_calls": tool_calls,
                        }
                    )
                    continue
                if first.get("type") == "tool_result":
                    for r in decoded:
                        out.append({"role": "tool", "content": r["content"]})
                    continue
        out.append({"role": m["role"], "content": content})
    return out


async def _chat_ollama(
    messages: list[dict[str, Any]],
    tools: list[ToolSpec],
    tool_handler: Callable[[str, dict[str, Any]], Awaitable[Any]],
    system: str | None,
    model: str,
    llm: LLMConfig,
    max_tokens: int,
    max_iterations: int,
) -> tuple[str, list[dict[str, Any]]]:
    client = _ollama_client(llm)
    ollama_tools = _ollama_tools(tools)

    resp = client.chat(
        model=model,
        messages=_to_ollama_messages(messages, system),
        tools=ollama_tools,
        options={"num_predict": max_tokens},
    )

    iterations = 0
    while resp.get("message", {}).get("tool_calls") and iterations < max_iterations:
        iterations += 1
        msg = resp["message"]
        tool_calls = msg.get("tool_calls", []) or []

        encoded_blocks = []
        if msg.get("content"):
            encoded_blocks.append({"type": "text", "text": msg["content"]})
        for i, tc in enumerate(tool_calls):
            fn = tc.get("function", {})
            args = fn.get("arguments") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            encoded_blocks.append(
                {
                    "type": "tool_use",
                    "id": f"ollama-{iterations}-{i}",
                    "name": fn.get("name"),
                    "input": args,
                }
            )
        messages.append({"role": "assistant", "content": json.dumps(encoded_blocks)})

        tool_results = []
        for i, tc in enumerate(tool_calls):
            fn = tc.get("function", {})
            args = fn.get("arguments") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            try:
                result = await tool_handler(fn.get("name"), args)
                result_text = result if isinstance(result, str) else json.dumps(result, default=str)
            except Exception as exc:  # noqa: BLE001
                result_text = f"Error executing {fn.get('name')}: {exc}"
            tool_results.append(
                {
                    "type": "tool_result",
                    "tool_use_id": f"ollama-{iterations}-{i}",
                    "content": result_text,
                }
            )
        messages.append({"role": "user", "content": json.dumps(tool_results)})

        resp = client.chat(
            model=model,
            messages=_to_ollama_messages(messages, system),
            tools=ollama_tools,
            options={"num_predict": max_tokens},
        )

    final = (resp["message"].get("content") or "").strip()
    messages.append({"role": "assistant", "content": final})
    return final, messages


__all__ = [
    "FeatureName",
    "LLMCallFailed",
    "LLMNotConfigured",
    "ToolSpec",
    "call_with_tools",
    "complete",
    "credential_for",
    "is_configured",
    "resolve_feature",
    "web_search_tool_for",
]
