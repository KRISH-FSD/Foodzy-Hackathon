'use client';
import './language.css';
import {createContext,useContext,useEffect,useMemo,useState} from 'react';
import {Languages} from 'lucide-react';
import {languages,Locale,Lexicon,localeOf,dictionary,translator} from '@/lib/language';

const Language = createContext({lang:'en' as Locale,words:{} as Lexicon,t:translator({}),select:(_code:Locale)=>{}});
export const useLanguage = () => useContext(Language);

export function LanguageProvider({children}:{children:React.ReactNode}) {
 const [wanted,select]=useState<Locale>('en');
 const [pack,apply]=useState<{lang:Locale;words:Lexicon}>({lang:'en',words:{}});
 useEffect(()=>{select(localeOf(localStorage.getItem('genie.language')))},[]);
 useEffect(()=>{
   let active=true;
   dictionary(wanted).then(words=>{
     if(!active)return;
     document.documentElement.lang=wanted;
     document.documentElement.dir=['ur','ks','sd'].includes(wanted)?'rtl':'ltr';
     localStorage.setItem('genie.language',wanted);
     apply({lang:wanted,words});
   }).catch(()=>select('en'));
   return ()=>{active=false};
 },[wanted]);
 const value=useMemo(()=>({lang:pack.lang,words:pack.words,t:translator(pack.words),select}),[pack]);
 return <Language.Provider value={value}>{children}</Language.Provider>;
}

export function LanguagePicker({compact=false, disabled=false}:{compact?:boolean; disabled?:boolean}) {
 const {lang,t,select}=useLanguage();
 return <label className={'languages'+(compact?' compact':'')} title={t('Choose language')}>
   <Languages size={18}/><span>{languages.find(([id])=>id===lang)?.[1]}</span>
   <select disabled={disabled} aria-label={t('Choose language')} value={lang} onChange={e=>select(localeOf(e.target.value))}>
    {languages.map(([id,name,eng])=><option value={id} lang={id} key={id}>{name}{name!==eng?' · '+eng:''}</option>)}
   </select>
 </label>
}
