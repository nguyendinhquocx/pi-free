/**
 * Provider `openrouter` có sẵn, mặc định chỉ hiện model free còn sống (theo API live);
 * `/toggle-openrouter` đổi sang toàn bộ. Model image/classifier giữ nguyên, login giữ nguyên.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const PROVIDER = "openrouter";
const TTL_MS = 6 * 60 * 60 * 1000;
const AGENT_DIR = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
const CACHE = join(AGENT_DIR, "openrouter-free.json");
const VIEW = join(AGENT_DIR, "openrouter-view.json");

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

// Đọc/ghi đồng bộ có chủ ý: không có `await` giữa lúc đọc view và lúc áp, nên refresh nền không đè được lựa chọn vừa toggle.
function readShowAll(): boolean {
	try {
		return JSON.parse(readFileSync(VIEW, "utf8"))?.all === true;
	} catch {
		return false;
	}
}

/** Trả về số model chat đang hiện. */
function applyView(pi: ExtensionAPI, ctx: ExtensionContext, live: LiveModel[], showAll: boolean): number {
	const registry = ctx.modelRegistry as any;
	// Gỡ lớp phủ cũ để luôn tính lại từ catalog gốc của Pi.
	pi.unregisterProvider(PROVIDER);
	// Danh sách cố định tới hết session, catalog Pi làm mới sau đó chỉ thấy ở session sau.
	const chat = registry.getAll().filter((m: any) => m.provider === PROVIDER);
	if (chat.length === 0) return 0;
	const have = new Set(chat.map((m: any) => m.id));
	// Chỉ điền các trường chung, không copy cấu hình riêng (headers, compat...) của model nào.
	const added = live
		.filter((m) => !have.has(m.id))
		.map((m) => ({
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
	// Catalog còn giữ vài bản ":free" đã bị OpenRouter gỡ (gọi vào là 404), nên đối chiếu với danh sách live.
	// Chưa có danh sách live (offline lần đầu) thì tạm tin đuôi ":free".
	const alive = new Set(live.map((m) => m.id));
	const isFree = (m: any) => m.id === "openrouter/free" || (m.id.endsWith(":free") && (alive.size === 0 || alive.has(m.id)));
	const models = showAll ? [...chat, ...added] : [...chat, ...added].filter(isFree);
	if (showAll && added.length === 0) return chat.length;
	// registerProvider thay toàn bộ danh sách, nên phải giữ cả image và classifier.
	const other = ["image", "classifier"].flatMap((type) => registry.getModelsOfType?.(type, PROVIDER) ?? []);
	pi.registerProvider(PROVIDER, { models: [...models, ...other] as any });
	return models.length;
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
		applyView(pi, ctx, cache.models, readShowAll());
		if (Date.now() - cache.fetchedAt < TTL_MS || process.env.PI_OFFLINE) return;
		// Chạy nền: mạng chậm hay lỗi không được giữ chân session.
		void fetchFree()
			.then((fresh) => {
				if (mine === generation) applyView(pi, ctx, fresh.models, readShowAll());
			})
			.catch((error) => console.debug("openrouter-free:", error?.message));
	});
	pi.registerCommand("toggle-openrouter", {
		description: "OpenRouter: đổi giữa chỉ model free và toàn bộ",
		handler: async (_args, ctx) => {
			const { models } = await readCache();
			const showAll = !readShowAll();
			// Ghi file tạm rồi rename: session khác không đọc phải file rỗng.
			const temp = `${VIEW}.${process.pid}.tmp`;
			writeFileSync(temp, JSON.stringify({ all: showAll }));
			renameSync(temp, VIEW);
			const count = applyView(pi, ctx, models, showAll);
			ctx.ui.notify(`OpenRouter: ${showAll ? "toàn bộ" : "chỉ free"} (${count} model)`, "info");
		},
	});
}
