"""One function, three providers. Pick one in jobbird.toml [llm]."""

from __future__ import annotations

import json

from jobbird.config import LLMPrefs


def first_json(text: str, kind: type) -> list | dict | None:
    """The first ``[...]`` or ``{...}`` in an LLM reply that parses as ``kind``, so prose like "[out of 100]" is skipped."""
    opener = "[" if kind is list else "{"
    decoder = json.JSONDecoder()
    start = text.find(opener)
    while start >= 0:
        try:
            value, _ = decoder.raw_decode(text, start)
        except json.JSONDecodeError:
            value = None
        if isinstance(value, kind) and (kind is not list or not value or isinstance(value[0], dict)):
            return value
        start = text.find(opener, start + 1)
    return None


def complete(system: str, prompt: str, prefs: LLMPrefs, max_tokens: int = 4000, meter: dict | None = None) -> str:
    """The reply text. ``meter``, if given, gets the token counts (anthropic only), for cost tests."""
    if prefs.provider == "anthropic":
        import anthropic

        extra = {"output_config": {"effort": prefs.effort}} if prefs.effort else {}
        msg = anthropic.Anthropic().messages.create(
            model=prefs.model,
            max_tokens=max_tokens,
            system=system,
            messages=[{"role": "user", "content": prompt}],
            **extra,
        )
        if meter is not None:
            meter["input_tokens"] = meter.get("input_tokens", 0) + msg.usage.input_tokens
            meter["output_tokens"] = meter.get("output_tokens", 0) + msg.usage.output_tokens
        return "".join(b.text for b in msg.content if b.type == "text")
    if prefs.provider == "openai":
        from openai import OpenAI

        resp = OpenAI().chat.completions.create(
            model=prefs.model,
            max_completion_tokens=max_tokens,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        )
        return resp.choices[0].message.content or ""
    if prefs.provider == "gemini":
        from google import genai
        from google.genai import types

        resp = genai.Client().models.generate_content(
            model=prefs.model,
            contents=prompt,
            config=types.GenerateContentConfig(system_instruction=system, max_output_tokens=max_tokens),
        )
        return resp.text or ""
    raise ValueError(f"Unknown LLM provider {prefs.provider!r}: use anthropic, openai or gemini")
