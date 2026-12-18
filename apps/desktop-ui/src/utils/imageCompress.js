/**
 * Compress JPG/PNG/WEBP image files client-side via HTML5 Canvas (max width 1600px, quality 0.82).
 * PDF files and small images (< 350 KB) are returned unchanged.
 */
export async function compressImageIfNeeded(file, { maxWidth = 1600, quality = 0.82 } = {}) {
  if (!file) return file;
  const mime = String(file.type || '').toLowerCase();
  if (mime === 'application/pdf' || !mime.startsWith('image/')) {
    return file;
  }
  if (file.size <= 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        URL.revokeObjectURL(url);
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              return resolve(file);
            }
            const outName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
            return resolve(new File([blob], outName, { type: 'image/jpeg', lastModified: Date.now() }));
          },
          'image/jpeg',
          quality
        );
      } catch {
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}
