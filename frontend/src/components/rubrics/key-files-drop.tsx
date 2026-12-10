"use client";

import { X } from "lucide-react";
import { DocPreview } from "@/components/preview/doc-preview";
import { btn, FileDropzone, Notice } from "@/components/ui";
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
 * One drop zone for the answer key file, the question paper, or both (two at most), on the shared
 * FileDropzone (the same control as the answer-sheet drop). Each file shows as a small preview with
 * a remove button, labelled by `label` (what the draft used it as).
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
  return (
    <div id={id} data-key-drop className="min-w-0">
      <FileDropzone
        accept={PAPER_ACCEPT}
        multiple
        disabled={disabled}
        prompt="Drop the question paper and its answer key"
        hint={files.length >= MAX_KEY_FILES ? "Two files at most: another one replaces the answer key file." : hint}
        chooseLabel="Choose file"
        onFiles={(picked) => onAdd(picked.map((p) => p.file))}
      >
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
      </FileDropzone>
    </div>
  );
}
