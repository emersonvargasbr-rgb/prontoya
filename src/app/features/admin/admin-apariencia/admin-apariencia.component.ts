import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../../core/services/supabase.service';
import { CatalogoService, FilaCosmetico, NIVEL_TIER, TIER_NIVEL, TierCosmetico, TipoCosmetico } from '../../../core/services/catalogo.service';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import {
  AVATAR_ILUSTRACIONES, AVATAR_MARCOS, COLORES_PORTADA, PATRONES_PORTADA, estiloPortada,
} from '../../../core/utils/gamificacion';
import { parsearFills, parsearPaths, validarAvatarSvg, validarPatronCss } from '../../../core/utils/svg-seguro';
import { IconComponent } from '../../../shared/components/icon.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

interface ItemAdmin {
  tipo: TipoCosmetico;
  id: string;
  nombre: string;
  tier: TierCosmetico;
  orden: number;
  activo: boolean;
  seguidores_min: number | null;
  pista: string;
  desde: string;   // datetime-local
  hasta: string;
  viewBox: string;
  paths: string;   // una línea = un path
  fills: string;   // opcional: una línea = #rrggbb o vacío
  cssBackground: string;
  backgroundSize: string;
  esDefecto: boolean;
  nuevo: boolean;
}

const ID_AVATAR = /^avatar-[a-z0-9]+(-[a-z0-9]+)*$/;
const ID_PATRON = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

const aLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const aIso = (local: string) => (local ? new Date(local).toISOString() : null);

/**
 * Admin de apariencia: avatares, colores de portada, patrones y marcos.
 * Se pueden CREAR avatares (paths SVG puros) y colores. Los patrones y marcos nuevos necesitan CSS,
 * así que aquí sólo se ajustan (nivel, orden, visibilidad, fechas), no se crean.
 */
@Component({
  selector: 'app-admin-apariencia',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, TabsComponent, ToastComponent],
  templateUrl: './admin-apariencia.component.html',
})
export class AdminAparienciaComponent implements OnInit {
  readonly ui = UI;
  readonly estiloPortada = estiloPortada;

  aviso = signal<Aviso | null>(null);
  guardando = signal(false);
  tipo = signal<TipoCosmetico>('icono');
  editando = signal<ItemAdmin | null>(null);
  pegado = '';
  errorSvg = signal<string | null>(null);

  readonly tiers: { id: TierCosmetico; txt: string }[] = [
    { id: 'basico', txt: 'Gratis / Básico' }, { id: 'pro', txt: 'Pro' }, { id: 'gold', txt: 'Gold' },
  ];

  tabs = computed<TabItem[]>(() => [
    { id: 'icono',  txt: 'Avatares', icono: 'avatar-pato', n: this.items('icono').length },
    { id: 'color',  txt: 'Colores',  icono: 'sliders',     n: this.items('color').length },
    { id: 'patron', txt: 'Patrones', icono: 'layers',      n: this.items('patron').length },
    { id: 'marco',  txt: 'Marcos',   icono: 'shield',      n: this.items('marco').length },
  ]);

  lista = computed(() => this.items(this.tipo()));
  puedeCrear = computed(() => this.tipo() === 'icono' || this.tipo() === 'color' || this.tipo() === 'patron');

  readonly presetsPatron = [
    { nombre: 'Puntos', css: 'radial-gradient(rgba(255,255,255,.22) 1.5px, transparent 1.5px)', size: '14px 14px' },
    { nombre: 'Rayas', css: 'repeating-linear-gradient(45deg, rgba(255,255,255,.12) 0 6px, transparent 6px 14px)', size: '' },
    { nombre: 'Cuadrícula', css: 'linear-gradient(rgba(255,255,255,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.10) 1px, transparent 1px)', size: '18px 18px' },
    { nombre: 'Brillo', css: 'linear-gradient(120deg, rgba(255,255,255,.28), transparent 45%, rgba(255,255,255,.15) 75%, transparent)', size: '' },
  ];

  constructor(private supabaseService: SupabaseService, readonly catalogo: CatalogoService) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    try {
      await this.catalogo.cargar(true, true);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cargar el catálogo de apariencia desde Supabase.'), 'error');
    }
  }

  // ------------------------------------------------------------------ lista
  private defaults(tipo: TipoCosmetico): { id: string; nombre: string; nivelMin: number; seguidoresMin?: number; pista?: string }[] {
    switch (tipo) {
      case 'icono':  return AVATAR_ILUSTRACIONES.map(x => ({ id: x.id, nombre: x.nombre, nivelMin: x.nivelMin, seguidoresMin: x.seguidoresMin, pista: x.pistaDidactica }));
      case 'color':  return COLORES_PORTADA.map(c => ({ id: c.hex, nombre: c.nombre, nivelMin: c.nivelMin }));
      case 'patron': return PATRONES_PORTADA.map(p => ({ id: p.id, nombre: p.nombre, nivelMin: p.nivelMin }));
      default:       return AVATAR_MARCOS.map(m => ({ id: m.id, nombre: m.nombre, nivelMin: m.nivelMin }));
    }
  }

  /** Valores por defecto del código mezclados con la tabla (la tabla manda). */
  items(tipo: TipoCosmetico): ItemAdmin[] {
    const filas = this.catalogo.filas().filter(f => f.tipo === tipo);
    const porId = new Map(filas.map(f => [f.id, f]));
    const out: ItemAdmin[] = [];
    this.defaults(tipo).forEach((d, i) => {
      const f = porId.get(d.id);
      out.push(f ? this.desdeFila(f, true) : {
        tipo, id: d.id, nombre: d.nombre, tier: NIVEL_TIER[d.nivelMin] ?? 'basico', orden: i + 1, activo: true,
        seguidores_min: d.seguidoresMin ?? null, pista: d.pista ?? '', desde: '', hasta: '',
        viewBox: '', paths: '', fills: '', cssBackground: '', backgroundSize: '',
        esDefecto: true, nuevo: false,
      });
      porId.delete(d.id);
    });
    [...porId.values()].forEach(f => out.push(this.desdeFila(f, false)));
    return out.sort((a, b) => a.orden - b.orden);
  }

  private desdeFila(f: FilaCosmetico, esDefecto: boolean): ItemAdmin {
    return {
      tipo: f.tipo, id: f.id, nombre: f.nombre ?? f.id, tier: f.tier, orden: f.orden ?? 0, activo: f.activo !== false,
      seguidores_min: f.seguidores_min, pista: f.pista ?? '',
      desde: aLocal(f.disponible_desde), hasta: aLocal(f.disponible_hasta),
      viewBox: f.payload?.viewBox ?? '',
      paths: (f.payload?.paths ?? []).join('\n'),
      fills: (f.payload?.fills ?? []).map(x => x ?? '').join('\n'),
      cssBackground: f.payload?.cssBackground ?? '',
      backgroundSize: f.payload?.backgroundSize ?? '',
      esDefecto, nuevo: false,
    };
  }

  // ----------------------------------------------------------------- editor
  nuevo() {
    const t = this.tipo();
    const orden = Math.max(0, ...this.lista().map(i => i.orden)) + 1;
    this.pegado = '';
    this.errorSvg.set(null);
    this.editando.set({
      tipo: t,
      id: t === 'color' ? '#' : t === 'icono' ? 'avatar-' : '',
      nombre: '',
      tier: 'pro',
      orden,
      activo: true,
      seguidores_min: null,
      pista: '',
      desde: '',
      hasta: '',
      viewBox: '0 0 100 100',
      paths: '',
      fills: '',
      cssBackground: t === 'patron' ? this.presetsPatron[0].css : '',
      backgroundSize: t === 'patron' ? this.presetsPatron[0].size : '',
      esDefecto: false,
      nuevo: true,
    });
  }

  editar(i: ItemAdmin) { this.pegado = ''; this.errorSvg.set(null); this.editando.set({ ...i }); }
  cerrar() { this.editando.set(null); }

  /** Del SVG completo sólo se toman el viewBox y los atributos d (y fill opcional) de los <path>: nunca el HTML. */
  extraerDePegado() {
    const f = this.editando();
    if (!f) return;
    const vb = /viewBox\s*=\s*["']([^"']+)["']/i.exec(this.pegado)?.[1]?.trim().replace(/[\s,]+/g, ' ');
    const pathTags = [...this.pegado.matchAll(/<path\b[^>]*>/gi)].map(m => m[0]);
    const ds: string[] = [];
    const fs: string[] = [];
    if (pathTags.length > 0) {
      for (const tag of pathTags) {
        const dMatch = /\sd\s*=\s*["']([^"']+)["']/i.exec(tag);
        if (!dMatch) continue;
        ds.push(dMatch[1].trim());
        const fillMatch = /\sfill\s*=\s*["'](#[0-9a-fA-F]{3,6})["']/i.exec(tag);
        fs.push(fillMatch ? fillMatch[1] : '');
      }
    } else {
      for (const m of this.pegado.matchAll(/\sd\s*=\s*["']([^"']+)["']/gi)) {
        ds.push(m[1].trim());
      }
    }
    if (!vb || ds.length === 0) { this.errorSvg.set('No encontré un viewBox y al menos un path con d="…".'); return; }
    f.viewBox = vb;
    f.paths = ds.join('\n');
    if (fs.some(Boolean)) f.fills = fs.join('\n');
    this.errorSvg.set(validarAvatarSvg(vb, ds));
    this.pegado = '';
  }

  alCambiarSvg() {
    const f = this.editando();
    if (!f) return;
    this.errorSvg.set(f.paths.trim() ? validarAvatarSvg(f.viewBox, parsearPaths(f.paths)) : null);
  }

  pathsDe(f: ItemAdmin): string[] { return parsearPaths(f.paths); }
  fillsDe(f: ItemAdmin): (string | null)[] { return parsearFills(f.fills, this.pathsDe(f).length); }

  aplicarPresetPatron(f: ItemAdmin, p: { css: string; size: string }) {
    f.cssBackground = p.css;
    f.backgroundSize = p.size;
  }

  previewPatron(f: ItemAdmin): Record<string, string> {
    if (f.cssBackground.trim()) {
      const out: Record<string, string> = { backgroundColor: '#134e4a', backgroundImage: f.cssBackground.trim() };
      if (f.backgroundSize.trim()) out['backgroundSize'] = f.backgroundSize.trim();
      return out;
    }
    return estiloPortada('#134e4a', f.id);
  }

  async guardar() {
    const f = this.editando();
    if (!f || this.guardando()) return;
    const id = f.id.trim();

    if (f.nuevo) {
      if (f.tipo === 'icono' && !ID_AVATAR.test(id)) return this.notificar('El código del avatar debe ser como "avatar-zorro" (minúsculas, números y guiones).', 'error');
      if (f.tipo === 'color' && !HEX.test(id)) return this.notificar('El color debe ser hexadecimal, por ejemplo #0d9488.', 'error');
      if (f.tipo === 'patron' && !ID_PATRON.test(id)) return this.notificar('El código del patrón debe usar minúsculas, números y guiones (ej: "malla-fina").', 'error');
      if (this.lista().some(i => i.id.toLowerCase() === id.toLowerCase())) return this.notificar('Ya existe un elemento con ese código.', 'error');
    }
    if (!f.nombre.trim()) return this.notificar('Ponle un nombre.', 'error');

    let payload: Record<string, unknown> | null = null;
    if (f.tipo === 'icono' && (f.nuevo || !f.esDefecto)) {
      const paths = parsearPaths(f.paths);
      const err = validarAvatarSvg(f.viewBox, paths);
      if (err) { this.errorSvg.set(err); return this.notificar(err, 'error'); }
      const fills = parsearFills(f.fills, paths.length);
      payload = fills.some(Boolean)
        ? { viewBox: f.viewBox.trim(), paths, fills }
        : { viewBox: f.viewBox.trim(), paths };
    } else if (f.tipo === 'patron' && (f.nuevo || !f.esDefecto || f.cssBackground.trim())) {
      const err = validarPatronCss(f.cssBackground);
      if (err) return this.notificar(err, 'error');
      payload = {
        cssBackground: f.cssBackground.trim(),
        ...(f.backgroundSize.trim() ? { backgroundSize: f.backgroundSize.trim() } : {}),
      };
    }
    if (f.desde && f.hasta && new Date(f.hasta) <= new Date(f.desde)) return this.notificar('La fecha de fin debe ser posterior a la de inicio.', 'error');

    this.guardando.set(true);
    try {
      const fila: any = {
        tipo: f.tipo, id: f.tipo === 'color' ? id.toLowerCase() : id, tier: f.tier,
        nombre: f.nombre.trim(), orden: Math.floor(Number(f.orden) || 0), activo: f.activo,
        seguidores_min: f.seguidores_min ? Math.max(0, Math.floor(Number(f.seguidores_min))) : null,
        pista: f.pista.trim() || null,
        disponible_desde: aIso(f.desde), disponible_hasta: aIso(f.hasta),
      };
      if (payload) fila.payload = payload;
      const { data, error } = await this.db
        .from('cosmeticos')
        .upsert(fila, { onConflict: 'tipo,id' })
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('No se pudo confirmar el guardado en cosmeticos.');
      await this.catalogo.cargar(true, true);
      this.notificar('Guardado. Ya se ve en la app.');
      this.cerrar();
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  /** Ocultar / mostrar sin abrir el editor. Quien ya lo tiene lo conserva; sólo deja de poder elegirse. */
  async alternar(i: ItemAdmin) {
    try {
      const enTabla = this.catalogo.filas().some(x => x.tipo === i.tipo && x.id === i.id);
      if (enTabla) {
        const { data, error } = await this.db
          .from('cosmeticos')
          .update({ activo: !i.activo })
          .eq('tipo', i.tipo)
          .eq('id', i.id)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('No se pudo confirmar el cambio de visibilidad.');
      } else {
        const fila: any = {
          tipo: i.tipo, id: i.id, tier: i.tier, nombre: i.nombre, orden: i.orden, activo: !i.activo,
          seguidores_min: i.seguidores_min, pista: i.pista || null,
          disponible_desde: aIso(i.desde), disponible_hasta: aIso(i.hasta),
        };
        const { data, error } = await this.db
          .from('cosmeticos')
          .upsert(fila, { onConflict: 'tipo,id' })
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('No se pudo confirmar el registro en cosmeticos.');
      }
      await this.catalogo.cargar(true, true);
      this.notificar(i.activo ? 'Archivado: ya no se puede elegir.' : 'Visible de nuevo.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cambiar.'), 'error');
    }
  }

  async eliminar(i: ItemAdmin) {
    if (i.esDefecto) return;
    if (!confirm(`Eliminar "${i.nombre}"? Quien lo tenga elegido volverá a ver el avatar o color por defecto. Para conservarlo, mejor archívalo.`)) return;
    try {
      const { data, error } = await this.db
        .from('cosmeticos')
        .delete()
        .eq('tipo', i.tipo)
        .eq('id', i.id)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('No se encontró el elemento o RLS impidió eliminarlo.');
      await this.catalogo.cargar(true, true);
      this.notificar('Eliminado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar.'), 'error');
    }
  }

  etiquetaTier(t: TierCosmetico) { return this.tiers.find(x => x.id === t)?.txt ?? t; }
  nivel(t: TierCosmetico) { return TIER_NIVEL[t]; }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }
}
