// `ask --upgrade` (also `ask upgrade`, `ask --github-upgrade [repo]`): install
// the current `main` straight from GitHub. A plain `git clone` + `npm pack` of
// the checkout + `npm install -g` of that tarball — never `npm install -g
// git+https://...`, which for this repo could report success over an
// incomplete install.
//
// It used to be `npm install -g eds-tui@latest`, but the registry lags behind
// GitHub (publishing needs a login), so on a current install that was a silent
// DOWNGRADE, to a version whose default model no longer exists.
//
// It upgrades the copy that is running: the same npm prefix, not whichever
// prefix this shell's npm happens to use (a box can have two). A copy that
// belongs to root is installed with sudo after asking, only in a terminal.
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, rmSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import * as ui from "./ui.js";
export const DEFAULT_REPO_URL = "https://github.com/edantonio505/eds-tui-js.git";
/**
 * The git URL to clone for `ask --github-upgrade [repo]`: the default repo
 * when none is given, `owner/repo` shorthand expanded to GitHub, anything
 * else (https, ssh, a local path) passed to git as-is.
 */
export function resolveRepoUrl(arg) {
    const repo = arg?.trim();
    if (!repo)
        return DEFAULT_REPO_URL;
    if (/^[\w.-]+\/[\w.-]+$/.test(repo) && !repo.startsWith("."))
        return `https://github.com/${repo.replace(/\.git$/, "")}.git`;
    return repo;
}
/** Is this command line an upgrade, and from which repo? `ask upgrade` counts: it was typed often enough. */
export function upgradeRequest(argv) {
    if (argv.length === 1 && argv[0] === "upgrade")
        return {};
    const i = argv.indexOf("--github-upgrade");
    if (i >= 0) {
        const next = argv[i + 1];
        return next && !next.startsWith("--") ? { repo: next } : {};
    }
    return argv.includes("--upgrade") ? {} : undefined;
}
/** The npm prefix a global install at `pkgDir` (…/lib/node_modules/eds-tui) belongs to; undefined when it isn't one. */
export function installPrefix(pkgDir) {
    return /^(.*)\/lib\/node_modules\/eds-tui\/?$/.exec(pkgDir)?.[1] || undefined;
}
/** `npm install -g` replaces the package's folder, so it's the folders around it that must be writable. */
export function canInstall(prefix) {
    try {
        for (const d of [join(prefix, "lib", "node_modules"), join(prefix, "bin")])
            accessSync(d, constants.W_OK);
        return true;
    }
    catch {
        return false;
    }
}
async function agreesToSudo(prefix) {
    if (!process.stdin.isTTY || !process.stdout.isTTY)
        return false;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const a = (await rl.question(`  ask is installed for all users in ${prefix}, which needs administrator rights. Use sudo? [Y/n] `)).trim().toLowerCase();
        return a === "" || a === "y" || a === "yes";
    }
    finally {
        rl.close();
    }
}
/** `ask` linked to a git checkout: update the checkout; installing over it would replace the link. */
function upgradeCheckout(dir) {
    ui.say(`\n  ask runs from the git checkout ${dir}: pulling there...\n`);
    const pull = spawnSync("git", ["-C", dir, "pull", "--ff-only"], { stdio: "inherit" });
    let status = pull.status ?? 1;
    if (status === 0) {
        status = spawnSync("npm", ["install", "--no-fund", "--no-audit"], { cwd: dir, stdio: "inherit" }).status ?? 1;
    }
    if (status !== 0)
        ui.warn("The checkout was not fully updated: see above.");
    process.exit(status);
}
export async function githubUpgrade(repoArg, pkgDir) {
    const repoUrl = resolveRepoUrl(repoArg);
    if (pkgDir && !repoArg && existsSync(join(pkgDir, ".git")))
        upgradeCheckout(pkgDir);
    const prefix = pkgDir ? installPrefix(pkgDir) : undefined;
    let sudo = false;
    if (prefix && !canInstall(prefix)) {
        sudo = await agreesToSudo(prefix);
        if (!sudo) {
            ui.warn(`ask is installed for all users in ${prefix}, and this user may not change it. Nothing was changed.`);
            ui.warn("Upgrade it as root:  sudo ask --github-upgrade");
            process.exit(1);
        }
    }
    ui.say(`\n  Upgrading eds-tui from ${repoUrl}...\n`);
    const tmp = mkdtempSync(join(tmpdir(), "eds-tui-upgrade-"));
    let exitCode = 1;
    try {
        // `--` so a repo argument can never be read as a git option.
        const clone = spawnSync("git", ["clone", "--depth", "1", "-q", "--", repoUrl, tmp], { stdio: "inherit" });
        if (clone.error || clone.status !== 0) {
            ui.warn(clone.error ? `Could not run git: ${clone.error.message}` : "git clone failed — check the repo URL, your network, and that git is installed.");
            exitCode = clone.status ?? 1;
        }
        else {
            let pkg = {};
            try {
                pkg = JSON.parse(readFileSync(join(tmp, "package.json"), "utf8"));
            }
            catch {
                // handled by the name check below
            }
            if (pkg.name !== "eds-tui") {
                // Installing some other package would leave `ask` untouched (or clobber another global command).
                ui.warn(`That repo is not eds-tui (package name: ${pkg.name ?? "none"}) — aborting.`);
            }
            else {
                const pack = spawnSync("npm", ["pack", "--silent"], { cwd: tmp, encoding: "utf8" });
                const tarball = (pack.stdout ?? "").trim().split("\n").pop() ?? "";
                if (pack.status !== 0 || !tarball || !readdirSync(tmp).includes(tarball)) {
                    ui.warn("npm pack did not produce a tarball — aborting.");
                    exitCode = pack.status || 1;
                }
                else {
                    ui.say(`  Installing eds-tui ${pkg.version}...\n`);
                    const args = ["install", "-g", ...(prefix ? ["--prefix", prefix] : []), join(tmp, tarball), "--no-fund", "--no-audit"];
                    const install = sudo ? spawnSync("sudo", ["npm", ...args], { stdio: "inherit" }) : spawnSync("npm", args, { stdio: "inherit" });
                    if (install.status === 0) {
                        ui.say(`\n  Done — eds-tui ${pkg.version} installed. Restart ask to use it.\n`);
                    }
                    else {
                        ui.warn("npm install failed. If that was a permissions error (EACCES), your global npm prefix needs root.");
                    }
                    exitCode = install.status ?? 1;
                }
            }
        }
    }
    finally {
        // Cleanup via normal control flow: process.exit() would skip `finally`.
        rmSync(tmp, { recursive: true, force: true });
    }
    process.exit(exitCode);
}
//# sourceMappingURL=upgrade.js.map