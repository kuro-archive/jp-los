/* Доменные типы Life OS. Единственный источник правды о форме данных.
 * Словарь категорий здесь же: это часть модели, а не UI. */

/** Бизнес-дата в локальном часовом поясе пользователя: 'YYYY-MM-DD'. Сравнивается лексикографически. */
export type DayKey = string;
/** Момент времени в UTC, ISO-8601 с миллисекундами. */
export type Iso = string;
/** ULID с префиксом: itm_, con_, rul_, acc_, mov_, evt_ */
export type RecordId = string;

export type Currency = 'RUB' | 'JPY' | 'USD' | 'EUR';
export type Energy = 'low' | 'mid' | 'high';

export interface Versioned {
  id: RecordId;
  /** Номер ревизии, растёт при каждом изменении. */
  v: number;
  /** Время последнего изменения, UTC. */
  u: Iso;
  /** Идентификатор устройства, которое внесло изменение. */
  by: string;
  /** Tombstone: запись удалена, но хранится для синхронизации. */
  del: boolean;
}

export const EXPENSE_CATEGORIES = ['groceries', 'food-out', 'transport', 'health', 'other'] as const;
export const INCOME_CATEGORIES = ['shift', 'other-income'] as const;


export const CATEGORY_TITLES = {
  groceries: 'Продукты',
  'food-out': 'Еда вне дома',
  transport: 'Транспорт',
  other: 'Прочее',
  shift: 'Смена',
  'other-income': 'Доход',
  'debt-payment': 'Платёж по долгу',
  transfer: 'Перевод',
  correction: 'Сверка',
  health: 'Здоровье',
} as const;

export type CategoryId = keyof typeof CATEGORY_TITLES;
export type ExpenseCategoryId = (typeof EXPENSE_CATEGORIES)[number];
export type IncomeCategoryId = (typeof INCOME_CATEGORIES)[number];

/* ---------- Item ---------- */

export type ItemKind = 'task' | 'note' | 'card' | 'entry' | 'wish';
export type ItemStatus = 'inbox' | 'open' | 'done' | 'dropped' | 'later';

export interface Price {
  amt: number;
  cur: Currency;
}

/** Состояние интервального повторения карточки. */
export interface SrsState {
  box: number;
  due: DayKey;
}

export interface Item extends Versioned {
  kind: ItemKind;
  status: ItemStatus;
  title: string;
  /** Markdown-lite: текст, чеклисты, ссылки, моноблок для сниппетов. Без вложений. */
  body: string;
  /** Запланировано на день. */
  when: DayKey | null;
  /** Жёсткий срок. */
  due: DayKey | null;
  /** Оценка в минутах. */
  est: number | null;
  energy: Energy | null;
  important: boolean;
  containerId: RecordId | null;
  stageId: RecordId | null;
  tags: string[];
  /** Для kind = wish. */
  price: Price | null;
  /** Для kind = wish: до этого момента покупка в карантине. */
  quarantineUntil: Iso | null;
  /** Для kind = card. */
  srs: SrsState | null;
  /** Ключ вхождения Rule: идемпотентность материализации. */
  occurrenceKey: string | null;
  /** Сколько раз дело переносилось на следующий день. */
  carried: number;
  /** День, когда задача отмечена выполненной. */
  doneDay: DayKey | null;
}

/* ---------- Container ---------- */

export type ContainerKind = 'project' | 'deck' | 'counter' | 'list';
export type ContainerView = 'list' | 'cards' | 'table';

export interface Stage {
  id: RecordId;
  title: string;
  due: DayKey | null;
  done: boolean;
}

export interface FieldDef {
  key: string;
  title: string;
  type: 'text' | 'number' | 'date' | 'select';
  options: string[];
}

export interface Container extends Versioned {
  kind: ContainerKind;
  title: string;
  /** Плоский тег для быстрой привязки из захвата: #net → контейнер с tag 'net'. */
  tag: string | null;
  view: ContainerView;
  stages: Stage[];
  schema: FieldDef[];
  unit: string | null;
  goal: number | null;
  archivedAt: Iso | null;
}

/* ---------- Rule ---------- */

/** weekdays: ISO, 1 = пн … 7 = вс. */
export type Schedule =
  | { kind: 'interval'; everyDays: number; anchor: DayKey }
  | { kind: 'weekly'; weekdays: number[] }
  | { kind: 'monthly'; day: number }
  | { kind: 'cycle'; on: number; off: number; anchor: DayKey };

export type RuleTemplate =
  | {
      make: 'item';
      itemKind: ItemKind;
      title: string;
      containerId: RecordId | null;
      est: number | null;
    }
  | {
      make: 'movement';
      kind: 'out' | 'in' | 'transfer';
      amt: number;
      cur: Currency;
      accountId: RecordId;
      toAccountId: RecordId | null;
      toAmt: number | null;
      category: CategoryId;
    };

export interface Rule extends Versioned {
  schedule: Schedule;
  /** За сколько дней до срока создавать запись. */
  leadDays: number;
  template: RuleTemplate;
  /** Следующий срок, который ещё не материализован. */
  next: DayKey | null;
}

/* ---------- Account / Movement ---------- */

export type AccountKind = 'asset' | 'savings' | 'liability';

export interface AccountGoal {
  target: number;
  date: DayKey | null;
}

/**
 * Баланс счёта хранится знаковым:
 * - asset / savings: положительный, это деньги;
 * - liability: отрицательный, это долг (opening = -7456400 для 74 564 ₽).
 * Тогда Чистый баланс = сумма всех балансов в базовой валюте.
 */
export interface Account extends Versioned {
  name: string;
  kind: AccountKind;
  cur: Currency;
  /** Минорные единицы валюты счёта. */
  opening: number;
  anchor: { day: DayKey; amt: number } | null;
  goal: AccountGoal | null;
}

export type MovementKind = 'in' | 'out' | 'transfer' | 'correction';

export interface Refs {
  rule?: RecordId;
  item?: RecordId;
  container?: RecordId;
  account?: RecordId;
  movement?: RecordId;
  stage?: RecordId;
}

export interface Movement extends Versioned {
  /**
   * amt — модуль в валюте счёта. Знак задаёт kind.
   * Для correction amt знаковый: положительный — прибавить, отрицательный — вычесть.
   */
  kind: MovementKind;
  amt: number;
  cur: Currency;
  /** Снимок в RUB (минорные) на дату операции. Не меняется при смене курса. */
  baseAmt: number;
  /** Курс, которым получен baseAmt. null для RUB. */
  rateMicro: number | null;
  accountId: RecordId;
  toAccountId: RecordId | null;
  /** Сумма зачисления в валюте toAccount. null означает «равна amt». */
  toAmt: number | null;
  category: CategoryId;
  day: DayKey;
  note: string;
  refs: Refs;
}

/* ---------- Event ---------- */

export type EventType =
  | 'shift'
  | 'expense'
  | 'income'
  | 'transfer'
  | 'correction'
  | 'debt.paid'
  | 'reconcile'
  | 'item.created'
  | 'item.done'
  | 'item.postponed'
  | 'item.dropped'
  | 'focus.session'
  | 'review'
  | 'wish.bought'
  | 'wish.saved'
  | 'rule.materialized'
  | 'captured.converted'
  | 'sync.overwritten';

export type EventData = Record<string, string | number | boolean | null>;

/** Неизменяемый факт. Пишется только добавлением, не редактируется. */
export interface AppEvent {
  id: RecordId;
  t: Iso;
  tz: string;
  day: DayKey;
  type: EventType;
  refs: Refs;
  data: EventData;
  by: string;
}

/* ---------- Doc: универсальная запись интерфейсного слоя ---------- */

/**
 * Синхронизируемый документ произвольной коллекции: задачи, колоды, проекты, заметки,
 * ритм дня, блокнот и всё, что появится позже. id = `${col}:${ключ}`.
 * data хранится как есть и проверяется guard-функцией коллекции при чтении,
 * поэтому записи неизвестных (более новых) коллекций переживают синк без потерь.
 */
export interface DocRecord extends Versioned {
  /** Имя коллекции: 'tasks', 'cards', 'habits' … */
  col: string;
  /** Порядок внутри коллекции. Назначается при создании и дальше не меняется сам. */
  o: number;
  data: unknown;
}

/* ---------- Meta / State ---------- */

export interface RateRecord {
  cur: Exclude<Currency, 'RUB'>;
  asOf: DayKey;
  /** RUB за 1 единицу валюты × 10⁶. 0,58 ₽/¥ → 580000. */
  rateMicro: number;
}

export interface Meta {
  baseCur: 'RUB';
  /** История курсов. Актуальный курс — запись с наибольшим asOf. */
  rates: RateRecord[];
  /** Месячный лимит расходов в минорных единицах RUB. */
  monthlyExpenseLimit: number;
  createdAt: Iso;
  /** Время последней правки скалярных полей. При синке побеждает более поздняя. */
  u?: Iso;
  /** Порог очистки журнала событий (UTC ISO): события с t <= eventsClearedAt не восстанавливаются при слиянии. */
  eventsClearedAt?: Iso;
}

/** 1 — только деньги. 2 — добавлены docs (все остальные данные приложения). */
export const SCHEMA_VERSION = 2;

export interface AppState {
  schemaVersion: number;
  meta: Meta;
  items: Record<RecordId, Item>;
  containers: Record<RecordId, Container>;
  rules: Record<RecordId, Rule>;
  accounts: Record<RecordId, Account>;
  movements: Record<RecordId, Movement>;
  events: Record<RecordId, AppEvent>;
  docs: Record<RecordId, DocRecord>;
}