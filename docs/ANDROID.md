# Vector для Android

Android использует тот же React-клиент, Express API и PostgreSQL, что Web и Desktop. Интерфейс встроен в APK. Android-проект находится в `desktop/src-tauri/gen/android`, а платформенные настройки Tauri определены в `desktop/src-tauri/tauri.android.conf.json`.

## Окружение

Нужны Node.js 24 LTS, Rust, Android Studio с JDK и SDK Platform 36, Platform-Tools и NDK. Сборка проверяется с NDK 28.2.13676358. Установите нужные компоненты в SDK Manager и добавьте Rust-цели для универсального APK.

```powershell
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
npm ci --prefix client
npm ci --prefix desktop
```

В PowerShell укажите пути SDK и JDK, если они ещё не заданы. Пример для стандартной установки Android Studio на Windows.

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$env:NDK_HOME = Join-Path $env:ANDROID_HOME 'ndk\28.2.13676358'
```

## Тестовый APK для телефона

Оставьте сервер Vector запущенным. Укажите адрес API, доступный с телефона, и соберите универсальный APK.

```powershell
$vectorPcIp = Read-Host 'IPv4-адрес ПК в домашней сети'
$env:VITE_API_URL = "http://${vectorPcIp}:5000"
npm run android:build:debug --prefix desktop
```

Приложение с профилем отладки разрешает HTTP только для указанных локальных хостов API и расширений. При отсутствии `VITE_EXT_URL` файлы расширений берутся с origin API. Для эмулятора можно использовать `http://10.0.2.2:5000` и цель `x86_64`. Для установки на физический телефон подключите его по USB, включите отладку и подтвердите этот компьютер на телефоне.

```powershell
$vectorAdb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
& $vectorAdb devices
& $vectorAdb -d install -r 'desktop/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk'
```

После установки запустите Vector по иконке и войдите в свой аккаунт. Для локального профиля телефон и ПК должны быть в одной сети, а Express и PostgreSQL должны оставаться запущенными. [Проверка на физическом Android-устройстве](https://developer.android.com/studio/run/device)

Универсальный APK включает `armeabi-v7a`, `arm64-v8a`, `x86` и `x86_64`. Если нужен компактный APK для одного телефона, проверьте его архитектуру командой `adb -d shell getprop ro.product.cpu.abilist` и задайте цель сборки. Значения `armv7`, `aarch64`, `i686` и `x86_64` соответствуют четырём ABI в указанном порядке. Телефоны с 32-битной системой могут требовать `armv7` даже при наличии 64-битного процессора. [Архитектуры Android](https://developer.android.com/ndk/guides/abis)

## Сборка с HTTPS

Задайте `VITE_API_URL` и `VITE_EXT_URL` как отдельные HTTPS origin развёрнутых сервисов Vector. Запустите `npm run android:build --prefix desktop`. Для распространения настройте подпись Android на стороне сборки. Закрытый ключ и пароли хранятся вне репозитория. [Сборка и подпись Android в Tauri](https://v2.tauri.app/distribute/google-play/)

## Платформенные функции

- Общие компоненты Vector отображаются в Android WebView с учётом системных панелей и клавиатуры. Системное действие «Назад» использует историю WebView.
- Ключ для шифрования SQLite защищён Android Keystore. При этом применяются существующие миграции, политика офлайн-просмотра, срок сессии и очистка при выходе.
- Скачивание сохраняет файл в выбранное через системный диалог место. Внешние HTTP(S)-ссылки открываются через системное приложение.
- Режим офлайн предназначен для просмотра ранее полученных данных. Синхронизация изменений проходит через существующий API при наличии связи.

## Проверки

Android Build Tools подтвердили подпись универсального тестового APK и минимальный уровень API 24. Внутри проверены нативные библиотеки для всех четырёх ABI. На эмуляторе подтверждены запуск встроенного интерфейса и обращение к реальному Express API. Сценарий с тестовой учётной записью проверил вход, список проектов, шифрование SQLite и восстановление проектов без сети после полного перезапуска. Системный диалог сохранения проверен с записью и чтением тестового файла. Установку на физический телефон следует провести отдельно.
