// ══════════════════════════════════════════════════════════════════════════════
// ОФЛАЙН-КУРС ITPEC FE (ВИЗОВЫЙ КЛЮЧ 技人国 БЕЗ БАКАЛАВРИАТА) + ПРАКТИКУМ СПО / ШКОЛА 21
// 7 доменов ITPEC FE, пробный экзамен (порог 60%), 5 CRUD-проектов СПО и план Школы 21.
// ══════════════════════════════════════════════════════════════════════════════

export interface ItpecDomain {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly weightHint: string;
  readonly keyFormulas: readonly string[];
  readonly summary: string;
  readonly workedExample: string;
}

export interface ItpecExamQuestion {
  readonly id: string;
  readonly domainId: string;
  readonly prompt: string;
  readonly options: readonly [string, string, string, string];
  readonly answerIndex: 0 | 1 | 2 | 3;
  readonly explanation: string;
}

export interface SpoCrudManual {
  readonly id: string;
  readonly title: string;
  readonly tech: string;
  readonly goal: string;
  readonly steps: readonly string[];
}

export interface CollegeChecklistItem {
  readonly id: string;
  readonly group: 's21' | 'diploma';
  readonly title: string;
  readonly detail: string;
}

export const ITPEC_DOMAINS: readonly ItpecDomain[] = [
  {
    id: 'itpec_01',
    code: 'D1',
    title: 'Системы счисления, логика и вероятность',
    weightHint: '~14% экзамена',
    summary: 'Двоичная/шестнадцатеричная арифметика, дополнительный код (Two\'s Complement), IEEE 754, законы де Моргана и формула Байеса.',
    keyFormulas: [
      'Two\'s Complement (−X): инвертировать все биты X и прибавить 1',
      'Законы де Моргана: NOT(A AND B) = (NOT A) OR (NOT B)',
      'Последовательная надёжность: R = R1 × R2; параллельная: R = 1 − (1−R1)(1−R2)',
    ],
    workedExample: 'Задача: Два сервера с надёжностью 0.9 работают параллельно. Общая надёжность = 1 − (1−0.9)×(1−0.9) = 1 − 0.01 = 0.99 (99%).',
  },
  {
    id: 'itpec_02',
    code: 'D2',
    title: 'Алгоритмы, структуры данных и сложность',
    weightHint: '~18% экзамена (основа Subject B)',
    summary: 'Стек/очередь, деревья (BST, обходы Pre/In/Post-order), хэш-таблицы, сортировки (Merge/Quick/Heap), бинарный поиск и рекурсия.',
    keyFormulas: [
      'Бинарный поиск: O(log n) — массив обязан быть отсортирован',
      'Merge Sort / Heap Sort: всегда O(n log n); Quick Sort: ср. O(n log n), худш. O(n²)',
      'In-order обход BST (Left → Root → Right) всегда выдаёт отсортированную последовательность',
    ],
    workedExample: 'Задача: Сколько максимум сравнений нужно бинарному поиску в массиве из 1000 элементов? ⌈log₂(1000)⌉ = 10 (так как 2¹⁰ = 1024).',
  },
  {
    id: 'itpec_03',
    code: 'D3',
    title: 'Архитектура ЭВМ, CPU, Память и ОС',
    weightHint: '~14% экзамена',
    summary: 'Конвейер CPU, кэш L1/L2/L3 (Hit Ratio), виртуальная память (Paging/LRU), планировщик (Round Robin), мьютексы, семафоры и Deadlock.',
    keyFormulas: [
      'Эффективное время доступа (EAT) = h × T_cache + (1 − h) × T_ram',
      '4 условия Коффмана для Deadlock: Mutual Exclusion, Hold & Wait, No Preemption, Circular Wait',
      '1 MIPS = 1 млн инструкций в секунду; CPI = циклов на инструкцию',
    ],
    workedExample: 'Задача: Cache hit = 90%, доступ к кэшу = 10 нс, к RAM = 100 нс. EAT = 0.9×10 + 0.1×100 = 9 + 10 = 19 нс.',
  },
  {
    id: 'itpec_04',
    code: 'D4',
    title: 'Сети TCP/IP, CIDR-подсети, DNS и HTTP',
    weightHint: '~14% экзамена',
    summary: 'Модель OSI (7 уровней), IPv4/маски подсетей, маршрутизация, TCP 3-way handshake vs UDP, NAT, DNS и HTTPS/TLS.',
    keyFormulas: [
      'Число хостов в подсети /N = 2^(32−N) − 2 (минус адрес сети и broadcast)',
      'Уровни OSI: L2 MAC/Switch, L3 IP/Router, L4 TCP/UDP, L7 HTTP/DNS',
      'Порты: HTTP 80, HTTPS 443, SSH 22, DNS 53, PostgreSQL 5432',
    ],
    workedExample: 'Задача: Сколько доступных IP-адресов для хостов в подсети 192.168.10.0/26? 32 − 26 = 6 бит → 2⁶ − 2 = 62 хоста.',
  },
  {
    id: 'itpec_05',
    code: 'D5',
    title: 'Базы данных, Нормализация (1NF–3NF) и SQL',
    weightHint: '~14% экзамена',
    summary: 'ER-диаграммы, нормальные формы (1NF–3NF), SQL GROUP BY / HAVING / JOIN, транзакции ACID, 2PL и уровни изоляции.',
    keyFormulas: [
      '1NF: атомарные значения; 2NF: нет частичной зависимости от составного ключа; 3NF: нет транзитивных зависимостей неключевых полей',
      'Порядок выполнения SQL: FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY',
      'ACID: Atomicity, Consistency, Isolation, Durability',
    ],
    workedExample: 'Задача: WHERE фильтрует строки ДО группировки, а HAVING фильтрует уже сгруппированные агрегаты (например HAVING COUNT(*) > 5).',
  },
  {
    id: 'itpec_06',
    code: 'D6',
    title: 'Информационная безопасность и криптография',
    weightHint: '~14% экзамена (очень важно в Subject B)',
    summary: 'Симметричное (AES) vs асимметричное (RSA) шифрование, ЭЦП, PKI/сертификаты, SQLi, XSS, CSRF и управление рисками.',
    keyFormulas: [
      'Шифрование (конфиденциальность): шифруем ПУБЛИЧНЫМ ключом получателя → он расшифровывает ПРИВАТНЫМ',
      'Цифровая подпись (подлинность/целостность): подписываем хэш своим ПРИВАТНЫМ ключом → проверяют ПУБЛИЧНЫМ',
      'Защита: SQLi → параметризованные запросы; XSS → экранирование + CSP; CSRF → SameSite + CSRF-токен',
    ],
    workedExample: 'Задача: В HTTPS асимметричная криптография (RSA/ECDHE) используется при рукопожатии для обмена общим сессионным ключом, а сам трафик шифруется быстрым симметричным AES.',
  },
  {
    id: 'itpec_07',
    code: 'D7',
    title: 'Управление проектами (PERT/CPM), тесты и бизнес',
    weightHint: '~12% экзамена',
    summary: 'Сетевой график PERT и критический путь (CPM), метод освоенного объёма (EVM: SPI/CPI), Black-box/White-box тестирование и точка безубыточности.',
    keyFormulas: [
      'Критический путь = самая ДЛИННАЯ цепочка задач от старта до финиша (запас = 0)',
      'EVM: CPI = EV / AC (>1 хорошо — экономия), SPI = EV / PV (>1 хорошо — опережение)',
      'Точка безубыточности (шт.) = Постоянные затраты / (Цена − Переменные затраты на единицу)',
    ],
    workedExample: 'Задача: Постоянные затраты 600 000 ¥, цена 1000 ¥, переменные 400 ¥. Маржа = 600 ¥ → безубыточность = 600 000 / 600 = 1000 ед.',
  },
];

export const ITPEC_EXAM_QUESTIONS: readonly ItpecExamQuestion[] = [
  {
    id: 'fe_01',
    domainId: 'itpec_01',
    prompt: 'Как представляется число −5 в 8-битном дополнительном коде (Two\'s Complement)?',
    options: ['10000101', '11111010', '11111011', '00000101'],
    answerIndex: 2,
    explanation: '+5 = 00000101 → инверсия = 11111010 → +1 = 11111011.',
  },
  {
    id: 'fe_02',
    domainId: 'itpec_01',
    prompt: 'Система состоит из двух параллельных узлов с надёжностью 0.8 каждый. Какова общая надёжность системы?',
    options: ['0.64', '0.80', '0.96', '0.99'],
    answerIndex: 2,
    explanation: 'R = 1 − (1 − 0.8) × (1 − 0.8) = 1 − 0.04 = 0.96.',
  },
  {
    id: 'fe_03',
    domainId: 'itpec_01',
    prompt: 'Чему эквивалентно логическое выражение NOT(A OR B) по закону де Моргана?',
    options: ['(NOT A) OR (NOT B)', '(NOT A) AND (NOT B)', 'A AND (NOT B)', 'NOT(A AND B)'],
    answerIndex: 1,
    explanation: 'Отрицание дизъюнкции равно конъюнкции отрицаний: (NOT A) AND (NOT B).',
  },
  {
    id: 'fe_04',
    domainId: 'itpec_02',
    prompt: 'Какой обход бинарного дерева поиска (BST) всегда возвращает элементы в порядке возрастания?',
    options: ['Pre-order (Корень-Л-П)', 'In-order (Л-Корень-П)', 'Post-order (Л-П-Корень)', 'BFS (в ширину)'],
    answerIndex: 1,
    explanation: 'In-order (Left → Root → Right) для BST всегда обходит ключи строго по возрастанию.',
  },
  {
    id: 'fe_05',
    domainId: 'itpec_02',
    prompt: 'Какова худшая временная сложность алгоритма Quick Sort при неудачном выборе опорного элемента?',
    options: ['O(n)', 'O(n log n)', 'O(n²)', 'O(log n)'],
    answerIndex: 2,
    explanation: 'В худшем случае (например, уже отсортированный массив и опорный первый элемент) Quick Sort деградирует до O(n²).',
  },
  {
    id: 'fe_06',
    domainId: 'itpec_02',
    prompt: 'Какая структура данных работает по принципу LIFO (Last In, First Out) и используется для стека вызовов функций?',
    options: ['Очередь (Queue)', 'Стек (Stack)', 'Связный список', 'Хэш-таблица'],
    answerIndex: 1,
    explanation: 'Стек (Stack) — LIFO: последний добавленный элемент извлекается первым.',
  },
  {
    id: 'fe_07',
    domainId: 'itpec_03',
    prompt: 'Вероятность попадания в кэш CPU составляет 80%. Доступ к кэшу — 20 нс, к ОЗУ — 120 нс. Чему равно среднее время доступа?',
    options: ['40 нс', '50 нс', '70 нс', '100 нс'],
    answerIndex: 0,
    explanation: 'EAT = 0.8 × 20 + 0.2 × 120 = 16 + 24 = 40 нс.',
  },
  {
    id: 'fe_08',
    domainId: 'itpec_03',
    prompt: 'Что означает алгоритм замещения страниц LRU (Least Recently Used) в виртуальной памяти?',
    options: ['Выгружает самую новую страницу', 'Выгружает страницу, к которой дольше всего не обращались', 'Выгружает случайную страницу', 'Выгружает самую маленькую страницу'],
    answerIndex: 1,
    explanation: 'LRU вытесняет из RAM страницу, которая не использовалась дольше остальных.',
  },
  {
    id: 'fe_09',
    domainId: 'itpec_03',
    prompt: 'Какой метод планирования процессов выдаёт каждому процессу фиксированный квант времени по кругу?',
    options: ['Shortest Job First', 'Round Robin', 'FIFO без вытеснения', 'Priority Inversion'],
    answerIndex: 1,
    explanation: 'Round Robin выделяет фиксированный time slice каждому готовому процессу в циклической очереди.',
  },
  {
    id: 'fe_10',
    domainId: 'itpec_04',
    prompt: 'Сколько пригодных для хостов IPv4-адресов содержит подсеть с маской /27?',
    options: ['14', '30', '32', '62'],
    answerIndex: 1,
    explanation: 'На хосты остаётся 32 − 27 = 5 бит → 2⁵ − 2 = 30 адресов (исключая адрес сети и broadcast).',
  },
  {
    id: 'fe_11',
    domainId: 'itpec_04',
    prompt: 'На каком уровне модели OSI работает маршрутизатор (Router) и протокол IP?',
    options: ['Уровень 2 (Канальный)', 'Уровень 3 (Сетевой)', 'Уровень 4 (Транспортный)', 'Уровень 7 (Прикладной)'],
    answerIndex: 1,
    explanation: 'IP и маршрутизация относятся к L3 (Network Layer).',
  },
  {
    id: 'fe_12',
    domainId: 'itpec_04',
    prompt: 'Какая последовательность пакетов устанавливает соединение TCP (3-way handshake)?',
    options: ['SYN → ACK → FIN', 'SYN → SYN-ACK → ACK', 'ACK → SYN → RST', 'HELLO → OK → START'],
    answerIndex: 1,
    explanation: 'Классическое 3-стороннее рукопожатие TCP: клиент SYN → сервер SYN-ACK → клиент ACK.',
  },
  {
    id: 'fe_13',
    domainId: 'itpec_05',
    prompt: 'Какое требование добавляет Третья нормальная форма (3NF) к таблицам, уже находящимся в 2NF?',
    options: ['Удаление повторяющихся групп', 'Отсутствие транзитивных зависимостей неключевых атрибутов от первичного ключа', 'Запрет внешних ключей', 'Использование только UUID'],
    answerIndex: 1,
    explanation: 'В 3NF неключевой столбец не должен зависеть от другого неключевого столбца.',
  },
  {
    id: 'fe_14',
    domainId: 'itpec_05',
    prompt: 'Какое ключевое слово SQL используется для фильтрации групп, созданных через GROUP BY?',
    options: ['WHERE', 'HAVING', 'DISTINCT', 'ORDER BY'],
    answerIndex: 1,
    explanation: 'WHERE фильтрует исходные строки до агрегации, HAVING — уже сформированные группы.',
  },
  {
    id: 'fe_15',
    domainId: 'itpec_05',
    prompt: 'За что отвечает буква «I» (Isolation) в свойствах транзакций ACID?',
    options: ['Сохранение данных на диск после COMMIT', 'Отсутствие взаимного искажения параллельно выполняемых транзакций', 'Автоматическое создание индексов', 'Шифрование таблицы'],
    answerIndex: 1,
    explanation: 'Isolation гарантирует, что конкурентные транзакции не видят промежуточных несогласованных состояний друг друга.',
  },
  {
    id: 'fe_16',
    domainId: 'itpec_06',
    prompt: 'Каким ключом отправитель подписывает хэш сообщения при создании цифровой подписи (Digital Signature)?',
    options: ['Публичным ключом получателя', 'Своим приватным ключом', 'Симметричным ключом AES', 'Публичным ключом центра сертификации'],
    answerIndex: 1,
    explanation: 'Отправитель шифрует дайджест своим ПРИВАТНЫМ ключом, а любой получатель проверяет подпись его ПУБЛИЧНЫМ ключом.',
  },
  {
    id: 'fe_17',
    domainId: 'itpec_06',
    prompt: 'Какая мера наиболее надёжно предотвращает SQL-инъекции (SQL Injection)?',
    options: ['Отключение HTTPS', 'Использование параметризованных запросов (Prepared Statements)', 'Скрытие URL в браузере', 'Сжатие Gzip'],
    answerIndex: 1,
    explanation: 'Параметризованные запросы отделяют SQL-код от пользовательских данных на уровне драйвера БД.',
  },
  {
    id: 'fe_18',
    domainId: 'itpec_06',
    prompt: 'В чём главное преимущество гибридного шифрования (как в TLS/HTTPS)?',
    options: ['Не требуются сертификаты', 'Асимметричный алгоритм безопасно передаёт сессионный ключ, а быстрый симметричный шифрует основной трафик', 'Симметричный ключ публикуется открыто', 'Отказ от хэширования'],
    answerIndex: 1,
    explanation: 'Асимметричное шифрование медленное, поэтому им защищают обмен ключом, а поток данных шифруют быстрым AES/ChaCha20.',
  },
  {
    id: 'fe_19',
    domainId: 'itpec_07',
    prompt: 'В проекте EVM показатели: PV = 100, EV = 80, AC = 100. Как оценить состояние проекта?',
    options: ['Опережает график и экономит бюджет', 'Отстаёт от графика (SPI = 0.8) и перерасходует бюджет (CPI = 0.8)', 'Идёт ровно по плану', 'Завершён досрочно'],
    answerIndex: 1,
    explanation: 'SPI = EV/PV = 80/100 = 0.8 (<1 отставание); CPI = EV/AC = 80/100 = 0.8 (<1 перерасход).',
  },
  {
    id: 'fe_20',
    domainId: 'itpec_07',
    prompt: 'Какой метод тестирования проверяет граничные значения входов (Boundary Value Analysis) без знания исходного кода?',
    options: ['White-box тестирование', 'Black-box тестирование', 'Регрессионный профилинг', 'Статический анализ AST'],
    answerIndex: 1,
    explanation: 'Классы эквивалентности и анализ граничных значений относятся к Black-box тестированию.',
  },
  {
    id: 'fe_21',
    domainId: 'itpec_07',
    prompt: 'Что определяет Критический путь (Critical Path) в сетевом графике PERT?',
    options: ['Самую короткую последовательность задач', 'Самую длинную цепочку зависимых задач, задержка которой сдвигает срок всего проекта', 'Задачи с самым большим бюджетом', 'Задачи без исполнителя'],
    answerIndex: 1,
    explanation: 'Задачи на критическом пути имеют нулевой резерв времени (float = 0) и определяют минимальную длительность проекта.',
  },
];

export const SPO_CRUD_PROJECTS: readonly SpoCrudManual[] = [
  {
    id: 'spo_crud1',
    title: 'Проект 1 · Учёт студентов / Заявок (ASP.NET Core + EF Core + SQLite/Postgres)',
    tech: 'ASP.NET Core 8 Minimal API / MVC · EF Core · FluentValidation',
    goal: 'Базовый чистый CRUD с валидацией моделей, пагинацией и Swagger/OpenAPI.',
    steps: [
      'Спроектировать 2 связанные сущности (1-to-Many) и применить первую EF Core миграцию',
      'Реализовать GET (список + фильтр), GET/{id}, POST (201 Created), PUT, DELETE (204)',
      'Подключить Global Error Handling (ProblemDetails) и экспортировать OpenAPI схему',
    ],
  },
  {
    id: 'spo_crud2',
    title: 'Проект 2 · Складской учёт и инвентаризация (Транзакции + Индексы)',
    tech: 'ASP.NET Core · PostgreSQL · Dapper/EF Core · Optimistic Concurrency',
    goal: 'Отработать конкурентные списания остатков без отрицательного баланса.',
    steps: [
      'Добавить `xmin` / `RowVersion` для Optimistic Concurrency и обработать DbUpdateConcurrencyException → 409',
      'Настроить составной индекс под отчёт движения товаров и проверить через EXPLAIN ANALYZE',
      'Написать 3 интеграционных теста на граничные списания',
    ],
  },
  {
    id: 'spo_crud3',
    title: 'Проект 3 · Сервис авторизации и ролей (JWT + Refresh Tokens)',
    tech: 'ASP.NET Core Identity / JWT Bearer · BCrypt/Argon2 · RBAC',
    goal: 'Понимать безопасность на уровне Middle: хэширование, refresh-ротация, политики ролей.',
    steps: [
      'Реализовать регистрацию и логин с солёным хэшем (не plain-text и не голый SHA-256!)',
      'Выдавать короткий Access JWT (15м) + Refresh Token с ротацией в БД',
      'Закрыть админ-эндпоинты политикой `[Authorize(Roles = "Admin")]`',
    ],
  },
  {
    id: 'spo_crud4',
    title: 'Проект 4 · Очередь фоновых уведомлений (Redis + RabbitMQ / Channels)',
    tech: '.NET 8 BackgroundService · Redis · RabbitMQ · Docker Compose',
    goal: 'Упаковать многосервисное приложение в `docker compose up` с healthchecks.',
    steps: [
      'Отправлять события из API в очередь и обрабатывать воркером с Retry + Backoff',
      'Кэшировать справочники в Redis (Cache-Aside с TTL)',
      'Описать `docker-compose.yml` (api + postgres + redis) и проверить чистый запуск',
    ],
  },
  {
    id: 'spo_crud5',
    title: 'Проект 5 · Дипломный прототип СПО 09.02.07 (Готовый к защите и GitHub)',
    tech: 'Full-stack .NET 8 + PostgreSQL + Docker + CI + Пояснительная записка',
    goal: 'Один сильный проект закрывает сразу диплом колледжа и флагманский слот в портфолио.',
    steps: [
      'Утвердить тему диплома так, чтобы она совпадала с боевым backend-стеком (.NET + Postgres)',
      'Сделать диаграммы ER, Use-Case и Sequence для пояснительной записки (можно экспортировать из Mermaid)',
      'Настроить GitHub Actions (сборка + тесты) и подготовить 7-минутную презентацию защиты',
    ],
  },
];

export const COLLEGE_S21_GUIDES: readonly CollegeChecklistItem[] = [
  { id: 'cs_s21_1', group: 's21', title: 'Школа 21: Peer-to-Peer код-ревью и гигиена Git', detail: 'Сдавай проекты с чистой историей коммитов, README и аргументированной защитой каждого решения.' },
  { id: 'cs_s21_2', group: 's21', title: 'Школа 21: Алгоритмы и структуры данных (база под ITPEC Subject B)', detail: 'Закрой задачи на деревья, графы, сортировки и динамику — напрямую пересекается с ITPEC FE.' },
  { id: 'cs_s21_3', group: 's21', title: 'Школа 21: Linux CLI, Bash, Docker и сети', detail: 'Уверенная работа в терминале, права файлов, systemd/логи, анализ сетевых запросов curl/ss.' },
  { id: 'cs_dip_1', group: 'diploma', title: 'Колледж СПО: Закрыть хвосты и производственную практику заранее', detail: 'Согласовать прохождение практики по реальному .NET-проекту или на работе («Мир А»).' },
  { id: 'cs_dip_2', group: 'diploma', title: '2028 · Защита диплома 09.02.07 и получение оригинала + приложения', detail: 'Сразу после выдачи проверить ФИО латиницей/даты и сделать нотариальный перевод на EN/JP + апостиль при необходимости.' },
  { id: 'cs_dip_3', group: 'diploma', title: '2028 · Академические каникулы после диплома (если нужно окно отсрочки)', detail: 'Подать заявление на последипломные каникулы до отчисления, чтобы спокойно завершить вылет и пакет CoE.' },
];
