# Контракт HTTP API

Nginx обслуживает интерфейс и API с одного адреса. Тела запросов — JSON, UUID — строки. Схема OpenAPI доступна по [GET /api/openapi.json](http://127.0.0.1:8080/api/openapi.json).

## CSRF

`GET /api/auth/csrf/` возвращает `204` и устанавливает cookie `csrftoken` с `SameSite=Strict` и `Path=/`. Для `POST`, `PATCH` и `DELETE` клиент передаёт значение cookie в заголовке `X-CSRFToken`. При `403 CSRF_FAILED` интерфейс запрашивает CSRF-cookie и повторяет запрос один раз.

## Авторизация и токены

| Запрос | Тело | Успешный ответ |
| --- | --- | --- |
| `POST /api/auth/register/` | `{username, email, password, password_confirm}` | `201` и `{user}` |
| `POST /api/auth/login/` | `{email, password}` | `200`, данные сеанса и cookie `pc_refresh` |
| `POST /api/auth/refresh/` | `{}` | `200`, обновлённые данные сеанса и замена `pc_refresh` |
| `POST /api/auth/logout/` | `{}` | `204`, отзыв сеанса и очистка `pc_refresh` |
| `GET /api/auth/me/` | | `200` и данные пользователя |

Вход и обновление возвращают `{access_token, token_type, expires_in, user}`. Значение `token_type` — `Bearer`, `expires_in` равно 900 секундам. Объект `user` содержит `id`, `username`, `email` и `is_staff`. Cookie `pc_refresh` имеет атрибуты `HttpOnly`, `SameSite=Strict` и `Path=/api/auth/`. При HTTPS используется `Secure`.

Личные сборки, админ-панель и `GET /api/auth/me/` требуют `Authorization: Bearer <access_token>`. После `401` защищённый запрос один раз повторяется с обновлённым access-токеном. При отказе в обновлении сервер возвращает `401 UNAUTHENTICATED` и очищает refresh-cookie.

## Каталог

| Запрос | Результат |
| --- | --- |
| `GET /api/categories/` | `{items}`. Категория содержит `id`, `name`, `code_slug`, `icon_name` и `display_order`. |
| `GET /api/components/?category=cpu&q=7600&page=1&page_size=12` | `{items, total, page, page_size}`. Все параметры необязательны. |
| `GET /api/components/{component_id}/` | Карточка комплектующего или `404 NOT_FOUND`. |

Карточка модели содержит цену в целых рублях `price_rub`, ссылку на предложение `price_url` и дату проверки `price_checked_at`. При отсутствии цены поля равны `null`. Цена памяти указана за один модуль. У SSD есть `storage_gb`, `interface`, `read_mbps`. У CPU есть бюджет под нагрузкой `power_budget_w`. Поддерживаемые типы памяти процессора перечислены через запятую.

Параметр `category` принимает `cpu`, `motherboard`, `gpu`, `ram`, `psu`, `case`, `cooler` или `ssd`. Параметр `q` ищет подстроку в названии без учёта регистра. `page` начинается с 1, `page_size` принимает значения от 1 до 100. Размер страницы сервера по умолчанию равен 20.

У комплектующих есть общие поля `id`, `category`, `category_id`, `name`, `source_url`, `spec_note` и характеристики, зависящие от категории. `category` содержит код категории, а `supported_motherboard_formats` и `supported_sockets` возвращаются массивами строк.

## Сборки

| Запрос | Результат |
| --- | --- |
| `GET /api/builds/?page=1&page_size=6` | `{items, total, page, page_size}` со сборками текущего пользователя |
| `POST /api/builds/` | `201` и созданная сборка |
| `GET /api/builds/{build_id}/` | `200` и собственная сборка |
| `PATCH /api/builds/{build_id}/` | `200` и обновлённая сборка |
| `DELETE /api/builds/{build_id}/` | `204` |

При создании нужен `title` длиной от 1 до 120 символов после удаления пробелов по краям. Поле `description` необязательное и вмещает до 2000 символов. Состав передаётся полями `cpu_id`, `motherboard_id`, `gpu_id`, `ram_id`, `psu_id`, `case_id`, `cooler_id`, `ssd_id` и `ram_count`. Пустые слоты передаются как `null`. При выбранной RAM количество составляет от 1 до 16, при пустом слоте — 0.

`PATCH` принимает только изменяемые поля. Для очистки слота передайте `null`, а при очистке RAM укажите также `ram_count: 0`. Ответ сборки имеет поля `id`, `title`, `description`, `selection`, `created_at` и `updated_at`. Объект `selection` содержит все ID деталей и `ram_count`. Запросы к отсутствующей или чужой сборке возвращают `404 NOT_FOUND`.

## Проверка совместимости

`POST /api/compatibility/check/` доступен гостям с CSRF. Поля запроса совпадают с полями состава сборки. Неверный ID, категория или количество модулей RAM дают `422`.

| Статус в ответе `200` | Условие |
| --- | --- |
| `incompatible` | Найден хотя бы один конфликт |
| `incomplete` | Конфликтов нет, один или несколько слотов пусты |
| `compatible` | Все слоты заполнены и базовые правила соблюдены |

В браузере к конфликтам API добавляются результаты проверки размеров, форматов и охлаждения. Ответ сервера содержит `status`, `is_compatible`, `issues`, `missing_slots`, `total_tdp`, `required_psu_wattage`, `psu_wattage` и `headroom_percent`. Элемент `issues` содержит `code`, `message` и массив кодов затронутых слотов `slots`. Отсутствующие показатели мощности возвращаются как `null`.

| Код | Условие |
| --- | --- |
| `CPU_SOCKET_MISMATCH` | Сокет процессора отличается от сокета платы |
| `CPU_MEMORY_MISMATCH` | Процессор не поддерживает выбранный тип RAM |
| `BOARD_MEMORY_MISMATCH` | Плата не поддерживает выбранный тип RAM |
| `RAM_SLOTS_EXCEEDED` | Число модулей RAM превышает количество слотов платы |
| `PSU_POWER_INSUFFICIENT` | Мощность выбранного БП ниже расчётной требуемой мощности |

При наличии CPU и GPU `total_tdp` равен сумме `cpu.base_tdp` и `gpu.tdp`. Для сводки используется `estimated_wattage`, сумма статей `power_breakdown`. В расчёт входят `cpu.power_budget_w` (при отсутствии — `cpu.base_tdp`), `gpu.tdp`, 40 Вт для платы, 4 Вт на модуль ОЗУ (минимум один), 8 Вт для одного SSD, 10 Вт для вентиляторов корпуса и 5 Вт для охлаждения CPU. Это оценка для планирования полной конфигурации.

Резерв `peak_allowance` равен 25% оценки с округлением вверх. Для `required_psu_wattage` берётся максимум между оценкой с резервом и рекомендацией для GPU. Шкала показывает отношение нагрузки без резерва к номиналу БП. Поле `load_percent` округляется до одной десятой, `headroom_percent` равно 100 минус загрузка. Проверка не записывает данные в базу.

## Реклама и управление

`GET /api/banners/` возвращает опубликованные объявления в `items`. У каждого объявления есть `id`, `title`, `subtitle`, `image` и `target_url`. Ссылка ведёт на сайт рекламодателя по HTTPS. В `image` передаётся путь `/api/banners/{banner_id}/image/` или пустая строка для текстового объявления. Для скрытого баннера запрос изображения возвращает 404.

Все маршруты `/api/admin/` требуют активного пользователя с `is_staff=true`. Для записи нужен CSRF. Полный список маршрутов приведён в [описании API](https://github.com/Percents00/pc-architect-docs/blob/main/architecture.md#api).

| Запрос | Поля и результат |
| --- | --- |
| `GET /api/admin/summary/` | `counts` — число пользователей, сборок, моделей и активных баннеров. `specs` — характеристики и типы полей по категориям |
| `GET /api/admin/users/` | `items` со сведениями о пользователях, дате регистрации, активности и правах |
| `PATCH /api/admin/users/{user_id}/` | `{is_active}`. Значение `false` блокирует пользователя и завершает его сеансы |
| `POST /api/admin/users/{user_id}/make-admin/` | 204 после выдачи прав активному пользователю. Тело запроса не требуется |
| `GET /api/admin/builds/` | `items` со сборками и именами владельцев |
| `DELETE /api/admin/builds/{build_id}/` | 204 после удаления сборки |
| `PATCH /api/admin/categories/{slug}/` | `{name, display_order}`. Код категории остаётся постоянным |
| `POST /api/admin/components/{slug}/` | 201 и карточка созданной модели |
| `PATCH/DELETE /api/admin/components/{slug}/{identifier}/` | Карточка изменённой модели или 204 после удаления |
| `GET /api/admin/banners/` | `items` со всеми объявлениями, включая скрытые |
| `POST /api/admin/banners/` | 201 и `{id}` |
| `PATCH/DELETE /api/admin/banners/{banner_id}/` | `{id}` при изменении или 204 после удаления |

Для создания и редактирования комплектующего передаются `name`, `source_url`, `spec_note`, `price_rub`, `price_url` и `specs`. Набор характеристик в `specs` определяется кодом категории. Для отсутствующей цены передайте `price_rub: null`. Используемую в сохранённых сборках модель удалить нельзя.

Для объявления передаются `title` (до 70 символов), `subtitle` (до 120), `target_url` (до 1000), `image` и `active`. В админ-панели `image` содержит Data URL с изображением PNG, JPEG или WebP до 2 МБ в Base64 либо пустую строку. Флаг `active` управляет показом объявления в конфигураторе и каталоге.

## Ошибки

Ответы приложения об ошибках содержат `code` и `message`. Ошибки отдельных полей могут передаваться словарём `errors`, где ключ — имя поля, а значение — массив сообщений.

| HTTP | Код | Когда возникает |
| --- | --- | --- |
| `401` | `INVALID_CREDENTIALS`, `UNAUTHENTICATED` | Неверные данные входа или недействительный сеанс |
| `403` | `CSRF_FAILED`, `STAFF_ONLY`, `STAFF_PROTECTED` | Ошибка CSRF, недостаточно прав или попытка изменить статус администратора |
| `404` | `NOT_FOUND` | Объект отсутствует или недоступен |
| `409` | `IDENTITY_EXISTS`, `IN_USE`, `USER_INACTIVE` | Имя или email заняты, модель используется в сборке либо получатель прав заблокирован |
| `422` | `INVALID_FIELDS`, `INVALID_CATEGORY`, `INVALID_COMPONENT` | Неверные данные запроса |
| `429` | `TOO_MANY_ATTEMPTS` | Исчерпан лимит входа. Срок ожидания передаётся в `Retry-After`. |
| `503` | `DATABASE_UNAVAILABLE` | База данных недоступна |

Ответы авторизации, личных сборок, управления и рекламы содержат `Cache-Control: no-store`.
