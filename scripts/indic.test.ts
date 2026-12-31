import test from 'node:test';
import assert from 'node:assert/strict';
import {approves,normalizeRequest,prepareRequest} from '../apps/web/src/lib/indic';
import {dictionary,languages} from '../apps/web/src/lib/language';
import {interpret} from '../apps/web/src/lib/intent';
process.env.LLM_PROVIDER='local';
test('language packs and catalog lookup',async()=>{
 for(const [lang] of languages){
  const pack=await dictionary(lang);
  if(lang==='en')continue;
  assert.ok(pack['Live voice'] && pack['Your cart'] && pack['Confirm order'],lang);
  const item=pack['Masala Dosa']||'masala dosa';
  assert.match(normalizeRequest(item,pack),/masala dosa/,lang);
 }
});
test('speech variants preserve the requested dish and explicit count',async()=>{
 for (const [lang,text] of [
   ['ta','எனக்கு இரண்டு மசாலா தோசி வேண்டும்.'],
   ['hi','मुझे दो मसाला दोसे चाहिए।'],
   ['hi','mujhe do masala do se chahiye'],
   ['hi','mujhe do masala do sa order karna hai'],
   ['hi-Latn','Mujhe 2 masala dosa order karna hai'],
   ['ta-Latn','எனக்கு two masala dosa order பண்ணுங்க'],
   ['en','Please order two masala dosas.'],
 ]){
   const {message}=await prepareRequest(text,lang);
   const plan=await interpret(message,null);
   assert.equal(plan.quantity,2,message);
   assert.equal(plan.filters.query,'masala dosa',message);
   assert.equal(approves(message),false);
 }
});
test('direct approval only',()=>{
 for(const s of ['हाँ','ஆம்','aama','yes','haan'])assert.equal(approves(s),true);
 for(const s of ['no','ஆம் வேண்டாம்','yes but wait','शायद','do not confirm','हाँ नहीं'])assert.equal(approves(s),false);
});
test('protect quantities, exclusions and rupee caps across scripts',async()=>{
 for(const [lang,input] of [
 ['ta','இரண்டு மசாலா தோசை வேர்க்கடலை இல்லாமல் ௮௦௦ ரூபாய்'],
 ['hi','दो मसाला डोसे बिना मूंगफली ८०० रुपये'],
 ['ta-Latn','rendu masala dosai verkadalai illama 800 kulla'],
 ['hi-Latn','do masala dosa bina moongfali 800 ke andar']]){
   const {message}=await prepareRequest(input,lang);
   const plan=await interpret(message,null);
   assert.equal(plan.quantity,2,message);
   assert.equal(plan.budget,800,message);
   assert.equal(plan.filters.query,'masala dosa',message);
   assert.ok(plan.avoid.includes('peanut'),message);
 }
});
test('tanglish ETA is never mistaken for dish quantity',async()=>{
 const {message}=await prepareRequest('dosaorder panu buddy 25 nimusham kula vara mari','en');
 const plan=await interpret(message,null);
 assert.equal(plan.filters.query,'dosa',message);
 assert.equal(plan.filters.max_eta,25,message);
 assert.equal(plan.quantity,1,message);
});
