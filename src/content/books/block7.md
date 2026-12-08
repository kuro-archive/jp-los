# Блок 7: Алгоритмы, структуры данных и live-coding на C# (учебник уровня Middle → Senior .NET Backend)

---

## 1. Big-O на практике: амортизированная сложность и стоимость коллекций .NET

**Big-O** описывает, как растёт число операций или объём дополнительной памяти при росте входа `n`, отбрасывая константы. От Senior ждут анализа по двум осям — **время** и **дополнительная память** — с указанием вида оценки: **худший случай**, **средний** (как у хеш-таблиц) или **амортизированный** (усреднённый по последовательности операций). Константы при этом реальны: проход по `int[]`, лежащему в памяти подряд, в разы быстрее прохода по `LinkedList<T>`, где каждый узел — отдельный объект в куче и потенциальный cache miss.

Ограничения задачи подсказывают целевую сложность. Грубый ориентир — порядка 10^8 простых операций в секунду: при `n ≤ 10^5–10^6` нужен O(n) или O(n log n), при `n ≤ 5·10^3` допустим O(n²), при `n ≤ 20` — перебор подмножеств O(2^n). В бэкенде та же логика на другом масштабе: N+1 запрос к БД в цикле — это O(n) сетевых round-trip, и такая «линейность» бьёт по latency сильнее любой сортировки в памяти.

**Амортизированная сложность** объясняет, почему `List<T>.Add` — O(1), хотя иногда копирует весь массив. При первой вставке ёмкость становится 4, затем при каждом заполнении удваивается (4 → 8 → 16 → …) с копированием элементов. Суммарно при `n` вставках копируется меньше `2n` элементов — в среднем O(1) на операцию. Но отдельный `Add` на границе роста стоит O(n) и может выделить массив в LOH, поэтому при известном размере передавайте `capacity` или вызывайте `EnsureCapacity`. `Dictionary<TKey, TValue>` и `HashSet<T>` растут до простого числа не меньше `2·count` с перехешированием **всех** элементов.

Типичная **скрытая сложность**:
* `list.Contains`, `IndexOf`, `Remove(x)` — линейный поиск; внутри цикла это O(n²).
* `list.Insert(0, x)` и `RemoveAt(0)` — сдвиг массива O(n); для FIFO нужен `Queue<T>`.
* `s += "..."` в цикле — новая строка на каждой итерации, итог O(n²).
* `OrderBy(...).First()` — O(n log n), тогда как `MinBy` (.NET 6+) — O(n); `SortedSet<T>.Min` — O(log n), а не O(1).

| Коллекция | Поиск / доступ | Вставка | Удаление | Устройство |
|---|---|---|---|---|
| `List<T>` | индекс O(1), `Contains` O(n) | `Add` O(1) аморт., `Insert(0, x)` O(n) | с конца O(1), с начала O(n) | массив, рост ×2 |
| `Dictionary<K,V>`, `HashSet<T>` | O(1) в среднем, O(n) в худшем | O(1) аморт. | O(1) в среднем | buckets + entries |
| `SortedDictionary<K,V>`, `SortedSet<T>` | O(log n) | O(log n) | O(log n) | красно-чёрное дерево |
| `SortedList<K,V>` | O(log n) | O(n), сдвиг массива | O(n) | два отсортированных массива |
| `PriorityQueue<TElement,TPriority>` | `Peek` O(1) | `Enqueue` O(log n) | `Dequeue` O(log n) | 4-арная min-куча на массиве |
| `Queue<T>`, `Stack<T>` | `Peek` O(1) | O(1) аморт. | O(1) | кольцевой буфер / массив |
| `LinkedList<T>` | поиск O(n) | `AddFirst`, `AddAfter(node)` O(1) | `Remove(node)` O(1) | двусвязный список |

```csharp
using System.Diagnostics;

// 1. Амортизированный Add: сколько раз List<T> перевыделял внутренний массив.
var list = new List<int>();
int reallocations = 0, lastCapacity = list.Capacity;
for (int i = 0; i < 1_000_000; i++)
{
    list.Add(i); // O(1) амортизированно, но вызов на границе роста — O(n)
    if (list.Capacity != lastCapacity)
    {
        reallocations++;
        lastCapacity = list.Capacity;
    }
}
// 19 перевыделений: 4, 8, ..., 1 048 576 — суммарно копируется < 2n элементов
Console.WriteLine($"Reallocations: {reallocations}, capacity: {list.Capacity}");

// 2. Скрытый O(n * m): List.Contains в цикле vs HashSet.Contains O(1) в среднем.
int[] probes = Enumerable.Range(0, 2_000).Select(x => x * 500).ToArray();

var sw = Stopwatch.StartNew();
int hitsList = 0;
foreach (int p in probes)
    if (list.Contains(p)) hitsList++;          // O(n) на каждый вызов
Console.WriteLine($"List.Contains:    {sw.ElapsedMilliseconds} ms");

var set = new HashSet<int>(list);              // O(n) на построение один раз
sw.Restart();
int hitsSet = 0;
foreach (int p in probes)
    if (set.Contains(p)) hitsSet++;            // O(1) в среднем
Console.WriteLine($"HashSet.Contains: {sw.ElapsedMilliseconds} ms, equal: {hitsList == hitsSet}");
```

**Ключевые тезисы:**
* Оценивайте время и дополнительную память, явно называя вид оценки: худший, средний или амортизированный случай.
* `List<T>.Add` и вставка в `Dictionary` — O(1) амортизированно, но отдельная операция на границе роста стоит O(n).
* Главные источники случайного O(n²) — `Contains`/`Insert(0)` у `List<T>` в цикле и конкатенация строк.
* Константы и локальность памяти реальны: массив почти всегда быстрее связного списка при той же асимптотике.

---

## 2. Массивы и строки: two pointers, sliding window, prefix sums и парсинг через `Span<T>`

**Two pointers** превращает перебор пар O(n²) в один проход O(n). Указатели идут навстречу с концов (пара с заданной суммой в **отсортированном** массиве, палиндром) или в одну сторону с разной скоростью (slow/fast: удаление дубликатов in-place). Ключ к корректности — **инвариант**, объясняющий, почему сдвиг указателя не теряет ответ: если в отсортированном массиве `a[l] + a[r] < target`, то `a[l]` не образует пару ни с одним элементом левее `r`, и его можно отбросить.

**Sliding window** работает с **непрерывными** подмассивами и подстроками. Окно переменной длины расширяется правой границей и сжимается левой, пока условие нарушено; каждый элемент входит и выходит один раз, поэтому вложенный `while` даёт суммарно O(n). Ограничение — **монотонность**: «минимальное окно с суммой ≥ target» корректно только для неотрицательных чисел, с отрицательными нужны префиксные суммы.

**Prefix sums** — препроцессинг O(n), после которого сумма отрезка `[l, r]` равна `prefix[r + 1] - prefix[l]` за O(1). Связка «префиксная сумма + словарь количеств встреченных префиксов» решает «число подмассивов с суммой k» за O(n) даже с отрицательными числами. Храните префиксы в `long`: C# по умолчанию `unchecked`, и переполнение молча даст мусор.

**Парсинг через `ReadOnlySpan<char>`** — то, что отличает .NET-сеньора на live-coding. Вместо `Split`/`Substring`, аллоцирующих строку на каждый токен, берутся срезы `span[..i]` без копирования, а числа разбираются перегрузками `int.TryParse(ReadOnlySpan<char>, ...)`. В .NET 8 появился `MemoryExtensions.Split` с записью границ в `Span<Range>`, в .NET 9 — перегрузка, возвращающая перечислитель диапазонов. `Span<T>` — `ref struct`: его нельзя хранить в поле класса, захватывать в лямбду и использовать после `await`. И уточняйте кодировку: `string` — это UTF-16, эмодзи и редкие иероглифы занимают два `char`.

```csharp
using System.Globalization;

public static class ArrayPatterns
{
    // Two pointers на отсортированном массиве: пара с суммой target. O(n) time, O(1) memory.
    public static (int Left, int Right)? PairWithSum(ReadOnlySpan<int> sorted, long target)
    {
        int left = 0, right = sorted.Length - 1;
        while (left < right)
        {
            long sum = (long)sorted[left] + sorted[right]; // long — защита от переполнения
            if (sum == target) return (left, right);
            if (sum < target) left++;  // sorted[left] слишком мал для любой пары
            else right--;              // sorted[right] слишком велик для любой пары
        }
        return null;
    }

    // Sliding window: длина самой длинной подстроки без повторов. O(n) time, O(k) memory.
    public static int LongestUniqueSubstring(ReadOnlySpan<char> s)
    {
        var lastSeen = new Dictionary<char, int>();
        int best = 0, windowStart = 0;
        for (int i = 0; i < s.Length; i++)
        {
            // Повтор внутри окна — сдвигаем левую границу за предыдущее вхождение
            if (lastSeen.TryGetValue(s[i], out int prev) && prev >= windowStart)
                windowStart = prev + 1;
            lastSeen[s[i]] = i;
            best = Math.Max(best, i - windowStart + 1);
        }
        return best;
    }

    // Prefix sums: O(n) препроцессинг, затем сумма отрезка [l, r] за O(1).
    public static long[] BuildPrefix(ReadOnlySpan<int> a)
    {
        var prefix = new long[a.Length + 1];
        for (int i = 0; i < a.Length; i++) prefix[i + 1] = prefix[i] + a[i];
        return prefix;
    }

    public static long RangeSum(long[] prefix, int l, int r) => prefix[r + 1] - prefix[l];

    // Парсинг "12, 7,-3,40" без Split/Substring: O(n) time, 0 аллокаций на токен.
    public static long SumCsv(ReadOnlySpan<char> line)
    {
        long sum = 0;
        while (!line.IsEmpty)
        {
            int comma = line.IndexOf(',');
            ReadOnlySpan<char> token = comma >= 0 ? line[..comma] : line;
            if (!int.TryParse(token.Trim(), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out int value))
                throw new FormatException($"Bad token: '{token.ToString()}'");
            sum += value;
            line = comma >= 0 ? line[(comma + 1)..] : ReadOnlySpan<char>.Empty;
        }
        return sum;
    }
}
```

**Ключевые тезисы:**
* Two pointers требует инварианта, объясняющего, почему сдвиг указателя не теряет ответ.
* Sliding window — для непрерывных подмассивов с монотонным условием; каждый элемент входит и выходит один раз.
* Префиксные суммы дают O(1) на запрос суммы отрезка, а со словарём решают задачи с отрицательными числами; храните их в `long`.
* `ReadOnlySpan<char>` + `TryParse(ReadOnlySpan<char>)` позволяют парсить без аллокаций, но `Span` — `ref struct` со своими ограничениями.

---

## 3. Хеш-таблицы: частоты, группировки, паттерны two-sum и anagram

Хеш-таблица — первый кандидат, когда задача звучит как «встречали ли раньше», «сколько раз», «сгруппировать» или «найти дополнение до суммы»: O(n) памяти в обмен на снижение времени с O(n²) до O(n). `Dictionary<TKey, TValue>` и `HashSet<T>` дают O(1) в среднем, но O(n) в худшем — если ключи попадают в один бакет из-за плохого `GetHashCode` или атаки hash flooding. Поэтому `string.GetHashCode()` в .NET Core рандомизирован для каждого процесса, и хеш строки нельзя сохранять в БД или передавать между сервисами.

Корректность держится на **контракте ключа**: равные по `Equals` объекты имеют равный `GetHashCode`, а хеш не меняется, пока ключ лежит в словаре. Изменили поле ключа после вставки — запись «потерялась» в старом бакете. Ключами делают иммутабельные типы: `record`/`readonly record struct` генерируют равенство автоматически, вручную используют `HashCode.Combine`. Для строк компаратор задают явно: `StringComparer.Ordinal` или `OrdinalIgnoreCase`.

Приёмы производительности:
* `TryGetValue` вместо `ContainsKey` + индексатор — один поиск вместо двух.
* `CollectionsMarshal.GetValueRefOrAddDefault` (.NET 6+) возвращает `ref` на значение и делает «найти или добавить» за **один** хеш-поиск; пока держите этот `ref`, словарь менять нельзя.
* `HashSet<T>.Add` возвращает `bool` — готовая проверка «уже видели?» для дедупликации с сохранением порядка.
* В .NET 9 появились `CountBy`/`AggregateBy` в LINQ и `GetAlternateLookup<ReadOnlySpan<char>>()` для словарей со строковыми ключами (например, с `StringComparer.Ordinal`) — поиск по срезу без аллокации строки.

Паттерны собеседования сводятся к выбору **ключа**. В **two-sum** ключ — просмотренное число, ищем дополнение `target - x`. В **group anagrams** — каноническая форма слова: отсортированные символы (O(L log L)) или вектор из 26 счётчиков (O(L), если алфавит ограничен латиницей — уточните это). В «подмассивах с суммой k» — значение префиксной суммы. Сформулировав ключ вслух, вы почти решили задачу.

```csharp
using System.Runtime.InteropServices;

public static class HashPatterns
{
    // Two Sum в неотсортированном массиве: O(n) time, O(n) memory.
    public static (int First, int Second)? TwoSum(int[] nums, int target)
    {
        var seen = new Dictionary<int, int>(nums.Length); // значение -> индекс
        for (int i = 0; i < nums.Length; i++)
        {
            long complement = (long)target - nums[i];     // long: без переполнения на краях int
            if (complement is >= int.MinValue and <= int.MaxValue &&
                seen.TryGetValue((int)complement, out int j))
                return (j, i);
            seen[nums[i]] = i;
        }
        return null;
    }

    // Частоты за один хеш-поиск на элемент: O(n) time, O(u) memory (u — уникальные слова).
    public static Dictionary<string, int> CountWords(IEnumerable<string> words)
    {
        var freq = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (string w in words)
            CollectionsMarshal.GetValueRefOrAddDefault(freq, w, out _)++;
        return freq;
    }

    // Group anagrams: ключ — отсортированные символы. O(n * L log L) time, O(n * L) memory.
    public static List<List<string>> GroupAnagrams(IEnumerable<string> words)
    {
        var groups = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        foreach (string w in words)
        {
            char[] chars = w.ToCharArray();
            Array.Sort(chars);
            string key = new string(chars);
            ref List<string>? bucket = ref CollectionsMarshal.GetValueRefOrAddDefault(groups, key, out _);
            bucket ??= new List<string>();
            bucket.Add(w);
        }
        return groups.Values.ToList();
    }

    // Число подмассивов с суммой k (с отрицательными числами): O(n) time, O(n) memory.
    public static int SubarraysWithSum(int[] nums, int k)
    {
        var prefixCounts = new Dictionary<long, int> { [0] = 1 }; // пустой префикс
        long prefix = 0;
        int result = 0;
        foreach (int x in nums)
        {
            prefix += x;
            if (prefixCounts.TryGetValue(prefix - k, out int count)) result += count;
            CollectionsMarshal.GetValueRefOrAddDefault(prefixCounts, prefix, out _)++;
        }
        return result;
    }
}
```

**Ключевые тезисы:**
* Хеш-таблица — O(1) в среднем и O(n) в худшем; рандомизированный хеш строк запрещает сохранять `GetHashCode()` вне процесса.
* Ключ обязан быть иммутабельным и согласованным по `Equals`/`GetHashCode`; для строк явно задавайте `StringComparer.Ordinal(IgnoreCase)`.
* `TryGetValue` и `CollectionsMarshal.GetValueRefOrAddDefault` сокращают число хеш-поисков.
* Большинство «хешевых» задач решается выбором ключа: дополнение, каноническая форма, префиксная сумма.

---

## 4. Стек, очередь, дек и монотонный стек

**Стек (LIFO)** — для всего, что открывается и закрывается в обратном порядке: скобки, undo, разбор выражений, итеративный DFS. `Stack<T>` реализован на массиве: `Push` — O(1) амортизированно, `Pop`/`Peek` — O(1). Используйте `TryPop`/`TryPeek` — они не бросают `InvalidOperationException` на пустом стеке.

**Очередь (FIFO)** — основа BFS и конвейеров. `Queue<T>` — **кольцевой буфер**: голова и хвост движутся по кругу, `Enqueue`/`Dequeue` — O(1) без сдвига элементов. В многопоточном коде её заменяет `ConcurrentQueue<T>`, в асинхронном конвейере — `Channel<T>` (раздел 10). **Дек** — двусторонняя очередь, и встроенного `Deque<T>` в BCL нет — это стоит знать заранее. Варианты: `LinkedList<T>` (аллокация узла на каждую вставку), свой кольцевой буфер или массив с указателями `head`/`tail`, если индексы только растут.

**Монотонный стек** хранит индексы так, что значения по ним монотонны. Новый элемент «выталкивает» всех, для кого он стал ответом. Так решаются задачи *next greater element*: «через сколько дней станет теплее», «ближайший больший справа», «наибольший прямоугольник в гистограмме». Несмотря на вложенный `while`, сложность O(n): каждый индекс кладётся и снимается ровно один раз — классический амортизированный анализ.

**Монотонный дек** решает «максимум в скользящем окне»: в нём лежат индексы кандидатов с убывающими значениями. С хвоста выкидываются элементы, «перекрытые» новым (они уже никогда не станут максимумом), с головы — вышедшие за окно. Максимум всегда в голове, итог O(n) вместо O(n·k).

```csharp
public static class StackQueuePatterns
{
    // Проверка скобок: кладём ожидаемую закрывающую. O(n) time, O(n) memory.
    public static bool IsValidBrackets(ReadOnlySpan<char> s)
    {
        var stack = new Stack<char>();
        foreach (char c in s)
        {
            switch (c)
            {
                case '(': stack.Push(')'); break;
                case '[': stack.Push(']'); break;
                case '{': stack.Push('}'); break;
                case ')' or ']' or '}':
                    if (!stack.TryPop(out char expected) || expected != c) return false;
                    break;
            }
        }
        return stack.Count == 0;
    }

    // Монотонный стек: через сколько дней станет теплее. O(n) — каждый индекс push/pop один раз.
    public static int[] DailyTemperatures(int[] temps)
    {
        var answer = new int[temps.Length];   // 0 — теплее не станет
        var stack = new Stack<int>();         // индексы; температуры по ним не возрастают
        for (int i = 0; i < temps.Length; i++)
        {
            while (stack.TryPeek(out int top) && temps[top] < temps[i])
            {
                stack.Pop();
                answer[top] = i - top;
            }
            stack.Push(i);
        }
        return answer;
    }

    // Максимум в каждом окне длины k: монотонный дек индексов. O(n) time, O(n) буфер.
    public static int[] SlidingWindowMax(int[] a, int k)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(k, 1);
        if (a.Length < k) return [];

        var result = new int[a.Length - k + 1];
        var deque = new int[a.Length]; // индексы только растут, кольцо не нужно
        int head = 0, tail = 0;        // активная часть — [head, tail)

        for (int i = 0; i < a.Length; i++)
        {
            if (head < tail && deque[head] <= i - k) head++;          // голова вышла из окна
            while (head < tail && a[deque[tail - 1]] <= a[i]) tail--; // хвост больше не кандидат
            deque[tail++] = i;
            if (i >= k - 1) result[i - k + 1] = a[deque[head]];
        }
        return result;
    }
}
```

**Ключевые тезисы:**
* `Stack<T>` — массив, `Queue<T>` — кольцевой буфер; оба дают O(1), а `Try*`-методы избавляют от исключений на пустой коллекции.
* Встроенного `Deque<T>` в .NET нет: `LinkedList<T>`, свой кольцевой буфер или массив с `head`/`tail`.
* Монотонный стек решает «ближайший больший/меньший» за O(n) благодаря амортизации.
* Монотонный дек даёт максимум скользящего окна за O(n) вместо O(n·k).

---

## 5. Бинарный поиск (включая поиск по ответу), сортировки и `IComparer<T>`

Бинарный поиск применим к любому **монотонному предикату**: если `P(x)` ложен до некоторой точки и истинен после, границу можно найти за O(log n) проверок. Большинство багов — off-by-one, поэтому держите один шаблон: полуинтервал `[lo, hi)`, `while (lo < hi)`, середина `lo + (hi - lo) / 2` (`(lo + hi) / 2` переполняется), на выходе `lo` — первая позиция, где предикат истинен. Так получаются **lower bound** (первый `≥ x`) и **upper bound** (первый `> x`).

Встроенные `Array.BinarySearch`, `List<T>.BinarySearch` и `BinarySearch` для `Span<T>` при отсутствии элемента возвращают **побитовое дополнение** позиции вставки (`~index`). Подвох: при дубликатах они возвращают индекс **любого** из равных, а не первого — для «первого вхождения» пишите lower bound сами.

**Поиск по ответу** — для задач «найдите минимальную вместимость / скорость, при которой условие выполнимо». Бинарный поиск идёт по **пространству ответов**, а предикат «можно ли уложиться с параметром X» проверяется жадно за O(n); итог O(n log(диапазон)). Классика: минимальная грузоподъёмность для доставки за D дней, разбиение массива на k частей с минимальной максимальной суммой. Инженерный аналог — `git bisect`.

`Array.Sort`, `List<T>.Sort` и `Span<T>.Sort` используют **introsort** (quicksort + heapsort как страховка + insertion sort на малых отрезках): O(n log n) в худшем случае, in-place, но **нестабильно**. `OrderBy`/`ThenBy` — **стабильная** сортировка, но с аллокациями. Компаратор обязан задавать согласованный транзитивный порядок, иначе порядок будет неверным, а `Array.Sort` может бросить `InvalidOperationException`. Классическая ошибка — `(a, b) => a - b`: разность переполняет `int` и меняет знак. Используйте `CompareTo`, `Comparer<T>.Create` или сравнение кортежей — `ValueTuple` сравнивает поля лексикографически.

```csharp
public static class SearchAndSort
{
    // Lower bound: первый индекс i, где a[i] >= target (или a.Length). O(log n).
    public static int LowerBound(ReadOnlySpan<int> a, int target)
    {
        int lo = 0, hi = a.Length;            // инвариант: ответ в [lo, hi]
        while (lo < hi)
        {
            int mid = lo + (hi - lo) / 2;     // без переполнения
            if (a[mid] < target) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    // Поиск по ответу: минимальная вместимость, чтобы отвезти посылки (по порядку) за days дней.
    // Предикат монотонен: подходит C => подходит и C + 1. O(n log(sum)) time, O(1) memory.
    public static long MinShipCapacity(int[] weights, int days)
    {
        long lo = weights.Max();              // меньше нельзя: самую тяжёлую посылку не увезти
        long hi = weights.Sum(w => (long)w);  // за один день везём всё
        while (lo < hi)
        {
            long mid = lo + (hi - lo) / 2;
            if (CanShip(weights, days, mid)) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    }

    private static bool CanShip(int[] weights, int days, long capacity)
    {
        int usedDays = 1;
        long load = 0;
        foreach (int w in weights)
        {
            if (load + w > capacity)
            {
                usedDays++;
                load = 0;
            }
            load += w;
        }
        return usedDays <= days;
    }
}

public sealed record Shipment(string Id, int Priority, DateTime CreatedAt);

// Полный детерминированный порядок: приоритет по убыванию, затем дата, затем Id (ordinal).
public sealed class ShipmentComparer : IComparer<Shipment>
{
    public static readonly ShipmentComparer Instance = new();

    public int Compare(Shipment? x, Shipment? y)
    {
        if (ReferenceEquals(x, y)) return 0;
        if (x is null) return -1;
        if (y is null) return 1;

        int byPriority = y.Priority.CompareTo(x.Priority); // НЕ y.Priority - x.Priority: переполнение
        if (byPriority != 0) return byPriority;

        int byDate = x.CreatedAt.CompareTo(y.CreatedAt);
        return byDate != 0 ? byDate : string.CompareOrdinal(x.Id, y.Id);
    }
}
```

**Ключевые тезисы:**
* Бинарный поиск работает на любом монотонном предикате; держите один шаблон `[lo, hi)` и середину `lo + (hi - lo) / 2`.
* Встроенный `BinarySearch` возвращает `~index` при отсутствии и любой из равных при дубликатах.
* `Array.Sort`/`List<T>.Sort` — нестабильный introsort; `OrderBy`/`ThenBy` — стабильный, но аллоцирующий.
* Никогда не вычитайте числа в `Compare` — используйте `CompareTo` или сравнение кортежей.

---

## 6. Деревья: обходы, BST, рекурсия vs итерация и trie

Обходы бинарного дерева делятся на два семейства. **DFS**: pre-order (узел → левое → правое; сериализация, копирование), in-order (левое → узел → правое; для BST даёт **отсортированный** порядок), post-order (дети → узел; когда ответ узла зависит от детей — высота, диаметр). **BFS** (level-order) идёт по уровням через очередь, фиксируя размер уровня перед его обработкой — минимальная глубина, «правый вид» дерева.

**BST** хранит инвариант: ключи левого поддерева меньше ключа узла, правого — больше. Поиск и вставка стоят O(h): O(log n) для сбалансированного дерева и O(n) для вырожденного (вставка отсортированных ключей превращает дерево в список). Поэтому в .NET `SortedSet<T>` и `SortedDictionary<TKey, TValue>` построены на **красно-чёрном дереве**; для запросов «ближайший ключ в диапазоне» есть `GetViewBetween(lower, upper)`, `Min` и `Max`. Типичная ошибка проверки BST — сравнивать узел только с детьми; правильно передавать вниз допустимые границы `(min, max)`.

**Рекурсия vs итерация.** Рекурсия короче, но расходует стек потока пропорционально высоте. Стек ограничен (порядка 1 МБ для основного потока в Windows), C# не гарантирует оптимизацию хвостовой рекурсии, а `StackOverflowException` **невозможно перехватить** — процесс завершается. Сеньорский подход: написать понятную рекурсивную версию, назвать риск и показать итеративную с явным `Stack<T>`; крайняя мера — поток с увеличенным стеком через `new Thread(start, maxStackSize)`.

**Trie (префиксное дерево)** хранит общий префикс строк один раз. Вставка, поиск слова и префикса — O(L) по длине строки, **независимо** от числа слов: автодополнение, поиск по префиксу артикулов и адресов. Цена — память: узел со словарём весит сотни байт. Для алфавита `a–z` используйте массив `Node?[26]`, а для статичного набора строк часто хватает отсортированного массива и бинарного поиска по префиксу.

```csharp
public sealed class TreeNode(int value, TreeNode? left = null, TreeNode? right = null)
{
    public int Value { get; } = value;
    public TreeNode? Left { get; set; } = left;
    public TreeNode? Right { get; set; } = right;
}

public static class TreeAlgorithms
{
    // Итеративный in-order: O(n) time, O(h) memory, без риска StackOverflow на вырожденном дереве.
    public static List<int> InOrder(TreeNode? root)
    {
        var result = new List<int>();
        var stack = new Stack<TreeNode>();
        TreeNode? current = root;
        while (current is not null || stack.Count > 0)
        {
            while (current is not null)       // спускаемся максимально влево
            {
                stack.Push(current);
                current = current.Left;
            }
            current = stack.Pop();
            result.Add(current.Value);
            current = current.Right;
        }
        return result;
    }

    // Проверка BST через границы, а не только сравнение с детьми. O(n) time, O(h) stack.
    public static bool IsValidBst(TreeNode? node, long min = long.MinValue, long max = long.MaxValue)
    {
        if (node is null) return true;
        if (node.Value <= min || node.Value >= max) return false;
        return IsValidBst(node.Left, min, node.Value) && IsValidBst(node.Right, node.Value, max);
    }
}

// Trie: Insert/Contains/CountWithPrefix за O(L), где L — длина строки.
public sealed class Trie
{
    private sealed class Node
    {
        public readonly Dictionary<char, Node> Children = new();
        public bool IsWord;
        public int PrefixCount; // сколько вставок прошло через узел (дубликаты учитываются)
    }

    private readonly Node _root = new();

    public void Insert(string word)
    {
        Node node = _root;
        foreach (char c in word)
        {
            if (!node.Children.TryGetValue(c, out Node? next))
            {
                next = new Node();
                node.Children[c] = next;
            }
            next.PrefixCount++;
            node = next;
        }
        node.IsWord = true;
    }

    public bool Contains(string word) => Find(word) is { IsWord: true };

    public int CountWithPrefix(string prefix)
    {
        ArgumentException.ThrowIfNullOrEmpty(prefix);
        return Find(prefix)?.PrefixCount ?? 0;
    }

    private Node? Find(string s)
    {
        Node node = _root;
        foreach (char c in s)
        {
            if (!node.Children.TryGetValue(c, out Node? next)) return null;
            node = next;
        }
        return node;
    }
}
```

**Ключевые тезисы:**
* In-order обход BST выдаёт отсортированную последовательность; BFS по уровням — очередь с фиксацией размера уровня.
* Операции BST стоят O(h): без балансировки дерево вырождается в список; `SortedSet<T>` — красно-чёрное дерево.
* `StackOverflowException` нельзя перехватить: для глубоких структур пишите итеративный обход с явным `Stack<T>`.
* Trie даёт O(L) на операцию независимо от числа слов, но дорог по памяти.

---

## 7. Графы: BFS/DFS, топологическая сортировка и Dijkstra на `PriorityQueue`

Первое решение — **представление**. Список смежности (`List<int>[]` или `Dictionary<TKey, List<TKey>>`) занимает O(V + E) и подходит для разреженных графов, которых большинство. Матрица смежности даёт проверку ребра за O(1), но стоит O(V²). Часто граф **неявный**: клетки сетки склада, состояния головоломки — соседей генерирует функция. Базовые обходы стоят O(V + E).

**BFS** обходит граф слоями через `Queue<T>` и находит **кратчайший путь по числу рёбер** в невзвешенном графе. Помечать вершину посещённой нужно **при постановке в очередь**, а не при извлечении — иначе вершина попадёт в очередь многократно. **DFS** — для компонент связности, поиска циклов и backtracking; цикл в ориентированном графе ищется раскраской: белая (не посещена), серая (в текущем пути), чёрная (обработана), ребро в серую — цикл.

**Топологическая сортировка** упорядочивает вершины DAG так, что каждое ребро ведёт «вперёд». Алгоритм Кана: посчитать входящие степени, положить в очередь вершины со степенью 0, извлекать и уменьшать степени соседей; если обработаны не все вершины — есть цикл. Это прямая модель бэкенд-задач: порядок миграций, сборка проектов по зависимостям, шаги workflow, разрешение зависимостей в DI-контейнере (ошибка «circular dependency» — найденный цикл).

**Dijkstra** ищет кратчайшие пути при **неотрицательных** весах. В `PriorityQueue<TElement, TPriority>` нет decrease-key, поэтому используется **ленивое удаление**: при улучшении расстояния вершина кладётся повторно, а устаревшие записи при извлечении пропускаются. Сложность O((V + E) log V). Смежные алгоритмы, которые стоит уметь назвать:
* отрицательные веса — Bellman–Ford за O(V·E), он же находит отрицательные циклы;
* веса 0 и 1 — 0-1 BFS на деке за O(V + E);
* есть эвристика расстояния (координаты на складе) — A*;
* «связаны ли вершины» при потоке новых рёбер — Union-Find (DSU).

```csharp
public static class GraphAlgorithms
{
    // Kahn: топологический порядок или null, если есть цикл. O(V + E) time и memory.
    public static List<int>? TopologicalSort(int n, IReadOnlyList<(int From, int To)> edges)
    {
        var adjacency = new List<int>[n];
        for (int i = 0; i < n; i++) adjacency[i] = [];
        var inDegree = new int[n];
        foreach (var (from, to) in edges)
        {
            adjacency[from].Add(to);
            inDegree[to]++;
        }

        var queue = new Queue<int>();
        for (int v = 0; v < n; v++)
            if (inDegree[v] == 0) queue.Enqueue(v);

        var order = new List<int>(n);
        while (queue.TryDequeue(out int v))
        {
            order.Add(v);
            foreach (int next in adjacency[v])
                if (--inDegree[next] == 0) queue.Enqueue(next);
        }
        return order.Count == n ? order : null; // не все вершины обработаны => цикл
    }

    // Dijkstra с ленивым удалением: O((V + E) log V) time, O(V + E) memory. Веса >= 0!
    public static long[] Dijkstra(List<(int To, int Weight)>[] graph, int source)
    {
        var dist = new long[graph.Length];
        Array.Fill(dist, long.MaxValue);
        dist[source] = 0;

        var pq = new PriorityQueue<int, long>();
        pq.Enqueue(source, 0);
        while (pq.TryDequeue(out int v, out long d))
        {
            if (d > dist[v]) continue;        // устаревшая запись вместо decrease-key
            foreach (var (to, weight) in graph[v])
            {
                long candidate = d + weight;
                if (candidate < dist[to])
                {
                    dist[to] = candidate;
                    pq.Enqueue(to, candidate);
                }
            }
        }
        return dist;                          // long.MaxValue — вершина недостижима
    }
}
```

**Ключевые тезисы:**
* Список смежности — O(V + E) и выбор по умолчанию; многие графы неявные (сетки, состояния).
* BFS даёт кратчайший путь в невзвешенном графе; помечайте вершину посещённой при постановке в очередь.
* Топологическая сортировка Кана строит порядок зависимостей и одновременно обнаруживает циклы.
* В `PriorityQueue` нет decrease-key: Dijkstra пишется с ленивым удалением; для отрицательных весов нужен Bellman–Ford.

---

## 8. Куча и top-K, слияние k отсортированных последовательностей, интервалы

**Куча** — полное дерево в массиве, где родитель не больше детей (min-heap): минимум за O(1), вставка и извлечение за O(log n), но без быстрого поиска произвольного элемента. В .NET 6+ это `PriorityQueue<TElement, TPriority>` — **4-арная** min-куча. Что важно знать:
* max-куча задаётся компаратором: `new PriorityQueue<string, int>(Comparer<int>.Create((a, b) => b.CompareTo(a)))`;
* порядок равных приоритетов **не гарантирован**; для FIFO среди равных добавьте порядковый номер в приоритет (кортеж `(priority, sequence)`);
* `UnorderedItems` перечисляет элементы в произвольном порядке;
* конструктор из коллекции и `EnqueueRange` строят кучу за O(n); `Remove` из .NET 9 работает за O(n) и не заменяет decrease-key.

**Top-K** («10 самых продаваемых SKU») решается min-кучей **размера k**: добавили элемент, и если размер больше k — выкинули минимум. Итог O(n log k) времени и O(k) памяти, причём на **потоке** данных, не помещающемся в память. Альтернативы: полная сортировка O(n log n) и quickselect O(n) в среднем (но O(n²) в худшем).

**Слияние k отсортированных последовательностей**: в куче лежат «головы» списков; извлекаем минимум и кладём следующий элемент того же списка — O(N log k). Это основа внешней сортировки, слияния отсортированных страниц с нескольких шардов и объединения логов по timestamp; наивное `SelectMany(...).OrderBy(...)` стоит O(N log N).

**Интервальные задачи** начинаются с сортировки по началу. Слияние пересечений — проход с расширением последнего результата; «минимум переговорок» — куча времён окончания или sweep line (события `+1`/`-1`). Первым делом уточните: интервалы **закрытые** `[s, e]` или **полуоткрытые** `[s, e)` — от этого зависит, пересекаются ли `[1, 3]` и `[3, 5]`. В бэкенде это бронирования слотов и окна доставки; в PostgreSQL пересечения запрещает exclusion constraint над `tstzrange` (`EXCLUDE USING gist`).

```csharp
using System.Runtime.InteropServices;

public static class HeapAndIntervals
{
    // Top-K частых: min-куча размера k. O(n + u log k) time, O(u) memory (u — уникальные).
    public static List<string> TopKFrequent(IEnumerable<string> items, int k)
    {
        var freq = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (string item in items)
            CollectionsMarshal.GetValueRefOrAddDefault(freq, item, out _)++;

        var heap = new PriorityQueue<string, int>(k + 1); // в корне — наименьшая частота
        foreach (var (item, count) in freq)
        {
            heap.Enqueue(item, count);
            if (heap.Count > k) heap.Dequeue();             // выкидываем самый редкий
        }

        var result = new List<string>(heap.Count);
        while (heap.TryDequeue(out string? item, out _)) result.Add(item);
        result.Reverse();                                   // от самых частых к редким
        return result;
    }

    // Слияние k отсортированных массивов: O(N log k) time, O(k) memory для кучи.
    public static List<int> MergeKSorted(IReadOnlyList<int[]> lists)
    {
        var heap = new PriorityQueue<(int List, int Index), int>(lists.Count);
        int total = 0;
        for (int i = 0; i < lists.Count; i++)
        {
            total += lists[i].Length;
            if (lists[i].Length > 0) heap.Enqueue((i, 0), lists[i][0]);
        }

        var merged = new List<int>(total);
        while (heap.TryDequeue(out var head, out int value))
        {
            merged.Add(value);
            int next = head.Index + 1;
            if (next < lists[head.List].Length)
                heap.Enqueue((head.List, next), lists[head.List][next]);
        }
        return merged;
    }

    // Слияние закрытых интервалов [Start, End]: O(n log n) из-за сортировки.
    public static List<(int Start, int End)> MergeIntervals(IEnumerable<(int Start, int End)> intervals)
    {
        var result = new List<(int Start, int End)>();
        foreach (var current in intervals.OrderBy(i => i.Start))
        {
            if (result.Count > 0 && result[^1].End >= current.Start)   // для [s, e) было бы >
                result[^1] = (result[^1].Start, Math.Max(result[^1].End, current.End));
            else
                result.Add(current);
        }
        return result;
    }
}
```

**Ключевые тезисы:**
* `PriorityQueue<TElement, TPriority>` — нестабильная 4-арная min-куча; max-куча задаётся компаратором, FIFO среди равных — порядковым номером.
* Top-K через min-кучу размера k — O(n log k) и O(k) памяти, работает на потоке.
* Слияние k источников через кучу голов — O(N log k): основа внешней сортировки и слияния результатов шардов.
* Интервальные задачи начинаются с сортировки по началу и уточнения границ: закрытые или полуоткрытые.

---

## 9. Динамическое программирование: мемоизация, knapsack, LIS, edit distance

**DP** применимо, когда есть **оптимальная подструктура** и **перекрывающиеся подзадачи**. Признаки: «минимум/максимум», «сколько способов», «можно ли», а наивный перебор экспоненциален. Проговаривайте рецепт: 1) **состояние** — что означает `dp[i]` или `dp[i, j]`; 2) **переход**; 3) **база**; 4) **порядок вычисления**; 5) где **ответ**.

**Top-down (мемоизация)** — рекурсия плюс кэш посчитанных состояний (`int?[]` или `Dictionary` для разреженных). Его проще вывести из перебора, и он считает только достижимые состояния, но платит глубиной рекурсии и накладными расходами на вызовы. **Bottom-up (табуляция)** заполняет таблицу циклами: нет риска переполнения стека, быстрее и позволяет хранить только последние строки таблицы (rolling array).

**Рюкзак 0/1**: `dp[c]` — лучшая ценность при вместимости `c`, переход `dp[c] = max(dp[c], dp[c - w] + v)`. Сложность O(n·W) — **псевдополиномиальная**: при W порядка 10^9 подход не работает. В одномерной версии вместимость перебирается **справа налево**, чтобы предмет брался не более раза; слева направо получается неограниченный рюкзак (размен монет).

**LIS** классически решается за O(n²), а сеньорская версия — за O(n log n): `tails[len - 1]` — минимальный последний элемент возрастающей подпоследовательности длины `len`; массив отсортирован, позицию находит бинарный поиск. **Edit distance (Левенштейн)** — минимум вставок, удалений и замен: `dp[i, j]` через три соседние клетки, O(n·m) времени и O(min(n, m)) памяти на двух строках. В бэкенде это нечёткий поиск артикулов с опечатками, но по всей таблице его считают средствами БД (`pg_trgm`) или поискового движка, а не циклом в C#.

```csharp
public static class DynamicProgramming
{
    // Top-down: минимум монет для суммы (-1, если нельзя). O(amount * coins) time, O(amount) memory.
    // Глубина рекурсии до amount / minCoin — при больших суммах предпочтителен bottom-up.
    public static int MinCoins(int[] coins, int amount)
    {
        var memo = new int?[amount + 1];
        return Solve(amount);

        int Solve(int rest)
        {
            if (rest == 0) return 0;
            if (memo[rest] is int cached) return cached;

            int best = int.MaxValue;
            foreach (int coin in coins)
            {
                if (coin > rest) continue;
                int sub = Solve(rest - coin);
                if (sub >= 0 && sub + 1 < best) best = sub + 1;
            }
            int answer = best == int.MaxValue ? -1 : best;
            memo[rest] = answer;
            return answer;
        }
    }

    // Рюкзак 0/1: O(n * W) time, O(W) memory. Вместимость обходим СПРАВА НАЛЕВО.
    public static int Knapsack(int[] weights, int[] values, int capacity)
    {
        var dp = new int[capacity + 1];       // dp[c] — лучшая ценность при вместимости c
        for (int i = 0; i < weights.Length; i++)
            for (int c = capacity; c >= weights[i]; c--)
                dp[c] = Math.Max(dp[c], dp[c - weights[i]] + values[i]);
        return dp[capacity];
    }

    // LIS (строго возрастающая) за O(n log n) time, O(n) memory.
    public static int LengthOfLis(ReadOnlySpan<int> nums)
    {
        var tails = new List<int>(nums.Length); // всегда строго отсортирован
        foreach (int x in nums)
        {
            int idx = tails.BinarySearch(x);
            if (idx < 0) idx = ~idx;           // позиция вставки
            if (idx == tails.Count) tails.Add(x);
            else tails[idx] = x;               // улучшаем хвост подпоследовательности длины idx + 1
        }
        return tails.Count;
    }

    // Расстояние Левенштейна: O(n * m) time, O(min(n, m)) memory — две строки таблицы.
    public static int EditDistance(string a, string b)
    {
        if (a.Length < b.Length) (a, b) = (b, a); // b — более короткая строка
        var prev = new int[b.Length + 1];
        var curr = new int[b.Length + 1];
        for (int j = 0; j <= b.Length; j++) prev[j] = j; // из пустого префикса a — только вставки

        for (int i = 1; i <= a.Length; i++)
        {
            curr[0] = i;
            for (int j = 1; j <= b.Length; j++)
            {
                int replaceCost = a[i - 1] == b[j - 1] ? 0 : 1;
                curr[j] = Math.Min(
                    Math.Min(prev[j] + 1,       // удаление
                             curr[j - 1] + 1),  // вставка
                    prev[j - 1] + replaceCost); // замена или совпадение
            }
            (prev, curr) = (curr, prev);
        }
        return prev[b.Length];
    }
}
```

**Ключевые тезисы:**
* DP = оптимальная подструктура + перекрывающиеся подзадачи; проговаривайте состояние, переход, базу, порядок и ответ.
* Мемоизация проще выводится из перебора, но рискует переполнить стек; табуляция быстрее и экономит память.
* Рюкзак 0/1 — O(n·W) с обходом вместимости справа налево; слева направо — неограниченный рюкзак.
* LIS — O(n log n) через массив хвостов и бинарный поиск, edit distance — O(n·m) времени и O(min(n, m)) памяти.

---

## 10. Конкурентные задачи на собеседовании: producer/consumer, rate limiter, потокобезопасный LRU cache

На Senior-собеседованиях часто дают задачу «напишите потокобезопасный X». Проверяют инженерное мышление: какие **инварианты** сохраняются под конкурентным доступом, какие **составные операции** атомарны, где нужен backpressure, как поддержана отмена через `CancellationToken` и как тестировать код, зависящий от времени (`TimeProvider`, в тестах — `FakeTimeProvider` из `Microsoft.Extensions.TimeProvider.Testing`). Два жёстких правила: под `lock` нет I/O и внешнего кода, а `await` внутри `lock` — ошибка компиляции; для асинхронных критических секций используют `SemaphoreSlim(1, 1)` с `WaitAsync`.

**Producer/consumer** решается через `System.Threading.Channels`. `Channel.CreateBounded<T>` с `BoundedChannelFullMode.Wait` даёт **backpressure**: при полном буфере `WriteAsync` продюсера ждёт, а не раздувает память. Режимы `DropOldest`/`DropNewest`/`DropWrite` подходят для телеметрии, unbounded-канал при медленном консьюмере — потенциальная утечка. Продюсер завершает канал через `Writer.Complete()` или `TryComplete(exception)`, консьюмеры читают `await foreach` по `ReadAllAsync(ct)`.

**Rate limiter** — алгоритмы, которые нужно уметь сравнить:
* **Fixed window** — счётчик на интервал; прост, но допускает всплеск ×2 на стыке окон;
* **Sliding window log** — таймстемпы запросов; точен, но O(лимит) памяти на клиента;
* **Sliding window counter** — взвешенная сумма текущего и предыдущего окна; компромисс;
* **Token bucket** — пополнение r токенов в секунду до ёмкости b: всплески до b при средней скорости r. Самый частый ответ.

В продакшене есть `System.Threading.RateLimiting` (`TokenBucketRateLimiter`, `SlidingWindowRateLimiter`, `ConcurrencyLimiter` и др.) и middleware `AddRateLimiter`/`UseRateLimiter` (.NET 7+). Но они локальны для процесса: при 5 подах лимит фактически умножается на 5, и для глобального нужен общий счётчик (атомарный Lua-скрипт в Redis) или лимит на API Gateway.

**LRU cache** с O(1) строится из `Dictionary` (ключ → узел) и `LinkedList<T>` (голова — самый свежий, хвост — кандидат на вытеснение). Подвох: **чтение тоже модифицирует структуру** (переносит узел в голову), поэтому `ReaderWriterLockSlim` не помогает, а `ConcurrentDictionary` + отдельный список не дают атомарности «найти + переместить + вытеснить». Корректный базовый ответ — один `lock`; под высокой конкуренцией — **шардирование** на N независимых LRU, в продакшене — `MemoryCache` с `SizeLimit` (не строгий LRU) или библиотеки вроде `BitFaster.Caching`.

```csharp
using System.Diagnostics.CodeAnalysis;
using System.Threading.Channels;

// Потокобезопасный LRU: O(1) на TryGet/Set. Один lock защищает и словарь, и список.
public sealed class LruCache<TKey, TValue> where TKey : notnull
{
    private readonly int _capacity;
    private readonly Dictionary<TKey, LinkedListNode<(TKey Key, TValue Value)>> _map;
    private readonly LinkedList<(TKey Key, TValue Value)> _order = new(); // голова — самый свежий
    private readonly Lock _lock = new(); // .NET 9 / C# 13; на .NET 8 — private readonly object

    public LruCache(int capacity)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(capacity);
        _capacity = capacity;
        _map = new Dictionary<TKey, LinkedListNode<(TKey Key, TValue Value)>>(capacity);
    }

    public bool TryGet(TKey key, [MaybeNullWhen(false)] out TValue value)
    {
        lock (_lock)
        {
            if (!_map.TryGetValue(key, out var node))
            {
                value = default;
                return false;
            }
            _order.Remove(node);              // O(1): удаление по ссылке на узел
            _order.AddFirst(node);            // чтение меняет порядок => это тоже запись
            value = node.Value.Value;
            return true;
        }
    }

    public void Set(TKey key, TValue value)
    {
        lock (_lock)
        {
            if (_map.TryGetValue(key, out var existing))
            {
                existing.Value = (key, value);
                _order.Remove(existing);
                _order.AddFirst(existing);
                return;
            }
            if (_map.Count == _capacity)
            {
                var lru = _order.Last!;       // хвост — давно не использованный
                _order.RemoveLast();
                _map.Remove(lru.Value.Key);
            }
            _map[key] = _order.AddFirst((key, value));
        }
    }
}

// Token bucket: ёмкость capacity, пополнение refillPerSecond токенов/с. O(1) на запрос.
public sealed class TokenBucket
{
    private readonly int _capacity;
    private readonly double _refillPerSecond;
    private readonly TimeProvider _time;       // в тестах — FakeTimeProvider
    private readonly Lock _lock = new();
    private double _tokens;
    private long _lastTimestamp;

    public TokenBucket(int capacity, double refillPerSecond, TimeProvider time)
    {
        _capacity = capacity;
        _refillPerSecond = refillPerSecond;
        _time = time;
        _tokens = capacity;
        _lastTimestamp = time.GetTimestamp();
    }

    public bool TryAcquire()
    {
        lock (_lock)
        {
            long now = _time.GetTimestamp();
            double elapsedSeconds = _time.GetElapsedTime(_lastTimestamp, now).TotalSeconds;
            _lastTimestamp = now;
            _tokens = Math.Min(_capacity, _tokens + elapsedSeconds * _refillPerSecond);
            if (_tokens < 1) return false;
            _tokens -= 1;
            return true;
        }
    }
}

// Producer/consumer с backpressure на bounded Channel.
public static class PipelineDemo
{
    public static async Task RunAsync(CancellationToken ct)
    {
        var channel = Channel.CreateBounded<int>(new BoundedChannelOptions(capacity: 100)
        {
            FullMode = BoundedChannelFullMode.Wait, // продюсер ждёт, память не растёт
            SingleWriter = true
        });

        Task producer = Task.Run(async () =>
        {
            try
            {
                for (int i = 0; i < 1_000; i++)
                    await channel.Writer.WriteAsync(i, ct);
                channel.Writer.Complete();
            }
            catch (Exception ex)
            {
                channel.Writer.TryComplete(ex);     // консьюмеры увидят ошибку и не зависнут
            }
        }, ct);

        Task[] consumers = Enumerable.Range(0, 4).Select(_ => Task.Run(async () =>
        {
            await foreach (int item in channel.Reader.ReadAllAsync(ct))
                await Task.Delay(1, ct);            // имитация обработки item
        }, ct)).ToArray();

        await Task.WhenAll(consumers.Append(producer));
    }
}
```

**Ключевые тезисы:**
* Начинайте с инвариантов и атомарности составных операций; под `lock` — никакого I/O и `await` (для async — `SemaphoreSlim`).
* Bounded `Channel<T>` с `FullMode.Wait` — стандартный producer/consumer с backpressure; ошибки продюсера передавайте через `TryComplete(exception)`.
* Token bucket — самый частый ответ про rate limiter; встроенные лимитеры локальны для процесса и не глобальны для нескольких подов.
* В LRU чтение меняет порядок, поэтому нужен один общий `lock` (или шардирование), а не `ConcurrentDictionary` + отдельный список.

---

## 11. Как вести себя на live-coding: уточнение требований, тест-кейсы, проговаривание и оптимизация

Live-coding оценивает не только правильность, но и то, **как вы думаете**: уточнение задачи, декомпозицию, обоснование сложности, читаемость и самопроверку. Молча написанное идеальное решение часто проигрывает хорошему решению, которое кандидат вёл вслух: интервьюер не может оценить коммуникацию и работу с неопределённостью, если не слышал рассуждений. От Senior дополнительно ждут вопросов о продакшен-контексте: что будет при росте данных в 100 раз, где граница потокобезопасности, как это тестировать.

Алгоритм поведения на 45-минутной сессии:
* **Уточнить требования (3–5 минут)**: размеры и диапазоны, пустой вход и `null`, дубликаты, отрицательные числа, отсортирован ли вход, можно ли его мутировать, что возвращать при отсутствии ответа, ASCII или Unicode.
* **Записать тест-кейсы до кода**: обычный случай, пустой вход, один элемент, все одинаковые, `int.MaxValue`/`int.MinValue`.
* **Озвучить brute force и его сложность** — это страховка и точка отсчёта.
* **Оптимизировать**: что вычисляется повторно, какой паттерн подходит; согласовать подход до написания кода.
* **Писать код** с понятными именами и маленькими вспомогательными методами, затем **прогнать примеры вручную** и назвать итоговую сложность.

Паттерн часто читается из формулировки: «отсортированный массив» — бинарный поиск или два указателя; «непрерывный подмассив» — окно или префиксные суммы; «встречали ли раньше» — хеш-таблица; «ближайший больший» — монотонный стек; «top-K, слить k списков» — куча; «минимальное X, при котором возможно» — поиск по ответу; «зависимости» — топологическая сортировка; «кратчайший путь» — BFS или Dijkstra; «сколько способов» — DP.

Специфика C#: знайте API без подсказок IDE — `PriorityQueue`, `TryGetValue`, `TryDequeue`, `Array.Sort` с лямбдой, `StringBuilder`, `AsSpan`. LINQ допустим, но объясняйте его стоимость (`Where(...).Count() > 0` вместо `Any()`, `Contains` у `List` в цикле). Помните про переполнение `int`, про `Math.Abs(int.MinValue)`, бросающий `OverflowException`, и про то, что `char` — UTF-16 code unit, а не «буква».

Если застряли — говорите: «Вижу O(n²), думаю, как убрать внутренний цикл — вероятно, хеш-таблицей». Принятая подсказка — нормальная часть процесса, а пять минут молчания — красный флаг. Для релокации в Японию: в международных командах Токио технические интервью часто проводятся на английском, поэтому отрепетируйте фразы «Let me clarify the constraints first», «The brute-force approach would be O(n²) because…», «Let me walk through an example to verify» и тренируйте решение задач **вслух** с таймером.

```csharp
using System.Runtime.InteropServices;
using Xunit;

// Задача: индекс первого неповторяющегося символа строки или -1.
// Уточнения вслух: пустая строка допустима; регистр учитываем ('a' != 'A');
// алфавит — произвольный UTF-16, поэтому Dictionary, а не int[26]; вход не мутируем.
// Brute force: для каждого символа считаем вхождения — O(n^2). Оптимум: два прохода — O(n).
public static class FirstUnique
{
    // O(n) time, O(k) memory, где k — число различных символов.
    public static int Find(string s)
    {
        ArgumentNullException.ThrowIfNull(s);

        var counts = new Dictionary<char, int>();
        foreach (char c in s)
            CollectionsMarshal.GetValueRefOrAddDefault(counts, c, out _)++;

        for (int i = 0; i < s.Length; i++)
            if (counts[s[i]] == 1) return i;

        return -1;
    }
}

// Тест-кейсы, записанные ДО кода: обычные, граничные и «ловушки» из уточнений.
public sealed class FirstUniqueTests
{
    [Theory]
    [InlineData("leetcode", 0)]
    [InlineData("loveleetcode", 2)]
    [InlineData("aabb", -1)]   // уникальных нет
    [InlineData("", -1)]       // пустая строка
    [InlineData("z", 0)]       // один символ
    [InlineData("aA", 0)]      // регистр различается
    public void Find_ReturnsExpectedIndex(string input, int expected) =>
        Assert.Equal(expected, FirstUnique.Find(input));

    [Fact]
    public void Find_Null_Throws() =>
        Assert.Throws<ArgumentNullException>(() => FirstUnique.Find(null!));
}
```

**Ключевые тезисы:**
* Порядок: уточнить требования → тест-кейсы → brute force → оптимизация → код → ручной прогон → сложность.
* Отсортированность, непрерывность, top-K, зависимости и «сколько способов» почти однозначно указывают на паттерн.
* Знайте ключевые API C# наизусть и умейте объяснить стоимость LINQ, переполнения и UTF-16.
* Думайте вслух, а для интервью в Японии отрепетируйте те же рассуждения на английском.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Почему `List<T>.Add` называют O(1), если при росте он копирует весь массив?*
   * **Слабый ответ:** «Копирование бывает редко, поэтому его можно не учитывать».
   * **Сильный ответ сеньора:** «Это амортизированная оценка: ёмкость удваивается, суммарно при n вставках копируется меньше 2n элементов. Но отдельный `Add` на границе роста стоит O(n) и может выделить массив в LOH — для горячего пути это пик latency и нагрузка на GC. При известном размере передаю `capacity` или вызываю `EnsureCapacity`».

2. **Вопрос:** *Поиск в `Dictionary` — это всегда O(1)?*
   * **Слабый ответ:** «Да, словарь — хеш-таблица, поиск всегда за константу».
   * **Сильный ответ сеньора:** «O(1) — средняя оценка, в худшем случае O(n): плохой `GetHashCode` складывает ключи в один бакет, плюс атака hash flooding — поэтому хеш строк рандомизирован per-process. Изменяемый ключ после вставки просто перестаёт находиться. Ключи делаю иммутабельными (`record struct`, `HashCode.Combine`) и явно задаю `StringComparer.Ordinal`».

3. **Вопрос:** *В `PriorityQueue` нет decrease-key. Как реализовать Dijkstra без потери сложности?*
   * **Слабый ответ:** «Перестраивать очередь при каждом обновлении расстояния».
   * **Сильный ответ сеньора:** «Ленивое удаление: при улучшении расстояния кладу вершину повторно, а при извлечении пропускаю устаревшие записи через `if (d > dist[v]) continue;`. Куча растёт до O(E), но сложность остаётся O((V + E) log V), так как log E ≤ 2 log V. `Remove` из .NET 9 — O(n) и не подходит. И уточню, что веса неотрицательные, иначе нужен Bellman–Ford».

4. **Вопрос:** *Рекурсивный DFS по графу зависимостей прошёл тесты. Что случится в проде на графе из миллиона вершин?*
   * **Слабый ответ:** «Будет медленно, но мы поймаем исключение и вернём ошибку».
   * **Сильный ответ сеньора:** «На длинной цепочке глубина рекурсии упрётся в размер стека, и `StackOverflowException` нельзя перехватить — процесс завершится, под уйдёт в рестарт. C# не гарантирует оптимизацию хвостовой рекурсии. Для данных, размер которых я не контролирую, пишу обход на явном `Stack<T>`».

5. **Вопрос:** *На ревью видишь `items.Sort((a, b) => a.Price - b.Price)`. Что не так?*
   * **Слабый ответ:** «Всё нормально, стандартная сортировка по возрастанию».
   * **Сильный ответ сеньора:** «Разность двух `int` может переполниться и поменять знак — компаратор станет нетранзитивным, порядок будет неверным, а `Array.Sort` может бросить `InvalidOperationException`. Правильно — `a.Price.CompareTo(b.Price)` или сравнение кортежей».

6. **Вопрос:** *Нужно отсортировать заказы по статусу, сохранив порядок поступления внутри статуса. Хватит `List<T>.Sort`?*
   * **Слабый ответ:** «Да, сортировка сохраняет порядок одинаковых элементов».
   * **Сильный ответ сеньора:** «Нет: `List<T>.Sort` — introsort, он нестабилен. Либо `OrderBy(o => o.Status)` — он документированно стабилен, либо полный порядок с вторичным ключом (время создания, последовательный Id) — тогда результат детерминирован между запусками независимо от стабильности».

7. **Вопрос:** *Почему потокобезопасный LRU нельзя собрать из `ConcurrentDictionary` и `ConcurrentQueue` без общей блокировки?*
   * **Слабый ответ:** «Можно: обе коллекции потокобезопасные, значит, и кэш тоже».
   * **Сильный ответ сеньора:** «Потокобезопасность каждой коллекции не делает атомарной составную операцию „найти — переместить — вытеснить — удалить из словаря“: между шагами другой поток увидит несогласованное состояние, размер превысит ёмкость. В LRU даже чтение меняет порядок. Базовое решение — `Dictionary` + `LinkedList` под одним `lock`, при высокой конкуренции — шардирование или готовые решения».

8. **Вопрос:** *Мы поставили `TokenBucketRateLimiter` на 100 запросов в секунду, а партнёр видит около 500. Почему?*
   * **Слабый ответ:** «В библиотеке баг, нужно написать свой лимитер».
   * **Сильный ответ сеньора:** «Лимитеры `System.Threading.RateLimiting` хранят состояние в памяти процесса: пять подов пропускают по 100. Для глобального лимита нужно общее состояние — счётчик в Redis с атомарным Lua-скриптом или лимит на API Gateway; как приближение — делить лимит на число инстансов с учётом автоскейлинга. Ещё проверю ключ партиционирования лимита».

9. **Вопрос:** *Можно ли на live-coding писать на LINQ?*
   * **Слабый ответ:** «LINQ всегда медленный, на собеседовании лучше писать только циклы».
   * **Сильный ответ сеньора:** «Можно, если я озвучиваю стоимость. `ToDictionary` или `GroupBy` для подсчёта — O(n) и читаемо. Опасны скрытые квадратичные конструкции: `Contains` у `List` или `Where(...).Count()` в цикле, `OrderBy(...).First()` вместо `MinBy`, повторное перечисление отложенного `IEnumerable`. Пишу читаемо и сразу называю сложность каждого вызова».

10. **Вопрос:** *Ты не знаешь оптимального решения задачи на live-coding. Твои действия?*
    * **Слабый ответ:** «Молча думать, пока не придёт идея, или сказать, что такую задачу не решал».
    * **Сильный ответ сеньора:** «Уточню ограничения — они подсказывают целевую сложность. Озвучу и при необходимости напишу brute force с оценкой: это рабочее решение и база для оптимизации. Дальше ищу повторные вычисления и перебираю паттерны вслух. Если застрял — говорю, где именно, и принимаю подсказку: работающий brute force с планом оптимизации лучше пустого редактора».

---

## Практические лабораторные работы

### Лаба 1: Бенчмарк коллекций на BenchmarkDotNet
1. Создай проект `dotnet new console -n CollectionsBench` на .NET 8/10, добавь пакет `BenchmarkDotNet`, атрибуты `[MemoryDiagnoser]` и `[Params(10, 100, 1_000, 100_000)]` для размера N.
2. Сравни поиск существующего и отсутствующего элемента: `List<int>.Contains`, `HashSet<int>`, `FrozenSet<int>`, `Array.BinarySearch` и `SortedSet<int>`.
3. Добавь бенчмарки вставки: `List<int>.Add` с `capacity` и без, `Insert(0, x)`, `LinkedList<int>.AddFirst`, `Queue<int>.Enqueue`; запусти через `dotnet run -c Release`.
4. **Критерий проверки:** Таблица результатов показывает N, начиная с которого `HashSet`/`FrozenSet` обгоняет линейный поиск, линейный рост `Insert(0, x)` и отсутствие аллокаций на рост при заданном `capacity`; каждый результат объяснён через Big-O и локальность памяти.

### Лаба 2: Паттерны с рандомизированными тестами против brute force
1. Создай библиотеку `Algorithms` и тестовый проект xUnit; перенеси `LowerBound`, `LongestUniqueSubstring`, `SubarraysWithSum`, `SlidingWindowMax`, `MergeIntervals` и `LengthOfLis` из этого блока.
2. Для каждой функции напиши наивную эталонную версию (O(n²) или полный перебор) и `[Theory]` с граничными случаями: пустой вход, один элемент, все одинаковые, отрицательные числа, `int.MaxValue`.
3. Добавь рандомизированный тест: 1 000 итераций с `new Random(seed)`, массивы длиной 0–50, сравнение с эталоном и вывод seed в сообщении об ошибке.
4. **Критерий проверки:** `dotnet test` зелёный, а при намеренной порче (замена `<` на `<=` в `LowerBound`) рандомизированный тест падает и печатает seed, по которому ошибка воспроизводится детерминированно.

### Лаба 3: Маршруты по складу — BFS, Dijkstra и топологическая сортировка
1. Сгенерируй сетку склада 200×200 (`.` — проход, `#` — стеллаж, 25% препятствий, фиксированный seed) и реализуй кратчайший путь по сетке через BFS.
2. Реализуй Dijkstra на `PriorityQueue<int, long>` для той же сетки, где вход в зону «холодильник» стоит 5, а обычный шаг — 1; проверь тестом, что при всех весах 1 результат совпадает с BFS, а отрицательный вес отклоняется через `ArgumentException`.
3. Реализуй `TopologicalSort` для операций комплектации («собрать → упаковать → промаркировать → отгрузить») и тест, обнаруживающий искусственно добавленный цикл.
4. **Критерий проверки:** Все тесты зелёные, Dijkstra на графе из 10^5 вершин и 4·10^5 рёбер укладывается в секунду, и ты можешь объяснить, зачем помечать вершину при постановке в очередь в BFS и зачем проверка `d > dist[v]` в Dijkstra.

### Лаба 4: Потокобезопасный LRU и rate limiter под нагрузкой
1. Реализуй `LruCache<TKey, TValue>` из раздела 10 и `ShardedLruCache<TKey, TValue>` на 16 шардах с выбором по `(uint)key.GetHashCode() % 16`.
2. Напиши стресс-тест: 8 параллельных задач по 100 000 случайных `TryGet`/`Set`, после каждой операции под блокировкой проверяй инвариант «размер словаря равен размеру списка и не превышает ёмкость»; сравни оба варианта на BenchmarkDotNet при 1, 4 и 8 потоках.
3. Протестируй `TokenBucket` с `FakeTimeProvider`: исчерпай бакет, вызови `Advance(TimeSpan.FromMilliseconds(500))` и проверь число восстановившихся токенов.
4. **Критерий проверки:** Стресс-тест проходит 20 прогонов подряд без нарушения инвариантов, шардированная версия выигрывает при 8 потоках, а тест лимитера детерминирован и не содержит `Thread.Sleep` или `Task.Delay`.

### Лаба 5: Мок-интервью с таймером и записью
1. Выбери две задачи на разные паттерны (например, «group anagrams» и «минимальная вместимость за D дней») и поставь таймер на 45 минут.
2. Включи запись экрана с голосом и решай в редакторе без автодополнения, проговаривая уточнения, тест-кейсы, brute force, оптимизацию, dry run и сложность (вторую задачу — на английском).
3. Перенеси решения в проект с xUnit, прогони записанные тест-кейсы и пересмотри запись по чек-листу из раздела 11.
4. **Критерий проверки:** Обе задачи решены за 45 минут, тесты зелёные не более чем после одного исправления, все пункты чек-листа выполнены, а пауз молчания дольше минуты на записи нет.

---
