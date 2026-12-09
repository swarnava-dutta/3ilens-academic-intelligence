"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { FolderOpen, Upload } from "lucide-react";
import { btn } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ACCEPT_ATTR } from "../format";
import { collectFromDrop, collectFromInput, type PickedFile } from "./collect";

interface DropZoneProps {
  mode: "single" | "batch";
  disabled?: boolean;
  /** Single mode: a file is already attached (changes the prompt). */
  hasFile?: boolean;
  error?: boolean;
  maxMb: number;
  /** Health.max_pdf_pages (a full printed paper fits). */
  maxPages?: number;
  /** Health.voice_enabled: list the audio types as accepted (voice answers). */
  voiceEnabled?: boolean;
  hintId?: string;
  onFiles: (files: PickedFile[], meta: { hadFolder: boolean; fromDrop: boolean }) => void;
}

/**
 * Drag-and-drop zone + file pickers. Single mode: one file. Batch mode: several files, a
 * "Choose folder" picker (webkitdirectory) and dropped folders (walked recursively).
 */
export function DropZone({
  mode,
  disabled,
  hasFile,
  error,
  maxMb,
  maxPages,
  voiceEnabled = true,
  hintId,
  onFiles,
}: DropZoneProps) {
  const [dragActive, setDragActive] = useState(false);
  const [reading, setReading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const batch = mode === "batch";

  // webkitdirectory is not in React's input typings: set it as a plain attribute.
  useEffect(() => {
    const input = folderInputRef.current;
    if (!input) return;
    input.setAttribute("webkitdirectory", "");
    input.setAttribute("directory", "");
  }, [batch]);

  function handleDrag(e: DragEvent<HTMLLabelElement>, active: boolean) {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (!active && e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragActive(active);
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (disabled) return;
    // Entries must be read synchronously, inside the drop event.
    const pending = collectFromDrop(e.dataTransfer);
    setReading(true);
    void pending
      .then(({ files, hadFolder }) => {
        if (files.length) onFiles(files, { hadFolder, fromDrop: true });
      })
      .finally(() => setReading(false));
  }

  const prompt = dragActive
    ? batch
      ? "Drop to stage the files or the folder"
      : "Drop to attach the answer sheet"
    : batch
      ? "Drop answer sheets or a whole folder here"
      : hasFile
        ? "Drop or click to replace the file"
        : "Drop the answer sheet here";

  return (
    <div className="min-w-0 space-y-2">
      <label
        onDragEnter={(e) => handleDrag(e, true)}
        onDragOver={(e) => handleDrag(e, true)}
        onDragLeave={(e) => handleDrag(e, false)}
        onDrop={handleDrop}
        className={cn(
          "group relative flex min-h-48 cursor-pointer flex-col items-center justify-center gap-2 rounded-panel border-2 border-dashed px-4 py-6 text-center transition-colors duration-150",
          "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-focus",
          dragActive
            ? "border-primary bg-primary-soft"
            : error
              ? "border-danger bg-danger-soft"
              : "border-kpi-icon/45 bg-panel-info hover:border-primary hover:bg-primary-soft",
          (disabled || reading) && "pointer-events-none opacity-60",
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple={batch}
          className="sr-only"
          disabled={disabled || reading}
          aria-describedby={hintId}
          onChange={(e) => {
            const files = collectFromInput(e.target.files);
            // Allow re-selecting the same file after a remove or a rejected pick.
            e.target.value = "";
            if (files.length) onFiles(files, { hadFolder: false, fromDrop: false });
          }}
        />
        <Upload
          className={cn("size-8 shrink-0", dragActive ? "text-primary" : "text-kpi-icon")}
          strokeWidth={1.75}
          aria-hidden
        />
        <span className="mx-auto block max-w-[28ch] text-balance text-sm font-semibold text-heading">{reading ? "Reading the folder…" : prompt}</span>
        <span className="block text-sm text-fg-muted">
          or{" "}
          <span className="inline-flex min-h-11 items-center whitespace-nowrap font-semibold text-primary underline decoration-kpi-icon/45 underline-offset-2">
            browse your files
          </span>
        </span>
        <span id={hintId} className="max-w-sm text-xs text-fg-muted">
          PDF{maxPages ? <> up to <span className="whitespace-nowrap tabular-nums">{maxPages} pages</span></> : null}, JPG, PNG, WEBP or Word
          {voiceEnabled ? ", or a voice recording (MP3, WAV, M4A, OGG)" : ""}. Up to <span className="whitespace-nowrap tabular-nums">{maxMb} MB</span> each.
        </span>
      </label>

      {batch ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={folderInputRef}
            type="file"
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            disabled={disabled}
            onChange={(e) => {
              const files = collectFromInput(e.target.files);
              e.target.value = "";
              if (files.length) onFiles(files, { hadFolder: true, fromDrop: false });
            }}
          />
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            disabled={disabled || reading}
            className={btn.secondary}
          >
            <FolderOpen className="size-4 shrink-0" aria-hidden />
            Choose folder
          </button>
          <span className="text-xs text-fg-muted">
            Sub-folders are read too; a file one level down takes its folder&apos;s name as the student name.
          </span>
        </div>
      ) : null}
    </div>
  );
}
