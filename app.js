const $=id=>document.getElementById(id);
const kinds={grid:['四角','robot-grid-original-excerpt.wav',100],dots:['水玉','robot-dots-revised-excerpt.wav',104],zigzag:['ギザギザ','robot-zigzag-original-excerpt.wav',100],wheels:['車輪','robot-wheels-aces-high-original-excerpt.wav',102]};
const assets='./';
const columns=5,rows=5,pageSize=columns*rows;
const slotHeight=1/rows;
const slot=(index)=>({x:(index%columns+.5)/columns,y:Math.floor(index/columns)*slotHeight});
const printSrc=type=>assets+'robot-'+type+'-joints.png';
const loadedImage=src=>new Promise((ok,no)=>{const img=new Image();img.onload=()=>ok(img);img.onerror=no;img.src=src;});
const surface=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
const rigData={}; const atlas={};
let db,room,page=0,works=[],rooms=[],active=null,pending=null,photo,type,corners=[],cropped,busy=false;
const cache=new Map();
const say=message=>$('status').textContent=message;
const ctx=$('dance').getContext('2d');
const pageCount=()=>Math.max(1,Math.ceil(works.length/pageSize));
const player=new Audio();
player.preload='auto';
let audioReady=false,audioAttempt=0;
// A silent 100 ms PCM clip primes the same player during the confirmation tap.
const silence='data:audio/wav;base64,'+btoa('RIFF'+String.fromCharCode(68,3,0,0)+'WAVEfmt '+String.fromCharCode(16,0,0,0,1,0,1,0,64,31,0,0,64,31,0,0,1,0,8,0)+'data'+String.fromCharCode(32,3,0,0)+String.fromCharCode(128).repeat(800));
function stopMusic(){
  audioAttempt++;
  player.pause();
}
function unlock(){
  if(audioReady||active)return;
  const attempt=++audioAttempt;
  player.src=silence;
  player.play().then(()=>{
    audioReady=true;
    if(attempt===audioAttempt)player.pause();
  }).catch(()=>{});
}
function startMusic(key,solo=null){
  const attempt=++audioAttempt;
  player.pause();
  player.src=assets+kinds[key][1];
  player.play().then(()=>{
    if(attempt!==audioAttempt)return;
    audioReady=true;
    if(solo){
      solo.start=performance.now();
      say(pending?'次のロボットが待っています。':'');
    }else{
      say('聞こえない場合は、iPadとテレビの音量・出力先を確認してください。');
      setTimeout(()=>{if(attempt===audioAttempt)player.pause();},2200);
    }
  }).catch(error=>{
    if(attempt!==audioAttempt)return;
    say(error.name==='NotAllowedError'
      ?'音が止められました。「音の確認」をタッチしてください。'
      :'音源を再生できません。「音の確認」で再試行してください。');
  });
}
$('audio-check').onclick=()=>{
  if(active&&!player.paused)return;
  startMusic(active?.work.type||'grid',active);
};
function openDB(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('dance-robot',1);
    req.onupgradeneeded=()=>{req.result.createObjectStore('rooms',{keyPath:'id'});req.result.createObjectStore('works',{keyPath:'id'}).createIndex('room','room');};
    req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
  });
}
function query(store,mode,run){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(store,mode),req=run(tx.objectStore(store));
    tx.oncomplete=()=>resolve(req.result);tx.onabort=tx.onerror=()=>reject(tx.error);
  });
}
function setRooms(){
  $('classroom').replaceChildren(...rooms.map(item=>new Option(item.name,item.id,item.id===room,item.id===room)));
}
function clearDance(){
  stopMusic();
  active=pending=null;
}
async function switchRoom(id){
  const records=await query('works','readonly',s=>s.index('room').getAll(id));
  clearDance();
  room=id;localStorage.setItem('dance-room',id);page=0;cache.clear();
  works=records.sort((a,b)=>a.order-b.order);
  setRooms();update();warmVisible();
}
async function ask(title,description,allowName=false){
  $('question-title').textContent=title;$('question-text').textContent=description;
  $('room-name').hidden=!allowName;$('room-name').value='';
  const dialog=$('question');dialog.returnValue='cancel';dialog.showModal();
  await new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}));
  return dialog.returnValue==='ok';
}
$('new-room').onclick=async()=>{
  if(busy||!await ask('新しいステージ','今の作品はそのステージに残ります。',true))return;
  try{
    const item={id:crypto.randomUUID(),name:$('room-name').value.trim()||'ステージ '+(rooms.length+1)};
    await query('rooms','readwrite',s=>s.add(item));rooms.push(item);await switchRoom(item.id);
  }catch{say('ステージを作れませんでした。');}
};
$('classroom').onchange=async e=>{try{await switchRoom(e.target.value);}catch{setRooms();say('ステージを開けませんでした。');}};
$('prev').onclick=()=>showPage(page-1);
$('next').onclick=()=>showPage(page+1);
function showPage(next){if(active||busy)return;page=Math.max(0,Math.min(pageCount()-1,next));update();warmVisible();}
$('remove').onclick=async()=>{
  const latest=works.at(-1);
  if(!latest||busy||active||!await ask('最後に追加した作品を削除','このステージで最後に取り込んだ１体を削除します。'))return;
  if(latest!==works.at(-1)||busy||active)return;
  busy=true;update();
  try{await query('works','readwrite',s=>s.delete(latest.id));works.pop();cache.delete(latest.id);page=Math.min(page,pageCount()-1);say('最後に追加した作品を削除しました。');}
  catch{say('削除できませんでした。');}finally{busy=false;update();warmVisible();}
};
const shown=()=>works.slice(page*pageSize,(page+1)*pageSize);
function update(){
  $('capture').disabled=busy||!db||!room||!!pending;
  $('remove').disabled=busy||!works.length||!!active;
  $('prev').disabled=busy||!!active||page===0;$('next').disabled=busy||!!active||page+1>=pageCount();
  $('pages').textContent=pageCount()>1?(page+1)+' / '+pageCount():'';
  $('prev').hidden=$('next').hidden=pageCount()===1;
  $('empty').hidden=!!works.length;
  $('targets').replaceChildren(...shown().map((work,i)=>{
    const button=document.createElement('button');
    button.type='button';button.setAttribute('aria-label',kinds[work.type][0]+'ロボットを踊らせる');
    button.hidden=work.id===active?.work.id;
    const {x,y}=slot(i);
    Object.assign(button.style,{left:((x-.5/columns)*100)+'%',top:(y*100)+'%',width:(100/columns)+'%',height:(slotHeight*100)+'%'});
    button.onclick=()=>play(work);
    return button;
  }));
}
function masked(photoImage,key){
  const {w,h,arms,wheels}=rigData[key],mask=atlas[key];
  return Array.from({length:1+2*arms.length+wheels.length},(_,i)=>{
    const layer=surface(w,h),g=layer.getContext('2d');
    g.drawImage(photoImage,0,0,w,h);
    g.globalCompositeOperation='destination-in';
    g.drawImage(mask,w*(i%3),h*Math.floor(i/3),w,h,0,0,w,h);
    return layer;
  });
}
function warm(work){
  if(!cache.has(work.id))cache.set(work.id,loadedImage(work.image).then(img=>masked(img,work.type)).then(layers=>{
    if(cache.has(work.id))cache.set(work.id,layers);
    return layers;
  }).catch(()=>{cache.delete(work.id);return null;}));
  return cache.get(work.id);
}
function warmVisible(){
  const visible=shown();
  const needed=new Set([...visible,active?.work,pending].filter(Boolean).map(work=>work.id));
  for(const id of cache.keys())if(!needed.has(id))cache.delete(id);
  for(const work of visible)warm(work);
}
function play(work){
  if(active){
    if(active.work.id!==work.id&&!pending){pending=work;update();say('次のロボットが待っています。');}
    return;
  }
  const [,,bpm]=kinds[work.type],solo={work,start:performance.now(),duration:16*60000/bpm};
  active=solo;
  const index=works.findIndex(item=>item.id===work.id);
  if(index>=0)page=Math.floor(index/pageSize);
  update();warmVisible();say('');
  startMusic(work.type,solo);
}
function move(key,t,isSolo,col){
  const p=t*Math.PI*2,s=Math.sin(p),pulse=Math.max(0,s);
  if(!isSolo){
    const side=col%3;
    const a=side===0?10+15*s:side===1?18+21*s:13-17*s;
    return {angles:[[a,12],[-a,-12],[3,0],[-3,0]],x:0,y:side===2?-5*pulse:0,wheel:s*.25,tilt:.045*s};
  }
  if(key==='grid'){
    const j=Math.round(2.5*s)/2.5;
    return {angles:[[42+23*j,34+26*j],[-42+23*j,-34+26*j],[-7,10],[7,-10]],x:10*j,y:0,tilt:.055*j};
  }
  if(key==='dots')return {angles:[[12+97*pulse,23*pulse],[-12-97*pulse,-23*pulse],[13-10*pulse,-14+10*pulse],[-13+10*pulse,14-10*pulse]],x:0,y:-27*pulse,tilt:0};
  if(key==='zigzag')return {angles:[[37+27*s,25],[-37+27*s,-25],[25*s,-23*pulse],[25*s,23*Math.max(0,-s)]],x:30*s,y:-9*Math.abs(s),tilt:.08*s};
  return {angles:[[76,34*Math.sin(p*2)],[-18,-12]],x:60*s,y:0,wheel:s*2,tilt:0};
}
function renderRobot(work,layers,x,base,height,t,solo,col){
  const {w,h,arms,wheels}=rigData[work.type],m=move(work.type,t,solo,col),r=Math.PI/180;
  ctx.save();ctx.translate(x+m.x,base+m.y);ctx.scale(height/h,height/h);ctx.rotate(m.tilt);ctx.translate(-w/2,-h);
  for(const [i,[[ax,ay],[bx,by]]] of arms.entries()){
    const [swing,bend]=m.angles[i];
    ctx.save();ctx.translate(ax,ay);ctx.rotate(swing*r);ctx.translate(-ax,-ay);
    ctx.save();ctx.translate(bx,by);ctx.rotate(bend*r);ctx.translate(-bx,-by);
    ctx.drawImage(layers[2+2*i],0,0);ctx.restore();
    ctx.drawImage(layers[1+2*i],0,0);ctx.restore();
  }
  for(const [i,[xw,yw]] of wheels.entries()){
    ctx.save();ctx.translate(xw,yw);ctx.rotate(m.wheel||0);ctx.translate(-xw,-yw);
    ctx.drawImage(layers[1+2*arms.length+i],0,0);ctx.restore();
  }
  ctx.drawImage(layers[0],0,0);ctx.restore();
}
function ellipse(x,y,rx,ry,color){
  ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
}
function frame(now){
  const canvas=$('dance'),rect=canvas.getBoundingClientRect();
  const ratio=Math.min(devicePixelRatio||1,2),w=rect.width,h=rect.height;
  const width=Math.round(w*ratio),height=Math.round(h*ratio);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.fillStyle='#1b274c';ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#27345e';ctx.beginPath();ctx.moveTo(w*.1,h*.32);ctx.lineTo(w*.9,h*.32);ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.fill();
  ellipse(w*.5,h*.84,w*.25,h*.09,active?'#8c7b63':'#313f69');
  if(active){ctx.fillStyle='#ffe5a530';ctx.beginPath();ctx.moveTo(w*.45,0);ctx.lineTo(w*.55,0);ctx.lineTo(w*.75,h*.84);ctx.lineTo(w*.25,h*.84);ctx.fill();}
  if(active&&now-active.start>=active.duration){const next=pending;stopMusic();active=pending=null;update();say('');if(next&&works.includes(next))play(next);else warmVisible();}
  shown().forEach((work,i)=>{
    const layers=cache.get(work.id);
    if(!Array.isArray(layers)||work===active?.work)return;
    const {x:slotX,y:slotY}=slot(i),col=i%columns;
    const x=w*slotX,base=h*(slotY+slotHeight*.945);
    ellipse(x,base,Math.min(w*.054,50),h*.018,'#131b3e');
    const phase=active?(now-active.start)/(120000/kinds[active.work.type][2]):now/2250;
    renderRobot(work,layers,x,base,Math.min(w/columns*.90,h*slotHeight*.85),phase+i*.13,false,i);
  });
  if(active){
    const layers=cache.get(active.work.id);
    if(Array.isArray(layers)){
      const time=now-active.start,phase=time/(240000/kinds[active.work.type][2]);
      const soloHeight=Math.min(w*.57,h*.70);
      renderRobot(active.work,layers,w*.5,h*.84,soloHeight,time>active.duration-340?4:phase,true,0);
    }
  }
  requestAnimationFrame(frame);
}
function step(name){
  $('types').hidden=name!=='type';$('pick').hidden=name!=='pick';$('align').hidden=name!=='align';$('confirm').hidden=name!=='confirm';
  $('photo-error').textContent='';
  $('instructions').textContent={type:'ぬった台紙を選んでください。',pick:kinds[type]?.[0]+'ロボットの台紙全体と四隅が入るように撮ります。',align:'台紙の目印を、左上・右上・右下・左下の順にタッチしてください。',confirm:'このロボットをステージに追加しますか？'}[name];
}
for(const [key,[label]] of Object.entries(kinds)){
  const button=document.createElement('button'),img=document.createElement('img');
  img.src=printSrc(key);img.alt='';button.append(img,label);
  button.onclick=()=>{type=key;step('pick');};$('types').append(button);
}
$('capture').onclick=()=>{unlock();step('type');$('import').showModal();};
for(const id of ['camera','album'])$(id).onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  const url=URL.createObjectURL(file);
  try{
    const img=await loadedImage(url),scale=Math.min(1,1750/Math.max(img.width,img.height));
    photo=surface(Math.round(img.width*scale),Math.round(img.height*scale));photo.getContext('2d').drawImage(img,0,0,photo.width,photo.height);
    corners=[];step('align');drawPhoto();
  }catch{$('photo-error').textContent='写真を開けませんでした。撮り直してください。';}
  finally{URL.revokeObjectURL(url);}
};
function drawPhoto(){
  const c=$('photo'),g=c.getContext('2d');
  c.width=photo.width;c.height=photo.height;g.drawImage(photo,0,0);
  const r=Math.max(c.width,c.height)*.018;
  corners.forEach(([x,y],i)=>{
    g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle='#ffdf83';g.fill();g.lineWidth=r*.17;g.strokeStyle='#141a32';g.stroke();
    g.font='bold '+r+'px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle='#141a32';g.fillText(i+1,x,y);
  });
  $('check').disabled=corners.length!==4;
}
$('photo').onclick=e=>{
  if(corners.length>=4)return;
  const c=$('photo'),box=c.getBoundingClientRect();
  corners.push([(e.clientX-box.left)*c.width/box.width,(e.clientY-box.top)*c.height/box.height]);drawPhoto();
};
$('reset-corners').onclick=()=>{corners=[];drawPhoto();};
$('back').onclick=()=>{step('align');drawPhoto();};
$('retake').onclick=()=>step('pick');
function normalizePhoto(points,w,h){
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0]);
  if(points.some((p,i)=>cross(p,points[(i+1)%4],points[(i+2)%4])<photo.width*photo.height*.01))throw Error('corners');
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=points;
  const dx=x0-x1+x2-x3,dy=y0-y1+y2-y3,a=x1-x2,b=x3-x2,c=y1-y2,d=y3-y2;
  const divisor=a*d-b*c;
  const g=(dx*d-b*dy)/divisor,k=(a*dy-dx*c)/divisor;
  const xA=x1-x0+g*x1,xB=x3-x0+k*x3,yA=y1-y0+g*y1,yB=y3-y0+k*y3;
  const output=surface(w,h),out=output.getContext('2d'),image=out.createImageData(w,h);
  const input=photo.getContext('2d').getImageData(0,0,photo.width,photo.height).data;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/(w-1),v=y/(h-1),den=1+g*u+k*v;
    const px=Math.max(0,Math.min(photo.width-1,Math.round((xA*u+xB*v+x0)/den))),py=Math.max(0,Math.min(photo.height-1,Math.round((yA*u+yB*v+y0)/den)));
    const j=4*(py*photo.width+px),i=4*(y*w+x);
    image.data[i]=input[j];image.data[i+1]=input[j+1];image.data[i+2]=input[j+2];image.data[i+3]=255;
  }
  out.putImageData(image,0,0);return output;
}
$('check').onclick=()=>{
  try{
    const {w,h}=rigData[type];cropped=normalizePhoto(corners,w,h);
    const preview=$('preview'),g=preview.getContext('2d');
    preview.width=w;preview.height=h;
    for(const part of masked(cropped,type).reverse())g.drawImage(part,0,0);
    step('confirm');
  }catch{$('photo-error').textContent='四隅の順番や位置を確認して、選び直してください。';}
};
$('add').onclick=async()=>{
  if(busy)return;
  unlock();busy=true;$('add').disabled=true;update();
  const record={id:crypto.randomUUID(),room,type,order:(works.at(-1)?.order??-1)+1,image:cropped.toDataURL('image/jpeg',.87)};
  try{
    await query('works','readwrite',s=>s.add(record));
    works.push(record);cache.set(record.id,masked(cropped,type));
    $('import').close();
    if(active){pending=record;say('追加しました。次のソロで踊ります。');}
    else play(record);
  }catch{$('photo-error').textContent='保存できませんでした。空き容量を確認してください。';}
  finally{busy=false;$('add').disabled=false;update();}
};
async function start(){
  try{
    const response=await fetch(assets+'rigs.json');if(!response.ok)throw Error('rigs');
    Object.assign(rigData,await response.json());
    await Promise.all(Object.keys(kinds).map(async key=>{atlas[key]=await loadedImage(assets+key+'-mask.png');}));
    db=await openDB();rooms=await query('rooms','readonly',s=>s.getAll());
    if(!rooms.length){const initial={id:crypto.randomUUID(),name:'ステージ 1'};await query('rooms','readwrite',s=>s.add(initial));rooms.push(initial);}
    await switchRoom(rooms.find(r=>r.id===localStorage.getItem('dance-room'))?.id||rooms[0].id);
    say('');
  }catch{say('準備できませんでした。ブラウザの保存設定を確認して、再読み込みしてください。');}
  requestAnimationFrame(frame);
}
start();






