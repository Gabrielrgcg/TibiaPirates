export const NETS=Object.freeze({basic:Object.freeze({power:400,price:0}),reinforced:Object.freeze({power:1200,price:400}),superior:Object.freeze({power:3000,price:900})});
export const isExhausted=c=>c.stamina<=c.maxStamina*.25;
export function captureGate(c){
 if(c.hp<=0||c.summon||c.escapeAt!==undefined||['cargo','lost','dead'].includes(c.state))return 'Creature is not available.';
 if(c.forcePrototype&&c.breach?.phase==='leaping')return 'Wait for the animal to return to the water.';
 if(c.length>5&&!isExhausted(c)&&(c.forcePrototype||c.hp>c.maxHp*.3))return c.forcePrototype?'Exhaust to 25% stamina. Injury cannot replace exhaustion.':'Exhaust to 25% stamina or injure to 30% HP.';
 return null;
}
export function captureChance(c,nets){
 if(captureGate(c))return 0;
 const power=nets.slice(0,3).reduce((n,net,i)=>n+net.power*(i?.5:1),0);
 const fatigue=1-Math.max(0,Math.min(1,c.stamina/c.maxStamina)),injury=1-Math.max(0,Math.min(1,c.hp/c.maxHp));
 return Math.max(.05,Math.min(.95,power/c.maxForce*(.25+.5*fatigue+.25*injury)));
}
