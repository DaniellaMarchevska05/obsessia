import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Alert } from "./Alert";

export function ImageUpload({
  file,
  error,
  busy,
  pickerRef,
  onChange,
}: {
  file: File | null;
  error: string;
  busy: boolean;
  pickerRef: Ref<HTMLButtonElement>;
  onChange: (file: File | null, error: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const focusPicker = useRef(false);
  useLayoutEffect(() => {
    if (focusPicker.current) {
      focusPicker.current = false;
      zone.current
        ?.querySelector<HTMLButtonElement>(
          file ? ".image-actions button" : ".image-picker",
        )
        ?.focus();
    }
  }, [file, error]);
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
  const choose = (files: FileList | null) => {
    if (busy || !files?.length) return;
    focusPicker.current = true;
    const next = files[0];
    if (files.length > 1) onChange(null, "Choose one image at a time.");
    else if (next.size > 5 * 1024 * 1024)
      onChange(null, "Choose an image smaller than 5 MB.");
    else if (!["image/png", "image/jpeg", "image/webp"].includes(next.type))
      onChange(null, "Choose a PNG, JPEG or WebP image.");
    else onChange(next, "");
  };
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
          choose(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <div
        className={"image-dropzone" + (dragging && !busy ? " is-dragging" : "")}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = busy ? "none" : "copy";
          if (!busy) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null))
            setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          choose(event.dataTransfer.files);
        }}
      >
        {file ? (
          <div className="image-selection">
            <div className="image-preview">
              {preview?.file === file && (
                <img
                  src={preview.url}
                  alt="Selected image preview"
                  onError={() => {
                    if (!busy)
                      onChange(
                        null,
                        "This image could not be opened. Choose another.",
                      );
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
                  focusPicker.current = true;
                  onChange(null, "");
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
            <small>Drop a panel or choose a file</small>
          </button>
        )}
      </div>
      {error && <Alert id="image-upload-error">{error}</Alert>}
    </div>
  );
}
