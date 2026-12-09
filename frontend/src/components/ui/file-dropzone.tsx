"use client";

import { CircleX, FolderOpen, Upload } from "lucide-react";
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { describedBy } from "./aria";

export interface PickedFile {
  file: File;
  /** "Folder/Sub/file.pdf" for folder picks and drops; the bare file name otherwise. */
  path: string;
}

/** Most files read from one pick or drop, so the browser stays responsive. */
const MAX_COLLECTED = 1_000;

function walk(entry: FileSystemEntry, out: PickedFile[]): Promise<void> {
  if (out.length >= MAX_COLLECTED) return Promise.resolve();
  if (entry.isFile) {
    return new Promise((resolve) =>
      (entry as FileSystemFileEntry).file(
        (file) => {
          out.push({ file, path: entry.fullPath.replace(/^\/+/, "") || file.name });
          resolve();
        },
        () => resolve(), // an unreadable or vanished file is skipped
      ),
    );
  }
  if (!entry.isDirectory) return Promise.resolve();
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns a directory in batches (about 100 at a time): read until a batch is empty.
  return (async () => {
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => reader.readEntries(resolve, () => resolve([])));
      if (batch.length === 0) return;
      for (const child of batch) {
        await walk(child, out);
        if (out.length >= MAX_COLLECTED) return;
      }
    }
  })();
}

/**
 * Files from a drop, dropped folders walked recursively. The entries must be taken synchronously
 * inside the drop handler (the DataTransfer is emptied after it), so call this before any await.
 */
export function collectDropped(dataTransfer: DataTransfer): Promise<PickedFile[]> {
  const entries: FileSystemEntry[] = [];
  const loose: File[] = [];
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.kind !== "file") continue;
    const entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null;
    if (entry) entries.push(entry);
    else {
      const file = item.getAsFile();
      if (file) loose.push(file);
    }
  }
  if (!entries.length && !loose.length) loose.push(...Array.from(dataTransfer.files ?? []));
  return (async () => {
    const out: PickedFile[] = loose.map((file) => ({ file, path: file.name }));
    for (const entry of entries) {
      await walk(entry, out);
      if (out.length >= MAX_COLLECTED) break;
    }
    return out.slice(0, MAX_COLLECTED);
  })();
}

/** Whether a file matches an `accept` list (".pdf,image/*,application/msword"). */
export function accepts(file: File, accept: string | undefined): boolean {
  if (!accept) return true;
  const name = file.name.toLowerCase();
  const type = (file.type || "").toLowerCase();
  return accept
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean)
    .some((a) => (a.startsWith(".") ? name.endsWith(a) : a.endsWith("/*") ? type.startsWith(a.slice(0, -1)) : type === a));
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * A drop area for files, always with a "Choose files" button (and "Choose folder" with `folder`),
 * so it works without a mouse. Dropped files are checked against `accept`, `maxFiles` and
 * `maxSizeMb` (the picker only filters by type); what was left out is said under the area.
 * `onFiles` gets the files that passed. Put the chosen files' preview in `children`.
 *
 * Intake keeps its own DropZone this phase; new upload screens use this one.
 */
export function FileDropzone({
  onFiles,
  accept,
  multiple = false,
  folder = false,
  maxFiles,
  maxSizeMb,
  prompt,
  hint,
  error,
  disabled = false,
  chooseLabel,
  className,
  children,
}: {
  onFiles: (files: PickedFile[]) => void;
  /** The input's accept list; also applied to drops. */
  accept?: string;
  multiple?: boolean;
  /** Adds "Choose folder" and reads dropped folders (implies multiple). */
  folder?: boolean;
  maxFiles?: number;
  maxSizeMb?: number;
  /** The line in the area ("Drop the question paper here"). */
  prompt?: ReactNode;
  /** What fits ("PDF, JPG or PNG, up to 20 MB"). */
  hint?: ReactNode;
  error?: ReactNode;
  disabled?: boolean;
  /** Defaults to "Choose files" (or "Choose file" for one). */
  chooseLabel?: string;
  className?: string;
  /** The chosen files (a list with remove buttons), shown under the area. */
  children?: ReactNode;
}) {
  const many = multiple || folder;
  const auto = useId();
  const hintId = hint ? `${auto}-hint` : undefined;
  const noteId = `${auto}-note`;
  const errorId = error ? `${auto}-error` : undefined;
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // webkitdirectory is not in React's input typings: set it as a plain attribute.
  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, [folder]);

  const take = (picked: PickedFile[]) => {
    const wrongType = picked.filter((p) => !accepts(p.file, accept));
    const tooBig = maxSizeMb ? picked.filter((p) => accepts(p.file, accept) && p.file.size > maxSizeMb * 1024 * 1024) : [];
    let ok = picked.filter((p) => !wrongType.includes(p) && !tooBig.includes(p));
    const limit = many ? maxFiles : 1;
    const over = limit && ok.length > limit ? ok.length - limit : 0;
    if (over) ok = ok.slice(0, limit);
    const parts: string[] = [];
    if (wrongType.length) parts.push(`${plural(wrongType.length, "file")} left out: not a type this accepts`);
    if (tooBig.length) parts.push(`${plural(tooBig.length, "file")} left out: larger than ${maxSizeMb} MB`);
    if (over && limit) parts.push(limit === 1 ? "only the first file was kept" : `only the first ${limit} files were kept`);
    setNote(parts.length ? `${parts.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) : null);
    if (ok.length) onFiles(ok);
  };

  const fromInput = (list: FileList | null) =>
    Array.from(list ?? []).map((file) => ({ file, path: file.webkitRelativePath || file.name }));

  const onDrag = (e: DragEvent<HTMLDivElement>, on: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (!on && e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(on);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (disabled) return;
    const pending = collectDropped(e.dataTransfer);
    setReading(true);
    void pending.then(take).finally(() => setReading(false));
  };

  const busy = disabled || reading;
  return (
    <div className={cn("min-w-0 space-y-2", className)}>
      <div
        onDragEnter={(e) => onDrag(e, true)}
        onDragOver={(e) => onDrag(e, true)}
        onDragLeave={(e) => onDrag(e, false)}
        onDrop={onDrop}
        className={cn(
          "flex min-h-36 flex-col items-center justify-center gap-2 rounded-panel border border-dashed px-4 py-5 text-center transition-colors duration-150 ease-out",
          dragging ? "border-primary bg-accent-50" : error ? "border-danger bg-bad-50" : "border-kpi-icon/45 bg-panel-info",
          !busy && !error && "hover:border-primary hover:bg-accent-50",
          busy && "opacity-60",
        )}
      >
        <Upload className={cn("size-6", dragging ? "text-primary" : "text-kpi-icon")} strokeWidth={1.75} aria-hidden />
        <p className="text-sm font-semibold text-heading">
          {reading ? "Reading the files…" : dragging ? "Drop to add" : prompt ?? (many ? "Drop files here" : "Drop the file here")}
        </p>
        {hint ? (
          <p id={hintId} className="max-w-sm text-xs text-fg-muted">
            {hint}
          </p>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept={accept}
            multiple={many}
            hidden
            disabled={busy}
            onChange={(e) => {
              const files = fromInput(e.target.files);
              e.target.value = ""; // the same file can be picked again after a remove
              take(files);
            }}
          />
          <Button
            variant="secondary"
            icon={Upload}
            disabled={busy}
            aria-describedby={describedBy(errorId, hintId, note && noteId)}
            onClick={() => fileInput.current?.click()}
          >
            {chooseLabel ?? (many ? "Choose files" : "Choose file")}
          </Button>
          {folder ? (
            <>
              <input
                ref={folderInput}
                type="file"
                multiple
                hidden
                disabled={busy}
                onChange={(e) => {
                  const files = fromInput(e.target.files);
                  e.target.value = "";
                  take(files);
                }}
              />
              <Button variant="secondary" icon={FolderOpen} disabled={busy} onClick={() => folderInput.current?.click()}>
                Choose folder
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <p id={noteId} role="status" className={cn("text-xs text-fg-muted", !note && "sr-only")}>
        {note}
      </p>
      {error ? (
        <p id={errorId} className="flex items-start gap-1.5 text-xs font-medium text-danger">
          <CircleX className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0">{error}</span>
        </p>
      ) : null}
      {children}
    </div>
  );
}
