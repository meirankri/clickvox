export const widgetStyles = `
:host{all:initial;font:15px/1.5 system-ui,sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}
.frame{position:fixed;inset:0;border:3px solid var(--rec);pointer-events:none;z-index:2147483646}
.panel{position:fixed;z-index:2147483647;right:22px;bottom:22px;width:360px;max-width:calc(100vw - 24px);max-height:calc(100vh - 44px);overflow:auto;background:#fff;border-radius:14px;box-shadow:0 12px 40px #1a1d2138;padding:20px}
.launch{position:fixed;z-index:2147483647;right:22px;bottom:22px;display:flex;gap:8px}
.launch button{display:flex;gap:9px;align-items:center;background:var(--ink);color:#fff;font-weight:600;border-radius:99px;padding:12px 19px;box-shadow:0 8px 24px #1a1d2133}
.launch button:hover{background:#33383f}.launch .asked{background:#ffc66b;color:#3d2100}.launch .asked:hover{background:#ffb644}
.bar{width:auto;display:flex;align-items:center;gap:14px;padding:10px 10px 10px 18px;border-radius:99px;overflow:visible}.bar .button{border-radius:99px}
.live{width:11px;height:11px;border-radius:9px;background:var(--rec)}
.meter{display:flex;gap:3px;align-items:center;height:20px}.meter i{width:3px;height:100%;background:var(--done);border-radius:2px;transition:transform .1s linear}
.drawer{inset:0 0 0 auto;width:470px;max-width:100vw;max-height:none;border-radius:0;padding:22px 24px}
.steps{list-style:none;padding:0;margin:14px 0 18px;display:grid;gap:11px}.steps li{display:flex;gap:11px;align-items:flex-start}
.group{margin-top:26px}.group>h3{margin-bottom:8px}
.item{border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;margin-bottom:8px}.item.asked{background:var(--ask-bg);border-color:#efcf9d}.item textarea{margin:10px 0}
.track{display:flex;gap:6px;margin-top:10px}.track span{flex:1;font-size:13px;color:var(--soft);border-top:3px solid var(--line);padding-top:5px}.track .reached{border-color:var(--prog);color:var(--ink);font-weight:600}
@media(max-width:560px){.panel:not(.bar,.drawer){right:12px;bottom:12px}.launch{right:12px;bottom:12px}}
@media print{:host{display:none}}
`;
