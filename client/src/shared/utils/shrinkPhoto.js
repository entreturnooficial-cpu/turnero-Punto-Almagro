/** Achica una imagen hasta que entre en esa caja, sin deformarla. Las que ya entran quedan de su tamaño. */
async function shrink(file, { width, height, name, type, quality }) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error('Esa imagen no se pudo abrir. Probá con una foto JPG o PNG.');
    });
    const scale = Math.min(1, width / img.naturalWidth, height / img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, type, quality));
    return new File([blob], name, { type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Las fotos del celular pesan más de lo que se deja subir y achicadas se ven igual. */
export const shrinkPhoto = (file) =>
  shrink(file, { width: 1800, height: 1800, name: 'entrada.jpg', type: 'image/jpeg', quality: 0.82 });

/** El logo, en PNG para que lo transparente siga transparente: el doble de lo que ocupa en los mails, para que se vea nítido. */
export const shrinkLogo = (file) =>
  shrink(file, { width: 448, height: 224, name: 'logo.png', type: 'image/png' });
