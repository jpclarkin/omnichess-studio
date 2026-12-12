#!/usr/bin/env node
/**
 * Create or remove a git worktree for parallel work (see AGENTS.md).
 *
 *   npm run wt -- <name> [base]      base defaults to origin/main
 *   npm run wt:rm -- <name> [--force]
 *
 * <name> is the branch; with no slash it becomes feat/<name>. The worktree lives at
 * .claude/worktrees/<branch with "/" replaced by "-">, so wt:rm takes the same <name>.
 * Create: git fetch, `git worktree add -b`, relative symlink of node_modules from the main
 * checkout, then scripts/sync-engine.mjs inside the worktree so public/stockfish is a real copy.
 * Remove: refuses (and changes nothing) if the tree is dirty or the branch has commits not on
 * any remote branch, unless --force. It never touches a path outside .claude/worktrees.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const die = (msg) => { console.error(`wt: ${msg}`); process.exit(1); };

// The main checkout is the first entry of `git worktree list`, wherever this is run from.
const mainRoot = git(["worktree", "list", "--porcelain"], process.cwd()).split("\n")[0].replace(/^worktree /, "");
const args = process.argv.slice(2);
const remove = args[0] === "--remove";
if (remove) args.shift();
const force = args.includes("--force");
const [name, base = "origin/main"] = args.filter((a) => a !== "--force");
if (!name) die(`usage: npm run ${remove ? "wt:rm" : "wt"} -- <name>${remove ? " [--force]" : " [base]"}`);

const branch = name.includes("/") ? name : `feat/${name}`;
if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.includes("..")) die(`invalid branch name: ${branch}`);
const wtPath = path.join(mainRoot, ".claude", "worktrees", branch.replaceAll("/", "-"));
const branchExists = () => { try { git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], mainRoot); return true; } catch { return false; } };

if (remove) {
  if (!fs.existsSync(wtPath)) die(`no worktree at ${wtPath}`);
  if (!force) {
    if (git(["status", "--porcelain"], wtPath)) die(`${wtPath} has uncommitted changes; nothing removed (use --force to override)`);
    const unpushed = branchExists() ? git(["rev-list", "--count", branch, "--not", "--remotes"], mainRoot) : "0";
    if (unpushed !== "0") die(`${branch} has ${unpushed} commit(s) not on any remote branch; nothing removed (use --force to override)`);
  }
  // node_modules is a symlink to the main checkout; drop it so git never follows it.
  const nm = path.join(wtPath, "node_modules");
  if (fs.lstatSync(nm, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(nm);
  git(["worktree", "remove", ...(force ? ["--force"] : []), wtPath], mainRoot);
  if (branchExists()) git(["branch", force ? "-D" : "-d", branch], mainRoot);
  console.log(`removed ${wtPath} and branch ${branch}`);
  process.exit(0);
}

if (fs.existsSync(wtPath)) die(`path already exists: ${wtPath}`);
if (branchExists()) die(`branch already exists: ${branch}`);
console.log("git fetch ...");
git(["fetch"], mainRoot);
git(["worktree", "add", "-b", branch, wtPath, base], mainRoot);
const nmMain = path.join(mainRoot, "node_modules");
if (fs.existsSync(nmMain)) fs.symlinkSync(path.relative(wtPath, nmMain), path.join(wtPath, "node_modules"), "dir");
else console.warn("wt: main checkout has no node_modules; run npm install there first");
if (fs.existsSync(nmMain)) execFileSync("node", ["scripts/sync-engine.mjs"], { cwd: wtPath, stdio: "inherit" });
console.log(`\nWorktree ready on branch ${branch} (from ${base}):\n${wtPath}`);
