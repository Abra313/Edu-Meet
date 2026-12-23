export async function removeSignatureBackground(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const source = new Image();
      source.onload = () => resolve(source);
      source.onerror = () => reject(new Error('This signature image could not be opened. Choose another file.'));
      source.src = objectUrl;
    });
    const scale = Math.min(1, 1800 / image.naturalWidth, 1200 / image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not process this signature image. Choose another file.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = imageData;
    for (let index = 0; index < data.length; index += 4) {
      if (!data[index + 3]) continue;
      const background = Math.min(data[index], data[index + 1], data[index + 2]);
      const opacity = 255 - background;
      if (opacity <= 18) {
        data[index + 3] = 0;
        continue;
      }
      for (let channel = 0; channel < 3; channel += 1) {
        data[index + channel] = Math.min(255, Math.round(((data[index + channel] - background) * 255) / opacity));
      }
      data[index + 3] = Math.round((opacity * data[index + 3]) / 255);
    }
    context.putImageData(imageData, 0, 0);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Could not process this signature image. Choose another file.'));
      }, 'image/png');
    });
    const filename = file.name.replace(/\.[^.]+$/, '') || 'signature';
    return new File([blob], `${filename}.png`, { type: 'image/png', lastModified: Date.now() });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result) {
        reject(new Error('This signature image could not be opened. Choose another file.'));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error('This signature image could not be opened. Choose another file.'));
    reader.readAsDataURL(file);
  });
}
