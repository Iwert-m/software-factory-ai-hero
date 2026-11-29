import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The pre-commit token check is a ratchet: a file fails only when it is over
// the limit and bigger than at HEAD. Each test commits a file to a throwaway
// repo, changes it, and runs the script there the way lint-staged does.

const script = fileURLToPath(
  new URL("./check-file-tokens.js", import.meta.url)
);
const tokens = (n: number) => "x".repeat(n * 4);

let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: repo, stdio: "ignore" });

const commit = (file: string, contents: string) => {
  writeFileSync(join(repo, file), contents);
  git("add", file);
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", file);
};

const check = (file: string, contents: string) => {
  writeFileSync(join(repo, file), contents);
  const { status, stderr } = spawnSync("node", [script, file], {
    cwd: repo,
    encoding: "utf8",
  });
  return { status, stderr };
};

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "check-file-tokens-"));
  git("init", "-q");
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("check-file-tokens", () => {
  it("passes a file under the limit", () => {
    expect(check("a.ts", tokens(4000)).status).toBe(0);
  });

  it("fails a new file over the limit and says to split it", () => {
    const { status, stderr } = check("a.ts", tokens(6000));
    expect(status).toBe(1);
    expect(stderr).toContain("now over 5000 tokens");
    expect(stderr).toContain("Split each file");
  });

  it("fails a file that grows past the limit", () => {
    commit("a.ts", tokens(4000));
    const { status, stderr } = check("a.ts", tokens(5001));
    expect(status).toBe(1);
    expect(stderr).toContain("Split each file");
  });

  it("passes a file that was already over the limit and did not grow", () => {
    commit("a.ts", tokens(14000));
    expect(check("a.ts", tokens(14000)).status).toBe(0);
  });

  it("passes a file that was already over the limit and shrank", () => {
    commit("a.ts", tokens(14000));
    expect(check("a.ts", tokens(13000)).status).toBe(0);
  });

  it("fails a file that was already over the limit and grew, without asking for a split", () => {
    commit("a.ts", tokens(14000));
    const { status, stderr } = check("a.ts", tokens(14001));
    expect(status).toBe(1);
    expect(stderr).toContain("already over 5000 tokens");
    expect(stderr).toContain("~14000 → ~14001");
    expect(stderr).not.toContain("Split each file");
  });
});
