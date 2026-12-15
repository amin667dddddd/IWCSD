const KEY='iwcsdArmed', JOBS='iwcsdJobs';
const toggle=document.getElementById('toggle'), stateText=document.getElementById('stateText');
const dot=document.getElementById('dot'), bridge=document.getElementById('bridge');
const tracked=document.getElementById('tracked');
let armed=false;
function render(){
  stateText.textContent=armed?'IWCSD is armed':'IWCSD is stopped';
  dot.classList.toggle('on',armed);
  toggle.textContent=armed?'Stop IWCSD':'Arm IWCSD';
  toggle.classList.toggle('off',armed); toggle.disabled=false;
}
async function refresh(){
  const data=await chrome.storage.local.get([KEY,JOBS]);
  armed=data[KEY]===true; render();
  tracked.textContent=String(Object.values(data[JOBS]||{}).filter(j=>!['download_complete','received_by_mo2','stopped'].includes(j.status)).length);
  try{
    const r=await fetch('http://127.0.0.1:8765/health',{cache:'no-store'});
    bridge.textContent=r.ok?'Connected':'Unavailable';
  }catch(_){bridge.textContent='MO2 not running';}
}
toggle.addEventListener('click',async()=>{
  toggle.disabled=true;const next=!armed;
  try{await chrome.storage.local.set({[KEY]:next});armed=next;render();}
  catch(_){toggle.disabled=false;stateText.textContent='Could not save setting';}
});
chrome.storage.onChanged.addListener((c,a)=>{if(a==='local'&&(c[KEY]||c[JOBS]))refresh().catch(()=>{});});
refresh().catch(()=>{stateText.textContent='Could not read status';toggle.disabled=true;});