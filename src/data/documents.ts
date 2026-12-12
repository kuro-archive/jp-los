// ══════════════════════════════════════════════════════════════════════════════
// ПАКЕТ ДОКУМЕНТОВ CoE / ВИЗЫ / ЮРИДИЧЕСКОГО ЩИТА (JP28)
// Структурированный чек-лист от «Мира А / Мира Б» и СПО до первой недели в Японии.
// ══════════════════════════════════════════════════════════════════════════════

export type DocGroupId = 'shield' | 'coe' | 'exams' | 'visa' | 'arrival';
export type DocStatus = 'todo' | 'in_progress' | 'ready' | 'submitted';

export interface DocCheckItemSeed {
  readonly id: string;
  readonly group: DocGroupId;
  readonly title: string;
  readonly status: DocStatus;
  readonly windowHint: string;
  readonly validityHint: string;
  readonly worldRule: 'both' | 'world_b';
  readonly note: string;
}

export const DOC_GROUPS: ReadonlyArray<{
  readonly id: DocGroupId;
  readonly title: string;
  readonly subtitle: string;
}> = [
  { id: 'shield', title: 'Юр. щит и СПО', subtitle: '09.02.07, заграны и базовые документы' },
  { id: 'coe', title: 'Финансы и CoE', subtitle: 'Self-sponsorship ≥ ¥2 000 000 без ISA' },
  { id: 'exams', title: 'Экзамены JLPT / FE', subtitle: 'Сертификаты N5 → N4 → N3 и ITPEC FE' },
  { id: 'visa', title: 'Виза и воинский учёт', subtitle: 'Снятие с учёта, вклейка визы, вылет' },
  { id: 'arrival', title: 'Неделя 1 в Японии', subtitle: '区役所, страховка, SIM, счёт и байто' },
];

export const DOC_STATUS_LABELS: Readonly<Record<DocStatus, string>> = {
  todo: 'Не начат',
  in_progress: 'В работе',
  ready: 'Готов',
  submitted: 'Сдан',
};

export const DOC_CHECKLIST_SEED: readonly DocCheckItemSeed[] = [
  // ── 1. Юр. щит и СПО ──
  {
    id: 'doc_passport_1',
    group: 'shield',
    title: 'Биометрический загранпаспорт #1 (10 лет)',
    status: 'todo',
    windowHint: '2026 · заранее до подачи CoE',
    validityHint: 'Действует 10 лет',
    worldRule: 'both',
    note: 'Хранить скан разворота в зашифрованном облаке и на флешке.',
  },
  {
    id: 'doc_passport_2',
    group: 'shield',
    title: 'Второй биометрический загранпаспорт #2 (10 лет)',
    status: 'todo',
    windowHint: '2026 · в дополнение к первому',
    validityHint: 'Действует 10 лет',
    worldRule: 'both',
    note: 'Резервный паспорт на случай подачи визы или длительного пребывания.',
  },
  {
    id: 'doc_spo_diploma',
    group: 'shield',
    title: 'Диплом СПО 09.02.07 + приложение с оценками',
    status: 'todo',
    windowHint: 'Июнь 2027 · защита и выдача',
    validityHint: 'Бессрочный (требуется перевод на EN/JP)',
    worldRule: 'both',
    note: 'Ключевой документ образовательного бэкграунда для языковой школы и визы.',
  },
  {
    id: 'doc_spo_apostille',
    group: 'shield',
    title: 'Заверенный перевод диплома СПО + копия аттестата 11 кл.',
    status: 'todo',
    windowHint: 'Осень 2027 · до окна подачи CoE',
    validityHint: 'Уточнить требования выбранной школы',
    worldRule: 'both',
    note: 'Для CoE в ряде школ требуют последний диплом с переводом на английский или японский.',
  },

  // ── 2. Финансы и CoE (Self-sponsorship) ──
  {
    id: 'doc_coe_balance',
    group: 'coe',
    title: 'Справка об остатке ≥ ¥2 000 000 (в JPY / USD / RUB экв.)',
    status: 'todo',
    windowHint: 'Апр–Май 2028 · окно CoE на октябрь 2028',
    validityHint: 'Срок годности 30–90 дней на момент подачи',
    worldRule: 'both',
    note: 'Self-sponsorship без ISA и займов; желательно на английском с синей печатью.',
  },
  {
    id: 'doc_coe_statement_3y',
    group: 'coe',
    title: 'Выписка движения средств + НПД / 2-НДФЛ за 1–3 года',
    status: 'todo',
    windowHint: 'Мар–Апр 2028 · доказать легальность накоплений',
    validityHint: 'За последние 12–36 месяцев до подачи',
    worldRule: 'both',
    note: 'Иммиграционная служба Японии (ISA) проверяет происхождение средств и отсутствие резкого «залива» в последний день.',
  },
  {
    id: 'doc_coe_photo',
    group: 'coe',
    title: 'Фотографии 3×4 см (цифровые и бумажные, свежие)',
    status: 'todo',
    windowHint: 'Апр 2028 · перед отправкой пакета в школу',
    validityHint: 'Не старше 3 месяцев',
    worldRule: 'both',
    note: 'Белый фон, без бликов и головных уборов, строго по требованиям ISA.',
  },
  {
    id: 'doc_coe_reason',
    group: 'coe',
    title: 'Мотивационное письмо (Reason for Study · EN / JP)',
    status: 'todo',
    windowHint: 'Фев–Апр 2028 · согласовать с языковой школой',
    validityHint: 'Под конкретный набор (Октябрь 2028)',
    worldRule: 'both',
    note: 'Чёткая логика: 09.02.07 + опыт .NET → N3/N2 в школе → работа инженером в Японии.',
  },
  {
    id: 'doc_world_b_sponsor',
    group: 'coe',
    title: 'Резерв Мира Б: проверка санкционных ограничений банка для SWIFT/выписки',
    status: 'todo',
    windowHint: '2027–2028 · до финальной консолидации ¥2M',
    validityHint: 'Проверять за 6 мес. до окна CoE',
    worldRule: 'world_b',
    note: 'Оплата обучения (¥450k–¥850k) и справка должны приниматься японской школой без блокировки.',
  },

  // ── 3. Экзамены JLPT / ITPEC FE ──
  {
    id: 'doc_jlpt_n5_n4',
    group: 'exams',
    title: 'Сертификат JLPT N5 / N4 (или ≥ 150 ч подтверждённого обучения)',
    status: 'todo',
    windowHint: 'Дек 2026 (N5) / Июль–Дек 2027 (N4)',
    validityHint: 'Бессрочный (обязателен для визы языковой школы)',
    worldRule: 'both',
    note: 'ISA требует минимум уровень N5 (или NAT-TEST 5Q / J-TEST F) к моменту подачи CoE.',
  },
  {
    id: 'doc_jlpt_n3',
    group: 'exams',
    title: 'Сертификат JLPT N3 (боевой уровень к вылету)',
    status: 'todo',
    windowHint: 'Июль 2028 · финальная сдача до вылета',
    validityHint: 'Бессрочный',
    worldRule: 'both',
    note: 'Даёт свободу с байто и быстрый старт в школе без потери первого семестра.',
  },
  {
    id: 'doc_itpec_fe',
    group: 'exams',
    title: 'Экзамен ITPEC FE (Fundamental IT Engineer · путь без вуза)',
    status: 'todo',
    windowHint: 'Апр или Окт 2027–2028 · выезд в партнёрскую страну (напр. Монголия/Вьетнам)',
    validityHint: 'Бессрочный (приравнен к диплому бакалавра для Engineer Visa)',
    worldRule: 'world_b',
    note: 'Ключевой «Мир Б» ускоритель: позволяет претендовать на рабочую визу Engineer/Specialist in Humanities без 10 лет стажа и бакалавриата.',
  },

  // ── 4. Виза и воинский учёт ──
  {
    id: 'doc_coe_original',
    group: 'visa',
    title: 'Одобренный CoE (Certificate of Eligibility) от школы',
    status: 'todo',
    windowHint: 'Авг 2028 · выдача за ~5–6 недель до вылета',
    validityHint: 'Действует ровно 3 месяца с даты выдачи',
    worldRule: 'both',
    note: 'После получения CoE — оплата счёта школы и подача в посольство Японии.',
  },
  {
    id: 'doc_military_dereg',
    group: 'visa',
    title: 'Снятие с воинского учёта при выезде за пределы РФ > 6 мес.',
    status: 'todo',
    windowHint: 'Авг–Сен 2028 · за 2–3 недели до вылета (при наличии визы/билета)',
    validityHint: 'Подтверждается справкой/отметкой военкомата',
    worldRule: 'both',
    note: 'Подготовить заявление + копию визы/приглашения от школы + авиабилет.',
  },
  {
    id: 'doc_visa_sticker',
    group: 'visa',
    title: 'Виза в паспорт + авиабилет + резерв наличных иен (¥150k–¥250k)',
    status: 'todo',
    windowHint: 'Сен 2028 · за 2–4 недели до вылета',
    validityHint: 'Въезд до истечения срока CoE',
    worldRule: 'both',
    note: 'На первые 2–4 недели до открытия японского счёта и получения первой зарплаты.',
  },

  // ── 5. Неделя 1 в Японии ──
  {
    id: 'doc_zairyu_address',
    group: 'arrival',
    title: 'Карта резидента (在留カード) + регистрация адреса в 区役所',
    status: 'todo',
    windowHint: 'Дни 1–14 после прилёта (обязательно по закону)',
    validityHint: 'Штамп адреса на обороте 在留カード',
    worldRule: 'both',
    note: 'В аэропорту (Narita/Haneda/Kansai) сразу подать заявление на разрешение подработки (資格外活動許可 — 28 ч/нед).',
  },
  {
    id: 'doc_nhi_pension',
    group: 'arrival',
    title: 'Медстраховка (国民健康保険) + заявление на освобождение от пенсии (学生納付特例)',
    status: 'todo',
    windowHint: 'Дни 3–14 · в том же окне 区役所',
    validityHint: 'Продлевать льготу ежегодно',
    worldRule: 'both',
    note: 'Студенческая льгота позволяет легально не платить ~¥17 000/мес в пенсионный фонд во время учёбы.',
  },
  {
    id: 'doc_jp_sim_bank',
    group: 'arrival',
    title: 'Японский номер телефона (SIM) + счёт в Japan Post Bank (ゆうちょ銀行)',
    status: 'todo',
    windowHint: 'Недели 1–2 · после регистрации адреса',
    validityHint: 'Базовая инфраструктура для байто и аренды',
    worldRule: 'both',
    note: 'Потребуются 在留カード с адресом, студенческий билет и (желательно) ханко/подпись.',
  },
];
