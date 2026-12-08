import { describe, expect, it } from 'vitest';
import { seedState } from '../../src/store/seed';
import {
  applyPrivateProfileToState,
  extractPrivateProfile,
  isEncryptedPrivateProfileText,
  PUBLIC_SANITIZED_LEGEND,
  sanitizeStateForPublic,
  serializePrivateProfile,
} from '../../src/store/privacy';
import {
  appendSnapshotList,
  MAX_PRE_PULL_SNAPSHOTS,
} from '../../src/sync/snapshots';
import {
  cleanAnkiField,
  parseJpAnkiDeck,
  parseNetAnkiDeck,
} from '../../src/ui/dash/ankiImport';
import {
  computeUiDiff,
  DEFAULT_CARDS,
  DEFAULT_JP28_PROJECT,
  DEFAULT_JP_STAGES,
  DEFAULT_LISTS,
  DEFAULT_STUDY_SUBJECTS,
  DEFAULT_STUDY_TASKS,
  readUiData,
} from '../../src/ui/dash/data';
import { searchEverything } from '../../src/ui/dash/globalSearch';
import { buildMoneyView } from '../../src/ui/dash/money';
import {
  addDebtScheduleItem,
  removeDebtScheduleItem,
  sortDebtsByDue,
  updateDebtScheduleItem,
} from '../../src/ui/dash/ops';
import { parseShareTargetSearch } from '../../src/ui/dash/shareTarget';
import { defaultLegendPassport } from '../../src/data/career';
import { defaultDebts } from '../../src/data/finance';
import { defaultMilestones } from '../../src/data/plan';
import { seedList, seedOne } from '../../src/store/docs';
import type { AppState, DocRecord } from '../../src/domain/types';
import type { DebtItem, UiData } from '../../src/ui/dash/data';

function buildFullState(): AppState {
  const s = seedState();
  const docs: Record<string, DocRecord> = {};
  const records = [
    ...seedList(s, 'cards', DEFAULT_CARDS, 'seed'),
    ...seedList(s, 'debts', defaultDebts, 'seed'),
    ...seedList(s, 'studySubjects', DEFAULT_STUDY_SUBJECTS, 'seed'),
    ...seedList(s, 'study', DEFAULT_STUDY_TASKS, 'seed'),
    ...seedList(s, 'projects', [DEFAULT_JP28_PROJECT], 'seed'),
    ...seedList(s, 'milestones', defaultMilestones, 'seed'),
    ...seedList(s, 'lists', DEFAULT_LISTS, 'seed'),
    ...seedList(s, 'jpStages', DEFAULT_JP_STAGES, 'seed'),
    ...seedOne(s, 'legend', defaultLegendPassport, 'seed'),
    ...seedOne(s, 'inbox', 'https://habr.com/ru/articles/dotnet10/', 'seed'),
  ];
  for (const r of records) docs[r.id] = r;
  return { ...s, docs };
}

describe('Приватный профиль (AES-256-GCM) и публичная очистка личных данных', () => {
  it('очищает чувствительные данные (легенду, долги, счета, блокнот), сохраняя колоды .NET и Японского', () => {
    const full = buildFullState();
    const sanitized = sanitizeStateForPublic(full, 'test');
    const ui = readUiData(sanitized);

    expect(ui.legend.arch).toBe(PUBLIC_SANITIZED_LEGEND.arch);
    expect(ui.debts.length).toBe(0);
    expect(ui.inbox).toBe('');
    expect(sanitized.accounts['acc_card']?.opening).toBe(0);
    expect(sanitized.accounts['acc_debt']?.opening).toBe(0);
    expect(Object.values(sanitized.movements).every((m) => m.del)).toBe(true);

    // Инженерная колода .NET (186 карт) и маршрут Японского не тронуты
    expect(ui.cards.filter((c) => c.deck === 'net').length).toBeGreaterThanOrEqual(186);
    expect(ui.jpStages.length).toBeGreaterThanOrEqual(4);
  });

  it('шифрует приватный профиль по паролю (PBKDF2 + AES-GCM) и восстанавливает поверх очищенного стейта', async () => {
    const full = buildFullState();
    const rawProfile = extractPrivateProfile(full);
    expect(Object.keys(rawProfile.docs).length).toBeGreaterThan(0);

    const encryptedJson = await serializePrivateProfile(full, 'tokyo-2028-secret');
    expect(isEncryptedPrivateProfileText(encryptedJson)).toBe(true);
    expect(encryptedJson).not.toContain('Nintendo Switch');
    expect(encryptedJson).not.toContain('WMS e-commerce');

    const sanitized = sanitizeStateForPublic(full, 'test');

    await expect(
      applyPrivateProfileToState(sanitized, encryptedJson, 'wrong-pass'),
    ).rejects.toThrow();

    const restored = await applyPrivateProfileToState(
      sanitized,
      encryptedJson,
      'tokyo-2028-secret',
    );
    const restoredUi = readUiData(restored);
    expect(restoredUi.legend.arch).toContain('WMS e-commerce');
    expect(restoredUi.debts.length).toBe(10);
    expect(restoredUi.inbox).toContain('habr.com');
    expect(restored.accounts['acc_debt']?.opening).toBe(-7_456_400);
  });
});

describe('Точки отката перед Pull из Gist (до 5 снимков)', () => {
  it('удерживает ровно 5 последних снимков в хронологическом порядке (новые сверху)', () => {
    const base = buildFullState();
    let list: ReturnType<typeof appendSnapshotList> = [];
    for (let i = 1; i <= 7; i++) {
      list = appendSnapshotList(
        list,
        base,
        `gist_rev_${i}`,
        `2026-12-0${i}T10:00:00.000Z`,
      );
    }
    expect(list.length).toBe(MAX_PRE_PULL_SNAPSHOTS);
    expect(list[0]?.gistVersion).toBe('gist_rev_7');
    expect(list[4]?.gistVersion).toBe('gist_rev_3');
    expect(list[0]?.docsCount).toBeGreaterThan(180);
  });
});

describe('Глобальный мгновенный поиск в Ctrl+K (searchEverything)', () => {
  it('одновременно находит карточки .NET, кейсы Code Review, Японский, заметки, задачи и списки', () => {
    const s = buildFullState();
    const extraNotes = computeUiDiff(
      s,
      'notes',
      [
        {
          id: 'n1',
          title: 'Конспект по MassTransit Outbox',
          body: 'Разница между Bus Outbox и Consumer Outbox в Postgres',
          collection: '.NET',
          updatedAt: 1700000000000,
          archived: false,
        },
      ],
      'test',
    );
    const extraTasks = computeUiDiff(
      s,
      'tasks',
      [{ id: 'task_jlpt', text: 'Распечатать анкету JLPT N5 на Верхнепортовую', done: false, due: '2027-03-23' }],
      'test',
    );
    const extraCards = computeUiDiff(
      s,
      'cards',
      [
        ...DEFAULT_CARDS,
        {
          id: 'jp_densha',
          deck: 'jp',
          front: '電車',
          back: 'でんしゃ · поезд',
          known: false,
          seen: 0,
        },
      ],
      'test',
    );
    for (const r of [...extraNotes, ...extraTasks, ...extraCards]) s.docs[r.id] = r;

    const data = readUiData(s);

    // 1. Поиск по Outbox находит и карточку .NET, и Code Review кейс, и Markdown-заметку
    const outboxHits = searchEverything(data, '?Outbox');
    const kinds = new Set(outboxHits.map((h) => h.kind));
    expect(kinds.has('net_card')).toBe(true);
    expect(kinds.has('code_review')).toBe(true);
    expect(kinds.has('note')).toBe(true);

    // 2. Поиск по японскому слову находит карточку 日本語
    const jpHits = searchEverything(data, '電車');
    expect(jpHits.some((h) => h.kind === 'jp_card' && h.target.section === 'japanese')).toBe(true);

    // 3. Поиск по задаче
    const taskHits = searchEverything(data, 'Верхнепортовую');
    expect(taskHits.some((h) => h.kind === 'task' && h.target.section === '')).toBe(true);

    // 4. Поиск по учебной задаче колледжа
    const studyHits = searchEverything(data, 'CRUD-сайт №1');
    expect(studyHits.some((h) => h.kind === 'study_task' && h.target.section === 'study')).toBe(true);
  });
});

describe('Мобильный Web Share Target и импорт колод Anki (.tsv / .txt)', () => {
  it('парсит параметры ?share_title=&share_text=&share_url= для Быстрого блокнота и очищает URL', () => {
    expect(parseShareTargetSearch('')).toBeNull();
    expect(parseShareTargetSearch('?utm_source=pwa')).toBeNull();

    const shared = parseShareTargetSearch(
      '?share_title=Middle+.NET+Remote&share_text=%D0%92%D0%B0%D0%BA%D0%B0%D0%BD%D1%81%D0%B8%D1%8F+%D0%B2+SaaS&share_url=https%3A%2F%2Ft.me%2Fdotnetru&keep=1',
    );
    expect(shared).not.toBeNull();
    expect(shared?.formattedLine).toBe(
      'Middle .NET Remote — Вакансия в SaaS — https://t.me/dotnetru',
    );
    expect(shared?.cleanSearch).toBe('?keep=1');
  });

  it('корректно разбирает стандартные экспорты Anki (.tsv/.txt) с Tab, директивами #separator и HTML', () => {
    expect(cleanAnkiField('<div>電車<br>[sound:densha.mp3]でんしゃ &amp; поезд</div>')).toBe(
      '電車 · でんしゃ & поезд',
    );

    const ankiJp = [
      '#separator:tab',
      '#html:true',
      '#deck:Kaishi 1.5k',
      '電車\t<div>でんしゃ<br>электричка</div> [sound:a.mp3]\tN5',
      '静か\tしずか\tтихий, спокойный\tN5_adj',
    ].join('\n');

    const jpCards = parseJpAnkiDeck(ankiJp);
    expect(jpCards).toEqual([
      { front: '電車', back: 'でんしゃ · электричка · N5' },
      { front: '静か', back: 'しずか · тихий, спокойный' },
    ]);

    const ankiNet = [
      '#separator:tab',
      '3\tЧем IMiddleware отличается от convention?\tАктивируется через DI на запрос',
      'Что делает AsNoTracking()?\tОтключает отслеживание в ChangeTracker\tБ4',
      'Span<T> vs Memory<T>\tSpan<T> — ref struct только на стеке\tdotnet_clr',
    ].join('\n');

    const netCards = parseNetAnkiDeck(ankiNet, 2);
    expect(netCards).toEqual([
      {
        block: 3,
        front: 'Чем IMiddleware отличается от convention?',
        back: 'Активируется через DI на запрос',
      },
      {
        block: 4,
        front: 'Что делает AsNoTracking()?',
        back: 'Отключает отслеживание в ChangeTracker',
      },
      {
        block: 2,
        front: 'Span<T> vs Memory<T>',
        back: 'Span<T> — ref struct только на стеке',
      },
    ]);
  });
});

describe('График долгов Т-Банк: авто-расчёт остатка долга и хронологическая сортировка', () => {
  it('автоматически пересчитывает Остаток долга и Чистый баланс при оплате, изменении, добавлении и удалении платежей', () => {
    let cur = buildFullState();
    const applyDebts = (updater: (prev: readonly DebtItem[]) => readonly DebtItem[]): void => {
      const ui = readUiData(cur);
      const next = updater(ui.debts);
      const diff = computeUiDiff(cur, 'debts', next as UiData['debts'], 'test');
      const nextDocs = { ...cur.docs };
      for (const r of diff) nextDocs[r.id] = r;
      cur = { ...cur, docs: nextDocs };
    };
    const fakeSet = <K extends keyof UiData>(
      key: K,
      updater: UiData[K] | ((prev: UiData[K]) => UiData[K]),
    ): void => {
      if (key !== 'debts') return;
      applyDebts((prev) =>
        typeof updater === 'function'
          ? (updater as unknown as (p: readonly DebtItem[]) => readonly DebtItem[])(prev)
          : (updater as unknown as readonly DebtItem[]),
      );
    };

    // 1. Исходный seed: 74 564 ₽ (7_456_400 коп.)
    const v0 = buildMoneyView(cur, '2026-12-01');
    expect(v0.balance.debtMinor).toBe(7_456_400);

    // 2. Оплата d1 (4 300 ₽) -> 70 264 ₽
    applyDebts((prev) => prev.map((d) => (d.id === 'd1' ? { ...d, paid: true } : d)));
    const v1 = buildMoneyView(cur, '2026-12-13');
    expect(v1.balance.debtMinor).toBe(7_026_400);

    // 3. Сценарий со скриншота: замена d3 (19 744 ₽) на новый платёж 25 043 ₽ от 09.01.2027
    // Без ручной «Сверки» остаток автоматически становится 70 264 - 19 744 + 25 043 = 75 563 ₽!
    removeDebtScheduleItem(fakeSet, 'd3');
    addDebtScheduleItem(fakeSet, 'Кредитка Т-Банк — грейс обязательный', '2027-01-09', 2_504_300);

    const v2 = buildMoneyView(cur, '2026-12-15');
    expect(v2.balance.debtMinor).toBe(7_556_300);
    expect(v2.balance.netMinor).toBe(
      v2.balance.cardMinor + v2.balance.savingsRubMinor - 7_556_300,
    );

    // 4. Редактирование платежа на лету пересчитывает остаток
    const added = readUiData(cur).debts.find((d) => d.amtMinor === 2_504_300);
    expect(added).toBeDefined();
    updateDebtScheduleItem(fakeSet, added!.id, { amtMinor: 2_004_300 });
    const v3 = buildMoneyView(cur, '2026-12-15');
    expect(v3.balance.debtMinor).toBe(7_056_300);
  });

  it('строго сортирует платежи в графике долгов по дате due (YYYY-MM-DD) по возрастанию', () => {
    let cur = buildFullState();
    const fakeSet = <K extends keyof UiData>(
      key: K,
      updater: UiData[K] | ((prev: UiData[K]) => UiData[K]),
    ): void => {
      if (key !== 'debts') return;
      const prev = readUiData(cur).debts;
      const next =
        typeof updater === 'function'
          ? (updater as unknown as (p: readonly DebtItem[]) => readonly DebtItem[])(prev)
          : (updater as unknown as readonly DebtItem[]);
      const diff = computeUiDiff(cur, 'debts', next as UiData['debts'], 'test');
      const nextDocs = { ...cur.docs };
      for (const r of diff) nextDocs[r.id] = r;
      cur = { ...cur, docs: nextDocs };
    };

    // Добавляем январский платёж 2027-01-09 в конец существующего графика (где есть май и июнь 2027)
    addDebtScheduleItem(fakeSet, 'Кредитка Т-Банк — грейс обязательный', '2027-01-09', 2_504_300);

    const debts = readUiData(cur).debts;
    const dues = debts.map((d) => d.due);
    const expectedSorted = [...dues].sort((a, b) => a.localeCompare(b));
    expect(dues).toEqual(expectedSorted);

    // Платёж 2027-01-09 стоит строго между декабрём 2026 и февралём 2027, а не после 2027-06-06
    const idxJan = debts.findIndex((d) => d.due === '2027-01-09' && d.amtMinor === 2_504_300);
    const idxJun = debts.findIndex((d) => d.due === '2027-06-06');
    expect(idxJan).toBeGreaterThan(0);
    expect(idxJan).toBeLessThan(idxJun);

    // sortDebtsByDue стабилен по id при одинаковых датах
    expect(
      sortDebtsByDue([
        { id: 'b', due: '2027-02-06' },
        { id: 'a', due: '2027-02-06' },
        { id: 'c', due: '2027-01-09' },
      ]).map((x) => x.id),
    ).toEqual(['c', 'a', 'b']);
  });
});

