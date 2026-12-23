import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { currentMainModel, loadMainModel, DEFAULT_MAIN_MODEL } from "./main-model.js";
import { desiredModels } from "./client.js";

const CHOICE = { model: "new:latest", previous: ["qwen4:latest", "qwen3.8:latest"] };

test("loadMainModel: the center's choice; null when missing, garbled or empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "eds-tui-main-model-"));
  const path = join(dir, "main_model.json");
  try {
    assert.equal(loadMainModel(path), null);
    for (const bad of ["{", "null", "[]", '{"model": ""}', '{"model": 3}']) {
      writeFileSync(path, bad);
      assert.equal(loadMainModel(path), null, bad);
    }
    writeFileSync(path, JSON.stringify({ ...CHOICE, at: 1 }));
    assert.deepEqual(loadMainModel(path), CHOICE);
    writeFileSync(path, '{"model": "new:latest", "previous": "x"}');
    assert.deepEqual(loadMainModel(path), { model: "new:latest", previous: [] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("currentMainModel: follows the center, also from an rc file's older main model; someone's own pick wins", () => {
  assert.equal(currentMainModel(undefined, CHOICE), "new:latest");
  assert.equal(currentMainModel(" ", CHOICE), "new:latest");
  assert.equal(currentMainModel("qwen4:latest", CHOICE), "new:latest", "the one it replaced");
  assert.equal(currentMainModel("qwen3-coder:30b", CHOICE), "qwen3-coder:30b");
  assert.equal(currentMainModel(undefined, null), DEFAULT_MAIN_MODEL);
  assert.equal(currentMainModel("qwen3.8:latest", null), DEFAULT_MAIN_MODEL, "a retired one, without a center");
  assert.equal(currentMainModel("qwen4:latest", { model: "qwen4:latest", previous: ["new:latest"] }), "qwen4:latest", "switched back");
});

test("desiredModels: main and small follow the center's choice", () => {
  assert.deepEqual(desiredModels({}, CHOICE), { main: "new:latest", small: "new:latest" });
  assert.deepEqual(desiredModels({ EDS_TUI_MODEL: "qwen3.8:latest", EDS_TUI_SMALL_MODEL: "qwen3.8:latest" }, CHOICE), { main: "new:latest", small: "new:latest" });
  assert.deepEqual(desiredModels({ EDS_TUI_SMALL_MODEL: "helper" }, CHOICE), { main: "new:latest", small: "helper" });
});
