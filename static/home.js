"use strict";
// Se abriu por "localhost", troca pelo IP da rede para o link funcionar no iPhone
(async () => {
  try {
    const info = await (await fetch("/api/info")).json();
    const local = ["localhost", "127.0.0.1"].includes(location.hostname);
    if (local && info.ip_local && info.ip_local !== "127.0.0.1") {
      location.replace(`${location.protocol}//${info.ip_local}:${location.port || info.porta}/`);
    }
  } catch (e) {}
})();

document.getElementById("criar").addEventListener("click", async () => {
  const msg = document.getElementById("msg");
  const escolhida = document.querySelector('input[name="cor"]:checked');
  const cor = escolhida ? escolhida.value : "w";
  try {
    const r = await fetch("/api/nova", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cor }),
    });
    const d = await r.json();
    try { localStorage.setItem("xadrez-online-token-" + d.id, d.token); } catch (e) {}
    location.href = "/g/" + d.id;
  } catch (e) {
    msg.textContent = "Não foi possível criar a partida. Tente novamente.";
  }
});
