"use client";

import { useRef, useState, type DragEvent } from "react";
import { Upload, X } from "lucide-react";
import { DocPreview } from "@/components/preview/doc-preview";
import { btn, Button, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { sourceLabel } from "./rubric-utils";
import { MAX_KEY_FILES, PAPER_ACCEPT, type KeySourceFiles } from "./use-rubric-source";

const removeBtn = cn(btn.secondary, "h-11 w-full text-xs sm:h-8");

/** What a draft used a dropped file as: the answer key, or the paper the key was drafted from. */
export function sourceFileLabel(sources: KeySourceFiles, file: File): string {
  if (file === sources.key) return "Answer key";
  if (file === sources.paper) {
    return sources.role === "question_paper" || sources.role === "marked_copy" ? sourceLabel("paper", sources.role) : "Answer key";
  }
  // Its key was replaced with "Apply answer key from file" in the draft editor.
  return "Replaced";
}

/**
 * One drop zone for the answer key file, the question paper, or both (two at most): a styled
 * drop area with a file-picker button that also takes dropped files (the page cancels drops
 * elsewhere so a stray file never navigates away). Each file shows as a small preview with a
 * remove button, labelled by `label` (what the draft used it as).
 */
export function KeyFilesDrop({
  id,
  files,
  note,
  disabled,
  hint,
  label,
  onAdd,
  onRemove,
}: {
  id: string;
  files: File[];
  note?: { kind: "error" | "info"; message: string } | null;
  disabled?: boolean;
  /** The line under the prompt while fewer than two files are in. */
  hint: string;
  label: (file: File) => string;
  onAdd: (files: File[]) => void;
  onRemove: (file: File) => void;
}) {
  const [over, setOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function handleDrag(e: DragEvent<HTMLDivElement>, active: boolean) {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!active && e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setOver(active && !disabled);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dropped.length && !disabled) onAdd(dropped);
  }

  return (
    <div className="space-y-2">
      <div
        onDragEnter={(e) => handleDrag(e, true)}
        onDragOver={(e) => handleDrag(e, true)}
        onDragLeave={(e) => handleDrag(e, false)}
        onDrop={handleDrop}
        className={cn(
          "flex min-h-36 flex-col items-center justify-center gap-2 rounded-panel border border-dashed px-4 py-5 text-center transition-colors duration-150",
          over ? "border-primary bg-primary-soft" : "border-kpi-icon/45 bg-panel-info hover:border-primary hover:bg-primary-soft",
          disabled && "pointer-events-none opacity-60",
        )}
      >
        <input
          ref={fileInput}
          id={id}
          type="file"
          multiple
          accept={PAPER_ACCEPT}
          disabled={disabled}
          hidden
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            // Allow picking the same file again after a remove.
            e.target.value = "";
            if (picked.length) onAdd(picked);
          }}
        />
        <Upload className={cn("size-6 shrink-0", over ? "text-primary" : "text-kpi-icon")} strokeWidth={1.75} aria-hidden />
        <label htmlFor={id} className="mx-auto max-w-[28ch] cursor-pointer text-balance text-sm font-semibold text-heading">
          {over ? "Drop to add" : "Drop the answer key or the question paper"}
        </label>
        <span id={`${id}-hint`} className="max-w-sm text-pretty text-xs text-fg-muted">
          {files.length >= MAX_KEY_FILES ? "Two files at most: another one replaces the answer key file." : hint}
        </span>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="secondary"
            icon={Upload}
            disabled={disabled}
            className="max-[700px]:h-11!"
            aria-label="Choose file for the answer key or question paper"
            aria-describedby={`${id}-hint`}
            onClick={() => fileInput.current?.click()}
          >
            Choose file
          </Button>
        </div>
      </div>
      {note ? (
        note.kind === "error" ? (
          <Notice tone="bad">{note.message}</Notice>
        ) : (
          <p className="text-xs text-fg-muted" role="status">
            {note.message}
          </p>
        )
      ) : null}
      {files.length ? (
        <ul aria-label="Answer key files" className="flex flex-wrap gap-2">
          {files.map((file) => (
            <li key={`${file.name}:${file.size}`} className="flex w-[138px] flex-col gap-1">
              <DocPreview label={label(file)} source={{ kind: "file", file }} size="sm" />
              <button
                type="button"
                onClick={() => onRemove(file)}
                disabled={disabled}
                className={removeBtn}
                aria-label={`Remove ${file.name}`}
              >
                <X className="size-3.5 shrink-0" aria-hidden />
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
