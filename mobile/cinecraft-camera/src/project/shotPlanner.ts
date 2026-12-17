export interface ShotCard {
  id: string;
  scene: string;
  shot: string;
  description: string;
  lens: string;
  movement: string;
  frameRate: number;
  status: 'planned' | 'captured' | 'select';
  notes: string;
}
export interface ProductionSlate {
  projectTitle: string;
  director: string;
  cameraOperator: string;
  location: string;
  date: string;
  scene: string;
  take: string;
  notes: string;
}
export function createShotCard(partial: Partial<ShotCard> = {}): ShotCard {
  return {
    id: `shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    scene: '01', shot: '01', description: '', lens: '1×', movement: 'Static',
    frameRate: 24, status: 'planned', notes: '', ...partial,
  };
}
