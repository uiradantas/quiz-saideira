// Endereço do Apps Script (Web App). Trocar aqui se o script for reimplantado com outro endereço.
export const API = 'https://script.google.com/macros/s/AKfycbzdIIIZrFmamDa9QePx4SZhWC269MvbNoaB6-5KPkG0Fkrhqzepm0PCIJUmN3HrLMC5lQ/exec';
export const LETRAS = ['A', 'B', 'C', 'D', 'E'];
export const $ = (s, r = document) => r.querySelector(s);
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const pts = n => `${n} ${Math.abs(n) === 1 ? 'ponto' : 'pontos'}`;

const mem = {};
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { mem[k] = v; } },
  del(k) { try { localStorage.removeItem(k); } catch { delete mem[k]; } },
};

let offset = 0;
export const agora = () => Date.now() + offset;

async function comTempo(p, ms = 15000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { return await p(c.signal); } finally { clearTimeout(t); }
}

export async function ler(params = {}) {
  const q = new URLSearchParams({ ...params, _: Date.now() });
  const ida = Date.now();
  const r = await comTempo(s => fetch(`${API}?${q}`, { signal: s }));
  const d = await r.json();
  if (d.now) offset = d.now - (ida + Date.now()) / 2;
  return d;
}

export async function enviar(body) {
  const r = await comTempo(s => fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: s }), 30000);
  return r.json();
}

export function toast(msg) {
  let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.append(el); }
  el.textContent = msg; el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => el.hidden = true, 3500);
}

// laço de leitura: chama fn a cada `ms`, sem sobrepor chamadas
export function laco(fn, ms = 2000) {
  let rodando = false;
  const tick = async () => { if (rodando) return; rodando = true; try { await fn(); } catch (e) { /* rede instável: tenta de novo */ } rodando = false; };
  tick(); return setInterval(tick, ms);
}

export function restante(st) {
  if (!st || !st.startedAt) return 0;
  return Math.max(0, Math.ceil((st.startedAt + st.dur * 1000 - agora()) / 1000));
}
