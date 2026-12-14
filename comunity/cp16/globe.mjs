import {land} from './vectors.mjs';
// Orthographic projection, one sample per visible point. Longitude rotates with time.
export function paint(canvas){
 const c=canvas.getContext('2d'), pi=Math.PI, turn=2*pi, rad=pi/180;
 const side=Math.min(1440,Math.ceil(canvas.getBoundingClientRect().width*(window.devicePixelRatio||1)*1.25));
 canvas.width=canvas.height=side;c.scale(side/500,side/500);c.translate(250,250);
 const points=[];
 for(let i=0;i<land.length;i+=2)points.push([land[i]*rad/10,Math.sin(land[i+1]*rad/10),Math.cos(land[i+1]*rad/10)]);
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const start=performance.now();
 const fill=(x,y,r,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,turn);c.fill()};
 const halo=(x,y,r,col)=>{const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,'rgba(54,222,255,0)');fill(x,y,r,g)};
 let last=-100;
 function draw(ms){
  if(!canvas.isConnected)return;
  if(!reduced)requestAnimationFrame(draw);
  if(ms-last<56)return;last=ms;
  const time=(ms-start)/1000;
  c.clearRect(-250,-250,500,500);
  halo(0,0,246,'rgba(76,231,238,.40)');
  for(let i=0;i<185;i++){
   const x=246*Math.sin(35*i+1),y=244*Math.sin(71.66*i+2);
   if(x*x+y*y>58500)continue;
   fill(x,y,.45+Math.pow(Math.cos(i*16),6)*.92,'rgba(139,230,250,'+(.45+.32*Math.sin(i+time))+')');
  }
  c.save();c.rotate(-.24);
  c.shadowColor='#45f1f8';c.shadowBlur=side*.034;
  const g=c.createRadialGradient(-72,-84,5,18,15,197);
  for(const [p,color] of [[0,'#186582'],[.54,'#103751'],[.88,'#0e203c'],[1,'#28738d']])g.addColorStop(p,color);
  fill(0,0,171,g);
  c.shadowBlur=0;c.strokeStyle='#8debef';c.lineWidth=1.25;c.stroke();
  c.strokeStyle='rgba(120,223,249,.16)';c.lineWidth=.72;
  for(let i=-6;i<=6;i++){
   c.beginPath();c.ellipse(0,0,Math.abs(Math.sin(i*.24+time*.032))*171,171,0,0,turn);c.stroke();
   const y=Math.sin(i*.226)*171,w=Math.sqrt(171*171-y*y);
   c.beginPath();c.moveTo(-w,y);c.lineTo(w,y);c.stroke();
  }
  for(const [lon,y,r] of points){
   const a=lon+1.23+time*.038,z=Math.cos(a)*r;if(z<0)continue;
   fill(171*r*Math.sin(a),-171*y,.84+1.52*z,z>.45?'#89f6f1':'#53bbd0');
  }
  c.restore();
  for(const [i,ang] of [-.39,.51,-1.18].entries()){
   c.save();c.rotate(ang);c.beginPath();c.ellipse(0,0,235-i*9,64+i*21,0,-.42,pi+.51);c.strokeStyle=i===0?'#89eff8':'rgba(112,227,242,.52)';c.lineWidth=i===0?1.45:1;c.stroke();
   for(const v of [0,1]){
    const t=(time*.15+i+.46+v*1.67)%pi,x=(235-i*9)*Math.cos(t),y=(64+i*21)*Math.sin(t);
    halo(x,y,18,'#52dfe8');fill(x,y,3.8,'white');
   }
   c.restore();
  }
  for(const [x,y] of [[-123,-114],[136,-93],[45,96],[-52,36]]){
   halo(x,y,22,'#81ffff');fill(x,y,3,'white');c.fillStyle='rgba(212,255,254,.84)';c.fillRect(x-.65,y-10,1.3,20);c.fillRect(x-9,y-.65,18,1.3);
  }
 }
 draw(start);
}
