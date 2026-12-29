<p align="center">
  <strong>🇷🇺 Русский</strong> &nbsp;|&nbsp; <a href="README.en.md"><strong>🇬🇧 English</strong></a>
</p>

<p align="center">
  <a href="#-демонстрация">
    <img src="assets/dubl-cover-ru.png" alt="Дубль — ИИ сценарная мастерская" width="100%" />
  </a>
</p>

<h1 align="center">Дубль<span style="color:#ae432f">.</span></h1>

<p align="center">
  <strong>Локальная ИИ-мастерская для работы со сценариями: от черновика до режиссёрской разбивки</strong><br/>
  4 специализированных агента на NVIDIA NIM · Живой стриминг прогресса · Русский и английский интерфейс · Экспорт DOCX / Fountain / TXT / MD
</p>

<p align="center">
  <a href="#-демонстрация">
    <img src="https://img.shields.io/badge/▶_Смотреть_демо-dubl--demo--ru.mp4-AE432F?style=for-the-badge" alt="Смотреть демо" />
  </a>
  &nbsp;
  <a href="https://github.com/UserBanshi/dubl-ai/raw/main/assets/dubl-demo-en.mp4">
    <img src="https://img.shields.io/badge/🇬🇧_English_Video-dubl--demo--en.mp4-376047?style=for-the-badge" alt="English demo video" />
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
  <a href="#-демонстрация">Демо</a> ·
  <a href="#-как-работает-пайплайн">Пайплайн</a> ·
  <a href="#-режимы-и-контроль-качества">Режимы</a> ·
  <a href="#-модели-nvidia-nim">Модели</a> ·
  <a href="#-интерфейс-и-экспорт">Интерфейс и экспорт</a> ·
  <a href="#-быстрый-старт">Запуск</a> ·
  <a href="#-структура-репозитория">Структура</a>
</p>

---

> [!NOTE]
> **Открытый исходный код** — локальный бэкенд (`FastAPI` + `SSE`), фронтенд на чистом `HTML / CSS / JS` с переключением **RU / EN**, анимация пайплайна и SQLite-хранилище проектов. API-ключ NVIDIA хранится только локально в `.env` (см. `.env.example`) и никогда не попадает в браузер или репозиторий.

---

## 🎬 Демонстрация

<p align="center">
  <img src="assets/dubl-preview-ru.gif" alt="Анимация работы 4 агентов мастерской Дубль" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/UserBanshi/dubl-ai/raw/main/assets/dubl-demo-ru.mp4">
    <img src="https://img.shields.io/badge/Скачать_видео_RU-1440×660_MP4-292A24?style=for-the-badge" alt="Скачать MP4 RU" />
  </a>
  &nbsp;
  <a href="https://github.com/UserBanshi/dubl-ai/raw/main/assets/dubl-demo-en.mp4">
    <img src="https://img.shields.io/badge/Download_Video_EN-1440×660_MP4-665F52?style=for-the-badge" alt="Скачать MP4 EN" />
  </a>
  &nbsp;
  <a href="demo/Dubl.html">
    <img src="https://img.shields.io/badge/Интерактивное_демо-demo%2FDubl.html-AE432F?style=for-the-badge" alt="Интерактивное HTML-демо" />
  </a>
</p>

> Ролики `dubl-demo-ru.mp4` и `dubl-demo-en.mp4` извлечены покадрово из автономной Remotion-анимации [`demo/Dubl.html`](demo/Dubl.html) (1440×660, H.264, `yuv420p`, `faststart`). Вы также можете открыть `demo/Dubl.html` напрямую в браузере, чтобы полистать скраббером, потянуть лист и переключить язык **RU / EN**.

---

## ⚙️ Как работает пайплайн

Черновик проходит через **4 специализированных ИИ-агента** с живым потоковым обновлением этапов (`SSE`) прямо в анимированном окне мастерской:

| Этап | Агент | Задача |
| :---: | :--- | :--- |
| **1** | **Проверяющий** | Распознаёт формат (`screenplay`, `fountain`, проза, синопсис), персонажей, локации, время суток и технические замечания. |
| **2** | **Офицер** | Скрипт-доктор: формирует логлайн, честные оценки по 5 критериям (`Структура`, `Конфликт`, `Диалоги`, `Визуал`, `Темп`), список проблем по сценам и конкретный план правок. |
| **3** | **Мастер** | Пишет чистовой киносценарий в выбранном режиме с соблюдением стандарта оформления (`ИНТ./НАТ.`, реплики, действие в настоящем времени) и контролем объёма. |
| **3б** | **Приёмка Офицера** *(опционально)* | Второй проход: проверяет чистовую версию на воду, клише и перераздувание, при необходимости отправляет Мастеру на точечную доводку и считает оценку `было → стало`. |
| **4** | **Форматировщик** | Собирает режиссёрскую разбивку: реалистичные таймкоды, камера, свет/атмосфера, звук/SFX, реквизит, актёрский состав и производственную сводку. |

---

## ✍️ Режимы и контроль качества

- **4 режима работы:**
  - `Вычитать` (`polish`) — бережная редактура: сохраняет сюжет, порядок сцен и авторский голос, держит объём **0.82–1.18×** от черновика.
  - `Доработать` (`doctor`) — применяет план Офицера, усиливает подтекст и визуальную драматургию, контролирует объём (**0.90–1.65×**).
  - `Переписать` (`rewrite`) — смелая режиссёрская пересборка наброска или прозы в съёмочный сценарий.
  - `Из идеи` (`adapt`) — разворачивает короткий логлайн или синопсис в законченный эпизод из нескольких сцен.
- **Защита от обрыва генерации:** потолок `max_tokens` поднят до `12000` (с откатом на `8192`, если модель ограничивает максимум); проверка `finish_reason == "length"` не даёт сохранить обрезанный текст как готовый.
- **Автозачистка случайных иероглифов:** если модель вставляет посторонние CJK-символы в русский текст (и их не было в черновике), они восстанавливаются по смыслу на русский автоматически.
- **Чистая база проектов:** проекты, завершившиеся ошибкой или обрывом до сохранения версии, удаляются автоматически.

---

## 🤖 Модели NVIDIA NIM

Все пресеты используют цепочки fallback и режим `enable_thinking: false` для быстрого старта (~0.7–1.1 с):

| Модель | Роль по умолчанию | Особенность |
| :--- | :--- | :--- |
| `nvidia/nemotron-3.5-super-vl-120b-a12b` | **Офицер**, **Форматировщик** *(+ Мастер в «Максимум глубины»)* | Флагман: глубокий разбор, честная критика и точная разбивка |
| `qwen/qwen4-35b-a3b` | **Мастер** | Живой русский язык, естественные диалоги и подтекст |
| `nvidia/nemotron-3.5-lightning-30b-a3b` | **Проверяющий** | Быстрый JSON и проверка формата |
| `thinkingmachines/inkling-2-mini` | Резерв | Компактная запасная модель |
| `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Резерв | Рассуждающая запасная модель |

Доступны 3 пресета (`Баланс`, `Максимум глубины`, `Быстрый черновик`) и **ручной выбор модели для каждого агента**.

---

## 🖥 Интерфейс и экспорт

<p align="center">
  <img src="assets/dubl-ui-editor.png" alt="Интерфейс редактора Дубль" width="100%" />
</p>

- **Загрузка:** перетаскивание или кнопка — `.txt`, `.md`, `.fountain`, `.docx` (включая смешанный текст с таблицами и дедупликацией объединённых ячеек, автоопределение кодировок UTF-8 / UTF-16 / Windows-1251).
- **4 вкладки результата:** `Чистовой сценарий`, `Режиссёрская версия` (карточки сцен + текст), `Разбор Офицера` (включая честный статус 2-го прохода и переоценку после чата) и `Сравнение` (построчный diff).
- **Комната сценариста:** чат для точечных правок — каждая правка сохраняется новой версией (`v2`, `v3`, …), а Офицер параллельно с Форматировщиком **заново оценивает** обновлённый сценарий.
- **Локальное хранилище:** все проекты, версии и переписка сохраняются в `SQLite` (`data/dubl.db`).

### Форматы экспорта

| Версия | Формат | Особенности |
| :--- | :--- | :--- |
| Чистовой сценарий | `.txt` / `.fountain` / `.docx` | `DOCX` с классической раскладкой `Courier New` и отступами под реплики |
| Режиссёрская версия | `.txt` / `.docx` | Хронометраж, ИНТ/НАТ, локации, актёры, камера, свет, звук, реквизит |
| Разбор Офицера | `.md` | Логлайн, таблица оценок, план правок, статус 2-го прохода, технические замечания |

---

## 🚀 Быстрый старт

```bash
git clone https://github.com/UserBanshi/dubl-ai.git
cd dubl-ai
pip install -r requirements.txt
copy .env.example .env   # Linux/macOS: cp .env.example .env
```

Укажите ваш ключ в `.env`:

```env
NVIDIA_API_KEY=nvapi-your-key-here
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
HOST=127.0.0.1
PORT=8787
DB_PATH=data/dubl.db
```

Запуск (Windows — двойной клик по `start_dubl.bat`, он автоматически читает `HOST` и `PORT` из `.env`):

```bash
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8787
```

Откройте **http://127.0.0.1:8787**.

---

## 📁 Структура репозитория

```text
├── backend/
│   ├── main.py              # FastAPI + SSE стриминг, загрузка, чат, экспорт
│   ├── pipeline.py          # Оркестрация 4 агентов, 2-й проход, CJK-защита, переоценка после чата
│   ├── prompts.py           # Промпты агентов и контроль объёма
│   ├── nvidia_client.py     # Клиент NVIDIA NIM (fallback, finish_reason, лимиты токенов)
│   ├── parsers.py           # Парсинг сценариев, DOCX с таблицами, таймкоды, diff
│   ├── exporters.py         # Экспорт TXT / DOCX / Fountain / Markdown
│   ├── db.py                # SQLite хранилище проектов, версий и чата
│   └── config.py            # Каталог проверенных моделей и пресеты
├── static/
│   ├── index.html           # Двуязычный (RU / EN) интерфейс мастерской
│   ├── styles.css           # Тёплая редакционная тема (Georgia + Consolas)
│   ├── app.js               # Клиентская логика, SSE, вкладки, diff, чат, история
│   ├── dubl-motion.js       # Встроенная Remotion-анимация работы команды
│   └── animation.js         # Лёгкая резервная canvas-анимация
├── assets/
│   ├── dubl-cover-ru.png    # Обложка README (RU)
│   ├── dubl-cover-en.png    # Обложка README (EN)
│   ├── dubl-ui-editor.png   # Скриншот интерфейса
│   ├── dubl-preview-ru.gif  # Автопревью анимации (RU)
│   ├── dubl-preview-en.gif  # Автопревью анимации (EN)
│   ├── dubl-demo-ru.mp4     # Видео анимации 1440×660 (RU)
│   └── dubl-demo-en.mp4     # Видео анимации 1440×660 (EN)
├── demo/
│   └── Dubl.html            # Автономная интерактивная Remotion-анимация (RU / EN)
├── .env.example             # Шаблон переменных окружения
├── requirements.txt
├── start_dubl.bat           # Запуск на Windows (подхватывает HOST и PORT из .env)
├── LICENSE                  # MIT
├── README.md
└── README.en.md
```

---

<p align="center">
  <sub>Дубль. · Made by <a href="https://github.com/UserBanshi">UserBanshi</a> · Inspired by <a href="https://github.com/UserBanshi/cinescore-ai">cinescore-ai</a></sub>
</p>
