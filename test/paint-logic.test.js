import assert from "node:assert/strict";
import test from "node:test";
import {
    buildPaintingPrompt,
    extractAssistantContent,
    MAX_STROKES,
    MIN_STROKES,
    paintingShareText,
    parsePaintingPlan,
    STYLES,
    SUBJECT_MAX,
    styleById,
    validateSubject,
} from "../paint-logic.js";

const line = {
    tool: "line",
    color: "#d95d39",
    width: 6,
    x1: 10,
    y1: 20,
    x2: 80,
    y2: 40,
};
const circle = {
    tool: "circle",
    color: "#f2b84b",
    width: 4,
    cx: 50,
    cy: 30,
    r: 8,
    filled: true,
};
const rect = {
    tool: "rect",
    color: "#1b3a4b",
    width: 2,
    x: 5,
    y: 60,
    w: 90,
    h: 30,
    filled: true,
};

function plan(overrides = {}) {
    return {
        title: "A lighthouse in a storm",
        background: "#15293b",
        palette: ["#f4e3c1", "#d95d39", "#8fb3c9", "#f2b84b"],
        strokes: Array.from({ length: 24 }, (_, index) =>
            index % 3 === 0 ? line : index % 3 === 1 ? circle : rect,
        ),
        ...overrides,
    };
}

test("validateSubject trims, collapses whitespace and enforces the limit", () => {
    assert.equal(
        validateSubject("  a lighthouse\nin a storm  "),
        "a lighthouse in a storm",
    );
    assert.throws(() => validateSubject("a"), /something to paint/);
    assert.throws(
        () => validateSubject("a".repeat(SUBJECT_MAX + 1)),
        /80 characters or fewer/,
    );
});

test("styleById falls back to the first style", () => {
    assert.equal(styleById("ink").name, "Loose ink");
    assert.equal(styleById("unknown"), STYLES[0]);
});

test("buildPaintingPrompt includes the subject, style and JSON instruction", () => {
    const prompt = buildPaintingPrompt("a lighthouse in a storm", "ink");
    assert.match(prompt, /a lighthouse in a storm/);
    assert.match(prompt, /Loose ink/);
    assert.match(prompt, /JSON object only/);
});

test("extractAssistantContent reads string and multipart content", () => {
    assert.equal(
        extractAssistantContent({ choices: [{ message: { content: "hi" } }] }),
        "hi",
    );
    assert.equal(
        extractAssistantContent({
            choices: [
                { message: { content: [{ text: "hi " }, { text: "there" }] } },
            ],
        }),
        "hi there",
    );
    assert.equal(extractAssistantContent(null), "");
});

test("parsePaintingPlan maps all three tools and the palette", () => {
    const parsed = parsePaintingPlan(JSON.stringify(plan()));
    assert.equal(parsed.title, "A lighthouse in a storm");
    assert.equal(parsed.background, "#15293b");
    assert.deepEqual(parsed.palette, [
        "#f4e3c1",
        "#d95d39",
        "#8fb3c9",
        "#f2b84b",
    ]);
    assert.equal(parsed.strokes.length, 24);
    assert.equal(parsed.strokes[0].tool, "line");
    assert.equal(parsed.strokes[1].tool, "circle");
    assert.equal(parsed.strokes[2].tool, "rect");
    assert.equal(parsed.strokes[1].filled, true);
});

test("parsePaintingPlan accepts fenced JSON and expands short hex", () => {
    const value = plan({ background: "#123", palette: ["#abc", "#def"] });
    const parsed = parsePaintingPlan(
        `\`\`\`json\n${JSON.stringify(value)}\n\`\`\``,
    );
    assert.equal(parsed.background, "#112233");
    assert.deepEqual(parsed.palette, ["#aabbcc", "#ddeeff"]);
});

test("parsePaintingPlan clamps coordinates, widths and radii", () => {
    const value = plan({
        strokes: Array.from({ length: 20 }, () => ({
            tool: "circle",
            color: "#fff",
            width: 200,
            cx: 500,
            cy: -40,
            r: 999,
            filled: false,
        })),
    });
    const parsed = parsePaintingPlan(JSON.stringify(value));
    const stroke = parsed.strokes[0];
    assert.equal(stroke.cx, 100);
    assert.equal(stroke.cy, 0);
    assert.equal(stroke.r, 50);
    assert.equal(stroke.width, 24);
    assert.equal(stroke.color, "#ffffff");
    assert.equal(stroke.filled, false);
});

test("parsePaintingPlan drops unknown strokes and rejects too few", () => {
    const value = plan({
        strokes: [
            ...Array.from({ length: MIN_STROKES - 1 }, () => line),
            { tool: "triangle" },
            null,
        ],
    });
    assert.throws(
        () => parsePaintingPlan(JSON.stringify(value)),
        /not enough strokes/,
    );
});

test("parsePaintingPlan caps the stroke list and requires a palette", () => {
    const value = plan({
        strokes: Array.from({ length: MAX_STROKES + 20 }, () => line),
    });
    assert.equal(
        parsePaintingPlan(JSON.stringify(value)).strokes.length,
        MAX_STROKES,
    );
    assert.throws(
        () => parsePaintingPlan(JSON.stringify(plan({ palette: [] }))),
        /missing palette/,
    );
});

test("parsePaintingPlan rejects arrays, empty responses and missing strokes", () => {
    assert.throws(() => parsePaintingPlan("[]"), /not an object/);
    assert.throws(() => parsePaintingPlan(""), /empty response/);
    assert.throws(
        () => parsePaintingPlan(JSON.stringify(plan({ strokes: [] }))),
        /not enough strokes/,
    );
});

test("paintingShareText includes the subject, title and stroke count", () => {
    const parsed = parsePaintingPlan(JSON.stringify(plan()));
    const text = paintingShareText("a lighthouse in a storm", parsed);
    assert.match(text, /Wet Paint — a lighthouse in a storm/);
    assert.match(text, /"A lighthouse in a storm" · 24 strokes/);
    assert.match(text, /#f4e3c1/);
});
