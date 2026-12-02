const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export interface PuntoSerie { etq: string; valor: number; }

/**
 * Suma `valor(item)` por mes durante los últimos `meses` meses (los meses sin datos quedan en 0).
 * Sirve para los gráficos de los paneles: producción, dinero movido, cobros...
 */
export function serieMensual<T>(
  items: T[], fecha: (i: T) => string | null | undefined, valor: (i: T) => number, meses = 6,
): PuntoSerie[] {
  const hoy = new Date();
  const claves: string[] = [];
  const salida: PuntoSerie[] = [];
  for (let k = meses - 1; k >= 0; k--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - k, 1);
    claves.push(`${d.getFullYear()}-${d.getMonth()}`);
    salida.push({ etq: MESES[d.getMonth()], valor: 0 });
  }
  for (const it of items) {
    const f = fecha(it);
    if (!f) continue;
    const d = new Date(f);
    if (isNaN(d.getTime())) continue;
    const i = claves.indexOf(`${d.getFullYear()}-${d.getMonth()}`);
    if (i >= 0) salida[i].valor += Number(valor(it)) || 0;
  }
  return salida;
}

/** Variación porcentual del último mes frente al anterior. null si no hay con qué comparar. */
export function variacion(serie: PuntoSerie[]): number | null {
  if (serie.length < 2) return null;
  const actual = serie[serie.length - 1].valor;
  const previo = serie[serie.length - 2].valor;
  if (previo === 0) return actual > 0 ? 100 : null;
  return Math.round(((actual - previo) / previo) * 1000) / 10;
}

export const ultimoMes = (serie: PuntoSerie[]): number => serie[serie.length - 1]?.valor ?? 0;

export const fechaCorta = (f: string | null | undefined): string =>
  f ? new Date(f).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
