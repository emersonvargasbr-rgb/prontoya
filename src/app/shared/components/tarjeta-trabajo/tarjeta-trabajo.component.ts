import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TIPO_PUBLICACION, moneda } from '../../../core/utils/helpers';
import { nombreMaquina, tiempoRelativo } from '../../../core/utils/catalogos';
import { IconComponent } from '../icon.component';
import { AvatarComponent } from '../avatar.component';


/**
 * Tarjeta única de anuncio. Sirve para el feed y para paneles.
 * Acepta el objeto ya procesado del feed (empresa, zona, rubro...) o una fila cruda de `publicaciones`.
 * Ajusta las rutas de import si este archivo no está en shared/components.
 */
@Component({
  selector: 'app-tarjeta-trabajo',
  standalone: true,
  imports: [CommonModule, AvatarComponent, IconComponent],
  templateUrl: './tarjeta-trabajo.component.html',
})
export class TarjetaTrabajoComponent {
  @Input() trabajo: any = {};
  /** Si es false (invitado) el botón dice "Entrar". */
  @Input() logueado = true;
  @Output() abrir = new EventEmitter<string>();

  readonly tipos = TIPO_PUBLICACION;
  readonly nombreMaquina = nombreMaquina;

  get t() { return this.trabajo ?? {}; }
  get esEmpleo(): boolean { return this.t.tipo_publicacion === 'busco_funcionario' || this.t.tipo_publicacion === 'busco_trabajo'; }
  get zona(): string { return this.t.zona || this.t.zona_ubicacion || 'Sin zona'; }
  get empresa(): string { return this.t.empresa || this.t.creador?.nombre_completo || 'Anunciante'; }
  get rubro(): string | null {
    return this.t.rubro ?? (this.esEmpleo ? this.t.puesto_trabajo : this.t.tipo_publicacion === 'busco_corte' ? this.t.especialidad_taller : null) ?? null;
  }
  get vip(): boolean { return !!(this.t.vip ?? (this.t.es_vip || this.t.destacado)); }
  get hace(): string { return this.t.created_at ? tiempoRelativo(this.t.created_at) : ''; }

  get icono(): string {
    const tipo = this.t.tipo_publicacion;
    return tipo === 'busco_corte' ? 'scissors' : tipo === 'busco_oficina' ? 'building' : 'user';
  }

  get maquinas(): string[] {
    const req = Array.isArray(this.t.maquinas_requeridas) ? this.t.maquinas_requeridas.filter(Boolean) : [];
    if (req.length > 0) return req;
    const delCreador = Array.isArray(this.t.maquinas_creador)
      ? this.t.maquinas_creador
      : (Array.isArray(this.t.creador?.maquinas_maneja) ? this.t.creador.maquinas_maneja : []);
    return delCreador.filter(Boolean);
  }

  get maquinasTexto(): string {
    const m = this.maquinas;
    if (!m.length) return '';
    const nombres = m.slice(0, 2).map((x: string) => nombreMaquina(x));
    const extra = m.length > 2 ? ` +${m.length - 2}` : '';
    return nombres.join(', ') + extra;
  }

  get partesResumen(): string {
    const partes = Array.isArray(this.t.partes_desglose) ? this.t.partes_desglose.filter(Boolean) : [];
    if (partes.length) {
      const preview = partes.slice(0, 3).join(', ');
      return `${partes.length} ${partes.length === 1 ? 'parte' : 'partes'} · ${preview}${partes.length > 3 ? '…' : ''}`;
    }
    const cant = Number(this.t.cantidad_partes || 0);
    return cant > 0 ? `${cant} ${cant === 1 ? 'parte' : 'partes'} por prenda` : '';
  }

  get dato(): string {
    const t = this.t;
    if (this.esEmpleo) {
      if (!(t.pago_por_pieza > 0)) return 'Pago a convenir';
      const mod = t.modalidad_pago === 'salario_mensual' ? ' mensual' : t.modalidad_pago === 'salario_semanal' ? ' semanal' : ' / pieza';
      return moneda(t.pago_por_pieza) + mod;
    }
    if (t.cantidad_piezas > 0 && t.pago_por_pieza > 0) {
      return `${moneda(t.pago_por_pieza)} / pza · ${Number(t.cantidad_piezas).toLocaleString('pt-BR')} pzas`;
    }
    if (t.cantidad_piezas > 0) return `${Number(t.cantidad_piezas).toLocaleString('pt-BR')} pzas`;
    if (t.capacidad_produccion) return `Capacidad: ${t.capacidad_produccion}`;
    return t.especialidad_taller || 'Capacidad disponible';
  }

  /** Etiquetas de condiciones rápidas (cama dentro, casal, capacidad/tejido). */
  get condiciones(): string[] {
    const t = this.t;
    const c: string[] = [];
    if (t.tipo_publicacion === 'busco_funcionario') {
      if (t.modalidad_alojamiento === 'cama_dentro' || t.ofrece_alojamiento) c.push('Cama dentro');
      else if (t.modalidad_alojamiento === 'cama_fuera') c.push('Cama fuera');
      if (t.modalidad_contratacion === 'casal') c.push('Acepta casal');
      if (t.ofrece_comida) c.push('Comida');
    } else if (t.tipo_publicacion === 'busco_trabajo') {
      if (t.busca_alojamiento || t.creador?.busca_alojamiento) c.push('Busca cama dentro');
      if (t.trabaja_en_casal || t.creador?.trabaja_en_casal) c.push('Trabaja en casal');
    } else {
      if (t.capacidad_produccion) c.push(String(t.capacidad_produccion));
      if (t.tipo_tejido) c.push(String(t.tipo_tejido));
    }
    return c;
  }
}