from __future__ import annotations

import io
import re

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Inches, Pt, RGBColor

from backend.parsers import SCENE_HEADING_RE, TRANSITION_RE, is_character_cue


def _safe_filename(name: str, suffix: str, ext: str) -> str:
    base = re.sub(r"\.(txt|md|fountain|docx)$", "", (name or "Сценарий").strip(), flags=re.IGNORECASE)
    base = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", base).strip(" ._")[:80] or "Сценарий"
    return f"{base}{suffix}.{ext}"


def export_txt(text: str, title: str, suffix: str) -> tuple[bytes, str, str]:
    payload = ("\ufeff" + (text or "").replace("\r\n", "\n").replace("\n", "\r\n") + "\r\n").encode("utf-8")
    return payload, "text/plain; charset=utf-8", _safe_filename(title, suffix, "txt")


def export_fountain(clean_script: str, title: str) -> tuple[bytes, str, str]:
    header = f"Title: {title or 'Без названия'}\nCredit: Подготовлено в мастерской «Дубль»\n\n"
    body = (clean_script or "").replace("\r\n", "\n").strip()
    out_lines: list[str] = []
    for ln in body.split("\n"):
        s = ln.strip()
        if s and SCENE_HEADING_RE.match(s) and not re.match(r"^(?:INT|EXT|I/E|\.)", s, re.IGNORECASE):
            # Force scene heading in Fountain spec for Cyrillic headings (ИНТ./НАТ.)
            out_lines.append("." + s.lstrip("."))
        else:
            out_lines.append(ln)
    payload = ("\ufeff" + header + "\n".join(out_lines) + "\n").encode("utf-8")
    return payload, "text/plain; charset=utf-8", _safe_filename(title, " — сценарий", "fountain")


def export_analysis_md(title: str, checker: dict, analysis: dict) -> tuple[bytes, str, str]:
    lines = [f"# Разбор сценария: {title or 'Без названия'}", ""]
    if analysis.get("stale"):
        lines += ["> **Внимание:** разбор унаследован от предыдущей версии (переоценка Офицером временно не удалась).", ""]
    elif analysis.get("re_evaluated_from_chat"):
        lines += ["> Разбор обновлён Офицером для текущей версии после правки в «Комнате сценариста».", ""]

    sp = analysis.get("second_pass")
    if isinstance(sp, dict) and sp.get("enabled"):
        verdict = str(sp.get("verdict") or "").lower()
        if verdict in ("skipped", "error"):
            status_text = "пропущен (ошибка)"
        elif sp.get("revised"):
            status_text = "доведено Мастером"
        elif verdict == "revise":
            status_text = "доводка не применена"
        else:
            status_text = "принято Офицером"
        lines += ["## Приёмка (2-й проход Офицера)", f"**Статус:** {status_text}"]
        if sp.get("before_score") is not None and sp.get("after_score") is not None:
            lines.append(f"**Оценка:** {sp.get('before_score')} → {sp.get('after_score')}/10")
        lines.append("")
        if sp.get("summary"):
            lines += [str(sp["summary"]), ""]
        after_scores = sp.get("after_scores") or {}
        if after_scores:
            score_labels = [
                ("structure", "Структура"),
                ("conflict", "Конфликт"),
                ("dialogue", "Диалоги"),
                ("visuals", "Визуал"),
                ("pacing", "Темп"),
            ]
            rows = [f"| {lbl} | {after_scores[k]}/10 |" for k, lbl in score_labels if after_scores.get(k) is not None]
            if rows:
                lines += ["| Критерий (после 2-го прохода) | Оценка |", "| --- | --- |"] + rows + [""]
        if sp.get("fix_list"):
            lines += ["**Замечания 2-го прохода:**"] + [f"- {x}" for x in sp["fix_list"]] + [""]

    if analysis.get("logline"):
        lines += ["## Логлайн", analysis["logline"], ""]

    scores = analysis.get("scores") or {}
    if analysis.get("score") is not None or scores:
        lines += ["## Оценки по критериям"]
        if analysis.get("score") is not None:
            lines.append(f"**Общая оценка:** {analysis.get('score')}/10")
            lines.append("")
        score_labels = [
            ("structure", "Структура"),
            ("conflict", "Конфликт"),
            ("dialogue", "Диалоги"),
            ("visuals", "Визуал"),
            ("pacing", "Темп"),
        ]
        rows = [f"| {lbl} | {scores[k]}/10 |" for k, lbl in score_labels if scores.get(k) is not None]
        if rows:
            lines += ["| Критерий | Оценка |", "| --- | --- |"] + rows + [""]

    if analysis.get("core_question"):
        lines += ["## Главный вопрос истории", analysis["core_question"], ""]
    if analysis.get("structure_summary"):
        lines += ["## Структура и ритм", analysis["structure_summary"], ""]
    if analysis.get("strengths"):
        lines += ["## Сильные стороны"] + [f"- {x}" for x in analysis["strengths"]] + [""]
    if analysis.get("issues"):
        lines += ["## Что стоит усилить"]
        for issue in analysis["issues"]:
            if isinstance(issue, dict):
                sev = issue.get("severity", "заметка").upper()
                loc = f" ({issue.get('scene')})" if issue.get("scene") else ""
                lines.append(f"- **[{sev}]{loc}:** {issue.get('problem', '')}" + (f" → _{issue.get('fix')}_" if issue.get("fix") else ""))
            else:
                lines.append(f"- {issue}")
        lines.append("")
    if analysis.get("rewrite_plan"):
        lines += ["## План правок для Мастера"] + [f"{i}. {x}" for i, x in enumerate(analysis["rewrite_plan"], start=1)] + [""]
    if analysis.get("dialogue_notes"):
        lines += ["## Диалоги и подтекст", analysis["dialogue_notes"], ""]
    if analysis.get("visual_notes"):
        lines += ["## Визуальная драматургия", analysis["visual_notes"], ""]
    if analysis.get("character_notes"):
        lines += ["## Персонажи и мотивации", analysis["character_notes"], ""]
    if checker.get("warnings"):
        lines += ["## Технические замечания (Проверяющий)"] + [f"- {x}" for x in checker["warnings"]] + [""]
    payload = ("\ufeff" + "\n".join(lines).strip() + "\n").encode("utf-8")
    return payload, "text/markdown; charset=utf-8", _safe_filename(title, " — разбор", "md")


def export_docx(text: str, title: str, suffix: str, *, screenplay_layout: bool = True) -> tuple[bytes, str, str]:
    doc = Document()
    section = doc.sections[0]
    section.top_margin = Inches(0.85)
    section.bottom_margin = Inches(0.85)
    section.left_margin = Inches(1.25 if screenplay_layout else 0.85)
    section.right_margin = Inches(0.85)

    normal = doc.styles["Normal"]
    normal.font.name = "Courier New"
    normal.font.size = Pt(11 if screenplay_layout else 10)
    normal.font.color.rgb = RGBColor(0x29, 0x2A, 0x24)

    # Small title header
    tp = doc.add_paragraph()
    tp.paragraph_format.space_after = Pt(14)
    tr = tp.add_run(f"{title or 'Без названия'}{suffix}".upper())
    tr.bold = True
    tr.font.name = "Courier New"
    tr.font.size = Pt(13)
    tr.font.color.rgb = RGBColor(0xAE, 0x43, 0x2F)

    raw_lines = (text or "").replace("\r\n", "\n").split("\n")
    in_dialogue = False
    for i, line in enumerate(raw_lines):
        s = line.strip()
        if not s:
            in_dialogue = False
            continue
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = 1.15

        if screenplay_layout:
            nxt = next((raw_lines[j].strip() for j in range(i + 1, len(raw_lines)) if raw_lines[j].strip()), None)
            if SCENE_HEADING_RE.match(s):
                in_dialogue = False
                p.paragraph_format.space_before = Pt(12)
                p.paragraph_format.space_after = Pt(5)
                p.paragraph_format.keep_with_next = True
                r = p.add_run(s.upper())
                r.bold = True
                r.font.name = "Courier New"
                r.font.size = Pt(11)
            elif TRANSITION_RE.match(s):
                in_dialogue = False
                p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                p.paragraph_format.space_before = Pt(8)
                r = p.add_run(s.upper())
                r.font.name = "Courier New"
                r.font.size = Pt(11)
            elif is_character_cue(s, nxt):
                in_dialogue = True
                p.paragraph_format.left_indent = Inches(1.8)
                p.paragraph_format.space_before = Pt(9)
                p.paragraph_format.space_after = Pt(1)
                p.paragraph_format.keep_with_next = True
                r = p.add_run(s.upper())
                r.bold = True
                r.font.name = "Courier New"
                r.font.size = Pt(11)
            elif in_dialogue and s.startswith("(") and s.endswith(")"):
                p.paragraph_format.left_indent = Inches(1.35)
                p.paragraph_format.right_indent = Inches(1.0)
                p.paragraph_format.space_after = Pt(1)
                r = p.add_run(s)
                r.italic = True
                r.font.name = "Courier New"
                r.font.size = Pt(10.5)
            elif in_dialogue:
                p.paragraph_format.left_indent = Inches(0.95)
                p.paragraph_format.right_indent = Inches(0.75)
                p.paragraph_format.space_after = Pt(3)
                r = p.add_run(s)
                r.font.name = "Courier New"
                r.font.size = Pt(11)
            else:
                r = p.add_run(s)
                r.font.name = "Courier New"
                r.font.size = Pt(11)
        else:
            if s.startswith("СЦЕНА ") or s.startswith("РЕЖИССЁРСКАЯ ВЕРСИЯ"):
                p.paragraph_format.space_before = Pt(10)
                r = p.add_run(s)
                r.bold = True
                r.font.name = "Courier New"
                r.font.size = Pt(10.5)
                if s.startswith("СЦЕНА "):
                    r.font.color.rgb = RGBColor(0xAE, 0x43, 0x2F)
            elif set(s) == {"─"}:
                r = p.add_run("─" * 52)
                r.font.color.rgb = RGBColor(0xC9, 0xC1, 0xB2)
                r.font.name = "Courier New"
                r.font.size = Pt(9)
            else:
                r = p.add_run(s)
                r.font.name = "Courier New"
                r.font.size = Pt(10)

    buf = io.BytesIO()
    doc.save(buf)
    return (
        buf.getvalue(),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        _safe_filename(title, suffix, "docx"),
    )
