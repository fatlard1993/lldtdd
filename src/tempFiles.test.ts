import { it, expect } from "bun:test";
import { mkdtemp, readdir, rmdir, symlink, unlink, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { writeInto } from "./bunRunner.ts";

const here = (path: string) => new URL(path, import.meta.url).pathname;

it("an interrupted DOM run leaves neither its test nor the folder it was in", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lldtdd-scratch-"));
  await symlink(here("../node_modules"), join(dir, "node_modules"));
  await writeFile(join(dir, "stuck.js"), "await new Promise(() => { setInterval(() => {}, 1000); });\n");
  await writeFile(join(dir, "driver.ts"), [
    `import { runSuite } from ${JSON.stringify(here("./bunRunner.ts"))};`,
    `const suite = { title: "s", modulePath: process.cwd() + "/stuck.js", groups: [], moduleAstFacts: { componentClass: "Stuck" } };`,
    `await runSuite(suite as never);`,
  ].join("\n"));
  const scratch = join(dir, ".lldtdd-tmp");
  const written = async () => existsSync(scratch) && (await readdir(scratch)).length > 0;

  const proc = Bun.spawn(["bun", "driver.ts"], { cwd: dir, stdout: "ignore", stderr: "ignore" });
  for (let i = 0; i < 400 && !(await written()); i++) await Bun.sleep(25);
  expect(await written()).toBe(true); // or there was nothing to clean up
  proc.kill("SIGINT");
  await proc.exited;

  expect(existsSync(scratch)).toBe(false);
}, 60_000);

it("a run can write its test while another removes the folder they share", async () => {
  const dir = join(await mkdtemp(join(tmpdir(), "lldtdd-shared-")), ".lldtdd-tmp");
  let done = false;
  const other = (async () => {
    while (!done) await rmdir(dir).catch(() => {});
  })();
  try {
    for (let i = 0; i < 2000; i++) {
      const file = join(dir, `${i}.test.ts`);
      writeInto(dir, file, "");
      await unlink(file);
    }
  } finally {
    done = true;
    await other;
  }
});
