const {Game}=require(__dirname + '/../server/game.js');
const {botAction}=require(__dirname + '/../server/bot.js');
const reasons={};let steps=0;let rounds=0;
for(let n=0;n<200;n++){
  const g=new Game([1,2,3,4].map(i=>({id:'p'+i,name:'P'+i,color:'#fff'})));
  let k=0;
  while(g.phase!=='gameover'&&k<5000){const p=g.cur();const a=botAction(g,p);g.act(p.id,a);g.flush();k++;
    if(g.players.some(x=>x.cash<0)) throw new Error('neg cash');
    if(!g.cur().alive && g.phase!=='gameover') throw new Error('dead cur');}
  if(k>=5000) throw new Error('stuck '+g.phase);
  steps+=k; rounds+=g.round; const r=g.winReason.split(' ')[0]; reasons[r]=(reasons[r]||0)+1;
}
console.log(reasons, 'avg actions', steps/200, 'avg rounds', rounds/200);
