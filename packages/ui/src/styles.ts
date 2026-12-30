/** Same tokens and controls in the widget (shadow root) and in the dashboard. */
export const sharedStyles = `
:root,:host{--ink:#1a1d21;--soft:#5b626c;--line:#dfe2e6;--bg:#f4f5f6;--rec:#c8321f;--todo:#5b626c;--prog:#1a5fc4;--ask:#9a5200;--ask-bg:#fff4e3;--done:#18733f;--radius:10px}
*{box-sizing:border-box;margin:0}
button,input,textarea,select{font:inherit;color:inherit}
button{cursor:pointer;background:none;border:0;text-align:inherit}
.button{border:1px solid var(--line);background:#fff;border-radius:8px;padding:9px 15px;font-weight:550;text-align:center}
.button:hover{border-color:#9aa1ab}.button:active{background:var(--bg)}
.primary{background:var(--ink);border-color:var(--ink);color:#fff}.primary:hover{background:#33383f}.primary:active{background:#000}
.record{background:var(--rec);border-color:var(--rec);color:#fff}.record:hover,.record:active{background:#a92818;border-color:#a92818}
.button:disabled{background:#eceef0;border-color:#eceef0;color:#6b727c;cursor:not-allowed}
.full{width:100%}.link{text-decoration:underline;text-underline-offset:3px;padding:6px 0;color:var(--soft)}.link:hover{color:var(--ink)}
.icon-button{padding:7px;border-radius:7px;display:flex}.icon-button:hover{background:var(--bg)}
:focus-visible{outline:2px solid var(--prog);outline-offset:2px}
svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
textarea,input[type=text],input[type=email],input[type=password]{width:100%;border:1px solid #b9bfc7;border-radius:8px;padding:10px 12px;background:#fff;caret-color:var(--prog)}
::placeholder{color:#6b727c;opacity:1}label{font-weight:600;display:block;margin-bottom:6px}
.soft{color:var(--soft)}h1{font-size:22px;letter-spacing:-.015em;line-height:1.25;text-wrap:balance}h2{font-size:17px;line-height:1.3}h3{font-size:15px}
.top{display:flex;align-items:center;justify-content:space-between;gap:12px}.actions{display:flex;gap:8px;flex-wrap:wrap}
.problem{color:var(--rec);margin:10px 0}.empty{border:1px dashed #c2c8cf;border-radius:var(--radius);padding:16px;color:var(--soft)}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}.pair figcaption{font-weight:600;margin-bottom:4px}
.pair img,.film{display:block;width:100%;border:1px solid var(--line);border-radius:7px;background:#fff}.film{background:#20242b;max-height:60vh}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
