/** Copia un texto y dice si pudo. En los navegadores que no dan permiso (los de adentro de otras apps), a la antigua. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const before = document.activeElement;
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;opacity:0';
    document.body.append(area);
    area.select();
    const copied = document.execCommand?.('copy') ?? false;
    area.remove();
    before?.focus?.();
    return copied;
  }
}
