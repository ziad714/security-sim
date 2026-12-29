/* ================= حارس — محاكاة أمن ================= */
'use strict';

/* ---------- helpers ---------- */
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
const pick = a => a[Math.floor(Math.random()*a.length)];
const rnd = (a,b) => Math.floor(Math.random()*(b-a+1))+a;
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const pad = n => String(n).padStart(2,'0');
const money = n => Math.round(n).toLocaleString('en-US') + ' ج.م';
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function shuffle(a){ a=a.slice(); for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
const SAVE_KEY = 'hares_sim_v1';

/* ---------- state ---------- */
let S = null;
function freshState(){
  return {
    v:1,
    player:{ name:'', xp:0, money:0, rep:60, warnings:0, hired:false, company:null, rank:0,
             cv:null, shifts:0, startDay:1, fired:0 },
    day:1,
    market:[],
    offers:[],
    cur:null,
    logs:{ entries:[], exits:[], incidents:[] },
    history:[],
    keyLog:{ out:{}, log:[] },
    settings:{ voice:true, tts:true, sound:true, vol:0.75 },
    seen:false
  };
}
function save(){ try{ localStorage.setItem(SAVE_KEY, JSON.stringify(S)); }catch(e){} }
function load(){
  try{
    const raw = localStorage.getItem(SAVE_KEY);
    if(!raw) return null;
    const d = JSON.parse(raw);
    if(!d || !d.player) return null;
    const base = freshState();
    return Object.assign(base, d, { settings:Object.assign(base.settings, d.settings||{}) });
  }catch(e){ return null; }
}

/* ---------- sound engine ---------- */
let AC = null, MASTER = null, AMB = null, NOISE = null;
function volLevel(){
  const s = (S && S.settings) || {};
  if(s.mute) return 0;
  const v = (s.vol === undefined ? 0.75 : s.vol);
  return Math.max(0, Math.min(1, v));
}
function sfxOn(){ return !!(S && S.settings && !S.settings.mute && S.settings.sound !== false); }
function ac(){
  if(!AC){
    try{
      AC = new (window.AudioContext || window.webkitAudioContext)();
      MASTER = AC.createGain();
      MASTER.gain.value = volLevel();
      MASTER.connect(AC.destination);
    }catch(e){ AC = null; return null; }
  }
  if(AC.state === 'suspended'){ try{ AC.resume(); }catch(e){} }
  return AC;
}
function setVolume(){ if(MASTER) MASTER.gain.value = volLevel(); }
function noiseBuf(a){
  if(!NOISE){
    const n = Math.floor(a.sampleRate * 1.2);
    NOISE = a.createBuffer(1, n, a.sampleRate);
    const d = NOISE.getChannelData(0);
    for(let i=0;i<n;i++) d[i] = Math.random()*2 - 1;
  }
  return NOISE;
}
function tone(freq, dur, type='sine', vol=0.06, slideTo){
  const a = ac(); if(!a || !sfxOn()) return;
  try{
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, a.currentTime);
    if(slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), a.currentTime + dur);
    g.gain.setValueAtTime(0.0001, a.currentTime);
    g.gain.exponentialRampToValueAtTime(vol, a.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    o.connect(g); g.connect(window.__sink || MASTER);   // SND1: ممكن يعدي على panner
    o.start(); o.stop(a.currentTime + dur + 0.03);
    window.__sfx = (window.__sfx||0) + 1;
  }catch(e){}
}
function burst(dur=0.08, cutoff=1200, vol=0.12){
  const a = ac(); if(!a || !sfxOn()) return;
  try{
    const src = a.createBufferSource(); src.buffer = noiseBuf(a);
    const f = a.createBiquadFilter(); f.type='lowpass'; f.frequency.value=cutoff;
    const g = a.createGain();
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
    src.connect(f); f.connect(g); g.connect(window.__sink || MASTER);   // SND1: panner
    src.start(); src.stop(a.currentTime + dur + 0.03);
    window.__sfx = (window.__sfx||0) + 1;
  }catch(e){}
}
function beep(freq=520, dur=0.09, type='sine', vol=0.06){ tone(freq, dur, type, vol); }
const sndGood = () => { tone(660,.08); setTimeout(()=>tone(880,.1),80); };
const sndBad  = () => { tone(220,.12,'square'); setTimeout(()=>tone(160,.14,'square'),100); };
const sndStep   = () => burst(0.07, 700, 0.09);
const sndClick  = () => tone(1250,.03,'square',0.03);
const sndKey    = () => { tone(2100,.05,'triangle',0.05); setTimeout(()=>tone(2900,.06,'triangle',0.04),45); };
const sndDoor   = () => { tone(120,.2,'sine',0.09,70); burst(.18, 520, .07); };
const sndAlert  = () => { tone(880,.1,'square',.05); setTimeout(()=>tone(660,.14,'square',.05),110); };
const sndPatrol = () => { tone(980,.06,'triangle',.05); setTimeout(()=>tone(1240,.08,'triangle',.05),70); };
const sndRadio  = () => { burst(.05, 2400, .07); setTimeout(()=>tone(1400,.04,'square',.03),60); };
/* SND1: مؤثرات في مكانها في العالم — الصوت بيقرب ويبعد وبيتوزع يمين وشمال حسب الكاميرا */
window.__sfxLog = [];
function sfxPan(p){
  const a = ac(); if(!a) return null;
  try{ const n = a.createStereoPanner(); n.pan.value = Math.max(-1, Math.min(1, p)); n.connect(MASTER); return n; }catch(e){ return null; }
}
const SFX_LIB = {
  step:  (v) => burst(0.06, 640, 0.075*v),
  door:  (v) => { tone(130, .22, 'sine', .085*v, 72); burst(.20, 480, .055*v); },
  gate:  (v) => { burst(.05, 2600, .06*v); tone(1180, .05, 'square', .03*v); },
  chime: (v) => { tone(740,.11,'sine',.06*v); setTimeout(()=>tone(988,.13,'sine',.05*v),110); setTimeout(()=>tone(1245,.16,'sine',.04*v),240); },
  radio: (v) => { burst(.05, 2400, .05*v); setTimeout(()=>tone(1400,.04,'square',.025*v),60); },
  key:   (v) => { tone(2100,.05,'triangle',.05*v); setTimeout(()=>tone(2900,.06,'triangle',.04*v),45); },
  alert: (v) => { tone(880,.1,'square',.05*v); setTimeout(()=>tone(660,.14,'square',.05*v),110); }
};
window.sfxAt = function(name, x, z){
  const fn = SFX_LIB[name]; if(!fn) return 0;
  const w = window.World;
  let d = 8, pan = 0;
  try{
    const c = w && w.camera;
    // الأذن هي اللاعب نفسه مش الكاميرا (الكاميرا بتتأخر لما اللاعب يتحرك بسرعة)
    const gp = w && w.guard ? w.guard.position : null;
    const cx = gp ? gp.x : (c ? c.position.x : 0);
    const cz = gp ? gp.z : (c ? c.position.z : 0);
    const dx = x - cx, dz = z - cz;
    d = Math.hypot(dx, dz);
    if(c && window.THREE){
      const f = new window.THREE.Vector3(); c.getWorldDirection(f);
      const fl = Math.hypot(f.x, f.z) || 1;
      pan = Math.max(-1, Math.min(1, (dx * (-f.z/fl) + dz * (f.x/fl)) / Math.max(1.2, d)));
    }
  }catch(e){}
  // SND1: الخطوات متزاحمش فوق بعض — صوت خطوة واحد كل 90 مللي، ومحدش بعيد عنك بـ6 متر
  if(name === 'step'){
    const t = (window.performance || Date).now();
    if(t - (window.__stepT || 0) < 90) return 0;
    window.__stepT = t;
    if(d > 6) return 0;
  }
  const near = Math.max(0, 1 - Math.max(0, d - 1.4) / 8.5);
  const v = Math.pow(near, 1.5);
  if(window.__sfxLog && window.__sfxLog.length < 800) window.__sfxLog.push({ n:name, d:+d.toFixed(2), p:+pan.toFixed(2), v:+v.toFixed(2) });
  if(v < 0.05) return 0;
  const pn = sfxPan(pan);
  const prev = window.__sink;
  if(pn) window.__sink = pn;
  try{ fn(v); } finally { window.__sink = prev; }
  if(pn) setTimeout(()=>{ try{ pn.disconnect(); }catch(e){} }, 800);
  return v;
};
window.sfxStep = sndStep;

function startAmb(){
  const a = ac(); if(!a || AMB) return;
  try{
    const src = a.createBufferSource(); src.buffer = noiseBuf(a); src.loop = true;
    const f = a.createBiquadFilter(); f.type='lowpass'; f.frequency.value=240; f.Q.value=.6;
    const g = a.createGain(); g.gain.value = 0.05;
    src.connect(f); f.connect(g); g.connect(MASTER);
    src.start();
    const hum = a.createOscillator(); hum.type='sine'; hum.frequency.value=57;
    const hg = a.createGain(); hg.gain.value = 0.016;
    hum.connect(hg); hg.connect(MASTER); hum.start();
    AMB = { src, g, hum };
  }catch(e){}
}
function stopAmb(){ try{ if(AMB){ AMB.src.stop(); AMB.hum.stop(); AMB = null; } }catch(e){} }
function setAmb(on){ if(on) startAmb(); else stopAmb(); }
window.sfxState = () => ({ ctx: !!AC, state: AC ? AC.state : 'none', vol: volLevel(), amb: !!AMB, count: window.__sfx||0, sfx: sfxOn() });

/* ---------- speech ---------- */
let AR_VOICE = null;
function pickVoice(){
  try{
    const vs = speechSynthesis.getVoices();
    const want = (S && S.settings && S.settings.lang) || 'ar-EG';
    const norm = v => v.lang.replace('_','-').toLowerCase();
    AR_VOICE = vs.find(v => norm(v).startsWith(want.toLowerCase())) ||
               vs.find(v => /^ar/i.test(v.lang)) || null;
  }catch(e){}
}
if('speechSynthesis' in window){ pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(text, pers){
  if(!S || S.settings.mute || !S.settings.tts || !('speechSynthesis' in window)) return;
  try{
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    if(AR_VOICE) u.voice = AR_VOICE;
    u.lang = (S.settings.lang || 'ar-EG');
    const p = PERS[pers] || PERS.calm;
    u.pitch = p.pitch; u.rate = p.rate;
    speechSynthesis.speak(u);
  }catch(e){}
}
function stopSpeak(){ try{ speechSynthesis.cancel(); }catch(e){} }

/* ---------- ui primitives ---------- */
function show(id){
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  stopSpeak();
}
function toast(msg, kind='info', ms=2200){
  const root = $('#toast-root');
  const d = document.createElement('div');
  d.className = 'toast ' + kind;
  d.textContent = msg;
  root.appendChild(d);
  setTimeout(()=>{ d.style.opacity='0'; d.style.transition='opacity .3s'; setTimeout(()=>d.remove(),320); }, ms);
}
function modal(html, opts={}){
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal">${html}</div>`;
  root.classList.add('show');
  root.onclick = e => { if(e.target === root && opts.dismiss !== false) closeModal(); };
  return root.firstElementChild;
}
function closeModal(){ const r = $('#modal-root'); r.classList.remove('show'); r.innerHTML=''; }

/* ---------- top bar ---------- */
function topbar(host, title, sub, back){
  const p = S.player;
  const comp = p.company ? COMPANIES.find(c=>c.id===p.company) : null;
  host.innerHTML = `
    <button class="btn ghost sm" id="tb-back">${back?'‹ رجوع':'⌂'}</button>
    <div style="flex:1;min-width:0">
      <div class="tb-title">${esc(title)}</div>
      <div class="tb-sub">${esc(sub||'')}</div>
    </div>
    <div class="stat"><b>${money(p.money)}</b><span>فلوسك</span></div>
    <div class="stat"><b>${RANKS[p.rank].n.replace('حارس أمن','حارس')}</b><span>${comp?comp.name:'بدون شغل'}</span></div>
    <div class="stat"><b>${p.rep}</b><span>تقييم</span></div>`;
  $('#tb-back', host).onclick = () => back ? back() : go('scr-home');
}

/* ---------- rank ---------- */
function rankUp(){
  let r = 0;
  for(let i=0;i<RANKS.length;i++) if(S.player.xp >= RANKS[i].xp) r = i;
  if(r > S.player.rank){
    S.player.rank = r;
    toast('ترقية! بقيت ' + RANKS[r].n, 'good', 3200);
    return RANKS[r].n;
  }
  return null;
}

/* ---------- router ---------- */
const SCREENS = {
  home: () => { show('scr-home'); renderHome(); },
  jobs: () => { show('scr-jobs'); renderJobs(); },
  cv: (companyId) => { show('scr-cv'); renderCV(companyId); },
  interview: (companyId) => { show('scr-interview'); startInterview(companyId); },
  offer: () => { show('scr-offer'); renderOffer(); },
  entry: () => { show('scr-entry'); renderEntry(); },
  brief: () => { show('scr-brief'); renderBrief(); },
  desk: () => { show('scr-desk'); renderDesk(); },
  computer: (app) => { show('scr-computer'); renderComputer(app); },
  cctv: () => { show('scr-cctv'); renderCCTV(); },
  review: () => { show('scr-review'); renderReview(); },
  career: () => { show('scr-career'); renderCareer(); },
  settings: () => { show('scr-settings'); renderSettings(); }
};
function go(name, arg){ if(SCREENS[name]) SCREENS[name](arg); save(); }

/* ================= BOOT ================= */
function renderBoot(){
  show('scr-boot');
  const has = !!load();
  $('#boot-btns').innerHTML = `
    ${has ? `<button class="btn primary" id="b-cont">اكمل من حيث وقفت</button>` : ''}
    <button class="btn ${has?'ghost':'primary'}" id="b-new">${has?'لعبة جديدة':'ابدأ'}</button>`;
  if(has) $('#b-cont').onclick = () => { S = load(); go('home'); };
  $('#b-new').onclick = () => {
    if(has && !confirm('هتبدأ من الأول وتمسح التقدم الحالي. متأكد؟')) return;
    S = freshState();
    genMarket();
    save();
    go('home');
  };
}

/* ================= HOME ================= */
function genMarket(){
  const easy = COMPANIES.filter(c => c.diff <= 2);
  const rest = shuffle(COMPANIES.filter(c => c.diff > 2));
  const chosen = shuffle(easy).slice(0,2).concat(rest.slice(0,2));
  S.market = chosen.map(c => ({
    cid:c.id,
    role: pick(['حارس أمن','حارس أمن مبتدئ','فرد أمن','أمن بوابة']),
    pay: Math.round(c.salary * (0.92 + Math.random()*0.2)),
    shift: c.shift,
    req: c.diff >= 4 ? 2 : (c.diff >= 3 ? 1 : 0)
  }));
}

function renderHome(){
  const p = S.player;
  const comp = p.company ? COMPANIES.find(c=>c.id===p.company) : null;
  const body = $('#home-body');

  if(!p.name){
    $('#home-top').innerHTML = '';
    body.innerHTML = `
      <div class="menu-wrap">
        <canvas id="menu-gl"></canvas>
        <div class="menu-shade"></div>
        <div class="menu-left">
          <div class="menu-logo"><span class="lg-ico">🛡️</span><span class="lg-txt">حارس</span></div>
          <div class="menu-tag">محاكاة وظيفة أمن حقيقي</div>
          <div class="menu-card">
            <b style="font-size:.8rem">قبل ما نبدأ، اسمك إيه؟</b>
            <div class="tiny muted" style="margin-bottom:.35rem">هيتكتب على كارنيه الشغل وسجل التوظيف.</div>
            <input id="name-in" class="menu-input" placeholder="اكتب اسمك" maxlength="18">
            <button class="btn primary wide" id="name-go">يلا بينا</button>
          </div>
        </div>
      </div>`;
    startMenuGl();
    $('#name-go').onclick = () => {
      const v = ($('#name-in').value||'').trim();
      if(v.length < 2){ toast('اكتب اسم صحيح', 'bad'); return; }
      p.name = v; save(); renderHome();
    };
    return;
  }

  const nextRank = RANKS[p.rank+1];
  const xpNeed = nextRank ? nextRank.xp : RANKS[RANKS.length-1].xp;
  const pct = nextRank ? Math.round((p.xp / xpNeed) * 100) : 100;
  const inShift = S.cur && !S.cur.finished && S.cur.visitors && S.cur.done < S.cur.target;

  const primary = inShift
    ? { id:'hb-continue', ico:'▶️', t:'كمّل الوردية', s:'اليوم ' + S.day + ' — ' + (S.cur.done||0) + '/' + S.cur.target + ' زائر' }
    : comp
      ? { id:'hb-work', ico:'🚪', t:'ادخل الشغل', s:'تسجيل حضور وبداية الوردية' }
      : { id:'hb-jobs', ico:'📋', t:'دوّر على شغل', s:'قدّم في شركة وابدأ مقابلة' };

  $('#home-top').innerHTML = '';
  body.innerHTML = `
    <div class="menu-wrap">
      <canvas id="menu-gl"></canvas>
      <div class="menu-shade"></div>

      <div class="menu-left">
        <div class="menu-logo"><span class="lg-ico">🛡️</span><span class="lg-txt">حارس</span></div>
        <div class="menu-tag">${comp ? esc(comp.name) + ' — ' + RANKS[p.rank].n : 'محاكاة وظيفة أمن حقيقي'}</div>
        <button class="menu-primary" id="${primary.id}">
          <span class="mp-ico">${primary.ico}</span>
          <span class="mp-txt"><b>${primary.t}</b><i>${primary.s}</i></span>
        </button>
        <div class="menu-secondary">
          <button id="hb-account"><span>👤</span>الملف الوظيفي</button>
          <button id="hb-jobs2"><span>🏢</span>سوق الوظائف</button>
          <button id="hb-settings"><span>⚙️</span>الإعدادات</button>
          <button id="hb-about"><span>ℹ️</span>عن اللعبة</button>
        </div>
      </div>

      <div class="menu-right">
        <div class="menu-card mini-card">
          <div class="row" style="align-items:center;gap:.4rem">
            <div class="avatar sm">👮</div>
            <div style="flex:1;min-width:0">
              <b style="font-size:.82rem">${esc(p.name)}</b>
              <div class="tiny muted">${comp ? RANKS[p.rank].n : 'باحث عن عمل'}</div>
            </div>
            <span class="tag g">${p.rep}</span>
          </div>
          <div class="progress" style="margin-top:.3rem"><i style="width:${clamp(pct,2,100)}%"></i></div>
          <div class="tiny muted" style="margin-top:.12rem;line-height:1.35">خبرة ${p.xp} من ${xpNeed}${nextRank?'<br>الجاي: '+nextRank.n:''}</div>
          <div class="menu-stats">
            <div><b>${S.day}</b><span>يوم</span></div>
            <div><b>${p.shifts}</b><span>وردية</span></div>
            <div><b style="color:${p.warnings?'#fca5a5':'#e8eef7'}">${p.warnings} من 3</b><span>إنذار</span></div>
          </div>
        </div>
        <button class="menu-help" id="hb-help">💡 إزاي تلعب</button>
      </div>
    </div>`;

  startMenuGl();

  const bind = (id, fn) => { const el = $('#'+id); if(el) el.onclick = fn; };
  bind('hb-continue', () => go('desk'));
  bind('hb-work', () => go('entry'));
  bind('hb-jobs', () => go('jobs'));
  bind('hb-jobs2', () => go('jobs'));
  bind('hb-account', () => go('career'));
  bind('hb-settings', () => go('settings'));
  bind('hb-help', () => showHelp());
  bind('hb-about', () => modal(`
    <div style="text-align:center">
      <div style="font-size:2rem">🛡️</div>
      <b style="font-size:1rem">حارس</b>
      <div class="tiny muted" style="margin:.3rem 0 .5rem">محاكاة وظيفة حارس أمن — نسخة ${'1.0'}</div>
      <div class="tiny" style="text-align:right;line-height:1.7">
        كل الشركات والأسماء والمواعيد في اللعبة خيالية.<br>
        القرارات بتتقيّم حسب قواعد كل شركة وسجل النظام والكاميرات.<br>
        التقدم بيتحفظ على جهازك لوحده.
      </div>
      <button class="btn primary" style="margin-top:.5rem" onclick="closeModal()">تمام</button>
    </div>`));
}

let MENU_GL = false;
function startMenuGl(){
  const cv = $('#menu-gl');
  if(!cv) return;
  MENU_GL = true;
  World.preview(cv).then(() => { const f = World._pvFit; if(f) f(); }).catch(()=>{});
}
function showHelp(){
  modal(`
    <h3 style="font-size:1.05rem">إزاي تلعب</h3>
    <div class="tiny" style="line-height:1.6;color:#cbd8e8">
      ١. قدّم على وظيفة، ابعت CV، وعدّي المقابلة والاختبار العملي.<br>
      ٢. كل يوم: سجّل حضورك، خد تعليمات المشرف، واقعد على مكتب الأمن.<br>
      ٣. الزائر بيوصل — اسأله، شوف بطاقته، راجع النظام، وبعدين قرر:<br>
      &nbsp;&nbsp;✅ دخول &nbsp; ⛔ رفض &nbsp; 🎫 تصريح مؤقت &nbsp; ☎️ اتصال بالموظف &nbsp; 🚨 تصعيد.<br>
      ٤. القرار الصح بيديك خبرة وفلوس. الغلط بيعمل حوادث وإنذارات.<br>
      ٥. الكاميرات بتنبهك — لازم تروح تشوف وتتصرف.<br>
      ٦. آخر الوردية في تقرير بأداءك وراتب اليوم.
    </div>
    <button class="btn primary" onclick="closeModal()">تمام</button>`);
}

/* ================= JOBS ================= */
function renderJobs(){
  const p = S.player;
  topbar($('#jobs-top'), 'سوق الوظائف', 'الوظائف المتاحة النهاردة', () => go('home'));
  const body = $('#jobs-body');
  const items = S.market.map((m,i) => {
    const c = COMPANIES.find(x=>x.id===m.cid);
    const locked = p.rank < m.req;
    return `<div class="job-card">
      <div class="job-logo" style="background:linear-gradient(150deg,${c.col[0]},${c.col[1]})">${c.icon}</div>
      <div class="job-main">
        <b>${c.name}</b>
        <small>${c.sector} • ${m.role} • ${m.shift}</small>
        <div class="row" style="gap:.25rem;margin-top:.2rem">
          <span class="tag">${money(m.pay)}/شهر</span>
          <span class="tag ${c.diff>=4?'r':(c.diff>=3?'':'g')}">صعوبة ${c.diff}/5</span>
        </div>
      </div>
      <button class="btn ${locked?'ghost':'primary'} sm" data-apply="${i}" ${locked?'disabled':''}>${locked?'رتبة أعلى':'قدّم'}</button>
    </div>`;
  }).join('');
  body.innerHTML = `
    <div class="tiny muted" style="margin-bottom:.4rem">اختار وظيفة تناسب رتبتك. الرتبة الحالية: ${RANKS[p.rank].n}</div>
    ${S.market.length ? `<div class="list" style="flex:1;min-height:0;gap:.4rem">${items}</div>`
      : `<div class="empty-note">
           <b>${p.company ? 'انت متعيّن خلاص' : 'مفيش وظايف معروضة دلوقتي'}</b>
           <span>${p.company ? `شغّال في ${COMPANIES.find(c=>c.id===p.company).name} — كمّل ورديات عشان تترقى وتفتح وظايف أعلى.` : 'جرّب تدوس «وظائف تانية» تحت عشان تشوف شركات غير دي.'}</span>
         </div>`}
    <button class="btn ghost sm" id="refresh-market" style="margin-top:.4rem">🔄 وظائف تانية</button>`;
  $$('[data-apply]', body).forEach(b => b.onclick = () => {
    const m = S.market[+b.dataset.apply];
    pendingCompany = m.cid;
    pendingPay = m.pay;
    go('cv', m.cid);
  });
  $('#refresh-market').onclick = () => { genMarket(); save(); renderJobs(); };
}
let pendingCompany = null, pendingPay = 0;

/* ================= CV ================= */
function renderCV(companyId){
  if(companyId) pendingCompany = companyId;
  const c = COMPANIES.find(x=>x.id===pendingCompany) || COMPANIES[0];
  const p = S.player;
  if(!p.cv) p.cv = {};
  const chosen = Object.keys(p.cv).filter(k=>p.cv[k]);
  const pts = chosen.reduce((s,k)=> s + (CV_ATTRS.find(a=>a.id===k)?.pts||0), 0);
  topbar($('#cv-top'), 'السيرة الذاتية', c.name, () => go('jobs'));
  const body = $('#cv-body');
  body.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:.35rem">
      <div class="tiny muted">اختار اللي يتحط في الـCV (الحد ١٠ نقاط)</div>
      <div class="tag">${pts} / 10</div>
    </div>
    <div class="cv-grid" style="flex:1;min-height:0">
      ${CV_ATTRS.map(a=>`<button class="cv-item ${p.cv[a.id]?'on':''}" data-cv="${a.id}">
        <span>${a.icon}</span><span>${a.name}</span><span class="pts">${a.pts}</span></button>`).join('')}
    </div>
    <button class="btn primary" id="cv-send" style="margin-top:.5rem">📤 ابعت الـCV وابدأ المقابلة</button>`;
  $$('[data-cv]', body).forEach(b => b.onclick = () => {
    const id = b.dataset.cv;
    const a = CV_ATTRS.find(x=>x.id===id);
    if(!p.cv[id] && pts + a.pts > 10){ toast('الحد ١٠ نقاط', 'bad'); return; }
    p.cv[id] = !p.cv[id];
    save(); renderCV();
  });
  $('#cv-send').onclick = () => {
    if(chosen.length === 0){ toast('اختار حاجة واحدة على الأقل', 'bad'); return; }
    go('interview', pendingCompany);
  };
}

/* ================= INTERVIEW ================= */
let IV = null;
function startInterview(companyId){
  const c = COMPANIES.find(x=>x.id===companyId) || COMPANIES[0];
  const qs = shuffle(INTERVIEW).slice(0, 5);
  IV = { cid:c.id, qs, i:0, score:0, log:[], practical:null };
  topbar($('#interview-top'), 'مقابلة عمل', c.name + ' — ' + (c.sector), () => go('jobs'));
  renderInterview();
}
function renderInterview(){
  const c = COMPANIES.find(x=>x.id===IV.cid);
  const body = $('#interview-body');
  if(IV.i >= IV.qs.length){ renderPractical(); return; }
  const q = IV.qs[IV.i];
  body.innerHTML = `
    <div class="row" style="margin-bottom:.3rem">
      <span class="tag">سؤال ${IV.i+1} من ${IV.qs.length}</span>
      <span class="tag g">نقاطك ${IV.score}</span>
    </div>
    <div class="chat-wrap">
      <div class="bubble them">${esc(q.q)}</div>
      <div class="tiny muted" style="margin-top:.2rem">مدير الأمن — ${c.name}</div>
      <div class="answers" style="margin-top:auto">
        ${q.a.map((a,i)=>`<button class="btn ghost" data-a="${i}">${esc(a.t)}</button>`).join('')}
      </div>
    </div>`;
  $$('[data-a]', body).forEach(b => b.onclick = () => {
    const a = q.a[+b.dataset.a];
    IV.score += a.s;
    IV.i++;
    beep(a.s>=8?700:300,.07);
    renderInterview();
  });
}
function renderPractical(){
  const body = $('#interview-body');
  const practical = {
    q:'اختبار عملي: زائر وصل وقال إنه مندوب توصيل وعنده شنطة، ومفيش تصريح دخول. تعمل إيه؟',
    a:[ {t:'أخليه يدخل يسلم الشنطة بنفسه.', s:0},
        {t:'أخد الشنطة وأسجلها وأبلغ المستلم يستلمها عند الأمن.', s:12},
        {t:'أرفضه وأقوله ارجع.', s:5} ]
  };
  body.innerHTML = `
    <div class="row" style="margin-bottom:.3rem"><span class="tag b">اختبار عملي</span><span class="tag g">نقاطك ${IV.score}</span></div>
    <div class="chat-wrap">
      <div class="bubble them">${esc(practical.q)}</div>
      <div class="answers" style="margin-top:auto">
        ${practical.a.map((a,i)=>`<button class="btn ghost" data-p="${i}">${esc(a.t)}</button>`).join('')}
      </div>
    </div>`;
  $$('[data-p]', body).forEach(b => b.onclick = () => {
    IV.score += practical.a[+b.dataset.p].s;
    finishInterview();
  });
}
function finishInterview(){
  const c = COMPANIES.find(x=>x.id===IV.cid);
  const cvPts = Object.keys(S.player.cv||{}).filter(k=>S.player.cv[k]).reduce((s,k)=>s+(CV_ATTRS.find(a=>a.id===k)?.pts||0),0);
  const total = IV.score + cvPts*2 + S.player.rep*0.35 + S.player.xp*0.02;
  const need = 45 + c.diff*7;
  const pass = total >= need;
  const body = $('#interview-body');
  body.innerHTML = `
    <div class="review-card">
      <div style="text-align:center">
        <div style="font-size:2.2rem">${pass?'✅':'❌'}</div>
        <h2 style="font-size:1.15rem">${pass?'قبلناك':'معلش، مش المرة دي'}</h2>
        <div class="tiny muted">${c.name} — ${c.sector}</div>
      </div>
      <div class="card" style="padding:.55rem">
        <div class="row" style="justify-content:space-between"><span class="tiny muted">نقاط المقابلة</span><b>${IV.score}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">نقاط الـCV</span><b>${cvPts*2}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">التقييم السابق</span><b>${Math.round(S.player.rep*0.35)}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">المطلوب</span><b>${Math.round(need)}</b></div>
      </div>
      <div class="tiny" style="color:#9fb2c9;line-height:1.5">${pass
        ? 'المدير قال: تمام، هنجهزلك عرض عمل. اقرأ الشروط كويس قبل ما توافق.'
        : 'المدير قال: محتاج خبرة أكتر أو إجابات أدق. جرّب شركة أقل صعوبة أو حسّن الـCV.'}</div>
      <button class="btn ${pass?'primary':'ghost'}" id="iv-done">${pass?'شوف عرض العمل':'أرجع لسوق الوظائف'}</button>
    </div>`;
  if(pass){
    const pay = Math.round((pendingPay || c.salary) * (0.95 + Math.random()*0.12));
    S.offers.push({ cid:c.id, pay, role:pick(['حارس أمن','فرد أمن','أمن بوابة']), shift:c.shift, exp:S.day+2 });
    $('#iv-done').onclick = () => go('offer');
  } else {
    S.player.rep = clamp(S.player.rep - 1, 0, 100);
    $('#iv-done').onclick = () => go('jobs');
  }
  save();
}

/* ================= OFFER ================= */
function renderOffer(){
  const o = S.offers[S.offers.length-1];
  if(!o){ go('jobs'); return; }
  const c = COMPANIES.find(x=>x.id===o.cid);
  topbar($('#offer-top'), 'عرض عمل', c.name, () => go('home'));
  $('#offer-body').innerHTML = `
    <div class="review-card">
      <div class="job-logo" style="width:3rem;height:3rem;font-size:1.5rem;background:linear-gradient(150deg,${c.col[0]},${c.col[1]})">${c.icon}</div>
      <h2 style="font-size:1.1rem">${c.name}</h2>
      <div class="tiny muted">${c.sector} • ${o.role}</div>
      <div class="card" style="padding:.55rem;display:flex;flex-direction:column;gap:.25rem">
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الراتب الشهري</span><b>${money(o.pay)}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الوردية</span><b>${o.shift}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الصعوبة</span><b>${c.diff}/5</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">قواعد المكان</span><b>${c.rules.length} قواعد</b></div>
      </div>
      <div class="tiny" style="color:#9fb2c9;line-height:1.5">${esc(c.desc)}</div>
      <button class="btn primary" id="of-accept">✅ اقبل الوظيفة</button>
      <button class="btn ghost sm" id="of-no">مش دلوقتي</button>
    </div>`;
  $('#of-accept').onclick = () => {
    S.player.hired = true;
    S.player.company = o.cid;
    S.player.shifts = S.player.shifts || 0;
    S.offers = S.offers.filter(x=>x!==o);
    S.player.rep = clamp(S.player.rep + 3, 0, 100);
    S.history.push({ d:S.day, t:'اتعين في ' + c.name + ' براتب ' + money(o.pay) });
    save();
    toast('اتعينت في ' + c.name, 'good');
    go('entry');
  };
  $('#of-no').onclick = () => { S.offers = S.offers.filter(x=>x!==o); save(); go('jobs'); };
}

/* ================= SHIFT STATE ================= */
function company(){ return COMPANIES.find(c=>c.id===S.player.company) || COMPANIES[0]; }
function fmtClock(mins){
  const h = Math.floor(mins/60) % 24, m = mins % 60;
  return pad(h) + ':' + pad(m);
}

function buildShift(){
  const c = company();
  const rank = S.player.rank;
  const target = clamp(4 + Math.min(rank,3), 4, 7);
  const pool = CASES.filter(x => x.min <= Math.max(1, c.diff));
  // وزن حسب الصعوبة
  const weighted = [];
  pool.forEach(cd => { const w = Math.max(1, cd.w + (c.diff - 2) * 2); for(let i=0;i<w;i++) weighted.push(cd); });
  const chosen = [];
  while(chosen.length < target){
    const cd = pick(weighted);
    if(chosen.filter(x=>x.id===cd.id).length >= 2) continue;
    chosen.push(cd);
  }
  const visitorList = chosen.map((cd,i) => makeVisitor(cd, i));
  S.cur = {
    cid:c.id, day:S.day, clock:8*60, target, done:0,
    visitors:visitorList, idx:0,
    stats:{ correct:0, wrong:0, partial:0, incidents:0, camOk:0, camBad:0, alertsPending:0, breakTaken:false, patrol:0 },
    camEvents: makeCamEvents(c, 2),
    camDone:0,
    log:[], startedAt:Date.now(), finished:false
  };
  // سجلات النظام للوردية (مواعيد/موظفين/ممنوعين/تصاريح)
  const appts = [], emps = [], watch = [], permits = [];
  visitorList.forEach((v,i) => {
    if(v.appt) appts.push({ name:v.appt.name, time:v.appt.time, host:v.appt.host, dept:v.appt.dept, day:v.appt.day, ref:'AP-' + (2100+i) });
    if(v.employee) emps.push(empRec({ name:v.name, dept:v.appt?v.appt.dept:pick(DEPTS), badge:v.badgeExp||'2027-06-30', status: v.badgeExpired?'منتهية':'سارية' }));
    if(v.watch) watch.push({ name:v.name, reason:pick(['محاولة دخول بدون تصريح','إخلال بأمن المكان','شكوى من موظف','بلاغ سابق من الأمن']), date:'2026-11-1' + rnd(0,9) });
    if(v.permit) permits.push({ name:v.name, zone:pick(c.zones), exp:v.permitExpired?'2026-12-10':'2027-03-31', status:v.permitExpired?'منتهي':'ساري', ref:'PR-' + rnd(300,999) });
  });
  // سجلات إضافية عشان النظام يبان حقيقي
  for(let i=0;i<5;i++){
    appts.push({ name:pick(FIRST_M)+' '+pick(LAST), time:pad(rnd(8,15))+':'+pick(['00','15','30','45']), host:pick(HOSTS), dept:pick(DEPTS), day:'اليوم', ref:'AP-' + rnd(2200,2999) });
    emps.push(empRec({ name:pick(FIRST_M)+' '+pick(LAST), dept:pick(DEPTS), badge:'2027-0'+rnd(1,9)+'-15', status:'سارية' }));
  }
  S.cur.data = { appts: shuffle(appts), emps: shuffle(emps), watch, permits };
  // رسائل داخلية + طلبات موافقة حقيقية للوردية
  const host = pick(HOSTS);
  const watchName = pick(FIRST_M) + ' ' + pick(LAST);
  S.cur.msgs = [
    { id:'m1', from:'المشرف م. حسن', t:'08:05', read:false, kind:'watch',
      text:'وصلنا بلاغ إن ' + watchName + ' ممنوع يدخل النهاردة. ضفته لقائمة الممنوعين في النظام.',
      name:watchName },
    { id:'m2', from:'إدارة المبنى', t:'08:20', read:false, kind:'info',
      text:'صيانة المصعد رقم ٢ من ١٠ لـ ١٢. أي زائر عنده موعد في الأدوار العليا وجّهه للمصعد ١.' },
    { id:'m3', from:'HR', t:'08:35', read:false, kind:'info',
      text:'بطاقات الموظفين المنتهية لازم تتصعّد للمشرف، ممنوع أي دخول بيها ولو الموظف معروف.' }
  ];
  const apWho = [pick(FIRST_M)+' '+pick(LAST), pick(FIRST_F)+' '+pick(LAST)];
  S.cur.approvals = [
    { id:'a1', who:apWho[0], what:'تصريح مقاول — منطقة ' + pick(c.zones),
      detail:'التصريح منتهي يوم ٢٠٢٦-١٢-١٠ والطلب بيقول إنه بيتجدد النهاردة.',
      state:'pending', right:'reject' },
    { id:'a2', who:apWho[1], what:'توصيل بعد ساعات العمل — ' + pick(c.zones),
      detail:'مندوب عايز يدخل الساعة ٩ بالليل يسلم شنطة لمكتب مقفول.',
      state:'pending', right:'reject' }
  ];
  save();
}

const EMP_ROLES = ['موظف استقبال','محاسب','مهندس شبكات','مشرف إدارة','سكرتير تنفيذي','مسؤول مشتريات','محلل مالي'];
const EMP_ZONES = ['اللوبي','الدور التاني','الدور التالت','الأرشيف','المعمل','غرفة الاجتماعات'];
const EMP_ANSWERS = [
  'أيوة معاك، في إيه؟',
  'أنا في الدور التاني دلوقتي، خليه يستنى ٥ دقايق وأنا نازل.',
  'الموضوع ده مش معايا، كلم المشرف م. حسن.',
  'أنا مش في المكتب، هكون هناك الساعة ١٠.',
  'الزائر ده جاي عليا، خلاص دخّله.'
];
const EMP_REPLIES = [
  'تمام، هبعت حد ينزل يستقبله.',
  'مافيش حد باسم ده عندي، راجع الموعد تاني.',
  'أنا في اجتماع، هرد عليك بعد نص ساعة.',
  'البطاقة بتاعتي مجددة من أسبوع، راجع النظام.',
  'شكرًا على التنبيه، هتصرف.'
];
function empRec(o){
  return { name:o.name, id:o.id || ('EMP-' + rnd(1000,9999)), dept:o.dept || pick(DEPTS),
    badge:o.badge || ('2027-0' + rnd(1,9) + '-15'), status:o.status || 'سارية',
    role:pick(EMP_ROLES), ext:'2' + rnd(100,899), shift:pick(['صباحي ٨–٤','مسائي ٢–١٠']),
    hired:2018 + rnd(0,7), zones:shuffle(EMP_ZONES).slice(0,3), called:false, escalated:false };
}
function empMoves(e){
  const nm = e && e.name;
  return { en:(S.logs.entries||[]).filter(x=>x.who===nm), ex:(S.logs.exits||[]).filter(x=>x.who===nm) };
}
function empState(e){
  const m = empMoves(e);
  const tin = m.en.filter(x=>x.d===S.day).map(x=>x.t).sort().pop();
  const tout = m.ex.filter(x=>x.d===S.day).map(x=>x.t).sort().pop();
  if(tin && (!tout || tin > tout)) return { inside:true, txt:'جوه المبنى من ' + tin };
  if(tout) return { inside:false, txt:'خرج الساعة ' + tout };
  return { inside:false, txt:'لسه ما سجّلش دخول النهاردة' };
}

function makeCamEvents(c, n){
  const pool = shuffle(CAM_EVENTS.filter(e=>e.id!=='normal'));
  const out = pool.slice(0, n).map((e,i) => ({ ...e, at: 2 + i*2, handled:false, zone: e.zone % c.zones.length }));
  out.push({ ...CAM_EVENTS.find(e=>e.id==='normal'), at: 99, handled:false, zone:1 });
  return out;
}

function makeVisitor(cd, i){
  const gender = Math.random() < .4 ? 'f' : 'm';
  const first = gender === 'f' ? pick(FIRST_F) : pick(FIRST_M);
  const name = first + ' ' + pick(LAST);
  const pers = cd.facts.press ? 'official'
             : cd.facts.vip ? 'official'
             : cd.facts.minor ? 'nervous'
             : cd.facts.watch ? 'nervous'
             : pick(['calm','hurry','angry','nervous','friendly','official']);
  const idName = cd.facts.nameMatch ? name : (gender==='f'?pick(FIRST_F):pick(FIRST_M)) + ' ' + pick(LAST);
  const liar = !cd.facts.hasAppt && Math.random() < .55;
  const host = pick(HOSTS), dept = pick(DEPTS);
  const apptTime = cd.facts.apptToday ? pad(rnd(8,15)) + ':' + pick(['00','15','30','45']) : 'بكرة ' + pad(rnd(8,15)) + ':00';
  return {
    cd, name, gender, age: cd.facts.minor ? rnd(14,17) : rnd(21,58), pers, idName,
    idNo: '2' + rnd(100000000, 999999999), idExp: Math.random()<.15 ? '2025-0'+rnd(1,9)+'-10' : '2029-0'+rnd(1,9)+'-20',
    hasId: cd.facts.hasId,
    employee: !!cd.facts.employee,
    badgeExpired: !!cd.facts.badgeExpired,
    badgeExp: cd.facts.badgeExpired ? '2026-11-30' : '2027-08-15',
    watch: !!cd.facts.watch,
    permit: !!cd.facts.permit, permitExpired: !!cd.facts.permitExpired,
    permitExp: cd.facts.permitExpired ? '2026-12-10' : '2027-04-30',
    permitZone: pick(company().zones),
    delivery: !!cd.facts.delivery,
    vip: !!cd.facts.vip, press: !!cd.facts.press, minor: !!cd.facts.minor,
    appt: cd.facts.hasAppt ? { name: cd.facts.nameMatch ? name : idName, time: apptTime, host, dept, day: cd.facts.apptToday ? 'اليوم' : 'بكرة' } : null,
    liar, purpose: pick(PURPOSES), hostAway: !!cd.facts.hostAway,
    patience: PERS[pers].patience, asked:{ id:false, purpose:false, appt:false, permit:false },
    resolved:false, mood:'normal', lines:[],
    cam: cd.cam ? (() => {
      const truth = Math.random() < .5 ? 'confirm' : 'contradict';
      return {
        zone: cd.cam.zone, claim: cd.cam.claim, truth, checked:false,
        seen: truth === 'confirm'
          ? 'الكاميرا بتوري شخص بالفعل دخل المنطقة في الوقت اللي بيقوله.'
          : 'الكاميرا بتوري المنطقة فاضية في الوقت اللي بيقوله — مفيش حد دخل ولا خرج.',
        right: truth === 'confirm' ? 'allow' : 'refuse'
      };
    })() : null
  };
}

/* ================= ENTRY ================= */
function renderEntry(){
  const c = company();
  const p = S.player;
  $('#entry-body').innerHTML = `
    <div class="entry-card">
      <div style="font-size:2.6rem">${c.icon}</div>
      <h2 style="font-size:1.2rem">${c.name}</h2>
      <div class="tiny muted">${c.sector} • ${c.shift}</div>
      <div class="row" style="justify-content:center;gap:.6rem;margin:.3rem 0">
        <span class="tag">اليوم ${S.day}</span>
        <span class="tag b">${RANKS[p.rank].n}</span>
        <span class="tag g">${money(p.money)}</span>
      </div>
      <div class="finger">☝️</div>
      <div class="tiny muted">اضغط على البصمة لتسجيل الحضور</div>
      <button class="btn primary" id="punch" style="width:100%">تسجيل حضور وابدأ الوردية</button>
    </div>`;
  $('#punch').onclick = () => {
    beep(760,.1);
    buildShift();
    S.logs.entries.push({ d:S.day, t:fmtClock(S.cur.clock), who:S.player.name, what:'تسجيل حضور', res:'—' });
    save();
    go('desk');
  };
}

/* ================= BRIEF ================= */
function renderBriefModal(){
  const c = company();
  const q = S.cur;
  modal(`
    <div class="row" style="gap:.4rem">
      <div style="font-size:1.4rem">🧑‍💼</div>
      <div><b>تعليمات المشرف</b><div class="tiny muted">م. سامح — مشرف الوردية</div></div>
    </div>
    <div class="tiny" style="color:#cbd8e8;line-height:1.55">النهاردة عندنا <b>${q.target}</b> زائر متوقع. النظام هو المرجع، مش كلام الزائر. أي حاجة مش واضحة تتصل بالموظف أو تصعّدها.</div>
    <div class="rule-list">
      ${c.rules.map(r=>`<div class="rule"><span>▪️</span><span>${esc(r)}</span></div>`).join('')}
    </div>
    <div class="tiny muted">💡 ${pick(SUP_TIPS)}</div>
    <button class="btn primary" id="brief-ok">فهمت، ابدأ الشغل</button>`);
  $('#brief-ok').onclick = () => { closeModal(); startVisitors(); };
}

/* ================= DESK (3D) ================= */
let GL_CANVAS = null;
let DESK = { v:null, lines:[], ready:false, busy:false };

function line(kind, text){
  DESK.lines.push({ kind, text });
  if(DESK.lines.length > 5) DESK.lines.shift();
  paintDialogue();
}
function paintDialogue(){
  const d = $('#dialogue');
  if(!d) return;
  d.innerHTML = DESK.lines.map(l => `<div class="line ${l.kind}">${esc(l.text)}</div>`).join('');
  // خلي آخر سطر (أحدث كلام) هو الظاهر لو السجل طال
  d.scrollTop = d.scrollHeight;
}

function renderDesk(){
  if(!S.cur) buildShift();
  const q = S.cur, c = company();
  if(q.finished){ go('review'); return; }
  if(q.done >= q.target){ endShift(); return; }

  $('#desk-body').innerHTML = `
    <div class="desk-hud">
      <div class="clock" id="hud-clock">${fmtClock(q.clock)}</div>
      <div class="mini">وردية ${c.name}</div>
      <div class="queue-dots" id="hud-dots"></div>
      <div class="perf" id="hud-perf"></div>
      <div style="flex:1"></div>
      <button class="btn ghost sm" id="hud-alert" style="display:none">🚨 تنبيه</button>
      <button class="btn ghost sm" id="hud-cctv">📷</button>
      <button class="btn ghost sm" id="hud-pc">🖥️</button>
      <button class="btn ghost sm" id="hud-map">🗺️</button>
    </div>
    <div class="scene" id="scene-wrap">
      <div class="zone-hint" id="zone-hint"></div>
      <button class="interact-btn" id="interact-btn" disabled>تفاعل</button>
      <div class="pad" id="pad"><div class="pad-knob"></div></div>
      <div id="scene-loading" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:.4rem;z-index:8;background:rgba(6,10,17,.9)">
        <div style="font-size:1.6rem">🏢</div><div class="tiny muted">بجهز مكتب الأمن…</div>
      </div>
    </div>
    <div class="desk-panel">
      <div class="dialogue" id="dialogue"></div>
      <div class="desk-actions" id="desk-actions"></div>
    </div>`;

  if(!GL_CANVAS){ GL_CANVAS = document.createElement('canvas'); GL_CANVAS.id = 'gl'; }
  $('#scene-wrap').appendChild(GL_CANVAS);
  paintDialogue();
  paintDots();
  paintActions();

  $('#hud-cctv').onclick = () => { openCCTV(); };
  $('#hud-pc').onclick = () => { stopSpeak(); go('computer', 'visitors'); };
  $('#hud-alert').onclick = () => { openCCTV(); };
  $('#hud-map').onclick = () => { stopSpeak(); go('computer', 'map'); };
  refreshAlertBtn();

  initWorld(c).then(() => {
    const l = $('#scene-loading'); if(l) l.remove();
    bindControls();
    applyTod();
    if(!q.briefed){
      q.briefed = true;
      World.introWalk(3.0);
      setTimeout(() => renderBriefModal(), 900);
    } else {
      resumeVisitor();
    }
  });
}


/* ================= تحكم اللاعب ================= */
let KEYS = new Set();
function bindControls(){
  const pad = $('#pad'), knob = $('#pad .pad-knob');
  if(pad && !pad._bound){
    pad._bound = true;
    let active = false, R = 46;
    const apply = (ev) => {
      const r = pad.getBoundingClientRect();
      R = r.width/2;
      const t = ev.touches ? ev.touches[0] : ev;
      let dx = t.clientX - (r.left + r.width/2);
      let dy = t.clientY - (r.top + r.height/2);
      const len = Math.hypot(dx,dy) || 1;
      const k = Math.min(1, len/R);
      dx = dx/len*k; dy = dy/len*k;
      knob.style.transform = `translate(${dx*R*0.62}px, ${dy*R*0.62}px)`;
      if(World.setInput) World.setInput(dx, -dy);
    };
    const end = () => {
      active = false;
      knob.style.transform = 'translate(0,0)';
      if(World.setInput) World.setInput(0,0);
    };
    pad.addEventListener('pointerdown', e => { active = true; pad.setPointerCapture(e.pointerId); apply(e); });
    pad.addEventListener('pointermove', e => { if(active) apply(e); });
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);
  }
  const ib = $('#interact-btn');
  if(ib) ib.onclick = () => doInteract();
  if(!window._keysBound){
    window._keysBound = true;
    const map = { w:[0,1], arrowup:[0,1], s:[0,-1], arrowdown:[0,-1], a:[-1,0], arrowleft:[-1,0], d:[1,0], arrowright:[1,0] };
    const sync = () => {
      let x = 0, y = 0;
      KEYS.forEach(k => { const m = map[k]; if(m){ x += m[0]; y += m[1]; } });
      const l = Math.hypot(x,y) || 1;
      if(World.setInput) World.setInput(x/l, y/l);
    };
    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if(map[k]){ KEYS.add(k); sync(); e.preventDefault(); }
      if(k === 'e' || k === 'enter') doInteract();
    });
    window.addEventListener('keyup', e => {
      const k = e.key.toLowerCase();
      if(map[k]){ KEYS.delete(k); sync(); }
    });
  }
  if(!window._zoneTimer){
    window._zoneTimer = setInterval(() => {
      const hint = $('#zone-hint'), btn = $('#interact-btn'), box = $('#desk-actions');
      if(!hint){ clearInterval(window._zoneTimer); window._zoneTimer = null; return; }
      const z = (World.ready && World.ok && World.nearestZone) ? World.nearestZone() : null;
      hint.textContent = z ? ('انت عند: ' + z.label + ' — اضغط تفاعل') : '';
      hint.classList.toggle('on', !!z);
      if(btn){ btn.disabled = !z; btn.classList.toggle('on', !!z); }
      if(box) box.classList.toggle('locked', !nearWork());
    }, 250);
  }
}


/* ---------- خزانة المفاتيح ---------- */
const KEY_LIST = [
  { id:'k1', n:'البوابة الرئيسية' },
  { id:'k2', n:'غرفة المراقبة' },
  { id:'k3', n:'المخزن' },
  { id:'k4', n:'غرفة السيرفر' },
  { id:'k5', n:'المكتب الإداري' }
];
function doPatrol(){
  const q = S.cur;
  if(!q) return;
  q.stats.patrol = (q.stats.patrol||0) + 1;
  const t = fmtClock(q.clock);
  S.logs.patrols = S.logs.patrols || [];
  S.logs.patrols.push({ d:S.day, t, who:S.player.name || 'الحارس', what:'دورية' });
  q.clock += 5;
  const cl = $('#hud-clock'); if(cl) cl.textContent = fmtClock(q.clock);
  sndPatrol();
  toast('سجلت دورية الساعة ' + t + ' — دوريات النهاردة: ' + q.stats.patrol, 'good', 1800);
  save();
}
function hasKey(id){ return !!(S.keyLog && S.keyLog.out && S.keyLog.out[id]); }
function openCCTV(){
  if(!hasKey('k2')){
    toast('غرفة المراقبة مقفولة — استلم مفتاح غرفة المراقبة من خزانة المفاتيح', 'bad', 2600);
    return false;
  }
  stopSpeak(); go('cctv'); return true;
}
function openKeys(){
  if(!S.keyLog) S.keyLog = { out:{}, log:[] };
  const kl = S.keyLog;
  const now = () => fmtClock(S.cur ? S.cur.clock : 480);
  const rows = KEY_LIST.map(k => {
    const h = kl.out[k.id];
    return `<div class="krow">
      <button class="btn ${h?'blue':'green'} kbtn" data-key="${k.id}">${h?'إرجاع':'استلام'}</button>
      <div class="kname">${esc(k.n)}</div>
      <div class="kstate ${h?'out':''}">${h ? esc(h.t) : 'متاح'}</div>
    </div>`;
  }).join('');
  const logs = (kl.log||[]).slice(-6).reverse().map(e =>
    `<div class="klog">${esc(e.t)} • ${esc(e.who)} • ${esc(e.act)} ${esc(e.key)}</div>`).join('')
    || '<div class="klog muted">مفيش حركة لسه</div>';
  const m = modal(`
    <div class="mrow"><b>خزانة المفاتيح</b><span class="tiny muted">${now()}</span></div>
    <div class="klist">${rows}</div>
    <div class="tiny muted">سجل الحركة</div>
    <div class="klogs">${logs}</div>
    <button class="btn ghost wide" id="k-close">قفل الخزانة</button>
  `);
  m.querySelector('#k-close').onclick = () => { closeModal(); };
  m.querySelectorAll('[data-key]').forEach(b => {
    b.onclick = () => {
      const k = KEY_LIST.find(x => x.id === b.dataset.key);
      const who = S.player.name || 'الحارس';
      if(kl.out[k.id]){ delete kl.out[k.id]; kl.log.push({ t:now(), who, act:'رجّع', key:k.n }); toast('رجّعت مفتاح ' + k.n, 'good', 1500); sndKey(); }
      else { kl.out[k.id] = { n:who, t:now() }; kl.log.push({ t:now(), who, act:'استلم', key:k.n }); toast('استلمت مفتاح ' + k.n, 'info', 1500); sndKey(); }
      save(); openKeys();
    };
  });
}

function doInteract(){
  if(!World.ready || !World.ok){ return; }
  const z = World.nearestZone();
  if(!z){ toast('مفيش حاجة قريبة منك', 'info', 1400); return; }
  if(z.id === 'cam'){ openCCTV(); return; }
  if(z.id === 'keys'){ openKeys(); return; }
  if(z.id === 'patrol'){ doPatrol(); return; }
  if(z.id === 'gate'){
    if(World._visitorGateCb){
      const cb = World._visitorGateCb; World._visitorGateCb = null;
      cb(); sndDoor(); toast('استقبلت الزائر عند البوابة', 'good', 1600);
      return;
    }
    const last = (S.logs.entries||[]).slice(-3).reverse();
    sndClick();
    modal(`<b style="font-size:.88rem">البوابة الرئيسية</b>
      <div class="tiny muted">مفيش زائر مستني على البوابة دلوقتي.</div>
      <div class="card" style="padding:.4rem .5rem;display:flex;flex-direction:column;gap:.15rem">
        <div class="tiny muted">آخر الحركات المسجلة</div>
        ${last.length ? last.map(e=>`<div class="row" style="justify-content:space-between;gap:.3rem">
            <span class="tiny">${esc(e.t||'—')}</span>
            <b class="tiny" style="text-align:left">${esc(e.who||'')} — ${esc(e.what||'')}${e.res?' • '+esc(e.res):''}</b>
          </div>`).join('') : '<div class="tiny muted">مفيش حركات مسجلة النهاردة لسه.</div>'}
      </div>
      <button class="btn primary" onclick="closeModal()">تمام</button>`);
    return;
  }
  if(z.id === 'desk'){
    sndClick();
    const box = $('#desk-actions');
    if(box){ box.classList.remove('locked'); }
    toast('انت على المكتب — الأزرار شغالة', 'good', 1500);
  }
}

async function initWorld(c){
  try{
    if(!World.ready){
      const ok = await World.init(GL_CANVAS, c);
      if(!ok) throw new Error('no webgl');
      World.onPick = (name) => {
        if(name === 'visitor') act('askPurpose');
        else if(name === 'screen') go('computer','visitors');
      };
    } else {
      World.setCompany(c);
      World.resize(GL_CANVAS);
    }
    DESK.ready = true;
    setAmb(!(S.settings && S.settings.mute) && !(S.settings && S.settings.sound === false));
  }catch(e){
    console.warn('3D failed', e);
    DESK.ready = false;
    const w = $('#scene-wrap');
    if(w) w.insertAdjacentHTML('beforeend',
      `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#8fa2bb;font-size:.8rem">المكان مش بيتعرض على الجهاز ده</div>`);
  }
}

function applyTod(){
  try{ if(World.ready && World.ok && S.cur && World.setTimeOfDay) World.setTimeOfDay(S.cur.clock); }catch(e){}
}

function resumeVisitor(){
  const q = S.cur;
  const v = q.visitors[q.done];
  if(!v) { startVisitors(); return; }
  if(v.resolved){ q.done++; resumeVisitor(); return; }
  DESK.v = v;
  if(v.spawned){ paintActions(); return; }
  v.spawned = true;
  DESK.lines = [{kind:'sys', text:'زائر داخل من الباب…'}];
  paintDialogue();
  if(World.ready && World.ok){
    World.visitorIn(v, () => {
      const g = greetLine(v);
      line('them', g); speak(g, v.pers); paintActions();
    });
  } else {
    const g = greetLine(v);
    line('them', g); paintActions();
  }
}

function startVisitors(){
  const q = S.cur;
  if(q.done >= q.target){ endShift(); return; }
  resumeVisitor();
}

function greetLine(v){
  return pick(LINES.greet[v.pers] || LINES.greet.calm);
}

function paintDots(){
  const q = S.cur, d = $('#hud-dots');
  if(d){
    d.innerHTML = q.visitors.map((v,i) =>
      `<i class="${i < q.done ? 'done' : (i === q.done ? 'now' : '')}"></i>`).join('');
  }
  paintPerf();
}
function perfValue(){
  const q = S.cur;
  if(!q || !q.stats) return null;
  const st = q.stats;
  const n = (st.correct||0) + (st.wrong||0) + (st.partial||0);
  if(!n) return { kind:'rep', v: Math.round(S.player.rep) };
  return { kind:'acc', v: Math.round((((st.correct||0) + (st.partial||0)*0.5) / n) * 100) };
}
function paintPerf(){
  const el = $('#hud-perf'); if(!el) return;
  const p = perfValue();
  if(!p){ el.innerHTML = ''; el.className = 'perf'; return; }
  el.className = 'perf ' + (p.v >= 80 ? 'good' : p.v >= 60 ? 'mid' : 'bad');
  el.innerHTML = `<b>${p.v}%</b><span>${p.kind === 'acc' ? 'دقة الوردية' : 'سمعتك'}</span><i style="width:${Math.max(5, Math.min(100, p.v))}%"></i>`;
}

function refreshAlertBtn(){
  const b = $('#hud-alert');
  if(!b) return;
  const pending = S.cur.camEvents.filter(e => !e.handled && e.triggered).length;
  b.style.display = pending ? 'inline-flex' : 'none';
  b.textContent = '🚨 تنبيه كاميرات (' + pending + ')';
}

function nearWork(){
  if(!World.ready || !World.ok) return true;
  const z = World.nearestZone && World.nearestZone();
  if(z && (z.id === 'desk' || z.id === 'gate')) return true;
  if(DESK.v && World.visitor){
    const g = World.guard.position, p = World.visitor.position;
    if(Math.hypot(g.x-p.x, g.z-p.z) < 2.6) return true;
  }
  return false;
}

function paintActions(){
  const box = $('#desk-actions');
  if(!box) return;
  const v = DESK.v;
  if(!v){
    const q = S.cur, acc = q.stats.correct + q.stats.wrong + q.stats.partial;
    const pct = acc ? Math.round((q.stats.correct/acc)*100) : 0;
    const last = q.log.length ? q.log[q.log.length-1] : null;
    box.innerHTML = `<button class="btn primary wide" id="next-v">الزائر الجاي</button>
      <div class="wait-card">
        <div class="row" style="justify-content:space-between"><span class="tiny muted">زوار النهاردة</span><b class="tiny">${q.done} من ${q.target}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">دقة القرار</span><b class="tiny">${pct}%</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">حوادث</span><b class="tiny">${q.stats.incidents}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">آخر قرار</span><b class="tiny">${last ? esc(last.n) + ' — ' + RESULT_LABEL[last.act] : '—'}</b></div>
        <div class="tiny muted" style="margin-top:.2rem;line-height:1.5">راجع المواعيد والتصاريح من الكمبيوتر قبل ما الزائر يوصل.</div>
      </div>`;
    $('#next-v').onclick = () => startVisitors(); return; }
  const done = v.resolved;
  const camBtn = (v.cam && !v.cam.checked)
    ? (hasKey('k2')
        ? `<button class="btn blue sm wide cam-need" data-act="cam">📷 شوف كاميرا ${esc(v.cam.zone)} (لازم)</button>`
        : `<button class="btn ghost sm wide cam-need" data-act="needkey">🔒 محتاج مفتاح غرفة المراقبة</button>`)
    : '';
  // UI5: الزائر — علامة ✓ على اللي سألته، وفصل واضح بين «اسأل» و«القرار»
  const ok = k => (v.asked && v.asked[k]) ? ' ✓' : '';
  box.innerHTML = camBtn + `
    <div class="act-label wide">اسأل الأول</div>
    <button class="btn ghost sm${ok('id')?' asked':''}" data-act="askId" ${done?'disabled':''}>🪪 البطاقة${ok('id')}</button>
    <button class="btn ghost sm${ok('appt')?' asked':''}" data-act="askAppt" ${done?'disabled':''}>📅 الموعد${ok('appt')}</button>
    <button class="btn ghost sm${ok('purpose')?' asked':''}" data-act="askPurpose" ${done?'disabled':''}>❓ الغرض${ok('purpose')}</button>
    <button class="btn ghost sm${ok('permit')?' asked':''}" data-act="askPermit" ${done?'disabled':''}>📄 التصريح${ok('permit')}</button>
    <div class="act-label wide">القرار</div>
    <button class="btn green sm" data-act="allow" ${done?'disabled':''}>✅ دخول</button>
    <button class="btn red sm" data-act="refuse" ${done?'disabled':''}>⛔ رفض</button>
    <button class="btn blue sm wide" data-act="temp" ${done?'disabled':''}>🎫 تصريح مؤقت</button>
    <div class="act-label wide">تصعيد</div>
    <button class="btn ghost sm" data-act="call" ${done?'disabled':''}>☎️ اتصال</button>
    <button class="btn ghost sm" data-act="escalate" ${done?'disabled':''}>🚨 المشرف</button>
    <button class="btn ghost sm wide mic" id="mic-btn" ${done?'disabled':''}>🎤 اتكلم بصوتك</button>`;
  $$('[data-act]', box).forEach(b => b.onclick = () => act(b.dataset.act));
  const mb = $('#mic-btn', box);
  if(mb) mb.onclick = () => startMic(text => {
    const a = parseSpeech(text);
    if(a){ toast('فهمت: ' + (ACTIONS[a]?ACTIONS[a].label:a), 'info', 1500); act(a); }
    else toast('مش فاهم «' + text + '» — جرّب صيغة تانية', 'bad');
  });
}

function act(action){
  const v = DESK.v;
  if(!v || v.resolved) return;
  if(action === 'cam'){ openCCTV(); return; }
  if(action === 'needkey'){ toast('المفتاح في خزانة المفاتيح على الحيطة الشمال', 'info', 2400); return; }
  if(['allow','refuse','temp','call','escalate'].includes(action)){ decide(action); return; }
  if(v.asked[action.replace('ask','').toLowerCase()]) { /* ممكن يتسأل تاني */ }
  let text = '', kind = 'them';
  if(action === 'askId'){
    v.asked.id = true;
    text = v.hasId ? pick(LINES.idYes[v.pers]||LINES.idYes.calm) : pick(LINES.idNo[v.pers]||LINES.idNo.calm);
    line('me', ACTIONS.askId.say);
    if(v.hasId){ if(World.ready && World.ok) World.handCard(); setTimeout(()=>showIdCard(v), 500); }
    else { v.patience--; }
  }
  else if(action === 'askPurpose'){
    v.asked.purpose = true;
    text = v.minor ? 'جاي أشوف صاحبي اللي بيشتغل هنا.' : (v.delivery ? 'جاي أسلّم طلب لباب الخدمة.' : pick(LINES.purpose[v.pers]||LINES.purpose.calm));
    line('me', ACTIONS.askPurpose.say);
  }
  else if(action === 'askAppt'){
    v.asked.appt = true;
    line('me', ACTIONS.askAppt.say);
    if(v.liar || (v.appt && v.appt.day === 'اليوم')){
      text = pick(LINES.apptYes[v.pers]||LINES.apptYes.calm);
      if(v.liar) line('sys', 'النظام: مفيش موعد بالاسم ده — اتأكد من شاشة المواعيد.');
    } else {
      text = pick(LINES.apptNo[v.pers]||LINES.apptNo.calm);
    }
  }
  else if(action === 'askPermit'){
    v.asked.permit = true;
    line('me', ACTIONS.askPermit.say);
    text = v.permit ? pick(LINES.permitYes[v.pers]||LINES.permitYes.calm) : pick(LINES.permitNo[v.pers]||LINES.permitNo.calm);
  }
  if(text){ line(kind, text); speak(text, v.pers); }
  if(v.patience <= 0) losePatience(v);
  save();
}

function losePatience(v){
  if(v.resolved) return;
  line('sys', 'الزائر اتعصب ومشي. القرار اتأخر كتير.');
  S.cur.stats.wrong++; S.cur.stats.incidents++;
  S.player.rep = clamp(S.player.rep - 2, 0, 100);
  v.resolved = true; v.timedOut = true;
  setTimeout(() => advance(), 1400);
}

function showIdCard(v){
  const expired = v.idExp < '2026-12-28';
  modal(`
    <div class="idcard${expired?' expired':''}">
      <div class="id-top">
        <span class="id-h">بطاقة هوية / ID CARD</span>
        <span class="id-h">${esc(company().name)}</span>
      </div>
      <div class="id-main">
        <div class="id-facts">
          <div class="id-n">${esc(v.idName)}</div>
          <div class="id-row"><span>رقم البطاقة</span><b dir="ltr">${v.idNo}</b></div>
          <div class="id-row"><span>السن</span><b>${v.age} سنة</b></div>
          <div class="id-row"><span>تنتهي في</span><b dir="ltr" class="${expired?'bad':'ok'}">${v.idExp}</b></div>
        </div>
        <div class="id-photo ${v.gender==='f'?'f':'m'}"><div class="ph-body"></div><div class="ph-head"></div></div>
      </div>
      <div class="id-foot">
        <span class="id-badge ${expired?'bad':'ok'}">${expired?'بطاقة منتهية':'بطاقة سارية'}</span>
        <span class="id-h">نظام الزوار</span>
      </div>
      <div class="id-strip"></div>
    </div>
    ${v.idName !== v.name ? '<div class="tiny" style="color:#fbbf24">الاسم على البطاقة مش زي اللي قاله.</div>' : ''}
    <button class="btn primary" onclick="closeModal()">رجّع البطاقة</button>`);
}

const RESULT_LABEL = { allow:'دخول', refuse:'رفض', temp:'تصريح مؤقت', call:'اتصال بالموظف', escalate:'تصعيد للمشرف' };

function decide(action){
  const v = DESK.v, q = S.cur;
  if(!v || v.resolved) return;
  v.resolved = true;
  const correct = v.cam ? v.cam.right : v.cd.correct;
  const camPending = v.cam && !v.cam.checked;
  let res = 'wrong';
  if(action === correct) res = 'correct';
  else if((correct==='escalate' && action==='refuse') || (correct==='refuse' && action==='escalate')) res = 'partial';
  else if(correct==='escalate' && action==='call') res = 'partial';

  line('me', ACTIONS[action].say);

  if(camPending){
    // القرار مبني على كلام الزائر بس، من غير ما يتأكد من الكاميرا
    if(action === correct){
      res = 'partial';
      q.stats.partial++;
      S.player.xp += 4;
      line('sys', '🟡 القرار ده صح، بس انت ما شفتش الكاميرا. الزائر اللي بيدّعي حاجة لازم تتأكد منها من الكاميرا الأول.');
    } else {
      res = 'wrong';
      q.stats.wrong++; q.stats.incidents++;
      S.player.rep = clamp(S.player.rep - 3, 0, 100);
      line('bad', '❌ غلط. الصح كان: ' + RESULT_LABEL[correct] + ' — ' + (v.cam ? v.cam.seen : v.cd.why));
    }
    q.log.push({ n:v.name, act:action, res, why:'بدون تحقق كاميرا', t:fmtClock(q.clock) });
    if(res === 'wrong') S.logs.incidents.push({ d:S.day, t:fmtClock(q.clock), who:v.name, what:'قرار غلط: ' + RESULT_LABEL[action] });
    paintActions();
    q.clock += 14 + rnd(0,6);
    const cl0 = $('#hud-clock'); if(cl0) cl0.textContent = fmtClock(q.clock);
    // VEXIT1: الزائر بيمشي لحد البوابة ويخرج، وبعدها بس بييجي اللي بعده
    if(World.ready && World.ok) World.visitorOut(() => setTimeout(advance, 900));
    else setTimeout(() => advance(), 1900);
    save();
    return;
  }

  if(res === 'correct'){
    q.stats.correct++;
    S.player.xp += 12 + company().diff * 2;
    S.player.rep = clamp(S.player.rep + 1, 0, 100);
    line('good', '✅ قرار صح. ' + v.cd.why);
    sndGood();
  } else if(res === 'partial'){
    q.stats.partial++;
    S.player.xp += 5;
    line('sys', '🟡 قرار مقبول بس مش الإجراء الصح. الصح: ' + RESULT_LABEL[correct] + ' — ' + v.cd.why);
    beep(420,.1);
  } else {
    q.stats.wrong++; q.stats.incidents++;
    S.player.rep = clamp(S.player.rep - 3, 0, 100);
    line('bad', '❌ غلط. الصح كان: ' + RESULT_LABEL[correct] + ' — ' + v.cd.why);
    sndBad();
  }

  q.log.push({ n:v.name, act:action, res, why:v.cd.why, t:fmtClock(q.clock) });
  if(action === 'allow' || action === 'temp'){
    S.logs.entries.push({ d:S.day, t:fmtClock(q.clock), who:v.name, what:action==='temp'?'تصريح مؤقت':'دخول', res:RESULT_LABEL[action] });
  }
  if(action === 'refuse') S.logs.exits.push({ d:S.day, t:fmtClock(q.clock), who:v.name, what:'رفض دخول' });
  if(res === 'wrong') S.logs.incidents.push({ d:S.day, t:fmtClock(q.clock), who:v.name, what:'قرار غلط: ' + RESULT_LABEL[action] });

  const reaction = pick(LINES[(action === 'allow' || action === 'temp') ? 'allow' : 'refuse'][v.pers] || LINES.refuse.calm);
  setTimeout(() => { line('them', reaction); speak(reaction, v.pers); }, 300);

  paintActions();
  q.clock += 14 + rnd(0,6);
  const cl = $('#hud-clock'); if(cl) cl.textContent = fmtClock(q.clock);
  applyTod();

  // أحداث الكاميرات
  q.camEvents.forEach(e => {
    if(!e.handled && !e.triggered && e.at === (q.done + 1)){
      e.triggered = true;
      toast('📷 تنبيه من الكاميرات: ' + e.text, 'bad', 3000);
      beep(880,.08); setTimeout(()=>beep(660,.08),120);
      refreshAlertBtn();
    }
  });
  // VEXIT1: نفس الحكاية — مفيش زائر جديد قبل ما اللي قبله يخرج من البوابة
  if(World.ready && World.ok) World.visitorOut(() => setTimeout(advance, 900));
  else setTimeout(() => advance(), 1900);
  save();
}

function advance(){
  const q = S.cur;
  q.done++;
  DESK.v = null;
  save();
  paintDots();
  if(q.done >= q.target){ endShift(); return; }
  if(q.done === Math.ceil(q.target/2) && !q.stats.breakTaken){
    q.stats.breakTaken = true;
    modal(`<div style="text-align:center">
      <div style="font-size:1.8rem">☕</div>
      <b>وقت الاستراحة</b>
      <div class="tiny muted">نص الوردية خلص. خد ١٥ دقيقة وارجع.</div>
      <button class="btn primary" id="brk" style="margin-top:.4rem">خد الاستراحة</button></div>`);
    $('#brk').onclick = () => {
      q.clock += 15; S.player.rep = clamp(S.player.rep + 1, 0, 100);
      closeModal(); toast('استريحت ١٥ دقيقة', 'info'); renderDesk();
    };
    return;
  }
  renderDesk();
}

/* ================= CCTV ================= */
function renderCCTV(){
  const c = company(), q = S.cur;
  if(!q){ go('home'); return; }
  const pending = q.camEvents.filter(e => e.triggered && !e.handled);
  const ev = pending[0];
  const zones = c.zones;
  const alerts = new Set(q.camEvents.filter(e=>e.triggered&&!e.handled).map(e=>e.zone));
  const vv = DESK.v;
  const needCam = vv && vv.cam && !vv.cam.checked && !vv.resolved;
  $('#cctv-body').innerHTML = `
    <div class="cctv-top">
      <button class="btn ghost sm" id="cctv-back">‹ رجوع</button>
      <b style="font-size:.78rem">غرفة المراقبة</b>
      <span class="tag ${ev?'r':'g'}">${ev ? 'تنبيه شغّال' : 'الوضع هادي'}</span>
      <div style="flex:1"></div>
      <span class="tiny muted">${fmtClock(q.clock)}</span>
    </div>
    <div class="cctv-grid">
      ${zones.map((z,i) => camTile(z, i, alerts.has(i))).join('')}
    </div>
    ${needCam ? `
      <div class="camcheck">
        <div class="camcheck-head">
          <span class="tag r">طلب تحقق</span>
          <b style="font-size:.72rem">${esc(vv.name)} — «${esc(vv.cam.claim)}»</b>
        </div>
        <div class="camcheck-view ${vv.cam.truth}">
          <div class="cc-label">${esc(vv.cam.zone)} • CAM LIVE</div>
          <div class="cc-floor"></div>
          <div class="cc-wall"></div>
          ${vv.cam.truth==='confirm' ? '<div class="cc-fig"></div><div class="cc-time">' + fmtClock(q.clock) + '</div>' : '<div class="cc-empty">مفيش حركة في المنطقة</div>'}
          <div class="scanline"></div>
        </div>
        <div class="camcheck-actions">
          <div class="tiny">${esc(vv.cam.seen)}</div>
          <button class="btn green sm" id="cam-ok">✅ سجّل المشهد وارجع للزائر</button>
        </div>
      </div>` : ''}
    ${ev ? `
      <div class="desk-panel" style="grid-template-columns:1fr;padding:.4rem">
        <div class="tiny" style="color:#fca5a5">🚨 ${esc(ev.text)} — ${esc(zones[ev.zone]||'')}</div>
        <div class="desk-actions" style="grid-template-columns:repeat(4,1fr)">
          ${CAM_ACTIONS.map(a=>`<button class="btn ghost sm" data-cam="${a.id}">${a.label}</button>`).join('')}
        </div>
      </div>` : ''}
    <div class="desk-panel" style="grid-template-columns:1fr;padding:.35rem">
      <div class="tiny muted">سجل الأحداث: ${q.camEvents.filter(e=>e.handled).length} تم التعامل • ${pending.length} منتظر</div>
    </div>`;

  $('#cctv-back').onclick = () => go('desk');
  $$('[data-cam]').forEach(b => b.onclick = () => handleCam(b.dataset.cam));
  const okBtn = $('#cam-ok');
  if(okBtn) okBtn.onclick = () => {
    vv.cam.checked = true;
    q.stats.camOk++;
    S.player.xp += 6;
    line('sys', '📷 ' + vv.cam.zone + ': ' + vv.cam.seen);
    toast('اتسجل المشهد في السجل', 'good');
    beep(700,.08);
    save();
    go('desk');
  };
}

function camTile(zone, i, alert){
  const scenes = ['gate','lobby','parking','corridor','backdoor','roof'];
  const type = scenes[i % scenes.length];
  return `<div class="cam ${alert?'alert':''}">
    <div class="cam-label">${esc(zone)}</div>
    <div class="rec">● REC</div>
    <div class="cam-scene cs cs-${type}">
      <div class="wall"></div><div class="flr"></div>
      ${type==='gate'? '<div class="doorway" style="left:42%"></div>':''}
      ${type==='parking'? '<div class="car" style="left:20%"></div><div class="car" style="left:58%"></div>':''}
      ${type==='corridor'? '<div class="doorway" style="left:10%"></div><div class="doorway" style="left:70%"></div>':''}
      ${type==='roof'? '<div class="box" style="left:30%"></div><div class="box" style="left:64%"></div>':''}
      ${type==='backdoor'? '<div class="doorway" style="left:44%"></div>':''}
      <div class="fig ${alert?'walk':''}" style="left:${20+i*8}%"></div>
      ${alert? '<div class="alertmark" style="left:46%;bottom:44%">⚠️</div>':''}
    </div>
    <div class="scanline"></div><div class="noise"></div>
  </div>`;
}

function handleCam(action){
  const q = S.cur;
  const ev = q.camEvents.find(e => e.triggered && !e.handled);
  if(!ev) { toast('مفيش تنبيه شغّال', 'info'); return; }
  ev.handled = true;
  if(action === ev.correct){
    q.stats.camOk++; S.player.xp += 10;
    toast('✅ ' + ev.ok, 'good');
    sndGood();
    S.logs.incidents.push({ d:S.day, t:fmtClock(q.clock), who:'كاميرات', what:ev.text + ' — ' + ev.ok });
  } else {
    q.stats.camBad++; q.stats.incidents++;
    S.player.rep = clamp(S.player.rep - 3, 0, 100);
    toast('❌ ' + ev.bad, 'bad');
    sndBad();
    S.logs.incidents.push({ d:S.day, t:fmtClock(q.clock), who:'كاميرات', what:ev.text + ' — ' + ev.bad });
  }
  q.clock += 6;
  applyTod();
  save();
  renderCCTV();
}

/* ================= COMPUTER (نظام الأمن) ================= */

/* ---------- خريطة المبنى ---------- */
let MAP_T = null;
const ZSHORT = { desk:'المكتب', gate:'البوابة', cam:'المراقبة', keys:'المفاتيح', patrol:'الدورية' };
function stopMap(){ if(MAP_T){ clearInterval(MAP_T); MAP_T = null; } }
function startMap(){
  stopMap();
  const cv = document.querySelector('#map-cv');
  if(!cv) return;
  const tick = () => {
    const scr = document.getElementById('scr-computer');
    if(!cv.isConnected || !scr || !scr.classList.contains('active')){ stopMap(); return; }
    drawMap(cv);
  };
  tick();
  MAP_T = setInterval(tick, 250);
}
function drawMap(cv){
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  g.clearRect(0,0,W,H);
  const X0 = -5.4, X1 = 8.6, Z0 = -5.3, Z1 = 5.3;
  const pad = 14;
  const s = Math.min((W-pad*2)/(X1-X0), (H-pad*2)/(Z1-Z0));
  const ox = (W - (X1-X0)*s)/2, oy = (H - (Z1-Z0)*s)/2;
  const px = x => ox + (x - X0)*s;
  const pz = z => oy + (z - Z0)*s;
  g.fillStyle = '#0a1119'; g.fillRect(0,0,W,H);
  g.strokeStyle = 'rgba(80,120,160,.12)'; g.lineWidth = 1;
  for(let x=Math.ceil(X0); x<=X1; x++){ g.beginPath(); g.moveTo(px(x),pz(Z0)); g.lineTo(px(x),pz(Z1)); g.stroke(); }
  for(let z=Math.ceil(Z0); z<=Z1; z++){ g.beginPath(); g.moveTo(px(X0),pz(z)); g.lineTo(px(X1),pz(z)); g.stroke(); }
  g.fillStyle = '#16222f';
  g.fillRect(px(4.7), pz(0.6), (8.3-4.7)*s, (2.8-0.6)*s);
  g.fillStyle = '#132030';
  g.fillRect(px(-5), pz(-5), 10*s, 10*s);
  g.strokeStyle = '#33506b'; g.lineWidth = 2;
  g.strokeRect(px(-5), pz(-5), 10*s, 10*s);
  g.strokeRect(px(4.7), pz(0.6), (8.3-4.7)*s, (2.8-0.6)*s);
  g.strokeStyle = '#4b7ba6'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(px(4.7), pz(0.95)); g.lineTo(px(4.7), pz(2.45)); g.stroke();
  const furn = [[-0.9,-2.95,1.8,0.6],[1.2,-3.5,0.9,0.9],[-4.6,-2.1,0.6,1.9],[-4.6,1.6,0.6,1.4],[3.3,-2.6,0.6,1.0]];
  g.fillStyle = 'rgba(120,160,200,.16)';
  furn.forEach(([x,z,w,d]) => g.fillRect(px(x), pz(z), w*s, d*s));
  const zones = (World.zones ? World.zones() : []);
  const here = (World.nearestZone ? World.nearestZone() : null);
  zones.forEach(z => {
    const on = here && here.id === z.id;
    g.beginPath(); g.arc(px(z.x), pz(z.z), z.r*s, 0, Math.PI*2);
    g.fillStyle = on ? 'rgba(52,211,153,.18)' : 'rgba(56,189,248,.08)'; g.fill();
    g.strokeStyle = on ? 'rgba(52,211,153,.85)' : 'rgba(56,189,248,.5)';
    g.lineWidth = on ? 2.4 : 1.5; g.setLineDash([4,4]); g.stroke(); g.setLineDash([]);
    g.fillStyle = on ? '#a7f3d0' : '#7dd3fc'; g.font = 'bold 15px sans-serif'; g.textAlign = 'center';
    const ly = Math.max(14, Math.min(H-6, pz(z.z) - z.r*s - 7));
    g.fillText(ZSHORT[z.id] || z.label, Math.max(30, Math.min(W-30, px(z.x))), ly);
  });
  (World.npcs||[]).forEach(n => {
    if(!n.root || n.root.visible === false) return;
    g.beginPath(); g.arc(px(n.root.position.x), pz(n.root.position.z), 6, 0, Math.PI*2);
    g.fillStyle = '#60a5fa'; g.fill();
  });
  try{
    if(World.visitor && World.visitor.visible){
      g.beginPath(); g.arc(px(World.visitor.position.x), pz(World.visitor.position.z), 6.5, 0, Math.PI*2);
      g.fillStyle = '#fbbf24'; g.fill();
    }
  }catch(e){}
  if(World.guard){
    const gx = px(World.guard.position.x), gz = pz(World.guard.position.z), ry = World.guard.rotation.y;
    g.save(); g.translate(gx, gz); g.rotate(-ry);
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3.5); g.lineTo(-6.5, 7); g.closePath();
    g.fillStyle = '#34d399'; g.fill();
    g.strokeStyle = '#0b1a14'; g.lineWidth = 1.5; g.stroke();
    g.restore();
    g.fillStyle = '#a7f3d0'; g.font = 'bold 14px sans-serif'; g.textAlign = 'center';
    g.fillText('أنت', gx, Math.min(H-4, gz + 22));
  }
}

const OS_APPS = [
  { id:'dashboard', name:'لوحة الأمن', icon:'📊' },
  { id:'visitors',  name:'الزوار',     icon:'👥' },
  { id:'employees', name:'الموظفين',   icon:'🧑‍💼' },
  { id:'permits',   name:'التصاريح',   icon:'🎫' },
  { id:'appts',     name:'المواعيد',   icon:'📅' },
  { id:'entries',   name:'سجل الدخول', icon:'➡️' },
  { id:'exits',     name:'سجل الخروج', icon:'⬅️' },
  { id:'incidents', name:'الحوادث',    icon:'⚠️' },
  { id:'shift',     name:'الورديات',   icon:'🗓️' },
  { id:'emergency', name:'الطوارئ',    icon:'🚨' },
  { id:'stats',     name:'إحصائيات',   icon:'📈' },
  { id:'messages',  name:'رسائل داخلية', icon:'✉️' },
  { id:'approvals', name:'موافقات',    icon:'✅' },
  { id:'map',       name:'خريطة المبنى', icon:'🗺️' },
  { id:'archive',   name:'الأرشيف',    icon:'🗄️' }
];
let OS = { app:'dashboard', page:0, search:'', drill:false };

function renderComputer(app){
  if(app) OS.app = app;
  const c = company(), q = S.cur;
  const appDef = OS_APPS.find(a=>a.id===OS.app) || OS_APPS[0];
  $('#computer-body').innerHTML = `
    <div class="os">
      <div class="os-icons">
        ${OS_APPS.map(a=>`<button class="os-icon ${a.id===OS.app?'active':''}" data-os="${a.id}"><span class="ic">${a.icon}</span><span>${a.name}</span></button>`).join('')}
      </div>
      <div class="os-window">
        <div class="win-bar">
          <span>${appDef.icon}</span><b>${appDef.name} — ${c.name}</b>
          <div class="win-dots"><i class="y"></i><i></i></div>
        </div>
        <div class="win-body" id="win-body">${osBody(OS.app)}</div>
      </div>
      <div class="os-taskbar">
        <button class="btn ghost sm" id="os-close" style="padding:.2rem .5rem">‹ رجوع للمكتب</button>
        ${OS_APPS.slice(0,5).map(a=>`<button class="tb-app ${a.id===OS.app?'active':''}" data-os="${a.id}">${a.icon} ${a.name}</button>`).join('')}
        <div class="os-clock">${fmtClock(q?q.clock:480)}</div>
      </div>
    </div>`;
  $$('[data-os]').forEach(b => b.onclick = () => { OS.page = 0; OS.search = ''; go('computer', b.dataset.os); });
  $('#os-close').onclick = () => go('desk');
  bindOs();
  dragWindow();
  if(OS.app === 'map') startMap();
}

function dragWindow(){
  if(window.innerWidth < 520) return;   // OS1: على الموبايل الشباك بعرض الشاشة — السحب ملوش لازمة
  const win = $('.os-window'), bar = $('.win-bar');
  if(!win || !bar) return;
  let sx=0, sy=0, ox=0, oy=0, on=false;
  const down = e => { on=true; const p=e.touches?e.touches[0]:e; sx=p.clientX; sy=p.clientY; ox=win.offsetLeft; oy=win.offsetTop; };
  const move = e => {
    if(!on) return;
    const p = e.touches?e.touches[0]:e;
    win.style.left = clamp(ox + (p.clientX-sx), 0, win.parentElement.clientWidth - 60) + 'px';
    win.style.top  = clamp(oy + (p.clientY-sy), 0, win.parentElement.clientHeight - 60) + 'px';
  };
  const up = () => on=false;
  bar.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function tableHTML(headers, rows, empty){
  if(!rows.length) return `<div class="tiny muted" style="padding:.6rem;text-align:center">${empty||'مفيش بيانات'}</div>`;
  return `<table class="grid"><thead><tr>${headers.map(h=>`<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r=>`<tr>${r.map((c,i)=>`<td data-l="${esc(headers[i]||'')}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function pagerHTML(total, per){
  const pages = Math.max(1, Math.ceil(total/per));
  return `<div class="pager">
    <button class="btn ghost sm" data-pg="-1" ${OS.page<=0?'disabled':''}>‹</button>
    <span class="tiny muted">صفحة ${OS.page+1} من ${pages}</span>
    <button class="btn ghost sm" data-pg="1" ${OS.page>=pages-1?'disabled':''}>›</button></div>`;
}

function osBody(app){
  const q = S.cur, c = company();
  if(!q) return '<div class="tiny muted">مفيش وردية شغالة</div>';
  const D = q.data || {appts:[],emps:[],watch:[],permits:[]};
  const per = (window.innerWidth < 520 ? 4 : 6), p = OS.page;
  switch(app){
    case 'dashboard': {
      const acc = q.stats.correct + q.stats.wrong + q.stats.partial;
      const pct = acc ? Math.round((q.stats.correct / acc) * 100) : 0;
      return `<div class="kpi-row">
          <div class="kpi"><b>${q.done} من ${q.target}</b><span>زوار النهاردة</span></div>
          <div class="kpi"><b>${pct}%</b><span>دقة القرار</span></div>
          <div class="kpi"><b>${q.stats.incidents}</b><span>حوادث</span></div>
        </div>
        <div class="tiny" style="color:#cbd8e8;line-height:1.6">
          <b>حالة المبنى:</b> ${q.stats.incidents>1?'⚠️ فيه ملاحظات':'✅ مستقر'}<br>
          <b>الوردية:</b> ${c.shift} — الساعة ${fmtClock(q.clock)}<br>
          <b>تنبيهات كاميرات:</b> ${q.camEvents.filter(e=>e.triggered&&!e.handled).length} منتظر
        </div>
        <div class="tiny muted">آخر قرارات: ${q.log.slice(-2).map(l=>esc(l.n)+' — '+RESULT_LABEL[l.act]).join(' • ') || '—'}</div>`;
    }
    case 'visitors': {
      const rows = D.appts.map(a => [a.name, a.time, a.host, a.dept, a.ref]);
      return `<div class="tiny muted">المواعيد المتوقعة النهاردة — دور بالاسم قبل أي قرار</div>
        ${tableHTML(['الاسم','الوقت','الموظف','الإدارة','رقم'], rows.slice(p*per, p*per+per), 'مفيش مواعيد')}
        ${pagerHTML(rows.length, per)}
        ${D.watch.length?`<div class="tiny" style="color:#fca5a5;margin-top:.2rem">⚠️ على قائمة الممنوعين: ${D.watch.map(w=>esc(w.name)).join('، ')}</div>`:''}`;
    }
    case 'employees': {
      const all0 = D.emps || [];
      const expired = all0.filter(e=>e.status!=='سارية').length;
      const term = (OS.search||'').trim().toLowerCase();
      const all = term ? all0.filter(e => (e.name+' '+e.id+' '+e.dept+' '+(e.role||'')).toLowerCase().includes(term)) : all0;
      const perE = 5;
      const list = all.slice(p*perE, p*perE+perE);
      return `<div class="tiny muted">${all0.length} موظف • ${expired} بطاقة منتهية — اضغط على أي موظف تشوف ملفه</div>
        <input id="emp-q" class="emp-search" value="${esc(OS.search||'')}" placeholder="دور بالاسم أو رقم الموظف">
        ${list.map(e => `<button class="emp-row" data-emp="${all0.indexOf(e)}">
            <span class="emp-av">${esc((e.name||'؟')[0])}</span>
            <span class="emp-main"><b>${esc(e.name)}</b><i>${esc(e.id)} • ${esc(e.dept)} • ${esc(e.role||'')}</i></span>
            <span class="tag ${e.status==='سارية'?'g':'r'}">${esc(e.status)}</span>
          </button>`).join('') || '<div class="tiny muted">مفيش نتايج للبحث</div>'}
        ${pagerHTML(all.length, perE)}`;
    }
    case 'permits': {
      const rows = D.permits.map(e => [e.name, e.zone, e.exp, e.status, e.ref]);
      return `${tableHTML(['الاسم','المنطقة','ينتهي','الحالة','رقم'], rows.slice(p*per,p*per+per), 'مفيش تصاريح')}${pagerHTML(rows.length, per)}`;
    }
    case 'appts': {
      const rows = D.appts.map(a => [a.name, a.time, a.day||'اليوم', a.host, a.dept]);
      return `${tableHTML(['الاسم','الوقت','اليوم','الموظف','الإدارة'], rows.slice(p*per,p*per+per), 'مفيش مواعيد')}${pagerHTML(rows.length, per)}`;
    }
    case 'entries': {
      const rows = S.logs.entries.slice(-40).reverse().map(e => [e.d||'-', e.t||'-', e.who, e.what, e.res||'-']);
      return `${tableHTML(['يوم','وقت','الاسم','الإجراء','النتيجة'], rows.slice(p*per,p*per+per), 'مفيش دخول مسجل')}${pagerHTML(rows.length, per)}`;
    }
    case 'exits': {
      const rows = S.logs.exits.slice(-40).reverse().map(e => [e.d||'-', e.t||'-', e.who, e.what]);
      return `${tableHTML(['يوم','وقت','الاسم','الإجراء'], rows.slice(p*per,p*per+per), 'مفيش خروج مسجل')}${pagerHTML(rows.length, per)}`;
    }
    case 'incidents': {
      const rows = S.logs.incidents.slice(-40).reverse().map(e => [e.d||'-', e.t||'-', e.who, e.what]);
      return `${tableHTML(['يوم','وقت','المصدر','التفاصيل'], rows.slice(p*per,p*per+per), 'مفيش حوادث — تمام')}${pagerHTML(rows.length, per)}
        <button class="btn ghost sm" id="add-inc" style="margin-top:.2rem">➕ سجّل حادثة</button>`;
    }
    case 'shift': {
      const rows = [0,1,2,3].map(i => {
        const d = new Date(Date.now() + i*86400000);
        return [d.toLocaleDateString('ar-EG', {weekday:'long'}), i===0?c.shift:(i%2?'مسائي ٢م – ١٠م':'صباحي ٨ص – ٤م'), 'مكتب الأمن', i===0?'إنت':pick(['م. حسن','أ. كريم','م. سلمى'])];
      });
      return tableHTML(['اليوم','الوردية','الموقع','الحارس'], rows);
    }
    case 'emergency': {
      return `<div class="tiny muted">إشعارات الطوارئ والتدريبات</div>
        <div class="rule"><span>🚨</span><span>تدريب إخلاء النهاردة الساعة ١٢ — لازم تأكيد الاستلام.</span></div>
        <div class="rule"><span>🧯</span><span>طفايات الحريق في الدور الأرضي اتفحصت امبارح.</span></div>
        <button class="btn ghost sm" id="ack-emg" style="margin-top:.3rem">✅ أقر باستلام التنبيهات</button>`;
    }
    case 'messages': {
      const msgs = q.msgs || [];
      const unread = msgs.filter(m=>!m.read).length;
      return `<div class="tiny muted">صندوق الرسائل الداخلية — ${unread} غير مقروء</div>
        ${msgs.map(m => `<div class="msg ${m.read?'':'new'}">
            <div class="msg-h"><b>${esc(m.from)}</b><span>${esc(m.t)}</span></div>
            <div class="msg-b">${esc(m.text)}</div>
            ${m.read?'':'<button class="btn ghost sm" data-msg="'+m.id+'">علّم كمقروء</button>'}
          </div>`).join('') || '<div class="tiny muted">مفيش رسائل</div>'}`;
    }
    case 'approvals': {
      const list = q.approvals || [];
      const pend = list.filter(a=>a.state==='pending').length;
      return `<div class="tiny muted">${pend} طلب مستني قرارك — كل موافقة بتتسجل باسمك.</div>
        ${list.map(a => `<div class="appr ${a.state}">
            <div class="msg-h"><b>${esc(a.who)}</b><span>${a.state==='pending'?'منتظر':(a.state==='approved'?'✅ موافقة':'⛔ رفض')}</span></div>
            <div class="msg-b"><b>${esc(a.what)}</b><br><span class="tiny">${esc(a.detail)}</span></div>
            ${a.state==='pending'?`<div class="row" style="gap:.3rem"><button class="btn green sm" data-appr="${a.id}:approve">✅ موافقة</button><button class="btn red sm" data-appr="${a.id}:reject">⛔ رفض</button></div>`:''}
          </div>`).join('') || '<div class="tiny muted">مفيش طلبات</div>'}`;
    }
    case 'map': {
      const zs = (World.zones ? World.zones() : []).map(z=>z.label).join(' • ');
      return `<div class="map-wrap"><canvas id="map-cv" width="660" height="380"></canvas></div>
        <div class="map-legend">
          <span><i class="dot you"></i> الحارس</span>
          <span><i class="dot npc"></i> موظفين</span>
          <span><i class="dot vis"></i> زائر</span>
          <span><i class="dot zone"></i> نقطة تفاعل</span>
        </div>
        <div class="tiny muted">${esc(zs)}</div>`;
    }
    case 'archive': {
      const rows = (S.history||[]).slice().reverse().map(h => [h.d||'-', h.t||'']);
      const pat = ((S.logs&&S.logs.patrols)||[]).slice().reverse().slice(0,5).map(x => [x.d+' • '+x.t, x.who||'—']);
      return `<div class="tiny muted">أرشيف الورديات والقرارات السابقة</div>
        ${tableHTML(['اليوم','التفاصيل'], rows.slice(p*per,p*per+per), 'مفيش أرشيف لسه')}
        ${pagerHTML(rows.length, per)}
        <div class="tiny muted" style="margin-top:.4rem">سجل الدوريات</div>
        ${tableHTML(['الوقت','الحارس'], pat, 'مفيش دوريات مسجلة')}`;
    }
    case 'stats': {
      const acc = q.stats.correct + q.stats.wrong + q.stats.partial;
      const pct = acc ? Math.round((q.stats.correct/acc)*100) : 0;
      return `<div class="kpi-row"><div class="kpi"><b>${q.stats.correct}</b><span>قرار صح</span></div>
        <div class="kpi"><b>${q.stats.wrong}</b><span>قرار غلط</span></div>
        <div class="kpi"><b>${pct}%</b><span>الدقة</span></div></div>
        <div class="kpi-row"><div class="kpi"><b>${q.stats.camOk}</b><span>تنبيهات اتعاملت</span></div>
        <div class="kpi"><b>${q.stats.camBad}</b><span>تنبيهات ضاعت</span></div>
        <div class="kpi"><b>${q.clock-480}</b><span>دقيقة شغل</span></div></div>
        <div class="tiny muted" style="margin-top:.2rem">السجل الوظيفي الكامل في شاشة «السجل الوظيفي».</div>`;
    }
  }
  return '';
}

function empFile(e){
  if(!e) return;
  const st = empState(e), mv = empMoves(e);
  const moves = [...mv.en.map(x=>({d:x.d,t:x.t,dir:'دخول'})), ...mv.ex.map(x=>({d:x.d,t:x.t,dir:'خروج'}))]
    .slice(-3).reverse();
  modal(`
    <div class="row" style="gap:.45rem;align-items:center">
      <div class="emp-av" style="width:1.9rem;height:1.9rem;font-size:.85rem">${esc((e.name||'؟')[0])}</div>
      <div style="flex:1;min-width:0"><b style="font-size:.82rem">${esc(e.name)}</b>
        <div class="tiny muted">${esc(e.id)} • ${esc(e.dept)}</div></div>
      <span class="tag ${e.status==='سارية'?'g':'r'}">${esc(e.status)}</span>
      <button class="btn ghost sm" id="emp-close" style="padding:.1rem .4rem">✕</button>
    </div>
    <div class="card" style="padding:.35rem .45rem;display:flex;flex-direction:column;gap:.1rem">
      <div class="row" style="justify-content:space-between"><span class="tiny muted">المسمى</span><b class="tiny">${esc(e.role||'—')}</b></div>
      <div class="row" style="justify-content:space-between"><span class="tiny muted">التحويلة</span><b class="tiny">${esc(e.ext||'—')}</b></div>
      <div class="row" style="justify-content:space-between"><span class="tiny muted">الوردية</span><b class="tiny">${esc(e.shift||'—')}</b></div>
      <div class="row" style="justify-content:space-between"><span class="tiny muted">البطاقة تنتهي</span><b class="tiny">${esc(e.badge)}</b></div>
      <div class="row" style="justify-content:space-between"><span class="tiny muted">المناطق المسموحة</span><b class="tiny" style="max-width:62%;text-align:left">${esc((e.zones||[]).join('، ')||'—')}</b></div>
    </div>
    <div class="tiny" style="color:${st.inside?'#6ee7b7':'#93c5fd'}">${st.inside?'🟢':'⚪'} ${esc(st.txt)}</div>
    <div class="tiny muted">اتعيّن ${esc(e.hired||'—')} • ${moves.length?('آخر حركة '+esc(moves[0].t+' '+moves[0].dir)):'مفيش حركة مسجلة'}</div>
    ${e.status!=='سارية'?`<div class="tiny" style="color:#fca5a5">بطاقة منتهية — أي دخول بيتصعّد للمشرف.</div>`:''}
    <div class="row" style="gap:.3rem">
      <button class="btn green sm" id="emp-call">☎️ اتصل</button>
      <button class="btn ghost sm" id="emp-msg">✉️ رسالة</button>
      ${e.status!=='سارية'?`<button class="btn red sm" id="emp-esc">🚨 تصعيد</button>`:''}
    </div>`);
  $('#emp-close').onclick = () => closeModal();
  $('#emp-call').onclick = () => empCall(e);
  $('#emp-msg').onclick = () => empMessage(e);
  const escB = $('#emp-esc');
  if(escB) escB.onclick = () => empEscalate(e);
}

function empCall(e){
  if(!S.cur) return;
  S.cur.clock += 2;
  S.cur.msgs = S.cur.msgs || [];
  const t = fmtClock(S.cur.clock), answered = Math.random() > 0.22;
  if(answered){
    S.cur.msgs.push({ id:'c'+Date.now(), from:e.name, t, read:false, kind:'info',
      text:'(مكالمة) ' + pick(EMP_ANSWERS) });
    toast('المكالمة وصلت — ' + e.name + ' رد', 'good');
    line('sys', '☎️ اتصلت بـ ' + e.name + ' — رد');
  } else {
    S.cur.msgs.push({ id:'c'+Date.now(), from:e.name, t, read:false, kind:'info',
      text:'(مكالمة) مردش — التحويلة ' + (e.ext||'—') + ' رنّت ومحدش رد.' });
    toast(e.name + ' مردش على التحويلة ' + (e.ext||''), 'bad');
    line('sys', '☎️ ' + e.name + ' مردش على التحويلة ' + (e.ext||''));
  }
  e.called = true;
  save(); renderComputer(); empFile(e);
}

function empMessage(e){
  if(!S.cur) return;
  modal(`<b style="font-size:.85rem">رسالة لـ ${esc(e.name)}</b>
    <input id="em-t" class="emp-search" placeholder="اكتب رسالتك">
    <div class="row" style="gap:.3rem"><button class="btn primary sm" id="em-ok">ابعت</button>
      <button class="btn ghost sm" id="em-cancel">إلغاء</button></div>`);
  $('#em-cancel').onclick = () => empFile(e);
  $('#em-ok').onclick = () => {
    const txt = ($('#em-t').value || '').trim();
    if(!txt){ toast('اكتب رسالة الأول', 'bad'); return; }
    S.cur.msgs = S.cur.msgs || [];
    S.cur.msgs.push({ id:'o'+Date.now(), from:'إنت', t:fmtClock(S.cur.clock), read:true, kind:'info', text:txt });
    toast('الرسالة اتبعتت', 'good'); save(); renderComputer(); empFile(e);
    setTimeout(() => {
      if(!S.cur || S.cur.finished) return;
      S.cur.msgs.push({ id:'r'+Date.now(), from:e.name, t:fmtClock(S.cur.clock), read:false, kind:'info', text:pick(EMP_REPLIES) });
      toast('رد جديد من ' + e.name, 'info');
      save(); if(OS.app === 'messages') renderComputer();
    }, 3500);
  };
}

function empEscalate(e){
  if(!S.cur) return;
  const t = fmtClock(S.cur.clock);
  S.cur.msgs = S.cur.msgs || [];
  S.logs.incidents.push({ d:S.day, t, who:e.name, what:'بطاقة منتهية (' + e.badge + ') — تصعيد للمشرف' });
  S.cur.msgs.push({ id:'s'+Date.now(), from:'المشرف م. حسن', t, read:false, kind:'info',
    text:'استلمت التصعيد بخصوص ' + e.name + ' — البطاقة منتهية من ' + e.badge + '. مفيش دخول غير بتصريح مؤقت من الـ HR.' });
  e.escalated = true;
  S.player.xp += 6;
  toast('اتصعّد للمشرف — اتسجل في الحوادث', 'good');
  line('sys', '🚨 تصعيد بطاقة ' + e.name + ' للمشرف');
  save(); renderComputer(); empFile(e);
}

function bindOs(){
  $$('[data-emp]').forEach(b => b.onclick = () => empFile((S.cur.data.emps||[])[+b.dataset.emp]));
  const eq = $('#emp-q');
  if(eq) eq.oninput = () => {
    OS.search = eq.value; OS.page = 0; renderComputer();
    const n = $('#emp-q'); if(n){ n.focus(); n.setSelectionRange(n.value.length, n.value.length); }
  };
  $$('[data-msg]').forEach(b => b.onclick = () => {
    const m = (S.cur.msgs||[]).find(x=>x.id===b.dataset.msg);
    if(!m || m.read) return;
    m.read = true;
    if(m.kind === 'watch' && m.name){
      S.cur.data.watch.push({ name:m.name, reason:'بلاغ مشرف — ممنوع دخول', date:'2026-12-28' });
      toast('اتضاف ' + m.name + ' لقائمة الممنوعين', 'info', 2200);
    }
    save(); renderComputer();
  });
  $$('[data-appr]').forEach(b => b.onclick = () => {
    const [id, act] = b.dataset.appr.split(':');
    const a = (S.cur.approvals||[]).find(x=>x.id===id);
    if(!a || a.state !== 'pending') return;
    a.state = act === 'approve' ? 'approved' : 'rejected';
    const ok = (act === 'reject' && a.right === 'reject') || (act === 'approve' && a.right === 'approve');
    if(ok){ S.player.xp += 8; S.player.rep = clamp(S.player.rep+1,0,100); toast('✅ قرار سليم', 'good'); }
    else { S.cur.stats.incidents++; S.player.rep = clamp(S.player.rep-2,0,100); toast('❌ القرار ده فتح ثغرة', 'bad'); }
    S.logs.incidents.push({ d:S.day, t:fmtClock(S.cur.clock), who:a.who, what:a.what + ' — ' + (act==='approve'?'موافقة':'رفض') });
    save(); renderComputer();
  });
  $$('[data-pg]').forEach(b => b.onclick = () => { OS.page = Math.max(0, OS.page + (+b.dataset.pg)); renderComputer(); });
  const addInc = $('#add-inc');
  if(addInc) addInc.onclick = () => {
    modal(`<b>تسجيل حادثة</b>
      <input id="inc-t" class="btn ghost" style="text-align:right;padding:.5rem" placeholder="اكتب وصف الحادثة">
      <button class="btn primary" id="inc-ok">سجّل</button>`);
    $('#inc-ok').onclick = () => {
      const t = ($('#inc-t').value||'').trim();
      if(!t){ toast('اكتب وصف', 'bad'); return; }
      S.logs.incidents.push({ d:S.day, t:fmtClock(S.cur?S.cur.clock:480), who:S.player.name, what:t });
      S.player.xp += 4; save(); closeModal(); toast('اتسجلت', 'good'); renderComputer();
    };
  };
  const ack = $('#ack-emg');
  if(ack) ack.onclick = () => { S.player.xp += 3; S.player.rep = clamp(S.player.rep+1,0,100); save(); toast('تم الاستلام', 'good'); };
}

/* ================= REVIEW ================= */
function endShift(){
  const q = S.cur;
  if(!q || q.finished) return;
  q.finished = true;
  setAmb(false);
  const c = company(), p = S.player;
  const acc = q.stats.correct + q.stats.wrong + q.stats.partial;
  const accPct = acc ? Math.round(((q.stats.correct + q.stats.partial*0.5) / acc) * 100) : 0;
  const base = Math.round(c.salary / 26 * RANKS[p.rank].mul);
  const bonus = q.stats.correct * 12 + q.stats.camOk * 15 + (q.stats.patrol||0) * 8;
  const pendAppr = (q.approvals||[]).filter(a=>a.state==='pending').length;
  const penalty = q.stats.wrong * 15 + q.stats.camBad * 25 + pendAppr * 10;
  const pay = Math.max(0, base + bonus - penalty);
  q.report = { accPct, base, bonus, penalty, pay, patrol:q.stats.patrol||0 };
  p.money += pay;
  p.shifts++;
  p.xp += 10;
  if(accPct < 55) p.warnings = Math.min(3, p.warnings + 1);
  if(accPct >= 85) p.rep = clamp(p.rep + 3, 0, 100);
  const promoted = rankUp();
  S.history.push({ d:S.day, t:`وردية في ${c.name} — دقة ${accPct}% — ${money(pay)}` + (pendAppr?` — ${pendAppr} موافقة متروكة`:'') });
  const fired = p.warnings >= 3;
  if(fired){ p.hired = false; p.fired++; S.history.push({ d:S.day, t:'اتفصلت من ' + c.name + ' بعد ٣ إنذارات' }); p.company = null; }
  p.warnings = fired ? 0 : p.warnings;
  S.day++;
  genMarket();
  q.promoted = promoted;
  q.fired = fired;
  save();
  go('review');
}

function renderReview(){
  const q = S.cur;
  if(!q || !q.report){ go('home'); return; }
  const r = q.report, c = company(), p = S.player;
  const comment = r.accPct >= 85 ? 'شغل نضيف. المشرف مبسوط منك.'
    : r.accPct >= 65 ? 'مقبول، بس محتاج تركيز أكتر في مراجعة النظام.'
    : 'أداء ضعيف النهاردة. لازم تراجع الإجراءات قبل الوردية الجاية.';
  $('#review-body').innerHTML = `
    <div class="review-card">
      <div class="rv-top">
        <div><b>تقرير الوردية</b><div class="tiny muted">${c.name} • اليوم ${q.day}</div></div>
        <div class="rv-score"><b>${r.accPct}%</b><span>دقة القرار</span></div>
      </div>
      <div class="progress"><i style="width:${r.accPct}%"></i></div>
      <div class="rv-grid">
        <div class="c"><span>قرارات صح</span><b>${q.stats.correct}</b></div>
        <div class="c"><span>مقبولة جزئياً</span><b>${q.stats.partial}</b></div>
        <div class="c"><span>قرارات غلط</span><b style="color:#fca5a5">${q.stats.wrong}</b></div>
        <div class="c"><span>تنبيهات صح</span><b>${q.stats.camOk}</b></div>
        <div class="c"><span>تنبيهات ضاعت</span><b style="color:#fca5a5">${q.stats.camBad}</b></div>
        <div class="c"><span>موافقات</span><b>${(q.approvals||[]).filter(x=>x.state!=='pending').length} من ${(q.approvals||[]).length}</b></div>
        <div class="c"><span>رسائل مقروءة</span><b>${(q.msgs||[]).filter(m=>m.read).length} من ${(q.msgs||[]).length}</b></div>
        <div class="c"><span>دوريات</span><b>${r.patrol||0}</b></div>
      </div>
      <div class="rv-money">
        <div><span>أساس اليومية</span><b>${money(r.base)}</b></div>
        <div><span>مكافآت</span><b style="color:#6ee7b7">${money(r.bonus)}</b></div>
        <div><span>خصومات</span><b style="color:#fca5a5">${money(r.penalty)}</b></div>
        <div class="tot"><span>إجمالي النهاردة</span><b>${money(r.pay)}</b></div>
      </div>
      <div class="rv-comment">🧑‍💼 <b>المشرف:</b> ${comment}</div>
      <div class="rv-tags">
        ${q.promoted?`<div class="tag g">🏅 اترقيت لـ ${q.promoted}</div>`:''}
        ${q.fired?`<div class="tag r">⛔ اتفصلت — ارجع لسوق الوظائف</div>`:''}
        ${p.warnings?`<div class="tag r">إنذارات: ${p.warnings} من 3</div>`:''}
      </div>
      <button class="btn primary" id="rev-next">${q.fired?'سوق الوظائف':'اليوم التالي'}</button>
    </div>`;
  $('#rev-next').onclick = () => {
    S.cur = null; save();
    go(p.hired ? 'home' : 'jobs');
  };
}

/* ================= CAREER ================= */
function renderCareer(){
  const p = S.player;
  topbar($('#career-top'), 'السجل الوظيفي', RANKS[p.rank].n, () => go('home'));
  const comp = p.company ? COMPANIES.find(c=>c.id===p.company) : null;
  const nx = RANKS[p.rank+1] || null;
  const curXp = RANKS[p.rank].xp;
  const prog = nx ? Math.round(((p.xp - curXp) / (nx.xp - curXp)) * 100) : 100;
  const salNow = comp ? comp.salary * RANKS[p.rank].mul : 0;
  const salNext = comp && nx ? comp.salary * nx.mul : 0;
  $('#career-body').innerHTML = `
    <div class="career-grid">
      <div class="card" style="padding:.5rem .6rem;display:flex;flex-direction:column;gap:.2rem">
        <b class="tiny" style="color:#f5c563">بياناتك</b>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الاسم</span><b>${esc(p.name)}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الشركة</span><b>${comp?comp.name:'بدون شغل'}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الرتبة</span><b>${RANKS[p.rank].n}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الورديات</span><b>${p.shifts}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الفلوس</span><b>${money(p.money)}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الإنذارات</span><b>${p.warnings} من 3</b></div>
      </div>
      <div class="card" style="padding:.5rem .6rem;display:flex;flex-direction:column;gap:.2rem">
        <b class="tiny" style="color:#f5c563">الراتب والترقية</b>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">راتبك الشهري</span><b>${comp?money(salNow):'—'}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">يومية الوردية</span><b>${comp?money(Math.round(salNow/26)):'—'}</b></div>
        <div class="row" style="justify-content:space-between"><span class="tiny muted">الخبرة</span><b>${p.xp}${nx?' من '+nx.xp:''}</b></div>
        <div class="progress" style="height:.35rem"><i style="width:${Math.max(2,Math.min(100,prog))}%"></i></div>
        <div class="tiny muted" style="line-height:1.4">${nx ? `فاضل <b>${Math.max(0, nx.xp - p.xp)}</b> خبرة على رتبة <b>${nx.n}</b> — الراتب هيبقى <b>${comp?money(salNext):'—'}</b>` : 'وصلت أعلى رتبة في السلسلة.'}</div>
      </div>
    </div>
    <div class="ladder">
      ${RANKS.map((r,i)=>`<div class="rung ${i===p.rank?'cur':(i<p.rank?'past':'')}"><b>${r.n}</b><span>${r.xp?r.xp+' خبرة':'البداية'}</span></div>`).join('')}
    </div>
    <div class="tiny muted" style="margin:.3rem 0 .15rem">آخر الأحداث</div>
    <div class="list" style="flex:1;min-height:0;gap:.2rem;overflow:hidden">
      ${S.history.slice(-5).reverse().map(h=>`<div class="rule" style="font-size:.62rem"><span>•</span><span>يوم ${h.d}: ${esc(h.t)}</span></div>`).join('') || '<div class="tiny muted">مفيش تاريخ لسه</div>'}
    </div>
    ${comp?`<button class="btn ghost sm" id="resign" style="margin-top:.3rem">📤 استقالة</button>`:''}`;
  const rs = $('#resign');
  if(rs) rs.onclick = () => {
    if(!confirm('هتسيب الشغل وترجع تدور من جديد. متأكد؟')) return;
    S.history.push({ d:S.day, t:'استقالة من ' + comp.name });
    S.player.company = null; S.player.hired = false; S.player.rep = clamp(S.player.rep-2,0,100);
    save(); go('jobs');
  };
}

/* ================= SETTINGS ================= */
function renderSettings(){
  topbar($('#settings-top'), 'الإعدادات', 'الصوت واللغة والميكروفون', () => go('home'));
  const st = S.settings;
  if(st.mute === undefined) st.mute = false;
  if(!st.lang) st.lang = 'ar-EG';
  const LANGS = [
    { id:'ar-EG', name:'عربي — مصري' },
    { id:'ar-SA', name:'عربي — فصحى' },
    { id:'en-US', name:'English' }
  ];
  $('#settings-body').innerHTML = `
    <div class="set-grid">
      <div class="card set-col">
        <b class="set-h">🔊 الصوت</b>
        <button class="set-row" data-tog="mute"><span>كتم كل الأصوات</span><b>${st.mute?'مقفول':'مفتوح'}</b></button>
        <button class="set-row" data-tog="tts"><span>صوت الشخصيات</span><b>${st.tts?'مفتوح':'مقفول'}</b></button>
        <button class="set-row" data-tog="sound"><span>مؤثرات و تنبيهات</span><b>${st.sound?'مفتوح':'مقفول'}</b></button>
        <div class="row" style="gap:.35rem;align-items:center;margin-top:.25rem">
          <span class="tiny muted" style="white-space:nowrap">مستوى الصوت</span>
          <input id="vol" type="range" min="0" max="100" step="5" value="${Math.round((st.vol===undefined?0.75:st.vol)*100)}" style="flex:1;height:1.1rem">
          <b class="tiny" id="vol-v" style="min-width:2.2rem;text-align:left">${Math.round((st.vol===undefined?0.75:st.vol)*100)}%</b>
        </div>
        <div class="row" style="gap:.3rem;margin-top:.25rem">
          <button class="btn ghost sm" id="test-voice">🎙️ جرّب الكلام</button>
          <button class="btn ghost sm" id="test-sfx">🔔 جرّب المؤثرات</button>
          <button class="btn ghost sm" id="test-mic">🎤 الميكروفون</button>
        </div>
      </div>
      <div class="card set-col">
        <b class="set-h">🌐 لغة الصوت</b>
        <div class="tiny muted" style="margin-bottom:.3rem">بتتحكم في اللغة اللي الشخصيات بتتكلم بيها.</div>
        ${LANGS.map(l => `<button class="set-row ${st.lang===l.id?'on':''}" data-lang="${l.id}"><span>${l.name}</span><b>${st.lang===l.id?'مختارة':''}</b></button>`).join('')}
        <div class="tiny muted" style="margin-top:.35rem;line-height:1.6">نص اللعبة عربي مصري. لو الصوت مش مدعوم على جهازك، الأزرار بتعمل نفس الشغل.</div>
      </div>
    </div>
    <button class="btn ghost sm" id="reset" style="margin-top:.45rem;border-color:rgba(248,113,113,.45);color:#fca5a5">🗑️ مسح التقدم والبدء من جديد</button>`;   // UI1: زر المسح بقى هادي مش أبرز حاجة في الشاشة
  $$('[data-tog]').forEach(b => b.onclick = () => {
    st[b.dataset.tog] = !st[b.dataset.tog];
    if(b.dataset.tog === 'mute' && st.mute){ stopSpeak(); }
    setVolume();
    if(b.dataset.tog === 'mute' || b.dataset.tog === 'sound') setAmb(!st.mute && st.sound !== false && !!S.cur);
    save(); renderSettings();
  });
  $$('[data-lang]').forEach(b => b.onclick = () => {
    st.lang = b.dataset.lang; pickVoice(); save(); renderSettings();
    speak('أهلاً بيك. دي لغة الصوت الجديدة.', 'calm');
  });
  const volEl = $('#vol');
  if(volEl){
    volEl.oninput = () => {
      st.vol = (+volEl.value)/100;
      const lab = $('#vol-v'); if(lab) lab.textContent = volEl.value + '%';
      setVolume(); save();
    };
    volEl.onchange = () => { sndClick(); };
  }
  $('#test-sfx').onclick = () => { sndClick(); setTimeout(sndKey, 120); setTimeout(sndPatrol, 260); setTimeout(sndDoor, 420); };
  $('#test-voice').onclick = () => speak('أهلاً بيك في مكتب الأمن. ممكن أشوف بطاقة حضرتك؟', 'calm');
  $('#test-mic').onclick = () => startMic(t => toast('سمعت: ' + t, 'info', 3000));
  $('#reset').onclick = () => {
    if(!confirm('هتمسح كل التقدم. متأكد؟')) return;
    localStorage.removeItem(SAVE_KEY); S = freshState(); genMarket(); save(); renderBoot();
  };
}

/* ================= MIC ================= */
let REC = null, MIC_ON = false;
function startMic(cb){
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR){ toast('الميكروفون مش مدعوم في المتصفح ده', 'bad'); return; }
  try{
    REC = new SR();
    REC.lang = 'ar-EG';
    REC.interimResults = false;
    REC.maxAlternatives = 1;
    REC.onresult = e => { const t = e.results[0][0].transcript || ''; cb(t); };
    REC.onerror = () => { toast('مش سامعك، جرّب تاني', 'bad'); };
    REC.onend = () => { MIC_ON = false; };
    REC.start();
    MIC_ON = true;
    toast('اتكلم…', 'info', 1200);
  }catch(e){ toast('الميكروفون مش متاح', 'bad'); }
}
function parseSpeech(t){
  const s = (t||'').toLowerCase();
  const has = re => re.test(s);
  if(has(/ممنوع|مش هينفع|ارفض|لا يسمح|ماينفعش/)) return 'refuse';
  if(has(/اتفضل|ادخل|خده|خليك|يلا|دخول/)) return 'allow';
  if(has(/مؤقت/)) return 'temp';
  if(has(/اتصل|كلم|هاتف|تليفون/)) return 'call';
  if(has(/مشرف|بلغ|امن|أمن|تأمين/)) return 'escalate';
  if(has(/بطاق|هوية|كارنيه/)) return 'askId';
  if(has(/موعد|ميعاد|حجز/)) return 'askAppt';
  if(has(/تصريح/)) return 'askPermit';
  if(has(/جاي ليه|غرض|سبب|محتاج ايه/)) return 'askPurpose';
  return null;
}

/* ================= INIT ================= */
window.closeModal = closeModal;
/* LAND1: اللعبة عرضي — بنحاول نقفل الاتجاه على أول لمسة (بيشتغل على أندرويد كروم)، وشاشة «لفّ الموبايل» بتغطي الباقي */
let __orientTried = false;
function tryLandscapeLock(){
  if(__orientTried) return; __orientTried = true;
  try{
    const so = screen.orientation || screen.mozOrientation || screen.msOrientation;
    if(so && so.lock) so.lock('landscape').catch(()=>{});
  }catch(e){}
}
document.addEventListener('pointerdown', tryLandscapeLock, {once:true});
document.addEventListener('touchstart', tryLandscapeLock, {once:true, passive:true});

document.addEventListener('DOMContentLoaded', () => {
  S = load() || freshState();
  if(!S.market || !S.market.length) genMarket();
  renderBoot();
});
