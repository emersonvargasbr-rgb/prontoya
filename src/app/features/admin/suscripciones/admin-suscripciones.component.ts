import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { SupabaseService } from '../../../core/services/supabase.service';
import { UI, mensajeAmigable, moneda, uno } from '../../../core/utils/helpers';
import { Ciclo, calcularPrecioCiclo, formatoPrecio } from '../../../core/utils/planes';
import { IconComponent } from '../../../shared/components/icon.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { TabItem, TabsComponent } from '../../../shared/components/tabs.component';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { AdminPlanesComponent } from '../admin-planes/admin-planes.component';
import { AdminAparienciaComponent } from '../admin-apariencia/admin-apariencia.component';
import { AdminMedallasComponent } from '../admin-medallas/admin-medallas.component';
import { AdminDenunciasComponent } from '../admin-denuncias/admin-denuncias.component';
import { AdminBannersComponent } from '../admin-banners/admin-banners.component';

type Pestana = 'pendientes' | 'activas' | 'historial';
type Seccion = 'pagos' | 'planes' | 'apariencia' | 'medallas' | 'banners' | 'denuncias';

interface CoincidenciaParcial {
  transactionId?: string | null;
  orderId?: string | null;
  prepayId?: string | null;
  merchantTradeNo?: string | null;
  transactionType?: string | null;
  amount: number;
  currency: string;
  transactionTime?: string | null;
  payerBinanceId?: string | null;
  payerName?: string | null;
  motivos?: string[];
}

interface Verificacion {
  estado: 'coincide' | 'no_coincide' | 'no_encontrado' | 'no_disponible' | 'revision_tercero' | 'campos_invertidos';
  mensaje: string;
  monto_recibido?: number; moneda?: string; monto_esperado?: number;
  moneda_ok?: boolean; monto_ok?: boolean; pagador_ok?: boolean | null;
  uid_ok?: boolean | null; nombre_ok?: boolean | null;
  requiere_revision_tercero?: boolean;
  campos_invertidos?: boolean;
  verificado_en?: string;
  status_http?: number;
  binance_code?: string | null;
  binance_msg?: string | null;
  total_movimientos_ventana?: number;
  tx_id_encontrado?: string | null;
  order_id_encontrado?: string | null;
  tipo_tx?: string | null;
  coincidencias_parciales?: CoincidenciaParcial[];
}

/**
 * Gestión de suscripciones, catálogo y moderación (sólo administradores).
 * Ruta: /admin/suscripciones (protegida con adminGuard)
 */
@Component({
  selector: 'app-admin-suscripciones',
  standalone: true,
  imports: [
    CommonModule, FormsModule, RouterModule, IconComponent, AvatarComponent, TabsComponent, ToastComponent,
    AdminPlanesComponent, AdminAparienciaComponent, AdminMedallasComponent, AdminDenunciasComponent, AdminBannersComponent,
  ],
  templateUrl: './admin-suscripciones.component.html',
})
export class AdminSuscripcionesComponent implements OnInit {
  readonly ui = UI;
  readonly moneda = moneda;
  readonly formatoPrecio = formatoPrecio;
  readonly umbralAlertaDenuncias = 50;

  cargando = signal(true);
  aviso = signal<Aviso | null>(null);
  pestana = signal<Pestana>('pendientes');
  /** Sección del admin: pagos, catálogo (planes, apariencia, medallas) o denuncias. */
  seccion = signal<Seccion>('pagos');
  busqueda = signal('');
  lista = signal<any[]>([]);
  cuentasAlerta = signal<any[]>([]);

  /** id de la suscripción con una acción en curso, para bloquear doble clic */
  procesando = signal<string | null>(null);
  verificando = signal<string | null>(null);
  rechazando = signal<string | null>(null);
  motivo = '';
  copiado = signal('');
  mostrarConfigCobro = signal(false);
  guardandoCobro = signal(false);
  cobroForm = {
    receptor_binance_id: '',
    receptor_nombre: '',
    tasa_usdt_brl: 5.8,
    tolerancia: 0.01,
    auto_aprobar: false,
  };

  private filtradas = computed(() => {
    const q = this.busqueda().toLowerCase().trim();
    if (!q) return this.lista();
    return this.lista().filter(s =>
      [s.perfil?.nombre_completo, s.referencia_pago, s.perfil?.telefono, s.plan?.nombre]
        .some(v => (v ?? '').toLowerCase().includes(q)));
  });

  pendientes = computed(() =>
    this.filtradas().filter(s => s.estado === 'Pendiente').sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  );
  activas = computed(() =>
    this.filtradas().filter(s => s.estado === 'Activa').sort((a, b) => (a.expira_el ?? '').localeCompare(b.expira_el ?? ''))
  );
  historial = computed(() => this.filtradas().filter(s => !['Pendiente', 'Activa'].includes(s.estado)));

  porVencer = computed(() => this.activas().filter(s => this.diasRestantes(s) <= 7).length);

  tabs = computed<TabItem[]>(() => [
    { id: 'pendientes', txt: 'Por revisar', icono: 'inbox',    n: this.pendientes().length, alerta: true },
    { id: 'activas',    txt: 'Activas',     icono: 'verified', n: this.activas().length },
    { id: 'historial',  txt: 'Historial',   icono: 'archive',  n: this.historial().length },
  ]);

  seccionesTabs = computed<TabItem[]>(() => [
    { id: 'pagos',      txt: 'Pagos',      icono: 'wallet',      n: this.pendientes().length, alerta: true },
    { id: 'banners',    txt: 'Anuncios',   icono: 'megaphone' },
    { id: 'denuncias',  txt: 'Denuncias',  icono: 'alert',       n: this.cuentasAlerta().length, alerta: this.cuentasAlerta().length > 0 },
    { id: 'planes',     txt: 'Planes',     icono: 'layers' },
    { id: 'apariencia', txt: 'Apariencia', icono: 'avatar-pato' },
    { id: 'medallas',   txt: 'Medallas',   icono: 'star' },
  ]);

  constructor(private supabaseService: SupabaseService) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() { await this.cargar(); }

  async cargar() {
    this.cargando.set(true);
    try {
      const [{ data, error }, { data: alertasData, error: alertasError }, { data: cobroData, error: cobroError }] = await Promise.all([
        this.db
          .from('suscripciones')
          .select(`
            id, ciclo, estado, inicia_el, expira_el, metodo_pago, comprobante_url, referencia_pago, created_at,
            verificacion, monto_usdt, binance_pagador, requiere_revision_tercero, nota_tercero, pago_verificado, intentos_reenvio,
            perfil:perfil_id (id, nombre_completo, rol, telefono, correo, zona_ubicacion, verificado, documento_verificado, plan, plan_vigente_hasta, avatar_svg_id, avatar_icono, avatar_color, avatar_marco),
            plan:plan_id (id, nombre, grupo, mensual, trimestral, anual)
          `)
          .order('created_at', { ascending: false })
          .limit(400),
        this.db
          .from('perfiles')
          .select('id, nombre_completo, rol, telefono, zona_ubicacion, estado_cuenta, total_denuncias')
          .or(`total_denuncias.gte.${this.umbralAlertaDenuncias},estado_cuenta.in.(restringida,suspendida)`)
          .order('total_denuncias', { ascending: false })
          .limit(50),
        this.db
          .from('config_cobro')
          .select('receptor_binance_id, receptor_nombre, tasa_usdt_brl, tolerancia, auto_aprobar')
          .eq('id', true)
          .maybeSingle(),
      ]);

      if (error) throw error;
      if (cobroError) throw cobroError;

      this.lista.set(
        (data ?? []).map((s: any) => ({
          ...s,
          perfil: uno(s.perfil),
          plan: uno(s.plan),
        }))
      );

      if (cobroData) {
        this.cobroForm = {
          receptor_binance_id: cobroData.receptor_binance_id ?? '',
          receptor_nombre: cobroData.receptor_nombre ?? '',
          tasa_usdt_brl: Number(cobroData.tasa_usdt_brl) || 5.8,
          tolerancia: Number(cobroData.tolerancia) || 0.01,
          auto_aprobar: !!cobroData.auto_aprobar,
        };
      }

      if (alertasError) {
        this.cuentasAlerta.set([]);
        this.notificar(mensajeAmigable(alertasError, 'No se pudieron cargar las cuentas en alerta.'), 'error');
      } else {
        this.cuentasAlerta.set(alertasData ?? []);
      }
    } catch (e: any) {
      console.error(e);
      this.notificar(mensajeAmigable(e, 'No se pudieron cargar las suscripciones.'), 'error');
    } finally {
      this.cargando.set(false);
    }
  }

  /** Precio del plan HOY para el ciclo de la solicitud, en centavos (columnas de `planes`). */
  private precioActualCentavos(s: any): number {
    const ciclo = (s.ciclo || 'mensual') as Ciclo;
    const p = s.plan;
    if (!p) return 0;
    const mensual = Number(p.mensual || 0);
    const propio = Number(p[ciclo] || 0);
    return ciclo === 'mensual' ? mensual : (propio > 0 ? propio : calcularPrecioCiclo(mensual, ciclo));
  }

  /** Lo que el usuario debía pagar: el monto congelado en la solicitud (lo que verifica Binance); si no hay, el precio actual. */
  montoSuscripcion(s: any): string {
    if (s.monto_usdt !== null && s.monto_usdt !== undefined) {
      return `${Number(s.monto_usdt).toFixed(2)} USDT`;
    }
    const c = this.precioActualCentavos(s);
    return c ? `${(c / 100).toFixed(2)} USDT` : '—';
  }

  /** ¿Cambió el precio del plan después de que el usuario hizo la solicitud? Para avisarte antes de aprobar. */
  precioCambio(s: any): boolean {
    if (s.monto_usdt === null || s.monto_usdt === undefined) return false;
    const actual = this.precioActualCentavos(s);
    return actual > 0 && Math.abs(actual / 100 - Number(s.monto_usdt)) > 0.009;
  }

  diasRestantes(s: any): number {
    if (!s.expira_el) return 0;
    return Math.ceil((new Date(s.expira_el).getTime() - Date.now()) / 86_400_000);
  }

  async verificar(s: any) {
    if (this.verificando()) return;
    this.verificando.set(s.id);
    try {
      const { data, error } = await this.db.functions.invoke('verificar-suscripcion', { body: { suscripcion_id: s.id } });
      if (error) {
        console.error('[AdminSuscripciones.verificar] Edge error:', error);
        throw new Error(await this.mensajeDe(error, 'No se pudo verificar.'));
      }
      console.info('[AdminSuscripciones.verificar] Resultado:', data?.verificacion);
      this.lista.update(l => l.map(x => x.id === s.id ? { ...x, verificacion: data.verificacion } : x));
      if (data.aprobada) { this.notificar('Pago verificado y suscripción aprobada automáticamente.'); await this.cargar(); }
    } catch (e: any) {
      console.error('[AdminSuscripciones.verificar] Catch:', e);
      this.notificar(e.message, 'error');
    } finally {
      this.verificando.set(null);
    }
  }

  async aprobar(s: any) {
    const v = s.verificacion as Verificacion | null;
    const aviso = v?.estado === 'coincide' ? '' : '\n\nAtención: el pago NO está confirmado por Binance. Asegúrate de haberlo revisado a mano.';
    if (!confirm(`Aprobar el plan ${s.plan?.nombre} (${s.ciclo}) de ${s.perfil?.nombre_completo}?${aviso}`)) return;
    await this.ejecutar(s.id, () => this.db.rpc('aprobar_suscripcion', { sid: s.id, nota: null }), 'Suscripción aprobada. El plan ya está activo.');
  }

  abrirRechazo(s: any) { this.rechazando.set(s.id); this.motivo = ''; }

  async confirmarRechazo(s: any) {
    if (!this.motivo.trim()) return this.notificar('Escribe el motivo del rechazo.', 'error');
    await this.ejecutar(s.id, () => this.db.rpc('rechazar_suscripcion', { sid: s.id, motivo: this.motivo.trim() }), 'Solicitud rechazada.');
    this.rechazando.set(null);
  }

  async cancelar(s: any) {
    const motivo = prompt(`Cancelar el plan de ${s.perfil?.nombre_completo}. Motivo (opcional):`);
    if (motivo === null) return;
    await this.ejecutar(s.id, () => this.db.rpc('cancelar_suscripcion', { sid: s.id, motivo }), 'Suscripción cancelada.');
  }

  async expirarVencidas() {
    const { data, error } = await this.db.rpc('expirar_suscripciones');
    if (error) return this.notificar(mensajeAmigable(error, 'No se pudieron expirar las suscripciones.'), 'error');
    this.notificar(`${data ?? 0} suscripción(es) marcada(s) como expirada(s).`);
    await this.cargar();
  }

  async verComprobante(s: any) {
    const ruta: string | null = s.comprobante_url;
    if (!ruta) return;
    if (/^https?:\/\//.test(ruta)) { window.open(ruta, '_blank', 'noopener'); return; }
    const { data, error } = await this.db.storage.from('comprobantes').createSignedUrl(ruta, 300);
    if (error || !data?.signedUrl) return this.notificar('No se pudo abrir el comprobante.', 'error');
    window.open(data.signedUrl, '_blank', 'noopener');
  }

  async copiar(texto: string, etiqueta: string) {
    try {
      await navigator.clipboard.writeText(texto);
      this.copiado.set(etiqueta);
      setTimeout(() => this.copiado.set(''), 1800);
    } catch { /* sin permiso de portapapeles */ }
  }

  async guardarConfigCobro() {
    if (this.guardandoCobro()) return;
    const binanceId = this.cobroForm.receptor_binance_id.trim();
    const receptorNombre = this.cobroForm.receptor_nombre.trim();
    const tasa = Number(this.cobroForm.tasa_usdt_brl);
    const tol = Number(this.cobroForm.tolerancia);

    if (!binanceId) return this.notificar('Indica el Binance ID receptor.', 'error');
    if (!(tasa > 0)) return this.notificar('La tasa USDT/BRL debe ser mayor que 0.', 'error');
    if (!(tol >= 0)) return this.notificar('La tolerancia debe ser 0 o mayor.', 'error');

    this.guardandoCobro.set(true);
    try {
      const { data, error } = await this.db
        .from('config_cobro')
        .upsert({
          id: true,
          receptor_binance_id: binanceId,
          receptor_nombre: receptorNombre || null,
          tasa_usdt_brl: tasa,
          tolerancia: tol,
          auto_aprobar: !!this.cobroForm.auto_aprobar,
        }, { onConflict: 'id' })
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('No se pudo confirmar la actualización de config_cobro.');
      this.notificar('Configuración de cobro actualizada en Supabase.');
      this.mostrarConfigCobro.set(false);
    } catch (e: any) {
      this.notificar(mensajeAmigable(e, 'No se pudo guardar la configuración de cobro.'), 'error');
    } finally {
      this.guardandoCobro.set(false);
    }
  }

  private async ejecutar(id: string, accion: () => PromiseLike<{ error: any }>, ok: string) {
    if (this.procesando()) return;
    this.procesando.set(id);
    try {
      const { error } = await accion();
      if (error) throw error;
      this.notificar(ok);
      await this.cargar();
    } catch (e: any) {
      console.error('[AdminSuscripciones.ejecutar]', {
        id,
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.notificar(mensajeAmigable(e, 'No se pudo completar la acción.'), 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  private async mensajeDe(error: any, defecto: string): Promise<string> {
    if (error instanceof FunctionsHttpError) {
      try { return (await error.context.json()).error ?? defecto; } catch { /* sin JSON */ }
    }
    return defecto;
  }

  claseVerificacion(v: Verificacion | null | undefined): string {
    switch (v?.estado) {
      case 'coincide':          return 'border-teal-200 bg-teal-50 text-teal-900';
      case 'revision_tercero':  return 'border-amber-300 bg-amber-50 text-amber-950';
      case 'campos_invertidos': return 'border-orange-300 bg-orange-50 text-orange-950';
      case 'no_coincide':       return 'border-rose-200 bg-rose-50 text-rose-800';
      case 'no_encontrado':     return 'border-amber-200 bg-amber-50 text-amber-900';
      default:                  return 'border-stone-200 bg-stone-50 text-slate-700';
    }
  }

  iconoVerificacion(v: Verificacion | null | undefined): string {
    return v?.estado === 'coincide' ? 'check' : v?.estado === 'no_coincide' ? 'x' : 'alert';
  }

  claseEstado(estado: string): string {
    switch (estado) {
      case 'Activa':    return 'bg-teal-50 text-teal-800';
      case 'Pendiente': return 'bg-amber-50 text-amber-800';
      case 'Rechazada': return 'bg-rose-50 text-rose-700';
      default:          return 'bg-slate-100 text-slate-600';
    }
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 4000);
  }
}