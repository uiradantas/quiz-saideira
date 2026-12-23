// Quiz da Saideira 2026 — backend (Google Apps Script, Web App: executar como "Eu", acesso "Qualquer pessoa").
// Guarda tudo nas propriedades do script. O site (GitHub Pages) chama este Web App.

const P = PropertiesService.getScriptProperties();
const CACHE = CacheService.getScriptCache();
const LETRAS = ['A', 'B', 'C', 'D', 'E'];
const OK_STATUS = ['lobby', 'question', 'reveal', 'final'];
const GRACA_MS = 2500;

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
let TODAS_ = null; // leitura única das propriedades por requisição
function todas_() { if (!TODAS_) TODAS_ = P.getProperties(); return TODAS_; }
function get_(k, d) { const v = todas_()[k]; return v ? JSON.parse(v) : d; }
function put_(k, v) { const s = JSON.stringify(v); P.setProperty(k, s); todas_()[k] = s; }
function del_(k) { P.deleteProperty(k); delete todas_()[k]; }
function rid_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 16); }
function hash_(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)); }
function clip_(s, n) { return String(s == null ? '' : s).trim().replace(/\s+/g, ' ').slice(0, n); }

// ---------- perguntas ----------
function perguntas_() {
  let ids = get_('qids', null);
  if (!ids) { semear_(); ids = get_('qids', []); }
  return ids.map(id => get_('q_' + id, null)).filter(Boolean);
}
function semear_() {
  const ids = [];
  SEED.forEach(q => { put_('q_' + q.id, q); ids.push(q.id); });
  put_('qids', ids);
  put_('nextId', 100);
}
function ordem_(qs) {
  const des = qs.filter(q => q.id === 'D');
  const normais = qs.filter(q => q.id !== 'D');
  const temas = [];
  normais.forEach(q => { if (temas.indexOf(q.theme) < 0) temas.push(q.theme); });
  const filas = temas.map(t => normais.filter(q => q.theme === t));
  const res = [];
  let resta = true;
  while (resta) {
    resta = false;
    filas.forEach(f => { if (f.length) { res.push(f.shift()); resta = true; } });
  }
  return res.concat(des);
}

// ---------- estado ----------
function estado_() { return get_('st', { phase: 'lobby', qid: null, startedAt: 0, dur: 60 }); }
function grupos_() { return get_('groups', {}); }
function respostas_(qid) { return get_('a_' + qid, {}); }

function pontosPergunta_(q, ans) {
  // certa = 1 ponto. 2 pontos só pra alternativa errada que seja a (ou uma das) mais votada(s).
  const cont = {}; LETRAS.forEach(l => cont[l] = 0);
  Object.keys(ans).forEach(g => { if (cont[ans[g]] !== undefined) cont[ans[g]]++; });
  let max = 0; LETRAS.forEach(l => { if (cont[l] > max) max = cont[l]; });
  const topo = max > 0 ? LETRAS.filter(l => cont[l] === max) : [];
  const pts = {};
  Object.keys(ans).forEach(g => {
    const o = ans[g];
    if (q.correct && o === q.correct) pts[g] = 1;
    else if (topo.indexOf(o) >= 0 && o !== q.correct) pts[g] = 2;
    else pts[g] = 0;
  });
  return { cont: cont, topo: topo, pts: pts };
}

function placar_(qs, st) {
  const ordem = ordem_(qs);
  const idx = ordem.findIndex(q => q.id === st.qid);
  const gs = grupos_();
  const tot = {}; Object.keys(gs).forEach(g => tot[g] = 0);
  ordem.forEach((q, i) => {
    if (q.id === 'D') return;
    const contar = st.phase === 'final' || i < idx || (i === idx && st.phase === 'reveal');
    if (!contar) return;
    const r = pontosPergunta_(q, respostas_(q.id));
    Object.keys(r.pts).forEach(g => { if (tot[g] !== undefined) tot[g] += r.pts[g]; });
  });
  const adj = get_('adj', {});
  Object.keys(adj).forEach(g => { if (tot[g] !== undefined) tot[g] += adj[g]; });
  return tot;
}

function ranking_(qs, st) {
  const gs = grupos_(); const tot = placar_(qs, st);
  const tb = respostas_('D'); const real = get_('tbReal', null);
  const dist = g => (real === null || tb[g] === undefined) ? Infinity : Math.abs(Number(tb[g]) - real);
  return Object.keys(gs).map(g => ({ id: g, name: gs[g].name, members: gs[g].members, points: tot[g] || 0, tb: tb[g] === undefined ? null : tb[g] }))
    .sort((a, b) => b.points - a.points || dist(a.id) - dist(b.id) || a.name.localeCompare(b.name, 'pt'));
}

// ---------- leitura pública ----------
function doGet(e) {
  try {
    const p = e.parameter || {};
    if (p.adm) return out_(admEstado_(p.adm));
    return out_(publico_(p.gid, p.tok));
  } catch (err) { return out_({ erro: String(err) }); }
}

function publico_(gid, tok) {
  const qs = perguntas_(); const st = estado_(); const ordem = ordem_(qs);
  const idx = ordem.findIndex(q => q.id === st.qid);
  const q = idx >= 0 ? ordem[idx] : null;
  const gs = grupos_();
  const res = { now: Date.now(), phase: st.phase, startedAt: st.startedAt, dur: st.dur, num: idx + 1, total: ordem.filter(x => x.id !== 'D').length, groupsCount: Object.keys(gs).length };
  if (q && (st.phase === 'question' || st.phase === 'reveal')) {
    const ans = respostas_(q.id);
    res.q = { id: q.id, theme: q.theme, text: q.text, options: q.options || null, tiebreak: q.id === 'D' };
    res.answered = Object.keys(ans).filter(g => gs[g]).length;
    if (st.phase === 'reveal' && q.id !== 'D') {
      const r = pontosPergunta_(q, ans);
      res.reveal = { correct: q.correct || null, counts: r.cont, top: r.topo, pts: r.pts };
    }
    if (gid && gs[gid] && gs[gid].token === tok) res.mine = ans[gid] === undefined ? null : ans[gid];
  }
  if (st.phase === 'reveal' || st.phase === 'final' || st.phase === 'lobby') {
    res.ranking = ranking_(qs, st).map(r => ({ id: r.id, name: r.name, points: r.points }));
  }
  if (st.phase === 'final') res.draw = get_('draw', null);
  if (gid && gs[gid] && gs[gid].token === tok) {
    res.me = { id: gid, name: gs[gid].name, members: gs[gid].members, total: placar_(qs, st)[gid] || 0 };
  } else if (gid) res.me = null;
  return res;
}

// ---------- escrita ----------
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const b = JSON.parse(e.postData.contents || '{}');
    const f = b.op;
    if (f === 'criarGrupo') return out_(criarGrupo_(b));
    if (f === 'responder') return out_(responder_(b));
    if (f === 'senhaExiste') return out_({ existe: !!get_('admin', null) });
    if (f === 'criarSenha') return out_(criarSenha_(b));
    if (f === 'login') return out_(login_(b));
    if (!sessao_(b.adm)) return out_({ erro: 'sessao' });
    return out_(admin_(f, b));
  } catch (err) {
    return out_({ erro: String(err) });
  } finally { lock.releaseLock(); }
}

function criarGrupo_(b) {
  const name = clip_(b.name, 40);
  const members = String(b.members || '').split(/[\n,;]+/).map(s => clip_(s, 40)).filter(Boolean).slice(0, 12);
  if (name.length < 2) return { erro: 'Dá um nome pro grupo.' };
  if (!members.length) return { erro: 'Coloca pelo menos um participante.' };
  const gs = grupos_();
  if (Object.keys(gs).some(g => gs[g].name.toLowerCase() === name.toLowerCase())) return { erro: 'Já existe um grupo com esse nome.' };
  if (Object.keys(gs).length >= 30) return { erro: 'Limite de grupos atingido.' };
  const id = rid_(); const token = rid_() + rid_();
  gs[id] = { id: id, name: name, members: members, token: token };
  put_('groups', gs);
  return { ok: true, id: id, tok: token };
}

function responder_(b) {
  const gs = grupos_(); const g = gs[b.gid];
  if (!g || g.token !== b.tok) return { erro: 'grupo' };
  const st = estado_();
  if (st.phase !== 'question' || st.qid !== b.qid) return { erro: 'fechada' };
  if (Date.now() > st.startedAt + st.dur * 1000 + GRACA_MS) return { erro: 'tempo' };
  let v;
  if (st.qid === 'D') {
    v = Number(String(b.value).replace(/\D/g, ''));
    if (!isFinite(v) || String(b.value).replace(/\D/g, '') === '') return { erro: 'numero' };
  } else {
    v = String(b.value);
    if (LETRAS.indexOf(v) < 0) return { erro: 'opcao' };
  }
  const ans = respostas_(st.qid); ans[b.gid] = v; put_('a_' + st.qid, ans);
  return { ok: true, value: v };
}

// ---------- admin ----------
function criarSenha_(b) {
  if (get_('admin', null)) return { erro: 'Senha já criada.' };
  const s = String(b.senha || '');
  if (s.length < 4) return { erro: 'Senha muito curta (mínimo 4).' };
  const salt = rid_();
  put_('admin', { salt: salt, hash: hash_(salt + s) });
  return login_(b);
}
function login_(b) {
  const a = get_('admin', null);
  if (!a) return { erro: 'Crie a senha primeiro.' };
  if (hash_(a.salt + String(b.senha || '')) !== a.hash) return { erro: 'Senha errada.' };
  const t = rid_() + rid_();
  CACHE.put('s_' + t, '1', 21600);
  return { ok: true, adm: t };
}
function sessao_(t) { return t && CACHE.get('s_' + t) === '1'; }

function admEstado_(t) {
  if (!sessao_(t)) return { erro: 'sessao' };
  const qs = perguntas_(); const st = estado_(); const ordem = ordem_(qs); const gs = grupos_();
  const idx = ordem.findIndex(q => q.id === st.qid);
  const q = idx >= 0 ? ordem[idx] : null;
  const ans = q ? respostas_(q.id) : {};
  const tot = placar_(qs, st);
  return {
    now: Date.now(), st: st, num: idx + 1, total: ordem.filter(x => x.id !== 'D').length,
    q: q, answers: ans, calc: q && q.id !== 'D' ? pontosPergunta_(q, ans) : null,
    groups: Object.keys(gs).map(g => ({ id: g, name: gs[g].name, members: gs[g].members, total: tot[g] || 0, adj: (get_('adj', {})[g] || 0) })),
    ordem: ordem.map(x => x.id), perguntas: qs, tbReal: get_('tbReal', null),
    ranking: ranking_(qs, st), draw: get_('draw', null), defDur: get_('defDur', 60),
  };
}

function admin_(f, b) {
  const qs = perguntas_(); const ordem = ordem_(qs); const st = estado_();
  const idx = ordem.findIndex(q => q.id === st.qid);
  const ir = (i, fase) => {
    const alvo = ordem[i];
    if (!alvo) return { erro: 'Sem pergunta nessa posição.' };
    put_('st', { phase: fase, qid: alvo.id, startedAt: Date.now(), dur: get_('defDur', 60) });
    return { ok: true };
  };
  switch (f) {
    case 'comecar': return ir(0, 'question');
    case 'proxima': return idx + 1 < ordem.length ? ir(idx + 1, 'question') : { erro: 'Era a última. Vai pro resultado final.' };
    case 'voltar': return idx > 0 ? ir(idx - 1, 'question') : { erro: 'Já está na primeira.' };
    case 'reabrir': return idx >= 0 ? ir(idx, 'question') : { erro: 'Nenhuma pergunta.' };
    case 'encerrar': { if (st.phase !== 'question') return { erro: 'Nenhuma pergunta aberta.' }; st.phase = 'reveal'; put_('st', st); return { ok: true }; }
    case 'final': { st.phase = 'final'; put_('st', st); return { ok: true }; }
    case 'lobby': { put_('st', { phase: 'lobby', qid: null, startedAt: 0, dur: get_('defDur', 60) }); return { ok: true }; }
    case 'duracao': { const d = Number(b.dur); if ([20, 30, 45, 60, 90, 120].indexOf(d) < 0) return { erro: 'duracao' }; put_('defDur', d); return { ok: true }; }
    case 'certa': {
      const q = get_('q_' + b.qid, null); if (!q || q.id === 'D') return { erro: 'pergunta' };
      q.correct = LETRAS.indexOf(b.letra) >= 0 ? b.letra : null; put_('q_' + q.id, q); return { ok: true };
    }
    case 'ajuste': { const a = get_('adj', {}); a[b.gid] = (a[b.gid] || 0) + (Number(b.delta) > 0 ? 1 : -1); put_('adj', a); return { ok: true }; }
    case 'tbReal': { const v = String(b.value).replace(/\D/g, ''); put_('tbReal', v === '' ? null : Number(v)); return { ok: true }; }
    case 'criarGrupo': return criarGrupo_(b);
    case 'editarGrupo': {
      const gs = grupos_(); const g = gs[b.gid]; if (!g) return { erro: 'grupo' };
      const name = clip_(b.name, 40); if (name.length < 2) return { erro: 'nome' };
      g.name = name; g.members = String(b.members || '').split(/[\n,;]+/).map(s => clip_(s, 40)).filter(Boolean).slice(0, 12);
      put_('groups', gs); return { ok: true };
    }
    case 'apagarGrupo': { const gs = grupos_(); delete gs[b.gid]; put_('groups', gs); return { ok: true }; }
    case 'linkGrupo': { const gs = grupos_(); const g = gs[b.gid]; return g ? { ok: true, gid: g.id, tok: g.token } : { erro: 'grupo' }; }
    case 'sortear': {
      const rk = ranking_(qs, st).reverse();
      const lista = [];
      rk.forEach(r => {
        const m = r.members.slice();
        for (let i = m.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = m[i]; m[i] = m[j]; m[j] = t; }
        m.forEach(n => lista.push({ name: n, group: r.name }));
      });
      put_('draw', lista); return { ok: true };
    }
    case 'zerar': {
      Object.keys(todas_()).forEach(k => { if (k.indexOf('a_') === 0) del_(k); });
      ['adj', 'draw', 'tbReal'].forEach(del_);
      if (!b.manterGrupos) del_('groups');
      put_('st', { phase: 'lobby', qid: null, startedAt: 0, dur: get_('defDur', 60) });
      return { ok: true };
    }
    case 'salvarPergunta': return salvarPergunta_(b.q);
    case 'apagarPergunta': {
      if (b.id === 'D') return { erro: 'O desempate não pode ser apagado.' };
      if (st.phase === 'question' && st.qid === b.id) return { erro: 'Essa pergunta está na tela agora.' };
      const ids = get_('qids', []).filter(x => x !== b.id); put_('qids', ids); del_('q_' + b.id); return { ok: true };
    }
    case 'moverPergunta': {
      const ids = get_('qids', []); const i = ids.indexOf(b.id); const j = i + (b.dir > 0 ? 1 : -1);
      if (i < 0 || j < 0 || j >= ids.length || ids[j] === 'D' || b.id === 'D') return { erro: 'Não dá pra mover.' };
      ids[i] = ids[j]; ids[j] = b.id; put_('qids', ids); return { ok: true };
    }
  }
  return { erro: 'op' };
}

function salvarPergunta_(q) {
  if (!q) return { erro: 'pergunta' };
  const text = clip_(q.text, 300);
  if (text.length < 3) return { erro: 'Escreve a pergunta.' };
  if (q.id === 'D') { const d = get_('q_D', {}); d.text = text; put_('q_D', d); return { ok: true }; }
  const theme = clip_(q.theme, 40) || 'Geral';
  const options = (q.options || []).map(o => clip_(o, 140));
  if (options.length !== 5 || options.some(o => !o)) return { erro: 'Preenche as 5 alternativas.' };
  const correct = LETRAS.indexOf(q.correct) >= 0 ? q.correct : null;
  let id = q.id;
  const ids = get_('qids', []);
  if (!id) {
    id = get_('nextId', 100); put_('nextId', id + 1);
    const pos = ids.indexOf('D'); ids.splice(pos < 0 ? ids.length : pos, 0, id); put_('qids', ids);
  } else if (!get_('q_' + id, null)) return { erro: 'pergunta não existe' };
  put_('q_' + id, { id: id, theme: theme, text: text, options: options, correct: correct });
  return { ok: true, id: id };
}

// ---------- perguntas iniciais ----------
const SEED = [
{"id":1,"theme":"Perrengues de Set","text":"O ator principal acordou com uma diarreia daquelas e não vai poder ir pro set. Quem tem que resolver?","options":["O diretor de fotografia, que muda a luz pra gravar sem ele","A produção, junto com o 1º assistente de direção, remontando a ordem do dia","O assistente de câmera, que leva um Imosec","A locadora, que manda um ator reserva junto com o kit","O próprio ator, por vídeo-chamada do banheiro"],"correct":"B"},
{"id":2,"theme":"Perrengues de Set","text":"O set não tem video assist, tem só 2 monitores, e o sinal de um deles caiu. Qual é o certo a se fazer?","options":["Seguir a cena e dar graças a Deus, porque caiu justamente o monitor do cliente","Todo mundo se amontoar no monitorzinho de 5 polegadas da câmera","Botar a culpa no assistente de câmera, porque ele é um babaca","Botar a culpa na locadora, porque a culpa é sempre da locadora","Parar 2 minutos, checar cabo, bateria e transmissor e, se não resolver, ligar pra locadora"],"correct":"E"},
{"id":3,"theme":"Perrengues de Set","text":"O cliente olha o monitor e diz: “depois a gente resolve na pós”. Isso quer dizer que:","options":["O problema foi resolvido","O problema foi transferido pro editor, que vai virar a noite","A pós tem um botão mágico de “consertar”","O cliente vai pagar a mais pela pós","Ninguém nunca mais vai falar disso"],"correct":"B"},
{"id":4,"theme":"Perrengues de Set","text":"Acabou a gaffer tape no meio da diária. Qual é a saída certa?","options":["Fita crepe, que é quase a mesma coisa","Silver tape, que segura até avião","Durex, que deu pra hoje","Esparadrapo da caixa de primeiros socorros","Ligar pra Salva: chamou, salvou"],"correct":"E"},
{"id":5,"theme":"Perrengues de Set","text":"Quem é que grita “silêncio no set!”?","options":["O diretor","O técnico de som","O 1º assistente de direção","O produtor","O cara do catering, que tá cansado de ser interrompido"],"correct":"C"},
{"id":6,"theme":"Perrengues de Set","text":"Onde é PROIBIDO deixar o cafezinho no set?","options":["Na mesa do catering","Na mão","Em cima do case da câmera ou do monitor","No chão, longe dos cabos","Na mão do produtor"],"correct":"C"},
{"id":7,"theme":"Técnica","text":"Uma lente 24mm numa Canon C70, que tem sensor Super 35, enquadra mais ou menos como qual lente numa câmera full frame?","options":["16mm","24mm, lente é lente","35mm","50mm","85mm"],"correct":"C"},
{"id":8,"theme":"Técnica","text":"Gravando a 24 quadros por segundo, pela regra dos 180°, o obturador fica em:","options":["1/24","1/48","1/100","1/200","1/1000, pra ficar bem nítido"],"correct":"B"},
{"id":9,"theme":"Técnica","text":"O cliente quer um slow motion 4 vezes mais lento numa timeline de 24p. A câmera tem que gravar a quantos quadros por segundo?","options":["30","48","60","Por volta de 96 (na prática, 100 ou 120)","24 mesmo, e estica na pós"],"correct":"D"},
{"id":10,"theme":"Técnica","text":"Na gravação de diálogo, os picos de áudio devem ficar mais ou menos em:","options":["0 dB, no talo","Entre -12 e -6 dB","Por volta de -30 dB","Por volta de -60 dB","Tanto faz, o editor sobe depois"],"correct":"B"},
{"id":11,"theme":"Cinema","text":"No Oscar de 2017, leram o envelope errado e anunciaram o filme errado. Quem tinha ganhado de verdade?","options":["La La Land","Moonlight","A Chegada","Lion","O estagiário que trocou o envelope"],"correct":"B"},
{"id":12,"theme":"Cinema","text":"Em qual localização do Ceará foi gravado “Motel Destino”, do Karim Aïnouz?","options":["Canoa Quebrada","Caucaia","Beberibe","Aquiraz","Num motel da BR, mas ninguém da equipe assume que já conhecia"],"correct":"C"},
{"id":13,"theme":"Cinema","text":"Qual destas frases icônicas é de “O Agente Secreto”?","options":["“Se for, vá na paz”","“Pede pra sair!”","“Não sei, só sei que foi assim”","“É casado? Curte a companhia de mulheres?”","“Meu nome agora é Zé Pequeno”"],"correct":"D"},
{"id":14,"theme":"Cinema","text":"Em “Estômago”, de Marcos Jorge, qual comida do Nonato conquista a Íria?","options":["Coxinha","Pastel de feira","Macarrão à putanesca","Pão com mortadela","O almoço do set, que atrasou"],"correct":"A"},
{"id":15,"theme":"Cinema","text":"Qual foi o primeiro filme a concorrer PELO BRASIL ao Oscar de Melhor Filme Internacional?","options":["Orfeu Negro, de Marcel Camus","O Quatrilho, de Fábio Barreto","Central do Brasil, de Walter Salles","Ainda Estou Aqui, de Walter Salles","O Pagador de Promessas, de Anselmo Duarte"],"correct":"E"},
{"id":16,"theme":"Salva por Dentro","text":"Quantas vezes a moto antiga do Henrique ficou no prego em 2026?","options":["Nenhuma, ele repassou prum troxa e comprou uma nova, que é o certo a se fazer","De 1 a 3","De 4 a 7","De 8 a 15","Mais de 15, a moto é mais da oficina que dele"],"correct":null},
{"id":17,"theme":"Salva por Dentro","text":"Quantos pedidos a Salva fechou em 2026?","options":["Menos de 1.000","Entre 1.000 e 2.000","Entre 2.000 e 3.000","Entre 3.000 e 4.000","Mais de 4.000"],"correct":null},
{"id":18,"theme":"Salva por Dentro","text":"Quantos passos o Uirá dá durante uma ligação de 10 minutos?","options":["Menos de 100, fica parado","Entre 100 e 300","Entre 300 e 600","Entre 600 e 1.000","Mais de 1.000, já conta como cardio"],"correct":null},
{"id":19,"theme":"Salva por Dentro","text":"O Gustavo é viciado em churros. Qual é o valor máximo justo, pra ele, por um churros?","options":["No máximo o valor de um Big Big","O troco da passagem de ônibus dele","O preço de uma tapioca na Beira-Mar","Uma diária de Nucleus M na Salva","Uma parcela da FX3"],"correct":"C"},
{"id":20,"theme":"Salva por Dentro","text":"POV: você é cliente e está há 3 meses com uma fatura de pedido vencida na Salva. A próxima frase que você vai ouvir do Arthur é:","options":["“E o Pix?”","“Vou passar pro jurídico.”","Um áudio de 4 minutos sem dizer nada","“Bora se alimpar.”","“Chama que a Salva cobra.”"],"correct":"D"},
{"id":21,"theme":"Rua Zero por Dentro","text":"O almoço vai atrasar. Qual é a melhor forma de comunicar pra equipe?","options":["Perguntar se o pessoal tá com fome","Pedir pra atrasar um pouco","Ficar caladinho e esperar alguém reclamar","Colocar os talheres na mesa e fingir que já tá servindo","Anunciar “só mais um take” e sair andando"],"correct":"D"},
{"id":22,"theme":"Rua Zero por Dentro","text":"Na reunião, o cliente fala que quer algo “PAH”. O que ele quer dizer?","options":["Quer algo impactante","Nem ele sabe o que é","Quer uma campanha de 100k pagando 10k","A referência é brega","Quer a logo maior"],"correct":"C"},
{"id":23,"theme":"Rua Zero por Dentro","text":"A Bruna não sorriu nos primeiros 30 minutos de set. O que isso significa?","options":["O café da manhã ainda não chegou","Abriram o monitor e ela viu algo que não gostou","O cliente trouxe mais 3 pessoas da agência","O dia do Luiz vai ser horrível","Nada, é só a cara de concentrada"],"correct":"D"},
{"id":24,"theme":"Rua Zero por Dentro","text":"Quem é o galã dos sets da Rua?","options":["Gustavo Pedrosa","Federico Mantione","Lucas Sabino","Luiz Mendes","Felipe Pinto e Jean Tubarão, em empate técnico"],"correct":"B"},
{"id":25,"theme":"Rua Zero por Dentro","text":"Qual é o item amaldiçoado dos sets da Rua Zero?","options":["A lente 18-35","O cabo laranja (tether)","A máquina de café","A V-mount do Felipe","O cartão cinza do Luiz (ele não sabe onde tá)"],"correct":"B"},
{"id": 26, "theme": "Arte, Figurino e Maquiagem", "text": "ARTE: Num comercial de cerveja, o que a produção de objetos costuma usar para o copo parecer sempre gelado?", "options": ["Gelo seco dentro do copo", "Mistura de glicerina com água borrifada por fora", "Verniz automotivo", "Álcool em gel espalhado no copo", "Nada, a gente fica bebendo cerveja gelada e o cliente paga"], "correct": "B"},
{"id": 27, "theme": "Arte, Figurino e Maquiagem", "text": "FIGURINO: O ator derrubou café na blusa e a câmera roda em 5 minutos. O que a figurinista faz?", "options": ["Esfrega com água quente e torce para secar", "Vira a blusa do avesso", "Pega a blusa reserva igual, que já estava passada na arara", "Pede para a pós apagar a mancha", "Derruba café na blusa de todo o elenco e diz que é conceito"], "correct": "C"},
{"id": 28, "theme": "Arte, Figurino e Maquiagem", "text": "MAQUIAGEM: O cliente pede uma pele \"bem natural, como se estivesse sem nada\". O que a maquiadora faz?", "options": ["Lava o rosto do ator e libera", "Passa base de alta cobertura no rosto todo", "Passa só pó e deixa o resto para a pós", "Prepara a pele, corrige só onde precisa e usa camadas finas", "Não passa nada, e o cliente responde: \"amei, mas dá pra tirar um pouquinho?\""], "correct": "D"},
{"id":"D","theme":"Desempate","text":"Quantas diárias somou o equipamento mais alugado da Salva em 2026?","options":null,"correct":null}
];
