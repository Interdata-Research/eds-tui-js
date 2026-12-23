import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canInstall, installPrefix, resolveRepoUrl, upgradeRequest, DEFAULT_REPO_URL } from "./upgrade.js";

test("resolveRepoUrl: no argument means this project's GitHub repo", () => {
  assert.equal(resolveRepoUrl(undefined), DEFAULT_REPO_URL);
  assert.equal(resolveRepoUrl("  "), DEFAULT_REPO_URL);
});

test("resolveRepoUrl: owner/repo shorthand expands to a GitHub clone URL", () => {
  assert.equal(resolveRepoUrl("someone/eds-tui-js"), "https://github.com/someone/eds-tui-js.git");
  assert.equal(resolveRepoUrl("someone/eds-tui-js.git"), "https://github.com/someone/eds-tui-js.git");
});

test("resolveRepoUrl: full URLs and local paths are passed through unchanged", () => {
  assert.equal(resolveRepoUrl("https://github.com/x/y"), "https://github.com/x/y");
  assert.equal(resolveRepoUrl("git@github.com:x/y.git"), "git@github.com:x/y.git");
  assert.equal(resolveRepoUrl("/home/me/eds-tui-js"), "/home/me/eds-tui-js");
  assert.equal(resolveRepoUrl("./eds-tui-js"), "./eds-tui-js");
  assert.equal(resolveRepoUrl("../x"), "../x");
});

test("upgradeRequest: --upgrade, --github-upgrade and a bare `upgrade` all mean GitHub", () => {
  for (const a of [["--upgrade"], ["--github-upgrade"], ["upgrade"], ["--github-upgrade", "--fast"]]) assert.deepEqual(upgradeRequest(a), {});
  assert.deepEqual(upgradeRequest(["--github-upgrade", "me/fork"]), { repo: "me/fork" });
  assert.equal(upgradeRequest([]), undefined);
  assert.equal(upgradeRequest(["--continue"]), undefined);
});

test("installPrefix: the npm prefix of the copy that is running", () => {
  assert.equal(installPrefix("/usr/lib/node_modules/eds-tui"), "/usr");
  assert.equal(installPrefix("/home/me/.nvm/versions/node/v24.21.0/lib/node_modules/eds-tui"), "/home/me/.nvm/versions/node/v24.21.0");
  assert.equal(installPrefix("/home/me/Desktop/eds-tui-js"), undefined);
});

test("canInstall: only a prefix whose folders exist and are writable", () => {
  const p = mkdtempSync(join(tmpdir(), "eds-prefix-"));
  try {
    assert.equal(canInstall(p), false);
    mkdirSync(join(p, "lib", "node_modules"), { recursive: true });
    mkdirSync(join(p, "bin"));
    assert.equal(canInstall(p), true);
  } finally {
    rmSync(p, { recursive: true, force: true });
  }
});
