import { Router } from 'express';
import { requireMember, requirePoleAccess } from '../auth/guards.js';
import { medalsAdminRouter } from './admin/medals.js';
import { eventsManagementRouter } from './events.js';
import { militaryPoliceRouter } from './military-police.js';
import { ranksAdminRouter } from './admin/ranks.js';
import { recruitmentRouter } from './recruitment.js';
import { toccoaRouter } from './toccoa.js';

/**
 * Pages de gestion des pôles (/api/gestion/<pôle>/**) : membres du pôle et état-major.
 * Le Komité des médailles reprend les routes d'administration des médailles et des grades ;
 * le pôle Orga event gère les events et les campagnes ; la Police militaire, ses documents et les dossiers militaires ;
 * le Staff Toccoa, l'avancée du cycle de formation et les aptitudes des Pvt.
 */
export const managementRouter = Router();

managementRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

managementRouter.use(
  '/komite-des-medailles',
  requireMember(),
  requirePoleAccess('komite-des-medailles'),
  medalsAdminRouter,
  ranksAdminRouter,
);

managementRouter.use('/orga-event', requireMember(), requirePoleAccess('orga-event'), eventsManagementRouter);

managementRouter.use('/police-militaire', requireMember(), requirePoleAccess('police-militaire'), militaryPoliceRouter);

managementRouter.use('/toccoa', requireMember(), requirePoleAccess('toccoa'), toccoaRouter);

managementRouter.use('/recrutement', requireMember(), requirePoleAccess('recrutement'), recruitmentRouter);
