export interface EditorProjectSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  clipCount: number;
}
export interface EditorProjectPayload {
  schemaVersion: 2;
  projectId: string;
  clips: import('./timeline').TimelineClip[];
  updatedAt: number;
}
export interface ProjectCatalog {
  schemaVersion: 1;
  activeProjectId: string;
  projects: EditorProjectSummary[];
}
export const PROJECT_CATALOG_KEY = '@cinecraft/projects-v1';
export const LEGACY_PROJECT_KEY = '@cinecraft/editor-project-v1';
export const projectStorageKey = (id: string) => `@cinecraft/project/${id}/v3`;
export const previousProjectStorageKey = (id: string) => `@cinecraft/project/${id}/v2`;

export function createProject(name: string, now = Date.now(), id = `project-${now}`): EditorProjectSummary {
  return {id, name: name.trim() || 'Untitled project', createdAt: now, updatedAt: now, clipCount: 0};
}
export function normalizeProjectName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 48) || 'Untitled project';
}
export function normalizeCatalog(value: unknown): ProjectCatalog | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<ProjectCatalog>;
  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.projects)) return null;
  const projects = candidate.projects.filter((p): p is EditorProjectSummary =>
    !!p && typeof p.id === 'string' && typeof p.name === 'string' &&
    Number.isFinite(p.createdAt) && Number.isFinite(p.updatedAt) &&
    Number.isFinite(p.clipCount));
  if (!projects.length) return null;
  const activeProjectId = projects.some(p => p.id === candidate.activeProjectId)
    ? candidate.activeProjectId! : projects[0].id;
  return {schemaVersion: 1, activeProjectId, projects};
}
export function renameProject(projects: EditorProjectSummary[], id: string, name: string, now = Date.now()) {
  return projects.map(p => p.id === id ? {...p, name: normalizeProjectName(name), updatedAt: now} : p);
}
export function removeProject(projects: EditorProjectSummary[], id: string) {
  return projects.filter(p => p.id !== id);
}
export function updateProjectSummary(projects: EditorProjectSummary[], id: string, clipCount: number, now = Date.now()) {
  return projects.map(p => p.id === id ? {...p, clipCount, updatedAt: now} : p);
}
