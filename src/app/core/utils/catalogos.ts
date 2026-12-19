// src/app/core/utils/catalogos.ts
// Fuente única de catálogos para crear-publicacion, feed-trabajos y detalle-trabajo.
import { MAQUINAS, ZONAS } from './helpers';

/** Valor del <select> que activa el campo de texto libre ("Otro"). */
export const OTRO = '__otro__';
/** Valor del filtro del feed: "ciudades fuera de la lista". */
export const ZONA_OTRAS = '__otras_zonas__';

/** Países disponibles para nacionalidad y residencia laboral en Brasil. */
export const PAISES_ORIGEN = [
  'Brasil', 'Bolivia', 'Venezuela', 'Haití', 'Perú', 'Paraguay',
  'Colombia', 'Cuba', 'Argentina', 'Angola', 'China', 'Otro',
];

export const MODALIDADES_COMERCIALES = ['Feirinha', 'Firma', 'Ambos'] as const;

export interface OpcionSegmento {
  v: string;
  t: string;
}

export const OPCIONES_MODALIDAD_TRABAJO: OpcionSegmento[] = [
  { v: 'Feirinha', t: 'Feirinha' },
  { v: 'Firma', t: 'Firma' },
  { v: 'Ambos', t: 'Ambos' },
];

export const OPCIONES_LOGISTICA: OpcionSegmento[] = [
  { v: 'oficina_retira', t: 'Taller retira' },
  { v: 'tienda_entrega', t: 'Tienda entrega' },
  { v: 'acuerdo_mutuo', t: 'A combinar' },
];

export const OPCIONES_ALOJAMIENTO: OpcionSegmento[] = [
  { v: 'cama_fuera', t: 'Cama fuera' },
  { v: 'cama_dentro', t: 'Cama dentro' },
  { v: 'opcional', t: 'A convenir' },
];

export const OPCIONES_CONTRATACION: OpcionSegmento[] = [
  { v: 'individual', t: 'Individual' },
  { v: 'casal', t: 'Casal' },
  { v: 'equipo', t: 'Equipo' },
];

export const OPCIONES_PAGO: OpcionSegmento[] = [
  { v: 'por_pieza', t: 'Por pieza' },
  { v: 'salario_semanal', t: 'Semanal' },
  { v: 'salario_mensual', t: 'Mensual' },
];

export const OPCIONES_TURNO: OpcionSegmento[] = [
  { v: 'Diurno', t: 'Diurno' },
  { v: 'Nocturno', t: 'Nocturno' },
  { v: 'A combinar', t: 'A combinar' },
];

export type CampoBeneficioCondicion =
  | 'ofrece_alojamiento'
  | 'ofrece_comida'
  | 'ofrece_wifi'
  | 'ofrece_banio_privado';

export const BENEFICIOS_CONDICIONES: { campo: CampoBeneficioCondicion; texto: string }[] = [
  { campo: 'ofrece_alojamiento', texto: 'Vivienda' },
  { campo: 'ofrece_comida', texto: 'Comida' },
  { campo: 'ofrece_wifi', texto: 'Wi-Fi libre' },
  { campo: 'ofrece_banio_privado', texto: 'Baño privado' },
];

export function etiquetaSegmento(opciones: OpcionSegmento[], valor: string | null | undefined, defecto = ''): string {
  if (!valor) return defecto;
  return opciones.find(o => o.v === valor)?.t ?? valor;
}

export function normalizarTextoBusqueda(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function contieneEnlaceOTelefono(texto: string): boolean {
  const tieneUrl = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|com\.br|net|org|io|app|me|ly|gg|xyz|shop|store)(\/|\s|$))/i.test(texto);
  const digitos = texto.replace(/\D/g, '');
  return tieneUrl || digitos.length >= 8;
}

export function pareceSpamOTextoBasura(texto: string): boolean {
  const limpio = texto.trim();
  if (!limpio) return false;
  if (/(.)\1{3,}/i.test(limpio)) return true;
  if (/(gana dinero rápido|cripto|casino|apuestas|préstamo fácil|prestamo facil|sigueme|sígueme|whatsapp\.com|t\.me\/)/i.test(limpio)) return true;
  const letras = limpio.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letras.length >= 12) {
    const mayusculas = letras.replace(/[^A-ZÀ-Ÿ]/g, '').length;
    if (mayusculas / letras.length > 0.75) return true;
  }
  return false;
}

export function validarTextoLibreCatalogo(valor: string, etiqueta: string): string | null {
  const v = valor.trim();
  if (v.length < 3) return `Escribe ${etiqueta} (mínimo 3 caracteres).`;
  if (v.length > 60) return `${etiqueta[0].toUpperCase()}${etiqueta.slice(1)} es demasiado largo (máximo 60 caracteres).`;
  if (pareceSpamOTextoBasura(v) || contieneEnlaceOTelefono(v)) {
    return `Revisa ${etiqueta}: no uses enlaces, teléfonos ni texto repetitivo.`;
  }
  return null;
}

export interface ItemCatalogo {
  id: string;
  nombre: string;
  categoria?: string;
}

/** Especialidades amplias del rubro textil y confección. */
export const ESPECIALIDADES_TALLER: string[] = [
  'Costura y Confección Completa',
  'Corte y Tizado Industrial',
  'Moldería y Escalado (Modelagem)',
  'Sublimación y Estampado Digital',
  'Serigrafía / Silk Screen',
  'DTF Textil y Transfer',
  'Bordado Industrial y Parches',
  'Ojalado y Pegado de Botones',
  'Presillado y Travete',
  'Acabados, Limpieza y Revisión (QC)',
  'Plancha, Vapor y Doblado',
  'Empaque, Etiquetado y Despacho',
  'Lavandería y Tintorería Textil',
  'Tejeduría / Tricotaje (Tricô)',
  'Confección de Moda Íntima / Lencería',
  'Confección de Moda Playa / Bikini',
  'Confección de Línea Deportiva / Fitness',
  'Confección de Jeans / Denim',
  'Confección de Sastrería / Uniformes',
  'Confección Infantil / Bebé',
  'Confección Moda Gestante / Plus Size',
  'Confección de Ropa de Cama y Hogar',
];

/** Tipos de tejido y materiales textiles. */
export const TIPOS_TEJIDO: string[] = [
  'Malha (Malla / Jersey)',
  'Moletom y Moletinho (Felpa / Algodón perchado)',
  'Ribana / Canelado',
  'Suplex / Poliamida / Elastano (Fitness & Playa)',
  'Tecido Plano (Algodón, Popelina, Lino, Oxford)',
  'Jeans / Sarja / Brim (Denim y Sarga)',
  'Microfibra / Cetim / Renda (Lencería y Raso)',
  'Viscose / Crepe / Chiffon (Fluidos)',
  'Poliéster / Dry Fit',
  'Neoprene / Scuba',
  'Tricô / Punto tejido',
  'Tactel / Nylon / Ripstop',
  'Couro / Sintético / Napa',
  'Misto / Todos los tejidos',
];

/** Puestos y oficios del rubro de confección y soporte de taller. */
export const PUESTOS_Y_OFICIOS: string[] = [
  'Costurero(a) Overlock',
  'Costurero(a) Recta Industrial',
  'Costurero(a) Galoneira / Collareta',
  'Costurero(a) Overlock + Recta',
  'Costurero(a) Polivalente (Overlock / Recta / Galoneira)',
  'Ojalero(a) Industrial',
  'Botonero(a) Industrial',
  'Presillador(a) / Travete',
  'Cortador(a) de Tela / Máquina de Corte',
  'Modelista / Patronista',
  'Estampador(a) / Sublimador(a) / Serigrafía',
  'Bordador(a) Industrial',
  'Revisor(a) de Calidad / Arremate',
  'Planchador(a) / Passadeira a Vapor',
  'Empacador(a) / Dobrador(a) / Auxiliar de Depósito',
  'Casal de Costura',
  'Encargado(a) / Líder de Producción',
  'Cocinero(a) para el Taller',
  'Auxiliar de Cocina / Limpieza del Taller',
];

/** Puestos donde no tiene sentido exigir una máquina. */
export const PUESTOS_SIN_MAQUINA: string[] = [
  'Revisor(a) de Calidad / Arremate',
  'Empacador(a) / Dobrador(a) / Auxiliar de Depósito',
  'Encargado(a) / Líder de Producción',
  'Cocinero(a) para el Taller',
  'Auxiliar de Cocina / Limpieza del Taller',
];

const MAQUINAS_COMPLEMENTARIAS: ItemCatalogo[] = [
  { id: 'overlock_3_hilos', nombre: 'Overlock 3 hilos' },
  { id: 'overlock_4_hilos', nombre: 'Overlock 4 hilos (Ponteira)' },
  { id: 'overlock_5_hilos', nombre: 'Overlock 5 hilos (Segurança)' },
  { id: 'interlock', nombre: 'Interlock' },
  { id: 'reta_industrial', nombre: 'Recta Industrial' },
  { id: 'reta_eletronica', nombre: 'Recta Electrónica / Direct Drive' },
  { id: 'galoneira_plana', nombre: 'Galoneira / Collareta Plana' },
  { id: 'galoneira_cobertura', nombre: 'Galoneira Cobertura / Cintura' },
  { id: 'elastiqueira', nombre: 'Elastiqueira (Cintura / Elástico)' },
  { id: 'caseadeira', nombre: 'Ojaladora (Caseadeira)' },
  { id: 'botoneira', nombre: 'Botonera (Botoneira)' },
  { id: 'travete', nombre: 'Presilladora (Travete)' },
  { id: 'ponto_corrente', nombre: 'Dos Agujas / Punto Cadena' },
  { id: 'corte_disco', nombre: 'Cortadora de Disco / Vertical' },
  { id: 'prensa_termica', nombre: 'Prensa Térmica / Sublimación' },
  { id: 'ploter_sublimacion', nombre: 'Impresora / Plotter Sublimación' },
  { id: 'bordadora_industrial', nombre: 'Bordadora Industrial' },
  { id: 'ferro_vapor', nombre: 'Plancha a Vapor / Caldera' },
];

/** Catálogo completo: máquinas de helpers.ts + complementarias, sin duplicados. */
export const MAQUINARIA: ItemCatalogo[] = (() => {
  const base: ItemCatalogo[] = Array.isArray(MAQUINAS)
    ? MAQUINAS.map(m => ({ id: String(m.id ?? m.nombre), nombre: String(m.nombre ?? m.id) }))
    : [];
  const vistos = new Set(base.flatMap(i => [i.id.toLowerCase(), i.nombre.toLowerCase()]));
  const extras = MAQUINAS_COMPLEMENTARIAS.filter(
    e => !vistos.has(e.id.toLowerCase()) && !vistos.has(e.nombre.toLowerCase()),
  );
  return [...base, ...extras];
})();

const NOMBRES_MAQUINA = new Map(MAQUINARIA.map(m => [m.id, m.nombre]));

/** Nombre legible. Si el valor no está en el catálogo es una máquina escrita a mano: se muestra tal cual. */
export const nombreMaquina = (id: string): string => NOMBRES_MAQUINA.get(id) ?? id;
export const esMaquinaDelCatalogo = (id: string): boolean => NOMBRES_MAQUINA.has(id);

/** Polos textiles de Brasil como sugerencia al escribir una ciudad (no es una lista cerrada). */
export const POLOS_TEXTILES: string[] = [
  'Americana - SP', 'Campinas - SP', 'Ibitinga - SP', 'Guarulhos - SP', 'Osasco - SP',
  'Santo André - SP', 'Fernandópolis - SP', 'Sorocaba - SP',
  'Belo Horizonte - MG', 'Divinópolis - MG', 'Monte Sião - MG', 'Juruaia - MG', 'Jacutinga - MG',
  'Rio de Janeiro - RJ', 'Nova Friburgo - RJ', 'Petrópolis - RJ',
  'Curitiba - PR', 'Maringá - PR', 'Cianorte - PR', 'Londrina - PR',
  'Blumenau - SC', 'Brusque - SC', 'Jaraguá do Sul - SC', 'Gaspar - SC', 'Pomerode - SC',
  'Porto Alegre - RS', 'Novo Hamburgo - RS',
  'Goiânia - GO', 'Jaraguá - GO', 'Brasília - DF',
  'Caruaru - PE', 'Toritama - PE', 'Santa Cruz do Capibaribe - PE',
  'Fortaleza - CE', 'Salvador - BA', 'Recife - PE', 'Manaus - AM',
].filter(p => !(ZONAS as readonly string[]).includes(p));

/** Zonas de São Paulo y polos textiles, compartidos por registro, perfiles y publicaciones. */
export const ZONAS_CATALOGO: string[] = [...new Set([...ZONAS, ...POLOS_TEXTILES])];

export const ESPECIALIDADES_POR_ROL: Record<string, string[]> = {
  oficina: ESPECIALIDADES_TALLER,
  tienda: ESPECIALIDADES_TALLER,
  funcionario: PUESTOS_Y_OFICIOS,
};

export const esZonaDelCatalogo = (z: string): boolean => ZONAS_CATALOGO.includes(z);

/** "hace 5 min", "hace 3 h", "hace 2 d". */
export function tiempoRelativo(iso: string): string {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}
