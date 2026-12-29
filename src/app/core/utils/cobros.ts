export type ModalidadPago = 'por_pieza' | 'mensual_fijo';

export type FrecuenciaCobro =
  | 'al_entregar'
  | '15_dias'
  | '30_dias'
  | '45_dias'
  | '60_dias'
  | 'por_corte'
  | 'libre';

export type EstadoPago = 'en_espera_de_pago' | 'parcial' | 'pagado';

export type ReferenciaTipoPago =
  | 'corte_manual'
  | 'asignacion_funcionario'
  | 'sub_corte'
  | 'historial_operacion';

export interface LiquidacionPago {
  id: string;
  usuario_id: string;
  referencia_tipo: ReferenciaTipoPago;
  referencia_id: string;
  monto_brl: number;
  pagado_en: string;
  nota?: string | null;
  created_at?: string;
}

export const FRECUENCIAS_COBRO: {
  id: FrecuenciaCobro;
  etiqueta: string;
  dias?: number;
}[] = [
  { id: 'al_entregar', etiqueta: 'Al entregar', dias: 0 },
  { id: '15_dias', etiqueta: '15 días', dias: 15 },
  { id: '30_dias', etiqueta: '30 días', dias: 30 },
  { id: '45_dias', etiqueta: '45 días', dias: 45 },
  { id: '60_dias', etiqueta: '60 días', dias: 60 },
  { id: 'por_corte', etiqueta: 'Por corte' },
  { id: 'libre', etiqueta: 'Fecha libre' },
];

export const MODALIDADES_PAGO: { id: ModalidadPago; etiqueta: string; sub: string }[] = [
  { id: 'por_pieza', etiqueta: 'Por pieza', sub: 'Variable según producción' },
  { id: 'mensual_fijo', etiqueta: 'Mensual fijo', sub: 'Sueldo fijo mensual' },
];

export function etiquetaFrecuenciaCobro(f: string | null | undefined): string {
  return FRECUENCIAS_COBRO.find(x => x.id === f)?.etiqueta ?? 'Fecha libre';
}

export function sugerirFechaCobro(
  fechaInicioIso: string | null | undefined,
  frecuencia: FrecuenciaCobro
): string {
  const def = FRECUENCIAS_COBRO.find(x => x.id === frecuencia);
  if (def?.dias === undefined) return '';
  const base = fechaInicioIso ? new Date(`${fechaInicioIso.slice(0, 10)}T12:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + def.dias);
  return base.toISOString().slice(0, 10);
}

export function calcularEstadoYSaldo(
  montoTotal: number,
  abonosSum: number
): { pagado: number; saldo: number; estado: EstadoPago } {
  const total = Math.max(0, Number(montoTotal || 0));
  const pagado = Math.max(0, Number((abonosSum || 0).toFixed(2)));
  const saldo = Math.max(0, Number((total - pagado).toFixed(2)));
  let estado: EstadoPago = 'en_espera_de_pago';
  if (pagado > 0) {
    estado = saldo <= 0 ? 'pagado' : 'parcial';
  }
  return { pagado, saldo, estado };
}
