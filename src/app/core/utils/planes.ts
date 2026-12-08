import { Rol } from './gamificacion';

/**
 * Catálogo de planes SEPARADO por tipo de cuenta.
 * - Suscripciones: modeladas en USDT / USDC (la autoridad final es la tabla `planes` y RPCs en backend).
 * - Cortes manuales y divisiones entre compañeros: se liquidan en reales (BRL / R$), con cupo de compañeros extra por rol y plan.
 */
export type PlanId = 'basico' | 'pro' | 'gold' | 'operario_pro';
export type Ciclo = 'mensual' | 'trimestral' | 'anual';
export type Grupo = 'empresa' | 'operario';
export type MonedaStable = 'USDT' | 'USDC';
export type MonedaCorte = 'BRL';

export interface Beneficio {
  txt: string;
  /** true = todavía no está construido en la app; se muestra como "Próximamente". */
  proximamente?: boolean;
  /** true = la generó el admin a partir de los límites; se regenera sola. */
  auto?: boolean;
}

export interface Limites {
  max_operarios?: number | null;
  /** Máximo de compañeros extra que se pueden sumar a un corte manual. */
  max_companeros_corte?: number | null;
  anuncios_activos_max?: number | null;
  anuncios_vip_mes?: number | null;
  /** Postulaciones en espera de respuesta, sumando todos los tipos (lotes, vacantes, propuestas y voladoras). */
  postulaciones_max?: number | null;
  /** Voladoras (turnos de fin de semana) activas a la vez. */
  voladoras_activas_max?: number | null;
  ofertas_corte_max?: number | null;
  erp_completo?: boolean;
  reportes?: boolean;
  registro_manual?: boolean;
  cosmeticos?: 'basico' | 'pro' | 'gold';
}

export interface Plan {
  id: PlanId;
  nombre: string;
  grupo: Grupo;
  /** en centavos / unidad base configurada (se muestra en USDT o USDC) */
  mensual: number;
  trimestral: number;
  anual: number;
  popular?: boolean;
  resumen: string;
  limites: Limites;
  beneficios: Beneficio[];
  apariencia: string[];
}

export interface FuentePlanPerfil {
  rol?: Rol | string | null;
  plan?: string | null;
  plan_vigente_hasta?: string | null;
}

export interface FuenteSuscripcion {
  plan_id?: string | null;
  estado?: string | null;
  expira_el?: string | null;
  created_at?: string | null;
}

export const DESCUENTO_CICLO: Record<Ciclo, number> = {
  mensual: 0,
  trimestral: 0.11,
  anual: 0.22,
};

export const MESES_CICLO: Record<Ciclo, number> = {
  mensual: 1,
  trimestral: 3,
  anual: 12,
};

export const ETIQUETA_CICLO: Record<Ciclo, string> = {
  mensual: 'Mensual',
  trimestral: 'Trimestral (3 meses)',
  anual: 'Anual (12 meses)',
};

/** Limita los decimales a un rango seguro de 2 a 3 lugares después del punto. */
export const redondearDecimales = (valor: number, decimales: number = 2): number => {
  const digitos = Math.min(3, Math.max(2, Math.trunc(decimales)));
  const factor = Math.pow(10, digitos);
  return Number((Math.round((Number(valor) || 0) * factor) / factor).toFixed(digitos));
};

/** Formatea un número o porcentaje con 2 o 3 decimales limpios. */
export const formatoNumeroCorto = (valor: number, decimales: number = 2): string => {
  const digitos = Math.min(3, Math.max(2, Math.trunc(decimales)));
  const limpio = redondearDecimales(valor, digitos);
  return limpio.toLocaleString('en-US', {
    minimumFractionDigits: digitos,
    maximumFractionDigits: digitos,
  });
};

export const calcularPrecioCiclo = (mensualCentavos: number, ciclo: Ciclo): number => {
  const meses = MESES_CICLO[ciclo] ?? 1;
  const desc = DESCUENTO_CICLO[ciclo] ?? 0;
  return Math.round(mensualCentavos * meses * (1 - desc));
};

/**
 * Cupo de compañeros extra en cortes manuales (sin contar al titular):
 * - Funcionario (operario): 1 en plan gratis/básico (casal/dúo), 5 en pago/pro.
 * - Tienda / Oficina (empresa): 5 en gratis/básico, 15 en pro, 30 en gold.
 */
export const maxCompanerosCorteDePlan = (
  rol: string | null | undefined,
  planId: PlanId | null | undefined
): number | null => {
  if (rol === 'funcionario') {
    return planId === 'operario_pro' ? 5 : 1;
  }
  if (planId === 'gold') return 30;
  if (planId === 'pro') return 15;
  return 5;
};

export const PLANES: Plan[] = [
  {
    id: 'basico',
    nombre: 'Básico',
    grupo: 'empresa',
    mensual: 799,
    trimestral: 2133,
    anual: 7479,
    resumen: 'Ideal para empezar por 3 o 12 meses con costo accesible para tu oficina o tienda.',
    limites: {
      max_operarios: 3,
      max_companeros_corte: 5,
      anuncios_activos_max: 4,
      postulaciones_max: 6,
      voladoras_activas_max: 3,
      anuncios_vip_mes: 0,
      ofertas_corte_max: 3,
      erp_completo: false,
      reportes: false,
      registro_manual: false,
      cosmeticos: 'basico',
    },
    beneficios: [
      { txt: 'Perfil verificado para tu oficina o tienda' },
      { txt: 'Hasta 4 anuncios activos simultáneos' },
      { txt: 'Hasta 3 operarios en tu equipo' },
      { txt: 'Hasta 5 compañeros por corte manual (en R$)' },
      { txt: 'Hasta 3 ofertas de corte activas' },
      { txt: 'Hasta 6 postulaciones en espera' },
    ],
    apariencia: ['Fondo de color sólido para tu portada'],
  },
  {
    id: 'pro',
    nombre: 'Taller Pro',
    grupo: 'empresa',
    mensual: 999,
    trimestral: 2667,
    anual: 9351,
    popular: true,
    resumen: 'Para talleres y tiendas con movimiento continuo en planes de 3 o 12 meses.',
    limites: {
      max_operarios: 12,
      max_companeros_corte: 15,
      postulaciones_max: 12,
      voladoras_activas_max: 8,
      anuncios_activos_max: 12,
      anuncios_vip_mes: 8,
      ofertas_corte_max: 15,
      erp_completo: true,
      reportes: true,
      registro_manual: true,
      cosmeticos: 'pro',
    },
    beneficios: [
      { txt: 'Todo lo del plan Básico' },
      { txt: 'Hasta 12 anuncios activos en el feed' },
      { txt: '8 anuncios destacados al mes' },
      { txt: 'Hasta 12 operarios en tu equipo' },
      { txt: 'Hasta 15 compañeros por corte manual (en R$)' },
      { txt: 'Control de cortes, piezas y liquidación' },
      { txt: 'Hasta 12 postulaciones en espera' },
    ],
    apariencia: ['Patrones vectoriales para la portada', 'Iconos y avatares SVG'],
  },
  {
    id: 'gold',
    nombre: 'Élite / Gold',
    grupo: 'empresa',
    mensual: 1499,
    trimestral: 4002,
    anual: 14031,
    resumen: 'Mayor alcance y prioridad por trimestre o año a medida que sumamos funciones.',
    limites: {
      max_operarios: 24,
      max_companeros_corte: 30,
      postulaciones_max: 24,
      voladoras_activas_max: 16,
      anuncios_activos_max: 24,
      anuncios_vip_mes: 16,
      ofertas_corte_max: 30,
      erp_completo: true,
      reportes: true,
      registro_manual: true,
      cosmeticos: 'gold',
    },
    beneficios: [
      { txt: 'Todo lo del Taller Pro' },
      { txt: 'Hasta 24 operarios en tu equipo' },
      { txt: 'Hasta 24 anuncios activos en el feed' },
      { txt: 'Hasta 30 compañeros por corte manual (en R$)' },
      { txt: 'Hasta 24 postulaciones y 16 voladoras activas' },
      { txt: 'Hasta 16 destacados VIP al mes' },
      { txt: 'Nuevas herramientas a medida que se habiliten', proximamente: true },
    ],
    apariencia: ['Colección Gold: avatares destacados', 'Marco especial', 'Patrones de portada'],
  },
  {
    id: 'operario_pro',
    nombre: 'Operario Pro',
    grupo: 'operario',
    mensual: 399,
    trimestral: 1065,
    anual: 3735,
    popular: true,
    resumen: 'Planes trimestrales y anuales económicos para operarios que recién empiezan.',
    limites: {
      max_operarios: 0,
      max_companeros_corte: 5,
      anuncios_activos_max: 6,
      anuncios_vip_mes: 0,
      postulaciones_max: 12,
      voladoras_activas_max: 5,
      erp_completo: false,
      reportes: true,
      registro_manual: true,
      cosmeticos: 'pro',
    },
    beneficios: [
      { txt: 'Perfil verificado ante oficinas y tiendas' },
      { txt: 'Hasta 6 anuncios activos de disponibilidad' },
      { txt: 'Hasta 12 postulaciones en espera' },
      { txt: 'Hasta 5 compañeros por corte manual (división en R$)' },
      { txt: 'Historial simple de tus pagos y vales' },
    ],
    apariencia: ['Iconos SVG y colores personalizados'],
  },
];

/** Lo que incluye el plan gratis de cada tipo de cuenta (máx. 3 anuncios activos, sin VIP). */
export const INCLUYE_GRATIS: Record<Grupo, string[]> = {
  empresa: [
    'Hasta 3 anuncios activos',
    'Hasta 3 ofertas de corte activas',
    '1 operario en tu equipo',
    'Hasta 3 postulaciones en espera (lotes, vacantes y voladoras)',
    'Hasta 5 compañeros por corte manual (en R$)',
    'Fondo de color básico para tu portada',
  ],
  operario: [
    'Hasta 3 anuncios activos',
    'Hasta 3 postulaciones en espera (lotes, vacantes y voladoras)',
    'Hasta 1 compañero extra por corte (modo pareja / casal en R$)',
    'Postularte y recibir trabajos asignados',
    'Historial básico de tus trabajos',
  ],
};

/** Colores del sello por plan (clases completas para Tailwind). */
export const PLAN_ESTILO: Record<PlanId, { texto: string; fondo: string }> = {
  basico:       { texto: 'text-sky-600',    fondo: 'bg-sky-50 text-sky-800' },
  pro:          { texto: 'text-teal-600',   fondo: 'bg-teal-50 text-teal-800' },
  gold:         { texto: 'text-amber-500',  fondo: 'bg-amber-50 text-amber-800' },
  operario_pro: { texto: 'text-teal-600',   fondo: 'bg-teal-50 text-teal-800' },
};

export const grupoDeRol = (rol: string): Grupo => (rol === 'funcionario' ? 'operario' : 'empresa');

/** Cada tipo de cuenta ve sólo sus planes. */
export const planesPara = (rol: string): Plan[] => PLANES.filter(p => p.grupo === grupoDeRol(rol));

export const precio = (p: Plan, ciclo: Ciclo): number => {
  if (ciclo === 'trimestral') return p.trimestral;
  if (ciclo === 'anual') return p.anual;
  return p.mensual;
};

/** Formatea monto en USDT o USDC (sin R$). */
export const formatoPrecio = (
  centavos: number,
  decimales: number = 2,
  moneda: MonedaStable = 'USDT'
): string => {
  const digitos = Math.min(3, Math.max(2, Math.trunc(decimales)));
  const monto = redondearDecimales((Number(centavos) || 0) / 100, digitos);
  return (
    monto.toLocaleString('en-US', {
      minimumFractionDigits: digitos,
      maximumFractionDigits: digitos,
    }) + ` ${moneda}`
  );
};

/** Formatea montos de cortes y divisiones en reales brasileños (R$). */
export const formatoBrl = (valor: number, decimales: number = 2): string => {
  const digitos = Math.min(2, Math.max(2, Math.trunc(decimales)));
  const monto = redondearDecimales(Number(valor) || 0, digitos);
  return `R$ ${monto.toLocaleString('pt-BR', {
    minimumFractionDigits: digitos,
    maximumFractionDigits: digitos,
  })}`;
};

/** Cuánto se ahorra pagando el ciclo frente a meses sueltos. */
export const ahorroCiclo = (p: Plan, ciclo: Ciclo): number => {
  const sinDescuento = p.mensual * (MESES_CICLO[ciclo] ?? 1);
  return Math.max(0, sinDescuento - precio(p, ciclo));
};

export const ahorroAnual = (p: Plan): number => ahorroCiclo(p, 'anual');

/** ¿El plan sigue vigente hoy? */
export const planVigente = (plan?: string | null, hasta?: string | null): PlanId | null => {
  if (!plan) return null;
  const normalizado = plan.toLowerCase().trim();
  if (['free', 'gratis'].includes(normalizado)) return null;
  if (hasta && new Date(hasta).getTime() <= Date.now()) return null;
  const match = PLANES.find(p => p.id === normalizado);
  // Un plan creado desde el admin no está en PLANES: sigue siendo un plan de pago vigente.
  return (match ? match.id : normalizado) as PlanId;
};

/** Resuelve el plan vigente combinando suscripción activa y perfil. */
export const resolverEstadoPlan = (
  perfil: FuentePlanPerfil | null | undefined,
  suscripciones: FuenteSuscripcion[] = []
): { planId: PlanId | null; vigenteHasta: string | null } => {
  const ahora = Date.now();

  const subActiva = [...suscripciones]
    .filter(s => (s.estado ?? '').toLowerCase().trim() === 'activa')
    .filter(s => !s.expira_el || new Date(s.expira_el).getTime() > ahora)
    .sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())[0];

  if (subActiva?.plan_id) {
    const idSub = planVigente(subActiva.plan_id, subActiva.expira_el);
    if (idSub) {
      return {
        planId: idSub,
        vigenteHasta: subActiva.expira_el ?? perfil?.plan_vigente_hasta ?? null,
      };
    }
  }

  const idPerfil = planVigente(perfil?.plan, perfil?.plan_vigente_hasta);
  if (idPerfil) {
    return {
      planId: idPerfil,
      vigenteHasta: perfil?.plan_vigente_hasta ?? null,
    };
  }

  return {
    planId: null,
    vigenteHasta: perfil?.plan_vigente_hasta ?? null,
  };
};

export const nombreDePlan = (id: string | null | undefined): string => {
  if (!id) return 'Gratis';
  const normalizado = id.toLowerCase().trim();
  if (['free', 'gratis'].includes(normalizado)) return 'Gratis';
  return PLANES.find(p => p.id === normalizado)?.nombre ?? id.toUpperCase();
};

export const esPlanPagoId = (id: string | null | undefined): boolean => {
  if (!id) return false;
  const normalizado = id.toLowerCase().trim();
  return !['', 'free', 'gratis'].includes(normalizado);
};

/** Rango del cosmético que cada plan desbloquea: 1 gratis/básico, 2 pro, 3 gold. */
export const rangoCosmeticos = (l: Limites | null | undefined): number =>
  l?.cosmeticos === 'gold' ? 3 : l?.cosmeticos === 'pro' ? 2 : 1;