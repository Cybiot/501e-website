/**
 * Cycle de formation du camp Toccoa : liste d'entraînements gérée par le Staff Toccoa.
 * Sans entraînement en cours, le cycle est « En commencement » (avant le premier entraînement).
 */
export const CYCLE_STARTING_LABEL = 'En commencement';

/** Entraînement tel que le voit un Pvt. */
export interface RecruitTrainingStep {
  id: string;
  name: string;
  recruitText: string;
  recruitPoints: string[];
}

/** Entraînement avec la fiche du Staff (onglets Cycle de formation et Informations). */
export interface TrainingStep extends RecruitTrainingStep {
  staffText: string;
  updatedAt: string;
}

export interface TrainingCycle<S extends RecruitTrainingStep = TrainingStep> {
  currentStepId: string | null;
  updatedAt: string | null;
  steps: S[];
}

/** Position de l'entraînement en cours dans le cycle (-1 : « En commencement »). */
export const currentStepIndex = (cycle: TrainingCycle<RecruitTrainingStep>) =>
  cycle.currentStepId ? cycle.steps.findIndex((s) => s.id === cycle.currentStepId) : -1;

export type AptitudeStatus = 'in_progress' | 'acquired';

export const APTITUDE_STATUS_LABELS: Record<AptitudeStatus, string> = {
  acquired: 'Acquise',
  in_progress: 'En cours d’acquisition',
};

export interface Aptitude {
  id: string;
  name: string;
}

/** Pvt évalué par le Staff Toccoa (aptitude absente : en cours d'acquisition). */
export interface Recruit {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  rank: { abbreviation: string; iconUrl?: string | null } | null;
  aptitudes: Record<string, AptitudeStatus>;
}

export interface MyProgression {
  cycle: TrainingCycle<RecruitTrainingStep>;
  aptitudes: (Aptitude & { status: AptitudeStatus })[];
}
