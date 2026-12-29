import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';

import { copiarTexto } from '../../../core/utils/codigos';
import { ROL_PANEL, UI, abrirWhatsApp, claseEstado, mensajeAmigable, moneda } from '../../../core/utils/helpers';
import { Aviso, ToastComponent } from '../../../shared/components/toast.component';
import { AvatarComponent } from '../../../shared/components/avatar.component';
import { IconComponent } from '../../../shared/components/icon.component';
import { LoteActivo, LotesService } from '../../../core/services/lotes.service';
import { ModalConfirmacionComponent } from '../../../shared/components/modal-confirmacion/modal-confirmacion';


@Component({
  selector: 'app-lotes-activos',
  standalone: true,
  imports: [CommonModule, RouterModule, IconComponent, AvatarComponent, ToastComponent, ModalConfirmacionComponent],
  templateUrl: './lotes-activos.component.html',
})
export class LotesActivosComponent implements OnInit {
  readonly ui = UI;
  readonly claseEstado = claseEstado;
  readonly moneda = moneda;

  usuarioId = '';
  rol = signal('');

  cargando = signal(true);
  error = signal('');
  lotes = signal<LoteActivo[]>([]);
  procesando = signal<string | null>(null);   // id del lote con una acción en curso
  aviso = signal<Aviso | null>(null);

  totalPiezas = computed(() => this.lotes().reduce((t, l) => t + l.cantidad_piezas, 0));
  totalMonto = computed(() => this.lotes().reduce((t, l) => t + l.total, 0));
  esOperario = computed(() => this.rol() === 'funcionario');
  rutaPanel = computed(() => ROL_PANEL[this.rol()] ?? '/feed');

  constructor(
    private supabaseService: SupabaseService,
    private lotesService: LotesService,
    private router: Router,
  ) {}

  private get db() { return this.supabaseService.supabase; }

  async ngOnInit() {
    const { data: { user } } = await this.db.auth.getUser();
    if (!user) { this.router.navigate(['/login']); return; }
    this.usuarioId = user.id;

    const { data } = await this.db.from('perfiles').select('rol').eq('id', user.id).maybeSingle();
    this.rol.set(data?.rol ?? '');

    if (this.esOperario()) { this.cargando.set(false); return; } // sus cortes viven en su panel
    await this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.lotes.set(await this.lotesService.activos(this.usuarioId));
    } catch (e) {
      console.error('Error al cargar los lotes:', e);
      this.error.set('No se pudieron cargar los lotes.');
    } finally {
      this.cargando.set(false);
    }
  }

  // Quién puede hacer qué: la oficina termina, la tienda confirma la recepción.
  puedeTerminar(l: LoteActivo) { return l.oficinaId === this.usuarioId && l.estado !== 'Terminado'; }
  puedeConfirmar(l: LoteActivo) { return l.tiendaId === this.usuarioId && l.estado === 'Terminado'; }

  etiquetaEstado(l: LoteActivo): string {
    return l.estado === 'Terminado' ? 'Listo para retirar' : 'En producción';
  }

  modalAccion = signal<{ tipo: 'terminar' | 'confirmar'; lote: LoteActivo } | null>(null);

  terminar(l: LoteActivo) {
    this.modalAccion.set({ tipo: 'terminar', lote: l });
  }

  confirmar(l: LoteActivo) {
    this.modalAccion.set({ tipo: 'confirmar', lote: l });
  }

  async ejecutarAccionModal() {
    const m = this.modalAccion();
    if (!m) return;
    if (m.tipo === 'terminar') {
      await this.ejecutar(m.lote, () => this.lotesService.marcarTerminado(m.lote.id), 'Lote marcado como terminado.');
    } else {
      await this.ejecutar(m.lote, () => this.lotesService.confirmarRecepcion(m.lote), 'Recepción confirmada. Comprobante archivado.');
    }
    this.modalAccion.set(null);
  }

  private async ejecutar(l: LoteActivo, accion: () => Promise<void>, ok: string) {
    if (this.procesando()) return; // evita doble clic
    this.procesando.set(l.id);
    try {
      await accion();
      this.notificar(ok);
      await this.cargar();
    } catch (e: any) {
      console.error('[LotesActivos] Error Supabase:', {
        code: e?.code,
        message: e?.message,
        details: e?.details,
      });
      this.notificar(mensajeAmigable(e, 'No se pudo completar la acción.'), 'error');
    } finally {
      this.procesando.set(null);
    }
  }

  whatsapp(l: LoteActivo) {
    if (!abrirWhatsApp(l.contraparte?.telefono, l.contraparte?.nombre_completo ?? '', l.descripcion_corte)) {
      this.notificar('Este usuario no tiene teléfono visible.', 'error');
    }
  }

  async copiarCodigo(codigo: string) {
    const ok = await copiarTexto(codigo);
    this.notificar(ok ? `Código ${codigo} copiado.` : `No se pudo copiar ${codigo}.`, ok ? 'ok' : 'error');
  }

  notificar(texto: string, tipo: 'ok' | 'error' = 'ok') {
    this.aviso.set({ texto, tipo });
    setTimeout(() => this.aviso.set(null), 3500);
  }
}