import { Routes, UrlSegment } from '@angular/router';
import { adminGuard, memberGuard, poleGuard, recruitGuard } from './core/guards';
import { MANAGEMENT_POLES } from './core/management-poles';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/home/home.page').then((m) => m.HomePage) },
  { path: 'communaute', loadComponent: () => import('./pages/community/community.page').then((m) => m.CommunityPage) },
  {
    path: 'communaute/regiment',
    loadComponent: () => import('./pages/community/regiment.page').then((m) => m.RegimentPage),
  },
  { path: 'compagnies', loadComponent: () => import('./pages/community/companies.page').then((m) => m.CompaniesPage) },
  {
    path: 'compagnies/poles/:id',
    loadComponent: () => import('./pages/community/pole.page').then((m) => m.PolePage),
  },
  {
    path: 'compagnies/:slug',
    loadComponent: () => import('./pages/community/company.page').then((m) => m.CompanyPage),
  },
  // Ancienne adresse des fiches compagnie (avant la page dédiée).
  { path: 'communaute/compagnies/:slug', redirectTo: ({ params }) => `/compagnies/${params['slug']}` },
  {
    // Komité des médailles : reprend Attribution, Annonce, Catalogue et Grades de l'administration.
    path: 'gestion/komite-des-medailles',
    canActivate: [poleGuard],
    data: { pole: 'komite-des-medailles' },
    loadComponent: () => import('./pages/management/komite.layout').then((m) => m.KomiteLayout),
    children: [
      { path: '', loadComponent: () => import('./pages/admin/awards.page').then((m) => m.AwardsPage) },
      { path: 'annonce', loadComponent: () => import('./pages/admin/announcements.page').then((m) => m.AnnouncementsPage) },
      { path: 'membres', loadComponent: () => import('./pages/admin/member-awards.page').then((m) => m.MemberAwardsPage) },
      { path: 'catalogue', loadComponent: () => import('./pages/admin/catalog.page').then((m) => m.CatalogPage) },
      { path: 'grades', loadComponent: () => import('./pages/admin/ranks.page').then((m) => m.RanksPage) },
    ],
  },
  {
    // Orga event : events et campagnes.
    path: 'gestion/orga-event',
    canActivate: [poleGuard],
    data: { pole: 'orga-event' },
    loadComponent: () => import('./pages/management/orga-event.layout').then((m) => m.OrgaEventLayout),
    children: [
      { path: '', loadComponent: () => import('./pages/management/orga-events.page').then((m) => m.OrgaEventsPage) },
      {
        path: 'campagnes',
        loadComponent: () => import('./pages/management/orga-campaigns.page').then((m) => m.OrgaCampaignsPage),
      },
    ],
  },
  {
    // Police militaire : documents du pôle et dossiers militaires.
    path: 'gestion/police-militaire',
    canActivate: [poleGuard],
    data: { pole: 'police-militaire' },
    loadComponent: () => import('./pages/management/military-police.layout').then((m) => m.MilitaryPoliceLayout),
    children: [
      {
        path: '',
        loadComponent: () => import('./pages/management/pole-documents.component').then((m) => m.PoleDocumentsComponent),
        data: {
          base: '/gestion/police-militaire',
          intro:
            'Procédures, règlements, modèles de rapport… Tous les liens utiles à l’organisation de la Police militaire, visibles des membres du pôle et de l’état-major.',
        },
      },
      { path: 'dossiers', loadComponent: () => import('./pages/management/mp-dossiers.page').then((m) => m.MpDossiersPage) },
      { path: 'dossiers/:id', loadComponent: () => import('./pages/management/mp-dossier.page').then((m) => m.MpDossierPage) },
    ],
  },
  {
    // Recrutement : inscription des personnes recrutées.
    path: 'gestion/recrutement',
    canActivate: [poleGuard],
    data: { pole: 'recrutement' },
    loadComponent: () => import('./pages/management/recruitment.page').then((m) => m.RecruitmentPage),
  },
  {
    // Staff Toccoa : évaluation des Pvt, cycle de formation, aptitudes et informations (documents, fiches).
    path: 'gestion/toccoa',
    canActivate: [poleGuard],
    data: { pole: 'toccoa' },
    loadComponent: () => import('./pages/management/toccoa.layout').then((m) => m.ToccoaLayout),
    children: [
      { path: '', loadComponent: () => import('./pages/management/toccoa-recruits.page').then((m) => m.ToccoaRecruitsPage) },
      { path: 'cycle', loadComponent: () => import('./pages/management/toccoa-cycle.page').then((m) => m.ToccoaCyclePage) },
      {
        path: 'aptitudes',
        loadComponent: () => import('./pages/management/toccoa-aptitudes.page').then((m) => m.ToccoaAptitudesPage),
      },
      {
        path: 'documents-pvt',
        loadComponent: () => import('./pages/management/pole-documents.component').then((m) => m.PoleDocumentsComponent),
        data: {
          base: '/gestion/toccoa',
          collection: 'documents-pvt',
          heading: 'Documents des Pvt',
          intro:
            'Guides, règlement du camp, fiches techniques… Ces documents sont consultables par les Pvt dans l’onglet « Documents » de leur page « Ma progression ».',
        },
      },
      {
        path: 'informations',
        loadComponent: () => import('./pages/management/toccoa-info.page').then((m) => m.ToccoaInfoPage),
      },
    ],
  },
  {
    path: 'gestion/:slug',
    canMatch: [
      (_route: unknown, segments: UrlSegment[]) => MANAGEMENT_POLES.some((p) => p.slug === segments[1]?.path),
    ],
    canActivate: [poleGuard],
    loadComponent: () =>
      import('./pages/management/pole-management.page').then((m) => m.PoleManagementPage),
  },
  { path: 'evenements', loadComponent: () => import('./pages/events/events.page').then((m) => m.EventsPage) },
  {
    path: 'evenements/campagnes/:id',
    loadComponent: () => import('./pages/events/campaign.page').then((m) => m.CampaignPage),
  },
  { path: 'evenements/:id', loadComponent: () => import('./pages/events/event.page').then((m) => m.EventPage) },
  { path: 'membres', loadComponent: () => import('./pages/members/members.page').then((m) => m.MembersPage) },
  { path: 'membres/:id', loadComponent: () => import('./pages/members/member.page').then((m) => m.MemberPage) },
  { path: 'rejoindre', loadComponent: () => import('./pages/join/join.page').then((m) => m.JoinPage) },
  { path: 'connexion', loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage) },
  {
    path: 'carte',
    canActivate: [memberGuard],
    loadComponent: () => import('./pages/map/map.page').then((m) => m.MapPage),
  },
  {
    // Pvt du camp Toccoa : aptitudes et avancée du cycle de formation.
    path: 'ma-progression',
    canActivate: [recruitGuard],
    loadComponent: () => import('./pages/progression/progression.page').then((m) => m.ProgressionPage),
  },
  {
    path: 'profil',
    canActivate: [memberGuard],
    loadComponent: () => import('./pages/profile/profile.page').then((m) => m.ProfilePage),
  },
  {
    path: 'admin',
    canActivate: [adminGuard],
    loadChildren: () => import('./pages/admin/admin.routes').then((m) => m.adminRoutes),
  },
  {
    path: 'confidentialite',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
    data: { doc: 'confidentialite' },
  },
  {
    path: 'cookies',
    loadComponent: () => import('./pages/legal/legal.page').then((m) => m.LegalPage),
    data: { doc: 'cookies' },
  },
  { path: 'erreur', loadComponent: () => import('./pages/errors/error.page').then((m) => m.ErrorPage) },
  { path: '**', loadComponent: () => import('./pages/errors/not-found.page').then((m) => m.NotFoundPage) },
];
