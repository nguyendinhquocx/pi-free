/**
 * Entry riêng: chỉ nạp provider cần dùng, không sửa file upstream.
 * Thêm provider = thêm 1 import + 1 lời gọi (xem providers/<tên>/).
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import cline from "../providers/cline/cline.ts";
import kilo from "../providers/kilo/kilo.ts";

export default async function (pi: ExtensionAPI) {
	// Một provider lỗi không được kéo provider kia chết theo.
	await Promise.allSettled([kilo(pi), cline(pi)]);
}
