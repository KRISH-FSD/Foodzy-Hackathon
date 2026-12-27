import { localeOf, speechCode } from '@/lib/language';
const usage = new Map<string,{end:number;count:number}>();
const unavailable = () => Response.json({error:'Speech unavailable'},{status:503});

export function GET(){
 return Response.json({enabled:!!process.env.SARVAM_API_KEY},{headers:{'Cache-Control':'no-store'}});
}

export async function POST(req:Request){
 const key=process.env.SARVAM_API_KEY;
 if(!key)return unavailable();
 const auth=req.headers.get('authorization');
 if(!auth?.startsWith('Bearer '))return new Response(null,{status:401});
 const size=Number(req.headers.get('content-length'));
 if(!size||size>1800000)return new Response(null,{status:413});
 const me=await fetch((process.env.BACKEND_URL||'http://127.0.0.1:4000')+'/api/auth/me',{
   headers:{Authorization:auth},signal:AbortSignal.timeout(5000),cache:'no-store'
 }).catch(()=>null);
 if(!me?.ok)return new Response(null,{status:me?.status===401?401:503});
 const {user}=await me.json();
 const now=Date.now();
 for(const [id,entry] of usage)if(entry.end<now)usage.delete(id);
 for(const id of ['*',user.id]){
  const entry=usage.get(id) || {end:now+60000,count:0};
  usage.set(id,entry);
  if(++entry.count>(id==='*'?80:16))return new Response(null,{status:429});
 }
 const code=localeOf(req.headers.get('x-language'));
 const language_code=speechCode(code).replace('or-IN','od-IN');
 const headers:Record<string,string>={'api-subscription-key':key};
 const input=req.headers.get('content-type')||'';
 const audio=input.startsWith('audio/');
 let body:BodyInit;
 if(audio){
  if(!/^audio\/(webm|ogg|mp4|wav)(;|$)/i.test(input))return new Response(null,{status:415});
  const form=new FormData();
  form.set('file',await req.blob(),'voice.'+input.split('/')[1].split(';')[0]);
  form.set('model','saaras:v4');
  form.set('mode',code.endsWith('Latn')?'codemix':'transcribe');
  form.set('language_code',language_code);
  body=form;
 }else{
  if(size>5000 || !input.includes('application/json'))return new Response(null,{status:400});
  const data=await req.json().catch(()=>null);
  if(typeof data?.text!=='string'||data.text.length>850)return new Response(null,{status:400});
  headers['Content-Type']='application/json';
  body=JSON.stringify({model:'bulbul:v3',speaker:'priya',text:data.text,language_code,pace:1});
 }
 try {
  const response=await fetch('https://api.sarvam.ai/'+(audio?'speech-to-text':'text-to-speech'),{
    method:'POST',headers,body,signal:AbortSignal.any([req.signal,AbortSignal.timeout(12000)])
  });
  if(!response.ok)return unavailable();
  const data=await response.json();
  if(audio)return Response.json({transcript:data.transcript || ''});
  if(!data.audios?.[0])return unavailable();
  return new Response(Buffer.from(data.audios[0],'base64'),{headers:{'Content-Type':'audio/wav','Cache-Control':'no-store'}});
 }catch{return unavailable()}
}
