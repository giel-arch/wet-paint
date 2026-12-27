import {
    buildPaintingPrompt,
    extractAssistantContent,
    MODEL,
    paintingShareText,
    parsePaintingPlan,
    STYLES,
    SYSTEM_PROMPT,
    styleById,
    validateSubject,
} from "./paint-logic.js";

const API_URL = "https://gen.pollinations.ai/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 60_000;

class AppError extends Error {
    constructor(code, message) {
        super(message);
        this.name = "AppError";
        this.code = code;
    }
}

const dom = {};
let apiKey = null;
let busy = false;
let plan = null;
let subject = "";
let currentStyle = STYLES[0].id;
let drawn = 0;
let playing = false;
let speed = 1;
let timer = null;
let context = null;
let toastTimer = null;

function byId(id) {
    return document.getElementById(id);
}

function cacheDom() {
    Object.assign(dom, {
        connectWrap: document.querySelector(".connect-wrap"),
        connectBanner: byId("connect-banner"),
        form: byId("paint-form"),
        subjectInput: byId("subject-input"),
        error: byId("form-error"),
        paintButton: byId("paint-button"),
        canvas: byId("canvas"),
        canvasWrap: document.querySelector(".canvas-wrap"),
        canvasEmpty: byId("canvas-empty"),
        canvasStatus: byId("canvas-status"),
        strokeCount: byId("stroke-count"),
        playButton: byId("play-button"),
        playIcon: byId("play-icon"),
        playLabel: byId("play-label"),
        restartButton: byId("restart-button"),
        speedButton: byId("speed-button"),
        speedLabel: byId("speed-label"),
        skipButton: byId("skip-button"),
        shareButton: byId("share-button"),
        artTitle: byId("art-title"),
        artMeta: byId("art-meta"),
        paletteCard: byId("palette-card"),
        paletteSwatches: byId("palette-swatches"),
        paletteNote: byId("palette-note"),
        toast: byId("toast"),
    });
}

function setError(message) {
    dom.error.hidden = !message;
    dom.error.textContent = message;
    if (message) dom.subjectInput.setAttribute("aria-invalid", "true");
    else dom.subjectInput.removeAttribute("aria-invalid");
}

function highlightConnect() {
    window.scrollTo({ top: 0, behavior: "smooth" });
    dom.connectWrap.classList.remove("pulse-attention");
    void dom.connectWrap.offsetWidth;
    dom.connectWrap.classList.add("pulse-attention");
    window.setTimeout(
        () => dom.connectWrap.classList.remove("pulse-attention"),
        1000,
    );
}

function renderConnection() {
    dom.connectBanner.hidden = Boolean(apiKey);
}

function setBusy(next) {
    busy = next;
    dom.paintButton.disabled = next;
    dom.paintButton.textContent = next
        ? "Planning the canvas…"
        : "Plan the painting →";
}

function setupCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    const width = Math.max(
        1,
        Math.round(rect.width * Math.min(window.devicePixelRatio || 1, 2)),
    );
    const height = Math.max(1, Math.round(width * 0.7));
    if (dom.canvas.width !== width || dom.canvas.height !== height) {
        dom.canvas.width = width;
        dom.canvas.height = height;
    }
    context = dom.canvas.getContext("2d");
    redraw();
}

function drawStroke(stroke, width, height) {
    if (!context) return;
    const x = (value) => (value / 100) * width;
    const y = (value) => (value / 100) * height;
    const scale = width / 1000;
    context.strokeStyle = stroke.color;
    context.fillStyle = stroke.color;
    context.lineWidth = Math.max(1, stroke.width * scale);
    context.lineCap = "round";
    context.lineJoin = "round";
    if (stroke.tool === "line") {
        context.beginPath();
        context.moveTo(x(stroke.x1), y(stroke.y1));
        context.lineTo(x(stroke.x2), y(stroke.y2));
        context.stroke();
    } else if (stroke.tool === "circle") {
        context.beginPath();
        context.arc(
            x(stroke.cx),
            y(stroke.cy),
            (stroke.r / 100) * width,
            0,
            Math.PI * 2,
        );
        if (stroke.filled) context.fill();
        else context.stroke();
    } else {
        const left = x(stroke.x);
        const top = y(stroke.y);
        const rectWidth = (stroke.w / 100) * width;
        const rectHeight = (stroke.h / 100) * height;
        if (stroke.filled) {
            context.fillRect(left, top, rectWidth, rectHeight);
        } else {
            context.strokeRect(left, top, rectWidth, rectHeight);
        }
    }
}

function redraw() {
    if (!context) return;
    const { width, height } = dom.canvas;
    context.clearRect(0, 0, width, height);
    context.fillStyle = plan?.background ?? "#f1e8d7";
    context.fillRect(0, 0, width, height);
    if (!plan) return;
    for (const stroke of plan.strokes.slice(0, drawn)) {
        drawStroke(stroke, width, height);
    }
}

function updateControls() {
    const hasPlan = Boolean(plan);
    const complete = hasPlan && drawn >= plan.strokes.length;
    dom.playButton.disabled = !hasPlan || busy || complete;
    dom.restartButton.disabled = !hasPlan || busy;
    dom.speedButton.disabled = !hasPlan || busy;
    dom.skipButton.disabled = !hasPlan || busy || complete;
    dom.shareButton.disabled = !hasPlan;
    dom.playLabel.textContent = playing ? "Pause" : "Play";
    dom.playIcon.textContent = playing ? "❚❚" : "▶";
    dom.speedLabel.textContent = `${speed}×`;
    dom.strokeCount.textContent = hasPlan
        ? `${drawn} / ${plan.strokes.length} strokes`
        : "0 strokes";
    dom.canvasStatus.classList.toggle("is-live", playing);
    dom.canvasStatus.classList.toggle("is-done", complete);
    if (!hasPlan) dom.canvasStatus.textContent = "Blank canvas";
    else if (playing) dom.canvasStatus.textContent = "Painting";
    else if (complete) dom.canvasStatus.textContent = "Finished";
    else dom.canvasStatus.textContent = "Paused";
}

function step() {
    timer = null;
    if (!plan || !playing) return;
    if (drawn >= plan.strokes.length) {
        playing = false;
        updateControls();
        return;
    }
    drawn += 1;
    const { width, height } = dom.canvas;
    drawStroke(plan.strokes[drawn - 1], width, height);
    updateControls();
    if (drawn >= plan.strokes.length) {
        playing = false;
        updateControls();
        return;
    }
    timer = window.setTimeout(step, Math.max(35, 120 / speed));
}

function startPlayback() {
    if (!plan) return;
    if (drawn >= plan.strokes.length) drawn = 0;
    redraw();
    playing = true;
    updateControls();
    window.clearTimeout(timer);
    timer = window.setTimeout(step, 90);
}

function pausePlayback() {
    playing = false;
    window.clearTimeout(timer);
    timer = null;
    updateControls();
}

function restartPlayback() {
    window.clearTimeout(timer);
    timer = null;
    drawn = 0;
    playing = false;
    redraw();
    updateControls();
    startPlayback();
}

function finishPlayback() {
    if (!plan) return;
    playing = false;
    window.clearTimeout(timer);
    timer = null;
    drawn = plan.strokes.length;
    redraw();
    updateControls();
}

function renderPalette() {
    if (!plan) {
        dom.paletteCard.hidden = true;
        return;
    }
    dom.paletteCard.hidden = false;
    dom.paletteSwatches.replaceChildren(
        ...plan.palette.map((color) => {
            const swatch = document.createElement("span");
            swatch.className = "palette-swatch";
            swatch.style.background = color;
            swatch.title = color;
            return swatch;
        }),
    );
    dom.paletteNote.textContent = `${plan.palette.length} colours · ${styleById(currentStyle).name} · ${plan.strokes.length} strokes planned.`;
}

function showPlan(nextPlan, nextSubject) {
    plan = nextPlan;
    subject = nextSubject;
    drawn = 0;
    playing = false;
    dom.canvasEmpty.hidden = true;
    dom.artTitle.textContent = plan.title;
    dom.artMeta.textContent = `${subject} · ${styleById(currentStyle).name}`;
    renderPalette();
    updateControls();
    startPlayback();
}

function errorDetail(payload) {
    const raw =
        payload?.error?.message ??
        payload?.message ??
        payload?.error_description;
    return typeof raw === "string" ? raw : "";
}

async function requestPlan(nextSubject) {
    if (!apiKey) {
        throw new AppError(
            "connect",
            "Connect Pollinations first — use Connect Pollinations in the header.",
        );
    }
    const options = {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            model: MODEL,
            max_tokens: 2200,
            temperature: 0.8,
            reasoning_effort: "low",
            response_format: { type: "json_object" },
            messages: [
                { role: "system", content: SYSTEM_PROMPT },
                {
                    role: "user",
                    content: buildPaintingPrompt(nextSubject, currentStyle),
                },
            ],
        }),
    };
    if (typeof AbortSignal.timeout === "function") {
        options.signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    }

    let response;
    try {
        response = await fetch(API_URL, options);
    } catch (error) {
        throw new AppError(
            "network",
            error?.name === "TimeoutError" || error?.name === "AbortError"
                ? "The painter took too long to plan. Try again."
                : "Could not reach Pollinations. Check your connection and try again.",
        );
    }

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        const detail = errorDetail(payload);
        if (response.status === 401 || response.status === 403) {
            throw new AppError(
                "auth",
                "Pollinations rejected this key. Disconnect and connect again.",
            );
        }
        if (response.status === 402) {
            throw new AppError(
                "balance",
                detail || "Not enough Pollinations balance for this request.",
            );
        }
        if (response.status === 429) {
            throw new AppError(
                "rate",
                detail ||
                    "Rate limited by Pollinations. Wait a moment and try again.",
            );
        }
        throw new AppError(
            "api",
            detail || `Pollinations returned HTTP ${response.status}.`,
        );
    }

    try {
        return parsePaintingPlan(extractAssistantContent(payload));
    } catch {
        throw new AppError(
            "invalid",
            "The painting plan was incomplete. Try the brush again.",
        );
    }
}

async function handlePaint(event) {
    event.preventDefault();
    if (busy) return;
    setError("");
    let nextSubject;
    try {
        nextSubject = validateSubject(dom.subjectInput.value);
    } catch (error) {
        setError(error.message);
        dom.subjectInput.focus();
        return;
    }
    if (!apiKey) {
        setError(
            "Connect Pollinations first — use Connect Pollinations in the header.",
        );
        highlightConnect();
        return;
    }

    dom.subjectInput.value = nextSubject;
    setBusy(true);
    dom.canvasStatus.textContent = "Planning";
    try {
        const nextPlan = await requestPlan(nextSubject);
        showPlan(nextPlan, nextSubject);
    } catch (error) {
        setError(error.message || "Something went wrong. Try again.");
        if (error.code === "connect") highlightConnect();
        updateControls();
    } finally {
        setBusy(false);
        updateControls();
    }
}

async function copyText(text) {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fall through to the older copy path.
    }
    try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const copied = document.execCommand("copy");
        area.remove();
        return copied;
    } catch {
        return false;
    }
}

async function handleShare() {
    if (!plan) return;
    const copied = await copyText(paintingShareText(subject, plan));
    showToast(
        copied
            ? "The painter's note is on your clipboard"
            : "Could not copy the note",
    );
}

function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.add("is-visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(
        () => dom.toast.classList.remove("is-visible"),
        2600,
    );
}

function setApiKey(key) {
    const next = typeof key === "string" && key.length > 0 ? key : null;
    if (next === apiKey) return;
    apiKey = next;
    renderConnection();
}

async function setupConnect() {
    try {
        await customElements.whenDefined("polli-connect");
        const widget = document.querySelector("polli-connect");
        if (!widget) return;
        const sync = () =>
            setApiKey(typeof widget.apiKey === "string" ? widget.apiKey : null);
        widget.addEventListener("change", sync);
        sync();
        let attempts = 0;
        const timer = window.setInterval(() => {
            attempts += 1;
            if (widget.apiKey) {
                sync();
                window.clearInterval(timer);
            } else if (attempts >= 20) {
                window.clearInterval(timer);
            }
        }, 250);
    } catch {
        // The connect script is optional until the visitor starts a painting.
    }
}

function bindEvents() {
    dom.form.addEventListener("submit", handlePaint);
    dom.subjectInput.addEventListener("input", () => {
        if (!dom.error.hidden) setError("");
    });
    for (const chip of document.querySelectorAll("[data-subject]")) {
        chip.addEventListener("click", () => {
            dom.subjectInput.value = chip.dataset.subject ?? "";
            setError("");
            dom.subjectInput.focus();
        });
    }
    for (const chip of document.querySelectorAll("[data-style]")) {
        chip.addEventListener("click", () => {
            currentStyle = chip.dataset.style ?? STYLES[0].id;
            for (const item of document.querySelectorAll("[data-style]")) {
                const active = item === chip;
                item.classList.toggle("is-active", active);
                item.setAttribute("aria-pressed", String(active));
            }
            if (plan) renderPalette();
        });
    }
    dom.playButton.addEventListener("click", () => {
        if (playing) pausePlayback();
        else startPlayback();
    });
    dom.restartButton.addEventListener("click", restartPlayback);
    dom.speedButton.addEventListener("click", () => {
        speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
        updateControls();
    });
    dom.skipButton.addEventListener("click", finishPlayback);
    dom.shareButton.addEventListener("click", handleShare);
    const observer = new ResizeObserver(() => setupCanvas());
    observer.observe(dom.canvasWrap);
}

function init() {
    cacheDom();
    bindEvents();
    renderConnection();
    updateControls();
    setupCanvas();
    setupConnect();
}

init();
