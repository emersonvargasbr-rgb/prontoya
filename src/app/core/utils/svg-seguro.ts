/**
 * Validación de avatares SVG que se guardan en la base de datos.
 * Sólo se aceptan atributos `d` de <path> y un viewBox numérico: nunca HTML ni SVG completo,
 * por lo que un avatar nuevo no puede traer scripts ni imágenes externas.
 * (La base de datos repite esta validación en el trigger fn_validar_payload_cosmetico.)
 */
const RE_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE\s,.+-]+$/;
const RE_VIEWBOX = /^\d+(\.\d+)? \d+(\.\d+)? \d+(\.\d+)? \d+(\.\d+)?$/;

export const MAX_PATHS = 40;
export const MAX_LARGO_PATH = 6000;

export function pathSvgValido(d: string): boolean {
  return d.length > 0 && d.length <= MAX_LARGO_PATH && RE_PATH.test(d);
}

export function viewBoxValido(v: string): boolean {
  return RE_VIEWBOX.test((v ?? '').trim());
}

/** Una línea = un path. Ignora líneas vacías. */
export function parsearPaths(texto: string): string[] {
  return (texto ?? '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
}

/** Devuelve un mensaje de error o null si todo está bien. */
export function validarAvatarSvg(viewBox: string, paths: string[]): string | null {
  if (!viewBoxValido(viewBox)) return 'El viewBox debe tener 4 números, por ejemplo "0 0 100 100".';
  if (paths.length === 0) return 'Agrega al menos un path.';
  if (paths.length > MAX_PATHS) return `Máximo ${MAX_PATHS} paths por avatar.`;
  const i = paths.findIndex(p => !pathSvgValido(p));
  if (i >= 0) return `El path ${i + 1} contiene caracteres no permitidos o es demasiado largo. Pega sólo el valor del atributo d="…".`;
  return null;
}

const RE_HEX_CORTO_LARGO = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function parsearFills(texto: string, cantidadPaths: number): (string | null)[] {
  const lineas = (texto ?? '').split(/\r?\n/).map(l => l.trim());
  const out: (string | null)[] = [];
  for (let i = 0; i < cantidadPaths; i++) {
    const val = lineas[i] ?? '';
    out.push(val && RE_HEX_CORTO_LARGO.test(val) ? val : null);
  }
  return out;
}

export function validarPatronCss(cssBackground: string): string | null {
  const v = (cssBackground ?? '').trim();
  if (!v) return 'Ingresa un gradiente CSS válido para el patrón.';
  if (v.length > 1000) return 'El patrón CSS es demasiado largo (máximo 1000 caracteres).';
  if (/(url\s*\(|expression|javascript:|;|<|>)/i.test(v)) {
    return 'Por seguridad no se permiten URLs externas, punto y coma ni scripts.';
  }
  if (!/^(repeating-)?(linear|radial|conic)-gradient\(/i.test(v)) {
    return 'El patrón debe iniciar con linear-gradient, repeating-linear-gradient, radial-gradient o conic-gradient.';
  }
  return null;
}
