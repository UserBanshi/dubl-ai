from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


@dataclass(frozen=True)
class ModelInfo:
    id: str
    label: str
    note: str
    tier: str


# Models verified live on this NVIDIA NIM account
VERIFIED_MODELS: list[ModelInfo] = [
    ModelInfo(
        id="nvidia/nemotron-3.5-super-vl-120b-a12b",
        label="Nemotron 3.5 Super 120B",
        note="Флагман: лучшая драматургия, разбор и режиссёрский взгляд (~0.7с старт)",
        tier="flagship",
    ),
    ModelInfo(
        id="qwen/qwen4-35b-a3b",
        label="Qwen 4 35B A3B",
        note="Сильнейший живой русский язык, диалоги и подтекст (~0.7с старт)",
        tier="creative",
    ),
    ModelInfo(
        id="nvidia/nemotron-3.5-lightning-30b-a3b",
        label="Nemotron 3.5 Lightning 30B",
        note="Молниеносная проверка формата, структуры и JSON (~1.1с старт)",
        tier="fast",
    ),
    ModelInfo(
        id="thinkingmachines/inkling-2-mini",
        label="Inkling 2 Mini",
        note="Резервная компактная модель для анализа (~3.2с старт)",
        tier="fallback",
    ),
    ModelInfo(
        id="nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
        label="Nemotron 3 Nano Omni 30B",
        note="Резервная рассуждающая модель (~4.2с старт)",
        tier="reasoning",
    ),
]

PRESETS: dict[str, dict[str, object]] = {
    "balanced": {
        "label": "Баланс (рекомендуем)",
        "description": "Nemotron 120B разбирает и форматирует, Qwen 4 пишет живые диалоги, Lightning проверяет формат.",
        "checker": ["nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "qwen/qwen4-35b-a3b"],
        "officer": ["nvidia/nemotron-3.5-super-vl-120b-a12b", "qwen/qwen4-35b-a3b", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning"],
        "master": ["qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b"],
        "formatter": ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b"],
    },
    "quality": {
        "label": "Максимум глубины",
        "description": "Флагман Nemotron 3.5 Super 120B ведёт Офицера, Мастера и Форматировщика.",
        "checker": ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3.5-lightning-30b-a3b"],
        "officer": ["nvidia/nemotron-3.5-super-vl-120b-a12b", "qwen/qwen4-35b-a3b"],
        "master": ["nvidia/nemotron-3.5-super-vl-120b-a12b", "qwen/qwen4-35b-a3b"],
        "formatter": ["nvidia/nemotron-3.5-super-vl-120b-a12b", "qwen/qwen4-35b-a3b"],
    },
    "fast": {
        "label": "Быстрый черновик",
        "description": "Максимальная скорость на Lightning 30B и Qwen 4 — удобно для быстрых прогонов.",
        "checker": ["nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b"],
        "officer": ["nvidia/nemotron-3.5-lightning-30b-a3b", "qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b"],
        "master": ["qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b"],
        "formatter": ["nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3.5-super-vl-120b-a12b"],
    },
}


@dataclass
class AgentModelPlan:
    preset: str
    checker: list[str]
    officer: list[str]
    master: list[str]
    formatter: list[str]


def build_model_plan(preset: str = "balanced", overrides: dict[str, str] | None = None) -> AgentModelPlan:
    p = PRESETS.get(preset) or PRESETS["balanced"]
    ov = overrides or {}

    def _chain(role: str) -> list[str]:
        base = list(p[role])  # type: ignore[arg-type]
        chosen = (ov.get(role) or "").strip()
        if chosen:
            return [chosen] + [m for m in base if m != chosen]
        return base

    return AgentModelPlan(
        preset=preset if preset in PRESETS else "balanced",
        checker=_chain("checker"),
        officer=_chain("officer"),
        master=_chain("master"),
        formatter=_chain("formatter"),
    )


@dataclass
class Settings:
    nvidia_api_key: str = field(default_factory=lambda: os.getenv("NVIDIA_API_KEY", "").strip())
    nvidia_base_url: str = field(
        default_factory=lambda: os.getenv("NVIDIA_BASE_URL", "https://integrate.api.nvidia.com/v1").strip()
    )
    host: str = field(default_factory=lambda: os.getenv("HOST", "127.0.0.1").strip())
    port: int = field(default_factory=lambda: int(os.getenv("PORT", "8787")))
    db_path: Path = field(default_factory=lambda: (BASE_DIR / os.getenv("DB_PATH", "data/dubl.db")).resolve())
    static_dir: Path = field(default_factory=lambda: (BASE_DIR / "static").resolve())
    max_upload_bytes: int = 8 * 1024 * 1024
    max_draft_chars: int = 45_000
