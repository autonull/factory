import{B as Z,M as W,a as pt,V as D,L as st,P as Vi,b as Y,T as G,c as Ci,D as rs,R as oe,d as re,F as mn,e as ce,f as Tt,S as Fi,G as cs,g as as,h as ls,O as us,i as Ri,j as Ni,k as Li,l as Hi,m as fs,n as ee,I as Ce,U as ne,o as yn,N as Lt,p as Un,q as ds,r as kn,s as ps,t as Le,u as xn,v as Ui,w as hs,x as ms,y as ys,z as xs,A as En}from"./index--L7gZGBn.js";const ki=0,gs=1,bs=2,et=0,ht=1,On=2,Fe=1.25,gn=1,q=32,L=q/4,Vn=65535,vs=Vn<<16,Re=Math.pow(2,-24),se=Symbol("SKIP_GENERATION"),Oi={strategy:ki,maxDepth:40,targetLeafSize:10,useSharedArrayBuffer:!1,setBoundingBox:!0,onProgress:null,indirect:!1,verbose:!0,range:null,[se]:!1};function V(s,t,e){return e.min.x=t[s],e.min.y=t[s+1],e.min.z=t[s+2],e.max.x=t[s+3],e.max.y=t[s+4],e.max.z=t[s+5],e}function bn(s){let t=-1,e=-1/0;for(let n=0;n<3;n++){const i=s[n+3]-s[n];i>e&&(e=i,t=n)}return t}function qn(s,t){t.set(s)}function Wn(s,t,e){let n,i;for(let r=0;r<3;r++){const o=r+3;n=s[r],i=t[r],e[r]=n<i?n:i,n=s[o],i=t[o],e[o]=n>i?n:i}}function ue(s,t,e){for(let n=0;n<3;n++){const i=t[s+2*n],r=t[s+2*n+1],o=i-r,l=i+r;o<e[n]&&(e[n]=o),l>e[n+3]&&(e[n+3]=l)}}function Ut(s){const t=s[3]-s[0],e=s[4]-s[1],n=s[5]-s[2];return 2*(t*e+e*n+n*t)}function R(s,t){return t[s+15]===Vn}function H(s,t){return t[s+6]}function X(s,t){return t[s+14]}function U(s){return s+L}function k(s,t){const e=t[s+6];return s+e*L}function Ue(s,t){return t[s+7]}function Ge(s,t,e,n,i){let r=1/0,o=1/0,l=1/0,c=-1/0,u=-1/0,f=-1/0,a=1/0,d=1/0,p=1/0,y=-1/0,g=-1/0,v=-1/0;const w=s.offset||0;for(let h=(t-w)*6,m=(t+e-w)*6;h<m;h+=6){const x=s[h+0],b=s[h+1],A=x-b,B=x+b;A<r&&(r=A),B>c&&(c=B),x<a&&(a=x),x>y&&(y=x);const P=s[h+2],S=s[h+3],T=P-S,_=P+S;T<o&&(o=T),_>u&&(u=_),P<d&&(d=P),P>g&&(g=P);const I=s[h+4],M=s[h+5],z=I-M,E=I+M;z<l&&(l=z),E>f&&(f=E),I<p&&(p=I),I>v&&(v=I)}n[0]=r,n[1]=o,n[2]=l,n[3]=c,n[4]=u,n[5]=f,i[0]=a,i[1]=d,i[2]=p,i[3]=y,i[4]=g,i[5]=v}const rt=32,ws=(s,t)=>s.candidate-t.candidate,ut=new Array(rt).fill().map(()=>({count:0,bounds:new Float32Array(6),rightCacheBounds:new Float32Array(6),leftCacheBounds:new Float32Array(6),candidate:0})),fe=new Float32Array(6);function Bs(s,t,e,n,i,r){let o=-1,l=0;if(r===ki)o=bn(t),o!==-1&&(l=(t[o]+t[o+3])/2);else if(r===gs)o=bn(s),o!==-1&&(l=As(e,n,i,o));else if(r===bs){const c=Ut(s);let u=Fe*i;const f=e.offset||0,a=(n-f)*6,d=(n+i-f)*6;for(let p=0;p<3;p++){const y=t[p],w=(t[p+3]-y)/rt;if(i<rt/4){const h=[...ut];h.length=i;let m=0;for(let b=a;b<d;b+=6,m++){const A=h[m];A.candidate=e[b+2*p],A.count=0;const{bounds:B,leftCacheBounds:P,rightCacheBounds:S}=A;for(let T=0;T<3;T++)S[T]=1/0,S[T+3]=-1/0,P[T]=1/0,P[T+3]=-1/0,B[T]=1/0,B[T+3]=-1/0;ue(b,e,B)}h.sort(ws);let x=i;for(let b=0;b<x;b++){const A=h[b];for(;b+1<x&&h[b+1].candidate===A.candidate;)h.splice(b+1,1),x--}for(let b=a;b<d;b+=6){const A=e[b+2*p];for(let B=0;B<x;B++){const P=h[B];A>=P.candidate?ue(b,e,P.rightCacheBounds):(ue(b,e,P.leftCacheBounds),P.count++)}}for(let b=0;b<x;b++){const A=h[b],B=A.count,P=i-A.count,S=A.leftCacheBounds,T=A.rightCacheBounds;let _=0;B!==0&&(_=Ut(S)/c);let I=0;P!==0&&(I=Ut(T)/c);const M=gn+Fe*(_*B+I*P);M<u&&(o=p,u=M,l=A.candidate)}}else{for(let x=0;x<rt;x++){const b=ut[x];b.count=0,b.candidate=y+w+x*w;const A=b.bounds;for(let B=0;B<3;B++)A[B]=1/0,A[B+3]=-1/0}for(let x=a;x<d;x+=6){let B=~~((e[x+2*p]-y)/w);B>=rt&&(B=rt-1);const P=ut[B];P.count++,ue(x,e,P.bounds)}const h=ut[rt-1];qn(h.bounds,h.rightCacheBounds);for(let x=rt-2;x>=0;x--){const b=ut[x],A=ut[x+1];Wn(b.bounds,A.rightCacheBounds,b.rightCacheBounds)}let m=0;for(let x=0;x<rt-1;x++){const b=ut[x],A=b.count,B=b.bounds,S=ut[x+1].rightCacheBounds;A!==0&&(m===0?qn(B,fe):Wn(B,fe,fe)),m+=A;let T=0,_=0;m!==0&&(T=Ut(fe)/c);const I=i-m;I!==0&&(_=Ut(S)/c);const M=gn+Fe*(T*m+_*I);M<u&&(o=p,u=M,l=b.candidate)}}}}else console.warn(`BVH: Invalid build strategy value ${r} used.`);return{axis:o,pos:l}}function As(s,t,e,n){let i=0;const r=s.offset;for(let o=t,l=t+e;o<l;o++)i+=s[(o-r)*6+n*2];return i/e}class Ke{constructor(){this.boundingData=new Float32Array(6)}}function Ts(s,t,e,n,i,r){let o=n,l=n+i-1;const c=r.pos,u=r.axis*2,f=e.offset||0;for(;;){for(;o<=l&&e[(o-f)*6+u]<c;)o++;for(;o<=l&&e[(l-f)*6+u]>=c;)l--;if(o<l){for(let a=0;a<t;a++){let d=s[o*t+a];s[o*t+a]=s[l*t+a],s[l*t+a]=d}for(let a=0;a<6;a++){const d=o-f,p=l-f,y=e[d*6+a];e[d*6+a]=e[p*6+a],e[p*6+a]=y}o++,l--}else return o}}let qi,Ne,vn,Wi;const Ps=Math.pow(2,32);function wn(s){return"count"in s?1:1+wn(s.left)+wn(s.right)}function Is(s,t,e){return qi=new Float32Array(e),Ne=new Uint32Array(e),vn=new Uint16Array(e),Wi=new Uint8Array(e),Bn(s,t)}function Bn(s,t){const e=s/4,n=s/2,i="count"in t,r=t.boundingData;for(let o=0;o<6;o++)qi[e+o]=r[o];if(i)return t.buffer?(Wi.set(new Uint8Array(t.buffer),s),s+t.buffer.byteLength):(Ne[e+6]=t.offset,vn[n+14]=t.count,vn[n+15]=Vn,s+q);{const{left:o,right:l,splitAxis:c}=t,u=s+q;let f=Bn(u,o);const a=s/q,p=f/q-a;if(p>Ps)throw new Error("MeshBVH: Cannot store relative child node offset greater than 32 bits.");return Ne[e+6]=p,Ne[e+7]=c,Bn(f,l)}}function Ss(s,t,e,n,i,r){const{maxDepth:o,verbose:l,targetLeafSize:c,_strictLeafSize:u=1/0,strategy:f,onProgress:a}=i,d=s.primitiveBuffer,p=s.primitiveBufferStride,y=new Float32Array(6);let g=!1;const v=new Ke;return Ge(t,e,n,v.boundingData,y),h(v,e,n,y),v;function w(m){a&&a((m-r.offset)/r.count)}function h(m,x,b,A=null,B=0){!g&&B>=o&&(g=!0,l&&console.warn(`BVH: Max depth of ${o} reached when generating BVH. Consider increasing maxDepth.`));const P=b>u;if(b<=c&&!P||B>=o)return w(x+b),m.offset=x,m.count=b,m;const S=Bs(m.boundingData,A,t,x,b,f);let T=S.axis===-1?-1:Ts(d,p,t,x,b,S);if(S.axis===-1||T===x||T===x+b){if(!P)return w(x+b),m.offset=x,m.count=b,m;S.axis=Math.max(0,bn(m.boundingData)),T=x+Math.max(1,Math.floor(b/2))}m.splitAxis=S.axis;const _=new Ke,I=x,M=T-x;m.left=_,Ge(t,I,M,_.boundingData,y),h(_,I,M,y,B+1);const z=new Ke,E=T,F=b-M;return m.right=z,Ge(t,E,F,z.boundingData,y),h(z,E,F,y,B+1),m}}function _s(s,t){const e=t.useSharedArrayBuffer?SharedArrayBuffer:ArrayBuffer,n=s.getRootRanges(t.range),i=n[0],r=n[n.length-1],o={offset:i.offset,count:r.offset+r.count-i.offset},l=new Float32Array(6*o.count);l.offset=o.offset,s.computePrimitiveBounds(o.offset,o.count,l),s._roots=n.map(c=>{const u=Ss(s,l,c.offset,c.count,t,o),f=wn(u),a=new e(q*f);return Is(0,u,a),a})}class ae{constructor(t){this._getNewPrimitive=t,this._primitives=[]}getPrimitive(){const t=this._primitives;return t.length===0?this._getNewPrimitive():t.pop()}releasePrimitive(t){this._primitives.push(t)}}class Ms{constructor(){this.float32Array=null,this.uint16Array=null,this.uint32Array=null;const t=[];let e=null;this.setBuffer=n=>{e&&t.push(e),e=n,this.float32Array=new Float32Array(n),this.uint16Array=new Uint16Array(n),this.uint32Array=new Uint32Array(n)},this.clearBuffer=()=>{e=null,this.float32Array=null,this.uint16Array=null,this.uint32Array=null,t.length!==0&&this.setBuffer(t.pop())}}}const C=new Ms;let dt,Ht;const St=[],de=new ae(()=>new Z);function Ds(s,t,e,n,i,r){dt=de.getPrimitive(),Ht=de.getPrimitive(),St.push(dt,Ht),C.setBuffer(s._roots[t]);const o=An(0,s.geometry,e,n,i,r);C.clearBuffer(),de.releasePrimitive(dt),de.releasePrimitive(Ht),St.pop(),St.pop();const l=St.length;return l>0&&(Ht=St[l-1],dt=St[l-2]),o}function An(s,t,e,n,i=null,r=0,o=0){const{float32Array:l,uint16Array:c,uint32Array:u}=C;let f=s*2;if(R(f,c)){const d=H(s,u),p=X(f,c);return V(s,l,dt),n(d,p,!1,o,r+s/L,dt)}else{let T=function(I){const{uint16Array:M,uint32Array:z}=C;let E=I*2;for(;!R(E,M);)I=U(I),E=I*2;return H(I,z)},_=function(I){const{uint16Array:M,uint32Array:z}=C;let E=I*2;for(;!R(E,M);)I=k(I,z),E=I*2;return H(I,z)+X(E,M)};const d=U(s),p=k(s,u);let y=d,g=p,v,w,h,m;if(i&&(h=dt,m=Ht,V(y,l,h),V(g,l,m),v=i(h),w=i(m),w<v)){y=p,g=d;const I=v;v=w,w=I,h=m}h||(h=dt,V(y,l,h));const x=R(y*2,c),b=e(h,x,v,o+1,r+y/L);let A;if(b===On){const I=T(y),z=_(y)-I;A=n(I,z,!0,o+1,r+y/L,h)}else A=b&&An(y,t,e,n,i,r,o+1);if(A)return!0;m=Ht,V(g,l,m);const B=R(g*2,c),P=e(m,B,w,o+1,r+g/L);let S;if(P===On){const I=T(g),z=_(g)-I;S=n(I,z,!0,o+1,r+g/L,m)}else S=P&&An(g,t,e,n,i,r,o+1);return!!S}}const ie=new C.constructor,He=new C.constructor,ft=new ae(()=>new Z),_t=new Z,Mt=new Z,je=new Z,Je=new Z;let Qe=!1;function zs(s,t,e,n){if(Qe)throw new Error("MeshBVH: Recursive calls to bvhcast not supported.");Qe=!0;const i=s._roots,r=t._roots;let o,l=0,c=0;const u=new W().copy(e).invert();for(let f=0,a=i.length;f<a;f++){ie.setBuffer(i[f]),c=0;const d=ft.getPrimitive();V(0,ie.float32Array,d),d.applyMatrix4(u);for(let p=0,y=r.length;p<y&&(He.setBuffer(r[p]),o=it(0,0,e,u,n,l,c,0,0,d),He.clearBuffer(),c+=r[p].byteLength/q,!o);p++);if(ft.releasePrimitive(d),ie.clearBuffer(),l+=i[f].byteLength/q,o)break}return Qe=!1,o}function it(s,t,e,n,i,r=0,o=0,l=0,c=0,u=null,f=!1){let a,d;f?(a=He,d=ie):(a=ie,d=He);const p=a.float32Array,y=a.uint32Array,g=a.uint16Array,v=d.float32Array,w=d.uint32Array,h=d.uint16Array,m=s*2,x=t*2,b=R(m,g),A=R(x,h);let B=!1;if(A&&b)f?B=i(H(t,w),X(t*2,h),H(s,y),X(s*2,g),c,o+t/L,l,r+s/L):B=i(H(s,y),X(s*2,g),H(t,w),X(t*2,h),l,r+s/L,c,o+t/L);else if(A){const P=ft.getPrimitive();V(t,v,P),P.applyMatrix4(e);const S=U(s),T=k(s,y);V(S,p,_t),V(T,p,Mt);const _=P.intersectsBox(_t),I=P.intersectsBox(Mt);B=_&&it(t,S,n,e,i,o,r,c,l+1,P,!f)||I&&it(t,T,n,e,i,o,r,c,l+1,P,!f),ft.releasePrimitive(P)}else{const P=U(t),S=k(t,w);V(P,v,je),V(S,v,Je);const T=u.intersectsBox(je),_=u.intersectsBox(Je);if(T&&_)B=it(s,P,e,n,i,r,o,l,c+1,u,f)||it(s,S,e,n,i,r,o,l,c+1,u,f);else if(T)if(b)B=it(s,P,e,n,i,r,o,l,c+1,u,f);else{const I=ft.getPrimitive();I.copy(je).applyMatrix4(e);const M=U(s),z=k(s,y);V(M,p,_t),V(z,p,Mt);const E=I.intersectsBox(_t),F=I.intersectsBox(Mt);B=E&&it(P,M,n,e,i,o,r,c,l+1,I,!f)||F&&it(P,z,n,e,i,o,r,c,l+1,I,!f),ft.releasePrimitive(I)}else if(_)if(b)B=it(s,S,e,n,i,r,o,l,c+1,u,f);else{const I=ft.getPrimitive();I.copy(Je).applyMatrix4(e);const M=U(s),z=k(s,y);V(M,p,_t),V(z,p,Mt);const E=I.intersectsBox(_t),F=I.intersectsBox(Mt);B=E&&it(S,M,n,e,i,o,r,c,l+1,I,!f)||F&&it(S,z,n,e,i,o,r,c,l+1,I,!f),ft.releasePrimitive(I)}}return B}const tn=new class{constructor(){let s=null,t=null,e=null,n=!1;this.root=null,this.buffer=null,this.uint32Array=null,this.uint16Array=null,this.setBVH=(r,o)=>{if(n)throw new Error("BVHTraversalHelper: cannot call setBVH during an active traversal.");this.root=o,this.buffer=s=r._roots[o],this.uint16Array=e=new Uint16Array(s),this.uint32Array=t=new Uint32Array(s)},this.reset=()=>{this.root=null,this.buffer=s=null,this.uint16Array=e=null,this.uint32Array=t=null},this.getRangeStart=r=>{let o=r*2;for(;!R(o,e);)r=U(r),o=r*2;return H(r,t)},this.getRangeEnd=r=>{let o=r*2;for(;!R(o,e);)r=k(r,t),o=r*2;return H(r,t)+X(o,e)};const i=(r,o,l)=>{const c=o*2,u=R(c,e);if(!r(l,u,o)&&!u){const a=U(o),d=k(o,t);i(r,a,l+1),i(r,d,l+1)}};this.traverseBuffer=r=>{if(n)throw new Error("BVHTraversalHelper: cannot start a traversal during an active traversal.");n=!0;try{i(r,0,0)}finally{n=!1}},this.traverse=r=>{this.traverseBuffer((o,l,c)=>{if(l){const u=c*2,f=t[c+6],a=e[u+14];return r(o,l,new Float32Array(s,c*4,6),f,a)}else{const u=Ue(c,t);return r(o,l,new Float32Array(s,c*4,6),u)}})}}},$n=new Z,Dt=new Float32Array(6);class $i{constructor(){this._roots=null,this.primitiveBuffer=null,this.primitiveBufferStride=null}init(t){t={...Oi,...t},"maxLeafSize"in t&&(console.warn('BVH: "maxLeafSize" option has been deprecated. Use "targetLeafSize", instead.'),t={...t,targetLeafSize:t.maxLeafSize}),_s(this,t)}getRootRanges(){throw new Error("BVH: getRootRanges() not implemented")}writePrimitiveBounds(){throw new Error("BVH: writePrimitiveBounds() not implemented")}writePrimitiveRangeBounds(t,e,n,i){let r=1/0,o=1/0,l=1/0,c=-1/0,u=-1/0,f=-1/0;for(let a=t,d=t+e;a<d;a++){this.writePrimitiveBounds(a,Dt,0);const[p,y,g,v,w,h]=Dt;p<r&&(r=p),v>c&&(c=v),y<o&&(o=y),w>u&&(u=w),g<l&&(l=g),h>f&&(f=h)}return n[i+0]=r,n[i+1]=o,n[i+2]=l,n[i+3]=c,n[i+4]=u,n[i+5]=f,n}computePrimitiveBounds(t,e,n){const i=n.offset||0;for(let r=t,o=t+e;r<o;r++){this.writePrimitiveBounds(r,Dt,0);const[l,c,u,f,a,d]=Dt,p=(l+f)/2,y=(c+a)/2,g=(u+d)/2,v=(f-l)/2,w=(a-c)/2,h=(d-u)/2,m=(r-i)*6;n[m+0]=p,n[m+1]=v+(Math.abs(p)+v)*Re,n[m+2]=y,n[m+3]=w+(Math.abs(y)+w)*Re,n[m+4]=g,n[m+5]=h+(Math.abs(g)+h)*Re}return n}shiftPrimitiveOffsets(t){const e=this._indirectBuffer;if(e)for(let n=0,i=e.length;n<i;n++)e[n]+=t;else{const n=this._roots;for(let i=0;i<n.length;i++){const r=n[i],o=new Uint32Array(r),l=new Uint16Array(r),c=r.byteLength/q;for(let u=0;u<c;u++){const f=L*u,a=2*f;R(a,l)&&(o[f+6]+=t)}}}}traverse(t,e=0){tn.setBVH(this,e),tn.traverse(t),tn.reset()}refit(){const t=this._roots;for(let e=0,n=t.length;e<n;e++){const i=t[e],r=new Uint32Array(i),o=new Uint16Array(i),l=new Float32Array(i),c=i.byteLength/q;for(let u=c-1;u>=0;u--){const f=u*L,a=f*2;if(R(a,o)){const p=H(f,r),y=X(a,o);this.writePrimitiveRangeBounds(p,y,Dt,0),l.set(Dt,f)}else{const p=U(f),y=k(f,r);for(let g=0;g<3;g++){const v=l[p+g],w=l[p+g+3],h=l[y+g],m=l[y+g+3];l[f+g]=v<h?v:h,l[f+g+3]=w>m?w:m}}}}}getBoundingBox(t){return t.makeEmpty(),this._roots.forEach(n=>{V(0,new Float32Array(n),$n),t.union($n)}),t}shapecast(t){let{boundsTraverseOrder:e,intersectsBounds:n,intersectsRange:i,intersectsPrimitive:r,scratchPrimitive:o,iterate:l}=t;if(i&&r){const a=i;i=(d,p,y,g,v)=>a(d,p,y,g,v)?!0:l(d,p,this,r,y,g,o)}else i||(r?i=(a,d,p,y)=>l(a,d,this,r,p,y,o):i=(a,d,p)=>p);let c=!1,u=0;const f=this._roots;for(let a=0,d=f.length;a<d;a++){const p=f[a];if(c=Ds(this,a,n,i,e,u),c)break;u+=p.byteLength/q}return c}bvhcast(t,e,n){let{intersectsRanges:i}=n;return zs(this,t,e,i)}}function Xi(){return typeof SharedArrayBuffer<"u"}function ke(s){return s.index?s.index.count:s.attributes.position.count}function Oe(s){return ke(s)/3}function Yi(s,t=ArrayBuffer){return s>65535?new Uint32Array(new t(4*s)):new Uint16Array(new t(2*s))}function Es(s,t){if(!s.index){const e=s.attributes.position.count,n=t.useSharedArrayBuffer?SharedArrayBuffer:ArrayBuffer,i=Yi(e,n);s.setIndex(new pt(i,1));for(let r=0;r<e;r++)i[r]=r}}function Vs(s,t,e){const n=ke(s)/e,i=t||s.drawRange,r=i.start/e,o=(i.start+i.count)/e,l=Math.max(0,r),c=Math.min(n,o)-l;return{offset:Math.floor(l),count:Math.floor(c)}}function Cs(s,t){return s.groups.map(e=>({offset:e.start/t,count:e.count/t}))}function Xn(s,t,e){const n=Vs(s,t,e),i=Cs(s,e);if(!i.length)return[n];const r=[],o=n.offset,l=n.offset+n.count,c=ke(s)/e,u=[];for(const d of i){const{offset:p,count:y}=d,g=p,v=isFinite(y)?y:c-p,w=p+v;g<l&&w>o&&(u.push({pos:Math.max(o,g),isStart:!0}),u.push({pos:Math.min(l,w),isStart:!1}))}u.sort((d,p)=>d.pos!==p.pos?d.pos-p.pos:d.type==="end"?-1:1);let f=0,a=null;for(const d of u){const p=d.pos;f!==0&&p!==a&&r.push({offset:a,count:p-a}),f+=d.isStart?1:-1,a=p}return r}function Fs(s,t){const e=s[s.length-1],n=e.offset+e.count>2**16,i=s.reduce((u,f)=>u+f.count,0),r=n?4:2,o=t?new SharedArrayBuffer(i*r):new ArrayBuffer(i*r),l=n?new Uint32Array(o):new Uint16Array(o);let c=0;for(let u=0;u<s.length;u++){const{offset:f,count:a}=s[u];for(let d=0;d<a;d++)l[c+d]=f+d;c+=a}return l}class qe extends $i{get indirect(){return!!this._indirectBuffer}get primitiveStride(){return null}get primitiveBufferStride(){return this.indirect?1:this.primitiveStride}set primitiveBufferStride(t){}get primitiveBuffer(){return this.indirect?this._indirectBuffer:this.geometry.index.array}set primitiveBuffer(t){}constructor(t,e={}){if(t.isBufferGeometry){if(t.index&&t.index.isInterleavedBufferAttribute)throw new Error("BVH: InterleavedBufferAttribute is not supported for the index attribute.")}else throw new Error("BVH: Only BufferGeometries are supported.");if(e.useSharedArrayBuffer&&!Xi())throw new Error("BVH: SharedArrayBuffer is not available.");super(),this.geometry=t,this.resolvePrimitiveIndex=e.indirect?n=>this._indirectBuffer[n]:n=>n,this.primitiveBuffer=null,this.primitiveBufferStride=null,this._indirectBuffer=null,e={...Oi,...e},e[se]||this.init(e)}init(t){const{geometry:e,primitiveStride:n}=this;if(t.indirect){const i=Xn(e,t.range,n),r=Fs(i,t.useSharedArrayBuffer);this._indirectBuffer=r}else Es(e,t);super.init(t),!e.boundingBox&&t.setBoundingBox&&(e.boundingBox=this.getBoundingBox(new Z))}getRootRanges(t){return this.indirect?[{offset:0,count:this._indirectBuffer.length}]:Xn(this.geometry,t,this.primitiveStride)}raycastObject3D(){throw new Error("BVH: raycastObject3D() not implemented")}}class lt{constructor(){this.min=1/0,this.max=-1/0}setFromPointsField(t,e){let n=1/0,i=-1/0;for(let r=0,o=t.length;r<o;r++){const c=t[r][e];n=c<n?c:n,i=c>i?c:i}this.min=n,this.max=i}setFromPoints(t,e){let n=1/0,i=-1/0;for(let r=0,o=e.length;r<o;r++){const l=e[r],c=t.dot(l);n=c<n?c:n,i=c>i?c:i}this.min=n,this.max=i}isSeparated(t){return this.min>t.max||t.min>this.max}}lt.prototype.setFromBox=(function(){const s=new D;return function(e,n){const i=n.min,r=n.max;let o=1/0,l=-1/0;for(let c=0;c<=1;c++)for(let u=0;u<=1;u++)for(let f=0;f<=1;f++){s.x=i.x*c+r.x*(1-c),s.y=i.y*u+r.y*(1-u),s.z=i.z*f+r.z*(1-f);const a=e.dot(s);o=Math.min(a,o),l=Math.max(a,l)}this.min=o,this.max=l}})();const Rs=(function(){const s=new D,t=new D,e=new D;return function(i,r,o){const l=i.start,c=s,u=r.start,f=t;e.subVectors(l,u),s.subVectors(i.end,i.start),t.subVectors(r.end,r.start);const a=e.dot(f),d=f.dot(c),p=f.dot(f),y=e.dot(c),v=c.dot(c)*p-d*d;let w,h;v!==0?w=(a*d-y*p)/v:w=0,h=(a+w*d)/p,o.x=w,o.y=h}})(),Cn=(function(){const s=new Y,t=new D,e=new D;return function(i,r,o,l){Rs(i,r,s);let c=s.x,u=s.y;if(c>=0&&c<=1&&u>=0&&u<=1){i.at(c,o),r.at(u,l);return}else if(c>=0&&c<=1){u<0?r.at(0,l):r.at(1,l),i.closestPointToPoint(l,!0,o);return}else if(u>=0&&u<=1){c<0?i.at(0,o):i.at(1,o),r.closestPointToPoint(o,!0,l);return}else{let f;c<0?f=i.start:f=i.end;let a;u<0?a=r.start:a=r.end;const d=t,p=e;if(i.closestPointToPoint(a,!0,t),r.closestPointToPoint(f,!0,e),d.distanceToSquared(a)<=p.distanceToSquared(f)){o.copy(d),l.copy(a);return}else{o.copy(f),l.copy(p);return}}}})(),Ns=(function(){const s=new D,t=new D,e=new Vi,n=new st;return function(r,o){const{radius:l,center:c}=r,{a:u,b:f,c:a}=o;if(n.start=u,n.end=f,n.closestPointToPoint(c,!0,s).distanceTo(c)<=l||(n.start=u,n.end=a,n.closestPointToPoint(c,!0,s).distanceTo(c)<=l)||(n.start=f,n.end=a,n.closestPointToPoint(c,!0,s).distanceTo(c)<=l))return!0;const g=o.getPlane(e);if(Math.abs(g.distanceToPoint(c))<=l){const w=g.projectPoint(c,t);if(o.containsPoint(w))return!0}return!1}})(),Ls=["x","y","z"],ct=1e-15,Yn=ct*ct;function j(s){return Math.abs(s)<ct}class nt extends G{constructor(...t){super(...t),this.isExtendedTriangle=!0,this.satAxes=new Array(4).fill().map(()=>new D),this.satBounds=new Array(4).fill().map(()=>new lt),this.points=[this.a,this.b,this.c],this.plane=new Vi,this.isDegenerateIntoSegment=!1,this.isDegenerateIntoPoint=!1,this.degenerateSegment=new st,this.needsUpdate=!0}intersectsSphere(t){return Ns(t,this)}update(){const t=this.a,e=this.b,n=this.c,i=this.points,r=this.satAxes,o=this.satBounds,l=r[0],c=o[0];this.getNormal(l),c.setFromPoints(l,i);const u=r[1],f=o[1];u.subVectors(t,e),f.setFromPoints(u,i);const a=r[2],d=o[2];a.subVectors(e,n),d.setFromPoints(a,i);const p=r[3],y=o[3];p.subVectors(n,t),y.setFromPoints(p,i);const g=u.length(),v=a.length(),w=p.length();this.isDegenerateIntoPoint=!1,this.isDegenerateIntoSegment=!1,g<ct?v<ct||w<ct?this.isDegenerateIntoPoint=!0:(this.isDegenerateIntoSegment=!0,this.degenerateSegment.start.copy(t),this.degenerateSegment.end.copy(n)):v<ct?w<ct?this.isDegenerateIntoPoint=!0:(this.isDegenerateIntoSegment=!0,this.degenerateSegment.start.copy(e),this.degenerateSegment.end.copy(t)):w<ct&&(this.isDegenerateIntoSegment=!0,this.degenerateSegment.start.copy(n),this.degenerateSegment.end.copy(e)),this.plane.setFromNormalAndCoplanarPoint(l,t),this.needsUpdate=!1}}nt.prototype.closestPointToSegment=(function(){const s=new D,t=new D,e=new st;return function(i,r=null,o=null){const{start:l,end:c}=i,u=this.points;let f,a=1/0;for(let d=0;d<3;d++){const p=(d+1)%3;e.start.copy(u[d]),e.end.copy(u[p]),Cn(e,i,s,t),f=s.distanceToSquared(t),f<a&&(a=f,r&&r.copy(s),o&&o.copy(t))}return this.closestPointToPoint(l,s),f=l.distanceToSquared(s),f<a&&(a=f,r&&r.copy(s),o&&o.copy(l)),this.closestPointToPoint(c,s),f=c.distanceToSquared(s),f<a&&(a=f,r&&r.copy(s),o&&o.copy(c)),Math.sqrt(a)}})();nt.prototype.intersectsTriangle=(function(){const s=new nt,t=new lt,e=new lt,n=new D,i=new D,r=new D,o=new D,l=new st,c=new st,u=new D,f=new Y,a=new Y;function d(m,x,b,A){const B=n;!m.isDegenerateIntoPoint&&!m.isDegenerateIntoSegment?B.copy(m.plane.normal):B.copy(x.plane.normal);const P=m.satBounds,S=m.satAxes;for(let I=1;I<4;I++){const M=P[I],z=S[I];if(t.setFromPoints(z,x.points),M.isSeparated(t)||(o.copy(B).cross(z),t.setFromPoints(o,m.points),e.setFromPoints(o,x.points),t.isSeparated(e)))return!1}const T=x.satBounds,_=x.satAxes;for(let I=1;I<4;I++){const M=T[I],z=_[I];if(t.setFromPoints(z,m.points),M.isSeparated(t)||(o.crossVectors(B,z),t.setFromPoints(o,m.points),e.setFromPoints(o,x.points),t.isSeparated(e)))return!1}return b&&(A||console.warn("ExtendedTriangle.intersectsTriangle: Triangles are coplanar which does not support an output edge. Setting edge to 0, 0, 0."),b.start.set(0,0,0),b.end.set(0,0,0)),!0}function p(m,x,b,A,B,P,S,T,_,I,M){let z=S/(S-T);I.x=A+(B-A)*z,M.start.subVectors(x,m).multiplyScalar(z).add(m),z=S/(S-_),I.y=A+(P-A)*z,M.end.subVectors(b,m).multiplyScalar(z).add(m)}function y(m,x,b,A,B,P,S,T,_,I,M){if(B>0)p(m.c,m.a,m.b,A,x,b,_,S,T,I,M);else if(P>0)p(m.b,m.a,m.c,b,x,A,T,S,_,I,M);else if(T*_>0||S!=0)p(m.a,m.b,m.c,x,b,A,S,T,_,I,M);else if(T!=0)p(m.b,m.a,m.c,b,x,A,T,S,_,I,M);else if(_!=0)p(m.c,m.a,m.b,A,x,b,_,S,T,I,M);else return!0;return!1}function g(m,x,b,A){const B=x.degenerateSegment,P=m.plane.distanceToPoint(B.start),S=m.plane.distanceToPoint(B.end);return j(P)?j(S)?d(m,x,b,A):(b&&(b.start.copy(B.start),b.end.copy(B.start)),m.containsPoint(B.start)):j(S)?(b&&(b.start.copy(B.end),b.end.copy(B.end)),m.containsPoint(B.end)):m.plane.intersectLine(B,n)!=null?(b&&(b.start.copy(n),b.end.copy(n)),m.containsPoint(n)):!1}function v(m,x,b){const A=x.a;return j(m.plane.distanceToPoint(A))&&m.containsPoint(A)?(b&&(b.start.copy(A),b.end.copy(A)),!0):!1}function w(m,x,b){const A=m.degenerateSegment,B=x.a;return A.closestPointToPoint(B,!0,n),B.distanceToSquared(n)<Yn?(b&&(b.start.copy(B),b.end.copy(B)),!0):!1}function h(m,x,b,A){if(m.isDegenerateIntoSegment)if(x.isDegenerateIntoSegment){const B=m.degenerateSegment,P=x.degenerateSegment,S=i,T=r;B.delta(S),P.delta(T);const _=n.subVectors(P.start,B.start),I=S.x*T.y-S.y*T.x;if(j(I))return!1;const M=(_.x*T.y-_.y*T.x)/I,z=-(S.x*_.y-S.y*_.x)/I;if(M<0||M>1||z<0||z>1)return!1;const E=B.start.z+S.z*M,F=P.start.z+T.z*z;return j(E-F)?(b&&(b.start.copy(B.start).addScaledVector(S,M),b.end.copy(B.start).addScaledVector(S,M)),!0):!1}else return x.isDegenerateIntoPoint?w(m,x,b):g(x,m,b,A);else{if(m.isDegenerateIntoPoint)return x.isDegenerateIntoPoint?x.a.distanceToSquared(m.a)<Yn?(b&&(b.start.copy(m.a),b.end.copy(m.a)),!0):!1:x.isDegenerateIntoSegment?w(x,m,b):v(x,m,b);if(x.isDegenerateIntoPoint)return v(m,x,b);if(x.isDegenerateIntoSegment)return g(m,x,b,A)}}return function(x,b=null,A=!1){this.needsUpdate&&this.update(),x.isExtendedTriangle?x.needsUpdate&&x.update():(s.copy(x),s.update(),x=s);const B=h(this,x,b,A);if(B!==void 0)return B;const P=this.plane,S=x.plane;let T=S.distanceToPoint(this.a),_=S.distanceToPoint(this.b),I=S.distanceToPoint(this.c);j(T)&&(T=0),j(_)&&(_=0),j(I)&&(I=0);const M=T*_,z=T*I;if(M>0&&z>0)return!1;let E=P.distanceToPoint(x.a),F=P.distanceToPoint(x.b),le=P.distanceToPoint(x.c);j(E)&&(E=0),j(F)&&(F=0),j(le)&&(le=0);const Nn=E*F,Ln=E*le;if(Nn>0&&Ln>0)return!1;i.copy(P.normal),r.copy(S.normal);const $e=i.cross(r);let Xe=0,Ye=Math.abs($e.x);const Hn=Math.abs($e.y);Hn>Ye&&(Ye=Hn,Xe=1),Math.abs($e.z)>Ye&&(Xe=2);const It=Ls[Xe],ts=this.a[It],es=this.b[It],ns=this.c[It],is=x.a[It],ss=x.b[It],os=x.c[It];if(y(this,ts,es,ns,M,z,T,_,I,f,l))return d(this,x,b,A);if(y(x,is,ss,os,Nn,Ln,E,F,le,a,c))return d(this,x,b,A);if(f.y<f.x){const Ze=f.y;f.y=f.x,f.x=Ze,u.copy(l.start),l.start.copy(l.end),l.end.copy(u)}if(a.y<a.x){const Ze=a.y;a.y=a.x,a.x=Ze,u.copy(c.start),c.start.copy(c.end),c.end.copy(u)}return f.y<a.x||a.y<f.x?!1:(b&&(a.x>f.x?b.start.copy(c.start):b.start.copy(l.start),a.y<f.y?b.end.copy(c.end):b.end.copy(l.end)),!0)}})();nt.prototype.distanceToPoint=(function(){const s=new D;return function(e){return this.closestPointToPoint(e,s),e.distanceTo(s)}})();nt.prototype.distanceToTriangle=(function(){const s=new D,t=new D,e=["a","b","c"],n=new st,i=new st;return function(o,l=null,c=null){const u=l||c?n:null;if(this.intersectsTriangle(o,u,!0))return(l||c)&&(l&&u.getCenter(l),c&&u.getCenter(c)),0;let f=1/0;for(let a=0;a<3;a++){let d;const p=e[a],y=o[p];this.closestPointToPoint(y,s),d=y.distanceToSquared(s),d<f&&(f=d,l&&l.copy(s),c&&c.copy(y));const g=this[p];o.closestPointToPoint(g,s),d=g.distanceToSquared(s),d<f&&(f=d,l&&l.copy(g),c&&c.copy(s))}for(let a=0;a<3;a++){const d=e[a],p=e[(a+1)%3];n.set(this[d],this[p]);for(let y=0;y<3;y++){const g=e[y],v=e[(y+1)%3];i.set(o[g],o[v]),Cn(n,i,s,t);const w=s.distanceToSquared(t);w<f&&(f=w,l&&l.copy(s),c&&c.copy(t))}}return Math.sqrt(f)}})();class K{constructor(t,e,n){this.isOrientedBox=!0,this.min=new D,this.max=new D,this.matrix=new W,this.invMatrix=new W,this.points=new Array(8).fill().map(()=>new D),this.satAxes=new Array(3).fill().map(()=>new D),this.satBounds=new Array(3).fill().map(()=>new lt),this.alignedSatBounds=new Array(3).fill().map(()=>new lt),this.needsUpdate=!1,t&&this.min.copy(t),e&&this.max.copy(e),n&&this.matrix.copy(n)}set(t,e,n){this.min.copy(t),this.max.copy(e),this.matrix.copy(n),this.needsUpdate=!0}copy(t){this.min.copy(t.min),this.max.copy(t.max),this.matrix.copy(t.matrix),this.needsUpdate=!0}}K.prototype.update=(function(){return function(){const t=this.matrix,e=this.min,n=this.max,i=this.points;for(let u=0;u<=1;u++)for(let f=0;f<=1;f++)for(let a=0;a<=1;a++){const d=1*u|2*f|4*a,p=i[d];p.x=u?n.x:e.x,p.y=f?n.y:e.y,p.z=a?n.z:e.z,p.applyMatrix4(t)}const r=this.satBounds,o=this.satAxes,l=i[0];for(let u=0;u<3;u++){const f=o[u],a=r[u],d=1<<u,p=i[d];f.subVectors(l,p),a.setFromPoints(f,i)}const c=this.alignedSatBounds;c[0].setFromPointsField(i,"x"),c[1].setFromPointsField(i,"y"),c[2].setFromPointsField(i,"z"),this.invMatrix.copy(this.matrix).invert(),this.needsUpdate=!1}})();K.prototype.intersectsBox=(function(){const s=new lt;return function(e){this.needsUpdate&&this.update();const n=e.min,i=e.max,r=this.satBounds,o=this.satAxes,l=this.alignedSatBounds;if(s.min=n.x,s.max=i.x,l[0].isSeparated(s)||(s.min=n.y,s.max=i.y,l[1].isSeparated(s))||(s.min=n.z,s.max=i.z,l[2].isSeparated(s)))return!1;for(let c=0;c<3;c++){const u=o[c],f=r[c];if(s.setFromBox(u,e),f.isSeparated(s))return!1}return!0}})();K.prototype.intersectsTriangle=(function(){const s=new nt,t=new Array(3),e=new lt,n=new lt,i=new D;return function(o){this.needsUpdate&&this.update(),o.isExtendedTriangle?o.needsUpdate&&o.update():(s.copy(o),s.update(),o=s);const l=this.satBounds,c=this.satAxes;t[0]=o.a,t[1]=o.b,t[2]=o.c;for(let d=0;d<3;d++){const p=l[d],y=c[d];if(e.setFromPoints(y,t),p.isSeparated(e))return!1}const u=o.satBounds,f=o.satAxes,a=this.points;for(let d=0;d<3;d++){const p=u[d],y=f[d];if(e.setFromPoints(y,a),p.isSeparated(e))return!1}for(let d=0;d<3;d++){const p=c[d];for(let y=0;y<4;y++){const g=f[y];if(i.crossVectors(p,g),e.setFromPoints(i,t),n.setFromPoints(i,a),e.isSeparated(n))return!1}}return!0}})();K.prototype.closestPointToPoint=(function(){return function(t,e){return this.needsUpdate&&this.update(),e.copy(t).applyMatrix4(this.invMatrix).clamp(this.min,this.max).applyMatrix4(this.matrix),e}})();K.prototype.distanceToPoint=(function(){const s=new D;return function(e){return this.closestPointToPoint(e,s),e.distanceTo(s)}})();K.prototype.distanceToBox=(function(){const s=["x","y","z"],t=new Array(12).fill().map(()=>new st),e=new Array(12).fill().map(()=>new st),n=new D,i=new D;return function(o,l=0,c=null,u=null){if(this.needsUpdate&&this.update(),this.intersectsBox(o))return(c||u)&&(o.getCenter(i),this.closestPointToPoint(i,n),o.closestPointToPoint(n,i),c&&c.copy(n),u&&u.copy(i)),0;const f=l*l,a=o.min,d=o.max,p=this.points;let y=1/0;for(let v=0;v<8;v++){const w=p[v];i.copy(w).clamp(a,d);const h=w.distanceToSquared(i);if(h<y&&(y=h,c&&c.copy(w),u&&u.copy(i),h<f))return Math.sqrt(h)}let g=0;for(let v=0;v<3;v++)for(let w=0;w<=1;w++)for(let h=0;h<=1;h++){const m=(v+1)%3,x=(v+2)%3,b=w<<m|h<<x,A=1<<v|w<<m|h<<x,B=p[b],P=p[A];t[g].set(B,P);const T=s[v],_=s[m],I=s[x],M=e[g],z=M.start,E=M.end;z[T]=a[T],z[_]=w?a[_]:d[_],z[I]=h?a[I]:d[_],E[T]=d[T],E[_]=w?a[_]:d[_],E[I]=h?a[I]:d[_],g++}for(let v=0;v<=1;v++)for(let w=0;w<=1;w++)for(let h=0;h<=1;h++){i.x=v?d.x:a.x,i.y=w?d.y:a.y,i.z=h?d.z:a.z,this.closestPointToPoint(i,n);const m=i.distanceToSquared(n);if(m<y&&(y=m,c&&c.copy(n),u&&u.copy(i),m<f))return Math.sqrt(m)}for(let v=0;v<12;v++){const w=t[v];for(let h=0;h<12;h++){const m=e[h];Cn(w,m,n,i);const x=n.distanceToSquared(i);if(x<y&&(y=x,c&&c.copy(n),u&&u.copy(i),x<f))return Math.sqrt(x)}}return Math.sqrt(y)}})();class Hs extends ae{constructor(){super(()=>new nt)}}const tt=new Hs,kt=new D,en=new D;function Us(s,t,e={},n=0,i=1/0){const r=n*n,o=i*i;let l=1/0,c=null;if(s.shapecast({boundsTraverseOrder:f=>(kt.copy(t).clamp(f.min,f.max),kt.distanceToSquared(t)),intersectsBounds:(f,a,d)=>d<l&&d<o,intersectsTriangle:(f,a)=>{f.closestPointToPoint(t,kt);const d=t.distanceToSquared(kt);return d<l&&(en.copy(kt),l=d,c=a),d<r}}),l===1/0)return null;const u=Math.sqrt(l);return e.point?e.point.copy(en):e.point=en.clone(),e.distance=u,e.faceIndex=c,e}const pe=parseInt(oe)>=169,ks=parseInt(oe)<=161,yt=new D,xt=new D,gt=new D,he=new Y,me=new Y,ye=new Y,Zn=new D,Gn=new D,Kn=new D,Ot=new D;function Os(s,t,e,n,i,r,o,l){let c;if(r===Ci?c=s.intersectTriangle(n,e,t,!0,i):c=s.intersectTriangle(t,e,n,r!==rs,i),c===null)return null;const u=s.origin.distanceTo(i);return u<o||u>l?null:{distance:u,point:i.clone()}}function jn(s,t,e,n,i,r,o,l,c,u,f){yt.fromBufferAttribute(t,r),xt.fromBufferAttribute(t,o),gt.fromBufferAttribute(t,l);const a=Os(s,yt,xt,gt,Ot,c,u,f);if(a){if(n){he.fromBufferAttribute(n,r),me.fromBufferAttribute(n,o),ye.fromBufferAttribute(n,l),a.uv=new Y;const p=G.getInterpolation(Ot,yt,xt,gt,he,me,ye,a.uv);pe||(a.uv=p)}if(i){he.fromBufferAttribute(i,r),me.fromBufferAttribute(i,o),ye.fromBufferAttribute(i,l),a.uv1=new Y;const p=G.getInterpolation(Ot,yt,xt,gt,he,me,ye,a.uv1);pe||(a.uv1=p),ks&&(a.uv2=a.uv1)}if(e){Zn.fromBufferAttribute(e,r),Gn.fromBufferAttribute(e,o),Kn.fromBufferAttribute(e,l),a.normal=new D;const p=G.getInterpolation(Ot,yt,xt,gt,Zn,Gn,Kn,a.normal);a.normal.dot(s.direction)>0&&a.normal.multiplyScalar(-1),pe||(a.normal=p)}const d={a:r,b:o,c:l,normal:new D,materialIndex:0};if(G.getNormal(yt,xt,gt,d.normal),a.face=d,a.faceIndex=r,pe){const p=new D;G.getBarycoord(Ot,yt,xt,gt,p),a.barycoord=p}}return a}function Jn(s){return s&&s.isMaterial?s.side:s}function We(s,t,e,n,i,r,o){const l=n*3;let c=l+0,u=l+1,f=l+2;const{index:a,groups:d}=s;s.index&&(c=a.getX(c),u=a.getX(u),f=a.getX(f));const{position:p,normal:y,uv:g,uv1:v}=s.attributes;if(Array.isArray(t)){const w=n*3;for(let h=0,m=d.length;h<m;h++){const{start:x,count:b,materialIndex:A}=d[h];if(w>=x&&w<x+b){const B=Jn(t[A]),P=jn(e,p,y,g,v,c,u,f,B,r,o);if(P)if(P.faceIndex=n,P.face.materialIndex=A,i)i.push(P);else return P}}}else{const w=Jn(t),h=jn(e,p,y,g,v,c,u,f,w,r,o);if(h)if(h.faceIndex=n,h.face.materialIndex=0,i)i.push(h);else return h}return null}function N(s,t,e,n){const i=s.a,r=s.b,o=s.c;let l=t,c=t+1,u=t+2;e&&(l=e.getX(l),c=e.getX(c),u=e.getX(u)),i.x=n.getX(l),i.y=n.getY(l),i.z=n.getZ(l),r.x=n.getX(c),r.y=n.getY(c),r.z=n.getZ(c),o.x=n.getX(u),o.y=n.getY(u),o.z=n.getZ(u)}const qt=new D,Wt=new D,$t=new D,Qn=new Y,ti=new Y,ei=new Y;function Oo(s,t,e,n){const i=t.getIndex().array,r=t.getAttribute("position"),o=t.getAttribute("uv"),l=i[e*3],c=i[e*3+1],u=i[e*3+2];qt.fromBufferAttribute(r,l),Wt.fromBufferAttribute(r,c),$t.fromBufferAttribute(r,u);let f=0;const a=t.groups,d=e*3;for(let g=0,v=a.length;g<v;g++){const w=a[g],{start:h,count:m}=w;if(d>=h&&d<h+m){f=w.materialIndex;break}}const p=n&&n.barycoord?n.barycoord:new D;G.getBarycoord(s,qt,Wt,$t,p);let y=null;return o&&(Qn.fromBufferAttribute(o,l),ti.fromBufferAttribute(o,c),ei.fromBufferAttribute(o,u),n&&n.uv?y=n.uv:y=new Y,G.getInterpolation(s,qt,Wt,$t,Qn,ti,ei,y)),n?(n.face||(n.face={}),n.face.a=l,n.face.b=c,n.face.c=u,n.face.materialIndex=f,n.face.normal||(n.face.normal=new D),G.getNormal(qt,Wt,$t,n.face.normal),y&&(n.uv=y),n.barycoord=p,n):{face:{a:l,b:c,c:u,materialIndex:f,normal:G.getNormal(qt,Wt,$t,new D)},uv:y,barycoord:p}}function qs(s,t,e,n,i,r,o,l){const{geometry:c,_indirectBuffer:u}=s;for(let f=n,a=n+i;f<a;f++)We(c,t,e,f,r,o,l)}function Ws(s,t,e,n,i,r,o){const{geometry:l,_indirectBuffer:c}=s;let u=1/0,f=null;for(let a=n,d=n+i;a<d;a++){let p;p=We(l,t,e,a,null,r,o),p&&p.distance<u&&(f=p,u=p.distance)}return f}function $s(s,t,e,n,i,r,o){const{geometry:l}=e,{index:c}=l,u=l.attributes.position;for(let f=s,a=t+s;f<a;f++){let d;if(d=f,N(o,d*3,c,u),o.needsUpdate=!0,n(o,d,i,r))return!0}return!1}function Xs(s,t=null){t&&Array.isArray(t)&&(t=new Set(t));const e=s.geometry,n=e.index?e.index.array:null,i=e.attributes.position;let r,o,l,c,u=0;const f=s._roots;for(let d=0,p=f.length;d<p;d++)r=f[d],o=new Uint32Array(r),l=new Uint16Array(r),c=new Float32Array(r),a(0,u),u+=r.byteLength;function a(d,p,y=!1){const g=d*2;if(R(g,l)){const v=H(d,o),w=X(g,l);let h=1/0,m=1/0,x=1/0,b=-1/0,A=-1/0,B=-1/0;for(let P=3*v,S=3*(v+w);P<S;P++){let T=n[P];const _=i.getX(T),I=i.getY(T),M=i.getZ(T);_<h&&(h=_),_>b&&(b=_),I<m&&(m=I),I>A&&(A=I),M<x&&(x=M),M>B&&(B=M)}return c[d+0]!==h||c[d+1]!==m||c[d+2]!==x||c[d+3]!==b||c[d+4]!==A||c[d+5]!==B?(c[d+0]=h,c[d+1]=m,c[d+2]=x,c[d+3]=b,c[d+4]=A,c[d+5]=B,!0):!1}else{const v=U(d),w=k(d,o);let h=y,m=!1,x=!1;if(t){if(!h){const T=v/L+p/q,_=w/L+p/q;m=t.has(T),x=t.has(_),h=!m&&!x}}else m=!0,x=!0;const b=h||m,A=h||x;let B=!1;b&&(B=a(v,p,h));let P=!1;A&&(P=a(w,p,h));const S=B||P;if(S)for(let T=0;T<3;T++){const _=v+T,I=w+T,M=c[_],z=c[_+3],E=c[I],F=c[I+3];c[d+T]=M<E?M:E,c[d+T+3]=z>F?z:F}return S}}}function mt(s,t,e,n,i){let r,o,l,c,u,f;const a=1/e.direction.x,d=1/e.direction.y,p=1/e.direction.z,y=e.origin.x,g=e.origin.y,v=e.origin.z;let w=t[s],h=t[s+3],m=t[s+1],x=t[s+3+1],b=t[s+2],A=t[s+3+2];return a>=0?(r=(w-y)*a,o=(h-y)*a):(r=(h-y)*a,o=(w-y)*a),d>=0?(l=(m-g)*d,c=(x-g)*d):(l=(x-g)*d,c=(m-g)*d),r>c||l>o||((l>r||isNaN(r))&&(r=l),(c<o||isNaN(o))&&(o=c),p>=0?(u=(b-v)*p,f=(A-v)*p):(u=(A-v)*p,f=(b-v)*p),r>f||u>o)?!1:((u>r||r!==r)&&(r=u),(f<o||o!==o)&&(o=f),r<=i&&o>=n)}function Ys(s,t,e,n,i,r,o,l){const{geometry:c,_indirectBuffer:u}=s;for(let f=n,a=n+i;f<a;f++){let d=u?u[f]:f;We(c,t,e,d,r,o,l)}}function Zs(s,t,e,n,i,r,o){const{geometry:l,_indirectBuffer:c}=s;let u=1/0,f=null;for(let a=n,d=n+i;a<d;a++){let p;p=We(l,t,e,c?c[a]:a,null,r,o),p&&p.distance<u&&(f=p,u=p.distance)}return f}function Gs(s,t,e,n,i,r,o){const{geometry:l}=e,{index:c}=l,u=l.attributes.position;for(let f=s,a=t+s;f<a;f++){let d;if(d=e.resolveTriangleIndex(f),N(o,d*3,c,u),o.needsUpdate=!0,n(o,d,i,r))return!0}return!1}function Ks(s,t,e,n,i,r,o){C.setBuffer(s._roots[t]),Tn(0,s,e,n,i,r,o),C.clearBuffer()}function Tn(s,t,e,n,i,r,o){const{float32Array:l,uint16Array:c,uint32Array:u}=C,f=s*2;if(R(f,c)){const d=H(s,u),p=X(f,c);qs(t,e,n,d,p,i,r,o)}else{const d=U(s);mt(d,l,n,r,o)&&Tn(d,t,e,n,i,r,o);const p=k(s,u);mt(p,l,n,r,o)&&Tn(p,t,e,n,i,r,o)}}const js=["x","y","z"];function Js(s,t,e,n,i,r){C.setBuffer(s._roots[t]);const o=Pn(0,s,e,n,i,r);return C.clearBuffer(),o}function Pn(s,t,e,n,i,r){const{float32Array:o,uint16Array:l,uint32Array:c}=C;let u=s*2;if(R(u,l)){const a=H(s,c),d=X(u,l);return Ws(t,e,n,a,d,i,r)}else{const a=Ue(s,c),d=js[a],y=n.direction[d]>=0;let g,v;y?(g=U(s),v=k(s,c)):(g=k(s,c),v=U(s));const h=mt(g,o,n,i,r)?Pn(g,t,e,n,i,r):null;if(h){const b=h.point[d];if(y?b<=o[v+a]:b>=o[v+a+3])return h}const x=mt(v,o,n,i,r)?Pn(v,t,e,n,i,r):null;return h&&x?h.distance<=x.distance?h:x:h||x||null}}const xe=new Z,zt=new nt,Et=new nt,Xt=new W,ni=new K,ge=new K;function Qs(s,t,e,n){C.setBuffer(s._roots[t]);const i=In(0,s,e,n);return C.clearBuffer(),i}function In(s,t,e,n,i=null){const{float32Array:r,uint16Array:o,uint32Array:l}=C;let c=s*2;if(i===null&&(e.boundingBox||e.computeBoundingBox(),ni.set(e.boundingBox.min,e.boundingBox.max,n),i=ni),R(c,o)){const f=t.geometry,a=f.index,d=f.attributes.position,p=e.index,y=e.attributes.position,g=H(s,l),v=X(c,o);if(Xt.copy(n).invert(),e.boundsTree)return V(s,r,ge),ge.matrix.copy(Xt),ge.needsUpdate=!0,e.boundsTree.shapecast({intersectsBounds:h=>ge.intersectsBox(h),intersectsTriangle:h=>{h.a.applyMatrix4(n),h.b.applyMatrix4(n),h.c.applyMatrix4(n),h.needsUpdate=!0;for(let m=g*3,x=(v+g)*3;m<x;m+=3)if(N(Et,m,a,d),Et.needsUpdate=!0,h.intersectsTriangle(Et))return!0;return!1}});{const w=Oe(e);for(let h=g*3,m=(v+g)*3;h<m;h+=3){N(zt,h,a,d),zt.a.applyMatrix4(Xt),zt.b.applyMatrix4(Xt),zt.c.applyMatrix4(Xt),zt.needsUpdate=!0;for(let x=0,b=w*3;x<b;x+=3)if(N(Et,x,p,y),Et.needsUpdate=!0,zt.intersectsTriangle(Et))return!0}}}else{const f=U(s),a=k(s,l);return V(f,r,xe),!!(i.intersectsBox(xe)&&In(f,t,e,n,i)||(V(a,r,xe),i.intersectsBox(xe)&&In(a,t,e,n,i)))}}const be=new W,nn=new K,Yt=new K,to=new D,eo=new D,no=new D,io=new D;function so(s,t,e,n={},i={},r=0,o=1/0){t.boundingBox||t.computeBoundingBox(),nn.set(t.boundingBox.min,t.boundingBox.max,e),nn.needsUpdate=!0;const l=s.geometry,c=l.attributes.position,u=l.index,f=t.attributes.position,a=t.index,d=tt.getPrimitive(),p=tt.getPrimitive();let y=to,g=eo,v=null,w=null;i&&(v=no,w=io);let h=1/0,m=null,x=null;return be.copy(e).invert(),Yt.matrix.copy(be),s.shapecast({boundsTraverseOrder:b=>nn.distanceToBox(b),intersectsBounds:(b,A,B)=>B<h&&B<o?(A&&(Yt.min.copy(b.min),Yt.max.copy(b.max),Yt.needsUpdate=!0),!0):!1,intersectsRange:(b,A)=>{if(t.boundsTree)return t.boundsTree.shapecast({boundsTraverseOrder:P=>Yt.distanceToBox(P),intersectsBounds:(P,S,T)=>T<h&&T<o,intersectsRange:(P,S)=>{for(let T=P,_=P+S;T<_;T++){N(p,3*T,a,f),p.a.applyMatrix4(e),p.b.applyMatrix4(e),p.c.applyMatrix4(e),p.needsUpdate=!0;for(let I=b,M=b+A;I<M;I++){N(d,3*I,u,c),d.needsUpdate=!0;const z=d.distanceToTriangle(p,y,v);if(z<h&&(g.copy(y),w&&w.copy(v),h=z,m=I,x=T),z<r)return!0}}}});{const B=Oe(t);for(let P=0,S=B;P<S;P++){N(p,3*P,a,f),p.a.applyMatrix4(e),p.b.applyMatrix4(e),p.c.applyMatrix4(e),p.needsUpdate=!0;for(let T=b,_=b+A;T<_;T++){N(d,3*T,u,c),d.needsUpdate=!0;const I=d.distanceToTriangle(p,y,v);if(I<h&&(g.copy(y),w&&w.copy(v),h=I,m=T,x=P),I<r)return!0}}}}}),tt.releasePrimitive(d),tt.releasePrimitive(p),h===1/0?null:(n.point?n.point.copy(g):n.point=g.clone(),n.distance=h,n.faceIndex=m,i&&(i.point?i.point.copy(w):i.point=w.clone(),i.point.applyMatrix4(be),g.applyMatrix4(be),i.distance=g.sub(i.point).length(),i.faceIndex=x),n)}function oo(s,t=null){t&&Array.isArray(t)&&(t=new Set(t));const e=s.geometry,n=e.index?e.index.array:null,i=e.attributes.position;let r,o,l,c,u=0;const f=s._roots;for(let d=0,p=f.length;d<p;d++)r=f[d],o=new Uint32Array(r),l=new Uint16Array(r),c=new Float32Array(r),a(0,u),u+=r.byteLength;function a(d,p,y=!1){const g=d*2;if(R(g,l)){const v=H(d,o),w=X(g,l);let h=1/0,m=1/0,x=1/0,b=-1/0,A=-1/0,B=-1/0;for(let P=v,S=v+w;P<S;P++){const T=3*s.resolveTriangleIndex(P);for(let _=0;_<3;_++){let I=T+_;I=n?n[I]:I;const M=i.getX(I),z=i.getY(I),E=i.getZ(I);M<h&&(h=M),M>b&&(b=M),z<m&&(m=z),z>A&&(A=z),E<x&&(x=E),E>B&&(B=E)}}return c[d+0]!==h||c[d+1]!==m||c[d+2]!==x||c[d+3]!==b||c[d+4]!==A||c[d+5]!==B?(c[d+0]=h,c[d+1]=m,c[d+2]=x,c[d+3]=b,c[d+4]=A,c[d+5]=B,!0):!1}else{const v=U(d),w=k(d,o);let h=y,m=!1,x=!1;if(t){if(!h){const T=v/L+p/q,_=w/L+p/q;m=t.has(T),x=t.has(_),h=!m&&!x}}else m=!0,x=!0;const b=h||m,A=h||x;let B=!1;b&&(B=a(v,p,h));let P=!1;A&&(P=a(w,p,h));const S=B||P;if(S)for(let T=0;T<3;T++){const _=v+T,I=w+T,M=c[_],z=c[_+3],E=c[I],F=c[I+3];c[d+T]=M<E?M:E,c[d+T+3]=z>F?z:F}return S}}}function ro(s,t,e,n,i,r,o){C.setBuffer(s._roots[t]),Sn(0,s,e,n,i,r,o),C.clearBuffer()}function Sn(s,t,e,n,i,r,o){const{float32Array:l,uint16Array:c,uint32Array:u}=C,f=s*2;if(R(f,c)){const d=H(s,u),p=X(f,c);Ys(t,e,n,d,p,i,r,o)}else{const d=U(s);mt(d,l,n,r,o)&&Sn(d,t,e,n,i,r,o);const p=k(s,u);mt(p,l,n,r,o)&&Sn(p,t,e,n,i,r,o)}}const co=["x","y","z"];function ao(s,t,e,n,i,r){C.setBuffer(s._roots[t]);const o=_n(0,s,e,n,i,r);return C.clearBuffer(),o}function _n(s,t,e,n,i,r){const{float32Array:o,uint16Array:l,uint32Array:c}=C;let u=s*2;if(R(u,l)){const a=H(s,c),d=X(u,l);return Zs(t,e,n,a,d,i,r)}else{const a=Ue(s,c),d=co[a],y=n.direction[d]>=0;let g,v;y?(g=U(s),v=k(s,c)):(g=k(s,c),v=U(s));const h=mt(g,o,n,i,r)?_n(g,t,e,n,i,r):null;if(h){const b=h.point[d];if(y?b<=o[v+a]:b>=o[v+a+3])return h}const x=mt(v,o,n,i,r)?_n(v,t,e,n,i,r):null;return h&&x?h.distance<=x.distance?h:x:h||x||null}}const ve=new Z,Vt=new nt,Ct=new nt,Zt=new W,ii=new K,we=new K;function lo(s,t,e,n){C.setBuffer(s._roots[t]);const i=Mn(0,s,e,n);return C.clearBuffer(),i}function Mn(s,t,e,n,i=null){const{float32Array:r,uint16Array:o,uint32Array:l}=C;let c=s*2;if(i===null&&(e.boundingBox||e.computeBoundingBox(),ii.set(e.boundingBox.min,e.boundingBox.max,n),i=ii),R(c,o)){const f=t.geometry,a=f.index,d=f.attributes.position,p=e.index,y=e.attributes.position,g=H(s,l),v=X(c,o);if(Zt.copy(n).invert(),e.boundsTree)return V(s,r,we),we.matrix.copy(Zt),we.needsUpdate=!0,e.boundsTree.shapecast({intersectsBounds:h=>we.intersectsBox(h),intersectsTriangle:h=>{h.a.applyMatrix4(n),h.b.applyMatrix4(n),h.c.applyMatrix4(n),h.needsUpdate=!0;for(let m=g,x=v+g;m<x;m++)if(N(Ct,3*t.resolveTriangleIndex(m),a,d),Ct.needsUpdate=!0,h.intersectsTriangle(Ct))return!0;return!1}});{const w=Oe(e);for(let h=g,m=v+g;h<m;h++){const x=t.resolveTriangleIndex(h);N(Vt,3*x,a,d),Vt.a.applyMatrix4(Zt),Vt.b.applyMatrix4(Zt),Vt.c.applyMatrix4(Zt),Vt.needsUpdate=!0;for(let b=0,A=w*3;b<A;b+=3)if(N(Ct,b,p,y),Ct.needsUpdate=!0,Vt.intersectsTriangle(Ct))return!0}}}else{const f=U(s),a=k(s,l);return V(f,r,ve),!!(i.intersectsBox(ve)&&Mn(f,t,e,n,i)||(V(a,r,ve),i.intersectsBox(ve)&&Mn(a,t,e,n,i)))}}const Be=new W,sn=new K,Gt=new K,uo=new D,fo=new D,po=new D,ho=new D;function mo(s,t,e,n={},i={},r=0,o=1/0){t.boundingBox||t.computeBoundingBox(),sn.set(t.boundingBox.min,t.boundingBox.max,e),sn.needsUpdate=!0;const l=s.geometry,c=l.attributes.position,u=l.index,f=t.attributes.position,a=t.index,d=tt.getPrimitive(),p=tt.getPrimitive();let y=uo,g=fo,v=null,w=null;i&&(v=po,w=ho);let h=1/0,m=null,x=null;return Be.copy(e).invert(),Gt.matrix.copy(Be),s.shapecast({boundsTraverseOrder:b=>sn.distanceToBox(b),intersectsBounds:(b,A,B)=>B<h&&B<o?(A&&(Gt.min.copy(b.min),Gt.max.copy(b.max),Gt.needsUpdate=!0),!0):!1,intersectsRange:(b,A)=>{if(t.boundsTree){const B=t.boundsTree;return B.shapecast({boundsTraverseOrder:P=>Gt.distanceToBox(P),intersectsBounds:(P,S,T)=>T<h&&T<o,intersectsRange:(P,S)=>{for(let T=P,_=P+S;T<_;T++){const I=B.resolveTriangleIndex(T);N(p,3*I,a,f),p.a.applyMatrix4(e),p.b.applyMatrix4(e),p.c.applyMatrix4(e),p.needsUpdate=!0;for(let M=b,z=b+A;M<z;M++){const E=s.resolveTriangleIndex(M);N(d,3*E,u,c),d.needsUpdate=!0;const F=d.distanceToTriangle(p,y,v);if(F<h&&(g.copy(y),w&&w.copy(v),h=F,m=M,x=T),F<r)return!0}}}})}else{const B=Oe(t);for(let P=0,S=B;P<S;P++){N(p,3*P,a,f),p.a.applyMatrix4(e),p.b.applyMatrix4(e),p.c.applyMatrix4(e),p.needsUpdate=!0;for(let T=b,_=b+A;T<_;T++){const I=s.resolveTriangleIndex(T);N(d,3*I,u,c),d.needsUpdate=!0;const M=d.distanceToTriangle(p,y,v);if(M<h&&(g.copy(y),w&&w.copy(v),h=M,m=T,x=P),M<r)return!0}}}}}),tt.releasePrimitive(d),tt.releasePrimitive(p),h===1/0?null:(n.point?n.point.copy(g):n.point=g.clone(),n.distance=h,n.faceIndex=m,i&&(i.point?i.point.copy(w):i.point=w.clone(),i.point.applyMatrix4(Be),g.applyMatrix4(Be),i.distance=g.sub(i.point).length(),i.faceIndex=x),n)}function si(s,t,e){return s===null?null:(s.point.applyMatrix4(t.matrixWorld),s.distance=s.point.distanceTo(e.ray.origin),s.object=t,s)}const Ae=new K,Te=new re,oi=new D,ri=new W,ci=new D,on=["getX","getY","getZ"];class Pt extends qe{static serialize(t,e={}){e={cloneBuffers:!0,...e};const n=t.geometry,i=t._roots,r=t._indirectBuffer,o=n.getIndex(),l={version:1,roots:null,index:null,indirectBuffer:null};return e.cloneBuffers?(l.roots=i.map(c=>c.slice()),l.index=o?o.array.slice():null,l.indirectBuffer=r?r.slice():null):(l.roots=i,l.index=o?o.array:null,l.indirectBuffer=r),l}static deserialize(t,e,n={}){n={setIndex:!0,indirect:!!t.indirectBuffer,...n};const{index:i,roots:r,indirectBuffer:o}=t;t.version||(console.warn("MeshBVH.deserialize: Serialization format has been changed and will be fixed up. It is recommended to regenerate any stored serialized data."),c(r));const l=new Pt(e,{...n,[se]:!0});if(l._roots=r,l._indirectBuffer=o||null,n.setIndex){const u=e.getIndex();if(u===null){const f=new pt(t.index,1,!1);e.setIndex(f)}else u.array!==i&&(u.array.set(i),u.needsUpdate=!0)}return l;function c(u){for(let f=0;f<u.length;f++){const a=u[f],d=new Uint32Array(a),p=new Uint16Array(a);for(let y=0,g=a.byteLength/q;y<g;y++){const v=L*y,w=2*v;R(w,p)||(d[v+6]=d[v+6]/L-y)}}}}get primitiveStride(){return 3}get resolveTriangleIndex(){return this.resolvePrimitiveIndex}constructor(t,e={}){e.maxLeafTris&&(console.warn('MeshBVH: "maxLeafTris" option has been deprecated. Use "targetLeafSize", instead.'),e={...e,targetLeafSize:e.maxLeafTris}),super(t,e)}shiftTriangleOffsets(t){return super.shiftPrimitiveOffsets(t)}writePrimitiveBounds(t,e,n){const i=this.geometry,r=this._indirectBuffer,o=i.attributes.position,l=i.index?i.index.array:null,u=(r?r[t]:t)*3;let f=u+0,a=u+1,d=u+2;l&&(f=l[f],a=l[a],d=l[d]);for(let p=0;p<3;p++){const y=o[on[p]](f),g=o[on[p]](a),v=o[on[p]](d);let w=y;g<w&&(w=g),v<w&&(w=v);let h=y;g>h&&(h=g),v>h&&(h=v),e[n+p]=w,e[n+p+3]=h}return e}computePrimitiveBounds(t,e,n){const i=this.geometry,r=this._indirectBuffer,o=i.attributes.position,l=i.index?i.index.array:null,c=o.normalized;if(t<0||e+t-n.offset>n.length/6)throw new Error("MeshBVH: compute triangle bounds range is invalid.");const u=o.array,f=o.offset||0;let a=3;o.isInterleavedBufferAttribute&&(a=o.data.stride);const d=["getX","getY","getZ"],p=n.offset;for(let y=t,g=t+e;y<g;y++){const w=(r?r[y]:y)*3,h=(y-p)*6;let m=w+0,x=w+1,b=w+2;l&&(m=l[m],x=l[x],b=l[b]),c||(m=m*a+f,x=x*a+f,b=b*a+f);for(let A=0;A<3;A++){let B,P,S;c?(B=o[d[A]](m),P=o[d[A]](x),S=o[d[A]](b)):(B=u[m+A],P=u[x+A],S=u[b+A]);let T=B;P<T&&(T=P),S<T&&(T=S);let _=B;P>_&&(_=P),S>_&&(_=S);const I=(_-T)/2,M=A*2;n[h+M+0]=T+I,n[h+M+1]=I+(Math.abs(T)+I)*Re}}return n}raycastObject3D(t,e,n=[]){const{material:i}=t;if(i===void 0)return;ri.copy(t.matrixWorld).invert(),Te.copy(e.ray).applyMatrix4(ri),ci.setFromMatrixScale(t.matrixWorld),oi.copy(Te.direction).multiply(ci);const r=oi.length(),o=e.near/r,l=e.far/r;if(e.firstHitOnly===!0){let c=this.raycastFirst(Te,i,o,l);c=si(c,t,e),c&&n.push(c)}else{const c=this.raycast(Te,i,o,l);for(let u=0,f=c.length;u<f;u++){const a=si(c[u],t,e);a&&n.push(a)}}return n}refit(t=null){return(this.indirect?oo:Xs)(this,t)}raycast(t,e=mn,n=0,i=1/0){const r=this._roots,o=[],l=this.indirect?ro:Ks;for(let c=0,u=r.length;c<u;c++)l(this,c,e,t,o,n,i);return o}raycastFirst(t,e=mn,n=0,i=1/0){const r=this._roots;let o=null;const l=this.indirect?ao:Js;for(let c=0,u=r.length;c<u;c++){const f=l(this,c,e,t,n,i);f!=null&&(o==null||f.distance<o.distance)&&(o=f)}return o}intersectsGeometry(t,e){let n=!1;const i=this._roots,r=this.indirect?lo:Qs;for(let o=0,l=i.length;o<l&&(n=r(this,o,t,e),!n);o++);return n}shapecast(t){const e=tt.getPrimitive(),n=super.shapecast({...t,intersectsPrimitive:t.intersectsTriangle,scratchPrimitive:e,iterate:this.indirect?Gs:$s});return tt.releasePrimitive(e),n}bvhcast(t,e,n){let{intersectsRanges:i,intersectsTriangles:r}=n;const o=tt.getPrimitive(),l=this.geometry.index,c=this.geometry.attributes.position,u=this.indirect?y=>{const g=this.resolveTriangleIndex(y);N(o,g*3,l,c)}:y=>{N(o,y*3,l,c)},f=tt.getPrimitive(),a=t.geometry.index,d=t.geometry.attributes.position,p=t.indirect?y=>{const g=t.resolveTriangleIndex(y);N(f,g*3,a,d)}:y=>{N(f,y*3,a,d)};if(r){if(!(t instanceof Pt))throw new Error('MeshBVH: "intersectsTriangles" callback can only be used with another MeshBVH.');const y=(g,v,w,h,m,x,b,A)=>{for(let B=w,P=w+h;B<P;B++){p(B),f.a.applyMatrix4(e),f.b.applyMatrix4(e),f.c.applyMatrix4(e),f.needsUpdate=!0;for(let S=g,T=g+v;S<T;S++)if(u(S),o.needsUpdate=!0,r(o,f,S,B,m,x,b,A))return!0}return!1};if(i){const g=i;i=function(v,w,h,m,x,b,A,B){return g(v,w,h,m,x,b,A,B)?!0:y(v,w,h,m,x,b,A,B)}}else i=y}return super.bvhcast(t,e,{intersectsRanges:i})}intersectsBox(t,e){return Ae.set(t.min,t.max,e),Ae.needsUpdate=!0,this.shapecast({intersectsBounds:n=>Ae.intersectsBox(n),intersectsTriangle:n=>Ae.intersectsTriangle(n)})}intersectsSphere(t){return this.shapecast({intersectsBounds:e=>t.intersectsBox(e),intersectsTriangle:e=>e.intersectsSphere(t)})}closestPointToGeometry(t,e,n={},i={},r=0,o=1/0){return(this.indirect?mo:so)(this,t,e,n,i,r,o)}closestPointToPoint(t,e={},n=0,i=1/0){return Us(this,t,e,n,i)}}const ai=new W,Ft=new re,li=new ae(()=>new st),rn=new D,ui=new D,Pe=new Z,cn=new D,fi=["getX","getY","getZ"];class yo extends qe{get primitiveStride(){return 2}writePrimitiveBounds(t,e,n){const i=this._indirectBuffer,{geometry:r,primitiveStride:o}=this,l=r.attributes.position,c=r.index,u=c?c.count:l.count;let a=(i?i[t]:t)*o,d=(a+1)%u;c&&(a=c.getX(a),d=c.getX(d));for(let p=0;p<3;p++){const y=l[fi[p]](a),g=l[fi[p]](d),v=y<g?y:g,w=y>g?y:g;e[n+p]=v,e[n+p+3]=w}return e}shapecast(t){const e=li.getPrimitive(),n=super.shapecast({...t,intersectsPrimitive:t.intersectsLine,scratchPrimitive:e,iterate:go});return li.releasePrimitive(e),n}raycastObject3D(t,e,n=[]){const{matrixWorld:i}=t,{firstHitOnly:r}=e;ai.copy(i).invert(),Ft.copy(e.ray).applyMatrix4(ai);const l=e.params.Line.threshold/((t.scale.x+t.scale.y+t.scale.z)/3),c=l*l;let u=null,f=1/0;return this.shapecast({boundsTraverseOrder:a=>a.distanceToPoint(Ft.origin),intersectsBounds:a=>{if(Pe.copy(a).expandByScalar(l),r){if(!Ft.intersectBox(Pe,cn))return et;let d;return Pe.containsPoint(Ft.origin)?d=0:(cn.applyMatrix4(i),d=e.ray.origin.distanceTo(cn)),d<f?ht:et}else return Ft.intersectsBox(Pe)?ht:et},intersectsLine:(a,d)=>{if(Ft.distanceSqToSegment(a.start,a.end,rn,ui)>c)return;rn.applyMatrix4(t.matrixWorld);const y=e.ray.origin.distanceTo(rn);y<e.near||y>e.far||r&&y>=f||(f=y,d=this.resolvePrimitiveIndex(d),u={distance:y,point:ui.clone().applyMatrix4(i),index:d*this.primitiveStride,face:null,faceIndex:null,barycoord:null,object:t},r||n.push(u))}}),r&&u&&n.push(u),n}}class xo extends yo{get primitiveStride(){return 1}constructor(t,e={}){e={...e,indirect:!0},super(t,e)}}class qo extends xo{getRootRanges(...t){const e=super.getRootRanges(...t);return e.forEach(n=>n.count--),e}}function go(s,t,e,n,i,r,o){const{geometry:l,primitiveStride:c}=e,{index:u}=l,f=l.attributes.position,a=u?u.count:f.count;for(let d=s,p=t+s;d<p;d++){let g=e.resolvePrimitiveIndex(d)*c,v=(g+1)%a;if(u&&(g=u.getX(g),v=u.getX(v)),o.start.fromBufferAttribute(f,g),o.end.fromBufferAttribute(f,v),n(o,d,i,r))return!0}return!1}const di=new W,bt=new re,pi=new ae(()=>new D),Ie=new Z,an=new D;class Wo extends qe{get primitiveStride(){return 1}writePrimitiveBounds(t,e,n){const i=this._indirectBuffer,{geometry:r}=this,o=r.attributes.position,l=r.index;let c=i?i[t]:t;l&&(c=l.getX(c));const u=o.getX(c),f=o.getY(c),a=o.getZ(c);return e[n+0]=u,e[n+1]=f,e[n+2]=a,e[n+3]=u,e[n+4]=f,e[n+5]=a,e}shapecast(t){const e=pi.getPrimitive(),n=super.shapecast({...t,intersectsPrimitive:t.intersectsPoint,scratchPrimitive:e,iterate:bo});return pi.releasePrimitive(e),n}raycastObject3D(t,e,n=[]){const{geometry:i}=this,{matrixWorld:r}=t,{firstHitOnly:o}=e;di.copy(r).invert(),bt.copy(e.ray).applyMatrix4(di);const c=e.params.Points.threshold/((t.scale.x+t.scale.y+t.scale.z)/3),u=c*c;let f=null,a=1/0;return this.shapecast({boundsTraverseOrder:d=>d.distanceToPoint(bt.origin),intersectsBounds:d=>{if(Ie.copy(d).expandByScalar(c),o){if(!bt.intersectBox(Ie,an))return et;let p;return Ie.containsPoint(bt.origin)?p=0:(an.applyMatrix4(r),p=e.ray.origin.distanceTo(an)),p<a?ht:et}else return bt.intersectsBox(Ie)?ht:et},intersectsPoint:(d,p)=>{const y=bt.distanceSqToPoint(d);if(y<u){const g=new D;bt.closestPointToPoint(d,g),g.applyMatrix4(r);const v=e.ray.origin.distanceTo(g);if(v<e.near||v>e.far||o&&v>=a)return;a=v,p=this.resolvePrimitiveIndex(p),f={distance:v,distanceToRay:Math.sqrt(y),point:g,index:i.index?i.index.getX(p):p,face:null,faceIndex:null,barycoord:null,object:t},o||n.push(f)}}}),o&&f&&n.push(f),n}}function bo(s,t,e,n,i,r,o){const{geometry:l}=e,{index:c}=l,u=l.attributes.position;for(let f=s,a=t+s;f<a;f++){const d=e.resolvePrimitiveIndex(f),p=c?c.array[d]:d;if(o.fromBufferAttribute(u,p),n(o,f,i,r))return!0}return!1}const J=new Tt,O=new W,Kt=new W,hi=new Z,Rt=new Fi,at=new D,jt=new re,Q=new ce,mi={};class $o extends $i{constructor(t,e={}){e={precise:!1,includeInstances:!0,matrixWorld:Array.isArray(t)?new W:t.matrixWorld,targetLeafSize:1,...e},super();const n=new Set;Zi(t,n);const i=Array.from(n),r=Math.ceil(Math.log2(i.length)),o=(1<<r)-1;this.objects=i,this.idBits=r,this.idMask=o,this.primitiveBuffer=null,this.primitiveBufferStride=1,this.precise=e.precise,this.includeInstances=e.includeInstances,this.matrixWorld=e.matrixWorld,this.init(e)}getObjectFromId(t){const{idMask:e,objects:n}=this,i=Dn(t,e);return n[i]}getInstanceFromId(t){const{idMask:e,idBits:n}=this;return zn(t,n,e)}init(t){const{objects:e,idBits:n,matrixWorld:i}=this;Kt.copy(i).invert(),this.primitiveBuffer=new Uint32Array(this._countPrimitives(e)),this._fillPrimitiveBuffer(e,n,this.primitiveBuffer),super.init(t)}refit(...t){Kt.copy(this.matrixWorld).invert(),super.refit(...t)}writePrimitiveBounds(t,e,n){const{primitiveBuffer:i}=this;this._getPrimitiveBoundingBox(i[t],Kt,hi);const{min:r,max:o}=hi;e[n+0]=r.x,e[n+1]=r.y,e[n+2]=r.z,e[n+3]=o.x,e[n+4]=o.y,e[n+5]=o.z}getRootRanges(){return[{offset:0,count:this.primitiveBuffer.length}]}shapecast(t){return super.shapecast({...t,intersectsPrimitive:t.intersectsObject,scratchPrimitive:null,iterate:vo})}raycast(t,e=[]){const{matrixWorld:n,includeInstances:i}=this,{firstHitOnly:r}=t,o=[];Kt.copy(n).invert(),jt.copy(t.ray).applyMatrix4(Kt);let l=1/0,c=null;return this.shapecast({boundsTraverseOrder:u=>u.distanceToPoint(jt.origin),intersectsBounds:u=>{if(r){if(!jt.intersectBox(u,at))return et;let f;return u.containsPoint(jt.origin)?f=0:(at.applyMatrix4(n),f=t.ray.origin.distanceTo(at)),f<l?ht:et}else return jt.intersectsBox(u)?ht:et},intersectsObject(u,f){if(u.visible){if(o.length=0,u.isInstancedMesh&&i)Q.geometry=u.geometry,Q.material=u.material,u.getMatrixAt(f,Q.matrixWorld),Q.matrixWorld.premultiply(u.matrixWorld),Q.raycast(t,o),o.forEach(a=>{a.object=u,a.instanceId=f}),Q.material=null;else if(u.isBatchedMesh&&i){if(!u.getVisibleAt(f))return;const a=u.getGeometryIdAt(f),d=u.getGeometryRangeAt(a,mi);J.index=u.geometry.index,J.attributes=u.geometry.attributes,J.setDrawRange(d.start,d.count),Q.geometry=J,Q.material=u.material,u.getMatrixAt(f,Q.matrixWorld),Q.matrixWorld.premultiply(u.matrixWorld),Q.raycast(t,o),o.forEach(p=>{p.object=u,p.batchId=f}),Q.material=null,J.index=null,J.attributes=null,J.setDrawRange(0,1/0)}else u.raycast(t,o);r?o.forEach(a=>{a.distance<l&&(l=a.distance,c=a)}):e.push(...o)}}}),r&&c&&e.push(c),e}_getPrimitiveBoundingBox(t,e,n){const{objects:i,idMask:r,idBits:o,precise:l,includeInstances:c}=this,u=Dn(t,r),f=zn(t,o,r),a=i[u];if(!c&&(a.isInstancedMesh||a.isBatchedMesh))a.boundingBox||a.computeBoundingBox(),a.boundingSphere||a.computeBoundingSphere(),O.copy(a.matrixWorld).premultiply(e),Rt.copy(a.boundingSphere).applyMatrix4(O),n.copy(a.boundingBox).applyMatrix4(O),ln(n,Rt);else if(l)if(a.isInstancedMesh)a.getMatrixAt(f,O),O.premultiply(a.matrixWorld).premultiply(e),yi(a.geometry,O,n);else if(a.isBatchedMesh){const d=a.getGeometryIdAt(f),p=a.getGeometryRangeAt(d,mi);J.index=a.geometry.index,J.attributes=a.geometry.attributes,J.setDrawRange(p.start,p.count),a.getMatrixAt(f,O),O.premultiply(a.matrixWorld).premultiply(e),yi(J,O,n),J.attributes=null}else O.copy(a.matrixWorld).premultiply(e),n.setFromObject(a,!0).applyMatrix4(e);else if(a.isInstancedMesh)a.geometry.boundingBox||a.geometry.computeBoundingBox(),a.geometry.boundingSphere||a.geometry.computeBoundingSphere(),a.getMatrixAt(f,O),O.premultiply(a.matrixWorld).premultiply(e),Rt.copy(a.geometry.boundingSphere).applyMatrix4(O),n.copy(a.geometry.boundingBox).applyMatrix4(O),ln(n,Rt);else if(a.isBatchedMesh){const d=a.getGeometryIdAt(f);a.getMatrixAt(f,O),O.premultiply(a.matrixWorld).premultiply(e),a.getBoundingSphereAt(d,Rt).applyMatrix4(O),a.getBoundingBoxAt(d,n).applyMatrix4(O),ln(n,Rt)}else n.setFromObject(a,!1).applyMatrix4(e)}_countPrimitives(t){const{includeInstances:e}=this;let n=0;return t.forEach(i=>{if(i.isInstancedMesh&&e)n+=i.count;else if(i.isBatchedMesh&&e){if(!("instanceCount"in i))throw new Error("ObjectBVH: Three.js revision >= r169 is required to use BatchedMesh.");n+=i.instanceCount}else n++}),n}_fillPrimitiveBuffer(t,e,n){const{includeInstances:i}=this;let r=0;t.forEach((o,l)=>{if(o.isInstancedMesh&&i){const c=o.count;for(let u=0;u<c;u++)n[r]=u<<e|l,r++}else if(o.isBatchedMesh&&i){const{instanceCount:c,maxInstanceCount:u}=o;let f=0,a=0;for(;f<c&&a<u;){try{o.getVisibleAt(a),n[r]=a<<e|l,f++,r++}catch{}a++}}else n[r]=l,r++})}}function Dn(s,t){return s&t}function zn(s,t,e){return(s&~e)>>>t}function Zi(s,t=new Set){Array.isArray(s)?s.forEach(e=>Zi(e,t)):s.traverse(e=>{(e.isMesh||e.isLine||e.isPoints)&&t.add(e)})}function yi(s,t,e){e.makeEmpty();const n=s.drawRange,i=s.index,r=s.attributes.position,o=n.start,l=i?i.count:r.count,c=Math.min(l-o,n.count);for(let u=o,f=o+c;u<f;u++){let a=u;i&&(a=i.getX(a)),at.fromBufferAttribute(r,a).applyMatrix4(t),e.expandByPoint(at)}return e}function vo(s,t,e,n,i,r){const{primitiveBuffer:o,objects:l,idMask:c,idBits:u}=e;for(let f=s,a=t+s;f<a;f++){const d=o[f],p=Dn(d,c),y=zn(d,u,c),g=l[p];if(n(g,y,i,r))return!0}return!1}function ln(s,t){at.copy(t.center).addScalar(-t.radius),s.min.max(at),at.copy(t.center).addScalar(t.radius),s.max.min(at)}const xi=new D,gi=new D,bi=new D,ot=new re,vi=new W,vt=new D,un=new D,wo=["x","y","z"],Se=parseInt(oe)>=169,Bo=parseInt(oe)<=161,_e=new Y,Me=new Y,De=new Y,wi=new D,Bi=new D,Ai=new D;class Xo extends qe{get primitiveStride(){return 3}constructor(t,e={}){if(!t.isMesh)throw new Error("SkinnedMeshBVH: First argument must be a Mesh.");super(t.geometry,{...e,[se]:!0}),this.mesh=t,e[se]||this.init(e)}writePrimitiveBounds(t,e,n){const{mesh:i,geometry:r}=this,o=this._indirectBuffer,l=r.index?r.index.array:null,u=(o?o[t]:t)*3;let f=u+0,a=u+1,d=u+2;l&&(f=l[f],a=l[a],d=l[d]),i.getVertexPosition(f,xi),i.getVertexPosition(a,gi),i.getVertexPosition(d,bi);for(let p=0;p<3;p++){const y=wo[p],g=xi[y],v=gi[y],w=bi[y];let h=g;v<h&&(h=v),w<h&&(h=w);let m=g;v>m&&(m=v),w>m&&(m=w),e[n+p]=h,e[n+p+3]=m}return e}shapecast(t){const e=new nt;return super.shapecast({...t,intersectsPrimitive:t.intersectsTriangle,scratchPrimitive:e,iterate:Ao})}raycastObject3D(t,e,n=[]){const{material:i}=t;if(i===void 0)return;const{matrixWorld:r}=t,{firstHitOnly:o}=e;vi.copy(r).invert(),ot.copy(e.ray).applyMatrix4(vi);let l=null,c=1/0;return this.shapecast({boundsTraverseOrder:u=>u.distanceToPoint(ot.origin),intersectsBounds:u=>{if(o){if(!ot.intersectBox(u,un))return et;let f;return u.containsPoint(ot.origin)?f=0:(un.applyMatrix4(r),f=e.ray.origin.distanceTo(un)),f<c?ht:et}else return ot.intersectsBox(u)?ht:et},intersectsTriangle:(u,f)=>{let a=null;if(i.side===mn?a=ot.intersectTriangle(u.a,u.b,u.c,!0,vt):i.side===Ci?a=ot.intersectTriangle(u.c,u.b,u.a,!0,vt):a=ot.intersectTriangle(u.a,u.b,u.c,!1,vt),!a)return;a=a.clone().applyMatrix4(r);const d=e.ray.origin.distanceTo(a);if(d>=e.near&&d<=e.far){if(o&&d>=c)return;const{geometry:p}=this,{index:y}=p,g=this.resolvePrimitiveIndex(f),v=g*3;let w=v+0,h=v+1,m=v+2;y&&(w=y.array[w],h=y.array[h],m=y.array[m]);const x={distance:d,point:a.clone(),object:t,uv:null,uv1:null,normal:null,face:{a:w,b:h,c:m,normal:G.getNormal(u.a,u.b,u.c,new D),materialIndex:0},faceIndex:g};if(Se){const P=new D;G.getBarycoord(vt,u.a,u.b,u.c,P),x.barycoord=P}const b=p.attributes.uv,A=p.attributes.uv1,B=p.attributes.normal;if(b){_e.fromBufferAttribute(b,w),Me.fromBufferAttribute(b,h),De.fromBufferAttribute(b,m),x.uv=new Y;const P=G.getInterpolation(vt,u.a,u.b,u.c,_e,Me,De,x.uv);Se||(x.uv=P)}if(A){_e.fromBufferAttribute(A,w),Me.fromBufferAttribute(A,h),De.fromBufferAttribute(A,m),x.uv1=new Y;const P=G.getInterpolation(vt,u.a,u.b,u.c,_e,Me,De,x.uv1);Se||(x.uv1=P),Bo&&(x.uv2=x.uv1)}if(B){wi.fromBufferAttribute(B,w),Bi.fromBufferAttribute(B,h),Ai.fromBufferAttribute(B,m),x.normal=new D;const P=G.getInterpolation(vt,u.a,u.b,u.c,wi,Bi,Ai,x.normal);x.normal.dot(ot.direction)>0&&x.normal.multiplyScalar(-1),Se||(x.normal=P)}c=x.distance,l=x,o||n.push(x)}}}),o&&l&&n.push(l),n}}function Ao(s,t,e,n,i,r,o){const{mesh:l,geometry:c}=e,u=c.index?c.index.array:null;for(let f=s,a=t+s;f<a;f++){const d=e.resolvePrimitiveIndex(f);let p=3*d+0,y=3*d+1,g=3*d+2;if(u&&(p=u[p],y=u[y],g=u[g]),l.getVertexPosition(p,o.a),l.getVertexPosition(y,o.b),l.getVertexPosition(g,o.c),o.needsUpdate=!0,n(o,f,i,r))return!0}return!1}const Ti=new Z,Pi=new W,fn=new D;class To extends us{get isMesh(){return!this.displayEdges}get isLineSegments(){return this.displayEdges}get isLine(){return this.displayEdges}getVertexPosition(...t){return ce.prototype.getVertexPosition.call(this,...t)}constructor(t,e,n=10,i=0){super(),this.material=e,this.geometry=new Tt,this.name="BVHRootHelper",this.depth=n,this.displayParents=!1,this.bvh=t,this.displayEdges=!0,this._group=i}raycast(){}intersectsFrustum(t){return t.intersectsObject(this)}update(){const t=this.bvh;this.geometry.dispose(),this.visible=!1,t&&(this.geometry=this.getGeometry(t),this.visible=!0)}getGeometry(t){const e=this._group;let n=null;if(e!==-1)n=this.getBVHBoundPositions(t,e);else{const o=t._roots.map((u,f)=>this.getBVHBoundPositions(t,f)),l=o.reduce((u,f)=>u+f.length,0);n=new Float32Array(l);let c=0;o.forEach(u=>{n.set(u,c),c+=u.length})}const i=this.getBVHBoundIndices(n),r=new Tt;return r.setIndex(new pt(i,1,!1)),r.setAttribute("position",new pt(n,3,!1)),r}getBVHBoundIndices(t){const e=t.length/24;let n,i;this.displayEdges?i=new Uint8Array([0,4,1,5,2,6,3,7,0,2,1,3,4,6,5,7,0,1,2,3,4,5,6,7]):i=new Uint8Array([0,1,2,2,1,3,4,6,5,6,7,5,1,4,5,0,4,1,2,3,6,3,7,6,0,2,4,2,6,4,1,5,3,3,5,7]),t.length>65535?n=new Uint32Array(i.length*e):n=new Uint16Array(i.length*e);const r=i.length;for(let o=0;o<e;o++){const l=o*8,c=o*r;for(let u=0;u<r;u++)n[c+u]=l+i[u]}return n}getBVHBoundPositions(t,e=0,n=null){const i=this.depth-1,r=this.displayParents;let o=0;t.traverse((u,f)=>{if(u>=i||f)return o++,!0;r&&o++},e);let l=0;const c=new Float32Array(24*o);return t.traverse((u,f,a)=>{const d=u>=i||f;if(d||r){V(0,a,Ti);const{min:p,max:y}=Ti;for(let g=-1;g<=1;g+=2){const v=g<0?p.x:y.x;for(let w=-1;w<=1;w+=2){const h=w<0?p.y:y.y;for(let m=-1;m<=1;m+=2){const x=m<0?p.z:y.z;fn.set(v,h,x),n&&fn.applyMatrix4(n),fn.toArray(c,l),l+=3}}}return d}},e),c}}class Fn extends cs{get color(){return this.edgeMaterial.color}get opacity(){return this.edgeMaterial.opacity}set opacity(t){this.edgeMaterial.opacity=t,this.meshMaterial.opacity=t}get objectIndex(){return console.warn('BVHHelper: "objectIndex" has been renamed "instanceId".'),this.instanceId}set objectIndex(t){console.warn('BVHHelper: "objectIndex" has been renamed "instanceId".'),this.instanceId=t}constructor(t=null,e=null,n=10){t instanceof Pt&&(n=e||10,e=t,t=null),typeof e=="number"&&(n=e,e=null),super(),this.name="BVHHelper",this.depth=n,this.mesh=t,this.bvh=e,this.displayParents=!1,this.displayEdges=!0,this.instanceId=0,this._roots=[];const i=new as({color:65416,transparent:!0,opacity:.3,depthWrite:!1}),r=new ls({color:65416,transparent:!0,opacity:.3,depthWrite:!1});r.color=i.color,this.edgeMaterial=i,this.meshMaterial=r,this.update()}update(){const t=this.mesh,e=this.instanceId;let n=this.bvh||t.boundsTree||t.geometry&&t.geometry.boundsTree||null;if(t&&t.isBatchedMesh&&t.boundsTrees&&!n&&e>=0){const r=t._drawInfo[e];r&&(n=t.boundsTrees[r.geometryIndex]||n)}const i=n?n._roots.length:0;for(;this._roots.length>i;){const r=this._roots.pop();r.geometry.dispose(),this.remove(r)}for(let r=0;r<i;r++){const{depth:o,edgeMaterial:l,meshMaterial:c,displayParents:u,displayEdges:f}=this;if(r>=this._roots.length){const d=new To(n,l,o,r);this.add(d),this._roots.push(d)}const a=this._roots[r];a.bvh=n,a.depth=o,a.displayParents=u,a.displayEdges=f,a.material=f?l:c,a.update()}}updateMatrixWorld(...t){const e=this.mesh,n=this.parent,i=this.instanceId;e!==null&&(e.updateWorldMatrix(!0,!1),n?this.matrix.copy(n.matrixWorld).invert().multiply(e.matrixWorld):this.matrix.copy(e.matrixWorld),(e.isInstancedMesh||e.isBatchedMesh)&&i>=0&&(e.getMatrixAt(i,Pi),this.matrix.multiply(Pi)),this.matrix.decompose(this.position,this.quaternion,this.scale)),super.updateMatrixWorld(...t)}copy(t){this.depth=t.depth,this.mesh=t.mesh,this.bvh=t.bvh,this.opacity=t.opacity,this.color.copy(t.color)}clone(){return new Fn().copy(this)}dispose(){this.edgeMaterial.dispose(),this.meshMaterial.dispose();const t=this.children;for(let e=0,n=t.length;e<n;e++)t[e].geometry.dispose()}}class Yo extends Fn{constructor(...t){console.warn("MeshBVHHelper: Class has been deprecated. Use BVHHelper instead."),super(...t)}}const dn=new Z,Jt=new Z;function Ii(s){switch(typeof s){case"number":return 8;case"string":return s.length*2;case"boolean":return 4;default:return 0}}function Po(s){return/(Uint|Int|Float)(8|16|32)Array/.test(s.constructor.name)}function Io(s,t){const e={nodeCount:0,leafNodeCount:0,depth:{min:1/0,max:-1/0},primitives:{min:1/0,max:-1/0},splits:[0,0,0],surfaceAreaScore:0};return s.traverse((n,i,r,o,l)=>{const c=r[3]-r[0],u=r[4]-r[1],f=r[5]-r[2],a=2*(c*u+u*f+f*c);e.nodeCount++,i?(e.leafNodeCount++,e.depth.min=Math.min(n,e.depth.min),e.depth.max=Math.max(n,e.depth.max),e.primitives.min=Math.min(l,e.primitives.min),e.primitives.max=Math.max(l,e.primitives.max),e.surfaceAreaScore+=a*Fe*l):(e.splits[o]++,e.surfaceAreaScore+=a*gn)},t),e.primitives.min===1/0&&(e.primitives.min=0,e.primitives.max=0),e.depth.min===1/0&&(e.depth.min=0,e.depth.max=0),e}function Zo(s){return s._roots.map((t,e)=>Io(s,e))}function Go(s){const t=new Set,e=[s];let n=0;for(;e.length;){const i=e.pop();if(!t.has(i)){t.add(i);for(let r in i){if(!Object.hasOwn(i,r))continue;n+=Ii(r);const o=i[r];o&&(typeof o=="object"||typeof o=="function")?Po(o)||Xi()&&o instanceof SharedArrayBuffer||o instanceof ArrayBuffer?n+=o.byteLength:e.push(o):n+=Ii(o)}}}return n}function Ko(s){const t=[],e=new Float32Array(6);let n=!0;return s.traverse((i,r,o,l,c)=>{const u={depth:i,isLeaf:r,boundingData:o,offset:l,count:c};t[i]=u,V(0,o,dn);const f=t[i-1];if(r){s.writePrimitiveRangeBounds(l,c,e,0),Jt.min.set(e[0],e[1],e[2]),Jt.max.set(e[3],e[4],e[5]);const a=dn.containsBox(Jt);console.assert(a,"Leaf bounds does not fully contain primitives."),n=n&&a}if(f){V(0,f.boundingData,Jt);const a=Jt.containsBox(dn);console.assert(a,"Parent bounds does not fully contain child."),n=n&&a}}),n}function jo(s){const t=[];return s.traverse((e,n,i,r,o)=>{const l={bounds:V(0,i,new Z)};n?(l.count=o,l.offset=r):(l.left=null,l.right=null),t[e]=l;const c=t[e-1];c&&(c.left===null?c.left=l:c.right=l)}),t[0]}const So=parseInt(oe)>=166,Nt={Mesh:ce.prototype.raycast,Line:Li.prototype.raycast,LineSegments:Ri.prototype.raycast,LineLoop:Ni.prototype.raycast,Points:Hi.prototype.raycast,BatchedMesh:fs.prototype.raycast},$=new ce,ze=[];function Jo(s,t){if(this.isBatchedMesh)_o.call(this,s,t);else{const{geometry:e}=this;if(e.boundsTree)e.boundsTree.raycastObject3D(this,s,t);else{let n;if(this instanceof ce)n=Nt.Mesh;else if(this instanceof Ri)n=Nt.LineSegments;else if(this instanceof Ni)n=Nt.LineLoop;else if(this instanceof Li)n=Nt.Line;else if(this instanceof Hi)n=Nt.Points;else throw new Error("BVH: Fallback raycast function not found.");n.call(this,s,t)}}}function _o(s,t){if(this.boundsTrees){const e=this.boundsTrees,n=this._drawInfo||this._instanceInfo,i=this._drawRanges||this._geometryInfo,r=this.matrixWorld;$.material=this.material,$.geometry=this.geometry;const o=$.geometry.boundsTree,l=$.geometry.drawRange;$.geometry.boundingSphere===null&&($.geometry.boundingSphere=new Fi);for(let c=0,u=n.length;c<u;c++){if(!this.getVisibleAt(c))continue;const f=n[c].geometryIndex;if($.geometry.boundsTree=e[f],this.getMatrixAt(c,$.matrixWorld).premultiply(r),!$.geometry.boundsTree){this.getBoundingBoxAt(f,$.geometry.boundingBox),this.getBoundingSphereAt(f,$.geometry.boundingSphere);const a=i[f];$.geometry.setDrawRange(a.start,a.count)}$.raycast(s,ze);for(let a=0,d=ze.length;a<d;a++){const p=ze[a];p.object=this,p.batchId=c,t.push(p)}ze.length=0}$.geometry.boundsTree=o,$.geometry.drawRange=l,$.material=null,$.geometry=null}else Nt.BatchedMesh.call(this,s,t)}function Qo(s={}){const{type:t=Pt}=s;return this.boundsTree=new t(this,s),this.boundsTree}function tr(){this.boundsTree=null}function er(s=-1,t={}){if(!So)throw new Error("BatchedMesh: Three r166+ is required to compute bounds trees.");t={...t,range:null};const e=this._drawRanges||this._geometryInfo,n=this._geometryCount;this.boundsTrees||(this.boundsTrees=new Array(n).fill(null));const i=this.boundsTrees;for(;i.length<n;)i.push(null);if(s<0){for(let r=0;r<n;r++)t.range=e[r],i[r]=new Pt(this.geometry,t);return i}else return s<e.length&&(t.range=e[s],i[s]=new Pt(this.geometry,t)),i[s]||null}function nr(s=-1){s<0?this.boundsTrees.fill(null):s<this.boundsTrees.length&&(this.boundsTrees[s]=null)}function Mo(s){switch(s){case 1:return"R";case 2:return"RG";case 3:return"RGBA";case 4:return"RGBA"}throw new Error}function Do(s){switch(s){case 1:return ys;case 2:return ms;case 3:return Le;case 4:return Le}}function Si(s){switch(s){case 1:return hs;case 2:return Ui;case 3:return xn;case 4:return xn}}class Rn extends yn{constructor(){super(),this.minFilter=Lt,this.magFilter=Lt,this.generateMipmaps=!1,this.overrideItemSize=null,this._forcedType=null}updateFrom(t){const e=this.overrideItemSize,n=t.itemSize,i=t.count;if(e!==null){if(n*i%e!==0)throw new Error("VertexAttributeTexture: overrideItemSize must divide evenly into buffer length.");t.itemSize=e,t.count=i*n/e}const r=t.itemSize,o=t.count,l=t.normalized,c=t.array.constructor,u=c.BYTES_PER_ELEMENT;let f=this._forcedType,a=r;if(f===null)switch(c){case Float32Array:f=ee;break;case Uint8Array:case Uint16Array:case Uint32Array:f=ne;break;case Int8Array:case Int16Array:case Int32Array:f=Ce;break}let d,p,y,g,v=Mo(r);switch(f){case ee:y=1,p=Do(r),l&&u===1?(g=c,v+="8",c===Uint8Array?d=Un:(d=kn,v+="_SNORM")):(g=Float32Array,v+="32F",d=ee);break;case Ce:v+=u*8+"I",y=l?Math.pow(2,c.BYTES_PER_ELEMENT*8-1):1,p=Si(r),u===1?(g=Int8Array,d=kn):u===2?(g=Int16Array,d=ps):(g=Int32Array,d=Ce);break;case ne:v+=u*8+"UI",y=l?Math.pow(2,c.BYTES_PER_ELEMENT*8-1):1,p=Si(r),u===1?(g=Uint8Array,d=Un):u===2?(g=Uint16Array,d=ds):(g=Uint32Array,d=ne);break}a===3&&(p===Le||p===xn)&&(a=4);const w=Math.ceil(Math.sqrt(o))||1,h=a*w*w,m=new g(h),x=t.normalized;t.normalized=!1;for(let b=0;b<o;b++){const A=a*b;m[A]=t.getX(b)/y,r>=2&&(m[A+1]=t.getY(b)/y),r>=3&&(m[A+2]=t.getZ(b)/y,a===4&&(m[A+3]=1)),r>=4&&(m[A+3]=t.getW(b)/y)}t.normalized=x,this.internalFormat=v,this.format=p,this.type=d,this.image.width=w,this.image.height=w,this.image.data=m,this.needsUpdate=!0,this.dispose(),t.itemSize=n,t.count=i}}class zo extends Rn{constructor(){super(),this._forcedType=ne}}class ir extends Rn{constructor(){super(),this._forcedType=Ce}}class Eo extends Rn{constructor(){super(),this._forcedType=ee}}class sr{constructor(){this.index=new zo,this.position=new Eo,this.bvhBounds=new yn,this.bvhContents=new yn,this._cachedIndexAttr=null,this.index.overrideItemSize=3}updateFrom(t){const{geometry:e}=t;if(Co(t,this.bvhBounds,this.bvhContents),this.position.updateFrom(e.attributes.position),t.indirect){const n=t._indirectBuffer;if(this._cachedIndexAttr===null||this._cachedIndexAttr.count!==n.length)if(e.index)this._cachedIndexAttr=e.index.clone();else{const i=Yi(ke(e));this._cachedIndexAttr=new pt(i,1,!1)}Vo(e,n,this._cachedIndexAttr),this.index.updateFrom(this._cachedIndexAttr)}else this.index.updateFrom(e.index)}dispose(){const{index:t,position:e,bvhBounds:n,bvhContents:i}=this;t&&t.dispose(),e&&e.dispose(),n&&n.dispose(),i&&i.dispose()}}function Vo(s,t,e){const n=e.array,i=s.index?s.index.array:null;for(let r=0,o=t.length;r<o;r++){const l=3*r,c=3*t[r];for(let u=0;u<3;u++)n[l+u]=i?i[c+u]:c+u}}function Co(s,t,e){const n=s._roots;if(n.length!==1)throw new Error("MeshBVHUniformStruct: Multi-root BVHs not supported.");const i=n[0],r=new Uint16Array(i),o=new Uint32Array(i),l=new Float32Array(i),c=i.byteLength/q,u=2*Math.ceil(Math.sqrt(c/2)),f=new Float32Array(4*u*u),a=Math.ceil(Math.sqrt(c)),d=new Uint32Array(2*a*a);for(let p=0;p<c;p++){const y=p*q/4,g=y*2,v=y;for(let w=0;w<3;w++)f[8*p+0+w]=l[v+0+w],f[8*p+4+w]=l[v+3+w];if(R(g,r)){const w=X(g,r),h=H(y,o),m=vs|w;d[p*2+0]=m,d[p*2+1]=h}else{const w=o[y+6],h=Ue(y,o);d[p*2+0]=h,d[p*2+1]=w}}t.image.data=f,t.image.width=u,t.image.height=u,t.format=Le,t.type=ee,t.internalFormat="RGBA32F",t.minFilter=Lt,t.magFilter=Lt,t.generateMipmaps=!1,t.needsUpdate=!0,t.dispose(),e.image.data=d,e.image.width=a,e.image.height=a,e.format=Ui,e.type=ne,e.internalFormat="RG32UI",e.minFilter=Lt,e.magFilter=Lt,e.generateMipmaps=!1,e.needsUpdate=!0,e.dispose()}const wt=new D,Bt=new D,At=new D,_i=new En,Ee=new D,pn=new D,Mi=new En,Di=new En,Ve=new W,zi=new W;function Qt(s,t){if(!s&&!t)return;const e=s.count===t.count,n=s.normalized===t.normalized,i=s.array.constructor===t.array.constructor,r=s.itemSize===t.itemSize;if(!e||!n||!i||!r)throw new Error}function te(s,t=null){const e=s.array.constructor,n=s.normalized,i=s.itemSize,r=t===null?s.count:t;return new pt(new e(i*r),i,n)}function Gi(s,t,e=0){if(s.isInterleavedBufferAttribute){const n=s.itemSize;for(let i=0,r=s.count;i<r;i++){const o=i+e;t.setX(o,s.getX(i)),n>=2&&t.setY(o,s.getY(i)),n>=3&&t.setZ(o,s.getZ(i)),n>=4&&t.setW(o,s.getW(i))}}else{const n=t.array,i=n.constructor,r=n.BYTES_PER_ELEMENT*s.itemSize*e;new i(n.buffer,r,s.array.length).set(s.array)}}function Fo(s,t,e){const n=s.elements,i=t.elements;for(let r=0,o=i.length;r<o;r++)n[r]+=i[r]*e}function Ei(s,t,e){const n=s.skeleton,i=s.geometry,r=n.bones,o=n.boneInverses;Mi.fromBufferAttribute(i.attributes.skinIndex,t),Di.fromBufferAttribute(i.attributes.skinWeight,t),Ve.elements.fill(0);for(let l=0;l<4;l++){const c=Di.getComponent(l);if(c!==0){const u=Mi.getComponent(l);zi.multiplyMatrices(r[u].matrixWorld,o[u]),Fo(Ve,zi,c)}}return Ve.multiply(s.bindMatrix).premultiply(s.bindMatrixInverse),e.transformDirection(Ve),e}function hn(s,t,e,n,i){Ee.set(0,0,0);for(let r=0,o=s.length;r<o;r++){const l=t[r],c=s[r];l!==0&&(pn.fromBufferAttribute(c,n),e?Ee.addScaledVector(pn,l):Ee.addScaledVector(pn.sub(i),l))}i.add(Ee)}function Ro(s,t={useGroups:!1,updateIndex:!1,skipAttributes:[]},e=new Tt){const n=s[0].index!==null,{useGroups:i=!1,updateIndex:r=!1,skipAttributes:o=[]}=t,l=new Set(Object.keys(s[0].attributes)),c={};let u=0;e.clearGroups();for(let f=0;f<s.length;++f){const a=s[f];let d=0;if(n!==(a.index!==null))throw new Error("StaticGeometryGenerator: All geometries must have compatible attributes; make sure index attribute exists among all geometries, or in none of them.");for(const p in a.attributes){if(!l.has(p))throw new Error('StaticGeometryGenerator: All geometries must have compatible attributes; make sure "'+p+'" attribute exists among all geometries, or in none of them.');c[p]===void 0&&(c[p]=[]),c[p].push(a.attributes[p]),d++}if(d!==l.size)throw new Error("StaticGeometryGenerator: Make sure all geometries have the same number of attributes.");if(i){let p;if(n)p=a.index.count;else if(a.attributes.position!==void 0)p=a.attributes.position.count;else throw new Error("StaticGeometryGenerator: The geometry must have either an index or a position attribute");e.addGroup(u,p,f),u+=p}}if(n){let f=!1;if(!e.index){let a=0;for(let d=0;d<s.length;++d)a+=s[d].index.count;e.setIndex(new pt(new Uint32Array(a),1,!1)),f=!0}if(r||f){const a=e.index;let d=0,p=0;for(let y=0;y<s.length;++y){const g=s[y],v=g.index;if(o[y]!==!0)for(let w=0;w<v.count;++w)a.setX(d,v.getX(w)+p),d++;p+=g.attributes.position.count}}}for(const f in c){const a=c[f];if(!(f in e.attributes)){let y=0;for(const g in a)y+=a[g].count;e.setAttribute(f,te(c[f][0],y))}const d=e.attributes[f];let p=0;for(let y=0,g=a.length;y<g;y++){const v=a[y];o[y]!==!0&&Gi(v,d,p),p+=v.count}}return e}function No(s,t){if(s===null||t===null)return s===t;if(s.length!==t.length)return!1;for(let e=0,n=s.length;e<n;e++)if(s[e]!==t[e])return!1;return!0}function Lo(s){const{index:t,attributes:e}=s;if(t)for(let n=0,i=t.count;n<i;n+=3){const r=t.getX(n),o=t.getX(n+2);t.setX(n,o),t.setX(n+2,r)}else for(const n in e){const i=e[n],r=i.itemSize;for(let o=0,l=i.count;o<l;o+=3)for(let c=0;c<r;c++){const u=i.getComponent(o,c),f=i.getComponent(o+2,c);i.setComponent(o,c,f),i.setComponent(o+2,c,u)}}return s}class Ho{constructor(t){this.matrixWorld=new W,this.geometryHash=null,this.boneMatrices=null,this.primitiveCount=-1,this.mesh=t,this.update()}update(){const t=this.mesh,e=t.geometry,n=t.skeleton,i=(e.index?e.index.count:e.attributes.position.count)/3;if(this.matrixWorld.copy(t.matrixWorld),this.geometryHash=e.attributes.position.version,this.primitiveCount=i,n){n.boneTexture||n.computeBoneTexture(),n.update();const r=n.boneMatrices;!this.boneMatrices||this.boneMatrices.length!==r.length?this.boneMatrices=r.slice():this.boneMatrices.set(r)}else this.boneMatrices=null}didChange(){const t=this.mesh,e=t.geometry,n=(e.index?e.index.count:e.attributes.position.count)/3;return!(this.matrixWorld.equals(t.matrixWorld)&&this.geometryHash===e.attributes.position.version&&No(t.skeleton&&t.skeleton.boneMatrices||null,this.boneMatrices)&&this.primitiveCount===n)}}class or{constructor(t){Array.isArray(t)||(t=[t]);const e=[];t.forEach(n=>{n.traverseVisible(i=>{i.isMesh&&e.push(i)})}),this.meshes=e,this.useGroups=!0,this.applyWorldTransforms=!0,this.attributes=["position","normal","color","tangent","uv","uv2"],this._intermediateGeometry=new Array(e.length).fill().map(()=>new Tt),this._diffMap=new WeakMap}getMaterials(){const t=[];return this.meshes.forEach(e=>{Array.isArray(e.material)?t.push(...e.material):t.push(e.material)}),t}generate(t=new Tt){let e=[];const{meshes:n,useGroups:i,_intermediateGeometry:r,_diffMap:o}=this;for(let l=0,c=n.length;l<c;l++){const u=n[l],f=r[l],a=o.get(u);!a||a.didChange(u)?(this._convertToStaticGeometry(u,f),e.push(!1),a?a.update():o.set(u,new Ho(u))):e.push(!0)}if(r.length===0){t.setIndex(null);const l=t.attributes;for(const c in l)t.deleteAttribute(c);for(const c in this.attributes)t.setAttribute(this.attributes[c],new pt(new Float32Array(0),4,!1))}else Ro(r,{useGroups:i,skipAttributes:e},t);for(const l in t.attributes)t.attributes[l].needsUpdate=!0;return t}_convertToStaticGeometry(t,e=new Tt){const n=t.geometry,i=this.applyWorldTransforms,r=this.attributes.includes("normal"),o=this.attributes.includes("tangent"),l=n.attributes,c=e.attributes;!e.index&&n.index&&(e.index=n.index.clone()),c.position||e.setAttribute("position",te(l.position)),r&&!c.normal&&l.normal&&e.setAttribute("normal",te(l.normal)),o&&!c.tangent&&l.tangent&&e.setAttribute("tangent",te(l.tangent)),Qt(n.index,e.index),Qt(l.position,c.position),r&&Qt(l.normal,c.normal),o&&Qt(l.tangent,c.tangent);const u=l.position,f=r?l.normal:null,a=o?l.tangent:null,d=n.morphAttributes.position,p=n.morphAttributes.normal,y=n.morphAttributes.tangent,g=n.morphTargetsRelative,v=t.morphTargetInfluences,w=new xs;w.getNormalMatrix(t.matrixWorld),n.index&&e.index.array.set(n.index.array);for(let h=0,m=l.position.count;h<m;h++)wt.fromBufferAttribute(u,h),f&&Bt.fromBufferAttribute(f,h),a&&(_i.fromBufferAttribute(a,h),At.fromBufferAttribute(a,h)),v&&(d&&hn(d,v,g,h,wt),p&&hn(p,v,g,h,Bt),y&&hn(y,v,g,h,At)),t.isSkinnedMesh&&(t.applyBoneTransform(h,wt),f&&Ei(t,h,Bt),a&&Ei(t,h,At)),i&&wt.applyMatrix4(t.matrixWorld),c.position.setXYZ(h,wt.x,wt.y,wt.z),f&&(i&&Bt.applyNormalMatrix(w),c.normal.setXYZ(h,Bt.x,Bt.y,Bt.z)),a&&(i&&At.transformDirection(t.matrixWorld),c.tangent.setXYZW(h,At.x,At.y,At.z,_i.w));for(const h in this.attributes){const m=this.attributes[h];m==="position"||m==="tangent"||m==="normal"||!(m in l)||(c[m]||e.setAttribute(m,te(l[m])),Qt(l[m],c[m]),Gi(l[m],c[m]))}return t.matrixWorld.determinant()<0&&Lo(e),e}}const Ki=`

// A stack of uint32 indices can can store the indices for
// a perfectly balanced tree with a depth up to 31. Lower stack
// depth gets higher performance.
//
// However not all trees are balanced. Best value to set this to
// is the trees max depth.
#ifndef BVH_STACK_DEPTH
#define BVH_STACK_DEPTH 60
#endif

#ifndef INFINITY
#define INFINITY 1e20
#endif

// Utilities
uvec4 uTexelFetch1D( usampler2D tex, uint index ) {

	uint width = uint( textureSize( tex, 0 ).x );
	uvec2 uv;
	uv.x = index % width;
	uv.y = index / width;

	return texelFetch( tex, ivec2( uv ), 0 );

}

ivec4 iTexelFetch1D( isampler2D tex, uint index ) {

	uint width = uint( textureSize( tex, 0 ).x );
	uvec2 uv;
	uv.x = index % width;
	uv.y = index / width;

	return texelFetch( tex, ivec2( uv ), 0 );

}

vec4 texelFetch1D( sampler2D tex, uint index ) {

	uint width = uint( textureSize( tex, 0 ).x );
	uvec2 uv;
	uv.x = index % width;
	uv.y = index / width;

	return texelFetch( tex, ivec2( uv ), 0 );

}

vec4 textureSampleBarycoord( sampler2D tex, vec3 barycoord, uvec3 faceIndices ) {

	return
		barycoord.x * texelFetch1D( tex, faceIndices.x ) +
		barycoord.y * texelFetch1D( tex, faceIndices.y ) +
		barycoord.z * texelFetch1D( tex, faceIndices.z );

}

void ndcToCameraRay(
	vec2 coord, mat4 cameraWorld, mat4 invProjectionMatrix,
	out vec3 rayOrigin, out vec3 rayDirection
) {

	// get camera look direction and near plane for camera clipping
	vec4 lookDirection = cameraWorld * vec4( 0.0, 0.0, - 1.0, 0.0 );
	vec4 nearVector = invProjectionMatrix * vec4( 0.0, 0.0, - 1.0, 1.0 );
	float near = abs( nearVector.z / nearVector.w );

	// get the camera direction and position from camera matrices
	vec4 origin = cameraWorld * vec4( 0.0, 0.0, 0.0, 1.0 );
	vec4 direction = invProjectionMatrix * vec4( coord, 0.5, 1.0 );
	direction /= direction.w;
	direction = cameraWorld * direction - origin;

	// slide the origin along the ray until it sits at the near clip plane position
	origin.xyz += direction.xyz * near / dot( direction, lookDirection );

	rayOrigin = origin.xyz;
	rayDirection = direction.xyz;

}
`,ji=`

float dot2( vec3 v ) {

	return dot( v, v );

}

// implementation from https://www.shadertoy.com/view/ttfGWl, though method 2 has been removed
// and is now available at this fork: https://www.shadertoy.com/view/WlB3zW
vec3 closestPointToTriangle( vec3 p, vec3 v0, vec3 v1, vec3 v2, out vec3 barycoord ) {

    vec3 v10 = v1 - v0;
    vec3 v21 = v2 - v1;
    vec3 v02 = v0 - v2;

	vec3 p0 = p - v0;
	vec3 p1 = p - v1;
	vec3 p2 = p - v2;

    vec3 nor = cross( v10, v02 );

    // method 2, in barycentric space
    vec3  q = cross( nor, p0 );
    float d = 1.0 / dot2( nor );
    float u = d * dot( q, v02 );
    float v = d * dot( q, v10 );
    float w = 1.0 - u - v;

	if( u < 0.0 ) {

		w = clamp( dot( p2, v02 ) / dot2( v02 ), 0.0, 1.0 );
		u = 0.0;
		v = 1.0 - w;

	} else if( v < 0.0 ) {

		u = clamp( dot( p0, v10 ) / dot2( v10 ), 0.0, 1.0 );
		v = 0.0;
		w = 1.0 - u;

	} else if( w < 0.0 ) {

		v = clamp( dot( p1, v21 ) / dot2( v21 ), 0.0, 1.0 );
		w = 0.0;
		u = 1.0 - v;

	}

	// output the barycoord in v0, v1, v2 weight order
	barycoord = vec3( w, u, v );
    return u * v1 + v * v2 + w * v0;

}

float distanceToTriangles(
	// geometry info and triangle range
	sampler2D positionAttr, usampler2D indexAttr, uint offset, uint count,

	// point and cut off range
	vec3 point, float closestDistanceSquared,

	// outputs
	inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord, inout float side, inout vec3 outPoint
) {

	bool found = false;
	vec3 localBarycoord;
	for ( uint i = offset, l = offset + count; i < l; i ++ ) {

		uvec3 indices = uTexelFetch1D( indexAttr, i ).xyz;
		vec3 a = texelFetch1D( positionAttr, indices.x ).rgb;
		vec3 b = texelFetch1D( positionAttr, indices.y ).rgb;
		vec3 c = texelFetch1D( positionAttr, indices.z ).rgb;

		// get the closest point and barycoord
		vec3 closestPoint = closestPointToTriangle( point, a, b, c, localBarycoord );
		vec3 delta = point - closestPoint;
		float sqDist = dot2( delta );
		if ( sqDist < closestDistanceSquared ) {

			// set the output results
			closestDistanceSquared = sqDist;
			faceIndices = uvec4( indices.xyz, i );
			faceNormal = normalize( cross( a - b, b - c ) );
			barycoord = localBarycoord;
			outPoint = closestPoint;
			side = sign( dot( faceNormal, delta ) );

		}

	}

	return closestDistanceSquared;

}

float distanceSqToBounds( vec3 point, vec3 boundsMin, vec3 boundsMax ) {

	vec3 clampedPoint = clamp( point, boundsMin, boundsMax );
	vec3 delta = point - clampedPoint;
	return dot( delta, delta );

}

float distanceSqToBVHNodeBoundsPoint( vec3 point, sampler2D bvhBounds, uint currNodeIndex ) {

	uint cni2 = currNodeIndex * 2u;
	vec3 boundsMin = texelFetch1D( bvhBounds, cni2 ).xyz;
	vec3 boundsMax = texelFetch1D( bvhBounds, cni2 + 1u ).xyz;
	return distanceSqToBounds( point, boundsMin, boundsMax );

}

// use a macro to hide the fact that we need to expand the struct into separate fields
#define	bvhClosestPointToPoint(		bvh,		point, maxDistance, faceIndices, faceNormal, barycoord, side, outPoint	)	_bvhClosestPointToPoint(		bvh.position, bvh.index, bvh.bvhBounds, bvh.bvhContents,		point, maxDistance, faceIndices, faceNormal, barycoord, side, outPoint	)

float _bvhClosestPointToPoint(
	// bvh info
	sampler2D bvh_position, usampler2D bvh_index, sampler2D bvh_bvhBounds, usampler2D bvh_bvhContents,

	// point to check
	vec3 point, float maxDistance,

	// output variables
	inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
	inout float side, inout vec3 outPoint
 ) {

	// stack needs to be twice as long as the deepest tree we expect because
	// we push both the left and right child onto the stack every traversal
	int pointer = 0;
	uint stack[ BVH_STACK_DEPTH ];
	stack[ 0 ] = 0u;

	float closestDistanceSquared = maxDistance * maxDistance;
	bool found = false;
	while ( pointer > - 1 && pointer < BVH_STACK_DEPTH ) {

		uint currNodeIndex = stack[ pointer ];
		pointer --;

		// check if we intersect the current bounds
		float boundsHitDistance = distanceSqToBVHNodeBoundsPoint( point, bvh_bvhBounds, currNodeIndex );
		if ( boundsHitDistance > closestDistanceSquared ) {

			continue;

		}

		uvec2 boundsInfo = uTexelFetch1D( bvh_bvhContents, currNodeIndex ).xy;
		bool isLeaf = bool( boundsInfo.x & 0xffff0000u );
		if ( isLeaf ) {

			uint count = boundsInfo.x & 0x0000ffffu;
			uint offset = boundsInfo.y;
			closestDistanceSquared = distanceToTriangles(
				bvh_position, bvh_index, offset, count, point, closestDistanceSquared,

				// outputs
				faceIndices, faceNormal, barycoord, side, outPoint
			);

		} else {

			uint leftIndex = currNodeIndex + 1u;
			uint splitAxis = boundsInfo.x & 0x0000ffffu;
			uint rightIndex = currNodeIndex + boundsInfo.y;
			bool leftToRight = distanceSqToBVHNodeBoundsPoint( point, bvh_bvhBounds, leftIndex ) < distanceSqToBVHNodeBoundsPoint( point, bvh_bvhBounds, rightIndex );//rayDirection[ splitAxis ] >= 0.0;
			uint c1 = leftToRight ? leftIndex : rightIndex;
			uint c2 = leftToRight ? rightIndex : leftIndex;

			// set c2 in the stack so we traverse it later. We need to keep track of a pointer in
			// the stack while we traverse. The second pointer added is the one that will be
			// traversed first
			pointer ++;
			stack[ pointer ] = c2;
			pointer ++;
			stack[ pointer ] = c1;

		}

	}

	return sqrt( closestDistanceSquared );

}
`,Ji=`

#ifndef TRI_INTERSECT_EPSILON
#define TRI_INTERSECT_EPSILON 1e-5
#endif

// Raycasting
bool intersectsBounds( vec3 rayOrigin, vec3 rayDirection, vec3 boundsMin, vec3 boundsMax, out float dist ) {

	// https://www.reddit.com/r/opengl/comments/8ntzz5/fast_glsl_ray_box_intersection/
	// https://tavianator.com/2011/ray_box.html
	vec3 invDir = 1.0 / rayDirection;

	// find intersection distances for each plane
	vec3 tMinPlane = invDir * ( boundsMin - rayOrigin );
	vec3 tMaxPlane = invDir * ( boundsMax - rayOrigin );

	// get the min and max distances from each intersection
	vec3 tMinHit = min( tMaxPlane, tMinPlane );
	vec3 tMaxHit = max( tMaxPlane, tMinPlane );

	// get the furthest hit distance
	vec2 t = max( tMinHit.xx, tMinHit.yz );
	float t0 = max( t.x, t.y );

	// get the minimum hit distance
	t = min( tMaxHit.xx, tMaxHit.yz );
	float t1 = min( t.x, t.y );

	// set distance to 0.0 if the ray starts inside the box
	dist = max( t0, 0.0 );

	return t1 >= dist;

}

bool intersectsTriangle(
	vec3 rayOrigin, vec3 rayDirection, vec3 a, vec3 b, vec3 c,
	out vec3 barycoord, out vec3 norm, out float dist, out float side
) {

	// https://stackoverflow.com/questions/42740765/intersection-between-line-and-triangle-in-3d
	vec3 edge1 = b - a;
	vec3 edge2 = c - a;
	norm = cross( edge1, edge2 );

	float det = - dot( rayDirection, norm );
	float invdet = 1.0 / det;

	vec3 AO = rayOrigin - a;
	vec3 DAO = cross( AO, rayDirection );

	vec4 uvt;
	uvt.x = dot( edge2, DAO ) * invdet;
	uvt.y = - dot( edge1, DAO ) * invdet;
	uvt.z = dot( AO, norm ) * invdet;
	uvt.w = 1.0 - uvt.x - uvt.y;

	// set the hit information
	barycoord = uvt.wxy; // arranged in A, B, C order
	dist = uvt.z;
	side = sign( det );
	norm = side * normalize( norm );

	// add an epsilon to avoid misses between triangles
	uvt += vec4( TRI_INTERSECT_EPSILON );

	return all( greaterThanEqual( uvt, vec4( 0.0 ) ) );

}

bool intersectTriangles(
	// geometry info and triangle range
	sampler2D positionAttr, usampler2D indexAttr, uint offset, uint count,

	// ray
	vec3 rayOrigin, vec3 rayDirection,

	// outputs
	inout float minDistance, inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
	inout float side, inout float dist
) {

	bool found = false;
	vec3 localBarycoord, localNormal;
	float localDist, localSide;
	for ( uint i = offset, l = offset + count; i < l; i ++ ) {

		uvec3 indices = uTexelFetch1D( indexAttr, i ).xyz;
		vec3 a = texelFetch1D( positionAttr, indices.x ).rgb;
		vec3 b = texelFetch1D( positionAttr, indices.y ).rgb;
		vec3 c = texelFetch1D( positionAttr, indices.z ).rgb;

		if (
			intersectsTriangle( rayOrigin, rayDirection, a, b, c, localBarycoord, localNormal, localDist, localSide )
			&& localDist < minDistance
		) {

			found = true;
			minDistance = localDist;

			faceIndices = uvec4( indices.xyz, i );
			faceNormal = localNormal;

			side = localSide;
			barycoord = localBarycoord;
			dist = localDist;

		}

	}

	return found;

}

bool intersectsBVHNodeBounds( vec3 rayOrigin, vec3 rayDirection, sampler2D bvhBounds, uint currNodeIndex, out float dist ) {

	uint cni2 = currNodeIndex * 2u;
	vec3 boundsMin = texelFetch1D( bvhBounds, cni2 ).xyz;
	vec3 boundsMax = texelFetch1D( bvhBounds, cni2 + 1u ).xyz;
	return intersectsBounds( rayOrigin, rayDirection, boundsMin, boundsMax, dist );

}

// use a macro to hide the fact that we need to expand the struct into separate fields
#define	bvhIntersectFirstHit(		bvh,		rayOrigin, rayDirection, faceIndices, faceNormal, barycoord, side, dist	)	_bvhIntersectFirstHit(		bvh.position, bvh.index, bvh.bvhBounds, bvh.bvhContents,		rayOrigin, rayDirection, faceIndices, faceNormal, barycoord, side, dist	)

bool _bvhIntersectFirstHit(
	// bvh info
	sampler2D bvh_position, usampler2D bvh_index, sampler2D bvh_bvhBounds, usampler2D bvh_bvhContents,

	// ray
	vec3 rayOrigin, vec3 rayDirection,

	// output variables split into separate variables due to output precision
	inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
	inout float side, inout float dist
) {

	// stack needs to be twice as long as the deepest tree we expect because
	// we push both the left and right child onto the stack every traversal
	int pointer = 0;
	uint stack[ BVH_STACK_DEPTH ];
	stack[ 0 ] = 0u;

	float triangleDistance = INFINITY;
	bool found = false;
	while ( pointer > - 1 && pointer < BVH_STACK_DEPTH ) {

		uint currNodeIndex = stack[ pointer ];
		pointer --;

		// check if we intersect the current bounds
		float boundsHitDistance;
		if (
			! intersectsBVHNodeBounds( rayOrigin, rayDirection, bvh_bvhBounds, currNodeIndex, boundsHitDistance )
			|| boundsHitDistance > triangleDistance
		) {

			continue;

		}

		uvec2 boundsInfo = uTexelFetch1D( bvh_bvhContents, currNodeIndex ).xy;
		bool isLeaf = bool( boundsInfo.x & 0xffff0000u );

		if ( isLeaf ) {

			uint count = boundsInfo.x & 0x0000ffffu;
			uint offset = boundsInfo.y;

			found = intersectTriangles(
				bvh_position, bvh_index, offset, count,
				rayOrigin, rayDirection, triangleDistance,
				faceIndices, faceNormal, barycoord, side, dist
			) || found;

		} else {

			uint leftIndex = currNodeIndex + 1u;
			uint splitAxis = boundsInfo.x & 0x0000ffffu;
			uint rightIndex = currNodeIndex + boundsInfo.y;

			bool leftToRight = rayDirection[ splitAxis ] >= 0.0;
			uint c1 = leftToRight ? leftIndex : rightIndex;
			uint c2 = leftToRight ? rightIndex : leftIndex;

			// set c2 in the stack so we traverse it later. We need to keep track of a pointer in
			// the stack while we traverse. The second pointer added is the one that will be
			// traversed first
			pointer ++;
			stack[ pointer ] = c2;

			pointer ++;
			stack[ pointer ] = c1;

		}

	}

	return found;

}
`,Qi=`
struct BVH {

	usampler2D index;
	sampler2D position;

	sampler2D bvhBounds;
	usampler2D bvhContents;

};
`,rr=Object.freeze(Object.defineProperty({__proto__:null,bvh_distance_functions:ji,bvh_ray_functions:Ji,bvh_struct_definitions:Qi,common_functions:Ki},Symbol.toStringTag,{value:"Module"})),cr=Qi,ar=ji,lr=`
	${Ki}
	${Ji}
`;export{gs as AVERAGE,$i as BVH,Fn as BVHHelper,rr as BVHShaderGLSL,ki as CENTER,On as CONTAINED,nt as ExtendedTriangle,Eo as FloatVertexAttributeTexture,qe as GeometryBVH,ht as INTERSECTED,ir as IntVertexAttributeTexture,qo as LineBVH,xo as LineLoopBVH,yo as LineSegmentsBVH,Pt as MeshBVH,Yo as MeshBVHHelper,sr as MeshBVHUniformStruct,et as NOT_INTERSECTED,$o as ObjectBVH,K as OrientedBox,Wo as PointsBVH,bs as SAH,se as SKIP_GENERATION,Xo as SkinnedMeshBVH,or as StaticGeometryGenerator,zo as UIntVertexAttributeTexture,Rn as VertexAttributeTexture,Jo as acceleratedRaycast,er as computeBatchedBoundsTree,Qo as computeBoundsTree,nr as disposeBatchedBoundsTree,tr as disposeBoundsTree,Go as estimateMemoryInBytes,Fs as generateIndirectBuffer,Zo as getBVHExtremes,jo as getJSONStructure,Oo as getTriangleHitPointInfo,ar as shaderDistanceFunction,lr as shaderIntersectFunction,cr as shaderStructs,Ko as validateBounds};
