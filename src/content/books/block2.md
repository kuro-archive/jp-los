# Блок 2: Асинхронность, многопоточность и ThreadPool (учебник уровня Middle .NET Backend)

---

## 1. Async/await под капотом: конечный автомат, AsyncTaskMethodBuilder, Awaiter, fast-path и async void

Когда компилятор C# встречает метод с модификатором `async`, он полностью переписывает его тело в скрытую структуру-конечный автомат (`struct StateMachine : IAsyncStateMachine`), а сам исходный метод превращает в лёгкую заглушку. В этой заглушке создаётся экземпляр `StateMachine`, инициализируется построитель `AsyncTaskMethodBuilder<TResult>.Create()`, начальное состояние `m_state` выставляется в `-1`, а все параметры метода копируются в поля структуры конечного автомата. После этого вызывается `m_builder.Start(ref stateMachine)`, который синхронно запускает первый проход `MoveNext()`, и вызывающему коду возвращается `m_builder.Task`.

Внутри метода `IAsyncStateMachine.MoveNext()` компилятор разбивает код на участки по каждому оператору `await` (используя `switch (m_state)` и переходы `goto`). При первом входе (`m_state == -1`) выполнение доходит до первого `await`, у ожидаемого объекта вызывается метод `GetAwaiter()` (экземплярный или метод расширения), возвращающий структуру-связку (awaiter). Далее конечный автомат проверяет свойство `awaiter.IsCompleted` — это **синхронный fast-path**: если операция уже завершилась к этому моменту (например, данные взяты из кэша), поток не возвращается в пул, не тратит время на планирование продолжения и сразу вызывает `awaiter.GetResult()`, продолжая выполнять метод синхронно.

Если `IsCompleted` возвращает `false`, операция выполняется асинхронно. Конечный автомат сохраняет текущее состояние (`m_state = 0`, `1` и т.д.), сохраняет сам awaiter в поле структуры и вызывает `m_builder.AwaitUnsafeOnCompleted(ref awaiter, ref this)` (что под капотом передаёт делегат на `MoveNext()` в метод `OnCompleted` awaiter-а). После этого поток немедленно выходит из `MoveNext()` и возвращается вызывающему коду или в `ThreadPool` для обслуживания других запросов — при этом компилятор через специальный флаг `executeFinally` защищает блоки `finally`, чтобы они не срабатывали при временном приостановлении метода.

Когда фоновая I/O-операция или задача завершается, awaiter запускает сохранённое продолжение (`MoveNext()`). По значению `m_state` конечный автомат прыгает ровно в точку после `await`, восстанавливает awaiter из поля, вызывает `awaiter.GetResult()` (который либо возвращает результат, либо распаковывает и выбрасывает исключение) и двигается дальше. В конце метода при успехе вызывается `m_builder.SetResult(result)`, а при необработанном исключении — `m_builder.SetException(exception)`.

Особый опасный случай — `async void`. Компилятор позволяет возвращать `void` вместо `Task` только ради обработчиков событий в UI-приложениях (где сигнатура делегата требует `void`). Для `async void` не создаётся объект `Task`, поэтому вызывающий код не может ни дождаться завершения, ни перехватить ошибку через `try/catch` и `await`. Если внутри `async void` возникает необработанное исключение, сгенерированный код перехватывает его и принудительно перебрасывает в `SynchronizationContext` вызывавшего потока или в поток `ThreadPool`, что в ASP.NET Core приводит к неперехваченному исключению и падению всего рабочего процесса. Также опасно возвращать `return Task` без `async`/`await` внутри блоков `using` или `try/catch`: ресурсы освободятся через `Dispose()` ещё до завершения асинхронной задачи, что вызовет `ObjectDisposedException`, а исключения задачи не попадут в локальный `catch`.

```csharp
// Пример того, почему нельзя убирать async/await при наличии using или try/catch,
// и почему async void в бэкенде смертелен:
public class OrderReportService
{
    // ОПАСНО: без async/await MemoryStream будет закрыт до завершения CopyToAsync!
    public Task BrokenCopyAsync(Stream destination)
    {
        using var ms = new MemoryStream(new byte[] { 1, 2, 3 });
        return ms.CopyToAsync(destination); // Dispose сработает сразу при выходе из метода -> ObjectDisposedException
    }

    // ПРАВИЛЬНО: State Machine удерживает MemoryStream живым до завершения await
    public async Task SafeCopyAsync(Stream destination, CancellationToken ct)
    {
        using var ms = new MemoryStream(new byte[] { 1, 2, 3 });
        await ms.CopyToAsync(destination, ct);
    }

    // ОПАСНО в ASP.NET Core: необработанное исключение убьёт процесс
    public async void FireAndCrash()
    {
        await Task.Delay(50);
        throw new InvalidOperationException("Unhandled in async void!");
    }
}
```

**Ключевые тезисы:**
* Модификатор `async` превращает метод в `IAsyncStateMachine`, управляемую через `AsyncTaskMethodBuilder<T>`, где каждое состояние `m_state` соответствует точке `await`.
* Синхронный fast-path срабатывает, когда `awaiter.IsCompleted == true`: поток не освобождается и продолжает выполнение без переключения контекста.
* `async void` не возвращает `Task`, не ловится внешним `try/catch` и аварийно роняет серверный процесс при любом исключении.
* Нельзя убирать `async`/`await` и делать прямой `return Task` внутри `using` или `try/catch`.

---

## 2. Task, Task<T> и ValueTask<T> (IValueTaskSource): экономия аллокаций и строгие правила

`Task` и `Task<TResult>` — это ссылочные типы (классы), которые всегда аллоцируются в управляемой куче. Внутри `Task` хранится внутренняя структура состояния: `Id`, флаги выполнения (`TaskStatus`: `Created`, `WaitingForActivation`, `WaitingToRun`, `Running`, `WaitingForChildrenToComplete`, `RanToCompletion`, `Canceled`, `Faulted`), ссылка на родительскую задачу, `TaskScheduler`, `ExecutionContext`, `ManualResetEventSlim`, а также лениво создаваемое дополнительное состояние (токен отмены, список продолжений `ContinueWith`, исключения дочерних задач). В подавляющем большинстве прикладного кода используется именно `Task` / `Task<T>`.

Однако в высоконагруженных сценариях на горячем пути (hot-path), где асинхронный метод в большинстве вызовов завершается синхронно (например, чтение из кэша в памяти или буфера без сетевого I/O), постоянное выделение объектов `Task<T>` в куче создаёт серьёзное давление на сборщик мусора (Gen 0). Для решения этой проблемы в .NET введена структура `ValueTask<TResult>` — это `value type` (структура), которая в случае синхронного завершения просто оборачивает готовый результат `TResult` без единой аллокации в управляемой куче.

Когда операция действительно завершается асинхронно, `ValueTask<T>` может либо оборачивать обычный `Task<T>`, либо работать поверх пулируемого объекта `IValueTaskSource<T>`. В обычном коде использовать `ValueTask<T>` без предварительных замеров не нужно — он оправдан только там, где профилирование подтвердило проблему с аллокациями на горячем пути.

*(Примечание по источникам: в загруженных материалах подробно зафиксированы назначение `ValueTask<T>`, экономия аллокаций при синхронном завершении на hot-path и строгие запреты на повторный `await` и передачу в `Task.WhenAll`, однако внутреннее устройство интерфейса `IValueTaskSource`, а также детали блокировки на `.Result` до завершения и конкурентного вызова именно для `ValueTask` в источниках не расписаны.)*

```csharp
public class CachedPriceProvider
{
    private readonly Dictionary<int, decimal> _localCache = new() { [1] = 199.90m };

    // Горячий путь: при попадании в локальный кэш возвращается ValueTask<decimal> без аллокации Task в куче
    public ValueTask<decimal> GetPriceAsync(int skuId, CancellationToken ct)
    {
        if (_localCache.TryGetValue(skuId, out decimal price))
        {
            return ValueTask.FromResult(price);
        }

        return new ValueTask<decimal>(LoadFromDbAsync(skuId, ct));
    }

    private async Task<decimal> LoadFromDbAsync(int skuId, CancellationToken ct)
    {
        await Task.Delay(20, ct);
        return 250.00m;
    }

    public async Task ConsumeSafelyAsync(int skuId, CancellationToken ct)
    {
        // ПРАВИЛЬНО: однократный await
        decimal price = await GetPriceAsync(skuId, ct);

        // Если нужно передать в Task.WhenAll или ожидать повторно — сначала .AsTask()
        Task<decimal> asTask = GetPriceAsync(skuId, ct).AsTask();
        await Task.WhenAll(asTask, Task.Delay(10, ct));
    }
}
```

**Ключевые тезисы:**
* `Task<T>` — объект в куче с богатым внутренним состоянием, а `ValueTask<T>` — структура, не выделяющая память в куче при синхронном завершении.
* `ValueTask<T>` следует применять только на измеренном горячем пути (например, при частых попаданиях в кэш); для остального кода по умолчанию используется `Task<T>`.
* `ValueTask<T>` имеет строгие ограничения: запрещено вызывать `await` дважды для одного экземпляра и запрещено передавать его напрямую в `Task.WhenAll` (при необходимости нужно предварительно вызвать `.AsTask()`).

---

## 3. ThreadPool под капотом: очереди, work-stealing, IOCP, ThreadPool Starvation

Создание и уничтожение потока ОС — крайне дорогая операция: каждый поток получает собственный стек (от 1 МБ в пользовательском режиме, плюс стек режима ядра — 12 КБ на x86 / 24 КБ на x64), блок окружения потока (TEB) и рассылает уведомления `DLL_THREAD_ATTACH` / `DLL_THREAD_DETACH` всем загруженным нативным DLL. При большом количестве активных потоков ОС тратит процессорное время на переключение контекста (context switching), а сборщик мусора вынужден останавливать и обходить стеки большего числа потоков. Чтобы этого избежать, CLR управляет единым пулом потоков (`ThreadPool`), который арендует и переиспользует уже созданные потоки.

Внутри пула потоков для рабочих задач (worker threads) существует **глобальная очередь** и **локальные очереди** у каждого рабочего потока. Методы вроде `ThreadPool.QueueUserWorkItem` и `Timer`, а также задачи `Task`, созданные из не-пулового потока, попадают в глобальную очередь и извлекаются потоками по алгоритму **FIFO** с захватом синхронизационной блокировки. Когда же `Task` (под `TaskScheduler.Default`) создаётся уже внутри рабочего потока пула, он кладётся в **локальную очередь** этого потока, откуда извлекается по алгоритму **LIFO** вообще без блокировок (так как только владелец обращается к голове своей очереди). Если своя локальная очередь пуста, рабочий поток пытается украсть задачу (**work-stealing**) из **хвоста** чужой локальной очереди (с захватом блокировки), и только если все локальные очереди пусты, он обращается к глобальной очереди.

Для асинхронного ввода-вывода (сеть, диск с `FileOptions.Asynchronous`) в Windows CLR использует **I/O Completion Ports (IOCP)**. Поток передаёт драйверу пакет I/O-запроса (**IRP**) и немедленно возвращается в пул, не блокируясь в ожидании. Когда аппаратное устройство завершает операцию, драйвер помещает завершённый IRP в IOCP пула потоков, и свободный поток пула извлекает его по FIFO, завершая `Task` с результатом или исключением.

При запуске пул быстро доводит число рабочих потоков до значения `SetMinThreads` (по умолчанию равно числу логических CPU процесса). Далее пул работает эвристически: он отслеживает скорость завершения задач; если задачи выполняются долго, пул постепенно создаёт новые потоки, а если потоки долго простаивают, они самоуничтожаются для освобождения памяти. Ограничивать `SetMaxThreads` искусственно низкими значениями опасно — при блокировках это провоцирует мёртвую блокировку всего пула.

**ThreadPool Starvation** (голодание пула потоков) в ASP.NET Core возникает при паттерне **sync-over-async** — когда разработчик синхронно блокирует поток пула через `.Result`, `.Wait()` или `Thread.Sleep` в ожидании асинхронной операции. Поток пула перестаёт работать, ОС уведомляет пул о недогрузке CPU, и пул вынужден медленно доращивать новые потоки взамен заблокированных. Пока новых потоков нет (а число входящих запросов растёт), входящие запросы и продолжения уже запущенных задач выстраиваются в очередь и не могут выполниться, что намертво «кладет» веб-сервер под нагрузкой.

*(Примечание по источникам: в загруженных материалах подробно описаны глобальная и локальные work-stealing очереди, Windows IOCP/IRP и эвристика масштабирования потоков при блокировках, но конкретное название алгоритма **Hill Climbing** и Linux-механизм **epoll** в них не упоминаются.)*

```csharp
// Демонстрация антипаттерна sync-over-async, вызывающего ThreadPool Starvation под нагрузкой:
app.MapGet("/bad-sync-over-async", () =>
{
    // Поток ThreadPool заблокирован на .Result, но для продолжения Task.Delay нужен свободный поток пула!
    var result = GetExternalDataAsync().Result;
    return Results.Ok(result);
});

// Правильный неблокирующий вариант: поток возвращается в ThreadPool на время ожидания I/O
app.MapGet("/good-async", async (CancellationToken ct) =>
{
    var result = await GetExternalDataAsync(ct);
    return Results.Ok(result);
});

static async Task<string> GetExternalDataAsync(CancellationToken ct = default)
{
    await Task.Delay(200, ct);
    return "OK";
}
```

**Ключевые тезисы:**
* `ThreadPool` использует глобальную очередь (FIFO, с блокировкой) и локальные очереди каждого рабочего потока (LIFO, без блокировок) с механизмом work-stealing с хвоста чужой очереди.
* Асинхронный ввод-вывод в Windows опирается на IOCP и IRP: потоки не спят в ожидании диска/сети, а обслуживают другие запросы.
* Вызов `.Result` / `.Wait()` (sync-over-async) на потоке пула под нагрузкой блокирует рабочий поток, провоцирует эвристический донабор потоков с задержкой и вызывает ThreadPool Starvation.

---

## 4. SynchronizationContext, ExecutionContext и ConfigureAwait(false)

`ExecutionContext` и `SynchronizationContext` решают принципиально разные задачи. **`ExecutionContext`** — это структура данных, привязанная к каждому потоку, которая хранит параметры безопасности (стек разрешений, `Principal`, Windows Identity), настройки хоста и данные логического контекста вызова (`CallContext`). По умолчанию CLR автоматически копирует («протягивает») `ExecutionContext` исходного потока во все вспомогательные потоки пула и через границы `await`, чтобы код продолжения работал с теми же правами и контекстом пользователя. Поскольку захват и копирование `ExecutionContext` несут накладные расходы, в высокопроизводительном серверном коде иногда применяют `ExecutionContext.SuppressFlow()` и `RestoreFlow()`, если вспомогательному потоку этот контекст не нужен.

**`SynchronizationContext`** связывает модель приложения с его моделью потоков — он определяет, *на каком именно потоке* должно выполниться продолжение после `await`. В десктопных UI-фреймворках (WinForms, WPF) существует специализированный `SynchronizationContext`, который привязан к единственному UI-потоку, так как менять элементы интерфейса можно только из него. В старом ASP.NET (`.NET Framework`) также существовал `AspNetSynchronizationContext`, возвращавший продолжение в контекст конкретного HTTP-запроса (последовательно).

В современном **ASP.NET Core контекст синхронизации полностью удалён** (`SynchronizationContext.Current == null`). Поэтому любое продолжение после `await` в контроллере или Minimal API захватывается любым свободным потоком из `ThreadPool`, а контекст запроса (культура, `HttpContext`, трассировка) передаётся через механизмы уровня выполнения/HTTP без узкого горлышка `SynchronizationContext`. Из-за этого писать `.ConfigureAwait(false)` в прикладном коде контроллеров и эндпоинтов ASP.NET Core не имеет смысла.

Однако в **переиспользуемых библиотеках** общего назначения вызов `.ConfigureAwait(false)` на *каждом* `await` обязателен. Библиотека не знает, из какого приложения её вызовут (из ASP.NET Core или из WPF/WinForms). Если клиентское приложение с активным `SynchronizationContext` (например, UI-поток) вызовет асинхронный метод библиотеки и заблокирует себя через `.Result` или `.Wait()`, возникнет **классический deadlock**: главный поток ждёт завершения `Task`, а продолжение внутри метода библиотеки по захваченному `SynchronizationContext` пытается попасть обратно в этот же занятый главный поток и не может завершиться. Вызов `ConfigureAwait(false)` отключает захват `SynchronizationContext` и отправляет продолжение в обычный `ThreadPool`, разрывая цикл взаимной блокировки.

*(Примечание по источникам: работа `ExecutionContext` (включая `SuppressFlow` / `RestoreFlow`) и `SynchronizationContext` детально разобрана в источниках, однако конкретный класс `AsyncLocal<T>` в загруженных материалах не описан.)*

```csharp
// Библиотечный метод, который безопасен даже при ошибочном .Result в UI-потоке:
public async Task<string> FetchConfigLibraryAsync(HttpClient client, CancellationToken ct)
{
    // ConfigureAwait(false) обязателен на КАЖДОМ await внутри библиотеки,
    // так как любой из них может завершиться асинхронно или синхронно
    using HttpResponseMessage msg = await client
        .GetAsync("https://config.internal/settings", ct)
        .ConfigureAwait(false);

    msg.EnsureSuccessStatusCode();

    return await msg.Content
        .ReadAsStringAsync(ct)
        .ConfigureAwait(false);
}
```

**Ключевые тезисы:**
* `ExecutionContext` отвечает за «что» переносится (безопасность, идентичность), а `SynchronizationContext` — за «где» (на каком потоке) продолжится код после `await`.
* В ASP.NET Core `SynchronizationContext.Current == null`, поэтому продолжения свободно исполняются на любом потоке `ThreadPool`.
* В библиотеках нужно ставить `.ConfigureAwait(false)` на каждом `await`, чтобы не тратить ресурсы на контекст и не провоцировать deadlock при синхронном ожидании `.Result` из приложений с `SynchronizationContext`.

---

## 5. Кооперативная отмена и CancellationToken

Механизм отмены в .NET является **кооперативным**: нельзя безопасно «убить» выполняющийся поток снаружи (как это пытался делать устаревший `Thread.Abort`), вместо этого инициатор отмены и выполняемый код договариваются через связку `CancellationTokenSource` и `CancellationToken`. `CancellationTokenSource` (ссылочный тип, реализует `IDisposable`) хранит состояние отмены, а `CancellationToken` — это лёгкая структура (`value type`) с единственным приватным полем-ссылкой на свой источник.

Если операция не должна отменяться, ей передают `CancellationToken.None` (приватное поле внутри равно `null`, свойство `CanBeCanceled` возвращает `false`). Для автоматической отмены по таймауту используют конструктор `new CancellationTokenSource(TimeSpan)` или метод `CancelAfter(delay)`. Если нужно объединить несколько источников отмены (например, глобальный токен остановки приложения `stoppingToken` и таймаут конкретной операции или токен HTTP-запроса), применяют `CancellationTokenSource.CreateLinkedTokenSource(token1, token2)` — связанный источник отменится, как только сработает любой из исходных токенов.

Внутри выполняемого кода отмена проверяется двумя способами. В обычных циклах или не-`Task` операциях проверяют `token.IsCancellationRequested` и корректно выходят из цикла. Внутри `Task` и `async`-методов вызывают `token.ThrowIfCancellationRequested()`, который при отмене выбрасывает `OperationCanceledException` — это позволяет инфраструктуре `Task` отличить успешно завершившуюся задачу (`RanToCompletion`) от отменённой (`Canceled`).

Для реакции на отмену по событию (без поллинга в цикле) служит метод `token.Register(callback, state)`. Он возвращает структуру `CancellationTokenRegistration : IDisposable`: её нужно освобождать через `using` или `Dispose()`, когда операция завершилась, чтобы отвязать коллбэк от долгоживущего `CancellationTokenSource` и избежать утечки. В ASP.NET Core фреймворк автоматически предоставляет токен `HttpContext.RequestAborted` (или инжектирует его параметром `CancellationToken ct` в контроллер/эндпоинт): если клиент закрыл вкладку или оборвал соединение, токен отменяется. Сквозной проброс этого токена во все вызовы `EF Core`, `Dapper` и `HttpClient` немедленно прерывает ненужные запросы к БД и внешним API, экономя CPU, память и соединения.

```csharp
// Сквозной проброс HttpContext.RequestAborted + объединение с локальным таймаутом
app.MapGet("/orders/{id:guid}", async (
    Guid id,
    AppDbContext db,
    HttpContext httpContext,
    CancellationToken requestAborted) =>
{
    // Связываем отмену клиентского HTTP-запроса с жёстким таймаутом 3 секунды
    using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(3));
    using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(
        requestAborted, timeoutCts.Token);

    var order = await db.Orders
        .AsNoTracking()
        .FirstOrDefaultAsync(o => o.Id == id, linkedCts.Token);

    return order is not null ? Results.Ok(order) : Results.NotFound();
});
```

**Ключевые тезисы:**
* Отмена в .NET кооперативна: `CancellationTokenSource` управляет состоянием, а лёгкая структура `CancellationToken` передаётся по цепочке вызовов.
* `ThrowIfCancellationRequested()` выбрасывает `OperationCanceledException`, переводя задачу в статус `Canceled` вместо `RanToCompletion`.
* `CreateLinkedTokenSource` объединяет несколько токенов (например, `RequestAborted` + таймаут `CancelAfter`), а `CancellationTokenRegistration` нужно диспоузить после завершения.
* Сквозной проброс `CancellationToken` до БД и `HttpClient` освобождает сервер от бесполезной работы при разрыве соединения клиентом.

---

## 6. Обработка исключений и композиция задач: AggregateException, Task.WhenAll, Task.WhenAny, fire-and-forget

Когда задача (`Task`) завершается с необработанным исключением, поток пула не падает — CLR перехватывает ошибку, упаковывает её в `AggregateException` и сохраняет внутри свойства `task.Exception`, переводя задачу в статус `Faulted`. Если ожидать такую задачу синхронно через `.Wait()` или `.Result`, будет выброшен именно `AggregateException`, у которого все реальные ошибки лежат в коллекции `InnerExceptions` (а вложенные деревья от дочерних задач разворачиваются методом `.Flatten()`, либо фильтруются через `.Handle(ex => ...)`). При использовании `await task` компилятор и `TaskAwaiter.GetResult()` для удобства разработчика автоматически распаковывают и выбрасывают только **первое** внутреннее исключение, а не `AggregateException`.

Именно в этом кроется частая ловушка композиции `Task.WhenAll`: если из нескольких параллельно запущенных задач упали две или три, то `await Task.WhenAll(tasks)` выбросит только одно (первое) исключение, скрыв остальные. Чтобы получить **все** исключения, нужно сохранить возвращённую `Task.WhenAll` задачу в переменную, обернуть её `await` в `try/catch`, а внутри блока `catch` обратиться к свойству `whenAllTask.Exception?.Flatten().InnerExceptions` (или перебрать исходный список задач с проверкой `t.IsFaulted`).

Для обработки результатов по мере готовности, не дожидаясь самого медленного запроса, используют `Task.WhenAny(tasks)`. Метод возвращает первую завершившуюся задачу; в цикле её удаляют из коллекции, проверяют результат/исключение и снова вызывают `WhenAny` для оставшихся. Важно помнить, что сама по себе `WhenAny` не выбрасывает исключение упавшей задачи — исключение проявится только при `await completedTask`.

Если асинхронный метод вызвали без `await` (fire-and-forget), компилятор выдаст предупреждение, а главное — любая ошибка внутри задачи останется незамеченной. Когда такая сбойная задача с ненаблюдённым исключением (`Exception` не прочитан, `Wait`/`await` не вызваны) доживёт до сборки мусора, поток финализатора вызовет статическое событие `TaskScheduler.UnobservedTaskException`, передав туда `AggregateException`. Подписка на это событие позволяет централизованно логировать «потерянные» ошибки из фоновых задач.

```csharp
public static async Task RunParallelWithAllExceptionsAsync()
{
    var tasks = new List<Task>
    {
        Task.Run(() => throw new InvalidOperationException("Ошибка в задаче 1")),
        Task.Run(() => throw new ArgumentException("Ошибка в задаче 2")),
        Task.Delay(50)
    };

    Task whenAllTask = Task.WhenAll(tasks);
    try
    {
        await whenAllTask; // Выбросит только одно внутреннее исключение
    }
    catch (Exception)
    {
        // Достаём ВСЕ исключения через свойство Exception самой задачи Task.WhenAll
        if (whenAllTask.Exception is not null)
        {
            foreach (Exception ex in whenAllTask.Exception.Flatten().InnerExceptions)
            {
                Console.WriteLine($"Caught: {ex.GetType().Name} - {ex.Message}");
            }
        }
    }
}
```

**Ключевые тезисы:**
* `Task.Wait()` / `.Result` выбрасывают `AggregateException`, а `await` через `TaskAwaiter.GetResult()` распаковывает и бросает только первое внутреннее исключение.
* Чтобы достать все исключения из `Task.WhenAll`, нужно сохранить его возвращаемую `Task` в переменную и в `catch` прочитать `whenAllTask.Exception.Flatten().InnerExceptions`.
* `Task.WhenAny` позволяет обрабатывать задачи по мере их завершения, но исключение конкретной задачи проявится только после её собственного `await`.
* Ошибки в забытых fire-and-forget задачах попадают в `TaskScheduler.UnobservedTaskException` при сборке мусора на потоке финализатора.

---

## 7. Примитивы синхронизации: user-mode, kernel-mode, гибридные, Interlocked, volatile и барьеры памяти

Примитивы синхронизации делятся на три класса по уровню взаимодействия с операционной системой:
1. **User-mode (пользовательский режим):** используют аппаратные инструкции CPU (`Volatile`, `Interlocked`, `SpinLock` / `SpinWait`). Они работают максимально быстро, потому что ОС не переводит поток в режим ядра и `ThreadPool` не считает поток заблокированным. Обратная сторона — при конкуренции поток крутится на CPU (spinning), сжигая процессорное время, поэтому их применяют только для сверхкоротких операций.
2. **Kernel-mode (режим ядра):** обёртки над объектами ядра ОС (`WaitHandle`: `AutoResetEvent`, `ManualResetEvent`, `Semaphore`, `Mutex`). При каждом вызове поток переходит из управляемого кода в ядро ОС и обратно (в бенчмарках из книги Рихтера неконкурентный захват/освобождение `AutoResetEvent` примерно в **1107 раз медленнее** простого инкремента, тогда как `SpinLock` — лишь в ~21 раз). Однако при ожидании ОС усыпляет поток, не тратя CPU, а именованные объекты ядра позволяют синхронизировать разные процессы на одной машине.
3. **Гибридные примитивы:** сочетают оба подхода — при отсутствии конкуренции работают быстро в user-mode через `Interlocked` и короткий spin, а при реальной конкуренции откладывают создание объекта ядра и усыпляют ожидающие потоки через него (`Monitor` / `lock`, `ManualResetEventSlim`, `SemaphoreSlim`, `ReaderWriterLockSlim`, `CountdownEvent`).

Конструкция **`lock (obj)`** — синтаксический сахар поверх `Monitor.Enter(obj, ref lockTaken)` и `Monitor.Exit(obj)` в блоке `finally` (флаг `lockTaken` гарантирует, что `Exit` не вызовется, если исключение случилось до захвата). Под капотом `Monitor` использует поле `SyncBlockIndex` в заголовке объекта в куче (назначая свободный блок из нативного массива Sync Blocks CLR). Лочиться нужно строго на приватное `readonly object`-поле, а не на `this`, `typeof(...)` или строки (строки интернируются, а `this` публичен). `lock` привязан к конкретному потоку (thread ownership) и запрещён с `await` внутри: поток после `await` может оказаться другим потоком пула, что вызовет `SynchronizationLockException`.

Для асинхронного кода с `await` применяют **`SemaphoreSlim`** (обычно `new SemaphoreSlim(1, 1)`) с методом **`WaitAsync()`**, который не блокирует поток и не имеет привязки к потоку-владельцу (обязательно освобождать `Release()` в блоке `finally`). Для сценариев «много читателей, один писатель» используют **`ReaderWriterLockSlim`** с `LockRecursionPolicy.NoRecursion` (режим с рекурсией внутри держит собственный спинлок и резко замедляет работу).

На уровне памяти CLR гарантирует атомарность чтения/записи для типов размером до указателя (`Boolean`, `Char`, `Int32`, `Single`, ссылки), но на 32-битных системах `Int64`/`Double` могут страдать от *torn read*. Более того, компилятор, JIT и CPU вправе кэшировать поля в регистрах и переставлять инструкции местами, ломая многопоточный код в Release-сборках. Для защиты используют:
* **`Volatile.Write` / `Volatile.Read`** (или ключевое слово `volatile`): `Volatile.Write` создаёт барьер записи (release fence — все предыдущие записи завершаются до неё), а `Volatile.Read` — барьер чтения (acquire fence — все последующие чтения идут после неё), запрещая кэширование в регистрах.
* **`Interlocked`** (`Increment`, `Decrement`, `Exchange`, `CompareExchange`, `Add`): выполняет атомарную операцию чтения-модификации-записи и одновременно выступает **полным барьером памяти (full memory fence)** — как и любой метод `Monitor` или `WaitHandle`. На базе `Interlocked.CompareExchange` в цикле `do-while` строится паттерн оптимистичной lock-free модификации (*Interlocked Anything*).

*(Примечание по источникам: новый класс блокировки **`System.Threading.Lock` (.NET 9+)** в загруженных источниках отсутствует.)*

```csharp
// Использование SemaphoreSlim.WaitAsync для асинхронной критической секции
// и Interlocked.CompareExchange (паттерн Interlocked Anything) без блокировок
public class ConcurrencyPrimitivesDemo
{
    private readonly SemaphoreSlim _asyncLock = new(1, 1);
    private int _maxObserved;

    public async Task SafeAsyncOperationAsync(CancellationToken ct)
    {
        await _asyncLock.WaitAsync(ct);
        try
        {
            await Task.Delay(50, ct); // Безопасный await внутри асинхронной блокировки
        }
        finally
        {
            _asyncLock.Release();
        }
    }

    public int UpdateMaxLockFree(int newValue)
    {
        int current = _maxObserved, start, desired;
        do
        {
            start = current;
            desired = Math.Max(start, newValue);
            current = Interlocked.CompareExchange(ref _maxObserved, desired, start);
        } while (start != current);

        return desired;
    }
}
```

**Ключевые тезисы:**
* User-mode примитивы (`Interlocked`, `Volatile`) не усыпляют поток и не вызывают переходов в ядро, а гибридные (`Monitor`, `SemaphoreSlim`) переходят в ядро только при реальной конкуренции.
* `lock` нельзя совмещать с `await` из-за привязки к потоку; для `async`-кода используется `SemaphoreSlim.WaitAsync` с `Release()` в `finally`.
* Методы `Interlocked`, `Monitor` и `WaitHandle` создают полный барьер памяти (full memory fence), тогда как `Volatile.Write`/`Read` гарантируют упорядочивание и запрет кэширования в регистрах.

---

## 8. Современные инструменты конкурентности в .NET

*(Примечание по источникам: современные API **`System.Threading.Channels`** (`Bounded`/`Unbounded`, backpressure), **`Parallel.ForEachAsync`** (`MaxDegreeOfParallelism`) и **`PeriodicTimer`** в загруженных источниках не описаны. Ниже разобраны те инструменты конкурентности, которые детально представлены в базе знаний: потокобезопасные неблокирующие коллекции `System.Collections.Concurrent`, `BlockingCollection<T>` для Producer-Consumer, `Parallel.For`/`ForEach` и абстракция времени `TimeProvider`/`ITimer` из .NET 8.)*

Для многопоточного обмена данными без ручных блокировок в FCL предусмотрены неблокирующие коллекции в `System.Collections.Concurrent`:
* `ConcurrentQueue<T>` (FIFO) и `ConcurrentStack<T>` (LIFO) полностью **lock-free** и работают на операциях `Interlocked`.
* `ConcurrentBag<T>` создаёт мини-коллекцию для каждого потока (работает через `Interlocked`), а при нехватке элементов в своём списке ворует элемент из списка другого потока через `Monitor`.
* `ConcurrentDictionary<TKey, TValue>` использует внутри короткоживущие блокировки `Monitor` (важная особенность: его `GetEnumerator()` не делает снимок коллекции, в отличие от очереди, стека и `ConcurrentBag`).

Для классического паттерна **Producer-Consumer** с ограничением буфера (backpressure) в источниках разобрана обёртка **`BlockingCollection<T>`**, принимающая любую `IProducerConsumerCollection<T>` и параметр `boundedCapacity`. Когда буфер заполнен, производитель блокируется на `Add`, а потребитель читает элементы через `GetConsumingEnumerable(ct)` до вызова `CompleteAdding()`. Под капотом `BlockingCollection` использует два объекта `SemaphoreSlim` для блокировки производителей и потребителей (однако в серверном коде блокирующих потоков следует избегать).

Для распараллеливания CPU-bound циклов применяется класс `Parallel` (`Parallel.For`, `Parallel.ForEach`, `Parallel.Invoke`) с настройкой `ParallelOptions` (`MaxDegreeOfParallelism`, `CancellationToken`). Важная оптимизация для суммирования или агрегации — перегрузки с `localInit` и `localFinally`: каждый поток считает локальный итог без синхронизации, а в `localFinally` один раз обновляет общий счётчик через `Interlocked.Add`.

Для периодических фоновых задач в классическом .NET применяется `System.Threading.Timer` (все таймеры обслуживает один поток пула, поэтому рекомендуют ставить `period = Timeout.Infinite` и перевзводить таймер через `Change()` в конце коллбэка, чтобы избежать наложения вызовов; также важно сохранять ссылку на таймер, иначе GC его остановит). В .NET 8 для тестируемого асинхронного времени и таймеров добавлены `TimeProvider` и `ITimer` (`_timeProvider.CreateTimer(...)`), позволяющие подменять время в тестах через `FakeTimeProvider`.

```csharp
// Потребитель/производитель и агрегация с localInit/localFinally + TimeProvider (.NET 8)
using System.Collections.Concurrent;

public class ConcurrencyToolsDemo
{
    public static void RunBlockingProducerConsumer()
    {
        using var queue = new BlockingCollection<int>(new ConcurrentQueue<int>(), boundedCapacity: 100);
        Task.Run(() =>
        {
            for (int i = 0; i < 5; i++) queue.Add(i);
            queue.CompleteAdding();
        });

        foreach (int item in queue.GetConsumingEnumerable())
        {
            Console.WriteLine($"Consumed: {item}");
        }
    }

    public static long SumParallelWithoutContention(int[] numbers)
    {
        long total = 0;
        Parallel.ForEach(
            numbers,
            new ParallelOptions { MaxDegreeOfParallelism = Environment.ProcessorCount },
            () => 0L, // localInit
            (num, _, localSum) => localSum + num, // body без блокировок
            localSum => Interlocked.Add(ref total, localSum) // localFinally: 1 Interlocked на поток
        );
        return total;
    }
}
```

**Ключевые тезисы:**
* `ConcurrentQueue`/`ConcurrentStack` работают lock-free на `Interlocked`, а `ConcurrentDictionary` использует короткие `Monitor` и не делает snapshot при `foreach`.
* `Parallel.For`/`ForEach` с `localInit` и `localFinally` позволяют агрегировать результаты без конкуренции на каждой итерации.
* В .NET 8 для периодических операций и тестируемости введена абстракция `TimeProvider` / `ITimer`.
* Темы `System.Threading.Channels`, `Parallel.ForEachAsync` и `PeriodicTimer` в текущих загруженных источниках не представлены.

---

## 9. Диагностика многопоточных проблем в проде: dotnet-counters и dotnet-dump

Диагностика проблем производительности, зависаний и нехватки потоков в продакшн-среде .NET строится на сборе телеметрии в реальном времени через CLI-утилиты `dotnet-counters`, `dotnet-trace` и снятии дампов памяти через `dotnet-dump`.

На первом этапе находят PID процесса командой `dotnet-counters ps` и запускают живой мониторинг: `dotnet-counters monitor --refresh-interval 1 -p <PID>`. В выводе секции `[System.Runtime]` ключевыми индикаторами многопоточных проблем являются:
* **`dotnet.thread_pool.queue.length`** — длина очереди ожидающих элементов в пуле потоков. Если очередь стабильно растёт и не разгребается, а `dotnet.thread_pool.thread.count` увеличивается, но работа стоит — это явный признак **ThreadPool Starvation** (потоки заблокированы на `.Result`/синхронном I/O).
* **`dotnet.monitor.lock_contentions`** — счётчик конкуренции на блокировках `Monitor` (`lock`). Быстрый рост этого счётчика при низком CPU указывает на то, что потоки массово упираются в общую блокировку или дедлок.
* **`dotnet.process.cpu.time`** и **`dotnet.process.cpu.count`** — сопоставление реального потребления CPU ядрами. При **100% CPU** потоки активно выполняют вычисления (например, бесконечный цикл, тяжёлый парсинг или спинлок), а очередь пула может расти из-за нехватки вычислительных ресурсов; при **дедлоке** или **ThreadPool Starvation** (на I/O или локах) загрузка CPU часто падает почти до нуля, хотя запросы перестают отвечать и `thread_pool.queue.length` / `lock_contentions` растут.

Для детального анализа стеков и блокировок используют `dotnet-trace` (собирает профиль в формате `speedscope`, выявляя ThreadPool Starvation и горячие участки CPU) и `dotnet-dump collect -p <PID> --type Full` (после снятия дампа контейнер на проде можно сразу перезапустить для восстановления сервиса, а дамп анализировать локально через `dotnet-dump analyze <файл>`).

*(Примечание по источникам: в загруженных материалах подробно приведены команды `dotnet-counters ps/monitor` (со счётчиками `thread_pool.queue.length`, `thread_pool.thread.count`, `monitor.lock_contentions`, `process.cpu.time`), `dotnet-trace` (speedscope) и `dotnet-dump collect` / `analyze` с SOS-командами `dumpheap` и `gcroot`, а также упоминание окна Parallel Stacks в Visual Studio для отладки дедлоков. Конкретные SOS-команды `clrthreads`, `parallelstacks` и `syncblk` в загруженных источниках не описаны.)*

```bash
# 1. Найти PID процесса .NET
dotnet-counters ps

# 2. Мониторинг метрик пула потоков, блокировок и CPU в реальном времени (интервал 1 сек)
dotnet-counters monitor --refresh-interval 1 -p 4807

# 3. Собрать полный дамп памяти и состояния потоков для оффлайн-анализа
dotnet-dump collect -p 4807 --type Full

# 4. Открыть дамп в интерактивном анализаторе SOS
dotnet-dump analyze ./core_20261205_032300
```

**Ключевые тезисы:**
* `dotnet-counters monitor` позволяет за секунды развести 100% CPU (высокий `cpu.time`), lock contention (рост `dotnet.monitor.lock_contentions`) и ThreadPool Starvation (растущий `dotnet.thread_pool.queue.length` при росте `thread.count`).
* Профилирование `dotnet-trace` (speedscope) помогает локализовать конкретные методы, вызывающие блокировки пула потоков или избыточный CPU-оверхед.
* `dotnet-dump collect` снимает снимок процесса, позволяя мгновенно перезапустить под в продакшене и спокойно разобрать проблему локально.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Я написал в контроллере ASP.NET Core `await service.GetDataAsync().ConfigureAwait(false);` — это ускорит наш сервис?*
   * **Слабый ответ джуна:** «Да, конечно, `ConfigureAwait(false)` всегда ускоряет любой асинхронный код и защищает от дедлоков».
   * **Сильный ответ мидла:** «Нет, в самом ASP.NET Core `SynchronizationContext.Current` равен `null`, поэтому продолжения и так уходят в свободный поток `ThreadPool`. `ConfigureAwait(false)` здесь бесполезен, но он обязателен в переиспользуемых библиотеках, чтобы не зависеть от контекста вызывающего приложения (например, UI-потока)».

2. **Вопрос:** *Метод помечен как `async Task<int>`, но внутри на первой же строчке срабатывает `if (cache.TryGet(id, out var val)) return val;`. Будет ли переключение потока и захват нового потока из пула?*
   * **Слабый ответ джуна:** «Да, любой `async`-метод всегда запускается в отдельном потоке `ThreadPool`».
   * **Сильный ответ мидла:** «Переключения потока не будет: метод выполнится полностью синхронно на вызывающем потоке. А вот если этот метод вызывается на горячем пути тысячи раз в секунду и почти всегда попадает в кэш, стоит заменить возвращаемый тип `Task<int>` на `ValueTask<int>` (убрав `async` для синхронной ветки), чтобы не аллоцировать объект `Task<int>` в куче».

3. **Вопрос:** *Почему нельзя сделать `await` внутри блока `lock (obj)` и что произойдёт, если схитрить и заменить `lock` на пару `Monitor.Enter` / `Monitor.Exit`?*
   * **Слабый ответ джуна:** «Потому что `lock` нельзя использовать в асинхронных методах — это запрещено синтаксисом C#».
   * **Сильный ответ мидла:** «`Monitor` (`lock`) имеет привязку к потоку-владельцу (thread affinity). Код до `await` может исполниться на одном потоке пула, а код после `await` — на другом. В `lock` компилятор сразу выдаст ошибку, а при ручном `Monitor.Enter` / `Monitor.Exit` код скомпилируется, но `Monitor.Exit` на чужом потоке выбросит `SynchronizationLockException`. Для асинхронного кода нужен `SemaphoreSlim.WaitAsync()`».

4. **Вопрос:** *В чём разница между `Broken()` и `Working()`?*
   ```csharp
   public Task Broken() { using var s = new MemoryStream(); return s.CopyToAsync(Stream.Null); }
   public async Task Working() { using var s = new MemoryStream(); await s.CopyToAsync(Stream.Null); }
   ```
   * **Слабый ответ джуна:** «Разницы нет, оба возвращают `Task`, только первый вариант чуть быстрее без лишнего `await`».
   * **Сильный ответ мидла:** «В `Broken()` не создаётся конечный автомат, поэтому метод сразу запускает `CopyToAsync` и выходит, вызывая `s.Dispose()` до завершения асинхронного копирования — это приведёт к `ObjectDisposedException`. В `Working()` компилятор разворачивает конечный автомат, который удержит `MemoryStream` живым до завершения `await`».

5. **Вопрос:** *Мы запустили три задачи через `Task.WhenAll(t1, t2, t3)`. Упали `t1` и `t2`. Что поймает блок `catch (Exception ex)`?*
   * **Слабый ответ джуна:** «Поймает `AggregateException` со всеми ошибками сразу».
   * **Сильный ответ мидла:** «`await Task.WhenAll` распакует и выбросит только одно (первое) исключение, поэтому в `ex` мы потеряем вторую ошибку. Чтобы достать все исключения, нужно сохранить задачу, возвращаемую `Task.WhenAll`, в переменную `var all = Task.WhenAll(...)`, сделать `await all`, а в `catch` прочитать `all.Exception.Flatten().InnerExceptions`».

6. **Вопрос:** *Зачем в проекте, где 100 потоков постоянно читают справочник, менять `lock` на `ReaderWriterLockSlim` — и какую настройку ему обязательно передать в конструктор?*
   * **Слабый ответ джуна:** «Чтобы читатели не ждали друг друга; конструктор можно вызывать без параметров».
   * **Сильный ответ мидла:** «`ReaderWriterLockSlim` позволяет множеству потоков-читателей работать параллельно, блокируя их только при появлении писателя. В конструктор важно передавать `LockRecursionPolicy.NoRecursion` (что и стоит по умолчанию, но лучше явно контролировать): включение поддержки рекурсии заставляет замок отслеживать все потоки-читатели через внутренний спинлок, что сильно бьёт по производительности».

7. **Вопрос:** *Почему нельзя вызывать `GC.SuppressFlow()` или игнорировать проброс `CancellationToken` в API-контроллере?*
   * **Слабый ответ джуна:** «Без `CancellationToken` просто будет предупреждение компилятора, а на работу сервера это не влияет».
   * **Сильный ответ мидла:** «Если клиент оборвал соединение, `HttpContext.RequestAborted` переходит в отменённое состояние. Без сквозного проброса токена в EF Core, Dapper и `HttpClient` сервер продолжит выполнять тяжёлый SQL или внешний запрос впустую, сжигая CPU и удерживая соединения с БД».

8. **Вопрос:** *Что будет в продакшене ASP.NET Core, если внутри `BackgroundService` вызвать метод `async void ProcessMessage()`, и там упадёт `NullReferenceException`?*
   * **Слабый ответ джуна:** «Фоновая задача просто завершится с ошибкой, а веб-сервер продолжит работать как обычно».
   * **Сильный ответ мидла:** «У `async void` нет объекта `Task`, куда можно сохранить исключение. Сгенерированный код перебросит `NullReferenceException` прямо в поток `ThreadPool`, оно станет неперехваченным исключением уровня процесса (`UnhandledException`), и весь процесс ASP.NET Core аварийно завершится».

9. **Вопрос:** *Почему под нагрузкой 300 RPS веб-сервис на 4 ядрах внезапно «замирает» (CPU около 5%, ответы висят по 10 секунд), хотя в коде нет явного `lock`?*
   * **Слабый ответ джуна:** «Скорее всего, серверу не хватает оперативной памяти или упала сеть».
   * **Сильный ответ мидла:** «Классическая картина ThreadPool Starvation из-за sync-over-async (где-то в цепочке вызовов стоит `.Result` или `.Wait()` на I/O-задаче). Все рабочие потоки пула заблокировались в ожидании, пул доращивает новые потоки с задержкой, а в `dotnet-counters` будет видно стремительный рост `dotnet.thread_pool.queue.length` при низком CPU».

---

## Практические лабораторные работы

### Лаба 1: Потери исключений в `Task.WhenAll` и спасение через `.Exception`
1. Создай консольное приложение и запусти 3 задачи через `Task.WhenAll`, где две из них с разной задержкой (`10 ms` и `30 ms`) выбрасывают разные исключения (`InvalidOperationException` и `ArgumentException`).
2. Сначала поймай ошибку просто через `try { await Task.WhenAll(t1, t2, t3); } catch (Exception ex)` и выведи тип `ex`.
3. Затем сохрани `Task all = Task.WhenAll(t1, t2, t3);`, сделай `await all;` и в `catch` выведи все типы из `all.Exception?.Flatten().InnerExceptions`.
4. **Критерий проверки:** В первом случае в консоль выводится только одно исключение, во втором — оба (`InvalidOperationException` и `ArgumentException`).

### Лаба 2: Воспроизведение и устранение ThreadPool Starvation через `dotnet-counters`
1. Создай минимальный ASP.NET Core Web API с двумя эндпоинтами: `/starve` (вызывает `Task.Delay(500).Wait()`) и `/healthy` (вызывает `await Task.Delay(500, ct)`).
2. Запусти приложение, найди его PID через `dotnet-counters ps` и открой мониторинг `dotnet-counters monitor --refresh-interval 1 -p <PID>`.
3. Нагрузи по очереди `/starve` и `/healthy` серией из 100–200 одновременных запросов (например, параллельным циклом из отдельного консольного скрипта).
4. **Критерий проверки:** На `/starve` счётчики `dotnet.thread_pool.queue.length` и `dotnet.thread_pool.thread.count` резко подскакивают вверх, а время ответа деградирует; на `/healthy` очередь остаётся около `0`, а число потоков пула не раздувается.

### Лаба 3: Асинхронная блокировка `SemaphoreSlim` vs ошибка в `Monitor`
1. Напиши метод с критической секцией на `Monitor.Enter` / `Monitor.Exit` (без `lock`), внутри которого вызывается `await Task.Delay(50)`. Запусти его.
2. Перепиши ту же критическую секцию на `SemaphoreSlim(1, 1)` с `await _semaphore.WaitAsync(ct)` и `_semaphore.Release()` в `finally`, и проверь в 20 параллельных задачах инкремент общего счётчика.
3. **Критерий проверки:** Вариант с `Monitor` выбрасывает `SynchronizationLockException` при выходе на другом потоке пула после `await`, а вариант с `SemaphoreSlim` стабильно выдаёт точное итоговое значение счётчика `20` без исключений.

### Лаба 4: Сквозная кооперативная отмена (`CreateLinkedTokenSource` + `RequestAborted`)
1. Создай эндпоинт `/slow-work`, который принимает `CancellationToken ct`, связывает его с 2-секундным таймаутом через `CancellationTokenSource.CreateLinkedTokenSource(ct, timeoutCts.Token)` и запускает цикл из 10 шагов с `await Task.Delay(500, linkedCts.Token)`.
2. Протестируй два сценария: 1) дождись срабатывания таймаута (2 сек); 2) отправь запрос и оборви его со стороны клиента через 300 мс (Ctrl+C в `curl`).
3. **Критерий проверки:** В логах сервера в обоих случаях цикл немедленно прерывается с `OperationCanceledException` (а не дорабатывает все 5 секунд вхолостую), фиксируя причину отмены.