"""Xadrez Online v1.4 - servidor simples (Flask + python-chess + Waitress).

Sem cadastro: cada partida tem um id aleatorio (o link) e um token
secreto por jogador, guardado no navegador de cada um.
"""
import os
import secrets
import socket
import threading
import time

import chess
from flask import Flask, jsonify, request, send_from_directory

VERSAO = "1.4"
PORTA = int(os.environ.get("PORT") or os.environ.get("PORTA") or 5000)
VALIDADE = 24 * 3600  # partidas sem atividade por 24h sao apagadas

BASE = os.path.dirname(os.path.abspath(__file__))
PASTA_ESTATICA = os.path.join(BASE, "static")
app = Flask(__name__, static_folder=PASTA_ESTATICA, static_url_path="/static")

JOGOS = {}
LOCK = threading.Lock()

TEXTOS_FIM = {
    chess.Termination.CHECKMATE: "Xeque-mate",
    chess.Termination.STALEMATE: "Empate por afogamento",
    chess.Termination.INSUFFICIENT_MATERIAL: "Empate por material insuficiente",
    chess.Termination.THREEFOLD_REPETITION: "Empate por repetição de posição",
    chess.Termination.FIVEFOLD_REPETITION: "Empate por repetição de posição",
    chess.Termination.FIFTY_MOVES: "Empate pela regra dos 50 lances",
    chess.Termination.SEVENTYFIVE_MOVES: "Empate pela regra dos 75 lances",
}
NOMES = {"w": "Brancas", "b": "Pretas"}


def _igual(a, b):
    if not a or not b:
        return False
    return secrets.compare_digest(str(a).encode("utf-8"), str(b).encode("utf-8"))


class Jogo:
    def __init__(self, cor_criador):
        self.id = secrets.token_urlsafe(6)
        self.board = chess.Board()
        self.token_criador = secrets.token_urlsafe(16)
        self.token_convidado = None
        # "w", "b" ou None (sorteio: definido quando o convidado entra)
        self.cor_criador = cor_criador
        self.versao = 1
        self.ultimo = None  # [de, para]
        self.fim = None  # {"texto": ..., "vencedor": "w"/"b"/None}
        self.atividade = time.time()

    @property
    def vaga_livre(self):
        return self.token_convidado is None

    def papel_do_token(self, token):
        if _igual(self.token_criador, token):
            return "criador"
        if _igual(self.token_convidado, token):
            return "convidado"
        return None

    def cor_do_papel(self, papel):
        if papel == "criador":
            return self.cor_criador
        if papel == "convidado":
            return "b" if self.cor_criador == "w" else "w"
        return None

    def mudou(self):
        self.versao += 1
        self.atividade = time.time()

    def verificar_fim(self):
        o = self.board.outcome(claim_draw=True)
        if o:
            if o.winner is None:
                vencedor = None
                texto = TEXTOS_FIM.get(o.termination, "Empate")
            else:
                vencedor = "w" if o.winner else "b"
                texto = f"{TEXTOS_FIM.get(o.termination, 'Fim')} — {NOMES[vencedor]} venceram"
            self.fim = {"texto": texto, "vencedor": vencedor}


def limpar():
    agora = time.time()
    for k in [k for k, j in JOGOS.items() if agora - j.atividade > VALIDADE]:
        del JOGOS[k]


def estado(j, token):
    papel = j.papel_do_token(token)
    cor = j.cor_do_papel(papel)
    b = j.board
    lances = {}
    if cor and not j.fim and not j.vaga_livre and b.turn == (cor == "w"):
        for m in b.legal_moves:
            lances.setdefault(chess.square_name(m.from_square), set()).add(
                chess.square_name(m.to_square)
            )
    return {
        "versao": j.versao,
        "fen": b.fen(),
        "vez": "w" if b.turn else "b",
        "voce": cor,
        "papel": papel or "espectador",
        "vaga_livre": j.vaga_livre,
        "lances": {k: sorted(v) for k, v in lances.items()},
        "ultimo": j.ultimo,
        "xeque": chess.square_name(b.king(b.turn)) if b.is_check() else None,
        "fim": j.fim,
    }


def erro(msg, codigo):
    return jsonify(erro=msg), codigo


@app.after_request
def sem_cache(resp):
    resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/")
def pagina_inicial():
    return send_from_directory(PASTA_ESTATICA, "index.html")


@app.get("/g/<id>")
def pagina_jogo(id):
    return send_from_directory(PASTA_ESTATICA, "jogo.html")


@app.get("/saude")
def saude():
    # Usado pelo agendador (cron-job.org) para manter o servico acordado
    return "ok", 200, {"Content-Type": "text/plain; charset=utf-8"}


@app.get("/api/info")
def api_info():
    return jsonify(versao=VERSAO, ip_local=ip_local(), porta=PORTA)


@app.post("/api/nova")
def api_nova():
    d = request.get_json(silent=True) or {}
    escolha = d.get("cor", "w")
    cor = {"w": "w", "b": "b", "sorteio": None}.get(escolha, "w")
    with LOCK:
        limpar()
        j = Jogo(cor)
        JOGOS[j.id] = j
        return jsonify(id=j.id, token=j.token_criador)


@app.post("/api/entrar/<id>")
def api_entrar(id):
    with LOCK:
        j = JOGOS.get(id)
        if not j:
            return erro("Partida não encontrada", 404)
        if not j.vaga_livre:
            return erro("Esta partida já tem dois jogadores", 409)
        j.token_convidado = secrets.token_urlsafe(16)
        if j.cor_criador is None:
            j.cor_criador = secrets.choice(["w", "b"])  # sorteio feito pelo servidor
        j.mudou()
        return jsonify(token=j.token_convidado)


@app.get("/api/estado/<id>")
def api_estado(id):
    with LOCK:
        j = JOGOS.get(id)
        if not j:
            return erro("Partida não encontrada", 404)
        v = request.args.get("v", type=int)
        if v == j.versao:
            return jsonify(mudou=False)
        return jsonify(estado(j, request.args.get("token", "")))


@app.post("/api/lance/<id>")
def api_lance(id):
    d = request.get_json(silent=True) or {}
    token = d.get("token", "")
    with LOCK:
        j = JOGOS.get(id)
        if not j:
            return erro("Partida não encontrada", 404)
        papel = j.papel_do_token(token)
        if not papel:
            return erro("Você não é jogador desta partida", 403)
        if j.fim:
            return erro("A partida já terminou", 409)
        if j.vaga_livre:
            return erro("Aguardando o adversário entrar", 409)
        cor = j.cor_do_papel(papel)
        if j.board.turn != (cor == "w"):
            return erro("Não é a sua vez", 409)
        try:
            m = chess.Move.from_uci(f"{d.get('de', '')}{d.get('para', '')}{d.get('promocao', '')}")
        except ValueError:
            return erro("Lance inválido", 400)
        if m not in j.board.legal_moves:
            return erro("Lance ilegal", 400)
        j.board.push(m)
        j.ultimo = [chess.square_name(m.from_square), chess.square_name(m.to_square)]
        j.verificar_fim()
        j.mudou()
        return jsonify(estado(j, token))


@app.post("/api/desistir/<id>")
def api_desistir(id):
    d = request.get_json(silent=True) or {}
    token = d.get("token", "")
    with LOCK:
        j = JOGOS.get(id)
        if not j:
            return erro("Partida não encontrada", 404)
        papel = j.papel_do_token(token)
        if not papel:
            return erro("Você não é jogador desta partida", 403)
        if j.fim or j.vaga_livre:
            return erro("Não é possível desistir agora", 409)
        cor = j.cor_do_papel(papel)
        outra = "b" if cor == "w" else "w"
        j.fim = {
            "texto": f"{NOMES[cor]} desistiram — {NOMES[outra]} venceram",
            "vencedor": outra,
        }
        j.mudou()
        return jsonify(estado(j, token))


def ip_local():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))  # nao envia nada, so descobre a interface
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


if __name__ == "__main__":
    from waitress import serve

    na_nuvem = "PORT" in os.environ  # a hospedagem define a variavel PORT
    if not na_nuvem:
        ip = ip_local()
        print(f"\n  Xadrez Online v{VERSAO}")
        print(f"  No PC:      http://{ip}:{PORTA}")
        print(f"  No iPhone:  http://{ip}:{PORTA}   (mesmo Wi-Fi do PC)")
        print("  Para parar: Ctrl+C\n")
    else:
        print(f"Xadrez Online v{VERSAO} na porta {PORTA}", flush=True)
    # Um unico processo (as partidas ficam na memoria), varias threads
    serve(app, host="0.0.0.0", port=PORTA, threads=8)
