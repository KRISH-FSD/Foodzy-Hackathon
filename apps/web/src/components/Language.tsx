'use client';
import './language.css';
import {createContext,useContext,useEffect,useMemo,useState} from 'react';
import {Languages} from 'lucide-react';
import {languages,Locale,Lexicon,localeOf,dictionary,translator} from '@/lib/language';
import {ModernSelect} from './Select';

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
 const options = useMemo(
   () => languages.map(([id,name,eng])=>({value:id,label:name,hint:name!==eng?eng:undefined,lang:id})),
   [],
 );
 return (
   <div className={'languages'+(compact?' compact':'')} title={t('Choose language')}>
     <ModernSelect
       variant={compact ? 'pill' : 'field'}
       inline={compact}
       align={compact ? 'end' : 'start'}
       compactLabel={compact}
       disabled={disabled}
       ariaLabel={t('Choose language')}
       icon={<Languages size={17} />}
       value={lang}
       options={options}
       searchPlaceholder={t('Choose language')}
       onChange={(next)=>select(localeOf(next))}
     />
   </div>
 );
}
