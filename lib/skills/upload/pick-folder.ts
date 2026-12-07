// Reading a skill folder in the browser, for an upload on /a/skills. Three
// ways in, each giving the folder's name and every file with its path inside
// the folder; files Varis never publishes (isIgnoredPath) are left out
// before anything is sent.
//
//   Dropped    a folder. A drop never prompts.
//   Picked     showDirectoryPicker where the browser has it (Chrome, Edge):
//              the browser asks to let the site view the folder. Elsewhere
//              an <input webkitdirectory>, which Safari and Firefox open
//              without asking. Chrome's version of that input asks "Upload N
//              files to this site? Only do this if you trust the site", so
//              Chrome never gets it.

import { isIgnoredPath } from "./upload-files";

export type PickedFile = { path: string; file: File };
export type PickedFolder = { folderName: string; files: PickedFile[] };

/** Whether the browser can pick a folder with showDirectoryPicker. */
export function canPickDirectory(): boolean {
  return typeof window !== "undefined" && "showDirectoryPicker" in window;
}

type DirectoryHandle = {
  kind: "directory";
  name: string;
  values(): AsyncIterable<DirectoryHandle | FileHandle>;
};
type FileHandle = { kind: "file"; name: string; getFile(): Promise<File> };

/**
 * Asks the browser for a folder (showDirectoryPicker) and reads it. Null
 * when the creator closes the picker.
 */
export async function pickDirectory(): Promise<PickedFolder | null> {
  const picker = (window as unknown as {
    showDirectoryPicker: (
      options: { mode: "read" },
    ) => Promise<DirectoryHandle>;
  }).showDirectoryPicker;
  let root: DirectoryHandle;
  try {
    root = await picker({ mode: "read" });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return null;
    }
    throw error;
  }
  const files: PickedFile[] = [];
  await walkHandle(root, "", files);
  return { folderName: root.name, files };
}

async function walkHandle(
  directory: DirectoryHandle,
  prefix: string,
  out: PickedFile[],
): Promise<void> {
  for await (const handle of directory.values()) {
    const path = `${prefix}${handle.name}`;
    if (handle.kind === "directory") {
      // Don't descend into a folder that's never published.
      if (!isIgnoredPath(`${path}/x`)) {
        await walkHandle(handle, `${path}/`, out);
      }
    } else if (!isIgnoredPath(path)) {
      out.push({ path, file: await handle.getFile() });
    }
  }
}

/**
 * From an <input type="file" webkitdirectory>, where showDirectoryPicker is
 * missing. Each file's webkitRelativePath starts with the folder's name.
 */
export function folderFromInput(list: FileList): PickedFolder | null {
  const files = [...list];
  if (files.length === 0) return null;
  return {
    folderName: files[0].webkitRelativePath.split("/")[0],
    files: files
      .map((file) => ({
        path: file.webkitRelativePath.split("/").slice(1).join("/"),
        file,
      }))
      .filter((f) => f.path !== "" && !isIgnoredPath(f.path)),
  };
}

/**
 * From a drop: one folder. Anything else is refused with
 * a message, because the folder's name can name the skill.
 */
export async function folderFromDrop(
  items: DataTransferItemList,
): Promise<PickedFolder | string> {
  const entries = [...items].map((item) => item.webkitGetAsEntry()).filter((
    e,
  ): e is FileSystemEntry => e !== null);
  if (entries.length !== 1 || !entries[0].isDirectory) {
    return "Drop one folder: the skill's, or one holding several skills.";
  }

  const root = entries[0] as FileSystemDirectoryEntry;
  const files: PickedFile[] = [];
  await walk(root, "", files);
  return {
    folderName: root.name,
    files: files.filter((f) => !isIgnoredPath(f.path)),
  };
}

async function walk(
  directory: FileSystemDirectoryEntry,
  prefix: string,
  out: PickedFile[],
): Promise<void> {
  for (const entry of await readAll(directory)) {
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory) {
      // Don't descend into a folder that's never published.
      if (isIgnoredPath(`${path}/x`)) continue;
      await walk(entry as FileSystemDirectoryEntry, `${path}/`, out);
    } else {
      out.push({ path, file: await fileOf(entry as FileSystemFileEntry) });
    }
  }
}

/** readEntries returns a folder's entries in batches; read until one comes back empty. */
async function readAll(
  directory: FileSystemDirectoryEntry,
): Promise<FileSystemEntry[]> {
  const reader = directory.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject)
    );
    if (batch.length === 0) return all;
    all.push(...batch);
  }
}

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}
