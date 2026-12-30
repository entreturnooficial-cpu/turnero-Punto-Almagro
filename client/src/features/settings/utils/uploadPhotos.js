import { shrinkPhoto } from '../../../shared/utils/shrinkPhoto.js';

/** Achica las fotos y las sube de a una (send: cómo se sube cada una). Devuelve lo que contestó la última. */
export async function uploadPhotos(files, send) {
  let answer;
  for (const file of files) answer = await send(await shrinkPhoto(file));
  return answer;
}

export const savedPhotos = (files) => (files.length === 1 ? 'Foto guardada.' : 'Fotos guardadas.');
