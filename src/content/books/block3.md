# Блок 3: ASP.NET Core, DI, Middleware и безопасность (учебник уровня Middle .NET Backend)

---

## 1. Архитектура Kestrel и жизненный цикл HTTP-запроса

Современное приложение ASP.NET Core — это обычное консольное приложение, которое самостоятельно поднимает хост и веб-сервер (в отличие от старого ASP.NET, жёстко привязанного к Windows IIS). Точкой входа в `.NET 6+` выступает связка `WebApplicationBuilder` и `WebApplication`, построенная поверх универсального хоста (`IHost`). При вызове `WebApplication.CreateBuilder(args)` настраивается конфигурация, логирование и контейнер зависимостей (`IServiceCollection`), а `builder.Build()` собирает сам конвейер приложения. Прослушивание входящих сетевых соединений начинается только после вызова `app.Run()`.

По умолчанию в качестве веб-сервера используется **Kestrel** — быстрый, кроссплатформенный HTTP-сервер с открытым исходным кодом. На практике в продакшене Kestrel редко выставляют напрямую в интернет: чаще перед ним ставят обратный прокси (Reverse Proxy) — IIS на Windows, NGINX/HAProxy/Apache на Linux или YARP на базе самого .NET. Прокси принимает внешний трафик, терминирует TLS или балансирует нагрузку и пересылает запросы в Kestrel.

Сетевой транспорт Kestrel работает поверх сокетов и высокопроизводительных абстракций `System.IO.Pipelines`, считывая байты входящего запроса с минимизацией копирования в управляемой куче. Распарсенный сырой HTTP-запрос преобразуется в объект `HttpContext` — единый контейнер состояния конкретного запроса и ответа. Внутри `HttpContext` объединяются `HttpRequest`, `HttpResponse`, данные пользователя `ClaimsPrincipal` (`HttpContext.User`), токен отмены разрыва соединения `HttpContext.RequestAborted`, `RequestServices` (Scoped-провайдер DI текущего запроса) и словарь метаданных `Items`.

После формирования `HttpContext` Kestrel передаёт его в конвейер Middleware. Каждый компонент конвейера может прочитать или изменить `HttpContext`, передать управление дальше и обработать результат на обратном пути. Когда конвейер завершает работу, Kestrel сериализует `HttpResponse` обратно в сырой HTTP-ответ и отправляет его клиенту (или обратному прокси).

Для потоковой обработки больших тел запросов без выгрузки всего payload в оперативную память в обработчики Minimal API можно напрямую инжектировать `Stream` (соответствует `HttpRequest.Body`) или `PipeReader` (соответствует `HttpContext.BodyReader`). Аналогично на стороне клиента и сервисов для потоковой десериализации JSON без буферизации в `.NET 8` применяется `GetFromJsonAsAsyncEnumerable<T>()`, а для отдачи файлов с поддержкой частичной докачки используется `Results.File(..., enableRangeProcessing: true)`.

*(Примечание по источникам: внутреннее устройство интерфейса `IFeatureCollection` и детальное обоснование потоконебезопасности `HttpContext` при передаче в `Task.Run` в загруженных отрывках не расписаны; в книге по DI лишь зафиксировано, что в рамках одного запроса ASP.NET Core гарантирует последовательное выполнение кода при корректном использовании `await`, а для доступа вне конструкторов применяется `IHttpContextAccessor`.)*

```csharp
using System.IO.Pipelines;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

// Потоковое чтение большого тела запроса через Stream без буферизации всего файла в памяти
app.MapPost("/upload-stream", async (HttpRequest request, Stream body, CancellationToken ct) =>
{
    long totalBytes = 0;
    byte[] buffer = new byte[8192];
    int read;
    while ((read = await body.ReadAsync(buffer, ct)) > 0)
    {
        totalBytes += read;
    }
    return Results.Ok(new { BytesProcessed = totalBytes });
});

app.Run();
```

**Ключевые тезисы:**
* Приложение ASP.NET Core — это self-hosted процесс с веб-сервером Kestrel, который обычно работает за обратным прокси (NGINX, IIS, YARP).
* Kestrel считывает байты через сокеты и `System.IO.Pipelines`, формирует `HttpContext` и прогоняет его через конвейер Middleware.
* `HttpContext` является хранилищем состояния ровно одного HTTP-запроса (`Request`, `Response`, `User`, `RequestServices`, `RequestAborted`).
* Для больших объёмов данных следует читать тело потоково через `Stream` (`HttpRequest.Body`) или `PipeReader` (`HttpContext.BodyReader`), не загружая всё в память.

---

## 2. Конвейер Middleware

Конвейер Middleware в ASP.NET Core устроен по паттерну «Цепочка ответственности» (Chain of Responsibility): по сути, это вложенная цепочка делегатов `RequestDelegate` (`Task RequestDelegate(HttpContext context)`). Каждый компонент получает `HttpContext`, выполняет логику *до* вызова следующего звена (`await _next(context)`), а затем может выполнить логику *после* — уже на обратном пути, когда ответ возвращается к Kestrel.

Конвейер является двунаправленным, и любой компонент может применить **short-circuiting** (короткое замыкание) — сформировать ответ самостоятельно и **не вызывать** `_next(context)`. Такой компонент называется терминальным (terminal middleware): например, `StaticFileMiddleware`, отдавший файл с диска, или `AuthorizationMiddleware`, прервавший запрос при нехватке прав, не пропускают запрос дальше к эндпоинту. Важно помнить, что после того как тело ответа уже начало отправляться клиенту (headers are read-only), последующие middleware (включая обработчик ошибок) уже не смогут изменить статус-код или переписать ответ.

В `Program.cs` порядок регистрации вызовов `Use*` критически важен, так как каждый middleware видит только то, что подготовили предыдущие компоненты. Более того, `WebApplication` в `.NET 6+` автоматически добавляет базовые компоненты (`HostFilteringMiddleware`, `ForwardedHeadersMiddleware`, `DeveloperExceptionPageMiddleware` в Development, `RoutingMiddleware`, `AuthenticationMiddleware`, `AuthorizationMiddleware` и `EndpointMiddleware` в конце), если они не размещены явно.

Эталонный порядок регистрации в `Program.cs` выстраивается так:
1. Обработка исключений (`UseExceptionHandler` / `UseDeveloperExceptionPage`) — самой первой, чтобы перехватывать падения всех нижележащих звеньев.
2. Заголовки прокси и безопасность транспорта (`UseHsts`, `UseHttpsRedirection`).
3. Статические файлы (`UseStaticFiles`) — *до* маршрутизации, чтобы отдавать файлы без лишней работы роутера.
4. Маршрутизация (`UseRouting`) — сопоставляет URL с эндпоинтом и записывает выбранный `Endpoint` и его метаданные в `HttpContext`.
5. `UseCors` — **строго после `UseRouting` и до `UseAuthentication`/`UseAuthorization`**: маршрутизация уже определила целевой эндпоинт для проверки политик CORS, а браузерные preflight-запросы `OPTIONS` (приходящие без токена) не должны блокироваться авторизацией.
6. `UseAuthentication` — считывает токен/куку и заполняет `HttpContext.User`.
7. `UseAuthorization` — **после `UseRouting` и `UseAuthentication`**: проверяет права пользователя на выбранный эндпоинт.
8. Конечные точки (`MapControllers()`, `MapGet(...)` и др. через `EndpointMiddleware`).

При создании собственных компонентов различают два подхода:
* **Convention-based Middleware:** обычный класс, принимающий `RequestDelegate next` в конструктор и имеющий метод `Invoke` или `InvokeAsync`. Такой класс инстанцируется при старте приложения как **Singleton**. В его конструктор **нельзя** внедрять `Scoped`-сервисы (возникнет Captive Dependency) — их нужно передавать параметрами прямо в `InvokeAsync(HttpContext context, IMyScopedService svc)`, откуда ASP.NET Core резолвит их из `context.RequestServices` на каждый запрос.
* **Factory-based Middleware (`IMiddleware`):** класс реализует интерфейс `IMiddleware` с фиксированной сигнатурой `Task InvokeAsync(HttpContext context, RequestDelegate next)`. Он обязан быть явно зарегистрирован в DI (например, `AddScoped<MyMiddleware>()`) и создаётся фабрикой заново на каждый запрос, поэтому `Scoped`-зависимости внедряются прямо в его конструктор.

*(Примечание по источникам: детали низкоуровневых лямбда-перегрузок `Use` vs `Run` vs `Map` и точное место `UseRateLimiter()` в конвейере в загруженных отрывках подробно не описаны.)*

```csharp
// 1. Convention-based Middleware (Singleton): Scoped-сервис передаётся в InvokeAsync
public class SessionValidationMiddleware(RequestDelegate next)
{
    public async Task InvokeAsync(HttpContext context, ISessionContext sessionContext)
    {
        var deviceId = context.Request.Headers["X-Device-Id"].FirstOrDefault();
        if (string.IsNullOrEmpty(deviceId) || !await sessionContext.IsActiveAsync(deviceId, context.RequestAborted))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return; // Short-circuiting: не вызываем next(context)
        }

        await next(context);
    }
}

// 2. Factory-based Middleware (IMiddleware): регистрируется как Scoped, зависимости — в конструктор
public sealed class AuditMiddleware(ISessionContext sessionContext) : IMiddleware
{
    public async Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        await sessionContext.TrackRequestAsync(context.Request.Path);
        await next(context);
    }
}
```

**Ключевые тезисы:**
* Конвейер Middleware — двусторонняя цепочка делегатов `RequestDelegate`; невызов `next(context)` делает short-circuiting.
* Строгий порядок: `ExceptionHandler` → `HttpsRedirection` → `StaticFiles` → `UseRouting` → `UseCors` → `UseAuthentication` → `UseAuthorization` → `Endpoints`.
* Convention-based middleware живёт как **Singleton** (Scoped-сервисы инжектятся только в `InvokeAsync`), а `IMiddleware` требует регистрации в DI и живёт как **Scoped** (Scoped-сервисы — в конструктор).

---

## 3. Dependency Injection (DI) под капотом

Встроенный контейнер `Microsoft.Extensions.DependencyInjection` (MS.DI) чётко разделяет два этапа: **конфигурацию** через `IServiceCollection` (`builder.Services`) и **разрешение зависимостей** через `IServiceProvider` (`app.Services` или скоуп запроса). Контейнер поддерживает регистрацию нескольких реализаций одного интерфейса (при инъекции `IEnumerable<T>` вернутся все, при инъекции одиночного `T` — последняя зарегистрированная), а для условной регистрации по умолчанию в библиотеках применяются методы `TryAdd*` и `Replace`.

Различают три времени жизни сервисов:
* **Transient:** новый экземпляр создаётся при каждом обращении к контейнеру (даже в рамках одного графа зависимостей одного HTTP-запроса могут появиться два разных объекта).
* **Scoped:** один экземпляр на всю область видимости (`IServiceScope`). В ASP.NET Core каждый HTTP-запрос автоматически создаёт свой скоуп — идеальный выбор для `DbContext` (он не потокобезопасен и рассчитан на короткий Unit of Work).
* **Singleton:** единственный экземпляр на всё время работы приложения; обязан быть полностью потокобезопасным. (Примечание: при регистрации готового инстанса `AddSingleton(new Service())` контейнер **не** вызывает его `Dispose` при завершении приложения.)

Главная ловушка времён жизни — **Captive Dependency** («пленение зависимости»): когда долгоживущий `Singleton` принимает в конструктор `Scoped`-зависимость (например, `DbContext`). В этом случае `DbContext` удерживается синглтоном вечно: накапливает сущности в Change Tracker, вызывает утечку памяти и падает в многопоточном доступе (`A second operation was started on this context instance...`). Чтобы ловить такие ошибки, в `WebApplicationBuilder` предусмотрены проверки `ValidateScopes` и `ValidateOnBuild` (проверяет ещё и полноту графа всех регистраций при старте). По умолчанию из-за накладных расходов они включены только в `Development`, но их можно принудительно включить для всех сред через `builder.Host.UseDefaultServiceProvider(o => { o.ValidateScopes = true; o.ValidateOnBuild = true; })`.

Если нужно безопасно получить `Scoped`-сервис внутри `Singleton`, `BackgroundService` или в `Program.cs` до запуска `app.Run()`, нельзя запрашивать его напрямую из корневого `IServiceProvider` (иначе он фактически станет синглтоном). Необходимо внедрить `IServiceScopeFactory` (или вызвать `CreateAsyncScope()` / `CreateScope()`) и разрешать сервис из `scope.ServiceProvider` внутри блока `await using` — при выходе из блока все `Scoped` и `Transient` сервисы с `IDisposable`/`IAsyncDisposable` будут автоматически освобождены.

Отдельная опасная утечка памяти связана с **Transient-сервисами, реализующими `IDisposable`**: контейнер запоминает ссылки на все созданные им `IDisposable`-объекты, чтобы вызвать `Dispose()` по окончании скоупа. Если такой `Transient IDisposable` разрешить напрямую из корневого `IServiceProvider`, корневой контейнер будет удерживать все созданные экземпляры в памяти до самой остановки приложения (решение — использовать фабричный паттерн с `ActivatorUtilities.CreateInstance` и диспоузить объект вручную). Также в **.NET 8** появились **Keyed Services** (`AddKeyedSingleton`, `AddKeyedScoped`, `AddKeyedTransient`), позволяющие регистрировать и получать реализации по ключу через атрибут `[FromKeyedServices("key")]` или `IKeyedServiceProvider.GetRequiredKeyedService<T>("key")`.

```csharp
var builder = WebApplication.CreateBuilder(args);

// Включаем строгую проверку Captive Dependency и графа зависимостей во всех окружениях
builder.Host.UseDefaultServiceProvider(options =>
{
    options.ValidateScopes = true;
    options.ValidateOnBuild = true;
});

// Keyed Services (.NET 8+)
builder.Services.AddKeyedSingleton<INotificationSender, EmailSender>("email");
builder.Services.AddKeyedSingleton<INotificationSender, SmsSender>("sms");

var app = builder.Build();

app.MapPost("/notify/sms", ([FromKeyedServices("sms")] INotificationSender sender) =>
{
    return Results.Ok(sender.GetType().Name);
});

app.Run();

public interface INotificationSender { }
public sealed class EmailSender : INotificationSender { }
public sealed class SmsSender : INotificationSender { }
```

**Ключевые тезисы:**
* Сервис может зависеть только от зависимостей с таким же или более длинным временем жизни (Singleton → только Singleton; Scoped → Scoped/Singleton).
* `ValidateScopes` и `ValidateOnBuild` по умолчанию активны только в `Development`; на проде без их включения Captive Dependency проявится скрытыми гонками и утечками.
* Внутри `Singleton` и `BackgroundService` для работы со `Scoped`-сервисами создавайте явный скоуп через `IServiceScopeFactory.CreateScope()` / `CreateAsyncScope()`.
* Никогда не резолвите `Transient` или `Scoped` сервисы с `IDisposable` из корневого контейнера — он удержит их до завершения процесса.

---

## 4. Маршрутизация, Model Binding, валидация и Filters vs Minimal API

Маршрутизация (**Endpoint Routing**) в ASP.NET Core разделена на два шага и два отдельных middleware: сначала `RoutingMiddleware` сопоставляет входящий URL (без учёта регистра) и HTTP-метод с таблицей шаблонов, выбирает целевой `Endpoint` и прикрепляет его к `HttpContext`; затем запрос проходит остальные промежуточные компоненты (например, авторизацию, которая уже видит выбранный эндпоинт и его метаданные), и только в самом конце `EndpointMiddleware` запускает обработчик. Если ни один шаблон не подошёл, `EndpointMiddleware` пропускает запрос, и фиктивный терминальный обработчик возвращает `404 Not Found` (а если путь совпал, но не совпал HTTP-глагол — `405 Method Not Allowed`).

Перед вызовом обработчика выполняется **Model Binding** — извлечение строковых данных из HTTP-запроса и преобразование их в CLR-типы. В Minimal API приоритет источников биндинга строго определён:
1. Явные атрибуты: `[FromRoute]`, `[FromQuery]`, `[FromHeader]`, `[FromBody]`, `[FromServices]`.
2. Известные системные типы (`HttpContext`, `HttpRequest`, `HttpResponse`, `CancellationToken`, `ClaimsPrincipal`, `Stream`, `PipeReader`, `IFormFile`).
3. Кастомный биндинг через статический метод `BindAsync(HttpContext)`.
4. Простые типы (и пользовательские типы со статическим методом `TryParse` / `IParsable<T>`) — из маршрута или query string.
5. Зарегистрированные сервисы из DI-контейнера.
6. Десериализация JSON из тела запроса для сложных типов (только JSON; `application/x-www-form-urlencoded` в Minimal API автоматически не биндится). Для группировки параметров используется атрибут `[AsParameters]`. Важная ловушка: не используйте route constraints вроде `{id:int}` для валидации бизнес-данных — при передаче `/item/abc` маршрут просто не сматчится и вернёт `404` вместо ожидаемого `400 Bad Request`.

В классических **MVC-контроллерах** используется богатый пайплайн фильтров с фиксированными этапами: `Authorization` → `Resource` (позволяет делать short-circuiting до Model Binding) → `Action` (до/после действия, имеет доступ к аргументам) → `Exception` → `Result`. В **Minimal API** (начиная с .NET 7) вместо этой иерархии работает единый вложенный конвейер **Endpoint Filters** (`AddEndpointFilter`, `IEndpointFilter`, `AddEndpointFilterFactory`), который можно навешивать на конкретный эндпоинт или на целую группу маршрутов через `RouteGroupBuilder` (`app.MapGroup("/api/orders")`).

Принципиальное отличие в валидации: в контроллерах с атрибутом `[ApiController]` фреймворк автоматически проверяет `ModelState.IsValid` (с учётом атрибутов `DataAnnotations`) и при ошибке сразу возвращает `400 Bad Request` с `ValidationProblemDetails`, а также автоматически выводит `[FromBody]` для сложных типов. В **Minimal API автовалидации `ModelState` нет** — Microsoft сознательно отказалась от неё ради производительности и гибкости. Поэтому в Minimal API валидацию реализуют явно: либо через `MinimalApis.Extensions` (метод `.WithParameterValidation()` в связке с `DataAnnotations` и `IValidatableObject`), либо через библиотеку **FluentValidation** — внутри `EndpointFilter`, в `IPipelineBehavior` (MediatR) или через `ValidateAndThrowAsync` с перехватом в `IExceptionHandler`.

```csharp
using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Mvc;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

var group = app.MapGroup("/api/items")
    .AddEndpointFilter<SimpleValidationFilter>();

group.MapPost("/{id}", (
    [FromRoute] string id,
    [FromHeader(Name = "X-Tenant")] string tenant,
    [FromBody] CreateItemRequest body) =>
{
    return TypedResults.Created($"/api/items/{id}", new { id, tenant, body.Name });
});

app.Run();

public record CreateItemRequest([property: Required, StringLength(50)] string Name);

public sealed class SimpleValidationFilter : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(
        EndpointFilterInvocationContext context,
        EndpointFilterDelegate next)
    {
        var id = context.GetArgument<string>(0);
        if (string.IsNullOrWhiteSpace(id))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["id"] = ["Id is required"] });

        return await next(context);
    }
}
```

**Ключевые тезисы:**
* `RoutingMiddleware` выбирает эндпоинт и записывает его в `HttpContext`, а `EndpointMiddleware` выполняет его после всех промежуточных middleware.
* `[ApiController]` в MVC включает автовалидацию `ModelState` с возвратом `400 ValidationProblemDetails`, вывод `[FromBody]` и конвертацию ошибок в `ProblemDetails`.
* В Minimal API автовалидации `ModelState` нет — используйте `IEndpointFilter` (в том числе на `MapGroup`) или связку `FluentValidation` + `IExceptionHandler`.
* Не применяйте ограничения маршрута (`{id:int}`) для валидации ввода, иначе клиент получит `404` вместо `400`.

---

## 5. Конфигурация и паттерн Options

Система конфигурации ASP.NET Core в `.NET 6+` объединена в класс `ConfigurationManager`, который одновременно реализует `IConfigurationBuilder` (сборка источников) и `IConfigurationRoot` (чтение значений). Значения из всех провайдеров сливаются в единую плоскую словарь-структуру с двоеточием в качестве разделителя (`"MapSettings:DefaultZoomLevel"`), причём ключи **регистронезависимы**.

Провайдеры применяются строго в порядке добавления: **каждый последующий провайдер перезаписывает ключи предыдущих**. Стандартная иерархия `WebApplication.CreateBuilder(args)` загружает источники от низшего приоритета к высшему:
1. `appsettings.json` (базовые настройки, по умолчанию `reloadOnChange: true`).
2. `appsettings.{Environment}.json` (переопределения для конкретной среды по `ASPNETCORE_ENVIRONMENT` / `DOTNET_ENVIRONMENT`).
3. `User Secrets` (подключается только в `Development` для безопасного хранения локальных секретов).
4. **Переменные окружения** (`Environment Variables` — основной способ передачи секретов и строк подключения в Docker/Kubernetes).
5. **Аргументы командной строки** (`Command-line arguments`).

Для работы с настройками в коде вместо сырого `IConfiguration` используется **Options Pattern** — привязка секций к строго типиизированным POCO-классам (неабстрактным, с публичным конструктором без параметров) через `builder.Services.Configure<TOptions>(...)`. Интерфейсы доступа отличаются жизненным циклом и поведением при обновлении файлов (`reloadOnChange: true`):
* **`IOptions<T>`:** регистрируется как **Singleton**. Считывает и биндит конфигурацию ровно один раз при первом обращении и **никогда не обновляется** при изменении `appsettings.json` на лету. Если забыть вызвать `Configure<T>()`, ошибки не будет — свойства просто останутся со значениями по умолчанию.
* **`IOptionsSnapshot<T>`:** регистрируется как **Scoped**. Перечитывает и перебиндивает секцию при каждом HTTP-запросе, если файл изменился. За это приходится платить производительностью (ребиндинг на каждый запрос), а главное — его **нельзя инжектить в Singleton**, иначе возникнет `Captive Dependency`.
* **`IOptionsMonitor<T>`:** регистрируется как **Singleton**, но при этом умеет отслеживать изменения конфигурации в реальном времени (свойство `CurrentValue` и подписка `OnChange`), поэтому безопасно используется в синглтонах (например, для динамической перезагрузки политик в Polly v8).

В **.NET 8** для уменьшения накладных расходов рефлексии на старте добавлен **Source Generator** для валидации и биндинга опций: достаточно пометить частичный класс-валидатор атрибутом `[OptionsValidator]` с реализацией `IValidateOptions<TOptions>` и использовать новые облачные атрибуты (`[Length]`, `[AllowedValues]`, `[DeniedValues]`, `[Base64String]`, расширенный `[Range]`). *(Примечание по источникам: стандартные методы `.ValidateDataAnnotations()` и `.ValidateOnStart()` в загруженных текстах не упоминаются, тогда как source-generated `[OptionsValidator]` и `ValidateOptionsResultBuilder` в .NET 8 описаны подробно.)*

```csharp
using System.ComponentModel.DataAnnotations;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<DatabaseOptions>(
    builder.Configuration.GetSection("Database"));
builder.Services.AddSingleton<IValidateOptions<DatabaseOptions>, DatabaseOptionsValidator>();

var app = builder.Build();

// IOptions<T> — Singleton (не меняется); IOptionsSnapshot<T> — Scoped (обновляется на запрос);
// IOptionsMonitor<T> — Singleton с горячим обновлением CurrentValue
app.MapGet("/db-timeout", (IOptionsMonitor<DatabaseOptions> monitor) =>
    Results.Ok(new { monitor.CurrentValue.CommandTimeoutSeconds }));

app.Run();

public sealed class DatabaseOptions
{
    [Required, MinLength(10)]
    public string ConnectionString { get; set; } = string.Empty;

    [Range(1, 300)]
    public int CommandTimeoutSeconds { get; set; } = 30;
}

[OptionsValidator]
public partial class DatabaseOptionsValidator : IValidateOptions<DatabaseOptions> { }
```

**Ключевые тезисы:**
* Конфигурация работает по принципу наслоения: последний провайдер (`Environment Variables`, `CLI`) перезаписывает предыдущие (`appsettings.json`), ключи нечувствительны к регистру.
* `IOptions<T>` — Singleton без перезагрузки; `IOptionsSnapshot<T>` — Scoped с перебиндингом на каждый запрос; `IOptionsMonitor<T>` — Singleton с поддержкой живых обновлений.
* В `.NET 8` валидация опций ускорена через source-generated `[OptionsValidator]` и `ValidateOptionsResultBuilder`.

---

## 6. Аутентификация, авторизация и безопасность

**Аутентификация (Authentication)** отвечает на вопрос «Кто ты?» — проверяет подлинность учётных данных и формирует `ClaimsPrincipal` в `HttpContext.User` (набор утверждений `Claims`, таких как `sub`, `email`, роли). **Авторизация (Authorization)** выполняется строго *после* аутентификации и отвечает на вопрос «Что тебе разрешено?» — проверяет, имеет ли идентифицированный пользователь доступ к конкретному ресурсу или действию.

В API-сервисах стандартом является **JWT (JSON Web Token)**, передаваемый в заголовке `Authorization: Bearer <token>`. Токен представляет собой строку из трёх частей, разделённых точками и закодированных в Base64: `Header.Payload.Signature`. В `Header` указан алгоритм подписи, в `Payload` лежат открытые `Claims` (userId, email, время истечения `exp`), а `Signature` — это криптографическая подпись (например, HMAC-подпись `Header + Payload` с использованием секретного ключа сервера). **Критичное правило:** `Payload` JWT **не шифруется**, а лишь кодируется в Base64 — его может прочитать любой, поэтому туда категорически нельзя класть пароли и секретные данные.

Поскольку JWT самодостаточен (stateless), возникает классическая **проблема отзыва скомпрометированного токена**: если у пользователя украли токен или диспетчер заблокировал сотрудника, токен остаётся криптографически валидным вплоть до истечения своего TTL (например, 15–60 минут). Решается это двумя способами:
1. Хранение отозванных токенов (чёрного списка) или `Security Stamp` пользователя в **Redis** с TTL, равным оставшемуся времени жизни токена (чтобы кэш очищался сам без раздувания таблицы БД).
2. Использование короткоживущего **Access Token** в паре с долгоживущим **Refresh Token**, хранящимся в отдельной таблице БД с поддержкой ротации и отзыва (как указано в плане фазы безопасности).

В конвейере ASP.NET Core важно учитывать работу **CORS (Cross-Origin Resource Sharing)** — механизма браузерной безопасности, ограничивающего запросы с других доменов. Middleware `app.UseCors()` должен располагаться **после `UseRouting()` и до `UseAuthentication()` / `UseAuthorization()`**: браузер перед кросс-доменным запросом отправляет предварительный preflight-запрос `OPTIONS` без заголовка `Authorization`, и если авторизация сработает раньше CORS, она ошибочно заблокирует preflight со статусом `401`.

*(Примечание по источникам: детали разницы асимметричной подписи RS256 и симметричной HS256, конкретные флаги `TokenValidationParameters`, а также кодовые реализации политик авторизации через `IAuthorizationRequirement` / `IAuthorizationHandler` в загруженных отрывках детально не приведены — они фигурируют лишь в оглавлении глав 24–25 книги и описании декораторов авторизации.)*

```csharp
// Конфигурация порядка CORS, аутентификации и политик авторизации на Minimal API
var builder = WebApplication.CreateBuilder(args);

builder.Services.AddCors(opts => opts.AddPolicy("Frontend", p =>
    p.WithOrigins("https://app.example.com").AllowAnyHeader().AllowAnyMethod()));

builder.Services.AddAuthentication().AddJwtBearer();
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("WarehouseManager", policy => policy.RequireRole("Manager"));

var app = builder.Build();

app.UseRouting();
app.UseCors("Frontend");       // Строго после UseRouting и до Auth!
app.UseAuthentication();
app.UseAuthorization();

app.MapPost("/warehouse/lock", () => Results.Ok())
   .RequireAuthorization("WarehouseManager");

app.Run();
```

**Ключевые тезисы:**
* Аутентификация устанавливает личность (`HttpContext.User`), авторизация проверяет права (`Roles`, `Claims`, `Policies`).
* JWT (`Header.Payload.Signature`) гарантирует целостность подписью, но не шифрует `Payload` — секреты в клеймах хранить нельзя.
* Для отзыва валидных до срока JWT применяют короткий TTL + Refresh Token rotation или чёрный список / Security Stamp в Redis с авто-истечением.
* `UseCors()` ставится после `UseRouting()` и до `UseAuthentication()`, чтобы браузерные `OPTIONS` preflight не получали `401`.

---

## 7. Глобальная обработка ошибок и контракты API

До .NET 8 глобальную обработку непредвиденных сбоев строили через кастомный Middleware с блоком `try { await _next(context); } catch (Exception ex) { ... }`. Такой подход часто приводил к разрастанию огромного `switch` по типам исключений и ручной сериализации нестандартных JSON-ответов. В **.NET 8** стандартом стал интерфейс **`IExceptionHandler`**, который интегрируется в штатный `ExceptionHandlerMiddleware` (`app.UseExceptionHandler()`).

Каждый обработчик реализует единственный метод `ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken cancellationToken)`. Реализации регистрируются в DI через `AddExceptionHandler<T>()` (**важно:** с временем жизни **Singleton**, поэтому нельзя инжектить туда `Scoped`-сервисы напрямую!) и вызываются в порядке регистрации (Chain of Responsibility). Если обработчик распознал ошибку и записал ответ, он возвращает `true` (прерывая цепочку); если ошибка не его профиля — возвращает `false`, передавая управление следующему обработчику. В `.NET 9` дополнительно появился `StatusCodeSelector` на `ExceptionHandlerOptions` для лаконичного маппинга исключений в статус-коды.

Для единого машиночитаемого контракта ошибок в ASP.NET Core используется стандарт **Problem Details** (**RFC 9457**, пришедший на смену **RFC 7807**) с типом содержимого `application/problem+json` и полями `type`, `title`, `status`, `detail`, `instance` и словарём `extensions`. Вызов `builder.Services.AddProblemDetails()` регистрирует `IProblemDetailsService`, позволяя преобразовывать исключения (через `UseExceptionHandler()`) и пустые ответы с ошибками вроде 404 (через `UseStatusCodePages()`) в унифицированный JSON. Через `options.CustomizeProblemDetails` удобно глобально добавлять во все ошибки `instance`, `requestId` (`HttpContext.TraceIdentifier`) и `traceId` текущей `Activity`.

В Minimal API для возврата контрактов предпочтительнее использовать **`TypedResults`** (появился в .NET 7) вместо нетипизированного `Results`. Оба класса возвращают `IResult`, но `TypedResults` возвращает конкретный generic-тип (`Ok<T>`, `Created<T>`, `NotFound`), что упрощает unit-тестирование (можно проверять результат без приведения типов) и автоматически обогащает OpenAPI/Swagger-схему.

Для мониторинга работоспособности сервиса оркестраторами (Docker, Kubernetes) применяются **Health Checks** (`builder.Services.AddHealthChecks()` и `app.MapHealthChecks("/healthz")`). На проде их разделяют на **Liveness** (жив ли сам процесс приложения, не завис ли) и **Readiness** (готов ли сервис принимать трафик — доступны ли PostgreSQL, Redis и брокер).

```csharp
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddProblemDetails(opts =>
{
    opts.CustomizeProblemDetails = ctx =>
    {
        ctx.ProblemDetails.Instance = $"{ctx.HttpContext.Request.Method} {ctx.HttpContext.Request.Path}";
        ctx.ProblemDetails.Extensions.TryAdd("requestId", ctx.HttpContext.TraceIdentifier);
    };
});

builder.Services.AddExceptionHandler<DomainExceptionHandler>();
builder.Services.AddHealthChecks();

var app = builder.Build();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.MapHealthChecks("/healthz");

app.MapGet("/items/{id:int}", (int id) =>
    id > 0 ? TypedResults.Ok(new { Id = id }) : Results.NotFound());

app.Run();

public sealed class DomainExceptionHandler(IProblemDetailsService problemDetailsService) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext httpContext, Exception exception, CancellationToken ct)
    {
        if (exception is not ArgumentException) return false;

        httpContext.Response.StatusCode = StatusCodes.Status400BadRequest;
        return await problemDetailsService.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = httpContext,
            Exception = exception,
            ProblemDetails = new ProblemDetails { Status = 400, Title = "Bad Request", Detail = exception.Message }
        });
    }
}
```

**Ключевые тезисы:**
* `IExceptionHandler` (.NET 8+) позволяет строить цепочку узкоспециализированных обработчиков (`true` — обработано, `false` — передать дальше); они регистрируются как Singleton.
* `AddProblemDetails()` + `UseExceptionHandler()` + `UseStatusCodePages()` гарантируют формат `application/problem+json` (RFC 9457) для всех сбоев и пустых 4xx/5xx ответов.
* `TypedResults` предпочтительнее `Results` за счёт строгой типизации для тестов и автогенерации OpenAPI.
* Health Checks разделяют проверку живости процесса (`Liveness`) и готовности его зависимостей к трафику (`Readiness`).

---

## 8. IHttpClientFactory и фоновые службы

Для исходящих HTTP-вызовов в ASP.NET Core используется **`IHttpClientFactory`** и регистрация типизированных клиентов (`builder.Services.AddHttpClient<MyClient>(...)`) или именованных клиентов (`AddHttpClient("catalog")`). В современном .NET 8+ поверх `IHttpClientBuilder` прямо одной строкой подключается `Microsoft.Extensions.Http.Resilience` через `.AddStandardResilienceHandler()`, который автоматически выстраивает конвейер из 5 стратегий Polly v8: Rate Limiter → Total Timeout (30 с) → Retry (3 попытки, Exponential Backoff + Jitter) → Circuit Breaker → Attempt Timeout (10 с). Это также избавляет от необходимости писать кастомные `DelegatingHandler` для ретраев и таймаутов.

*(Примечание по источникам: детальный разбор проблем `new HttpClient()` — исчерпания сокетов / состояния `TIME_WAIT` — и проблемы кэширования DNS при одном `static HttpClient`, а также механизм пулирования `HttpMessageHandler` в `IHttpClientFactory` и настройка `PooledConnectionLifetime` в загруженных отрывках представлены лишь пунктами оглавления книги, без текстового разбора.)*

Для длительных фоновых задач (например, воркеров чтения очередей или прогрева кэша) используются **`IHostedService`** и абстрактный класс **`BackgroundService`**. Все hosted-сервисы регистрируются в DI как **Singleton** через `AddHostedService<T>()`. В **.NET 8** дополнительно появился интерфейс `IHostedLifecycleService` с более точными хуками запуска и остановки: `StartingAsync`, `StartedAsync`, `StoppingAsync`, `StoppedAsync`.

Так как `BackgroundService` является синглтоном, для безопасной работы со `Scoped`-сервисами (например, `DbContext` или `PhotoService`) внутри метода `ExecuteAsync(CancellationToken stoppingToken)` необходимо на каждой итерации цикла создавать явный скоуп через `IServiceScopeFactory`. Для корректного **Graceful Shutdown** воркер обязан пробрасывать `stoppingToken` во все асинхронные операции (HTTP-вызовы, запросы к БД и `Task.Delay(..., stoppingToken)`), аккуратно перехватывая `OperationCanceledException` для выхода из цикла при остановке хоста.

*(Примечание по источникам: специфические правила поведения хоста при необработанном исключении внутри `ExecuteAsync` и настройка `BackgroundServiceExceptionBehavior` в загруженных источниках не описаны.)*

```csharp
public sealed class OrderSyncWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<OrderSyncWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var processor = scope.ServiceProvider.GetRequiredService<IScopedOrderProcessor>();
                await processor.ProcessBatchAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break; // Штатный Graceful Shutdown
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Ошибка в фоновом воркере");
            }

            await Task.Delay(TimeSpan.FromSeconds(10), stoppingToken);
        }
    }
}
```

**Ключевые тезисы:**
* `AddHttpClient<T>()` + `.AddStandardResilienceHandler()` (.NET 8+) дают готовый пулированный клиент со стандартным конвейером Polly v8.
* `IHostedService` / `BackgroundService` регистрируются как Singleton; для работы со `Scoped`-зависимостями внутри `ExecuteAsync` обязателен `IServiceScopeFactory`.
* Корректный Graceful Shutdown требует проброса `stoppingToken` во все `await`-вызовы, включая `Task.Delay`.

---

## 9. Защита периметра и производительность в ASP.NET Core

Для защиты исходящих вызовов от перегрузки зависимостей в .NET 8 / Polly v8 используется проактивная стратегия Rate Limiter (`AddConcurrencyLimiter`, ограничивающий число одновременных запросов, например, 1000 разрешений в `AddStandardResilienceHandler`). *(Примечание по источникам: встроенный входящий Rate Limiting Middleware ASP.NET Core .NET 7+ и его 4 алгоритма — Fixed Window, Sliding Window, Token Bucket, Concurrency — в загруженных текстах подробно не разобраны, встречаясь лишь как упоминание защиты эндпоинтов `login`/`register` в плане обучения.)*

*(Примечание по источникам: сравнение **Output Caching** и **Response Caching** в загруженных источниках представлено только в виде ссылок в дорожной карте `AspNetCore-Developer-Roadmap` и атрибута `[ResponseCache]` без разбора внутренней механики; для серверного кэширования в материалах подробно разобраны `IMemoryCache`, `IDistributedCache` (Redis) и `HybridCache` из .NET 9+.)*

Для высокой пропускной способности при работе с большими телами запросов и ответов ASP.NET Core избегает полной буферизации в памяти:
* При чтении входящих больших потоков в Minimal API следует инжектировать `Stream` (`HttpRequest.Body`) или `PipeReader` (`HttpContext.BodyReader`), обрабатывая данные чанками по мере поступления байтов из Kestrel.
* При отдаче больших файлов вместо загрузки `byte[]` в кучу (что бьёт по LOH) применяют потоковый `Results.File(...)` с `enableRangeProcessing: true`, благодаря чему ASP.NET Core сам обрабатывает HTTP-заголовок `Range` и отдаёт только запрошенные диапазоны байтов.
* При чтении потоковых JSON-массивов по HTTP в `.NET 8` используется `HttpClient.GetFromJsonAsAsyncEnumerable<T>()` и `IAsyncEnumerable<T>`, позволяя обрабатывать элементы по мере их поступления по сети без материализации всего списка в памяти.

```csharp
// Потоковая отдача файла с поддержкой HTTP Range-запросов (без полной загрузки в RAM)
app.MapGet("/exports/{fileName}", (string fileName) =>
{
    var safePath = Path.Combine("/var/app/exports", Path.GetFileName(fileName));
    if (!File.Exists(safePath)) return Results.NotFound();

    return Results.File(
        path: safePath,
        contentType: "application/octet-stream",
        fileDownloadName: Path.GetFileName(fileName),
        enableRangeProcessing: true);
});
```

**Ключевые тезисы:**
* Избегайте полной буферизации больших payload в `byte[]` / `MemoryStream` — используйте `Stream`, `PipeReader`, `IAsyncEnumerable<T>` и `Results.File(..., enableRangeProcessing: true)`.
* Для входящего Rate Limiting (.NET 7+) и детального сравнения Output Caching vs Response Caching стоит дополнительно проработать официальную документацию, так как в текущем наборе источников их внутреннее устройство не раскрыто.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Зачем в `Program.cs` вызывать `app.UseCors()` строго между `UseRouting()` и `UseAuthentication()`, а не в самом начале конвейера?*
   * **Слабый ответ джуна:** «Такое требование в документации Microsoft, иначе CORS вообще не подключится».
   * **Сильный ответ мидла:** «`UseRouting()` должен отработать раньше, чтобы определить целевой эндпоинт и его CORS-метаданные. А `UseAuthentication()` должен идти *после* `UseCors()`, иначе браузерные preflight-запросы `OPTIONS`, которые всегда приходят без токена авторизации, получат отбой `401 Unauthorized` ещё до выдачи CORS-заголовков».

2. **Вопрос:** *У нас на старте в `Development` приложение падает с `Cannot consume scoped service 'AppDbContext' from singleton`, а если задеплоить в `Production` — запускается без ошибок. Почему так и к чему это приведёт?*
   * **Слабый ответ джуна:** «На проде всё работает нормально, наверное, в Development просто более строгий компилятор».
   * **Сильный ответ мидла:** «Это Captive Dependency. Проверки `ValidateScopes` и `ValidateOnBuild` по умолчанию включены только в `Development` ради производительности. На проде контейнер молча пропустит баг, `DbContext` станет квази-синглтоном, начнёт накапливать сущности в Change Tracker и вскоре упадёт на параллельных запросах с ошибкой конкурентного доступа. Чтобы ловить это раньше, нужно явно включать `ValidateScopes = true` и `ValidateOnBuild = true` через `UseDefaultServiceProvider`».

3. **Вопрос:** *Чем `IMiddleware` отличается от обычного convention-based Middleware при работе со `Scoped`-зависимостями?*
   * **Слабый ответ джуна:** «Ничем, просто с интерфейсом `IMiddleware` писать удобнее, и там тоже можно передать `DbContext` в `InvokeAsync`».
   * **Сильный ответ мидла:** «Convention-based middleware инстанцируется один раз при старте как Singleton, поэтому `Scoped`-сервисы можно передавать только в параметры метода `InvokeAsync`. `IMiddleware` же создаётся фабрикой на каждый запрос (обязательно регистрируется в DI как Scoped), имеет жёсткую сигнатуру `InvokeAsync(HttpContext, RequestDelegate)` и принимает `Scoped`-зависимости прямо в конструктор».

4. **Вопрос:** *Я разрешил `Transient`-сервис с `IDisposable` напрямую из `app.Services` при старте приложения (или через корневой `IServiceProvider`). Когда вызовется `Dispose()`?*
   * **Слабый ответ джуна:** «Сразу после завершения метода, где я его запросил, или при ближайшем сборщике мусора».
   * **Сильный ответ мидла:** «Только при полной остановке приложения! Контейнер сохраняет ссылки на все созданные им `IDisposable` `Transient`-сервисы до закрытия того скоупа, из которого они были запрошены. Разрешение из корневого `IServiceProvider` превращает их в утечку памяти. Нужно создавать явный `IServiceScope` через `CreateAsyncScope()` или использовать фабрику с `ActivatorUtilities.CreateInstance`».

5. **Вопрос:** *Почему в Minimal API мы повесили `[Required]` на свойство DTO, отправили пустой JSON `{}` — и запрос спокойно прошёл внутрь хэндлера без ошибки `400`?*
   * **Слабый ответ джуна:** «Наверное, забыли добавить `app.UseValidation()` в `Program.cs`».
   * **Сильный ответ мидла:** «В отличие от MVC с `[ApiController]`, в Minimal API нет встроенной автовалидации `ModelState` — разработчики фреймворка убрали её ради производительности и свободы выбора библиотеки. Нужно подключить валидацию через `EndpointFilter` — например, `.WithParameterValidation()` из `MinimalApis.Extensions` или вызывать `FluentValidation` в фильтре / MediatR `IPipelineBehavior`».

6. **Вопрос:** *В чём разница между `IOptions<T>`, `IOptionsSnapshot<T>` и `IOptionsMonitor<T>`, и какой из них нельзя инжектить в `BackgroundService`?*
   * **Слабый ответ джуна:** «Все три просто читают `appsettings.json`, можно инжектить любой».
   * **Сильный ответ мидла:** «`IOptions<T>` — Singleton, читается один раз и не обновляется. `IOptionsSnapshot<T>` — Scoped, перебиндивает секцию на каждый запрос при изменении файла, поэтому его **нельзя** инжектить в `BackgroundService` (он Singleton — будет Captive Dependency). Для живых обновлений внутри синглтонов используют `IOptionsMonitor<T>`».

7. **Вопрос:** *Почему в `IExceptionHandler` (.NET 8+) нельзя инжектить `AppDbContext` через конструктор, и что вернётся клиенту, если два обработчика оба вернут `false`?*
   * **Слабый ответ джуна:** «В `IExceptionHandler` можно инжектить любые сервисы, а при `false` клиент получит 200 OK».
   * **Сильный ответ мидла:** «Все `IExceptionHandler` регистрируются в DI как **Singleton**, поэтому прямая инъекция `DbContext` вызовет Captive Dependency (для БД нужен `IServiceScopeFactory`). Если все зарегистрированные обработчики вернут `false`, `ExceptionHandlerMiddleware` пробросит ошибку дальше или сгенерирует стандартный fallback-ответ `500` через `IProblemDetailsService`».

8. **Вопрос:** *Что произойдёт в `AddSingleton<MyService>(); AddSingleton<IMyService, MyService>();`? Будет ли это один и тот же объект?*
   * **Слабый ответ джуна:** «Да, это же Singleton, контейнер всегда вернёт один экземпляр».
   * **Сильный ответ мидла:** «Нет, это так называемый „рваный“ жизненный цикл: каждый вызов `AddSingleton` создаёт собственный кэш экземпляра, поэтому при запросе `MyService` и `IMyService` будут созданы два разных объекта. Чтобы разделять один экземпляр, нужно регистрировать второй вариант через делегат: `AddSingleton<IMyService>(sp => sp.GetRequiredService<MyService>())`».

9. **Вопрос:** *В Minimal API у нас маршрут `/users/{id:int}`. Клиент прислал `GET /users/abc`. Какой код ответа он получит и почему это проблема для API?*
   * **Слабый ответ джуна:** «Получит `400 Bad Request`, потому что `abc` не парсится в `int`».
   * **Сильный ответ мидла:** «Получит `404 Not Found`! Ограничения маршрута (`:int`) участвуют на этапе сопоставления роута в `RoutingMiddleware`: путь `/users/abc` просто не подходит под шаблон, и эндпоинт не выбирается. Для валидации формата параметров лучше принимать `(int id)` без `:int` в шаблоне — тогда Model Binding вернёт корректный `400 Bad Request`».

---

## Практические лабораторные работы

### Лаба 1: Поимка Captive Dependency и рваного Singleton
1. Создай Minimal API и зарегистрируй `MyDbContext` как `AddScoped`, а `OrderCache` (принимающий `MyDbContext` в конструктор) — как `AddSingleton`.
2. Запусти проект в `Development` и убедись, что DI выбрасывает `InvalidOperationException` с описанием захваченной зависимости.
3. Переключи среду на `Production` (`ASPNETCORE_ENVIRONMENT=Production`) без `UseDefaultServiceProvider` и проверь, что приложение запускается. Затем добавь `builder.Host.UseDefaultServiceProvider(o => { o.ValidateScopes = true; o.ValidateOnBuild = true; })`.
4. **Критерий проверки:** При включённых `ValidateScopes` и `ValidateOnBuild` приложение в любой среде немедленно падает на `builder.Build()` ещё до приёма первого HTTP-запроса; после исправления `OrderCache` на использование `IServiceScopeFactory` приложение успешно стартует.

### Лаба 2: Цепочка `IExceptionHandler` + `ProblemDetails` (RFC 9457)
1. Подключи `builder.Services.AddProblemDetails(...)` с `CustomizeProblemDetails` (добавь `requestId` и `instance`).
2. Создай два обработчика `IExceptionHandler`: `NotFoundExceptionHandler` (возвращает `404` и `true` только для `KeyNotFoundException`, иначе `false`) и `FallbackExceptionHandler` (возвращает `500` и `true`). Зарегистрируй их строго в этом порядке.
3. Добавь `app.UseExceptionHandler()` и `app.UseStatusCodePages()`, а также два тестовых эндпоинта: один бросает `KeyNotFoundException`, второй — `InvalidOperationException`, а третий не существует (`/missing`).
4. **Критерий проверки:** Все три сценария возвращают заголовок `Content-Type: application/problem+json` с корректным `status` (`404`, `500`, `404`) и расширенным полем `requestId`.

### Лаба 3: Порядок CORS и `IMiddleware` vs `InvokeAsync`
1. Настрой CORS-политику и два эндпоинта с `.RequireAuthorization()`.
2. Поставь `app.UseCors()` **после** `app.UseAuthorization()` и отправь браузерный или `curl -X OPTIONS` preflight-запрос с заголовком `Origin: https://frontend.local` без JWT-токена.
3. Перемести `app.UseCors()` строго между `app.UseRouting()` и `app.UseAuthentication()`.
4. Дополнительно создай `Scoped`-сервис `RequestTraceContext` и пробрось его в конвенциональный middleware через `InvokeAsync`, а в фабричный `IMiddleware` — через конструктор.
5. **Критерий проверки:** При неправильном порядке preflight `OPTIONS` отклоняется с ошибкой авторизации; при правильном — возвращает `204/200` с заголовками `Access-Control-Allow-Origin`, а оба middleware получают уникальный на каждый запрос `RequestTraceContext`.

### Лаба 4: `IOptions` vs `IOptionsSnapshot` vs `IOptionsMonitor`
1. Добавь в `appsettings.json` секцию `"FeatureFlags": { "EnableDiscount": false }` и привяжи её к `FeatureFlagsOptions`.
2. Создай три эндпоинта: `/opt` (инжектит `IOptions<FeatureFlagsOptions>`), `/snap` (`IOptionsSnapshot<FeatureFlagsOptions>`) и `/mon` (`IOptionsMonitor<FeatureFlagsOptions>`).
3. Не останавливая сервер, измени в файле `appsettings.json` значение `EnableDiscount` на `true` и снова дёрни все три эндпоинта.
4. **Критерий проверки:** `/opt` продолжает отдавать `false`, в то время как `/snap` и `/mon` сразу отдают обновлённое значение `true`.

---

---

# Блок 3 (Senior-углубление): ASP.NET Core в продакшене — хостинг, защита периметра и контракты API

Middle-уровень отвечает на вопрос «как это настроить», Senior — на вопрос «что сломается под нагрузкой, за прокси, в нескольких репликах и при атаке». В этом углублении разбираем внутреннюю механику Kestrel и обратных прокси, защиту периметра (rate limiting, кэширование, сжатие), глубокую авторизацию и multi-tenant, продвинутые DI/Options, health checks и контракты API, устойчивые к повторам и эволюции. Акцент — на компромиссах и типовых продакшен-инцидентах, о которых спрашивают на собеседованиях уровня Senior.

---

## 10. Kestrel и хостинг глубже: HTTP/2, HTTP/3, лимиты, YARP и Forwarded Headers

Kestrel поддерживает три версии протокола, и у каждой своя модель соединения. **HTTP/1.1** обрабатывает запросы на соединении строго последовательно (pipelining браузерами фактически не используется), поэтому клиенты открывают несколько TCP-соединений. **HTTP/2** мультиплексирует множество потоков (streams) в одном TCP-соединении с бинарным фреймингом и сжатием заголовков HPACK, но страдает от head-of-line blocking на уровне TCP: потеря одного пакета тормозит все потоки. **HTTP/3** работает поверх QUIC (UDP), убирает TCP-HOL-blocking и ускоряет установку соединения, сжимая заголовки через QPACK. В Kestrel HTTP/3 реализован поверх библиотеки **MsQuic**: на Windows нужна поддерживаемая версия ОС (Windows 11 / Windows Server 2022+), на Linux — установленный пакет `libmsquic`. По умолчанию эндпоинт слушает `Http1AndHttp2`; HTTP/3 включается явно через `HttpProtocols.Http1AndHttp2AndHttp3`, а клиент узнаёт о нём из заголовка `Alt-Svc` в ответе по HTTP/1.1 или HTTP/2.

Важная тонкость согласования версий: выбор между HTTP/1.1 и HTTP/2 на TLS-соединении происходит через **ALPN** во время TLS-рукопожатия. Без TLS ALPN недоступен, поэтому эндпоинт с `Http1AndHttp2` без HTTPS фактически работает только как HTTP/1.1. Нешифрованный HTTP/2 (h2c, prior knowledge) возможен лишь при явной настройке эндпоинта на `HttpProtocols.Http2` — типичный сценарий для gRPC внутри кластера, когда TLS терминируется на sidecar или ingress. Именно поэтому «gRPC не работает за прокси» чаще всего означает, что прокси отдаёт в Kestrel HTTP/1.1.

**Лимиты Kestrel** (`KestrelServerOptions.Limits`) — первая линия защиты от исчерпания ресурсов (OWASP API4: Unrestricted Resource Consumption). Ключевые параметры: `MaxRequestBodySize` (по умолчанию около 30 МБ; на конкретном эндпоинте переопределяется атрибутом `[RequestSizeLimit]` / `[DisableRequestSizeLimit]` или через `IHttpMaxRequestBodySizeFeature`), `MaxRequestHeadersTotalSize` (32 КБ), `MaxConcurrentConnections` и `MaxConcurrentUpgradedConnections` (WebSockets), `KeepAliveTimeout`, `RequestHeadersTimeout`, а также `MinRequestBodyDataRate` / `MinResponseDataRate` — защита от Slowloris-подобных атак, когда клиент шлёт тело по байту в секунду и удерживает соединение. Для HTTP/2 есть отдельная секция `Limits.Http2` (`MaxStreamsPerConnection`, размеры окон flow control); атака HTTP/2 Rapid Reset (CVE-2023-44487) закрывалась патчами рантайма, поэтому обновление патч-версии .NET — часть безопасности.

**YARP** (`Yarp.ReverseProxy`) — библиотека Microsoft для построения обратного прокси на самом ASP.NET Core: маршруты (`Routes`) ведут на кластеры (`Clusters`) из адресатов (`Destinations`), есть балансировка, активные и пассивные health checks адресатов и трансформации, а конфигурация берётся из `IConfiguration` (`AddReverseProxy().LoadFromConfig(...)` + `app.MapReverseProxy()`). Преимущество перед NGINX — прокси становится обычным .NET-приложением с той же аутентификацией, rate limiting и OpenTelemetry (типичный сценарий — BFF или API Gateway).

**Forwarded Headers** — самая частая ошибка развёртывания за прокси. Kestrel видит TCP-подключение от прокси, поэтому `HttpContext.Connection.RemoteIpAddress` содержит IP прокси, а `Request.Scheme` — `http` (TLS снят на прокси). Отсюда — бесконечные редиректы `UseHttpsRedirection`, неверные `redirect_uri` в OIDC, бесполезный rate limiting по IP (все клиенты в одной партиции) и неверные IP в аудит-логах. `ForwardedHeadersMiddleware` переписывает эти значения из `X-Forwarded-For` / `X-Forwarded-Proto` / `X-Forwarded-Host`, но **только если запрос пришёл от доверенного прокси** (`KnownProxies` / известные сети; по умолчанию доверен только loopback). Очищать списки доверенных прокси «чтобы заработало» опасно: любой клиент сможет подделать свой IP заголовком `X-Forwarded-For`. Middleware должен стоять **первым** в конвейере — до HSTS, аутентификации, rate limiting и логирования запросов.

```csharp
using System.Net;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Server.Kestrel.Core;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(kestrel =>
{
    kestrel.AddServerHeader = false; // не раскрываем "Server: Kestrel"
    kestrel.Limits.MaxRequestBodySize = 10 * 1024 * 1024;              // 10 МБ глобально
    kestrel.Limits.MaxConcurrentConnections = 10_000;
    kestrel.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(15);
    kestrel.Limits.MinRequestBodyDataRate =
        new MinDataRate(bytesPerSecond: 240, gracePeriod: TimeSpan.FromSeconds(5));
    kestrel.Limits.Http2.MaxStreamsPerConnection = 100;

    kestrel.ListenAnyIP(5001, listen =>
    {
        listen.Protocols = HttpProtocols.Http1AndHttp2AndHttp3; // HTTP/3 требует TLS и MsQuic
        listen.UseHttps();
    });
});

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownProxies.Add(IPAddress.Parse("10.0.0.10")); // доверяем только своему ingress/YARP
    options.ForwardLimit = 1;                                // сколько прокси-хопов разбирать
});

var app = builder.Build();

app.UseForwardedHeaders(); // строго первым: до HSTS, Auth, RateLimiter и логирования

app.MapPost("/import", (HttpContext ctx) =>
        Results.Ok(new { ClientIp = ctx.Connection.RemoteIpAddress?.ToString(), ctx.Request.Scheme }))
   .WithMetadata(new RequestSizeLimitAttribute(100 * 1024 * 1024)); // 100 МБ только для импорта

app.Run();
```

**Ключевые тезисы:**
* HTTP/2 мультиплексирует потоки в одном TCP-соединении и согласуется через ALPN (без TLS — только явный h2c); HTTP/3 работает поверх QUIC/MsQuic и включается явно.
* Лимиты Kestrel (`MaxRequestBodySize`, таймауты заголовков, `MinRequestBodyDataRate`, лимиты HTTP/2) — встроенная защита от исчерпания ресурсов и Slowloris.
* YARP превращает обратный прокси в .NET-приложение с маршрутами, кластерами, балансировкой и health checks адресатов, конфигурируемыми через `IConfiguration`.
* `UseForwardedHeaders()` ставится первым и доверяет только явно известным прокси; без него ломаются HTTPS-редиректы, OIDC и rate limiting по IP, а с «доверием всем» IP клиента подделывается.

---

## 11. Minimal APIs vs Controllers: route groups, endpoint filters, TypedResults и OpenAPI в .NET 9/10

Выбор между Minimal APIs и контроллерами на уровне Senior — это не вопрос вкуса, а вопрос модели исполнения. Контроллеры строятся поверх MVC: `ApplicationModel`, конвенции, `ModelState`, пятиэтапный конвейер фильтров, активация контроллера на каждый запрос и рефлексия при старте. Minimal APIs компилируют обработчик в `RequestDelegate` с минимальными накладными расходами, а в .NET 8+ **Request Delegate Generator** (source generator) умеет генерировать код биндинга на этапе компиляции — это обязательное условие для **Native AOT** (`WebApplication.CreateSlimBuilder`), где рефлексия и динамическая генерация кода недоступны. Контроллеры с Native AOT не поддерживаются, поэтому для serverless и плотной упаковки контейнеров выбор фактически предопределён.

Главный архитектурный риск Minimal APIs — «всё в `Program.cs`». Решение — **route groups** (`MapGroup`) и организация эндпоинтов по фичам (vertical slices): каждая фича экспонирует метод-расширение `MapOrdersEndpoints(this IEndpointRouteBuilder app)`, внутри которого создаётся группа с общим префиксом, тегами OpenAPI, политикой авторизации, rate limiting и фильтрами. Группы вкладываются друг в друга, а конвенции (метаданные, фильтры) наследуются: фильтры внешней группы выполняются раньше фильтров внутренней группы, а те — раньше фильтров самого эндпоинта; среди фильтров одного уровня первый зарегистрированный является самым внешним.

**Endpoint filters** бывают двух видов. `AddEndpointFilter<T>()` вызывается на каждый запрос и работает с аргументами через `EndpointFilterInvocationContext.GetArgument<T>(index)` — индексная адресация хрупка при рефакторинге сигнатуры. `AddEndpointFilterFactory((factoryContext, next) => ...)` выполняется **один раз при построении эндпоинта**: через `factoryContext.MethodInfo` можно проанализировать параметры обработчика, заранее вычислить индексы нужных аргументов и вернуть либо фильтр, либо исходный `next` без накладных расходов, если фильтр к этому эндпоинту неприменим. Именно так строятся эффективные универсальные фильтры валидации и идемпотентности.

**TypedResults и union-типы.** Возврат `IResult` скрывает от OpenAPI реальные коды ответа. Тип `Results<Ok<OrderDto>, NotFound, ValidationProblem>` (из `Microsoft.AspNetCore.Http.HttpResults`) фиксирует контракт прямо в сигнатуре: компилятор не даст вернуть незаявленный тип, генератор OpenAPI автоматически опишет все три ответа, а unit-тест проверит конкретный тип через pattern matching без поднятия `TestServer`. В .NET 10 Minimal APIs получили и встроенную валидацию: `builder.Services.AddValidation()` подключает source-generated проверку атрибутов `DataAnnotations` для параметров и тел запросов с ответом `400` в формате `ValidationProblemDetails` — это закрывает исторический разрыв с `[ApiController]`.

**OpenAPI в .NET 9/10.** С .NET 9 шаблоны не включают Swashbuckle: встроенный `Microsoft.AspNetCore.OpenApi` генерирует документ через `AddOpenApi()` и `MapOpenApi()` (по умолчанию `/openapi/v1.json`), а кастомизация выполняется трансформерами (`AddDocumentTransformer`, `AddOperationTransformer`, `AddSchemaTransformer`). UI подключают отдельно (Scalar или Swagger UI), обычно только в Development. В .NET 10 по умолчанию генерируется OpenAPI 3.1 и поддерживается YAML; пакет `Microsoft.OpenApi` сменил мажорную версию, и самописные трансформеры может потребоваться адаптировать. Документ можно генерировать и при сборке (`Microsoft.Extensions.ApiDescription.Server`), чтобы хранить контракт в репозитории и ловить breaking changes в CI. Контроллеры остаются оправданными при большой MVC-кодовой базе, OData и тяжёлом использовании конвенций MVC; для новых сервисов выбор по умолчанию — Minimal APIs.

```csharp
using Microsoft.AspNetCore.Http.HttpResults;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddOpenApi();
builder.Services.AddAuthentication().AddJwtBearer();
builder.Services.AddAuthorization();

var app = builder.Build();

if (app.Environment.IsDevelopment())
    app.MapOpenApi(); // /openapi/v1.json

app.MapOrdersEndpoints();
app.Run();

public static class OrdersEndpoints
{
    public static IEndpointRouteBuilder MapOrdersEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/orders")
            .WithTags("Orders")
            .RequireAuthorization()
            .AddEndpointFilterFactory((factoryContext, next) =>
            {
                // Выполняется ОДИН раз при построении эндпоинта
                var hasCt = factoryContext.MethodInfo.GetParameters()
                    .Any(p => p.ParameterType == typeof(CancellationToken));
                if (!hasCt) return next; // фильтр не нужен — нулевая цена

                return async invocationContext =>
                {
                    var ct = invocationContext.HttpContext.RequestAborted;
                    if (ct.IsCancellationRequested)
                        return Results.StatusCode(StatusCodes.Status499ClientClosedRequest);
                    return await next(invocationContext);
                };
            });

        group.MapGet("/{id:guid}", GetById).WithName("GetOrderById");
        return app;
    }

    private static async Task<Results<Ok<OrderDto>, NotFound>> GetById(
        Guid id, IOrderReader reader, CancellationToken ct)
    {
        var order = await reader.FindAsync(id, ct);
        return order is null ? TypedResults.NotFound() : TypedResults.Ok(order);
    }
}

public sealed record OrderDto(Guid Id, decimal Total);
public interface IOrderReader { Task<OrderDto?> FindAsync(Guid id, CancellationToken ct); }
```

**Ключевые тезисы:**
* Minimal APIs с Request Delegate Generator совместимы с Native AOT, контроллеры — нет; структура достигается через `MapGroup` и методы-расширения по фичам.
* `AddEndpointFilterFactory` анализирует сигнатуру обработчика один раз при старте и может вообще не добавлять фильтр — это эффективнее индексного `GetArgument` на каждый запрос.
* `Results<T1, T2, ...>` фиксирует контракт ответов в сигнатуре: проверка компилятором, автоматический OpenAPI и простые unit-тесты.
* С .NET 9 OpenAPI встроен (`AddOpenApi`/`MapOpenApi` + трансформеры, UI отдельно), в .NET 10 — OpenAPI 3.1 по умолчанию и встроенная валидация `AddValidation()`.

---

## 12. Rate Limiting, Output Caching и Response Compression: алгоритмы и подводные камни

Встроенный middleware `Microsoft.AspNetCore.RateLimiting` (.NET 7+) построен на абстракциях `System.Threading.RateLimiting`: лимитер выдаёт `RateLimitLease`, а при исчерпании разрешений запрос либо ставится в очередь (`QueueLimit`), либо отклоняется. Четыре встроенных алгоритма имеют разную семантику. **Fixed Window** считает запросы в фиксированных интервалах — прост, но допускает всплеск до 2× лимита на стыке окон. **Sliding Window** делит окно на сегменты (`SegmentsPerWindow`) и сглаживает этот эффект ценой чуть большей памяти. **Token Bucket** пополняет «ведро» токенами с постоянной скоростью (`TokensPerPeriod` за `ReplenishmentPeriod`) и допускает контролируемые всплески до `TokenLimit` — лучший выбор для публичных API. **Concurrency** ограничивает не частоту, а число одновременно выполняющихся запросов — защищает дорогие эндпоинты (генерация отчётов) и пул соединений БД.

Подводные камни, которые регулярно всплывают в продакшене. Первый: **код отказа по умолчанию — `503 Service Unavailable`**, а не `429`; его нужно явно задать через `RejectionStatusCode`, а в `OnRejected` выставить заголовок `Retry-After` из метаданных лизинга (`MetadataName.RetryAfter`). Второй: лимитеры живут **в памяти процесса** — при 5 репликах эффективный лимит «100 запросов в минуту» превращается в 500, причём неравномерно из-за балансировки. Для точного глобального лимита нужен распределённый счётчик (Redis) или лимитирование на gateway; встроенный middleware остаётся локальной защитой экземпляра от перегрузки. Третий: **партиционирование** (`RateLimitPartition.Get*Limiter(key, ...)`) по IP без корректных Forwarded Headers сводит всех клиентов в одну партицию IP прокси, а партиционирование по значению из заголовка, которое контролирует клиент, позволяет обойти лимит ротацией значения. Ключ партиции должен строиться из аутентифицированной идентичности (`sub`, `client_id`, tenant), а для анонимных — из проверенного IP.

Порядок в конвейере: `UseRateLimiter()` должен стоять после `UseRouting()`, если используются политики на конкретных эндпоинтах (`.RequireRateLimiting("policy")`, `[EnableRateLimiting]`), и, как правило, после `UseAuthentication()`, если ключ партиции строится из `HttpContext.User`. Глобальный лимитер (`GlobalLimiter`) применяется ко всем запросам и комбинируется с эндпоинтными политиками. Health checks и служебные эндпоинты исключают через `.DisableRateLimiting()`, иначе оркестратор под нагрузкой начнёт получать отказы проб и перезапускать здоровые поды.

**Output Caching** (.NET 7+) — серверный кэш готовых ответов, и это не то же самое, что старый **Response Caching**. Response Caching следует HTTP-семантике: учитывает заголовки `Cache-Control` клиента, и любой клиент с `Cache-Control: no-cache` обходит кэш, что превращает его в вектор DoS. Output Caching управляется только сервером: политики (`AddBasePolicy`, именованные политики), вариации (`SetVaryByQuery`, `SetVaryByHeader`, `SetVaryByRouteValue`), **инвалидация по тегам** через `IOutputCacheStore.EvictByTagAsync` и встроенная защита от cache stampede (resource locking: при промахе только один запрос вычисляет ответ, остальные ждут). По умолчанию кэшируются только ответы `200` на `GET`/`HEAD`, и **не кэшируются** запросы с заголовком `Authorization` и ответы, устанавливающие cookie — это защита от утечки персональных данных между пользователями. Отключать эти ограничения в своей политике можно, только если ключ кэша гарантированно включает идентичность пользователя или tenant. Хранилище по умолчанию — память процесса; для нескольких реплик в .NET 8 появился Redis-store (`AddStackExchangeRedisOutputCache`), иначе инвалидация по тегу на одном поде не затронет остальные.

**Response Compression** (Brotli/Gzip) экономит трафик ценой CPU. Для HTTPS оно по умолчанию отключено (`EnableForHttps = false`) из-за атак **BREACH/CRIME**: если в сжатый ответ попадают секрет (CSRF-токен) и отражённый ввод атакующего, секрет восстанавливается по размеру ответа. На практике сжатие выгоднее выполнять на reverse proxy или CDN, а уже сжатые форматы (изображения, zip) повторно не сжимать.

```csharp
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.OutputCaching;
using Microsoft.AspNetCore.RateLimiting;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddAuthentication().AddJwtBearer();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests; // по умолчанию 503!
    options.OnRejected = (context, _) =>
    {
        if (context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter))
            context.HttpContext.Response.Headers.RetryAfter = ((int)retryAfter.TotalSeconds).ToString();
        return ValueTask.CompletedTask;
    };

    // Token Bucket на пользователя (или IP для анонимов — после UseForwardedHeaders!)
    options.AddPolicy("per-user", httpContext =>
    {
        var key = httpContext.User.FindFirst("sub")?.Value
                  ?? httpContext.Connection.RemoteIpAddress?.ToString()
                  ?? "anonymous";
        return RateLimitPartition.GetTokenBucketLimiter(key, _ => new TokenBucketRateLimiterOptions
        {
            TokenLimit = 20,
            TokensPerPeriod = 10,
            ReplenishmentPeriod = TimeSpan.FromSeconds(1),
            QueueLimit = 0,
            AutoReplenishment = true
        });
    });

    options.AddConcurrencyLimiter("reports", o => { o.PermitLimit = 4; o.QueueLimit = 10; });
});

builder.Services.AddOutputCache(options =>
{
    options.AddPolicy("catalog", policy => policy
        .Expire(TimeSpan.FromMinutes(5))
        .SetVaryByQuery("page", "pageSize")
        .Tag("catalog"));
});

var app = builder.Build();

app.UseRouting();
app.UseAuthentication();
app.UseRateLimiter();   // после Routing (эндпоинтные политики) и Authentication (ключ из User)
app.UseOutputCache();

app.MapGet("/catalog", () => TypedResults.Ok(new[] { "item-1", "item-2" }))
   .CacheOutput("catalog")
   .RequireRateLimiting("per-user");

app.MapPost("/catalog/invalidate", async (IOutputCacheStore store, CancellationToken ct) =>
{
    await store.EvictByTagAsync("catalog", ct); // in-memory store инвалидирует только текущий под!
    return TypedResults.NoContent();
});

app.MapGet("/reports/heavy", () => TypedResults.Ok()).RequireRateLimiting("reports");

app.Run();
```

**Ключевые тезисы:**
* Fixed Window допускает всплески на стыке окон, Sliding Window их сглаживает, Token Bucket даёт контролируемый burst, Concurrency ограничивает параллелизм дорогих операций.
* Встроенный rate limiter по умолчанию отвечает `503` и работает в памяти одного процесса: задавайте `429` + `Retry-After` и помните, что при N репликах лимит умножается.
* Output Caching управляется сервером (теги, вариации, защита от stampede) и по умолчанию не кэширует запросы с `Authorization` и ответы с cookie; для нескольких реплик нужен распределённый store.
* Сжатие HTTPS-ответов отключено по умолчанию из-за BREACH/CRIME; чаще его выгоднее перенести на прокси или CDN.

---

## 13. AuthN/AuthZ глубже: OAuth2/OIDC, валидация JWT, refresh tokens, policy- и resource-based авторизация, multi-tenant

**OAuth 2.0** — протокол делегирования доступа (выдача access token клиенту), а **OpenID Connect** — надстройка над ним для аутентификации: добавляет `id_token` (JWT о пользователе для клиента), endpoint `userinfo` и discovery-документ `/.well-known/openid-configuration` с адресом JWKS (публичных ключей подписи). Актуальные потоки (по OAuth 2.0 Security BCP и черновику OAuth 2.1): **Authorization Code + PKCE** — для веб-приложений, SPA и мобильных клиентов; **Client Credentials** — для service-to-service без пользователя; **Device Authorization** — для устройств без браузера. **Implicit** и **Resource Owner Password Credentials** считаются устаревшими: первый отдаёт токен во фрагменте URL (утечки через историю и Referer), второй передаёт пароль пользователя клиенту. Важное разделение: API (resource server) принимает только **access token**; `id_token` предназначен клиенту и не должен использоваться как пропуск к API.

**Валидация JWT в API.** При указании `Authority` обработчик `JwtBearer` сам скачивает discovery-документ и JWKS, кэширует ключи и подхватывает ротацию по `kid` в заголовке токена. Проверяются подпись, `iss`, `aud`, `exp`/`nbf` с допуском `ClockSkew` (по умолчанию **5 минут** — для коротких access token его разумно уменьшить). Асимметричная подпись **RS256/ES256** предпочтительнее HS256: API хранит только публичный ключ и не может выпускать токены, тогда как общий симметричный секрет HS256 позволяет любому сервису, который его знает, подделать токен от имени IdP. Известные атаки — `alg: none` и algorithm confusion (подпись HS256 публичным RSA-ключом как секретом) — закрываются явным списком `ValidAlgorithms` и тем, что ключи берутся из доверенного JWKS. Проверка `aud` критична в микросервисах: без неё токен, выданный для сервиса «Уведомления», будет принят сервисом «Платежи». В .NET 8 обработчик перешёл на `JsonWebTokenHandler`, а свойство `MapInboundClaims = false` отключает переименование коротких клеймов (`sub`, `role`) в длинные URI-типы из WS-Federation.

**Refresh tokens.** Короткий access token (5–15 минут) плюс долгоживущий refresh token — компромисс между stateless-проверкой и возможностью отзыва. Senior-требования к реализации: хранить в БД **хеш** refresh token, а не сам токен; применять **ротацию** (каждое использование выдаёт новый токен и инвалидирует старый) с **детекцией повторного использования**: если предъявлен уже использованный токен, значит, его украли — отзывается вся «семья» токенов этой сессии. Для SPA современная рекомендация — паттерн **BFF** (Backend for Frontend): токены хранятся на сервере, браузер получает только `HttpOnly; Secure; SameSite` cookie, а значит, XSS не может вытащить токен из `localStorage`.

**Policy-based и resource-based авторизация.** Роли (`RequireRole`) быстро превращаются во «взрыв ролей». Политика — это набор `IAuthorizationRequirement`, каждое требование проверяется одним или несколькими `AuthorizationHandler<TRequirement>`. Семантика важна: требование считается выполненным, если хотя бы один обработчик вызвал `context.Succeed(requirement)` и **никто** не вызвал `context.Fail()`; невызов ни того, ни другого означает «не моя компетенция». Атрибут `[Authorize(Policy=...)]` и `.RequireAuthorization()` не знают о конкретном объекте, поэтому проверку «может ли этот пользователь редактировать **этот** заказ» выполняют императивно через `IAuthorizationService.AuthorizeAsync(User, resource, requirement)` с обработчиком `AuthorizationHandler<TRequirement, TResource>` — это **resource-based** авторизация и главное средство против **BOLA** (OWASP API1). Безопасный дефолт — `FallbackPolicy` с `RequireAuthenticatedUser()`: любой эндпоинт без явных атрибутов требует аутентификации, а публичные помечаются `AllowAnonymous()` осознанно. Помните семантику кодов: `401` (challenge) — «не знаю, кто ты», `403` (forbid) — «знаю, но нельзя»; для чужих ресурсов часто возвращают `404`, чтобы не раскрывать факт их существования.

**Multi-tenant.** Tenant берётся из **проверенного** источника — клейма токена (`tid`, `tenant_id`) или поддомена, сверенного с клеймом, но никогда только из заголовка `X-Tenant-Id`, который контролирует клиент; при отдельном issuer на tenant `iss` проверяют кастомным `IssuerValidator`. Изоляция многоуровневая: scoped `ITenantContext`, глобальные query-фильтры EF Core по `TenantId`, ключи кэша и партиции rate limiting по tenant, а для строгих требований — отдельная схема/БД или Row-Level Security в PostgreSQL.

```csharp
using Microsoft.AspNetCore.Authorization;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddAuthentication().AddJwtBearer(options =>
{
    options.Authority = "https://idp.example.com"; // discovery + JWKS + ротация ключей по kid
    options.Audience = "orders-api";
    options.MapInboundClaims = false;              // оставляем "sub", "role" как есть
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidAlgorithms = [SecurityAlgorithms.RsaSha256],
        ClockSkew = TimeSpan.FromSeconds(30)
    };
});

builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());
builder.Services.AddSingleton<IAuthorizationHandler, OrderOwnerHandler>();

var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();

app.MapPut("/orders/{id:guid}", async (Guid id, IAuthorizationService authz, HttpContext ctx,
    IOrderRepository repo, CancellationToken ct) =>
{
    var order = await repo.FindAsync(id, ct);
    if (order is null) return Results.NotFound();

    var result = await authz.AuthorizeAsync(ctx.User, order, new SameTenantOwnerRequirement());
    return result.Succeeded ? Results.NoContent() : Results.NotFound(); // не раскрываем существование
});

app.Run();

public sealed record Order(Guid Id, string TenantId, string OwnerId);
public sealed class SameTenantOwnerRequirement : IAuthorizationRequirement;
public interface IOrderRepository { Task<Order?> FindAsync(Guid id, CancellationToken ct); }

public sealed class OrderOwnerHandler : AuthorizationHandler<SameTenantOwnerRequirement, Order>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, SameTenantOwnerRequirement requirement, Order resource)
    {
        var tenant = context.User.FindFirst("tenant_id")?.Value;
        var sub = context.User.FindFirst("sub")?.Value;

        if (tenant == resource.TenantId && (sub == resource.OwnerId || context.User.IsInRole("support")))
            context.Succeed(requirement);

        return Task.CompletedTask; // не вызываем Fail — даём шанс другим обработчикам
    }
}
```

**Ключевые тезисы:**
* Для пользователей — Authorization Code + PKCE, для сервисов — Client Credentials; Implicit и ROPC устарели, а API принимает только access token с проверенным `aud`.
* JWT валидируется по JWKS с явными `ValidAlgorithms`, коротким `ClockSkew` и асимметричной подписью; HS256 с общим секретом позволяет подделывать токены любому его владельцу.
* Refresh token хранится хешем, ротируется при каждом использовании, а повторное предъявление отзывает всю семью токенов; для SPA предпочтителен BFF с `HttpOnly` cookie.
* Против BOLA — resource-based авторизация через `IAuthorizationService` и `FallbackPolicy` по умолчанию; tenant берётся только из проверенного клейма и изолируется на уровне данных, кэша и лимитов.

---

## 14. DI и Options на уровне Senior: keyed services, декораторы, ValidateOnStart, IOptionsMonitor

**Keyed services** (.NET 8) закрывают сценарий «несколько реализаций одного интерфейса, выбор по ключу» без самописных фабрик и словарей. Помимо `[FromKeyedServices]` и `GetRequiredKeyedService`, полезны две детали: атрибут `[ServiceKey]` позволяет реализации получить в конструктор ключ, под которым её разрешили (удобно для именованных конфигураций), а `KeyedService.AnyKey` регистрирует реализацию-«fallback» для любого ключа. Обратная сторона — keyed services легко скатываются в service locator: если выбор реализации зависит от данных запроса (тип платёжного провайдера из заказа), честнее внедрить `IEnumerable<IPaymentProvider>` или явную стратегию-резолвер, чем раскидывать строковые ключи по коду. Ключ лучше делать константой или enum, а не «магической строкой».

**Декораторы.** Встроенный контейнер не поддерживает декорирование «из коробки». Есть два пути. Библиотека **Scrutor** (`services.Decorate<IService, Decorator>()`) переписывает существующую регистрацию, сохраняя её время жизни. Ручной способ — зарегистрировать конкретную реализацию как саму себя, а интерфейс — через фабрику, которая оборачивает её декоратором (`ActivatorUtilities.CreateInstance` подставит остальные зависимости декоратора). При ручном способе легко ошибиться со временами жизни: декоратор не должен жить дольше декорируемого объекта, а кэширующий декоратор-синглтон над Scoped-репозиторием — это та же Captive Dependency. Декораторы — идиоматичный способ добавить кэширование, метрики, ретраи или аудит к сервису без изменения его кода (Open/Closed), и в отличие от middleware они работают на уровне бизнес-интерфейсов, а не HTTP.

**Ограничения ValidateOnBuild.** `ValidateOnBuild` проверяет, что для каждой регистрации можно построить граф конструкторов, а `ValidateScopes` в рантайме ловит разрешение Scoped из корня. Но проверка при старте не видит зависимостей, которые разрешаются внутри фабричных делегатов (`sp => new X(sp.GetRequiredService<Y>())`) или через `IServiceProvider` вручную, а также не проверяет открытые generic-регистрации для всех возможных подстановок. Поэтому интеграционный тест «приложение стартует и каждый эндпоинт разрешает свои зависимости» через `WebApplicationFactory` остаётся обязательной страховкой.

**Options: fail fast.** Конфигурация, которая валидируется лениво, падает на первом запросе в 3 часа ночи. Цепочка `AddOptions<T>().BindConfiguration("Section").ValidateDataAnnotations().Validate(predicate, message).ValidateOnStart()` заставляет хост проверить опции при старте — некорректный деплой не пройдёт readiness и не получит трафик, а rolling update остановится на первом поде. `ValidateOnStart` проверяет значения только один раз при запуске; при горячей перезагрузке через `IOptionsMonitor` валидация выполнится при следующем построении значения, и обращение к `CurrentValue` после невалидной правки файла приведёт к `OptionsValidationException`. Для опций, которым нужны другие сервисы при конфигурировании, используют `IConfigureOptions<T>` / `IPostConfigureOptions<T>`, а не `BuildServiceProvider()` внутри `Program.cs` (это создаёт второй контейнер с дублями синглтонов).

**IOptionsMonitor на практике.** `OnChange` возвращает `IDisposable` — подписку нужно освобождать, а из-за особенностей `FileSystemWatcher` колбэк может сработать несколько раз на одно сохранение, поэтому реакция должна быть идемпотентной. **Named options** (`Configure<T>("name", ...)` + `IOptionsMonitor<T>.Get("name")`) держат несколько конфигураций одного типа и естественно сочетаются с keyed services и `[ServiceKey]`.

```csharp
using System.ComponentModel.DataAnnotations;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

// Fail fast: невалидная конфигурация роняет хост при старте, а не на первом запросе
builder.Services.AddOptions<PaymentOptions>()
    .BindConfiguration("Payments")
    .ValidateDataAnnotations()
    .Validate(o => o.TimeoutSeconds < o.MaxRetryWindowSeconds, "Timeout должен быть меньше окна ретраев")
    .ValidateOnStart();

// Named options + keyed services + [ServiceKey]
builder.Services.Configure<ProviderOptions>("stripe", builder.Configuration.GetSection("Providers:Stripe"));
builder.Services.Configure<ProviderOptions>("adyen", builder.Configuration.GetSection("Providers:Adyen"));
builder.Services.AddKeyedSingleton<IPaymentProvider, HttpPaymentProvider>("stripe");
builder.Services.AddKeyedSingleton<IPaymentProvider, HttpPaymentProvider>("adyen");

// Ручной декоратор: реализация регистрируется как есть, интерфейс — через фабрику
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<IOrderService>(sp =>
    ActivatorUtilities.CreateInstance<LoggingOrderService>(sp, sp.GetRequiredService<OrderService>()));

var app = builder.Build();
app.Run();

public sealed class PaymentOptions
{
    [Range(1, 60)] public int TimeoutSeconds { get; set; } = 10;
    [Range(1, 600)] public int MaxRetryWindowSeconds { get; set; } = 60;
}

public sealed class ProviderOptions
{
    [Required, Url] public string BaseUrl { get; set; } = string.Empty;
}

public interface IPaymentProvider { string Name { get; } }

public sealed class HttpPaymentProvider([ServiceKey] string key, IOptionsMonitor<ProviderOptions> monitor)
    : IPaymentProvider
{
    public string Name => $"{key} → {monitor.Get(key).BaseUrl}"; // ключ = имя named options
}

public interface IOrderService { Task PlaceAsync(Guid id, CancellationToken ct); }
public sealed class OrderService : IOrderService
{
    public Task PlaceAsync(Guid id, CancellationToken ct) => Task.CompletedTask;
}
public sealed class LoggingOrderService(IOrderService inner, ILogger<LoggingOrderService> logger) : IOrderService
{
    public Task PlaceAsync(Guid id, CancellationToken ct)
    {
        logger.LogInformation("Placing order {OrderId}", id);
        return inner.PlaceAsync(id, ct);
    }
}
```

**Ключевые тезисы:**
* Keyed services удобны для статически известных вариантов; при выборе по данным запроса предпочтительнее `IEnumerable<T>` или явная стратегия, иначе код превращается в service locator.
* MS.DI не умеет декораторы из коробки: Scrutor `Decorate` или фабрика с `ActivatorUtilities`, следя за тем, чтобы декоратор не жил дольше декорируемого сервиса.
* `ValidateOnBuild` не видит зависимости внутри фабричных делегатов — нужен интеграционный тест старта через `WebApplicationFactory`.
* `ValidateOnStart` делает конфигурацию fail-fast при деплое; `IOptionsMonitor.OnChange` может срабатывать многократно и требует освобождения подписки.

---

## 15. Health Checks, readiness/liveness и graceful degradation

Оркестратор (Kubernetes) использует три типа проб, и у каждой своя цена ошибки. **Liveness** отвечает на вопрос «не завис ли процесс»: при провале под **перезапускается**. **Readiness** — «можно ли слать трафик»: при провале под **исключается из балансировки**, но не перезапускается. **Startup** — «закончилась ли инициализация»: пока она не прошла, остальные пробы не выполняются, что защищает медленно стартующие сервисы (прогрев кэша, миграции) от убийства liveness-пробой. Классическая ошибка — проверять базу данных в liveness: при кратковременной недоступности PostgreSQL все поды одновременно провалят liveness и будут перезапущены, превратив проблему зависимости в полный отказ сервиса и шторм холодных стартов. Liveness должна проверять только сам процесс (отвечает ли он вообще), а зависимости — readiness.

В ASP.NET Core пробы строятся на одном наборе проверок с **тегами** и разными эндпоинтами: `MapHealthChecks("/health/live", ...)` с предикатом по тегу `live` и `/health/ready` с тегом `ready`. Статусы `Healthy`/`Degraded`/`Unhealthy` по умолчанию маппятся в HTTP `200`/`200`/`503` (настраивается через `ResultStatusCodes`). `Degraded` — инструмент graceful degradation: сервис работает, но в ухудшенном режиме (недоступен необязательный рекомендательный сервис), трафик продолжает идти, а мониторинг получает сигнал. Каждой проверке стоит задать таймаут (параметр `timeout` в `AddCheck`) — зависшая проверка не должна вешать пробу дольше, чем `timeoutSeconds` пробы в Kubernetes. Готовые проверки для PostgreSQL, Redis, RabbitMQ и прочих есть в community-пакетах `AspNetCore.HealthChecks.*`, а `IHealthCheckPublisher` позволяет периодически публиковать результаты в метрики независимо от входящих проб.

Health-эндпоинты обычно открыты анонимно (`AllowAnonymous()`), поэтому не раскрывают детали инфраструктуры; подробный отчёт выдают только на внутреннем порту (`RequireHost("*:8081")`), пробы исключают из rate limiting и output caching, а проверки делают дешёвыми — `SELECT 1` с коротким таймаутом, а не тяжёлый запрос, который под нагрузкой сам вызовет деградацию.

**Graceful degradation** — архитектурное свойство: при отказе необязательной зависимости сервис отвечает урезанно, а не падает целиком. Приёмы: circuit breaker с fallback на кэш или дефолт, stale-while-revalidate, feature flags для отключения тяжёлых функций и bulkhead — отдельные лимиты concurrency на зависимости, чтобы медленные отчёты не исчерпали ресурсы оформления заказов.

**Graceful shutdown.** При удалении пода Kubernetes одновременно отправляет SIGTERM и начинает убирать под из Endpoints — эти процессы асинхронны, и какое-то время трафик ещё приходит на останавливающийся под. Хост .NET по SIGTERM запускает `IHostApplicationLifetime.ApplicationStopping`, Kestrel перестаёт принимать новые соединения и ждёт завершения текущих запросов в пределах `HostOptions.ShutdownTimeout` (в .NET 8 значение по умолчанию увеличено с 5 до 30 секунд), после чего останавливаются hosted-сервисы. Практический рецепт: короткий `preStop`-хук (sleep на несколько секунд), чтобы балансировщик успел исключить под; `terminationGracePeriodSeconds` больше, чем `ShutdownTimeout` плюс задержка `preStop`; перевод readiness в `Unhealthy` в момент `ApplicationStopping`; и проброс `CancellationToken` во все длительные операции.

```csharp
using Microsoft.Extensions.Diagnostics.HealthChecks;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<ShutdownState>();
builder.Services.AddHealthChecks()
    .AddCheck("self", () => HealthCheckResult.Healthy(), tags: ["live"])
    .AddCheck<PostgresHealthCheck>("postgres", tags: ["ready"], timeout: TimeSpan.FromSeconds(2))
    .AddCheck<ShutdownHealthCheck>("shutdown", tags: ["ready"])
    .AddCheck("recommendations", () => HealthCheckResult.Degraded("Работаем без рекомендаций"),
        tags: ["ready"]); // Degraded → по умолчанию 200, трафик продолжает идти

builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = TimeSpan.FromSeconds(25));

var app = builder.Build();

var shutdown = app.Services.GetRequiredService<ShutdownState>();
app.Lifetime.ApplicationStopping.Register(() => shutdown.IsStopping = true);

app.MapHealthChecks("/health/live", new() { Predicate = r => r.Tags.Contains("live") })
   .AllowAnonymous().DisableRateLimiting();
app.MapHealthChecks("/health/ready", new() { Predicate = r => r.Tags.Contains("ready") })
   .AllowAnonymous().DisableRateLimiting();

app.Run();

public sealed class ShutdownState { public volatile bool IsStopping; }

public sealed class ShutdownHealthCheck(ShutdownState state) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default) =>
        Task.FromResult(state.IsStopping
            ? HealthCheckResult.Unhealthy("Shutting down")
            : HealthCheckResult.Healthy());
}

public sealed class PostgresHealthCheck(Npgsql.NpgsqlDataSource dataSource) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            await using var cmd = dataSource.CreateCommand("SELECT 1"); // дешёвая проверка
            await cmd.ExecuteScalarAsync(ct);
            return HealthCheckResult.Healthy();
        }
        catch (Exception ex)
        {
            return HealthCheckResult.Unhealthy("PostgreSQL недоступен", ex); // детали — только в логи
        }
    }
}
```

**Ключевые тезисы:**
* Liveness проверяет только процесс (провал = рестарт), readiness — зависимости (провал = вывод из балансировки), startup защищает медленный старт; БД в liveness вызывает каскадные перезапуски.
* Проверки разделяются тегами, имеют собственные таймауты, исключаются из rate limiting и не раскрывают детали инфраструктуры анонимным клиентам.
* `Degraded` и fallback-стратегии (circuit breaker, stale cache, feature flags, bulkhead) позволяют деградировать частично вместо полного отказа.
* Graceful shutdown требует согласования `preStop`, `terminationGracePeriodSeconds` и `HostOptions.ShutdownTimeout`, а также перевода readiness в `Unhealthy` при `ApplicationStopping`.

---

## 16. Версионирование API, idempotency keys, ProblemDetails и OWASP API Security Top 10

**Версионирование API** нужно для управляемых breaking changes: удаление или переименование поля, смена семантики, ужесточение валидации. Стратегии: сегмент URL (`/api/v2/orders` — наглядно, легко маршрутизировать и кэшировать), query string (`?api-version=2.0`), заголовок или media type (`application/vnd.company.v2+json` — REST-чисто, но неудобно для клиентов и кэшей). Де-факто стандарт в .NET — `Asp.Versioning.Http` (Minimal APIs) и `Asp.Versioning.Mvc` (контроллеры) с наборами версий, заголовками `api-supported-versions`/`api-deprecated-versions` и OpenAPI-документом на версию. Senior-подход — минимизировать мажорные версии через **аддитивную эволюцию**: новые поля опциональны, клиенты игнорируют неизвестные поля (tolerant reader), а удаление проходит через deprecation с заголовками `Deprecation` и `Sunset` (RFC 8594) и метриками использования старой версии.

**Idempotency keys.** Сеть ненадёжна: клиент отправил `POST /payments`, получил таймаут и повторил запрос — без защиты деньги спишутся дважды. `GET`, `PUT` и `DELETE` идемпотентны по семантике HTTP, а `POST` — нет, поэтому клиент генерирует уникальный ключ (UUID) и передаёт его в заголовке `Idempotency-Key` (IETF draft, практика Stripe и других платёжных API). Сервер обязан: атомарно «застолбить» ключ **до** выполнения операции (`INSERT ... ON CONFLICT DO NOTHING` в PostgreSQL или `SET NX` в Redis), так как проверка «есть ли ключ» и последующая запись без атомарности дают гонку двух параллельных повторов; сохранить вместе с ключом **хеш тела запроса** и вернуть `422`, если тот же ключ пришёл с другим payload; при параллельном повторе, пока первый запрос ещё обрабатывается, вернуть `409 Conflict`; после завершения сохранить статус и тело ответа и отдавать их на повторы; ограничить область действия ключа клиентом или tenant и задать TTL (обычно 24 часа). В идеале запись ключа и бизнес-изменение коммитятся в одной транзакции БД — иначе возможен сбой между ними.

**ProblemDetails как контракт.** Формат `application/problem+json` (RFC 9457) работает как контракт только при дисциплине: поле `type` — стабильный URI типа ошибки (по нему клиенты ветвят логику, а не по тексту `title`), `detail` — человекочитаемое описание без стека и внутренностей, а `extensions` содержат машиночитаемые коды доменных ошибок и `traceId` для корреляции с логами. В Production стек-трейсы и тексты исключений наружу не выдаются никогда — это прямая утечка информации (OWASP API8: Security Misconfiguration).

**OWASP API Security Top 10 (2023)** — обязательный словарь для Senior-собеседования:
* **API1 BOLA** (чужой объект по подмене ID) и **API5 Broken Function Level Authorization** (обычный пользователь вызывает админский эндпоинт) — resource-based авторизация, `FallbackPolicy`, политики на группах.
* **API2 Broken Authentication** — слабая проверка токенов, нет лимитов на login, долгоживущие токены без отзыва.
* **API3 Broken Object Property Level Authorization** — mass assignment (`isAdmin: true` в теле) и избыточные поля в ответе; защита — отдельные DTO, никогда не биндить сущности EF напрямую.
* **API4 Unrestricted Resource Consumption** и **API6 Unrestricted Access to Sensitive Business Flows** — нет лимитов тела, пагинации, частоты и бизнес-операций (скупка товара ботами).
* **API7 SSRF** — сервер ходит по URL клиента; защита — allow-list хостов, запрет приватных IP и редиректов.
* **API8 Security Misconfiguration**, **API9 Improper Inventory Management**, **API10 Unsafe Consumption of APIs** — открытый Swagger и стек-трейсы на проде, забытые старые версии и стенды, слепое доверие ответам сторонних API.

```csharp
using System.Security.Cryptography;
using System.Text.Json;

// Фильтр идемпотентности для POST-эндпоинтов: атомарный захват ключа + кэш ответа.
// Тело к этому моменту уже прочитано биндингом, поэтому хешируем привязанный DTO.
// Подключение: app.MapPost("/payments", ...).AddEndpointFilter<IdempotencyFilter<CreatePaymentRequest>>();
public sealed class IdempotencyFilter<TRequest>(IIdempotencyStore store) : IEndpointFilter
{
    public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next)
    {
        var http = ctx.HttpContext;
        if (!http.Request.Headers.TryGetValue("Idempotency-Key", out var keyValues)
            || !Guid.TryParse(keyValues.ToString(), out var key))
        {
            return TypedResults.Problem(statusCode: 400, title: "Idempotency-Key header (UUID) is required",
                type: "https://errors.example.com/idempotency-key-missing");
        }

        var scope = http.User.FindFirst("sub")?.Value ?? "anonymous"; // ключ уникален в рамках клиента
        var request = ctx.Arguments.OfType<TRequest>().Single();
        var bodyHash = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(request)));

        // Атомарно: INSERT ... ON CONFLICT DO NOTHING (PostgreSQL) или SET NX (Redis)
        var claim = await store.TryBeginAsync(scope, key, bodyHash, TimeSpan.FromHours(24), http.RequestAborted);

        switch (claim.State)
        {
            case IdempotencyState.Completed when claim.RequestHash != bodyHash:
                return TypedResults.Problem(statusCode: 422, title: "Idempotency-Key reused with different payload");
            case IdempotencyState.Completed:
                return Results.Json(claim.CachedBody, statusCode: claim.CachedStatusCode); // повтор: тот же ответ
            case IdempotencyState.InProgress:
                return TypedResults.Problem(statusCode: 409, title: "Request with this key is still in progress");
        }

        try
        {
            var result = await next(ctx);
            await store.CompleteAsync(scope, key, result, http.RequestAborted); // сохраняем статус и тело ответа
            return result;
        }
        catch
        {
            await store.ReleaseAsync(scope, key, CancellationToken.None); // даём клиенту повторить
            throw;
        }
    }
}

public enum IdempotencyState { Acquired, InProgress, Completed }

public sealed record IdempotencyClaim(
    IdempotencyState State, string? RequestHash, int CachedStatusCode, object? CachedBody);

public interface IIdempotencyStore
{
    Task<IdempotencyClaim> TryBeginAsync(string scope, Guid key, string requestHash, TimeSpan ttl, CancellationToken ct);
    Task CompleteAsync(string scope, Guid key, object? result, CancellationToken ct);
    Task ReleaseAsync(string scope, Guid key, CancellationToken ct);
}
```

**Ключевые тезисы:**
* Версионирование — инструмент для breaking changes; основной путь эволюции — аддитивные изменения, tolerant reader и deprecation с заголовками `Deprecation`/`Sunset`.
* Idempotency key требует атомарного захвата до выполнения, хеша payload (`422` при несовпадении), `409` на параллельный повтор, сохранения ответа и TTL в рамках клиента.
* ProblemDetails — контракт только при стабильном `type`, машиночитаемых кодах и отсутствии внутренних деталей в Production.
* OWASP API Top 10 (2023) возглавляют BOLA и Broken Authentication; большинство пунктов закрываются resource-based авторизацией, отдельными DTO, лимитами ресурсов и инвентаризацией API.

---

## Каверзные вопросы от тимлида (Senior)

1. **Вопрос:** *После переезда за ingress у нас все пользователи начали получать `429` одновременно, а в аудит-логах у всех один и тот же IP. Что произошло и как исправить безопасно?*
   * **Слабый ответ:** «Нужно увеличить лимит в rate limiter или вообще отключить его для продакшена».
   * **Сильный ответ сеньора:** «Kestrel видит TCP-подключение от ingress, поэтому `RemoteIpAddress` у всех запросов — это IP прокси, и все клиенты попали в одну партицию лимитера. Нужно включить `UseForwardedHeaders()` первым в конвейере и указать адрес ingress в `KnownProxies` (или его сеть в списке известных сетей) с корректным `ForwardLimit`. Очищать списки доверенных прокси нельзя: тогда любой клиент подделает IP через `X-Forwarded-For` и обойдёт лимит. Для аутентифицированных запросов ключ партиции лучше строить из `sub` или `client_id`, а не из IP».

2. **Вопрос:** *Мы настроили `AddFixedWindowLimiter` на 100 запросов в минуту, но под нагрузкой видим и `503` вместо `429`, и фактически около 400 запросов в минуту от одного клиента. Почему?*
   * **Слабый ответ:** «Rate limiter в .NET работает неточно, лучше написать свой middleware со счётчиком в статическом словаре».
   * **Сильный ответ сеньора:** «Во-первых, `RejectionStatusCode` по умолчанию равен `503` — его нужно явно задать как `429` и добавить `Retry-After` в `OnRejected`. Во-вторых, лимитеры хранят состояние в памяти процесса: при четырёх репликах каждая считает свои 100 запросов. Кроме того, Fixed Window допускает до 2× лимита на стыке окон. Для глобального лимита нужен распределённый счётчик в Redis или лимитирование на gateway, а для сглаживания всплесков — Sliding Window или Token Bucket».

3. **Вопрос:** *Почему нельзя просто включить Output Caching на `GET /api/profile` и почему он по умолчанию «не работает» для авторизованных запросов?*
   * **Слабый ответ:** «Это баг Output Caching; нужно перейти на `[ResponseCache]`, и всё закэшируется».
   * **Сильный ответ сеньора:** «По умолчанию Output Caching не кэширует запросы с заголовком `Authorization` и ответы, устанавливающие cookie — это защита от отдачи профиля одного пользователя другому. Если отключить это ограничение, ключ кэша обязан варьироваться по идентичности пользователя или tenant, иначе это утечка персональных данных. `[ResponseCache]` — это HTTP-кэширование с учётом клиентских заголовков `Cache-Control`; его можно обойти `no-cache`, и оно не решает задачу серверного кэша. Персональные данные чаще кэшируют на уровне данных (`HybridCache` с ключом по пользователю), а не готового HTTP-ответа».

4. **Вопрос:** *Почему для валидации JWT в микросервисах предпочитают RS256, а не HS256, и что произойдёт, если не проверять `aud`?*
   * **Слабый ответ:** «HS256 быстрее, значит лучше; а `aud` — необязательное поле, его можно не проверять».
   * **Сильный ответ сеньора:** «При HS256 один и тот же симметричный секрет и подписывает, и проверяет токен: каждый сервис, которому выдали секрет для проверки, может выпустить валидный токен от имени IdP, и компрометация любого сервиса компрометирует всю систему. При RS256/ES256 API получает только публичный ключ из JWKS и подхватывает ротацию по `kid`. Без проверки `aud` токен, выданный для одного сервиса, будет принят любым другим с тем же issuer — это прямой путь к эскалации. Плюс явный `ValidAlgorithms` против `alg: none` и algorithm confusion, и уменьшенный `ClockSkew` вместо дефолтных 5 минут».

5. **Вопрос:** *Как реализовать refresh tokens так, чтобы кража refresh token не давала атакующему вечный доступ?*
   * **Слабый ответ:** «Сделать refresh token долгоживущим JWT и хранить его в `localStorage`, а при логауте удалять из браузера».
   * **Сильный ответ сеньора:** «Refresh token должен быть непрозрачной случайной строкой, а в БД хранится его хеш. При каждом обновлении выдаётся новый refresh token, старый помечается использованным — это ротация. Если кто-то предъявляет уже использованный токен, это сигнал кражи: отзываем всю семью токенов сессии, и легитимный пользователь, и атакующий вынуждены перелогиниться. Для SPA токены вообще не должны попадать в JavaScript — паттерн BFF с `HttpOnly; Secure; SameSite` cookie. Дополнительно — абсолютное время жизни сессии и отзыв при смене пароля через security stamp».

6. **Вопрос:** *Эндпоинт `GET /orders/{id}` защищён `[Authorize]`, токены проверяются корректно. Почему пентестер всё равно сообщает о критической уязвимости?*
   * **Слабый ответ:** «Наверное, нужно добавить роли в `[Authorize(Roles = "User")]`, тогда уязвимости не будет».
   * **Сильный ответ сеньора:** «Это BOLA, первая строка OWASP API Top 10: аутентифицированный пользователь перебирает `id` и читает чужие заказы. `[Authorize]` проверяет только факт аутентификации и не знает о конкретном объекте. Нужна resource-based авторизация: загрузить заказ, вызвать `IAuthorizationService.AuthorizeAsync(User, order, requirement)` с обработчиком, сверяющим владельца и tenant, и вернуть `404`, чтобы не раскрывать существование объекта. Как вторую линию обороны — глобальные query-фильтры EF Core по `TenantId`; GUID вместо последовательных `id` защитой не являются, они лишь затрудняют перебор».

7. **Вопрос:** *Почему проверять подключение к PostgreSQL в liveness-пробе — плохая идея, и что тогда проверять в readiness при graceful shutdown?*
   * **Слабый ответ:** «Лучше проверять всё в одной пробе `/health` — если база недоступна, под всё равно бесполезен, пусть перезапускается».
   * **Сильный ответ сеньора:** «Провал liveness означает перезапуск пода. Если база кратковременно недоступна, все поды одновременно провалят liveness и уйдут в рестарт — получаем полный отказ и шторм холодных стартов, хотя процессы были здоровы. Зависимости проверяются в readiness: под временно выводится из балансировки и возвращается сам. Liveness проверяет только то, что процесс отвечает. При остановке readiness нужно перевести в `Unhealthy` по `ApplicationStopping`, добавить `preStop` с короткой задержкой и согласовать `terminationGracePeriodSeconds` с `HostOptions.ShutdownTimeout`, чтобы in-flight запросы завершились».

8. **Вопрос:** *Клиент повторил `POST /payments` после таймаута, и деньги списались дважды. Мы добавили проверку «если ключ идемпотентности уже есть в Redis — вернуть сохранённый ответ». Почему дубли всё равно иногда появляются?*
   * **Слабый ответ:** «Значит, Redis теряет данные, нужно хранить ключи в памяти приложения».
   * **Сильный ответ сеньора:** «Проверка «есть ли ключ» и последующая запись — это check-then-act без атомарности: два параллельных повтора оба видят отсутствие ключа и оба выполняют платёж. Ключ нужно захватывать атомарно до выполнения операции — `SET NX` с TTL в Redis или `INSERT ... ON CONFLICT DO NOTHING` в PostgreSQL — со статусом «в процессе», параллельному повтору отвечать `409`, а после завершения сохранять ответ. Нужно также хешировать payload и возвращать `422` при повторном использовании ключа с другим телом. Надёжнее всего коммитить запись ключа и бизнес-изменение в одной транзакции БД, и ключ должен быть ограничен областью клиента».

9. **Вопрос:** *В .NET 9 мы удалили Swashbuckle и перешли на `Microsoft.AspNetCore.OpenApi`. Как гарантировать, что разработчик случайно не сломает контракт API для мобильных клиентов?*
   * **Слабый ответ:** «Достаточно открыть Swagger UI и посмотреть глазами перед релизом».
   * **Сильный ответ сеньора:** «Контракт должен быть артефактом, а не картинкой: генерируем OpenAPI-документ на этапе сборки, храним его в репозитории и в CI сравниваем с предыдущей версией инструментом поиска breaking changes. В коде фиксируем ответы через `Results<Ok<T>, NotFound, ...>`, чтобы документ отражал реальные коды. Изменения делаем аддитивными, удаление полей проводим через deprecation с заголовками `Deprecation`/`Sunset` и метриками использования старой версии, а настоящие breaking changes — через новую версию API (`Asp.Versioning`). При переходе на .NET 10 учитываем смену OpenAPI 3.0 на 3.1 по умолчанию: часть клиентских генераторов может потребовать обновления».

---

## Практические лабораторные работы (Senior)

### Лаба 5: Rate limiting за YARP и Forwarded Headers
1. Создай два проекта: `Gateway` (пакет `Yarp.ReverseProxy`, `AddReverseProxy().LoadFromConfig(...)` + `MapReverseProxy()`) на порту 5000 и `Api` на порту 5100; в `appsettings.json` шлюза опиши маршрут `{**catch-all}` на кластер с адресатом `http://localhost:5100`.
2. В `Api` добавь эндпоинт `/whoami`, возвращающий `RemoteIpAddress` и `Request.Scheme`, и политику rate limiting с `RateLimitPartition.GetFixedWindowLimiter` по `RemoteIpAddress` (5 запросов за 10 секунд), `RejectionStatusCode = 429` и `Retry-After` в `OnRejected`.
3. Вызови `/whoami` через шлюз с разными заголовками `X-Forwarded-For` (через `curl -H`) без `UseForwardedHeaders` и убедись, что все «клиенты» делят одну партицию и одновременно получают `429`.
4. Включи `UseForwardedHeaders()` первым в конвейере с `XForwardedFor | XForwardedProto` и адресом шлюза в `KnownProxies`; затем отправь запрос с поддельным `X-Forwarded-For` напрямую в `Api` в обход шлюза с IP, не входящего в доверенные.
5. **Критерий проверки:** через шлюз разные клиенты получают независимые лимиты и корректный `RemoteIpAddress`; при прямом запросе в обход шлюза поддельный `X-Forwarded-For` игнорируется; отказ возвращает `429` с заголовком `Retry-After`.

### Лаба 6: BOLA и resource-based авторизация в multi-tenant API
1. Создай Minimal API с JWT Bearer и сгенерируй тестовые токены командой `dotnet user-jwts create` для пользователей `alice` и `bob` из tenant `a` и `carol` из tenant `b` (добавь клейм `tenant_id` через параметр `--claim`).
2. Реализуй in-memory репозиторий заказов и эндпоинт `GET /orders/{id}` только с `.RequireAuthorization()`; убедись, что `bob` и `carol` читают заказ `alice`, просто подставив его `id` (воспроизведение BOLA).
3. Добавь `SameTenantOwnerRequirement` и `AuthorizationHandler<SameTenantOwnerRequirement, Order>`, вызывай `IAuthorizationService.AuthorizeAsync` после загрузки заказа и возвращай `404` при отказе; настрой `FallbackPolicy` с `RequireAuthenticatedUser()` и `MapInboundClaims = false`.
4. Напиши интеграционные тесты на `WebApplicationFactory` для матрицы «пользователь × заказ» и отдельный тест, что новый эндпоинт без атрибутов требует аутентификации.
5. **Критерий проверки:** `alice` получает `200` для своего заказа, `bob` и `carol` — `404`, запрос без токена — `401`; все тесты матрицы зелёные, а добавленный эндпоинт без явной политики возвращает `401` благодаря `FallbackPolicy`.

### Лаба 7: Idempotency key под конкурентной нагрузкой
1. Создай эндпоинт `POST /payments`, который вставляет запись в таблицу `payments` в PostgreSQL (Docker) с искусственной задержкой 500 мс, и подключи к нему `IdempotencyFilter<CreatePaymentRequest>` из раздела 16.
2. Реализуй `IIdempotencyStore` на PostgreSQL: таблица `idempotency_keys (scope, key, request_hash, status, response_status, response_body, expires_at)` с первичным ключом `(scope, key)`; захват ключа — через `INSERT ... ON CONFLICT DO NOTHING` с анализом числа вставленных строк.
3. Напиши консольный нагрузочный клиент, отправляющий 20 параллельных запросов (`Task.WhenAll`) с одним и тем же `Idempotency-Key` и одинаковым телом, а затем повтор с тем же ключом и другим телом.
4. Для сравнения временно замени атомарный захват на наивную проверку «SELECT, затем INSERT» без уникального ограничения и повтори эксперимент.
5. **Критерий проверки:** с атомарным захватом в `payments` ровно одна запись, остальные параллельные ответы — `409` или повтор сохранённого ответа, запрос с другим телом — `422`; с наивной реализацией воспроизводятся дубли платежей.

### Лаба 8: Health checks, fail-fast конфигурация и graceful shutdown
1. Подними PostgreSQL в Docker и добавь в API проверки `self` (тег `live`), `postgres` (тег `ready`, таймаут 2 секунды) и `ShutdownHealthCheck` из раздела 15; замапь `/health/live` и `/health/ready` с предикатами по тегам.
2. Останови контейнер PostgreSQL (`docker stop`) и проверь пробы; затем запусти его снова и убедись, что readiness восстановилась без перезапуска приложения.
3. Добавь `AddOptions<PaymentOptions>().BindConfiguration("Payments").ValidateDataAnnotations().ValidateOnStart()` и запусти приложение с невалидным значением через переменную окружения (например, `Payments__TimeoutSeconds=0`).
4. Добавь эндпоинт `/slow`, выполняющий `Task.Delay(10 секунд, ct)`, задай `HostOptions.ShutdownTimeout` равным 15 секундам, вызови `/slow` и сразу отправь процессу сигнал остановки (`Ctrl+C`), параллельно опрашивая `/health/ready`.
5. **Критерий проверки:** при остановленной БД `/health/live` отвечает `200`, а `/health/ready` — `503`; невалидная конфигурация роняет хост при старте с `OptionsValidationException`; при остановке readiness сразу становится `503`, а запущенный `/slow` успешно завершается до выхода процесса.

---
