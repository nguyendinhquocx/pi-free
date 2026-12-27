/**
 * Entry riêng: chỉ nạp provider cần dùng, không sửa file upstream.
 * Thêm provider = thêm 1 import + 1 dòng trong PROVIDERS (xem providers/<tên>/).
 */
import "./env.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import amdTokenlab from "../providers/amd-tokenlab/amd-tokenlab.ts";
import kilo from "../providers/kilo/kilo.ts";
import { filtered } from "./filtered.ts";
import freeCommand from "./free-command.ts";
import openrouterFree from "./openrouter-free.ts";

const PROVIDERS = {
	kilo: (pi: ExtensionAPI) => kilo(filtered(pi)),
	"amd-tokenlab": (pi: ExtensionAPI) => amdTokenlab(filtered(pi)),
	"openrouter-free": openrouterFree,
	free: freeCommand,
};

export default async function (pi: ExtensionAPI) {
	// Một provider lỗi không được kéo provider kia chết theo, nhưng phải báo ra.
	const names = Object.keys(PROVIDERS);
	const results = await Promise.allSettled(Object.values(PROVIDERS).map(async (setup) => setup(pi)));
	const failed = names.filter((_, i) => results[i].status === "rejected");
	if (failed.length) {
		pi.on("session_start", (_event, ctx) => {
			ctx.ui.notify(`pi-free: không nạp được ${failed.join(", ")}`, "warning");
		});
	}
}
