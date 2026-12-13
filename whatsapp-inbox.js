// Read-only inbox: uses the established AutoValorPT session, with no WhatsApp sending.
const el = id => document.getElementById(id);
let page = 0, items = [], hasMore = false;
function node(tag, className = "", content = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = content;
  return element;
}
function render() {
  const term = el("query").value.trim().toLocaleLowerCase("pt-PT");
  const list = el("messages"); list.replaceChildren();
  const shown = items.filter(item => [item.contact_name, item.sender_phone, item.message_text, item.request_reference]
    .some(field => String(field || "").toLocaleLowerCase("pt-PT").includes(term)));
  if (!shown.length) list.append(node("p", "hint", term ? "Sem correspondências nesta página." : "Não há mensagens automóveis nesta página."));
  for (const item of shown) {
    const card = node("article");const header = node("header");
    const title = node("strong", "", item.contact_name || "Contacto WhatsApp");
    const stamp = new Date(item.occurred_at);
    const date = Number.isNaN(stamp.valueOf()) ? "Data não disponível" : stamp.toLocaleString("pt-PT");
    header.append(title, node("small", "", date));
    card.append(header,
      node("p", "phone", "Contacto: " + (item.sender_phone || "—") + " · Ref. " + (item.request_reference || "—")),
      node("p", "message", item.message_text || "Mensagem sem texto (imagem, áudio ou anexo)."));
    list.append(card);
  }
  el("page").textContent = "Página " + (page + 1);
  el("prev").disabled = page === 0;
  el("next").disabled = !hasMore;
}
async function load() {
  el("reload").disabled = true;
  el("status").className = "status";
  el("status").textContent = "A consultar…";
  try {
    const response = await fetch("/api/whatsapp-inbox?page=" + page, { credentials: "same-origin", cache: "no-store" });
    if (response.status === 401) throw new Error("É necessário iniciar sessão na área privada AutoValorPT.");
    const body = await response.json();
    if (!response.ok || body.ok !== true || !Array.isArray(body.items))
      throw new Error("Não foi possível consultar a caixa WhatsApp.");
    items = body.items; hasMore = body.hasMore === true;
    el("status").textContent = items.length + (items.length === 1 ? " mensagem" : " mensagens") + " nesta página";
    render();
  } catch (error) {
    el("status").className = "status error";
    el("status").textContent = error.message || "Falha na consulta.";
    // Keep the last successfully loaded messages visible on a temporary failure.
  } finally { el("reload").disabled = false; }
}
el("query").addEventListener("input", render);
el("reload").addEventListener("click", load);
el("prev").addEventListener("click", () => { if (page > 0) { page--; void load(); } });
el("next").addEventListener("click", () => { if (hasMore) { page++; void load(); } });
void load();
