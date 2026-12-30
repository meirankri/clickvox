export const dashboardStyles = `
body{font:15px/1.5 system-ui,sans-serif;color:var(--ink);background:var(--bg);font-variant-numeric:tabular-nums}::selection{background:#cfe0fb}
.page{padding:24px 28px;max-width:1440px;margin:auto}select{border:1px solid var(--line);border-radius:8px;background:#fff;padding:9px 12px;font-weight:600}
.access{max-width:380px;margin:18vh auto 0;padding:0 16px}.access h1{margin-bottom:18px}.access p{margin-bottom:14px}.access form .button{width:100%}.access>.link{margin-top:10px}
.field{margin-bottom:14px}.field small,.check+small{display:block;margin-top:5px;font-size:13.5px}.check{display:flex;align-items:center;gap:9px;margin:12px 0}.check input{width:17px;height:17px;margin:0}.check+small{margin:-6px 0 12px 26px}.check+.field{margin-left:26px}
.settings{max-width:620px}.settings h1{margin-top:10px}.settings .section{border-top:1px solid var(--line);padding-top:22px}.settings .section>h2{margin-bottom:4px}.settings form,.settings form+.field{margin-top:14px}.success{color:var(--done);font-weight:600;margin-bottom:12px}
.people{list-style:none;padding:0;margin-top:12px}.people li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0;border-bottom:1px solid var(--line);overflow-wrap:anywhere}
.status{display:inline-flex;align-items:center;gap:7px;font-weight:600;white-space:nowrap}.status svg{width:16px;height:16px}
.status.todo{color:var(--todo)}.status.in_progress{color:var(--prog)}.status.question{color:var(--ask)}.status.done{color:var(--done)}
.board{display:grid;grid-template-columns:repeat(4,minmax(220px,1fr));gap:18px;overflow-x:auto;align-items:start;margin-top:20px;padding:3px}
.board header{display:flex;justify-content:space-between;padding:0 2px 10px}
.card{display:block;color:inherit;text-decoration:none;background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:12px;margin-bottom:10px}.card:hover{border-color:#8f97a2}
.card img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;object-position:top;border:1px solid var(--line);border-radius:7px;margin-bottom:11px}.card b{display:block;line-height:1.35;overflow-wrap:anywhere}.card small{font-size:13.5px;color:var(--soft)}
.back{display:inline-flex;align-items:center;gap:4px}.heading{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;margin:10px 0 20px;flex-wrap:wrap}.heading h1{overflow-wrap:anywhere}
.facts{display:flex;gap:14px;margin-top:6px;flex-wrap:wrap;align-items:center;color:var(--soft)}.facts select{padding:3px 8px;color:var(--ink)}
.columns{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:26px}.section{margin-top:26px}.section>h2{margin-bottom:10px}
.asking{background:#fff;border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;margin-bottom:22px}.asking .actions{margin-top:10px}
.choice{display:inline-flex;background:#e6e8eb;border-radius:8px;padding:3px}.choice button{padding:5px 12px;border-radius:6px;font-weight:550}.choice [aria-pressed=true]{background:#fff}
.events{background:#fff;border:1px solid var(--line);border-radius:var(--radius);overflow:auto;max-height:70vh;margin-top:10px}
.event{display:grid;grid-template-columns:40px 74px minmax(0,1fr);gap:8px;width:100%;padding:10px 14px}.event+.event{border-top:1px solid var(--line)}.event:hover{background:var(--bg)}.event.now{background:#e8f0fd}.event.failed{color:var(--rec)}
.event code{font:13px/1.55 ui-monospace,monospace;overflow-wrap:anywhere;white-space:pre-wrap;max-height:8em;overflow:hidden}
.message{margin-bottom:10px;white-space:pre-wrap;overflow-wrap:anywhere}.file{position:relative;overflow:hidden;display:inline-block;font-weight:550;margin:0}.file input{position:absolute;inset:0;opacity:0;cursor:pointer}.file:focus-within{outline:2px solid var(--prog);outline-offset:2px}
@media(max-width:900px){.columns{grid-template-columns:1fr}.page{padding:18px 16px}}
`;
