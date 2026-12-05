import type { DotnetBlockGuide } from './types';

const block6: DotnetBlockGuide = {
  blockId: '6',
  title: '.NET, тестирование, эксплуатация и System Design',
  ready: true,
  sections: [
    {
      id: 'dotnet-evolution',
      title: 'Эволюция .NET 8–10 и C# 12–14',
      summary: 'Язык, JIT и библиотеки платформы добавляют выразительность и оптимизации, но требуют проверки совместимости и профиля нагрузки.',
      body: [
        'C# 12 добавил primary constructors для классов и структур, collection expressions, alias any type и другие возможности языка. Primary constructor класса не генерирует публичные свойства как positional record; параметры доступны внутри тела типа.',
        'Collection expressions используют синтаксис [] и могут целевым образом создавать массивы, списки и span-представления. Выбирайте тип назначения явно, если он влияет на поведение или аллокации.',
        'Tiered Compilation и Dynamic PGO оптимизируют горячие пути на основе профиля; производительность зависит от workload и версии runtime, поэтому измеряйте собственное приложение.',
        'Frozen collections подходят для неизменяемых справочников с интенсивным чтением. SearchValues<T> ускоряет поиск набора значений в span/string сценариях. TimeProvider позволяет тестировать код, зависящий от времени.',
        'Native AOT публикует нативный бинарник, но ограничивает динамическую рефлексию и требует учитывать trimming/AOT-совместимость библиотек. Source generators помогают в сериализации и других сценариях, чувствительных к рефлексии.',
        'Не принимайте цифры бенчмарков и свойства платформы за универсальную гарантию. Проверяйте документацию для конкретной версии .NET и целевой ОС.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'using System.Buffers;\nusing System.Collections.Frozen;\n\npublic sealed class SkuValidator(TimeProvider timeProvider)\n{\n    private static readonly SearchValues<char> Forbidden = SearchValues.Create([\'/\', \' \\t\']);\n    private static readonly FrozenDictionary<string, bool> Zones =\n        new Dictionary<string, bool> { ["A"] = true }.ToFrozenDictionary();\n\n    public bool IsAllowed(string sku) => !sku.AsSpan().ContainsAny(Forbidden);\n}'
      },
      keyTakeaways: [
        'Используйте новые языковые возможности там, где они повышают ясность, не ухудшая контракт.',
        'Оптимизации JIT/PGO и Native AOT проверяйте на реальном workload.',
        'TimeProvider и source generators помогают тестируемости и AOT-совместимости.'
      ]
    },
    {
      id: 'testing',
      title: 'Тестирование: unit, integration, Testcontainers',
      summary: 'Тестовый набор должен проверять бизнес-правила быстро и одновременно подтверждать поведение реального хранилища.',
      body: [
        'Unit-тесты подходят для чистых доменных правил и расчётов. Arrange–Act–Assert и небольшие тестируемые поверхности помогают сохранять тесты понятными.',
        'Интеграционные тесты проверяют реальные границы приложения: HTTP pipeline, БД, миграции, брокер и кэш. Testcontainers поднимает зависимости в контейнерах с закреплёнными версиями образов.',
        'InMemory provider или SQLite не являются эквивалентом PostgreSQL: различаются SQL dialect, типы, индексы, блокировки и ограничения. Используйте их только для соответствующего тестового уровня, не вместо проверки production provider.',
        'WebApplicationFactory<Program> позволяет запускать приложение в тестовом хосте. Connection strings и другие значения контейнеров передавайте через конфигурацию с динамически выданными портами.',
        'Class fixture изолирует контейнер на тестовый класс; collection fixture переиспользует ресурс между классами и требует чистки состояния. Очистка может выполняться транзакцией, пересозданием схемы или инструментом вроде Respawn.',
        'Моки полезны при проверке взаимодействия с внешним портом, но чрезмерное мокирование внутренней реализации делает тесты хрупкими и не подтверждает реальное поведение инфраструктуры.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'public sealed class ApiFactory(PostgreSqlContainer postgres)\n    : WebApplicationFactory<Program>\n{\n    protected override void ConfigureWebHost(IWebHostBuilder builder)\n    {\n        builder.UseSetting(\n            "ConnectionStrings:Database",\n            postgres.GetConnectionString());\n    }\n}\n\n[Fact]\npublic async Task Health_endpoint_is_available()\n{\n    using var client = factory.CreateClient();\n    using var response = await client.GetAsync("/health");\n    response.EnsureSuccessStatusCode();\n}'
      },
      keyTakeaways: [
        'Сочетайте unit-проверки домена с интеграционными тестами на реальном provider.',
        'Не хардкодьте контейнерные порты; используйте dynamic connection strings.',
        'Общий fixture ускоряет suite, но требует явной изоляции тестовых данных.'
      ]
    },
    {
      id: 'docker-ci',
      title: 'Docker, Health Checks и CI/CD',
      summary: 'Контейнерный образ и pipeline должны быть воспроизводимы, минимально привилегированы и проверяемы.',
      body: [
        'Multi-stage Dockerfile использует SDK image для сборки и runtime image для запуска. .dockerignore исключает bin/obj, секреты и лишние файлы из build context.',
        'Запускайте процесс без root, закрепляйте версии базовых образов, не включайте секреты в слои и окружение образа. HEALTHCHECK полезен только если endpoint отражает нужную готовность.',
        'Health endpoints различают liveness (процесс способен работать) и readiness (экземпляр готов принимать трафик с учётом нужных зависимостей). Не делайте liveness зависимым от каждой внешней системы, иначе временный отказ может вызвать бесполезный restart loop.',
        'CI pipeline обычно включает restore, build, unit tests, integration tests, image build и публикацию артефакта. Разделяйте среды и храните deploy secrets в защищённом хранилище CI.',
        'При graceful shutdown background services должны наблюдать cancellation token, завершать текущую работу контролируемо и освобождать ресурсы.'
      ],
      code: {
        lang: 'dockerfile',
        snippet: 'FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build\nWORKDIR /src\nCOPY . .\nRUN dotnet publish Api/Api.csproj -c Release -o /out\n\nFROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime\nWORKDIR /app\nCOPY --from=build /out .\nUSER app\nEXPOSE 8080\nENTRYPOINT ["dotnet", "Api.dll"]'
      },
      keyTakeaways: [
        'Используйте multi-stage build, .dockerignore и непривилегированного пользователя.',
        'Проверки liveness и readiness отвечают на разные вопросы.',
        'Сборка и тесты должны выполняться одинаково и воспроизводимо в CI.'
      ]
    },
    {
      id: 'observability',
      title: 'Observability: логи, метрики и трассировка',
      summary: 'Три сигнала дополняют друг друга: события, агрегированные измерения и причинные цепочки вызовов.',
      body: [
        'Structured logging хранит шаблон сообщения и значения свойств отдельно. Используйте logger.LogInformation("Processing order {OrderId}", orderId), а не интерполяцию, чтобы сохранять поля в JSON и избегать лишней работы при отключённом уровне.',
        'Metrics через System.Diagnostics.Metrics описывают агрегированные измерения: счётчики, gauges и histograms. Теги должны иметь ограниченную кардинальность; user ID, email и свободный текст не подходят для labels метрик.',
        'ActivitySource/Activity реализуют distributed tracing. W3C trace context обычно распространяется через HTTP instrumentation и помогает связать span-ы в одной трассе.',
        'OpenTelemetry может собирать и экспортировать сигналы в backend. Логи, метрики и traces различаются по назначению и должны иметь согласованные correlation identifiers.',
        'Problem Details можно дополнить requestId/traceId для поиска связанных данных в логах. Не добавляйте секреты или персональные данные в trace baggage и telemetry tags.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'private static readonly Meter Meter = new("Wms.Orders");\nprivate static readonly Counter<long> Created =\n    Meter.CreateCounter<long>("orders.created");\n\nlogger.LogInformation("Order {OrderId} created", orderId);\nCreated.Add(1, new KeyValuePair<string, object?>("zone", zone));'
      },
      keyTakeaways: [
        'Логи — отдельные структурированные события; избегайте интерполяции вместо message templates.',
        'Не используйте high-cardinality или чувствительные данные в metric tags.',
        'TraceId связывает распределённый путь запроса, но не заменяет метрики и логи.'
      ]
    },
    {
      id: 'architecture-styles',
      title: 'Layered, Clean, Vertical Slice, Modular Monolith и CQRS',
      summary: 'Архитектура должна упрощать изменения и удерживать бизнес-инварианты, а не добавлять слои ради шаблона.',
      body: [
        'Layered/Clean/Onion архитектуры группируют код по техническим слоям и направляют зависимости к доменной логике. Эти стили полезны, когда границы действительно изолируют бизнес-правила от инфраструктуры.',
        'Vertical Slice организует код по use case/feature: endpoint, команда/запрос, validator, handler и ответ находятся рядом. Это уменьшает связность изменений между сценариями; дублировать локальные DTO допустимо, бизнес-истину — нет.',
        'Modular Monolith держит модули в одном deployable процессе с явными границами. Он сохраняет простоту синхронных вызовов и часто лучше раннего перехода к микросервисам.',
        'DDD aggregates и value objects защищают доменные инварианты. Domain events описывают значимые изменения внутри домена; интеграционные события публикуются через надёжный механизм вроде Outbox.',
        'Лёгкий CQRS разделяет команды и запросы: write path изменяет агрегаты и проверяет инварианты, read path может проецировать DTO или использовать SQL/Dapper. CQRS не требует Event Sourcing или отдельной БД.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'public static class PlaceOrder\n{\n    public sealed record Command(Guid CustomerId, IReadOnlyList<Item> Items);\n\n    public sealed class Handler(AppDbContext db)\n    {\n        public async Task<Guid> Handle(Command command, CancellationToken ct)\n        {\n            var order = Order.Create(command.CustomerId, command.Items);\n            db.Orders.Add(order);\n            await db.SaveChangesAsync(ct);\n            return order.Id;\n        }\n    }\n}'
      },
      keyTakeaways: [
        'Выбирайте архитектуру по направлению изменений, границам и потребностям команды.',
        'VSA допускает локальные дубли, но общие бизнес-инварианты должны иметь единственный владелец.',
        'Modular monolith часто обеспечивает границы без распределённой сложности.'
      ]
    },
    {
      id: 'scaling-data',
      title: 'Масштабирование: proxy, cache, replicas и partitioning',
      summary: 'Оптимизируйте узкое место и явно учитывайте eventual consistency при разделении read/write путей.',
      body: [
        'Reverse proxy (например, Nginx, IIS или YARP) может завершать TLS и распределять входящий трафик к экземплярам Kestrel.',
        'При горизонтальном масштабировании локальный IMemoryCache не разделяется между экземплярами. Redis или HybridCache могут предоставить общий L2, но L1 и кэширование добавляют требования к инвалидации и допустимой устарелости.',
        'Read replicas разгружают master для запросов чтения, но репликация может отставать. Read-your-own-writes сценарий решают ответом команды с созданным ресурсом, временным чтением с primary или другим согласованным маршрутом.',
        'Partitioning может упростить обслуживание крупных таблиц и pruning запросов, но требует подходящего ключа, правильных запросов и оценки стоимости операций над partitioned schema.',
        'Масштабируйте после измерений: сначала запросы, индексы, планы и connection pool, затем кэш, реплики, партиционирование и разделение сервисов.'
      ],
      code: {
        lang: 'sql',
        snippet: 'CREATE TABLE events (\n    id bigint NOT NULL,\n    occurred_at timestamptz NOT NULL,\n    payload jsonb NOT NULL\n) PARTITION BY RANGE (occurred_at);\n\nCREATE TABLE events_2026_q1\nPARTITION OF events\nFOR VALUES FROM (\'2026-01-01\') TO (\'2026-04-01\');'
      },
      keyTakeaways: [
        'Кэш и read replica дают потенциально устаревшие чтения.',
        'Проектируйте read-your-own-writes, если пользователь сразу перечитывает созданное.',
        'Partitioning требует стратегии ключа и подтверждения планами реальных запросов.'
      ]
    },
    {
      id: 'communication-background',
      title: 'REST, gRPC, брокеры, real-time и фоновые worker-ы',
      summary: 'Выбор транспорта зависит от синхронности, контракта, нагрузки и ожиданий клиента.',
      body: [
        'REST/HTTP+JSON подходит для публичных и клиентских API. gRPC/Protobuf поверх HTTP/2 даёт типизированный RPC-контракт и часто удобен для внутренних сервисных вызовов.',
        'RabbitMQ/Kafka и другие брокеры развязывают отправителя и получателя по времени. Transactional Outbox снижает риск потери события; at-least-once означает, что consumer должен быть идемпотентным.',
        'WebSockets и SignalR подходят для двунаправленных real-time сценариев. Не используйте постоянное соединение, если периодического HTTP-обмена достаточно.',
        'Rate limiting, concurrency limit и backpressure защищают downstream системы. Для сообщений балансируйте PrefetchCount и ConcurrentMessageLimit.',
        'BackgroundService — долгоживущий сервис; для scoped работы создавайте scope на итерацию и передавайте stoppingToken в I/O и ожидания. Для надёжного распределённого планирования учитывайте координацию нескольких экземпляров.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'public sealed class OutboxWorker(IServiceScopeFactory scopeFactory) : BackgroundService\n{\n    protected override async Task ExecuteAsync(CancellationToken stoppingToken)\n    {\n        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));\n        while (await timer.WaitForNextTickAsync(stoppingToken))\n        {\n            await using var scope = scopeFactory.CreateAsyncScope();\n            var processor = scope.ServiceProvider.GetRequiredService<IOutboxProcessor>();\n            await processor.ProcessBatchAsync(stoppingToken);\n        }\n    }\n}'
      },
      keyTakeaways: [
        'REST, gRPC и брокеры оптимизируют разные типы взаимодействия.',
        'Сглаживайте нагрузку лимитами и backpressure, а не бесконечной очередью.',
        'BackgroundService создаёт scope для scoped зависимости и поддерживает graceful stop.'
      ]
    },
    {
      id: 'system-design',
      title: 'Фреймворк System Design интервью',
      summary: 'Сначала уточните требования и инварианты; затем предложите минимальную архитектуру и разберите отказы.',
      body: [
        'Начните с требований: read/write нагрузка, latency/SLO, объём данных, согласованность, retention, безопасность и ожидаемые ошибки. Уточните, что является критичным бизнес-инвариантом.',
        'Нарисуйте high-level границы: API, база, кэш, брокер, внешние зависимости. Для каждого потока покажите владельца данных и синхронные/асинхронные переходы.',
        'Определите схему и write/read paths. Для команд защитите инварианты транзакцией/ограничением и идемпотентностью; для запросов обоснуйте индексы, проекции, кэш или read replica.',
        'Назовите bottlenecks и SPOF: pool starvation, cache stampede, broker backlog, retry storm, dual write, hot partition. Для каждого предложите наблюдаемый сигнал и механизм смягчения.',
        'Завершите деградацией и эксплуатацией: retries с бюджетом, circuit breaker, backpressure, Outbox/Inbox, tracing, метрики, алерты и безопасное восстановление.'
      ],
      code: {
        lang: 'bash',
        caption: 'Порядок разбора задачи',
        snippet: '1. Требования, SLO, read/write, инварианты\n2. API и границы компонентов\n3. Модель данных и read/write paths\n4. Bottlenecks, отказные сценарии, масштабирование\n5. Observability, безопасность, rollout и стоимость'
      },
      keyTakeaways: [
        'Объясняйте компромиссы и требования, а не перечисляйте модные технологии.',
        'Явно разделяйте строгий write path и потенциально устаревающий read path.',
        'Для каждого крупного риска называйте метрику/трассу и план восстановления.'
      ]
    }
  ],
  traps: [
    {
      question: 'Почему не заменить все PostgreSQL integration tests на InMemory provider?',
      badAnswer: 'Любая проверка C# логики эквивалентна тесту с production БД.',
      strongAnswer: 'InMemory/SQLite не повторяют PostgreSQL dialect, типы, блокировки, ограничения и миграции. Оставьте быстрые unit-тесты для домена, а критичные persistence сценарии проверяйте на реальном provider.'
    },
    {
      question: 'Что не так с logger.LogInformation($"Order {id} created")?',
      badAnswer: 'Ничего, это самый простой формат сообщения.',
      strongAnswer: 'Интерполяция теряет структурированные поля и создаёт строку заранее. Используйте message template: LogInformation("Order {OrderId} created", id).'
    },
    {
      question: 'Почему нельзя добавить userId и request body в метрики Prometheus?',
      badAnswer: 'Чем больше tags, тем полезнее дашборд.',
      strongAnswer: 'Высокая кардинальность раздувает число временных рядов и может раскрывать чувствительные данные. Идентификаторы оставьте в логах/трассах, метрики тегируйте ограниченными категориями.'
    },
    {
      question: 'Почему POST сразу после создания может вернуть 404 при чтении с replica?',
      badAnswer: 'Команда не сохранилась, потому что read replica отстаёт.',
      strongAnswer: 'Команда могла сохраниться на primary, а replica ещё не получила изменение. Возвращайте созданный ресурс в ответе или маршрутизируйте read-your-own-writes на primary.'
    },
    {
      question: 'Когда следует переходить от modular monolith к микросервисам?',
      badAnswer: 'Как только приложение выросло больше одного проекта.',
      strongAnswer: 'Когда есть конкретная потребность в независимом deploy/масштабировании/владении командами и организация готова к сетевым сбоям, eventual consistency и распределённой наблюдаемости.'
    },
    {
      question: 'Как обрабатывать повторный POST оплаты после timeout?',
      badAnswer: 'Повторить запрос несколько раз, пока не придёт 200.',
      strongAnswer: 'Timeout не доказывает, что удалённая операция не выполнена. Используйте idempotency key и повторы только по согласованному контракту.'
    },
    {
      question: 'Можно ли внедрять DbContext напрямую в BackgroundService?',
      badAnswer: 'Да, BackgroundService использует один контекст постоянно.',
      strongAnswer: 'BackgroundService — singleton, DbContext scoped и не потокобезопасен. Создавайте scope через IServiceScopeFactory на единицу фоновой работы.'
    }
  ],
  labs: [
    {
      id: 'testcontainers-api',
      title: 'WebApplicationFactory и Testcontainers',
      goal: 'Протестировать HTTP endpoint и реальные PostgreSQL/Redis без фиксированных портов.',
      steps: [
        'Создай integration test project и fixture, которая запускает контейнеры с закреплёнными image tags.',
        'Пробрось dynamic connection strings в тестовый host через ConfigureWebHost/UseSetting.',
        'Выполни реальный POST/GET сценарий через HttpClient фабрики и проверь состояние в PostgreSQL и кэше.',
        'Настрой очистку данных между тестами и корректный async teardown контейнеров.'
      ],
      verify: 'Тестовый запуск сам стартует зависимости на выделенных портах, проверяет API и завершает контейнеры без состояния между прогонами.'
    },
    {
      id: 'docker-observability',
      title: 'Multi-stage Docker, readiness и структурированные логи',
      goal: 'Собрать production-ориентированный образ с non-root запуском и диагностируемой ошибкой API.',
      steps: [
        'Напиши multi-stage Dockerfile и .dockerignore; запускай runtime image от non-root пользователя.',
        'Добавь liveness/readiness endpoints и подключи проверки необходимых зависимостей только к readiness.',
        'Настрой structured logging и Problem Details с безопасными requestId/traceId.',
        'Собери образ и проверь контейнер, health status, логи и формат ответа ошибки.'
      ],
      verify: 'Образ запускается без root, readiness отражает доступность критичных зависимостей, а trace/request ID связывает ошибку с логами.'
    },
    {
      id: 'wms-system-design',
      title: 'System Design: резервирование складского остатка',
      goal: 'Разделить высоконагруженное чтение и строго согласованный write path без overselling.',
      steps: [
        'Опиши требования и инвариант: остаток не должен стать отрицательным при повторных/параллельных POST.',
        'Спроектируй write path с idempotency key, UNIQUE constraint, короткой транзакцией и блокировкой/атомарным условием.',
        'Спроектируй read path с кэшем, TTL, защитой от stampede и поведением при отказе Redis.',
        'Опиши инвалидацию кэша после commit, метрики, алерты и graceful degradation.'
      ],
      verify: 'Два конкурирующих запроса не могут списать больше доступного остатка, а повтор того же ключа не создаёт второй эффект.'
    },
    {
      id: 'worker-review',
      title: 'Архитектурное ревью фонового consumer',
      goal: 'Найти captive dependency, dual write, неограниченный retry и race при дедупликации.',
      steps: [
        'Проверь lifetime BackgroundService и создай scoped dependency через IServiceScopeFactory.',
        'Замени прямую запись в БД плюс публикацию на Transactional Outbox.',
        'Настрой короткий retry, delayed redelivery, prefetch и concurrency limit под ресурсы.',
        'Замени Any-then-insert дедупликацию на Inbox или атомарный уникальный ключ.'
      ],
      verify: 'Разбери четыре отказных сценария и покажи, как consumer переживает restart, redelivery и конкурентный дубль.'
    },
    {
      id: 'incident-review',
      title: 'Incident review: API latency и connection pool timeout',
      goal: 'Составить план диагностики деградации запроса, пула соединений и базы.',
      steps: [
        'Начни с trace waterfall и метрик Npgsql pool waiting/busy, latency и error rate.',
        'Проверь pg_stat_activity, долгие транзакции, locks и удержание соединений.',
        'Исследуй SQL и планы через EXPLAIN (ANALYZE, BUFFERS); проверь N+1, индексы и объём materialization.',
        'Предложи постепенные изменения read path, проекцию/SQL, cache или replica и план проверки до/после.'
      ],
      verify: 'Диагноз опирается на трассы и метрики; меры устраняют первопричину, а не просто увеличивают Max Pool Size.'
    }
  ]
};

export default block6;
