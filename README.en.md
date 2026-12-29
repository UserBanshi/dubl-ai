<p align="center">
  <a href="README.md"><strong>🇷🇺 Русский</strong></a> &nbsp;|&nbsp; <strong>🇬🇧 English</strong>
</p>

<p align="center">
  <a href="#-demo">
    <img src="assets/dubl-cover-en.png" alt="Dubl — AI Screenwriting Studio" width="100%" />
  </a>
</p>

<h1 align="center">Dubl<span style="color:#ae432f">.</span></h1>

<p align="center">
  <strong>A local AI screenwriting studio: from rough draft to shoot-ready script and director's breakdown</strong><br/>
  4 specialized agents on NVIDIA NIM · Live SSE progress · Bilingual RU / EN UI · Export DOCX / Fountain / TXT / MD
</p>

<p align="center">
  <a href="#-demo">
    <img src="https://img.shields.io/badge/▶_Watch_Demo-dubl--demo--en.mp4-AE432F?style=for-the-badge" alt="Watch Demo" />
  </a>
  &nbsp;
  <a href="https://github.com/UserBanshi/dubl-ai/raw/main/assets/dubl-demo-ru.mp4">
    <img src="https://img.shields.io/badge/🇷🇺_Russian_Video-dubl--demo--ru.mp4-376047?style=for-the-badge" alt="Russian demo video" />
  </a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Backend-FastAPI_%2B_SSE-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/LLM-NVIDIA_NIM-76B900?style=flat-square&logo=nvidia&logoColor=white" alt="NVIDIA NIM" />
  <img src="https://img.shields.io/badge/Storage-SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Animation-Remotion-0B84F3?style=flat-square" alt="Remotion" />
  <img src="https://img.shields.io/badge/Export-DOCX_%7C_Fountain_%7C_TXT_%7C_MD-AE432F?style=flat-square" alt="Export formats" />
  <img src="https://img.shields.io/badge/License-MIT-665F52?style=flat-square" alt="MIT License" />
</p>

<p align="center">
  <a href="#-demo">Demo</a> ·
  <a href="#-pipeline">Pipeline</a> ·
  <a href="#-modes--quality-guards">Modes</a> ·
  <a href="#-nvidia-nim-models">Models</a> ·
  <a href="#-interface--export">UI &amp; Export</a> ·
  <a href="#-quick-start">Quick Start</a> ·
  <a href="#-repository-structure">Structure</a>
</p>

---

> [!NOTE]
> **Open source** — local `FastAPI` + `SSE` backend, clean bilingual (`RU / EN`) `HTML / CSS / JS` frontend, animated workflow walkthrough, and local `SQLite` versioning. Your NVIDIA API key stays strictly server-side in `.env` (see `.env.example`) and is never exposed to the browser.

---

## 🎬 Demo

<p align="center">
  <img src="assets/dubl-preview-en.gif" alt="Animated walkthrough of Dubl's 4-agent screenwriting pipeline" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/UserBanshi/dubl-ai/raw/main/assets/dubl-demo-en.mp4">
    <img src="https://img.shields.io/badge/Download_Video_EN-1440×660_MP4-292A24?style=for-the-badge" alt="Download MP4 EN" />
  </a>
  &nbsp;
  <a href="https://github.com/UserBanshi/dubl-ai/raw/main/assets/dubl-demo-ru.mp4">
    <img src="https://img.shields.io/badge/Скачать_видео_RU-1440×660_MP4-665F52?style=for-the-badge" alt="Download MP4 RU" />
  </a>
  &nbsp;
  <a href="demo/Dubl.html">
    <img src="https://img.shields.io/badge/Interactive_Demo-demo%2FDubl.html-AE432F?style=for-the-badge" alt="Interactive HTML demo" />
  </a>
</p>

> Both `dubl-demo-en.mp4` and `dubl-demo-ru.mp4` were extracted frame-by-frame from the standalone Remotion walkthrough [`demo/Dubl.html`](demo/Dubl.html) (1440×660, H.264, `yuv420p`, `faststart`). Open `demo/Dubl.html` in any browser to scrub frames, drag the script card, and toggle **RU / EN**.

---

## ⚙️ Pipeline

Every draft moves through **4 specialized AI agents** with live `SSE` progress streamed straight to the animated studio dialog:

| Step | Agent | Role |
| :---: | :--- | :--- |
| **1** | **Inspector** (`Проверяющий`) | Detects format (`screenplay`, `fountain`, prose, synopsis), characters, locations, times of day, and formatting issues. |
| **2** | **Story Officer** (`Офицер`) | Script doctor: logline, honest 5-dimension scores (`Structure`, `Conflict`, `Dialogue`, `Visuals`, `Pacing`), scene-linked issues, and a concrete rewrite plan. |
| **3** | **Master Writer** (`Мастер`) | Produces a clean, shoot-ready screenplay in your chosen mode with standard sluglines, present-tense action, subtext-rich dialogue, and strict length control. |
| **3b** | **Officer Review** *(optional 2nd pass)* | Audits the revised script against the plan, flags fluff or clichés, optionally triggers a targeted polish pass, and tracks `before → after` scores. |
| **4** | **Formatter** (`Форматировщик`) | Builds a director's breakdown with realistic timecodes, camera blocking, lighting, sound/SFX, props, cast list, and production summary. |

---

## ✍️ Modes & Quality Guards

- **4 editing modes:** `Proofread` (0.82–1.18× length), `Revise` (0.90–1.65× length), `Rewrite` (bolder structural rework), and `Start from an idea` (expands a synopsis into full scenes).
- **Truncation protection:** `max_tokens` raised to `12000` (with graceful `8192` fallback) and strict `finish_reason == "length"` checks so cut-off drafts are never saved as complete.
- **Stray CJK sanitizer:** automatically repairs stray non-target characters in Russian outputs by meaning instead of leaving broken fragments.
- **No orphan projects:** failed or aborted runs clean up newly created empty projects automatically, and `list_projects()` hides versionless entries.

---

## 🤖 NVIDIA NIM Models

Presets combine fast model chains with `enable_thinking: false` (~0.7–1.1 s start latency):

| Model | Default Role | Strength |
| :--- | :--- | :--- |
| `nvidia/nemotron-3.5-super-vl-120b-a12b` | **Officer**, **Formatter** *(+ Master in Max Depth)* | Deep dramaturgy, honest critique, structured breakdowns |
| `qwen/qwen4-35b-a3b` | **Master** | Natural dialogue, vivid imagery, strong Russian & English prose |
| `nvidia/nemotron-3.5-lightning-30b-a3b` | **Inspector** | Ultra-fast format inspection & JSON |
| `thinkingmachines/inkling-2-mini` | Fallback | Compact backup model |
| `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Fallback | Reasoning backup model |

---

## 🖥 Interface & Export

<p align="center">
  <img src="assets/dubl-ui-editor.png" alt="Dubl editor interface" width="100%" />
</p>

- **Input:** Drag-and-drop or upload `.txt`, `.md`, `.fountain`, `.docx` (interleaved paragraphs & tables in true document order with merged-cell deduplication, UTF-8 / UTF-16 / Windows-1251 detection).
- **4 result tabs:** Clean Screenplay, Director's Breakdown (scene cards / raw text), Officer's Report (including honest 2nd-pass status & post-chat re-evaluation notices), and line-by-line Diff.
- **Writer's Room chat:** request targeted edits — every update creates a new version (`v2`, `v3`, …) and re-runs both **Formatter** and **Officer** in parallel.
- **Exports:** Clean (`.txt`, `.fountain`, Courier New `.docx`), Director's Breakdown (`.txt`, `.docx`), and full Officer's Report (`.md`, including criteria table, rewrite plan, and 2nd-pass results).

---

## 🚀 Quick Start

```bash
git clone https://github.com/UserBanshi/dubl-ai.git
cd dubl-ai
pip install -r requirements.txt
cp .env.example .env     # Windows: copy .env.example .env
```

Add your NVIDIA key in `.env`:

```env
NVIDIA_API_KEY=nvapi-your-key-here
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
HOST=127.0.0.1
PORT=8787
DB_PATH=data/dubl.db
```

Launch (on Windows you can double-click `start_dubl.bat` — it reads `HOST` and `PORT` dynamically from `.env`):

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8787
```

Open **http://127.0.0.1:8787**.

---

## 📁 Repository Structure

```text
├── backend/
│   ├── main.py              # FastAPI + SSE streaming, upload, chat, export
│   ├── pipeline.py          # 4-agent orchestration, 2nd pass, CJK repair, chat re-review
│   ├── prompts.py           # Agent prompts & length-budget rules
│   ├── nvidia_client.py     # NVIDIA NIM client (fallback, finish_reason, token ceiling)
│   ├── parsers.py           # Screenplay parser, DOCX body+table reader, timecodes, diff
│   ├── exporters.py         # TXT / DOCX / Fountain / Markdown exporters
│   ├── db.py                # SQLite persistence for projects, versions, chat
│   └── config.py            # Verified model catalog & presets
├── static/
│   ├── index.html           # Bilingual RU / EN studio UI
│   ├── styles.css           # Warm editorial theme (Georgia + Consolas)
│   ├── app.js               # Client state, SSE sync, tabs, diff, chat, history
│   ├── dubl-motion.js       # Embedded Remotion walkthrough animation
│   └── animation.js         # Lightweight fallback canvas animation
├── assets/
│   ├── dubl-cover-ru.png    # README cover banner (RU)
│   ├── dubl-cover-en.png    # README cover banner (EN)
│   ├── dubl-ui-editor.png   # Editor screenshot
│   ├── dubl-preview-ru.gif  # Autoplaying README preview (RU)
│   ├── dubl-preview-en.gif  # Autoplaying README preview (EN)
│   ├── dubl-demo-ru.mp4     # Full walkthrough video 1440×660 (RU)
│   └── dubl-demo-en.mp4     # Full walkthrough video 1440×660 (EN)
├── demo/
│   └── Dubl.html            # Standalone interactive Remotion walkthrough (RU / EN)
├── .env.example
├── requirements.txt
├── start_dubl.bat           # Windows launcher (reads HOST/PORT from .env)
├── LICENSE                  # MIT
├── README.md
└── README.en.md
```

---

<p align="center">
  <sub>Dubl. · Made by <a href="https://github.com/UserBanshi">UserBanshi</a> · Inspired by <a href="https://github.com/UserBanshi/cinescore-ai">cinescore-ai</a></sub>
</p>
