// Phải được import đầu tiên: logger của upstream đọc biến này ngay khi nạp module,
// mặc định là debug và ghi file ở mọi session.
process.env.PI_FREE_LOG_LEVEL ??= "warn";
