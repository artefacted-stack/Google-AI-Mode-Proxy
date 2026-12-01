# Google AI Mode Proxy

Локальный OpenAI-совместимый прокси-сервер (`http://127.0.0`) для **Google AI Mode (`udm=50`)** на базе `minis-browser-use`.

## Структура
- `src/server.js` — HTTP-сервер, маршрутизация эндпоинтов `/v1/models` и `/v1/chat/completions`, SSE-стриминг.
- `src/browser.js` — последовательная очередь `minis-browser-use` и работа со страницей `udm=50`.
- `src/prompt.js` — сборка экономного промпта (`<= 4150` символов), `head + tail` обрезка и нормализация аргументов.
- `src/parser.js` — парсер JSON `tool_calls` с дедупликацией и защитой от повторных вызовов.

## Запуск
```bash
nohup npm start > proxy.log 2>&1 &
```

## Настройка в OpenMinis
- **Base URL:** `http://127.0.0.1:3265/v1`
- **Model ID:** `google-ai-mode`
- **API Key:** любое непустое значение (например, `sk-local`)