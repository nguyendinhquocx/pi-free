/**
 * Bổ sung vào provider `openrouter` có sẵn những model free mà catalog của Pi chưa có.
 * Chỉ THÊM, không ẩn hay sửa model đang có; vẫn dùng login OpenRouter hiện tại.
 */
import { readFile, rename, writeFile } from "node:fs/promises";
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

// File cache có thể do bản cũ hoặc session khác ghi: kiểm lại từng model trước khi dùng.
const isValid = (m: any): m is LiveModel =>
	typeof m?.id === "string" && typeof m.name === "string" && typeof m.context_length === "number" && !!m.pricing && isUsableFree(m);

async function readCache(): Promise<Cache> {
	try {
		const raw = JSON.parse(await readFile(CACHE, "utf8"));
		if (typeof raw?.fetchedAt === "number" && Array.isArray(raw.models)) {
			return { fetchedAt: raw.fetchedAt, models: raw.models.filter(isValid) };
		}
	} catch {}
	return { fetchedAt: 0, models: [] };
}

async function fetchFree(): Promise<Cache> {
	const response = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(8000) });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const { data } = (await response.json()) as { data: unknown[] };
	const cache = { fetchedAt: Date.now(), models: data.filter(isValid) };
	// Ghi file tạm rồi rename: session khác không bao giờ đọc phải file ghi dở.
	const temp = `${CACHE}.${process.pid}.tmp`;
	await writeFile(temp, JSON.stringify(cache))
		.then(() => rename(temp, CACHE))
		.catch(() => {});
	return cache;
}

function addMissing(pi: ExtensionAPI, ctx: ExtensionContext, live: LiveModel[]) {
	const registry = ctx.modelRegistry as any;
	// registerProvider thay toàn bộ danh sách, nên phải giữ cả image và classifier.
	// Giới hạn: danh sách này cố định tới hết session, catalog Pi làm mới sau đó chỉ thấy ở session sau.
	const chat = registry.getAll().filter((m: any) => m.provider === PROVIDER);
	const have = new Set(chat.map((m: any) => m.id));
	const missing = live.filter((m) => !have.has(m.id));
	if (chat.length === 0 || missing.length === 0) return;
	// Chỉ điền các trường chung, không copy cấu hình riêng (headers, compat...) của model nào.
	const added = missing.map((m) => ({
		id: m.id,
		name: m.name,
		api: "openai-completions",
		provider: PROVIDER,
		baseUrl: "https://openrouter.ai/api/v1",
		reasoning: m.supported_parameters?.includes("reasoning") ?? false,
		input: m.architecture?.input_modalities?.includes("image") ? ["text", "image"] : ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: m.context_length,
		maxTokens: m.top_provider?.max_completion_tokens || 16384,
	}));
	const other = ["image", "classifier"].flatMap((type) => registry.getModelsOfType?.(type, PROVIDER) ?? []);
	pi.registerProvider(PROVIDER, { models: [...chat, ...added, ...other] as any });
}

export default function openrouterFree(pi: ExtensionAPI) {
	// ctx cũ chết sau /new hoặc /reload: fetch nền về muộn thì bỏ, session mới tự đọc cache.
	let generation = 0;
	pi.on("session_shutdown", () => {
		generation++;
	});
	pi.on("session_start", async (_event, ctx) => {
		const mine = ++generation;
		const cache = await readCache();
		addMissing(pi, ctx, cache.models);
		if (Date.now() - cache.fetchedAt < TTL_MS || process.env.PI_OFFLINE) return;
		// Chạy nền: mạng chậm hay lỗi không được giữ chân session.
		void fetchFree()
			.then((fresh) => {
				if (mine === generation) addMissing(pi, ctx, fresh.models);
			})
			.catch((error) => console.debug("openrouter-free:", error?.message));
	});
}
