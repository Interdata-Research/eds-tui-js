// The network's main model, chosen in one place: the AI Command Center's
// Settings page. The center writes the choice to ~/.eds_tui/main_model.json on
// its own machine, and ccd-node (1.11+) keeps the same file on every server
// connected to it, so a change there reaches every `ask` without an update.
//
//   {"model": "qwen4:latest", "previous": ["qwen3.8:latest"]}
//
// `previous` are the main models it replaced. A name an installer once wrote
// into an rc file (EDS_TUI_MODEL=qwen3.8:latest) is one of those: it means "the
// main model", so it follows the choice. Any other EDS_TUI_MODEL is someone's
// own pick and wins.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The main model where no AI Command Center has said otherwise. */
export const DEFAULT_MAIN_MODEL = "qwen4:latest";
/** Main models of earlier versions, gone from the network's servers. */
export const RETIRED_MODELS = ["qwen3.8:latest"];
export const MAIN_MODEL_FILE = join(homedir(), ".eds_tui", "main_model.json");

export interface MainModelChoice {
  model: string;
  previous: string[];
}

/** The center's choice, or null (no center, or a missing or garbled file). */
export function loadMainModel(path: string = MAIN_MODEL_FILE): MainModelChoice | null {
  try {
    const d = JSON.parse(readFileSync(path, "utf8"));
    if (typeof d?.model !== "string" || !d.model.trim()) return null;
    const previous = Array.isArray(d.previous) ? d.previous.filter((p: unknown): p is string => typeof p === "string") : [];
    return { model: d.model.trim(), previous };
  } catch {
    return null;
  }
}

/** The main model to use when `asked` (EDS_TUI_MODEL) is what this machine is set to. */
export function currentMainModel(asked: string | undefined, choice: MainModelChoice | null): string {
  const main = choice?.model ?? DEFAULT_MAIN_MODEL;
  const name = asked?.trim();
  return !name || RETIRED_MODELS.includes(name) || choice?.previous.includes(name) ? main : name;
}
