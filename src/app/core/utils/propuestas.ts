import {
  OPCIONES_ALOJAMIENTO,
  OPCIONES_CONTRATACION,
  OPCIONES_LOGISTICA,
  OPCIONES_PAGO,
  etiquetaSegmento,
  nombreMaquina,
  normalizarTextoBusqueda,
} from './catalogos';
import { moneda } from './helpers';

export type TipoPropuesta = 'empleo' | 'lote' | 'corte';
export type EstadoPropuesta =
  | 'pendiente'
  | 'aceptada'
  | 'rechazada'
  | 'retirada'
  | 'expirada'
  | 'cerrada_por_aceptacion';

export interface CondicionesPropuesta {
  titulo?: string | null;
  puesto_trabajo?: string | null;
  especialidad_taller?: string | null;
  descripcion_corte?: string | null;
  tipo_tejido?: string | null;
  cantidad_piezas?: number | null;
  pago_por_pieza?: number | null;
  modalidad_pago?: string | null;
  modalidad_alojamiento?: string | null;
  modalidad_contratacion?: string | null;
  modalidad_trabajo?: string | null;
  logistica_entrega?: string | null;
  turno?: string | null;
  zona_ubicacion?: string | null;
  maquinas_requeridas?: string[];
  ofrece_alojamiento?: boolean;
  ofrece_comida?: boolean;
  ofrece_wifi?: boolean;
  ofrece_banio_privado?: boolean;
  cantidad_hijos_permitidos?: number | null;
  cama_dentro?: boolean;
  casal?: boolean;
}

export interface ContraofertaPropuesta {
  pago_por_pieza?: number | null;
  cantidad_piezas?: number | null;
  modalidad_pago?: string | null;
  modalidad_alojamiento?: string | null;
  turno?: string | null;
  nota?: string | null;
  solicitado_en?: string;
  solicitado_por?: string;
}

export interface CoincidenciaPropuesta {
  texto: string;
  tipo: 'maquinas' | 'vivienda' | 'zona';
}

export function extraerCondicionesDesdePublicacion(
  pub: any,
  tipo: TipoPropuesta,
): CondicionesPropuesta {
  if (!pub) return {};
  const maquinas = Array.isArray(pub.maquinas_requeridas) ? pub.maquinas_requeridas.filter(Boolean) : [];
  const modAloj = pub.modalidad_alojamiento ?? 'cama_fuera';
  const modContr = pub.modalidad_contratacion ?? 'individual';

  return {
    titulo: pub.titulo ?? null,
    puesto_trabajo: pub.puesto_trabajo ?? (tipo === 'empleo' ? pub.especialidad_taller ?? null : null),
    especialidad_taller: pub.especialidad_taller ?? null,
    descripcion_corte: tipo === 'lote' ? (pub.descripcion_corte ?? pub.titulo ?? null) : null,
    tipo_tejido: pub.tipo_tejido ?? null,
    cantidad_piezas: Number(pub.cantidad_piezas) > 0 ? Number(pub.cantidad_piezas) : null,
    pago_por_pieza: Number(pub.pago_por_pieza) > 0 ? Number(pub.pago_por_pieza) : null,
    modalidad_pago: pub.modalidad_pago ?? 'por_pieza',
    modalidad_alojamiento: modAloj,
    modalidad_contratacion: modContr,
    modalidad_trabajo: pub.modalidad_trabajo ?? 'Ambos',
    logistica_entrega: pub.logistica_entrega ?? 'acuerdo_mutuo',
    turno: pub.turno ?? 'Diurno',
    zona_ubicacion: pub.zona_ubicacion ?? null,
    maquinas_requeridas: maquinas,
    ofrece_alojamiento: !!pub.ofrece_alojamiento || modAloj === 'cama_dentro',
    ofrece_comida: !!pub.ofrece_comida,
    ofrece_wifi: !!pub.ofrece_wifi,
    ofrece_banio_privado: !!pub.ofrece_banio_privado,
    cantidad_hijos_permitidos: Number(pub.cantidad_hijos_permitidos) || 0,
    cama_dentro: modAloj === 'cama_dentro',
    casal: modContr === 'casal',
  };
}

export function resumenCondiciones(
  c: CondicionesPropuesta | null | undefined,
  tipo: TipoPropuesta,
): { etiqueta: string; valor: string }[] {
  if (!c || typeof c !== 'object') return [];
  const items: { etiqueta: string; valor: string }[] = [];

  // Prioridad de escaneo rápido (Brás / Madrugada): pago, volumen, zona y vivienda/casal primero
  if (Number(c.pago_por_pieza) > 0) {
    const mod = tipo === 'empleo'
      ? ` ${etiquetaSegmento(OPCIONES_PAGO, c.modalidad_pago, 'por pieza').toLowerCase()}`
      : ' / pza';
    items.push({ etiqueta: 'Pago', valor: `${moneda(c.pago_por_pieza)}${mod}` });
  }
  if (Number(c.cantidad_piezas) > 0) {
    items.push({ etiqueta: 'Volumen', valor: `${Number(c.cantidad_piezas).toLocaleString('pt-BR')} pzas` });
  }
  if (c.zona_ubicacion) items.push({ etiqueta: 'Zona', valor: c.zona_ubicacion });
  if (c.modalidad_alojamiento || c.cama_dentro || c.ofrece_alojamiento) {
    const val = (c.cama_dentro || c.ofrece_alojamiento) && !c.modalidad_alojamiento
      ? 'Cama dentro'
      : etiquetaSegmento(OPCIONES_ALOJAMIENTO, c.modalidad_alojamiento, 'Cama fuera');
    items.push({ etiqueta: 'Vivienda', valor: val });
  }
  if (c.modalidad_contratacion || c.casal) {
    const val = c.casal && !c.modalidad_contratacion
      ? 'Casal'
      : etiquetaSegmento(OPCIONES_CONTRATACION, c.modalidad_contratacion, 'Individual');
    items.push({ etiqueta: 'Modalidad', valor: val });
  }
  if (c.puesto_trabajo) items.push({ etiqueta: 'Puesto', valor: c.puesto_trabajo });
  if (c.descripcion_corte) items.push({ etiqueta: 'Lote', valor: c.descripcion_corte });
  if (c.especialidad_taller && !c.puesto_trabajo) {
    items.push({ etiqueta: 'Especialidad', valor: c.especialidad_taller });
  }
  if (c.tipo_tejido) items.push({ etiqueta: 'Tejido', valor: c.tipo_tejido });
  if (c.turno) items.push({ etiqueta: 'Turno', valor: c.turno });
  if (c.logistica_entrega && tipo !== 'empleo') {
    items.push({
      etiqueta: 'Logística',
      valor: etiquetaSegmento(OPCIONES_LOGISTICA, c.logistica_entrega, 'A combinar'),
    });
  }

  return items;
}

export function beneficiosCondiciones(c: CondicionesPropuesta | null | undefined): string[] {
  if (!c) return [];
  const lista: string[] = [];
  if (c.ofrece_alojamiento) lista.push('Vivienda');
  if (c.ofrece_comida) lista.push('Comida');
  if (c.ofrece_wifi) lista.push('Wi-Fi');
  if (c.ofrece_banio_privado) lista.push('Baño privado');
  if (Number(c.cantidad_hijos_permitidos) > 0) {
    lista.push(`Hasta ${c.cantidad_hijos_permitidos} hijo(s)`);
  }
  return lista;
}

export function calcularCoincidencias(propuesta: any, miPerfil: any): CoincidenciaPropuesta[] {
  const chips: CoincidenciaPropuesta[] = [];
  const c = (propuesta?.condiciones ?? {}) as CondicionesPropuesta;
  const contraparte = propuesta?.contraparte ?? null;
  const pub = propuesta?.publicacion ?? null;

  // 1. Máquinas en común
  const misMaquinas = new Set<string>(
    (Array.isArray(miPerfil?.maquinas_maneja) ? miPerfil.maquinas_maneja : [])
      .map((m: string) => normalizarTextoBusqueda(nombreMaquina(m))),
  );
  const maquinasProp = [
    ...(Array.isArray(c.maquinas_requeridas) ? c.maquinas_requeridas : []),
    ...(Array.isArray(pub?.maquinas_requeridas) ? pub.maquinas_requeridas : []),
  ];
  const comunes = Array.from(
    new Set(
      maquinasProp
        .filter((m: string) => misMaquinas.has(normalizarTextoBusqueda(nombreMaquina(m))))
        .map((m: string) => nombreMaquina(m)),
    ),
  );
  if (comunes.length > 0) {
    chips.push({
      tipo: 'maquinas',
      texto: comunes.length === 1 ? `Máquina: ${comunes[0]}` : `${comunes.length} máquinas compatibles`,
    });
  }

  // 2. Vivienda / Casal
  const ofreceVivienda = !!c.ofrece_alojamiento || c.modalidad_alojamiento === 'cama_dentro' || !!c.cama_dentro;
  const aceptaCasal = !!c.casal || c.modalidad_contratacion === 'casal';
  if (ofreceVivienda && (miPerfil?.busca_alojamiento || contraparte?.busca_alojamiento)) {
    chips.push({ tipo: 'vivienda', texto: 'Vivienda compatible' });
  } else if (ofreceVivienda) {
    chips.push({ tipo: 'vivienda', texto: 'Cama dentro' });
  }
  if (aceptaCasal && (miPerfil?.trabaja_en_casal || contraparte?.trabaja_en_casal)) {
    chips.push({ tipo: 'vivienda', texto: 'Casal compatible' });
  } else if (aceptaCasal) {
    chips.push({ tipo: 'vivienda', texto: 'Apto casal' });
  }

  // 3. Zona
  const miZona = normalizarTextoBusqueda(miPerfil?.zona_ubicacion);
  const otraZona = normalizarTextoBusqueda(c.zona_ubicacion || contraparte?.zona_ubicacion || pub?.zona_ubicacion);
  if (miZona && otraZona && (miZona === otraZona || miZona.includes(otraZona) || otraZona.includes(miZona))) {
    chips.push({ tipo: 'zona', texto: `Misma zona (${c.zona_ubicacion || contraparte?.zona_ubicacion || miPerfil?.zona_ubicacion})` });
  }

  return chips;
}

export function etiquetaEstadoPropuesta(estado: string): string {
  switch (estado) {
    case 'pendiente': return 'Pendiente';
    case 'aceptada': return 'Aceptada';
    case 'rechazada': return 'Rechazada';
    case 'retirada': return 'Retirada';
    case 'expirada': return 'Expirada';
    case 'cerrada_por_aceptacion': return 'Cerrada';
    default: return estado;
  }
}

export function claseEstadoPropuesta(estado: string): string {
  switch (estado) {
    case 'pendiente': return 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80';
    case 'aceptada': return 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200/80';
    case 'rechazada': return 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80';
    case 'retirada': return 'bg-stone-100 text-slate-600';
    case 'expirada': return 'bg-slate-100 text-slate-600';
    case 'cerrada_por_aceptacion': return 'bg-sky-50 text-sky-800';
    default: return 'bg-stone-100 text-slate-700';
  }
}

export function horasCooldownRestantes(
  rechazadaEn: string | null | undefined,
  cooldownHoras = 24,
): number {
  if (!rechazadaEn) return 0;
  const fin = new Date(rechazadaEn).getTime() + cooldownHoras * 3600_000;
  const diff = fin - Date.now();
  return diff > 0 ? Math.ceil(diff / 3600_000) : 0;
}

export function urgenciaVencimientoPropuesta(
  expiraEn: string | null | undefined,
  estado?: string,
): { porVencer: boolean; horasRestantes: number; etiqueta: string } | null {
  if (estado && estado !== 'pendiente') return null;
  if (!expiraEn) return null;
  const diff = new Date(expiraEn).getTime() - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) return null;
  const horas = Math.ceil(diff / 3600_000);
  if (horas > 24) return null;
  return {
    porVencer: true,
    horasRestantes: horas,
    etiqueta: diff < 3600_000 ? 'Vence en <1 h' : `Vence en ${horas} h`,
  };
}

export function resumenWhatsappPropuesta(propuesta: {
  tipo: TipoPropuesta;
  condiciones?: CondicionesPropuesta | null;
  publicacion?: { titulo?: string | null } | null;
}): string {
  const c = propuesta.condiciones ?? {};
  const partes: string[] = [];
  const base = c.puesto_trabajo || c.descripcion_corte || propuesta.publicacion?.titulo;
  if (base) partes.push(base);
  if (Number(c.pago_por_pieza) > 0) {
    const mod = propuesta.tipo === 'empleo'
      ? ` ${etiquetaSegmento(OPCIONES_PAGO, c.modalidad_pago, 'por pieza').toLowerCase()}`
      : ' / pza';
    partes.push(`${moneda(c.pago_por_pieza)}${mod}`);
  }
  if (Number(c.cantidad_piezas) > 0) {
    partes.push(`${Number(c.cantidad_piezas).toLocaleString('pt-BR')} pzas`);
  }
  if (c.zona_ubicacion) partes.push(c.zona_ubicacion);
  if (c.cama_dentro || c.modalidad_alojamiento === 'cama_dentro' || c.ofrece_alojamiento) {
    partes.push('Cama dentro');
  }
  if (c.casal || c.modalidad_contratacion === 'casal') {
    partes.push('Casal');
  }
  return partes.join(' · ') || `propuesta de ${propuesta.tipo}`;
}
