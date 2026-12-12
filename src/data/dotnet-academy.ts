// ══════════════════════════════════════════════════════════════════════════════
// ОФЛАЙН-АКАДЕМИЯ .NET (9 БЛОКОВ: ГАЙДЫ, МИНИ-ЛАБЫ, КВИЗЫ) + КАРЬЕРНЫЙ ШТАБ РФ → ЯПОНИЯ
// ══════════════════════════════════════════════════════════════════════════════

import type { FlashcardBlockId } from './dotnet';

export interface DotnetQuizQuestion {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly [string, string, string, string];
  readonly answerIndex: 0 | 1 | 2 | 3;
  readonly explanation: string;
  readonly fsrsFront: string;
  readonly fsrsBack: string;
}

export interface DotnetGuideItem {
  readonly title: string;
  readonly body: string;
  readonly trap?: string;
}

export interface DotnetBlockModule {
  readonly blockId: FlashcardBlockId;
  readonly lessonId: string;
  readonly title: string;
  readonly levelTag: 'Middle' | 'Middle+' | 'Senior';
  readonly summary: string;
  readonly guides: readonly DotnetGuideItem[];
  readonly labTitle: string;
  readonly labSpec: string;
  readonly labChecklist: readonly string[];
  readonly quiz: readonly DotnetQuizQuestion[];
}

export interface CareerTemplate {
  readonly id: string;
  readonly tag: string;
  readonly title: string;
  readonly desc: string;
  readonly content: string;
}

export interface CareerScript {
  readonly id: string;
  readonly situation: string;
  readonly question: string;
  readonly answer: string;
  readonly keyRule: string;
}

export interface PortfolioProjectPlan {
  readonly id: string;
  readonly title: string;
  readonly stack: string;
  readonly goal: string;
  readonly checks: readonly { readonly id: string; readonly label: string }[];
}

export interface CareerChecklistItem {
  readonly id: string;
  readonly track: 'rf' | 'jp' | 'portfolio';
  readonly label: string;
  readonly hint: string;
}

export const DOTNET_BLOCK_MODULES: readonly DotnetBlockModule[] = [
  {
    blockId: 1,
    lessonId: 'net_b1',
    title: 'Блок 1 · C#, CLR, Память и GC',
    levelTag: 'Middle',
    summary: 'Поколения GC (Gen0/1/2/LOH), boxing/unboxing, Span<T>, ref struct и неизменяемость строк.',
    guides: [
      {
        title: 'Стек vs Куча, LOH (85 000 байт)',
        body: 'Значимые типы живут там, где объявлены (внутри класса — на куче!). Массивы >= 85 000 байт попадают в Large Object Heap и собираются только на Gen2.',
        trap: 'Ловушка на собесе: «struct всегда на стеке» — НЕВЕРНО! Поле-структура внутри class или замыкание лямбды переносит его в кучу.',
      },
      {
        title: 'Span<T> и ReadOnlySpan<T>',
        body: 'Позволяют резать массивы и строки без аллокаций. Так как это ref struct, их нельзя боксить или хранить в полях async-метода.',
      },
    ],
    labTitle: 'Мини-лаба: парсер CSV без аллокаций на ReadOnlySpan<char>',
    labSpec: 'Напиши консольную утилиту, которая парсит 100 000 строк транзакций через ReadOnlySpan<char> + Slice вместо string.Split и сравни Gen0 аллокации через BenchmarkDotNet.',
    labChecklist: [
      'Заменить string.Split на цикл с IndexOf и Slice',
      'Использовать ArrayPool<byte>.Shared для буфера чтения',
      'Замерить Allocated bytes до и после рефакторинга',
    ],
    quiz: [
      {
        id: 'net1_q1',
        prompt: 'При каком размере объект в .NET попадает в Large Object Heap (LOH)?',
        options: ['От 4 КБ', 'От 85 000 байт (~83 КБ)', 'От 1 МБ', 'Только строки любой длины'],
        answerIndex: 1,
        explanation: 'Объекты размером >= 85 000 байт аллоцируются напрямую в LOH и очищаются только при полной сборке Gen2.',
        fsrsFront: 'Порог LOH в .NET и чем он опасен?',
        fsrsBack: '>= 85 000 байт; собирается только на Gen2 (Stop-the-World паузы и фрагментация). Лечится ArrayPool<T>.',
      },
      {
        id: 'net1_q2',
        prompt: 'Почему структуру, реализующую интерфейс, опасно передавать как параметр типа IComparable?',
        options: ['Код не скомпилируется', 'Происходит boxing — аллокация обёртки в куче', 'Значение обнулится', 'Вызовется финализатор'],
        answerIndex: 1,
        explanation: 'Приведение struct к интерфейсу создаёт копию на куче (boxing). Избегай через generic-ограничение where T : IComparable.',
        fsrsFront: 'Как избежать boxing структуры при работе с интерфейсом?',
        fsrsBack: 'Использовать generic-ограничение `where T : IMyInterface` вместо параметра типа интерфейса.',
      },
      {
        id: 'net1_q3',
        prompt: 'Почему Span<T> нельзя использовать как поле обычного класса или через await?',
        options: ['Он слишком медленный', 'Это ref struct — обязан жить только на стеке', 'Он не поддерживает строки', 'Он работает только в .NET Framework'],
        answerIndex: 1,
        explanation: 'ref struct гарантирует нахождение на стеке. Для async-методов используй Memory<T>.',
        fsrsFront: 'Чем отличается Span<T> от Memory<T>?',
        fsrsBack: 'Span<T> — ref struct (только стек, нельзя через await). Memory<T> — обычная структура, можно хранить в полях и передавать в async.',
      },
    ],
  },
  {
    blockId: 2,
    lessonId: 'net_b2',
    title: 'Блок 2 · Async/Await, ThreadPool и Concurrency',
    levelTag: 'Middle',
    summary: 'Машина состояний async, CancellationToken, deadlock через .Result, ValueTask и System.Threading.Channels.',
    guides: [
      {
        title: 'Почему .Result и .Wait() убивают ASP.NET Core',
        body: 'Блокировка потоков ThreadPool ведёт к Thread Pool Starvation: новые запросы ждут освобождения потока, а thread injection добавляет потоки медленно (1-2/сек).',
        trap: 'Ловушка: async void нельзя поймать через try/catch снаружи — необработанное исключение роняет весь процесс.',
      },
      {
        title: 'ValueTask и Channels',
        body: 'ValueTask<T> экономит аллокацию Task на горячем пути (например, hit в кэше), но его нельзя await дважды. Channel<T> — идеальная async-очередь producer/consumer.',
      },
    ],
    labTitle: 'Мини-лаба: Background Worker на Channel<T> с Graceful Shutdown',
    labSpec: 'Реализуй IHostedService, принимающий задачи через BoundedChannel<T> (FullMode = Wait) и корректно дообрабатывающий очередь при получении CancellationToken.',
    labChecklist: [
      'Прокинуть CancellationToken во все I/O-вызовы (DB / HttpClient)',
      'Настроить BoundedChannelOptions с лимитом backpressure',
      'Обработать OperationCanceledException без ложных Error-логов',
    ],
    quiz: [
      {
        id: 'net2_q1',
        prompt: 'Что произойдёт при необработанном исключении внутри метода `async void`?',
        options: ['Исключение тихо проглотится', 'Его поймает внешний try/catch', 'Процесс упадёт (UnhandledException)', 'Метод просто вернёт null'],
        answerIndex: 2,
        explanation: 'async void не возвращает Task, поэтому исключение уходит прямо в SynchronizationContext/ThreadPool и роняет процесс.',
        fsrsFront: 'Почему async void опасен в .NET (кроме обработчиков UI-событий)?',
        fsrsBack: 'Нельзя await и нельзя перехватить исключение снаружи — оно роняет весь процесс.',
      },
      {
        id: 'net2_q2',
        prompt: 'Чего НЕЛЬЗЯ делать с объектом ValueTask<T>?',
        options: ['Возвращать из интерфейса', 'Делать await дважды на одном экземпляре', 'Использовать в .NET 8', 'Преобразовывать через AsTask()'],
        answerIndex: 1,
        explanation: 'Под капотом ValueTask может использовать переиспользуемый IValueTaskSource — повторный await вызывает неопределённое поведение.',
        fsrsFront: 'Главные ограничения ValueTask<T>?',
        fsrsBack: 'Нельзя await дважды, нельзя .Result до завершения, нельзя одновременно ожидать из разных потоков (сначала вызови .AsTask()).',
      },
      {
        id: 'net2_q3',
        prompt: 'К чему приводит массовый вызов `.Result` в контроллерах ASP.NET Core под нагрузкой?',
        options: ['К ускорению ответа', 'К Thread Pool Starvation и резкому росту latency', 'К очистке кэша', 'Ни к чему, в ASP.NET Core нет SynchronizationContext'],
        answerIndex: 1,
        explanation: 'Даже без SynchronizationContext (дедлока) блокирующие вызовы съедают все потоки ThreadPool, вызывая голодание и тайм-ауты.',
        fsrsFront: 'Чем опасен .Result в ASP.NET Core, если там нет SynchronizationContext?',
        fsrsBack: 'Thread Pool Starvation: потоки простаивают в ожидании I/O, новые запросы встают в очередь и падают по таймауту.',
      },
    ],
  },
  {
    blockId: 3,
    lessonId: 'net_b3',
    title: 'Блок 3 · ASP.NET Core, DI, Middleware и HTTP',
    levelTag: 'Middle',
    summary: 'Конвейер Middleware, Captive Dependency в DI, IHttpClientFactory, ProblemDetails и JWT/OAuth.',
    guides: [
      {
        title: 'DI Lifetimes и Captive Dependency',
        body: 'Singleton живёт всё время работы приложения, Scoped — один HTTP-запрос, Transient — каждый resolve. Внедрение Scoped (например DbContext) в Singleton создаёт утечку и гонки данных.',
        trap: 'Включи ValidateScopes = true (в Development включено по умолчанию), а в BackgroundService (Singleton) всегда создавай IServiceScopeFactory.CreateScope().',
      },
      {
        title: 'IHttpClientFactory и Socket Exhaustion',
        body: 'Создание `new HttpClient()` в каждом запросе оставляет сокеты в состоянии TIME_WAIT. Используй Typed Client через AddHttpClient<T>() — он переиспользует HttpMessageHandler и обновляет DNS.',
      },
    ],
    labTitle: 'Мини-лаба: Global Exception Handler (IExceptionHandler) + ProblemDetails',
    labSpec: 'Подключи IExceptionHandler в ASP.NET Core 8, маппинг доменных ошибок в RFC 7807 ProblemDetails с TraceId и Correlation-Id middleware.',
    labChecklist: [
      'Зарегистрировать IExceptionHandler и AddProblemDetails()',
      'Прокидывать X-Correlation-Id в LogContext (Serilog / ILogger BeginScope)',
      'Настроить RateLimiter (FixedWindow / SlidingWindow) на публичном endpoint',
    ],
    quiz: [
      {
        id: 'net3_q1',
        prompt: 'Что такое Captive Dependency в DI-контейнере ASP.NET Core?',
        options: ['Циклическая ссылка', 'Внедрение Scoped-сервиса внутрь Singleton', 'Забытый вызов AddControllers()', 'Слишком много Transient-сервисов'],
        answerIndex: 1,
        explanation: 'Singleton захватывает Scoped-зависимость (например DbContext) на всю жизнь процесса, ломая потокобезопасность и память.',
        fsrsFront: 'Что такое Captive Dependency и как инжектить DbContext в IHostedService?',
        fsrsBack: 'Захват Scoped-сервиса внутри Singleton. Решение: инжектить IServiceScopeFactory и открывать `using var scope = factory.CreateScope()`.',
      },
      {
        id: 'net3_q2',
        prompt: 'Зачем в ASP.NET Core нужен IHttpClientFactory вместо `using var c = new HttpClient()`?',
        options: ['Он сжимает JSON', 'Предотвращает Socket Exhaustion и обновляет DNS через пул HttpMessageHandler', 'Только для gRPC', 'Для работы с куками'],
        answerIndex: 1,
        explanation: 'Постоянный dispose HttpClient исчерпывает эфемерные порты (TIME_WAIT), а вечный static HttpClient не видит смены DNS.',
        fsrsFront: 'Зачем нужен IHttpClientFactory?',
        fsrsBack: 'Переиспользует пул HttpMessageHandler (нет Socket Exhaustion) и пересоздаёт их каждые 2 мин (учитывает DNS-изменения).',
      },
      {
        id: 'net3_q3',
        prompt: 'В каком порядке должен идти middleware UseAuthentication() относительно UseAuthorization()?',
        options: ['Порядок не важен', 'UseAuthentication() строго ДО UseAuthorization()', 'UseAuthorization() до UseAuthentication()', 'UseAuthentication() в самом конце после MapControllers()'],
        answerIndex: 1,
        explanation: 'Сначала нужно установить личность (HttpContext.User), и только затем проверять права доступа.',
        fsrsFront: 'Правильный порядок базового Middleware pipeline в ASP.NET Core?',
        fsrsBack: 'ExceptionHandler → HttpsRedirection → Routing → Cors → Authentication → Authorization → RateLimiter → Endpoints.',
      },
    ],
  },
  {
    blockId: 4,
    lessonId: 'net_b4',
    title: 'Блок 4 · EF Core, SQL и PostgreSQL',
    levelTag: 'Middle',
    summary: 'AsNoTracking, N+1 и SplitQuery, B-Tree / GIN индексы, EXPLAIN ANALYZE, уровни изоляции и MVCC.',
    guides: [
      {
        title: 'Оптимизация EF Core на чтении и записи',
        body: 'Для GET-запросов всегда используй `.AsNoTracking()` и проекцию `.Select(x => new Dto(...))`, чтобы не тянуть лишние колонки и не грузить ChangeTracker. Для массового обновления — `ExecuteUpdateAsync`.',
        trap: 'Ловушка: `IEnumerable<T>` вместо `IQueryable<T>` переносит фильтрацию `.Where()` из SQL в память приложения!',
      },
      {
        title: 'PostgreSQL EXPLAIN ANALYZE и MVCC',
        body: 'Смотри на `Seq Scan` vs `Index Scan`, `Buffers: shared hit/read` и расхождение estimated vs actual rows. Помни, что в Postgres `Read Committed` не даёт Dirty Read, а `UPDATE` создаёт новую версию строки (vacuum).',
      },
    ],
    labTitle: 'Мини-лаба: разгон медленного EF Core запроса с 800 мс до <15 мс',
    labSpec: 'Найди N+1 через логирование SQL, замени Include-декартово произведение на проекцию + составной индекс (status, created_at DESC) и проверь план через EXPLAIN (ANALYZE, BUFFERS).',
    labChecklist: [
      'Включить логирование SQL и найти лишние round-trips',
      'Добавить составной индекс под WHERE + ORDER BY (Leftmost Prefix)',
      'Заменить Offset-пагинацию на Keyset (Seek) pagination',
    ],
    quiz: [
      {
        id: 'net4_q1',
        prompt: 'Что произойдёт, если передать DbSet в метод, принимающий `IEnumerable<Order>` и вызвать там `.Where(...)`?',
        options: ['EF Core переведёт Where в SQL', 'Вся таблица выгрузится в память и фильтрация пройдёт в C#', 'Вылетит ошибка компиляции', 'Запрос вернёт пустой список'],
        answerIndex: 1,
        explanation: 'IEnumerable использует LINQ to Objects — SQL-запрос выполнится без WHERE, вытянув все строки в RAM.',
        fsrsFront: 'IQueryable vs IEnumerable в EF Core?',
        fsrsBack: 'IQueryable строит Expression Tree и транслируется в SQL на стороне БД. IEnumerable фильтрует уже в памяти процесса после выгрузки таблицы.',
      },
      {
        id: 'net4_q2',
        prompt: 'Зачем нужен `.AsSplitQuery()` при нескольких `.Include()` коллекций?',
        options: ['Ускоряет INSERT', 'Избегает Cartesian Explosion (декартова взрыва строк)', 'Отключает транзакции', 'Сжимает JSONB'],
        answerIndex: 1,
        explanation: 'Один JOIN по 2+ коллекциям перемножает количество строк; AsSplitQuery разбивает это на несколько компактных SELECT.',
        fsrsFront: 'Когда использовать AsSplitQuery() в EF Core?',
        fsrsBack: 'При Include нескольких 1-to-many коллекций, чтобы избежать Cartesian Explosion. Но помни о согласованности данных между запросами.',
      },
      {
        id: 'net4_q3',
        prompt: 'Будет ли использован составной B-Tree индекс `(user_id, created_at)` для запроса `WHERE created_at > now() - interval \'1 day\'`?',
        options: ['Да, всегда', 'Нет, нарушено правило левого префикса (Leftmost Prefix)', 'Только при Read Committed', 'Только если есть VACUUM'],
        answerIndex: 1,
        explanation: 'Обычный B-Tree индекс отсортирован сначала по user_id, поэтому поиск только по второй колонке обычно не может эффективно использовать этот индекс.',
        fsrsFront: 'Правило Leftmost Prefix для составного B-Tree индекса (A, B, C)?',
        fsrsBack: 'Индекс работает для (A), (A, B), (A, B, C), но не для (B) или (B, C) без A. Сначала ставь равенства (=), потом диапазоны (>, <, BETWEEN).',
      },
    ],
  },
  {
    blockId: 5,
    lessonId: 'net_b5',
    title: 'Блок 5 · Тестирование, Testcontainers и Архитектура',
    levelTag: 'Middle',
    summary: 'Пирамида тестов, интеграционные тесты с Testcontainers (PostgreSQL), Clean/Vertical Slice Architecture.',
    guides: [
      {
        title: 'Почему InMemory EF Core — плохая замена PostgreSQL в тестах',
        body: 'InMemory-провайдер не проверяет транзакции, raw SQL, ограничения уникальности, индексы и диалект Postgres. Золотой стандарт в 2026+ — WebApplicationFactory + Testcontainers.PostgreSql.',
      },
      {
        title: 'Vertical Slice vs Clean Architecture',
        body: 'Не плоди 15 пустых слоёв-обёрток ради «чистоты». Группируй код по фичам (Feature Folders), держи бизнес-правила в доменной модели, а инфраструктуру за узкими портами.',
      },
    ],
    labTitle: 'Мини-лаба: интеграционный тест API на WebApplicationFactory + Testcontainers',
    labSpec: 'Подними реальный PostgreSQL в Docker через Testcontainers, прогони миграции EF Core в IAsyncLifetime и протестируй POST → GET → 409 Conflict.',
    labChecklist: [
      'Реализовать IAsyncLifetime с общим контейнером на фикстуру (IClassFixture)',
      'Подменить строку подключения через WebApplicationFactory.ConfigureWebHost',
      'Очищать таблицы между тестами (Respawn или TRUNCATE)',
    ],
    quiz: [
      {
        id: 'net5_q1',
        prompt: 'Почему для тестирования репозиториев EF Core рекомендуют Testcontainers вместо UseInMemoryDatabase?',
        options: ['Testcontainers не требует Docker', 'InMemory не проверяет SQL-диалект, транзакции и ограничения БД', 'InMemory удалён из .NET 8', 'Testcontainers быстрее на 100x'],
        answerIndex: 1,
        explanation: 'InMemory пропускает SQL-ошибки, unique constraints, raw SQL и особенности PostgreSQL.',
        fsrsFront: 'Почему UseInMemoryDatabase плох для интеграционных тестов EF Core?',
        fsrsBack: 'Не реляционная БД: игнорирует транзакции, FK/Unique constraints, SQL-трансляцию и миграции. Используй Testcontainers.',
      },
      {
        id: 'net5_q2',
        prompt: 'В чём разница между Mock и Stub в юнит-тестах?',
        options: ['Нет разницы', 'Stub просто возвращает заготовленные данные, а Mock проверяет факт/параметры вызова', 'Mock работает только с БД', 'Stub запрещён в xUnit'],
        answerIndex: 1,
        explanation: 'Stub изолирует зависимости (подставляет вход), Mock проверяет поведение (Verify что метод вызвался 1 раз).',
        fsrsFront: 'Отличие Stub от Mock?',
        fsrsBack: 'Stub — заглушка, возвращающая тестовые данные. Mock — проверяет взаимодействие (что метод был вызван с нужными аргументами).',
      },
      {
        id: 'net5_q3',
        prompt: 'Какой принцип SOLID нарушается, если интерфейс `IRepository` обязывает реализовывать 20 методов, когда сервису нужен только `GetById`?',
        options: ['SRP', 'ISP (Interface Segregation Principle)', 'LSP', 'OCP'],
        answerIndex: 1,
        explanation: 'Принцип разделения интерфейсов (ISP): клиенты не должны зависеть от методов, которые они не используют.',
        fsrsFront: 'Принцип ISP (Interface Segregation) на практике в .NET?',
        fsrsBack: 'Разделяй «толстые» интерфейсы на узкие контракты (например IOrderReader и IOrderWriter), чтобы классы не реализовывали лишние методы.',
      },
    ],
  },
  {
    blockId: 6,
    lessonId: 'net_b6',
    title: 'Блок 6 · Docker, Linux и CI/CD для .NET',
    levelTag: 'Middle',
    summary: 'Multi-stage Dockerfile, non-root пользователь (chiseled images), SIGTERM, Healthchecks и GitHub Actions.',
    guides: [
      {
        title: 'Production Dockerfile для .NET 8/9',
        body: 'Stage 1: `mcr.microsoft.com/dotnet/sdk` (сначала COPY .csproj + dotnet restore для кэша слоёв!). Stage 2: `aspnet:8.0-noble-chiseled` (минимальный размер и атака, запуск от non-root UID 1654).',
      },
      {
        title: 'Healthchecks: Liveness vs Readiness',
        body: '`/health/live` проверяет, что процесс не завис (без походов в БД!). `/health/ready` проверяет доступность PostgreSQL/Redis, чтобы оркестратор не слал трафик в неготовый под.',
      },
    ],
    labTitle: 'Мини-лаба: Production Dockerfile + docker-compose + GitHub Actions',
    labSpec: 'Собери multi-stage образ <120 МБ от non-root, добавь /health/live и /health/ready и пайплайн CI (restore → build → test → docker build).',
    labChecklist: [
      'Отделить COPY *.csproj + dotnet restore от COPY . для кэширования слоёв',
      'Запустить контейнер от пользователя $APP_UID (не root)',
      'Разделить liveness и readiness healthchecks',
    ],
    quiz: [
      {
        id: 'net6_q1',
        prompt: 'Зачем в Dockerfile сначала копировать только `.csproj` и делать `dotnet restore`, и лишь потом копировать остальной код?',
        options: ['Иначе dotnet не соберётся', 'Чтобы Docker кэшировал слой NuGet-пакетов при правках .cs файлов', 'Для уменьшения прав root', 'Это нужно только в Windows'],
        answerIndex: 1,
        explanation: 'Пока зависимости в .csproj не менялись, слой restore берётся из кэша за 0 секунд.',
        fsrsFront: 'Как ускорить сборку .NET в Docker за счёт layer caching?',
        fsrsBack: 'Сначала COPY *.sln и *.csproj → `dotnet restore`, и только следующим слоем `COPY . .` → `dotnet publish`.',
      },
      {
        id: 'net6_q2',
        prompt: 'Почему в Liveness-пробу (`/health/live`) НЕЛЬЗЯ включать проверку подключения к PostgreSQL?',
        options: ['БД не умеет отвечать на HTTP', 'При кратком сбое БД Kubernetes начнёт перезапускать все поды приложения по кругу (cascading restart)', 'Это слишком дёшево', 'ASP.NET Core это запрещает'],
        answerIndex: 1,
        explanation: 'Liveness проверяет сам процесс; зависимости (БД, Redis, брокер) проверяет Readiness, просто временно снимая трафик с пода.',
        fsrsFront: 'Разница между Liveness и Readiness health checks?',
        fsrsBack: 'Liveness — жив ли сам процесс (при провале — рестарт). Readiness — готов ли принимать трафик (БД/Redis; при провале — убрать из балансировщика).',
      },
      {
        id: 'net6_q3',
        prompt: 'Какой сигнал Linux отправляет контейнеру перед принудительным убийством (SIGKILL) для Graceful Shutdown?',
        options: ['SIGHUP', 'SIGTERM', 'SIGINT', 'SIGSTOP'],
        answerIndex: 1,
        explanation: 'Docker/K8s шлёт SIGTERM, .NET Host переводит IHostApplicationLifetime.ApplicationStopping и даёт окну (по умолчанию 30с) завершить запросы.',
        fsrsFront: 'Как .NET обрабатывает Graceful Shutdown в контейнере?',
        fsrsBack: 'Слушает SIGTERM → триггерит CancellationToken в IHostApplicationLifetime → дорабатывает текущие запросы до таймаута перед SIGKILL.',
      },
    ],
  },
  {
    blockId: 7,
    lessonId: 'net_b7',
    title: 'Блок 7 · System Design, Кэширование и Идемпотентность',
    levelTag: 'Middle+',
    summary: 'Cache-Aside, Cache Stampede, Idempotency-Key, Rate Limiting, горизонтальное масштабирование и репликация БД.',
    guides: [
      {
        title: 'Кэширование: Cache-Aside, Stampede и HybridCache',
        body: 'В Cache-Aside приложение сначала смотрит в Redis, при miss читает БД и кладёт в Redis с TTL + случайным jitter. При падении популярного ключа 1000 потоков могут одновременно ударить в БД (Cache Stampede / Thundering Herd) — лечится per-key lock (SingleFlight) или .NET 9 HybridCache.',
        trap: 'Ловушка на System Design: не кэшируй без стратегии инвалидации и не забывай про Cache Penetration (запросы несуществующих ID → кэшируй пустой маркер на короткий TTL или Bloom filter).',
      },
      {
        title: 'Идемпотентность платежей и API (Idempotency-Key)',
        body: 'При сетевом таймауте клиент повторит POST /payments. Клиент передаёт уникальный `Idempotency-Key` (UUID). Сервер в одной транзакции с бизнес-операцией сохраняет ключ в таблице `idempotency_keys (key UNIQUE, response_json)` — повторный запрос возвращает сохранённый ответ без двойного списания.',
        trap: 'Обязательно ограничивай область ключа `(user_id, idempotency_key)` и проверяй хэш тела запроса, чтобы другой payload с тем же ключом вернул 422/409.',
      },
      {
        title: 'Фреймворк ответа на System Design (45 минут)',
        body: '1) Требования (функциональные + нефункциональные: RPS, p99, consistency) → 2) Оценка нагрузки (QPS, объём диска/трафика) → 3) High-level схема (LB → API → Cache → DB/Queue) → 4) Deep Dive в узкие места (шардирование, репликация, отказоустойчивость).',
      },
    ],
    labTitle: 'Мини-лаба: Idempotency Middleware + Redis Stampede Protection',
    labSpec: 'Реализуй фильтр/middleware проверки `Idempotency-Key` поверх PostgreSQL UNIQUE constraint + кэш-обёртку с SemaphoreSlim/jitter для защиты от Cache Stampede.',
    labChecklist: [
      'Спроектировать таблицу idempotency_keys с UNIQUE (user_id, key) и TTL-очисткой',
      'Вернуть 409 Conflict при параллельном запросе с тем же ключом в статусе InProgress',
      'Добавить TTL jitter (±15%) для предотвращения одновременного протухания ключей',
    ],
    quiz: [
      {
        id: 'net7_q1',
        prompt: 'Что такое Cache Stampede (Thundering Herd) и как от него защититься?',
        options: ['Переполнение диска Redis', 'Массовый одновременный удар запросов в БД при истечении горячего ключа; лечится per-key lock (SingleFlight) и TTL jitter', 'Потеря данных при рестарте БД', 'Утечка памяти в LOH'],
        answerIndex: 1,
        explanation: 'Когда популярный ключ протухает, сотни потоков одновременно идут в БД. SingleFlight пропускает 1 поток, остальные ждут его результат.',
        fsrsFront: 'Cache Stampede (Thundering Herd): суть и способы защиты?',
        fsrsBack: 'Сотни запросов бьют в БД при miss одного горячего ключа. Защита: per-key lock / HybridCache (SingleFlight), TTL jitter, фоновое обновление.',
      },
      {
        id: 'net7_q2',
        prompt: 'Как гарантировать отсутствие двойного списания при сетевом ретрае POST /orders?',
        options: ['Увеличить таймаут HTTP', 'Использовать Idempotency-Key с UNIQUE-ограничением в одной транзакции с созданием заказа', 'Переключиться на GET-запрос', 'Отключить ретраи на клиенте'],
        answerIndex: 1,
        explanation: 'Клиент шлёт Idempotency-Key, сервер атомарно фиксирует ключ + заказ в одной транзакции БД и возвращает кэшированный ответ при повторе.',
        fsrsFront: 'Как реализовать идемпотентность POST API?',
        fsrsBack: 'Заголовок Idempotency-Key + таблица с UNIQUE (user_id, key) в одной транзакции с бизнес-изменением; повтор отдаёт сохранённый ответ.',
      },
      {
        id: 'net7_q3',
        prompt: 'Какой алгоритм Rate Limiting лучше всего сглаживает всплески трафика на границе минуты?',
        options: ['Fixed Window', 'Sliding Window / Token Bucket', 'Random Drop', 'Round Robin'],
        answerIndex: 1,
        explanation: 'Fixed Window допускает двойной всплеск на стыке 0:59 и 1:00; Token Bucket и Sliding Window контролируют темп равномерно.',
        fsrsFront: 'Недостаток Fixed Window Rate Limiter и альтернативы?',
        fsrsBack: 'Двойной всплеск трафика на границе окна (0:59 + 1:00). Альтернативы: Sliding Window Log/Counter, Token Bucket, Leaky Bucket.',
      },
    ],
  },
  {
    blockId: 8,
    lessonId: 'net_b8',
    title: 'Блок 8 · Распределённые системы, Kafka/RabbitMQ и Outbox',
    levelTag: 'Senior',
    summary: 'Dual-Write проблема, Transactional Outbox, At-Least-Once + Idempotent Consumer, Saga, Retry/DLQ и CAP.',
    guides: [
      {
        title: 'Проблема Dual-Write и Transactional Outbox',
        body: 'Если сделать `await db.SaveChangesAsync()` и следом `await kafka.PublishAsync()`, процесс может упасть между ними — заказ в БД есть, события в Kafka нет! Решение: в ТОЙ ЖЕ транзакции БД пишем строку в таблицу `outbox_messages`. Отдельный воркер (или Debezium CDC) читает outbox и публикует в брокер.',
        trap: 'Transactional Outbox даёт гарантию At-Least-Once (возможны дубликаты при падении после отправки до пометки sent). Поэтому каждый консьюмер ОБЯЗАН быть идемпотентным (таблица `processed_messages`).',
      },
      {
        title: 'Kafka vs RabbitMQ и порядок сообщений',
        body: 'RabbitMQ — умный брокер для сложных маршрутов и очередей задач (сообщение удаляется после ack). Kafka — распределённый append-only лог с высокой пропускной способностью и replay; строгий порядок гарантирован ТОЛЬКО внутри одной партиции (выбирай partition key = `orderId` / `userId`).',
      },
      {
        title: 'Saga (Оркестрация vs Хореография) и DLQ',
        body: 'Вместо распределённых 2PC-транзакций используй Saga: цепочку локальных транзакций с компенсирующими действиями при ошибке. Ядовитые сообщения (poison pills) не должны бесконечно крутиться в retry — отправляй их в Dead Letter Queue (DLQ) с алертом.',
      },
    ],
    labTitle: 'Мини-лаба: Transactional Outbox + Idempotent Consumer на PostgreSQL',
    labSpec: 'Создай таблицу outbox_messages, воркер с `SELECT ... FOR UPDATE SKIP LOCKED` для конкурентного вычитывания пачек и обработчик с защитой от дубликатов по message_id.',
    labChecklist: [
      'Сохранять доменную сущность и OutboxMessage в одном DbContext.SaveChangesAsync()',
      'Использовать FOR UPDATE SKIP LOCKED для безопасного масштабирования воркера',
      'Реализовать таблицу inbox/processed_messages (UNIQUE message_id) на консьюмере',
    ],
    quiz: [
      {
        id: 'net8_q1',
        prompt: 'Какую проблему решает паттерн Transactional Outbox?',
        options: ['Ускоряет SQL-индексы', 'Решает проблему Dual-Write между БД и брокером сообщений без 2PC', 'Заменяет TLS-шифрование', 'Удаляет дубликаты в Redis'],
        answerIndex: 1,
        explanation: 'Запись бизнес-данных и события происходит атомарно в одной локальной транзакции БД, а доставка в брокер идёт асинхронно.',
        fsrsFront: 'Как работает Transactional Outbox и какую гарантию доставки он даёт?',
        fsrsBack: 'Событие пишется в таблицу outbox в одной транзакции с данными; воркер/CDC шлёт в брокер. Гарантия: At-Least-Once → нужен Idempotent Consumer.',
      },
      {
        id: 'net8_q2',
        prompt: 'В рамках чего Apache Kafka гарантирует строгий порядок доставки сообщений?',
        options: ['Во всём кластере', 'В рамках всего топика с любым числом партиций', 'Только внутри одной партиции (partition)', 'Порядок не гарантируется никогда'],
        answerIndex: 2,
        explanation: 'Порядок сохраняется строго внутри партиции. Чтобы события одного заказа шли по порядку, задавай `orderId` как message key.',
        fsrsFront: 'Как обеспечить порядок событий одной сущности в Kafka?',
        fsrsBack: 'Передавать ID сущности (например OrderId) как partition key — все её события попадут в одну партицию, где порядок строго сохраняется.',
      },
      {
        id: 'net8_q3',
        prompt: 'Зачем в PostgreSQL при вычитывании Outbox несколькими инстансами сервиса используют `FOR UPDATE SKIP LOCKED`?',
        options: ['Чтобы заблокировать всю таблицу', 'Чтобы разные воркеры брали непересекающиеся пачки строк без взаимного ожидания', 'Чтобы отключить транзакции', 'Чтобы очистить LOH'],
        answerIndex: 1,
        explanation: 'SKIP LOCKED позволяет параллельным воркерам пропускать уже захваченные другими строки и работать без блокировок.',
        fsrsFront: 'Зачем нужен `SELECT ... FOR UPDATE SKIP LOCKED` в очередях на Postgres?',
        fsrsBack: 'Позволяет нескольким параллельным воркерам забирать разные свободные строки без ожидания и дублирующей обработки.',
      },
    ],
  },
  {
    blockId: 9,
    lessonId: 'net_b9',
    title: 'Блок 9 · Highload, Observability и Senior-интервью',
    levelTag: 'Senior',
    summary: 'OpenTelemetry (Metrics/Traces/Logs), dotnet-counters / dotnet-dump, p95/p99 latency, Circuit Breaker и Zero-Alloc.',
    guides: [
      {
        title: 'Три столпа Observability в .NET (OpenTelemetry)',
        body: 'Structured Logs (Serilog JSON с TraceId), Metrics (RED: Rate, Errors, Duration — гистограммы p95/p99, НЕ среднее!) и Distributed Tracing (OpenTelemetry Activity через HTTP и брокеры).',
        trap: 'Никогда не клади high-cardinality значения (`user_id`, `order_id`, сырой URL с ID) в теги Prometheus/OpenTelemetry метрик — это взорвёт память TSDB!',
      },
      {
        title: 'Диагностика продакшна: dotnet-counters, dotnet-trace, dotnet-dump',
        body: '1) CPU 100% → `dotnet-trace collect` → смотрим flamegraph (Speedscope / PerfView). 2) Рост RAM → `dotnet-gcdump` (два дампа с интервалом и diff удерживаемых графов). 3) Подвисание запросов → `dotnet-counters` (ThreadPool Queue Length, Gen2 GC count, Lock Contention).',
      },
      {
        title: 'Resilience: Retry + Jitter + Circuit Breaker + Bulkhead',
        body: 'В .NET 8 используй `Microsoft.Extensions.Http.Resilience` (поверх Polly v8). Ретраи без exponential backoff и jitter усиливают шторм при падении соседа; Circuit Breaker размыкает цепь, давая зависимому сервису восстановиться.',
      },
    ],
    labTitle: 'Мини-лаба: OpenTelemetry + Polly v8 Resilience + снятие профиля',
    labSpec: 'Подключи OpenTelemetry Tracing/Metrics, настрой AddStandardResilienceHandler() на HttpClient и сними метрики нагрузочного теста (k6/bombardier) через dotnet-counters.',
    labChecklist: [
      'Вывести p95 и p99 latency (а не только avg) под нагрузкой',
      'Настроить Circuit Breaker + Timeout (внутренний per-attempt и общий)',
      'Проверить Gen0/Gen1/Gen2 GC и ThreadPool Queue Length через dotnet-counters',
    ],
    quiz: [
      {
        id: 'net9_q1',
        prompt: 'Почему в Prometheus/OpenTelemetry метрики нельзя добавлять `user_id` как label/tag?',
        options: ['Он не сериализуется в JSON', 'High cardinality: миллионы уникальных комбинаций тегов переполнят память хранилища метрик', 'OpenTelemetry принимает только числа', 'Это замедляет JIT'],
        answerIndex: 1,
        explanation: 'Каждая уникальная комбинация тегов создаёт отдельный time series. ID пользователя место в логах и трейсах, а не в тегах метрик.',
        fsrsFront: 'Что такое High Cardinality в метриках и чего избегать?',
        fsrsBack: 'Слишком много уникальных значений тегов (user_id, request_id, email) взрывает число временных рядов и память Prometheus. Клади их в логи/трейсы.',
      },
      {
        id: 'net9_q2',
        prompt: 'Какую утилиту выбрать первой, чтобы понять причину утечки памяти в работающем .NET-контейнере?',
        options: ['dotnet format', 'dotnet-gcdump (сравнение двух снимков кучи)', 'ping', 'dotnet restore'],
        answerIndex: 1,
        explanation: 'dotnet-gcdump быстро и безопасно снимает граф объектов GC (без полного дампа памяти процесса) — сравнение двух дампов сразу показывает растущие типы.',
        fsrsFront: 'Инструменты диагностики продакшна в .NET (CPU, RAM, ThreadPool)?',
        fsrsBack: 'Live-метрики: dotnet-counters; CPU flamegraph: dotnet-trace; утечка RAM: dotnet-gcdump (diff двух дампов); тяжёлый краш/дедлок: dotnet-dump.',
      },
      {
        id: 'net9_q3',
        prompt: 'Зачем к Exponential Backoff в Retry-политике обязательно добавлять Jitter (случайный разброс)?',
        options: ['Для шифрования трафика', 'Чтобы тысячи клиентов не повторили запрос одновременно в одну секунду (Retry Storm)', 'Чтобы увеличить количество ретраев', 'Это нужно только для GET'],
        answerIndex: 1,
        explanation: 'Без случайного джиттера синхронные ретраи от всех клиентов бьют в восстанавливающийся сервис волнами и снова роняют его.',
        fsrsFront: 'Зачем нужен Jitter в Retry-политике?',
        fsrsBack: 'Размазывает повторные запросы во времени, предотвращая синхронные волны (Retry Storm / Thundering Herd) на восстанавливающийся сервис.',
      },
    ],
  },
];

/* ══════════════════════════════════════════════════════════════════════════════
 * КАРЬЕРНЫЙ ШТАБ: РФ («МИР А») → ОФФЕР В ЯПОНИЮ (技人国 / ENGINEER VISA)
 * ══════════════════════════════════════════════════════════════════════════════ */

export const CAREER_TEMPLATES: readonly CareerTemplate[] = [
  {
    id: 'tpl_cv_rf',
    tag: 'РФ · Мир А',
    title: 'Резюме Middle .NET Backend (hh.ru / Telegram)',
    desc: 'Структура без воды: стек, достижения в цифрах, архитектура и производительность.',
    content: `ИМЯ ФАМИЛИЯ — Middle .NET Backend Developer (C# / ASP.NET Core / PostgreSQL)
Локация: Владивосток / Удалённо (МСК+7, готов к пересечению с МСК) | GitHub / Telegram

О СЕБЕ
Backend-разработчик на C# / .NET 8. Проектирую и оптимизирую высоконагруженные REST/gRPC API, работаю с PostgreSQL, Redis, RabbitMQ/Kafka и Docker. Умею находить узкие места в SQL и GC, писать интеграционные тесты (Testcontainers) и доводить задачи до продакшна.

СТЕК
• C# 12, .NET 8, ASP.NET Core, EF Core, Dapper, LINQ
• PostgreSQL (EXPLAIN ANALYZE, индексы, транзакции), Redis
• RabbitMQ / Kafka, Transactional Outbox, Polly, OpenTelemetry
• xUnit, Testcontainers, Docker, Linux, GitHub Actions / GitLab CI

ОПЫТ И ПРОЕКТЫ (формат: Что сделал → Как → Метрика)
• Спроектировал REST API обработки заказов (.NET 8, PostgreSQL, Redis): внедрил Keyset-пагинацию и составные индексы — ускорил тяжёлые выборки с 650 мс до 22 мс (p95).
• Реализовал паттерн Transactional Outbox + идемпотентные обработчики (Idempotency-Key), исключив потерю событий и дубли списаний при сетевых ретраях.
• Поднял CI/CD пайплайн и интеграционные тесты на WebApplicationFactory + Testcontainers (покрытие критического домена >80%).`,
  },
  {
    id: 'tpl_cv_jp_en',
    tag: 'Япония · EN CV',
    title: 'International English Resume (Japan Dev / TokyoDev)',
    desc: 'Лаконичный 1-страничный формат для зарубежных и японских продуктовых компаний.',
    content: `NAME SURNAME
Backend Software Engineer (.NET / C# / PostgreSQL / Distributed Systems)
GitHub: github.com/... | Email: ... | Current Location: Vladivostok, Russia (Ready for Relocation to Japan)
Languages: Russian (Native), English (Technical B2), Japanese (JLPT N4 / targeting N3)
Certifications: ITPEC FE (Fundamental Information Technology Engineer — Visa Eligible)

SUMMARY
Backend Engineer focused on C#/.NET 8, PostgreSQL performance tuning, and resilient distributed APIs. Strong fundamentals in CS, clean architecture, Docker, and automated testing. Seeking a backend engineering role in Japan with visa sponsorship (Engineer/Specialist in Humanities).

KEY ENGINEERING HIGHLIGHTS
• High-Throughput Order & Ledger API (.NET 8, PostgreSQL, Redis, Docker)
  - Designed idempotent payment/order endpoints using Idempotency-Key + PostgreSQL UNIQUE constraints.
  - Implemented Transactional Outbox with FOR UPDATE SKIP LOCKED workers for reliable event delivery.
  - Reduced p95 query latency by 65% via composite indexing, AsNoTracking projections, and Redis Cache-Aside.
  - Automated CI testing with xUnit and Testcontainers (real PostgreSQL containers).

EDUCATION & CREDENTIALS
• Associate Degree in Information Systems & Programming (09.02.07) + School 21 Peer-to-Peer Engineering
• ITPEC FE (Fundamental Information Technology Engineer Examination — mutually recognized by Japan ISA for Engineer Visa)`,
  },
  {
    id: 'tpl_shokumu',
    tag: 'Япония · 職務経歴書',
    title: 'Шаблон 職務経歴書 (Shokumu Keirekisho — Техрезюме JP)',
    desc: 'Обязательный второй документ к 履歴書 при подаче напрямую в японские компании и рекрутерам.',
    content: `職務経歴書（しょくむけいれきしょ）
作成日：2028年○月○日　氏名：＿＿＿＿

【職務要約】
C# / .NET を中心としたバックエンド開発に従事してまいりました。ASP.NET Core・PostgreSQL・Dockerを用いたWeb APIの設計・実装から、SQLチューニング、自動テスト整備、障害調査まで一貫して担当可能です。ITPEC FE合格および日本語能力試験（JLPT）取得を通じて、日本での長期的なエンジニアキャリアを目指しております。

【活かせる経験・技術スキル】
・言語／フレームワーク：C# (.NET 8), ASP.NET Core, Entity Framework Core, Dapper, SQL
・データベース／ミドルウェア：PostgreSQL, Redis, RabbitMQ / Kafka
・インフラ／テスト：Docker, Linux, GitHub Actions, xUnit, Testcontainers, OpenTelemetry

【開発実績・プロジェクト】
■ 注文・決済処理バックエンドAPIの設計および最適化
・担当工程：要件整理、DB設計、API実装、性能改善、結合テスト構築
・取り組みと成果：
  1) 複合インデックス設計とクエリ最適化により、主要APIの応答速度（p95）を約60%短縮。
  2) Transactional Outboxとべき等キー（Idempotency-Key）を導入し、リトライ時の二重処理を防止。
  3) Testcontainersを用いた自動テスト基盤を構築し、リリース前の不具合検出を自動化。

【自己PR】
課題の原因をログや実行計画（EXPLAIN ANALYZE）から論理的に特定し、再現可能な形で改善することを強みとしています。チーム開発では丁寧なドキュメント共有と建設的なコードレビューを心がけております。`,
  },
  {
    id: 'tpl_cover',
    tag: 'Сопроводительное',
    title: 'Короткий отклик в Telegram / LinkedIn / Japan Dev',
    desc: 'Проходит первый фильтр за 10 секунд — без шаблонных «добрый день, меня зовут…».',
    content: `Привет! Откликаюсь на позицию Middle .NET Backend Engineer.

Коротко по стеку и опыту:
• Основной стек: C# / .NET 8, ASP.NET Core, PostgreSQL, EF Core/Dapper, Redis, Docker.
• Реальные боевые паттерны: ускорение SQL (EXPLAIN ANALYZE, индексы), Transactional Outbox, идемпотентные API, интеграционные тесты через Testcontainers.
• Готов выполнить короткое техзадание или созвониться на техскрининг в удобное время.

GitHub: <ссылка> · Резюме: <ссылка>`,
  },
];

export const CAREER_SCRIPTS: readonly CareerScript[] = [
  {
    id: 'scr_salary',
    situation: 'HR-скрининг (РФ)',
    question: '«Какие у вас ожидания по зарплате?»',
    answer: '«Ориентируюсь на рынок для Middle .NET — от 180–220 тыс. ₽ на руки в зависимости от задач, стека и бонусной части. Но готов обсуждать конкретную вилку после технического интервью, когда поймём взаимный фит по задачам».',
    keyRule: 'Называй диапазон, нижняя граница которого тебя реально устраивает (закрывает финансовый план JP28).',
  },
  {
    id: 'scr_visa_spo',
    situation: 'Японский рекрутер / HR',
    question: '«У вас нет бакалавриата (4 года вуза) — сможете ли вы получить рабочую визу Engineer (技人国)?»',
    answer: '«Да, для японской рабочей визы 技人国 (Engineer) сдача экзамена ITPEC FE (взаимно признанного японским ISA/IPA аналога 基本情報技術者試験) официально снимает требование наличия диплома бакалавра или 10 лет стажа. Плюс у меня есть профильный диплом СПО и подтверждённый опыт на .NET».',
    keyRule: 'Всегда упоминай ITPEC FE сразу в шапке EN CV и в первом письме рекрутеру — это мгновенно снимает главный страх HR по визе.',
  },
  {
    id: 'scr_why_japan',
    situation: 'Финальное интервью (Япония)',
    question: '«Почему вы хотите переехать именно в Японию и остаться надолго?»',
    answer: '«Мне близка японская инженерная культура качества и долгосрочного развития продуктов. Я целенаправленно готовлюсь уже несколько лет: учу японский до N3, сдал ITPEC FE и откладываю финансовую подушку, чтобы адаптироваться спокойно и работать на долгосрочный результат в команде».',
    keyRule: 'Не своди мотивацию к «люблю аниме/туризм». Показывай системную подготовку (язык + экзамен + подушка + инженерия).',
  },
  {
    id: 'scr_negotiation',
    situation: 'Торг по офферу',
    question: 'Оффер пришёл на 10–15% ниже ожидания',
    answer: '«Спасибо за оффер — команда и задачи мне очень понравились! По результатам технического интервью и моему опыту с высоконагруженными .NET/Postgres сервисами я рассчитывал на [X]. Есть ли возможность пересмотреть базу до [X] или зафиксировать пересмотр после испытательного срока (3 мес.) с понятными KPI?»',
    keyRule: 'Всегда благодари, подтверждай интерес к команде и опирайся на конкретную инженерную ценность.',
  },
];

export const PORTFOLIO_PROJECTS: readonly PortfolioProjectPlan[] = [
  {
    id: 'pet_ledger',
    title: 'Проект 1 · Resilient Order & Payment API (Флагман для Middle/Senior)',
    stack: '.NET 8 · ASP.NET Core · PostgreSQL · Redis · RabbitMQ · OpenTelemetry',
    goal: 'Показать на собеседовании реальное владение Transactional Outbox, Idempotency-Key, индексами Postgres и Testcontainers.',
    checks: [
      { id: 'pet1_1', label: 'CRUD + Idempotency-Key middleware (защита от двойного списания)' },
      { id: 'pet1_2', label: 'Transactional Outbox worker с FOR UPDATE SKIP LOCKED' },
      { id: 'pet1_3', label: 'Redis Cache-Aside + защита от Stampede + Keyset-пагинация' },
      { id: 'pet1_4', label: 'WebApplicationFactory + Testcontainers (PostgreSQL) в GitHub Actions' },
      { id: 'pet1_5', label: 'README со схемой архитектуры, нагрузочным тестом k6 и Docker Compose' },
    ],
  },
  {
    id: 'pet_realtime',
    title: 'Проект 2 · Real-Time Notification & Rate-Limited Gateway',
    stack: '.NET 8 · SignalR · Channels · YARP / RateLimiter · Docker (chiseled)',
    goal: 'Закрыть вопросы про async/await, backpressure, Channels, WebSockets и Graceful Shutdown.',
    checks: [
      { id: 'pet2_1', label: 'BoundedChannel<T> producer/consumer с Graceful Shutdown по SIGTERM' },
      { id: 'pet2_2', label: 'Sliding Window Rate Limiter + RFC 7807 ProblemDetails' },
      { id: 'pet2_3', label: 'Multi-stage chiseled Dockerfile (non-root) + /health/live & /health/ready' },
    ],
  },
  {
    id: 'pet_jp_tool',
    title: 'Проект 3 · JP Relocation & Study Microservice (для японских интервью)',
    stack: '.NET 8 · Minimal API · PostgreSQL · English/Japanese README',
    goal: 'Личный доменный пет-проект, который сразу запоминается японским интервьюерам.',
    checks: [
      { id: 'pet3_1', label: 'Публичный репозиторий с чистым EN/JP README и OpenAPI/Swagger' },
      { id: 'pet3_2', label: 'Бенчмарк критичного парсера на Span<T> (BenchmarkDotNet в README)' },
      { id: 'pet3_3', label: 'Демо-скринкаст или live-схема развёртывания за 1 команду `docker compose up`' },
    ],
  },
];

export const CAREER_CHECKLIST_ITEMS: readonly CareerChecklistItem[] = [
  { id: 'cc_rf_cv', track: 'rf', label: 'Готово резюме Middle .NET (РФ) с цифрами и стеком .NET 8 / Postgres', hint: 'Обновлено на hh.ru и в PDF для Telegram-каналов' },
  { id: 'cc_rf_mock', track: 'rf', label: 'Пройдено 3+ мок-собеседования (теория C#/SQL + Live Code Review)', hint: 'Закрыты ключевые техпробелы из симулятора' },
  { id: 'cc_rf_offer', track: 'rf', label: 'Получен и принят оффер Middle .NET в РФ («Мир А»)', hint: 'Ускоряет накопление 2 000 000 ¥ на CoE' },
  { id: 'cc_port_1', track: 'portfolio', label: 'Опубликован флагманский пет-проект (Outbox + Idempotency + Testcontainers)', hint: 'Зелёный CI на GitHub + схема архитектуры в README' },
  { id: 'cc_port_2', track: 'portfolio', label: 'Оформлен GitHub-профиль (пин 3 лучших репо, аккуратные коммиты)', hint: 'Рекрутер за 30 секунд видит инженерный уровень' },
  { id: 'cc_jp_en_cv', track: 'jp', label: 'Готовы English CV и японская 職務経歴書 (Shokumu Keirekisho)', hint: 'Явно указаны ITPEC FE и уровень JLPT' },
  { id: 'cc_jp_jiko', track: 'jp', label: 'Отрепетирована самопрезентация 自己紹介 на 60 сек (JP + EN)', hint: 'Без чтения с листа, уверенная подача' },
  { id: 'cc_jp_boards', track: 'jp', label: 'Созданы профили на TokyoDev, Japan Dev, Wantedly, LinkedIn (Japan)', hint: 'Фильтр: Visa Sponsorship / Backend / C# / Go / Java' },
  { id: 'cc_jp_itpec', track: 'jp', label: 'Сдан экзамен ITPEC FE (визовый ключ 技人国 без бакалавриата)', hint: 'Оригинал сертификата добавлен в Пакет документов CoE' },
  { id: 'cc_jp_offer', track: 'jp', label: 'Получен оффер в Японии с визовым спонсорством (или CoE языковой школы)', hint: 'Финальный шаг перехода в Токио' },
];
