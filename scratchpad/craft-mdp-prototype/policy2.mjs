import {RingSolver} from './solver.mjs';
const P=(f,t)=>({family:f,gen:'prefix',tier:t}), S=(f,t)=>({family:f,gen:'suffix',tier:t});

function report(title,tg,names){
  const sv=new RingSolver(tg,82); const r=sv.solveMPI(); const E=r.E;
  const Q=(s,a)=>{let acc=0,po=0;
    for(let m=0;m<a.t.length;m+=2){const j=a.t[m];if(j===s)continue;acc+=a.t[m+1]*sv.V[j];po+=a.t[m+1];}
    return po<1e-12?Infinity:(a.p+acc)/po;};
  console.log('\n'+'█'.repeat(2)+' '+title);
  console.log(`最优期望总成本 = ${r.V0.toFixed(1)} 崇高石   |  状态 ${r.NS}  求解 ${r.tSolve.toFixed(0)}ms`);
  const goal=new Set(); for(let i=0;i<sv.NSKEL;i++) goal.add(i*sv.TRITS+sv.goalTc);
  const desc=s=>{const sk=sv.skels[(s/sv.TRITS)|0],tr=sv.decode(s%sv.TRITS);
    const t=tr.map((v,i)=>v===2?names[i]:v===1?names[i]+'✗':null).filter(Boolean).join('+');
    return `${['白','蓝','黄'][sk.r]}${sk.p}前${sk.s}后${sk.c?'*':' '} [${t||'空'}]`;};
  console.log('─'.repeat(104));
  let s=sv.startS, step=0, spent=0;
  while(!goal.has(s)&&step<14){
    const L=E[s], li=L.findIndex(x=>x.ai===sv.bestA[s]); if(li<0)break;
    const a=L[li], v0=sv.V[s];
    // 有进展 = 转移后 V 严格下降
    let padv=0,bp=0,bj=-1;
    for(let m=0;m<a.t.length;m+=2){const j=a.t[m]; if(j===s)continue;
      if(sv.V[j]<v0-1e-9){padv+=a.t[m+1]; if(a.t[m+1]>bp){bp=a.t[m+1];bj=j;}}}
    if(bj<0||padv<1e-12) break;
    const rep=1/padv; spent+=a.p*rep; step++;
    console.log(`${String(step).padStart(2)}. ${sv.actions[a.ai].n.padEnd(20)}`+
      `有进展${(padv*100).toFixed(1).padStart(5)}%  期望${rep.toFixed(1).padStart(6)}次  `+
      `本步${(a.p*rep).toFixed(1).padStart(6)}  累计${spent.toFixed(0).padStart(5)}  → ${desc(bj)}`);
    s=bj;
  }
  console.log('─'.repeat(104));
  const L0=E[sv.startS];
  const rows=L0.map(a=>({n:sv.actions[a.ai].n,q:Q(sv.startS,a)})).filter(x=>isFinite(x.q)).sort((x,y)=>x.q-y.q);
  console.log('开局对比: '+rows.map(x=>`${x.n} ${x.q.toFixed(0)}`).join(' | '));
}
report('C6  生命T≤3 + 三抗T≤3',
  [P('IncreasedLife',3),S('FireResistance',3),S('ColdResistance',3),S('LightningResistance',3)],
  ['生命','火抗','冰抗','电抗']);
report('C8  生命T1 + 三抗T1  (精髓够不到的档位)',
  [P('IncreasedLife',1),S('FireResistance',1),S('ColdResistance',1),S('LightningResistance',1)],
  ['生命','火抗','冰抗','电抗']);
report('C3  三抗T≤3 (纯后缀)',
  [S('FireResistance',3),S('ColdResistance',3),S('LightningResistance',3)],
  ['火抗','冰抗','电抗']);
