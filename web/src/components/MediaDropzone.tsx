"use client";

import { useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import type { MediaAsset } from "@/lib/types";

interface MediaDropzoneProps {
  label: string;
  asset: MediaAsset | null;
  onSelectFile: (file: File) => void;
  onClear: () => void;
  disabled?: boolean;
  hideHeader?: boolean;
}

export function MediaDropzone({
  label,
  asset,
  onSelectFile,
  onClear,
  disabled = false,
  hideHeader = false,
}: MediaDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (file) onSelectFile(file);
  }

  return (
    <div className="flex flex-col gap-1">
      {!hideHeader && (
        <div className="flex items-center justify-between text-xs">
          <span className="text-zinc-300 font-medium">{label}</span>
          {asset && (
            <span className="font-mono tabular-nums text-[11px] text-zinc-400">
              {asset.width}×{asset.height}
            </span>
          )}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp,image/tiff"
        aria-label={`${label} image`}
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {asset ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!disabled) handleFiles(e.dataTransfer.files);
          }}
          className={`group relative flex items-center gap-2.5 p-1.5 rounded-md bg-zinc-900 border transition-colors ${
            dragging ? "border-amber-400" : "border-zinc-800 hover:border-zinc-700"
          }`}
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={asset.objectUrl}
              alt={`${label} preview`}
              className="w-12 h-9 object-cover rounded-[3px] bg-zinc-950 border border-zinc-800 shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs text-zinc-200 truncate">
                {asset.file.name}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                {(asset.file.size / 1024).toFixed(0)} KB
                {hideHeader ? ` · ${asset.width}×${asset.height}` : ""}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={disabled}
            aria-label={`Remove ${label} image`}
            onClick={onClear}
            className="p-1 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!disabled) handleFiles(e.dataTransfer.files);
          }}
          className={`h-[52px] px-3 rounded-md border border-dashed flex items-center justify-between transition-colors text-left disabled:opacity-50 ${
            dragging
              ? "border-amber-400 bg-amber-400/5 text-amber-200"
              : "border-zinc-700/80 bg-zinc-900/60 hover:border-zinc-600 text-zinc-400"
          }`}
        >
          <span className="flex items-center gap-2 text-xs text-zinc-300">
            <Upload className="w-3.5 h-3.5 text-zinc-400" />
            Choose image
          </span>
          <span className="text-[11px] font-mono text-zinc-500">
            PNG · JPG · WebP
          </span>
        </button>
      )}
    </div>
  );
}
