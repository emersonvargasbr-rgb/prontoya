import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../../core/services/supabase.service';
import { PlanService } from '../../../core/services/plan.service';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import { Beneficio } from '../../../core/utils/planes';
import { IconComponent } from '../../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

type TipoLimite = 'num' | 'bool' | 'tier';

interface DefLimite {
  key: string;
  etq: string;
  ayuda: string;
  tipo: TipoLimite;
  /** Valor sugerido al activar el límite en un plan gratis (que no puede heredar). */
  porDefecto: number | boolean | string | null;
}

/** Lista cerrada de límites que el servidor sabe aplicar. Un límite nuevo requiere código; sus valores no. */
export const LIMITES_DEF: DefLimite[] = [
  { key: 'postulaciones_max',      etq: 'Postulaciones en espera', ayuda: 'Suma lotes, vacantes, propuestas y voladoras.', tipo: 'num', porDefecto: 3 },
  { key: 'voladoras_activas_max',  etq: 'Voladoras activas',       ayuda: 'Turnos de fin de semana publicados a la vez.',  tipo: 'num', porDefecto: 1 },
  { key: 'max_operarios',          etq: 'Operarios en el equipo',  ayuda: 'Funcionarios vinculados al taller o tienda.',   tipo: 'num', porDefecto: 1 },
  { key: 'max_companeros_corte',   etq: 'Compañeros por corte',    ayuda: 'Compañeros extra en un corte manual.',          tipo: 'num', porDefecto: 1 },
  { key: 'anuncios_activos_max',   etq: 'Anuncios activos',        ayuda: 'Publicaciones abiertas a la vez.',              tipo: 'num', porDefecto: 1 },
  { key: 'anuncios_vip_mes',       etq: 'Anuncios VIP por mes',    ayuda: 'Destacados disponibles cada mes.',              tipo: 'num', porDefecto: 0 },
  { key: 'ofertas_corte_max',      etq: 'Ofertas de corte',        ayuda: 'Ofertas de corte activas a la vez.',            tipo: 'num', porDefecto: 1 },
  { key: 'erp_completo',           etq: 'ERP completo',            ayuda: 'Control de cortes, piezas y liquidación.',      tipo: 'bool', porDefecto: false },
  { key: 'reportes',               etq: 'Reportes',                ayuda: 'Métricas y reportes.',                          tipo: 'bool', porDefecto: false },
  { key: 'registro_manual',        etq: 'Registro manual',         ayuda: 'Cortes y vales manuales.',                      tipo: 'bool', porDefecto: false },
  { key: 'cosmeticos',             etq: 'Colección de apariencia', ayuda: 'Hasta qué nivel de cosméticos desbloquea.',     tipo: 'tier', porDefecto: 'basico' },
];

interface EstadoLimite { modo: string; valor: number | null; }

interface FormPlan {
  nuevo: boolean;
  id: string;
  nombre: string;
  grupo: 'empresa' | 'operario';
  es_gratis: boolean;
  activo: boolean;
  popular: boolean;
  orden: number;
  mensual: number | null;
  trimestral: number | null;
  anual: number | null;
  resumen: string;
  beneficios: Beneficio[];
  apariencia: string;
}

const ID_VALIDO = /^[a-z][a-z0-9_]{1,30}$/;
const aCentavos = (usdt: number | null) => Math.round((Number(usdt) || 0) * 100);
const aUsdt = (c: any) => (Number(c) || 0) / 100;

/**
 * Admin de planes: precios (USDT), límites, beneficios y apariencia. Todo vive en la tabla `planes`.
 * La app lee estos datos (PlanService), el servidor aplica los límites (triggers) y cotiza con los mismos precios.
 */
@Component({
  selector: 'app-admin-planes',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ToastComponent],
  templateUrl: './admin-planes.component.html',
})
export class AdminPlanesComponent implements OnInit {
  readonly ui = UI;
  readonly limitesDef = LIMITES_DEF;

  cargando = signal(true);
  guardando = signal(false);
  aviso = signal<Aviso | null>(null);
  planes = signal<any[]>([]);
  suscriptores = signal<Record<string, number>>({});
  editando = signal<FormPlan | null>(null);
  lim: Record<string, EstadoLimite> = {};
  private limitesOriginales: Record<string, any> = {};

  grupos = computed(() => [
    { id: 'empresa',  txt: 'Tiendas y oficinas', planes: this.planes().filter(p => p.grupo === 'empresa') },
    { id: 'operario', txt: 'Funcionarios',       planes: this.planes().filter(p => p.grupo === 'operario') },
  ]);

  constructor(private supabaseService: SupabaseService, private planService: PlanService) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() { await this.cargar(); }

  async cargar() {
    this.cargando.set(true);
    try {
      const [pl, su] = await Promise.all([
        this.db.from('planes').select('*').order('grupo').order('orden', { ascending: true }),
        this.db.from('suscripciones').select('plan_id').in('estado', ['Activa', 'Pendiente']),
      ]);
      if (pl.error) throw pl.error;
      if (su.error) throw su.error;
      this.planes.set(pl.data ?? []);
      const cuenta: Record<string, number> = {};
      (su.data ?? []).forEach((s: any) => { cuenta[s.plan_id] = (cuenta[s.plan_id] ?? 0) + 1; });
      this.suscriptores.set(cuenta);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los planes.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  // ------------------------------------------------------------------ editor
  nuevoPlan(grupo: 'empresa' | 'operario') {
    const orden = Math.max(0, ...this.planes().filter(p => p.grupo === grupo).map(p => Number(p.orden) || 0)) + 1;
    this.abrir({
      nuevo: true, id: '', nombre: '', grupo, es_gratis: false, activo: true, popular: false, orden,
      mensual: null, trimestral: null, anual: null, resumen: '', beneficios: [], apariencia: '',
    }, {});
  }

  editar(p: any) {
    this.abrir({
      nuevo: false, id: p.id, nombre: p.nombre, grupo: p.grupo, es_gratis: !!p.es_gratis,
      activo: p.activo !== false, popular: !!p.popular, orden: Number(p.orden) || 0,
      mensual: aUsdt(p.mensual), trimestral: aUsdt(p.trimestral), anual: aUsdt(p.anual),
      resumen: p.resumen ?? '',
      beneficios: (Array.isArray(p.beneficios) ? p.beneficios : []).map((b: any) => ({ ...b })),
      apariencia: (p.apariencia ?? []).join('\n'),
    }, p.limites ?? {});
  }

  duplicar(p: any) {
    this.abrir({
      nuevo: true, id: `${p.id}_copia`, nombre: `${p.nombre} (copia)`, grupo: p.grupo, es_gratis: false,
      activo: false, popular: false, orden: (Number(p.orden) || 0) + 1,
      mensual: aUsdt(p.mensual), trimestral: aUsdt(p.trimestral), anual: aUsdt(p.anual),
      resumen: p.resumen ?? '',
      beneficios: (Array.isArray(p.beneficios) ? p.beneficios : []).map((b: any) => ({ ...b })),
      apariencia: (p.apariencia ?? []).join('\n'),
    }, p.limites ?? {});
    this.notificar('Copia lista: cámbiale el nombre y el código antes de guardar.');
  }

  private abrir(f: FormPlan, limites: Record<string, any>) {
    this.limitesOriginales = { ...limites };
    this.lim = {};
    for (const d of LIMITES_DEF) {
      const presente = Object.prototype.hasOwnProperty.call(limites, d.key);
      const v = limites[d.key];
      let est: EstadoLimite;
      if (!presente) {
        // Los planes gratuitos usan valores explícitos; los pagos heredan la cuota gratuita hasta configurarla.
        est = f.es_gratis || (f.nuevo && f.es_gratis)
          ? this.estadoExplicito(d, d.porDefecto)
          : { modo: 'heredar', valor: d.tipo === 'num' ? Number(d.porDefecto) || 0 : null };
      } else {
        est = this.estadoExplicito(d, v);
      }
      this.lim[d.key] = est;
    }
    this.editando.set(f);
  }

  private estadoExplicito(d: DefLimite, v: any): EstadoLimite {
    if (d.tipo === 'num') {
      return { modo: 'num', valor: Math.max(0, Number(v) || 0) };
    }
    if (d.tipo === 'bool') return { modo: v ? 'si' : 'no', valor: null };
    return { modo: ['basico', 'pro', 'gold'].includes(v) ? v : 'basico', valor: null };
  }

  cerrar() { this.editando.set(null); }

  opcionesModo(d: DefLimite, f: FormPlan): { id: string; txt: string }[] {
    const heredar = f.es_gratis ? [] : [{ id: 'heredar', txt: 'Igual que Gratis' }];
    if (d.tipo === 'num') return [...heredar, { id: 'num', txt: 'Número' }];
    if (d.tipo === 'bool') return [...heredar, { id: 'si', txt: 'Sí' }, { id: 'no', txt: 'No' }];
    return [...heredar, { id: 'basico', txt: 'Básico' }, { id: 'pro', txt: 'Pro' }, { id: 'gold', txt: 'Gold' }];
  }

  // ---------------------------------------------------------------- precios
  /** Aplica precios comerciales limpios desde el mensual: .99 o entero. */
  redondearCiclos(estilo: 'noventa_nueve' | 'entero') {
    const f = this.editando();
    const mensual = Number(f?.mensual) || 0;
    if (!f || mensual <= 0) return this.notificar('Primero escribe un precio mensual válido.', 'error');

    const limpiar = (base: number) => {
      if (estilo === 'noventa_nueve') {
        return base <= 0 ? 0 : Math.max(0.99, Math.floor(base) + 0.99);
      }
      return Math.max(0, Math.round(base));
    };

    f.trimestral = limpiar(mensual * 3);
    f.anual = limpiar(mensual * 12);
  }

  /** El admin escribe el descuento y el precio del ciclo se calcula a partir del mensual. */
  fijarDescuento(ciclo: 'trimestral' | 'anual', pct: number) {
    const f = this.editando();
    if (!f || !(Number(f.mensual) > 0)) return;
    const meses = ciclo === 'trimestral' ? 3 : 12;
    const p = Math.min(90, Math.max(0, Number(pct) || 0));
    f[ciclo] = Math.round(aCentavos(f.mensual) * meses * (1 - p / 100)) / 100;
  }

  /** Descuento real de un plan guardado (en centavos de USDT), para la lista. */
  descuentoGuardado(p: any, ciclo: 'trimestral' | 'anual'): number {
    const meses = ciclo === 'trimestral' ? 3 : 12;
    const base = Number(p.mensual) * meses, c = Number(p[ciclo]);
    if (!(base > 0) || !(c > 0) || c >= base) return 0;
    return Math.round(((base - c) / base) * 1000) / 10;
  }

  descuentoDe(f: FormPlan, ciclo: 'trimestral' | 'anual'): number {
    const meses = ciclo === 'trimestral' ? 3 : 12;
    const m = Number(f.mensual) || 0;
    const c = Number(f[ciclo]) || 0;
    if (m <= 0 || c <= 0) return 0;
    const base = m * meses;
    if (base <= 0 || c >= base) return 0;
    return Math.round(((base - c) / base) * 1000) / 10;
  }

  // ------------------------------------------------------------- beneficios
  /** Lo que dicen los límites del plan, en frases para la tarjeta de venta. */
  private generarBeneficios(limites: Record<string, any>): Beneficio[] {
    const n = (k: string, ilim: string, con: (x: number) => string): Beneficio | null => {
      if (!(k in limites)) return null;
      const v = limites[k];
      return { txt: v === null ? ilim : con(Number(v)), auto: true };
    };
    const si = (k: string, txt: string): Beneficio | null => (limites[k] === true ? { txt, auto: true } : null);
    const lista = [
      n('max_operarios', 'Operarios ilimitados en tu equipo', x => `Hasta ${x} operario${x === 1 ? '' : 's'} en tu equipo`),
      n('postulaciones_max', 'Postulaciones ilimitadas', x => `Hasta ${x} postulaciones en espera`),
      n('voladoras_activas_max', 'Voladoras ilimitadas', x => `Hasta ${x} voladora${x === 1 ? '' : 's'} activa${x === 1 ? '' : 's'}`),
      n('anuncios_activos_max', 'Anuncios activos ilimitados', x => `Hasta ${x} anuncios activos`),
      n('anuncios_vip_mes', 'Anuncios VIP ilimitados', x => `${x} anuncio${x === 1 ? '' : 's'} VIP al mes`),
      n('ofertas_corte_max', 'Ofertas de corte ilimitadas', x => `Hasta ${x} ofertas de corte activas`),
      n('max_companeros_corte', 'Compañeros ilimitados por corte manual', x => `Hasta ${x} compañero${x === 1 ? '' : 's'} extra por corte`),
      si('erp_completo', 'Control de cortes, piezas y liquidación'),
      si('reportes', 'Reportes y métricas'),
      si('registro_manual', 'Registro manual de cortes y vales'),
      limites['cosmeticos'] === 'pro' ? { txt: 'Colección de apariencia Pro', auto: true } : null,
      limites['cosmeticos'] === 'gold' ? { txt: 'Colección de apariencia Gold', auto: true } : null,
    ];
    return lista.filter((b): b is Beneficio => !!b);
  }

  generarDesdeLimites() {
    const f = this.editando();
    if (!f) return;
    const manuales = f.beneficios.filter(b => !b.auto);
    f.beneficios = [...this.generarBeneficios(this.construirLimites()), ...manuales];
  }

  agregarBeneficio() { this.editando()?.beneficios.push({ txt: '', proximamente: false }); }
  quitarBeneficio(i: number) { this.editando()?.beneficios.splice(i, 1); }
  moverBeneficio(i: number, d: -1 | 1) {
    const l = this.editando()?.beneficios;
    if (!l || i + d < 0 || i + d >= l.length) return;
    [l[i], l[i + d]] = [l[i + d], l[i]];
  }
  /** Editar el texto de una frase automática la vuelve manual (ya no se regenera). */
  tocarBeneficio(b: Beneficio) { b.auto = false; }

  // ----------------------------------------------------------------- guardar
  /** Convierte lo editado en `planes.limites`. Conserva claves que este editor no conoce. */
  private construirLimites(): Record<string, any> {
    const conocidas = new Set(LIMITES_DEF.map(d => d.key));
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(this.limitesOriginales)) if (!conocidas.has(k)) out[k] = v;
    for (const d of LIMITES_DEF) {
      const e = this.lim[d.key];
      if (!e || e.modo === 'heredar') continue;
      if (d.tipo === 'num') out[d.key] = Math.max(0, Math.floor(Number(e.valor) || 0));
      else if (d.tipo === 'bool') out[d.key] = e.modo === 'si';
      else out[d.key] = e.modo;
    }
    return out;
  }

  async guardar() {
    const f = this.editando();
    if (!f || this.guardando()) return;
    const id = f.id.trim().toLowerCase();
    if (f.nuevo && !ID_VALIDO.test(id)) return this.notificar('El código sólo admite minúsculas, números y guion bajo (ej: pro_plus).', 'error');
    if (f.nuevo && this.planes().some(p => p.id === id)) return this.notificar('Ya existe un plan con ese código.', 'error');
    if (!f.nombre.trim()) return this.notificar('Ponle un nombre al plan.', 'error');

    let mensual = aCentavos(f.mensual), trimestral = aCentavos(f.trimestral), anual = aCentavos(f.anual);
    if (f.es_gratis) { mensual = trimestral = anual = 0; }
    else {
      if (mensual <= 0) return this.notificar('El precio mensual en USDT debe ser mayor que 0.', 'error');
      // Un ciclo sin precio se cobra como la suma de los meses (0 % de descuento): nunca se inventa un descuento.
      if (trimestral <= 0) trimestral = mensual * 3;
      if (anual <= 0) anual = mensual * 12;
    }

    const beneficiosBase = f.beneficios
      .filter(b => !(b.auto && /descuento/i.test(b.txt)))
    const beneficios: Beneficio[] = [
      ...beneficiosBase.map(b => ({ txt: b.txt.trim(), ...(b.proximamente ? { proximamente: true } : {}), ...(b.auto ? { auto: true } : {}) })),
    ];
    const descuentoTrimestral = this.descuentoDe(f, 'trimestral');
    const descuentoAnual = this.descuentoDe(f, 'anual');
    if (descuentoTrimestral > 0) beneficios.unshift({ txt: `${descuentoTrimestral}% de descuento trimestral`, auto: true });
    if (descuentoAnual > 0) beneficios.unshift({ txt: `${descuentoAnual}% de descuento anual`, auto: true });
    const beneficiosFiltrados = beneficios
      .map(b => ({ txt: b.txt.trim(), ...(b.proximamente ? { proximamente: true } : {}), ...(b.auto ? { auto: true } : {}) }))
      .filter(b => b.txt);
    const apariencia = f.apariencia.split(/\r?\n/).map(x => x.trim()).filter(Boolean);

    this.guardando.set(true);
    try {
      const fila = {
        id, nombre: f.nombre.trim(), grupo: f.grupo, es_gratis: f.es_gratis,
        activo: f.activo, popular: f.es_gratis ? false : f.popular, orden: Math.floor(Number(f.orden) || 0),
        mensual, trimestral, anual,
        mensual_usdt: f.es_gratis ? 0 : Math.round(mensual) / 100,
        trimestral_usdt: f.es_gratis ? 0 : Math.round(trimestral) / 100,
        anual_usdt: f.es_gratis ? 0 : Math.round(anual) / 100,
        resumen: f.resumen.trim(), beneficios: beneficiosFiltrados, apariencia, limites: this.construirLimites(),
      };
      const { data: guardado, error } = await this.db
        .from('planes')
        .upsert(fila, { onConflict: 'id' })
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!guardado) throw new Error('No se pudo confirmar el guardado del plan en Supabase.');
      // un solo plan "popular" por grupo
      if (fila.popular) {
        const { error: popErr } = await this.db
          .from('planes')
          .update({ popular: false })
          .eq('grupo', f.grupo)
          .neq('id', id);
        if (popErr) throw popErr;
      }
      await Promise.all([this.cargar(), this.planService.cargarCatalogo()]);
      this.notificar(f.nuevo ? 'Plan creado.' : 'Plan actualizado. Ya se ve en la app.');
      this.cerrar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar el plan.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async alternarActivo(p: any) {
    if (p.es_gratis) return;
    const activar = p.activo === false;
    const n = this.suscriptores()[p.id] ?? 0;
    if (!activar && !confirm(`Archivar "${p.nombre}": deja de venderse, pero ${n ? n + ' suscripción(es) en curso siguen' : 'las suscripciones en curso siguen'} funcionando. ¿Continuar?`)) return;
    const { data, error } = await this.db.from('planes').update({ activo: activar }).eq('id', p.id).select('id').maybeSingle();
    if (error) return this.notificar(mensajeAmigable(error, 'No se pudo cambiar el estado.'), 'error');
    if (!data) return this.notificar('No se pudo confirmar el cambio del plan.', 'error');
    await Promise.all([this.cargar(), this.planService.cargarCatalogo()]);
    this.notificar(activar ? 'Plan activado.' : 'Plan archivado.');
  }

  async eliminar(p: any) {
    if (p.es_gratis) return;
    const n = this.suscriptores()[p.id] ?? 0;
    if (n > 0) return this.notificar(`No se puede eliminar: tiene ${n} suscripción(es) activa(s) o pendiente(s). Archívalo.`, 'error');
    if (!confirm(`Eliminar "${p.nombre}" definitivamente? Esta acción no se puede deshacer.`)) return;
    const { data, error } = await this.db.from('planes').delete().eq('id', p.id).select('id').maybeSingle();
    if (error) {
      const enUso = error.code === '23503';
      return this.notificar(enUso ? 'Hay historial que usa este plan: archívalo en vez de eliminarlo.' : mensajeAmigable(error, 'No se pudo eliminar.'), 'error');
    }
    if (!data) return this.notificar('No se pudo confirmar la eliminación del plan.', 'error');
    await Promise.all([this.cargar(), this.planService.cargarCatalogo()]);
    this.notificar('Plan eliminado.');
  }

  // ----------------------------------------------------------------- helpers
  usdt(c: any): string { return (Number(c || 0) / 100).toFixed(2); }

  resumenLimites(p: any): string[] {
    const l = p.limites ?? {};
    return LIMITES_DEF
      .filter(d => d.tipo === 'num' && d.key in l)
      .slice(0, 3)
      .map(d => `${d.etq}: ${l[d.key] === null ? '∞' : l[d.key]}`);
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }
}