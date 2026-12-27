// Captures docs/wet-paint.png with Playwright.
//
// The app runs unchanged. The painting plan is a fixture, and the account
// endpoints are stubbed so the connect widget shows its signed-in state without
// needing a secret in CI.
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const port = Number(process.env.SCREENSHOT_PORT || 4175);
const baseUrl = `http://127.0.0.1:${port}/`;
const previewToken = "sk_screenshot_preview";
const subject = "A lighthouse in a storm";
const palette = ["#f4e3c1", "#d95d39", "#8fb3c9", "#f2b84b", "#1b3a4b"];

function line(x1, y1, x2, y2, color, width = 4) {
    return { tool: "line", color, width, x1, y1, x2, y2 };
}
function rect(x, y, w, h, color, filled = true, width = 3) {
    return { tool: "rect", color, width, x, y, w, h, filled };
}
function circle(cx, cy, r, color, filled = true, width = 3) {
    return { tool: "circle", color, width, cx, cy, r, filled };
}

const plan = {
    title: "The light keeps its shift",
    background: "#15293b",
    palette,
    strokes: [
        rect(0, 62, 100, 38, "#1b3a4b"),
        rect(46, 24, 10, 44, "#f4e3c1"),
        rect(46, 32, 10, 7, "#d95d39"),
        rect(46, 48, 10, 7, "#d95d39"),
        rect(44, 20, 14, 5, "#d95d39"),
        circle(51, 18, 3, "#f2b84b"),
        line(54, 19, 95, 9, "#f2b84b", 5),
        line(54, 21, 95, 31, "#f2b84b", 5),
        line(54, 20, 95, 20, "#f2b84b", 3),
        circle(82, 16, 5, "#f4e3c1"),
        line(4, 70, 22, 70, "#8fb3c9", 3),
        line(26, 76, 47, 76, "#8fb3c9", 3),
        line(52, 72, 74, 72, "#8fb3c9", 3),
        line(78, 79, 98, 79, "#8fb3c9", 3),
        line(10, 85, 34, 85, "#8fb3c9", 3),
        line(40, 91, 63, 91, "#8fb3c9", 3),
        line(68, 86, 92, 86, "#8fb3c9", 3),
        line(0, 97, 19, 97, "#8fb3c9", 3),
        line(24, 66, 24, 94, "#8fb3c9", 2),
        line(31, 61, 31, 90, "#8fb3c9", 2),
        line(38, 64, 38, 96, "#8fb3c9", 2),
        line(64, 62, 64, 93, "#8fb3c9", 2),
        line(72, 66, 72, 97, "#8fb3c9", 2),
        line(88, 61, 88, 90, "#8fb3c9", 2),
        rect(0, 88, 18, 12, "#1b3a4b"),
        rect(79, 90, 21, 10, "#1b3a4b"),
        circle(12, 84, 8, "#1b3a4b"),
        circle(86, 86, 7, "#1b3a4b"),
        line(20, 14, 26, 14, "#f4e3c1", 2),
        line(26, 14, 22, 18, "#f4e3c1", 2),
        line(68, 28, 73, 28, "#f4e3c1", 2),
        line(73, 28, 70, 31, "#f4e3c1", 2),
        line(8, 38, 14, 38, "#f4e3c1", 2),
        line(14, 38, 11, 41, "#f4e3c1", 2),
    ],
};

function startServer() {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["scripts/serve.mjs"], {
            cwd: root,
            env: { ...process.env, PORT: String(port) },
            stdio: ["ignore", "pipe", "inherit"],
        });
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error("Static server did not start in time"));
        }, 10_000);
        child.stdout.on("data", (chunk) => {
            if (String(chunk).includes("preview")) {
                clearTimeout(timer);
                resolve(child);
            }
        });
        child.on("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`Static server exited early with code ${code}`));
        });
    });
}

const server = await startServer();
const launchOptions = {};
if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE) {
    launchOptions.executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
}
if (process.env.SCREENSHOT_NO_SANDBOX === "1") {
    launchOptions.chromiumSandbox = false;
    launchOptions.args = [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
    ];
}
const browser = await chromium.launch(launchOptions);
const pageErrors = [];
const externalRequests = [];
let chatCalls = 0;

try {
    const context = await browser.newContext({
        viewport: { width: 1600, height: 900 },
        deviceScaleFactor: 1,
        colorScheme: "dark",
    });
    const page = await context.newPage();

    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("console", (message) => {
        if (message.type() === "error") pageErrors.push(message.text());
    });
    page.on("request", (request) => {
        const url = request.url();
        if (!url.startsWith(baseUrl)) externalRequests.push(url);
    });

    await page.addInitScript((token) => {
        sessionStorage.setItem("polli::token", token);
    }, previewToken);

    await page.route(
        "https://gen.pollinations.ai/v1/chat/completions",
        async (route) => {
            chatCalls += 1;
            const request = route.request();
            const body = request.postDataJSON();
            const authorization = request.headers().authorization || "";
            const messages = Array.isArray(body.messages) ? body.messages : [];
            const prompt = messages[1]?.content ?? "";
            const valid =
                request.method() === "POST" &&
                authorization === `Bearer ${previewToken}` &&
                body.model === "openai/gpt-5.4-nano" &&
                body.response_format?.type === "json_object" &&
                messages.length === 2 &&
                messages[0].role === "system" &&
                messages[1].role === "user" &&
                prompt.includes(subject);
            if (!valid) {
                await route.fulfill({
                    status: 400,
                    contentType: "application/json",
                    body: JSON.stringify({
                        error: { message: "Bad fixture request" },
                    }),
                });
                return;
            }
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({
                    id: "chatcmpl_screenshot_preview",
                    object: "chat.completion",
                    model: "openai/gpt-5.4-nano",
                    choices: [
                        {
                            index: 0,
                            message: {
                                role: "assistant",
                                content: JSON.stringify(plan),
                            },
                            finish_reason: "stop",
                        },
                    ],
                    usage: {
                        prompt_tokens: 420,
                        completion_tokens: 1200,
                        total_tokens: 1620,
                    },
                }),
            });
        },
    );

    await page.route(
        "https://enter.pollinations.ai/api/account/**",
        async (route) => {
            const pathname = new URL(route.request().url()).pathname;
            let payload = {};
            if (pathname.endsWith("/profile")) {
                payload = {
                    name: "giel-arch",
                    githubUsername: "giel-arch",
                    image: null,
                };
            } else if (pathname.endsWith("/key")) {
                payload = {
                    id: "key_screenshot_preview",
                    pollenBudget: 0.5,
                    permissions: {
                        models: ["openai/gpt-5.4-nano"],
                    },
                };
            } else if (pathname.endsWith("/balance")) {
                payload = {
                    accountBalance: { paid: 0.25, tier: 0.33 },
                };
            }
            await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify(payload),
            });
        },
    );

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(
        (token) =>
            document.querySelector("polli-connect")?.apiKey === token &&
            document.getElementById("connect-banner")?.hidden === true,
        previewToken,
        { timeout: 20_000 },
    );

    await page.fill("#subject-input", subject);
    await page.click("#paint-button");
    await page.waitForFunction(
        () =>
            document.getElementById("canvas-status")?.textContent ===
            "Finished",
        null,
        { timeout: 20_000 },
    );
    if (
        (await page.textContent("#stroke-count")).trim() !==
        `${plan.strokes.length} / ${plan.strokes.length} strokes`
    ) {
        throw new Error("Unfinished canvas");
    }
    const inked = await page.evaluate(() => {
        const canvas = document.getElementById("canvas");
        const context = canvas.getContext("2d");
        const data = context.getImageData(
            0,
            0,
            canvas.width,
            canvas.height,
        ).data;
        let count = 0;
        for (let index = 0; index < data.length; index += 4) {
            if (
                !(
                    data[index] === 21 &&
                    data[index + 1] === 41 &&
                    data[index + 2] === 59
                )
            )
                count += 1;
        }
        return count;
    });
    if (inked < 1000) throw new Error(`Canvas looks blank: ${inked}`);

    await page.evaluate(() => {
        const studio = document.querySelector(".studio");
        window.scrollTo({
            top: studio.getBoundingClientRect().top + window.scrollY - 92,
            behavior: "instant",
        });
    });
    await page.waitForTimeout(1200);
    await mkdir(new URL("../docs/", import.meta.url), { recursive: true });
    await page.screenshot({
        path: fileURLToPath(new URL("../docs/wet-paint.png", import.meta.url)),
        type: "png",
    });

    console.log("Subject:", subject);
    console.log("Strokes:", plan.strokes.length);
    console.log("Chat calls:", chatCalls);
    console.log(
        "External requests:",
        [...new Set(externalRequests.map((url) => new URL(url).host))].join(
            ", ",
        ),
    );
    if (chatCalls !== 1)
        throw new Error(`Expected 1 chat call, got ${chatCalls}`);
    if (pageErrors.length > 0) {
        throw new Error(`Page errors:\n${pageErrors.join("\n")}`);
    }
} finally {
    await browser.close();
    server.kill();
}
