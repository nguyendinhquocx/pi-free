/** `/free`: một danh sách chỉ gồm model free đủ dùng của mọi provider, chọn là đổi model. */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isGood, readScores, readView } from "./rules.ts";

// amd-tokenlab tính tiền theo ngân sách cấp miễn phí nên không xét giá; hai cái còn lại phải giá 0.
const PROVIDERS = ["openrouter", "kilo", "amd-tokenlab"];

export default function freeCommand(pi: ExtensionAPI) {
	pi.registerCommand("free", {
		description: "Chọn model free đủ dùng (OpenRouter, Kilo, AMD)",
		handler: async (_args, ctx) => {
			const view = readView();
			const scores = readScores();
			const models = ctx.modelRegistry
				.getAvailable()
				.filter((m: any) => PROVIDERS.includes(m.provider))
				.filter((m: any) => m.provider === "amd-tokenlab" || (!m.cost?.input && !m.cost?.output))
				.filter((m: any) => isGood(m.id, m.contextWindow, scores.get(m.id), view));
			if (models.length === 0) {
				ctx.ui.notify("Không có model nào đạt luật (đã /login chưa?)", "warning");
				return;
			}
			const labels = models.map((m: any) => {
				const score = scores.get(m.id);
				const grade = score?.coding_agent_index ?? score?.intelligence_index;
				return `${m.id}  [${m.provider}]  ${Math.round(m.contextWindow / 1000)}k  ${grade == null ? "đã thử" : `điểm ${grade}`}`;
			});
			const choice = await ctx.ui.select("Model free đủ dùng", labels);
			if (!choice) return;
			const model = models[labels.indexOf(choice)];
			const ok = await pi.setModel(model);
			ctx.ui.notify(ok ? `Đã đổi sang ${model.provider}/${model.id}` : `Chưa có key cho ${model.provider}`, ok ? "info" : "warning");
		},
	});
}
