/* ===== عالم 3D لمكتب الأمن — three.js + موديلات Kenney (CC0) ===== */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

const A = 'assets/';
const FILES = {
  desk:'desk.glb', chairDesk:'chairDesk.glb', screen:'computerScreen.glb',
  keyboard:'computerKeyboard.glb', mouse:'computerMouse.glb', doorway:'doorway.glb',
  plant:'plantSmall2.glb', plant2:'pottedPlant.glb', lamp:'lampRoundFloor.glb',
  ceilingLamp:'lampSquareCeiling.glb', sofa:'loungeSofa.glb', rug:'rugDoormat.glb',
  shelf:'bookcaseClosed.glb', sideTable:'sideTable.glb', tv:'televisionModern.glb',
  box:'cardboardBoxClosed.glb', chair:'chair.glb', bench:'bench.glb', rack:'coatRackStanding.glb',
  maleA:'character-male-a.glb', femaleA:'character-female-a.glb', maleD:'character-male-d.glb', worker:'character-worker.glb',
  bank:'assets2/bank.glb',
  char:'assets3/character-medium.glb', charIdle:'assets3/idle.glb', charWalk:'assets3/walk.glb'
};

const loader = new GLTFLoader();
const cache = new Map();
const report = { ok:[], failed:[], sizes:{} };

function loadGLB(key){
  if(cache.has(key)) return cache.get(key);
  const f = FILES[key];
  const url = f.indexOf('/') >= 0 ? f : A + f;
  const p = new Promise((res, rej) => {
    loader.load(url, g => { report.ok.push(key); res(g); }, undefined, err => { report.failed.push(key); rej(err); });
  });
  cache.set(key, p);
  return p;
}

/* بديل بسيط لو الموديل فشل */
function fallbackBox(w, h, d, color=0x2a3a4e){
  const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), new THREE.MeshStandardMaterial({ color, roughness:.8 }));
  m.position.y = h/2;
  const g = new THREE.Group(); g.add(m); return g;
}

const size = obj => { const b = new THREE.Box3().setFromObject(obj); const s = new THREE.Vector3(); b.getSize(s); return s; };

function norm(obj, target, axis='y'){
  const s = size(obj);
  const cur = s[axis];
  if(cur > 0.0001 && target) obj.scale.multiplyScalar(target / cur);
  return obj;
}
function ground(obj, y=0){
  const b = new THREE.Box3().setFromObject(obj);
  obj.position.y += (y - b.min.y);
  return obj;
}
function shadows(obj, cast=true, receive=true){
  obj.traverse(o => { if(o.isMesh){ o.castShadow = cast; o.receiveShadow = receive; o.frustumCulled = false; if(o.material) o.material.side = THREE.FrontSide; } });
  return obj;
}

const World = {
  ok:false, ready:false, report,
  scene:null, camera:null, renderer:null, clock:null,
  guard:null, guardMixer:null, visitor:null, visitorMixer:null,
  visitorGroup:null, card:null, accent:0xf5b942,
  camBase:new THREE.Vector3(0.55,2.35,4.15),
  lookBase:new THREE.Vector3(-0.1,1.15,-2.4),
  drag:{ x:0, y:0, tx:0, ty:0 },
  input:{ x:0, y:0 }, thirdPerson:true, orbit:0, camYaw:0, npcs:[],
  intro:null,
  actions:{},

  async init(canvas, company){
    try{
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:false, powerPreference:'high-performance' });
    }catch(e){ console.warn('WebGL مش متاح', e); this.ok=false; return false; }
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;
    r.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0c1420);
    this.scene.fog = new THREE.Fog(0x0c1420, 12, 26);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 60);
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(this.lookBase);

    this.clock = new THREE.Clock();
    this.buildRoom();
    this.addLights();
    this.buildProps();
    await this.buildCharacters();
    this.setCompany(company);
    this.bindDrag(canvas);
    this.resize(canvas);
    this.ok = true; this.ready = true;
    this.loop();
    return true;
  },

  resize(canvas){
    const parent = canvas.parentElement;
    const w = parent.clientWidth || 1, h = parent.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // في الوضع الطولي نوسّع الزاوية شوية
    this.camera.fov = (h > w) ? 72 : 62;
    this.camera.updateProjectionMatrix();
  },

  buildRoom(){
    const S = this.scene;
    const floorMat = new THREE.MeshStandardMaterial({ color:0x2b3a4d, roughness:.5, metalness:.2 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 9), floorMat);
    floor.rotation.x = -Math.PI/2; floor.receiveShadow = true;
    S.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color:0x36444f, roughness:.9 });
    const wallH = 3.0, wallT = .18;
    const mkWall = (w,h,x,y,z,ry=0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,wallT), wallMat);
      m.position.set(x,y,z); m.rotation.y = ry; m.receiveShadow = true; m.castShadow = false; S.add(m); return m;
    };
    mkWall(10, wallH, 0, wallH/2, -4.4);            // خلفي
    mkWall(9, wallH, -5, wallH/2, 0, Math.PI/2);    // شمال
    mkWall(5.0, wallH, 5, wallH/2, -1.9, Math.PI/2);   // يمين (جزء خلفي)
    mkWall(1.6, wallH, 5, wallH/2, 3.6, Math.PI/2);    // يمين (جزء أمامي) — الباب بينهم

    // سقف
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(10,9), new THREE.MeshStandardMaterial({ color:0x1d2836, roughness:1 }));
    ceil.rotation.x = Math.PI/2; ceil.position.y = wallH; S.add(ceil);

    // أرضية رخام خطوط
    const stripMat = new THREE.MeshStandardMaterial({ color:0x223044, roughness:.4, metalness:.3 });
    for(let i=-4;i<=4;i++){
      const s = new THREE.Mesh(new THREE.PlaneGeometry(.04, 9), stripMat);
      s.rotation.x = -Math.PI/2; s.position.set(i*1.0, .002, 0); S.add(s);
    }

    // شريط إضاءة على الحيطة الخلفية
    const led = new THREE.Mesh(new THREE.BoxGeometry(8, .06, .06), new THREE.MeshStandardMaterial({ color:0xf5b942, emissive:0xf5b942, emissiveIntensity:2 }));
    led.position.set(0, 2.55, -4.3); S.add(led);

    // باب زجاجي على الحيطة اليمين (المدخل)
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.3),
      new THREE.MeshPhysicalMaterial({ color:0x9fd0ff, transparent:true, opacity:.16, roughness:.05, metalness:0, transmission:.6 }));
    glass.position.set(4.88, 1.2, 1.7); glass.rotation.y = -Math.PI/2; S.add(glass);
    const frameMat = new THREE.MeshStandardMaterial({ color:0x33465c, roughness:.4, metalness:.6 });
    [0.6, 2.8].forEach(z => {
      const f = new THREE.Mesh(new THREE.BoxGeometry(.12, 2.45, .09), frameMat);
      f.position.set(4.86, 1.22, z); S.add(f);
    });
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(.12,.1,2.3), frameMat);
    topBar.position.set(4.86,2.44,1.7); S.add(topBar);
    const split = new THREE.Mesh(new THREE.BoxGeometry(.1,2.4,.05), frameMat);
    split.position.set(4.86,1.22,1.7); S.add(split);
    // لافتة المدخل
    const signMat = new THREE.MeshStandardMaterial({ color:0x18c07a, emissive:0x18c07a, emissiveIntensity:1.2 });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(.06,.28,.9), signMat);
    sign.position.set(4.8, 2.62, 1.7); S.add(sign);

    // ===== شباك على الحيطة الشمال (بيبان فيه الوقت) =====
    const winFrameMat = new THREE.MeshStandardMaterial({ color:0x1b232e, roughness:.42, metalness:.6 });
    this.winCanvas = document.createElement('canvas');
    this.winCanvas.width = 512; this.winCanvas.height = 176;
    this.winTex = new THREE.CanvasTexture(this.winCanvas);
    this.winTex.colorSpace = THREE.SRGBColorSpace;
    const winGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.0),
      new THREE.MeshBasicMaterial({ map:this.winTex }));
    winGlow.name='windowPane'; winGlow.position.set(-4.9, 1.92, -0.9); winGlow.rotation.y = Math.PI/2; S.add(winGlow);
    this.skyPanel = winGlow;
    [[-0.9-1.5],[ -0.9+1.5]].forEach(([z]) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.16, .1), winFrameMat);
      bar.position.set(-4.85, 1.92, z); S.add(bar);
    });
    [1.92-0.58, 1.92+0.58].forEach(y => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(.1, .1, 3.1), winFrameMat);
      bar.position.set(-4.85, y, -0.9); S.add(bar);
    });
    const sill = new THREE.Mesh(new THREE.BoxGeometry(.26, .07, 3.2),
      new THREE.MeshStandardMaterial({ color:0x2b3542, roughness:.55, metalness:.35 }));
    sill.position.set(-4.79, 1.30, -0.9); S.add(sill);
    const mullB = new THREE.Mesh(new THREE.BoxGeometry(.1, 1.16, .07), winFrameMat);
    mullB.position.set(-4.85, 1.92, -0.9); S.add(mullB);
    const mullH = new THREE.Mesh(new THREE.BoxGeometry(.1, .07, 2.9), winFrameMat);
    mullH.position.set(-4.85, 1.92, -0.9); S.add(mullH);
    this.drawWindow(8*60);

    // ===== خزانة المفاتيح (على الحيطة الشمال) =====
    const cabMat = new THREE.MeshStandardMaterial({ color:0x3d4a5c, roughness:.45, metalness:.65 });
    const cab = new THREE.Mesh(new THREE.BoxGeometry(.13, .82, .62), cabMat);
    cab.name='keycab'; cab.position.set(-4.8, 1.42, .95); S.add(cab);
    const cabDoor = new THREE.Mesh(new THREE.BoxGeometry(.02, .72, .52),
      new THREE.MeshStandardMaterial({ color:0x4b5b70, roughness:.35, metalness:.7 }));
    cabDoor.position.set(-4.73, 1.42, .95); S.add(cabDoor);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(.03,.09,.03),
      new THREE.MeshStandardMaterial({ color:0xd9c37a, metalness:.9, roughness:.25 }));
    handle.position.set(-4.71, 1.42, 1.16); S.add(handle);
    const hookMat = new THREE.MeshStandardMaterial({ color:0xd9c37a, metalness:.85, roughness:.3 });
    for(let i=0;i<5;i++){
      const hk = new THREE.Mesh(new THREE.BoxGeometry(.03,.05,.015), hookMat);
      hk.position.set(-4.72, 1.68 - i*0.11, 1.02); S.add(hk);
      const ky = new THREE.Mesh(new THREE.BoxGeometry(.015,.09,.045), hookMat);
      ky.position.set(-4.72, 1.62 - i*0.11, 1.02); S.add(ky);
    }
    const keyLblC = document.createElement('canvas'); keyLblC.width = 256; keyLblC.height = 64;
    const kctx = keyLblC.getContext('2d');
    kctx.fillStyle = '#f5b942'; kctx.font = 'bold 40px sans-serif'; kctx.textAlign = 'center';
    kctx.fillText('المفاتيح', 128, 46);
    const keyLbl = new THREE.Mesh(new THREE.PlaneGeometry(.5,.125),
      new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(keyLblC), transparent:true }));
    keyLbl.name='keylbl'; keyLbl.position.set(-4.72, 1.88, .95); keyLbl.rotation.y = Math.PI/2; S.add(keyLbl);


    // ===== نقطة الدورية في الكوريدور =====
    const cpMat = new THREE.MeshStandardMaterial({ color:0x2a3a4a, roughness:.45, metalness:.6 });
    const cp = new THREE.Mesh(new THREE.BoxGeometry(.42, .52, .1), cpMat);
    cp.name = 'checkpoint'; cp.position.set(6.2, 1.28, .77); S.add(cp);
    const cpFace = new THREE.Mesh(new THREE.BoxGeometry(.34, .3, .02),
      new THREE.MeshStandardMaterial({ color:0x0e1a24, roughness:.6 }));
    cpFace.position.set(6.2, 1.34, .83); S.add(cpFace);
    const cpBtn = new THREE.Mesh(new THREE.CylinderGeometry(.07,.07,.04,20),
      new THREE.MeshStandardMaterial({ color:0x18c07a, emissive:0x18c07a, emissiveIntensity:1.4, roughness:.35 }));
    cpBtn.rotation.x = Math.PI/2; cpBtn.position.set(6.2, 1.2, .86); S.add(cpBtn);
    const cpRing = new THREE.Mesh(new THREE.TorusGeometry(.1,.012,8,24),
      new THREE.MeshStandardMaterial({ color:0x18c07a, emissive:0x18c07a, emissiveIntensity:.8 }));
    cpRing.position.set(6.2, 1.2, .85); S.add(cpRing);
    const cpC = document.createElement('canvas'); cpC.width = 384; cpC.height = 96;
    const cg = cpC.getContext('2d');
    cg.fillStyle = '#0d1a24'; cg.fillRect(0,0,384,96);
    cg.fillStyle = '#8ef0c4'; cg.font = 'bold 52px sans-serif'; cg.textAlign = 'center';
    cg.fillText('نقطة الدورية', 192, 66);
    const cpLbl = new THREE.Mesh(new THREE.PlaneGeometry(.6,.15),
      new THREE.MeshBasicMaterial({ map:new THREE.CanvasTexture(cpC) }));
    cpLbl.name = 'cplabel'; cpLbl.position.set(6.2, 1.62, .84); S.add(cpLbl);

    // ===== كوريدور المدخل (يمين) =====
    const corrMat = new THREE.MeshStandardMaterial({ color:0x2f3d4a, roughness:.85 });
    const corrFloor = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.2), floorMat.clone());
    corrFloor.rotation.x = -Math.PI/2; corrFloor.position.set(6.8, .001, 1.7); corrFloor.receiveShadow = true; S.add(corrFloor);
    const corrCeil = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.2), new THREE.MeshStandardMaterial({ color:0x1d2836, roughness:1 }));
    corrCeil.rotation.x = Math.PI/2; corrCeil.position.set(6.8, wallH, 1.7); S.add(corrCeil);
    [0.6, 2.8].forEach(z => {
      const w = new THREE.Mesh(new THREE.BoxGeometry(3.6, wallH, .18), corrMat);
      w.position.set(6.8, wallH/2, z); w.receiveShadow = true; S.add(w);
    });
    // حيطة نهاية الكوريدور + فتحة البوابة
    [[6.8,1.0],[8.5,1.0]].forEach(()=>{});
    const endA = new THREE.Mesh(new THREE.BoxGeometry(.18, wallH, 1.0), corrMat);
    endA.position.set(8.6, wallH/2, 1.1); S.add(endA);
    const endB = new THREE.Mesh(new THREE.BoxGeometry(.18, wallH, 1.0), corrMat);
    endB.position.set(8.6, wallH/2, 2.3); S.add(endB);
    const endTop = new THREE.Mesh(new THREE.BoxGeometry(.18, 1.1, 2.2), corrMat);
    endTop.position.set(8.6, 2.45, 1.7); S.add(endTop);
    // بوابة دوّارة عند المدخل
    const gateMat = new THREE.MeshStandardMaterial({ color:0x8b98a6, roughness:.35, metalness:.8 });
    [[8.45,1.15],[8.45,2.25]].forEach(([x,z]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(.06,.06,1.05,10), gateMat);
      post.position.set(x, .52, z); S.add(post);
    });
    this.gateArms = [];
    for(let i=0;i<3;i++){
      const arm = new THREE.Mesh(new THREE.BoxGeometry(.05,.05,.5), gateMat);
      arm.position.set(8.45, 1.0, 1.7); arm.rotation.y = i*Math.PI/1.5; S.add(arm);
      this.gateArms.push(arm);
    }
    const gateLamp = new THREE.Mesh(new THREE.SphereGeometry(.06,10,10),
      new THREE.MeshStandardMaterial({ color:0x18c07a, emissive:0x18c07a, emissiveIntensity:2 }));
    gateLamp.position.set(8.4, 1.15, 1.7); S.add(gateLamp);
    this.gateLamp = gateLamp;
    const corrLight = new THREE.PointLight(0xfff0d8, 22, 10, 2);   // CORRLIGHT1: المدخل كان معتّم
    corrLight.position.set(6.6, 2.7, 1.7); S.add(corrLight);
    const corrLight2 = new THREE.PointLight(0xfff0d8, 14, 7, 2);
    corrLight2.position.set(5.35, 2.6, 1.7); S.add(corrLight2);
    const corrPanel = new THREE.Mesh(new THREE.BoxGeometry(1.2,.05,.3),
      new THREE.MeshStandardMaterial({ color:0xfff6e0, emissive:0xfff2cf, emissiveIntensity:2 }));
    corrPanel.position.set(6.6, 2.96, 1.7); S.add(corrPanel);

    // ===== باب غرفة المراقبة (الحيطة الخلفية) =====
    const camDoor = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.1, .1),
      new THREE.MeshStandardMaterial({ color:0x27333f, roughness:.6, metalness:.3 }));
    camDoor.position.set(-3.3, 1.05, -4.3); S.add(camDoor);
    this.camDoor = camDoor;
    const camFrame = new THREE.Mesh(new THREE.BoxGeometry(1.16, 2.24, .06),
      new THREE.MeshStandardMaterial({ color:0x3c4c5c, roughness:.5, metalness:.5 }));
    camFrame.position.set(-3.3, 1.08, -4.34); S.add(camFrame);
    const camSign = document.createElement('canvas');
    camSign.width = 256; camSign.height = 64;
    const sg = camSign.getContext('2d');
    sg.fillStyle = '#0f1720'; sg.fillRect(0,0,256,64);
    sg.fillStyle = '#7dd3fc'; sg.font = 'bold 30px Tahoma'; sg.textAlign = 'center'; sg.direction = 'rtl';
    sg.fillText('غرفة المراقبة', 128, 42);
    const camSignTex = new THREE.CanvasTexture(camSign);
    camSignTex.colorSpace = THREE.SRGBColorSpace;
    const camSignMesh = new THREE.Mesh(new THREE.PlaneGeometry(.9,.24),
      new THREE.MeshBasicMaterial({ map:camSignTex }));
    camSignMesh.position.set(-3.3, 2.3, -4.24); S.add(camSignMesh);
    this.camDoorLight = new THREE.PointLight(0x38bdf8, 6, 3, 2);
    this.camDoorLight.position.set(-3.3, 2.0, -3.8); S.add(this.camDoorLight);

    // شعار الشركة على الحيطة
    this.emblemCanvas = document.createElement('canvas');
    this.emblemCanvas.width = 512; this.emblemCanvas.height = 256;
    this.emblemTex = new THREE.CanvasTexture(this.emblemCanvas);
    const em = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshBasicMaterial({ map:this.emblemTex, transparent:true }));
    em.name='emblem'; em.position.set(4.87, 2.2, -2.7); em.rotation.y = -Math.PI/2; S.add(em);
  },

  /* ===== رسم الشباك (سما + عمارات + لمعة) ===== */
  drawWindow(mins){
    const c = this.winCanvas, tex = this.winTex;
    if(!c || !tex) return;
    const g = c.getContext('2d'), W = c.width, H = c.height;
    const h = (((mins/60)%24)+24)%24;
    const sm = (a,b,x) => { const t = Math.max(0, Math.min(1,(x-a)/(b-a))); return t*t*(3-2*t); };
    const dayF = sm(6.2, 8.6, h) * (1 - sm(17.2, 19.8, h));
    const warmF = Math.min(1, Math.max(0, 1 - Math.abs(h-6.8)/1.7) + Math.max(0, 1 - Math.abs(h-18.2)/1.7));
    const mix = (a,b,t) => [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t, a[2]+(b[2]-a[2])*t];
    const rgb = a => 'rgb(' + a.map(v=>Math.round(Math.max(0,Math.min(255,v)))).join(',') + ')';
    const top = mix([10,20,44],[104,170,228],dayF);
    const mid = mix([16,28,54],[172,214,246],dayF);
    const hor = mix([22,36,66],[226,241,252],dayF);
    const warm = mix(hor,[242,152,92],warmF*0.8);
    const grd = g.createLinearGradient(0,0,0,H);
    grd.addColorStop(0, rgb(top)); grd.addColorStop(0.58, rgb(mid)); grd.addColorStop(1, rgb(warm));
    g.fillStyle = grd; g.fillRect(0,0,W,H);
    const rnd = i => { const x = Math.sin(i*127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    const lit = 1 - dayF;
    for(let i=0;i<11;i++){
      const bw = W*0.05 + rnd(i)*W*0.07;
      const bx = (i/11)*W + rnd(i+20)*W*0.02;
      const bh = H*(0.13 + rnd(i+7)*0.30);
      g.fillStyle = rgb([14+dayF*74, 20+dayF*78, 32+dayF*80]);
      g.fillRect(bx, H-bh, bw, bh);
      if(lit > 0.12){
        for(let r=0; r<Math.floor(bh/9); r++){
          for(let cc=0; cc<Math.floor(bw/7); cc++){
            if(rnd(i*40 + r*7 + cc) > 0.74){
              g.fillStyle = 'rgba(255,208,130,' + (0.14 + lit*0.42).toFixed(2) + ')';
              g.fillRect(bx+3+cc*7, H-bh+4+r*9, 2.2, 3.0);
            }
          }
        }
      }
    }
    if(dayF > 0.25){
      g.fillStyle = 'rgba(255,250,225,' + (0.45*dayF).toFixed(2) + ')';
      g.beginPath(); g.arc(W*0.74, H*0.24, 11, 0, 7); g.fill();
    } else {
      g.fillStyle = 'rgba(228,240,255,0.9)';
      g.beginPath(); g.arc(W*0.7, H*0.22, 8, 0, 7); g.fill();
    }
    const sh = g.createLinearGradient(0,0,W*0.9,H*1.5);
    sh.addColorStop(0,'rgba(255,255,255,0)');
    sh.addColorStop(0.38,'rgba(255,255,255,0.20)');
    sh.addColorStop(0.46,'rgba(255,255,255,0.04)');
    sh.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle = sh; g.fillRect(0,0,W,H);
    const vg = g.createRadialGradient(W/2,H/2,H*0.15,W/2,H/2,W*0.6);
    vg.addColorStop(0,'rgba(0,0,0,0)'); vg.addColorStop(1,'rgba(0,0,0,0.22)');
    g.fillStyle = vg; g.fillRect(0,0,W,H);
    tex.needsUpdate = true;
  },

  /* ===== وقت النهار والليل ===== */
  setTimeOfDay(mins){
    if(!this.hemi) return;
    const h = (((mins||480) / 60) % 24 + 24) % 24;
    // [ساعة, لون الجو, شدة الشمس, شدة السما, شدة الشرائح, لون الشمس]
    const keys = [
      { h:0,  bg:0x05080e, sun:0.15, hemi:0.9,  panel:2.6, sc:0x9db4ff, sky:0x0b1424 },
      { h:5,  bg:0x080e18, sun:0.25, hemi:1.1,  panel:2.4, sc:0xb9c6ff, sky:0x2a3350 },
      { h:7,  bg:0x2a1e1a, sun:1.30, hemi:1.8,  panel:1.2, sc:0xffcf9a, sky:0xf0a86a },
      { h:9,  bg:0x1b2c40, sun:2.10, hemi:2.4,  panel:0.5, sc:0xfff2d0, sky:0x9ccaf0 },
      { h:13, bg:0x1d3350, sun:2.40, hemi:2.6,  panel:0.4, sc:0xffffff, sky:0xbfe0ff },
      { h:17, bg:0x2a2438, sun:1.40, hemi:2.0,  panel:1.1, sc:0xffb877, sky:0xe98f5a },
      { h:19, bg:0x141b2c, sun:0.55, hemi:1.5,  panel:2.0, sc:0xc9d4ff, sky:0x3a3a6a },
      { h:21, bg:0x080e18, sun:0.20, hemi:1.1,  panel:2.5, sc:0x9db4ff, sky:0x0e1830 },
      { h:24, bg:0x05080e, sun:0.15, hemi:0.9,  panel:2.6, sc:0x9db4ff, sky:0x0b1424 }
    ];
    let a = keys[0], b = keys[keys.length-1];
    for(let i=0;i<keys.length-1;i++){
      if(h >= keys[i].h && h <= keys[i+1].h){ a = keys[i]; b = keys[i+1]; break; }
    }
    const k = (b.h === a.h) ? 0 : (h - a.h) / (b.h - a.h);
    const mix = (x,y) => x + (y-x)*k;
    const ca = new THREE.Color(a.bg), cb = new THREE.Color(b.bg);
    ca.lerp(cb, k);
    this.scene.background = ca;
    if(this.scene.fog) this.scene.fog.color = ca.clone();
    this.sun.intensity = mix(a.sun, b.sun);
    this.sun.color.lerpColors(new THREE.Color(a.sc), new THREE.Color(b.sc), k);
    this.hemi.intensity = mix(a.hemi, b.hemi);
    this.panelMat.emissiveIntensity = mix(a.panel, b.panel);
    this.drawWindow(h*60);
    const night = (h < 6.5 || h > 18.5);
    if(this.p1) this.p1.intensity = night ? 18 : 12;
    if(this.p2) this.p2.intensity = night ? 16 : 10;
    if(this.wallLight) this.wallLight.intensity = night ? 26 : 18;
    this._tod = h;
  },

  addLights(){
    const S = this.scene;
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x33404f, 2.3);
    S.add(this.hemi);
    const d = new THREE.DirectionalLight(0xfff2d0, 2.0);
    this.sun = d;
    d.position.set(2.5, 6, 3);
    d.castShadow = true;
    d.shadow.mapSize.set(1024,1024);
    d.shadow.camera.near = .5; d.shadow.camera.far = 20;
    d.shadow.camera.left = -6; d.shadow.camera.right = 6;
    d.shadow.camera.top = 6; d.shadow.camera.bottom = -6;
    d.shadow.bias = -0.0008;
    S.add(d);

    // شرائح إضاءة في السقف
    const panelMat = new THREE.MeshStandardMaterial({ color:0xfff6e0, emissive:0xfff2cf, emissiveIntensity:2.2 });
    this.panelMat = panelMat;
    [[-2.2,0.6],[2.2,0.6],[0,-2.6]].forEach(([x,z]) => {
      const pnl = new THREE.Mesh(new THREE.BoxGeometry(1.5,.06,.4), panelMat);
      pnl.position.set(x, 2.96, z); S.add(pnl);
    });

    const p1 = new THREE.PointLight(0xffe2b0, 16, 11, 2); p1.position.set(-1.8, 2.7, 1.4); S.add(p1);
    const p2 = new THREE.PointLight(0xcfe6ff, 14, 11, 2); p2.position.set(2.0, 2.7, -1.2); S.add(p2);
    this.p1 = p1; this.p2 = p2;
    this.accentLight = new THREE.PointLight(0xf5b942, 10, 7, 2);
    this.accentLight.position.set(0, 1.6, -3.6); S.add(this.accentLight);
    // إضاءة على حيطة الشاشات
    const wallLight = new THREE.PointLight(0x9ecbff, 22, 8, 2);
    wallLight.position.set(0, 2.35, -3.1); S.add(wallLight);
    this.wallLight = wallLight;
    const fill = new THREE.DirectionalLight(0xdfeaff, 0.5);
    fill.position.set(-3, 3, 3); S.add(fill);
  },

  async addProp(key, opts){
    let obj;
    try{
      const g = await loadGLB(key);
      obj = g.scene.clone(true);
    }catch(e){
      obj = fallbackBox(opts.fw||.6, opts.fh||.6, opts.fd||.6, 0x2a3a4e);
    }
    if(opts.height) norm(obj, opts.height);
    if(opts.width) norm(obj, opts.width, 'x');
    shadows(obj, true, true);
    obj.position.set(opts.x||0, 0, opts.z||0);
    obj.rotation.y = opts.ry||0;
    ground(obj, 0);
    if(opts.y) obj.position.y += opts.y;
    this.scene.add(obj);
    return obj;
  },

  async buildProps(){
    const P = [];
    // مكتب الحارس في نص الغرفة، الحارس واقف وراه ووشه للكاميرا والزائر
    P.push(this.addProp('desk',     { x:0, z:-2.65, height:.74, ry:0 }));
    P.push(this.addProp('chairDesk',{ x:0, z:-1.95, height:.95, ry:0 }));
    P.push(this.addProp('screen',   { x:0.05, z:-2.95, height:.34, y:.74, ry:Math.PI }).then(o => { this.monitor = o; }));
    P.push(this.addProp('keyboard', { x:0.05, z:-2.4, height:.03, y:.74, ry:0 }));
    P.push(this.addProp('mouse',    { x:0.45, z:-2.4, height:.03, y:.74, ry:0 }));
    P.push(this.addProp('chair',    { x:1.5, z:-3.3, height:.9, ry:-2.9 }));
    P.push(this.addProp('sofa',     { x:-4.3, z:-1.2, width:1.9, ry:Math.PI/2 }));
    P.push(this.addProp('lamp',     { x:-3.55, z:-2.55, height:1.6, ry:0 }));
    P.push(this.addProp('shelf',    { x:-4.35, z:2.7, height:1.8, ry:Math.PI/2 }));
    P.push(this.addProp('plant',    { x:-4.25, z:0.12, height:1.0, ry:.4 }));
    P.push(this.addProp('plant2',   { x:3.6, z:-4.0, height:1.0, ry:-.6 }));
    P.push(this.addProp('rack',     { x:3.7, z:-2.4, height:1.7, ry:-Math.PI/2 }));
    P.push(this.addProp('box',      { x:-3.85, z:-3.95, height:.42, ry:.3 }));
    await Promise.all(P);
    await this.addKit(['MonitorWall','Safe','AlarmButton','CoffeeMug']);

    // حائط شاشات الكاميرات — بنك شاشات مضيء قدام هيكل الكيت
    this.buildMonitorBank();

    const glow = new THREE.Mesh(new THREE.PlaneGeometry(.5,.3),
      new THREE.MeshBasicMaterial({ color:0x2f8fbf, transparent:true, opacity:.5 }));
    glow.position.set(0.05, 0.93, -2.92); glow.rotation.y = Math.PI;
    this.scene.add(glow);
    this.screenGlow = glow;

    const cardMat = new THREE.MeshStandardMaterial({ color:0xdfe8f3, roughness:.5, emissive:0x223344, emissiveIntensity:.4 });
    this.card = new THREE.Mesh(new THREE.BoxGeometry(.16,.10,.005), cardMat);
    this.card.visible = false;
    this.scene.add(this.card);
  },

  buildMonitorBank(){
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    const g = c.getContext('2d');
    this.monBankCanvas = c;
    const draw = () => {
      g.fillStyle = '#0b1420'; g.fillRect(0,0,c.width,c.height);
      const cells = [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]];
      cells.forEach(([cx,cy],i) => {
        const w = 320, h = 232, x = 16 + cx*336, y = 14 + cy*248;
        g.fillStyle = '#101d2c'; g.fillRect(x,y,w,h);
        const t = (performance.now()*0.0004) + i;
        g.fillStyle = '#16324a'; g.fillRect(x+4,y+4,w-8,h-34);
        g.fillStyle = '#1d4362'; g.fillRect(x+4,y+h-64,w-8,30);
        g.fillStyle = '#2f6f96';
        const px = x + 40 + (Math.sin(t)*0.5+0.5)*(w-100);
        const py = y + 90 + Math.cos(t*1.3)*14;
        g.fillRect(px, py, 26, 44);
        g.strokeStyle = 'rgba(120,200,255,.18)'; g.lineWidth = 1;
        for(let k=0;k<h;k+=4){ g.beginPath(); g.moveTo(x+4,y+k); g.lineTo(x+w-4,y+k); g.stroke(); }
        g.fillStyle = '#8fb6d6'; g.font = '16px monospace';
        g.fillText('CAM ' + (i+1), x+10, y+h-8);
        g.fillStyle = '#e05a5a'; g.beginPath(); g.arc(x+w-18, y+h-14, 5, 0, 6.28); g.fill();
      });
      this.monBankTex.needsUpdate = true;
    };
    this.monBankTex = new THREE.CanvasTexture(c);
    this.monBankTex.colorSpace = THREE.SRGBColorSpace;
    draw();
    this._monDraw = draw;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.25),
      new THREE.MeshBasicMaterial({ map:this.monBankTex }));
    scr.position.set(0, 1.9, -3.93);
    this.scene.add(scr);
    this.monBank = scr;
    const fr = new THREE.Mesh(new THREE.BoxGeometry(2.62, 1.37, .06),
      new THREE.MeshStandardMaterial({ color:0x16202c, roughness:.6, metalness:.4 }));
    fr.position.set(0, 1.9, -3.97); this.scene.add(fr);
  },

  async addKit(names){
    let base;
    try{
      const g = await loadGLB('bank');
      base = g.scene;
    }catch(e){ report.failed.push('bank-kit'); return; }
    const place = {
      MonitorWall:{ x:0, y:1.15, z:-4.24, h:1.62 },
      Safe:{ x:-4.05, y:0, z:-3.5, h:1.15 },
      AlarmButton:{ x:2.45, y:1.3, z:-4.28, w:0.26 },
      CoffeeMug:{ x:0.42, y:0.75, z:-2.72, w:0.09 },
      Chair_Base:{ x:-0.2, y:0, z:0.1, h:0.9 }
    };
    for(const n of names){
      const node = base.getObjectByName(n);
      if(!node){ report.failed.push('kit:'+n); continue; }
      const c = node.clone(true);
      const o = place[n] || { x:0, y:1, z:-4.2 };
      if(o.w) norm(c, o.w, 'x'); else if(o.h) norm(c, o.h);
      shadows(c, true, true);
      c.position.set(o.x||0, 0, o.z||0);
      c.rotation.y = o.ry||0;
      ground(c, o.y||0);
      this.scene.add(c);
      report.ok.push('kit:'+n);
    }
  },

  /* ===== خلفية المنيو: مشهد حي لمكتب الأمن ===== */
  async preview(canvas){
    if(this._pv && this._pv.canvas === canvas) return;
    this._pv = { canvas };
    let r;
    try{
      r = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:true });
    }catch(e){ return; }
    r.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.22;
    const sc = new THREE.Scene();
    sc.fog = new THREE.Fog(0x0a1220, 8, 20);
    const cam = new THREE.PerspectiveCamera(48, 1, .1, 60);
    sc.add(new THREE.HemisphereLight(0xcfe2ff, 0x3a4757, 4.1));
    const dl = new THREE.DirectionalLight(0xfff2d0, 1.8); dl.position.set(2,5,3); sc.add(dl);
    const pl = new THREE.PointLight(0x9ecbff, 30, 12, 2); pl.position.set(0,2.4,-3.2); sc.add(pl);
    const pl2 = new THREE.PointLight(0xffe2b0, 26, 12, 2); pl2.position.set(-1.4,2.6,0.8); sc.add(pl2);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16,14), new THREE.MeshStandardMaterial({ color:0x2b3a4d, roughness:.5, metalness:.2 }));
    floor.rotation.x = -Math.PI/2; sc.add(floor);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(16,3.4,.18), new THREE.MeshStandardMaterial({ color:0x36444f, roughness:.9 }));
    wall.position.set(0,1.5,-4.4); sc.add(wall);
    const led = new THREE.Mesh(new THREE.BoxGeometry(8,.06,.06), new THREE.MeshStandardMaterial({ color:0xf5b942, emissive:0xf5b942, emissiveIntensity:2 }));
    led.position.set(0,2.55,-4.3); sc.add(led);

    // حائط الشاشات
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = '#0b1420'; g.fillRect(0,0,1024,512);
    [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1]].forEach(([cx,cy],i) => {
      const w=320,h=232,x=16+cx*336,y=14+cy*248;
      g.fillStyle='#101d2c'; g.fillRect(x,y,w,h);
      g.fillStyle='#16324a'; g.fillRect(x+4,y+4,w-8,h-34);
      g.fillStyle='#2f6f96'; g.fillRect(x+70+((i*57)%160), y+90, 26, 44);
      g.fillStyle='#8fb6d6'; g.font='16px monospace'; g.fillText('CAM '+(i+1), x+10, y+h-8);
      g.fillStyle='#e05a5a'; g.beginPath(); g.arc(x+w-18,y+h-14,5,0,6.28); g.fill();
    });
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.6,1.3), new THREE.MeshBasicMaterial({ map:tx }));
    scr.position.set(0,1.9,-4.2); sc.add(scr);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(2.72,1.42,.06), new THREE.MeshStandardMaterial({ color:0x16202c, roughness:.6 }));
    fr.position.set(0,1.9,-4.24); sc.add(fr);

    // مكتب + حارس
    try{
      const d = (await loadGLB('desk')).scene.clone(true);
      norm(d, .74); shadows(d, true, true); d.position.set(0,0,-2.6); ground(d,0); sc.add(d);
      const ch = (await loadGLB('chairDesk')).scene.clone(true);
      norm(ch, .95); ch.position.set(0,0,-1.9); ground(ch,0); sc.add(ch);
      const base = (await loadGLB('char')).scene;
      const root = skClone(base); norm(root, .92); shadows(root,true,true);
      const idle = (await loadGLB('charIdle')).animations;
      const skin = new THREE.TextureLoader();
      const skinTex = await skin.loadAsync('assets3/skins/adventurer.png');
      skinTex.colorSpace = THREE.SRGBColorSpace; skinTex.flipY = false;
      root.traverse(o => { if(o.isMesh && o.material){ o.material = o.material.clone(); o.material.map = skinTex; o.material.color = new THREE.Color(0xffffff); o.material.needsUpdate = true; } });
      root.position.set(-0.05, 0, -3.05); root.rotation.y = 0.05; ground(root,0); sc.add(root);
      const mx = new THREE.AnimationMixer(root);
      const cl = idle.find(a => /idle/i.test(a.name)) || idle[0];
      if(cl) mx.clipAction(cl).play();
      this._pvMixer = mx;
    }catch(e){}

    this._pvR = r; this._pvScene = sc; this._pvCam = cam;
    const fit = () => {
      const w = canvas.parentElement.clientWidth || 1, h = canvas.parentElement.clientHeight || 1;
      r.setSize(w, h, false); cam.aspect = w/h; cam.updateProjectionMatrix();
    };
    fit(); this._pvFit = fit;
    if(!this._pvLoop){
      this._pvLoop = true;
      const t0 = performance.now();
      const tick = () => {
        if(!this._pvR) return;
        requestAnimationFrame(tick);
        const t = (performance.now()-t0)/1000;
        if(this._pvMixer) this._pvMixer.update(0.016);
        const a = 0.26 + Math.sin(t*0.16)*0.06;
        this._pvCam.position.set(Math.sin(a)*5.4, 1.85 + Math.sin(t*0.3)*0.04, -3.0 + Math.cos(a)*5.4);
        this._pvCam.lookAt(-0.05, 1.05, -3.1);
        this._pvR.render(this._pvScene, this._pvCam);
      };
      tick();
    }
    if(this._pvFit) this._pvFit();
  },
  stopPreview(){
    this._pvR = null; this._pvLoop = false; this._pv = null;
  },

  /* ===== موظفين بيتحركوا في المكان ===== */
  spawnNpc(route, speed, skinIdx){
    if(!this.charBase) return null;
    const made = this.mkChar ? this.mkChar(0, skinIdx) : null;
    if(!made) return null;
    const root = made.root;
    root.userData.char = true;
    norm(root, 0.92);
    shadows(root, true, true);
    root.position.set(route[0].x, 0, route[0].z);
    ground(root, 0);
    this.scene.add(root);
    const mixer = made.mixer || new THREE.AnimationMixer(root);
    const walk = this.clips && this.clips.walk ? mixer.clipAction(this.clips.walk) : null;
    const idle = this.clips && this.clips.idle ? mixer.clipAction(this.clips.idle) : null;
    if(walk) walk.play();
    // IDLEFIX1: الـ idle لازم يشتغل من الأول بوزن صفر، وإلا اللي واقف بيفضل في وضع T
    if(idle){ idle.play(); idle.setEffectiveWeight(0); }
    const n = { root, mixer, walk, idle, route, i:1, speed, wait:0, faceT:null };
    this.npcs.push(n);
    return n;
  },
  updateNpcs(dt){
    if(!this.npcs) return;
    for(const n of this.npcs){
      if(n.wait > 0){
        n.wait -= dt;
        // POSTS2: واقف عند مكانه وباصص عليه (المكتب/الرف/الكنبة)
        if(n.faceT !== null && n.faceT !== undefined){
          let fa = n.faceT - n.root.rotation.y;
          while(fa > Math.PI) fa -= Math.PI*2;
          while(fa < -Math.PI) fa += Math.PI*2;
          n.root.rotation.y += fa * Math.min(1, dt*3.5);
        }
        n.mixer.update(dt);
        if(n.wait <= 0 && n.walk){ n.walk.setEffectiveWeight(1); if(n.idle) n.idle.setEffectiveWeight(0); n.faceT = null; }
        continue;
      }
      const tgt = n.route[n.i];
      const dx = tgt.x - n.root.position.x, dz = tgt.z - n.root.position.z;
      const d = Math.hypot(dx,dz);
      if(d < 0.12){
        const here = n.route[n.i];
        n.i = (n.i + 1) % n.route.length;
        n.wait = (here && here.wait) ? here.wait : (1.6 + Math.random()*2.2);
        n.faceT = (here && here.look) ? Math.atan2(here.look[0] - n.root.position.x, here.look[1] - n.root.position.z) : null;
        if(n.walk) n.walk.setEffectiveWeight(0);
        if(n.idle){ n.idle.reset(); n.idle.setEffectiveWeight(1); }
        continue;
      }
      const step = Math.min(d, n.speed*dt);
      const nx = n.root.position.x + dx/d*step;
      const nz = n.root.position.z + dz/d*step;
      const g = this.guard;
      if(g){
        // مساحة شخصية حوالين اللاعب: مفيش حد يزحم الكادر ولا يقف في وشه
        const cur = Math.hypot(n.root.position.x - g.position.x, n.root.position.z - g.position.z);
        if(cur < 1.75){
          const ax = (n.root.position.x - g.position.x) || .001;
          const az = (n.root.position.z - g.position.z) || .001;
          const al = Math.hypot(ax, az);
          const px = g.position.x + ax/al * 1.75, pz = g.position.z + az/al * 1.75;
          if(this.walkable(px, pz)){
            n.root.position.x = px; n.root.position.z = pz;
            if(n.walk) n.walk.setEffectiveWeight(.6);
            if(n.idle) n.idle.setEffectiveWeight(.4);
          }
          n.mixer.update(dt);
          continue;
        }
        if(Math.hypot(nx - g.position.x, nz - g.position.z) < 1.75){
          if(n.walk) n.walk.setEffectiveWeight(0);
          if(n.idle){ if(n.idle.getEffectiveWeight() < .5) n.idle.reset(); n.idle.setEffectiveWeight(1); }
          n.mixer.update(dt);
          continue;
        }
        if(n.blockT){
          n.blockT = 0;
          if(n.walk) n.walk.setEffectiveWeight(1);
          if(n.idle) n.idle.setEffectiveWeight(0);
        }
      }
      n.root.position.x = nx;
      n.root.position.z = nz;
      n._st = (n._st || 0) + dt;   // SND1: خطوات الموظفين — مسموعة على قد القرب بس
      if(n._st > 0.52){ n._st = 0; if(window.sfxAt) window.sfxAt('step', n.root.position.x, n.root.position.z); }
      const target = Math.atan2(dx, dz);
      let a = target - n.root.rotation.y;
      while(a > Math.PI) a -= Math.PI*2;
      while(a < -Math.PI) a += Math.PI*2;
      n.root.rotation.y += a * Math.min(1, dt*8);
      n.mixer.update(dt);
    }
  },

  /* ===== تحكم اللاعب (طرف ثالث) ===== */
  walkable(x,z){
    const inRoom = (Math.abs(x) < 4.72 && z > -4.12 && z < 4.12);
    const inCorr = (x >= 4.72 && x <= 8.25 && z > 0.86 && z < 2.54);
    return inRoom || inCorr;
  },
  blocked(x,z){
    // المكتب والكنبة والأرفف: مش بنمشي فيها
    const obs = [[0,-2.65,.95],[ -4.3,-1.2,.75],[4.25,-2.95,.6],[-3.3,-3.95,.7],[3.7,-2.4,.5]];
    for(const [ox,oz,r] of obs){ if(Math.hypot(x-ox, z-oz) < r) return true; }
    return false;
  },
  setInput(ix, iy){ this.input.x = ix; this.input.y = iy; },
  zones(){ return [
    { id:'desk', x:0.35, z:-1.35, r:1.9, label:'مكتب الأمن' },
    { id:'gate', x:7.9, z:1.7, r:1.7, label:'البوابة' },
    { id:'cam',  x:-3.3, z:-3.5, r:1.7, label:'غرفة المراقبة' },
    { id:'keys', x:-4.0, z:0.95, r:1.5, label:'خزانة المفاتيح' },
    { id:'patrol', x:6.2, z:1.6, r:1.35, label:'نقطة الدورية' }
  ];},
  nearestZone(){
    const g = this.guard; if(!g) return null;
    let best = null, bd = 9;
    for(const z of this.zones()){
      const d = Math.hypot(g.position.x - z.x, g.position.z - z.z);
      if(d < z.r && d < bd){ bd = d; best = z; }
    }
    return best;
  },
  updatePlayer(dt){
    const g = this.guard; if(!g) return;
    const sp = 2.15;
    let ix = this.input.x, iy = this.input.y;
    // اتجاه الحركة بالنسبة للكاميرا
    const camYaw = this.camYaw || 0;
    this._movingNow = Math.hypot(ix,iy) > 0.12;
    this._fwdInput = iy > 0.35 && Math.abs(ix) < 0.65;
    let dx = ix * Math.cos(camYaw) + iy * Math.sin(camYaw);
    let dz = -ix * Math.sin(camYaw) + iy * Math.cos(camYaw);
    const len = Math.hypot(dx,dz);
    const moving = len > 0.12;
    if(moving){
      dx /= len; dz /= len;
      const nx = g.position.x + dx*sp*dt;
      const nz = g.position.z + dz*sp*dt;
      if(this.walkable(nx, g.position.z) && !this.blocked(nx, g.position.z)) g.position.x = nx;
      if(this.walkable(g.position.x, nz) && !this.blocked(g.position.x, nz)) g.position.z = nz;
      const target = Math.atan2(dx, dz);
      let d = target - g.rotation.y;
      while(d > Math.PI) d -= Math.PI*2;
      while(d < -Math.PI) d += Math.PI*2;
      g.rotation.y += d * Math.min(1, dt*12);
    }
    if(moving !== this._wasMoving){
      this._wasMoving = moving;
      const idle = this.actions.idle, walk = this.actions.walk;
      if(moving){
        if(idle) idle.setEffectiveWeight(0);
        if(walk){ walk.reset(); walk.setEffectiveWeight(1); }
      } else {
        if(walk) walk.setEffectiveWeight(0);
        if(idle){ idle.reset(); idle.setEffectiveWeight(1); }
      }
    }
  },
  pathWalk(pts, speed, onDone, onStep){
    const segs = []; let total = 0;
    for(let i=1;i<pts.length;i++){
      const a = pts[i-1], b = pts[i];
      const L = Math.hypot(b.x-a.x, b.z-a.z);
      segs.push({ a, b, L }); total += L;
    }
    this._path = { segs, total, speed, t0:performance.now(), onDone, onStep };
  },
  updatePath(){
    const P = this._path; if(!P) return;
    const root = this.visitor; if(!root) { this._path = null; return; }
    const travelled = (performance.now() - P.t0) / 1000 * P.speed;
    let rem = travelled, seg = P.segs[P.segs.length-1], prev = null;
    for(const sg of P.segs){
      if(rem <= sg.L){ seg = sg; break; }
      rem -= sg.L; prev = sg;
    }
    const k = seg.L > 0.001 ? Math.min(1, rem/seg.L) : 1;
    const x = seg.a.x + (seg.b.x - seg.a.x)*k;
    const z = seg.a.z + (seg.b.z - seg.a.z)*k;
    root.position.x = x; root.position.z = z;
    const hx = seg.b.x - seg.a.x, hz = seg.b.z - seg.a.z;
    if(Math.hypot(hx,hz) > 0.01){
      const target = Math.atan2(hx, hz);
      let d = target - root.rotation.y;
      while(d > Math.PI) d -= Math.PI*2;
      while(d < -Math.PI) d += Math.PI*2;
      root.rotation.y += d * 0.25;
    }
    if(travelled >= P.total){
      this._path = null;
      const cb = P.onDone; P.onDone = null;
      if(cb) cb();
    }
  },
  clampCam(x, z){
    // جوه الأوضة أو الكوريدور، وبعيد عن الحيطة شوية
    const m = 0.35;
    if(x >= 4.6 && z > 0.95 && z < 2.45){
      return [Math.min(8.1, Math.max(4.6, x)), Math.min(2.45, Math.max(0.95, z))];
    }
    return [Math.min(4.55-m, Math.max(-4.55+m, x)), Math.min(4.15-m, Math.max(-4.15+m, z))];
  },
  // اختار زاوية كاميرا بتبعد عن الحيطة بدل ما تطلع فوق دماغ اللاعب
  // كل الشخصيات اللي في المكان غير اللاعب
  chars(){
    const list = (this.npcs || []).map(n => n.root);
    if(this.visitorGroup) for(const c of this.visitorGroup.children) list.push(c);
    if(this.visitor && list.indexOf(this.visitor) < 0) list.push(this.visitor);
    return list;
  },
  // مفيش حد واقف بين الكاميرا واللاعب، ومفيش حد لازق في الكاميرا نفسها
  segClear(x, z, gx, gz){
    const dx = gx - x, dz = gz - z;
    const L2 = dx*dx + dz*dz || 1;
    for(const n of this.chars()){
      const px = n.position.x, pz = n.position.z;
      if(Math.hypot(px - x, pz - z) < 2.9) return false;   // حد جنب الكاميرا: دراعه هيملا الكادر
      if(Math.hypot(px - gx, pz - gz) < 1.0) continue;     // واقف عند اللاعب نفسه
      let t = ((px - x)*dx + (pz - z)*dz) / L2;
      t = Math.max(0, Math.min(1, t));
      if(t < .05 || t > .95) continue;
      const d = Math.hypot(px - (x + t*dx), pz - (z + t*dz));
      if(d < 1.0) return false;                            // واقف على الخط بينهم
    }
    return true;
  },
  // كل حاجة ممكن تحجب الكاميرا (حيطان وأثاث) من غير الشخصيات
  blockers(){
    if(this._blk) return this._blk;
    const list = [];
    for(const c of this.scene.children){
      if(c === this.guard || c === this.camera) continue;
      if(c.userData && c.userData.char) continue;
      if(!(c.isMesh || c.isGroup)) continue;
      list.push(c);
    }
    this._blk = list;
    return list;
  },
  // صناديق الأثاث والحيطان، عشان الكاميرا ما تقعدش جوه ترابيزة
  props(){
    if(this._pr) return this._pr;
    const list = [];
    this.scene.updateMatrixWorld(true);
    this.scene.traverse(o=>{
      if(!o.isMesh || !o.geometry) return;
      let p = o, skip = false;
      while(p){ if(p.userData && p.userData.char){ skip = true; break; } if(p === this.scene) break; p = p.parent; }
      if(skip) return;
      if(!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if(bb.max.y < .5 || bb.min.y > 2.0) return;         // سقف وأرضية مش مشكلة
      const sx = bb.max.x - bb.min.x, sz = bb.max.z - bb.min.z;
      if(sx*sz < .05) return;                             // حاجات صغيرة
      list.push(bb);
    });
    this._pr = list;
    return list;
  },
  inProp(x, z){
    for(const b of this.props()){
      if(x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z) return true;
    }
    return false;
  },
  // الكاميرا مش جوه حيطة ولا ورا مكتب
  camClear(x, z, gx, gz){
    const ray = this._ray || (this._ray = new THREE.Raycaster());
    const o = new THREE.Vector3(x, 1.62, z);
    const d = new THREE.Vector3(gx, 1.15, gz).sub(o);
    const L = d.length();
    if(L < .9) return false;
    ray.set(o, d.normalize());
    ray.far = L - .5;
    try{ return ray.intersectObjects(this.blockers(), false).length === 0; }catch(e){ return true; }
  },
  // كام واحد واقف في الكادر بين الكاميرا واللاعب
  crowd(x, z, gx, gz){
    const dx = gx - x, dz = gz - z;
    const L = Math.hypot(dx, dz) || 1;
    const ux = dx/L, uz = dz/L;
    let c = 0;
    for(const n of this.chars()){
      const vx = n.position.x - x, vz = n.position.z - z;
      const d = Math.hypot(vx, vz) || 1;
      if(d > L + 1.0) continue;
      if((vx*ux + vz*uz)/d > .55) c++;
    }
    return c;
  },
  pickCam(gx, gz, yaw, dist){
    // بندور على أفضل مكان للكاميرا: بعيد عن اللاعب، مفيش حد لازق فيها،
    // ومحدش واقف بينها وبينه. بنلف حواليه بدل ما نرفعها فوق دماغه
    const offs = [];
    for(let i = 0; i <= 11; i++){ offs.push(i*.28); if(i) offs.push(-i*.28); }
    const cands = [];
    // CAMRG2: الكاميرا تفضل في نفس الجزء اللي فيه اللاعب: مينفعش تروح في الكوريدور
    // وهي بتصوّر حد جوه الأوضة، وإلا الحيطة هتغطي نص الكادر
    const inCorr = (x, z) => (x >= 4.6 && z > 0.95 && z < 2.45);
    const gCorr = inCorr(gx, gz);
    for(const d of [dist, dist + .9]){
      for(const o of offs){
        const [x, z] = this.clampCam(gx - Math.sin(yaw + o) * d, gz - Math.cos(yaw + o) * d);
        const h = Math.hypot(x - gx, z - gz);
        if(h < 2.6) continue;
        if(inCorr(x, z) !== gCorr) continue;
        if(this.inProp(x, z)) continue;
        if(!this.pathClear(x, z, gx, gz)) continue;
        let minC = 9;
        for(const c of this.chars()){
          const dd = Math.hypot(c.position.x - x, c.position.z - z);
          if(dd < minC) minC = dd;
        }
        cands.push({ x, z, h, minC, cr: this.crowd(x, z, gx, gz) });
      }
    }
    if(!cands.length) return { x: gx, z: gz + dist, h: dist };
    // بنجرّب بشروط صارمة الأول، وبنخفف لو مفيش ولا مكان نضيف
    for(const lvl of [{ mc: 2.4, cr: 0 }, { mc: 1.7, cr: 1 }, { mc: 0, cr: 99 }]){
      let best = null;
      for(const c of cands){
        if(c.minC < lvl.mc || c.cr > lvl.cr) continue;
        const score = Math.min(c.h, 4.6) + Math.min(c.minC, 3.2) - c.cr * 2.2;
        if(!best || score > best.score) best = { x: c.x, z: c.z, h: c.h, score };
      }
      if(best) return { x: best.x, z: best.z, h: best.h };
    }
    return { x: cands[0].x, z: cands[0].z, h: cands[0].h };
  },
  // الخط بين الكاميرا واللاعب فاضي من الأثاث والحيطان
  pathClear(x, z, gx, gz){
    const L = Math.hypot(gx - x, gz - z);
    const steps = Math.max(2, Math.round(L / .45));
    for(let i = 1; i < steps; i++){
      const t = i / steps;
      if(this.inProp(x + (gx - x)*t, z + (gz - z)*t)) return false;
    }
    return true;
  },
  // أبواب إلكترونية: البوابة الدوّارة وباب غرفة المراقبة
  updateDoors(dt){
    const nearGate = (q) => Math.abs(q.x - 8.45) < 1.5 && q.z > .6 && q.z < 2.8;
    let gateOn = false;
    if(this.guard && nearGate(this.guard.position)) gateOn = true;
    if(!gateOn) for(const c of this.chars()){ if(nearGate(c.position)){ gateOn = true; break; } }
    this._gateSpin = (this._gateSpin || 0) + (gateOn ? dt * 2.4 : 0);
    if(this.gateArms){
      this.gateArms.forEach((arm, i) => { arm.rotation.y = i*Math.PI/1.5 + this._gateSpin; });
    }
    if(this.gateLamp){
      const c = gateOn ? 0x18c07a : 0xd9a521;
      this.gateLamp.material.color.setHex(c);
      this.gateLamp.material.emissive.setHex(c);
    }
    if(this._gateSnd === undefined) this._gateSnd = gateOn;   // SND1: كليك البوابة لما تفتح/تقفل
    else if(gateOn !== this._gateSnd){ this._gateSnd = gateOn; if(window.sfxAt) window.sfxAt('gate', 8.45, 1.7); }
    if(this.camDoor){
      let open = false;
      // SND1: مدى الباب اتضيّق لـ1.05م — كان بيفضل مفتوح بسبب المشرف اللي واقف على 1.5م
      if(this.guard && Math.hypot(this.guard.position.x + 3.3, this.guard.position.z + 3.7) < 1.05) open = true;
      if(!open) for(const c of this.chars()){
        if(Math.hypot(c.position.x + 3.3, c.position.z + 3.7) < 1.05){ open = true; break; }
      }
      const tgt = open ? 1 : 0;
      this._doorT = (this._doorT || 0) + (tgt - (this._doorT || 0)) * Math.min(1, dt * 3.2);
      this.camDoor.position.x = -3.3 + this._doorT * 1.04;
      if(this.camDoorLight){
        const c = this._doorT > .45 ? 0x22c55e : 0x38bdf8;
        this.camDoorLight.color.setHex(c);
      }
      // SND1: صوت الشباك وهو بيفتح ويقفل
      const dOpen = this._doorT > .25;
      if(this._doorSnd === undefined) this._doorSnd = dOpen;
      else if(dOpen !== this._doorSnd){ this._doorSnd = dOpen; if(window.sfxAt) window.sfxAt('door', -3.3 + this._doorT*1.04, -3.7); }
    }
  },
  updateCam(dt){
    const g = this.guard; if(!g) return;
    if(this._fwdInput){
      let d = g.rotation.y - (this.camYaw||0);
      while(d > Math.PI) d -= Math.PI*2;
      while(d < -Math.PI) d += Math.PI*2;
      this.camYaw = (this.camYaw||0) + d * Math.min(1, dt*2.4);
    }
    const yaw = (this.camYaw||0) + (this.drag.x * 1.6) + (this.orbit||0);
    const dist = 3.9;
    const EYE = 1.62;                 // مستوى الكتف: كاميرا شخص ثالث عادية
    // الحساب تقيل شوية (فيه raycast)، فبنعمله كل ربع ثانية
    this._camTick = (this._camTick || 0) - dt;
    if(!this._ct || this._camTick <= 0){
      this._camTick = .25;
      const inCorr = g.position.x > 4.75 && g.position.z > 0.95 && g.position.z < 2.45;
      let tx, ty, tz, lookY, wantFov;
      if(inCorr){
        const dLo = g.position.x - 5.15, dHi = 8.8 - g.position.x;
        tx = (dLo >= dHi)
          ? Math.max(5.15, g.position.x - 3.2)
          : Math.min(8.8, g.position.x + 3.2);
        tz = 1.72;
        ty = EYE; lookY = 1.2; wantFov = 62;
      } else {
        const c = this.pickCam(g.position.x, g.position.z, yaw, dist);
        tx = c.x; tz = c.z;
        ty = EYE; lookY = 1.32;
        wantFov = c.h < 3.2 ? 68 : 55;
      }
      this._ct = { tx, ty, tz, lookY, wantFov };
    }
    const tx = this._ct.tx, ty = this._ct.ty, tz = this._ct.tz;
    const lookY = this._ct.lookY, wantFov = this._ct.wantFov;
    const k = Math.min(1, dt*7);
    this.camera.position.x += (tx - this.camera.position.x) * k;
    this.camera.position.z += (tz - this.camera.position.z) * k;
    this.camera.position.y += (ty - this.camera.position.y) * k;
    // الكوريدور ضيق، فبنوسّع زاوية الرؤية شوية عشان الجسم كله يبان
    if(Math.abs(this.camera.fov - wantFov) > 0.05){
      this.camera.fov += (wantFov - this.camera.fov) * Math.min(1, dt*5);
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(g.position.x, lookY, g.position.z);
  },

  async buildCharacters(){
    let base = null, idleClip = null, walkClip = null;
    try{
      const g = await loadGLB('char');
      base = g.scene;
      const gi = await loadGLB('charIdle');
      const gw = await loadGLB('charWalk');
      idleClip = gi.animations.find(a => /idle/i.test(a.name)) || gi.animations[0];
      walkClip = gw.animations.find(a => /walk/i.test(a.name)) || gw.animations[0];
      report.ok.push('characters');
    }catch(e){
      report.failed.push('characters');
    }
    this.clips = { idle: idleClip, walk: walkClip };
    this.charBase = base;

    // جلود الشخصيات (Kenney skins) — الموديل بييجي من غير تكستشر
    this.skins = [];
    try{
      const tl = new THREE.TextureLoader();
      for(const name of ['adventurer','criminal-masculine','cyborg-feminine','skater-feminine','skater-masculine','supervisor']){   // SUP3: سكين المشرف بسترة فسفورية
        const tex = await tl.loadAsync('assets3/skins/' + name + '.png');
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.flipY = false;
        this.skins.push(tex);
      }
      report.ok.push('skins');
    }catch(e){ report.failed.push('skins'); }

    const mkChar = (tint, skinIdx) => {
      let root;
      if(base){ root = skClone(base); norm(root, 0.9); }
      else root = fallbackBox(.45, 1.78, .3, 0x3b5570);
      shadows(root, true, true);
      const tex = (this.skins && this.skins.length) ? this.skins[(skinIdx === undefined ? Math.floor(Math.random()*this.skins.length) : skinIdx) % this.skins.length] : null;
      root.traverse(o => {
        if(o.isMesh && o.material){
          o.material = o.material.clone();
          if(tex){ o.material.map = tex; o.material.color = new THREE.Color(0xffffff); }
          o.material.side = THREE.FrontSide;
          o.material.needsUpdate = true;
        }
      });
      const mixer = new THREE.AnimationMixer(root);
      return { root, mixer };
    };
    this.mkChar = mkChar;

    const gd = mkChar(0, 0);
    gd.root.position.set(0.35, 0, -1.35);
    gd.root.rotation.y = Math.PI - 0.12;
    ground(gd.root, 0);
    this.scene.add(gd.root);
    this.guard = gd.root; this.guardMixer = gd.mixer; this.guard.userData.char = true;
    const aIdle = idleClip ? gd.mixer.clipAction(idleClip) : null;
    const aWalk = walkClip ? gd.mixer.clipAction(walkClip) : null;
    if(aIdle){ aIdle.play(); aIdle.setEffectiveWeight(1); }
    if(aWalk){ aWalk.play(); aWalk.setEffectiveWeight(0); }
    this.actions = { idle:aIdle, walk:aWalk };
    this.camYaw = gd.root.rotation.y;

    // الأوضة اتبنت خلاص: نعيد حساب صناديق الأثاث للكاميرا
    this._pr = null; this._blk = null;
    // موظفين بيتحركوا في المكان
    try{
      this.spawnNpc([{x:-2.8,z:2.5},{x:-2.8,z:-2.0},{x:-1.3,z:-2.0},{x:-3.4,z:-1.2,look:[-4.3,-1.2],wait:4.5},{x:-1.3,z:2.5}], 0.85, 2);
      this.spawnNpc([{x:3.2,z:0.4},{x:3.2,z:-2.2},{x:2.95,z:-2.35,look:[3.7,-2.4],wait:4.5},{x:1.9,z:-0.6},{x:2.6,z:1.4}], 0.75, 3);
      this.spawnNpc([{x:-2.0,z:2.9},{x:-3.5,z:2.6,look:[-4.35,2.7],wait:4.0},{x:2.9,z:2.9},{x:2.9,z:1.6},{x:-2.0,z:1.6}], 0.8, 0);
      this.spawnNpc([{x:-1.1,z:2.7},{x:2.7,z:2.7},{x:2.7,z:0.3},{x:1.3,z:-3.4,look:[0.2,-2.8],wait:4.5},{x:-1.1,z:0.3}], 0.7, 1);
      // SUP3: المشرف — سكين مختلف (سترة فسفورية) ومساره أهدى وبيقف يبص على باب غرفة المراقبة
      this.spawnNpc([{x:-2.0,z:-2.9},{x:-2.55,z:-2.55,look:[-3.3,-3.7],wait:5.5},{x:-0.9,z:-1.6},{x:-2.4,z:-1.2}], 0.55, 5);
      report.ok.push('npcs');
    }catch(e){ report.failed.push('npcs'); }

    this.visitorGroup = new THREE.Group();
    this.scene.add(this.visitorGroup);
    this.visitorGroup.visible = false;
  },

  setCompany(company){
    if(!company) return;
    const hex = company.accent || '#f5b942';
    this.accent = parseInt(hex.replace('#',''), 16);
    if(this.accentLight) this.accentLight.color.setHex(this.accent);
    if(this.emblemCanvas){
      const c = this.emblemCanvas, x = c.getContext('2d');
      x.clearRect(0,0,c.width,c.height);
      const grad = x.createLinearGradient(0,0,c.width,0);
      grad.addColorStop(0, company.col[0]); grad.addColorStop(1, company.col[1]);
      x.fillStyle = grad; x.globalAlpha = .18; x.fillRect(0,40,c.width,176); x.globalAlpha = 1;
      x.strokeStyle = company.accent; x.lineWidth = 4; x.strokeRect(8,48,c.width-16,160);
      x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.direction = 'rtl';
      x.font = 'bold 84px Tahoma, Arial';
      x.fillText(company.name, c.width/2, 158);
      x.font = '36px Tahoma, Arial'; x.fillStyle = company.accent;
      x.fillText(company.sector || '', c.width/2, 205);
      this.emblemTex.needsUpdate = true;
    }
  },

  /* ===== الزائر ===== */
  visitorIn(person, cb){
    this.visitorGroup.clear();
    const made = this.mkChar ? this.mkChar(0, 1 + Math.floor(Math.random()*4)) : { root: fallbackBox(.45,1.78,.3,0x3b5570), mixer:null };
    const root = made.root;
    if(this.charBase) norm(root, person.height || 0.9);
    shadows(root, true, true);
    const gx = 8.55, gz = 1.7;   // VISGATE1: بيظهر عند فتحة البوابة نفسها ويدخل، مش جوّه الكوريدور
    root.position.set(gx, 0, gz);
    root.rotation.y = -Math.PI/2;
    ground(root, 0);
    this.visitorGroup.add(root);
    this.visitorGroup.visible = true;
    this.visitor = root;
    // SND1: جرس البوابة + صوت اللاسلكي لما زائر يوصل
    if(window.sfxAt){ window.sfxAt('chime', gx, gz); setTimeout(()=>{ if(window.sfxAt) window.sfxAt('radio', gx, gz); }, 430); }
    const mixer = made.mixer || new THREE.AnimationMixer(root);
    this.visitorMixer = mixer;
    const walk = this.clips && this.clips.walk ? mixer.clipAction(this.clips.walk) : null;
    const idle = this.clips && this.clips.idle ? mixer.clipAction(this.clips.idle) : null;
    if(walk) walk.play();
    // لو اللاعب واقف عند البوابة، الزائر يستنى هناك؛ غير كده يمشي للمكتب
    const pz = this.nearestZone();
    const atGate = pz && pz.id === 'gate';
    const pts = atGate
      ? [{x:gx,z:gz},{x:7.5,z:1.7}]
      : [{x:gx,z:gz},{x:6.6,z:1.7},{x:5.4,z:1.7},{x:2.6,z:1.3},{x:1.55,z:-0.6},{x:1.15,z:-3.35},{x:0.55,z:-3.45}];
    this.pathWalk(pts, 1.55, () => {
      if(walk) walk.stop();
      if(idle){ idle.reset().play(); }
      const g = this.guard ? this.guard.position : {x:0,z:-3};
      root.rotation.y = Math.atan2(g.x - root.position.x, g.z - root.position.z);
      if(cb) cb();
    });
    this._visitorAtGate = !!atGate;
    this._visitorGateCb = atGate ? cb : null;
    this._walking = true;
  },

  visitorOut(cb){
    if(!this.visitor){ if(cb) cb(); return; }
    const p = this.visitor.position;
    const walk = this.clips && this.clips.walk ? (this.visitorMixer && this.visitorMixer.clipAction(this.clips.walk)) : null;
    const idle = this.clips && this.clips.idle ? (this.visitorMixer && this.visitorMixer.clipAction(this.clips.idle)) : null;
    if(idle) idle.stop();
    if(walk) walk.reset().play();
    // VEXIT2: الخروج مشية سريعة من غير لفّة، عشان الزائر التالي ميستناش طويل
    this.pathWalk([{x:p.x,z:p.z},{x:2.6,z:1.1},{x:5.0,z:1.6},{x:6.8,z:1.7},{x:8.6,z:1.7}], 2.8, () => {
      if(walk) walk.stop();
      this.visitorGroup.visible = false;
      if(cb) cb();
    });
  },

  handCard(){
    if(!this.card || !this.visitor) return;
    this.card.visible = true;
    const vp = this.visitor ? this.visitor.position : {x:1.5,z:-1.9}; this.card.position.set(vp.x, 1.15, vp.z);
    this.card.rotation.set(-0.9, 0.2, 0);
    this._cardT = 0;
  },

  /* حركة كاميرا تعريفية عند بداية الشيفت */
  introWalk(dur=3.2, cb){
    this.intro = { t:0, dur, cb };
  },

  bindDrag(canvas){
    let down=false, lx=0, ly=0, moved=0;
    const start = e => { down=true; moved=0; lx=(e.touches?e.touches[0].clientX:e.clientX); ly=(e.touches?e.touches[0].clientY:e.clientY); };
    const move = e => {
      if(!down) return;
      const cx = (e.touches?e.touches[0].clientX:e.clientX);
      const cy = (e.touches?e.touches[0].clientY:e.clientY);
      moved += Math.abs(cx-lx) + Math.abs(cy-ly);
      this.drag.tx = clampN(this.drag.tx + (cx-lx)*0.0016, -0.55, 0.55);
      this.drag.ty = clampN(this.drag.ty + (cy-ly)*0.0010, -0.16, 0.22);
      lx=cx; ly=cy;
    };
    const end = e => {
      if(down && moved < 10 && this.onPick){
        const p = e.changedTouches ? e.changedTouches[0] : e;
        const hit = this.pickAt(canvas, p.clientX, p.clientY);
        if(hit) this.onPick(hit);
      }
      down=false;
    };
    canvas.addEventListener('pointerdown', start);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', () => { down=false; });
    canvas.addEventListener('pointerleave', () => { down=false; });
  },

  pickAt(canvas, x, y){
    try{
      const r = canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(((x-r.left)/r.width)*2-1, -((y-r.top)/r.height)*2+1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const hits = ray.intersectObjects(this.scene.children, true);
      for(const h of hits){
        let o = h.object;
        while(o){
          if(this.visitor && o === this.visitor) return 'visitor';
          if(this.monitor && o === this.monitor) return 'screen';
          o = o.parent;
        }
      }
    }catch(e){}
    return null;
  },

  loop(){
    const tick = () => {
      requestAnimationFrame(tick);
      if(!this.renderer) return;
      const dt = Math.min(this.clock.getDelta(), .12);

      if(this.guardMixer) this.guardMixer.update(dt);
      if(this.visitorMixer) this.visitorMixer.update(dt);

      // حركة الزائر على مسار
      this.updatePath();
      this.updateNpcs(dt);
      this.updateDoors(dt);
      // تحكم اللاعب + كاميرا التتبع
      if(this.thirdPerson) this.updatePlayer(dt);
      if(this._movingNow){
        this._stepT = (this._stepT||0) + dt;
        if(this._stepT > 0.44){ this._stepT = 0;   // SND1: خطوة اللاعب بصوت في مكانها
          if(window.sfxAt && this.guard) window.sfxAt('step', this.guard.position.x, this.guard.position.z);
          else if(window.sfxStep) window.sfxStep(); }
      } else this._stepT = 0.34;

      // كارت الهوية
      if(this.card && this.card.visible){
        this._cardT = (this._cardT||0) + dt;
        const k = Math.min(this._cardT/1.1, 1);
        this.card.position.lerp(new THREE.Vector3(this.guard.position.x, 1.2, this.guard.position.z), 0.06);
        this.card.position.y = 1.15 + Math.sin(k*Math.PI)*0.14;
        this.card.rotation.y = 0.2 + k*0.5;
        if(k>=1){ this.card.visible = false; }
      }

      // كاميرا
      const t = performance.now()*0.00035;
      this.drag.x += (this.drag.tx - this.drag.x)*.08;
      this.drag.y += (this.drag.ty - this.drag.y)*.08;

      if(this.intro){
        this.intro.t += dt;
        const k = Math.min(this.intro.t/this.intro.dur, 1);
        const e = 1-Math.pow(1-k,3);
        const z = -2.2 + e*5.1;
        this.camera.position.set(0.3*(1-e), 1.62 - 0.02*e, z);
        this.camera.lookAt(0, 1.15, -0.9);
        if(k>=1){ this.intro = null; if(this._introCb){ const c=this._introCb; this._introCb=null; c(); } }
      } else if(this.thirdPerson){
        this.updateCam(dt);
      } else {
        this.camera.position.set(
          this.camBase.x + this.drag.x*1.4 + Math.sin(t)*0.045,
          this.camBase.y + this.drag.y*0.9,
          this.camBase.z
        );
        this.camera.lookAt(this.lookBase.x, this.lookBase.y + this.drag.y*0.5, this.lookBase.z);
      }

      if(this._monDraw && (performance.now() % 400) < 20){ this._monDraw(); }
      if(this.screenGlow){
        this.screenGlow.material.opacity = .42 + Math.sin(performance.now()*0.002)*0.08;
      }
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }
};

function clampN(v,a,b){ return Math.max(a, Math.min(b, v)); }

window.World = World;
window.THREE = THREE;
export default World;
