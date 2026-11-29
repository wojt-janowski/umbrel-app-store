// Status page and supervisor for `amp orb provider`.
// The page sits behind Umbrel's login (app_proxy), stores the provider token
// in /data/token, and keeps one provider process running while a token exists.
import { spawn, execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { arch } from 'node:os'

const TOKEN_FILE = '/data/token'
const DISPATCH = '/opt/amp-umbrel/dispatch.sh'
const ORB_IMAGE =
	arch() === 'arm64'
		? 'us-central1-docker.pkg.dev/amp-prod-0/amp-orb/amp-orb-arm64:latest'
		: 'us-central1-docker.pkg.dev/amp-prod-0/amp-orb/amp-orb:latest'

mkdirSync(process.env.HOME, { recursive: true })

const logs = []
function log(line) {
	const clean = String(line).replace(/aop_[A-Za-z0-9_\-]+/g, 'aop_…')
	for (const l of clean.split('\n')) if (l.trim()) logs.push(`${new Date().toISOString()} ${l}`)
	if (logs.length > 300) logs.splice(0, logs.length - 300)
}

function readToken() {
	try {
		return readFileSync(TOKEN_FILE, 'utf8').trim()
	} catch {
		return ''
	}
}

let child = null
let startedAt = null
let restartTimer = null
let backoff = 5000
let stopping = false

function startProvider() {
	clearTimeout(restartTimer)
	const token = readToken()
	if (!token || child || stopping) return
	log('Starting amp orb provider')
	startedAt = Date.now()
	child = spawn('amp', ['orb', 'provider', DISPATCH], {
		env: { ...process.env, AMP_ORB_PROVIDER_TOKEN: token, ORB_IMAGE },
		stdio: ['ignore', 'pipe', 'pipe'],
	})
	child.stdout.on('data', log)
	child.stderr.on('data', log)
	child.on('exit', (code, signal) => {
		log(`amp orb provider exited (${signal ?? code})`)
		const ranFor = Date.now() - startedAt
		child = null
		startedAt = null
		if (stopping || !readToken()) return
		backoff = ranFor > 60000 ? 5000 : Math.min(backoff * 2, 60000)
		restartTimer = setTimeout(startProvider, backoff)
	})
}

function stopProvider() {
	clearTimeout(restartTimer)
	if (!child) return Promise.resolve()
	return new Promise((resolve) => {
		const c = child
		c.once('exit', resolve)
		c.kill('SIGTERM')
		setTimeout(() => c.kill('SIGKILL'), 20000)
	})
}

async function restartProvider() {
	stopping = true
	await stopProvider()
	stopping = false
	startProvider()
}

function docker(args) {
	return new Promise((resolve) => {
		execFile('docker', args, { timeout: 10000 }, (error, stdout, stderr) =>
			resolve({ ok: !error, out: String(stdout || stderr || error?.message || '') }),
		)
	})
}

// Pull the orb image early: it is several GB, and a spawn must finish in 5 minutes.
let imageState = 'checking'
async function pullImage() {
	for (;;) {
		if ((await docker(['info'])).ok) break
		await new Promise((r) => setTimeout(r, 2000))
	}
	if ((await docker(['image', 'inspect', ORB_IMAGE])).ok) {
		imageState = 'ready'
		return
	}
	imageState = 'downloading'
	log(`Downloading ${ORB_IMAGE}`)
	execFile('docker', ['pull', '--quiet', ORB_IMAGE], (error, stdout, stderr) => {
		imageState = error ? 'download failed' : 'ready'
		log(error ? `Orb image download failed: ${stderr}` : 'Orb image ready')
		if (error) setTimeout(pullImage, 60000)
	})
}

const esc = (s) =>
	String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

async function page(message) {
	const token = readToken()
	const ps = await docker(['ps', '--all', '--filter', 'name=^amp-', '--format', '{{.Names}}\t{{.State}}\t{{.Status}}'])
	const orbs = ps.ok ? ps.out.trim().split('\n').filter(Boolean).map((l) => l.split('\t')) : []
	const state = !token ? 'Waiting for a token' : child ? 'Connected to Amp' : 'Restarting'
	const dot = !token ? '#d97706' : child ? '#16a34a' : '#dc2626'
	return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Amp Orb Provider</title><style>
body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#111;background:#fafafa}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px}
.card{background:#fff;border:1px solid #e5e5e5;border-radius:10px;padding:16px 20px}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px;background:${dot}}
input[type=password]{width:100%;box-sizing:border-box;padding:8px;border:1px solid #ccc;border-radius:6px;font:inherit}
button{margin-top:10px;padding:7px 14px;border-radius:6px;border:1px solid #111;background:#111;color:#fff;font:inherit;cursor:pointer}
button.secondary{background:#fff;color:#111}
table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid #eee}
pre{background:#111;color:#ddd;padding:12px;border-radius:8px;overflow:auto;max-height:340px;font-size:12px}
.msg{background:#ecfdf5;border:1px solid #a7f3d0;padding:8px 12px;border-radius:6px}.muted{color:#666}
</style></head><body>
<h1>Amp Orb Provider</h1><p class="muted">Runs Amp orbs on this Umbrel.</p>
${message ? `<p class="msg">${esc(message)}</p>` : ''}
<div class="card"><span class="dot"></span><b>${state}</b>
<div class="muted">Orb image: ${esc(imageState)} · Each orb: ${esc(process.env.ORB_CPUS)} CPUs, ${esc(process.env.ORB_MEMORY)} memory</div></div>
<h2>Provider token</h2><div class="card">
<p>${token ? 'A token is saved. Paste a new one to replace it.' : 'In Amp, open <a href="https://ampcode.com/settings/orbs" target="_blank" rel="noreferrer">Settings → Orbs</a>, click <b>Add Provider</b>, and paste the <code>aop_live_…</code> token here.'}</p>
<form method="post" action="/token"><input type="password" name="token" autocomplete="off" placeholder="aop_live_…" required><button>Save token</button></form>
${token ? '<form method="post" action="/token/delete"><button class="secondary">Remove token and disconnect</button></form>' : ''}
</div>
<h2>Orbs</h2><div class="card">${
		orbs.length
			? `<table><tr><th>Orb</th><th>State</th><th>Status</th></tr>${orbs.map((o) => `<tr><td>${esc(o[0])}</td><td>${esc(o[1])}</td><td>${esc(o[2])}</td></tr>`).join('')}</table>`
			: '<span class="muted">No orbs yet. Start an Amp thread and choose this provider under Self-Hosted in the Orb picker.</span>'
	}</div>
<h2>Log</h2><pre>${esc(logs.slice(-120).join('\n')) || 'No output yet.'}</pre>
</body></html>`
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		let body = ''
		req.on('data', (c) => {
			body += c
			if (body.length > 10000) reject(new Error('too large'))
		})
		req.on('end', () => resolve(new URLSearchParams(body)))
	})
}

const server = createServer(async (req, res) => {
	const send = async (message, status = 200) => {
		res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
		res.end(await page(message))
	}
	try {
		if (req.method === 'GET') return await send()
		if (req.method !== 'POST') return send('Not found', 404)
		// Reject cross-site form posts.
		if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send('Refused', 403)
		const path = req.url.replace(/\/+$/, '')
		if (path === '/token') {
			const token = ((await readBody(req)).get('token') || '').trim()
			if (!/^aop_[A-Za-z0-9_\-]{10,400}$/.test(token)) return send('That does not look like an aop_ provider token.', 400)
			writeFileSync(TOKEN_FILE, token + '\n', { mode: 0o600 })
			log('Token saved')
			await restartProvider()
			return send('Token saved. The provider is connecting to Amp.')
		}
		if (path === '/token/delete') {
			rmSync(TOKEN_FILE, { force: true })
			log('Token removed')
			await restartProvider()
			return send('Token removed. The provider is disconnected.')
		}
		return send('Not found', 404)
	} catch (error) {
		log(error.stack || error)
		return send('Something went wrong; see the log below.', 500)
	}
})

async function shutdown() {
	stopping = true
	await stopProvider()
	server.close()
	process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

server.listen(8080, () => log('Status page listening on 8080'))
pullImage()
startProvider()
