# Блок 6 (Часть 1): .NET 10, тестирование, Docker и Observability (учебник уровня Middle .NET Backend)

---

## 1. Эволюция .NET 8–10 и C# 12–14: язык, рантайм, JIT/PGO/GC и Native AOT

В **C# 12** (поставляется с .NET 8) синтаксис языка заметно сократил шаблонный код в сервисах и Vertical Slice-хэндлерах за счёт **Primary Constructors** — теперь параметры конструктора можно объявлять прямо в заголовке любого `class` или `struct`, а не только `record`. Параметры попадают в область видимости всего тела класса; в отличие от `record`, компилятор не генерирует для них публичных свойств. При добавлении первичного конструктора в класс неявный конструктор без параметров больше не создаётся, а все остальные явные конструкторы обязаны вызывать первичный через `this(...)`.

Вторая ключевая фича C# 12 — **Collection Expressions** (`[...]`) с оператором spread (`..`), которые унифицируют инициализацию массивов, списков, `Span<T>` и `ReadOnlySpan<T>` без лишних промежуточных аллокаций. Дополнительно C# 12 добавил **Alias Any Type** (псевдонимы через `using` для кортежей, массивов и указателей), `ref readonly`-параметры, параметры по умолчанию в лямбдах, `inline arrays` и экспериментальные перехватчики (Interceptors). Из **C# 14** в программе конференции DotNetRu 2025 отмечена тема *Extension Everything in C# 14*, а в **.NET 9** появились `HybridCache`, расширение `SearchValues<T>` и `StatusCodeSelector` в `UseExceptionHandler` (платформа **.NET 10** фигурирует в источниках как актуальный таргет для Minimal APIs и высоконагруженных сервисов).

На уровне рантайма .NET 8 ключевым прорывом стал **Dynamic PGO (Profile-Guided Optimization)**, включённый по умолчанию без дополнительных флагов конфигурации. Работая в связке с многоуровневой компиляцией (Tiered Compilation), JIT на этапе Tier 0 вставляет лёгкое инструментирование, собирает профиль реального выполнения и перекомпилирует горячие методы с учётом реальных ветвлений и типов (в среднем +15% к скорости, а в 23% бенчмарков — от 20% и выше). Кроме того, JIT получил проход **physical promotion** (скалярное замещение агрегатов для структур любого размера, а не только до 4 примитивных полей) и поддержку **AVX-512 / `Vector512`** с авто-векторизацией операций копирования, сравнения и обнуления памяти.

Для высоконагруженных библиотек и работы со строками/буферами в .NET 8–9 появились специализированные типы: **`System.Buffers.SearchValues<T>`** (заранее вычисляет оптимальную таблицу/вектор для методов вроде `IndexOfAny`, расширена в .NET 9), неизменяемые **`FrozenDictionary<TKey, TValue>`** и **`FrozenSet<T>`** (оптимизированы под быстрое чтение `TryGetValue`), **`CompositeFormat`** и быстрое хэширование **`XxHash3` / `XxHash128`**. Для кода, завязанного на время и TTL, введена абстракция **`TimeProvider`**, позволяющая подменять `DateTime.UtcNow` и таймеры в тестах через `FakeTimeProvider` без сторонних библиотек.

Сборщик мусора в .NET 8 получил API **`GC.RefreshMemoryLimit()`** (в паре с `AppContext.SetData("GCHeapHardLimit", ...)`), позволяющий на лету обновлять жёсткий лимит кучи при динамическом масштабировании памяти в облаке (если уменьшить лимит слишком агрессивно, может потребоваться предварительный `GC.Collect(2, GCCollectionMode.Aggressive)`). А публикация в **Native AOT** собирает самодостаточный нативный бинарник без установленного рантайма, уменьшив размер Linux-образов почти вдвое (до 1.84 МБ при `StripSymbols=true`) с выбором `<OptimizationPreference>` (`Size` или `Speed`). Так как в Native AOT недоступна runtime-рефлексия, .NET 8 перенёс критичные механизмы на **Source Generators**: сериализацию `System.Text.Json` (с поддержкой `required`/`init` и `JsonStringEnumConverter<TEnum>`), привязку конфигурации (`Configure`/`Bind`/`Get`), валидацию опций (`[OptionsValidator]`), `[GeneratedRegex]` и COM-интероп. В ASP.NET Core 8 также появились `IExceptionHandler` (RFC 9457 `ProblemDetails`), **Keyed DI Services** и `IHostedLifecycleService`.

*(Примечание по источникам: синтаксис ключевого слова `field` и детали `extension members` в C# 14, а также конкретные изменения в **EF Core 9/10** и детальный список фич **.NET 10** в загруженных текстах не раскрыты.)*

```csharp
using System.Buffers;
using System.Collections.Frozen;
using System.Text.Json.Serialization;

// C# 12: Alias Any Type и Primary Constructor для сервиса
using SkuLocation = (string Sku, string Zone, int Quantity);

public sealed class SkuValidator(TimeProvider timeProvider)
{
    // SearchValues<char> (NET 8+) — векторизованный поиск запрещённых символов
    private static readonly SearchValues<char> ForbiddenChars = SearchValues.Create(['/', '\\', ' ', '\t']);

    // FrozenDictionary (NET 8+) — быстрый read-only справочник на весь срок жизни сервиса
    private static readonly FrozenDictionary<string, bool> AllowedZones =
        new Dictionary<string, bool> { ["Zone-A"] = true, ["Zone-B"] = true }.ToFrozenDictionary();

    public bool IsValid(SkuLocation item, out DateTimeOffset checkedAt)
    {
        checkedAt = timeProvider.GetUtcNow();
        // C# 12: Collection expression с spread-оператором
        char[] prefix = ['S', 'K', 'U'];
        char[] fullTag = [.. prefix, '-', '1'];

        return !item.Sku.AsSpan().ContainsAny(ForbiddenChars)
               && AllowedZones.TryGetValue(item.Zone, out bool active) && active
               && fullTag.Length > 0;
    }
}

// Native AOT-совместимый контекст сериализации System.Text.Json
[JsonSerializable(typeof(SkuLocation))]
public sealed partial class AppJsonContext : JsonSerializerContext;
```

**Ключевые тезисы:**
* C# 12 сокращает шаблонный код через Primary Constructors для классов/структур, Collection Expressions (`[..]`) и псевдонимы для любых типов (`using Alias = ...`).
* Dynamic PGO (включён по умолчанию с .NET 8), physical promotion структур и AVX-512 заметно ускоряют горячие пути, а `SearchValues<T>` и `FrozenDictionary` минимизируют аллокации.
* `GC.RefreshMemoryLimit()` адаптирует кучу к изменению лимитов памяти в облаке, а Native AOT требует замены рефлексии на Source Generators (`System.Text.Json`, Configuration Binder, `[OptionsValidator]`).

---

## 2. Тестирование бэкенда: Testing Trophy, xUnit, Testcontainers и очистка БД

Классическая **пирамида тестирования** (Mike Cohn, 2009) с широким основанием из unit-тестов и узкой прослойкой интеграционных тестов возникла в эпоху, когда интеграционный тест означал общий сервер БД, нестабильный CI и прогон по 20 минут. С появлением **Testcontainers** и **.NET Aspire test host** экономика изменилась: поднять реальные PostgreSQL, Redis и RabbitMQ в свежих Docker-контейнерах можно за считанные секунды. Поэтому в современном .NET-бэкенде актуальнее модель **Testing Trophy**:
* **15–25% Unit-тесты** — чистая доменная логика и сложные расчёты без контейнеров и моков (микросекунды на тест);
* **60–70% Интеграционные тесты** — «толстая середина» против реальных PostgreSQL, Redis и RabbitMQ (каждый command/query handler, HTTP-эндпоинт и консьюмер);
* **<10% E2E-тесты** — критические сквозные сценарии;
* **Layer 0** — быстрые архитектурные тесты (`ArchUnitNET`, `NetArchTest`) и контрактные тесты.

В **unit-тестах** на **xUnit** (`[Fact]`, `[Theory]` + `[InlineData]`) используется паттерн **AAA (Arrange–Act–Assert)** и чётко различаются дубликаты: **Stub** просто возвращает заранее заданные данные, а **Mock** (`Moq`, `NSubstitute`, `FakeItEasy`) проверяет факт, количество и аргументы вызовов. Однако злоупотребление моками — опасный антипаттерн: мок-тесты заставляют помнить каждую проверку (забытый `Verify` пропускает баги даже при 94% покрытии) и продолжают проходить после рефакторинга, который уже сломал продакшн. **Мокать `DbContext` или использовать InMemory-провайдер / SQLite в интеграционных тестах — грубая ошибка**, так как они не воспроизводят диалект PostgreSQL, типы `jsonb`, реальные индексы, `UNIQUE`/`CHECK`-ограничения и миграции. Для unit-тестов бизнес-сервисов зависимости прячут за узкими интерфейсами (например, `ICacheService` вместо `IDistributedCache`), а работу с БД проверяют интеграционно.

Эталонная связка интеграционного тестирования в .NET — **`WebApplicationFactory<Program>` + Testcontainers for .NET** (`Testcontainers.PostgreSql`, `Testcontainers.Redis` и др.). Фабрика реализует интерфейс xUnit **`IAsyncLifetime`**: в `InitializeAsync()` контейнеры запускаются (`StartAsync()`), а в `DisposeAsync()` останавливаются (`StopAsync()`). Важнейшее правило: Testcontainers выделяет динамические порты, поэтому **никогда нельзя хардкодить строки подключения** — их пробрасывают в `ConfigureWebHost` через `builder.UseSetting("ConnectionStrings:...", _container.GetConnectionString())` без ручного удаления сервисов из DI. Также рекомендуется всегда фиксировать теги образов (например, `postgres:17` или `postgres:16-alpine`, а не `latest`).

При организации сьюта в xUnit выбирают между **Class Fixture** (отдельные контейнеры на каждый тестовый класс — полная изоляция, но медленнее) и **Collection Fixture** (`[CollectionDefinition]` + `ICollectionFixture<T>` — один общий контейнер на группу классов, прогон в CI за 2–4 минуты). При использовании Collection Fixture обязательна **очистка состояния между тестами**, чтобы избежать flaky-тестов из-за остаточных данных: для PostgreSQL используют библиотеку **`Respawn`**, которая быстро удаляет строки из таблиц в правильном порядке внешних ключей, а также очищают кэш Redis.

*(Примечание по источникам: инструменты **нагрузочного тестирования** (**K6**, **JMeter**, **Crank**, **Bombardier**) перечислены в дорожной карте `AspNetCore-Developer-Roadmap`, однако практическая методика проведения нагрузочных тестов и их сценарии в загруженных источниках не раскрыты.)*

```csharp
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Testcontainers.PostgreSql;
using Testcontainers.Redis;
using Xunit;

public sealed class IntegrationTestWebAppFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder()
        .WithImage("postgres:16-alpine")
        .WithDatabase("wms_test")
        .WithUsername("postgres")
        .WithPassword("postgres")
        .Build();

    private readonly RedisContainer _redis = new RedisBuilder()
        .WithImage("redis:7-alpine")
        .Build();

    public async Task InitializeAsync()
    {
        await _postgres.StartAsync();
        await _redis.StartAsync();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // Пробрасываем динамические порты контейнеров в конфигурацию ASP.NET Core
        builder.UseSetting("ConnectionStrings:Database", _postgres.GetConnectionString());
        builder.UseSetting("ConnectionStrings:Redis", _redis.GetConnectionString());
    }

    public new async Task DisposeAsync()
    {
        await _postgres.StopAsync();
        await _redis.StopAsync();
    }
}

[CollectionDefinition(nameof(IntegrationTestCollection))]
public sealed class IntegrationTestCollection : ICollectionFixture<IntegrationTestWebAppFactory>;

[Collection(nameof(IntegrationTestCollection))]
public sealed class OrdersEndpointTests(IntegrationTestWebAppFactory factory)
{
    private readonly HttpClient _client = factory.CreateClient();

    [Fact]
    public async Task GetHealth_ReturnsSuccessStatusCode()
    {
        HttpResponseMessage response = await _client.GetAsync("/health");
        response.EnsureSuccessStatusCode();
    }
}
```

**Ключевые тезисы:**
* Модель **Testing Trophy** сдвигает фокус на 60–70% интеграционных тестов против реальной инфраструктуры (Testcontainers), оставляя 15–25% на быстрые unit-тесты чистой доменной логики без моков.
* Мокать `DbContext` или заменять PostgreSQL на InMemory/SQLite опасно — это скрывает баги SQL-диалекта, `jsonb`, индексов и миграций.
* `WebApplicationFactory<Program>` + `IAsyncLifetime` + `builder.UseSetting(...)` с фиксированными тегами образов исключают гонки портов и нестабильность окружения.
* При общем контейнере (`ICollectionFixture`) состояние БД между тестами необходимо сбрасывать (например, с помощью `Respawn`).

---

## 3. Docker, прод-эксплуатация .NET, Health Checks и CI/CD

Контейнеры Docker гораздо легче виртуальных машин: они упаковывают приложение слоями поверх общего ядра ОС без загрузки отдельной операционной системы, что обеспечивает быстрый старт и удобное масштабирование ASP.NET Core-сервисов. Для продакшн-сборки применяют **multi-stage Dockerfile** (этап `sdk` для сборки/публикации и лёгкий `aspnet`-образ для запуска), запуск от **non-root пользователя**, встроенную инструкцию `HEALTHCHECK` и файл `.dockerignore` для исключения лишних артефактов (`bin/`, `obj/`).

В локальной разработке и интеграционных прогонах используется `docker-compose.yml`, где секреты выносят в `.env` (без хардкода в коде), а для PostgreSQL и Redis настраивают `healthcheck` и зависимости `depends_on` с условием готовности. Для управления памятью контейнеризованных .NET-сервисов в рантайме учитываются режим **Server GC** (`<gcServer enabled="true"/>`), куча больших объектов **LOH** (объекты ≥85 000 байт попадают сразу в Gen 2 и не уплотняются по умолчанию, провоцируя фрагментацию), а с .NET 8 — метод **`GC.RefreshMemoryLimit()`**, позволяющий обновлять жёсткий лимит кучи на лету при изменении ресурсов сервиса. В проде диагностику утечек памяти и зависаний проводят через CLI-утилиты `dotnet-counters`, `dotnet-dump` (`dumpheap -stat`, `dumpheap -min 85000`, `gcroot`) и `dotnet-trace`.

Стандарт эксплуатационной готовности сервиса в Docker и Kubernetes — **Health Checks** (`builder.Services.AddHealthChecks()` и `app.MapHealthChecks("/health")`). В источниках разделяются два типа проверок:
* **Liveness** — отвечает на вопрос, жив ли сам процесс приложения;
* **Readiness** — проверяет, готов ли сервис принимать трафик (доступны ли критические зависимости: PostgreSQL, Redis).

При остановке контейнера или хоста запускается корректное завершение работы: в .NET 8 интерфейс **`IHostedLifecycleService`** расширил `IHostedService` этапами `StoppingAsync` и `StoppedAsync` (дополнительно к `StartingAsync` и `StartedAsync`), а DI-контейнер по завершении работы приложения последовательно вызывает `Dispose()` у `Singleton`-сервисов.

Автоматизация доставки (**CI/CD** в **GitHub Actions** или **GitLab CI**) строится по строгому сегментированному пайплайну: `restore → build → unit tests → параллельный запуск integration tests с Testcontainers → docker build → публикация в реестр образов → деплой в кластер` (Kubernetes / Helm / ArgoCD или Blue-Green deployment) с чётким разделением сред (Local Docker Compose, Dev, Stage/Pre-prod и Production).

*(Примечание по источникам: детали оптимизации кэширования слоёв Dockerfile путём копирования `*.csproj` и `dotnet restore` до `COPY . .`, **chiseled (distroless) образы** Microsoft, взаимодействие с Linux **cgroups**, а также обработка сигнала **`SIGTERM`** и API **`IHostApplicationLifetime`** в загруженных текстах не раскрыты.)*

```dockerfile
# Multi-stage Dockerfile для ASP.NET Core с non-root пользователем и HEALTHCHECK
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY . .
RUN dotnet restore "Api/Api.csproj"
RUN dotnet publish "Api/Api.csproj" -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
WORKDIR /app
# Non-root пользователь (встроенный пользователь app в .NET 8+ образах)
USER app
COPY --from=build /app/publish .
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:8080/health || exit 1
ENTRYPOINT ["dotnet", "Api.dll"]
```

```yaml
# Базовый CI/CD pipeline в GitHub Actions (.github/workflows/ci.yml)
name: .NET CI/CD
on:
  push:
    branches: [ "main" ]
  pull_request:
    branches: [ "main" ]

jobs:
  build-and-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: "8.0.x"
      - run: dotnet restore
      - run: dotnet build --no-restore --configuration Release
      - run: dotnet test --no-build --configuration Release
```

**Ключевые тезисы:**
* Multi-stage Dockerfile уменьшает размер прод-образа, а запуск от `non-root`, `.dockerignore` и `HEALTHCHECK` являются базовым стандартом безопасности и надёжности.
* Разделяйте **Liveness** (жив ли процесс) и **Readiness** (доступны ли PostgreSQL/Redis) на эндпоинтах Health Checks.
* Для контроля памяти в продакшене используйте `GC.RefreshMemoryLimit()` при динамическом масштабировании и диагностируйте LOH/утечки через `dotnet-counters` и `dotnet-dump`.
* CI/CD-пайплайн разделяет сборку, unit-тесты, интеграционные тесты с Testcontainers и сборку/публикацию Docker-образа.

---

## 4. Observability (наблюдаемость): Serilog, метрики и OpenTelemetry

Microsoft и современные стандарты .NET строят наблюдаемость (Observability) на трёх столпах — **структурированных логах (`ILogger`)**, **метриках (`Meter`)** и **распределённой трассировке (`ActivitySource`)**, объединённых экосистемой **OpenTelemetry**. В архитектуре Vertical Slices это даёт бизнесу и эксплуатации измеримость на уровне конкретного сценария использования (например, `SubmitOrder` или `ApproveQuote`), а не просто абстрактных контроллеров.

В продакшене классические текстовые логи непригодны: по ним приходится искать через `grep`, их нельзя агрегировать и строить по ним дашборды. Библиотека **Serilog** реализует **структурированное логирование** — сериализует события, контекстные свойства (enrichment) и идентификаторы трасс в формат **JSON**, позволяя мгновенно фильтровать в **Grafana Loki** или **Seq** по конкретным полям (например, `TrackerId = 42`). **Категорически запрещено использовать строковую интерполяцию `$"..."` в логах**: при интерполяции C# склеивает готовую плоскую строку ещё до вызова логгера, уничтожая шаблон сообщения и именованные JSON-поля (нужно использовать строго плейсхолдеры вида `"Order {OrderId} failed"`). В конвейере `Program.cs` `UseSerilogRequestLogging()` ставят *после* `ExceptionHandlingMiddleware` и *до* `MapControllers()`, а шумные SQL-логи EF Core на проде понижают до уровня `Warning`.

Для сбора **метрик** в .NET 8 используется пространство имён `System.Diagnostics.Metrics`: фабрика **`IMeterFactory`** (регистрируется через `services.AddMetrics()`), `Meter` с `MeterOptions` и пары тегов `TagList` (например, для `Counter<T>`), а также `MetricCollector<T>` для модульного тестирования метрик. Важное правило проектирования тегов: названия фич и категории ошибок безопасны, тогда как **high-cardinality значения** (User ID, email, свободный текст поиска) резко раздувают стоимость хранения и нарушают приватность. На продакшене метрики собирает **Prometheus** (включая встроенные метрики Polly v8 и пула Npgsql `busy_count` / `waiting_count`), а **Grafana** строит дашборды и алерты по росту P99 latency, всплескам `5xx`, CPU и памяти.

**Распределённая трассировка** в .NET встроена нативно через классы **`ActivitySource`** и **`Activity`**, поддерживающие стандарт **W3C TraceContext**. При каждом запросе формируется сквозной заголовок **`traceparent`** (формат вида `00-<traceId>-<spanId>-01`), который автоматически пробрасывается через `HttpClient` и метаданные сообщений RabbitMQ/MassTransit, связывая разрозненные вызовы (HTTP, БД, брокер) в единое дерево спанов в **Jaeger** (именно так на практике отлавливают N+1 в 40 000 спанов к БД на один запрос). Чтобы мгновенно связывать ошибки API с логами и трассами, в `AddProblemDetails()` добавляют поля `traceId` (`Activity.Current?.Id`) и `requestId` (`HttpContext.TraceIdentifier`).

*(Примечание по источникам: методологии метрик **RED / USE** и транспортный протокол **OTLP** по названиям аббревиатур в загруженных источниках явно не расписаны — в текстах фигурируют конкретные стеки экспорта: OpenTelemetry, Jaeger, Prometheus, Grafana Loki и Seq.)*

```csharp
using System.Diagnostics;
using System.Diagnostics.Metrics;
using Microsoft.AspNetCore.Http.Features;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

// 1. Структурированное логирование Serilog (никаких $"..." — только {Placeholder})
builder.Host.UseSerilog((ctx, cfg) => cfg
    .ReadFrom.Configuration(ctx.Configuration)
    .Enrich.FromLogContext());

// 2. Метрики .NET 8 через IMeterFactory
builder.Services.AddMetrics();
builder.Services.AddSingleton<OrderMetrics>();

// 3. Корреляция ошибок ProblemDetails (RFC 9457) со сквозным W3C TraceContext
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = ctx =>
    {
        ctx.ProblemDetails.Extensions.TryAdd("requestId", ctx.HttpContext.TraceIdentifier);
        Activity? activity = ctx.HttpContext.Features.Get<IHttpActivityFeature>()?.Activity;
        ctx.ProblemDetails.Extensions.TryAdd("traceId", activity?.Id);
    };
});

var app = builder.Build();
app.UseExceptionHandler();
app.UseSerilogRequestLogging(); // После ExceptionHandler, до маршрутов

public sealed class OrderMetrics
{
    private readonly Counter<long> _ordersCreated;

    public OrderMetrics(IMeterFactory meterFactory)
    {
        Meter meter = meterFactory.Create(new MeterOptions("Wms.Orders") { Version = "1.0" });
        _ordersCreated = meter.CreateCounter<long>("orders.created.count");
    }

    public void RecordOrderCreated(string warehouseZone) =>
        _ordersCreated.Add(1, new TagList { { "zone", warehouseZone } });
}
```

**Ключевые тезисы:**
* Никогда не используйте интерполяцию строк `$"..."` в логах Serilog — только шаблоны `{PropertyName}`, чтобы сохранять структурированный JSON для поиска в Loki/Seq.
* `System.Diagnostics.Metrics` (`IMeterFactory`, `Meter`, `Counter<T>`) интегрируется с Prometheus/Grafana и Polly v8; избегайте high-cardinality тегов (UserId, email).
* `ActivitySource` и `Activity` автоматически пробрасывают W3C `traceparent` через HTTP и RabbitMQ/MassTransit, связывая трассы в Jaeger с логами и `ProblemDetails`.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *У нас 150 интеграционных тестов, и разработчик предлагает заменить Testcontainers PostgreSQL на `UseInMemoryDatabase` или SQLite, чтобы тесты бегали за 5 секунд. Согласимся?*
   * **Слабый ответ джуна:** «Да, конечно, главное чтобы бизнес-логика в C# проверялась, а какая база под капотом — неважно».
   * **Сильный ответ мидла:** «Нет, это даст ложное чувство безопасности. InMemory и SQLite не поддерживают диалект PostgreSQL, типы `jsonb`, реальные индексы, `FOR UPDATE SKIP LOCKED`, `ON CONFLICT` и миграции EF Core. Тесты будут зелёными, а прод упадёт. Чтобы ускорить реальные тесты с Testcontainers до 2–4 минут, лучше переиспользовать контейнер через xUnit `ICollectionFixture` + `Respawn` для очистки данных между тестами и запускать тестовые классы параллельно».

2. **Вопрос:** *На код-ревью ты увидел строчку `_logger.LogInformation($"Processing order {orderId} for user {userId}");`. Пропустишь в main?*
   * **Слабый ответ джуна:** «Да, нормальный лог, всё понятно написано и ID заказа виден».
   * **Сильный ответ мидла:** «Нет, отправлю на доработку. Интерполяция `$"..."` превращает сообщение в плоскую неструктурированную строку ещё до вызова логгера: теряются отдельные JSON-поля `orderId` и `userId` в Loki/Seq, плюс строка аллоцируется даже если уровень логирования `Information` отключён. Нужно писать через message template: `_logger.LogInformation("Processing order {OrderId} for user {UserId}", orderId, userId)`».

3. **Вопрос:** *У нас на тесте `WebApplicationFactory` периодически падает с ошибкой подключения к PostgreSQL или конфликтом портов в CI. В чём типовая причина?*
   * **Слабый ответ джуна:** «Наверное, Docker в CI тормозит и база не успевает подняться — надо добавить `Thread.Sleep(5000)`».
   * **Сильный ответ мидла:** «Скорее всего, строка подключения захардкожена на стандартный порт `5432` вместо проброса динамического порта от Testcontainers через `builder.UseSetting("ConnectionStrings:...", container.GetConnectionString())` в `ConfigureWebHost`, либо не реализован `IAsyncLifetime` (`StartAsync`/`StopAsync`) и не зафиксирован тег образа (например, стоит `:latest`)».

4. **Вопрос:** *Мы добавили в метрики `Meter` тег `user_id` и `request_body`, чтобы удобнее было смотреть графики по каждому пользователю в Prometheus/Grafana. Какие последствия нас ждут на проде?*
   * **Слабый ответ джуна:** «Никаких, чем больше деталей в метриках, тем быстрее найдём баги».
   * **Сильный ответ мидла:** «Это классическая ошибка high-cardinality тегов. В отличие от логов, метрики хранят отдельную временную серию для каждой уникальной комбинации значений тегов — `user_id` и `request_body` взорвут память Prometheus и стоимость мониторинга, плюс создадут проблемы с приватностью (PII). High-cardinality идентификаторы (`orderId`, `traceId`) должны идти в логи и трассы (Jaeger/Loki), а в метриках оставляют только низкокардинальные теги вроде названия фичи или категории статуса».

5. **Вопрос:** *Чем принципиально отличается `Primary Constructor` в C# 12 для обычного `class` от `Primary Constructor` в `record`?*
   * **Слабый ответ джуна:** «Ничем, просто удобная запись конструктора без фигурных скобок».
   * **Сильный ответ мидла:** «В `record` параметры первичного конструктора автоматически превращаются в публичные свойства только для чтения (`init`). В обычном `class` или `struct` в C# 12 публичные свойства **не генерируются** — параметры остаются доступны как захваченные переменные только внутри тела класса, что идеально для внедрения зависимостей в сервисы и хэндлеры, но требует явного объявления свойства, если данные нужно отдать наружу».

---

## Практические лабораторные работы

### Лаба 1: Интеграционный тест с `WebApplicationFactory` + `Testcontainers` (PostgreSQL + Redis)
1. Создай тестовый проект `Api.IntegrationTests` (xUnit) и установи пакеты `Microsoft.AspNetCore.Mvc.Testing`, `Testcontainers.PostgreSql`, `Testcontainers.Redis`.
2. Реализуй `IntegrationTestWebAppFactory : WebApplicationFactory<Program>, IAsyncLifetime` с закреплёнными образами `postgres:16-alpine` и `redis:7-alpine`, пробросив динамические строки подключения через `builder.UseSetting(...)` в `ConfigureWebHost`.
3. Объедини тесты через `[CollectionDefinition]` и `ICollectionFixture<IntegrationTestWebAppFactory>`, добавь эндпоинт `POST /items` (пишет в PostgreSQL) и `GET /items/{id}` (кэширует в Redis), напиши тест сквозного сценария.
4. **Критерий проверки:** `dotnet test` сам поднимает контейнеры PostgreSQL и Redis на случайных портах без ручного `docker-compose up`, прогоняет реальный HTTP-запрос через `HttpClient`, проверяет запись в реальном Postgres и корректно удаляет контейнеры после завершения.

### Лаба 2: Multi-stage Docker-образ + Health Checks + Serilog JSON
1. Напиши multi-stage `Dockerfile` (этапы `build` на `sdk:8.0` и `final` на `aspnet:8.0`) с запуском от пользователя `USER app`, файлом `.dockerignore` и инструкцией `HEALTHCHECK` на `/health`.
2. Настрой в `Program.cs` `AddHealthChecks()` с проверкой PostgreSQL и Redis, структурированное логирование **Serilog** с `UseSerilogRequestLogging()` и `AddProblemDetails()` с пробросом `traceId` и `requestId`.
3. Собери образ (`docker build -t api-lab .`) и запусти рядом с Postgres/Redis через `docker-compose up -d`.
4. **Критерий проверки:** `docker ps` показывает статус контейнера `(healthy)`, `curl http://localhost:8080/health` возвращает `Healthy`, логи в `docker logs` выводятся в структурированном виде с `traceId`, а при искусственной ошибке ответ `application/problem+json` содержит `traceId`, по которому можно найти запись в логах.

# Блок 6 (Часть 2): Архитектура и System Design (учебник уровня Middle .NET Backend)

---

## 5. Архитектурные стили: Layered, Clean, Vertical Slice, Modular Monolith, DDD и CQRS

Классическая **слоистая архитектура (N-Tier / Layered)** и её концентрические наследники (**Clean Architecture / Onion / Hexagonal**) организуют код горизонтально по техническим слоям: `Controllers → Application Services → Repositories → Domain/Entities`. Идея строится на принципе инверсии зависимостей (DIP): изолировать бизнес-логику от фреймворков, БД и UI через интерфейсы. На практике на долгоживущих проектах это часто приводит к избыточным абстракциям («контроллер обязан вызывать сервис, который обязан вызывать репозиторий»), раздутым «божественным» классам (например, `OrderService` на 4000 строк и `IOrderRepository` на 30 методов), постоянным Git-конфликтам слияния при параллельной разработке разных фич и хрупким unit-тестам, где каждый слой мокает нижележащий.

**Vertical Slice Architecture (VSA)**, сформулированная Джимми Богардом, меняет саму ось организации кода: вместо технических слоёв приложение режется вертикально по бизнес-сценариям (**Feature Folders**, например `Features/Orders/PlaceOrder/`). Ключевой принцип VSA — **минимизировать связность (coupling) между срезами и максимизировать связность (cohesion) внутри среза** вдоль оси изменения. Каждый срез объединяет в одном месте эндпоинт, команду/запрос, валидатор, хэндлер и проекцию/ответ, а также сам выбирает оптимальный способ работы с данными (EF Core для сложной записи, Dapper/Raw SQL для тяжёлых отчётов). Как подчёркивают источники, VSA — это не «упрощённая Clean Architecture с меньшим числом проектов», а отказ от обязательных общих прослоек. Главный риск VSA — превратиться в копипасту, если команда пропускает этап рефакторинга: дублировать инфраструктурный plumbing и локальные DTO допустимо, но **бизнес-истину дублировать нельзя** — повторяющиеся бизнес-правила нужно выносить в доменную модель, а сквозные политики (логирование, валидацию, транзакции) — в Middleware, Endpoint Filters или Pipeline Behaviors.

При масштабировании крупного монолита в .NET применяется **Modular Monolith** — приложение остаётся единым деплой-артефактом, но делится на модули с чёткими границами и изолированными вертикальными срезами внутри каждого модуля. Это позволяет избежать сетевых накладных расходов и распределённых транзакций до тех пор, пока в них нет реальной нужды, и служит безопасной промежуточной ступенью перед выделением **микросервисов** (которые оправданы при необходимости независимого деплоя, масштабирования отдельных подсистем или разделения независимых команд, а не ради моды). *(Примечание по источникам: детальный чек-лист признаков «распределённого монолита» и формальные критерии момента распила в загруженных текстах не раскрыты.)*

Внутри сложных срезов применяется **практичный DDD (Domain-Driven Design)**:
* **Aggregate / Aggregate Root** (например, `Order : AggregateRoot`) — инкапсулирует состояние (приватные коллекции вроде `private readonly List<LineItem> _lineItems = []`) и защищает доменные инварианты через явные методы (`Order.Create(...)`, `order.Confirm()`, `order.AddLineItem(...)`).
* **Value Object** (например, `Money`) — неизменяемый тип без собственного идентификатора, куда выносятся повторяющиеся бизнес-расчёты (ценообразование, валюты, лимиты).
* **Domain Events** (например, `OrderConfirmedEvent`) — события, которые агрегат порождает при значимом изменении состояния; перехватываются перед коммитом через `SaveChangesInterceptor` или Unit of Work для преобразования в интеграционные события Transactional Outbox или для локальной реакции других агрегатов.

VSA естественным образом сочетается с **лёгким CQRS (Command Query Responsibility Segregation)** без избыточного Event Sourcing и без раздельных баз данных на старте. **Commands** (`POST`, `PUT`, `DELETE`) изменяют состояние, работают с богатыми агрегатами через EF Core Change Tracker и защищают бизнес-инварианты. **Queries** (`GET`) не меняют данные и читают плоские DTO напрямую через `.Select()`-проекции или Dapper, минуя доменную модель. Даже использование `MediatR` при этом опционально: суть CQRS — разделение моделей чтения и записи, а не конкретная библиотека диспетчеризации.

```csharp
using FluentValidation;
using MediatR;

// Вертикальный срез (Vertical Slice) + лёгкий CQRS + DDD Aggregate
public static class PlaceOrder
{
    public sealed record Command(Guid CustomerId, List<ItemDto> Items) : IRequest<Guid>;
    public sealed record ItemDto(Guid ProductId, int Quantity);

    public sealed class Validator : AbstractValidator<Command>
    {
        public Validator()
        {
            RuleFor(x => x.CustomerId).NotEmpty();
            RuleFor(x => x.Items).NotEmpty();
        }
    }

    public sealed class Handler(AppDbContext db) : IRequestHandler<Command, Guid>
    {
        public async Task<Guid> Handle(Command request, CancellationToken ct)
        {
            // Инварианты и доменные события инкапсулированы внутри AggregateRoot
            var order = Order.Create(request.CustomerId, request.Items);
            db.Orders.Add(order);
            await db.SaveChangesAsync(ct); // SaveChangesInterceptor соберёт DomainEvents в Outbox
            return order.Id;
        }
    }
}
```

**Ключевые тезисы:**
* **Layered / Clean Architecture** группирует код по техническим слоям, что часто рождает «божественные» сервисы и merge-конфликты; **VSA** группирует код по фичам, минимизируя связность между срезами.
* В VSA допустимо дублировать локальные DTO, но повторяющиеся бизнес-правила нужно выносить в **Aggregate / Value Object**, а сквозные задачи — в Middleware, Filters или Pipeline Behaviors.
* **Практичный CQRS** разделяет Commands (EF Core + инварианты домена) и Queries (Dapper / плоские DTO) без необходимости сразу внедрять Event Sourcing или раздельные БД.
* **Modular Monolith** даёт строгие границы модулей внутри одного процесса и является безопасным плацдармом перед переходом к микросервисам.

---

## 6. Масштабирование и распределённые данные: Read Replicas, партиционирование и Reverse Proxy

При росте нагрузки и объёма данных в распределённых .NET-системах масштабирование затрагивает как уровень приложений, так и уровень хранения данных. Перед веб-сервером ASP.NET Core (Kestrel) в продакшене стандартно ставится **reverse proxy** (например, **Nginx**, IIS или .NET-ориентированный **YARP — Yet Another Reverse Proxy** / **Ocelot**), который защищает приложение от прямого интернет-трафика, маршрутизирует запросы между инстансами и позволяет поэтапно переносить эндпоинты со старых систем на новые (паттерн *Strangler Fig*).

При горизонтальном масштабировании веб-приложения на несколько подов в Kubernetes локальный кэш (`IMemoryCache`) перестаёт быть общим, и состояние выносится во внешний распределённый кэш (**Redis**) или комбинируется через двухуровневый **`HybridCache`** (L1 в RAM ноды + L2 в Redis). На примере складской системы (WMS) с нагрузкой 600+ RPS в источниках показано, что вынос чтения горячих справочников и обзорных остатков в Redis (Cache-Aside) снимает до 40% пикового чтения с базы данных, позволяя удерживать нагрузку на одном мастере с репликой.

Когда оптимизация SQL-запросов и индексов уже не справляется с потоком чтения, архитектура CQRS позволяет без изменения бизнес-логики команд вынести чтение на **Read Replicas** (реплики базы данных только для чтения). Запросы записи (`Commands`) по-прежнему идут через EF Core на основной узел (Master), а `Query`-хэндлеры подключаются через Dapper к отдельной строке подключения Read Replica. Критическая архитектурная особенность такого разделения — **Eventual Consistency (лаг репликации)**: данные, только что зафиксированные на мастере, доезжают до реплики (или кэша) с небольшой задержкой, поэтому следующий сразу за командой `GET`-запрос может их ещё не увидеть. Чтобы UI не ломался, команда должна возвращать созданный идентификатор или ресурс прямо в своём ответе.

Если таблица в PostgreSQL разрастается до десятков миллионов строк (например, 50 млн записей за несколько лет), даже хорошо проиндексированные выборки замедляются. В таких случаях применяют **горизонтальное партиционирование** на уровне СУБД: данные физически разбиваются на отдельные секции-партиции по временному признаку (например, по годам или по кварталам — каждые 3 месяца), перенося исторические данные в архивные секции. В результате размер активной таблицы и её индексов кратно уменьшается, и рабочие запросы за последние месяцы стабильно укладываются в кэш и выполняются быстро.

*(Примечание по источникам: теоретические модели **CAP** и **PACELC**, детальное сравнение **вертикального vs горизонтального** масштабирования, **L4 vs L7** балансировки нагрузки, **шардирования** (выбор ключа шардирования и проблема hot partitions) и работы **CDN** в загруженных источниках не раскрыты.)*

```
[Клиенты / ТСД]
       │
       ▼
[Reverse Proxy / API Gateway (Nginx / YARP)]
       │
       ├─────────────────────────┐
       ▼                         ▼
[Pod 1: ASP.NET Core]     [Pod N: ASP.NET Core]
  ├── L1 (IMemoryCache)     ├── L1 (IMemoryCache)
  │         │               │
  │         ▼               ▼
  │   [L2: Redis Cluster (Cache-Aside / HybridCache)]
  │
  ├── Commands (Write Path) ──► [PostgreSQL Master] ──(Async Replication)──► [Read Replica]
  │                                  │                                             ▲
  └── Queries (Read Path)  ──────────┴─────────────────────────────────────────────┘
                                        (Dapper: допустим небольшой replication lag)
```

**Ключевые тезисы:**
* Reverse proxy (**Nginx**, **YARP**) защищает Kestrel, распределяет трафик между репликами сервиса и помогает в поэтапной миграции (*Strangler Fig*).
* Вынос чтения (Queries) на **Read Replicas** и в **Redis** разгружает Master БД, но вводит **Eventual Consistency (replication lag)** — команда должна возвращать созданный ресурс в ответе, а не требовать мгновенного перечитывания с реплики.
* **Партиционирование** крупных таблиц по датам (например, по 3 месяца или по годам) кратно сокращает объём активных данных и индексов в памяти PostgreSQL.

---

## 7. Коммуникации и узкие места: REST, gRPC, WebSockets, Rate Limiting и фоновые воркеры

Выбор протокола коммуникации в .NET-системе определяется характером нагрузки и потребителями. **REST (HTTP + JSON)** — стандарт для взаимодействия с внешними клиентами, SPA и мобильными приложениями; в ASP.NET Core Minimal APIs/Controllers опираются на семантику глаголов (`GET` — безопасный и идемпотентный, `POST` — небезопасный, `PUT`/`DELETE`) и единый формат ошибок RFC 9457 `ProblemDetails`. Для внутреннего высокопроизводительного взаимодействия **server-to-server** между микросервисами альтернативой выступает **gRPC** — бинарный RPC-протокол со строгими контрактами (Protobuf) и кодогенерацией поверх HTTP/2, встроенный в ASP.NET Core. Он быстрее JSON-сериализации, но сложнее в отладке и не имеет привычного Swagger/OpenAPI.

Когда запрос не требует мгновенного синхронного ответа от внешней системы (или его обработка тяжёлая/ненадёжная), связность убирают через **асинхронные брокеры сообщений** (**RabbitMQ** с **MassTransit** или **Apache Kafka**). Продюсер фиксирует событие в локальной БД через `Transactional Outbox` и возвращает ответ клиенту, а брокер буферизует пики нагрузки, обеспечивая сглаживание всплесков трафика и доставку `At-Least-Once`. Для сценариев, где сервер должен сам активно доставлять обновления клиентам в реальном времени (дашборды, чаты, статусы), в ASP.NET Core применяются **WebSockets** и высокоуровневая надстройка **SignalR** (дающая RPC-модель поверх WebSockets и автоматические fallback-транспорты). *(Примечание по источникам: детали **Webhooks**, **Server-Sent Events (SSE)** и паттерна **BFF (Backend for Frontend)** в загруженных текстах не раскрыты; упоминаются только общие API Gateway — `YARP` и `Ocelot`.)*

Для защиты сервисов от перегрузок и каскадных сбоев на входе и выходе настраиваются **Rate Limiting** и механизмы сдерживания нагрузки (**Backpressure**). На входящем периметре Rate Limiting защищает API от брутфорса и злоупотреблений. На исходящих вызовах к внешним сервисам в **Polly v8 (`AddStandardResilienceHandler`)** первым слоем стоит **`RateLimiter` / `ConcurrencyLimiter` (Bulkhead)** (по умолчанию лимит 1000 параллельных запросов без очереди ожидания), который отсекает лишнюю нагрузку *до* выделения таймаутов и ретраев. В брокерных контурах роль backpressure выполняет связка **`PrefetchCount`** + **`ConcurrentMessageLimit`** в MassTransit (обычно 16–32), не позволяющая консьюмеру набрать в память больше сообщений, чем он способен переварить без истощения пула соединений БД.

Надёжная фоновая обработка в .NET строится на **`IHostedService` / `BackgroundService`** (или планировщиках вроде **Quartz.NET** с атрибутом `[DisallowConcurrentExecution]` и **Hangfire**). Важнейший технический нюанс: `BackgroundService` регистрируется в DI как **`Singleton`**, поэтому обращаться напрямую к `Scoped`-сервисам (`DbContext`) из него нельзя — это приведёт к **Captive Dependency** (утечке памяти и гонкам данных). Внутри цикла обработки воркер обязан вручную создавать область видимости через `IServiceScopeFactory.CreateScope()`, использовать `PeriodicTimer` для интервалов и забирать батчи из PostgreSQL через `SELECT ... FOR UPDATE SKIP LOCKED`, чтобы параллельные поды не блокировали друг друга.

```csharp
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

// Безопасный фоновый воркер (Singleton) с изоляцией Scoped DbContext на каждую итерацию
public sealed class OutboxDispatcherWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<OutboxDispatcherWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));

        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using AsyncServiceScope scope = scopeFactory.CreateAsyncScope();
                var processor = scope.ServiceProvider.GetRequiredService<IOutboxBatchProcessor>();
                await processor.ProcessNextBatchAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Ошибка при обработке батча Outbox");
            }
        }
    }
}
```

**Ключевые тезисы:**
* **REST** (JSON/HTTP) оптимален для публичных и клиентских API, **gRPC** (Protobuf/HTTP/2) — для быстрых внутренних server-to-server контрактов, а **брокеры (RabbitMQ/Kafka)** — для асинхронной развязки и сглаживания пиков.
* Для real-time обновлений в ASP.NET Core используют **WebSockets** и **SignalR**.
* **Rate Limiting** и **ConcurrencyLimiter (Bulkhead)** в Polly v8 + `PrefetchCount` / `ConcurrentMessageLimit` в MassTransit защищают систему от перегрузки и истощения пула потоков/БД.
* Любой `BackgroundService` является `Singleton`, поэтому для работы с `DbContext` обязан создавать скоуп через `IServiceScopeFactory`.

---

## 8. Фреймворк System Design интервью и разбор типовых кейсов

На собеседовании уровня Middle+ и Senior в вопросах проектирования (System Design) оценивают не заученные названия облачных сервисов, а **умение выявлять узкие места (bottlenecks), выбирать прагматичные компромиссы без оверинжиниринга и защищать консистентность данных**. Опираясь на кейсы из загруженных материалов (проектирование высоконагруженной WMS-системы под 600+ RPS, асинхронная доставка событий и расследование деградации БД), структурированный разбор любой задачи удобно вести по пяти шагам:
1. **Уточнение требований и границ (Read vs Write, SLA):** Какова пропорция чтения к записи (например, 600 RPS на чтение остатков на ТСД vs редкие транзакции списания)? Допустима ли Eventual Consistency на чтении (лаг 10–30 секунд) и где нужна строгая консистентность (нельзя продать/списать отсутствующий товар)?
2. **High-Level архитектура и контракты:** Разделение на синхронный API-контур (Minimal APIs / Controllers, RFC 9457 `ProblemDetails`, JWT/RBAC, `X-Idempotency-Key`), кэш (`Redis` / `HybridCache`), БД (`PostgreSQL Master + Read Replica`) и асинхронный контур (`RabbitMQ` + `MassTransit`).
3. **Схема данных и выбор ORM:** `Commands` идут через EF Core (инварианты + `SaveChangesAsync`), `Queries` — через Dapper + `splitOn` и композитные/частичные индексы, проверенные `EXPLAIN (ANALYZE, BUFFERS)`.
4. **Анализ Bottlenecks и точек отказа (SPOF):** Где упадёт система при 10x пике или отказе компонента? (Cache Stampede, Connection Pool Starvation, Dual Write, дубли в очереди).
5. **Наблюдаемость и деградация:** OpenTelemetry (`ActivitySource`/`traceparent` + Jaeger), Serilog (JSON в Loki/Seq), метрики Npgsql/Polly в Prometheus/Grafana и Graceful Degradation через Polly Fallback.

*(Примечание по источникам: формульный шаблон «расчётов RPS, RAM и объёма диска на салфетке» в загруженных источниках явно не приводится — расчёты и обоснования строятся качественно и на реальных бенчмарках из кейсов, таких как 600 RPS или таблицы на 5–50 млн строк.)*

### Кейс 1: Система заказов / резервирования остатков без overselling (600+ RPS)
* **Задача:** Спроектировать узел чтения и списания остатков (WMS / E-Commerce) с нагрузкой 600 RPS на чтение и строгим запретом на уход остатка в минус при конкурентном списании.
* **Read Path (чтение):** Применяется **`.NET 9 HybridCache` (L1 + L2 Redis)** по стратегии Cache-Aside с коротким TTL (L1: 10–30 с, L2: 10 мин). 99% запросов обслуживаются из локального L1-кэша за доли миллисекунды, снимая нагрузку с Redis и PostgreSQL. При истечении ключа в Redis встроенный **Request Coalescing** (или `SemaphoreSlim(1, 1)` + Double-Checked Locking в .NET 8) пускает в БД только 1 поток с инстанса вместо 500, предотвращая **Cache Stampede**.
* **Write Path (резервирование / списание):** Никогда не опирается на кэш! Запрос защищается **`X-Idempotency-Key`**, открывает короткую транзакцию в PostgreSQL Master (без внешнего HTTP I/O внутри!), блокирует конкретную строку ячейки через **`SELECT ... FOR UPDATE`** и атомарно обновляет остаток с проверкой **`WHERE quantity_available >= @requested`** (и `CHECK`-ограничением в схеме). После `COMMIT` ключ `inventory:{location_id}` принудительно удаляется из Redis (`RemoveAsync`).
* **Отказ Redis:** Срабатывает **Polly Circuit Breaker + Fallback**, переводящий чтение напрямую на **Read Replica PostgreSQL** (Graceful Degradation).

### Кейс 2: Надёжный сервис асинхронных уведомлений и интеграционных событий
* **Задача:** После оформления заказа необходимо гарантированно уведомить сторонние системы и отправить сообщение пользователю (Telegram / Email), не тормозя HTTP-ответ и не теряя события при падении брокера.
* **Архитектура:** API в рамках одной транзакции сохраняет заказ и событие в таблицу `OutboxMessage` (MassTransit **`UseBusOutbox`**). Клиент сразу получает `201 Created`.
* **Доставка и масштабирование:** Фоновый воркер вычитывает неотправленные сообщения батчами с **`FOR UPDATE SKIP LOCKED`** (несколько подов не блокируют друг друга) и публикует их в RabbitMQ (`Topic` Exchange).
* **Отказоустойчивость консьюмера:** На `ReceiveEndpoint` ограничены `PrefetchCount = 32` и `ConcurrentMessageLimit = 16`. Кратковременные сбои (секунды) отрабатывает **`UseMessageRetry`**, длительную недоступность внешнего шлюза (минуты/часы) — **`UseDelayedRedelivery`** (`x-delayed-message`) и **`UseCircuitBreaker`**, а «ядовитые» сообщения уходят в **DLX**. Дубли при доставке `At-Least-Once` отсекает **Consumer Inbox (`InboxState` по `MessageId`)**.

```sql
-- Схема ядра транзакционного резервирования без overselling + Outbox в PostgreSQL
CREATE TABLE inventory_balances (
    stock_item_id uuid NOT NULL,
    location_id uuid NOT NULL,
    quantity_available int NOT NULL CHECK (quantity_available >= 0),
    PRIMARY KEY (stock_item_id, location_id)
);

-- Атомарное резервирование в транзакции Write Path
BEGIN;
SELECT quantity_available
FROM inventory_balances
WHERE stock_item_id = @SkuId AND location_id = @LocationId
FOR UPDATE;

UPDATE inventory_balances
SET quantity_available = quantity_available - @Qty
WHERE stock_item_id = @SkuId
  AND location_id = @LocationId
  AND quantity_available >= @Qty;
-- Плюс в этой же транзакции INSERT INTO outbox_messages (...)
COMMIT;
```

**Ключевые тезисы:**
* На System Design интервью всегда разделяйте **Read Path** (кэш, реплики, Dapper, допустим replication lag) и **Write Path** (строгая транзакция БД, инварианты, блокировки, идемпотентность).
* Никогда не принимайте решение о списании денег или товара по данным из кэша — используйте `SELECT ... FOR UPDATE` + `CHECK`-ограничения на уровне PostgreSQL.
* Любую внешнюю отправку (уведомления, брокер) изолируйте от основной транзакции через **Transactional Outbox**, а консьюмеров защищайте через **Inbox (`MessageId`)**, `PrefetchCount`, `Retry/Redelivery` и `DLX`.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Мы хотим перевести весь проект из 4-слойной Clean Architecture в Vertical Slice Architecture, но боимся, что разработчики начнут копипастить бизнес-логику по разным папкам. Как это контролировать?*
   * **Слабый ответ джуна:** «В VSA каждый срез должен быть полностью независимым, поэтому копировать код между срезами нормально, рефакторить не нужно».
   * **Сильный ответ мидла:** «В VSA важно отличать дублирование plumbing/DTO от дублирования бизнес-истины. Локальные DTO и SQL-запросы внутри среза можно не объединять, но если два среза считают одну и ту же бизнес-логику (скидки, налоги, переходы статусов), это code smell — такую логику нужно опускать в доменные **Aggregates / Value Objects** (push behavior down). А сквозную инфраструктуру (валидация, логирование, транзакции) выносим в Middleware, Endpoint Filters или Pipeline Behaviors».

2. **Вопрос:** *После внедрения Read Replica для всех `GET`-запросов в CQRS пользователи пожаловались: они создают заказ (`POST /orders`), страница сразу перезагружается (`GET /orders/{id}`), и приложение отвечает `404 Not Found`. Почему и как починить?*
   * **Слабый ответ джуна:** «Значит, в `POST /orders` забыли вызвать `SaveChangesAsync()`, или сломался маппинг».
   * **Сильный ответ мидла:** «Это проявление **Eventual Consistency (replication lag)**: запись прошла на Master, а мгновенный `GET` ушёл на Read Replica, до которой WAL ещё не доехал. Самое чистое решение — возвращать созданный объект или ID/ключевые поля прямо из команды `POST` (и обновлять UI ими без немедленного повторного запроса), либо для критичных read-your-own-writes сценариев направлять конкретный запрос на Master».

3. **Вопрос:** *Зачем нам усложнять код `Transactional Outbox` и фоновыми воркерами, если у нас сейчас контроллер просто делает `await db.SaveChangesAsync()` и сразу `await publishEndpoint.Publish(evt)`? На тестах всё работает идеально.*
   * **Слабый ответ джуна:** «Чтобы не тормозить контроллер, если RabbitMQ отвечает медленно».
   * **Сильный ответ мидла:** «Это классическая проблема **Dual Write**: БД и RabbitMQ не участвуют в общей транзакции. Если между коммитом в PostgreSQL и отправкой в брокер упадёт под, моргнёт сеть или перезапустится RabbitMQ, заказ останется в базе навсегда, а остальные сервисы никогда о нём не узнают. Outbox переносит публикацию события в локальную транзакцию БД, гарантируя атомарность и доставку уровня At-Least-Once».

4. **Вопрос:** *У нас сервис на .NET 8 отправляет HTTP-запросы в платёжный шлюз через `HttpClient` с `AddStandardResilienceHandler()`. В логах видим, что при таймаутах клиента один и тот же платёж иногда уходит в шлюз три раза. Как исправить?*
   * **Слабый ответ джуна:** «Надо убрать `AddStandardResilienceHandler()` и написать свой `try-catch`».
   * **Сильный ответ мидла:** «`AddStandardResilienceHandler()` по умолчанию ретраит все HTTP-методы, включая небезопасный `POST`. Если шлюз успел провести списание, но ответ не дошёл за `AttemptTimeout` (10с), Polly сделает до 3 повторов. Нужно либо отключить ретраи для небезопасных методов через `options.Retry.DisableForUnsafeHttpMethods()`, либо обязательно передавать в шлюз ключ идемпотентности `X-Idempotency-Key`».

5. **Вопрос:** *Когда в проекте реально стоит выделять микросервисы, а когда лучше остаться на Modular Monolith с Vertical Slices?*
   * **Слабый ответ джуна:** «Микросервисы всегда лучше, потому что это современный стандарт, и каждый сервис можно писать на своём языке».
   * **Сильный ответ мидла:** «Микросервисы приносят сетевую задержку, проблему Dual Write, Eventual Consistency, саги и дорогой дебаг без распределённой трассировки. Пока нет острой необходимости в независимом масштабировании отдельных подсистем или независимом цикле релиза нескольких команд, **Modular Monolith + Vertical Slices** даёт строгие границы модулей внутри одного процесса, быстрые интеграционные тесты и минимум операционной сложности».

---

## Практические архитектурные задания-разборы

### Задание 1: Спроектируй защиту от «двойного списания» в WMS-складе
* **Условие:** Кладовщики работают с терминалами сбора данных (ТСД) в зонах со слабым Wi-Fi. При нажатии кнопки «Списать 5 единиц SKU-42 из ячейки A-1» запрос иногда зависает, и ТСД повторяет `POST /api/inventory/deduct`. В базе 10 000 позиций, 600 RPS на чтение остатков.
* **Что нужно расписать в решении:**
  1. Полный путь **Write Path** (от Middleware до PostgreSQL `COMMIT` и инвалидации кэша).
  2. Полный путь **Read Path** (L1/L2 кэш, защита от Cache Stampede, поведение при падении Redis).
* **Критерий проверки:** В решении учтены: проверка актуальности сессии в Middleware (`InvokeAsync`), заголовок `X-Idempotency-Key` + `UNIQUE`/`ON CONFLICT`, отказ от списания по данным из кэша, транзакция в Postgres с `SELECT ... FOR UPDATE` + `CHECK (quantity_available >= 0)`, принудительное удаление ключа в Redis после коммита, а на чтении — `HybridCache` (или `SemaphoreSlim` + `IDistributedCache`) и Polly `CircuitBreaker` + `Fallback` на Read Replica.

### Задание 2: Найди 4 архитектурные ошибки в коде консьюмера и воркера
* **Условие:** Разработчик написал фоновый сервис рассылки уведомлений о заказах:
  1. `OrderNotificationWorker : BackgroundService` принимает `AppDbContext` прямо в конструктор.
  2. При создании заказа контроллер вызывает `await db.SaveChangesAsync();` и следующей строкой `await bus.Publish(new OrderCreated(id));`.
  3. В MassTransit на `ReceiveEndpoint` выставлено `UseMessageRetry(r => r.Interval(20, TimeSpan.FromMinutes(1)))`, а `PrefetchCount` не задан (огромный поток сообщений).
  4. Консьюмер перед отправкой письма проверяет `if (!await db.SentLogs.AnyAsync(x => x.MsgId == ctx.MessageId))` и после отправки делает `INSERT`.
* **Критерий проверки:** Найдены и исправлены все 4 проблемы: 1) **Captive Dependency** (`BackgroundService` — Singleton, нужен `IServiceScopeFactory.CreateAsyncScope()`); 2) **Dual Write** (нужен `Transactional Outbox` / `UseBusOutbox`); 3) **Блокировка памяти/очереди долгим in-memory Retry** (нужен `UseDelayedRedelivery` + `PrefetchCount`/`ConcurrentMessageLimit` 16–32); 4) **Race Condition при дедупликации** (нужен MassTransit `InboxState` / `UseEntityFrameworkOutbox` или атомарный `UNIQUE` + `INSERT ... ON CONFLICT DO NOTHING`).

### Задание 3: Разбери деградацию API от 300 мс до 18 секунд (System Design / Incident Review)
* **Условие:** После полугода работы в продакшене эндпоинт `GET /api/reports/stock` начал отвечать 18 секунд, а периодически другие эндпоинты падают с `TimeoutException: The operation has timed out while waiting for a connection from the pool`.
* **Что нужно расписать в решении:** Пошаговый план диагностики (от OpenTelemetry/Jaeger и метрик Npgsql до `EXPLAIN (ANALYZE, BUFFERS)` и `pg_stat_activity`) и архитектурные меры исправления.
* **Критерий проверки:** План включает: 1) проверку `npgsql_connection_pool_waiting_count` и `pg_stat_activity` (`now() - xact_start`) на предмет удержания транзакций (Connection Pool Starvation); 2) проверку спанов в Jaeger на N+1 запросы; 3) перенос тяжёлого чтения с EF Core (`Include` / Change Tracker) на Dapper + `splitOn` и `.Select()`-проекцию; 4) анализ `EXPLAIN (ANALYZE, BUFFERS)` и добавление композитного/покрывающего индекса (плюс при росте таблицы до десятков млн строк — партиционирование и вынос на Read Replica / кэш).

