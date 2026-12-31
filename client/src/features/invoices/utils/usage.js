/** ¿El nombre ya dice «máquina»? Así no queda «máquina Máquina Sculp». */
const saysMachine = (name) =>
  /^(maquina|equipo)\b/i.test(
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim(),
  );

const byName = ([a], [b]) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' });

/**
 * Las horas que usó una profesional, sumadas por espacio y por máquina, para el cartel de «Facturar».
 * Sale de los nombres guardados en cada turno: si mañana se suma un box o una máquina, aparece sola.
 * Una máquina que se sumó al reservar va por todo el turno (las mismas horas que el espacio); las alquiladas
 * por horas (rentals) suman las suyas.
 * Devuelve [{ label, minutes }]: primero los espacios y después las máquinas, cada grupo por nombre.
 */
export function usageLines(items = []) {
  const spaces = new Map();
  const machines = new Map();
  const add = (map, name, minutes) => map.set(name, (map.get(name) ?? 0) + minutes);
  for (const item of items) {
    const minutes = Math.round((item.hours ?? (item.end - item.start) / 60) * 60);
    if (!minutes) continue;
    add(spaces, String(item.space ?? '').trim() || 'Espacio', minutes);
    for (const machine of item.machines ?? []) {
      const name = String(machine ?? '').trim();
      if (name) add(machines, name, minutes);
    }
    for (const { name, hours } of item.rentals ?? []) add(machines, name.trim(), Math.round(hours * 60));
  }
  return [
    ...[...spaces].sort(byName).map(([name, minutes]) => ({ label: name, minutes })),
    ...[...machines]
      .sort(byName)
      .map(([name, minutes]) => ({ label: saysMachine(name) ? name : `equipo ${name}`, minutes })),
  ];
}
