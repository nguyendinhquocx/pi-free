# Lớp riêng của quoc (nhánh `quoc/stable`, gốc `v2.11.0`)

Nạp Kilo, AMD Token Lab (lọc theo cùng luật, `local/filtered.ts`), lệnh `/free`, và provider `openrouter` sẵn có mặc định chỉ hiện model free live (`local/openrouter-free.ts`). Khác bản gốc ở thư mục `local/` và một dòng `pi.extensions` trong `package.json`.

Không nạp: global commands, auto-fallback, telemetry, quota monitor, OpenRouter free view, opencode-free.

## Dùng

- Kilo: `/login kilo`, rồi `Ctrl+L`.
- OpenRouter: dùng login sẵn có. Mặc định chỉ hiện model free còn sống; không có lệnh toggle; muốn hiện toàn bộ thì đặt `all: true` trong `~/.pi/agent/openrouter-view.json` (Kilo/AMD: `model_view_overrides` trong `~/.pi/free.json`). Làm mới 6 giờ một lần (cache `~/.pi/agent/openrouter-free.json`).
  Giới hạn: danh sách openrouter cố định từ lúc mở session; chọn model mới thêm bằng `--model` trên dòng lệnh có thể chưa nhận.
- `opencode-free` cố ý không nạp: docs OpenCode chỉ cho dùng model free qua client của họ.
- Chỉ chọn tay. Không đưa vào model-policy hay auto-route cho sub/EP.
- Nội dung session được gửi cho bên thứ ba: không dùng cho việc nhạy cảm.

## `/free`

Danh sách model free đạt luật của OpenRouter, Kilo, AMD; chọn là đổi model.

Key AMD: `amd_tokenlab_api_key` trong `~/.pi/free.json`. Vừa thêm key mà chưa thấy model: pi-free chỉ tải lại mỗi giờ, ép bằng cách chạy một lần với `PI_FREE_SYNC_TTL_MS=0`.

## Luật lọc model free

Sửa `~/.pi/agent/openrouter-view.json` rồi mở session mới. Không cần đụng code.

| Khoá | Mặc định | Nghĩa |
|---|---|---|
| `all` | `false` | `true` = hiện toàn bộ OpenRouter |
| `minContext` | `500000` | Context tối thiểu |
| `minCodingAgent`, `minIntelligence` | `30`, `25` | Điểm Artificial Analysis (lấy từ API OpenRouter), đạt một trong hai |
| `keep` | danh sách sẵn trong `local/rules.ts` | Thêm model luôn hiện (đã thử đạt); được gộp với mặc định, muốn bỏ thì dùng `block` |
| `block` | `[]` | Không bao giờ hiện |

Model chưa có điểm và chưa nằm trong `keep` thì ẩn. Muốn thêm: `node local/manage.mjs try <provider> <model-id>` (cho model sửa bug có test; đạt thì tự ghi vào `keep`).

## Lệnh

Chạy từ thư mục này. Không cần `npm install` (esbuild gọi qua `npx`).

| Lệnh | Việc |
|---|---|
| `node local/manage.mjs gate` | Profile tạm, Pi và Li: có model kilo, openrouter chỉ hiện model đạt luật (bật toàn bộ thì không đổi), thời gian import, `enabledModels` không bị sửa |
| `node local/manage.mjs deploy` | Bundle vào `~/.pi/agent/extensions/pi-free`; bản trước nằm ở `~/.pi/agent/backups/pi-free` |
| `node local/manage.mjs check` | Gọi thật 1 câu bằng login hiện tại (cần `/login kilo`) |
| `node local/manage.mjs upstream vX.Y.Z` | Merge tag vào `candidate/<tag>` rồi chạy gate; không tự gộp |

Sửa code: sửa, `gate`, `deploy`, mở session mới.
Rollback: chép `backups/pi-free` về `extensions/pi-free`. Gỡ: xoá `extensions/pi-free`.

`gate` không gọi model; sau khi merge upstream phải chạy thêm `check`.
