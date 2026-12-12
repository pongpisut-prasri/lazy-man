// ---- task board (Trello style): steps you define, cards you drag between them ----
// bridge.js keeps one board per workspace in .office-tasks.json
if (window.BRIDGE_TOKEN) {
  const dlg = bar("tasks"),
    body = bar("tkb"),
    msg = bar("tkm"),
    SUBS = { "": "รอเริ่มงาน", done: "เสร็จแล้ว", pass: "ผ่านการทดสอบ", fail: "ไม่ผ่านการทดสอบ", retest: "รอรีเทส" },
    DEFAULT_STEPS = ["รอทำ", "กำลังทำ", "รอตรวจ", "เสร็จแล้ว"],
    newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    el = (tag, cls, ...kids) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      e.append(...kids);
      return e;
    },
    btn = (label, fn, title) => {
      const b = el("button", "", label);
      b.type = "button";
      b.onclick = fn;
      if (title) b.title = title;
      return b;
    };
  let board = null,
    ws = "",
    dragged = null,
    saving = Promise.resolve();

  const load = async () => {
    const r = await fetch("/tasks?ws=" + encodeURIComponent(ws), { headers: { "X-Token": BRIDGE_TOKEN } });
    if (!r.ok) throw new Error((await r.text()) || r.status);
    board = await r.json();
    board.columns.length ? draw() : drawSetup();
  };
  const fail = (e) => (msg.textContent = "⚠️ " + e.message);
  // one save at a time, so each carries the revision the one before it returned
  const save = () => {
    const b = board,
      w = ws;
    saving = saving
      .then(async () => {
        const r = await fetch("/tasks", {
          method: "POST",
          headers: { "X-Token": BRIDGE_TOKEN, "Content-Type": "application/json" },
          body: JSON.stringify({ ws: w, rev: b.rev, columns: b.columns, cards: b.cards }),
        });
        if (r.status == 409) {
          await load();
          throw new Error("บอร์ดถูกแก้จากที่อื่น โหลดใหม่ให้แล้ว ลองอีกครั้ง");
        }
        if (!r.ok) throw new Error("บันทึกไม่สำเร็จ: " + ((await r.text()) || r.status));
        b.rev = (await r.json()).rev;
        msg.textContent = "";
        return true;
      })
      .catch((e) => (fail(e), false));
  };
  const change = () => {
    draw();
    save();
  };

  // ---- a step may have an agent: its cards can be handed to that agent ----
  const workers = () => AGENTS.filter((a) => !a.remote), // sessions and one-off jobs come and go
    colOf = (c) => board.columns.find((o) => o.id == c.col);
  // Cards wait in a queue on the board; each agent takes them one at a time, top card first.
  // shortcut: the page drives the queue, so it only advances while this page is open on that workspace; move it into bridge.js if it must run unattended
  const sent = {}; // "ws/agent" -> the card just handed over, until that job ends
  const keyOf = (name) => ws + "/" + name,
    busyWith = (a) => a.job || a.busy || sent[keyOf(a.n)];
  const queue = (name) => board.columns.filter((o) => o.agent == name).flatMap((o) => board.cards.filter((c) => c.col == o.id && c.queued));
  // always asks first: a job spends tokens and may edit files
  const run = async (c) => {
    const col = colOf(c);
    if (!col?.agent || c.queued) return;
    const a = workers().find((o) => o.n == col.agent),
      wait = !a || !window.bridgeLive || busyWith(a) || queue(col.agent).length;
    const ask = wait
      ? col.agent + " ยังรับงานทันทีไม่ได้ ให้การ์ด “" + c.title + "” เข้าคิว แล้วทำเมื่อว่างไหม"
      : "ให้ " + col.agent + " ทำการ์ด “" + c.title + "” ทันทีไหม";
    const { isConfirmed } = await Swal.fire({
      target: dlg, // inside the board's dialog, or it would sit underneath it
      icon: "question",
      title: wait ? "ให้การ์ดเข้าคิวไหม" : "ให้ทำทันทีไหม",
      text: ask, // text, not html: card titles are typed by people
      showCancelButton: true,
      confirmButtonText: wait ? "เข้าคิว" : "ทำเลย",
      cancelButtonText: "ยังไม่ทำ",
      background: "#1b2138",
      color: "#e8eaf6",
      confirmButtonColor: "#6c5ce7",
    });
    if (!isConfirmed) return;
    c.queued = true;
    c.sub = ""; // new work on this card: back to waiting to start
    change();
    saving.then(dispatch);
  };
  const send = async (a, c) => {
    const task = "งานจากบอร์ด ขั้นตอน: " + colOf(c).name + "\n" + (colOf(c).field || "งาน") + ": " + c.title + (c.note ? "\n\n" + c.note : ""),
      w = ws,
      key = keyOf(a.n),
      note = { textContent: "" }; // post() writes its error here
    c.queued = false;
    change();
    // claim the card on disk first: a second open tab gets "stale" here and does not send it again
    if (!(await saving) || bar("ws").value != w) return;
    sent[key] = { id: c.id, seen: false, at: Date.now() };
    let ok = false;
    await post({ ...jobFor(a, task), card: c.id }, note, () => {
      ok = true;
      say(a, 1, task);
    });
    if (!ok) {
      delete sent[key];
      // full or busy: back in the queue. Anything else would fail again, so say so instead
      if (/running|กำลังทำงาน/.test(note.textContent)) c.queued = true;
      else say(a, 0, "ส่งการ์ด “" + c.title + "” ไม่สำเร็จ " + note.textContent);
    }
    change();
  };
  let ticking = false;
  const had = {}; // each agent's job or its files, as of the last look
  const dispatch = async () => {
    // never redraw under someone's hands: a drag, the step settings, or a half-typed card
    if (ticking || dragged || bar("tcard").open || Swal.isVisible() || !window.bridgeLive || (dlg.open && (body.className == "setup" || (body.contains(document.activeElement) && document.activeElement.value)))) return;
    ticking = true;
    try {
      const now = bar("ws").value;
      if (!board || (!dlg.open && ws != now)) {
        ws = now;
        await saving.then(load);
      }
      if (ws != now) return;
      for (const a of workers()) {
        const key = keyOf(a.n),
          s = sent[key],
          now = a.job ? "job" : JSON.stringify(a.files || []),
          ended = key in had && had[key] != now && !a.job;
        had[key] = now;
        if (s && a.job) s.seen = true;
        const over = s && !a.job && (s.seen || Date.now() - s.at > 15000);
        if (over) delete sent[key];
        // the bridge writes status and files onto the card, so read the board again
        if (ended || over) await saving.then(load);
        const next = !busyWith(a) && queue(a.n)[0];
        if (next) await send(a, next);
      }
    } catch (e) {
      fail(e);
    } finally {
      ticking = false;
    }
  };
  setInterval(dispatch, 2000);

  // move a card into a column, in front of another card (or at the end)
  const move = (id, col, before) => {
    const c = board.cards.find((o) => o.id == id);
    if (!c || id == before) return;
    board.cards.splice(board.cards.indexOf(c), 1);
    const entered = c.col != col;
    c.col = col;
    if (entered) c.queued = false;
    const k = board.cards.findIndex((o) => o.id == before);
    board.cards.splice(k < 0 ? board.cards.length : k, 0, c);
    change();
    if (entered) run(c);
  };

  // onNew: the card is not on the board yet, so nothing is added unless it is saved
  const editCard = (c, onNew) => {
    bar("tcx").hidden = !!onNew;
    bar("tct").value = c.title;
    bar("tcn").value = c.note;
    bar("tcs").replaceChildren(...board.columns.map((o) => new Option(o.name, o.id)));
    bar("tcs").value = c.col;
    bar("tcu").value = c.sub || "";
    const apply = () => {
      const title = bar("tct").value.trim();
      if (!title) return bar("tct").focus(), false;
      c.title = title;
      c.note = bar("tcn").value.trim();
      c.sub = bar("tcu").value;
      bar("tcard").close();
      if (onNew) {
        c.col = bar("tcs").value;
        board.cards.push(c);
        onNew();
        change();
      } else {
        // the select is the keyboard / touch way to do what dragging does
        bar("tcs").value != c.col ? move(c.id, bar("tcs").value) : change();
      }
      return true;
    };
    bar("tcok").onclick = apply;
    // the button follows the step picked in the list
    const offer = () => {
      const step = board.columns.find((o) => o.id == bar("tcs").value),
        agent = step?.agent;
      bar("tct").parentNode.firstChild.textContent = step?.field || "ชื่องาน";
      bar("tcgo").hidden = !agent || (c.queued && bar("tcs").value == c.col);
      bar("tcgo").textContent = "▶ ให้ " + agent + " ทำ";
    };
    bar("tcs").onchange = offer;
    offer();
    bar("tcq").hidden = !c.queued;
    bar("tcq").onclick = () => {
      c.queued = false;
      bar("tcard").close();
      change();
    };
    bar("tcgo").onclick = () => {
      const moving = !onNew && bar("tcs").value != c.col; // moving already asks
      if (apply() && !moving) run(c);
    };
    bar("tcx").onclick = () => {
      if (!confirm("ลบการ์ด “" + c.title + "” ?")) return;
      board.cards.splice(board.cards.indexOf(c), 1);
      bar("tcard").close();
      change();
    };
    bar("tcard").showModal();
  };

  const draw = () => {
    bar("tks").hidden = false;
    body.className = "lanes";
    body.replaceChildren(
      ...board.columns.map((col) => {
        const cards = board.cards.filter((c) => c.col == col.id),
          list = el(
            "div",
            "cards",
            ...cards.flatMap((c) => {
              const d = btn("", () => editCard(c));
              d.append(el("b", "", c.title));
              if (c.note) d.append(el("small", "", c.note));
              const n = c.queued && col.agent ? queue(col.agent).indexOf(c) + 1 : 0,
                running = col.agent && sent[keyOf(col.agent)]?.id == c.id;
              if (n) d.append(el("small", "", "⏳ คิวที่ " + n));
              d.append(running ? el("span", "sub busy", "กำลังทำ") : el("span", "sub " + (c.sub || "wait"), SUBS[c.sub || ""]));
              d.draggable = true;
              d.dataset.id = c.id;
              d.ondragstart = (e) => {
                dragged = c.id;
                e.dataTransfer.setData("text/plain", c.title); // Firefox needs data to start a drag
                e.dataTransfer.effectAllowed = "move";
              };
              d.ondragend = () => (dragged = null);
              if (!c.files?.length) return d;
              // under the card, not inside it: a button cannot hold buttons
              const files = el("div", "cardfiles", ...c.files.map((f) => btn("📄 " + f.split("/").pop(), () => openFile(c.files, f), f)));
              files.dataset.id = c.id;
              return [d, files];
            }),
          ),
          input = el("input"),
          // opens the card with the typed name, to add a description before it is created
          add = () => {
            editCard({ id: newId(), col: col.id, title: input.value.trim(), note: "", sub: "", queued: false, files: [] }, () => (input.value = ""));
            bar(input.value.trim() ? "tcn" : "tct").focus();
          },
          lane = el("section", "", el("h3", "", col.name + " (" + cards.length + ")" + (col.agent ? " · 🤖 " + col.agent : "")), list, el("div", "add", input, btn("➕", add, "เพิ่มการ์ด")));
        input.placeholder = col.field ? col.field + "…" : "การ์ดใหม่…";
        input.maxLength = 200;
        input.onkeydown = (e) => {
          if (e.key == "Enter" && !e.isComposing) {
            e.preventDefault();
            add();
          }
        };
        lane.dataset.col = col.id;
        lane.ondragover = (e) => {
          if (!dragged) return; // files and text from elsewhere are not cards
          e.preventDefault();
          lane.classList.add("over");
        };
        lane.ondragleave = (e) => lane.contains(e.relatedTarget) || lane.classList.remove("over");
        lane.ondrop = (e) => {
          e.preventDefault();
          lane.classList.remove("over");
          if (dragged) move(dragged, col.id, e.target.closest("[data-id]")?.dataset.id);
          dragged = null;
        };
        return lane;
      }),
    );
  };

  // the reader has to sit inside the board's dialog: anything outside a modal dialog is covered and cannot be clicked
  const openFile = (files, f) => {
    dlg.append(bar("doc"));
    window.openFiles?.(files, ws, f);
  };
  // Esc closes the reader only. Stopping the key itself is what keeps the dialog open
  addEventListener("keydown", (e) => {
    if (e.key != "Escape" || bar("doc").hidden || !dlg.open) return;
    e.preventDefault();
    bar("doc").hidden = true;
  }, true);
  dlg.addEventListener("close", () => {
    if (bar("doc").parentNode != dlg) return;
    bar("doc").hidden = true;
    document.body.prepend(bar("doc"));
  });

  // ---- the steps: asked for before the first card, editable any time ----
  const drawSetup = () => {
    bar("tks").hidden = true;
    body.className = "setup";
    let steps = board.columns.length ? board.columns.map((c) => ({ ...c })) : DEFAULT_STEPS.map((name) => ({ id: newId(), name }));
    const list = el("div"),
      rows = () =>
        list.replaceChildren(
          ...steps.map((s, k) => {
            const i = el("input"),
              del = btn(
                "✕",
                () => {
                  steps.splice(k, 1);
                  rows();
                },
                "ลบขั้นตอน",
              );
            i.value = s.name;
            i.maxLength = 40;
            i.setAttribute("aria-label", "ชื่อขั้นตอนที่ " + (k + 1));
            i.oninput = () => (s.name = i.value);
            const who = el("select"),
              names = workers().map((a) => a.n);
            // keep a choice whose agent is not in the room right now
            if (s.agent && !names.includes(s.agent)) names.push(s.agent);
            who.append(new Option("👤 ไม่ใช้ agent", ""), ...names.map((n) => new Option("🤖 " + n, n)));
            who.value = s.agent || "";
            who.onchange = () => (s.agent = who.value);
            who.setAttribute("aria-label", "agent ของขั้นตอนที่ " + (k + 1));
            del.disabled = steps.length == 1;
            const field = el("input");
            field.value = s.field || "";
            field.maxLength = 40;
            field.placeholder = "ชื่อ input (ชื่องาน)";
            field.oninput = () => (s.field = field.value);
            field.setAttribute("aria-label", "ชื่อ input ของขั้นตอนที่ " + (k + 1));
            return el("div", "row", el("span", "", String(k + 1)), i, field, who, del);
          }),
        );
    rows();
    body.replaceChildren(
      el("p", "", "กำหนดขั้นตอนของงาน เรียงจากซ้ายไปขวา (การ์ดในขั้นตอนที่ถูกลบจะย้ายไปขั้นแรก)"),
      list,
      el(
        "div",
        "row",
        btn("➕ เพิ่มขั้นตอน", () => {
          if (steps.length >= 20) return;
          steps.push({ id: newId(), name: "" });
          rows();
          list.lastChild.querySelector("input").focus();
        }),
        btn("💾 บันทึกขั้นตอน", () => {
          steps = steps.map((s) => ({ id: s.id, name: s.name.trim(), agent: s.agent || "", field: (s.field || "").trim() })).filter((s) => s.name);
          if (!steps.length) return (msg.textContent = "⚠️ ต้องมีอย่างน้อย 1 ขั้นตอน");
          const keep = new Set(steps.map((s) => s.id));
          for (const c of board.cards) if (!keep.has(c.col)) c.col = steps[0].id;
          board.columns = steps;
          msg.textContent = "";
          change();
        }),
      ),
    );
  };

  // ---- overview in the chat panel: what is running or waiting, and how many cards have each sub-status ----
  const ov = el("div"),
    tabs = [btn("แชท", () => view(false)), btn("ภาพรวม", () => view(true))];
  let ovSig = "";
  ov.id = "ov";
  ov.hidden = true;
  bar("pr").before(ov);
  bar("chfold").before(...tabs);
  tabs.forEach((t) => (t.className = "tab"));
  // ring order and colours; "wait" is the dim remainder
  const RING = [
    ["done", "#5be0ff", "เสร็จแล้ว"],
    ["pass", "#5cc48a", "ผ่านการทดสอบ"],
    ["busy", "#9d8cff", "กำลังทำ"],
    ["retest", "#ffd166", "รอรีเทส"],
    ["fail", "#ff6b6b", "ไม่ผ่านการทดสอบ"],
    ["wait", "#46526a", "รอเริ่มงาน"],
  ];
  const draws = (b) => {
    const running = new Set(b.running),
      kind = (c) => (running.has(c.id) ? "busy" : c.sub || "wait"),
      n = Object.fromEntries(RING.map(([k]) => [k, b.cards.filter((c) => kind(c) == k).length])),
      total = b.cards.length,
      ring = el("div", "ring", el("b", "", (total ? Math.round(((n.done + n.pass) / total) * 100) : 0) + "%"), el("small", "", total + " งาน")),
      shown = RING.filter(([k]) => n[k]);
    let at = 0;
    ring.style.background = shown.length ? "conic-gradient(" + shown.map(([k, color]) => color + " " + at + "% " + (at += (n[k] / total) * 100) + "%").join(",") + ")" : "#46526a";
    const legend = el(
      "div",
      "legend",
      ...shown.map(([k, color, label]) => {
        const row = el("div", "", el("i"), el("span", "", label), el("b", "", String(n[k])));
        row.firstChild.style.background = color;
        return row;
      }),
    );
    const bad = b.cards.filter((c) => kind(c) == "fail" || kind(c) == "retest"),
      // the order the queue runs in: steps left to right, then top to bottom
      queued = (name) => b.columns.filter((o) => o.agent == name).flatMap((o) => b.cards.filter((c) => c.col == o.id && c.queued && !running.has(c.id))),
      team = workers().map((a) => {
        const doing = b.cards.filter((c) => running.has(c.id) && b.columns.find((o) => o.id == c.col)?.agent == a.n),
          next = queued(a.n),
          face = el("div", "face"),
          who = el("div", "who", el("b", "", a.n), el("small", "", STATES[a.s].t + " · คิว " + next.length));
        face.innerHTML = svg(a); // our own sprite markup, nothing typed by anyone
        // experience bar: how many of the cards in this agent's steps are done or passed
        const mine = b.cards.filter((c) => b.columns.find((o) => o.id == c.col)?.agent == a.n),
          won = mine.filter((c) => !running.has(c.id) && (c.sub == "done" || c.sub == "pass")).length,
          exp = el("div", "exp", el("i"));
        exp.firstChild.style.width = (mine.length ? (won / mine.length) * 100 : 0) + "%";
        who.append(exp, el("small", "", "EXP " + won + "/" + mine.length));
        who.append(...doing.map((c) => el("small", "doing", "⚙️ " + c.title)), ...next.map((c, k) => el("small", "", "⏳ " + (k + 1) + ". " + c.title)));
        return el("div", a.s == "work" ? "mate work" : "mate", face, who);
      });
    ov.replaceChildren(
      el("div", "donut", ring, legend),
      el("h3", "", "⚔️ ภารกิจต้องแก้"),
      ...(bad.length
        ? bad.map((c) => el("div", "alert " + kind(c), el("b", "", c.title), el("small", "", SUBS[c.sub])))
        : [el("small", "", "🎉 เคลียร์หมดแล้ว")]),
      el("h3", "", "🛡️ ปาร์ตี้"),
      ...(team.length ? team : [el("small", "", "ยังไม่มี agent ในห้อง")]),
    );
  };
  const overview = async () => {
    const w = bar("ws").value;
    if (ov.hidden || !w || bar("panel").classList.contains("mini")) return;
    try {
      const r = await fetch("/tasks?ws=" + encodeURIComponent(w), { headers: { "X-Token": BRIDGE_TOKEN } });
      if (!r.ok) throw new Error((await r.text()) || r.status);
      const text = await r.text(),
        sig = w + text + workers().map((a) => a.n + a.s).join();
      if (sig == ovSig) return;
      draws(JSON.parse(text));
      ovSig = sig;
    } catch (e) {
      ovSig = "";
      ov.replaceChildren("⚠️ " + e.message);
    }
  };
  const view = (on) => {
    ov.hidden = !on;
    bar("panel").classList.toggle("ov", on);
    tabs.forEach((t, k) => t.setAttribute("aria-pressed", k == +on));
    localStorage.setItem("chatview", on ? "ov" : "chat");
    overview();
  };
  view(localStorage.getItem("chatview") == "ov");
  setInterval(overview, 2000);

  bar("tkbtn").hidden = false;
  bar("tkbtn").onclick = () => {
    ws = bar("ws").value;
    board = null;
    bar("tkw").textContent = ws;
    msg.textContent = "";
    bar("tks").hidden = true;
    body.className = "";
    body.replaceChildren("กำลังโหลด…");
    dlg.showModal();
    saving.then(load).catch((e) => {
      body.replaceChildren();
      fail(e);
    });
  };
  bar("tks").onclick = drawSetup;
}
