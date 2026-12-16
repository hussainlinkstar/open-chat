(() => {
  const STORAGE_KEY = "openchat_api_key";
  const STORAGE_BASE = "openchat_base_url";
  const STORAGE_HISTORY = "openchat_history";
  const STORAGE_LEFT = "openchat_left_w";
  const STORAGE_RIGHT = "openchat_right_w";
  const STORAGE_THEME = "openchat_theme";
  const MIN_LEFT = 160;
  const MAX_LEFT = 480;
  const MIN_RIGHT = 200;
  const MAX_RIGHT = 640;
  const MIN_CENTER = 260;
  const DEFAULT_LEFT = 240;
  const DEFAULT_RIGHT = 300;

  const $ = (id) => document.getElementById(id);

  const els = {
    shell: $("shell"),
    apiKey: $("apiKey"),
    baseUrl: $("baseUrl"),
    btnToggleToken: $("btnToggleToken"),
    btnTheme: $("btnTheme"),
    btnDownloadLog: $("btnDownloadLog"),
    btnClearHistory: $("btnClearHistory"),
    chatModel: $("chatModel"),
    chatTemp: $("chatTemp"),
    systemPrompt: $("systemPrompt"),
    chatPrompt: $("chatPrompt"),
    chatThread: $("chatThread"),
    chatTyping: $("chatTyping"),
    chatFiles: $("chatFiles"),
    btnAttachChat: $("btnAttachChat"),
    chatAttachList: $("chatAttachList"),
    btnSendChat: $("btnSendChat"),
    btnSaveChat: $("btnSaveChat"),
    btnClearChat: $("btnClearChat"),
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
    responseMeta: $("responseMeta"),
    responseBox: $("responseBox"),
    responseReasoning: $("responseReasoning"),
    responseReasoningBody: $("responseReasoningBody"),
    videoLinkWrap: $("videoLinkWrap"),
    videoDownloadLink: $("videoDownloadLink"),
    historyList: $("historyList"),
    apiLoading: $("apiLoading"),
    apiLoadingText: $("apiLoadingText"),
  };

  let lastChatPayload = null;
  let lastVideoPayload = null;
  let chatAttachments = [];
  let videoAttachments = [];
  /** @type {{role:string, content:any, display:string, images?:string[], error?:boolean, pending?:boolean}[]} */
  let conversation = [];

  const TEXT_EXT =
    /\.(txt|md|markdown|json|csv|js|ts|tsx|jsx|py|html|css|log|xml|yml|yaml|sql|sh|bat|ps1|env|ini|cfg|conf|rtf)$/i;
  const PDF_EXT = /\.pdf$/i;
  const DOCX_EXT = /\.docx$/i;
  const DOC_EXT = /\.doc$/i;

  function mimeFromName(name, fallback) {
    const n = name.toLowerCase();
    if (n.endsWith(".pdf")) return "application/pdf";
    if (n.endsWith(".docx"))
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    if (n.endsWith(".doc")) return "application/msword";
    if (n.endsWith(".png")) return "image/png";
    if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
    if (n.endsWith(".gif")) return "image/gif";
    if (n.endsWith(".webp")) return "image/webp";
    if (n.endsWith(".txt")) return "text/plain";
    if (n.endsWith(".json")) return "application/json";
    if (n.endsWith(".csv")) return "text/csv";
    return fallback || "application/octet-stream";
  }

  function ensureDataUrl(dataUrl, mime) {
    if (typeof dataUrl !== "string") return dataUrl;
    if (dataUrl.startsWith("data:") && mime && dataUrl.startsWith("data:application/octet-stream")) {
      return `data:${mime};base64,${dataUrl.split(",")[1] || ""}`;
    }
    if (!dataUrl.startsWith("data:") && mime) {
      return `data:${mime};base64,${dataUrl}`;
    }
    return dataUrl;
  }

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

  function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error("Read failed"));
      reader.readAsArrayBuffer(file);
    });
  }

  async function extractDocxText(file) {
    if (typeof mammoth === "undefined") return null;
    const buffer = await readFileAsArrayBuffer(file);
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    return (result && result.value ? result.value : "").trim();
  }

  function fileBadge(item) {
    if (item.kind === "image") return "";
    if (PDF_EXT.test(item.name)) return "PDF";
    if (DOCX_EXT.test(item.name)) return "DOCX";
    if (DOC_EXT.test(item.name)) return "DOC";
    const ext = item.name.includes(".")
      ? item.name.split(".").pop().toUpperCase().slice(0, 5)
      : "FILE";
    return ext || "FILE";
  }

  async function fileToAttachment(file) {
    const mime = mimeFromName(file.name, file.type || "application/octet-stream");
    const isImage =
      mime.startsWith("image/") ||
      /^image\//.test(file.type) ||
      /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name);
    const isText =
      !isImage &&
      (file.type.startsWith("text/") ||
        mime.startsWith("text/") ||
        TEXT_EXT.test(file.name));
    const isPdf = mime === "application/pdf" || PDF_EXT.test(file.name);
    const isDocx =
      DOCX_EXT.test(file.name) ||
      mime.includes("wordprocessingml");
    const isDoc = DOC_EXT.test(file.name) && !DOCX_EXT.test(file.name);

    if (isImage) {
      const dataUrl = ensureDataUrl(await readFileAsDataUrl(file), mime);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        type: mime,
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
        type: mime,
        kind: "text",
        size: file.size,
        text,
      };
    }

    // DOCX: extract text when possible, also keep binary for API file part
    if (isDocx) {
      let text = null;
      try {
        text = await extractDocxText(file);
      } catch {
        text = null;
      }
      const dataUrl = ensureDataUrl(await readFileAsDataUrl(file), mime);
      return {
        id: crypto.randomUUID(),
        name: file.name,
        type: mime,
        kind: "file",
        size: file.size,
        dataUrl,
        text: text || undefined,
      };
    }

    // PDF, DOC, and any other binary → OpenRouter file part
    const dataUrl = ensureDataUrl(await readFileAsDataUrl(file), mime);
    return {
      id: crypto.randomUUID(),
      name: file.name,
      type: mime,
      kind: "file",
      size: file.size,
      dataUrl,
      note: isPdf ? "pdf" : isDoc ? "doc" : "binary",
    };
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
            : `<em class="attach-badge">${escapeHtml(fileBadge(item))}</em>`;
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
    const files = attachments.filter((a) => a.kind === "file");

    let text = prompt || "Please review the attached file(s).";
    if (texts.length) {
      text += texts
        .map(
          (t) =>
            `\n\n--- Attached file: ${t.name} ---\n${String(t.text).slice(0, 100000)}`
        )
        .join("");
    }
    // DOCX extracted text as extra context
    files
      .filter((f) => f.text)
      .forEach((f) => {
        text += `\n\n--- Extracted text from ${f.name} ---\n${String(f.text).slice(0, 100000)}`;
      });

    const parts = [{ type: "text", text }];

    images.forEach((img) => {
      parts.push({
        type: "image_url",
        image_url: { url: img.dataUrl },
      });
    });

    files.forEach((f) => {
      parts.push({
        type: "file",
        file: {
          filename: f.name,
          file_data: f.dataUrl,
        },
      });
    });

    if (parts.length === 1) return parts[0].text;
    return parts;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function applyPanelWidths(leftPx, rightPx) {
    const shell = els.shell;
    const total = shell.clientWidth || window.innerWidth;
    const splitters = 12;
    let left = clamp(Math.round(leftPx), MIN_LEFT, MAX_LEFT);
    let right = clamp(Math.round(rightPx), MIN_RIGHT, MAX_RIGHT);
    const maxSide = Math.max(MIN_CENTER, total - splitters - MIN_CENTER);
    if (left + right > maxSide) {
      const scale = maxSide / (left + right);
      left = Math.max(MIN_LEFT, Math.floor(left * scale));
      right = Math.max(MIN_RIGHT, Math.floor(right * scale));
    }
    shell.style.setProperty("--left", `${left}px`);
    shell.style.setProperty("--right", `${right}px`);
    return { left, right };
  }

  function savePanelWidths() {
    const left = parseInt(getComputedStyle(els.shell).getPropertyValue("--left"), 10);
    const right = parseInt(getComputedStyle(els.shell).getPropertyValue("--right"), 10);
    if (!Number.isNaN(left)) localStorage.setItem(STORAGE_LEFT, String(left));
    if (!Number.isNaN(right)) localStorage.setItem(STORAGE_RIGHT, String(right));
  }

  function loadPanelWidths() {
    const left = parseInt(localStorage.getItem(STORAGE_LEFT) || DEFAULT_LEFT, 10);
    const right = parseInt(localStorage.getItem(STORAGE_RIGHT) || DEFAULT_RIGHT, 10);
    applyPanelWidths(
      Number.isNaN(left) ? DEFAULT_LEFT : left,
      Number.isNaN(right) ? DEFAULT_RIGHT : right
    );
  }

  function initPanelResize() {
    const splitLeft = $("splitLeft");
    const splitRight = $("splitRight");
    if (!splitLeft || !splitRight) return;

    let dragging = null;

    function onPointerDown(e, side) {
      e.preventDefault();
      const handle = side === "left" ? splitLeft : splitRight;
      dragging = {
        side,
        startX: e.clientX,
        startLeft: parseInt(getComputedStyle(els.shell).getPropertyValue("--left"), 10) || DEFAULT_LEFT,
        startRight: parseInt(getComputedStyle(els.shell).getPropertyValue("--right"), 10) || DEFAULT_RIGHT,
      };
      els.shell.classList.add("is-resizing");
      handle.classList.add("active");
      handle.setPointerCapture?.(e.pointerId);
    }

    function onPointerMove(e) {
      if (!dragging) return;
      const dx = e.clientX - dragging.startX;
      if (dragging.side === "left") {
        applyPanelWidths(dragging.startLeft + dx, dragging.startRight);
      } else {
        applyPanelWidths(dragging.startLeft, dragging.startRight - dx);
      }
    }

    function onPointerUp(e) {
      if (!dragging) return;
      splitLeft.classList.remove("active");
      splitRight.classList.remove("active");
      els.shell.classList.remove("is-resizing");
      dragging = null;
      savePanelWidths();
    }

    splitLeft.addEventListener("pointerdown", (e) => onPointerDown(e, "left"));
    splitRight.addEventListener("pointerdown", (e) => onPointerDown(e, "right"));
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);

    function onKeyResize(e, side) {
      const step = e.shiftKey ? 40 : 16;
      const left = parseInt(getComputedStyle(els.shell).getPropertyValue("--left"), 10) || DEFAULT_LEFT;
      const right = parseInt(getComputedStyle(els.shell).getPropertyValue("--right"), 10) || DEFAULT_RIGHT;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (side === "left") applyPanelWidths(left - step, right);
        else applyPanelWidths(left, right + step);
        savePanelWidths();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (side === "left") applyPanelWidths(left + step, right);
        else applyPanelWidths(left, right - step);
        savePanelWidths();
      } else if (e.key === "Home") {
        e.preventDefault();
        applyPanelWidths(DEFAULT_LEFT, DEFAULT_RIGHT);
        savePanelWidths();
      }
    }

    splitLeft.addEventListener("keydown", (e) => onKeyResize(e, "left"));
    splitRight.addEventListener("keydown", (e) => onKeyResize(e, "right"));

    splitLeft.addEventListener("dblclick", () => {
      applyPanelWidths(DEFAULT_LEFT, parseInt(getComputedStyle(els.shell).getPropertyValue("--right"), 10) || DEFAULT_RIGHT);
      savePanelWidths();
    });
    splitRight.addEventListener("dblclick", () => {
      applyPanelWidths(parseInt(getComputedStyle(els.shell).getPropertyValue("--left"), 10) || DEFAULT_LEFT, DEFAULT_RIGHT);
      savePanelWidths();
    });

    window.addEventListener("resize", () => {
      const left = parseInt(getComputedStyle(els.shell).getPropertyValue("--left"), 10) || DEFAULT_LEFT;
      const right = parseInt(getComputedStyle(els.shell).getPropertyValue("--right"), 10) || DEFAULT_RIGHT;
      applyPanelWidths(left, right);
    });
  }

  function applyTheme(theme) {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_THEME, next);
    if (els.btnTheme) {
      els.btnTheme.title =
        next === "dark" ? "Switch to light theme" : "Switch to dark theme";
      els.btnTheme.setAttribute(
        "aria-label",
        next === "dark" ? "Switch to light theme" : "Switch to dark theme"
      );
    }
  }

  function loadSettings() {
    const key = localStorage.getItem(STORAGE_KEY);
    const baseUrl = localStorage.getItem(STORAGE_BASE);
    if (key) els.apiKey.value = key;
    if (baseUrl) els.baseUrl.value = baseUrl;
    const savedTheme = localStorage.getItem(STORAGE_THEME);
    applyTheme(savedTheme || "dark");
    loadPanelWidths();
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

  function setLoading(on, message) {
    if (!els.apiLoading) return;
    if (on) {
      els.apiLoading.hidden = false;
      els.apiLoading.setAttribute("aria-busy", "true");
      if (els.apiLoadingText) {
        els.apiLoadingText.textContent = message || "Loading…";
      }
      els.shell.classList.add("is-loading");
      document.body.classList.add("api-pending");
    } else {
      els.apiLoading.hidden = true;
      els.apiLoading.setAttribute("aria-busy", "false");
      els.shell.classList.remove("is-loading");
      document.body.classList.remove("api-pending");
    }
  }

  function setStatus(text, kind) {
    els.responseStatus.textContent = text || "";
    els.responseStatus.className =
      "status" + (kind ? ` status-${kind}` : "");
    if (kind === "pending") {
      setLoading(true, text || "Loading…");
    } else {
      setLoading(false);
    }
  }

  function clearResponseExtras() {
    if (els.responseMeta) {
      els.responseMeta.hidden = true;
      els.responseMeta.textContent = "";
    }
    if (els.responseReasoning) {
      els.responseReasoning.hidden = true;
      els.responseReasoning.open = false;
    }
    if (els.responseReasoningBody) {
      els.responseReasoningBody.innerHTML = "";
    }
  }

  /** Pull human-readable answer out of OpenRouter / OpenAI-style payloads. */
  function extractAssistantReply(data) {
    if (data == null) return { answer: "", reasoning: "", meta: null };

    if (typeof data === "string") {
      const trimmed = data.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          return extractAssistantReply(JSON.parse(trimmed));
        } catch {
          return { answer: data, reasoning: "", meta: null };
        }
      }
      return { answer: data, reasoning: "", meta: null };
    }

    if (typeof data !== "object") {
      return { answer: String(data), reasoning: "", meta: null };
    }

    // Error shapes
    if (data.error) {
      const msg =
        data.error.message ||
        data.error.code ||
        (typeof data.error === "string" ? data.error : pretty(data.error));
      return { answer: msg, reasoning: "", meta: null, error: true };
    }

    const choice = data.choices?.[0];
    const message = choice?.message || choice?.delta || {};
    let answer =
      message.content ??
      choice?.text ??
      data.output_text ??
      data.response ??
      "";

    if (Array.isArray(answer)) {
      answer = answer
        .map((part) => {
          if (typeof part === "string") return part;
          if (part?.type === "text") return part.text || "";
          return "";
        })
        .filter(Boolean)
        .join("\n");
    }

    if (answer && typeof answer !== "string") {
      answer = pretty(answer);
    }

    const reasoning =
      (typeof message.reasoning === "string" && message.reasoning) ||
      (typeof message.reasoning_content === "string" &&
        message.reasoning_content) ||
      (Array.isArray(message.reasoning_details) &&
        message.reasoning_details
          .map((d) => d?.text || d?.content || "")
          .filter(Boolean)
          .join("\n\n")) ||
      "";

    // If model only returned reasoning, show a short note + use reasoning as fallback
    if (!String(answer || "").trim() && reasoning) {
      answer =
        "_Model returned reasoning only — final answer was empty. See reasoning below._";
    }

    // Still nothing useful — don't dump giant JSON; show a short summary
    if (!String(answer || "").trim()) {
      if (data.id || data.model) {
        answer = `_No text content in this response._\n\nModel: \`${data.model || "—"}\`\nID: \`${data.id || "—"}\``;
      } else {
        answer = "_Empty response._";
      }
    }

    const usage = data.usage || {};
    const meta = {
      model: data.model || data.provider || "",
      id: data.id || "",
      tokens: usage.total_tokens || null,
      finish: choice?.finish_reason || choice?.native_finish_reason || "",
    };

    return { answer: String(answer), reasoning: String(reasoning || ""), meta };
  }

  function isChatCompletion(data) {
    return (
      data &&
      typeof data === "object" &&
      Array.isArray(data.choices) &&
      data.choices.length > 0
    );
  }

  function setResponse(textOrData, options = {}) {
    clearResponseExtras();

    if (textOrData == null || textOrData === "" || textOrData === "—") {
      els.responseBox.textContent = "—";
      return;
    }
    if (textOrData === "…") {
      els.responseBox.textContent = "…";
      return;
    }

    let payload = textOrData;
    if (typeof textOrData === "string") {
      const trimmed = textOrData.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (isChatCompletion(parsed) || parsed.error) {
            payload = parsed;
          }
        } catch {
          /* keep string */
        }
      }
    }

    if (isChatCompletion(payload) || (payload && payload.error)) {
      const extracted = extractAssistantReply(payload);
      const answer = options.answerOverride || extracted.answer;
      const reasoning = options.reasoning ?? extracted.reasoning;
      const meta = options.meta || extracted.meta;

      els.responseBox.innerHTML = renderMarkdown(answer);

      if (meta && (meta.model || meta.tokens)) {
        const bits = [];
        if (meta.model) bits.push(meta.model);
        if (meta.tokens != null) bits.push(`${meta.tokens} tokens`);
        if (meta.finish) bits.push(meta.finish);
        els.responseMeta.hidden = false;
        els.responseMeta.textContent = bits.join(" · ");
      }

      if (reasoning && String(reasoning).trim()) {
        els.responseReasoning.hidden = false;
        els.responseReasoningBody.innerHTML = renderMarkdown(reasoning);
      }
      return;
    }

    // Plain markdown / video JSON / other text
    if (typeof payload === "string") {
      els.responseBox.innerHTML = renderMarkdown(payload);
      return;
    }

    els.responseBox.innerHTML = renderMarkdown(
      "```json\n" + pretty(payload) + "\n```"
    );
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
      const cfg = block.getAttribute("data-config");
      const show =
        mode === "history" ? false : cfg === mode;
      block.hidden = !show;
    });

    els.shell.classList.remove(
      "mode-chat",
      "mode-video",
      "mode-history",
      "mode-settings"
    );
    els.shell.classList.add(`mode-${mode}`);

    if (mode === "history") renderHistory();
  }

  function displayTextFromContent(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .map((part) => {
          if (typeof part === "string") return part;
          if (part?.type === "text") return part.text || "";
          if (part?.type === "image_url") return "[image]";
          return "";
        })
        .filter(Boolean)
        .join("\n");
    }
    return pretty(content);
  }

  function renderMarkdown(text) {
    const raw = String(text || "");
    if (typeof marked === "undefined") {
      return `<p>${escapeHtml(raw)}</p>`;
    }
    if (marked.setOptions) {
      marked.setOptions({
        gfm: true,
        breaks: true,
      });
    }
    const html =
      typeof marked.parse === "function" ? marked.parse(raw) : marked(raw);
    if (typeof DOMPurify !== "undefined") {
      return DOMPurify.sanitize(html, {
        USE_PROFILES: { html: true },
      });
    }
    return html;
  }

  function renderChatThread() {
    if (!conversation.length) {
      els.chatThread.innerHTML =
        '<p class="chat-empty"><svg class="icon"><use href="#i-spark"></use></svg> Send a message to start</p>';
      return;
    }

    els.chatThread.innerHTML = conversation
      .map((msg) => {
        const role = msg.role === "assistant" ? "assistant" : "user";
        const err = msg.error ? " msg-error" : "";
        const pending = msg.pending ? " msg-pending" : "";
        const images = (msg.images || [])
          .map((src) => `<img src="${src}" alt="" />`)
          .join("");
        const meta = images ? `<div class="msg-meta">${images}</div>` : "";
        const body =
          role === "assistant" && !msg.pending
            ? `<div class="md">${renderMarkdown(msg.display || "")}</div>`
            : escapeHtml(msg.display || "");
        return `<div class="msg msg-${role}${err}${pending}">
          <div class="msg-bubble">${body}${meta}</div>
        </div>`;
      })
      .join("");

    els.chatThread.scrollTop = els.chatThread.scrollHeight;
  }

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => setMode(btn.dataset.mode));
  });

  if (els.btnTheme) {
    els.btnTheme.addEventListener("click", () => {
      const current =
        document.documentElement.getAttribute("data-theme") || "dark";
      applyTheme(current === "dark" ? "light" : "dark");
    });
  }

  els.btnToggleToken.addEventListener("click", () => {
    const show = els.apiKey.type === "password";
    els.apiKey.type = show ? "text" : "password";
    const eye = els.btnToggleToken.querySelector(".icon-eye");
    const eyeOff = els.btnToggleToken.querySelector(".icon-eye-off");
    if (eye && eyeOff) {
      eye.hidden = show;
      eyeOff.hidden = !show;
    }
    els.btnToggleToken.title = show ? "Hide token" : "Show token";
    els.btnToggleToken.setAttribute(
      "aria-label",
      show ? "Hide token" : "Show token"
    );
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

  async function sendChat() {
    const prompt = els.chatPrompt.value.trim();
    if (!prompt && !chatAttachments.length) {
      alert("Enter a prompt or attach a file.");
      return;
    }

    const userContent = buildChatUserContent(
      prompt || "Please review the attached file(s).",
      chatAttachments
    );
    const attachNames = chatAttachments.map((a) => a.name);
    const imageUrls = chatAttachments
      .filter((a) => a.kind === "image")
      .map((a) => a.dataUrl);

    conversation.push({
      role: "user",
      content: userContent,
      display: displayTextFromContent(userContent),
      images: imageUrls,
    });
    conversation.push({
      role: "assistant",
      content: "",
      display: "…",
      pending: true,
    });
    renderChatThread();

    els.chatPrompt.value = "";
    chatAttachments = [];
    renderAttachList(els.chatAttachList, chatAttachments, removeChatAttach);

    els.btnSendChat.disabled = true;
    els.btnSaveChat.disabled = true;
    els.chatTyping.hidden = false;
    setResponse("…");
    setStatus("Sending…", "pending");
    showVideoLink(null);

    const payload = {
      model: els.chatModel.value.trim() || "openrouter/free",
      messages: [
        {
          role: "system",
          content:
            els.systemPrompt.value.trim() || "You are a helpful assistant.",
        },
        ...conversation
          .filter((m) => !m.pending && !m.error)
          .map((m) => ({ role: m.role, content: m.content })),
      ],
      temperature: Number(els.chatTemp.value) || 0.7,
    };

    try {
      const data = await apiFetch("/chat/completions", {
        method: "POST",
        body: payload,
      });

      const extracted = extractAssistantReply(data);
      const display = extracted.answer;

      conversation = conversation.filter((m) => !m.pending);
      conversation.push({
        role: "assistant",
        content: display,
        display,
      });
      renderChatThread();
      setResponse(data);
      setStatus("OK", "ok");

      lastChatPayload = {
        type: "chat",
        request: payload,
        response: data,
        display,
      };
      els.btnSaveChat.disabled = false;

      addHistory({
        type: "chat",
        prompt: prompt || "(attachment only)",
        attachments: attachNames,
        model: payload.model || data.model,
        response: display,
        raw: data,
      });
    } catch (err) {
      const detail = err.body
        ? extractAssistantReply(err.body).answer || pretty(err.body)
        : err.message;
      conversation = conversation.filter((m) => !m.pending);
      conversation.push({
        role: "assistant",
        content: detail,
        display: detail,
        error: true,
      });
      renderChatThread();
      setResponse(err.body || detail);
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
      els.chatTyping.hidden = true;
    }
  }

  els.btnSendChat.addEventListener("click", () => sendChat());

  els.chatPrompt.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
    }
  });

  els.btnClearChat.addEventListener("click", () => {
    if (conversation.length && !confirm("Clear this chat?")) return;
    conversation = [];
    lastChatPayload = null;
    els.btnSaveChat.disabled = true;
    renderChatThread();
  });

  els.btnSaveChat.addEventListener("click", () => {
    if (!lastChatPayload) return;
    addHistory({
      type: "chat",
      prompt: conversation
        .filter((m) => m.role === "user")
        .map((m) => m.display)
        .join("\n---\n"),
      model: lastChatPayload.request?.model,
      response: lastChatPayload.display,
      raw: lastChatPayload.response,
      savedManually: true,
    });
    els.chatTyping.hidden = false;
    els.chatTyping.textContent = "saved";
    els.chatTyping.className = "status status-ok";
    setTimeout(() => {
      els.chatTyping.hidden = true;
      els.chatTyping.textContent = "typing…";
      els.chatTyping.className = "status";
    }, 1200);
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
              <button type="button" class="btn btn-ghost btn-sm" data-action="view" data-id="${item.id}">
                <svg class="icon"><use href="#i-eye"></use></svg> View
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="delete" data-id="${item.id}">
                <svg class="icon"><use href="#i-trash"></use></svg> Delete
              </button>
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
      if (item.raw && isChatCompletion(item.raw)) {
        setResponse(item.raw);
      } else {
        setResponse(item.response || item.raw || item);
      }
      setStatus(
        item.error ? "History · error" : "History",
        item.error ? "error" : "ok"
      );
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
  initPanelResize();
  setMode("chat");
  els.btnCheckStatus.disabled = !els.videoJobId.value.trim();
})();
