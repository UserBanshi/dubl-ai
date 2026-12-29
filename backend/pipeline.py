from __future__ import annotations

import asyncio
import json
import re
import time
from collections.abc import AsyncIterator
from typing import Any

from backend.config import AgentModelPlan, Settings
from backend.nvidia_client import NvidiaClient
from backend.parsers import SCENE_HEADING_RE, build_director_output, count_words, parse_script_structure
from backend.prompts import (
    CHECKER_SYSTEM,
    CLEANUP_SCRIPT_SYSTEM,
    CRITIC_SYSTEM,
    FORMATTER_SYSTEM,
    OFFICER_SYSTEM,
    REVISION_SYSTEM,
    build_checker_user,
    build_critic_user,
    build_formatter_user,
    build_master_system,
    build_master_user,
    build_officer_user,
    build_polish_pass_user,
    build_revision_user,
)

# CJK / Hiragana / Katakana / Hangul stray leak detector
_STRAY_SCRIPT_RE = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+")


def _has_stray_cjk(text: str) -> bool:
    return bool(_STRAY_SCRIPT_RE.search(text or ""))


async def _repair_stray_cjk_text(client: NvidiaClient, plan: AgentModelPlan, text: str) -> str:
    if not _has_stray_cjk(text):
        return text
    try:
        fixed, _, _ = await client.complete(
            models=[plan.master[0], plan.officer[0], plan.checker[0]],
            system_prompt=CLEANUP_SCRIPT_SYSTEM,
            user_prompt=text,
            temperature=0.0,
            max_tokens=max(800, min(6000, len(text) * 2)),
            disable_thinking=True,
            timeout_sec=30.0,
        )
        if fixed and not _has_stray_cjk(fixed):
            return fixed.strip()
    except Exception:
        pass
    # Safe fallback: strip stray CJK glyphs so they never leak visibly
    return _STRAY_SCRIPT_RE.sub("", text)


async def _repair_stray_cjk_obj(client: NvidiaClient, plan: AgentModelPlan, obj: Any) -> Any:
    raw = json.dumps(obj, ensure_ascii=False)
    if not _has_stray_cjk(raw):
        return obj
    try:
        fixed, _, _ = await client.complete(
            models=[plan.master[0], plan.officer[0], plan.checker[0]],
            system_prompt=CLEANUP_SCRIPT_SYSTEM,
            user_prompt=raw,
            temperature=0.0,
            max_tokens=max(1000, min(6000, len(raw) * 2)),
            disable_thinking=True,
            timeout_sec=30.0,
        )
        parsed = json.loads(fixed.strip())
        if isinstance(parsed, dict) and not _has_stray_cjk(json.dumps(parsed, ensure_ascii=False)):
            return parsed
    except Exception:
        pass

    def _strip(val: Any) -> Any:
        if isinstance(val, str):
            return _STRAY_SCRIPT_RE.sub("", val)
        if isinstance(val, list):
            return [_strip(x) for x in val]
        if isinstance(val, dict):
            return {k: _strip(v) for k, v in val.items()}
        return val

    return _strip(obj)


def _clean_screenplay_output(text: str, title: str = "") -> str:
    s = (text or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    # Strip markdown code fences if a model accidentally added them
    m = re.match(r"^```(?:text|txt|fountain|markdown|md)?\s*\n(.*?)\n```$", s, flags=re.DOTALL | re.IGNORECASE)
    if m:
        s = m.group(1).strip()
    # Remove accidental markdown bold markers around headings/character cues and normalize scene headings
    lines: list[str] = []
    for ln in s.split("\n"):
        cleaned = re.sub(r"^\*\*(.+?)\*\*$", r"\1", ln.strip())
        if re.match(r"^#{1,3}\s+", cleaned):
            cleaned = re.sub(r"^#{1,3}\s+", "", cleaned).strip()
        if cleaned and SCENE_HEADING_RE.match(cleaned):
            cleaned = cleaned.upper()
        lines.append(cleaned)
    # Strip a lone title line right before the first scene heading so it isn't parsed as "ВСТУПЛЕНИЕ"
    first_heading = next((i for i, ln in enumerate(lines) if ln and SCENE_HEADING_RE.match(ln)), None)
    if first_heading is not None and first_heading > 0:
        preamble = [ln for ln in lines[:first_heading] if ln]
        title_norm = re.sub(r"[«»\"'.,!?:;—–-]", "", (title or "")).strip().lower()
        if len(preamble) == 1:
            p_norm = re.sub(r"[«»\"'.,!?:;—–-]", "", preamble[0]).strip().lower()
            if (title_norm and p_norm == title_norm) or len(preamble[0].split()) <= 5:
                lines = lines[first_heading:]
    out = "\n".join(lines).strip()
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out


def _fallback_checker(draft: str) -> dict[str, Any]:
    parsed = parse_script_structure(draft)
    chars: list[str] = []
    for sc in parsed:
        for c in sc["characters"]:
            if c not in chars:
                chars.append(c)
    return {
        "detected_format": "screenplay" if any(sc["setting"] != "—" for sc in parsed) else "prose",
        "detected_format_label": "Сценарный черновик" if any(sc["setting"] != "—" for sc in parsed) else "Текст / набросок",
        "language": "ru",
        "estimated_genre": "",
        "scene_count_estimate": len(parsed),
        "characters": chars,
        "locations": [],
        "time_of_day": [],
        "checks": [
            {"label": "Заголовки сцен", "status": "ok" if any(sc["setting"] != "—" for sc in parsed) else "warn", "note": f"Распознано блоков: {len(parsed)}"},
            {"label": "Персонажи", "status": "ok" if chars else "warn", "note": f"Найдено имён: {len(chars)}"},
            {"label": "Объём", "status": "ok", "note": f"Слов: {count_words(draft)}"},
        ],
        "warnings": [],
        "handoff_note": "Автоматическая проверка выполнена локально.",
    }


def _fallback_officer(draft: str) -> dict[str, Any]:
    return {
        "logline": "",
        "score": None,
        "scores": {},
        "core_question": "",
        "structure_summary": "Подробный разбор Офицера временно недоступен — Мастер обработал черновик напрямую.",
        "strengths": [],
        "issues": [],
        "dialogue_notes": "",
        "visual_notes": "",
        "character_notes": "",
        "rewrite_plan": [],
        "handoff_note": "Продолжаем работу с текстом напрямую.",
    }


async def run_screenplay_pipeline(
    *,
    client: NvidiaClient,
    settings: Settings,
    plan: AgentModelPlan,
    draft: str,
    title: str,
    mode: str,
    brief: str,
    genre: str,
    tone: str,
    target_minutes: int | None,
    double_pass: bool = False,
) -> AsyncIterator[dict[str, Any]]:
    """Async generator yielding live SSE events as each of the 4 AI agents executes."""
    t_total = time.perf_counter()
    used_models: dict[str, str] = {}
    total_tokens = 0
    draft_words = count_words(draft)
    draft_has_cjk = _has_stray_cjk(draft)

    def _add_usage(usage: dict[str, Any]) -> None:
        nonlocal total_tokens
        try:
            total_tokens += int(usage.get("total_tokens") or 0)
        except (TypeError, ValueError):
            pass

    # ── Stage 1: Проверяющий ─────────────────────────────────────────────
    yield {
        "event": "stage_start",
        "stage": "checker",
        "index": 1,
        "label": "Проверяющий изучает формат и персонажей",
        "model": plan.checker[0],
    }
    t0 = time.perf_counter()
    checker_data: dict[str, Any]
    try:
        checker_data, used, usage = await client.complete_json(
            models=plan.checker,
            system_prompt=CHECKER_SYSTEM,
            user_prompt=build_checker_user(draft, title),
            temperature=0.15,
            max_tokens=1600,
            disable_thinking=True,
            timeout_sec=55.0,
        )
        if not draft_has_cjk:
            checker_data = await _repair_stray_cjk_obj(client, plan, checker_data)
        used_models["checker"] = used
        _add_usage(usage)
    except Exception as exc:
        checker_data = _fallback_checker(draft)
        checker_data["warnings"].append(f"ИИ-инспектор пропустил шаг: {str(exc)[:140]}")
        used_models["checker"] = "local-fallback"

    dt1 = round(time.perf_counter() - t0, 1)
    fmt_label = checker_data.get("detected_format_label") or "Текст"
    chars_n = len(checker_data.get("characters") or [])
    yield {
        "event": "stage_done",
        "stage": "checker",
        "index": 1,
        "duration_sec": dt1,
        "model": used_models["checker"],
        "summary": f"{fmt_label} · сцен ~{checker_data.get('scene_count_estimate', '?')} · персонажей: {chars_n}",
        "note": checker_data.get("handoff_note") or "",
        "data": checker_data,
    }

    # ── Stage 2: Офицер (Script Doctor) ──────────────────────────────────
    yield {
        "event": "stage_start",
        "stage": "officer",
        "index": 2,
        "label": "Офицер разбирает драматургию и диалоги",
        "model": plan.officer[0],
    }
    t0 = time.perf_counter()
    analysis_data: dict[str, Any]
    try:
        analysis_data, used, usage = await client.complete_json(
            models=plan.officer,
            system_prompt=OFFICER_SYSTEM,
            user_prompt=build_officer_user(draft, title, checker_data, mode, brief, genre, tone, target_minutes),
            temperature=0.35,
            max_tokens=3000,
            disable_thinking=True,
            timeout_sec=85.0,
        )
        if not draft_has_cjk:
            analysis_data = await _repair_stray_cjk_obj(client, plan, analysis_data)
        used_models["officer"] = used
        _add_usage(usage)
    except Exception as exc:
        analysis_data = _fallback_officer(draft)
        analysis_data["structure_summary"] += f" ({str(exc)[:140]})"
        used_models["officer"] = "skipped"

    dt2 = round(time.perf_counter() - t0, 1)
    score_val = analysis_data.get("score")
    issues_n = len(analysis_data.get("issues") or [])
    yield {
        "event": "stage_done",
        "stage": "officer",
        "index": 2,
        "duration_sec": dt2,
        "model": used_models["officer"],
        "summary": (f"Оценка {score_val}/10 · " if score_val is not None else "") + f"замечаний: {issues_n}",
        "note": analysis_data.get("handoff_note") or analysis_data.get("logline") or "",
        "data": analysis_data,
    }

    # ── Stage 3: Мастер (Screenwriter) ───────────────────────────────────
    yield {
        "event": "stage_start",
        "stage": "master",
        "index": 3,
        "label": "Мастер пишет чистовой сценарий",
        "model": plan.master[0],
    }
    t0 = time.perf_counter()
    effective_genre = genre or checker_data.get("estimated_genre") or ""
    master_sys = build_master_system(
        mode,
        target_minutes=target_minutes,
        genre=effective_genre,
        tone=tone,
        draft_words=draft_words,
    )
    raw_clean, used, usage = await client.complete(
        models=plan.master,
        system_prompt=master_sys,
        user_prompt=build_master_user(draft, title, checker_data, analysis_data, brief),
        temperature=0.25 if mode == "polish" else (0.52 if mode == "doctor" else 0.7),
        max_tokens=12000,
        disable_thinking=True,
        timeout_sec=160.0,
    )
    used_models["master"] = used
    _add_usage(usage)
    if usage.get("_finish_reason") == "length":
        raise RuntimeError(
            "Ответ Мастера оборвался по лимиту токенов (finish_reason=length). "
            "Сократите черновик, выберите меньший хронометраж или разбейте сценарий по актам."
        )
    clean_script = _clean_screenplay_output(raw_clean, title=title)
    if not draft_has_cjk:
        clean_script = _clean_screenplay_output(await _repair_stray_cjk_text(client, plan, clean_script), title=title)
    if not clean_script:
        raise RuntimeError("Мастер вернул пустой сценарий. Попробуйте повторить или выбрать другую модель.")

    dt3 = round(time.perf_counter() - t0, 1)
    parsed_clean = parse_script_structure(clean_script)
    yield {
        "event": "stage_done",
        "stage": "master",
        "index": 3,
        "duration_sec": dt3,
        "model": used_models["master"],
        "summary": f"Готово · {count_words(clean_script)} слов · сцен: {len(parsed_clean)}",
        "note": "Чистовой сценарий оформлен" + (" и отправлен на приёмку Офицеру." if double_pass else " и передан Форматировщику."),
    }

    # ── Stage 3b: Optional Double Pass (Офицер принимает работу Мастера) ──
    if double_pass:
        yield {
            "event": "stage_start",
            "stage": "officer",
            "index": 3,
            "label": "Офицер проверяет чистовой сценарий (2-й проход)",
            "model": plan.officer[0],
        }
        t_c = time.perf_counter()
        try:
            critic_data, c_used, c_usage = await client.complete_json(
                models=plan.officer,
                system_prompt=CRITIC_SYSTEM,
                user_prompt=build_critic_user(draft, clean_script, mode, analysis_data, draft_words, count_words(clean_script)),
                temperature=0.25,
                max_tokens=1600,
                disable_thinking=True,
                timeout_sec=75.0,
            )
            if not draft_has_cjk:
                critic_data = await _repair_stray_cjk_obj(client, plan, critic_data)
            _add_usage(c_usage)
            verdict = str(critic_data.get("verdict") or "approve").lower()
            fix_list = [str(x).strip() for x in (critic_data.get("fix_list") or []) if str(x).strip()][:4]
            after_score = critic_data.get("after_score")
            before_score = analysis_data.get("score")
            revised = False

            yield {
                "event": "stage_done",
                "stage": "officer",
                "index": 3,
                "duration_sec": round(time.perf_counter() - t_c, 1),
                "model": c_used,
                "summary": (f"{before_score}→{after_score}/10 · " if (before_score is not None and after_score is not None) else "")
                + ("на доводку" if (verdict == "revise" and fix_list) else "принято"),
                "note": str(critic_data.get("summary") or ""),
            }

            polish_warning = ""
            if verdict == "revise" and fix_list:
                yield {
                    "event": "stage_start",
                    "stage": "master",
                    "index": 3,
                    "label": "Мастер вносит финальную доводку",
                    "model": plan.master[0],
                }
                t_p = time.perf_counter()
                raw_polished, p_used, p_usage = await client.complete(
                    models=plan.master,
                    system_prompt=master_sys,
                    user_prompt=build_polish_pass_user(clean_script, fix_list, mode, draft_words),
                    temperature=0.32,
                    max_tokens=12000,
                    disable_thinking=True,
                    timeout_sec=150.0,
                )
                _add_usage(p_usage)
                if p_usage.get("_finish_reason") == "length":
                    polish_warning = "Доводка оборвалась по лимиту токенов — сохранена полная первая версия Мастера."
                    yield {
                        "event": "stage_done",
                        "stage": "master",
                        "index": 3,
                        "duration_sec": round(time.perf_counter() - t_p, 1),
                        "model": p_used,
                        "summary": "Не применено (обрыв по лимиту)",
                        "note": polish_warning,
                    }
                else:
                    polished = _clean_screenplay_output(raw_polished, title=title)
                    if not draft_has_cjk:
                        polished = _clean_screenplay_output(await _repair_stray_cjk_text(client, plan, polished), title=title)
                    if polished:
                        clean_script = polished
                        parsed_clean = parse_script_structure(clean_script)
                        used_models["master_polish"] = p_used
                        revised = True
                    yield {
                        "event": "stage_done",
                        "stage": "master",
                        "index": 3,
                        "duration_sec": round(time.perf_counter() - t_p, 1),
                        "model": p_used,
                        "summary": f"Доведено · {count_words(clean_script)} слов · сцен: {len(parsed_clean)}",
                        "note": "Учтены замечания приёмки Офицера.",
                    }

            summary_note = str(critic_data.get("summary") or "")
            if polish_warning:
                summary_note = (summary_note + " " + polish_warning).strip()
            analysis_data["second_pass"] = {
                "enabled": True,
                "verdict": verdict,
                "before_score": before_score,
                "after_score": after_score,
                "after_scores": critic_data.get("after_scores") or {},
                "summary": summary_note,
                "fix_list": fix_list,
                "revised": revised,
            }
            used_models["critic"] = c_used
        except Exception as exc:
            analysis_data["second_pass"] = {
                "enabled": True,
                "verdict": "skipped",
                "summary": f"Второй проход пропущен: {str(exc)[:120]}",
                "fix_list": [],
                "revised": False,
            }

    # ── Stage 4: Форматировщик (AD / Breakdown & Timecodes) ──────────────
    yield {
        "event": "stage_start",
        "stage": "formatter",
        "index": 4,
        "label": "Форматировщик ставит таймкоды и кадры",
        "model": plan.formatter[0],
    }
    t0 = time.perf_counter()
    ai_breakdown: dict[str, Any] | None = None
    try:
        ai_breakdown, used, usage = await client.complete_json(
            models=plan.formatter,
            system_prompt=FORMATTER_SYSTEM,
            user_prompt=build_formatter_user(clean_script, parsed_clean, genre=effective_genre, tone=tone),
            temperature=0.25,
            max_tokens=3600,
            disable_thinking=True,
            timeout_sec=85.0,
        )
        if not draft_has_cjk:
            ai_breakdown = await _repair_stray_cjk_obj(client, plan, ai_breakdown)
        used_models["formatter"] = used
        _add_usage(usage)
    except Exception:
        ai_breakdown = None
        used_models["formatter"] = "local-timecoder"

    director_script, breakdown, cards, summary, runtime_sec = build_director_output(clean_script, ai_breakdown)
    dt4 = round(time.perf_counter() - t0, 1)
    yield {
        "event": "stage_done",
        "stage": "formatter",
        "index": 4,
        "duration_sec": dt4,
        "model": used_models["formatter"],
        "summary": summary,
        "note": "Режиссёрская разбивка и таймкоды собраны.",
    }

    total_sec = round(time.perf_counter() - t_total, 1)
    yield {
        "event": "pipeline_result",
        "clean_script": clean_script,
        "director_script": director_script,
        "analysis": analysis_data,
        "checker": checker_data,
        "breakdown": breakdown,
        "cards": cards,
        "summary": summary,
        "runtime_sec": runtime_sec,
        "models": {
            "agents": used_models,
            "total_tokens": total_tokens,
            "elapsed_sec": total_sec,
        },
    }


async def run_revision_chat(
    *,
    client: NvidiaClient,
    plan: AgentModelPlan,
    current_script: str,
    director_brief: str,
    instruction: str,
    history: list[dict[str, str]],
    title: str = "Без названия",
    mode: str = "doctor",
    genre: str = "",
    tone: str = "",
    target_minutes: int | None = None,
    checker_data: dict[str, Any] | None = None,
) -> dict[str, Any]:
    t_start = time.perf_counter()
    try:
        data, used, usage = await client.complete_json(
            models=plan.master,
            system_prompt=REVISION_SYSTEM,
            user_prompt=build_revision_user(current_script, director_brief, instruction, history),
            temperature=0.5,
            max_tokens=12000,
            disable_thinking=True,
            timeout_sec=160.0,
        )
    except Exception as exc:
        raise RuntimeError(str(exc)) from exc

    total_tokens = int((usage or {}).get("total_tokens") or 0)
    if (usage or {}).get("_finish_reason") == "length":
        return {
            "should_update": False,
            "agent": "Мастер",
            "reply": "Ответ оборвался по лимиту токенов, поэтому сценарий НЕ перезаписан. Попросите внести правку в конкретную сцену или сократить объём.",
            "change_label": "",
            "used_model": used,
            "usage": usage,
            "total_tokens": total_tokens,
            "elapsed_sec": round(time.perf_counter() - t_start, 1),
        }

    should_update = bool(data.get("should_update"))
    updated_script = _clean_screenplay_output(data.get("updated_script") or "", title=title) if should_update else ""
    if updated_script and not _has_stray_cjk(current_script + instruction):
        updated_script = _clean_screenplay_output(await _repair_stray_cjk_text(client, plan, updated_script), title=title)
    if should_update and not updated_script:
        should_update = False

    reply_text = str(data.get("reply") or "Готово.")
    if not _has_stray_cjk(instruction):
        reply_text = await _repair_stray_cjk_text(client, plan, reply_text)

    result: dict[str, Any] = {
        "should_update": should_update,
        "agent": str(data.get("agent") or "Мастер"),
        "reply": reply_text,
        "change_label": str(data.get("change_label") or "Правка из комнаты сценариста")[:60],
        "used_model": used,
        "usage": usage,
        "total_tokens": total_tokens,
        "elapsed_sec": round(time.perf_counter() - t_start, 1),
    }

    if should_update:
        parsed_clean = parse_script_structure(updated_script)
        script_has_cjk = _has_stray_cjk(current_script + instruction)

        async def _run_formatter():
            try:
                bd, fmt_m, f_usage = await client.complete_json(
                    models=plan.formatter,
                    system_prompt=FORMATTER_SYSTEM,
                    user_prompt=build_formatter_user(updated_script, parsed_clean, genre=genre, tone=tone),
                    temperature=0.25,
                    max_tokens=3600,
                    disable_thinking=True,
                    timeout_sec=80.0,
                )
                if not script_has_cjk:
                    bd = await _repair_stray_cjk_obj(client, plan, bd)
                return bd, fmt_m, int((f_usage or {}).get("total_tokens") or 0)
            except Exception:
                return None, "local-timecoder", 0

        async def _run_officer():
            try:
                an, off_m, o_usage = await client.complete_json(
                    models=plan.officer,
                    system_prompt=OFFICER_SYSTEM,
                    user_prompt=build_officer_user(
                        updated_script,
                        title,
                        checker_data or {},
                        mode,
                        director_brief,
                        genre,
                        tone,
                        target_minutes,
                    ),
                    temperature=0.32,
                    max_tokens=3000,
                    disable_thinking=True,
                    timeout_sec=85.0,
                )
                if not script_has_cjk:
                    an = await _repair_stray_cjk_obj(client, plan, an)
                if isinstance(an, dict):
                    an["re_evaluated_from_chat"] = True
                return an, off_m, int((o_usage or {}).get("total_tokens") or 0)
            except Exception:
                return None, None, 0

        (ai_breakdown, fmt_used, fmt_tok), (new_analysis, off_used, off_tok) = await asyncio.gather(
            _run_formatter(),
            _run_officer(),
        )
        total_tokens += fmt_tok + off_tok
        director_script, breakdown, cards, summary, runtime_sec = build_director_output(updated_script, ai_breakdown)
        result.update(
            {
                "clean_script": updated_script,
                "director_script": director_script,
                "analysis": new_analysis,
                "breakdown": breakdown,
                "cards": cards,
                "summary": summary,
                "runtime_sec": runtime_sec,
                "formatter_model": fmt_used,
                "officer_model": off_used,
                "total_tokens": total_tokens,
                "elapsed_sec": round(time.perf_counter() - t_start, 1),
            }
        )
    return result
