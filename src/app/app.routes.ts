import { Routes } from '@angular/router';
import { roleGuard } from './core/guards/role-guard';
import { authGuard } from './core/guards/auth-guard';
import { adminGuard } from './core/guards/admin-guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () => import('./features/bienvenida/bienvenida.component').then(m => m.BienvenidaComponent),
  },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login/login.component').then(m => m.LoginComponent),
  },
  {
    path: 'registro',
    loadComponent: () => import('./features/auth/registro/registro.component').then(m => m.RegistroComponent),
  },
  {
    path: 'auth/callback',
    loadComponent: () => import('./features/auth/auth-callback/auth-callback.component').then(m => m.AuthCallbackComponent),
  },
  {
    path: 'onboarding-perfil',
    loadComponent: () => import('./features/auth/onboarding-perfil/onboarding-perfil').then(m => m.OnboardingComponent),
    canActivate: [authGuard],
  },
  { path: 'completar-perfil', redirectTo: 'onboarding-perfil', pathMatch: 'full' },

  {
    path: '',
    loadComponent: () => import('./layout/main-layout/main-layout.component').then(m => m.MainLayoutComponent),
    children: [
      {
        path: 'feed',
        loadComponent: () => import('./features/publicaciones/feed-trabajos/feed-trabajos.component').then(m => m.FeedTrabajosComponent),
      },
      {
        path: 'trabajo/:id',
        loadComponent: () => import('./features/publicaciones/detalle-trabajo/detalle-trabajo.component').then(m => m.DetalleTrabajoComponent),
      },

      {
        path: 'voladoras',
        loadComponent: () => import('./features/voladoras/voladoras.component').then(m => m.VoladorasComponent),
        canActivate: [authGuard],
      },

      {
        path: 'perfil/:id',
        loadComponent: () => import('./features/perfil/vista-perfil/vista-perfil.component').then(m => m.VistaPerfilComponent),
      },
      {
        path: 'perfil-usuario/:id',
        loadComponent: () => import('./features/perfil/vista-perfil/vista-perfil.component').then(m => m.VistaPerfilComponent),
      },

      {
        path: 'planes',
        loadComponent: () => import('./features/planes/planes.component').then(m => m.PlanesComponent),
        canActivate: [authGuard],
      },
      {
        path: 'checkout-suscripcion',
        loadComponent: () => import('./features/planes/checkout-suscripcion.component').then(m => m.CheckoutSuscripcionComponent),
        canActivate: [authGuard],
      },
      { path: 'suscripcion', redirectTo: 'planes', pathMatch: 'full' },

      {
        path: 'admin/suscripciones',
        loadComponent: () => import('./features/admin/suscripciones/admin-suscripciones.component').then(m => m.AdminSuscripcionesComponent),
        canActivate: [adminGuard],
      },

      {
        path: 'crear-publicacion',
        loadComponent: () => import('./features/publicaciones/crear-publicacion/crear-publicacion.component').then(m => m.CrearPublicacionComponent),
        canActivate: [authGuard],
      },
      {
        path: 'editar-perfil',
        loadComponent: () => import('./features/perfil/editar-perfil/editar-perfil.component').then(m => m.EditarPerfilComponent),
        canActivate: [authGuard],
      },
      {
        path: 'verificar-documento',
        loadComponent: () => import('./features/perfil/verificar-documento/verificar-documento.component').then(m => m.VerificarDocumentoComponent),
        canActivate: [authGuard],
      },
      {
        path: 'mis-ingresos',
        loadComponent: () => import('./features/perfil/mis-ingresos/mis-ingresos.component').then(m => m.CortesManualesComponent),
        canActivate: [authGuard],
      },
      {
        path: 'lotes-activos',
        loadComponent: () => import('./features/gestion/lotes-activos/lotes-activos.component').then(m => m.LotesActivosComponent),
        canActivate: [authGuard],
      },
      {
        path: 'historial-lotes',
        loadComponent: () => import('./features/gestion/historial-lotes/historial-lotes.component').then(m => m.HistorialLotesComponent),
        canActivate: [authGuard],
      },
      {
        path: 'evaluar/:id',
        loadComponent: () => import('./features/perfil/dejar-evaluacion/dejar-evaluacion.component').then(m => m.DejarEvaluacionComponent),
        canActivate: [authGuard],
      },
      {
        path: 'dejar-evaluacion/:id',
        loadComponent: () => import('./features/perfil/dejar-evaluacion/dejar-evaluacion.component').then(m => m.DejarEvaluacionComponent),
        canActivate: [authGuard],
      },

      {
        path: 'panel-tienda',
        loadComponent: () => import('./features/dashboard/panel-tienda/panel-tienda.component').then(m => m.PanelTiendaComponent),
        canActivate: [authGuard, roleGuard],
        data: { expectedRole: 'tienda' },
      },
      {
        path: 'panel-oficina',
        loadComponent: () => import('./features/dashboard/panel-oficina/panel-oficina.component').then(m => m.PanelOficinaComponent),
        canActivate: [authGuard, roleGuard],
        data: { expectedRole: 'oficina' },
      },
      {
        path: 'panel-funcionario',
        loadComponent: () => import('./features/dashboard/panel-funcionario/panel-funcionario.component').then(m => m.PanelFuncionarioComponent),
        canActivate: [authGuard, roleGuard],
        data: { expectedRole: 'funcionario' },
      },
    ],
  },

  { path: '**', redirectTo: 'feed' },
];