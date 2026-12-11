export const photoAccept = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif";
const maxInputSize = 20 * 1024 * 1024;
const photoType = /^image\/(?:jpeg|png|webp|heic|heif)$/i;
const photoExtension = /\.(?:jpe?g|png|webp|heic|heif)$/i;

interface DecodedPhoto {
  source: CanvasImageSource;
  width: number;
  height: number;
  release(): void;
}

async function decodePhoto(file: File): Promise<DecodedPhoto> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Some mobile browsers can display formats that createImageBitmap cannot decode.
    }
  }

  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.style.imageOrientation = "from-image";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("عکس باز نشد. یک عکس JPG یا PNG امتحان کنید."));
      image.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function preparePhoto(file: File): Promise<Blob> {
  const genericType = !file.type || file.type === "application/octet-stream";
  if (!photoType.test(file.type) && !(genericType && photoExtension.test(file.name))) {
    throw new Error("این فرمت پشتیبانی نمی‌شود. یک عکس JPG، PNG یا WebP انتخاب کنید.");
  }
  if (file.size === 0) throw new Error("این فایل خالی است. یک عکس دیگر انتخاب کنید.");
  if (file.size > maxInputSize) {
    throw new Error("حجم عکس بیشتر از ۲۰ مگابایت است. عکس کوچک‌تری انتخاب کنید.");
  }

  const photo = await decodePhoto(file);
  try {
    if (!photo.width || !photo.height) throw new Error("عکس باز نشد. یک عکس دیگر انتخاب کنید.");
    const scale = Math.min(1, 1024 / Math.max(photo.width, photo.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(photo.width * scale));
    canvas.height = Math.max(1, Math.round(photo.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("آماده‌سازی عکس ممکن نبود.");
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo.source, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("آماده‌سازی عکس ممکن نبود.");
    return blob;
  } finally {
    photo.release();
  }
}
