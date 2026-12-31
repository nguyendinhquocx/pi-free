/**
 * Bọc `pi` để provider của pi-free chỉ hiện model đạt luật, không sửa file upstream.
 * View "all" (model_view_overrides trong ~/.pi/free.json) thì không lọc. Lệnh `/toggle-*` của pi-free bị chặn.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveModelView } from "../lib/registry.ts";
import { isGood, readScores, readView } from "./rules.ts";

const done = new WeakSet<object>();

function wrap(provider: any) {
	if (typeof provider !== "object" || done.has(provider)) return;
	done.add(provider);
	const quality = (models: readonly any[]) => {
		if (resolveModelView(provider.id) === "all") return models;
		const view = readView();
		const scores = readScores();
		return models.filter((m) => isGood(m.id, m.contextWindow, scores.get(m.id), view));
	};
	const filterModels = provider.filterModels?.bind(provider);
	provider.filterModels = (models: any[], credential: unknown) => quality(filterModels ? filterModels(models, credential) : models);
	// Pi dựng danh sách tạm từ getModels() mỗi lần refresh/đăng ký lại; không lọc ở đây thì model rác lóe lên.
	const getModels = provider.getModels?.bind(provider);
	if (getModels) provider.getModels = () => quality(getModels());
}

export function filtered(pi: ExtensionAPI): ExtensionAPI {
	return new Proxy(pi, {
		get(target, key) {
			if (key === "registerCommand") {
				return (name: string, options: any) => {
					if (!name.startsWith("toggle-")) target.registerCommand(name, options);
				};
			}
			if (key !== "registerProvider") return Reflect.get(target, key);
			return (...args: any[]) => {
				wrap(args[0]);
				return (target.registerProvider as any)(...args);
			};
		},
	});
}
