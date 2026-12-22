/* Project timer — logic for /tools/timer/. Kept in its own file because the site layout minifies inline scripts. */
(function(){
  var KEY='ac.timer.v1', BK='ac.timer.beep.v1', LK='ac.timer.last.v1';
  var $=function(i){return document.getElementById(i)};
  var list=$('list'),empty=$('empty'),totalEl=$('total'),beepOn=$('beepOn'),secs=$('secs'),soundsEl=$('sounds'),on2=$('beep2On'),off2=$('secs2'),snd2=$('sound2'),hint2=$('hint2');
  var projects=[],audio=null,cycle={},mid={},sound='bowl',lastId=null;
  try{projects=JSON.parse(localStorage.getItem(KEY))||[]}catch(e){}
  try{var b=JSON.parse(localStorage.getItem(BK));if(b){beepOn.checked=!!b.on;secs.value=b.secs||60;sound=b.sound||'bowl';on2.checked=!!b.on2;off2.value=b.off2||7;snd2.value=b.sound2||'wood'}}catch(e){}
  try{lastId=localStorage.getItem(LK)}catch(e){}
  projects.forEach(function(p){p.ok=p.ok||0;p.ko=p.ko||0;p.ev=p.ev||[]});
  /* First visit only (nothing saved yet): start with one project ready and selected. Deleting it later sticks. */
  var firstVisit=false;try{firstVisit=localStorage.getItem(KEY)===null}catch(e){}
  if(firstVisit&&!projects.length){var d={id:'p'+Date.now().toString(36),name:'Project 1',ms:0,since:null,ok:0,ko:0,ev:[]};projects.push(d);lastId=d.id;try{localStorage.setItem(KEY,JSON.stringify(projects));localStorage.setItem(LK,d.id)}catch(e){}}

  function save(){try{localStorage.setItem(KEY,JSON.stringify(projects))}catch(e){}}
  function saveBeep(){try{localStorage.setItem(BK,JSON.stringify({on:beepOn.checked,secs:parseInt(secs.value,10)||60,sound:sound,on2:on2.checked,off2:parseInt(off2.value,10)||7,sound2:snd2.value}))}catch(e){}}
  function setLast(id){lastId=id;try{localStorage.setItem(LK,id)}catch(e){}}
  function el(p){return p.ms+(p.since?Date.now()-p.since:0)}
  function fmt(ms){var s=Math.floor(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),r=s%60;return h+':'+(m<10?'0':'')+m+':'+(r<10?'0':'')+r}
  function pause(p){if(p.since){p.ms+=Date.now()-p.since;p.since=null}delete cycle[p.id]}
  function start(p){projects.forEach(pause);p.since=Date.now();cycle[p.id]=Date.now();setLast(p.id)}
  function every(){var n=parseInt(secs.value,10);return(n>0?n:60)*1000}
  function running(){return projects.filter(function(p){return p.since})[0]}
  function focusP(){return running()||projects.filter(function(x){return x.id===lastId})[0]||projects[0]}

  /* Sounds (synthesised with Web Audio, no files). NOTE: use block comments only: the site layout minifies onto one line. */
  function ctx(){var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;
    if(!audio){audio=new AC();audio.onstatechange=audioStatus}
    if(audio.state==='suspended'&&audio.resume)audio.resume().then(audioStatus,audioStatus);audioStatus();return audio}
  function audioStatus(){var e=$('audioState');if(!e)return;
    if(!(window.AudioContext||window.webkitAudioContext)){e.textContent='Sound is not supported in this browser';e.className='pt-bad';return}
    var ok=audio&&audio.state==='running';e.textContent=ok?'Sound ready':'Sound is off until you click or press a key once on this page';e.className=ok?'pt-good':'pt-bad'}
  /* Browsers block sound until the first user gesture, so unlock on the very first one (also after a reload). */
  ['pointerdown','keydown','touchstart'].forEach(function(n){document.addEventListener(n,function(){ctx()},{capture:true})});
  function partials(a,base,parts,gains,dur,type){
    var t=a.currentTime;
    parts.forEach(function(m,i){
      var o=a.createOscillator(),g=a.createGain();o.type=type||'sine';o.frequency.value=base*m;
      var peak=(gains[i]||.1)*.5,d=dur/(1+i*.45);
      g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+.01);g.gain.exponentialRampToValueAtTime(.0001,t+d);
      o.connect(g);g.connect(a.destination);o.start(t);o.stop(t+d+.05)})}
  var SOUNDS={
    bowl:function(a){partials(a,196,[1,2.71,5.2,8.4],[.9,.45,.2,.1],5)},
    bell:function(a){partials(a,523,[1,2,3,4.2,5.4],[.8,.5,.35,.2,.1],3.2)},
    chime:function(a){partials(a,1319,[1,1.34],[.6,.4],1.6)},
    gong:function(a){partials(a,98,[1,1.52,2.4,3.1,4.6],[.9,.6,.4,.25,.12],5)},
    wood:function(a){partials(a,820,[1,2.3],[1,.3],.18,'triangle')},
    beep:function(a){partials(a,880,[1],[.8],.4)}};
  function play(k){try{var a=ctx();if(a)(SOUNDS[k||sound]||SOUNDS.bowl)(a)}catch(e){}}
  function markSounds(){[].forEach.call(soundsEl.children,function(c){c.setAttribute('aria-checked',String(c.dataset.k===sound))})}
  function markPresets(){[].forEach.call($('presets').children,function(c){c.setAttribute('aria-pressed',String(c.dataset.s===String(parseInt(secs.value,10))))})}

  /* Rendering */
  function render(){
    list.textContent='';
    projects.forEach(function(p){
      var li=document.createElement('li');li.className='p'+(p.since?' run':'');li.dataset.id=p.id;
      var n=document.createElement('span');n.className='n';n.textContent=p.name;
      var t=document.createElement('span');t.className='t';t.textContent=fmt(el(p));
      var sc=document.createElement('span');sc.className='score';
      sc.innerHTML='<span class="g">▲ <span data-ok></span></span><span class="b">▼ <span data-ko></span></span>';
      var nx=document.createElement('span');nx.className='next';
      var a=document.createElement('div');a.className='acts';
      [[p.since?'Pause':'Start','toggle','btn btn--info'],['▲ Success','ok','btn btn--success'],['▼ Failure','ko','btn btn--danger'],['Reset','reset','btn'],['Delete','delete','btn']].forEach(function(x){
        var bt=document.createElement('button');bt.type='button';bt.className=x[2];bt.dataset.act=x[1];
        bt.textContent=x[0];bt.setAttribute('aria-label',x[0].replace(/[▲▼] /,'')+' '+p.name);a.appendChild(bt)});
      li.append(n,t,sc,nx,a);list.appendChild(li)});
    empty.hidden=projects.length>0;tick(true)}

  /* Live rates */
  var W=600,H=190,L=34,R=8,T=8,B=20,SPAN=300000,WIN=60000,STEP=2000;
  function f1(x){return x>=10?String(Math.round(x)):x.toFixed(1)}
  function rateAt(ev,kind,t){var c=0;for(var i=ev.length-1;i>=0;i--){var e=ev[i];if(e[0]<=t-WIN)break;if(e[0]<=t&&(!kind||e[1]===kind))c++}return c}
  function chart(p){
    var svg=$('chart'),now=Date.now(),t0=now-SPAN,pts=[],max=1,ev=p?p.ev:[];
    for(var t=t0;t<=now;t+=STEP){var a=rateAt(ev,'',t),o=rateAt(ev,'o',t),k=rateAt(ev,'k',t);pts.push([t,a,o,k]);if(a>max)max=a}
    max=Math.ceil(max/4)*4;
    function X(t){return L+(t-t0)/SPAN*(W-L-R)}function Y(v){return T+(1-v/max)*(H-T-B)}
    function line(i,c,w){return '<polyline fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linejoin="round" points="'+pts.map(function(q){return X(q[0]).toFixed(1)+','+Y(q[i]).toFixed(1)}).join(' ')+'"/>'}
    var g='';
    for(var i=0;i<=4;i++){var v=max*i/4,y=Y(v);g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y+'" y2="'+y+'" stroke="#e6e8ea"/><text x="'+(L-5)+'" y="'+(y+3)+'" text-anchor="end" font-size="10" fill="#7a8288">'+f1(v)+'</text>'}
    for(var m=0;m<=5;m++){var x=X(t0+m*60000);g+='<text x="'+x+'" y="'+(H-5)+'" text-anchor="'+(m===0?'start':m===5?'end':'middle')+'" font-size="10" fill="#7a8288">'+(m===5?'now':'-'+(5-m)+'m')+'</text>'}
    svg.innerHTML=g+line(1,'#7a8288',2)+line(2,'#62c462',2)+line(3,'#ee5f5b',2)}
  function stats(){
    var p=focusP();$('statsTitle').textContent='Live rates'+(p?' — '+p.name:'');
    var n=p?p.ok+p.ko:0,min=p?el(p)/60000:0;
    $('sOk').textContent=p&&min>=1/60?f1(p.ok/min):'–';
    $('sKo').textContent=p&&min>=1/60?f1(p.ko/min):'–';
    $('sAll').textContent=p&&min>=1/60?f1(n/min):'–';
    $('sPct').textContent=n?Math.round(p.ok/n*100)+'%':'–';
    $('sAvg').textContent=n?f1(el(p)/1000/n)+' s':'–';
    chart(p)}

  var lastStats=0;
  function offset(){var n=parseInt(off2.value,10);return n>0?n*1000:0}
  function midOk(){return on2.checked&&offset()>0&&offset()<every()}
  function hint(){hint2.textContent=on2.checked&&!midOk()?'Must be smaller than the interval ('+(every()/1000)+' s)':''}
  function tick(force){
    var total=0,iv=every();
    projects.forEach(function(p){
      var ms=el(p);total+=ms;var li=list.querySelector('[data-id="'+p.id+'"]');
      if(p.since){
        var left=iv-(Date.now()-(cycle[p.id]||(cycle[p.id]=Date.now())));
        var inCycle=Date.now()-cycle[p.id],o=offset();
        if(midOk()&&mid[p.id]!==cycle[p.id]&&inCycle>=o){mid[p.id]=cycle[p.id];play(snd2.value)}
        if(left<=0){cycle[p.id]=Date.now();left=iv;inCycle=0;if(beepOn.checked)play()}
        var nextMs=beepOn.checked?left:Infinity,icon='🔔';
        if(midOk()&&mid[p.id]!==cycle[p.id]&&o-inCycle<nextMs){nextMs=o-inCycle;icon='🔉'}
        if(li)li.querySelector('.next').innerHTML=nextMs<Infinity?icon+' next in <b>'+Math.max(0,Math.ceil(nextMs/1000))+'s</b>':''}
      else if(li)li.querySelector('.next').textContent='';
      if(li){li.querySelector('.t').textContent=fmt(ms);
        li.querySelector('[data-ok]').textContent=p.ok;li.querySelector('[data-ko]').textContent=p.ko}});
    totalEl.textContent=fmt(total);
    var now=Date.now();if(force||now-lastStats>=500){lastStats=now;stats()}}

  /* Actions */
  function score(p,kind){
    p[kind]++;p.ev.push([Date.now(),kind==='ok'?'o':'k']);if(p.ev.length>3000)p.ev.splice(0,p.ev.length-3000);
    if(p.since)cycle[p.id]=Date.now();save();tick(true)}
  function toggleByKey(){
    var run=running();
    if(run){pause(run);setLast(run.id)}
    else{var p=projects.filter(function(x){return x.id===lastId})[0]||(projects.length===1?projects[0]:null);if(!p)return;start(p);ctx()}
    save();render()}

  $('add').addEventListener('submit',function(e){
    e.preventDefault();var v=$('name').value.trim();if(!v)return;
    projects.push({id:'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:v,ms:0,since:null,ok:0,ko:0,ev:[]});
    $('name').value='';$('name').blur();save();render()});
  list.addEventListener('click',function(e){
    var bt=e.target.closest('button[data-act]');if(!bt)return;
    var id=bt.closest('li').dataset.id,p=projects.filter(function(x){return x.id===id})[0];if(!p)return;
    var a=bt.dataset.act;
    if(a==='toggle'){if(p.since){pause(p);setLast(p.id)}else{start(p);ctx()}}
    else if(a==='ok'||a==='ko'){setLast(p.id);score(p,a)}
    else if(a==='reset'){p.ms=0;p.ok=0;p.ko=0;p.ev=[];if(p.since){p.since=Date.now();cycle[p.id]=Date.now()}}
    else{delete cycle[id];projects=projects.filter(function(x){return x.id!==id})}
    save();render()});

  /* Keyboard: Enter pause/resume, up = success, down = failure.
     In the project-name box they work while it is empty; in the seconds box only Enter (arrows change the number). */
  document.addEventListener('keydown',function(e){
    if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
    var t=e.target,tag=t&&t.tagName,type=t&&t.type;
    if(tag==='TEXTAREA'||(tag==='INPUT'&&type==='text'&&t.value!==''))return;
    if(tag==='INPUT'&&type==='number'&&e.key!=='Enter')return;
    if(e.key==='Enter'){e.preventDefault();if(tag==='INPUT'&&type!=='checkbox')t.blur();toggleByKey()}
    else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
      var p=running();if(!p)return;e.preventDefault();score(p,e.key==='ArrowUp'?'ok':'ko')}});

  beepOn.addEventListener('change',function(){saveBeep();if(beepOn.checked)play()});
  function resetCycles(){Object.keys(cycle).forEach(function(k){cycle[k]=Date.now()})}
  secs.addEventListener('input',function(){resetCycles();markPresets();saveBeep();hint()});
  on2.addEventListener('change',function(){resetCycles();saveBeep();hint();if(on2.checked&&midOk())play(snd2.value)});
  off2.addEventListener('input',function(){resetCycles();saveBeep();hint()});
  snd2.addEventListener('change',function(){saveBeep();play(snd2.value)});
  $('presets').addEventListener('click',function(e){var s=e.target.dataset&&e.target.dataset.s;if(!s)return;secs.value=s;resetCycles();markPresets();saveBeep();hint()});
  soundsEl.addEventListener('click',function(e){var bt=e.target.closest('button[data-k]');if(!bt)return;sound=bt.dataset.k;markSounds();saveBeep();play()});

  var r=running();if(r)cycle[r.id]=Date.now();audioStatus();
  markSounds();markPresets();hint();render();setInterval(tick,100);
})();
