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
    byte[] buffer = new byte;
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

Если всё понятно и конспект усвоен — напиши **«Тест»**, и я проведу жёсткий экзамен по Блоку 3, или переходи к **Блоку 4: PostgreSQL, EF Core и Dapper**!