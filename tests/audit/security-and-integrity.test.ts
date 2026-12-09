import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addSavingsTransfer,
  computeUpdatedMovement,
  parseBackup,
  reconcileAccount,
} from '../../src/store/actions';
import * as dbModule from '../../src/store/db';
import {
  _setStateForTest,
  getPersistenceStatus,
  getState,
  onLocalWrite,
  patchMeta,
  putDocs,
} from '../../src/store/live';
import {
  applyPrivateProfileToState,
  PBKDF2_ITERATIONS,
  PRIVATE_DOC_COLS,
  PUBLIC_SANITIZED_LEGEND,
  sanitizeStateForPublic,
  serializePrivateProfile,
} from '../../src/store/privacy';
import { MAX_IMPORT_BYTES, normalizeState, SchemaError } from '../../src/store/schema';
import { seedList, seedOne } from '../../src/store/docs';
import { seedState } from '../../src/store/seed';
import { deviceFileName, GIST_FILE, loadConfig, saveConfig, type SyncConfig } from '../../src/sync/gist';
import { mergeStates } from '../../src/sync/merge';
import {
  fingerprint,
  MAX_OTHER_DEVICE_FILES,
  STALE_DEVICE_FILE_MS,
  syncNow,
} from '../../src/sync/sync';
import { defaultLegendPassport } from '../../src/data/career';
import { defaultDebts } from '../../src/data/finance';
import { defaultMilestones } from '../../src/data/plan';
import {
  DEFAULT_CARDS,
  DEFAULT_JP28_PROJECT,
  DEFAULT_JP_STAGES,
  DEFAULT_LISTS,
  DEFAULT_STUDY_SUBJECTS,
  DEFAULT_STUDY_TASKS,
  readUiData,
} from '../../src/ui/dash/data';
import { accountBalances, monthFlow } from '../../src/domain/selectors';
import type { AppEvent, AppState, DocRecord, Movement } from '../../src/domain/types';

function makeFullState(): AppState {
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
    ...seedOne(s, 'inbox', 'Личная ссылка https://example.com', 'seed'),
  ];
  for (const r of records) docs[r.id] = r;

  const ev1: AppEvent = {
    id: 'evt_old_1',
    t: '2026-12-01T10:00:00.000Z',
    tz: 'Europe/Moscow',
    day: '2026-12-01',
    type: 'shift',
    refs: { account: 'acc_card', movement: 'mov_seed_01' },
    data: { amt: 680_000, hours: 12 },
    by: 'dev_old',
  };

  return {
    ...s,
    events: { [ev1.id]: ev1 },
    docs,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  _setStateForTest(null);
});

describe('P1.1 — Публичная очистка: study, все приватные коллекции и журнал событий после синка', () => {
  it('очищает все приватные коллекции (включая study, studySubjects, lists) и не восстанавливает их и events после merge со старым remote', () => {
    const preSanitizeRemote = makeFullState();
    const sanitized = sanitizeStateForPublic(structuredClone(preSanitizeRemote), 'dev_clean');

    const uiSanitized = readUiData(sanitized);
    expect(uiSanitized.study).toHaveLength(0);
    expect(uiSanitized.studySubjects).toHaveLength(0);
    expect(uiSanitized.lists).toHaveLength(0);
    expect(uiSanitized.debts).toHaveLength(0);
    expect(uiSanitized.legend.arch).toBe(PUBLIC_SANITIZED_LEGEND.arch);
    expect(uiSanitized.inbox).toBe('');
    expect(Object.keys(sanitized.events)).toHaveLength(0);
    expect(sanitized.meta.eventsClearedAt).toBeDefined();

    // Проверка симметрии слияния в обе стороны: pre-sanitize remote не должен вернуть приватные данные
    for (const merged of [
      mergeStates(sanitized, preSanitizeRemote),
      mergeStates(preSanitizeRemote, sanitized),
    ]) {
      const ui = readUiData(merged);
      expect(ui.study).toHaveLength(0);
      expect(ui.studySubjects).toHaveLength(0);
      expect(ui.lists).toHaveLength(0);
      expect(ui.debts).toHaveLength(0);
      expect(ui.legend.arch).toBe(PUBLIC_SANITIZED_LEGEND.arch);
      expect(ui.inbox).toBe('');
      expect(Object.keys(merged.events)).toHaveLength(0);
      expect(merged.accounts['acc_card']?.opening).toBe(0);
      expect(Object.values(merged.movements).every((m) => m.del)).toBe(true);
      // Колоды обучения сохранены
      expect(ui.cards.filter((c) => c.deck === 'net').length).toBeGreaterThan(300);
      expect(ui.jpStages.length).toBe(7);
      // Все приватные коллекции (кроме legend и inbox) помечены del: true
      for (const rec of Object.values(merged.docs)) {
        if (PRIVATE_DOC_COLS.has(rec.col) && rec.col !== 'legend' && rec.col !== 'inbox') {
          expect(rec.del).toBe(true);
        }
      }
    }

    // Новое событие, созданное ПОСЛЕ очистки, сохраняется при слиянии
    const futureEvent: AppEvent = {
      id: 'evt_after_sanitize',
      t: '2099-01-01T00:00:00.000Z',
      tz: 'UTC',
      day: '2099-01-01',
      type: 'income',
      refs: { account: 'acc_card' },
      data: { amt: 100_000 },
      by: 'dev_clean',
    };
    const withNewEvent: AppState = {
      ...sanitized,
      events: { [futureEvent.id]: futureEvent },
    };
    const mergedFuture = mergeStates(withNewEvent, preSanitizeRemote);
    expect(Object.keys(mergedFuture.events)).toEqual(['evt_after_sanitize']);
  });
});

describe('P1.2 — Коммутативность mergeStates и полный канонический fingerprint', () => {
  it('mergeStates коммутативен и идемпотентен при равных v и u с разным payload и by', () => {
    const a = makeFullState();
    const b = structuredClone(a);

    a.accounts['acc_card'] = {
      ...a.accounts['acc_card']!,
      v: 5,
      u: '2026-12-05T12:00:00.000Z',
      by: 'dev_a',
      name: 'Карта А',
    };
    b.accounts['acc_card'] = {
      ...b.accounts['acc_card']!,
      v: 5,
      u: '2026-12-05T12:00:00.000Z',
      by: 'dev_b',
      name: 'Карта Б',
    };

    // Конфликт с одинаковым v, u И by, но разным payload
    a.movements['mov_seed_01'] = {
      ...a.movements['mov_seed_01']!,
      v: 3,
      u: '2026-12-05T12:00:00.000Z',
      by: 'same_dev',
      note: 'Заметка А',
    };
    b.movements['mov_seed_01'] = {
      ...b.movements['mov_seed_01']!,
      v: 3,
      u: '2026-12-05T12:00:00.000Z',
      by: 'same_dev',
      note: 'Заметка Я',
    };

    // Конфликт в meta с одинаковым asOf у курса и одинаковым u
    a.meta = {
      ...a.meta,
      u: '2026-12-05T12:00:00.000Z',
      monthlyExpenseLimit: 1_500_000,
      rates: [{ cur: 'JPY', asOf: '2026-12-05', rateMicro: 700_000 }],
    };
    b.meta = {
      ...b.meta,
      u: '2026-12-05T12:00:00.000Z',
      monthlyExpenseLimit: 1_800_000,
      rates: [{ cur: 'JPY', asOf: '2026-12-05', rateMicro: 720_000 }],
    };

    const ab = mergeStates(a, b);
    const ba = mergeStates(b, a);
    expect(fingerprint(ab)).toBe(fingerprint(ba));
    expect(ab).toEqual(ba);

    // Идемпотентность
    expect(fingerprint(mergeStates(ab, ab))).toBe(fingerprint(ab));
  });

  it('fingerprint замечает разницу payload при одинаковых v, u, del (и в записях, и в событиях)', () => {
    const a = makeFullState();
    const b = structuredClone(a);

    b.accounts['acc_card'] = {
      ...b.accounts['acc_card']!,
      name: 'Другое имя при тех же v/u/del',
    };
    expect(fingerprint(a)).not.toBe(fingerprint(b));

    const c = structuredClone(a);
    c.events['evt_old_1'] = {
      ...c.events['evt_old_1']!,
      data: { amt: 999_999, hours: 12 },
    };
    expect(fingerprint(a)).not.toBe(fingerprint(c));
  });
});

describe('P1.3 — Конкурентная запись в Gist без потери данных в окне гонки', () => {
  it('при пересечении двух клиентов между currentVersion и PATCH оба изменения сохраняются и сходятся', async () => {
    const base = makeFullState();
    const cfg: SyncConfig = { token: 'test-token', gistId: 'gist_race_1' };

    // Симулятор GitHub Gist с историей версий и per-file PATCH-семантикой
    let revNum = 1;
    const history: { version: string }[] = [{ version: `rev_${revNum}` }];
    const files: Record<string, { content: string; truncated: boolean; raw_url: string }> = {
      [GIST_FILE]: {
        content: JSON.stringify(base),
        truncated: false,
        raw_url: 'https://gist.githubusercontent.com/raw/state',
      },
    };

    // Барьер синхронизации: оба клиента завершают GET /commits (currentVersion) до первого PATCH
    let commitsSeen = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';

        if (url.endsWith(`/gists/${cfg.gistId}/commits?per_page=1`) && method === 'GET') {
          const snapshot = [{ version: history[0]!.version }];
          commitsSeen++;
          if (commitsSeen === 2) releaseBarrier();
          if (commitsSeen <= 2) await barrier;
          return new Response(JSON.stringify(snapshot), { status: 200 });
        }

        if (url.endsWith(`/gists/${cfg.gistId}`) && method === 'GET') {
          return new Response(
            JSON.stringify({
              id: cfg.gistId,
              history: [...history],
              files: structuredClone(files),
            }),
            { status: 200 },
          );
        }

        if (url.endsWith(`/gists/${cfg.gistId}`) && method === 'PATCH') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            files: Record<string, { content: string } | null>;
          };
          for (const [name, f] of Object.entries(body.files)) {
            if (f === null) {
              delete files[name];
              continue;
            }
            files[name] = {
              content: f.content,
              truncated: false,
              raw_url: `https://gist.githubusercontent.com/raw/${name}`,
            };
          }
          revNum++;
          history.unshift({ version: `rev_${revNum}` });
          return new Response(
            JSON.stringify({
              id: cfg.gistId,
              history: [...history],
              files: structuredClone(files),
            }),
            { status: 200 },
          );
        }

        return new Response('not found', { status: 404 });
      }),
    );

    // Клиент A и клиент B редактируют разные записи, стартуя с одной rev_1
    let stateA = structuredClone(base);
    stateA.docs['notes:note_a'] = {
      id: 'notes:note_a',
      col: 'notes',
      o: 1,
      data: { id: 'note_a', title: 'С устройства A', collection: 'Общее', body: 'A', updatedAt: 1 },
      v: 1,
      u: '2026-12-08T10:00:00.000Z',
      by: 'dev_a',
      del: false,
    };

    let stateB = structuredClone(base);
    stateB.docs['notes:note_b'] = {
      id: 'notes:note_b',
      col: 'notes',
      o: 2,
      data: { id: 'note_b', title: 'С устройства B', collection: 'Общее', body: 'B', updatedAt: 2 },
      v: 1,
      u: '2026-12-08T10:00:01.000Z',
      by: 'dev_b',
      del: false,
    };

    const syncNowMs = Date.now();
    const syncA = syncNow(cfg, {
      writerId: 'dev_a',
      retryDelayMs: 0,
      nowMs: syncNowMs,
      readLocal: async () => structuredClone(stateA),
      applyMerged: async (m) => {
        stateA = mergeStates(stateA, m);
        return 0;
      },
    });
    const syncB = syncNow(cfg, {
      writerId: 'dev_b',
      retryDelayMs: 0,
      nowMs: syncNowMs,
      readLocal: async () => structuredClone(stateB),
      applyMerged: async (m) => {
        stateB = mergeStates(stateB, m);
        return 0;
      },
    });

    await Promise.all([syncA, syncB]);

    // После гонки файлы обоих устройств существуют в Gist
    // Оба активных устройства сохраняют свои файлы, данные сошлись
    expect(files[deviceFileName('dev_a')]).toBeDefined();
    expect(files[deviceFileName('dev_b')]).toBeDefined();

    // Финальный синк клиента A подтягивает всё, что записал B
    await syncNow(cfg, {
      writerId: 'dev_a',
      retryDelayMs: 0,
      nowMs: syncNowMs + 1_000,
      readLocal: async () => structuredClone(stateA),
      applyMerged: async (m) => {
        stateA = mergeStates(stateA, m);
        return 0;
      },
    });

    // Ни одна запись не потеряна, состояния A, B и head сошлись
    expect(stateA.docs['notes:note_a']).toBeDefined();
    expect(stateA.docs['notes:note_b']).toBeDefined();
    expect(stateB.docs['notes:note_a']).toBeDefined();
    expect(stateB.docs['notes:note_b']).toBeDefined();
    expect(fingerprint(stateA)).toBe(fingerprint(stateB));

    const headState = parseBackup(files[GIST_FILE]!.content);
    expect(headState.docs['notes:note_a']).toBeDefined();
    expect(headState.docs['notes:note_b']).toBeDefined();

    // Нет пинг-понга между двумя свежими активными устройствами: повторный синк B и A без правок — no-op (pushed: false)
    const idleB = await syncNow(cfg, {
      writerId: 'dev_b',
      retryDelayMs: 0,
      nowMs: syncNowMs + 5 * 60_000,
      readLocal: async () => structuredClone(stateB),
      applyMerged: async (m) => {
        stateB = mergeStates(stateB, m);
        return 0;
      },
    });
    const idleA = await syncNow(cfg, {
      writerId: 'dev_a',
      retryDelayMs: 0,
      nowMs: syncNowMs + 6 * 60_000,
      readLocal: async () => structuredClone(stateA),
      applyMerged: async (m) => {
        stateA = mergeStates(stateA, m);
        return 0;
      },
    });
    expect(idleB.pushed).toBe(false);
    expect(idleA.pushed).toBe(false);
    expect(files[deviceFileName('dev_a')]).toBeDefined();
    expect(files[deviceFileName('dev_b')]).toBeDefined();

    // GC: если файл dev_a стал устаревшим (>14 дней) и уже поглощён head, синк dev_b удаляет его
    const gcRes = await syncNow(cfg, {
      writerId: 'dev_b',
      retryDelayMs: 0,
      nowMs: syncNowMs + STALE_DEVICE_FILE_MS + 60_000,
      readLocal: async () => structuredClone(stateB),
      applyMerged: async (m) => {
        stateB = mergeStates(stateB, m);
        return 0;
      },
    });
    expect(gcRes.pushed).toBe(true);
    const deviceFilesAfterStaleGc = Object.keys(files).filter((n) => n.startsWith('jp-los-dev-'));
    expect(deviceFilesAfterStaleGc).toEqual([deviceFileName('dev_b')]);

    // GC по лимиту: при сбросе кэша браузера и накоплении > MAX_OTHER_DEVICE_FILES файлов лишние чистятся
    for (let i = 1; i <= MAX_OTHER_DEVICE_FILES + 3; i++) {
      files[deviceFileName(`old_cache_${i}`)] = {
        content: JSON.stringify(base),
        truncated: false,
        raw_url: `https://gist.githubusercontent.com/raw/old_${i}`,
      };
    }
    await syncNow(cfg, {
      writerId: 'dev_b',
      retryDelayMs: 0,
      nowMs: syncNowMs + 10 * 60_000,
      readLocal: async () => structuredClone(stateB),
      applyMerged: async () => 0,
    });
    const remainingOthers = Object.keys(files).filter(
      (n) => n.startsWith('jp-los-dev-') && n !== deviceFileName('dev_b'),
    );
    expect(remainingOthers.length).toBeLessThanOrEqual(MAX_OTHER_DEVICE_FILES);
  });

  it('свежий gist с одной ревизией (history[1] отсутствует) синкается без ложного конфликта', async () => {
    const base = makeFullState();
    const cfg: SyncConfig = { token: 't', gistId: 'g_fresh' };
    const history = [{ version: 'v1' }];
    const files: Record<string, { content: string; truncated: boolean; raw_url: string }> = {
      [GIST_FILE]: { content: JSON.stringify(base), truncated: false, raw_url: 'r' },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.includes('/commits')) return new Response(JSON.stringify([history[0]]), { status: 200 });
        if (method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as { files: Record<string, { content: string }> };
          for (const [n, f] of Object.entries(body.files)) files[n] = { content: f.content, truncated: false, raw_url: n };
          // Ответ без родителя: имитация усечённой history
          return new Response(JSON.stringify({ id: cfg.gistId, history: [{ version: 'v2' }], files }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: cfg.gistId, history, files }), { status: 200 });
      }),
    );
    const res = await syncNow(cfg, {
      writerId: 'dev_x',
      retryDelayMs: 0,
      maxAttempts: 1,
      readLocal: async () => structuredClone(base),
      applyMerged: async () => 0,
    });
    expect(res.pushed).toBe(true);
    expect(files[deviceFileName('dev_x')]).toBeDefined();
  });
});

describe('P1.4 & P2.4 — Редактирование валютных операций, переводов и проверка курсов FX', () => {
  it('пересчитывает baseAmt для JPY-расхода по сохранённому историческому rateMicro', () => {
    const s = makeFullState();
    const jpyExpense: Movement = {
      id: 'mov_jpy_exp',
      v: 1,
      u: '2026-12-01T10:00:00.000Z',
      by: 'dev_1',
      del: false,
      kind: 'out',
      amt: 1_000, // ¥1 000
      cur: 'JPY',
      baseAmt: 65_000, // 650 ₽ при курсе 0.65
      rateMicro: 650_000,
      accountId: 'acc_copilka',
      toAccountId: null,
      toAmt: null,
      category: 'food-out',
      day: '2026-12-02',
      note: 'Рамен',
      refs: {},
    };
    s.movements[jpyExpense.id] = jpyExpense;

    const updated = computeUpdatedMovement(s, jpyExpense, { id: jpyExpense.id, amtMinor: 2_500 }, 'dev_1');
    expect(updated.amt).toBe(2_500);
    expect(updated.rateMicro).toBe(650_000);
    expect(updated.baseAmt).toBe(162_500); // 2500 * 0.65 = 1625 ₽ = 162_500 коп.

    const afterState: AppState = {
      ...s,
      movements: { ...s.movements, [updated.id]: updated },
    };
    expect(accountBalances(afterState).get('acc_copilka')).toBe(-2_500);
    // Расходы за 2026-12: mov_seed_03 (29_900) + обновлённый рамен (162_500)
    expect(monthFlow(afterState, '2026-12').spent).toBe(29_900 + 162_500);
  });

  it('при редактировании перевода RUB → JPY пропорционально пересчитывает toAmt или принимает явную сумму', () => {
    const s = makeFullState();
    const transfer: Movement = {
      id: 'mov_tr_jpy',
      v: 1,
      u: '2026-12-01T10:00:00.000Z',
      by: 'dev_1',
      del: false,
      kind: 'transfer',
      amt: 100_000, // 1 000 ₽
      cur: 'RUB',
      baseAmt: 100_000,
      rateMicro: 1_000_000,
      accountId: 'acc_card',
      toAccountId: 'acc_copilka',
      toAmt: 1_563, // ¥1 563
      category: 'transfer',
      day: '2026-12-02',
      note: '→ В копилку',
      refs: {},
    };
    s.movements[transfer.id] = transfer;

    // Изменили только сумму списания с 1 000 ₽ до 2 000 ₽ → зачисление удваивается до ¥3 126
    const scaled = computeUpdatedMovement(s, transfer, { id: transfer.id, amtMinor: 200_000 }, 'dev_1');
    expect(scaled.amt).toBe(200_000);
    expect(scaled.baseAmt).toBe(200_000);
    expect(scaled.toAmt).toBe(3_126);

    // Явное редактирование обеих сторон перевода
    const explicit = computeUpdatedMovement(
      s,
      transfer,
      { id: transfer.id, amtMinor: 200_000, toAmt: 3_000 },
      'dev_1',
    );
    expect(explicit.amt).toBe(200_000);
    expect(explicit.toAmt).toBe(3_000);

    // Редактирование только заметки не меняет toAmt
    const noteOnly = computeUpdatedMovement(s, transfer, { id: transfer.id, note: 'Обмен' }, 'dev_1');
    expect(noteOnly.toAmt).toBe(1_563);
  });

  it('отклоняет валютный перевод и сверку валютного счёта без заданного курса FX (без скрытых fallback)', async () => {
    const s = makeFullState();
    s.meta = { ...s.meta, rates: [] };

    await expect(
      addSavingsTransfer(s, { amtRubMinor: 100_000, day: '2026-12-02' }),
    ).rejects.toThrow(/Не задан курс JPY/);

    await expect(
      reconcileAccount(s, { accountId: 'acc_copilka', targetMinor: 50_000, day: '2026-12-02' }),
    ).rejects.toThrow(/Не задан курс JPY/);
  });
});

describe('P1.5 & P3 — Строгая валидация снимка (normalizeState) и forward-compat для docs', () => {
  it('отклоняет повреждённые meta, суммы, даты, битые ссылки на счета и опасные ключи', () => {
    const valid = makeFullState();

    // 1. Битый курс в meta.rates
    const badRates = structuredClone(valid);
    (badRates.meta.rates as unknown as unknown[]).push({ cur: 'JPY', asOf: '2026-02-29', rateMicro: 700_000 });
    expect(() => normalizeState(badRates, 'test')).toThrow(SchemaError);

    // 2. Нечисловая/дробная сумма
    const badAmt = structuredClone(valid);
    (badAmt.movements['mov_seed_01'] as unknown as Record<string, unknown>)['amt'] = 123.45;
    expect(() => normalizeState(badAmt, 'test')).toThrow(SchemaError);

    // 3. Ссылка на несуществующий счёт
    const badRef = structuredClone(valid);
    badRef.movements['mov_seed_01']!.accountId = 'acc_nonexistent';
    expect(() => normalizeState(badRef, 'test')).toThrow(SchemaError);

    // 4. Повреждённая известная коллекция docs (debts с нечисловым amtMinor)
    const badKnownDoc = structuredClone(valid);
    badKnownDoc.docs['debts:bad'] = {
      id: 'debts:bad',
      col: 'debts',
      o: 0,
      data: { id: 'bad', title: 'x', deadlineLabel: 'x', due: '2026-12-01', amtMinor: 'NaN', paid: false },
      v: 1,
      u: '2026-12-01T00:00:00.000Z',
      by: 'test',
      del: false,
    };
    // не валит синк, но и не попадает в UI
    expect(readUiData(normalizeState(badKnownDoc, 'test')).debts.some((d) => d.id === 'bad')).toBe(false);

    // 5. Опасный ключ __proto__
    const protoPayload = JSON.parse(
      `{"schemaVersion":2,"meta":${JSON.stringify(valid.meta)},"items":{},"containers":{},"rules":{},"accounts":{"__proto__":{}},"movements":{},"events":{},"docs":{}}`,
    ) as unknown;
    expect(() => normalizeState(protoPayload, 'test')).toThrow(SchemaError);

    // 6. Превышение лимита размера файла
    const oversized = 'x'.repeat(MAX_IMPORT_BYTES + 10);
    expect(() => parseBackup(oversized)).toThrow(SchemaError);
  });

  it('сохраняет неизвестные (более новые) коллекции docs без потерь', () => {
    const valid = makeFullState();
    valid.docs['futureWidget:main'] = {
      id: 'futureWidget:main',
      col: 'futureWidget',
      o: 0,
      data: { version: 99, arbitrary: [1, 2, 3] },
      v: 1,
      u: '2026-12-08T00:00:00.000Z',
      by: 'future_app',
      del: false,
    };
    const parsed = parseBackup(JSON.stringify(valid));
    expect(parsed.docs['futureWidget:main']?.data).toEqual({ version: 99, arbitrary: [1, 2, 3] });
  });
});

describe('P2.2 — KDF bounds, совместимость со 120k и сохранение пробелов в парольной фразе', () => {
  it('шифрует с 600 000 итераций по умолчанию, сохраняет пробелы в пароле и принимает старые 120k файлы', async () => {
    const full = makeFullState();
    const sanitized = sanitizeStateForPublic(full, 'test');

    // По умолчанию 600k итераций и пробелы по краям пароля НЕ обрезаются
    const encDefault = await serializePrivateProfile(full, ' secret-pass ');
    const parsedDefault = JSON.parse(encDefault) as { iterations: number };
    expect(parsedDefault.iterations).toBe(PBKDF2_ITERATIONS);
    expect(parsedDefault.iterations).toBe(600_000);

    // Без пробелов расшифровка должна упасть
    await expect(applyPrivateProfileToState(sanitized, encDefault, 'secret-pass')).rejects.toThrow();
    // С точными пробелами — успешно
    const restoredDefault = await applyPrivateProfileToState(sanitized, encDefault, ' secret-pass ');
    expect(restoredDefault.accounts['acc_debt']?.opening).toBe(-7_456_400);

    // Старый файл на 120k итераций продолжает расшифровываться
    const encLegacy = await serializePrivateProfile(full, 'legacy-pass', 120_000);
    const restoredLegacy = await applyPrivateProfileToState(sanitized, encLegacy, 'legacy-pass');
    expect(restoredLegacy.accounts['acc_debt']?.opening).toBe(-7_456_400);
  });

  it('отклоняет зашифрованный профиль с запредельным числом итераций, неверными salt/iv или битым Base64', async () => {
    const full = makeFullState();
    const sanitized = sanitizeStateForPublic(full, 'test');
    const enc = JSON.parse(await serializePrivateProfile(full, 'pass', 120_000)) as Record<string, unknown>;

    // DoS: 50 000 000 итераций
    await expect(
      applyPrivateProfileToState(sanitized, JSON.stringify({ ...enc, iterations: 50_000_000 }), 'pass'),
    ).rejects.toThrow(/Недопустимое число итераций KDF/);

    // Слишком слабый KDF: 1 000 итераций
    await expect(
      applyPrivateProfileToState(sanitized, JSON.stringify({ ...enc, iterations: 1_000 }), 'pass'),
    ).rejects.toThrow(/Недопустимое число итераций KDF/);

    // Неверная длина IV (не 12 байт)
    await expect(
      applyPrivateProfileToState(sanitized, JSON.stringify({ ...enc, ivB64: 'AAAA' }), 'pass'),
    ).rejects.toThrow(/Неверная длина IV/);

    // Неверная длина соли (не 16 байт)
    await expect(
      applyPrivateProfileToState(sanitized, JSON.stringify({ ...enc, saltB64: 'AAAA' }), 'pass'),
    ).rejects.toThrow(/Неверная длина соли/);

    // Невалидный Base64
    await expect(
      applyPrivateProfileToState(sanitized, JSON.stringify({ ...enc, cipherB64: 'not*base64!' }), 'pass'),
    ).rejects.toThrow(/Повреждённый Base64/);
  });
});

describe('P2.1, P2.3 & P3 — Хранение PAT, откат при сбое IndexedDB и устойчивость requestPersistence', () => {
  it('откатывает оптимистическую правку и сообщает ошибку при QuotaExceededError в putDocs и patchMeta', async () => {
    const initial = makeFullState();
    _setStateForTest(structuredClone(initial));

    const writeHook = vi.fn();
    const unsub = onLocalWrite(writeHook);

    const quotaErr = new DOMException('Quota exceeded', 'QuotaExceededError');
    vi.spyOn(dbModule, 'commitChange').mockRejectedValueOnce(quotaErr);
    vi.spyOn(dbModule, 'loadState').mockResolvedValueOnce(structuredClone(initial));

    const badDoc: DocRecord = {
      id: 'inbox:main',
      col: 'inbox',
      o: 0,
      data: 'Оптимистичная несохранённая правка',
      v: 99,
      u: '2026-12-08T12:00:00.000Z',
      by: 'dev_1',
      del: false,
    };

    await expect(putDocs([badDoc])).rejects.toThrow();
    expect(writeHook).not.toHaveBeenCalled();
    expect(getPersistenceStatus().ok).toBe(false);
    expect(getPersistenceStatus().error).toContain('QuotaExceededError');
    // Состояние в памяти откатилось к сохранённому
    expect(getState()?.docs['inbox:main']?.data).toBe('Личная ссылка https://example.com');

    // Аналогично для patchMeta
    vi.spyOn(dbModule, 'commitChange').mockRejectedValueOnce(new Error('Transaction aborted'));
    vi.spyOn(dbModule, 'loadState').mockResolvedValueOnce(structuredClone(initial));

    await expect(patchMeta({ monthlyExpenseLimit: 9_999_900 })).rejects.toThrow();
    expect(getPersistenceStatus().ok).toBe(false);
    expect(getState()?.meta.monthlyExpenseLimit).toBe(initial.meta.monthlyExpenseLimit);

    // Последующая успешная запись сбрасывает статус ошибки
    vi.spyOn(dbModule, 'commitChange').mockResolvedValueOnce(undefined);
    await patchMeta({ monthlyExpenseLimit: 2_000_000 });
    expect(getPersistenceStatus().ok).toBe(true);
    expect(getPersistenceStatus().error).toBeNull();
    expect(getState()?.meta.monthlyExpenseLimit).toBe(2_000_000);
    expect(writeHook).toHaveBeenCalledTimes(1);

    unsub();
  });

  it('requestPersistence перехватывает отказ браузера вместо unhandled rejection', async () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        storage: {
          persist: () => Promise.reject(new Error('Permission denied')),
        },
      },
    });
    try {
      await expect(dbModule.requestPersistence()).resolves.toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNav,
      });
    }
  });

  it('saveConfig/loadConfig поддерживают эфемерный режим sessionStorage и полностью очищают оба хранилища', () => {
    const makeStore = (): Storage => {
      const m = new Map<string, string>();
      return {
        get length() {
          return m.size;
        },
        clear: () => m.clear(),
        getItem: (k: string) => m.get(k) ?? null,
        key: (i: number) => [...m.keys()][i] ?? null,
        removeItem: (k: string) => {
          m.delete(k);
        },
        setItem: (k: string, v: string) => {
          m.set(k, v);
        },
      };
    };
    const sess = makeStore();
    const loc = makeStore();
    vi.stubGlobal('sessionStorage', sess);
    vi.stubGlobal('localStorage', loc);

    saveConfig({ token: 'tok_ephemeral', gistId: 'g1', ephemeral: true });
    expect(sess.length).toBe(1);
    expect(loc.length).toBe(0);
    expect(loadConfig()).toEqual({ token: 'tok_ephemeral', gistId: 'g1', ephemeral: true });

    saveConfig(null);
    expect(sess.length).toBe(0);
    expect(loc.length).toBe(0);
    expect(loadConfig()).toBeNull();
  });
});
