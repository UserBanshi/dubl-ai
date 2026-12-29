from __future__ import annotations

import json
from typing import Any
from urllib.parse import quote

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from backend.config import PRESETS, VERIFIED_MODELS, Settings, build_model_plan
from backend.db import StudioDB
from backend.exporters import export_analysis_md, export_docx, export_fountain, export_txt
from backend.nvidia_client import NvidiaClient
from backend.parsers import compute_diff_ops, count_words, decode_uploaded_file
from backend.pipeline import run_revision_chat, run_screenplay_pipeline

settings = Settings()
db = StudioDB(settings.db_path)
nvidia = NvidiaClient(settings)

app = FastAPI(title="Дубль — сценарная мастерская", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class ProcessRequest(BaseModel):
    model_config = ConfigDict(protected_namespaces=())
    draft: str = Field(..., min_length=1)
    title: str = Field(default="Без названия", max_length=160)
    mode: str = Field(default="doctor", pattern="^(polish|doctor|rewrite|adapt)$")
    preset: str = Field(default="balanced")
    brief: str = Field(default="", max_length=3000)
    genre: str = Field(default="", max_length=120)
    tone: str = Field(default="", max_length=160)
    target_minutes: int | None = Field(default=None, ge=1, le=180)
    double_pass: bool = Field(default=False)
    model_overrides: dict[str, str] = Field(default_factory=dict)
    project_id: str | None = None


class ChatRequest(BaseModel):
    model_config = ConfigDict(protected_namespaces=())
    instruction: str = Field(..., min_length=1, max_length=2500)
    version_id: str | None = None
    preset: str = Field(default="balanced")
    model_overrides: dict[str, str] = Field(default_factory=dict)


class DiffRequest(BaseModel):
    before: str
    after: str


def _sse(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _download_response(data: bytes, media_type: str, filename: str) -> Response:
    encoded = quote(filename)
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": f"attachment; filename=\"script\"; filename*=UTF-8''{encoded}",
        },
    )


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "nvidia_configured": nvidia.is_configured(),
        "base_url": settings.nvidia_base_url,
        "default_preset": "balanced",
        "models_count": len(VERIFIED_MODELS),
    }


@app.get("/api/models")
async def list_models() -> dict[str, Any]:
    catalog = [
        {"id": m.id, "label": m.label, "note": m.note, "tier": m.tier}
        for m in VERIFIED_MODELS
    ]
    presets_out = {
        key: {
            "label": val["label"],
            "description": val["description"],
            "checker": val["checker"][0],  # type: ignore[index]
            "officer": val["officer"][0],  # type: ignore[index]
            "master": val["master"][0],  # type: ignore[index]
            "formatter": val["formatter"][0],  # type: ignore[index]
        }
        for key, val in PRESETS.items()
    }
    return {
        "nvidia_configured": nvidia.is_configured(),
        "models": catalog,
        "presets": presets_out,
    }


@app.post("/api/upload")
async def upload_script(file: UploadFile = File(...)) -> dict[str, Any]:
    raw = await file.read()
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Файл больше 8 МБ.")
    try:
        text = decode_uploaded_file(file.filename or "script.txt", raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "filename": file.filename or "Сценарий",
        "text": text,
        "words": count_words(text),
        "chars": len(text),
    }


@app.post("/api/process/stream")
async def process_stream(req: ProcessRequest) -> StreamingResponse:
    draft = req.draft.strip()
    if not draft:
        raise HTTPException(status_code=400, detail="Черновик пуст.")
    if len(draft) > settings.max_draft_chars:
        raise HTTPException(
            status_code=400,
            detail=f"Текст слишком большой ({len(draft)} симв.). Максимум за один прогон — {settings.max_draft_chars} символов.",
        )

    plan = build_model_plan(req.preset, req.model_overrides)

    async def event_gen():
        created_project_id: str | None = None
        saved_version = False
        try:
            project = db.get_project(req.project_id) if req.project_id else None
            if not project:
                project = db.create_project(
                    title=req.title.strip() or "Без названия",
                    original_draft=draft,
                    mode=req.mode,
                    preset=plan.preset,
                    brief=req.brief.strip(),
                    genre=req.genre.strip(),
                    tone=req.tone.strip(),
                    target_minutes=req.target_minutes,
                )
                created_project_id = project["id"]

            yield _sse("project", {"project_id": project["id"], "title": project["title"]})

            final_data: dict[str, Any] | None = None
            async for ev in run_screenplay_pipeline(
                client=nvidia,
                settings=settings,
                plan=plan,
                draft=draft,
                title=req.title.strip() or "Без названия",
                mode=req.mode,
                brief=req.brief.strip(),
                genre=req.genre.strip(),
                tone=req.tone.strip(),
                target_minutes=req.target_minutes,
                double_pass=req.double_pass,
            ):
                if ev["event"] == "pipeline_result":
                    final_data = ev
                else:
                    yield _sse(ev["event"], ev)

            if not final_data:
                yield _sse("pipeline_error", {"message": "Пайплайн завершился без результата."})
                return

            mode_labels = {
                "polish": "Бережная редактура",
                "doctor": "Сценарная доработка",
                "rewrite": "Режиссёрская пересборка",
                "adapt": "Развитие из идеи",
            }
            version = db.add_version(
                project["id"],
                label=mode_labels.get(req.mode, "Версия"),
                source_text=draft,
                clean_script=final_data["clean_script"],
                director_script=final_data["director_script"],
                analysis=final_data["analysis"],
                checker=final_data["checker"],
                breakdown=final_data["breakdown"],
                cards=final_data["cards"],
                summary=final_data["summary"],
                runtime_sec=final_data["runtime_sec"],
                models=final_data["models"],
            )
            saved_version = True
            yield _sse(
                "complete",
                {
                    "project_id": project["id"],
                    "title": project["title"],
                    "version": version,
                    "diff": compute_diff_ops(draft, version["clean_script"]),
                },
            )
        except Exception as exc:
            if created_project_id and not saved_version:
                try:
                    db.delete_project(created_project_id)
                except Exception:
                    pass
            yield _sse("pipeline_error", {"message": str(exc)})
        finally:
            if created_project_id and not saved_version:
                try:
                    db.delete_project(created_project_id)
                except Exception:
                    pass

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/diff")
async def get_diff(req: DiffRequest) -> dict[str, Any]:
    return {"ops": compute_diff_ops(req.before, req.after)}


@app.get("/api/projects")
async def list_projects() -> dict[str, Any]:
    return {"projects": db.list_projects()}


@app.get("/api/projects/{project_id}")
async def get_project(project_id: str) -> dict[str, Any]:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Проект не найден.")
    return project


@app.delete("/api/projects/{project_id}")
async def delete_project(project_id: str) -> dict[str, Any]:
    deleted = db.delete_project(project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Проект не найден.")
    return {"ok": True}


@app.post("/api/projects/{project_id}/chat")
async def project_chat(project_id: str, req: ChatRequest) -> dict[str, Any]:
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Проект не найден.")
    if not project["versions"]:
        raise HTTPException(status_code=400, detail="Сначала создайте первую версию сценария.")

    base_version = (
        db.get_version(req.version_id) if req.version_id else project["versions"][0]
    ) or project["versions"][0]

    plan = build_model_plan(req.preset or project["preset"], req.model_overrides)
    db.add_message(project_id, role="user", content=req.instruction.strip())

    try:
        res = await run_revision_chat(
            client=nvidia,
            plan=plan,
            current_script=base_version["clean_script"],
            director_brief=project.get("brief", ""),
            instruction=req.instruction.strip(),
            history=project.get("messages", []),
            title=project.get("title", "Без названия"),
            mode=project.get("mode", "doctor"),
            genre=project.get("genre", ""),
            tone=project.get("tone", ""),
            target_minutes=project.get("target_minutes"),
            checker_data=base_version.get("checker") or {},
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ошибка модели NVIDIA: {exc}") from exc

    new_version = None
    diff_ops = None
    if res.get("should_update"):
        agents_meta = {
            "master": res["used_model"],
            "formatter": res.get("formatter_model", "local-timecoder"),
        }
        if res.get("officer_model"):
            agents_meta["officer"] = res["officer_model"]
        models_meta = {
            "agents": agents_meta,
            "total_tokens": res.get("total_tokens", (res.get("usage") or {}).get("total_tokens") or 0),
            "elapsed_sec": res.get("elapsed_sec", 0),
        }
        updated_analysis = res.get("analysis")
        if not updated_analysis:
            updated_analysis = dict(base_version["analysis"])
            updated_analysis["stale"] = True
        new_version = db.add_version(
            project_id,
            label=res["change_label"],
            source_text=base_version["clean_script"],
            clean_script=res["clean_script"],
            director_script=res["director_script"],
            analysis=updated_analysis,
            checker=base_version["checker"],
            breakdown=res["breakdown"],
            cards=res["cards"],
            summary=res["summary"],
            runtime_sec=res["runtime_sec"],
            models=models_meta,
        )
        diff_ops = compute_diff_ops(base_version["clean_script"], new_version["clean_script"])

    assistant_msg = db.add_message(
        project_id,
        role="assistant",
        content=res["reply"],
        agent=res["agent"],
        applied_version_id=new_version["id"] if new_version else None,
    )
    return {
        "message": assistant_msg,
        "updated": bool(new_version),
        "version": new_version,
        "diff": diff_ops,
        "used_model": res["used_model"],
    }


@app.get("/api/versions/{version_id}/export")
async def export_version(
    version_id: str,
    kind: str = Query(default="clean", pattern="^(clean|director|analysis)$"),
    fmt: str = Query(default="txt", pattern="^(txt|docx|fountain|md)$"),
) -> Response:
    version = db.get_version(version_id)
    if not version:
        raise HTTPException(status_code=404, detail="Версия не найдена.")
    project = db.get_project(version["project_id"])
    title = (project or {}).get("title") or "Сценарий"

    if kind == "analysis":
        data, mt, fname = export_analysis_md(title, version["checker"], version["analysis"])
        return _download_response(data, mt, fname)

    if kind == "clean":
        if fmt == "fountain":
            data, mt, fname = export_fountain(version["clean_script"], title)
        elif fmt == "docx":
            data, mt, fname = export_docx(version["clean_script"], title, " — чистовой", screenplay_layout=True)
        else:
            data, mt, fname = export_txt(version["clean_script"], title, " — чистовой")
        return _download_response(data, mt, fname)

    # director
    if fmt == "docx":
        data, mt, fname = export_docx(version["director_script"], title, " — режиссёрский", screenplay_layout=False)
    else:
        data, mt, fname = export_txt(version["director_script"], title, " — режиссёрский")
    return _download_response(data, mt, fname)


app.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static")


@app.get("/")
async def index() -> FileResponse:
    return FileResponse(settings.static_dir / "index.html")
