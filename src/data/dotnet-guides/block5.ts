import type { DotnetBlockGuide } from './types';

const block5: DotnetBlockGuide = {
  blockId: '5',
  title: 'Брокеры, Outbox, Redis и отказоустойчивость',
  ready: true,
  sections: [
    {
      id: 'rabbitmq-amqp',
      title: 'RabbitMQ: AMQP-модель, маршрутизация и подтверждения',
      summary: 'Exchange маршрутизирует публикацию в одну или несколько очередей; consumer подтверждает результат обработки.',
      body: [
        'Брокер развязывает синхронный жизненный цикл HTTP-запроса и обработку фоновой работы. Продюсер публикует сообщение в exchange; binding связывает exchange и queue по правилам маршрутизации; consumer получает сообщения из очереди.',
        'Direct exchange использует точное совпадение routing key. Topic exchange сопоставляет ключ с шаблонами (* — один сегмент, # — ноль или больше сегментов). Fanout рассылает сообщения всем связанным очередям и игнорирует ключ. Headers exchange маршрутизирует по заголовкам.',
        'При manual acknowledgement сообщение остаётся unacked до Ack/Nack/Reject. При потере соединения неподтверждённая доставка может быть повторена, поэтому обработчик должен учитывать дубликаты.',
        'Prefetch/QoS ограничивает число сообщений, переданных consumer-у без подтверждения. Настраивайте его вместе с конкурентностью и возможностями downstream зависимости.',
        'Dead Letter Exchange позволяет маршрутизировать отклонённые или истёкшие сообщения в отдельную очередь. Проверяйте DLX bindings и политику повторной обработки, чтобы избежать бесконечного цикла.'
      ],
      code: {
        lang: 'json',
        caption: 'Упрощённая топология',
        snippet: '{\n  "exchange": { "name": "orders.events", "type": "topic" },\n  "queue": { "name": "orders.notifications", "deadLetterExchange": "orders.dlx" },\n  "binding": { "routingKey": "order.created.*" }\n}'
      },
      keyTakeaways: [
        'Exchange маршрутизирует; consumer читает из queue.',
        'Тип exchange определяет правила доставки, а не гарантию бизнес-обработки.',
        'Ack подтверждает обработку; повторная доставка делает идемпотентность необходимой.',
        'Prefetch ограничивает in-flight сообщения, DLX помогает изолировать poison messages.'
      ]
    },
    {
      id: 'masstransit',
      title: 'MassTransit: Publish, Send, Retry и Redelivery',
      summary: 'Шина абстрагирует брокер и добавляет pipeline для потребителей, повторов и ограничения конкуренции.',
      body: [
        'Publish обычно выражает событие для неизвестного заранее набора подписчиков. Send адресует команду конкретному endpoint. Выбирайте семантику по смыслу сообщения, а не по удобству API.',
        'UseMessageRetry повторяет выполнение в текущем процессе и удерживает сообщение в обработке. Он подходит для коротких транзиентных сбоев; постоянные validation/domain ошибки повторять бессмысленно.',
        'Delayed redelivery возвращает сообщение в брокер на более позднюю обработку, освобождая consumer для другой работы. Требуемый transport/plugin и топологию задержек нужно настроить явно.',
        'Circuit breaker временно прекращает вызовы к деградировавшей зависимости. ConcurrentMessageLimit и PrefetchCount должны соответствовать пропускной способности БД и downstream систем.',
        'Не смешивайте технический retry с бизнес-повтором: у каждой попытки должны быть ограничение, стратегия задержки и ясная конечная судьба сообщения.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'cfg.ReceiveEndpoint("orders-created", endpoint =>\n{\n    endpoint.PrefetchCount = 24;\n    endpoint.ConcurrentMessageLimit = 12;\n    endpoint.UseMessageRetry(retry => retry.Immediate(3));\n    endpoint.UseDelayedRedelivery(redelivery =>\n        redelivery.Intervals(TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(5)));\n    endpoint.ConfigureConsumer<OrderCreatedConsumer>(context);\n});'
      },
      keyTakeaways: [
        'Publish — событие подписчикам; Send — адресная команда.',
        'Короткий retry внутри процесса отличается от delayed redelivery через брокер.',
        'Управляйте prefetch и concurrency с учётом нагрузки на downstream.'
      ]
    },
    {
      id: 'transactional-outbox',
      title: 'Dual Write, Transactional Outbox и Inbox',
      summary: 'Локальная транзакция сохраняет бизнес-изменение и намерение опубликовать сообщение атомарно.',
      body: [
        'Dual Write возникает, когда приложение отдельно фиксирует изменение в БД и публикует событие в брокер. Сбой между этими действиями оставляет систему в несогласованном состоянии.',
        'Transactional Outbox записывает бизнес-изменение и исходящее сообщение в одной транзакции БД. После commit отдельный dispatcher доставляет сообщения брокеру. Очередь записей необходимо очищать или архивировать.',
        'Доставка в общем случае at-least-once: dispatcher может успешно опубликовать сообщение, но упасть до отметки о доставке. Поэтому consumer должен быть идемпотентным.',
        'Bus Outbox перехватывает publish/send в контексте приложения и сохраняет их в БД рядом с бизнес-изменениями. Consumer Outbox/Inbox помогает дедуплицировать входящие сообщения и согласовать исходящие публикации с обработкой.',
        'Для собственного PostgreSQL dispatcher можно забирать партии строк через FOR UPDATE SKIP LOCKED. Держите транзакцию короткой, согласуйте Ack и состояние outbox, а ошибки и повторную доставку наблюдайте отдельно.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Services.AddMassTransit(x =>\n{\n    x.AddEntityFrameworkOutbox<AppDbContext>(options =>\n    {\n        options.UsePostgres();\n        options.UseBusOutbox();\n    });\n});\n\n// Публикация через scoped IPublishEndpoint сохраняется outbox-механизмом\nawait publishEndpoint.Publish(new OrderCreated(orderId), ct);\nawait db.SaveChangesAsync(ct);'
      },
      keyTakeaways: [
        'Outbox решает атомарность бизнес-записи и намерения публикации, но не гарантирует exactly-once доставку.',
        'Consumer обязан безопасно обрабатывать возможные дубликаты.',
        'Inbox/Consumer Outbox связывает дедупликацию входящего сообщения и исходящие публикации.'
      ]
    },
    {
      id: 'idempotency-saga',
      title: 'Идемпотентность, eventual consistency и Saga',
      summary: 'Повторы становятся безопасными через устойчивый idempotency key; распределённые процессы требуют компенсаций.',
      body: [
        'Идемпотентная операция при повторном выполнении не создаёт повторного бизнес-эффекта. Для HTTP это может быть Idempotency-Key; для сообщений — MessageId или натуральный бизнес-ключ.',
        'Проверка «сначала Exists, потом Insert» подвержена race condition. Атомарный UNIQUE constraint или INSERT ... ON CONFLICT защищает от конкурентных дублей на уровне БД.',
        'При асинхронной обработке сервисы и read models обновляются не одновременно. Это eventual consistency; API и UI должны учитывать задержку распространения событий.',
        'Saga координирует несколько локальных транзакций без общей распределённой транзакции. При бизнес-ошибке выполняются компенсирующие действия.',
        'Choreography передаёт управление через события между сервисами; orchestration использует координатор/машину состояний. Выбор зависит от сложности процесса, наблюдаемости и требований к управлению.'
      ],
      code: {
        lang: 'sql',
        snippet: 'CREATE UNIQUE INDEX ux_requests_idempotency_key\nON requests (idempotency_key);\n\nINSERT INTO requests (idempotency_key, payload)\nVALUES (@key, @payload)\nON CONFLICT (idempotency_key) DO NOTHING;'
      },
      keyTakeaways: [
        'At-least-once доставка требует идемпотентной бизнес-обработки.',
        'Атомарные ограничения БД безопаснее check-then-act.',
        'Saga состоит из локальных транзакций и компенсаций; eventual consistency должна быть частью контракта.'
      ]
    },
    {
      id: 'redis-cache-patterns',
      title: 'Redis и паттерны кэширования',
      summary: 'Cache-aside снижает нагрузку на источник чтения, но кэш нельзя использовать как источник бизнес-истины.',
      body: [
        'Redis часто используется как общий распределённый кэш для нескольких экземпляров приложения. TTL задаёт срок жизни записи и должен соответствовать допустимой устарелости данных.',
        'Cache-aside проверяет кэш, загружает источник при miss, затем сохраняет результат с TTL. Для изменяемых и критичных данных write path должен проверять инварианты в транзакционной БД, а кэш инвалидируется после успешного commit.',
        'Write-through обновляет кэш вместе с записью; эта стратегия требует обработки частичных отказов и определения источника истины.',
        'Cache stampede появляется, когда множество запросов одновременно промахиваются по истёкшему hot key. Защита может включать локальное single-flight/lock по ключу, раннее обновление и фоновые обновления.',
        'Локальная SemaphoreSlim координирует только один процесс. Для многих подов это всё равно ограничивает множество запросов к БД до примерно одного на узел, а распределённая блокировка имеет дополнительные сетевые и операционные издержки.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'var value = await cache.GetStringAsync(key, ct);\nif (value is null)\n{\n    await gate.WaitAsync(ct);\n    try\n    {\n        value = await cache.GetStringAsync(key, ct); // повторная проверка\n        if (value is null)\n        {\n            value = await repository.LoadAsync(ct);\n            await cache.SetStringAsync(key, value, options, ct);\n        }\n    }\n    finally { gate.Release(); }\n}'
      },
      keyTakeaways: [
        'TTL задаёт баланс между актуальностью и нагрузкой на источник.',
        'Cache-aside — стратегия чтения, не замена транзакционной проверки остатков или баланса.',
        'Stampede смягчают single-flight, раннее обновление или управляемый background refresh.'
      ]
    },
    {
      id: 'hybrid-cache',
      title: 'IMemoryCache, IDistributedCache и HybridCache',
      summary: 'HybridCache комбинирует локальный и распределённый уровни и объединяет конкурирующие загрузки внутри процесса.',
      body: [
        'IMemoryCache локален одному процессу, быстр и не требует сериализации между узлами. IDistributedCache предоставляет внешнее общее хранилище, часто Redis; значения обычно сериализуются в байты.',
        'HybridCache (.NET 9+) объединяет primary cache и, при настройке, secondary distributed cache. GetOrCreateAsync упрощает заполнение и request coalescing конкурентных запросов в пределах экземпляра приложения.',
        'Коалесцирование локально процессу; оно не является distributed lock между всеми подами. L1 на других узлах может сохранять устаревшую запись до истечения local expiration, поэтому задайте TTL и стратегию инвалидации с учётом eventual consistency.',
        'Теги позволяют логически инвалидировать группы значений через RemoveByTagAsync. Проверяйте поведение выбранного backend и версии пакета; не предполагайте, что операция очистит все локальные кэши кластера мгновенно.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Services.AddStackExchangeRedisCache(options =>\n    options.Configuration = builder.Configuration.GetConnectionString("Redis"));\nbuilder.Services.AddHybridCache();\n\nvar stock = await cache.GetOrCreateAsync(\n    $"inventory:{sku}",\n    token => repository.LoadAsync(sku, token),\n    tags: [$"sku:{sku}"],\n    cancellationToken: ct);\nawait cache.RemoveByTagAsync($"sku:{sku}", ct);'
      },
      keyTakeaways: [
        'L1 кэш процессный; L2 может быть общим Redis.',
        'HybridCache объединяет конкурентные вычисления внутри одного экземпляра, не всего кластера.',
        'Учитывайте задержку инвалидации локальных записей между узлами.'
      ]
    },
    {
      id: 'polly-resilience',
      title: 'Polly v8 и HTTP resilience pipeline',
      summary: 'Retry, timeout, circuit breaker и limiter должны составлять ограниченный и осмысленный бюджет вызова.',
      body: [
        'Polly v8 использует resilience pipelines для компоновки retry, circuit breaker, timeout, fallback, hedging и rate/concurrency limiting. Пайплайн обычно собирается один раз и повторно используется.',
        'Стандартный HTTP resilience handler добавляет набор стратегий с общим timeout, повторами транзиентных ошибок, ограничением отдельной попытки и circuit breaker. Конкретные defaults и порядок следует сверять с версией пакета и её документацией.',
        'Retry подходит для временных ошибок только при безопасном повторе. Небезопасный POST может быть выполнен удалённой системой до того, как клиент увидит timeout; используйте idempotency key либо отключайте retry для небезопасных методов.',
        'Circuit breaker временно прекращает вызовы при серии сбоев и даёт зависимости восстановиться. Fallback должен возвращать допустимый бизнесом безопасный результат, а не маскировать потерю критичных данных.',
        'Hedging запускает конкурирующие попытки и может увеличить нагрузку. Используйте только для подходящих идемпотентных операций и ограничивайте число копий.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Services.AddHttpClient("catalog")\n    .AddStandardResilienceHandler(options =>\n    {\n        options.Retry.DisableForUnsafeHttpMethods();\n    });'
      },
      keyTakeaways: [
        'У retry должен быть ограниченный бюджет и transient predicate.',
        'Timeout не доказывает, что удалённая операция не выполнилась.',
        'Circuit breaker ограничивает каскадные сбои; fallback требует бизнес-корректности.'
      ]
    },
    {
      id: 'bulkhead-observability',
      title: 'Bulkhead, graceful degradation и корреляция',
      summary: 'Ограничивайте одновременную нагрузку и связывайте трассы, логи и ответы между сервисами.',
      body: [
        'SemaphoreSlim и локальные лимитеры защищают процесс, но не координируют весь кластер. Resilience concurrency limiter ограничивает число одновременно выполняемых запросов к уязвимой зависимости и может ограничивать/отклонять очередь.',
        'Graceful degradation сохраняет основную функцию, когда второстепенная зависимость отказала: например, ограниченное чтение из реплики вместо Redis, если это допустимо по свежести данных.',
        'OpenTelemetry использует Activity/ActivitySource и W3C Trace Context. traceparent переносит идентификаторы трассы между поддерживающими HTTP-инструментацию сервисами.',
        'Добавляйте trace/request identifiers в структурированные логи и Problem Details, не помещая секреты или персональные данные в телеметрию. Метрики, трассы и логи дополняют друг друга при расследовании инцидента.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Services.AddProblemDetails(options =>\n{\n    options.CustomizeProblemDetails = context =>\n    {\n        context.ProblemDetails.Extensions["requestId"] = context.HttpContext.TraceIdentifier;\n        context.ProblemDetails.Extensions["traceId"] = Activity.Current?.TraceId.ToString();\n    };\n});'
      },
      keyTakeaways: [
        'Bulkhead/concurrency limit защищает зависимость от неограниченной конкуренции.',
        'Локальная блокировка не заменяет распределённую координацию.',
        'Activity и traceparent связывают вызовы; логи и Problem Details должны содержать безопасные correlation IDs.'
      ]
    }
  ],
  traps: [
    {
      question: 'Гарантирует ли Transactional Outbox exactly-once обработку сообщения?',
      badAnswer: 'Да, сообщение отправляется в RabbitMQ ровно один раз.',
      strongAnswer: 'Нет. Outbox устраняет окно потери между commit БД и намерением публикации, но отправка может повториться. Consumer должен быть идемпотентным или применять inbox/deduplication.'
    },
    {
      question: 'Внешний сервис недоступен 15 минут. Достаточно ли длинного UseMessageRetry?',
      badAnswer: 'Да, пусть consumer держит сообщение unacked и повторяет его в памяти.',
      strongAnswer: 'Долгий локальный retry занимает consumer и in-flight capacity. Используйте короткий retry для кратковременных сбоев, затем redelivery с задержкой и circuit breaker.'
    },
    {
      question: 'Topic и Fanout: как разослать событие только двум из трёх очередей?',
      badAnswer: 'Fanout и отфильтровать лишнюю очередь уже после доставки.',
      strongAnswer: 'Topic routing keys/bindings позволяют подписать только нужные очереди. Fanout публикует во все привязанные очереди без фильтрации по ключу.'
    },
    {
      question: 'Два worker-а одновременно проверяют AnyAsync, затем вставляют ключ дедупликации. Это надёжно?',
      badAnswer: 'Да, проверка перед вставкой исключает дубликат.',
      strongAnswer: 'Это race check-then-act. Используйте атомарный UNIQUE constraint и INSERT ... ON CONFLICT либо транзакционный inbox.'
    },
    {
      question: 'После RemoveByTagAsync на одном pod гарантированно обновится L1 кэш всех остальных pod?',
      badAnswer: 'Да, общий Redis автоматически удаляет локальные записи в каждом процессе.',
      strongAnswer: 'Локальные L1 кэши — отдельные процессы; не предполагайте мгновенную межузловую инвалидацию. Учитывайте local expiration или настройте механизм распространения инвалидации.'
    },
    {
      question: 'Почему Retry может привести к двойному списанию платежа после HTTP timeout?',
      badAnswer: 'Timeout означает, что платёжный сервис точно не получил запрос.',
      strongAnswer: 'Удалённый сервис мог выполнить POST, но ответ потерялся. Повторяйте только с поддержкой idempotency key или отключайте retry для небезопасного метода.'
    },
    {
      question: 'Заменит ли SemaphoreSlim distributed lock при stampede на нескольких pod?',
      badAnswer: 'Нет, поэтому всегда надо внедрять Redlock.',
      strongAnswer: 'SemaphoreSlim скоординирует один процесс; при нескольких pod источник может получить до одного вычисления на pod. Сначала оцените достаточность этого ограничения и цену распределённой блокировки.'
    }
  ],
  labs: [
    {
      id: 'rabbitmq-topology',
      title: 'RabbitMQ Topic, Fanout и DLX',
      goal: 'Настроить маршрутизацию по binding keys и проверить перемещение dead-letter сообщения.',
      steps: [
        'Подними RabbitMQ с management UI в локальной Docker-среде.',
        'Создай Topic exchange, несколько очередей и bindings с разными routing keys; добавь DLX и dead-letter queue.',
        'Опубликуй сообщения с подходящими и неподходящими routing keys и проверь содержимое очередей.',
        'Отклонить тестовое сообщение без requeue и проверь маршрут через DLX.'
      ],
      verify: 'Объясни, какие bindings совпали и почему Fanout дал бы другой результат; покажи dead-letter маршрут.'
    },
    {
      id: 'mass-transit-retry',
      title: 'MassTransit retry, redelivery и лимиты',
      goal: 'Сравнить короткий retry в процессе и отложенную повторную доставку.',
      steps: [
        'Подключи consumer к тестовой очереди и добавь счётчик попыток обработки.',
        'Смоделируй краткий transient failure и настрой ограниченный UseMessageRetry.',
        'Смоделируй длительную недоступность и добавь delayed redelivery, где это поддерживает настроенный transport.',
        'Измени PrefetchCount и ConcurrentMessageLimit; наблюдай Ready, Unacked и нагрузку обработчика.'
      ],
      verify: 'Покажи, что retry удерживает сообщение во время повторов, а redelivery освобождает обработку до будущей доставки.'
    },
    {
      id: 'outbox-inbox',
      title: 'Transactional Outbox и идемпотентный consumer',
      goal: 'Устранить dual write и безопасно пережить повторную доставку.',
      steps: [
        'Сохрани Order и OutboxMessage одной транзакцией через EF Core/MassTransit Bus Outbox.',
        'Временно останови RabbitMQ и создай заказ; проверь, что транзакция сохраняет бизнес-данные и outbox.',
        'Запусти брокер обратно и проверь доставку через dispatcher.',
        'Повтори одно сообщение и добавь Consumer Outbox/Inbox либо уникальный ключ обработки.'
      ],
      verify: 'Событие не теряется при временном отказе брокера, а повторная доставка не создаёт повторного бизнес-эффекта.'
    },
    {
      id: 'hybridcache-stampede',
      title: 'Cache stampede и HybridCache',
      goal: 'Сравнить конкурентные cache misses и локальное объединение фабричных вызовов.',
      steps: [
        'Подними Redis и тестовый API с медленной имитацией чтения из источника.',
        'Одновременно отправь много запросов к обычному IDistributedCache cache-aside ключу и посчитай вызовы источника.',
        'Повтори с HybridCache.GetOrCreateAsync и тем же ключом, затем проверь tag invalidation.',
        'Учти, что coalescing действует на экземпляр приложения, а L1 отдельных узлов имеет собственный lifetime.'
      ],
      verify: 'Сравни число вызовов источника; опиши границы request coalescing и возможную устарелость L1 на других pod.'
    },
    {
      id: 'resilience-tracing',
      title: 'HTTP resilience и сквозная корреляция',
      goal: 'Настроить ограниченные повторы безопасных запросов, диагностику и correlation IDs.',
      steps: [
        'Создай тестовую зависимость, которая возвращает несколько 503, затем успех, и подключи стандартный resilience handler.',
        'Проверь retry и timeout для GET, затем повтори опыт для POST с idempotency key и без него.',
        'Добавь circuit breaker и concurrency limit, посмотри поведение при серии ошибок.',
        'Включи Activity/traceparent и добавь безопасные traceId/requestId в Problem Details и логи.'
      ],
      verify: 'Покажи контролируемый retry для безопасного вызова, корректную защиту POST от повторного эффекта и согласованный trace ID между сервисами.'
    }
  ]
};

export default block5;
