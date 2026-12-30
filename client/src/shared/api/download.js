import { api } from './client.js';

/** Baja un archivo de la API (con la sesión) y lo guarda con ese nombre en la compu o el celular. */
export async function downloadFile(path, filename, query) {
  const blob = await api.blob(path, { query });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Se libera después: si se libera enseguida, algunos navegadores cortan la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
