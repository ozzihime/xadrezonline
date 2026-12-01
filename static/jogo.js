"use strict";
const idJogo = location.pathname.split("/").filter(Boolean).pop();
const CHAVE = "xadrez-online-token-" + idJogo;
const GLIFOS = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟\uFE0E" };
const NOMES = { w: "Brancas", b: "Pretas" };
const $ = (id) => document.getElementById(id);

let token = "";
try { token = localStorage.getItem(CHAVE) || ""; } catch (e) {}
let estado = null, versao = 0, selecionada = null, ocupado = false, tentouEntrar = false, parado = false;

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

async function atualizar(forcar) {
  if (ocupado || parado) return;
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
  aplicar(r.dados);
  if (!estado.voce && estado.vaga_livre && !tentouEntrar) {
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
  estado = e;
  versao = e.versao;
  selecionada = null;
  desenhar();
}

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
      if (p) {
        const s = document.createElement("span");
        s.className = "peca " + (p === p.toUpperCase() ? "branca" : "preta");
        s.textContent = GLIFOS[p.toLowerCase()];
        d.appendChild(s);
      }
      tab.appendChild(d);
    }
  }
  desenharInfo();
}

function desenharInfo() {
  const e = estado;
  const baixo = e.voce === "b" ? "b" : "w";
  const cima = baixo === "w" ? "b" : "w";
  for (const [id, cor] of [["topo", cima], ["base", baixo]]) {
    const el = $(id);
    el.textContent = NOMES[cor] + (e.voce === cor ? " (você)" : "");
    el.classList.toggle("ativo", !e.fim && !e.vaga_livre && e.vez === cor);
  }

  const st = $("status");
  st.className = "status";
  if (e.fim) { st.textContent = e.fim.texto; st.classList.add("fim"); }
  else if (e.vaga_livre) st.textContent = e.voce ? "Aguardando seu amigo entrar…" : "Entrando na partida…";
  else if (!e.voce) st.textContent = "Assistindo — vez das " + NOMES[e.vez];
  else if (e.vez === e.voce) {
    st.textContent = e.xeque ? "Sua vez — você está em xeque!" : "Sua vez";
    st.classList.add("vez");
  } else st.textContent = "Vez do adversário";

  const esperando = e.vaga_livre && e.voce === "w";
  $("convite").classList.toggle("oculto", !esperando);
  if (esperando) $("link").value = location.origin + "/g/" + idJogo;
  $("desistir").classList.toggle("oculto", !(e.voce && !e.fim && !e.vaga_livre));
  $("nova").classList.toggle("oculto", !e.fim);
}

$("tabuleiro").addEventListener("click", (ev) => {
  const casa = ev.target.closest(".casa");
  if (!casa || !estado || ocupado) return;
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
  for (const t of ["q", "r", "b", "n"]) {
    const b = document.createElement("button");
    b.textContent = GLIFOS[t];
    b.addEventListener("click", () => { $("promocao").classList.add("oculto"); enviarLance(de, para, t); });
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
