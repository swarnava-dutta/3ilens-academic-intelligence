"use client";

import { FileDropzone, type PickedFile } from "@/components/ui";
import { ACCEPT_ATTR } from "../format";

interface DropZoneProps {
  mode: "single" | "batch";
  disabled?: boolean;
  /** Single mode: a file is already attached (changes the prompt). */
  hasFile?: boolean;
  /** The file problem, shown under the area (the area turns red). */
  error?: string | null;
  maxMb: number;
  /** Health.max_pdf_pages (a full printed paper fits). */
  maxPages?: number;
  /** Health.voice_enabled: list the audio types as accepted (voice answers). */
  voiceEnabled?: boolean;
  onFiles: (files: PickedFile[], meta: { hadFolder: boolean }) => void;
}

/**
 * The answer-sheet drop area on the shared FileDropzone (the same control as the answer-key drop).
 * Single mode: one file. Batch mode: several files, "Choose folder" and dropped folders (walked
 * recursively); a picked or dropped folder gives paths with a folder part.
 */
export function DropZone({ mode, disabled, hasFile, error, maxMb, maxPages, voiceEnabled = true, onFiles }: DropZoneProps) {
  const batch = mode === "batch";
  return (
    <FileDropzone
      accept={ACCEPT_ATTR}
      multiple={batch}
      folder={batch}
      disabled={disabled}
      error={error || undefined}
      chooseLabel={batch ? "Choose files" : "Choose file"}
      prompt={batch ? "Drop answer sheets or a whole folder here" : hasFile ? "Drop a file to replace it" : "Drop the answer sheet here"}
      hint={
        <>
          PDF{maxPages ? <> up to <span className="whitespace-nowrap tabular-nums">{maxPages} pages</span></> : null}, JPG, PNG, WEBP or Word
          {voiceEnabled ? ", or a voice recording (MP3, WAV, M4A, OGG)" : ""}. Up to <span className="whitespace-nowrap tabular-nums">{maxMb} MB</span> each.
        </>
      }
      onFiles={(files) => onFiles(files, { hadFolder: files.some((f) => f.path.includes("/")) })}
    />
  );
}
