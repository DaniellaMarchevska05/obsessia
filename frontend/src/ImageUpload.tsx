import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { hasTransferFiles, supportedImage, transferFiles } from "./imageFiles";
import { Alert } from "./Alert";

export function ImageUpload({
  active,
  file,
  error,
  busy,
  pickerRef,
  onChange,
  onPreparingChange,
}: {
  active: boolean;
  file: File | null;
  error: string;
  busy: boolean;
  pickerRef: Ref<HTMLButtonElement>;
  onChange: (file: File | null, error: string) => void;
  onPreparingChange: (value: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const focusPicker = useRef(false);
  const alive = useRef(true);
  const revision = useRef(0);
  const [checking, setChecking] = useState(false);
  const current = useRef({ active, busy, onChange, onPreparingChange });
  current.current = { active, busy, onChange, onPreparingChange };
  useLayoutEffect(() => {
    if (focusPicker.current) {
      focusPicker.current = false;
      const target = zone.current?.querySelector<HTMLButtonElement>(
        file ? ".image-actions button" : ".image-picker",
      );
      // Restore focus lost to an unmounted picker, but never override a newer
      // choice (for example Remove while a replacement is still validating).
      const focused = document.activeElement;
      if (
        focused === document.body ||
        focused === input.current ||
        focused === target
      )
        target?.focus();
    }
  }, [file, error, checking]);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(
    null,
  );
  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const clear = (message = "", restoreFocus = true) => {
    revision.current++;
    focusPicker.current = restoreFocus;
    setChecking(false);
    current.current.onPreparingChange(false);
    current.current.onChange(null, message);
  };
  const choose = async (files: File[], restoreFocus = true) => {
    if (!current.current.active || current.current.busy || !files.length)
      return;
    clear("", false);
    const owned = revision.current;
    setChecking(true);
    current.current.onPreparingChange(true);
    try {
      if (files.length > 1) throw new Error("Choose one image at a time.");
      const next = await supportedImage(files[0]);
      if (
        !alive.current ||
        !current.current.active ||
        owned !== revision.current ||
        current.current.busy
      )
        return;
      focusPicker.current = restoreFocus;
      current.current.onChange(next, "");
    } catch (failure) {
      if (
        !alive.current ||
        !current.current.active ||
        owned !== revision.current ||
        current.current.busy
      )
        return;
      focusPicker.current = restoreFocus;
      current.current.onChange(
        null,
        failure instanceof Error &&
          [
            "Choose one image at a time.",
            "Choose an image smaller than 5 MB.",
            "Choose a PNG, JPEG or WebP image.",
          ].includes(failure.message)
          ? failure.message
          : "This image could not be opened. Choose another.",
      );
    } finally {
      if (alive.current && owned === revision.current) {
        setChecking(false);
        current.current.onPreparingChange(false);
      }
    }
  };
  const handlers = useRef({ choose, clear });
  handlers.current = { choose, clear };
  useEffect(() => {
    alive.current = true;
    const available = (target: EventTarget | null) => {
      if (!current.current.active || document.querySelector("dialog[open]"))
        return false;
      const element = target instanceof Element ? target : null;
      const form = element?.closest("form");
      return !form || form === zone.current?.closest("form");
    };
    const paste = (event: ClipboardEvent) => {
      if (!event.clipboardData || !available(event.target)) return;
      const files = transferFiles(event.clipboardData);
      if (!files.length) return; // Ordinary text remains native, including in clues.
      event.preventDefault();
      if (!current.current.busy) void handlers.current.choose(files, false);
    };
    const dragover = (event: DragEvent) => {
      if (!event.dataTransfer || !available(event.target)) return;
      const data = event.dataTransfer;
      const hasUrl = Array.from(data.types).some(
        (type) => type === "text/uri-list" || type === "text/html",
      );
      const inUpload =
        event.target instanceof Node && zone.current?.contains(event.target);
      if (!hasTransferFiles(data) && !(hasUrl && inUpload)) return;
      event.preventDefault();
      data.dropEffect = current.current.busy ? "none" : "copy";
      if (!current.current.busy) setDragging(true);
    };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer || !available(event.target)) return;
      const files = transferFiles(event.dataTransfer);
      const remote = Array.from(event.dataTransfer.types).some(
        (type) => type === "text/uri-list" || type === "text/html",
      );
      const inUpload =
        event.target instanceof Node && zone.current?.contains(event.target);
      if (
        !files.length &&
        !hasTransferFiles(event.dataTransfer) &&
        !(remote && inUpload)
      )
        return;
      event.preventDefault();
      setDragging(false);
      if (current.current.busy) return;
      if (files.length) void handlers.current.choose(files);
      else
        handlers.current.clear("Copy the image itself or choose a saved file.");
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    document.addEventListener("paste", paste);
    document.addEventListener("dragover", dragover);
    document.addEventListener("drop", drop);
    document.addEventListener("dragleave", leave);
    document.addEventListener("dragend", leave);
    return () => {
      alive.current = false;
      revision.current++;
      document.removeEventListener("paste", paste);
      document.removeEventListener("dragover", dragover);
      document.removeEventListener("drop", drop);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("dragend", leave);
    };
  }, []);
  useEffect(() => {
    if (busy || !active) {
      revision.current++;
      setChecking(false);
      onPreparingChange(false);
    }
  }, [active, busy, onPreparingChange]);
  return (
    <div className="image-upload" ref={zone}>
      <input
        ref={input}
        type="file"
        name="image"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Choose image file"
        hidden
        disabled={busy}
        onChange={(event) => {
          void choose(Array.from(event.currentTarget.files || []));
          event.currentTarget.value = "";
        }}
      />
      <div
        className={"image-dropzone" + (dragging && !busy ? " is-dragging" : "")}
      >
        {file || checking ? (
          <div className="image-selection">
            <div className="image-preview">
              {checking && <span role="status">Checking image…</span>}
              {file && preview?.file === file && (
                <img
                  src={preview.url}
                  alt="Selected image preview"
                  draggable={false}
                  onDragStart={(event) => event.preventDefault()}
                  onError={() => {
                    if (!busy)
                      clear("This image could not be opened. Choose another.");
                  }}
                />
              )}
            </div>
            <div className="image-actions">
              <button
                ref={pickerRef}
                type="button"
                disabled={busy}
                aria-describedby={error ? "image-upload-error" : undefined}
                onClick={() => input.current?.click()}
              >
                Replace image
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clear();
                }}
              >
                Remove image
              </button>
            </div>
          </div>
        ) : (
          <button
            ref={pickerRef}
            className="image-picker"
            type="button"
            disabled={busy}
            aria-label="Add an image"
            aria-describedby={error ? "image-upload-error" : undefined}
            onClick={() => input.current?.click()}
          >
            <svg
              width="32"
              height="32"
              viewBox="0 0 32 32"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M27 17v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h12" />
              <path d="m4 23 7-7 6 6 4-4 6 6M25 3v10m-5-5h10" />
              <circle cx="11" cy="11" r="2" />
            </svg>
            <span>Add an image</span>
            <small>Drop, paste, or choose an image</small>
          </button>
        )}
      </div>
      {error && <Alert id="image-upload-error">{error}</Alert>}
    </div>
  );
}
