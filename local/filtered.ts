/**
 * Bọc `pi` để provider của pi-free chỉ hiện model đạt luật, không sửa file upstream.
 * `/toggle-<provider>` sang view "all" thì không lọc.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveModelView } from "../lib/registry.ts";
import { isGood, readScores, readView } from "./rules.ts";

const done = new WeakSet<object>();

function wrap(provider: any) {
	if (typeof provider !== "object" || done.has(provider)) return;
	done.add(provider);
	const original = provider.filterModels?.bind(provider);
	provider.filterModels = (models: any[], credential: unknown) => {
		const visible = original ? original(models, credential) : models;
		if (resolveModelView(provider.id) === "all") return visible;
		const view = readView();
		const scores = readScores();
		return visible.filter((m: any) => isGood(m.id, m.contextWindow, scores.get(m.id), view));
	};
}

export function filtered(pi: ExtensionAPI): ExtensionAPI {
	return new Proxy(pi, {
		get(target, key) {
			if (key !== "registerProvider") return Reflect.get(target, key);
			return (...args: any[]) => {
				wrap(args[0]);
				return (target.registerProvider as any)(...args);
			};
		},
	});
}
