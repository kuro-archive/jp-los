# Блок 5 (Часть 1): Брокеры, RabbitMQ, MassTransit и надёжная доставка (учебник уровня Middle .NET Backend)

---

## 1. RabbitMQ под капотом: AMQP-модель, маршрутизация, подтверждения и QoS

В распределённых и микросервисных системах брокер сообщений решает проблему жёсткого связывания (tight coupling): вместо того чтобы API синхронно вызывал внешний сервис (например, Telegram-бот или сервис уведомлений) и ждал ответа, API публикует сообщение в RabbitMQ, а воркеры вычитывают его в фоне (loose coupling). Это даёт три фундаментальных преимущества: API отвечает клиенту мгновенно, при падении потребителя сообщения накапливаются в очереди и не теряются, а масштабировать обработку можно простым добавлением новых консьюмеров.

В отличие от линейных логов вроде Kafka, в RabbitMQ (AMQP-модель) продюсеры отправляют сообщения не напрямую в очередь, а в **Exchange** (обменник) — маршрутизатор-посредник, который распределяет сообщения по очередям (**Queue**) на основе правил привязки (**Binding**) и ключа маршрутизации (**Routing Key**). Консьюмеры подписываются именно на очереди: сообщение из одной очереди в стандартном режиме доставляется только одному консьюмеру, тогда как один Exchange через разные привязки может разослать копии сообщения сразу в несколько очередей.

В RabbitMQ выделяют четыре основных типа Exchange, которые отличаются логикой и стоимостью маршрутизации:
* **Direct** — доставляет сообщение в очередь при точном совпадении `routing key` (работает максимально быстро за счёт прямого сопоставления ключей).
* **Topic** — маршрутизирует сообщения по шаблону/маске (поддерживает подстановки вроде `*` и `#` в `routing key`). Это самый универсальный тип: например, если к одному Exchange привязаны три очереди, Topic позволяет доставить сообщение ровно в две из них, отсекая третью. При использовании масок он медленнее Direct, так как движку нужно сопоставлять паттерны.
* **Fanout** — рассылает копию сообщения абсолютно во все привязанные очереди, полностью игнорируя ключ маршрутизации (чистый broadcast).
* **Headers** — маршрутизирует на основе нескольких заголовков сообщения; работает медленнее остальных из-за необходимости проверять набор атрибутов.

На стороне потребителя RabbitMQ работает в режиме подтверждений (**acknowledgement mode**). Когда брокер передаёт сообщение консьюмеру, оно не удаляется сразу, а переходит в статус `Unacked` (временно блокируется и скрывается от других воркеров). Если обработка прошла успешно, консьюмер отправляет `Ack`, и брокер удаляет сообщение. Если в консьюмере произошёл сбой или разорвалось соединение, возвращается явный или неявный `Nack`, и сообщение возвращается в очередь (статус `Ready`) для повторной доставки.

Чтобы один быстрый воркер (или упавший консьюмер с утечкой) не забирал на себя всю очередь в память, настраивается **PrefetchCount (QoS)** — лимит неподтверждённых сообщений (`Unacked`), которые брокер может одновременно отдать одному каналу/потребителю (в продакшене для MassTransit поверх RabbitMQ рекомендуют значения порядка `16–32` на экземпляр воркера). Важно также правильно работать с каналами (`IChannel`) при прямом использовании клиента RabbitMQ: создание нового канала на каждое сообщение бьёт по производительности, а шаринг одного канала на все потоки нарушает потокобезопасность. Если сообщение не удаётся обработать даже после всех попыток («ядовитое» сообщение), его сбрасывают в **Dead Letter Exchange (DLX)** — специальный обменник, направляющий сбойные сообщения в очередь ошибок (Dead Letter Queue) для последующего разбора.

*(Примечание по источникам: в загруженных материалах подробно описаны Exchange (Direct, Topic, Fanout, Headers), Queue, каналы, режим Ack/Nack, PrefetchCount и DLX; однако протокольный механизм **Publisher Confirms** (подтверждение брокер → продюсер), детали различия **BasicNack vs BasicReject** (флаг `multiple`) и настройка **TTL** на уровне очередей/сообщений RabbitMQ (`x-message-ttl`) в источниках не раскрыты.)*

```json
// Пример структуры конфигурации топологии RabbitMQ (Exchange -> Bindings -> Queues + DLX)
{
  "rabbitmq_topology": {
    "exchanges": [
      { "name": "orders.events", "type": "topic", "durable": true },
      { "name": "orders.dlx", "type": "fanout", "durable": true }
    ],
    "queues": [
      {
        "name": "orders.notifications.queue",
        "durable": true,
        "arguments": {
          "x-dead-letter-exchange": "orders.dlx"
        }
      },
      { "name": "orders.dead-letter.queue", "durable": true }
    ],
    "bindings": [
      { "source": "orders.events", "destination": "orders.notifications.queue", "routing_key": "order.created.*" },
      { "source": "orders.dlx", "destination": "orders.dead-letter.queue", "routing_key": "" }
    ]
  }
}
```

**Ключевые тезисы:**
* Продюсер отправляет сообщения в **Exchange**, а консьюмер читает из **Queue**; связь между ними задаётся через **Binding**.
* `Direct` ищет точное совпадение ключа, `Topic` маршрутизирует по маскам (`*`, `#`), `Fanout` шлёт во все привязанные очереди, `Headers` фильтрует по заголовкам.
* Режим `Ack`/`Nack` удерживает сообщение в статусе `Unacked` до подтверждения; `PrefetchCount` ограничивает число таких сообщений на одного воркера.
* Необрабатываемые «ядовитые» сообщения перенаправляются через **Dead Letter Exchange (DLX)** в отдельную очередь ошибок.

---

## 2. MassTransit поверх RabbitMQ: Send vs Publish, Retry vs Redelivery и конкурентность

**MassTransit** выступает высокоуровневой шиной сообщений (Message Bus) поверх нативного клиента RabbitMQ. Вместо ручного управления соединениями, каналами, сериализацией JSON и привязками Exchange/Queue, MassTransit автоматически настраивает конвейер обработки сообщений (middleware pipeline), управляет жизненным циклом консьюмеров и интегрируется с DI-контейнером ASP.NET Core.

При отправке сообщений в MassTransit разделяют две семантики, для которых в DI регистрируются два разных `Scoped`-интерфейса:
* **`IPublishEndpoint` (`Publish`)** — модель публикации-подписки (Pub/Sub) для **событий** (например, `OrderCreatedIntegrationEvent`). Отправитель не знает, сколько и какие сервисы подпишутся на это событие; MassTransit маршрутизирует его через обменники всем заинтересованным консьюмерам.
* **`ISendEndpointProvider` (`Send`)** — адресная отправка **команд** конкретному получателю в конкретную очередь. Благодаря `Scoped`-регистрации оба интерфейса могут делить единый контейнерный скоуп с `DbContext`.

Для отказоустойчивости консьюмеров MassTransit предоставляет многоуровневую цепочку middleware-политик, где крайне важно не путать **Retry** и **Redelivery**:
* **`UseMessageRetry`** (например, `r.Immediate(5)` или экспоненциальный backoff) — повторно запускает метод `Consume` **в памяти текущего процесса**, не возвращая сообщение брокеру (сообщение остаётся заблокированным в `Unacked`). Подходит только для кратковременных транзиентных сбоев (секунды). Категорически нельзя ретраить ошибки бизнес-ограничений (validation/domain errors), которые никогда не пройдут при повторе.
* **`UseDelayedRedelivery`** (отложенная повторная доставка) — **возвращает сообщение обратно в брокер** с задержкой на минуты или часы, используя плагин/обменник типа `x-delayed-message`. Это освобождает поток и память воркера, когда внешняя зависимость (например, платёжный шлюз или база) недоступна длительное время.
* **`UseCircuitBreaker`** — аварийный размыкатель цепи: при превышении порога ошибок временно останавливает чтение очереди, чтобы не добивать деградировавшую зависимость.

Для контроля нагрузки на БД и пул потоков в настройках Receive Endpoint задают **`ConcurrentMessageLimit`** (максимальное число одновременно выполняемых консьюмеров) в связке с **`PrefetchCount`**. При деградации очередей RabbitMQ (когда `Ready` растёт, а `Unacked` упирается в потолок без подтверждений из-за зависших транзакций БД или `.Result`/`.Wait()` в коде) именно снижение `PrefetchCount` и `ConcurrentMessageLimit` до `16–32` стабилизирует потребление памяти и соединений.

*(Примечание по источникам: в загруженных источниках разобраны `IPublishEndpoint`, `ISendEndpointProvider`, `UseMessageRetry`, `UseDelayedRedelivery` (`x-delayed-message`), `UseCircuitBreaker`, `PrefetchCount` и `ConcurrentMessageLimit`; однако соглашения именования exchange/очередей MassTransit, детальный разбор свойств `ConsumeContext<T>`, служебные очереди `_error` и `_skipped`, а также `Batch Consumers` в источниках не описаны.)*

```csharp
using MassTransit;

// Конфигурация MassTransit поверх RabbitMQ с Retry, Delayed Redelivery, Circuit Breaker и лимитом конкурентности
builder.Services.AddMassTransit(x =>
{
    x.AddConsumer<OrderCreatedConsumer>();

    x.UsingRabbitMq((context, cfg) =>
    {
        cfg.Host("rabbitmq://localhost", h =>
        {
            h.Username("admin");
            h.Password("secret");
        });

        cfg.ReceiveEndpoint("orders-created-queue", e =>
        {
            // Ограничиваем число сообщений в полёте и параллельных консьюмеров
            e.PrefetchCount = 32;
            e.ConcurrentMessageLimit = 16;

            // 1. Быстрые повторы в памяти (транзиентные сбои)
            e.UseMessageRetry(r => r.Exponential(3, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(2)));

            // 2. Долгая отсрочка через брокер (x-delayed-message)
            e.UseDelayedRedelivery(r => r.Intervals(TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(5)));

            // 3. Размыкатель при массовых сбоях
            e.UseCircuitBreaker(cb =>
            {
                cb.TrackingPeriod = TimeSpan.FromMinutes(1);
                cb.TripThreshold = 15;
                cb.ActiveThreshold = 10;
                cb.ResetInterval = TimeSpan.FromMinutes(5);
            });

            e.ConfigureConsumer<OrderCreatedConsumer>(context);
        });
    });
});
```

**Ключевые тезисы:**
* `IPublishEndpoint` (`Publish`) предназначен для событий (pub/sub), а `ISendEndpointProvider` (`Send`) — для команд конкретной очереди; оба регистрируются как `Scoped`.
* `UseMessageRetry` повторяет обработку в памяти, удерживая лок сообщения на брокере; `UseDelayedRedelivery` возвращает сообщение в брокер с отсрочкой через `x-delayed-message`.
* Связка `PrefetchCount` + `ConcurrentMessageLimit` (обычно 16–32) защищает воркер и БД от лавинообразной перегрузки.

---

## 3. Гарантии доставки, проблема Dual Write, Transactional Outbox и Inbox

В распределённых системах фундаментальной проблемой является **Dual Write (двойная запись)**. Представьте обработчик создания заказа: он сохраняет `Order` в PostgreSQL (`SaveChangesAsync()`), а следующей строкой публикует `OrderCreatedIntegrationEvent` в RabbitMQ. Это две независимые операции в разных системах (БД и брокер не участвуют в общей транзакции, а распределённый двухфазный коммит 2PC крайне медленный и ненадёжный). Если между коммитом в БД и отправкой в брокер моргнёт сеть, упадёт RabbitMQ или перезагрузится контейнер, заказ останется в базе, но другие микросервисы никогда о нём не узнают.

Паттерн **Transactional Outbox** устраняет Dual Write, перенося публикацию события внутрь локальной транзакции базы данных. Бизнес-сущность и запись исходящего сообщения сохраняются атомарно в одной транзакции (например, в таблицу `outbox_messages` с полями `id`, `type`, `content jsonb`, `occurred_on_utc`, `processed_on_utc`, `error` и частичным покрывающим индексом `WHERE processed_on_utc IS NULL`). После коммита отдельный фоновый воркер вычитывает неотправленные записи и публикует их в RabbitMQ. При масштабировании воркера на несколько инстансов выборка идёт батчами с блокировкой **`SELECT ... FOR UPDATE SKIP LOCKED`**, чтобы поды не мешали друг другу (альтернатива поллингу — *Transaction Log Tailing* через стриминг WAL логической репликацией PostgreSQL). Также важно заранее предусмотреть архивацию или удаление обработанных строк, чтобы таблица Outbox не раздувалась.

При этом Transactional Outbox и брокеры по своей природе обеспечивают семантику доставки **At-Least-Once** («как минимум один раз»): сообщение гарантированно не потеряется, но из-за сетевых таймаутов или рестарта воркера между публикацией в брокер и обновлением `processed_on_utc` в БД оно может быть отправлено повторно. Поэтому каждый консьюмер обязан быть идемпотентным.

В **MassTransit** реализован готовый компонент `EntityFrameworkOutbox` (в дополнение к быстрому, но не переживающему рестарт процесса `InMemoryOutbox`), состоящий из двух частей:
1. **Bus Outbox:** работает внутри `Scoped`-контейнера (например, HTTP-запроса ASP.NET Core). При включении Bus Outbox подменяет `IPublishEndpoint` и `ISendEndpointProvider` реализациями, которые вместо немедленной отправки в RabbitMQ добавляют строки в таблицу `OutboxMessage` текущего `DbContext`. После вызова `SaveChangesAsync()` встроенный `IHostedService` доставки (delivery service) забирает сообщения, используя таблицу **`OutboxState`** для сохранения строгого порядка отправки и блокировки между параллельными инстансами.
2. **Consumer Outbox и Transactional Inbox:** защищает консьюмеры, саги и routing slip activities. При получении сообщения **Inbox** фиксирует и блокирует его по `MessageId` в таблице **`InboxState`** — если брокер доставит дубль, MassTransit отсечёт повторное выполнение бизнес-логики (обеспечивая *exactly-once поведение консьюмера* поверх at-least-once доставки). Все исходящие сообщения, которые консьюмер публикует во время работы, буферизуются в `OutboxMessage` и отправляются в брокер по порядку только после успешного завершения работы консьюмера, после чего исходное сообщение получает `Ack`.

*(Примечание по источникам: `Dual Write`, `At-Least-Once`, `Transactional Outbox` (как ручной с PostgreSQL/`SKIP LOCKED`, так и MassTransit `Bus Outbox`, `Consumer Outbox`, `InboxState`, `OutboxState`, `OutboxMessage`) подробно разобраны в источниках; однако отдельное теоретическое описание семантики **At-Most-Once** и доказательство невозможности **Exactly-Once** в сети в источниках не приведены.)*

```csharp
using MassTransit;
using Microsoft.EntityFrameworkCore;

// Настройка Bus Outbox + Consumer Outbox (Inbox) в MassTransit с PostgreSQL и EF Core
builder.Services.AddMassTransit(x =>
{
    x.AddEntityFrameworkOutbox<AppDbContext>(o =>
    {
        o.UsePostgres();
        o.UseBusOutbox(); // Перехватывает IPublishEndpoint / ISendEndpointProvider в HTTP-скоупе
    });

    x.AddConfigureEndpointsCallback((context, name, cfg) =>
    {
        // Подключает Consumer Outbox + Inbox (InboxState) ко всем Receive Endpoints
        cfg.UseEntityFrameworkOutbox<AppDbContext>(context);
    });
});

// В DbContext достаточно добавить таблицы Outbox/Inbox в OnModelCreating:
// modelBuilder.AddInboxStateEntity();
// modelBuilder.AddOutboxMessageEntity();
// modelBuilder.AddOutboxStateEntity();
```

**Ключевые тезисы:**
* Проблема **Dual Write** возникает при раздельной записи в БД и отправке в брокер; решается она атомарным сохранением сообщения в таблицу Outbox в той же транзакции БД.
* Outbox даёт семантику **At-Least-Once**, а не «магический» Exactly-Once, поэтому консьюмеры обязаны обрабатывать дубли безопасно.
* **Bus Outbox** перехватывает публикацию в HTTP-скоупе до `SaveChangesAsync()`, а **Consumer Outbox + Inbox** (`InboxState` по `MessageId`) защищает консьюмер от дублей и не выпускает исходящие события до коммита.
* При масштабировании собственного Outbox-воркера используйте `FOR UPDATE SKIP LOCKED` и настройте периодическую очистку/архивацию таблицы.

---

## 4. Идемпотентность, Eventual Consistency и Saga (Orchestration vs Choreography)

**Идемпотентность** — свойство операции при многократном повторном выполнении давать точно такой же результат, как при однократном, не создавая побочных дублей (повторных заказов, двойного списания средств или лишних уведомлений). Она критична как на уровне HTTP API (клиентские ретраи при таймаутах сети или Polly Retry на неидемпотентных `POST`), так и на уровне консьюмеров брокера при `At-Least-Once` доставке.

В HTTP-запросах для этого используют заголовок **`X-Idempotency-Key`** (или `Idempotency-Key`, либо составной ключ/хэш тела запроса): клиент генерирует уникальный GUID, сервер при первом запросе сохраняет этот ключ и результат операции (в Redis или БД), а при повторном запросе с тем же ключом сразу отдаёт сохранённый ответ (или ошибку дубля) без повторного изменения состояния. В консьюмерах брокера роль ключа идемпотентности играет **`MessageId`** (через таблицу `InboxState` в MassTransit) либо натуральный ключ бизнес-сущности.

Самая надёжная защита от дублей на уровне базы данных PostgreSQL — **уникальный индекс (`UNIQUE`)** по ключу идемпотентности и атомарная конструкция **`INSERT ... ON CONFLICT (idempotency_key) DO NOTHING`**, а также условные обновления статусов вида `UPDATE orders SET status = 'processed' WHERE id = @id AND status != 'processed'`. Такой подход исключает гонки потоков (race conditions), которые неизбежно возникают при наивной проверке `if (!Exists) Insert()` в коде.

Переход от монолитных транзакций к событиям и отдельным сервисам (или чтению из кэша/реплик) неизбежно приводит к **Eventual Consistency (согласованности в конечном счёте)**. После того как команда зафиксировала данные в БД и Outbox, соседние сервисы и read-модели получат событие и обновятся с небольшой задержкой. Архитектура и UI должны учитывать это (например, команда должна возвращать созданный ID/ресурс в ответе, а не ожидать мгновенного появления записи в асинхронной проекции).

Для координации бизнес-процессов, затрагивающих несколько микросервисов (например, создание заказа → оплата → резерв на складе), вместо распределённых блокирующих транзакций (2PC) применяется паттерн **Saga**. Сага разбивает процесс на последовательность локальных транзакций в каждом сервисе; если на одном из шагов происходит бизнес-отказ, сага запускает **компенсирующие транзакции (события)**, логически отменяющие предыдущие шаги (отмена резерва, возврат средств, перевод заказа в статус отменённого). Существует два способа организации саги:
* **Choreography (хореография):** децентрализованный подход, где нет единого управляющего узла — каждый сервис слушает события в RabbitMQ, выполняет свою работу и публикует следующее событие (или событие компенсации при ошибке). Хорошо подходит для простых цепочек из 2–3 шагов, но при росте логики поток становится сложно отслеживать.
* **Orchestration (оркестрация):** централизованный подход с выделенным координатором (оркестратором). В MassTransit оркестратор реализуется как конечный автомат **MassTransit State Machine** (ранее известная как библиотека Automatonymous): класс состояния реализует `SagaStateMachineInstance` (хранит `CorrelationId`, `CurrentState` и данные процесса в БД), а сама машина наследуется от `MassTransitStateMachine<TState>`, декларативно описывая события (`Event<T>`), переходы (`Initially`, `During`, `TransitionTo`) и отправку команд/компенсаций.

```csharp
using MassTransit;

// Пример состояния и State Machine саги-оркестратора в MassTransit
public sealed class OrderState : SagaStateMachineInstance
{
    public Guid CorrelationId { get; set; }
    public string CurrentState { get; set; } = string.Empty;
    public decimal Amount { get; set; }
}

public sealed record SubmitOrder(Guid OrderId, decimal Amount);
public sealed record PaymentFailed(Guid OrderId, string Reason);
public sealed record CancelOrderCompensation(Guid OrderId);

public sealed class OrderStateMachine : MassTransitStateMachine<OrderState>
{
    public State Submitted { get; private set; } = null!;
    public State Faulted { get; private set; } = null!;

    public Event<SubmitOrder> OrderSubmitted { get; private set; } = null!;
    public Event<PaymentFailed> OrderPaymentFailed { get; private set; } = null!;

    public OrderStateMachine()
    {
        InstanceState(x => x.CurrentState);
        Event(() => OrderSubmitted, x => x.CorrelateById(m => m.Message.OrderId));
        Event(() => OrderPaymentFailed, x => x.CorrelateById(m => m.Message.OrderId));

        Initially(
            When(OrderSubmitted)
                .Then(ctx => ctx.Saga.Amount = ctx.Message.Amount)
                .TransitionTo(Submitted));

        During(Submitted,
            When(OrderPaymentFailed)
                .Publish(ctx => new CancelOrderCompensation(ctx.Saga.CorrelationId))
                .TransitionTo(Faulted));
    }
}
```

**Ключевые тезисы:**
* Идемпотентность гарантирует отсутствие дублей при повторной доставке: в HTTP через `X-Idempotency-Key`, в консьюмерах через `InboxState` (`MessageId`) и на уровне БД через `UNIQUE`-индексы и `INSERT ... ON CONFLICT DO NOTHING`.
* Асинхронная интеграция через брокер приводит к **Eventual Consistency** — система согласуется с небольшой задержкой, к чему должны быть готовы и бэкенд, и клиент.
* **Saga** заменяет 2PC цепочкой локальных транзакций и компенсирующих действий при сбое: **Choreography** работает децентрализованно на событиях, а **Orchestration** (MassTransit State Machine) централизует управление переходами и компенсациями.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Мы внедрили Transactional Outbox в сервисе заказов, и теперь таблица `OutboxMessage` сохраняется в одной транзакции с `Order`. Значит ли это, что наш сервис-получатель (склад) может больше не переживать о дубликатах сообщений?*
   * **Слабый ответ джуна:** «Да, Outbox как раз гарантирует, что каждое сообщение уйдёт в RabbitMQ ровно один раз (Exactly-Once)».
   * **Сильный ответ мидла:** «Нет, Transactional Outbox решает проблему Dual Write и гарантирует доставку уровня **At-Least-Once**, а не Exactly-Once. Если фоновый воркер отправит сообщение в RabbitMQ, но процесс упадёт до фиксации `processed_on_utc` в БД, при перезапуске сообщение уйдёт повторно. Поэтому на стороне получателя обязательна идемпотентность — например, через MassTransit Consumer Inbox (`InboxState` по `MessageId`) и/или `UNIQUE`-индекс с `INSERT ... ON CONFLICT DO NOTHING` в PostgreSQL».

2. **Вопрос:** *У нас на проде упал внешний платёжный шлюз минут на 15. В консьюмере настроен `UseMessageRetry(r => r.Interval(10, TimeSpan.FromSeconds(5)))`. Что произойдёт с очередью RabbitMQ и нашим сервисом?*
   * **Слабый ответ джуна:** «Всё нормально, сообщения просто подождут 50 секунд и потом сами обработаются».
   * **Сильный ответ мидла:** «`UseMessageRetry` удерживает сообщения **в памяти процесса** в статусе `Unacked`. При высоком потоке все слоты `PrefetchCount` / `ConcurrentMessageLimit` быстро забьются висящими ретраями, обработка остальных сообщений встанет, а через 50 секунд все сообщения всё равно улетят в ошибки, так как шлюз лежит 15 минут. Для долгих восстановлений нужно комбинировать короткий `UseMessageRetry` с **`UseDelayedRedelivery`** (возвращает сообщение в брокер на минуты/часы через `x-delayed-message`) и **`UseCircuitBreaker`**».

3. **Вопрос:** *Зачем в MassTransit при использовании PostgreSQL + EF Core включать и `UseBusOutbox()`, и `UseEntityFrameworkOutbox()` на эндпоинтах? Разве это не одно и то же?*
   * **Слабый ответ джуна:** «Наверное, это просто две разные версии настройки Outbox для старых и новых версий MassTransit».
   * **Сильный ответ мидла:** «Нет, они закрывают разные границы. `UseBusOutbox()` работает в HTTP-скоупе (контроллер / Minimal API): он перехватывает `IPublishEndpoint` / `ISendEndpointProvider` и складывает события в таблицу `OutboxMessage` текущего `DbContext` до `SaveChangesAsync()`. А `UseEntityFrameworkOutbox()` на `ReceiveEndpoint` включает **Consumer Outbox + Inbox**: он дедуплицирует входящие сообщения по `MessageId` в `InboxState` и буферизует исходящие сообщения самого консьюмера до завершения его транзакции».

4. **Вопрос:** *В RabbitMQ к одному Exchange привязаны три очереди. Нам нужно, чтобы событие уходило в две конкретные очереди, а в третью — нет. Какой тип Exchange выберете и почему не `Fanout`?*
   * **Слабый ответ джуна:** «Возьму `Direct` и просто дважды вызову отправку для первой и второй очереди».
   * **Сильный ответ мидла:** «`Fanout` здесь не подойдёт, потому что он слепо копирует сообщение во все привязанные очереди без фильтрации. Оптимальный выбор — **`Topic` Exchange**: он маршрутизирует по шаблону `routing key` (например, очередь 1 и 2 подписаны на `order.*` или нужный паттерн, а очередь 3 — на другой ключ), позволяя одной публикацией гибко отсечь третью очередь».

5. **Вопрос:** *У нас в таблице `inbox_processed_messages` мы проверяем дубли так: `if (!await db.Processed.AnyAsync(x => x.Id == msgId)) { ... db.Processed.Add(...); await db.SaveChangesAsync(); }`. Пройдёт ли такой код на ревью под нагрузкой?*
   * **Слабый ответ джуна:** «Да, нормальная проверка: если сообщения ещё нет в таблице, то мы его обрабатываем и сохраняем».
   * **Сильный ответ мидла:** «Нет, это классический Race Condition (Check-Then-Act). Если два воркера или два параллельных HTTP-ретрая одновременно дойдут до `AnyAsync`, оба получат `false` и оба выполнят бизнес-логику, а второй либо создаст дубль, либо упадёт на вставке. Защиту нужно делать атомарно на уровне БД: `UNIQUE`-индекс по ключу и **`INSERT ... ON CONFLICT (idempotency_key) DO NOTHING`** (с проверкой числа затронутых строк) — либо через `InboxState` MassTransit, который блокирует `MessageId` транзакционно».

---

## Практические лабораторные работы (Docker + RabbitMQ + PostgreSQL)

### Лаба 1: Топология RabbitMQ (`Topic` vs `Fanout` и `DLX`) через Management UI
1. Подними RabbitMQ с панелью управления в Docker:
   ```bash
   docker run -d --name rabbit-lab -p 5672:5672 -p 15672:15672 -e RABBITMQ_DEFAULT_USER=admin -e RABBITMQ_DEFAULT_PASS=secret rabbitmq:3-management-alpine
   ```
2. Открой Management UI (`http://localhost:15672`, логин `admin` / `secret`), создай `Topic` Exchange `orders.topic` и `Fanout` Exchange `orders.dlx`.
3. Создай три очереди: `q.billing`, `q.analytics` (обе с аргументом `x-dead-letter-exchange: orders.dlx`), `q.audit` и `q.dlq` (привязанную к `orders.dlx`). Привяжи к `orders.topic`: `q.billing` с ключом `order.created`, `q.analytics` с `order.*`, а `q.audit` с `payment.#`.
4. Опубликуй через UI в `orders.topic` сообщение с `routing_key = order.created`, а затем в `q.billing` сделай **Get Message(s)** с режимом `Nack message requeue false`.
5. **Критерий проверки:** Сообщение `order.created` попало ровно в `q.billing` и `q.analytics` (обошло `q.audit`), а после `Nack (requeue=false)` оно автоматически переместилось в `q.dlq`.

### Лаба 2: Проверка Transactional Outbox и идемпотентности (`MassTransit` + `Postgres` в Docker)
1. Запусти рядом с `rabbit-lab` контейнер PostgreSQL (`postgres:16-alpine`) и создай минимальный Web API на .NET 8 с пакетами `MassTransit.RabbitMQ` и `MassTransit.EntityFrameworkCore`.
2. Настрой `AddEntityFrameworkOutbox<AppDbContext>(o => { o.UsePostgres(); o.UseBusOutbox(); })` и эндпоинт `POST /orders`, который в одной транзакции добавляет `Order` в БД, вызывает `publishEndpoint.Publish(new OrderCreated(id))` и `await db.SaveChangesAsync()`.
3. **Тест Dual Write:** Останови контейнер `rabbit-lab` (`docker stop rabbit-lab`), вызови `POST /orders` — убедись, что HTTP-запрос вернул `200/201`, а запись появилась в таблице `OutboxMessage` (не потерялась!). Затем снова запусти `docker start rabbit-lab`.
4. **Тест идемпотентности:** Проверь, что после старта брокера фоновый воркер доставил сообщение, а при искусственной повторной отправке того же `MessageId` консьюмер с `UseEntityFrameworkOutbox` отсёк дубль через таблицу `InboxState`.
5. **Критерий проверки:** Остановка RabbitMQ во время `POST /orders` не приводит к потере события; после поднятия брокера сообщение доставляется автоматически, а повторный `MessageId` не вызывает повторного срабатывания бизнес-логики.

# Блок 5 (Часть 2): Redis, HybridCache, Polly v8 и отказоустойчивость (учебник уровня Middle .NET Backend)

---

## 5. Redis под капотом и паттерны кэширования

**Redis** — это высокопроизводительное хранилище данных в оперативной памяти (in-memory data store), которое в .NET-экосистеме служит стандартом распределённого кэша (через библиотеку `StackExchange.Redis` и провайдер `Microsoft.Extensions.Caching.StackExchangeRedis`). В отличие от локальной памяти веб-сервера, Redis выносит кэшированные данные во внешний процесс, позволяя нескольким репликам приложения разделять общее состояние и снижая нагрузку на чтение с реляционной базы данных (на практике в высоконагруженных системах это снимает до 40% пикового чтения с PostgreSQL).

Управление временем жизни записей в Redis строится через **TTL (Time To Live)** — после истечения заданного срока ключ удаляется автоматически. Правильный выбор TTL критически зависит от бизнес-сценария и допустимого устаревания: для редко меняющихся справочников (номенклатура, габариты) ставят длительный TTL (например, 24 часа), для динамичных обзорных экранов (остатки по ячейкам на терминалах сбора данных) — короткий TTL (10–30 секунд), а для чёрного списка отозванных JWT-токенов — TTL, равный оставшемуся сроку жизни токена (например, 1 час), благодаря чему Redis сам очищает протухшие записи без фоновых джобов по БД.

Самой распространённой стратегией работы с кэшем является **Cache-Aside (ленивое кэширование)**. Алгоритм состоит из трёх шагов: 1) приложение проверяет ключ в Redis; 2) при промахе (**Cache Miss**) запрашивает данные из источника (например, из read-реплики PostgreSQL) и записывает их в Redis с нужным TTL; 3) при попадании (**Cache Hit**) сразу возвращает данные клиенту, не нагружая БД. Важнейшее правило для изменяемых данных: **Write Path никогда не опирается на кэш** — списания и критичные проверки идут строго транзакционно в PostgreSQL (например, с `SELECT ... FOR UPDATE`), а после успешного `COMMIT` соответствующий ключ в Redis принудительно удаляется (`KeyDeleteAsync` / `RemoveAsync`).

Альтернативная стратегия — **Write-Through**: при каждой записи в базу данных приложение синхронно обновляет и кэш. Данные в кэше всегда остаются актуальными, однако такой подход сложнее в реализации и требует аккуратной обработки частичных сбоев между БД и кэшем.

Главная опасность распределённого кэширования под высокой нагрузкой (от 600 RPS и выше) — **Cache Stampede (Thundering Herd / Dog-piling)**. Когда у «горячего» ключа (Hot Key) истекает TTL, сотни одновременных запросов получают `null` от Redis и все разом отправляют тяжёлый агрегирующий SQL-запрос в базу данных. Это мгновенно вызывает исчерпание пула соединений (Connection Pool Starvation), скачок CPU БД до 100% и каскадный отказ. Для предотвращения Stampede применяют:
* блокировку на уровне инстанса через `SemaphoreSlim(1, 1)` с паттерном **Double-Checked Locking** (лучше — с блокировкой по конкретному ключу, а не одним глобальным семафором, чтобы не создавать лишней конкуренции);
* **Probabilistic Early Expiration** (обновление кэша в фоне чуть раньше истечения TTL);
* **Background Refresh** (независимое обновление кэша через `BackgroundService`);
* встроенный механизм Request Coalescing в `.NET 9 HybridCache`.

*(Примечание по источникам: в загруженных материалах подробно разобраны Redis как распределённый кэш, TTL, Cache-Aside, Write-Through, инвалидация и Cache Stampede / Thundering Herd; при этом внутреннее устройство однопоточного event loop Redis, его структуры данных `String`/`Hash`/`List`/`Set`/`Sorted Set`, политики вытеснения `allkeys-lru`/`volatile-lru`, персистентность `RDB` vs `AOF`, а также проблемы `Cache Penetration` и `Cache Avalanche` в источниках не описаны.)*

```csharp
using System.Text.Json;
using Microsoft.Extensions.Caching.Distributed;

// Cache-Aside с защитой от Cache Stampede через SemaphoreSlim и Double-Checked Locking
public sealed class InventoryCacheService(
    IDistributedCache redisCache,
    IInventoryRepository repository)
{
    private readonly SemaphoreSlim _semaphore = new(1, 1);

    public async Task<int> GetStockAsync(string skuId, CancellationToken ct = default)
    {
        string cacheKey = $"inventory:{skuId}";

        // Проверка 1 (без блокировки)
        string? cachedValue = await redisCache.GetStringAsync(cacheKey, ct);
        if (cachedValue is not null)
            return JsonSerializer.Deserialize<int>(cachedValue);

        await _semaphore.WaitAsync(ct);
        try
        {
            // Проверка 2 (внутри блокировки: возможно, соседний поток уже прогрел кэш)
            cachedValue = await redisCache.GetStringAsync(cacheKey, ct);
            if (cachedValue is not null)
                return JsonSerializer.Deserialize<int>(cachedValue);

            // В БД идёт ровно 1 поток на инстанс
            int stock = await repository.GetAggregatedStockFromDbAsync(skuId, ct);

            await redisCache.SetStringAsync(
                cacheKey,
                JsonSerializer.Serialize(stock),
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(10) },
                ct);

            return stock;
        }
        finally
        {
            _semaphore.Release();
        }
    }
}
```

**Ключевые тезисы:**
* **Cache-Aside** загружает данные в Redis по требованию при промахе; на операциях записи (Write Path) бизнес-инварианты проверяются строго в БД с последующей инвалидацией ключа кэша.
* **TTL** подбирается под допустимое устаревание данных и позволяет автоматически очищать временные структуры (например, чёрные списки токенов).
* **Cache Stampede** возникает при массовом промахе по истекшему Hot Key и лечится блокировкой (`SemaphoreSlim` + Double-Checked Locking), ранним обновлением в фоне или `HybridCache`.

---

## 6. Кэширование в .NET 9/10: IMemoryCache vs IDistributedCache vs HybridCache

В экосистеме .NET исторически существовали две базовые абстракции кэширования, каждая из которых закрывала свой сценарий с заметными компромиссами:
* **`IMemoryCache`** (`Microsoft.Extensions.Caching.Memory`) — обёртка над `ConcurrentDictionary<TKey, TValue>` в памяти процесса веб-сервера. Ключи имеют тип `object`, а значения — любые строго типиизированные CLR-объекты без сериализации. Это экстремально быстрый вариант без сетевых задержек, но данные теряются при рестарте пода, ограничены RAM одного сервера и не синхронизируются между репликами. Поддерживает `AbsoluteExpiration`, `SlidingExpiration`, `CacheItemPriority`, `Size` и `RegisterPostEvictionCallback`.
* **`IDistributedCache`** (`Microsoft.Extensions.Caching.Distributed`) — абстракция для внешнего хранилища (Redis, PostgreSQL, SQL Server) в многосерверной среде. Ключи здесь строковые (`string`), а значения хранятся как `byte[]`, что вынуждает разработчика вручную писать сериализацию/десериализацию (обычно через `System.Text.Json`), следить за промахами и самостоятельно реализовывать защиту от Cache Stampede. (Важно: регистрация `AddDistributedMemoryCache()` хранит данные в памяти процесса и подходит **только** для dev/тестов, но не для продакшена.)

В **.NET 9** (и далее в .NET 10) Microsoft представила библиотеку **`HybridCache`** (`Microsoft.Extensions.Caching.Hybrid`), которая объединяет преимущества обоих подходов в едином лаконичном API. `HybridCache` автоматически управляет двухуровневым кэшем:
* **L1 (Primary Cache):** локальный in-memory кэш (`IMemoryCache`) на ноде приложения, отдающий горячие данные без сетевых обращений к Redis и без десериализации (время отклика — доли миллисекунды). При этом `HybridCache` достаточно умён, чтобы игнорировать `AddDistributedMemoryCache()` в качестве L2, не дублируя локальную память.
* **L2 (Secondary Cache):** подключённый `IDistributedCache` (например, Redis через `AddStackExchangeRedisCache`), обеспечивающий общее хранилище для всего кластера. Сроки жизни настраиваются раздельно через `HybridCacheEntryOptions`: `LocalCacheExpiration` для L1 (обычно секунды) и `Expiration` для L2 (минуты).

Главный козырь `HybridCache` — встроенная защита от **Cache Stampede (Request Coalescing)** в методе `GetOrCreateAsync`. Когда при промахе кэша сотни параллельных запросов на одном сервере обращаются к одному ключу, `HybridCache` гарантирует, что фабричный метод (поход в БД) выполнится **ровно один раз**, а все остальные потоки подпишутся на тот же `Task` и получат готовый результат (причём `CancellationToken` фабрики сработает только тогда, когда отменятся *все* ожидающие вызовы). **Важная архитектурная граница:** эта координация работает **в пределах одного экземпляра `HybridCache` (одной ноды/пода)** и не распространяется на другие поды кластера, даже если они смотрят в один Redis. В кластере из 10 подов БД получит до 10 запросов вместо 500, что в большинстве случаев безопасно.

Вторая ключевая возможность `HybridCache` — **инвалидация по тегам (`RemoveByTagAsync`)**, которой не было ни в `IMemoryCache`, ни в `IDistributedCache`. При записи можно прикрепить к ключу массив тегов (например, `["inventory", $"sku:{skuId}"]`), а затем одной командой `RemoveByTagAsync($"sku:{skuId}")` (или `RemoveByTagAsync("*")` для полного сброса; шаблоны с `*` вроде `"foo*"` не поддерживаются) сбросить сразу группу записей. Инвалидация по тегам работает **логически**: она не удаляет физически ключи из Redis, а фиксирует отметку времени, после которой все записи с этим тегом считаются промахом и пересчитываются, пока старые данные не истекут по TTL. Важно помнить о многосерверном нюансе: вызов `RemoveAsync` или `RemoveByTagAsync` очищает L1 текущего сервера и L2 (Redis), но **не затрагивает L1 в памяти других серверов** (для синхронизации L1 между подами используют короткий `LocalCacheExpiration` или Redis Pub/Sub backplane).

Для максимальной производительности в горячих путях `HybridCache` использует `DefaultInterpolatedStringHandler` для ключей (рекомендуется передавать интерполированную строку прямо в `GetOrCreateAsync`), поддерживает настраиваемую сериализацию (JSON, Protobuf, XML), опциональный интерфейс `IBufferDistributedCache` (для устранения аллокаций `byte[]`), а также позволяет переиспользовать десериализованные объекты в памяти без копирования, если пометить класс как `sealed` и добавить атрибут `[ImmutableObject(true)]`.

```csharp
using System.ComponentModel;
using Microsoft.Extensions.Caching.Hybrid;

var builder = WebApplication.CreateBuilder(args);

// L2 (Redis) + HybridCache (L1 + L2)
builder.Services.AddStackExchangeRedisCache(options =>
{
    options.Configuration = builder.Configuration.GetConnectionString("Redis");
});

builder.Services.AddHybridCache(options =>
{
    options.MaximumPayloadBytes = 1024 * 1024; // Лимит 1 MB
    options.MaximumKeyLength = 1024;
    options.DefaultEntryOptions = new HybridCacheEntryOptions
    {
        Expiration = TimeSpan.FromMinutes(10),       // L2 (Redis)
        LocalCacheExpiration = TimeSpan.FromSeconds(30) // L1 (In-Memory)
    };
});

// Неизменяемый тип с [ImmutableObject(true)] позволяет HybridCache переиспользовать инстанс из L1 без аллокаций
[ImmutableObject(true)]
public sealed record StockSnapshot(string SkuId, int QuantityAvailable);

public sealed class WarehouseCacheService(HybridCache cache, IInventoryRepository repo)
{
    public Task<StockSnapshot> GetStockAsync(string skuId, CancellationToken ct) =>
        cache.GetOrCreateAsync(
            $"inventory:{skuId}",
            async token => new StockSnapshot(skuId, await repo.GetAggregatedStockFromDbAsync(skuId, token)),
            tags: ["inventory", $"sku:{skuId}"],
            cancellationToken: ct).AsTask();

    public ValueTask InvalidateSkuAsync(string skuId, CancellationToken ct) =>
        cache.RemoveByTagAsync($"sku:{skuId}", ct);
}
```

**Ключевые тезисы:**
* `IMemoryCache` быстр, но локален для одного процесса; `IDistributedCache` шарится через Redis, но требует ручной сериализации и защиты от Stampede.
* `HybridCache` (.NET 9+) объединяет L1 (In-Memory) + L2 (Redis), обеспечивает Request Coalescing и логическую инвалидацию по тегам (`RemoveByTagAsync`).
* Защита от Stampede в `HybridCache` координирует потоки внутри **одного инстанса**, а `RemoveAsync`/`RemoveByTagAsync` не очищают L1 на других подах (компенсируется коротким `LocalCacheExpiration`).
* Пометка `sealed` + `[ImmutableObject(true)]` позволяет `HybridCache` переиспользовать кэшированные объекты без повторной десериализации.

---

## 7. Polly v8 и Microsoft.Extensions.Http.Resilience

В 2023–2024 годах библиотека **Polly** прошла полную переработку до версии **v8** в тесном сотрудничестве с Microsoft (на её базе в .NET 8 вышли пакеты `Microsoft.Extensions.Resilience` и `Microsoft.Extensions.Http.Resilience`, заменившие устаревший `Microsoft.Extensions.Http.Polly`). Вместо разрозненных `Policy` / `AsyncPolicy` и запутанного `Policy.WrapAsync` в v8 введена единая модель **Resilience Pipeline** (`ResiliencePipeline` и типизированный `ResiliencePipeline<TResult>`), собираемая через `ResiliencePipelineBuilder`. Новый API объединяет синхронное и асинхронное выполнение (`Execute` / `ExecuteAsync`), настраивается через классы опций (`RetryStrategyOptions`, `CircuitBreakerStrategyOptions`), оптимизирован на горячем пути без лишних аллокаций и рассчитан на однократную сборку с кэшированием через DI (`AddResiliencePipeline` + `ResiliencePipelineProvider<string>`), что автоматически включает телеметрию в `ILogger` и `System.Diagnostics.Metrics` (OpenTelemetry).

Стратегии в Polly v8 делятся на **проактивные** (превентивно отменяют или ограничивают выполнение — `Timeout`, `RateLimiter`) и **реактивные** (реагируют на исключения или ошибочные результаты — `Retry`, `CircuitBreaker`, `Fallback`, `Hedging`). Для исходящих HTTP-вызовов через `IHttpClientFactory` достаточно одного вызова **`.AddStandardResilienceHandler()`**, который заменяет старые кастомные `DelegatingHandler` и выстраивает проверенный конвейер из 5 стратегий. Примечательно, что порядок стратегий в `ResiliencePipeline` критически важен: **стратегии выполняются строго в порядке добавления — первая добавленная является самой внешней (outermost)**.

Эталонный порядок в **`AddStandardResilienceHandler`** (от внешнего слоя к внутреннему):
1. **Rate Limiter** (по умолчанию `Permit: 1_000`, `Queue: 0`) — стоит самым внешним, чтобы отсечь лишнюю нагрузку ещё до выделения бюджета времени и попыток.
2. **Total Timeout** (по умолчанию `30s`) — общий жёсткий бюджет на весь вызов *включая* все ретраи и задержки backoff.
3. **Retry** (по умолчанию 3 попытки, `DelayBackoffType.Exponential`, `UseJitter = true`, базовая задержка `2s`, учитывает заголовок `Retry-After`) — повторяет транзиентные ошибки (`HttpRequestException`, `TimeoutRejectedException`, статусы `5xx`, `408`, `429`). Для небезопасных неидемпотентных методов (`POST`, `DELETE`) ретраи можно отключить через `options.Retry.DisableForUnsafeHttpMethods()`.
4. **Circuit Breaker** (по умолчанию `FailureRatio: 10%`, `MinimumThroughput: 100`, `SamplingDuration: 30s`, `BreakDuration: 5s`) — стоит **внутри** Retry, чтобы учитывать в статистике каждую сырую провальную попытку; если цепь размыкается, Retry получает `BrokenCircuitException` и немедленно прекращает повторы.
5. **Attempt Timeout** (по умолчанию `10s`) — ограничивает длительность каждой отдельной попытки, выбрасывая `TimeoutRejectedException` (а не стандартный `TimeoutException`), чтобы Retry мог её перехватить и повторить.

Сам **Circuit Breaker (Предохранитель)** работает как конечный автомат с тремя состояниями:
* **Closed (Замкнут):** штатный режим, все запросы проходят к зависимости.
* **Open (Разомкнут):** при превышении порога сбоев (например, 10% ошибок при минимальном трафике 100 запросов за 30 секунд) цепь размыкается, и все последующие вызовы мгновенно падают (fast-fail) без нагрузки на упавший сервис на время `BreakDuration`.
* **Half-Open (Полуразомкнут):** по истечении `BreakDuration` пропускается один пробный вызов; при успехе цепь возвращается в `Closed`, при сбое — снова уходит в `Open`.

Для сценариев с несколькими репликами или А/Б-маршрутизацией используют **`AddStandardHedgingHandler()`**: он меняет порядок на `Total Timeout (30s) → Hedging (до 10 попыток, задержка 2s) → Rate Limiter (per endpoint) → Circuit Breaker (per endpoint) → Attempt Timeout (per endpoint)` и отправляет параллельные дублирующие запросы к медленным эндпоинтам, возвращая первый успешный ответ и изолируя больные узлы пулом предохранителей по URL authority. Наконец, для возврата безопасного дефолта при полном отказе (например, чтение из реплики БД при падении Redis или возврат пустого объекта) в типизированных пайплайнах используют **`AddFallback()`**. Конфигурацию пайплайнов можно даже обновлять динамически без рестарта через `context.EnableReloads<T>()` и `IOptionsMonitor`.

```csharp
using System.Net;
using Microsoft.Extensions.Http.Resilience;
using Polly;

var builder = WebApplication.CreateBuilder(args);

// 1. Стандартный конвейер для HttpClient (RateLimiter -> TotalTimeout -> Retry -> CircuitBreaker -> AttemptTimeout)
builder.Services.AddHttpClient("catalog", client =>
    {
        client.BaseAddress = new Uri("https://catalog.internal");
    })
    .AddStandardResilienceHandler(options =>
    {
        // Отключаем ретраи для небезопасных HTTP-методов (POST, PUT, DELETE, PATCH)
        options.Retry.DisableForUnsafeHttpMethods();
    });

// 2. Типизированный ResiliencePipeline с Fallback (например, при отказе внешнего сервиса или кэша)
builder.Services.AddResiliencePipeline<string, string>("cache-fallback", pipelineBuilder =>
{
    pipelineBuilder
        .AddFallback(new Polly.Fallback.FallbackStrategyOptions<string>
        {
            FallbackAction = _ => Outcome.FromResultAsValueTask("fallback-from-db-replica")
        })
        .AddTimeout(TimeSpan.FromSeconds(2));
});
```

**Ключевые тезисы:**
* `Microsoft.Extensions.Http.Resilience` (на базе Polly v8) заменяет устаревший `Microsoft.Extensions.Http.Polly`, объединяя sync/async, кэширование пайплайнов и встроенную OpenTelemetry-телеметрию.
* В `AddStandardResilienceHandler` стратегии идут строго в порядке: `Rate Limiter → Total Timeout → Retry (Exponential + Jitter) → Circuit Breaker → Attempt Timeout`.
* Circuit Breaker стоит **внутри** Retry и имеет три состояния: `Closed` (работает), `Open` (fast-fail), `Half-Open` (пробный запрос после `BreakDuration`).
* `AddStandardHedgingHandler` ускоряет медленные вызовы за счёт параллельных запросов к резервным эндпоинтам, а `AddFallback` обеспечивает безопасный дефолтный ответ при сбое.

---

## 8. Распределённая координация, защита периметра и корреляция запросов

При переходе к горизонтально масштабируемым микросервисам (несколько подов за балансировщиком) локальные примитивы синхронизации вроде `SemaphoreSlim` перестают координировать работу между узлами. В сравнительной таблице решений из источников для кластерной координации упоминается **Redlock (Distributed Redis Lock)** — он позволяет добиться выполнения операции ровно одним узлом на весь кластер (например, при прогреве кэша), однако ценой высокой сложности конфигурации, необходимости координации нескольких узлов Redis и повышенной задержки (latency) из-за сетевых раунд-трипов на захват и освобождение блокировки.

Для защиты сервисов от перегрузки входящим или исходящим потоком в Polly v8 (и `Microsoft.Extensions.Http.Resilience`) применяется паттерн **Bulkhead (Переборка)**, который в v8 переименован в **`AddConcurrencyLimiter`**. Ограничивая число одновременно выполняемых вызовов к внешней зависимости (например, не более 1000 одновременных запросов в стандартном обработчике без очереди ожидания), `ConcurrencyLimiter` сбрасывает избыточную нагрузку *до* того, как запросы забьют пул потоков и сокеты приложения.

Важнейшим паттерном отказоустойчивости является **Graceful Degradation (плавная деградация)** — способность системы продолжать выполнять основную функцию при отказе второстепенного компонента. Классический пример из складской архитектуры: при падении или перезапуске Redis приложение не падает с `500 Internal Server Error`, а через **Polly Fallback** и **Circuit Breaker** прозрачно переключается на прямое чтение из read-реплики PostgreSQL (или отдаёт локально закэшированные данные), удерживая сервис в рабочем состоянии до восстановления кэша.

Для сквозной диагностики распределённых сбоев и отслеживания пути запроса через HTTP-сервисы, базы данных и брокеры сообщений в .NET используется стандарт **OpenTelemetry** и встроенные в рантайм классы **`ActivitySource`** и **`Activity`** (реализующие стандарт **W3C TraceContext**). При поступлении или отправке запроса рантайм формирует сквозной идентификатор трассы в заголовке **`traceparent`** (формат вида `00-<traceId>-<spanId>-01`), который автоматически пробрасывается через HTTP-заголовки и метаданные сообщений RabbitMQ/MassTransit.

Чтобы связать логи и ответы об ошибках с распределёнными трассами в Jaeger, Grafana Loki или Seq, в `AddProblemDetails()` расширяют ответы `ProblemDetails` полями `requestId` (`HttpContext.TraceIdentifier`) и `traceId` (`Activity.Current?.Id`), а библиотека **Serilog** автоматически сериализует контекстные свойства и идентификаторы трасс в структурированный JSON. Это позволяет за секунды локализовать первопричину инцидента (например, отловить N+1 в 40 000 спанов к БД или найти зависший консьюмер).

*(Примечание по источникам: в загруженных материалах разобраны сравнительные характеристики Redlock, `AddConcurrencyLimiter` (Bulkhead), Graceful Degradation через Polly Fallback/Circuit Breaker и сквозная корреляция через `ActivitySource` / `Activity` / `traceparent` / `HttpContext.TraceIdentifier`; однако низкоуровневая реализация распределённых блокировок Redis через `SET key value NX PX`, Lua-скрипт атомарного удаления, критика Redlock и **Fencing Tokens**, а также отдельный паттерн **Backpressure** в источниках не описаны.)*

```csharp
using System.Diagnostics;
using Microsoft.AspNetCore.Http.Features;
using Polly;

var builder = WebApplication.CreateBuilder(args);

// Bulkhead (Concurrency Limiter) в Polly v8 для ограничения одновременных вызовов к тяжёлому ресурсу
builder.Services.AddResiliencePipeline("heavy-db-bulkhead", pipeline =>
{
    pipeline.AddConcurrencyLimiter(permitLimit: 20, queueLimit: 50);
});

// Корреляция ошибок (RFC 9457 ProblemDetails) со сквозным W3C TraceContext (traceparent) и requestId
builder.Services.AddProblemDetails(options =>
{
    options.CustomizeProblemDetails = ctx =>
    {
        ctx.ProblemDetails.Extensions.TryAdd("requestId", ctx.HttpContext.TraceIdentifier);
        Activity? activity = ctx.HttpContext.Features.Get<IHttpActivityFeature>()?.Activity;
        ctx.ProblemDetails.Extensions.TryAdd("traceId", activity?.Id);
    };
});
```

**Ключевые тезисы:**
* **Redlock** обеспечивает кластерную блокировку, но добавляет сетевые раунд-трипы и сложность координации (в большинстве задач кэширования достаточно `HybridCache` или локального `SemaphoreSlim`).
* **Bulkhead (`AddConcurrencyLimiter`)** ограничивает число параллельных вызовов к уязвимой зависимости, предотвращая истощение потоков и соединений.
* **Graceful Degradation** через связку `Circuit Breaker` + `Fallback` позволяет пережить падение кэша или второстепенного сервиса без полного даунтайма.
* Сквозная корреляция в .NET строится на `ActivitySource`/`Activity` (W3C `traceparent`), автоматически связывая HTTP-вызовы, брокеры, логи Serilog и ответы `ProblemDetails`.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Мы перешли на `.NET 9 HybridCache` с Redis в качестве L2, и у нас в Kubernetes крутится 8 подов. Если на 1-м поде произойдёт обновление товара и мы вызовем `cache.RemoveByTagAsync("sku:42")`, увидят ли остальные 7 подов новые данные мгновенно?*
   * **Слабый ответ джуна:** «Да, конечно, ведь `HybridCache` подключён к общему Redis и сам всё синхронизирует».
   * **Сильный ответ мидла:** «Нет! `RemoveByTagAsync` (как и `RemoveAsync`) инвалидирует запись в L1 *текущего* пода и в L2 (Redis), но **не очищает локальный L1-кэш в памяти остальных 7 подов**. Пока у них не истечёт `LocalCacheExpiration`, они продолжат отдавать старые данные из своей оперативной памяти. Поэтому либо задают короткий `LocalCacheExpiration` (например, 10–30 секунд), либо прикручивают Redis Pub/Sub backplane для рассылки инвалидации по подам».

2. **Вопрос:** *Зачем в `AddStandardResilienceHandler()` есть сразу два таймаута — `Total Timeout` (30с) и `Attempt Timeout` (10с), и что будет, если поменять местами `Retry` и `Circuit Breaker`?*
   * **Слабый ответ джуна:** «Два таймаута просто для подстраховки, а `Circuit Breaker` и `Retry` можно ставить в любом порядке».
   * **Сильный ответ мидла:** «`Attempt Timeout` ограничивает одну попытку (и бросает `TimeoutRejectedException`, чтобы `Retry` мог её повторить), а `Total Timeout` стоит *снаружи* `Retry` и ограничивает суммарное время всех попыток вместе с backoff. Что касается `Circuit Breaker`: он обязан стоять **внутри** `Retry`, чтобы видеть статистику каждой сырой провальной попытки. Если цепь разомкнётся, `Retry` поймает `BrokenCircuitException` и сразу остановит цикл повторов, не делая бессмысленных запросов».

3. **Вопрос:** *Мы кэшируем остатки товаров на складе в Redis с помощью `Cache-Aside`. Клиент делает заказ на последние 2 единицы товара, и мы проверяем остаток в Redis — там 2 штуки, списываем в БД. Где здесь критический баг?*
   * **Слабый ответ джуна:** «Надо просто после списания в БД не забыть обновить значение в Redis».
   * **Сильный ответ мидла:** «Нельзя принимать решение о списании по данным из кэша! Кэш всегда потенциально устарел (Eventual Consistency). Если два кладовщика одновременно увидят в Redis остаток 2, оба пойдут списывать и уведут склад в минус. Write Path обязан идти строго через транзакцию в PostgreSQL с `SELECT ... FOR UPDATE` и проверкой инварианта `quantity_available >= @qty`, а кэш используется только для обзорного чтения и инвалидируется после коммита».

4. **Вопрос:** *В нашем сервисе на `.NET 8` подключён `AddStandardResilienceHandler()` на `HttpClient`, и мы заметили, что при 500-й ошибке от платёжного шлюза `POST /payments` иногда списывает деньги дважды. Почему?*
   * **Слабый ответ джуна:** «Наверное, платёжный шлюз сам глючит и дважды проводит транзакцию».
   * **Сильный ответ мидла:** «По умолчанию `AddStandardResilienceHandler` ретраит **все** HTTP-методы, включая небезопасный `POST`. Если платёжный шлюз успел провести оплату, но ответ не дошёл по сети или упал по `Attempt Timeout`, Polly повторит `POST` до 3 раз. Нужно либо явно отключить ретраи для небезопасных методов через `options.Retry.DisableForUnsafeHttpMethods()`, либо передавать на шлюз `X-Idempotency-Key`».

5. **Вопрос:** *Чем `SemaphoreSlim(1, 1)` с Double-Checked Locking хуже и чем лучше распределённой блокировки Redlock при защите от Cache Stampede?*
   * **Слабый ответ джуна:** «`SemaphoreSlim` вообще не работает в распределённой системе, поэтому всегда нужен только Redlock».
   * **Сильный ответ мидла:** «`SemaphoreSlim` работает внутри одной ноды: при кластере из 10 подов и промахе Hot Key в БД пройдёт максимум 10 запросов (по 1 с пода) вместо 500–1000, что для PostgreSQL обычно абсолютно безопасно, при этом нет сетевых раунд-трипов на захват лока, как в Redlock. Redlock даёт строго 1 запрос на весь кластер, но ценой высокой сложности координации Redis и дополнительной сетевой задержки на каждый лок».

---

## Практические лабораторные работы

### Лаба 1: Имитация Cache Stampede и устранение через `HybridCache`
1. Подними Redis в Docker:
   ```bash
   docker run -d --name redis-lab -p 6379:6379 redis:7-alpine
   ```
2. Создай Web API на .NET 9/10 с двумя эндпоинтами для имитации тяжёлого запроса в БД (счётчик вызовов `Interlocked.Increment(ref dbCalls)` и `await Task.Delay(300)`):
   * `/naive/{id}` — использует обычный `IDistributedCache` (`GetStringAsync` → при `null` вызов БД → `SetStringAsync`).
   * `/hybrid/{id}` — использует `HybridCache.GetOrCreateAsync` (с подключённым `AddStackExchangeRedisCache` и тегом `$"item:{id}"`).
3. Напиши консольный скрипт (или используй `Task.WhenAll` на 100 параллельных `HttpClient.GetAsync` запросов), который одновременно бьёт в `/naive/1`, сбрасывает счётчик, а затем бьёт 100 параллельными запросами в `/hybrid/1`.
4. **Критерий проверки:** В `/naive/1` счётчик обращений к «БД» показывает близкое к 100 значение (Cache Stampede), а в `/hybrid/1` фабрика вызывается ровно **1 раз**, при этом вызов `RemoveByTagAsync("item:1")` переводит следующий запрос в пересчёт.

### Лаба 2: Политики Polly v8 (`AddStandardResilienceHandler` + `DisableForUnsafeHttpMethods` + `Fallback`)
1. Создай два минимальных проекта: `FlakyService` (возвращает `503 Service Unavailable` на первые 2 запроса, на 3-й — `200 OK`, либо зависает на `Task.Delay(12_000)`).
2. В клиентском сервисе настрой `AddHttpClient("flaky")` с `.AddStandardResilienceHandler()` (с `AttemptTimeout = 2s`, `MaxRetryAttempts = 3`) и отдельный `GET`- и `POST`-запрос к `FlakyService`. Затем добавь `options.Retry.DisableForUnsafeHttpMethods()`.
3. Дополнительно зарегистрируй именованный `ResiliencePipeline<string>` с `AddFallback` + `AddCircuitBreaker` и проверь быстрый переход в состояние `Open` при серии 500-х ошибок.
4. **Критерий проверки:** `GET`-запрос автоматически переживает 2 сбоя 503/таймаута и возвращает `200 OK` с 3-й попытки; после включения `DisableForUnsafeHttpMethods()` `POST`-запрос не дублируется при ошибке; при частых сбоях `CircuitBreaker` переходит в `Open` и срабатывает `Fallback`.

### Лаба 3: Сквозная корреляция `traceparent` + `ProblemDetails` (RFC 9457)
1. Включи `builder.Services.AddProblemDetails(...)` с добавлением `requestId` (`HttpContext.TraceIdentifier`) и `traceId` (`IHttpActivityFeature.Activity?.Id`).
2. Добавь `ActivitySource` в клиентском API, вызови второй сервис через `HttpClient` и выброси там исключение, возвращающее `ProblemDetails`.
3. **Критерий проверки:** В HTTP-запросе между сервисами автоматически передаётся заголовок `traceparent`, а ответ ошибки `application/problem+json` содержит валидный W3C `traceId`, совпадающий с трассой в логах обоих сервисов.

---

# Блок 5 (Часть 3 · Senior-углубление): Kafka, эволюция контрактов и честная координация

Эта часть дополняет RabbitMQ/MassTransit и Redis тем, что спрашивают на Senior-собеседованиях: лог-ориентированные брокеры, эволюция контрактов сообщений и пределы распределённых блокировок. Возвращайтесь к ней, когда сервисов станет больше трёх.

---

## 9. Kafka для .NET-разработчика: партиции, consumer groups, offsets и пределы exactly-once

Kafka — это не очередь, а распределённый журнал (log). Сообщения в топике разложены по **партициям**; внутри партиции порядок строгий, между партициями — нет. Партиция выбирается по ключу сообщения, поэтому всё, что должно обрабатываться по порядку (события одного заказа), отправляют с одним ключом. Сообщения не удаляются после чтения: они живут по политике retention, и любой потребитель может перечитать историю, сдвинув offset.

Потребители объединяются в **consumer group**: каждая партиция в группе читается ровно одним потребителем, поэтому параллелизм группы ограничен числом партиций. При добавлении или падении потребителя происходит *rebalance* — партиции перераспределяются, и в этот момент обработка приостанавливается. Долгая обработка одного сообщения, превышающая `max.poll.interval.ms`, тоже приводит к исключению потребителя из группы.

Ключевая настройка надёжности — момент фиксации offset. Автокоммит может зафиксировать offset до фактической обработки, и при падении сообщение потеряется. Надёжная схема — at-least-once: обработать сообщение, затем вручную закоммитить offset, а обработчик сделать идемпотентным (таблица обработанных ключей, как в Inbox). Продюсер с `EnableIdempotence = true` (в Confluent.Kafka её нужно включить явно) защищает от дублей при ретраях отправки внутри одной сессии продюсера.

«Exactly-once» в Kafka (транзакции продюсера + `read_committed`) работает только для цепочки «прочитал из Kafka → записал в Kafka». Как только побочный эффект уходит во внешнюю систему (PostgreSQL, HTTP), гарантия заканчивается, и снова нужны идемпотентность и outbox.

```csharp
using Confluent.Kafka;

var config = new ConsumerConfig
{
    BootstrapServers = "localhost:9092",
    GroupId = "billing",
    EnableAutoCommit = false,               // коммитим сами — только после обработки
    AutoOffsetReset = AutoOffsetReset.Earliest,
};

using var consumer = new ConsumerBuilder<string, string>(config).Build();
consumer.Subscribe("orders");

while (!ct.IsCancellationRequested)
{
    var result = consumer.Consume(ct);
    // Идемпотентная обработка: повтор того же сообщения не должен списать деньги дважды
    await handler.HandleOnceAsync(result.Message.Key, result.Message.Value, ct);
    consumer.Commit(result);                // at-least-once: offset фиксируется после успеха
}
```

**Ключевые тезисы:**
* Порядок гарантирован только внутри партиции — события одной сущности отправляйте с одним ключом.
* Параллелизм consumer group ограничен числом партиций; rebalance приостанавливает обработку.
* Коммит offset после обработки + идемпотентный обработчик = надёжный at-least-once.
* Exactly-once Kafka заканчивается на границе с внешней системой — дальше нужны outbox и идемпотентность.

---

## 10. Эволюция контрактов сообщений: совместимость, версии и «толерантный читатель»

Сообщение, отправленное сегодня, может быть прочитано завтра новой версией потребителя или вчерашней версией, если деплой откатили. Поэтому контракт события — это публичный API, и менять его можно только совместимо. **Обратная совместимость** — новый потребитель читает старые сообщения; **прямая** — старый потребитель переживает новые. При rolling-деплое и повторной обработке истории нужны обе.

Безопасные изменения — добавить необязательное поле с разумным значением по умолчанию. Опасные — переименовать или удалить поле, сменить его тип или смысл. Если без ломающего изменения не обойтись, выпускают новый тип события (`OrderPlacedV2`), какое-то время публикуют оба, переводят потребителей и только потом убирают старый.

Потребитель должен быть «толерантным читателем»: игнорировать незнакомые поля, не падать на отсутствующих необязательных и не привязываться к лишнему. В .NET это значит: не включать `JsonUnmappedMemberHandling.Disallow` для событий, делать новые поля nullable, а версию контракта держать в заголовке сообщения или имени типа.

Для Kafka-экосистемы используют Schema Registry (Avro/Protobuf/JSON Schema) с проверкой совместимости при публикации схемы: ломающее изменение отклоняется ещё в CI, а не в проде.

```csharp
// v1 — уже в проде
public sealed record OrderPlaced(Guid OrderId, decimal Total);

// Совместимо: новое поле необязательное, старые сообщения читаются с null
public sealed record OrderPlacedV1_1(Guid OrderId, decimal Total, string? Currency = null);

// Ломающее изменение (смысл Total стал «в минимальных единицах») — только новый тип события
public sealed record OrderPlacedV2(Guid OrderId, long TotalMinor, string Currency);
```

**Ключевые тезисы:**
* Контракт события — публичный API: нужна и обратная, и прямая совместимость.
* Безопасно — только добавлять необязательные поля; переименование и смена смысла — новый тип события.
* Потребитель — «толерантный читатель»: игнорирует незнакомое, не требует необязательного.
* Schema Registry проверяет совместимость до публикации.

---

## 11. Распределённые блокировки в Redis: что они гарантируют на самом деле

Простая блокировка в Redis — `SET key token NX PX 30000`: ключ создаётся, только если его нет, и автоматически истекает. Снимать её нужно атомарно и только своим токеном (Lua-скрипт «удалить, если значение совпадает»), иначе можно снять чужую блокировку, взятую после истечения вашей.

Фундаментальная проблема — TTL. Процесс может «заснуть» (долгая пауза GC, перегруженный узел, сетевая задержка) дольше времени жизни блокировки: блокировка истекает, её берёт другой процесс, а первый просыпается и продолжает запись, считая себя владельцем. Ни Redis, ни алгоритм Redlock (блокировка на большинстве независимых узлов) этого не предотвращают — на это указывал Мартин Клеппман в критике Redlock.

Поэтому вывод зависит от цели. Если блокировка нужна для **эффективности** (не делать одну работу дважды, например не пересчитывать кэш параллельно), простой блокировки в Redis достаточно: редкий дубль безвреден. Если она нужна для **корректности** (не списать деньги дважды), опираться только на неё нельзя: нужен fencing token — монотонно растущий номер, который хранилище проверяет при записи и отклоняет запросы со старым номером, — или ограничение на уровне базы (уникальный индекс, `SELECT ... FOR UPDATE`, условный `UPDATE` с версией).

```csharp
// Блокировка «для эффективности»: защищает от параллельного пересчёта, а не от двойного списания
var token = Guid.NewGuid().ToString("N");
if (await db.StringSetAsync("lock:rebuild-report", token, TimeSpan.FromSeconds(30), When.NotExists))
{
    try { await RebuildReportAsync(ct); }
    finally
    {
        const string release = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";
        await db.ScriptEvaluateAsync(release, new RedisKey[] { "lock:rebuild-report" }, new RedisValue[] { token });
    }
}
// Для корректности — условие в БД: UPDATE accounts SET balance = ..., version = version + 1 WHERE id = @id AND version = @expected
```

**Ключевые тезисы:**
* Блокировку снимают атомарно и только своим токеном (Lua-скрипт).
* TTL не защищает от «уснувшего» владельца — ни простая блокировка, ни Redlock.
* Для эффективности Redis-блокировки достаточно; для корректности нужны fencing token или ограничения в БД.

---

## Каверзные вопросы от тимлида (Senior)

1. **Вопрос:** *Мы увеличили число потребителей Kafka в группе с 6 до 12, а пропускная способность не выросла. Почему?*
   * **Слабый ответ:** «Kafka медленная, надо добавить ещё брокеров».
   * **Сильный ответ сеньора:** «В топике, скорее всего, 6 партиций: каждая читается одним потребителем группы, лишние 6 простаивают. Нужно больше партиций — с учётом того, что это меняет распределение ключей».

2. **Вопрос:** *Включили транзакции Kafka — значит, платёж в PostgreSQL точно не задвоится?*
   * **Слабый ответ:** «Да, это и есть exactly-once».
   * **Сильный ответ сеньора:** «Нет, транзакции Kafka покрывают только запись в Kafka. Запись в PostgreSQL — внешний эффект: нужен идемпотентный обработчик с ключом дедупликации, зафиксированным в той же транзакции БД».

3. **Вопрос:** *Можно ли переименовать поле `Total` в `Amount` в событии, если мы одновременно обновим всех потребителей?*
   * **Слабый ответ:** «Да, если деплоить всё сразу».
   * **Сильный ответ сеньора:** «Нет: в брокере и outbox лежат уже отправленные сообщения, деплой не атомарен, а откат вернёт старых потребителей. Добавляем новое поле, публикуем оба, переводим потребителей и только потом убираем старое».

4. **Вопрос:** *Мы защитили списание баланса Redlock-ом на 5 узлах Redis. Этого достаточно?*
   * **Слабый ответ:** «Да, Redlock надёжнее одиночного Redis».
   * **Сильный ответ сеньора:** «Нет: пауза процесса дольше TTL приведёт к двум «владельцам». Для денег нужна проверка на стороне хранилища — версия/fencing token в условном `UPDATE` или уникальное ограничение».

---

## Практические лабораторные работы (Senior)

### Лаба 4: Kafka at-least-once и идемпотентный обработчик
1. Подними Kafka в Docker (одиночный брокер в режиме KRaft) и создай топик `orders` с 3 партициями.
2. Напиши продюсер на Confluent.Kafka, отправляющий 1000 событий с ключом `orderId`, и потребитель с `EnableAutoCommit = false`, который пишет результат в PostgreSQL и коммитит offset после записи.
3. Во время обработки убей процесс потребителя и запусти снова; затем добавь таблицу обработанных ключей с уникальным индексом.
4. **Критерий проверки:** без дедупликации после рестарта появляются дубли в PostgreSQL; с уникальным ключом обработанных сообщений итоговое число строк ровно 1000.

### Лаба 5: Блокировка Redis против условного UPDATE
1. Реализуй списание баланса двумя способами: под Redis-блокировкой с TTL 1 с и через условный `UPDATE ... WHERE version = @expected`.
2. В обработчике имитируй паузу `await Task.Delay(1500)` после взятия блокировки и запусти 20 параллельных списаний.
3. Сравни итоговые балансы и число успешных операций.
4. **Критерий проверки:** вариант с блокировкой даёт двойные списания из-за истёкшего TTL; вариант с версией в БД отклоняет конкурирующие изменения, и баланс сходится.
