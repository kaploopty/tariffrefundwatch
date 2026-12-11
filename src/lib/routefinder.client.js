// Route finder form handler. Plain browser script (no imports): it is appended after boot, interest.js and route.js
// by src/lib/routefinder.js, so findRoute(), interestOn() and boot are in scope.
(function(){
var f=document.getElementById('rf'),res=document.getElementById('result'),liq=document.getElementById('liq'),row=document.getElementById('liqdate-row');
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function sync(){row.hidden=liq.value!=='liquidated'}
liq.addEventListener('change',sync);
var q=new URLSearchParams(location.search);
['entry','liq','liqdate','suit','recon','draw','duty','corp'].forEach(function(k){if(q.has(k)&&f.elements[k])f.elements[k].value=q.get(k)});sync();
function run(push){
 var v=function(k){return f.elements[k].value};
 if(!v('entry'))return;
 var r=findRoute({entryDate:v('entry'),liquidation:v('liq'),liquidationDate:v('liqdate'),ownSuit:v('suit')==='1',reconFlag:v('recon'),drawback:v('draw')==='1',today:boot.today});
 var h='<h2 style="margin-top:0">'+esc(r.title)+'</h2><ul>'+r.next.map(function(n){return'<li>'+esc(n)+'</li>'}).join('')+'</ul>';
 if(r.trackIds.length)h+='<p>'+r.trackIds.map(function(id){return'<a href="'+boot.links[id]+'">'+esc(boot.names[id])+'</a>'}).join('<br>')+'</p>';
 var duty=parseFloat(v('duty'));
 if(duty>0&&r.route!=='not-covered'){
  var end=boot.today;
  var it=interestOn(duty,v('entry'),end,boot.rates,v('corp')==='1');
  h+='<p><strong>Estimated interest so far: $'+it.interest.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+'</strong> on $'+duty.toLocaleString('en-US')+' over '+it.days+' days (entry date to '+boot.today+').</p><p class="sub">Estimate only. Assumes the duty was deposited on the entry date and daily compounding at CBP\'s published quarterly rates. CBP computes interest to the date of liquidation or reliquidation.</p>';
 }
 var p=new URLSearchParams();['entry','liq','liqdate','suit','recon','draw','corp'].forEach(function(k){if(v(k)&&!(k==='liqdate'&&v('liq')!=='liquidated'))p.set(k,v(k))});
 var url=location.origin+location.pathname+'?'+p.toString();
 h+='<p class="sub">Link to this result (your duty amount is left out): <a href="'+esc(url)+'">'+esc(url)+'</a></p><p class="sub">Information only, not legal advice. Confirm with CBP or counsel.</p>';
 res.innerHTML=h;res.hidden=false;
 if(push){try{history.replaceState(null,'','?'+p.toString())}catch(e){}}
}
f.addEventListener('submit',function(e){e.preventDefault();run(true)});
if(q.has('entry'))run(false);
})();