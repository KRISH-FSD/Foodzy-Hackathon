export const languages = [["en","English","English"],["hi-Latn","Hinglish","Hinglish"],["ta-Latn","Tanglish","Tanglish"],["hi","हिन्दी","Hindi"],["ta","தமிழ்","Tamil"],["te","తెలుగు","Telugu"],["kn","ಕನ್ನಡ","Kannada"],["ml","മലയാളം","Malayalam"],["bn","বাংলা","Bengali"],["mr","मराठी","Marathi"],["gu","ગુજરાતી","Gujarati"],["pa","ਪੰਜਾਬੀ","Punjabi"],["ur","اردو","Urdu"],["or","ଓଡ଼ିଆ","Odia"],["as","অসমীয়া","Assamese"],["ne","नेपाली","Nepali"],["sa","संस्कृतम्","Sanskrit"],["brx","बर’","Bodo"],["doi","डोगरी","Dogri"],["ks","کٲشُر","Kashmiri"],["kok","कोंकणी","Konkani"],["mai","मैथिली","Maithili"],["mni","মৈতৈলোন","Manipuri"],["sat","ᱥᱟᱱᱛᱟᱲᱤ","Santali"],["sd","سنڌي","Sindhi"]] as const;
export type Locale = typeof languages[number][0];
export type Lexicon = Record<string,string>;
export function localeOf(value:unknown):Locale {
  return languages.find(([id])=>id===value)?.[0] || 'en';
}
export function speechCode(code:Locale) {
  return code.split('-')[0]+'-IN';
}
const cache = new Map<string,Promise<Lexicon>>();
const english:Lexicon={};
export function dictionary(lang:Locale):Promise<Lexicon> {
  if(lang==='en')return Promise.resolve(english);
  if(!cache.has(lang))cache.set(lang,import(`./locales/${lang}.json`).then(m=>m.default));
  return cache.get(lang)!;
}
export function translator(words:Lexicon) {
 return (key:string) => {
   if(!key || key==='x')return key;
   if(Object.hasOwn(words,key))return words[key];
   const base=key.split(' (')[0];
   if(Object.hasOwn(words,base))return words[base]+key.slice(base.length);
   const alias:Record<string,string>={veg:'Vegetarian',nonveg:'Non-vegetarian',egg:'Egg',jain:'Jain',tree_nut:'Tree nut'};
   return words[alias[key] || key.charAt(0).toUpperCase()+key.slice(1)] || key;
 };
}
