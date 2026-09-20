import fs from 'fs';
const POOL = JSON.parse(fs.readFileSync(new URL('./ring_pool.json',import.meta.url)));

// 通货价格（单位: 崇高石 Exalted Orb），市场估值假设
const PRICE={transmute:0.02,augment:0.05,alchemy:0.2,
  regal:[0.3,1.0,3.0], exalt:[1.0,3.0,10.0], chaos:[0.5,2.0,6.0], annul:3.0,
  omen:{sin:5,dex:5}, newBase:5.0};
const ML=[0,35,65];                       // 普通/高阶/完美 的词缀最低 ilvl

export const ESSENCES=[
  {label:'火抗(高阶)',   family:'FireResistance',      gen:'suffix',tier:3,price:2.0},
  {label:'冰抗(高阶)',   family:'ColdResistance',      gen:'suffix',tier:3,price:2.0},
  {label:'电抗(高阶)',   family:'LightningResistance', gen:'suffix',tier:3,price:2.0},
  {label:'混沌抗(高阶)', family:'ChaosResistance',     gen:'suffix',tier:3,price:4.0},
  {label:'全属性(高阶)', family:'AllAttributes',       gen:'suffix',tier:1,price:2.0},
  {label:'生命(高阶)',   family:'IncreasedLife',       gen:'prefix',tier:3,price:3.0},
  {label:'魔力(高阶)',   family:'IncreasedMana',       gen:'prefix',tier:5,price:1.0},
  {label:'稀有度(高阶)', family:'ItemFoundRarityIncrease',gen:'suffix',tier:1,price:1.0},
];

export class RingSolver{
  constructor(targets,ilvl){
    this.T=targets; this.k=targets.length; this.ilvl=ilvl;
    this.TR=new Map(targets.map(t=>[t.family,t.tier]));
    this.pool={prefix:POOL.prefix.filter(r=>r.ilvl<=ilvl),
               suffix:POOL.suffix.filter(r=>r.ilvl<=ilvl)};
    this.POW=[]; for(let i=0;i<this.k;i++) this.POW.push(3**i);
    this.TRITS=3**this.k;
    this.skels=[]; this.skelIdx=new Map();
    const push=(r,p,s,c)=>{const k=`${r},${p},${s},${c}`;
      if(!this.skelIdx.has(k)){this.skelIdx.set(k,this.skels.length);this.skels.push({r,p,s,c});}};
    push(0,0,0,0); push(1,1,0,0); push(1,0,1,0); push(1,1,1,0);
    for(let p=0;p<=3;p++)for(let s=0;s<=3;s++){if(p+s===0)continue;
      for(const c of [0,1]) push(2,p,s,c);}
    this.NSKEL=this.skels.length; this.NS=this.NSKEL*this.TRITS;
    this.BIG=1e9;
    this.V=new Float64Array(this.NS).fill(this.BIG);
    this.bestA=new Int32Array(this.NS).fill(-1);
    this.pcache=new Map(); this.hit=0; this.miss=0;
    this.actions=this.buildActions();
    this.goalTc=this.TRITS-1;
    this.startS=this.skelIdx.get('0,0,0,0')*this.TRITS;
  }
  decode(tc){const t=[];let x=tc;for(let i=0;i<this.k;i++){t.push(x%3);x=(x/3)|0;}return t;}
  enc(tr){let t=0;for(let i=0;i<this.k;i++)t+=tr[i]*this.POW[i];return t;}
  idx(sk,tr){const i=this.skelIdx.get(`${sk.r},${sk.p},${sk.s},${sk.c}`);
    return i===undefined?-1:i*this.TRITS+this.enc(tr);}

  stats(gen,ml,tr){
    let mask=0;for(let i=0;i<this.k;i++)if(tr[i]>0)mask|=(1<<i);
    const key=gen+'|'+ml+'|'+mask; let v=this.pcache.get(key);
    if(v){this.hit++;return v;} this.miss++;
    const blocked=new Set();
    for(let i=0;i<this.k;i++) if(tr[i]>0) blocked.add(this.T[i].family);
    let total=0; const per=new Map();
    for(const r of this.pool[gen]){
      if(r.ilvl<ml||blocked.has(r.family)) continue;
      total+=r.weight;
      const req=this.TR.get(r.family);
      if(req!==undefined){let e=per.get(r.family);if(!e){e={ok:0,bad:0};per.set(r.family,e);}
        if(r.tier<=req)e.ok+=r.weight;else e.bad+=r.weight;}
    }
    v={total,per}; this.pcache.set(key,v); return v;
  }
  // 在 gen 侧加一条随机词缀 -> [{trIdx,val,prob}] (trIdx=-1 表示垃圾)
  addOut(gen,ml,tr){
    const st=this.stats(gen,ml,tr); if(st.total===0) return null;
    const o=[];let acc=0;
    for(let i=0;i<this.k;i++){
      if(tr[i]!==0||this.T[i].gen!==gen) continue;
      const e=st.per.get(this.T[i].family); if(!e) continue;
      if(e.ok>0){o.push({i,val:2,prob:e.ok/st.total});acc+=e.ok/st.total;}
      if(e.bad>0){o.push({i,val:1,prob:e.bad/st.total});acc+=e.bad/st.total;}
    }
    const j=1-acc; if(j>1e-12) o.push({i:-1,val:0,prob:j});
    return {o,total:st.total};
  }
  // 加一条词缀，返回 [{sk,tr,prob}]
  addStep(sk,tr,gen,ml){
    const cand=[];
    for(const g of (gen?[gen]:['prefix','suffix'])){
      if((g==='prefix'?sk.p:sk.s)>=3) continue;
      const o=this.addOut(g,ml,tr); if(o) cand.push({g,o});
    }
    if(!cand.length) return null;
    const W=cand.reduce((a,c)=>a+c.o.total,0);
    const out=[];
    for(const {g,o} of cand){
      const share=gen?1:o.total/W;
      for(const e of o.o){
        const ns={...sk}; if(g==='prefix')ns.p++;else ns.s++;
        const nt=tr.slice(); if(e.i>=0) nt[e.i]=e.val;
        out.push({sk:ns,tr:nt,prob:e.prob*share});
      }
    }
    return out;
  }
  merge(list){
    const m=new Map();
    for(const x of list){const k=`${x.sk.r},${x.sk.p},${x.sk.s},${x.sk.c}|${x.tr.join('')}`;
      const p=m.get(k); if(p)p.prob+=x.prob; else m.set(k,{...x});}
    return [...m.values()];
  }
  // 移除一条随机词缀（crafted 词缀受保护不可移除）
  remStep(sk,tr,gen){
    const items=[];
    for(const g of (gen?[gen]:['prefix','suffix'])){
      const cnt=g==='prefix'?sk.p:sk.s;
      const ti=[]; for(let i=0;i<this.k;i++) if(tr[i]>0&&this.T[i].gen===g) ti.push(i);
      const junk=cnt-ti.length; if(junk<0) return null;
      for(const i of ti) items.push({g,i});
      for(let j=0;j<junk;j++) items.push({g,i:-1});
    }
    if(!items.length) return null;
    if(sk.c===1){ // 精髓词缀不可移除：从池中扣掉一个已达标的目标位
      const k=items.findIndex(x=>x.i>=0&&tr[x.i]===2);
      if(k>=0) items.splice(k,1); else if(items.length>1) items.pop();
      if(!items.length) return null;
    }
    const q=1/items.length; const out=[];
    for(const it of items){
      let ns={...sk}; if(it.g==='prefix')ns.p--;else ns.s--;
      let nt=tr.slice(); if(it.i>=0) nt[it.i]=0;
      if(ns.p+ns.s===0){ ns={r:0,p:0,s:0,c:0}; nt=new Array(this.k).fill(0); } // 废了，等于回到白装
      out.push({sk:ns,tr:nt,prob:q});
    }
    return this.merge(out);
  }
  buildActions(){
    const A=[]; const add=(n,p,f)=>A.push({n,p,f});
    add('蜕变石',PRICE.transmute,(sk,tr)=>sk.r!==0?null:
      this.addStep({...sk,r:1},tr,null,0));
    add('增幅石',PRICE.augment,(sk,tr)=>(sk.r!==1||sk.p+sk.s!==1)?null:
      this.addStep(sk,tr,sk.p===0?'prefix':'suffix',0));
    add('点金石',PRICE.alchemy,(sk,tr)=>{
      if(sk.r!==0) return null;
      let cur=[{sk:{...sk,r:2},tr:tr.slice(),prob:1}];
      for(let n=0;n<4;n++){const nx=[];
        for(const st of cur){const es=this.addStep(st.sk,st.tr,null,0);
          if(!es){nx.push(st);continue;}
          for(const e of es) nx.push({sk:e.sk,tr:e.tr,prob:st.prob*e.prob});}
        cur=this.merge(nx);}
      return cur;});
    for(let v=0;v<3;v++){const vn=['','(高阶)','(完美)'][v];
      for(const [on,g,op] of [['',null,0],['+左加冕','prefix',PRICE.omen.sin],['+右加冕','suffix',PRICE.omen.dex]])
        add(`富豪石${vn}${on}`,PRICE.regal[v]+op,(sk,tr)=>sk.r!==1?null:
          this.addStep({...sk,r:2},tr,g,ML[v]));
      for(const [on,g,op] of [['',null,0],['+左崇高','prefix',PRICE.omen.sin],['+右崇高','suffix',PRICE.omen.dex]])
        add(`崇高石${vn}${on}`,PRICE.exalt[v]+op,(sk,tr)=>(sk.r!==2||sk.p+sk.s>=6)?null:
          this.addStep(sk,tr,g,ML[v]));
      for(const [on,g,op] of [['',null,0],['+左抹除','prefix',PRICE.omen.sin],['+右抹除','suffix',PRICE.omen.dex]])
        add(`混沌石${vn}${on}`,PRICE.chaos[v]+op,(sk,tr)=>{
          if(sk.r!==2||sk.p+sk.s<1) return null;
          const rm=this.remStep(sk,tr,g); if(!rm) return null;
          const out=[];
          for(const r of rm){ if(r.sk.r===0){out.push(r);continue;}
            const ad=this.addStep(r.sk,r.tr,g,ML[v]); if(!ad){out.push(r);continue;}
            for(const a of ad) out.push({sk:a.sk,tr:a.tr,prob:r.prob*a.prob});}
          return this.merge(out);});
    }
    for(const [on,g,op] of [['',null,0],['+左无效','prefix',PRICE.omen.sin*2],['+右无效','suffix',PRICE.omen.dex*2]])
      add(`无效石${on}`,PRICE.annul+op,(sk,tr)=>(sk.r!==2||sk.p+sk.s<1)?null:this.remStep(sk,tr,g));
    for(const e of ESSENCES)
      add(`精髓:${e.label}`,e.price,(sk,tr)=>{
        if(sk.r!==1||sk.c!==0) return null;
        if((e.gen==='prefix'?sk.p:sk.s)>=3) return null;
        const ns={...sk,r:2,c:1}; if(e.gen==='prefix')ns.p++;else ns.s++;
        const nt=tr.slice();
        const i=this.T.findIndex(t=>t.family===e.family&&t.gen===e.gen);
        if(i>=0&&nt[i]===0) nt[i]= e.tier<=this.T[i].tier?2:1;
        return [{sk:ns,tr:nt,prob:1}];});
    add('弃材重开(买新白装)',PRICE.newBase,(sk,tr)=>
      (sk.r===0&&sk.p===0)?null:[{sk:{r:0,p:0,s:0,c:0},tr:new Array(this.k).fill(0),prob:1}]);
    return A;
  }
  solve(maxSweeps=3000,eps=1e-9){
    const {NS,TRITS,NSKEL}=this;
    for(let i=0;i<NSKEL;i++) this.V[i*TRITS+this.goalTc]=0;
    const t0=process.hrtime.bigint();
    const E=new Array(NS).fill(null); let ec=0;
    for(let sk=0;sk<NSKEL;sk++){const S=this.skels[sk];
      for(let tc=0;tc<TRITS;tc++){ if(tc===this.goalTc) continue;
        const tr=this.decode(tc); const L=[];
        for(let ai=0;ai<this.actions.length;ai++){
          const a=this.actions[ai]; const es=a.f(S,tr); if(!es) continue;
          const t=[]; for(const e of es){const j=this.idx(e.sk,e.tr); if(j>=0)t.push(j,e.prob);}
          if(t.length){L.push({ai,p:a.p,t:Float64Array.from(t)}); ec+=t.length/2;}}
        if(L.length) E[sk*TRITS+tc]=L;}}
    const tB=Number(process.hrtime.bigint()-t0)/1e6;
    // 拓扑式扫描顺序：已达标目标数多的状态排前面（离目标近），值从目标向起点传播
    const ord=new Int32Array(NS); const key=new Int32Array(NS);
    for(let sk=0;sk<NSKEL;sk++) for(let tc=0;tc<TRITS;tc++){
      const tr=this.decode(tc); let ok=0,bad=0;
      for(const v of tr){ if(v===2)ok++; else if(v===1)bad++; }
      key[sk*TRITS+tc]= -(ok*100) + bad*10 + this.skels[sk].p+this.skels[sk].s; }
    for(let i=0;i<NS;i++) ord[i]=i;
    const oa=Array.from(ord).sort((a,b)=>key[a]-key[b]);
    for(let i=0;i<NS;i++) ord[i]=oa[i];
    const t1=process.hrtime.bigint(); let sw=0;
    for(;sw<maxSweeps;sw++){ let resid=0;
      const back = (sw%2===0);
      for(let n=0;n<NS;n++){ const s = back? ord[n] : ord[NS-1-n];
        const L=E[s]; if(!L) continue;
        let bv=this.BIG,ba=this.bestA[s];
        for(const a of L){ let acc=0,po=0;
          for(let m=0;m<a.t.length;m+=2){ const j=a.t[m]; if(j===s) continue;
            acc+=a.t[m+1]*this.V[j]; po+=a.t[m+1]; }
          if(po<1e-12) continue;
          const q=(a.p+acc)/po; if(q<bv){bv=q;ba=a.ai;} }
        if(bv<this.V[s]-1e-12){ resid=Math.max(resid,this.V[s]-bv); this.V[s]=bv; this.bestA[s]=ba; } }
      if(resid<eps){sw++;break;} }
    const tS=Number(process.hrtime.bigint()-t1)/1e6;
    return {NS,NSKEL,TRITS,edges:ec,sweeps:sw,tBuild:tB,tSolve:tS,
      mem:(this.V.byteLength+this.bestA.byteLength+ec*16)/1048576,
      hit:this.hit,miss:this.miss,
      Vstart:this.V[this.startS]};
  }
  // ---- 改进策略迭代 (Modified Policy Iteration) ----
  solveMPI(maxOuter=200, inner=40, eps=1e-9){
    const {NS,TRITS,NSKEL}=this;
    this.V.fill(this.BIG);
    for(let i=0;i<NSKEL;i++) this.V[i*TRITS+this.goalTc]=0;
    const t0=process.hrtime.bigint();
    const E=new Array(NS).fill(null); let ec=0;
    for(let sk=0;sk<NSKEL;sk++){const S=this.skels[sk];
      for(let tc=0;tc<TRITS;tc++){ if(tc===this.goalTc) continue;
        const tr=this.decode(tc); const L=[];
        for(let ai=0;ai<this.actions.length;ai++){
          const a=this.actions[ai]; const es=a.f(S,tr); if(!es) continue;
          const t=[]; for(const e of es){const j=this.idx(e.sk,e.tr); if(j>=0)t.push(j,e.prob);}
          if(t.length){L.push({ai,p:a.p,t:Float64Array.from(t)}); ec+=t.length/2;}}
        if(L.length) E[sk*TRITS+tc]=L;}}
    const tB=Number(process.hrtime.bigint()-t0)/1e6;
    const pol=new Int32Array(NS).fill(-1);
    const t1=process.hrtime.bigint(); let outer=0, evalSweeps=0;
    for(;outer<maxOuter;outer++){
      // --- 策略改进：全动作扫描 ---
      let resid=0, changed=0;
      for(let s=NS-1;s>=0;s--){ const L=E[s]; if(!L) continue;
        let bv=this.BIG,bi=-1;
        for(let li=0;li<L.length;li++){ const a=L[li]; let acc=0,po=0;
          for(let m=0;m<a.t.length;m+=2){ const j=a.t[m]; if(j===s) continue;
            acc+=a.t[m+1]*this.V[j]; po+=a.t[m+1]; }
          if(po<1e-12) continue;
          const q=(a.p+acc)/po; if(q<bv){bv=q;bi=li;} }
        if(bi>=0&&bv<this.V[s]-1e-12){ resid=Math.max(resid,this.V[s]-bv);
          this.V[s]=bv; if(pol[s]!==bi){pol[s]=bi;changed++;} this.bestA[s]=L[bi].ai; }
        else if(bi>=0&&pol[s]<0){ pol[s]=bi; this.bestA[s]=L[bi].ai; } }
      // --- 策略评估：固定策略跑 inner 轮 Gauss-Seidel（每状态只算 1 个动作，极便宜）---
      for(let it=0;it<inner;it++){ let d=0;
        for(let s=NS-1;s>=0;s--){ const L=E[s]; if(!L) continue; const li=pol[s]; if(li<0) continue;
          const a=L[li]; let acc=0,po=0;
          for(let m=0;m<a.t.length;m+=2){ const j=a.t[m]; if(j===s) continue;
            acc+=a.t[m+1]*this.V[j]; po+=a.t[m+1]; }
          if(po<1e-12) continue;
          const q=(a.p+acc)/po;
          if(q<this.V[s]-1e-15){ d=Math.max(d,this.V[s]-q); this.V[s]=q; } }
        evalSweeps++; if(d<eps*0.01) break; }
      if(resid<eps&&changed===0){outer++;break;}
    }
    const tS=Number(process.hrtime.bigint()-t1)/1e6;
    return {NS,NSKEL,TRITS,edges:ec,outer,evalSweeps,tBuild:tB,tSolve:tS,
      mem:(this.V.byteLength+this.bestA.byteLength+ec*16)/1048576,
      hit:this.hit,miss:this.miss,V0:this.V[this.startS],E};
  }
  aname(i){return i<0?'(无)':this.actions[i].n;}
}
