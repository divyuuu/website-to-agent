import type { FastifyInstance } from "fastify";

const ADMIN_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>website-to-agent · Guided setup</title>
<style>
:root{
  --bg:#07070b; --bg2:#0d0d14;
  --card:rgba(255,255,255,.045); --card2:rgba(255,255,255,.075);
  --line:rgba(255,255,255,.09); --line2:rgba(255,255,255,.16);
  --txt:#f5f5f7; --mut:#a1a1aa; --dim:#71717a;
  --acc:#0a84ff; --acc2:#30d158; --warn:#ffd60a; --bad:#ff453a;
  --r:20px; --font:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text",Inter,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;font-family:var(--font);background:var(--bg);color:var(--txt);
  background-image:radial-gradient(900px 500px at 10% -8%,rgba(10,132,255,.16),transparent 62%),
  radial-gradient(760px 440px at 92% -6%,rgba(48,209,88,.10),transparent 62%);min-height:100vh}
a{color:var(--acc)}
button{font:inherit}
[hidden]{display:none!important}
.nav{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:14px;padding:14px 28px;
  background:rgba(7,7,11,.78);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:12px}
.orb{width:34px;height:34px;border-radius:50%;flex:none;
  background:conic-gradient(from 200deg,#0a84ff,#bf5af2,#30d158,#0a84ff);
  box-shadow:0 0 24px rgba(10,132,255,.45)}
.brand h1{font-size:17px;margin:0;letter-spacing:-.02em;font-weight:700}
.brand p{margin:1px 0 0;font-size:11px;color:var(--mut);letter-spacing:.12em;font-weight:600}
.nav-right{margin-left:auto;display:flex;align-items:center;gap:10px}
.pill{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--mut);
  border:1px solid var(--line);border-radius:999px;padding:7px 13px;background:var(--card);white-space:nowrap}
.dot{width:9px;height:9px;border-radius:50%;background:#555;flex:none}
.dot.ok{background:var(--acc2);box-shadow:0 0 10px var(--acc2)}
.dot.bad{background:var(--bad);box-shadow:0 0 10px var(--bad)}
.wrap{max-width:1120px;margin:0 auto;padding:30px 28px 70px}
.hero{max-width:760px;margin:8px 0 24px}
.eyebrow{margin:0 0 10px;color:#64b5ff;font-size:11.5px;font-weight:800;letter-spacing:.16em}
.hero h1{margin:0;font-size:clamp(30px,5vw,46px);line-height:1.04;letter-spacing:-.045em;font-weight:750}
.hero p{margin:14px 0 0;color:var(--mut);font-size:15.5px;line-height:1.65;max-width:690px}
.hero b{color:var(--txt)}
.wizard-shell{display:grid;grid-template-columns:286px minmax(0,1fr);background:var(--card);
  border:1px solid var(--line);border-radius:26px;overflow:hidden;box-shadow:0 28px 80px rgba(0,0,0,.42)}
.rail{padding:26px 22px;background:rgba(0,0,0,.20);border-right:1px solid var(--line);min-width:0}
.rail-title{margin:0 0 18px;color:var(--dim);font-size:11px;font-weight:800;letter-spacing:.15em}
.stepper{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px}
.step-item{display:flex;align-items:flex-start;gap:12px;padding:12px 10px;border-radius:14px;color:var(--mut);
  border:1px solid transparent;transition:background .15s,border-color .15s,color .15s}
.step-item .step-num{width:27px;height:27px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  flex:none;border:1px solid var(--line2);background:rgba(255,255,255,.04);font-size:12px;font-weight:800;color:var(--mut)}
.step-item b{display:block;font-size:13.5px;line-height:1.25;color:inherit}
.step-item span:last-child{display:block;margin-top:3px;font-size:11.5px;line-height:1.35;color:var(--dim)}
.step-item.active{background:rgba(10,132,255,.12);border-color:rgba(10,132,255,.30);color:var(--txt)}
.step-item.active .step-num{background:var(--acc);border-color:var(--acc);color:#fff;box-shadow:0 0 18px rgba(10,132,255,.4)}
.step-item.done{color:#b8f5c8}
.step-item.done .step-num{background:var(--acc2);border-color:var(--acc2);color:#04140a}
.step-item.done .step-num:before{content:"✓";font-size:13px}
.step-item.done .step-num{font-size:0}
.rail-note{margin-top:22px;padding:13px 14px;border:1px solid var(--line);border-radius:14px;
  background:rgba(255,255,255,.025);color:var(--dim);font-size:11.5px;line-height:1.55}
.rail-note b{color:var(--mut)}
.panel-wrap{padding:34px 38px 38px;min-width:0}
.step-panel{max-width:730px}
.step-kicker{color:#64b5ff;font-size:11px;font-weight:800;letter-spacing:.15em;margin-bottom:9px}
.step-title{margin:0;font-size:clamp(24px,3.6vw,32px);letter-spacing:-.035em;line-height:1.1;font-weight:750;outline:none}
.step-lead{margin:11px 0 0;color:var(--mut);font-size:14.5px;line-height:1.65}
.purpose{display:flex;gap:10px;margin:20px 0 24px;padding:13px 15px;border-radius:14px;
  border:1px solid rgba(10,132,255,.24);background:rgba(10,132,255,.08);color:#cfe6ff;font-size:12.5px;line-height:1.55}
.purpose b{color:#fff;white-space:nowrap}
.field{display:flex;flex-direction:column;gap:7px;margin-bottom:16px}
.field label{font-size:12.5px;font-weight:700;color:#d4d4d8}
.field input,.field select,.field textarea{width:100%;background:rgba(0,0,0,.35);border:1px solid var(--line2);
  color:var(--txt);border-radius:13px;padding:12px 14px;font:inherit;font-size:14px;outline:none}
.field input:focus,.field select:focus,.field textarea:focus{border-color:var(--acc);box-shadow:0 0 0 3px rgba(10,132,255,.20)}
.field textarea{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;min-height:240px;resize:vertical;line-height:1.55}
.hint{margin:0;color:var(--dim);font-size:12px;line-height:1.5}
.link{border:0;background:none;color:#64b5ff;padding:0;cursor:pointer;font-size:12px;text-decoration:underline;text-underline-offset:3px}
.mini-summary{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px 15px;
  border:1px solid var(--line);border-radius:14px;background:rgba(255,255,255,.025);margin:0 0 20px}
.mini-summary span{color:var(--dim);font-size:12px}
.mini-summary b{font-size:13px;word-break:break-all;text-align:right}
.recipe-card{border:1px solid var(--line);border-radius:18px;background:rgba(0,0,0,.20);padding:18px 20px;margin-bottom:18px}
.recipe-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}
.recipe-head b{font-size:13.5px}
.recipe-list{margin:0;padding-left:20px;color:var(--mut);font-size:13.5px;line-height:1.85}
.recipe-list li::marker{color:var(--acc);font-weight:800}
.recipe-input{display:flex;align-items:center;gap:10px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);
  color:var(--dim);font-size:12px}
.recipe-input b{color:var(--txt);font-size:12.5px}
.badge{display:inline-flex;align-items:center;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:800;letter-spacing:.02em;white-space:nowrap}
.badge.read{background:rgba(48,209,88,.13);color:#7ee89a}
.badge.proposed{background:rgba(255,214,10,.13);color:var(--warn)}
.badge.approved,.badge.succeeded{background:rgba(48,209,88,.15);color:#7ee89a}
.badge.failed,.badge.rejected{background:rgba(255,69,58,.14);color:#ff8a80}
.badge.draft,.badge.disabled{background:rgba(161,161,170,.15);color:#d4d4d8}
.badge.running{background:rgba(10,132,255,.16);color:#64b5ff}
.advanced-inline{margin:0 0 18px;border:1px solid var(--line);border-radius:14px;background:rgba(255,255,255,.02)}
.advanced-inline summary{cursor:pointer;padding:13px 15px;color:var(--mut);font-size:12.5px;font-weight:700;list-style:none}
.advanced-inline summary::-webkit-details-marker{display:none}
.advanced-inline summary:before{content:"▸";display:inline-block;margin-right:8px;color:var(--dim);transition:transform .15s}
.advanced-inline[open] summary:before{transform:rotate(90deg)}
.advanced-inline .advanced-body{padding:0 15px 15px}
.advanced-inline .hint{margin-bottom:10px}
.summary-card{border:1px solid var(--line2);border-radius:18px;background:rgba(0,0,0,.23);padding:20px;margin-bottom:20px}
.summary-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}
.summary-head>span:first-child{font-size:13.5px;font-weight:800}
.summary-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px 22px;margin:0 0 18px}
.summary-grid div{min-width:0}
.summary-grid dt{color:var(--dim);font-size:11px;text-transform:uppercase;letter-spacing:.08em;font-weight:700;margin-bottom:4px}
.summary-grid dd{margin:0;font-size:13.5px;line-height:1.45;word-break:break-word}
.summary-block{border-top:1px solid var(--line);padding-top:15px}
.summary-block>span{display:block;color:var(--dim);font-size:11px;text-transform:uppercase;letter-spacing:.08em;font-weight:700;margin-bottom:9px}
.summary-block ol{margin:0;padding-left:20px;color:var(--mut);font-size:13px;line-height:1.75}
.summary-block li::marker{color:var(--acc)}
.summary-meta{margin-top:16px;padding-top:14px;border-top:1px solid var(--line);color:var(--dim);font-size:11px;line-height:1.6;word-break:break-all}
.check{display:flex;align-items:flex-start;gap:11px;padding:14px 15px;border:1px solid var(--line);border-radius:14px;
  background:rgba(255,255,255,.025);color:var(--mut);font-size:12.5px;line-height:1.5;cursor:pointer;margin-bottom:16px}
.check input{margin:3px 0 0;accent-color:var(--acc2);width:16px;height:16px;flex:none}
.actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:24px;padding-top:20px;border-top:1px solid var(--line)}
.actions-right{display:flex;gap:9px;align-items:center;margin-left:auto}
.btn{font:inherit;font-size:13.5px;font-weight:700;border-radius:999px;padding:11px 19px;cursor:pointer;
  border:1px solid transparent;transition:transform .08s,opacity .15s,background .15s;white-space:nowrap}
.btn:active{transform:scale(.975)}
.btn:disabled{opacity:.42;cursor:not-allowed;transform:none}
.btn.primary{background:#0067d1;color:#fff;box-shadow:0 8px 24px rgba(10,132,255,.22)}
.btn.primary:hover:not(:disabled){background:#005bb8}
.btn.success{background:var(--acc2);color:#04140a;box-shadow:0 8px 24px rgba(48,209,88,.16)}
.btn.success:hover:not(:disabled){background:#4be075}
.btn.ghost{background:transparent;color:var(--txt);border-color:var(--line2)}
.btn.ghost:hover:not(:disabled){background:rgba(255,255,255,.06)}
.btn.sm{padding:7px 13px;font-size:12.5px}
.btn.danger{background:transparent;color:#ff8a80;border-color:rgba(255,69,58,.35)}
.error{margin:0 0 16px;padding:11px 14px;border-radius:12px;border:1px solid rgba(255,69,58,.32);
  background:rgba(255,69,58,.09);color:#ffb4ad;font-size:12.5px;line-height:1.5}
.run-inputs{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.run-field{display:flex;flex-direction:column;gap:6px;padding:13px 14px;border:1px solid var(--line);border-radius:14px;background:rgba(255,255,255,.025)}
.run-field span{font-size:11px;color:var(--dim);font-weight:700;text-transform:uppercase;letter-spacing:.07em}
.run-field input{background:rgba(0,0,0,.30);border:1px solid var(--line2);color:var(--txt);border-radius:10px;
  padding:10px 11px;font:inherit;font-size:13.5px;outline:none}
.run-field input:focus{border-color:var(--acc);box-shadow:0 0 0 3px rgba(10,132,255,.18)}
.result{margin-top:22px;border:1px solid var(--line2);border-radius:18px;background:rgba(0,0,0,.28);padding:18px 20px}
.result-head{display:flex;align-items:center;gap:10px;justify-content:space-between;margin-bottom:12px}
.result-head b{font-size:14px}
.result-meta{color:var(--dim);font-size:11.5px;line-height:1.6;margin-bottom:12px;word-break:break-all}
.result-table{width:100%;border-collapse:collapse;font-size:13px}
.result-table td{padding:10px 8px;border-bottom:1px solid var(--line);color:var(--mut);vertical-align:top}
.result-table tr:last-child td{border-bottom:none}
.result-empty{color:var(--dim);font-size:13px;line-height:1.6}
.result pre{margin:0;white-space:pre-wrap;word-break:break-word;color:#d7d7de;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.6}
.advanced{margin-top:20px;border:1px solid var(--line);border-radius:18px;background:rgba(255,255,255,.022)}
.advanced>summary{cursor:pointer;padding:17px 20px;font-size:13.5px;font-weight:750;list-style:none;display:flex;align-items:center;gap:10px}
.advanced>summary::-webkit-details-marker{display:none}
.advanced>summary:before{content:"▸";color:var(--dim);transition:transform .15s}
.advanced[open]>summary:before{transform:rotate(90deg)}
.advanced>summary span{margin-left:auto;color:var(--dim);font-size:11.5px;font-weight:500}
.advanced-body{padding:0 20px 20px}
.adv-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}
.card{border:1px solid var(--line);border-radius:16px;background:var(--card);padding:18px}
.card h3{margin:0 0 4px;font-size:14px}
.card .sub{margin:0 0 14px;color:var(--dim);font-size:12px;line-height:1.5}
.row{display:flex;gap:9px;flex-wrap:wrap;align-items:end;margin-bottom:11px}
.row .field{margin:0;flex:1;min-width:140px}
.row .field label{font-size:11px;color:var(--dim)}
.row .field input,.row .field select{padding:9px 11px;font-size:12.5px;border-radius:10px}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:var(--dim);text-align:left;padding:8px 7px;border-bottom:1px solid var(--line)}
td{padding:9px 7px;border-bottom:1px solid var(--line);vertical-align:middle}
tr:last-child td{border-bottom:none}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--mut)}
.empty{color:var(--dim);font-size:12px;padding:12px 2px}
.out{background:rgba(0,0,0,.50);border:1px solid var(--line);border-radius:12px;padding:11px 13px;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.55;
  white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;color:#d7d7de;margin:10px 0 0}
.settings-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px}
.settings-grid .field{margin:0}
.settings-grid .field input{padding:10px 12px;font-size:13px}
.foot{color:var(--dim);font-size:11.5px;text-align:center;margin-top:26px;line-height:1.7}
.foot a{color:var(--dim);text-decoration:none;border-bottom:1px dotted var(--line2)}
.foot a:hover{color:var(--txt)}
#toasts{position:fixed;top:72px;right:22px;display:flex;flex-direction:column;gap:10px;z-index:60;max-width:min(360px,90vw)}
.toast{background:rgba(20,20,28,.94);border:1px solid var(--line2);border-radius:14px;padding:12px 16px;
  font-size:13px;box-shadow:0 12px 40px rgba(0,0,0,.5);backdrop-filter:blur(12px);line-height:1.45}
.toast.err{border-color:rgba(255,69,58,.5)}
.toast.okk{border-color:rgba(48,209,88,.45)}
.notice{display:flex;align-items:flex-start;gap:14px;flex-wrap:wrap;margin:0 0 22px;padding:14px 16px;border-radius:14px;
  border:1px solid rgba(255,214,10,.35);background:rgba(255,214,10,.08);color:#fff3bf;font-size:13px;line-height:1.55}
.notice p{margin:0;flex:1;min-width:220px}
.notice code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;background:rgba(0,0,0,.35);padding:1px 6px;border-radius:6px;word-break:break-all}
.inline-row{display:flex;gap:10px;flex-wrap:wrap;align-items:stretch}
.inline-row select{flex:1;min-width:0}
.version-tag{display:inline-flex;align-items:center;gap:4px}
.result-table th{text-align:left;padding:8px;color:var(--mut);font-size:11px;text-transform:uppercase;letter-spacing:.07em;border-bottom:1px solid var(--line2)}
.table-scroll{overflow-x:auto;max-width:100%}
@media(max-width:900px){
  .wizard-shell{grid-template-columns:minmax(0,1fr)}
  .rail{border-right:0;border-bottom:1px solid var(--line);padding:18px}
  .stepper{flex-direction:row;overflow-x:auto;gap:4px;padding-bottom:2px}
  .step-item{min-width:124px;padding:9px 8px}
  .step-item span:last-child{display:none}
  .rail-note{display:none}
  .panel-wrap{padding:26px 22px 30px}
  .adv-grid,.settings-grid{grid-template-columns:1fr}
}
@media(max-width:560px){
  .nav{padding:12px 16px}
  .brand p{display:none}
  .pill{font-size:11px;padding:6px 10px}
  .wrap{padding:22px 14px 50px}
  .summary-grid,.run-inputs{grid-template-columns:1fr}
  .actions{align-items:stretch;flex-direction:column-reverse}
  .actions-right{width:100%;flex-direction:column;margin-left:0}
  .actions .btn{width:100%}
  .summary-head{flex-wrap:wrap}
  .inline-row{flex-direction:column}
  .inline-row .btn{width:100%}
}
</style>
</head>
<body>
<header class="nav">
  <div class="brand">
    <div class="orb"></div>
    <div><h1>website-to-agent</h1><p>GUIDED SETUP</p></div>
  </div>
  <div class="nav-right">
    <button id="settingsBtn" class="btn ghost sm">Settings</button>
    <div class="pill"><span id="healthDot" class="dot"></span><span id="healthText">checking…</span></div>
  </div>
</header>

<main class="wrap">
  <div id="authNotice" class="notice" role="alert" hidden>
    <p><b>Sign in with an owner key.</b> This workspace needs an API key. Create one with
    <code>pnpm keys:create-owner --tenant <span id="authTenant">default</span></code>, then paste it into Connection settings.</p>
    <button type="button" id="authOpenSettings" class="btn ghost sm">Open settings</button>
  </div>
  <section class="hero">
    <p class="eyebrow">ONE TASK · FIVE SHORT STEPS</p>
    <h1>Build a reliable website action.</h1>
    <p>Follow one step at a time. Connect a local website, describe a task, review it, approve it, and run it.
    <b>Nothing runs until you approve it.</b></p>
  </section>

  <section class="wizard-shell" aria-label="Workflow setup wizard">
    <aside class="rail">
      <p class="rail-title">SETUP PROGRESS</p>
      <ol class="stepper" id="stepper" tabindex="0" aria-label="Setup steps">
        <li class="step-item active" data-step="1" aria-current="step">
          <span class="step-num">1</span>
          <div><b>Connect</b><span>Choose the website</span></div>
        </li>
        <li class="step-item" data-step="2">
          <span class="step-num">2</span>
          <div><b>Create</b><span>Name the workflow</span></div>
        </li>
        <li class="step-item" data-step="3">
          <span class="step-num">3</span>
          <div><b>Propose</b><span>Describe the task</span></div>
        </li>
        <li class="step-item" data-step="4">
          <span class="step-num">4</span>
          <div><b>Approve</b><span>Review and sign off</span></div>
        </li>
        <li class="step-item" data-step="5">
          <span class="step-num">5</span>
          <div><b>Run</b><span>Try it out</span></div>
        </li>
      </ol>
      <div class="rail-note">
        <b>One thing at a time.</b> Each step has one job. You can start over at any point, and nothing changes on the website until you run an approved workflow.
      </div>
    </aside>

    <div class="panel-wrap">
      <section class="step-panel" data-panel="1">
        <div class="step-kicker">STEP 1 OF 5</div>
        <h2 class="step-title" id="step1Title" tabindex="-1">Connect the website</h2>
        <p class="step-lead">Tell us where the website lives. For this version, it must be a local demo site.</p>
        <div class="purpose"><b>Why this step?</b> We save the address so later steps know where to go. No browsing happens yet.</div>
        <div class="field">
          <label for="connUrl">Website address</label>
          <input id="connUrl" value="http://127.0.0.1:4100" autocomplete="url" spellcheck="false" />
          <p class="hint">Use the included demo: <button type="button" id="useDemo" class="link">http://127.0.0.1:4100</button></p>
        </div>
        <div id="step1Error" class="error" hidden></div>
        <div class="actions">
          <span></span>
          <div class="actions-right"><button id="step1Next" class="btn primary">Connect website →</button></div>
        </div>
      </section>

      <section class="step-panel" data-panel="2" hidden>
        <div class="step-kicker">STEP 2 OF 5</div>
        <h2 class="step-title" id="step2Title" tabindex="-1">Name the workflow</h2>
        <p class="step-lead">Give this task a short, stable name. You will use this name to find it later.</p>
        <div class="purpose"><b>Why this step?</b> The name is the label for the action. It must match the recipe name exactly.</div>
        <div class="mini-summary"><span>Connected website</span><b id="step2Site">Not connected yet</b></div>
        <div class="field">
          <label for="wfName">Workflow name</label>
          <input id="wfName" value="search_students" autocomplete="off" spellcheck="false" />
          <p class="hint">Lowercase letters, numbers and underscores only. Example: search_students</p>
        </div>
        <div class="field" id="existingWrap" hidden>
          <label for="wfExisting">Continue an existing workflow</label>
          <div class="inline-row">
            <select id="wfExisting"></select>
            <button type="button" id="step2Existing" class="btn ghost">Continue with this workflow →</button>
          </div>
          <p class="hint">Picks up where it left off: run the approved version, review a pending one, or finish a draft.</p>
        </div>
        <div id="step2Error" class="error" hidden></div>
        <div class="actions">
          <button id="step2Back" class="btn ghost">← Back</button>
          <div class="actions-right"><button id="step2Next" class="btn primary">Create workflow →</button></div>
        </div>
      </section>

      <section class="step-panel" data-panel="3" hidden>
        <div class="step-kicker">STEP 3 OF 5</div>
        <h2 class="step-title" id="step3Title" tabindex="-1">Describe the task</h2>
        <p class="step-lead">We prepared a safe, read-only recipe for the demo school site. Use it as-is, or open the advanced editor to change it.</p>
        <div class="purpose"><b>Why this step?</b> This recipe is the exact set of actions the browser will follow. It can read information, but it cannot change anything.</div>
        <div class="recipe-card">
          <div class="recipe-head"><b>What this recipe will do</b><span class="version-tag"><span class="badge draft">Version <span id="step3Version">1</span></span><span class="badge read">Read only</span></span></div>
          <ol id="recipeSteps" class="recipe-list"></ol>
          <div class="recipe-input"><span>Needs input</span><b id="recipeInputs">Student ID</b></div>
        </div>
        <details class="advanced-inline">
          <summary>Advanced: edit the recipe JSON</summary>
          <div class="advanced-body">
            <p class="hint">Only change this if you know the workflow format. The recipe name must match the workflow name above.</p>
            <div class="field">
              <label for="propJson">Recipe definition</label>
              <textarea id="propJson" spellcheck="false"></textarea>
            </div>
          </div>
        </details>
        <div id="step3Error" class="error" hidden></div>
        <div class="actions">
          <button id="step3Reset" class="btn ghost">Start over</button>
          <div class="actions-right"><button id="step3Next" class="btn primary">Propose workflow →</button></div>
        </div>
      </section>

      <section class="step-panel" data-panel="4" hidden>
        <div class="step-kicker">STEP 4 OF 5</div>
        <h2 class="step-title" id="step4Title" tabindex="-1">Review and approve</h2>
        <p class="step-lead">Check the summary below. Approving tells the system this exact recipe is safe to run.</p>
        <div class="purpose"><b>Why this step?</b> Nothing runs without a human sign-off. This is the safety gate.</div>
        <div class="summary-card">
          <div class="summary-head"><span>Summary of your choices</span><span id="reviewStatus" class="badge proposed">Proposed</span></div>
          <dl class="summary-grid">
            <div><dt>Website</dt><dd id="reviewSite">—</dd></div>
            <div><dt>Workflow name</dt><dd id="reviewName">—</dd></div>
            <div><dt>Access</dt><dd>Read only</dd></div>
            <div><dt>Input</dt><dd id="reviewInputs">—</dd></div>
          </dl>
          <div class="summary-block">
            <span>What it will do</span>
            <ol id="reviewSteps"></ol>
          </div>
          <div class="summary-meta" id="reviewMeta"></div>
        </div>
        <label class="check">
          <input type="checkbox" id="approveCheck" />
          <span>I understand this workflow can read information from the website, but cannot change anything.</span>
        </label>
        <div id="step4Error" class="error" hidden></div>
        <div class="actions">
          <button id="step4Reset" class="btn ghost">Start over</button>
          <div class="actions-right"><button id="step4Next" class="btn primary" disabled>Approve &amp; continue →</button></div>
        </div>
      </section>

      <section class="step-panel" data-panel="5" hidden>
        <div class="step-kicker">STEP 5 OF 5</div>
        <h2 class="step-title" id="step5Title" tabindex="-1">Run the workflow</h2>
        <p class="step-lead">Final check. Review the approved setup, fill in the input, then run the task.</p>
        <div class="purpose"><b>Why this step?</b> The approved recipe runs in a hidden browser and returns the result here.</div>
        <div class="summary-card">
          <div class="summary-head"><span>Approved setup</span><span class="badge approved">Approved</span></div>
          <dl class="summary-grid">
            <div><dt>Website</dt><dd id="runSite">—</dd></div>
            <div><dt>Workflow name</dt><dd id="runName">—</dd></div>
            <div><dt>Access</dt><dd>Read only</dd></div>
            <div><dt>What it does</dt><dd id="runSummary">—</dd></div>
          </dl>
        </div>
        <div class="field">
          <label>Run with these inputs</label>
          <div id="runInputs" class="run-inputs"></div>
        </div>
        <div id="step5Error" class="error" hidden></div>
        <div class="actions">
          <button id="step5Reset" class="btn ghost">Start over</button>
          <div class="actions-right">
            <button id="step5NewVersion" class="btn ghost">Propose a new version</button>
            <button id="step5Run" class="btn success">Run workflow →</button>
          </div>
        </div>
        <div id="runResult" class="result" hidden></div>
      </section>
    </div>
  </section>

  <details class="advanced" id="advancedTools">
    <summary>Advanced tools <span>Existing workflows, API keys, metrics</span></summary>
    <div class="advanced-body">
      <div class="adv-grid">
        <section class="card">
          <h3>Existing workflows</h3>
          <p class="sub">Workflows already created in this workspace.</p>
          <table>
            <thead><tr><th>Name</th><th>Status</th><th>Live</th><th>ID</th></tr></thead>
            <tbody id="wfRows"><tr><td colspan="4" class="empty">Loading…</td></tr></tbody>
          </table>
        </section>
        <section class="card">
          <h3>API keys</h3>
          <p class="sub">Owner only. The secret is shown once — copy it immediately.</p>
          <div class="row">
            <label class="field">Key name<input id="keyName" placeholder="e.g. prod-agent" /></label>
            <label class="field" style="max-width:120px">Role<select id="keyRole"><option>owner</option><option>operator</option><option>viewer</option></select></label>
          </div>
          <div class="row">
            <button id="keyCreate" class="btn sm">Create key</button>
            <button id="keyList" class="btn ghost sm">Refresh list</button>
          </div>
          <table>
            <thead><tr><th>Name</th><th>Role</th><th>State</th><th></th></tr></thead>
            <tbody id="keyRows"><tr><td colspan="4" class="empty">Not loaded.</td></tr></tbody>
          </table>
          <div id="keyOut" class="out" hidden></div>
        </section>
        <section class="card">
          <h3>System pulse</h3>
          <p class="sub">Executions, failures and rate limits.</p>
          <button id="metLoad" class="btn ghost sm">Load metrics</button>
          <div id="metOut" class="out">Press “Load metrics”.</div>
        </section>
      </div>
    </div>
  </details>

  <details class="advanced" id="settingsPanel">
    <summary>Connection settings <span>Usually leave these as they are</span></summary>
    <div class="advanced-body">
      <div class="card">
        <p class="sub">Paste an owner key to sign in. Local development without a key uses the tenant below until that tenant has an owner key.</p>
        <div class="settings-grid">
          <label class="field">API base URL<input id="baseUrl" /></label>
          <label class="field">Tenant<input id="tenantId" /></label>
          <label class="field">API key<input id="mcpKey" placeholder="w2a_…" autocomplete="off" spellcheck="false" /></label>
        </div>
        <button id="saveAuth" class="btn">Save settings</button>
      </div>
    </div>
  </details>

  <p class="foot">website-to-agent · local-first automation · <a href="/health">health</a> · <a href="/ready">ready</a></p>
</main>
<div id="toasts"></div>

<script>
var $ = function(id){ return document.getElementById(id); };
var STORAGE_KEY = "w2a.wizard.v1";
var state = {
  step: 1,
  connectionId: null,
  baseUrl: "",
  workflowId: null,
  stableName: "",
  definition: null,
  status: null,
  result: null,
  version: 1,
  latestVersion: 0
};
var workflowCache = [];

function esc(s){
  return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}
function humanize(s){
  var parts = String(s == null ? "" : s).split("_");
  for (var i = 0; i < parts.length; i++) {
    parts[i] = parts[i].charAt(0).toUpperCase() + parts[i].slice(1);
  }
  return parts.join(" ");
}
function labelFor(key){
  var special = {
    student_id: "Student ID",
    test_date: "Test date",
    workflow_id: "Workflow ID",
    connection_id: "Connection ID"
  };
  return special[key] || humanize(key);
}
function shortId(id){ return id ? String(id).slice(0, 8) + "…" : "—"; }
function validName(name){ return /^[a-z][a-z0-9_]*$/.test(name) && name.length <= 80; }

function base(){
  var b = localStorage.getItem("w2a.base") || window.location.origin;
  while (b.length > 1 && b.charAt(b.length - 1) === "/") b = b.slice(0, -1);
  return b;
}
function authHeaders(){
  var headers = { "content-type": "application/json" };
  var key = (localStorage.getItem("w2a.key") || "").trim();
  var tenant = (localStorage.getItem("w2a.tenant") || "default").trim();
  if (key) headers["x-mcp-key"] = key;
  else if (tenant) headers["x-tenant-id"] = tenant;
  return headers;
}
function api(path, opts){
  opts = opts || {};
  var headers = authHeaders();
  if (opts.headers) {
    for (var k in opts.headers) headers[k] = opts.headers[k];
  }
  return fetch(base() + path, {
    method: opts.method || "GET",
    headers: headers,
    body: opts.body
  }).then(function(r){
    setAuthNotice(r.status === 401);
    return r.json().catch(function(){ return {}; }).then(function(j){
      if (r.status < 200 || r.status >= 300) {
        var failure = new Error((j && j.error) || ("HTTP " + r.status + " " + path));
        failure.status = r.status;
        failure.workflowId = j && j.workflowId;
        throw failure;
      }
      return j;
    });
  });
}
function currentTenant(){
  return (localStorage.getItem("w2a.tenant") || "default").trim() || "default";
}
function setAuthNotice(show){
  $("authTenant").textContent = currentTenant();
  $("authNotice").hidden = !show;
}
function openSettings(){
  $("settingsPanel").open = true;
  $("settingsPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  $("mcpKey").focus({ preventScroll: true });
}
function toast(msg, kind){
  var t = document.createElement("div");
  t.className = "toast" + (kind === "err" ? " err" : kind === "ok" ? " okk" : "");
  t.textContent = msg;
  $("toasts").appendChild(t);
  setTimeout(function(){
    t.style.opacity = "0";
    setTimeout(function(){ t.remove(); }, 300);
  }, 3800);
}
function showError(id, message){
  var el = $(id);
  if (!el) return;
  if (message) {
    el.textContent = message;
    el.hidden = false;
  } else {
    el.textContent = "";
    el.hidden = true;
  }
}
function setBusy(btn, on, label){
  if (!btn) return;
  if (on) {
    btn.dataset.original = btn.textContent;
    btn.textContent = label || "Working…";
    btn.disabled = true;
  } else {
    btn.textContent = btn.dataset.original || btn.textContent;
    btn.disabled = false;
  }
}
function friendlyError(err){
  var m = err && err.message ? err.message : String(err);
  if (m.indexOf("localhost") >= 0) {
    return "That address is not allowed. Use a local address such as http://127.0.0.1:4100.";
  }
  if (m === "needs_approval") return "This workflow still needs approval before it can run.";
  if (m === "unauthorized") return "Not signed in. Paste an owner key in Connection settings.";
  if (m === "workflow_disabled") return "This workflow is disabled. An owner can re-enable it.";
  if (m === "connection_disabled") return "This website connection is disabled. An owner can re-enable it.";
  if (m === "stableName already exists") {
    return "A workflow with this name already exists. Continue it with “Continue an existing workflow”, or choose another name.";
  }
  return m;
}
function saveState(){
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
}
function restoreState(){
  try {
    var raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    var saved = JSON.parse(raw);
    if (saved && saved.step >= 1 && saved.step <= 5) {
      state = {
        step: saved.step,
        connectionId: saved.connectionId || null,
        baseUrl: saved.baseUrl || "",
        workflowId: saved.workflowId || null,
        stableName: saved.stableName || "",
        definition: saved.definition || null,
        status: saved.status || null,
        result: saved.result || null,
        version: saved.version || 1,
        latestVersion: saved.latestVersion || 0
      };
    }
  } catch (e) {}
}
function resetState(){
  state = {
    step: 1,
    connectionId: null,
    baseUrl: "",
    workflowId: null,
    stableName: "",
    definition: null,
    status: null,
    result: null,
    version: 1,
    latestVersion: 0
  };
  try { sessionStorage.removeItem(STORAGE_KEY); } catch (e) {}
  showError("step1Error", "");
  showError("step2Error", "");
  showError("step3Error", "");
  showError("step4Error", "");
  showError("step5Error", "");
  $("runResult").hidden = true;
  $("runResult").innerHTML = "";
  render(false);
}
function resetWithConfirm(){
  if (!confirm("Start over? This clears the current setup on this screen. Workflows already created stay in the workspace.")) return;
  resetState();
}
function defaultDefinition(name, version){
  return {
    name: name || "search_students",
    version: version || 1,
    risk: "read_only",
    inputs: {
      student_id: { type: "string", required: true, maxLength: 40 }
    },
    preconditions: ["authenticated_session"],
    steps: [
      { navigate: "/students" },
      { fill: { locator: { role: "textbox", name: "Student ID" }, valueFrom: "inputs.student_id" } },
      { click: { locator: { role: "button", name: "Search" } } },
      { assert: { locator: { role: "heading", name: "Student Results" } } },
      { extract: { fields: ["student_id", "name", "results"], columns: { student_id: "ID", name: "Name", results: "Results" } } }
    ],
    output: { type: "object", fields: ["student_id", "name", "results"] }
  };
}
function cloneDefinition(def){ return JSON.parse(JSON.stringify(def)); }
function setEditor(def){
  state.definition = def;
  $("propJson").value = JSON.stringify(def, null, 2);
}
function describeSteps(def){
  var out = [];
  if (!def || !def.steps) return out;
  for (var i = 0; i < def.steps.length; i++) {
    var step = def.steps[i];
    if (step.navigate) out.push("Open " + step.navigate);
    else if (step.fill) out.push("Fill in the " + step.fill.locator.name + " field");
    else if (step.click) out.push("Click “" + step.click.locator.name + "”");
    else if (step.select) out.push("Choose a value in “" + step.select.locator.name + "”");
    else if (step.waitFor) out.push("Wait for “" + (step.waitFor.locator ? step.waitFor.locator.name : "the page") + "”");
    else if (step.assert) out.push("Confirm “" + step.assert.locator.name + "” appears");
    else if (step.extract) out.push("Read the " + step.extract.fields.map(labelFor).join(", ") + (step.extract.columns ? " columns" : " values") + " from the results table");
  }
  return out;
}
function inputNames(def){
  if (!def || !def.inputs) return [];
  return Object.keys(def.inputs);
}
function inputSummary(def){
  var names = inputNames(def);
  if (!names.length) return "No inputs";
  var parts = [];
  for (var i = 0; i < names.length; i++) {
    var key = names[i];
    var required = def.inputs[key] && def.inputs[key].required;
    parts.push(labelFor(key) + (required ? " (required)" : " (optional)"));
  }
  return parts.join(", ");
}
function renderList(id, items){
  var el = $(id);
  if (!el) return;
  el.innerHTML = "";
  for (var i = 0; i < items.length; i++) {
    var li = document.createElement("li");
    li.textContent = items[i];
    el.appendChild(li);
  }
}
function readDefinitionFromEditor(){
  try {
    var parsed = JSON.parse($("propJson").value);
    if (!parsed || typeof parsed !== "object" || !parsed.steps) return null;
    return parsed;
  } catch (e) {
    return null;
  }
}
function renderRecipePreview(){
  var def = readDefinitionFromEditor();
  var list = describeSteps(def);
  renderList("recipeSteps", list.length ? list : ["The recipe is not valid JSON yet."]);
  $("recipeInputs").textContent = def ? inputSummary(def) : "—";
}
function renderStepper(){
  var items = document.querySelectorAll("#stepper .step-item");
  for (var i = 0; i < items.length; i++) {
    var n = Number(items[i].getAttribute("data-step"));
    items[i].className = "step-item" + (n < state.step ? " done" : n === state.step ? " active" : "");
    if (n === state.step) items[i].setAttribute("aria-current", "step");
    else items[i].removeAttribute("aria-current");
  }
}
function render(focus){
  renderStepper();
  var panels = document.querySelectorAll("[data-panel]");
  for (var i = 0; i < panels.length; i++) {
    panels[i].hidden = Number(panels[i].getAttribute("data-panel")) !== state.step;
  }

  $("step2Site").textContent = state.baseUrl || "Not connected yet";

  if (state.step === 3) {
    if (!state.definition) state.definition = defaultDefinition(state.stableName, state.version);
    if (!$("propJson").value) $("propJson").value = JSON.stringify(state.definition, null, 2);
    $("step3Version").textContent = String(state.version);
    renderRecipePreview();
  }

  if (state.step === 4) {
    var def = state.definition || readDefinitionFromEditor() || defaultDefinition(state.stableName, state.version);
    var steps = describeSteps(def);
    $("reviewSite").textContent = state.baseUrl || "—";
    $("reviewName").textContent = state.stableName || "—";
    $("reviewInputs").textContent = inputSummary(def);
    renderList("reviewSteps", steps.length ? steps : ["No steps described."]);
    $("reviewMeta").textContent =
      "Version " + state.version +
      " · Connection ID: " + (state.connectionId || "—") +
      " · Workflow ID: " + (state.workflowId || "—");
    $("approveCheck").checked = false;
    $("step4Next").disabled = true;
  }

  if (state.step === 5) {
    var def5 = state.definition || defaultDefinition(state.stableName);
    var steps5 = describeSteps(def5);
    $("runSite").textContent = state.baseUrl || "—";
    $("runName").textContent = state.stableName || "—";
    $("runSummary").textContent = steps5.length ? steps5[0] + (steps5.length > 1 ? " and " + (steps5.length - 1) + " more step" + (steps5.length > 2 ? "s" : "") : "") : "—";
    renderRunInputs(def5);
    if (state.result) renderResult(state.result);
    else $("runResult").hidden = true;
  }

  if (focus) {
    var title = $("step" + state.step + "Title");
    if (title) {
      title.focus({ preventScroll: true });
      var shell = document.querySelector(".wizard-shell");
      if (shell) shell.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }
}
function renderRunInputs(def){
  var wrap = $("runInputs");
  wrap.innerHTML = "";
  var names = inputNames(def);
  if (!names.length) {
    var empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "This workflow needs no inputs.";
    wrap.appendChild(empty);
    return;
  }
  for (var i = 0; i < names.length; i++) {
    var key = names[i];
    var spec = def.inputs[key] || {};
    var label = document.createElement("label");
    label.className = "run-field";
    var caption = document.createElement("span");
    caption.textContent = labelFor(key) + (spec.required ? " · required" : " · optional");
    var input = document.createElement("input");
    input.id = "runInput_" + key;
    input.type = "text";
    input.maxLength = spec.maxLength || 200;
    input.placeholder = key === "student_id" ? "STU-001" : "";
    if (key === "student_id") input.value = "STU-001";
    label.appendChild(caption);
    label.appendChild(input);
    wrap.appendChild(label);
  }
}
function renderResult(result){
  var box = $("runResult");
  box.hidden = false;
  box.innerHTML = "";
  var head = document.createElement("div");
  head.className = "result-head";
  var title = document.createElement("b");
  title.textContent = "Run result";
  var badge = document.createElement("span");
  var status = result.status || (result.ok ? "succeeded" : "failed");
  badge.className = "badge " + status;
  badge.textContent = status;
  head.appendChild(title);
  head.appendChild(badge);
  box.appendChild(head);

  var meta = document.createElement("div");
  meta.className = "result-meta";
  meta.textContent =
    (result.executionId ? "Execution ID: " + result.executionId : "") +
    (result.version ? " · v" + result.version : "") +
    (typeof result.durationMs === "number" ? " · " + result.durationMs + " ms" : "");
  box.appendChild(meta);

  if (result.error) {
    var err = document.createElement("div");
    err.className = "error";
    err.textContent = result.error;
    box.appendChild(err);
  }

  var rows = result.extracted && result.extracted.rows;
  if (rows && rows.length) {
    var table = document.createElement("table");
    table.className = "result-table";
    var keyed = rows[0] && !Array.isArray(rows[0]) && typeof rows[0] === "object";
    var fields = keyed ? (result.extracted.fields || Object.keys(rows[0])) : null;
    if (keyed) {
      var thead = document.createElement("thead");
      var htr = document.createElement("tr");
      for (var h = 0; h < fields.length; h++) {
        var th = document.createElement("th");
        th.scope = "col";
        th.textContent = labelFor(fields[h]);
        htr.appendChild(th);
      }
      thead.appendChild(htr);
      table.appendChild(thead);
    }
    var tbody = document.createElement("tbody");
    for (var i = 0; i < rows.length; i++) {
      var tr = document.createElement("tr");
      var cells = keyed ? fields.map(function(f){ return rows[i][f]; }) : rows[i];
      for (var j = 0; j < cells.length; j++) {
        var td = document.createElement("td");
        td.textContent = cells[j] == null ? "" : String(cells[j]);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    var scroller = document.createElement("div");
    scroller.className = "table-scroll";
    scroller.appendChild(table);
    box.appendChild(scroller);
  } else if (result.extracted) {
    var pre = document.createElement("pre");
    pre.textContent = JSON.stringify(result.extracted, null, 2);
    box.appendChild(pre);
  } else if (result.ok) {
    var ok = document.createElement("p");
    ok.className = "result-empty";
    ok.textContent = "The workflow finished successfully.";
    box.appendChild(ok);
  }
}

$("useDemo").onclick = function(){
  $("connUrl").value = "http://127.0.0.1:4100";
  $("connUrl").focus();
};
$("step1Next").onclick = function(){
  var btn = this;
  var url = $("connUrl").value.trim();
  showError("step1Error", "");
  if (!url) {
    showError("step1Error", "Enter a website address first.");
    return;
  }
  setBusy(btn, true, "Connecting…");
  api("/connections", { method: "POST", body: JSON.stringify({ baseUrl: url }) })
    .then(function(j){
      if (!j.id) throw new Error("The server did not return a connection ID.");
      state.connectionId = j.id;
      state.baseUrl = url;
      state.workflowId = null;
      state.stableName = "";
      state.definition = null;
      state.status = null;
      state.result = null;
      state.step = 2;
      saveState();
      render(true);
    })
    .catch(function(err){
      showError("step1Error", friendlyError(err));
    })
    .finally(function(){
      setBusy(btn, false);
    });
};
$("step2Back").onclick = function(){
  state.step = 1;
  saveState();
  render(true);
};
$("step2Next").onclick = function(){
  var btn = this;
  var name = $("wfName").value.trim();
  showError("step2Error", "");
  if (!validName(name)) {
    showError("step2Error", "Use lowercase letters, numbers and underscores, starting with a letter. Example: search_students");
    return;
  }
  setBusy(btn, true, "Creating…");
  api("/workflows", {
    method: "POST",
    body: JSON.stringify({ stableName: name, connectionId: state.connectionId })
  })
    .then(function(j){
      if (!j.id) throw new Error("The server did not return a workflow ID.");
      state.workflowId = j.id;
      state.stableName = name;
      state.version = 1;
      state.latestVersion = 0;
      setEditor(defaultDefinition(name, 1));
      state.status = "draft";
      state.step = 3;
      saveState();
      render(true);
      loadWorkflows();
    })
    .catch(function(err){
      showError("step2Error", friendlyError(err));
      if (err && err.workflowId) {
        loadWorkflows().then(function(){
          $("wfExisting").value = err.workflowId;
          $("wfExisting").focus();
        });
      }
    })
    .finally(function(){
      setBusy(btn, false);
    });
};
$("propJson").addEventListener("input", function(){
  showError("step3Error", "");
  renderRecipePreview();
});
$("step3Next").onclick = function(){
  var btn = this;
  var def = readDefinitionFromEditor();
  showError("step3Error", "");
  if (!def) {
    showError("step3Error", "The recipe JSON is not valid. Fix it in the advanced editor, or start over to use the prepared recipe.");
    return;
  }
  if (def.name !== state.stableName) {
    showError("step3Error", "The recipe name must match the workflow name: " + state.stableName);
    return;
  }
  if (def.version !== state.version) {
    showError("step3Error", "The recipe version must be " + state.version + ".");
    return;
  }
  setBusy(btn, true, "Proposing…");
  api("/workflows/" + state.workflowId + "/propose", {
    method: "POST",
    body: JSON.stringify({ definition: def })
  })
    .then(function(j){
      state.definition = def;
      state.status = j.status || "proposed";
      if (j.version) { state.version = j.version; state.latestVersion = j.version; }
      state.step = 4;
      saveState();
      render(true);
      loadWorkflows();
    })
    .catch(function(err){
      showError("step3Error", friendlyError(err));
    })
    .finally(function(){
      setBusy(btn, false);
    });
};
$("step3Reset").onclick = resetWithConfirm;
$("approveCheck").onchange = function(){
  $("step4Next").disabled = !this.checked;
};
$("step4Next").onclick = function(){
  var btn = this;
  showError("step4Error", "");
  if (!$("approveCheck").checked) {
    showError("step4Error", "Tick the confirmation box before approving.");
    return;
  }
  setBusy(btn, true, "Approving…");
  api("/workflows/" + state.workflowId + "/approve", { method: "POST", body: JSON.stringify({ version: state.version }) })
    .then(function(){
      state.status = "approved";
      state.result = null;
      state.step = 5;
      saveState();
      render(true);
      loadWorkflows();
      toast("Version " + state.version + " approved. You can run it now.", "ok");
    })
    .catch(function(err){
      showError("step4Error", friendlyError(err));
    })
    .finally(function(){
      setBusy(btn, false);
      $("step4Next").disabled = !$("approveCheck").checked;
    });
};
$("step4Reset").onclick = resetWithConfirm;
$("step5Run").onclick = function(){
  var btn = this;
  showError("step5Error", "");
  var def = state.definition || defaultDefinition(state.stableName);
  var inputs = {};
  var names = inputNames(def);
  for (var i = 0; i < names.length; i++) {
    var key = names[i];
    var spec = def.inputs[key] || {};
    var field = $("runInput_" + key);
    var value = field ? field.value : "";
    if (spec.required && !value.trim()) {
      showError("step5Error", "Fill in the required input: " + labelFor(key) + ".");
      if (field) field.focus();
      return;
    }
    if (value) inputs[key] = value;
  }
  setBusy(btn, true, "Running…");
  $("runResult").hidden = true;
  api("/executions", {
    method: "POST",
    body: JSON.stringify({ workflowId: state.workflowId, inputs: inputs })
  })
    .then(function(j){
      state.result = j;
      saveState();
      renderResult(j);
      loadWorkflows();
      toast(j.ok ? "Run succeeded." : "Run finished with status: " + (j.status || "unknown"), j.ok ? "ok" : "err");
    })
    .catch(function(err){
      showError("step5Error", friendlyError(err));
      toast(friendlyError(err), "err");
    })
    .finally(function(){
      setBusy(btn, false);
    });
};
$("step5Reset").onclick = resetWithConfirm;
$("step5NewVersion").onclick = function(){
  var def = cloneDefinition(state.definition || defaultDefinition(state.stableName, state.version));
  state.version = (state.latestVersion || state.version) + 1;
  def.version = state.version;
  setEditor(def);
  state.result = null;
  state.step = 3;
  saveState();
  render(true);
};
function continueExisting(id){
  return api("/workflows/" + encodeURIComponent(id)).then(function(j){
    var wf = j.workflow;
    var versions = j.versions || [];
    if (wf.status === "disabled") throw new Error("workflow_disabled");
    var byVersion = {};
    var latest = 0;
    for (var i = 0; i < versions.length; i++) {
      byVersion[versions[i].version] = versions[i];
      if (versions[i].version > latest) latest = versions[i].version;
    }
    state.connectionId = wf.connectionId;
    state.baseUrl = wf.baseUrl;
    state.workflowId = wf.id;
    state.stableName = wf.stableName;
    state.latestVersion = latest;
    state.result = null;
    if (wf.pendingVersion) {
      state.version = wf.pendingVersion;
      setEditor(byVersion[wf.pendingVersion].definition);
      state.status = "proposed";
      state.step = 4;
    } else if (wf.liveVersion) {
      state.version = wf.liveVersion;
      setEditor(byVersion[wf.liveVersion].definition);
      state.status = "approved";
      state.step = 5;
    } else {
      state.version = latest + 1;
      setEditor(defaultDefinition(wf.stableName, state.version));
      state.status = wf.status;
      state.step = 3;
    }
    saveState();
    render(true);
  });
}
$("step2Existing").onclick = function(){
  var btn = this;
  var id = $("wfExisting").value;
  showError("step2Error", "");
  if (!id) return;
  setBusy(btn, true, "Loading…");
  continueExisting(id)
    .catch(function(err){ showError("step2Error", friendlyError(err)); })
    .finally(function(){ setBusy(btn, false); });
};
$("authOpenSettings").onclick = openSettings;
function optionLabel(w){
  if (w.status === "approved") {
    return w.stableName + " · approved v" + w.liveVersion + (w.pendingVersion ? " · v" + w.pendingVersion + " pending review" : "");
  }
  if (w.status === "proposed" && w.pendingVersion) return w.stableName + " · proposed v" + w.pendingVersion;
  return w.stableName + " · " + w.status;
}
function renderExisting(){
  var select = $("wfExisting");
  var usable = workflowCache.filter(function(w){ return w.status !== "disabled"; });
  select.innerHTML = "";
  for (var i = 0; i < usable.length; i++) {
    var opt = document.createElement("option");
    opt.value = usable[i].id;
    opt.textContent = optionLabel(usable[i]);
    select.appendChild(opt);
  }
  $("existingWrap").hidden = usable.length === 0;
}

function health(){
  return fetch(base() + "/health")
    .then(function(r){ return r.json(); })
    .then(function(j){
      var ok = !!(j && j.ok);
      $("healthDot").className = "dot " + (ok ? "ok" : "bad");
      $("healthText").textContent = ok ? "healthy · local" : "unhealthy";
      return ok;
    })
    .catch(function(){
      $("healthDot").className = "dot bad";
      $("healthText").textContent = "unreachable";
      return false;
    });
}
function loadWorkflows(){
  return api("/workflows").then(function(j){
    workflowCache = j.workflows || [];
    var rows = workflowCache.map(function(w){
      var live = w.liveVersion ? "v" + w.liveVersion : "—";
      if (w.pendingVersion && w.liveVersion) live += " (v" + w.pendingVersion + " pending)";
      return "<tr><td><b>" + esc(w.stableName) + "</b></td>" +
        "<td><span class='badge " + esc(w.status) + "'>" + esc(w.status) + "</span></td>" +
        "<td>" + esc(live) + "</td>" +
        "<td><span class='mono'>" + esc(shortId(w.id)) + "</span></td></tr>";
    }).join("");
    $("wfRows").innerHTML = rows || "<tr><td colspan='4' class='empty'>No workflows yet. Use the guided setup above.</td></tr>";
    renderExisting();
  }).catch(function(err){
    workflowCache = [];
    renderExisting();
    $("wfRows").innerHTML = "<tr><td colspan='4' class='empty'>" + esc(friendlyError(err)) + "</td></tr>";
  });
}
function loadKeys(){
  return api("/mcp-keys").then(function(j){
    var rows = (j.keys || []).map(function(k){
      return "<tr><td><b>" + esc(k.name) + "</b><br/><span class='mono'>" + esc(shortId(k.id)) + "</span></td>" +
        "<td>" + esc(k.role) + "</td>" +
        "<td>" + (k.revoked ? "<span class='badge rejected'>revoked</span>" : "<span class='badge approved'>active</span>") + "</td>" +
        "<td>" + (k.revoked ? "" : "<button class='btn danger sm' data-revoke='" + esc(k.id) + "'>revoke</button>") + "</td></tr>";
    }).join("");
    $("keyRows").innerHTML = rows || "<tr><td colspan='4' class='empty'>No keys yet.</td></tr>";
  }).catch(function(err){
    $("keyRows").innerHTML = "<tr><td colspan='4' class='empty'>" + esc(err.message || err) + " (owner only)</td></tr>";
  });
}
$("keyCreate").onclick = function(){
  var btn = this;
  var name = $("keyName").value.trim();
  if (!name) {
    toast("Enter a key name first.", "err");
    return;
  }
  setBusy(btn, true, "Creating…");
  api("/mcp-keys", { method: "POST", body: JSON.stringify({ name: name, role: $("keyRole").value }) })
    .then(function(j){
      var saved = false;
      if (j.role === "owner" && !(localStorage.getItem("w2a.key") || "").trim()) {
        // The tenant header stops working once an owner key exists, so keep using this key.
        localStorage.setItem("w2a.key", j.plaintext);
        $("mcpKey").value = j.plaintext;
        saved = true;
      }
      $("keyOut").hidden = false;
      $("keyOut").textContent = "New key secret (copy now, shown once): " + j.plaintext +
        (saved ? "\\nThis owner key is also saved in this browser's settings, so this page keeps working." : "");
      toast("Key created. Copy the secret now.", "ok");
      loadKeys();
    })
    .catch(function(err){ toast(err.message || String(err), "err"); })
    .finally(function(){ setBusy(btn, false); });
};
$("keyList").onclick = function(){ loadKeys(); };
document.addEventListener("click", function(e){
  var target = e.target && e.target.closest ? e.target.closest("button[data-revoke]") : null;
  if (!target) return;
  if (!confirm("Revoke this key? This cannot be undone.")) return;
  api("/mcp-keys/" + target.getAttribute("data-revoke") + "/revoke", { method: "POST" })
    .then(function(){ toast("Key revoked.", "ok"); loadKeys(); })
    .catch(function(err){ toast(err.message || String(err), "err"); });
});
$("metLoad").onclick = function(){
  var btn = this;
  setBusy(btn, true, "Loading…");
  api("/metrics")
    .then(function(j){ $("metOut").textContent = JSON.stringify(j, null, 2); })
    .catch(function(err){ $("metOut").textContent = String(err.message || err); })
    .finally(function(){ setBusy(btn, false); });
};
$("settingsBtn").onclick = openSettings;
$("saveAuth").onclick = function(){
  localStorage.setItem("w2a.base", $("baseUrl").value.trim());
  localStorage.setItem("w2a.tenant", $("tenantId").value.trim());
  localStorage.setItem("w2a.key", $("mcpKey").value.trim());
  toast("Settings saved.", "ok");
  health();
  loadWorkflows();
};

function initSettings(){
  $("baseUrl").value = localStorage.getItem("w2a.base") || window.location.origin;
  $("tenantId").value = localStorage.getItem("w2a.tenant") || "default";
  $("mcpKey").value = localStorage.getItem("w2a.key") || "";
}
function init(){
  restoreState();
  if (state.step >= 3 && !state.definition) {
    state.definition = defaultDefinition(state.stableName || "search_students", state.version);
  }
  initSettings();
  render(false);
  health();
  loadWorkflows();
}
init();
</script>
</body>
</html>`;

export function registerAdminRoutes(app: FastifyInstance): void {
  app.get("/admin", async (_req, reply) => {
    reply.type("text/html").send(ADMIN_HTML);
  });
  app.get("/", async (_req, reply) => {
    reply.redirect("/admin");
  });
}
