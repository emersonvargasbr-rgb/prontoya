import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { SesionService } from '../../../core/services/sesion.service';
import { PlanService } from '../../../core/services/plan.service';
import { planVigente } from '../../../core/utils/planes';
import { UI, mensajeAmigable } from '../../../core/utils/helpers';
import { IconComponent } from '../../../shared/components/icon.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';

export type EstadoTrabajo = 'en_proceso' | 'acabado';
export type EstadoPago = 'en_espera_de_pago' | 'parcial' | 'pagado';
export type FiltroEstado = 'todos' | EstadoTrabajo | EstadoPago;

export interface PersonaVinculada {
  id: string;
  nombre_completo: string;
  codigo_invitacion: string | null;
  rol?: string | null;
  origen: 'equipo' | 'codigo' | 'seguido';
}

export interface RamaOperacion {
  id: string;
  corte_id: string;
  usuario_id: string;
  asignado_a_id?: string | null;
  asignado_nombre?: string | null;
  asignado_codigo?: string | null;
  maquina: string;
  operacion: string;
  cantidad_piezas: number;
  piezas_defecto: number;
  pago_por_pieza: number;
  completada: boolean;
  completada_en: string | null;
  notas?: string | null;
}

export interface DivisionCompaneroBrl {
  id: string;
  corte_id: string;
  creador_id: string;
  participante_id: string | null;
  participante_nombre?: string | null;
  participante_codigo?: string | null;
  es_titular: boolean;
  piezas_asignadas: number;
  monto_brl: number;
  estado_pago: EstadoPago;
  estado_trabajo: EstadoTrabajo;
  estado_aceptacion?: 'pendiente' | 'aceptado';
  permiso_cambio_solicitado?: boolean;
}

export interface CorteManual {
  id: string;
  usuario_id: string;
  moneda?: 'BRL' | 'USDT' | 'USDC';
  descripcion: string;
  taller_nombre: string | null;
  cantidad_piezas: number;
  monto_total: number;
  fecha: string;
  fecha_ingreso: string;
  estado_trabajo: EstadoTrabajo;
  estado_pago: EstadoPago;
  pagado_en: string | null;
  operaciones: RamaOperacion[];
  divisiones: DivisionCompaneroBrl[];
}

interface PresetOperacion {
  etiqueta: string;
  maquina: string;
  operacion: string;
}

@Component({
  selector: 'app-cortes-manuales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, IconComponent, ToastComponent],
 templateUrl: './mis-ingresos.component.html',
})
export class CortesManualesComponent implements OnInit {
  readonly ui = UI;

  @Input() oficinaId: string | null = null;
  @Output() totalCambio = new EventEmitter<number>();

  @ViewChild('carruselCortes') carruselRef?: ElementRef<HTMLDivElement>;

  private supabaseService = inject(SupabaseService);
  private sesion = inject(SesionService);
  private planService = inject(PlanService);

  private get db() {
    return this.supabaseService.supabase;
  }

  private uidCargado = '';

  cargando = signal(true);
  guardando = signal(false);
  buscandoCodigo = signal(false);
  repartoAbierto = signal(true);
  aviso = signal<Aviso | null>(null);

  cortes = signal<CorteManual[]>([]);
  equipoConectado = signal<PersonaVinculada[]>([]);
  seguidos = signal<PersonaVinculada[]>([]);

  corteSeleccionadoId = signal<string | null>(null);
  mesSeleccionado = signal<string>('todos');
  filtroEstado = signal<FiltroEstado>('todos');
  mostrarFormNuevoCorte = signal(false);
  editandoCorteId = signal<string | null>(null);

  codigoBusqueda = '';
  borradorCorte = {
    descripcion: '',
    taller_nombre: '',
    cantidad_piezas: 1,
  };

  nuevoCorte = {
    descripcion: '',
    taller_nombre: '',
    fecha_ingreso: new Date().toISOString().slice(0, 10),
    cantidad_piezas: 50,
  };

  readonly filtrosEstado: { id: FiltroEstado; etiqueta: string }[] = [
    { id: 'todos', etiqueta: 'Todos' },
    { id: 'en_proceso', etiqueta: 'En proceso' },
    { id: 'acabado', etiqueta: 'Acabados' },
    { id: 'en_espera_de_pago', etiqueta: 'Espera pago' },
    { id: 'pagado', etiqueta: 'Pagados' },
  ];

  readonly presetsOperacion: PresetOperacion[] = [
    { etiqueta: 'Overlock · Mangas/cuerpo', maquina: 'Overlock', operacion: 'Mangas y cuerpo' },
    { etiqueta: 'Galonera · Cuello', maquina: 'Galonera', operacion: 'Unir cuello' },
    { etiqueta: 'Galonera · Ruedo', maquina: 'Galonera', operacion: 'Ruedo / bainha' },
    { etiqueta: 'Recta · Pespunte', maquina: 'Recta', operacion: 'Pespunte' },
  ];

  bloqueadoPorPlan = computed(() => {
    const perfil = this.sesion.usuario();
    if (!perfil) return true;
    const vigente = planVigente(perfil.plan, perfil.plan_vigente_hasta);
    return !vigente || vigente === 'basico';
  });

  topeCompanerosTexto = computed(() => this.planService.tope(this.planService.maxCompanerosCorte()));

  mesesDisponibles = computed(() => {
    const mapa = new Map<string, { clave: string; etiqueta: string; cantidad: number }>();
    for (const c of this.cortes()) {
      const clave = (c.fecha_ingreso || c.fecha || '').slice(0, 7);
      if (!clave) continue;
      const actual = mapa.get(clave);
      if (actual) {
        actual.cantidad += 1;
      } else {
        const [anio, mes] = clave.split('-');
        const fechaObj = new Date(Number(anio), Number(mes) - 1, 1);
        const etiqueta = fechaObj.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
        mapa.set(clave, { clave, etiqueta, cantidad: 1 });
      }
    }
    return Array.from(mapa.values()).sort((a, b) => b.clave.localeCompare(a.clave));
  });

  cortesFiltrados = computed(() => {
    const mes = this.mesSeleccionado();
    const estado = this.filtroEstado();

    return this.cortes().filter(c => {
      const claveMes = (c.fecha_ingreso || c.fecha || '').slice(0, 7);
      if (mes !== 'todos' && claveMes !== mes) return false;

      if (estado === 'en_proceso' || estado === 'acabado') {
        return c.estado_trabajo === estado;
      }
      if (estado === 'en_espera_de_pago' || estado === 'parcial' || estado === 'pagado') {
        return c.estado_pago === estado;
      }
      return true;
    });
  });

  corteSeleccionado = computed(() => {
    const lista = this.cortesFiltrados();
    if (!lista.length) return null;
    const id = this.corteSeleccionadoId();
    return lista.find(c => c.id === id) ?? lista[0];
  });

  resumenPeriodo = computed(() => {
    let montoAcabado = 0;
    let montoEnProceso = 0;
    let porCobrar = 0;
    let pagado = 0;

    for (const c of this.cortesFiltrados()) {
      const prog = this.progresoCorte(c);
      const total = this.totalCorte(c);
      montoAcabado += prog.montoHecho;
      montoEnProceso += prog.montoPendiente;

      if (c.estado_pago === 'pagado') {
        pagado += total;
      } else {
        porCobrar += total;
      }
    }

    return { montoAcabado, montoEnProceso, porCobrar, pagado };
  });

  constructor() {
    effect(() => {
      const uid = this.oficinaId || this.sesion.usuario()?.id || '';
      if (uid && uid !== this.uidCargado) {
        this.uidCargado = uid;
        void this.cargarDatos(uid);
      }
    });
  }

  async ngOnInit() {
    await this.planService.cargar();
    if (!this.uidCargado) {
      await this.cargarDatos();
    }
  }

  private async resolverUsuarioId(forzado?: string): Promise<string | null> {
    if (forzado) return forzado;
    if (this.oficinaId) return this.oficinaId;
    const desdeSesion = this.sesion.usuario()?.id;
    if (desdeSesion) return desdeSesion;
    const { data: { user } } = await this.db.auth.getUser();
    return user?.id ?? null;
  }

  private emitirTotalGlobal(lista: CorteManual[] = this.cortes()) {
    const suma = lista.reduce((acc, c) => acc + this.totalCorte(c), 0);
    this.totalCambio.emit(Number(suma.toFixed(2)));
  }

  companerosDeCorte(corte: CorteManual): DivisionCompaneroBrl[] {
    return (corte.divisiones ?? []).filter(d => !d.es_titular);
  }

  /** Funcionarios conectados en `empleados` que aún no están en `corte.divisiones`. */
  equipoNoEnCorte(corte: CorteManual): PersonaVinculada[] {
    const idsEnCorte = new Set((corte.divisiones ?? []).map(d => d.participante_id).filter(Boolean));
    return this.equipoConectado().filter(p => !idsEnCorte.has(p.id));
  }

  /** Sugeridos al final: personas seguidas en `seguidores` que no están ya en equipo ni en el corte. */
  seguidosSugeridos(corte: CorteManual): PersonaVinculada[] {
    const idsEnCorte = new Set((corte.divisiones ?? []).map(d => d.participante_id).filter(Boolean));
    const idsEquipo = new Set(this.equipoConectado().map(p => p.id));
    return this.seguidos().filter(p => !idsEnCorte.has(p.id) && !idsEquipo.has(p.id));
  }

  /** Personas disponibles para asignar en una rama: compañeros en el corte + equipo conectado + seguidos sugeridos. */
  opcionesAsignacionRama(corte: CorteManual): PersonaVinculada[] {
    const mapa = new Map<string, PersonaVinculada>();

    for (const div of this.companerosDeCorte(corte)) {
      if (div.participante_id) {
        mapa.set(div.participante_id, {
          id: div.participante_id,
          nombre_completo: div.participante_nombre || div.participante_codigo || 'Compañero',
          codigo_invitacion: div.participante_codigo ?? null,
          origen: 'codigo',
        });
      }
    }

    for (const eq of this.equipoConectado()) {
      if (!mapa.has(eq.id)) mapa.set(eq.id, eq);
    }

    for (const seg of this.seguidos()) {
      if (!mapa.has(seg.id)) mapa.set(seg.id, seg);
    }

    return Array.from(mapa.values());
  }

  tieneCompanerosConPermisoRequerido(corte: CorteManual): boolean {
    const comps = this.companerosDeCorte(corte);
    return comps.some(
      c => c.estado_aceptacion === 'aceptado' || !!c.participante_id || !c.es_titular
    ) && comps.length > 0;
  }

  totalDivididoBrl(corte: CorteManual): number {
    return (corte.divisiones ?? []).reduce((acc, d) => acc + Number(d.monto_brl || 0), 0);
  }

  restanteDividirBrl(corte: CorteManual): number {
    return Math.max(0, Number((this.totalCorte(corte) - this.totalDivididoBrl(corte)).toFixed(2)));
  }

  async cargarDatos(uidForzado?: string) {
    this.cargando.set(true);
    try {
      const uid = await this.resolverUsuarioId(uidForzado);
      if (!uid) {
        this.cargando.set(false);
        return;
      }
      this.uidCargado = uid;

      const [cortesRes, opsRes, divRes, empRes, segRes] = await Promise.all([
        this.db
          .from('cortes_manuales')
          .select('*')
          .eq('usuario_id', uid)
          .order('fecha_ingreso', { ascending: false }),
        this.db
          .from('cortes_manuales_operaciones')
          .select('*')
          .eq('usuario_id', uid)
          .order('created_at', { ascending: true }),
        this.db
          .from('cortes_manuales_divisiones')
          .select('*')
          .eq('creador_id', uid)
          .order('created_at', { ascending: true }),
        this.db
          .from('empleados')
          .select('funcionario_id, estado')
          .eq('empleador_id', uid)
          .eq('estado', 'Activo'),
        this.db
          .from('seguidores')
          .select('seguido_id')
          .eq('seguidor_id', uid),
      ]);

      if (cortesRes.error) throw cortesRes.error;
      if (opsRes.error) throw opsRes.error;

      const idsEquipo = Array.from(
        new Set(((empRes.data ?? []) as any[]).map(e => e.funcionario_id).filter(Boolean))
      );
      const idsSeguidos = Array.from(
        new Set(((segRes.data ?? []) as any[]).map(s => s.seguido_id).filter(Boolean))
      );
      const idsParticipantesDiv = Array.from(
        new Set(((divRes.data ?? []) as any[]).map(d => d.participante_id).filter(Boolean))
      );
      const idsAsignadosOps = Array.from(
        new Set(((opsRes.data ?? []) as any[]).map(o => o.asignado_a_id).filter(Boolean))
      );

      const todosIdsPerfiles = Array.from(
        new Set([...idsEquipo, ...idsSeguidos, ...idsParticipantesDiv, ...idsAsignadosOps])
      );

      const perfilesMap = new Map<string, { nombre_completo: string; codigo_invitacion: string | null; rol?: string | null }>();
      if (todosIdsPerfiles.length > 0) {
        const { data: profs } = await this.db
          .from('perfiles')
          .select('id, nombre_completo, codigo_invitacion, rol')
          .in('id', todosIdsPerfiles);

        for (const p of (profs ?? []) as any[]) {
          perfilesMap.set(p.id, {
            nombre_completo: p.nombre_completo,
            codigo_invitacion: p.codigo_invitacion ?? null,
            rol: p.rol ?? null,
          });
        }
      }

      this.equipoConectado.set(
        idsEquipo.map(id => {
          const p = perfilesMap.get(id);
          return {
            id,
            nombre_completo: p?.nombre_completo || 'Funcionario',
            codigo_invitacion: p?.codigo_invitacion ?? null,
            rol: p?.rol ?? 'funcionario',
            origen: 'equipo' as const,
          };
        })
      );

      this.seguidos.set(
        idsSeguidos.map(id => {
          const p = perfilesMap.get(id);
          return {
            id,
            nombre_completo: p?.nombre_completo || 'Usuario seguido',
            codigo_invitacion: p?.codigo_invitacion ?? null,
            rol: p?.rol ?? null,
            origen: 'seguido' as const,
          };
        })
      );

      const opsPorCorte = new Map<string, RamaOperacion[]>();
      for (const rawOp of (opsRes.data ?? []) as any[]) {
        const asigProf = rawOp.asignado_a_id ? perfilesMap.get(rawOp.asignado_a_id) : undefined;
        const op: RamaOperacion = {
          ...rawOp,
          asignado_a_id: rawOp.asignado_a_id ?? null,
          asignado_nombre: asigProf?.nombre_completo ?? null,
          asignado_codigo: asigProf?.codigo_invitacion ?? null,
        };
        const arr = opsPorCorte.get(op.corte_id) ?? [];
        arr.push(op);
        opsPorCorte.set(op.corte_id, arr);
      }

      const divPorCorte = new Map<string, DivisionCompaneroBrl[]>();
      if (!divRes.error) {
        for (const d of (divRes.data ?? []) as DivisionCompaneroBrl[]) {
          const prof = d.participante_id ? perfilesMap.get(d.participante_id) : undefined;
          const arr = divPorCorte.get(d.corte_id) ?? [];
          arr.push({
            ...d,
            participante_nombre: d.participante_nombre || prof?.nombre_completo || null,
            participante_codigo: d.participante_codigo || prof?.codigo_invitacion || null,
          });
          divPorCorte.set(d.corte_id, arr);
        }
      }

      const combinados: CorteManual[] = ((cortesRes.data ?? []) as any[]).map(row => ({
        id: row.id,
        usuario_id: row.usuario_id,
        moneda: row.moneda ?? 'BRL',
        descripcion: row.descripcion,
        taller_nombre: row.taller_nombre ?? null,
        cantidad_piezas: Number(row.cantidad_piezas ?? 0),
        monto_total: Number(row.monto_total ?? 0),
        fecha: row.fecha ?? (row.fecha_ingreso || new Date().toISOString().slice(0, 10)),
        fecha_ingreso: row.fecha_ingreso ?? row.fecha ?? new Date().toISOString().slice(0, 10),
        estado_trabajo: (row.estado_trabajo as EstadoTrabajo) || 'en_proceso',
        estado_pago: (row.estado_pago as EstadoPago) || 'en_espera_de_pago',
        pagado_en: row.pagado_en ?? null,
        operaciones: opsPorCorte.get(row.id) ?? [],
        divisiones: divPorCorte.get(row.id) ?? [],
      }));

      this.cortes.set(combinados);
      this.emitirTotalGlobal(combinados);

      if (combinados.length && !this.corteSeleccionadoId()) {
        this.corteSeleccionadoId.set(combinados[0].id);
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar los cortes manuales.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  seleccionarCorte(id: string) {
    this.corteSeleccionadoId.set(id);
    this.editandoCorteId.set(null);
  }

  desplazarCarrusel(direccion: -1 | 1) {
    const el = this.carruselRef?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direccion * 260, behavior: 'smooth' });
  }

  abrirNuevoCorte() {
    if (this.bloqueadoPorPlan()) return;
    this.mostrarFormNuevoCorte.set(true);
  }

  intentarEditarCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    if (this.tieneCompanerosConPermisoRequerido(corte)) {
      this.notificar('Este corte ya tiene compañeros asignados. Pide permiso antes de editarlo.', 'error');
      return;
    }
    this.editandoCorteId.set(corte.id);
    this.borradorCorte = {
      descripcion: corte.descripcion,
      taller_nombre: corte.taller_nombre ?? '',
      cantidad_piezas: corte.cantidad_piezas,
    };
  }

  async guardarEdicionCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    if (this.tieneCompanerosConPermisoRequerido(corte)) {
      this.notificar('No se puede editar directamente un corte con compañeros.', 'error');
      return;
    }
    const desc = this.borradorCorte.descripcion.trim();
    if (!desc) {
      this.notificar('La descripción no puede estar vacía.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const piezas = Math.max(1, Number(this.borradorCorte.cantidad_piezas || 1));
      const taller = this.borradorCorte.taller_nombre.trim() || null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ descripcion: desc, taller_nombre: taller, cantidad_piezas: piezas })
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, descripcion: desc, taller_nombre: taller, cantidad_piezas: piezas }
            : c
        )
      );
      this.editandoCorteId.set(null);
      this.notificar('Corte actualizado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo editar el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async intentarEliminarCorte(corte: CorteManual) {
    if (this.bloqueadoPorPlan()) return;
    if (this.tieneCompanerosConPermisoRequerido(corte)) {
      this.notificar('Este corte tiene compañeros. Solicita permiso antes de eliminarlo.', 'error');
      return;
    }

    if (!confirm(`¿Borrar "${corte.descripcion}"?`)) return;

    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales')
        .delete()
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista => {
        const filtrada = lista.filter(c => c.id !== corte.id);
        this.emitirTotalGlobal(filtrada);
        if (this.corteSeleccionadoId() === corte.id) {
          this.corteSeleccionadoId.set(filtrada[0]?.id ?? null);
        }
        return filtrada;
      });
      this.notificar('Corte eliminado.', 'ok');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async solicitarPermisoCambioCorte(corte: CorteManual) {
    this.guardando.set(true);
    try {
      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? {
                ...c,
                divisiones: c.divisiones.map(d =>
                  d.es_titular ? d : { ...d, permiso_cambio_solicitado: true }
                ),
              }
            : c
        )
      );
      this.notificar('Permiso solicitado a los compañeros.');
    } finally {
      this.guardando.set(false);
    }
  }

  async agregarPersonaAlCorte(corte: CorteManual, persona: PersonaVinculada) {
    const cupo = this.planService.puedeAgregarCompaneroCorte(this.companerosDeCorte(corte).length);
    if (!cupo.ok) {
      this.notificar(cupo.motivo || 'Alcanzaste el límite de compañeros de tu plan.', 'error');
      return;
    }
    if (persona.id === corte.usuario_id) return;
    if (corte.divisiones.some(d => d.participante_id === persona.id)) {
      this.notificar('Ya está agregado en este corte.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const { data: insertada, error } = await this.db
        .from('cortes_manuales_divisiones')
        .insert({
          corte_id: corte.id,
          creador_id: corte.usuario_id,
          participante_id: persona.id,
          es_titular: false,
          piezas_asignadas: 0,
          monto_brl: 0,
          estado_pago: 'en_espera_de_pago' as EstadoPago,
          estado_trabajo: 'en_proceso' as EstadoTrabajo,
        })
        .select('*')
        .single();

      if (error) throw error;

      const registro: DivisionCompaneroBrl = {
        ...insertada,
        participante_nombre: persona.nombre_completo,
        participante_codigo: persona.codigo_invitacion,
        estado_aceptacion: 'pendiente',
      };

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id ? { ...c, divisiones: [...c.divisiones, registro] } : c
        )
      );
      this.notificar(`${persona.nombre_completo} agregado al corte.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo agregar al corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async buscarCompaneroPorCodigo(corte: CorteManual) {
    const codigo = this.codigoBusqueda.trim().toUpperCase();
    if (!codigo) {
      this.notificar('Ingresa el código ID (ej. PRT-XXXXXX).', 'error');
      return;
    }

    this.buscandoCodigo.set(true);
    try {
      const { data, error } = await this.db.rpc('buscar_perfil_por_codigo', { p_codigo: codigo });
      if (error) throw error;

      const perfil = Array.isArray(data) ? data[0] : data;
      if (!perfil?.id) {
        this.notificar('No se encontró un perfil con ese código ID.', 'error');
        return;
      }

      await this.agregarPersonaAlCorte(corte, {
        id: perfil.id,
        nombre_completo: perfil.nombre_completo,
        codigo_invitacion: perfil.codigo_invitacion ?? null,
        origen: 'codigo',
      });
      this.codigoBusqueda = '';
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo buscar por código ID.'), 'error');
    } finally {
      this.buscandoCodigo.set(false);
    }
  }

  async copiarInvitacionSinCuenta(corte: CorteManual) {
    const texto = `¡Hola! Sumémonos al corte "${corte.descripcion}" en R$. Crea tu cuenta y pásame tu Código ID (PRT-XXXXXX).`;
    try {
      await navigator.clipboard.writeText(texto);
      this.notificar('Invitación copiada.');
    } catch {
      this.notificar('No se pudo copiar.', 'error');
    }
  }

  async guardarDivision(corte: CorteManual, div: DivisionCompaneroBrl) {
    this.guardando.set(true);
    try {
      const piezas = Math.max(0, Number(div.piezas_asignadas || 0));
      const monto = Math.max(0, Number(div.monto_brl || 0));
      const { error } = await this.db
        .from('cortes_manuales_divisiones')
        .update({ piezas_asignadas: piezas, monto_brl: monto })
        .eq('id', div.id);

      if (error) throw error;
      this.notificar('Reparto en R$ guardado.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar el reparto.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async quitarDivision(corte: CorteManual, div: DivisionCompaneroBrl) {
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_divisiones')
        .delete()
        .eq('id', div.id);

      if (error) throw error;
      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, divisiones: c.divisiones.filter(x => x.id !== div.id) }
            : c
        )
      );
      this.notificar('Quitado del corte.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo quitar.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  alCambiarAsignadoRama(corte: CorteManual, op: RamaOperacion, participanteId: string | null) {
    const persona = this.opcionesAsignacionRama(corte).find(p => p.id === participanteId);
    op.asignado_a_id = participanteId;
    op.asignado_nombre = persona?.nombre_completo ?? null;
    op.asignado_codigo = persona?.codigo_invitacion ?? null;
  }

  subtotalRama(op: RamaOperacion): number {
    const piezasValidas = Math.max(0, Number(op.cantidad_piezas || 0) - Number(op.piezas_defecto || 0));
    return Number((piezasValidas * Number(op.pago_por_pieza || 0)).toFixed(2));
  }

  totalCorte(corte: CorteManual): number {
    if (!corte.operaciones.length) return Number(corte.monto_total || 0);
    return corte.operaciones.reduce((acc, op) => acc + this.subtotalRama(op), 0);
  }

  progresoCorte(corte: CorteManual) {
    const ops = corte.operaciones;
    if (!ops.length) {
      const pct = corte.estado_trabajo === 'acabado' ? 100 : 0;
      const total = Number(corte.monto_total || 0);
      return {
        pct,
        ramasHechas: 0,
        ramasTotal: 0,
        piezasHechas: corte.estado_trabajo === 'acabado' ? corte.cantidad_piezas : 0,
        montoHecho: corte.estado_trabajo === 'acabado' ? total : 0,
        montoPendiente: corte.estado_trabajo === 'acabado' ? 0 : total,
      };
    }

    const hechas = ops.filter(o => o.completada);
    const piezasHechas = hechas.reduce(
      (acc, o) => acc + Math.max(0, Number(o.cantidad_piezas || 0) - Number(o.piezas_defecto || 0)),
      0
    );
    const montoHecho = hechas.reduce((acc, o) => acc + this.subtotalRama(o), 0);
    const montoTotal = ops.reduce((acc, o) => acc + this.subtotalRama(o), 0);
    const montoPendiente = Math.max(0, Number((montoTotal - montoHecho).toFixed(2)));
    const pct = Math.round((hechas.length / ops.length) * 100);

    return {
      pct,
      ramasHechas: hechas.length,
      ramasTotal: ops.length,
      piezasHechas,
      montoHecho,
      montoPendiente,
    };
  }

  etiquetaPago(estado: EstadoPago): string {
    switch (estado) {
      case 'pagado':
        return 'Pagado';
      case 'parcial':
        return 'Parcial';
      default:
        return 'Espera pago';
    }
  }

  async crearCorte() {
    if (this.bloqueadoPorPlan()) return;
    const desc = this.nuevoCorte.descripcion.trim();
    if (!desc) {
      this.notificar('Escribe el nombre del corte.', 'error');
      return;
    }

    this.guardando.set(true);
    try {
      const uid = await this.resolverUsuarioId();
      if (!uid) return;

      const payload = {
        usuario_id: uid,
        moneda: 'BRL',
        descripcion: desc,
        taller_nombre: this.nuevoCorte.taller_nombre.trim() || null,
        cantidad_piezas: Math.max(1, Number(this.nuevoCorte.cantidad_piezas || 1)),
        monto_total: 0,
        fecha: this.nuevoCorte.fecha_ingreso,
        fecha_ingreso: this.nuevoCorte.fecha_ingreso,
        estado_trabajo: 'en_proceso' as EstadoTrabajo,
        estado_pago: 'en_espera_de_pago' as EstadoPago,
      };

      const { data, error } = await this.db
        .from('cortes_manuales')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      const nuevo: CorteManual = {
        ...data,
        operaciones: [],
        divisiones: [],
      };

      this.cortes.update(prev => {
        const actualizada = [nuevo, ...prev];
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });
      this.corteSeleccionadoId.set(nuevo.id);
      this.mostrarFormNuevoCorte.set(false);
      this.nuevoCorte.descripcion = '';
      this.nuevoCorte.taller_nombre = '';
      this.notificar(`Corte "${nuevo.descripcion}" creado.`);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo crear el corte.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async agregarRama(corte: CorteManual, preset?: PresetOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const payload = {
        corte_id: corte.id,
        usuario_id: corte.usuario_id,
        maquina: preset?.maquina ?? 'Overlock',
        operacion: preset?.operacion ?? '',
        cantidad_piezas: corte.cantidad_piezas || 0,
        piezas_defecto: 0,
        pago_por_pieza: 0,
        completada: false,
        completada_en: null,
      };

      const { data, error } = await this.db
        .from('cortes_manuales_operaciones')
        .insert(payload)
        .select('*')
        .single();

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, estado_trabajo: 'en_proceso', operaciones: [...c.operaciones, data as RamaOperacion] }
            : c
        )
      );
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama agregada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo agregar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async guardarRama(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({
          maquina: op.maquina,
          operacion: op.operacion.trim(),
          asignado_a_id: op.asignado_a_id ?? null,
          cantidad_piezas: Math.max(0, Number(op.cantidad_piezas || 0)),
          piezas_defecto: Math.max(0, Number(op.piezas_defecto || 0)),
          pago_por_pieza: Math.max(0, Number(op.pago_por_pieza || 0)),
        })
        .eq('id', op.id);

      if (error) throw error;
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama guardada.');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async alternarCompletada(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    const ibaACompletar = !op.completada;
    const nuevoEstado: EstadoTrabajo =
      ibaACompletar && corte.operaciones.every(r => (r.id === op.id ? true : r.completada))
        ? 'acabado'
        : 'en_proceso';

    this.guardando.set(true);
    try {
      const completadaEn = ibaACompletar ? new Date().toISOString() : null;
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .update({ completada: ibaACompletar, completada_en: completadaEn })
        .eq('id', op.id);

      if (error) throw error;

      let totalCalculado = 0;
      this.cortes.update(lista => {
        const actualizada = lista.map(c => {
          if (c.id !== corte.id) return c;
          const operaciones = c.operaciones.map(r =>
            r.id === op.id ? { ...r, completada: ibaACompletar, completada_en: completadaEn } : r
          );
          totalCalculado = operaciones.reduce((acc, r) => acc + this.subtotalRama(r), 0);
          return { ...c, operaciones, estado_trabajo: nuevoEstado, monto_total: totalCalculado };
        });
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      await this.db
        .from('cortes_manuales')
        .update({
          estado_trabajo: nuevoEstado,
          monto_total: totalCalculado,
        })
        .eq('id', corte.id);

      if (ibaACompletar) {
        this.notificar(`"${op.operacion.trim() || op.maquina}" acabado (+R$ ${this.subtotalRama(op).toFixed(2)}).`, 'ok');
      } else {
        const extraPago = corte.estado_pago === 'pagado' ? ' (¡Corte figuraba como Pagado!)' : '';
        this.notificar(`"${op.operacion.trim() || op.maquina}" desmarcado${extraPago}.`, 'error');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo cambiar el estado.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async eliminarRama(corte: CorteManual, op: RamaOperacion) {
    if (this.bloqueadoPorPlan()) return;
    this.guardando.set(true);
    try {
      const { error } = await this.db
        .from('cortes_manuales_operaciones')
        .delete()
        .eq('id', op.id);

      if (error) throw error;

      this.cortes.update(lista =>
        lista.map(c =>
          c.id === corte.id
            ? { ...c, operaciones: c.operaciones.filter(r => r.id !== op.id) }
            : c
        )
      );
      await this.sincronizarTotalesCorte(corte.id);
      this.notificar('Rama eliminada.', 'error');
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo eliminar la rama.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstadoPago(corte: CorteManual, nuevoPago: EstadoPago) {
    if (this.bloqueadoPorPlan()) return;
    const anterior = corte.estado_pago;
    if (anterior === nuevoPago) return;

    this.guardando.set(true);
    try {
      const pagadoEn = nuevoPago === 'pagado' ? new Date().toISOString() : null;
      const { error } = await this.db
        .from('cortes_manuales')
        .update({ estado_pago: nuevoPago, pagado_en: pagadoEn })
        .eq('id', corte.id);

      if (error) throw error;

      this.cortes.update(lista => {
        const actualizada = lista.map(c =>
          c.id === corte.id ? { ...c, estado_pago: nuevoPago, pagado_en: pagadoEn } : c
        );
        this.emitirTotalGlobal(actualizada);
        return actualizada;
      });

      if (anterior === 'pagado' && nuevoPago !== 'pagado') {
        this.notificar(`Quitaste "Pagado" de "${corte.descripcion}" -> "${this.etiquetaPago(nuevoPago)}".`, 'error');
      } else {
        this.notificar(`Cobro: "${this.etiquetaPago(nuevoPago)}".`, 'ok');
      }
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo actualizar el cobro.'), 'error');
    } finally {
      this.guardando.set(false);
    }
  }

  private async sincronizarTotalesCorte(corteId: string) {
    const actual = this.cortes().find(c => c.id === corteId);
    if (!actual) return;

    const total = this.totalCorte(actual);
    const todasHechas =
      actual.operaciones.length > 0 && actual.operaciones.every(r => r.completada);
    const estadoTrabajo: EstadoTrabajo = todasHechas ? 'acabado' : 'en_proceso';

    this.cortes.update(lista => {
      const actualizada = lista.map(c =>
        c.id === corteId ? { ...c, monto_total: total, estado_trabajo: estadoTrabajo } : c
      );
      this.emitirTotalGlobal(actualizada);
      return actualizada;
    });

    await this.db
      .from('cortes_manuales')
      .update({ monto_total: total, estado_trabajo: estadoTrabajo })
      .eq('id', corteId);
  }

  private notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}