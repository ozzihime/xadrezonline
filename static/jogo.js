"use strict";
const idJogo = location.pathname.split("/").filter(Boolean).pop();
const CHAVE = "xadrez-online-token-" + idJogo;
const NOMES = { w: "Brancas", b: "Pretas" };
const ATRASO_PRETAS_MS = 700; // pausa antes de mostrar jogadas das Pretas recebidas do adversario
const NS = "http://www.w3.org/2000/svg";
const $ = (id) => document.getElementById(id);

let token = "";
try { token = localStorage.getItem(CHAVE) || ""; } catch (e) {}
let estado = null, versao = 0, selecionada = null;
let ocupado = false, atrasando = false, tentouEntrar = false, parado = false;

/* ---------- som: clique de teclado (gerado no aparelho, sem arquivo) ---------- */
let audio = null;
function prepararAudio() {
  try {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audio = new AC();
    }
    if (audio && audio.state === "suspended") audio.resume();
  } catch (e) {}
}
document.addEventListener("pointerdown", prepararAudio, { passive: true });
document.addEventListener("touchstart", prepararAudio, { passive: true });

function tocarClique() {
  try {
    if (!audio || audio.state !== "running") return;
    const t = audio.currentTime, dur = 0.05;
    const n = Math.floor(audio.sampleRate * dur);
    const buf = audio.createBuffer(1, n, audio.sampleRate);
    const dados = buf.getChannelData(0);
    for (let i = 0; i < n; i++) dados[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
    const ruido = audio.createBufferSource();
    ruido.buffer = buf;
    const filtro = audio.createBiquadFilter();
    filtro.type = "bandpass"; filtro.frequency.value = 2600; filtro.Q.value = 1.2;
    const g1 = audio.createGain();
    g1.gain.setValueAtTime(0.9, t); g1.gain.exponentialRampToValueAtTime(0.001, t + dur);
    ruido.connect(filtro); filtro.connect(g1); g1.connect(audio.destination);
    ruido.start(t);
    const o = audio.createOscillator(), g2 = audio.createGain();
    o.type = "square"; o.frequency.setValueAtTime(180, t);
    g2.gain.setValueAtTime(0.12, t); g2.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    o.connect(g2); g2.connect(audio.destination);
    o.start(t); o.stop(t + 0.05);
  } catch (e) {}
}

/* ---------- comunicacao com o servidor ---------- */
async function api(url, opcoes) {
  const r = await fetch(url, opcoes);
  let dados = {};
  try { dados = await r.json(); } catch (e) {}
  return { ok: r.ok, status: r.status, dados };
}

function post(url, corpo) {
  return api(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.assign({ token }, corpo || {})),
  });
}

// As Pretas acabaram de jogar? (antes era a vez delas, agora e das Brancas)
function jogadaPretaNova(antigo, novo) {
  return !!(antigo && novo.ultimo && antigo.vez === "b" && novo.vez === "w" && antigo.versao !== novo.versao);
}

async function atualizar(forcar) {
  if (ocupado || atrasando || parado) return;
  let r;
  try {
    r = await api(`/api/estado/${idJogo}?token=${encodeURIComponent(token)}&v=${forcar ? 0 : versao}`);
  } catch (e) {
    $("status").textContent = "Sem conexão… tentando de novo";
    return;
  }
  if (r.status === 404) {
    parado = true;
    $("status").textContent = "Partida não encontrada (o link pode estar errado ou expirou).";
    $("nova").classList.remove("oculto");
    return;
  }
  if (r.dados.mudou === false) return;
  const novo = r.dados;
  versao = novo.versao;
  if (jogadaPretaNova(estado, novo)) {
    // pequena pausa antes de mostrar a jogada das Pretas
    atrasando = true;
    setTimeout(() => { atrasando = false; aplicar(novo); }, ATRASO_PRETAS_MS);
    return;
  }
  aplicar(novo);
  if (estado.papel === "espectador" && estado.vaga_livre && !tentouEntrar) {
    tentouEntrar = true;
    const e = await api(`/api/entrar/${idJogo}`, { method: "POST" });
    if (e.ok) {
      token = e.dados.token;
      try { localStorage.setItem(CHAVE, token); } catch (x) {}
      atualizar(true);
    }
  }
}

function aplicar(e) {
  const pretas = jogadaPretaNova(estado, e);
  estado = e;
  versao = e.versao;
  selecionada = null;
  desenhar();
  if (pretas) tocarClique();
}

/* ---------- tabuleiro ---------- */
function lerFen(fen) {
  const mapa = {};
  fen.split(" ")[0].split("/").forEach((linha, i) => {
    let col = 0;
    for (const ch of linha) {
      if (/\d/.test(ch)) col += Number(ch);
      else { mapa["abcdefgh"[col] + (8 - i)] = ch; col++; }
    }
  });
  return mapa;
}

function criarPeca(tipo, cor) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 45 45");
  s.setAttribute("class", "pc " + cor);
  const u = document.createElementNS(NS, "use");
  u.setAttribute("href", "#" + tipo);
  u.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", "#" + tipo);
  s.appendChild(u);
  return s;
}

function desenhar() {
  const pecas = lerFen(estado.fen);
  const inverter = estado.voce === "b";
  const tab = $("tabuleiro");
  tab.innerHTML = "";
  const alvos = selecionada ? estado.lances[selecionada] || [] : [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const linha = inverter ? 7 - r : r;
      const col = inverter ? 7 - c : c;
      const sq = "abcdefgh"[col] + (8 - linha);
      const d = document.createElement("div");
      d.className = "casa " + ((col + linha) % 2 === 0 ? "clara" : "escura");
      d.dataset.sq = sq;
      if (estado.ultimo && estado.ultimo.includes(sq)) d.classList.add("ultimo");
      if (sq === selecionada) d.classList.add("sel");
      if (sq === estado.xeque) d.classList.add("xeque");
      if (alvos.includes(sq)) {
        d.classList.add("alvo");
        if (pecas[sq]) d.classList.add("captura");
      }
      const p = pecas[sq];
      if (p) d.appendChild(criarPeca(p.toUpperCase(), p === p.toUpperCase() ? "w" : "b"));
      tab.appendChild(d);
    }
  }
  desenharInfo();
}

function desenharInfo() {
  const e = estado;
  const aguardandoSorteio = e.papel === "criador" && !e.voce;
  const baixo = e.voce === "b" ? "b" : "w";
  const cima = baixo === "w" ? "b" : "w";
  for (const [id, cor] of [["topo", cima], ["base", baixo]]) {
    const el = $(id);
    if (aguardandoSorteio) el.textContent = id === "base" ? "Você (cor sorteada quando o amigo entrar)" : "Adversário";
    else el.textContent = NOMES[cor] + (e.voce === cor ? " (você)" : "");
    el.classList.toggle("ativo", !e.fim && !e.vaga_livre && e.vez === cor);
  }

  const st = $("status");
  st.className = "status";
  if (e.fim) { st.textContent = e.fim.texto; st.classList.add("fim"); }
  else if (e.vaga_livre) st.textContent = e.papel === "criador" ? "Aguardando seu amigo entrar…" : "Entrando na partida…";
  else if (e.papel === "espectador") st.textContent = "Assistindo — vez das " + NOMES[e.vez];
  else if (e.vez === e.voce) {
    st.textContent = e.xeque ? "Sua vez — você está em xeque!" : "Sua vez";
    st.classList.add("vez");
  } else st.textContent = "Vez do adversário";

  const esperando = e.vaga_livre && e.papel === "criador";
  $("convite").classList.toggle("oculto", !esperando);
  if (esperando) $("link").value = location.origin + "/g/" + idJogo;
  $("dica").classList.toggle("oculto", !(e.papel === "convidado" && !e.fim));
  $("desistir").classList.toggle("oculto", !(e.voce && !e.fim && !e.vaga_livre));
  $("nova").classList.toggle("oculto", !e.fim);
}

$("tabuleiro").addEventListener("click", (ev) => {
  const casa = ev.target.closest(".casa");
  if (!casa || !estado || ocupado || atrasando) return;
  const sq = casa.dataset.sq;
  if (selecionada && (estado.lances[selecionada] || []).includes(sq)) {
    const p = lerFen(estado.fen)[selecionada];
    const promove = p && p.toLowerCase() === "p" && (sq[1] === "8" || sq[1] === "1");
    if (promove) pedirPromocao(selecionada, sq, p === p.toUpperCase());
    else enviarLance(selecionada, sq, "");
    return;
  }
  selecionada = estado.lances[sq] ? (sq === selecionada ? null : sq) : null;
  desenhar();
});

function pedirPromocao(de, para, branca) {
  const caixa = $("opcoesPromocao");
  caixa.innerHTML = "";
  for (const t of ["Q", "R", "B", "N"]) {
    const b = document.createElement("button");
    b.appendChild(criarPeca(t, branca ? "w" : "b"));
    b.addEventListener("click", () => {
      $("promocao").classList.add("oculto");
      enviarLance(de, para, t.toLowerCase());
    });
    caixa.appendChild(b);
  }
  $("promocao").classList.remove("oculto");
}

async function enviarLance(de, para, promocao) {
  ocupado = true;
  try {
    const r = await post(`/api/lance/${idJogo}`, { de, para, promocao });
    if (r.ok) aplicar(r.dados);
    else { $("status").textContent = r.dados.erro || "Erro ao jogar"; setTimeout(() => atualizar(true), 1200); }
  } catch (e) {
    $("status").textContent = "Sem conexão… tente de novo";
  }
  ocupado = false;
}

$("desistir").addEventListener("click", async () => {
  if (!confirm("Tem certeza que deseja desistir?")) return;
  const r = await post(`/api/desistir/${idJogo}`);
  if (r.ok) aplicar(r.dados);
});

function copiarTexto(texto) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(texto);
  const campo = $("link");
  campo.focus(); campo.select(); campo.setSelectionRange(0, 9999);
  document.execCommand("copy");
  return Promise.resolve();
}

$("copiar").addEventListener("click", async () => {
  await copiarTexto($("link").value);
  $("copiar").textContent = "Copiado!";
  setTimeout(() => ($("copiar").textContent = "Copiar link"), 1500);
});

$("whatsapp").addEventListener("click", () => {
  const texto = "Vamos jogar xadrez? Entre na partida: " + $("link").value;
  window.open("https://wa.me/?text=" + encodeURIComponent(texto), "_blank");
});

document.addEventListener("visibilitychange", () => { if (!document.hidden) atualizar(false); });
atualizar(true);
setInterval(() => atualizar(false), 1000);
