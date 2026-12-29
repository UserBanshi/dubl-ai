from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class StudioDB:
    def __init__(self, db_path: str | Path) -> None:
        self.path = Path(db_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    original_draft TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    preset TEXT NOT NULL,
                    brief TEXT NOT NULL DEFAULT '',
                    genre TEXT NOT NULL DEFAULT '',
                    tone TEXT NOT NULL DEFAULT '',
                    target_minutes INTEGER,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS versions (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    version_num INTEGER NOT NULL,
                    label TEXT NOT NULL,
                    source_text TEXT NOT NULL,
                    clean_script TEXT NOT NULL,
                    director_script TEXT NOT NULL,
                    analysis_json TEXT NOT NULL,
                    checker_json TEXT NOT NULL,
                    breakdown_json TEXT NOT NULL,
                    cards_json TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    runtime_sec INTEGER NOT NULL DEFAULT 0,
                    models_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    project_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    agent TEXT,
                    applied_version_id TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_versions_project ON versions(project_id, version_num DESC);
                CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id, created_at ASC);
                """
            )

    def create_project(
        self,
        *,
        title: str,
        original_draft: str,
        mode: str,
        preset: str,
        brief: str = "",
        genre: str = "",
        tone: str = "",
        target_minutes: int | None = None,
    ) -> dict[str, Any]:
        pid = uuid.uuid4().hex[:12]
        now = _now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO projects
                (id, title, original_draft, mode, preset, brief, genre, tone, target_minutes, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (pid, title or "Без названия", original_draft, mode, preset, brief, genre, tone, target_minutes, now, now),
            )
        return self.get_project(pid)  # type: ignore[return-value]

    def add_version(
        self,
        project_id: str,
        *,
        label: str,
        source_text: str,
        clean_script: str,
        director_script: str,
        analysis: dict[str, Any],
        checker: dict[str, Any],
        breakdown: dict[str, Any],
        cards: list[list[str]],
        summary: str,
        runtime_sec: int,
        models: dict[str, Any],
    ) -> dict[str, Any]:
        vid = uuid.uuid4().hex[:12]
        now = _now_iso()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT COALESCE(MAX(version_num), 0) AS mx FROM versions WHERE project_id = ?",
                (project_id,),
            ).fetchone()
            vnum = int(row["mx"]) + 1
            conn.execute(
                """
                INSERT INTO versions
                (id, project_id, version_num, label, source_text, clean_script, director_script,
                 analysis_json, checker_json, breakdown_json, cards_json, summary, runtime_sec, models_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    vid,
                    project_id,
                    vnum,
                    label,
                    source_text,
                    clean_script,
                    director_script,
                    json.dumps(analysis, ensure_ascii=False),
                    json.dumps(checker, ensure_ascii=False),
                    json.dumps(breakdown, ensure_ascii=False),
                    json.dumps(cards, ensure_ascii=False),
                    summary,
                    runtime_sec,
                    json.dumps(models, ensure_ascii=False),
                    now,
                ),
            )
            conn.execute(
                "UPDATE projects SET updated_at = ? WHERE id = ?",
                (now, project_id),
            )
        return self.get_version(vid)  # type: ignore[return-value]

    def add_message(
        self,
        project_id: str,
        *,
        role: str,
        content: str,
        agent: str | None = None,
        applied_version_id: str | None = None,
    ) -> dict[str, Any]:
        mid = uuid.uuid4().hex[:12]
        now = _now_iso()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO messages (id, project_id, role, content, agent, applied_version_id, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (mid, project_id, role, content, agent, applied_version_id, now),
            )
            conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, project_id))
        return {
            "id": mid,
            "project_id": project_id,
            "role": role,
            "content": content,
            "agent": agent,
            "applied_version_id": applied_version_id,
            "created_at": now,
        }

    def list_projects(self, limit: int = 40) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT p.id, p.title, p.mode, p.preset, p.genre, p.tone, p.created_at, p.updated_at,
                       (SELECT COUNT(*) FROM versions v WHERE v.project_id = p.id) AS version_count,
                       (SELECT v.summary FROM versions v WHERE v.project_id = p.id ORDER BY v.version_num DESC LIMIT 1) AS latest_summary,
                       (SELECT v.runtime_sec FROM versions v WHERE v.project_id = p.id ORDER BY v.version_num DESC LIMIT 1) AS latest_runtime
                FROM projects p
                WHERE EXISTS (SELECT 1 FROM versions v WHERE v.project_id = p.id)
                ORDER BY p.updated_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]

    def get_project(self, project_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            p = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
            if not p:
                return None
            versions = conn.execute(
                "SELECT * FROM versions WHERE project_id = ? ORDER BY version_num DESC",
                (project_id,),
            ).fetchall()
            messages = conn.execute(
                "SELECT * FROM messages WHERE project_id = ? ORDER BY created_at ASC",
                (project_id,),
            ).fetchall()
        data = dict(p)
        data["versions"] = [self._decode_version(r) for r in versions]
        data["messages"] = [dict(r) for r in messages]
        return data

    def get_version(self, version_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM versions WHERE id = ?", (version_id,)).fetchone()
        return self._decode_version(row) if row else None

    def delete_project(self, project_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        return cur.rowcount > 0

    @staticmethod
    def _decode_version(row: sqlite3.Row) -> dict[str, Any]:
        d = dict(row)
        d["analysis"] = json.loads(d.pop("analysis_json"))
        d["checker"] = json.loads(d.pop("checker_json"))
        d["breakdown"] = json.loads(d.pop("breakdown_json"))
        d["cards"] = json.loads(d.pop("cards_json"))
        d["models"] = json.loads(d.pop("models_json"))
        return d
