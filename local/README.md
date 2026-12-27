# Lớp riêng của quoc (nhánh `quoc/stable`, gốc `v2.11.0`)

Chỉ nạp Kilo và Cline. Khác bản gốc ở thư mục `local/` và một dòng `pi.extensions` trong `package.json`.

Không nạp: global commands, auto-fallback, telemetry, quota monitor, OpenRouter free view, opencode-free.

## Dùng

- `/login kilo` hoặc `/login cline`, rồi `Ctrl+L`.
- Chỉ chọn tay. Không đưa vào model-policy hay auto-route cho sub/EP.
- Nội dung session được gửi cho bên thứ ba: không dùng cho việc nhạy cảm.

## Lệnh

Chạy từ thư mục này. Không cần `npm install` (esbuild gọi qua `npx`).

| Lệnh | Việc |
|---|---|
| `node local/manage.mjs gate` | Profile tạm, Pi và Li: có model kilo, openrouter không đổi, thời gian import, `enabledModels` không bị sửa |
| `node local/manage.mjs deploy` | Bundle vào `~/.pi/agent/extensions/pi-free`; bản trước nằm ở `~/.pi/agent/backups/pi-free` |
| `node local/manage.mjs check` | Gọi thật 1 câu bằng login hiện tại (cần `/login kilo`) |
| `node local/manage.mjs upstream vX.Y.Z` | Merge tag vào `candidate/<tag>` rồi chạy gate; không tự gộp |

Sửa code: sửa, `gate`, `deploy`, mở session mới.
Rollback: chép `backups/pi-free` về `extensions/pi-free`. Gỡ: xoá `extensions/pi-free`.

`gate` không gọi model; sau khi merge upstream phải chạy thêm `check`.
