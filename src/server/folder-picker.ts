import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";
import { PickFolderResult } from "../shared/types.js";
import { normalizeAbsolutePath } from "./config.js";

const execFileAsync = promisify(execFile);

function isCancelError(err: unknown): boolean {
  const e = err as { code?: number | string; stderr?: string; message?: string };
  const text = `${e.stderr ?? ""}\n${e.message ?? ""}`.toLowerCase();
  return (
    e.code === 1 &&
    (text.includes("user canceled") || text.includes("-128") || text.includes("cancelled"))
  );
}

export async function pickFolderNative(prompt = "Select a folder"): Promise<PickFolderResult> {
  const platform = os.platform();
  const safePrompt = prompt.trim() || "Select a folder";

  if (platform === "darwin") {
    const script = [
      "on run argv",
      "set promptText to item 1 of argv",
      "set chosen to choose folder with prompt promptText",
      "return POSIX path of chosen",
      "end run",
    ];
    try {
      const args = script.flatMap((line) => ["-e", line]);
      args.push("--", safePrompt);
      const { stdout } = await execFileAsync("osascript", args, { timeout: 120_000 });
      const trimmed = stdout.trim();
      if (!trimmed) {
        return { cancelled: true, path: null };
      }
      return { cancelled: false, path: normalizeAbsolutePath(trimmed) };
    } catch (err) {
      if (isCancelError(err)) {
        return { cancelled: true, path: null };
      }
      throw new Error(
        `Failed to open folder picker: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (platform === "win32") {
    const psScript = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
      `$dialog.Description = '${safePrompt.replace(/'/g, "''")}'`,
      "if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }",
    ].join("; ");
    const { stdout } = await execFileAsync(
      "powershell",
      ["-NoProfile", "-STA", "-Command", psScript],
      { timeout: 120_000 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { cancelled: true, path: null };
    }
    return { cancelled: false, path: normalizeAbsolutePath(trimmed) };
  }

  // Linux fallback: zenity or kdialog
  try {
    const { stdout } = await execFileAsync(
      "zenity",
      ["--file-selection", "--directory", `--title=${safePrompt}`],
      { timeout: 120_000 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { cancelled: true, path: null };
    }
    return { cancelled: false, path: normalizeAbsolutePath(trimmed) };
  } catch (err) {
    const e = err as { code?: number | string };
    if (e.code === 1) {
      return { cancelled: true, path: null };
    }
    if (e.code !== "ENOENT") {
      throw new Error(
        `Failed to open folder picker: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  try {
    const { stdout } = await execFileAsync(
      "kdialog",
      ["--getexistingdirectory", os.homedir(), "--title", safePrompt],
      { timeout: 120_000 }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { cancelled: true, path: null };
    }
    return { cancelled: false, path: normalizeAbsolutePath(trimmed) };
  } catch (err) {
    const e = err as { code?: number | string };
    if (e.code === 1) {
      return { cancelled: true, path: null };
    }
    throw new Error(
      "No native folder picker available on this system. Please type or paste the path manually."
    );
  }
}
