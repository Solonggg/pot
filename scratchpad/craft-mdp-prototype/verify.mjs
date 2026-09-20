import {RingSolver} from './solver.mjs';
import {CASES} from './run2.mjs';
// 蒙特卡洛：按最优策略实际模拟做装，检验平均花费是否等于价值迭代算出的期望
function mc(sv,E,pol,N=20000,maxStep=200000){
  const goal=new Set(); for(let i=0;i<sv.NSKEL;i++) goal.add(i*sv.TRITS+sv.goalTc);
  let tot=0, steps=0, fail=0;
  for(let n=0;n<N;n++){
    let s=sv.startS, c=0, st=0;
    while(!goal.has(s)){
      if(++st>maxStep){fail++;break;}
      const L=E[s]; if(!L){fail++;break;}
      const li=pol[s]; if(li<0){fail++;break;}
      const a=L[li]; c+=a.p;
      let r=Math.random(), acc=0, nx=s;
      for(let m=0;m<a.t.length;m+=2){acc+=a.t[m+1]; if(r<=acc){nx=a.t[m];break;}}
      s=nx;
    }
    tot+=c; steps+=st;
  }
  return {mean:tot/N, steps:steps/N, fail};
}
console.log('蒙特卡洛验证（按最优策略实际模拟 2 万次做装）');
console.log('─'.repeat(96));
console.log('用例'.padEnd(28)+'价值迭代期望'.padStart(14)+'模拟平均'.padStart(12)+'相对误差'.padStart(11)+'平均步数'.padStart(11)+'  失败');
console.log('─'.repeat(96));
for(const [n,t] of CASES.slice(0,10)){
  const sv=new RingSolver(t,82); const r=sv.solveMPI();
  // 重建 policy 索引
  const E=r.E; const pol=new Int32Array(sv.NS).fill(-1);
  for(let s=0;s<sv.NS;s++){const L=E[s]; if(!L)continue;
    const ai=sv.bestA[s]; if(ai<0)continue;
    pol[s]=L.findIndex(x=>x.ai===ai);}
  const m=mc(sv,E,pol,20000);
  const err=Math.abs(m.mean-r.V0)/r.V0*100;
  console.log(n.padEnd(28)+r.V0.toFixed(2).padStart(14)+m.mean.toFixed(2).padStart(12)+
    (err.toFixed(2)+'%').padStart(11)+m.steps.toFixed(1).padStart(11)+'  '+m.fail);
}
console.log('─'.repeat(96));
