import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { CatalogoService } from '../../../core/services/catalogo.service';
import { ROL_ETIQUETA, ROL_PANEL, UI, mensajeAmigable } from '../../../core/utils/helpers';
import { ETIQUETAS_EVALUACION, Rol, calcularGamificacion } from '../../../core/utils/gamificacion';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { IconComponent } from '../../../shared/components/icon.component';

const TEXTOS_ESTRELLAS = ['', 'Muy malo', 'Malo', 'Regular', 'Bueno', 'Excelente'];

export interface CriterioEvaluacion {
  clave: 'puntualidad' | 'higiene' | 'calidad' | 'compromiso' | 'comunicacion';
  titulo: string;
  detalle: string;
}

const CRITERIOS_TRABAJO: CriterioEvaluacion[] = [
  { clave: 'puntualidad', titulo: 'Puntualidad', detalle: 'Entrega y llegada en los tiempos acordados' },
  { clave: 'higiene', titulo: 'Higiene y orden', detalle: 'Limpieza, cuidado de insumos y espacio de trabajo' },
  { clave: 'calidad', titulo: 'Calidad y acabado', detalle: 'Terminación de piezas, costura o material entregado' },
  { clave: 'compromiso', titulo: 'Compromiso y esfuerzo', detalle: 'Responsabilidad con el lote o acuerdo pactado' },
  { clave: 'comunicacion', titulo: 'Comunicación', detalle: 'Claridad en instrucciones, avances y pagos' },
];

@Component({
  selector: 'app-dejar-evaluacion',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, ToastComponent],
  templateUrl: './dejar-evaluacion.component.html',
})
export class DejarEvaluacionComponent implements OnInit {
  readonly ui = UI;
  readonly roles = ROL_ETIQUETA;
  readonly estrellasLista = [1, 2, 3, 4, 5];
  readonly criterios = CRITERIOS_TRABAJO;
  readonly minComentario = 10;
  readonly maxComentario = 400;
  readonly maxEtiquetas = 4;

  usuarioActualId = '';
  miRol = '';
  evaluadoId = '';

  cargando = signal(true);
  enviando = signal(false);
  aviso = signal<Aviso | null>(null);
  error = signal('');
  evaluado = signal<any>(null);

  /** Si ya calificaste antes, se edita esa misma reseña (una por pareja). */
  evaluacionId = signal<string | null>(null);

  estrellas = signal(5);
  hover = signal(0);
  notasCriterios = signal<Record<string, number>>({
    puntualidad: 5,
    higiene: 5,
    calidad: 5,
    compromiso: 5,
    comunicacion: 5,
  });
  etiquetas = signal<string[]>([]);
  comentario = '';

  textoEstrellas = computed(() => TEXTOS_ESTRELLAS[this.hover() || this.estrellas()]);
  etiquetasDisponibles = computed(() => ETIQUETAS_EVALUACION[(this.evaluado()?.rol ?? 'funcionario') as Rol] ?? []);
  g = computed(() => (this.evaluado() ? calcularGamificacion(this.evaluado(), this.catalogo.logros()) : null));
  editando = computed(() => !!this.evaluacionId());

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private supabaseService: SupabaseService,
    private catalogo: CatalogoService,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    this.evaluadoId = this.route.snapshot.paramMap.get('id') || '';
    const { data: { user } } = await this.db.auth.getUser();
    if (!user) { this.router.navigate(['/login']); return; }
    this.usuarioActualId = user.id;

    if (!this.evaluadoId) { this.error.set('Falta indicar a quién quieres calificar.'); this.cargando.set(false); return; }
    if (this.usuarioActualId === this.evaluadoId) { this.error.set('No puedes calificarte a ti mismo.'); this.cargando.set(false); return; }

    void this.catalogo.cargar();
    try {
      const [perfil, yo, permiso, previa] = await Promise.all([
        this.db.from('perfiles_publicos')
          .select('id, nombre_completo, rol, verificado, documento_verificado, zona_ubicacion, avatar_svg_id, avatar_icono, avatar_color, avatar_marco, promedio_estrellas, total_evaluaciones, operaciones_cerradas, operaciones_sin_defectos, piezas_totales, seguidores_count, conexiones_count, equipo_count, maquinas_maneja, created_at')
          .eq('id', this.evaluadoId).maybeSingle(),
        this.db.from('perfiles').select('rol').eq('id', user.id).maybeSingle(),
        this.db.rpc('puede_evaluar', {
          p_evaluador_id: this.usuarioActualId,
          p_evaluado_id: this.evaluadoId,
        }),
        this.db.from('evaluaciones').select('id, estrellas, comentario, etiquetas')
          .eq('evaluador_id', this.usuarioActualId).eq('evaluado_id', this.evaluadoId).maybeSingle(),
      ]);

      if (!perfil.data) { this.error.set('No se encontró el perfil que quieres calificar.'); return; }
      this.evaluado.set(perfil.data);
      this.miRol = yo.data?.rol ?? '';

      if (permiso.data !== true && !previa.data) {
        this.error.set('Sólo puedes calificar a personas con las que tuviste un trabajo, una postulación aceptada o un equipo en común.');
        return;
      }

      if (previa.data) {
        this.evaluacionId.set(previa.data.id);
        this.estrellas.set(previa.data.estrellas);
        this.comentario = previa.data.comentario ?? '';

        const prevTags: string[] = Array.isArray(previa.data.etiquetas) ? previa.data.etiquetas : [];
        const notasActuales = { ...this.notasCriterios() };
        const tagsLimpias: string[] = [];
        for (const tag of prevTags) {
          const m = String(tag).toLowerCase().match(/^(puntualidad|higiene|calidad|compromiso|comunicacion):([1-5])$/);
          if (m) {
            notasActuales[m[1]] = Number(m[2]);
          } else {
            tagsLimpias.push(tag);
          }
        }
        this.notasCriterios.set(notasActuales);
        this.etiquetas.set(tagsLimpias);
      }
    } catch (e) {
      console.error(e);
      this.error.set('No se pudo cargar la información. Intenta de nuevo.');
    } finally {
      this.cargando.set(false);
    }
  }

  elegirEstrellas(n: number) { this.estrellas.set(n); }

  setNotaCriterio(clave: string, nota: number) {
    this.notasCriterios.update(curr => ({ ...curr, [clave]: nota }));
  }

  /** Permite elegir con las flechas del teclado (accesibilidad). */
  teclado(ev: KeyboardEvent) {
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') { ev.preventDefault(); this.estrellas.update(n => Math.min(5, n + 1)); }
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') { ev.preventDefault(); this.estrellas.update(n => Math.max(1, n - 1)); }
  }

  toggleEtiqueta(e: string) {
    const lista = this.etiquetas();
    if (lista.includes(e)) { this.etiquetas.set(lista.filter(x => x !== e)); return; }
    if (lista.length >= this.maxEtiquetas) { this.notificar(`Puedes elegir hasta ${this.maxEtiquetas} etiquetas.`, 'error'); return; }
    this.etiquetas.set([...lista, e]);
  }

  get comentarioValido(): boolean {
    const n = this.comentario.trim().length;
    return n >= this.minComentario && n <= this.maxComentario;
  }

  async enviar() {
    if (!this.comentarioValido) {
      this.notificar(`Cuéntanos tu experiencia en al menos ${this.minComentario} caracteres.`, 'error');
      return;
    }
    this.enviando.set(true);
    try {
      const notas = this.notasCriterios();
      const etiquetasCriterios = Object.entries(notas).map(([clave, val]) => `${clave}:${val}`);
      const etiquetasFinales = [...this.etiquetas(), ...etiquetasCriterios];

      const datos = {
        estrellas: this.estrellas(),
        comentario: this.comentario.trim(),
        etiquetas: etiquetasFinales,
      };

      const { error } = this.evaluacionId()
        ? await this.db.from('evaluaciones').update(datos).eq('id', this.evaluacionId()!)
        : await this.db.from('evaluaciones').insert([{ evaluador_id: this.usuarioActualId, evaluado_id: this.evaluadoId, ...datos }]);

      if (error) {
        if (error.code === '23505') throw new Error('Ya calificaste a esta persona. Recarga para editar tu reseña.');
        throw error;
      }

      this.notificar(this.editando() ? 'Reseña actualizada.' : 'Reseña publicada. Gracias por ayudar a la comunidad.');
      setTimeout(() => this.volver(), 1100);
    } catch (e: any) {
      console.error(e);
      this.notificar(mensajeAmigable(e, 'No se pudo enviar. Intenta de nuevo.'), 'error');
    } finally {
      this.enviando.set(false);
    }
  }

  async eliminar() {
    const id = this.evaluacionId();
    if (!id || !confirm('Eliminar tu reseña?')) return;
    const { error } = await this.db.from('evaluaciones').delete().eq('id', id);
    if (error) return this.notificar(mensajeAmigable(error, 'No se pudo eliminar la reseña.'), 'error');
    this.notificar('Reseña eliminada.');
    setTimeout(() => this.volver(), 900);
  }

  volver() { this.router.navigate([ROL_PANEL[this.miRol] ?? '/feed']); }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}