import type { DotnetBlockGuide } from './types';

const block4: DotnetBlockGuide = {
  blockId: '4',
  title: 'PostgreSQL, EF Core, Dapper и пулинг',
  ready: true,
  sections: [
    {
      id: 'mvcc-vacuum-wal',
      title: 'MVCC, dead tuples, VACUUM и WAL',
      summary: 'PostgreSQL хранит версии строк, очищает устаревшие версии и использует WAL для восстановления.',
      body: [
        'MVCC позволяет транзакциям читать согласованную версию данных, пока другие транзакции выполняют записи. Это уменьшает конкуренцию между обычными чтениями и изменениями, но не отменяет блокировки конфликтующих записей.',
        'UPDATE и DELETE оставляют версии, которые со временем могут стать недоступны активным снимкам. Накопление dead tuples приводит к bloat таблиц и индексов.',
        'VACUUM помечает пространство устаревших версий пригодным для повторного использования; autovacuum запускает очистку автоматически. Для активно изменяемых таблиц следите за статистикой и настройками autovacuum.',
        'WAL записывает изменения перед их применением к основным файлам данных и используется для восстановления после сбоя, а также как основа физических и логических механизмов репликации.'
      ],
      code: {
        lang: 'sql',
        snippet: 'SELECT relname, n_live_tup, n_dead_tup, last_autovacuum, last_autoanalyze\nFROM pg_stat_user_tables\nORDER BY n_dead_tup DESC;\n\nVACUUM ANALYZE inventory_balances;'
      },
      keyTakeaways: [
        'MVCC даёт читателям согласованные версии строк, но требует уборки старых версий.',
        'Рост dead tuples и bloat требует наблюдения за autovacuum.',
        'WAL — основа восстановления и потока изменений.'
      ]
    },
    {
      id: 'isolation-locks',
      title: 'Изоляция транзакций и блокировки строк',
      summary: 'Уровень изоляции определяет снимок и аномалии, а row locks координируют конфликтующие операции.',
      body: [
        'В PostgreSQL Read Uncommitted фактически ведёт себя как Read Committed: грязные чтения не допускаются. Read Committed создаёт новый снимок для каждого оператора, поэтому два SELECT внутри транзакции могут увидеть разные committed состояния.',
        'Repeatable Read использует снимок транзакции и в PostgreSQL также не показывает фантомы. Однако Snapshot Isolation может допустить write skew: транзакции читают общий инвариант, а затем меняют разные строки. При конфликтующем изменении одной строки возможна ошибка сериализации.',
        'Serializable обнаруживает опасные зависимости и прерывает транзакцию, если иначе могла бы возникнуть неserializable история. Приложение должно уметь безопасно повторять транзакцию после serialization failure.',
        'SELECT ... FOR UPDATE блокирует выбранные строки до конца транзакции. SKIP LOCKED пропускает уже заблокированные строки и часто применяется несколькими воркерами очереди. pg_stat_activity и pg_locks помогают исследовать долгие транзакции и блокировки.'
      ],
      code: {
        lang: 'sql',
        snippet: 'BEGIN;\nSELECT id, quantity_available\nFROM inventory_balances\nWHERE stock_item_id = :item_id\nFOR UPDATE;\n\nUPDATE inventory_balances\nSET quantity_available = quantity_available - :amount\nWHERE stock_item_id = :item_id\n  AND quantity_available >= :amount;\nCOMMIT;\n\n-- Параллельная выборка заданий без ожидания чужих блокировок\nSELECT id, content FROM outbox_messages\nWHERE processed_on_utc IS NULL\nORDER BY occurred_on_utc\nLIMIT 50 FOR UPDATE SKIP LOCKED;'
      },
      keyTakeaways: [
        'Read Committed получает снимок на оператор; Repeatable Read — на транзакцию.',
        'Repeatable Read может допускать write skew; Serializable требует обработки и retry serialization failures.',
        'SKIP LOCKED подходит для независимой раздачи строк нескольким воркерам.'
      ]
    },
    {
      id: 'postgres-indexes',
      title: 'Индексы PostgreSQL: B-Tree, INCLUDE, partial, GIN и GiST',
      summary: 'Выбор структуры индекса зависит от предикатов, порядка колонок и стоимости записи.',
      body: [
        'B-Tree обслуживает равенство, диапазоны и сортировку. В составном индексе порядок колонок важен: индекс (owner_id, created_at) особенно полезен для условий, начинающихся с owner_id.',
        'Индексы требуют места и добавляют работу на INSERT/UPDATE/DELETE. Частичный индекс хранит только строки, удовлетворяющие предикату, например необработанные сообщения.',
        'INCLUDE добавляет неключевые поля для потенциального Index Only Scan. Фактическое отсутствие heap fetch зависит от Visibility Map; проверяйте Heap Fetches в плане.',
        'GIN используют для поиска по элементам JSONB, массивам и похожим структурам; он обычно дороже при изменениях. GiST поддерживает специализированные типы запросов, включая некоторые геопространственные сценарии. Планировщик может выбрать Seq Scan, если таблица мала или индекс не селективен.'
      ],
      code: {
        lang: 'sql',
        snippet: 'CREATE INDEX idx_orders_user_created\nON orders (user_id, created_at DESC)\nINCLUDE (status, total_amount);\n\nCREATE INDEX idx_outbox_unprocessed\nON outbox_messages (occurred_on_utc)\nWHERE processed_on_utc IS NULL;\n\nCREATE INDEX idx_events_content_gin\nON events USING GIN (content);'
      },
      keyTakeaways: [
        'Порядок ключей составного индекса должен соответствовать фильтрам и сортировке запросов.',
        'Каждый индекс ускоряет определённые чтения, но занимает место и замедляет запись.',
        'Index Only Scan может обращаться к heap, если видимость страниц не подтверждена.'
      ]
    },
    {
      id: 'explain-plans',
      title: 'EXPLAIN ANALYZE, BUFFERS и план соединения',
      summary: 'Сравнивайте оценки планировщика с реальным исполнением и следите за буферами.',
      body: [
        'EXPLAIN показывает оценку плана; EXPLAIN ANALYZE выполняет запрос. Для изменяющего DML учитывайте реальные побочные эффекты, используйте транзакцию с ROLLBACK только там, где это безопасно.',
        'Сравнивайте estimated rows с actual rows и учитывайте loops. Большие расхождения могут указывать на устаревшую статистику или корреляцию данных; обновите статистику через ANALYZE и повторно оцените план.',
        'Seq Scan читает таблицу, Index Scan обращается к строкам через индекс, Index Only Scan может читать только индекс, а Bitmap Scan группирует обращения к страницам. Nested Loop, Hash Join и Merge Join подходят для разных объёмов и свойств входных наборов.',
        'BUFFERS показывает shared hit/read и временные блоки. Большое число hit может отражать повторные чтения в циклах, а temp read/written сигнализирует о временном I/O, например из-за сортировки или hash операции.'
      ],
      code: {
        lang: 'sql',
        snippet: 'EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS)\nSELECT o.id, o.created_at, u.email\nFROM orders AS o\nJOIN users AS u ON u.id = o.user_id\nWHERE o.status = \'pending\'\nORDER BY o.created_at DESC\nLIMIT 20;'
      },
      keyTakeaways: [
        'ANALYZE реально выполняет запрос; будьте осторожны с DML.',
        'Сопоставляйте estimate и actual, учитывая loops.',
        'Используйте BUFFERS и фактические планы, а не предположения по наличию индекса.'
      ]
    },
    {
      id: 'ef-context-tracker',
      title: 'EF Core: DbContext, Change Tracker и запросы',
      summary: 'DbContext — scoped Unit of Work; IQueryable строит запрос, который выполняется при материализации.',
      body: [
        'DbContext объединяет доступ к сущностям и отслеживание изменений. Он не потокобезопасен и обычно регистрируется scoped на запрос; не запускайте параллельные операции на одном экземпляре.',
        'Change Tracker хранит состояние и исходные значения отслеживаемых сущностей. Для read-only проекций применяйте AsNoTracking и возвращайте DTO вместо графа entity, если трекинг не нужен.',
        'IQueryable строит выражение, которое EF Core транслирует в SQL. Терминальный вызов вроде ToListAsync выполняет запрос; переход к IEnumerable/ранняя материализация переносит последующую фильтрацию в память.',
        'Global Query Filters подходят для общих условий модели, например soft delete или tenant scope. Interceptors могут перехватить SaveChanges или команды; побочные эффекты должны учитывать транзакционные границы.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'var summaries = await db.Orders\n    .AsNoTracking()\n    .Where(order => order.Status == OrderStatus.Pending)\n    .Select(order => new OrderSummaryDto(order.Id, order.Status))\n    .ToListAsync(ct);'
      },
      keyTakeaways: [
        'DbContext scoped и не поддерживает одновременное использование несколькими операциями.',
        'Сохраняйте фильтры и проекции в IQueryable до материализации.',
        'Для чтения DTO часто предпочтительнее AsNoTracking и точечный Select.'
      ]
    },
    {
      id: 'ef-performance',
      title: 'EF Core performance: N+1, Cartesian Explosion и pooling',
      summary: 'Измеряйте количество SQL round-trip-ов, объём результата и накладные расходы трекинга.',
      body: [
        'N+1 возникает, когда после запроса списка родителей код выполняет дополнительный SQL для каждой записи — из-за lazy loading или явного запроса в цикле. Смотрите SQL-логи и трассы.',
        'Include может уменьшить число запросов, но объединение нескольких коллекций раздувает результат из-за повторения колонок родителя. Выбирайте проекцию, разделение запросов или специально сформированный SQL после измерения.',
        'Select в DTO обычно передаёт только нужные столбцы и выполняет агрегаты на сервере. Не загружайте весь набор в память для последующей фильтрации.',
        'AddDbContextPool переиспользует экземпляры контекста после Dispose. Пул не делает DbContext потокобезопасным; соблюдайте scope и не сохраняйте ссылку на контекст дольше запроса.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'var summaries = await db.Orders\n    .AsNoTracking()\n    .Select(order => new OrderSummaryDto(\n        order.Id, order.Status, order.LineItems.Count))\n    .ToListAsync(ct);'
      },
      keyTakeaways: [
        'N+1 измеряется числом SQL round-trip-ов, а не только временем одного запроса.',
        'Include может вызвать декартово раздувание; проецируйте именно нужные данные.',
        'DbContext pooling оптимизирует создание, но не меняет правила lifetime.'
      ]
    },
    {
      id: 'migrations-concurrency',
      title: 'Конкурентность и миграции EF Core в production',
      summary: 'Защищайте конкурентные изменения и проверяйте схему перед выкладкой.',
      body: [
        'Конкурентные изменения требуют явной стратегии: optimistic concurrency token, повтор конфликта или транзакционная блокировка на стороне БД. Доменный инвариант должен оставаться защищённым при параллельных запросах.',
        'Code First migrations версионируют эволюцию схемы рядом с кодом и фиксируют применённые миграции в служебной таблице EF Core.',
        'Проверяйте содержимое миграций перед production применением: удаление/переименование и изменение типа могут привести к потере данных или длительной блокировке.',
        'Избегайте долгой внешней работы внутри транзакции БД. Для развёртывания выбирайте контролируемый pipeline и учитывайте одновременные инстансы приложения.'
      ],
      code: {
        lang: 'bash',
        snippet: 'dotnet ef migrations add AddOrderStatus\ndotnet ef migrations script\ndotnet ef database update'
      },
      keyTakeaways: [
        'Определите стратегию конкурентных обновлений для критичных инвариантов.',
        'Читайте и проверяйте generated migration до применения.',
        'Держите транзакции короткими и не выполняйте внутри них долгий внешний I/O.'
      ]
    },
    {
      id: 'dapper-hybrid',
      title: 'Dapper и гибридный подход с EF Core',
      summary: 'EF Core и Dapper дополняют друг друга: Unit of Work для изменений и ручной SQL для чтений.',
      body: [
        'Dapper — лёгкий mapper поверх ADO.NET. Он не отслеживает entity changes; параметры запроса передавайте отдельно, никогда не склеивайте пользовательский ввод с SQL.',
        'QueryMultiple позволяет вернуть несколько result sets одним round trip. Multi-mapping с splitOn разделяет плоскую строку join между типами; для коллекций родителя обычно нужно дедуплицировать и агрегировать дочерние элементы.',
        'Практичный гибрид может применять EF Core для команд, изменений агрегатов и миграций, а Dapper — для специфичных read-model и отчётов. Выбор нужно подтверждать профилированием, а не правилом «ORM всегда медленный».',
        'Если обе библиотеки участвуют в одной атомарной операции, им нужны одно физическое соединение и согласованная транзакция. Следите за владением соединением и распространением отмены.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'const string sql = "SELECT id AS Id, status AS Status FROM orders WHERE id = @Id";\nvar order = await connection.QuerySingleOrDefaultAsync<OrderRow>(\n    new CommandDefinition(sql, new { Id = orderId }, cancellationToken: ct));'
      },
      keyTakeaways: [
        'Параметризуйте значения SQL, чтобы избежать SQL injection.',
        'Dapper полезен для специализированных запросов; EF Core даёт change tracking и Unit of Work.',
        'Общая атомарная операция требует общего соединения и транзакции.'
      ]
    },
    {
      id: 'npgsql-pooling',
      title: 'Npgsql connection pooling и PgBouncer',
      summary: 'Физические соединения ограничены; держите их коротко и диагностируйте ожидание пула.',
      body: [
        'NpgsqlDataSource — долгоживущий объект приложения, через который создаются соединения из пула. Открывайте соединение как можно позже и освобождайте его как можно раньше.',
        'Когда все слоты пула заняты, новые операции ожидают свободное соединение и могут завершиться таймаутом. Частая причина — соединение или транзакция удерживаются во время долгого CPU/HTTP ожидания.',
        'Сопоставляйте метрики пула (busy/waiting, если инструментирование их предоставляет) с pg_stat_activity и длительностью транзакций. Не увеличивайте Max Pool Size автоматически: это может умножить нагрузку на PostgreSQL.',
        'PgBouncer transaction pooling мультиплексирует клиентские соединения на серверные на уровне транзакций. Учитывайте несовместимость с состоянием сессии: prepared statements, временные таблицы и LISTEN/NOTIFY требуют проверки настройки и версии прокси/драйвера.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'await using var connection = await dataSource.OpenConnectionAsync(ct);\nawait connection.ExecuteAsync(new CommandDefinition(\n    "INSERT INTO outbox_messages (id, content) VALUES (@Id, @Content::jsonb)",\n    new { Id = id, Content = payload },\n    cancellationToken: ct));'
      },
      keyTakeaways: [
        'NpgsqlDataSource живёт на уровне приложения; соединения занимайте на минимальное время.',
        'Connection pool timeout часто означает удержание соединений, а не высокий CPU самой БД.',
        'Transaction pooling ограничивает session state; проверьте prepared statements и другие session features.'
      ]
    }
  ],
  traps: [
    {
      question: 'Почему shared hit в Nested Loop может быть огромным при небольшой таблице?',
      badAnswer: 'Таблица наверняка раздулась на диске в десятки гигабайт.',
      strongAnswer: 'Buffers учитывает повторные обращения на итерациях inner side. Смотрите loops, shared read, другие узлы и общий контекст плана, а не умножайте hit на размер страницы как уникальный объём данных.'
    },
    {
      question: 'Гарантирует ли Repeatable Read защиту от write skew?',
      badAnswer: 'Да, один снимок транзакции исключает все конкурентные аномалии.',
      strongAnswer: 'Snapshot Isolation может допускать write skew при изменении разных строк. Для инварианта примените корректную блокировку, схему/ограничение или Serializable с retry.'
    },
    {
      question: 'Почему индекс (status, created_at) не помогает запросу только по created_at?',
      badAnswer: 'Индекс повреждён — нужно немедленно сделать REINDEX.',
      strongAnswer: 'У составного B-Tree важен ведущий ключ. Без фильтра по status такой индекс может быть неэффективен; проверьте план и подходящий порядок/отдельный индекс.'
    },
    {
      question: 'Index Only Scan показывает много Heap Fetches — чего не хватает?',
      badAnswer: 'Обязательно забыли включить все столбцы SELECT в INCLUDE.',
      strongAnswer: 'Heap Fetches часто возникают, когда visibility map не позволяет подтвердить видимость страниц только по индексу. Проверьте VACUUM, актуальность данных и фактический план.'
    },
    {
      question: 'Как несколько воркеров должны одновременно забирать строки outbox?',
      badAnswer: 'Обычный SELECT FOR UPDATE раздаст каждому отдельный батч.',
      strongAnswer: 'Обычная блокировка заставит воркеры ждать одни строки. SKIP LOCKED позволяет пропустить занятое и взять доступное; обработку и фиксацию нужно согласовать в транзакции.'
    },
    {
      question: 'Почему Include запрос с несколькими коллекциями может стать медленным?',
      badAnswer: 'EF Core всегда выполняет отдельный SQL для каждой навигации.',
      strongAnswer: 'Join нескольких коллекций может размножить строки результата и повторить родительские данные. Измерьте SQL и рассмотрите проекцию/разделённый запрос.'
    },
    {
      question: 'Можно ли вызвать ToListAsync, а затем фильтровать IQueryable?',
      badAnswer: 'Да, EF Core всё равно отправит Where в SQL.',
      strongAnswer: 'После ToList данные материализованы, последующий Where выполняется в памяти. Сохраняйте фильтр в IQueryable до терминального вызова.'
    },
    {
      question: 'Почему Npgsql pool timeout при умеренном CPU не лечится просто Max Pool Size=1000?',
      badAnswer: 'Чем больше пул, тем выше пропускная способность.',
      strongAnswer: 'Соединения могут удерживаться долгими транзакциями или внешним I/O. Сначала найдите владельцев и длительные транзакции; увеличение пула способно перегрузить PostgreSQL.'
    },
    {
      question: 'Почему PgBouncer Transaction Pooling может ломать prepared statements?',
      badAnswer: 'Нужно только поднять число соединений PgBouncer.',
      strongAnswer: 'Последующая транзакция клиента может попасть на другой backend, где нет session state предыдущего. Проверьте поддержку/настройки prepared statements и избегайте непереносимого session state.'
    }
  ],
  labs: [
    {
      id: 'write-skew',
      title: 'Write skew: Repeatable Read и Serializable',
      goal: 'Наблюдать конкурентное нарушение инварианта и сравнить поведение уровней изоляции.',
      steps: [
        'Подними PostgreSQL в локальной среде и создай две строки счетов с общим инвариантом по сумме.',
        'Открой две параллельные Repeatable Read транзакции; обе прочитают один снимок и изменят разные строки.',
        'Повтори сценарий на Serializable и обработай serialization failure с безопасным повтором всей транзакции.'
      ],
      verify: 'Объясни, почему повторное чтение снимка не предотвращает write skew и как Serializable или блокировка защищает инвариант.'
    },
    {
      id: 'explain-index-only',
      title: 'EXPLAIN (ANALYZE, BUFFERS) и покрывающий индекс',
      goal: 'Сопоставить план до и после индекса, а не считать наличие индекса гарантией ускорения.',
      steps: [
        'Создай таблицы пользователей и заказов с достаточным числом синтетических строк и обнови статистику через ANALYZE.',
        'Измерь выборку последних заказов через EXPLAIN (ANALYZE, BUFFERS).',
        'Добавь составной/покрывающий индекс под фильтр и сортировку, выполни подходящее обслуживание таблицы и повтори измерения.'
      ],
      verify: 'Сравни estimated и actual rows, узлы сканирования, Heap Fetches, buffers и время; объясни, почему планировщик мог выбрать другой путь.'
    },
    {
      id: 'ef-n-plus-one',
      title: 'Найти и устранить N+1 в EF Core',
      goal: 'Сравнить SQL round-trip-ы при циклической загрузке и при серверной проекции.',
      steps: [
        'Создай Order и LineItem, включи логирование SQL и наполни тестовые данные.',
        'Реализуй вариант, который запрашивает позиции отдельно для каждого заказа.',
        'Замени его одним AsNoTracking Select с проекцией и агрегатом по LineItems.'
      ],
      verify: 'В логах видно уменьшение количества запросов; DTO содержит ожидаемые значения, а фильтрация выполняется в БД.'
    },
    {
      id: 'dapper-mapping',
      title: 'Dapper QueryMultiple и multi-mapping',
      goal: 'Получить агрегат и дочерние элементы одним round-trip без дублирования родителя.',
      steps: [
        'Реализуй параметризованный QueryMultiple для заголовка и строк одного заказа.',
        'Реализуй LEFT JOIN с multi-mapping и splitOn для набора заказов и строк.',
        'Сгруппируй строки в словарь по ключу заказа и проверь корректность пустых коллекций.'
      ],
      verify: 'Каждый заказ представлен ровно один раз, дочерние элементы сгруппированы корректно, значения передаются SQL параметрами.'
    },
    {
      id: 'connection-pool',
      title: 'Воспроизвести ожидание Npgsql connection pool',
      goal: 'Увидеть, как длинная транзакция удерживает пул и блокирует новые запросы.',
      steps: [
        'Настрой локальный NpgsqlDataSource с малым Max Pool Size.',
        'Создай endpoint, который открывает соединение/транзакцию и удерживает её во время искусственной задержки.',
        'Отправь конкурентные запросы и измерь ожидание выдачи соединений; затем вынеси задержку за пределы транзакции.'
      ],
      verify: 'Покажи рост ожидания/таймауты при удержании пула и объясни, почему соединение и транзакция должны жить минимально возможное время.'
    }
  ]
};

export default block4;
