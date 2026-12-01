# Google AI Mode Proxy

Локальный OpenAI-совместимый прокси-сервер для **Google AI Mode (`udm=50`)** на базе `minis-browser-use`.

По умолчанию слушает только loopback (`127.0.0.1`), опционально требует API-ключ.

## Структура

- `src/server.js` — HTTP-сервер: роутинг по `method + path`, авторизация, лимит тела, SSE-стриминг с keep-alive, OpenAI-формат ошибок.
- `src/config.js` — конфиг из env с валидацией и дефолтами.
- `src/http.js` — `json` / `fail` / `preflight` / `readBody` (с ограничением размера).
- `src/browser.js` — очередь `minis-browser-use`, поиск вкладки по URL вместо хардкода `tab_id`, ожидание ответа, инкрементальный текст для стрима.
- `src/prompt.js` — сборка экономного промпта (`PROMPT_BUDGET`), `head + tail` обрезка, нормализация аргументов.
- `src/parser.js` — парсер JSON `tool_calls` с дедупликацией и защитой от повторных вызовов.

## Требования

- Node.js >= 18
- `minis-browser-use` в `PATH` (иначе сервер отвечает `503 cli_missing`, а не врёт про капчу)

## Запуск

```bash
nohup npm start > proxy.log 2>&1 &
```

Или напрямую:

```bash
PROXY_KEY=sk-local node src/server.js
```

## Настройка в OpenMinis

- **Base URL:** `http://127.0.0.1:3265/v1`
- **Model ID:** `google-ai-mode`
- **API Key:** значение `PROXY_KEY` (любое непустое, если ключ задан; если `PROXY_KEY` пуст — авторизация выключена)

## Эндпоинты

| Метод | Путь | Назначение |
|---|---|---|
| `GET` | `/health` | статус, uptime, остаток cooldown (без авторизации) |
| `GET` | `/v1/models` | список моделей |
| `POST` | `/v1/chat/completions` | чат, поддерживает `stream: true` и `tools` |

## Переменные окружения

| Переменная | Дефолт | Смысл |
|---|---|---|
| `HOST` | `127.0.0.1` | адрес прослушивания (`0.0.0.0` — только осознанно) |
| `PORT` | `3265` | порт |
| `PROXY_KEY` | *(пусто)* | если задан — требуется `Authorization: Bearer <ключ>` |
| `MAX_BODY_BYTES` | `1048576` | лимит тела запроса |
| `PROMPT_BUDGET` | `4150` | бюджет символов промпта для AI Mode |
| `MAX_TOOLS` | `20` | сколько схем инструментов прокидывать |
| `COOLDOWN_MS` | `600000` | пауза после капчи/лимита |
| `POLL_INTERVAL_MS` | `400` | шаг опроса страницы |
| `POLL_ATTEMPTS` | `160` | сколько опросов ждать (400 мс × 160 ≈ 64 с) |
| `CLI_TIMEOUT_MS` | `15000` | таймаут одного вызова `minis-browser-use` |
| `TAB_SETTLE_MS` | `2500` | пауза после навигации вкладки |
| `TAB_USER_AGENT` | `desktop_safari` | UA-профиль для вкладки |
| `MINIS_CLI` | `minis-browser-use` | путь/имя CLI |
| `LOG_REPLY` | `0` | писать начало ответа в лог (по умолчанию выключено) |

## Поведение стрима

- Заголовки уходят сразу, поэтому клиент не видит «тишину» 60 секунд.
- Пока браузер думает, раз в `KEEPALIVE_MS` отправляется SSE-комментарий `: keep-alive`.
- Для запросов без `tools` текст отдаётся инкрементально по мере появления в DOM.
- Для запросов с `tools` ответ буферизуется: `tool_calls` нужно распарсить целиком.
- Ошибка посреди стрима приходит как `data: {"error":{...}}` + `data: [DONE]`.

## Коды ошибок

| HTTP | `code` | Причина |
|---|---|---|
| 401 | `invalid_api_key` | ключ не совпал |
| 413 | `payload_too_large` | тело больше `MAX_BODY_BYTES` |
| 429 | `cooldown` | прокси в паузе после блокировки (есть `Retry-After`) |
| 429 | `google_captcha` | капча / `unusual traffic` |
| 429 | `ai_mode_limit` | дневной лимит AI Mode |
| 502 | `cli_failed` | `minis-browser-use` вернул ошибку |
| 503 | `cli_missing` | CLI не найден в `PATH` |
| 503 | `form_not_ready` | поле ввода не найдено (капча / страница не загрузилась) |
| 504 | `upstream_timeout` | AI Mode не ответил за отведённое время |

## Автозапуск (systemd)

```bash
sudo cp systemd/google-ai-mode-proxy.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now google-ai-mode-proxy
```

## Ограничения

Это скрейпинг выдачи Google, а не официальный API: разметка может измениться в любой момент, ответы идут через реальный браузер (медленно), а массовые запросы приводят к капче и бану IP. Не выставляйте сервис в интернет.
