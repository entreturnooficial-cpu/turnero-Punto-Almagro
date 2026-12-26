/** El tamaño de una imagen PNG o JPG, leído de sus primeros bytes: { width, height }, o null si no se puede saber. */
export function imageSize(buffer) {
  if (buffer.length > 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return sized(buffer.readUInt32BE(16), buffer.readUInt32BE(20));
  }
  if (buffer.length < 4 || buffer.readUInt16BE(0) !== 0xffd8) return null;
  // Un JPG es una fila de bloques (marca, largo, datos). El tamaño está en el que describe la imagen: C0 a CF, menos C4, C8 y CC.
  for (let i = 2; i + 9 < buffer.length && buffer[i] === 0xff; i += 2 + buffer.readUInt16BE(i + 2)) {
    const mark = buffer[i + 1];
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      return sized(buffer.readUInt16BE(i + 7), buffer.readUInt16BE(i + 5));
    }
  }
  return null;
}
const sized = (width, height) => (width && height ? { width, height } : null);

/** El mismo tamaño, agrandado o achicado hasta entrar justo en esa caja, sin deformarse. */
export function fitIn({ width, height }, box) {
  const scale = Math.min(box.width / width, box.height / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
