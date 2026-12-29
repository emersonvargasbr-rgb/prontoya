import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-modal-confirmacion',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './modal-confirmacion.html'
})
export class ModalConfirmacionComponent {
  @Input() isOpen: boolean = false;
  @Input() titulo: string = '¿Estás seguro?';
  @Input() mensaje: string = 'Esta acción no se puede deshacer.';
  @Input() textoBotonConfirmar: string = 'Confirmar';
  @Input() textoCargando: string = 'Confirmando...';
  @Input() cargando: boolean = false;
  @Input() variante: 'peligro' | 'primario' = 'peligro';
  
  @Output() onConfirmar = new EventEmitter<void>();
  @Output() onCancelar = new EventEmitter<void>();

  confirmar() {
    if (this.cargando) return;
    this.onConfirmar.emit();
  }

  cancelar() {
    if (this.cargando) return;
    this.onCancelar.emit();
  }
}