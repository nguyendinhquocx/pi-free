#!/usr/bin/env node
// Quản lý lớp riêng của pi-free. Lệnh: deploy | gate | check | upstream <tag>
import { execSync, spawn } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const AGENT_DIR = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
// Ngưỡng Li theo li-perf (100ms). Pi nạp qua jiti nên chậm hơn: extension rỗng đã ~35ms, bản này đo ~110ms.
const IMPORT_BUDGET_MS = { pi: 150, li: 100 };
const HOSTS = Object.keys(IMPORT_BUDGET_MS);

const run = (cmd, opts = {}) => execSync(cmd, { cwd: ROOT, encoding: "utf8", timeout: 300_000, ...opts });

/** Build xong mới đổi chỗ bằng rename, không copy/xoá runtime đang chạy. Bản cũ giữ ở backups/ để rollback. */
function deploy(agentDir = AGENT_DIR) {
	const dest = join(agentDir, "extensions", "pi-free");
	// backups/ nằm ngoài extensions/ (Pi không nạp) và cùng ổ đĩa, nên rename là một bước.
	const backups = join(agentDir, "backups");
	mkdirSync(backups, { recursive: true });
	const stage = mkdtempSync(join(backups, "pi-free.new-"));
	const out = join(stage, "local", "dist");
	mkdirSync(out, { recursive: true });
	// Giữ đuôi .ts dù nội dung là JS: Pi nạp .js kiểu native nên import("@earendil-works/pi-ai") lúc chạy sẽ không resolve.
	run(
		`npx -y esbuild@0.28.1 local/index.ts --bundle --platform=node --format=esm --outfile="${join(out, "index.ts")}" --external:@earendil-works/* --log-level=warning`,
	);
	cpSync(join(ROOT, "provider-failover", "benchmarks.json"), join(out, "benchmarks.json"));
	cpSync(join(ROOT, "LICENSE"), join(stage, "LICENSE"));
	const commit = run("git rev-parse --short HEAD").trim();
	const dirty = run("git status --porcelain").trim() ? "+dirty" : "";
	writeFileSync(
		join(stage, "package.json"),
		JSON.stringify({ name: "pi-free-local", version: `${commit}${dirty}`, type: "module", pi: { extensions: ["./local/dist/index.ts"] } }, null, 2),
	);
	mkdirSync(dirname(dest), { recursive: true });
	const old = `${stage}.old`;
	const hadOld = existsSync(dest);
	if (hadOld) {
		if (lstatSync(dest).isSymbolicLink()) throw new Error(`${dest} là link/junction, gỡ tay trước khi deploy`);
		renameSync(dest, old);
	}
	try {
		renameSync(stage, dest);
	} catch (error) {
		if (hadOld) renameSync(old, dest);
		throw error;
	}
	// Chỉ thay backup cũ sau khi bản mới đã vào chỗ.
	if (hadOld) {
		const backup = join(backups, "pi-free");
		rmSync(backup, { recursive: true, force: true });
		renameSync(old, backup);
	}
	console.log(`deployed ${commit}${dirty} -> ${dest}`);
}

/** Profile trống, không có API key thật của máy. */
function sandbox() {
	const home = mkdtempSync(join(tmpdir(), "pi-free-gate-"));
	const agent = join(home, ".pi", "agent");
	mkdirSync(agent, { recursive: true });
	const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/(_KEY|TOKEN|SECRET|PASSWORD)$/i.test(k)));
	Object.assign(env, {
		HOME: home,
		USERPROFILE: home,
		PI_CODING_AGENT_DIR: agent,
		LI_CODING_AGENT_DIR: agent,
		// Key giả: đủ để model hiện trong danh sách, không gọi model nào.
		KILO_API_KEY: "fake-list-only",
		AMD_TOKENLAB_API_KEY: "fake-list-only",
		OPENROUTER_API_KEY: "sk-or-fake-list-only",
		npm_config_cache: process.env.npm_config_cache || join(process.env.LOCALAPPDATA || homedir(), "npm-cache"),
	});
	return { home, agent, env };
}

// Liệt kê model qua RPC; nếu có "call" thì chọn model đó và gửi 1 câu (sau session_start, như TUI).
function listModels(host, box, extra = "", call = "") {
	const script = `
		const { spawn } = require("node:child_process");
		const p = spawn("${host} --mode rpc --no-session -nc -ns --no-tools ${extra}", { shell: true, stdio: ["pipe", "pipe", "ignore"] });
		const out = { ids: {}, openrouter: {}, reply: "" };
		let buf = "";
		const send = (o) => p.stdin.write(JSON.stringify(o) + "\\n");
		const stop = () => { process.stdout.write(JSON.stringify(out)); p.stdin.end(); setTimeout(() => process.exit(0), 1500); };
		p.stdout.on("data", (d) => {
			buf += d;
			let n;
			while ((n = buf.indexOf("\\n")) >= 0) {
				const line = buf.slice(0, n);
				buf = buf.slice(n + 1);
				let j;
				try { j = JSON.parse(line); } catch { continue; }
				if (j.command === "get_available_models") {
					for (const m of j.data.models) {
						(out.ids[m.provider] ||= []).push(m.id);
						if (m.provider === "openrouter") out.openrouter[m.id] = JSON.stringify(m);
					}
					if (!"${call}") return stop();
					send({ type: "set_model", provider: "openrouter", modelId: "${call}" });
				}
				if (j.command === "set_model") {
					if (!j.success) { out.reply = "set_model: " + j.error; return stop(); }
					send({ type: "prompt", message: "Reply with exactly: PONG" });
				}
				if (j.type === "message_end" && j.message?.role === "assistant") {
					out.reply = j.message.errorMessage || JSON.stringify(j.message.content);
					return stop();
				}
			}
		});
		setTimeout(() => send({ type: "get_available_models" }), 12000);
		setTimeout(stop, 60000).unref();
	`;
	const file = join(box.home, "list.cjs");
	writeFileSync(file, script);
	return JSON.parse(run(`node "${file}"`, { env: box.env, cwd: box.home }));
}

const reachedServer = (text) =>
	!/Cannot find (package|module)/i.test(text) && /PONG|\b(401|402|403|429)\b|unauthorized|authenticat|invalid[^\n]*(key|token)/i.test(text);

function importMs(host, box) {
	// RPC in timing rồi thoát khi stdin đóng, không cần TTY.
	const out = run(`${host} --mode rpc --no-session -nc -ns 2>&1`, {
		env: { ...box.env, PI_TIMING: "1" },
		cwd: box.home,
		input: "",
	});
	// Lấy dòng lớn nhất: gồm import module, không chỉ factory.
	const times = [...out.matchAll(/pi-free.*index\.ts.*?(\d+)ms/g)].map((m) => Number(m[1]));
	return times.length ? Math.max(...times) : null;
}

/** Đi hết đường gọi model bằng key giả: server trả lời (kể cả từ chối key) là đạt, lỗi nạp module là rớt. */
function generation(host, box) {
	let out;
	try {
		out = run(`${host} -p -nc -ns --no-tools --no-session --model kilo/kilo-auto/free "Reply with exactly: PONG" 2>&1`, {
			env: box.env,
			cwd: box.home,
			input: "",
		});
	} catch (error) {
		out = String(error.stdout ?? error.message);
	}
	return { reached: reachedServer(out), tail: out.trim().slice(-200) };
}

function gate() {
	const box = sandbox();
	const settings = join(box.agent, "settings.json");
	const scoped = JSON.stringify({ enabledModels: ["openrouter/openrouter/auto"] });
	writeFileSync(settings, scoped);
	const failures = [];
	const check = (ok, label) => {
		console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
		if (!ok) failures.push(label);
	};
	try {
		deploy(box.agent);
		// Cache giả còn mới: model này luôn phải được thêm, không phụ thuộc mạng.
		const cache = join(box.agent, "openrouter-free.json");
		const fixture = { id: "gate/fixture:free", name: "Gate fixture", context_length: 600000, pricing: { prompt: "0", completion: "0" }, supported_parameters: ["tools"], benchmarks: { artificial_analysis: { coding_agent_index: 50 } } };
		const junk = { ...fixture, id: "gate/junk:free", benchmarks: { artificial_analysis: { coding_agent_index: 5 } } };
		for (const host of HOSTS) {
			writeFileSync(cache, JSON.stringify({ fetchedAt: Date.now(), models: [fixture, junk] }));
			const base = listModels(host, box, "-ne");
			const full = listModels(host, box, "", fixture.id);
			const call = generation(host, box);
			check(call.reached, `${host}: gọi model kilo tới được server (${call.tail})`);
			check(reachedServer(full.reply), `${host}: gọi model openrouter mới thêm tới được server (${full.reply.slice(0, 120)})`);
			check((full.ids.kilo?.length ?? 0) > 0, `${host}: kilo có model (${full.ids.kilo?.length ?? 0})`);
			const before = Object.keys(base.openrouter);
			const shown = Object.keys(full.openrouter);
			check(shown.length === 1 && shown[0] === fixture.id, `${host}: mặc định chỉ hiện model free đạt luật, loại model rác (${shown.join(",") || "không có"})`);
			// Bật toàn bộ (cùng file mà /toggle-openrouter ghi).
			const view = join(box.agent, "openrouter-view.json");
			writeFileSync(view, JSON.stringify({ all: true }));
			const all = listModels(host, box).openrouter;
			const changed = before.filter((id) => all[id] !== base.openrouter[id]);
			check(before.length > 0 && changed.length === 0 && fixture.id in all && junk.id in all, `${host}: bật toàn bộ thì model cũ nguyên từng field (${changed.length}/${before.length} đổi)`);
			// Cache hỏng và offline: vẫn phải có danh sách dùng được.
			rmSync(view);
			writeFileSync(cache, "{}");
			box.env.PI_OFFLINE = "1";
			const broken = Object.keys(listModels(host, box).openrouter);
			delete box.env.PI_OFFLINE;
			check(broken.length > 1 && broken.every((id) => id === "openrouter/free" || id.endsWith(":free")), `${host}: cache hỏng + offline vẫn còn ${broken.length} model free`);
			const samples = [1, 2, 3].map(() => importMs(host, box)).filter((n) => n !== null).sort((a, b) => a - b);
			const median = samples[1];
			check(
				samples.length === 3 && median <= IMPORT_BUDGET_MS[host],
				`${host}: import median ${median}ms <= ${IMPORT_BUDGET_MS[host]}ms (${samples.length}/3 mẫu)`,
			);
		}
		const after = JSON.parse(readFileSync(settings, "utf8")).enabledModels;
		check(JSON.stringify(after) === JSON.stringify(JSON.parse(scoped).enabledModels), "enabledModels (list mặc định Ctrl+L) không bị sửa");
	} finally {
		rmSync(box.home, { recursive: true, force: true });
	}
	if (failures.length) process.exit(1);
}

/** Gọi thật bằng login của profile đang dùng. Cần /login kilo trước. */
function check() {
	for (const host of HOSTS) {
		const out = run(`${host} -p -nc -ns --no-tools --no-session --model kilo/kilo-auto/free "Reply with exactly: PONG"`, { cwd: tmpdir() });
		console.log(`${out.includes("PONG") ? "PASS" : "FAIL"} ${host}: ${out.trim().slice(-120)}`);
		if (!out.includes("PONG")) process.exitCode = 1;
	}
}

// Bài thử "làm việc được thật": hai bug trong một file. Model chỉ có read/edit, không có shell; test do script này chạy.
const TRIAL_SRC = `function mergeRanges(ranges) {
\tconst sorted = ranges.sort((a, b) => a[0] - b[0]);
\tconst out = [];
\tfor (const range of sorted) {
\t\tconst last = out[out.length - 1];
\t\tif (last && range[0] < last[1]) last[1] = range[1];
\t\telse out.push(range);
\t}
\treturn out;
}
module.exports = { mergeRanges };
`;
const TRIAL_TEST = `const assert = require("node:assert");
const { mergeRanges } = require("./ranges.js");
assert.deepStrictEqual(mergeRanges([[1, 3], [3, 5]]), [[1, 5]]);
assert.deepStrictEqual(mergeRanges([[1, 10], [2, 3]]), [[1, 10]]);
const input = [[5, 6], [1, 2]];
assert.deepStrictEqual(mergeRanges(input), [[1, 2], [5, 6]]);
assert.deepStrictEqual(input, [[5, 6], [1, 2]]);
`;

/** `try <provider> <model-id>`: đạt thì giữ model trong `keep`, trượt thì trả `keep` về như cũ. */
async function tryModel(provider, modelId) {
	if (!provider || !modelId) throw new Error("dùng: try <provider> <model-id>");
	const viewFile = join(AGENT_DIR, "openrouter-view.json");
	const readRaw = () => (existsSync(viewFile) ? JSON.parse(readFileSync(viewFile, "utf8")) : {});
	const setKeep = (on) => {
		const view = readRaw();
		const rest = (view.keep ?? []).filter((id) => id !== modelId);
		writeFileSync(viewFile, JSON.stringify({ ...view, keep: on ? [...rest, modelId] : rest }, null, 2));
	};
	const had = (readRaw().keep ?? []).includes(modelId);
	const dir = mkdtempSync(join(tmpdir(), "pi-free-try-"));
	writeFileSync(join(dir, "ranges.js"), TRIAL_SRC);
	writeFileSync(join(dir, "test.js"), TRIAL_TEST);
	// Model đang bị ẩn thì không chọn được, nên cho vào keep trước.
	setKeep(true);
	const started = Date.now();
	let error = "";
	await new Promise((done) => {
		const child = spawn("li --mode rpc --no-session -nc -ns --tools read,edit", { shell: true, cwd: dir, stdio: ["pipe", "pipe", "ignore"] });
		const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
		let buffer = "";
		const finish = () => {
			child.stdin.end();
			setTimeout(() => child.kill(), 2000).unref();
		};
		child.on("exit", done);
		child.stdout.on("data", (chunk) => {
			buffer += chunk;
			let n;
			while ((n = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, n);
				buffer = buffer.slice(n + 1);
				let event;
				try {
					event = JSON.parse(line);
				} catch {
					continue;
				}
				if (event.command === "set_model") {
					if (!event.success) {
						error = event.error;
						finish();
					} else {
						send({ type: "prompt", message: "test.js describes the required behaviour of ranges.js. Read both files, fix ranges.js so every assertion passes. Do not edit test.js." });
					}
				}
				if (event.type === "message_end" && event.message?.errorMessage) error = event.message.errorMessage.slice(0, 160);
				if (event.type === "agent_end" && !event.willRetry) setTimeout(finish, 3000);
			}
		});
		setTimeout(() => send({ type: "set_model", provider, modelId }), 16_000);
		setTimeout(finish, 200_000).unref();
	});
	let passed = false;
	try {
		execSync("node test.js", { cwd: dir, stdio: "ignore" });
		passed = readFileSync(join(dir, "test.js"), "utf8") === TRIAL_TEST;
	} catch {}
	rmSync(dir, { recursive: true, force: true });
	if (!passed && !had) setKeep(false);
	console.log(`${passed ? "ĐẠT" : "TRƯỢT"} ${provider}/${modelId} (${Math.round((Date.now() - started) / 1000)}s) ${error}`);
	if (!passed) process.exitCode = 1;
}

/** Merge một release tag vào nhánh thử rồi chạy gate. Không tự gộp vào quoc/stable. */
function upstream(tag) {
	if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) throw new Error("dùng: upstream vX.Y.Z");
	if (run("git status --porcelain").trim()) throw new Error("working tree chưa sạch");
	if (run("git branch --show-current").trim() !== "quoc/stable") throw new Error("phải đứng ở quoc/stable");
	run("git fetch -q upstream --tags");
	run(`git switch -c candidate/${tag}`);
	run(`git merge --no-edit ${tag}`, { stdio: "inherit" });
	// Process mới để chạy gate của candidate, không phải bản đã nạp trước khi merge.
	run("node local/manage.mjs gate", { stdio: "inherit", timeout: 900_000 });
	console.log(`Gate PASS. Gộp: git switch quoc/stable && git merge --ff-only candidate/${tag} && node local/manage.mjs deploy`);
}

const [command, arg, arg2] = process.argv.slice(2);
const commands = { deploy: () => deploy(), gate, check, try: () => tryModel(arg, arg2), upstream: () => upstream(arg) };
if (!commands[command]) {
	console.log("dùng: node local/manage.mjs deploy | gate | check | try <provider> <model-id> | upstream vX.Y.Z");
	process.exit(1);
}
commands[command]();
