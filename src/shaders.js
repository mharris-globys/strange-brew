/* Every shader. A body of oil is one quad: its outline is a smooth union of circles and necked links, solved per pixel,
   and the glass, colour sheets, rim and glints are all worked out from that one distance. No textures are loaded: the
   noise tile is drawn once at start. World units: the screen always has an area of 4, whatever its shape. */
(function () {
  const HEAD = '#version 300 es\nprecision highp float;precision highp int;\n';

  const VS_FULL =
    HEAD +
    'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}';

  /* r: soft noise, g: packed domes (billows), b: a second soft noise, a: scattered specks. Tiles both ways. */
  const FS_NOISE =
    HEAD +
    String.raw`
out vec4 o;uniform float uSize;
vec2 h2(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float vn(vec2 p,float n,float sd){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
 float a=h2(mod(i,n)+sd).x,b=h2(mod(i+vec2(1,0),n)+sd).x,c=h2(mod(i+vec2(0,1),n)+sd).x,d=h2(mod(i+vec2(1,1),n)+sd).x;return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);}
float fbm(vec2 u,float n,float sd){float s=0.,a=.56;for(int i=0;i<5;i++){s+=a*vn(u*n,n,sd);n*=2.;a*=.44;sd+=17.;}return s;}
float dome(vec2 u,float n,float sd){vec2 p=u*n,i=floor(p);float m=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 c=i+vec2(x,y),r=h2(mod(c,n)+sd);
 float R=.62+.38*r.x,d=length(c+.15+.7*r-p)/R;m=max(m,sqrt(max(0.,1.-d*d))*R);}return m;}
float specks(vec2 u,float n,float sd){vec2 p=u*n,i=floor(p);float m=0.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 c=i+vec2(x,y),r=h2(mod(c,n)+sd),q=h2(mod(c,n)+sd+71.);
 float R=.05+.13*q.x*q.x*q.x,d=length(c+r-p);m=max(m,(q.y>.45?1.:0.)*smoothstep(R,R*.35,d)*(.35+.65*q.x));}return m;}
void main(){vec2 u=gl_FragCoord.xy/uSize;o=vec4(fbm(u,4.,3.),.72*dome(u,9.,11.)+.28*dome(u,22.,29.),fbm(u,5.,57.),specks(u,72.,91.));}`;

  const VS_BODY =
    HEAD +
    String.raw`
uniform vec4 uBox;uniform vec2 uHalf;out vec2 vP;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);vP=mix(uBox.xy,uBox.zw,c);gl_Position=vec4(vP/uHalf,0.,1.);}`;

  const COMMON = String.raw`
uniform sampler2D uNoise,uRamp;uniform vec4 uS;uniform vec2 uT;uniform float uDay;
/* how much of each other material: lamp wax, cells, dye, chrome | black fluid, film */
uniform vec4 uW;uniform vec2 uX;
uniform vec4 uF[3];uniform vec2 uFw[3];
/* the magnets under the black fluid, fixed in the scene and not to any blob: place, reach, strength */
uniform vec4 uMg[2];
float field(vec2 c){float a=0.;for(int i=0;i<3;i++){if(uF[i].w<=0.)continue;float x=length(c-uF[i].xy)-uF[i].z,g=x/uFw[i].x;a+=uF[i].w*exp(-g*g)*(uFw[i].y>0.?.52+.48*cos(x*uFw[i].y):1.);}return clamp(a,0.,1.);}
/* a film on water: its thickness in nanometres, and the colour that thickness reflects */
float thick(vec2 p,vec2 fd){float t=uS.y;vec2 q=(p+fd)*1.25+vec2(3.1,-1.7)+vec2(t*.012,-t*.009),w=q;float f=1.;
 for(int i=0;i<5;i++){w=mat2(.80,.60,-.60,.80)*w;w+=vec2(sin(w.y*f*1.15+t*.031+float(i)*1.7),cos(w.x*f*1.05-t*.027+float(i)*2.3))*.80/f;f*=1.46;}
 float a=.5+.25*(sin(w.x*.9+.6)+sin(w.y*.8+1.9)),b=.5+.5*sin(q.x*.55-q.y*.75+w.x*.35);
 return (170.+980.*(.5+.5*sin(7.5*(a*.62+b*.38)+.35*sin(w.x*.7+w.y*1.3)+t*.02))+110.*b)*(1.-.90*field(p));}
vec3 film(float h){vec3 c=sin(3.14159*h/vec3(640.,535.,445.));c*=c;c=mix(vec3(.46),c,.42+.58*exp(-h/2100.));return max(mix(vec3(dot(c,vec3(.33))),c,1.18),0.);}
vec3 water(vec2 p){float n=texture(uNoise,p*vec2(.16,.30)+vec2(uS.y*.004,uS.y*.003)).r;return mix(vec3(.012,.026,.040)+vec3(.02,.045,.06)*n,vec3(.80,.85,.875)+.07*n,uDay);}
vec3 sheen(float h,vec2 p){vec3 w=water(p),c=film(h);return mix(w*.6+pow(c,vec3(1.15))*(.68+.10*p.y),mix(vec3(.97),c,.62),uDay);}
float top(vec3 c){return max(c.r,max(c.g,c.b));}
/* uS: world size of a pixel, oil time, ramp rows; uT: ramp blend, glass weight of the theme */
float satOf(vec3 c){float h=max(c.r,max(c.g,c.b));return h>1e-4?1.-min(c.r,min(c.g,c.b))/h:0.;}
/* two themes blended channel by channel go grey half way, so the blend gets its saturation back */
vec3 ramp(float s){vec3 a=textureLod(uRamp,vec2(s,uS.z),0.).rgb;if(uT.x<=0.)return a;vec3 b=textureLod(uRamp,vec2(s,uS.w),0.).rgb;if(uT.x>=1.)return b;vec3 c=mix(a,b,uT.x);float h=max(c.r,max(c.g,c.b)),l=min(c.r,min(c.g,c.b)),w=mix(satOf(a),satOf(b),uT.x);return mix(vec3(h),h*(1.-w*(h-c)/max(h-l,.02)),step(.001,h-l));}
vec3 show(vec3 c){c=max(c,0.);c=c/(1.+.08*c);return pow(min(c,1.),vec3(.52));}
vec3 deep(vec3 c,float k){return pow(c+1e-4,vec3(1.+k));}
/* what chrome sees: floor, horizon, two soft lamps, and slow coloured panels */
vec3 envc(vec3 r,vec2 p,float s){float t=uS.y,h=r.y+.16*r.x+.05*sin(r.x*3.+p.x*1.7);
 vec3 k=mix(vec3(.10,.11,.13),vec3(.50,.53,.58),smoothstep(-1.,-.10,h));k=mix(k,vec3(.07,.08,.105),smoothstep(.03,.17,h));k=mix(k,vec3(.86,.89,.94),smoothstep(.24,.62,h));k=mix(k,vec3(.42,.46,.54),smoothstep(.66,1.,h));
 float a=atan(r.y,r.x)*.159155,b=length(r.xy);vec3 c=show(ramp(s+a*.45+t*.010+p.x*.12)),c2=show(ramp(s+.42-a*.4+p.y*.15-t*.008));
 float w=smoothstep(.35,.80,b)*(1.-smoothstep(.88,1.,b));k=mix(k,k*.35+c*.80,w*.62*smoothstep(-.35,.7,sin(a*12.566+t*.08+p.x*1.3)));k=mix(k,k*.6+c2*.42,.55*smoothstep(-.12,-.75,h));
 k+=.30*smoothstep(.30,.10,length(r.xy-vec2(-.50,.58)));return min(mix(k,k*.86+.14,uDay),vec3(1.));}
float band(float x,float a,float b,float w){return smoothstep(a-w,a,x)*(1.-smoothstep(b,b+w,x));}
`;

  /* ---- the oil inside: a coarse incompressible flow, pushed by the bodies and by jets. It does not carry colour itself. It
     carries where each point's colour came from, plus a hue and an opacity shift, so the pattern folds and streaks like
     oil while every edge is still worked out at full resolution. ---- */
  const VS_DRIVE =
    HEAD +
    String.raw`
layout(location=0)in vec4 aP;layout(location=1)in vec4 aQ;uniform vec2 uHalf;out vec2 vC;flat out vec2 vV;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vC=c*1.35;vV=aQ.xy;gl_Position=vec4((aP.xy+vC*(aP.z+.012))/uHalf,0.,1.);}`;
  const FS_DRIVE =
    HEAD +
    String.raw`
in vec2 vC;flat in vec2 vV;out vec4 o;void main(){float l=length(vC),w=smoothstep(1.35,.95,l);o=vec4(vV*w,w,smoothstep(1.02,.55,l)*w);}`;
  const FLOW = String.raw`
uniform vec2 uHalf,uR;uniform float uDt;uniform vec4 uJ[24];uniform vec4 uH[12];uniform int uNJ;out vec4 o;
/* uJ: place, size | push and spin; uH: hue, opacity, how fast they mix in */
`;
  const FS_VEL =
    HEAD +
    FLOW +
    String.raw`
uniform sampler2D uV,uG,uNoise;uniform float uTm,uAmp;
void main(){vec2 uv=gl_FragCoord.xy*uR,p=(uv*2.-1.)*uHalf;vec4 g=texture(uG,uv);vec2 ub=g.xy/max(g.z,.001);float in_=min(g.z,1.),core=min(g.w,1.);
 vec2 v=texture(uV,uv).xy;v=texture(uV,uv-v*uDt/(2.*uHalf)).xy;
 vec2 q=p*.85+vec2(uTm*.011,-uTm*.008);float e=.02,n0=textureLod(uNoise,q-vec2(e,0),4.).r,n1=textureLod(uNoise,q+vec2(e,0),4.).r,n2=textureLod(uNoise,q-vec2(0,e),4.).r,n3=textureLod(uNoise,q+vec2(0,e),4.).r;
 v+=uDt*uAmp*core*vec2(n3-n2,n0-n1)/(2.*e);
 for(int i=0;i<uNJ;i++){vec4 a=uJ[i*2],b=uJ[i*2+1];vec2 d=(p-a.xy)/a.z;v+=uDt*exp(-dot(d,d))*(b.xy+b.z*vec2(-d.y,d.x))*2.;}
 v=mix(v,ub*in_,1.-exp(-uDt*mix(5.,mix(12.,.9,core),in_)));o=vec4(clamp(v,-3.,3.),0.,1.);}`;
  const FS_DIV =
    HEAD +
    String.raw`
uniform sampler2D uV;uniform vec2 uR;out vec4 o;void main(){vec2 u=gl_FragCoord.xy*uR;o=vec4(.5*(texture(uV,u+vec2(uR.x,0)).x-texture(uV,u-vec2(uR.x,0)).x+texture(uV,u+vec2(0,uR.y)).y-texture(uV,u-vec2(0,uR.y)).y),0.,0.,1.);}`;
  const FS_PRES =
    HEAD +
    String.raw`
uniform sampler2D uV,uG;uniform vec2 uR;out vec4 o;void main(){vec2 u=gl_FragCoord.xy*uR;o=vec4((texture(uV,u+vec2(uR.x,0)).x+texture(uV,u-vec2(uR.x,0)).x+texture(uV,u+vec2(0,uR.y)).x+texture(uV,u-vec2(0,uR.y)).x-texture(uG,u).x)*.25,0.,0.,1.);}`;
  const FS_PROJ =
    HEAD +
    String.raw`
uniform sampler2D uV,uG;uniform vec2 uR;out vec4 o;void main(){vec2 u=gl_FragCoord.xy*uR;o=vec4(texture(uV,u).xy-.5*vec2(texture(uG,u+vec2(uR.x,0)).x-texture(uG,u-vec2(uR.x,0)).x,texture(uG,u+vec2(0,uR.y)).x-texture(uG,u-vec2(0,uR.y)).x),0.,1.);}`;
  const FS_DYE =
    HEAD +
    FLOW +
    String.raw`
uniform sampler2D uV,uG,uD;uniform float uFm;
void main(){vec2 uv=gl_FragCoord.xy*uR,p=(uv*2.-1.)*uHalf;vec4 g=texture(uG,uv);vec2 ub=g.xy/max(g.z,.001),v=texture(uV,uv).xy;float in_=mix(smoothstep(.0,.6,g.z),1.,uFm);ub*=1.-uFm;
 vec4 D=texture(uD,uv-v*uDt/(2.*uHalf));D.xy-=(v-ub)*uDt*in_;
 for(int i=0;i<uNJ;i++){vec4 a=uJ[i*2],h=uH[i];if(h.z<=0.)continue;vec2 d=(p-a.xy)/a.z;D.zw=mix(D.zw,h.xy,1.-exp(-uDt*h.z*exp(-dot(d,d)*1.6)));}
 D*=exp(-uDt*mix(vec4(2.),vec4(.05,.05,.07,.35),in_));D.xy*=min(1.,.5/max(length(D.xy),1e-4));o=D;}`;

  const FS_BODY =
    HEAD +
    COMMON +
    String.raw`
in vec2 vP;out vec4 o;
uniform vec4 uL[56];uniform float uG;uniform vec4 uK[28];uniform ivec2 uKI[14];uniform vec4 uD[8];uniform vec4 uC[4];uniform vec4 uIn,uJn;uniform sampler2D uFlow,uPrev;uniform vec2 uHalf;uniform float uFl;uniform ivec4 uN;uniform vec4 uB;
/* uG: how clean the oil is, 1 for fresh foam: smooth colour, no marbling. uL: x y r hue | texture offset, opacity, core | strain, where the spikes' lattice sits | ripple of the outline, three and four times round; uK: ends | radii at the ends and the middle; uB: tightness, first group, merge, billow */
/* spikes of a magnetic fluid. uF: centre of a train of rings, radius of the front, strength; uFw: width, rows per unit */

/* what the magnets do at a place in the scene: xy the way and how far a spike there leans, away from the poles; z how high it stands.
   Upright over a pole, longest half way out, gone beyond the reach. The blob a spike stands on has no say in it */
vec3 magnet(vec2 c){vec3 o=vec3(0.);for(int i=0;i<2;i++){vec2 r=(c-uMg[i].xy)/uMg[i].z;float l=dot(r,r);o+=uMg[i].w*vec3(r/(sqrt(l+.12)*(1.+l)),1.-smoothstep(.40,1.,sqrt(l)));}return o;}
/* leaning cones on a hexagonal lattice that goes with the fluid: xyz normal, w height; sd how far outside the nearest one */
vec4 spikes(vec2 p,vec2 of,float d,vec2 g,float R,out float sd,out float am){
 const float H=.088,B=.047;vec2 u=p+of-magnet(p).xy*.06,ax=vec2(u.x-u.y*.57735,u.y*1.154701)/H,b=floor(ax+.5);vec4 best=vec4(0.,0.,1.,-1.);sd=1.;am=0.;
 for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){if(i==j&&i!=0)continue;vec2 h=b+vec2(i,j),c=vec2(h.x+h.y*.5,h.y*.866025)*H-of,q=p-c;float dc=length(g*max(d+R,.02)-q)-R;vec3 mg=magnet(c);float s=clamp(max(field(c),mg.z),0.,1.)*smoothstep(-.002,-.036,dc);if(s<.004)continue;
  vec2 v=mg.xy*.17*s;v*=min(1.,.13/max(length(v),1e-4));float r=B*(.75*smoothstep(0.,.30,s)+.25*s),A=dot(v,v)-r*r,Bq=r*r-dot(q,v),C=dot(q,q)-r*r;
  float V=max(length(v),1e-4),kr=min(r/V,.995),t0=clamp((dot(q,v)/V-abs(q.x*v.y-q.y*v.x)/V*kr/sqrt(1.-kr*kr))/V,0.,1.);if(r>=V)t0=0.;float se=length(q-v*t0)-r*(1.-t0);sd=min(sd,se);
  float D=Bq*Bq-A*C;if(D<0.)continue;float t=abs(A)<1e-7?-C/(2.*Bq):(-Bq+sqrt(D))/A;if(t<0.||t>1.)continue;
  float z=t*s;if(z>best.w){vec2 m=(q-v*t)/max(r*(1.-t),1e-4);float cv=clamp(-se/(uS.x*1.4),0.,1.);best=vec4(mix(best.xy,m,cv),0.,mix(max(best.w,0.),z,cv));am=mix(am,s,cv);}}
 return best;}
float sheet(float a,float w){return smoothstep(0.,w,a)*exp(-max(a,0.)*11.);}
void main(){
 vec2 p=vP;float k=uB.x,kc=k*.40;int n0=int(uB.y);
 /* colour is looked up where the flow says this oil came from; the outline never is */
 vec4 fd=uFl>0.?texture(uFlow,p/uHalf*.5+.5)*uFl:vec4(0.);fd.xy*=min(1.,min(uJn.w,60./k)/max(length(fd.xy),1e-5));vec2 pc=p+fd.xy;
 float nu=9.;vec4 A0=vec4(0),A1=vec4(0),C0=vec4(0),C1=vec4(0);vec2 U0=vec2(0),U1=vec2(0),W0=vec2(0),W1=vec2(0);
 for(int i=0;i<uN.x;i++){
  vec4 a=uL[i*4],b=uL[i*4+1],M=uL[i*4+3];vec2 e=uL[i*4+2].xy,la=uL[i*4+2].zw,q=p-a.xy;
  vec2 m=vec2(q.x*(1.-e.x)-q.y*e.y,q.y*(1.+e.x)-q.x*e.y);if(uW.y>0.)nu=min(nu,length(q-a.z*M.xy*1.6)/(a.z*.31));float l=length(m)+1e-5,d=l-a.z;vec2 z=m/max(l,a.z),z2=vec2(z.x*z.x-z.y*z.y,2.*z.x*z.y),z3=vec2(z2.x*z.x-z2.y*z.y,z2.x*z.y+z2.y*z.x),z4=vec2(z2.x*z2.x-z2.y*z2.y,2.*z2.x*z2.y);m/=l;
  float tw=3.*(M.y*z3.x-M.x*z3.y)+4.*(M.w*z4.x-M.z*z4.y),nm=inversesqrt(1.+tw*tw);d=(d-a.z*(dot(M.xy,z3)+dot(M.zw,z4)))*nm;m=(m-vec2(-m.y,m.x)*tw)*nm;
  vec2 g=vec2(m.x*(1.-e.x)-m.y*e.y,m.y*(1.+e.x)-m.x*e.y);
  float w=exp(-k*d),c=exp(-kc*(length(pc-a.xy)-a.z));
  vec4 x=w*vec4(1.,g,a.z),y=c*vec4(1.,a.w,b.z,b.w);vec2 u=c*(pc+b.xy);la*=c;
  if(n0>0&&i>=n0){A1+=x;C1+=y;U1+=u;W1+=la;}else{A0+=x;C0+=y;U0+=u;W0+=la;}
 }
 for(int i=0;i<uN.y;i++){
  vec4 a=uK[i*2],r=uK[i*2+1];ivec2 id=uKI[i];vec2 ba=a.zw-a.xy,q=p-a.xy;float t=clamp(dot(q,ba)/max(dot(ba,ba),1e-6),0.,1.);
  q-=ba*t;float l=length(q)+1e-5,h=r.w>.5?t*(2.-t):4.*t*(1.-t),R=mix(r.x,r.y,t)*(1.-h)+r.z*h,d=l-R;
  float w=exp(-k*d),tc=clamp(dot(pc-a.xy,ba)/max(dot(ba,ba),1e-6),0.,1.),c=exp(-kc*(length(pc-a.xy-ba*tc)-R));vec4 la=uL[id.x*4],lb=uL[id.y*4],ma=uL[id.x*4+1],mb=uL[id.y*4+1];float f=smoothstep(.1,.9,tc);
  vec4 x=w*vec4(1.,q/l,max(R,.004)),y=c*vec4(1.,mix(la.w,lb.w,f),mix(ma.z,mb.z,f),mix(ma.w,mb.w,f));vec2 mo=mix(ma.xy,mb.xy,f),u=c*(pc+mo),lt=c*mix(uL[id.x*4+2].zw,uL[id.y*4+2].zw,f);
  if(n0>0&&id.x>=n0){A1+=x;C1+=y;U1+=u;W1+=lt;}else{A0+=x;C0+=y;U0+=u;W0+=lt;}
 }
 float d=-log(max(A0.x,1e-30))/k,seam=0.;vec2 g=A0.yz/max(A0.x,1e-30);float R=A0.w/max(A0.x,1e-30);vec4 C=C0;vec2 U=U0,Lt=W0;
 if(n0>0){
  float d1=-log(max(A1.x,1e-30))/k,kk=mix(260.,k,uB.z),dm=min(d,d1),x0=exp(-kk*(d-dm)),x1=exp(-kk*(d1-dm)),s=x0+x1;
  seam=(1.-uB.z)*exp(-abs(d-d1)*150.);g=(g*x0+A1.yz/max(A1.x,1e-30)*x1)/s;R=(R*x0+A1.w/max(A1.x,1e-30)*x1)/s;
  float cs=max(C0.x+C1.x,1e-30),a0=mix(x0/s,C0.x/cs,uB.z),a1=1.-a0;
  C=C0/max(C0.x,1e-30)*a0+C1/max(C1.x,1e-30)*a1;U=U0/max(C0.x,1e-30)*a0+U1/max(C1.x,1e-30)*a1;Lt=W0/max(C0.x,1e-30)*a0+W1/max(C1.x,1e-30)*a1;
  d=dm-log(s)/kk;
 }
 vec2 uv=U/max(C.x,1e-30),lat=Lt/max(C.x,1e-30);C/=max(C.x,1e-30);
 /* a neighbour pressing in, and a clean cut */
 for(int i=0;i<uN.z;i++){vec4 c=uD[i];vec2 q=p-c.xy;float l=length(q)+1e-5,e=c.z-l,h=clamp(.5+.5*(e-d)/c.w,0.,1.);float hg=clamp(.5+.5*(e-d)/(c.w+1.3*max(-d,0.)),0.,1.);d=mix(d,e,h)+c.w*h*(1.-h);g=mix(g,-q/l,hg*hg*(3.-2.*hg));}
 for(int i=0;i<uN.w;i++){vec4 c=uC[i*2],m=uC[i*2+1];vec2 x=p-c.zw,b=m.y*x+c.xy;float lb=length(b),ax=dot(x,c.xy),e=(m.y*dot(x,x)+2.*ax)/(lb+1.)-m.z*smoothstep(.80,1.5,-ax*m.y),h=clamp(.5+.5*(e-d)/m.x,0.,1.);float hg=clamp(.5+.5*(e-d)/(m.x+1.3*max(-d,0.)),0.,1.);d=mix(d,e,h)+m.x*h*(1.-h);g=mix(g,b/max(lb,1e-4),hg*hg*(3.-2.*hg));}
 float rough=uB.w,puff=0.;vec2 pg=vec2(0);
 if(rough>.002){
  vec2 b=uv*.40+vec2(.13,.41);float e=.008;puff=texture(uNoise,b).g;pg=vec2(texture(uNoise,b+vec2(e,0)).g-puff,texture(uNoise,b+vec2(0,e)).g-puff)/e;
  d-=rough*(puff-.42)*.22;
 }
 float px=uS.x,al=clamp(.5-d/(px*1.35*clamp(length(g),.8,1.6)),0.,1.);
 /* nothing out here can be seen; everything that can goes the whole way, so that noise lookups on the edge stay clean */
 vec4 fsp=vec4(0.,0.,1.,-1.);float ssd=1.,sam=0.;if(uX.x>0.&&d<.12)fsp=spikes(p,lat,d,g/max(length(g),.05),R,ssd,sam);
 if(d>.05+.05*uX.y&&ssd>.01)discard;
 float s=C.y+fd.z,op=C.z+fd.w,core=C.w;
 vec3 aura=show(ramp(s))*exp(-max(d,0.)*48.)*(.05+.13*op)*(1.-smoothstep(.02,.05,d));
 float q=clamp(-d/max(R,.004),0.,1.),e=1.-q;
 vec2 gn=g/max(length(g),.05);vec3 N=vec3(g*e,0.);if(rough>.002)N.xy=mix(N.xy,-pg*.26+gn*e*.7,smoothstep(0.,.8,rough));
 float wet=1.-smoothstep(.0,.85,rough),nl=min(length(N.xy),.995);N.xy*=nl/max(length(N.xy),1e-5);N.z=sqrt(1.-nl*nl);
 float tm=uS.y,small=smoothstep(.02,.12,R);
 vec4 w0=texture(uNoise,uv*.21+vec2(tm*.0035,-tm*.0022));vec2 wv=w0.rb-.5;
 vec2 ru=uv-N.xy*(.05+.30*R)*(1.-N.z);
 float f1=texture(uNoise,ru*.30+wv*.34+vec2(-tm*.006,tm*.004)).r,f2=texture(uNoise,ru*.41-wv*.42+vec2(.37+tm*.005,.11)).b;f1=mix(f1,.5+(f1-.5)*.3,uG);f2=mix(f2,.485+(f2-.5)*.3,uG);
 /* new oil inside: a ball with its own edge, or a front of colour passing through */
 float inr=0.,ie=0.;
 if(uIn.z>0.){float di=length(p+fd.xy*.8-uIn.xy)-uIn.z+(f1-.5)*uJn.z;float jw=max(uJn.y,.10*length(fd.xy)+.022*uW.z);inr=smoothstep(jw,-jw,di);ie=exp(-abs(di)*70.)*step(0.,uJn.x);s=mix(s,uIn.w,inr);if(uJn.x>=0.){op=mix(op,uJn.x,inr);core=mix(core,.7,inr);}}
 /* opaque oil clears along the flow, so its edge stays crisp while it goes */
 float on=smoothstep(-.10,.10,op*1.5-.25-(f1*.62+w0.b*.38)+.0),aa=.006+px*1.6;
 float ang=texture(uNoise,gn*.23+uv*.05).r,fine=texture(uNoise,ru*1.05+wv*.5+.61).r;
 float er=e+(ang-.5)*.16+(f1-.5)*.10; /* the rim's own unevenness */
 vec2 key=vec2(-.53,.85);float side=dot(g,vec2(.80,-.60)),hs=s+.10*side*e;
 vec3 c0=ramp(hs+(f1-.5)*.34),c1=ramp(hs+.12+(f2-.5)*.30),c2=ramp(hs-.15+(f1-.5)*.2);
 /* glass: black inside, lit where it bends the light: crescents, crisp sheets, threads and specks */
 float s1=sheet(f1-.52,aa),s2=sheet(f2-.535,aa),s3=sheet(.43-f1,aa),lit=smoothstep(.40,.62,w0.r+side*.10);
 vec3 G=deep(c0,.9)*(.02+.10*lit);
 G+=c0*smoothstep(.22,.95,e)*(.14+1.55*smoothstep(-.1,1.,side)*smoothstep(.40,.58,f2)+1.05*smoothstep(.1,1.,-side)*smoothstep(.42,.56,f1));
 G+=c1*s1*(.25+1.7*e)*uT.y+c0*s2*(.55+1.1*e)*uT.y+c2*s3*(.12+1.5*e)*uT.y;
 G+=uG*(c0*(.05+.75*smoothstep(.05,.85,e))+c1*.25*smoothstep(.5,.95,e));
 float web=(1.-uG)*((1.-smoothstep(.0,.020+px,abs(f2-.500)))*.6+(1.-smoothstep(.0,.014+px,abs(fine-.5)))*.5*smoothstep(.45,.62,f1));
 G+=(c1+.12)*web*smoothstep(.15,.8,e)*.9*small;
 G*=mix(mix(.42,1.45,smoothstep(.36,.58,fine*.5+w0.b*.5)),1.12,uG);
 G+=c1*smoothstep(.90,.985,e)*(.15+2.2*smoothstep(.44,.60,ang));
 G*=1.-.62*band(er,.83,.89,.05)*smoothstep(.44,.60,1.-ang);
 vec4 q1=texture(uNoise,ru*.85+.2),q2=texture(uNoise,ru*2.1+.7);float sp=q1.a*q1.a+.7*q2.a*q2.a;G+=(c1*1.2+.45)*sp*small*(.15+.85*smoothstep(.40,.58,f2+.12*e))*(1.-smoothstep(.62,.85,e))*.9;
 vec3 own=mix(mix(c0,c1,smoothstep(.505,.545,f1)),c2,smoothstep(.445,.405,f1));own=mix(own,c0,.6*smoothstep(.525,.56,f2));
 /* opaque: glows, and deepens toward its middle instead of greying */
 float dp=smoothstep(.05,.90,e);vec3 hue=own;
 vec3 P=mix(deep(hue,2.2*core)*mix(1.25,.34,core),hue*1.55,mix(1.-core*.0,1.,dp)*dp+(1.-core)*(1.-dp)*.55);
 /* even full oil is not one flat colour: streaks of its neighbours on the ramp, and thin dark folds */
 P=mix(P,c1*mix(.5,1.5,dp),.5*smoothstep(.52,.62,f2+(fine-.5)*.25));P*=mix(mix(.38,1.12,smoothstep(.36,.52,fine*.45+f1*.55)),1.,uG);P*=.88+.24*f2;P+=ramp(s-.07)*smoothstep(.80,1.,e)*.35;P+=(c1+.2)*sp*.10*small;
 if(rough>.002){float cr=smoothstep(.12,.80,puff),nd=clamp(dot(N,normalize(vec3(-.45,.7,.6))),0.,1.);vec3 h=own;vec3 I=deep(h,.9*(1.-cr))*(.22+1.25*mix(.45,1.,cr)*(.25+1.0*nd))+ramp(s-.08)*pow(nd,4.)*.45;float dens=smoothstep(0.,.16,-d+.05*(puff-.5));I*=mix(.40,1.05,dens)*mix(.30,1.25,smoothstep(.36,.60,f1*.6+fine*.4));I=mix(I,deep(c1,.9*(1.-dens)+.7*(1.-nd))*(.35+nd)*(.55+.55*dens),.55*smoothstep(.52,.62,f2));P=mix(P,I,1.-wet);}
 vec3 c=mix(G,P,on*mix(.93,.86,wet));
 c+=ramp(s+.05)*ie*.55*(1.-on*.5);
 /* light from upper left, a softer one lower right: thin, broken arcs */
 float brk=smoothstep(.44,.52,ang),br2=smoothstep(.47,.53,texture(uNoise,gn*.52+uv*.09+.4).b),l1=dot(gn,key),l2=dot(gn,vec2(.74,-.67)),W=0.;
 float sm=wet*wet,th=.012+px/max(R,.01);
 float t1=smoothstep(.62,.97,l1),t2=smoothstep(.70,.97,l2);
 W+=band(er,.785-.030*t1,.785+.018*t1,th)*t1*(.35+.65*br2)*1.7;
 W+=band(er,.865,.872,th)*smoothstep(.35,.9,l1)*brk*1.0;
 W+=band(e,.945,.955,th)*smoothstep(-.1,.7,l1)*br2*brk*.9;
 W+=band(er,.835-.012*t2,.835+.014*t2,th)*t2*brk*1.1+band(e,.935,.945,th)*smoothstep(.3,.9,l2)*(1.-br2)*.7;
 W+=band(er,.57,.61,th*2.)*smoothstep(.965,.985,dot(gn,vec2(-.86,.50)))*.35*br2;
 c+=mix(vec3(1.),c1*1.3+.2,.30)*W*sm*(.35+.65*small)*mix(1.,.75,on);
 c=mix(c,c*.25+vec3(.9)*seam*.35+c1*seam*.5,seam*.8);
 float A=mix(clamp(.50+.5*max(max(c.r,c.g),c.b),0.,1.),1.,on);A=max(A,smoothstep(.5,1.,e));
 vec3 k3=show(c);k3+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
 float ha=0.;
 /* on a light ground black cannot stand for clear: whatever is dark in glass lets the ground through, stained by the oil, and the edge is drawn by a deeper line instead of by glow */
 if(uDay>0.){float m=top(k3),tn=mix(.17,mix(.38,.60,wet),on);vec3 st=show(deep(own,.35)*mix(1.,.62,on));vec3 L=k3+st*(1.-m)*tn;float a=m+(1.-m)*tn,ln=smoothstep(.86,1.,e)*(1.-.6*smoothstep(.6,1.,W*sm))*(.3+.7*wet);
  L=mix(L,show(deep(c0,.7)*.55),ln*.55);a=mix(a,1.,ln*.55);k3=mix(k3,L,uDay);A=mix(A,a,uDay);aura*=mix(1.,.75,uDay);ha=top(aura)*uDay;}
 if(uW.x>0.){ /* wax: lit from the foot of the lamp, a little light coming through it */
  float low=exp(-(p.y/uHalf.y+1.)*1.05),nd=.5+.5*dot(N,normalize(vec3(0.,-.9,.45)));vec3 w=ramp(s+.05*(f1-.5)),hot=vec3(1.,.40,.04);
  vec3 x=w*(.13+.20*N.z)+mix(w,hot,.45*low)*low*(.25+1.35*nd*nd)+w*pow(e,3.)*(.10+.5*low)+vec3(1.,.8,.7)*(.10*pow(max(dot(N,normalize(vec3(-.45,.62,.64))),0.),26.));
  vec3 y=show(x);y=mix(y,mix(y,vec3(1.),.10)*1.04,uDay);k3=mix(k3,y+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,uW.x);A=mix(A,1.,uW.x);aura=mix(aura,show(w)*exp(-max(d,0.)*30.)*(.05+.22*low)*(1.-smoothstep(.02,.05,d)),uW.x);ha=mix(ha,0.,uW.x);}
 if(uW.y>0.){ /* cells: a thin wall, grains, a nucleus. Stained on a light ground, lit from the side on black */
  vec3 st=show(ramp(s)),dk=show(deep(ramp(s-.03),.7)*.42);float w1=1.-smoothstep(.0,.007+px,abs(d+.006)),w2=1.-smoothstep(.0,.004+px,abs(d+.021)),gr=smoothstep(.25,.8,texture(uNoise,uv*1.25+.3).a)+.6*smoothstep(.5,.62,texture(uNoise,uv*1.7).g),nn=nu+(f1-.5)*.5,nc=1.-smoothstep(1.-.12-px*8.,1.,nn),nl2=1.-smoothstep(.22,.34,length(vec2(nn-.25,ang-.5))),nr=(1.-smoothstep(0.,.13,abs(nn-1.)));
  vec3 a=st*(.24+.16*e*e);float aa2=.24+.16*e*e;
  a=mix(a,dk,.16*gr*smoothstep(.01,.03,-d));aa2=mix(aa2,1.,.16*gr*smoothstep(.01,.03,-d));a=mix(a,mix(st,dk,.55),nc*.62);aa2=mix(aa2,1.,nc*.62);a=mix(a,dk,max(nr*.35,nl2*.6*nc));aa2=mix(aa2,1.,max(nr*.35,nl2*.6*nc));a=mix(a,dk,w1*.72+w2*.22*(1.-w1));aa2=mix(aa2,1.,w1*.72+w2*.22*(1.-w1));
  vec3 b=st*(.10+.24*e*e+.10*f1)+st*gr*.20*smoothstep(.01,.03,-d);b+=st*nc*(.30+.25*nr)+vec3(.9)*nl2*nc*.25;b+=(st*.75+.18)*w1+st*.28*w2;float bb=.72;
  k3=mix(k3,mix(b,a,uDay),uW.y);A=mix(A,mix(clamp(bb+top(b)*.3,0.,1.),aa2,uDay),uW.y);aura*=1.-uW.y*mix(.55,.8,uDay);ha*=1.-uW.y*.8;}
 if(uW.z>0.){ /* dye between two glasses with a lamp behind: flat, clear, deeper where it is thick, soft at the edge */
  float r0=length(p/uHalf*vec2(.8,.9)),lamp=mix(1.05,.55,smoothstep(.2,1.25,r0)),v=(f1-.5)*.16+(f2-.5)*.10,ed=smoothstep(.72,1.,e);vec3 t=ramp(s+v);t=pow(t+.012,vec3(.75+.5*smoothstep(.35,.65,f2)+.55*ed));
  vec3 y=show(t*lamp*1.15)+.05*smoothstep(.55,.62,fine)*(1.-ed);y=mix(y,mix(vec3(1.),y,.86),uDay*.6);float a=smoothstep(.004,-.016-px,d);
  k3=mix(k3,y+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,uW.z);A=mix(A,1.,uW.z);al=mix(al,a*.93,uW.z);aura*=1.-uW.z;ha*=1.-uW.z;}
 if(uW.w>0.){ /* chrome: a dark room with a few broad coloured lights, and whatever lies next to it */
  vec3 n=normalize(vec3(N.xy*1.04,max(N.z,.02))),rf=reflect(vec3(0.,0.,-1.),n);vec3 k=envc(rf,p,s);vec2 at=p+rf.xy*(.10+.42*e);vec3 nb=textureLod(uPrev,clamp(at/uHalf*.5+.5,.01,.99),0.).rgb;
  k=k*mix(1.,.72,e*e)+nb*.45*smoothstep(.25,.8,e);k*=1.-.55*smoothstep(.95,1.,e);k3=mix(k3,k+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,uW.w);A=mix(A,1.,uW.w);aura=mix(aura,vec3(0.),uW.w);ha=mix(ha,.30*exp(-max(d,0.)*34.)*(1.-smoothstep(.02,.05,d))*uDay,uW.w);}
 if(uX.x>0.){ /* black fluid: hardly any colour of its own, two thin coloured lights along its edges */
  float up=fsp.w>=0.?smoothstep(0.,.03+.05*sam,fsp.w)*sam:0.;vec3 n=N;if(up>0.){float w=smoothstep(.25,.85,sam)*smoothstep(0.,.25,fsp.w);n=normalize(vec3(N.xy*(1.-.75*w)+fsp.xy*up*1.25,mix(max(N.z,.25*up),.62,w)));}float a3=max(al,clamp(.5-ssd/(px*1.3),0.,1.));
  vec3 c1=show(ramp(s)),c2=show(ramp(s+.4));vec2 l1=vec2(-.62,.78);float f=pow(1.-n.z,2.2),q1=smoothstep(.05,1.,dot(n.xy,l1)),q2=smoothstep(.15,1.,-dot(n.xy,l1)),tip=smoothstep(.55,1.,fsp.w)*sam;
  vec3 k=vec3(.016,.017,.024)+c1*f*q1*1.25+c2*f*q2*.75+vec3(.75,.80,.9)*pow(max(dot(n,normalize(vec3(-.40,.55,.73))),0.),40.)*.42+c1*tip*.12+(c1*pow(q1,2.)*.42+c2*pow(q2,2.)*.24)*up;
  k+=vec3(.05,.055,.07)*smoothstep(.2,.9,n.y)*(1.-e*.5);k*=1.-.6*sam*sam*(1.-smoothstep(0.,.30,fsp.w))*step(0.,fsp.w);
  k3=mix(k3,k+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,uX.x);A=mix(A,1.,uX.x);al=mix(al,a3,uX.x);aura*=1.-uX.x*.75;ha=mix(ha,.28*exp(-max(d,0.)*30.)*(1.-smoothstep(.02,.05,d))*uDay,uX.x);}
 if(uX.y>0.){ /* a hole in the film: open water, and the film piled up along its edge */
  float fa=1.-smoothstep(.022,.060,d),o1=max(d,0.);vec3 fc=sheen(thick(p,fd.xy)+430.*exp(-o1*85.),p),w=water(p);w+=mix(.10,-.10,uDay)*exp(d*70.)*step(d,0.);w=mix(w,mix(vec3(.75,.82,.86),vec3(.35,.42,.46),uDay),.5*exp(-abs(d+px)*420.));
  vec3 k=mix(fc,w,al);k3=mix(k3,k+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,uX.y);A=mix(A,1.,uX.y);al=mix(al,fa,uX.y);aura*=1.-uX.y;ha*=1.-uX.y;}
 o=vec4(k3*al+aura*(1.-al),A*al+ha*(1.-al));
}`;

  /* small bubbles, all in one call */
  const VS_DOT =
    HEAD +
    String.raw`
layout(location=0)in vec4 aP;layout(location=1)in vec4 aQ;uniform vec2 uHalf;uniform vec4 uS;out vec2 vC;flat out vec4 vQ;flat out vec2 vR;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;float R=aP.z+uS.x*1.5;vC=c*R;vR=vec2(aP.z,aP.w);vQ=aQ;gl_Position=vec4((aP.xy+vC)/uHalf,0.,1.);}`;
  const FS_DOT =
    HEAD +
    COMMON +
    String.raw`
in vec2 vC;flat in vec4 vQ;flat in vec2 vR;out vec4 o;uniform vec2 uH2;
void main(){float r=vR.x,l=length(vC),al=clamp(.5-(l-r)/uS.x,0.,1.);if(al<=0.)discard;float e=min(l/r,1.),s=vR.y,op=vQ.x,sd=vQ.y;vec2 g=vC/max(l,1e-5);
 float a1=sin(atan(g.y,g.x)*2.+sd*40.),a2=sin(atan(g.y,g.x)*3.-sd*23.);
 vec3 c0=ramp(s),c1=ramp(s+.14*a1),c2=ramp(s-.16);
 vec3 G=c0*(.03+.30*e*e)+c1*smoothstep(.60,.96,e)*(.55+.75*a2*a2)+c2*band(e,.62,.74,.08)*(.5+.5*a1)*.7;
 G+=c1*smoothstep(.55,.1,length(vC/r-vec2(.25*a1,-.28)))*.30;
 vec3 P=ramp(s+.04*(1.-e))*mix(.55,1.6,smoothstep(.1,.9,e));
 vec3 c=mix(G,P,op);
 float W=band(e,.62,.76,.07)*smoothstep(.70,.95,dot(g,vec2(-.53,.85)))*1.5+band(e,.68,.78,.07)*smoothstep(.80,.98,dot(g,vec2(.74,-.67)))*.8;
 c+=W;float A=mix(clamp(.18+max(max(c.r,c.g),c.b),0.,1.),1.,op)*vQ.w;vec3 k=show(c);if(uDay>0.){float m=top(k),tn=mix(.14,.8,op),ln=smoothstep(.80,1.,e)*.5;vec3 L=mix(k+show(c0*.7)*(1.-m)*tn,show(deep(c0,.7)*.55),ln);k=mix(k,L,uDay);A=mix(A,mix(m+(1.-m)*tn,1.,ln)*vQ.w,uDay);}
 if(uW.x>0.){float low=exp(-(gl_FragCoord.y*uS.x/uH2.y)*1.05);vec3 w=show(ramp(s)*(.22+low*(.35+1.1*smoothstep(-1.,1.,-vC.y/r))));k=mix(k,w,uW.x);A=mix(A,vQ.w,uW.x);}
 if(uW.y>0.){vec3 st=show(ramp(s)),dk=show(deep(ramp(s),.7)*.45);float ln=smoothstep(.45,.8,e)*.7;vec3 a=mix(st*.35,dk,ln);k=mix(k,mix(st*(.12+.6*ln),a,uDay),uW.y);A=mix(A,mix(.5+.5*ln,mix(.35,1.,ln),uDay)*vQ.w*.85,uW.y);}
 if(uW.z>0.){float ed=smoothstep(.6,1.,e);vec3 y=show(pow(ramp(s)+.012,vec3(.8+.7*ed)));k=mix(k,y,uW.z);A=mix(A,vQ.w,uW.z);}
 if(uX.x>0.){float f=pow(e,3.);vec2 l1=vec2(-.62,.78);vec3 y=vec3(.016,.017,.024)+show(ramp(s))*f*smoothstep(.05,1.,dot(g,l1))*1.2+show(ramp(s+.4))*f*smoothstep(.15,1.,-dot(g,l1))*.7+.3*smoothstep(.35,.1,length(g*e-vec2(-.4,.5)));k=mix(k,y,uX.x);A=mix(A,vQ.w,uX.x);}
 if(uX.y>0.){vec3 y=film(180.+760.*sqrt(max(0.,1.-e*e))+200.*fract(sd*7.));y=mix(y*.85+.05,mix(vec3(.95),y,.8),uDay)*(1.-.45*smoothstep(.8,1.,e));k=mix(k,y,uX.y);A=mix(A,vQ.w,uX.y);}
 if(uW.w>0.){vec3 n=vec3(g*e,sqrt(max(0.,1.-e*e)));vec3 y=envc(reflect(vec3(0.,0.,-1.),n),vec2(sd*.3,sd*.17),s)*(1.-.6*smoothstep(.85,1.,e));k=mix(k,y,uW.w);A=mix(A,vQ.w,uW.w);}
 o=vec4(k*al*vQ.w,A*al);}`;

  /* the lit ground some themes have behind them */
  const FS_BACK =
    HEAD +
    COMMON +
    String.raw`
uniform vec2 uR,uH2;uniform vec3 uB0,uB1;uniform sampler2D uFlow;uniform float uFl;out vec4 o;
void main(){vec2 v=gl_FragCoord.xy*uR;float h=v.y,x=v.x*2.-1.,n=textureLod(uNoise,v*vec2(.5,.35)+vec2(uS.y*.004,-uS.y*.006),3.).r;
 vec3 c=uB0*(exp(-h*3.2)*(1.15-.35*x*x)+.10*exp(-h*1.2))+uB1*(.55+.45*h)*(1.-.45*x*x)*(.75+.5*n);
 vec3 k=show(c),l=mix(vec3(.965,.957,.965),k,.20+.18*exp(-h*3.));k=mix(k,l,uDay);
 k*=uW.x;
 if(uW.z>0.){ /* the dye the shapes float in, lit by the same lamp */
  vec2 p=(v*2.-1.)*uH2,w=texture(uNoise,p*.13+vec2(uS.y*.006,-uS.y*.004)).rb-.5;vec2 fd=uFl>0.?texture(uFlow,v).xy*uFl:vec2(0.);float a=texture(uNoise,p*.16+w*.5-fd*.3+vec2(-uS.y*.005,uS.y*.007)).r,b=texture(uNoise,p*.33-w*.6+.4).b,r0=length((v*2.-1.)*vec2(.8,.9)),lamp=mix(1.,.34,smoothstep(.15,1.3,r0));
  float hb=.70+.16*sin(uS.y*.011);vec3 y=ramp(hb+(a-.5)*.42)*lamp;y=mix(y,ramp(hb+.38+(b-.5)*.30)*lamp,smoothstep(.50,.66,a+.12*(b-.5)));y=show(pow(y+.004,vec3(1.25))*.62);y=mix(y,mix(vec3(.985,.97,.95),y,.42),uDay);k+=y*uW.z;}
 if(uW.w>0.){vec3 y=show(mix(uB0,uB1,h)*(1.1-.4*x*x)*(.8+.4*n));y=mix(y,vec3(.90,.905,.92)-.05*(1.-h),uDay);k+=y*uW.w;}
 if(uX.x>0.){vec3 y=show(mix(uB0,uB1,smoothstep(.1,1.2,length(v-vec2(.4,.62))))*(.85+.3*n));y=mix(y,vec3(.93,.925,.91)-.10*smoothstep(.2,1.2,length(v-vec2(.4,.62))),uDay);k+=y*uX.x;}
 if(uX.y>0.){vec2 p=(v*2.-1.)*uH2,fd=uFl>0.?texture(uFlow,v).xy*uFl:vec2(0.);k+=sheen(thick(p,fd),p)*uX.y;}
 float al=min(1.,uW.x+uW.z+uW.w+uX.x+uX.y);k+=al*(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;o=vec4(k,al);}`;

  window.BREW_SHADERS = {
    FS_BACK,
    VS_DRIVE,
    FS_DRIVE,
    FS_VEL,
    FS_DIV,
    FS_PRES,
    FS_PROJ,
    FS_DYE,
    VS_FULL,
    FS_NOISE,
    VS_BODY,
    FS_BODY,
    VS_DOT,
    FS_DOT,
  };
})();
