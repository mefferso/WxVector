const MiB=1024*1024;
export const PROFILES=Object.freeze({
 balanced:Object.freeze({ram:96*MiB,disk:128*MiB,hours:12,concurrency:1}),
 performance:Object.freeze({ram:192*MiB,disk:512*MiB,hours:24,concurrency:2}),
 maximum:Object.freeze({ram:256*MiB,disk:1024*MiB,hours:-1,concurrency:3}),
});
export const profileFor=name=>Object.hasOwn(PROFILES,name)?PROFILES[name]:PROFILES.performance;
export function frameCapacity(frame,budget){
 const geometry=frame.vertices.byteLength;
 const each=frame.values.byteLength+frame.pixels.byteLength+frame.table.byteLength;
 return Math.max(0,Math.floor((budget-geometry)/Math.max(1,each)));
}
