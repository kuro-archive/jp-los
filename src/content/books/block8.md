# Блок 8: Cloud-native: Kubernetes, CI/CD, инфраструктура и безопасность (учебник уровня Middle → Senior .NET Backend)

---

## 1. Kubernetes для бэкендера: Pod, Deployment, Service, Ingress, ConfigMap и Secret

Kubernetes — это декларативная система: вы описываете **желаемое состояние** (desired state) в YAML-манифестах и отправляете его в API-сервер, а контроллеры в бесконечном цикле согласования (reconciliation loop) приводят фактическое состояние кластера к желаемому. Бэкендеру не нужно знать устройство etcd или планировщика в деталях, но нужно понимать, какой объект за что отвечает, потому что почти все продовые инциденты с .NET-сервисом в кластере сводятся к неверно описанному манифесту, а не к багу в C#-коде.

**Pod** — минимальная единица развёртывания: один или несколько контейнеров с общим сетевым namespace (один IP, общий `localhost`) и общими томами. Под эфемерен: при падении ноды, вытеснении (eviction) или новом релизе он не «чинится», а заменяется новым подом с новым IP и новым именем. Поэтому руками поды почти никогда не создают — ими управляет **Deployment** через промежуточный **ReplicaSet**. Deployment хранит шаблон пода (`spec.template`), число реплик и стратегию обновления: при изменении образа или переменных окружения создаётся новый ReplicaSet, а старый плавно уменьшается (`RollingUpdate` с параметрами `maxSurge` и `maxUnavailable`). Для stateful-нагрузок (БД, брокеры) существует `StatefulSet` со стабильными именами и персистентными томами, но для типичного stateless ASP.NET Core API нужен именно Deployment.

**Service** даёт стабильное DNS-имя и виртуальный IP для изменчивого набора подов, выбранных по **label selector**. Тип `ClusterIP` (по умолчанию) доступен только внутри кластера, `NodePort` открывает порт на каждой ноде, `LoadBalancer` просит облако создать внешний балансировщик, а headless-сервис (`clusterIP: None`) отдаёт в DNS напрямую IP подов — это нужно для клиентской балансировки gRPC. В под попадает трафик только тогда, когда он проходит readiness-пробу: именно Service (через объекты EndpointSlice) исключает неготовые поды из маршрутизации. **Ingress** (`networking.k8s.io/v1`) описывает L7-маршрутизацию HTTP(S) снаружи: хосты, пути, TLS-сертификаты; сам по себе он ничего не делает без установленного Ingress-контроллера (ingress-nginx, Traefik, облачные контроллеры). Важно знать тренд: сообщество Kubernetes объявило о прекращении поддержки проекта ingress-nginx, а стандартом нового поколения становится **Gateway API** (`gateway.networking.k8s.io/v1`, ресурсы `Gateway` и `HTTPRoute`) с более выразительной моделью ролей и разделением трафика по весам.

**ConfigMap** хранит несекретную конфигурацию, **Secret** — чувствительные данные. Оба можно пробросить в контейнер как переменные окружения (`env`, `envFrom`) или как файлы через том (volume). Для .NET ключевой нюанс — разделитель секций: переменная `ConnectionStrings__Orders` (двойное подчёркивание) превращается в ключ конфигурации `ConnectionStrings:Orders`, поэтому `IConfiguration` и `IOptions<T>` работают без единой строчки специального кода. Переменные окружения читаются один раз при старте процесса: изменение ConfigMap не перезапустит под и не обновит `env`, а файлы в смонтированном томе kubelet обновляет с задержкой (кроме монтирования через `subPath`). Поэтому в Kustomize и Helm принято добавлять хеш содержимого ConfigMap в имя или аннотацию шаблона пода — изменение конфигурации тогда автоматически вызывает rolling update.

Минимальный набор объектов для сервиса:
* `Deployment` — шаблон пода, реплики, стратегия обновления, ресурсы и пробы;
* `Service` — стабильное имя `orders-api.<namespace>.svc.cluster.local` и балансировка между готовыми подами;
* `Ingress` или `HTTPRoute` — внешний HTTP-вход с TLS;
* `ConfigMap` / `Secret` — конфигурация вне образа (принцип 12-factor: один образ на все окружения).

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: orders-api-config
data:
  ASPNETCORE_ENVIRONMENT: "Production"
  Features__NewCheckout: "false"
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: orders-api
  labels:
    app: orders-api
spec:
  replicas: 3
  revisionHistoryLimit: 5
  selector:
    matchLabels:
      app: orders-api
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1        # не больше одного лишнего пода во время релиза
      maxUnavailable: 0  # ёмкость сервиса не проседает
  template:
    metadata:
      labels:
        app: orders-api
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/orders-api:1.4.2
          ports:
            - name: http
              containerPort: 8080   # порт по умолчанию в образах .NET 8+
          envFrom:
            - configMapRef:
                name: orders-api-config
          env:
            - name: ConnectionStrings__Orders
              valueFrom:
                secretKeyRef:
                  name: orders-api-secrets
                  key: db-connection
---
apiVersion: v1
kind: Service
metadata:
  name: orders-api
spec:
  selector:
    app: orders-api
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: orders-api
spec:
  ingressClassName: nginx
  tls:
    - hosts: ["orders.example.com"]
      secretName: orders-tls
  rules:
    - host: orders.example.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: orders-api
                port:
                  name: http
```

**Ключевые тезисы:**
* Kubernetes декларативен: контроллеры постоянно согласуют фактическое состояние с описанным в манифестах, поэтому поды эфемерны и заменяются, а не чинятся.
* Deployment управляет ReplicaSet и rolling update (`maxSurge`/`maxUnavailable`), Service даёт стабильное DNS-имя и пускает трафик только на готовые поды.
* Ingress требует контроллера; для новых проектов стоит смотреть на Gateway API (`HTTPRoute`) как на преемника Ingress.
* Конфигурация живёт вне образа: `ConnectionStrings__Orders` в окружении становится `ConnectionStrings:Orders` в `IConfiguration`, а `env` не обновляется без перезапуска пода.

---

## 2. Пробы, requests/limits, классы QoS и автомасштабирование (HPA)

Kubernetes различает три вида проб, и путаница между ними — источник каскадных аварий. **startupProbe** защищает медленно стартующее приложение: пока она не прошла, liveness и readiness не выполняются (полезно, если сервис при старте прогревает кэш или применяет миграции). **readinessProbe** отвечает на вопрос «можно ли сейчас слать трафик в этот под»: при провале под исключается из EndpointSlice сервиса, но **не перезапускается**. **livenessProbe** отвечает на вопрос «жив ли процесс или он безнадёжно завис»: при провале kubelet убивает контейнер и запускает его заново. Отсюда золотое правило: liveness никогда не должен проверять внешние зависимости. Если в liveness стоит проверка PostgreSQL, то при кратковременной недоступности БД kubelet одновременно перезапустит все реплики сервиса, и минутная проблема в базе превратится в полный отказ API с холодным стартом всех подов.

**Requests** — это то, что планировщик (scheduler) резервирует для пода на ноде: под с `requests.cpu: 250m` попадёт только на ноду, где есть 0.25 свободного ядра по сумме requests. **Limits** — жёсткий потолок в рантайме, и CPU и память ведут себя при его достижении принципиально по-разному. Превышение лимита **CPU** приводит к троттлингу через CFS quota в cgroups: процесс не убивают, но в каждом периоде планировщика (по умолчанию 100 мс) он «замораживается» после исчерпания квоты, что напрямую бьёт по p99 latency. Превышение лимита **памяти** приводит к немедленному убийству процесса ядром (OOM killer) с причиной `OOMKilled` и кодом выхода 137. Распространённая практика для API-сервисов: память `requests == limits` (предсказуемость и защита соседей), CPU — честные requests и либо отсутствие limits, либо щедрый лимит; конкретная политика зависит от правил платформенной команды.

По соотношению requests и limits под получает **класс QoS**: `Guaranteed` (у всех контейнеров requests равны limits и по CPU, и по памяти), `Burstable` (requests заданы, но меньше limits) и `BestEffort` (ничего не задано). При нехватке памяти на ноде kubelet вытесняет (evict) сначала `BestEffort`, затем `Burstable`, превысившие свои requests, и в последнюю очередь `Guaranteed`. Под без requests — это не только риск вытеснения, но и сломанный автоскейлинг: HPA считает процент утилизации CPU **относительно requests**, и без них не может вычислить метрику.

**HorizontalPodAutoscaler** (`autoscaling/v2`) меняет число реплик Deployment по метрикам: встроенно — CPU и память из metrics-server, а через адаптеры — пользовательские метрики (RPS, длина очереди). Блок `behavior` управляет скоростью масштабирования: окно стабилизации `scaleDown.stabilizationWindowSeconds` (по умолчанию 300 секунд) не даёт HPA «пилить» реплики туда-сюда при колебаниях нагрузки. Для асинхронных консьюмеров RabbitMQ/Kafka масштабирование по CPU часто бессмысленно — там применяют **KEDA**, который масштабирует по длине очереди или consumer lag и умеет опускать реплики до нуля. Вместе с HPA обязательно настраивают **PodDisruptionBudget** (`policy/v1`), чтобы плановое обслуживание нод (drain) не выключило одновременно все реплики.

```yaml
# Фрагмент spec.template.spec.containers[0] из Deployment
resources:
  requests:
    cpu: "250m"
    memory: "512Mi"
  limits:
    memory: "512Mi"      # память: requests == limits; CPU без жёсткого лимита
startupProbe:
  httpGet:
    path: /health/live
    port: http
  periodSeconds: 5
  failureThreshold: 24   # до 120 секунд на старт
readinessProbe:
  httpGet:
    path: /health/ready  # проверяет БД/Redis: при сбое под просто выводится из балансировки
    port: http
  periodSeconds: 5
  timeoutSeconds: 2
  failureThreshold: 3
livenessProbe:
  httpGet:
    path: /health/live   # только "процесс жив", без внешних зависимостей
    port: http
  periodSeconds: 10
  timeoutSeconds: 2
  failureThreshold: 3
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: orders-api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: orders-api
  minReplicas: 3
  maxReplicas: 12
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70   # 70% от requests.cpu
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: orders-api
spec:
  minAvailable: 2
  selector:
    matchLabels:
      app: orders-api
```

**Ключевые тезисы:**
* Readiness выводит под из балансировки, liveness перезапускает контейнер; внешние зависимости проверяются только в readiness, иначе сбой БД превратится в рестарт всех реплик.
* Превышение CPU limit даёт троттлинг и рост p99, превышение memory limit — мгновенный `OOMKilled` (код 137).
* HPA считает утилизацию относительно requests, поэтому под без requests не масштабируется корректно; для очередей используют KEDA.
* PodDisruptionBudget защищает от одновременного выключения всех реплик при drain нод.

---

## 3. .NET в Kubernetes: graceful shutdown, SIGTERM, GC и лимиты CPU/памяти

Когда Kubernetes удаляет под (rolling update, scale down, drain ноды), происходят **два параллельных и несинхронизированных процесса**. Первый: kubelet выполняет хук `preStop` (если он задан), затем отправляет процессу с PID 1 в контейнере сигнал **SIGTERM** и ждёт не дольше `terminationGracePeriodSeconds` (по умолчанию 30 секунд, причём время `preStop` входит в этот бюджет), после чего добивает процесс сигналом SIGKILL. Второй: control plane помечает под как завершающийся, EndpointSlice-контроллер убирает его из сервиса, и kube-proxy/Ingress-контроллер на всех нодах обновляют правила маршрутизации — с задержкой от долей секунды до нескольких секунд. Если приложение мгновенно закрывает сокет по SIGTERM, а балансировщики ещё шлют на него запросы, клиенты получают `502`/`503` и `connection refused` на каждом релизе.

Generic Host в .NET обрабатывает SIGTERM из коробки: `ConsoleLifetime` подписан на POSIX-сигналы и вызывает `IHostApplicationLifetime.StopApplication()`. Дальше срабатывает токен `ApplicationStopping`, Kestrel перестаёт принимать новые соединения и ждёт завершения текущих запросов, хост вызывает `StopAsync` у всех `IHostedService` (`BackgroundService` получает отмену `stoppingToken`), а в конце освобождаются синглтоны DI. Весь этот процесс ограничен **`HostOptions.ShutdownTimeout`** — в .NET 8 значение по умолчанию увеличено с 5 до 30 секунд. Принципиально важно, чтобы бюджет сходился: `terminationGracePeriodSeconds` должен быть больше суммы задержки `preStop` и `ShutdownTimeout`, иначе SIGKILL оборвёт обработку на середине (например, консьюмер не успеет сделать ack, и сообщение будет обработано повторно — ещё одна причина делать обработчики идемпотентными). Также важно, чтобы процесс .NET был PID 1 или получал сигнал: форма `ENTRYPOINT ["dotnet", "Api.dll"]` (exec form) передаёт сигнал напрямую, а shell form (`ENTRYPOINT dotnet Api.dll`) запускает процесс через `/bin/sh`, который SIGTERM дочернему процессу не пробрасывает.

Чтобы закрыть гонку с балансировщиками, в `preStop` ставят короткую паузу (5–10 секунд): под ещё обслуживает запросы, пока все компоненты кластера убирают его из маршрутизации, и только потом получает SIGTERM. Классический вариант `exec: command: ["sleep", "5"]` не работает в chiseled/distroless-образах, где нет утилиты `sleep` и shell; в актуальных версиях Kubernetes (1.30+) для этого есть встроенное действие `lifecycle.preStop.sleep.seconds`, не требующее бинарников в образе. Альтернатива на стороне кода — задержка в обработчике `ApplicationStopping` или переключение readiness в `Unhealthy`, но встроенный `sleep` проще и прозрачнее.

Вторая группа граблей — **GC и лимиты**. Рантайм .NET читает ограничения cgroups (v1 и v2): `Environment.ProcessorCount` отражает CPU limit (с округлением вверх), а при заданном memory limit жёсткий предел управляемой кучи (`GCHeapHardLimit`) по умолчанию равен 75% лимита контейнера — остальное оставлено под нативную память, стеки потоков, JIT и буферы сокетов. ASP.NET Core по умолчанию использует **Server GC**, который создаёт по куче и потоку GC на каждое доступное ядро и агрессивно резервирует память ради пропускной способности; на маленьких подах это приводит к раздутому RSS и неожиданным OOMKilled. Начиная с .NET 9 для Server GC по умолчанию включён режим **DATAS** (Dynamic Adaptation To Application Sizes), который динамически подстраивает число куч и размер Gen0 под реальную нагрузку; в .NET 8 его включают переменной `DOTNET_GCDynamicAdaptationMode=1`. На подах с одним ядром или жёстким лимитом памяти часто разумно перейти на Workstation GC (`DOTNET_gcServer=0`) или явно ограничить кучу через `DOTNET_GCHeapHardLimitPercent` (значение задаётся в шестнадцатеричном виде).

Полезные рычаги рантайма в контейнере:
* `DOTNET_GCHeapHardLimitPercent` / `DOTNET_GCHeapHardLimit` — явный потолок управляемой кучи (hex);
* `DOTNET_gcServer=0` — Workstation GC для маленьких подов;
* `DOTNET_GCDynamicAdaptationMode` — включение (.NET 8) или отключение (.NET 9+) DATAS;
* `DOTNET_PROCESSOR_COUNT` — переопределение числа процессоров, видимого рантайму (влияет на ThreadPool и число куч Server GC).

```csharp
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.Extensions.Diagnostics.HealthChecks;

var builder = WebApplication.CreateBuilder(args);

// Бюджет graceful shutdown: preStop (5 c) + ShutdownTimeout (20 c) < terminationGracePeriodSeconds (30 c)
builder.Services.Configure<HostOptions>(o =>
{
    o.ShutdownTimeout = TimeSpan.FromSeconds(20);
    o.ServicesStopConcurrently = true; // .NET 8+: останавливать IHostedService параллельно
});

builder.Services.AddHealthChecks()
    .AddCheck("self", () => HealthCheckResult.Healthy(), tags: ["live"])
    // пакет AspNetCore.HealthChecks.NpgSql
    .AddNpgSql(builder.Configuration.GetConnectionString("Orders")!, tags: ["ready"]);

builder.Services.AddHostedService<OutboxWorker>();

var app = builder.Build();

app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = r => r.Tags.Contains("live") });
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = r => r.Tags.Contains("ready") });

app.Lifetime.ApplicationStopping.Register(() =>
    app.Logger.LogInformation("SIGTERM получен: Kestrel дренирует запросы, воркеры останавливаются"));

app.Run();

public sealed class OutboxWorker(ILogger<OutboxWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(2));
        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                // Обрабатываем батч целиком и не берём новый после отмены токена
                await Task.Delay(100, stoppingToken);
            }
        }
        catch (OperationCanceledException)
        {
            logger.LogInformation("OutboxWorker корректно остановлен");
        }
    }
}
```

**Ключевые тезисы:**
* Удаление пода и обновление маршрутизации идут параллельно, поэтому нужен `preStop` с паузой (в Kubernetes 1.30+ — встроенный `sleep`), иначе на каждом релизе будут `502`.
* Generic Host сам обрабатывает SIGTERM; бюджет `preStop` + `HostOptions.ShutdownTimeout` (по умолчанию 30 с в .NET 8+) должен быть меньше `terminationGracePeriodSeconds`.
* `ENTRYPOINT` в exec form обязателен, иначе SIGTERM не дойдёт до процесса .NET.
* Рантайм видит лимиты cgroups: куча по умолчанию — 75% memory limit, Server GC создаёт кучи по числу ядер, DATAS включён по умолчанию с .NET 9.

---

## 4. Helm, Kustomize и GitOps (Argo CD / Flux)

Голые YAML-манифесты быстро перестают масштабироваться: у сервиса три окружения (dev, staging, prod), которые отличаются числом реплик, ресурсами, хостами Ingress и тегом образа, а копипаста манифестов по папкам гарантирует расхождения. Индустрия решает это двумя подходами: **шаблонизацией** (Helm) и **наложением патчей** (Kustomize). Оба инструмента на выходе дают обычный YAML, который применяется в кластер, и полезно уметь посмотреть финальный результат до применения: `helm template` и `kubectl kustomize` (или `kustomize build`).

**Helm** — пакетный менеджер Kubernetes. Chart содержит шаблоны на Go templates и файл `values.yaml` с параметрами по умолчанию, а под окружение передаются переопределения (`-f values-prod.yaml`, `--set image.tag=1.4.2`). Helm отслеживает **релизы** и их ревизии, поэтому умеет откатываться (`helm rollback`), а флаги `--wait` и `--atomic` в Helm 3 заставляют дождаться готовности ресурсов и откатить релиз при неудаче. Сильная сторона Helm — переиспользование: готовые чарты для PostgreSQL, Redis, Prometheus или ingress-контроллера ставятся одной командой. Слабая — шаблоны с отступами через `nindent` и условной логикой плохо читаются и трудно ревьюятся, а ошибки видны только после рендеринга.

**Kustomize** встроен в `kubectl` (`kubectl apply -k`) и работает без шаблонов: есть `base` с полноценными валидными манифестами и `overlays/<env>`, которые декларативно накладывают изменения — подменяют образ (`images`), число реплик (`replicas`), применяют strategic merge или JSON-патчи (`patches`) и генерируют ConfigMap/Secret (`configMapGenerator`) с хешем содержимого в имени. Последнее особенно ценно: изменение конфигурации меняет имя ConfigMap, ссылка в Deployment обновляется автоматически, и это вызывает rolling update. Частый прагматичный выбор: собственные сервисы описывать через Kustomize, сторонние компоненты ставить через Helm (Kustomize умеет и рендерить чарты через `helmCharts`, но это уже по вкусу команды).

**GitOps** переворачивает модель доставки: вместо того чтобы CI-пайплайн ходил в кластер с админскими правами (`kubectl apply` из GitHub Actions — push-модель), в кластере работает агент (**Argo CD** или **Flux**), который непрерывно сравнивает состояние кластера с Git-репозиторием и подтягивает изменения (pull-модель). Git становится единственным источником правды: любое изменение — это коммит с автором, ревью и историей, откат — это `git revert`, а ручные правки в кластере (`kubectl edit`) агент обнаруживает как дрейф (drift) и при включённом `selfHeal` возвращает к описанному в Git состоянию. Типичная схема: репозиторий приложения (код + Dockerfile) и отдельный репозиторий деплоя (манифесты); CI собирает образ и коммитит новый тег или digest в репозиторий деплоя, а Argo CD доставляет его в кластер. Креды от кластера при этом не покидают кластер, что заметно сокращает поверхность атаки.

```yaml
# overlays/prod/kustomization.yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: orders-prod
resources:
  - ../../base
images:
  - name: ghcr.io/acme/orders-api
    newTag: "1.4.2"
replicas:
  - name: orders-api
    count: 4
patches:
  - path: resources-patch.yaml
    target:
      kind: Deployment
      name: orders-api
configMapGenerator:
  - name: orders-api-env
    literals:
      - ASPNETCORE_ENVIRONMENT=Production
      - Features__NewCheckout=false
---
# Argo CD Application: кластер сам тянет overlays/prod из Git
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: orders-api-prod
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/acme/orders-deploy.git
    targetRevision: main
    path: overlays/prod
  destination:
    server: https://kubernetes.default.svc
    namespace: orders-prod
  syncPolicy:
    automated:
      prune: true     # удалять из кластера то, что удалено из Git
      selfHeal: true  # откатывать ручные изменения (drift)
    syncOptions:
      - CreateNamespace=true
```

**Ключевые тезисы:**
* Helm — шаблоны + values + релизы с откатом, удобен для сторонних компонентов; Kustomize — base + overlays + патчи без шаблонов, встроен в `kubectl`.
* `configMapGenerator` добавляет хеш содержимого в имя ConfigMap, поэтому изменение конфигурации автоматически перезапускает поды.
* GitOps (Argo CD / Flux) — pull-модель: Git единственный источник правды, откат через `git revert`, ручной дрейф исправляется `selfHeal`.
* CI в GitOps не ходит в кластер, а коммитит новый тег/digest образа в репозиторий деплоя.

---

## 5. CI/CD для .NET в GitHub Actions и безопасность цепочки поставок

Зрелый пайплайн для .NET-сервиса — это последовательность ворот качества, где каждый шаг дешевле следующего и падает как можно раньше: `restore → build → unit + integration tests (Testcontainers) → сборка образа → сканирование → публикация в реестр → подпись → деплой в staging → ручное или автоматическое продвижение в prod`. На раннерах `ubuntu-latest` в GitHub Actions уже установлен Docker, поэтому интеграционные тесты на Testcontainers (реальные PostgreSQL, Redis, RabbitMQ) работают без дополнительной настройки. Принцип **build once, deploy many**: образ собирается ровно один раз, а дальше между окружениями продвигается один и тот же артефакт, идентифицируемый неизменяемым **digest** (`sha256:...`), а не пересобирается под каждое окружение.

Безопасность самого пайплайна — отдельная senior-тема. Блок `permissions` должен выдавать `GITHUB_TOKEN` минимальные права (по умолчанию `contents: read`, а `packages: write` — только джобе, которая пушит образ). Вместо долгоживущих облачных ключей в секретах репозитория используют **OIDC** (`id-token: write`): облако (AWS, Azure, GCP) доверяет токену GitHub для конкретного репозитория и ветки и выдаёт короткоживущие креды. Деплой в prod защищают через **environments** с обязательными ревьюерами и правилами веток. Сторонние actions — это чужой код с доступом к вашим секретам: инцидент с компрометацией популярного `tj-actions/changed-files` в 2025 году показал, что мутабельные теги вроде `@v4` могут быть перезаписаны злоумышленником, поэтому для сторонних actions рекомендуется фиксировать полный SHA коммита.

**Supply chain security** защищает от того, что в прод попадёт не ваш код. **SBOM** (Software Bill of Materials, форматы SPDX и CycloneDX) — машиночитаемый список всех компонентов образа и их версий: при выходе очередной критической CVE вы за минуты отвечаете на вопрос «где у нас эта библиотека». BuildKit генерирует SBOM и provenance-аттестацию (кто, из какого коммита и каким пайплайном собрал образ) прямо при сборке (`sbom: true`, `provenance: mode=max` в `docker/build-push-action`); альтернативы — Syft, `CycloneDX` для .NET и Microsoft `sbom-tool`. **Подпись образов** через Sigstore **cosign** в keyless-режиме привязывает подпись к OIDC-идентичности пайплайна, а admission-контроллер в кластере (Kyverno `verifyImages`, Sigstore policy-controller) отказывается запускать неподписанные образы. **Сканеры уязвимостей** (Trivy, Grype, сканирование в реестре) проверяют образ на известные CVE и ломают сборку на `HIGH`/`CRITICAL`.

Для зависимостей .NET работает многоуровневая защита. NuGet Audit в .NET 8+ SDK предупреждает об уязвимых пакетах прямо при `dotnet restore` (с .NET 9 по умолчанию проверяются и транзитивные зависимости), а `dotnet list package --vulnerable --include-transitive` даёт отчёт. **Dependabot** (`.github/dependabot.yml` с экосистемами `nuget`, `docker` и `github-actions`) открывает PR с обновлениями, а группировка (`groups`) не даёт утонуть в десятках мелких PR. Lock-файлы (`RestorePackagesWithLockFile` + `dotnet restore --locked-mode`) делают restore воспроизводимым, а **Package Source Mapping** в `nuget.config` защищает от dependency confusion — подмены внутреннего пакета одноимённым публичным.

```yaml
# .github/workflows/orders-api.yml
name: orders-api
on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

env:
  IMAGE: ghcr.io/acme/orders-api

jobs:
  build-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: "10.0.x"
      - run: dotnet restore --locked-mode
      - run: dotnet build --no-restore -c Release
      - name: Unit + integration tests (Testcontainers использует Docker раннера)
        run: dotnet test --no-build -c Release --logger trx --results-directory TestResults
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: test-results
          path: TestResults

  image:
    needs: build-test
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
      id-token: write   # OIDC для keyless-подписи cosign
    outputs:
      digest: ${{ steps.build.outputs.digest }}
    steps:
      - uses: actions/checkout@v4
      - uses: docker/setup-buildx-action@v3
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: build
        uses: docker/build-push-action@v6
        with:
          context: .
          push: true
          tags: ${{ env.IMAGE }}:${{ github.sha }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
          sbom: true
          provenance: mode=max
      - uses: sigstore/cosign-installer@v3
      - name: Sign image by digest
        run: cosign sign --yes "${IMAGE}@${DIGEST}"
        env:
          DIGEST: ${{ steps.build.outputs.digest }}

  deploy-staging:
    needs: image
    runs-on: ubuntu-latest
    environment: staging
    steps:
      - uses: actions/checkout@v4
        with:
          repository: acme/orders-deploy
          token: ${{ secrets.DEPLOY_REPO_TOKEN }}
      - name: Bump image digest in GitOps repo
        working-directory: overlays/staging
        run: |
          kustomize edit set image "${IMAGE}=${IMAGE}@${{ needs.image.outputs.digest }}"
          git config user.name "ci-bot"
          git config user.email "ci-bot@users.noreply.github.com"
          git commit -am "orders-api: ${{ github.sha }} -> staging"
          git push
```

**Ключевые тезисы:**
* Build once, deploy many: один образ, идентифицируемый digest, продвигается по окружениям без пересборки.
* Минимальные `permissions`, OIDC вместо долгоживущих ключей, environments с ревьюерами и фиксация сторонних actions по SHA защищают сам пайплайн.
* SBOM + provenance + подпись cosign + проверка подписи admission-контроллером дают проверяемую цепочку от коммита до пода.
* NuGet Audit, Dependabot, lock-файлы и Package Source Mapping закрывают риски уязвимых и подменённых зависимостей.

---

## 6. Стратегии релизов: rolling, blue-green, canary и feature flags

**Rolling update** — стратегия Deployment по умолчанию: поды новой версии постепенно заменяют старые. Она бесплатна и не требует удвоения ресурсов, но в течение релиза **обе версии обслуживают трафик одновременно**, и откат тоже идёт постепенно. Из этого следует жёсткое требование обратной совместимости: API-контракты, схема сообщений в брокере и схема БД должны поддерживать одновременную работу версий N и N+1. Чтобы rolling update был безопасным, нужны корректная readiness-проба (иначе трафик пойдёт в непрогретый под), `maxUnavailable: 0` и `minReadySeconds`, если хочется выждать после готовности.

**Blue-green** держит два полных окружения: «синее» обслуживает трафик, «зелёное» с новой версией поднимается рядом и проверяется smoke-тестами, после чего трафик переключается целиком (сменой селектора Service, правила Ingress или DNS/балансировщика). Плюсы — мгновенный откат обратным переключением и отсутствие смешанных версий в момент переключения; минусы — двойные ресурсы на время релиза и те же проблемы со схемой БД, которую разделяют оба окружения. **Canary** направляет на новую версию небольшую долю трафика (1% → 5% → 25% → 100%) и на каждом шаге сравнивает метрики (доля `5xx`, p99 latency, бизнес-метрики) с базовой версией. В Kubernetes canary реализуют **Argo Rollouts** или **Flagger** (с анализом метрик Prometheus и автоматическим откатом), Gateway API с весами в `HTTPRoute` или service mesh. Ручной вариант «две Deployment под одним Service» даёт доли трафика только пропорционально числу подов, что грубо.

Самая частая причина неудачных релизов — **миграции БД**. Их делают по паттерну **expand/contract** (parallel change): сначала аддитивная миграция (новая nullable-колонка или новая таблица), код версии N+1 пишет в оба места и читает новое, затем бэкфилл данных, и только через один-два релиза, когда старая версия гарантированно не работает, — удаление старой колонки. Переименование колонки или `NOT NULL` без значения по умолчанию одним шагом ломает работающую версию N посреди rolling update. Миграции EF Core в проде не запускают из `Program.cs` каждого пода (гонка между репликами и права DDL у приложения), а применяют отдельным шагом: Kubernetes Job, init-контейнер с блокировкой или идемпотентный SQL-скрипт (`dotnet ef migrations script --idempotent`) либо migration bundle (`dotnet ef migrations bundle`).

**Feature flags** разделяют **деплой** (код доставлен в прод) и **релиз** (функциональность включена для пользователей). Код новой фичи можно мержить в main и выкатывать выключенным (trunk-based development без долгоживущих веток), включать для внутренних пользователей, процента аудитории или конкретного тенанта и мгновенно выключать без релиза при инциденте (kill switch). В .NET стандартная библиотека — **Microsoft.FeatureManagement** (`AddFeatureManagement()`, `IFeatureManager.IsEnabledAsync`, фильтры `Microsoft.Percentage`, `Microsoft.TimeWindow`, `Microsoft.Targeting`), с хранением флагов в конфигурации или Azure App Configuration; есть вендорно-нейтральный стандарт **OpenFeature** с провайдерами для LaunchDarkly, Unleash, Flagsmith. Обратная сторона — технический долг: каждый флаг удваивает число путей выполнения, поэтому у флага должны быть владелец и срок удаления.

```csharp
using Microsoft.FeatureManagement;

// appsettings.json:
// "FeatureManagement": {
//   "NewCheckout": {
//     "EnabledFor": [
//       { "Name": "Microsoft.Targeting",
//         "Parameters": { "Audience": { "Users": [ "qa@acme.io" ], "DefaultRolloutPercentage": 5 } } }
//     ]
//   }
// }

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpContextAccessor();
builder.Services.AddFeatureManagement()
    .WithTargeting(); // targeting: стабильное включение для одного и того же пользователя

var app = builder.Build();

app.MapPost("/checkout", async (CheckoutRequest request, IFeatureManager features, CheckoutService checkout) =>
{
    // Деплой отделён от релиза: новый путь выключается флагом без нового образа
    if (await features.IsEnabledAsync("NewCheckout"))
    {
        return Results.Ok(await checkout.PlaceOrderV2Async(request));
    }

    return Results.Ok(await checkout.PlaceOrderAsync(request));
});

app.Run();
```

**Ключевые тезисы:**
* Rolling update дёшев, но версии N и N+1 работают одновременно, поэтому контракты и схема БД обязаны быть обратно совместимыми.
* Blue-green даёт мгновенный откат ценой двойных ресурсов, canary — постепенную выкатку с анализом метрик (Argo Rollouts, Flagger, Gateway API).
* Миграции БД делают по схеме expand/contract и отдельным шагом (Job, bundle, идемпотентный скрипт), а не из каждого пода при старте.
* Feature flags отделяют деплой от релиза и дают kill switch, но требуют дисциплины удаления устаревших флагов.

---

## 7. Infrastructure as Code: Terraform, окружения, state и секреты

**Infrastructure as Code (IaC)** означает, что облачная инфраструктура (сети, кластеры, БД, реестры, DNS, IAM) описана кодом в Git и проходит то же ревью, что и прикладной код. Ручные «клики в консоли» неизбежно приводят к снежинкам (snowflake servers): staging не похож на prod, никто не помнит, зачем открыт порт, а восстановление после аварии превращается в археологию. **Terraform** (и его открытый форк **OpenTofu**, появившийся после смены лицензии Terraform на BSL в 2023 году) — де-факто стандарт декларативного IaC: вы описываете ресурсы на HCL, а инструмент через **провайдеры** (aws, azurerm, yandex, kubernetes) вычисляет разницу между кодом и реальностью.

Рабочий цикл: `terraform init` (скачать провайдеры и настроить backend), `terraform fmt` и `terraform validate`, `terraform plan -out=tfplan` (показать, что будет создано, изменено и удалено), ревью плана и `terraform apply tfplan`. В CI план публикуют комментарием к PR, а apply выполняют только после мержа и, для prod, после ручного подтверждения. Особое внимание — строкам `must be replaced` в плане: изменение некоторых атрибутов (например, имени или подсети у БД) приводит к удалению и пересозданию ресурса, а для базы данных это потеря данных. Защита — `deletion_protection` на уровне облака и `lifecycle { prevent_destroy = true }` на уровне Terraform.

**State** — сердце Terraform: файл, где хранится соответствие между ресурсами в коде и реальными объектами в облаке. Правила работы со state не обсуждаются: он хранится в удалённом backend (S3, Azure Storage, GCS, Terraform Cloud), а не локально и не в Git; включены версионирование и шифрование бакета; работает **блокировка** (locking), чтобы два `apply` не выполнились одновременно. В backend `s3` с Terraform 1.10+ появилась нативная блокировка через `use_lockfile = true`, а прежняя схема с таблицей DynamoDB объявлена устаревшей. Критически важно помнить, что **state содержит значения в открытом виде**, включая пароли и ключи, сгенерированные или переданные в ресурсы: атрибут `sensitive = true` только скрывает значение из вывода плана, но не шифрует его в state. Поэтому доступ к бакету state — это доступ к секретам, и лучше вообще не пропускать секреты через Terraform: например, `manage_master_user_password = true` у RDS заставляет AWS самостоятельно сгенерировать пароль и хранить его в Secrets Manager.

**Окружения** разделяют либо через отдельные директории (`envs/dev`, `envs/prod`) с общими **модулями** и отдельным state на каждое окружение, либо через `terraform workspace`. Для prod-окружений предпочтительнее директории (а часто и отдельные облачные аккаунты/подписки): различия явно видны в коде, у каждого окружения свой backend и свои права доступа, а ошибка в dev физически не может задеть prod. Модули с зафиксированными версиями позволяют сначала обновить инфраструктуру dev, а затем продвинуть ту же версию модуля в prod. Дрейф (ручные изменения в облаке) обнаруживают регулярным `terraform plan` по расписанию.

```hcl
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }

  # Отдельный state на окружение, шифрование и нативная блокировка S3
  backend "s3" {
    bucket       = "acme-tfstate"
    key          = "orders/prod/terraform.tfstate"
    region       = "ap-northeast-1"
    encrypt      = true
    use_lockfile = true
  }
}

variable "environment" {
  type = string
}

provider "aws" {
  region = "ap-northeast-1" # Tokyo

  default_tags {
    tags = {
      Project     = "orders"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

resource "aws_ecr_repository" "orders_api" {
  name                 = "orders-api"
  image_tag_mutability = "IMMUTABLE" # тег нельзя перезаписать другим образом

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_db_instance" "orders" {
  identifier                  = "orders-${var.environment}"
  engine                      = "postgres"
  engine_version              = "17"
  instance_class              = "db.t4g.medium"
  allocated_storage           = 50
  db_name                     = "orders"
  username                    = "orders_admin"
  manage_master_user_password = true # пароль генерирует AWS и хранит в Secrets Manager, не в state
  storage_encrypted           = true
  multi_az                    = var.environment == "prod"
  deletion_protection         = var.environment == "prod"
  skip_final_snapshot         = var.environment != "prod"
  final_snapshot_identifier   = "orders-${var.environment}-final"

  lifecycle {
    prevent_destroy = true
  }
}

output "ecr_repository_url" {
  value = aws_ecr_repository.orders_api.repository_url
}
```

**Ключевые тезисы:**
* Terraform/OpenTofu описывает инфраструктуру декларативно; `plan` обязательно ревьюят, особенно строки о пересоздании (`must be replaced`) stateful-ресурсов.
* State хранится в удалённом backend с версионированием, шифрованием и блокировкой (`use_lockfile` для S3 в Terraform 1.10+), никогда в Git.
* State содержит секреты в открытом виде, `sensitive = true` лишь скрывает вывод, поэтому секреты лучше генерировать на стороне облака.
* Окружения разделяют директориями с общими версионированными модулями и отдельным state (и часто отдельными аккаунтами).

---

## 8. Секреты и конфигурация: Vault, облачные KMS, ротация и User Secrets

Иерархия конфигурации ASP.NET Core (`appsettings.json` → `appsettings.{Environment}.json` → User Secrets в Development → переменные окружения → аргументы командной строки, где каждый следующий источник перекрывает предыдущий) позволяет держать один образ для всех окружений и подставлять значения снаружи. Но секреты требуют отдельного жизненного цикла: где хранятся, кто имеет к ним доступ, как попадают в процесс, как ротируются и как отзываются при утечке. Секрет в `appsettings.json`, в Git (даже в приватном репозитории и даже в удалённом коммите — история хранит всё) или в Dockerfile (`ENV` и `ARG` остаются в слоях и метаданных образа) — это уже инцидент.

**Локально** используется **Secret Manager** (`dotnet user-secrets init`, `dotnet user-secrets set "ConnectionStrings:Orders" "..."`): значения хранятся вне репозитория в профиле пользователя (`%APPDATA%\Microsoft\UserSecrets\<UserSecretsId>\secrets.json` в Windows) и автоматически подключаются `WebApplication.CreateBuilder` только в окружении Development. Важно понимать, что это **не шифрование**, а просто файл вне Git — средство не закоммитить пароль, а не защищённое хранилище. Для локальных зависимостей в Docker Compose используют файл `.env`, внесённый в `.gitignore`.

**В Kubernetes** объект `Secret` по умолчанию хранит данные в etcd лишь в base64 (это кодирование, а не шифрование). Минимальная гигиена: шифрование etcd at rest (в managed-кластерах — через интеграцию с KMS облака, envelope encryption), RBAC, запрещающий `get secrets` всем, кроме нужных сервисных аккаунтов, и отказ от хранения Secret-манифестов в Git в открытом виде. Источником правды для секретов служит внешнее хранилище: **HashiCorp Vault** / OpenBao, **AWS Secrets Manager**, **Azure Key Vault**, **Yandex Lockbox**. В кластер секреты доставляют через **External Secrets Operator** (синхронизирует секреты хранилища в объекты Secret), **Secrets Store CSI Driver** (монтирует секреты файлами напрямую из хранилища) или Vault Agent Injector; для GitOps-репозиториев применяют Sealed Secrets или SOPS, чтобы в Git лежал только зашифрованный вариант. Доступ пода к хранилищу должен идти через **workload identity** (EKS Pod Identity / IRSA, Azure Workload Identity, сервисные аккаунты Yandex Cloud), а не через статический ключ, который сам является секретом.

**KMS** (AWS KMS, Azure Key Vault keys, Yandex KMS) хранит мастер-ключи, которые никогда не покидают HSM, и реализует **envelope encryption**: данные шифруются локальным ключом данных (DEK), а сам DEK — мастер-ключом в KMS. Так шифруют etcd, бакеты, бэкапы и чувствительные поля в БД. **Ротация** — главное, что отличает зрелую систему: секрет, который невозможно сменить без даунтайма, рано или поздно утечёт и останется вечным. Приёмы: две действующие версии секрета одновременно (старая и новая) на время переключения; **динамические секреты** Vault (database secrets engine выдаёт уникальные логин/пароль к PostgreSQL с TTL и автоматически их отзывает); IAM-аутентификация к БД вместо паролей. На стороне .NET это значит: читать секреты через `IOptionsMonitor<T>` с перезагрузкой конфигурации, а не кэшировать строку подключения в статике; для Npgsql есть `NpgsqlDataSourceBuilder.UsePeriodicPasswordProvider`, периодически запрашивающий актуальный пароль или токен для новых физических соединений пула.

```csharp
using Azure.Extensions.AspNetCore.Configuration.Secrets;
using Azure.Identity;

var builder = WebApplication.CreateBuilder(args);
// Development: User Secrets уже подключены CreateBuilder (dotnet user-secrets set ...)

if (builder.Environment.IsProduction())
{
    // Key Vault: секрет "ConnectionStrings--Orders" становится ключом "ConnectionStrings:Orders"
    builder.Configuration.AddAzureKeyVault(
        new Uri(builder.Configuration["KeyVault:Uri"]!),
        new WorkloadIdentityCredential(), // workload identity пода вместо статического client secret
        new AzureKeyVaultConfigurationOptions { ReloadInterval = TimeSpan.FromMinutes(5) });
}

// Вариант для Secrets Store CSI / смонтированного Secret: один файл = один ключ конфигурации
builder.Configuration.AddKeyPerFile("/mnt/secrets", optional: true, reloadOnChange: true);

builder.Services.AddOptions<SmtpOptions>()
    .Bind(builder.Configuration.GetSection("Smtp"))
    .ValidateDataAnnotations()
    .ValidateOnStart(); // нет секрета: под падает на старте, а не на первом письме

var app = builder.Build();

// IOptionsMonitor видит новое значение после ротации без рестарта пода
app.MapPost("/notify", (IOptionsMonitor<SmtpOptions> smtp) =>
    Results.Ok(new { host = smtp.CurrentValue.Host }));

app.Run();

public sealed class SmtpOptions
{
    [System.ComponentModel.DataAnnotations.Required]
    public string Host { get; init; } = "";

    [System.ComponentModel.DataAnnotations.Required]
    public string Password { get; init; } = "";
}
```

**Ключевые тезисы:**
* User Secrets — удобство для Development (файл вне Git), а не шифрование; секреты в Git, `appsettings.json` или слоях Dockerfile — уже инцидент.
* Kubernetes Secret — это base64; нужны шифрование etcd через KMS, RBAC и внешний источник правды (Vault, Secrets Manager, Key Vault, Lockbox) с доставкой через ESO или CSI.
* Доступ к хранилищу — через workload identity, а не через статические ключи; KMS реализует envelope encryption.
* Ротация без даунтайма требует двух действующих версий, динамических секретов и чтения через `IOptionsMonitor<T>` / периодических провайдеров паролей.

---

## 9. AppSec: OWASP Top 10 для ASP.NET Core, SAST и DAST

**OWASP Top 10** — консенсусный список самых распространённых классов уязвимостей веб-приложений. Классическая редакция 2021 года начинается с **A01 Broken Access Control** (нарушение контроля доступа), за ним идут Cryptographic Failures, Injection, Insecure Design, Security Misconfiguration, Vulnerable and Outdated Components, Identification and Authentication Failures, Software and Data Integrity Failures, Security Logging and Monitoring Failures и SSRF. В редакции 2025 года Broken Access Control остался на первом месте, поднялась Security Misconfiguration, появилась отдельная категория про сбои цепочки поставок ПО (Software Supply Chain Failures) и категория про некорректную обработку исключительных ситуаций, а SSRF вошла в контроль доступа. На собеседовании ценят не заученную нумерацию, а умение показать, как каждый класс проявляется в конкретном ASP.NET Core-коде.

**Broken Access Control** в бэкенде — это прежде всего **IDOR** (Insecure Direct Object Reference): эндпоинт `GET /orders/{id}` помечен `[Authorize]`, но не проверяет, что заказ принадлежит текущему пользователю или тенанту, и любой аутентифицированный пользователь перебирает чужие заказы. Защита — проверка владения в самом запросе к БД (`Where(o => o.CustomerId == userId)`), глобальные фильтры запросов EF Core для multi-tenancy, resource-based authorization через `IAuthorizationService` и **fallback policy**, требующая аутентификации для всех эндпоинтов по умолчанию (публичные помечаются явно через `AllowAnonymous`). Сюда же относится **mass assignment / over-posting**: биндинг входящего JSON прямо в EF-сущность позволяет клиенту выставить `IsAdmin = true` или чужой `TenantId`; используйте отдельные DTO для входа и выхода.

**Injection**: EF Core параметризует LINQ и интерполированные строки в `FromSql`/`ExecuteSql` (интерполяция превращается в параметры `DbParameter`), но `FromSqlRaw` с конкатенацией пользовательского ввода и Dapper со склейкой строк — классическая SQL-инъекция. **Cryptographic Failures** в контексте Kubernetes часто проявляются неожиданно: ключи **ASP.NET Core Data Protection** (которыми шифруются cookie аутентификации, antiforgery-токены и данные `IDataProtector`) по умолчанию хранятся в файловой системе контейнера, поэтому при нескольких репликах cookie, выданная одним подом, не расшифровывается другим, а после рестарта все сессии становятся невалидными. Ключи нужно хранить в общем хранилище (`PersistKeysToStackExchangeRedis`, Azure Blob, БД) и защищать (`ProtectKeysWithAzureKeyVault`, сертификат). Пароли хешируют медленными алгоритмами (`PasswordHasher<TUser>` из Identity использует PBKDF2), а не SHA-256. **Security Misconfiguration**: включённая Developer Exception Page или Swagger в проде, стектрейсы в ответах вместо `ProblemDetails`, CORS с `AllowAnyOrigin` вместе с credentials, заголовок `Server: Kestrel`, отсутствие HSTS. **SSRF**: эндпоинт, скачивающий картинку по URL от пользователя, может обратиться к `http://169.254.169.254/` (metadata-сервис облака с кредами ноды) или к внутренним сервисам кластера; нужен allowlist доменов и запрет приватных диапазонов IP. **Logging failures**: не логировать токены, пароли и PII, но обязательно логировать события безопасности (неудачные входы, отказы в доступе) с корреляцией по `traceId`.

**SAST** (Static Application Security Testing) анализирует исходный код без запуска: GitHub **CodeQL**, Roslyn-анализаторы (`AnalysisLevel`, правила безопасности `CA2100`, `CA3001`, `CA5350`…), SonarQube, Semgrep; секрет-сканеры (GitHub secret scanning с push protection, gitleaks) ловят ключи до попадания в историю. **DAST** (Dynamic Application Security Testing) атакует работающее приложение снаружи: **ZAP** (бывший OWASP ZAP) в baseline-режиме в CI против staging находит отсутствующие заголовки, открытые эндпоинты и типовые инъекции, а API-сканирование по OpenAPI-спецификации проверяет все эндпоинты. SCA (Software Composition Analysis — Dependabot, NuGet Audit, Trivy) закрывает уязвимые зависимости. Ни один инструмент не заменяет threat modeling на этапе дизайна (категория Insecure Design): вопрос «что будет, если клиент пришлёт чужой `tenantId`» задаётся на ревью архитектуры, а не сканером.

```csharp
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using StackExchange.Redis;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(k => k.AddServerHeader = false); // убрать "Server: Kestrel"

builder.Services.AddAuthentication().AddJwtBearer(); // параметры из "Authentication:Schemes:Bearer"
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())
    .AddPolicy("orders:write", p => p.RequireClaim("scope", "orders.write"));

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddFixedWindowLimiter("login", l => { l.PermitLimit = 5; l.Window = TimeSpan.FromMinutes(1); });
});

// Общие ключи Data Protection для всех реплик (иначе cookie/antiforgery ломаются между подами)
var redis = ConnectionMultiplexer.Connect(builder.Configuration.GetConnectionString("Redis")!);
builder.Services.AddDataProtection()
    .SetApplicationName("orders-api")
    .PersistKeysToStackExchangeRedis(redis, "DataProtection-Keys");

builder.Services.AddProblemDetails();
builder.Services.AddDbContext<OrdersDb>(o => o.UseNpgsql(builder.Configuration.GetConnectionString("Orders")));

var app = builder.Build();

app.UseExceptionHandler(); // ProblemDetails без стектрейсов
app.UseHsts();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

// A01: проверка владельца в запросе, а не только факт аутентификации; наружу — DTO, а не сущность
app.MapGet("/orders/{id:guid}", async (Guid id, ClaimsPrincipal user, OrdersDb db, CancellationToken ct) =>
{
    string? userId = user.FindFirstValue(ClaimTypes.NameIdentifier);
    OrderDto? order = await db.Orders.AsNoTracking()
        .Where(o => o.Id == id && o.CustomerId == userId)
        .Select(o => new OrderDto(o.Id, o.Total, o.Status))
        .FirstOrDefaultAsync(ct);

    return order is null ? Results.NotFound() : Results.Ok(order);
});

app.MapPost("/auth/login", (LoginRequest request) => Results.Ok())
    .AllowAnonymous()
    .RequireRateLimiting("login"); // защита от перебора паролей

app.Run();
```

**Ключевые тезисы:**
* Broken Access Control (IDOR, mass assignment) — уязвимость номер один: проверяйте владение ресурсом в запросе к БД, используйте fallback policy и отдельные DTO.
* EF Core параметризует LINQ и интерполяцию в `FromSql`, но `FromSqlRaw` с конкатенацией и склейка строк в Dapper — SQL-инъекция.
* В Kubernetes ключи Data Protection обязаны лежать в общем защищённом хранилище, иначе cookie и antiforgery ломаются между репликами.
* SAST (CodeQL, анализаторы), SCA (Dependabot, NuGet Audit), DAST (ZAP против staging) и секрет-сканирование дополняют друг друга, но не заменяют threat modeling.

---

## 10. Сеть для бэкендера: DNS, TLS/mTLS, L4/L7-балансировка и service mesh

**DNS в Kubernetes** обслуживает CoreDNS: Service доступен по имени `orders-api` внутри своего namespace, по `orders-api.warehouse` из соседнего и по полному имени `orders-api.warehouse.svc.cluster.local`. В `/etc/resolv.conf` пода по умолчанию стоят `ndots:5` и несколько search-доменов, поэтому внешнее имя вроде `api.stripe.com` (меньше пяти точек) сначала перебирается через все search-домены кластера, порождая серию лишних запросов к CoreDNS на каждое разрешение имени. Под нагрузкой это заметно: решения — полное имя с точкой в конце (`api.stripe.com.`), снижение `ndots` через `dnsConfig` пода, NodeLocal DNSCache. Второй классический .NET-нюанс — кэширование DNS долгоживущими соединениями: `HttpClient` с вечным пулом соединений не замечает смены IP за именем (например, при blue-green переключении внешнего сервиса). `IHttpClientFactory` пересоздаёт обработчики (по умолчанию раз в 2 минуты), а при прямом использовании `SocketsHttpHandler` задают `PooledConnectionLifetime`.

**TLS** в типичной схеме терминируется на входе (Ingress-контроллер, Gateway или облачный балансировщик), сертификаты выпускает и продлевает **cert-manager** (Let's Encrypt или корпоративный CA), а внутри кластера трафик часто идёт открытым HTTP. Модель **zero trust** требует **mTLS** между сервисами: обе стороны предъявляют сертификаты, что даёт и шифрование, и криптографическую идентичность вызывающего сервиса (на ней строят политики «только `checkout` может вызывать `payments`»). Делать mTLS вручную в каждом сервисе (выпуск, ротация сертификатов, `ClientCertificateMode.RequireCertificate` в Kestrel, проверка цепочки) дорого, поэтому его обычно отдают service mesh. Базовую сегментацию даёт **NetworkPolicy** (`networking.k8s.io/v1`): по умолчанию в Kubernetes любой под может обратиться к любому, и политика default-deny с явными разрешениями — обязательный минимум для prod (при условии, что CNI-плагин, например Calico или Cilium, поддерживает политики).

**L4 vs L7.** Балансировщик четвёртого уровня (Kubernetes Service через kube-proxy или eBPF, AWS NLB, Azure Load Balancer) видит только TCP/UDP-соединения и распределяет **соединения**, а не запросы. Балансировщик седьмого уровня (Ingress-контроллер, Envoy, AWS ALB, Azure Application Gateway) понимает HTTP: маршрутизирует по хосту, пути и заголовкам, распределяет **отдельные запросы**, терминирует TLS, делает ретраи и разделение трафика по весам. Отсюда известная ловушка **gRPC**: HTTP/2 мультиплексирует все вызовы в одно долгоживущее соединение, и при балансировке через обычный ClusterIP-сервис весь трафик клиента навсегда уходит в один под, а новые поды, добавленные HPA, простаивают. Решения: L7-прокси или mesh, понимающие HTTP/2, либо клиентская балансировка в `Grpc.Net.Client` через headless-сервис и схему `dns:///` с политикой `round_robin`.

**Service mesh** (Istio, Linkerd, Cilium Service Mesh) выносит сетевую логику из кода в инфраструктуру: mTLS и идентичность сервисов, L7-балансировку, ретраи и таймауты, разделение трафика для canary, единую телеметрию. Классическая модель — sidecar-прокси (Envoy, linkerd2-proxy) рядом с каждым подом; у Istio есть ambient mode без sidecar (L4-прокси ztunnel на ноде и опциональные waypoint-прокси для L7), снижающий накладные расходы. Цена mesh — дополнительная задержка на каждом хопе, память и CPU на прокси, сложность отладки и обновления, а ещё дублирование с Polly: ретраи в mesh и ретраи в коде перемножаются и могут вызвать шторм повторов. Mesh оправдан, когда сервисов десятки, есть требование mTLS/zero trust от безопасности или комплаенса, нужен canary с весами для многих команд или сервисы написаны на разных стеках; для 3–5 .NET-сервисов обычно достаточно NetworkPolicy, TLS на входе, Polly и OpenTelemetry.

```csharp
using System.Security.Authentication;
using Grpc.Core;
using Grpc.Net.Client;
using Grpc.Net.Client.Configuration;
using Microsoft.AspNetCore.Server.Kestrel.Https;

var builder = WebApplication.CreateBuilder(args);

// HTTP: фабрика клиентов; полное имя сервиса с точкой в конце не перебирает search-домены (ndots:5)
builder.Services.AddHttpClient("inventory", c =>
    c.BaseAddress = new Uri("http://inventory.warehouse.svc.cluster.local."));

// gRPC: клиентская балансировка по всем подам headless-сервиса (clusterIP: None)
builder.Services.AddSingleton(_ => GrpcChannel.ForAddress(
    "dns:///pricing-headless.warehouse.svc.cluster.local:8080",
    new GrpcChannelOptions
    {
        Credentials = ChannelCredentials.Insecure, // TLS/mTLS обеспечивает mesh; без mesh — SecureSsl
        ServiceConfig = new ServiceConfig { LoadBalancingConfigs = { new RoundRobinConfig() } }
    }));

// mTLS без mesh: Kestrel требует клиентский сертификат (проверку цепочки и прав настраивают отдельно)
builder.WebHost.ConfigureKestrel(k => k.ConfigureHttpsDefaults(https =>
{
    https.ClientCertificateMode = ClientCertificateMode.RequireCertificate;
    https.SslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13;
}));

var app = builder.Build();
app.Run();
```

**Ключевые тезисы:**
* `ndots:5` превращает каждое внешнее имя в серию DNS-запросов; помогают FQDN с точкой, `dnsConfig` и NodeLocal DNSCache, а `IHttpClientFactory`/`PooledConnectionLifetime` решают проблему кэширования IP.
* TLS обычно терминируется на входе (cert-manager), mTLS между сервисами даёт шифрование и идентичность, NetworkPolicy default-deny — обязательный минимум.
* L4 распределяет соединения, L7 — запросы; gRPC через обычный ClusterIP «прилипает» к одному поду, нужен L7-прокси или клиентская балансировка через headless-сервис.
* Service mesh оправдан при десятках сервисов, требованиях zero trust и сложной маршрутизации; для небольшой системы он чаще добавляет сложность, чем пользы.

---

## 11. Managed-сервисы облаков (AWS / Azure / Yandex Cloud) vs self-hosted

Главный вопрос при выборе — не «что дешевле по прайсу», а **кто отвечает за эксплуатацию**. Облака работают по **модели разделённой ответственности** (shared responsibility): в managed PostgreSQL провайдер отвечает за железо, ОС, патчи СУБД, автоматические бэкапы с point-in-time recovery, репликацию и failover между зонами доступности, а вы — за схему, индексы, запросы, пользователей и сетевой доступ. В self-hosted варианте (PostgreSQL на ВМ или в Kubernetes через оператор вроде CloudNativePG, Kafka через Strimzi) всё это ложится на вашу команду, включая ночные дежурства, тестирование восстановления из бэкапа и обновление мажорных версий.

Типовые соответствия managed-сервисов: Kubernetes — **Amazon EKS**, **Azure AKS**, **Yandex Managed Service for Kubernetes**; PostgreSQL — **Amazon RDS / Aurora**, **Azure Database for PostgreSQL Flexible Server**, **Yandex Managed Service for PostgreSQL**; брокеры — **Amazon SQS/SNS** и **MSK** (Kafka), **Azure Service Bus** и **Event Hubs** (с Kafka-совместимым протоколом), **Yandex Message Queue** и Managed Service for Apache Kafka; кэш — **ElastiCache** (Redis/Valkey), **Azure Managed Redis**, Yandex Managed Service для Redis/Valkey; секреты и ключи — **Secrets Manager + KMS**, **Key Vault**, **Lockbox + KMS**. Для разработчика, планирующего работу в Японии, полезно знать, что японские компании активно используют AWS (регионы Tokyo `ap-northeast-1` и Osaka `ap-northeast-3`), Azure (Japan East / Japan West) и Google Cloud, а требования закона о защите персональных данных (APPI) и внутренние политики клиентов часто диктуют размещение данных в японских регионах. Yandex Cloud актуален для рынка РФ — переносимые навыки здесь: Kubernetes, Terraform, PostgreSQL и общие принципы, а не названия конкретных сервисов.

Аргументы за managed: скорость старта, HA и бэкапы «из коробки», интеграция с IAM и KMS, отсутствие экспертизы DBA/SRE в команде. Аргументы против: **vendor lock-in** (особенно у проприетарных сервисов вроде DynamoDB, Cosmos DB или SQS с их собственными API), ограничения на расширения и версии, цена на больших объёмах и **скрытые расходы**: исходящий трафик (egress), межзональный трафик, NAT Gateway, IOPS дисков, хранение логов. Self-hosted выигрывает на большом стабильном масштабе при наличии сильной платформенной команды, при жёстких требованиях к on-premise или когда нужна конфигурация, которую managed не позволяет.

Для .NET-кода правильный архитектурный ответ — снижать стоимость смены провайдера там, где это дёшево: стандартные протоколы (PostgreSQL wire protocol, AMQP, Kafka, Redis, S3-совместимый API), абстракции уровня MassTransit для брокеров, OpenTelemetry вместо проприетарных SDK наблюдаемости. При этом полная облачная нейтральность («запустим где угодно») стоит дорого и почти никогда не окупается: разумно принимать lock-in осознанно, на уровне managed-сервисов со стандартным протоколом, а не изобретать собственный слой абстракций над всеми облаками.

```text
Критерий                   | Managed (RDS / Flexible Server / MDB) | Self-hosted (ВМ / оператор в k8s)
---------------------------+---------------------------------------+------------------------------------
Патчи, бэкапы, PITR        | провайдер                             | ваша команда (+ тесты восстановления)
HA / failover между AZ     | галочка Multi-AZ                      | Patroni / CloudNativePG, дежурства
Время до прода             | часы                                  | недели
Гибкость (версии, расш.)   | ограничена провайдером                | полная
Стоимость на малом объёме  | ниже (нет людей на эксплуатацию)      | выше (время SRE/DBA)
Стоимость на большом       | может быть заметно выше               | ниже при сильной платформенной команде
Lock-in                    | низкий при стандартном протоколе      | минимальный
Комплаенс (APPI, on-prem)  | выбор региона, сертификации облака    | полный контроль размещения
```

**Ключевые тезисы:**
* Выбор managed vs self-hosted — это прежде всего выбор, кто отвечает за патчи, бэкапы, failover и дежурства (shared responsibility model).
* Managed-сервисы со стандартным протоколом (PostgreSQL, Kafka, Redis, S3 API) дают скорость и низкий lock-in; проприетарные API повышают стоимость смены провайдера.
* Учитывайте скрытые расходы: egress, межзональный трафик, NAT, IOPS, логи.
* Для работы в Японии ключевые платформы — AWS и Azure в японских регионах с учётом требований APPI к размещению данных.

---

## 12. Диагностика и инциденты в Kubernetes: describe, logs, events, OOMKilled, CrashLoopBackOff, постмортемы

Диагностика в кластере идёт сверху вниз по стандартному маршруту. `kubectl get pods -o wide` показывает статус, число рестартов и ноду. `kubectl describe pod` — самая информативная команда: состояние контейнеров (`State`, `Last State` с причиной `Reason` и кодом выхода `Exit Code`), результаты проб, назначенные ресурсы и, главное, раздел **Events** внизу (неудачное планирование, ошибки скачивания образа, проваленные пробы, OOM). `kubectl logs` выдаёт stdout текущего контейнера, а `kubectl logs --previous` — логи **предыдущего**, упавшего экземпляра, что критично при циклических рестартах. `kubectl get events --sort-by=.lastTimestamp` даёт хронологию по namespace, `kubectl top pod --containers` (нужен metrics-server) — фактическое потребление CPU и памяти.

Типовые статусы и их причины:
* **Pending** — планировщик не нашёл ноду: не хватает ресурсов по requests (`Insufficient cpu/memory` в Events), не выполняются nodeSelector/affinity/taints, PVC не привязан.
* **ImagePullBackOff / ErrImagePull** — опечатка в имени или теге, нет прав на приватный реестр (`imagePullSecrets`), удалённый тег.
* **CrashLoopBackOff** — контейнер стартует и падает, kubelet перезапускает его с экспоненциальной задержкой до 5 минут. Причины в .NET: исключение при старте (нет строки подключения, `ValidateOnStart` не прошёл, недоступна БД при миграции в `Program.cs`), неверный `ENTRYPOINT`, слишком агрессивная liveness-проба, убивающая под до окончания старта (лечится startupProbe). Смотреть `logs --previous` и `Exit Code`.
* **OOMKilled** (код выхода 137 = 128 + SIGKILL) — процесс превысил memory limit. Варианты: реальная утечка, лимит меньше рабочего набора, Server GC на маленьком поде, большие LOH-аллокации (чтение файлов и ответов целиком в память), нативная память. Код 143 (128 + SIGTERM) — штатное завершение по сигналу, 139 — SIGSEGV в нативном коде.
* **Running, но 0/1 Ready** — проваливается readiness: зависимость недоступна или проба слишком строгая; трафик на под не идёт.

Для глубокой диагностики .NET-процесса в контейнере применяют **эфемерные контейнеры**: `kubectl debug` с флагом `--target` добавляет к работающему поду временный контейнер с инструментами, разделяющий пространство процессов с целевым контейнером — это особенно важно для chiseled-образов без shell. Для снятия дампов и трейсов на постоянной основе удобен **dotnet-monitor** в виде sidecar (HTTP API для дампов, трейсов и метрик, правила автоматического сбора по триггерам), а для падений — переменные `DOTNET_DbgEnableMiniDump=1` и `DOTNET_DbgMiniDumpName` с путём на смонтированный том, чтобы дамп пережил рестарт контейнера. Дальше анализ идёт уже знакомыми `dotnet-dump analyze`, `dumpheap -stat` и `gcroot`. Откат: `kubectl rollout undo` быстро возвращает предыдущий ReplicaSet, но при GitOps с `selfHeal` Argo CD вернёт версию из Git, поэтому правильный откат — `git revert` в репозитории деплоя (или временная приостановка автосинхронизации на время инцидента с последующей фиксацией в Git).

**Инцидент-менеджмент** важнее отдельных команд. Во время инцидента приоритет — **смягчение последствий** (откат, выключение feature flag, масштабирование, переключение трафика), а не поиск первопричины. Роли: incident commander координирует, остальные чинят и ведут коммуникацию со стейкхолдерами. После инцидента пишется **blameless postmortem**: хронология с метками времени, влияние на пользователей и бизнес (сколько запросов упало, нарушен ли SLO и сколько съедено error budget), время обнаружения и восстановления (MTTD/MTTR), первопричина и способствующие факторы (метод «5 почему»), что сработало хорошо и **action items** с владельцами и сроками. Принцип blameless означает, что вопрос звучит как «почему система позволила человеку совершить эту ошибку», а не «кто виноват»; иначе люди начинают скрывать информацию, и организация перестаёт учиться.

```bash
NS=orders-prod
POD=orders-api-7d9f8b6c5-x2kqp

# 1. Общая картина: статусы, рестарты, ноды
kubectl get pods -n $NS -o wide

# 2. Причина последнего падения, пробы и Events
kubectl describe pod $POD -n $NS
kubectl get pod $POD -n $NS -o jsonpath='{.status.containerStatuses[0].lastState.terminated.reason}'

# 3. Логи упавшего экземпляра (при CrashLoopBackOff текущий может быть пустым)
kubectl logs $POD -n $NS --previous

# 4. Хронология событий и фактическое потребление ресурсов
kubectl get events -n $NS --sort-by=.lastTimestamp
kubectl top pod -n $NS --containers

# 5. Эфемерный контейнер с инструментами рядом с процессом .NET (chiseled-образ без shell)
kubectl debug -it $POD -n $NS --image=mcr.microsoft.com/dotnet/sdk:10.0 --target=api -- bash

# 6. История и откат (при GitOps откатывать через git revert в репозитории деплоя!)
kubectl rollout history deployment/orders-api -n $NS
kubectl rollout undo deployment/orders-api -n $NS
kubectl rollout status deployment/orders-api -n $NS
```

**Ключевые тезисы:**
* Маршрут диагностики: `get pods` → `describe pod` (Last State, Exit Code, Events) → `logs --previous` → `get events` → `top`.
* `OOMKilled`/137 — превышение memory limit, `CrashLoopBackOff` — падение при старте или агрессивная liveness; причина почти всегда видна в `describe` и логах предыдущего экземпляра.
* Для chiseled-образов используют `kubectl debug --target` и dotnet-monitor; при GitOps откат делают через Git, иначе `selfHeal` вернёт сломанную версию.
* Во время инцидента сначала смягчают последствия, затем пишут blameless postmortem с хронологией, влиянием на SLO и action items с владельцами.

---

## Каверзные вопросы от тимлида

1. **Вопрос:** *Ночью у нас на 40 секунд моргнул PostgreSQL, а API лежал 7 минут: все поды ушли в рестарт одновременно. В liveness-пробе стоит `/health`, который проверяет БД и Redis. Что не так?*
   * **Слабый ответ:** «Надо увеличить `failureThreshold` у liveness до 10, чтобы под не перезапускался так быстро».
   * **Сильный ответ сеньора:** «Liveness не должна проверять внешние зависимости — она отвечает только на вопрос, жив ли процесс. При сбое БД kubelet перезапустил все реплики разом, и мы получили холодный старт, прогрев и шторм подключений к только что поднявшейся базе. Разделяю эндпоинты: `/health/live` без зависимостей для liveness и startupProbe, `/health/ready` с БД и Redis для readiness — тогда при сбое базы поды просто выводятся из балансировки и возвращаются без рестарта. Дополнительно смотрю, чтобы деградация зависимостей обрабатывалась Polly (circuit breaker), а API отдавал быстрый `503`, а не висел на таймаутах».

2. **Вопрос:** *Под с memory limit 512Mi периодически получает `OOMKilled`, хотя метрики GC показывают управляемую кучу около 250 МБ. Разработчик предлагает поднять лимит до 2Gi. Твои действия?*
   * **Слабый ответ:** «Поднять лимит — нормальное решение, памяти в кластере много, а GC сам разберётся».
   * **Сильный ответ сеньора:** «Сначала выясняю, что занимает остальное: OOM killer смотрит на всю память cgroup — управляемую кучу, нативные аллокации, стеки потоков, код JIT, буферы сокетов и page cache. Проверяю режим GC: Server GC на маленьком поде создаёт кучи по числу ядер и держит много зарезервированной памяти — пробую DATAS (по умолчанию в .NET 9+) или Workstation GC, а также явный `GCHeapHardLimitPercent`. Ищу LOH-аллокации (чтение тел запросов и файлов целиком вместо стриминга) и нативные утечки через `dotnet-counters` и дамп. Если рабочий набор честно больше лимита — поднимаю лимит осознанно, выставив requests равными limits, а не вслепую до 2Gi».

3. **Вопрос:** *На каждом релизе через rolling update у нас в течение пары секунд сыпятся `502` от Ingress. Readiness-проба есть. Откуда ошибки?*
   * **Слабый ответ:** «Значит, новый под ещё не прогрелся — надо добавить `initialDelaySeconds: 30` в readiness».
   * **Сильный ответ сеньора:** «Readiness защищает новые поды, а ошибки идут от старых. Удаление пода и обновление маршрутов в EndpointSlice, kube-proxy и Ingress-контроллере идут параллельно: процесс получает SIGTERM, Kestrel перестаёт принимать соединения, а балансировщики ещё несколько секунд шлют на него запросы. Добавляю `preStop` с паузой 5–10 секунд (встроенный `sleep` в Kubernetes 1.30+, поскольку в chiseled-образе нет утилиты `sleep`), проверяю, что `HostOptions.ShutdownTimeout` вместе с паузой меньше `terminationGracePeriodSeconds`, а `ENTRYPOINT` записан в exec form, чтобы SIGTERM вообще доходил до процесса .NET».

4. **Вопрос:** *Сервис на поде с `limits.cpu: 500m` показывает среднюю загрузку CPU 30%, но p99 latency скачет до секунды. Почему средняя загрузка врёт?*
   * **Слабый ответ:** «Раз CPU 30%, проблема точно не в процессоре, надо искать медленные запросы в БД».
   * **Сильный ответ сеньора:** «Средняя загрузка за минуту скрывает CFS-троттлинг: квота 50 мс процессорного времени на период 100 мс выбирается за несколько миллисекунд при всплеске (GC, JIT, пачка параллельных запросов), и все потоки замораживаются до конца периода. Смотрю метрики `container_cpu_cfs_throttled_periods_total` / `throttled_seconds`. Плюс с лимитом 500m рантайм видит `ProcessorCount = 1`, что влияет на GC и ThreadPool. Варианты: убрать CPU limit, оставив честные requests (если политика кластера позволяет), или поднять лимит, а также проверить блокирующий код, который усугубляет нехватку потоков».

5. **Вопрос:** *Коллега говорит: «Пароли от БД у нас лежат в Kubernetes Secret, значит, они зашифрованы, можно и манифест в Git положить — он же в base64». Согласен?*
   * **Слабый ответ:** «Да, base64 — это шифрование, без ключа его не прочитать».
   * **Сильный ответ сеньора:** «Нет: base64 — это кодирование, `echo ... | base64 -d` раскрывает его за секунду. Secret в Git — это утечка навсегда, даже после удаления коммита. В etcd секреты по умолчанию тоже хранятся без шифрования, если не включено шифрование at rest через KMS. Правильно: источник правды — Vault / Secrets Manager / Key Vault / Lockbox, доставка через External Secrets Operator или CSI Driver, доступ по workload identity, RBAC на `get secrets`, а в GitOps-репозитории — только зашифрованные Sealed Secrets/SOPS или ссылки `ExternalSecret`. И раз пароль уже мог утечь — его нужно ротировать».

6. **Вопрос:** *Terraform state у нас лежит локально у одного инженера, иногда его коммитят в Git, чтобы «другие тоже могли применить». Какие проблемы и как исправить?*
   * **Слабый ответ:** «Ничего страшного, главное — делать `git pull` перед `terraform apply`».
   * **Сильный ответ сеньора:** «Проблем три. Первая — state содержит секреты в открытом виде (пароли, ключи), и коммит в Git их раскрывает. Вторая — нет блокировки: два одновременных `apply` с разными версиями state портят его и могут дублировать или удалить ресурсы. Третья — потеря ноутбука означает потерю связи кода с реальной инфраструктурой. Переношу state в удалённый backend (S3 с версионированием, шифрованием и `use_lockfile`, Azure Storage или Terraform Cloud) через `terraform init -migrate-state`, ограничиваю доступ к бакету, чищу историю Git и ротирую всё, что было в state, а `apply` выполняю только из CI после ревью плана».

7. **Вопрос:** *В манифестах у нас `image: orders-api:latest` и `imagePullPolicy: Always`. Зато «всегда свежая версия». Что скажешь?*
   * **Слабый ответ:** «Удобно, при рестарте под сам подтянет последнюю версию, не нужно обновлять манифесты».
   * **Сильный ответ сеньора:** «Это лишает нас воспроизводимости и контроля: при рестарте пода или новой ноде в одном Deployment окажутся разные версии кода, откат невозможен (неясно, на что откатываться), а Git не отражает того, что реально работает. Плюс это риск supply chain: тот, кто сможет запушить `latest`, выкатит код в прод без деплоя. Использую неизменяемые теги (SHA коммита или semver) с `IMMUTABLE` в реестре, а в GitOps-манифестах — digest; образы подписываю cosign, а admission-контроллер (Kyverno, policy-controller) пропускает в кластер только подписанные образы из нашего реестра».

8. **Вопрос:** *Мы перевели межсервисное взаимодействие на gRPC, HPA поднял `pricing` с 3 до 10 подов, но нагрузка всё равно приходится на первые три, а новые простаивают. Почему?*
   * **Слабый ответ:** «HPA работает неправильно — нужно перезапустить Deployment или поменять метрику на память».
   * **Сильный ответ сеньора:** «Kubernetes Service — балансировщик L4, он распределяет соединения, а не запросы. gRPC работает поверх HTTP/2 и мультиплексирует все вызовы в одно долгоживущее соединение, поэтому клиенты остаются привязанными к подам, к которым подключились при старте. Решения: клиентская балансировка в `Grpc.Net.Client` через headless-сервис и `dns:///` с `round_robin`, L7-прокси или service mesh, понимающие HTTP/2, либо как минимум ограничение времени жизни соединений на сервере (`MaxConnectionAge`-подобные настройки в прокси), чтобы клиенты периодически переподключались».

9. **Вопрос:** *Хотим выкатывать через canary 5% трафика. Но в релизе миграция EF Core переименовывает колонку `Price` в `UnitPrice`. Какие проблемы?*
   * **Слабый ответ:** «Миграция применится при старте нового пода через `Database.Migrate()`, canary проверит, что всё работает, и мы раскатим на 100%».
   * **Сильный ответ сеньора:** «Во время canary 95% трафика обслуживает старая версия, которая читает `Price` — после переименования она сломается сразу, и canary теряет смысл: откат кода не вернёт схему. Делаю expand/contract: релиз 1 добавляет `UnitPrice`, код пишет в обе колонки и читает новую, бэкфилл данных; релиз 2 перестаёт использовать `Price`; релиз 3 удаляет старую колонку. Миграции применяю отдельным шагом (Job или migration bundle, идемпотентный скрипт), а не через `Database.Migrate()` в каждом поде — там гонка между репликами и избыточные DDL-права у приложения. Рискованную логику дополнительно закрываю feature flag».

10. **Вопрос:** *Во время ночного инцидента дежурный сделал `kubectl rollout undo` и `kubectl edit`, чтобы поднять реплики. Через три минуты сломанная версия вернулась сама. Что произошло и как правильно?*
    * **Слабый ответ:** «Видимо, `rollout undo` не сработал, надо было удалить поды вручную».
    * **Сильный ответ сеньора:** «У нас Argo CD с `selfHeal`: он увидел дрейф между кластером и Git и вернул описанное в Git состояние — то есть сломанную версию. При GitOps откат — это `git revert` коммита с новым digest в репозитории деплоя (быстро и с аудитом). Если нужна мгновенная реакция, временно отключаем автосинхронизацию Application, чиним вручную и сразу фиксируем то же состояние в Git. В постмортеме это отдельный action item: runbook отката для GitOps и, возможно, автоматический откат через Argo Rollouts по метрикам».

---

## Практические лабораторные работы

### Лаба 1: Деплой ASP.NET Core API в локальный кластер kind с пробами и HPA
1. Установи `kind` и `kubectl`, создай кластер командой `kind create cluster --name lab`.
2. Создай Minimal API на .NET 10 с эндпоинтами `/health/live` (без зависимостей) и `/health/ready` (через `AddHealthChecks()` с тегами) и `/work`, нагружающим CPU на 50–100 мс.
3. Напиши multi-stage `Dockerfile` с финальным образом `mcr.microsoft.com/dotnet/aspnet:10.0`, `USER app` и `ENTRYPOINT` в exec form, собери образ `orders-api:0.1.0` и загрузи его в кластер: `kind load docker-image orders-api:0.1.0 --name lab`.
4. Опиши `Deployment` (3 реплики, `imagePullPolicy: IfNotPresent`, requests/limits, startup/readiness/liveness пробы), `Service` и `PodDisruptionBudget`, примени через `kubectl apply -f`.
5. Установи metrics-server (для kind в его Deployment нужно добавить аргумент `--kubelet-insecure-tls`), создай `HorizontalPodAutoscaler` (`autoscaling/v2`, цель 60% CPU, от 2 до 6 реплик).
6. Запусти нагрузку изнутри кластера: `kubectl run load --rm -it --image=busybox:1.36 -- sh -c "while true; do wget -q -O /dev/null http://orders-api/work; done"` и наблюдай `kubectl get hpa -w`.
7. **Критерий проверки:** все поды в статусе `Running` и `1/1 Ready`, `kubectl port-forward svc/orders-api 8080:80` отвечает на `/health/ready`, под нагрузкой HPA увеличивает число реплик, а через 5 минут после остановки нагрузки (окно стабилизации) уменьшает его обратно.

### Лаба 2: Graceful shutdown без потерянных запросов
1. Добавь в API из Лабы 1 эндпоинт `/slow`, который выполняет `await Task.Delay(2000, ct)`, и логирование в обработчике `app.Lifetime.ApplicationStopping`.
2. Запусти в кластере под-нагрузчик: `kubectl run load --rm -it --image=busybox:1.36 -- sh -c 'ok=0; fail=0; i=0; while [ $i -lt 300 ]; do if wget -q -O /dev/null -T 5 http://orders-api/slow; then ok=$((ok+1)); else fail=$((fail+1)); fi; i=$((i+1)); done; echo ok=$ok fail=$fail'`. Параллельно выполни `kubectl rollout restart deployment/orders-api` и зафиксируй число ошибок.
3. Измени `ENTRYPOINT` на shell form (`ENTRYPOINT dotnet Api.dll`), пересобери образ и убедись по логам, что сообщение из `ApplicationStopping` больше не появляется, а под завершается только по истечении `terminationGracePeriodSeconds`. Верни exec form.
4. Добавь в контейнер `lifecycle.preStop.sleep.seconds: 5` (или `exec` со `sleep`, если образ не chiseled), выставь `HostOptions.ShutdownTimeout = 20 c` и `terminationGracePeriodSeconds: 30`, повтори эксперимент.
5. **Критерий проверки:** без `preStop` во время рестарта видны неудачные запросы, с `preStop` и корректным бюджетом таймаутов счётчик `fail` равен нулю, а в логах каждого старого пода есть запись о получении сигнала остановки и корректном завершении `BackgroundService`.

### Лаба 3: Ломаем под — OOMKilled, CrashLoopBackOff и мини-постмортем
1. Добавь в API эндпоинт `/leak`, который при каждом вызове добавляет `new byte[10_000_000]` в статический `List<byte[]>`, и выстави контейнеру `limits.memory: 256Mi`.
2. Вызови `/leak` в цикле через `kubectl port-forward` и наблюдай `kubectl get pods -w`; после рестарта выполни `kubectl describe pod` и найди `Last State: Terminated`, `Reason: OOMKilled`, `Exit Code: 137`.
3. Удали из Secret ключ строки подключения при включённом `ValidateOnStart()` и добейся статуса `CrashLoopBackOff`; найди причину через `kubectl logs --previous` и `kubectl get events --sort-by=.lastTimestamp`.
4. Поэкспериментируй с переменными `DOTNET_gcServer=0` и `DOTNET_GCHeapHardLimitPercent` (hex, например `0x32` для 50%) и сравни, как меняется поведение: `OutOfMemoryException` в .NET вместо убийства контейнера ядром.
5. Подключись к работающему поду эфемерным контейнером `kubectl debug -it <pod> --image=mcr.microsoft.com/dotnet/sdk:10.0 --target=api -- bash` и посмотри процессы и лимиты cgroup (`cat /sys/fs/cgroup/memory.max`).
6. Напиши blameless postmortem на одну страницу по одному из сбоев: хронология, влияние, первопричина, способствующие факторы, action items с владельцами.
7. **Критерий проверки:** ты умеешь по выводу `describe` и `logs --previous` за минуту отличить OOMKilled от ошибки старта, объяснить разницу между кодами 137 и 143 и показать, как настройки GC превращают убийство контейнера в управляемое исключение; постмортем не содержит поиска виноватых и содержит измеримые action items.

### Лаба 4: Kustomize overlays и GitOps с Argo CD в kind
1. Создай публичный репозиторий `orders-deploy` со структурой `base/` (Deployment, Service, kustomization.yaml) и `overlays/dev`, `overlays/prod` (разные `replicas`, `images.newTag`, патч ресурсов, `configMapGenerator`).
2. Проверь рендеринг командами `kubectl kustomize overlays/dev` и `kubectl kustomize overlays/prod` и убедись, что имя ConfigMap содержит хеш содержимого.
3. Установи Argo CD: `kubectl create namespace argocd` и `kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml`, открой UI через `kubectl port-forward svc/argocd-server -n argocd 8443:443` (пароль admin — в Secret `argocd-initial-admin-secret`).
4. Создай `Application` (`argoproj.io/v1alpha1`) на `overlays/dev` с `syncPolicy.automated` (`prune: true`, `selfHeal: true`).
5. Измени в Git литерал в `configMapGenerator` и тег образа, закоммить и наблюдай синхронизацию; затем вручную выполни `kubectl scale deployment/orders-api --replicas=1` и посмотри, что сделает Argo CD.
6. **Критерий проверки:** изменение в Git без единой команды `kubectl apply` приводит к rolling update подов (новое имя ConfigMap), ручное изменение числа реплик откатывается `selfHeal`, а откат релиза выполняется через `git revert`.

### Лаба 5: CI/CD-пайплайн в GitHub Actions с Testcontainers, SBOM, сканированием и подписью
1. Создай репозиторий с API и тестовым проектом, в котором есть интеграционный тест на `WebApplicationFactory<Program>` + Testcontainers PostgreSQL; включи `RestorePackagesWithLockFile` и закоммить `packages.lock.json`.
2. Напиши workflow по образцу из раздела 5: джоба `build-test` (`dotnet restore --locked-mode`, build, test), джоба `image` с минимальными `permissions`, сборкой через `docker/build-push-action` в GHCR с `sbom: true` и `provenance: mode=max`, и keyless-подписью `cosign sign` по digest.
3. Добавь `.github/dependabot.yml` с экосистемами `nuget`, `docker` и `github-actions` (еженедельно, с группировкой минорных обновлений) и включи CodeQL (code scanning) для C#.
4. Локально просканируй собранный образ Trivy: `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy image --severity HIGH,CRITICAL orders-api:local` и сравни результаты для образов `aspnet:10.0` и chiseled-варианта (`10.0-noble-chiseled`).
5. Установи cosign локально и проверь подпись опубликованного образа командой `cosign verify` с параметрами `--certificate-identity-regexp` (URL твоего workflow) и `--certificate-oidc-issuer https://token.actions.githubusercontent.com`.
6. **Критерий проверки:** PR запускает только сборку и тесты (Testcontainers успешно поднимает PostgreSQL на раннере), пуш в `main` публикует подписанный образ с SBOM-аттестацией, `cosign verify` проходит успешно, Dependabot создаёт первые PR, а chiseled-образ показывает заметно меньше найденных уязвимостей, чем полный.
