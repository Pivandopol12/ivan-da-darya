# Иван да Дарья — 07.08.2027

Сайт-приглашение на свадьбу. Статическая версия для GitHub Pages, ответы гостей собираются через встроенную [Яндекс Форму](https://forms.yandex.ru/u/6b2a7ad328697b63e05e9809).

- Сайт: https://pivandopol12.github.io/ivan-da-darya/
- Форма подтверждения: https://forms.yandex.ru/u/6b2a7ad328697b63e05e9809
- Ответы и статистика: [Яндекс Формы → Ответы](https://forms.yandex.ru/admin/6b2a7ad328697b63e05e9809/answers)

## Что внутри

- `index.html` — лендинг: приглашение, дата и место с картой, дресс-код, галерея, встроенная Яндекс Форма.
- `css/style.css`, `js/app.js`, `js/config.js` — стили и логика (обратный отсчёт, карта, лайтбокс).
- `img/` — фотографии пары и приглашение 1080×1920.
- `fonts/` — локальные шрифты (Ruslan Display, Cormorant Infant, Caveat, PT Serif).
- `calendar.ics` — добавить дату свадьбы в календарь.
- `.nojekyll` — отдавать файлы без обработки Jekyll.

## Как обновить

Сборка берёт общие файлы из `wedding/site/public` и подставляет Яндекс Форму:

```powershell
python wedding/github-pages/build_static.py --site-url https://pivandopol12.github.io/ivan-da-darya/
```

После изменений — закоммитить и запушить `wedding/github-pages/site` в репозиторий `ivan-da-darya` (GitHub Pages публикуется из корня ветки `main`).

## Проверки

```powershell
cd wedding/github-pages/site
python -m http.server 8020 --bind 127.0.0.1
# затем
python wedding/github-pages/test_static.py
```

Тест проверяет десктоп/мобильную вёрстку, отсутствие горизонтального скролла и реальную отправку тестового ответа в Яндекс Форму (тестовый ответ потом удаляется в «Ответах»).
