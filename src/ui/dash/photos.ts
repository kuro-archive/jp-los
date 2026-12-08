import type { CoverSlot, PosterSlot, SectionCoverSlot } from './model';

export function photoUrl(file: string): string {
  return `${import.meta.env.BASE_URL}bg/${file}`;
}

/** Обложки по умолчанию, пока пользователь не загрузил свои. */
export const DEFAULT_COVERS: Readonly<Record<CoverSlot, string>> = {
  banner: 'v4/01.jpg',
  finance: 'v4/finance.jpg',
  dotnet: 'v4/dotnet.jpg',
  japanese: 'v4/japanese.jpg',
  projects: 'v4/projects.jpg',
  study: 'v4/study.jpg',
  archive: 'v4/07.jpg',
  settings: 'v4/settings.jpg',
  folder_home: 'v4/01.jpg',
  folder_finance: 'v4/finance.jpg',
  folder_dotnet: 'v4/dotnet.jpg',
  folder_japanese: 'v4/japanese.jpg',
  folder_projects: 'v4/projects.jpg',
  folder_study: 'v4/study.jpg',
  folder_archive: 'v4/07.jpg',
  folder_settings: 'v4/settings.jpg',
};

/** A poster without its own upload follows the section's current cover. */
export const POSTER_BASE: Readonly<Record<PosterSlot, SectionCoverSlot>> = {
  folder_home: 'banner', folder_finance: 'finance', folder_dotnet: 'dotnet',
  folder_japanese: 'japanese', folder_projects: 'projects', folder_study: 'study',
  folder_archive: 'archive', folder_settings: 'settings',
};

/** Если файла нет, скрываем картинку, и под ней остаётся туманный градиент. */
export function hideBrokenImage(event: Event): void {
  const target = event.currentTarget;
  if (target instanceof HTMLElement) target.style.display = 'none';
}