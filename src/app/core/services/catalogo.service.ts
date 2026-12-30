import { Injectable, computed, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import {
  AVATAR_ILUSTRACIONES,
  AVATAR_MARCOS,
  COLORES_PORTADA,
  ItemCosmetico,
  LOGROS,
  LogroDef,
  PATRONES_DINAMICOS,
  PATRONES_PORTADA,
  cosmeticoDesbloqueado,
  logroDesdeFila,
} from '../utils/gamificacion';
import { PLANES, planVigente, rangoCosmeticos as calcularRango } from '../utils/planes';
import { DefinicionIcono, ICONOS_DINAMICOS } from '../../shared/components/icon.component';
import { validarAvatarSvg, validarPatronCss } from '../utils/svg-seguro';


export type TipoCosmetico = 'color' | 'patron' | 'icono' | 'marco';
export type TierCosmetico = 'basico' | 'pro' | 'gold';

export const TIER_NIVEL: Record<TierCosmetico, number> = { basico: 1, pro: 2, gold: 3 };
export const NIVEL_TIER: Record<number, TierCosmetico> = { 1: 'basico', 2: 'pro', 3: 'gold' };

export interface PayloadCosmetico {
  viewBox?: string;
  paths?: string[];
  fills?: (string | null)[];
  cssBackground?: string;
  backgroundSize?: string;
  backgroundPosition?: string;
  backgroundRepeat?: string;
}

export interface FilaCosmetico {
  tipo: TipoCosmetico;
  id: string;
  tier: TierCosmetico;
  nombre: string | null;
  activo: boolean;
  orden: number;
  payload: PayloadCosmetico | null;
  seguidores_min: number | null;
  pista: string | null;
  disponible_desde: string | null;
  disponible_hasta: string | null;
}

export interface ColorPortada { id: string; hex: string; nombre: string; nivelMin: number; }
export interface ItemSimple { id: string; nombre: string; nivelMin: number; }

/**
 * Catálogo de apariencia y medallas que administras desde la base de datos.
 * Regla: los valores por defecto del código se mezclan con la tabla; lo que la tabla marca como
 * inactivo (o fuera de su ventana de fechas) deja de ofrecerse, y lo nuevo aparece sin hacer deploy.
 * Quien ya tiene un cosmético archivado lo sigue viendo en su perfil (sólo deja de poder elegirse).
 */
@Injectable({ providedIn: 'root' })
export class CatalogoService {
  readonly filas = signal<FilaCosmetico[]>([]);
  readonly filasLogros = signal<any[]>([]);
  readonly cargado = signal(false);
  readonly errorCarga = signal<string | null>(null);
  private cargando: Promise<void> | null = null;

  constructor(private supabaseService: SupabaseService) {}

  private get db() { return this.supabaseService.supabase; }

  /**
   * Carga una vez (o fuerza refresco desde BD con `forzar = true`).
   * En pantallas públicas resiste fallos con valores locales; en Admin (`estricto = true`) lanza el error real.
   */
  async cargar(forzar = false, estricto = false): Promise<void> {
    if (this.cargado() && !forzar) return;
    if (this.cargando && !forzar) return this.cargando;
    if (this.cargando && forzar) {
      await this.cargando.catch(() => undefined);
    }

    let ejecucion: Promise<void> | null = null;
    ejecucion = (async () => {
      this.errorCarga.set(null);
      try {
        const [cos, log] = await Promise.all([
          this.db
            .from('cosmeticos')
            .select('id, tipo, tier, nombre, activo, orden, payload, seguidores_min, pista, disponible_desde, disponible_hasta')
            .order('orden', { ascending: true }),
          this.db.from('logros').select('*').order('orden', { ascending: true }),
        ]);
        if (cos.error) throw cos.error;
        if (log.error) throw log.error;

        const filasCos = (cos.data ?? []) as FilaCosmetico[];
        this.filas.set(filasCos);
        this.registrarIconos(filasCos);
        this.registrarPatrones(filasCos);
        this.filasLogros.set(log.data ?? []);
      } catch (e: any) {
        const msg = e?.message || 'No se pudo cargar el catálogo desde la base de datos.';
        this.errorCarga.set(msg);
        console.error('No se pudo cargar el catálogo; se usan los valores por defecto.', e);
        if (estricto) throw e;
      } finally {
        this.cargado.set(true);
        if (this.cargando === ejecucion) this.cargando = null;
      }
    })();

    this.cargando = ejecucion;
    return ejecucion;
  }

  /** Avatares guardados como paths: se registran para que <app-icon> / <app-avatar> los dibujen. */
  private registrarIconos(filas: FilaCosmetico[]) {
    const mapa: Record<string, DefinicionIcono> = {};
    for (const f of filas) {
      if (f.tipo !== 'icono' || !f.payload?.paths?.length) continue;
      const vb = f.payload.viewBox ?? '0 0 100 100';
      if (validarAvatarSvg(vb, f.payload.paths) !== null) continue;   // defensa: nunca pintar algo inválido
      const def: DefinicionIcono = { viewBox: vb, paths: f.payload.paths };
      if (Array.isArray(f.payload.fills) && f.payload.fills.some(Boolean)) {
        def.fills = f.payload.fills;
      }
      mapa[f.id] = def;
    }
    ICONOS_DINAMICOS.set(mapa);
  }

  /** Patrones dinámicos guardados en `cosmeticos.payload`: se registran para `estiloPortada()`. */
  private registrarPatrones(filas: FilaCosmetico[]) {
    PATRONES_DINAMICOS.clear();
    for (const f of filas) {
      if (f.tipo !== 'patron' || !f.payload?.cssBackground) continue;
      if (validarPatronCss(f.payload.cssBackground) !== null) continue;
      PATRONES_DINAMICOS.set(f.id.toLowerCase(), {
        backgroundImage: f.payload.cssBackground,
        backgroundSize: f.payload.backgroundSize || undefined,
        backgroundPosition: f.payload.backgroundPosition || undefined,
        backgroundRepeat: f.payload.backgroundRepeat || undefined,
      });
    }
  }

  // ---------------------------------------------------------- reglas de visibilidad
  private visible(f: FilaCosmetico): boolean {
    if (f.activo === false) return false;
    const ahora = Date.now();
    if (f.disponible_desde && new Date(f.disponible_desde).getTime() > ahora) return false;
    if (f.disponible_hasta && new Date(f.disponible_hasta).getTime() < ahora) return false;
    return true;
  }

  private mezclar<T extends { id: string }>(
    tipo: TipoCosmetico,
    base: T[],
    desdeFila: (f: FilaCosmetico) => T,
    aplicar: (b: T, f: FilaCosmetico) => T,
  ): T[] {
    const filas = this.filas().filter(f => f.tipo === tipo);
    // Si la tabla en BD ya tiene filas para este tipo, la BD es la fuente única de verdad
    if (filas.length > 0) {
      const mapaBase = new Map(base.map(b => [b.id.toLowerCase(), b]));
      return filas
        .filter(f => this.visible(f))
        .sort((a, b) => a.orden - b.orden)
        .map(f => {
          const b = mapaBase.get(f.id.toLowerCase());
          return b ? aplicar(b, f) : desdeFila(f);
        });
    }
    return base;
  }

  // ---------------------------------------------------------------- catálogos
  readonly colores = computed<ColorPortada[]>(() =>
    this.mezclar<ColorPortada>(
      'color',
      COLORES_PORTADA.map(c => ({ id: c.hex, ...c })),
      f => ({ id: f.id, hex: f.id, nombre: f.nombre ?? f.id, nivelMin: TIER_NIVEL[f.tier] ?? 1 }),
      (b, f) => ({ ...b, nombre: f.nombre ?? b.nombre, nivelMin: TIER_NIVEL[f.tier] ?? b.nivelMin }),
    )
  );

  readonly patrones = computed<ItemSimple[]>(() =>
    this.mezclar<ItemSimple>(
      'patron',
      PATRONES_PORTADA,
      f => ({ id: f.id, nombre: f.nombre ?? f.id, nivelMin: TIER_NIVEL[f.tier] ?? 1 }),
      (b, f) => ({ ...b, nombre: f.nombre ?? b.nombre, nivelMin: TIER_NIVEL[f.tier] ?? b.nivelMin }),
    )
  );

  readonly marcos = computed<ItemSimple[]>(() =>
    this.mezclar<ItemSimple>(
      'marco',
      AVATAR_MARCOS,
      f => ({ id: f.id, nombre: f.nombre ?? f.id, nivelMin: TIER_NIVEL[f.tier] ?? 1 }),
      (b, f) => ({ ...b, nombre: f.nombre ?? b.nombre, nivelMin: TIER_NIVEL[f.tier] ?? b.nivelMin }),
    )
  );

  /** Avatares ilustrados (integrados + los subidos desde el admin). */
  readonly ilustraciones = computed<ItemCosmetico[]>(() =>
    this.mezclar<ItemCosmetico>(
      'icono',
      AVATAR_ILUSTRACIONES,
      f => ({
        id: f.id,
        nombre: f.nombre ?? f.id,
        nivelMin: TIER_NIVEL[f.tier] ?? 1,
        seguidoresMin: f.seguidores_min ?? undefined,
        pistaDidactica: f.pista ?? undefined,
      }),
      (b, f) => ({
        ...b,
        nombre: f.nombre ?? b.nombre,
        nivelMin: TIER_NIVEL[f.tier] ?? b.nivelMin,
        seguidoresMin: f.seguidores_min ?? b.seguidoresMin,
        pistaDidactica: f.pista ?? b.pistaDidactica,
      }),
    )
  );

  /** Medallas vigentes: las de código mezcladas con la tabla `logros`. */
  readonly logros = computed<LogroDef[]>(() => {
    const filas = this.filasLogros();
    if (!filas.length) return LOGROS;
    const mapa = new Map(filas.map(f => [f.id, f]));
    const salida: LogroDef[] = [];
    for (const base of LOGROS) {
      const f = mapa.get(base.id);
      if (!f) { salida.push(base); continue; }
      if (f.activo === false) continue;
      const d = logroDesdeFila(f);
      salida.push(d ?? base);
    }
    const baseIds = new Set(LOGROS.map(l => l.id));
    filas
      .filter(f => !baseIds.has(f.id) && f.activo !== false)
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
      .forEach(f => { const d = logroDesdeFila(f); if (d) salida.push(d); });
    return salida;
  });

  /** Rango efectivo de cosméticos de un perfil (1 = gratis/vencido, 2 = pro, 3 = gold). */
  rangoDePerfil(p: { plan?: string | null; plan_vigente_hasta?: string | null } | null | undefined): number {
    const vigente = planVigente(p?.plan, p?.plan_vigente_hasta);
    if (!vigente) return 1;
    const planLocal = PLANES.find(x => x.id === vigente);
    if (planLocal) return calcularRango(planLocal.limites);
    return String(vigente).includes('gold') || String(vigente).includes('elite') ? 3 : 2;
  }

  /** Valida si un cosmético puede renderizarse para un perfil según plan vigente y seguidores. */
  esCosmeticoPermitido(
    tipo: TipoCosmetico,
    id: string | null | undefined,
    rango: number,
    seguidores = 0,
  ): boolean {
    if (!id) return true;
    const norm = id.toLowerCase();
    if (tipo === 'color') {
      const c = this.colores().find(x => x.hex.toLowerCase() === norm || x.id.toLowerCase() === norm);
      return c ? rango >= c.nivelMin : norm === '#134e4a';
    }
    if (tipo === 'patron') {
      const pat = this.patrones().find(x => x.id.toLowerCase() === norm);
      return pat ? rango >= pat.nivelMin : norm === 'liso';
    }
    if (tipo === 'marco') {
      const m = this.marcos().find(x => x.id.toLowerCase() === norm);
      return m ? rango >= m.nivelMin : norm === 'nivel';
    }
    const il = this.ilustraciones().find(x => x.id.toLowerCase() === norm);
    return il ? cosmeticoDesbloqueado(il, rango, seguidores) : true;
  }

  /** Color y patrón efectivos de portada: si el plan venció usa el fallback gratuito sin borrar los de BD. */
  portadaEfectiva(
    p: { color_portada?: string | null; patron_portada?: string | null; plan?: string | null; plan_vigente_hasta?: string | null; seguidores_count?: number | null } | null | undefined,
  ): { color: string; patron: string } {
    if (!p) return { color: '#134e4a', patron: 'liso' };
    const rango = this.rangoDePerfil(p);
    const seg = Number(p.seguidores_count) || 0;
    const color = p.color_portada && this.esCosmeticoPermitido('color', p.color_portada, rango, seg)
      ? p.color_portada
      : '#134e4a';
    const patron = p.patron_portada && this.esCosmeticoPermitido('patron', p.patron_portada, rango, seg)
      ? p.patron_portada
      : 'liso';
    return { color, patron };
  }
}
