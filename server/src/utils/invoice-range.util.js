import { monthName } from './time.util.js';

export const monthRange = (period) => {
  const [year, month] = period.split('-').map(Number);
  return {
    from: `${period}-01`,
    to: `${period}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`,
  };
};
export const rangeOf = (invoice) =>
  invoice.from && invoice.to
    ? { from: invoice.from, to: invoice.to }
    : invoice.period.includes('..')
      ? { from: invoice.period.slice(0, 10), to: invoice.period.slice(12) }
      : monthRange(invoice.period);
export const rangeKey = (from, to) => {
  const month = from.slice(0, 7);
  return from === `${month}-01` && to === monthRange(month).to ? month : `${from}..${to}`;
};
export const rangeLabel = (from, to, file = false) => {
  const key = rangeKey(from, to);
  if (!key.includes('..')) {
    const [year, month] = key.split('-').map(Number);
    return `${monthName(month - 1)} de ${year}`;
  }
  const date = (s) =>
    s
      .split('-')
      .reverse()
      .join(file ? '-' : '/');
  return from === to ? `del ${date(from)}` : `del ${date(from)} al ${date(to)}`;
};
