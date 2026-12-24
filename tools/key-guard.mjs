// Key guard: stops keys and tokens from being saved in the code or published. No packages needed.
//   node tools/key-guard.mjs files            every file git tracks (or the whole folder, outside git)
//   node tools/key-guard.mjs range A..B       every line added between two commits, also ones removed again later
//   node tools/key-guard.mjs publish          files + the NAMES of this Worker's secrets in Cloudflare; wrangler runs it before every publish
// It never prints a key, only the kind, the place and the last 4 characters.
// A made-up key in a test: put  key-guard: ok  in a comment on that line.
// It does not catch a password or code that has no recognizable shape, or a key typed straight into a service's own website.
import { execFileSync, execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const KINDS = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{16,}/],
  ["OpenAI key", /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|\bsk-[A-Za-z0-9]{40,}/],
  ["Stripe key", /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/],
  ["Stripe webhook secret", /\bwhsec_[A-Za-z0-9+/]{24,}/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ["Cloudflare token", /\bcf[ukat]{1,2}t?_[A-Za-z0-9]{36,}/],
  ["Google key", /\bAIza[A-Za-z0-9_-]{35}/],
  ["Google sign-in secret", /\bGOCSPX-[A-Za-z0-9_-]{20,}/],
  ["AWS key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["Slack token", /\bxox[abeoprs]-[A-Za-z0-9-]{20,}/],
  ["Resend key", /\bre_[A-Za-z0-9]{6,12}_[A-Za-z0-9]{16,}/],
  ["SendGrid key", /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/],
  ["Twilio key", /\bSK[0-9a-f]{32}\b/],
  ["Shopify token", /\bshp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}/],
  ["private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/]{20,}/],
  ["private key", /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*$/],
];
const FILES = /(^|\/)(\.env(\.(?!example$|sample$)[\w.-]+)?|\.dev\.vars(\.(?!example$)[\w.-]+)?|\.npmrc|\.netrc|id_rsa|id_ed25519|[\w.-]+\.(pem|p12|pfx))$/i;
const SKIP = /\.(png|jpe?g|webp|gif|ico|woff2?|ttf|otf|mp4|webm|mp3|glb|bin|pdf|zip|wasm|avif)$/i;
const last4 = (s) => "ending " + s.replace(/\W+$/, "").slice(-4);
const found = [];
export const kindOf = (text) => { for (const [kind, re] of KINDS) { const m = String(text).match(re); if (m) return [kind, m[0]]; } return null; };
function line(where, text) { if (text.includes("key-guard: ok")) return; const k = kindOf(text); if (k) found.push(`${k[0]} ${last4(k[1])} in ${where}`); }
function scan(file) {
  if (FILES.test(file)) found.push(`${file} is a file for keys. Take it out and add it to .gitignore`);
  if (SKIP.test(file)) return;
  let text; try { if (statSync(file).size > 15e6) return; text = readFileSync(file, "utf8"); } catch { return; }
  text.split("\n").forEach((t, i) => line(`${file}, line ${i + 1}`, t));
}
function walk(dir, out = []) { for (const d of readdirSync(dir, { withFileTypes: true })) { if (["node_modules", ".git", ".wrangler", ".dryrun"].includes(d.name) || FILES.test(d.name)) continue; const p = path.posix.join(dir, d.name); d.isDirectory() ? walk(p, out) : out.push(p); } return out; }
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "ignore"] });
function files() { let list; try { list = git("ls-files", "-z").split("\0").filter(Boolean); } catch {} for (const f of list?.length ? list : walk(".")) scan(f); }
function range(r) {
  if (!/^[\w./-]+\.\.[\w./-]+$/.test(r || "")) throw new Error("Give two commits, like A..B");
  let commit = "", file = "";
  for (const t of git("log", "-p", "--no-color", "--no-ext-diff", "--unified=0", "--format=commit %H", r).split("\n")) {
    if (/^commit [0-9a-f]{40}$/.test(t)) commit = t.slice(7, 14);
    else if (t.startsWith("+++ ")) { file = t.slice(6); if (t !== "+++ /dev/null" && FILES.test(file)) found.push(`${file} is a file for keys, in commit ${commit}`); }
    else if (t.startsWith("+")) line(`${file}, in commit ${commit}`, t.slice(1));
  }
}
// The leak of Dec 24, 2026 was a key pasted into the NAME of a secret. Names are shown in plain text, so a name must never look like a key.
function names() {
  let list;
  try { list = JSON.parse(execSync("npx wrangler secret list --format json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60000, env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } }).replace(/^[^[]*/, "")); }
  catch { console.log("Key guard: couldn't read the secret names in Cloudflare just now, so only the files were checked."); return; }
  for (const { name } of list) {
    const k = kindOf(name);
    if (k || name.length > 60) found.push(`${k ? k[0] : "something long"} ${last4(name)} used as the NAME of a secret in Cloudflare. Names are not hidden: remove that secret and replace the key`);
    else if (!/^[A-Z][A-Z0-9_]*$/.test(name)) console.log(`Key guard: the secret name ${name} looks mistyped (not blocking).`);
  }
}

if (process.argv[1] && path.basename(process.argv[1]) === "key-guard.mjs") {
  const [mode, arg] = process.argv.slice(2);
  if (mode === "files") files(); else if (mode === "range") range(arg); else if (mode === "publish") { files(); names(); }
  else { console.log("Use: files, range A..B, or publish"); process.exit(2); }
  if (found.length) { console.error("\nKEY GUARD STOPPED THIS. Nothing was published by this step.\n- " + [...new Set(found)].join("\n- ") + "\nA key that was saved or shown counts as leaked: make a new one at that service and turn the old one off.\n"); process.exit(1); }
  console.log("Key guard: no keys found.");
}
