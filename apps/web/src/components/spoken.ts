import type {Locale} from '@/lib/language';

// The screen retains the itemized bill. Speak only the meal, total and next action.
export function spoken(message:string, lang:Locale, t:(key:string)=>string){
 const lines=message.split('\n');
 const items=lines.filter(s=>/^\d+ × /.test(s)).map(s=>s.split(' · ₹')[0].replace(' × ',' ').split(' / ')[0]);
 const total=lines.find(s=>s.startsWith(t('Subtotal')+' '))?.split('₹').at(-1);
 if(items.length && total && /^\d+$/.test(total)){
  const food=items.join(', ');
  const high=Number(total)>2000;
  switch(lang){
   case 'hi': return food+' का कुल बिल '+total+' रुपये है। '+(high?'दो बार पुष्टि करनी होगी। ':'')+'क्या मैं ऑर्डर पक्का करूँ?';
   case 'ta': return food+'. மொத்தம் '+total+' ரூபாய். '+(high?'இரண்டு முறை உறுதி செய்ய வேண்டும். ':'')+'ஆர்டர் செய்யலாமா?';
   case 'hi-Latn':return food+'. Total '+total+' rupees. Order confirm karna hai?';
   case 'ta-Latn':return food+'. Total '+total+' rupees. Order pannalaama?';
   case 'en': return 'I’ve got '+food+' for you. That comes to '+total+' rupees. '+(high?'I’ll need two confirmations. ':'')+'Shall I place the order?';
   default:return food+'. '+t('Total')+' '+total+' '+t('Rupees')+'. '+t('Do you want to place this order?');
  }
 }
 return lines.filter(s=>!s.startsWith(t('Deliver to')+' ')).join('. ')
   .replace(/ORD-[A-Z0-9]+/g,'').replace(/[·×]/g,', ').replace(/₹([\d,]+)/g,'$1 '+t('Rupees')).replace(/\bmin\b/g,t('Minutes')).slice(0,850);
}
