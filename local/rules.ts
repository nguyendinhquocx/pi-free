/**
 * Luật "model free đủ dùng", dùng chung cho mọi provider.
 * Người/agent chỉnh ở `~/.pi/agent/openrouter-view.json`, không cần đụng code.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const AGENT_DIR = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
export const CACHE = join(AGENT_DIR, "openrouter-free.json");
export const VIEW = join(AGENT_DIR, "openrouter-view.json");

export type Score = { coding_agent_index?: number | null; intelligence_index?: number | null } | null | undefined;

export type View = {
	/** Chỉ áp cho openrouter: hiện toàn bộ catalog. */
	all: boolean;
	minContext: number;
	minCodingAgent: number;
	minIntelligence: number;
	/** Luôn hiện (model chưa có điểm nhưng đã thử làm việc thật đạt). */
	keep: string[];
	/** Không bao giờ hiện trong view lọc. */
	block: string[];
};

export const DEFAULTS: View = {
	all: false,
	minContext: 500_000,
	minCodingAgent: 30,
	minIntelligence: 25,
	// Đã thử 2026-12-27: tự đọc, sửa bug và qua test. kilo-auto/free là router nên không chấm điểm được.
	keep: [
		"prime-intellect/intellect-4:free",
		"particle-ai/particle-1:free",
		"kilo-auto/free",
		// AMD Token Lab: không có điểm qua API OpenRouter, đã thử đạt.
		"DeepSeek-V4.1-Flash",
		"DeepSeek-V4-Flash",
		"Qwen4-35B-A3B",
		"Muse-Glimmer-1.5-30B",
	],
	block: [],
};

export function readView(): View {
	try {
		const raw = JSON.parse(readFileSync(VIEW, "utf8"));
		const num = (v: unknown, d: number) => (typeof v === "number" ? v : d);
		const list = (v: unknown, d: string[]) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : d);
		return {
			all: raw?.all === true,
			minContext: num(raw?.minContext, DEFAULTS.minContext),
			minCodingAgent: num(raw?.minCodingAgent, DEFAULTS.minCodingAgent),
			minIntelligence: num(raw?.minIntelligence, DEFAULTS.minIntelligence),
			// Gộp với mặc định để model mới được giữ sau khi nâng cấp; muốn bỏ thì ghi vào `block`.
			keep: [...new Set([...DEFAULTS.keep, ...list(raw?.keep, [])])],
			block: list(raw?.block, DEFAULTS.block),
		};
	} catch {
		return { ...DEFAULTS };
	}
}

// Ghi file tạm rồi rename: session khác không đọc phải file rỗng.
export function writeView(view: View) {
	const temp = `${VIEW}.${process.pid}.tmp`;
	writeFileSync(temp, JSON.stringify(view, null, 2));
	renameSync(temp, VIEW);
}

export function isGood(id: string, context: number, score: Score, view: View) {
	if (view.block.includes(id)) return false;
	if (view.keep.includes(id)) return true;
	return (
		context >= view.minContext &&
		((score?.coding_agent_index ?? -1) >= view.minCodingAgent || (score?.intelligence_index ?? -1) >= view.minIntelligence)
	);
}

/** Điểm theo ID model, lấy từ cache OpenRouter (provider khác dùng chung ID thì ăn theo). */
export function readScores(): Map<string, Score> {
	try {
		const { models } = JSON.parse(readFileSync(CACHE, "utf8"));
		return new Map(models.map((m: any) => [m.id, m.benchmarks?.artificial_analysis]));
	} catch {
		return new Map();
	}
}
