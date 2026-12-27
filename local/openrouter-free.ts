/**
 * Bổ sung vào provider `openrouter` có sẵn những model free mà catalog của Pi chưa có.
 * Chỉ THÊM, không ẩn hay sửa model đang có; vẫn dùng login OpenRouter hiện tại.
 */
import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const PROVIDER = "openrouter";
const TTL_MS = 6 * 60 * 60 * 1000;
const CACHE = join(process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent"), "openrouter-free.json");

type LiveModel = {
	id: string;
	name: string;
	context_length: number;
	pricing: { prompt: string; completion: string };
	supported_parameters?: string[];
	architecture?: { input_modalities?: string[] };
	top_provider?: { max_completion_tokens?: number | null };
};
type Cache = { fetchedAt: number; models: LiveModel[] };

// Đuôi :free + giá 0 + có tool. Giá 0 đơn thuần không đủ: router tính tiền theo model đích.
const isUsableFree = (m: LiveModel) =>
	m.id.endsWith(":free") &&
	Number(m.pricing.prompt) === 0 &&
	Number(m.pricing.completion) === 0 &&
	(m.supported_parameters ?? []).includes("tools");

async function readCache(): Promise<Cache> {
	try {
		return JSON.parse(await readFile(CACHE, "utf8"));
	} catch {
		return { fetchedAt: 0, models: [] };
	}
}

async function fetchFree(): Promise<Cache> {
	const response = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(8000) });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const { data } = (await response.json()) as { data: LiveModel[] };
	const cache = { fetchedAt: Date.now(), models: data.filter(isUsableFree) };
	await writeFile(CACHE, JSON.stringify(cache)).catch(() => {});
	return cache;
}

function addMissing(pi: ExtensionAPI, ctx: ExtensionContext, live: LiveModel[]) {
	const registry = ctx.modelRegistry as any;
	// registerProvider thay toàn bộ danh sách, nên phải giữ cả image và classifier.
	const chat = registry.getAll().filter((m: any) => m.provider === PROVIDER);
	const have = new Set(chat.map((m: any) => m.id));
	const template = chat.find((m: any) => m.id.endsWith(":free") && m.api === "openai-completions");
	const missing = live.filter((m) => !have.has(m.id));
	if (!template || missing.length === 0) return;
	const added = missing.map((m) => ({
		...template,
		id: m.id,
		name: m.name,
		reasoning: m.supported_parameters?.includes("reasoning") ?? false,
		thinkingLevelMap: undefined,
		input: m.architecture?.input_modalities?.includes("image") ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: m.context_length,
		maxTokens: m.top_provider?.max_completion_tokens || template.maxTokens,
	}));
	const other = ["image", "classifier"].flatMap((type) => registry.getModelsOfType?.(type, PROVIDER) ?? []);
	pi.registerProvider(PROVIDER, { models: [...chat, ...added, ...other] as any });
}

export default function openrouterFree(pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		const cache = await readCache();
		addMissing(pi, ctx, cache.models);
		if (Date.now() - cache.fetchedAt < TTL_MS || process.env.PI_OFFLINE) return;
		// Chạy nền: mạng chậm hay lỗi không được giữ chân session.
		void fetchFree()
			.then((fresh) => addMissing(pi, ctx, fresh.models))
			.catch(() => {});
	});
}
