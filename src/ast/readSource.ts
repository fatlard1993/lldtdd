// Parsing one module's source into a ts-morph tree, for the readers that look at it.
//
// Asking ts-morph almost anything about a file, even whether a function is exported, makes the
// TypeScript compiler load its standard library first. A project of its own for each reader paid for
// that load each time, seconds a document for modules of a few lines. Several readers look at the same
// module in a row, too, so the last tree is handed out again while the source is the same: read it, never
// change it.
//
// So there are two projects, kept: one with no library, for readers of names and structure, and one
// that loads it once, for readers of types. The line matters. Without the library an inferred
// `Promise<string[]>` reads as `any` or `{}`, and no reader would say so.

import { Project, type SourceFile } from "ts-morph";

const projects = new Map<string, Project>();

function readWith(library: boolean, source: string, ext: string): SourceFile {
  const isJs = /^[cm]?jsx?$/.test(ext);
  const key = `${library} ${isJs}`;
  let project = projects.get(key);
  if (!project) {
    project = new Project({
      skipAddingFilesFromTsConfig: true,
      useInMemoryFileSystem: true,
      compilerOptions: { ...(isJs && { allowJs: true, checkJs: false }), ...(!library && { noLib: true }) },
    });
    projects.set(key, project);
  }
  const name = `module.${ext}`;
  const last = project.getSourceFile(name);
  if (last?.getFullText() === source) return last;
  // One module at a time: two in one project would see each other's globals
  for (const read of project.getSourceFiles()) project.removeSourceFile(read);
  return project.createSourceFile(name, source, { overwrite: true });
}

/** A module's tree for its names, structure and written annotations. Good until the next call. */
export const readStructure = (source: string, ext: string): SourceFile => readWith(false, source, ext);

/** A module's tree for inferred types too. Good until the next call. */
export const readTypes = (source: string, ext: string): SourceFile => readWith(true, source, ext);
