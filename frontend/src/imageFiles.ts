const supportedTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
export function transferFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files || []);
  if (files.length) return files;
  return Array.from(data.items || [])
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null);
}
export function hasTransferFiles(data: DataTransfer): boolean {
  return (
    Array.from(data.types || []).includes("Files") ||
    Array.from(data.items || []).some((item) => item.kind === "file")
  );
}
export async function supportedImage(file: File): Promise<File> {
  if (file.size > 5 * 1024 * 1024)
    throw new Error("Choose an image smaller than 5 MB.");
  if (supportedTypes.has(file.type)) return file;
  if (file.type) throw new Error("Choose a PNG, JPEG or WebP image.");
  // A bounded signature read supports clipboard/drop files without a MIME type.
  // Never infer image content from its filename or fetch a dragged URL.
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const starts = (signature: number[]) =>
    signature.every((byte, i) => bytes[i] === byte);
  const type = starts([137, 80, 78, 71, 13, 10, 26, 10])
    ? "image/png"
    : starts([255, 216, 255])
      ? "image/jpeg"
      : starts([82, 73, 70, 70]) &&
          [87, 69, 66, 80].every((byte, i) => bytes[i + 8] === byte)
        ? "image/webp"
        : null;
  if (!type) throw new Error("Choose a PNG, JPEG or WebP image.");
  return new File([file], file.name || "pasted-image", {
    type,
    lastModified: file.lastModified,
  });
}
