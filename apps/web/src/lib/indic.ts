import { dictionary, localeOf, type Locale, type Lexicon, translator } from './language';

// Only a whole, direct customer utterance may authorize a pending checkout.
// Never use model output, catalog labels or approximate string matching here.
const assent = new Set('yes|yes please|confirm|confirm order|place it|place order|order it|haan|ha|haan ji|हाँ|हां|हाँ जी|पुष्टि करें|ஆம்|ஆமாம்|உறுதிசெய்|aam|aama|aamam|avunu|అవును|ಹೌದು|അതെ|হ্যাঁ|হয়|होय|હા|ਹਾਂ|ہاں|ହଁ|हो|आम्'.split('|'));
const clean = (text:string)=>text.normalize('NFC').trim().toLowerCase().replace(/[.!?।؟]+$/u,'').trim();
export const approves = (text:string)=>assent.has(clean(text));
const exact:Record<string,string>={
 'नहीं':'no','வேண்டாம்':'no',vendam:'no',vendaam:'no',nahi:'no',
 'दो कर दो':'make it two','इसे दो कर दो':'make it two','do kar do':'make it two','isko do kar do':'make it two',
 'இரண்டாக்கு':'make it two','ரெண்டு பண்ணு':'make it two','rendu pannu':'make it two','rendu pannunga':'make it two',
 'aur ek':'one more','एक और':'one more','இன்னும் ஒன்று':'one more','innoru':'one more',
 'मेरा कार्ट दिखाओ':'view cart','cart dikhao':'view cart','கூடையைக் காட்டு':'view cart','cart kaatu':'view cart',
 'मेरा ऑर्डर कहाँ है':'track order','order enga':'track order','ஆர்டர் எங்கே':'track order',
 'ऑर्डर रद्द करो':'cancel order','ஆர்டரை ரத்து செய்':'cancel order','order cancel karo':'cancel order','order cancel pannu':'cancel order',
};
const vocabulary:Record<string,string>={
 'masala dosa':'मसाला डोसा|मसाला डोसे|மசாலா தோசை|மசாலா தோசி|மசாலா தோசா|மசாலா தோசம்|मसाला दोसा|मसाला दोसे|masala do sa|masala do se|masala dosai|masala dosas',
 dosa:'दोसा|डोसा|डोसे|दोसे|தோசை|தோசைகள்|தோச|dosai|thosai|ദോശ|ದೋಸೆ|దోశ|দোসা|ઢોસા',
 idli:'इडली|இட்லி|இட்லிகள்|idly|இட்லீ', biryani:'बिरयानी|बिरयानी|பிரியாணி|பிரியானி|biriyani|briyani|బిర్యానీ|বিরিয়ানি',
 paneer:'पनीर|பனீர்|பன்னீர்', chicken:'चिकन|சிக்கன்|கோழி', rice:'चावल|சாதம்',
 'fried rice':'फ्राइड राइस|ஃப்ரைட் ரைஸ்', 'egg':'अंडा|अंडे|முட்டை|muttai|anda',
 'veg':'शाकाहारी|शुद्ध शाकाहारी|சைவம்|சைவ|saivam|saiva|vegetarian',jain:'जैन|சமண',
 'mild':'कम तीखा|कम मसालेदार|kam teekha|kaaram kammi|காரம் குறைவாக',
 spicy:'तीखा|तीखी|मसालेदार|காரமாக|காரமான|காரமா|காரம்|kaaram|karama|kaarama|teekha|tikha',
 'quick':'जल्दी|விரைவாக|சீக்கிரம்|seekiram',lunch:'दोपहर का खाना|மதிய உணவு',dinner:'रात का खाना|இரவு உணவு',breakfast:'नाश्ता|காலை உணவு',
 'one':'एक|ஒரு|ஒன்று|ஒண்ணு|oru|onnu|ondru|ek','two':'दो|இரண்டு|ரெண்டு|irandu|rendu|randu','three':'तीन|மூன்று|மூணு|moonu|moondru|teen',
 'four':'चार|நான்கு|naalu','five':'पाँच|पांच|ஐந்து|anju','eight':'आठ|எட்டு|ettu',
 'minutes':'मिनट|मिनटों|நிமிடம்|நிமிடங்கள்|நிமிடத்தில்|நிமிடங்களுக்குள்|nimisham|nimusham|nimishathula|nimishathukulla|minit',
 'peanut':'मूंगफली|मूँगफली|வேர்க்கடலை|நிலக்கடலை|verkadalai|verkadalaiyum|kadalai|moongfali|mungfali',
 dairy:'दूध|பால்|paal|doodh',gluten:'ग्लूटेन|குளூட்டன்',soy:'सोया|சோயா',shellfish:'शेलफिश|இறால்', 'tree nut':'मेवे|மரக்கொட்டைகள்',
 'without':'बिना|के बिना|இல்லாமல்|இல்லாம|illama|illaama|bina','nahi':'नहीं|नही|வேண்டாம்|வேணாம்|vendam|vendaam|venam|mat daalna',
 'find':'दिखाओ|बताओ|சொல்லு|காட்டு|காட்டுங்கள்|kaatu|kaattunga|sollu|dikhao|batao',
 'order':'आर्डर|ऑर्डर|मंगवाओ|भेजो|चाहिए|चाहिये|பண்ணுங்க|பண்ணுங்கள்|ஆர்டர்|வேண்டும்|வேணும்|venum|vendum|pannu|pannunga|bhejo|chahiye',
};
const escape=(s:string)=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&');
const tables=new WeakMap<Lexicon,{re:RegExp;terms:Map<string,string>}>();
function table(words:Lexicon){
 const hit=tables.get(words);if(hit)return hit;
 const terms=new Map<string,string>();
 const foodKeys=Object.keys(words);
 const first=foodKeys.indexOf('Mysore Masala Dosa');
 const last=foodKeys.indexOf('Prawn Curry');
 const extra:Record<string,string>={'Do not add':'without','I am allergic to':'without','Not spicy':'mild','I am vegetarian':'veg','Spicy food':'spicy','Show me':'find','Please show':'find','Suggest':'find','Find':'find','Suggest a meal':'find lunch','Find food':'find lunch','Quick delivery':'quick','Order food':'order','I want to order':'order','Jain food':'jain',milk:'dairy',eggs:'egg',peanuts:'peanut'};
 const keys=['six','seven','eight','nine','ten','one dosa','two dosas','rupees','under','less than','within','fried rice','idli','dessert','fish','rice','masala dosa',...Object.keys(extra),...foodKeys.filter(key=>/^(no|without) /.test(key)),'Dosa','Biryani','Paneer','Chicken','Rice','Breakfast','Lunch','Dinner','Peanut','Dairy','Egg','Soy','Shellfish','Gluten','Tree nut','Vegetarian','Jain','One','Two','Three','Four','Five','Spicy','Minutes','Show me','Without',...(first>=0?foodKeys.slice(first,last+1):[])];
 for(const key of keys){
  const local=clean(words[key] || '');
  if(local.length>=2 && /[^\x00-\x7f]/.test(local))terms.set(local,extra[key]||key.toLowerCase().replace(/^(no|without) milk$/,'no dairy'));
 }
 for(const [english,aliases] of Object.entries(vocabulary))for(const alias of aliases.split('|'))terms.set(clean(alias),english);
 const re=new RegExp('(?<![\\p{L}\\p{M}])('+[...terms.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|')+')(?![\\p{L}\\p{M}])','gu');
 const result={re,terms};tables.set(words,result);return result;
}
export function normalizeRequest(input:string,words:Lexicon){
 let text=clean(input);
 if(approves(input))return 'yes';
 if(Object.hasOwn(exact,text))return exact[text];
 if(text===clean(words['Where is my order?']||'Where is my order?'))return 'track order';
 if([words['Please show my cart'],words['What is in my cart?']].some(s=>s&&text===clean(s)))return 'view cart';
 if(text===clean(words['Preview order']||'Preview order'))return 'preview order';
 if(text===clean(words['No thanks']||'No thanks'))return 'no';
 text=text.replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯٠-٩۰-۹]/g,c=>String((c.charCodeAt(0)&15)-(c.charCodeAt(0)>=0x966?6:0)));
 const {re,terms}=table(words);
 text=text.replace(/\b(dosa|idli|biryani|paneer|chicken|paratha|noodles|manchurian|upma|vada|samosa|chaat)(order|venum|vendum|pannu|panu)\b/gi,'$1 $2')
 .replace(/(\d+)\s*(?:रुपये|रुपए|रुपयों|ரூபாய்க்குள்|ரூபாய்|ரூபா|rupees?|rs\.?|rooba|rupaye|rubai|ke andar|के अंदर|kulla|க்குள்)/gu,'₹$1 ')
 .replace(/(?:रु\.?|ரூ\.?)\s*(\d+)/gu,'₹$1')
 .replace(/\bdo (?=(?:masala |mysore )?(?:dosa|idli|paneer|biryani|samosa|roll|pizza))/g,'two ')
 .replace(re,(s)=>' '+terms.get(s)+' ').replace(/\s+/g,' ').trim()
 .replace(/(\d+) (?:rupees|under|within|less than)\b/g,'₹$1')
 .replace(/(peanut|egg|dairy|soy|tree nut|gluten|shellfish) (?:without|nahi|allergy)/g,'no $1')
 .replace(/without (?:any )?(peanut|egg|dairy|soy|tree nut|gluten|shellfish)/g,'no $1');
 if(/^(?:எனக்கு|मुझे|enakku|mujhe)\s+(?:do)\b/i.test(text))text=text.replace(/\bdo\b/,'two');
 if(/(?:^| )find(?: |$)/.test(text)&&!text.startsWith('find'))text='find '+text;
 if(approves(text))return 'please clarify';
 return text;
}
export function localizedReply(raw:string,kind:string,lang:Locale,words:Lexicon){
 if(lang==='en')return raw;
 const t=translator(words);
 if(words[raw])return t(raw);
 if(kind==='second')return raw.match(/₹\d+/)?.[0]+' · > ₹2,000 · '+t('Please confirm again.');
 if(kind==='placed')return [t('Order placed'),raw.match(/ORD-[\w-]+/)?.[0],raw.match(/₹\d+/)?.[0],t('Estimated delivery')+' '+(raw.match(/(\d+) minutes/)?.[1]||'')+' '+t('min')].filter(Boolean).join(' · ');
 if(kind==='options')return t('Which dish would you like?');
 if(kind==='tracking')return raw.split(' · ').map(s=>s.replace(/^([A-Z ]+)\. (.+)$/,(all,status,event)=>t(status.replaceAll(' ','_'))+' · '+t(event))).join(' · ');
 if(kind==='alternative' && raw.includes(' Try '))return t('No matching meal found.')+' '+t('Try this instead');
 if(kind==='preview')return raw.split('\n').map((s,i)=>{
  if(!i)return s.replace(/ min$/, ' '+t('min'));
  if(s.includes(' × '))return s.replace(/× (.+) · ₹/,(part,dish)=>t(dish)===dish?part:'× '+t(dish)+' / '+dish+' · ₹');
  if(s.startsWith('Deliver to '))return t('Deliver to')+' '+s.slice(11);
  if(s.startsWith('Subtotal '))return s.replace('Subtotal',t('Subtotal')).replace('Delivery',t('Delivery')).replace('Total',t('Total'));
  if(s.startsWith('This exceeds'))return (s.match(/₹\d+/)?.[0]||'')+' · '+t('above your budget');
  return t(s);
 }).join('\n');
 return raw;
}
export async function prepareRequest(input:string,language:unknown){
 const lang=localeOf(language);
 const words=await dictionary(lang);
 return {lang,words,message:normalizeRequest(input,words)};
}
