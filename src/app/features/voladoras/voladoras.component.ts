import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupabaseService } from '../../core/services/supabase.service';
import { PlanService } from '../../core/services/plan.service';
import { UI, mensajeAmigable, moneda } from '../../core/utils/helpers';
import { IconComponent } from '../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../shared/components/toast.component';

export interface VoladoraItem {
  id: string;
  creador_id: string;
  titulo: string;
  rubro: string;
  descripcion: string;
  dias_disponibles: string[];
  horario: string;
  pago_monto: number;
  modalidad_pago: string;
  pago_en_el_acto: boolean;
  incluye_transporte: boolean;
  tipo_lugar: string;
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  punto_referencia: string;
  estado: string;
  vence_en: string;
  created_at: string;
}

/** El número de la casa o local NO se descarga en el listado: es un dato privado. */
const COLUMNAS_PUBLICAS =
  'id, creador_id, titulo, rubro, descripcion, dias_disponibles, horario, pago_monto, modalidad_pago, ' +
  'pago_en_el_acto, incluye_transporte, tipo_lugar, cep, logradouro, bairro, cidade, uf, punto_referencia, ' +
  'estado, vence_en, created_at';

const ICONO_RUBRO: Record<string, string> = {
  'Acabados y limpieza': 'check',
  'Corte temporal': 'scissors',
  'Armado y empaque': 'bag',
  'Apoyo de costura': 'layers',
  'Mesero / mozo': 'users',
  'Carga y descarga': 'archive',
  'Cocina / apoyo': 'home',
  'Limpieza general': 'shield',
};

type FiltroDia = 'todos' | 'sabado_tarde' | 'domingo';

@Component({
  selector: 'app-voladoras',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, ToastComponent],
  templateUrl: './voladoras.component.html',
})
export class VoladorasComponent implements OnInit {
  readonly ui = UI;
  readonly moneda = moneda;

  voladoras = signal<VoladoraItem[]>([]);
  cargando = signal(true);
  mostrarFormulario = signal(false);
  guardando = signal(false);
  buscandoCep = signal(false);
  errorCep = signal('');
  aviso = signal<Aviso | null>(null);

  postulandoId = signal<string | null>(null);
  eliminandoId = signal<string | null>(null);
  idsPostulados = signal<Set<string>>(new Set());

  filtroDia = signal<FiltroDia>('todos');
  filtroRubro = signal('');

  sabadoTarde = true;
  domingoDia = true;
  usuarioId = '';

  readonly rubrosDisponibles = Object.keys(ICONO_RUBRO);

  voladora = this.nuevaVoladora();

  // --------------------------------------------------------------- reglas del plan
  /** Postulaciones en espera (todas: lotes, vacantes, propuestas y voladoras). */
  limitePostular = computed(() => this.plan.puedePostularse());
  limitePublicar = computed(() => this.plan.puedePublicarVoladora());
  medidorPostulaciones = computed(() => this.plan.medidores().find(m => m.id === 'postulaciones') ?? null);

  voladorasFiltradas = computed(() => {
    const dia = this.filtroDia();
    const rubro = this.filtroRubro();
    return this.voladoras().filter(v =>
      (dia === 'todos' || v.dias_disponibles?.includes(dia)) && (!rubro || v.rubro === rubro)
    );
  });

  constructor(
    private supabaseService: SupabaseService,
    readonly plan: PlanService,
  ) {}

  private get db() {
    return this.supabaseService.supabase;
  }

  async ngOnInit() {
    const { data: { session } } = await this.db.auth.getSession();
    this.usuarioId = session?.user?.id ?? '';

    await Promise.all([
      this.plan.cargar(),
      this.plan.cargarUso(this.usuarioId || undefined),
      this.cargarVoladoras(),
      this.cargarMisPostulaciones(),
    ]);
  }

  private nuevaVoladora() {
    return {
      titulo: '',
      rubro: 'Acabados y limpieza',
      descripcion: '',
      horario: 'Sáb 13h–19h / Dom 08h–17h',
      pago_monto: null as number | null,
      modalidad_pago: 'por_dia',
      pago_en_el_acto: true,
      incluye_transporte: false,
      tipo_lugar: 'local_comercial',
      cep: '',
      logradouro: '',
      bairro: '',
      cidade: 'São Paulo',
      uf: 'SP',
      numero: '',
      punto_referencia: '',
    };
  }

  // ------------------------------------------------------------------ carga
  async cargarVoladoras() {
    this.cargando.set(true);
    try {
      const { data, error } = await this.db
        .from('voladoras')
        .select(COLUMNAS_PUBLICAS)
        .eq('estado', 'Activo')
        .gt('vence_en', new Date().toISOString())
        .order('created_at', { ascending: false });
      if (error) throw error;
      this.voladoras.set((data ?? []) as unknown as VoladoraItem[]);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar las voladoras.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Marca las voladoras a las que ya me postulé (antes sólo se sabía de las de esta sesión). */
  private async cargarMisPostulaciones() {
    if (!this.usuarioId) return;
    const { data } = await this.db
      .from('voladora_postulaciones')
      .select('voladora_id')
      .eq('postulante_id', this.usuarioId);
    this.idsPostulados.set(new Set((data ?? []).map((r: any) => r.voladora_id)));
  }

  // ------------------------------------------------------------- presentación
  icono(rubro: string): string { return ICONO_RUBRO[rubro] ?? 'briefcase'; }

  diasParaVencer(v: VoladoraItem): number {
    return Math.max(0, Math.ceil((new Date(v.vence_en).getTime() - Date.now()) / 86_400_000));
  }

  textoVence(v: VoladoraItem): string {
    const d = this.diasParaVencer(v);
    return d <= 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Vence en ${d} días`;
  }

  etiquetaDia(d: string): string { return d === 'sabado_tarde' ? 'Sáb tarde' : 'Domingo'; }

  formatearCep(cep: string): string {
    const limpio = (cep || '').replace(/\D/g, '');
    return limpio.length === 8 ? `${limpio.slice(0, 5)}-${limpio.slice(5)}` : cep;
  }

  // ---------------------------------------------------------------------- CEP
  onCepInput(valor: string) {
    const limpio = (valor || '').replace(/\D/g, '').slice(0, 8);
    this.voladora.cep = limpio;
    if (limpio.length === 8) this.buscarPorCep(limpio);
    else this.errorCep.set('');
  }

  async buscarPorCep(cepRaw: string) {
    const cepLimpio = (cepRaw || '').replace(/\D/g, '');
    this.voladora.cep = cepLimpio;
    this.errorCep.set('');

    if (cepLimpio.length !== 8) {
      if (cepLimpio.length > 0) this.errorCep.set('El CEP tiene 8 dígitos');
      return;
    }

    this.buscandoCep.set(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpio}/json/`);
      const data = await res.json();
      if (data?.erro) {
        this.errorCep.set('CEP no encontrado');
        return;
      }
      this.voladora.logradouro = data.logradouro || '';
      this.voladora.bairro = data.bairro || '';
      this.voladora.cidade = data.localidade || 'São Paulo';
      this.voladora.uf = data.uf || 'SP';
    } catch {
      this.errorCep.set('No se pudo consultar el CEP');
    } finally {
      this.buscandoCep.set(false);
    }
  }

  // ------------------------------------------------------------------ acciones
  abrirFormulario() {
    this.mostrarFormulario.update(v => !v);
  }

  async crearVoladora() {
    if (!this.usuarioId) return this.notificar('Inicia sesión para publicar.', 'error');

    const limite = this.plan.puedePublicarVoladora();
    if (!limite.ok) return this.notificar(limite.motivo!, 'error');

    const dias: string[] = [];
    if (this.sabadoTarde) dias.push('sabado_tarde');
    if (this.domingoDia) dias.push('domingo');
    if (dias.length === 0) return this.notificar('Elige sábado tarde, domingo o ambos.', 'error');

    const cepLimpio = this.voladora.cep.replace(/\D/g, '');
    if (cepLimpio.length !== 8) return this.notificar('El CEP debe tener 8 dígitos.', 'error');

    if (this.voladora.titulo.trim().length < 6) return this.notificar('Escribe un título claro (mínimo 6 caracteres).', 'error');
    if (!this.voladora.pago_monto || Number(this.voladora.pago_monto) <= 0) return this.notificar('Indica cuánto pagas (en R$).', 'error');

    this.guardando.set(true);
    try {
      const v = this.voladora;
      const { error } = await this.db.from('voladoras').insert([{
        creador_id: this.usuarioId,
        titulo: v.titulo.trim(),
        rubro: v.rubro,
        descripcion: v.descripcion.trim(),
        dias_disponibles: dias,
        horario: v.horario.trim(),
        pago_monto: Number(v.pago_monto),
        modalidad_pago: v.modalidad_pago,
        pago_en_el_acto: v.pago_en_el_acto,
        incluye_transporte: v.incluye_transporte,
        tipo_lugar: v.tipo_lugar,
        cep: cepLimpio,
        logradouro: v.logradouro.trim(),
        bairro: v.bairro.trim(),
        cidade: v.cidade.trim() || 'São Paulo',
        uf: v.uf.trim() || 'SP',
        numero: v.numero.trim(),
        punto_referencia: v.punto_referencia.trim(),
        estado: 'Activo',
      }]);
      if (error) throw error;

      this.notificar('Voladora publicada. Dura 5 días.');
      this.mostrarFormulario.set(false);
      this.voladora = this.nuevaVoladora();
      this.sabadoTarde = true;
      this.domingoDia = true;
      this.errorCep.set('');
      await Promise.all([this.cargarVoladoras(), this.plan.cargarUso(this.usuarioId)]);
    } catch (e: any) {
      // El servidor también aplica el límite del plan y responde con un mensaje claro.
      this.notificar(mensajeAmigable(e, 'No se pudo publicar la voladora.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminarVoladora(item: VoladoraItem) {
    if (!this.usuarioId || item.creador_id !== this.usuarioId) return;
    if (!confirm(`¿Eliminar "${item.titulo}"?`)) return;

    this.eliminandoId.set(item.id);
    try {
      const { error } = await this.db.from('voladoras').delete().eq('id', item.id).eq('creador_id', this.usuarioId);
      if (error) throw error;
      this.voladoras.update(l => l.filter(v => v.id !== item.id));
      this.notificar('Voladora eliminada.');
      await this.plan.cargarUso(this.usuarioId);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar la voladora.'), 'error');
    } finally {
      this.eliminandoId.set(null);
    }
  }

  async postularVoladora(item: VoladoraItem) {
    if (!this.usuarioId || item.creador_id === this.usuarioId) return;
    if (this.idsPostulados().has(item.id)) return;

    await this.plan.cargarUso(this.usuarioId);
    const limite = this.plan.puedePostularse();
    if (!limite.ok) return this.notificar(limite.motivo!, 'error');

    this.postulandoId.set(item.id);
    try {
      const { error } = await this.db.from('voladora_postulaciones').insert([{
        voladora_id: item.id,
        postulante_id: this.usuarioId,
        estado: 'Pendiente',
      }]);
      if (error) throw error;

      this.idsPostulados.update(prev => new Set(prev).add(item.id));
      await this.plan.cargarUso(this.usuarioId);

      // Gancho de cupo: avisa cuando queda poco, justo después de la acción.
      const m = this.medidorPostulaciones();
      if (m && m.nivel === 'agotado' && m.tope !== null && m.tope > 0) {
        this.notificar('Postulación enviada. Era tu último cupo: mejora tu plan para seguir postulando.');
      } else if (m && m.nivel === 'aviso') {
        this.notificar(`Postulación enviada. ${m.mensaje}.`);
      } else {
        this.notificar('Postulación enviada.');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo enviar la postulación.'), 'error');
    } finally {
      this.postulandoId.set(null);
    }
  }

  compartirTurnoWhatsApp(item: VoladoraItem) {
    const dias = item.dias_disponibles.map(d => this.etiquetaDia(d)).join(' y ');
    const texto = [
      `Voladora: ${item.titulo} (${item.rubro})`,
      `Días: ${dias}${item.horario ? ' · ' + item.horario : ''}`,
      `Pago: ${moneda(item.pago_monto)}${item.pago_en_el_acto ? ' en el acto' : ''}`,
      `Zona: ${item.bairro || item.cidade} · CEP ${this.formatearCep(item.cep)}`,
      item.punto_referencia ? `Ref: ${item.punto_referencia}` : '',
    ].filter(Boolean).join('\n');

    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4200);
  }
}