/**
 * Helpers compartidos de códigos cortos legibles de trazabilidad para Producción, Lotes, Cortes y Subcortes.
 * Nunca expone UUIDs crudos como etiqueta principal.
 */

export interface ConCodigo {
  id?: string | null;
  codigo?: string | null;
}

function codigoNumericoFallback(prefijo: string, id?: string | null): string {
  const limpio = String(id || '').replace(/[^a-fA-F0-9]/g, '');
  if (!limpio) return `${prefijo}-000`;
  const val = parseInt(limpio.slice(0, 6), 16);
  const num = 100 + (Number.isFinite(val) ? (val % 900) : 0);
  return `${prefijo}-${num}`;
}

/** Código legible para Lotes (`LT-###`). */
export function codigoLote(item?: ConCodigo | null): string {
  const cod = String(item?.codigo || '').trim();
  if (cod) return cod;
  return codigoNumericoFallback('LT', item?.id);
}

/** Código legible para Cortes (`<COD_LOTE>-C#` o `CT-###` si es directo). */
export function codigoCorte(
  item?: (ConCodigo & { lote_origen_id?: string | null }) | null,
  lote?: ConCodigo | null,
  idx?: number,
): string {
  const cod = String(item?.codigo || '').trim();
  if (cod) return cod;
  if (lote?.codigo || item?.lote_origen_id) {
    const base = codigoLote(lote ?? { id: item?.lote_origen_id });
    return `${base}-C${Math.max(1, idx ?? 1)}`;
  }
  return codigoNumericoFallback('CT', item?.id);
}

/** Código legible para Cortes manuales (`MN-###`). */
export function codigoManual(item?: ConCodigo | null): string {
  const cod = String(item?.codigo || '').trim();
  if (cod) return cod;
  return codigoNumericoFallback('MN', item?.id);
}

/** Código legible para Subcortes / repartos (`<COD_CORTE>-S#` o `SC-###`). */
export function codigoSubcorte(
  item?: ConCodigo | null,
  corteCodigo?: string | null,
  idx?: number,
): string {
  const cod = String(item?.codigo || '').trim();
  if (cod) return cod;
  if (corteCodigo) {
    return `${corteCodigo}-S${Math.max(1, idx ?? 1)}`;
  }
  return codigoNumericoFallback('SC', item?.id);
}

/** Copia texto al portapapeles de forma segura en navegador y SSR. */
export async function copiarTexto(texto: string): Promise<boolean> {
  if (!texto || typeof navigator === 'undefined') return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Fallback abajo
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = texto;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface ComprobanteLiquidacionParams {
  codigo: string;
  titulo: string;
  piezas: number;
  bruto: number;
  descuento?: number;
  neto: number;
  contraparte?: string | null;
  fecha?: string | null;
  motivoDescuento?: string | null;
}

function fmtBrl(valor: number): string {
  return `R$ ${Number(valor || 0).toFixed(2).replace('.', ',')}`;
}

/** Genera un comprobante compacto legible para WhatsApp o envío rápido. */
export function formatearComprobanteLiquidacion(p: ComprobanteLiquidacionParams): string {
  const fechaTxt = p.fecha
    ? new Date(p.fecha).toLocaleDateString('es-419', { day: '2-digit', month: '2-digit', year: 'numeric' })
    : new Date().toLocaleDateString('es-419', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const lineas = [
    `*COMPROBANTE PRONTOYA · ${p.codigo}*`,
    `Trabajo: ${p.titulo}`,
    p.contraparte ? `Contraparte: ${p.contraparte}` : null,
    `Piezas: ${Number(p.piezas || 0)}`,
    `Monto bruto: ${fmtBrl(p.bruto)}`,
    Number(p.descuento || 0) > 0
      ? `Descuento: -${fmtBrl(Number(p.descuento))}${p.motivoDescuento ? ` (${p.motivoDescuento})` : ''}`
      : null,
    `*Total liquidado: ${fmtBrl(p.neto)}*`,
    `Fecha: ${fechaTxt}`,
  ].filter(Boolean);
  return lineas.join('\n');
}

/** Comparte el comprobante vía Web Share API o lo copia al portapapeles como respaldo. */
export async function compartirComprobante(
  p: ComprobanteLiquidacionParams,
): Promise<'share' | 'copiado' | 'error'> {
  const texto = formatearComprobanteLiquidacion(p);
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `Comprobante ${p.codigo} - ProntoYA`,
        text: texto,
      });
      return 'share';
    } catch (err: any) {
      if (err?.name === 'AbortError') return 'error';
    }
  }
  const ok = await copiarTexto(texto);
  return ok ? 'copiado' : 'error';
}
