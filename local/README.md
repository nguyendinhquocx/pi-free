# Lớp riêng của quoc (nhánh `quoc/stable`, gốc `v2.11.0`)

Nạp Kilo, và provider `openrouter` sẵn có mặc định chỉ hiện model free live (`local/openrouter-free.ts`). Khác bản gốc ở thư mục `local/` và một dòng `pi.extensions` trong `package.json`.

Không nạp: global commands, auto-fallback, telemetry, quota monitor, OpenRouter free view, opencode-free.

## Dùng

- Kilo: `/login kilo`, rồi `Ctrl+L`.
- OpenRouter: dùng login sẵn có. Mặc định chỉ hiện model free còn sống; `/toggle-openrouter` đổi sang toàn bộ (nhớ trong `~/.pi/agent/openrouter-view.json`). Làm mới 6 giờ một lần (cache `~/.pi/agent/openrouter-free.json`).
  Giới hạn: danh sách openrouter cố định từ lúc mở session; chọn model mới thêm bằng `--model` trên dòng lệnh có thể chưa nhận.
- `opencode-free` cố ý không nạp: docs OpenCode chỉ cho dùng model free qua client của họ.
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
