import { useEffect, useState } from 'preact/hooks';
import { downloadBackup, parseBackup } from '../../store/actions';
import { deviceId, replaceAll } from '../../store/live';
import { MAX_IMPORT_BYTES } from '../../store/schema';
import {
  applyPrivateProfileToState,
  downloadTextFile,
  isEncryptedPrivateProfileText,
  sanitizeStateForPublic,
  serializePrivateProfile,
} from '../../store/privacy';
import { mergeStates } from '../../sync/merge';
import {
  listPrePullSnapshots,
  subscribeSnapshots,
  type PrePullSnapshot,
} from '../../sync/snapshots';
import { SyncPanel } from '../SyncPanel';
import {
  checkCoachStatus,
  formatAiModelLabel,
  formatAiProviderLabel,
  getAiApiBase,
  setAiApiBase,
} from './aiClient';
import { CardTitle } from './CardTitle';
import { setPlainFolder, usePlainFolders, type CoversApi } from './covers';
import { FOLDERS, folderCoverId, folderPosterSlot } from './FolderNav';
import { IconLock, IconSnowflake } from './icons';
import type { CoverSlot, Ymd } from './model';
import { toDayKey, type MoneyLive } from './money';
import { hideBrokenImage } from './photos';
import { SECTIONS } from './sections';
import { THEMES, type ThemeId } from './theme';
import { ProgressRing } from './widgets';

interface SlotDef {
  readonly slot: CoverSlot;
  readonly label: string;
}

const SLOTS: readonly SlotDef[] = [
  { slot: 'banner', label: 'Верхний баннер' },
  ...SECTIONS.map<SlotDef>((s) => ({ slot: s.id, label: `${s.mark} · ${s.title}` })),
  { slot: 'settings', label: '設 · Настройки' },
];

export interface SettingsScreenProps {
  readonly covers: CoversApi;
  readonly money: MoneyLive;
  readonly today: Ymd;
  readonly theme: ThemeId;
  readonly onChangeTheme: (theme: ThemeId) => void;
  readonly snowEnabled: boolean;
  readonly onToggleSnow: () => void;
  readonly onBack: () => void;
  readonly onNotify?: (msg: string) => void;
}

interface Notice {
  readonly ok: boolean;
  readonly text: string;
}

export function SettingsScreen({
  covers,
  money,
  today,
  theme,
  onChangeTheme,
  snowEnabled,
  onToggleSnow,
  onBack,
  onNotify,
}: SettingsScreenProps) {
  const [error, setError] = useState<string | null>(null);
  const [coverTab, setCoverTab] = useState<'banners' | 'posters'>('banners');
  const plainFolders = usePlainFolders();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(null);
  const [snapshots, setSnapshots] = useState<PrePullSnapshot[]>([]);
  const [confirmRollbackId, setConfirmRollbackId] = useState<string | null>(null);
  const [privatePassphrase, setPrivatePassphrase] = useState('');
  const [pendingEncryptedText, setPendingEncryptedText] = useState<{
    readonly name: string;
    readonly text: string;
  } | null>(null);
  const [confirmSanitize, setConfirmSanitize] = useState(false);
  const [aiBaseInput, setAiBaseInput] = useState(() => getAiApiBase());
  const [aiStatusMsg, setAiStatusMsg] = useState<string | null>(null);
  const [aiChecking, setAiChecking] = useState(false);
  const state = money.state;

  const saveAndTestAiBase = async (): Promise<void> => {
    const saved = setAiApiBase(aiBaseInput);
    if (!saved.ok) {
      setAiStatusMsg(saved.error ?? 'Некорректный URL');
      return;
    }
    setAiBaseInput(saved.normalized);
    setAiChecking(true);
    setAiStatusMsg('Проверяю связь с сервером…');
    const st = await checkCoachStatus(true);
    setAiChecking(false);
    if (st.available) {
      const chain = st.providers.map(formatAiProviderLabel).join(' → ');
      const shortModel = formatAiModelLabel(st.model);
      const modelPart = shortModel ? `активная модель: ${shortModel}` : '';
      const chainPart = chain ? `каскад: ${chain}` : '';
      const detail = [modelPart, chainPart].filter(Boolean).join(' · ');
      setAiStatusMsg(
        detail
          ? `Сервер AI-коуча подключён (${detail}).`
          : 'Сервер AI-коуча подключён и готов к работе.',
      );
      onNotify?.(shortModel ? `AI подключён · ${shortModel}` : 'Сервер AI-коуча подключён');
    } else if (!st.offline) {
      setAiStatusMsg(
        'Сервер отвечает, но на нём не подключён ни один AI-провайдер (добавьте секрет GROQ_API_KEY с console.groq.com и/или привязку AI). Работает офлайн-тренер.',
      );
    } else {
      setAiStatusMsg(
        saved.normalized === ''
          ? 'Работает автономный офлайн-режим (встроенный разбор без сервера).'
          : 'Не удалось достучаться до указанного URL (проверьте HTTPS и ALLOWED_ORIGINS на сервере).',
      );
    }
  };

  useEffect(() => {
    const refresh = (): void => {
      void listPrePullSnapshots().then(setSnapshots);
    };
    refresh();
    return subscribeSnapshots(refresh);
  }, []);

  const fmtSnapTime = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const applySnapshotRollback = async (snap: PrePullSnapshot): Promise<void> => {
    try {
      await replaceAll(snap.state);
      await money.reload();
      setConfirmRollbackId(null);
      const msg = `Выполнен откат к снимку от ${fmtSnapTime(snap.createdAt)}`;
      setNotice({ ok: true, text: msg });
      onNotify?.(msg);
    } catch (e: unknown) {
      setNotice({ ok: false, text: `Ошибка отката: ${String(e)}` });
    }
  };

  const exportPrivateSeed = async (): Promise<void> => {
    const key = toDayKey(today);
    if (state === null || key === null) return;
    try {
      const hasPass = privatePassphrase !== '';
      const json = await serializePrivateProfile(state, privatePassphrase);
      const suffix = hasPass ? 'encrypted' : 'private';
      downloadTextFile(`jp-los-${suffix}-${key}.json`, json);
      setNotice({
        ok: true,
        text: hasPass
          ? `Зашифрованный приватный профиль скачан (AES-256-GCM)`
          : `Приватный профиль личных данных скачан`,
      });
    } catch (e: unknown) {
      setNotice({ ok: false, text: `Не удалось экспортировать профиль: ${String(e)}` });
    }
  };

  const importPrivateSeedText = async (name: string, rawText: string): Promise<void> => {
    if (state === null) return;
    try {
      if (isEncryptedPrivateProfileText(rawText) && privatePassphrase === '') {
        setPendingEncryptedText({ name, text: rawText });
        setNotice({
          ok: false,
          text: `Файл ${name} зашифрован — введите парольную фразу и нажмите «Расшифровать и загрузить»`,
        });
        return;
      }
      const next = await applyPrivateProfileToState(
        state,
        rawText,
        privatePassphrase,
        deviceId(),
      );
      await replaceAll(next);
      await money.reload();
      setPendingEncryptedText(null);
      const msg = `Приватный профиль из ${name} успешно применён`;
      setNotice({ ok: true, text: msg });
      onNotify?.(msg);
    } catch (e: unknown) {
      setNotice({
        ok: false,
        text: e instanceof Error ? e.message : `Ошибка импорта профиля: ${String(e)}`,
      });
    }
  };

  const runPublicSanitize = async (): Promise<void> => {
    if (state === null) return;
    const sanitized = sanitizeStateForPublic(state, deviceId());
    await replaceAll(sanitized);
    await money.reload();
    setConfirmSanitize(false);
    const msg = 'Личные данные очищены (публичный / демо-режим). Колоды .NET и Японского сохранены.';
    setNotice({ ok: true, text: msg });
    onNotify?.(msg);
  };

  const pick = async (slot: CoverSlot, file: File): Promise<void> => {
    setError(null);
    const problem = await covers.upload(slot, file);
    if (problem !== null) setError(problem);
  };

  const download = (): void => {
    const key = toDayKey(today);
    if (state === null || key === null) return;
    downloadBackup(state, key);
    setNotice({ ok: true, text: `Полная JSON-копия скачана (jp-los-${key}.json)` });
  };

  const applyRestore = async (file: File, mode: 'merge' | 'replace'): Promise<void> => {
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        throw new Error(`Файл слишком большой (лимит ${Math.floor(MAX_IMPORT_BYTES / (1024 * 1024))} МБ)`);
      }
      const parsed = parseBackup(await file.text());
      const next = mode === 'merge' && state !== null ? mergeStates(state, parsed) : parsed;
      await replaceAll(next);
      setPendingReplaceFile(null);
      setNotice({
        ok: true,
        text:
          mode === 'merge'
            ? 'Копия аккуратно слита с текущими данными'
            : 'Состояние полностью восстановлено из файла',
      });
    } catch (e: unknown) {
      setPendingReplaceFile(null);
      setNotice({ ok: false, text: `Файл не загружен: ${String(e)}` });
    }
  };

  const docsCount = state ? Object.values(state.docs).filter((d) => !d.del).length : 0;
  const movCount = state ? Object.values(state.movements).filter((m) => !m.del).length : 0;

  return (
    <div class="ds-wrap d-screen">
      <header class="d-sec-hero">
        <img
          key={covers.urlFor('settings')}
          class="d-sec-hero__img"
          src={covers.urlFor('settings')}
          alt=""
          onError={hideBrokenImage}
        />
        <div class="d-sec-hero__content">
          <div class="d-sec-hero__left">
            <div>
              <button
                type="button"
                class="d-btn d-btn--sm d-only-mobile d-mb-8"
                onClick={onBack}
              >
                ‹ Главная
              </button>
            </div>
            <h1 class="d-sec-hero__title">
              <span class="d-sec-hero__seal" lang="ja">
                設
              </span>
              <span>Настройки и синхронизация</span>
            </h1>
            <p class="d-sec-hero__sub">
              Локальные фото-обложки, полный Gist-синк и резервные копии JSON
            </p>
          </div>
          {state ? (
            <div class="d-sec-hero__right">
              <div class="d-sec-hero__metric">
                <span class="d-sec-hero__metric-val is-acc">{docsCount + movCount}</span>
                <span class="d-sec-hero__metric-lbl">
                  {docsCount} док. · {movCount} операций
                </span>
              </div>
              <ProgressRing value={SLOTS.filter(({ slot }) => covers.isCustom(slot)).length} max={SLOTS.length} size={50} label="Свои обложки" />
            </div>
          ) : null}
        </div>
      </header>

      <div class="d-screen__grid">
        <div class="d-stack">
          <section class="d-card">
            <CardTitle mark="雪" text="Атмосфера и оформление" aside="локально" />

            <div class="d-atmo-section">
              <div class="d-atmo-label">Цветовая атмосфера ночной Японии</div>
              <div class="d-theme-grid" role="radiogroup" aria-label="Выбор ночной темы">
                {THEMES.map((t) => {
                  const active = theme === t.id;
                  return (
                    <button
                      type="button"
                      key={t.id}
                      role="radio"
                      aria-checked={active}
                      class={active ? 'd-theme-card is-on' : 'd-theme-card'}
                      onClick={() => {
                        onChangeTheme(t.id);
                        onNotify?.(`Тема: ${t.title}`);
                      }}
                    >
                      <div class="d-theme-card__top">
                        <span class="d-theme-card__seal" lang="ja">
                          {t.mark}
                        </span>
                        <span class="d-theme-card__dots" aria-hidden="true">
                          {t.swatches.map((hex, i) => (
                            <i key={i} style={{ backgroundColor: hex }} />
                          ))}
                        </span>
                      </div>
                      <strong class="d-theme-card__title">{t.title}</strong>
                      <span class="d-theme-card__sub">{t.sub}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div class="d-atmo-snow-row">
              <div class="d-atmo-snow-copy">
                <div class="d-atmo-snow-title">Тихий падающий снег на фоне</div>
                <p class="d-atmo-snow-desc">
                  Учитывает prefers-reduced-motion и автоматически ставится на паузу в неактивной вкладке
                </p>
              </div>
              <button
                type="button"
                class={snowEnabled ? 'd-btn d-btn--primary' : 'd-btn'}
                aria-pressed={snowEnabled}
                onClick={onToggleSnow}
              >
                <IconSnowflake size={14} />
                <span>{snowEnabled ? 'Включён' : 'Выключен'}</span>
              </button>
            </div>
          </section>

          <section class="d-card">
            <CardTitle mark="絵" text="Обложки" aside="локально" />
          <p class="d-empty">
            Загрузите свои фото в высоком разрешении. Они хранятся только в этом браузере (IndexedDB) и не раздувают Gist.
          </p>
          {error !== null ? (
            <p class="d-error" role="alert">
              {error}
            </p>
          ) : null}
          <div class="d-seg d-covers__tabs" role="group" aria-label="Тип обложек">
            <button type="button" class={coverTab === 'banners' ? 'is-on' : ''} aria-pressed={coverTab === 'banners'} onClick={() => setCoverTab('banners')}>Баннеры разделов</button>
            <button type="button" class={coverTab === 'posters' ? 'is-on' : ''} aria-pressed={coverTab === 'posters'} onClick={() => setCoverTab('posters')}>Постеры картотеки</button>
          </div>
          {coverTab === 'posters' ? <p class="d-muted-sm d-mb-8">Вертикальный постер 4:5 можно загрузить отдельно. Без него используется обложка раздела. Режим картона скрывает фото, но не удаляет его.</p> : null}
          <ul class="d-covers">
            {(coverTab === 'banners' ? SLOTS.map(({slot, label}) => ({slot, label, folderId: null})) : FOLDERS.map((folder) => ({slot: folderPosterSlot(folder.path), label: folder.title, folderId: folderCoverId(folder.path)}))).map(({ slot, label, folderId }) => (
              <li key={slot} class="d-cover">
                <span class={folderId === null ? 'd-cover__thumb' : 'd-cover__thumb d-cover__thumb--poster'}>
                  {folderId !== null && plainFolders.includes(folderId) ? (
                    <span class="d-cover__plain">КАРТОН</span>
                  ) : (
                    <a
                      class="d-cover__zoom"
                      href={covers.urlFor(slot)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Открыть обложку «${label}» в полном размере`}
                      title="Открыть в полном размере"
                    >
                      <img key={covers.urlFor(slot)} src={covers.urlFor(slot)} alt="" onError={hideBrokenImage} />
                    </a>
                  )}
                </span>
                <span class="d-cover__name">{label}{folderId !== null && !covers.isCustom(slot) ? <small class="d-cover__hint">обложка раздела</small> : null}</span>
                <span class="d-cover__actions">
                  {folderId !== null ? <label class="d-cover__plain-toggle"><input type="checkbox" checked={plainFolders.includes(folderId)} onChange={(e) => { if (!setPlainFolder(folderId, e.currentTarget.checked)) { e.currentTarget.checked = plainFolders.includes(folderId); setError('Не удалось сохранить режим картона в этом браузере.'); } else setError(null); }} /> Чистый картон</label> : null}
                  <label class="d-btn d-btn--sm">
                    Загрузить
                    <input type="file" accept="image/*" hidden onChange={(e) => { const input = e.currentTarget; const file = input.files?.[0]; input.value = ''; if (file !== undefined) void pick(slot, file); }} />
                  </label>
                  {covers.isCustom(slot) ? <button type="button" class="d-btn d-btn--sm" onClick={() => void covers.reset(slot)}>Сбросить</button> : null}
                </span>
              </li>
            ))}
          </ul>
          </section>
        </div>

        <div class="d-stack">
          <section class="d-card">
            <CardTitle
              mark="同"
              text="Полный Gist-синк"
              aside={state ? `${docsCount} док. · ${movCount} опер.` : ''}
            />
            <p class="d-empty">
              В приватный Gist (`jp-los-state.json`) синхронизируются 100% данных Life OS: финансы, задачи, ритм дня, блокнот, карантин 72ч, колоды и SRS, код-ревью, штаб карьеры, CRM, паспорт легенды, японский, проекты, учёба, заметки и списки. Локально остаются только фото обложек и GitHub PAT.
            </p>
            {state === null ? (
              <p class="d-empty">База открывается…</p>
            ) : (
              <SyncPanel state={state} onApplied={() => void money.reload()} onNotify={onNotify} />
            )}
          </section>

          <section class="d-card">
            <CardTitle mark="備" text="Резервная копия JSON" />
            <p class="d-empty">
              Экспорт и импорт полного снимка всех разделов. При слиянии сохраняются более свежие правки по ревизиям (`v` / `u`).
            </p>
            <div class="d-BackupBtns">
              <button type="button" class="d-btn d-btn--plus" onClick={download}>
                Скачать полный бэкап (.json)
              </button>
              <label class="d-btn">
                Слить из копии
                <input
                  type="file"
                  accept="application/json"
                  hidden
                  onChange={(e) => {
                    const input = e.currentTarget;
                    const file = input.files?.[0];
                    input.value = '';
                    if (file !== undefined) void applyRestore(file, 'merge');
                  }}
                />
              </label>
              <label class="d-btn">
                Заменить всё из файла
                <input
                  type="file"
                  accept="application/json"
                  hidden
                  onChange={(e) => {
                    const input = e.currentTarget;
                    const file = input.files?.[0];
                    input.value = '';
                    if (file !== undefined) setPendingReplaceFile(file);
                  }}
                />
              </label>
            </div>

            {pendingReplaceFile !== null ? (
              <div class="d-sync-meta d-mt-12" role="alert">
                <span class="d-muted-sm">
                  Перезаписать все разделы из файла <strong>{pendingReplaceFile.name}</strong>?
                </span>
                <div class="d-row-end">
                  <button
                    type="button"
                    class="d-btn d-btn--sm"
                    onClick={() => setPendingReplaceFile(null)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    class="d-btn d-btn--sm d-btn--primary"
                    onClick={() => void applyRestore(pendingReplaceFile, 'replace')}
                  >
                    Подтвердить замену
                  </button>
                </div>
              </div>
            ) : null}

            {notice !== null ? (
              <p class={notice.ok ? 'd-empty is-pos d-mt-8' : 'd-error d-mt-8'} role="status">
                {notice.text}
              </p>
            ) : null}

            <div class="d-divider d-mt-14 d-mb-12" />

            <div class="d-row-between d-mb-6">
              <strong class="d-body-sm">Снимки перед Pull из Gist (до 5 точек отката)</strong>
              <span class="d-muted-sm d-num">{snapshots.length} / 5</span>
            </div>
            <p class="d-muted-sm d-mb-8">
              Перед каждым применением данных из облака в IndexedDB автоматически сохраняется локальная копия для мгновенного отката.
            </p>
            {snapshots.length === 0 ? (
              <p class="d-empty">Точек отката пока нет — они появятся автоматически при первом Pull из Gist.</p>
            ) : (
              <ul class="d-list">
                {snapshots.map((snap) => (
                  <li key={snap.id} class="d-list__row">
                    <span class="d-task__text">
                      <span class="d-task__label d-num">{fmtSnapTime(snap.createdAt)}</span>
                      <span class="d-task__due">
                        {snap.docsCount} док. · {snap.movementsCount} опер.
                        {snap.gistVersion ? ` · rev ${snap.gistVersion.slice(0, 7)}` : ''}
                      </span>
                    </span>
                    {confirmRollbackId === snap.id ? (
                      <span class="d-row-gap-6">
                        <button
                          type="button"
                          class="d-btn d-btn--sm"
                          onClick={() => setConfirmRollbackId(null)}
                        >
                          Отмена
                        </button>
                        <button
                          type="button"
                          class="d-btn d-btn--sm d-btn--primary"
                          onClick={() => void applySnapshotRollback(snap)}
                        >
                          Подтвердить
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        class="d-btn d-btn--sm"
                        onClick={() => setConfirmRollbackId(snap.id)}
                      >
                        Откатить
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div class="d-divider d-mt-14 d-mb-12" />

            <div class="d-row-between d-mb-6">
              <strong class="d-body-sm d-row-gap-6">
                <IconLock size={14} />
                <span>Приватный профиль и публичная очистка</span>
              </strong>
            </div>
            <p class="d-muted-sm d-mb-8">
              Чувствительные разделы («Паспорт легенды», график долгов Т-Банка, счета, CRM, заметки и блокнот) можно выгрузить в отдельный зашифрованный `AES-256-GCM` файл или вручную очистить локальную базу перед демонстрацией экрана (исходные данные в коде репозитория при этом не затрагиваются).
            </p>
            <div class="d-form d-form--col">
              <input
                class="d-input d-input--compact"
                type="password"
                autoComplete="new-password"
                placeholder="Парольная фраза для шифрования AES-GCM (необязательно)"
                value={privatePassphrase}
                onInput={(e) => setPrivatePassphrase(e.currentTarget.value)}
              />
              <div class="d-BackupBtns">
                <button
                  type="button"
                  class="d-btn d-btn--sm d-btn--plus"
                  onClick={() => void exportPrivateSeed()}
                >
                  Скачать приватный профиль
                </button>
                <label class="d-btn d-btn--sm">
                  Загрузить приватный профиль
                  <input
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const file = input.files?.[0];
                      input.value = '';
                      if (file !== undefined) {
                        if (file.size > MAX_IMPORT_BYTES) {
                          setNotice({
                            ok: false,
                            text: `Файл слишком большой (лимит ${Math.floor(MAX_IMPORT_BYTES / (1024 * 1024))} МБ)`,
                          });
                          return;
                        }
                        void file.text().then((txt) => importPrivateSeedText(file.name, txt));
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  class="d-btn d-btn--sm"
                  onClick={() => setConfirmSanitize(true)}
                >
                  Очистить личные данные
                </button>
              </div>

              {pendingEncryptedText !== null ? (
                <div class="d-sync-meta d-mt-8">
                  <span class="d-muted-sm">
                    Ожидает расшифровки: <strong>{pendingEncryptedText.name}</strong>
                  </span>
                  <div class="d-row-end">
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setPendingEncryptedText(null)}
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      class="d-btn d-btn--sm d-btn--primary"
                      disabled={privatePassphrase === ''}
                      onClick={() =>
                        void importPrivateSeedText(
                          pendingEncryptedText.name,
                          pendingEncryptedText.text,
                        )
                      }
                    >
                      Расшифровать и загрузить
                    </button>
                  </div>
                </div>
              ) : null}

              {confirmSanitize ? (
                <div class="d-sync-meta d-mt-8" role="alert">
                  <span class="d-muted-sm">
                    Скрыть Паспорт легенды, обнулить счета, долги Т-Банка, CRM, личные заметки и блокнот? (Перед этим рекомендуется скачать приватный профиль; колоды `.NET` и `日本語` останутся нетронутыми.)
                  </span>
                  <div class="d-row-end">
                    <button
                      type="button"
                      class="d-btn d-btn--sm"
                      onClick={() => setConfirmSanitize(false)}
                    >
                      Отмена
                    </button>
                    <button
                      type="button"
                      class="d-btn d-btn--sm d-btn--primary"
                      onClick={() => void runPublicSanitize()}
                    >
                      Подтвердить очистку
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section class="d-card" aria-label="Сервер AI-коуча для GitHub Pages">
            <CardTitle mark="智" text="Сервер AI-коуча (опционально для GitHub Pages)" />
            <p class="d-muted-sm d-mb-10">
              Без сервера все тренажёры и разборы работают <strong>полностью офлайн</strong>. Для умных и
              быстрых бесплатных ответов разверните Cloudflare Worker (<code class="d-kbd-inline">cloudflare-worker/worker.js</code>)
              и добавьте секрет <code class="d-kbd-inline">GROQ_API_KEY</code> (бесплатно без карты на{' '}
              <code class="d-kbd-inline">console.groq.com</code> — включит{' '}
              <code class="d-kbd-inline">gpt-oss-120b</code> на 1-м месте каскада), плюс привязку{' '}
              <code class="d-kbd-inline">AI</code> для резервного Cloudflare Workers AI (или{' '}
              <code class="d-kbd-inline">GEMINI_API_KEY</code> /{' '}
              <code class="d-kbd-inline">OPENROUTER_API_KEY</code>). Ключи хранятся только в секретах
              воркера и никогда не вводятся в браузере.
            </p>
            <div class="d-form">
              <input
                type="url"
                class="d-input d-input--compact"
                placeholder="https://your-worker.workers.dev (пусто = локально / офлайн)"
                value={aiBaseInput}
                onInput={(e) => setAiBaseInput(e.currentTarget.value)}
              />
              <button
                type="button"
                class="d-btn d-btn--sm d-btn--acc"
                disabled={aiChecking}
                onClick={() => void saveAndTestAiBase()}
              >
                {aiChecking ? 'Проверка…' : 'Сохранить и проверить'}
              </button>
            </div>
            {aiStatusMsg ? <p class="d-muted-sm d-mt-8">{aiStatusMsg}</p> : null}
          </section>
        </div>
      </div>
    </div>
  );
}
