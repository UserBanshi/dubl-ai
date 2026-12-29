from __future__ import annotations

import json
import re
from typing import Any

import httpx

from backend.config import Settings


def _strip_code_fences(text: str) -> str:
    s = (text or "").strip()
    m = re.match(r"^```(?:json|markdown|md|fountain|txt|text)?\s*\n(.*?)\n```$", s, flags=re.DOTALL | re.IGNORECASE)
    if m:
        return m.group(1).strip()
    return s


def _strip_thinking_tags(text: str) -> str:
    return re.sub(r"<think>.*?</think>", "", text or "", flags=re.DOTALL | re.IGNORECASE).strip()


def extract_json_object(text: str) -> dict[str, Any]:
    cleaned = _strip_code_fences(_strip_thinking_tags(text))
    if not cleaned:
        raise ValueError("Пустой ответ модели при ожидании JSON.")
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # Find outermost balanced JSON object
    start = cleaned.find("{")
    if start == -1:
        raise ValueError("JSON-объект не найден в ответе модели.")
    depth = 0
    in_str = False
    esc = False
    for idx in range(start, len(cleaned)):
        ch = cleaned[idx]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    candidate = cleaned[start : idx + 1]
                    try:
                        parsed = json.loads(candidate)
                        if isinstance(parsed, dict):
                            return parsed
                    except json.JSONDecodeError:
                        # Remove trailing commas and retry once
                        repaired = re.sub(r",\s*([}\]])", r"\1", candidate)
                        parsed = json.loads(repaired)
                        if isinstance(parsed, dict):
                            return parsed
    raise ValueError("Не удалось распарсить JSON из ответа модели.")


class NvidiaClient:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._base_url = settings.nvidia_base_url.rstrip("/")
        self._headers = {
            "Authorization": f"Bearer {settings.nvidia_api_key}",
            "Content-Type": "application/json",
        }

    def is_configured(self) -> bool:
        return bool(self.settings.nvidia_api_key and self.settings.nvidia_api_key.startswith("nvapi-"))

    async def list_available_models(self) -> list[str]:
        if not self.is_configured():
            return []
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.get(f"{self._base_url}/models", headers=self._headers)
            r.raise_for_status()
            data = r.json().get("data") or []
            return sorted(item["id"] for item in data if isinstance(item, dict) and "id" in item)

    async def complete(
        self,
        *,
        models: list[str],
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.4,
        max_tokens: int = 4096,
        disable_thinking: bool = False,
        timeout_sec: float = 95.0,
    ) -> tuple[str, str, dict[str, Any]]:
        """Try models in order, returning (content, used_model, usage)."""
        if not self.is_configured():
            raise RuntimeError("NVIDIA API ключ не настроен. Укажите NVIDIA_API_KEY в файле .env.")

        last_err: Exception | None = None
        async with httpx.AsyncClient(timeout=timeout_sec) as client:
            for model in models:
                for attempt in range(2):
                    payload: dict[str, Any] = {
                        "model": model,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        "temperature": temperature,
                        "max_tokens": max_tokens,
                    }
                    if disable_thinking:
                        payload["chat_template_kwargs"] = {"enable_thinking": False}
                    try:
                        resp = await client.post(
                            f"{self._base_url}/chat/completions",
                            headers=self._headers,
                            json=payload,
                        )
                        if resp.status_code == 429 and attempt == 0:
                            continue
                        if resp.status_code >= 400:
                            body_preview = resp.text[:300]
                            # Some models reject chat_template_kwargs — retry once without it
                            if disable_thinking and resp.status_code in (400, 422) and attempt == 0:
                                disable_thinking = False
                                continue
                            # If a model rejects a large max_tokens ceiling, gracefully step down to 8192
                            if resp.status_code in (400, 422) and payload["max_tokens"] > 8192 and "max_tokens" in body_preview.lower():
                                max_tokens = 8192
                                continue
                            raise RuntimeError(f"NVIDIA {model} HTTP {resp.status_code}: {body_preview}")

                        data = resp.json()
                        choices = data.get("choices") or []
                        if not choices:
                            raise RuntimeError(f"NVIDIA {model} вернула пустой choices.")
                        choice = choices[0]
                        msg = choice.get("message") or {}
                        content = _strip_thinking_tags(msg.get("content") or "")
                        if not content:
                            # If model exhausted tokens inside reasoning_content, retry with thinking off
                            if attempt == 0 and not disable_thinking:
                                disable_thinking = True
                                continue
                            raise RuntimeError(f"NVIDIA {model} вернула пустой текст ответа.")
                        usage = dict(data.get("usage") or {})
                        usage["_finish_reason"] = choice.get("finish_reason") or ""
                        return content, model, usage
                    except Exception as exc:
                        last_err = exc
                        # If timeout or 404/model error, move to next fallback model immediately
                        msg_str = str(exc)
                        if "404" in msg_str or "Timeout" in type(exc).__name__ or "timeout" in msg_str.lower():
                            break
                        if attempt == 0:
                            continue
        raise RuntimeError(f"Ни одна модель NVIDIA не ответила: {last_err}")

    async def complete_json(
        self,
        *,
        models: list[str],
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.25,
        max_tokens: int = 3200,
        disable_thinking: bool = True,
        timeout_sec: float = 85.0,
    ) -> tuple[dict[str, Any], str, dict[str, Any]]:
        last_err: Exception | None = None
        for model in models:
            try:
                raw, used, usage = await self.complete(
                    models=[model],
                    system_prompt=system_prompt,
                    user_prompt=user_prompt,
                    temperature=temperature,
                    max_tokens=max_tokens,
                    disable_thinking=disable_thinking,
                    timeout_sec=timeout_sec,
                )
                return extract_json_object(raw), used, usage
            except Exception as exc:
                last_err = exc
                continue
        raise RuntimeError(f"Не удалось получить корректный JSON от моделей NVIDIA: {last_err}")
