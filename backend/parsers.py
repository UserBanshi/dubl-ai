from __future__ import annotations

import difflib
import io
import re
from typing import Any

from docx import Document
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph

WORD_RE = re.compile(r"[\w]+(?:[-’'][\w]+)*", re.UNICODE)

SCENE_HEADING_RE = re.compile(
    r"^(?:"
    r"(?:\d+[.)]\s*)?(?:ИНТ\.?/НАТ\.?|НАТ\.?/ИНТ\.?|INT\.?/EXT\.?|EXT\.?/INT\.?|I/E|ИНТ\.?|НАТ\.?|ЭКСТ\.?|INT\.?|EXT\.?)"
    r"(?:[\s.:–—-]|$)"
    r"|(?:СЦЕНА|SCENE)\s+\d+"
    r"|#{1,6}\s+"
    r"|\.(?=[A-Za-zА-Яа-яЁё])"
    r")",
    re.IGNORECASE,
)

TIME_OF_DAY_RE = re.compile(
    r"\b(УТРО|ДЕНЬ|ВЕЧЕР|НОЧЬ|РАССВЕТ|ЗАКАТ|ПОЗДНИЙ ВЕЧЕР|ПОЛНОЧЬ|СУМЕРКИ|DAY|NIGHT|MORNING|EVENING|DAWN|DUSK|CONTINUOUS|LATER|НЕПРЕРЫВНО|ПОЗЖЕ)\b",
    re.IGNORECASE,
)

TRANSITION_RE = re.compile(
    r"^(?:ЗАТЕМНЕНИЕ|ИЗ ЗАТЕМНЕНИЯ|НАПЛЫВ|СКЛЕЙКА|КОНЕЦ|FADE IN:?|FADE OUT\.?|CUT TO:?|DISSOLVE TO:?|SMASH CUT TO:?|THE END\.?)$",
    re.IGNORECASE,
)

INT_EXT_RE = re.compile(
    r"^(?:\d+[.)]\s*)?(ИНТ\.?/НАТ\.?|НАТ\.?/ИНТ\.?|INT\.?/EXT\.?|EXT\.?/INT\.?|I/E|ИНТ\.?|НАТ\.?|ЭКСТ\.?|INT\.?|EXT\.?)",
    re.IGNORECASE,
)


def count_words(text: str) -> int:
    return len(WORD_RE.findall(text or ""))


def plural_ru(n: int, forms: tuple[str, str, str]) -> str:
    n_abs = abs(n) % 100
    if 11 <= n_abs <= 14:
        return f"{n} {forms[2]}"
    last = n_abs % 10
    if last == 1:
        return f"{n} {forms[0]}"
    if 2 <= last <= 4:
        return f"{n} {forms[1]}"
    return f"{n} {forms[2]}"


def format_stamp(seconds: int) -> str:
    s = max(0, int(round(seconds)))
    h, rem = divmod(s, 3600)
    m, sec = divmod(rem, 60)
    if h:
        return f"{h:02d}:{m:02d}:{sec:02d}"
    return f"{m:02d}:{sec:02d}"


def decode_uploaded_file(filename: str, raw: bytes) -> str:
    lower = (filename or "").lower()
    if lower.endswith(".docx"):
        try:
            doc = Document(io.BytesIO(raw))
            parts: list[str] = []
            # Walk body XML in true document order so paragraphs AND tables are preserved together
            for child in doc.element.body.iterchildren():
                if isinstance(child, CT_P):
                    parts.append(Paragraph(child, doc).text)
                elif isinstance(child, CT_Tbl):
                    table = Table(child, doc)
                    for row in table.rows:
                        cells: list[str] = []
                        seen_tc: set[int] = set()
                        for cell in row.cells:
                            tc_id = id(cell._tc)
                            if tc_id in seen_tc:
                                continue
                            seen_tc.add(tc_id)
                            ct = cell.text.strip()
                            if ct:
                                cells.append(ct)
                        if cells:
                            parts.append(" | ".join(cells))
            text = "\n".join(parts).strip()
            if not text:
                raise ValueError("Документ DOCX пуст.")
            return text
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f"Не удалось прочитать DOCX-файл: {exc}") from exc

    if not re.search(r"\.(txt|md|fountain)$", lower):
        raise ValueError("Поддерживаются файлы TXT, MD, Fountain и DOCX.")

    if raw[:2] == b"\xff\xfe":
        text = raw.decode("utf-16-le")
    elif raw[:2] == b"\xfe\xff":
        text = raw.decode("utf-16-be")
    elif raw[:3] == b"\xef\xbb\xbf":
        text = raw.decode("utf-8-sig")
    else:
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            text = raw.decode("cp1251", errors="replace")

    if re.search(r"[\x00-\x08\x0e-\x1f]", text):
        raise ValueError("Файл содержит двоичные данные. Сохраните сценарий в текстовом формате или DOCX.")
    if not text.strip():
        raise ValueError("Файл пуст.")
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def is_character_cue(line: str, next_line: str | None) -> bool:
    s = line.strip()
    if not s or len(s) > 42:
        return False
    if SCENE_HEADING_RE.match(s) or TRANSITION_RE.match(s):
        return False
    if s.startswith("(") and s.endswith(")"):
        return False
    if s.endswith((".", "!", "?", ",", ";")):
        return False
    # Remove trailing extension like (ЗК), (V.O.), (O.S.), (ПРОД.)
    base = re.sub(r"\s*\([^)]{1,18}\)\s*$", "", s).strip()
    if not base:
        return False
    letters = [ch for ch in base if ch.isalpha()]
    if not letters:
        return False
    is_upper = all(ch.isupper() for ch in letters)
    if not is_upper:
        return False
    if not next_line or not next_line.strip():
        return False
    return True


def parse_script_structure(text: str) -> list[dict[str, Any]]:
    normalized = (text or "").replace("\ufeff", "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        return []
    raw_lines = [ln.rstrip() for ln in normalized.split("\n")]
    has_headings = any(SCENE_HEADING_RE.match(ln.strip()) for ln in raw_lines if ln.strip())

    scenes: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None

    for ln in raw_lines:
        stripped = ln.strip()
        if stripped and SCENE_HEADING_RE.match(stripped):
            clean_heading = re.sub(r"^#{1,6}\s+|^\.(?=[A-Za-zА-Яа-яЁё])", "", stripped).strip().upper()
            current = {"heading": clean_heading, "lines": []}
            scenes.append(current)
        elif stripped:
            if current is None:
                current = {"heading": "", "lines": []}
                scenes.append(current)
            current["lines"].append(stripped)
        else:
            if current is not None:
                if not has_headings and current["lines"]:
                    current = None
                elif current["lines"] and current["lines"][-1] != "":
                    current["lines"].append("")

    result: list[dict[str, Any]] = []
    for idx, sc in enumerate(scenes, start=1):
        lines = sc["lines"]
        while lines and lines[-1] == "":
            lines.pop()
        heading = sc["heading"] or (f"ВСТУПЛЕНИЕ" if has_headings else f"СЦЕНА {idx}")
        ie_match = INT_EXT_RE.match(heading)
        ie_raw = (ie_match.group(1).upper().replace(".", "") if ie_match else "")
        if "ИНТ/НАТ" in ie_raw or "НАТ/ИНТ" in ie_raw or "INT/EXT" in ie_raw or "EXT/INT" in ie_raw or ie_raw == "I/E":
            setting = "ИНТ/НАТ"
        elif ie_raw in ("ИНТ", "INT"):
            setting = "ИНТ"
        elif ie_raw in ("НАТ", "ЭКСТ", "EXT"):
            setting = "НАТ"
        else:
            setting = "—"

        tod_match = TIME_OF_DAY_RE.search(heading)
        time_of_day = tod_match.group(1).upper() if tod_match else ""

        # Classify dialogue vs action inside scene
        action_words = 0
        dialogue_words = 0
        dialogue_blocks = 0
        characters: list[str] = []
        in_dialogue = False
        for i, line in enumerate(lines):
            if not line:
                in_dialogue = False
                continue
            nxt = next((lines[j] for j in range(i + 1, len(lines)) if lines[j]), None)
            if is_character_cue(line, nxt):
                cname = re.sub(r"\s*\([^)]{1,18}\)\s*$", "", line).strip()
                if cname and cname not in characters:
                    characters.append(cname)
                in_dialogue = True
                dialogue_blocks += 1
            elif line.startswith("(") and line.endswith(")"):
                # Parenthetical adds a tiny beat
                action_words += 1
            elif in_dialogue:
                dialogue_words += count_words(line)
            else:
                action_words += count_words(line)

        # Realistic screen-time estimation:
        # Russian spoken dialogue ~125-135 wpm (~2.15 words/sec)
        # Action lines translate to visual beats (~1.65 words/sec, with scene-opening breathing room)
        # Plus small pacing beats per dialogue turn & scene transition.
        est_sec = (
            4
            + dialogue_words / 2.15
            + action_words / 1.85
            + dialogue_blocks * 0.7
        )
        duration_sec = max(5, int(round(est_sec)))
        body_text = "\n".join(lines).strip()
        result.append(
            {
                "index": idx,
                "heading": heading,
                "setting": setting,
                "time_of_day": time_of_day,
                "characters": characters,
                "dialogue_blocks": dialogue_blocks,
                "dialogue_words": dialogue_words,
                "action_words": action_words,
                "total_words": count_words(body_text or heading),
                "duration_sec": duration_sec,
                "body": body_text,
            }
        )
    return result


def build_director_output(
    clean_script: str,
    agent_breakdown: dict[str, Any] | None = None,
) -> tuple[str, dict[str, Any], list[list[str]], str, int]:
    """Combine deterministic parsed scenes with AI director's notes into a production-ready breakdown."""
    parsed = parse_script_structure(clean_script)
    ai_scenes_raw = (agent_breakdown or {}).get("scenes") or []

    # Map AI breakdown items by scene index (1-based)
    ai_by_index: dict[int, dict[str, Any]] = {}
    for pos, item in enumerate(ai_scenes_raw, start=1):
        if not isinstance(item, dict):
            continue
        idx = item.get("scene_number")
        try:
            idx_int = int(idx) if idx is not None else pos
        except (TypeError, ValueError):
            idx_int = pos
        ai_by_index[idx_int] = item

    elapsed = 0
    scenes_out: list[dict[str, Any]] = []
    cast_stats: dict[str, dict[str, Any]] = {}
    locations: list[str] = []
    all_props: list[str] = []
    cards: list[list[str]] = []
    blocks: list[str] = []

    int_count = nat_count = other_count = 0
    day_count = night_count = 0

    for sc in parsed:
        idx = sc["index"]
        ai = ai_by_index.get(idx) or {}

        # Allow AI duration estimate only within reasonable bounds relative to text length
        base_dur = sc["duration_sec"]
        ai_dur = ai.get("estimated_seconds")
        try:
            ai_dur_int = int(ai_dur) if ai_dur is not None else None
        except (TypeError, ValueError):
            ai_dur_int = None
        if ai_dur_int and int(base_dur * 0.45) <= ai_dur_int <= int(max(base_dur * 2.2, 60)):
            dur = max(4, ai_dur_int)
        else:
            dur = base_dur

        start = elapsed
        end = elapsed + dur
        elapsed = end

        if sc["setting"] == "ИНТ":
            int_count += 1
        elif sc["setting"] == "НАТ":
            nat_count += 1
        else:
            other_count += 1

        tod = (sc["time_of_day"] or "").upper()
        if any(k in tod for k in ("НОЧ", "ВЕЧЕР", "ПОЛНОЧ", "NIGHT", "EVENING", "DUSK")):
            night_count += 1
        elif any(k in tod for k in ("ДЕНЬ", "УТР", "РАССВЕТ", "ЗАКАТ", "DAY", "MORNING", "DAWN")):
            day_count += 1

        loc_clean = re.sub(r"^(?:\d+[.)]\s*)?(?:ИНТ\.?/НАТ\.?|НАТ\.?/ИНТ\.?|INT\.?/EXT\.?|EXT\.?/INT\.?|I/E|ИНТ\.?|НАТ\.?|ЭКСТ\.?|INT\.?|EXT\.?)[\s.:–—-]*", "", sc["heading"], flags=re.IGNORECASE)
        loc_clean = re.split(r"\s*[—–-]\s*", loc_clean, maxsplit=1)[0].strip() or sc["heading"]
        if loc_clean and loc_clean not in locations:
            locations.append(loc_clean)

        chars = list(sc["characters"])
        ai_chars = ai.get("characters")
        if isinstance(ai_chars, list):
            for c in ai_chars:
                if isinstance(c, str) and c.strip() and c.strip().upper() not in [x.upper() for x in chars]:
                    chars.append(c.strip().upper())

        for c in chars:
            st = cast_stats.setdefault(c, {"name": c, "scenes": [], "dialogue_blocks": 0})
            if idx not in st["scenes"]:
                st["scenes"].append(idx)
        for c in sc["characters"]:
            if c in cast_stats:
                cast_stats[c]["dialogue_blocks"] += sc["dialogue_blocks"]

        props = [str(p).strip() for p in (ai.get("props") or []) if str(p).strip()]
        for p in props:
            if p not in all_props:
                all_props.append(p)

        shot = str(ai.get("camera") or "").strip()
        sound = str(ai.get("sound") or "").strip()
        lighting = str(ai.get("lighting") or "").strip()
        beat = str(ai.get("dramatic_beat") or "").strip()
        note = str(ai.get("director_note") or "").strip()

        short_title = sc["heading"] if len(sc["heading"]) <= 17 else sc["heading"][:16] + "…"
        if len(cards) < 3:
            cards.append([format_stamp(start), short_title])

        scene_data = {
            "index": idx,
            "start": format_stamp(start),
            "end": format_stamp(end),
            "duration_sec": dur,
            "heading": sc["heading"],
            "setting": sc["setting"],
            "time_of_day": sc["time_of_day"],
            "location": loc_clean,
            "characters": chars,
            "props": props,
            "camera": shot,
            "sound": sound,
            "lighting": lighting,
            "dramatic_beat": beat,
            "director_note": note,
            "body": sc["body"],
        }
        scenes_out.append(scene_data)

        meta_lines = [
            f"СЦЕНА {idx}  ·  {format_stamp(start)} – {format_stamp(end)} ({dur} сек.)  |  {sc['heading']}"
        ]
        if beat:
            meta_lines.append(f"  Задача сцены: {beat}")
        if chars:
            meta_lines.append(f"  В кадре: {', '.join(chars)}")
        if shot:
            meta_lines.append(f"  Камера: {shot}")
        if lighting:
            meta_lines.append(f"  Свет/атмосфера: {lighting}")
        if sound:
            meta_lines.append(f"  Звук/SFX: {sound}")
        if props:
            meta_lines.append(f"  Реквизит: {', '.join(props)}")
        if note:
            meta_lines.append(f"  Режиссёрская заметка: {note}")
        if sc["body"]:
            meta_lines.append("")
            meta_lines.append(sc["body"])
        blocks.append("\n".join(meta_lines))

    overview_note = str((agent_breakdown or {}).get("production_note") or "").strip()
    cast_list = sorted(cast_stats.values(), key=lambda x: (-len(x["scenes"]), x["name"]))

    header_lines = [
        "РЕЖИССЁРСКАЯ ВЕРСИЯ И ПОСЦЕНОВАЯ РАЗБИВКА",
        f"Хронометраж (ориентир): {format_stamp(elapsed)}  ·  {plural_ru(len(scenes_out), ('сцена', 'сцены', 'сцен'))}",
        f"ИНТ: {int_count} · НАТ: {nat_count}" + (f" · Прочее: {other_count}" if other_count else "")
        + (f"  |  День/утро: {day_count} · Вечер/ночь: {night_count}" if (day_count or night_count) else ""),
        f"Локаций: {len(locations)}" + (f" ({', '.join(locations[:8])}{'…' if len(locations) > 8 else ''})" if locations else ""),
    ]
    if cast_list:
        cast_str = ", ".join(f"{c['name']} ({plural_ru(len(c['scenes']), ('сц.', 'сц.', 'сц.'))})" for c in cast_list[:10])
        header_lines.append(f"Действующие лица: {cast_str}")
    if all_props:
        header_lines.append(f"Ключевой реквизит: {', '.join(all_props[:14])}")
    if overview_note:
        header_lines.append(f"\nПостановочный комментарий:\n{overview_note}")

    separator = "\n\n" + ("─" * 58) + "\n\n"
    director_text = "\n".join(header_lines) + separator + separator.join(blocks)

    breakdown = {
        "total_runtime_sec": elapsed,
        "total_runtime_fmt": format_stamp(elapsed),
        "scene_count": len(scenes_out),
        "int_count": int_count,
        "nat_count": nat_count,
        "day_count": day_count,
        "night_count": night_count,
        "locations": locations,
        "cast": cast_list,
        "props": all_props,
        "production_note": overview_note,
        "scenes": scenes_out,
    }
    summary = f"{plural_ru(len(scenes_out), ('сцена', 'сцены', 'сцен'))} · около {format_stamp(elapsed)}"
    return director_text, breakdown, cards, summary, elapsed


def compute_diff_ops(before: str, after: str) -> list[dict[str, str]]:
    b_lines = (before or "").replace("\r\n", "\n").splitlines()
    a_lines = (after or "").replace("\r\n", "\n").splitlines()
    matcher = difflib.SequenceMatcher(None, b_lines, a_lines)
    ops: list[dict[str, str]] = []
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for ln in b_lines[i1:i2]:
                ops.append({"type": "eq", "text": ln})
        elif tag == "delete":
            for ln in b_lines[i1:i2]:
                ops.append({"type": "del", "text": ln})
        elif tag == "insert":
            for ln in a_lines[j1:j2]:
                ops.append({"type": "add", "text": ln})
        elif tag == "replace":
            for ln in b_lines[i1:i2]:
                ops.append({"type": "del", "text": ln})
            for ln in a_lines[j1:j2]:
                ops.append({"type": "add", "text": ln})
    return ops
