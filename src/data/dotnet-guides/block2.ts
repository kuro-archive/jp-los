import type { DotnetBlockGuide } from './types';

const block2: DotnetBlockGuide = {
  blockId: '2',
  title: 'Асинхронность, многопоточность и ThreadPool',
  ready: true,
  sections: [
    {
      id: 'async-state-machine',
      title: 'Async/await под капотом: конечный автомат, awaiter и fast-path',
      summary: 'Компилятор строит state machine, которая сохраняет состояние метода на границе незавершённого await.',
      body: [
        'Метод async компилируется в конечный автомат IAsyncStateMachine и builder, который возвращает Task или Task<T>. MoveNext выполняет метод до первого незавершённого await.',
        'У awaiter проверяется IsCompleted. Если операция завершена, GetResult выполняется синхронно без постановки continuation в очередь. Это fast-path: наличие async само по себе не означает запуск на новом потоке.',
        'Если awaiter ещё не завершён, состояние и awaiter сохраняются, регистрируется продолжение, а текущий проход выходит. После завершения операции continuation возобновляет MoveNext; результат извлекается через GetResult, который также повторно выбрасывает ошибку или отмену.',
        'async void оставляйте для обработчиков событий, которым требуется void-сигнатура. Для прикладного и фонового кода возвращайте Task/Task<T>, чтобы вызывающая сторона могла дождаться завершения и наблюдать исключения.',
        'Нельзя бездумно удалять await из области using или try/catch: return Task может выйти из метода и выполнить Dispose до завершения операции, а локальный catch не перехватит позднее исключение.'
      ],
      code: {
        lang: 'csharp',
        caption: 'Ожидание удерживает ресурс до завершения асинхронной операции',
        snippet: 'public async Task CopyAsync(Stream destination, CancellationToken ct)\n{\n    using var source = new MemoryStream(new byte[] { 1, 2, 3 });\n    await source.CopyToAsync(destination, ct);\n}'
      },
      keyTakeaways: [
        'async не создаёт отдельный поток; продолжение нужно только если awaiter не завершён.',
        'Fast-path позволяет выполнить async-метод синхронно до конца.',
        'Предпочитайте Task/Task<T>; async void усложняет контроль завершения и ошибок.'
      ]
    },
    {
      id: 'task-valuetask',
      title: 'Task, Task<T> и ValueTask<T>',
      summary: 'Выбор между обычным объектом задачи и value-type обёрткой для измеренного горячего пути.',
      body: [
        'Task и Task<T> — стандартные типы для асинхронных операций. Они позволяют многократно ожидать операцию, передавать её в композиционные API и хранить состояние завершения.',
        'ValueTask<T> может вернуть синхронно полученный результат без создания отдельного Task<T>. Для незавершённой операции он может оборачивать Task<T> или источник IValueTaskSource<T>.',
        'ValueTask<T> не является универсальной заменой Task<T>: усложняет композицию и имеет ограничения использования. Обычно один экземпляр ожидают один раз; для повторного ожидания или Task.WhenAll преобразуют через AsTask(). Применяйте после измерений на горячем пути.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'public ValueTask<decimal> GetPriceAsync(int id)\n{\n    if (_cache.TryGetValue(id, out var price))\n        return ValueTask.FromResult(price);\n\n    return new ValueTask<decimal>(LoadFromStoreAsync(id));\n}'
      },
      keyTakeaways: [
        'Task — безопасный выбор по умолчанию для прикладного кода.',
        'ValueTask может убрать аллокацию при частом синхронном завершении, но усложняет потребление.',
        'Для WhenAll и повторного ожидания используйте AsTask(), если это действительно нужно.'
      ]
    },
    {
      id: 'threadpool',
      title: 'ThreadPool: очереди, work-stealing и starvation',
      summary: 'Пул переиспользует потоки для делегатов и продолжений; синхронные блокировки могут исчерпать его рабочие потоки.',
      body: [
        'ThreadPool повторно использует рабочие потоки, чтобы не создавать поток ОС для каждой короткой операции. Реализация использует глобальные и локальные очереди; рабочие потоки могут забирать задачи друг у друга (work-stealing). Детали алгоритма могут меняться между версиями рантайма.',
        'Асинхронный I/O обычно не требует отдельного заблокированного worker thread на всё время ожидания. На Windows completion-механизм сообщает о завершении операции, после чего продолжение может быть выполнено доступным потоком.',
        'ThreadPool starvation возникает, когда worker threads надолго заблокированы, например на .Result, .Wait(), Thread.Sleep или синхронном I/O, а очередь задач продолжает расти. Пул добавляет потоки с эвристической задержкой; под нагрузкой это проявляется ростом очереди и латентности.',
        'Не исправляйте starvation искусственным увеличением минимального числа потоков без диагностики первопричины. Не блокируйте поток, который должен обслуживать другие запросы или continuation.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'app.MapGet("/healthy", async (CancellationToken ct) =>\n{\n    await Task.Delay(200, ct);\n    return Results.Ok("done");\n});\n\n// Избегайте sync-over-async: GetDataAsync().Result'
      },
      keyTakeaways: [
        'ThreadPool повторно использует потоки и адаптирует их число под работу.',
        'Асинхронное ожидание I/O освобождает worker thread до готовности продолжения.',
        'Растущая очередь при заблокированных потоках указывает на возможный starvation.'
      ]
    },
    {
      id: 'contexts',
      title: 'SynchronizationContext, ExecutionContext и ConfigureAwait(false)',
      summary: 'Контекст продолжения и логический контекст выполнения — разные механизмы.',
      body: [
        'SynchronizationContext определяет, куда отправить continuation. UI-приложения обычно возвращают продолжение в UI-контекст, чтобы безопасно обновить интерфейс.',
        'ExecutionContext переносит логические данные выполнения, включая контекст безопасности и значения AsyncLocal<T>. Его не следует путать с выбором потока или SynchronizationContext.',
        'В ASP.NET Core SynchronizationContext обычно отсутствует, поэтому ConfigureAwait(false) в коде endpoint обычно не меняет поведение продолжения. Библиотека общего назначения может применять ConfigureAwait(false), чтобы не зависеть от контекста вызывающего приложения.',
        'Синхронное ожидание .Result на UI-потоке может привести к deadlock, если continuation ожидает возврата в занятый UI-контекст. Предпочитайте await по всей цепочке вызовов.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'public async Task<string> FetchAsync(HttpClient client, CancellationToken ct)\n{\n    using var response = await client.GetAsync("/settings", ct)\n        .ConfigureAwait(false);\n    response.EnsureSuccessStatusCode();\n    return await response.Content.ReadAsStringAsync(ct)\n        .ConfigureAwait(false);\n}'
      },
      keyTakeaways: [
        'SynchronizationContext влияет на место продолжения; ExecutionContext переносит логические данные.',
        'ASP.NET Core обычно не имеет SynchronizationContext для возврата на конкретный поток.',
        'Не блокируйте UI-поток на Task.Result; в библиотечном коде осознанно задавайте политику await.'
      ]
    },
    {
      id: 'cancellation',
      title: 'Кооперативная отмена и CancellationToken',
      summary: 'Отмена — договор между вызывающим кодом и операцией, а не принудительное убийство потока.',
      body: [
        'CancellationTokenSource инициирует отмену, а CancellationToken передаётся операции. Исполняемый код сам проверяет токен или вызывает ThrowIfCancellationRequested.',
        'CancellationToken.None означает, что токен не может быть отменён. Для объединения request-aborted token и таймаута используют CreateLinkedTokenSource; источник нужно Dispose.',
        'В ASP.NET Core параметр CancellationToken обычно связан с отменой HTTP-запроса. Передавайте его в EF Core, HttpClient и остальные поддерживающие отмену вызовы, чтобы не продолжать работу после ухода клиента.',
        'CancellationTokenRegistration, возвращаемый Register, нужно освобождать по завершении регистрации, чтобы долгоживущий источник не удерживал callback и его состояние.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));\nusing var linked = CancellationTokenSource.CreateLinkedTokenSource(requestAborted, timeout.Token);\n\nvar order = await db.Orders\n    .AsNoTracking()\n    .FirstOrDefaultAsync(x => x.Id == id, linked.Token);'
      },
      keyTakeaways: [
        'Отмена кооперативна: каждый слой должен принять и передать токен дальше.',
        'Linked token source объединяет несколько причин отмены и требует Dispose.',
        'RequestAborted позволяет прекратить ненужную работу после разрыва HTTP-соединения.'
      ]
    },
    {
      id: 'exceptions-composition',
      title: 'Исключения, WhenAll, WhenAny и fire-and-forget',
      summary: 'Ожидайте задачи, наблюдайте ошибки и отдельно собирайте все исключения параллельной группы.',
      body: [
        'Ошибки задачи хранятся в её состоянии. await обычно выбрасывает одно исходное исключение; синхронные Wait и Result обычно оборачивают его в AggregateException.',
        'Task.WhenAll завершается после всех переданных задач. Чтобы прочитать все исключения, сохраните возвращённую задачу и после завершения проверьте её Exception.InnerExceptions или Flatten().InnerExceptions.',
        'Task.WhenAny возвращает первую завершившуюся задачу, но не извлекает из неё ошибку: затем нужно await-нуть именно возвращённую задачу.',
        'Fire-and-forget лишает вызывающий код обычного способа дождаться задачи и обработать её исключение. Для фоновой работы используйте контролируемую очередь/BackgroundService и логирование ошибок.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'Task all = Task.WhenAll(tasks);\ntry\n{\n    await all;\n}\ncatch\n{\n    foreach (var error in all.Exception?.Flatten().InnerExceptions ?? [])\n        logger.LogError(error, "Parallel operation failed");\n}'
      },
      keyTakeaways: [
        'await Task.WhenAll может показать одно исключение; задача WhenAll сохраняет всю группу.',
        'После WhenAny отдельно await-ните вернувшуюся задачу.',
        'Не оставляйте фоновые задачи без владельца, наблюдения ошибок и корректной остановки.'
      ]
    },
    {
      id: 'sync-primitives',
      title: 'Примитивы синхронизации и барьеры памяти',
      summary: 'Выбирайте атомарные операции, блокировки и семафоры по характеру критической секции.',
      body: [
        'Interlocked выполняет атомарные операции чтения-модификации-записи. Volatile задаёт ограничения порядка чтения и записи; ни один из этих механизмов сам по себе не заменяет блокировку произвольной последовательности операций.',
        'Monitor и lock — синхронные блокировки с владением потоком. Не удерживайте их через await; для асинхронной критической секции используйте SemaphoreSlim.WaitAsync и Release в finally.',
        'Kernel wait handles могут усыпить поток; гибридные примитивы пытаются сначала обойтись быстрым пользовательским путём. SpinWait годится только для очень коротких ожиданий.',
        'Для многих читателей и редких писателей можно рассмотреть ReaderWriterLockSlim после измерения. LockRecursionPolicy.NoRecursion — безопасный обычный выбор; рекурсивные блокировки усложняют рассуждение.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'private readonly SemaphoreSlim _gate = new(1, 1);\n\npublic async Task UpdateAsync(CancellationToken ct)\n{\n    await _gate.WaitAsync(ct);\n    try { await UpdateStateAsync(ct); }\n    finally { _gate.Release(); }\n}'
      },
      keyTakeaways: [
        'lock/Monitor не подходят для удержания критической секции через await.',
        'SemaphoreSlim.WaitAsync поддерживает асинхронное ожидание; Release должен быть в finally.',
        'Interlocked атомарен для конкретной операции, но не делает произвольный составной код потокобезопасным.'
      ]
    },
    {
      id: 'concurrency-tools',
      title: 'Concurrent collections, BlockingCollection, Parallel и время',
      summary: 'Готовые инструменты для конкурентного доступа, CPU-bound циклов и тестируемых таймеров.',
      body: [
        'ConcurrentQueue<T>, ConcurrentStack<T>, ConcurrentBag<T> и ConcurrentDictionary<TKey,TValue> дают разные модели конкурентного доступа. Не предполагайте, что все они lock-free или что перечисление всегда возвращает snapshot.',
        'BlockingCollection<T> добавляет ограниченную ёмкость и блокирующее ожидание поверх producer-consumer коллекции. Для асинхронных серверных конвейеров отдельно оценивайте необходимость блокировать поток.',
        'Parallel.For и Parallel.ForEach предназначены для CPU-bound работы. Для агрегации используйте локальные аккумуляторы и объединяйте результаты, а степень параллелизма ограничивайте по нагрузке.',
        'TimeProvider и ITimer в современных .NET позволяют отвязать код таймеров от системных часов и тестировать время с управляемым провайдером.'
      ],
      code: {
        lang: 'csharp',
        snippet: 'long total = 0;\nParallel.ForEach(\n    values,\n    () => 0L,\n    (value, _, local) => local + value,\n    local => Interlocked.Add(ref total, local));'
      },
      keyTakeaways: [
        'Выбирайте коллекцию по нужным гарантиям конкурентности и порядку.',
        'Parallel API предназначены прежде всего для CPU-bound задач.',
        'TimeProvider упрощает детерминированное тестирование работы со временем.'
      ]
    },
    {
      id: 'thread-diagnostics',
      title: 'Диагностика ThreadPool и многопоточных проблем',
      summary: 'Сопоставьте очередь пула, число потоков, contention и загрузку CPU.',
      body: [
        'dotnet-counters позволяет наблюдать runtime-метрики процесса. Для starvation важны очередь ThreadPool, число потоков и скорость обработки; имена конкретных counters зависят от версии runtime.',
        'Рост очереди и числа потоков при низком CPU может указывать на заблокированные worker threads. Высокий CPU при растущей задержке скорее требует поиска горячих вычислений или спин-ожиданий.',
        'dotnet-trace помогает исследовать активность и горячие стеки; dotnet-dump collect и анализ дампа полезны при зависаниях и блокировках. Диагностические признаки нужно проверять вместе с трассировкой и нагрузкой.'
      ],
      code: {
        lang: 'bash',
        snippet: 'dotnet-counters ps\ndotnet-counters monitor --refresh-interval 1 -p <PID>\ndotnet-trace collect -p <PID>\ndotnet-dump collect -p <PID>\ndotnet-dump analyze <dump-file>'
      },
      keyTakeaways: [
        'Метрики очереди, thread count, contention и CPU помогают различать starvation, блокировки и CPU-bound.',
        'Снимайте трассу или дамп до изменения конфигурации пула.',
        'Ищите синхронное ожидание в цепочке I/O и корректно передавайте отмену.'
      ]
    }
  ],
  traps: [
    {
      question: 'Любой async-метод всегда запускается на новом потоке ThreadPool?',
      badAnswer: 'Да, модификатор async означает фоновый поток.',
      strongAnswer: 'Нет. Метод начинается синхронно на вызывающем потоке. Если awaiter уже завершён, fast-path может выполнить метод целиком синхронно.'
    },
    {
      question: 'Можно ли заменить async/await на прямой return task внутри using?',
      badAnswer: 'Да, это только убирает лишний state machine и всегда безопасно.',
      strongAnswer: 'Нет, Dispose может выполниться сразу при выходе из метода, пока операция ещё читает ресурс. Оставьте await внутри области жизни ресурса или явно управляйте его временем жизни.'
    },
    {
      question: 'Почему нельзя возвращать async void из фоновой операции?',
      badAnswer: 'Потому что void медленнее Task.',
      strongAnswer: 'Вызывающий код не может await-нуть работу и обычным способом наблюдать ошибку. Возвращайте Task и передавайте его контролируемому владельцу фоновой работы.'
    },
    {
      question: 'Стоит ли всегда заменять Task<T> на ValueTask<T>?',
      badAnswer: 'Да, ValueTask — struct и поэтому всегда быстрее.',
      strongAnswer: 'Нет. ValueTask полезен для измеренного пути с частым синхронным завершением, но усложняет композицию и ограничивает повторное потребление.'
    },
    {
      question: 'Ускорит ли ConfigureAwait(false) endpoint в ASP.NET Core?',
      badAnswer: 'Да, он всегда переключает continuation на более быстрый поток.',
      strongAnswer: 'В ASP.NET Core обычно нет SynchronizationContext, который нужно обходить. В библиотеке общего назначения ConfigureAwait(false) может быть важен, если нельзя зависеть от контекста клиента.'
    },
    {
      question: 'Как прекратить работу, если клиент оборвал HTTP-запрос?',
      badAnswer: 'Проверять соединение вручную только в endpoint.',
      strongAnswer: 'Передавать RequestAborted/CancellationToken сквозь все поддерживающие отмену операции, включая запросы к БД и HttpClient.'
    },
    {
      question: 'Что даст await Task.WhenAll, если упали несколько задач?',
      badAnswer: 'В catch всегда приходит AggregateException со всеми ошибками.',
      strongAnswer: 'await обычно выбрасывает одно исходное исключение. Сохраните Task.WhenAll и в catch исследуйте её Exception.Flatten().InnerExceptions.'
    },
    {
      question: 'Можно ли безопасно держать lock через await?',
      badAnswer: 'Да, lock просто ждёт завершения задачи.',
      strongAnswer: 'Monitor привязан к потоку-владельцу, а continuation может продолжиться на другом потоке. Для асинхронной критической секции используйте SemaphoreSlim.WaitAsync и Release в finally.'
    },
    {
      question: 'CPU низкий, очередь ThreadPool растёт, запросы зависают — что проверить?',
      badAnswer: 'Сразу увеличить максимальное число потоков.',
      strongAnswer: 'Проверьте sync-over-async, синхронный I/O и блокировки worker threads через counters и трассу. Увеличение потоков без устранения причины может только усугубить проблему.'
    }
  ],
  labs: [
    {
      id: 'whenall-errors',
      title: 'Все ошибки из Task.WhenAll',
      goal: 'Проверить разницу между исключением, выброшенным await, и списком ошибок завершённой задачи.',
      steps: [
        'Создай три задачи: две завершаются с разными исключениями после разных задержек, одна завершается успешно.',
        'Поймай ошибку при await Task.WhenAll и запиши её тип.',
        'Сохрани саму задачу WhenAll и в catch выведи Flatten().InnerExceptions.'
      ],
      verify: 'Покажи, что задача WhenAll сохраняет оба исключения, и объясни разницу между await и AggregateException.'
    },
    {
      id: 'threadpool-starvation',
      title: 'Наблюдение ThreadPool starvation',
      goal: 'Сравнить блокирующее ожидание с неблокирующим async endpoint под параллельной нагрузкой.',
      steps: [
        'Создай локальный Web API с вариантом, блокирующим поток на Task.Delay(...).Wait(), и async вариантом с await Task.Delay(..., ct).',
        'Собери метрики dotnet-counters до, во время и после серии параллельных запросов.',
        'Сравни latency, очередь ThreadPool, число потоков и загрузку CPU для обоих вариантов.'
      ],
      verify: 'Объясни наблюдаемые различия и укажи, почему async I/O сам по себе не требует выделенного потока ожидания.'
    },
    {
      id: 'async-lock',
      title: 'Асинхронная критическая секция',
      goal: 'Защитить общий счётчик от конкурентного доступа без блокировки потока на время await.',
      steps: [
        'Реализуй воспроизводящий проблему вариант с Monitor Enter/Exit вокруг асинхронной работы и исследуй thread affinity.',
        'Перепиши защиту через SemaphoreSlim(1, 1), WaitAsync и Release в finally.',
        'Запусти 20 конкурентных операций с инкрементом и проверь итоговое значение.'
      ],
      verify: 'Счётчик равен 20, семафор освобождается даже при исключении, а ожидание не блокирует worker thread.'
    },
    {
      id: 'linked-cancellation',
      title: 'Сквозная отмена HTTP-запроса и таймаута',
      goal: 'Сделать долгую работу отменяемой как по RequestAborted, так и по локальному таймауту.',
      steps: [
        'Создай endpoint с циклом из нескольких шагов и CancellationToken.',
        'Свяжи request token с таймаутом через CreateLinkedTokenSource и передавай linked token во все ожидания.',
        'Проверь сценарий истечения таймаута и сценарий обрыва клиентом HTTP-соединения.'
      ],
      verify: 'Оба события отмены прекращают работу через OperationCanceledException, а связанный источник освобождается.'
    }
  ]
};

export default block2;
