import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

interface Node { id: string; name: string; type: 'project' | 'opportunity'; maturity?: string; status?: string; tags?: string[]; description?: string; funder?: string; deadline?: string; amount?: number; currency?: string; url?: string; }
interface Link { source: string | Node; target: string | Node; strength?: number; fitDimensions?: any; fitAnalysis?: any; reason?: string; }



function computeFitStrength(fitAnalysis) {
  if (!fitAnalysis || typeof fitAnalysis !== 'object') return 0.5;
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const classWeight = { measured: 4, observed: 3, hypothesized: 2, asserted: 1 };
  const weights = dims.map(d => classWeight[fitAnalysis[d]?.evidenceClass] || 0).filter(w => w > 0);
  if (weights.length === 0) return 0.5;
  const avg = weights.reduce((a, b) => a + b, 0) / weights.length;
  return Math.max(0, Math.min(1, avg / 4));
}

  if (!fitDimensions || typeof fitDimensions !== 'object') return 0.5;
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const vals = dims.map(d => fitDimensions[d]).filter(v => typeof v === 'number');
  if (vals.length === 0) return 0.5;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.max(0, Math.min(1, avg));
}

const container = document.getElementById('canvas')!;
const tip = document.getElementById('tip')!;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0b14);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth/window.innerHeight, 0.1, 1000);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Lights
const amb = new THREE.AmbientLight(0xffffff, 0.5); scene.add(amb);
const dir = new THREE.DirectionalLight(0xffffff, 1.2); dir.position.set(10, 10, 10); scene.add(dir);

async function loadGraph() {
  const data = await (await fetch('/api/data')).json() as { nodes: Node[]; links: Link[] };
  const nodes = (data.nodes || []) as Node[];
  const links = (data.links || []) as Link[];

  // Simple force layout
  const positions = new Map<string, THREE.Vector3>();
  nodes.forEach(n => { positions.set(n.id, new THREE.Vector3((Math.random()-0.5)*30, (Math.random()-0.5)*30, (Math.random()-0.5)*30)); });
  for(let i=0;i<120;i++){ // 120 iterations
    nodes.forEach(n => {
      const p = positions.get(n.id)!;
      nodes.forEach(o => {
        if(n.id===o.id) return;
        const q = positions.get(o.id)!;
        const d = p.distanceTo(q); if(d<3.5) { const f=0.05*(3.5-d); const dir=new THREE.Vector3().subVectors(p,q).normalize().multiplyScalar(f); p.add(dir); q.sub(dir); }
      });
    });
    links.forEach(l => {
      const s = typeof l.source==='string'?l.source:(l.source as Node).id;
      const t = typeof l.target==='string'?l.target:(l.target as Node).id;
      const ps=positions.get(s)!, pt=positions.get(t)!;
      const d=ps.distanceTo(pt); if(d>3) { const f=0.015*(d-3); const dir=new THREE.Vector3().subVectors(pt,ps).normalize().multiplyScalar(f); ps.add(dir); pt.sub(dir); }
    });
  }

  // Nodes
  nodes.forEach(n => {
    const pos = positions.get(n.id)!;
    const color = n.type==='project' ? (n.maturity==='active' ? 0x2c9ab7 : n.maturity==='prototype' ? 0xe6b800 : 0x848484) : (n.status==='drafting' ? 0xd6604d : n.status==='submitted' ? 0xd68c3a : n.status==='awarded' ? 0x4c9a6d : 0x999999);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(n.type==='project' ? 1.3 : 1.6, 32, 32), new THREE.MeshStandardMaterial({ color, roughness:0.2, metalness:0.7, emissive: color, emissiveIntensity:0.3 }));
    mesh.position.copy(pos); scene.add(mesh); mesh.userData = n;
  });

  // Links
  links.forEach(l => {
    const s = typeof l.source==='string'?l.source:(l.source as Node).id;
    const t = typeof l.target==='string'?l.target:(l.target as Node).id;
    const ps=positions.get(s)!, pt=positions.get(t)!;
    const geo = new THREE.BufferGeometry().setFromPoints([ps,pt]);
    const strength = l.fitAnalysis ? computeFitStrength(l.fitAnalysis) : (l.strength || 0.5);
    const mat = new THREE.LineBasicMaterial({ color: 0xaaaaaa, transparent:true, opacity: 0.4 + strength*0.4, linewidth:1 });
    const line = new THREE.Line(geo, mat); scene.add(line);
  });

  camera.position.set(0,0,60); controls.update();

  // Mouse move tooltip
  const ray = new THREE.Raycaster(); const mouse = new THREE.Vector2();
  window.addEventListener('pointermove', e => {
    mouse.x = (e.clientX/window.innerWidth)*2-1; mouse.y = -(e.clientY/window.innerHeight)*2+1;
    ray.setFromCamera(mouse, camera);
    const hits = ray.intersectObjects(scene.children);
    const hit = hits.find(h => h.object.userData?.name);
    if(hit && hit.object.userData){
      const d = hit.object.userData as Node;
      tip.style.opacity='1'; tip.style.left=e.clientX+12+'px'; tip.style.top=e.clientY-8+'px';
      tip.innerHTML=`<strong>${d.name}</strong><br/>Type: ${d.type}<br/>${d.maturity ? 'Maturity: '+d.maturity : d.status ? 'Status: '+d.status : ''}<br/>${d.tags ? 'Tags: '+d.tags.join(', ') : ''}`;
    } else { tip.style.opacity='0'; }
  });

  // Animation loop
  function tick() {
    controls.update(); renderer.render(scene, camera); requestAnimationFrame(tick);
  }
  tick();

  // Resize
  window.addEventListener('resize', () => { camera.aspect = window.innerWidth/window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });
}
loadGraph();
