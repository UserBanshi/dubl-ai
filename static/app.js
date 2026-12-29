(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const storageKey = "dubl.script-draft.v2";

  let english = false;
  try { english = localStorage.getItem("dubl.language") === "en"; } catch {}
  const requested = new URLSearchParams(location.search).get("lang");
  if (requested === "ru" || requested === "en") english = requested === "en";
  const tr = (ru, en) => english ? en : ru;

  // Bind only initial UI labels, never draft text or generated content.
  const bindings = [];
  for (const attr of ["", "title", "placeholder", "aria-label", "data-prompt", "content"]) {
    const key = attr ? "data-en-" + attr : "data-en";
    for (const el of document.querySelectorAll("[" + key + "]")) {
      const ru = attr ? el.getAttribute(attr) : el.textContent;
      const en = el.getAttribute(key);
      bindings.push(() => {
        if (attr) el.setAttribute(attr, tr(ru, en));
        else el.textContent = tr(ru, en);
      });
    }
  }
  function translatePage() {
    document.documentElement.lang = tr("ru", "en");
    bindings.forEach(apply => apply());
    document.querySelectorAll("[data-lang]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.lang === document.documentElement.lang));
    });
  }
  translatePage();

  const englishSample = [
    "INT. EDITING ROOM — EVENING",
    "A green lamp glows. Lida freezes the film on an empty platform. The projector hums.",
    "LIDA\nHear that? The train is gone, but the footsteps are still there.",
    "She turns up the sound. Heels tap on wet concrete. She rewinds. A shadow appears at the edge of the platform.",
    "EXT. PLATFORM — DAWN",
    "Mist hangs over the tracks. A girl steps out from behind a column with a battered suitcase.",
    "GIRL\nI’ll wait for the next one.",
    "She sits down beside her suitcase. A train whistles in the distance."
  ].join("\n\n");
  const sample = [
    "ИНТ. МОНТАЖНАЯ — ВЕЧЕР",
    "На столе горит зелёная лампа. Лида останавливает плёнку на кадре с пустым перроном. За окном тянет сырым ветром, гудит проектор.",
    "ЛИДА",
    "Слышишь? Поезд уже ушёл, а шаги остались.",
    "Она включает звук обратно. В динамиках — тихий стук каблуков по мокрому бетону. Лида медленно перематывает кадр назад и замирает: на краю перрона появляется тень.",
    "НАТ. ПЕРРОН — РАССВЕТ",
    "Сизый туман стелется по рельсам. Ветер шевелит забытый бумажный билет у скамейки. Из-за колонны выходит девочка с маленьким обшарпанным чемоданом.",
    "ДЕВОЧКА",
    "Я подожду следующего.",
    "Она садится на скамейку и аккуратно ставит чемодан рядом. Где-то далеко, за поворотом, глухо звучит гудок."
  ].join("\n\n");

  const presetCopy = {
    balanced: [["Баланс", "Balanced"], ["Для большинства сценариев.", "A good starting point for most drafts."]],
    quality: [["Подробный разбор", "In-depth review"], ["Больше внимания деталям. Занимает дольше.", "A closer look at story details. Takes longer."]],
    fast: [["Быстрый черновик", "Quick draft"], ["Для первой пробы или короткой сцены.", "For a first pass or a short scene."]]
  };
  const presetName = key => presetCopy[key] ? tr(...presetCopy[key][0]) : key;
  const state = {
    mode: "doctor",
    preset: "balanced",
    modelsCatalog: [],
    presets: {},
    project: null,
    activeVersion: null,
    activeTab: "clean",
    directorView: "cards",
    diffOps: null,
    importing: false,
    processing: false,
    pendingOpenResult: false,
    saveTimer: 0,
  };

  const countWords = text => (String(text || "").match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu) || []).length;
  function plural(n, forms, word) {
    if (english) return n + " " + word + (n === 1 ? "" : "s");
    const a = Math.abs(n) % 100;
    return n + " " + forms[a >= 11 && a <= 14 ? 2 : a % 10 === 1 ? 0 : a % 10 >= 2 && a % 10 <= 4 ? 1 : 2];
  }
  function formatStamp(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function shortModel(id) {
    if (!id) return "—";
    if (id === "local-fallback" || id === "local-timecoder") return tr("локально", "local");
    if (id === "skipped") return tr("пропущено", "skipped");
    return id.split("/").pop();
  }
  function modeLabel(mode) {
    return [...document.querySelectorAll(".mode-pill")].find(btn => btn.dataset.mode === mode)?.textContent || mode;
  }

  function versionLabel(label) {
    const mode = {"Бережная редактура":"polish", "Сценарная доработка":"doctor", "Режиссёрская пересборка":"rewrite", "Развитие из идеи":"adapt"}[label];
    if (typeof mode === "string") return modeLabel(mode);
    return label === "Правка из комнаты сценариста" ? tr(label,"Chat edit") : label;
  }

  function summary(text) {
    if (!english) return text;
    return (text || "").replace(/^(\d+) сцен(?:а|ы)? · около /, (_, n) => plural(+n, [], "scene") + " · ~");
  }

  function errorText(detail) {
    if (Array.isArray(detail)) return tr("Проверьте поля и длительность от 1 до 180 минут.", "Check your settings. Runtime must be 1–180 whole minutes.");
    const msg = String(detail || "");
    if (/Failed to fetch|NetworkError/i.test(msg)) return tr("Сервер недоступен. Запустите start_dubl.bat.", "Server unavailable. Run start_dubl.bat.");
    if (!english || !/[А-Яа-яЁё]/.test(msg)) return msg;
    if (/8 МБ/.test(msg)) return "Choose a file up to 8 MB.";
    if (/пуст/i.test(msg) && !/Мастер/.test(msg)) return "No text found. Add a draft or choose another file.";
    if (/DOCX|двоичные/i.test(msg)) return "Unable to read this file. Try TXT, MD, Fountain or a valid DOCX file.";
    if (/слишком большой/.test(msg)) return "Use up to 45,000 characters. Split longer scripts into acts.";
    if (/лимиту токенов/.test(msg)) return "The response was cut short. Try a shorter draft or a shorter runtime.";
    if (/ключ/.test(msg)) return "Check NVIDIA_API_KEY in the server’s .env file.";
    if (/Проект не найден/.test(msg)) return "Project not found. Reopen the Projects tab.";
    return "Processing failed. Retry or choose another model in Story settings.";
  }

  function report(msg = "") {
    $("error").textContent = msg;
    $("error").hidden = !msg;
  }

  function saveDraft() {
    clearTimeout(state.saveTimer);
    state.saveTimer = 0;
    try {
      const payload = {
        text: $("draft").value,
        title: $("script-title").value,
        mode: state.mode,
        preset: state.preset,
        genre: $("genre").value,
        tone: $("tone").value,
        targetMinutes: $("target-minutes").value,
        brief: $("brief").value,
        doublePass: $("double-pass").checked,
      };
      localStorage.setItem(storageKey, JSON.stringify(payload));
      $("save-state").textContent = payload.text.trim() ? tr("Сохранено локально", "Saved in this browser") : tr("Черновик пуст", "No draft yet");
    } catch {
      $("save-state").textContent = $("draft").value.trim() ? tr("Черновик в этой вкладке", "Saved in this tab only") : tr("Черновик пуст", "No draft yet");
    }
  }

  function updatePresetSummary() {
    const pLabel = presetName(state.preset);
    const hasBrief = Boolean($("brief").value.trim() || $("genre").value.trim() || $("tone").value.trim() || $("target-minutes").value.trim());
    $("preset-summary").textContent = pLabel + (hasBrief ? tr(" · с брифом", " · Custom settings") : tr(" · без брифа", " · Default settings"));
  }

  function refreshEditor() {
    const help = document.querySelector(".mode-pill[aria-pressed=true]")?.title || "";
    if ($("mode-help").textContent !== help) $("mode-help").textContent = help;
    const words = countWords($("draft").value);
    $("count").textContent = plural(words, ["слово", "слова", "слов"], "word");
    $("est-time").textContent = "~" + formatStamp(words / 2.1);
    $("submit").disabled = state.importing || state.processing || !$("draft").value.trim();
    $("example").hidden = !!$("draft").value.trim();
    updatePresetSummary();
  }

  function scheduleSave() {
    report();
    refreshEditor();
    $("save-state").textContent = tr("Сохраняем…", "Saving…");
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(saveDraft, 280);
  }

  // Restore saved draft
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (saved) {
      if (typeof saved.text === "string") $("draft").value = saved.text;
      if (typeof saved.title === "string") $("script-title").value = saved.title;
      if (saved.mode) state.mode = saved.mode;
      if (saved.preset) state.preset = saved.preset;
      if (saved.genre) $("genre").value = saved.genre;
      if (saved.tone) $("tone").value = saved.tone;
      if (saved.targetMinutes) $("target-minutes").value = saved.targetMinutes;
      if (saved.brief) $("brief").value = saved.brief;
      if (typeof saved.doublePass === "boolean") $("double-pass").checked = saved.doublePass;
    }
  } catch { /* ignore */ }

  document.querySelectorAll(".mode-pill").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.dataset.mode === state.mode));
    btn.onclick = () => {
      state.mode = btn.dataset.mode;
      document.querySelectorAll(".mode-pill").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
      scheduleSave();
    };
  });

  ["draft", "script-title", "genre", "tone", "target-minutes", "brief"].forEach(id => {
    $(id).addEventListener("input", scheduleSave);
  });
  $("double-pass").addEventListener("change", scheduleSave);
  $("example").onclick = () => {
    $("draft").value = tr(sample, englishSample);
    if (!$("script-title").value.trim()) $("script-title").value = tr("Перрон", "The Platform");
    scheduleSave();
    saveDraft();
    $("draft").focus();
  };
  refreshEditor();

  if ($("draft").value.trim()) $("save-state").textContent = tr("Черновик восстановлен", "Draft restored");

  // Navigation
  function showView(view) {
    if (view === "results" && !state.activeVersion) return;
    $("editor").hidden = view !== "editor";
    $("results").hidden = view !== "results";
    $("history").hidden = view !== "history";
    $("nav-edit").removeAttribute("aria-current");
    $("nav-result").removeAttribute("aria-current");
    $("nav-history").removeAttribute("aria-current");
    if (view === "editor") $("nav-edit").setAttribute("aria-current", "page");
    if (view === "results") $("nav-result").setAttribute("aria-current", "page");
    if (view === "history") {
      $("nav-history").setAttribute("aria-current", "page");
      loadHistory();
    }
    window.scrollTo(0, 0);
  }
  $("nav-edit").onclick = $("back").onclick = () => showView("editor");
  $("brand-link").onclick = e => { e.preventDefault(); showView("editor"); };
  $("nav-result").onclick = () => showView("results");
  $("nav-history").onclick = () => showView("history");

  // Load backend status & NVIDIA models
  function renderStatus() {
    if (state.health === undefined) return;
    if (!state.health) {
      $("nvidia-status-text").textContent = tr("Сервер недоступен", "Server offline");
      $("agents-meta").textContent = tr("Запустите start_dubl.bat.", "Run start_dubl.bat.");
      return;
    }
    $("nvidia-status-text").textContent = state.health.nvidia_configured
      ? "NVIDIA · " + state.health.models_count + tr(" моделей", " models")
      : tr("Нет ключа API", "No API key");
  }
  async function initBackend() {
    try {
      const [hRes, mRes] = await Promise.all([fetch("/api/health"), fetch("/api/models")]);
      const health = await hRes.json();
      const modelsData = await mRes.json();
      state.health = health;
      $("nvidia-status").className = "status-pill " + (health.nvidia_configured ? "ok" : "err");
      renderStatus();
      state.modelsCatalog = modelsData.models || [];
      state.presets = modelsData.presets || {};
      if (!state.presets[state.preset]) state.preset = "balanced";
      renderPresetsAndOverrides();
      updatePresetSummary();
      refreshHistoryCount();
    } catch {
      $("nvidia-status").className = "status-pill err";
      state.health = null;
      renderStatus();
    }
  }

  function renderPresetsAndOverrides() {
    const row = $("preset-row");
    row.innerHTML = Object.entries(state.presets).map(([key, info]) => `
      <button type="button" class="preset-card" data-preset="${esc(key)}" aria-pressed="${key === state.preset}">
        <strong>${esc(presetName(key))}</strong>
        <span>${esc(presetCopy[key] ? tr(...presetCopy[key][1]) : info.description)}</span>
      </button>
    `).join("");
    row.querySelectorAll(".preset-card").forEach(btn => {
      btn.onclick = () => {
        state.preset = btn.dataset.preset;
        row.querySelectorAll(".preset-card").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
        updateAgentsMeta();
        scheduleSave();
      };
    });

    ["checker", "officer", "master", "formatter"].forEach(role => {
      const sel = $("ov-" + role);
      const selected = sel.value;
      sel.innerHTML = `<option value="">${tr("По умолчанию", "Use preset")}</option>` + state.modelsCatalog
        .map(m => `<option value="${esc(m.id)}">${esc(m.label)} — ${esc(shortModel(m.id))}</option>`)
        .join("");
      sel.value = selected;
      sel.onchange = updateAgentsMeta;
    });
    updateAgentsMeta();
  }

  function getOverrides() {
    const out = {};
    ["checker", "officer", "master", "formatter"].forEach(role => {
      const val = $("ov-" + role)?.value;
      if (val) out[role] = val;
    });
    return out;
  }

  function updateAgentsMeta() {
    const p = state.presets[state.preset];
    if (!p) return;
    const ov = getOverrides();
    $("agents-meta").innerHTML =
      `<strong>${tr("Активные модели", "Active models")}</strong><br>` +
      `${tr("Проверка ·", "Format checker ·")} ${esc(shortModel(ov.checker || p.checker))}<br>` +
      `${tr("Разбор ·", "Story editor ·")} ${esc(shortModel(ov.officer || p.officer))}<br>` +
      `${tr("Сценарий ·", "Screenwriter ·")} ${esc(shortModel(ov.master || p.master))}<br>` +
      `${tr("Разбивка ·", "Scene planner ·")} ${esc(shortModel(ov.formatter || p.formatter))}`;
  }

  // File upload via backend (supports .txt, .md, .fountain, .docx!)
  $("upload").onclick = () => $("file").click();
  async function importFile(file) {
    if (!file) return;
    if (!/\.(txt|md|fountain|docx)$/i.test(file.name)) {
      report(tr("Поддерживаются файлы TXT, MD, Fountain и DOCX.", "Choose a TXT, MD, Fountain or DOCX file."));
      return;
    }
    state.importing = true;
    report();
    refreshEditor();
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw Error(errorText(data.detail) || tr("Ошибка чтения файла.", "Unable to read the file."));
      if ($("draft").value.trim() && !window.confirm(tr(`Заменить черновик текстом из «${file.name}»?`, `Replace your current draft with “${file.name}”?`))) {
        return;
      }
      $("draft").value = data.text;
      $("script-title").value = file.name.replace(/\.(txt|md|fountain|docx)$/i, "").slice(0,160);
      scheduleSave();
      saveDraft();
      $("draft").focus();
    } catch (err) {
      report(errorText(err.message) || tr("Не удалось открыть файл.", "Unable to open this file."));
    } finally {
      state.importing = false;
      refreshEditor();
    }
  }
  $("file").addEventListener("change", () => {
    const f = $("file").files[0];
    $("file").value = "";
    importFile(f);
  });

  const dropzone = $("dropzone");
  let dragDepth = 0;
  dropzone.addEventListener("dragenter", e => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault(); dragDepth++; dropzone.classList.add("drag");
  });
  dropzone.addEventListener("dragover", e => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    const r = dropzone.getBoundingClientRect();
    dropzone.style.setProperty("--drop-x", Math.min(r.width - 100, Math.max(100, e.clientX - r.left)) + "px");
    dropzone.style.setProperty("--drop-y", Math.min(r.height - 42, Math.max(42, e.clientY - r.top)) + "px");
  });
  dropzone.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; dropzone.classList.remove("drag"); } });
  dropzone.addEventListener("drop", e => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault(); dragDepth = 0; dropzone.classList.remove("drag");
    importFile(e.dataTransfer.files[0]);
  });

  // Live Feed Helpers inside Dialog
  function resetFeed() {
    const feed = $("live-feed");
    feed.innerHTML = "";
    feed.hidden = false;
  }
  function feedAdd(id, tagText, metaText, note = "", ok = false) {
    const feed = $("live-feed");
    let row = feed.querySelector(`[data-feed-id="${id}"]`);
    if (!row) {
      row = document.createElement("div");
      row.dataset.feedId = id;
      feed.appendChild(row);
    }
    row.className = "feed-row" + (ok ? " ok" : "");
    row.innerHTML = `<span class="tag">${esc(tagText)}</span><span>${esc(metaText)}</span>` +
      (note ? `<span class="note">${esc(note)}</span>` : "");
    feed.scrollTop = feed.scrollHeight;
  }

  // Run multi-agent pipeline with SSE streaming
  $("submit").onclick = async () => {
    const draft = $("draft").value.trim();
    if (!$("target-minutes").checkValidity()) return report(tr("Укажите целое число минут от 1 до 180.", "Enter a whole number of minutes from 1 to 180."));
    if (!draft || state.processing) return;
    saveDraft();
    report();
    state.processing = true;
    state.pendingOpenResult = false;
    refreshEditor();

    const title = $("script-title").value.trim() || tr("Без названия", "Untitled");
    const targetMinRaw = $("target-minutes").value.trim();
    const payload = {
      draft,
      title,
      mode: state.mode,
      preset: state.preset,
      brief: $("brief").value.trim(),
      genre: $("genre").value.trim(),
      tone: $("tone").value.trim(),
      target_minutes: targetMinRaw ? Number(targetMinRaw) : null,
      double_pass: $("double-pass").checked,
      model_overrides: getOverrides(),
    };

    resetFeed();
    window.DublStage.openLive(tr(`Работаем над «${title}»`, `Working on “${title}”`));
    $("open-result").onclick = () => {
      state.pendingOpenResult = true;
      window.DublStage.close();
    };

    let activeStep;
    const stages = {
      checker: ["1. Проверка", "1. Format", "Проверяем формат и персонажей", "Checking format and characters"],
      officer: ["2. Разбор", "2. Review", "Разбираем сюжет и диалоги", "Reviewing the story and dialogue"],
      master: ["3. Сценарий", "3. Script", "Пишем чистовой сценарий", "Writing the revised script"],
      critic: ["3б. Проверка", "3b. Review", "Проверяем новую версию", "Reviewing the revised script"],
      polish: ["3в. Правки", "3c. Edits", "Вносим финальные правки", "Applying final edits"],
      formatter: ["4. Разбивка", "4. Breakdown", "Отмечаем сцены и таймкоды", "Adding scene timings and production notes"]
    };
    let secondPass = false;
    try {
      const res = await fetch("/api/process/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try { const err = await res.json(); msg = errorText(err.detail) || msg; } catch {}
        throw Error(msg);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let completed = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          if (!completed) throw Error(tr("Связь прервалась. Проверьте раздел «Проекты».", "Connection lost. Check Projects for a saved version."));
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        let sepIdx;
        while ((sepIdx = buffer.indexOf("\n\n")) !== -1) {
          const chunk = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + 2);
          let evName = "message";
          let dataLine = "";
          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) evName = line.slice(6).trim();
            else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
          }
          if (!dataLine) continue;
          const ev = JSON.parse(dataLine);
          if (evName === "stage_start") {
            if (activeStep) feedAdd(activeStep.id, activeStep.tag, tr("Этап пропущен", "Step skipped"));
            if (ev.stage === "officer" && ev.index === 3) secondPass = true;
            const id = secondPass && ev.stage === "officer" ? "critic" : secondPass && ev.stage === "master" ? "polish" : ev.stage;
            const [ru, en, action, actionEn] = stages[id];
            activeStep = {id, tag: tr(ru, en)};
            window.DublStage.setStage(ev.stage, tr(action, actionEn) + "…");
            feedAdd(id, activeStep.tag, tr("В работе", "Working") + " · " + shortModel(ev.model));
          } else if (evName === "stage_done" && activeStep) {
            const {id, tag} = activeStep;
            const applied = !ev.summary.startsWith("Не применено") && ev.model !== "skipped";
            let result = ev.summary;
            let note = ev.note;
            if (english) {
              const info = ev.data || {};
              if (!applied) result = id === "polish" ? "Edit cut short. Previous text kept" : "Skipped";
              else if (id === "checker") result = "Scenes ~" + (info.scene_count_estimate ?? "?") + " · Characters " + (info.characters || []).length;
              else if (id === "officer") result = "Score " + (info.score ?? "—") + "/10 · Notes " + (info.issues || []).length;
              else if (id === "formatter") result = summary(ev.summary);
              else if (id === "critic") result = ev.summary.replace("на доводку", "Needs edits").replace("принято", "Approved");
              else result = ev.summary.replace(/^(Готово|Доведено) · (\d+) слов · сцен: (\d+)$/, "Words $2 · Scenes $3");
              note = ({master:"Revised script ready.", polish:applied ? "Final edits applied." : "The complete first pass was kept.", formatter:"Scene timings ready."})[id] || "";
            }
            feedAdd(id, (applied ? "✓ " : "") + tag,
              result + " · " + ev.duration_sec + tr("с", "s") + " · " + shortModel(ev.model), note, applied);
            activeStep = null;
          } else if (evName === "complete") {
            await loadProject(ev.project_id, ev.version.id, ev.diff);
            state.pendingOpenResult = window.DublStage.isOpen();
            completed = true;
            window.DublStage.finishLive(ev.version.cards);
            refreshHistoryCount();
          } else if (evName === "pipeline_error") {
            throw Error(ev.message || tr("Ошибка модели NVIDIA.", "NVIDIA model error."));
          }
        }
      }
    } catch (err) {
      const msg = errorText(err.message) || tr("Сбой обработки сценария.", "Unable to process this script.");
      window.DublStage.failLive(tr("Ошибка: ", "Error: ") + msg);
      feedAdd(activeStep?.id || "err", activeStep?.tag || tr("Ошибка", "Error"), msg);
      report(msg);
    } finally {
      state.processing = false;
      refreshEditor();
    }
  };

  window.addEventListener("dubl-dialog-closed", () => {
    $("live-feed").hidden = true;
    if (state.pendingOpenResult && state.activeVersion) {
      state.pendingOpenResult = false;
      showView("results");
    }
  });

  // Load Project & Render Results
  async function loadProject(projectId, versionId = null, preDiff = null) {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
    if (!res.ok) throw Error(tr("Не удалось загрузить проект.", "Could not load this project."));
    const proj = await res.json();
    state.project = proj;
    const chosen = (versionId && proj.versions.find(v => v.id === versionId)) || proj.versions[0];
    state.activeVersion = chosen;
    state.diffOps = preDiff || null;
    if (!state.diffOps && chosen) {
      try {
        const dRes = await fetch("/api/diff", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ before: chosen.source_text || "", after: chosen.clean_script || "" }),
        });
        const dData = await dRes.json();
        state.diffOps = dData.ops || [];
      } catch { state.diffOps = []; }
    }
    $("nav-result").disabled = !chosen;
    renderResultHeader();
    renderActiveTab();
    renderChatLog();
  }

  function renderResultHeader() {
    const p = state.project;
    const v = state.activeVersion;
    if (!p || !v) return;
    $("result-info").textContent = `${p.title} · ${summary(v.summary)} · ${modeLabel(p.mode)}`;

    const pills = $("version-pills");
    pills.innerHTML = p.versions.map(item => `
      <button class="ver-pill" data-vid="${esc(item.id)}" aria-pressed="${item.id === v.id}" title="${esc(versionLabel(item.label))}">
        v${item.version_num} · ${esc(versionLabel(item.label))}
      </button>
    `).join("");
    pills.querySelectorAll(".ver-pill").forEach(btn => {
      btn.onclick = () => loadProject(p.id, btn.dataset.vid);
    });

    const m = v.models || {};
    const agents = m.agents || {};
    const parts = [];
    if (m.elapsed_sec) parts.push(`${m.elapsed_sec}${tr("с","s")}`);
    if (m.total_tokens) parts.push(`${m.total_tokens} ${tr("ток.","tokens")}`);
    if (agents.master) parts.push(`${tr("Сценарий ·", "Screenwriter ·")} ${shortModel(agents.master)}`);
    if (agents.officer) parts.push(`${tr("Разбор ·", "Story editor ·")} ${shortModel(agents.officer)}`);
    const badge = $("model-stats-badge");
    if (parts.length) {
      badge.textContent = parts.join(" · ");
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  // Tabs
  const tabs = ["clean", "director", "analysis", "diff"];
  tabs.forEach(t => {
    $("tab-" + t).onclick = () => {
      state.activeTab = t;
      tabs.forEach(k => $("tab-" + k).setAttribute("aria-pressed", String(k === t)));
      renderActiveTab();
    };
  });
  $("dir-cards-btn").onclick = () => {
    state.directorView = "cards";
    $("dir-cards-btn").setAttribute("aria-pressed", "true");
    $("dir-text-btn").setAttribute("aria-pressed", "false");
    renderActiveTab();
  };
  $("dir-text-btn").onclick = () => {
    state.directorView = "text";
    $("dir-cards-btn").setAttribute("aria-pressed", "false");
    $("dir-text-btn").setAttribute("aria-pressed", "true");
    renderActiveTab();
  };

  const headingRe = /^(?:(?:\d+[.)]\s*)?(?:ИНТ\.?\/НАТ\.?|НАТ\.?\/ИНТ\.?|INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E|ИНТ\.?|НАТ\.?|ЭКСТ\.?|INT\.?|EXT\.?)(?:[\s.:–—-]|$)|(?:СЦЕНА|SCENE)\s+\d+)/i;
  const transRe = /^(?:ЗАТЕМНЕНИЕ|ИЗ ЗАТЕМНЕНИЯ|НАПЛЫВ|СКЛЕЙКА|КОНЕЦ|FADE IN:?|FADE OUT\.?|CUT TO:?|DISSOLVE TO:?|THE END\.?)$/i;

  function renderStyledScreenplay(text) {
    const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
    let inDial = false;
    const html = [];
    for (let i = 0; i < lines.length; i++) {
      const s = lines[i].trim();
      if (!s) { inDial = false; continue; }
      const nxt = (() => { for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) return lines[j].trim(); return ""; })();
      const isCue = (() => {
        if (s.length > 42 || headingRe.test(s) || transRe.test(s)) return false;
        if ((s.startsWith("(") && s.endsWith(")")) || /[.,;!?]$/.test(s)) return false;
        const base = s.replace(/\s*\([^)]{1,18}\)\s*$/, "").trim();
        const letters = base.match(/[A-Za-zА-Яа-яЁё]/g);
        if (!letters || !letters.every(ch => ch === ch.toUpperCase())) return false;
        return Boolean(nxt);
      })();

      if (headingRe.test(s)) {
        inDial = false;
        html.push(`<div class="sp-heading">${esc(s)}</div>`);
      } else if (transRe.test(s)) {
        inDial = false;
        html.push(`<div class="sp-trans">${esc(s)}</div>`);
      } else if (isCue) {
        inDial = true;
        html.push(`<div class="sp-char">${esc(s)}</div>`);
      } else if (inDial && s.startsWith("(") && s.endsWith(")")) {
        html.push(`<div class="sp-paren">${esc(s)}</div>`);
      } else if (inDial) {
        html.push(`<div class="sp-dial">${esc(s)}</div>`);
      } else {
        html.push(`<div class="sp-action">${esc(s)}</div>`);
      }
    }
    return `<div class="screenplay-sheet">${html.join("")}</div>`;
  }

  function renderDirectorCards(bd) {
    if (!bd || !Array.isArray(bd.scenes) || !bd.scenes.length) {
      return `<pre class="sp-raw">${esc(state.activeVersion.director_script)}</pre>`;
    }
    const stats = `
      <div class="prod-stats">
        <div class="stat-tile"><b>${esc(bd.total_runtime_fmt || "00:00")}</b><span>${tr("Хронометраж", "Runtime")}</span></div>
        <div class="stat-tile"><b>${esc(bd.scene_count)}</b><span>${tr("Сцен", "Scenes")}</span></div>
        <div class="stat-tile"><b>${esc(bd.int_count)} / ${esc(bd.nat_count)}</b><span>${tr("ИНТ / НАТ", "INT / EXT")}</span></div>
        <div class="stat-tile"><b>${esc((bd.locations || []).length)}</b><span>${tr("Локаций", "Locations")}</span></div>
        <div class="stat-tile"><b>${esc((bd.cast || []).length)}</b><span>${tr("Персонажей", "Cast")}</span></div>
      </div>
    `;
    const note = bd.production_note
      ? `<div class="prod-note-box"><strong>${tr("Постановочный комментарий:", "Production notes")}</strong> ${esc(bd.production_note)}</div>`
      : "";
    const cards = bd.scenes.map(sc => {
      const meta = [];
      if (sc.dramatic_beat) meta.push(`<div><strong>${tr("Задача:", "Scene purpose")}</strong> ${esc(sc.dramatic_beat)}</div>`);
      if (sc.characters?.length) meta.push(`<div><strong>${tr("В кадре:", "On screen")}</strong> ${esc(sc.characters.join(", "))}</div>`);
      if (sc.camera) meta.push(`<div><strong>${tr("Камера:", "Camera")}</strong> ${esc(sc.camera)}</div>`);
      if (sc.lighting) meta.push(`<div><strong>${tr("Свет:", "Lighting")}</strong> ${esc(sc.lighting)}</div>`);
      if (sc.sound) meta.push(`<div><strong>${tr("Звук:", "Sound")}</strong> ${esc(sc.sound)}</div>`);
      if (sc.props?.length) meta.push(`<div><strong>${tr("Реквизит:", "Props")}</strong> ${esc(sc.props.join(", "))}</div>`);
      if (sc.director_note) meta.push(`<div><strong>${tr("Заметка:", "Note")}</strong> ${esc(sc.director_note)}</div>`);
      return `
        <article class="scene-card">
          <div class="scene-card-head">
            <span class="time-chip">${esc(sc.start)} – ${esc(sc.end)}</span>
            <h3>${sc.index}. ${esc(sc.heading)}</h3>
            <span class="scene-dur">${esc(sc.duration_sec)}${tr(" сек.", " sec")}</span>
          </div>
          ${meta.length ? `<div class="scene-meta-grid">${meta.join("")}</div>` : ""}
          ${sc.body ? `<div class="scene-body-mini">${esc(sc.body)}</div>` : ""}
        </article>
      `;
    }).join("");
    return stats + note + cards;
  }

  function renderAnalysis(a, c) {
    a = a || {}; c = c || {};
    const scores = a.scores || {};
    const scoreLabels = {
      structure: tr("Структура", "Structure"),
      conflict: tr("Конфликт", "Conflict"),
      dialogue: tr("Диалоги", "Dialogue"),
      visuals: tr("Визуал", "Visuals"),
      pacing: tr("Темп", "Pacing"),
    };
    const bars = Object.entries(scoreLabels).map(([k, lbl]) => {
      const val = Number(scores[k] || 0);
      const pct = Math.max(0, Math.min(100, val * 10));
      return `<div class="sbar"><span>${lbl}</span><div class="sbar-track"><div class="sbar-fill" style="width:${pct}%"></div></div><span class="sbar-val">${val ? val + "/10" : "—"}</span></div>`;
    }).join("");

    const sevLabel = { critical: tr("Критично", "Critical"), important: tr("Важно", "Important"), polish: tr("Штрих", "Polish") };
    const issuesHtml = (a.issues || []).map(it => {
      if (typeof it === "string") return `<div class="issue-card important"><p>${esc(it)}</p></div>`;
      const sev = it.severity || "important";
      return `
        <div class="issue-card ${esc(sev)}">
          <div class="issue-head">
            <span class="sev-pill ${esc(sev)}">${esc(sevLabel[sev] || sev)}</span>
            ${it.scene ? `<strong>${esc(it.scene)}</strong>` : ""}
          </div>
          <p>${esc(it.problem || "")}</p>
          ${it.fix ? `<p class="issue-fix">→ ${esc(it.fix)}</p>` : ""}
        </div>
      `;
    }).join("");

    const checksHtml = (c.checks || []).map(ch => {
      const sym = ch.status === "ok" ? "✓" : ch.status === "warn" ? "!" : "✎";
      return `<div class="check-item"><span class="check-dot ${esc(ch.status)}">${sym}</span><span><strong>${esc(ch.label)}:</strong> ${esc(ch.note || "")}</span></div>`;
    }).join("");

    const sp = a.second_pass;
    let secondPassHtml = "";
    if (sp && sp.enabled) {
      const verdict = String(sp.verdict || "").toLowerCase();
      const isErr = verdict === "skipped" || verdict === "error";
      const isUnapplied = verdict === "revise" && !sp.revised;
      let spClass = "second-pass-card";
      let spBadge = tr("2-й проход: принято Офицером", "Extra review · Approved");
      if (isErr) {
        spClass += " warn";
        spBadge = tr("2-й проход: пропущен (ошибка)", "Extra review · Skipped due to an error");
      } else if (sp.revised) {
        spBadge = tr("2-й проход: доведено Мастером", "Extra review · Edits applied");
      } else if (isUnapplied) {
        spClass += " warn";
        spBadge = tr("2-й проход: доводка не применена", "Extra review · Edits not applied");
      }
      secondPassHtml = `
        <div class="${spClass}">
          <div class="second-pass-head">
            <span class="sp-badge">${esc(spBadge)}</span>
            ${sp.before_score != null && sp.after_score != null ? `<span class="sp-score">${esc(sp.before_score)} → ${esc(sp.after_score)}/10</span>` : ""}
          </div>
          ${sp.summary ? `<p>${esc(sp.summary)}</p>` : ""}
          ${sp.fix_list?.length ? `<ul>${sp.fix_list.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        </div>
      `;
    }

    const analysisNoticeHtml = a.stale
      ? `<div class="second-pass-card warn"><div class="second-pass-head"><span class="sp-badge">${tr("Разбор устарел", "Previous review")}</span></div><p>${tr("После правки в чате не удалось повторно запустить Офицера — показан разбор предыдущей версии.", "The new review failed. These notes refer to the previous version.")}</p></div>`
      : (a.re_evaluated_from_chat
        ? `<div class="second-pass-card"><div class="second-pass-head"><span class="sp-badge">${tr("Переоценено после правки", "Updated review")}</span></div><p>${tr("Офицер заново разобрал эту версию после изменений из «Комнаты сценариста».", "The story editor reviewed this version after the chat edit.")}</p></div>`
        : "");

    return `
      ${analysisNoticeHtml}
      ${secondPassHtml}
      ${a.logline ? `<div class="logline-box"><div class="lbl">${tr("Логлайн", "Logline")}</div><p>${esc(a.logline)}</p></div>` : ""}
      <div class="score-layout">
        <div class="score-ring"><strong>${esc(a.score ?? "—")}</strong><span>${tr("из 10", "out of 10")}</span></div>
        <div class="score-bars">${bars}</div>
      </div>
      ${a.core_question ? `<div class="analysis-block"><h3>${tr("Главный вопрос истории", "Central question")}</h3><p>${esc(a.core_question)}</p></div>` : ""}
      ${a.structure_summary ? `<div class="analysis-block"><h3>${tr("Структура и темпоритм", "Structure and pacing")}</h3><p>${esc(a.structure_summary)}</p></div>` : ""}
      ${a.strengths?.length ? `<div class="analysis-block"><h3>${tr("Сильные стороны", "Strengths")}</h3><ul class="analysis-list">${a.strengths.map(s => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}
      ${issuesHtml ? `<div class="analysis-block"><h3>${tr("Что улучшить", "What to improve")}</h3>${issuesHtml}</div>` : ""}
      ${a.dialogue_notes ? `<div class="analysis-block"><h3>${tr("Диалоги и подтекст", "Dialogue and subtext")}</h3><p>${esc(a.dialogue_notes)}</p></div>` : ""}
      ${a.visual_notes ? `<div class="analysis-block"><h3>${tr("Визуальная драматургия", "Visual storytelling")}</h3><p>${esc(a.visual_notes)}</p></div>` : ""}
      ${a.character_notes ? `<div class="analysis-block"><h3>${tr("Персонажи и мотивации", "Characters and motivation")}</h3><p>${esc(a.character_notes)}</p></div>` : ""}
      ${checksHtml ? `<div class="analysis-block"><h3>${tr("Проверка формата (", "Format check (")}${esc(c.detected_format_label || "—")})</h3><div class="checks-row">${checksHtml}</div></div>` : ""}
      ${c.warnings?.length ? `<div class="analysis-block"><h3>${tr("Технические замечания", "Technical notes")}</h3><ul class="analysis-list">${c.warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul></div>` : ""}
    `;
  }

  function renderDiff(ops) {
    if (!ops || !ops.length) return `<p style="color:var(--muted)">${tr("Изменений не обнаружено.", "No changes found.")}</p>`;
    const hasChanges = ops.some(o => o.type !== "eq");
    if (!hasChanges) return `<p style="color:var(--muted)">${tr("Текст совпадает с исходной версией без изменений.", "This version matches the original.")}</p>`;
    return `
      <div class="diff-legend">
        <span><strong style="color:#87261a">−</strong> ${tr("удалено / было", "removed")}</span>
        <span><strong style="color:#1e4629">+</strong> ${tr("добавлено / стало", "added")}</span>
      </div>
      <div class="diff-box">${ops.map(o => {
        const prefix = o.type === "add" ? "+ " : o.type === "del" ? "− " : "  ";
        return `<div class="diff-line ${esc(o.type)}">${prefix}${esc(o.text)}</div>`;
      }).join("")}</div>
    `;
  }

  function renderActiveTab() {
    const v = state.activeVersion;
    if (!v) return;
    const toggle = $("director-view-toggle");
    const body = $("preview-body");
    toggle.hidden = state.activeTab !== "director";

    if (state.activeTab === "clean") {
      $("preview-title").textContent = tr("Чистовой сценарий", "Revised script");
      body.innerHTML = renderStyledScreenplay(v.clean_script);
    } else if (state.activeTab === "director") {
      $("preview-title").textContent = tr("Разбивка по сценам", "Scene breakdown");
      body.innerHTML = state.directorView === "cards"
        ? renderDirectorCards(v.breakdown)
        : `<pre class="sp-raw">${esc(v.director_script)}</pre>`;
    } else if (state.activeTab === "analysis") {
      $("preview-title").textContent = tr("Разбор сценария", "Story notes");
      body.innerHTML = renderAnalysis(v.analysis, v.checker);
    } else {
      $("preview-title").textContent = tr("Что изменилось", "Changes from the source");
      body.innerHTML = renderDiff(state.diffOps);
    }
    $("result-paper").scrollTop = 0;
  }

  $("copy-active").onclick = async () => {
    const v = state.activeVersion;
    if (!v) return;
    let text = v.clean_script;
    if (state.activeTab === "director") text = v.director_script;
    if (["analysis", "diff"].includes(state.activeTab)) text = $("preview-body").innerText;
    try {
      await navigator.clipboard.writeText(text);
      clearTimeout(state.copyReset);
      $("copy-active").textContent = tr("Скопировано ✓", "Copied ✓");
      state.copyReset = setTimeout(() => $("copy-active").textContent = tr("Копировать","Copy"), 1400);
    } catch { $("copy-active").textContent = tr("Не скопировано", "Copy failed"); }
  };

  // Exports
  function triggerExport(kind, fmt) {
    if (!state.activeVersion) return;
    window.location.href = `/api/versions/${encodeURIComponent(state.activeVersion.id)}/export?kind=${kind}&fmt=${fmt}`;
  }
  $("dl-clean-txt").onclick = () => triggerExport("clean", "txt");
  $("dl-clean-docx").onclick = () => triggerExport("clean", "docx");
  $("dl-clean-fountain").onclick = () => triggerExport("clean", "fountain");
  $("dl-director-txt").onclick = () => triggerExport("director", "txt");
  $("dl-director-docx").onclick = () => triggerExport("director", "docx");
  $("dl-analysis-md").onclick = () => triggerExport("analysis", "md");

  // Writer's Room Chat
  function renderChatLog() {
    const log = $("chat-log");
    const msgs = state.project?.messages || [];
    if (!msgs.length) {
      log.innerHTML = "";
      return;
    }
    log.innerHTML = msgs.map(m => `
      <div class="chat-msg ${esc(m.role)}">
        <span class="who">${m.role === "user" ? tr("Вы", "You") : esc(m.agent === "Офицер" ? tr("Офицер","Story editor") : m.agent === "Мастер" ? tr("Мастер","Writer") : m.agent || tr("Ассистент","Assistant"))}</span>
        ${esc(m.content)}
        ${m.applied_version_id ? `<span class="applied-note">${tr("✓ Сохранено новой версией", "✓ Saved as a new version")}</span>` : ""}
      </div>
    `).join("");
    log.scrollTop = log.scrollHeight;
  }

  document.querySelectorAll(".chat-chip").forEach(btn => {
    btn.onclick = () => {
      $("chat-input").value = btn.dataset.prompt;
      $("chat-input").focus();
    };
  });

  $("chat-form").onsubmit = async e => {
    e.preventDefault();
    const instruction = $("chat-input").value.trim();
    if (!instruction || !state.project || !state.activeVersion) return;
    $("chat-send").disabled = true;
    $("chat-status").textContent = tr("Готовим ответ…", "Writing a reply…");
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(state.project.id)}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction,
          version_id: state.activeVersion.id,
          preset: state.preset,
          model_overrides: getOverrides(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(errorText(data.detail) || tr("Ошибка чата.", "Could not send the message."));
      $("chat-input").value = "";
      await loadProject(state.project.id, data.version ? data.version.id : state.activeVersion.id, data.diff || null);
      $("chat-status").textContent = data.updated
        ? `${tr("Обновлено до v", "Updated to v")}${data.version.version_num} (${shortModel(data.used_model)})`
        : `${tr("Ответ (", "Reply (")}${shortModel(data.used_model)})`;
    } catch (err) {
      $("chat-status").textContent = errorText(err.message) || tr("Ошибка.", "Something went wrong.");
    } finally {
      $("chat-send").disabled = false;
    }
  };

  // History View
  async function refreshHistoryCount() {
    try {
      const res = await fetch("/api/projects");
      const data = await res.json();
      const n = (data.projects || []).length;
      const badge = $("history-count");
      badge.textContent = String(n);
      badge.hidden = n === 0;
    } catch { /* ignore */ }
  }

  async function loadHistory() {
    const list = $("history-list");
    list.innerHTML = `<p style="color:var(--muted)">${tr("Загрузка…", "Loading…")}</p>`;
    try {
      const res = await fetch("/api/projects");
      const data = await res.json();
      const projects = data.projects || [];
      const badge = $("history-count");
      badge.textContent = String(projects.length);
      badge.hidden = projects.length === 0;

      if (!projects.length) {
        list.innerHTML = `<div class="empty-state">${tr("Здесь появятся проекты после создания первой версии в редакторе.", "No projects yet. Create your first version in the editor to save it here.")}</div>`;
        return;
      }
      list.innerHTML = projects.map(p => {
        const dt = p.updated_at ? new Date(p.updated_at).toLocaleString(tr("ru-RU","en-US")) : "";
        return `
          <div class="history-item">
            <div>
              <h3>${esc(p.title)}</h3>
              <div class="history-meta">
                ${esc(modeLabel(p.mode))} · ${plural(p.version_count || 0, ["версия", "версии", "версий"], "version")}
                ${p.latest_summary ? " · " + esc(summary(p.latest_summary)) : ""}
                ${dt ? " · " + esc(dt) : ""}
              </div>
            </div>
            <div class="history-actions">
              <button class="mini-btn" data-open="${esc(p.id)}">${tr("Открыть", "Open")}</button>
              <button class="mini-btn" data-del="${esc(p.id)}" style="color:var(--accent)">${tr("Удалить", "Delete")}</button>
            </div>
          </div>
        `;
      }).join("");
      list.querySelectorAll("[data-open]").forEach(btn => {
        btn.onclick = async () => {
          await loadProject(btn.dataset.open);
          showView("results");
        };
      });
      list.querySelectorAll("[data-del]").forEach(btn => {
        btn.onclick = async () => {
          if (!window.confirm(tr("Удалить проект и все его версии?", "Delete this project and all its versions?"))) return;
          await fetch(`/api/projects/${encodeURIComponent(btn.dataset.del)}`, { method: "DELETE" });
          if (state.project?.id === btn.dataset.del) {
            state.project = null;
            state.activeVersion = null;
            $("nav-result").disabled = true;
          }
          loadHistory();
        };
      });
    } catch {
      list.innerHTML = `<div class="empty-state">${tr("Не удалось загрузить историю.", "Could not load your projects.")}</div>`;
    }
  }

  document.querySelectorAll("[data-lang]").forEach(btn => {
    btn.onclick = () => {
      if (btn.dataset.lang === document.documentElement.lang) return;
      english = btn.dataset.lang === "en";
      try { localStorage.setItem("dubl.language", btn.dataset.lang); } catch {}
      if (requested) {
        const url = new URL(location.href);
        url.searchParams.set("lang", btn.dataset.lang);
        history.replaceState(null, "", url);
      }
      translatePage();
      renderStatus();
      if (state.modelsCatalog.length) renderPresetsAndOverrides();
      refreshEditor();
      if (state.saveTimer) saveDraft();
      else if ($("draft").value.trim()) $("save-state").textContent = tr("Текст в редакторе", "Draft in editor");
      if (state.activeVersion) {
        const scroll = $("result-paper").scrollTop;
        renderResultHeader();
        renderActiveTab();
        $("result-paper").scrollTop = scroll;
        renderChatLog();
      }
      if (!$("history").hidden) loadHistory();
      $("chat-status").textContent = $("chat-send").disabled ? tr("Готовим ответ…","Writing a reply…") : "";
      report();
    };
  });
  initBackend();
})();
