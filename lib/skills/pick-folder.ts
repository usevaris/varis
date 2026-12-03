// Reading a folder the creator picked or dragged onto /a/skills, in the
// browser. Both ways give the folder's name and every file with its path
// inside the folder; the files Varis never publishes (isIgnoredPath) are
// left out here, before anything is sent.

import { isIgnoredPath } from "./upload-files";

export type PickedFile = { path: string; file: File };
export type PickedFolder = { folderName: string; files: PickedFile[] };

/**
 * From an `<input type="file" webkitdirectory>`. Each file's
 * webkitRelativePath starts with the folder's own name, which is dropped.
 */
export function folderFromInput(list: FileList): PickedFolder | null {
  const files = [...list];
  if (files.length === 0) return null;
  const folderName = files[0].webkitRelativePath.split("/")[0];
  return {
    folderName,
    files: files
      .map((file) => ({
        path: file.webkitRelativePath.split("/").slice(1).join("/"),
        file,
      }))
      .filter((f) => f.path !== "" && !isIgnoredPath(f.path)),
  };
}

/**
 * From a drop. Exactly one folder: dropped files, or several folders, are
 * refused with a message, because the folder's name can name the skill.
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
