(() => {
  const STORAGE_KEY = "openchat_api_key";
  const STORAGE_BASE = "openchat_base_url";
  const STORAGE_HISTORY = "openchat_history";

  const $ = (id) => document.getElementById(id);

  const els = {
    apiKey: $("apiKey"),
    baseUrl: $("baseUrl"),
    btnToggleToken: $("btnToggleToken"),
    btnDownloadLog: $("btnDownloadLog"),
    btnClearHistory: $("btnClearHistory"),
    chatModel: $("chatModel"),
    chatTemp: $("chatTemp"),
    systemPrompt: $("systemPrompt"),
    chatPrompt: $("chatPrompt"),
    chatFiles: $("chatFiles"),
    btnAttachChat: $("btnAttachChat"),
    chatAttachList: $("chatAttachList"),
    btnSendChat: $("btnSendChat"),
    btnSaveChat: $("btnSaveChat"),
    videoModel: $("videoModel"),
    videoDuration: $("videoDuration"),
    videoResolution: $("videoResolution"),
    videoAspect: $("videoAspect"),
    videoPrompt: $("videoPrompt"),
    videoFiles: $("videoFiles"),
    btnAttachVideo: $("btnAttachVideo"),
    videoAttachList: $("videoAttachList"),
    videoJobId: $("videoJobId"),
    btnCreateVideo: $("btnCreateVideo"),
    btnCheckStatus: $("btnCheckStatus"),
    btnSaveVideo: $("btnSaveVideo"),
    responseStatus: $("responseStatus"),
    responseBox: $("responseBox"),
    videoLinkWrap: $("videoLinkWrap"),
    videoDownloadLink: $("videoDownloadLink"),
    historyList: $("historyList"),
  };

  let lastChatPayload = null;
  let lastVideoPayload = null;
  let chatAttachments = [];
  let videoAttachments = [];

  const MAX_FILE_BYTES = 8 * 1024 * 1024;
  const TEXT_EXT = /\.(txt|md|json|csv|js|ts|tsx|jsx|py|html|css|log|xml|yml|yaml)$/i;

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Read failed"));
      reader.readAsDataURL(file);
    });
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Read failed"));
      reader.readAsText(file);
    });
  }

  async function fileToAttachment(file) {
    if (file.size > MAX_FILE_BYTES) {
      throw new Error(`${file.name} is larger than 8MB`);
    }
    const isImage = file.type.startsWith("image/");
    const isText = !isImage && (file.type.startsWith("text/") || TEXT_EXT.test(file.name));
    if (isImage) {
      const dataUrl = await readFileAsDataUrl(file);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        type: file.type || "image/*",
        kind: "image",
        size: file.size,
        dataUrl,
      };
    }
    if (isText) {
      const text = await readFileAsText(file);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        type: file.type || "text/plain",
        kind: "text",
        size: file.size,
        text,
      };
    }
    throw new Error(`${file.name}: only images or text files are supported`);
  }

  function renderAttachList(container, items, onRemove) {
    if (!items.length) {
      container.innerHTML = "";
      return;
    }
    container.innerHTML = items
      .map((item) => {
        const thumb =
          item.kind === "image" && item.dataUrl
            ? `<img src="${item.dataUrl}" alt="" />`
            : "";
        return `<div class="attach-chip" data-id="${item.id}">
          ${thumb}
          <span title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
          <button type="button" data-remove="${item.id}" aria-label="Remove">×</button>
        </div>`;
      })
      .join("");

    container.querySelectorAll("button[data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => onRemove(btn.dataset.remove));
    });
  }

  function buildChatUserContent(prompt, attachments) {
    const images = attachments.filter((a) => a.kind === "image");
    const texts = attachments.filter((a) => a.kind === "text");
    let text = prompt;
    if (texts.length) {
      const blocks = texts
        .map(
          (t) =>
            `\n\n--- Attached file: ${t.name} ---\n${String(t.text).slice(0, 80000)}`
        )
        .join("");
      text += blocks;
    }
    if (!images.length) return text;
    return [
      { type: "text", text },
      ...images.map((img) => ({
        type: "image_url",
        image_url: { url: img.dataUrl },
      })),
    ];
  }

  function loadSettings() {
    const key = localStorage.getItem(STORAGE_KEY);
    const baseUrl = localStorage.getItem(STORAGE_BASE);
    if (key) els.apiKey.value = key;
    if (baseUrl) els.baseUrl.value = baseUrl;
  }

  function saveSettings() {
    localStorage.setItem(STORAGE_KEY, els.apiKey.value.trim());
    localStorage.setItem(STORAGE_BASE, els.baseUrl.value.trim());
  }

  function getHistory() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_HISTORY) || "[]");
    } catch {
      return [];
    }
  }

  function setHistory(items) {
    localStorage.setItem(STORAGE_HISTORY, JSON.stringify(items));
    renderHistory();
  }

  function addHistory(entry) {
    const items = getHistory();
    items.unshift({
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      ...entry,
    });
    setHistory(items.slice(0, 200));
  }

  function requireToken() {
    const token = els.apiKey.value.trim();
    if (!token) {
      alert("Please enter your OpenRouter API token.");
      els.apiKey.focus();
      return null;
    }
    saveSettings();
    return token;
  }

  function apiBase() {
    return (els.baseUrl.value.trim() || "https://openrouter.ai/api/v1").replace(
      /\/$/,
      ""
    );
  }

  function setStatus(text, kind) {
    els.responseStatus.textContent = text || "";
    els.responseStatus.className =
      "status" + (kind ? ` status-${kind}` : "");
  }

  function setResponse(text) {
    els.responseBox.textContent = text;
  }

  function pretty(data) {
    if (typeof data === "string") return data;
    return JSON.stringify(data, null, 2);
  }

  async function apiFetch(path, { method = "GET", body } = {}) {
    const token = requireToken();
    if (!token) throw new Error("Missing API token");

    const headers = {
      Authorization: `Bearer ${token}`,
      "HTTP-Referer": window.location.origin || "http://localhost",
      "X-Title": "Open Chat",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";

    const res = await fetch(`${apiBase()}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const msg =
        (parsed && (parsed.error?.message || parsed.message)) ||
        `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.body = parsed;
      throw err;
    }

    return parsed;
  }

  function setMode(mode) {
    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    });

    document.querySelectorAll(".center-panel").forEach((p) => {
      const on = p.id === `panel-${mode}`;
      p.classList.toggle("active", on);
      p.hidden = !on;
    });

    document.querySelectorAll("[data-config]").forEach((block) => {
      const show =
        mode === "history"
          ? false
          : block.getAttribute("data-config") === mode;
      block.hidden = !show;
    });

    if (mode === "history") renderHistory();
  }

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  els.btnToggleToken.addEventListener("click", () => {
    const show = els.apiKey.type === "password";
    els.apiKey.type = show ? "text" : "password";
    els.btnToggleToken.textContent = show ? "Hide" : "Show";
  });

  els.apiKey.addEventListener("change", saveSettings);
  els.baseUrl.addEventListener("change", saveSettings);

  els.btnAttachChat.addEventListener("click", () => els.chatFiles.click());
  els.btnAttachVideo.addEventListener("click", () => els.videoFiles.click());

  function removeChatAttach(id) {
    chatAttachments = chatAttachments.filter((a) => a.id !== id);
    renderAttachList(els.chatAttachList, chatAttachments, removeChatAttach);
  }

  function removeVideoAttach(id) {
    videoAttachments = videoAttachments.filter((a) => a.id !== id);
    renderAttachList(els.videoAttachList, videoAttachments, removeVideoAttach);
  }

  els.chatFiles.addEventListener("change", async () => {
    const files = Array.from(els.chatFiles.files || []);
    els.chatFiles.value = "";
    for (const file of files) {
      try {
        const att = await fileToAttachment(file);
        chatAttachments.push(att);
      } catch (err) {
        alert(err.message);
      }
    }
    renderAttachList(els.chatAttachList, chatAttachments, removeChatAttach);
  });

  els.videoFiles.addEventListener("change", async () => {
    const files = Array.from(els.videoFiles.files || []);
    els.videoFiles.value = "";
    // one reference image for video
    videoAttachments = [];
    for (const file of files.slice(0, 1)) {
      try {
        if (!file.type.startsWith("image/")) {
          alert("Video attach supports images only.");
          continue;
        }
        const att = await fileToAttachment(file);
        videoAttachments.push(att);
      } catch (err) {
        alert(err.message);
      }
    }
    renderAttachList(els.videoAttachList, videoAttachments, removeVideoAttach);
  });

  els.btnSendChat.addEventListener("click", async () => {
    const prompt = els.chatPrompt.value.trim();
    if (!prompt && !chatAttachments.length) {
      alert("Enter a prompt or attach a file.");
      return;
    }

    els.btnSendChat.disabled = true;
    els.btnSaveChat.disabled = true;
    setStatus("Sending…", "pending");
    setResponse("…");
    showVideoLink(null);

    const userContent = buildChatUserContent(
      prompt || "Please review the attached file(s).",
      chatAttachments
    );
    const attachNames = chatAttachments.map((a) => a.name);

    const payload = {
      model: els.chatModel.value.trim() || "openrouter/free",
      messages: [
        {
          role: "system",
          content:
            els.systemPrompt.value.trim() || "You are a helpful assistant.",
        },
        { role: "user", content: userContent },
      ],
      temperature: Number(els.chatTemp.value) || 0.7,
    };

    try {
      const data = await apiFetch("/chat/completions", {
        method: "POST",
        body: payload,
      });

      const content =
        data?.choices?.[0]?.message?.content ??
        data?.choices?.[0]?.text ??
        pretty(data);

      lastChatPayload = {
        type: "chat",
        request: payload,
        response: data,
        display: typeof content === "string" ? content : pretty(content),
      };

      setResponse(lastChatPayload.display);
      setStatus(
        attachNames.length ? `OK · ${attachNames.length} file(s)` : "OK",
        "ok"
      );
      els.btnSaveChat.disabled = false;

      addHistory({
        type: "chat",
        prompt: prompt || "(attachment only)",
        attachments: attachNames,
        model: payload.model,
        response: lastChatPayload.display,
        raw: data,
      });
    } catch (err) {
      const detail = err.body ? pretty(err.body) : err.message;
      setResponse(detail);
      setStatus("Error", "error");
      lastChatPayload = {
        type: "chat",
        request: payload,
        response: err.body || { error: err.message },
        display: detail,
        error: true,
      };
      els.btnSaveChat.disabled = false;
      addHistory({
        type: "chat",
        prompt: prompt || "(attachment only)",
        attachments: attachNames,
        model: payload.model,
        response: detail,
        error: true,
      });
    } finally {
      els.btnSendChat.disabled = false;
    }
  });

  els.btnSaveChat.addEventListener("click", () => {
    if (!lastChatPayload) return;
    addHistory({
      type: "chat",
      prompt:
        lastChatPayload.request?.messages?.find((m) => m.role === "user")
          ?.content || "",
      model: lastChatPayload.request?.model,
      response: lastChatPayload.display,
      raw: lastChatPayload.response,
      savedManually: true,
    });
    setStatus("Saved to history", "ok");
  });

  function extractVideoUrl(data) {
    if (!data || typeof data !== "object") return null;
    return (
      data.url ||
      data.download_url ||
      data.video_url ||
      data.output?.url ||
      data.result?.url ||
      data.data?.url ||
      null
    );
  }

  function showVideoLink(url) {
    if (url) {
      els.videoLinkWrap.hidden = false;
      els.videoDownloadLink.href = url;
    } else {
      els.videoLinkWrap.hidden = true;
      els.videoDownloadLink.href = "#";
    }
  }

  els.btnCreateVideo.addEventListener("click", async () => {
    const prompt = els.videoPrompt.value.trim();
    if (!prompt) {
      alert("Enter a video prompt.");
      return;
    }

    els.btnCreateVideo.disabled = true;
    els.btnSaveVideo.disabled = true;
    setStatus("Submitting…", "pending");
    setResponse("…");
    showVideoLink(null);

    const payload = {
      model: els.videoModel.value.trim() || "google/veo-3.1-lite",
      prompt,
      duration: Number(els.videoDuration.value) || 1,
      resolution: els.videoResolution.value,
      aspect_ratio: els.videoAspect.value,
    };

    const refImage = videoAttachments.find((a) => a.kind === "image");
    if (refImage?.dataUrl) {
      payload.input_reference = refImage.dataUrl;
      payload.image = refImage.dataUrl;
    }

    try {
      const data = await apiFetch("/videos", {
        method: "POST",
        body: payload,
      });

      const jobId = data?.id || data?.job_id || data?.data?.id || "";
      if (jobId) {
        els.videoJobId.value = jobId;
        els.btnCheckStatus.disabled = false;
      }

      lastVideoPayload = {
        type: "video_create",
        request: payload,
        response: data,
        display: pretty(data),
        jobId,
      };

      setResponse(lastVideoPayload.display);
      setStatus(jobId ? `Created · ${jobId}` : "Created", "ok");
      els.btnSaveVideo.disabled = false;
      showVideoLink(extractVideoUrl(data));

      addHistory({
        type: "video_create",
        prompt,
        model: payload.model,
        jobId,
        response: lastVideoPayload.display,
        raw: data,
      });
    } catch (err) {
      const detail = err.body ? pretty(err.body) : err.message;
      setResponse(detail);
      setStatus("Error", "error");
      lastVideoPayload = {
        type: "video_create",
        request: payload,
        response: err.body || { error: err.message },
        display: detail,
        error: true,
      };
      els.btnSaveVideo.disabled = false;
      addHistory({
        type: "video_create",
        prompt,
        model: payload.model,
        response: detail,
        error: true,
      });
    } finally {
      els.btnCreateVideo.disabled = false;
    }
  });

  els.btnCheckStatus.addEventListener("click", async () => {
    const jobId = els.videoJobId.value.trim();
    if (!jobId) {
      alert("Enter or create a job ID first.");
      return;
    }

    els.btnCheckStatus.disabled = true;
    setStatus("Checking…", "pending");

    try {
      const data = await apiFetch(`/videos/${encodeURIComponent(jobId)}`, {
        method: "GET",
      });

      lastVideoPayload = {
        type: "video_status",
        request: { jobId },
        response: data,
        display: pretty(data),
        jobId,
      };

      setResponse(lastVideoPayload.display);
      setStatus(String(data?.status || data?.state || "OK"), "ok");
      els.btnSaveVideo.disabled = false;
      showVideoLink(extractVideoUrl(data));

      addHistory({
        type: "video_status",
        jobId,
        response: lastVideoPayload.display,
        raw: data,
      });
    } catch (err) {
      const detail = err.body ? pretty(err.body) : err.message;
      setResponse(detail);
      setStatus("Error", "error");
      lastVideoPayload = {
        type: "video_status",
        request: { jobId },
        response: err.body || { error: err.message },
        display: detail,
        error: true,
      };
      els.btnSaveVideo.disabled = false;
      addHistory({
        type: "video_status",
        jobId,
        response: detail,
        error: true,
      });
    } finally {
      els.btnCheckStatus.disabled = !els.videoJobId.value.trim();
    }
  });

  els.videoJobId.addEventListener("input", () => {
    els.btnCheckStatus.disabled = !els.videoJobId.value.trim();
  });

  els.btnSaveVideo.addEventListener("click", () => {
    if (!lastVideoPayload) return;
    addHistory({
      type: lastVideoPayload.type || "video",
      prompt: lastVideoPayload.request?.prompt || "",
      jobId: lastVideoPayload.jobId || els.videoJobId.value.trim(),
      response: lastVideoPayload.display,
      raw: lastVideoPayload.response,
      savedManually: true,
    });
    setStatus("Saved to history", "ok");
  });

  function renderHistory() {
    const items = getHistory();
    if (!items.length) {
      els.historyList.innerHTML =
        '<p class="empty">No history yet.</p>';
      return;
    }

    els.historyList.innerHTML = items
      .slice(0, 8)
      .map((item) => {
        const title =
          item.type === "chat"
            ? "Chat"
            : item.type === "video_create"
              ? "Video create"
              : item.type === "video_status"
                ? "Video status"
                : item.type || "Entry";
        const preview = (item.prompt || item.jobId || "").slice(0, 80);
        const resp = String(item.response || "").slice(0, 160);
        const errClass = item.error ? " history-item-error" : "";
        return `
          <article class="history-item${errClass}">
            <header>
              <strong>${escapeHtml(title)}</strong>
              <time datetime="${item.ts}">${formatTs(item.ts)}</time>
            </header>
            ${preview ? `<p class="hist-prompt">${escapeHtml(preview)}</p>` : ""}
            <pre class="hist-response">${escapeHtml(resp)}</pre>
            <div class="hist-actions">
              <button type="button" class="btn btn-ghost btn-sm" data-action="view" data-id="${item.id}">View</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="delete" data-id="${item.id}">Delete</button>
            </div>
          </article>`;
      })
      .join("");
  }

  els.historyList.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    const items = getHistory();
    const item = items.find((x) => x.id === id);
    if (!item) return;

    if (action === "delete") {
      setHistory(items.filter((x) => x.id !== id));
      return;
    }
    if (action === "view") {
      const text =
        typeof item.response === "string"
          ? item.response
          : pretty(item.response || item);
      setResponse(text);
      setStatus(item.error ? "History · error" : "History", item.error ? "error" : "ok");
    }
  });

  els.btnClearHistory.addEventListener("click", () => {
    if (!confirm("Clear all history?")) return;
    setHistory([]);
  });

  els.btnDownloadLog.addEventListener("click", () => {
    const items = getHistory();
    const lines = items.map((item) =>
      [
        `===== ${item.ts} | ${item.type}${item.error ? " | ERROR" : ""} =====`,
        item.model ? `model: ${item.model}` : null,
        item.jobId ? `jobId: ${item.jobId}` : null,
        item.prompt ? `prompt: ${item.prompt}` : null,
        "response:",
        typeof item.response === "string"
          ? item.response
          : pretty(item.response),
        "",
      ]
        .filter((x) => x !== null)
        .join("\n")
    );

    const blob = new Blob(
      [lines.length ? lines.join("\n") : "# empty history\n"],
      { type: "text/plain;charset=utf-8" }
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `history-${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-")}.log`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTs(iso) {
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  }

  loadSettings();
  setMode("chat");
  els.btnCheckStatus.disabled = !els.videoJobId.value.trim();
})();
