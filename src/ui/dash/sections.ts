import type { SectionId } from './model';

export interface SectionMeta {
  readonly id: SectionId;
  readonly mark: string;
  readonly title: string;
}

export const SECTION_META: Readonly<Record<SectionId, SectionMeta>> = {
  finance: { id: 'finance', mark: '金', title: 'Финансы' },
  dotnet: { id: 'dotnet', mark: '技', title: 'Middle .NET' },
  japanese: { id: 'japanese', mark: '語', title: 'Японский' },
  projects: { id: 'projects', mark: '道', title: 'Проекты и план' },
  study: { id: 'study', mark: '学', title: 'Учёба' },
  archive: { id: 'archive', mark: '庫', title: 'Списки и архив' },
};

export const SECTIONS: readonly SectionMeta[] = [
  SECTION_META.finance,
  SECTION_META.dotnet,
  SECTION_META.japanese,
  SECTION_META.projects,
  SECTION_META.study,
  SECTION_META.archive,
];