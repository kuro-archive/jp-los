/* Автоизвлечено из _legacy/index.html (JP28). Учёба / Колледж СПО 09.02.07 и практика. */

import type { DayKey } from '../domain/types';

export interface StudySubjectSeed {
  readonly id: string;
  readonly title: string;
  readonly tag: string;
  readonly note: string;
}

export interface StudyTaskSeed {
  readonly id: string;
  readonly subjectId: string;
  readonly title: string;
  readonly done: boolean;
  readonly due: DayKey | null;
}

export const defaultSubjects: readonly StudySubjectSeed[] = [
  {
    id: 'subj_s21',
    title: 'Практика · Школа 21 (Алеутская, 65б)',
    tag: 'ПРАКТИКА',
    note: 'Peer-to-peer проверки, Live Code Review и мок-собесы в кампусе'
  },
  {
    id: 'subj_aspnet',
    title: 'Колледж · Веб-разработка (ASP.NET Core CRUD)',
    tag: 'СПО 09.02.07',
    note: 'Серия из 5 учебных CRUD-приложений на ASP.NET Core для закрытия семестра без хвостов (дек. 2026)'
  },
  {
    id: 'subj_diploma',
    title: 'Диплом СПО и последипломные каникулы (2028)',
    tag: 'ДИПЛОМ',
    note: '[Мир Б] Оформление ИУП со свободным посещением по справке с работы в Этапе 03 (апр–июл 2027), ВКР и заявление по ч.17 ст.59 ФЗ-273 до 15.05.2028'
  }
];

export const defaultTasks: readonly StudyTaskSeed[] = [
  {
    "id": "t0",
    "subjectId": "subj_s21",
    "title": "Практика в Школе 21 (Алеутская, 65б)",
    "done": false,
    "due": "2026-12-15"
  },
  {
    "id": "t1",
    "subjectId": "subj_aspnet",
    "title": "Колледж: CRUD-сайт №1 (ASP.NET Core)",
    "done": false,
    "due": "2026-12-25"
  },
  {
    "id": "t2",
    "subjectId": "subj_aspnet",
    "title": "Колледж: CRUD-сайт №2 (ASP.NET Core)",
    "done": false,
    "due": "2026-12-25"
  },
  {
    "id": "t3",
    "subjectId": "subj_aspnet",
    "title": "Колледж: CRUD-сайт №3 (ASP.NET Core)",
    "done": false,
    "due": "2026-12-25"
  },
  {
    "id": "t4",
    "subjectId": "subj_aspnet",
    "title": "Колледж: CRUD-сайт №4 (ASP.NET Core)",
    "done": false,
    "due": "2026-12-25"
  },
  {
    "id": "t5",
    "subjectId": "subj_aspnet",
    "title": "Колледж: CRUD-сайт №5 (ASP.NET Core)",
    "done": false,
    "due": "2026-12-25"
  }
];
