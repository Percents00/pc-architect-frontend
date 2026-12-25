# PC ARCHITECT — Frontend

Интерфейс конфигуратора ПК с каталогом, проверкой совместимости, расчётом стоимости, регистрацией, входом, личным кабинетом и панелью администратора.

## Репозитории проекта

- [Бэкенд](https://github.com/Percents00/pc-architect-backend)
- [Документация](https://github.com/Percents00/pc-architect-docs)

## Запуск

Разместите `pc-architect-frontend` и `pc-architect-backend` в соседних папках. Настройте `.env` и запустите Docker Compose из папки бэкенда по [инструкции](https://github.com/Percents00/pc-architect-docs/blob/main/database.md#первая-установка). Откройте [http://127.0.0.1:8080/](http://127.0.0.1:8080/).

Nginx обслуживает интерфейс и API с одного адреса. Установка npm-пакетов для запуска через Docker не требуется. При открытии `src/index.html` как локального файла каталог и авторизация недоступны.

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/index.html`, `src/styles/` | Страница и оформление |
| `src/js/main.js`, `src/js/ui/router.js` | Запуск приложения и переходы между страницами |
| `src/js/ui/views/` | Конфигуратор, каталог, регистрация, вход, личный кабинет и админ-панель |
| `src/js/ui/components/` | Карточки комплектующих, готовые сборки, результаты проверки, формы и баннеры |
| `src/js/api/` | Запросы к FastAPI, авторизация и обновление сеанса |
| `src/js/state/` | Состав сборки, каталог, состояние сеанса и проверка совместимости в браузере |
| `src/assets/` | Изображения категорий и шрифт Onest с [лицензией OFL](src/assets/OFL.txt) |
| `nginx/default.conf.template` | Раздача файлов сайта и передача запросов `/api/` бэкенду |

Каталог комплектующих хранится в PostgreSQL. Его начальные данные находятся в папке [sql](https://github.com/Percents00/pc-architect-backend/tree/main/sql) бэкенда. Форматы запросов и ответов приведены в [контракте API](docs/API_CONTRACT.md).

## Разработка

Для запуска без Docker нужны Node.js 20 или новее и работающий [бэкенд](https://github.com/Percents00/pc-architect-backend/blob/main/README.md#подготовка). Выполните `npm run dev` в папке `pc-architect-frontend`. Откройте [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Запросы к API передаются на `http://127.0.0.1:8000`. Другой адрес задаётся в `BACKEND_URL`.

`npm run dev:mock` запускает интерфейс с тестовым каталогом и данными в памяти. Для работы в админ-панели подключите FastAPI.

`npm test` запускает тесты модулей. Для браузерных проверок выполните `npm install`, `npx playwright install chromium` и `npm run test:e2e`. Сценарии ручной проверки приведены в [AUDIT.md](docs/AUDIT.md).
