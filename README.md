# Fox4 🦊 — Open Source

> **English:** Fox4 is an open source, console-style game launcher for PC, powered by shadPS4. Contributions are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

لانچر کنسولی برای ویندوز. اجرای بازی‌ها با [shadPS4](https://github.com/shadps4-emu/shadPS4) (متن‌باز) انجام می‌شود.
Fox4 به Sony وابسته نیست و هیچ بازی یا فایل سیستمی همراهش نیست.

## دانلود
تب **Actions** ← آخرین اجرای سبز **Build Windows** ← بخش **Artifacts** ← `Fox4-Windows`

## امکانات
- پروفایل‌های محلی (بدون رمز و بدون اینترنت؛ کتابخانه‌ی بازی مشترک است)
- افزودن بازی از میان‌برهای دسکتاپ
- کنترل با دسته و کیبورد روی صفحه
- حالت سبک برای سیستم ضعیف

## بازی کامپیوتر
**افزودن بازی** ← **بازی‌های روی دسکتاپ**، یا **انتخاب فایل بازی** ← فایل `exe` بازی ← نام و عکس آیکون ← **ذخیره**. حذف از لیست در تنظیمات است.

## راه‌اندازی بازی PS4
[shadPS4](https://github.com/shadps4-emu/shadPS4) نسخه‌ی 0.18.0 (GPL-2.0-or-later، بدون تغییر) داخل Fox4 است. فقط پوشه‌ی بازی‌های خودت را اضافه کن (هر بازی یک پوشه با فایل `eboot.bin`).
پردازنده باید AVX2 داشته باشد. در تنظیمات می‌شود نسخه‌ی دیگری از shadPS4 را انتخاب کرد.

## برای برنامه‌نویسی
`npm install` سپس `npm start` — تست: `npm test`

## مشارکت
Fox4 متن‌باز است و از کمک همه استقبال می‌کند: [راهنمای مشارکت](CONTRIBUTING.md) • [نقشه‌ی راه](docs/ROADMAP.md) • [ساختار کد](docs/ARCHITECTURE.md)

## مجوز
[GPL-2.0-or-later](LICENSE)
