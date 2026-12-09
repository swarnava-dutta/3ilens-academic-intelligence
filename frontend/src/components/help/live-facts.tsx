"use client";

import { useHealth, useOcrThreshold } from "@/components/shell/health";

const TYPE_NAMES: Record<string, string> = {
  pdf: "PDF",
  jpeg: "JPEG",
  jpg: "JPEG",
  png: "PNG",
  webp: "WebP",
  docx: "Word (DOCX)",
  mp3: "MP3",
  wav: "WAV",
  m4a: "M4A",
  ogg: "OGG",
};

function listOf(types: readonly string[]): string {
  const names = [...new Set(types.map((t) => TYPE_NAMES[t.toLowerCase()] ?? t.toUpperCase()))];
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/**
 * The upload limits the grading service reports right now (GET /api/health): file types, size and page
 * count, plus voice formats when voice answers are on. A plain sentence while the service is offline.
 */
export function UploadLimits({ voice = false }: { voice?: boolean }) {
  const { health } = useHealth();
  if (!health) return <>PDFs, photos or typed Word files.</>;
  const voiceTypes = voice && health.voice_ready && health.accepted_voice_types.length ? health.accepted_voice_types : [];
  return (
    <>
      {listOf(health.accepted_upload_types)}, up to <span className="whitespace-nowrap tabular-nums">{health.max_upload_mb} MB</span> each and <span className="whitespace-nowrap tabular-nums">{health.max_pdf_pages} pages</span> per
      PDF or Word file.
      {voiceTypes.length ? ` Voice answers: ${listOf(voiceTypes)}.` : ""}
    </>
  );
}

/** The review gate as a whole percentage ("70%"), from the grading service's setting. */
export function ReviewThreshold() {
  return <span className="whitespace-nowrap tabular-nums">{Math.round(useOcrThreshold() * 100)}%</span>;
}
