// Moderation page for 2UP. Opened only through tools/admin.mjs on the owner's computer,
// which adds the admin key to every request; this file never sees or stores it.
const $ = (id) => document.getElementById(id)
const el = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text !== undefined) n.textContent = text
  return n
}

const CATEGORY = { abuse: "Pelecehan", hate: "Ujaran kebencian", threat: "Ancaman", minor: "Anak di bawah umur", exploitation: "Eksploitasi", scam: "Penipuan", spam: "Spam", other: "Lainnya" }
const SEVERE = ["threat", "minor", "exploitation"]
const STATE = { received: "Baru masuk", in_review: "Sedang ditinjau", actioned: "Sudah ditindak", closed: "Ditutup tanpa tindakan", open: "Baru masuk" }
const TOPIC = { feedback: "Masukan", bug: "Laporan bug", abuse: "Laporan penyalahgunaan", takedown: "Permintaan hapus" }

const when = (t) => new Date(Number(t)).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
const short = (id) => String(id).slice(0, 8)

async function api(path, body) {
  const r = await fetch("/admin/api/" + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined)
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.ok) throw new Error(j.error?.code ?? "HTTP " + r.status)
  return j
}

let tab = "open"

function stat(value, label, tone) {
  const d = el("div", "stat" + (tone ? " " + tone : ""))
  d.append(el("b", "", String(value)), el("span", "", label))
  return d
}

function field(label, node) {
  const f = el("div", "field")
  f.append(el("span", "", label), node)
  return f
}

/** A button that asks once more before it acts. */
function confirmButton(label, cls, run) {
  const b = el("button", "btn " + cls, label)
  b.type = "button"
  let armed = false
  b.onclick = async () => {
    if (!armed) {
      armed = true
      b.textContent = "Yakin? Klik sekali lagi"
      b.classList.add("sure")
      setTimeout(() => {
        armed = false
        b.textContent = label
        b.classList.remove("sure")
      }, 4000)
      return
    }
    b.disabled = true
    try {
      await run()
      await refresh()
    } catch (e) {
      b.disabled = false
      b.textContent = "Gagal: " + e.message
    }
  }
  return b
}

function reportCard(r, done) {
  const item = el("article", "item")
  const head = el("div", "item-head")
  head.append(el("strong", "", CATEGORY[r.category] ?? r.category))
  if (SEVERE.includes(r.category)) head.append(el("span", "tag bad", "Berat, dahulukan"))
  head.append(el("span", "tag", STATE[r.status] ?? r.status), el("span", "meta", "Masuk " + when(r.created_at)))
  const code = el("code", "", "Kasus " + r.case_id)
  head.append(code)
  item.append(head)

  const history = []
  history.push(r.reportsAgainst > 1 ? `Orang ini sudah dilaporkan ${r.reportsAgainst} kali.` : "Ini laporan pertama untuk orang ini.")
  if (r.restrictedUntil > Date.now()) history.push(`Sedang dibatasi sampai ${when(r.restrictedUntil)}.`)
  item.append(field("Riwayat orang yang dilaporkan", el("p", "quote", history.join(" "))))

  if (r.note) item.append(field("Catatan dari pelapor", el("p", "quote", r.note)))

  let msgs = []
  try {
    msgs = JSON.parse(r.messages)
  } catch {}
  if (msgs.length) {
    const ul = el("ul", "msgs")
    for (const m of msgs) {
      const li = el("li", m.from)
      li.append(el("b", "", m.from === "reported" ? "Dilaporkan:" : "Pelapor:"), document.createTextNode(m.text))
      ul.append(li)
    }
    item.append(field("Pesan yang dilampirkan pelapor", ul))
  } else {
    item.append(field("Pesan yang dilampirkan pelapor", el("p", "quote", "Tidak ada. Pesan chat tidak disimpan, jadi hanya pesan yang dipilih pelapor yang ikut terkirim.")))
  }
  if (r.appeal) item.append(field("Banding dari pelapor", el("p", "quote", r.appeal)))
  if (r.outcome) item.append(field("Keputusan yang tercatat", el("p", "quote", r.outcome)))

  if (!done) {
    const act = el("div", "actions")
    const resolve = (outcome, action, days) => () => api("reports/resolve", { caseId: r.case_id, outcome, action, days })
    act.append(
      confirmButton("Tidak perlu tindakan", "", resolve("Reviewed. No action was needed.", "none")),
      confirmButton("Batasi 1 hari", "danger", resolve("The reported account was restricted for 1 day.", "restrict", 1)),
      confirmButton("Batasi 7 hari", "danger", resolve("The reported account was restricted for 7 days.", "restrict", 7)),
      confirmButton("Batasi 30 hari", "danger", resolve("The reported account was restricted for 30 days.", "restrict", 30)),
    )
    if (r.restrictedUntil > Date.now()) act.append(confirmButton("Cabut pembatasan", "", resolve("The restriction was lifted after review.", "clear")))
    item.append(act)
  }
  return item
}

function deviceCard(d) {
  const item = el("article", "item")
  const head = el("div", "item-head")
  head.append(el("strong", "", "Device " + short(d.id)), el("span", "tag bad", "Dibatasi sampai " + when(d.restricted_until)), el("span", "meta", `Dilaporkan ${d.reports_against} kali · pertama terlihat ${when(d.created_at)}`))
  const act = el("div", "actions")
  act.append(confirmButton("Cabut pembatasan", "", () => api("devices/clear", { id: d.id })))
  item.append(head, act)
  return item
}

function contactCard(m) {
  const item = el("article", "item")
  const head = el("div", "item-head")
  head.append(el("strong", "", TOPIC[m.topic] ?? m.topic), el("span", "tag" + (m.status === "open" ? "" : " good"), m.status === "open" ? "Belum dibaca" : "Selesai"), el("span", "meta", when(m.created_at)), el("code", "", "Ref " + m.ref))
  item.append(head, field("Pesan", el("p", "quote", m.message)))
  if (m.email) item.append(field("Email untuk balasan", el("p", "quote", m.email)))
  const act = el("div", "actions")
  const b = el("button", "btn", m.status === "open" ? "Tandai selesai" : "Buka lagi")
  b.type = "button"
  b.onclick = async () => {
    b.disabled = true
    await api("contact/state", { ref: m.ref, status: m.status === "open" ? "done" : "open" }).catch(() => {})
    refresh()
  }
  act.append(b)
  item.append(act)
  return item
}

const HINTS = {
  open: "Laporan dari pengguna yang belum diputuskan. Keputusanmu tampil ke pelapor di halaman kasusnya (dalam bahasa Inggris, sama seperti situsnya).",
  done: "Laporan yang sudah diputuskan, terbaru di atas.",
  devices: "Device yang sedang tidak boleh memulai chat. Sebagian dibatasi otomatis karena dilaporkan beberapa orang berbeda dalam sehari.",
  contact: "Pesan yang dikirim lewat halaman Contact di situs.",
}
const EMPTY = { open: "Tidak ada laporan yang menunggu.", done: "Belum ada laporan yang selesai.", devices: "Tidak ada device yang sedang dibatasi.", contact: "Belum ada pesan kontak." }

async function refresh() {
  try {
    const o = await api("overview")
    $("conn").textContent = "Tersambung · data terakhir diambil pukul " + new Date().toLocaleTimeString("id-ID")
    $("conn").className = "muted"
    $("summary").replaceChildren(
      stat(o.online, "orang online sekarang"),
      stat(o.reportsOpen, "laporan menunggu", o.reportsOpen ? "bad" : "good"),
      stat(o.appeals, "banding menunggu", o.appeals ? "warn" : ""),
      stat(o.restricted, "device dibatasi"),
      stat(o.contactOpen, "pesan kontak belum dibaca", o.contactOpen ? "warn" : ""),
      stat(o.dailyAnswers, "jawaban pertanyaan hari ini"),
      stat(o.passes, "pass Meet again aktif"),
      stat(o.memoryMb + " MB", "memori terpakai (batas 160 MB)", o.memoryMb > 130 ? "bad" : ""),
      stat(o.humanCheck ? "Aktif" : "Mati", "cek manusia (Turnstile)", o.humanCheck ? "good" : "bad"),
      stat(when(o.upSince), "server menyala sejak"),
    )
    $("n-open").textContent = o.reportsOpen || ""
    $("n-dev").textContent = o.restricted || ""
    $("n-contact").textContent = o.contactOpen || ""

    $("hint").textContent = HINTS[tab]
    let nodes = []
    if (tab === "open") nodes = (await api("reports?status=open")).reports.map((r) => reportCard(r, false))
    if (tab === "done") nodes = (await api("reports?status=all")).reports.filter((r) => r.status === "actioned" || r.status === "closed").map((r) => reportCard(r, true))
    if (tab === "devices") nodes = (await api("devices")).devices.map(deviceCard)
    if (tab === "contact") nodes = (await api("contact")).messages.map(contactCard)
    $("list").replaceChildren(...(nodes.length ? nodes : [el("div", "empty", EMPTY[tab])]))
  } catch (e) {
    $("conn").textContent = "Tidak tersambung ke server (" + e.message + "). Jalankan lagi perintah admin di terminal."
    $("conn").className = "muted bad"
  }
}

for (const b of document.querySelectorAll(".tabs button")) {
  b.onclick = () => {
    tab = b.dataset.tab
    for (const x of document.querySelectorAll(".tabs button")) x.classList.toggle("on", x === b)
    refresh()
  }
}
$("reload").onclick = refresh
refresh()
// keep the numbers fresh, but never redraw the list under a half-clicked button
setInterval(() => !document.hidden && !document.querySelector(".btn.sure") && refresh(), 30000)
