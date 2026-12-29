// A throwaway copy of the project, for running mutants in.
//
// A mutant is the user's code with something wrong in it, so where it writes, and what it deletes, can't
// be known beforehand. Run in the project, it overwrites real files, and nothing cleaned up afterwards
// brings those back. Everything here is a real copy: a symlink or a hard link into the project would hand
// a mutant the original.

import { lstat, mkdir, mkdtemp, copyFile, readdir, readlink, realpath, rm, symlink } from "fs/promises";
import { constants, existsSync, realpathSync } from "fs";
import { homedir, tmpdir } from "os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "path";
import { trackTempDir, untrackTempDir } from "./tempFiles.ts";

/** Where a suite runs when that isn't the project itself. */
export interface Place {
  cwd: string;
  env: Record<string, string | undefined>;
  /** The path that stands for `path` here. One outside the project is itself. */
  within(path: string): string;
}

export interface ProjectCopy extends Place {
  /** What the project has and the copy doesn't. */
  leftOut: string[];
  /** Makes the copy the project again, whatever was done to it. */
  restore(): Promise<void>;
  remove(): Promise<void>;
}

/** What a copy holds besides node_modules. There is one copy per mutant running at once, often in memory. */
const COPY_LIMIT_BYTES = 256 * 1024 * 1024;

const holds = (dir: string, path: string): boolean => {
  const rel = relative(dir, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

function nearest(dir: string, marker: string): string | null {
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, marker))) return at;
    if (dirname(at) === at) return null;
  }
}

/** The folder a module's project lives in. The repository comes before the nearest package.json, since a
 *  package in a workspace imports its siblings. */
export function projectRoot(modulePath: string, cwd: string): string {
  const dir = dirname(modulePath);
  const root = nearest(dir, ".git") ?? nearest(dir, "package.json") ?? (holds(cwd, dir) ? cwd : dir);
  if (holds(root, realpathSync(homedir()))) {
    throw new Error(`the project's folder comes out as ${root}, which holds your home folder, and that is too much to copy`);
  }
  return root;
}

/** The node_modules folders above `root`, nearest first. */
function modulesAbove(root: string): string[] {
  const parent = dirname(root);
  if (parent === root) return [];
  const modules = join(parent, "node_modules");
  return [...(existsSync(modules) ? [modules] : []), ...modulesAbove(parent)];
}

/** `modules` is a node_modules folder, which is listed and not looked into. */
type Kind = "dir" | "file" | "link" | "modules";
interface Entry { path: string; kind: Kind; size: number; stamp: string }

/** Any write, chmod or rename moves ctime, and a program can't set it back. */
const stampOf = (s: { ino: number; size: number; ctimeMs: number; mode: number }): string =>
  `${s.ino}:${s.size}:${s.ctimeMs}:${s.mode}`;

/** Everything under `root`, by relative path, parents first. .git is passed over: a worktree's points at the
 *  real repository, and a mutant could commit to it. */
async function list(root: string, from = ""): Promise<Entry[]> {
  // A folder this user can't read is one the module can't read either.
  const names = await readdir(join(root, from)).catch(() => []);
  const found = await Promise.all(names.filter(name => name !== ".git").map(async (name): Promise<Entry[]> => {
    const path = join(from, name);
    const s = await lstat(join(root, path)).catch(() => null);
    if (!s) return [];
    const entry = { path, size: s.size, stamp: stampOf(s) };
    if (name === "node_modules") return [{ ...entry, kind: "modules" }];
    if (s.isDirectory()) return [{ ...entry, kind: "dir" }, ...await list(root, path)];
    if (s.isSymbolicLink()) return [{ ...entry, kind: "link" }];
    return s.isFile() ? [{ ...entry, kind: "file" }] : []; // a socket or a pipe has nothing to copy
  }));
  return found.flat();
}

/** Copies one entry. A link that stays inside the project becomes the same link in the copy. One that
 *  leaves it is a way back to real files: in node_modules it is a linked package, which has to be reached
 *  where it is to find its own dependencies, and anywhere else a file's contents are copied and a folder is
 *  left out. Returns whether it was copied. */
async function copyEntry(root: string, copy: string, { path, kind }: Pick<Entry, "path" | "kind">, inModules: boolean): Promise<boolean> {
  const from = join(root, path);
  const to = join(copy, path);
  if (kind === "dir") { await mkdir(to, { recursive: true }); return true; }
  // A clone costs nothing where the filesystem has them, and is still a separate file.
  if (kind === "file") {
    return copyFile(from, to, constants.COPYFILE_FICLONE).then(() => true, unreadable);
  }

  const target = resolve(dirname(from), await readlink(from));
  const real = await realpath(from).catch(() => null);
  if (holds(root, target) && (real === null || holds(root, real))) {
    await symlink(relative(dirname(from), target) || ".", to);
    return true;
  }
  if (real === null) return false;
  if (inModules) { await symlink(real, to); return true; }
  if (!(await lstat(real)).isFile()) return false;
  return copyFile(real, to, constants.COPYFILE_FICLONE).then(() => true, unreadable);
}

/** A file gone since it was listed, or closed to this user, is one the module can't read either. */
function unreadable(err: NodeJS.ErrnoException): false {
  if (err.code === "ENOENT" || err.code === "EACCES" || err.code === "EPERM") return false;
  throw err;
}

async function copyAll(root: string, copy: string, entries: Entry[]): Promise<Entry[]> {
  for (const dir of entries) if (dir.kind === "dir") await copyEntry(root, copy, dir, false);
  const rest = entries.filter(e => e.kind !== "dir");
  const missed: Entry[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: 64 }, async () => {
    while (next < rest.length) {
      const entry = rest[next++];
      if (!(await copyEntry(root, copy, entry, false))) missed.push(entry);
    }
  }));
  return missed;
}

/** Copies a node_modules folder whole. */
async function copyModules(root: string, copy: string, path: string): Promise<void> {
  const from = join(root, path);
  if ((await lstat(from)).isSymbolicLink()) {
    await mkdir(dirname(join(copy, path)), { recursive: true });
    await copyEntry(root, copy, { path, kind: "link" }, true);
    return;
  }
  await mkdir(join(copy, path), { recursive: true });
  await Promise.all((await readdir(from, { withFileTypes: true })).map(async e => {
    const at = join(path, e.name);
    if (e.isDirectory()) return copyModules(root, copy, at);
    if (e.isFile() || e.isSymbolicLink()) await copyEntry(root, copy, { path: at, kind: e.isFile() ? "file" : "link" }, true);
  }));
}

/** Whether a node_modules folder links to the project's own packages, as a workspace's does. */
async function linksIntoProject(root: string, path: string): Promise<boolean> {
  const from = join(root, path);
  const names = await readdir(from).catch(() => []);
  const scoped = await Promise.all(names.filter(n => n.startsWith("@")).map(async scope =>
    (await readdir(join(from, scope)).catch(() => [])).map(n => join(scope, n))));
  for (const name of [...names, ...scoped.flat()]) {
    const real = await realpath(join(from, name)).catch(() => null);
    if (real && holds(root, real) && !relative(root, real).split(sep).includes("node_modules")) return true;
  }
  return false;
}

/** A folder in the temporary directory for a copy of `root`. An import climbs to every node_modules above
 *  it, so each one above the project is above the copy too. */
async function makeRoom(root: string): Promise<{ holder: string; copy: string }> {
  const holder = await mkdtemp(join(await realpath(tmpdir()), "lldtdd-copy-"));
  trackTempDir(holder);
  let holding = holder;
  for (const modules of modulesAbove(root).reverse()) {
    holding = join(holding, "above");
    await mkdir(holding);
    await symlink(modules, join(holding, "node_modules"));
  }
  const copy = join(holding, basename(root) || "project");
  await mkdir(copy);
  return { holder, copy };
}

const discard = async (holder: string): Promise<void> => {
  await rm(holder, { recursive: true, force: true, maxRetries: 5 }); // a server a mutant left may still be writing
  untrackTempDir(holder);
};

/** Copies the project holding `modulePath`. Its node_modules folders are links into `shared`, when given. */
export async function copyProject(modulePath: string, cwd = process.cwd(), shared?: string): Promise<ProjectCopy> {
  // Bun resolves an import to its real path, so the paths being replaced have to be real ones.
  const root = projectRoot(await realpath(modulePath), await realpath(cwd));
  const { holder, copy } = await makeRoom(root);

  const within = (path: string): string => {
    if (holds(root, path)) return join(copy, relative(root, path));
    const real = existsSync(path) ? realpathSync(path) : path;
    return holds(root, real) ? join(copy, relative(root, real)) : path;
  };

  /** Each path as both sides stood when it was last copied. */
  const copied = new Map<string, { from: string; to: string }>();

  const sync = async (): Promise<string[]> => {
    const [inProject, inCopy] = await Promise.all([list(root), list(copy)]);
    const wanted = inProject.filter(e => e.kind !== "modules");
    const present = inCopy.filter(e => e.kind !== "modules");

    // Smallest first, so what is dropped is the few large files and not the many a module reads.
    const leftOut: string[] = [];
    let total = 0;
    const kept = new Set<string>();
    for (const e of [...wanted].sort((a, b) => a.size - b.size)) {
      if (e.kind === "file" && (total += e.size) > COPY_LIMIT_BYTES) leftOut.push(e.path);
      else kept.add(e.path);
    }
    const project = new Map(wanted.filter(e => kept.has(e.path)).map(e => [e.path, e]));

    const intact = new Set<string>();
    for (const e of present) {
      const original = project.get(e.path);
      const before = copied.get(e.path);
      // A folder's own stamp moves when anything in it does, and its contents are compared one by one.
      const same = original?.kind === e.kind
        && (e.kind === "dir" || (before?.from === original.stamp && before.to === e.stamp));
      if (same) intact.add(e.path);
      else await rm(join(copy, e.path), { recursive: true, force: true });
    }

    const stale = [...project.values()].filter(e => !intact.has(e.path));
    const missed = await copyAll(root, copy, stale);
    await Promise.all(stale.map(async e => {
      const s = await lstat(join(copy, e.path)).catch(() => null);
      if (s) copied.set(e.path, { from: e.stamp, to: stampOf(s) });
    }));
    // Dependencies are copied once and not compared again, which would cost more than most mutants do.
    const linked = new Set(inCopy.filter(e => e.kind === "modules").map(e => e.path));
    for (const { path } of inProject.filter(e => e.kind === "modules" && !linked.has(e.path))) {
      if (shared) await symlink(join(shared, path), join(copy, path));
      else await copyModules(root, copy, path);
    }
    return [...leftOut, ...missed.map(e => e.path)].sort();
  };

  let leftOut: string[];
  try {
    leftOut = await sync();
  } catch (err) {
    await discard(holder);
    throw err;
  }

  // A script runner hands down the project's own path in PWD, INIT_CWD and PATH, and a .env may name a
  // folder in it. Left as they are, each is a way back.
  const inEnv = (value: string) => value.replaceAll(root, (found, at: number) =>
    /^$|[/:;,"'\s]/.test(value[at + found.length] ?? "") ? copy : found);
  const env: Place["env"] = Object.fromEntries(
    Object.entries(process.env).map(([name, value]) => [name, value === undefined ? value : inEnv(value)]));
  const at = holds(root, await realpath(cwd)) ? within(await realpath(cwd)) : copy;
  env.PWD = at;

  return { cwd: at, env, within, leftOut, restore: async () => { await sync(); }, remove: () => discard(holder) };
}

/** One copy of a project's dependencies for all its copies to use, or none where the dependencies include
 *  the project's own packages: those are what a mutant writes to, so each copy needs links of its own. */
async function shareModules(root: string): Promise<{ holder: string; copy: string } | undefined> {
  const folders = (await list(root)).filter(e => e.kind === "modules").map(e => e.path);
  if (folders.length === 0) return undefined;
  for (const path of folders) if (await linksIntoProject(root, path)) return undefined;
  const room = await makeRoom(root);
  try {
    await Promise.all(folders.map(path => copyModules(root, room.copy, path)));
    return room;
  } catch (err) {
    await discard(room.holder);
    throw err;
  }
}

/** The copies a run makes, one to each mutant running at once, and removes when it ends. They are kept from
 *  one document to the next. */
export class ProjectCopies {
  private readonly idle = new Map<string, ProjectCopy[]>();
  private readonly modules = new Map<string, ReturnType<typeof shareModules>>();

  async use<T>(modulePath: string, body: (copy: ProjectCopy) => Promise<T>): Promise<T> {
    const root = projectRoot(realpathSync(modulePath), process.cwd());
    const idle = this.idle.get(root) ?? [];
    this.idle.set(root, idle);
    const modules = this.modules.get(root) ?? shareModules(root);
    this.modules.set(root, modules);
    const shared = await modules;
    const copy = idle.pop() ?? await copyProject(modulePath, process.cwd(), shared?.copy);
    try {
      const result = await body(copy);
      idle.push(copy);
      return result;
    } catch (err) {
      await copy.remove(); // it could not be put back, so nothing else may run in it
      throw err;
    }
  }

  async remove(): Promise<void> {
    await Promise.all([...this.idle.values()].flat().map(copy => copy.remove()));
    this.idle.clear();
    for (const modules of this.modules.values()) {
      const shared = await modules.catch(() => undefined);
      if (shared) await discard(shared.holder);
    }
    this.modules.clear();
  }
}
