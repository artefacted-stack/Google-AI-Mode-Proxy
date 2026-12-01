# Google AI Mode Proxy

OpenAI-compatible HTTP endpoint backed by Google AI Mode (`udm=50`) through `minis-browser-use`.

## Run

```
npm start
```

Node 18+ and `minis-browser-use` in `PATH`.

## Environment

| Variable | Default |
| --- | --- |
| `HOST` | `127.0.0.1` |
| `PORT` | `3265` |
| `PROXY_KEY` | empty, auth off |
| `BODY_LIMIT` | `1048576` |
| `PROMPT_BUDGET` | `4150` |
| `ANSWER_BUDGET_MS` | `60000` |
| `COOLDOWN_MS` | `600000` |
| `MINIS_CLI` | `minis-browser-use` |
| `TAB_USER_AGENT` | `desktop_safari` |

Client: base URL `http://127.0.0.1:3265/v1`, model `google-ai-mode`, any non-empty API key when `PROXY_KEY` is set.

## Endpoints

`GET /health` `GET /v1/models` `POST /v1/chat/completions`

## Layout

```
src/index.js
src/config.js     src/constants.js   src/errors.js   src/state.js
src/http/         body.js  reply.js  server.js
src/api/          chat.js  catalog.js
src/google/       cli.js   tab.js    ask.js  extract.js
src/openai/       prompt.js tools.js args.js text.js response.js
systemd/          google-ai-mode-proxy.service
```
