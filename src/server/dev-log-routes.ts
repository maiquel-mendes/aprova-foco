import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import {
  clearDevLogs,
  consumeIngestQuota,
  type DevLogEvent,
  type DevLogInput,
  isLoopbackAddress,
  listDevLogs,
  pushDevLog,
  subscribeDevLogs,
} from './dev-log.ts';

/** Rotas dev-only: leitura autenticada (admin), SSE e ingestão limitada. */
export function createDevLogRouter(): Router {
  const router = Router();

  router.get('/', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ events: listDevLogs() });
  });

  router.delete('/', requireAuth, requireRole('admin'), (_req, res) => {
    clearDevLogs();
    res.status(204).end();
  });

  router.get('/stream', requireAuth, requireRole('admin'), (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const send = (event: DevLogEvent) => {
      res.write(`event: log\ndata: ${JSON.stringify(event)}\n\n`);
    };
    for (const event of listDevLogs().slice(-60)) send(event);
    const unsubscribe = subscribeDevLogs(send);
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  router.post('/', (req: Request, res: Response, _next: NextFunction) => {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!consumeIngestQuota(ip)) {
      return res.status(429).json({ error: 'Muitos eventos de log.' });
    }
    const body = req.body as DevLogInput | undefined;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'Evento de log inválido.' });
    }
    if (body.source === 'test' && !isLoopbackAddress(ip)) {
      return res.status(403).json({ error: 'Ingestão de testes permitida apenas em loopback.' });
    }
    const event = pushDevLog({ ...body, source: body.source === 'test' ? 'test' : 'browser' });
    if (!event) return res.status(400).json({ error: 'Mensagem de log inválida.' });
    return res.status(204).end();
  });

  return router;
}

/** Página autocontida (sem build) para acompanhar os eventos em tempo real. */
export const DEV_LOG_PAGE_HTML = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AprovaFoco — Logs de dev</title>
<style>
:root{color-scheme:dark}body{margin:0;background:#0b1120;color:#e2e8f0;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
header{position:sticky;top:0;background:#111827;border-bottom:1px solid #334155;padding:12px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
h1{font-size:14px;margin:0 12px 0 0}button{background:#1e293b;color:#e2e8f0;border:1px solid #475569;border-radius:6px;padding:5px 10px;cursor:pointer}
button.ativo{background:#2563eb;border-color:#3b82f6}#status{margin-left:auto;color:#94a3b8}
main{padding:12px 16px 40px}.linha{display:grid;grid-template-columns:92px 78px 74px 1fr;gap:10px;padding:4px 6px;border-bottom:1px solid #1e293b;white-space:pre-wrap;word-break:break-word}
.linha:hover{background:#131c2e}.ts{color:#64748b}.src{color:#38bdf8}.error{color:#f87171}.warn{color:#fbbf24}.info{color:#a3e635}.debug{color:#94a3b8}
.ctx{color:#64748b;font-size:11px}#lista{display:flex;flex-direction:column-reverse}
</style></head><body>
<header><h1>Logs de dev — tempo real</h1>
<button data-filtro="todos" class="ativo">Todos</button><button data-filtro="error">Erros</button>
<button data-filtro="browser">Browser</button><button data-filtro="backend">Backend</button>
<button data-filtro="test">Testes</button><button id="limpar">Limpar</button><span id="status">conectando…</span></header>
<main><div class="linha"><span class="ts">hora</span><span>origem</span><span>nível</span><span>mensagem</span></div><div id="lista"></div></main>
<script>
const lista=document.getElementById('lista'),status=document.getElementById('status');let filtro='todos';
function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function add(e){if(filtro!=='todos'&&filtro!=='error'&&e.source!==filtro)return;if(filtro==='error'&&e.level!=='error')return;
const div=document.createElement('div');div.className='linha';div.dataset.source=e.source;div.dataset.level=e.level;
div.innerHTML='<span class="ts">'+esc(e.ts.slice(11,23))+'</span><span class="src">'+esc(e.source)+'</span><span class="'+esc(e.level)+'">'+esc(e.level)+'</span><span>'+esc(e.message)+(e.context?'<div class="ctx">'+esc(e.context)+'</div>':'')+'</span>';
lista.appendChild(div);while(lista.childElementCount>400)lista.removeChild(lista.firstChild)}
document.querySelectorAll('[data-filtro]').forEach(b=>b.onclick=()=>{filtro=b.dataset.filtro;document.querySelectorAll('[data-filtro]').forEach(x=>x.classList.toggle('ativo',x===b));lista.innerHTML=''});
document.getElementById('limpar').onclick=async()=>{lista.innerHTML='';await fetch('/api/v1/dev/logs',{method:'DELETE',credentials:'include'})};
const stream=new EventSource('/api/v1/dev/logs/stream');stream.onopen=()=>status.textContent='ao vivo';stream.onerror=()=>status.textContent='reconectando…';stream.addEventListener('log',e=>add(JSON.parse(e.data)));
</script></body></html>`;
