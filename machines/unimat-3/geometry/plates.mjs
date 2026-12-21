// Original artwork, redrawn from the silver/black Austrian plate and the
// GeTeG 220 V motor. All lettering is baked into the GLB, including the dials.
import { createCanvas } from '@napi-rs/canvas';
import { tau } from '../../../tools/model-kit/model-kit.mjs';

// The same square-cut wordmark is moulded into the outside of the belt cover.
// Coordinates are in the plane of the lettering, +y down.
export const emco = [
  [[0,0,12,4],[0,4,4.5,23],[7.5,4,4.5,12],[4.5,12,3,4],[0,27,12,4],[7.5,20,4.5,7]],
  [[14,0,4.5,31],[18.5,1,4,4],[22,0,4.5,31],[26.5,1,4,4],[30,0,4.5,31]],
  [[37,0,12,4],[37,4,4.5,23],[44.5,4,4.5,7],[44.5,20,4.5,7],[37,27,12,4]],
  [[51,0,12,4],[51,4,4.5,23],[58.5,4,4.5,23],[51,27,12,4]],
].flat();

function artwork(w,h,scale,draw) {
  const canvas = createCanvas(w*scale,h*scale);
  const c = canvas.getContext('2d');
  c.scale(scale,scale);
  const rect = (x,y,w,h,ink) => {
    c.fillStyle = ink;
    c.fillRect(x,y,w,h);
  };
  // Align by ink bounds, independent of platform font metrics.
  function text(s,x,y,w,h,color,style='',stroke=0) {
    c.save();
    c.font = style + ' 100px Arial, Helvetica, sans-serif';
    const b = c.measureText(s);
    c.fillStyle = color;
    c.translate(x,y);
    c.scale(w/(b.actualBoundingBoxLeft+b.actualBoundingBoxRight), h/(b.actualBoundingBoxAscent+b.actualBoundingBoxDescent));
    c.fillText(s,b.actualBoundingBoxLeft,b.actualBoundingBoxAscent);
    if(stroke) {
      c.strokeStyle=color;
      c.lineWidth=stroke;
      c.strokeText(s,b.actualBoundingBoxLeft,b.actualBoundingBoxAscent);
    }
    c.restore();
  }
  function line(points,ink,width=1) {
    c.strokeStyle=ink;
    c.lineWidth=width;
    c.beginPath();
    for (const [x,y] of points) c.lineTo(x,y);
    c.stroke();
  }
  function logo(x,y,width,ink) {
    const k=width/63;
    for(const [a,b,u,v] of emco) rect(x+a*k,y+b*k,u*k,v*k,ink);
  }
  function rev(x,y,r,ink,weight=2) {
    c.save();
    c.translate(x,y);
    c.lineWidth=weight;
    c.strokeStyle=ink;
    c.beginPath();
    c.arc(0,0,r,-2.28,tau-2.5);
    c.stroke();
    c.beginPath();
    c.moveTo(-r*.08,-r*.82);
    c.lineTo(-r*.84,-r*1.33);
    c.lineTo(-r*.81,-r*.38);
    c.fillStyle=ink;
    c.fill();
    c.restore();
  }
  draw({c,rect,text,line,logo,rev});
  return canvas.toBuffer('image/png');
}

export const speedPlate = artwork(390,310,3,({rect,line,text,logo,rev})=>{
  const ink='#151419', foil='#d5d4cd';
  rect(0,0,390,310,foil);
  rect(0,0,390,20,ink);
  rect(0,289,390,21,ink);
  const column = [132,212,290];
  const table = [
    [null,'I','II'], ['BC·1','130','200'], ['BC·2','350','560'],
    ['AC·1','920','1500'], ['AC·2','2450','4000'],
  ];
  table.forEach((row,i)=>row.forEach((s,j)=>{
    if(!s) return;
    const x=column[j], y=40+i*30;
    rect(x,y,76,27,ink);
    const w=i ? (j===0?54:s.length*13) : j===1 ? 3.3 : 12;
    text(s,x+38-w/2,y+5,w,17,foil,'bold');
  }));
  rev(146,51,9,ink,2.2);
  line([[157,66],[163,38]],ink,2);
  text('min',168,49,30,13,ink,'bold');
  for(const [i,letter] of ['A','B','C'].entries()) {
    const y=[49,98,155][i];
    text(letter,13,y-7,13,14,ink,'bold');
    for(let x=29;x<126;x+=9) line([[x,y],[x+6,y]],ink,.8);
  }
  // Side elevations of the motor shaft A, countershaft B and spindle C.
  rect(34,42,30,14,ink);
  rect(46,28,10,42,ink);
  line([[63,49],[63,31],[98,31],[115,36],[115,62],[98,67],[63,67],[63,49]],ink,1.35);
  for(const x of [71,96]) line([[x,31],[x,67]],ink,1.5);
  rect(73,34,21,1,ink);
  rect(41,91,17,14,ink);
  rect(46,85,12,26,ink);
  rect(57,78,7,41,ink);
  line([[59,37],[63,37],[63,118],[59,118],[59,37]],ink,1.6);
  rect(39,134,5,46,ink);
  rect(45,138,11,34,ink);
  rect(55,144,5,22,ink);
  line([[38,178],[36,178],[36,90],[40,90],[40,178]],ink,1.5);
  for(const y of [152,158]) line([[59,y],[86,y]],ink,1.1);
  line([[86,138],[97,138],[97,131],[104,131],[104,138],[111,138],[111,144],[119,144],[119,152],[102,152],[102,158],[119,158],[119,166],[111,166],[111,172],[104,172],[104,179],[97,179],[97,172],[86,172],[86,138]],ink,1.15);
  line([[102,138],[102,172]],ink,1);
  text('1',38,187,7,13,ink);
  text('2',50,187,9,13,ink);
  rect(0,206,126,66,ink);
  logo(6,210,115,foil);
  text('unimat',132,222,201,49,ink,'italic bold');
  text('3',341,221,40,51,ink,'italic bold');
  text('Made in Austria',176,293,151,14,foil,'bold');
});

export const motorPlate = artwork(500,250,2,({rect,text,c})=>{
  const red='#a01d1a', foil='#cec8bf';
  const stamp=(...args)=>text(...args,red,'',2);
  rect(0,0,500,250,red);
  rect(113,8,378,33,foil);
  rect(113,50,378,33,foil);
  stamp('Typ',125,14,49,24);
  stamp('Ug 7750 - 2S',222,14,170,21);
  stamp('Nr.',125,56,40,20); // Serial field deliberately left unstamped.
  c.strokeStyle=foil;
  c.lineWidth=2;
  c.beginPath(); c.arc(58,48,37,0,tau); c.stroke();
  for(let i=-4;i<=4;i++){
    c.save();
    c.translate(58,48);
    c.rotate(i*.37);
    c.beginPath(); c.ellipse(0,-24,3.8,10,0,0,tau); c.fillStyle=foil; c.fill();
    c.restore();
  }
  text('GeTeG',26,51,64,15,foil,'bold');
  for(const [s,x,y,w] of [
    ['95 / 65 W',8,92,125],['S 3 : 80%',141,92,131],['5000 / 3000 / min',280,92,211],
    ['Aussetzbetrieb : 8 min EIN / 2 min AUS',8,131,483],
    ['Intermittent Duty : ON 8 min / OFF 2 min',8,170,483],
    ['220 V~ 50 Hz(c/s)',8,209,222],['Made in Germany',238,209,253],
  ]) {
    rect(x,y,w,32,foil);
    stamp(s,x+8,y+6,w-16,21);
  }
});

export const feedPlate = artwork(300,270,3,({rect,text,rev,logo,line,c})=>{
  const ivory='#e3dfcf', black='#201f21';
  rect(0,0,300,270,black);
  logo(53,128,63,ivory);
  text('0,02 mm',192,125,68,19,ivory);
  line([[261,144],[266,122]],ivory,2);
  rev(278,132,10,ivory);
  line([[152,80],[178,80]],ivory,8);
  c.beginPath(); c.moveTo(172,65); c.lineTo(188,80); c.lineTo(172,95); c.fillStyle=ivory; c.fill();
  for (const [x,y] of [[194,48],[121,142]]) {
    for(const dy of [0,62]) line([[x+24,y+dy],[x+68,y+dy]],ivory,2.5);
    line([[x,y],[x+24,y],[x+24,y+62],[x,y+62],[x,y]],ivory,2);
    for(let i=1;i<6;i++) line([[x+2,y+i*10],[x+22,y+i*10-9]],ivory,2);
    for(const dy of [20,42]) line([[x+24,y+dy],[x+65,y+dy]],ivory,2.5);
    line([[x+64,y-5],[x+64,y+68]],ivory,2.5);
  }
});

// The numbered skirts have 50 divisions per revolution and five labelled
// tenths pairs. The tailstock feed turns the opposite way.
export function dial(reverse) {
  return artwork(1000,174,1,({rect,text})=>{
    rect(0,0,1000,174,'#232225');
    for(let i=0;i<50;i++){
      const x=i*20, ink='#eeeada';
      const h=i%10===0?70:i%5===0?48:29;
      rect(x-2,0,4,h,ink);
      if(!i) rect(998,0,2,h,ink);
      if(i%10) continue;
      const n=reverse?(50-i)%50:i;
      for(const j of i?[x]:[0,1000]){
        const w=n?111:40;
        text(n?'0.'+n/5:'0',j-w/2,79,w,60,ink);
      }
    }
  });
}
