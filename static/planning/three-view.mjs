import * as THREE from '../three.module.min.js';
export class PhysicsView {
  constructor(container){this.container=container;this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#f5f7fa');this.camera=new THREE.PerspectiveCamera(45,1,.02,180);this.camera.up.set(0,0,1);this.renderer=new THREE.WebGLRenderer({antialias:true});this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));container.append(this.renderer.domElement);this.objects=new Map();this.path=[];this.yaw=-1.2;this.pitch=.9;this.distance=28;
    this.scene.add(new THREE.HemisphereLight(0xffffff,0x8393aa,2.4));const l=new THREE.DirectionalLight(0xffffff,2);l.position.set(5,2,20);this.scene.add(l);
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(container);let drag=null;
    this.renderer.domElement.onpointerdown=e=>{drag=[e.clientX,e.clientY];this.renderer.domElement.setPointerCapture(e.pointerId);};this.renderer.domElement.onpointerup=()=>drag=null;this.renderer.domElement.onpointermove=e=>{if(drag){this.yaw-=(e.clientX-drag[0])*.007;this.pitch=Math.max(.2,Math.min(1.5,this.pitch+(e.clientY-drag[1])*.007));drag=[e.clientX,e.clientY];this.draw();}};this.renderer.domElement.onwheel=e=>{e.preventDefault();this.distance=Math.max(7,Math.min(70,this.distance+e.deltaY*.02));this.draw();};this.resize();
  }
  resize(){const w=Math.max(1,this.container.clientWidth),h=Math.max(1,this.container.clientHeight);this.renderer.setSize(w,h);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.draw();}
  build(model){this.model=model;for(const o of this.objects.values()){this.scene.remove(o);o.geometry.dispose();o.material.dispose();}this.objects.clear();
    for(const g of model.geoms){let geometry;if(g.type===0)geometry=new THREE.BoxGeometry(g.size[0]*2,g.size[1]*2,.03);else if(g.type===6)geometry=new THREE.BoxGeometry(...g.size.map(x=>x*2));else if(g.type===5){geometry=new THREE.CylinderGeometry(g.size[0],g.size[0],g.size[1]*2,32);geometry.rotateX(Math.PI/2);}else geometry=new THREE.SphereGeometry(g.size[0],20,16);const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:new THREE.Color(...g.color.slice(0,3)),roughness:.65}));this.objects.set(g.id,mesh);this.scene.add(mesh);}
    this.distance=Math.max(model.config.map.width,model.config.map.height)*1.4;for(const pose of model.static_poses||[])this.place(pose);
    if(this.goal){this.scene.remove(this.goal);this.goal.geometry.dispose();this.goal.material.dispose();}this.goal=new THREE.Mesh(new THREE.TorusGeometry(.25,.045,10,32),new THREE.MeshStandardMaterial({color:0xd7a14d}));this.goal.position.set(model.config.map.goal.x,model.config.map.goal.y,.05);this.scene.add(this.goal);this.draw();
  }
  place(p){const mesh=this.objects.get(p.id);if(!mesh)return;mesh.position.fromArray(p.pos);const r=p.rotation;mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().set(r[0],r[1],r[2],0,r[3],r[4],r[5],0,r[6],r[7],r[8],0,0,0,0,1));}
  update(frame){for(const p of frame.physics.poses)this.place(p);this.container.dataset.tick=String(frame.tick_id);this.container.dataset.epoch=String(frame.epoch);this.container.dataset.x=String(frame.robot.x);this.container.dataset.y=String(frame.robot.y);
    if(this.path!==frame.path&&JSON.stringify(this.path)!==JSON.stringify(frame.path)){if(this.line){this.scene.remove(this.line);this.line.geometry.dispose();this.line.material.dispose();this.line=null;}if(frame.path?.length){this.line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(frame.path.map(q=>new THREE.Vector3(q.x,q.y,.035))),new THREE.LineBasicMaterial({color:0x1675df}));this.scene.add(this.line);}this.path=frame.path;}
    this.draw();
  }
  draw(){if(!this.model||this.disposed)return;const m=this.model.config.map,x=m.width/2,y=m.height/2;this.camera.position.set(x+this.distance*Math.cos(this.pitch)*Math.cos(this.yaw),y+this.distance*Math.cos(this.pitch)*Math.sin(this.yaw),this.distance*Math.sin(this.pitch));this.camera.lookAt(x,y,0);this.renderer.render(this.scene,this.camera);}
  top(){this.pitch=this.pitch>1.4?.9:1.5;this.draw();}
  dispose(){this.disposed=true;this.resizeObserver.disconnect();this.scene.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});this.renderer.dispose();this.renderer.domElement.remove();}
}
