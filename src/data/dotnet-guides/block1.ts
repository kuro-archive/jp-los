import type { DotnetBlockGuide } from './types';

const block1: DotnetBlockGuide = {
  blockId: '1',
  title: 'CLR / GC',
  ready: true,
  sections: [
    {
      id: 'clr-memory-layout',
      title: 'Память CLR: стек, SOH, LOH, POH и заголовок объекта',
      summary:
        'Как физически устроены объекты в .NET, сколько байт съедает «пустой» класс и почему объекты от 85 КБ живут по отдельным правилам.',
      body: [
        'В управляемом коде работают две основные области памяти: стек потока (Thread Stack) и управляемая куча (Managed Heap). Стек выдаётся каждому потоку отдельно (обычно 1 МБ на Windows, 1.5–8 МБ на Linux), работает по принципу LIFO и очищается мгновенно при выходе из метода — сдвигом указателя стека, без участия GC.',
        'Любой экземпляр ссылочного типа (class, string, массивы) живёт в управляемой куче и несет служебный заголовок из двух полей: SyncBlockIndex (используется для lock, GetHashCode по умолчанию и служебных флагов GC) и TypeHandle / MethodTable Pointer (ссылка на описание типа и таблицу виртуальных методов). На x64 это 16 байт оверхеда + минимум 8 байт под данные, итого минимальный размер пустого объекта — 24 байта.',
        'Управляемая куча делится на сегменты/регионы по назначению: SOH (Small Object Heap) для обычных объектов, LOH (Large Object Heap) для объектов размером >= 85 000 байт и POH (Pinned Object Heap, с .NET 5) для объектов, которые закреплены в памяти для native interop / сокетов, чтобы не мешать дефрагментации обычной кучи.',
      ],
      code: {
        lang: 'csharp',
        caption: 'Проверка поколения и попадания в LOH / POH',
        snippet: `var small = new byte[10_000];
var large = new byte[85_000]; // LOH (всегда считается Gen 2)
var pinned = GC.AllocateArray<byte>(4096, pinned: true); // POH

Console.WriteLine($"small gen: {GC.GetGeneration(small)}"); // 0
Console.WriteLine($"large gen: {GC.GetGeneration(large)}"); // 2 (LOH)
Console.WriteLine($"pinned gen: {GC.GetGeneration(pinned)}"); // 2 (POH)`,
      },
      keyTakeaways: [
        'На x64 каждый объект в куче стоит минимум 24 байта (8 SyncBlock + 8 MethodTable + 8 выравнивание).',
        'Порог LOH — 85 000 байт. Объекты в LOH собираются только при полной сборке Gen 2 и по умолчанию не дефрагментируются.',
        'POH вынесли отдельно, чтобы pinned-буферы Kestrel и сокетов не рвали SOH на куски при компактификации.',
      ],
    },
    {
      id: 'value-ref-boxing',
      title: 'Value vs Reference, Boxing и снижение аллокаций через Span<T>',
      summary:
        'Почему struct передаётся по значению, сколько стоит скрытый boxing в горячих путях и как Span<T> и ArrayPool<T> разгружают GC.',
      body: [
        'Главное отличие struct (value type) от class (reference type) — семантика копирования, а не место хранения. Значимый тип хранит данные напрямую и копируется целиком при передаче в метод (если нет модификаторов ref / in / out), а ссылочный копирует только 8-байтный указатель на объект в куче.',
        'Boxing происходит, когда значимый тип приводится к object или к интерфейсу (например, передача struct в метод с параметром IComparable или в string.Format до интерполяции). CLR выделяет новый объект в куче, копирует туда поля структуры и добавляет заголовок объекта. В цикле на миллион итераций это мгновенно забивает Gen 0.',
        'Чтобы не плодить мусор при парсинге строк, JSON и сетевых буферов, в современном .NET используют ref struct Span<T> / ReadOnlySpan<T> (безопасное окно поверх массива, строки или stackalloc без аллокаций в куче) и ArrayPool<T>.Shared для переиспользования временных буферов.',
      ],
      code: {
        lang: 'csharp',
        caption: 'Парсинг без аллокаций подстрок: Substring vs ReadOnlySpan<char>',
        snippet: `// Плохо: 2 новые строки в куче на каждый вызов
static int ParseOrderIdBad(string header)
{
    var parts = header.Split(':'); // аллокация массива + строк
    return int.Parse(parts[1]);
}

// Хорошо: 0 байт в куче
static int ParseOrderIdFast(ReadOnlySpan<char> header)
{
    int colon = header.IndexOf(':');
    return int.Parse(header.Slice(colon + 1));
}`,
      },
      keyTakeaways: [
        'Избегай boxing: используй дженерики с ограничениями (where T : IEquatable<T>) вместо object/интерфейсов в горячих циклах.',
        'Span<T> — это ref struct: он может жить только на стеке, его нельзя положить в поле обычного класса или протащить через await.',
        'Для буферов > 85 КБ вместо new byte[] всегда бери ArrayPool<byte>.Shared.Rent() и обязательно возвращай в finally.',
      ],
    },
    {
      id: 'gc-generations-modes',
      title: 'Поколения GC (Gen 0/1/2), Mark-Sweep-Compact и Server GC',
      summary:
        'Как работает сборщик мусора внутри, зачем нужна Card Table и почему веб-сервисам нужен Server GC.',
      body: [
        'GC в .NET — поколенческий (generational) и трассирующий (tracing). Он опирается на гипотезу: большинство объектов умирают быстро (DTO, строки запроса, итераторы), поэтому проверять всю кучу каждый раз невыгодно. Новые объекты (кроме LOH/POH) попадают в Gen 0. Пережившие сборку Gen 0 переходят в Gen 1 (буфер), а пережившие Gen 1 — в Gen 2 (долгожители: кэши, синглтоны).',
        'Цикл сборки состоит из трёх фаз: Mark (CLR обходит граф живых объектов от корней — стеков потоков, static-полей, GCHandle, регистров CPU), Sweep (помечает память мёртвых объектов свободной) и Compact (сдвигает живые объекты вплотную и обновляет ссылки, устраняя фрагментацию). На время критических фаз потоки приложения ставятся на паузу (Stop-The-World).',
        'Чтобы при сборке только Gen 0 не сканировать весь Gen 2 в поисках ссылок «старый объект -> молодой объект», JIT при записи ссылочных полей выставляет биты в специальной таблице — Card Table (через Write Barrier). GC проверяет только помеченные участки Gen 2.',
        'Для десктопа используется Workstation GC (1 поток сборки, минимальные паузы), для ASP.NET Core — Server GC (отдельная куча и поток сборки на ядро, выше пропускная способность). В .NET 8/9/10 для контейнеров с жёсткими лимитами RAM появился режим DATAS (Dynamic Adaptation To Application Sizes), который динамически подстраивает число куч и бюджет памяти под реальную нагрузку.',
      ],
      code: {
        lang: 'json',
        caption: 'Настройка Server GC и DATAS в runtimeconfig.json / csproj',
        snippet: `{
  "runtimeOptions": {
    "configProperties": {
      "System.GC.Server": true,
      "System.GC.DynamicAdaptationMode": 1,
      "System.GC.HeapHardLimitPercent": 75
    }
  }
}`,
      },
      keyTakeaways: [
        'Корни GC: локальные переменные активных потоков, static-поля, GCHandle, очередь финализации.',
        'Card Table + Write Barrier позволяют собирать Gen 0 быстро, не проходя по всему Gen 2.',
        'Background GC собирает Gen 2 параллельно с потоками приложения, но короткие STW-паузы всё равно остаются.',
      ],
    },
    {
      id: 'dispose-finalization',
      title: 'IDisposable, финализаторы (~Class), freachable и SafeHandle',
      summary:
        'Зачем нужен детерминированный Dispose, почему финализатор продлевает жизнь мусору на целую эпоху и как правильно чистить ресурсы.',
      body: [
        'GC умеет освобождать только управляемую память, но ничего не знает про нативные ресурсы ОС: файловые дескрипторы, сокеты, соединения с PostgreSQL, неуправляемую память. Для их своевременного закрытия существует интерфейс IDisposable (и IAsyncDisposable) с конструкцией using, которая разворачивается компилятором в try / finally.',
        'Если в классе определён финализатор (~MyClass), при создании объекта CLR заносит ссылку на него в Finalization Queue. Когда объект становится недостижим, GC НЕ может удалить его сразу: он переносит ссылку в очередь freachable — объект «воскрешается» и вместе со всем графом своих ссылочных полей продвигается в следующее поколение! Только после того как выделенный поток финализатора отработает метод Finalize, память освободится на следующей сборке старшего поколения.',
        'Поэтому писать собственный финализатор нужно крайне редко — почти всегда достаточно обернуть неуправляемый хендл в SafeHandle (наследник CriticalFinalizerObject). А если класс держит только managed IDisposable-поля (DbConnection, HttpResponseMessage, Stream), реализуй обычный Dispose (или sealed class + Dispose) без финализатора. Если же финализатор есть, в Dispose обязательно вызывается GC.SuppressFinalize(this), чтобы снять объект с очереди финализации.',
      ],
      code: {
        lang: 'csharp',
        caption: 'Чистый Dispose для управляемых ресурсов vs полный Dispose Pattern',
        snippet: `// 95% случаев в бэкенде: класс оборачивает только managed IDisposable
public sealed class ReportExporter : IDisposable
{
    private readonly FileStream _stream;
    private bool _disposed;

    public ReportExporter(string path) => _stream = File.OpenWrite(path);

    public void Dispose()
    {
        if (_disposed) return;
        _stream.Dispose();
        _disposed = true;
    }
}

// Если реально есть нативный IntPtr (вместо него лучше SafeHandle):
public class NativeWrapper : IDisposable
{
    private IntPtr _handle;

    public void Dispose()
    {
        Dispose(disposing: true);
        GC.SuppressFinalize(this); // не пускаем объект в Gen 1/2 через финализатор
    }

    protected virtual void Dispose(bool disposing)
    {
        if (_handle != IntPtr.Zero)
        {
            ReleaseNative(_handle);
            _handle = IntPtr.Zero;
        }
    }

    ~NativeWrapper() => Dispose(disposing: false);
    private static void ReleaseNative(IntPtr h) { /* P/Invoke */ }
}`,
      },
      keyTakeaways: [
        'Dispose должен быть идемпотентным (повторный вызов не кидает исключение) и не бросать исключения наружу.',
        'Любой объект с ~Finalizer живёт минимум два цикла сборки и тащит за собой в старшие поколения все объекты, на которые ссылается.',
        'Исключение, не пойманное внутри Finalizer, валит весь процесс; зависший Finalizer останавливает очистку всей очереди финализации.',
      ],
    },
    {
      id: 'memory-leaks-diagnostics',
      title: 'Утечки памяти в .NET и диагностика через dotnet-counters / dotnet-dump',
      summary:
        'Откуда берётся OOM при наличии GC и какой минимальный набор CLI-команд снимает вопросы по памяти в проде.',
      body: [
        'В управляемом коде утечка памяти — это не «забыли вызвать free()», а ситуация, когда объект больше не нужен бизнес-логике, но до него всё ещё тянется цепочка ссылок от какого-то GC Root. Самые частые виновники в бэкенде: static-коллекции и безразмерные кэши без eviction policy, подписки на event долгоживущего издателя без отписки (-=), захват лишних объектов в лямбды/замыкания, незакрытые Timer и регистрация Transient IDisposable в корневом IServiceProvider.',
        'Отдельная категория — нативные утечки и фрагментация LOH: когда managed heap стоит на месте, а RSS контейнера растёт (например, забытые неуправляемые буферы, SkiaSharp/ImageSharp-ресурсы без Dispose или постоянное выделение массивов > 85 КБ).',
        'Боевой алгоритм диагностики в проде (Linux/Docker): сначала смотришь живые счётчики через dotnet-counters (растёт ли Gen 2 Size, LOH Size и % Time in GC), затем снимаешь два дампа памяти с интервалом 5–10 минут через dotnet-dump collect и внутри dotnet-dump analyze сравниваешь таблицу объектов (dumpheap -stat) и ищешь, кто держит объект (gcroot <address>).',
      ],
      code: {
        lang: 'bash',
        caption: 'Базовый набор диагностики утечки памяти в .NET CLI',
        snippet: `# 1. Следим за кучей и паузами GC в реальном времени
dotnet-counters monitor -p <PID> --counters System.Runtime

# 2. Снимаем дамп памяти процесса
dotnet-dump collect -p <PID> -o dump_1.dmp

# 3. Анализируем дамп (внутри интерактивной консоли SOS)
dotnet-dump analyze dump_1.dmp
> dumpheap -stat                # топ типов по занимаемой памяти
> dumpheap -mt <MethodTable>    # адреса экземпляров подозрительного типа
> gcroot <ObjectAddress>        # цепочка ссылок от GC Root, держащая объект`,
      },
      keyTakeaways: [
        'Static-поля и события синглтонов — классический источник утечек: подписчик не соберётся, пока жив издатель.',
        'Всегда различай рост Managed Heap (видно в dumpheap) и рост Native Memory / RSS (утечка неуправляемых ресурсов).',
        'Резолвить Transient IDisposable из корневого IServiceProvider нельзя — корень держит ссылки на них до остановки приложения.',
      ],
    },
  ],
  traps: [
    {
      question: 'Где хранятся значимые типы (struct, int) — всегда на стеке?',
      badAnswer:
        'Да, value types всегда лежат на стеке, а reference types — в куче. Поэтому структуры всегда быстрее.',
      strongAnswer:
        'Нет, это миф — место хранения зависит от контекста, а не только от типа. На стеке лежат локальные переменные обычного метода. Но если struct — поле класса, элемент массива, захвачена замыканием (closure), попала в конечный автомат async-метода или итератора yield, либо подверглась boxing — она физически лежит в куче. Разница между struct и class в семантике копирования по значению, а не в адресе памяти.',
    },
    {
      question: 'Зачем в Dispose вызывать GC.SuppressFinalize(this)? Что будет, если забыть?',
      badAnswer:
        'Чтобы быстрее запустить сборку мусора и сразу удалить объект из памяти.',
      strongAnswer:
        'GC.SuppressFinalize не запускает сборку — он снимает флаг, чтобы GC не переносил объект в очередь freachable. Если забыть его вызвать у класса с финализатором, то даже после корректного using объект не умрёт в Gen 0: GC воскресит его для вызова ~Finalizer, переведёт в Gen 1 (вместе со всеми объектами в его полях), и память освободится только на следующей сборке старшего поколения.',
    },
    {
      question:
        'В Docker-контейнере сервис на ASP.NET Core падает по OOMKill, но памяти вроде бы много. В чём может быть дело?',
      badAnswer:
        'Наверное, нужно вызвать GC.Collect() по таймеру, чтобы очистить память.',
      strongAnswer:
        'Первым делом проверю три вещи: во-первых, Server GC на многоядерной ноде без лимита создаёт кучу под каждое доступное ядро и держит большой запас памяти до сборки Gen 2 — нужно убедиться, что видны лимиты cgroups и включён DATAS / HeapHardLimitPercent. Во-вторых, проверю фрагментацию LOH (буферы >= 85 КБ, большие сериализованные строки JSON) — заменю на ArrayPool и стриминг. В-третьих, сравню Managed Heap и RSS через dotnet-counters/dotnet-dump, чтобы отличить managed-утечку (static/events/кэш) от нативной. Ручной GC.Collect() в проде проблему не лечит, а только убивает latency.',
    },
    {
      question: 'Почему подписка на событие (event) в C# может привести к утечке памяти?',
      badAnswer:
        'Потому что делегаты не умеют удаляться сборщиком мусора.',
      strongAnswer:
        'Событие хранит мультикаст-делегат, внутри которого лежит сильная ссылка (Target) на экземпляр объекта-подписчика. Если издатель живёт дольше подписчика (например, Singleton-сервис или static event), то издатель держит подписчика достижимым от GC Root, и тот никогда не соберётся, пока явно не выполнить отписку (-=) в Dispose.',
    },
  ],
  labs: [
    {
      id: 'lab-1-boxing-span',
      title: 'Поймать скрытый boxing и убрать аллокации через Span<T>',
      goal: 'Увидеть вживую разницу в байтах аллокаций между Split/boxing и ReadOnlySpan<char>.',
      steps: [
        'Создай консольный проект на .NET 8/10 и замерь GC.GetAllocatedBytesForCurrentThread() до и после цикла на 100 000 итераций.',
        'В первом варианте парси строку формата "ORD-2026:481516" через Split(":") и клади struct в List<object> (boxing).',
        'Во втором варианте перепиши парсинг на ReadOnlySpan<char> + IndexOf/Slice и замени List<object> на List<T>.',
        'Выведи аллоцированные байты и количество сборок GC.CollectionCount(0) для обоих вариантов.',
      ],
      verify:
        'В консоли второй вариант показывает 0 байт аллокаций на парсинг и 0 сборок Gen 0 против десятков мегабайт в первом.',
    },
    {
      id: 'lab-1-loh-arraypool',
      title: 'Проверить LOH и сравнить new byte[100_000] с ArrayPool<byte>',
      goal: 'Убедиться, что массивы >= 85 000 байт сразу попадают в Gen 2 (LOH), и снизить давление на Gen 2 через пул.',
      steps: [
        'Выведи в консоль GC.GetGeneration(new byte[84_000]) и GC.GetGeneration(new byte[85_000]).',
        'Запусти цикл на 2 000 итераций с выделением new byte[100_000] и замерь GC.CollectionCount(2).',
        'Перепиши цикл на ArrayPool<byte>.Shared.Rent(100_000) с обязательным Return в блоке finally.',
        'Сравни количество сборок Gen 2 и время выполнения.',
      ],
      verify:
        'new byte[85_000] сразу показывает поколение 2; после перехода на ArrayPool сборки Gen 2 падают до нуля.',
    },
    {
      id: 'lab-1-finalizer-promotion',
      title: 'Увидеть продвижение объекта в Gen 1 из-за финализатора',
      goal: 'Руками проверить, как наличие ~Finalizer() мешает объекту умереть в Gen 0 и как помогает GC.SuppressFinalize.',
      steps: [
        'Создай класс HeavyResource с финализатором ~HeavyResource(), который пишет в консоль GC.GetGeneration(this).',
        'Создай экземпляр внутри отдельного метода (без using), обнули ссылку, вызови GC.Collect(0) и GC.WaitForPendingFinalizers().',
        'Добавь реализацию IDisposable с вызовом GC.SuppressFinalize(this) и оберни создание объекта в using.',
        'Запусти программу в Release-сборке и сравни вывод консоли.',
      ],
      verify:
        'Без Dispose финализатор срабатывает и печатает поколение 1 (объект пережил Gen 0); с using + SuppressFinalize финализатор вообще не вызывается.',
    },
    {
      id: 'lab-1-leak-diagnostics',
      title: 'Симулировать утечку памяти и поймать её через dotnet-counters и dotnet-dump',
      goal: 'Пройти реальный боевой сценарий поиска утечки, чтобы уверенно рассказывать о нём на собесе.',
      steps: [
        'Установи глобальные утилиты: dotnet tool install -g dotnet-counters и dotnet tool install -g dotnet-dump.',
        'Подними минимальный Web API с эндпоинтом, который добавляет byte[50_000] в static List<byte[]> или подписывает новый объект на static event без отписки.',
        'Запусти dotnet-counters monitor -p <PID>, пролей 500 запросов и зафиксируй рост GC Heap Size и Gen 2 Size.',
        'Сними дамп через dotnet-dump collect -p <PID>, открой в dotnet-dump analyze и выполни dumpheap -stat и gcroot <addr>.',
      ],
      verify:
        'Команда gcroot показывает точную цепочку от твоего static-поля/события до застрявших объектов в куче.',
    },
  ],
};

export default block1;