import type { CoverSlot, PosterSlot, SectionCoverSlot } from './model';

export function photoUrl(file: string): string {
  return `${import.meta.env.BASE_URL}bg/${file}`;
}

/** Обложки по умолчанию, пока пользователь не загрузил свои. */
export const DEFAULT_COVERS: Readonly<Record<CoverSlot, string>> = {
  banner: '01.jpg',
  finance: '02.jpg',
  dotnet: '03.jpg',
  japanese: '04.jpg',
  projects: '05.jpg',
  study: '06.jpg',
  archive: '07.jpg',
  settings: '08.jpg',
  folder_home: '01.jpg',
  folder_finance: '02.jpg',
  folder_dotnet: '03.jpg',
  folder_japanese: '04.jpg',
  folder_projects: '05.jpg',
  folder_study: '06.jpg',
  folder_archive: '07.jpg',
  folder_settings: '08.jpg',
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