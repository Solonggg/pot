import {RingSolver} from './solver.mjs';
const P=(f,t)=>({family:f,gen:'prefix',tier:t}), S=(f,t)=>({family:f,gen:'suffix',tier:t});
export const CASES=[
 ['C1  k=2  生命T≤3 + 火抗T≤3',      [P('IncreasedLife',3),S('FireResistance',3)]],
 ['C2  k=2  生命T1  + 火抗T1',       [P('IncreasedLife',1),S('FireResistance',1)]],
 ['C3  k=3  三抗 T≤3',               [S('FireResistance',3),S('ColdResistance',3),S('LightningResistance',3)]],
 ['C4  k=3  三抗 T≤2',               [S('FireResistance',2),S('ColdResistance',2),S('LightningResistance',2)]],
 ['C5  k=3  三抗 T1',                [S('FireResistance',1),S('ColdResistance',1),S('LightningResistance',1)]],
 ['C6  k=4  生命T≤3+三抗T≤3',        [P('IncreasedLife',3),S('FireResistance',3),S('ColdResistance',3),S('LightningResistance',3)]],
 ['C7  k=4  生命T≤2+三抗T≤2',        [P('IncreasedLife',2),S('FireResistance',2),S('ColdResistance',2),S('LightningResistance',2)]],
 ['C8  k=4  生命T1 +三抗T1',         [P('IncreasedLife',1),S('FireResistance',1),S('ColdResistance',1),S('LightningResistance',1)]],
 ['C9  k=5  生命+魔力+三抗 T≤3',     [P('IncreasedLife',3),P('IncreasedMana',3),S('FireResistance',3),S('ColdResistance',3),S('LightningResistance',3)]],
 ['C10 k=5  生命+魔力+三抗 T1',      [P('IncreasedLife',1),P('IncreasedMana',1),S('FireResistance',1),S('ColdResistance',1),S('LightningResistance',1)]],
 ['C11 k=6  满配 T≤3',  [P('IncreasedLife',3),P('IncreasedMana',3),P('PhysicalDamage',3),S('FireResistance',3),S('ColdResistance',3),S('LightningResistance',3)]],
 ['C12 k=6  满配 T≤2',  [P('IncreasedLife',2),P('IncreasedMana',2),P('PhysicalDamage',2),S('FireResistance',2),S('ColdResistance',2),S('LightningResistance',2)]],
 ['C13 k=6  满配 T1',   [P('IncreasedLife',1),P('IncreasedMana',1),P('PhysicalDamage',1),S('FireResistance',1),S('ColdResistance',1),S('LightningResistance',1)]],
];
if(process.argv[1].endsWith('run2.mjs')){
 console.log('Ring / ilvl=82 / 前缀100条13族 后缀100条17族 / 动作45个 / 改进策略迭代');
 console.log('─'.repeat(122));
 console.log('用例'.padEnd(28)+'状态数'.padStart(8)+'转移边'.padStart(10)+'建图ms'.padStart(8)+'外/内迭代'.padStart(12)+'求解ms'.padStart(8)+'内存MB'.padStart(8)+'期望成本(崇高石)'.padStart(16)+'  首步最优');
 console.log('─'.repeat(122));
 for(const [n,t] of CASES){
  const sv=new RingSolver(t,82); const r=sv.solveMPI();
  console.log(n.padEnd(28)+String(r.NS).padStart(8)+String(r.edges).padStart(10)+r.tBuild.toFixed(0).padStart(8)+
   `${r.outer}/${r.evalSweeps}`.padStart(12)+r.tSolve.toFixed(0).padStart(8)+r.mem.toFixed(1).padStart(8)+
   r.V0.toFixed(1).padStart(16)+'  '+sv.aname(sv.bestA[sv.startS]));
 }
 console.log('─'.repeat(122));
}
