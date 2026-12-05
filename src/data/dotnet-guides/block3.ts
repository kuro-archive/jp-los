import type { DotnetBlockGuide } from './types';

const block3: DotnetBlockGuide = {
  blockId: '3',
  title: 'ASP.NET Core, DI, Middleware и безопасность',
  ready: true,
  sections: [
    {
      id: 'kestrel-lifecycle',
      title: 'Архитектура Kestrel и жизненный цикл HTTP-запроса',
      summary: 'От запуска self-hosted приложения до формирования HttpContext и отправки ответа.',
      body: [
        'ASP.NET Core — self-hosted приложение на Generic Host. WebApplication.CreateBuilder настраивает конфигурацию, логирование и IServiceCollection; Build собирает приложение и конвейер, а Run начинает прослушивание.',
        'Kestrel — кроссплатформенный HTTP-сервер. В production перед ним часто располагают reverse proxy для TLS termination, балансировки и интеграции с платформой.',
        'Kestrel принимает байты и формирует HttpContext для конкретного запроса. В нём доступны Request, Response, User, RequestAborted, RequestServices и Items. Контекст не следует сохранять для использования после завершения запроса или параллельно передавать в фоновые задачи.',
        'Middleware обрабатывают контекст и передают управление дальше. После завершения endpoint ответ сериализуется и отправляется клиенту.',
        'Для больших тел используйте потоковую обработку через Stream или PipeReader; для отдачи больших файлов не загружайте весь файл в byte[] без необходимости.'
      ],
      code: {
        lang: 'csharp',
        caption: 'Потоковое чтение тела запроса',
        snippet: 'app.MapPost("/upload", async (Stream body, CancellationToken ct) =>\n{\n    var buffer = new byte[16 * 1024];\n    long total = 0;\n    int read;\n    while ((read = await body.ReadAsync(buffer, ct)) > 0) total += read;\n    return Results.Ok(new { BytesProcessed = total });\n});'
      },
      keyTakeaways: [
        'Kestrel выполняет запросы внутри процесса приложения; перед ним часто работает reverse proxy.',
        'HttpContext относится к одному запросу и содержит RequestAborted и scoped RequestServices.',
        'Большие payload лучше читать или отдавать потоково.'
      ]
    },
    {
      id: 'middleware',
      title: 'Конвейер Middleware и порядок компонентов',
      summary: 'Middleware образуют вложенную цепочку с прямым и обратным проходом.',
      body: [
        'Каждый middleware может выполнить работу до и после await next(context). Если он не вызывает next, запрос завершён в этом звене (short-circuit). После начала отправки тела ответа изменить статус и заголовки уже может быть невозможно.',
        'Порядок регистрации важен: ранний компонент подготавливает контекст для последующих. Типовая последовательность включает обработчик ошибок, HTTPS/forwarded headers, статические файлы, routing, CORS, authentication, authorization и endpoint.',
        'Convention-based middleware обычно создаётся при настройке приложения и живёт как singleton. Scoped-зависимость передают в InvokeAsync параметром, а не удерживают в конструкторе.',
        'IMiddleware создаётся через DI-фабрику на запрос и должен быть зарегистрирован в контейнере; scoped-зависимости допустимо получать через конструктор экземпляра.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'app.UseExceptionHandler();\napp.UseHttpsRedirection();\napp.UseRouting();\napp.UseCors();\napp.UseAuthentication();\napp.UseAuthorization();\napp.MapControllers();'
      },
      keyTakeaways: [
        'Не вызвали next — компонент может вернуть ответ самостоятельно.',
        'UseRouting должен предшествовать компонентам, которым нужны endpoint metadata.',
        'CORS размещают после routing и до authentication/authorization.',
        'Не захватывайте scoped-сервис конструктором convention-based middleware.'
      ]
    },
    {
      id: 'dependency-injection',
      title: 'Dependency Injection и времена жизни',
      summary: 'Transient, Scoped и Singleton определяют время жизни объекта и связанных зависимостей.',
      body: [
        'IServiceCollection используется для регистрации, IServiceProvider — для разрешения зависимостей. Несколько реализаций интерфейса можно запросить через IEnumerable<T>; одиночная регистрация обычно разрешается по последней регистрации.',
        'Transient создаёт сервис при каждом разрешении. Scoped сохраняет один экземпляр в пределах scope; в web-приложении обычно один scope создаётся на HTTP-запрос. Singleton разделяется приложением и должен быть потокобезопасным.',
        'Captive dependency возникает, когда долгоживущий сервис удерживает более короткоживущий, например singleton захватывает DbContext. Включайте ValidateScopes и ValidateOnBuild, чтобы обнаруживать такие ошибки при запуске.',
        'Фоновая служба и другие singleton-компоненты должны создавать явный scope через IServiceScopeFactory для работы со scoped сервисами.',
        'Корневой provider владеет созданными им disposable-сервисами до завершения контейнера. Не разрешайте disposable transient/scoped сервисы из корневого provider для короткой операции; создавайте scope или используйте корректную фабрику.',
        'Keyed services позволяют зарегистрировать несколько вариантов сервиса с разными ключами и запросить нужную реализацию по ключу.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Host.UseDefaultServiceProvider(options =>\n{\n    options.ValidateScopes = true;\n    options.ValidateOnBuild = true;\n});\n\npublic sealed class Worker(IServiceScopeFactory scopeFactory)\n{\n    public async Task RunOnceAsync(CancellationToken ct)\n    {\n        await using var scope = scopeFactory.CreateAsyncScope();\n        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();\n        await db.SaveChangesAsync(ct);\n    }\n}'
      },
      keyTakeaways: [
        'Не удерживайте Scoped зависимость внутри Singleton.',
        'BackgroundService создаёт scope для каждой операции, которой нужны scoped-сервисы.',
        'Включённые ValidateScopes/ValidateOnBuild помогают обнаружить неверный граф при старте.'
      ]
    },
    {
      id: 'routing-binding-validation',
      title: 'Routing, Model Binding, валидация и Endpoint Filters',
      summary: 'Маршрут выбирает endpoint, затем параметры связываются с источниками запроса и валидируются.',
      body: [
        'Endpoint Routing выбирает endpoint и сохраняет его метаданные в HttpContext. Позднее endpoint middleware выполняет выбранный обработчик.',
        'Minimal API поддерживает явные источники параметров, системные типы, BindAsync/TryParse, DI и JSON body binding. Для сложных параметров можно использовать AsParameters.',
        'Route constraint участвует в сопоставлении маршрута: если значение не подходит, маршрут может не совпасть и клиент получит 404. Это не всегда подходящий способ сообщить о невалидном значении; различайте маршрутизацию и валидацию входа.',
        'MVC с ApiController предоставляет автоматическую обработку ModelState и DataAnnotations. Minimal API требует явной стратегии валидации, например Endpoint Filter или отдельного validation pipeline.',
        'Endpoint Filters можно подключать к одному обработчику или группе маршрутов через MapGroup.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'var group = app.MapGroup("/api/items");\ngroup.MapPost("/{id}", (string id, CreateItemRequest body) =>\n    TypedResults.Created($"/api/items/{id}", body))\n    .AddEndpointFilter<ValidationFilter>();'
      },
      keyTakeaways: [
        'Routing выбирает endpoint до его выполнения.',
        'Route constraint — средство сопоставления, а не универсальная бизнес-валидация.',
        'Minimal API валидацию нужно подключить явно; фильтры можно применять на RouteGroup.'
      ]
    },
    {
      id: 'configuration-options',
      title: 'Конфигурация и Options Pattern',
      summary: 'Конфигурационные источники накладываются по приоритету, а Options задаёт типизированный доступ.',
      body: [
        'Конфигурация объединяет несколько провайдеров. Более поздние источники обычно переопределяют одноимённые значения предыдущих; стандартные источники включают JSON-файлы, user secrets в Development, environment variables и аргументы командной строки.',
        'Options Pattern связывает секцию с типизированным классом. IOptions<T> предоставляет фиксированное значение, IOptionsSnapshot<T> — scoped snapshot, IOptionsMonitor<T> — singleton-доступ с уведомлениями об обновлении.',
        'IOptionsSnapshot<T> нельзя внедрять в singleton/BackgroundService: это captive dependency. Для динамических настроек внутри singleton обычно используют IOptionsMonitor<T>.',
        'Проверяйте конфигурацию явно и при необходимости делайте валидацию при запуске. Source-generated options validation доступна в новых версиях .NET при соблюдении требований генератора.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Services.Configure<DatabaseOptions>(\n    builder.Configuration.GetSection("Database"));\n\napp.MapGet("/timeout", (IOptionsMonitor<DatabaseOptions> options) =>\n    Results.Ok(options.CurrentValue.CommandTimeoutSeconds));'
      },
      keyTakeaways: [
        'Порядок конфигурационных провайдеров определяет приоритет значений.',
        'IOptionsSnapshot scoped, IOptionsMonitor singleton и подходит для динамического чтения.',
        'Проверяйте критичные настройки при запуске, а не полагайтесь на значения по умолчанию.'
      ]
    },
    {
      id: 'auth-security',
      title: 'Аутентификация, авторизация и CORS',
      summary: 'Аутентификация устанавливает principal, авторизация проверяет доступ к выбранному ресурсу.',
      body: [
        'Authentication отвечает на вопрос «кто пользователь?» и формирует ClaimsPrincipal в HttpContext.User. Authorization проверяет требования, роли и политики для выбранного endpoint.',
        'JWT обычно содержит header, payload и signature. Base64url-кодирование не шифрует payload: не помещайте в claims секреты и конфиденциальные данные.',
        'Самодостаточный access token остаётся действительным до истечения срока, если приложение не проверяет отзыв. Используйте короткий срок жизни и продуманную схему refresh/revocation.',
        'CORS — политика браузера для cross-origin запросов, а не механизм аутентификации. Расположите UseCors после UseRouting и до authentication/authorization так, чтобы корректно обрабатывать endpoint metadata и preflight запросы.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'app.UseRouting();\napp.UseCors("Frontend");\napp.UseAuthentication();\napp.UseAuthorization();\n\napp.MapPost("/admin", () => TypedResults.Ok())\n   .RequireAuthorization("Admin");'
      },
      keyTakeaways: [
        'Authentication устанавливает identity; authorization решает, разрешено ли действие.',
        'JWT payload обычно лишь кодирован, но не зашифрован.',
        'CORS не заменяет auth и должен стоять в подходящем месте конвейера.'
      ]
    },
    {
      id: 'errors-contracts',
      title: 'Глобальные ошибки, Problem Details и Health Checks',
      summary: 'Единые контракты ошибок помогают клиентам обрабатывать сбои, а проверки разделяют liveness и readiness.',
      body: [
        'IExceptionHandler позволяет регистрировать специализированные обработчики; каждый возвращает true, если ошибка обработана, или false, чтобы передать её дальше. Учитывайте lifetime зарегистрированного обработчика и не захватывайте в нём scoped dependency.',
        'Problem Details стандартизирует структуру ответа об ошибке. AddProblemDetails вместе с exception/status code middleware помогают возвращать единый машиночитаемый формат.',
        'TypedResults задаёт конкретный тип результата и улучшает описание контракта endpoint.',
        'Health checks обычно разделяют liveness — процесс способен работать — и readiness — приложение готово принимать трафик с учётом зависимостей.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'builder.Services.AddProblemDetails();\nbuilder.Services.AddExceptionHandler<MyExceptionHandler>();\nbuilder.Services.AddHealthChecks();\n\napp.UseExceptionHandler();\napp.UseStatusCodePages();\napp.MapHealthChecks("/healthz");'
      },
      keyTakeaways: [
        'IExceptionHandler строит цепочку обработки и должен корректно учитывать DI lifetime.',
        'Problem Details задаёт общий формат HTTP ошибок.',
        'Разделяйте liveness процесса и readiness его зависимостей.'
      ]
    },
    {
      id: 'httpclients-background',
      title: 'IHttpClientFactory и фоновые службы',
      summary: 'Фабрика управляет исходящими HTTP-клиентами, а BackgroundService должен создавать scope для scoped работы.',
      body: [
        'IHttpClientFactory предоставляет именованные и типизированные HttpClient и управляет жизненным циклом handler-ов. Resilience handlers могут добавлять retry, timeout, circuit breaker и rate limiting; стратегии следует выбирать под идемпотентность и SLA операции.',
        'IHostedService и BackgroundService регистрируются как долгоживущие hosted-компоненты. Для scoped сервиса внутри воркера создавайте scope через IServiceScopeFactory.',
        'Пробрасывайте stoppingToken в операции и задержки, обрабатывая отмену штатного завершения. Не запускайте неподконтрольные fire-and-forget задачи из воркера.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'public sealed class OrderWorker(IServiceScopeFactory scopes) : BackgroundService\n{\n    protected override async Task ExecuteAsync(CancellationToken stoppingToken)\n    {\n        await using var scope = scopes.CreateAsyncScope();\n        var processor = scope.ServiceProvider.GetRequiredService<IProcessor>();\n        await processor.ProcessAsync(stoppingToken);\n    }\n}'
      },
      keyTakeaways: [
        'IHttpClientFactory создаёт управляемые именованные и типизированные клиенты.',
        'Hosted service — долгоживущий компонент; scoped работу выполняйте внутри явного scope.',
        'Graceful shutdown требует проброса stoppingToken по всей цепочке.'
      ]
    },
    {
      id: 'perimeter-performance',
      title: 'Периметр и производительность: rate limiting и streaming',
      summary: 'Ограничивайте конкуренцию на зависимостях и не буферизуйте большие тела без необходимости.',
      body: [
        'Resilience rate limiter ограничивает исходящую конкуренцию к зависимостям. Входящий ASP.NET Core Rate Limiting защищает endpoint от чрезмерной нагрузки и настраивается с учётом поведения клиента и политики отказа.',
        'Большие входящие тела обрабатывайте Stream или PipeReader чанками. Для крупных ответов используйте файловые/потоковые результаты, не создавая лишний массив в LOH.',
        'Для потокового JSON можно использовать асинхронное перечисление элементов. Выбирайте Response Caching, Output Caching, memory/distributed cache исходя из семантики и требований к свежести данных.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'app.MapGet("/exports/{name}", (string name) =>\n{\n    var safeName = Path.GetFileName(name);\n    var path = Path.Combine("/var/app/exports", safeName);\n    return File.Exists(path)\n        ? Results.File(path, "application/octet-stream", safeName, enableRangeProcessing: true)\n        : Results.NotFound();\n});'
      },
      keyTakeaways: [
        'Потоковая обработка снижает пиковую память для больших payload.',
        'Rate limiting ограничивает конкуренцию и защищает сервис/зависимости.',
        'Кэширование и resilience политики должны отражать требования продукта и идемпотентность.'
      ]
    }
  ],
  traps: [
    {
      question: 'Почему CORS размещают после routing и до authentication?',
      badAnswer: 'Так требует шаблон, иначе CORS middleware не запускается.',
      strongAnswer: 'Routing уже выбрал endpoint и его metadata, а CORS должен обработать cross-origin и preflight до auth-проверки, которая может отклонить OPTIONS без credentials.'
    },
    {
      question: 'Почему Captive Dependency заметен в Development, но может скрыться в Production?',
      badAnswer: 'Потому что в Production контейнер исправляет lifetime автоматически.',
      strongAnswer: 'Проверки scopes часто включены по умолчанию в Development. Явно проверяйте граф зависимостей; singleton не должен удерживать scoped DbContext.'
    },
    {
      question: 'Где convention-based middleware получает Scoped-сервис?',
      badAnswer: 'В конструкторе middleware, как у любого обычного класса.',
      strongAnswer: 'Обычный middleware обычно создаётся один раз. Scoped dependency передают параметром InvokeAsync; IMiddleware создаётся фабрикой DI на запрос и может получать её через конструктор.'
    },
    {
      question: 'Когда Dispose transient IDisposable, разрешённого из корневого provider?',
      badAnswer: 'Сразу по завершении текущего метода.',
      strongAnswer: 'Контейнер может удерживать disposable transient до завершения root provider. Создайте scope либо используйте фабрику с явным владением и Dispose.'
    },
    {
      question: 'Гарантирует ли Minimal API автоматическую проверку DataAnnotations как MVC с ApiController?',
      badAnswer: 'Да, атрибут Required всегда автоматически возвращает 400.',
      strongAnswer: 'Поведение MVC с ApiController не следует автоматически переносить на Minimal API. Для minimal endpoints настройте явную валидацию, например endpoint filter или подходящий validation pipeline.'
    },
    {
      question: 'Какой Options тип нельзя напрямую внедрять в singleton BackgroundService?',
      badAnswer: 'IOptionsMonitor, потому что он следит за изменениями.',
      strongAnswer: 'IOptionsSnapshot scoped и создаёт captive dependency при прямой инъекции в singleton. Для обновляемых настроек используйте IOptionsMonitor.'
    },
    {
      question: 'Можно ли внедрить scoped DbContext в singleton IExceptionHandler?',
      badAnswer: 'Да, обработчик вызывается только при ошибках.',
      strongAnswer: 'Lifetime важен независимо от частоты вызова. Создайте scope при необходимости либо перестройте обработчик так, чтобы не захватывать scoped dependency.'
    },
    {
      question: 'Две singleton-регистрации одного класса гарантируют один объект?',
      badAnswer: 'Да, singleton означает один экземпляр класса на приложение.',
      strongAnswer: 'Каждая регистрация может иметь собственный кэш объекта. Для разделения экземпляра зарегистрируйте конкретный тип один раз, а интерфейс разрешайте через factory из этого singleton.'
    },
    {
      question: 'Что означает маршрут /users/{id:int}, если пришёл запрос /users/abc?',
      badAnswer: 'Обязательно 400, так как значение нельзя преобразовать в int.',
      strongAnswer: 'Route constraint участвует в matching, поэтому endpoint может не совпасть и получиться 404. Выбирайте отдельно контракт маршрутизации и валидации параметра.'
    }
  ],
  labs: [
    {
      id: 'di-lifetimes',
      title: 'Captive Dependency и split Singleton registration',
      goal: 'Воспроизвести ошибочный граф DI и исправить lifetime без удержания DbContext singleton-ом.',
      steps: [
        'Зарегистрируй scoped контекст данных и singleton-сервис, который принимает его в конструкторе.',
        'Включи ValidateScopes и ValidateOnBuild, проверь обнаружение ошибки при сборке приложения.',
        'Переделай singleton так, чтобы он создавал scope через IServiceScopeFactory на каждую операцию.',
        'Зарегистрируй один singleton по конкретному типу и интерфейсный alias через factory; проверь ReferenceEquals.'
      ],
      verify: 'Неверный граф отклоняется валидатором; исправленный вариант создаёт scope и корректно освобождает зависимости.'
    },
    {
      id: 'problem-details',
      title: 'IExceptionHandler и Problem Details',
      goal: 'Возвращать единый JSON контракт для доменных ошибок и неизвестных маршрутов.',
      steps: [
        'Подключи AddProblemDetails, UseExceptionHandler и UseStatusCodePages.',
        'Добавь специализированный обработчик, который переводит выбранное доменное исключение в 404 и возвращает true.',
        'Добавь fallback для прочих ожидаемо обработанных ошибок и включи requestId в extensions.',
        'Проверь доменную ошибку, неизвестную ошибку и отсутствующий маршрут.'
      ],
      verify: 'Ответы имеют ожидаемые status и problem+json представление; обработчики передают неподдержанные исключения дальше.'
    },
    {
      id: 'cors-middleware',
      title: 'Порядок CORS и два вида Middleware',
      goal: 'Проверить preflight и разные способы получения scoped зависимости middleware.',
      steps: [
        'Создай CORS policy и защищённый endpoint; отправь OPTIONS preflight без bearer token.',
        'Сравни неправильное расположение UseCors после authorization с порядком после routing и до authentication.',
        'Создай convention-based middleware и получай scoped trace context параметром InvokeAsync.',
        'Создай IMiddleware, зарегистрируй его scoped и получай тот же тип зависимости через конструктор.'
      ],
      verify: 'Корректный preflight получает CORS headers; оба middleware видят scoped trace context текущего запроса.'
    },
    {
      id: 'options-reload',
      title: 'Сравнение IOptions, Snapshot и Monitor',
      goal: 'Проверить жизненный цикл типизированных конфигурационных представлений.',
      steps: [
        'Добавь FeatureFlagsOptions и привяжи к секции конфигурации.',
        'Сделай три scoped endpoint, читающих IOptions, IOptionsSnapshot и IOptionsMonitor.',
        'Измени appsettings.json при работающем приложении и повтори запросы.',
        'Повтори эксперимент в тесте с контролируемой конфигурацией, если провайдер поддерживает reload.'
      ],
      verify: 'Опиши, какие абстракции поддерживают новое значение и почему Snapshot нельзя внедрять в singleton.'
    }
  ]
};

export default block3;
