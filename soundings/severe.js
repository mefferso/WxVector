// Thompson et al. 2003 (fixed), 2007 (effective layer), 2012 (effective STP).
// Inputs use J/kg, m, m/s and m²/s². Missing remains NaN, not zero.
const ok=(...x)=>x.every(Number.isFinite);
const clip=(x,a,b)=>Math.max(a,Math.min(b,x));
export function fixedSTP(cape,lcl,srh,shear){
 if(!ok(cape,lcl,srh,shear)||cape<0||lcl<0||shear<0)return NaN;
 return Math.max(0,cape/1500*clip((2000-lcl)/1000,0,1)*srh/150*(shear<12.5?0:Math.min(shear,30)/20));
}
export function effectiveSTP(cape,srh,shear,lcl,cin,hasLayer){
 if(!hasLayer||!ok(cape,srh,shear,lcl,cin)||cape<0||lcl<0||shear<0||cin>0)return NaN;
 return Math.max(0,cape/1500*srh/150*(shear<12.5?0:Math.min(shear,30)/20)*clip((2000-lcl)/1000,0,1)*clip((cin+200)/150,0,1));
}
export function scp(cape,srh,shear,hasLayer){
 if(!hasLayer||!ok(cape,srh,shear)||cape<0||shear<0)return NaN;
 return cape/1000*srh/50*(shear<10?0:Math.min(shear,20)/20);
}
export const fixedFromFields=(cape,lcl,srh,u,v)=>ok(cape,lcl,srh,u,v)?fixedSTP(cape,lcl,srh,Math.hypot(u,v)):NaN;
