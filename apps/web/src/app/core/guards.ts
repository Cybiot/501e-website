import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * Gardes côté client : confort de navigation uniquement.
 * La sécurité réelle est appliquée par l'API sur chaque route.
 */
export const memberGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.load();
  if (auth.isMember()) return true;
  return router.createUrlTree(['/connexion'], {
    queryParams: { redirect: state.url, raison: auth.isLoggedIn() ? 'non-membre' : 'membre' },
  });
};

/** Page de gestion d'un pôle (data.pole ou :slug) : membres du pôle et état-major. */
export const poleGuard: CanActivateFn = async (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.load();
  const pole = (route.data['pole'] as string | undefined) ?? route.paramMap.get('slug') ?? '';
  if (auth.canManagePole(pole)) return true;
  if (auth.isMember()) return router.createUrlTree(['/']);
  return router.createUrlTree(['/connexion'], {
    queryParams: { redirect: state.url, raison: auth.isLoggedIn() ? 'non-membre' : 'membre' },
  });
};

/** « Ma progression » : Pvt du camp Toccoa uniquement. */
export const recruitGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.load();
  if (auth.isRecruit()) return true;
  if (auth.isMember()) return router.createUrlTree(['/']);
  return router.createUrlTree(['/connexion'], {
    queryParams: { redirect: state.url, raison: auth.isLoggedIn() ? 'non-membre' : 'membre' },
  });
};

export const adminGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.load();
  if (auth.isAdmin()) return true;
  if (auth.isLoggedIn()) return router.createUrlTree(['/']);
  return router.createUrlTree(['/connexion'], { queryParams: { redirect: state.url } });
};
