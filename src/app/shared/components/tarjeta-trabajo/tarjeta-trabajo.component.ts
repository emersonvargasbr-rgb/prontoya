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

  get dato(): string {
    const t = this.t;
    if (this.esEmpleo) {
      if (!(t.pago_por_pieza > 0)) return 'Pago a convenir';
      const mod = t.modalidad_pago === 'salario_mensual' ? ' mensual' : t.modalidad_pago === 'salario_semanal' ? ' semanal' : ' por pieza';
      return moneda(t.pago_por_pieza) + mod;
    }
    if (t.cantidad_piezas > 0) return `${Number(t.cantidad_piezas).toLocaleString('pt-BR')} piezas a ${moneda(t.pago_por_pieza)}`;
    return t.especialidad_taller || 'Capacidad disponible';
  }

  /** Etiquetas de condiciones de una vacante. */
  get condiciones(): string[] {
    const t = this.t;
    if (t.tipo_publicacion !== 'busco_funcionario') return [];
    const c: string[] = [];
    if (t.modalidad_alojamiento === 'cama_dentro') c.push('Cama dentro');
    else if (t.modalidad_alojamiento === 'cama_fuera') c.push('Cama fuera');
    if (t.modalidad_contratacion === 'casal') c.push('Acepta casal');
    if (t.ofrece_comida) c.push('Incluye comida');
    return c;
  }
}